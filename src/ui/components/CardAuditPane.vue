<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { BoundAssetState, StandaloneWorldbookState } from '@/types';
import { inspectCard, inspectStandaloneWorldbook, type CardIssue } from '@/domain/cardAudit';
import { probeRegexes } from '@/domain/regexProbe';

const props = defineProps<{
  asset?: BoundAssetState | null;
  standaloneWorldbook?: StandaloneWorldbookState | null;
  user?: string;
}>();
const emit = defineEmits<{ (e: 'edit', uid: number): void }>();
const isStandalone = computed(() => Boolean(props.standaloneWorldbook && !props.asset));
const isExternalModified = computed(() =>
  Boolean(isStandalone.value ? props.standaloneWorldbook?.externalModified : props.asset?.externalModified),
);
const issues = shallowRef<CardIssue[]>([]);
const category = ref('');
const summary = ref('');
const running = ref(false);
const categories = computed(() => [...new Set(issues.value.map(i => i.category))]);
const shown = computed(() => issues.value.filter(i => !category.value || i.category === category.value));
let task: AbortController | null = null;
function cancel() {
  task?.abort();
  task = null;
  running.value = false;
  issues.value = [];
  summary.value = '';
  category.value = '';
}
watch(() => [props.asset, props.standaloneWorldbook] as const, cancel, { flush: 'sync' });
onBeforeUnmount(cancel);

async function run() {
  cancel();
  const controller = task = new AbortController();
  running.value = true;
  try {
    if (props.standaloneWorldbook && !props.asset) {
      const report = inspectStandaloneWorldbook(props.standaloneWorldbook, props.user);
      issues.value = report.issues;
      const probes = await probeRegexes(report.jobs, controller.signal);
      if (controller.signal.aborted) return;
      issues.value = [...report.issues, ...probes.map(p => ({ category: '正则耗时', ...p }))];
      summary.value = '独立世界书体检 · 正则样本 ' + report.jobs.length + ' 项 · 提示 ' + issues.value.length + ' 项';
      return;
    }
    if (!props.asset) return;
    const report = inspectCard(props.asset, props.user);
    issues.value = report.issues;
    const probes = await probeRegexes(report.jobs, controller.signal);
    if (controller.signal.aborted) return;
    issues.value = [...report.issues, ...probes.map(p => ({ category: '正则耗时', ...p }))];
    summary.value = (report.schemaAvailable ? '扫描变量引用 ' + report.pathCount + ' 处' : '无可用 Schema 或初始值，跳过路径比对') +
      ' · 正则样本 ' + report.jobs.length + ' 项 · 提示 ' + issues.value.length + ' 项';
  } catch (error) {
    if (!controller.signal.aborted) summary.value = '体检未完成：' + String(error);
  } finally {
    if (!controller.signal.aborted) running.value = false;
  }
}
</script>

<template>
  <div class="st-cw-card">
    <div class="st-cw-toolbar-row">
      <strong>{{ isStandalone ? '独立世界书体检' : '全卡体检' }}</strong>
      <button v-if="running" class="st-cw-btn" @click="cancel">取消检测</button>
      <button v-else class="st-cw-btn st-cw-btn--primary" @click="run">{{ summary ? '重新体检' : '开始体检' }}</button>
    </div>
    <p class="st-cw-card-desc">
      {{
        isStandalone
          ? '仅检查当前已载入的独立世界书（触发词、正则语法与耗时、模板指令、字面递归环路）。未保存草稿与待审提案不参与，不执行脚本，不调用模型。'
          : '仅检查当前已载入的卡和主书。未保存草稿与待审提案不参与。区间与正则耗时采用抽样，未执行卡内脚本，不调用模型。'
      }}
    </p>
    <div v-if="isExternalModified" class="st-cw-banner st-cw-banner--warn">外部资产已变化，请刷新后重测。</div>
    <span v-if="running">正在隔离检测正则，每条最多 1 秒…</span>
    <span v-else-if="summary">{{ summary }}</span>
    <div v-if="issues.length" class="st-cw-toolbar-row">
      <button v-for="c in ['', ...categories]" :key="c" class="st-cw-btn st-cw-btn--sm"
        :class="{ 'st-cw-btn--primary': category === c }" @click="category = c">{{ c || '全部' }}</button>
    </div>
  </div>
  <article v-for="(item,index) in shown" :key="index" class="st-cw-card">
    <div class="st-cw-toolbar-row">
      <span class="st-cw-badge st-cw-badge--warn">{{ item.category }}</span>
      <strong>{{ item.label }}</strong>
      <button v-if="item.uid !== undefined" class="st-cw-btn st-cw-btn--sm" @click="emit('edit', item.uid)">定位条目</button>
    </div>
    <div class="st-cw-card-desc">{{ item.problem }}</div>
  </article>
</template>
