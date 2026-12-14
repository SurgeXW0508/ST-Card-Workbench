<script setup lang="ts">
import type { AssetWriteOutcome } from '@/types';

withDefaults(
  defineProps<{
    outcome: AssetWriteOutcome | null;
    showNextSteps?: boolean;
  }>(),
  {
    showNextSteps: true,
  },
);

const emit = defineEmits<{
  (e: 'dismiss'): void;
  (e: 'open-preview'): void;
  (e: 'open-audition'): void;
  (e: 'open-snapshots'): void;
}>();
</script>

<template>
  <div v-if="outcome" class="st-cw-write-outcome">
    <div
      class="st-cw-banner"
      :class="
        outcome.status === 'ok'
          ? 'st-cw-banner--success'
          : outcome.status === 'conflict'
            ? 'st-cw-banner--warn'
            : 'st-cw-banner--danger'
      "
    >
      <div class="st-cw-write-outcome-body">
        <template v-if="outcome.status === 'ok'">
          <strong>
            ✅ 已写入 {{ outcome.appliedIds.length }} 项修改
            <template v-if="outcome.preWriteSnapshotId">（已自动留存写前快照，可随时回滚）</template>
          </strong>
        </template>
        <template v-else-if="outcome.status === 'conflict'">
          <strong>⚠️ 检测到 {{ outcome.conflicts.length }} 项基线冲突，已暂停写入。</strong>
        </template>
        <template v-else-if="outcome.status === 'snapshot_failed'">
          <strong>❌ 写前快照失败，已中止写入：</strong>{{ outcome.error }}
        </template>
        <template v-else-if="outcome.status === 'partial_failure'">
          <strong>⚠️ 部分写入失败：</strong>{{ outcome.error }}
        </template>
        <template v-else>
          <strong>❌ 写入失败：</strong>{{ outcome.error }}
        </template>
      </div>

      <div class="st-cw-toolbar-row">
        <template v-if="outcome.status === 'ok' && showNextSteps !== false">
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="emit('open-preview')"
          >
            👁️ 去预览
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm st-cw-btn--primary"
            @click="emit('open-audition')"
          >
            🧪 进入试演
          </button>
          <button
            type="button"
            class="st-cw-btn st-cw-btn--sm"
            @click="emit('open-snapshots')"
          >
            ⏪ 查看快照
          </button>
        </template>
        <button
          type="button"
          class="st-cw-btn st-cw-btn--sm st-cw-btn--ghost"
          aria-label="关闭结果提示"
          @click="emit('dismiss')"
        >
          ✕
        </button>
      </div>
    </div>
  </div>
</template>
