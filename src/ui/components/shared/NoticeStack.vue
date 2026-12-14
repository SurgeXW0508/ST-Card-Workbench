<script setup lang="ts">
import { computed, ref } from 'vue';

export interface NoticeStackAction {
  label: string;
  variant?: 'primary' | 'danger' | 'warn' | 'ghost' | 'default';
  disabled?: boolean;
  onClick: () => void;
}

export interface NoticeStackItem {
  id: string;
  level: 'danger' | 'warn' | 'info' | 'success';
  message: string;
  priority?: number;
  dismissible?: boolean;
  actions?: readonly NoticeStackAction[];
  onDismiss?: () => void;
}

const props = withDefaults(
  defineProps<{
    items: readonly NoticeStackItem[];
    maxVisible?: number;
    compact?: boolean;
  }>(),
  {
    maxVisible: 2,
    compact: false,
  },
);

const showAll = ref(false);

const LEVEL_RANK: Record<NoticeStackItem['level'], number> = {
  danger: 0,
  warn: 1,
  info: 2,
  success: 3,
};

const sortedItems = computed(() =>
  [...props.items].sort((a, b) => {
    const prioA = a.priority ?? LEVEL_RANK[a.level];
    const prioB = b.priority ?? LEVEL_RANK[b.level];
    return prioA - prioB;
  }),
);

const visibleItems = computed(() =>
  showAll.value ? sortedItems.value : sortedItems.value.slice(0, props.maxVisible),
);

const hiddenCount = computed(() =>
  Math.max(0, sortedItems.value.length - visibleItems.value.length),
);

function actionBtnClass(variant?: NoticeStackAction['variant']): string {
  switch (variant) {
    case 'primary':
      return 'st-cw-btn--primary';
    case 'danger':
      return 'st-cw-btn--danger';
    case 'warn':
      return 'st-cw-btn--warn';
    case 'ghost':
      return 'st-cw-btn--ghost';
    default:
      return '';
  }
}
</script>

<template>
  <div v-if="sortedItems.length > 0" class="st-cw-notice-stack" :class="{ 'st-cw-notice-stack--compact': compact }">
    <div
      v-for="item in visibleItems"
      :key="item.id"
      class="st-cw-banner"
      :class="`st-cw-banner--${item.level}`"
    >
      <span class="st-cw-notice-text">{{ item.message }}</span>
      <div v-if="(item.actions && item.actions.length > 0) || item.dismissible" class="st-cw-toolbar-row">
        <button
          v-for="(act, idx) in item.actions ?? []"
          :key="`${item.id}-act-${idx}`"
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :class="actionBtnClass(act.variant)"
          :disabled="act.disabled"
          @click="act.onClick()"
        >
          {{ act.label }}
        </button>
        <button
          v-if="item.dismissible && item.onDismiss"
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          aria-label="关闭提示"
          @click="item.onDismiss()"
        >
          ✕
        </button>
      </div>
    </div>

    <button
      v-if="hiddenCount > 0 || (showAll && sortedItems.length > maxVisible)"
      type="button"
      class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost st-cw-notice-toggle"
      @click="showAll = !showAll"
    >
      {{ showAll ? '收起多余提示 ▲' : `还有 ${hiddenCount} 条提示 ▼` }}
    </button>
  </div>
</template>
