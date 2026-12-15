<script setup lang="ts">
import { computed, ref } from 'vue';
import type { WorkbenchStore } from '@/state/workbenchStore';
import SaveAsCopyForm from '../shared/SaveAsCopyForm.vue';
import TwoStepConfirm from '../shared/TwoStepConfirm.vue';

const props = defineProps<{
  store: WorkbenchStore;
  cardDisplayName: string;
  runGuarded: (action: () => void | Promise<void>) => void;
}>();

const emit = defineEmits<{
  (e: 'feedback', payload: { type: 'info' | 'warn' | 'danger'; text: string }): void;
}>();

const manualSnapLabel = ref('');
const confirmRollbackId = ref<string | null>(null);
const copyTargetSnapshotId = ref<string | null>(null);
const showCopyForm = ref(false);
const showAdvanced = ref(false);

const isStandaloneMode = computed(
  () => props.store.threadProfileState.value.bindingKind === 'standalone_worldbook',
);
const standaloneWbName = computed(() => props.store.activeThread.value.boundWorldbookName ?? '');
const canCreateSnapshot = computed(() =>
  isStandaloneMode.value
    ? props.store.standaloneWorldbookAsset.value?.status === 'loaded'
    : Boolean(props.store.boundAsset.value),
);

const snapshotList = computed(() =>
  isStandaloneMode.value
    ? (props.store.standaloneWorldbookSnapshotsIndex.value?.snapshots ?? [])
    : (props.store.cardSnapshotsIndex.value?.snapshots ?? []),
);

async function handleCreateManualSnapshot(): Promise<void> {
  try {
    const id = isStandaloneMode.value
      ? await props.store.createManualStandaloneWorldbookSnapshot(
          manualSnapLabel.value.trim() || undefined,
        )
      : await props.store.createManualSnapshot(manualSnapLabel.value.trim() || undefined);
    manualSnapLabel.value = '';
    emit('feedback', {
      type: 'info',
      text: id ? '快照已保存（若与最新快照完全一致则自动去重）。' : '未创建快照。',
    });
  } catch (err) {
    emit('feedback', {
      type: 'danger',
      text: `保存快照失败：${err instanceof Error ? err.message : String(err)}`,
    });
  }
}

function handleExecuteRollback(snapshotId: string): void {
  props.runGuarded(async () => {
    confirmRollbackId.value = null;
    if (isStandaloneMode.value) {
      const res = await props.store.rollbackStandaloneWorldbookToSnapshot(snapshotId);
      if (res.status === 'ok') {
        emit('feedback', {
          type: 'info',
          text: `独立世界书「${standaloneWbName.value}」回滚已完成（已自动留存回滚前快照）。`,
        });
      } else {
        emit('feedback', {
          type: 'danger',
          text: `回滚失败：${res.status === 'conflict' ? '存在冲突' : res.error}`,
        });
      }
      return;
    }

    const res = await props.store.rollbackToSnapshot(snapshotId);
    if (res.status === 'ok') {
      emit('feedback', {
        type: 'info',
        text: res.tavernHelperChanged
          ? '回滚已完成（已自动留存回滚前快照）。卡内酒馆助手脚本有变更，请重新进入该角色使脚本生效。'
          : '回滚已完成（已自动留存回滚前快照）。',
      });
    }
  });
}

function handleDeleteSnapshot(snapshotId: string): void {
  if (isStandaloneMode.value) {
    void props.store.deleteStandaloneWorldbookRollingSnapshot(snapshotId);
  } else {
    void props.store.deleteRollingSnapshot(snapshotId);
  }
}

function openCopyForm(snapshotId: string | null): void {
  copyTargetSnapshotId.value = snapshotId;
  showCopyForm.value = true;
}

function handleCopySaved(payload: {
  newAvatar: string;
  newWorldbookName?: string;
  usedFallbackCreate?: boolean;
}): void {
  showCopyForm.value = false;
  emit('feedback', {
    type: 'info',
    text: `已另存为新角色卡「${payload.newAvatar}」${payload.newWorldbookName ? `（独立主世界书：${payload.newWorldbookName}）` : ''}${payload.usedFallbackCreate ? '（原卡已不存在，已使用默认头像重建）' : ''}。`,
  });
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

defineExpose({
  openCopyForm,
});
</script>

<template>
  <!-- IndexedDB Multi-Device Hint -->
  <div v-if="store.storageMode.value === 'indexeddb'" class="st-cw-banner st-cw-banner--warn">
    <span>
      当前使用浏览器 IndexedDB 存储，快照与对话仅存于本机浏览器；如需多设备共享，请在「设置 → 存储与备份」切换为服务端文件存储。
    </span>
  </div>

  <!-- Standalone Worldbook Whole-Book Overwrite & Shared-Book Transparency (§4.1) -->
  <div v-if="isStandaloneMode" class="st-cw-banner st-cw-banner--warn">
    <span>
      ⚠️ 回滚会覆盖整本独立世界书「{{ standaloneWbName || '未绑定' }}」的全部条目与元数据。该世界书可能同时被角色卡或全局挂载引用；若刚在酒馆原生世界书面板手动改过该书，请确认酒馆已保存后再刷新回滚。
    </span>
  </div>

  <div class="st-cw-card">
    <div class="st-cw-toolbar-row st-cw-justify-between">
      <strong>{{ isStandaloneMode ? `独立世界书快照：${standaloneWbName}` : '快照管理与另存副本' }}</strong>
      <div class="st-cw-toolbar-row">
        <label class="st-cw-advanced-toggle" title="显示内容哈希与存储体积">
          <input v-model="showAdvanced" type="checkbox" class="st-cw-checkbox" />
          <span>高级</span>
        </label>
        <span class="st-cw-badge">1 份锁定基线 + 最多 12 份滚动</span>
      </div>
    </div>

    <div v-if="canCreateSnapshot" class="st-cw-toolbar-row">
      <input
        v-model="manualSnapLabel"
        class="st-cw-input st-cw-flex-1"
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
        v-if="!isStandaloneMode"
        type="button"
        class="st-cw-btn st-cw-btn--sm"
        :disabled="store.isWritingAsset.value"
        @click="openCopyForm(null)"
      >
        当前态另存副本
      </button>
    </div>
  </div>

  <!-- Shared Save-as-Copy Form -->
  <SaveAsCopyForm
    v-if="showCopyForm"
    :key="copyTargetSnapshotId ?? 'current'"
    :store="store"
    :default-name="cardDisplayName || '新角色'"
    :snapshot-id="copyTargetSnapshotId"
    :default-switch-thread="true"
    :show-cancel="true"
    :heading="copyTargetSnapshotId ? '从历史快照另存为新角色卡副本' : '将当前状态另存为新角色卡副本'"
    description="会逐字节复制原 PNG 保留头像（原卡已删时退化为默认头像），并自动创建独立主世界书实现与原卡完全隔离。"
    :guard-unsaved="runGuarded"
    @saved="handleCopySaved"
    @cancel="showCopyForm = false"
  />

  <div v-if="snapshotList.length === 0" class="st-cw-empty-state">
    <p>暂无已保存的快照。</p>
  </div>

  <article v-for="snap in snapshotList" :key="snap.id" class="st-cw-card">
    <div class="st-cw-card-head">
      <div>
        <div class="st-cw-card-title">
          {{ snap.label }}
          <span v-if="snap.isBaseline" class="st-cw-badge st-cw-badge--accent st-cw-ml-xs">
            🔒 初始基线
          </span>
        </div>
        <div class="st-cw-card-desc">
          {{ formatTime(snap.createdAt) }} · 世界书
          {{
            snap.primaryWorldbookName
              ? `「${snap.primaryWorldbookName}」(${snap.worldbookEntryCount}条)`
              : '无'
          }}
          <template v-if="showAdvanced">
            · {{ formatBytes(snap.approxBytes) }} ·
            <span class="st-cw-mono-hint">#{{ snap.contentHash.slice(0, 8) }}</span>
          </template>
        </div>
      </div>

      <div class="st-cw-toolbar-row">
        <button
          v-if="canCreateSnapshot || (isStandaloneMode && standaloneWbName)"
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :disabled="store.isWritingAsset.value"
          @click="confirmRollbackId = confirmRollbackId === snap.id ? null : snap.id"
        >
          一键回滚
        </button>
        <button
          v-if="!isStandaloneMode"
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :disabled="store.isWritingAsset.value"
          @click="openCopyForm(snap.id)"
        >
          另存副本
        </button>
        <TwoStepConfirm
          v-if="!snap.isBaseline"
          label="删除"
          confirm-label="确认删除"
          @confirm="handleDeleteSnapshot(snap.id)"
        />
      </div>
    </div>

    <!-- Rollback Confirmation Banner -->
    <div
      v-if="confirmRollbackId === snap.id"
      class="st-cw-banner st-cw-banner--warn st-cw-banner--col"
    >
      <span v-if="isStandaloneMode">
        <strong>确认整书回滚独立世界书「{{ standaloneWbName }}」？</strong>
        将先自动留存当前态快照，再将「{{ standaloneWbName }}」的全部条目（共恢复 {{ snap.worldbookEntryCount }} 条）与顶层元数据整体恢复至此快照。注意：该世界书可能同时被角色卡或全局挂载引用，整书覆盖将同步影响所有引用方；若刚在酒馆原生世界书面板手动改过该书，请确认酒馆已保存后再执行回滚。
      </span>
      <span v-else>
        <strong>确认回滚到此快照？</strong>
        将先自动留存当前态快照，再恢复该快照的内容字段、遗留字段、局部正则、卡内脚本与主世界书全量条目（保留头像、收藏及聊天指针）。注意：主世界书将整体恢复，若该世界书被其他角色卡共用也会受影响。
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
