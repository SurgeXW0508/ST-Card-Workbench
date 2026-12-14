<script setup lang="ts">
import { computed, ref } from 'vue';
import type { NormalizedCardScript, StagingDiffItem } from '@/types';
import {
  extractEditableTavernHelperState,
  getTopLevelScriptIds,
  normalizeCardScriptsReadOnly,
} from '@/domain/cardScriptsNormalizer';
import {
  buildIncrementalCardScriptUpdateOp,
  createCardScriptFormState,
  deepClone,
} from '@/domain/diffEngine';
import { generateSafeId } from '@/domain/fingerprint';
import type { WorkbenchStore } from '@/state/workbenchStore';
import ActionMenu, { type ActionMenuItem } from '../shared/ActionMenu.vue';

const props = defineProps<{
  store: WorkbenchStore;
  runManualOps: (
    ops: StagingDiffItem[],
    label: string,
    scope: 'card' | 'worldbook' | 'regex' | 'scripts',
  ) => Promise<boolean>;
}>();

const emit = defineEmits<{
  (e: 'open-mvu'): void;
  (e: 'feedback', payload: { type: 'info' | 'warn' | 'danger'; text: string }): void;
}>();

const draft = props.store.assetEditorDraft;
const showAdvanced = ref(false);
const confirmDeleteScriptId = ref<string | null>(null);

const showVariablesEditor = ref(false);
const variablesJsonDraft = ref('{}');
const variablesJsonError = ref<string | null>(null);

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

const normalizedScriptsInfo = computed(() =>
  props.store.boundAsset.value
    ? normalizeCardScriptsReadOnly(props.store.boundAsset.value.card)
    : { sourceFormat: 'none' as const, scripts: [], variables: null },
);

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
  emit('feedback', {
    type: unlocked ? 'warn' : 'info',
    text: unlocked
      ? `已在当前会话解锁受保护大脚本「${sc.name}」，可进行编辑与提案。关闭工作台后将自动恢复只读锁定。`
      : `已重新锁定大脚本「${sc.name}」为只读保护态。`,
  });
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
    emit('feedback', {
      type: 'warn',
      text: `受保护大脚本「${sc.name}」当前处于只读锁定态（${sc.protectedReason ?? '体积或压缩特征超出阈值'}），请先点击「⋯ → 解锁编辑」后再修改。`,
    });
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
    const ok = await props.runManualOps([item], '新增卡内脚本前', 'scripts');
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
      emit('feedback', { type: 'info', text: '未检测到脚本字段修改。' });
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
    const ok = await props.runManualOps([item], '修改卡内脚本前', 'scripts');
    if (ok) {
      closeScriptEditor();
    }
  }
}

async function toggleCardScriptEnabled(sc: NormalizedCardScript): Promise<void> {
  if (isScriptLocked(sc)) {
    emit('feedback', {
      type: 'warn',
      text: `受保护大脚本「${sc.name}」处于只读锁定态，请先解锁后再启停。`,
    });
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
  await props.runManualOps([item], `${nextEnabled ? '启用' : '禁用'}卡内脚本前`, 'scripts');
}

async function deleteCardScript(sc: NormalizedCardScript): Promise<void> {
  confirmDeleteScriptId.value = null;
  if (isScriptLocked(sc)) {
    emit('feedback', {
      type: 'warn',
      text: `受保护大脚本「${sc.name}」处于只读锁定态，请先解锁后再删除。`,
    });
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
  const ok = await props.runManualOps([item], '删除卡内脚本前', 'scripts');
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
  await props.runManualOps([item], '调整卡内脚本顺序前', 'scripts');
}

function buildScriptMenuItems(sc: NormalizedCardScript): ActionMenuItem[] {
  const locked = isScriptLocked(sc);
  const busy = props.store.isWritingAsset.value || props.store.isGenerating.value;
  const items: ActionMenuItem[] = [];
  if (sc.isProtectedLarge) {
    items.push({
      id: 'unlock',
      label: locked ? '🔓 解锁编辑' : '🔒 重新锁定',
    });
  }
  items.push({
    id: 'toggle',
    label: sc.enabled ? '停用脚本' : '启用脚本',
    disabled: locked || busy,
  });
  if (canMoveScript(sc, 'up')) {
    items.push({ id: 'up', label: '↑ 上移顺序', disabled: busy });
  }
  if (canMoveScript(sc, 'down')) {
    items.push({ id: 'down', label: '↓ 下移顺序', disabled: busy });
  }
  items.push({
    id: 'delete',
    label: '🗑️ 删除脚本',
    danger: true,
    separatorBefore: true,
    disabled: locked || busy,
  });
  return items;
}

function handleScriptMenuSelect(sc: NormalizedCardScript, actionId: string): void {
  if (actionId === 'unlock') {
    handleToggleScriptUnlock(sc);
  } else if (actionId === 'toggle') {
    void toggleCardScriptEnabled(sc);
  } else if (actionId === 'up') {
    void moveCardScript(sc, 'up');
  } else if (actionId === 'down') {
    void moveCardScript(sc, 'down');
  } else if (actionId === 'delete') {
    confirmDeleteScriptId.value = sc.id;
  }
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
    emit('feedback', { type: 'info', text: '未检测到卡级初始变量改动。' });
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
  const ok = await props.runManualOps([item], '保存卡级初始变量前', 'scripts');
  if (ok) {
    showVariablesEditor.value = false;
  }
}
</script>

<template>
  <template v-if="store.boundAsset.value">
    <div class="st-cw-card">
      <div class="st-cw-toolbar-row st-cw-justify-between">
        <div>
          <strong>卡级酒馆助手脚本 ({{ normalizedScriptsInfo.scripts.length }})</strong>
          <div class="st-cw-card-desc">
            仅读写当前角色卡自带脚本，绝不触碰全局或预设脚本。
            <span v-if="showAdvanced" class="st-cw-mono-hint">
              （data.extensions.tavern_helper · 格式 {{ normalizedScriptsInfo.sourceFormat }}）
            </span>
          </div>
        </div>
        <div class="st-cw-toolbar-row">
          <label class="st-cw-advanced-toggle" title="显示脚本 ID、存储格式与内部实现细节">
            <input v-model="showAdvanced" type="checkbox" class="st-cw-checkbox" />
            <span>高级</span>
          </label>
          <button type="button" class="st-cw-btn st-cw-btn--sm" @click="emit('open-mvu')">
            🧬 MVU 工坊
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
        <span
          v-if="store.boundCardScriptsEnabledStatus.value === 'enabled'"
          class="st-cw-badge st-cw-badge--success"
        >
          酒馆助手已启用该卡脚本
        </span>
        <span
          v-else-if="store.boundCardScriptsEnabledStatus.value === 'disabled'"
          class="st-cw-badge st-cw-badge--warn"
          title="进入该角色聊天时酒馆助手会弹出启用确认，也可在酒馆助手脚本面板开启。"
        >
          酒馆助手尚未启用该卡脚本
        </span>
        <span v-else class="st-cw-badge">酒馆助手启用状态：未知</span>
      </div>
    </div>

    <!-- Store-hosted Card Script Editor -->
    <div v-if="editingScriptId !== null" class="st-cw-card st-cw-card--active">
      <div class="st-cw-toolbar-row st-cw-justify-between">
        <strong>
          {{ editingScriptId === 'new' ? '新建卡内脚本' : '编辑卡内脚本' }}
        </strong>
        <div class="st-cw-toolbar-row">
          <span class="st-cw-save-hint">自动快照 · 可回滚</span>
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
          <label title="原始字段名：name">脚本名称</label>
          <input
            v-model="scriptDraft.name"
            class="st-cw-input"
            type="text"
            placeholder="例如：变量结构"
          />
        </div>

        <div class="st-cw-field">
          <label title="原始字段名：enabled">启用状态</label>
          <label class="st-cw-inline-check">
            <input v-model="scriptDraft.enabled" type="checkbox" class="st-cw-checkbox" />
            <span>{{ scriptDraft.enabled ? '已启用' : '已禁用' }}</span>
          </label>
        </div>

        <div class="st-cw-field st-cw-field--full">
          <label title="原始字段名：info">备注说明（选填）</label>
          <input
            v-model="scriptDraft.info"
            class="st-cw-input"
            type="text"
            placeholder="脚本用途说明"
          />
        </div>

        <div class="st-cw-field st-cw-field--full">
          <label title="原始字段名：content">
            脚本正文（{{ scriptDraft.content.length }} 字）
          </label>
          <textarea
            v-model="scriptDraft.content"
            class="st-cw-textarea st-cw-code-textarea"
            rows="12"
          />
        </div>
      </div>
    </div>

    <div v-if="normalizedScriptsInfo.scripts.length === 0" class="st-cw-empty-state">
      <p>
        该角色卡未包含卡级酒馆助手脚本。可点击上方「+ 新建卡内脚本」或进入「🧬 MVU 工坊」生成脚本提案。
      </p>
    </div>

    <article v-for="sc in normalizedScriptsInfo.scripts" :key="sc.id" class="st-cw-card">
      <div class="st-cw-card-head">
        <div>
          <div class="st-cw-card-title">
            {{ sc.folderPath.length > 0 ? `${sc.folderPath.join('/')}/` : '' }}{{ sc.name }}
          </div>
          <div class="st-cw-card-badges st-cw-mt-xs">
            <span v-if="showAdvanced" class="st-cw-badge">ID: {{ sc.id }}</span>
            <span
              class="st-cw-badge"
              :class="sc.enabled ? 'st-cw-badge--success' : 'st-cw-badge--danger'"
            >
              {{ sc.enabled ? '启用' : '禁用' }}
            </span>
            <span class="st-cw-badge">{{ sc.content.length }} 字</span>
            <span
              v-if="sc.isProtectedLarge && isScriptLocked(sc)"
              class="st-cw-badge st-cw-badge--warn"
              :title="sc.protectedReason"
            >
              🔒 受保护大脚本
            </span>
            <span v-else-if="sc.isProtectedLarge" class="st-cw-badge st-cw-badge--danger">
              🔓 已临时解锁
            </span>
          </div>
          <div v-if="sc.info" class="st-cw-card-desc st-cw-mt-xs">{{ sc.info }}</div>
        </div>

        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="isScriptLocked(sc)"
            @click="startEditCardScript(sc)"
          >
            编辑
          </button>
          <ActionMenu
            :items="buildScriptMenuItems(sc)"
            aria-label="脚本更多操作"
            @select="handleScriptMenuSelect(sc, $event)"
          />
        </div>
      </div>

      <div
        v-if="confirmDeleteScriptId === sc.id"
        class="st-cw-banner st-cw-banner--danger st-cw-mt-sm"
      >
        <span>确认删除卡内脚本「{{ sc.name }}」？写入前会自动留存快照。</span>
        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
            :disabled="store.isWritingAsset.value"
            @click="deleteCardScript(sc)"
          >
            确认删除
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="confirmDeleteScriptId = null"
          >
            取消
          </button>
        </div>
      </div>

      <details class="st-cw-mt-sm">
        <summary class="st-cw-details-summary--sm">查看脚本源码预览</summary>
        <pre class="st-cw-preview-item-body st-cw-mt-sm st-cw-max-h-lg">{{ sc.content }}</pre>
      </details>
    </article>

    <!-- Card-Level TavernHelper Variables Editor -->
    <div class="st-cw-card">
      <div class="st-cw-toolbar-row st-cw-justify-between">
        <div>
          <strong title="原始路径：data.extensions.tavern_helper.variables">卡级初始变量</strong>
          <div class="st-cw-card-desc">
            编辑当前角色卡的初始变量键值，支持增删改。
            <span v-if="showAdvanced" class="st-cw-mono-hint">
              （删除键经宿主 UNSET_VALUE 精确移除）
            </span>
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

      <div v-if="showVariablesEditor" class="st-cw-field st-cw-mt-sm">
        <textarea
          v-model="variablesJsonDraft"
          class="st-cw-textarea st-cw-code-textarea"
          rows="8"
        />
        <div v-if="variablesJsonError" class="st-cw-card-desc st-cw-text-danger">
          {{ variablesJsonError }}
        </div>
        <div class="st-cw-toolbar-row">
          <span class="st-cw-save-hint">自动快照 · 可回滚</span>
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
        v-else-if="
          normalizedScriptsInfo.variables && Object.keys(normalizedScriptsInfo.variables).length > 0
        "
        class="st-cw-preview-item-body st-cw-mt-sm st-cw-max-h-md"
      >{{ JSON.stringify(normalizedScriptsInfo.variables, null, 2) }}</pre>
      <p v-else class="st-cw-card-desc">当前无卡级初始变量。</p>
    </div>
  </template>
</template>
