<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import type { WorkbenchStore } from '@/state/workbenchStore';

const props = defineProps<{
  store: WorkbenchStore;
}>();

const editingManualId = ref<string | null>(null);
const editContentDraft = ref('');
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
  }, 4000);
}

function openManualEditor(manualId: string, content: string): void {
  editingManualId.value = manualId;
  editContentDraft.value = content;
}

function cancelManualEditor(): void {
  editingManualId.value = null;
  editContentDraft.value = '';
}

function submitManualOverride(): void {
  const id = editingManualId.value;
  if (!id) return;
  if (!editContentDraft.value.trim()) {
    setFeedback('danger', '手册内容不能为空；如需还原请点击「恢复官方原版」。');
    return;
  }
  props.store.saveManualOverride(id, editContentDraft.value);
  editingManualId.value = null;
  setFeedback('info', `已保存手册「${id}」的自定义覆写内容。`);
}

function handleResetManual(manualId: string): void {
  props.store.resetManualOverride(manualId);
  if (editingManualId.value === manualId) {
    const fresh = props.store.effectiveManuals.value.find((m) => m.id === manualId);
    if (fresh) {
      editContentDraft.value = fresh.content;
    }
  }
  setFeedback('info', `已恢复手册「${manualId}」为官方封版原文。`);
}
</script>

<template>
  <section class="st-cw-panel">
    <div class="st-cw-panel-toolbar">
      <div class="st-cw-toolbar-row" style="justify-content: space-between;">
        <strong>📖 &lt;cw_read&gt; 按需深度手册（平时 0 Token）</strong>
        <span class="st-cw-badge">共 {{ store.effectiveManuals.value.length }} 份</span>
      </div>
      <p class="st-cw-card-desc">
        仅当模型在协作中发出 <code>&lt;cw_read&gt;</code>（<code>target: "manual"</code>）时才会按需回填对应正文。你可以直接查看官方原版，或按个人制卡习惯覆写任意手册。
      </p>
    </div>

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
        class="st-cw-card"
        :class="{ 'st-cw-card--active': manual.isOverridden }"
      >
        <div class="st-cw-card-head">
          <div class="st-cw-card-title-row">
            <span class="st-cw-card-title">{{ manual.title }}</span>
            <code class="st-cw-mono-hint">{{ manual.id }}</code>
          </div>
          <div class="st-cw-toolbar-row">
            <span
              class="st-cw-badge"
              :class="manual.isOverridden ? 'st-cw-badge--warn' : 'st-cw-badge--accent'"
            >
              {{ manual.isOverridden ? '已自定义覆写' : '官方封版' }}
            </span>
            <span class="st-cw-badge">{{ manual.content.length }} 字</span>
          </div>
        </div>

        <p class="st-cw-card-desc">{{ manual.summary }}</p>

        <!-- Inline Editor -->
        <div v-if="editingManualId === manual.id" class="st-cw-field" style="gap: 8px;">
          <textarea
            v-model="editContentDraft"
            class="st-cw-textarea"
            rows="12"
            :aria-label="`编辑手册 ${manual.id}`"
          />
          <details v-if="manual.isOverridden" class="st-cw-official-preview">
            <summary>查看官方封版原文对比 ({{ manual.officialContent.length }} 字)</summary>
            <pre class="st-cw-preview-item-body">{{ manual.officialContent }}</pre>
          </details>
          <div class="st-cw-toolbar-row" style="justify-content: flex-end;">
            <button
              v-if="manual.isOverridden"
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="handleResetManual(manual.id)"
            >
              🔄 恢复官方原版
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="cancelManualEditor"
            >
              取消
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
              @click="submitManualOverride"
            >
              保存自定义覆写
            </button>
          </div>
        </div>

        <!-- Read-only Collapsed Preview & Actions -->
        <template v-else>
          <details class="st-cw-official-preview">
            <summary>展开查看当前生效全文</summary>
            <pre class="st-cw-preview-item-body">{{ manual.content }}</pre>
          </details>

          <div class="st-cw-toolbar-row" style="justify-content: flex-end;">
            <button
              v-if="manual.isOverridden"
              type="button"
              class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
              @click="handleResetManual(manual.id)"
            >
              🔄 恢复官方原版
            </button>
            <button
              type="button"
              class="st-cw-btn st-cw-btn--sm"
              @click="openManualEditor(manual.id, manual.content)"
            >
              编辑 / 自定义覆写
            </button>
          </div>
        </template>
      </article>
    </div>
  </section>
</template>
