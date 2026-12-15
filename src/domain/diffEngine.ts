import type {
  CardScriptPatchFields,
  DepthPromptMetaPatch,
  EditableCardField,
  NormalizedCardScript,
  OpConflictItem,
  PatchOperation,
  RawCharacterCard,
  RawWorldbookData,
  RawWorldbookEntry,
  RegexScriptData,
  StagingDiffItem,
  TextEditSpec,
} from '@/types';
import {
  getCardAlternateGreetings,
  getCardScopedRegexes,
  getCardTags,
  getCardTextField,
} from './cardCatalogBuilder';
import {
  createStandardCardScriptNode,
  deleteScriptNodeFromTree,
  extractEditableTavernHelperState,
  findScriptNodeInTree,
  getTopLevelScriptIds,
  normalizeCardScriptsReadOnly,
  reorderTopLevelScriptsInTree,
  updateScriptNodeInTree,
  type EditableTavernHelperState,
} from './cardScriptsNormalizer';
import { computeFingerprint, stableStringify } from './fingerprint';
import {
  allocateNextWorldbookUid,
  createDefaultRegexScript,
  createDefaultWorldbookEntry,
  parseHostRegexString,
  splitWorldbookKeywords,
} from './worldbookDefaults';

export const DEFAULT_UNSET_SENTINEL = '__@@UNSET@@__';

// --- Anti-Lazy-Abbreviation Diff Shrink Warning (§3.1 item 5) ---

export const SHRINK_WARNING_MIN_BEFORE_CHARS = 200;
export const SHRINK_WARNING_RATIO = 0.65;

export interface DiffShrinkWarningInfo {
  isShrunk: boolean;
  beforeChars: number;
  afterChars: number;
  ratioPercent: number;
}

/**
 * Flags long-text updates (`before.length >= 200`) whose resulting text shrinks below 65%
 * of the original length so creators catch lazy LLM abbreviations before applying to disk.
 */
export function computeDiffShrinkWarning(before: string, after: string): DiffShrinkWarningInfo {
  const beforeChars = before.length;
  const afterChars = after.length;
  if (beforeChars < SHRINK_WARNING_MIN_BEFORE_CHARS) {
    return {
      isShrunk: false,
      beforeChars,
      afterChars,
      ratioPercent: beforeChars > 0 ? Math.round((afterChars / beforeChars) * 100) : 100,
    };
  }
  const ratio = afterChars / beforeChars;
  return {
    isShrunk: ratio < SHRINK_WARNING_RATIO,
    beforeChars,
    afterChars,
    ratioPercent: Math.round(ratio * 100),
  };
}

function parseTagsString(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,，\n]/)) {
    const t = part.trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

// --- Lightweight Paragraph + Inline Character Diff ---

export interface InlineDiffSegment {
  type: 'equal' | 'del' | 'ins';
  text: string;
}

export interface ParagraphDiffLine {
  type: 'equal' | 'del' | 'ins' | 'modified';
  beforeText?: string;
  afterText?: string;
  segments?: InlineDiffSegment[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function deepClone<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Computes inline character-level diff between two changed lines.
 * Trims common prefix/suffix first and bounds DP matrix size for predictable speed.
 */
export function computeInlineCharDiff(before: string, after: string): InlineDiffSegment[] {
  if (before === after) {
    return before ? [{ type: 'equal', text: before }] : [];
  }

  let prefixLen = 0;
  const minLen = Math.min(before.length, after.length);
  while (prefixLen < minLen && before[prefixLen] === after[prefixLen]) {
    prefixLen++;
  }

  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    before[before.length - 1 - suffixLen] === after[after.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const prefix = before.slice(0, prefixLen);
  const suffix = suffixLen > 0 ? before.slice(before.length - suffixLen) : '';
  const midBefore = before.slice(prefixLen, before.length - suffixLen);
  const midAfter = after.slice(prefixLen, after.length - suffixLen);

  const segments: InlineDiffSegment[] = [];
  if (prefix) segments.push({ type: 'equal', text: prefix });

  if (!midBefore && !midAfter) {
    // nothing in middle
  } else if (!midBefore) {
    segments.push({ type: 'ins', text: midAfter });
  } else if (!midAfter) {
    segments.push({ type: 'del', text: midBefore });
  } else if (midBefore.length * midAfter.length <= 80_000) {
    // Bounded LCS over characters (UTF-16 code units are fine for CJK BMP + ASCII; use Array.from for surrogate safety)
    const a = Array.from(midBefore);
    const b = Array.from(midAfter);
    const n = a.length;
    const m = b.length;

    if (n * m <= 80_000) {
      const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          if (a[i] === b[j]) {
            dp[i][j] = dp[i + 1][j + 1] + 1;
          } else {
            dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
          }
        }
      }

      const midSegs: InlineDiffSegment[] = [];
      const pushSeg = (type: InlineDiffSegment['type'], ch: string) => {
        const last = midSegs[midSegs.length - 1];
        if (last && last.type === type) {
          last.text += ch;
        } else {
          midSegs.push({ type, text: ch });
        }
      };

      let i = 0;
      let j = 0;
      while (i < n && j < m) {
        if (a[i] === b[j]) {
          pushSeg('equal', a[i]);
          i++;
          j++;
        } else if (dp[i + 1][j] >= dp[i][j + 1]) {
          pushSeg('del', a[i]);
          i++;
        } else {
          pushSeg('ins', b[j]);
          j++;
        }
      }
      while (i < n) pushSeg('del', a[i++]);
      while (j < m) pushSeg('ins', b[j++]);

      segments.push(...midSegs);
    } else {
      segments.push({ type: 'del', text: midBefore });
      segments.push({ type: 'ins', text: midAfter });
    }
  } else {
    segments.push({ type: 'del', text: midBefore });
    segments.push({ type: 'ins', text: midAfter });
  }

  if (suffix) segments.push({ type: 'equal', text: suffix });
  return segments;
}

/**
 * Paragraph/line-level diff with inline character highlights for modified paragraphs.
 * Pure TypeScript, zero external dependencies, bounded complexity.
 */
export function computeParagraphDiff(before: string, after: string): ParagraphDiffLine[] {
  const aLines = before === '' ? [] : before.split('\n');
  const bLines = after === '' ? [] : after.split('\n');

  if (aLines.length === 0 && bLines.length === 0) {
    return [];
  }

  let prefix = 0;
  const minLen = Math.min(aLines.length, bLines.length);
  while (prefix < minLen && aLines[prefix] === bLines[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    aLines[aLines.length - 1 - suffix] === bLines[bLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const out: ParagraphDiffLine[] = [];
  for (let i = 0; i < prefix; i++) {
    out.push({ type: 'equal', beforeText: aLines[i], afterText: bLines[i] });
  }

  const midA = aLines.slice(prefix, aLines.length - suffix);
  const midB = bLines.slice(prefix, bLines.length - suffix);

  const rawOps: Array<{ type: 'equal' | 'del' | 'ins'; text: string }> = [];

  if (midA.length * midB.length <= 40_000) {
    const n = midA.length;
    const m = midB.length;
    const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        if (midA[i] === midB[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        rawOps.push({ type: 'equal', text: midA[i] });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        rawOps.push({ type: 'del', text: midA[i] });
        i++;
      } else {
        rawOps.push({ type: 'ins', text: midB[j] });
        j++;
      }
    }
    while (i < n) rawOps.push({ type: 'del', text: midA[i++] });
    while (j < m) rawOps.push({ type: 'ins', text: midB[j++] });
  } else {
    for (const line of midA) rawOps.push({ type: 'del', text: line });
    for (const line of midB) rawOps.push({ type: 'ins', text: line });
  }

  // Pair contiguous del+ins runs into modified lines with inline char diff
  let idx = 0;
  while (idx < rawOps.length) {
    if (rawOps[idx].type === 'equal') {
      out.push({ type: 'equal', beforeText: rawOps[idx].text, afterText: rawOps[idx].text });
      idx++;
      continue;
    }

    const dels: string[] = [];
    const ins: string[] = [];
    while (idx < rawOps.length && rawOps[idx].type !== 'equal') {
      if (rawOps[idx].type === 'del') dels.push(rawOps[idx].text);
      else ins.push(rawOps[idx].text);
      idx++;
    }

    const pairCount = Math.min(dels.length, ins.length);
    for (let k = 0; k < pairCount; k++) {
      out.push({
        type: 'modified',
        beforeText: dels[k],
        afterText: ins[k],
        segments: computeInlineCharDiff(dels[k], ins[k]),
      });
    }
    for (let k = pairCount; k < dels.length; k++) {
      out.push({ type: 'del', beforeText: dels[k] });
    }
    for (let k = pairCount; k < ins.length; k++) {
      out.push({ type: 'ins', afterText: ins[k] });
    }
  }

  for (let i = aLines.length - suffix; i < aLines.length; i++) {
    out.push({ type: 'equal', beforeText: aLines[i], afterText: aLines[i] });
  }

  return out;
}

// --- Text Edit Resolution (Full or Unique Anchor) ---

export type TextEditApplyResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

export function applyTextEdit(original: string, edit: TextEditSpec): TextEditApplyResult {
  if (edit.mode === 'full') {
    return { ok: true, value: edit.value };
  }

  const find = edit.find;
  if (!find) {
    return { ok: false, error: '局部替换锚点（find）不能为空' };
  }

  const firstIndex = original.indexOf(find);
  if (firstIndex === -1) {
    return { ok: false, error: '局部替换锚点未在原文中命中' };
  }

  const secondIndex = original.indexOf(find, firstIndex + 1);
  if (secondIndex !== -1) {
    return { ok: false, error: '局部替换锚点在原文中命中多处，无法唯一定位' };
  }

  const value =
    original.slice(0, firstIndex) +
    edit.replace +
    original.slice(firstIndex + find.length);

  return { ok: true, value };
}

// --- Worldbook Entry Lookup Helper ---

export function findWorldbookEntryKey(
  worldbook: RawWorldbookData | null,
  uid: number,
): string | null {
  if (!worldbook?.entries || typeof worldbook.entries !== 'object') {
    return null;
  }
  const directKey = String(uid);
  const direct = worldbook.entries[directKey];
  if (direct && typeof direct === 'object' && direct.uid === uid) {
    return directKey;
  }
  for (const [k, entry] of Object.entries(worldbook.entries)) {
    if (entry && typeof entry === 'object' && entry.uid === uid) {
      return k;
    }
  }
  return null;
}

export function isWorldbookOperation(
  op: PatchOperation,
): op is Extract<PatchOperation, { kind: 'worldbook_add' | 'worldbook_update' | 'worldbook_delete' }> {
  return (
    op.kind === 'worldbook_add' ||
    op.kind === 'worldbook_update' ||
    op.kind === 'worldbook_delete'
  );
}

/**
 * Computes a deterministic full-field fingerprint for a Worldbook entry covering all effective
 * content, strategy, keyword, position, depth, role, order, recursion, probability, and timing fields.
 * Used as the baseline guard for `worldbook_delete` (Stage 7.0 P1-A).
 */
export function computeWorldbookDeleteEntryFingerprint(entry: RawWorldbookEntry): string {
  return computeFingerprint({
    comment: entry.comment ?? '',
    content: entry.content ?? '',
    constant: Boolean(entry.constant),
    vectorized: Boolean(entry.vectorized),
    selective: Boolean(entry.selective),
    selectiveLogic: entry.selectiveLogic ?? 0,
    key: Array.isArray(entry.key) ? entry.key : [],
    keysecondary: Array.isArray(entry.keysecondary) ? entry.keysecondary : [],
    position: entry.position ?? 0,
    depth: entry.depth ?? 4,
    role: entry.role ?? 0,
    order: entry.order ?? 100,
    disable: Boolean(entry.disable),
    ignoreBudget: Boolean(entry.ignoreBudget),
    addMemo: entry.addMemo ?? true,
    excludeRecursion: Boolean(entry.excludeRecursion),
    preventRecursion: Boolean(entry.preventRecursion),
    delayUntilRecursion: entry.delayUntilRecursion ?? false,
    probability: entry.probability ?? 100,
    useProbability: entry.useProbability ?? true,
    scanDepth: entry.scanDepth ?? null,
    outletName: entry.outletName ?? '',
    group: entry.group ?? '',
    groupOverride: Boolean(entry.groupOverride),
    groupWeight: entry.groupWeight ?? 100,
    caseSensitive: entry.caseSensitive ?? null,
    matchWholeWords: entry.matchWholeWords ?? null,
    useGroupScoring: entry.useGroupScoring ?? null,
    automationId: entry.automationId ?? '',
    sticky: entry.sticky ?? null,
    cooldown: entry.cooldown ?? null,
    delay: entry.delay ?? null,
    triggers: Array.isArray(entry.triggers) ? entry.triggers : [],
    matchPersonaDescription: Boolean(entry.matchPersonaDescription),
    matchCharacterDescription: Boolean(entry.matchCharacterDescription),
    matchCharacterPersonality: Boolean(entry.matchCharacterPersonality),
    matchCharacterDepthPrompt: Boolean(entry.matchCharacterDepthPrompt),
    matchScenario: Boolean(entry.matchScenario),
    matchCreatorNotes: Boolean(entry.matchCreatorNotes),
  });
}

/**
 * Returns true ONLY when `item` belongs to the exact same character card and (for worldbook ops)
 * the exact same worldbook identity as `asset`, and has no `pendingBinding`.
 * Stage 7.0 P1-A: rebaseline MUST NEVER hijack `targetAvatar`, `targetScope`, or `worldbookName`.
 */
export function canRebaselineDiffItemAgainstCard(
  item: StagingDiffItem,
  asset: { avatar: string; primaryWorldbookName: string; primaryWorldbookStatus?: string },
): { ok: true } | { ok: false; reason: string } {
  if (item.targetScope === 'standalone_worldbook') {
    return { ok: false, reason: '该提案归属独立世界书作用域，禁止重核到角色卡目标。' };
  }
  const expectedAvatar = typeof item.targetAvatar === 'string' ? item.targetAvatar.trim() : '';
  const actualAvatar = asset.avatar.trim();
  if (expectedAvatar && actualAvatar && expectedAvatar !== actualAvatar) {
    return {
      ok: false,
      reason: `目标角色卡身份不符：该提案原归属「${expectedAvatar}」，当前卡为「${actualAvatar}」，禁止重核改写归属。`,
    };
  }
  const op = item.op;
  const actualWb = asset.primaryWorldbookName.trim();
  if (op.kind === 'worldbook_add') {
    if (op.pendingBinding) {
      return { ok: false, reason: '该提案存在未确认的新建绑定状态，请先刷新并核对原世界书。' };
    }
    if (op.worldbookName === undefined || op.worldbookName.trim() !== actualWb) {
      const expected = op.worldbookName === undefined ? '未知目标' : op.worldbookName || '未绑定';
      return {
        ok: false,
        reason: `目标世界书身份不符：该提案原针对「${expected}」，当前主世界书为「${actualWb || '未绑定'}」，禁止重核换书。`,
      };
    }
    if (actualWb && asset.primaryWorldbookStatus === 'missing') {
      return { ok: false, reason: `目标世界书「${actualWb}」缺失，无法重核基线。` };
    }
  } else if (op.kind === 'worldbook_update' || op.kind === 'worldbook_delete') {
    const expectedWb = typeof op.worldbookName === 'string' ? op.worldbookName.trim() : '';
    if (!expectedWb || expectedWb !== actualWb) {
      return {
        ok: false,
        reason: `目标世界书身份不符：该提案原针对「${expectedWb || '未知世界书'}」，当前主世界书为「${actualWb || '未绑定'}」，禁止重核换书。`,
      };
    }
    if (asset.primaryWorldbookStatus && asset.primaryWorldbookStatus !== 'loaded') {
      return { ok: false, reason: `目标世界书「${actualWb}」不可用，无法重核基线。` };
    }
  }
  return { ok: true };
}

// --- Op-Level Conflict Evaluation ---

function previewValue(value: unknown, maxLen = 120): string {
  const str = typeof value === 'string' ? value : stableStringify(value);
  if (str.length <= maxLen) return str;
  return `${str.slice(0, maxLen)}…`;
}

export function depthPromptBaseline(card: RawCharacterCard): Required<DepthPromptMetaPatch> {
  const current = card.data?.extensions?.depth_prompt;
  return { depth: current?.depth ?? 4, role: current?.role ?? 'system' };
}

function resolveFreshWorldbookName(
  freshCard: RawCharacterCard,
  explicitName?: string,
): string {
  if (typeof explicitName === 'string') {
    return explicitName.trim();
  }
  const raw = freshCard.data?.extensions?.world;
  return typeof raw === 'string' ? raw.trim() : '';
}

function resolveFreshAvatar(
  freshCard: RawCharacterCard,
  explicitAvatar?: string,
): string {
  if (typeof explicitAvatar === 'string' && explicitAvatar.trim()) {
    return explicitAvatar.trim();
  }
  return typeof freshCard.avatar === 'string' ? freshCard.avatar.trim() : '';
}

export function evaluateSingleOpAgainstFresh(
  item: StagingDiffItem,
  freshCard: RawCharacterCard,
  freshWorldbook: RawWorldbookData | null,
  freshWorldbookName?: string,
  freshAvatar?: string,
  unlockedScriptIds?: ReadonlySet<string>,
): OpConflictItem | null {
  const { op } = item;
  if (item.targetScope === 'standalone_worldbook') {
    return {
      diffId: item.id,
      summary: item.summary,
      reason: '目标作用域不匹配：该提案归属独立世界书，禁止写入角色卡（不可强制覆盖）',
      expectedValue: 'standalone_worldbook',
      actualValue: 'character_card',
      nonOverridable: true,
      conflictKind: 'identity',
    };
  }
  const actualAvatar = resolveFreshAvatar(freshCard, freshAvatar);
  const expectedAvatar = typeof item.targetAvatar === 'string' ? item.targetAvatar.trim() : '';
  if (expectedAvatar && (!actualAvatar || expectedAvatar !== actualAvatar)) {
    return {
      diffId: item.id,
      summary: item.summary,
      reason: `目标角色卡不匹配：该提案原归属「${expectedAvatar}」，当前绑定卡为「${actualAvatar || '未绑定'}」（禁止跨卡落盘）`,
      expectedValue: expectedAvatar,
      actualValue: actualAvatar || '未绑定',
      nonOverridable: true,
      conflictKind: 'identity',
    };
  }

  const actualWorldbookName = resolveFreshWorldbookName(freshCard, freshWorldbookName);

  switch (op.kind) {
    case 'card_field_update': {
      if (op.field === 'depth_prompt' && op.depthPromptMeta) {
        const actual = depthPromptBaseline(freshCard);
        for (const key of ['depth', 'role'] as const) {
          if (op.depthPromptMeta[key] !== undefined && op.expectedDepthPromptMeta?.[key] !== actual[key]) {
            return {
              diffId: item.id,
              summary: item.summary,
              reason: '深度提示词的 ' + key + ' 已变化或缺少基线，请核对后再应用',
              expectedValue: String(op.expectedDepthPromptMeta?.[key] ?? '未知'),
              actualValue: String(actual[key]),
            };
          }
        }
      }
      const actual = getCardTextField(freshCard, op.field);
      if (actual !== op.expectedBefore) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `角色卡字段「${op.field}」已在外部被修改`,
          expectedValue: previewValue(op.expectedBefore),
          actualValue: previewValue(actual),
        };
      }
      const editPreview = applyTextEdit(actual, op.edit);
      if (!editPreview.ok) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `字段「${op.field}」${editPreview.error}`,
          expectedValue: op.edit.mode === 'anchor' ? previewValue(op.edit.find) : undefined,
          actualValue: previewValue(actual),
        };
      }
      if (op.field === 'name' && !editPreview.value.trim()) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: '角色名称（name）不能为空（否则酒馆角色列表会隐藏该角色卡）',
        };
      }
      return null;
    }

    case 'greeting_set_main': {
      const actual = getCardTextField(freshCard, 'first_mes');
      if (actual !== op.expectedBefore) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: '主开场白（first_mes）已在外部被修改',
          expectedValue: previewValue(op.expectedBefore),
          actualValue: previewValue(actual),
        };
      }
      if (op.edit.mode === 'anchor') {
        const res = applyTextEdit(actual, op.edit);
        if (!res.ok) {
          return {
            diffId: item.id,
            summary: item.summary,
            reason: `主开场白${res.error}`,
            expectedValue: previewValue(op.edit.find),
            actualValue: previewValue(actual),
          };
        }
      }
      return null;
    }

    case 'greeting_add':
      return null;

    case 'greeting_update': {
      const alts = getCardAlternateGreetings(freshCard);
      if (op.index < 0 || op.index >= alts.length) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `额外开场白 #${op.index} 已不存在（当前共 ${alts.length} 条）`,
          expectedValue: previewValue(op.expectedBefore),
          actualValue: '（不存在）',
        };
      }
      const actual = alts[op.index];
      if (actual !== op.expectedBefore) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `额外开场白 #${op.index} 内容已在外部被修改或发生序号漂移`,
          expectedValue: previewValue(op.expectedBefore),
          actualValue: previewValue(actual),
        };
      }
      if (op.edit.mode === 'anchor') {
        const res = applyTextEdit(actual, op.edit);
        if (!res.ok) {
          return {
            diffId: item.id,
            summary: item.summary,
            reason: `额外开场白 #${op.index} ${res.error}`,
            expectedValue: previewValue(op.edit.find),
            actualValue: previewValue(actual),
          };
        }
      }
      return null;
    }

    case 'greeting_delete': {
      const alts = getCardAlternateGreetings(freshCard);
      if (op.index < 0 || op.index >= alts.length) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的额外开场白 #${op.index} 已不存在（当前共 ${alts.length} 条）`,
          expectedValue: previewValue(op.expectedBefore),
          actualValue: '（不存在）',
        };
      }
      const actual = alts[op.index];
      if (actual !== op.expectedBefore) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的额外开场白 #${op.index} 已变化或发生序号漂移`,
          expectedValue: previewValue(op.expectedBefore),
          actualValue: previewValue(actual),
        };
      }
      return null;
    }

    case 'worldbook_add': {
      if (op.pendingBinding) {
        return {
          diffId: item.id,
          summary: item.summary,
          pendingBinding: op.pendingBinding,
          reason: '请核对已请求创建的「' + op.pendingBinding.name + '」，在资产页绑定原书后刷新。内容有变化时请人工核对并移除旧提案，避免重复新增。',
          nonOverridable: true,
          conflictKind: 'pending_binding',
        };
      }
      if (op.worldbookName === undefined || op.worldbookName.trim() !== actualWorldbookName) {
        const expected = op.worldbookName === undefined ? '旧提案，目标未知' : op.worldbookName || '未绑定';
        return {
          diffId: item.id,
          summary: item.summary,
          reason: '主世界书目标不匹配：原为「' + expected + '」，当前为「' + (actualWorldbookName || '未绑定') + '」（禁止跨书写入）',
          expectedValue: expected,
          actualValue: actualWorldbookName || '未绑定',
          nonOverridable: true,
          conflictKind: 'identity',
        };
      }
      if (actualWorldbookName && !freshWorldbook) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: '主世界书文件缺失，无法新增条目',
          nonOverridable: true,
          conflictKind: 'missing',
        };
      }
      return null;
    }

    case 'worldbook_update': {
      const expectedWb = typeof op.worldbookName === 'string' ? op.worldbookName.trim() : '';
      if (!expectedWb || expectedWb !== actualWorldbookName) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `目标主世界书不匹配：该提案原针对「${expectedWb || '目标未知'}」，当前主世界书为「${actualWorldbookName || '未绑定'}」（禁止凭相同 uid 误写他书）`,
          expectedValue: expectedWb || '（目标未知）',
          actualValue: actualWorldbookName || '（未绑定）',
          nonOverridable: true,
          conflictKind: 'identity',
        };
      }
      if (!freshWorldbook) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: '当前角色卡未绑定可用主世界书，无法更新条目',
          nonOverridable: true,
          conflictKind: 'missing',
        };
      }
      const key = findWorldbookEntryKey(freshWorldbook, op.uid);
      if (!key) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `世界书条目 uid=${op.uid} 已在外部被删除`,
          nonOverridable: true,
          conflictKind: 'missing',
        };
      }
      const entry = freshWorldbook.entries[key];
      for (const [field, expectedVal] of Object.entries(op.expectedBefore)) {
        const actualVal = entry[field];
        if (stableStringify(actualVal) !== stableStringify(expectedVal)) {
          return {
            diffId: item.id,
            summary: item.summary,
            reason: `世界书条目 uid=${op.uid} 的字段「${field}」已在外部被修改`,
            expectedValue: previewValue(expectedVal),
            actualValue: previewValue(actualVal),
            conflictKind: 'content',
          };
        }
      }
      if (op.contentEdit?.mode === 'anchor') {
        const res = applyTextEdit(entry.content ?? '', op.contentEdit);
        if (!res.ok) {
          return {
            diffId: item.id,
            summary: item.summary,
            reason: `世界书条目 uid=${op.uid} 正文${res.error}`,
            expectedValue: previewValue(op.contentEdit.find),
            actualValue: previewValue(entry.content ?? ''),
            conflictKind: 'content',
          };
        }
      }
      return null;
    }

    case 'worldbook_delete': {
      const expectedWb = typeof op.worldbookName === 'string' ? op.worldbookName.trim() : '';
      if (!expectedWb || expectedWb !== actualWorldbookName) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `目标主世界书不匹配：该删除提案原针对「${expectedWb || '目标未知'}」，当前主世界书为「${actualWorldbookName || '未绑定'}」（禁止跨书误删）`,
          expectedValue: expectedWb || '（目标未知）',
          actualValue: actualWorldbookName || '（未绑定）',
          nonOverridable: true,
          conflictKind: 'identity',
        };
      }
      if (!freshWorldbook) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: '当前角色卡未绑定可用主世界书，无法删除条目',
          nonOverridable: true,
          conflictKind: 'missing',
        };
      }
      const key = findWorldbookEntryKey(freshWorldbook, op.uid);
      if (!key) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的世界书条目 uid=${op.uid} 已不存在`,
          nonOverridable: true,
          conflictKind: 'missing',
        };
      }
      const entry = freshWorldbook.entries[key];
      if (op.expectedBefore.comment !== undefined && entry.comment !== op.expectedBefore.comment) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的世界书条目 uid=${op.uid} 标题已在外部被修改`,
          expectedValue: previewValue(op.expectedBefore.comment),
          actualValue: previewValue(entry.comment),
          conflictKind: 'content',
        };
      }
      if (op.expectedBefore.content !== undefined && entry.content !== op.expectedBefore.content) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的世界书条目 uid=${op.uid} 正文已在外部被修改`,
          expectedValue: previewValue(op.expectedBefore.content),
          actualValue: previewValue(entry.content),
          conflictKind: 'content',
        };
      }
      if (op.expectedBefore.entryFingerprint) {
        const actualFp = computeWorldbookDeleteEntryFingerprint(entry);
        if (actualFp !== op.expectedBefore.entryFingerprint) {
          return {
            diffId: item.id,
            summary: item.summary,
            reason: `待删除的世界书条目 uid=${op.uid} 的配置或触发规则已在外部被修改（如关键词/常驻策略/位置/深度/角色/顺序）`,
            expectedValue: op.expectedBefore.entryFingerprint.slice(0, 12),
            actualValue: actualFp.slice(0, 12),
            conflictKind: 'content',
          };
        }
      }
      return null;
    }

    case 'regex_add': {
      if (!parseHostRegexString(op.script.findRegex)) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `新增正则「${op.script.scriptName}」的查找表达式无法被宿主正则引擎解析`,
        };
      }
      return null;
    }

    case 'regex_update': {
      const regexes = getCardScopedRegexes(freshCard);
      const target = regexes.find((r) => r.id === op.id);
      if (!target) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `局部正则 id="${op.id}" 已在外部被删除`,
        };
      }
      if (op.patch.findRegex !== undefined && !parseHostRegexString(op.patch.findRegex)) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `局部正则 id="${op.id}" 的新查找表达式无法被宿主正则引擎解析`,
        };
      }
      for (const [field, expectedVal] of Object.entries(op.expectedBefore)) {
        const actualVal = target[field];
        if (stableStringify(actualVal) !== stableStringify(expectedVal)) {
          return {
            diffId: item.id,
            summary: item.summary,
            reason: `局部正则 id="${op.id}" 的字段「${field}」已在外部被修改`,
            expectedValue: previewValue(expectedVal),
            actualValue: previewValue(actualVal),
          };
        }
      }
      return null;
    }

    case 'regex_delete': {
      const regexes = getCardScopedRegexes(freshCard);
      const target = regexes.find((r) => r.id === op.id);
      if (!target) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的局部正则 id="${op.id}" 已不存在`,
        };
      }
      if (
        op.expectedBefore.scriptName !== undefined &&
        target.scriptName !== op.expectedBefore.scriptName
      ) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的局部正则 id="${op.id}" 名称已在外部被修改`,
          expectedValue: previewValue(op.expectedBefore.scriptName),
          actualValue: previewValue(target.scriptName),
        };
      }
      if (
        op.expectedBefore.findRegex !== undefined &&
        target.findRegex !== op.expectedBefore.findRegex
      ) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的局部正则 id="${op.id}" 表达式已在外部被修改`,
          expectedValue: previewValue(op.expectedBefore.findRegex),
          actualValue: previewValue(target.findRegex),
        };
      }
      return null;
    }

    case 'card_script_add': {
      if (!op.script.name?.trim()) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: '新增卡内脚本必须包含非空名称',
        };
      }
      return null;
    }

    case 'card_script_update': {
      const scriptsInfo = normalizeCardScriptsReadOnly(freshCard);
      const target = scriptsInfo.scripts.find((s) => s.id === op.id);
      if (!target) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `卡内脚本 id="${op.id}" 已在外部被删除`,
        };
      }
      if (target.isProtectedLarge && !unlockedScriptIds?.has(op.id)) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `受保护大脚本「${target.name}」(id="${op.id}") 处于只读锁定态（${target.protectedReason ?? '超出阈值'}），请先在当前会话手动解锁后再落盘`,
          nonOverridable: true,
          conflictKind: 'locked_script',
        };
      }
      if (op.expectedBefore.name !== undefined && target.name !== op.expectedBefore.name) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `卡内脚本 id="${op.id}" 的名称已在外部被修改`,
          expectedValue: previewValue(op.expectedBefore.name),
          actualValue: previewValue(target.name),
        };
      }
      if (op.expectedBefore.enabled !== undefined && target.enabled !== op.expectedBefore.enabled) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `卡内脚本 id="${op.id}" 的启用状态已在外部被修改`,
          expectedValue: previewValue(op.expectedBefore.enabled),
          actualValue: previewValue(target.enabled),
        };
      }
      if (op.expectedBefore.info !== undefined && (target.info ?? '') !== op.expectedBefore.info) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `卡内脚本 id="${op.id}" 的备注信息已在外部被修改`,
          expectedValue: previewValue(op.expectedBefore.info),
          actualValue: previewValue(target.info ?? ''),
        };
      }
      if (op.expectedBefore.content !== undefined && target.content !== op.expectedBefore.content) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `卡内脚本「${target.name}」(id="${op.id}") 的正文代码已在外部被修改`,
          expectedValue: previewValue(op.expectedBefore.content),
          actualValue: previewValue(target.content),
        };
      }
      if (op.contentEdit?.mode === 'anchor') {
        const res = applyTextEdit(target.content, op.contentEdit);
        if (!res.ok) {
          return {
            diffId: item.id,
            summary: item.summary,
            reason: `卡内脚本 id="${op.id}" 正文${res.error}`,
            expectedValue: previewValue(op.contentEdit.find),
            actualValue: previewValue(target.content),
          };
        }
      }
      return null;
    }

    case 'card_script_delete': {
      const scriptsInfo = normalizeCardScriptsReadOnly(freshCard);
      const target = scriptsInfo.scripts.find((s) => s.id === op.id);
      if (!target) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的卡内脚本 id="${op.id}" 已不存在`,
        };
      }
      if (target.isProtectedLarge && !unlockedScriptIds?.has(op.id)) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `受保护大脚本「${target.name}」(id="${op.id}") 处于只读锁定态，请先在当前会话手动解锁后再删除`,
          nonOverridable: true,
          conflictKind: 'locked_script',
        };
      }
      if (op.expectedBefore.name !== undefined && target.name !== op.expectedBefore.name) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的卡内脚本 id="${op.id}" 名称已在外部被修改`,
          expectedValue: previewValue(op.expectedBefore.name),
          actualValue: previewValue(target.name),
        };
      }
      if (op.expectedBefore.content !== undefined && target.content !== op.expectedBefore.content) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的卡内脚本 id="${op.id}" 正文已在外部被修改`,
          expectedValue: previewValue(op.expectedBefore.content),
          actualValue: previewValue(target.content),
        };
      }
      return null;
    }

    case 'card_script_reorder': {
      const editable = extractEditableTavernHelperState(freshCard);
      const actualIds = getTopLevelScriptIds(editable.rawTree);
      if (stableStringify(actualIds) !== stableStringify(op.expectedBeforeIds)) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: '卡内脚本顺序或列表已在外部发生变化',
          expectedValue: previewValue(op.expectedBeforeIds),
          actualValue: previewValue(actualIds),
        };
      }
      return null;
    }

    case 'card_variables_patch': {
      const editable = extractEditableTavernHelperState(freshCard);
      for (const [k, expectedVal] of Object.entries(op.expectedBefore)) {
        const actualVal = editable.variables[k];
        if (stableStringify(actualVal) !== stableStringify(expectedVal)) {
          return {
            diffId: item.id,
            summary: item.summary,
            reason: `卡级初始变量键「${k}」已在外部被修改`,
            expectedValue: previewValue(expectedVal),
            actualValue: previewValue(actualVal),
          };
        }
      }
      return null;
    }
  }
}

export function evaluateOpsAgainstFresh(
  items: readonly StagingDiffItem[],
  freshCard: RawCharacterCard,
  freshWorldbook: RawWorldbookData | null,
  freshWorldbookName?: string,
  freshAvatar?: string,
  unlockedScriptIds?: ReadonlySet<string>,
): OpConflictItem[] {
  const conflicts: OpConflictItem[] = [];
  for (const item of items) {
    const conflict = evaluateSingleOpAgainstFresh(
      item,
      freshCard,
      freshWorldbook,
      freshWorldbookName,
      freshAvatar,
      unlockedScriptIds,
    );
    if (conflict) {
      conflicts.push(conflict);
    }
  }
  return conflicts;
}

/**
 * Phase 7B (§4.1): Strict standalone-worldbook op evaluation (zero card assumptions).
 * Enforces `targetScope === 'standalone_worldbook'`, exact `worldbookName` identity lock,
 * worldbook-only op types, dirty-field update baselines, and full-field delete fingerprints.
 */
export function canRebaselineDiffItemAgainstStandaloneWorldbook(
  item: StagingDiffItem,
  worldbookName: string,
): boolean {
  if (!worldbookName.trim()) return false;
  if (item.targetScope !== 'standalone_worldbook') return false;
  if (item.targetAvatar) return false;
  const op = item.op;
  if (!isWorldbookOperation(op)) return false;
  if (op.kind === 'worldbook_add' && op.pendingBinding) return false;
  return Boolean(op.worldbookName && op.worldbookName === worldbookName);
}

export function evaluateSingleOpAgainstStandaloneWorldbook(
  item: StagingDiffItem,
  freshWorldbook: RawWorldbookData | null,
  freshWorldbookName: string,
): OpConflictItem | null {
  const { op } = item;

  if (!isWorldbookOperation(op)) {
    return {
      diffId: item.id,
      summary: item.summary,
      reason: `独立世界书模式不允许执行非世界书操作（${op.kind}）`,
      nonOverridable: true,
      conflictKind: 'invalid',
    };
  }

  if (item.targetScope !== 'standalone_worldbook' || item.targetAvatar) {
    return {
      diffId: item.id,
      summary: item.summary,
      reason: '该提案属于角色卡作用域，不能直接写入独立世界书',
      nonOverridable: true,
      conflictKind: 'identity',
    };
  }

  if (!freshWorldbook || !freshWorldbookName) {
    return {
      diffId: item.id,
      summary: item.summary,
      reason: '当前会话尚未加载目标独立世界书',
      nonOverridable: true,
      conflictKind: 'missing',
    };
  }

  if (!op.worldbookName) {
    return {
      diffId: item.id,
      summary: item.summary,
      reason: '该独立世界书提案缺少目标书名，无法确认写入归属',
      nonOverridable: true,
      conflictKind: 'identity',
    };
  }

  if (op.worldbookName !== freshWorldbookName) {
    return {
      diffId: item.id,
      summary: item.summary,
      reason: `提案原目标独立世界书为「${op.worldbookName}」，但当前会话绑定的是「${freshWorldbookName}」（跨书写入已严格禁止）`,
      expectedValue: op.worldbookName,
      actualValue: freshWorldbookName,
      nonOverridable: true,
      conflictKind: 'identity',
    };
  }

  switch (op.kind) {
    case 'worldbook_add': {
      if (op.pendingBinding) {
        return {
          diffId: item.id,
          summary: item.summary,
          pendingBinding: op.pendingBinding,
          reason: `该新增提案处于待确认绑定态（「${op.pendingBinding.name}」），禁止重复写入`,
          nonOverridable: true,
          conflictKind: 'pending_binding',
        };
      }
      return null;
    }

    case 'worldbook_update': {
      const key = findWorldbookEntryKey(freshWorldbook, op.uid);
      if (!key) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `世界书条目 uid=${op.uid} 已在外部被删除`,
          nonOverridable: true,
          conflictKind: 'missing',
        };
      }
      const entry = freshWorldbook.entries[key];
      for (const [field, expectedVal] of Object.entries(op.expectedBefore)) {
        const actualVal = entry[field];
        if (stableStringify(actualVal) !== stableStringify(expectedVal)) {
          return {
            diffId: item.id,
            summary: item.summary,
            reason: `独立世界书「${freshWorldbookName}」条目 uid=${op.uid} 的字段「${field}」已在外部被修改`,
            expectedValue: previewValue(expectedVal),
            actualValue: previewValue(actualVal),
            conflictKind: 'content',
          };
        }
      }
      if (op.contentEdit && op.contentEdit.mode === 'anchor') {
        const testApply = applyTextEdit(entry.content ?? '', op.contentEdit);
        if (!testApply.ok) {
          return {
            diffId: item.id,
            summary: item.summary,
            reason: `独立世界书「${freshWorldbookName}」条目 uid=${op.uid} 正文锚点匹配失败：${testApply.error}`,
            conflictKind: 'content',
          };
        }
      }
      return null;
    }

    case 'worldbook_delete': {
      const key = findWorldbookEntryKey(freshWorldbook, op.uid);
      if (!key) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的世界书条目 uid=${op.uid} 已不存在`,
          nonOverridable: true,
          conflictKind: 'missing',
        };
      }
      const entry = freshWorldbook.entries[key];
      if (op.expectedBefore.comment !== undefined && entry.comment !== op.expectedBefore.comment) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的独立世界书条目 uid=${op.uid} 标题已在外部被修改`,
          expectedValue: previewValue(op.expectedBefore.comment),
          actualValue: previewValue(entry.comment),
          conflictKind: 'content',
        };
      }
      if (op.expectedBefore.content !== undefined && entry.content !== op.expectedBefore.content) {
        return {
          diffId: item.id,
          summary: item.summary,
          reason: `待删除的独立世界书条目 uid=${op.uid} 正文已在外部被修改`,
          expectedValue: previewValue(op.expectedBefore.content),
          actualValue: previewValue(entry.content),
          conflictKind: 'content',
        };
      }
      if (op.expectedBefore.entryFingerprint) {
        const actualFp = computeWorldbookDeleteEntryFingerprint(entry);
        if (actualFp !== op.expectedBefore.entryFingerprint) {
          return {
            diffId: item.id,
            summary: item.summary,
            reason: `待删除的独立世界书条目 uid=${op.uid} 的配置或触发规则已在外部被修改（如关键词/常驻策略/位置/深度/角色/顺序）`,
            expectedValue: op.expectedBefore.entryFingerprint.slice(0, 12),
            actualValue: actualFp.slice(0, 12),
            conflictKind: 'content',
          };
        }
      }
      return null;
    }
  }
}

export function evaluateOpsAgainstStandaloneWorldbook(
  items: readonly StagingDiffItem[],
  freshWorldbook: RawWorldbookData | null,
  freshWorldbookName: string,
): OpConflictItem[] {
  const conflicts: OpConflictItem[] = [];
  for (const item of items) {
    const conflict = evaluateSingleOpAgainstStandaloneWorldbook(
      item,
      freshWorldbook,
      freshWorldbookName,
    );
    if (conflict) conflicts.push(conflict);
  }
  return conflicts;
}

export function applyWorldbookOpsToFresh(
  items: readonly StagingDiffItem[],
  freshWorldbook: RawWorldbookData,
):
  | { ok: true; nextWorldbook: RawWorldbookData; changed: boolean; appliedIds: string[] }
  | { ok: false; error: string; diffId?: string } {
  // Deep clone preserves ALL top-level unknown worldbook metadata & untouched entries/fields verbatim
  const nextWorldbook = deepClone(freshWorldbook);
  if (!nextWorldbook.entries || typeof nextWorldbook.entries !== 'object') {
    nextWorldbook.entries = {};
  }

  let changed = false;
  const appliedIds: string[] = [];

  for (const item of items) {
    const { op } = item;
    switch (op.kind) {
      case 'worldbook_add': {
        const newUid = allocateNextWorldbookUid(nextWorldbook);
        const created = createDefaultWorldbookEntry(newUid, op.fields);
        nextWorldbook.entries[String(newUid)] = created;
        changed = true;
        appliedIds.push(item.id);
        break;
      }

      case 'worldbook_update': {
        const key = findWorldbookEntryKey(nextWorldbook, op.uid);
        if (!key) {
          return { ok: false, error: `目标世界书条目 uid=${op.uid} 不存在`, diffId: item.id };
        }
        const entry = nextWorldbook.entries[key];
        for (const [k, v] of Object.entries(op.fields)) {
          if (k === 'uid') continue;
          entry[k] = deepClone(v);
        }
        if (op.contentEdit) {
          const edited = applyTextEdit(entry.content ?? '', op.contentEdit);
          if (!edited.ok) {
            return {
              ok: false,
              error: `世界书条目 uid=${op.uid} 正文应用失败：${edited.error}`,
              diffId: item.id,
            };
          }
          entry.content = edited.value;
        }
        changed = true;
        appliedIds.push(item.id);
        break;
      }

      case 'worldbook_delete': {
        const key = findWorldbookEntryKey(nextWorldbook, op.uid);
        if (!key) {
          return { ok: false, error: `待删除的世界书条目 uid=${op.uid} 不存在`, diffId: item.id };
        }
        delete nextWorldbook.entries[key];
        changed = true;
        appliedIds.push(item.id);
        break;
      }

      default:
        return {
          ok: false,
          error: `独立世界书事务拒绝非世界书操作：${op.kind}`,
          diffId: item.id,
        };
    }
  }

  return { ok: true, nextWorldbook, changed, appliedIds };
}

// --- Lossless Application on Fresh Data ---

export interface ApplyOpsOutcome {
  ok: true;
  nextCard: RawCharacterCard;
  nextWorldbook: RawWorldbookData | null;
  cardChanged: boolean;
  worldbookChanged: boolean;
  tavernHelperChanged: boolean;
  cardOpIds: string[];
  worldbookOpIds: string[];
  /** Optional preliminary unset payload for Array->Object or non-object->object type flips */
  preUnsetPayload: Record<string, unknown> | null;
  characterMergePayload: Record<string, unknown> | null;
}

export type ApplyOpsResult =
  | ApplyOpsOutcome
  | { ok: false; error: string; diffId?: string };

/**
 * Applies a batch of operations losslessly on top of freshly read card & worldbook data:
 * - Untouched card fields, unknown V3 fields, legacy fields, and untouched scripts/variables are NEVER lost.
 * - Card script & variable writes normalize into standard `{ scripts, variables }`, emitting
 *   `preUnsetPayload` for `Array -> Object` type flips (`entries_array`), `UNSET_VALUE` for legacy
 *   `TavernHelper_*` keys and deleted variable keys, while preserving untouched script metadata
 *   (`button`, `data`, `export_with`, folder `icon`/`color`).
 * - Untouched worldbook entries and unknown entry fields are preserved verbatim.
 * - Greeting edits execute in deterministic order: update -> delete (descending index) -> add.
 * - New worldbook UIDs are allocated as `max(fresh uids) + 1`.
 */
export function applyOpsToFresh(
  avatar: string,
  items: readonly StagingDiffItem[],
  freshCard: RawCharacterCard,
  freshWorldbook: RawWorldbookData | null,
  unsetSentinel = DEFAULT_UNSET_SENTINEL,
): ApplyOpsResult {
  const nextCard = deepClone(freshCard);
  if (!nextCard.data || typeof nextCard.data !== 'object') {
    nextCard.data = {};
  }
  if (!nextCard.data.extensions || typeof nextCard.data.extensions !== 'object') {
    nextCard.data.extensions = {};
  }

  const nextWorldbook = freshWorldbook ? deepClone(freshWorldbook) : null;
  if (nextWorldbook && (!nextWorldbook.entries || typeof nextWorldbook.entries !== 'object')) {
    nextWorldbook.entries = {};
  }

  const touchedCardFields = new Set<
    EditableCardField | 'first_mes' | 'alternate_greetings' | 'regex_scripts' | 'tavern_helper'
  >();
  const cardOpIds: string[] = [];
  const worldbookOpIds: string[] = [];

  // Lazily extract editable tavern_helper state ONLY when a script/variable op actually runs
  let thState: EditableTavernHelperState | null = null;
  const ensureThState = (): EditableTavernHelperState => {
    if (!thState) {
      thState = extractEditableTavernHelperState(freshCard);
    }
    return thState;
  };

  // Partition greeting ops so they run in exact spec order: update -> delete desc -> add
  const greetingUpdates: Array<{ id: string; op: Extract<PatchOperation, { kind: 'greeting_update' }> }> = [];
  const greetingDeletes: Array<{ id: string; op: Extract<PatchOperation, { kind: 'greeting_delete' }> }> = [];
  const greetingAdds: Array<{ id: string; op: Extract<PatchOperation, { kind: 'greeting_add' }> }> = [];

  for (const item of items) {
    const { op } = item;
    if (op.kind === 'greeting_update') {
      greetingUpdates.push({ id: item.id, op });
      cardOpIds.push(item.id);
      continue;
    }
    if (op.kind === 'greeting_delete') {
      greetingDeletes.push({ id: item.id, op });
      cardOpIds.push(item.id);
      continue;
    }
    if (op.kind === 'greeting_add') {
      greetingAdds.push({ id: item.id, op });
      cardOpIds.push(item.id);
      continue;
    }

    switch (op.kind) {
      case 'card_field_update': {
        const current = getCardTextField(nextCard, op.field);
        const edited = applyTextEdit(current, op.edit);
        if (!edited.ok) {
          return { ok: false, error: `字段「${op.field}」应用失败：${edited.error}`, diffId: item.id };
        }
        if (op.field === 'name' && !edited.value.trim()) {
          return { ok: false, error: '角色名称（name）不能为空，已阻止落盘以避免酒馆隐藏该角色卡', diffId: item.id };
        }
        if (op.field === 'tags') {
          const parsedTags = parseTagsString(edited.value);
          nextCard.tags = [...parsedTags];
          nextCard.data.tags = [...parsedTags];
        } else if (op.field === 'depth_prompt') {
          const prevDp = isPlainObject(nextCard.data.extensions.depth_prompt)
            ? deepClone(nextCard.data.extensions.depth_prompt as Record<string, unknown>)
            : {};
          nextCard.data.extensions.depth_prompt = {
            ...prevDp,
            prompt: edited.value,
            depth:
              op.depthPromptMeta?.depth !== undefined
                ? op.depthPromptMeta.depth
                : typeof prevDp.depth === 'number'
                  ? prevDp.depth
                  : 4,
            role:
              op.depthPromptMeta?.role !== undefined
                ? op.depthPromptMeta.role
                : typeof prevDp.role === 'string' && prevDp.role
                  ? prevDp.role
                  : 'system',
          };
        } else {
          nextCard.data[op.field] = edited.value;
          if (op.field === 'name') {
            nextCard.name = edited.value;
          } else if (op.field === 'description') {
            nextCard.description = edited.value;
          } else if (op.field === 'personality') {
            nextCard.personality = edited.value;
          } else if (op.field === 'scenario') {
            nextCard.scenario = edited.value;
          } else if (op.field === 'mes_example') {
            nextCard.mes_example = edited.value;
          } else if (op.field === 'creator_notes') {
            nextCard.creatorcomment = edited.value;
          }
        }
        touchedCardFields.add(op.field);
        cardOpIds.push(item.id);
        break;
      }

      case 'greeting_set_main': {
        const current = getCardTextField(nextCard, 'first_mes');
        const edited = applyTextEdit(current, op.edit);
        if (!edited.ok) {
          return { ok: false, error: `主开场白应用失败：${edited.error}`, diffId: item.id };
        }
        nextCard.first_mes = edited.value;
        nextCard.data.first_mes = edited.value;
        touchedCardFields.add('first_mes');
        cardOpIds.push(item.id);
        break;
      }

      case 'worldbook_add': {
        if (!nextWorldbook) {
          return { ok: false, error: '未绑定可用主世界书，无法新增条目', diffId: item.id };
        }
        const newUid = allocateNextWorldbookUid(nextWorldbook);
        const created = createDefaultWorldbookEntry(newUid, op.fields);
        nextWorldbook.entries[String(newUid)] = created;
        worldbookOpIds.push(item.id);
        break;
      }

      case 'worldbook_update': {
        if (!nextWorldbook) {
          return { ok: false, error: '未绑定可用主世界书，无法更新条目', diffId: item.id };
        }
        const key = findWorldbookEntryKey(nextWorldbook, op.uid);
        if (!key) {
          return { ok: false, error: `世界书条目 uid=${op.uid} 不存在`, diffId: item.id };
        }
        const target = nextWorldbook.entries[key];
        const merged: RawWorldbookEntry = { ...target };

        for (const [field, val] of Object.entries(op.fields)) {
          if (field === 'uid') continue;
          if (val !== undefined) {
            merged[field] = deepClone(val);
          }
        }

        if (op.contentEdit) {
          const edited = applyTextEdit(merged.content ?? '', op.contentEdit);
          if (!edited.ok) {
            return {
              ok: false,
              error: `世界书条目 uid=${op.uid} 正文应用失败：${edited.error}`,
              diffId: item.id,
            };
          }
          merged.content = edited.value;
        }

        nextWorldbook.entries[key] = merged;
        worldbookOpIds.push(item.id);
        break;
      }

      case 'worldbook_delete': {
        if (!nextWorldbook) {
          return { ok: false, error: '未绑定可用主世界书，无法删除条目', diffId: item.id };
        }
        const key = findWorldbookEntryKey(nextWorldbook, op.uid);
        if (!key) {
          return { ok: false, error: `世界书条目 uid=${op.uid} 不存在`, diffId: item.id };
        }
        delete nextWorldbook.entries[key];
        worldbookOpIds.push(item.id);
        break;
      }

      case 'regex_add': {
        if (!parseHostRegexString(op.script.findRegex)) {
          return { ok: false, error: `新增正则「${op.script.scriptName}」表达式无效`, diffId: item.id };
        }
        const list = [...getCardScopedRegexes(nextCard)];
        list.push(createDefaultRegexScript(op.script));
        nextCard.data.extensions.regex_scripts = list;
        touchedCardFields.add('regex_scripts');
        cardOpIds.push(item.id);
        break;
      }

      case 'regex_update': {
        const list = [...getCardScopedRegexes(nextCard)];
        const idx = list.findIndex((r) => r.id === op.id);
        if (idx === -1) {
          return { ok: false, error: `局部正则 id="${op.id}" 不存在`, diffId: item.id };
        }
        if (op.patch.findRegex !== undefined && !parseHostRegexString(op.patch.findRegex)) {
          return { ok: false, error: `局部正则 id="${op.id}" 新表达式无效`, diffId: item.id };
        }
        const updated: RegexScriptData = { ...list[idx] };
        for (const [k, v] of Object.entries(op.patch)) {
          if (k === 'id') continue;
          if (v !== undefined) {
            updated[k] = deepClone(v);
          }
        }
        list[idx] = updated;
        nextCard.data.extensions.regex_scripts = list;
        touchedCardFields.add('regex_scripts');
        cardOpIds.push(item.id);
        break;
      }

      case 'regex_delete': {
        const list = [...getCardScopedRegexes(nextCard)];
        const idx = list.findIndex((r) => r.id === op.id);
        if (idx === -1) {
          return { ok: false, error: `局部正则 id="${op.id}" 不存在`, diffId: item.id };
        }
        list.splice(idx, 1);
        nextCard.data.extensions.regex_scripts = list;
        touchedCardFields.add('regex_scripts');
        cardOpIds.push(item.id);
        break;
      }

      case 'card_script_add': {
        const state = ensureThState();
        const node = createStandardCardScriptNode(op.script);
        if (typeof op.insertIndex === 'number' && Number.isInteger(op.insertIndex)) {
          const pos = Math.max(0, Math.min(state.rawTree.length, op.insertIndex));
          state.rawTree.splice(pos, 0, node);
        } else {
          state.rawTree.push(node);
        }
        touchedCardFields.add('tavern_helper');
        cardOpIds.push(item.id);
        break;
      }

      case 'card_script_update': {
        const state = ensureThState();
        const target = findScriptNodeInTree(state.rawTree, op.id);
        if (!target) {
          return { ok: false, error: `卡内脚本 id="${op.id}" 不存在`, diffId: item.id };
        }
        const effectivePatch: CardScriptPatchFields = { ...op.patch };
        if (op.contentEdit) {
          const edited = applyTextEdit(typeof target.content === 'string' ? target.content : '', op.contentEdit);
          if (!edited.ok) {
            return {
              ok: false,
              error: `卡内脚本 id="${op.id}" 正文应用失败：${edited.error}`,
              diffId: item.id,
            };
          }
          effectivePatch.content = edited.value;
        }
        updateScriptNodeInTree(state.rawTree, op.id, effectivePatch);
        touchedCardFields.add('tavern_helper');
        cardOpIds.push(item.id);
        break;
      }

      case 'card_script_delete': {
        const state = ensureThState();
        const removed = deleteScriptNodeFromTree(state.rawTree, op.id);
        if (!removed) {
          return { ok: false, error: `卡内脚本 id="${op.id}" 不存在`, diffId: item.id };
        }
        touchedCardFields.add('tavern_helper');
        cardOpIds.push(item.id);
        break;
      }

      case 'card_script_reorder': {
        const state = ensureThState();
        const ok = reorderTopLevelScriptsInTree(state.rawTree, op.orderedIds);
        if (!ok) {
          return { ok: false, error: '重排卡内脚本顺序失败', diffId: item.id };
        }
        touchedCardFields.add('tavern_helper');
        cardOpIds.push(item.id);
        break;
      }

      case 'card_variables_patch': {
        const state = ensureThState();
        for (const key of op.unsetKeys) {
          delete state.variables[key];
        }
        for (const [k, v] of Object.entries(op.set)) {
          state.variables[k] = deepClone(v);
        }
        touchedCardFields.add('tavern_helper');
        cardOpIds.push(item.id);
        break;
      }
    }
  }

  // Apply greeting ops in spec order: update -> delete desc -> add
  if (greetingUpdates.length > 0 || greetingDeletes.length > 0 || greetingAdds.length > 0) {
    const alts = [...getCardAlternateGreetings(nextCard)];

    for (const { id, op } of greetingUpdates) {
      if (op.index < 0 || op.index >= alts.length) {
        return { ok: false, error: `额外开场白 #${op.index} 越界`, diffId: id };
      }
      const edited = applyTextEdit(alts[op.index], op.edit);
      if (!edited.ok) {
        return { ok: false, error: `额外开场白 #${op.index} 应用失败：${edited.error}`, diffId: id };
      }
      alts[op.index] = edited.value;
    }

    const sortedDeletes = [...greetingDeletes].sort((a, b) => b.op.index - a.op.index);
    const deletedIndices = new Set<number>();
    for (const { id, op } of sortedDeletes) {
      if (deletedIndices.has(op.index)) continue;
      if (op.index < 0 || op.index >= alts.length) {
        return { ok: false, error: `待删除额外开场白 #${op.index} 越界`, diffId: id };
      }
      alts.splice(op.index, 1);
      deletedIndices.add(op.index);
    }

    for (const { op } of greetingAdds) {
      if (typeof op.insertIndex === 'number' && Number.isInteger(op.insertIndex)) {
        const pos = Math.max(0, Math.min(alts.length, op.insertIndex));
        alts.splice(pos, 0, op.value);
      } else {
        alts.push(op.value);
      }
    }

    nextCard.data.alternate_greetings = alts;
    touchedCardFields.add('alternate_greetings');
  }

  // Construct minimal lossless /api/characters/merge-attributes payload
  let characterMergePayload: Record<string, unknown> | null = null;
  let preUnsetPayload: Record<string, unknown> | null = null;
  const tavernHelperChanged = touchedCardFields.has('tavern_helper') && thState !== null;

  if (touchedCardFields.size > 0) {
    const payload: Record<string, unknown> = { avatar };
    const dataPatch: Record<string, unknown> = {};
    const extPatch: Record<string, unknown> = {};

    if (touchedCardFields.has('name')) {
      const val = getCardTextField(nextCard, 'name');
      payload.name = val;
      dataPatch.name = val;
    }
    if (touchedCardFields.has('description')) {
      const val = getCardTextField(nextCard, 'description');
      payload.description = val;
      dataPatch.description = val;
    }
    if (touchedCardFields.has('personality')) {
      const val = getCardTextField(nextCard, 'personality');
      payload.personality = val;
      dataPatch.personality = val;
    }
    if (touchedCardFields.has('scenario')) {
      const val = getCardTextField(nextCard, 'scenario');
      payload.scenario = val;
      dataPatch.scenario = val;
    }
    if (touchedCardFields.has('mes_example')) {
      const val = getCardTextField(nextCard, 'mes_example');
      payload.mes_example = val;
      dataPatch.mes_example = val;
    }
    if (touchedCardFields.has('system_prompt')) {
      dataPatch.system_prompt = getCardTextField(nextCard, 'system_prompt');
    }
    if (touchedCardFields.has('post_history_instructions')) {
      dataPatch.post_history_instructions = getCardTextField(nextCard, 'post_history_instructions');
    }
    if (touchedCardFields.has('depth_prompt')) {
      extPatch.depth_prompt = deepClone(nextCard.data.extensions.depth_prompt);
    }
    if (touchedCardFields.has('tags')) {
      const nextTags = getCardTags(nextCard);
      payload.tags = [...nextTags];
      dataPatch.tags = [...nextTags];
    }
    if (touchedCardFields.has('first_mes')) {
      const val = getCardTextField(nextCard, 'first_mes');
      payload.first_mes = val;
      dataPatch.first_mes = val;
    }
    if (touchedCardFields.has('creator_notes')) {
      const val = getCardTextField(nextCard, 'creator_notes');
      payload.creatorcomment = val;
      dataPatch.creator_notes = val;
    }
    if (touchedCardFields.has('creator')) {
      dataPatch.creator = getCardTextField(nextCard, 'creator');
    }
    if (touchedCardFields.has('character_version')) {
      dataPatch.character_version = getCardTextField(nextCard, 'character_version');
    }
    if (touchedCardFields.has('alternate_greetings')) {
      dataPatch.alternate_greetings = [...(nextCard.data.alternate_greetings ?? [])];
    }
    if (touchedCardFields.has('regex_scripts')) {
      extPatch.regex_scripts = deepClone(nextCard.data.extensions.regex_scripts ?? []);
    }

    const resolvedThState = tavernHelperChanged ? ensureThState() : null;
    if (resolvedThState) {
      const nextThObject: Record<string, unknown> = {
        ...deepClone(resolvedThState.topExtras),
        scripts: deepClone(resolvedThState.rawTree),
        variables: deepClone(resolvedThState.variables),
      };

      // Update in-memory `nextCard` to exact normalized standard shape
      nextCard.data.extensions.tavern_helper = deepClone(nextThObject);
      if (resolvedThState.hasLegacyScriptsKey) {
        delete nextCard.data.extensions.TavernHelper_scripts;
      }
      if (resolvedThState.hasLegacyVariablesKey) {
        delete nextCard.data.extensions.TavernHelper_characterScriptVariables;
      }

      const freshExt = isPlainObject(freshCard.data?.extensions)
        ? (freshCard.data!.extensions as Record<string, unknown>)
        : {};
      const freshTh = freshExt.tavern_helper;

      // Guard 1 (§2.1 item 2): If `tavern_helper` was an Array (`entries_array`) or non-plain-object,
      // emit a preliminary UNSET payload so SillyTavern `deepMerge` never converts an Array into `{0: ..., 1: ...}`.
      if (freshTh !== undefined && !isPlainObject(freshTh)) {
        preUnsetPayload = {
          avatar,
          data: {
            extensions: {
              tavern_helper: unsetSentinel,
            },
          },
        };
        extPatch.tavern_helper = nextThObject;
      } else {
        const freshThObj = isPlainObject(freshTh) ? freshTh : {};
        const prevVars = freshThObj.variables;
        const targetVars = deepClone(resolvedThState.variables);

        let effectivePrevVars: unknown = prevVars;
        if (prevVars !== undefined && !isPlainObject(prevVars)) {
          preUnsetPayload = {
            avatar,
            data: {
              extensions: {
                tavern_helper: {
                  variables: unsetSentinel,
                },
              },
            },
          };
          effectivePrevVars = undefined;
        } else if (isPlainObject(prevVars)) {
          const varFlip = collectTypeFlipPreUnset(prevVars, targetVars, unsetSentinel);
          if (varFlip) {
            preUnsetPayload = {
              avatar,
              data: {
                extensions: {
                  tavern_helper: {
                    variables: varFlip,
                  },
                },
              },
            };
            effectivePrevVars = stripUnsetPaths(prevVars, varFlip, unsetSentinel);
          }
        }

        const variablesPatch = isPlainObject(effectivePrevVars)
          ? buildDeepMergePatchWithUnset(effectivePrevVars, targetVars, unsetSentinel)
          : targetVars;

        extPatch.tavern_helper = {
          ...deepClone(resolvedThState.topExtras),
          scripts: deepClone(resolvedThState.rawTree),
          variables: variablesPatch,
        };
      }

      // Guard 2 (§2.1 item 2): Clean legacy top-level TavernHelper keys via UNSET_VALUE
      if (resolvedThState.hasLegacyScriptsKey) {
        extPatch.TavernHelper_scripts = unsetSentinel;
      }
      if (resolvedThState.hasLegacyVariablesKey) {
        extPatch.TavernHelper_characterScriptVariables = unsetSentinel;
      }
    }

    if (Object.keys(extPatch).length > 0) {
      dataPatch.extensions = extPatch;
    }
    if (Object.keys(dataPatch).length > 0) {
      payload.data = dataPatch;
    }
    characterMergePayload = payload;
  }

  return {
    ok: true,
    nextCard,
    nextWorldbook,
    cardChanged: touchedCardFields.size > 0,
    worldbookChanged: worldbookOpIds.length > 0,
    tavernHelperChanged,
    cardOpIds,
    worldbookOpIds,
    preUnsetPayload,
    characterMergePayload,
  };
}

// --- Deep Unset-Aware Patch for Exact Snapshot Rollback ---

/**
 * Recursively produces a patch for `/api/characters/merge-attributes` that turns
 * `currentVal` into `targetVal`, explicitly emitting `unsetSentinel` for any
 * key present in `currentVal` that is absent in `targetVal`.
 */
export function buildDeepMergePatchWithUnset(
  currentVal: unknown,
  targetVal: unknown,
  unsetSentinel = DEFAULT_UNSET_SENTINEL,
): unknown {
  if (targetVal === undefined) {
    return currentVal !== undefined ? unsetSentinel : undefined;
  }

  if (
    targetVal === null ||
    typeof targetVal !== 'object' ||
    Array.isArray(targetVal)
  ) {
    return deepClone(targetVal);
  }

  if (!isPlainObject(currentVal)) {
    return deepClone(targetVal);
  }

  const out: Record<string, unknown> = {};
  const targetObj = targetVal as Record<string, unknown>;

  for (const [k, v] of Object.entries(targetObj)) {
    out[k] = buildDeepMergePatchWithUnset(currentVal[k], v, unsetSentinel);
  }
  for (const k of Object.keys(currentVal)) {
    if (!(k in targetObj)) {
      out[k] = unsetSentinel;
    }
  }
  return out;
}

/**
 * Host transient / dynamically recomputed top-level keys (SillyTavern `processCharacter` + `readFromV2`).
 * Never written into `/api/characters/merge-attributes` and never emitted as `UNSET_SENTINEL`.
 */
const HOST_RUNTIME_TOP_KEYS = new Set<string>([
  'avatar',
  'json_data',
  'shallow',
  'date_added',
  'date_last_chat',
  'chat_size',
  'data_size',
  'chat',
  'create_date',
]);

/**
 * Operational identity keys preserved verbatim during in-place rollback (`executeRollback`).
 * Phase 5A (§3.1 item 4): `name` and `tags` are now editable via `<cw_patch>` and restored
 * cleanly on rollback; only operational `fav` (and runtime `chat`) stay untouched.
 */
const ROLLBACK_EXCLUDED_TOP_KEYS = new Set<string>(['fav']);
const ROLLBACK_EXCLUDED_DATA_KEYS = new Set<string>([]);
const ROLLBACK_EXCLUDED_EXT_KEYS = new Set<string>(['fav']);

export interface CardRestorePayloadParams {
  mode: 'rollback' | 'save_copy';
  avatar: string;
  currentCard: RawCharacterCard;
  sourceCard: RawCharacterCard;
  targetWorldbookName: string | null;
  newName?: string;
  unsetSentinel?: string;
}

export interface CardRestorePayloadResult {
  payload: Record<string, unknown>;
  /**
   * Optional preliminary unset payload emitted ONLY when a key flipped from a non-plain-object
   * (e.g. array/null/primitive) in `currentCard` to a plain object in `sourceCard`, avoiding
   * SillyTavern `deepMerge`'s non-object target quirk. `null` in the normal case.
   */
  preUnsetPayload: Record<string, unknown> | null;
  tavernHelperChanged: boolean;
}

function collectTypeFlipPreUnset(
  currentVal: unknown,
  targetVal: unknown,
  unsetSentinel: string,
): Record<string, unknown> | null {
  if (!isPlainObject(currentVal) || !isPlainObject(targetVal)) {
    return null;
  }
  const patch: Record<string, unknown> = {};
  let hasAny = false;
  for (const [k, nextChild] of Object.entries(targetVal)) {
    const curChild = currentVal[k];
    if (isPlainObject(nextChild)) {
      if (curChild !== undefined && !isPlainObject(curChild)) {
        patch[k] = unsetSentinel;
        hasAny = true;
      } else if (isPlainObject(curChild)) {
        const nested = collectTypeFlipPreUnset(curChild, nextChild, unsetSentinel);
        if (nested) {
          patch[k] = nested;
          hasAny = true;
        }
      }
    }
  }
  return hasAny ? patch : null;
}

function stripUnsetPaths(
  currentObj: Record<string, unknown>,
  unsetPatch: Record<string, unknown>,
  unsetSentinel: string,
): Record<string, unknown> {
  const clone = deepClone(currentObj);
  const walk = (target: Record<string, unknown>, patch: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(patch)) {
      if (v === unsetSentinel) {
        delete target[k];
      } else if (isPlainObject(v) && isPlainObject(target[k])) {
        walk(target[k] as Record<string, unknown>, v);
      }
    }
  };
  walk(clone, unsetPatch);
  return clone;
}

/**
 * Full-card clone minus host-runtime/operational blacklist restore payload builder
 * shared by in-place rollback (`executeRollback`) and Save-as-Copy (`saveAsNewCardCopy`,
 * covering both `/api/characters/duplicate` and deleted-card `/api/characters/create` fallback).
 *
 * - Unconditionally preserves `data.character_book`, `data.group_only_greetings`, custom V2/V3
 *   fields, and all third-party `data.extensions.*` keys from `sourceCard`, while emitting host
 *   `UNSET_SENTINEL` for stale non-blacklisted keys present only on `currentCard`.
 * - Excludes host runtime/computed keys (`avatar`, `json_data`, `shallow`, `date_added`,
 *   `date_last_chat`, `chat_size`, `data_size`, `chat`, `create_date`) from both writes and unsets.
 * - Keeps V1 mirrors, `spec`/`spec_version`, and V2 `TavernCardValidator` required keys valid,
 *   and aligns `talkativeness` with SillyTavern `readFromV2` so post-write read-back verification
 *   always succeeds cleanly against real SillyTavern.
 */
export function buildCardRestoreMergePayload(
  params: CardRestorePayloadParams,
): CardRestorePayloadResult {
  const unsetSentinel = params.unsetSentinel ?? DEFAULT_UNSET_SENTINEL;
  const curObj: Record<string, unknown> = isPlainObject(params.currentCard)
    ? deepClone(params.currentCard as Record<string, unknown>)
    : {};
  const targetObj: Record<string, unknown> = isPlainObject(params.sourceCard)
    ? deepClone(params.sourceCard as Record<string, unknown>)
    : {};

  const curDataOrig = isPlainObject(curObj.data) ? (curObj.data as Record<string, unknown>) : null;
  const srcDataOrig = isPlainObject(targetObj.data) ? (targetObj.data as Record<string, unknown>) : null;
  const curExtOrig =
    curDataOrig && isPlainObject(curDataOrig.extensions)
      ? (curDataOrig.extensions as Record<string, unknown>)
      : {};
  const srcExtOrig =
    srcDataOrig && isPlainObject(srcDataOrig.extensions)
      ? (srcDataOrig.extensions as Record<string, unknown>)
      : {};

  // Detect whether tavern_helper scripts/variables actually differ before stripping
  const curTH = stableStringify({
    th: curExtOrig.tavern_helper,
    s: curExtOrig.TavernHelper_scripts,
    v: curExtOrig.TavernHelper_characterScriptVariables,
  });
  const srcTH = stableStringify({
    th: srcExtOrig.tavern_helper,
    s: srcExtOrig.TavernHelper_scripts,
    v: srcExtOrig.TavernHelper_characterScriptVariables,
  });
  const tavernHelperChanged = curTH !== srcTH;

  // Ensure target `data` and `data.extensions` are always plain objects (TavernCardValidator V2)
  if (!isPlainObject(targetObj.data)) {
    targetObj.data = {};
  }
  const targetData = targetObj.data as Record<string, unknown>;
  if (!isPlainObject(targetData.extensions)) {
    targetData.extensions = {};
  }
  const targetExt = targetData.extensions as Record<string, unknown>;

  const curData = isPlainObject(curObj.data) ? (curObj.data as Record<string, unknown>) : null;
  const curExt =
    curData && isPlainObject(curData.extensions)
      ? (curData.extensions as Record<string, unknown>)
      : null;

  // 1. Strip common host runtime & dynamically recomputed keys (never write, never unset)
  for (const key of HOST_RUNTIME_TOP_KEYS) {
    delete curObj[key];
    delete targetObj[key];
  }

  // 2. Mode-specific operational identity rules
  if (params.mode === 'rollback') {
    for (const key of ROLLBACK_EXCLUDED_TOP_KEYS) {
      delete curObj[key];
      delete targetObj[key];
    }
    for (const key of ROLLBACK_EXCLUDED_DATA_KEYS) {
      if (curData) delete curData[key];
      delete targetData[key];
    }
    for (const key of ROLLBACK_EXCLUDED_EXT_KEYS) {
      if (curExt) delete curExt[key];
      delete targetExt[key];
    }
    const restoredName = getCardTextField(params.sourceCard, 'name');
    if (restoredName) {
      targetObj.name = restoredName;
      targetData.name = restoredName;
    }
    const sourceTags = Array.isArray(srcDataOrig?.tags)
      ? deepClone(srcDataOrig.tags)
      : Array.isArray(params.sourceCard?.tags)
        ? deepClone(params.sourceCard.tags)
        : [];
    targetObj.tags = deepClone(sourceTags);
    targetData.tags = deepClone(sourceTags);
  } else {
    const copyName = (params.newName ?? getCardTextField(params.sourceCard, 'name')).trim();
    targetObj.name = copyName;
    targetData.name = copyName;
    targetObj.fav = false;
    targetExt.fav = false;

    const sourceTags = Array.isArray(srcDataOrig?.tags)
      ? deepClone(srcDataOrig.tags)
      : Array.isArray(params.sourceCard?.tags)
        ? deepClone(params.sourceCard.tags)
        : [];
    targetObj.tags = deepClone(sourceTags);
    targetData.tags = deepClone(sourceTags);
  }

  // 3. Preserve `spec` / `spec_version` (never send UNSET_SENTINEL for them)
  if (typeof params.sourceCard?.spec === 'string' && params.sourceCard.spec.trim()) {
    targetObj.spec = params.sourceCard.spec;
  } else {
    delete curObj.spec;
    delete targetObj.spec;
  }
  if (
    typeof params.sourceCard?.spec_version === 'string' &&
    params.sourceCard.spec_version.trim()
  ) {
    targetObj.spec_version = params.sourceCard.spec_version;
  } else {
    delete curObj.spec_version;
    delete targetObj.spec_version;
  }

  // 4. Guarantee V1 mirrors, `creatorcomment`, and V2 TavernCardValidator required content keys
  const desc = getCardTextField(params.sourceCard, 'description');
  const firstMes = getCardTextField(params.sourceCard, 'first_mes');
  const personality = getCardTextField(params.sourceCard, 'personality');
  const scenario = getCardTextField(params.sourceCard, 'scenario');
  const mesExample = getCardTextField(params.sourceCard, 'mes_example');
  const creatorNotes = getCardTextField(params.sourceCard, 'creator_notes');
  const creator = getCardTextField(params.sourceCard, 'creator');
  const charVersion = getCardTextField(params.sourceCard, 'character_version');
  const sysPrompt = getCardTextField(params.sourceCard, 'system_prompt');
  const postHistory = getCardTextField(params.sourceCard, 'post_history_instructions');
  const altGreetings = getCardAlternateGreetings(params.sourceCard);

  targetObj.description = desc;
  targetObj.first_mes = firstMes;
  targetObj.personality = personality;
  targetObj.scenario = scenario;
  targetObj.mes_example = mesExample;
  targetObj.creatorcomment = creatorNotes;

  targetData.description = desc;
  targetData.first_mes = firstMes;
  targetData.personality = personality;
  targetData.scenario = scenario;
  targetData.mes_example = mesExample;
  targetData.creator_notes = creatorNotes;
  targetData.creator = creator;
  targetData.character_version = charVersion;
  targetData.system_prompt = sysPrompt;
  targetData.post_history_instructions = postHistory;
  targetData.alternate_greetings = [...altGreetings];

  // 5. Primary worldbook pointer (`data.extensions.world`)
  if (params.mode === 'save_copy') {
    targetExt.world = params.targetWorldbookName ?? '';
  } else if (params.targetWorldbookName !== null) {
    targetExt.world = params.targetWorldbookName;
  } else if ('world' in srcExtOrig && srcExtOrig.world !== undefined) {
    targetExt.world = deepClone(srcExtOrig.world);
  } else {
    delete targetExt.world;
  }

  // 6. Align `talkativeness` with SillyTavern `readFromV2`:
  //    - When `data.extensions.talkativeness` is present on `sourceCard`, mirror the exact value to both
  //      `data.extensions.talkativeness` and top-level `talkativeness`.
  //    - When absent on `sourceCard`, let `buildDeepMergePatchWithUnset` unset `data.extensions.talkativeness`
  //      if present on `currentCard`, and omit top-level `talkativeness` from the merge/verify payload
  //      (in SillyTavern `readFromV2`, missing `extensions.talkativeness` overwrites top-level `talkativeness`
  //      to `undefined` on read-back—or backfills `0.5` if patched—so omitting top-level guarantees exact verification).
  if (srcExtOrig.talkativeness !== undefined) {
    targetExt.talkativeness = deepClone(srcExtOrig.talkativeness);
    targetObj.talkativeness = deepClone(srcExtOrig.talkativeness);
  } else {
    delete targetExt.talkativeness;
    delete curObj.talkativeness;
    delete targetObj.talkativeness;
  }

  // 7. Compute optional pre-unset for non-plain-object -> plain-object type flips & final exact diff payload
  const preUnsetInner = collectTypeFlipPreUnset(curObj, targetObj, unsetSentinel);
  const preUnsetPayload = preUnsetInner ? { avatar: params.avatar, ...preUnsetInner } : null;
  const effectiveCur = preUnsetInner ? stripUnsetPaths(curObj, preUnsetInner, unsetSentinel) : curObj;

  const mergedPatch = buildDeepMergePatchWithUnset(
    effectiveCur,
    targetObj,
    unsetSentinel,
  ) as Record<string, unknown>;

  const payload: Record<string, unknown> = {
    avatar: params.avatar,
    ...mergedPatch,
  };

  return {
    payload,
    preUnsetPayload,
    tavernHelperChanged,
  };
}

/**
 * Convenience wrapper building an in-place rollback payload via `buildCardRestoreMergePayload`.
 */
export function buildRollbackMergePayload(
  avatar: string,
  currentCard: RawCharacterCard,
  snapshotCard: RawCharacterCard,
  targetWorldbookName: string | null,
  unsetSentinel = DEFAULT_UNSET_SENTINEL,
): CardRestorePayloadResult {
  return buildCardRestoreMergePayload({
    mode: 'rollback',
    avatar,
    currentCard,
    sourceCard: snapshotCard,
    targetWorldbookName,
    unsetSentinel,
  });
}

// --- Post-Write Card Read-Back Verification (P1-4) ---

export type CardReadBackVerifyResult =
  | { ok: true }
  | { ok: false; mismatches: string[] };

function verifyRecursive(
  actual: unknown,
  expected: unknown,
  path: string,
  unsetSentinel: string,
  mismatches: string[],
): void {
  if (expected === unsetSentinel) {
    if (actual !== undefined) {
      mismatches.push(`${path}: 期望删除键但回读仍存在`);
    }
    return;
  }

  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || stableStringify(actual) !== stableStringify(expected)) {
      mismatches.push(`${path}: 回读数组与期望修改不一致`);
    }
    return;
  }

  if (isPlainObject(expected)) {
    if (!isPlainObject(actual)) {
      mismatches.push(`${path}: 回读对象缺失或类型不匹配`);
      return;
    }
    for (const [key, expectedChild] of Object.entries(expected)) {
      if (path === '' && key === 'avatar') continue;
      if (expectedChild === undefined) continue;
      verifyRecursive(
        actual[key],
        expectedChild,
        path ? `${path}.${key}` : key,
        unsetSentinel,
        mismatches,
      );
    }
    return;
  }

  if (actual !== expected) {
    mismatches.push(`${path}: 回读值与期望不符`);
  }
}

/**
 * Verifies that a freshly read-back character card (`/api/characters/get`) actually reflects
 * every field, array, and `UNSET_VALUE` deletion sent to `/api/characters/merge-attributes`.
 * Guards against SillyTavern's `writeCharacterData` returning `false` while endpoint replies HTTP 200.
 */
export function verifyCardMatchesMergePayload(
  readBackCard: RawCharacterCard,
  expectedPayload: Record<string, unknown>,
  unsetSentinel = DEFAULT_UNSET_SENTINEL,
): CardReadBackVerifyResult {
  const mismatches: string[] = [];
  verifyRecursive(readBackCard, expectedPayload, '', unsetSentinel, mismatches);
  if (mismatches.length > 0) {
    return { ok: false, mismatches };
  }
  return { ok: true };
}

// --- Dirty-Field-Only Manual Editor Builders (P1-3) ---

export interface WorldbookEntryFormState {
  comment: string;
  content: string;
  constant: boolean;
  disable: boolean;
  keyText: string;
  keysecondaryText: string;
  selective: boolean;
  selectiveLogic: number;
  position: number;
  depth: number;
  role: number;
  order: number;
  scanDepthText: string;
  excludeRecursion: boolean;
  preventRecursion: boolean;
  delayUntilRecursionText: string;
  stickyText: string;
  cooldownText: string;
  delayText: string;
}

export interface RegexScriptFormState {
  scriptName: string;
  findRegex: string;
  replaceString: string;
  trimStringsText: string;
  placement: number[];
  disabled: boolean;
  markdownOnly: boolean;
  promptOnly: boolean;
  runOnEdit: boolean;
  substituteRegex: number;
  minDepthText: string;
  maxDepthText: string;
}

function formatOptionalNonNegInt(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? String(value) : '';
}

function parseOptionalNonNegIntText(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function createWorldbookEntryFormState(
  entry?: RawWorldbookEntry | null,
  overrides: Partial<RawWorldbookEntry> = {},
): WorldbookEntryFormState {
  if (!entry) {
    return {
      comment: overrides.comment ?? '',
      content: overrides.content ?? '',
      constant: Boolean(overrides.constant),
      disable: Boolean(overrides.disable),
      keyText: Array.isArray(overrides.key) ? overrides.key.join(', ') : '',
      keysecondaryText: Array.isArray(overrides.keysecondary)
        ? overrides.keysecondary.join(', ')
        : '',
      selective: overrides.selective !== false,
      selectiveLogic:
        typeof overrides.selectiveLogic === 'number' ? overrides.selectiveLogic : 0,
      position: typeof overrides.position === 'number' ? overrides.position : 0,
      depth: typeof overrides.depth === 'number' ? overrides.depth : 4,
      role: typeof overrides.role === 'number' ? overrides.role : 0,
      order: typeof overrides.order === 'number' ? overrides.order : 100,
      scanDepthText: formatOptionalNonNegInt(overrides.scanDepth),
      excludeRecursion: Boolean(overrides.excludeRecursion),
      preventRecursion: Boolean(overrides.preventRecursion),
      delayUntilRecursionText:
        typeof overrides.delayUntilRecursion === 'boolean'
          ? overrides.delayUntilRecursion
            ? 'true'
            : 'false'
          : String(overrides.delayUntilRecursion ?? 0),
      stickyText: formatOptionalNonNegInt(overrides.sticky),
      cooldownText: formatOptionalNonNegInt(overrides.cooldown),
      delayText: formatOptionalNonNegInt(overrides.delay),
    };
  }
  return {
    comment: entry.comment ?? '',
    content: entry.content ?? '',
    constant: Boolean(entry.constant),
    disable: Boolean(entry.disable),
    keyText: Array.isArray(entry.key) ? entry.key.join(', ') : '',
    keysecondaryText: Array.isArray(entry.keysecondary) ? entry.keysecondary.join(', ') : '',
    selective: entry.selective !== false,
    selectiveLogic: typeof entry.selectiveLogic === 'number' ? entry.selectiveLogic : 0,
    position: typeof entry.position === 'number' ? entry.position : 0,
    depth: typeof entry.depth === 'number' ? entry.depth : 4,
    role: typeof entry.role === 'number' ? entry.role : 0,
    order: typeof entry.order === 'number' ? entry.order : 100,
    scanDepthText:
      entry.scanDepth === null || entry.scanDepth === undefined ? '' : String(entry.scanDepth),
    excludeRecursion: Boolean(entry.excludeRecursion),
    preventRecursion: Boolean(entry.preventRecursion),
    delayUntilRecursionText:
      typeof entry.delayUntilRecursion === 'boolean'
        ? entry.delayUntilRecursion
          ? 'true'
          : 'false'
        : String(entry.delayUntilRecursion ?? 0),
    stickyText: formatOptionalNonNegInt(entry.sticky),
    cooldownText: formatOptionalNonNegInt(entry.cooldown),
    delayText: formatOptionalNonNegInt(entry.delay),
  };
}

/**
 * Shared converter from `WorldbookEntryFormState` to `worldbook_add.fields` so manual editor creation
 * and local structured-output quick-fill carry the exact same normalized fields (including sticky/cooldown/delay).
 */
export function buildWorldbookAddFieldsFromForm(
  form: WorldbookEntryFormState,
): Partial<RawWorldbookEntry> & { content: string } {
  const sticky = parseOptionalNonNegIntText(form.stickyText);
  const cooldown = parseOptionalNonNegIntText(form.cooldownText);
  const delay = parseOptionalNonNegIntText(form.delayText);
  return {
    comment: form.comment.trim() || '新条目',
    content: form.content,
    constant: form.constant,
    disable: form.disable,
    key: splitWorldbookKeywords(form.keyText),
    keysecondary: splitWorldbookKeywords(form.keysecondaryText),
    selective: form.selective,
    selectiveLogic: form.selectiveLogic,
    position: form.position,
    depth: form.depth,
    role: form.role,
    order: form.order,
    scanDepth: parseOptionalNonNegIntText(form.scanDepthText),
    excludeRecursion: form.excludeRecursion,
    preventRecursion: form.preventRecursion,
    delayUntilRecursion: parseWorldbookDelayValue(form.delayUntilRecursionText),
    sticky,
    cooldown,
    delay,
  };
}

export function parseWorldbookDelayValue(rawText: string): boolean | number {
  const trimmed = rawText.trim().toLowerCase();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

/**
 * Produces a strictly dirty-field-only `worldbook_update` operation by comparing
 * `currentForm` against `initialForm`. Untouched fields (e.g. regex keywords containing
 * commas like `["/foo,bar/i"]`, boolean `delayUntilRecursion: true`, and unknown entry fields)
 * NEVER enter `fields` or `expectedBefore` and remain 100% lossless on disk.
 */
export function buildIncrementalWorldbookUpdateOp(
  original: RawWorldbookEntry,
  initialForm: WorldbookEntryFormState,
  currentForm: WorldbookEntryFormState,
  worldbookName: string,
): Extract<PatchOperation, { kind: 'worldbook_update' }> | null {
  const fields: Partial<RawWorldbookEntry> = {};
  const expectedBefore: Partial<RawWorldbookEntry> = {};

  const recordChange = <K extends keyof RawWorldbookEntry>(key: K, nextVal: RawWorldbookEntry[K]) => {
    fields[key] = nextVal;
    expectedBefore[key] = deepClone(original[key]);
  };

  if (currentForm.comment !== initialForm.comment) {
    recordChange('comment', currentForm.comment);
  }
  if (currentForm.content !== initialForm.content) {
    recordChange('content', currentForm.content);
  }
  if (currentForm.constant !== initialForm.constant) {
    recordChange('constant', currentForm.constant);
  }
  if (currentForm.disable !== initialForm.disable) {
    recordChange('disable', currentForm.disable);
  }
  if (currentForm.keyText !== initialForm.keyText) {
    recordChange('key', splitWorldbookKeywords(currentForm.keyText));
  }
  if (currentForm.keysecondaryText !== initialForm.keysecondaryText) {
    recordChange('keysecondary', splitWorldbookKeywords(currentForm.keysecondaryText));
  }
  if (currentForm.selective !== initialForm.selective) {
    recordChange('selective', currentForm.selective);
  }
  if (currentForm.selectiveLogic !== initialForm.selectiveLogic) {
    recordChange('selectiveLogic', currentForm.selectiveLogic);
  }
  if (currentForm.position !== initialForm.position) {
    recordChange('position', currentForm.position);
  }
  if (currentForm.depth !== initialForm.depth) {
    recordChange('depth', currentForm.depth);
  }
  if (currentForm.role !== initialForm.role) {
    recordChange('role', currentForm.role);
  }
  if (currentForm.order !== initialForm.order) {
    recordChange('order', currentForm.order);
  }
  if (currentForm.scanDepthText !== initialForm.scanDepthText) {
    const val =
      currentForm.scanDepthText.trim() === ''
        ? null
        : Math.max(0, Number.parseInt(currentForm.scanDepthText, 10) || 0);
    recordChange('scanDepth', val);
  }
  if (currentForm.excludeRecursion !== initialForm.excludeRecursion) {
    recordChange('excludeRecursion', currentForm.excludeRecursion);
  }
  if (currentForm.preventRecursion !== initialForm.preventRecursion) {
    recordChange('preventRecursion', currentForm.preventRecursion);
  }
  if (currentForm.delayUntilRecursionText !== initialForm.delayUntilRecursionText) {
    recordChange('delayUntilRecursion', parseWorldbookDelayValue(currentForm.delayUntilRecursionText));
  }
  if (currentForm.stickyText !== initialForm.stickyText) {
    recordChange('sticky', parseOptionalNonNegIntText(currentForm.stickyText));
  }
  if (currentForm.cooldownText !== initialForm.cooldownText) {
    recordChange('cooldown', parseOptionalNonNegIntText(currentForm.cooldownText));
  }
  if (currentForm.delayText !== initialForm.delayText) {
    recordChange('delay', parseOptionalNonNegIntText(currentForm.delayText));
  }

  if (Object.keys(fields).length === 0) {
    return null;
  }

  return {
    kind: 'worldbook_update',
    worldbookName,
    uid: original.uid,
    fields,
    expectedBefore,
  };
}

export function createRegexScriptFormState(script?: RegexScriptData | null): RegexScriptFormState {
  if (!script) {
    return {
      scriptName: '新局部正则',
      findRegex: '',
      replaceString: '',
      trimStringsText: '',
      placement: [2],
      disabled: false,
      markdownOnly: false,
      promptOnly: false,
      runOnEdit: false,
      substituteRegex: 0,
      minDepthText: '',
      maxDepthText: '',
    };
  }
  return {
    scriptName: script.scriptName ?? '',
    findRegex: script.findRegex ?? '',
    replaceString: script.replaceString ?? '',
    trimStringsText: Array.isArray(script.trimStrings) ? script.trimStrings.join('\n') : '',
    placement: Array.isArray(script.placement) ? [...script.placement] : [2],
    disabled: Boolean(script.disabled),
    markdownOnly: Boolean(script.markdownOnly),
    promptOnly: Boolean(script.promptOnly),
    runOnEdit: Boolean(script.runOnEdit),
    substituteRegex: typeof script.substituteRegex === 'number' ? script.substituteRegex : 0,
    minDepthText:
      script.minDepth === null || script.minDepth === undefined ? '' : String(script.minDepth),
    maxDepthText:
      script.maxDepth === null || script.maxDepth === undefined ? '' : String(script.maxDepth),
  };
}

/**
 * Produces a strictly dirty-field-only `regex_update` operation by comparing
 * `currentForm` against `initialForm`. Untouched fields remain verbatim on disk.
 */
export function buildIncrementalRegexUpdateOp(
  original: RegexScriptData,
  initialForm: RegexScriptFormState,
  currentForm: RegexScriptFormState,
): Extract<PatchOperation, { kind: 'regex_update' }> | null {
  const patch: Partial<RegexScriptData> = {};
  const expectedBefore: Partial<RegexScriptData> = {};

  const recordChange = <K extends keyof RegexScriptData>(key: K, nextVal: RegexScriptData[K]) => {
    patch[key] = nextVal;
    expectedBefore[key] = deepClone(original[key]);
  };

  if (currentForm.scriptName !== initialForm.scriptName) {
    recordChange('scriptName', currentForm.scriptName.trim() || '未命名局部正则');
  }
  if (currentForm.findRegex !== initialForm.findRegex) {
    recordChange('findRegex', currentForm.findRegex);
  }
  if (currentForm.replaceString !== initialForm.replaceString) {
    recordChange('replaceString', currentForm.replaceString);
  }
  if (currentForm.trimStringsText !== initialForm.trimStringsText) {
    recordChange(
      'trimStrings',
      currentForm.trimStringsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    );
  }
  const initPlacementKey = [...initialForm.placement].sort((a, b) => a - b).join(',');
  const currPlacementKey = [...currentForm.placement].sort((a, b) => a - b).join(',');
  if (currPlacementKey !== initPlacementKey) {
    recordChange(
      'placement',
      currentForm.placement.length > 0 ? [...currentForm.placement] : [2],
    );
  }
  if (currentForm.disabled !== initialForm.disabled) {
    recordChange('disabled', currentForm.disabled);
  }
  if (currentForm.markdownOnly !== initialForm.markdownOnly) {
    recordChange('markdownOnly', currentForm.markdownOnly);
  }
  if (currentForm.promptOnly !== initialForm.promptOnly) {
    recordChange('promptOnly', currentForm.promptOnly);
  }
  if (currentForm.runOnEdit !== initialForm.runOnEdit) {
    recordChange('runOnEdit', currentForm.runOnEdit);
  }
  if (currentForm.substituteRegex !== initialForm.substituteRegex) {
    recordChange('substituteRegex', currentForm.substituteRegex);
  }
  if (currentForm.minDepthText !== initialForm.minDepthText) {
    const trimmed = currentForm.minDepthText.trim();
    const parsed = trimmed === '' ? null : Number.parseInt(trimmed, 10);
    recordChange('minDepth', parsed !== null && Number.isFinite(parsed) ? parsed : null);
  }
  if (currentForm.maxDepthText !== initialForm.maxDepthText) {
    const trimmed = currentForm.maxDepthText.trim();
    const parsed = trimmed === '' ? null : Number.parseInt(trimmed, 10);
    recordChange('maxDepth', parsed !== null && Number.isFinite(parsed) ? parsed : null);
  }

  if (Object.keys(patch).length === 0) {
    return null;
  }

  return {
    kind: 'regex_update',
    id: original.id,
    patch,
    expectedBefore,
  };
}

export interface CardScriptFormState {
  name: string;
  enabled: boolean;
  info: string;
  content: string;
}

export function createCardScriptFormState(
  script?: NormalizedCardScript | null,
): CardScriptFormState {
  if (!script) {
    return {
      name: '新卡内脚本',
      enabled: true,
      info: '',
      content: '',
    };
  }
  return {
    name: script.name ?? '',
    enabled: script.enabled !== false,
    info: script.info ?? '',
    content: script.content ?? '',
  };
}

/**
 * Produces a strictly dirty-field-only `card_script_update` operation by comparing
 * `currentForm` against `initialForm`. Untouched metadata (`button`, `data`, `export_with`,
 * folder `icon`/`color`) and unmodified fields stay 100% lossless on disk.
 */
export function buildIncrementalCardScriptUpdateOp(
  original: NormalizedCardScript,
  initialForm: CardScriptFormState,
  currentForm: CardScriptFormState,
): Extract<PatchOperation, { kind: 'card_script_update' }> | null {
  const patch: CardScriptPatchFields = {};
  const expectedBefore: CardScriptPatchFields = {};

  if (currentForm.name !== initialForm.name) {
    patch.name = currentForm.name.trim() || '未命名脚本';
    expectedBefore.name = original.name;
  }
  if (currentForm.enabled !== initialForm.enabled) {
    patch.enabled = currentForm.enabled;
    expectedBefore.enabled = original.enabled;
  }
  if (currentForm.info !== initialForm.info) {
    patch.info = currentForm.info;
    expectedBefore.info = original.info ?? '';
  }
  if (currentForm.content !== initialForm.content) {
    patch.content = currentForm.content;
    expectedBefore.content = original.content;
  }

  if (Object.keys(patch).length === 0) {
    return null;
  }

  return {
    kind: 'card_script_update',
    id: original.id,
    patch,
    expectedBefore,
  };
}

