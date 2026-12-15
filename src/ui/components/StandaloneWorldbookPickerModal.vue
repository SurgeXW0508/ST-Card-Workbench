<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { WorkbenchStore } from '@/state/workbenchStore';
import WideModal from './shared/WideModal.vue';

const props = defineProps<{
  store: WorkbenchStore;
  open: boolean;
  hint?: string;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'bound', worldbookName: string): void;
}>();

const searchQuery = ref('');
const newBookName = ref('');
const loadingList = ref(false);
const busyCreate = ref(false);
const errorText = ref<string | null>(null);

const filteredBooks = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return props.store.hostWorldbookNames.value.filter((name) =>
    q ? name.toLowerCase().includes(q) : true,
  );
});

async function refreshList(): Promise<void> {
  loadingList.value = true;
  errorText.value = null;
  try {
    if (props.store.unconfirmedStandaloneCreate.value) {
      const verified = await props.store.verifyUnconfirmedStandaloneCreate();
      if (verified.status === 'error') {
        errorText.value = verified.error;
      }
    } else {
      await props.store.refreshHostWorldbookNames();
    }
  } catch (err) {
    errorText.value = err instanceof Error ? err.message : String(err);
  } finally {
    loadingList.value = false;
  }
}

onMounted(() => {
  void refreshList();
});

async function handleSelectExisting(name: string): Promise<void> {
  errorText.value = null;
  await props.store.bindActiveThreadToStandaloneWorldbook(name);
  emit('bound', name);
  emit('close');
}

async function handleCreateNew(): Promise<void> {
  const trimmed = newBookName.value.trim();
  if (!trimmed) {
    errorText.value = '请输入新独立世界书的名称。';
    return;
  }
  busyCreate.value = true;
  errorText.value = null;
  try {
    const res = await props.store.createAndBindStandaloneWorldbook({
      name: trimmed,
      initialData: { entries: {} },
      autoSanitize: false,
    });
    if (res.status === 'ok') {
      newBookName.value = '';
      emit('bound', res.freshWorldbook.worldbookName);
      emit('close');
    } else {
      errorText.value = res.error;
    }
  } finally {
    busyCreate.value = false;
  }
}

async function handleUnbind(): Promise<void> {
  await props.store.unbindActiveThreadStandaloneWorldbook();
  emit('close');
}
</script>

<template>
  <WideModal
    :open="open"
    title="选择或新建独立世界书"
    size="md"
    @close="emit('close')"
  >
    <div class="st-cw-form-stack">
      <div v-if="hint" class="st-cw-banner st-cw-banner--info">
        <span>{{ hint }}</span>
      </div>

      <div class="st-cw-banner st-cw-banner--warn">
        <span>
          ⚠️ 独立世界书直接读写酒馆服务端世界书文件（不触碰任何角色卡）。该世界书可能同时被某张角色卡或全局挂载引用；若你刚在酒馆原生世界书面板手动改过该书，请先确认酒馆已保存后再刷新写入。
        </span>
      </div>

      <div
        v-if="store.unconfirmedStandaloneCreate.value"
        class="st-cw-banner st-cw-banner--danger st-cw-banner--col"
      >
        <span>{{ store.unconfirmedStandaloneCreate.value.detail }}</span>
        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="loadingList"
            @click="refreshList"
          >
            🔄 刷新世界书列表核实
          </button>
          <button
            v-if="store.hostWorldbookNames.value.includes(store.unconfirmedStandaloneCreate.value.worldbookName)"
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="handleSelectExisting(store.unconfirmedStandaloneCreate.value.worldbookName)"
          >
            直接绑定「{{ store.unconfirmedStandaloneCreate.value.worldbookName }}」
          </button>
        </div>
      </div>

      <div v-if="errorText" class="st-cw-banner st-cw-banner--danger">
        <span>{{ errorText }}</span>
      </div>

      <!-- Create new standalone worldbook -->
      <div class="st-cw-card">
        <div class="st-cw-label">新建独立世界书并绑定到当前会话</div>
        <div class="st-cw-toolbar-row st-cw-mt-xs">
          <input
            v-model="newBookName"
            type="text"
            class="st-cw-input st-cw-flex-1"
            placeholder="输入新世界书名称（不含非法文件名字符）…"
            :disabled="busyCreate || Boolean(store.unconfirmedStandaloneCreate.value)"
            @keydown.enter="handleCreateNew"
          />
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            :disabled="busyCreate || store.isWritingAsset.value || Boolean(store.unconfirmedStandaloneCreate.value)"
            @click="handleCreateNew"
          >
            {{ busyCreate ? '创建中…' : '+ 新建并绑定' }}
          </button>
        </div>
      </div>

      <!-- Existing host worldbooks -->
      <div class="st-cw-card">
        <div class="st-cw-toolbar-row st-cw-justify-between">
          <strong class="st-cw-text-xs">已有酒馆世界书 ({{ filteredBooks.length }})</strong>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="loadingList"
            @click="refreshList"
          >
            {{ loadingList ? '刷新中…' : '🔄 刷新列表' }}
          </button>
        </div>

        <input
          v-model="searchQuery"
          type="text"
          class="st-cw-input st-cw-mt-xs"
          placeholder="筛选世界书名称…"
          aria-label="筛选世界书名称"
        />

        <div class="st-cw-picker-list st-cw-mt-xs">
          <div v-if="filteredBooks.length === 0" class="st-cw-text-xs st-cw-text-muted">
            {{ loadingList ? '正在加载世界书列表…' : '没有匹配的酒馆世界书。' }}
          </div>
          <button
            v-for="wbName in filteredBooks"
            :key="wbName"
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-picker-row"
            :class="{
              'st-cw-btn--primary': store.activeThread.value.boundWorldbookName === wbName,
            }"
            :disabled="store.isWritingAsset.value"
            @click="handleSelectExisting(wbName)"
          >
            <span>📚 {{ wbName }}</span>
            <span
              v-if="store.activeThread.value.boundWorldbookName === wbName"
              class="st-cw-badge"
            >
              当前绑定
            </span>
          </button>
        </div>
      </div>
    </div>

    <template #footer>
      <button
        v-if="store.activeThread.value.boundWorldbookName"
        type="button"
        class="st-cw-btn st-cw-btn--ghost"
        :disabled="store.isWritingAsset.value"
        @click="handleUnbind"
      >
        解除绑定
      </button>
      <button type="button" class="st-cw-btn" @click="emit('close')">取消</button>
    </template>
  </WideModal>
</template>
