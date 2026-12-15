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
import { copyTextToClipboard, downloadJsonFile, readFileAsUtf8Text } from '../utils/browserIo';
import ActionMenu, { type ActionMenuItem } from './shared/ActionMenu.vue';
import PanelToolbar from './shared/PanelToolbar.vue';
import TwoStepConfirm from './shared/TwoStepConfirm.vue';
import WideModal from './shared/WideModal.vue';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const searchQuery = ref('');
const placementFilter = ref<'all' | PromptPlacement>('all');
const viewingPackId = ref<string | null>(null);
const viewingOfficialTab = ref<'current' | 'official'>('current');
const editingPack = ref<PromptPack | null>(null);
const copiedPackId = ref<string | null>(null);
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

const viewingPack = computed<PromptPack | null>(() => {
  if (!viewingPackId.value) return null;
  return props.store.config.promptPacks.find((p) => p.id === viewingPackId.value) ?? null;
});

const viewingOfficialTemplate = computed<PromptPack | null>(() => {
  if (!viewingPack.value) return null;
  return getBuiltinPromptPackById(viewingPack.value.id);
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

function openViewPack(pack: PromptPack, initialTab: 'current' | 'official' = 'current'): void {
  editingPack.value = null;
  viewingOfficialTab.value = initialTab;
  viewingPackId.value = pack.id;
}

function openCreateEditor(): void {
  viewingPackId.value = null;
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
  viewingPackId.value = null;
  editingPack.value = {
    ...pack,
    quickPrompts: pack.quickPrompts.map((q) => ({ ...q })),
  };
}

function closeModals(): void {
  viewingPackId.value = null;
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

async function copyPackContent(pack: PromptPack): Promise<void> {
  const ok = await copyTextToClipboard(pack.content);
  if (ok) {
    copiedPackId.value = pack.id;
    setTimeout(() => {
      if (copiedPackId.value === pack.id) copiedPackId.value = null;
    }, 1500);
  }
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
    viewingOfficialTab.value = 'current';
    setFeedback('info', '已同步重置为最新官方封版内置积木。');
  }
}

function getPackMoreItems(pack: PromptPack, idx: number): ActionMenuItem[] {
  const items: ActionMenuItem[] = [
    { id: 'up', label: '↑ 上移排序', disabled: idx === 0 },
    { id: 'down', label: '↓ 下移排序', disabled: idx === filteredPacks.value.length - 1 },
    { id: 'copy_text', label: copiedPackId.value === pack.id ? '已复制正文 ✓' : '📋 复制正文', separatorBefore: true },
    { id: 'duplicate', label: '📑 复制一份' },
    { id: 'export', label: '⬇ 导出 JSON' },
  ];
  if (isBuiltinPackOutdatedOrCustomized(pack)) {
    items.push({ id: 'view_official', label: '📄 对照官方最新版', separatorBefore: true });
  }
  return items;
}

function handlePackMoreSelect(pack: PromptPack, actionId: string): void {
  if (actionId === 'up') props.store.movePromptPackOrder(pack.id, 'up');
  else if (actionId === 'down') props.store.movePromptPackOrder(pack.id, 'down');
  else if (actionId === 'copy_text') void copyPackContent(pack);
  else if (actionId === 'duplicate') props.store.duplicatePromptPack(pack.id);
  else if (actionId === 'export') handleExportSingle(pack);
  else if (actionId === 'view_official') openViewPack(pack, 'official');
}
</script>

<template>
  <section class="st-cw-panel">
    <PanelToolbar
      title="🧱 提示词积木"
      description="可多开的写卡能力模块；点击任意积木即可宽窗查看正文与快捷指令。"
    >
      <template #actions>
        <span class="st-cw-badge st-cw-badge--success">
          已启用 {{ store.enabledPacks.value.length }} / {{ store.config.promptPacks.length }}
        </span>
      </template>

      <div class="st-cw-toolbar-row st-cw-toolbar-row--wrap">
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

      <div class="st-cw-toolbar-row">
        <input
          v-model="searchQuery"
          class="st-cw-input st-cw-flex-1"
          type="search"
          placeholder="搜索积木名称、分类或正文…"
        />
        <select
          v-model="placementFilter"
          class="st-cw-select st-cw-select--auto"
          aria-label="按注入位置筛选"
        >
          <option value="all">全部位置</option>
          <option value="before_history">历史前</option>
          <option value="after_history">历史后</option>
          <option value="post_user">用户输入后</option>
        </select>
      </div>
    </PanelToolbar>

    <div class="st-cw-panel-scroll">
      <div v-if="feedbackMessage" class="st-cw-banner" :class="`st-cw-banner--${feedbackMessage.type}`">
        <span>{{ feedbackMessage.text }}</span>
      </div>

      <div v-if="filteredPacks.length === 0" class="st-cw-empty-state">
        <h3>没有匹配的提示词积木</h3>
        <p>可清除筛选条件，或点击上方「+ 新建积木」创建自定义指令包。</p>
      </div>

      <article
        v-for="(pack, idx) in filteredPacks"
        :key="pack.id"
        class="st-cw-card st-cw-compact-card"
        :class="{
          'st-cw-card--active st-cw-preset-item--selected': pack.enabled,
          'st-cw-compact-card--dim': !pack.enabled,
        }"
      >
        <div class="st-cw-card-head">
          <div class="st-cw-compact-card-left">
            <label class="st-cw-inline-check st-cw-shrink-0" :title="pack.enabled ? '关闭此积木' : '启用此积木'">
              <input
                type="checkbox"
                class="st-cw-checkbox"
                :checked="pack.enabled"
                @change="store.togglePackEnabled(pack.id)"
              />
            </label>
            <button
              type="button"
              class="st-cw-compact-card-trigger"
              title="点击宽窗查看此积木的正文与快捷指令"
              @click="openViewPack(pack)"
            >
              <span class="st-cw-card-title">{{ pack.name }}</span>
              <span v-if="isBuiltinPackOutdatedOrCustomized(pack)" class="st-cw-badge st-cw-badge--accent">
                已定制
              </span>
              <span v-else-if="isBuiltinPackId(pack.id)" class="st-cw-badge">内置</span>
            </button>
          </div>

          <div class="st-cw-toolbar-row st-cw-shrink-0">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              @click="openViewPack(pack)"
            >
              查看
            </button>
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="openEditEditor(pack)">
              编辑
            </button>
            <ActionMenu
              :items="getPackMoreItems(pack, idx)"
              aria-label="更多积木操作"
              @select="(id) => handlePackMoreSelect(pack, id)"
            />
          </div>
        </div>

        <p
          v-if="pack.description"
          class="st-cw-card-desc st-cw-line-clamp-2 st-cw-clickable"
          @click="openViewPack(pack)"
        >
          {{ pack.description }}
        </p>

        <div class="st-cw-meta-line">
          <span>{{ pack.category }}</span>
          <span>·</span>
          <span :title="`技术槽位：${pack.placement}`">{{ placementLabel(pack.placement) }}</span>
          <span>·</span>
          <span>{{ pack.quickPrompts.length }} 枚快捷指令</span>
          <span>·</span>
          <span>{{ pack.content.length }} 字</span>
        </div>
      </article>
    </div>

    <!-- Centered Wide Modal: Read-Only Pack Inspector -->
    <WideModal
      :open="Boolean(viewingPack && !editingPack)"
      :title="`🧱 ${viewingPack?.name ?? ''}`"
      :subtitle="viewingPack?.description || '提示词积木详情与快捷指令预览'"
      size="lg"
      @close="closeModals"
    >
      <template v-if="viewingPack" #header-actions>
        <label class="st-cw-inline-check">
          <input
            type="checkbox"
            class="st-cw-checkbox"
            :checked="viewingPack.enabled"
            @change="store.togglePackEnabled(viewingPack.id)"
          />
          <span class="st-cw-text-xs">{{ viewingPack.enabled ? '已启用' : '未启用' }}</span>
        </label>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          @click="copyPackContent(viewingPack)"
        >
          {{ copiedPackId === viewingPack.id ? '已复制 ✓' : '📋 复制正文' }}
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
          @click="openEditEditor(viewingPack)"
        >
          编辑积木
        </button>
      </template>

      <template v-if="viewingPack">
        <div class="st-cw-toolbar-row st-cw-justify-between st-cw-toolbar-row--wrap st-cw-mb-sm">
          <div class="st-cw-card-badges">
            <span class="st-cw-badge">{{ viewingPack.category }}</span>
            <span class="st-cw-badge st-cw-badge--accent">
              注入：{{ placementLabel(viewingPack.placement) }}
            </span>
            <span class="st-cw-badge">角色：{{ viewingPack.role }}</span>
            <span class="st-cw-badge">权重 {{ viewingPack.order }}</span>
            <span class="st-cw-badge">{{ viewingPack.content.length }} 字</span>
          </div>

          <div
            v-if="isBuiltinPackOutdatedOrCustomized(viewingPack) && viewingOfficialTemplate"
            class="st-cw-toolbar-row"
          >
            <button
              type="button"
              class="st-cw-filter-pill"
              :class="{ 'st-cw-filter-pill--active': viewingOfficialTab === 'current' }"
              @click="viewingOfficialTab = 'current'"
            >
              当前生效版本
            </button>
            <button
              type="button"
              class="st-cw-filter-pill"
              :class="{ 'st-cw-filter-pill--active': viewingOfficialTab === 'official' }"
              @click="viewingOfficialTab = 'official'"
            >
              最新官方原版
            </button>
            <TwoStepConfirm
              label="🔄 重置为官方版"
              confirm-label="确认重置"
              variant="warn"
              @confirm="handleResetBuiltin(viewingPack.id)"
            />
          </div>
        </div>

        <pre class="st-cw-reader-prose">{{
          viewingOfficialTab === 'official' && viewingOfficialTemplate
            ? viewingOfficialTemplate.content
            : viewingPack.content || '（正文为空）'
        }}</pre>

        <div
          v-if="(viewingOfficialTab === 'official' && viewingOfficialTemplate ? viewingOfficialTemplate.quickPrompts : viewingPack.quickPrompts).length > 0"
          class="st-cw-card st-cw-mt-sm"
        >
          <strong class="st-cw-text-xs">附带快捷指令</strong>
          <div class="st-cw-stack-xs">
            <div
              v-for="qp in (viewingOfficialTab === 'official' && viewingOfficialTemplate ? viewingOfficialTemplate.quickPrompts : viewingPack.quickPrompts)"
              :key="qp.id"
              class="st-cw-pack-capsule-preview"
            >
              <div class="st-cw-toolbar-row">
                <strong>{{ qp.label }}</strong>
                <span class="st-cw-badge" :class="qp.action === 'send' ? 'st-cw-badge--warn' : 'st-cw-badge--accent'">
                  {{ qp.action === 'send' ? '⚡ 立即发送' : '✎ 填入输入框' }}
                </span>
              </div>
              <p class="st-cw-card-desc">{{ qp.prompt }}</p>
            </div>
          </div>
        </div>
      </template>

      <template v-if="viewingPack" #footer>
        <div class="st-cw-toolbar-row st-cw-justify-between st-cw-w-full">
          <div class="st-cw-toolbar-row">
            <TwoStepConfirm
              v-if="isBuiltinPackId(viewingPack.id)"
              label="重置为默认模板"
              confirm-label="确认重置"
              variant="warn"
              @confirm="handleResetBuiltin(viewingPack.id)"
            />
            <TwoStepConfirm
              label="删除此积木"
              confirm-label="确认删除"
              variant="danger"
              @confirm="
                store.deletePromptPack(viewingPack.id);
                closeModals();
              "
            />
          </div>
          <button type="button" class="st-cw-btn st-cw-btn--sm" @click="closeModals">关闭</button>
        </div>
      </template>
    </WideModal>

    <!-- Centered Wide Modal: Pack Editor -->
    <WideModal
      :open="Boolean(editingPack)"
      title="🧱 编辑提示词积木"
      subtitle="启用后将按注入位置与排序权重拼入对话请求。"
      size="xl"
      :close-on-backdrop="false"
      @close="closeModals"
    >
      <template #header-actions>
        <button type="button" class="st-cw-btn st-cw-btn--sm" @click="closeModals">取消</button>
        <button type="button" class="st-cw-btn st-cw-btn--sm st-cw-btn--primary" @click="submitEditor">
          保存积木
        </button>
      </template>

      <template v-if="editingPack">
        <div v-if="feedbackMessage" class="st-cw-banner st-cw-mb-sm" :class="`st-cw-banner--${feedbackMessage.type}`">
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
              <label for="st_cw_pack_placement" title="技术槽位：before_history / after_history / post_user">
                注入位置
              </label>
              <select id="st_cw_pack_placement" v-model="editingPack.placement" class="st-cw-select">
                <option value="before_history">历史前</option>
                <option value="after_history">历史后</option>
                <option value="post_user">用户输入后</option>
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

            <div class="st-cw-field st-cw-field--end">
              <label class="st-cw-inline-check">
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
                rows="12"
                placeholder="输入该提示词积木的系统/指导指令…"
              />
            </div>
          </div>
        </div>

        <!-- Quick-Prompt Capsules Editor -->
        <div class="st-cw-card st-cw-mt-sm">
          <div class="st-cw-toolbar-row st-cw-justify-between">
            <div>
              <strong>附带快捷指令 ({{ editingPack.quickPrompts.length }})</strong>
              <p class="st-cw-card-desc">积木启用时提供给快捷指令栏；点击默认「填入输入框」，可在快捷栏管理窗中自由固定、隐藏或排序。</p>
            </div>
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="addCapsuleToDraft">
              + 添加快捷指令
            </button>
          </div>

          <div v-if="editingPack.quickPrompts.length === 0" class="st-cw-card-desc">
            暂未配置附带快捷指令。
          </div>

          <div
            v-for="(capsule, idx) in editingPack.quickPrompts"
            :key="capsule.id || idx"
            class="st-cw-capsule-editor-item"
          >
            <div class="st-cw-toolbar-row st-cw-justify-between">
              <span class="st-cw-badge">快捷指令 #{{ idx + 1 }}</span>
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
                <TwoStepConfirm
                  label="删除"
                  confirm-label="确认删除"
                  @confirm="removeCapsule(idx)"
                />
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
                  <option value="fill">✎ 填入输入框（推荐）</option>
                  <option value="send">⚡ 立即发送</option>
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
      </template>
    </WideModal>
  </section>
</template>
