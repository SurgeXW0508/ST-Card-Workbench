<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { AuthoringBlueprint } from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';
import { copyTextToClipboard, downloadJsonFile, readFileAsUtf8Text } from '../utils/browserIo';
import ActionMenu, { type ActionMenuItem } from './shared/ActionMenu.vue';
import PanelToolbar from './shared/PanelToolbar.vue';
import TwoStepConfirm from './shared/TwoStepConfirm.vue';
import WideModal from './shared/WideModal.vue';

const props = withDefaults(
  defineProps<{
    store: WorkbenchStore;
    /** When hosted inside ChatPane's WideModal, render editor inline instead of stacking a second modal */
    inModal?: boolean;
  }>(),
  {
    inModal: false,
  },
);

const searchQuery = ref('');
const viewingBlueprint = ref<AuthoringBlueprint | null>(null);
const editingBlueprint = ref<AuthoringBlueprint | null>(null);
const extractedHint = ref<string | null>(null);
const copiedId = ref<string | null>(null);
const feedbackMessage = ref<{ type: 'info' | 'danger'; text: string } | null>(null);
const fileInputEl = ref<HTMLInputElement | null>(null);
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

onBeforeUnmount(() => {
  if (feedbackTimer !== null) {
    clearTimeout(feedbackTimer);
    feedbackTimer = null;
  }
});

const blueprints = computed<AuthoringBlueprint[]>(
  () => props.store.config.authoringBlueprints ?? [],
);

const activeBlueprintId = computed<string | null>(
  () => props.store.activeThread.value.activeBlueprintId ?? null,
);

const filteredBlueprints = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return blueprints.value;
  return blueprints.value.filter(
    (bp) =>
      bp.name.toLowerCase().includes(q) ||
      (bp.description ?? '').toLowerCase().includes(q) ||
      bp.content.toLowerCase().includes(q),
  );
});

const isGuideCollapsed = computed(
  () => props.store.uiPrefs.collapsedSections['blueprints_guide'] === true,
);

function toggleGuide(event: Event): void {
  const el = event.target as HTMLDetailsElement | null;
  if (!el) return;
  props.store.setSectionCollapsed('blueprints_guide', !el.open);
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
  }, 4500);
}

function openViewBlueprint(bp: AuthoringBlueprint): void {
  editingBlueprint.value = null;
  viewingBlueprint.value = { ...bp };
}

function openCreateEditor(): void {
  viewingBlueprint.value = null;
  extractedHint.value = null;
  editingBlueprint.value = {
    id: `bp_${Date.now().toString(36)}`,
    name: '新建制卡经验配方',
    description: '',
    content: '',
    updatedAt: Date.now(),
  };
}

function openExtractFromBoundCard(): void {
  const draft = props.store.extractBlueprintDraftFromBoundCard();
  if (!draft) {
    setFeedback('danger', '请先绑定并加载一张角色卡后再提炼经验配方草稿。');
    return;
  }
  viewingBlueprint.value = null;
  extractedHint.value =
    '已从当前绑定卡提取架构、槽位分布与模块骨架草稿，并已自动将角色名剥离为 {{char}}。请按需精修后点击保存。';
  editingBlueprint.value = {
    id: `bp_${Date.now().toString(36)}`,
    name: draft.name,
    description: draft.description,
    content: draft.content,
    updatedAt: Date.now(),
  };
}

function openEditEditor(bp: AuthoringBlueprint): void {
  viewingBlueprint.value = null;
  extractedHint.value = null;
  editingBlueprint.value = { ...bp };
}

function closeDetailOrEditor(): void {
  viewingBlueprint.value = null;
  editingBlueprint.value = null;
  extractedHint.value = null;
}

function submitEditor(): void {
  if (!editingBlueprint.value) return;
  if (!editingBlueprint.value.name.trim()) {
    setFeedback('danger', '经验配方名称不能为空。');
    return;
  }
  props.store.saveAuthoringBlueprint({
    ...editingBlueprint.value,
    name: editingBlueprint.value.name.trim(),
    description: editingBlueprint.value.description?.trim() ?? '',
  });
  editingBlueprint.value = null;
  extractedHint.value = null;
  setFeedback('info', '已保存制卡经验配方。');
}

function toggleMountOnThread(bpId: string): void {
  if (activeBlueprintId.value === bpId) {
    props.store.setActiveThreadBlueprint(null);
    setFeedback('info', '已取消当前对话的经验配方挂载。');
  } else {
    props.store.setActiveThreadBlueprint(bpId);
    setFeedback('info', '已将该经验配方挂载至当前对话（注入位置：历史后）。');
  }
}

async function copyBlueprintContent(bp: AuthoringBlueprint): Promise<void> {
  const ok = await copyTextToClipboard(bp.content);
  if (ok) {
    copiedId.value = bp.id;
    setTimeout(() => {
      if (copiedId.value === bp.id) copiedId.value = null;
    }, 1500);
  }
}

function handleExportSingle(bp: AuthoringBlueprint): void {
  const json = props.store.exportSingleBlueprint(bp.id);
  if (!json) return;
  const safeBase = bp.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  downloadJsonFile(`st_cw_blueprint_${safeBase}.json`, json);
  setFeedback('info', `已导出经验配方「${bp.name}」。`);
}

function handleExportAll(): void {
  const json = props.store.exportAllBlueprints();
  downloadJsonFile('st_cw_blueprints.json', json);
  setFeedback('info', `已导出全部 ${blueprints.value.length} 份经验配方。`);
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
    const res = props.store.importBlueprintsFromJson(text);
    if (res.ok) {
      setFeedback('info', `成功导入 ${res.importedCount} 份经验配方。`);
    } else {
      setFeedback('danger', `导入失败：${res.errors.join('；')}`);
    }
  } catch (err) {
    setFeedback('danger', `读取文件失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

function getBlueprintMoreItems(bp: AuthoringBlueprint): ActionMenuItem[] {
  return [
    { id: 'view', label: '👁 查看全文' },
    { id: 'copy_text', label: copiedId.value === bp.id ? '已复制正文 ✓' : '📋 复制正文' },
    { id: 'duplicate', label: '📑 复制一份', separatorBefore: true },
    { id: 'export', label: '⬇ 导出 JSON' },
  ];
}

function handleBlueprintMoreSelect(bp: AuthoringBlueprint, actionId: string): void {
  if (actionId === 'view') openViewBlueprint(bp);
  else if (actionId === 'copy_text') void copyBlueprintContent(bp);
  else if (actionId === 'duplicate') props.store.duplicateAuthoringBlueprint(bp.id);
  else if (actionId === 'export') handleExportSingle(bp);
}
</script>

<template>
  <section class="st-cw-panel" :class="{ 'st-cw-panel--modal-host': inModal }">
    <!-- Inline Editor / Viewer when hosted inside ChatPane's WideModal -->
    <template v-if="inModal && editingBlueprint">
      <div class="st-cw-toolbar-row st-cw-justify-between st-cw-mb-sm">
        <strong>编辑制卡经验配方</strong>
        <div class="st-cw-toolbar-row">
          <button type="button" class="st-cw-btn st-cw-btn--sm" @click="closeDetailOrEditor">
            返回列表
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="submitEditor"
          >
            保存配方
          </button>
        </div>
      </div>

      <div
        v-if="feedbackMessage"
        class="st-cw-banner st-cw-mb-sm"
        :class="`st-cw-banner--${feedbackMessage.type}`"
      >
        <span>{{ feedbackMessage.text }}</span>
      </div>

      <div v-if="extractedHint" class="st-cw-banner st-cw-banner--info st-cw-mb-sm">
        <span>{{ extractedHint }}</span>
      </div>

      <div class="st-cw-card">
        <div class="st-cw-form-grid">
          <div class="st-cw-field st-cw-field--full">
            <label for="st_cw_bp_name_inline">配方名称</label>
            <input
              id="st_cw_bp_name_inline"
              v-model="editingBlueprint.name"
              class="st-cw-input"
              type="text"
              placeholder="例如：群像纯世界书慢热长线骨架"
            />
          </div>

          <div class="st-cw-field st-cw-field--full">
            <label for="st_cw_bp_summary_inline">简短说明（可选）</label>
            <input
              id="st_cw_bp_summary_inline"
              v-model="editingBlueprint.description"
              class="st-cw-input"
              type="text"
              placeholder="例如：记录适用卡型、条目分布习惯、蓝绿灯编排与个人风格偏好…"
            />
          </div>

          <div class="st-cw-field st-cw-field--full">
            <label for="st_cw_bp_content_inline" title="发送顺序：Slot 6（历史后）">
              配方正文（挂载后在对话历史后作为参考骨架注入）
            </label>
            <textarea
              id="st_cw_bp_content_inline"
              v-model="editingBlueprint.content"
              class="st-cw-textarea"
              rows="14"
              placeholder="可记录你沉淀的骨架范式、条目与优先级分层习惯、常用切分方式、文风偏好或自检清单…"
            />
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="inModal && viewingBlueprint">
      <div class="st-cw-toolbar-row st-cw-justify-between st-cw-mb-sm">
        <div class="st-cw-card-title-row">
          <strong>{{ viewingBlueprint.name }}</strong>
          <span class="st-cw-badge">{{ viewingBlueprint.content.length }} 字</span>
        </div>
        <div class="st-cw-toolbar-row">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="copyBlueprintContent(viewingBlueprint)"
          >
            {{ copiedId === viewingBlueprint.id ? '已复制 ✓' : '📋 复制全文' }}
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="openEditEditor(viewingBlueprint)"
          >
            编辑配方
          </button>
          <button type="button" class="st-cw-btn st-cw-btn--sm" @click="closeDetailOrEditor">
            返回列表
          </button>
        </div>
      </div>
      <p v-if="viewingBlueprint.description" class="st-cw-card-desc st-cw-mb-sm">
        {{ viewingBlueprint.description }}
      </p>
      <pre class="st-cw-reader-prose">{{ viewingBlueprint.content || '（配方正文为空）' }}</pre>
    </template>

    <!-- Blueprint List View -->
    <template v-else>
      <PanelToolbar
        v-if="!inModal"
        title="📐 制卡经验配方"
        description="沉淀你个人的卡型骨架、条目分层与风格偏好；按对话单选挂载。"
      >
        <template #actions>
          <span class="st-cw-badge">共 {{ blueprints.length }} 份</span>
        </template>

        <div class="st-cw-toolbar-row st-cw-toolbar-row--wrap">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="openCreateEditor"
          >
            + 新建配方
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="!store.boundAsset.value"
            :title="
              store.boundAsset.value
                ? '从当前绑定角色卡提炼世界书条目分布、模块切分与触发骨架草稿（自动剥离角色名）'
                : '请先选择一张角色卡'
            "
            @click="openExtractFromBoundCard"
          >
            📦 从当前卡提炼草稿
          </button>
          <button type="button" class="st-cw-btn st-cw-btn--sm" @click="triggerImportClick">
            导入 JSON
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="blueprints.length === 0"
            @click="handleExportAll"
          >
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

        <input
          v-model="searchQuery"
          class="st-cw-input"
          type="search"
          placeholder="搜索配方名称、说明或正文…"
        />
      </PanelToolbar>

      <div v-else class="st-cw-modal-subbar">
        <div class="st-cw-toolbar-row st-cw-toolbar-row--wrap">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="openCreateEditor"
          >
            + 新建配方
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="!store.boundAsset.value"
            :title="
              store.boundAsset.value
                ? '从当前绑定角色卡提炼无角色名骨架草稿'
                : '请先选择一张角色卡'
            "
            @click="openExtractFromBoundCard"
          >
            📦 从当前卡提炼草稿
          </button>
          <button type="button" class="st-cw-btn st-cw-btn--sm" @click="triggerImportClick">
            导入 JSON
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :disabled="blueprints.length === 0"
            @click="handleExportAll"
          >
            导出全部
          </button>
          <input
            ref="fileInputEl"
            type="file"
            accept=".json,application/json"
            class="st-cw-sr-only"
            @change="handleImportFile"
          />
          <input
            v-model="searchQuery"
            class="st-cw-input st-cw-flex-1"
            type="search"
            placeholder="搜索配方…"
          />
        </div>
      </div>

      <div :class="inModal ? 'st-cw-stack-sm' : 'st-cw-panel-scroll'">
        <details
          class="st-cw-guide-box"
          :open="!isGuideCollapsed"
          @toggle="toggleGuide"
        >
          <summary class="st-cw-guide-summary">配方是干嘛的？和「积木」有什么区别？</summary>
          <p class="st-cw-guide-body">
            <strong>积木</strong>是通用能力/流程模块（可多开）；<strong>配方</strong>是你个人沉淀的「卡型结构模板」（按对话单选挂载在历史后），比如某类世界书的模块切分、槽位与蓝绿灯分层习惯。出厂留白，既可手工新建，也可绑定一张满意的成熟卡后点「📦 从当前卡提炼草稿」一键抽取无角色名（<code v-pre>{{char}}</code>）骨架。
          </p>
        </details>

        <div
          v-if="feedbackMessage"
          class="st-cw-banner"
          :class="`st-cw-banner--${feedbackMessage.type}`"
        >
          <span>{{ feedbackMessage.text }}</span>
        </div>

        <div v-if="filteredBlueprints.length === 0" class="st-cw-empty-state st-cw-empty-state--compact">
          <h3>{{ blueprints.length === 0 ? '经验配方库目前为空（出厂留白）' : '没有匹配的经验配方' }}</h3>
          <p>
            可点击上方「+ 新建配方」手工沉淀编写习惯，或在绑定成熟卡后点「📦 从当前卡提炼草稿」快速生成骨架，随后挂载到任意写卡对话。
          </p>
        </div>

        <article
          v-for="bp in filteredBlueprints"
          :key="bp.id"
          class="st-cw-card st-cw-compact-card"
          :class="{ 'st-cw-card--active': activeBlueprintId === bp.id }"
        >
          <div class="st-cw-card-head">
            <button
              type="button"
              class="st-cw-compact-card-trigger"
              @click="openViewBlueprint(bp)"
            >
              <span class="st-cw-card-title">{{ bp.name }}</span>
              <span v-if="activeBlueprintId === bp.id" class="st-cw-badge st-cw-badge--success">
                📌 已挂载
              </span>
            </button>

            <div class="st-cw-toolbar-row st-cw-shrink-0">
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                :class="activeBlueprintId === bp.id ? 'st-cw-btn--ghost' : 'st-cw-btn--primary'"
                :disabled="store.threadReadError.value !== null"
                @click="toggleMountOnThread(bp.id)"
              >
                {{ activeBlueprintId === bp.id ? '取消挂载' : '挂载' }}
              </button>
              <button type="button" class="st-cw-btn st-cw-btn--sm" @click="openEditEditor(bp)">
                编辑
              </button>
              <ActionMenu
                :items="getBlueprintMoreItems(bp)"
                aria-label="更多配方操作"
                @select="(id) => handleBlueprintMoreSelect(bp, id)"
              />
              <TwoStepConfirm
                label="删除"
                confirm-label="确认删除"
                variant="danger"
                @confirm="store.deleteAuthoringBlueprint(bp.id)"
              />
            </div>
          </div>

          <p v-if="bp.description" class="st-cw-card-desc st-cw-line-clamp-2">{{ bp.description }}</p>

          <div class="st-cw-meta-line">
            <span title="发送顺序：Slot 6（历史后）">注入：历史后</span>
            <span>·</span>
            <span>{{ bp.content.length }} 字</span>
          </div>
        </article>
      </div>
    </template>

    <!-- Centered Wide Modal for View / Edit when opened from Settings right pane -->
    <WideModal
      v-if="!inModal"
      :open="Boolean(editingBlueprint || viewingBlueprint)"
      :title="editingBlueprint ? '📐 编辑制卡经验配方' : `📐 ${viewingBlueprint?.name ?? ''}`"
      :subtitle="
        editingBlueprint
          ? '挂载后将在对话历史后作为个人参考骨架注入。'
          : viewingBlueprint?.description || '发送顺序：Slot 6（历史后）'
      "
      size="lg"
      :close-on-backdrop="!editingBlueprint"
      @close="closeDetailOrEditor"
    >
      <template #header-actions>
        <template v-if="editingBlueprint">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="submitEditor"
          >
            保存配方
          </button>
        </template>
        <template v-else-if="viewingBlueprint">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="copyBlueprintContent(viewingBlueprint)"
          >
            {{ copiedId === viewingBlueprint.id ? '已复制 ✓' : '📋 复制全文' }}
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="openEditEditor(viewingBlueprint)"
          >
            编辑配方
          </button>
        </template>
      </template>

      <template v-if="editingBlueprint">
        <div
          v-if="feedbackMessage"
          class="st-cw-banner st-cw-mb-sm"
          :class="`st-cw-banner--${feedbackMessage.type}`"
        >
          <span>{{ feedbackMessage.text }}</span>
        </div>

        <div v-if="extractedHint" class="st-cw-banner st-cw-banner--info st-cw-mb-sm">
          <span>{{ extractedHint }}</span>
        </div>

        <div class="st-cw-form-grid">
          <div class="st-cw-field st-cw-field--full">
            <label for="st_cw_bp_name">配方名称</label>
            <input
              id="st_cw_bp_name"
              v-model="editingBlueprint.name"
              class="st-cw-input"
              type="text"
              placeholder="例如：群像纯世界书慢热长线骨架"
            />
          </div>

          <div class="st-cw-field st-cw-field--full">
            <label for="st_cw_bp_summary">简短说明（可选）</label>
            <input
              id="st_cw_bp_summary"
              v-model="editingBlueprint.description"
              class="st-cw-input"
              type="text"
              placeholder="例如：记录适用卡型、条目分布习惯、蓝绿灯编排与个人风格偏好…"
            />
          </div>

          <div class="st-cw-field st-cw-field--full">
            <label for="st_cw_bp_content" title="发送顺序：Slot 6（历史后）">
              配方正文（挂载后在对话历史后作为参考骨架注入）
            </label>
            <textarea
              id="st_cw_bp_content"
              v-model="editingBlueprint.content"
              class="st-cw-textarea"
              rows="16"
              placeholder="可记录你沉淀的骨架范式、条目与优先级分层习惯、常用切分方式、文风偏好或自检清单…"
            />
          </div>
        </div>
      </template>

      <template v-else-if="viewingBlueprint">
        <div class="st-cw-toolbar-row st-cw-mb-sm">
          <span class="st-cw-badge">注入位置：历史后</span>
          <span class="st-cw-badge">{{ viewingBlueprint.content.length }} 字</span>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            :class="activeBlueprintId === viewingBlueprint.id ? 'st-cw-btn--ghost' : 'st-cw-btn--primary'"
            :disabled="store.threadReadError.value !== null"
            @click="toggleMountOnThread(viewingBlueprint.id)"
          >
            {{ activeBlueprintId === viewingBlueprint.id ? '取消当前对话挂载' : '挂载到当前对话' }}
          </button>
        </div>
        <pre class="st-cw-reader-prose">{{ viewingBlueprint.content || '（配方正文为空）' }}</pre>
      </template>
    </WideModal>
  </section>
</template>
