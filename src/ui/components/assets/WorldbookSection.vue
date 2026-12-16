<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import type { RawWorldbookEntry, StagingDiffItem } from '@/types';
import { getSortedWorldbookEntries } from '@/domain/cardCatalogBuilder';
import { normalizeCardScriptsReadOnly } from '@/domain/cardScriptsNormalizer';
import {
  buildIncrementalWorldbookUpdateOp,
  buildWorldbookAddFieldsFromForm,
  computeWorldbookDeleteEntryFingerprint,
  createWorldbookEntryFormState,
  deepClone,
} from '@/domain/diffEngine';
import { generateSafeId } from '@/domain/fingerprint';
import { parseCardInitVar } from '@/domain/initVarParser';
import { collectSchemaPathIndex, parseMvuZodScript } from '@/domain/mvuZodParser';
import { WORLDBOOK_POSITION_LABELS } from '@/domain/worldbookDefaults';
import type { WorkbenchStore } from '@/state/workbenchStore';
import TwoStepConfirm from '../shared/TwoStepConfirm.vue';
import WorldbookEntryEditor from './WorldbookEntryEditor.vue';

const WorldbookTopologyPane = defineAsyncComponent(() => import('../WorldbookTopologyPane.vue'));

interface GuardUnsavedOptions {
  checkDirty?: () => boolean;
  onDiscard?: () => void;
  message?: string;
}

const props = defineProps<{
  store: WorkbenchStore;
  cardDisplayName: string;
  runGuarded: (action: () => void | Promise<void>, options?: GuardUnsavedOptions) => void;
  runManualOps: (
    ops: StagingDiffItem[],
    label: string,
    scope: 'card' | 'worldbook' | 'regex' | 'scripts',
  ) => Promise<boolean>;
}>();

const emit = defineEmits<{
  (e: 'open-diff'): void;
  (e: 'open-standalone-wb-picker'): void;
  (e: 'feedback', payload: { type: 'info' | 'warn' | 'danger'; text: string }): void;
}>();

const isStandaloneMode = computed(
  () => props.store.threadProfileState.value.bindingKind === 'standalone_worldbook',
);
const standaloneState = computed(() => props.store.standaloneWorldbookAsset.value);
const activeWorldbookName = computed(() =>
  isStandaloneMode.value
    ? (props.store.activeThread.value.boundWorldbookName ?? '')
    : (props.store.boundAsset.value?.primaryWorldbookName ?? ''),
);
const isWorldbookLoaded = computed(() =>
  isStandaloneMode.value
    ? Boolean(standaloneState.value?.status === 'loaded' && standaloneState.value.worldbook)
    : Boolean(props.store.boundAsset.value?.primaryWorldbookStatus === 'loaded'),
);

const draft = props.store.assetEditorDraft;
const topology = ref(false);
const wbSearch = ref('');
const selectedWorldbookToBind = ref('');
const newWorldbookName = ref('');
const showWorldbookSwitcher = ref(false);

watch(
  () => draft.ownerKey,
  () => {
    topology.value = false;
  },
);

function runWorldbookGuarded(action: () => void | Promise<void>): void {
  props.runGuarded(action, {
    checkDirty: () => props.store.isWorldbookDraftDirty(),
    onDiscard: () => props.store.resetWorldbookSubEditorDraft(),
    message:
      '世界书条目编辑器存在未保存修改，继续操作将丢弃当前条目的未落盘草稿（不影响角色卡等其他子编辑器草稿）。是否确认继续？',
  });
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

const hasEmbeddedCharacterBook = computed(() => {
  const cb = props.store.boundAsset.value?.card.data?.character_book;
  return Boolean(
    cb &&
      typeof cb === 'object' &&
      Array.isArray((cb as { entries?: unknown }).entries) &&
      (cb as { entries: unknown[] }).entries.length > 0,
  );
});

const worldbookEntries = computed<RawWorldbookEntry[]>(() => {
  if (isStandaloneMode.value) {
    const wb = standaloneState.value?.status === 'loaded' ? standaloneState.value.worldbook : null;
    if (!wb) return [];
    return Object.values(wb.entries ?? {})
      .filter((e): e is RawWorldbookEntry => Boolean(e && typeof e === 'object'))
      .sort((a, b) => (a.uid ?? 0) - (b.uid ?? 0));
  }
  return props.store.boundAsset.value ? getSortedWorldbookEntries(props.store.boundAsset.value) : [];
});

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

function isSameOpenWorldbookEntry(uid: number): boolean {
  const currentWbName = activeWorldbookName.value;
  return draft.editingWbUid === uid && draft.wbOwnerName === currentWbName;
}

function startCreateWorldbookEntry(
  initialComment = '',
  initialContent = '',
  presetFields?: Partial<RawWorldbookEntry>,
): void {
  const fresh = createWorldbookEntryFormState(null, {
    ...(presetFields ?? {}),
    comment: presetFields?.comment ?? initialComment,
    content: presetFields?.content ?? initialContent,
  });
  draft.wbOwnerName = activeWorldbookName.value;
  draft.editingWbUid = 'new';
  draft.wbBaselineEntry = null;
  draft.wbInitialForm = deepClone(fresh);
  draft.wbDraftForm = fresh;
}

function startEditWorldbookEntry(entry: RawWorldbookEntry): void {
  const form = createWorldbookEntryFormState(entry);
  draft.wbOwnerName = activeWorldbookName.value;
  draft.editingWbUid = entry.uid;
  draft.wbBaselineEntry = deepClone(entry);
  draft.wbInitialForm = deepClone(form);
  draft.wbDraftForm = form;
}

function requestCreateWorldbookEntry(
  initialComment = '',
  initialContent = '',
  presetFields?: Partial<RawWorldbookEntry>,
): void {
  runWorldbookGuarded(() => {
    startCreateWorldbookEntry(initialComment, initialContent, presetFields);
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

function openEntryByUid(uid: number): void {
  topology.value = false;
  wbSearch.value = '';
  if (isSameOpenWorldbookEntry(uid)) {
    return;
  }
  const entry = worldbookEntries.value.find((e) => e.uid === uid);
  if (entry) {
    requestEditWorldbookEntry(entry);
  }
}

async function saveWorldbookEntry(): Promise<void> {
  const targetAvatar = isStandaloneMode.value ? undefined : props.store.boundAsset.value?.avatar;
  const targetScope = isStandaloneMode.value ? ('standalone_worldbook' as const) : ('character_card' as const);
  // Lock save target strictly to originating worldbook captured when this form opened
  const worldbookName = draft.wbOwnerName;
  const now = Date.now();

  if (draft.editingWbUid === 'new') {
    const fields = buildWorldbookAddFieldsFromForm(draft.wbDraftForm);

    const item: StagingDiffItem = {
      id: generateSafeId('man'),
      op: {
        kind: 'worldbook_add',
        worldbookName,
        fields,
      },
      targetScope,
      ...(targetAvatar ? { targetAvatar } : {}),
      summary: `新增世界书条目「${fields.comment || '未命名'}」`,
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    const ok = await props.runManualOps([item], '新增世界书条目前', 'worldbook');
    if (ok) {
      closeWorldbookEditor();
    }
    return;
  }

  if (typeof draft.editingWbUid === 'number' && draft.wbBaselineEntry) {
    const op = buildIncrementalWorldbookUpdateOp(
      draft.wbBaselineEntry,
      draft.wbInitialForm,
      draft.wbDraftForm,
      worldbookName,
    );
    if (!op) {
      emit('feedback', { type: 'info', text: '未检测到任何字段修改。' });
      return;
    }

    const uid = draft.editingWbUid;
    const item: StagingDiffItem = {
      id: generateSafeId('man'),
      op,
      targetScope,
      ...(targetAvatar ? { targetAvatar } : {}),
      summary: `更新世界书条目 uid=${uid}「${draft.wbDraftForm.comment || draft.wbBaselineEntry.comment || '未命名'}」`,
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    const ok = await props.runManualOps([item], `编辑世界书条目 uid=${uid} 前`, 'worldbook');
    if (ok) {
      closeWorldbookEditor();
    }
  }
}

async function deleteWorldbookEntry(entry: RawWorldbookEntry): Promise<void> {
  const targetAvatar = isStandaloneMode.value ? undefined : props.store.boundAsset.value?.avatar;
  const targetScope = isStandaloneMode.value ? ('standalone_worldbook' as const) : ('character_card' as const);
  const worldbookName = activeWorldbookName.value;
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
        entryFingerprint: computeWorldbookDeleteEntryFingerprint(entry),
      },
    },
    targetScope,
    ...(targetAvatar ? { targetAvatar } : {}),
    summary: `删除世界书条目 uid=${entry.uid}「${entry.comment || '未命名'}」`,
    selected: true,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  const ok = await props.runManualOps([item], `删除世界书条目 uid=${entry.uid} 前`, 'worldbook');
  if (ok && draft.editingWbUid === entry.uid) {
    closeWorldbookEditor();
  }
}

async function handleRecreateMissingStandaloneBook(): Promise<void> {
  const wbName = activeWorldbookName.value.trim();
  if (!wbName) return;
  const res = await props.store.createAndBindStandaloneWorldbook({
    name: wbName,
    initialData: { entries: {} },
    autoSanitize: false,
  });
  if (res.status === 'ok') {
    emit('feedback', {
      type: 'info',
      text: `已按原书名重建并重新绑定独立世界书「${res.freshWorldbook.worldbookName}」。`,
    });
  } else {
    emit('feedback', { type: 'danger', text: res.error });
  }
}

function handleBindExistingWorldbook(): void {
  const chosen = selectedWorldbookToBind.value;
  if (!chosen) return;
  props.runGuarded(async () => {
    const res = await props.store.bindOrCreatePrimaryWorldbook({
      mode: 'existing',
      worldbookName: chosen,
    });
    if (res.status === 'ok') {
      showWorldbookSwitcher.value = false;
      emit('feedback', {
        type: 'info',
        text: `已将主世界书绑定为「${res.freshAsset.primaryWorldbookName}」。`,
      });
    }
  });
}

function handleCreateAndBindWorldbook(): void {
  const explicit = newWorldbookName.value.trim();
  const base = explicit || `${props.cardDisplayName}_WB`;
  props.runGuarded(async () => {
    const res = await props.store.bindOrCreatePrimaryWorldbook({
      mode: 'create_new',
      worldbookName: base,
      autoSanitizeWorldbookName: !explicit,
    });
    if (res.status === 'ok') {
      showWorldbookSwitcher.value = false;
      newWorldbookName.value = '';
      emit('feedback', {
        type: 'info',
        text: `已新建并绑定专属主世界书「${res.freshAsset.primaryWorldbookName}」。`,
      });
    }
  });
}

function handleImportEmbeddedBook(): void {
  const customName = newWorldbookName.value.trim() || undefined;
  props.runGuarded(async () => {
    const res = await props.store.importEmbeddedCharacterBookAsPrimary(customName);
    if (res.status === 'ok') {
      newWorldbookName.value = '';
      emit('feedback', {
        type: 'info',
        text: `已将卡内嵌世界书导入为独立主世界书「${res.freshAsset.primaryWorldbookName}」并完成绑定。`,
      });
    }
  });
}

defineExpose({
  requestCreateWorldbookEntry,
  openEntryByUid,
});
</script>

<template>
  <!-- Phase 7B: Native Standalone Worldbook View (Zero fake card assumptions) -->
  <template v-if="isStandaloneMode">
    <div
      v-if="standaloneState?.status === 'missing'"
      class="st-cw-banner st-cw-banner--danger st-cw-banner--col"
    >
      <span>
        <strong>独立世界书缺失：</strong>
        原绑定书名「{{ activeWorldbookName }}」在服务端已不存在（可能已被删除或改名；已保留原书名与历史快照）。
      </span>
      <div class="st-cw-toolbar-row">
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
          :disabled="store.isWritingAsset.value"
          @click="store.loadStandaloneWorldbookForActiveThread({ ensureBaseline: true })"
        >
          🔄 重试读取
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :disabled="store.isWritingAsset.value"
          @click="emit('open-standalone-wb-picker')"
        >
          📚 重新选书
        </button>
        <TwoStepConfirm
          label="+ 按原书名新建"
          confirm-label="确认重建同名书"
          :disabled="store.isWritingAsset.value"
          @confirm="handleRecreateMissingStandaloneBook"
        />
      </div>
    </div>

    <div v-if="isWorldbookLoaded" class="st-cw-banner st-cw-banner--info">
      <span>
        📘 写入目标：独立世界书「{{ activeWorldbookName }}」。该世界书可能同时被角色卡或全局挂载引用；若刚在酒馆原生世界书面板手动改过该书，请确认酒馆已保存后再刷新写入。
      </span>
    </div>

    <div v-if="isWorldbookLoaded" class="st-cw-card">
      <div class="st-cw-toolbar-row st-cw-justify-between">
        <div>
          <strong>📚 {{ activeWorldbookName }}</strong>
          <span class="st-cw-badge st-cw-ml-xs">{{ worldbookEntries.length }} 条</span>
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
            @click="emit('open-standalone-wb-picker')"
          >
            切换世界书
          </button>
        </div>
      </div>

      <input
        v-if="!topology"
        v-model="wbSearch"
        class="st-cw-input"
        type="search"
        placeholder="按编号、标题、关键词或正文筛选条目…"
      />
    </div>

    <div v-if="isWorldbookLoaded" class="st-cw-toolbar-row">
      <button
        type="button"
        class="st-cw-btn st-cw-btn--sm"
        :class="{ 'st-cw-btn--primary': !topology }"
        @click="topology = false"
      >
        列表
      </button>
      <button
        type="button"
        class="st-cw-btn st-cw-btn--sm"
        :class="{ 'st-cw-btn--primary': topology }"
        title="按注入位置与触发条件查看独立世界书条目分布、容量占比、中性句误触与一键重排"
        @click="topology = true"
      >
        条目分布
      </button>
    </div>

    <WorldbookEntryEditor
      v-if="editingWbUid !== null"
      :form="wbDraft"
      :title="editingWbUid === 'new' ? '新建独立世界书条目' : `编辑独立世界书条目 uid=${editingWbUid}`"
      :saving="store.isWritingAsset.value"
      :known-schema-paths="[]"
      @save="saveWorldbookEntry"
      @cancel="editingWbUid = null"
    />

    <WorldbookTopologyPane
      v-if="topology && isWorldbookLoaded && standaloneState"
      :store="store"
      :standalone-worldbook="standaloneState"
      @edit="openEntryByUid"
      @diff="emit('open-diff')"
    />

    <template v-else-if="isWorldbookLoaded">
      <article v-for="entry in filteredWorldbookEntries" :key="entry.uid" class="st-cw-card">
        <div class="st-cw-card-head">
          <div>
            <div class="st-cw-card-title">
              <span class="st-cw-mono-hint">#{{ entry.uid }}</span>
              {{ entry.comment || '未命名条目' }}
            </div>
            <div class="st-cw-card-badges st-cw-mt-xs">
              <span
                class="st-cw-badge"
                :class="entry.constant ? 'st-cw-badge--accent' : 'st-cw-badge--success'"
              >
                {{ entry.constant ? '🔵 蓝灯常驻' : '🟢 绿灯关键词' }}
              </span>
              <span v-if="entry.disable" class="st-cw-badge st-cw-badge--danger">已禁用</span>
              <span class="st-cw-badge" :title="`原始位置码：position=${entry.position}`">
                {{ WORLDBOOK_POSITION_LABELS[entry.position] ?? `位置 ${entry.position}`
                }}{{ entry.position === 4 ? ` · 深度 ${entry.depth}` : '' }}
              </span>
              <span class="st-cw-badge" title="原始字段名：order">优先级 {{ entry.order }}</span>
              <span v-if="entry.sticky" class="st-cw-badge">sticky {{ entry.sticky }}</span>
              <span v-if="entry.cooldown" class="st-cw-badge">cooldown {{ entry.cooldown }}</span>
              <span v-if="entry.delay" class="st-cw-badge">delay {{ entry.delay }}</span>
              <span class="st-cw-badge">{{ (entry.content ?? '').length }} 字</span>
            </div>
            <div v-if="entry.key?.length" class="st-cw-card-desc st-cw-mt-xs">
              关键词：{{ entry.key.join(', ') }}
            </div>
          </div>

          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="requestEditWorldbookEntry(entry)"
            >
              编辑
            </button>
            <TwoStepConfirm
              label="删除"
              confirm-label="确认删除"
              :disabled="store.isWritingAsset.value"
              @confirm="deleteWorldbookEntry(entry)"
            />
          </div>
        </div>
      </article>
    </template>
  </template>

  <template v-else-if="store.boundAsset.value">
    <!-- Missing Primary Worldbook -->
    <div
      v-if="store.boundAsset.value.primaryWorldbookStatus === 'missing'"
      class="st-cw-banner st-cw-banner--danger st-cw-banner--col"
    >
      <span>
        <strong>主世界书缺失：</strong>
        角色卡指向「{{ store.boundAsset.value.primaryWorldbookName }}」，但服务端未找到该文件（不会自动创建空书）。请换绑已有世界书或新建一本专属世界书。
      </span>
    </div>

    <!-- Embedded character_book Import Hint -->
    <div
      v-if="store.boundAsset.value.primaryWorldbookStatus !== 'loaded' && hasEmbeddedCharacterBook"
      class="st-cw-banner st-cw-banner--info st-cw-banner--col"
    >
      <span>检测到该角色卡携带内嵌世界书，但尚未绑定独立主世界书。</span>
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
      <div class="st-cw-toolbar-row st-cw-justify-between">
        <strong>
          {{
            store.boundAsset.value.primaryWorldbookStatus === 'loaded'
              ? '切换主绑定世界书'
              : '绑定或新建唯一主世界书'
          }}
        </strong>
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
          <select v-model="selectedWorldbookToBind" class="st-cw-select st-cw-flex-1">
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
        <label>或新建专属主世界书（留空默认 &lt;角色名&gt;_WB 自动清洗去重）</label>
        <div class="st-cw-toolbar-row">
          <input
            v-model="newWorldbookName"
            class="st-cw-input st-cw-flex-1"
            type="text"
            :placeholder="
              cardDisplayName ? `${cardDisplayName}_WB（留空将自动清洗去重）` : '例如：Alice_WB'
            "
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
      <div class="st-cw-toolbar-row st-cw-justify-between">
        <div>
          <strong>📘 {{ store.boundAsset.value.primaryWorldbookName }}</strong>
          <span class="st-cw-badge st-cw-ml-xs">{{ worldbookEntries.length }} 条</span>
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
            @click="
              showWorldbookSwitcher = !showWorldbookSwitcher;
              store.refreshHostWorldbookNames();
            "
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
        placeholder="按编号、标题、关键词或正文筛选条目…"
      />
    </div>

    <div
      v-if="store.boundAsset.value.primaryWorldbookStatus === 'loaded'"
      class="st-cw-toolbar-row"
    >
      <button
        type="button"
        class="st-cw-btn st-cw-btn--sm"
        :class="{ 'st-cw-btn--primary': !topology }"
        @click="topology = false"
      >
        列表
      </button>
      <button
        type="button"
        class="st-cw-btn st-cw-btn--sm"
        :class="{ 'st-cw-btn--primary': topology }"
        title="按注入位置与触发条件查看世界书条目分布"
        @click="topology = true"
      >
        条目分布
      </button>
    </div>

    <!-- Worldbook Entry Editor (kept outside loaded guard so dirty drafts survive external unbind/missing) -->
    <WorldbookEntryEditor
      v-if="editingWbUid !== null"
      :form="wbDraft"
      :title="editingWbUid === 'new' ? '新建世界书条目' : `编辑条目 uid=${editingWbUid}`"
      :saving="store.isWritingAsset.value"
      :known-schema-paths="knownSchemaPaths"
      @save="saveWorldbookEntry"
      @cancel="editingWbUid = null"
    />

    <WorldbookTopologyPane
      v-if="topology && store.boundAsset.value.primaryWorldbookStatus === 'loaded'"
      :store="store"
      :asset="store.boundAsset.value"
      @edit="openEntryByUid"
      @diff="emit('open-diff')"
    />

    <template v-else-if="store.boundAsset.value.primaryWorldbookStatus === 'loaded'">
      <article v-for="entry in filteredWorldbookEntries" :key="entry.uid" class="st-cw-card">
        <div class="st-cw-card-head">
          <div>
            <div class="st-cw-card-title">
              <span class="st-cw-mono-hint">#{{ entry.uid }}</span>
              {{ entry.comment || '未命名条目' }}
            </div>
            <div class="st-cw-card-badges st-cw-mt-xs">
              <span
                class="st-cw-badge"
                :class="entry.constant ? 'st-cw-badge--accent' : 'st-cw-badge--success'"
              >
                {{ entry.constant ? '🔵 蓝灯常驻' : '🟢 绿灯关键词' }}
              </span>
              <span v-if="entry.disable" class="st-cw-badge st-cw-badge--danger">已禁用</span>
              <span class="st-cw-badge" :title="`原始位置码：position=${entry.position}`">
                {{ WORLDBOOK_POSITION_LABELS[entry.position] ?? `位置 ${entry.position}`
                }}{{ entry.position === 4 ? ` · 深度 ${entry.depth}` : '' }}
              </span>
              <span class="st-cw-badge" title="原始字段名：order">优先级 {{ entry.order }}</span>
              <span class="st-cw-badge">{{ (entry.content ?? '').length }} 字</span>
            </div>
            <div v-if="entry.key?.length" class="st-cw-card-desc st-cw-mt-xs">
              关键词：{{ entry.key.join(', ') }}
            </div>
          </div>

          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="requestEditWorldbookEntry(entry)"
            >
              编辑
            </button>
            <TwoStepConfirm
              label="删除"
              confirm-label="确认删除"
              :disabled="store.isWritingAsset.value"
              @confirm="deleteWorldbookEntry(entry)"
            />
          </div>
        </div>
      </article>
    </template>
  </template>
</template>
