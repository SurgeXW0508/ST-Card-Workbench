<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, ref, watch } from 'vue';
import type { AssetSubTab, StagingDiffItem } from '@/types';
import {
  getCardScopedRegexes,
  getCardTextField,
  getSortedWorldbookEntries,
} from '@/domain/cardCatalogBuilder';
import { normalizeCardScriptsReadOnly } from '@/domain/cardScriptsNormalizer';
import {
  buildIncrementalCardScriptUpdateOp,
  buildIncrementalRegexUpdateOp,
  buildIncrementalWorldbookUpdateOp,
  createCardScriptFormState,
} from '@/domain/diffEngine';
import type { WorkbenchStore } from '@/state/workbenchStore';
import EmptyState from './shared/EmptyState.vue';
import NoticeStack, { type NoticeStackItem } from './shared/NoticeStack.vue';
import TwoStepConfirm from './shared/TwoStepConfirm.vue';
import WriteOutcomeBar from './shared/WriteOutcomeBar.vue';
import CardFieldsSection from './assets/CardFieldsSection.vue';
import CardScriptsSection from './assets/CardScriptsSection.vue';
import InspectionSection from './assets/InspectionSection.vue';
import RegexSection from './assets/RegexSection.vue';
import SnapshotsSection from './assets/SnapshotsSection.vue';
import WorldbookSection from './assets/WorldbookSection.vue';

// Lazy-loaded heavy Phase 3 MVU (Zod) Studio chunk (deterministic MvuStudioPane.chunk.js)
const MvuStudioPane = defineAsyncComponent(() => import('./MvuStudioPane.vue'));

interface GuardUnsavedOptions {
  checkDirty?: () => boolean;
  onDiscard?: () => void;
  message?: string;
}

const props = defineProps<{
  store: WorkbenchStore;
  isDualPane?: boolean;
  guardUnsaved?: (action: () => void | Promise<void>, options?: GuardUnsavedOptions) => void;
}>();

const emit = defineEmits<{
  (e: 'open-card-picker'): void;
  (e: 'open-standalone-wb-picker'): void;
  (e: 'open-diff'): void;
  (e: 'open-preview'): void;
  (e: 'open-audition'): void;
  (e: 'insert-to-chat', text: string): void;
  (e: 'send-to-chat', text: string): void;
}>();

const isStandaloneMode = computed(
  () => props.store.threadProfileState.value.bindingKind === 'standalone_worldbook',
);

function runGuarded(action: () => void | Promise<void>, options?: GuardUnsavedOptions): void {
  if (props.guardUnsaved) {
    props.guardUnsaved(action, options);
  } else {
    void action();
  }
}

const draft = props.store.assetEditorDraft;
const feedback = ref<{ type: 'info' | 'warn' | 'danger'; text: string } | null>(null);
const worldbookSectionRef = ref<InstanceType<typeof WorldbookSection> | null>(null);
const snapshotsSectionRef = ref<InstanceType<typeof SnapshotsSection> | null>(null);

// Store-hosted editor state (survives tab switches, Full <-> Docked toggles, and breakpoint crossings)
const activeSubTab = computed<AssetSubTab>({
  get: () => draft.activeSubTab,
  set: (val) => {
    draft.activeSubTab = val;
  },
});

const hasOpenedMvuPane = ref(false);
watch(
  activeSubTab,
  (tab) => {
    if (tab === 'mvu') {
      hasOpenedMvuPane.value = true;
    }
  },
  { immediate: true },
);

// Track pending manual ops & owning sub-editor for conflict force-overwrite or skip-snapshot retries
const pendingManualOps = ref<StagingDiffItem[] | null>(null);
const pendingManualScope = ref<'card' | 'worldbook' | 'regex' | 'scripts' | null>(null);

const isCardDirty = computed(() => {
  if (!props.store.boundAsset.value) return false;
  const cur = draft.cardDraft;
  const base = draft.cardBaseline;
  if (
    cur.description !== base.description ||
    cur.first_mes !== base.first_mes ||
    cur.creator !== base.creator ||
    cur.character_version !== base.character_version ||
    cur.creator_notes !== base.creator_notes
  ) {
    return true;
  }
  if (cur.alternate_greetings.length !== base.alternate_greetings.length) {
    return true;
  }
  for (let i = 0; i < cur.alternate_greetings.length; i++) {
    if (cur.alternate_greetings[i] !== base.alternate_greetings[i]) {
      return true;
    }
  }
  return false;
});

const isWbDirty = computed(() => {
  const hasActiveWb = isStandaloneMode.value
    ? props.store.standaloneWorldbookAsset.value?.status === 'loaded'
    : Boolean(props.store.boundAsset.value);
  if (!hasActiveWb || draft.editingWbUid === null) return false;
  if (draft.editingWbUid === 'new') return true;
  if (!draft.wbBaselineEntry) return false;
  return (
    buildIncrementalWorldbookUpdateOp(
      draft.wbBaselineEntry,
      draft.wbInitialForm,
      draft.wbDraftForm,
      draft.wbOwnerName,
    ) !== null
  );
});

const isRxDirty = computed(() => {
  if (!props.store.boundAsset.value || draft.editingRegexId === null) return false;
  if (draft.editingRegexId === 'new') return true;
  if (!draft.rxBaselineEntry) return false;
  return (
    buildIncrementalRegexUpdateOp(
      draft.rxBaselineEntry,
      draft.rxInitialForm,
      draft.rxDraftForm,
    ) !== null
  );
});

const isScriptDirty = computed(() => {
  if (!props.store.boundAsset.value || draft.editingScriptId === null) return false;
  if (draft.editingScriptId === 'new') return true;
  if (!draft.scriptBaselineEntry) return false;
  return (
    buildIncrementalCardScriptUpdateOp(
      draft.scriptBaselineEntry,
      draft.scriptInitialForm,
      draft.scriptDraftForm,
    ) !== null
  );
});

const isMvuDirty = computed(() =>
  Boolean(
    props.store.boundAsset.value &&
      draft.mvuSchemaDraft.ownerScriptId &&
      draft.mvuSchemaDraft.draftCode !== draft.mvuSchemaDraft.initialCode,
  ),
);

// Sync baseline only if boundAsset identity/fingerprint changed; NEVER wipe drafts on remount!
watch(
  () => [
    props.store.activeThread.value.id,
    props.store.boundAsset.value?.avatar,
    props.store.boundAsset.value?.cardFingerprint,
    props.store.boundAsset.value?.worldbookFingerprint,
  ],
  () => {
    props.store.syncAssetEditorDraftWithBoundAsset(false);
  },
  { immediate: true },
);

watch(
  () =>
    isCardDirty.value ||
    isWbDirty.value ||
    isRxDirty.value ||
    isScriptDirty.value ||
    isMvuDirty.value,
  (dirty) => {
    props.store.setHasUnsavedAssetDrafts(dirty);
  },
  { immediate: true },
);

watch(
  () => [
    isStandaloneMode.value,
    props.store.activeThread.value.id,
    props.store.standaloneWorldbookAsset.value?.worldbookName,
    props.store.standaloneWorldbookAsset.value?.worldbookFingerprint,
  ],
  ([standalone]) => {
    if (standalone) {
      if (
        draft.activeSubTab !== 'worldbook' &&
        draft.activeSubTab !== 'audit' &&
        draft.activeSubTab !== 'snapshots'
      ) {
        draft.activeSubTab = 'worldbook';
      }
      props.store.syncAssetEditorDraftWithStandaloneWorldbook(false);
    }
  },
  { immediate: true },
);

// Consume quick-fill requests from Chat bubbles or Scratchpad notes
watch(
  () => props.store.pendingQuickFill.value?.nonce,
  async () => {
    const req = props.store.consumeQuickFill();
    if (!req) return;

    if (req.target === 'worldbook_new') {
      const hasWbTarget = isStandaloneMode.value
        ? props.store.standaloneWorldbookAsset.value?.status === 'loaded'
        : Boolean(props.store.boundAsset.value);
      if (!hasWbTarget) return;
      draft.activeSubTab = 'worldbook';
      await nextTick();
      worldbookSectionRef.value?.requestCreateWorldbookEntry(
        req.title || req.worldbookFields?.comment || '新世界书条目',
        req.content,
        req.worldbookFields,
      );
      feedback.value = {
        type: 'info',
        text: '已预填新世界书条目表单（含触发策略、关键词、位置、排序与时序字段），核对后点击保存。',
      };
      return;
    }

    if (!props.store.boundAsset.value) return;

    if (req.target === 'description') {
      draft.activeSubTab = 'card';
      draft.cardDraft.description = draft.cardDraft.description.trim()
        ? `${draft.cardDraft.description.replace(/\s+$/, '')}\n\n${req.content}`
        : req.content;
      feedback.value = {
        type: 'info',
        text: '已填入角色描述草稿，检查后点击「保存角色卡修改」落盘。',
      };
    } else if (req.target === 'greeting_new') {
      draft.activeSubTab = 'card';
      draft.cardDraft.alternate_greetings.push(req.content);
      feedback.value = {
        type: 'info',
        text: '已追加为新额外开场白草稿，检查后点击「保存角色卡修改」落盘。',
      };
    }
  },
  { immediate: true },
);

onMounted(() => {
  void props.store.refreshHostWorldbookNames();
  if (props.store.activeThread.value.boundCard?.missing) {
    draft.activeSubTab = 'snapshots';
  }
});

const cardDisplayName = computed(() =>
  props.store.boundAsset.value
    ? getCardTextField(props.store.boundAsset.value.card, 'name') ||
      props.store.boundAsset.value.avatar
    : props.store.activeThread.value.boundCard?.displayName ?? '',
);

const worldbookCount = computed(() => {
  if (isStandaloneMode.value) {
    const wb =
      props.store.standaloneWorldbookAsset.value?.status === 'loaded'
        ? props.store.standaloneWorldbookAsset.value.worldbook
        : null;
    return wb?.entries ? Object.keys(wb.entries).length : 0;
  }
  return props.store.boundAsset.value ? getSortedWorldbookEntries(props.store.boundAsset.value).length : 0;
});
const cardRegexCount = computed(() =>
  props.store.boundAsset.value ? getCardScopedRegexes(props.store.boundAsset.value.card).length : 0,
);
const cardScriptsCount = computed(() =>
  props.store.boundAsset.value
    ? normalizeCardScriptsReadOnly(props.store.boundAsset.value.card).scripts.length
    : 0,
);
const snapshotCount = computed(() =>
  isStandaloneMode.value
    ? (props.store.standaloneWorldbookSnapshotsIndex.value?.snapshots.length ?? 0)
    : (props.store.cardSnapshotsIndex.value?.snapshots.length ?? 0),
);

function resetScopeAfterManualRetry(
  scope: 'card' | 'worldbook' | 'regex' | 'scripts' | null,
): void {
  if (scope === 'card') {
    props.store.resetCardSubEditorDraft();
  } else if (scope === 'worldbook') {
    props.store.resetWorldbookSubEditorDraft();
  } else if (scope === 'regex') {
    draft.editingRegexId = null;
    draft.rxBaselineEntry = null;
  } else if (scope === 'scripts') {
    draft.editingScriptId = null;
    draft.scriptBaselineEntry = null;
    draft.scriptInitialForm = createCardScriptFormState();
    draft.scriptDraftForm = createCardScriptFormState();
  }
}

async function runManualOps(
  ops: StagingDiffItem[],
  label: string,
  scope: 'card' | 'worldbook' | 'regex' | 'scripts',
  options?: { forceOverwriteConflictIds?: string[]; skipSnapshotOnFailure?: boolean },
): Promise<boolean> {
  feedback.value = null;
  pendingManualOps.value = ops;
  pendingManualScope.value = scope;
  if (isStandaloneMode.value) {
    const outcome = await props.store.applyManualStandaloneWorldbookOps(ops, {
      ...options,
      snapshotLabel: label,
    });
    if (outcome.status === 'ok') {
      pendingManualOps.value = null;
      pendingManualScope.value = null;
      feedback.value = { type: 'info', text: '独立世界书已安全保存（已留存写前快照）。' };
      return true;
    }
    if (outcome.status === 'error' || outcome.status === 'worldbook_missing') {
      feedback.value = { type: 'danger', text: outcome.error };
    }
    return false;
  }

  const outcome = await props.store.applyManualAssetOps(ops, {
    ...options,
    snapshotLabel: label,
  });

  if (outcome.status === 'ok') {
    pendingManualOps.value = null;
    pendingManualScope.value = null;
    return true;
  }
  return false;
}

async function handleForceOverwriteManualConflicts(): Promise<void> {
  if (isStandaloneMode.value) {
    const outcome = props.store.lastStandaloneWriteOutcome.value;
    if (!outcome || outcome.status !== 'conflict' || !pendingManualOps.value) return;
    const ids = outcome.conflicts
      .filter((c) => !c.nonOverridable && !c.pendingBinding)
      .map((c) => c.diffId);
    if (ids.length === 0) return;
    const ok = await runManualOps(pendingManualOps.value, '强制覆盖冲突保存前', 'worldbook', {
      forceOverwriteConflictIds: ids,
    });
    if (ok) {
      resetScopeAfterManualRetry('worldbook');
    }
    return;
  }

  const outcome = props.store.lastWriteOutcome.value;
  if (!outcome || outcome.status !== 'conflict' || !pendingManualOps.value) return;
  const scope = pendingManualScope.value ?? 'card';
  const ids = outcome.conflicts
    .filter((c) => !c.nonOverridable && !c.pendingBinding)
    .map((c) => c.diffId);
  if (ids.length === 0) return;
  const ok = await runManualOps(pendingManualOps.value, '强制覆盖冲突保存前', scope, {
    forceOverwriteConflictIds: ids,
  });
  if (ok) {
    resetScopeAfterManualRetry(scope);
  }
}

async function handleSkipSnapshotManualSave(): Promise<void> {
  if (!pendingManualOps.value) return;
  const scope = pendingManualScope.value ?? 'card';
  const ok = await runManualOps(pendingManualOps.value, '跳过快照继续保存', scope, {
    skipSnapshotOnFailure: true,
  });
  if (ok) {
    resetScopeAfterManualRetry(scope);
  }
}

function handleRefreshLatest(): void {
  runGuarded(async () => {
    await props.store.refreshLatestState();
  });
}

function handleBindHostActiveCard(): void {
  runGuarded(async () => {
    await props.store.bindActiveThreadToHostActiveCard();
  });
}

function handleRollbackFromFailure(snapshotId: string): void {
  runGuarded(async () => {
    const res = await props.store.rollbackToSnapshot(snapshotId);
    if (res.status === 'ok') {
      feedback.value = { type: 'info', text: '已回滚至写前快照。' };
    }
  });
}

function openCopyFormInSnapshots(): void {
  activeSubTab.value = 'snapshots';
  void nextTick(() => {
    snapshotsSectionRef.value?.openCopyForm(null);
  });
}

// Unified NoticeStack replacing up to 9 stacked banners (§4.4)
const assetNotices = computed<NoticeStackItem[]>(() => {
  const list: NoticeStackItem[] = [];
  const bound = props.store.activeThread.value.boundCard;

  if (isStandaloneMode.value) {
    if (props.store.standaloneWorldbookError.value) {
      list.push({
        id: 'standalone-wb-error',
        level: 'danger',
        priority: 1,
        message: props.store.standaloneWorldbookError.value,
      });
    }
    if (props.store.standaloneWorldbookLoading.value) {
      list.push({
        id: 'standalone-wb-loading',
        level: 'info',
        priority: 3,
        message: '正在从服务端读取独立世界书…',
      });
    }
    if (feedback.value) {
      list.push({
        id: 'asset-feedback',
        level: feedback.value.type,
        priority: 4,
        message: feedback.value.text,
        dismissible: true,
        onDismiss: () => {
          feedback.value = null;
        },
      });
    }
    return list;
  }

  if (bound?.missing) {
    list.push({
      id: 'missing-card',
      level: 'danger',
      priority: 0,
      message: `目标角色卡不存在：「${bound.avatar}」已在服务端被删除或改名，会话、待审提案与历史快照均完整保留。`,
      actions: [
        {
          label: '从历史快照另存恢复为新卡',
          variant: 'primary',
          onClick: () => {
            activeSubTab.value = 'snapshots';
          },
        },
        {
          label: '选择角色卡',
          onClick: () => emit('open-card-picker'),
        },
      ],
    });
  }

  if (props.store.assetError.value) {
    list.push({
      id: 'asset-error',
      level: 'danger',
      priority: 1,
      message: props.store.assetError.value,
    });
  }

  if (props.store.pendingRegexAuthAvatar.value) {
    const avatar = props.store.pendingRegexAuthAvatar.value;
    list.push({
      id: 'regex-auth',
      level: 'warn',
      priority: 2,
      message: `角色卡「${avatar}」包含卡级局部正则，需授权后酒馆才会运行。`,
      actions: [
        {
          label: '一键授权局部正则',
          variant: 'primary',
          onClick: () => {
            void props.store.authorizeCardRegex(avatar);
          },
        },
      ],
      dismissible: true,
      onDismiss: () => props.store.dismissPendingRegexAuth(),
    });
  }

  if (props.store.assetLoading.value) {
    list.push({
      id: 'asset-loading',
      level: 'info',
      priority: 3,
      message: '正在从服务端读取角色卡与主世界书…',
    });
  }

  if (feedback.value) {
    list.push({
      id: 'asset-feedback',
      level: feedback.value.type,
      priority: 4,
      message: feedback.value.text,
      dismissible: true,
      onDismiss: () => {
        feedback.value = null;
      },
    });
  }

  return list;
});

function selectSubTab(tab: AssetSubTab): void {
  activeSubTab.value = tab;
}

function openWorldbookEntry(uid: number): void {
  activeSubTab.value = 'worldbook';
  void nextTick(() => {
    worldbookSectionRef.value?.openEntryByUid(uid);
  });
}

defineExpose({
  selectSubTab,
  openWorldbookEntry,
});
</script>

<template>
  <section class="st-cw-panel">
    <!-- Phase 7B: Standalone Worldbook Unbound EmptyState -->
    <EmptyState
      v-if="isStandaloneMode && !store.activeThread.value.boundWorldbookName"
      title="尚未绑定独立世界书"
      description="当前会话处于「独立世界书」模式，无需绑定角色卡。请先选择一本已有酒馆世界书或新建一本独立世界书；也可以直接在对话区粘贴素材或「摘取酒馆素材」生成条目，待转提案时再选书。"
      :is-dual-pane="isDualPane"
    >
      <template #actions>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--primary"
          @click="emit('open-standalone-wb-picker')"
        >
          📚 选择或新建独立世界书
        </button>
      </template>
    </EmptyState>

    <!-- Phase 7B: Standalone Worldbook Bound Workspace (Worldbook + Worldbook Audit + Snapshots) -->
    <template v-else-if="isStandaloneMode">
      <nav class="st-cw-subtabs" aria-label="独立世界书资产子面板">
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'worldbook' }"
          @click="activeSubTab = 'worldbook'"
        >
          📚 世界书 ({{ worldbookCount }})
        </button>
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'audit' }"
          :disabled="store.standaloneWorldbookAsset.value?.status !== 'loaded'"
          @click="activeSubTab = 'audit'"
        >
          🩺 检查
        </button>
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'snapshots' }"
          @click="activeSubTab = 'snapshots'"
        >
          🕒 快照 ({{ snapshotCount }})
        </button>
      </nav>

      <div class="st-cw-panel-scroll">
        <div v-if="assetNotices.length > 0" class="st-cw-asset-notices">
          <NoticeStack :items="assetNotices" :max-visible="2" />
        </div>

        <div
          v-if="pendingManualOps && store.lastStandaloneWriteOutcome.value?.status === 'conflict'"
          class="st-cw-banner st-cw-banner--warn st-cw-banner--col st-cw-mb-sm"
        >
          <div>
            <strong>检测到独立世界书保存冲突或写入待核对，已暂停写入：</strong>
            <ul class="st-cw-conflict-list">
              <li v-for="c in store.lastStandaloneWriteOutcome.value.conflicts" :key="c.diffId">
                {{ c.summary }}：{{ c.reason }}
              </li>
            </ul>
          </div>
          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :disabled="store.isWritingAsset.value || store.isGenerating.value"
              @click="handleRefreshLatest"
            >
              重新加载最新世界书
            </button>
            <TwoStepConfirm
              v-if="
                store.lastStandaloneWriteOutcome.value.conflicts.length > 0 &&
                store.lastStandaloneWriteOutcome.value.conflicts.every((c) => !c.nonOverridable && !c.pendingBinding)
              "
              label="强制覆盖冲突项"
              confirm-label="确认强制覆盖"
              :disabled="store.isWritingAsset.value || store.isGenerating.value"
              @confirm="handleForceOverwriteManualConflicts"
            />
          </div>
        </div>

        <div
          v-else-if="pendingManualOps && store.lastStandaloneWriteOutcome.value?.status === 'snapshot_failed'"
          class="st-cw-banner st-cw-banner--danger st-cw-banner--col st-cw-mb-sm"
        >
          <span>写前快照保存失败：{{ store.lastStandaloneWriteOutcome.value.error }}</span>
          <div class="st-cw-toolbar-row">
            <TwoStepConfirm
              label="不留快照继续写入"
              confirm-label="确认跳过快照"
              :disabled="store.isWritingAsset.value || store.isGenerating.value"
              @confirm="handleSkipSnapshotManualSave"
            />
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="store.clearLastStandaloneWriteOutcome()"
            >
              取消
            </button>
          </div>
        </div>

        <WorldbookSection
          v-if="activeSubTab === 'worldbook'"
          ref="worldbookSectionRef"
          :store="store"
          :card-display-name="store.activeThread.value.boundWorldbookName || ''"
          :run-guarded="runGuarded"
          :run-manual-ops="runManualOps"
          @open-diff="emit('open-diff')"
          @open-standalone-wb-picker="emit('open-standalone-wb-picker')"
          @feedback="(f) => (feedback = f)"
        />

        <InspectionSection
          v-else-if="activeSubTab === 'audit'"
          :store="store"
          @open-worldbook-entry="openWorldbookEntry"
          @insert-to-chat="(t) => emit('insert-to-chat', t)"
          @send-to-chat="(t) => emit('send-to-chat', t)"
        />

        <SnapshotsSection
          v-else
          ref="snapshotsSectionRef"
          :store="store"
          :card-display-name="store.activeThread.value.boundWorldbookName || ''"
          :run-guarded="runGuarded"
          @feedback="(f) => (feedback = f)"
        />
      </div>
    </template>

    <!-- Character Card Unbound State -->
    <EmptyState
      v-else-if="!store.activeThread.value.boundCard"
      title="当前写卡对话处于自由脑暴态"
      description="尚未绑定目标角色卡。可先在{chat}自由构思，或随时选卡/新建卡；工作台对话独立存储，不会干扰酒馆正常的 RP 聊天存档。"
      :is-dual-pane="isDualPane"
    >
      <template #actions>
        <button type="button" class="st-cw-btn st-cw-btn--primary" @click="emit('open-card-picker')">
          选择角色卡
        </button>
        <button
          v-if="store.activeHostCharacter.value"
          type="button"
          class="st-cw-btn"
          title="将当前写卡对话绑定到酒馆正在打开的这张角色卡（不影响酒馆聊天存档）"
          @click="handleBindHostActiveCard"
        >
          绑定到当前写卡对话：{{ store.activeHostCharacter.value.name }}
        </button>
      </template>
    </EmptyState>

    <template v-else>
      <!-- Asset Sub-Tabs -->
      <nav class="st-cw-subtabs" aria-label="资产子面板">
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'card' }"
          @click="activeSubTab = 'card'"
        >
          角色卡
        </button>
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'worldbook' }"
          @click="activeSubTab = 'worldbook'"
        >
          主世界书 ({{ worldbookCount }})
        </button>
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'regex' }"
          @click="activeSubTab = 'regex'"
        >
          局部正则 ({{ cardRegexCount }})
        </button>
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'scripts' }"
          @click="activeSubTab = 'scripts'"
        >
          卡内脚本 ({{ cardScriptsCount }})
        </button>
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'mvu' }"
          @click="activeSubTab = 'mvu'"
        >
          🧬 MVU
        </button>
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'audit' }"
          :disabled="!store.boundAsset.value"
          @click="activeSubTab = 'audit'"
        >
          检查
        </button>
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'snapshots' }"
          @click="activeSubTab = 'snapshots'"
        >
          快照 ({{ snapshotCount }})
        </button>
      </nav>

      <div class="st-cw-panel-scroll">
        <!-- Unified Asset Notice Stack -->
        <div v-if="assetNotices.length > 0" class="st-cw-asset-notices">
          <NoticeStack :items="assetNotices" :max-visible="2" />
        </div>

        <!-- Write Success Outcome Bar with Next Steps -->
        <WriteOutcomeBar
          v-if="store.lastWriteOutcome.value?.status === 'ok'"
          :outcome="store.lastWriteOutcome.value"
          @dismiss="store.clearLastWriteOutcome()"
          @open-preview="emit('open-preview')"
          @open-audition="emit('open-audition')"
          @open-snapshots="activeSubTab = 'snapshots'"
        />

        <!-- Manual Save Conflict / Snapshot Fail / Partial Failure Banners -->
        <div
          v-else-if="pendingManualOps && store.lastWriteOutcome.value?.status === 'conflict'"
          class="st-cw-banner st-cw-banner--warn st-cw-banner--col st-cw-mb-sm"
        >
          <div>
            <strong>检测到保存冲突或写入待核对，已暂停写入：</strong>
            <ul class="st-cw-conflict-list">
              <li v-for="c in store.lastWriteOutcome.value.conflicts" :key="c.diffId">
                {{ c.summary }}：{{ c.reason }}
              </li>
            </ul>
          </div>
          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :disabled="store.isWritingAsset.value || store.isGenerating.value"
              @click="handleRefreshLatest"
            >
              1. 重新加载最新资产
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :disabled="store.isWritingAsset.value || store.isGenerating.value"
              @click="openCopyFormInSnapshots"
            >
              2. 另存为新副本
            </button>
            <TwoStepConfirm
              v-if="
                store.lastWriteOutcome.value.conflicts.length > 0 &&
                store.lastWriteOutcome.value.conflicts.every((c) => !c.nonOverridable && !c.pendingBinding)
              "
              label="3. 强制覆盖冲突项"
              confirm-label="确认强制覆盖"
              :disabled="store.isWritingAsset.value || store.isGenerating.value"
              @confirm="handleForceOverwriteManualConflicts"
            />
          </div>
        </div>

        <div
          v-else-if="pendingManualOps && store.lastWriteOutcome.value?.status === 'snapshot_failed'"
          class="st-cw-banner st-cw-banner--danger st-cw-banner--col st-cw-mb-sm"
        >
          <span>写前快照保存失败：{{ store.lastWriteOutcome.value.error }}</span>
          <div class="st-cw-toolbar-row">
            <TwoStepConfirm
              label="不留快照继续写入"
              confirm-label="确认跳过快照"
              :disabled="store.isWritingAsset.value || store.isGenerating.value"
              @confirm="handleSkipSnapshotManualSave"
            />
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="store.clearLastWriteOutcome()"
            >
              取消
            </button>
          </div>
        </div>

        <div
          v-else-if="store.lastWriteOutcome.value?.status === 'partial_failure'"
          class="st-cw-banner st-cw-banner--danger st-cw-banner--col st-cw-mb-sm"
        >
          <span>{{ store.lastWriteOutcome.value.error }}</span>
          <div class="st-cw-toolbar-row">
            <button
              v-if="store.lastWriteOutcome.value.preWriteSnapshotId"
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
              :disabled="store.isWritingAsset.value || store.isGenerating.value"
              @click="handleRollbackFromFailure(store.lastWriteOutcome.value.preWriteSnapshotId!)"
            >
              一键回滚至写前快照
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="store.clearLastWriteOutcome()"
            >
              关闭提示
            </button>
          </div>
        </div>

        <div
          v-else-if="store.lastWriteOutcome.value?.status === 'error'"
          class="st-cw-banner st-cw-banner--danger st-cw-mb-sm"
        >
          <span>{{ store.lastWriteOutcome.value.error }}</span>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            @click="store.clearLastWriteOutcome()"
          >
            ✕
          </button>
        </div>

        <!-- Split Asset Sub-Sections (§3.6) -->
        <CardFieldsSection
          v-if="activeSubTab === 'card'"
          :store="store"
          :card-display-name="cardDisplayName"
          :is-card-dirty="isCardDirty"
          :is-rx-dirty="isRxDirty"
          :run-manual-ops="runManualOps"
          @open-diff="emit('open-diff')"
          @feedback="(f) => (feedback = f)"
        />

        <WorldbookSection
          v-else-if="activeSubTab === 'worldbook'"
          ref="worldbookSectionRef"
          :store="store"
          :card-display-name="cardDisplayName"
          :run-guarded="runGuarded"
          :run-manual-ops="runManualOps"
          @open-diff="emit('open-diff')"
          @feedback="(f) => (feedback = f)"
        />

        <RegexSection
          v-else-if="activeSubTab === 'regex'"
          :store="store"
          :run-manual-ops="runManualOps"
          @feedback="(f) => (feedback = f)"
        />

        <CardScriptsSection
          v-else-if="activeSubTab === 'scripts'"
          :store="store"
          :run-manual-ops="runManualOps"
          @open-mvu="activeSubTab = 'mvu'"
          @feedback="(f) => (feedback = f)"
        />

        <InspectionSection
          v-else-if="activeSubTab === 'audit'"
          :store="store"
          @open-worldbook-entry="openWorldbookEntry"
          @insert-to-chat="(t) => emit('insert-to-chat', t)"
          @send-to-chat="(t) => emit('send-to-chat', t)"
        />

        <SnapshotsSection
          v-else-if="activeSubTab === 'snapshots'"
          ref="snapshotsSectionRef"
          :store="store"
          :card-display-name="cardDisplayName"
          :run-guarded="runGuarded"
          @feedback="(f) => (feedback = f)"
        />

        <!-- Lazy-loaded MVU Studio Chunk -->
        <MvuStudioPane
          v-if="hasOpenedMvuPane && store.boundAsset.value"
          v-show="activeSubTab === 'mvu'"
          :store="store"
          @open-diff="emit('open-diff')"
          @open-preview="emit('open-preview')"
          @open-inspection="activeSubTab = 'audit'"
          @insert-to-chat="(t) => emit('insert-to-chat', t)"
          @send-to-chat="(t) => emit('send-to-chat', t)"
        />
      </div>
    </template>
  </section>
</template>
