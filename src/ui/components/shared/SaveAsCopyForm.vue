<script setup lang="ts">
import { ref, watch } from 'vue';
import type { WorkbenchStore } from '@/state/workbenchStore';

const props = withDefaults(
  defineProps<{
    store: WorkbenchStore;
    defaultName?: string;
    guardUnsaved?: (action: () => void | Promise<void>) => void;
  }>(),
  {
    defaultName: '',
    guardUnsaved: undefined,
  },
);

const emit = defineEmits<{
  (e: 'saved', newAvatar: string): void;
}>();

const copyName = ref('');
const customWorldbookBase = ref('');
const switchAfterSave = ref(false);
const statusText = ref<string | null>(null);
const statusLevel = ref<'success' | 'danger'>('success');

watch(
  () => props.defaultName,
  (next) => {
    if (!copyName.value.trim() && next) {
      copyName.value = `${next} (副本)`;
    }
  },
  { immediate: true },
);

async function runSave(): Promise<void> {
  statusText.value = null;
  const trimmed = copyName.value.trim();
  if (!trimmed) {
    statusLevel.value = 'danger';
    statusText.value = '请输入新角色卡副本名称。';
    return;
  }
  const outcome = await props.store.saveAsNewCardCopy({
    newName: trimmed,
    worldbookBaseName: customWorldbookBase.value.trim() || undefined,
    switchThreadToCopy: switchAfterSave.value,
  });
  if (outcome.ok) {
    statusLevel.value = 'success';
    statusText.value = `已另存新角色卡副本「${trimmed}」${
      outcome.newWorldbookName ? `（含独立世界书 ${outcome.newWorldbookName}）` : ''
    }。`;
    emit('saved', outcome.newAvatar);
  } else {
    statusLevel.value = 'danger';
    statusText.value = outcome.error;
  }
}

function handleSubmit(): void {
  if (switchAfterSave.value && props.guardUnsaved) {
    props.guardUnsaved(runSave);
  } else {
    void runSave();
  }
}
</script>

<template>
  <div class="st-cw-card st-cw-copy-form">
    <div class="st-cw-form-grid">
      <div class="st-cw-field">
        <label for="st_cw_copy_name_shared">副本角色名称</label>
        <input
          id="st_cw_copy_name_shared"
          v-model="copyName"
          type="text"
          class="st-cw-input"
          placeholder="例如：Alice (v2 分支)"
        />
      </div>
      <div class="st-cw-field">
        <label for="st_cw_copy_wb_shared">独立世界书名称（选填）</label>
        <input
          id="st_cw_copy_wb_shared"
          v-model="customWorldbookBase"
          type="text"
          class="st-cw-input"
          placeholder="留空则按副本名称自动派生"
        />
      </div>
    </div>

    <div class="st-cw-toolbar-row st-cw-toolbar-row--wrap">
      <label class="st-cw-inline-check">
        <input v-model="switchAfterSave" type="checkbox" class="st-cw-checkbox" />
        <span>创建后将当前会话切绑至该新副本</span>
      </label>
    </div>

    <div class="st-cw-toolbar-row st-cw-justify-end">
      <button
        type="button"
        class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
        :disabled="store.isWritingAsset.value || !copyName.trim()"
        @click="handleSubmit"
      >
        📄 另存为新角色卡副本
      </button>
    </div>

    <div
      v-if="statusText"
      class="st-cw-banner"
      :class="statusLevel === 'success' ? 'st-cw-banner--success' : 'st-cw-banner--danger'"
    >
      <span>{{ statusText }}</span>
    </div>
  </div>
</template>
