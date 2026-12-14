<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { ScratchpadItem, ScratchpadStatus } from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';
import { copyTextToClipboard } from '../utils/browserIo';
import ActionMenu, { type ActionMenuItem } from './shared/ActionMenu.vue';
import PanelToolbar from './shared/PanelToolbar.vue';
import TwoStepConfirm from './shared/TwoStepConfirm.vue';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const emit = defineEmits<{
  (e: 'insert-to-chat', text: string): void;
  (e: 'open-assets-tab'): void;
}>();

const searchQuery = ref('');
const statusFilter = ref<'all' | ScratchpadStatus>('all');
const copiedId = ref<string | null>(null);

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

function resolveItemStatus(item: ScratchpadItem): ScratchpadStatus {
  return item.status ?? 'open';
}

const statusCounts = computed(() => {
  const counts = {
    all: props.store.config.scratchpad.length,
    confirmed: 0,
    proposed: 0,
    open: 0,
    rejected: 0,
  };
  for (const item of props.store.config.scratchpad) {
    counts[resolveItemStatus(item)] += 1;
  }
  return counts;
});

const filteredItems = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return props.store.config.scratchpad.filter((item) => {
    if (statusFilter.value !== 'all' && resolveItemStatus(item) !== statusFilter.value) {
      return false;
    }
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.content.toLowerCase().includes(q)
    );
  });
});

function handleCreateItem(): void {
  const initialStatus: ScratchpadStatus =
    statusFilter.value === 'all' ? 'open' : statusFilter.value;
  props.store.createScratchpadItem('新建草稿', '', initialStatus);
}

function handleStatusChange(itemId: string, event: Event): void {
  const val = (event.target as HTMLSelectElement).value as ScratchpadStatus;
  props.store.updateScratchpadItem(itemId, { status: val });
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

function quickFillFromNote(
  target: 'description' | 'greeting_new' | 'worldbook_new',
  title: string,
  content: string,
): void {
  props.store.requestQuickFill(target, content, title);
  emit('open-assets-tab');
}

function getNoteMoreItems(item: ScratchpadItem): ActionMenuItem[] {
  const items: ActionMenuItem[] = [
    {
      id: 'copy',
      label: copiedId.value === item.id ? '已复制 ✓' : '📋 复制正文',
      disabled: !item.content,
    },
  ];
  if (props.store.boundAsset.value && item.content) {
    items.push(
      { id: 'fill_desc', label: '📥 填入角色描述', separatorBefore: true },
      { id: 'fill_greeting', label: '📥 填入新开场白' },
      { id: 'fill_wb', label: '📥 填入新世界书条目' },
    );
  }
  return items;
}

function handleNoteMenuSelect(item: ScratchpadItem, actionId: string): void {
  if (actionId === 'copy') void copyNote(item.id, item.content);
  else if (actionId === 'fill_desc') quickFillFromNote('description', item.title, item.content);
  else if (actionId === 'fill_greeting') quickFillFromNote('greeting_new', item.title, item.content);
  else if (actionId === 'fill_wb') quickFillFromNote('worldbook_new', item.title, item.content);
}
</script>

<template>
  <section class="st-cw-panel">
    <PanelToolbar
      title="草稿本"
      description="沉淀构思片段与已拍板共识；标记为「已拍板」的条目可按需注入稳定上下文。"
    >
      <template #actions>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
          @click="handleCreateItem"
        >
          + 新建草稿
        </button>
      </template>

      <label class="st-cw-inline-check st-cw-scratchpad-mount-bar">
        <input
          type="checkbox"
          class="st-cw-checkbox"
          :checked="Boolean(store.config.mountConfirmedScratchpad)"
          @change="store.setMountConfirmedScratchpad(($event.target as HTMLInputElement).checked)"
        />
        <span>
          📌 将「已拍板」草稿注入稳定上下文（当前 {{ statusCounts.confirmed }} 条）
        </span>
      </label>

      <div class="st-cw-wi-filters" role="group" aria-label="草稿状态分区筛选">
        <button
          type="button"
          class="st-cw-filter-pill"
          :class="{ 'st-cw-filter-pill--active': statusFilter === 'all' }"
          @click="statusFilter = 'all'"
        >
          全部 ({{ statusCounts.all }})
        </button>
        <button
          type="button"
          class="st-cw-filter-pill"
          :class="{ 'st-cw-filter-pill--active': statusFilter === 'confirmed' }"
          @click="statusFilter = 'confirmed'"
        >
          ✅ 已拍板 ({{ statusCounts.confirmed }})
        </button>
        <button
          type="button"
          class="st-cw-filter-pill"
          :class="{ 'st-cw-filter-pill--active': statusFilter === 'proposed' }"
          @click="statusFilter = 'proposed'"
        >
          💡 待确认 ({{ statusCounts.proposed }})
        </button>
        <button
          type="button"
          class="st-cw-filter-pill"
          :class="{ 'st-cw-filter-pill--active': statusFilter === 'open' }"
          @click="statusFilter = 'open'"
        >
          ❓ 待定 ({{ statusCounts.open }})
        </button>
        <button
          type="button"
          class="st-cw-filter-pill"
          :class="{ 'st-cw-filter-pill--active': statusFilter === 'rejected' }"
          @click="statusFilter = 'rejected'"
        >
          🚫 已否决 ({{ statusCounts.rejected }})
        </button>
      </div>

      <input
        v-model="searchQuery"
        class="st-cw-input"
        type="search"
        placeholder="搜索草稿标题或内容…"
      />
    </PanelToolbar>

    <div class="st-cw-panel-scroll">
      <div v-if="filteredItems.length === 0" class="st-cw-empty-state">
        <h3>草稿本还是空的</h3>
        <p>在对话消息的「⋯」菜单中点击「固定到草稿」即可沉淀片段，或点击上方「+ 新建草稿」。</p>
      </div>

      <article
        v-for="item in filteredItems"
        :key="item.id"
        class="st-cw-card st-cw-scratchpad-card"
        :class="`st-cw-scratchpad-card--${resolveItemStatus(item)}`"
      >
        <div class="st-cw-toolbar-row st-cw-justify-between">
          <input
            class="st-cw-input st-cw-flex-1 st-cw-font-semibold"
            type="text"
            :value="item.title"
            aria-label="草稿标题"
            @input="store.updateScratchpadItem(item.id, { title: ($event.target as HTMLInputElement).value })"
          />
          <select
            class="st-cw-select st-cw-scratchpad-status"
            :value="resolveItemStatus(item)"
            aria-label="草稿状态分区"
            @change="handleStatusChange(item.id, $event)"
          >
            <option value="confirmed">✅ 已拍板</option>
            <option value="proposed">💡 待确认</option>
            <option value="open">❓ 待定</option>
            <option value="rejected">🚫 已否决</option>
          </select>
        </div>

        <textarea
          class="st-cw-textarea"
          rows="5"
          :value="item.content"
          aria-label="草稿正文"
          placeholder="记录角色设定片段、世界书条目草案或临时想法…"
          @input="store.updateScratchpadItem(item.id, { content: ($event.target as HTMLTextAreaElement).value })"
        />

        <div class="st-cw-toolbar-row st-cw-justify-between">
          <span class="st-cw-badge">{{ item.content.length }} 字</span>
          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :disabled="!item.content"
              @click="emit('insert-to-chat', item.content)"
            >
              填入对话
            </button>
            <ActionMenu
              :items="getNoteMoreItems(item)"
              aria-label="更多草稿操作"
              @select="(id) => handleNoteMenuSelect(item, id)"
            />
            <TwoStepConfirm
              label="删除"
              confirm-label="确认删除"
              variant="danger"
              @confirm="store.deleteScratchpadItem(item.id)"
            />
          </div>
        </div>
      </article>
    </div>
  </section>
</template>
