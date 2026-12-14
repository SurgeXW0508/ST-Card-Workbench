<script setup lang="ts">
import { computed, ref } from 'vue';
import type {
  PatchOperation,
  StagingDiffItem,
} from '@/types';
import {
  getCardScopedRegexes,
  getCardTextField,
} from '@/domain/cardCatalogBuilder';
import { normalizeCardScriptsReadOnly } from '@/domain/cardScriptsNormalizer';
import {
  applyTextEdit,
  computeDiffShrinkWarning,
  computeParagraphDiff,
  findWorldbookEntryKey,
  type DiffShrinkWarningInfo,
  type ParagraphDiffLine,
} from '@/domain/diffEngine';
import {
  parseHostRegexString,
  splitWorldbookKeywords,
  WORLDBOOK_LOGIC_LABELS,
  WORLDBOOK_POSITION_LABELS,
  WORLDBOOK_ROLE_LABELS,
} from '@/domain/worldbookDefaults';
import type { WorkbenchStore } from '@/state/workbenchStore';

const props = defineProps<{
  store: WorkbenchStore;
  isDualPane?: boolean;
  guardUnsaved?: (action: () => void | Promise<void>) => void;
}>();

const emit = defineEmits<{
  (e: 'open-card-picker'): void;
  (e: 'open-snapshots'): void;
  (e: 'open-preview'): void;
  (e: 'open-audition'): void;
}>();

function runGuarded(action: () => void | Promise<void>): void {
  if (props.guardUnsaved) {
    props.guardUnsaved(action);
  } else {
    void action();
  }
}

const editingDiffId = ref<string | null>(null);
const editTextDraft = ref('');
const editCommentDraft = ref('');
const editKeysDraft = ref('');
const editRegexNameDraft = ref('');
const editRegexFindDraft = ref('');
const editRegexReplaceDraft = ref('');
const editScriptNameDraft = ref('');
const editError = ref<string | null>(null);

const showSaveCopyPrompt = ref(false);
const saveCopyName = ref('');
const saveCopySwitchThread = ref(true);
const actionNotice = ref<{ type: 'info' | 'warn' | 'danger'; text: string } | null>(null);

const items = computed(() => props.store.stagingDiffItems.value);
const selectedPendingCount = computed(
  () => items.value.filter((i) => i.selected && i.status !== 'applied').length,
);

function getCategory(op: PatchOperation): 'card' | 'worldbook' | 'regex' | 'scripts' {
  if (
    op.kind === 'worldbook_add' ||
    op.kind === 'worldbook_update' ||
    op.kind === 'worldbook_delete'
  ) {
    return 'worldbook';
  }
  if (
    op.kind === 'regex_add' ||
    op.kind === 'regex_update' ||
    op.kind === 'regex_delete'
  ) {
    return 'regex';
  }
  if (
    op.kind === 'card_script_add' ||
    op.kind === 'card_script_update' ||
    op.kind === 'card_script_delete' ||
    op.kind === 'card_script_reorder' ||
    op.kind === 'card_variables_patch'
  ) {
    return 'scripts';
  }
  return 'card';
}

const groupedItems = computed(() => {
  const card: StagingDiffItem[] = [];
  const worldbook: StagingDiffItem[] = [];
  const regex: StagingDiffItem[] = [];
  const scripts: StagingDiffItem[] = [];
  for (const item of items.value) {
    const cat = getCategory(item.op);
    if (cat === 'card') card.push(item);
    else if (cat === 'worldbook') worldbook.push(item);
    else if (cat === 'regex') regex.push(item);
    else scripts.push(item);
  }
  return [
    { key: 'card', title: '角色卡与开场白', list: card },
    { key: 'worldbook', title: '主世界书条目', list: worldbook },
    { key: 'regex', title: '卡级局部正则', list: regex },
    { key: 'scripts', title: '卡级脚本与变量', list: scripts },
  ].filter((g) => g.list.length > 0);
});

function getTextDiffPreview(item: StagingDiffItem): {
  before: string;
  after: string;
  lines: ParagraphDiffLine[];
  error?: string;
} | null {
  const op = item.op;
  const asset = props.store.boundAsset.value;

  if (op.kind === 'card_field_update') {
    const before = op.expectedBefore;
    const applied = applyTextEdit(before, op.edit);
    if (!applied.ok) return { before, after: before, lines: [], error: applied.error };
    return { before, after: applied.value, lines: computeParagraphDiff(before, applied.value) };
  }

  if (op.kind === 'greeting_set_main') {
    const before = op.expectedBefore;
    const applied = applyTextEdit(before, op.edit);
    if (!applied.ok) return { before, after: before, lines: [], error: applied.error };
    return { before, after: applied.value, lines: computeParagraphDiff(before, applied.value) };
  }

  if (op.kind === 'greeting_add') {
    return { before: '', after: op.value, lines: computeParagraphDiff('', op.value) };
  }

  if (op.kind === 'greeting_update') {
    const before = op.expectedBefore;
    const applied = applyTextEdit(before, op.edit);
    if (!applied.ok) return { before, after: before, lines: [], error: applied.error };
    return { before, after: applied.value, lines: computeParagraphDiff(before, applied.value) };
  }

  if (op.kind === 'greeting_delete') {
    return {
      before: op.expectedBefore,
      after: '',
      lines: computeParagraphDiff(op.expectedBefore, ''),
    };
  }

  if (op.kind === 'worldbook_add') {
    const content = op.fields.content ?? '';
    return { before: '', after: content, lines: computeParagraphDiff('', content) };
  }

  if (op.kind === 'worldbook_update') {
    const hasContentChange = op.contentEdit !== undefined || typeof op.fields.content === 'string';
    if (!hasContentChange) return null;
    let before = typeof op.expectedBefore.content === 'string' ? op.expectedBefore.content : '';
    if (!before && asset?.worldbook) {
      const key = findWorldbookEntryKey(asset.worldbook, op.uid);
      if (key) before = asset.worldbook.entries[key].content ?? '';
    }
    if (op.contentEdit) {
      const applied = applyTextEdit(before, op.contentEdit);
      if (!applied.ok) return { before, after: before, lines: [], error: applied.error };
      return { before, after: applied.value, lines: computeParagraphDiff(before, applied.value) };
    }
    const after = typeof op.fields.content === 'string' ? op.fields.content : before;
    return { before, after, lines: computeParagraphDiff(before, after) };
  }

  if (op.kind === 'worldbook_delete') {
    const before = op.expectedBefore.content ?? '';
    return { before, after: '', lines: computeParagraphDiff(before, '') };
  }

  if (op.kind === 'card_script_add') {
    const content = op.script.content ?? '';
    return { before: '', after: content, lines: computeParagraphDiff('', content) };
  }

  if (op.kind === 'card_script_update') {
    const hasContentChange = op.contentEdit !== undefined || typeof op.patch.content === 'string';
    if (!hasContentChange) return null;
    let before = typeof op.expectedBefore.content === 'string' ? op.expectedBefore.content : '';
    if (!before && asset) {
      const sc = normalizeCardScriptsReadOnly(asset.card).scripts.find((s) => s.id === op.id);
      if (sc) before = sc.content;
    }
    if (op.contentEdit) {
      const applied = applyTextEdit(before, op.contentEdit);
      if (!applied.ok) return { before, after: before, lines: [], error: applied.error };
      return { before, after: applied.value, lines: computeParagraphDiff(before, applied.value) };
    }
    const after = typeof op.patch.content === 'string' ? op.patch.content : before;
    return { before, after, lines: computeParagraphDiff(before, after) };
  }

  if (op.kind === 'card_script_delete') {
    const before = op.expectedBefore.content ?? '';
    return { before, after: '', lines: computeParagraphDiff(before, '') };
  }

  return null;
}

function getShrinkWarning(item: StagingDiffItem): DiffShrinkWarningInfo | null {
  const op = item.op;
  if (
    op.kind === 'card_field_update' ||
    op.kind === 'greeting_set_main' ||
    op.kind === 'greeting_update' ||
    op.kind === 'worldbook_update' ||
    op.kind === 'card_script_update'
  ) {
    const preview = getTextDiffPreview(item);
    if (!preview || preview.error) return null;
    const res = computeDiffShrinkWarning(preview.before, preview.after);
    return res.isShrunk ? res : null;
  }
  if (op.kind === 'regex_update' && typeof op.patch.replaceString === 'string') {
    const before =
      typeof op.expectedBefore.replaceString === 'string' ? op.expectedBefore.replaceString : '';
    const res = computeDiffShrinkWarning(before, op.patch.replaceString);
    return res.isShrunk ? res : null;
  }
  return null;
}

function formatMetaValue(field: string, value: unknown): string {
  if (value === undefined) return '（未设置）';
  if (value === null) return '默认(null)';
  if (field === 'constant') return value ? '蓝灯常驻' : '绿灯关键词';
  if (field === 'disable' || field === 'disabled') return value ? '禁用' : '启用';
  if (field === 'enabled') return value ? '启用' : '禁用';
  if (field === 'position' && typeof value === 'number') {
    return WORLDBOOK_POSITION_LABELS[value] ?? String(value);
  }
  if (field === 'selectiveLogic' && typeof value === 'number') {
    return WORLDBOOK_LOGIC_LABELS[value] ?? String(value);
  }
  if (field === 'role' && typeof value === 'number') {
    return WORLDBOOK_ROLE_LABELS[value] ?? String(value);
  }
  if (Array.isArray(value)) return value.join(', ') || '（空）';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function getMetadataChanges(item: StagingDiffItem): Array<{ field: string; before: string; after: string }> {
  const op = item.op;
  const rows: Array<{ field: string; before: string; after: string }> = [];

  if (op.kind === 'card_field_update' && op.field === 'depth_prompt' && op.depthPromptMeta) {
    const currentDp = op.expectedDepthPromptMeta ?? props.store.boundAsset.value?.card.data?.extensions?.depth_prompt;
    if (op.depthPromptMeta.depth !== undefined) {
      rows.push({
        field: 'depth_prompt.depth',
        before: formatMetaValue('depth', currentDp?.depth ?? 4),
        after: formatMetaValue('depth', op.depthPromptMeta.depth),
      });
    }
    if (op.depthPromptMeta.role !== undefined) {
      rows.push({
        field: 'depth_prompt.role',
        before: formatMetaValue('role', currentDp?.role ?? 'system'),
        after: formatMetaValue('role', op.depthPromptMeta.role),
      });
    }
  } else if (op.kind === 'worldbook_add') {
    for (const [k, v] of Object.entries(op.fields)) {
      if (k === 'content') continue;
      rows.push({ field: k, before: '（新增）', after: formatMetaValue(k, v) });
    }
  } else if (op.kind === 'worldbook_update') {
    for (const [k, v] of Object.entries(op.fields)) {
      if (k === 'content') continue;
      rows.push({
        field: k,
        before: formatMetaValue(k, op.expectedBefore[k]),
        after: formatMetaValue(k, v),
      });
    }
  } else if (op.kind === 'regex_add') {
    for (const [k, v] of Object.entries(op.script)) {
      rows.push({ field: k, before: '（新增）', after: formatMetaValue(k, v) });
    }
  } else if (op.kind === 'regex_update') {
    for (const [k, v] of Object.entries(op.patch)) {
      rows.push({
        field: k,
        before: formatMetaValue(k, op.expectedBefore[k]),
        after: formatMetaValue(k, v),
      });
    }
  } else if (op.kind === 'regex_delete') {
    rows.push({
      field: 'scriptName',
      before: op.expectedBefore.scriptName ?? op.id,
      after: '（删除）',
    });
    if (op.expectedBefore.findRegex) {
      rows.push({
        field: 'findRegex',
        before: op.expectedBefore.findRegex,
        after: '（删除）',
      });
    }
  } else if (op.kind === 'card_script_add') {
    rows.push({ field: 'name', before: '（新增）', after: op.script.name });
    rows.push({
      field: 'enabled',
      before: '（新增）',
      after: formatMetaValue('enabled', op.script.enabled ?? true),
    });
    if (op.script.info) {
      rows.push({ field: 'info', before: '（新增）', after: op.script.info });
    }
  } else if (op.kind === 'card_script_update') {
    for (const [k, v] of Object.entries(op.patch)) {
      if (k === 'content') continue;
      const beforeVal =
        k === 'name'
          ? op.expectedBefore.name
          : k === 'enabled'
            ? op.expectedBefore.enabled
            : k === 'info'
              ? op.expectedBefore.info
              : undefined;
      rows.push({
        field: k,
        before: formatMetaValue(k, beforeVal),
        after: formatMetaValue(k, v),
      });
    }
  } else if (op.kind === 'card_script_delete') {
    rows.push({
      field: 'script',
      before: op.expectedBefore.name ?? op.id,
      after: '（删除）',
    });
  } else if (op.kind === 'card_script_reorder') {
    rows.push({
      field: 'order',
      before: op.expectedBeforeIds.join(' → '),
      after: op.orderedIds.join(' → '),
    });
  } else if (op.kind === 'card_variables_patch') {
    for (const [k, v] of Object.entries(op.set ?? {})) {
      rows.push({
        field: `var:${k}`,
        before: formatMetaValue(k, op.expectedBefore[k]),
        after: formatMetaValue(k, v),
      });
    }
    for (const k of op.unsetKeys ?? []) {
      rows.push({
        field: `var:${k}`,
        before: formatMetaValue(k, op.expectedBefore[k]),
        after: '（UNSET 删除）',
      });
    }
  }

  return rows;
}

function canInlineTweak(op: PatchOperation): boolean {
  if (op.kind === 'worldbook_add' && op.pendingBinding) return false;
  return (
    op.kind !== 'greeting_delete' &&
    op.kind !== 'worldbook_delete' &&
    op.kind !== 'regex_delete' &&
    op.kind !== 'card_script_delete' &&
    op.kind !== 'card_script_reorder' &&
    op.kind !== 'card_variables_patch'
  );
}

let initialEditComment = '';
let initialEditKeys = '';
let initialEditText = '';
let initialEditRegexName = '';
let initialEditRegexFind = '';
let initialEditRegexReplace = '';
let initialEditScriptName = '';

function startTweak(item: StagingDiffItem): void {
  if (props.store.isGenerating.value) return;
  editError.value = null;
  editingDiffId.value = item.id;
  const op = item.op;

  if (
    op.kind === 'card_field_update' ||
    op.kind === 'greeting_set_main' ||
    op.kind === 'greeting_update'
  ) {
    const applied = applyTextEdit(op.expectedBefore, op.edit);
    editTextDraft.value = applied.ok ? applied.value : op.expectedBefore;
  } else if (op.kind === 'greeting_add') {
    editTextDraft.value = op.value;
  } else if (op.kind === 'worldbook_add') {
    editCommentDraft.value = op.fields.comment ?? '';
    editKeysDraft.value = Array.isArray(op.fields.key) ? op.fields.key.join(', ') : '';
    editTextDraft.value = op.fields.content ?? '';
  } else if (op.kind === 'worldbook_update') {
    const asset = props.store.boundAsset.value;
    const wbKey = asset?.worldbook ? findWorldbookEntryKey(asset.worldbook, op.uid) : null;
    const currentEntry = wbKey && asset?.worldbook ? asset.worldbook.entries[wbKey] : undefined;
    editCommentDraft.value =
      typeof op.fields.comment === 'string'
        ? op.fields.comment
        : typeof op.expectedBefore.comment === 'string'
          ? op.expectedBefore.comment
          : (currentEntry?.comment ?? '');
    const keysSource = Array.isArray(op.fields.key)
      ? op.fields.key
      : Array.isArray(op.expectedBefore.key)
        ? op.expectedBefore.key
        : Array.isArray(currentEntry?.key)
          ? currentEntry.key
          : [];
    editKeysDraft.value = keysSource.join(', ');
    const preview = getTextDiffPreview(item);
    editTextDraft.value = preview ? preview.after : (currentEntry?.content ?? '');
  } else if (op.kind === 'regex_add') {
    editRegexNameDraft.value = op.script.scriptName;
    editRegexFindDraft.value = op.script.findRegex;
    editRegexReplaceDraft.value = op.script.replaceString;
  } else if (op.kind === 'regex_update') {
    const asset = props.store.boundAsset.value;
    const currentRx = asset
      ? getCardScopedRegexes(asset.card).find((r) => r.id === op.id)
      : undefined;
    editRegexNameDraft.value =
      typeof op.patch.scriptName === 'string' ? op.patch.scriptName : (currentRx?.scriptName ?? '');
    editRegexFindDraft.value =
      typeof op.patch.findRegex === 'string' ? op.patch.findRegex : (currentRx?.findRegex ?? '');
    editRegexReplaceDraft.value =
      typeof op.patch.replaceString === 'string'
        ? op.patch.replaceString
        : (currentRx?.replaceString ?? '');
  } else if (op.kind === 'card_script_add') {
    editScriptNameDraft.value = op.script.name;
    editTextDraft.value = op.script.content;
  } else if (op.kind === 'card_script_update') {
    const asset = props.store.boundAsset.value;
    const currentSc = asset
      ? normalizeCardScriptsReadOnly(asset.card).scripts.find((s) => s.id === op.id)
      : undefined;
    editScriptNameDraft.value =
      typeof op.patch.name === 'string'
        ? op.patch.name
        : op.expectedBefore.name ?? currentSc?.name ?? '';
    const preview = getTextDiffPreview(item);
    editTextDraft.value = preview ? preview.after : (currentSc?.content ?? '');
  }

  initialEditComment = editCommentDraft.value;
  initialEditKeys = editKeysDraft.value;
  initialEditText = editTextDraft.value;
  initialEditRegexName = editRegexNameDraft.value;
  initialEditRegexFind = editRegexFindDraft.value;
  initialEditRegexReplace = editRegexReplaceDraft.value;
  initialEditScriptName = editScriptNameDraft.value;
}

function saveTweak(item: StagingDiffItem): void {
  if (props.store.isGenerating.value) return;
  editError.value = null;

  if (
    item.op.kind === 'regex_add' ||
    (item.op.kind === 'regex_update' && editRegexFindDraft.value !== initialEditRegexFind)
  ) {
    if (!editRegexFindDraft.value.trim() || !parseHostRegexString(editRegexFindDraft.value)) {
      editError.value = '查找正则表达式无效，无法被宿主正则引擎解析。';
      return;
    }
  }

  props.store.updateDiffItem(item.id, (clone) => {
    const op = clone.op;
    if (
      op.kind === 'card_field_update' ||
      op.kind === 'greeting_set_main' ||
      op.kind === 'greeting_update'
    ) {
      op.edit = { mode: 'full', value: editTextDraft.value };
    } else if (op.kind === 'greeting_add') {
      op.value = editTextDraft.value;
    } else if (op.kind === 'worldbook_add') {
      op.fields.comment = editCommentDraft.value;
      op.fields.key = splitWorldbookKeywords(editKeysDraft.value);
      op.fields.content = editTextDraft.value;
    } else if (op.kind === 'worldbook_update') {
      const asset = props.store.boundAsset.value;
      const wbKey = asset?.worldbook ? findWorldbookEntryKey(asset.worldbook, op.uid) : null;
      const currentEntry = wbKey && asset?.worldbook ? asset.worldbook.entries[wbKey] : undefined;
      if (editCommentDraft.value !== initialEditComment) {
        if (op.expectedBefore.comment === undefined && currentEntry) {
          op.expectedBefore.comment = currentEntry.comment;
        }
        op.fields.comment = editCommentDraft.value;
      }
      if (editKeysDraft.value !== initialEditKeys) {
        if (op.expectedBefore.key === undefined && currentEntry) {
          op.expectedBefore.key = [...(currentEntry.key ?? [])];
        }
        op.fields.key = splitWorldbookKeywords(editKeysDraft.value);
      }
      if (editTextDraft.value !== initialEditText) {
        if (op.expectedBefore.content === undefined && currentEntry) {
          op.expectedBefore.content = currentEntry.content ?? '';
        }
        op.contentEdit = { mode: 'full', value: editTextDraft.value };
        delete op.fields.content;
      }
    } else if (op.kind === 'regex_add') {
      op.script.scriptName = editRegexNameDraft.value.trim() || op.script.scriptName;
      op.script.findRegex = editRegexFindDraft.value;
      op.script.replaceString = editRegexReplaceDraft.value;
    } else if (op.kind === 'regex_update') {
      if (editRegexNameDraft.value !== initialEditRegexName) {
        op.patch.scriptName = editRegexNameDraft.value.trim();
      }
      if (editRegexFindDraft.value !== initialEditRegexFind) {
        op.patch.findRegex = editRegexFindDraft.value;
      }
      if (editRegexReplaceDraft.value !== initialEditRegexReplace) {
        op.patch.replaceString = editRegexReplaceDraft.value;
      }
    } else if (op.kind === 'card_script_add') {
      op.script.name = editScriptNameDraft.value.trim() || op.script.name;
      op.script.content = editTextDraft.value;
    } else if (op.kind === 'card_script_update') {
      if (editScriptNameDraft.value !== initialEditScriptName) {
        op.patch.name = editScriptNameDraft.value.trim();
      }
      if (editTextDraft.value !== initialEditText) {
        op.contentEdit = { mode: 'full', value: editTextDraft.value };
        delete op.patch.content;
      }
    }
    return clone;
  });

  editingDiffId.value = null;
}

function handleApplySelected(options?: {
  forceOverwriteConflictIds?: string[];
  skipSnapshotOnFailure?: boolean;
}): void {
  runGuarded(async () => {
    actionNotice.value = null;
    const outcome = await props.store.applySelectedStagingDiff(options);
    if (outcome.status === 'ok') {
      actionNotice.value = {
        type: 'info',
        text: `已成功应用 ${outcome.appliedIds.length} 项修改至宿主资产，并已留存写前快照。`,
      };
    }
  });
}

function handleForceOverwriteConflicts(): void {
  const outcome = props.store.lastWriteOutcome.value;
  if (!outcome || outcome.status !== 'conflict') return;
  const conflictIds = outcome.conflicts.map((c) => c.diffId);
  handleApplySelected({ forceOverwriteConflictIds: conflictIds });
}

function handleSkipSnapshotAndApply(): void {
  handleApplySelected({ skipSnapshotOnFailure: true });
}

function handleRefreshLatest(): void {
  runGuarded(async () => {
    await props.store.refreshLatestState();
  });
}

function handleRollbackPartialFailure(snapshotId: string): void {
  runGuarded(async () => {
    actionNotice.value = null;
    const res = await props.store.rollbackToSnapshot(snapshotId);
    if (res.status === 'ok') {
      actionNotice.value = {
        type: 'info',
        text: '已回滚至写前快照，角色卡与主世界书已恢复一致。',
      };
    }
  });
}

function openSaveCopyForm(): void {
  const baseName = props.store.boundAsset.value
    ? getCardTextField(props.store.boundAsset.value.card, 'name') ||
      props.store.boundAsset.value.avatar
    : '新副本';
  saveCopyName.value = `${baseName}_副本`;
  showSaveCopyPrompt.value = true;
}

function submitSaveAsCopy(): void {
  const trimmedName = saveCopyName.value.trim();
  if (!trimmedName) return;
  const shouldSwitch = saveCopySwitchThread.value;
  const execute = async () => {
    const res = await props.store.saveAsNewCardCopy({
      newName: trimmedName,
      switchThreadToCopy: shouldSwitch,
    });
    if (res.ok) {
      showSaveCopyPrompt.value = false;
      props.store.clearLastWriteOutcome();
      actionNotice.value = {
        type: 'info',
        text: `已另存为新角色卡副本「${res.newAvatar}」${res.newWorldbookName ? `（独立主世界书：${res.newWorldbookName}）` : ''}。`,
      };
    } else {
      actionNotice.value = { type: 'danger', text: `另存副本失败：${res.error}` };
    }
  };
  if (shouldSwitch) {
    runGuarded(execute);
  } else {
    void execute();
  }
}

function getKindLabel(op: PatchOperation): string {
  switch (op.kind) {
    case 'card_field_update':
      return `字段:${op.field}`;
    case 'greeting_set_main':
      return '主开场白';
    case 'greeting_add':
      return '新增开场白';
    case 'greeting_update':
      return `开场白 #${op.index}`;
    case 'greeting_delete':
      return `删除开场白 #${op.index}`;
    case 'worldbook_add':
      return '新增条目';
    case 'worldbook_update':
      return `世界书 uid=${op.uid}`;
    case 'worldbook_delete':
      return `删除 uid=${op.uid}`;
    case 'regex_add':
      return '新增正则';
    case 'regex_update':
      return '修改正则';
    case 'regex_delete':
      return '删除正则';
    case 'card_script_add':
      return '新增卡内脚本';
    case 'card_script_update':
      return '修改卡内脚本';
    case 'card_script_delete':
      return '删除卡内脚本';
    case 'card_script_reorder':
      return '排序卡内脚本';
    case 'card_variables_patch':
      return '卡级初始变量';
  }
}
</script>

<template>
  <section class="st-cw-panel">
    <div class="st-cw-panel-toolbar">
      <div class="st-cw-toolbar-row" style="justify-content: space-between;">
        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            :disabled="
              selectedPendingCount === 0 ||
              store.isWritingAsset.value ||
              store.isGenerating.value ||
              !store.boundAsset.value
            "
            @click="handleApplySelected()"
          >
            {{ store.isWritingAsset.value ? '正在落盘…' : `✓ 应用选中项 (${selectedPendingCount})` }}
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="items.length === 0 || store.isGenerating.value"
            @click="store.setAllDiffItemsSelected(true)"
          >
            全选
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            :disabled="items.length === 0 || store.isGenerating.value"
            @click="store.setAllDiffItemsSelected(false)"
          >
            取消全选
          </button>
        </div>

        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="!store.boundAsset.value"
            title="在隔离沙盒中叠加当前已勾选提案即时预览，无需先落盘"
            @click="emit('open-preview')"
          >
            👁️ 叠加待审提案预览
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            :disabled="items.length === 0 || store.isGenerating.value"
            @click="store.clearStagingDiff(true)"
          >
            清理已应用
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
            :disabled="items.length === 0 || store.isGenerating.value"
            @click="store.clearStagingDiff(false)"
          >
            清空队列
          </button>
        </div>
      </div>

      <div v-if="actionNotice" class="st-cw-banner" :class="`st-cw-banner--${actionNotice.type}`">
        <span>{{ actionNotice.text }}</span>
        <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost" @click="actionNotice = null">
          ✕
        </button>
      </div>

      <!-- Conflict Banner with 3 Required Exits (§2.2 item 3 + P1-2 unconfirmed read-back) -->
      <div
        v-if="store.lastWriteOutcome.value?.status === 'conflict'"
        class="st-cw-banner st-cw-banner--warn"
        style="flex-direction: column; align-items: stretch;"
      >
        <div>
          <strong>以下修改需要核对，确认前请勿重复写入。</strong>
          <ul class="st-cw-conflict-list">
            <li v-for="c in store.lastWriteOutcome.value.conflicts" :key="c.diffId">
              <strong>{{ c.summary }}</strong>：{{ c.reason }}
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
            @click="openSaveCopyForm"
          >
            2. 另存为新角色卡副本
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
            :disabled="store.isWritingAsset.value || store.isGenerating.value"
            v-if="!store.lastWriteOutcome.value.conflicts.some(c => c.pendingBinding)"
            @click="handleForceOverwriteConflicts"
          >
            3. 仅对冲突项确认强制覆盖
          </button>
        </div>
      </div>

      <!-- Snapshot Failure Banner with explicit override (§2.4 item 2) -->
      <div
        v-else-if="store.lastWriteOutcome.value?.status === 'snapshot_failed'"
        class="st-cw-banner st-cw-banner--danger"
        style="flex-direction: column; align-items: stretch;"
      >
        <span>写前快照保存失败，已中止写入：{{ store.lastWriteOutcome.value.error }}</span>
        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
            :disabled="store.isWritingAsset.value || store.isGenerating.value"
            @click="handleSkipSnapshotAndApply"
          >
            不留快照继续写入
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="store.clearLastWriteOutcome()"
          >
            取消
          </button>
        </div>
      </div>

      <!-- Partial Failure Banner (§2.2 item 4) -->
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
            @click="handleRollbackPartialFailure(store.lastWriteOutcome.value.preWriteSnapshotId!)"
          >
            一键回滚至写前快照
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="emit('open-snapshots')"
          >
            查看快照列表
          </button>
        </div>
      </div>

      <!-- Generic Error -->
      <div
        v-else-if="
          store.lastWriteOutcome.value?.status === 'error' ||
          store.lastWriteOutcome.value?.status === 'card_missing'
        "
        class="st-cw-banner st-cw-banner--danger"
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

      <!-- Inline Save-as-Copy Form -->
      <div v-if="showSaveCopyPrompt" class="st-cw-card">
        <strong>另存为新角色卡副本（独立世界书隔离）</strong>
        <input
          v-model="saveCopyName"
          class="st-cw-input"
          type="text"
          placeholder="输入新副本角色名称…"
        />
        <label style="display: flex; align-items: center; gap: 6px; font-size: 12px;">
          <input v-model="saveCopySwitchThread" type="checkbox" class="st-cw-checkbox" />
          <span>创建后将当前会话切绑至新副本</span>
        </label>
        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            :disabled="!saveCopyName.trim() || store.isWritingAsset.value || store.isGenerating.value"
            @click="submitSaveAsCopy"
          >
            确认另存副本
          </button>
          <button type="button" class="st-cw-btn st-cw-btn--sm" @click="showSaveCopyPrompt = false">
            取消
          </button>
        </div>
      </div>
    </div>

    <div class="st-cw-panel-scroll">
      <div v-if="!store.activeThread.value.boundCard" class="st-cw-empty-state">
        <h3>尚未绑定目标角色卡</h3>
        <p style="margin-bottom: 12px;">
          绑定角色卡并切换至「改卡模式」后，AI 输出的 <code>&lt;cw_patch&gt;</code> 提案会集中进入此队列供逐条审阅与勾选落盘。
        </p>
        <button type="button" class="st-cw-btn st-cw-btn--primary" @click="emit('open-card-picker')">
          绑定 / 新建角色卡
        </button>
      </div>

      <div v-else-if="items.length === 0" class="st-cw-empty-state">
        <h3>暂无待审改卡提案</h3>
        <p>
          在左侧输入栏切换为「改卡模式」或点击某条助手消息旁的「整理为改卡提案」，模型生成的结构化修改会先暂存在这里，未经你勾选确认绝不会改动酒馆资产。
        </p>
      </div>

      <template v-else>
        <div v-for="group in groupedItems" :key="group.key" class="st-cw-diff-group">
          <div class="st-cw-diff-group-title">
            <span>{{ group.title }}</span>
            <span class="st-cw-badge">{{ group.list.length }} 项</span>
          </div>

          <article
            v-for="item in group.list"
            :key="item.id"
            class="st-cw-card"
            :class="{
              'st-cw-card--active': item.selected && item.status !== 'applied',
              'st-cw-diff-card--applied': item.status === 'applied',
              'st-cw-diff-card--conflict': item.status === 'conflict',
            }"
          >
            <div class="st-cw-card-head">
              <label class="st-cw-card-title-row" style="cursor: pointer;">
                <input
                  type="checkbox"
                  class="st-cw-checkbox"
                  :checked="item.selected"
                  :disabled="item.status === 'applied' || store.isGenerating.value"
                  @change="store.toggleDiffItemSelected(item.id)"
                />
                <span class="st-cw-card-title">{{ item.summary }}</span>
              </label>

              <div class="st-cw-card-badges">
                <span class="st-cw-badge">{{ getKindLabel(item.op) }}</span>
                <span
                  v-if="getShrinkWarning(item)"
                  class="st-cw-badge st-cw-badge--danger"
                  :title="`更新后正文长度从 ${getShrinkWarning(item)!.beforeChars} 字骤降至 ${getShrinkWarning(item)!.afterChars} 字（占原长 ${getShrinkWarning(item)!.ratioPercent}%），请警惕模型偷懒缩写或丢失细节！`"
                >
                  ⚠️ 字数大幅缩水 ({{ getShrinkWarning(item)!.beforeChars }}→{{ getShrinkWarning(item)!.afterChars }}字, {{ getShrinkWarning(item)!.ratioPercent }}%)
                </span>
                <span v-if="item.status === 'applied'" class="st-cw-badge st-cw-badge--success">
                  已应用
                </span>
                <span v-else-if="item.status === 'conflict'" class="st-cw-badge st-cw-badge--warn">
                  基线已变化
                </span>
                <span v-else class="st-cw-badge st-cw-badge--accent">待审</span>
              </div>
            </div>

            <div v-if="item.status === 'conflict' && item.conflictReason" class="st-cw-banner st-cw-banner--warn">
              <span>{{ item.conflictReason }}</span>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                :disabled="store.isGenerating.value"
                v-if="item.op.kind !== 'worldbook_add' || !item.op.pendingBinding"
                @click="store.rebaselineDiffItem(item.id)"
              >
                按当前基线重新核对
              </button>
            </div>

            <!-- Inline Manual Tweak Form -->
            <div v-if="editingDiffId === item.id" class="st-cw-field" style="gap: 8px;">
              <div v-if="editError" class="st-cw-banner st-cw-banner--danger">
                <span>{{ editError }}</span>
              </div>

              <template v-if="item.op.kind === 'worldbook_add' || item.op.kind === 'worldbook_update'">
                <label>条目标题 (comment)</label>
                <input v-model="editCommentDraft" class="st-cw-input" type="text" />
                <label>主关键词（逗号分隔）</label>
                <input v-model="editKeysDraft" class="st-cw-input" type="text" />
                <label>条目正文 (content)</label>
                <textarea v-model="editTextDraft" class="st-cw-textarea" rows="6" />
              </template>

              <template v-else-if="item.op.kind === 'regex_add' || item.op.kind === 'regex_update'">
                <label>正则名称</label>
                <input v-model="editRegexNameDraft" class="st-cw-input" type="text" />
                <label>查找正则 (findRegex)</label>
                <input v-model="editRegexFindDraft" class="st-cw-input" type="text" />
                <label>替换内容 (replaceString)</label>
                <textarea v-model="editRegexReplaceDraft" class="st-cw-textarea" rows="3" />
              </template>

              <template v-else-if="item.op.kind === 'card_script_add' || item.op.kind === 'card_script_update'">
                <label>脚本名称 (name)</label>
                <input v-model="editScriptNameDraft" class="st-cw-input" type="text" />
                <label>脚本正文 (content)</label>
                <textarea v-model="editTextDraft" class="st-cw-textarea st-cw-code-textarea" rows="8" />
              </template>

              <template v-else>
                <label>修改后正文</label>
                <textarea v-model="editTextDraft" class="st-cw-textarea" rows="6" />
              </template>

              <div class="st-cw-toolbar-row" style="justify-content: flex-end;">
                <button type="button" class="st-cw-btn st-cw-btn--sm" @click="editingDiffId = null">
                  取消
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                  :disabled="store.isGenerating.value"
                  @click="saveTweak(item)"
                >
                  保存微调
                </button>
              </div>
            </div>

            <!-- Diff Preview -->
            <template v-else>
              <table v-if="getMetadataChanges(item).length > 0" class="st-cw-meta-diff">
                <thead>
                  <tr>
                    <th>属性</th>
                    <th>原值</th>
                    <th>改后</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in getMetadataChanges(item)" :key="row.field">
                    <td class="st-cw-mono-hint">{{ row.field }}</td>
                    <td class="st-cw-diff-cell-before">{{ row.before }}</td>
                    <td class="st-cw-diff-cell-after">{{ row.after }}</td>
                  </tr>
                </tbody>
              </table>

              <template v-if="getTextDiffPreview(item)">
                <div
                  v-if="getTextDiffPreview(item)!.error"
                  class="st-cw-banner st-cw-banner--danger"
                >
                  <span>{{ getTextDiffPreview(item)!.error }}</span>
                </div>
                <div v-else class="st-cw-diff-box">
                  <div
                    v-for="(line, lIdx) in getTextDiffPreview(item)!.lines"
                    :key="lIdx"
                    class="st-cw-diff-line"
                    :class="`st-cw-diff-line--${line.type}`"
                  >
                    <template v-if="line.type === 'modified' && line.segments">
                      <span class="st-cw-diff-gutter">~</span>
                      <span class="st-cw-diff-text">
                        <template v-for="(seg, sIdx) in line.segments" :key="sIdx">
                          <del v-if="seg.type === 'del'" class="st-cw-diff-del">{{ seg.text }}</del>
                          <ins v-else-if="seg.type === 'ins'" class="st-cw-diff-ins">{{ seg.text }}</ins>
                          <span v-else>{{ seg.text }}</span>
                        </template>
                      </span>
                    </template>
                    <template v-else-if="line.type === 'del'">
                      <span class="st-cw-diff-gutter">-</span>
                      <span class="st-cw-diff-text">{{ line.beforeText }}</span>
                    </template>
                    <template v-else-if="line.type === 'ins'">
                      <span class="st-cw-diff-gutter">+</span>
                      <span class="st-cw-diff-text">{{ line.afterText }}</span>
                    </template>
                    <template v-else>
                      <span class="st-cw-diff-gutter">&nbsp;</span>
                      <span class="st-cw-diff-text">{{ line.beforeText }}</span>
                    </template>
                  </div>
                </div>
              </template>

              <div class="st-cw-toolbar-row" style="justify-content: flex-end;">
                <button
                  v-if="item.status !== 'applied' && canInlineTweak(item.op)"
                  type="button"
                  class="st-cw-btn st-cw-btn--sm"
                  :disabled="store.isGenerating.value"
                  @click="startTweak(item)"
                >
                  微调内容
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                  :disabled="store.isGenerating.value"
                  @click="store.removeDiffItem(item.id)"
                >
                  移除
                </button>
              </div>
            </template>
          </article>
        </div>
      </template>
    </div>
  </section>
</template>
