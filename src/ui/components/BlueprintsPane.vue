<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { AuthoringBlueprint } from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';
import { downloadJsonFile, readFileAsUtf8Text } from '../utils/browserIo';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const searchQuery = ref('');
const editingBlueprint = ref<AuthoringBlueprint | null>(null);
const extractedHint = ref<string | null>(null);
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

function openCreateEditor(): void {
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
  extractedHint.value = null;
  editingBlueprint.value = { ...bp };
}

function cancelEditor(): void {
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
    setFeedback('info', '已取消当前会话的经验配方挂载。');
  } else {
    props.store.setActiveThreadBlueprint(bpId);
    setFeedback('info', '已将该经验配方挂载至当前会话 Slot 6（历史后）。');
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
</script>

<template>
  <section class="st-cw-panel">
    <!-- Blueprint Editor View -->
    <template v-if="editingBlueprint">
      <div class="st-cw-panel-toolbar">
        <div class="st-cw-toolbar-row" style="justify-content: space-between;">
          <strong>编辑制卡经验配方</strong>
          <div class="st-cw-toolbar-row">
            <button type="button" class="st-cw-btn st-cw-btn--sm" @click="cancelEditor">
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
      </div>

      <div class="st-cw-panel-scroll">
        <div
          v-if="feedbackMessage"
          class="st-cw-banner"
          :class="`st-cw-banner--${feedbackMessage.type}`"
        >
          <span>{{ feedbackMessage.text }}</span>
        </div>

        <div v-if="extractedHint" class="st-cw-banner st-cw-banner--info">
          <span>{{ extractedHint }}</span>
        </div>

        <div class="st-cw-card">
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
                placeholder="例如：记录适用卡型、槽位排布习惯、蓝绿灯编排与个人风格偏好…"
              />
            </div>

            <div class="st-cw-field st-cw-field--full">
              <label for="st_cw_bp_content">配方正文（挂载后作为当前会话 Slot 6 参考骨架注入）</label>
              <textarea
                id="st_cw_bp_content"
                v-model="editingBlueprint.content"
                class="st-cw-textarea"
                rows="14"
                placeholder="可记录你沉淀的骨架范式、槽位与 order 分层习惯、常用条目切分方式、文风偏好或自检清单…"
              />
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- Blueprint List View -->
    <template v-else>
      <div class="st-cw-panel-toolbar">
        <div class="st-cw-toolbar-row" style="justify-content: space-between;">
          <div class="st-cw-toolbar-row">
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
                  ? '从当前绑定角色卡提炼世界书槽位、模块切分与触发骨架草稿（自动剥离角色名）'
                  : '请先绑定一张角色卡'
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
          <span class="st-cw-badge">共 {{ blueprints.length }} 份</span>
        </div>

        <input
          v-model="searchQuery"
          class="st-cw-input"
          type="search"
          placeholder="搜索配方名称、说明或正文…"
        />
      </div>

      <div class="st-cw-panel-scroll">
        <div
          v-if="feedbackMessage"
          class="st-cw-banner"
          :class="`st-cw-banner--${feedbackMessage.type}`"
        >
          <span>{{ feedbackMessage.text }}</span>
        </div>

        <div v-if="filteredBlueprints.length === 0" class="st-cw-empty-state">
          <h3>{{ blueprints.length === 0 ? '经验配方库目前为空（出厂留白）' : '没有匹配的经验配方' }}</h3>
          <p>
            经验配方用于沉淀你个人的制卡骨架、槽位分层与风格偏好。可点击上方「+ 新建配方」手工编写，或在绑定成熟角色卡后点击「📦 从当前卡提炼草稿」一键抽取无角色名骨架；然后在对话输入栏上方按需挂载至当前会话 Slot 6。
          </p>
        </div>

        <article
          v-for="bp in filteredBlueprints"
          :key="bp.id"
          class="st-cw-card"
          :class="{ 'st-cw-card--active': activeBlueprintId === bp.id }"
        >
          <div class="st-cw-card-head">
            <div class="st-cw-card-title-row">
              <span class="st-cw-card-title">{{ bp.name }}</span>
              <span
                v-if="activeBlueprintId === bp.id"
                class="st-cw-badge st-cw-badge--success"
              >
                📌 当前会话已挂载
              </span>
            </div>
            <div class="st-cw-toolbar-row">
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                :class="activeBlueprintId === bp.id ? 'st-cw-btn--ghost' : 'st-cw-btn--primary'"
                :disabled="store.threadReadError.value !== null"
                @click="toggleMountOnThread(bp.id)"
              >
                {{ activeBlueprintId === bp.id ? '取消挂载' : '挂载到当前会话' }}
              </button>
              <button
                type="button"
                class="st-cw-btn st-cw-btn--sm"
                @click="openEditEditor(bp)"
              >
                编辑
              </button>
            </div>
          </div>

          <p v-if="bp.description" class="st-cw-card-desc">{{ bp.description }}</p>

          <div class="st-cw-card-badges">
            <span class="st-cw-badge">Slot 6 (历史后)</span>
            <span class="st-cw-badge">{{ bp.content.length }} 字</span>
          </div>

          <div class="st-cw-toolbar-row" style="justify-content: flex-end;">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              @click="handleExportSingle(bp)"
            >
              导出
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              @click="store.duplicateAuthoringBlueprint(bp.id)"
            >
              复制
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--danger"
              @click="store.deleteAuthoringBlueprint(bp.id)"
            >
              删除
            </button>
          </div>
        </article>
      </div>
    </template>
  </section>
</template>
