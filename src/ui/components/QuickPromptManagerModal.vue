<script setup lang="ts">
import { computed, ref } from 'vue';
import type { QuickPromptAction } from '@/types';
import type { ActiveQuickPromptChip, WorkbenchStore } from '@/state/workbenchStore';
import TwoStepConfirm from './shared/TwoStepConfirm.vue';
import WideModal from './shared/WideModal.vue';

const props = defineProps<{
  open: boolean;
  store: WorkbenchStore;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

interface CustomDraftForm {
  id?: string;
  label: string;
  category: string;
  action: QuickPromptAction;
  prompt: string;
}

const MAX_VISIBLE_PRESETS = [3, 4, 5, 6, 8, 10] as const;

const editingForm = ref<CustomDraftForm | null>(null);
const formError = ref<string | null>(null);
const draggingKey = ref<string | null>(null);
const dragOverKey = ref<string | null>(null);

const allItems = computed(() => props.store.allQuickPrompts.value);
const visibleCount = computed(() => props.store.activeQuickPrompts.value.length);

const currentMaxVisibleSelect = computed(() => {
  const val = props.store.quickPromptMaxVisible.value;
  return val === null ? '' : String(val);
});

function startCreateCustom(): void {
  formError.value = null;
  editingForm.value = {
    label: '',
    category: '',
    action: 'fill',
    prompt: '',
  };
}

function startEditCustom(chip: ActiveQuickPromptChip): void {
  if (chip.source !== 'custom') return;
  formError.value = null;
  editingForm.value = {
    id: chip.id,
    label: chip.label,
    category: chip.category ?? '',
    action: chip.action,
    prompt: chip.prompt,
  };
}

function clonePackChipAsCustom(chip: ActiveQuickPromptChip): void {
  formError.value = null;
  editingForm.value = {
    label: chip.label,
    category: chip.packName,
    action: 'fill',
    prompt: chip.prompt,
  };
}

function cancelForm(): void {
  editingForm.value = null;
  formError.value = null;
}

function submitForm(): void {
  if (!editingForm.value) return;
  if (!editingForm.value.label.trim()) {
    formError.value = '请填写快捷按钮标题。';
    return;
  }
  if (!editingForm.value.prompt.trim()) {
    formError.value = '请填写快捷指令正文内容。';
    return;
  }
  props.store.saveCustomQuickPrompt({
    id: editingForm.value.id,
    label: editingForm.value.label,
    category: editingForm.value.category || undefined,
    action: editingForm.value.action,
    prompt: editingForm.value.prompt,
  });
  editingForm.value = null;
  formError.value = null;
}

function togglePin(chip: ActiveQuickPromptChip, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked;
  props.store.setQuickPromptHidden(chip.key, !checked);
}

function toggleAction(chip: ActiveQuickPromptChip): void {
  const nextAction: QuickPromptAction = chip.action === 'send' ? 'fill' : 'send';
  if (chip.source === 'custom') {
    props.store.saveCustomQuickPrompt({
      id: chip.id,
      label: chip.label,
      prompt: chip.prompt,
      category: chip.category,
      action: nextAction,
    });
  } else {
    props.store.setPackCapsuleAction(chip.packId, chip.id, nextAction);
  }
}

function handleMaxVisibleChange(event: Event): void {
  const raw = (event.target as HTMLSelectElement).value.trim();
  if (!raw) {
    props.store.setQuickPromptMaxVisible(null);
    return;
  }
  const n = Math.floor(Number(raw));
  props.store.setQuickPromptMaxVisible(Number.isFinite(n) && n > 0 ? n : null);
}

function moveItem(index: number, direction: 'up' | 'down'): void {
  const keys = allItems.value.map((c) => c.key);
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= keys.length) return;
  const [moved] = keys.splice(index, 1);
  keys.splice(target, 0, moved);
  props.store.setQuickPromptOrder(keys);
}

function handleDragStart(key: string, event: DragEvent): void {
  draggingKey.value = key;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', key);
  }
}

function handleDragOver(key: string, event: DragEvent): void {
  if (!draggingKey.value || draggingKey.value === key) return;
  event.preventDefault();
  dragOverKey.value = key;
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'move';
  }
}

function handleDragLeave(key: string): void {
  if (dragOverKey.value === key) {
    dragOverKey.value = null;
  }
}

function handleDrop(targetKey: string, event: DragEvent): void {
  event.preventDefault();
  const sourceKey = draggingKey.value || event.dataTransfer?.getData('text/plain') || '';
  draggingKey.value = null;
  dragOverKey.value = null;
  if (!sourceKey || sourceKey === targetKey) return;

  const keys = allItems.value.map((c) => c.key);
  const fromIdx = keys.indexOf(sourceKey);
  const toIdx = keys.indexOf(targetKey);
  if (fromIdx < 0 || toIdx < 0) return;

  const [moved] = keys.splice(fromIdx, 1);
  keys.splice(toIdx, 0, moved);
  props.store.setQuickPromptOrder(keys);
}

function handleDragEnd(): void {
  draggingKey.value = null;
  dragOverKey.value = null;
}

function handleClose(): void {
  editingForm.value = null;
  formError.value = null;
  emit('close');
}
</script>

<template>
  <WideModal
    :open="open"
    title="⚡ 快捷指令栏管理"
    subtitle="自由勾选固定/隐藏输入框上方的快捷指令、拖拽调整展示顺序、控制固定展示数量，或新增独立自定义指令。"
    size="lg"
    :close-on-backdrop="!editingForm"
    @close="handleClose"
  >
    <template #header-actions>
      <button
        v-if="!editingForm"
        type="button"
        class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
        @click="startCreateCustom"
      >
        + 新建自定义指令
      </button>
    </template>

    <!-- Create / Edit Standalone Custom Quick Prompt -->
    <div v-if="editingForm" class="st-cw-card">
      <div class="st-cw-toolbar-row st-cw-justify-between">
        <strong>{{ editingForm.id ? '编辑自定义快捷指令' : '新建自定义快捷指令' }}</strong>
        <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost" @click="cancelForm">
          返回列表
        </button>
      </div>

      <div v-if="formError" class="st-cw-banner st-cw-banner--danger">
        <span>{{ formError }}</span>
      </div>

      <div class="st-cw-form-grid">
        <div class="st-cw-field">
          <label for="st_cw_cqp_label">按钮标题 *</label>
          <input
            id="st_cw_cqp_label"
            v-model="editingForm.label"
            class="st-cw-input"
            type="text"
            placeholder="例如：✨ 润色对白口吻"
          />
        </div>

        <div class="st-cw-field">
          <label for="st_cw_cqp_action">点击行为</label>
          <select id="st_cw_cqp_action" v-model="editingForm.action" class="st-cw-select">
            <option value="fill">✎ 填入输入框（推荐，确认后再发）</option>
            <option value="send">⚡ 点击立即发送</option>
          </select>
        </div>

        <div class="st-cw-field st-cw-field--full">
          <label for="st_cw_cqp_cat">分组备注（选填）</label>
          <input
            id="st_cw_cqp_cat"
            v-model="editingForm.category"
            class="st-cw-input"
            type="text"
            placeholder="例如：日常润色 / 世界书核对"
          />
        </div>

        <div class="st-cw-field st-cw-field--full">
          <label for="st_cw_cqp_prompt">指令正文 *</label>
          <textarea
            id="st_cw_cqp_prompt"
            v-model="editingForm.prompt"
            class="st-cw-textarea"
            rows="6"
            placeholder="点击该快捷按钮时填入输入框（或发送）的指令内容…"
          />
        </div>
      </div>

      <div class="st-cw-toolbar-row st-cw-justify-end">
        <button type="button" class="st-cw-btn st-cw-btn--sm" @click="cancelForm">取消</button>
        <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--primary" @click="submitForm">
          保存快捷指令
        </button>
      </div>
    </div>

    <!-- Main Pin / Hide / Drag-Sort List -->
    <template v-else>
      <div class="st-cw-qp-toolbar">
        <div class="st-cw-toolbar-row st-cw-toolbar-row--wrap">
          <label class="st-cw-inline-check" for="st_cw_qp_max_visible">
            <span class="st-cw-text-xs st-cw-text-secondary">固定展示数量上限：</span>
            <select
              id="st_cw_qp_max_visible"
              class="st-cw-select st-cw-select--auto"
              :value="currentMaxVisibleSelect"
              @change="handleMaxVisibleChange"
            >
              <option value="">不限（全部平铺）</option>
              <option v-for="n in MAX_VISIBLE_PRESETS" :key="n" :value="String(n)">
                最多显示 {{ n }} 条（其余进「更多」）
              </option>
            </select>
          </label>
          <span class="st-cw-badge st-cw-badge--accent">
            已固定 {{ visibleCount }} / {{ allItems.length }} 条
          </span>
        </div>

        <TwoStepConfirm
          label="重置排序与显示"
          confirm-label="确认重置"
          variant="ghost"
          @confirm="store.resetQuickPromptBarPrefs()"
        />
      </div>

      <p class="st-cw-card-desc">
        提示：按住左侧 <strong>⋮⋮</strong> 可直接拖动排序（或点 ↑ / ↓ 微调）；取消勾选即可隐藏不再常用的默认条，不会改动原积木。
      </p>

      <div v-if="allItems.length === 0" class="st-cw-empty-state st-cw-empty-state--compact">
        <h3>当前没有可用的快捷指令</h3>
        <p>可点击右上角「+ 新建自定义指令」，或在「设置 → 积木」启用带有快捷胶囊的提示词积木。</p>
      </div>

      <div v-else class="st-cw-qp-list">
        <div
          v-for="(chip, idx) in allItems"
          :key="chip.key"
          class="st-cw-qp-row"
          :class="{
            'st-cw-qp-row--hidden': chip.hidden,
            'st-cw-qp-row--dragging': draggingKey === chip.key,
            'st-cw-qp-row--dragover': dragOverKey === chip.key,
          }"
          draggable="true"
          @dragstart="handleDragStart(chip.key, $event)"
          @dragover="handleDragOver(chip.key, $event)"
          @dragleave="handleDragLeave(chip.key)"
          @drop="handleDrop(chip.key, $event)"
          @dragend="handleDragEnd"
        >
          <span class="st-cw-qp-drag-handle" title="拖动调整快捷栏排序" aria-hidden="true">⋮⋮</span>

          <label class="st-cw-inline-check st-cw-shrink-0" :title="chip.hidden ? '勾选以显示在输入框上方' : '取消勾选以从快捷栏隐藏'">
            <input
              type="checkbox"
              class="st-cw-checkbox"
              :checked="!chip.hidden"
              @change="togglePin(chip, $event)"
            />
          </label>

          <div class="st-cw-qp-row-main">
            <div class="st-cw-qp-row-head">
              <strong class="st-cw-qp-row-title">{{ chip.label }}</strong>
              <span
                class="st-cw-badge"
                :class="chip.source === 'custom' ? 'st-cw-badge--success' : ''"
              >
                {{ chip.source === 'custom' ? chip.packName : `积木：${chip.packName}` }}
              </span>
              <button
                type="button"
                class="st-cw-badge st-cw-clickable"
                :class="chip.action === 'send' ? 'st-cw-badge--warn' : 'st-cw-badge--accent'"
                :title="chip.action === 'send' ? '点击切换为「填入输入框」' : '点击切换为「立即发送」'"
                @click="toggleAction(chip)"
              >
                {{ chip.action === 'send' ? '⚡ 立即发送' : '✎ 填入输入框' }}
              </button>
            </div>
            <p class="st-cw-qp-row-preview">{{ chip.prompt }}</p>
          </div>

          <div class="st-cw-toolbar-row st-cw-shrink-0">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              title="上移"
              :disabled="idx === 0"
              @click="moveItem(idx, 'up')"
            >
              ↑
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              title="下移"
              :disabled="idx === allItems.length - 1"
              @click="moveItem(idx, 'down')"
            >
              ↓
            </button>
            <template v-if="chip.source === 'custom'">
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                @click="startEditCustom(chip)"
              >
                编辑
              </button>
              <TwoStepConfirm
                label="删除"
                confirm-label="确认删除"
                variant="danger"
                @confirm="store.deleteCustomQuickPrompt(chip.id)"
              />
            </template>
            <button
              v-else
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              title="复制为独立自定义指令以便自由修改文案"
              @click="clonePackChipAsCustom(chip)"
            >
              另存自定义
            </button>
          </div>
        </div>
      </div>
    </template>
  </WideModal>
</template>
