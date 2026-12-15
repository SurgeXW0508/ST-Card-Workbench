<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { CharacterListItem } from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';
import TwoStepConfirm from './shared/TwoStepConfirm.vue';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'bound'): void;
  (e: 'created'): void;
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

const isCurrentThreadBlankUnbound = computed(
  () => !currentBoundAvatar.value && props.store.activeThread.value.messages.length === 0,
);

const threadCountByAvatar = computed(() => {
  const map = new Map<string, number>();
  for (const t of props.store.threadsIndex.threads) {
    if (!t.boundCardAvatar) continue;
    map.set(t.boundCardAvatar, (map.get(t.boundCardAvatar) ?? 0) + 1);
  }
  return map;
});

function getCardThreadCount(avatar: string): number {
  return threadCountByAvatar.value.get(avatar) ?? 0;
}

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
      worldbookName: customWorldbookName.value.trim() || undefined,
    });
    if (!res.ok) {
      errorMsg.value = res.error;
      return;
    }
    // Phase 6 §2: Creating a new card from current conversation stays on the Chat page.
    emit('created');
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
    <div class="st-cw-modal" role="dialog" aria-modal="true" aria-label="选择角色卡">
      <header class="st-cw-modal-head">
        <strong>选择角色卡</strong>
        <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost" @click="emit('close')">
          ✕
        </button>
      </header>

      <div class="st-cw-tabs st-cw-modal-tabs">
        <button
          type="button"
          class="st-cw-tab"
          :class="{ 'st-cw-tab--active': activeMode === 'existing' }"
          @click="activeMode = 'existing'"
        >
          📚 已有角色卡 ({{ characters.length }})
        </button>
        <button
          type="button"
          class="st-cw-tab"
          :class="{ 'st-cw-tab--active': activeMode === 'create' }"
          @click="activeMode = 'create'"
        >
          ✨ 新建角色卡
        </button>
      </div>

      <div class="st-cw-modal-body">
        <div v-if="errorMsg" class="st-cw-banner st-cw-banner--danger">
          <span>{{ errorMsg }}</span>
        </div>

        <div v-if="activeMode === 'existing'" class="st-cw-banner st-cw-banner--info">
          <span>
            💡 工作台里的写卡对话完全独立保存（同一角色卡支持多个写卡对话），绝不会修改或干扰酒馆正常的 RP 聊天存档。
          </span>
        </div>

        <!-- Quick-bind currently active host character -->
        <div
          v-if="activeMode === 'existing' && store.activeHostCharacter.value"
          class="st-cw-picker-host-bar"
        >
          <div>
            <strong>酒馆当前打开的角色：</strong>{{ store.activeHostCharacter.value.name }}
            <span class="st-cw-mono-hint">({{ store.activeHostCharacter.value.avatar }})</span>
            <span class="st-cw-badge st-cw-ml-xs">
              {{
                getCardThreadCount(store.activeHostCharacter.value.avatar) > 0
                  ? `已有 ${getCardThreadCount(store.activeHostCharacter.value.avatar)} 个写卡对话`
                  : '尚未建写卡对话'
              }}
            </span>
          </div>
          <div class="st-cw-toolbar-row">
            <template v-if="store.activeHostCharacter.value.avatar === currentBoundAvatar">
              <button type="button" class="st-cw-btn st-cw-btn--sm" disabled>
                当前对话已绑定
              </button>
            </template>
            <template v-else-if="isCurrentThreadBlankUnbound">
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                :disabled="isSubmitting"
                title="将当前空白写卡对话绑定到这张角色卡"
                @click="handleBindCurrentThread(store.activeHostCharacter.value!)"
              >
                绑定此卡开始写卡
              </button>
              <button
                v-if="getCardThreadCount(store.activeHostCharacter.value.avatar) > 0"
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                :disabled="isSubmitting"
                title="切换到工作台内该卡最近一次写卡对话"
                @click="handleSwitchCardThread(store.activeHostCharacter.value!)"
              >
                打开已有写卡对话 ({{ getCardThreadCount(store.activeHostCharacter.value.avatar) }})
              </button>
            </template>
            <template v-else>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                :disabled="isSubmitting"
                title="保留当前写卡聊天记录，仅将目标角色卡改绑为这张卡"
                @click="handleBindCurrentThread(store.activeHostCharacter.value!)"
              >
                在当前对话改绑
              </button>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                :disabled="isSubmitting"
                title="切到或新建该卡在工作台里的专属写卡对话，不混入当前聊天记录"
                @click="handleSwitchCardThread(store.activeHostCharacter.value!)"
              >
                {{
                  getCardThreadCount(store.activeHostCharacter.value.avatar) > 0
                    ? '切到该卡写卡对话'
                    : '新建该卡专属对话'
                }}
              </button>
            </template>
          </div>
        </div>

        <template v-if="activeMode === 'existing'">
          <input
            v-model="searchQuery"
            class="st-cw-input"
            type="search"
            placeholder="按角色名称、文件名、标签或作者检索…"
          />

          <div v-if="filteredCharacters.length === 0" class="st-cw-empty-state st-cw-empty-state--compact">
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
                <div class="st-cw-card-title-row">
                  <span class="st-cw-card-title">{{ ch.name }}</span>
                  <span
                    class="st-cw-badge"
                    :class="getCardThreadCount(ch.avatar) > 0 ? 'st-cw-badge--accent' : ''"
                  >
                    {{
                      getCardThreadCount(ch.avatar) > 0
                        ? `已有 ${getCardThreadCount(ch.avatar)} 个写卡对话`
                        : '尚未写卡'
                    }}
                  </span>
                </div>
                <div class="st-cw-card-desc">
                  <span class="st-cw-mono-hint">{{ ch.avatar }}</span>
                  <span v-if="ch.creator"> · 作者：{{ ch.creator }}</span>
                </div>
                <div v-if="ch.tags.length > 0" class="st-cw-card-badges st-cw-mt-xs">
                  <span v-for="tag in ch.tags.slice(0, 5)" :key="tag" class="st-cw-badge">{{ tag }}</span>
                </div>
              </div>

              <!-- Clarified actions based on current thread state -->
              <div class="st-cw-toolbar-row st-cw-shrink-0">
                <template v-if="ch.avatar === currentBoundAvatar">
                  <button type="button" class="st-cw-btn st-cw-btn--sm" disabled>
                    当前对话已绑定
                  </button>
                </template>
                <template v-else-if="isCurrentThreadBlankUnbound">
                  <button
                    type="button"
                    class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                    :disabled="isSubmitting"
                    title="将当前空白写卡对话绑定到这张角色卡"
                    @click="handleBindCurrentThread(ch)"
                  >
                    绑定此卡开始写卡
                  </button>
                  <button
                    v-if="getCardThreadCount(ch.avatar) > 0"
                    type="button"
                    class="st-cw-btn st-cw-btn--sm"
                    :disabled="isSubmitting"
                    title="切换到工作台内该卡最近一次写卡对话"
                    @click="handleSwitchCardThread(ch)"
                  >
                    打开已有对话 ({{ getCardThreadCount(ch.avatar) }})
                  </button>
                </template>
                <template v-else>
                  <button
                    type="button"
                    class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                    :disabled="isSubmitting"
                    title="保留当前写卡聊天记录，仅将目标角色卡改绑为这张卡"
                    @click="handleBindCurrentThread(ch)"
                  >
                    在当前对话改绑
                  </button>
                  <button
                    type="button"
                    class="st-cw-btn st-cw-btn--sm"
                    :disabled="isSubmitting"
                    title="切到或新建该卡在工作台里的专属写卡对话，不混入当前聊天记录"
                    @click="handleSwitchCardThread(ch)"
                  >
                    {{ getCardThreadCount(ch.avatar) > 0 ? '切到该卡写卡对话' : '新建该卡专属对话' }}
                  </button>
                </template>
              </div>
            </div>
          </div>
        </template>

        <template v-else>
          <p class="st-cw-card-desc">
            使用酒馆原生默认头像创建新角色卡，并自动绑定至当前对话（创建后留在对话页，可直接开始讨论或写卡）。
          </p>

          <div class="st-cw-form-grid">
            <div class="st-cw-field st-cw-field--full">
              <label for="st_cw_new_card_name">角色名称 *</label>
              <input id="st_cw_new_card_name" v-model="newName" class="st-cw-input" type="text" placeholder="例如：Alice" />
            </div>

            <div class="st-cw-field">
              <label for="st_cw_new_card_creator">创作者</label>
              <input id="st_cw_new_card_creator" v-model="newCreator" class="st-cw-input" type="text" placeholder="选填" />
            </div>

            <div class="st-cw-field">
              <label for="st_cw_new_card_ver">版本号</label>
              <input id="st_cw_new_card_ver" v-model="newVersion" class="st-cw-input" type="text" placeholder="1.0" />
            </div>

            <div class="st-cw-field st-cw-field--full">
              <label class="st-cw-inline-check">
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
              <label for="st_cw_new_card_desc">初始角色描述（选填）</label>
              <textarea id="st_cw_new_card_desc" v-model="newDescription" class="st-cw-textarea" rows="3" placeholder="可先留空，绑定后与 AI 协作补全" />
            </div>

            <div class="st-cw-field st-cw-field--full">
              <label for="st_cw_new_card_greet">初始主开场白（选填）</label>
              <textarea id="st_cw_new_card_greet" v-model="newFirstMes" class="st-cw-textarea" rows="3" placeholder="可先留空" />
            </div>
          </div>

          <div class="st-cw-toolbar-row st-cw-justify-end">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--primary"
              :disabled="isSubmitting || !newName.trim()"
              @click="handleCreateNewCard"
            >
              {{ isSubmitting ? '正在创建…' : '创建并留在当前对话' }}
            </button>
          </div>
        </template>
      </div>

      <footer v-if="currentBoundAvatar" class="st-cw-modal-foot">
        <span class="st-cw-card-desc">当前对话已绑定：{{ currentBoundAvatar }}</span>
        <TwoStepConfirm
          label="解除当前对话绑定"
          confirm-label="确认解绑"
          variant="danger"
          :disabled="isSubmitting"
          @confirm="handleUnbind"
        />
      </footer>
    </div>
  </div>
</template>
