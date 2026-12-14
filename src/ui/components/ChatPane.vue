<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue';
import type { StagingDiffItem, WorkbenchMessage } from '@/types';
import { applyTextEdit, computeDiffShrinkWarning } from '@/domain/diffEngine';
import { isReadResultFoldedInContext } from '@/domain/promptAssembler';
import type { ActiveQuickPromptChip, WorkbenchStore } from '@/state/workbenchStore';
import ContextOverflowPanel from './ContextOverflowPanel.vue';
import MessageItem from './MessageItem.vue';
import PromptPreviewDrawer from './PromptPreviewDrawer.vue';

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
  (e: 'open-diff-tab'): void;
  (e: 'open-assets-tab'): void;
}>();

const messagesEl = ref<HTMLElement | null>(null);
const composerEl = ref<HTMLTextAreaElement | null>(null);
const docFileInputEl = ref<HTMLInputElement | null>(null);

const isRenamingThread = ref(false);
const renameDraft = ref('');
const confirmDeleteThread = ref(false);

const isDragOver = ref(false);
let dragDepth = 0;
const { isParsingAttachment, attachmentError } = props.store;
const bubbleApplyFeedback = reactive<
  Record<string, { type: 'info' | 'warn' | 'danger'; text: string }>
>({});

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
        text: `已安全写入 ${outcome.appliedIds.length} 项提案至酒馆，并已自动留存写前滚动快照（随时可回滚）。`,
      };
    } else if (outcome.status === 'conflict') {
      const binding = outcome.conflicts.find(c => c.pendingBinding);
      bubbleApplyFeedback[messageId] = {
        type: 'warn',
        text: binding?.reason ?? `检测到 ${outcome.conflicts.length} 项基线冲突，已暂停整批写入。请点击右侧「🔍 审阅 Diff」处理冲突或强写。`,
      };
    } else if (outcome.status === 'snapshot_failed') {
      bubbleApplyFeedback[messageId] = {
        type: 'danger',
        text: `写前快照失败，已中止写入：${outcome.error}（可前往 Diff 队列确认是否跳过快照写入）`,
      };
    } else if (outcome.status === 'partial_failure') {
      bubbleApplyFeedback[messageId] = {
        type: 'danger',
        text: `${outcome.error}（请前往 Diff 队列或快照列表一键回滚）`,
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
  confirmDeleteThread.value = false;
  if (props.store.hasUnsavedAssetDrafts.value) {
    // Revert select DOM value until user confirms
    target.value = props.store.threadsIndex.activeThreadId ?? props.store.activeThread.value.id;
  }
  runGuarded(async () => {
    await props.store.selectThread(nextThreadId);
    await nextTick();
    scrollToBottom(true);
  });
}

function handleCreateThread(): void {
  confirmDeleteThread.value = false;
  runGuarded(async () => {
    await props.store.createThread();
    composerEl.value?.focus();
  });
}

async function handleDeleteThread(): Promise<void> {
  if (!confirmDeleteThread.value) {
    confirmDeleteThread.value = true;
    return;
  }
  confirmDeleteThread.value = false;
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

function handleComposerKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    void handleSend();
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
      <span>📄 松开以将本地参考文档（.txt / .md / .csv / .docx）作为折叠附件加入本轮对话</span>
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
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :class="confirmDeleteThread ? 'st-cw-btn--danger' : 'st-cw-btn--ghost'"
          :title="confirmDeleteThread ? '再次点击确认删除当前对话' : '删除当前对话'"
          :disabled="store.isWritingAsset.value"
          @click="handleDeleteThread"
          @blur="confirmDeleteThread = false"
        >
          {{ confirmDeleteThread ? '确认删除？' : '删除' }}
        </button>
      </template>
    </div>

    <!-- Collapsed-by-default Preset Lens & Assembled Prompt Summary -->
    <PromptPreviewDrawer
      :store="store"
      @open-preset-tab="emit('open-preset-tab')"
      @open-packs-tab="emit('open-packs-tab')"
      @open-blueprints-tab="emit('open-blueprints-tab')"
      @open-manuals-tab="emit('open-manuals-tab')"
    />

    <!-- Chat Completion Capability Notice (independent from TavernHelper) -->
    <div v-if="!store.generationAvailable.value" style="padding: 8px 12px 0;">
      <div class="st-cw-banner st-cw-banner--warn">
        <div>
          <strong>当前连接不可用于写卡生成</strong><br />
          {{ store.generationUnavailableReason.value }}
        </div>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          @click="store.refreshHostPresets()"
        >
          重新检测
        </button>
      </div>
    </div>

    <!-- Missing Named Preset Warning -->
    <div v-if="store.missingNamedPreset.value" style="padding: 8px 12px 0;">
      <div class="st-cw-banner st-cw-banner--warn">
        <span>
          指定的预设「{{ store.missingNamedPreset.value }}」不存在（已清除旧快照，发送前请切换有效预设）。
        </span>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          @click="emit('open-preset-tab')"
        >
          前往滤镜
        </button>
      </div>
    </div>

    <!-- P1-2: Bound-Card Asset Readiness Gate Banner -->
    <div
      v-if="store.boundAssetBlockReason.value && store.threadReadError.value === null"
      style="padding: 8px 12px 0;"
    >
      <div
        class="st-cw-banner"
        :class="store.assetLoading.value ? 'st-cw-banner--info' : 'st-cw-banner--warn'"
      >
        <span>{{ store.boundAssetBlockReason.value }}</span>
        <button
          v-if="!store.assetLoading.value && !store.isWritingAsset.value"
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          @click="store.loadBoundAssetForActiveThread({ ensureBaseline: true })"
        >
          重试加载
        </button>
      </div>
    </div>

    <!-- Transient Action / Switch Error Banner -->
    <div v-if="store.threadActionError.value" style="padding: 8px 12px 0;">
      <div class="st-cw-banner st-cw-banner--danger">
        <span>{{ store.threadActionError.value }}</span>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          @click="store.threadActionError.value = null"
        >
          ✕
        </button>
      </div>
    </div>

    <!-- Single-Thread Read Error Isolation (preserves config & index; does not overwrite file) -->
    <div v-if="store.threadReadError.value" class="st-cw-empty-state">
      <h3>当前对话读取失败</h3>
      <div class="st-cw-banner st-cw-banner--danger" style="margin: 10px 0; text-align: left;">
        <span>{{ store.threadReadError.value }}</span>
      </div>
      <p style="margin-bottom: 14px;">
        提示词积木、预设滤镜、草稿本与其他对话索引均完整保留，当前受损对话文件未被改写。
      </p>
      <div class="st-cw-toolbar-row" style="justify-content: center;">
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

    <!-- Messages Stream -->
    <div v-else ref="messagesEl" class="st-cw-messages">
      <div
        v-if="store.activeThread.value.messages.length === 0"
        class="st-cw-empty-state"
      >
        <h3>{{ store.boundAsset.value ? `已绑定：${store.activeThread.value.boundCard?.displayName}` : '欢迎使用写卡工作台' }}</h3>
        <p v-if="store.boundAsset.value">
          常驻角色卡目录已自动注入。默认处于「讨论模式」（仅按需查阅，不输出补丁）；切换为「改卡模式」后，模型生成的 <code>&lt;cw_patch&gt;</code> 会进入右侧 Diff 审批队列。
        </p>
        <p v-else>
          写卡请求经由酒馆 Chat Completion 服务静默发送，零世界书与普通 RP 副作用。可先自由脑暴，或点击顶栏随时绑定已有角色卡 / 新建角色卡。
        </p>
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

    <!-- Quick-Prompt Capsules, Mode Switch & Input Composer -->
    <div class="st-cw-composer-wrap">
      <!-- Dual-Mode Bar (only visible when bound to a loaded card) -->
      <div v-if="store.boundAsset.value" class="st-cw-mode-bar">
        <div class="st-cw-mode-toggle" role="group" aria-label="写卡协作模式">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :class="{ 'st-cw-btn--primary': store.authoringMode.value === 'brainstorm' }"
            :disabled="store.isGenerating.value"
            title="讨论模式：允许模型按需 <cw_read> 查阅，不接收 <cw_patch> 补丁"
            @click="store.setAuthoringMode('brainstorm')"
          >
            💭 讨论模式
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :class="{ 'st-cw-btn--primary': store.authoringMode.value === 'patch' }"
            :disabled="store.isGenerating.value"
            title="改卡模式：允许模型输出结构化 <cw_patch> 提案进入右侧 Diff 审批队列"
            @click="store.setAuthoringMode('patch')"
          >
            🛠️ 改卡模式
          </button>
        </div>

        <button
          v-if="store.pendingDiffCount.value > 0"
          type="button"
          class="st-cw-badge st-cw-badge--success"
          style="cursor: pointer;"
          @click="emit('open-diff-tab')"
        >
          ⚖️ 待审 Diff ({{ store.pendingDiffCount.value }}) →
        </button>
      </div>

      <!-- Authoring Blueprint Mount + Reference Document Attachment Bar (Phase 5A) -->
      <div class="st-cw-composer-tools">
        <div class="st-cw-blueprint-picker">
          <label class="st-cw-blueprint-label" for="st_cw_thread_blueprint">📐 配方</label>
          <select
            id="st_cw_thread_blueprint"
            class="st-cw-select st-cw-blueprint-select"
            :value="store.activeThread.value.activeBlueprintId ?? ''"
            :disabled="store.threadReadError.value !== null || store.isGenerating.value"
            aria-label="当前会话挂载的制卡经验配方"
            @change="handleBlueprintSelectChange"
          >
            <option value="">不挂载经验配方</option>
            <option
              v-for="bp in store.config.authoringBlueprints ?? []"
              :key="bp.id"
              :value="bp.id"
            >
              {{ bp.name }}
            </option>
          </select>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            title="打开制卡经验配方库（新建、编辑或从当前绑定卡提炼）"
            @click="emit('open-blueprints-tab')"
          >
            管理
          </button>
        </div>

        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="isParsingAttachment || store.threadReadError.value !== null"
            title="选择或拖入本地参考文档（.txt / .md / .csv / .docx，支持 UTF-8 / GB18030 自动防乱码）"
            @click="triggerDocFilePicker"
          >
            {{ isParsingAttachment ? '解析文档中…' : '📎 附加参考文档' }}
          </button>
          <input
            ref="docFileInputEl"
            type="file"
            multiple
            accept=".txt,.md,.markdown,.csv,.docx,text/plain,text/markdown,text/csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            class="st-cw-sr-only"
            @change="handleDocFileChange"
          />
        </div>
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

      <div v-if="store.activeQuickPrompts.value.length > 0" class="st-cw-capsules">
        <button
          v-for="chip in store.activeQuickPrompts.value"
          :key="`${chip.packId}-${chip.id}`"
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
          :title="`[${chip.packName}] ${chip.action === 'send' ? '点击立即发送' : '点击填入输入框'}\n${chip.prompt}`"
          @click="handleQuickPromptClick(chip)"
        >
          <span>{{ chip.label }}</span>
          <span class="st-cw-capsule-kind">{{ chip.action === 'send' ? '⚡' : '✎' }}</span>
        </button>
      </div>

      <div class="st-cw-composer-row">
        <textarea
          ref="composerEl"
          v-model="store.draftInput.value"
          class="st-cw-textarea st-cw-composer-input"
          rows="2"
          :disabled="store.threadReadError.value !== null"
          :placeholder="
            store.boundAsset.value && store.authoringMode.value === 'patch'
              ? '输入改卡需求，模型将输出结构化 Diff 提案供勾选落盘…（Ctrl/Cmd + Enter 发送）'
              : '输入角色灵感、世界观拆解要求或润色需求…（Ctrl/Cmd + Enter 发送）'
          "
          @keydown="handleComposerKeydown"
        />

        <div class="st-cw-composer-actions">
          <button
            v-if="store.isGenerating.value"
            type="button"
            class="st-cw-btn st-cw-btn--danger"
            @click="store.stopActiveGeneration()"
          >
            ■ 停止
          </button>
          <button
            v-else
            type="button"
            class="st-cw-btn st-cw-btn--primary"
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

    <!-- Phase 6A (§3.3): Context Limit Overflow Intercept Dialog -->
    <ContextOverflowPanel
      :state="store.pendingContextOverflow.value"
      :busy="store.isGenerating.value"
      @resolve="(action) => store.resolveContextOverflow(action)"
    />
  </section>
</template>
