<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import type { WorkbenchMessage } from '@/types';
import type { ActiveQuickPromptChip, WorkbenchStore } from '@/state/workbenchStore';
import MessageItem from './MessageItem.vue';
import PromptPreviewDrawer from './PromptPreviewDrawer.vue';

const props = defineProps<{
  store: WorkbenchStore;
  guardUnsaved?: (action: () => void | Promise<void>) => void;
}>();

const emit = defineEmits<{
  (e: 'open-preset-tab'): void;
  (e: 'open-packs-tab'): void;
  (e: 'open-scratchpad-tab'): void;
  (e: 'open-diff-tab'): void;
  (e: 'open-assets-tab'): void;
}>();

const messagesEl = ref<HTMLElement | null>(null);
const composerEl = ref<HTMLTextAreaElement | null>(null);

const isRenamingThread = ref(false);
const renameDraft = ref('');
const confirmDeleteThread = ref(false);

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
  if (
    props.store.isGenerating.value ||
    props.store.isWritingAsset.value ||
    props.store.threadReadError.value !== null ||
    Boolean(props.store.boundAssetBlockReason.value) ||
    !props.store.draftInput.value.trim()
  ) {
    return;
  }
  await nextTick();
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
  <section class="st-cw-chat">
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
        v-for="msg in store.activeThread.value.messages"
        :key="msg.id"
        :message="msg"
        :is-busy="
          store.isGenerating.value ||
          store.isWritingAsset.value ||
          Boolean(store.boundAssetBlockReason.value)
        "
        :has-bound-card="Boolean(store.boundAsset.value)"
        @edit="(id, content) => store.editMessage(id, content)"
        @delete="(id) => store.deleteMessage(id)"
        @regenerate="(id) => store.regenerateAssistantMessage(id)"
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
              !store.draftInput.value.trim() ||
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
  </section>
</template>
