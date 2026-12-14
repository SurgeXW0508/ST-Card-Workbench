<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { StorageMode } from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';
import { downloadJsonFile, readFileAsUtf8Text } from '../utils/browserIo';
import PanelToolbar from './shared/PanelToolbar.vue';
import SectionHeader from './shared/SectionHeader.vue';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const migrateOnSwitch = ref(false);
const includeSnapshotsInBackup = ref(true);
const snapshotBackupStats = ref<{
  totalBytes: number;
  snapshotCount: number;
  cardCount: number;
} | null>(null);
const isSwitchingStorage = ref(false);
const backupFeedback = ref<{ type: 'info' | 'danger'; text: string } | null>(null);
const backupInputEl = ref<HTMLInputElement | null>(null);

const activeTimers = new Set<ReturnType<typeof setTimeout>>();

function scheduleTimer(fn: () => void, ms: number): void {
  const timer = setTimeout(() => {
    activeTimers.delete(timer);
    fn();
  }, ms);
  activeTimers.add(timer);
}

async function refreshBackupStats(): Promise<void> {
  try {
    snapshotBackupStats.value = await props.store.estimateSnapshotBackupStats();
  } catch {
    snapshotBackupStats.value = null;
  }
}

onMounted(() => {
  void refreshBackupStats();
});

onBeforeUnmount(() => {
  for (const timer of activeTimers) {
    clearTimeout(timer);
  }
  activeTimers.clear();
});

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function setBackupFeedback(type: 'info' | 'danger', text: string): void {
  backupFeedback.value = { type, text };
  scheduleTimer(() => {
    if (backupFeedback.value?.text === text) {
      backupFeedback.value = null;
    }
  }, 5000);
}

async function handleStorageChange(nextMode: StorageMode): Promise<void> {
  if (nextMode === props.store.storageMode.value || isSwitchingStorage.value) return;
  isSwitchingStorage.value = true;
  try {
    await props.store.switchStorageMode(nextMode, migrateOnSwitch.value);
    setBackupFeedback(
      'info',
      `已切换存储适配器至 ${
        nextMode === 'server_files' ? 'SillyTavern 服务端文件' : '浏览器 IndexedDB'
      }${migrateOnSwitch.value ? '（已完成含快照的非破坏性合并迁移）' : ''}。`,
    );
    await refreshBackupStats();
  } catch (err) {
    setBackupFeedback(
      'danger',
      `切换存储失败（原存储与当前状态未受影响）：${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    isSwitchingStorage.value = false;
  }
}

async function handleExportBackup(): Promise<void> {
  try {
    const json = await props.store.exportFullBackupJson(includeSnapshotsInBackup.value);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadJsonFile(`st_cw_backup_${stamp}.json`, json);
    setBackupFeedback(
      'info',
      `已导出完整工作台备份（含积木、预设方案、草稿、全部对话${
        includeSnapshotsInBackup.value ? '与角色卡快照' : '，未含快照'
      }）。`,
    );
  } catch (err) {
    setBackupFeedback('danger', `导出失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

function triggerImportBackup(): void {
  backupInputEl.value?.click();
}

async function handleImportBackupFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;

  try {
    const text = await readFileAsUtf8Text(file);
    const res = await props.store.importFullBackupJson(text);
    if (res.ok) {
      const snapPart = res.snapshotCount > 0 ? `，合并后共 ${res.snapshotCount} 份快照` : '';
      setBackupFeedback(
        'info',
        `合并恢复成功（合并后共 ${res.threadCount} 条对话线程${snapPart}，已有记录已保留）。`,
      );
      await refreshBackupStats();
    } else {
      setBackupFeedback('danger', `合并恢复失败：${res.errors.join('；')}`);
    }
  } catch (err) {
    setBackupFeedback(
      'danger',
      `读取备份文件失败：${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
</script>

<template>
  <section class="st-cw-panel">
    <PanelToolbar
      title="存储与备份"
      description="切换工作台数据保存位置（服务端文件或浏览器本地），或导出与非破坏性合并恢复整库备份。"
    />

    <div class="st-cw-panel-scroll">
      <div class="st-cw-card">
        <SectionHeader
          title="持久化存储模式"
          :badge="
            store.storageMode.value === 'server_files'
              ? '服务端文件 (/api/files)'
              : '浏览器 IndexedDB'
          "
          subtitle="仅记录在当前浏览器 localStorage，不影响其他设备"
        />

        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :class="{ 'st-cw-btn--primary': store.storageMode.value === 'server_files' }"
            :disabled="isSwitchingStorage || store.isWritingAsset.value"
            @click="handleStorageChange('server_files')"
          >
            服务端文件（默认）
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :class="{ 'st-cw-btn--primary': store.storageMode.value === 'indexeddb' }"
            :disabled="isSwitchingStorage || store.isWritingAsset.value"
            @click="handleStorageChange('indexeddb')"
          >
            浏览器 IndexedDB
          </button>
        </div>

        <label class="st-cw-inline-check">
          <input v-model="migrateOnSwitch" type="checkbox" class="st-cw-checkbox" />
          <span>切换存储时将当前数据（含全部快照与对话兼容级别）非破坏性合并迁移至目标存储</span>
        </label>
      </div>

      <div class="st-cw-card">
        <SectionHeader
          title="整库 JSON 备份与合并恢复"
          subtitle="恢复时按 ID/键取并集，同卡保留较早基线，不会覆盖或删除已有记录"
        />

        <label class="st-cw-inline-check">
          <input v-model="includeSnapshotsInBackup" type="checkbox" class="st-cw-checkbox" />
          <span>
            导出备份时包含角色卡快照
            <template v-if="snapshotBackupStats">
              （{{ snapshotBackupStats.cardCount }} 张卡 · {{ snapshotBackupStats.snapshotCount }} 份 · 约 {{ formatBytes(snapshotBackupStats.totalBytes) }}）
            </template>
          </span>
        </label>

        <div class="st-cw-toolbar-row">
          <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--primary" @click="handleExportBackup">
            导出整库 JSON 备份
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="store.isWritingAsset.value || store.isGenerating.value"
            @click="triggerImportBackup"
          >
            从 JSON 合并恢复
          </button>
          <input
            ref="backupInputEl"
            type="file"
            accept=".json,application/json"
            class="st-cw-sr-only"
            @change="handleImportBackupFile"
          />
        </div>

        <div
          v-if="backupFeedback"
          class="st-cw-banner"
          :class="`st-cw-banner--${backupFeedback.type}`"
        >
          <span>{{ backupFeedback.text }}</span>
        </div>
      </div>
    </div>
  </section>
</template>
