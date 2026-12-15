<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { ScratchpadItem, ScratchpadStatus } from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';
import { copyTextToClipboard } from '../utils/browserIo';
import ActionMenu, { type ActionMenuItem } from './shared/ActionMenu.vue';
import PanelToolbar from './shared/PanelToolbar.vue';
import TwoStepConfirm from './shared/TwoStepConfirm.vue';
import WideModal from './shared/WideModal.vue';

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
const editingItemId = ref<string | null>(null);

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

const STATUS_META: Record<ScratchpadStatus, { label: string; badgeClass: string }> = {
  confirmed: { label: '✅ 已拍板', badgeClass: 'st-cw-badge--success' },
  proposed: { label: '💡 待确认', badgeClass: 'st-cw-badge--accent' },
  open: { label: '❓ 待定', badgeClass: '' },
  rejected: { label: '🚫 已否决', badgeClass: 'st-cw-badge--danger' },
};

function resolveItemStatus(item: ScratchpadItem): ScratchpadStatus {
  return item.status ?? 'open';
}

const isGuideCollapsed = computed(
  () => props.store.uiPrefs.collapsedSections['scratchpad_guide'] === true,
);

function toggleGuide(event: Event): void {
  const el = event.target as HTMLDetailsElement | null;
  if (!el) return;
  props.store.setSectionCollapsed('scratchpad_guide', !el.open);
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

const editingItem = computed<ScratchpadItem | null>(() => {
  if (!editingItemId.value) return null;
  return props.store.config.scratchpad.find((i) => i.id === editingItemId.value) ?? null;
});

function handleCreateItem(): void {
  const initialStatus: ScratchpadStatus =
    statusFilter.value === 'all' ? 'open' : statusFilter.value;
  const created = props.store.createScratchpadItem('新建草稿', '', initialStatus);
  if (created?.id) {
    editingItemId.value = created.id;
  }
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
  editingItemId.value = null;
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
      title="📋 草稿本"
      description="跨轮持久共识白板与灵感剪贴板；标为「已拍板」即可常驻上下文防止忘设定。"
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
      <details
        class="st-cw-guide-box"
        :open="!isGuideCollapsed"
        @toggle="toggleGuide"
      >
        <summary class="st-cw-guide-summary">草稿本怎么用？（三步防长对话忘设定）</summary>
        <p class="st-cw-guide-body">
          ① 对话聊出满意片段时，在消息气泡「⋯」点<strong>固定到草稿</strong>；
          ② 敲定的设定标为 <strong>✅ 已拍板</strong> 并勾上方注入开关，即成为跨轮持久共识白板；
          ③ 随时可点<strong>填入对话</strong>继续讨论，或在「⋯」里直接回填至角色描述 / 开场白 / 新世界书条目。
        </p>
      </details>

      <div v-if="filteredItems.length === 0" class="st-cw-empty-state st-cw-empty-state--compact">
        <h3>草稿本还是空的</h3>
        <p>在对话消息的「⋯」菜单中点击「固定到草稿」即可沉淀片段，或点击右上角「+ 新建草稿」。</p>
      </div>

      <article
        v-for="item in filteredItems"
        :key="item.id"
        class="st-cw-card st-cw-compact-card st-cw-scratchpad-card"
        :class="`st-cw-scratchpad-card--${resolveItemStatus(item)}`"
      >
        <div class="st-cw-card-head">
          <button
            type="button"
            class="st-cw-compact-card-trigger"
            title="点击宽窗查看与编辑草稿"
            @click="editingItemId = item.id"
          >
            <span class="st-cw-card-title">{{ item.title || '（未命名草稿）' }}</span>
            <span
              class="st-cw-badge"
              :class="STATUS_META[resolveItemStatus(item)].badgeClass"
            >
              {{ STATUS_META[resolveItemStatus(item)].label }}
            </span>
          </button>

          <div class="st-cw-toolbar-row st-cw-shrink-0">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="editingItemId = item.id"
            >
              编辑
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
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
          </div>
        </div>

        <p
          class="st-cw-card-desc st-cw-line-clamp-2 st-cw-clickable"
          @click="editingItemId = item.id"
        >
          {{ item.content || '（点击编辑填写设定片段或备忘…）' }}
        </p>

        <div class="st-cw-meta-line">
          <span>{{ item.content.length }} 字</span>
          <span>·</span>
          <TwoStepConfirm
            label="删除"
            confirm-label="确认删除"
            variant="ghost"
            @confirm="store.deleteScratchpadItem(item.id)"
          />
        </div>
      </article>
    </div>

    <!-- Centered Wide Modal for Comfortable Scratchpad Editing -->
    <WideModal
      :open="Boolean(editingItem)"
      :title="`📋 编辑草稿：${editingItem?.title || '未命名'}`"
      subtitle="实时自动保存；标为「✅ 已拍板」并开启注入后将常驻上下文。"
      size="lg"
      @close="editingItemId = null"
    >
      <template v-if="editingItem" #header-actions>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :disabled="!editingItem.content"
          @click="
            emit('insert-to-chat', editingItem.content);
            editingItemId = null;
          "
        >
          填入对话
        </button>
        <ActionMenu
          :items="getNoteMoreItems(editingItem)"
          aria-label="更多草稿操作"
          @select="(id) => handleNoteMenuSelect(editingItem!, id)"
        />
      </template>

      <template v-if="editingItem">
        <div class="st-cw-form-grid">
          <div class="st-cw-field">
            <label for="st_cw_sp_modal_title">草稿标题</label>
            <input
              id="st_cw_sp_modal_title"
              class="st-cw-input"
              type="text"
              :value="editingItem.title"
              @input="store.updateScratchpadItem(editingItem.id, { title: ($event.target as HTMLInputElement).value })"
            />
          </div>

          <div class="st-cw-field">
            <label for="st_cw_sp_modal_status">状态分区</label>
            <select
              id="st_cw_sp_modal_status"
              class="st-cw-select"
              :value="resolveItemStatus(editingItem)"
              @change="handleStatusChange(editingItem.id, $event)"
            >
              <option value="confirmed">✅ 已拍板（可注入上下文）</option>
              <option value="proposed">💡 待确认</option>
              <option value="open">❓ 待定</option>
              <option value="rejected">🚫 已否决</option>
            </select>
          </div>

          <div class="st-cw-field st-cw-field--full">
            <label for="st_cw_sp_modal_content">草稿正文（{{ editingItem.content.length }} 字）</label>
            <textarea
              id="st_cw_sp_modal_content"
              class="st-cw-textarea"
              rows="14"
              :value="editingItem.content"
              placeholder="记录角色设定片段、世界书条目草案或已敲定共识…"
              @input="store.updateScratchpadItem(editingItem.id, { content: ($event.target as HTMLTextAreaElement).value })"
            />
          </div>
        </div>
      </template>

      <template v-if="editingItem" #footer>
        <div class="st-cw-toolbar-row st-cw-justify-between st-cw-w-full">
          <TwoStepConfirm
            label="删除此草稿"
            confirm-label="确认删除"
            variant="danger"
            @confirm="
              store.deleteScratchpadItem(editingItem.id);
              editingItemId = null;
            "
          />
          <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--primary" @click="editingItemId = null">
            完成
          </button>
        </div>
      </template>
    </WideModal>
  </section>
</template>
