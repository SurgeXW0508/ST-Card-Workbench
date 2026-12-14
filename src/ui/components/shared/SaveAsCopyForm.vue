<script setup lang="ts">
import { ref, watch } from 'vue';
import type { WorkbenchStore } from '@/state/workbenchStore';

const props = withDefaults(
  defineProps<{
    store: WorkbenchStore;
    defaultName?: string;
    snapshotId?: string | null;
    defaultSwitchThread?: boolean;
    submitLabel?: string;
    showCancel?: boolean;
    heading?: string;
    description?: string;
    guardUnsaved?: (action: () => void | Promise<void>) => void;
  }>(),
  {
    defaultName: '',
    snapshotId: null,
    defaultSwitchThread: true,
    submitLabel: '确认另存副本',
    showCancel: false,
    heading: '',
    description: '',
    guardUnsaved: undefined,
  },
);

const emit = defineEmits<{
  (
    e: 'saved',
    payload: {
      newAvatar: string;
      newWorldbookName?: string;
      usedFallbackCreate?: boolean;
    },
  ): void;
  (e: 'cancel'): void;
}>();

const copyName = ref('');
const customWorldbookBase = ref('');
const switchAfterSave = ref(props.defaultSwitchThread);
const statusText = ref<string | null>(null);
const statusLevel = ref<'success' | 'danger'>('success');

watch(
  () => props.defaultName,
  (next) => {
    if (!copyName.value.trim() && next) {
      copyName.value = `${next}_副本`;
    }
  },
  { immediate: true },
);

watch(
  () => props.defaultSwitchThread,
  (next) => {
    switchAfterSave.value = next;
  },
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
    snapshotId: props.snapshotId ?? undefined,
    worldbookBaseName: customWorldbookBase.value.trim() || undefined,
    switchThreadToCopy: switchAfterSave.value,
  });
  if (outcome.ok) {
    statusLevel.value = 'success';
    statusText.value = `已另存新角色卡副本「${trimmed}」${
      outcome.newWorldbookName ? `（独立主世界书：${outcome.newWorldbookName}）` : ''
    }${outcome.usedFallbackCreate ? '（原卡已不存在，已使用默认头像重建）' : ''}。`;
    emit('saved', {
      newAvatar: outcome.newAvatar,
      newWorldbookName: outcome.newWorldbookName,
      usedFallbackCreate: outcome.usedFallbackCreate,
    });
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
  <div class="st-cw-card st-cw-card--active st-cw-copy-form">
    <strong v-if="heading">{{ heading }}</strong>
    <p v-if="description" class="st-cw-card-desc">{{ description }}</p>

    <div class="st-cw-form-grid">
      <div class="st-cw-field">
        <label>新角色名称 *</label>
        <input
          v-model="copyName"
          type="text"
          class="st-cw-input"
          placeholder="例如：Alice_副本"
        />
      </div>
      <div class="st-cw-field">
        <label>独立主世界书名称（选填）</label>
        <input
          v-model="customWorldbookBase"
          type="text"
          class="st-cw-input"
          :placeholder="`${copyName.trim() || '新角色'}_WB`"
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
        v-if="showCancel"
        type="button"
        class="st-cw-btn st-cw-btn--sm"
        @click="emit('cancel')"
      >
        取消
      </button>
      <button
        type="button"
        class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
        :disabled="store.isWritingAsset.value || store.isGenerating.value || !copyName.trim()"
        @click="handleSubmit"
      >
        {{ store.isWritingAsset.value ? '正在创建副本…' : submitLabel }}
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
