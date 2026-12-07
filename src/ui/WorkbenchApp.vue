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

// Lazy-loaded heavy Phase 2, Phase 3 & Phase 4 panes (pay at point of use, deterministic [name].chunk.js)
const AssetsWorkspacePane = defineAsyncComponent(
  () => import('./components/AssetsWorkspacePane.vue'),
);
const StagingDiffPane = defineAsyncComponent(
  () => import('./components/StagingDiffPane.vue'),
);
const SandboxPreviewPane = defineAsyncComponent(
  () => import('./components/SandboxPreviewPane.vue'),
);
const LiveAuditionPane = defineAsyncComponent(
  () => import('./components/LiveAuditionPane.vue'),
);
const BlueprintsPane = defineAsyncComponent(
  () => import('./components/BlueprintsPane.vue'),
);
const ManualsPane = defineAsyncComponent(
  () => import('./components/ManualsPane.vue'),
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
interface GuardUnsavedOptions {
  checkDirty?: () => boolean;
  onDiscard?: () => void;
  message?: string;
}

interface PendingGuardState {
  action: () => void | Promise<void>;
  onDiscard: () => void;
  message: string;
}

const DEFAULT_GUARD_MESSAGE = '资产编辑器存在未保存修改，继续操作将丢弃这些未落盘草稿。是否确认继续？';

const pendingGuardedAction = ref<PendingGuardState | null>(null);
const pendingOpenWbUid = ref<number | null>(null);

const chatPaneRef = ref<InstanceType<typeof ChatPane> | null>(null);
const assetsPaneRef = ref<{
  selectSubTab?: (tab: AssetSubTab) => void;
  openWorldbookEntry?: (uid: number) => void;
} | null>(null);

let mediaQueryList: MediaQueryList | null = null;

function guardUnsavedAction(
  action: () => void | Promise<void>,
  options?: GuardUnsavedOptions,
): void {
  const isDirty = options?.checkDirty
    ? options.checkDirty()
    : props.store.hasUnsavedAssetDrafts.value;
  if (isDirty) {
    pendingGuardedAction.value = {
      action,
      onDiscard:
        options?.onDiscard ?? (() => props.store.syncAssetEditorDraftWithBoundAsset(true)),
      message: options?.message ?? DEFAULT_GUARD_MESSAGE,
    };
    return;
  }
  void action();
}

async function confirmPendingGuardedAction(): Promise<void> {
  const pending = pendingGuardedAction.value;
  pendingGuardedAction.value = null;
  if (!pending) return;
  pending.onDiscard();
  await pending.action();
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
  if (props.store.isMinimizedPill.value) return;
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

// Lazy activation + v-show keep-alive for Assets/Diff/Preview/Audition tabs (§2.4 & §2.7)
const hasOpenedAssetsPane = ref(false);
const hasOpenedDiffPane = ref(false);
const hasOpenedPreviewPane = ref(false);
const hasOpenedAuditionPane = ref(false);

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
    if ((dual && rightTab === 'audition') || (!dual && singleTab === 'audition')) {
      hasOpenedAuditionPane.value = true;
    }
  },
  { immediate: true },
);

watch(
  () => [assetsPaneRef.value, pendingOpenWbUid.value] as const,
  ([pane, uid]) => {
    if (pane?.openWorldbookEntry && uid !== null) {
      pendingOpenWbUid.value = null;
      pane.openWorldbookEntry(uid);
    }
  },
);

watch(
  () => props.store.layoutMode.value,
  (next, prev) => {
    if (prev === 'full' && next === 'docked' && activeRightTab.value === 'audition') {
      activeSingleTab.value = 'audition';
    }
  },
);

const overlayModeClass = computed(() => {
  if (isMobileViewport.value) return 'st-cw-overlay--full';
  if (props.store.layoutMode.value === 'docked') {
    return [
      'st-cw-overlay--docked',
      `st-cw-overlay--dock-${props.store.dockedWidthPreset.value}`,
    ];
  }
  return 'st-cw-overlay--full';
});

const isMinimized = computed(() => props.store.isMinimizedPill.value);

const isAuditionPaneVisible = computed(() => {
  if (isMinimized.value) return false;
  return isDualPane.value
    ? activeRightTab.value === 'audition'
    : activeSingleTab.value === 'audition';
});

const minimizedPillLabel = computed(() => {
  const floor = props.store.hostLiveChat.value.latestFloorIndex;
  const floorSuffix = floor >= 0 ? ` · #${floor}` : '';
  if (props.store.isBoundCardInLiveAudition.value) {
    return `试演中${floorSuffix}`;
  }
  return `写卡工作台${floorSuffix}`;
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

async function executeOpenWorldbookEntry(uid: number): Promise<void> {
  props.store.assetEditorDraft.activeSubTab = 'worldbook';
  pendingOpenWbUid.value = uid;
  openTab('assets');
  await nextTick();
  if (assetsPaneRef.value?.openWorldbookEntry && pendingOpenWbUid.value === uid) {
    pendingOpenWbUid.value = null;
    assetsPaneRef.value.openWorldbookEntry(uid);
  }
}

function openWorldbookEntryInAssets(uid: number): void {
  const draft = props.store.assetEditorDraft;
  const currentWbName = props.store.boundAsset.value?.primaryWorldbookName ?? '';
  if (draft.editingWbUid === uid && draft.wbOwnerName === currentWbName) {
    void executeOpenWorldbookEntry(uid);
    return;
  }
  guardUnsavedAction(() => executeOpenWorldbookEntry(uid), {
    checkDirty: () => props.store.isWorldbookDraftDirty(),
    onDiscard: () => props.store.resetWorldbookSubEditorDraft(),
    message:
      '世界书条目编辑器存在未保存修改，切换条目将丢弃当前条目的未落盘草稿（不影响角色卡等其他子编辑器草稿）。是否确认继续？',
  });
}

function handleReloadScriptsFromBanner(): void {
  guardUnsavedAction(async () => {
    await props.store.reloadAuditionScripts();
  });
}

function handleInsertToChat(text: string): void {
  const current = props.store.draftInput.value;
  props.store.draftInput.value = current.trim()
    ? `${current.replace(/\s+$/, '')}\n\n${text}`
    : text;

  if (props.store.isMinimizedPill.value) {
    props.store.setMinimizedPill(false);
  }
  if (!isDualPane.value) {
    activeSingleTab.value = 'chat';
  }
  setTimeout(() => {
    chatPaneRef.value?.focusComposer();
  }, 0);
}

function handleSendToChat(text: string): void {
  if (!text.trim()) return;
  if (props.store.isMinimizedPill.value) {
    props.store.setMinimizedPill(false);
  }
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

const topBudgetLabel = computed(() => {
  const tokens = props.store.assembledPreview.value.estimatedTokens;
  const tokStr = tokens >= 1000 ? `~${(tokens / 1000).toFixed(1)}k` : `~${tokens}`;
  const maxInfo = props.store.effectiveMaxTokensInfo.value;
  const maxPart =
    maxInfo.effectiveMaxTokens !== null
      ? `max ${maxInfo.effectiveMaxTokens}${maxInfo.isOverridden ? '*' : ''}`
      : 'max 宿主';
  const unlimitedPart = props.store.contextBudget.value.unlimitedPassThrough ? ' · ∞' : '';
  return `${tokStr} tok · ${maxPart}${unlimitedPart}`;
});

const topBudgetTooltip = computed(() => {
  const maxInfo = props.store.effectiveMaxTokensInfo.value;
  const maxDetail = maxInfo.isOverridden
    ? `输出上限覆写为 ${maxInfo.effectiveMaxTokens}（宿主默认 ${maxInfo.hostMaxTokens ?? '未读取'}，仅作用于工作台请求）`
    : `输出上限跟随宿主当前连接（${maxInfo.hostMaxTokens ?? '未读取'}）`;
  const unlimitedDetail = props.store.contextBudget.value.unlimitedPassThrough
    ? '；已开启无上限透传模式'
    : '';
  return `预计输入约 ${props.store.assembledPreview.value.estimatedTokens} tokens；${maxDetail}${unlimitedDetail}`;
});
</script>

<template>
  <!-- Minimized Floating Edge Pill (Desktop Docked) / Emergency Capsule (Mobile < 1024px) -->
  <button
    v-if="isMinimized"
    type="button"
    class="st-cw-minimized-pill"
    :class="isMobileViewport ? 'st-cw-minimized-pill--mobile' : 'st-cw-minimized-pill--edge'"
    :title="`点击展开写卡工作台（${minimizedPillLabel}）`"
    :aria-label="`展开写卡工作台：${minimizedPillLabel}`"
    @click="store.setMinimizedPill(false)"
  >
    <span
      class="st-cw-status-dot"
      :class="store.isBoundCardInLiveAudition.value ? 'st-cw-status-dot--live' : 'st-cw-status-dot--accent'"
      aria-hidden="true"
    />
    <span class="st-cw-minimized-pill-text">{{ minimizedPillLabel }}</span>
    <span v-if="store.pendingDiffCount.value > 0" class="st-cw-badge st-cw-badge--success">
      {{ store.pendingDiffCount.value }}
    </span>
  </button>

  <div
    v-show="!isMinimized"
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
            v-if="!store.isLoading.value && !store.isCoreReadOnly.value"
            class="st-cw-badge st-cw-top-budget-badge"
            :class="{
              'st-cw-badge--warn': store.contextBudget.value.unlimitedPassThrough,
              'st-cw-badge--accent':
                !store.contextBudget.value.unlimitedPassThrough &&
                store.effectiveMaxTokensInfo.value.isOverridden,
            }"
            :title="topBudgetTooltip"
          >
            {{ topBudgetLabel }}
          </span>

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

          <!-- Desktop Docked Width Presets & Collapse-to-Edge-Pill (§1.2 item 2) -->
          <div
            v-if="!isMobileViewport && store.layoutMode.value === 'docked'"
            class="st-cw-dock-widths"
            role="group"
            aria-label="侧边停靠宽度档位"
          >
            <button
              type="button"
              class="st-cw-dock-width-btn"
              :class="{ 'st-cw-dock-width-btn--active': store.dockedWidthPreset.value === 'compact' }"
              title="紧凑停靠宽度"
              @click="store.setDockedWidthPreset('compact')"
            >
              紧凑
            </button>
            <button
              type="button"
              class="st-cw-dock-width-btn"
              :class="{ 'st-cw-dock-width-btn--active': store.dockedWidthPreset.value === 'standard' }"
              title="标准停靠宽度"
              @click="store.setDockedWidthPreset('standard')"
            >
              标准
            </button>
            <button
              type="button"
              class="st-cw-dock-width-btn"
              :class="{ 'st-cw-dock-width-btn--active': store.dockedWidthPreset.value === 'wide' }"
              title="宽展停靠宽度"
              @click="store.setDockedWidthPreset('wide')"
            >
              宽展
            </button>
          </div>

          <button
            v-if="!isMobileViewport && store.layoutMode.value === 'docked'"
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            title="收折为右侧贴边浮标，不遮挡左侧酒馆聊天区"
            @click="store.setMinimizedPill(true)"
          >
            ⇥ 收折浮标
          </button>

          <button
            v-if="isMobileViewport && store.isBoundCardInLiveAudition.value"
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            title="收起为角落悬浮胶囊，返回试演聊天"
            @click="store.setMinimizedPill(true)"
          >
            ↩ 返回试演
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

      <!-- Unsaved Asset Drafts Guard Banner (§2.2 item 5 & Phase 4 §2.1) -->
      <div v-if="pendingGuardedAction" style="padding: 8px 12px 0;">
        <div class="st-cw-banner st-cw-banner--warn">
          <span>{{ pendingGuardedAction.message }}</span>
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

        <!-- Active Host Character tavern_helper Reload Warning (§2.1 item 3 + Phase 4 One-Click Hot Reload) -->
        <div v-if="store.activeCharScriptReloadNotice.value" style="padding: 8px 12px 0;">
          <div class="st-cw-banner st-cw-banner--warn">
            <span>⚠️ {{ store.activeCharScriptReloadNotice.value }}</span>
            <div class="st-cw-toolbar-row">
              <button
                v-if="store.isBoundCardInLiveAudition.value"
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                :disabled="store.isWritingAsset.value || store.hostLiveChat.value.isHostGenerating"
                @click="handleReloadScriptsFromBanner"
              >
                ⚡ 重载脚本并刷新试演
              </button>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                @click="store.dismissActiveCharScriptReloadNotice()"
              >
                我知道了
              </button>
            </div>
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
              @open-blueprints-tab="openTab('config', 'blueprints')"
              @open-manuals-tab="openTab('config', 'manuals')"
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
                :class="{ 'st-cw-tab--active': activeRightTab === 'audition' }"
                @click="activeRightTab = 'audition'"
              >
                🧪 试演
                <span
                  v-if="store.isBoundCardInLiveAudition.value"
                  class="st-cw-status-dot st-cw-status-dot--live"
                  aria-hidden="true"
                />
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
              <LiveAuditionPane
                v-if="hasOpenedAuditionPane"
                v-show="activeRightTab === 'audition'"
                :store="store"
                :active="isAuditionPaneVisible"
                :is-mobile-viewport="isMobileViewport"
                :guard-unsaved="guardUnsavedAction"
                @open-card-picker="handleOpenCardPicker"
                @open-worldbook-entry="openWorldbookEntryInAssets"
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
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'blueprints' }"
                    @click="activeConfigSubTab = 'blueprints'"
                  >
                    📐 配方 ({{ store.config.authoringBlueprints?.length ?? 0 }})
                  </button>
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'manuals' }"
                    @click="activeConfigSubTab = 'manuals'"
                  >
                    📖 手册 ({{ store.effectiveManuals.value.length }})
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
                  <BlueprintsPane v-else-if="activeConfigSubTab === 'blueprints'" :store="store" />
                  <ManualsPane v-else-if="activeConfigSubTab === 'manuals'" :store="store" />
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
              :class="{ 'st-cw-tab--active': activeSingleTab === 'audition' }"
              @click="activeSingleTab = 'audition'"
            >
              🧪 试演
              <span
                v-if="store.isBoundCardInLiveAudition.value"
                class="st-cw-status-dot st-cw-status-dot--live"
                aria-hidden="true"
              />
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
                @open-blueprints-tab="openTab('config', 'blueprints')"
                @open-manuals-tab="openTab('config', 'manuals')"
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
              <LiveAuditionPane
                v-if="hasOpenedAuditionPane"
                v-show="activeSingleTab === 'audition'"
                :store="store"
                :active="isAuditionPaneVisible"
                :is-mobile-viewport="isMobileViewport"
                :guard-unsaved="guardUnsavedAction"
                @open-card-picker="handleOpenCardPicker"
                @open-worldbook-entry="openWorldbookEntryInAssets"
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
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'blueprints' }"
                    @click="activeConfigSubTab = 'blueprints'"
                  >
                    📐 配方
                  </button>
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'manuals' }"
                    @click="activeConfigSubTab = 'manuals'"
                  >
                    📖 手册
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
                  <BlueprintsPane v-else-if="activeConfigSubTab === 'blueprints'" :store="store" />
                  <ManualsPane v-else-if="activeConfigSubTab === 'manuals'" :store="store" />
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
