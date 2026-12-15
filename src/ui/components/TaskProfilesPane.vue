<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type {
  QuickPromptCapsule,
  TaskProfile,
  TaskProfileBindingKind,
  TaskProfileOutputParserId,
  TaskProfileProtocolPolicy,
} from '@/types';
import {
  ALL_BUILTIN_PROFILE_IDS,
  BINDING_KIND_LABELS,
  getAllowedProtocolPolicies,
  getBuiltinTaskProfileById,
  isBuiltinProfileId,
  isProtectedBuiltinProfileId,
  OUTPUT_PARSER_LABELS,
  PROTOCOL_POLICY_LABELS,
} from '@/domain/taskProfiles';
import type { WorkbenchStore } from '@/state/workbenchStore';
import { copyTextToClipboard, downloadJsonFile, readFileAsUtf8Text } from '../utils/browserIo';
import PanelToolbar from './shared/PanelToolbar.vue';
import TwoStepConfirm from './shared/TwoStepConfirm.vue';
import WideModal from './shared/WideModal.vue';

const props = defineProps<{
  store: WorkbenchStore;
}>();

interface EditableProfileDraft {
  isExisting: boolean;
  id: string;
  name: string;
  badge: string;
  description: string;
  order: number;
  bindingKind: TaskProfileBindingKind;
  protocolPolicy: TaskProfileProtocolPolicy;
  outputParserId: TaskProfileOutputParserId;
  inheritGlobalCardContext: boolean;
  systemPrompt: string;
  greeting: string;
  outerContentTagsText: string;
  quickPrompts: QuickPromptCapsule[];
}

const searchQuery = ref('');
const editingDraft = ref<EditableProfileDraft | null>(null);
const showPasteImportModal = ref(false);
const pasteImportJson = ref('');
const fileInputEl = ref<HTMLInputElement | null>(null);
const feedbackMessage = ref<{ type: 'info' | 'danger'; text: string } | null>(null);
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

onBeforeUnmount(() => {
  if (feedbackTimer !== null) {
    clearTimeout(feedbackTimer);
    feedbackTimer = null;
  }
});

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
  }, 5000);
}

const filteredProfiles = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return props.store.taskProfiles.value.filter((p) => {
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.id.toLowerCase().includes(q) ||
      (p.badge ?? '').toLowerCase().includes(q) ||
      (p.description ?? '').toLowerCase().includes(q) ||
      BINDING_KIND_LABELS[p.bindingKind].toLowerCase().includes(q)
    );
  });
});

const deletedBuiltinProfiles = computed(() => {
  const existingIds = new Set(props.store.taskProfiles.value.map((p) => p.id));
  return ALL_BUILTIN_PROFILE_IDS.filter((id) => !existingIds.has(id))
    .map((id) => getBuiltinTaskProfileById(id))
    .filter((p): p is TaskProfile => Boolean(p));
});

const allowedPoliciesForDraft = computed<readonly TaskProfileProtocolPolicy[]>(() => {
  if (!editingDraft.value) return [];
  if (editingDraft.value.isExisting && isProtectedBuiltinProfileId(editingDraft.value.id)) {
    return ['card_full'];
  }
  return getAllowedProtocolPolicies(editingDraft.value.bindingKind);
});

function openCreateEditor(): void {
  const maxOrder = props.store.taskProfiles.value.reduce((m, p) => Math.max(m, p.order ?? 100), 100);
  editingDraft.value = {
    isExisting: false,
    id: '',
    name: '',
    badge: '',
    description: '',
    order: maxOrder + 10,
    bindingKind: 'unbound',
    protocolPolicy: 'none',
    outputParserId: 'labeled_sections',
    inheritGlobalCardContext: false,
    systemPrompt: '',
    greeting: '',
    outerContentTagsText: '',
    quickPrompts: [],
  };
}

function openEditEditor(profile: TaskProfile): void {
  editingDraft.value = {
    isExisting: true,
    id: profile.id,
    name: profile.name,
    badge: profile.badge ?? '',
    description: profile.description ?? '',
    order: profile.order ?? 100,
    bindingKind: profile.bindingKind,
    protocolPolicy: profile.protocolPolicy,
    outputParserId: profile.outputParserId,
    inheritGlobalCardContext: profile.inheritGlobalCardContext,
    systemPrompt: profile.systemPrompt ?? '',
    greeting: profile.greeting ?? '',
    outerContentTagsText: (profile.outerContentTags ?? []).join(', '),
    quickPrompts: (profile.quickPrompts ?? []).map((q) => ({ ...q })),
  };
}

function handleDraftBindingKindChange(nextKind: TaskProfileBindingKind): void {
  const draft = editingDraft.value;
  if (!draft || draft.isExisting) return;
  draft.bindingKind = nextKind;
  const allowed = getAllowedProtocolPolicies(nextKind);
  if (!allowed.includes(draft.protocolPolicy)) {
    draft.protocolPolicy = allowed[0];
  }
  if (nextKind === 'character_card') {
    draft.inheritGlobalCardContext = true;
    draft.outputParserId = 'none';
  } else if (nextKind === 'standalone_worldbook') {
    draft.inheritGlobalCardContext = false;
    draft.outputParserId = 'worldbook_toolbox';
  } else {
    draft.inheritGlobalCardContext = false;
    if (draft.outputParserId === 'worldbook_toolbox') {
      draft.outputParserId = 'labeled_sections';
    }
  }
}

function addDraftQuickPrompt(): void {
  if (!editingDraft.value) return;
  editingDraft.value.quickPrompts.push({
    id: `qp_${Date.now().toString(36)}_${editingDraft.value.quickPrompts.length}`,
    label: '',
    prompt: '',
    action: 'fill',
  });
}

function removeDraftQuickPrompt(idx: number): void {
  if (!editingDraft.value) return;
  editingDraft.value.quickPrompts.splice(idx, 1);
}

function submitEditor(): void {
  const draft = editingDraft.value;
  if (!draft) return;

  const outerTags = draft.outerContentTagsText
    .split(/[,，\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const sanitizedQuickPrompts: QuickPromptCapsule[] = draft.quickPrompts.map((q, idx) => ({
    id: q.id?.trim() || `qp_${Date.now().toString(36)}_${idx}`,
    label: q.label.trim(),
    prompt: q.prompt,
    action: q.action === 'send' ? 'send' : 'fill',
  }));

  const res = props.store.saveTaskProfile({
    ...(draft.id.trim() ? { id: draft.id.trim() } : {}),
    name: draft.name.trim(),
    badge: draft.badge.trim() || undefined,
    description: draft.description.trim() || undefined,
    order: draft.order,
    bindingKind: draft.bindingKind,
    protocolPolicy: draft.protocolPolicy,
    outputParserId: draft.outputParserId,
    inheritGlobalCardContext: draft.inheritGlobalCardContext,
    systemPrompt: draft.systemPrompt,
    greeting: draft.greeting.trim() ? draft.greeting : undefined,
    outerContentTags: outerTags.length > 0 ? outerTags : undefined,
    quickPrompts: sanitizedQuickPrompts,
  });

  if (!res.ok) {
    setFeedback('danger', `保存失败：${res.errors.join('；')}`);
    return;
  }

  editingDraft.value = null;
  setFeedback('info', `已保存模式「${res.profile.name}」。`);
}

function handleCloneProfile(profile: TaskProfile): void {
  const cloned = props.store.cloneTaskProfileById(profile.id);
  if (cloned) {
    setFeedback('info', `已克隆模式「${cloned.name}」。`);
  }
}

function handleDeleteProfile(profile: TaskProfile): void {
  const res = props.store.deleteTaskProfile(profile.id);
  if (!res.ok) {
    setFeedback('danger', res.error ?? '删除模式失败。');
    return;
  }
  const extra =
    res.affectedThreadCount && res.affectedThreadCount > 0
      ? `（${res.affectedThreadCount} 个原关联会话已进入只读保护态，数据完整保留）`
      : '';
  setFeedback('info', `已删除模式「${profile.name}」${extra}。`);
}

function handleResetBuiltin(profileId: string): void {
  if (props.store.resetBuiltinTaskProfile(profileId)) {
    setFeedback('info', '已恢复该内置模式的默认配置。');
  }
}

function handleExportSingle(profile: TaskProfile): void {
  const json = props.store.exportSingleTaskProfile(profile.id);
  if (!json) return;
  downloadJsonFile(`${profile.id}.profile.json`, json);
  setFeedback('info', `已导出模式「${profile.name}」JSON。`);
}

async function handleCopySingleJson(profile: TaskProfile): Promise<void> {
  const json = props.store.exportSingleTaskProfile(profile.id);
  if (!json) return;
  const ok = await copyTextToClipboard(json);
  setFeedback(ok ? 'info' : 'danger', ok ? `已复制「${profile.name}」JSON 到剪贴板。` : '复制失败。');
}

function handleExportAll(): void {
  const json = props.store.exportAllTaskProfiles();
  downloadJsonFile('st-card-workbench-profiles.json', json);
  setFeedback('info', `已导出全部 ${props.store.taskProfiles.value.length} 个模式。`);
}

function triggerFileImport(): void {
  fileInputEl.value?.click();
}

function applyImportJsonText(rawText: string): boolean {
  const res = props.store.importTaskProfilesFromJson(rawText);
  if (!res.ok) {
    setFeedback('danger', `导入模式失败：${res.errors.join('；')}`);
    return false;
  }
  setFeedback(
    'info',
    `模式导入成功：新增 ${res.importedCount} 个，覆盖更新 ${res.updatedCount} 个。`,
  );
  return true;
}

async function handleFileImportChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const text = await readFileAsUtf8Text(file);
    applyImportJsonText(text);
  } catch (err) {
    setFeedback('danger', `读取文件失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

function submitPasteImport(): void {
  if (!pasteImportJson.value.trim()) {
    setFeedback('danger', '请粘贴标准模式 JSON 内容。');
    return;
  }
  if (applyImportJsonText(pasteImportJson.value)) {
    pasteImportJson.value = '';
    showPasteImportModal.value = false;
  }
}
</script>

<template>
  <section class="st-cw-panel">
    <PanelToolbar
      v-model="searchQuery"
      search-placeholder="搜索模式名称、ID、绑定类型…"
      search-aria-label="搜索任务模式"
    >
      <template #actions>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
          :disabled="store.isCoreReadOnly.value"
          @click="openCreateEditor"
        >
          + 新建模式
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :disabled="store.isCoreReadOnly.value"
          @click="triggerFileImport"
        >
          📥 导入文件
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          :disabled="store.isCoreReadOnly.value"
          @click="showPasteImportModal = true"
        >
          📋 粘贴 JSON
        </button>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm"
          @click="handleExportAll"
        >
          📤 导出全部
        </button>
        <input
          ref="fileInputEl"
          type="file"
          accept=".json,application/json"
          class="st-cw-sr-only"
          @change="handleFileImportChange"
        />
      </template>
    </PanelToolbar>

    <div class="st-cw-pane-scroll">
      <div
        v-if="feedbackMessage"
        class="st-cw-banner st-cw-mb-sm"
        :class="feedbackMessage.type === 'danger' ? 'st-cw-banner--danger' : 'st-cw-banner--info'"
      >
        <span>{{ feedbackMessage.text }}</span>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          @click="feedbackMessage = null"
        >
          ✕
        </button>
      </div>

      <p class="st-cw-text-xs st-cw-text-secondary st-cw-mb-sm">
        任务模式决定新建对话的绑定形态、上下文隔离策略、读写协议边界与消息卡片解析器。所有预设方案与兼容级别均复用工作台现有配置，可在不同任务模式间无缝复用。
      </p>

      <div
        v-if="deletedBuiltinProfiles.length > 0"
        class="st-cw-banner st-cw-banner--info st-cw-mb-sm"
      >
        <span>可重新恢复已移除的内置模式模板：</span>
        <div class="st-cw-toolbar-row">
          <button
            v-for="tpl in deletedBuiltinProfiles"
            :key="tpl.id"
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="store.isCoreReadOnly.value"
            @click="handleResetBuiltin(tpl.id)"
          >
            ↺ 恢复「{{ tpl.name }}」
          </button>
        </div>
      </div>

      <div class="st-cw-profile-list">
        <article
          v-for="profile in filteredProfiles"
          :key="profile.id"
          class="st-cw-card st-cw-profile-card"
        >
          <header class="st-cw-card-head">
            <div class="st-cw-toolbar-row">
              <strong>{{ profile.name }}</strong>
              <span v-if="profile.badge" class="st-cw-badge st-cw-badge--accent">
                {{ profile.badge }}
              </span>
              <span v-if="isBuiltinProfileId(profile.id)" class="st-cw-badge">
                内置
              </span>
              <span class="st-cw-badge">
                {{ BINDING_KIND_LABELS[profile.bindingKind] }}
              </span>
              <span
                class="st-cw-badge"
                :class="profile.inheritGlobalCardContext ? 'st-cw-badge--warn' : 'st-cw-badge--success'"
              >
                {{ profile.inheritGlobalCardContext ? '继承写卡上下文' : '隔离写卡上下文' }}
              </span>
            </div>
            <span class="st-cw-text-xs st-cw-text-muted">
              关联对话：{{ store.countThreadsUsingProfile(profile.id) }}
            </span>
          </header>

          <p v-if="profile.description" class="st-cw-text-xs st-cw-text-secondary">
            {{ profile.description }}
          </p>

          <div class="st-cw-profile-meta st-cw-text-xs st-cw-text-muted">
            <span>ID：<code>{{ profile.id }}</code></span>
            <span>协议：{{ PROTOCOL_POLICY_LABELS[profile.protocolPolicy] }}</span>
            <span>解析器：{{ OUTPUT_PARSER_LABELS[profile.outputParserId] }}</span>
            <span v-if="profile.systemPrompt.trim()">专属指令：{{ profile.systemPrompt.length }} 字</span>
            <span v-if="profile.quickPrompts.length > 0">专属快捷词：{{ profile.quickPrompts.length }} 条</span>
          </div>

          <div class="st-cw-toolbar-row st-cw-mt-xs">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :disabled="store.isCoreReadOnly.value"
              @click="openEditEditor(profile)"
            >
              ✏️ 编辑
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              :disabled="store.isCoreReadOnly.value"
              @click="handleCloneProfile(profile)"
            >
              🧬 克隆
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="handleExportSingle(profile)"
            >
              📤 导出
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              @click="handleCopySingleJson(profile)"
            >
              📋 复制 JSON
            </button>
            <button
              v-if="isBuiltinProfileId(profile.id)"
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              :disabled="store.isCoreReadOnly.value"
              title="恢复内置默认指令与设置"
              @click="handleResetBuiltin(profile.id)"
            >
              ↺ 恢复默认
            </button>
            <TwoStepConfirm
              v-if="!isProtectedBuiltinProfileId(profile.id)"
              label="🗑️ 删除"
              :confirm-label="
                store.countThreadsUsingProfile(profile.id) > 0
                  ? `确认删除（影响 ${store.countThreadsUsingProfile(profile.id)} 个会话）`
                  : '确认删除'
              "
              variant="ghost"
              :disabled="store.isCoreReadOnly.value"
              @confirm="handleDeleteProfile(profile)"
            />
          </div>
        </article>
      </div>
    </div>

    <!-- Create / Edit Profile WideModal -->
    <WideModal
      v-if="editingDraft"
      :open="Boolean(editingDraft)"
      :title="editingDraft.isExisting ? `编辑模式：${editingDraft.name}` : '新建任务模式'"
      size="lg"
      @close="editingDraft = null"
    >
      <div class="st-cw-form-stack">
        <div class="st-cw-grid-2">
          <div class="st-cw-field">
            <label class="st-cw-label" for="st_cw_prof_name">模式名称 *</label>
            <input
              id="st_cw_prof_name"
              v-model="editingDraft.name"
              type="text"
              class="st-cw-input"
              placeholder="例如：世界书提炼 / 生图提示词"
            />
          </div>
          <div class="st-cw-field">
            <label class="st-cw-label" for="st_cw_prof_badge">短徽章（可选）</label>
            <input
              id="st_cw_prof_badge"
              v-model="editingDraft.badge"
              type="text"
              class="st-cw-input"
              placeholder="例如：生图 / 世界书"
            />
          </div>
        </div>

        <div class="st-cw-grid-2">
          <div class="st-cw-field">
            <label class="st-cw-label" for="st_cw_prof_id">
              模式 ID（{{ editingDraft.isExisting ? '已锁定' : '留空自动生成' }}）
            </label>
            <input
              id="st_cw_prof_id"
              v-model="editingDraft.id"
              type="text"
              class="st-cw-input"
              :disabled="editingDraft.isExisting"
              placeholder="仅限字母/数字/下划线/连字符"
            />
          </div>
          <div class="st-cw-field">
            <label class="st-cw-label" for="st_cw_prof_binding">
              绑定形态（{{ editingDraft.isExisting ? '不可更改，如需切换请克隆' : '决定权限上限' }}）
            </label>
            <select
              id="st_cw_prof_binding"
              class="st-cw-select"
              :value="editingDraft.bindingKind"
              :disabled="editingDraft.isExisting"
              @change="handleDraftBindingKindChange(($event.target as HTMLSelectElement).value as TaskProfileBindingKind)"
            >
              <option value="character_card">角色卡创作（character_card）</option>
              <option value="standalone_worldbook">独立世界书（standalone_worldbook）</option>
              <option value="unbound">纯局外对话（unbound）</option>
            </select>
          </div>
        </div>

        <div class="st-cw-grid-2">
          <div class="st-cw-field">
            <label class="st-cw-label" for="st_cw_prof_policy">读写协议策略（受绑定形态上限约束）</label>
            <select
              id="st_cw_prof_policy"
              v-model="editingDraft.protocolPolicy"
              class="st-cw-select"
              :disabled="editingDraft.isExisting && isProtectedBuiltinProfileId(editingDraft.id)"
            >
              <option
                v-for="policy in allowedPoliciesForDraft"
                :key="policy"
                :value="policy"
              >
                {{ PROTOCOL_POLICY_LABELS[policy] }} ({{ policy }})
              </option>
            </select>
          </div>
          <div class="st-cw-field">
            <label class="st-cw-label" for="st_cw_prof_parser">结构化消息解析器（纯只读视图）</label>
            <select
              id="st_cw_prof_parser"
              v-model="editingDraft.outputParserId"
              class="st-cw-select"
            >
              <option value="none">关闭结构化解析 (none)</option>
              <option value="worldbook_toolbox">独立世界书 / 工具箱卡片 (worldbook_toolbox)</option>
              <option value="image_prompt">生图提示词分块卡片 (image_prompt)</option>
              <option value="labeled_sections">通用【段落】复制卡片 (labeled_sections)</option>
            </select>
          </div>
        </div>

        <div class="st-cw-field">
          <label class="st-cw-label" for="st_cw_prof_desc">模式说明（可选）</label>
          <input
            id="st_cw_prof_desc"
            v-model="editingDraft.description"
            type="text"
            class="st-cw-input"
            placeholder="简述该模式的用途与特点"
          />
        </div>

        <label class="st-cw-checkbox-row">
          <input v-model="editingDraft.inheritGlobalCardContext" type="checkbox" />
          <span>
            继承全局写卡上下文（启用全局写卡积木、已拍板草稿本、制卡配方与积木快捷指令；非写卡专项模式建议取消勾选以防设定串台）
          </span>
        </label>

        <div class="st-cw-field">
          <label class="st-cw-label" for="st_cw_prof_tags">
            外层正文包装标签白名单（可选，逗号分隔，默认已含 content/response/final_output）
          </label>
          <input
            id="st_cw_prof_tags"
            v-model="editingDraft.outerContentTagsText"
            type="text"
            class="st-cw-input"
            placeholder="例如：answer, result（仅允许字母开头，不含保留协议或思维链标签）"
          />
        </div>

        <div class="st-cw-field">
          <label class="st-cw-label" for="st_cw_prof_sys">模式专属系统指令（注入槽位 2）</label>
          <textarea
            id="st_cw_prof_sys"
            v-model="editingDraft.systemPrompt"
            class="st-cw-textarea"
            rows="7"
            placeholder="输入该模式的专属系统规则、输出结构约定或自定义风格指引…"
          />
        </div>

        <div class="st-cw-field">
          <label class="st-cw-label" for="st_cw_prof_greeting">
            本地引导欢迎卡片（仅本地展示，零 Token，不发往模型）
          </label>
          <textarea
            id="st_cw_prof_greeting"
            v-model="editingDraft.greeting"
            class="st-cw-textarea"
            rows="3"
            placeholder="新开本模式对话时在顶部展示的使用说明…"
          />
        </div>

        <div class="st-cw-field">
          <div class="st-cw-toolbar-row">
            <span class="st-cw-label">模式专属快捷指令胶囊</span>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="addDraftQuickPrompt"
            >
              + 添加快捷词
            </button>
          </div>
          <div
            v-for="(qp, idx) in editingDraft.quickPrompts"
            :key="qp.id"
            class="st-cw-card st-cw-mt-xs"
          >
            <div class="st-cw-toolbar-row">
              <input
                v-model="qp.label"
                type="text"
                class="st-cw-input st-cw-flex-1"
                placeholder="胶囊按钮名称"
              />
              <select v-model="qp.action" class="st-cw-select">
                <option value="fill">填入输入框</option>
                <option value="send">立即发送</option>
              </select>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
                @click="removeDraftQuickPrompt(idx)"
              >
                移除
              </button>
            </div>
            <textarea
              v-model="qp.prompt"
              class="st-cw-textarea st-cw-mt-xs"
              rows="2"
              placeholder="点击胶囊时填入或发送的指令正文…"
            />
          </div>
        </div>
      </div>

      <template #footer>
        <button type="button" class="st-cw-btn" @click="editingDraft = null">取消</button>
        <button type="button" class="st-cw-btn st-cw-btn--primary" @click="submitEditor">
          保存模式
        </button>
      </template>
    </WideModal>

    <!-- Paste JSON Import WideModal -->
    <WideModal
      v-if="showPasteImportModal"
      :open="showPasteImportModal"
      title="导入任务模式 JSON"
      size="md"
      @close="showPasteImportModal = false"
    >
      <div class="st-cw-form-stack">
        <p class="st-cw-text-xs st-cw-text-secondary">
          支持标准导出格式（<code>format: "st-card-workbench-profiles"</code>）、单个模式 JSON 对象或模式数组。同 ID 且 <code>bindingKind</code> 不同的模式会被严格拒绝，防止静默越权。
        </p>
        <textarea
          v-model="pasteImportJson"
          class="st-cw-textarea"
          rows="10"
          placeholder='{"format": "st-card-workbench-profiles", "schemaVersion": 1, "profiles": [...]}'
        />
      </div>
      <template #footer>
        <button type="button" class="st-cw-btn" @click="showPasteImportModal = false">取消</button>
        <button type="button" class="st-cw-btn st-cw-btn--primary" @click="submitPasteImport">
          导入模式
        </button>
      </template>
    </WideModal>
  </section>
</template>
