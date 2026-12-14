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
  (e: 'open-blueprints-tab'): void;
  (e: 'open-manuals-tab'): void;
}>();

// Collapsed by default per Architecture Anchor 5 & ACTIVE_PHASE_SPEC section 5.3.
const isDrawerOpen = ref(false);
const isPreviewOpen = ref(false);
const previewStage = ref<PromptPreviewStage>('processed');
const pendingFullCompatConfirm = ref(false);
const expandedItems = reactive<Record<number, boolean>>({});

const COMPAT_OPTIONS: Array<{ value: CompatLevel; label: string; desc: string }> = [
  { value: 'isolated', label: '隔离', desc: '原文直发，不运行宏、正则和宿主钩子' },
  { value: 'standard', label: '标准（默认）', desc: '解析预设/积木宏与历史正则副本，不派发钩子' },
  { value: 'full', label: '完整', desc: '发送前派发酒馆钩子以支持 EJS 预设与扩展脚本（工作台自有段落受哨兵保护）' },
];

function handleSelectCompatLevel(level: CompatLevel): void {
  if (level === 'full' && !props.store.uiPrefs.fullCompatWarningAck && props.store.activeCompatLevel.value !== 'full') {
    pendingFullCompatConfirm.value = true;
    return;
  }
  pendingFullCompatConfirm.value = false;
  props.store.setActiveThreadCompatLevel(level);
}

function confirmEnableFullCompat(): void {
  pendingFullCompatConfirm.value = false;
  props.store.setActiveThreadCompatLevel('full');
}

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
      stageWarnings: [] as string[],
    }));
  }
  if (previewStage.value === 'last_sent') {
    const snap = props.store.lastSentPromptSnapshot.value;
    if (!snap) return [];
    return snap.finalPrompts.map((msg, idx) => ({
      key: `sent-${idx}-${msg.role}`,
      sourceBadge: 'History' as const,
      role: msg.role,
      sourceName: snap.processedItems[idx]?.sourceName ?? `发送消息 #${idx + 1}`,
      placementLabel: snap.hookApplied ? '已执行宿主钩子' : '最终发送',
      content: msg.content,
      charCount: msg.content.length,
      macroStatus: snap.processedItems[idx]?.macroStatus ?? ('skipped' as const),
      regexApplied: snap.processedItems[idx]?.regexApplied ?? false,
      hasVolatileMacros: snap.processedItems[idx]?.hasVolatileMacros ?? false,
      hasEjs: snap.processedItems[idx]?.hasEjs ?? false,
      stageWarnings: snap.processedItems[idx]?.stageWarnings ?? [],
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
    stageWarnings: seg.stageWarnings,
  }));
});

const MAX_TOKEN_PRESETS = [8192, 16384, 32768, 65536] as const;

function parsePositiveIntInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Math.floor(Number(trimmed));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function handleMaxTokensOverrideInput(event: Event): void {
  const val = parsePositiveIntInput((event.target as HTMLInputElement).value);
  props.store.updateContextBudget({ maxOutputTokensOverride: val });
}

function handleReadMaxCharsInput(event: Event): void {
  const val = parsePositiveIntInput((event.target as HTMLInputElement).value);
  if (val !== null) {
    props.store.updateContextBudget({ readMaxChars: val });
  }
}

function handleCatalogMaxCharsInput(event: Event): void {
  const val = parsePositiveIntInput((event.target as HTMLInputElement).value);
  if (val !== null) {
    props.store.updateContextBudget({ catalogMaxChars: val });
  }
}

function handleDiagnosticsMaxCharsInput(event: Event): void {
  const val = parsePositiveIntInput((event.target as HTMLInputElement).value);
  if (val !== null) {
    props.store.updateContextBudget({ diagnosticsMaxChars: val });
  }
}

function handleRetainReadTurnsInput(event: Event): void {
  const trimmed = (event.target as HTMLInputElement).value.trim();
  if (!trimmed) {
    props.store.updateContextBudget({ retainRecentReadTurns: null });
    return;
  }
  const parsed = Math.floor(Number(trimmed));
  if (Number.isFinite(parsed) && parsed >= 0) {
    props.store.updateContextBudget({ retainRecentReadTurns: parsed });
  }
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
      return 'st-cw-badge--accent';
    case 'Pack':
      return 'st-cw-badge--success';
    case 'Card':
      return 'st-cw-badge--accent';
    case 'Protocol':
      return 'st-cw-badge--warn';
    case 'Scratchpad':
      return 'st-cw-badge--success';
    case 'Blueprint':
      return 'st-cw-badge--accent';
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
        <span
          v-if="store.activeBlueprint.value"
          class="st-cw-badge st-cw-badge--accent"
          :title="`当前会话 Slot 6 已挂载经验配方：${store.activeBlueprint.value.name}`"
        >
          📐 {{ store.activeBlueprint.value.name }}
        </span>
        <span
          v-if="store.config.mountConfirmedScratchpad && store.confirmedScratchpadText.value"
          class="st-cw-badge st-cw-badge--success"
          title="已将草稿本「已拍板 (Confirmed)」条目挂载至 Slot 4"
        >
          📌 已拍板
        </span>
        <span
          v-if="store.contextBudget.value.unlimitedPassThrough"
          class="st-cw-badge st-cw-badge--warn"
          title="已开启无上限透传模式（保留随机 nonce 数据边界包裹）"
        >
          ∞ 透传
        </span>
        <span
          class="st-cw-badge"
          :class="{ 'st-cw-badge--accent': store.effectiveMaxTokensInfo.value.isOverridden }"
          :title="
            store.effectiveMaxTokensInfo.value.isOverridden
              ? `工作台单次输出上限已覆写（宿主为 ${store.effectiveMaxTokensInfo.value.hostMaxTokens ?? '未读取'}）`
              : '单次最大输出 Token 跟随宿主当前连接'
          "
        >
          max {{ store.effectiveMaxTokensInfo.value.effectiveMaxTokens ?? '宿主' }}
        </span>
        <span
          class="st-cw-badge"
          :class="{
            'st-cw-badge--danger': store.assembledPreview.value.metrics.isOverLimit,
            'st-cw-badge--warn': store.assembledPreview.value.metrics.isNearLimit,
          }"
          title="预计组装字符与 Token 估算（超 90% 标黄，超限标红）"
        >
          ~{{ formatCompactCount(store.assembledPreview.value.estimatedTokens) }}
          <template v-if="store.assembledPreview.value.metrics.inputBudget !== null">
            / {{ formatCompactCount(store.assembledPreview.value.metrics.inputBudget) }}
          </template>
          tok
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
        <span style="font-size: 12px; font-weight: 600; color: var(--st-cw-text-secondary);">
          上下文预算与输出上限（仅作用于工作台请求，绝不修改宿主预设）
        </span>
        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            @click="emit('open-blueprints-tab')"
          >
            📐 配方库
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
            @click="emit('open-manuals-tab')"
          >
            📖 深度手册
          </button>
        </div>
      </div>

      <div class="st-cw-budget-panel">
        <div class="st-cw-toolbar-row" style="justify-content: space-between;">
          <label class="st-cw-inline-check">
            <input
              type="checkbox"
              class="st-cw-checkbox"
              :checked="store.contextBudget.value.unlimitedPassThrough"
              @change="
                store.updateContextBudget({
                  unlimitedPassThrough: ($event.target as HTMLInputElement).checked,
                })
              "
            />
            <span>∞ 无上限透传模式（解除查阅/目录/诊断软上限，仍保留 nonce 数据边界）</span>
          </label>
          <label class="st-cw-inline-check">
            <input
              type="checkbox"
              class="st-cw-checkbox"
              :checked="Boolean(store.config.mountConfirmedScratchpad)"
              @change="
                store.setMountConfirmedScratchpad(($event.target as HTMLInputElement).checked)
              "
            />
            <span>📌 挂载「已拍板」草稿至 Slot 4</span>
          </label>
        </div>

        <div class="st-cw-budget-grid">
          <div class="st-cw-field">
            <label for="st_cw_budget_max_out">
              输出 max_tokens 覆写
              <small style="color: var(--st-cw-text-muted);">
                (宿主: {{ store.effectiveMaxTokensInfo.value.hostMaxTokens ?? '未读取' }})
              </small>
            </label>
            <input
              id="st_cw_budget_max_out"
              class="st-cw-input"
              type="number"
              min="256"
              step="1024"
              :value="store.contextBudget.value.maxOutputTokensOverride ?? ''"
              placeholder="留空则跟随宿主"
              @change="handleMaxTokensOverrideInput"
            />
            <div class="st-cw-toolbar-row" style="margin-top: 2px;">
              <button
                type="button"
                class="st-cw-filter-pill"
                :class="{
                  'st-cw-filter-pill--active':
                    store.contextBudget.value.maxOutputTokensOverride === null,
                }"
                @click="store.updateContextBudget({ maxOutputTokensOverride: null })"
              >
                跟随宿主
              </button>
              <button
                v-for="preset in MAX_TOKEN_PRESETS"
                :key="preset"
                type="button"
                class="st-cw-filter-pill"
                :class="{
                  'st-cw-filter-pill--active':
                    store.contextBudget.value.maxOutputTokensOverride === preset,
                }"
                @click="store.updateContextBudget({ maxOutputTokensOverride: preset })"
              >
                {{ preset }}
              </button>
            </div>
          </div>

          <div class="st-cw-field">
            <label for="st_cw_budget_read_chars">&lt;cw_read&gt; 软上限 (字)</label>
            <input
              id="st_cw_budget_read_chars"
              class="st-cw-input"
              type="number"
              min="2000"
              step="4000"
              :disabled="store.contextBudget.value.unlimitedPassThrough"
              :value="store.contextBudget.value.readMaxChars"
              @change="handleReadMaxCharsInput"
            />
          </div>

          <div class="st-cw-field">
            <label for="st_cw_budget_catalog_chars">常驻目录软上限 (字)</label>
            <input
              id="st_cw_budget_catalog_chars"
              class="st-cw-input"
              type="number"
              min="2000"
              step="2000"
              :disabled="store.contextBudget.value.unlimitedPassThrough"
              :value="store.contextBudget.value.catalogMaxChars"
              @change="handleCatalogMaxCharsInput"
            />
          </div>

          <div class="st-cw-field">
            <label for="st_cw_budget_diag_chars">试演诊断软上限 (字)</label>
            <input
              id="st_cw_budget_diag_chars"
              class="st-cw-input"
              type="number"
              min="1000"
              step="1000"
              :disabled="store.contextBudget.value.unlimitedPassThrough"
              :value="store.contextBudget.value.diagnosticsMaxChars"
              @change="handleDiagnosticsMaxCharsInput"
            />
          </div>

          <div class="st-cw-field">
            <label for="st_cw_budget_retain_turns">
              保留近期 &lt;cw_read&gt; 轮数
              <small style="color: var(--st-cw-text-muted);">(留空=全留)</small>
            </label>
            <input
              id="st_cw_budget_retain_turns"
              class="st-cw-input"
              type="number"
              min="0"
              step="1"
              :disabled="store.contextBudget.value.unlimitedPassThrough"
              :value="store.contextBudget.value.retainRecentReadTurns ?? ''"
              placeholder="全部保留"
              @change="handleRetainReadTurnsInput"
            />
          </div>
        </div>
      </div>

      <hr class="st-cw-divider" />

      <div class="st-cw-compat-section">
        <div class="st-cw-toolbar-row st-cw-justify-between">
          <span class="st-cw-text-xs st-cw-font-semibold st-cw-text-secondary">
            本对话兼容级别
          </span>
          <span
            v-if="store.assembledPreview.value.hasEjsInActivePrompts && store.activeCompatLevel.value !== 'full'"
            class="st-cw-badge st-cw-badge--warn"
            title="当前勾选的预设或积木包含 EJS 模板语法（<% ... %>），仅在「完整」兼容档由 ST-Prompt-Template 渲染"
          >
            检测到 EJS · 仅完整档渲染
          </span>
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
              @change="handleSelectCompatLevel(opt.value)"
            />
            <span class="st-cw-compat-radio-body">
              <strong>{{ opt.label }}</strong>
              <small class="st-cw-text-muted">{{ opt.desc }}</small>
            </span>
          </label>
        </div>

        <div v-if="pendingFullCompatConfirm" class="st-cw-banner st-cw-banner--warn">
          <span>
            「完整」兼容档会在每次真实发送前派发宿主 PROMPT_READY / SETTINGS_READY 钩子（默认 10 秒超时保护，工作台自有段落启用哨兵防执行）。随时可切回标准或隔离档。确认开启？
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
        <div class="st-cw-toolbar-row st-cw-preview-stage-bar">
          <div class="st-cw-toolbar-row" role="tablist" aria-label="发送预览阶段">
            <button
              type="button"
              class="st-cw-filter-pill"
              :class="{ 'st-cw-filter-pill--active': previewStage === 'raw' }"
              @click="previewStage = 'raw'"
            >
              原文
            </button>
            <button
              type="button"
              class="st-cw-filter-pill"
              :class="{ 'st-cw-filter-pill--active': previewStage === 'processed' }"
              @click="previewStage = 'processed'"
            >
              宏和正则处理后
            </button>
            <button
              type="button"
              class="st-cw-filter-pill"
              :class="{ 'st-cw-filter-pill--active': previewStage === 'last_sent' }"
              :disabled="!store.lastSentPromptSnapshot.value"
              @click="previewStage = 'last_sent'"
            >
              上次发送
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
          <span>
            {{ store.assembledPreview.value.warnings.map((w) => w.message).join('；') }}
          </span>
        </div>

        <div
          v-if="previewStage === 'last_sent' && store.lastSentPromptSnapshot.value"
          class="st-cw-hook-diff-summary"
        >
          <div class="st-cw-toolbar-row st-cw-justify-between">
            <span class="st-cw-text-xs st-cw-text-secondary">
              上次发送（{{ store.lastSentPromptSnapshot.value.compatLevel === 'full' ? '完整档' : store.lastSentPromptSnapshot.value.compatLevel === 'isolated' ? '隔离档' : '标准档' }}）
              <template v-if="store.lastSentPromptSnapshot.value.hookApplied">
                · 钩子改动 {{ lastSentHookChanges.length }} 处
              </template>
              <template v-if="store.lastSentPromptSnapshot.value.settingsMutatedKeys.length > 0">
                · 参数变更: {{ store.lastSentPromptSnapshot.value.settingsMutatedKeys.join(', ') }}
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
              : '当前没有待发送段落。启用积木、勾选预设条目或在下方输入内容后即可实时预览。'
          }}
        </div>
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
            </div>
            <span class="st-cw-badge">
              {{ item.charCount }} 字 {{ expandedItems[idx] ? '▲' : '▼' }}
            </span>
          </button>
          <pre v-if="expandedItems[idx]" class="st-cw-preview-item-body">{{ item.content || '（宏展开后为空，发送时自动跳过）' }}</pre>
        </div>
      </div>
    </div>
  </div>
</template>
