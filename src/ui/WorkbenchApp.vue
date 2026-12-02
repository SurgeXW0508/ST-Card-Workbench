<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type {
  AssetSubTab,
  ConfigSubTab,
  WorkbenchRightTab,
  WorkbenchTab,
} from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';
import CardPickerModal from './components/CardPickerModal.vue';
import ChatPane from './components/ChatPane.vue';
import PresetLensPane from './components/PresetLensPane.vue';
import PromptPacksPane from './components/PromptPacksPane.vue';
import ScratchpadPane from './components/ScratchpadPane.vue';

// Lazy-loaded heavy Phase 2 & Phase 3 panes (pay at point of use, deterministic [name].chunk.js)
const AssetsWorkspacePane = defineAsyncComponent(
  () => import('./components/AssetsWorkspacePane.vue'),
);
const StagingDiffPane = defineAsyncComponent(
  () => import('./components/StagingDiffPane.vue'),
);
const SandboxPreviewPane = defineAsyncComponent(
  () => import('./components/SandboxPreviewPane.vue'),
);

const props = defineProps<{
  store: WorkbenchStore;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const isMobileViewport = ref(false);
const activeSingleTab = ref<WorkbenchTab>('chat');
const activeRightTab = ref<WorkbenchRightTab>('assets');
const activeConfigSubTab = ref<ConfigSubTab>('packs');
const showCardPicker = ref(false);
const pendingGuardedAction = ref<(() => void | Promise<void>) | null>(null);

const chatPaneRef = ref<InstanceType<typeof ChatPane> | null>(null);
const assetsPaneRef = ref<{ selectSubTab?: (tab: AssetSubTab) => void } | null>(null);

let mediaQueryList: MediaQueryList | null = null;

function guardUnsavedAction(action: () => void | Promise<void>): void {
  if (props.store.hasUnsavedAssetDrafts.value) {
    pendingGuardedAction.value = action;
    return;
  }
  void action();
}

async function confirmPendingGuardedAction(): Promise<void> {
  const fn = pendingGuardedAction.value;
  pendingGuardedAction.value = null;
  props.store.syncAssetEditorDraftWithBoundAsset(true);
  if (fn) {
    await fn();
  }
}

function cancelPendingGuardedAction(): void {
  pendingGuardedAction.value = null;
}

function handleRequestClose(): void {
  guardUnsavedAction(() => {
    emit('close');
  });
}

function handleRequestRefresh(): void {
  if (props.store.isWritingAsset.value) return;
  guardUnsavedAction(async () => {
    await props.store.refreshLatestState();
  });
}

function handleOpenCardPicker(): void {
  if (props.store.isWritingAsset.value) return;
  guardUnsavedAction(() => {
    showCardPicker.value = true;
  });
}

function handleViewportChange(ev?: MediaQueryListEvent): void {
  isMobileViewport.value = ev ? ev.matches : Boolean(mediaQueryList?.matches);
}

function handleKeydown(ev: KeyboardEvent): void {
  if (ev.key !== 'Escape') return;
  if (showCardPicker.value) {
    showCardPicker.value = false;
    return;
  }
  if (pendingGuardedAction.value) {
    pendingGuardedAction.value = null;
    return;
  }
  const target = ev.target;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  ) {
    return;
  }
  handleRequestClose();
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

// Lazy activation + v-show keep-alive for Assets/Diff/Preview tabs (§2.7 draft preservation)
const hasOpenedAssetsPane = ref(false);
const hasOpenedDiffPane = ref(false);
const hasOpenedPreviewPane = ref(false);

watch(
  () => [isDualPane.value, activeRightTab.value, activeSingleTab.value] as const,
  ([dual, rightTab, singleTab]) => {
    if ((dual && rightTab === 'assets') || (!dual && singleTab === 'assets')) {
      hasOpenedAssetsPane.value = true;
    }
    if ((dual && rightTab === 'diff') || (!dual && singleTab === 'diff')) {
      hasOpenedDiffPane.value = true;
    }
    if ((dual && rightTab === 'preview') || (!dual && singleTab === 'preview')) {
      hasOpenedPreviewPane.value = true;
    }
  },
  { immediate: true },
);

const overlayModeClass = computed(() => {
  if (isMobileViewport.value) return 'st-cw-overlay--full';
  return props.store.layoutMode.value === 'docked'
    ? 'st-cw-overlay--docked'
    : 'st-cw-overlay--full';
});

function toggleDesktopLayout(): void {
  const next = props.store.layoutMode.value === 'full' ? 'docked' : 'full';
  if (next === 'full' && activeSingleTab.value !== 'chat') {
    activeRightTab.value = activeSingleTab.value;
  }
  props.store.setLayoutMode(next);
}

function openTab(tab: WorkbenchTab, configSub?: ConfigSubTab): void {
  if (configSub) {
    activeConfigSubTab.value = configSub;
  }
  if (isDualPane.value) {
    if (tab !== 'chat') {
      activeRightTab.value = tab;
    }
  } else {
    activeSingleTab.value = tab;
  }
}

async function openAssetsSubTab(subTab: AssetSubTab): Promise<void> {
  props.store.assetEditorDraft.activeSubTab = subTab;
  openTab('assets');
  await nextTick();
  assetsPaneRef.value?.selectSubTab?.(subTab);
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

function handleSendToChat(text: string): void {
  if (!text.trim()) return;
  if (!isDualPane.value) {
    activeSingleTab.value = 'chat';
  }
  void props.store.sendUserMessage(text);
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

const boundCardLabel = computed(() => {
  const b = props.store.activeThread.value.boundCard;
  if (!b?.avatar) return '未绑卡 · 自由脑暴';
  if (b.missing) return `⚠️ 卡缺失：${b.displayName}`;
  return `🃏 ${b.displayName}`;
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

          <button
            v-if="!store.isLoading.value && !store.isCoreReadOnly.value"
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-card-pill"
            :class="{
              'st-cw-card-pill--bound': Boolean(store.boundAsset.value),
              'st-cw-btn--danger': Boolean(store.activeThread.value.boundCard?.missing),
            }"
            :disabled="store.isWritingAsset.value"
            :title="store.activeThread.value.boundCard?.avatar || '点击绑定已有角色卡或新建角色卡'"
            @click="handleOpenCardPicker"
          >
            {{ boundCardLabel }}
          </button>

          <span
            v-if="store.boundAsset.value?.externalModified"
            class="st-cw-badge st-cw-badge--warn"
            :title="store.boundAsset.value.externalModifiedReason"
          >
            外部已修改，建议刷新
          </span>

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
            v-if="!store.isLoading.value && !store.isCoreReadOnly.value"
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="store.isWritingAsset.value || store.assetLoading.value"
            title="从服务端刷新最新绑定卡、主世界书与会话状态"
            @click="handleRequestRefresh"
          >
            🔄 刷新
          </button>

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
            @click="handleRequestClose"
          >
            ✕ 关闭
          </button>
        </div>
      </header>

      <!-- Unsaved Asset Drafts Guard Banner (§2.2 item 5) -->
      <div v-if="pendingGuardedAction" style="padding: 8px 12px 0;">
        <div class="st-cw-banner st-cw-banner--warn">
          <span>资产编辑器存在未保存修改，继续操作将丢弃这些未落盘草稿。是否确认继续？</span>
          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
              @click="confirmPendingGuardedAction"
            >
              丢弃并继续
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="cancelPendingGuardedAction"
            >
              返回编辑
            </button>
          </div>
        </div>
      </div>

      <!-- Loading State -->
      <div v-if="store.isLoading.value" class="st-cw-empty-state">
        <h3>正在载入写卡工作台…</h3>
        <p>正在读取提示词积木、预设滤镜配置、历史对话与绑定角色卡。</p>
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

        <!-- Active Host Character tavern_helper Reload Warning (§2.1 item 3) -->
        <div v-if="store.activeCharScriptReloadNotice.value" style="padding: 8px 12px 0;">
          <div class="st-cw-banner st-cw-banner--warn">
            <span>⚠️ {{ store.activeCharScriptReloadNotice.value }}</span>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              @click="store.dismissActiveCharScriptReloadNotice()"
            >
              我知道了
            </button>
          </div>
        </div>

        <!-- Desktop Full Dual-Pane IDE (>= 1024px, layoutMode === 'full') -->
        <main v-if="isDualPane" class="st-cw-body st-cw-body--dual">
          <div class="st-cw-pane st-cw-pane--left">
            <ChatPane
              ref="chatPaneRef"
              :store="store"
              :guard-unsaved="guardUnsavedAction"
              @open-preset-tab="openTab('config', 'preset')"
              @open-packs-tab="openTab('config', 'packs')"
              @open-scratchpad-tab="openTab('config', 'scratchpad')"
              @open-diff-tab="openTab('diff')"
              @open-assets-tab="openTab('assets')"
            />
          </div>

          <div class="st-cw-pane st-cw-pane--right">
            <nav class="st-cw-tabs" aria-label="右侧工作面板导航">
              <button
                type="button"
                class="st-cw-tab"
                :class="{ 'st-cw-tab--active': activeRightTab === 'assets' }"
                @click="activeRightTab = 'assets'"
              >
                🗂️ 资产
              </button>
              <button
                type="button"
                class="st-cw-tab"
                :class="{ 'st-cw-tab--active': activeRightTab === 'diff' }"
                @click="activeRightTab = 'diff'"
              >
                ⚖️ Diff
                <span
                  v-if="store.pendingDiffCount.value > 0"
                  class="st-cw-badge st-cw-badge--success"
                >
                  {{ store.pendingDiffCount.value }}
                </span>
              </button>
              <button
                type="button"
                class="st-cw-tab"
                :class="{ 'st-cw-tab--active': activeRightTab === 'preview' }"
                @click="activeRightTab = 'preview'"
              >
                👁️ 预览
              </button>
              <button
                type="button"
                class="st-cw-tab"
                :class="{ 'st-cw-tab--active': activeRightTab === 'config' }"
                @click="activeRightTab = 'config'"
              >
                ⚙️ 配置
              </button>
            </nav>

            <div class="st-cw-pane st-cw-pane--single">
              <AssetsWorkspacePane
                v-if="hasOpenedAssetsPane"
                v-show="activeRightTab === 'assets'"
                ref="assetsPaneRef"
                :store="store"
                :guard-unsaved="guardUnsavedAction"
                @open-card-picker="handleOpenCardPicker"
                @open-diff="openTab('diff')"
                @open-preview="openTab('preview')"
                @insert-to-chat="handleInsertToChat"
                @send-to-chat="handleSendToChat"
              />
              <StagingDiffPane
                v-if="hasOpenedDiffPane"
                v-show="activeRightTab === 'diff'"
                :store="store"
                :guard-unsaved="guardUnsavedAction"
                @open-card-picker="handleOpenCardPicker"
                @open-snapshots="openAssetsSubTab('snapshots')"
                @open-preview="openTab('preview')"
              />
              <SandboxPreviewPane
                v-if="hasOpenedPreviewPane"
                v-show="activeRightTab === 'preview'"
                :store="store"
                @open-card-picker="handleOpenCardPicker"
                @open-diff="openTab('diff')"
                @open-mvu="openAssetsSubTab('mvu')"
                @insert-to-chat="handleInsertToChat"
                @send-to-chat="handleSendToChat"
              />
              <div v-if="activeRightTab === 'config'" class="st-cw-panel">
                <nav class="st-cw-subtabs" aria-label="配置子面板">
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'packs' }"
                    @click="activeConfigSubTab = 'packs'"
                  >
                    🧱 积木 ({{ store.enabledPacks.value.length }})
                  </button>
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'preset' }"
                    @click="activeConfigSubTab = 'preset'"
                  >
                    🎛️ 预设滤镜 ({{ store.retainedPresetEntryCount.value }})
                  </button>
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'scratchpad' }"
                    @click="activeConfigSubTab = 'scratchpad'"
                  >
                    📋 草稿 ({{ store.config.scratchpad.length }})
                  </button>
                </nav>
                <div class="st-cw-pane st-cw-pane--single">
                  <PromptPacksPane v-if="activeConfigSubTab === 'packs'" :store="store" />
                  <PresetLensPane v-else-if="activeConfigSubTab === 'preset'" :store="store" />
                  <ScratchpadPane
                    v-else
                    :store="store"
                    @insert-to-chat="handleInsertToChat"
                    @open-assets-tab="openTab('assets')"
                  />
                </div>
              </div>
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
              :class="{ 'st-cw-tab--active': activeSingleTab === 'assets' }"
              @click="activeSingleTab = 'assets'"
            >
              🗂️ 资产
            </button>
            <button
              type="button"
              class="st-cw-tab"
              :class="{ 'st-cw-tab--active': activeSingleTab === 'diff' }"
              @click="activeSingleTab = 'diff'"
            >
              ⚖️ Diff
              <span
                v-if="store.pendingDiffCount.value > 0"
                class="st-cw-badge st-cw-badge--success"
              >
                {{ store.pendingDiffCount.value }}
              </span>
            </button>
            <button
              type="button"
              class="st-cw-tab"
              :class="{ 'st-cw-tab--active': activeSingleTab === 'preview' }"
              @click="activeSingleTab = 'preview'"
            >
              👁️ 预览
            </button>
            <button
              type="button"
              class="st-cw-tab"
              :class="{ 'st-cw-tab--active': activeSingleTab === 'config' }"
              @click="activeSingleTab = 'config'"
            >
              ⚙️ 配置
            </button>
          </nav>

          <main class="st-cw-body">
            <div class="st-cw-pane st-cw-pane--single">
              <ChatPane
                v-show="activeSingleTab === 'chat'"
                ref="chatPaneRef"
                :store="store"
                :guard-unsaved="guardUnsavedAction"
                @open-preset-tab="openTab('config', 'preset')"
                @open-packs-tab="openTab('config', 'packs')"
                @open-scratchpad-tab="openTab('config', 'scratchpad')"
                @open-diff-tab="openTab('diff')"
                @open-assets-tab="openTab('assets')"
              />
              <AssetsWorkspacePane
                v-if="hasOpenedAssetsPane"
                v-show="activeSingleTab === 'assets'"
                ref="assetsPaneRef"
                :store="store"
                :guard-unsaved="guardUnsavedAction"
                @open-card-picker="handleOpenCardPicker"
                @open-diff="openTab('diff')"
                @open-preview="openTab('preview')"
                @insert-to-chat="handleInsertToChat"
                @send-to-chat="handleSendToChat"
              />
              <StagingDiffPane
                v-if="hasOpenedDiffPane"
                v-show="activeSingleTab === 'diff'"
                :store="store"
                :guard-unsaved="guardUnsavedAction"
                @open-card-picker="handleOpenCardPicker"
                @open-snapshots="openAssetsSubTab('snapshots')"
                @open-preview="openTab('preview')"
              />
              <SandboxPreviewPane
                v-if="hasOpenedPreviewPane"
                v-show="activeSingleTab === 'preview'"
                :store="store"
                @open-card-picker="handleOpenCardPicker"
                @open-diff="openTab('diff')"
                @open-mvu="openAssetsSubTab('mvu')"
                @insert-to-chat="handleInsertToChat"
                @send-to-chat="handleSendToChat"
              />
              <div v-if="activeSingleTab === 'config'" class="st-cw-panel">
                <nav class="st-cw-subtabs" aria-label="配置子面板">
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'packs' }"
                    @click="activeConfigSubTab = 'packs'"
                  >
                    🧱 积木
                  </button>
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'preset' }"
                    @click="activeConfigSubTab = 'preset'"
                  >
                    🎛️ 预设滤镜
                  </button>
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'scratchpad' }"
                    @click="activeConfigSubTab = 'scratchpad'"
                  >
                    📋 草稿
                  </button>
                </nav>
                <div class="st-cw-pane st-cw-pane--single">
                  <PromptPacksPane v-if="activeConfigSubTab === 'packs'" :store="store" />
                  <PresetLensPane v-else-if="activeConfigSubTab === 'preset'" :store="store" />
                  <ScratchpadPane
                    v-else
                    :store="store"
                    @insert-to-chat="handleInsertToChat"
                    @open-assets-tab="openTab('assets')"
                  />
                </div>
              </div>
            </div>
          </main>
        </template>
      </template>

      <!-- Card Binding / Switch / Create Modal -->
      <CardPickerModal
        v-if="showCardPicker"
        :store="store"
        @close="showCardPicker = false"
        @bound="openTab('assets')"
      />
    </div>
  </div>
</template>
