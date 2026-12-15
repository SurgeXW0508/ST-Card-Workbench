<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, reactive, ref, watch } from 'vue';
import type { CompatLevel, StagingDiffItem, WorkbenchMessage } from '@/types';
import { applyTextEdit, computeDiffShrinkWarning } from '@/domain/diffEngine';
import { isReadResultFoldedInContext } from '@/domain/promptAssembler';
import type { ActiveQuickPromptChip, WorkbenchStore } from '@/state/workbenchStore';
import ContextOverflowPanel from './ContextOverflowPanel.vue';
import MessageItem from './MessageItem.vue';
import PromptPreviewDrawer from './PromptPreviewDrawer.vue';
import ActionMenu, { type ActionMenuItem } from './shared/ActionMenu.vue';
import NoticeStack, { type NoticeStackItem } from './shared/NoticeStack.vue';
import TwoStepConfirm from './shared/TwoStepConfirm.vue';
import WideModal from './shared/WideModal.vue';

const QuickPromptManagerModal = defineAsyncComponent(
  () => import('./QuickPromptManagerModal.vue'),
);
const BlueprintsPane = defineAsyncComponent(
  () => import('./BlueprintsPane.vue'),
);

const props = defineProps<{
  store: WorkbenchStore;
  guardUnsaved?: (action: () => void | Promise<void>) => void;
}>();

const emit = defineEmits<{
  (e: 'open-preset-tab'): void;
  (e: 'open-packs-tab'): void;
  (e: 'open-blueprints-tab'): void;
  (e: 'open-manuals-tab'): void;
  (e: 'open-scratchpad-tab'): void;
  (e: 'open-compat-tab'): void;
  (e: 'open-diff-tab'): void;
  (e: 'open-assets-tab'): void;
  (e: 'open-card-picker'): void;
}>();

const messagesEl = ref<HTMLElement | null>(null);
const composerEl = ref<HTMLTextAreaElement | null>(null);
const docFileInputEl = ref<HTMLInputElement | null>(null);
const capsulesStripEl = ref<HTMLElement | null>(null);

const showQuickPromptManager = ref(false);
const showBlueprintManager = ref(false);

const isRenamingThread = ref(false);
const renameDraft = ref('');

const isDragOver = ref(false);
let dragDepth = 0;
const { isParsingAttachment, attachmentError } = props.store;
const bubbleApplyFeedback = reactive<
  Record<string, { type: 'info' | 'warn' | 'danger'; text: string }>
>({});

const COMPAT_LABELS: Record<CompatLevel, string> = {
  isolated: '隔离',
  standard: '标准',
  full: '完整',
};

const chatNotices = computed<NoticeStackItem[]>(() => {
  const list: NoticeStackItem[] = [];
  if (props.store.threadActionError.value) {
    list.push({
      id: 'thread-action-error',
      level: 'danger',
      priority: 0,
      message: props.store.threadActionError.value,
      dismissible: true,
      onDismiss: () => {
        props.store.threadActionError.value = null;
      },
    });
  }
  if (!props.store.generationAvailable.value) {
    list.push({
      id: 'gen-unavailable',
      level: 'warn',
      priority: 1,
      message: `当前连接不可用于写卡生成：${props.store.generationUnavailableReason.value ?? ''}`,
      actions: [
        {
          label: '重新检测',
          onClick: () => props.store.refreshHostPresets(),
        },
      ],
    });
  }
  if (props.store.missingNamedPreset.value) {
    list.push({
      id: 'missing-preset',
      level: 'warn',
      priority: 2,
      message: `指定的预设「${props.store.missingNamedPreset.value}」不存在（已清除旧快照，发送前请切换有效预设）。`,
      actions: [
        {
          label: '管理预设',
          onClick: () => emit('open-preset-tab'),
        },
      ],
    });
  }
  if (props.store.boundAssetBlockReason.value && props.store.threadReadError.value === null) {
    list.push({
      id: 'bound-asset-gate',
      level: props.store.assetLoading.value ? 'info' : 'warn',
      priority: 3,
      message: props.store.boundAssetBlockReason.value,
      actions:
        !props.store.assetLoading.value && !props.store.isWritingAsset.value
          ? [
              {
                label: '重试加载',
                onClick: () => void props.store.loadBoundAssetForActiveThread({ ensureBaseline: true }),
              },
            ]
          : undefined,
    });
  }
  return list;
});

function itemHasShrinkWarning(item: StagingDiffItem): boolean {
  const op = item.op;
  if (
    op.kind === 'card_field_update' ||
    op.kind === 'greeting_set_main' ||
    op.kind === 'greeting_update'
  ) {
    const applied = applyTextEdit(op.expectedBefore, op.edit);
    if (!applied.ok) return false;
    return computeDiffShrinkWarning(op.expectedBefore, applied.value).isShrunk;
  }
  if (op.kind === 'worldbook_update') {
    const before = typeof op.expectedBefore.content === 'string' ? op.expectedBefore.content : '';
    if (!before) return false;
    if (op.contentEdit) {
      const applied = applyTextEdit(before, op.contentEdit);
      if (!applied.ok) return false;
      return computeDiffShrinkWarning(before, applied.value).isShrunk;
    }
    if (typeof op.fields.content === 'string') {
      return computeDiffShrinkWarning(before, op.fields.content).isShrunk;
    }
  }
  if (op.kind === 'card_script_update') {
    const before = typeof op.expectedBefore.content === 'string' ? op.expectedBefore.content : '';
    if (!before) return false;
    if (op.contentEdit) {
      const applied = applyTextEdit(before, op.contentEdit);
      if (!applied.ok) return false;
      return computeDiffShrinkWarning(before, applied.value).isShrunk;
    }
    if (typeof op.patch.content === 'string') {
      return computeDiffShrinkWarning(before, op.patch.content).isShrunk;
    }
  }
  if (op.kind === 'regex_update') {
    const before =
      typeof op.expectedBefore.replaceString === 'string' ? op.expectedBefore.replaceString : '';
    const after = typeof op.patch.replaceString === 'string' ? op.patch.replaceString : '';
    if (before && typeof op.patch.replaceString === 'string') {
      return computeDiffShrinkWarning(before, after).isShrunk;
    }
  }
  return false;
}

const linkedDiffByMessageId = computed(() => {
  const map: Record<
    string,
    {
      totalCount: number;
      pendingCount: number;
      appliedCount: number;
      conflictCount: number;
      hasShrinkWarning: boolean;
    }
  > = {};
  for (const item of props.store.stagingDiffItems.value) {
    const msgId = item.sourceMessageId;
    if (!msgId) continue;
    let entry = map[msgId];
    if (!entry) {
      entry = {
        totalCount: 0,
        pendingCount: 0,
        appliedCount: 0,
        conflictCount: 0,
        hasShrinkWarning: false,
      };
      map[msgId] = entry;
    }
    entry.totalCount += 1;
    if (item.status === 'applied') {
      entry.appliedCount += 1;
    } else {
      entry.pendingCount += 1;
      if (item.status === 'conflict') {
        entry.conflictCount += 1;
      }
      if (!entry.hasShrinkWarning && itemHasShrinkWarning(item)) {
        entry.hasShrinkWarning = true;
      }
    }
  }
  return map;
});

function isMessageReadFolded(index: number): boolean {
  return isReadResultFoldedInContext(props.store.activeThread.value.messages, index, {
    retainRecentReadTurns: props.store.effectiveRetainReadTurns.value,
  });
}

function handleBubbleQuickApply(messageId: string): void {
  runGuarded(async () => {
    delete bubbleApplyFeedback[messageId];
    const outcome = await props.store.applyDiffItemsByMessageId(messageId);
    if (outcome.status === 'ok') {
      bubbleApplyFeedback[messageId] = {
        type: 'info',
        text: `已安全写入 ${outcome.appliedIds.length} 项提案，并已自动留存写前滚动快照（随时可回滚）。`,
      };
    } else if (outcome.status === 'conflict') {
      const binding = outcome.conflicts.find((c) => c.pendingBinding);
      bubbleApplyFeedback[messageId] = {
        type: 'warn',
        text:
          binding?.reason ??
          `检测到 ${outcome.conflicts.length} 项基线冲突，已暂停写入。请点击「审阅提案」处理冲突。`,
      };
    } else if (outcome.status === 'snapshot_failed') {
      bubbleApplyFeedback[messageId] = {
        type: 'danger',
        text: `写前快照失败，已中止写入：${outcome.error}（可前往「提案」页确认是否跳过快照写入）`,
      };
    } else if (outcome.status === 'partial_failure') {
      bubbleApplyFeedback[messageId] = {
        type: 'danger',
        text: `${outcome.error}（请前往「提案」或「资产 → 快照」一键回滚）`,
      };
    } else {
      bubbleApplyFeedback[messageId] = {
        type: 'danger',
        text: outcome.error,
      };
    }
  });
}

function triggerDocFilePicker(): void {
  docFileInputEl.value?.click();
}

async function ingestSelectedFiles(files: Iterable<File>): Promise<void> {
  await props.store.ingestAttachments(Array.from(files));
}

async function handleDocFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const files = input.files;
  if (files && files.length > 0) {
    await ingestSelectedFiles(files);
  }
  input.value = '';
}

function hasFileTransfer(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes('Files');
}

function handleDragEnter(event: DragEvent): void {
  if (!hasFileTransfer(event)) return;
  event.preventDefault();
  dragDepth += 1;
  isDragOver.value = true;
}

function handleDragOver(event: DragEvent): void {
  if (!hasFileTransfer(event)) return;
  event.preventDefault();
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'copy';
  }
}

function handleDragLeave(event: DragEvent): void {
  if (!hasFileTransfer(event)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) {
    isDragOver.value = false;
  }
}

async function handleDrop(event: DragEvent): Promise<void> {
  if (!hasFileTransfer(event)) return;
  event.preventDefault();
  dragDepth = 0;
  isDragOver.value = false;
  const files = event.dataTransfer?.files;
  if (files && files.length > 0) {
    await ingestSelectedFiles(files);
  }
}

function handleBlueprintSelectChange(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  props.store.setActiveThreadBlueprint(value || null);
}

function runGuarded(action: () => void | Promise<void>): void {
  if (props.guardUnsaved) {
    props.guardUnsaved(action);
  } else {
    void action();
  }
}

function scrollToBottom(force = false): void {
  const el = messagesEl.value;
  if (!el) return;
  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
  if (force || distanceFromBottom < 120) {
    el.scrollTop = el.scrollHeight;
  }
}

watch(
  () => [
    props.store.activeThread.value.messages.length,
    props.store.activeThread.value.messages[props.store.activeThread.value.messages.length - 1]?.content?.length ?? 0,
  ],
  async () => {
    await nextTick();
    scrollToBottom(false);
  },
);

function startRenameThread(): void {
  renameDraft.value = props.store.activeThread.value.title;
  isRenamingThread.value = true;
}

function submitRenameThread(): void {
  if (renameDraft.value.trim()) {
    props.store.renameThread(props.store.activeThread.value.id, renameDraft.value);
  }
  isRenamingThread.value = false;
}

function handleSelectThread(event: Event): void {
  const target = event.target as HTMLSelectElement;
  const nextThreadId = target.value;
  if (props.store.hasUnsavedAssetDrafts.value) {
    target.value = props.store.threadsIndex.activeThreadId ?? props.store.activeThread.value.id;
  }
  runGuarded(async () => {
    await props.store.selectThread(nextThreadId);
    await nextTick();
    scrollToBottom(true);
  });
}

function handleCreateThread(): void {
  runGuarded(async () => {
    await props.store.createThread();
    composerEl.value?.focus();
  });
}

async function handleDeleteThread(): Promise<void> {
  const targetId = props.store.threadsIndex.activeThreadId ?? props.store.activeThread.value.id;
  await props.store.deleteThread(targetId);
}

async function handleSend(): Promise<void> {
  const hasPayload =
    Boolean(props.store.draftInput.value.trim()) ||
    props.store.pendingAttachments.value.length > 0;
  if (
    props.store.isGenerating.value ||
    props.store.isWritingAsset.value ||
    props.store.threadReadError.value !== null ||
    Boolean(props.store.boundAssetBlockReason.value) ||
    isParsingAttachment.value ||
    !hasPayload
  ) {
    return;
  }
  scrollToBottom(true);
  await props.store.sendUserMessage();
  await nextTick();
  scrollToBottom(true);
}

const COMPOSER_MIN_HEIGHT = 36;
const COMPOSER_MAX_HEIGHT = 160;

function syncComposerHeight(): void {
  const el = composerEl.value;
  if (!el) return;
  el.style.height = 'auto';
  const next = Math.min(COMPOSER_MAX_HEIGHT, Math.max(COMPOSER_MIN_HEIGHT, el.scrollHeight));
  el.style.height = `${next}px`;
  el.style.overflowY = el.scrollHeight > COMPOSER_MAX_HEIGHT ? 'auto' : 'hidden';
}

watch(
  () => props.store.draftInput.value,
  async () => {
    await nextTick();
    syncComposerHeight();
  },
  { immediate: true },
);

onMounted(() => {
  syncComposerHeight();
});

function handleComposerKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    void handleSend();
  }
}

const pinnedBarChips = computed<ActiveQuickPromptChip[]>(() => {
  const list = props.store.activeQuickPrompts.value;
  const cap = props.store.quickPromptMaxVisible.value;
  if (cap !== null && cap > 0 && list.length > cap) {
    return list.slice(0, cap);
  }
  return list;
});

const overflowBarChips = computed<ActiveQuickPromptChip[]>(() => {
  const list = props.store.activeQuickPrompts.value;
  const cap = props.store.quickPromptMaxVisible.value;
  if (cap !== null && cap > 0 && list.length > cap) {
    return list.slice(cap);
  }
  return [];
});

const overflowMenuItems = computed<ActionMenuItem[]>(() =>
  overflowBarChips.value.map((chip) => ({
    id: chip.key,
    label: `${chip.label} ${chip.action === 'send' ? '⚡' : '✎'}`,
    disabled:
      chip.action === 'send' &&
      (props.store.isGenerating.value ||
        props.store.isWritingAsset.value ||
        !props.store.generationAvailable.value ||
        props.store.threadReadError.value !== null ||
        Boolean(props.store.boundAssetBlockReason.value)),
  })),
);

function handleOverflowChipSelect(key: string): void {
  const found = overflowBarChips.value.find((c) => c.key === key);
  if (found) {
    void handleQuickPromptClick(found);
  }
}

function handleCapsulesWheel(event: WheelEvent): void {
  const el = capsulesStripEl.value;
  if (!el || el.scrollWidth <= el.clientWidth) return;
  if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
    event.preventDefault();
    el.scrollLeft += event.deltaY;
  }
}

async function handleQuickPromptClick(chip: ActiveQuickPromptChip): Promise<void> {
  if (chip.action === 'send') {
    if (
      props.store.isGenerating.value ||
      props.store.isWritingAsset.value ||
      props.store.threadReadError.value !== null ||
      Boolean(props.store.boundAssetBlockReason.value) ||
      !props.store.generationAvailable.value
    ) {
      return;
    }
    await props.store.sendUserMessage(chip.prompt);
    await nextTick();
    scrollToBottom(true);
    return;
  }

  const current = props.store.draftInput.value;
  if (!current.trim()) {
    props.store.draftInput.value = chip.prompt;
  } else {
    props.store.draftInput.value = `${current.replace(/\s+$/, '')}\n${chip.prompt}`;
  }
  await nextTick();
  composerEl.value?.focus();
}

function handlePinMessage(message: WorkbenchMessage): void {
  props.store.pinMessageToScratchpad(message);
}

function handleQuickFill(
  target: 'description' | 'greeting_new' | 'worldbook_new',
  content: string,
): void {
  props.store.requestQuickFill(target, content);
  emit('open-assets-tab');
}

async function handleOrganizePatch(content: string): Promise<void> {
  await props.store.triggerOrganizeIntoPatch(content);
  await nextTick();
  scrollToBottom(true);
}

function focusComposer(): void {
  composerEl.value?.focus();
}

defineExpose({
  focusComposer,
});
</script>

<template>
  <section
    class="st-cw-chat"
    :class="{ 'st-cw-chat--dragover': isDragOver }"
    @dragenter="handleDragEnter"
    @dragover="handleDragOver"
    @dragleave="handleDragLeave"
    @drop="handleDrop"
  >
    <div v-if="isDragOver" class="st-cw-drop-overlay" aria-live="polite">
      <span>📄 松开以将本地参考文档（.txt / .md / .csv / .docx）加入本轮对话</span>
    </div>

    <!-- Thread Switcher Bar -->
    <div class="st-cw-thread-bar">
      <template v-if="isRenamingThread">
        <input
          v-model="renameDraft"
          class="st-cw-input"
          type="text"
          placeholder="输入对话标题…"
          @keydown.enter="submitRenameThread"
          @keydown.esc="isRenamingThread = false"
        />
        <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--primary" @click="submitRenameThread">
          确定
        </button>
        <button type="button" class="st-cw-btn st-cw-btn--sm" @click="isRenamingThread = false">
          取消
        </button>
      </template>

      <template v-else>
        <select
          class="st-cw-select st-cw-thread-select"
          :value="store.threadsIndex.activeThreadId ?? store.activeThread.value.id"
          :disabled="store.isWritingAsset.value"
          aria-label="切换写卡对话线程"
          @change="handleSelectThread"
        >
          <option
            v-for="thread in store.threadsIndex.threads"
            :key="thread.id"
            :value="thread.id"
          >
            {{ thread.boundCardName ? `[🃏 ${thread.boundCardName}] ` : '' }}{{ thread.title }} ({{ thread.messageCount }})
          </option>
        </select>

        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          title="新建未绑卡自由脑暴对话"
          :disabled="store.isWritingAsset.value"
          @click="handleCreateThread"
        >
          + 新建
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          title="重命名当前对话"
          :disabled="store.threadReadError.value !== null"
          @click="startRenameThread"
        >
          重命名
        </button>
        <TwoStepConfirm
          label="删除"
          confirm-label="确认删除"
          variant="ghost"
          title="删除当前对话"
          :disabled="store.isWritingAsset.value"
          @confirm="handleDeleteThread"
        />
      </template>
    </div>

    <!-- Collapsed-by-default Prompt Summary & 3-Section Drawer -->
    <PromptPreviewDrawer
      :store="store"
      @open-preset-tab="emit('open-preset-tab')"
      @open-packs-tab="emit('open-packs-tab')"
      @open-compat-tab="emit('open-compat-tab')"
    />

    <!-- Consolidated Chat Status Notices -->
    <div v-if="chatNotices.length > 0" class="st-cw-chat-notices">
      <NoticeStack :items="chatNotices" :max-visible="2" compact />
    </div>

    <!-- Single-Thread Read Error Isolation -->
    <div v-if="store.threadReadError.value" class="st-cw-empty-state">
      <h3>当前对话读取失败</h3>
      <div class="st-cw-banner st-cw-banner--danger st-cw-my-sm">
        <span>{{ store.threadReadError.value }}</span>
      </div>
      <p>
        提示词积木、预设方案、草稿本与其他对话索引均完整保留，当前受损对话文件未被改写。
      </p>
      <div class="st-cw-toolbar-row st-cw-empty-actions">
        <button
          type="button"
          class="st-cw-btn st-cw-btn--primary"
          @click="store.retryActiveThreadLoad()"
        >
          重试加载
        </button>
        <button
          type="button"
          class="st-cw-btn"
          :disabled="store.isWritingAsset.value"
          @click="handleCreateThread"
        >
          + 新建对话
        </button>
      </div>
    </div>

    <!-- Messages Stream / 3-Step Onboarding Card (§2) -->
    <div v-else ref="messagesEl" class="st-cw-messages">
      <div
        v-if="store.activeThread.value.messages.length === 0"
        class="st-cw-onboarding"
      >
        <h3 class="st-cw-onboarding-title">
          {{
            store.boundAsset.value
              ? `开始协作：${store.activeThread.value.boundCard?.displayName}`
              : '写卡工作台 · 三步快速上手'
          }}
        </h3>

        <ol class="st-cw-onboarding-steps">
          <li class="st-cw-onboarding-step">
            <div class="st-cw-onboarding-step-head">
              <strong>① 选择角色卡（或先自由脑暴）</strong>
              <span
                class="st-cw-badge"
                :class="store.boundAsset.value ? 'st-cw-badge--success' : ''"
              >
                {{ store.boundAsset.value ? `已绑定：${store.activeThread.value.boundCard?.displayName}` : '未绑卡 · 自由脑暴' }}
              </span>
            </div>
            <p class="st-cw-text-xs st-cw-text-secondary">
              绑定已有卡或新建卡后，工作台会自动注入常驻角色卡目录并开启提案审阅与快照保护；也可跳过直接构思。
            </p>
            <div class="st-cw-toolbar-row">
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                :disabled="store.isWritingAsset.value"
                @click="emit('open-card-picker')"
              >
                选择角色卡
              </button>
              <button
                v-if="!store.boundAsset.value"
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                @click="focusComposer"
              >
                跳过，先自由脑暴
              </button>
            </div>
          </li>

          <li class="st-cw-onboarding-step">
            <div class="st-cw-onboarding-step-head">
              <strong>② 确认当前提示词来源</strong>
            </div>
            <div class="st-cw-onboarding-sources">
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                @click="emit('open-preset-tab')"
              >
                预设：已选 {{ store.retainedPresetEntryCount.value }} 条 →
              </button>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                @click="emit('open-packs-tab')"
              >
                积木：启用 {{ store.enabledPacks.value.length }} 个 →
              </button>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                @click="emit('open-compat-tab')"
              >
                兼容级别：{{ COMPAT_LABELS[store.activeCompatLevel.value] }} →
              </button>
            </div>
          </li>

          <li class="st-cw-onboarding-step">
            <div class="st-cw-onboarding-step-head">
              <strong>③ 在下方输入需求</strong>
            </div>
            <p class="st-cw-text-xs st-cw-text-secondary">
              <strong>讨论模式</strong>：仅脑暴与按需查阅，不会改动角色卡；
              <strong>改卡模式</strong>：模型输出结构化改动进入「提案」队列，逐项审阅后再写入，写入前自动创建可回滚快照。
            </p>
          </li>
        </ol>
      </div>

      <MessageItem
        v-for="(msg, msgIndex) in store.activeThread.value.messages"
        :key="msg.id"
        :message="msg"
        :is-busy="
          store.isGenerating.value ||
          store.isWritingAsset.value ||
          Boolean(store.boundAssetBlockReason.value)
        "
        :has-bound-card="Boolean(store.boundAsset.value)"
        :is-read-folded="msg.kind === 'read_result' ? isMessageReadFolded(msgIndex) : false"
        :linked-diff="linkedDiffByMessageId[msg.id] ?? null"
        :bubble-apply-status="bubbleApplyFeedback[msg.id] ?? null"
        @edit="(id, content) => store.editMessage(id, content)"
        @delete="(id) => store.deleteMessage(id)"
        @regenerate="(id) => store.regenerateAssistantMessage(id)"
        @continue="(id) => store.continueAssistantMessage(id)"
        @toggle-read-collapse="(id) => store.toggleMessageReadCollapse(id)"
        @toggle-attachment-collapse="(mId, aId) => store.toggleMessageAttachmentCollapse(mId, aId)"
        @quick-apply-diff="handleBubbleQuickApply"
        @pin="handlePinMessage"
        @organize-patch="handleOrganizePatch"
        @quick-fill="handleQuickFill"
        @open-diff-tab="emit('open-diff-tab')"
      />
    </div>

    <!-- Composer Area: strictly <= 3 layers per Phase 6 §4.2 -->
    <div class="st-cw-composer-wrap">
      <!-- Layer 1: Unified Mode + Blueprint + Attachment Toolbar -->
      <div class="st-cw-composer-tools">
        <div
          v-if="store.boundAsset.value"
          class="st-cw-mode-toggle"
          role="group"
          aria-label="写卡协作模式"
        >
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :class="{ 'st-cw-btn--primary': store.authoringMode.value === 'brainstorm' }"
            :disabled="store.isGenerating.value"
            title="讨论模式：AI 仅查阅设定与脑暴构思，不会输出改卡补丁"
            @click="store.setAuthoringMode('brainstorm')"
          >
            💭 讨论
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :class="{ 'st-cw-btn--primary': store.authoringMode.value === 'patch' }"
            :disabled="store.isGenerating.value"
            title="改卡模式：AI 可输出结构化改卡提案，进入右侧「提案」等你审阅确认后再写入"
            @click="store.setAuthoringMode('patch')"
          >
            🛠️ 改卡
          </button>
        </div>

        <div class="st-cw-blueprint-picker">
          <label class="st-cw-sr-only" for="st_cw_thread_blueprint">挂载经验配方</label>
          <select
            id="st_cw_thread_blueprint"
            class="st-cw-select st-cw-blueprint-select"
            :value="store.activeThread.value.activeBlueprintId ?? ''"
            :disabled="store.threadReadError.value !== null || store.isGenerating.value"
            aria-label="当前对话挂载的制卡经验配方"
            @change="handleBlueprintSelectChange"
          >
            <option value="">配方：无</option>
            <option
              v-for="bp in store.config.authoringBlueprints ?? []"
              :key="bp.id"
              :value="bp.id"
            >
              📐 {{ bp.name }}
            </option>
          </select>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            title="管理制卡经验配方（新建、从当前卡提炼或切换挂载）"
            @click="showBlueprintManager = true"
          >
            管理
          </button>
        </div>

        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :disabled="isParsingAttachment || store.threadReadError.value !== null"
          title="选择或拖入 .txt / .md / .csv / .docx：浏览器本地自动识别中文编码并抽取为纯文本插槽发送（非酒馆多模态附件，不会被脚本破坏）"
          @click="triggerDocFilePicker"
        >
          {{ isParsingAttachment ? '解析中…' : '📎 附件' }}
        </button>
        <input
          ref="docFileInputEl"
          type="file"
          multiple
          accept=".txt,.md,.markdown,.csv,.docx,text/plain,text/markdown,text/csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          class="st-cw-sr-only"
          @change="handleDocFileChange"
        />

        <button
          v-if="store.boundAsset.value && store.pendingDiffCount.value > 0"
          type="button"
          class="st-cw-badge st-cw-badge--success st-cw-clickable st-cw-ml-auto"
          @click="emit('open-diff-tab')"
        >
          ⚖️ 待审提案 ({{ store.pendingDiffCount.value }}) →
        </button>
      </div>

      <div v-if="attachmentError" class="st-cw-banner st-cw-banner--danger">
        <span>参考文档读取失败：{{ attachmentError }}</span>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          @click="attachmentError = null"
        >
          ✕
        </button>
      </div>

      <div v-if="store.pendingAttachments.value.length > 0" class="st-cw-pending-attachments">
        <span
          v-for="att in store.pendingAttachments.value"
          :key="att.id"
          class="st-cw-attachment-chip"
          :title="`${att.fileName} (${att.fileType.toUpperCase()}, ${att.charCount} 字${att.encoding ? `, ${att.encoding}` : ''})`"
        >
          <span>📄 {{ att.fileName }}</span>
          <small>{{ att.charCount.toLocaleString() }} 字</small>
          <button
            type="button"
            class="st-cw-chip-remove"
            aria-label="移除该参考文档附件"
            @click="store.removePendingAttachment(att.id)"
          >
            ✕
          </button>
        </span>
      </div>

      <!-- Layer 2: Single-Row Sleek Quick Capsules + Overflow + Manager -->
      <div class="st-cw-capsules-row">
        <div
          v-if="pinnedBarChips.length > 0"
          ref="capsulesStripEl"
          class="st-cw-capsules st-cw-capsules--scroll"
          @wheel="handleCapsulesWheel"
        >
          <button
            v-for="chip in pinnedBarChips"
            :key="chip.key"
            type="button"
            class="st-cw-capsule"
            :disabled="
              chip.action === 'send' &&
              (store.isGenerating.value ||
                store.isWritingAsset.value ||
                !store.generationAvailable.value ||
                store.threadReadError.value !== null ||
                Boolean(store.boundAssetBlockReason.value))
            "
            :title="`[${chip.packName}] ${chip.action === 'send' ? '点击立即发送' : '点击填入输入框（确认后再发）'}\n${chip.prompt}`"
            @click="handleQuickPromptClick(chip)"
          >
            <span>{{ chip.label }}</span>
            <span class="st-cw-capsule-kind">{{ chip.action === 'send' ? '⚡' : '✎' }}</span>
          </button>
        </div>
        <span v-else class="st-cw-text-xs st-cw-text-muted">
          暂无快捷指令
        </span>

        <div class="st-cw-capsules-controls">
          <ActionMenu
            v-if="overflowBarChips.length > 0"
            :items="overflowMenuItems"
            :trigger-label="`+${overflowBarChips.length} 更多 ▾`"
            trigger-class="st-cw-btn st-cw-btn--sm"
            trigger-title="查看其余已启用的快捷指令"
            aria-label="更多快捷指令"
            @select="handleOverflowChipSelect"
          />
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            title="管理快捷指令（固定/隐藏、拖拽排序、数量上限与新建）"
            @click="showQuickPromptManager = true"
          >
            ⚙ 管理
          </button>
        </div>
      </div>

      <!-- Layer 3: Single-line Auto-Growing Textarea + Aligned Send / Stop -->
      <div class="st-cw-composer-row">
        <textarea
          ref="composerEl"
          v-model="store.draftInput.value"
          class="st-cw-textarea st-cw-composer-input"
          rows="1"
          :disabled="store.threadReadError.value !== null"
          :placeholder="
            store.boundAsset.value && store.authoringMode.value === 'patch'
              ? '输入改卡需求，生成提案供审阅…（Ctrl/Cmd + Enter 发送）'
              : '输入角色灵感或修改需求…（Ctrl/Cmd + Enter 发送）'
          "
          @input="syncComposerHeight"
          @keydown="handleComposerKeydown"
        />

        <div class="st-cw-composer-actions">
          <button
            v-if="store.isGenerating.value"
            type="button"
            class="st-cw-btn st-cw-btn--danger st-cw-composer-send-btn"
            @click="store.stopActiveGeneration()"
          >
            ■ 停止
          </button>
          <button
            v-else
            type="button"
            class="st-cw-btn st-cw-btn--primary st-cw-composer-send-btn"
            :disabled="
              isParsingAttachment ||
              (!store.draftInput.value.trim() && store.pendingAttachments.value.length === 0) ||
              !store.generationAvailable.value ||
              store.isWritingAsset.value ||
              store.threadReadError.value !== null ||
              Boolean(store.boundAssetBlockReason.value)
            "
            @click="handleSend"
          >
            发送
          </button>
        </div>
      </div>
    </div>

    <!-- Context Limit Overflow Intercept Dialog -->
    <ContextOverflowPanel
      :state="store.pendingContextOverflow.value"
      :busy="store.isGenerating.value"
      @resolve="(action) => store.resolveContextOverflow(action)"
    />

    <!-- Quick Prompt Bar Customization Modal -->
    <QuickPromptManagerModal
      v-if="showQuickPromptManager"
      :open="showQuickPromptManager"
      :store="store"
      @close="showQuickPromptManager = false"
    />

    <!-- Authoring Blueprints Quick Manager Modal -->
    <WideModal
      v-if="showBlueprintManager"
      :open="showBlueprintManager"
      title="📐 制卡经验配方"
      subtitle="按对话单选挂载的个人卡型骨架模板（与通用积木互补）。"
      size="lg"
      @close="showBlueprintManager = false"
    >
      <BlueprintsPane :store="store" in-modal />
    </WideModal>
  </section>
</template>
