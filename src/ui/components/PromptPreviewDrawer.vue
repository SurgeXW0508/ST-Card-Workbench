<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import type { CompatLevel, PromptPreviewStage } from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const emit = defineEmits<{
  (e: 'open-preset-tab'): void;
  (e: 'open-packs-tab'): void;
  (e: 'open-compat-tab'): void;
}>();

// Collapsed by default per Architecture Anchor 5 & Phase 6 §4.2.
const isDrawerOpen = ref(false);
const previewStage = ref<PromptPreviewStage>('processed');
const pendingFullCompatConfirm = ref(false);
const expandedItems = reactive<Record<number, boolean>>({});

type DrawerSectionKey = 'drawer_sources' | 'drawer_compat' | 'drawer_preview';

const DEFAULT_SECTION_COLLAPSED: Record<DrawerSectionKey, boolean> = {
  drawer_sources: false,
  drawer_compat: true,
  drawer_preview: true,
};

function isDrawerSectionOpen(key: DrawerSectionKey): boolean {
  const stored = props.store.uiPrefs.collapsedSections[key];
  if (typeof stored === 'boolean') {
    return !stored;
  }
  return !DEFAULT_SECTION_COLLAPSED[key];
}

function handleDrawerSectionToggle(key: DrawerSectionKey, event: Event): void {
  const el = event.target as HTMLDetailsElement | null;
  if (!el) return;
  const nextCollapsed = !el.open;
  if (props.store.uiPrefs.collapsedSections[key] !== nextCollapsed) {
    props.store.setSectionCollapsed(key, nextCollapsed);
  }
}

const COMPAT_LABELS: Record<CompatLevel, string> = {
  isolated: '隔离',
  standard: '标准',
  full: '完整',
};

const COMPAT_OPTIONS: Array<{ value: CompatLevel; label: string; desc: string }> = [
  { value: 'isolated', label: '隔离', desc: '原文直发，不运行宏、正则或宿主钩子' },
  { value: 'standard', label: '标准（默认）', desc: '解析预设/积木宏与历史正则副本，不派发钩子' },
  { value: 'full', label: '完整', desc: '发送前派发酒馆钩子（支持 EJS 预设），工作台段落受哨兵保护' },
];

const compatSummaryLabel = computed(() => COMPAT_LABELS[props.store.activeCompatLevel.value]);

const presetSummaryLabel = computed(() => {
  if (props.store.missingNamedPreset.value) {
    return '预设缺失';
  }
  return `预设 · 已选 ${props.store.retainedPresetEntryCount.value}`;
});

const tokenSummaryLabel = computed(() => {
  const est = formatCompactCount(props.store.assembledPreview.value.estimatedTokens);
  const budget = props.store.assembledPreview.value.metrics.inputBudget;
  if (budget !== null) {
    return `~${est} / ${formatCompactCount(budget)}`;
  }
  const maxCtx = props.store.assembledPreview.value.metrics.hostMaxContext;
  if (maxCtx !== null) {
    return `~${est} / ${formatCompactCount(maxCtx)}`;
  }
  return `~${est} tok`;
});

const lastSentHookChanges = computed(() => {
  const snap = props.store.lastSentPromptSnapshot.value;
  if (!snap) return [];
  return snap.hookDiffs.filter((d) => d.kind !== 'unchanged');
});

const displayedPreviewItems = computed(() => {
  if (previewStage.value === 'raw') {
    return props.store.assembledPreview.value.rawItems.map((item) => ({
      key: `${item.source}-${item.sourceName}`,
      sourceBadge: item.sourceBadge,
      role: item.role,
      sourceName: item.sourceName,
      placementLabel: item.placementLabel,
      content: item.content,
      charCount: item.charCount,
      macroStatus: 'skipped' as const,
      regexApplied: false,
      hasVolatileMacros: false,
      hasEjs: false,
      attachedImagesMeta: item.attachedImagesMeta ?? [],
    }));
  }
  if (previewStage.value === 'last_sent') {
    const snap = props.store.lastSentPromptSnapshot.value;
    if (!snap) return [];
    const hydratedTargetIdx =
      snap.imageHydration && snap.imageHydration.imageCount > 0
        ? snap.imageHydration.targetIndex
        : undefined;
    return snap.finalPrompts.map((msg, idx) => ({
      key: `sent-${idx}-${msg.role}`,
      sourceBadge: 'History' as const,
      role: msg.role,
      sourceName: snap.processedItems[idx]?.sourceName ?? `发送消息 #${idx + 1}`,
      placementLabel: snap.hookApplied ? '经宿主 Hook 处理后' : '最终发送结构',
      content: msg.content,
      charCount: msg.content.length,
      macroStatus: snap.processedItems[idx]?.macroStatus ?? ('skipped' as const),
      regexApplied: snap.processedItems[idx]?.regexApplied ?? false,
      hasVolatileMacros: snap.processedItems[idx]?.hasVolatileMacros ?? false,
      hasEjs: snap.processedItems[idx]?.hasEjs ?? false,
      attachedImagesMeta:
        hydratedTargetIdx === idx && snap.imageHydration
          ? snap.imageHydration.images
          : [],
    }));
  }
  return props.store.assembledPreview.value.items.map((seg, idx) => ({
    key: `${seg.source}-${idx}`,
    sourceBadge: seg.sourceBadge,
    role: seg.role,
    sourceName: seg.sourceName,
    placementLabel: seg.placementLabel,
    content: seg.content,
    charCount: seg.charCount,
    macroStatus: seg.macroStatus,
    regexApplied: seg.regexApplied,
    hasVolatileMacros: seg.hasVolatileMacros,
    hasEjs: seg.hasEjs,
    attachedImagesMeta: seg.attachedImagesMeta ?? [],
  }));
});

function handleSelectCompatLevel(level: CompatLevel, event?: Event): void {
  if (
    level === 'full' &&
    !props.store.uiPrefs.fullCompatWarningAck &&
    props.store.activeCompatLevel.value !== 'full'
  ) {
    pendingFullCompatConfirm.value = true;
    const input = event?.target as HTMLInputElement | null;
    if (input) {
      input.checked = false;
      const activeVal = props.store.activeCompatLevel.value;
      const group = input.closest('[role="radiogroup"]');
      const activeRadio = group?.querySelector<HTMLInputElement>(
        `input[type="radio"][value="${activeVal}"]`,
      );
      if (activeRadio) activeRadio.checked = true;
    }
    return;
  }
  pendingFullCompatConfirm.value = false;
  props.store.setActiveThreadCompatLevel(level);
}

function confirmEnableFullCompat(): void {
  pendingFullCompatConfirm.value = false;
  props.store.setActiveThreadCompatLevel('full');
}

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
    case 'Card':
    case 'Blueprint':
      return 'st-cw-badge--accent';
    case 'Pack':
    case 'Scratchpad':
      return 'st-cw-badge--success';
    case 'Protocol':
    case 'User':
      return 'st-cw-badge--warn';
    default:
      return '';
  }
}
</script>

<template>
  <div class="st-cw-summary-wrap">
    <!-- Strictly 4 summary pills per Phase 6 §4.2 -->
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
          :title="store.resolvedPresetName.value ? `当前预设：${store.resolvedPresetName.value}` : '预设条目复用状态'"
        >
          {{ presetSummaryLabel }}
        </span>
        <span
          class="st-cw-badge"
          :class="
            store.threadProfileState.value.inheritGlobalCardContext
              ? 'st-cw-badge--success'
              : ''
          "
          :title="
            store.threadProfileState.value.inheritGlobalCardContext
              ? '当前启用的全局提示词积木数'
              : '当前任务模式已隔离全局写卡积木，不向模型注入全局积木'
          "
        >
          {{
            store.threadProfileState.value.inheritGlobalCardContext
              ? `积木 ${store.enabledPacks.value.length}`
              : '积木 已隔离'
          }}
        </span>
        <span
          class="st-cw-badge"
          :class="store.activeCompatLevel.value === 'full' ? 'st-cw-badge--warn' : ''"
          title="本对话宿主兼容级别（隔离 / 标准 / 完整）"
        >
          兼容：{{ compatSummaryLabel }}
        </span>
        <span
          class="st-cw-badge"
          :class="{
            'st-cw-badge--danger': store.assembledPreview.value.metrics.isOverLimit,
            'st-cw-badge--warn': store.assembledPreview.value.metrics.isNearLimit,
          }"
          title="预计输入 Token / 可用输入预算（超 90% 标黄，超限拦截）"
        >
          {{ tokenSummaryLabel }}
        </span>
      </div>
      <span class="st-cw-badge">{{ isDrawerOpen ? '收起 ▲' : '展开 ▼' }}</span>
    </button>

    <!-- 3 Collapsible Sections per Phase 6 §4.2 (persisted via uiPrefs.collapsedSections) -->
    <div v-if="isDrawerOpen" class="st-cw-summary-drawer">
      <!-- Section 1: 提示词来源 -->
      <details
        class="st-cw-drawer-section"
        :open="isDrawerSectionOpen('drawer_sources')"
        @toggle="handleDrawerSectionToggle('drawer_sources', $event)"
      >
        <summary class="st-cw-drawer-section-summary">
          <span>1. 提示词来源</span>
          <span class="st-cw-text-xs st-cw-text-muted">
            {{ store.resolvedPresetName.value || '未读取预设' }} ·
            {{
              store.threadProfileState.value.inheritGlobalCardContext
                ? `积木 ${store.enabledPacks.value.length}`
                : '全局积木已隔离'
            }}
          </span>
        </summary>
        <div class="st-cw-drawer-section-body">
          <div class="st-cw-toolbar-row st-cw-justify-between">
            <span class="st-cw-text-xs st-cw-text-secondary">
              预设：<strong>{{ store.missingNamedPreset.value ? `缺失 (${store.missingNamedPreset.value})` : (store.resolvedPresetName.value || '未读取') }}</strong>
              （已选 {{ store.retainedPresetEntryCount.value }} / {{ store.selectablePresetEntryCount.value }} 条）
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
                管理预设
              </button>
            </div>
          </div>

          <template v-if="store.threadProfileState.value.inheritGlobalCardContext">
            <div class="st-cw-toolbar-row st-cw-justify-between">
              <span class="st-cw-text-xs st-cw-font-semibold st-cw-text-secondary">提示词积木开关</span>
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
          </template>

          <p v-else class="st-cw-text-xs st-cw-text-muted">
            当前任务模式已隔离全局写卡积木、配方与草稿，仅注入本模式的专属系统指令与预设条目。
          </p>
        </div>
      </details>

      <!-- Section 2: 本对话兼容级别 -->
      <details
        class="st-cw-drawer-section"
        :open="isDrawerSectionOpen('drawer_compat')"
        @toggle="handleDrawerSectionToggle('drawer_compat', $event)"
      >
        <summary class="st-cw-drawer-section-summary">
          <span>2. 本对话兼容级别</span>
          <span class="st-cw-text-xs st-cw-text-muted">当前：{{ compatSummaryLabel }}</span>
        </summary>
        <div class="st-cw-drawer-section-body">
          <div class="st-cw-toolbar-row st-cw-justify-between">
            <span
              v-if="store.assembledPreview.value.hasEjsInActivePrompts && store.activeCompatLevel.value !== 'full'"
              class="st-cw-badge st-cw-badge--warn"
            >
              检测到 EJS · 仅完整档渲染
            </span>
            <span v-else class="st-cw-text-xs st-cw-text-muted">
              仅影响当前对话发送副本，不写入酒馆聊天记录
            </span>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              @click="emit('open-compat-tab')"
            >
              详细预算与停止串 →
            </button>
          </div>

          <div class="st-cw-compat-options" role="radiogroup" aria-label="本对话兼容级别">
            <label
              v-for="opt in COMPAT_OPTIONS"
              :key="opt.value"
              class="st-cw-compat-radio"
              :class="{ 'st-cw-compat-radio--active': store.activeCompatLevel.value === opt.value }"
            >
              <input
                type="radio"
                name="st_cw_thread_compat"
                :value="opt.value"
                :checked="store.activeCompatLevel.value === opt.value"
                :disabled="store.isGenerating.value"
                @change="handleSelectCompatLevel(opt.value, $event)"
              />
              <span class="st-cw-compat-radio-body">
                <strong>{{ opt.label }}</strong>
                <small class="st-cw-text-muted">{{ opt.desc }}</small>
              </span>
            </label>
          </div>

          <div v-if="pendingFullCompatConfirm" class="st-cw-banner st-cw-banner--warn">
            <span>
              「完整」兼容档会在真实发送前派发宿主 PROMPT_READY / SETTINGS_READY 钩子（10 秒超时回退，工作台自有段落受哨兵保护）。随时可切回标准或隔离档。确认开启？
            </span>
            <div class="st-cw-toolbar-row">
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                @click="confirmEnableFullCompat"
              >
                确认开启完整档
              </button>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                @click="pendingFullCompatConfirm = false"
              >
                取消
              </button>
            </div>
          </div>
        </div>
      </details>

      <!-- Section 3: 发送预览 -->
      <details
        class="st-cw-drawer-section"
        :open="isDrawerSectionOpen('drawer_preview')"
        @toggle="handleDrawerSectionToggle('drawer_preview', $event)"
      >
        <summary class="st-cw-drawer-section-summary">
          <span>3. 发送预览 ({{ store.assembledPreview.value.items.length }} 段)</span>
          <span class="st-cw-text-xs st-cw-text-muted">
            {{ store.assembledPreview.value.totalChars }} 字 · ~{{ store.assembledPreview.value.estimatedTokens }} tok
          </span>
        </summary>
        <div class="st-cw-drawer-section-body">
          <div class="st-cw-toolbar-row st-cw-preview-stage-bar">
            <div class="st-cw-toolbar-row" role="tablist" aria-label="发送预览阶段">
              <button
                type="button"
                class="st-cw-filter-pill"
                :class="{ 'st-cw-filter-pill--active': previewStage === 'raw' }"
                @click="previewStage = 'raw'"
              >
                工作台组装 · 原文
              </button>
              <button
                type="button"
                class="st-cw-filter-pill"
                :class="{ 'st-cw-filter-pill--active': previewStage === 'processed' }"
                @click="previewStage = 'processed'"
              >
                工作台组装 · 宏与正则后
              </button>
              <button
                type="button"
                class="st-cw-filter-pill"
                :class="{ 'st-cw-filter-pill--active': previewStage === 'last_sent' }"
                :disabled="!store.lastSentPromptSnapshot.value"
                @click="previewStage = 'last_sent'"
              >
                上次最终发送（含 Hook 后结构）
              </button>
            </div>
            <span
              v-if="store.assembledPreview.value.hasVolatileMacros"
              class="st-cw-badge st-cw-badge--warn"
              title="包含 random / pick / roll 等随机宏，每次发送都会重新求值"
            >
              随机宏：每次发送会变化
            </span>
          </div>

          <div
            v-if="store.assembledPreview.value.warnings.length > 0"
            class="st-cw-banner st-cw-banner--warn"
          >
            <span>{{ store.assembledPreview.value.warnings.map((w) => w.message).join('；') }}</span>
          </div>

          <div
            v-if="previewStage === 'last_sent' && store.lastSentPromptSnapshot.value"
            class="st-cw-hook-diff-summary"
          >
            <div class="st-cw-toolbar-row st-cw-justify-between">
              <span class="st-cw-text-xs st-cw-text-secondary">
                上次发送（{{ COMPAT_LABELS[store.lastSentPromptSnapshot.value.compatLevel] }}档）
                <template v-if="store.lastSentPromptSnapshot.value.hookApplied">
                  · 钩子改动 {{ lastSentHookChanges.length }} 处
                </template>
                <template v-if="store.lastSentPromptSnapshot.value.settingsMutatedKeys.length > 0">
                  · 参数变更：{{ store.lastSentPromptSnapshot.value.settingsMutatedKeys.join(', ') }}
                </template>
              </span>
              <span
                v-if="store.lastSentPromptSnapshot.value.hookFallbackUsed"
                class="st-cw-badge st-cw-badge--warn"
              >
                {{ store.lastSentPromptSnapshot.value.hookTimedOut ? '钩子超时已回退' : '钩子异常已回退' }}
              </span>
            </div>
            <div
              v-if="
                store.lastSentPromptSnapshot.value.imageHydration &&
                store.lastSentPromptSnapshot.value.imageHydration.imageCount > 0
              "
              class="st-cw-banner"
              :class="
                store.lastSentPromptSnapshot.value.imageHydration.status === 'failed'
                  ? 'st-cw-banner--danger'
                  : 'st-cw-banner--info'
              "
            >
              <span>
                🖼️ 多模态水合状态：
                <strong>
                  {{
                    store.lastSentPromptSnapshot.value.imageHydration.status === 'hydrated'
                      ? `已水合 ${store.lastSentPromptSnapshot.value.imageHydration.imageCount} 张图片（挂载至 ${store.lastSentPromptSnapshot.value.imageHydration.targetRole ?? 'user'} #${(store.lastSentPromptSnapshot.value.imageHydration.targetIndex ?? 0) + 1}）`
                      : store.lastSentPromptSnapshot.value.imageHydration.status === 'failed'
                        ? `校验失败已拦截（0 网络请求）：${store.lastSentPromptSnapshot.value.imageHydration.failureReason || '未知原因'}`
                        : `待水合 ${store.lastSentPromptSnapshot.value.imageHydration.imageCount} 张图片`
                  }}
                </strong>
                ·
                {{
                  store.lastSentPromptSnapshot.value.imageHydration.images
                    .map((i) => `${i.width}×${i.height}`)
                    .join(', ')
                }}
              </span>
            </div>
            <div
              v-if="store.lastSentPromptSnapshot.value.warnings.length > 0"
              class="st-cw-banner st-cw-banner--warn"
            >
              <span>{{ store.lastSentPromptSnapshot.value.warnings.map((w) => w.message).join('；') }}</span>
            </div>
            <div v-if="lastSentHookChanges.length > 0" class="st-cw-hook-diff-list">
              <div
                v-for="diff in lastSentHookChanges"
                :key="`hd-${diff.index}-${diff.kind}`"
                class="st-cw-hook-diff-item"
              >
                <span
                  class="st-cw-badge"
                  :class="
                    diff.kind === 'added'
                      ? 'st-cw-badge--success'
                      : diff.kind === 'removed'
                        ? 'st-cw-badge--danger'
                        : 'st-cw-badge--accent'
                  "
                >
                  #{{ diff.index + 1 }} {{ diff.kind === 'added' ? '钩子新增' : diff.kind === 'removed' ? '钩子移除' : '钩子修改' }}
                </span>
                <span class="st-cw-text-xs st-cw-text-secondary">
                  {{ (diff.after?.content ?? diff.before?.content ?? '').slice(0, 120) }}
                </span>
              </div>
            </div>
          </div>

          <div
            v-if="displayedPreviewItems.length === 0"
            class="st-cw-text-muted st-cw-text-xs st-cw-py-xs"
          >
            {{
              previewStage === 'last_sent'
                ? '本会话尚未发送过请求。'
                : '当前没有待发送段落。启用积木、勾选预设条目或输入内容后即可实时预览。'
            }}
          </div>

          <div v-else class="st-cw-preview-list">
            <div
              v-for="(item, idx) in displayedPreviewItems"
              :key="`${previewStage}-${item.key}-${idx}`"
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
                  <span class="st-cw-font-semibold">{{ item.sourceName }}</span>
                  <span class="st-cw-text-muted">{{ item.placementLabel }}</span>
                  <span v-if="item.macroStatus === 'resolved'" class="st-cw-badge st-cw-badge--success">
                    宏已解析
                  </span>
                  <span v-if="item.macroStatus === 'fallback_error'" class="st-cw-badge st-cw-badge--warn">
                    宏回退
                  </span>
                  <span v-if="item.regexApplied" class="st-cw-badge st-cw-badge--accent">
                    已套用正则
                  </span>
                  <span v-if="item.hasVolatileMacros" class="st-cw-badge st-cw-badge--warn">
                    每次发送会变化
                  </span>
                  <span
                    v-if="item.attachedImagesMeta.length > 0"
                    class="st-cw-badge st-cw-badge--accent"
                    :title="
                      item.attachedImagesMeta
                        .map((i) => `${i.fileName} (${i.width}×${i.height}, ~${i.estimatedTokens} tok)`)
                        .join(' / ')
                    "
                  >
                    🖼️ {{ item.attachedImagesMeta.length }} 图 ({{
                      item.attachedImagesMeta.map((i) => `${i.width}×${i.height}`).join(', ')
                    }})
                  </span>
                </div>
                <span class="st-cw-badge">
                  {{ item.charCount }} 字 {{ expandedItems[idx] ? '▲' : '▼' }}
                </span>
              </button>
              <pre v-if="expandedItems[idx]" class="st-cw-preview-item-body">{{ item.content || '（宏展开后为空，发送时自动跳过）' }}</pre>
            </div>
          </div>
        </div>
      </details>
    </div>
  </div>
</template>
