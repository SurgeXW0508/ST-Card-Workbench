<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import {
  computeSplitDragOutcome,
  computeSplitKeyboardOutcome,
} from '@/domain/uiPrimitives';
import { clampSplitRatio, DEFAULT_SPLIT_RATIO } from '@/services/uiPrefs';

const props = withDefaults(
  defineProps<{
    ratio: number;
    collapsedPane: 'none' | 'left' | 'right';
    leftLabel?: string;
    rightLabel?: string;
  }>(),
  {
    leftLabel: '对话',
    rightLabel: '工作面板',
  },
);

const emit = defineEmits<{
  (e: 'change', payload: { splitRatio: number; collapsedPane: 'none' | 'left' | 'right' }): void;
  (e: 'commit', payload: { splitRatio: number; collapsedPane: 'none' | 'left' | 'right' }): void;
}>();

const containerEl = ref<HTMLElement | null>(null);
const isDragging = ref(false);
const dragRatio = ref(clampSplitRatio(props.ratio));
const dragCollapsed = ref<'none' | 'left' | 'right'>(props.collapsedPane);

const effectiveRatio = computed(() =>
  isDragging.value ? dragRatio.value : clampSplitRatio(props.ratio),
);
const effectiveCollapsed = computed(() =>
  isDragging.value ? dragCollapsed.value : props.collapsedPane,
);

const gridStyle = computed(() => {
  if (effectiveCollapsed.value === 'left') {
    return { '--st-cw-split-cols': '36px 6px minmax(0, 1fr)' };
  }
  if (effectiveCollapsed.value === 'right') {
    return { '--st-cw-split-cols': 'minmax(0, 1fr) 6px 36px' };
  }
  const pct = (effectiveRatio.value * 100).toFixed(2);
  return { '--st-cw-split-cols': `minmax(260px, ${pct}%) 6px minmax(260px, 1fr)` };
});

function cleanupWindowListeners(): void {
  if (typeof window === 'undefined') return;
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  window.removeEventListener('pointercancel', onPointerUp);
}

function onPointerMove(event: PointerEvent): void {
  if (!isDragging.value || !containerEl.value) return;
  const rect = containerEl.value.getBoundingClientRect();
  if (rect.width <= 0) return;
  const raw = (event.clientX - rect.left) / rect.width;
  const outcome = computeSplitDragOutcome(raw, dragRatio.value);
  dragRatio.value = outcome.splitRatio;
  dragCollapsed.value = outcome.collapsedPane;
  emit('change', outcome);
}

function onPointerUp(): void {
  if (!isDragging.value) return;
  isDragging.value = false;
  cleanupWindowListeners();
  emit('commit', {
    splitRatio: dragRatio.value,
    collapsedPane: dragCollapsed.value,
  });
}

function handlePointerDown(event: PointerEvent): void {
  if (event.button !== 0) return;
  event.preventDefault();
  (event.currentTarget as HTMLElement | null)?.focus();
  dragRatio.value = clampSplitRatio(props.ratio);
  dragCollapsed.value = props.collapsedPane;
  isDragging.value = true;
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }
}

function handleDoubleClick(): void {
  const payload = { splitRatio: DEFAULT_SPLIT_RATIO, collapsedPane: 'none' as const };
  emit('change', payload);
  emit('commit', payload);
}

function handleKeydown(event: KeyboardEvent): void {
  const outcome = computeSplitKeyboardOutcome(
    event.key,
    props.ratio,
    props.collapsedPane,
  );
  if (!outcome) return;
  event.preventDefault();
  emit('change', outcome);
  emit('commit', outcome);
}

function expandFromCollapsed(): void {
  const payload = { splitRatio: clampSplitRatio(props.ratio), collapsedPane: 'none' as const };
  emit('change', payload);
  emit('commit', payload);
}

onBeforeUnmount(() => {
  isDragging.value = false;
  cleanupWindowListeners();
});
</script>

<template>
  <main
    ref="containerEl"
    class="st-cw-split"
    :class="{ 'st-cw-split--dragging': isDragging }"
    :style="gridStyle"
  >
    <div v-if="effectiveCollapsed === 'left'" class="st-cw-split-rail">
      <button
        type="button"
        class="st-cw-split-rail-btn"
        :title="`展开${leftLabel}`"
        @click="expandFromCollapsed"
      >
        <span>▸</span>
        <span class="st-cw-split-rail-label">{{ leftLabel }}</span>
      </button>
    </div>
    <div v-else class="st-cw-pane st-cw-pane--left">
      <slot name="left" />
    </div>

    <div
      class="st-cw-split-handle"
      role="separator"
      aria-orientation="vertical"
      :aria-label="`调整${leftLabel}与${rightLabel}分栏宽度（双击或回车恢复 6:4 默认比例）`"
      :aria-valuenow="Math.round(effectiveRatio * 100)"
      aria-valuemin="25"
      aria-valuemax="78"
      tabindex="0"
      title="拖动调整分栏比例 · 双击恢复默认 6:4 · 方向键微调"
      @pointerdown="handlePointerDown"
      @dblclick="handleDoubleClick"
      @keydown="handleKeydown"
    >
      <span class="st-cw-split-grip" aria-hidden="true" />
    </div>

    <div v-if="effectiveCollapsed === 'right'" class="st-cw-split-rail">
      <button
        type="button"
        class="st-cw-split-rail-btn"
        :title="`展开${rightLabel}`"
        @click="expandFromCollapsed"
      >
        <span>◂</span>
        <span class="st-cw-split-rail-label">展开{{ rightLabel }}</span>
      </button>
    </div>
    <div v-else class="st-cw-pane st-cw-pane--right">
      <slot name="right" />
    </div>
  </main>
</template>
