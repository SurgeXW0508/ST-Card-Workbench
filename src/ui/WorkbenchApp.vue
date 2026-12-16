<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type {
  AssetSubTab,
  ConfigSubTab,
  DockedWidthPreset,
  WorkbenchRightTab,
  WorkbenchTab,
} from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';
import CardPickerModal from './components/CardPickerModal.vue';
import ChatPane from './components/ChatPane.vue';
import CompatAndBudgetPane from './components/CompatAndBudgetPane.vue';
import PresetLensPane from './components/PresetLensPane.vue';
import PromptPacksPane from './components/PromptPacksPane.vue';
import ScratchpadPane from './components/ScratchpadPane.vue';
import StorageAndBackupPane from './components/StorageAndBackupPane.vue';
import ActionMenu, { type ActionMenuItem } from './components/shared/ActionMenu.vue';
import NoticeStack, { type NoticeStackAction, type NoticeStackItem } from './components/shared/NoticeStack.vue';
import SplitPane from './components/shared/SplitPane.vue';

// Lazy-loaded heavy feature panes (pay at point of use, deterministic [name].chunk.js)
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
const TaskProfilesPane = defineAsyncComponent(
  () => import('./components/TaskProfilesPane.vue'),
);
const StandaloneWorldbookPickerModal = defineAsyncComponent(
  () => import('./components/StandaloneWorldbookPickerModal.vue'),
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
const activeConfigSubTab = ref<ConfigSubTab>('preset');
const showCardPicker = ref(false);
const showStandaloneWbPicker = ref(false);
const standaloneWbPickerHint = ref('');

// Docked drawer custom drag resize (transient pixel override + preset snapping)
const isDockDragging = ref(false);
const customDockedWidthPx = ref<number | null>(null);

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
        options?.onDiscard ??
        (() => {
          if (profileState.value.bindingKind === 'standalone_worldbook') {
            props.store.syncAssetEditorDraftWithStandaloneWorldbook(true);
          } else {
            props.store.syncAssetEditorDraftWithBoundAsset(true);
          }
        }),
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

function handleOpenStandaloneWbPicker(hint?: string): void {
  if (props.store.isWritingAsset.value) return;
  guardUnsavedAction(() => {
    standaloneWbPickerHint.value = typeof hint === 'string' ? hint : '';
    showStandaloneWbPicker.value = true;
  });
}

function handleViewportChange(ev?: MediaQueryListEvent): void {
  isMobileViewport.value = ev ? ev.matches : Boolean(mediaQueryList?.matches);
}

function handleKeydown(ev: KeyboardEvent): void {
  if (ev.key !== 'Escape') return;
  if (props.store.isMinimizedPill.value) return;
  if (typeof document !== 'undefined' && document.querySelector('dialog.st-cw-wide-dialog[open]')) {
    return;
  }
  if (showCardPicker.value) {
    showCardPicker.value = false;
    return;
  }
  if (showStandaloneWbPicker.value) {
    showStandaloneWbPicker.value = false;
    standaloneWbPickerHint.value = '';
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

// Docked-drawer left edge drag resize (§4.1 & §5.6: listeners active ONLY while dragging)
function cleanupDockResizeListeners(): void {
  if (typeof window === 'undefined') return;
  window.removeEventListener('pointermove', onDockPointerMove);
  window.removeEventListener('pointerup', onDockPointerUp);
  window.removeEventListener('pointercancel', onDockPointerUp);
}

function onDockPointerMove(event: PointerEvent): void {
  if (!isDockDragging.value || typeof window === 'undefined') return;
  const maxW = Math.max(420, Math.floor(window.innerWidth * 0.72));
  const nextW = Math.max(360, Math.min(maxW, Math.round(window.innerWidth - event.clientX)));
  customDockedWidthPx.value = nextW;
}

function onDockPointerUp(): void {
  if (!isDockDragging.value) return;
  isDockDragging.value = false;
  cleanupDockResizeListeners();
  const w = customDockedWidthPx.value;
  if (w !== null) {
    const preset: DockedWidthPreset = w <= 460 ? 'compact' : w >= 660 ? 'wide' : 'standard';
    props.store.setDockedWidthPreset(preset);
  }
}

function handleDockEdgePointerDown(event: PointerEvent): void {
  if (event.button !== 0 || isMobileViewport.value || props.store.layoutMode.value !== 'docked') {
    return;
  }
  event.preventDefault();
  isDockDragging.value = true;
  if (typeof window !== 'undefined') {
    window.addEventListener('pointermove', onDockPointerMove);
    window.addEventListener('pointerup', onDockPointerUp);
    window.addEventListener('pointercancel', onDockPointerUp);
  }
}

function handleDockEdgeDblClick(): void {
  customDockedWidthPx.value = null;
  props.store.setDockedWidthPreset('standard');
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
  isDockDragging.value = false;
  cleanupDockResizeListeners();
  if (mediaQueryList) {
    mediaQueryList.removeEventListener('change', handleViewportChange);
    mediaQueryList = null;
  }
  window.removeEventListener('keydown', handleKeydown);
});

const isDualPane = computed(
  () => !isMobileViewport.value && props.store.layoutMode.value === 'full',
);

const profileState = computed(() => props.store.threadProfileState.value);
const visibleRightTabs = computed(() => profileState.value.visibleRightTabs);
const isUnboundMode = computed(() => profileState.value.bindingKind === 'unbound');

const ALL_CONFIG_SUB_TABS: readonly ConfigSubTab[] = [
  'profiles',
  'preset',
  'packs',
  'blueprints',
  'manuals',
  'scratchpad',
  'compat',
  'storage',
];

const showIsolatedConfigTabs = ref(false);

const modeConfigSubTabs = computed<ReadonlySet<ConfigSubTab>>(() => {
  const set = new Set<ConfigSubTab>(['profiles', 'preset', 'compat', 'storage']);
  if (profileState.value.protocolEnabled) {
    set.add('manuals');
  }
  if (profileState.value.inheritGlobalCardContext) {
    set.add('packs');
    set.add('blueprints');
    set.add('scratchpad');
  }
  return set;
});

const hiddenConfigSubTabCount = computed(
  () => ALL_CONFIG_SUB_TABS.length - modeConfigSubTabs.value.size,
);

const effectiveVisibleConfigSubTabs = computed<ReadonlySet<ConfigSubTab>>(() =>
  showIsolatedConfigTabs.value ? new Set(ALL_CONFIG_SUB_TABS) : modeConfigSubTabs.value,
);

watch(
  () => [
    props.store.activeThread.value.id,
    profileState.value.profile?.id ?? '',
    profileState.value.bindingKind,
  ] as const,
  () => {
    showIsolatedConfigTabs.value = false;
  },
);

watch(
  effectiveVisibleConfigSubTabs,
  (allowed) => {
    if (!allowed.has(activeConfigSubTab.value)) {
      activeConfigSubTab.value = 'profiles';
    }
  },
  { immediate: true },
);

// Phase 7A (§5.2): Temporary right-pane collapse when entering `unbound` threads.
// NEVER mutates persisted `uiPrefs.collapsedPane`, so switching back to card/worldbook restores user's exact layout.
const unboundTempCollapseOverride = ref<'collapsed' | 'expanded' | null>(null);

watch(
  () => [props.store.activeThread.value.id, profileState.value.bindingKind] as const,
  ([, kind]) => {
    if (kind === 'unbound') {
      unboundTempCollapseOverride.value = 'collapsed';
    } else {
      unboundTempCollapseOverride.value = null;
    }
  },
  { immediate: true },
);

watch(
  visibleRightTabs,
  (allowed) => {
    if (!allowed.has(activeRightTab.value)) {
      activeRightTab.value = allowed.has('assets') ? 'assets' : 'config';
    }
    if (activeSingleTab.value !== 'chat' && !allowed.has(activeSingleTab.value)) {
      activeSingleTab.value = 'chat';
    }
  },
  { immediate: true },
);

const effectiveCollapsedPane = computed<'none' | 'left' | 'right'>(() => {
  if (isUnboundMode.value && unboundTempCollapseOverride.value === 'collapsed') {
    return 'right';
  }
  if (isUnboundMode.value && unboundTempCollapseOverride.value === 'expanded') {
    return 'none';
  }
  return props.store.uiPrefs.collapsedPane;
});

const isRightPaneCollapsed = computed(
  () => isDualPane.value && effectiveCollapsedPane.value === 'right',
);

function toggleFocusDiscussionMode(): void {
  if (!isDualPane.value) return;
  if (isUnboundMode.value) {
    unboundTempCollapseOverride.value = isRightPaneCollapsed.value ? 'expanded' : 'collapsed';
    return;
  }
  props.store.updateUiPrefs({
    collapsedPane: isRightPaneCollapsed.value ? 'none' : 'right',
  });
}

// Lazy activation + v-show keep-alive for Assets/Diff/Preview/Audition tabs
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
    if (next === 'full') {
      customDockedWidthPx.value = null;
    }
  },
);

watch(
  () => props.store.dockedWidthPreset.value,
  () => {
    if (!isDockDragging.value) {
      customDockedWidthPx.value = null;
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

const dockedOverlayStyle = computed(() => {
  if (
    !isMobileViewport.value &&
    props.store.layoutMode.value === 'docked' &&
    customDockedWidthPx.value !== null
  ) {
    return { '--st-cw-dock-custom-w': `${customDockedWidthPx.value}px` };
  }
  return undefined;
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
  const boundName = props.store.activeThread.value.boundCard?.displayName;
  if (props.store.isBoundCardActiveInHost.value && floor >= 0) {
    return `${boundName || '写卡工作台'} · #${floor}`;
  }
  return boundName ? `写卡工作台 · ${boundName}` : '写卡工作台';
});

// Layout dropdown menu items (Phase 6 §4.1: docked width presets folded into layout menu)
const layoutMenuItems = computed<ActionMenuItem[]>(() => {
  const isDocked = props.store.layoutMode.value === 'docked';
  const preset = props.store.dockedWidthPreset.value;
  return [
    {
      id: 'layout_full',
      label: '◫ 全屏双栏',
      checked: !isDocked,
    },
    {
      id: 'layout_docked',
      label: '◧ 侧边停靠',
      checked: isDocked,
    },
    {
      id: 'dock_compact',
      label: '停靠宽度：紧凑',
      checked: isDocked && preset === 'compact',
      separatorBefore: true,
    },
    {
      id: 'dock_standard',
      label: '停靠宽度：标准',
      checked: isDocked && preset === 'standard',
    },
    {
      id: 'dock_wide',
      label: '停靠宽度：宽展',
      checked: isDocked && preset === 'wide',
    },
    {
      id: 'dock_minimize',
      label: '⇥ 收折浮标',
      disabled: !isDocked,
      separatorBefore: true,
    },
  ];
});

function handleLayoutMenuSelect(id: string): void {
  switch (id) {
    case 'layout_full':
      if (props.store.layoutMode.value === 'docked') {
        if (activeSingleTab.value !== 'chat') {
          activeRightTab.value = activeSingleTab.value;
        }
        props.store.setLayoutMode('full');
      }
      break;
    case 'layout_docked':
      if (props.store.layoutMode.value !== 'docked') {
        props.store.setLayoutMode('docked');
      }
      break;
    case 'dock_compact':
      props.store.setLayoutMode('docked');
      props.store.setDockedWidthPreset('compact');
      break;
    case 'dock_standard':
      props.store.setLayoutMode('docked');
      props.store.setDockedWidthPreset('standard');
      break;
    case 'dock_wide':
      props.store.setLayoutMode('docked');
      props.store.setDockedWidthPreset('wide');
      break;
    case 'dock_minimize':
      props.store.setMinimizedPill(true);
      break;
  }
}

function handleSplitCommit(payload: {
  splitRatio: number;
  collapsedPane: 'none' | 'left' | 'right';
}): void {
  if (isUnboundMode.value) {
    unboundTempCollapseOverride.value = payload.collapsedPane === 'right' ? 'collapsed' : 'expanded';
    props.store.updateUiPrefs({ splitRatio: payload.splitRatio });
    return;
  }
  props.store.updateUiPrefs(payload);
}

// Consolidated Global Notice Stack (§4.1)
const globalNotices = computed<NoticeStackItem[]>(() => {
  const list: NoticeStackItem[] = [];
  if (pendingGuardedAction.value) {
    list.push({
      id: 'unsaved-draft-guard',
      level: 'warn',
      priority: 0,
      message: pendingGuardedAction.value.message,
      actions: [
        {
          label: '丢弃并继续',
          variant: 'danger',
          onClick: () => void confirmPendingGuardedAction(),
        },
        {
          label: '返回编辑',
          onClick: cancelPendingGuardedAction,
        },
      ],
    });
  }
  if (
    !props.store.isLoading.value &&
    !props.store.isCoreReadOnly.value &&
    props.store.saveStatus.value === 'error' &&
    props.store.lastSaveError.value
  ) {
    list.push({
      id: 'save-error',
      level: 'danger',
      priority: 1,
      message: `自动保存失败（未落盘修改已保留，稍后将重试）：${props.store.lastSaveError.value}`,
      actions: [
        {
          label: '立即重试保存',
          onClick: () => void props.store.flushSaves(),
        },
      ],
    });
  }
  // Phase 7A (§5.2): Audition escape hatch stays reachable even when current profile hides the `试演` tab
  if (
    !props.store.isLoading.value &&
    !props.store.isCoreReadOnly.value &&
    !visibleRightTabs.value.has('audition') &&
    (props.store.foreignActiveAudition.value || props.store.auditionReturnBookmark.value)
  ) {
    const targetName =
      props.store.foreignActiveAudition.value?.name ||
      props.store.auditionReturnBookmark.value?.targetAvatar ||
      '试演角色';
    list.push({
      id: 'hidden-audition-escape',
      level: 'warn',
      priority: 1,
      message: `🧪 当前酒馆仍处于角色「${targetName}」的实机试演会话中（当前模式隐藏了试演页，可在此直接安全退出）。`,
      actions: [
        {
          label: '↩ 退出试演并恢复原聊',
          variant: 'primary',
          disabled: props.store.isWritingAsset.value || props.store.isGenerating.value,
          onClick: () => void props.store.exitForeignLiveAudition({ deleteTestChat: false }),
        },
        {
          label: '🗑️ 退出并删除测试聊',
          variant: 'danger',
          disabled: props.store.isWritingAsset.value || props.store.isGenerating.value,
          onClick: () => void props.store.exitForeignLiveAudition({ deleteTestChat: true }),
        },
      ],
    });
  }
  if (
    !props.store.isLoading.value &&
    !props.store.isCoreReadOnly.value &&
    props.store.activeCharScriptReloadNotice.value
  ) {
    const actions: NoticeStackAction[] = [];
    if (props.store.isBoundCardInLiveAudition.value) {
      actions.push({
        label: '⚡ 重载脚本并刷新试演',
        variant: 'primary',
        disabled:
          props.store.isWritingAsset.value || props.store.hostLiveChat.value.isHostGenerating,
        onClick: handleReloadScriptsFromBanner,
      });
    }
    actions.push({
      label: '我知道了',
      variant: 'ghost',
      onClick: () => props.store.dismissActiveCharScriptReloadNotice(),
    });
    list.push({
      id: 'script-reload',
      level: 'warn',
      priority: 2,
      message: `⚠️ ${props.store.activeCharScriptReloadNotice.value}`,
      actions,
    });
  }
  return list;
});

function openTab(tab: WorkbenchTab, configSub?: ConfigSubTab): void {
  if (configSub) {
    if (!effectiveVisibleConfigSubTabs.value.has(configSub)) {
      showIsolatedConfigTabs.value = true;
    }
    activeConfigSubTab.value = configSub;
  }
  const effectiveTab: WorkbenchTab =
    tab === 'chat' || visibleRightTabs.value.has(tab) ? tab : 'config';
  if (isDualPane.value) {
    if (effectiveTab !== 'chat') {
      if (isUnboundMode.value) {
        unboundTempCollapseOverride.value = 'expanded';
      } else if (props.store.uiPrefs.collapsedPane === 'right') {
        props.store.updateUiPrefs({ collapsedPane: 'none' });
      }
      activeRightTab.value = effectiveTab;
    }
  } else {
    activeSingleTab.value = effectiveTab;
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

function handleCardCreatedInModal(): void {
  // Phase 6 §2: Creating a new card from current conversation stays on Chat page.
  if (!isDualPane.value) {
    activeSingleTab.value = 'chat';
  }
  setTimeout(() => {
    chatPaneRef.value?.focusComposer();
  }, 0);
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
  if (!b?.avatar) return '选择角色卡';
  if (b.missing) return `⚠️ 卡缺失：${b.displayName}`;
  return `🃏 ${b.displayName}`;
});

const standaloneWbLabel = computed(() => {
  const name = props.store.activeThread.value.boundWorldbookName?.trim();
  if (!name) return '选择独立世界书';
  if (props.store.standaloneWorldbookAsset.value?.status === 'missing') {
    return `⚠️ 书缺失：${name}`;
  }
  return `📚 ${name}`;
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
    :style="dockedOverlayStyle"
    role="dialog"
    :aria-modal="isDualPane || isMobileViewport ? 'true' : 'false'"
    aria-label="写卡工作台"
  >
    <!-- Docked Left-Edge Drag Resize Handle (§4.1) -->
    <div
      v-if="!isMobileViewport && store.layoutMode.value === 'docked'"
      class="st-cw-dock-edge-handle"
      role="separator"
      aria-orientation="vertical"
      aria-label="拖动调整侧边停靠抽屉宽度（双击恢复标准宽度）"
      title="拖动调整抽屉宽度 · 双击恢复标准宽度"
      @pointerdown="handleDockEdgePointerDown"
      @dblclick="handleDockEdgeDblClick"
    />

    <div class="st-cw-shell">
      <!-- Streamlined Top Bar (§4.1: Card pill, save status, external mod | Refresh, Layout dropdown, Close) -->
      <header class="st-cw-header">
        <div class="st-cw-brand">
          <span class="st-cw-brand-icon" aria-hidden="true">
            <i class="fa-solid fa-compass-drafting" />
          </span>
          <span class="st-cw-brand-title">写卡工作台</span>

          <button
            v-if="!store.isLoading.value && !store.isCoreReadOnly.value && profileState.bindingKind === 'character_card'"
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-card-pill"
            :class="{
              'st-cw-card-pill--bound': Boolean(store.boundAsset.value),
              'st-cw-btn--danger': Boolean(store.activeThread.value.boundCard?.missing),
            }"
            :disabled="store.isWritingAsset.value"
            :title="store.activeThread.value.boundCard?.avatar || '选择角色卡或新建角色卡'"
            @click="handleOpenCardPicker"
          >
            {{ boundCardLabel }}
          </button>

          <button
            v-else-if="!store.isLoading.value && !store.isCoreReadOnly.value && profileState.bindingKind === 'standalone_worldbook'"
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-card-pill"
            :class="{
              'st-cw-card-pill--bound': store.standaloneWorldbookAsset.value?.status === 'loaded',
              'st-cw-btn--danger': store.standaloneWorldbookAsset.value?.status === 'missing',
            }"
            :disabled="store.isWritingAsset.value"
            :title="store.activeThread.value.boundWorldbookName || '选择或新建独立世界书'"
            @click="handleOpenStandaloneWbPicker()"
          >
            {{ standaloneWbLabel }}
          </button>

          <button
            v-else-if="!store.isLoading.value && !store.isCoreReadOnly.value && store.activeTaskProfile.value"
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-card-pill"
            title="点击打开任务模式管理"
            @click="openTab('config', 'profiles')"
          >
            ✨ {{ store.activeTaskProfile.value.name }}
          </button>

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

          <span
            v-if="store.boundAsset.value?.externalModified || store.standaloneWorldbookAsset.value?.externalModified"
            class="st-cw-badge st-cw-badge--warn"
            :title="
              store.boundAsset.value?.externalModifiedReason ||
              store.standaloneWorldbookAsset.value?.externalModifiedReason
            "
          >
            外部已修改，建议刷新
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
            v-if="isMobileViewport && store.isBoundCardInLiveAudition.value"
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            title="收起为角落悬浮胶囊，返回试演聊天"
            @click="store.setMinimizedPill(true)"
          >
            ↩ 返回试演
          </button>

          <button
            v-if="isDualPane"
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :class="{ 'st-cw-btn--primary': isRightPaneCollapsed }"
            :aria-pressed="isRightPaneCollapsed"
            :title="
              isRightPaneCollapsed
                ? '恢复右侧资产、提案、预览、试演与设置面板'
                : '一键折叠右侧面板，让对话区全屏铺开专注讨论'
            "
            @click="toggleFocusDiscussionMode"
          >
            {{ isRightPaneCollapsed ? '◫ 展开工作区' : '◧ 专注对话' }}
          </button>

          <ActionMenu
            v-if="!isMobileViewport"
            :items="layoutMenuItems"
            :trigger-label="store.layoutMode.value === 'full' ? '◫ 布局 ▾' : '◧ 停靠 ▾'"
            trigger-class="st-cw-btn st-cw-btn--sm"
            trigger-title="切换全屏双栏 / 侧边停靠及停靠宽度"
            aria-label="布局切换菜单"
            @select="handleLayoutMenuSelect"
          />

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

      <!-- Consolidated Global Notice Stack (§4.1) -->
      <div v-if="globalNotices.length > 0" class="st-cw-global-notices">
        <NoticeStack :items="globalNotices" :max-visible="3" />
      </div>

      <!-- Loading State -->
      <div v-if="store.isLoading.value" class="st-cw-empty-state">
        <h3>正在载入写卡工作台…</h3>
        <p>正在读取提示词积木、预设方案、历史对话与绑定角色卡。</p>
      </div>

      <!-- Core Read Error State (Read-Only Protection) -->
      <div v-else-if="store.isCoreReadOnly.value" class="st-cw-empty-state">
        <h3>核心数据加载失败，已进入只读保护模式</h3>
        <div class="st-cw-banner st-cw-banner--danger st-cw-my-sm">
          <span>{{ store.coreReadError.value }}</span>
        </div>
        <p>
          为避免覆盖已有积木、预设方案、草稿或对话索引，已禁止自动落盘与发送请求。请检查存储连接后重试。
        </p>
        <div class="st-cw-toolbar-row st-cw-empty-actions">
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
        <!-- Desktop Full Dual-Pane IDE (>= 1024px, layoutMode === 'full') with 6/4 SplitPane -->
        <SplitPane
          v-if="isDualPane"
          :ratio="store.uiPrefs.splitRatio"
          :collapsed-pane="effectiveCollapsedPane"
          left-label="对话"
          right-label="工作面板"
          @commit="handleSplitCommit"
        >
          <template #left>
            <ChatPane
              ref="chatPaneRef"
              :store="store"
              :guard-unsaved="guardUnsavedAction"
              @open-preset-tab="openTab('config', 'preset')"
              @open-packs-tab="openTab('config', 'packs')"
              @open-blueprints-tab="openTab('config', 'blueprints')"
              @open-manuals-tab="openTab('config', 'manuals')"
              @open-scratchpad-tab="openTab('config', 'scratchpad')"
              @open-compat-tab="openTab('config', 'compat')"
              @open-profiles-tab="openTab('config', 'profiles')"
              @open-diff-tab="openTab('diff')"
              @open-assets-tab="openTab('assets')"
              @open-card-picker="handleOpenCardPicker"
              @open-standalone-wb-picker="handleOpenStandaloneWbPicker"
            />
          </template>

          <template #right>
            <nav class="st-cw-tabs" aria-label="右侧工作面板导航">
              <button
                v-if="visibleRightTabs.has('assets')"
                type="button"
                class="st-cw-tab"
                :class="{ 'st-cw-tab--active': activeRightTab === 'assets' }"
                @click="activeRightTab = 'assets'"
              >
                🗂️ 资产
              </button>
              <button
                v-if="visibleRightTabs.has('diff')"
                type="button"
                class="st-cw-tab"
                :class="{ 'st-cw-tab--active': activeRightTab === 'diff' }"
                @click="activeRightTab = 'diff'"
              >
                ⚖️ 提案
                <span
                  v-if="store.pendingDiffCount.value > 0"
                  class="st-cw-badge st-cw-badge--success"
                >
                  {{ store.pendingDiffCount.value }}
                </span>
              </button>
              <button
                v-if="visibleRightTabs.has('preview')"
                type="button"
                class="st-cw-tab"
                :class="{ 'st-cw-tab--active': activeRightTab === 'preview' }"
                @click="activeRightTab = 'preview'"
              >
                👁️ 预览
              </button>
              <button
                v-if="visibleRightTabs.has('audition')"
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
                ⚙️ 设置
              </button>
            </nav>

            <div class="st-cw-pane st-cw-pane--single">
              <AssetsWorkspacePane
                v-if="hasOpenedAssetsPane"
                v-show="activeRightTab === 'assets'"
                ref="assetsPaneRef"
                :store="store"
                :is-dual-pane="isDualPane"
                :guard-unsaved="guardUnsavedAction"
                @open-card-picker="handleOpenCardPicker"
                @open-standalone-wb-picker="handleOpenStandaloneWbPicker()"
                @open-diff="openTab('diff')"
                @open-preview="openTab('preview')"
                @open-audition="openTab('audition')"
                @insert-to-chat="handleInsertToChat"
                @send-to-chat="handleSendToChat"
              />
              <StagingDiffPane
                v-if="hasOpenedDiffPane"
                v-show="activeRightTab === 'diff'"
                :store="store"
                :is-dual-pane="isDualPane"
                :guard-unsaved="guardUnsavedAction"
                @open-card-picker="handleOpenCardPicker"
                @open-standalone-wb-picker="handleOpenStandaloneWbPicker()"
                @open-snapshots="openAssetsSubTab('snapshots')"
                @open-preview="openTab('preview')"
                @open-audition="openTab('audition')"
              />
              <SandboxPreviewPane
                v-if="hasOpenedPreviewPane"
                v-show="activeRightTab === 'preview'"
                :store="store"
                :is-dual-pane="isDualPane"
                @open-card-picker="handleOpenCardPicker"
                @open-standalone-wb-picker="handleOpenStandaloneWbPicker()"
                @open-diff="openTab('diff')"
                @open-audition="openTab('audition')"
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
                :is-dual-pane="isDualPane"
                :guard-unsaved="guardUnsavedAction"
                @open-card-picker="handleOpenCardPicker"
                @open-standalone-wb-picker="handleOpenStandaloneWbPicker()"
                @open-diff="openTab('diff')"
                @open-preview="openTab('preview')"
                @open-worldbook-entry="openWorldbookEntryInAssets"
                @insert-to-chat="handleInsertToChat"
                @send-to-chat="handleSendToChat"
              />
              <div v-if="activeRightTab === 'config'" class="st-cw-panel">
                <nav class="st-cw-subtabs" aria-label="设置子面板">
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'profiles' }"
                    @click="activeConfigSubTab = 'profiles'"
                  >
                    🧩 模式 ({{ store.taskProfiles.value.length }})
                  </button>
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'preset' }"
                    @click="activeConfigSubTab = 'preset'"
                  >
                    🎛️ 预设条目 ({{ store.retainedPresetEntryCount.value }})
                  </button>
                  <button
                    v-if="effectiveVisibleConfigSubTabs.has('packs')"
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'packs' }"
                    @click="activeConfigSubTab = 'packs'"
                  >
                    🧱 积木 ({{ store.enabledPacks.value.length }})
                  </button>
                  <button
                    v-if="effectiveVisibleConfigSubTabs.has('blueprints')"
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'blueprints' }"
                    @click="activeConfigSubTab = 'blueprints'"
                  >
                    📐 配方 ({{ store.config.authoringBlueprints?.length ?? 0 }})
                  </button>
                  <button
                    v-if="effectiveVisibleConfigSubTabs.has('manuals')"
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'manuals' }"
                    @click="activeConfigSubTab = 'manuals'"
                  >
                    📖 手册 ({{ store.effectiveManuals.value.length }})
                  </button>
                  <button
                    v-if="effectiveVisibleConfigSubTabs.has('scratchpad')"
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'scratchpad' }"
                    @click="activeConfigSubTab = 'scratchpad'"
                  >
                    📋 草稿 ({{ store.config.scratchpad.length }})
                  </button>
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'compat' }"
                    @click="activeConfigSubTab = 'compat'"
                  >
                    🔌 兼容与预算
                  </button>
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'storage' }"
                    @click="activeConfigSubTab = 'storage'"
                  >
                    💾 存储与备份
                  </button>
                  <button
                    v-if="hiddenConfigSubTabCount > 0"
                    type="button"
                    class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost st-cw-ml-auto"
                    :title="
                      showIsolatedConfigTabs
                        ? '隐藏当前模式已隔离的全局写卡设置页'
                        : '当前模式已隔离全局写卡项，点击可临时展开查看'
                    "
                    @click="showIsolatedConfigTabs = !showIsolatedConfigTabs"
                  >
                    {{
                      showIsolatedConfigTabs
                        ? '收起已隔离项'
                        : `更多设置 (+${hiddenConfigSubTabCount})`
                    }}
                  </button>
                </nav>
                <div class="st-cw-pane st-cw-pane--single">
                  <TaskProfilesPane v-if="activeConfigSubTab === 'profiles'" :store="store" />
                  <PresetLensPane v-else-if="activeConfigSubTab === 'preset'" :store="store" />
                  <PromptPacksPane v-else-if="activeConfigSubTab === 'packs'" :store="store" />
                  <BlueprintsPane v-else-if="activeConfigSubTab === 'blueprints'" :store="store" />
                  <ManualsPane v-else-if="activeConfigSubTab === 'manuals'" :store="store" />
                  <CompatAndBudgetPane v-else-if="activeConfigSubTab === 'compat'" :store="store" />
                  <StorageAndBackupPane v-else-if="activeConfigSubTab === 'storage'" :store="store" />
                  <ScratchpadPane
                    v-else
                    :store="store"
                    @insert-to-chat="handleInsertToChat"
                    @open-assets-tab="openTab('assets')"
                  />
                </div>
              </div>
            </div>
          </template>
        </SplitPane>

        <!-- Single-Column Tabbed Layout (Desktop Docked Drawer OR Mobile/Tablet < 1024px) -->
        <template v-else>
          <nav class="st-cw-tabs st-cw-tabs--scroll" aria-label="工作台面板导航">
            <button
              type="button"
              class="st-cw-tab"
              :class="{ 'st-cw-tab--active': activeSingleTab === 'chat' }"
              @click="activeSingleTab = 'chat'"
            >
              💬 对话
            </button>
            <button
              v-if="visibleRightTabs.has('assets')"
              type="button"
              class="st-cw-tab"
              :class="{ 'st-cw-tab--active': activeSingleTab === 'assets' }"
              @click="activeSingleTab = 'assets'"
            >
              🗂️ 资产
            </button>
            <button
              v-if="visibleRightTabs.has('diff')"
              type="button"
              class="st-cw-tab"
              :class="{ 'st-cw-tab--active': activeSingleTab === 'diff' }"
              @click="activeSingleTab = 'diff'"
            >
              ⚖️ 提案
              <span
                v-if="store.pendingDiffCount.value > 0"
                class="st-cw-badge st-cw-badge--success"
              >
                {{ store.pendingDiffCount.value }}
              </span>
            </button>
            <button
              v-if="visibleRightTabs.has('preview')"
              type="button"
              class="st-cw-tab"
              :class="{ 'st-cw-tab--active': activeSingleTab === 'preview' }"
              @click="activeSingleTab = 'preview'"
            >
              👁️ 预览
            </button>
            <button
              v-if="visibleRightTabs.has('audition')"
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
              ⚙️ 设置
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
                @open-compat-tab="openTab('config', 'compat')"
                @open-profiles-tab="openTab('config', 'profiles')"
                @open-diff-tab="openTab('diff')"
                @open-assets-tab="openTab('assets')"
                @open-card-picker="handleOpenCardPicker"
                @open-standalone-wb-picker="handleOpenStandaloneWbPicker"
              />
              <AssetsWorkspacePane
                v-if="hasOpenedAssetsPane"
                v-show="activeSingleTab === 'assets'"
                ref="assetsPaneRef"
                :store="store"
                :is-dual-pane="isDualPane"
                :guard-unsaved="guardUnsavedAction"
                @open-card-picker="handleOpenCardPicker"
                @open-standalone-wb-picker="handleOpenStandaloneWbPicker()"
                @open-diff="openTab('diff')"
                @open-preview="openTab('preview')"
                @open-audition="openTab('audition')"
                @insert-to-chat="handleInsertToChat"
                @send-to-chat="handleSendToChat"
              />
              <StagingDiffPane
                v-if="hasOpenedDiffPane"
                v-show="activeSingleTab === 'diff'"
                :store="store"
                :is-dual-pane="isDualPane"
                :guard-unsaved="guardUnsavedAction"
                @open-card-picker="handleOpenCardPicker"
                @open-standalone-wb-picker="handleOpenStandaloneWbPicker()"
                @open-snapshots="openAssetsSubTab('snapshots')"
                @open-preview="openTab('preview')"
                @open-audition="openTab('audition')"
              />
              <SandboxPreviewPane
                v-if="hasOpenedPreviewPane"
                v-show="activeSingleTab === 'preview'"
                :store="store"
                :is-dual-pane="isDualPane"
                @open-card-picker="handleOpenCardPicker"
                @open-standalone-wb-picker="handleOpenStandaloneWbPicker()"
                @open-diff="openTab('diff')"
                @open-audition="openTab('audition')"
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
                :is-dual-pane="isDualPane"
                :guard-unsaved="guardUnsavedAction"
                @open-card-picker="handleOpenCardPicker"
                @open-standalone-wb-picker="handleOpenStandaloneWbPicker()"
                @open-diff="openTab('diff')"
                @open-preview="openTab('preview')"
                @open-worldbook-entry="openWorldbookEntryInAssets"
                @insert-to-chat="handleInsertToChat"
                @send-to-chat="handleSendToChat"
              />
              <div v-if="activeSingleTab === 'config'" class="st-cw-panel">
                <nav class="st-cw-subtabs" aria-label="设置子面板">
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'profiles' }"
                    @click="activeConfigSubTab = 'profiles'"
                  >
                    🧩 模式
                  </button>
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'preset' }"
                    @click="activeConfigSubTab = 'preset'"
                  >
                    🎛️ 预设条目
                  </button>
                  <button
                    v-if="effectiveVisibleConfigSubTabs.has('packs')"
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'packs' }"
                    @click="activeConfigSubTab = 'packs'"
                  >
                    🧱 积木
                  </button>
                  <button
                    v-if="effectiveVisibleConfigSubTabs.has('blueprints')"
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'blueprints' }"
                    @click="activeConfigSubTab = 'blueprints'"
                  >
                    📐 配方
                  </button>
                  <button
                    v-if="effectiveVisibleConfigSubTabs.has('manuals')"
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'manuals' }"
                    @click="activeConfigSubTab = 'manuals'"
                  >
                    📖 手册
                  </button>
                  <button
                    v-if="effectiveVisibleConfigSubTabs.has('scratchpad')"
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'scratchpad' }"
                    @click="activeConfigSubTab = 'scratchpad'"
                  >
                    📋 草稿
                  </button>
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'compat' }"
                    @click="activeConfigSubTab = 'compat'"
                  >
                    🔌 兼容与预算
                  </button>
                  <button
                    type="button"
                    class="st-cw-subtab"
                    :class="{ 'st-cw-subtab--active': activeConfigSubTab === 'storage' }"
                    @click="activeConfigSubTab = 'storage'"
                  >
                    💾 存储与备份
                  </button>
                  <button
                    v-if="hiddenConfigSubTabCount > 0"
                    type="button"
                    class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost st-cw-ml-auto"
                    :title="
                      showIsolatedConfigTabs
                        ? '隐藏当前模式已隔离的全局写卡设置页'
                        : '当前模式已隔离全局写卡项，点击可临时展开查看'
                    "
                    @click="showIsolatedConfigTabs = !showIsolatedConfigTabs"
                  >
                    {{
                      showIsolatedConfigTabs
                        ? '收起已隔离项'
                        : `更多设置 (+${hiddenConfigSubTabCount})`
                    }}
                  </button>
                </nav>
                <div class="st-cw-pane st-cw-pane--single">
                  <TaskProfilesPane v-if="activeConfigSubTab === 'profiles'" :store="store" />
                  <PresetLensPane v-else-if="activeConfigSubTab === 'preset'" :store="store" />
                  <PromptPacksPane v-else-if="activeConfigSubTab === 'packs'" :store="store" />
                  <BlueprintsPane v-else-if="activeConfigSubTab === 'blueprints'" :store="store" />
                  <ManualsPane v-else-if="activeConfigSubTab === 'manuals'" :store="store" />
                  <CompatAndBudgetPane v-else-if="activeConfigSubTab === 'compat'" :store="store" />
                  <StorageAndBackupPane v-else-if="activeConfigSubTab === 'storage'" :store="store" />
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

      <!-- Unified Card Selection / Create Modal -->
      <CardPickerModal
        v-if="showCardPicker"
        :store="store"
        @close="showCardPicker = false"
        @bound="openTab('assets')"
        @created="handleCardCreatedInModal"
      />

      <!-- Phase 7B: Lazy Standalone Worldbook Selection / Create Modal -->
      <StandaloneWorldbookPickerModal
        v-if="showStandaloneWbPicker"
        :open="showStandaloneWbPicker"
        :store="store"
        :hint="standaloneWbPickerHint"
        @close="showStandaloneWbPicker = false; standaloneWbPickerHint = ''"
      />
    </div>
  </div>
</template>
