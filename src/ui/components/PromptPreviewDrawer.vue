<script setup lang="ts">
import { reactive, ref } from 'vue';
import type { WorkbenchStore } from '@/state/workbenchStore';

defineProps<{
  store: WorkbenchStore;
}>();

const emit = defineEmits<{
  (e: 'open-preset-tab'): void;
  (e: 'open-packs-tab'): void;
}>();

// Collapsed by default per Architecture Anchor 5 & ACTIVE_PHASE_SPEC section 5.3.
const isDrawerOpen = ref(false);
const isPreviewOpen = ref(false);
const expandedItems = reactive<Record<number, boolean>>({});

function toggleItem(index: number): void {
  expandedItems[index] = !expandedItems[index];
}

function formatCompactCount(n: number): string {
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1)}k`;
  }
  return String(n);
}

function sourceBadgeClass(badge: string): string {
  switch (badge) {
    case 'Preset':
      return 'st-cw-badge--accent';
    case 'Pack':
      return 'st-cw-badge--success';
    case 'Card':
      return 'st-cw-badge--accent';
    case 'Protocol':
      return 'st-cw-badge--warn';
    case 'User':
      return 'st-cw-badge--warn';
    default:
      return '';
  }
}
</script>

<template>
  <div class="st-cw-summary-wrap">
    <button
      type="button"
      class="st-cw-summary-bar"
      :aria-expanded="isDrawerOpen"
      @click="isDrawerOpen = !isDrawerOpen"
    >
      <div class="st-cw-summary-pills">
        <span
          class="st-cw-badge"
          :class="store.missingNamedPreset.value ? 'st-cw-badge--warn' : 'st-cw-badge--accent'"
          title="当前映射预设（仅用于复用提示词条目）"
        >
          🎛️ {{ store.missingNamedPreset.value ? `预设缺失: ${store.missingNamedPreset.value}` : (store.resolvedPresetName.value || '未读取预设') }}
        </span>
        <span class="st-cw-badge" title="保留的预设条目数 / 可选总数">
          预设 {{ store.retainedPresetEntryCount.value }}/{{ store.classifiedPreset.value.checklistEntries.length }}
        </span>
        <span class="st-cw-badge st-cw-badge--success" title="当前启用的提示词积木数">
          积木 {{ store.enabledPacks.value.length }}
        </span>
        <span
          v-if="store.boundAsset.value"
          class="st-cw-badge st-cw-badge--accent"
          title="常驻只读角色卡目录与当前协作协议模式"
        >
          📇 目录({{ store.authoringMode.value === 'patch' ? '改卡' : '讨论' }})
        </span>
        <span class="st-cw-badge" title="预计组装字符与 Token 估算">
          {{ formatCompactCount(store.assembledPreview.value.totalChars) }} 字 · ~{{ formatCompactCount(store.assembledPreview.value.estimatedTokens) }} tok
        </span>
      </div>
      <span class="st-cw-badge">{{ isDrawerOpen ? '收起 ▲' : '展开 ▼' }}</span>
    </button>

    <div v-if="isDrawerOpen" class="st-cw-summary-drawer">
      <div class="st-cw-toolbar-row" style="justify-content: space-between;">
        <span style="font-size: 12px; font-weight: 600; color: var(--st-cw-text-secondary);">
          快速开关：预设滤镜（仅复用条目，参数跟随当前连接）
        </span>
        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            @click="store.refreshHostPresets()"
          >
            刷新
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="emit('open-preset-tab')"
          >
            打开完整滤镜
          </button>
        </div>
      </div>

      <div v-if="store.missingNamedPreset.value" class="st-cw-banner st-cw-banner--warn">
        <span>指定的预设「{{ store.missingNamedPreset.value }}」不存在，未沿用旧快照。</span>
      </div>

      <div
        v-else-if="store.classifiedPreset.value.checklistEntries.length > 0"
        class="st-cw-quick-toggles"
      >
        <button
          v-for="entry in store.classifiedPreset.value.checklistEntries"
          :key="entry.id"
          type="button"
          class="st-cw-chip-toggle"
          :class="{ 'st-cw-chip-toggle--on': store.selectedPresetPromptIds.value.has(entry.id) }"
          :title="`${entry.name} · ${entry.role} · ${entry.placementLabel} (${entry.charCount} 字)`"
          @click="store.togglePresetPrompt(entry.id)"
        >
          <span>{{ store.selectedPresetPromptIds.value.has(entry.id) ? '✓' : '+' }}</span>
          <span>{{ entry.name }}</span>
        </button>
      </div>
      <div v-else style="font-size: 12px; color: var(--st-cw-text-muted);">
        {{ store.presetReaderAvailable.value ? '当前未读取到可用预设条目（仍可单独使用提示词积木进行对话）。' : '未检测到酒馆助手，暂无法读取预设条目；基础写卡对话与提示词积木不受影响。' }}
      </div>

      <hr class="st-cw-divider" />

      <div class="st-cw-toolbar-row" style="justify-content: space-between;">
        <span style="font-size: 12px; font-weight: 600; color: var(--st-cw-text-secondary);">
          快速开关：提示词积木
        </span>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          @click="emit('open-packs-tab')"
        >
          管理积木
        </button>
      </div>

      <div class="st-cw-quick-toggles">
        <button
          v-for="pack in store.config.promptPacks"
          :key="pack.id"
          type="button"
          class="st-cw-chip-toggle"
          :class="{ 'st-cw-chip-toggle--on': pack.enabled }"
          @click="store.togglePackEnabled(pack.id)"
        >
          <span>{{ pack.enabled ? '✓' : '+' }}</span>
          <span>{{ pack.name }}</span>
        </button>
      </div>

      <hr class="st-cw-divider" />

      <div class="st-cw-toolbar-row" style="justify-content: space-between;">
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          @click="isPreviewOpen = !isPreviewOpen"
        >
          {{ isPreviewOpen ? '隐藏最终发送预览 ▲' : `查看最终发送顺序预览 (${store.assembledPreview.value.items.length} 段) ▼` }}
        </button>
        <span style="font-size: 12px; color: var(--st-cw-text-muted);">
          共 {{ store.assembledPreview.value.totalChars }} 字符 / 约 {{ store.assembledPreview.value.estimatedTokens }} tokens
        </span>
      </div>

      <div v-if="isPreviewOpen" class="st-cw-preview-list">
        <div
          v-if="store.assembledPreview.value.items.length === 0"
          style="font-size: 12px; color: var(--st-cw-text-muted); padding: 6px 0;"
        >
          当前没有待发送段落。启用积木、勾选预设条目或在下方输入内容后即可实时预览。
        </div>
        <div
          v-for="(item, idx) in store.assembledPreview.value.items"
          :key="`${item.source}-${idx}`"
          class="st-cw-preview-item"
        >
          <button
            type="button"
            class="st-cw-preview-item-head"
            @click="toggleItem(idx)"
          >
            <div class="st-cw-summary-pills">
              <span class="st-cw-badge">#{{ idx + 1 }}</span>
              <span class="st-cw-badge" :class="sourceBadgeClass(item.sourceBadge)">
                [{{ item.sourceBadge }}]
              </span>
              <span class="st-cw-badge">{{ item.role }}</span>
              <span style="font-weight: 600;">{{ item.sourceName }}</span>
              <span style="color: var(--st-cw-text-muted);">{{ item.placementLabel }}</span>
            </div>
            <span class="st-cw-badge">
              {{ item.charCount }} 字 {{ expandedItems[idx] ? '▲' : '▼' }}
            </span>
          </button>
          <pre v-if="expandedItems[idx]" class="st-cw-preview-item-body">{{ item.content }}</pre>
        </div>
      </div>
    </div>
  </div>
</template>
