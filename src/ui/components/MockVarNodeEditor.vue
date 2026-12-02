<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  deriveDefaultDataFromZodTree,
  type ZodFieldNode,
} from '@/domain/mvuZodParser';

defineOptions({
  name: 'MockVarNodeEditor',
});

const props = defineProps<{
  node: ZodFieldNode;
  modelValue: unknown;
  pathLabel?: string;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: unknown): void;
}>();

const newRecordKey = ref('');

const objectValue = computed<Record<string, unknown>>(() =>
  props.modelValue && typeof props.modelValue === 'object' && !Array.isArray(props.modelValue)
    ? (props.modelValue as Record<string, unknown>)
    : {},
);

const arrayValue = computed<unknown[]>(() =>
  Array.isArray(props.modelValue) ? props.modelValue : [],
);

const numberValue = computed<number>(() => {
  const n = Number(props.modelValue);
  return Number.isFinite(n) ? n : (typeof props.node.defaultValue === 'number' ? props.node.defaultValue : 0);
});

const hasSliderRange = computed(
  () =>
    props.node.kind === 'number' &&
    typeof props.node.min === 'number' &&
    typeof props.node.max === 'number' &&
    props.node.max > props.node.min,
);

function updateObjectChild(key: string, val: unknown): void {
  emit('update:modelValue', {
    ...objectValue.value,
    [key]: val,
  });
}

function addRecordEntry(): void {
  const key = newRecordKey.value.trim();
  if (!key) return;
  const fallback = props.node.valueNode ? deriveDefaultDataFromZodTree(props.node.valueNode) : '';
  emit('update:modelValue', {
    ...objectValue.value,
    [key]: fallback,
  });
  newRecordKey.value = '';
}

function removeRecordEntry(key: string): void {
  const next = { ...objectValue.value };
  delete next[key];
  emit('update:modelValue', next);
}

function updateArrayItem(idx: number, val: unknown): void {
  const next = [...arrayValue.value];
  next[idx] = val;
  emit('update:modelValue', next);
}

function addArrayItem(): void {
  const fallback = props.node.itemNode ? deriveDefaultDataFromZodTree(props.node.itemNode) : '';
  emit('update:modelValue', [...arrayValue.value, fallback]);
}

function removeArrayItem(idx: number): void {
  const next = [...arrayValue.value];
  next.splice(idx, 1);
  emit('update:modelValue', next);
}

function handleRawJsonInput(raw: string): void {
  try {
    emit('update:modelValue', JSON.parse(raw));
  } catch {
    emit('update:modelValue', raw);
  }
}

const rawJsonText = computed(() => {
  if (typeof props.modelValue === 'string') return props.modelValue;
  try {
    return JSON.stringify(props.modelValue ?? null);
  } catch {
    return String(props.modelValue ?? '');
  }
});
</script>

<template>
  <div class="st-cw-mock-field">
    <div class="st-cw-mock-field-head">
      <span>
        <strong>{{ pathLabel || node.key }}</strong>
        <span v-if="node.description" class="st-cw-card-desc" style="margin-left: 6px;">
          {{ node.description }}
        </span>
      </span>
      <span class="st-cw-mono-hint">{{ node.kind }}</span>
    </div>

    <!-- Number -->
    <template v-if="node.kind === 'number'">
      <div class="st-cw-toolbar-row">
        <input
          v-if="hasSliderRange"
          type="range"
          class="st-cw-range"
          style="flex: 1 1 auto;"
          :min="node.min"
          :max="node.max"
          :step="node.isInt ? 1 : 'any'"
          :value="numberValue"
          @input="emit('update:modelValue', Number(($event.target as HTMLInputElement).value))"
        />
        <input
          type="number"
          class="st-cw-input st-cw-viewport-px"
          :min="node.min"
          :max="node.max"
          :step="node.isInt ? 1 : 'any'"
          :value="numberValue"
          @input="emit('update:modelValue', Number(($event.target as HTMLInputElement).value))"
        />
      </div>
    </template>

    <!-- Boolean -->
    <template v-else-if="node.kind === 'boolean'">
      <label style="display: flex; align-items: center; gap: 6px; font-size: 12.5px;">
        <input
          type="checkbox"
          class="st-cw-checkbox"
          :checked="Boolean(modelValue)"
          @change="emit('update:modelValue', ($event.target as HTMLInputElement).checked)"
        />
        <span>{{ Boolean(modelValue) ? 'true（已开启）' : 'false（已关闭）' }}</span>
      </label>
    </template>

    <!-- Enum -->
    <template v-else-if="node.kind === 'enum'">
      <select
        class="st-cw-select"
        :value="String(modelValue ?? node.enumValues?.[0] ?? '')"
        @change="emit('update:modelValue', ($event.target as HTMLSelectElement).value)"
      >
        <option v-for="opt in node.enumValues ?? []" :key="opt" :value="opt">
          {{ opt }}
        </option>
      </select>
    </template>

    <!-- String -->
    <template v-else-if="node.kind === 'string'">
      <input
        type="text"
        class="st-cw-input"
        :value="String(modelValue ?? '')"
        @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
      />
    </template>

    <!-- Nested Object -->
    <div v-else-if="node.kind === 'object'" class="st-cw-mock-nested">
      <MockVarNodeEditor
        v-for="child in node.children ?? []"
        :key="child.id"
        :node="child"
        :model-value="objectValue[child.key]"
        @update:model-value="(val) => updateObjectChild(child.key, val)"
      />
    </div>

    <!-- Dynamic Record -->
    <div v-else-if="node.kind === 'record'" class="st-cw-mock-nested">
      <div
        v-for="(val, key) in objectValue"
        :key="String(key)"
        class="st-cw-zod-node"
        style="padding: 6px;"
      >
        <div class="st-cw-toolbar-row" style="justify-content: space-between;">
          <span class="st-cw-badge st-cw-badge--accent">{{ key }}</span>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
            @click="removeRecordEntry(String(key))"
          >
            删除键
          </button>
        </div>
        <MockVarNodeEditor
          v-if="node.valueNode"
          :node="node.valueNode"
          :path-label="String(key)"
          :model-value="val"
          @update:model-value="(nextVal) => updateObjectChild(String(key), nextVal)"
        />
      </div>
      <div class="st-cw-toolbar-row">
        <input
          v-model="newRecordKey"
          type="text"
          class="st-cw-input"
          style="flex: 1 1 auto;"
          placeholder="新增动态键名（如：角色B）"
          @keyup.enter="addRecordEntry"
        />
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :disabled="!newRecordKey.trim()"
          @click="addRecordEntry"
        >
          + 添加键
        </button>
      </div>
    </div>

    <!-- Array -->
    <div v-else-if="node.kind === 'array'" class="st-cw-mock-nested">
      <div
        v-for="(item, idx) in arrayValue"
        :key="idx"
        class="st-cw-toolbar-row"
        style="align-items: flex-start;"
      >
        <div style="flex: 1 1 auto;">
          <MockVarNodeEditor
            v-if="node.itemNode"
            :node="node.itemNode"
            :path-label="`#${idx}`"
            :model-value="item"
            @update:model-value="(nextVal) => updateArrayItem(idx, nextVal)"
          />
        </div>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
          @click="removeArrayItem(idx)"
        >
          删
        </button>
      </div>
      <button type="button" class="st-cw-btn st-cw-btn--sm" @click="addArrayItem">
        + 添加元素
      </button>
    </div>

    <!-- Raw Expression Fallback -->
    <template v-else>
      <input
        type="text"
        class="st-cw-input st-cw-code-textarea"
        :value="rawJsonText"
        @change="handleRawJsonInput(($event.target as HTMLInputElement).value)"
      />
    </template>
  </div>
</template>
