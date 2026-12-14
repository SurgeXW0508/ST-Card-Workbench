<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue';
import type {
  AssetSubTab,
  NormalizedCardScript,
  RawWorldbookEntry,
  RegexScriptData,
  StagingDiffItem,
} from '@/types';
import {
  getCardScopedRegexes,
  getCardTextField,
  getSortedWorldbookEntries,
} from '@/domain/cardCatalogBuilder';
import {
  extractEditableTavernHelperState,
  getTopLevelScriptIds,
  normalizeCardScriptsReadOnly,
} from '@/domain/cardScriptsNormalizer';
import {
  buildIncrementalCardScriptUpdateOp,
  buildIncrementalRegexUpdateOp,
  buildIncrementalWorldbookUpdateOp,
  createCardScriptFormState,
  createRegexScriptFormState,
  createWorldbookEntryFormState,
  deepClone,
  parseWorldbookDelayValue,
} from '@/domain/diffEngine';
import { generateSafeId } from '@/domain/fingerprint';
import { parseCardInitVar } from '@/domain/initVarParser';
import { WORLDBOOK_EJS_SNIPPETS } from '@/domain/mvuPathAuditor';
import { collectSchemaPathIndex, parseMvuZodScript } from '@/domain/mvuZodParser';
import {
  parseHostRegexString,
  REGEX_PLACEMENT,
  splitWorldbookKeywords,
  WORLDBOOK_LOGIC_LABELS,
  WORLDBOOK_POSITION_LABELS,
  WORLDBOOK_ROLE_LABELS,
} from '@/domain/worldbookDefaults';
import type { WorkbenchStore } from '@/state/workbenchStore';

// Lazy-loaded heavy Phase 3 MVU (Zod) Studio chunk (deterministic MvuStudioPane.chunk.js)
import { appendOpeningOverride, openingSetupProposals } from '@/domain/greetingTemplates';
const WorldbookTopologyPane = defineAsyncComponent(() => import('./WorldbookTopologyPane.vue'));
const CardAuditPane = defineAsyncComponent(() => import('./CardAuditPane.vue'));
const topology = ref(false);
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
  (e: 'open-diff'): void;
  (e: 'open-preview'): void;
  (e: 'open-audition'): void;
  (e: 'insert-to-chat', text: string): void;
  (e: 'send-to-chat', text: string): void;
}>();

function runGuarded(action: () => void | Promise<void>, options?: GuardUnsavedOptions): void {
  if (props.guardUnsaved) {
    props.guardUnsaved(action, options);
  } else {
    void action();
  }
}

function runWorldbookGuarded(action: () => void | Promise<void>): void {
  runGuarded(action, {
    checkDirty: () => props.store.isWorldbookDraftDirty(),
    onDiscard: () => props.store.resetWorldbookSubEditorDraft(),
    message:
      '世界书条目编辑器存在未保存修改，继续操作将丢弃当前条目的未落盘草稿（不影响角色卡等其他子编辑器草稿）。是否确认继续？',
  });
}

const draft = props.store.assetEditorDraft;
const feedback = ref<{ type: 'info' | 'warn' | 'danger'; text: string } | null>(null);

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

const cardDraft = computed(() => draft.cardDraft);
const openingIndex = ref(-1);
const overridePath = ref('');
const overrideValue = ref('');
const openingNote = ref('');
watch(() => draft.ownerKey, () => {
  openingIndex.value = -1;
  overridePath.value = overrideValue.value = openingNote.value = '';
  topology.value = false;
});
function appendOverride() {
  const idx = openingIndex.value;
  const card = cardDraft.value;
  const prev = idx === -1 ? card.first_mes : card.alternate_greetings[idx];
  if (prev === undefined) { openingNote.value = '请重新选择开场。'; return; }
  try {
    const next = appendOpeningOverride(prev, overridePath.value.trim(), overrideValue.value);
    if (idx === -1) card.first_mes = next;
    else card.alternate_greetings[idx] = next;
    openingNote.value = '已追加到开场草稿，请核对后保存。';
  } catch (error) { openingNote.value = error instanceof Error ? error.message : String(error); }
}
function stageOpening() {
  const asset = props.store.boundAsset.value;
  if (!asset) return;
  if (isCardDirty.value || isRxDirty.value) {
    openingNote.value = '请先保存或取消当前角色卡/正则草稿后再生成开局提案。';
    return;
  }
  const items = openingSetupProposals(asset, props.store.stagingDiffItems.value);
  if (!items.length) { openingNote.value = '开场与配套正则已存在或已暂存。'; return; }
  if (props.store.stageDiffItems(items)) emit('open-diff');
}

function closeWorldbookEditor(): void {
  props.store.resetWorldbookSubEditorDraft();
}

const editingWbUid = computed<number | 'new' | null>({
  get: () => draft.editingWbUid,
  set: (val) => {
    if (val === null) {
      closeWorldbookEditor();
      return;
    }
    draft.editingWbUid = val;
  },
});
const wbDraft = computed(() => draft.wbDraftForm);
const editingRegexId = computed<string | 'new' | null>({
  get: () => draft.editingRegexId,
  set: (val) => {
    draft.editingRegexId = val;
    if (val === null) {
      draft.rxBaselineEntry = null;
    }
  },
});
const rxDraft = computed(() => draft.rxDraftForm);

function closeScriptEditor(): void {
  draft.editingScriptId = null;
  draft.scriptBaselineEntry = null;
  draft.scriptInitialForm = createCardScriptFormState();
  draft.scriptDraftForm = createCardScriptFormState();
}

const editingScriptId = computed<string | 'new' | null>({
  get: () => draft.editingScriptId,
  set: (val) => {
    if (val === null) {
      closeScriptEditor();
      return;
    }
    draft.editingScriptId = val;
  },
});
const scriptDraft = computed(() => draft.scriptDraftForm);

// --- Worldbook Local UI Filter / Picker & EJS Snippet Helper State ---
const wbSearch = ref('');
const selectedWorldbookToBind = ref('');
const newWorldbookName = ref('');
const showWorldbookSwitcher = ref(false);
const selectedEjsVarPath = ref('');

// --- Card Variables JSON Editor State ---
const showVariablesEditor = ref(false);
const variablesJsonDraft = ref('{}');
const variablesJsonError = ref<string | null>(null);

// --- Snapshots & Copy State ---
const manualSnapLabel = ref('');
const confirmRollbackId = ref<string | null>(null);
const copyTargetSnapshotId = ref<string | null>(null);
const showCopyForm = ref(false);
const copyNewName = ref('');
const copyWbName = ref('');
const copySwitchThread = ref(true);

// Track pending manual ops & owning sub-editor for conflict force-overwrite or skip-snapshot retries
const pendingManualOps = ref<StagingDiffItem[] | null>(null);
const pendingManualScope = ref<'card' | 'worldbook' | 'regex' | 'scripts' | null>(null);

function syncCardDraftFromAsset(): void {
  props.store.resetCardSubEditorDraft();
}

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
  if (!props.store.boundAsset.value || draft.editingWbUid === null) return false;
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

// Consume quick-fill requests from Chat bubbles or Scratchpad notes
watch(
  () => props.store.pendingQuickFill.value?.nonce,
  () => {
    const req = props.store.consumeQuickFill();
    if (!req || !props.store.boundAsset.value) return;

    if (req.target === 'description') {
      draft.activeSubTab = 'card';
      draft.cardDraft.description = draft.cardDraft.description.trim()
        ? `${draft.cardDraft.description.replace(/\s+$/, '')}\n\n${req.content}`
        : req.content;
      feedback.value = { type: 'info', text: '已填入角色描述草稿，检查后点击「保存角色卡修改」落盘。' };
    } else if (req.target === 'greeting_new') {
      draft.activeSubTab = 'card';
      draft.cardDraft.alternate_greetings.push(req.content);
      feedback.value = { type: 'info', text: '已追加为新额外开场白草稿，检查后点击「保存角色卡修改」落盘。' };
    } else if (req.target === 'worldbook_new') {
      draft.activeSubTab = 'worldbook';
      requestCreateWorldbookEntry(req.title || '新世界书条目', req.content);
      feedback.value = { type: 'info', text: '已预填新世界书条目表单，完善关键词与位置后点击保存。' };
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

// --- Computed Views ---

const cardDisplayName = computed(() =>
  props.store.boundAsset.value
    ? getCardTextField(props.store.boundAsset.value.card, 'name') ||
      props.store.boundAsset.value.avatar
    : props.store.activeThread.value.boundCard?.displayName ?? '',
);

const legacyFields = computed(() => {
  const card = props.store.boundAsset.value?.card;
  if (!card) return [];
  const list: Array<{ key: string; label: string; value: string }> = [];
  const defs = [
    ['personality', '性格 (personality)'],
    ['scenario', '场景 (scenario)'],
    ['mes_example', '对话示例 (mes_example)'],
    ['system_prompt', '系统提示词 (system_prompt)'],
    ['post_history_instructions', '历史后指令 (post_history_instructions)'],
  ] as const;
  for (const [key, label] of defs) {
    const val = getCardTextField(card, key);
    if (val.trim()) list.push({ key, label, value: val });
  }
  const dp = card.data?.extensions?.depth_prompt;
  if (dp?.prompt?.trim()) {
    list.push({
      key: 'depth_prompt',
      label: `深度提示词 (depth=${dp.depth ?? 4}, role=${dp.role ?? 'system'})`,
      value: dp.prompt,
    });
  }
  const tags = Array.isArray(card.data?.tags)
    ? card.data.tags
    : Array.isArray(card.tags)
      ? card.tags
      : [];
  if (tags.length > 0) {
    list.push({ key: 'tags', label: '标签 (tags)', value: tags.join(', ') });
  }
  return list;
});

const hasEmbeddedCharacterBook = computed(() => {
  const cb = props.store.boundAsset.value?.card.data?.character_book;
  return Boolean(cb && typeof cb === 'object' && Array.isArray((cb as { entries?: unknown }).entries) && ((cb as { entries: unknown[] }).entries.length > 0));
});

const worldbookEntries = computed(() =>
  props.store.boundAsset.value ? getSortedWorldbookEntries(props.store.boundAsset.value) : [],
);

const filteredWorldbookEntries = computed(() => {
  const q = wbSearch.value.trim().toLowerCase();
  if (!q) return worldbookEntries.value;
  return worldbookEntries.value.filter(
    (e) =>
      String(e.uid).includes(q) ||
      (e.comment ?? '').toLowerCase().includes(q) ||
      (e.content ?? '').toLowerCase().includes(q) ||
      (Array.isArray(e.key) && e.key.some((k) => k.toLowerCase().includes(q))),
  );
});

const cardRegexList = computed(() =>
  props.store.boundAsset.value ? getCardScopedRegexes(props.store.boundAsset.value.card) : [],
);

const rxFindValidationError = computed(() => {
  if (
    draft.editingRegexId !== 'new' &&
    draft.rxDraftForm.findRegex === draft.rxInitialForm.findRegex
  ) {
    return null;
  }
  if (!draft.rxDraftForm.findRegex.trim()) return '查找正则不能为空';
  return parseHostRegexString(draft.rxDraftForm.findRegex) ? null : '正则表达式语法无法被宿主引擎解析';
});

const normalizedScriptsInfo = computed(() =>
  props.store.boundAsset.value
    ? normalizeCardScriptsReadOnly(props.store.boundAsset.value.card)
    : { sourceFormat: 'none' as const, scripts: [], variables: null },
);

const snapshotList = computed(() => props.store.cardSnapshotsIndex.value?.snapshots ?? []);

// --- Card Save Actions ---

function buildCardManualOps(): StagingDiffItem[] {
  const ops: StagingDiffItem[] = [];
  const now = Date.now();
  const targetAvatar = props.store.boundAsset.value?.avatar;
  const cur = draft.cardDraft;
  const base = draft.cardBaseline;
  const pushOp = (op: StagingDiffItem['op'], summary: string) => {
    ops.push({
      id: generateSafeId('man'),
      op,
      ...(targetAvatar ? { targetAvatar } : {}),
      summary,
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    });
  };

  if (cur.description !== base.description) {
    pushOp(
      {
        kind: 'card_field_update',
        field: 'description',
        edit: { mode: 'full', value: cur.description },
        expectedBefore: base.description,
      },
      '更新角色描述 (description)',
    );
  }
  if (cur.first_mes !== base.first_mes) {
    pushOp(
      {
        kind: 'greeting_set_main',
        edit: { mode: 'full', value: cur.first_mes },
        expectedBefore: base.first_mes,
      },
      '更新主开场白 (first_mes)',
    );
  }
  if (cur.creator !== base.creator) {
    pushOp(
      {
        kind: 'card_field_update',
        field: 'creator',
        edit: { mode: 'full', value: cur.creator },
        expectedBefore: base.creator,
      },
      '更新创作者 (creator)',
    );
  }
  if (cur.character_version !== base.character_version) {
    pushOp(
      {
        kind: 'card_field_update',
        field: 'character_version',
        edit: { mode: 'full', value: cur.character_version },
        expectedBefore: base.character_version,
      },
      '更新版本号 (character_version)',
    );
  }
  if (cur.creator_notes !== base.creator_notes) {
    pushOp(
      {
        kind: 'card_field_update',
        field: 'creator_notes',
        edit: { mode: 'full', value: cur.creator_notes },
        expectedBefore: base.creator_notes,
      },
      '更新创作者注释 (creator_notes)',
    );
  }

  // Alternate greetings diff against baseline
  const oldLen = base.alternate_greetings.length;
  const newLen = cur.alternate_greetings.length;
  const common = Math.min(oldLen, newLen);

  for (let i = 0; i < common; i++) {
    if (cur.alternate_greetings[i] !== base.alternate_greetings[i]) {
      pushOp(
        {
          kind: 'greeting_update',
          index: i,
          edit: { mode: 'full', value: cur.alternate_greetings[i] },
          expectedBefore: base.alternate_greetings[i],
        },
        `更新额外开场白 #${i}`,
      );
    }
  }
  for (let i = oldLen - 1; i >= newLen; i--) {
    pushOp(
      {
        kind: 'greeting_delete',
        index: i,
        expectedBefore: base.alternate_greetings[i],
      },
      `删除额外开场白 #${i}`,
    );
  }
  for (let i = oldLen; i < newLen; i++) {
    pushOp(
      {
        kind: 'greeting_add',
        value: cur.alternate_greetings[i],
      },
      `新增额外开场白 #${i}`,
    );
  }

  return ops;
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
  const outcome = await props.store.applyManualAssetOps(ops, {
    ...options,
    snapshotLabel: label,
  });

  if (outcome.status === 'ok') {
    pendingManualOps.value = null;
    pendingManualScope.value = null;
    feedback.value = { type: 'info', text: '修改已无损保存至酒馆，并已留存写前快照。' };
    return true;
  }
  return false;
}

function resetScopeAfterManualRetry(scope: 'card' | 'worldbook' | 'regex' | 'scripts' | null): void {
  if (scope === 'card') {
    props.store.resetCardSubEditorDraft();
  } else if (scope === 'worldbook') {
    closeWorldbookEditor();
  } else if (scope === 'regex') {
    draft.editingRegexId = null;
    draft.rxBaselineEntry = null;
  } else if (scope === 'scripts') {
    closeScriptEditor();
  }
}

async function handleSaveCard(): Promise<void> {
  const ops = buildCardManualOps();
  if (ops.length === 0) {
    feedback.value = { type: 'info', text: '没有检测到未保存的改动。' };
    return;
  }
  const ok = await runManualOps(ops, '手动编辑角色卡前', 'card');
  if (ok) {
    props.store.resetCardSubEditorDraft();
  }
}

function addAlternateGreeting(): void {
  draft.cardDraft.alternate_greetings.push('');
}

function removeAlternateGreeting(idx: number): void {
  draft.cardDraft.alternate_greetings.splice(idx, 1);
}

// --- Worldbook Actions ---

function startCreateWorldbookEntry(initialComment = '', initialContent = ''): void {
  const fresh = createWorldbookEntryFormState(null, {
    comment: initialComment,
    content: initialContent,
  });
  draft.wbOwnerName = props.store.boundAsset.value?.primaryWorldbookName ?? '';
  draft.editingWbUid = 'new';
  draft.wbBaselineEntry = null;
  draft.wbInitialForm = deepClone(fresh);
  draft.wbDraftForm = fresh;
}

function startEditWorldbookEntry(entry: RawWorldbookEntry): void {
  const form = createWorldbookEntryFormState(entry);
  draft.wbOwnerName = props.store.boundAsset.value?.primaryWorldbookName ?? '';
  draft.editingWbUid = entry.uid;
  draft.wbBaselineEntry = deepClone(entry);
  draft.wbInitialForm = deepClone(form);
  draft.wbDraftForm = form;
}

function isSameOpenWorldbookEntry(uid: number): boolean {
  const currentWbName = props.store.boundAsset.value?.primaryWorldbookName ?? '';
  return draft.editingWbUid === uid && draft.wbOwnerName === currentWbName;
}

function requestCreateWorldbookEntry(initialComment = '', initialContent = ''): void {
  runWorldbookGuarded(() => {
    startCreateWorldbookEntry(initialComment, initialContent);
  });
}

function requestEditWorldbookEntry(entry: RawWorldbookEntry): void {
  if (isSameOpenWorldbookEntry(entry.uid)) {
    return;
  }
  runWorldbookGuarded(() => {
    startEditWorldbookEntry(entry);
  });
}

async function saveWorldbookEntry(): Promise<void> {
  const targetAvatar = props.store.boundAsset.value?.avatar;
  // Lock save target strictly to the originating worldbook captured when this form opened
  // so an external rebind/unbind never bypasses diffEngine's cross-worldbook conflict guard.
  const worldbookName = draft.wbOwnerName;
  const now = Date.now();

  if (draft.editingWbUid === 'new') {
    const cur = draft.wbDraftForm;
    const scanDepthVal =
      cur.scanDepthText.trim() === ''
        ? null
        : Math.max(0, Number.parseInt(cur.scanDepthText, 10) || 0);
    const delayVal = parseWorldbookDelayValue(cur.delayUntilRecursionText);

    const fields: Partial<RawWorldbookEntry> & { content: string } = {
      comment: cur.comment,
      content: cur.content,
      constant: cur.constant,
      disable: cur.disable,
      key: splitWorldbookKeywords(cur.keyText),
      keysecondary: splitWorldbookKeywords(cur.keysecondaryText),
      selective: cur.selective,
      selectiveLogic: cur.selectiveLogic,
      position: cur.position,
      depth: cur.depth,
      role: cur.role,
      order: cur.order,
      scanDepth: scanDepthVal,
      excludeRecursion: cur.excludeRecursion,
      preventRecursion: cur.preventRecursion,
      delayUntilRecursion: delayVal,
    };

    const item: StagingDiffItem = {
      id: generateSafeId('man'),
      op: {
        kind: 'worldbook_add',
        worldbookName,
        fields,
      },
      ...(targetAvatar ? { targetAvatar } : {}),
      summary: `新增世界书条目「${cur.comment || '未命名'}」`,
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    const ok = await runManualOps([item], '新增世界书条目前', 'worldbook');
    if (ok) {
      closeWorldbookEditor();
    }
    return;
  }

  if (typeof draft.editingWbUid === 'number' && draft.wbBaselineEntry) {
    // P1-3: Strictly emit ONLY dirty fields; untouched regex keywords & boolean delayUntilRecursion stay verbatim!
    const op = buildIncrementalWorldbookUpdateOp(
      draft.wbBaselineEntry,
      draft.wbInitialForm,
      draft.wbDraftForm,
      worldbookName,
    );
    if (!op) {
      feedback.value = { type: 'info', text: '未检测到任何字段修改。' };
      return;
    }

    const uid = draft.editingWbUid;
    const item: StagingDiffItem = {
      id: generateSafeId('man'),
      op,
      ...(targetAvatar ? { targetAvatar } : {}),
      summary: `更新世界书条目 uid=${uid}「${draft.wbDraftForm.comment || draft.wbBaselineEntry.comment || '未命名'}」`,
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    const ok = await runManualOps([item], `编辑世界书条目 uid=${uid} 前`, 'worldbook');
    if (ok) {
      closeWorldbookEditor();
    }
  }
}

async function deleteWorldbookEntry(entry: RawWorldbookEntry): Promise<void> {
  const targetAvatar = props.store.boundAsset.value?.avatar;
  const worldbookName = props.store.boundAsset.value?.primaryWorldbookName ?? '';
  const now = Date.now();
  const item: StagingDiffItem = {
    id: generateSafeId('man'),
    op: {
      kind: 'worldbook_delete',
      worldbookName,
      uid: entry.uid,
      expectedBefore: {
        comment: entry.comment,
        content: entry.content,
      },
    },
    ...(targetAvatar ? { targetAvatar } : {}),
    summary: `删除世界书条目 uid=${entry.uid}「${entry.comment || '未命名'}」`,
    selected: true,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  const ok = await runManualOps([item], `删除世界书条目 uid=${entry.uid} 前`, 'worldbook');
  if (ok && draft.editingWbUid === entry.uid) {
    closeWorldbookEditor();
  }
}

function handleBindExistingWorldbook(): void {
  const chosen = selectedWorldbookToBind.value;
  if (!chosen) return;
  runGuarded(async () => {
    feedback.value = null;
    const res = await props.store.bindOrCreatePrimaryWorldbook({
      mode: 'existing',
      worldbookName: chosen,
    });
    if (res.status === 'ok') {
      showWorldbookSwitcher.value = false;
      feedback.value = { type: 'info', text: `已将主世界书绑定为「${res.freshAsset.primaryWorldbookName}」。` };
    }
  });
}

function handleCreateAndBindWorldbook(): void {
  const explicit = newWorldbookName.value.trim();
  const base = explicit || `${cardDisplayName.value}_WB`;
  runGuarded(async () => {
    feedback.value = null;
    const res = await props.store.bindOrCreatePrimaryWorldbook({
      mode: 'create_new',
      worldbookName: base,
      autoSanitizeWorldbookName: !explicit,
    });
    if (res.status === 'ok') {
      showWorldbookSwitcher.value = false;
      newWorldbookName.value = '';
      feedback.value = { type: 'info', text: `已新建并绑定专属主世界书「${res.freshAsset.primaryWorldbookName}」。` };
    }
  });
}

function handleImportEmbeddedBook(): void {
  const customName = newWorldbookName.value.trim() || undefined;
  runGuarded(async () => {
    feedback.value = null;
    const res = await props.store.importEmbeddedCharacterBookAsPrimary(customName);
    if (res.status === 'ok') {
      newWorldbookName.value = '';
      feedback.value = {
        type: 'info',
        text: `已将卡内嵌世界书导入为独立主世界书「${res.freshAsset.primaryWorldbookName}」并完成绑定。`,
      };
    }
  });
}

// --- Regex Actions ---

function startCreateRegex(): void {
  const form = createRegexScriptFormState(null);
  draft.editingRegexId = 'new';
  draft.rxBaselineEntry = null;
  draft.rxInitialForm = deepClone(form);
  draft.rxDraftForm = form;
}

function startEditRegex(rx: RegexScriptData): void {
  const form = createRegexScriptFormState(rx);
  draft.editingRegexId = rx.id;
  draft.rxBaselineEntry = deepClone(rx);
  draft.rxInitialForm = deepClone(form);
  draft.rxDraftForm = form;
}

function toggleRegexPlacement(val: number): void {
  const idx = draft.rxDraftForm.placement.indexOf(val);
  if (idx >= 0) draft.rxDraftForm.placement.splice(idx, 1);
  else draft.rxDraftForm.placement.push(val);
}

async function saveRegex(): Promise<void> {
  if (rxFindValidationError.value) {
    feedback.value = { type: 'danger', text: rxFindValidationError.value };
    return;
  }

  const targetAvatar = props.store.boundAsset.value?.avatar;
  const now = Date.now();
  if (draft.editingRegexId === 'new') {
    const cur = draft.rxDraftForm;
    const minTrim = cur.minDepthText.trim();
    const maxTrim = cur.maxDepthText.trim();
    const minParsed = minTrim === '' ? null : Number.parseInt(minTrim, 10);
    const maxParsed = maxTrim === '' ? null : Number.parseInt(maxTrim, 10);
    const scriptName = cur.scriptName.trim() || '未命名局部正则';

    const item: StagingDiffItem = {
      id: generateSafeId('man'),
      op: {
        kind: 'regex_add',
        script: {
          scriptName,
          findRegex: cur.findRegex,
          replaceString: cur.replaceString,
          trimStrings: cur.trimStringsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          placement: cur.placement.length > 0 ? [...cur.placement] : [REGEX_PLACEMENT.AI_OUTPUT],
          disabled: cur.disabled,
          markdownOnly: cur.markdownOnly,
          promptOnly: cur.promptOnly,
          runOnEdit: cur.runOnEdit,
          substituteRegex: cur.substituteRegex,
          minDepth: minParsed !== null && Number.isFinite(minParsed) ? minParsed : null,
          maxDepth: maxParsed !== null && Number.isFinite(maxParsed) ? maxParsed : null,
        },
      },
      ...(targetAvatar ? { targetAvatar } : {}),
      summary: `新增局部正则「${scriptName}」`,
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    const ok = await runManualOps([item], '新增卡级局部正则前', 'regex');
    if (ok) {
      draft.editingRegexId = null;
      draft.rxBaselineEntry = null;
    }
    return;
  }

  if (typeof draft.editingRegexId === 'string' && draft.rxBaselineEntry) {
    // P1-3: Strictly emit ONLY dirty fields; untouched regex fields stay verbatim!
    const op = buildIncrementalRegexUpdateOp(
      draft.rxBaselineEntry,
      draft.rxInitialForm,
      draft.rxDraftForm,
    );
    if (!op) {
      feedback.value = { type: 'info', text: '未检测到任何字段修改。' };
      return;
    }

    const item: StagingDiffItem = {
      id: generateSafeId('man'),
      op,
      ...(targetAvatar ? { targetAvatar } : {}),
      summary: `修改局部正则「${draft.rxDraftForm.scriptName.trim() || draft.rxBaselineEntry.scriptName || op.id}」`,
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    const ok = await runManualOps([item], '修改卡级局部正则前', 'regex');
    if (ok) {
      draft.editingRegexId = null;
      draft.rxBaselineEntry = null;
    }
  }
}

async function deleteRegex(rx: RegexScriptData): Promise<void> {
  const targetAvatar = props.store.boundAsset.value?.avatar;
  const now = Date.now();
  const item: StagingDiffItem = {
    id: generateSafeId('man'),
    op: {
      kind: 'regex_delete',
      id: rx.id,
      expectedBefore: {
        scriptName: rx.scriptName,
        findRegex: rx.findRegex,
      },
    },
    ...(targetAvatar ? { targetAvatar } : {}),
    summary: `删除局部正则「${rx.scriptName || rx.id}」`,
    selected: true,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  const ok = await runManualOps([item], '删除卡级局部正则前', 'regex');
  if (ok && draft.editingRegexId === rx.id) {
    draft.editingRegexId = null;
    draft.rxBaselineEntry = null;
  }
}

// --- Phase 3: Worldbook Lightweight EJS Snippet Helper ---

const knownSchemaPaths = computed<string[]>(() => {
  const asset = props.store.boundAsset.value;
  if (!asset) return [];
  const scripts = normalizeCardScriptsReadOnly(asset.card).scripts;
  for (const sc of scripts) {
    if (/registerMvuSchema\s*\(/.test(sc.content) || /\bSchema\s*=\s*z\./.test(sc.content)) {
      const parsed = parseMvuZodScript(sc.content);
      if (parsed.ok) {
        return collectSchemaPathIndex(parsed.root).map((p) => p.path);
      }
    }
  }
  const initVar = parseCardInitVar(asset);
  if (initVar.inferredTree) {
    return collectSchemaPathIndex(initVar.inferredTree).map((p) => p.path);
  }
  return [];
});

function insertEjsSnippet(buildFn: (varPath: string) => string): void {
  const chosenPath = selectedEjsVarPath.value.trim() || knownSchemaPaths.value[0] || '好感度';
  const filled = buildFn(chosenPath);
  draft.wbDraftForm.content = draft.wbDraftForm.content.trim()
    ? `${draft.wbDraftForm.content.replace(/\s+$/, '')}\n\n${filled}`
    : filled;
}

// --- Phase 3: Card Scripts Lossless CRUD, Reorder, Large-Script Protection & Variables Patch ---

const topLevelScriptIds = computed<string[]>(() => {
  const asset = props.store.boundAsset.value;
  if (!asset) return [];
  return getTopLevelScriptIds(extractEditableTavernHelperState(asset.card).rawTree);
});

function isScriptLocked(sc: NormalizedCardScript): boolean {
  if (!sc.isProtectedLarge) return false;
  const avatar = props.store.boundAsset.value?.avatar;
  if (!avatar) return true;
  return !props.store.isCardScriptUnlocked(avatar, sc.id);
}

function handleToggleScriptUnlock(sc: NormalizedCardScript): void {
  const avatar = props.store.boundAsset.value?.avatar;
  if (!avatar) return;
  const unlocked = props.store.toggleCardScriptUnlock(avatar, sc.id);
  feedback.value = {
    type: unlocked ? 'warn' : 'info',
    text: unlocked
      ? `已在当前会话解锁受保护大脚本「${sc.name}」，可进行编辑与提案。关闭工作台后将自动恢复只读锁定。`
      : `已重新锁定大脚本「${sc.name}」为只读保护态。`,
  };
}

function startCreateCardScript(): void {
  const form = createCardScriptFormState(null);
  draft.editingScriptId = 'new';
  draft.scriptBaselineEntry = null;
  draft.scriptInitialForm = deepClone(form);
  draft.scriptDraftForm = form;
}

function startEditCardScript(sc: NormalizedCardScript): void {
  if (isScriptLocked(sc)) {
    feedback.value = {
      type: 'warn',
      text: `受保护大脚本「${sc.name}」当前处于只读锁定态（${sc.protectedReason ?? '体积或压缩特征超出阈值'}），请先点击「解锁编辑」后再修改。`,
    };
    return;
  }
  const form = createCardScriptFormState(sc);
  draft.editingScriptId = sc.id;
  draft.scriptBaselineEntry = deepClone(sc);
  draft.scriptInitialForm = deepClone(form);
  draft.scriptDraftForm = form;
}

async function saveCardScript(): Promise<void> {
  const targetAvatar = props.store.boundAsset.value?.avatar;
  if (!targetAvatar) return;
  const now = Date.now();
  const cur = draft.scriptDraftForm;

  if (draft.editingScriptId === 'new') {
    const name = cur.name.trim() || '未命名脚本';
    const item: StagingDiffItem = {
      id: generateSafeId('man'),
      targetAvatar,
      op: {
        kind: 'card_script_add',
        script: {
          name,
          content: cur.content,
          enabled: cur.enabled,
          info: cur.info,
        },
      },
      summary: `新增卡内脚本「${name}」`,
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    const ok = await runManualOps([item], '新增卡内脚本前', 'scripts');
    if (ok) {
      closeScriptEditor();
    }
    return;
  }

  if (typeof draft.editingScriptId === 'string' && draft.scriptBaselineEntry) {
    const op = buildIncrementalCardScriptUpdateOp(
      draft.scriptBaselineEntry,
      draft.scriptInitialForm,
      draft.scriptDraftForm,
    );
    if (!op) {
      feedback.value = { type: 'info', text: '未检测到脚本字段修改。' };
      return;
    }
    const item: StagingDiffItem = {
      id: generateSafeId('man'),
      targetAvatar,
      op,
      summary: `修改卡内脚本「${cur.name.trim() || draft.scriptBaselineEntry.name}」`,
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    const ok = await runManualOps([item], '修改卡内脚本前', 'scripts');
    if (ok) {
      closeScriptEditor();
    }
  }
}

async function toggleCardScriptEnabled(sc: NormalizedCardScript): Promise<void> {
  if (isScriptLocked(sc)) {
    feedback.value = {
      type: 'warn',
      text: `受保护大脚本「${sc.name}」处于只读锁定态，请先解锁后再启停。`,
    };
    return;
  }
  const targetAvatar = props.store.boundAsset.value?.avatar;
  if (!targetAvatar) return;
  const now = Date.now();
  const nextEnabled = !sc.enabled;
  const item: StagingDiffItem = {
    id: generateSafeId('man'),
    targetAvatar,
    op: {
      kind: 'card_script_update',
      id: sc.id,
      patch: { enabled: nextEnabled },
      expectedBefore: { enabled: sc.enabled },
    },
    summary: `${nextEnabled ? '启用' : '禁用'}卡内脚本「${sc.name}」`,
    selected: true,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  await runManualOps([item], `${nextEnabled ? '启用' : '禁用'}卡内脚本前`, 'scripts');
}

async function deleteCardScript(sc: NormalizedCardScript): Promise<void> {
  if (isScriptLocked(sc)) {
    feedback.value = {
      type: 'warn',
      text: `受保护大脚本「${sc.name}」处于只读锁定态，请先解锁后再删除。`,
    };
    return;
  }
  const targetAvatar = props.store.boundAsset.value?.avatar;
  if (!targetAvatar) return;
  const now = Date.now();
  const item: StagingDiffItem = {
    id: generateSafeId('man'),
    targetAvatar,
    op: {
      kind: 'card_script_delete',
      id: sc.id,
      expectedBefore: {
        name: sc.name,
        content: sc.content,
      },
    },
    summary: `删除卡内脚本「${sc.name}」`,
    selected: true,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  const ok = await runManualOps([item], '删除卡内脚本前', 'scripts');
  if (ok && draft.editingScriptId === sc.id) {
    closeScriptEditor();
  }
}

function canMoveScript(sc: NormalizedCardScript, dir: 'up' | 'down'): boolean {
  if (sc.folderPath.length > 0) return false;
  const ids = topLevelScriptIds.value;
  const idx = ids.indexOf(sc.id);
  if (idx < 0) return false;
  return dir === 'up' ? idx > 0 : idx < ids.length - 1;
}

async function moveCardScript(sc: NormalizedCardScript, dir: 'up' | 'down'): Promise<void> {
  const targetAvatar = props.store.boundAsset.value?.avatar;
  if (!targetAvatar) return;
  const ids = [...topLevelScriptIds.value];
  const idx = ids.indexOf(sc.id);
  const targetIdx = dir === 'up' ? idx - 1 : idx + 1;
  if (idx < 0 || targetIdx < 0 || targetIdx >= ids.length) return;
  const expectedBeforeIds = [...ids];
  const [moved] = ids.splice(idx, 1);
  ids.splice(targetIdx, 0, moved);
  const now = Date.now();
  const item: StagingDiffItem = {
    id: generateSafeId('man'),
    targetAvatar,
    op: {
      kind: 'card_script_reorder',
      orderedIds: ids,
      expectedBeforeIds,
    },
    summary: `${dir === 'up' ? '上移' : '下移'}卡内脚本「${sc.name}」`,
    selected: true,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  await runManualOps([item], '调整卡内脚本顺序前', 'scripts');
}

function openVariablesEditor(): void {
  const asset = props.store.boundAsset.value;
  if (!asset) return;
  const current = extractEditableTavernHelperState(asset.card).variables;
  variablesJsonDraft.value = JSON.stringify(current, null, 2);
  variablesJsonError.value = null;
  showVariablesEditor.value = true;
}

async function saveCardVariablesJson(): Promise<void> {
  const asset = props.store.boundAsset.value;
  if (!asset) return;
  variablesJsonError.value = null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(variablesJsonDraft.value);
  } catch (err) {
    variablesJsonError.value = `JSON 格式错误：${err instanceof Error ? err.message : String(err)}`;
    return;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    variablesJsonError.value = '卡级初始变量必须是普通 JSON 对象 { ... }。';
    return;
  }

  const nextObj = parsed as Record<string, unknown>;
  const current = extractEditableTavernHelperState(asset.card).variables;
  const setMap: Record<string, unknown> = {};
  const deleteKeys: string[] = [];
  const expectedBefore: Record<string, unknown> = {};

  for (const [k, v] of Object.entries(nextObj)) {
    if (JSON.stringify(current[k]) !== JSON.stringify(v)) {
      setMap[k] = v;
      expectedBefore[k] = deepClone(current[k]);
    }
  }
  for (const k of Object.keys(current)) {
    if (!(k in nextObj)) {
      deleteKeys.push(k);
      expectedBefore[k] = deepClone(current[k]);
    }
  }

  if (Object.keys(setMap).length === 0 && deleteKeys.length === 0) {
    feedback.value = { type: 'info', text: '未检测到卡级初始变量改动。' };
    showVariablesEditor.value = false;
    return;
  }

  const now = Date.now();
  const item: StagingDiffItem = {
    id: generateSafeId('man'),
    targetAvatar: asset.avatar,
    op: {
      kind: 'card_variables_patch',
      set: setMap,
      unsetKeys: deleteKeys,
      expectedBefore,
    },
    summary: `更新卡级初始变量（修改 ${Object.keys(setMap).length} 键 / 删除 ${deleteKeys.length} 键）`,
    selected: true,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  const ok = await runManualOps([item], '保存卡级初始变量前', 'scripts');
  if (ok) {
    showVariablesEditor.value = false;
  }
}

// --- Conflict / Snapshot Retry Handlers for Manual Save ---

async function handleForceOverwriteManualConflicts(): Promise<void> {
  const outcome = props.store.lastWriteOutcome.value;
  if (!outcome || outcome.status !== 'conflict' || !pendingManualOps.value) return;
  const scope = pendingManualScope.value ?? 'card';
  const ids = outcome.conflicts.map((c) => c.diffId);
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

// --- Snapshot & Save-as-Copy Actions ---

async function handleCreateManualSnapshot(): Promise<void> {
  feedback.value = null;
  try {
    const id = await props.store.createManualSnapshot(manualSnapLabel.value.trim() || undefined);
    manualSnapLabel.value = '';
    feedback.value = { type: 'info', text: id ? '快照已保存（若与最新快照完全一致则自动去重）。' : '未创建快照。' };
  } catch (err) {
    feedback.value = { type: 'danger', text: `保存快照失败：${err instanceof Error ? err.message : String(err)}` };
  }
}

function handleExecuteRollback(snapshotId: string): void {
  runGuarded(async () => {
    confirmRollbackId.value = null;
    feedback.value = null;
    const res = await props.store.rollbackToSnapshot(snapshotId);
    if (res.status === 'ok') {
      feedback.value = {
        type: 'info',
        text: res.tavernHelperChanged
          ? '回滚已完成（已自动留存回滚前快照）。卡内酒馆助手脚本有变更，请重新进入该角色使脚本生效。'
          : '回滚已完成（已自动留存回滚前快照）。',
      };
    }
  });
}

function openCopyForm(snapshotId: string | null): void {
  copyTargetSnapshotId.value = snapshotId;
  const base = cardDisplayName.value || '新角色';
  copyNewName.value = `${base}_副本`;
  copyWbName.value = '';
  copySwitchThread.value = true;
  showCopyForm.value = true;
}

function submitSaveAsCopy(): void {
  const trimmedName = copyNewName.value.trim();
  if (!trimmedName) return;
  const shouldSwitch = copySwitchThread.value;
  const targetSnapId = copyTargetSnapshotId.value ?? undefined;
  const wbBaseName = copyWbName.value.trim() || undefined;
  const execute = async () => {
    feedback.value = null;
    const res = await props.store.saveAsNewCardCopy({
      newName: trimmedName,
      snapshotId: targetSnapId,
      worldbookBaseName: wbBaseName,
      switchThreadToCopy: shouldSwitch,
    });
    if (res.ok) {
      showCopyForm.value = false;
      feedback.value = {
        type: 'info',
        text: `已另存为新角色卡「${res.newAvatar}」${res.newWorldbookName ? `（独立主世界书：${res.newWorldbookName}）` : ''}${res.usedFallbackCreate ? '（原卡已不存在，已使用默认头像重建）' : ''}。`,
      };
    } else {
      feedback.value = { type: 'danger', text: `另存副本失败：${res.error}` };
    }
  };
  if (shouldSwitch) {
    runGuarded(execute);
  } else {
    void execute();
  }
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return String(ts);
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function selectSubTab(tab: AssetSubTab): void {
  activeSubTab.value = tab;
}

function openWorldbookEntry(uid: number): void {
  topology.value = false;
  activeSubTab.value = 'worldbook';
  wbSearch.value = '';
  if (isSameOpenWorldbookEntry(uid)) {
    return;
  }
  const entry = worldbookEntries.value.find((e) => e.uid === uid);
  if (entry) {
    requestEditWorldbookEntry(entry);
  }
}

defineExpose({
  selectSubTab,
  openWorldbookEntry,
});
</script>

<template>
  <section class="st-cw-panel">
    <!-- Unbound State -->
    <div v-if="!store.activeThread.value.boundCard" class="st-cw-empty-state">
      <h3>当前对话处于自由脑暴态</h3>
      <p style="margin-bottom: 14px;">
        尚未绑定目标角色卡。可先在左侧自由构思设定，或随时绑定已有角色卡 / 从当前会话新建一张卡。
      </p>
      <div class="st-cw-toolbar-row" style="justify-content: center;">
        <button type="button" class="st-cw-btn st-cw-btn--primary" @click="emit('open-card-picker')">
          绑定 / 新建角色卡
        </button>
        <button
          v-if="store.activeHostCharacter.value"
          type="button"
          class="st-cw-btn"
          @click="handleBindHostActiveCard"
        >
          快修酒馆当前角色：{{ store.activeHostCharacter.value.name }}
        </button>
      </div>
    </div>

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
          主世界书 ({{ worldbookEntries.length }})
        </button>
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'regex' }"
          @click="activeSubTab = 'regex'"
        >
          局部正则 ({{ cardRegexList.length }})
        </button>
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'scripts' }"
          @click="activeSubTab = 'scripts'"
        >
          卡内脚本 ({{ normalizedScriptsInfo.scripts.length }})
        </button>
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'mvu' }"
          @click="activeSubTab = 'mvu'"
        >
          🧬 MVU (Zod)
        </button>
        <button
          type="button"
          class="st-cw-subtab"
          :class="{ 'st-cw-subtab--active': activeSubTab === 'snapshots' }"
          @click="activeSubTab = 'snapshots'"
        >
          快照 ({{ snapshotList.length }})
        </button>
        <button type="button" class="st-cw-subtab" :class="{ 'st-cw-subtab--active': activeSubTab === 'audit' }"
          :disabled="!store.boundAsset.value" @click="activeSubTab = 'audit'">全卡体检</button>
      </nav>

      <div class="st-cw-panel-scroll">
        <!-- Missing Card Degraded Banner -->
        <div
          v-if="store.activeThread.value.boundCard.missing"
          class="st-cw-banner st-cw-banner--danger"
          style="flex-direction: column; align-items: stretch;"
        >
          <span>
            <strong>目标角色卡不存在：</strong>
            「{{ store.activeThread.value.boundCard.avatar }}」已在服务端被删除或改名。当前会话、待审 Diff 与历史快照均完整保留。
          </span>
          <div class="st-cw-toolbar-row">
            <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--primary" @click="activeSubTab = 'snapshots'">
              从历史快照另存恢复为新卡
            </button>
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="emit('open-card-picker')">
              重新绑定至现有卡
            </button>
          </div>
        </div>

        <!-- Explicit User-Initiated Regex Authorization Prompt (§2.1 item 5) -->
        <div
          v-if="store.pendingRegexAuthAvatar.value"
          class="st-cw-banner st-cw-banner--warn"
        >
          <span>
            角色卡「{{ store.pendingRegexAuthAvatar.value }}」包含卡级局部正则，需授权后酒馆才会运行。
          </span>
          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
              @click="store.authorizeCardRegex(store.pendingRegexAuthAvatar.value!)"
            >
              一键授权局部正则
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              @click="store.dismissPendingRegexAuth()"
            >
              稍后
            </button>
          </div>
        </div>

        <div v-if="store.assetLoading.value" class="st-cw-banner st-cw-banner--info">
          <span>正在从服务端新鲜读取角色卡与主世界书…</span>
        </div>

        <div v-if="store.assetError.value" class="st-cw-banner st-cw-banner--danger">
          <span>{{ store.assetError.value }}</span>
        </div>

        <div v-if="feedback" class="st-cw-banner" :class="`st-cw-banner--${feedback.type}`">
          <span>{{ feedback.text }}</span>
          <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost" @click="feedback = null">
            ✕
          </button>
        </div>

        <!-- Manual Save Conflict / Snapshot Fail / Partial Failure Banners -->
        <div
          v-if="pendingManualOps && store.lastWriteOutcome.value?.status === 'conflict'"
          class="st-cw-banner st-cw-banner--warn"
          style="flex-direction: column; align-items: stretch;"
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
              @click="openCopyForm(null)"
            >
              2. 另存为新副本
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
              :disabled="store.isWritingAsset.value || store.isGenerating.value"
              @click="handleForceOverwriteManualConflicts"
            >
              3. 强制覆盖冲突项
            </button>
          </div>
        </div>

        <div
          v-else-if="pendingManualOps && store.lastWriteOutcome.value?.status === 'snapshot_failed'"
          class="st-cw-banner st-cw-banner--danger"
          style="flex-direction: column; align-items: stretch;"
        >
          <span>写前快照保存失败：{{ store.lastWriteOutcome.value.error }}</span>
          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
              :disabled="store.isWritingAsset.value || store.isGenerating.value"
              @click="handleSkipSnapshotManualSave"
            >
              不留快照继续写入
            </button>
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="store.clearLastWriteOutcome()">
              取消
            </button>
          </div>
        </div>

        <div
          v-else-if="store.lastWriteOutcome.value?.status === 'partial_failure'"
          class="st-cw-banner st-cw-banner--danger"
          style="flex-direction: column; align-items: stretch;"
        >
          <span>{{ store.lastWriteOutcome.value.error }}</span>
          <div class="st-cw-toolbar-row">
            <button
              v-if="store.lastWriteOutcome.value.preWriteSnapshotId"
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
              :disabled="store.isWritingAsset.value || store.isGenerating.value"
              @click="handleExecuteRollback(store.lastWriteOutcome.value.preWriteSnapshotId!)"
            >
              一键回滚至写前快照
            </button>
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="store.clearLastWriteOutcome()">
              关闭提示
            </button>
          </div>
        </div>

        <div
          v-else-if="store.lastWriteOutcome.value?.status === 'error'"
          class="st-cw-banner st-cw-banner--danger"
        >
          <span>{{ store.lastWriteOutcome.value.error }}</span>
          <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost" @click="store.clearLastWriteOutcome()">
            ✕
          </button>
        </div>

        <!-- ==================== SUB-TAB 1: CARD ==================== -->
        <template v-if="activeSubTab === 'card' && store.boundAsset.value">
          <div class="st-cw-card">
            <div class="st-cw-toolbar-row" style="justify-content: space-between;">
              <div>
                <strong>{{ cardDisplayName }}</strong>
                <div class="st-cw-card-desc">
                  <span class="st-cw-mono-hint">{{ store.boundAsset.value.avatar }}</span>
                  · 已有卡改名请在酒馆原生界面操作（工作台自动跟随）
                </div>
              </div>
              <div class="st-cw-toolbar-row">
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm"
                  :disabled="!isCardDirty"
                  @click="syncCardDraftFromAsset"
                >
                  放弃未保存修改
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                  :disabled="!isCardDirty || store.isWritingAsset.value"
                  @click="handleSaveCard"
                >
                  {{ store.isWritingAsset.value ? '保存中…' : '保存角色卡修改' }}
                </button>
              </div>
            </div>

            <div class="st-cw-form-grid">
              <div class="st-cw-field">
                <label>创作者 (creator)</label>
                <input v-model="cardDraft.creator" class="st-cw-input" type="text" />
              </div>
              <div class="st-cw-field">
                <label>版本号 (character_version)</label>
                <input v-model="cardDraft.character_version" class="st-cw-input" type="text" />
              </div>
              <div class="st-cw-field st-cw-field--full">
                <label>角色描述 (description · {{ cardDraft.description.length }} 字)</label>
                <textarea v-model="cardDraft.description" class="st-cw-textarea" rows="8" />
              </div>
              <div class="st-cw-field st-cw-field--full">
                <label>主开场白 (first_mes · {{ cardDraft.first_mes.length }} 字)</label>
                <textarea v-model="cardDraft.first_mes" class="st-cw-textarea" rows="6" />
              </div>
              <div class="st-cw-field st-cw-field--full">
                <label>创作者注释 (creator_notes)</label>
                <textarea v-model="cardDraft.creator_notes" class="st-cw-textarea" rows="3" />
              </div>
            </div>
          </div>

          <details class="st-cw-card">
            <summary>开场助手 · 初始变量与第 0 楼设置</summary>
            <p class="st-cw-card-desc">为一个开场追加差异初始值，使用相对 stat_data 的路径。</p>
            <div class="st-cw-toolbar-row">
              <select v-model="openingIndex" class="st-cw-select">
                <option :value="-1">主开场</option>
                <option v-for="(_,i) in cardDraft.alternate_greetings" :key="i" :value="i">备选 {{ i + 1 }}</option>
              </select>
              <input v-model="overridePath" class="st-cw-input" placeholder="/角色/好感度" aria-label="初始变量路径" />
              <input v-model="overrideValue" class="st-cw-input" placeholder="JSON 值，例如 20" aria-label="开场变量值" />
              <button type="button" class="st-cw-btn st-cw-btn--sm" @click="appendOverride">追加 JSONPatch 到草稿</button>
            </div>
            <p class="st-cw-card-desc">或新增 [开局设置] 备选开场和卡级表单正则。填写姓名、选择人称后生成首幕。真实提交需酒馆助手。</p>
            <button type="button" class="st-cw-btn st-cw-btn--sm" :disabled="store.isGenerating.value || store.isWritingAsset.value" @click="stageOpening">生成开局设置提案 → Diff</button>
            <p v-if="openingNote">{{ openingNote }}</p>
          </details>
          <!-- Alternate Greetings -->
          <div class="st-cw-card">
            <div class="st-cw-toolbar-row" style="justify-content: space-between;">
              <strong>额外开场白 ({{ cardDraft.alternate_greetings.length }})</strong>
              <button type="button" class="st-cw-btn st-cw-btn--sm" @click="addAlternateGreeting">
                + 添加额外开场白
              </button>
            </div>
            <p v-if="cardDraft.alternate_greetings.length === 0" class="st-cw-card-desc">
              暂无额外开场白。
            </p>
            <div
              v-for="(_, idx) in cardDraft.alternate_greetings"
              :key="idx"
              class="st-cw-capsule-editor-item"
            >
              <div class="st-cw-toolbar-row" style="justify-content: space-between;">
                <span class="st-cw-badge">开场白 #{{ idx }} ({{ cardDraft.alternate_greetings[idx].length }} 字)</span>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
                  @click="removeAlternateGreeting(idx)"
                >
                  删除
                </button>
              </div>
              <textarea
                v-model="cardDraft.alternate_greetings[idx]"
                class="st-cw-textarea"
                rows="4"
              />
            </div>
          </div>

          <!-- Read-only Legacy / Advanced Fields -->
          <details v-if="legacyFields.length > 0" class="st-cw-card">
            <summary style="cursor: pointer; font-weight: 600;">
              遗留与高级字段（只读展示，写入时 100% 无损原样保留 · {{ legacyFields.length }} 项非空）
            </summary>
            <div v-for="lf in legacyFields" :key="lf.key" class="st-cw-field" style="margin-top: 8px;">
              <label>{{ lf.label }}</label>
              <pre class="st-cw-preview-item-body">{{ lf.value }}</pre>
            </div>
          </details>
        </template>

        <!-- ==================== SUB-TAB 2: PRIMARY WORLDBOOK ==================== -->
        <template v-else-if="activeSubTab === 'worldbook' && store.boundAsset.value">
          <!-- Missing Primary Worldbook -->
          <div
            v-if="store.boundAsset.value.primaryWorldbookStatus === 'missing'"
            class="st-cw-banner st-cw-banner--danger"
            style="flex-direction: column; align-items: stretch;"
          >
            <span>
              <strong>主世界书缺失：</strong>
              角色卡指向「{{ store.boundAsset.value.primaryWorldbookName }}」，但服务端未找到该文件（不会自动创建空书）。请换绑已有世界书或新建一本专属世界书。
            </span>
          </div>

          <!-- Embedded character_book Import Hint -->
          <div
            v-if="store.boundAsset.value.primaryWorldbookStatus !== 'loaded' && hasEmbeddedCharacterBook"
            class="st-cw-banner st-cw-banner--info"
            style="flex-direction: column; align-items: stretch;"
          >
            <span>检测到该角色卡携带内嵌世界书（<code>data.character_book</code>），但尚未绑定独立主世界书。</span>
            <div class="st-cw-toolbar-row">
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                :disabled="store.isWritingAsset.value"
                @click="handleImportEmbeddedBook"
              >
                一键导入为主世界书并绑定
              </button>
            </div>
          </div>

          <!-- Bind / Create Primary Worldbook Card -->
          <div
            v-if="store.boundAsset.value.primaryWorldbookStatus !== 'loaded' || showWorldbookSwitcher"
            class="st-cw-card"
          >
            <div class="st-cw-toolbar-row" style="justify-content: space-between;">
              <strong>{{ store.boundAsset.value.primaryWorldbookStatus === 'loaded' ? '切换主绑定世界书' : '绑定或新建唯一主世界书' }}</strong>
              <button
                v-if="showWorldbookSwitcher"
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                @click="showWorldbookSwitcher = false"
              >
                收起
              </button>
            </div>

            <div class="st-cw-field">
              <label>选择已有世界书</label>
              <div class="st-cw-toolbar-row">
                <select v-model="selectedWorldbookToBind" class="st-cw-select" style="flex: 1 1 auto;">
                  <option value="">-- 请选择世界书 --</option>
                  <option v-for="wbName in store.hostWorldbookNames.value" :key="wbName" :value="wbName">
                    {{ wbName }}
                  </option>
                </select>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm"
                  @click="store.refreshHostWorldbookNames()"
                >
                  刷新列表
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                  :disabled="!selectedWorldbookToBind || store.isWritingAsset.value"
                  @click="handleBindExistingWorldbook"
                >
                  绑定
                </button>
              </div>
            </div>

            <hr class="st-cw-divider" />

            <div class="st-cw-field">
              <label>或新建专属主世界书（留空默认 &lt;角色名&gt;_WB 自动清洗去重；自定义名称禁止非法文件名字符）</label>
              <div class="st-cw-toolbar-row">
                <input
                  v-model="newWorldbookName"
                  class="st-cw-input"
                  style="flex: 1 1 auto;"
                  type="text"
                  :placeholder="cardDisplayName ? `${cardDisplayName}_WB（留空将自动清洗去重）` : '例如：Alice_WB'"
                />
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                  :disabled="(!newWorldbookName.trim() && !cardDisplayName) || store.isWritingAsset.value"
                  @click="handleCreateAndBindWorldbook"
                >
                  新建并绑定
                </button>
              </div>
            </div>
          </div>

          <!-- Loaded Primary Worldbook Header -->
          <div v-if="store.boundAsset.value.primaryWorldbookStatus === 'loaded'" class="st-cw-card">
            <div class="st-cw-toolbar-row" style="justify-content: space-between;">
              <div>
                <strong>📘 {{ store.boundAsset.value.primaryWorldbookName }}</strong>
                <span class="st-cw-badge" style="margin-left: 6px;">{{ worldbookEntries.length }} 条</span>
              </div>
              <div class="st-cw-toolbar-row">
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                  @click="requestCreateWorldbookEntry()"
                >
                  + 新建条目
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm"
                  @click="showWorldbookSwitcher = !showWorldbookSwitcher; store.refreshHostWorldbookNames()"
                >
                  换绑世界书
                </button>
              </div>
            </div>

            <input
              v-if="!topology"
              v-model="wbSearch"
              class="st-cw-input"
              type="search"
              placeholder="按 uid、标题、关键词或正文筛选条目…"
            />
          </div>

          <div v-if="store.boundAsset.value.primaryWorldbookStatus === 'loaded'" class="st-cw-toolbar-row">
            <button type="button" class="st-cw-btn st-cw-btn--sm" :class="{ 'st-cw-btn--primary': !topology }" @click="topology = false">列表</button>
            <button type="button" class="st-cw-btn st-cw-btn--sm" :class="{ 'st-cw-btn--primary': topology }" @click="topology = true">插槽拓扑</button>
          </div>
          <!-- Worldbook Entry Editor (kept outside loaded guard so dirty drafts survive external unbind/missing) -->
          <div v-if="editingWbUid !== null" class="st-cw-card st-cw-card--active">
              <div class="st-cw-toolbar-row" style="justify-content: space-between;">
                <strong>{{ editingWbUid === 'new' ? '新建世界书条目' : `编辑条目 uid=${editingWbUid}` }}</strong>
                <div class="st-cw-toolbar-row">
                  <button type="button" class="st-cw-btn st-cw-btn--sm" @click="editingWbUid = null">
                    取消
                  </button>
                  <button
                    type="button"
                    class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                    :disabled="store.isWritingAsset.value"
                    @click="saveWorldbookEntry"
                  >
                    {{ store.isWritingAsset.value ? '保存中…' : '保存条目' }}
                  </button>
                </div>
              </div>

              <div class="st-cw-form-grid">
                <div class="st-cw-field st-cw-field--full">
                  <label>条目标题 (comment)</label>
                  <input v-model="wbDraft.comment" class="st-cw-input" type="text" />
                </div>

                <div class="st-cw-field">
                  <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
                    <input v-model="wbDraft.constant" type="checkbox" class="st-cw-checkbox" />
                    <span>蓝灯常驻 (constant)</span>
                  </label>
                </div>

                <div class="st-cw-field">
                  <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
                    <input v-model="wbDraft.disable" type="checkbox" class="st-cw-checkbox" />
                    <span>禁用此条目 (disable)</span>
                  </label>
                </div>

                <div class="st-cw-field st-cw-field--full">
                  <label>主关键词（逗号分隔）</label>
                  <input v-model="wbDraft.keyText" class="st-cw-input" type="text" placeholder="关键词1, 关键词2" />
                </div>

                <div class="st-cw-field">
                  <label>次关键词（逗号分隔）</label>
                  <input v-model="wbDraft.keysecondaryText" class="st-cw-input" type="text" />
                </div>

                <div class="st-cw-field">
                  <label>次关键词逻辑</label>
                  <select v-model.number="wbDraft.selectiveLogic" class="st-cw-select">
                    <option v-for="(label, val) in WORLDBOOK_LOGIC_LABELS" :key="val" :value="Number(val)">
                      {{ label }}
                    </option>
                  </select>
                </div>

                <div class="st-cw-field">
                  <label>插入位置 (position)</label>
                  <select v-model.number="wbDraft.position" class="st-cw-select">
                    <option v-for="(label, val) in WORLDBOOK_POSITION_LABELS" :key="val" :value="Number(val)">
                      {{ label }}
                    </option>
                  </select>
                </div>

                <div class="st-cw-field">
                  <label>角色 (role)</label>
                  <select v-model.number="wbDraft.role" class="st-cw-select">
                    <option v-for="(label, val) in WORLDBOOK_ROLE_LABELS" :key="val" :value="Number(val)">
                      {{ label }}
                    </option>
                  </select>
                </div>

                <div class="st-cw-field">
                  <label>插入深度 (depth) / 顺序 (order)</label>
                  <div class="st-cw-toolbar-row">
                    <input v-model.number="wbDraft.depth" class="st-cw-input" type="number" min="0" style="width: 48%;" />
                    <input v-model.number="wbDraft.order" class="st-cw-input" type="number" style="width: 48%;" />
                  </div>
                </div>

                <div class="st-cw-field">
                  <label>扫描深度 (scanDepth，空=全局默认)</label>
                  <input v-model="wbDraft.scanDepthText" class="st-cw-input" type="text" placeholder="留空表示默认" />
                </div>

                <div class="st-cw-field st-cw-field--full">
                  <div class="st-cw-toolbar-row">
                    <label style="display: flex; align-items: center; gap: 5px; font-size: 12px;">
                      <input v-model="wbDraft.excludeRecursion" type="checkbox" class="st-cw-checkbox" />
                      不可被递归触发
                    </label>
                    <label style="display: flex; align-items: center; gap: 5px; font-size: 12px;">
                      <input v-model="wbDraft.preventRecursion" type="checkbox" class="st-cw-checkbox" />
                      阻止继续递归
                    </label>
                    <label style="display: flex; align-items: center; gap: 5px; font-size: 12px;">
                      延迟递归：
                      <input v-model="wbDraft.delayUntilRecursionText" class="st-cw-input" style="width: 60px; padding: 3px 6px;" />
                    </label>
                  </div>
                </div>

                <div class="st-cw-field st-cw-field--full">
                  <label>条目正文 ({{ wbDraft.content.length }} 字)</label>
                  <textarea v-model="wbDraft.content" class="st-cw-textarea" rows="7" />

                  <details class="st-cw-ejs-helper" style="margin-top: 6px;">
                    <summary>⚡ 轻量 EJS (ST-Prompt-Template) 条件片段助手</summary>
                    <div class="st-cw-toolbar-row" style="margin-top: 6px;">
                      <select
                        v-model="selectedEjsVarPath"
                        class="st-cw-select"
                        style="flex: 1 1 auto; font-size: 12px;"
                      >
                        <option value="">-- 使用片段默认路径（或选择已知变量路径替换）--</option>
                        <option v-for="p in knownSchemaPaths" :key="p" :value="p">
                          stat_data.{{ p }}
                        </option>
                      </select>
                    </div>
                    <div class="st-cw-chip-row">
                      <button
                        v-for="snip in WORLDBOOK_EJS_SNIPPETS"
                        :key="snip.id"
                        type="button"
                        class="st-cw-btn st-cw-btn--sm"
                        :title="snip.description"
                        @click="insertEjsSnippet(snip.build)"
                      >
                        + {{ snip.label }}
                      </button>
                    </div>
                  </details>
                </div>
              </div>
          </div>

          <WorldbookTopologyPane v-if="topology && store.boundAsset.value.primaryWorldbookStatus === 'loaded'"
            :store="store" :asset="store.boundAsset.value" @edit="openWorldbookEntry" @diff="emit('open-diff')" />
          <template v-else-if="store.boundAsset.value.primaryWorldbookStatus === 'loaded'">
            <article v-for="entry in filteredWorldbookEntries" :key="entry.uid" class="st-cw-card">
              <div class="st-cw-card-head">
                <div>
                  <div class="st-cw-card-title">
                    <span class="st-cw-mono-hint">#{{ entry.uid }}</span>
                    {{ entry.comment || '未命名条目' }}
                  </div>
                  <div class="st-cw-card-badges" style="margin-top: 4px;">
                    <span
                      class="st-cw-badge"
                      :class="entry.constant ? 'st-cw-badge--accent' : 'st-cw-badge--success'"
                    >
                      {{ entry.constant ? '🔵 蓝灯常驻' : '🟢 绿灯关键词' }}
                    </span>
                    <span v-if="entry.disable" class="st-cw-badge st-cw-badge--danger">已禁用</span>
                    <span class="st-cw-badge">
                      {{ WORLDBOOK_POSITION_LABELS[entry.position] ?? `pos=${entry.position}` }}{{ entry.position === 4 ? `@D${entry.depth}` : '' }}
                    </span>
                    <span class="st-cw-badge">顺序 {{ entry.order }}</span>
                    <span class="st-cw-badge">{{ (entry.content ?? '').length }} 字</span>
                  </div>
                  <div v-if="entry.key?.length" class="st-cw-card-desc" style="margin-top: 4px;">
                    关键词：{{ entry.key.join(', ') }}
                  </div>
                </div>

                <div class="st-cw-toolbar-row">
                  <button type="button" class="st-cw-btn st-cw-btn--sm" @click="requestEditWorldbookEntry(entry)">
                    编辑
                  </button>
                  <button
                    type="button"
                    class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
                    :disabled="store.isWritingAsset.value"
                    @click="deleteWorldbookEntry(entry)"
                  >
                    删除
                  </button>
                </div>
              </div>
            </article>
          </template>
        </template>

        <!-- ==================== SUB-TAB 3: CARD-SCOPED REGEX ==================== -->
        <template v-else-if="activeSubTab === 'regex' && store.boundAsset.value">
          <div class="st-cw-card">
            <div class="st-cw-toolbar-row" style="justify-content: space-between;">
              <div>
                <strong>卡级局部正则 ({{ cardRegexList.length }})</strong>
                <div class="st-cw-card-desc">
                  仅读写当前卡内嵌 <code>data.extensions.regex_scripts</code>，不触碰全局或预设正则。
                </div>
              </div>
              <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--primary" @click="startCreateRegex">
                + 新建局部正则
              </button>
            </div>

            <div
              v-if="store.boundCardHasRegex.value && !store.boundCardRegexAuthorized.value"
              class="st-cw-banner st-cw-banner--warn"
            >
              <span>此角色卡的局部正则尚未获酒馆授权，前台游玩时不会生效。</span>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                @click="store.authorizeCardRegex(store.boundAsset.value.avatar)"
              >
                一键授权运行
              </button>
            </div>
          </div>

          <div v-if="editingRegexId !== null" class="st-cw-card st-cw-card--active">
            <div class="st-cw-toolbar-row" style="justify-content: space-between;">
              <strong>{{ editingRegexId === 'new' ? '新建卡级局部正则' : `编辑正则 (${editingRegexId})` }}</strong>
              <div class="st-cw-toolbar-row">
                <button type="button" class="st-cw-btn st-cw-btn--sm" @click="editingRegexId = null">
                  取消
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                  :disabled="Boolean(rxFindValidationError) || store.isWritingAsset.value"
                  @click="saveRegex"
                >
                  保存正则
                </button>
              </div>
            </div>

            <div class="st-cw-form-grid">
              <div class="st-cw-field st-cw-field--full">
                <label>名称 (scriptName)</label>
                <input v-model="rxDraft.scriptName" class="st-cw-input" type="text" />
              </div>
              <div class="st-cw-field st-cw-field--full">
                <label>查找正则 (findRegex)</label>
                <input v-model="rxDraft.findRegex" class="st-cw-input" type="text" placeholder="/pattern/gs" />
                <span v-if="rxFindValidationError" style="font-size: 12px; color: var(--st-cw-danger);">
                  {{ rxFindValidationError }}
                </span>
              </div>
              <div class="st-cw-field st-cw-field--full">
                <label>替换内容 (replaceString)</label>
                <textarea v-model="rxDraft.replaceString" class="st-cw-textarea" rows="3" />
              </div>
              <div class="st-cw-field st-cw-field--full">
                <label>作用范围 (placement)</label>
                <div class="st-cw-toolbar-row">
                  <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
                    <input type="checkbox" class="st-cw-checkbox" :checked="rxDraft.placement.includes(1)" @change="toggleRegexPlacement(1)" />
                    用户输入
                  </label>
                  <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
                    <input type="checkbox" class="st-cw-checkbox" :checked="rxDraft.placement.includes(2)" @change="toggleRegexPlacement(2)" />
                    AI 输出
                  </label>
                  <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
                    <input type="checkbox" class="st-cw-checkbox" :checked="rxDraft.placement.includes(5)" @change="toggleRegexPlacement(5)" />
                    世界书
                  </label>
                  <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
                    <input type="checkbox" class="st-cw-checkbox" :checked="rxDraft.placement.includes(6)" @change="toggleRegexPlacement(6)" />
                    思维链
                  </label>
                </div>
              </div>
              <div class="st-cw-field st-cw-field--full">
                <div class="st-cw-toolbar-row">
                  <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
                    <input v-model="rxDraft.markdownOnly" type="checkbox" class="st-cw-checkbox" />
                    仅影响显示 (markdownOnly)
                  </label>
                  <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
                    <input v-model="rxDraft.promptOnly" type="checkbox" class="st-cw-checkbox" />
                    仅影响提示词 (promptOnly)
                  </label>
                  <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
                    <input v-model="rxDraft.runOnEdit" type="checkbox" class="st-cw-checkbox" />
                    编辑时运行
                  </label>
                  <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
                    <input v-model="rxDraft.disabled" type="checkbox" class="st-cw-checkbox" />
                    禁用
                  </label>
                </div>
              </div>
            </div>
          </div>

          <article v-for="rx in cardRegexList" :key="rx.id" class="st-cw-card">
            <div class="st-cw-card-head">
              <div>
                <div class="st-cw-card-title">{{ rx.scriptName || '未命名正则' }}</div>
                <div class="st-cw-card-desc st-cw-mono-hint">{{ rx.findRegex }}</div>
                <div class="st-cw-card-badges" style="margin-top: 4px;">
                  <span class="st-cw-badge">id: {{ rx.id }}</span>
                  <span class="st-cw-badge" :class="rx.disabled ? 'st-cw-badge--danger' : 'st-cw-badge--success'">
                    {{ rx.disabled ? '禁用' : '启用' }}
                  </span>
                  <span v-if="rx.markdownOnly" class="st-cw-badge">仅显示</span>
                  <span v-if="rx.promptOnly" class="st-cw-badge">仅提示词</span>
                </div>
              </div>
              <div class="st-cw-toolbar-row">
                <button type="button" class="st-cw-btn st-cw-btn--sm" @click="startEditRegex(rx)">
                  编辑
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
                  :disabled="store.isWritingAsset.value"
                  @click="deleteRegex(rx)"
                >
                  删除
                </button>
              </div>
            </div>
          </article>
        </template>

        <!-- ==================== SUB-TAB 4: CARD SCRIPTS (PHASE 3 LOSSLESS IO) ==================== -->
        <template v-else-if="activeSubTab === 'scripts' && store.boundAsset.value">
          <div class="st-cw-card">
            <div class="st-cw-toolbar-row" style="justify-content: space-between;">
              <div>
                <strong>卡级酒馆助手脚本 ({{ normalizedScriptsInfo.scripts.length }})</strong>
                <div class="st-cw-card-desc">
                  严格限定当前角色卡 <code>data.extensions.tavern_helper</code>，统一经宿主原生 <code>merge-attributes</code> 无损落盘并校验，绝不触碰全局或预设脚本。
                </div>
              </div>
              <div class="st-cw-toolbar-row">
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm"
                  @click="activeSubTab = 'mvu'"
                >
                  🧬 打开 MVU 工坊
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                  :disabled="store.isWritingAsset.value || store.isGenerating.value"
                  @click="startCreateCardScript"
                >
                  + 新建卡内脚本
                </button>
              </div>
            </div>

            <div class="st-cw-card-badges">
              <span class="st-cw-badge">存储格式：{{ normalizedScriptsInfo.sourceFormat }}</span>
              <span
                v-if="store.boundCardScriptsEnabledStatus.value === 'enabled'"
                class="st-cw-badge st-cw-badge--success"
              >
                酒馆助手已启用该卡脚本（只读检测）
              </span>
              <span
                v-else-if="store.boundCardScriptsEnabledStatus.value === 'disabled'"
                class="st-cw-badge st-cw-badge--warn"
                title="工作台绝不篡改 extensionSettings.tavern_helper；进入该角色聊天时酒馆助手会弹出启用确认，也可在酒馆助手脚本面板开启。"
              >
                酒馆助手尚未启用该卡脚本（进入聊天后自动弹窗或于脚本面板开启）
              </span>
              <span v-else class="st-cw-badge">
                酒馆助手启用态：未知（只读检测）
              </span>
            </div>
          </div>

          <!-- Store-hosted Card Script Editor -->
          <div v-if="editingScriptId !== null" class="st-cw-card st-cw-card--active">
            <div class="st-cw-toolbar-row" style="justify-content: space-between;">
              <strong>
                {{ editingScriptId === 'new' ? '新建卡内脚本' : `编辑卡内脚本 (${editingScriptId})` }}
              </strong>
              <div class="st-cw-toolbar-row">
                <button type="button" class="st-cw-btn st-cw-btn--sm" @click="editingScriptId = null">
                  取消
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                  :disabled="store.isWritingAsset.value || store.isGenerating.value"
                  @click="saveCardScript"
                >
                  {{ store.isWritingAsset.value ? '保存中…' : '保存脚本' }}
                </button>
              </div>
            </div>

            <div class="st-cw-form-grid">
              <div class="st-cw-field">
                <label>脚本名称 (name)</label>
                <input v-model="scriptDraft.name" class="st-cw-input" type="text" placeholder="例如：变量结构" />
              </div>

              <div class="st-cw-field">
                <label>启用状态</label>
                <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
                  <input v-model="scriptDraft.enabled" type="checkbox" class="st-cw-checkbox" />
                  <span>{{ scriptDraft.enabled ? '已启用 (enabled: true)' : '已禁用 (enabled: false)' }}</span>
                </label>
              </div>

              <div class="st-cw-field st-cw-field--full">
                <label>备注说明 (info，选填)</label>
                <input v-model="scriptDraft.info" class="st-cw-input" type="text" placeholder="脚本用途说明" />
              </div>

              <div class="st-cw-field st-cw-field--full">
                <label>脚本正文 (content · {{ scriptDraft.content.length }} 字)</label>
                <textarea
                  v-model="scriptDraft.content"
                  class="st-cw-textarea st-cw-code-textarea"
                  rows="12"
                />
              </div>
            </div>
          </div>

          <div v-if="normalizedScriptsInfo.scripts.length === 0" class="st-cw-empty-state">
            <p>该角色卡未包含卡级酒馆助手脚本。可点击上方「+ 新建卡内脚本」或进入「🧬 MVU (Zod)」生成现代脚本脚手架。</p>
          </div>

          <article v-for="sc in normalizedScriptsInfo.scripts" :key="sc.id" class="st-cw-card">
            <div class="st-cw-card-head">
              <div>
                <div class="st-cw-card-title">
                  {{ sc.folderPath.length > 0 ? `${sc.folderPath.join('/')}/` : '' }}{{ sc.name }}
                </div>
                <div class="st-cw-card-badges" style="margin-top: 4px;">
                  <span class="st-cw-badge">id: {{ sc.id }}</span>
                  <span class="st-cw-badge" :class="sc.enabled ? 'st-cw-badge--success' : 'st-cw-badge--danger'">
                    {{ sc.enabled ? '启用' : '禁用' }}
                  </span>
                  <span class="st-cw-badge">{{ sc.content.length }} 字</span>
                  <span
                    v-if="sc.isProtectedLarge && isScriptLocked(sc)"
                    class="st-cw-badge st-cw-badge--warn"
                    :title="sc.protectedReason"
                  >
                    🔒 受保护大脚本（只读锁定）
                  </span>
                  <span
                    v-else-if="sc.isProtectedLarge"
                    class="st-cw-badge st-cw-badge--danger"
                  >
                    🔓 已在当前会话临时解锁
                  </span>
                </div>
                <div v-if="sc.info" class="st-cw-card-desc" style="margin-top: 4px;">
                  {{ sc.info }}
                </div>
              </div>

              <div class="st-cw-toolbar-row">
                <button
                  v-if="sc.isProtectedLarge"
                  type="button"
                  class="st-cw-btn st-cw-btn--sm"
                  @click="handleToggleScriptUnlock(sc)"
                >
                  {{ isScriptLocked(sc) ? '🔓 解锁编辑' : '🔒 重新锁定' }}
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm"
                  :disabled="isScriptLocked(sc) || store.isWritingAsset.value || store.isGenerating.value"
                  @click="toggleCardScriptEnabled(sc)"
                >
                  {{ sc.enabled ? '禁用' : '启用' }}
                </button>
                <button
                  v-if="canMoveScript(sc, 'up')"
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                  :disabled="store.isWritingAsset.value || store.isGenerating.value"
                  title="上移"
                  @click="moveCardScript(sc, 'up')"
                >
                  ↑
                </button>
                <button
                  v-if="canMoveScript(sc, 'down')"
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                  :disabled="store.isWritingAsset.value || store.isGenerating.value"
                  title="下移"
                  @click="moveCardScript(sc, 'down')"
                >
                  ↓
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm"
                  :disabled="isScriptLocked(sc)"
                  @click="startEditCardScript(sc)"
                >
                  编辑
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
                  :disabled="isScriptLocked(sc) || store.isWritingAsset.value || store.isGenerating.value"
                  @click="deleteCardScript(sc)"
                >
                  删除
                </button>
              </div>
            </div>

            <details style="margin-top: 6px;">
              <summary style="cursor: pointer; font-size: 12px; color: var(--st-cw-text-secondary);">
                查看脚本源码预览
              </summary>
              <pre class="st-cw-preview-item-body" style="margin-top: 6px; max-height: 260px;">{{ sc.content }}</pre>
            </details>
          </article>

          <!-- Card-Level TavernHelper Variables Editor -->
          <div class="st-cw-card">
            <div class="st-cw-toolbar-row" style="justify-content: space-between;">
              <div>
                <strong>卡级初始变量 (tavern_helper.variables)</strong>
                <div class="st-cw-card-desc">
                  支持增删改键值（删除键自动经宿主 <code>UNSET_VALUE</code> 精确移除，不残留旧键）。
                </div>
              </div>
              <button
                v-if="!showVariablesEditor"
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                :disabled="store.isWritingAsset.value || store.isGenerating.value"
                @click="openVariablesEditor"
              >
                编辑 JSON 变量
              </button>
            </div>

            <div v-if="showVariablesEditor" class="st-cw-field" style="margin-top: 6px;">
              <textarea
                v-model="variablesJsonDraft"
                class="st-cw-textarea st-cw-code-textarea"
                rows="8"
              />
              <div v-if="variablesJsonError" class="st-cw-card-desc" style="color: var(--st-cw-danger);">
                {{ variablesJsonError }}
              </div>
              <div class="st-cw-toolbar-row">
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                  :disabled="store.isWritingAsset.value || store.isGenerating.value"
                  @click="saveCardVariablesJson"
                >
                  保存变量修改
                </button>
                <button type="button" class="st-cw-btn st-cw-btn--sm" @click="showVariablesEditor = false">
                  取消
                </button>
              </div>
            </div>

            <pre
              v-else-if="normalizedScriptsInfo.variables && Object.keys(normalizedScriptsInfo.variables).length > 0"
              class="st-cw-preview-item-body"
              style="margin-top: 6px; max-height: 220px;"
            >{{ JSON.stringify(normalizedScriptsInfo.variables, null, 2) }}</pre>
            <p v-else class="st-cw-card-desc">当前无卡级初始变量。</p>
          </div>
        </template>

        <!-- ==================== SUB-TAB 5: SNAPSHOTS & SAVE AS COPY ==================== -->
        <template v-else-if="activeSubTab === 'snapshots'">
          <!-- IndexedDB Multi-Device Hint (§2.5 item 5) -->
          <div v-if="store.storageMode.value === 'indexeddb'" class="st-cw-banner st-cw-banner--warn">
            <span>
              当前使用浏览器 IndexedDB 存储，快照与会话仅存于本机浏览器；如需多设备共享，请在「配置 → 草稿 → 存储与备份」切换为服务端文件存储。
            </span>
          </div>

          <div class="st-cw-card">
            <div class="st-cw-toolbar-row" style="justify-content: space-between;">
              <strong>快照管理与另存副本</strong>
              <span class="st-cw-badge">1 份锁定基线 + 最多 12 份滚动</span>
            </div>

            <div v-if="store.boundAsset.value" class="st-cw-toolbar-row">
              <input
                v-model="manualSnapLabel"
                class="st-cw-input"
                style="flex: 1 1 auto;"
                type="text"
                placeholder="手动快照备注（选填）…"
              />
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                :disabled="store.isWritingAsset.value"
                @click="handleCreateManualSnapshot"
              >
                立即存快照
              </button>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                :disabled="store.isWritingAsset.value"
                @click="openCopyForm(null)"
              >
                当前态另存副本
              </button>
            </div>
          </div>

          <!-- Save-as-Copy Form -->
          <div v-if="showCopyForm" class="st-cw-card st-cw-card--active">
            <strong>
              {{ copyTargetSnapshotId ? '从历史快照另存为新角色卡副本' : '将当前状态另存为新角色卡副本' }}
            </strong>
            <p class="st-cw-card-desc">
              会逐字节复制原 PNG 保留头像（原卡已删时退化为默认头像），并自动创建独立主世界书实现与原卡完全隔离。
            </p>
            <div class="st-cw-form-grid">
              <div class="st-cw-field">
                <label>新角色名称 *</label>
                <input v-model="copyNewName" class="st-cw-input" type="text" />
              </div>
              <div class="st-cw-field">
                <label>新主世界书名称（选填）</label>
                <input v-model="copyWbName" class="st-cw-input" type="text" :placeholder="`${copyNewName.trim() || '新角色'}_WB`" />
              </div>
            </div>
            <label style="display: flex; align-items: center; gap: 6px; font-size: 12px;">
              <input v-model="copySwitchThread" type="checkbox" class="st-cw-checkbox" />
              <span>创建后将当前会话切绑至该新副本</span>
            </label>
            <div class="st-cw-toolbar-row">
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                :disabled="!copyNewName.trim() || store.isWritingAsset.value"
                @click="submitSaveAsCopy"
              >
                {{ store.isWritingAsset.value ? '正在创建副本…' : '确认另存副本' }}
              </button>
              <button type="button" class="st-cw-btn st-cw-btn--sm" @click="showCopyForm = false">
                取消
              </button>
            </div>
          </div>

          <div v-if="snapshotList.length === 0" class="st-cw-empty-state">
            <p>暂无已保存的快照。</p>
          </div>

          <article v-for="snap in snapshotList" :key="snap.id" class="st-cw-card">
            <div class="st-cw-card-head">
              <div>
                <div class="st-cw-card-title">
                  {{ snap.label }}
                  <span v-if="snap.isBaseline" class="st-cw-badge st-cw-badge--accent" style="margin-left: 6px;">
                    🔒 Initial Baseline
                  </span>
                </div>
                <div class="st-cw-card-desc">
                  {{ formatTime(snap.createdAt) }} ·
                  世界书 {{ snap.primaryWorldbookName ? `「${snap.primaryWorldbookName}」(${snap.worldbookEntryCount}条)` : '无' }} ·
                  {{ formatBytes(snap.approxBytes) }} ·
                  <span class="st-cw-mono-hint">#{{ snap.contentHash.slice(0, 8) }}</span>
                </div>
              </div>

              <div class="st-cw-toolbar-row">
                <button
                  v-if="store.boundAsset.value"
                  type="button"
                  class="st-cw-btn st-cw-btn--sm"
                  :disabled="store.isWritingAsset.value"
                  @click="confirmRollbackId = confirmRollbackId === snap.id ? null : snap.id"
                >
                  一键回滚
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm"
                  :disabled="store.isWritingAsset.value"
                  @click="openCopyForm(snap.id)"
                >
                  另存副本
                </button>
                <button
                  v-if="!snap.isBaseline"
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
                  @click="store.deleteRollingSnapshot(snap.id)"
                >
                  删除
                </button>
              </div>
            </div>

            <!-- Rollback Confirmation Banner (§2.4 item 3) -->
            <div
              v-if="confirmRollbackId === snap.id"
              class="st-cw-banner st-cw-banner--warn"
              style="flex-direction: column; align-items: stretch;"
            >
              <span>
                <strong>确认回滚到此快照？</strong>
                将先自动留存当前态快照，再恢复该快照的内容字段、遗留字段、局部正则、卡内脚本与主世界书全量条目（恢复名称与标签，保留头像、收藏及聊天指针）。注意：主世界书将整体恢复，若该世界书被其他角色卡共用也会受影响。
              </span>
              <div class="st-cw-toolbar-row">
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
                  :disabled="store.isWritingAsset.value"
                  @click="handleExecuteRollback(snap.id)"
                >
                  确认执行回滚
                </button>
                <button type="button" class="st-cw-btn st-cw-btn--sm" @click="confirmRollbackId = null">
                  取消
                </button>
              </div>
            </div>
          </article>
        </template>

        <!-- ==================== SUB-TAB 6: MVU (ZOD) STUDIO (LAZY CHUNK) ==================== -->
        <CardAuditPane v-if="activeSubTab === 'audit' && store.boundAsset.value"
          :asset="store.boundAsset.value" :user="store.getHostLiveContext()?.name1" @edit="openWorldbookEntry" />
        <MvuStudioPane
          v-if="hasOpenedMvuPane && store.boundAsset.value"
          v-show="activeSubTab === 'mvu'"
          :store="store"
          @open-diff="emit('open-diff')"
          @open-preview="emit('open-preview')"
          @insert-to-chat="(t) => emit('insert-to-chat', t)"
          @send-to-chat="(t) => emit('send-to-chat', t)"
        />
      </div>
    </template>
  </section>
</template>
