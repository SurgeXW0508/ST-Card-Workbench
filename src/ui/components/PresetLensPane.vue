<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import type { WorkbenchStore } from '@/state/workbenchStore';
import {
  computeGroupToggleSelection,
  computeTristate,
  type PresetEntryGroup,
  type PresetGroupItem,
} from '@/domain/uiPrimitives';
import PanelToolbar from './shared/PanelToolbar.vue';

const props = defineProps<{
  store: WorkbenchStore;
}>();

type PresetFilterKind = 'all' | 'selected' | 'original_enabled' | 'macro_or_ejs';

const searchQuery = ref('');
const activeFilter = ref<PresetFilterKind>('all');
const expandedPreview = reactive<Record<string, boolean>>({});
/** Explicit user open/close overrides keyed by `<presetName>::<groupId>` */
const groupOpenOverrides = reactive<Record<string, boolean>>({});

const macroStatusByEntryId = computed(() => {
  const map = new Map<string, string>();
  for (const seg of props.store.assembledPreview.value.items) {
    if (seg.presetEntryId) {
      map.set(seg.presetEntryId, seg.macroStatus);
    }
  }
  return map;
});

function matchesFilter(item: PresetGroupItem): boolean {
  const q = searchQuery.value.trim().toLowerCase();
  if (q) {
    const hay = `${item.entry.name}\n${item.entry.id}\n${item.entry.content}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }

  switch (activeFilter.value) {
    case 'selected':
      return item.isSelectable && props.store.selectedPresetPromptIds.value.has(item.entry.id);
    case 'original_enabled':
      return item.isSelectable && item.entry.originalEnabled;
    case 'macro_or_ejs':
      return item.hasMacros || item.hasEjs;
    default:
      return true;
  }
}

const filteredGroups = computed(() => {
  const out: Array<{
    group: PresetEntryGroup;
    visibleItems: PresetGroupItem[];
    selectedInGroup: number;
    tristate: 'unchecked' | 'indeterminate' | 'checked';
  }> = [];

  for (const group of props.store.groupedPreset.value.groups) {
    const visibleItems = group.items.filter(matchesFilter);
    if (visibleItems.length === 0) continue;
    const selectedInGroup = group.selectableIds.filter((id) =>
      props.store.selectedPresetPromptIds.value.has(id),
    ).length;
    out.push({
      group,
      visibleItems,
      selectedInGroup,
      tristate: computeTristate(selectedInGroup, group.selectableIds.length),
    });
  }
  return out;
});

function groupKey(groupId: string): string {
  return `${props.store.resolvedPresetName.value || '__none__'}::${groupId}`;
}

/**
 * Default fold rule (user preference):
 * - Searching or filtering by "已选" auto-expands matching groups.
 * - Explicit user toggle overrides take priority.
 * - Otherwise: groups with >= 1 selected entry expand by default; unselected groups collapse by default.
 */
function isGroupExpanded(bucket: { group: PresetEntryGroup; selectedInGroup: number }): boolean {
  if (searchQuery.value.trim().length > 0 || activeFilter.value === 'selected') {
    return true;
  }
  const key = groupKey(bucket.group.id);
  const override = groupOpenOverrides[key];
  if (typeof override === 'boolean') {
    return override;
  }
  return bucket.selectedInGroup > 0;
}

function handleGroupToggleEvent(groupId: string, event: Event): void {
  if (searchQuery.value.trim().length > 0 || activeFilter.value === 'selected') {
    return;
  }
  const el = event.target as HTMLDetailsElement | null;
  if (!el) return;
  groupOpenOverrides[groupKey(groupId)] = el.open;
}

const allGroupsExpanded = computed(
  () =>
    filteredGroups.value.length > 0 &&
    filteredGroups.value.every((bucket) => isGroupExpanded(bucket)),
);

function toggleAllGroups(): void {
  const expand = !allGroupsExpanded.value;
  for (const bucket of filteredGroups.value) {
    groupOpenOverrides[groupKey(bucket.group.id)] = expand;
  }
}

function handleToggleGroup(group: PresetEntryGroup): void {
  if (group.selectableIds.length === 0) return;
  const nextIds = computeGroupToggleSelection(
    group.selectableIds,
    props.store.selectedPresetPromptIds.value,
  );
  props.store.setSelectedPresetPrompts(nextIds);
}

function toggleContentPeek(id: string): void {
  expandedPreview[id] = !expandedPreview[id];
}

function handleSourceModeChange(event: Event): void {
  const target = event.target as HTMLSelectElement;
  props.store.setPresetSourceMode(target.value === 'named' ? 'named' : 'in_use');
}

function handleNamedPresetChange(event: Event): void {
  const target = event.target as HTMLSelectElement;
  props.store.setSelectedNamedPreset(target.value);
}

function getMacroBadgeLabel(item: PresetGroupItem): string | null {
  if (!item.hasMacros) return null;
  if (props.store.activeCompatLevel.value === 'isolated') return '含宏（隔离未展开）';
  const status = macroStatusByEntryId.value.get(item.entry.id);
  if (status === 'resolved') return '宏已解析';
  if (status === 'fallback_error') return '宏回退';
  return '含宏';
}
</script>

<template>
  <section class="st-cw-panel">
    <PanelToolbar
      title="预设条目"
      description="从酒馆预设按组挑选要复用的提示词条目（完全隔离 · 只读投影，绝不修改磁盘上的原酒馆预设）。"
    >
      <div v-if="store.missingNamedPreset.value" class="st-cw-banner st-cw-banner--warn">
        <span>
          指定的预设「{{ store.missingNamedPreset.value }}」不存在或已被移除，已清空旧快照。请重新选择或切换为跟随当前预设。
        </span>
      </div>

      <div class="st-cw-form-grid">
        <div class="st-cw-field">
          <label for="st_cw_preset_mode">预设来源</label>
          <select
            id="st_cw_preset_mode"
            class="st-cw-select"
            :value="store.config.presetSourceMode"
            @change="handleSourceModeChange"
          >
            <option value="in_use">跟随酒馆当前预设 (in_use)</option>
            <option value="named">指定名称预设</option>
          </select>
        </div>

        <div v-if="store.config.presetSourceMode === 'named'" class="st-cw-field">
          <label for="st_cw_preset_named">选择预设</label>
          <select
            id="st_cw_preset_named"
            class="st-cw-select"
            :value="store.config.selectedNamedPreset"
            @change="handleNamedPresetChange"
          >
            <option
              v-if="store.missingNamedPreset.value"
              :value="store.missingNamedPreset.value"
            >
              {{ store.missingNamedPreset.value }}（不存在）
            </option>
            <option
              v-for="name in store.availablePresets.value"
              :key="name"
              :value="name"
            >
              {{ name }}
            </option>
          </select>
        </div>

        <div v-else class="st-cw-field">
          <label>当前解析预设名</label>
          <input
            class="st-cw-input"
            type="text"
            readonly
            :value="store.loadedPresetName.value || '（未读取到活动预设）'"
          />
        </div>
      </div>

      <div class="st-cw-toolbar-row st-cw-justify-between st-cw-toolbar-row--wrap">
        <div class="st-cw-toolbar-row st-cw-toolbar-row--wrap">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            :disabled="store.selectablePresetEntryCount.value === 0"
            @click="store.selectEnabledPresetPrompts()"
          >
            勾选原预设已启用
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="store.retainedPresetEntryCount.value === 0"
            @click="store.clearSelectedPresetPrompts()"
          >
            全部清空
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            @click="store.refreshHostPresets()"
          >
            刷新
          </button>
        </div>

        <div class="st-cw-toolbar-row">
          <button
            v-if="filteredGroups.length > 0"
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            :aria-expanded="allGroupsExpanded"
            @click="toggleAllGroups"
          >
            {{ allGroupsExpanded ? '全部折叠' : '全部展开' }}
          </button>
          <span class="st-cw-badge st-cw-badge--accent">
            已选 {{ store.retainedPresetEntryCount.value }} / {{ store.selectablePresetEntryCount.value }}
          </span>
        </div>
      </div>

      <div class="st-cw-wi-filters" role="group" aria-label="预设条目筛选">
        <button
          type="button"
          class="st-cw-filter-pill"
          :class="{ 'st-cw-filter-pill--active': activeFilter === 'all' }"
          @click="activeFilter = 'all'"
        >
          全部
        </button>
        <button
          type="button"
          class="st-cw-filter-pill"
          :class="{ 'st-cw-filter-pill--active': activeFilter === 'selected' }"
          @click="activeFilter = 'selected'"
        >
          已选 ({{ store.retainedPresetEntryCount.value }})
        </button>
        <button
          type="button"
          class="st-cw-filter-pill"
          :class="{ 'st-cw-filter-pill--active': activeFilter === 'original_enabled' }"
          @click="activeFilter = 'original_enabled'"
        >
          原预设启用
        </button>
        <button
          type="button"
          class="st-cw-filter-pill"
          :class="{ 'st-cw-filter-pill--active': activeFilter === 'macro_or_ejs' }"
          @click="activeFilter = 'macro_or_ejs'"
        >
          含宏或 EJS
        </button>
      </div>

      <input
        v-model="searchQuery"
        class="st-cw-input"
        type="search"
        placeholder="搜索预设条目名称、ID 或正文…"
      />
    </PanelToolbar>

    <div class="st-cw-panel-scroll">
      <div
        v-if="!store.presetReaderAvailable.value"
        class="st-cw-empty-state"
      >
        <h3>预设条目读取不可用（不影响基础对话）</h3>
        <p>
          当前环境未检测到 <code>window.TavernHelper</code> 只读预设接口。仍可正常使用写卡对话与提示词积木；启用酒馆助手后点击「刷新」即可加载预设条目。
        </p>
      </div>

      <div
        v-else-if="filteredGroups.length === 0"
        class="st-cw-empty-state"
      >
        <h3>没有匹配的预设条目</h3>
        <p>角色卡与世界书占位符已自动过滤；可尝试清空搜索词或切换筛选条件。</p>
      </div>

      <details
        v-for="bucket in filteredGroups"
        :key="bucket.group.id"
        class="st-cw-preset-group"
        :class="{ 'st-cw-preset-group--has-selected': bucket.selectedInGroup > 0 }"
        :open="isGroupExpanded(bucket)"
        @toggle="handleGroupToggleEvent(bucket.group.id, $event)"
      >
        <summary class="st-cw-preset-group-head">
          <div class="st-cw-preset-group-left">
            <label class="st-cw-inline-check" @click.stop>
              <input
                type="checkbox"
                class="st-cw-checkbox"
                :disabled="bucket.group.selectableIds.length === 0"
                :checked="bucket.tristate === 'checked'"
                :indeterminate.prop="bucket.tristate === 'indeterminate'"
                @change="handleToggleGroup(bucket.group)"
              />
              <strong class="st-cw-preset-group-title">{{ bucket.group.title }}</strong>
            </label>
          </div>
          <span
            class="st-cw-badge"
            :class="bucket.selectedInGroup > 0 ? 'st-cw-badge--accent' : ''"
          >
            {{ bucket.selectedInGroup }} / {{ bucket.group.selectableIds.length }}
          </span>
        </summary>

        <div class="st-cw-preset-group-list">
          <article
            v-for="item in bucket.visibleItems"
            :key="item.entry.id"
            class="st-cw-card st-cw-preset-item"
            :class="{
              'st-cw-card--active st-cw-preset-item--selected':
                item.isSelectable && store.selectedPresetPromptIds.value.has(item.entry.id),
              'st-cw-preset-item--unselected':
                item.isSelectable && !store.selectedPresetPromptIds.value.has(item.entry.id),
              'st-cw-card--muted': !item.isSelectable,
            }"
          >
            <div class="st-cw-card-head">
              <label class="st-cw-inline-check st-cw-card-title-row st-cw-clickable">
                <input
                  type="checkbox"
                  class="st-cw-checkbox"
                  :disabled="!item.isSelectable"
                  :checked="item.isSelectable && store.selectedPresetPromptIds.value.has(item.entry.id)"
                  @change="store.togglePresetPrompt(item.entry.id)"
                />
                <span class="st-cw-card-title">{{ item.entry.name }}</span>
                <span
                  v-if="item.isSelectable && store.selectedPresetPromptIds.value.has(item.entry.id)"
                  class="st-cw-badge st-cw-badge--accent"
                >
                  ✓ 已启用
                </span>
              </label>

              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                @click="toggleContentPeek(item.entry.id)"
              >
                {{ expandedPreview[item.entry.id] ? '收起正文' : '查看正文' }}
              </button>
            </div>

            <div class="st-cw-card-badges">
              <span v-if="item.isEmpty" class="st-cw-badge">空条目（不可选）</span>
              <span
                class="st-cw-badge"
                :class="item.entry.bucket === 'post_history' ? 'st-cw-badge--warn' : 'st-cw-badge--accent'"
                :title="item.positionTooltip"
              >
                {{ item.positionShortLabel }}
              </span>
              <span class="st-cw-badge">{{ item.entry.role }}</span>
              <span
                class="st-cw-badge"
                :class="item.entry.originalEnabled ? 'st-cw-badge--success' : ''"
              >
                原预设：{{ item.entry.originalEnabled ? '启用' : '关闭' }}
              </span>
              <span
                v-if="getMacroBadgeLabel(item)"
                class="st-cw-badge st-cw-badge--success"
              >
                {{ getMacroBadgeLabel(item) }}
              </span>
              <span
                v-if="item.hasEjs"
                class="st-cw-badge"
                :class="store.activeCompatLevel.value === 'full' ? 'st-cw-badge--accent' : 'st-cw-badge--warn'"
                title="包含 EJS 模板语法（<% ... %>），仅在「完整」兼容档由 ST-Prompt-Template 渲染"
              >
                {{ store.activeCompatLevel.value === 'full' ? 'EJS · 完整档生效' : 'EJS · 仅完整档渲染' }}
              </span>
              <span class="st-cw-badge">{{ item.entry.charCount }} 字</span>
            </div>

            <pre v-if="expandedPreview[item.entry.id]" class="st-cw-preview-item-body">{{ item.entry.content || '（空条目）' }}</pre>
          </article>
        </div>
      </details>
    </div>
  </section>
</template>
