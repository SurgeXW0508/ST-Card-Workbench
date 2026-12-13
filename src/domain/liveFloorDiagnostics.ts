import type { HostChatMessage } from '@/types';
import { deepClone } from './diffEngine';
import type { ResolvedCardMvuState } from './mvuScaffold';
import {
  validateDataAgainstZodTree,
  type ZodValidationIssue,
} from './mvuZodParser';
import type { WorldInfoDryRunReport } from './worldInfoDryRun';

export interface LiveFloorSnapshot {
  floorIndex: number;
  name: string;
  isUser: boolean;
  isSystem: boolean;
  swipeId: number;
  swipeCount: number;
  messageText: string;
  updateVariableBlocks: string[];
  hasUpdateCommands: boolean;
  statData: Record<string, unknown> | null;
  displayData: Record<string, unknown> | null;
  deltaData: Record<string, unknown> | null;
  hasVariables: boolean;
}

export interface StatDataDiffEntry {
  path: string;
  kind: 'added' | 'removed' | 'changed';
  before: unknown;
  after: unknown;
  numericDelta?: number;
  summaryLine: string;
}

export interface LiveFloorAnalysis {
  floor: LiveFloorSnapshot | null;
  previousVarFloorIndex: number | null;
  varDiffs: StatDataDiffEntry[];
  schemaIssues: ZodValidationIssue[];
  anomalies: string[];
}

export interface LiveAuditionDiagnosticPackParams {
  cardName: string;
  avatar: string;
  chatId: string;
  isWorkbenchTest: boolean;
  analysis: LiveFloorAnalysis;
  dryRunReport?: WorldInfoDryRunReport | null;
  userNote?: string;
  maxChars?: number;
  /** Phase 5A: when true, disables diagnostic summary truncation */
  unlimited?: boolean;
}

const UPDATE_VAR_BLOCK_RE = /<UpdateVariable\b[^>]*>([\s\S]*?)<\/UpdateVariable>/gi;
function patchCommands(block: string): { changed: boolean; invalid: boolean } {
  let changed = false;
  let invalid = false;
  for (const match of block.matchAll(/<JSONPatch\b[^>]*>([\s\S]*?)<\/JSONPatch>/gi)) {
    try {
      const list: unknown = JSON.parse(match[1]);
      if (!Array.isArray(list) || !list.every(op => op && typeof op === 'object' &&
          (op.op === 'move' ? typeof op.from === 'string' && (typeof op.to === 'string' || typeof op.path === 'string') :
            ['replace', 'delta', 'insert', 'remove'].includes(op.op) && typeof op.path === 'string' &&
            (op.op === 'remove' || 'value' in op)))) invalid = true;
      else if (list.length) changed = true;
    } catch { invalid = true; }
  }
  return { changed, invalid };
}

const UPDATE_CMD_RE = /\b_\.(?:set|add|assign|remove|delete|push|unset)\s*\(/i;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isInternalMetaKey(key: string): boolean {
  return (
    key === '$meta' ||
    key === '__schema' ||
    key === '$__META_EXTENSIBLE__$' ||
    key.startsWith('$__') ||
    key.startsWith('__')
  );
}

/**
 * Extracts `<UpdateVariable>...</UpdateVariable>` blocks from a floor message.
 */
export function extractUpdateVariableBlocks(messageText: string): {
  blocks: string[];
  hasUpdateCommands: boolean;
} {
  if (!messageText) return { blocks: [], hasUpdateCommands: false };
  const blocks: string[] = [];
  let match: RegExpExecArray | null;
  UPDATE_VAR_BLOCK_RE.lastIndex = 0;
  while ((match = UPDATE_VAR_BLOCK_RE.exec(messageText)) !== null) {
    blocks.push(match[0].trim());
  }
  const hasUpdateCommands = blocks.some(b => /<JSONPatch\b/i.test(b) ? patchCommands(b).changed : UPDATE_CMD_RE.test(b));
  return { blocks, hasUpdateCommands };
}

/**
 * Produces deep-cloned read-only floor snapshots from SillyTavern `context.chat` (§2.3 item 1).
 * Reads active swipe variables from `chatMessage.variables?.[chatMessage.swipe_id ?? 0]`
 * without ever mutating the host `context.chat` array or message objects.
 */
export function extractHostFloorSnapshots(
  hostChat: readonly HostChatMessage[] | null | undefined,
): LiveFloorSnapshot[] {
  if (!Array.isArray(hostChat)) return [];
  const snapshots: LiveFloorSnapshot[] = [];

  for (let i = 0; i < hostChat.length; i++) {
    const raw = hostChat[i];
    if (!raw || typeof raw !== 'object') continue;
    const isSystem = Boolean(raw.is_system);
    const swipeId =
      typeof raw.swipe_id === 'number' && Number.isInteger(raw.swipe_id) && raw.swipe_id >= 0
        ? raw.swipe_id
        : 0;
    const swipeCount = Array.isArray(raw.swipes) && raw.swipes.length > 0 ? raw.swipes.length : 1;
    const messageText =
      typeof raw.mes === 'string'
        ? raw.mes
        : Array.isArray(raw.swipes) && typeof raw.swipes[swipeId] === 'string'
          ? raw.swipes[swipeId]
          : '';

    const rawVarsSlot = Array.isArray(raw.variables) ? raw.variables[swipeId] : undefined;
    const clonedVars = isPlainRecord(rawVarsSlot) ? deepClone(rawVarsSlot) : null;
    const statData = clonedVars && isPlainRecord(clonedVars.stat_data) ? clonedVars.stat_data : null;
    const displayData =
      clonedVars && isPlainRecord(clonedVars.display_data) ? clonedVars.display_data : null;
    const deltaData =
      clonedVars && isPlainRecord(clonedVars.delta_data) ? clonedVars.delta_data : null;

    const { blocks, hasUpdateCommands } = extractUpdateVariableBlocks(messageText);

    snapshots.push({
      floorIndex: i,
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : raw.is_user ? 'User' : 'AI',
      isUser: Boolean(raw.is_user),
      isSystem,
      swipeId,
      swipeCount,
      messageText,
      updateVariableBlocks: blocks,
      hasUpdateCommands,
      statData,
      displayData,
      deltaData,
      hasVariables: Boolean(statData || displayData),
    });
  }

  return snapshots;
}

function formatCompactValue(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'string') {
    const clipped = value.length > 48 ? `${value.slice(0, 48)}…` : value;
    return JSON.stringify(clipped);
  }
  const serialized = JSON.stringify(value);
  return serialized.length > 64 ? `${serialized.slice(0, 64)}…` : serialized;
}

function isDeepEqualClean(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, idx) => isDeepEqualClean(item, b[idx]));
  }
  if (isPlainRecord(a) && isPlainRecord(b)) {
    const keysA = Object.keys(a).filter((k) => !isInternalMetaKey(k));
    const keysB = Object.keys(b).filter((k) => !isInternalMetaKey(k));
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) => Object.prototype.hasOwnProperty.call(b, k) && isDeepEqualClean(a[k], b[k]));
  }
  return false;
}

/**
 * Recursively computes flat readable diffs between two floor `stat_data` snapshots,
 * ignoring internal metadata keys (`$meta`, `__schema`, `$__META_EXTENSIBLE__$`) (§2.3 item 1).
 */
export function computeStatDataDiff(
  prevStatData: Record<string, unknown> | null | undefined,
  currStatData: Record<string, unknown> | null | undefined,
): StatDataDiffEntry[] {
  const diffs: StatDataDiffEntry[] = [];

  const visit = (prevVal: unknown, currVal: unknown, prefix: string) => {
    if (isDeepEqualClean(prevVal, currVal)) return;

    if (isPlainRecord(prevVal) && isPlainRecord(currVal)) {
      const allKeys = Array.from(
        new Set([
          ...Object.keys(prevVal).filter((k) => !isInternalMetaKey(k)),
          ...Object.keys(currVal).filter((k) => !isInternalMetaKey(k)),
        ]),
      );
      for (const k of allKeys) {
        const nextPath = prefix ? `${prefix}.${k}` : k;
        const hasPrev = Object.prototype.hasOwnProperty.call(prevVal, k);
        const hasCurr = Object.prototype.hasOwnProperty.call(currVal, k);
        if (!hasPrev && hasCurr) {
          diffs.push({
            path: nextPath,
            kind: 'added',
            before: undefined,
            after: currVal[k],
            summaryLine: `${nextPath}: (新增) -> ${formatCompactValue(currVal[k])}`,
          });
        } else if (hasPrev && !hasCurr) {
          diffs.push({
            path: nextPath,
            kind: 'removed',
            before: prevVal[k],
            after: undefined,
            summaryLine: `${nextPath}: ${formatCompactValue(prevVal[k])} -> (已删除)`,
          });
        } else {
          visit(prevVal[k], currVal[k], nextPath);
        }
      }
      return;
    }

    if (prevVal === undefined && currVal !== undefined) {
      diffs.push({
        path: prefix || 'stat_data',
        kind: 'added',
        before: undefined,
        after: currVal,
        summaryLine: `${prefix || 'stat_data'}: (新增) -> ${formatCompactValue(currVal)}`,
      });
      return;
    }

    if (prevVal !== undefined && currVal === undefined) {
      diffs.push({
        path: prefix || 'stat_data',
        kind: 'removed',
        before: prevVal,
        after: undefined,
        summaryLine: `${prefix || 'stat_data'}: ${formatCompactValue(prevVal)} -> (已删除)`,
      });
      return;
    }

    const numericDelta =
      typeof prevVal === 'number' &&
      typeof currVal === 'number' &&
      Number.isFinite(prevVal) &&
      Number.isFinite(currVal)
        ? Number((currVal - prevVal).toFixed(4))
        : undefined;
    const deltaTag =
      numericDelta !== undefined
        ? ` (${numericDelta >= 0 ? '+' : ''}${numericDelta})`
        : '';

    diffs.push({
      path: prefix || 'stat_data',
      kind: 'changed',
      before: prevVal,
      after: currVal,
      numericDelta,
      summaryLine: `${prefix || 'stat_data'}: ${formatCompactValue(prevVal)} -> ${formatCompactValue(currVal)}${deltaTag}`,
    });
  };

  if (!prevStatData && currStatData) {
    visit({}, currStatData, '');
    return diffs;
  }
  if (prevStatData && !currStatData) {
    visit(prevStatData, {}, '');
    return diffs;
  }
  if (prevStatData && currStatData) {
    visit(prevStatData, currStatData, '');
  }
  return diffs;
}

/**
 * Picks the default floor to inspect: latest non-system AI floor, falling back to latest non-system floor.
 */
export function selectDefaultFloorIndex(floors: readonly LiveFloorSnapshot[]): number {
  const nonSystem = floors.filter((f) => !f.isSystem);
  if (nonSystem.length === 0) return -1;
  for (let i = nonSystem.length - 1; i >= 0; i--) {
    if (!nonSystem[i].isUser) return nonSystem[i].floorIndex;
  }
  return nonSystem[nonSystem.length - 1].floorIndex;
}

/**
 * Analyzes a selected chat floor: finds nearest prior floor with `stat_data`, computes recursive
 * Diff, runs MVU Zod Schema static validation, and flags common runtime anomalies (§1.2 item 4).
 */
export function analyzeLiveFloor(
  floors: readonly LiveFloorSnapshot[],
  targetFloorIndex: number,
  mvuState?: ResolvedCardMvuState | null,
): LiveFloorAnalysis {
  const floor = floors.find((f) => f.floorIndex === targetFloorIndex) ?? null;
  if (!floor) {
    return {
      floor: null,
      previousVarFloorIndex: null,
      varDiffs: [],
      schemaIssues: [],
      anomalies: [],
    };
  }

  let prevVarFloor: LiveFloorSnapshot | null = null;
  for (let i = floors.length - 1; i >= 0; i--) {
    const candidate = floors[i];
    if (candidate.floorIndex < floor.floorIndex && !candidate.isSystem && candidate.statData) {
      prevVarFloor = candidate;
      break;
    }
  }

  const varDiffs =
    floor.statData && prevVarFloor?.statData
      ? computeStatDataDiff(prevVarFloor.statData, floor.statData)
      : floor.statData && floor.floorIndex === 0
        ? computeStatDataDiff({}, floor.statData)
        : [];

  const schemaIssues =
    mvuState?.activeTree && floor.statData
      ? validateDataAgainstZodTree(mvuState.activeTree, floor.statData)
      : [];

  const anomalies: string[] = [];

  const incomplete = /<UpdateVariable\b/i.test(floor.messageText.replace(UPDATE_VAR_BLOCK_RE, ''));
  if (incomplete) anomalies.push('本楼 UpdateVariable 未闭合，请检查流式输出是否中断。');
  if (floor.updateVariableBlocks.some(b => patchCommands(b).invalid ||
      /<JSONPatch\b/i.test(b.replace(/<JSONPatch\b[^>]*>[\s\S]*?<\/JSONPatch>/gi, '')))) {
    anomalies.push('JSONPatch 格式异常，请核对数组、操作名及路径。');
  }
  if (floor.hasUpdateCommands) {
    if (!floor.statData) {
      anomalies.push(
        '本楼输出了 <UpdateVariable> 更新语句，但当前楼层未记录 stat_data（请检查 MVU 脚本是否已启用或需点击「重载脚本并刷新试演」）。',
      );
    } else if (prevVarFloor?.statData && varDiffs.length === 0) {
      anomalies.push(
        '本楼输出了 <UpdateVariable> 更新语句，但相对上一楼层 stat_data 未产生实际变化（请排查变量路径拼写、脚本语法或 Schema 范围回弹）。',
      );
    }
  } else if (!incomplete && !floor.updateVariableBlocks.length && !floor.isUser && floor.floorIndex > 0 && mvuState?.mode === 'mvu_zod') {
    anomalies.push('本楼 AI 回复未检测到 <UpdateVariable> 变量更新块（若设定要求每轮输出，请检查变量输出格式或旧版 D1 条目是否激活）。');
  }

  if (schemaIssues.length > 0) {
    for (const issue of schemaIssues.slice(0, 6)) {
      anomalies.push(`Schema 校验异常 (${issue.path}): ${issue.message}`);
    }
  }

  return {
    floor,
    previousVarFloorIndex: prevVarFloor?.floorIndex ?? null,
    varDiffs,
    schemaIssues,
    anomalies,
  };
}

/**
 * Formats a strictly character-budgeted diagnostic summary from live audition floor + World Info
 * dry-run results ready to insert/send into the authoring chat (§1.2 item 4 & §2.3 item 2).
 */
export const DEFAULT_DIAGNOSTICS_MAX_CHARS = 6000;

export function formatLiveAuditionDiagnosticsForChat(
  params: LiveAuditionDiagnosticPackParams,
): string {
  const isUnlimited =
    Boolean(params.unlimited) ||
    params.maxChars === 0 ||
    params.maxChars === Infinity;
  const maxChars = isUnlimited
    ? Number.POSITIVE_INFINITY
    : Math.max(600, params.maxChars ?? DEFAULT_DIAGNOSTICS_MAX_CHARS);
  const { analysis, dryRunReport } = params;
  const lines: string[] = [
    '我在实机试演现场抓取到以下运行诊断，请帮我定位原因并给出最小 `<cw_patch>` 修复提案：',
    `- 目标角色卡：${params.cardName || params.avatar}（${params.isWorkbenchTest ? '[Workbench_Test] 隔离试演' : `当前聊天：${params.chatId || '未知'}`}）`,
  ];

  if (analysis.floor) {
    const f = analysis.floor;
    lines.push(
      `- 检视楼层：第 #${f.floorIndex} 楼（${f.isUser ? '用户' : 'AI'} · ${f.name} · swipe ${f.swipeId + 1}/${f.swipeCount}）`,
    );

    if (f.updateVariableBlocks.length > 0) {
      const joined = f.updateVariableBlocks.join('\n').trim();
      const blockCap = isUnlimited ? Number.POSITIVE_INFINITY : Math.max(520, Math.floor(maxChars * 0.35));
      const clipped = joined.length > blockCap ? `${joined.slice(0, blockCap)}\n…(已截断)` : joined;
      lines.push('- 本楼 `<UpdateVariable>` 原文：');
      lines.push('```xml');
      lines.push(clipped);
      lines.push('```');
    } else {
      lines.push('- 本楼 `<UpdateVariable>`：未检测到变量更新块');
    }

    if (analysis.varDiffs.length > 0) {
      const baseLabel =
        analysis.previousVarFloorIndex !== null
          ? `对比第 #${analysis.previousVarFloorIndex} 楼`
          : '初始楼层状态';
      lines.push(`- 楼层变量变化 Diff（${baseLabel}，共 ${analysis.varDiffs.length} 项）：`);
      const diffLimit = isUnlimited ? analysis.varDiffs.length : 30;
      for (const d of analysis.varDiffs.slice(0, diffLimit)) {
        lines.push(`  * ${d.summaryLine}`);
      }
      if (analysis.varDiffs.length > diffLimit) {
        lines.push(`  * …其余 ${analysis.varDiffs.length - diffLimit} 项已省略`);
      }
    } else if (f.statData) {
      lines.push('- 楼层变量变化 Diff：相对上一有效楼层无变化');
    } else {
      lines.push('- 楼层变量快照：本楼无 `stat_data` 记录');
    }

    if (analysis.anomalies.length > 0) {
      lines.push('- 检测到的异常与 Schema 校验告警：');
      const anomalyLimit = isUnlimited ? analysis.anomalies.length : 16;
      for (const a of analysis.anomalies.slice(0, anomalyLimit)) {
        lines.push(`  * ${a}`);
      }
    }
  } else {
    lines.push('- 检视楼层：当前暂无可读取的聊天楼层');
  }

  if (dryRunReport) {
    const primaryHits = dryRunReport.primaryItems.filter((i) => i.activated);
    const primaryMissed = dryRunReport.primaryItems.filter((i) => i.status === 'inactive_green');
    const modeLabel =
      dryRunReport.sourceMode === 'custom_text'
        ? '纯只读本地模拟·模拟文本'
        : dryRunReport.isLiveHostCardMatched
          ? '纯只读本地干跑·实机楼层'
          : '纯只读本地主书模拟';
    lines.push(
      `- 最近一次世界书干跑摘要（${modeLabel}）：主书「${dryRunReport.primaryWorldbookName || '未绑定'}」命中 ${primaryHits.length} 条 / ${dryRunReport.primaryTotalChars} 字（宿主已挂载全局世界书 ${dryRunReport.mountedGlobalWorldbooks.length} 本${dryRunReport.chatBoundWorldbook ? `，聊天绑定书：${dryRunReport.chatBoundWorldbook}` : ''}）`,
    );
    const hitLimit = isUnlimited ? primaryHits.length : 20;
    if (primaryHits.length > 0) {
      const hitNames = primaryHits
        .slice(0, hitLimit)
        .map((i) => `[${i.slotBadge}] ${i.comment}(#${i.uid})`)
        .join('、');
      lines.push(`  * 主书命中：${hitNames}${primaryHits.length > hitLimit ? ` 等共 ${primaryHits.length} 条` : ''}`);
    }
    const missLimit = isUnlimited ? primaryMissed.length : 12;
    if (primaryMissed.length > 0) {
      const missNames = primaryMissed
        .slice(0, missLimit)
        .map((i) => `${i.comment}(#${i.uid})`)
        .join('、');
      lines.push(`  * 主书未命中绿灯：${missNames}${primaryMissed.length > missLimit ? ` 等共 ${primaryMissed.length} 条` : ''}`);
    }
  }

  if (params.userNote?.trim()) {
    const noteLimit = isUnlimited ? Number.POSITIVE_INFINITY : 600;
    lines.push(`- 作者补充说明：${params.userNote.trim().slice(0, noteLimit)}`);
  }

  const full = lines.join('\n');
  if (isUnlimited || full.length <= maxChars) return full;
  return `${full.slice(0, maxChars - 18)}\n…（诊断摘要已按上限裁剪）`;
}
