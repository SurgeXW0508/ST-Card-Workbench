<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import type { StagingDiffItem } from '@/types';
import {
  PHASE3_MVU_PACK_ID,
  PHASE3_STUDIO_PACK_ID,
} from '@/domain/builtinPacks';
import { deepClone } from '@/domain/diffEngine';
import { generateSafeId } from '@/domain/fingerprint';
import {
  auditCrossAssetVariablePaths,
  formatAuditFindingsForChat,
  type CrossAssetPathAuditResult,
} from '@/domain/mvuPathAuditor';
import {
  buildLegacyInitVarMigrationOps,
  buildMvuRemoteUrls,
  buildMvuZodScaffoldOps,
  buildSyncInitVarFromSchemaOp,
  fetchLatestMvuCommitShas,
  MVU_CDN_PRESETS,
  resolveCardMvuState,
} from '@/domain/mvuScaffold';
import {
  createDefaultZodField,
  emitMvuZodScript,
  parseMvuZodScript,
  type ParsedMvuZodScript,
  type ZodFieldNode,
} from '@/domain/mvuZodParser';
import type { WorkbenchStore } from '@/state/workbenchStore';
import ZodTreeNodeItem from './ZodTreeNodeItem.vue';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const emit = defineEmits<{
  (e: 'open-diff'): void;
  (e: 'open-preview'): void;
  (e: 'insert-to-chat', text: string): void;
  (e: 'send-to-chat', text: string): void;
}>();

const notice = ref<{ type: 'info' | 'warn' | 'danger'; text: string } | null>(null);

// --- Built-in Phase 3 Prompt Pack Quick Toggles ---

const mvuPack = computed(() =>
  props.store.config.promptPacks.find((p) => p.id === PHASE3_MVU_PACK_ID) ?? null,
);
const studioPack = computed(() =>
  props.store.config.promptPacks.find((p) => p.id === PHASE3_STUDIO_PACK_ID) ?? null,
);

// --- Resolved Card MVU State ---

const mvuState = computed(() => resolveCardMvuState(props.store.boundAsset.value));

const modeBadgeLabel = computed(() => {
  switch (mvuState.value.mode) {
    case 'mvu_zod':
      return '现代 MVU (Zod)';
    case 'legacy_initvar':
      return '旧版 [InitVar]（待迁移）';
    case 'modern_initvar_only':
      return '仅含现代 [InitVar]';
    default:
      return '未配置变量体系';
  }
});

// --- Remote ESM CDN & Optional Commit SHA Lock State ---

const pinnedMvuSha = ref('');
const pinnedZodSha = ref('');
const fetchingShas = ref(false);
const includeWbInScaffold = ref(true);
const includeRegexInScaffold = ref(true);

const cdnHostValue = computed({
  get: () => props.store.mvuCdnPreference.value.cdnHost,
  set: (val: string) => {
    props.store.updateMvuCdnPreference({ cdnHost: val });
  },
});

const customPrefixValue = computed({
  get: () => props.store.mvuCdnPreference.value.customPrefix ?? '',
  set: (val: string) => {
    props.store.updateMvuCdnPreference({ customPrefix: val });
  },
});

const resolvedUrls = computed(() =>
  buildMvuRemoteUrls({
    cdnHost: cdnHostValue.value,
    customPrefix: customPrefixValue.value,
    mvuCommitSha: pinnedMvuSha.value || undefined,
    zodCommitSha: pinnedZodSha.value || undefined,
  }),
);

async function handleFetchAndLockShas(): Promise<void> {
  if (fetchingShas.value) return;
  fetchingShas.value = true;
  notice.value = null;
  try {
    const res = await fetchLatestMvuCommitShas();
    if (res.ok) {
      pinnedMvuSha.value = res.mvuCommitSha;
      pinnedZodSha.value = res.zodCommitSha;
      notice.value = {
        type: 'info',
        text: `已查询并锁定远端最新 Commit：MagVarUpdate@${res.mvuCommitSha.slice(0, 8)} / tavern_resource@${res.zodCommitSha.slice(0, 8)}。`,
      };
    } else {
      notice.value = {
        type: 'warn',
        text: `${res.error}（已保持默认浮动远端路径，可直接正常生成脚手架）`,
      };
    }
  } finally {
    fetchingShas.value = false;
  }
}

function unlockFloatingVersion(): void {
  pinnedMvuSha.value = '';
  pinnedZodSha.value = '';
  notice.value = { type: 'info', text: '已切回默认浮动远端路径（自动跟随官方仓库最新构建）。' };
}

// --- Dual-View Zod Schema Editor (Store-Hosted Draft) ---

const editorViewMode = ref<'tree' | 'code'>('tree');
const parsedDraftMeta = ref<ParsedMvuZodScript | null>(null);
const treeParseError = ref<string | null>(null);
const treeState = reactive<{ root: ZodFieldNode | null }>({ root: null });

function hydrateMvuDraftFromBoundSchema(force = false): void {
  const draft = props.store.assetEditorDraft.mvuSchemaDraft;
  const schemaScript = mvuState.value.schemaScript;
  if (!schemaScript) {
    if (force || !draft.ownerScriptId) {
      draft.ownerScriptId = null;
      draft.initialCode = '';
      draft.draftCode = '';
      draft.baselineScript = null;
    }
    parsedDraftMeta.value = null;
    treeParseError.value = null;
    treeState.root = mvuState.value.activeTree ? deepClone(mvuState.value.activeTree) : null;
    props.store.recomputeHasUnsavedAssetDrafts();
    return;
  }

  const isDirty =
    draft.ownerScriptId === schemaScript.id && draft.draftCode !== draft.initialCode;
  if (force || draft.ownerScriptId !== schemaScript.id || !isDirty) {
    draft.ownerScriptId = schemaScript.id;
    draft.initialCode = schemaScript.content;
    draft.draftCode = schemaScript.content;
    draft.baselineScript = deepClone(schemaScript);
  }
  parseDraftCodeIntoTree();
  props.store.recomputeHasUnsavedAssetDrafts();
}

function parseDraftCodeIntoTree(): void {
  const code = props.store.assetEditorDraft.mvuSchemaDraft.draftCode;
  if (!code.trim()) {
    parsedDraftMeta.value = null;
    treeParseError.value = null;
    treeState.root = null;
    return;
  }
  const parsed = parseMvuZodScript(code);
  if (parsed.ok) {
    parsedDraftMeta.value = parsed;
    treeParseError.value = null;
    treeState.root = deepClone(parsed.root);
  } else {
    parsedDraftMeta.value = null;
    treeParseError.value = parsed.error;
  }
}

watch(
  () => [
    props.store.boundAsset.value?.avatar,
    props.store.boundAsset.value?.cardFingerprint,
    mvuState.value.schemaScript?.id,
    mvuState.value.schemaScript?.content,
    props.store.boundAsset.value?.worldbookFingerprint,
    mvuState.value.initVar.format,
  ],
  () => {
    hydrateMvuDraftFromBoundSchema(false);
  },
  { immediate: true },
);

const isSchemaDraftDirty = computed(() => {
  const d = props.store.assetEditorDraft.mvuSchemaDraft;
  return Boolean(d.ownerScriptId && d.draftCode !== d.initialCode);
});

const hasRawExprNodes = computed(() => {
  const visit = (node: ZodFieldNode | null | undefined): boolean => {
    if (!node) return false;
    if (node.kind === 'raw_expr') return true;
    if (node.children?.some((c) => visit(c))) return true;
    if (visit(node.valueNode)) return true;
    if (visit(node.itemNode)) return true;
    return false;
  };
  return visit(treeState.root);
});

function handleTreeMutated(): void {
  if (!parsedDraftMeta.value || !treeState.root) return;
  const nextCode = emitMvuZodScript(parsedDraftMeta.value, treeState.root);
  props.store.assetEditorDraft.mvuSchemaDraft.draftCode = nextCode;
  const reparsed = parseMvuZodScript(nextCode);
  if (reparsed.ok) {
    parsedDraftMeta.value = reparsed;
    treeParseError.value = null;
  }
  props.store.recomputeHasUnsavedAssetDrafts();
}

function handleCodeInput(val: string): void {
  props.store.assetEditorDraft.mvuSchemaDraft.draftCode = val;
  props.store.recomputeHasUnsavedAssetDrafts();
}

function switchEditorMode(mode: 'tree' | 'code'): void {
  if (mode === 'tree') {
    parseDraftCodeIntoTree();
  }
  editorViewMode.value = mode;
}

function addTopLevelField(): void {
  if (!treeState.root || !parsedDraftMeta.value) return;
  if (!Array.isArray(treeState.root.children)) {
    treeState.root.children = [];
  }
  const existing = new Set(treeState.root.children.map((c) => c.key));
  let idx = treeState.root.children.length + 1;
  let key = `变量${idx}`;
  while (existing.has(key)) {
    idx += 1;
    key = `变量${idx}`;
  }
  treeState.root.children.push(createDefaultZodField(key, 'number'));
  handleTreeMutated();
}

function removeTopLevelField(idx: number): void {
  if (!treeState.root?.children) return;
  treeState.root.children.splice(idx, 1);
  handleTreeMutated();
}

function moveTopLevelField(idx: number, dir: 'up' | 'down'): void {
  if (!treeState.root?.children) return;
  const target = dir === 'up' ? idx - 1 : idx + 1;
  if (target < 0 || target >= treeState.root.children.length) return;
  const [moved] = treeState.root.children.splice(idx, 1);
  treeState.root.children.splice(target, 0, moved);
  handleTreeMutated();
}

async function handleSaveSchemaScript(): Promise<void> {
  const asset = props.store.boundAsset.value;
  const draft = props.store.assetEditorDraft.mvuSchemaDraft;
  if (!asset || !draft.ownerScriptId || !draft.baselineScript) return;
  if (draft.draftCode === draft.initialCode) {
    notice.value = { type: 'info', text: 'Schema 源码未发生变更。' };
    return;
  }

  const now = Date.now();
  const item: StagingDiffItem = {
    id: generateSafeId('manual_mvu'),
    targetAvatar: asset.avatar,
    op: {
      kind: 'card_script_update',
      id: draft.ownerScriptId,
      patch: {},
      contentEdit: { mode: 'full', value: draft.draftCode },
      expectedBefore: { content: draft.baselineScript.content },
    },
    summary: `更新 MVU Schema 脚本「${draft.baselineScript.name}」`,
    selected: true,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  const outcome = await props.store.applyManualAssetOps([item], {
    snapshotLabel: '保存 MVU Schema 脚本前',
  });
  if (outcome.status === 'ok') {
    hydrateMvuDraftFromBoundSchema(true);
    notice.value = { type: 'info', text: 'MVU Schema 脚本已无损落盘并留存写前快照。' };
  } else if (outcome.status === 'conflict') {
    notice.value = {
      type: 'warn',
      text: `保存冲突：${outcome.conflicts.map((c) => c.reason).join('；')}`,
    };
  } else {
    notice.value = { type: 'danger', text: `保存失败：${outcome.error}` };
  }
}

const SCHEMA_DIRTY_SCAFFOLD_GUARD_MSG =
  '下方 Schema 编辑器有未保存修改，请先点击『保存 Schema 修改』或『还原草稿』后再执行脚手架 / 更新远端镜像。';

function hasPendingMvuProposal(): boolean {
  const avatar = props.store.boundAsset.value?.avatar;
  const pending = props.store.stagingDiffItems.value.some(item =>
    item.targetAvatar === avatar && item.id.startsWith('mvu_') && item.status !== 'applied');
  if (pending) notice.value = { type: 'warn', text: '当前卡已有脚手架或迁移提案，请先处理暂存 Diff。' };
  return pending;
}

function handleStageScaffold(): void {
  if (isSchemaDraftDirty.value) {
    notice.value = { type: 'warn', text: SCHEMA_DIRTY_SCAFFOLD_GUARD_MSG };
    return;
  }
  const asset = props.store.boundAsset.value;
  if (!asset || hasPendingMvuProposal()) return;
  const ops = buildMvuZodScaffoldOps(asset, {
    cdnHost: cdnHostValue.value,
    customPrefix: customPrefixValue.value,
    mvuCommitSha: pinnedMvuSha.value || undefined,
    zodCommitSha: pinnedZodSha.value || undefined,
    schemaRoot: treeState.root ? deepClone(treeState.root) : undefined,
    includeWorldbookEntries: includeWbInScaffold.value,
    includeRegexes: includeRegexInScaffold.value,
  });
  if (ops.length === 0) {
    notice.value = {
      type: 'info',
      text: '当前角色卡的 MVU_ZOD 脚手架资产已是最新，无需重复新增。',
    };
    return;
  }
  const staged = props.store.stageDiffItems(ops);
  notice.value = {
    type: 'info',
    text: `已将 ${staged} 项 MVU_ZOD 脚手架提案推入暂存 Diff，可先去预览或审阅后再落盘。`,
  };
}

async function handleApplyScaffoldDirectly(): Promise<void> {
  if (isSchemaDraftDirty.value) {
    notice.value = { type: 'warn', text: SCHEMA_DIRTY_SCAFFOLD_GUARD_MSG };
    return;
  }
  const asset = props.store.boundAsset.value;
  if (!asset || hasPendingMvuProposal()) return;
  const ops = buildMvuZodScaffoldOps(asset, {
    cdnHost: cdnHostValue.value,
    customPrefix: customPrefixValue.value,
    mvuCommitSha: pinnedMvuSha.value || undefined,
    zodCommitSha: pinnedZodSha.value || undefined,
    schemaRoot: treeState.root ? deepClone(treeState.root) : undefined,
    includeWorldbookEntries: includeWbInScaffold.value,
    includeRegexes: includeRegexInScaffold.value,
  });
  if (ops.length === 0) {
    notice.value = { type: 'info', text: '当前角色卡的 MVU_ZOD 脚手架资产已是最新。' };
    return;
  }
  const outcome = await props.store.applyManualAssetOps(ops, {
    snapshotLabel: '一键生成 MVU_ZOD 脚手架前',
  });
  if (outcome.status === 'ok') {
    hydrateMvuDraftFromBoundSchema(true);
    notice.value = {
      type: 'info',
      text: `已成功直写 ${outcome.appliedIds.length} 项 MVU_ZOD 脚手架资产，并已留存写前快照。`,
    };
  } else if (outcome.status === 'conflict') {
    notice.value = {
      type: 'warn',
      text: `写入冲突：${outcome.conflicts.map((c) => c.reason).join('；')}`,
    };
  } else {
    notice.value = { type: 'danger', text: `脚手架写入失败：${outcome.error}` };
  }
}

function handleStageLegacyMigration(): void {
  const asset = props.store.boundAsset.value;
  if (!asset || hasPendingMvuProposal()) return;
  const res = buildLegacyInitVarMigrationOps(
    asset,
    props.store.mvuCdnPreference.value,
    {
      mvuCommitSha: pinnedMvuSha.value || undefined,
      zodCommitSha: pinnedZodSha.value || undefined,
    },
  );
  if (!res.ok) {
    notice.value = { type: 'danger', text: res.error };
    return;
  }
  const count = props.store.stageDiffItems(res.items);
  notice.value = {
    type: 'info',
    text: `已提取 ${res.migratedFieldCount} 条旧变量路径，生成 ${count} 项 MVU_ZOD 迁移提案推入暂存 Diff。`,
  };
}

function handleAskAiMigrate(): void {
  const msg =
    '当前角色卡使用旧版 `[InitVar]` 变量格式。请帮我梳理现有变量路径，完整迁移为现代 MVU (Zod) 架构（保留全部变量键名与语义，补齐 `registerMvuSchema(Schema)`、干净 YAML `[InitVar]`、变量状态列表、更新规则与 JSONPatch 输出格式与状态栏正则），并通过 `<cw_patch>` 提交提案。';
  emit('insert-to-chat', msg);
}

function handleStageSyncInitVar(): void {
  const asset = props.store.boundAsset.value;
  if (!asset || !treeState.root) return;
  const op = buildSyncInitVarFromSchemaOp(asset, treeState.root);
  if (!op) {
    notice.value = {
      type: 'warn',
      text: '当前角色卡尚未绑定主世界书，请先在「主世界书」子栏绑定或新建主世界书。',
    };
    return;
  }
  props.store.stageDiffItems([op]);
  notice.value = {
    type: 'info',
    text: '已生成同步补全 [InitVar] YAML 的提案并推入暂存 Diff。',
  };
}

// --- Zero-Token Cross-Asset Path Auditor (Hot-Path Guarded: never runs while streaming) ---

const auditResult = ref<CrossAssetPathAuditResult | null>(null);

function runPathAudit(): void {
  if (props.store.isGenerating.value) return;
  const asset = props.store.boundAsset.value;
  auditResult.value = auditCrossAssetVariablePaths(asset, treeState.root);
}

watch(
  () => [
    props.store.boundAsset.value?.avatar,
    props.store.boundAsset.value?.cardFingerprint,
    props.store.boundAsset.value?.worldbookFingerprint,
    props.store.assetEditorDraft.mvuSchemaDraft.draftCode,
    props.store.isGenerating.value,
  ],
  ([, , , , generating]) => {
    if (generating) return;
    runPathAudit();
  },
  { immediate: true },
);

const auditErrorCount = computed(
  () => auditResult.value?.findings.filter((f) => f.severity === 'error').length ?? 0,
);
const auditWarnCount = computed(
  () => auditResult.value?.findings.filter((f) => f.severity === 'warning').length ?? 0,
);

function sendAuditToChat(autoSend: boolean): void {
  if (!auditResult.value) return;
  const prompt = formatAuditFindingsForChat(auditResult.value);
  if (autoSend) {
    emit('send-to-chat', prompt);
  } else {
    emit('insert-to-chat', prompt);
  }
}
</script>

<template>
  <div class="st-cw-zod-tree">
    <!-- Top Bar: Built-in Specialized Prompt Pack Toggles & Quick Jumps -->
    <div class="st-cw-card">
      <div class="st-cw-toolbar-row" style="justify-content: space-between;">
        <div class="st-cw-toolbar-row">
          <strong>🧬 MVU (Zod) 工坊</strong>
          <span
            class="st-cw-badge"
            :class="
              mvuState.mode === 'mvu_zod'
                ? 'st-cw-badge--success'
                : mvuState.mode === 'legacy_initvar'
                  ? 'st-cw-badge--warn'
                  : ''
            "
          >
            {{ modeBadgeLabel }}
          </span>
        </div>

        <div class="st-cw-toolbar-row">
          <button type="button" class="st-cw-btn st-cw-btn--sm" @click="emit('open-preview')">
            👁️ 沙盒预览
          </button>
          <button type="button" class="st-cw-btn st-cw-btn--sm" @click="emit('open-diff')">
            ⚖️ 暂存 Diff ({{ store.pendingDiffCount.value }})
          </button>
        </div>
      </div>

      <div class="st-cw-chip-row">
        <button
          v-if="mvuPack"
          type="button"
          class="st-cw-pack-chip"
          :class="{ 'st-cw-pack-chip--on': mvuPack.enabled }"
          @click="store.togglePackEnabled(mvuPack.id)"
        >
          <span>{{ mvuPack.enabled ? '✓' : '○' }}</span>
          <span>插槽：{{ mvuPack.name }}</span>
        </button>
        <button
          v-if="studioPack"
          type="button"
          class="st-cw-pack-chip"
          :class="{ 'st-cw-pack-chip--on': studioPack.enabled }"
          @click="store.togglePackEnabled(studioPack.id)"
        >
          <span>{{ studioPack.enabled ? '✓' : '○' }}</span>
          <span>插槽：{{ studioPack.name }}</span>
        </button>
      </div>
    </div>

    <div v-if="notice" class="st-cw-banner" :class="`st-cw-banner--${notice.type}`">
      <span>{{ notice.text }}</span>
      <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost" @click="notice = null">
        ✕
      </button>
    </div>

    <!-- Legacy [InitVar] Migration Banner -->
    <div
      v-if="mvuState.mode === 'legacy_initvar' || mvuState.mode === 'modern_initvar_only'"
      class="st-cw-banner st-cw-banner--warn"
      style="flex-direction: column; align-items: stretch;"
    >
      <div>
        <strong>
          {{
            mvuState.mode === 'legacy_initvar'
              ? '检测到旧版 [InitVar] 变量结构（含二元数组或 $meta 标记）：'
              : '检测到主世界书 [InitVar]，但缺少现代 MVU_ZOD 脚本：'
          }}
        </strong>
        已只读提取出变量树供下方路径体检与沙盒 Mock 使用。推荐升级为现代 <code>MVU_ZOD</code> 架构以获得强类型校验与自动补全。
      </div>
      <div class="st-cw-toolbar-row">
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
          :disabled="store.isGenerating.value || store.isWritingAsset.value"
          @click="handleStageLegacyMigration"
        >
          一键生成升级迁移为 MVU_ZOD 提案
        </button>
        <button type="button" class="st-cw-btn st-cw-btn--sm" @click="handleAskAiMigrate">
          让 AI 协助迁移
        </button>
      </div>
    </div>

    <!-- Official Remote-ESM MVU_ZOD Scaffold Card -->
    <div class="st-cw-card">
      <div class="st-cw-toolbar-row" style="justify-content: space-between;">
        <strong>🚀 官方远端 ESM 脚手架（零内置第三方产物）</strong>
        <span class="st-cw-badge" :class="resolvedUrls.pinned ? 'st-cw-badge--accent' : 'st-cw-badge--success'">
          {{ resolvedUrls.pinned ? '已锁定 Commit SHA' : '浮动跟随官方最新' }}
        </span>
      </div>
      <p class="st-cw-card-desc">
        配齐 <code>MVU</code> 加载器、<code>registerMvuSchema(Schema)</code>、主世界书 <code>[InitVar]</code> 与 状态列表、更新规则、<code>JSONPatch</code> 输出格式，以及卡级剥离/状态栏正则。已存在同类职责资产时自动更新而非重复堆叠。
      </p>

      <div class="st-cw-form-grid">
        <div class="st-cw-field">
          <label>jsDelivr 镜像域名</label>
          <select v-model="cdnHostValue" class="st-cw-select">
            <option v-for="host in MVU_CDN_PRESETS" :key="host" :value="host">
              {{ host }}
            </option>
          </select>
        </div>
        <div class="st-cw-field">
          <label>或自定义 CDN 前缀（选填，留空使用左侧镜像）</label>
          <input
            v-model="customPrefixValue"
            class="st-cw-input"
            type="text"
            placeholder="例如：https://fastly.jsdelivr.net/gh"
          />
        </div>
      </div>

      <div class="st-cw-preview-item-body" style="font-size: 11.5px; max-height: 90px;">
        <div>MVU: {{ resolvedUrls.mvuBundleUrl }}</div>
        <div>ZOD: {{ resolvedUrls.mvuZodUtilUrl }}</div>
      </div>

      <div class="st-cw-toolbar-row" style="justify-content: space-between;">
        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="fetchingShas"
            @click="handleFetchAndLockShas"
          >
            {{ fetchingShas ? '正在查询 GitHub…' : '📌 查询并锁定最新 Commit SHA' }}
          </button>
          <button
            v-if="resolvedUrls.pinned"
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            @click="unlockFloatingVersion"
          >
            恢复浮动最新
          </button>
        </div>

        <div class="st-cw-toolbar-row">
          <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
            <input v-model="includeWbInScaffold" type="checkbox" class="st-cw-checkbox" />
            含世界书条目
          </label>
          <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
            <input v-model="includeRegexInScaffold" type="checkbox" class="st-cw-checkbox" />
            含卡级正则
          </label>
        </div>
      </div>

      <div
        v-if="includeWbInScaffold && store.boundAsset.value?.primaryWorldbookStatus !== 'loaded'"
        class="st-cw-card-desc"
        style="color: var(--st-cw-warn);"
      >
        提示：当前卡未绑定主世界书，脚手架将先生成卡级脚本与局部正则；绑定主世界书后再次点击可幂等补齐 现代四条目（保留旧 D1）。
      </div>

      <div
        v-if="isSchemaDraftDirty"
        class="st-cw-banner st-cw-banner--warn"
      >
        <span>{{ SCHEMA_DIRTY_SCAFFOLD_GUARD_MSG }}</span>
      </div>

      <div class="st-cw-toolbar-row">
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
          :disabled="store.isGenerating.value || store.isWritingAsset.value || !store.boundAsset.value || isSchemaDraftDirty"
          @click="handleStageScaffold"
        >
          生成脚手架并推入暂存 Diff
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :disabled="store.isGenerating.value || store.isWritingAsset.value || !store.boundAsset.value || isSchemaDraftDirty"
          @click="handleApplyScaffoldDirectly"
        >
          一键直写脚手架（留存快照）
        </button>
      </div>
    </div>

    <!-- Dual-View Arbitrary-Depth Zod Variable Tree / Source Editor -->
    <div class="st-cw-card">
      <div class="st-cw-toolbar-row" style="justify-content: space-between;">
        <div class="st-cw-toolbar-row">
          <strong>🌳 Zod 变量结构双视图</strong>
          <span v-if="isSchemaDraftDirty" class="st-cw-badge st-cw-badge--warn">有未保存草稿</span>
          <span v-else-if="!mvuState.schemaScript && treeState.root" class="st-cw-badge">只读推断自 [InitVar]</span>
        </div>

        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :class="{ 'st-cw-btn--primary': editorViewMode === 'tree' }"
            @click="switchEditorMode('tree')"
          >
            🌳 变量树
          </button>
          <button
            v-if="mvuState.schemaScript"
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :class="{ 'st-cw-btn--primary': editorViewMode === 'code' }"
            @click="switchEditorMode('code')"
          >
            💻 源码
          </button>
        </div>
      </div>

      <div v-if="!treeState.root && !mvuState.schemaScript" class="st-cw-empty-state" style="padding: 18px 12px;">
        <p>尚未检测到 <code>registerMvuSchema(Schema)</code> 脚本或 <code>[InitVar]</code> 条目。可点击上方「生成脚手架」快速起盘。</p>
      </div>

      <template v-else>
        <div v-if="hasRawExprNodes" class="st-cw-banner st-cw-banner--info">
          <span>部分字段含复杂自定义 Zod 链式表达式，已按单节点保留原源码（标记为 raw），同层其余字段仍可正常树形增删改。</span>
        </div>

        <div v-if="treeParseError && editorViewMode === 'tree'" class="st-cw-banner st-cw-banner--warn">
          <span>{{ treeParseError }} —— 请切换到「💻 源码」视图检查语法。</span>
        </div>

        <!-- Tree View -->
        <div v-if="editorViewMode === 'tree' && treeState.root" class="st-cw-zod-tree">
          <div v-if="mvuState.schemaScript && parsedDraftMeta" class="st-cw-toolbar-row" style="justify-content: space-between;">
            <span class="st-cw-card-desc">支持任意层级嵌套（如 A → B → C, D）实时双向同步至 Schema 源码与沙盒预览。</span>
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="addTopLevelField">
              + 新增顶层变量
            </button>
          </div>

          <ZodTreeNodeItem
            v-for="(child, idx) in treeState.root.children ?? []"
            :key="child.id"
            :node="child"
            :depth="0"
            :index="idx"
            :sibling-count="treeState.root.children?.length ?? 0"
            :readonly="!mvuState.schemaScript || !parsedDraftMeta"
            @change="handleTreeMutated"
            @remove="removeTopLevelField(idx)"
            @move="(dir) => moveTopLevelField(idx, dir)"
          />
        </div>

        <!-- Source Code View -->
        <div v-else-if="editorViewMode === 'code' && mvuState.schemaScript" class="st-cw-field">
          <label>Schema 脚本源码（{{ mvuState.schemaScript.name }}）</label>
          <textarea
            class="st-cw-textarea st-cw-code-textarea"
            rows="14"
            :value="store.assetEditorDraft.mvuSchemaDraft.draftCode"
            @input="handleCodeInput(($event.target as HTMLTextAreaElement).value)"
          />
        </div>

        <!-- Schema Editor Action Bar -->
        <div v-if="mvuState.schemaScript" class="st-cw-toolbar-row" style="justify-content: space-between;">
          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
              :disabled="!isSchemaDraftDirty || store.isWritingAsset.value || store.isGenerating.value"
              @click="handleSaveSchemaScript"
            >
              {{ store.isWritingAsset.value ? '保存中…' : '保存 Schema 修改' }}
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :disabled="!isSchemaDraftDirty"
              @click="hydrateMvuDraftFromBoundSchema(true)"
            >
              还原草稿
            </button>
          </div>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="!treeState.root || store.isGenerating.value"
            @click="handleStageSyncInitVar"
          >
            同步补全 [InitVar]（推入 Diff）
          </button>
        </div>
      </template>
    </div>

    <!-- Zero-Token Cross-Asset Path Consistency Auditor -->
    <div class="st-cw-card">
      <div class="st-cw-toolbar-row" style="justify-content: space-between;">
        <div class="st-cw-toolbar-row">
          <strong>🩺 跨资产变量路径体检（零 Token）</strong>
          <span v-if="auditResult" class="st-cw-badge">
            已定义 {{ auditResult.definedPathCount }} · 引用 {{ auditResult.scannedReferenceCount }}
          </span>
          <span
            v-if="auditResult && auditErrorCount > 0"
            class="st-cw-badge st-cw-badge--danger"
          >
            {{ auditErrorCount }} 处错误
          </span>
          <span
            v-else-if="auditResult && auditWarnCount > 0"
            class="st-cw-badge st-cw-badge--warn"
          >
            {{ auditWarnCount }} 处警告
          </span>
          <span
            v-else-if="auditResult?.schemaAvailable"
            class="st-cw-badge st-cw-badge--success"
          >
            路径一致
          </span>
        </div>

        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="store.isGenerating.value"
            @click="runPathAudit"
          >
            重新体检
          </button>
          <button
            v-if="auditResult && (auditResult.findings.length > 0 || auditResult.ejsErrors.length > 0)"
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="sendAuditToChat(false)"
          >
            填入对话让 AI 修复
          </button>
          <button
            v-if="auditResult && (auditResult.findings.length > 0 || auditResult.ejsErrors.length > 0)"
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="store.isGenerating.value || Boolean(store.boundAssetBlockReason.value)"
            @click="sendAuditToChat(true)"
          >
            直接发给 AI 修复
          </button>
        </div>
      </div>

      <p v-if="!auditResult?.schemaAvailable" class="st-cw-card-desc">
        当前未检测到可用的 Schema 或 [InitVar] 变量树，无法执行静态路径比对。
      </p>

      <div
        v-else-if="auditResult.findings.length === 0 && auditResult.ejsErrors.length === 0"
        class="st-cw-card-desc"
        style="color: var(--st-cw-success);"
      >
        已静态扫描主世界书、卡级局部正则、卡内脚本与 [InitVar]（共 {{ auditResult.scannedReferenceCount }} 处变量引用），未发现未定义死路径或 EJS 语法错误。
      </div>

      <div v-else class="st-cw-audit-list">
        <div
          v-for="(item, idx) in auditResult.findings"
          :key="`f_${idx}`"
          class="st-cw-audit-item"
          :class="
            item.severity === 'error'
              ? 'st-cw-audit-item--error'
              : item.severity === 'warning'
                ? 'st-cw-audit-item--warn'
                : 'st-cw-audit-item--info'
          "
        >
          <div class="st-cw-toolbar-row" style="justify-content: space-between;">
            <span>
              <span class="st-cw-badge">{{ item.sourceLabel }}</span>
              <code style="margin-left: 6px;">{{ item.normalizedPath }}</code>
            </span>
            <span class="st-cw-mono-hint">{{ item.rawReference }}</span>
          </div>
          <div>{{ item.reason }}</div>
          <div v-if="item.suggestions.length > 0" class="st-cw-card-desc">
            建议：{{ item.suggestions.join('、') }}
          </div>
        </div>

        <div
          v-for="(ejsErr, idx) in auditResult.ejsErrors"
          :key="`e_${idx}`"
          class="st-cw-audit-item st-cw-audit-item--warn"
        >
          <div>
            <span class="st-cw-badge">{{ ejsErr.sourceLabel }}</span>
            <span style="margin-left: 6px;">EJS 模板错误：{{ ejsErr.message }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
