<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { normalizeCardScriptsReadOnly } from '@/domain/cardScriptsNormalizer';
import { parseCardInitVar } from '@/domain/initVarParser';
import {
  auditCrossAssetVariablePaths,
  formatAuditFindingsForChat,
  type CrossAssetPathAuditResult,
} from '@/domain/mvuPathAuditor';
import { parseMvuZodScript } from '@/domain/mvuZodParser';
import type { WorkbenchStore } from '@/state/workbenchStore';

const CardAuditPane = defineAsyncComponent(() => import('../CardAuditPane.vue'));

const props = defineProps<{
  store: WorkbenchStore;
}>();

const emit = defineEmits<{
  (e: 'open-worldbook-entry', uid: number): void;
  (e: 'insert-to-chat', text: string): void;
  (e: 'send-to-chat', text: string): void;
}>();

const isStandaloneMode = computed(
  () => props.store.threadProfileState.value.bindingKind === 'standalone_worldbook',
);
const pathAuditResult = ref<CrossAssetPathAuditResult | null>(null);

function resolveActiveVariableRoot() {
  const asset = props.store.boundAsset.value;
  if (!asset) return null;

  const draftCode = props.store.assetEditorDraft.mvuSchemaDraft.draftCode;
  if (draftCode.trim()) {
    const parsed = parseMvuZodScript(draftCode);
    if (parsed.ok) return parsed.root;
  }

  const scripts = normalizeCardScriptsReadOnly(asset.card).scripts;
  for (const sc of scripts) {
    if (/registerMvuSchema\s*\(/.test(sc.content) || /\bSchema\s*=\s*z\./.test(sc.content)) {
      const parsed = parseMvuZodScript(sc.content);
      if (parsed.ok) return parsed.root;
    }
  }

  const initVar = parseCardInitVar(asset);
  return initVar.inferredTree ?? null;
}

function runPathAudit(): void {
  const asset = props.store.boundAsset.value;
  if (!asset) {
    pathAuditResult.value = null;
    return;
  }
  pathAuditResult.value = auditCrossAssetVariablePaths(asset, resolveActiveVariableRoot());
}

watch(
  () => [
    props.store.boundAsset.value?.avatar,
    props.store.boundAsset.value?.cardFingerprint,
    props.store.boundAsset.value?.worldbookFingerprint,
    props.store.assetEditorDraft.mvuSchemaDraft.draftCode,
    props.store.isGenerating.value,
  ],
  ([, , , , generating]) => {
    if (generating) return;
    runPathAudit();
  },
  { immediate: true },
);

const auditErrorCount = computed(
  () => pathAuditResult.value?.findings.filter((f) => f.severity === 'error').length ?? 0,
);
const auditWarnCount = computed(
  () => pathAuditResult.value?.findings.filter((f) => f.severity === 'warning').length ?? 0,
);

function sendPathAuditToChat(autoSend: boolean): void {
  if (!pathAuditResult.value) return;
  const prompt = formatAuditFindingsForChat(pathAuditResult.value);
  if (autoSend) {
    emit('send-to-chat', prompt);
  } else {
    emit('insert-to-chat', prompt);
  }
}
</script>

<template>
  <template
    v-if="isStandaloneMode && store.standaloneWorldbookAsset.value?.status === 'loaded'"
  >
    <CardAuditPane
      :standalone-worldbook="store.standaloneWorldbookAsset.value"
      :user="store.getHostLiveContext()?.name1"
      @edit="emit('open-worldbook-entry', $event)"
    />
  </template>

  <template v-else-if="store.boundAsset.value">
    <!-- 1. Full-Card Inspection (CardAuditPane) -->
    <CardAuditPane
      :asset="store.boundAsset.value"
      :user="store.getHostLiveContext()?.name1"
      @edit="emit('open-worldbook-entry', $event)"
    />

    <!-- 2. Cross-Asset Variable Path Consistency Inspection (Merged from MVU Studio per §4.4) -->
    <div class="st-cw-card">
      <div class="st-cw-toolbar-row st-cw-justify-between">
        <div class="st-cw-toolbar-row">
          <strong>🩺 跨资产变量路径检查（零 Token）</strong>
          <span v-if="pathAuditResult" class="st-cw-badge">
            已定义 {{ pathAuditResult.definedPathCount }} · 引用
            {{ pathAuditResult.scannedReferenceCount }}
          </span>
          <span
            v-if="pathAuditResult && auditErrorCount > 0"
            class="st-cw-badge st-cw-badge--danger"
          >
            {{ auditErrorCount }} 处错误
          </span>
          <span
            v-else-if="pathAuditResult && auditWarnCount > 0"
            class="st-cw-badge st-cw-badge--warn"
          >
            {{ auditWarnCount }} 处警告
          </span>
          <span
            v-else-if="pathAuditResult?.schemaAvailable"
            class="st-cw-badge st-cw-badge--success"
          >
            路径一致
          </span>
        </div>

        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="store.isGenerating.value"
            @click="runPathAudit"
          >
            重新检查
          </button>
          <button
            v-if="
              pathAuditResult &&
              (pathAuditResult.findings.length > 0 || pathAuditResult.ejsErrors.length > 0)
            "
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="sendPathAuditToChat(false)"
          >
            填入对话让 AI 修复
          </button>
          <button
            v-if="
              pathAuditResult &&
              (pathAuditResult.findings.length > 0 || pathAuditResult.ejsErrors.length > 0)
            "
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="store.isGenerating.value || Boolean(store.boundAssetBlockReason.value)"
            @click="sendPathAuditToChat(true)"
          >
            直接发给 AI 修复
          </button>
        </div>
      </div>

      <p v-if="!pathAuditResult?.schemaAvailable" class="st-cw-card-desc">
        当前未检测到可用的 Schema 或 [InitVar] 变量树，无法执行静态路径比对。
      </p>

      <div
        v-else-if="pathAuditResult.findings.length === 0 && pathAuditResult.ejsErrors.length === 0"
        class="st-cw-card-desc st-cw-text-success"
      >
        已静态扫描主世界书、卡级局部正则、卡内脚本与 [InitVar]（共
        {{ pathAuditResult.scannedReferenceCount }} 处变量引用），未发现未定义死路径或 EJS
        语法错误。
      </div>

      <div v-else class="st-cw-audit-list">
        <div
          v-for="(item, idx) in pathAuditResult.findings"
          :key="`f_${idx}`"
          class="st-cw-audit-item"
          :class="
            item.severity === 'error'
              ? 'st-cw-audit-item--error'
              : item.severity === 'warning'
                ? 'st-cw-audit-item--warn'
                : 'st-cw-audit-item--info'
          "
        >
          <div class="st-cw-toolbar-row st-cw-justify-between">
            <span>
              <span class="st-cw-badge">{{ item.sourceLabel }}</span>
              <code class="st-cw-ml-xs">{{ item.normalizedPath }}</code>
            </span>
            <span class="st-cw-mono-hint">{{ item.rawReference }}</span>
          </div>
          <div>{{ item.reason }}</div>
          <div v-if="item.suggestions.length > 0" class="st-cw-card-desc">
            建议：{{ item.suggestions.join('、') }}
          </div>
        </div>

        <div
          v-for="(ejsErr, idx) in pathAuditResult.ejsErrors"
          :key="`e_${idx}`"
          class="st-cw-audit-item st-cw-audit-item--warn"
        >
          <div>
            <span class="st-cw-badge">{{ ejsErr.sourceLabel }}</span>
            <span class="st-cw-ml-xs">EJS 模板错误：{{ ejsErr.message }}</span>
          </div>
        </div>
      </div>
    </div>
  </template>
</template>
