<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import type { WorkbenchMessage } from '@/types';
import type { ActiveQuickPromptChip, WorkbenchStore } from '@/state/workbenchStore';
import MessageItem from './MessageItem.vue';
import PromptPreviewDrawer from './PromptPreviewDrawer.vue';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const emit = defineEmits<{
  (e: 'open-preset-tab'): void;
  (e: 'open-packs-tab'): void;
  (e: 'open-scratchpad-tab'): void;
}>();

const messagesEl = ref<HTMLElement | null>(null);
const composerEl = ref<HTMLTextAreaElement | null>(null);

const isRenamingThread = ref(false);
const renameDraft = ref('');
const confirmDeleteThread = ref(false);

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

async function handleSelectThread(event: Event): Promise<void> {
  const target = event.target as HTMLSelectElement;
  confirmDeleteThread.value = false;
  await props.store.selectThread(target.value);
  await nextTick();
  scrollToBottom(true);
}

async function handleCreateThread(): Promise<void> {
  confirmDeleteThread.value = false;
  await props.store.createThread();
  composerEl.value?.focus();
}

async function handleDeleteThread(): Promise<void> {
  if (!confirmDeleteThread.value) {
    confirmDeleteThread.value = true;
    return;
  }
  confirmDeleteThread.value = false;
  await props.store.deleteThread(props.store.activeThread.value.id);
}

async function handleSend(): Promise<void> {
  if (props.store.isGenerating.value || !props.store.draftInput.value.trim()) {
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
    if (props.store.isGenerating.value || !props.store.tavernHelperAvailable.value) {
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
          :value="store.activeThread.value.id"
          aria-label="切换写卡对话线程"
          @change="handleSelectThread"
        >
          <option
            v-for="thread in store.threadsIndex.threads"
            :key="thread.id"
            :value="thread.id"
          >
            {{ thread.title }} ({{ thread.messageCount }})
          </option>
        </select>

        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          title="新建写卡对话"
          @click="handleCreateThread"
        >
          + 新建
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          title="重命名当前对话"
          @click="startRenameThread"
        >
          重命名
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :class="confirmDeleteThread ? 'st-cw-btn--danger' : 'st-cw-btn--ghost'"
          :title="confirmDeleteThread ? '再次点击确认删除当前对话' : '删除当前对话'"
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

    <!-- TavernHelper Availability Notice (Non-throwing) -->
    <div v-if="!store.tavernHelperAvailable.value" style="padding: 8px 12px 0;">
      <div class="st-cw-banner st-cw-banner--warn">
        <div>
          <strong>未检测到酒馆助手（JS-Slash-Runner / TavernHelper）</strong><br />
          流式写卡对话和预设只读映射需要启用 <code>JS-Slash-Runner</code>。您仍可正常编辑提示词积木与草稿本。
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

    <!-- Messages Stream -->
    <div ref="messagesEl" class="st-cw-messages">
      <div
        v-if="store.activeThread.value.messages.length === 0"
        class="st-cw-empty-state"
      >
        <h3>欢迎使用写卡工作台</h3>
        <p>
          可直接点选下方快捷提示词胶囊开始构思，或在右侧“积木”与“预设滤镜”中组合专属写卡上下文。所有预设过滤均在内存中只读执行，绝不修改磁盘预设文件。
        </p>
      </div>

      <MessageItem
        v-for="msg in store.activeThread.value.messages"
        :key="msg.id"
        :message="msg"
        :is-busy="store.isGenerating.value"
        @edit="(id, content) => store.editMessage(id, content)"
        @delete="(id) => store.deleteMessage(id)"
        @regenerate="(id) => store.regenerateAssistantMessage(id)"
        @pin="handlePinMessage"
      />
    </div>

    <!-- Quick-Prompt Capsules & Input Composer -->
    <div class="st-cw-composer-wrap">
      <div v-if="store.activeQuickPrompts.value.length > 0" class="st-cw-capsules">
        <button
          v-for="chip in store.activeQuickPrompts.value"
          :key="`${chip.packId}-${chip.id}`"
          type="button"
          class="st-cw-capsule"
          :disabled="chip.action === 'send' && (store.isGenerating.value || !store.tavernHelperAvailable.value)"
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
          placeholder="输入角色灵感、世界观拆解要求或润色需求…（Ctrl/Cmd + Enter 发送）"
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
            :disabled="!store.draftInput.value.trim() || !store.tavernHelperAvailable.value"
            @click="handleSend"
          >
            发送
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
