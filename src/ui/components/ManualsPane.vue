<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import type { WorkbenchStore } from '@/state/workbenchStore';
import { copyTextToClipboard } from '../utils/browserIo';
import PanelToolbar from './shared/PanelToolbar.vue';
import TwoStepConfirm from './shared/TwoStepConfirm.vue';
import WideModal from './shared/WideModal.vue';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const activeManualId = ref<string | null>(null);
const modalMode = ref<'read' | 'edit'>('read');
const editTab = ref<'draft' | 'official'>('draft');
const editContentDraft = ref('');
const copiedId = ref<string | null>(null);
const feedbackMessage = ref<{ type: 'info' | 'danger'; text: string } | null>(null);
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

onBeforeUnmount(() => {
  if (feedbackTimer !== null) {
    clearTimeout(feedbackTimer);
    feedbackTimer = null;
  }
});

const activeManual = computed(() => {
  if (!activeManualId.value) return null;
  return props.store.effectiveManuals.value.find((m) => m.id === activeManualId.value) ?? null;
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
  }, 4000);
}

function openReadModal(manualId: string): void {
  activeManualId.value = manualId;
  modalMode.value = 'read';
  editTab.value = 'draft';
}

function openEditModal(manualId: string, content: string): void {
  activeManualId.value = manualId;
  editContentDraft.value = content;
  modalMode.value = 'edit';
  editTab.value = 'draft';
}

function closeModal(): void {
  activeManualId.value = null;
  modalMode.value = 'read';
  editContentDraft.value = '';
}

function submitManualOverride(): void {
  const id = activeManualId.value;
  if (!id) return;
  if (!editContentDraft.value.trim()) {
    setFeedback('danger', '手册内容不能为空；如需还原请点击「恢复官方原版」。');
    return;
  }
  props.store.saveManualOverride(id, editContentDraft.value);
  modalMode.value = 'read';
  setFeedback('info', `已保存手册「${id}」的自定义覆写内容。`);
}

function handleResetManual(manualId: string): void {
  props.store.resetManualOverride(manualId);
  const fresh = props.store.effectiveManuals.value.find((m) => m.id === manualId);
  if (fresh && activeManualId.value === manualId) {
    editContentDraft.value = fresh.content;
  }
  setFeedback('info', `已恢复手册「${manualId}」为官方封版原文。`);
}

async function handleCopyManual(id: string, content: string): Promise<void> {
  const ok = await copyTextToClipboard(content);
  if (ok) {
    copiedId.value = id;
    setTimeout(() => {
      if (copiedId.value === id) copiedId.value = null;
    }, 1500);
  }
}
</script>

<template>
  <section class="st-cw-panel">
    <PanelToolbar
      title="📖 按需深度手册"
      description="平时零上下文占用，仅在模型按需查阅时回填正文；点击即可在宽视野窗口阅读或自定义覆写。"
    >
      <template #actions>
        <span class="st-cw-badge">共 {{ store.effectiveManuals.value.length }} 份</span>
      </template>
    </PanelToolbar>

    <div class="st-cw-panel-scroll">
      <div
        v-if="feedbackMessage"
        class="st-cw-banner"
        :class="`st-cw-banner--${feedbackMessage.type}`"
      >
        <span>{{ feedbackMessage.text }}</span>
      </div>

      <article
        v-for="manual in store.effectiveManuals.value"
        :key="manual.id"
        class="st-cw-card st-cw-compact-card"
        :class="{ 'st-cw-card--active': manual.isOverridden }"
      >
        <div class="st-cw-card-head">
          <button
            type="button"
            class="st-cw-compact-card-trigger"
            title="点击宽窗阅读全文"
            @click="openReadModal(manual.id)"
          >
            <span class="st-cw-card-title">{{ manual.title }}</span>
            <span
              class="st-cw-badge"
              :class="manual.isOverridden ? 'st-cw-badge--warn' : 'st-cw-badge--accent'"
            >
              {{ manual.isOverridden ? '已自定义覆写' : '官方封版' }}
            </span>
          </button>

          <div class="st-cw-toolbar-row st-cw-shrink-0">
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              @click="openReadModal(manual.id)"
            >
              阅读
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="openEditModal(manual.id, manual.content)"
            >
              覆写
            </button>
          </div>
        </div>

        <p class="st-cw-card-desc st-cw-line-clamp-2 st-cw-clickable" @click="openReadModal(manual.id)">
          {{ manual.summary }}
        </p>

        <div class="st-cw-meta-line">
          <code class="st-cw-mono-hint">{{ manual.id }}</code>
          <span>·</span>
          <span>{{ manual.content.length.toLocaleString() }} 字</span>
        </div>
      </article>
    </div>

    <!-- Centered Wide Modal for Reading & Overriding Manuals -->
    <WideModal
      :open="Boolean(activeManual)"
      :title="`📖 ${activeManual?.title ?? ''}`"
      :subtitle="activeManual ? `${activeManual.id} · ${activeManual.summary}` : ''"
      size="xl"
      :close-on-backdrop="modalMode === 'read'"
      @close="closeModal"
    >
      <template v-if="activeManual" #header-actions>
        <template v-if="modalMode === 'read'">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="handleCopyManual(activeManual.id, activeManual.content)"
          >
            {{ copiedId === activeManual.id ? '已复制 ✓' : '📋 复制全文' }}
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="openEditModal(activeManual.id, activeManual.content)"
          >
            ✎ 自定义覆写
          </button>
        </template>
        <template v-else>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="modalMode = 'read'"
          >
            返回阅读
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="submitManualOverride"
          >
            保存自定义覆写
          </button>
        </template>
      </template>

      <template v-if="activeManual">
        <div
          v-if="feedbackMessage"
          class="st-cw-banner st-cw-mb-sm"
          :class="`st-cw-banner--${feedbackMessage.type}`"
        >
          <span>{{ feedbackMessage.text }}</span>
        </div>

        <template v-if="modalMode === 'read'">
          <div class="st-cw-toolbar-row st-cw-justify-between st-cw-mb-sm">
            <div class="st-cw-toolbar-row">
              <span
                class="st-cw-badge"
                :class="activeManual.isOverridden ? 'st-cw-badge--warn' : 'st-cw-badge--accent'"
              >
                {{ activeManual.isOverridden ? '当前生效：自定义覆写' : '当前生效：官方封版' }}
              </span>
              <span class="st-cw-badge">{{ activeManual.content.length.toLocaleString() }} 字</span>
            </div>

            <div v-if="activeManual.isOverridden" class="st-cw-toolbar-row">
              <button
                type="button"
                class="st-cw-filter-pill"
                :class="{ 'st-cw-filter-pill--active': editTab === 'draft' }"
                @click="editTab = 'draft'"
              >
                当前覆写版
              </button>
              <button
                type="button"
                class="st-cw-filter-pill"
                :class="{ 'st-cw-filter-pill--active': editTab === 'official' }"
                @click="editTab = 'official'"
              >
                官方原版 ({{ activeManual.officialContent.length.toLocaleString() }} 字)
              </button>
              <TwoStepConfirm
                label="🔄 恢复官方原版"
                confirm-label="确认恢复"
                variant="warn"
                @confirm="handleResetManual(activeManual.id)"
              />
            </div>
          </div>

          <pre class="st-cw-reader-prose">{{
            editTab === 'official' ? activeManual.officialContent : activeManual.content
          }}</pre>
        </template>

        <template v-else>
          <div class="st-cw-toolbar-row st-cw-justify-between st-cw-mb-sm">
            <div class="st-cw-toolbar-row">
              <button
                type="button"
                class="st-cw-filter-pill"
                :class="{ 'st-cw-filter-pill--active': editTab === 'draft' }"
                @click="editTab = 'draft'"
              >
                编辑覆写正文
              </button>
              <button
                type="button"
                class="st-cw-filter-pill"
                :class="{ 'st-cw-filter-pill--active': editTab === 'official' }"
                @click="editTab = 'official'"
              >
                对照官方原版 ({{ activeManual.officialContent.length.toLocaleString() }} 字)
              </button>
            </div>

            <TwoStepConfirm
              v-if="activeManual.isOverridden"
              label="🔄 恢复官方原版"
              confirm-label="确认恢复"
              variant="warn"
              @confirm="handleResetManual(activeManual.id)"
            />
          </div>

          <textarea
            v-if="editTab === 'draft'"
            v-model="editContentDraft"
            class="st-cw-textarea st-cw-reader-textarea"
            rows="20"
            :aria-label="`编辑手册 ${activeManual.id}`"
          />
          <pre v-else class="st-cw-reader-prose">{{ activeManual.officialContent }}</pre>
        </template>
      </template>
    </WideModal>
  </section>
</template>
