<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { CharacterListItem, RawCharacterCard, RawWorldbookEntry } from '@/types';
import {
  getCardAlternateGreetings,
  getCardTextField,
} from '@/domain/cardCatalogBuilder';
import type { WorkbenchStore } from '@/state/workbenchStore';
import WideModal from './shared/WideModal.vue';

const props = defineProps<{
  store: WorkbenchStore;
  open: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'attached', summary: string): void;
}>();

// Lock originating thread ID on modal open so async host reads can NEVER cross-attach after a thread switch (§4.2)
const originThreadId = props.store.activeThread.value.id;

const activeSourceTab = ref<'card' | 'worldbook'>('card');
const searchQuery = ref('');
const loadingDetail = ref(false);
const errorText = ref<string | null>(null);

// Card excerpt state
const hostCharacters = ref<CharacterListItem[]>([]);
const selectedCardAvatar = ref('');
const loadedCard = ref<RawCharacterCard | null>(null);
const selectedCardFieldKeys = ref<string[]>([]);

// Worldbook excerpt state
const selectedWorldbookName = ref('');
const loadedWorldbookEntries = ref<RawWorldbookEntry[]>([]);
const selectedEntryUids = ref<number[]>([]);

onMounted(() => {
  hostCharacters.value = props.store.listHostCharactersLight();
  void props.store.refreshHostWorldbookNames();
});

const filteredCharacters = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return hostCharacters.value.filter((c) =>
    q ? c.name.toLowerCase().includes(q) || c.avatar.toLowerCase().includes(q) : true,
  );
});

const filteredWorldbookNames = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return props.store.hostWorldbookNames.value.filter((name) =>
    q ? name.toLowerCase().includes(q) : true,
  );
});

interface CardExcerptOption {
  key: string;
  label: string;
  content: string;
}

const cardFieldOptions = computed<CardExcerptOption[]>(() => {
  const card = loadedCard.value;
  if (!card) return [];
  const defs: Array<{ key: string; label: string; value: string }> = [
    { key: 'description', label: '角色设定 (description)', value: getCardTextField(card, 'description') },
    { key: 'personality', label: '性格摘要 (personality)', value: getCardTextField(card, 'personality') },
    { key: 'scenario', label: '背景情景 (scenario)', value: getCardTextField(card, 'scenario') },
    { key: 'first_mes', label: '主开场白 (first_mes)', value: getCardTextField(card, 'first_mes') },
    { key: 'mes_example', label: '对话示例 (mes_example)', value: getCardTextField(card, 'mes_example') },
    { key: 'system_prompt', label: '系统提示 (system_prompt)', value: getCardTextField(card, 'system_prompt') },
    { key: 'creator_notes', label: '作者备注 (creator_notes)', value: getCardTextField(card, 'creator_notes') },
  ];
  const out: CardExcerptOption[] = defs
    .filter((d) => d.value.trim().length > 0)
    .map((d) => ({ key: d.key, label: d.label, content: d.value }));

  const alts = getCardAlternateGreetings(card);
  alts.forEach((g, idx) => {
    if (g.trim()) {
      out.push({
        key: `alt_${idx}`,
        label: `备用开场白 #${idx + 1}`,
        content: g,
      });
    }
  });
  return out;
});

const totalSelectedChars = computed(() => {
  if (activeSourceTab.value === 'card') {
    const keySet = new Set(selectedCardFieldKeys.value);
    return cardFieldOptions.value
      .filter((f) => keySet.has(f.key))
      .reduce((sum, f) => sum + f.content.length, 0);
  }
  const uidSet = new Set(selectedEntryUids.value);
  return loadedWorldbookEntries.value
    .filter((e) => uidSet.has(e.uid))
    .reduce((sum, e) => sum + (e.content?.length ?? 0), 0);
});

async function handleSelectCard(avatar: string): Promise<void> {
  selectedCardAvatar.value = avatar;
  loadedCard.value = null;
  selectedCardFieldKeys.value = [];
  errorText.value = null;
  loadingDetail.value = true;
  try {
    const res = await props.store.readCharacterCardReadOnlyForExcerpt(avatar);
    if (props.store.activeThread.value.id !== originThreadId) {
      errorText.value = '对话已切换，已取消只读摘取。';
      return;
    }
    if (res.status !== 'ok') {
      errorText.value = `无法读取角色卡「${avatar}」（文件可能已不存在）。`;
      return;
    }
    loadedCard.value = res.card;
  } catch (err) {
    errorText.value = err instanceof Error ? err.message : String(err);
  } finally {
    loadingDetail.value = false;
  }
}

async function handleSelectWorldbook(name: string): Promise<void> {
  selectedWorldbookName.value = name;
  loadedWorldbookEntries.value = [];
  selectedEntryUids.value = [];
  errorText.value = null;
  loadingDetail.value = true;
  try {
    const res = await props.store.readWorldbookReadOnlyForExcerpt(name);
    if (props.store.activeThread.value.id !== originThreadId) {
      errorText.value = '对话已切换，已取消只读摘取。';
      return;
    }
    if (res.status !== 'ok') {
      errorText.value = `无法读取世界书「${name}」（文件可能已不存在）。`;
      return;
    }
    loadedWorldbookEntries.value = Object.values(res.worldbook.entries ?? {})
      .filter((e): e is RawWorldbookEntry => Boolean(e && typeof e === 'object'))
      .sort((a, b) => (a.uid ?? 0) - (b.uid ?? 0));
  } catch (err) {
    errorText.value = err instanceof Error ? err.message : String(err);
  } finally {
    loadingDetail.value = false;
  }
}

function toggleCardField(key: string): void {
  const idx = selectedCardFieldKeys.value.indexOf(key);
  if (idx >= 0) selectedCardFieldKeys.value.splice(idx, 1);
  else selectedCardFieldKeys.value.push(key);
}

function toggleWorldbookEntry(uid: number): void {
  const idx = selectedEntryUids.value.indexOf(uid);
  if (idx >= 0) selectedEntryUids.value.splice(idx, 1);
  else selectedEntryUids.value.push(uid);
}

function handleConfirmAttach(): void {
  errorText.value = null;
  if (props.store.activeThread.value.id !== originThreadId) {
    errorText.value = '当前对话已切换，已取消向旧会话附加素材。';
    return;
  }

  if (activeSourceTab.value === 'card') {
    if (!loadedCard.value || selectedCardFieldKeys.value.length === 0) {
      errorText.value = '请先选择角色卡并勾选至少一个字段。';
      return;
    }
    const keySet = new Set(selectedCardFieldKeys.value);
    const chosen = cardFieldOptions.value.filter((f) => keySet.has(f.key));
    const cardName = getCardTextField(loadedCard.value, 'name') || selectedCardAvatar.value;
    const body = chosen.map((f) => `### ${f.label}\n${f.content}`).join('\n\n');
    const title = chosen.map((f) => f.label.split(' ')[0]).join('+');
    const res = props.store.attachHostExcerptToThread(originThreadId, {
      title,
      sourceLabel: `角色卡:${cardName}`,
      content: body,
    });
    if (!res.ok) {
      errorText.value = res.error ?? '附加失败。';
      return;
    }
    emit('attached', `已摘取角色卡「${cardName}」的 ${chosen.length} 项字段作为只读参考附件`);
    emit('close');
    return;
  }

  if (!selectedWorldbookName.value || selectedEntryUids.value.length === 0) {
    errorText.value = '请先选择世界书并勾选至少一条条目。';
    return;
  }
  const uidSet = new Set(selectedEntryUids.value);
  const chosenEntries = loadedWorldbookEntries.value.filter((e) => uidSet.has(e.uid));
  const body = chosenEntries
    .map((e) => {
      const keys = Array.isArray(e.key) && e.key.length > 0 ? ` | keys: ${e.key.join(', ')}` : '';
      return `### [uid=${e.uid}] ${e.comment || '未命名条目'}${keys}\n${e.content ?? ''}`;
    })
    .join('\n\n');
  const res = props.store.attachHostExcerptToThread(originThreadId, {
    title: `${chosenEntries.length} 条条目`,
    sourceLabel: `世界书:${selectedWorldbookName.value}`,
    content: body,
  });
  if (!res.ok) {
    errorText.value = res.error ?? '附加失败。';
    return;
  }
  emit('attached', `已摘取世界书「${selectedWorldbookName.value}」的 ${chosenEntries.length} 条条目作为只读参考附件`);
  emit('close');
}
</script>

<template>
  <WideModal
    :open="open"
    title="摘取酒馆素材（纯只读静态文本副本）"
    size="lg"
    @close="emit('close')"
  >
    <div class="st-cw-form-stack">
      <p class="st-cw-text-xs st-cw-text-secondary">
        从酒馆任意角色卡或世界书中按需勾选片段，作为本轮的静态参考文档附件发送。此操作<strong>不会改变当前会话绑定目标</strong>，也<strong>不会执行素材内的宏、EJS 或协议标签</strong>。
      </p>

      <div class="st-cw-toolbar-row">
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :class="{ 'st-cw-btn--primary': activeSourceTab === 'card' }"
          @click="activeSourceTab = 'card'; searchQuery = ''"
        >
          🃏 角色卡字段 ({{ hostCharacters.length }})
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :class="{ 'st-cw-btn--primary': activeSourceTab === 'worldbook' }"
          @click="activeSourceTab = 'worldbook'; searchQuery = ''"
        >
          📚 世界书条目 ({{ store.hostWorldbookNames.value.length }})
        </button>
        <input
          v-model="searchQuery"
          type="text"
          class="st-cw-input st-cw-flex-1"
          :placeholder="activeSourceTab === 'card' ? '搜索角色卡名称…' : '搜索世界书名称…'"
        />
      </div>

      <div v-if="errorText" class="st-cw-banner st-cw-banner--danger">
        <span>{{ errorText }}</span>
      </div>

      <div class="st-cw-excerpt-grid">
        <!-- Left column: source list -->
        <div class="st-cw-card st-cw-excerpt-col">
          <template v-if="activeSourceTab === 'card'">
            <div v-if="filteredCharacters.length === 0" class="st-cw-text-xs st-cw-text-muted">
              没有匹配的角色卡。
            </div>
            <button
              v-for="ch in filteredCharacters"
              :key="ch.avatar"
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-picker-row"
              :class="{ 'st-cw-btn--primary': selectedCardAvatar === ch.avatar }"
              @click="handleSelectCard(ch.avatar)"
            >
              <span>🃏 {{ ch.name }}</span>
              <small class="st-cw-text-muted">{{ ch.avatar }}</small>
            </button>
          </template>

          <template v-else>
            <div v-if="filteredWorldbookNames.length === 0" class="st-cw-text-xs st-cw-text-muted">
              没有匹配的世界书。
            </div>
            <button
              v-for="wbName in filteredWorldbookNames"
              :key="wbName"
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-picker-row"
              :class="{ 'st-cw-btn--primary': selectedWorldbookName === wbName }"
              @click="handleSelectWorldbook(wbName)"
            >
              <span>📚 {{ wbName }}</span>
            </button>
          </template>
        </div>

        <!-- Right column: selectable fields/entries -->
        <div class="st-cw-card st-cw-excerpt-col">
          <div v-if="loadingDetail" class="st-cw-text-xs st-cw-text-muted">
            正在只读拉取内容…
          </div>

          <template v-else-if="activeSourceTab === 'card'">
            <div v-if="!loadedCard" class="st-cw-text-xs st-cw-text-muted">
              请在左侧选择一张角色卡以勾选要摘取的字段。
            </div>
            <div v-else-if="cardFieldOptions.length === 0" class="st-cw-text-xs st-cw-text-muted">
              该角色卡暂无非空文本字段。
            </div>
            <label
              v-for="opt in cardFieldOptions"
              :key="opt.key"
              class="st-cw-checkbox-row st-cw-excerpt-item"
            >
              <input
                type="checkbox"
                :checked="selectedCardFieldKeys.includes(opt.key)"
                @change="toggleCardField(opt.key)"
              />
              <span class="st-cw-flex-1">
                <strong>{{ opt.label }}</strong>
                <small class="st-cw-text-muted">（{{ opt.content.length.toLocaleString() }} 字）</small>
              </span>
            </label>
          </template>

          <template v-else>
            <div v-if="!selectedWorldbookName" class="st-cw-text-xs st-cw-text-muted">
              请在左侧选择一本世界书以勾选要摘取的条目。
            </div>
            <div v-else-if="loadedWorldbookEntries.length === 0" class="st-cw-text-xs st-cw-text-muted">
              该世界书暂无条目。
            </div>
            <label
              v-for="entry in loadedWorldbookEntries"
              :key="entry.uid"
              class="st-cw-checkbox-row st-cw-excerpt-item"
            >
              <input
                type="checkbox"
                :checked="selectedEntryUids.includes(entry.uid)"
                @change="toggleWorldbookEntry(entry.uid)"
              />
              <span class="st-cw-flex-1">
                <strong>[uid={{ entry.uid }}] {{ entry.comment || '未命名条目' }}</strong>
                <small class="st-cw-text-muted">（{{ (entry.content?.length ?? 0).toLocaleString() }} 字）</small>
              </span>
            </label>
          </template>
        </div>
      </div>
    </div>

    <template #footer>
      <span class="st-cw-text-xs st-cw-text-muted st-cw-mr-auto">
        已选约 {{ totalSelectedChars.toLocaleString() }} 字
      </span>
      <button type="button" class="st-cw-btn" @click="emit('close')">取消</button>
      <button
        type="button"
        class="st-cw-btn st-cw-btn--primary"
        :disabled="totalSelectedChars === 0"
        @click="handleConfirmAttach"
      >
        作为只读参考附件加入本轮
      </button>
    </template>
  </WideModal>
</template>
