<script setup lang="ts">
import { ref } from 'vue';
import type { CompatLevel, StopStringPolicy } from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';
import PanelToolbar from './shared/PanelToolbar.vue';
import SectionHeader from './shared/SectionHeader.vue';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const pendingFullConfirm = ref(false);
const MAX_TOKEN_PRESETS = [8192, 16384, 32768, 65536] as const;

const COMPAT_OPTIONS: Array<{ value: CompatLevel; label: string; desc: string }> = [
  {
    value: 'isolated',
    label: '隔离',
    desc: '原文直发，不运行宏、正则或宿主钩子，保持完全独立。',
  },
  {
    value: 'standard',
    label: '标准（默认）',
    desc: '在发送副本上解析预设/积木宏与历史正则，绝不写入酒馆 chatMetadata，也不派发钩子。',
  },
  {
    value: 'full',
    label: '完整',
    desc: '真实发送前派发酒馆 PROMPT_READY / SETTINGS_READY 钩子（支持 EJS 预设与扩展脚本），工作台自有段落启用哨兵防执行。',
  },
];

function handleSelectCompat(level: CompatLevel, event?: Event): void {
  if (
    level === 'full' &&
    !props.store.uiPrefs.fullCompatWarningAck &&
    props.store.activeCompatLevel.value !== 'full'
  ) {
    pendingFullConfirm.value = true;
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
  pendingFullConfirm.value = false;
  props.store.setActiveThreadCompatLevel(level);
}

function confirmEnableFull(): void {
  pendingFullConfirm.value = false;
  props.store.setActiveThreadCompatLevel('full');
}

function handleStopPolicyChange(policy: StopStringPolicy): void {
  props.store.updateContextBudget({ stopStringPolicy: policy });
}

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
</script>

<template>
  <section class="st-cw-panel">
    <PanelToolbar
      title="兼容与预算"
      description="配置当前对话的酒馆生态兼容级别、停止串保护以及上下文与输出 Token 预算（绝不修改宿主预设文件）。"
    />

    <div class="st-cw-panel-scroll">
      <!-- Per-Thread Compatibility Level -->
      <div class="st-cw-card">
        <SectionHeader
          title="本对话宿主兼容级别"
          subtitle="每个写卡对话可独立切换，随时可回退至标准或隔离档"
        />

        <div class="st-cw-compat-stack" role="radiogroup" aria-label="本对话宿主兼容级别">
          <label
            v-for="opt in COMPAT_OPTIONS"
            :key="opt.value"
            class="st-cw-compat-radio"
            :class="{ 'st-cw-compat-radio--active': store.activeCompatLevel.value === opt.value }"
          >
            <input
              type="radio"
              class="st-cw-compat-radio-input"
              name="st_cw_settings_compat"
              :value="opt.value"
              :checked="store.activeCompatLevel.value === opt.value"
              :disabled="store.isGenerating.value"
              @change="handleSelectCompat(opt.value, $event)"
            />
            <span class="st-cw-compat-radio-body">
              <strong>{{ opt.label }}</strong>
              <small class="st-cw-text-muted">{{ opt.desc }}</small>
            </span>
          </label>
        </div>

        <div v-if="pendingFullConfirm" class="st-cw-banner st-cw-banner--warn">
          <span>
            开启「完整」档后，每次真实发送会派发宿主 PROMPT_READY / SETTINGS_READY 事件（10 秒超时回退 + 结构校验 + 哨兵保护），外部脚本可能修改发送内容。确认开启？
          </span>
          <div class="st-cw-toolbar-row">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
              @click="confirmEnableFull"
            >
              确认开启完整档
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="pendingFullConfirm = false"
            >
              取消
            </button>
          </div>
        </div>

        <div
          v-if="store.assembledPreview.value.regexDegraded && store.activeCompatLevel.value !== 'isolated'"
          class="st-cw-banner st-cw-banner--info"
        >
          <span>
            未检测到酒馆助手（JS-Slash-Runner）正则接口：宏解析仍正常工作，历史段正则已自动降级跳过。
          </span>
        </div>
      </div>

      <!-- Stop String Guard -->
      <div class="st-cw-card">
        <SectionHeader
          title="停止串保护策略（全局）"
          subtitle="防止酒馆角色扮演用的停止串（如 </content>）误截断写卡输出"
        />

        <div class="st-cw-radio-stack" role="radiogroup" aria-label="停止串策略">
          <label class="st-cw-inline-check">
            <input
              type="radio"
              name="st_cw_stop_policy"
              value="strip"
              :checked="(store.contextBudget.value.stopStringPolicy ?? 'strip') === 'strip'"
              @change="handleStopPolicyChange('strip')"
            />
            <span>默认移除请求中的 stop 字段（推荐，兼容全部后端）</span>
          </label>
          <label class="st-cw-inline-check">
            <input
              type="radio"
              name="st_cw_stop_policy"
              value="follow_host"
              :checked="store.contextBudget.value.stopStringPolicy === 'follow_host'"
              @change="handleStopPolicyChange('follow_host')"
            />
            <span>跟随宿主当前停止串</span>
          </label>
        </div>
      </div>

      <!-- Context Budget & Output Token Limits -->
      <div class="st-cw-card">
        <SectionHeader
          title="上下文预算与输出上限"
          :badge="
            store.effectiveMaxTokensInfo.value.hostMaxContext
              ? `宿主上下文 ${store.effectiveMaxTokensInfo.value.hostMaxContext.toLocaleString()} tok`
              : undefined
          "
          subtitle="仅作用于工作台请求；超过输入上限时将弹出拦截面板供选择处理方式"
        />

        <div class="st-cw-check-stack">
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
            <span>∞ 无上限透传模式（解除查阅 / 目录 / 诊断字符软上限，仍保留随机边界保护）</span>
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
            <span>📌 将草稿本「已拍板」内容注入稳定上下文</span>
          </label>
        </div>

        <div class="st-cw-budget-max-row">
          <div class="st-cw-field st-cw-field--full">
            <label for="st_cw_cfg_max_out">
              输出 max_tokens 覆写
              <small class="st-cw-text-muted">
                （当前宿主：{{ store.effectiveMaxTokensInfo.value.hostMaxTokens ?? '未读取' }}）
              </small>
            </label>
            <div class="st-cw-budget-max-controls">
              <input
                id="st_cw_cfg_max_out"
                class="st-cw-input st-cw-budget-max-input"
                type="number"
                min="256"
                step="256"
                :value="store.contextBudget.value.maxOutputTokensOverride ?? ''"
                placeholder="留空则跟随宿主"
                @change="handleMaxTokensOverrideInput"
              />
              <div class="st-cw-toolbar-row st-cw-toolbar-row--wrap">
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
          </div>
        </div>

        <div class="st-cw-budget-grid st-cw-budget-grid--2col">
          <div class="st-cw-field">
            <label for="st_cw_cfg_read_chars">单次按需查阅软上限（字）</label>
            <input
              id="st_cw_cfg_read_chars"
              class="st-cw-input"
              type="number"
              min="2000"
              step="2000"
              :disabled="store.contextBudget.value.unlimitedPassThrough"
              :value="store.contextBudget.value.readMaxChars"
              @change="handleReadMaxCharsInput"
            />
          </div>

          <div class="st-cw-field">
            <label for="st_cw_cfg_catalog_chars">常驻卡目录软上限（字）</label>
            <input
              id="st_cw_cfg_catalog_chars"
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
            <label for="st_cw_cfg_diag_chars">试演诊断软上限（字）</label>
            <input
              id="st_cw_cfg_diag_chars"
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
            <label for="st_cw_cfg_retain_turns">
              保留近期查阅轮数
              <small class="st-cw-text-muted">（留空=全留）</small>
            </label>
            <input
              id="st_cw_cfg_retain_turns"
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
    </div>
  </section>
</template>
