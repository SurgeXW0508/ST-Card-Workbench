<script setup lang="ts">
import { previewSlashInput } from '@/domain/templateDirectives';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  PHASE3_MVU_PACK_ID,
  PHASE3_STUDIO_PACK_ID,
} from '@/domain/builtinPacks';
import {
  getCardTextField,
  getSortedWorldbookEntries,
} from '@/domain/cardCatalogBuilder';
import { deepClone } from '@/domain/diffEngine';
import {
  deriveDefaultDataFromZodTree,
  validateDataAgainstZodTree,
  type ZodValidationIssue,
} from '@/domain/mvuZodParser';
import {
  composePreviewScene,
  composeVirtualPreviewAsset,
  deriveInitialMockStatData,
  formatPreviewDiagnosticsForChat,
  PREVIEW_SAMPLE_TEMPLATES,
  type ComposedPreviewScene,
  type VirtualPreviewAssetResult,
} from '@/domain/previewSceneComposer';
import {
  buildSandboxSrcdoc,
  createSandboxSessionToken,
  SANDBOX_IFRAME_POLICY,
  SandboxBridgeController,
} from '@/domain/sandboxRuntimeProvider';
import type { WorkbenchStore } from '@/state/workbenchStore';
import MockVarNodeEditor from './MockVarNodeEditor.vue';
import EmptyState from './shared/EmptyState.vue';

const props = defineProps<{
  store: WorkbenchStore;
  isDualPane?: boolean;
}>();

const emit = defineEmits<{
  (e: 'open-card-picker'): void;
  (e: 'open-diff'): void;
  (e: 'open-audition'): void;
  (e: 'open-mvu'): void;
  (e: 'insert-to-chat', text: string): void;
  (e: 'send-to-chat', text: string): void;
}>();

// --- Built-in Prompt Pack Quick Toggles ---

const studioPack = computed(() =>
  props.store.config.promptPacks.find((p) => p.id === PHASE3_STUDIO_PACK_ID) ?? null,
);
const mvuPack = computed(() =>
  props.store.config.promptPacks.find((p) => p.id === PHASE3_MVU_PACK_ID) ?? null,
);

// --- Overlay & Sandbox Options ---

const overlayStagedDiff = ref(true);
const overlayUnsavedDraft = ref(true);

const allowSandboxCdn = computed({
  get: () => Boolean(props.store.mvuCdnPreference.value.allowSandboxCdn),
  set: (val: boolean) => {
    props.store.updateMvuCdnPreference({ allowSandboxCdn: val });
  },
});

// --- Viewport Presets & Custom W x H px + Auto Scaling ---

type ViewportPresetId = 'auto' | 'desktop' | 'tablet' | 'mobile' | 'custom';

const VIEWPORT_PRESETS: ReadonlyArray<{
  id: Exclude<ViewportPresetId, 'custom'>;
  label: string;
  width: number | 'auto';
  height: number;
}> = [
  { id: 'auto', label: '自适应', width: 'auto', height: 480 },
  { id: 'desktop', label: '桌面 960×640', width: 960, height: 640 },
  { id: 'tablet', label: '平板 768×1024', width: 768, height: 1024 },
  { id: 'mobile', label: '手机 390×844', width: 390, height: 844 },
];

const viewportPreset = ref<ViewportPresetId>('auto');
const customWidthPx = ref(960);
const customHeightPx = ref(640);
const measuredContentHeight = ref(420);
const stageRef = ref<HTMLElement | null>(null);
const stageAvailableWidth = ref(640);

function selectViewportPreset(id: Exclude<ViewportPresetId, 'custom'>): void {
  viewportPreset.value = id;
  const preset = VIEWPORT_PRESETS.find((p) => p.id === id);
  if (preset && typeof preset.width === 'number') {
    customWidthPx.value = preset.width;
    customHeightPx.value = preset.height;
  }
}

function handleCustomWidthInput(raw: string): void {
  const n = Number(raw);
  if (Number.isFinite(n)) {
    customWidthPx.value = Math.max(240, Math.min(2400, Math.round(n)));
    viewportPreset.value = 'custom';
  }
}

function handleCustomHeightInput(raw: string): void {
  const n = Number(raw);
  if (Number.isFinite(n)) {
    customHeightPx.value = Math.max(200, Math.min(2400, Math.round(n)));
    viewportPreset.value = 'custom';
  }
}

const activeViewportWidth = computed<number | 'auto'>(() => {
  if (viewportPreset.value === 'auto') return 'auto';
  return Math.max(240, Math.min(2400, customWidthPx.value || 960));
});

const activeViewportHeight = computed<number>(() => {
  if (viewportPreset.value === 'auto') {
    return Math.max(300, Math.min(1400, measuredContentHeight.value + 16));
  }
  return Math.max(200, Math.min(2400, customHeightPx.value || 640));
});

const activeViewportLabel = computed(() => {
  if (viewportPreset.value === 'custom') return '自定义尺寸';
  return VIEWPORT_PRESETS.find((p) => p.id === viewportPreset.value)?.label ?? '自适应';
});

const viewportScale = computed(() => {
  if (activeViewportWidth.value === 'auto') return 1;
  const avail = Math.max(240, stageAvailableWidth.value - 24);
  if (activeViewportWidth.value <= avail) return 1;
  return Math.max(0.25, Math.min(1, avail / activeViewportWidth.value));
});

const scalerWrapperStyle = computed<Record<string, string>>(() => {
  if (activeViewportWidth.value === 'auto') {
    return {
      width: '100%',
      height: `${activeViewportHeight.value}px`,
    };
  }
  const s = viewportScale.value;
  return {
    width: `${Math.round(activeViewportWidth.value * s)}px`,
    height: `${Math.round(activeViewportHeight.value * s)}px`,
  };
});

const frameInnerStyle = computed<Record<string, string>>(() => {
  if (activeViewportWidth.value === 'auto') {
    return {
      width: '100%',
      height: `${activeViewportHeight.value}px`,
      transform: 'none',
    };
  }
  const s = viewportScale.value;
  return {
    width: `${activeViewportWidth.value}px`,
    height: `${activeViewportHeight.value}px`,
    transform: s < 1 ? `scale(${s})` : 'none',
  };
});

// --- Sample Message & Worldbook EJS Preview Selection ---

const selectedSampleId = ref<string>(PREVIEW_SAMPLE_TEMPLATES[0].id);
const sampleMessageText = ref<string>(PREVIEW_SAMPLE_TEMPLATES[0].content);
const selectedWorldbookPreviewUid = ref<number | null>(null);
const userFeedbackNote = ref('');

function applySampleTemplate(id: string): void {
  selectedSampleId.value = id;
  if (id === '__first_mes__') {
    const asset = virtualResult.value?.virtualAsset ?? props.store.boundAsset.value;
    sampleMessageText.value = asset ? getCardTextField(asset.card, 'first_mes') : '';
    return;
  }
  const tpl = PREVIEW_SAMPLE_TEMPLATES.find((t) => t.id === id);
  if (tpl) {
    sampleMessageText.value = tpl.content;
  }
}

// --- Virtual Preview Asset, Mock Variables & Scene Composition ---

const virtualResult = ref<VirtualPreviewAssetResult | null>(null);
const composedScene = ref<ComposedPreviewScene | null>(null);
const mockStatData = ref<Record<string, unknown>>({});
const mockJsonEditorOpen = ref(false);
const mockJsonText = ref('{}');
const mockJsonError = ref<string | null>(null);

const runtimeErrors = ref<string[]>([]);
const runtimeUndefinedReads = ref<string[]>([]);
const sandboxSrcdoc = ref('');
const iframeRef = ref<HTMLIFrameElement | null>(null);
const inputPreview = ref<string | null>(null);
const sessionToken = ref(createSandboxSessionToken());

let lastInitializedCardAvatar: string | null = null;
let rebuildTimer: ReturnType<typeof setTimeout> | null = null;
let bridgeController: SandboxBridgeController | null = null;
let stageResizeObserver: ResizeObserver | null = null;

const liveZodIssues = computed<ZodValidationIssue[]>(() => {
  const tree = virtualResult.value?.mvuState.activeTree;
  if (!tree) return [];
  return validateDataAgainstZodTree(tree, mockStatData.value);
});

const virtualWorldbookEntries = computed(() =>
  virtualResult.value ? getSortedWorldbookEntries(virtualResult.value.virtualAsset) : [],
);

const allUndefinedPaths = computed(() => {
  const set = new Set<string>();
  for (const p of composedScene.value?.undefinedVariableReads ?? []) set.add(p);
  for (const p of runtimeUndefinedReads.value) set.add(p);
  return [...set];
});

const totalDiagnosticCount = computed(() => {
  const sceneDiags = composedScene.value?.diagnostics.length ?? 0;
  return sceneDiags + runtimeErrors.value.length + runtimeUndefinedReads.value.length;
});

function recomputeVirtualAsset(resetMockIfNewCard = false): void {
  const baseAsset = props.store.boundAsset.value;
  if (!baseAsset) {
    virtualResult.value = null;
    composedScene.value = null;
    sandboxSrcdoc.value = '';
    lastInitializedCardAvatar = null;
    return;
  }

  const unlockedScriptIds = new Set<string>();
  for (const item of props.store.stagingDiffItems.value) {
    if (
      (item.op.kind === 'card_script_update' || item.op.kind === 'card_script_delete') &&
      props.store.isCardScriptUnlocked(baseAsset.avatar, item.op.id)
    ) {
      unlockedScriptIds.add(item.op.id);
    }
  }

  const nextVirtual = composeVirtualPreviewAsset(baseAsset, {
    overlayStagedDiff: overlayStagedDiff.value,
    stagedDiffItems: props.store.stagingDiffItems.value,
    overlayUnsavedDraft: overlayUnsavedDraft.value,
    unsavedDraft: props.store.assetEditorDraft,
    unlockedScriptIds,
  });
  virtualResult.value = nextVirtual;

  const isNewCard = lastInitializedCardAvatar !== baseAsset.avatar;
  if (isNewCard || resetMockIfNewCard) {
    lastInitializedCardAvatar = baseAsset.avatar;
    mockStatData.value = deriveInitialMockStatData(nextVirtual.mvuState);
    mockJsonText.value = JSON.stringify(mockStatData.value, null, 2);
  }
}

function rebuildPreviewScene(options: { reloadIframe?: boolean } = {}): void {
  if (props.store.isGenerating.value) return;
  recomputeVirtualAsset(false);

  const vr = virtualResult.value;
  if (!vr) return;

  const scene = composePreviewScene({
    virtualAsset: vr.virtualAsset,
    mvuState: vr.mvuState,
    sampleMessage: sampleMessageText.value,
    mockStatData: mockStatData.value,
    worldbookPreviewUid: selectedWorldbookPreviewUid.value,
    overlayWarnings: vr.overlayWarnings,
  });
  composedScene.value = scene;

  if (options.reloadIframe !== false) {
    inputPreview.value = null;
    runtimeErrors.value = [];
    runtimeUndefinedReads.value = [];
    const nextToken = createSandboxSessionToken();
    sessionToken.value = nextToken;
    bridgeController?.setSessionToken(nextToken);

    sandboxSrcdoc.value = buildSandboxSrcdoc({
      segments: scene.segments,
      initialVariables: { stat_data: deepClone(mockStatData.value) },
      sessionToken: nextToken,
      allowExternalCdn: allowSandboxCdn.value,
      cdnHost: props.store.mvuCdnPreference.value.cdnHost,
    });
  }
}

function scheduleRebuildPreview(delayMs = 180): void {
  if (props.store.isGenerating.value) return;
  if (rebuildTimer !== null) {
    clearTimeout(rebuildTimer);
  }
  rebuildTimer = setTimeout(() => {
    rebuildTimer = null;
    rebuildPreviewScene({ reloadIframe: true });
  }, delayMs);
}

function handleMockFieldUpdate(key: string, value: unknown): void {
  mockStatData.value = {
    ...mockStatData.value,
    [key]: value,
  };
  mockJsonText.value = JSON.stringify(mockStatData.value, null, 2);
  bridgeController?.syncVariablesToSandbox(mockStatData.value);

  // If the scene has inline macro HTML, also refresh rendered macros cleanly (debounced)
  if (composedScene.value?.mode !== 'frontend' || selectedWorldbookPreviewUid.value !== null) {
    scheduleRebuildPreview(140);
  }
}

function handleResetMockDefaults(): void {
  const vr = virtualResult.value;
  if (!vr) return;
  const fresh = vr.mvuState.activeTree
    ? (deriveDefaultDataFromZodTree(vr.mvuState.activeTree) as Record<string, unknown>)
    : deriveInitialMockStatData(vr.mvuState);
  mockStatData.value = deepClone(fresh && typeof fresh === 'object' ? fresh : {});
  mockJsonText.value = JSON.stringify(mockStatData.value, null, 2);
  mockJsonError.value = null;
  bridgeController?.syncVariablesToSandbox(mockStatData.value);
  rebuildPreviewScene({ reloadIframe: true });
}

function handleApplyMockJson(): void {
  mockJsonError.value = null;
  try {
    const parsed = JSON.parse(mockJsonText.value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      mockJsonError.value = 'Mock 变量 JSON 根节点必须是普通对象 { ... }。';
      return;
    }
    mockStatData.value = parsed as Record<string, unknown>;
    bridgeController?.syncVariablesToSandbox(mockStatData.value);
    rebuildPreviewScene({ reloadIframe: true });
  } catch (err) {
    mockJsonError.value = `JSON 解析失败：${err instanceof Error ? err.message : String(err)}`;
  }
}

function handleSendFeedbackToChat(autoSend: boolean): void {
  const prompt = formatPreviewDiagnosticsForChat({
    viewportLabel: activeViewportLabel.value,
    viewportWidth: activeViewportWidth.value,
    viewportHeight: activeViewportHeight.value,
    overlaidDiffCount: virtualResult.value?.overlaidDiffCount ?? 0,
    overlaidDraftCount: virtualResult.value?.overlaidDraftCount ?? 0,
    diagnostics: composedScene.value?.diagnostics ?? [],
    runtimeErrors: runtimeErrors.value,
    undefinedPaths: allUndefinedPaths.value,
    userNote: userFeedbackNote.value,
  });
  if (autoSend) {
    emit('send-to-chat', prompt);
  } else {
    emit('insert-to-chat', prompt);
  }
}

// --- Lifecycle & Reactive Subscriptions (Never re-render while streaming!) ---

onMounted(() => {
  bridgeController = new SandboxBridgeController(
    () => iframeRef.value?.contentWindow ?? null,
    sessionToken.value,
    {
      onVarsUpdate(nextStatData) {
        mockStatData.value = deepClone(nextStatData);
        mockJsonText.value = JSON.stringify(mockStatData.value, null, 2);
        // Re-evaluate scene validation & EJS output without reloading the active iframe
        rebuildPreviewScene({ reloadIframe: false });
      },
      onRuntimeError(message) {
        if (!runtimeErrors.value.includes(message)) {
          runtimeErrors.value = [...runtimeErrors.value, message].slice(0, 20);
        }
      },
      onUndefinedVarRead(path) {
        if (!runtimeUndefinedReads.value.includes(path)) {
          runtimeUndefinedReads.value = [...runtimeUndefinedReads.value, path].slice(0, 30);
        }
      },
      onResize(height) {
        if (Number.isFinite(height) && height > 40) {
          measuredContentHeight.value = Math.round(height);
        }
      },
    },
  );

  bridgeController.registerExtensionHandler('ext:slash_command', payload => {
    const next = previewSlashInput(payload);
    if (next !== null) inputPreview.value = next;
  });

  if (stageRef.value) {
    stageAvailableWidth.value = stageRef.value.clientWidth || 640;
    if (typeof ResizeObserver !== 'undefined') {
      stageResizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.contentRect.width > 0) {
            stageAvailableWidth.value = entry.contentRect.width;
          }
        }
      });
      stageResizeObserver.observe(stageRef.value);
    }
  }

  rebuildPreviewScene({ reloadIframe: true });
});

onBeforeUnmount(() => {
  if (rebuildTimer !== null) {
    clearTimeout(rebuildTimer);
    rebuildTimer = null;
  }
  bridgeController?.dispose();
  bridgeController = null;
  stageResizeObserver?.disconnect();
  stageResizeObserver = null;
  sandboxSrcdoc.value = '';
});

watch(
  () => [
    props.store.boundAsset.value?.avatar,
    props.store.boundAsset.value?.cardFingerprint,
    props.store.boundAsset.value?.worldbookFingerprint,
    overlayStagedDiff.value,
    overlayUnsavedDraft.value,
    allowSandboxCdn.value,
    props.store.stagingDiffItems.value.map((d) => `${d.id}:${d.selected}:${d.status}:${d.updatedAt}`).join('|'),
    props.store.assetEditorDraft.mvuSchemaDraft.draftCode,
    props.store.assetEditorDraft.rxDraftForm.replaceString,
    props.store.assetEditorDraft.rxDraftForm.findRegex,
    props.store.assetEditorDraft.rxDraftForm.disabled,
    props.store.assetEditorDraft.wbDraftForm.content,
    props.store.assetEditorDraft.scriptDraftForm.content,
    selectedWorldbookPreviewUid.value,
    props.store.isGenerating.value,
  ],
  ([, , , , , , , , , , , , , , generating]) => {
    if (generating) return;
    scheduleRebuildPreview(180);
  },
);

watch(sampleMessageText, () => {
  if (props.store.isGenerating.value) return;
  scheduleRebuildPreview(220);
});

defineExpose({
  rebuildPreviewScene,
  getBridgeController: () => bridgeController,
});
</script>

<template>
  <section class="st-cw-panel">
    <!-- Unbound Guard -->
    <EmptyState
      v-if="!store.boundAsset.value"
      title="未绑定角色卡"
      description="选择一张角色卡后，即可在隔离沙盒中实时预览状态栏、微界面与待审提案效果。"
      :is-dual-pane="isDualPane"
    >
      <template #actions>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--primary"
          @click="emit('open-card-picker')"
        >
          选择角色卡
        </button>
      </template>
    </EmptyState>

    <div v-else class="st-cw-panel-scroll">
      <!-- Top Bar: Built-in Studio Packs + Overlay Toggles + Cross-Jumps -->
      <div class="st-cw-card">
        <div class="st-cw-toolbar-row st-cw-justify-between">
          <div class="st-cw-toolbar-row">
            <strong>👁️ 状态栏与微界面隔离沙盒</strong>
            <span
              class="st-cw-badge st-cw-badge--success"
              title="严格隔离 sandbox='allow-scripts'（无 allow-same-origin），预览脚本无法触碰宿主酒馆上下文"
            >
              隔离沙盒
            </span>
            <span
              v-if="virtualResult && virtualResult.overlaidDiffCount > 0"
              class="st-cw-badge st-cw-badge--accent"
            >
              已叠加 {{ virtualResult.overlaidDiffCount }} 项待审提案
            </span>
            <span
              v-if="virtualResult && virtualResult.overlaidDraftCount > 0"
              class="st-cw-badge st-cw-badge--warn"
            >
              已叠加 {{ virtualResult.overlaidDraftCount }} 项未保存草稿
            </span>
          </div>

          <div class="st-cw-toolbar-row">
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="emit('open-audition')">
              🧪 进入试演
            </button>
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="emit('open-diff')">
              ⚖️ 查看提案 ({{ store.pendingDiffCount.value }})
            </button>
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="emit('open-mvu')">
              🧬 MVU
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
              :disabled="store.isGenerating.value"
              @click="rebuildPreviewScene({ reloadIframe: true })"
            >
              ↻ 刷新预览
            </button>
          </div>
        </div>

        <div class="st-cw-chip-row">
          <button
            v-if="studioPack"
            type="button"
            class="st-cw-pack-chip"
            :class="{ 'st-cw-pack-chip--on': studioPack.enabled }"
            @click="store.togglePackEnabled(studioPack.id)"
          >
            <span>{{ studioPack.enabled ? '✓' : '○' }}</span>
            <span>积木：{{ studioPack.name }}</span>
          </button>
          <button
            v-if="mvuPack"
            type="button"
            class="st-cw-pack-chip"
            :class="{ 'st-cw-pack-chip--on': mvuPack.enabled }"
            @click="store.togglePackEnabled(mvuPack.id)"
          >
            <span>{{ mvuPack.enabled ? '✓' : '○' }}</span>
            <span>积木：{{ mvuPack.name }}</span>
          </button>
        </div>

        <div class="st-cw-toolbar-row st-cw-toolbar-row--wrap st-cw-mt-xs">
          <label class="st-cw-inline-check">
            <input v-model="overlayStagedDiff" type="checkbox" class="st-cw-checkbox" />
            <span>叠加已勾选待审提案（零写入即时预览）</span>
          </label>
          <label class="st-cw-inline-check">
            <input v-model="overlayUnsavedDraft" type="checkbox" class="st-cw-checkbox" />
            <span>叠加当前未保存草稿</span>
          </label>
          <label
            class="st-cw-inline-check"
            title="默认关闭以保持离线极速与最小外部依赖；若状态栏依赖外部 jQuery/Lodash/Vue/Tailwind CDN 可按需开启"
          >
            <input v-model="allowSandboxCdn" type="checkbox" class="st-cw-checkbox" />
            <span>允许沙盒加载外部 CDN 库</span>
          </label>
        </div>
      </div>

      <!-- Viewport Preset & Custom W x H px Bar -->
      <div class="st-cw-card">
        <div class="st-cw-viewport-bar">
          <button
            v-for="preset in VIEWPORT_PRESETS"
            :key="preset.id"
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :class="{ 'st-cw-btn--primary': viewportPreset === preset.id }"
            @click="selectViewportPreset(preset.id)"
          >
            {{ preset.label }}
          </button>

          <div class="st-cw-toolbar-row">
            <span class="st-cw-card-desc">自定义 px:</span>
            <input
              type="number"
              class="st-cw-input st-cw-viewport-px"
              aria-label="自定义视口宽度"
              min="240"
              max="2400"
              :value="customWidthPx"
              @input="handleCustomWidthInput(($event.target as HTMLInputElement).value)"
            />
            <span>×</span>
            <input
              type="number"
              class="st-cw-input st-cw-viewport-px"
              aria-label="自定义视口高度"
              min="200"
              max="2400"
              :value="customHeightPx"
              @input="handleCustomHeightInput(($event.target as HTMLInputElement).value)"
            />
            <span v-if="viewportScale < 1" class="st-cw-badge st-cw-badge--accent">
              缩放 {{ Math.round(viewportScale * 100) }}%
            </span>
          </div>
        </div>
      </div>

      <!-- Isolated Preview Stage -->
      <div ref="stageRef" class="st-cw-viewport-stage">
        <div class="st-cw-viewport-scaler" :style="scalerWrapperStyle">
          <div class="st-cw-viewport-frame" :style="frameInnerStyle">
            <iframe
              ref="iframeRef"
              class="st-cw-sandbox-iframe"
              :style="{ height: `${activeViewportHeight}px` }"
              :sandbox="SANDBOX_IFRAME_POLICY"
              :srcdoc="sandboxSrcdoc"
              title="状态栏与微界面隔离沙盒预览"
            />
          </div>
        </div>
      </div>

      <div v-if="inputPreview !== null" class="st-cw-card">
        <strong>沙盒填词预览 · 未发送到酒馆</strong>
        <pre class="st-cw-preview-item-body">{{ inputPreview }}</pre>
      </div>

      <!-- Live Diagnostics & One-Click AI Feedback Loop (Upfront above Mock Console per §4.4) -->
      <div class="st-cw-card st-cw-preview-diagnostics">
        <div class="st-cw-toolbar-row st-cw-justify-between">
          <div class="st-cw-toolbar-row">
            <strong>🔍 预览诊断与一键反馈 AI</strong>
            <span
              class="st-cw-badge"
              :class="totalDiagnosticCount > 0 ? 'st-cw-badge--danger' : 'st-cw-badge--success'"
            >
              {{ totalDiagnosticCount > 0 ? `${totalDiagnosticCount} 项诊断` : '运行正常' }}
            </span>
          </div>
          <span class="st-cw-card-desc">
            模式：{{
              composedScene?.mode === 'frontend'
                ? '前端界面块'
                : composedScene?.mode === 'mixed'
                  ? '混合渲染'
                  : '内联文本/宏'
            }}
            · 已应用 {{ composedScene?.appliedRegexCount ?? 0 }} 条显示正则
          </span>
        </div>

        <div v-if="totalDiagnosticCount > 0" class="st-cw-audit-list">
          <div
            v-for="(err, idx) in runtimeErrors"
            :key="`rt_${idx}`"
            class="st-cw-audit-item st-cw-audit-item--error"
          >
            <strong>[沙盒脚本异常]</strong> {{ err }}
          </div>
          <div
            v-for="diag in composedScene?.diagnostics ?? []"
            :key="diag.id"
            class="st-cw-audit-item"
            :class="
              diag.severity === 'error' ? 'st-cw-audit-item--error' : 'st-cw-audit-item--warn'
            "
          >
            <strong>[{{ diag.label }}]</strong> {{ diag.message }}
          </div>
          <div
            v-for="undefPath in runtimeUndefinedReads"
            :key="`u_${undefPath}`"
            class="st-cw-audit-item st-cw-audit-item--warn"
          >
            <strong>[未定义变量读取]</strong> 沙盒代码尝试读取 <code>{{ undefPath }}</code>
          </div>
        </div>

        <div class="st-cw-toolbar-row">
          <input
            v-model="userFeedbackNote"
            type="text"
            class="st-cw-input st-cw-flex-1"
            placeholder="补充样式/布局微调要求（选填，例如：把好感度进度条改成圆角渐变）"
          />
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="handleSendFeedbackToChat(false)"
          >
            填入对话微调
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            :disabled="store.isGenerating.value || Boolean(store.boundAssetBlockReason.value)"
            @click="handleSendFeedbackToChat(true)"
          >
            带预览问题直接发给 AI
          </button>
        </div>
      </div>

      <!-- Collapsible Schema-Driven Mock Variable Console (Collapsed by default per §4.4) -->
      <details class="st-cw-mock-panel">
        <summary>
          <span>
            🎛️ Mock 变量控制台
            <span
              v-if="liveZodIssues.length > 0"
              class="st-cw-badge st-cw-badge--danger st-cw-ml-xs"
            >
              Zod 校验异常 {{ liveZodIssues.length }}
            </span>
            <span
              v-else-if="virtualResult?.mvuState.activeTree"
              class="st-cw-badge st-cw-badge--success st-cw-ml-xs"
            >
              Schema 校验通过
            </span>
          </span>
          <span class="st-cw-card-desc">展开调节测试变量</span>
        </summary>

        <div class="st-cw-toolbar-row st-cw-mt-sm st-cw-justify-between">
          <div class="st-cw-toolbar-row">
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="handleResetMockDefaults">
              重置为 Schema 默认值
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              @click="mockJsonEditorOpen = !mockJsonEditorOpen"
            >
              {{ mockJsonEditorOpen ? '收起 JSON 视图' : 'JSON 编辑' }}
            </button>
          </div>
        </div>

        <!-- Zod Validation Issues -->
        <div v-if="liveZodIssues.length > 0" class="st-cw-audit-list st-cw-mt-sm">
          <div
            v-for="(issue, idx) in liveZodIssues"
            :key="idx"
            class="st-cw-audit-item st-cw-audit-item--error"
          >
            <code>{{ issue.path }}</code>：{{ issue.message }}
          </div>
        </div>

        <!-- JSON Fallback / Power Editor -->
        <div v-if="mockJsonEditorOpen" class="st-cw-field st-cw-mt-sm">
          <textarea
            v-model="mockJsonText"
            class="st-cw-textarea st-cw-code-textarea"
            rows="6"
          />
          <div v-if="mockJsonError" class="st-cw-card-desc st-cw-text-danger">
            {{ mockJsonError }}
          </div>
          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
              @click="handleApplyMockJson"
            >
              应用 Mock JSON
            </button>
          </div>
        </div>

        <!-- Structured Schema Controls -->
        <div
          v-else-if="virtualResult?.mvuState.activeTree?.children?.length"
          class="st-cw-mock-grid"
        >
          <MockVarNodeEditor
            v-for="child in virtualResult.mvuState.activeTree.children"
            :key="child.id"
            :node="child"
            :model-value="mockStatData[child.key]"
            @update:model-value="(val) => handleMockFieldUpdate(child.key, val)"
          />
        </div>

        <p v-else class="st-cw-card-desc st-cw-mt-sm">
          当前未检测到 Schema 或 [InitVar] 变量树，可点击「JSON 编辑」手动输入测试变量，或前往「MVU 工坊」生成脚手架。
        </p>
      </details>

      <!-- Sample Message & Lightweight EJS Worldbook Entry Preview -->
      <details class="st-cw-mock-panel">
        <summary>
          <span>📝 示例消息与世界书 EJS 条件预览</span>
          <span class="st-cw-card-desc">展开可自由编辑测试文本</span>
        </summary>

        <div class="st-cw-form-grid st-cw-mt-sm">
          <div class="st-cw-field">
            <label>示例消息模板</label>
            <select
              class="st-cw-select"
              :value="selectedSampleId"
              @change="applySampleTemplate(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="tpl in PREVIEW_SAMPLE_TEMPLATES" :key="tpl.id" :value="tpl.id">
                {{ tpl.label }}
              </option>
              <option value="__first_mes__">当前角色主开场白</option>
            </select>
          </div>

          <div class="st-cw-field">
            <label>世界书条目 EJS 展开预览（选填）</label>
            <select
              class="st-cw-select"
              :value="selectedWorldbookPreviewUid ?? ''"
              @change="
                selectedWorldbookPreviewUid =
                  ($event.target as HTMLSelectElement).value === ''
                    ? null
                    : Number(($event.target as HTMLSelectElement).value)
              "
            >
              <option value="">-- 不预览世界书条目 --</option>
              <option v-for="entry in virtualWorldbookEntries" :key="entry.uid" :value="entry.uid">
                #{{ entry.uid }} {{ entry.comment || '未命名条目' }}
              </option>
            </select>
          </div>

          <div class="st-cw-field st-cw-field--full">
            <label>测试消息正文（支持 &lt;StatusPlaceHolderImpl/&gt;、&lt;forum&gt; 与自定义标签）</label>
            <textarea
              v-model="sampleMessageText"
              class="st-cw-textarea st-cw-code-textarea"
              rows="5"
            />
          </div>

          <div
            v-if="composedScene?.ejsEntryOutput !== undefined"
            class="st-cw-field st-cw-field--full"
          >
            <label>世界书条目轻量 EJS 展开结果</label>
            <pre class="st-cw-preview-item-body st-cw-max-h-md">{{
              composedScene.ejsEntryOutput
            }}</pre>
          </div>
        </div>
      </details>
    </div>
  </section>
</template>
