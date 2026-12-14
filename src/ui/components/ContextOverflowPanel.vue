<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { ContextOverflowAction, ContextOverflowState } from '@/types';

const props = defineProps<{
  state: ContextOverflowState | null;
  busy?: boolean;
}>();

const emit = defineEmits<{
  (e: 'resolve', action: ContextOverflowAction): void;
}>();

const dialogEl = ref<HTMLDialogElement | null>(null);
const recentTurnsInput = ref(4);

const actionLabel = computed(() => {
  switch (props.state?.actionKind) {
    case 'regenerate':
      return '重新生成';
    case 'continue':
      return '续写';
    default:
      return '发送';
  }
});

const hasFoldableItems = computed(() => {
  if (!props.state) return false;
  return props.state.foldableReadCount > 0 || props.state.foldableAttachmentCount > 0;
});

watch(
  () => props.state,
  (next) => {
    const el = dialogEl.value;
    if (next) {
      recentTurnsInput.value = Math.max(0, next.suggestedRecentTurns);
      if (el && !el.open) {
        if (typeof el.showModal === 'function') {
          try {
            el.showModal();
          } catch {
            el.setAttribute('open', '');
          }
        } else {
          el.setAttribute('open', '');
        }
      }
    } else if (el && el.open) {
      if (typeof el.close === 'function') {
        el.close();
      } else {
        el.removeAttribute('open');
      }
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  const el = dialogEl.value;
  if (el?.open) {
    if (typeof el.close === 'function') {
      el.close();
    } else {
      el.removeAttribute('open');
    }
  }
});

function handleCancelEvent(event: Event): void {
  event.preventDefault();
  if (!props.busy) {
    emit('resolve', { kind: 'cancel' });
  }
}

function handleRecentTurnsSubmit(): void {
  const n = Math.max(0, Math.floor(Number(recentTurnsInput.value) || 0));
  emit('resolve', { kind: 'recent_turns', turns: n });
}
</script>

<template>
  <dialog
    ref="dialogEl"
    class="st-cw-dialog st-cw-overflow-dialog"
    aria-labelledby="st_cw_overflow_title"
    @cancel="handleCancelEvent"
  >
    <div v-if="state" class="st-cw-overflow-card">
      <div class="st-cw-overflow-head">
        <h2 id="st_cw_overflow_title" class="st-cw-dialog-title">
          上下文超出输入上限（已拦截{{ actionLabel }}）
        </h2>
        <span class="st-cw-badge st-cw-badge--danger">
          {{ state.metrics.measuredTokens.toLocaleString() }} / {{ (state.metrics.inputBudget ?? 0).toLocaleString() }} tokens
        </span>
      </div>

      <p class="st-cw-text-secondary st-cw-text-sm">
        当前请求需要
        <strong>{{ state.metrics.measuredTokens.toLocaleString() }}</strong> tokens（{{
          state.metrics.tokenCountSource === 'host_exact' ? '宿主精确计数' : '估算值'
        }}），超出可用输入预算
        <strong>{{ (state.metrics.inputBudget ?? 0).toLocaleString() }}</strong> tokens（宿主上下文
        {{ (state.metrics.hostMaxContext ?? 0).toLocaleString() }} − 输出上限
        {{ (state.metrics.effectiveMaxOutputTokens ?? 0).toLocaleString() }}）。
      </p>

      <div v-if="state.note" class="st-cw-banner st-cw-banner--warn">
        <span>{{ state.note }}</span>
      </div>

      <div class="st-cw-overflow-options">
        <div class="st-cw-overflow-option">
          <div class="st-cw-overflow-option-info">
            <strong>1. 折叠更早的查阅结果和附件</strong>
            <span class="st-cw-text-muted st-cw-text-xs">
              本次发送临时折叠 {{ state.foldableReadCount }} 条查阅结果与 {{ state.foldableAttachmentCount }} 个附件，不修改已保存消息。
            </span>
          </div>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="busy || !hasFoldableItems"
            @click="emit('resolve', { kind: 'fold_reads_and_attachments' })"
          >
            {{ hasFoldableItems ? '折叠并重算' : '无可折叠项' }}
          </button>
        </div>

        <div class="st-cw-overflow-option">
          <div class="st-cw-overflow-option-info">
            <strong>2. 本次只发送最近 N 轮</strong>
            <span class="st-cw-text-muted st-cw-text-xs">
              当前共 {{ state.totalUserTurns }} 轮历史；历史不会被删除，仅本次请求不发更早对话。
            </span>
          </div>
          <div class="st-cw-toolbar-row">
            <label class="st-cw-sr-only" for="st_cw_overflow_recent_n">保留轮数</label>
            <input
              id="st_cw_overflow_recent_n"
              v-model.number="recentTurnsInput"
              type="number"
              min="0"
              :max="Math.max(state.totalUserTurns, 1)"
              class="st-cw-input st-cw-input--compact-num"
              :disabled="busy || state.totalUserTurns === 0"
            />
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
              :disabled="busy || state.totalUserTurns === 0"
              @click="handleRecentTurnsSubmit"
            >
              按此轮数重算
            </button>
          </div>
        </div>
      </div>

      <div class="st-cw-overflow-footer">
        <button
          type="button"
          class="st-cw-btn st-cw-btn--warn"
          :disabled="busy"
          @click="emit('resolve', { kind: 'send_anyway' })"
        >
          3. 仍然发送
        </button>
        <button
          type="button"
          class="st-cw-btn"
          autofocus
          :disabled="busy"
          @click="emit('resolve', { kind: 'cancel' })"
        >
          4. 取消
        </button>
      </div>
    </div>
  </dialog>
</template>
