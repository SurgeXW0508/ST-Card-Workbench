import type { BoundAssetState, RawWorldbookEntry, StagingDiffItem } from '@/types';
import { getSortedWorldbookEntries, getCardAlternateGreetings, getCardTextField } from './cardCatalogBuilder';
import { extractVariableReferencesFromText } from './mvuPathAuditor';
import { estimateTokens } from './promptAssembler';
import { parseTemplateHeader } from './templateDirectives';
import { generateSafeId } from './fingerprint';
import { expandScanNames, formatWorldInfoSlotBadge, matchesWorldKey, runWorldInfoDryRun, type RunWorldInfoDryRunParams,
  type ScanNames } from './worldInfoDryRun';

// Matches SillyTavern prompt injection order: ↑Char -> ↓Char -> ↑EM -> ↓EM -> ↑AN -> ↓AN -> @D(high->low) -> Outlet.
// Within positions 0..6, SillyTavern sorts descending then unshifts, so prompt order is ascending by `order`.
// Within position 7 (Outlet), SillyTavern pushes descending by `order`.
const PROMPT_SLOT_SEQUENCE = [0, 1, 5, 6, 2, 3, 4, 7] as const;

export function bookLanes(asset: BoundAssetState) {
  const all = getSortedWorldbookEntries(asset);
  const lanes = [];
  for (const position of PROMPT_SLOT_SEQUENCE) {
    const entries = all.filter(e => e.position === position);
    const depths = position === 4 && entries.length
      ? [...new Set(entries.map(e => e.depth ?? 4))].sort((a,b) => b - a) : [undefined];
    for (const depth of depths) {
      const items = entries.filter(e => depth === undefined || (e.depth ?? 4) === depth)
        .sort((a, b) => (position === 7 ? b.order - a.order : a.order - b.order) || a.uid - b.uid);
      lanes.push({ position, depth, items, label: depth === undefined && position === 4
        ? '@D 深度' : formatWorldInfoSlotBadge(position, depth) });
    }
  }
  return lanes;
}

export function budgetByLight(asset: BoundAssetState) {
  const entries = getSortedWorldbookEntries(asset).filter(e => !e.disable);
  const rows = [true, false].map(constant => {
    const bodies = entries.filter(e => !!e.constant === constant).map(e => parseTemplateHeader(e.content || '').body);
    return { label: constant ? '蓝灯常驻' : '绿灯候选', count: bodies.length,
      chars: bodies.reduce((a, b) => a + b.length, 0), tokens: bodies.reduce((a,b) => a + estimateTokens(b), 0) };
  });
  return rows.map(row => ({ ...row,
    charShare: Math.round(100 * row.chars / (rows[0].chars + rows[1].chars || 1)),
    tokenShare: Math.round(100 * row.tokens / (rows[0].tokens + rows[1].tokens || 1)) }));
}

export function orderProposals(asset: BoundAssetState): StagingDiffItem[] {
  const now = Date.now();
  const items: StagingDiffItem[] = [];
  for (const lane of bookLanes(asset)) {
    lane.items.forEach((entry, i) => {
      const order = lane.position === 7 ? (lane.items.length - i) * 10 : (i + 1) * 10;
      if (order === entry.order) return;
      items.push({ id: generateSafeId('order'), targetAvatar: asset.avatar,
        op: { kind: 'worldbook_update', worldbookName: asset.primaryWorldbookName, uid: entry.uid,
          fields: { order }, expectedBefore: { order: entry.order, position: entry.position,
            ...(entry.position === 4 ? { depth: entry.depth } : {}), comment: entry.comment } },
        summary: lane.label + ' · #' + entry.uid + ' ' + entry.comment + ' · ' + entry.order + ' → ' + order,
        status: 'pending', selected: true, createdAt: now, updatedAt: now });
    });
  }
  return items;
}

// Trace literal candidates only. Never execute user regexes while inspecting the graph.
export function traceBook(entries: RawWorldbookEntry[], names: ScanNames, focus?: number) {
  const bodies = entries.map(e => ({ e, body: expandScanNames(parseTemplateHeader(e.content || '').body, names) }));
  const edges: { from: number; to: number; key: string; blocked: boolean }[] = [];
  for (const { e: to } of bodies) {
    if (to.constant || to.disable || to.scanDepth === 0) continue;
    const keys = (to.key ?? []).filter(k => k.trim() && !k.trim().startsWith('/'));
    if (!keys.length) continue;
    for (const { e: from, body } of bodies) {
      if (focus !== undefined && from.uid !== focus && to.uid !== focus) continue;
      if (from.disable || from.uid === to.uid) continue;
      const key = keys.find(k => matchesWorldKey(body, k, to, names));
      if (key) edges.push({ from: from.uid, to: to.uid, key, blocked: !!(from.preventRecursion || to.excludeRecursion) });
    }
  }
  return edges;
}

export function traceVariables(entry: RawWorldbookEntry) {
  return extractVariableReferencesFromText(entry.content ?? '', { includeBareUpdateVariableOps: true }).map(r => r.path);
}

export async function activationMatrix(options: Omit<RunWorldInfoDryRunParams, 'sourceMode' | 'customText' | 'liveHostAvatar'>,
  neutral: boolean, signal?: AbortSignal) {
  const { card } = options.asset;
  const samples = neutral ? ['今天过得怎么样？', '我回来了。', '我们先坐下来喝杯水吧。', '好，明天见。']
    : [getCardTextField(card, 'first_mes'), ...getCardAlternateGreetings(card)];
  const rows = [];
  for (const [index, sample] of samples.entries()) {
    if (signal?.aborted) break;
    const report = await runWorldInfoDryRun({ ...options, sourceMode: 'custom_text', liveHostAvatar: null,
      customText: sample, singleMessage: true });
    rows.push({ label: neutral ? sample : index ? '备选 ' + index : '主开场',
      text: sample, tokens: report.estimatedTokens,
      items: report.primaryItems.filter(item => !item.disable && !item.constant)
        .map(i => ({ uid: i.uid, title: i.comment, hit: i.activated, reason: i.skipReason ||
          (i.status === 'activated_recursive' ? '递归 · ' : '') + i.matchedKeys.join('、'), odds: i.groupOdds?.join(' / ') })) });
    if (index % 6 === 5 && !signal?.aborted) await new Promise<void>(resolve => {
      const finish = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', finish);
        resolve();
      };
      const timer = setTimeout(finish, 0);
      signal?.addEventListener('abort', finish, { once: true });
    });
  }
  return rows;
}
