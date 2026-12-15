<script setup lang="ts">
import { ref } from 'vue';
import type { WorldbookEntryFormState } from '@/domain/diffEngine';
import { WORLDBOOK_EJS_SNIPPETS } from '@/domain/mvuPathAuditor';
import {
  WORLDBOOK_LOGIC_LABELS,
  WORLDBOOK_POSITION_LABELS,
  WORLDBOOK_ROLE_LABELS,
} from '@/domain/worldbookDefaults';

const props = withDefaults(
  defineProps<{
    form: WorldbookEntryFormState;
    title: string;
    saving?: boolean;
    saveLabel?: string;
    knownSchemaPaths?: readonly string[];
    compact?: boolean;
    showSafetyHint?: boolean;
  }>(),
  {
    saving: false,
    saveLabel: '保存条目',
    knownSchemaPaths: () => [],
    compact: false,
    showSafetyHint: true,
  },
);

const emit = defineEmits<{
  (e: 'save'): void;
  (e: 'cancel'): void;
}>();

const selectedEjsVarPath = ref('');

function insertEjsSnippet(buildFn: (varPath: string) => string): void {
  const chosenPath = selectedEjsVarPath.value.trim() || props.knownSchemaPaths[0] || '好感度';
  const filled = buildFn(chosenPath);
  props.form.content = props.form.content.trim()
    ? `${props.form.content.replace(/\s+$/, '')}\n\n${filled}`
    : filled;
}
</script>

<template>
  <div :class="compact ? 'st-cw-inline-wb-editor' : 'st-cw-card st-cw-card--active'">
    <div class="st-cw-toolbar-row st-cw-justify-between">
      <strong>{{ title }}</strong>
      <div class="st-cw-toolbar-row">
        <span v-if="showSafetyHint" class="st-cw-save-hint">自动快照 · 可回滚</span>
        <button type="button" class="st-cw-btn st-cw-btn--sm" @click="emit('cancel')">
          取消
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
          :disabled="saving"
          @click="emit('save')"
        >
          {{ saving ? '保存中…' : saveLabel }}
        </button>
      </div>
    </div>

    <div class="st-cw-form-grid">
      <div class="st-cw-field st-cw-field--full">
        <label title="原始字段名：comment">条目标题</label>
        <input v-model="form.comment" class="st-cw-input" type="text" />
      </div>

      <div class="st-cw-field">
        <label class="st-cw-inline-check" title="原始字段名：constant">
          <input v-model="form.constant" type="checkbox" class="st-cw-checkbox" />
          <span>蓝灯常驻</span>
        </label>
      </div>

      <div class="st-cw-field">
        <label class="st-cw-inline-check" title="原始字段名：disable">
          <input v-model="form.disable" type="checkbox" class="st-cw-checkbox" />
          <span>禁用此条目</span>
        </label>
      </div>

      <div class="st-cw-field st-cw-field--full">
        <label title="原始字段名：key">主关键词（逗号分隔）</label>
        <input
          v-model="form.keyText"
          class="st-cw-input"
          type="text"
          placeholder="关键词1, 关键词2"
        />
      </div>

      <div class="st-cw-field">
        <label title="原始字段名：keysecondary">副关键词（逗号分隔）</label>
        <input v-model="form.keysecondaryText" class="st-cw-input" type="text" />
      </div>

      <div class="st-cw-field">
        <label title="原始字段名：selectiveLogic">副关键词逻辑</label>
        <select v-model.number="form.selectiveLogic" class="st-cw-select">
          <option v-for="(label, val) in WORLDBOOK_LOGIC_LABELS" :key="val" :value="Number(val)">
            {{ label }}
          </option>
        </select>
      </div>

      <div class="st-cw-field">
        <label title="原始字段名：position">注入位置</label>
        <select v-model.number="form.position" class="st-cw-select">
          <option
            v-for="(label, val) in WORLDBOOK_POSITION_LABELS"
            :key="val"
            :value="Number(val)"
          >
            {{ label }}
          </option>
        </select>
      </div>

      <div class="st-cw-field">
        <label title="原始字段名：role">消息角色</label>
        <select v-model.number="form.role" class="st-cw-select">
          <option v-for="(label, val) in WORLDBOOK_ROLE_LABELS" :key="val" :value="Number(val)">
            {{ label }}
          </option>
        </select>
      </div>

      <div class="st-cw-field">
        <label title="原始字段名：depth / order">注入深度 / 优先级</label>
        <div class="st-cw-toolbar-row">
          <input
            v-model.number="form.depth"
            class="st-cw-input st-cw-input--half"
            type="number"
            min="0"
            title="注入深度 (depth)"
          />
          <input
            v-model.number="form.order"
            class="st-cw-input st-cw-input--half"
            type="number"
            title="优先级 / 顺序 (order)"
          />
        </div>
      </div>

      <div class="st-cw-field">
        <label title="原始字段名：scanDepth">扫描深度（留空使用全局默认）</label>
        <input
          v-model="form.scanDepthText"
          class="st-cw-input"
          type="text"
          placeholder="留空表示默认"
        />
      </div>

      <div class="st-cw-field st-cw-field--full">
        <label title="原始字段名：sticky / cooldown / delay">时序控制（Sticky / Cooldown / Delay，留空表示不启用）</label>
        <div class="st-cw-toolbar-row">
          <input
            v-model="form.stickyText"
            class="st-cw-input st-cw-flex-1"
            type="text"
            inputmode="numeric"
            placeholder="Sticky（持续回合）"
            title="黏性持续回合 (sticky)"
          />
          <input
            v-model="form.cooldownText"
            class="st-cw-input st-cw-flex-1"
            type="text"
            inputmode="numeric"
            placeholder="Cooldown（冷却回合）"
            title="冷却回合 (cooldown)"
          />
          <input
            v-model="form.delayText"
            class="st-cw-input st-cw-flex-1"
            type="text"
            inputmode="numeric"
            placeholder="Delay（延迟回合）"
            title="延迟回合 (delay)"
          />
        </div>
      </div>

      <div class="st-cw-field st-cw-field--full">
        <div class="st-cw-toolbar-row st-cw-toolbar-row--wrap">
          <label class="st-cw-inline-check" title="原始字段名：excludeRecursion">
            <input v-model="form.excludeRecursion" type="checkbox" class="st-cw-checkbox" />
            <span>不可被递归触发</span>
          </label>
          <label class="st-cw-inline-check" title="原始字段名：preventRecursion">
            <input v-model="form.preventRecursion" type="checkbox" class="st-cw-checkbox" />
            <span>阻止继续递归</span>
          </label>
          <label class="st-cw-inline-check" title="原始字段名：delayUntilRecursion">
            <span>延迟递归：</span>
            <input v-model="form.delayUntilRecursionText" class="st-cw-input st-cw-input--xs" />
          </label>
        </div>
      </div>

      <div class="st-cw-field st-cw-field--full">
        <label title="原始字段名：content">条目正文（{{ form.content.length }} 字）</label>
        <textarea
          v-model="form.content"
          class="st-cw-textarea"
          :rows="compact ? 5 : 7"
        />

        <details v-if="!compact" class="st-cw-ejs-helper st-cw-mt-sm">
          <summary>⚡ 轻量 EJS 条件片段助手</summary>
          <div class="st-cw-toolbar-row st-cw-mt-sm">
            <select
              v-model="selectedEjsVarPath"
              class="st-cw-select st-cw-flex-1 st-cw-select--sm"
            >
              <option value="">-- 使用片段默认路径（或选择已知变量路径替换）--</option>
              <option v-for="p in knownSchemaPaths" :key="p" :value="p">
                stat_data.{{ p }}
              </option>
            </select>
          </div>
          <div class="st-cw-chip-row">
            <button
              v-for="snip in WORLDBOOK_EJS_SNIPPETS"
              :key="snip.id"
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :title="snip.description"
              @click="insertEjsSnippet(snip.build)"
            >
              + {{ snip.label }}
            </button>
          </div>
        </details>
      </div>
    </div>
  </div>
</template>
