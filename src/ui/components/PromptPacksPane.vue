<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type {
  PromptPack,
  PromptPlacement,
  QuickPromptCapsule,
} from '@/types';
import {
  getBuiltinPromptPackById,
  isBuiltinPackId,
  isBuiltinPackOutdatedOrCustomized,
} from '@/domain/builtinPacks';
import type { WorkbenchStore } from '@/state/workbenchStore';
import { downloadJsonFile, readFileAsUtf8Text } from '../utils/browserIo';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const searchQuery = ref('');
const placementFilter = ref<'all' | PromptPlacement>('all');
const editingPack = ref<PromptPack | null>(null);
const previewOfficialPackId = ref<string | null>(null);
const feedbackMessage = ref<{ type: 'info' | 'danger'; text: string } | null>(null);
const fileInputEl = ref<HTMLInputElement | null>(null);
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

onBeforeUnmount(() => {
  if (feedbackTimer !== null) {
    clearTimeout(feedbackTimer);
    feedbackTimer = null;
  }
});

const sortedPacks = computed(() =>
  [...props.store.config.promptPacks].sort((a, b) => a.order - b.order),
);

const filteredPacks = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return sortedPacks.value.filter((pack) => {
    if (placementFilter.value !== 'all' && pack.placement !== placementFilter.value) {
      return false;
    }
    if (!q) return true;
    return (
      pack.name.toLowerCase().includes(q) ||
      pack.category.toLowerCase().includes(q) ||
      (pack.description ?? '').toLowerCase().includes(q) ||
      pack.content.toLowerCase().includes(q)
    );
  });
});

function placementLabel(placement: PromptPlacement): string {
  if (placement === 'before_history') return '历史前';
  if (placement === 'after_history') return '历史后';
  return '用户输入后';
}

function setFeedback(type: 'info' | 'danger', text: string): void {
  feedbackMessage.value = { type, text };
  if (feedbackTimer !== null) {
    clearTimeout(feedbackTimer);
  }
  feedbackTimer = setTimeout(() => {
    feedbackTimer = null;
    if (feedbackMessage.value?.text === text) {
      feedbackMessage.value = null;
    }
  }, 4000);
}

function openCreateEditor(): void {
  const maxOrder = props.store.config.promptPacks.reduce((m, p) => Math.max(m, p.order), 0);
  editingPack.value = {
    id: `pack_${Date.now().toString(36)}`,
    name: '新建提示词积木',
    category: '自定义',
    description: '',
    enabled: true,
    order: maxOrder + 10,
    role: 'system',
    placement: 'before_history',
    content: '',
    quickPrompts: [],
    builtin: false,
    updatedAt: Date.now(),
  };
}

function openEditEditor(pack: PromptPack): void {
  editingPack.value = {
    ...pack,
    quickPrompts: pack.quickPrompts.map((q) => ({ ...q })),
  };
}

function cancelEditor(): void {
  editingPack.value = null;
}

function submitEditor(): void {
  if (!editingPack.value) return;
  if (!editingPack.value.name.trim()) {
    setFeedback('danger', '积木名称不能为空。');
    return;
  }

  const invalidCapsuleIdx = editingPack.value.quickPrompts.findIndex(
    (q) => !q.label.trim() || !q.prompt.trim(),
  );
  if (invalidCapsuleIdx >= 0) {
    setFeedback(
      'danger',
      `快捷胶囊 #${invalidCapsuleIdx + 1} 的标题与提示词内容均不能为空，请补全或删除该胶囊。`,
    );
    return;
  }

  const sanitizedQuickPrompts: QuickPromptCapsule[] = editingPack.value.quickPrompts.map(
    (q, idx) => ({
      id: q.id || `qp_${Date.now().toString(36)}_${idx}`,
      label: q.label.trim(),
      prompt: q.prompt,
      action: q.action === 'send' ? 'send' : 'fill',
    }),
  );

  props.store.savePromptPack({
    ...editingPack.value,
    quickPrompts: sanitizedQuickPrompts,
  });
  editingPack.value = null;
  setFeedback('info', '已保存提示词积木。');
}

function addCapsuleToDraft(): void {
  if (!editingPack.value) return;
  editingPack.value.quickPrompts.push({
    id: `qp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    label: '✨ 新快捷指令',
    prompt: '',
    action: 'fill',
  });
}

function moveCapsule(index: number, direction: 'up' | 'down'): void {
  if (!editingPack.value) return;
  const list = editingPack.value.quickPrompts;
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= list.length) return;
  const [moved] = list.splice(index, 1);
  list.splice(target, 0, moved);
}

function removeCapsule(index: number): void {
  if (!editingPack.value) return;
  editingPack.value.quickPrompts.splice(index, 1);
}

function handleExportSingle(pack: PromptPack): void {
  const json = props.store.exportSinglePack(pack.id);
  if (!json) return;
  const safeBase = pack.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  downloadJsonFile(`st_cw_pack_${safeBase}.json`, json);
  setFeedback('info', `已导出积木「${pack.name}」。`);
}

function handleExportAll(): void {
  const json = props.store.exportAllPacks();
  downloadJsonFile('st_cw_prompt_packs.json', json);
  setFeedback('info', `已导出全部 ${props.store.config.promptPacks.length} 个积木。`);
}

function triggerImportClick(): void {
  fileInputEl.value?.click();
}

async function handleImportFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;

  try {
    const text = await readFileAsUtf8Text(file);
    const result = props.store.importPromptPacksFromJson(text);
    if (result.ok) {
      setFeedback('info', `成功导入 ${result.importedCount} 个提示词积木。`);
    } else {
      setFeedback('danger', `导入失败：${result.errors.join('；')}`);
    }
  } catch (err) {
    setFeedback('danger', `读取文件失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

function handleResetBuiltin(packId: string): void {
  if (props.store.resetBuiltinPack(packId)) {
    if (previewOfficialPackId.value === packId) {
      previewOfficialPackId.value = null;
    }
    setFeedback('info', '已同步重置为最新官方封版内置积木。');
  }
}

function toggleOfficialPreview(packId: string): void {
  previewOfficialPackId.value = previewOfficialPackId.value === packId ? null : packId;
}
</script>

<template>
  <section class="st-cw-panel">
    <!-- Pack Editor View -->
    <template v-if="editingPack">
      <div class="st-cw-panel-toolbar">
        <div class="st-cw-toolbar-row" style="justify-content: space-between;">
          <strong>编辑提示词积木</strong>
          <div class="st-cw-toolbar-row">
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="cancelEditor">返回列表</button>
            <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--primary" @click="submitEditor">
              保存积木
            </button>
          </div>
        </div>
      </div>

      <div class="st-cw-panel-scroll">
        <div v-if="feedbackMessage" class="st-cw-banner" :class="`st-cw-banner--${feedbackMessage.type}`">
          <span>{{ feedbackMessage.text }}</span>
        </div>

        <div class="st-cw-card">
          <div class="st-cw-form-grid">
            <div class="st-cw-field">
              <label for="st_cw_pack_name">积木名称</label>
              <input id="st_cw_pack_name" v-model="editingPack.name" class="st-cw-input" type="text" />
            </div>

            <div class="st-cw-field">
              <label for="st_cw_pack_category">分类</label>
              <input id="st_cw_pack_category" v-model="editingPack.category" class="st-cw-input" type="text" />
            </div>

            <div class="st-cw-field">
              <label for="st_cw_pack_placement">注入槽位</label>
              <select id="st_cw_pack_placement" v-model="editingPack.placement" class="st-cw-select">
                <option value="before_history">历史前 (before_history)</option>
                <option value="after_history">历史后 (after_history)</option>
                <option value="post_user">用户输入后 (post_user)</option>
              </select>
            </div>

            <div class="st-cw-field">
              <label for="st_cw_pack_role">消息角色</label>
              <select id="st_cw_pack_role" v-model="editingPack.role" class="st-cw-select">
                <option value="system">system</option>
                <option value="user">user</option>
                <option value="assistant">assistant</option>
              </select>
            </div>

            <div class="st-cw-field">
              <label for="st_cw_pack_order">排序权重（越小越靠前）</label>
              <input id="st_cw_pack_order" v-model.number="editingPack.order" class="st-cw-input" type="number" />
            </div>

            <div class="st-cw-field" style="justify-content: flex-end;">
              <label style="display: flex; align-items: center; gap: 8px; cursor: pointer;">
                <input v-model="editingPack.enabled" class="st-cw-checkbox" type="checkbox" />
                <span>启用此积木</span>
              </label>
            </div>

            <div class="st-cw-field st-cw-field--full">
              <label for="st_cw_pack_desc">简短说明（可选）</label>
              <input
                id="st_cw_pack_desc"
                v-model="editingPack.description"
                class="st-cw-input"
                type="text"
                placeholder="说明该积木的用途…"
              />
            </div>

            <div class="st-cw-field st-cw-field--full">
              <label for="st_cw_pack_content">提示词正文</label>
              <textarea
                id="st_cw_pack_content"
                v-model="editingPack.content"
                class="st-cw-textarea"
                rows="8"
                placeholder="输入该提示词积木的系统/指导指令…"
              />
            </div>
          </div>
        </div>

        <!-- Quick-Prompt Capsules Editor -->
        <div class="st-cw-card">
          <div class="st-cw-toolbar-row" style="justify-content: space-between;">
            <div>
              <strong>快捷提示词胶囊 ({{ editingPack.quickPrompts.length }})</strong>
              <p class="st-cw-card-desc">积木启用时，这些胶囊会显示在聊天输入框上方。</p>
            </div>
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="addCapsuleToDraft">
              + 添加胶囊
            </button>
          </div>

          <div
            v-if="editingPack.quickPrompts.length === 0"
            style="font-size: 12px; color: var(--st-cw-text-muted);"
          >
            暂未配置快捷胶囊，点击“+ 添加胶囊”自由定制常用指令按钮。
          </div>

          <div
            v-for="(capsule, idx) in editingPack.quickPrompts"
            :key="capsule.id || idx"
            class="st-cw-capsule-editor-item"
          >
            <div class="st-cw-toolbar-row" style="justify-content: space-between;">
              <span class="st-cw-badge">胶囊 #{{ idx + 1 }}</span>
              <div class="st-cw-toolbar-row">
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                  :disabled="idx === 0"
                  @click="moveCapsule(idx, 'up')"
                >
                  ↑
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                  :disabled="idx === editingPack.quickPrompts.length - 1"
                  @click="moveCapsule(idx, 'down')"
                >
                  ↓
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
                  @click="removeCapsule(idx)"
                >
                  删除
                </button>
              </div>
            </div>

            <div class="st-cw-form-grid">
              <div class="st-cw-field">
                <label>按钮标题</label>
                <input v-model="capsule.label" class="st-cw-input" type="text" placeholder="例如：✨ 生成角色大纲" />
              </div>

              <div class="st-cw-field">
                <label>点击行为</label>
                <select v-model="capsule.action" class="st-cw-select">
                  <option value="fill">填入输入框 (fill)</option>
                  <option value="send">立即发送 (send)</option>
                </select>
              </div>

              <div class="st-cw-field st-cw-field--full">
                <label>触发提示词内容</label>
                <textarea
                  v-model="capsule.prompt"
                  class="st-cw-textarea"
                  rows="3"
                  placeholder="点击该胶囊时填入或发送的文本…"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- Pack List View -->
    <template v-else>
      <div class="st-cw-panel-toolbar">
        <div class="st-cw-toolbar-row" style="justify-content: space-between;">
          <div class="st-cw-toolbar-row">
            <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--primary" @click="openCreateEditor">
              + 新建积木
            </button>
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="triggerImportClick">
              导入 JSON
            </button>
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="handleExportAll">
              导出全部
            </button>
            <input
              ref="fileInputEl"
              type="file"
              accept=".json,application/json"
              class="st-cw-sr-only"
              @change="handleImportFile"
            />
          </div>
          <span class="st-cw-badge">
            已启用 {{ store.enabledPacks.value.length }}/{{ store.config.promptPacks.length }}
          </span>
        </div>

        <div class="st-cw-toolbar-row">
          <input
            v-model="searchQuery"
            class="st-cw-input"
            style="flex: 1 1 160px;"
            type="search"
            placeholder="搜索积木名称、分类或正文…"
          />
          <select
            v-model="placementFilter"
            class="st-cw-select"
            style="width: auto; min-width: 120px;"
            aria-label="按槽位筛选"
          >
            <option value="all">全部槽位</option>
            <option value="before_history">历史前</option>
            <option value="after_history">历史后</option>
            <option value="post_user">用户输入后</option>
          </select>
        </div>
      </div>

      <div class="st-cw-panel-scroll">
        <div v-if="feedbackMessage" class="st-cw-banner" :class="`st-cw-banner--${feedbackMessage.type}`">
          <span>{{ feedbackMessage.text }}</span>
        </div>

        <div
          v-if="filteredPacks.length === 0"
          class="st-cw-empty-state"
        >
          <h3>没有匹配的提示词积木</h3>
          <p>可清除筛选条件，或点击上方“+ 新建积木”创建自定义指令包。</p>
        </div>

        <article
          v-for="(pack, idx) in filteredPacks"
          :key="pack.id"
          class="st-cw-card"
          :class="{ 'st-cw-card--active': pack.enabled }"
        >
          <div class="st-cw-card-head">
            <label class="st-cw-card-title-row" style="cursor: pointer;">
              <input
                type="checkbox"
                class="st-cw-checkbox"
                :checked="pack.enabled"
                @change="store.togglePackEnabled(pack.id)"
              />
              <span class="st-cw-card-title">{{ pack.name }}</span>
            </label>

            <div class="st-cw-toolbar-row">
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                title="上移排序"
                :disabled="idx === 0"
                @click="store.movePromptPackOrder(pack.id, 'up')"
              >
                ↑
              </button>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                title="下移排序"
                :disabled="idx === filteredPacks.length - 1"
                @click="store.movePromptPackOrder(pack.id, 'down')"
              >
                ↓
              </button>
              <button type="button" class="st-cw-btn st-cw-btn--sm" @click="openEditEditor(pack)">
                编辑
              </button>
            </div>
          </div>

          <p v-if="pack.description" class="st-cw-card-desc">{{ pack.description }}</p>

          <div class="st-cw-card-badges">
            <span class="st-cw-badge">{{ pack.category }}</span>
            <span class="st-cw-badge st-cw-badge--accent">{{ placementLabel(pack.placement) }}</span>
            <span class="st-cw-badge">{{ pack.role }}</span>
            <span class="st-cw-badge">权重 {{ pack.order }}</span>
            <span class="st-cw-badge st-cw-badge--success">
              胶囊 {{ pack.quickPrompts.length }}
            </span>
            <span v-if="isBuiltinPackId(pack.id)" class="st-cw-badge st-cw-badge--warn">内置模板</span>
            <span
              v-if="isBuiltinPackOutdatedOrCustomized(pack)"
              class="st-cw-badge st-cw-badge--accent"
              title="你的定制内容已 100% 保留；可查看最新官方版或按需一键同步重置"
            >
              已定制 / 可对照官方新版
            </span>
          </div>

          <div
            v-if="previewOfficialPackId === pack.id && getBuiltinPromptPackById(pack.id)"
            class="st-cw-official-preview"
          >
            <div class="st-cw-toolbar-row" style="justify-content: space-between; margin-bottom: 6px;">
              <strong>
                📄 最新官方版：{{ getBuiltinPromptPackById(pack.id)!.name }}
                <small style="color: var(--st-cw-text-muted);">
                  ({{ placementLabel(getBuiltinPromptPackById(pack.id)!.placement) }} · 权重
                  {{ getBuiltinPromptPackById(pack.id)!.order }} · 胶囊
                  {{ getBuiltinPromptPackById(pack.id)!.quickPrompts.length }})
                </small>
              </strong>
              <div class="st-cw-toolbar-row">
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
                  @click="handleResetBuiltin(pack.id)"
                >
                  🔄 一键同步重置为官方版
                </button>
                <button
                  type="button"
                  class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
                  @click="previewOfficialPackId = null"
                >
                  收起
                </button>
              </div>
            </div>
            <pre class="st-cw-preview-item-body">{{ getBuiltinPromptPackById(pack.id)!.content }}</pre>
          </div>

          <div class="st-cw-toolbar-row" style="justify-content: flex-end;">
            <button
              v-if="isBuiltinPackOutdatedOrCustomized(pack)"
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="toggleOfficialPreview(pack.id)"
            >
              {{ previewOfficialPackId === pack.id ? '收起官方版' : '📄 查看最新官方版' }}
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              @click="handleExportSingle(pack)"
            >
              导出
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              @click="store.duplicatePromptPack(pack.id)"
            >
              复制
            </button>
            <button
              v-if="isBuiltinPackId(pack.id)"
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              @click="handleResetBuiltin(pack.id)"
            >
              重置默认
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
              @click="store.deletePromptPack(pack.id)"
            >
              删除
            </button>
          </div>
        </article>
      </div>
    </template>
  </section>
</template>
