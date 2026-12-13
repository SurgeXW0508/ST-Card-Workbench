<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { BoundAssetState } from '@/types';
import type { WorkbenchStore } from '@/state/workbenchStore';
import { getCardTextField, getSortedWorldbookEntries } from '@/domain/cardCatalogBuilder';
import { activationMatrix, bookLanes, budgetByLight, orderProposals, traceBook, traceVariables } from '@/domain/worldbookTopology';

const props = defineProps<{ store: WorkbenchStore; asset: BoundAssetState }>();
const emit = defineEmits<{ (e: 'edit', uid: number): void; (e: 'diff'): void }>();
const lanes = computed(() => bookLanes(props.asset));
const budget = computed(() => budgetByLight(props.asset));
const selected = ref<number | null>(null);
const detail = computed(() => {
  const entries = getSortedWorldbookEntries(props.asset);
  const entry = entries.find(e => e.uid === selected.value);
  if (!entry) return null;
  const edges = traceBook(entries, { char: getCardTextField(props.asset.card, 'name'),
    user: props.store.getHostLiveContext()?.name1 || 'User' }, entry.uid);
  return { entry, paths: traceVariables(entry), edges };
});
const rows = shallowRef<Awaited<ReturnType<typeof activationMatrix>>>([]);
const busy = ref(false);
const note = ref('');
const neutralMode = ref(false);
let controller: AbortController | undefined;
function clear() {
  controller?.abort();
  controller = undefined;
  rows.value = [];
  selected.value = null;
  note.value = '';
  busy.value = false;
}
watch(() => props.asset, clear, { flush: 'sync' });
onBeforeUnmount(clear);

function reorder() {
  if (props.store.isWorldbookDraftDirty()) { note.value = '请先保存或取消当前条目草稿。'; return; }
  const ops = orderProposals(props.asset);
  if (!ops.length) { note.value = '当前排序已对齐。'; return; }
  const pending = props.store.stagingDiffItems.value.some(i =>
    i.status !== 'applied' && i.targetAvatar === props.asset.avatar && i.op.kind === 'worldbook_update' &&
    i.op.worldbookName === props.asset.primaryWorldbookName && i.op.fields.order !== undefined);
  if (pending) { note.value = '已有排序提案，请先审阅 Diff。'; return; }
  if (props.store.stageDiffItems(ops)) emit('diff');
}
async function run(neutral: boolean) {
  controller?.abort();
  const task = controller = new AbortController();
  busy.value = true;
  rows.value = [];
  note.value = '';
  neutralMode.value = neutral;
  try {
    const data = await activationMatrix({ asset: props.asset, context: props.store.getHostLiveContext(),
      cachedWorldInfoSettings: props.store.getCachedHostWorldInfoSettings() }, neutral, task.signal);
    if (!task.signal.aborted) rows.value = data;
  } catch (error) {
    if (!task.signal.aborted) note.value = String(error);
  } finally {
    if (!task.signal.aborted) busy.value = false;
  }
}
</script>

<template>
  <div class="st-cw-card">
    <strong>主书容量 · 已保存条目</strong>
    <div v-for="row in budget" :key="row.label" class="st-cw-card-desc">
      {{ row.label }} {{ row.count }} 条 · {{ row.chars }} 字 ({{ row.charShare }}%) · 约 {{ row.tokens }} Token ({{ row.tokenShare }}%)
    </div>
    <div class="st-cw-toolbar-row">
      <button class="st-cw-btn st-cw-btn--sm" :disabled="busy" @click="run(false)">全开场冷启动</button>
      <button class="st-cw-btn st-cw-btn--sm" :disabled="busy" @click="run(true)">中性句误触扫描</button>
      <button class="st-cw-btn st-cw-btn--sm" :disabled="store.isGenerating.value || store.isWritingAsset.value" @click="reorder">按槽位整十重排 → Diff</button>
    </div>
    <p class="st-cw-card-desc">按已保存内容模拟一次递归。估算包含全部互斥候选，比例按权重计算，不执行动态模板、计时、随机抽取或预算裁剪。</p>
    <p v-if="note || busy">{{ busy ? '正在逐条模拟…' : note }}</p>
    <div v-if="rows.length" class="st-cw-matrix">
      <table>
        <thead><tr><th>{{ neutralMode ? '日常句' : '开场' }}</th><th>估算 Token</th>
          <th v-for="i in rows[0].items" :key="i.uid" :title="i.title">#{{ i.uid }}</th>
        </tr></thead>
        <tbody><tr v-for="row in rows" :key="row.label">
          <th :title="row.text">{{ row.label }}</th><td>{{ row.tokens }}</td>
          <td v-for="i in row.items" :key="i.uid">
            <button :title="i.title + ' · ' + i.reason" class="st-cw-btn st-cw-btn--sm"
              :class="i.hit ? (neutralMode ? 'st-cw-btn--danger' : 'st-cw-btn--primary') : ''"
              @click="selected = i.uid; note = row.label + ' · ' + i.title + ' · ' + i.reason + ' ' + (i.odds ?? '')">
              {{ i.hit ? (neutralMode ? '疑似误触' : '命中') : '—' }}
            </button>
          </td>
        </tr></tbody>
      </table>
      <small v-if="!rows[0].items.length">当前没有启用的绿灯条目。</small>
    </div>
  </div>
  <div v-if="detail" class="st-cw-card">
    <div class="st-cw-toolbar-row">
      <strong>#{{ detail.entry.uid }} {{ detail.entry.comment }}</strong>
      <button class="st-cw-btn st-cw-btn--sm" @click="emit('edit', detail.entry.uid)">编辑条目</button>
    </div>
    <div class="st-cw-card-desc">变量引用 · {{ detail.paths.join('、') || '未发现' }}</div>
    <div class="st-cw-card-desc">上下游按字面主词追踪，未执行正则或副词条件。</div>
    <div v-if="!detail.edges.length">未发现关联条目</div>
    <button v-for="edge in detail.edges" :key="edge.from + ':' + edge.to" class="st-cw-btn st-cw-btn--sm"
      @click="selected = selected === edge.from ? edge.to : edge.from">
      #{{ edge.from }} → #{{ edge.to }} · {{ edge.key }} · {{ edge.blocked ? '已阻断' : '可能递归' }}
    </button>
  </div>
  <div class="st-cw-card">
    <div v-for="lane in lanes" :key="lane.position + ':' + lane.depth" class="st-cw-lane">
      <strong>{{ lane.position }} · {{ lane.label }}</strong>
      <div class="st-cw-toolbar-row">
        <span v-if="!lane.items.length" class="st-cw-card-desc">空</span>
        <button v-for="e in lane.items" :key="e.uid" class="st-cw-btn st-cw-btn--sm"
          :class="{ 'st-cw-btn--primary': selected === e.uid }" @click="selected = e.uid">
          {{ e.disable ? '停用' : e.constant ? '🔵' : '🟢' }} #{{ e.uid }} · {{ e.order }}
          <span v-if="/^\[mvu_(plot|update)\]/i.test(e.comment)" class="st-cw-badge">{{ /^\[mvu_plot\]/i.test(e.comment) ? '剧情' : '更新' }}</span>
          {{ e.comment || '未命名' }} {{ e.position === 7 ? e.outletName : '' }}
        </button>
      </div>
    </div>
  </div>
</template>
