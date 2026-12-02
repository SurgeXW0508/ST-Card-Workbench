<script setup lang="ts">
import { ref } from 'vue';
import {
  createDefaultZodField,
  type ZodFieldNode,
  type ZodNodeKind,
} from '@/domain/mvuZodParser';

defineOptions({
  name: 'ZodTreeNodeItem',
});

const props = defineProps<{
  node: ZodFieldNode;
  depth?: number;
  index?: number;
  siblingCount?: number;
  isValueSpec?: boolean;
  readonly?: boolean;
}>();

const emit = defineEmits<{
  (e: 'change'): void;
  (e: 'remove'): void;
  (e: 'move', direction: 'up' | 'down'): void;
}>();

const expanded = ref((props.depth ?? 0) < 2);

const KIND_OPTIONS: ReadonlyArray<{ value: ZodNodeKind; label: string }> = [
  { value: 'number', label: '数值 (number)' },
  { value: 'string', label: '文本 (string)' },
  { value: 'boolean', label: '开关 (boolean)' },
  { value: 'enum', label: '枚举 (enum)' },
  { value: 'object', label: '嵌套对象 (object)' },
  { value: 'record', label: '动态键值 (record)' },
  { value: 'array', label: '数组列表 (array)' },
  { value: 'raw_expr', label: '原始表达式 (raw)' },
];

function handleKindChange(nextKind: ZodNodeKind): void {
  if (props.readonly || props.node.kind === nextKind) return;
  const fresh = createDefaultZodField(props.node.key, nextKind);
  const keepDesc = props.node.description;
  const keepOptional = props.node.optional;

  props.node.kind = fresh.kind;
  props.node.loose = fresh.loose;
  props.node.coerce = fresh.coerce;
  props.node.isInt = fresh.isInt;
  props.node.min = fresh.min;
  props.node.max = fresh.max;
  props.node.clamp = fresh.clamp;
  props.node.enumValues = fresh.enumValues;
  props.node.orLiterals = undefined;
  props.node.defaultMode = fresh.defaultMode;
  props.node.defaultValue = fresh.defaultValue;
  props.node.children = fresh.children;
  props.node.recordPartial = fresh.recordPartial;
  props.node.recordKeyExpr = fresh.recordKeyExpr;
  props.node.valueNode = fresh.valueNode;
  props.node.itemNode = fresh.itemNode;
  props.node.rawExpr = fresh.rawExpr;
  props.node.sourceExpr = undefined;
  props.node.parsedSignature = undefined;
  props.node.description = keepDesc;
  props.node.optional = keepOptional;
  expanded.value = true;
  emit('change');
}

function addChildField(): void {
  if (props.readonly) return;
  if (!Array.isArray(props.node.children)) {
    props.node.children = [];
  }
  const existingKeys = new Set(props.node.children.map((c) => c.key));
  let idx = props.node.children.length + 1;
  let key = `字段${idx}`;
  while (existingKeys.has(key)) {
    idx += 1;
    key = `字段${idx}`;
  }
  props.node.children.push(createDefaultZodField(key, 'number'));
  expanded.value = true;
  emit('change');
}

function removeChildAt(childIdx: number): void {
  if (props.readonly || !Array.isArray(props.node.children)) return;
  props.node.children.splice(childIdx, 1);
  emit('change');
}

function moveChildAt(childIdx: number, dir: 'up' | 'down'): void {
  if (props.readonly || !Array.isArray(props.node.children)) return;
  const target = dir === 'up' ? childIdx - 1 : childIdx + 1;
  if (target < 0 || target >= props.node.children.length) return;
  const [moved] = props.node.children.splice(childIdx, 1);
  props.node.children.splice(target, 0, moved);
  emit('change');
}

function parseOptionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : undefined;
}

function handleMinInput(ev: Event): void {
  const raw = (ev.target as HTMLInputElement).value;
  props.node.min = parseOptionalNumber(raw);
  emit('change');
}

function handleMaxInput(ev: Event): void {
  const raw = (ev.target as HTMLInputElement).value;
  props.node.max = parseOptionalNumber(raw);
  emit('change');
}

function handleDefaultNumberInput(ev: Event): void {
  const raw = (ev.target as HTMLInputElement).value;
  const parsed = parseOptionalNumber(raw);
  props.node.defaultValue = parsed ?? 0;
  if (!props.node.defaultMode || props.node.defaultMode === 'none') {
    props.node.defaultMode = 'default';
  }
  emit('change');
}

function formatEnumValuesForInput(values: readonly string[] | undefined): string {
  return (values ?? []).map((v) => (v === '' ? '""' : v)).join(', ');
}

function parseEnumValuesFromInput(raw: string): string[] {
  if (!raw.trim()) return ['默认'];
  const parts = raw.split(/[,，\n]/);
  const result: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const t = parts[i].trim();
    if (t === '""' || t === "''") {
      result.push('');
    } else if (t === '') {
      // Preserve explicit empty slots (e.g. `, Workshop` or `A, , B`)
      if (parts.length > 1 && i < parts.length - 1) {
        result.push('');
      }
    } else if (
      (t.startsWith('"') && t.endsWith('"') && t.length >= 2) ||
      (t.startsWith("'") && t.endsWith("'") && t.length >= 2)
    ) {
      result.push(t.slice(1, -1));
    } else {
      result.push(t);
    }
  }
  return result.length > 0 ? result : ['默认'];
}

function handleEnumValuesInput(ev: Event): void {
  const raw = (ev.target as HTMLInputElement).value;
  props.node.enumValues = parseEnumValuesFromInput(raw);
  if (
    props.node.defaultMode !== 'none' &&
    (typeof props.node.defaultValue !== 'string' || !props.node.enumValues.includes(props.node.defaultValue))
  ) {
    props.node.defaultValue = props.node.enumValues[0];
  }
  emit('change');
}

function handleDefaultModeChange(ev: Event): void {
  const mode = (ev.target as HTMLSelectElement).value as 'none' | 'default' | 'prefault';
  props.node.defaultMode = mode;
  if (mode !== 'none' && props.node.defaultValue === undefined) {
    if (props.node.kind === 'number') props.node.defaultValue = 0;
    else if (props.node.kind === 'string') props.node.defaultValue = '';
    else if (props.node.kind === 'boolean') props.node.defaultValue = false;
    else if (props.node.kind === 'enum') props.node.defaultValue = props.node.enumValues?.[0] ?? '';
    else if (props.node.kind === 'object' || props.node.kind === 'record') props.node.defaultValue = {};
    else if (props.node.kind === 'array') props.node.defaultValue = [];
  }
  emit('change');
}

function ensureRecordValueNode(): void {
  if (!props.node.valueNode) {
    props.node.valueNode = createDefaultZodField('value', 'object');
  }
}

function ensureArrayItemNode(): void {
  if (!props.node.itemNode) {
    props.node.itemNode = createDefaultZodField('item', 'string');
  }
}
</script>

<template>
  <div
    class="st-cw-zod-node"
    :class="{
      'st-cw-zod-node--nested': node.kind === 'object' || node.kind === 'record' || node.kind === 'array',
      'st-cw-zod-node--raw': node.kind === 'raw_expr',
    }"
  >
    <div class="st-cw-zod-node-head">
      <div class="st-cw-toolbar-row">
        <button
          v-if="node.kind === 'object' || node.kind === 'record' || node.kind === 'array'"
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          :title="expanded ? '折叠子节点' : '展开子节点'"
          @click="expanded = !expanded"
        >
          {{ expanded ? '▾' : '▸' }}
        </button>

        <template v-if="isValueSpec">
          <span class="st-cw-badge st-cw-badge--accent">{{ node.key }}</span>
        </template>
        <template v-else>
          <input
            v-model="node.key"
            class="st-cw-input st-cw-zod-key-input"
            type="text"
            placeholder="字段键名"
            :disabled="readonly"
            @input="emit('change')"
          />
        </template>

        <select
          class="st-cw-select"
          style="width: auto; min-width: 120px; padding: 4px 8px; font-size: 12px;"
          :value="node.kind"
          :disabled="readonly"
          @change="handleKindChange(($event.target as HTMLSelectElement).value as ZodNodeKind)"
        >
          <option v-for="opt in KIND_OPTIONS" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </option>
        </select>

        <span v-if="node.kind === 'raw_expr'" class="st-cw-badge st-cw-badge--warn">
          保留复杂源码表达式
        </span>
      </div>

      <div v-if="!readonly && !isValueSpec" class="st-cw-toolbar-row">
        <button
          v-if="node.kind === 'object'"
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          @click="addChildField"
        >
          + 子字段
        </button>
        <button
          v-if="typeof index === 'number' && index > 0"
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          title="上移"
          @click="emit('move', 'up')"
        >
          ↑
        </button>
        <button
          v-if="typeof index === 'number' && typeof siblingCount === 'number' && index < siblingCount - 1"
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          title="下移"
          @click="emit('move', 'down')"
        >
          ↓
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
          @click="emit('remove')"
        >
          删除
        </button>
      </div>
    </div>

    <!-- Raw expression fallback node: preserves exact source text without disturbing siblings -->
    <div v-if="node.kind === 'raw_expr'" class="st-cw-field">
      <label>原始 Zod 表达式（含自定义 .transform / .superRefine 等，完整原样写回）</label>
      <textarea
        v-model="node.rawExpr"
        class="st-cw-textarea st-cw-code-textarea"
        rows="3"
        :disabled="readonly"
        @input="emit('change')"
      />
    </div>

    <!-- Structured node controls -->
    <template v-else>
      <div class="st-cw-zod-node-controls">
        <!-- Number specific -->
        <template v-if="node.kind === 'number'">
          <div class="st-cw-field">
            <label>默认值</label>
            <input
              class="st-cw-input"
              type="number"
              :value="typeof node.defaultValue === 'number' ? node.defaultValue : 0"
              :disabled="readonly"
              @input="handleDefaultNumberInput"
            />
          </div>
          <div class="st-cw-field">
            <label>最小值 (min)</label>
            <input
              class="st-cw-input"
              type="number"
              placeholder="无限制"
              :value="node.min ?? ''"
              :disabled="readonly"
              @input="handleMinInput"
            />
          </div>
          <div class="st-cw-field">
            <label>最大值 (max)</label>
            <input
              class="st-cw-input"
              type="number"
              placeholder="无限制"
              :value="node.max ?? ''"
              :disabled="readonly"
              @input="handleMaxInput"
            />
          </div>
          <div class="st-cw-field">
            <label>数值选项</label>
            <div class="st-cw-toolbar-row">
              <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
                <input v-model="node.coerce" type="checkbox" class="st-cw-checkbox" :disabled="readonly" @change="emit('change')" />
                coerce
              </label>
              <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
                <input v-model="node.isInt" type="checkbox" class="st-cw-checkbox" :disabled="readonly" @change="emit('change')" />
                int
              </label>
              <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
                <input v-model="node.clamp" type="checkbox" class="st-cw-checkbox" :disabled="readonly" @change="emit('change')" />
                clamp
              </label>
            </div>
          </div>
        </template>

        <!-- String specific -->
        <template v-else-if="node.kind === 'string'">
          <div class="st-cw-field">
            <label>默认值</label>
            <input
              class="st-cw-input"
              type="text"
              :value="typeof node.defaultValue === 'string' ? node.defaultValue : ''"
              :disabled="readonly"
              @input="node.defaultValue = ($event.target as HTMLInputElement).value; emit('change')"
            />
          </div>
        </template>

        <!-- Boolean specific -->
        <template v-else-if="node.kind === 'boolean'">
          <div class="st-cw-field">
            <label>默认值与选项</label>
            <div class="st-cw-toolbar-row">
              <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
                <input
                  type="checkbox"
                  class="st-cw-checkbox"
                  :checked="Boolean(node.defaultValue)"
                  :disabled="readonly"
                  @change="node.defaultValue = ($event.target as HTMLInputElement).checked; emit('change')"
                />
                默认 true
              </label>
              <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
                <input v-model="node.coerce" type="checkbox" class="st-cw-checkbox" :disabled="readonly" @change="emit('change')" />
                coerce
              </label>
            </div>
          </div>
        </template>

        <!-- Enum specific -->
        <template v-else-if="node.kind === 'enum'">
          <div class="st-cw-field">
            <label>枚举项（逗号分隔，空串可用 ""）</label>
            <input
              class="st-cw-input"
              type="text"
              :value="formatEnumValuesForInput(node.enumValues)"
              :disabled="readonly"
              @change="handleEnumValuesInput"
            />
          </div>
          <div class="st-cw-field">
            <label>默认枚举值</label>
            <select
              class="st-cw-select"
              :value="typeof node.defaultValue === 'string' ? node.defaultValue : (node.enumValues?.[0] ?? '')"
              :disabled="readonly"
              @change="node.defaultValue = ($event.target as HTMLSelectElement).value; emit('change')"
            >
              <option v-for="(opt, idx) in node.enumValues ?? []" :key="`${idx}_${opt}`" :value="opt">
                {{ opt === '' ? '""（空字符串）' : opt }}
              </option>
            </select>
          </div>
        </template>

        <!-- Object specific -->
        <template v-else-if="node.kind === 'object'">
          <div class="st-cw-field">
            <label>对象模式</label>
            <label style="display: flex; align-items: center; gap: 5px; font-size: 12px;">
              <input v-model="node.loose" type="checkbox" class="st-cw-checkbox" :disabled="readonly" @change="emit('change')" />
              z.looseObject（允许未知扩展键）
            </label>
          </div>
        </template>

        <!-- Record specific -->
        <template v-else-if="node.kind === 'record'">
          <div class="st-cw-field">
            <label>键类型表达式</label>
            <input
              v-model="node.recordKeyExpr"
              class="st-cw-input st-cw-code-textarea"
              type="text"
              placeholder="z.string()"
              :disabled="readonly"
              @input="emit('change')"
            />
          </div>
          <div class="st-cw-field">
            <label>Record 变体</label>
            <label style="display: flex; align-items: center; gap: 5px; font-size: 12px;">
              <input v-model="node.recordPartial" type="checkbox" class="st-cw-checkbox" :disabled="readonly" @change="emit('change')" />
              z.partialRecord
            </label>
          </div>
        </template>

        <!-- Common: Default mode, optional & describe -->
        <div class="st-cw-field">
          <label>默认值模式</label>
          <div class="st-cw-toolbar-row">
            <select
              class="st-cw-select"
              style="flex: 1 1 auto; padding: 4px 6px; font-size: 12px;"
              :value="node.defaultMode ?? 'default'"
              :disabled="readonly"
              @change="handleDefaultModeChange"
            >
              <option value="default">.default()</option>
              <option value="prefault">.prefault()</option>
              <option value="none">无默认值</option>
            </select>
            <label style="display: flex; align-items: center; gap: 4px; font-size: 12px;">
              <input v-model="node.optional" type="checkbox" class="st-cw-checkbox" :disabled="readonly" @change="emit('change')" />
              optional
            </label>
          </div>
        </div>

        <div class="st-cw-field">
          <label>说明 (.describe)</label>
          <input
            v-model="node.description"
            class="st-cw-input"
            type="text"
            placeholder="字段用途或规则说明"
            :disabled="readonly"
            @input="emit('change')"
          />
        </div>
      </div>

      <!-- Nested children: object -->
      <div v-if="node.kind === 'object' && expanded" class="st-cw-zod-children">
        <div v-if="!node.children?.length" class="st-cw-card-desc">
          当前对象暂无子字段，点击上方「+ 子字段」添加。
        </div>
        <ZodTreeNodeItem
          v-for="(child, idx) in node.children ?? []"
          :key="child.id"
          :node="child"
          :depth="(depth ?? 0) + 1"
          :index="idx"
          :sibling-count="node.children?.length ?? 0"
          :readonly="readonly"
          @change="emit('change')"
          @remove="removeChildAt(idx)"
          @move="(dir) => moveChildAt(idx, dir)"
        />
      </div>

      <!-- Nested value schema: record -->
      <div v-else-if="node.kind === 'record' && expanded" class="st-cw-zod-children">
        <template v-if="node.valueNode">
          <ZodTreeNodeItem
            :node="node.valueNode"
            :depth="(depth ?? 0) + 1"
            :is-value-spec="true"
            :readonly="readonly"
            @change="emit('change')"
          />
        </template>
        <button
          v-else-if="!readonly"
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          @click="ensureRecordValueNode(); emit('change')"
        >
          初始化 Record 值结构
        </button>
      </div>

      <!-- Nested item schema: array -->
      <div v-else-if="node.kind === 'array' && expanded" class="st-cw-zod-children">
        <template v-if="node.itemNode">
          <ZodTreeNodeItem
            :node="node.itemNode"
            :depth="(depth ?? 0) + 1"
            :is-value-spec="true"
            :readonly="readonly"
            @change="emit('change')"
          />
        </template>
        <button
          v-else-if="!readonly"
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          @click="ensureArrayItemNode(); emit('change')"
        >
          初始化 Array 元素结构
        </button>
      </div>
    </template>
  </div>
</template>
