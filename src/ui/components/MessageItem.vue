<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { WorkbenchMessage } from '@/types';
import { parseMessageSegments } from '@/domain/messageParser';
import { copyTextToClipboard } from '../utils/browserIo';
import ActionMenu, { type ActionMenuItem } from './shared/ActionMenu.vue';
import TwoStepConfirm from './shared/TwoStepConfirm.vue';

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
const confirmingDelete = ref(false);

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

const isQuickApplyBlocked = computed(() => {
  const diff = props.linkedDiff;
  if (!diff) return true;
  return (
    props.isBusy ||
    !props.hasBoundCard ||
    diff.hasShrinkWarning ||
    diff.conflictCount > 0
  );
});

const quickApplyTooltip = computed(() => {
  const diff = props.linkedDiff;
  if (!diff) return '';
  if (diff.conflictCount > 0) {
    return '存在基线冲突，请先在「提案」页逐项审阅并处理冲突后再写入';
  }
  if (diff.hasShrinkWarning) {
    return '包含字数大幅缩水项（跌破原长 65%），已禁用快捷直写，请先前往「提案」页审阅';
  }
  return '先自动留存写前滚动快照再安全写入，随时可一键回滚';
});

const overflowMenuItems = computed<ActionMenuItem[]>(() => {
  const items: ActionMenuItem[] = [
    {
      id: 'pin',
      label: pinnedFeedback.value ? '已固定到草稿 ✓' : '📌 固定到草稿',
      disabled: !props.message.content,
    },
    {
      id: 'edit',
      label: '✏️ 编辑消息',
      disabled: props.isBusy,
    },
  ];

  if (props.hasBoundCard && props.message.content) {
    if (props.message.role === 'assistant') {
      items.push({
        id: 'organize',
        label: '🛠️ 整理为提案',
        title: '切换至改卡模式并请模型将此内容整理为结构化提案',
        disabled: props.isBusy,
        separatorBefore: true,
      });
    }
    items.push(
      {
        id: 'fill_description',
        label: '📥 填入角色描述',
        separatorBefore: props.message.role !== 'assistant',
      },
      {
        id: 'fill_greeting',
        label: '📥 填入新开场白',
      },
      {
        id: 'fill_worldbook',
        label: '📥 填入新世界书条目',
      },
    );
  }

  items.push({
    id: 'delete',
    label: '🗑️ 删除消息',
    danger: true,
    disabled: props.isBusy,
    separatorBefore: true,
  });

  return items;
});

function handleMenuSelect(id: string): void {
  switch (id) {
    case 'pin':
      handlePin();
      break;
    case 'edit':
      startEdit();
      break;
    case 'organize':
      emit('organize-patch', props.message.content);
      break;
    case 'fill_description':
      emit('quick-fill', 'description', props.message.content);
      break;
    case 'fill_greeting':
      emit('quick-fill', 'greeting_new', props.message.content);
      break;
    case 'fill_worldbook':
      emit('quick-fill', 'worldbook_new', props.message.content);
      break;
    case 'delete':
      confirmingDelete.value = true;
      break;
  }
}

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

function confirmDeleteMessage(): void {
  confirmingDelete.value = false;
  emit('delete', props.message.id);
}
</script>

<template>
  <!-- Collapsed Read-Result Record -->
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
          {{ isReadFolded ? '上下文：已折叠' : '上下文：完整保留' }}
        </span>
        <span class="st-cw-flex-1">{{ message.readSummary || '已回填只读角色卡数据' }}</span>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          :disabled="isBusy"
          @click.stop.prevent="emit('toggle-read-collapse', message.id)"
        >
          {{ isReadFolded ? '展开进上下文' : '折叠出上下文' }}
        </button>
        <TwoStepConfirm
          label="删除"
          confirm-label="确认删除"
          variant="ghost"
          :disabled="isBusy"
          @confirm="emit('delete', message.id)"
        />
      </summary>
      <pre class="st-cw-preview-item-body st-cw-max-h-read">{{ message.content }}</pre>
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
          class="st-cw-badge st-cw-badge--success st-cw-clickable"
          title="点击打开提案审批队列"
          @click="emit('open-diff-tab')"
        >
          ⚖️ {{ message.patchSummary }} →
        </button>
      </div>

      <!-- Phase 6 §2 & §4.2: Always-visible actions limited to Copy + Regenerate; all others inside '⋯' -->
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
          v-if="message.role === 'assistant'"
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          :disabled="isBusy"
          @click="emit('regenerate', message.id)"
        >
          重生成
        </button>
        <ActionMenu
          :items="overflowMenuItems"
          aria-label="更多消息操作"
          @select="handleMenuSelect"
        />
      </div>
    </header>

    <!-- Two-step delete confirmation strip when triggered from '⋯' -->
    <div v-if="confirmingDelete" class="st-cw-banner st-cw-banner--danger">
      <span>确认从当前对话中删除这条消息？</span>
      <div class="st-cw-toolbar-row">
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
          :disabled="isBusy"
          @click="confirmDeleteMessage"
        >
          确认删除
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          @click="confirmingDelete = false"
        >
          取消
        </button>
      </div>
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
      <div class="st-cw-toolbar-row st-cw-justify-end">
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

      <!-- Protocol parse errors / mode notices -->
      <div v-if="message.protocolNotice" class="st-cw-banner st-cw-banner--warn st-cw-banner--col">
        <span class="st-cw-pre-wrap">{{ message.protocolNotice }}</span>
        <div class="st-cw-toolbar-row st-cw-justify-end">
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

      <!-- Reference Document Attachments -->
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
          <pre class="st-cw-preview-item-body st-cw-max-h-att">{{ att.content }}</pre>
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
        class="st-cw-text-block st-cw-text-muted"
      >
        正在等待模型响应…
      </p>

      <!-- Always-visible Length Truncation Guard & One-Click Continue -->
      <div
        v-if="message.role === 'assistant' && message.truncatedByLength"
        class="st-cw-banner st-cw-banner--warn st-cw-truncation-banner"
      >
        <span>
          ⚠️ 本条回复达到单次最大输出上限（<code>{{ message.finishReason || 'length' }}</code>）已被截断。可在「设置 → 兼容与预算」提高输出上限，或点击续写剩余内容：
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

      <!-- Always-visible Proposal Status & Safe Direct-Write Bar (Phase 6 §3.4) -->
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
              :disabled="isQuickApplyBlocked"
              :title="quickApplyTooltip"
              @click="emit('quick-apply-diff', message.id)"
            >
              直接写入 {{ linkedDiff.pendingCount }} 项（可回滚）
            </button>
            <span
              v-else-if="linkedDiff.appliedCount > 0"
              class="st-cw-badge st-cw-badge--success"
            >
              ✅ 已写入 ({{ linkedDiff.appliedCount }} 项)
            </span>
            <span
              v-if="linkedDiff.pendingCount > 0 && linkedDiff.hasShrinkWarning"
              class="st-cw-badge st-cw-badge--danger"
              title="含字数大幅缩水（跌破原长 65%）项，已禁用快捷写入，请先前往「提案」页审阅"
            >
              ⚠️ 含大幅缩水项（需先审阅）
            </span>
            <span
              v-if="linkedDiff.conflictCount > 0"
              class="st-cw-badge st-cw-badge--warn"
            >
              ⚠️ {{ linkedDiff.conflictCount }} 项冲突（需先审阅）
            </span>
          </div>

          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="emit('open-diff-tab')"
          >
            🔍 审阅提案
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
