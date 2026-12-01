<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { CharacterListItem } from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'bound'): void;
}>();

const activeMode = ref<'existing' | 'create'>('existing');
const searchQuery = ref('');
const characters = ref<CharacterListItem[]>([]);
const isSubmitting = ref(false);
const errorMsg = ref<string | null>(null);

// New card form state
const newName = ref('');
const newCreator = ref('');
const newVersion = ref('1.0');
const newDescription = ref('');
const newFirstMes = ref('');
const createWorldbook = ref(true);
const customWorldbookName = ref('');

onMounted(() => {
  characters.value = props.store.listHostCharactersLight();
});

const currentBoundAvatar = computed(() => props.store.activeThread.value.boundCard?.avatar ?? null);

const filteredCharacters = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return characters.value.slice(0, 120);
  return characters.value
    .filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.avatar.toLowerCase().includes(q) ||
        c.creator.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q)),
    )
    .slice(0, 120);
});

async function handleBindCurrentThread(item: { avatar: string; name: string }): Promise<void> {
  if (isSubmitting.value) return;
  isSubmitting.value = true;
  errorMsg.value = null;
  try {
    await props.store.bindActiveThreadToExistingCard(item.avatar, item.name);
    emit('bound');
    emit('close');
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : String(err);
  } finally {
    isSubmitting.value = false;
  }
}

async function handleSwitchCardThread(item: { avatar: string; name: string }): Promise<void> {
  if (isSubmitting.value) return;
  isSubmitting.value = true;
  errorMsg.value = null;
  try {
    await props.store.switchToTargetCard(item.avatar, item.name);
    emit('bound');
    emit('close');
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : String(err);
  } finally {
    isSubmitting.value = false;
  }
}

async function handleCreateNewCard(): Promise<void> {
  if (isSubmitting.value) return;
  const trimmedName = newName.value.trim();
  if (!trimmedName) {
    errorMsg.value = '请填写新角色名称';
    return;
  }

  isSubmitting.value = true;
  errorMsg.value = null;
  try {
    const res = await props.store.createNewCardAndBindCurrentThread({
      name: trimmedName,
      creator: newCreator.value,
      character_version: newVersion.value,
      description: newDescription.value,
      first_mes: newFirstMes.value,
      createWorldbook: createWorldbook.value,
      worldbookName: customWorldbookName.value.trim() || `${trimmedName}_WB`,
    });
    if (!res.ok) {
      errorMsg.value = res.error;
      return;
    }
    emit('bound');
    emit('close');
  } finally {
    isSubmitting.value = false;
  }
}

async function handleUnbind(): Promise<void> {
  if (isSubmitting.value) return;
  isSubmitting.value = true;
  try {
    await props.store.unbindActiveThreadCard();
    emit('close');
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <div class="st-cw-modal-backdrop" @click.self="emit('close')">
    <div class="st-cw-modal" role="dialog" aria-modal="true" aria-label="绑定或切换角色卡">
      <header class="st-cw-modal-head">
        <strong>绑定 / 切换目标角色卡</strong>
        <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost" @click="emit('close')">
          ✕
        </button>
      </header>

      <div class="st-cw-tabs" style="padding: 6px 12px;">
        <button
          type="button"
          class="st-cw-tab"
          :class="{ 'st-cw-tab--active': activeMode === 'existing' }"
          @click="activeMode = 'existing'"
        >
          📚 选择已有角色卡 ({{ characters.length }})
        </button>
        <button
          type="button"
          class="st-cw-tab"
          :class="{ 'st-cw-tab--active': activeMode === 'create' }"
          @click="activeMode = 'create'"
        >
          ✨ 从当前会话新建角色卡
        </button>
      </div>

      <div class="st-cw-modal-body">
        <div v-if="errorMsg" class="st-cw-banner st-cw-banner--danger">
          <span>{{ errorMsg }}</span>
        </div>

        <!-- Quick-bind currently active host character (hidden in group chats or home view) -->
        <div
          v-if="activeMode === 'existing' && store.activeHostCharacter.value"
          class="st-cw-banner st-cw-banner--info"
        >
          <div>
            <strong>酒馆当前打开的角色：</strong>{{ store.activeHostCharacter.value.name }}
            <span class="st-cw-mono-hint">({{ store.activeHostCharacter.value.avatar }})</span>
          </div>
          <div class="st-cw-toolbar-row">
            <button
              v-if="!currentBoundAvatar"
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
              :disabled="isSubmitting"
              @click="handleBindCurrentThread(store.activeHostCharacter.value!)"
            >
              绑定到此会话
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :disabled="isSubmitting"
              @click="handleSwitchCardThread(store.activeHostCharacter.value!)"
            >
              切入该卡会话
            </button>
          </div>
        </div>

        <template v-if="activeMode === 'existing'">
          <input
            v-model="searchQuery"
            class="st-cw-input"
            type="search"
            placeholder="按角色名称、avatar 文件名、标签或作者检索（零全量拉取）…"
          />

          <div v-if="filteredCharacters.length === 0" class="st-cw-empty-state" style="padding: 18px;">
            <p>未找到匹配的角色卡。</p>
          </div>

          <div v-else class="st-cw-picker-list">
            <div
              v-for="ch in filteredCharacters"
              :key="ch.avatar"
              class="st-cw-picker-item"
              :class="{ 'st-cw-picker-item--active': ch.avatar === currentBoundAvatar }"
            >
              <div class="st-cw-picker-info">
                <div class="st-cw-card-title">{{ ch.name }}</div>
                <div class="st-cw-card-desc">
                  <span class="st-cw-mono-hint">{{ ch.avatar }}</span>
                  <span v-if="ch.creator"> · 作者: {{ ch.creator }}</span>
                </div>
                <div v-if="ch.tags.length > 0" class="st-cw-card-badges" style="margin-top: 3px;">
                  <span v-for="tag in ch.tags.slice(0, 5)" :key="tag" class="st-cw-badge">{{ tag }}</span>
                </div>
              </div>

              <div class="st-cw-toolbar-row" style="flex-shrink: 0;">
                <button
                  v-if="!currentBoundAvatar || store.activeThread.value.boundCard?.missing"
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                  :disabled="isSubmitting"
                  @click="handleBindCurrentThread(ch)"
                >
                  绑定当前会话
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm"
                  :disabled="isSubmitting"
                  @click="handleSwitchCardThread(ch)"
                >
                  {{ ch.avatar === currentBoundAvatar ? '当前已绑定' : '切入该卡' }}
                </button>
              </div>
            </div>
          </div>
        </template>

        <template v-else>
          <p class="st-cw-card-desc">
            使用酒馆原生默认头像创建新角色卡，并自动将当前会话绑定至该卡。头像后续可在酒馆原生界面随时更换。
          </p>

          <div class="st-cw-form-grid">
            <div class="st-cw-field st-cw-field--full">
              <label>角色名称 *</label>
              <input v-model="newName" class="st-cw-input" type="text" placeholder="例如：Alice" />
            </div>

            <div class="st-cw-field">
              <label>创作者</label>
              <input v-model="newCreator" class="st-cw-input" type="text" placeholder="选填" />
            </div>

            <div class="st-cw-field">
              <label>版本号</label>
              <input v-model="newVersion" class="st-cw-input" type="text" placeholder="1.0" />
            </div>

            <div class="st-cw-field st-cw-field--full">
              <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
                <input v-model="createWorldbook" type="checkbox" class="st-cw-checkbox" />
                <span>同时新建并绑定专属主世界书（推荐，单张 PNG 导出自包含）</span>
              </label>
              <input
                v-if="createWorldbook"
                v-model="customWorldbookName"
                class="st-cw-input"
                type="text"
                :placeholder="newName.trim() ? `${newName.trim()}_WB` : '留空则默认 <角色名>_WB'"
              />
            </div>

            <div class="st-cw-field st-cw-field--full">
              <label>初始角色描述（选填）</label>
              <textarea v-model="newDescription" class="st-cw-textarea" rows="3" placeholder="可先留空，绑定后与 AI 协作补全" />
            </div>

            <div class="st-cw-field st-cw-field--full">
              <label>初始主开场白（选填）</label>
              <textarea v-model="newFirstMes" class="st-cw-textarea" rows="3" placeholder="可先留空" />
            </div>
          </div>

          <div class="st-cw-toolbar-row" style="justify-content: flex-end;">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--primary"
              :disabled="isSubmitting || !newName.trim()"
              @click="handleCreateNewCard"
            >
              {{ isSubmitting ? '正在创建…' : '创建并绑定当前会话' }}
            </button>
          </div>
        </template>
      </div>

      <footer v-if="currentBoundAvatar" class="st-cw-modal-foot">
        <span class="st-cw-card-desc">当前会话已绑定：{{ currentBoundAvatar }}</span>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
          :disabled="isSubmitting"
          @click="handleUnbind"
        >
          解除当前会话绑定
        </button>
      </footer>
    </div>
  </div>
</template>
