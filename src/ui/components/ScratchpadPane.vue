<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { StorageMode } from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';
import { copyTextToClipboard, downloadJsonFile, readFileAsUtf8Text } from '../utils/browserIo';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const emit = defineEmits<{
  (e: 'insert-to-chat', text: string): void;
}>();

const searchQuery = ref('');
const copiedId = ref<string | null>(null);
const showStoragePanel = ref(false);
// Default unchecked per ACTIVE_PHASE_SPEC v2 section 3.4 invariant 4.
const migrateOnSwitch = ref(false);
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

onBeforeUnmount(() => {
  for (const timer of activeTimers) {
    clearTimeout(timer);
  }
  activeTimers.clear();
});

const filteredItems = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return props.store.config.scratchpad;
  return props.store.config.scratchpad.filter(
    (item) =>
      item.title.toLowerCase().includes(q) ||
      item.content.toLowerCase().includes(q),
  );
});

function setBackupFeedback(type: 'info' | 'danger', text: string): void {
  backupFeedback.value = { type, text };
  scheduleTimer(() => {
    if (backupFeedback.value?.text === text) {
      backupFeedback.value = null;
    }
  }, 5000);
}

async function copyNote(id: string, content: string): Promise<void> {
  const ok = await copyTextToClipboard(content);
  if (ok) {
    copiedId.value = id;
    scheduleTimer(() => {
      if (copiedId.value === id) copiedId.value = null;
    }, 1500);
  }
}

async function handleExportBackup(): Promise<void> {
  try {
    const json = await props.store.exportFullBackupJson();
    const stamp = new Date().toISOString().slice(0, 10);
    downloadJsonFile(`st_cw_backup_${stamp}.json`, json);
    setBackupFeedback('info', '已导出完整工作台备份（含积木、滤镜方案、草稿与全部对话）。');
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
      setBackupFeedback('info', `合并恢复成功（合并后共 ${res.threadCount} 条对话线程，已有记录已保留）。`);
    } else {
      setBackupFeedback('danger', `合并恢复失败：${res.errors.join('；')}`);
    }
  } catch (err) {
    setBackupFeedback('danger', `读取备份文件失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

async function handleStorageChange(nextMode: StorageMode): Promise<void> {
  if (nextMode === props.store.storageMode.value || isSwitchingStorage.value) return;
  isSwitchingStorage.value = true;
  try {
    await props.store.switchStorageMode(nextMode, migrateOnSwitch.value);
    setBackupFeedback(
      'info',
      `已切换存储适配器至 ${nextMode === 'server_files' ? 'SillyTavern 服务端文件' : '浏览器 IndexedDB'}${migrateOnSwitch.value ? '（已完成非破坏性合并迁移）' : ''}。`,
    );
  } catch (err) {
    setBackupFeedback('danger', `切换存储失败（原存储与当前状态未受影响）：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    isSwitchingStorage.value = false;
  }
}
</script>

<template>
  <section class="st-cw-panel">
    <div class="st-cw-panel-toolbar">
      <div class="st-cw-toolbar-row" style="justify-content: space-between;">
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
          @click="store.createScratchpadItem()"
        >
          + 新建草稿
        </button>

        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          @click="showStoragePanel = !showStoragePanel"
        >
          {{ showStoragePanel ? '收起存储与备份 ▲' : '💾 存储与备份 ▼' }}
        </button>
      </div>

      <div v-if="showStoragePanel" class="st-cw-card">
        <div class="st-cw-toolbar-row" style="justify-content: space-between;">
          <strong>持久化存储与整库备份</strong>
          <span class="st-cw-badge st-cw-badge--accent">
            {{ store.storageMode.value === 'server_files' ? 'ServerFiles (/api/files)' : 'IndexedDB (本地)' }}
          </span>
        </div>

        <p class="st-cw-card-desc">
          存储模式开关保存在当前浏览器 localStorage，不影响其他设备。
        </p>

        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :class="{ 'st-cw-btn--primary': store.storageMode.value === 'server_files' }"
            :disabled="isSwitchingStorage"
            @click="handleStorageChange('server_files')"
          >
            服务端文件 (默认)
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :class="{ 'st-cw-btn--primary': store.storageMode.value === 'indexeddb' }"
            :disabled="isSwitchingStorage"
            @click="handleStorageChange('indexeddb')"
          >
            浏览器 IndexedDB
          </button>
        </div>

        <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--st-cw-text-secondary); cursor: pointer;">
          <input v-model="migrateOnSwitch" type="checkbox" class="st-cw-checkbox" />
          <span>切换存储时将当前数据非破坏性合并迁移至目标存储（默认不勾选）</span>
        </label>

        <hr class="st-cw-divider" />

        <div class="st-cw-toolbar-row">
          <button type="button" class="st-cw-btn st-cw-btn--sm" @click="handleExportBackup">
            导出整库 JSON 备份
          </button>
          <button type="button" class="st-cw-btn st-cw-btn--sm" @click="triggerImportBackup">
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

        <p class="st-cw-card-desc">
          说明：恢复为“合并恢复”（按 ID/键取并集，较新 updatedAt 胜，删除不传播），不会清空当前已有资产，且不更改当前存储模式。
        </p>

        <div v-if="backupFeedback" class="st-cw-banner" :class="`st-cw-banner--${backupFeedback.type}`">
          <span>{{ backupFeedback.text }}</span>
        </div>
      </div>

      <input
        v-model="searchQuery"
        class="st-cw-input"
        type="search"
        placeholder="搜索草稿标题或内容…"
      />
    </div>

    <div class="st-cw-panel-scroll">
      <div v-if="filteredItems.length === 0" class="st-cw-empty-state">
        <h3>草稿本还是空的</h3>
        <p>在对话消息中点击“📌 固定草稿”即可将满意的设定片段沉淀到这里，也可点击上方“+ 新建草稿”随手记录。</p>
      </div>

      <article v-for="item in filteredItems" :key="item.id" class="st-cw-card">
        <div class="st-cw-toolbar-row" style="justify-content: space-between;">
          <input
            class="st-cw-input"
            style="flex: 1 1 auto; font-weight: 600;"
            type="text"
            :value="item.title"
            aria-label="草稿标题"
            @input="store.updateScratchpadItem(item.id, { title: ($event.target as HTMLInputElement).value })"
          />
        </div>

        <textarea
          class="st-cw-textarea"
          rows="5"
          :value="item.content"
          aria-label="草稿正文"
          placeholder="记录角色设定片段、世界书条目草案或临时想法…"
          @input="store.updateScratchpadItem(item.id, { content: ($event.target as HTMLTextAreaElement).value })"
        />

        <div class="st-cw-toolbar-row" style="justify-content: space-between;">
          <span class="st-cw-badge">{{ item.content.length }} 字</span>
          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              :disabled="!item.content"
              @click="copyNote(item.id, item.content)"
            >
              {{ copiedId === item.id ? '已复制 ✓' : '复制' }}
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :disabled="!item.content"
              @click="emit('insert-to-chat', item.content)"
            >
              填入对话
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
              @click="store.deleteScratchpadItem(item.id)"
            >
              删除
            </button>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>
