<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { WorkbenchMessage } from '@/types';
import { parseMessageSegments } from '@/domain/messageParser';
import { copyTextToClipboard } from '../utils/browserIo';

const props = defineProps<{
  message: WorkbenchMessage;
  isBusy: boolean;
  hasBoundCard?: boolean;
}>();

const emit = defineEmits<{
  (e: 'edit', messageId: string, content: string): void;
  (e: 'delete', messageId: string): void;
  (e: 'regenerate', messageId: string): void;
  (e: 'pin', message: WorkbenchMessage): void;
  (e: 'organize-patch', content: string): void;
  (e: 'quick-fill', target: 'description' | 'greeting_new' | 'worldbook_new', content: string): void;
  (e: 'open-diff-tab'): void;
}>();

const isEditing = ref(false);
const editDraft = ref('');
const copiedMessage = ref(false);
const copiedCodeIndex = ref<number | null>(null);
const pinnedFeedback = ref(false);
const showQuickFillMenu = ref(false);

const activeTimers = new Set<ReturnType<typeof setTimeout>>();

function scheduleFeedbackReset(fn: () => void): void {
  const timer = setTimeout(() => {
    activeTimers.delete(timer);
    fn();
  }, 1500);
  activeTimers.add(timer);
}

onBeforeUnmount(() => {
  for (const timer of activeTimers) {
    clearTimeout(timer);
  }
  activeTimers.clear();
});

const segments = computed(() => parseMessageSegments(props.message.content));

const isReadResult = computed(() => props.message.kind === 'read_result');

const roleLabel = computed(() => {
  if (isReadResult.value) return '按需查阅回填';
  if (props.message.role === 'user') return '你';
  if (props.message.role === 'assistant') return '写卡助手';
  return '系统';
});

function startEdit(): void {
  editDraft.value = props.message.content;
  isEditing.value = true;
}

function saveEdit(): void {
  emit('edit', props.message.id, editDraft.value);
  isEditing.value = false;
}

function cancelEdit(): void {
  isEditing.value = false;
}

async function copyFullMessage(): Promise<void> {
  const ok = await copyTextToClipboard(props.message.content);
  if (ok) {
    copiedMessage.value = true;
    scheduleFeedbackReset(() => {
      copiedMessage.value = false;
    });
  }
}

async function copyCodeBlock(code: string, idx: number): Promise<void> {
  const ok = await copyTextToClipboard(code);
  if (ok) {
    copiedCodeIndex.value = idx;
    scheduleFeedbackReset(() => {
      if (copiedCodeIndex.value === idx) {
        copiedCodeIndex.value = null;
      }
    });
  }
}

function handlePin(): void {
  emit('pin', props.message);
  pinnedFeedback.value = true;
  scheduleFeedbackReset(() => {
    pinnedFeedback.value = false;
  });
}

function handleQuickFill(target: 'description' | 'greeting_new' | 'worldbook_new'): void {
  showQuickFillMenu.value = false;
  emit('quick-fill', target, props.message.content);
}
</script>

<template>
  <!-- Collapsed Read-Result Record (§2.3 item 4) -->
  <article v-if="isReadResult" class="st-cw-msg st-cw-msg--read-result">
    <details class="st-cw-read-accordion">
      <summary class="st-cw-read-summary">
        <span class="st-cw-badge st-cw-badge--accent">📖 查阅记录</span>
        <span style="flex: 1 1 auto;">{{ message.readSummary || '已回填只读角色卡数据' }}</span>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          :disabled="isBusy"
          @click.stop.prevent="emit('delete', message.id)"
        >
          删除
        </button>
      </summary>
      <pre class="st-cw-preview-item-body" style="max-height: 260px;">{{ message.content }}</pre>
    </details>
  </article>

  <!-- Normal Chat Message -->
  <article
    v-else
    class="st-cw-msg"
    :class="{
      'st-cw-msg--user': message.role === 'user',
      'st-cw-msg--error': message.status === 'error',
    }"
  >
    <header class="st-cw-msg-head">
      <div class="st-cw-msg-meta">
        <span>{{ roleLabel }}</span>
        <span v-if="message.status === 'streaming'" class="st-cw-badge st-cw-badge--accent">
          生成中…
        </span>
        <span v-else-if="message.status === 'stopped'" class="st-cw-badge st-cw-badge--warn">
          已停止
        </span>
        <span v-else-if="message.status === 'error'" class="st-cw-badge st-cw-badge--danger">
          生成失败
        </span>
        <button
          v-if="message.patchSummary"
          type="button"
          class="st-cw-badge st-cw-badge--success"
          style="cursor: pointer;"
          title="点击打开 Diff 审批队列"
          @click="emit('open-diff-tab')"
        >
          ⚖️ {{ message.patchSummary }} →
        </button>
      </div>

      <div v-if="!isEditing" class="st-cw-msg-actions">
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          :disabled="!message.content"
          @click="copyFullMessage"
        >
          {{ copiedMessage ? '已复制 ✓' : '复制' }}
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          :disabled="!message.content"
          @click="handlePin"
        >
          {{ pinnedFeedback ? '已固定 ✓' : '📌 草稿' }}
        </button>
        <button
          v-if="hasBoundCard && message.content"
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          @click="showQuickFillMenu = !showQuickFillMenu"
        >
          📥 填入资产
        </button>
        <button
          v-if="hasBoundCard && message.role === 'assistant' && message.content"
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          :disabled="isBusy"
          title="切换至改卡模式并请模型将此内容整理为结构化 <cw_patch> 提案"
          @click="emit('organize-patch', message.content)"
        >
          🛠️ 整理为提案
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          :disabled="isBusy"
          @click="startEdit"
        >
          编辑
        </button>
        <button
          v-if="message.role === 'assistant'"
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          :disabled="isBusy"
          @click="emit('regenerate', message.id)"
        >
          重生成
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          :disabled="isBusy"
          @click="emit('delete', message.id)"
        >
          删除
        </button>
      </div>
    </header>

    <!-- One-click Quick Fill Bar -->
    <div v-if="showQuickFillMenu && hasBoundCard" class="st-cw-toolbar-row" style="justify-content: flex-end;">
      <button type="button" class="st-cw-btn st-cw-btn--sm" @click="handleQuickFill('description')">
        填入角色描述
      </button>
      <button type="button" class="st-cw-btn st-cw-btn--sm" @click="handleQuickFill('greeting_new')">
        填入新开场白
      </button>
      <button type="button" class="st-cw-btn st-cw-btn--sm" @click="handleQuickFill('worldbook_new')">
        填入新世界书条目
      </button>
      <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost" @click="showQuickFillMenu = false">
        取消
      </button>
    </div>

    <details v-if="message.reasoning" class="st-cw-reasoning">
      <summary>思考过程 ({{ message.reasoning.length }} 字)</summary>
      <pre class="st-cw-reasoning-body">{{ message.reasoning }}</pre>
    </details>

    <div v-if="isEditing" class="st-cw-field">
      <textarea
        v-model="editDraft"
        class="st-cw-textarea"
        rows="6"
      />
      <div class="st-cw-toolbar-row" style="justify-content: flex-end;">
        <button type="button" class="st-cw-btn st-cw-btn--sm" @click="cancelEdit">取消</button>
        <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--primary" @click="saveEdit">
          保存修改
        </button>
      </div>
    </div>

    <div v-else class="st-cw-msg-content">
      <div
        v-if="message.errorMessage"
        class="st-cw-banner"
        :class="message.status === 'error' ? 'st-cw-banner--danger' : 'st-cw-banner--warn'"
      >
        <span>{{ message.errorMessage }}</span>
      </div>

      <!-- Protocol parse errors / mode notices (§2.3 item 2 & 7) -->
      <div v-if="message.protocolNotice" class="st-cw-banner st-cw-banner--warn" style="flex-direction: column; align-items: stretch;">
        <span style="white-space: pre-wrap;">{{ message.protocolNotice }}</span>
        <div class="st-cw-toolbar-row" style="justify-content: flex-end;">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="copyFullMessage"
          >
            复制原始输出
          </button>
          <button
            v-if="message.role === 'assistant'"
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="isBusy"
            @click="emit('regenerate', message.id)"
          >
            重新生成
          </button>
        </div>
      </div>

      <template v-if="segments.length > 0">
        <template v-for="(seg, idx) in segments" :key="idx">
          <p v-if="seg.type === 'text'" class="st-cw-text-block">{{ seg.content }}</p>
          <div v-else class="st-cw-code-block">
            <div class="st-cw-code-head">
              <span>{{ seg.lang || 'text' }}</span>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                @click="copyCodeBlock(seg.content, idx)"
              >
                {{ copiedCodeIndex === idx ? '已复制 ✓' : '复制代码' }}
              </button>
            </div>
            <pre class="st-cw-code-pre"><code>{{ seg.content }}</code></pre>
          </div>
        </template>
      </template>

      <p
        v-else-if="message.status === 'streaming'"
        class="st-cw-text-block"
        style="color: var(--st-cw-text-muted);"
      >
        正在等待模型响应…
      </p>
    </div>
  </article>
</template>
