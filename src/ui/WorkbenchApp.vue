<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { WorkbenchRightTab, WorkbenchTab } from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';
import ChatPane from './components/ChatPane.vue';
import PresetLensPane from './components/PresetLensPane.vue';
import PromptPacksPane from './components/PromptPacksPane.vue';
import ScratchpadPane from './components/ScratchpadPane.vue';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const isMobileViewport = ref(false);
const activeSingleTab = ref<WorkbenchTab>('chat');
const activeRightTab = ref<WorkbenchRightTab>('packs');
const chatPaneRef = ref<InstanceType<typeof ChatPane> | null>(null);

let mediaQueryList: MediaQueryList | null = null;

function handleViewportChange(ev?: MediaQueryListEvent): void {
  isMobileViewport.value = ev ? ev.matches : Boolean(mediaQueryList?.matches);
}

function handleKeydown(ev: KeyboardEvent): void {
  if (ev.key !== 'Escape') return;
  const target = ev.target;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  ) {
    return;
  }
  emit('close');
}

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    mediaQueryList = window.matchMedia('(max-width: 1023px)');
    isMobileViewport.value = mediaQueryList.matches;
    mediaQueryList.addEventListener('change', handleViewportChange);
  }
  window.addEventListener('keydown', handleKeydown);
});

onBeforeUnmount(() => {
  if (mediaQueryList) {
    mediaQueryList.removeEventListener('change', handleViewportChange);
    mediaQueryList = null;
  }
  window.removeEventListener('keydown', handleKeydown);
});

const isDualPane = computed(
  () => !isMobileViewport.value && props.store.layoutMode.value === 'full',
);

const overlayModeClass = computed(() => {
  if (isMobileViewport.value) return 'st-cw-overlay--full';
  return props.store.layoutMode.value === 'docked'
    ? 'st-cw-overlay--docked'
    : 'st-cw-overlay--full';
});

function toggleDesktopLayout(): void {
  const next = props.store.layoutMode.value === 'full' ? 'docked' : 'full';
  props.store.setLayoutMode(next);
}

function openTab(tab: WorkbenchTab): void {
  if (isDualPane.value) {
    if (tab !== 'chat') {
      activeRightTab.value = tab;
    }
  } else {
    activeSingleTab.value = tab;
  }
}

function handleInsertToChat(text: string): void {
  const current = props.store.draftInput.value;
  props.store.draftInput.value = current.trim()
    ? `${current.replace(/\s+$/, '')}\n\n${text}`
    : text;

  if (!isDualPane.value) {
    activeSingleTab.value = 'chat';
  }
  setTimeout(() => {
    chatPaneRef.value?.focusComposer();
  }, 0);
}

const saveStatusLabel = computed(() => {
  if (props.store.isCoreReadOnly.value) return '只读保护';
  switch (props.store.saveStatus.value) {
    case 'saving':
      return '保存中…';
    case 'saved':
      return '已保存';
    case 'error':
      return '保存失败';
    default:
      return '';
  }
});
</script>

<template>
  <div
    class="st-cw-overlay"
    :class="overlayModeClass"
    role="dialog"
    aria-modal="true"
    aria-label="写卡工作台"
  >
    <div class="st-cw-shell">
      <!-- Top Bar -->
      <header class="st-cw-header">
        <div class="st-cw-brand">
          <span class="st-cw-brand-icon" aria-hidden="true">
            <i class="fa-solid fa-compass-drafting" />
          </span>
          <span class="st-cw-brand-title">写卡工作台</span>
          <span
            v-if="saveStatusLabel"
            class="st-cw-badge"
            :class="{
              'st-cw-badge--success': !store.isCoreReadOnly.value && store.saveStatus.value === 'saved',
              'st-cw-badge--danger': store.isCoreReadOnly.value || store.saveStatus.value === 'error',
            }"
            :title="store.coreReadError.value || store.lastSaveError.value || undefined"
          >
            {{ saveStatusLabel }}
          </span>
        </div>

        <div class="st-cw-header-actions">
          <button
            v-if="!isMobileViewport"
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :title="store.layoutMode.value === 'full' ? '切换为右侧停靠抽屉' : '切换为全屏双栏 IDE'"
            @click="toggleDesktopLayout"
          >
            {{ store.layoutMode.value === 'full' ? '◧ 侧边停靠' : '◫ 全屏双栏' }}
          </button>

          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
            title="关闭写卡工作台并释放运行时资源"
            @click="emit('close')"
          >
            ✕ 关闭
          </button>
        </div>
      </header>

      <!-- Loading State -->
      <div v-if="store.isLoading.value" class="st-cw-empty-state">
        <h3>正在载入写卡工作台…</h3>
        <p>正在读取提示词积木、预设滤镜配置与历史对话。</p>
      </div>

      <!-- Core Read Error State (Read-Only Protection: zero overwrite, zero auto-save) -->
      <div v-else-if="store.isCoreReadOnly.value" class="st-cw-empty-state">
        <h3>核心数据加载失败，已进入只读保护模式</h3>
        <div class="st-cw-banner st-cw-banner--danger" style="margin: 12px 0; text-align: left;">
          <span>{{ store.coreReadError.value }}</span>
        </div>
        <p style="margin-bottom: 14px;">
          为避免覆盖已有积木、预设滤镜、草稿或对话索引，已禁止自动落盘与发送请求。请检查存储连接后重试。
        </p>
        <div class="st-cw-toolbar-row" style="justify-content: center;">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--primary"
            @click="store.retryCoreLoad()"
          >
            重试加载
          </button>
          <button
            type="button"
            class="st-cw-btn"
            @click="emit('close')"
          >
            关闭工作台
          </button>
        </div>
      </div>

      <template v-else>
        <div v-if="store.saveStatus.value === 'error' && store.lastSaveError.value" style="padding: 8px 12px 0;">
          <div class="st-cw-banner st-cw-banner--danger">
            <span>自动保存失败（未落盘修改已保留，稍后将重试）：{{ store.lastSaveError.value }}</span>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="store.flushSaves()"
            >
              立即重试保存
            </button>
          </div>
        </div>

        <!-- Desktop Full Dual-Pane IDE (>= 1024px, layoutMode === 'full') -->
        <main v-if="isDualPane" class="st-cw-body st-cw-body--dual">
          <div class="st-cw-pane st-cw-pane--left">
            <ChatPane
              ref="chatPaneRef"
              :store="store"
              @open-preset-tab="openTab('preset')"
              @open-packs-tab="openTab('packs')"
              @open-scratchpad-tab="openTab('scratchpad')"
            />
          </div>

          <div class="st-cw-pane st-cw-pane--right">
            <nav class="st-cw-tabs" aria-label="右侧工作面板导航">
              <button
                type="button"
                class="st-cw-tab"
                :class="{ 'st-cw-tab--active': activeRightTab === 'packs' }"
                @click="activeRightTab = 'packs'"
              >
                🧱 积木 ({{ store.enabledPacks.value.length }})
              </button>
              <button
                type="button"
                class="st-cw-tab"
                :class="{ 'st-cw-tab--active': activeRightTab === 'preset' }"
                @click="activeRightTab = 'preset'"
              >
                🎛️ 预设滤镜 ({{ store.retainedPresetEntryCount.value }})
              </button>
              <button
                type="button"
                class="st-cw-tab"
                :class="{ 'st-cw-tab--active': activeRightTab === 'scratchpad' }"
                @click="activeRightTab = 'scratchpad'"
              >
                📋 草稿 ({{ store.config.scratchpad.length }})
              </button>
            </nav>

            <div class="st-cw-pane st-cw-pane--single">
              <PromptPacksPane v-if="activeRightTab === 'packs'" :store="store" />
              <PresetLensPane v-else-if="activeRightTab === 'preset'" :store="store" />
              <ScratchpadPane
                v-else
                :store="store"
                @insert-to-chat="handleInsertToChat"
              />
            </div>
          </div>
        </main>

        <!-- Single-Column Tabbed Layout (Desktop Docked Drawer OR Mobile/Tablet < 1024px) -->
        <template v-else>
          <nav class="st-cw-tabs" aria-label="工作台面板导航">
            <button
              type="button"
              class="st-cw-tab"
              :class="{ 'st-cw-tab--active': activeSingleTab === 'chat' }"
              @click="activeSingleTab = 'chat'"
            >
              💬 对话
            </button>
            <button
              type="button"
              class="st-cw-tab"
              :class="{ 'st-cw-tab--active': activeSingleTab === 'packs' }"
              @click="activeSingleTab = 'packs'"
            >
              🧱 积木
            </button>
            <button
              type="button"
              class="st-cw-tab"
              :class="{ 'st-cw-tab--active': activeSingleTab === 'preset' }"
              @click="activeSingleTab = 'preset'"
            >
              🎛️ 预设滤镜
            </button>
            <button
              type="button"
              class="st-cw-tab"
              :class="{ 'st-cw-tab--active': activeSingleTab === 'scratchpad' }"
              @click="activeSingleTab = 'scratchpad'"
            >
              📋 草稿
            </button>
          </nav>

          <main class="st-cw-body">
            <div class="st-cw-pane st-cw-pane--single">
              <ChatPane
                v-if="activeSingleTab === 'chat'"
                ref="chatPaneRef"
                :store="store"
                @open-preset-tab="openTab('preset')"
                @open-packs-tab="openTab('packs')"
                @open-scratchpad-tab="openTab('scratchpad')"
              />
              <PromptPacksPane v-else-if="activeSingleTab === 'packs'" :store="store" />
              <PresetLensPane v-else-if="activeSingleTab === 'preset'" :store="store" />
              <ScratchpadPane
                v-else
                :store="store"
                @insert-to-chat="handleInsertToChat"
              />
            </div>
          </main>
        </template>
      </template>
    </div>
  </div>
</template>
