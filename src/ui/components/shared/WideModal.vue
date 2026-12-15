<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    subtitle?: string;
    size?: 'md' | 'lg' | 'xl';
    closeOnBackdrop?: boolean;
  }>(),
  {
    size: 'lg',
    closeOnBackdrop: true,
  },
);

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const dialogEl = ref<HTMLDialogElement | null>(null);
const titleId = `st_cw_wide_modal_title_${Math.random().toString(36).slice(2, 9)}`;
let pressedOutside = false;

function isPointerOutside(event: PointerEvent, el: HTMLDialogElement): boolean {
  const r = el.getBoundingClientRect();
  return (
    event.clientX < r.left ||
    event.clientX > r.right ||
    event.clientY < r.top ||
    event.clientY > r.bottom
  );
}

function syncDialogOpen(shouldOpen: boolean): void {
  const el = dialogEl.value;
  if (!el) return;
  if (shouldOpen) {
    if (!el.open) {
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
  } else if (el.open || el.hasAttribute('open')) {
    if (typeof el.close === 'function' && el.open) {
      el.close();
    } else {
      el.removeAttribute('open');
    }
  }
}

watch(
  () => props.open,
  async (val) => {
    await nextTick();
    syncDialogOpen(val);
  },
  { immediate: true },
);

onMounted(() => {
  if (props.open) {
    syncDialogOpen(true);
  }
});

onBeforeUnmount(() => {
  syncDialogOpen(false);
});

function handleNativeCancel(event: Event): void {
  event.preventDefault();
  emit('close');
}

function handleNativeClose(): void {
  if (dialogEl.value) {
    dialogEl.value.returnValue = '';
  }
  if (props.open) {
    emit('close');
  }
}

function handlePointerDown(event: PointerEvent): void {
  if (!props.closeOnBackdrop || !dialogEl.value) {
    pressedOutside = false;
    return;
  }
  // Fallback for browsers without native <dialog closedby="any">
  if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
    pressedOutside = false;
    return;
  }
  pressedOutside = isPointerOutside(event, dialogEl.value);
}

function handlePointerUp(event: PointerEvent): void {
  if (!pressedOutside || !props.closeOnBackdrop || !dialogEl.value) {
    pressedOutside = false;
    return;
  }
  pressedOutside = false;
  if (isPointerOutside(event, dialogEl.value)) {
    emit('close');
  }
}
</script>

<template>
  <dialog
    ref="dialogEl"
    class="st-cw-wide-dialog"
    :class="`st-cw-wide-dialog--${size}`"
    :closedby="closeOnBackdrop ? 'any' : 'none'"
    :aria-labelledby="titleId"
    @cancel="handleNativeCancel"
    @close="handleNativeClose"
    @pointerdown="handlePointerDown"
    @pointerup="handlePointerUp"
  >
    <template v-if="open">
      <header class="st-cw-wide-dialog-head">
        <div class="st-cw-wide-dialog-title-wrap">
          <h1 :id="titleId" class="st-cw-wide-dialog-title">{{ title }}</h1>
          <p v-if="subtitle" class="st-cw-wide-dialog-subtitle">{{ subtitle }}</p>
        </div>
        <div class="st-cw-toolbar-row st-cw-shrink-0">
          <slot name="header-actions" />
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            aria-label="关闭窗口"
            @click="emit('close')"
          >
            ✕
          </button>
        </div>
      </header>

      <div class="st-cw-wide-dialog-body">
        <slot />
      </div>

      <footer v-if="$slots.footer" class="st-cw-wide-dialog-foot">
        <slot name="footer" />
      </footer>
    </template>
  </dialog>
</template>
