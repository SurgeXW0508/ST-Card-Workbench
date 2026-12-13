<script setup lang="ts">
import { hasEjs } from '@/domain/templateDirectives';
import { computed, reactive, ref } from 'vue';
import type { WorkbenchStore } from '@/state/workbenchStore';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const searchQuery = ref('');
const expandedPreview = reactive<Record<string, boolean>>({});

const filteredEntries = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  const list = props.store.classifiedPreset.value.checklistEntries;
  if (!q) return list;
  return list.filter(
    (entry) =>
      entry.name.toLowerCase().includes(q) ||
      entry.id.toLowerCase().includes(q) ||
      entry.content.toLowerCase().includes(q),
  );
});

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
</script>

<template>
  <section class="st-cw-panel">
    <div class="st-cw-panel-toolbar">
      <div class="st-cw-banner st-cw-banner--info">
        <span>
          <strong>只读预设滤镜</strong>：预设来源只决定复用哪些提示词条目，实际模型与采样参数跟随酒馆当前连接；绝不修改 SillyTavern 磁盘预设文件。
        </span>
      </div>

      <div v-if="store.missingNamedPreset.value" class="st-cw-banner st-cw-banner--warn">
        <span>
          指定的预设「{{ store.missingNamedPreset.value }}」不存在或已被移除，当前已清空旧快照。请重新选择预设或切换为“跟随酒馆当前预设”。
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

      <div class="st-cw-toolbar-row" style="justify-content: space-between;">
        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            :disabled="store.classifiedPreset.value.checklistEntries.length === 0"
            @click="store.selectEnabledPresetPrompts()"
          >
            勾选预设已启用条目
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

        <span class="st-cw-badge st-cw-badge--accent">
          已保留 {{ store.retainedPresetEntryCount.value }} / {{ store.classifiedPreset.value.checklistEntries.length }}
        </span>
      </div>

      <input
        v-model="searchQuery"
        class="st-cw-input"
        type="search"
        placeholder="搜索预设条目名称、ID 或正文…"
      />
    </div>

    <div class="st-cw-panel-scroll">
      <div
        v-if="!store.presetReaderAvailable.value"
        class="st-cw-empty-state"
      >
        <h3>预设条目读取不可用（不影响基础对话）</h3>
        <p>
          当前环境未检测到 <code>window.TavernHelper</code> 只读预设接口。您仍可正常使用写卡对话与提示词积木；启用 JS-Slash-Runner 后点击“刷新”即可启用预设滤镜。
        </p>
      </div>

      <div
        v-else-if="filteredEntries.length === 0"
        class="st-cw-empty-state"
      >
        <h3>暂无可展示的非占位符预设条目</h3>
        <p>角色卡与世界书占位符已自动过滤，仅展示可独立复用的文本条目。</p>
      </div>

      <article
        v-for="entry in filteredEntries"
        :key="entry.id"
        class="st-cw-card"
        :class="{ 'st-cw-card--active': store.selectedPresetPromptIds.value.has(entry.id) }"
      >
        <div class="st-cw-card-head">
          <label class="st-cw-card-title-row" style="cursor: pointer;">
            <input
              type="checkbox"
              class="st-cw-checkbox"
              :checked="store.selectedPresetPromptIds.value.has(entry.id)"
              @change="store.togglePresetPrompt(entry.id)"
            />
            <span class="st-cw-card-title">{{ entry.name }}</span>
          </label>

          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            @click="toggleContentPeek(entry.id)"
          >
            {{ expandedPreview[entry.id] ? '收起正文' : '查看正文' }}
          </button>
        </div>

        <div class="st-cw-card-badges">
          <span v-if="hasEjs(entry.content)" class="st-cw-badge st-cw-badge--warn">[EJS]</span>
          <span class="st-cw-badge">{{ entry.role }}</span>
          <span
            class="st-cw-badge"
            :class="entry.originalEnabled ? 'st-cw-badge--success' : ''"
          >
            原预设：{{ entry.originalEnabled ? '启用' : '关闭' }}
          </span>
          <span
            class="st-cw-badge"
            :class="entry.bucket === 'post_history' ? 'st-cw-badge--warn' : 'st-cw-badge--accent'"
          >
            {{ entry.placementLabel }}
          </span>
          <span class="st-cw-badge">{{ entry.charCount }} 字</span>
        </div>

        <pre v-if="expandedPreview[entry.id]" class="st-cw-preview-item-body">{{ entry.content || '（空条目）' }}</pre>
      </article>
    </div>
  </section>
</template>
