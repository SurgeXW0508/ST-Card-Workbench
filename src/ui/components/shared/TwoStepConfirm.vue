<script setup lang="ts">
import { ref } from 'vue';
import {
  transitionConfirmState,
  type TwoStepConfirmState,
} from '@/domain/uiPrimitives';

const props = withDefaults(
  defineProps<{
    label: string;
    confirmLabel?: string;
    cancelLabel?: string;
    variant?: 'danger' | 'warn' | 'default' | 'ghost';
    size?: 'sm' | 'md';
    disabled?: boolean;
    title?: string;
  }>(),
  {
    confirmLabel: '确认',
    cancelLabel: '取消',
    variant: 'danger',
    size: 'sm',
    disabled: false,
    title: undefined,
  },
);

const emit = defineEmits<{
  (e: 'confirm'): void;
}>();

const state = ref<TwoStepConfirmState>('idle');

function handleTrigger(): void {
  if (props.disabled) return;
  const res = transitionConfirmState(state.value, 'trigger');
  state.value = res.nextState;
}

function handleConfirm(): void {
  if (props.disabled) return;
  const res = transitionConfirmState(state.value, 'confirm');
  state.value = res.nextState;
  if (res.shouldExecute) {
    emit('confirm');
  }
}

function handleCancel(): void {
  state.value = transitionConfirmState(state.value, 'cancel').nextState;
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && state.value === 'confirming') {
    event.stopPropagation();
    handleCancel();
  }
}

function variantClass(variant: string): string {
  switch (variant) {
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
  <span class="st-cw-confirm-inline" @keydown="handleKeydown">
    <button
      v-if="state === 'idle'"
      type="button"
      class="st-cw-btn"
      :class="[size === 'sm' ? 'st-cw-btn--sm' : '', variantClass(variant)]"
      :disabled="disabled"
      :title="title"
      @click.stop="handleTrigger"
    >
      {{ label }}
    </button>
    <template v-else>
      <button
        type="button"
        class="st-cw-btn"
        :class="[size === 'sm' ? 'st-cw-btn--sm' : '', variant === 'warn' ? 'st-cw-btn--warn' : 'st-cw-btn--danger']"
        :disabled="disabled"
        @click.stop="handleConfirm"
      >
        {{ confirmLabel }}
      </button>
      <button
        type="button"
        class="st-cw-btn"
        :class="size === 'sm' ? 'st-cw-btn--sm' : ''"
        @click.stop="handleCancel"
      >
        {{ cancelLabel }}
      </button>
    </template>
  </span>
</template>
