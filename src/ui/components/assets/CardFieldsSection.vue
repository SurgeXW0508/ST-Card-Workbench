<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { StagingDiffItem } from '@/types';
import { getCardTextField } from '@/domain/cardCatalogBuilder';
import { generateSafeId } from '@/domain/fingerprint';
import { appendOpeningOverride, openingSetupProposals } from '@/domain/greetingTemplates';
import type { WorkbenchStore } from '@/state/workbenchStore';
import TwoStepConfirm from '../shared/TwoStepConfirm.vue';

const props = defineProps<{
  store: WorkbenchStore;
  cardDisplayName: string;
  isCardDirty: boolean;
  isRxDirty: boolean;
  runManualOps: (
    ops: StagingDiffItem[],
    label: string,
    scope: 'card' | 'worldbook' | 'regex' | 'scripts',
  ) => Promise<boolean>;
}>();

const emit = defineEmits<{
  (e: 'open-diff'): void;
  (e: 'feedback', payload: { type: 'info' | 'warn' | 'danger'; text: string }): void;
}>();

const draft = props.store.assetEditorDraft;
const cardDraft = computed(() => draft.cardDraft);
const showAdvanced = ref(false);

const openingIndex = ref(-1);
const overridePath = ref('');
const overrideValue = ref('');
const openingNote = ref('');

watch(
  () => draft.ownerKey,
  () => {
    openingIndex.value = -1;
    overridePath.value = '';
    overrideValue.value = '';
    openingNote.value = '';
  },
);

const legacyFields = computed(() => {
  const card = props.store.boundAsset.value?.card;
  if (!card) return [];
  const list: Array<{ key: string; label: string; rawKey: string; value: string }> = [];
  const defs = [
    ['personality', '性格设定', 'personality'],
    ['scenario', '场景设定', 'scenario'],
    ['mes_example', '对话示例', 'mes_example'],
    ['system_prompt', '系统提示词', 'system_prompt'],
    ['post_history_instructions', '历史后指令', 'post_history_instructions'],
  ] as const;
  for (const [key, label, rawKey] of defs) {
    const val = getCardTextField(card, key);
    if (val.trim()) list.push({ key, label, rawKey, value: val });
  }
  const dp = card.data?.extensions?.depth_prompt;
  if (dp?.prompt?.trim()) {
    list.push({
      key: 'depth_prompt',
      label: `深度提示词（深度 ${dp.depth ?? 4} · 角色 ${dp.role ?? 'system'}）`,
      rawKey: 'data.extensions.depth_prompt',
      value: dp.prompt,
    });
  }
  const tags = Array.isArray(card.data?.tags)
    ? card.data.tags
    : Array.isArray(card.tags)
      ? card.tags
      : [];
  if (tags.length > 0) {
    list.push({ key: 'tags', label: '标签', rawKey: 'data.tags', value: tags.join(', ') });
  }
  return list;
});

function syncCardDraftFromAsset(): void {
  props.store.resetCardSubEditorDraft();
}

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
      '更新角色描述',
    );
  }
  if (cur.first_mes !== base.first_mes) {
    pushOp(
      {
        kind: 'greeting_set_main',
        edit: { mode: 'full', value: cur.first_mes },
        expectedBefore: base.first_mes,
      },
      '更新主开场白',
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
      '更新创作者',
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
      '更新版本号',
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
      '更新创作者注释',
    );
  }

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

async function handleSaveCard(): Promise<void> {
  const ops = buildCardManualOps();
  if (ops.length === 0) {
    emit('feedback', { type: 'info', text: '没有检测到未保存的改动。' });
    return;
  }
  const ok = await props.runManualOps(ops, '手动编辑角色卡前', 'card');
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

function appendOverride(): void {
  const idx = openingIndex.value;
  const card = cardDraft.value;
  const prev = idx === -1 ? card.first_mes : card.alternate_greetings[idx];
  if (prev === undefined) {
    openingNote.value = '请重新选择开场。';
    return;
  }
  try {
    const next = appendOpeningOverride(prev, overridePath.value.trim(), overrideValue.value);
    if (idx === -1) card.first_mes = next;
    else card.alternate_greetings[idx] = next;
    openingNote.value = '已追加到开场草稿，请核对后保存。';
  } catch (error) {
    openingNote.value = error instanceof Error ? error.message : String(error);
  }
}

function stageOpening(): void {
  const asset = props.store.boundAsset.value;
  if (!asset) return;
  if (props.isCardDirty || props.isRxDirty) {
    openingNote.value = '请先保存或取消当前角色卡/正则草稿后再生成开局提案。';
    return;
  }
  const items = openingSetupProposals(asset, props.store.stagingDiffItems.value);
  if (!items.length) {
    openingNote.value = '开场与配套正则已存在或已在提案队列中。';
    return;
  }
  if (props.store.stageDiffItems(items)) {
    emit('open-diff');
  }
}
</script>

<template>
  <template v-if="store.boundAsset.value">
    <div class="st-cw-card">
      <div class="st-cw-toolbar-row st-cw-justify-between">
        <div>
          <strong>{{ cardDisplayName }}</strong>
          <div class="st-cw-card-desc">
            <span v-if="showAdvanced" class="st-cw-mono-hint" title="服务端角色卡文件名">
              {{ store.boundAsset.value.avatar }} ·
            </span>
            已有卡改名请在酒馆原生界面操作（工作台自动跟随）
          </div>
        </div>
        <div class="st-cw-toolbar-row">
          <label
            class="st-cw-advanced-toggle"
            title="展开角色卡服务端文件名，以及只读展示的性格、场景、示例对话、系统提示词等遗留/扩展字段"
          >
            <input v-model="showAdvanced" type="checkbox" class="st-cw-checkbox" />
            <span>扩展与遗留字段</span>
          </label>
          <span class="st-cw-save-hint">自动快照 · 可回滚</span>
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
          <label title="原始字段名：creator">创作者</label>
          <input v-model="cardDraft.creator" class="st-cw-input" type="text" />
        </div>
        <div class="st-cw-field">
          <label title="原始字段名：character_version">版本号</label>
          <input v-model="cardDraft.character_version" class="st-cw-input" type="text" />
        </div>
        <div class="st-cw-field st-cw-field--full">
          <label title="原始字段名：description">
            角色描述（{{ cardDraft.description.length }} 字）
          </label>
          <textarea v-model="cardDraft.description" class="st-cw-textarea" rows="8" />
        </div>
        <div class="st-cw-field st-cw-field--full">
          <label title="原始字段名：first_mes">
            主开场白（{{ cardDraft.first_mes.length }} 字）
          </label>
          <textarea v-model="cardDraft.first_mes" class="st-cw-textarea" rows="6" />
        </div>
        <div class="st-cw-field st-cw-field--full">
          <label title="原始字段名：creator_notes">创作者注释</label>
          <textarea v-model="cardDraft.creator_notes" class="st-cw-textarea" rows="3" />
        </div>
      </div>
    </div>

    <details class="st-cw-card st-cw-opening-tools">
      <summary class="st-cw-details-summary">开场扩展工具（多开场初始变量 / 开局定制表单）</summary>

      <div class="st-cw-opening-subblock">
        <div class="st-cw-toolbar-row st-cw-justify-between">
          <strong class="st-cw-text-xs">多开场差异初始变量（MVU）</strong>
          <span class="st-cw-text-xs st-cw-text-muted">给指定开场追加独立初始值</span>
        </div>
        <div class="st-cw-toolbar-row st-cw-toolbar-row--wrap">
          <select v-model="openingIndex" class="st-cw-select st-cw-select--auto">
            <option :value="-1">主开场</option>
            <option v-for="(_, i) in cardDraft.alternate_greetings" :key="i" :value="i">
              备用开场 {{ i + 1 }}
            </option>
          </select>
          <input
            v-model="overridePath"
            class="st-cw-input st-cw-flex-1"
            placeholder="变量路径，如 /角色/好感度"
            aria-label="初始变量路径"
          />
          <input
            v-model="overrideValue"
            class="st-cw-input st-cw-flex-1"
            placeholder="初始值，如 20"
            aria-label="开场变量值"
          />
          <button type="button" class="st-cw-btn st-cw-btn--sm" @click="appendOverride">
            写入开场草稿
          </button>
        </div>
      </div>

      <div class="st-cw-opening-subblock">
        <div class="st-cw-toolbar-row st-cw-justify-between st-cw-toolbar-row--wrap">
          <div>
            <strong class="st-cw-text-xs">第 0 楼开局定制表单</strong>
            <span class="st-cw-text-xs st-cw-text-muted st-cw-ml-xs">
              玩家开局自选姓名与人称（需酒馆助手）
            </span>
          </div>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="store.isGenerating.value || store.isWritingAsset.value"
            @click="stageOpening"
          >
            生成开局表单提案 →
          </button>
        </div>
      </div>

      <p v-if="openingNote" class="st-cw-card-desc">{{ openingNote }}</p>
    </details>

    <!-- Alternate Greetings -->
    <div class="st-cw-card">
      <div class="st-cw-toolbar-row st-cw-justify-between">
        <div class="st-cw-toolbar-row">
          <strong title="原始字段名：alternate_greetings">
            备用开场白 ({{ cardDraft.alternate_greetings.length }})
          </strong>
          <span class="st-cw-text-xs st-cw-text-muted">第 0 楼可左右切换的多分支开场</span>
        </div>
        <button type="button" class="st-cw-btn st-cw-btn--sm" @click="addAlternateGreeting">
          + 添加备用开场
        </button>
      </div>
      <p v-if="cardDraft.alternate_greetings.length === 0" class="st-cw-card-desc">
        暂无备用开场白。
      </p>
      <div
        v-for="(_, idx) in cardDraft.alternate_greetings"
        :key="idx"
        class="st-cw-capsule-editor-item"
      >
        <div class="st-cw-toolbar-row st-cw-justify-between">
          <span class="st-cw-badge">
            开场白 #{{ idx }} ({{ cardDraft.alternate_greetings[idx].length }} 字)
          </span>
          <TwoStepConfirm
            label="删除"
            confirm-label="确认删除"
            @confirm="removeAlternateGreeting(idx)"
          />
        </div>
        <textarea
          v-model="cardDraft.alternate_greetings[idx]"
          class="st-cw-textarea"
          rows="4"
        />
      </div>
    </div>

    <!-- Read-only Legacy / Advanced Fields (shown when Advanced toggle is ON) -->
    <details v-if="showAdvanced && legacyFields.length > 0" class="st-cw-card">
      <summary class="st-cw-details-summary">
        遗留与高级字段（只读展示，写入时 100% 无损保留 · {{ legacyFields.length }} 项非空）
      </summary>
      <div v-for="lf in legacyFields" :key="lf.key" class="st-cw-field st-cw-mt-sm">
        <label :title="`原始字段名：${lf.rawKey}`">{{ lf.label }}</label>
        <pre class="st-cw-preview-item-body">{{ lf.value }}</pre>
      </div>
    </details>
  </template>
</template>
