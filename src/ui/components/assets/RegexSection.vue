<script setup lang="ts">
import { computed, ref } from 'vue';
import type { RegexScriptData, StagingDiffItem } from '@/types';
import { getCardScopedRegexes } from '@/domain/cardCatalogBuilder';
import {
  buildIncrementalRegexUpdateOp,
  createRegexScriptFormState,
  deepClone,
} from '@/domain/diffEngine';
import { generateSafeId } from '@/domain/fingerprint';
import { parseHostRegexString, REGEX_PLACEMENT } from '@/domain/worldbookDefaults';
import type { WorkbenchStore } from '@/state/workbenchStore';
import TwoStepConfirm from '../shared/TwoStepConfirm.vue';

const props = defineProps<{
  store: WorkbenchStore;
  runManualOps: (
    ops: StagingDiffItem[],
    label: string,
    scope: 'card' | 'worldbook' | 'regex' | 'scripts',
  ) => Promise<boolean>;
}>();

const emit = defineEmits<{
  (e: 'feedback', payload: { type: 'info' | 'warn' | 'danger'; text: string }): void;
}>();

const draft = props.store.assetEditorDraft;
const showAdvanced = ref(false);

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
  return parseHostRegexString(draft.rxDraftForm.findRegex)
    ? null
    : '正则表达式语法无法被宿主引擎解析';
});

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
    emit('feedback', { type: 'danger', text: rxFindValidationError.value });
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
    const ok = await props.runManualOps([item], '新增卡级局部正则前', 'regex');
    if (ok) {
      draft.editingRegexId = null;
      draft.rxBaselineEntry = null;
    }
    return;
  }

  if (typeof draft.editingRegexId === 'string' && draft.rxBaselineEntry) {
    const op = buildIncrementalRegexUpdateOp(
      draft.rxBaselineEntry,
      draft.rxInitialForm,
      draft.rxDraftForm,
    );
    if (!op) {
      emit('feedback', { type: 'info', text: '未检测到任何字段修改。' });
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
    const ok = await props.runManualOps([item], '修改卡级局部正则前', 'regex');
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
  const ok = await props.runManualOps([item], '删除卡级局部正则前', 'regex');
  if (ok && draft.editingRegexId === rx.id) {
    draft.editingRegexId = null;
    draft.rxBaselineEntry = null;
  }
}
</script>

<template>
  <template v-if="store.boundAsset.value">
    <div class="st-cw-card">
      <div class="st-cw-toolbar-row st-cw-justify-between">
        <div>
          <strong>卡级局部正则 ({{ cardRegexList.length }})</strong>
          <div class="st-cw-card-desc">
            仅读写当前角色卡自带的局部正则，不触碰全局或预设正则。
            <span v-if="showAdvanced" class="st-cw-mono-hint">
              （data.extensions.regex_scripts）
            </span>
          </div>
        </div>
        <div class="st-cw-toolbar-row">
          <label class="st-cw-advanced-toggle" title="显示内部正则 ID 与扩展路径">
            <input v-model="showAdvanced" type="checkbox" class="st-cw-checkbox" />
            <span>高级</span>
          </label>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="startCreateRegex"
          >
            + 新建局部正则
          </button>
        </div>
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
      <div class="st-cw-toolbar-row st-cw-justify-between">
        <strong>
          {{ editingRegexId === 'new' ? '新建卡级局部正则' : '编辑局部正则' }}
        </strong>
        <div class="st-cw-toolbar-row">
          <span class="st-cw-save-hint">自动快照 · 可回滚</span>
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
          <label title="原始字段名：scriptName">名称</label>
          <input v-model="rxDraft.scriptName" class="st-cw-input" type="text" />
        </div>
        <div class="st-cw-field st-cw-field--full">
          <label title="原始字段名：findRegex">查找正则</label>
          <input
            v-model="rxDraft.findRegex"
            class="st-cw-input"
            type="text"
            placeholder="/pattern/gs"
          />
          <span v-if="rxFindValidationError" class="st-cw-text-xs st-cw-text-danger">
            {{ rxFindValidationError }}
          </span>
        </div>
        <div class="st-cw-field st-cw-field--full">
          <label title="原始字段名：replaceString">替换内容</label>
          <textarea v-model="rxDraft.replaceString" class="st-cw-textarea" rows="3" />
        </div>
        <div class="st-cw-field st-cw-field--full">
          <label title="原始字段名：placement">作用范围</label>
          <div class="st-cw-toolbar-row st-cw-toolbar-row--wrap">
            <label class="st-cw-inline-check">
              <input
                type="checkbox"
                class="st-cw-checkbox"
                :checked="rxDraft.placement.includes(1)"
                @change="toggleRegexPlacement(1)"
              />
              <span>用户输入</span>
            </label>
            <label class="st-cw-inline-check">
              <input
                type="checkbox"
                class="st-cw-checkbox"
                :checked="rxDraft.placement.includes(2)"
                @change="toggleRegexPlacement(2)"
              />
              <span>AI 输出</span>
            </label>
            <label class="st-cw-inline-check">
              <input
                type="checkbox"
                class="st-cw-checkbox"
                :checked="rxDraft.placement.includes(5)"
                @change="toggleRegexPlacement(5)"
              />
              <span>世界书</span>
            </label>
            <label class="st-cw-inline-check">
              <input
                type="checkbox"
                class="st-cw-checkbox"
                :checked="rxDraft.placement.includes(6)"
                @change="toggleRegexPlacement(6)"
              />
              <span>思维链</span>
            </label>
          </div>
        </div>
        <div class="st-cw-field st-cw-field--full">
          <div class="st-cw-toolbar-row st-cw-toolbar-row--wrap">
            <label class="st-cw-inline-check" title="原始字段名：markdownOnly">
              <input v-model="rxDraft.markdownOnly" type="checkbox" class="st-cw-checkbox" />
              <span>仅影响显示</span>
            </label>
            <label class="st-cw-inline-check" title="原始字段名：promptOnly">
              <input v-model="rxDraft.promptOnly" type="checkbox" class="st-cw-checkbox" />
              <span>仅影响提示词</span>
            </label>
            <label class="st-cw-inline-check" title="原始字段名：runOnEdit">
              <input v-model="rxDraft.runOnEdit" type="checkbox" class="st-cw-checkbox" />
              <span>编辑时运行</span>
            </label>
            <label class="st-cw-inline-check" title="原始字段名：disabled">
              <input v-model="rxDraft.disabled" type="checkbox" class="st-cw-checkbox" />
              <span>禁用</span>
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
          <div class="st-cw-card-badges st-cw-mt-xs">
            <span v-if="showAdvanced" class="st-cw-badge">ID: {{ rx.id }}</span>
            <span
              class="st-cw-badge"
              :class="rx.disabled ? 'st-cw-badge--danger' : 'st-cw-badge--success'"
            >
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
          <TwoStepConfirm
            label="删除"
            confirm-label="确认删除"
            :disabled="store.isWritingAsset.value"
            @confirm="deleteRegex(rx)"
          />
        </div>
      </div>
    </article>
  </template>
</template>
