<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { WorkbenchMessage } from '@/types';
import { parseMessageSegments } from '@/domain/messageParser';
import { copyTextToClipboard } from '../utils/browserIo';

const props = defineProps<{
  message: WorkbenchMessage;
  isBusy: boolean;
  hasBoundCard?: boolean;
  isReadFolded?: boolean;
  linkedDiff?: {
    totalCount: number;
    pendingCount: number;
    appliedCount: number;
    conflictCount: number;
    hasShrinkWarning: boolean;
  } | null;
  bubbleApplyStatus?: { type: 'info' | 'warn' | 'danger'; text: string } | null;
}>();

const emit = defineEmits<{
  (e: 'edit', messageId: string, content: string): void;
  (e: 'delete', messageId: string): void;
  (e: 'regenerate', messageId: string): void;
  (e: 'continue', messageId: string): void;
  (e: 'pin', message: WorkbenchMessage): void;
  (e: 'organize-patch', content: string): void;
  (e: 'quick-fill', target: 'description' | 'greeting_new' | 'worldbook_new', content: string): void;
  (e: 'open-diff-tab'): void;
  (e: 'toggle-read-collapse', messageId: string): void;
  (e: 'toggle-attachment-collapse', messageId: string, attachmentId: string): void;
  (e: 'quick-apply-diff', messageId: string): void;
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
  <!-- Collapsed Read-Result Record (§2.3 item 4 & Phase 5A context collapse toggle) -->
  <article v-if="isReadResult" class="st-cw-msg st-cw-msg--read-result">
    <details class="st-cw-read-accordion">
      <summary class="st-cw-read-summary">
        <span class="st-cw-badge st-cw-badge--accent">📖 查阅记录</span>
        <span
          class="st-cw-badge"
          :class="isReadFolded ? '' : 'st-cw-badge--success'"
          :title="
            isReadFolded
              ? '当前在后续请求中仅发简短占位摘要；点击右侧按钮可展开全文进上下文'
              : '当前完整保留在后续请求的上下文中；点击右侧按钮可手动折叠省 Token'
          "
        >
          {{ isReadFolded ? '上下文: 已折叠' : '上下文: 完整保留' }}
        </span>
        <span style="flex: 1 1 auto;">{{ message.readSummary || '已回填只读角色卡数据' }}</span>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          :disabled="isBusy"
          @click.stop.prevent="emit('toggle-read-collapse', message.id)"
        >
          {{ isReadFolded ? '📖 展开进上下文' : '📥 折叠出上下文' }}
        </button>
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

      <!-- Reference Document Attachments (Phase 5A §3.1 item 5) -->
      <div v-if="message.attachments && message.attachments.length > 0" class="st-cw-attachments-list">
        <details
          v-for="att in message.attachments"
          :key="att.id"
          class="st-cw-attachment-card"
        >
          <summary class="st-cw-read-summary">
            <span class="st-cw-badge st-cw-badge--accent">📄 {{ att.fileName }}</span>
            <span class="st-cw-badge">{{ att.fileType.toUpperCase() }}</span>
            <span class="st-cw-badge">{{ att.charCount.toLocaleString() }} 字</span>
            <span v-if="att.encoding" class="st-cw-badge">{{ att.encoding }}</span>
            <span
              class="st-cw-badge"
              :class="att.collapsed ? '' : 'st-cw-badge--success'"
            >
              {{ att.collapsed ? '已折叠出上下文' : '上下文已注入' }}
            </span>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              :disabled="isBusy"
              @click.stop.prevent="emit('toggle-attachment-collapse', message.id, att.id)"
            >
              {{ att.collapsed ? '展开进上下文' : '折叠出上下文' }}
            </button>
          </summary>
          <pre class="st-cw-preview-item-body" style="max-height: 240px;">{{ att.content }}</pre>
        </details>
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

      <!-- Length Truncation Guard & One-Click Continue (Phase 5A §3.1 item 1) -->
      <div
        v-if="message.role === 'assistant' && message.truncatedByLength"
        class="st-cw-banner st-cw-banner--warn st-cw-truncation-banner"
      >
        <span>
          ⚠️ 本条回复达到单次最大输出上限（<code>{{ message.finishReason || 'length' }}</code>）已被截断。建议在上方摘要抽屉提高「输出 max_tokens 覆写」，或直接续写剩余内容：
        </span>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
          :disabled="isBusy"
          @click="emit('continue', message.id)"
        >
          ▶️ 一键续写
        </button>
      </div>

      <button
        v-else-if="message.role === 'assistant' && message.status === 'done' && !message.finishReason && message.continuationScope"
        type="button"
        class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
        :disabled="isBusy"
        title="宿主未返回结束原因。如回复不完整，可从末尾继续。"
        @click="emit('continue', message.id)"
      >
        继续写
      </button>

      <!-- Bubble One-Click Write to SillyTavern Bar (Phase 5A §3.1 item 4) -->
      <div
        v-if="message.role === 'assistant' && linkedDiff && linkedDiff.totalCount > 0"
        class="st-cw-bubble-apply-wrap"
      >
        <div class="st-cw-bubble-apply-bar">
          <div class="st-cw-toolbar-row">
            <button
              v-if="linkedDiff.pendingCount > 0"
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
              :disabled="isBusy || !hasBoundCard"
              title="复用双向互斥锁、新鲜读冲突校验与写前滚动快照，安全写入宿主酒馆（可随时一键回滚）"
              @click="emit('quick-apply-diff', message.id)"
            >
              ⚡ 一键写入酒馆 ({{ linkedDiff.pendingCount }}项)
            </button>
            <span
              v-else-if="linkedDiff.appliedCount > 0"
              class="st-cw-badge st-cw-badge--success"
            >
              ✅ 已写入酒馆 ({{ linkedDiff.appliedCount }}项)
            </span>
            <span
              v-if="linkedDiff.pendingCount > 0 && linkedDiff.hasShrinkWarning"
              class="st-cw-badge st-cw-badge--danger"
              title="本批提案含字数大幅缩水（跌破原长 65%）条目，建议先审阅 Diff"
            >
              ⚠️ 含字数大幅缩水项
            </span>
            <span
              v-if="linkedDiff.conflictCount > 0"
              class="st-cw-badge st-cw-badge--warn"
            >
              ⚠️ {{ linkedDiff.conflictCount }} 项基线冲突
            </span>
          </div>

          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="emit('open-diff-tab')"
          >
            🔍 审阅 Diff
          </button>
        </div>

        <div
          v-if="bubbleApplyStatus"
          class="st-cw-banner"
          :class="`st-cw-banner--${bubbleApplyStatus.type}`"
        >
          <span>{{ bubbleApplyStatus.text }}</span>
        </div>
      </div>
    </div>
  </article>
</template>
