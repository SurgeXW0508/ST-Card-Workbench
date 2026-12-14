<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue';
import type { RawWorldbookEntry, StagingDiffItem } from '@/types';
import { getSortedWorldbookEntries } from '@/domain/cardCatalogBuilder';
import {
  buildIncrementalWorldbookUpdateOp,
  createWorldbookEntryFormState,
  deepClone,
  type WorldbookEntryFormState,
} from '@/domain/diffEngine';
import { generateSafeId } from '@/domain/fingerprint';
import {
  analyzeLiveFloor,
  extractHostFloorSnapshots,
  formatLiveAuditionDiagnosticsForChat,
  selectDefaultFloorIndex,
  type LiveFloorSnapshot,
} from '@/domain/liveFloorDiagnostics';
import { resolveCardMvuState } from '@/domain/mvuScaffold';
import {
  runWorldInfoDryRun,
  type PrimaryWorldbookInspectItem,
  type WorldInfoDryRunReport,
  type WorldInfoDryRunSourceMode,
} from '@/domain/worldInfoDryRun';
import { WORKBENCH_TEST_CHAT_FILE, WORKBENCH_TEST_CHAT_NAME } from '@/services/hostAuditionBridge';
import type { WorkbenchStore } from '@/state/workbenchStore';
import WorldbookEntryEditor from './assets/WorldbookEntryEditor.vue';
import ActionMenu, { type ActionMenuItem } from './shared/ActionMenu.vue';
import EmptyState from './shared/EmptyState.vue';

const props = withDefaults(
  defineProps<{
    store: WorkbenchStore;
    active?: boolean;
    isMobileViewport?: boolean;
    isDualPane?: boolean;
    guardUnsaved?: (action: () => void | Promise<void>) => void;
  }>(),
  {
    active: true,
    isDualPane: true,
  },
);

const emit = defineEmits<{
  (e: 'open-card-picker'): void;
  (e: 'open-diff'): void;
  (e: 'open-preview'): void;
  (e: 'open-worldbook-entry', uid: number): void;
  (e: 'insert-to-chat', text: string): void;
  (e: 'send-to-chat', text: string): void;
}>();

type PrimaryFilterKind = 'all' | 'activated' | 'inactive_green' | 'constant' | 'disabled';

// --- Audition Lifecycle Confirmations (Inline 2-step, zero blocking window.confirm) ---
const pendingConfirmAction = ref<'reset' | 'delete' | null>(null);

// --- World Info Dry-Run Inspector State ---
const wiSourceMode = ref<WorldInfoDryRunSourceMode>('live_chat');
const customScanText = ref('');
const wiRunning = ref(false);
const wiError = ref<string | null>(null);
const wiReport = ref<WorldInfoDryRunReport | null>(null);
const wiPrimaryFilter = ref<PrimaryFilterKind>('all');
const expandedPrimaryUids = ref<Set<number>>(new Set());
const externalDrawerOpen = ref(false);
const externalDrawerRef = ref<HTMLElement | null>(null);
const pendingDryRunRefresh = ref(false);

// --- Real Floor MVU Diagnostics State ---
const floorSnapshots = ref<LiveFloorSnapshot[]>([]);
const selectedFloorIndex = ref<number>(-1);
const showRawFloorStatJson = ref(false);
const showUpdateBlockFull = ref(false);
const diagnosticNote = ref('');

// --- Phase 6D §4.4: In-place Worldbook Entry Editing & Save-and-Rerun ---
const inlineEditUid = ref<number | null>(null);
const inlineEditBaseline = ref<RawWorldbookEntry | null>(null);
const inlineEditInitialForm = ref<WorldbookEntryFormState | null>(null);
const inlineEditForm = reactive<WorldbookEntryFormState>(createWorldbookEntryFormState(null));
const inlineEditFeedback = ref<{ type: 'info' | 'warn' | 'danger'; text: string } | null>(null);

const auditionMoreMenuItems = computed<ActionMenuItem[]>(() => {
  const busy =
    props.store.isWritingAsset.value ||
    props.store.isGenerating.value ||
    liveChat.value.isHostGenerating;
  return [
    { id: 'reset', label: '🔄 重置测试档', disabled: busy },
    { id: 'delete', label: '🗑️ 删除测试档', danger: true, disabled: busy, separatorBefore: true },
  ];
});

function handleAuditionMenuSelect(id: string): void {
  if (id === 'reset') {
    pendingConfirmAction.value = pendingConfirmAction.value === 'reset' ? null : 'reset';
  } else if (id === 'delete') {
    pendingConfirmAction.value = pendingConfirmAction.value === 'delete' ? null : 'delete';
  }
}

function openInlineEditWorldbookEntry(uid: number): void {
  inlineEditFeedback.value = null;
  if (inlineEditUid.value === uid) {
    inlineEditUid.value = null;
    inlineEditBaseline.value = null;
    inlineEditInitialForm.value = null;
    return;
  }
  const asset = boundAsset.value;
  if (!asset) return;
  const entry = getSortedWorldbookEntries(asset).find((e) => e.uid === uid);
  if (!entry) return;
  const form = createWorldbookEntryFormState(entry);
  inlineEditUid.value = uid;
  inlineEditBaseline.value = deepClone(entry);
  inlineEditInitialForm.value = deepClone(form);
  Object.assign(inlineEditForm, form);
}

function cancelInlineEditWorldbookEntry(): void {
  inlineEditUid.value = null;
  inlineEditBaseline.value = null;
  inlineEditInitialForm.value = null;
  inlineEditFeedback.value = null;
}

async function saveAndRerunInlineWorldbookEntry(): Promise<void> {
  const asset = boundAsset.value;
  const baseline = inlineEditBaseline.value;
  const initialForm = inlineEditInitialForm.value;
  if (!asset || !baseline || !initialForm || inlineEditUid.value === null) return;

  inlineEditFeedback.value = null;
  const worldbookName = asset.primaryWorldbookName ?? '';
  const op = buildIncrementalWorldbookUpdateOp(
    baseline,
    initialForm,
    inlineEditForm,
    worldbookName,
  );
  if (!op) {
    inlineEditFeedback.value = { type: 'info', text: '未检测到字段修改，已重新执行本地模拟。' };
    cancelInlineEditWorldbookEntry();
    await executeDryRun();
    return;
  }

  const now = Date.now();
  const uid = inlineEditUid.value;
  const item: StagingDiffItem = {
    id: generateSafeId('man'),
    targetAvatar: asset.avatar,
    op,
    summary: `试演就地修改世界书条目 #${uid}「${inlineEditForm.comment || baseline.comment || '未命名'}」`,
    selected: true,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  const outcome = await props.store.applyManualAssetOps([item], {
    snapshotLabel: `试演就地修改世界书条目 #${uid} 前`,
  });

  if (outcome.status === 'ok') {
    cancelInlineEditWorldbookEntry();
    inlineEditFeedback.value = {
      type: 'info',
      text: `已保存条目 #${uid}（已留存写前快照）并重新执行本地模拟。`,
    };
    await executeDryRun();
  } else if (outcome.status === 'conflict') {
    inlineEditFeedback.value = {
      type: 'warn',
      text: `保存冲突：${outcome.conflicts.map((c) => c.reason).join('；')}`,
    };
  } else {
    inlineEditFeedback.value = {
      type: 'danger',
      text: `保存失败：${outcome.error}`,
    };
  }
}

const isPaneActive = computed(() => props.active !== false);
const boundAsset = computed(() => props.store.boundAsset.value);
const mvuState = computed(() => resolveCardMvuState(boundAsset.value));
const liveChat = computed(() => props.store.hostLiveChat.value);
const isInAudition = computed(() => props.store.isBoundCardInLiveAudition.value);
const isBoundActiveInHost = computed(() => props.store.isBoundCardActiveInHost.value);
const foreignAudition = computed(() => props.store.foreignActiveAudition.value);

const auditionStatusMeta = computed(() => {
  if (!boundAsset.value) {
    return { dot: 'muted', text: '未绑定角色卡' };
  }
  if (isInAudition.value) {
    const floorTag =
      liveChat.value.latestFloorIndex >= 0 ? ` · 第 #${liveChat.value.latestFloorIndex} 楼` : ' · 等待开场';
    return {
      dot: 'live',
      text: `正在 ${WORKBENCH_TEST_CHAT_NAME} 实机试演${floorTag}`,
    };
  }
  if (isBoundActiveInHost.value) {
    return {
      dot: 'warn',
      text: `宿主正打开本卡正式聊天「${liveChat.value.liveChatId || '当前聊天'}」（只读诊断）`,
    };
  }
  return {
    dot: 'muted',
    text: '离线改卡态（宿主未打开本卡试演）',
  };
});

function runGuarded(action: () => void | Promise<void>): void {
  if (props.guardUnsaved) {
    props.guardUnsaved(action);
  } else {
    void action();
  }
}

function handleEnterAudition(): void {
  pendingConfirmAction.value = null;
  runGuarded(async () => {
    const res = await props.store.enterLiveAudition({
      isMobile: Boolean(props.isMobileViewport),
    });
    if (res.ok) {
      refreshFloorSnapshots(true);
      if (isPaneActive.value) {
        pendingDryRunRefresh.value = false;
        void executeDryRun();
      } else {
        pendingDryRunRefresh.value = true;
      }
    }
  });
}

function handleReloadScripts(): void {
  pendingConfirmAction.value = null;
  runGuarded(async () => {
    const res = await props.store.reloadAuditionScripts();
    if (res.ok) {
      refreshFloorSnapshots(true);
    }
  });
}

function handleExitAudition(deleteTestChat = false): void {
  pendingConfirmAction.value = null;
  runGuarded(async () => {
    await props.store.exitLiveAudition({ deleteTestChat });
    refreshFloorSnapshots(true);
  });
}

function handleExitForeignAudition(): void {
  pendingConfirmAction.value = null;
  runGuarded(async () => {
    await props.store.exitForeignLiveAudition({ deleteTestChat: false });
    refreshFloorSnapshots(true);
  });
}

function handleConfirmResetOrDelete(): void {
  const act = pendingConfirmAction.value;
  pendingConfirmAction.value = null;
  if (act === 'reset') {
    runGuarded(async () => {
      const res = await props.store.resetAuditionTestChat();
      if (res.ok) {
        refreshFloorSnapshots(true);
        if (isPaneActive.value) {
          pendingDryRunRefresh.value = false;
          void executeDryRun();
        } else {
          pendingDryRunRefresh.value = true;
        }
      }
    });
  } else if (act === 'delete') {
    handleExitAudition(true);
  }
}

function handleCollapseToPill(): void {
  props.store.setMinimizedPill(true);
}

// --- World Info Dry-Run Logic ---

async function executeDryRun(): Promise<void> {
  const asset = boundAsset.value;
  if (!asset) {
    wiReport.value = null;
    pendingDryRunRefresh.value = false;
    return;
  }
  if (wiRunning.value) return;
  wiRunning.value = true;
  wiError.value = null;
  pendingDryRunRefresh.value = false;
  try {
    const ctx = props.store.getHostLiveContext();
    wiReport.value = await runWorldInfoDryRun({
      asset,
      context: ctx,
      liveHostAvatar: liveChat.value.liveAvatar,
      sourceMode: wiSourceMode.value,
      customText: customScanText.value,
      cachedWorldInfoSettings: props.store.getCachedHostWorldInfoSettings(),
    });
  } catch (err) {
    wiError.value = err instanceof Error ? err.message : String(err);
  } finally {
    wiRunning.value = false;
  }
}

const primaryCounts = computed(() => {
  const items = wiReport.value?.primaryItems ?? [];
  return {
    all: items.length,
    activated: items.filter((i) => i.activated).length,
    inactive_green: items.filter((i) => i.status === 'inactive_green').length,
    constant: items.filter((i) => i.constant && !i.disable).length,
    disabled: items.filter((i) => i.status === 'disabled').length,
  };
});

const filteredPrimaryItems = computed<PrimaryWorldbookInspectItem[]>(() => {
  const items = wiReport.value?.primaryItems ?? [];
  switch (wiPrimaryFilter.value) {
    case 'activated':
      return items.filter((i) => i.activated);
    case 'inactive_green':
      return items.filter((i) => i.status === 'inactive_green');
    case 'constant':
      return items.filter((i) => i.constant && !i.disable);
    case 'disabled':
      return items.filter((i) => i.status === 'disabled');
    default:
      return items;
  }
});

function togglePrimaryExpand(uid: number): void {
  const next = new Set(expandedPrimaryUids.value);
  if (next.has(uid)) {
    next.delete(uid);
  } else {
    next.add(uid);
  }
  expandedPrimaryUids.value = next;
}

function getPrimaryReasonLabel(item: PrimaryWorldbookInspectItem): string {
  switch (item.status) {
    case 'activated_constant':
      return '🔵 常驻蓝灯';
    case 'activated_keyword':
      return item.matchedKeys.length > 0
        ? `🟢 命中：${item.matchedKeys.slice(0, 3).join(', ')}`
        : '🟢 关键词命中';
    case 'activated_recursive':
      return item.matchedKeys.length > 0
        ? `🔁 递归：${item.matchedKeys.slice(0, 2).join(', ')}`
        : '🔁 递归激活';
    case 'disabled':
      return '⏸️ 已禁用';
    default:
      return '⚪ 未命中';
  }
}

async function jumpToExternalDrawer(): Promise<void> {
  externalDrawerOpen.value = true;
  await nextTick();
  externalDrawerRef.value?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
}

// --- Real Floor Variable Inspection ---

function refreshFloorSnapshots(resetToLatest = false): void {
  if (!isBoundActiveInHost.value) {
    floorSnapshots.value = [];
    selectedFloorIndex.value = -1;
    return;
  }
  const prevDefault = selectDefaultFloorIndex(floorSnapshots.value);
  const wasTrackingLatest =
    selectedFloorIndex.value === -1 || selectedFloorIndex.value === prevDefault;

  const ctx = props.store.getHostLiveContext();
  const next = extractHostFloorSnapshots(ctx?.chat);
  floorSnapshots.value = next;
  const selectable = next.filter((f) => !f.isSystem);
  const currentStillValid = selectable.some((f) => f.floorIndex === selectedFloorIndex.value);
  if (resetToLatest || wasTrackingLatest || !currentStillValid) {
    selectedFloorIndex.value = selectDefaultFloorIndex(next);
  }
}

const selectableFloors = computed(() => floorSnapshots.value.filter((f) => !f.isSystem));

const floorAnalysis = computed(() =>
  analyzeLiveFloor(floorSnapshots.value, selectedFloorIndex.value, mvuState.value),
);

function buildDiagnosticText(): string {
  const asset = boundAsset.value;
  const budget = props.store.contextBudget.value;
  return formatLiveAuditionDiagnosticsForChat({
    cardName: asset?.card.name || asset?.avatar || '',
    avatar: asset?.avatar || '',
    chatId: liveChat.value.liveChatId,
    isWorkbenchTest: isInAudition.value,
    analysis: floorAnalysis.value,
    dryRunReport: wiReport.value,
    userNote: diagnosticNote.value,
    maxChars: budget.diagnosticsMaxChars,
    unlimited: budget.unlimitedPassThrough,
  });
}

function handleForwardDiagnostics(autoSend: boolean): void {
  const text = buildDiagnosticText();
  if (autoSend) {
    emit('send-to-chat', text);
  } else {
    emit('insert-to-chat', text);
  }
}

// Sync when bound card changes, host chat activity fires, or pane becomes visible.
// Pauses background local dry-runs while hidden in another tab, minimized to pill, or during generation.
watch(
  () => [
    boundAsset.value?.avatar,
    boundAsset.value?.worldbookFingerprint,
    props.store.hostChatRevision.value,
    isBoundActiveInHost.value,
    isPaneActive.value,
    liveChat.value.isHostGenerating,
  ] as const,
  ([avatar, wbFp, chatRev, activeInHost, paneActive, hostGen], prev) => {
    const avatarChanged = !prev || prev[0] !== avatar;
    const wbChanged = !prev || prev[1] !== wbFp;
    const chatRevChanged = Boolean(prev && prev[2] !== chatRev);
    const activeInHostChanged = Boolean(prev && prev[3] !== activeInHost);
    const becameActive = Boolean(prev && !prev[4] && paneActive);
    const hostGenFinished = Boolean(prev && prev[5] && !hostGen);

    if (avatarChanged) {
      wiReport.value = null;
      expandedPrimaryUids.value = new Set();
      externalDrawerOpen.value = false;
      pendingConfirmAction.value = null;
      pendingDryRunRefresh.value = false;
      cancelInlineEditWorldbookEntry();
    }

    if (activeInHost) {
      if (paneActive) {
        refreshFloorSnapshots(avatarChanged || activeInHostChanged);
      }
    } else {
      floorSnapshots.value = [];
      selectedFloorIndex.value = -1;
    }

    const dataNeedsDryRun =
      avatarChanged ||
      wbChanged ||
      (wiSourceMode.value === 'live_chat' && (chatRevChanged || activeInHostChanged));

    if (!avatar) return;

    if (!paneActive) {
      if (dataNeedsDryRun) {
        pendingDryRunRefresh.value = true;
      }
      return;
    }

    if (props.store.isGenerating.value || hostGen) {
      if (dataNeedsDryRun) {
        pendingDryRunRefresh.value = true;
      }
      return;
    }

    const shouldCatchUp =
      (becameActive || hostGenFinished) && (pendingDryRunRefresh.value || wiReport.value === null);
    if (dataNeedsDryRun || shouldCatchUp) {
      pendingDryRunRefresh.value = false;
      void executeDryRun();
    }
  },
  { immediate: true },
);
</script>

<template>
  <section class="st-cw-panel">
    <!-- Unbound State -->
    <EmptyState
      v-if="!boundAsset"
      title="尚未绑定目标角色卡"
      :description="`请先选择一张角色卡，即可一键进入隔离的 ${WORKBENCH_TEST_CHAT_NAME} 试演聊天、运行世界书激活模拟并检视真实楼层 MVU 变量变化。`"
      :is-dual-pane="isDualPane"
    >
      <template #actions>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--primary"
          @click="emit('open-card-picker')"
        >
          选择角色卡
        </button>
      </template>
    </EmptyState>

    <div v-else class="st-cw-audition-wrap">
      <!-- 1. Live Audition Lifecycle Strip -->
      <div class="st-cw-card st-cw-audition-bar">
        <div class="st-cw-toolbar-row st-cw-justify-between">
          <div class="st-cw-audition-status">
            <span
              class="st-cw-status-dot"
              :class="`st-cw-status-dot--${auditionStatusMeta.dot}`"
              aria-hidden="true"
            />
            <strong>{{ auditionStatusMeta.text }}</strong>
            <span v-if="liveChat.isHostGenerating" class="st-cw-badge st-cw-badge--warn">
              酒馆回复生成中…
            </span>
          </div>

          <div class="st-cw-toolbar-row">
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="emit('open-diff')">
              ⚖️ 提案 ({{ store.pendingDiffCount.value }})
            </button>
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="emit('open-preview')">
              👁️ 预览
            </button>
            <button
              v-if="isInAudition || isMobileViewport"
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :title="
                isMobileViewport
                  ? '收起工作台为角落悬浮胶囊，返回试演聊天'
                  : '收折为右侧贴边浮标，不遮挡酒馆聊天区'
              "
              @click="handleCollapseToPill"
            >
              {{ isMobileViewport ? '↩ 返回试演' : '⇥ 贴边收折' }}
            </button>
          </div>
        </div>

        <div class="st-cw-toolbar-row">
          <button
            v-if="!isInAudition"
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            :disabled="
              store.isWritingAsset.value ||
              store.isGenerating.value ||
              liveChat.isHostGenerating ||
              Boolean(foreignAudition)
            "
            :title="
              foreignAudition
                ? `请先退出「${foreignAudition.name}」的试演，再进入当前角色试演`
                : `无损进入隔离试演聊天 ${WORKBENCH_TEST_CHAT_NAME}`
            "
            @click="handleEnterAudition"
          >
            🚀 进入 / 继续 {{ WORKBENCH_TEST_CHAT_NAME }} 试演
          </button>

          <template v-else>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :class="{ 'st-cw-btn--primary': Boolean(store.activeCharScriptReloadNotice.value) }"
              :disabled="
                store.isWritingAsset.value || store.isGenerating.value || liveChat.isHostGenerating
              "
              title="安全卸载并重进试演，使酒馆助手立即加载最新卡内脚本与 Schema"
              @click="handleReloadScripts"
            >
              ⚡ 重载脚本并刷新
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :disabled="
                store.isWritingAsset.value || store.isGenerating.value || liveChat.isHostGenerating
              "
              title="默认保留测试档进度，恢复原卡聊天指针并切回进入试演前的聊天"
              @click="handleExitAudition(false)"
            >
              ↩ 退出试演返回原聊天
            </button>
            <ActionMenu
              :items="auditionMoreMenuItems"
              aria-label="测试档管理"
              @select="handleAuditionMenuSelect"
            />
          </template>
        </div>

        <!-- Foreign Active Audition Mutex Warning & In-Place One-Click Exit -->
        <div v-if="foreignAudition" class="st-cw-banner st-cw-banner--warn">
          <span>
            ⚠️ 角色「{{ foreignAudition.name }}」仍处于 <code>{{ WORKBENCH_TEST_CHAT_NAME }}</code>
            试演中尚未退出。为防止覆盖原聊天返回书签，请先退出前卡试演。
          </span>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            :disabled="
              store.isWritingAsset.value || store.isGenerating.value || liveChat.isHostGenerating
            "
            @click="handleExitForeignAudition"
          >
            ↩ 先退出「{{ foreignAudition.name }}」试演并返回原聊天
          </button>
        </div>

        <!-- Inline 2-step confirmation for Reset / Delete (hard-locked to [Workbench_Test].jsonl) -->
        <div v-if="pendingConfirmAction" class="st-cw-banner st-cw-banner--warn">
          <span>
            {{
              pendingConfirmAction === 'reset'
                ? `确认重置专用测试档 ${WORKBENCH_TEST_CHAT_FILE}？将重回第 0 楼并重新触发开场白与 MVU 初始化（绝不触碰正式游玩聊天）。`
                : `确认永久删除专用测试档 ${WORKBENCH_TEST_CHAT_FILE} 并切回原聊天？（绝不触碰任何正式游玩聊天）`
            }}
          </span>
          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
              @click="handleConfirmResetOrDelete"
            >
              确认{{ pendingConfirmAction === 'reset' ? '重置' : '删除' }}
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="pendingConfirmAction = null"
            >
              取消
            </button>
          </div>
        </div>

        <div v-if="store.auditionError.value" class="st-cw-banner st-cw-banner--danger">
          <span>{{ store.auditionError.value }}</span>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            @click="store.dismissAuditionFeedback()"
          >
            ✕
          </button>
        </div>

        <div v-else-if="store.auditionNotice.value" class="st-cw-banner st-cw-banner--info">
          <span>{{ store.auditionNotice.value }}</span>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            @click="store.dismissAuditionFeedback()"
          >
            ✕
          </button>
        </div>
      </div>

      <!-- 2. Layered World Info Local Simulation Inspector -->
      <div class="st-cw-card st-cw-wi-panel">
        <div class="st-cw-toolbar-row st-cw-justify-between">
          <div class="st-cw-toolbar-row">
            <strong>🌍 世界书激活透视</strong>
            <span class="st-cw-badge" title="纯只读本地模拟 (Dry-Run)，不污染酒馆状态">
              本地模拟 · 零污染
            </span>
          </div>

          <div class="st-cw-toolbar-row">
            <div class="st-cw-seg" role="group" aria-label="模拟输入源">
              <button
                type="button"
                class="st-cw-seg-btn"
                :class="{ 'st-cw-seg-btn--active': wiSourceMode === 'live_chat' }"
                @click="
                  wiSourceMode = 'live_chat';
                  executeDryRun();
                "
              >
                实机上下文
              </button>
              <button
                type="button"
                class="st-cw-seg-btn"
                :class="{ 'st-cw-seg-btn--active': wiSourceMode === 'custom_text' }"
                @click="wiSourceMode = 'custom_text'"
              >
                模拟文本
              </button>
            </div>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
              :disabled="wiRunning"
              @click="executeDryRun"
            >
              {{ wiRunning ? '扫描中…' : '▶ 运行模拟' }}
            </button>
          </div>
        </div>

        <div v-if="wiSourceMode === 'custom_text'" class="st-cw-field">
          <label>模拟对话文本（按时间正序输入，多轮可用单独一行 <code>---</code> 分隔）</label>
          <textarea
            v-model="customScanText"
            class="st-cw-textarea"
            rows="3"
            placeholder="例如：&#10;User: 你好，今天工坊里有什么新魔药？&#10;---&#10;Alice: 刚熬好一瓶星光药剂。"
          />
        </div>

        <div v-if="wiError" class="st-cw-banner st-cw-banner--danger">
          <span>模拟失败：{{ wiError }}</span>
        </div>

        <div
          v-if="inlineEditFeedback"
          class="st-cw-banner"
          :class="`st-cw-banner--${inlineEditFeedback.type}`"
        >
          <span>{{ inlineEditFeedback.text }}</span>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            @click="inlineEditFeedback = null"
          >
            ✕
          </button>
        </div>

        <template v-if="wiReport">
          <!-- Layer 1: Top Summary Strip & Global Mount Reminder Pill -->
          <div class="st-cw-wi-summary-strip">
            <div class="st-cw-wi-kpi-group">
              <span class="st-cw-wi-kpi">
                主书命中 <strong>{{ wiReport.primaryActivatedCount }}</strong> 条
              </span>
              <span class="st-cw-wi-kpi">
                注入 <strong>{{ wiReport.primaryTotalChars.toLocaleString() }}</strong> 字
                <small>(~{{ wiReport.estimatedTokens }} tok)</small>
              </span>
              <span
                class="st-cw-badge"
                :class="
                  wiReport.isLiveHostCardMatched && wiReport.sourceMode === 'live_chat'
                    ? 'st-cw-badge--success'
                    : 'st-cw-badge--accent'
                "
              >
                {{
                  wiReport.sourceMode === 'custom_text'
                    ? '模拟文本扫描'
                    : wiReport.isLiveHostCardMatched
                      ? '实机楼层本地模拟'
                      : '纯只读主书模拟'
                }}
              </span>
            </div>

            <!-- Global Worldbook Mount Reminder Capsule -->
            <button
              v-if="wiReport.mountedGlobalWorldbooks.length > 0 || Boolean(wiReport.chatBoundWorldbook)"
              type="button"
              class="st-cw-wi-global-pill st-cw-wi-global-pill--mounted"
              :title="`已挂载全局世界书：${wiReport.mountedGlobalWorldbooks.join('、') || '（仅聊天书）'}。点击查看底部清单`"
              @click="jumpToExternalDrawer"
            >
              🌐 已挂载 {{ wiReport.mountedGlobalWorldbooks.length }} 本全局书
              <template v-if="wiReport.chatBoundWorldbook">
                · 聊天书：{{ wiReport.chatBoundWorldbook }}
              </template>
              <span class="st-cw-wi-global-arrow">↓</span>
            </button>
            <span v-else class="st-cw-wi-global-pill st-cw-wi-global-pill--quiet">
              🌐 未挂载全局世界书
            </span>
          </div>

          <div class="st-cw-wi-offline-hint">
            <span>{{ wiReport.modeNote }}</span>
            <button
              v-if="!isInAudition && !wiReport.isLiveHostCardMatched && !foreignAudition"
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              :disabled="store.isWritingAsset.value || liveChat.isHostGenerating"
              @click="handleEnterAudition"
            >
              进入实机试演 →
            </button>
          </div>

          <!-- Layer 2: Center Main View — Primary Worldbook Focus -->
          <div class="st-cw-wi-primary">
            <div class="st-cw-wi-primary-head">
              <span class="st-cw-wi-book-title">
                📖 主世界书：<strong>{{ wiReport.primaryWorldbookName || '未绑定主世界书' }}</strong>
                <small v-if="wiReport.primaryWorldbookName">
                  （命中 {{ wiReport.primaryActivatedCount }} / {{ primaryCounts.all }} 条 ·
                  {{ wiReport.primaryTotalChars.toLocaleString() }} 字）
                </small>
              </span>

              <div class="st-cw-wi-filters" role="group" aria-label="主世界书条目筛选">
                <button
                  type="button"
                  class="st-cw-filter-pill"
                  :class="{ 'st-cw-filter-pill--active': wiPrimaryFilter === 'all' }"
                  @click="wiPrimaryFilter = 'all'"
                >
                  全部 ({{ primaryCounts.all }})
                </button>
                <button
                  type="button"
                  class="st-cw-filter-pill"
                  :class="{ 'st-cw-filter-pill--active': wiPrimaryFilter === 'activated' }"
                  @click="wiPrimaryFilter = 'activated'"
                >
                  🟢 本次命中 ({{ primaryCounts.activated }})
                </button>
                <button
                  type="button"
                  class="st-cw-filter-pill"
                  :class="{ 'st-cw-filter-pill--active': wiPrimaryFilter === 'inactive_green' }"
                  @click="wiPrimaryFilter = 'inactive_green'"
                >
                  ⚪ 未命中绿灯 ({{ primaryCounts.inactive_green }})
                </button>
                <button
                  type="button"
                  class="st-cw-filter-pill"
                  :class="{ 'st-cw-filter-pill--active': wiPrimaryFilter === 'constant' }"
                  @click="wiPrimaryFilter = 'constant'"
                >
                  🔵 常驻蓝灯 ({{ primaryCounts.constant }})
                </button>
                <button
                  type="button"
                  class="st-cw-filter-pill"
                  :class="{ 'st-cw-filter-pill--active': wiPrimaryFilter === 'disabled' }"
                  @click="wiPrimaryFilter = 'disabled'"
                >
                  ⏸️ 已禁用 ({{ primaryCounts.disabled }})
                </button>
              </div>
            </div>

            <div v-if="filteredPrimaryItems.length === 0" class="st-cw-wi-empty">
              当前筛选条件下无匹配的主世界书条目。
            </div>

            <div v-else class="st-cw-wi-list">
              <div
                v-for="item in filteredPrimaryItems"
                :key="item.uid"
                class="st-cw-wi-item"
                :class="`st-cw-wi-item--${item.status}`"
              >
                <div class="st-cw-wi-item-top">
                  <div class="st-cw-wi-item-main">
                    <span class="st-cw-wi-slot">{{ item.slotBadge }}</span>
                    <span class="st-cw-wi-title">{{ item.comment }}</span>
                    <span class="st-cw-wi-uid">#{{ item.uid }}</span>
                    <span class="st-cw-wi-reason">{{ getPrimaryReasonLabel(item) }}</span>
                  </div>

                  <div class="st-cw-wi-item-actions">
                    <span class="st-cw-wi-chars">{{ item.charCount }} 字</span>
                    <button
                      type="button"
                      class="st-cw-btn st-cw-btn--sm"
                      :class="{ 'st-cw-btn--primary': inlineEditUid === item.uid }"
                      title="在当前页面直接修改该条目并重新模拟"
                      @click="openInlineEditWorldbookEntry(item.uid)"
                    >
                      {{ inlineEditUid === item.uid ? '收起修改' : '⚡ 就地修改' }}
                    </button>
                    <button
                      type="button"
                      class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                      title="跳转到资产面板编辑该主世界书条目"
                      @click="emit('open-worldbook-entry', item.uid)"
                    >
                      ✏️ 编辑
                    </button>
                  </div>
                </div>

                <!-- Phase 6D §4.4: In-Place Worldbook Entry Editor -> Save & Rerun -->
                <WorldbookEntryEditor
                  v-if="inlineEditUid === item.uid"
                  :form="inlineEditForm"
                  :title="`就地修改条目 #${item.uid}`"
                  :saving="store.isWritingAsset.value"
                  save-label="保存并重跑"
                  :compact="true"
                  @save="saveAndRerunInlineWorldbookEntry"
                  @cancel="cancelInlineEditWorldbookEntry"
                />

                <div v-if="item.skipReason" class="st-cw-card-desc">{{ item.skipReason }}</div>
                <div v-if="item.groupOdds?.length" class="st-cw-card-desc">
                  组内候选权重 · {{ item.groupOdds.join(' / ') }}
                </div>
                <div v-for="warning in item.warnings" :key="warning" class="st-cw-banner st-cw-banner--warn">
                  {{ warning }}
                </div>
                <!-- Muted diagnostic meta line for inactive green-light entries -->
                <div v-if="item.status === 'inactive_green'" class="st-cw-wi-miss-meta">
                  <span>关键词：{{ item.keys.length > 0 ? item.keys.join(', ') : '（未配置关键词）' }}</span>
                  <span>· 扫描深度：{{ item.scanDepth ?? '默认' }}</span>
                </div>

                <!-- Single-line collapsed content toggle -->
                <div v-if="item.content.trim()" class="st-cw-wi-content-toggle">
                  <button
                    type="button"
                    class="st-cw-wi-snippet-btn"
                    @click="togglePrimaryExpand(item.uid)"
                  >
                    <span class="st-cw-wi-snippet-caret">
                      {{ expandedPrimaryUids.has(item.uid) ? '▾' : '▸' }}
                    </span>
                    <span v-if="!expandedPrimaryUids.has(item.uid)" class="st-cw-wi-snippet-line">
                      {{ item.content.replace(/\s+/g, ' ').slice(0, 110) }}
                    </span>
                    <span v-else class="st-cw-wi-snippet-label">收起正文</span>
                  </button>
                  <pre v-if="expandedPrimaryUids.has(item.uid)" class="st-cw-wi-content-body">{{
                    item.content
                  }}</pre>
                </div>
              </div>
            </div>
          </div>

          <!-- Layer 3: Bottom Default-Collapsed Section (Read-Only Global & Chat Worldbook Mounts) -->
          <div ref="externalDrawerRef" class="st-cw-wi-external-drawer">
            <button
              type="button"
              class="st-cw-wi-drawer-toggle"
              :aria-expanded="externalDrawerOpen"
              @click="externalDrawerOpen = !externalDrawerOpen"
            >
              <span>
                {{ externalDrawerOpen ? '▾' : '▸' }}
                全局 / 聊天世界书挂载清单
                <small>
                  (全局 {{ wiReport.mountedGlobalWorldbooks.length }} 本{{
                    wiReport.chatBoundWorldbook ? ' · 聊天书 1 本' : ''
                  }})
                </small>
              </span>
              <span v-if="wiReport.mountedGlobalWorldbooks.length > 0" class="st-cw-wi-drawer-mounts">
                已勾选：{{ wiReport.mountedGlobalWorldbooks.join('、') }}
              </span>
            </button>

            <div v-if="externalDrawerOpen" class="st-cw-wi-external-body">
              <div
                v-if="wiReport.mountedGlobalWorldbooks.length === 0 && !wiReport.chatBoundWorldbook"
                class="st-cw-wi-empty"
              >
                当前酒馆未挂载任何全局世界书或聊天绑定世界书。
              </div>

              <div v-else class="st-cw-wi-ext-entries">
                <div
                  v-for="worldName in wiReport.mountedGlobalWorldbooks"
                  :key="`global-${worldName}`"
                  class="st-cw-wi-ext-row"
                >
                  <span class="st-cw-wi-slot">全局书</span>
                  <span class="st-cw-wi-title">📚 {{ worldName }}</span>
                </div>
                <div v-if="wiReport.chatBoundWorldbook" class="st-cw-wi-ext-row">
                  <span class="st-cw-wi-slot">聊天书</span>
                  <span class="st-cw-wi-title">💬 {{ wiReport.chatBoundWorldbook }}</span>
                </div>
              </div>

              <div class="st-cw-wi-empty st-cw-text-left st-cw-mt-xs">
                工作台采用纯只读主书本地模拟，不调用宿主扫描接口，避免写回污染作者注记与定时世界书状态。
              </div>
            </div>
          </div>
        </template>
      </div>

      <!-- 3. Real Chat Floor MVU Variable Diff & One-Click Diagnostic Forwarder -->
      <div class="st-cw-card st-cw-floor-panel">
        <div class="st-cw-toolbar-row st-cw-justify-between">
          <div class="st-cw-toolbar-row">
            <strong>🧪 实机楼层 MVU 变量检视</strong>
            <span
              v-if="floorAnalysis.floor"
              class="st-cw-badge"
              title="当前回复分支 (swipe)"
            >
              #{{ floorAnalysis.floor.floorIndex }} · 回复分支
              {{ floorAnalysis.floor.swipeId + 1 }}/{{ floorAnalysis.floor.swipeCount }}
            </span>
          </div>

          <div class="st-cw-toolbar-row">
            <select
              v-if="selectableFloors.length > 0"
              v-model.number="selectedFloorIndex"
              class="st-cw-select st-cw-select--auto"
              aria-label="选择要检视的聊天楼层"
            >
              <option v-for="fl in selectableFloors" :key="fl.floorIndex" :value="fl.floorIndex">
                #{{ fl.floorIndex }} {{ fl.isUser ? '👤' : '🤖' }} {{ fl.name
                }}{{ fl.hasVariables ? ' [有变量]' : '' }}
              </option>
            </select>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="refreshFloorSnapshots(false)"
            >
              🔄 刷新楼层
            </button>
          </div>
        </div>

        <div v-if="!isBoundActiveInHost" class="st-cw-wi-empty">
          当前酒馆未打开绑定角色卡，进入 <code>{{ WORKBENCH_TEST_CHAT_NAME }}</code>
          试演（或在酒馆中打开该角色）后即可实时读取各楼层 MVU 变量增量变化。
        </div>

        <div v-else-if="!floorAnalysis.floor" class="st-cw-wi-empty">
          当前聊天暂无可检视楼层。
        </div>

        <template v-else>
          <!-- Anomalies & Static Schema Warnings -->
          <div
            v-if="floorAnalysis.anomalies.length > 0"
            class="st-cw-banner st-cw-banner--warn st-cw-banner--col"
          >
            <strong>⚠️ 检测到 {{ floorAnalysis.anomalies.length }} 项楼层变量/校验提示：</strong>
            <ul class="st-cw-floor-anomaly-list">
              <li v-for="(item, idx) in floorAnalysis.anomalies" :key="idx">{{ item }}</li>
            </ul>
          </div>

          <!-- Floor <UpdateVariable> Block -->
          <div class="st-cw-floor-section">
            <div class="st-cw-toolbar-row st-cw-justify-between">
              <span class="st-cw-floor-subhead">
                📝 本楼 <code>&lt;UpdateVariable&gt;</code> 语句
              </span>
              <button
                v-if="floorAnalysis.floor.updateVariableBlocks.length > 0"
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                @click="showUpdateBlockFull = !showUpdateBlockFull"
              >
                {{ showUpdateBlockFull ? '收起' : '展开全文' }}
              </button>
            </div>
            <div
              v-if="floorAnalysis.floor.updateVariableBlocks.length === 0"
              class="st-cw-wi-empty st-cw-text-left st-cw-pad-xs"
            >
              本楼原始消息中未发现 <code>&lt;UpdateVariable&gt;</code> 块。
            </div>
            <pre
              v-else
              class="st-cw-floor-code"
              :class="{ 'st-cw-floor-code--compact': !showUpdateBlockFull }"
            >{{ floorAnalysis.floor.updateVariableBlocks.join('\n\n') }}</pre>
          </div>

          <!-- Floor stat_data Incremental Diff -->
          <div class="st-cw-floor-section">
            <div class="st-cw-toolbar-row st-cw-justify-between">
              <span class="st-cw-floor-subhead">
                📊 变量增量变化
                <small v-if="floorAnalysis.previousVarFloorIndex !== null">
                  （对比 #{{ floorAnalysis.previousVarFloorIndex }} → #{{
                    floorAnalysis.floor.floorIndex
                  }}）
                </small>
              </span>
              <button
                v-if="floorAnalysis.floor.statData"
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                @click="showRawFloorStatJson = !showRawFloorStatJson"
              >
                {{ showRawFloorStatJson ? '隐藏快照 JSON' : '查看本楼变量快照' }}
              </button>
            </div>

            <div
              v-if="!floorAnalysis.floor.statData"
              class="st-cw-wi-empty st-cw-text-left st-cw-pad-xs"
            >
              本楼当前回复分支暂无变量状态数据。
            </div>
            <div
              v-else-if="floorAnalysis.varDiffs.length === 0"
              class="st-cw-wi-empty st-cw-text-left st-cw-pad-xs"
            >
              相对上一有效楼层，变量数值未发生变化。
            </div>
            <div v-else class="st-cw-diff-kv-list">
              <div
                v-for="diff in floorAnalysis.varDiffs"
                :key="diff.path"
                class="st-cw-diff-kv-row"
                :class="`st-cw-diff-kv-row--${diff.kind}`"
              >
                <span class="st-cw-diff-kv-tag">
                  {{ diff.kind === 'added' ? '+' : diff.kind === 'removed' ? '-' : 'Δ' }}
                </span>
                <span class="st-cw-diff-kv-text">{{ diff.summaryLine }}</span>
              </div>
            </div>

            <pre v-if="showRawFloorStatJson && floorAnalysis.floor.statData" class="st-cw-floor-code">{{
              JSON.stringify(floorAnalysis.floor.statData, null, 2)
            }}</pre>
          </div>
        </template>

        <!-- One-Click Forward Live Site Diagnostics to Authoring Chat -->
        <div class="st-cw-floor-forward">
          <input
            v-model="diagnosticNote"
            type="text"
            class="st-cw-input"
            placeholder="补充实机异常现象（选填，如：第 3 楼状态栏数值未刷新）"
            aria-label="补充实机诊断说明"
          />
          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
              @click="handleForwardDiagnostics(false)"
            >
              📋 抓取本楼实机表现填入对话
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :disabled="store.isGenerating.value"
              @click="handleForwardDiagnostics(true)"
            >
              🚀 直接发给 AI 诊断
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
