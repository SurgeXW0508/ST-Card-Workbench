<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue';

export interface ActionMenuItem {
  id: string;
  label: string;
  title?: string;
  danger?: boolean;
  disabled?: boolean;
  active?: boolean;
  checked?: boolean;
  separatorBefore?: boolean;
}

const props = withDefaults(
  defineProps<{
    items: readonly ActionMenuItem[];
    triggerLabel?: string;
    triggerTitle?: string;
    triggerClass?: string;
    ariaLabel?: string;
    align?: 'left' | 'right';
    disabled?: boolean;
  }>(),
  {
    triggerLabel: '⋯',
    triggerTitle: '更多操作',
    triggerClass: 'st-cw-btn st-cw-btn--sm st-cw-btn--ghost',
    ariaLabel: '更多操作',
    align: 'right',
    disabled: false,
  },
);

const emit = defineEmits<{
  (e: 'select', id: string): void;
}>();

const isOpen = ref(false);
const wrapEl = ref<HTMLElement | null>(null);
const triggerEl = ref<HTMLButtonElement | null>(null);
const menuEl = ref<HTMLElement | null>(null);

function detachOutsideListeners(): void {
  if (typeof document === 'undefined') return;
  document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
  document.removeEventListener('keydown', handleGlobalKeydown, true);
}

function closeMenu(restoreFocus = false): void {
  if (!isOpen.value) return;
  isOpen.value = false;
  detachOutsideListeners();
  if (restoreFocus) {
    triggerEl.value?.focus();
  }
}

function handleOutsidePointerDown(event: PointerEvent): void {
  const target = event.target as Node | null;
  if (wrapEl.value && target && wrapEl.value.contains(target)) {
    return;
  }
  closeMenu(false);
}

function handleGlobalKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.stopPropagation();
    closeMenu(true);
  }
}

async function openMenu(focusFirst: boolean): Promise<void> {
  if (props.disabled) return;
  isOpen.value = true;
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    document.addEventListener('keydown', handleGlobalKeydown, true);
  }
  if (focusFirst) {
    await nextTick();
    const first = getEnabledButtons()[0];
    first?.focus();
  }
}

function toggleMenu(): void {
  if (isOpen.value) {
    closeMenu(false);
  } else {
    void openMenu(false);
  }
}

function getEnabledButtons(): HTMLButtonElement[] {
  if (!menuEl.value) return [];
  return Array.from(menuEl.value.querySelectorAll<HTMLButtonElement>('button[role^="menuitem"]'))
    .filter((btn) => !btn.disabled);
}

function handleTriggerKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
    if (!isOpen.value) {
      event.preventDefault();
      void openMenu(true);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      getEnabledButtons()[0]?.focus();
    }
  }
}

function handleMenuKeydown(event: KeyboardEvent): void {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Tab'].includes(event.key)) return;
  if (event.key === 'Tab') {
    closeMenu(false);
    return;
  }
  const buttons = getEnabledButtons();
  if (buttons.length === 0) return;
  const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
  let nextIdx = 0;
  if (event.key === 'Home') nextIdx = 0;
  else if (event.key === 'End') nextIdx = buttons.length - 1;
  else if (event.key === 'ArrowUp') nextIdx = idx <= 0 ? buttons.length - 1 : idx - 1;
  else nextIdx = idx < 0 || idx >= buttons.length - 1 ? 0 : idx + 1;
  event.preventDefault();
  buttons[nextIdx].focus();
}

function handleSelectItem(item: ActionMenuItem): void {
  if (item.disabled) return;
  closeMenu(false);
  emit('select', item.id);
}

onBeforeUnmount(() => {
  detachOutsideListeners();
});
</script>

<template>
  <span ref="wrapEl" class="st-cw-menu-wrap">
    <button
      ref="triggerEl"
      type="button"
      :class="triggerClass"
      :disabled="disabled"
      :title="triggerTitle"
      :aria-label="ariaLabel"
      aria-haspopup="menu"
      :aria-expanded="isOpen"
      @click.stop="toggleMenu"
      @keydown="handleTriggerKeydown"
    >
      {{ triggerLabel }}
    </button>

    <div
      v-if="isOpen"
      ref="menuEl"
      class="st-cw-menu-popup"
      :class="align === 'left' ? 'st-cw-menu-popup--left' : 'st-cw-menu-popup--right'"
      role="menu"
      :aria-label="ariaLabel"
      @keydown="handleMenuKeydown"
    >
      <template v-for="item in items" :key="item.id">
        <hr v-if="item.separatorBefore" class="st-cw-menu-sep" aria-hidden="true" />
        <button
          type="button"
          :role="item.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'"
          :aria-checked="item.checked"
          class="st-cw-menu-item"
          :class="{
            'st-cw-menu-item--danger': item.danger,
            'st-cw-menu-item--active': item.active,
          }"
          :disabled="item.disabled"
          :title="item.title"
          @click.stop="handleSelectItem(item)"
        >
          <span class="st-cw-menu-check" aria-hidden="true">
            {{ item.checked ? '✓' : item.active ? '•' : '' }}
          </span>
          <span class="st-cw-menu-label">{{ item.label }}</span>
        </button>
      </template>
      <slot name="footer" :close="() => closeMenu(false)" />
    </div>
  </span>
</template>
