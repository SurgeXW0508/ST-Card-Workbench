import type { BoundAssetState } from '@/types';
import {
  getCardScopedRegexes,
  getSortedWorldbookEntries,
} from './cardCatalogBuilder';
import { normalizeCardScriptsReadOnly } from './cardScriptsNormalizer';
import { findInitVarWorldbookEntry, parseCardInitVar } from './initVarParser';
import { resolveCardMvuState } from './mvuScaffold';
import {
  collectSchemaPathIndex,
  type ZodFieldNode,
} from './mvuZodParser';

// --- Cross-Asset Variable Path Auditor (Zero Token) ---

export type PathAuditSourceKind = 'worldbook' | 'regex' | 'script' | 'initvar';

export interface PathAuditFinding {
  id: string;
  severity: 'error' | 'warning';
  sourceKind: PathAuditSourceKind;
  sourceLabel: string;
  sourceId: string;
  rawReference: string;
  normalizedPath: string;
  reason: string;
  suggestions: string[];
}

export interface CrossAssetPathAuditResult {
  schemaAvailable: boolean;
  schemaSource: 'mvu_zod' | 'initvar' | 'none';
  definedPathCount: number;
  scannedReferenceCount: number;
  validReferenceCount: number;
  findings: PathAuditFinding[];
  ejsErrors: Array<{ sourceLabel: string; message: string }>;
}

export type PathMatchResult =
  | { valid: true; matchedKind: string }
  | { valid: false; reason: string };

/**
 * Splits a variable path like `stat_data.主角.背包["药水"]` or `角色.好感度`
 * into clean path segments (`['主角', '背包', '药水']`), stripping optional
 * `stat_data.` / `display_data.` / `delta_data.` root namespaces.
 */
export function normalizeVariablePathSegments(rawPath: string): {
  rootNamespace: 'stat_data' | 'display_data' | 'delta_data' | 'bare';
  normalizedPath: string;
  segments: string[];
} {
  let cleaned = rawPath.trim().replace(/^[`'"]+|[`'"]+$/g, '');
  let rootNamespace: 'stat_data' | 'display_data' | 'delta_data' | 'bare' = 'bare';

  if (cleaned === 'stat_data' || cleaned.startsWith('stat_data.')) {
    rootNamespace = 'stat_data';
    cleaned = cleaned.slice('stat_data'.length).replace(/^\./, '');
  } else if (cleaned === 'display_data' || cleaned.startsWith('display_data.')) {
    rootNamespace = 'display_data';
    cleaned = cleaned.slice('display_data'.length).replace(/^\./, '');
  } else if (cleaned === 'delta_data' || cleaned.startsWith('delta_data.')) {
    rootNamespace = 'delta_data';
    cleaned = cleaned.slice('delta_data'.length).replace(/^\./, '');
  }

  // Convert bracket indexing `['foo']`, `["foo"]`, `[0]`, `[*]` into dot segments
  const normalizedBracket = cleaned.replace(
    /\[\s*(?:'([^']+)'|"([^"]+)"|(\d+|\*))\s*\]/g,
    (_m, s1, s2, s3) => `.${s1 ?? s2 ?? s3}`,
  );
  const segments = normalizedBracket
    .split('.')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    rootNamespace,
    normalizedPath: segments.join('.'),
    segments,
  };
}

/**
 * Validates a normalized variable segment path against an arbitrary-depth `ZodFieldNode` tree,
 * properly handling `z.record` dynamic keys, `z.array` indices/wildcards, `z.looseObject`,
 * and opaque `raw_expr` nodes without false positives.
 */
export function matchPathAgainstZodTree(
  root: ZodFieldNode,
  rawPath: string,
): PathMatchResult {
  const { segments } = normalizeVariablePathSegments(rawPath);
  if (segments.length === 0) {
    return { valid: true, matchedKind: root.kind };
  }

  let current: ZodFieldNode = root;
  const walked: string[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];

    if (current.kind === 'raw_expr') {
      return { valid: true, matchedKind: 'raw_expr' };
    }

    if (current.kind === 'object') {
      const child = (current.children ?? []).find((c) => c.key === seg);
      if (child) {
        walked.push(seg);
        current = child;
        continue;
      }
      if (current.loose) {
        return { valid: true, matchedKind: 'loose_property' };
      }
      const parentDesc = walked.length > 0 ? walked.join('.') : 'stat_data';
      return {
        valid: false,
        reason: `路径段「${seg}」未在「${parentDesc}」的 Schema 字段中定义`,
      };
    }

    if (current.kind === 'record') {
      // Dynamic key wildcard: ANY key matches a z.record container!
      walked.push(`[*:${seg}]`);
      if (current.valueNode) {
        current = current.valueNode;
        continue;
      }
      return { valid: true, matchedKind: 'record_value' };
    }

    if (current.kind === 'array') {
      if (seg === 'length' && i === segments.length - 1) {
        return { valid: true, matchedKind: 'array_length' };
      }
      if (seg === '*' || /^\d+$/.test(seg) || /^\[?\d+\]?$/.test(seg)) {
        walked.push(`[${seg}]`);
        if (current.itemNode) {
          current = current.itemNode;
          continue;
        }
        return { valid: true, matchedKind: 'array_item' };
      }
      return {
        valid: false,
        reason: `数组路径「${walked.join('.')}」期望数字下标或通配符，发现「${seg}」`,
      };
    }

    if (current.kind === 'string' && seg === 'length' && i === segments.length - 1) {
      return { valid: true, matchedKind: 'string_length' };
    }

    return {
      valid: false,
      reason: `路径「${walked.join('.')}」是叶子类型 (${current.kind})，不存在子属性「${seg}」`,
    };
  }

  return { valid: true, matchedKind: current.kind };
}

function findClosestSuggestions(targetPath: string, validPaths: readonly string[]): string[] {
  const lower = targetPath.toLowerCase();
  const tail = lower.split('.').pop() ?? lower;
  const scored = validPaths
    .map((p) => {
      const pl = p.toLowerCase();
      let score = 0;
      if (pl === lower) score += 100;
      if (pl.endsWith(tail) && tail.length > 0) score += 40;
      if (pl.includes(tail) && tail.length > 1) score += 20;
      const targetParts = lower.split('.');
      const candParts = pl.split('.');
      for (const tp of targetParts) {
        if (tp && candParts.includes(tp)) score += 15;
      }
      return { path: p, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, 3).map((s) => s.path);
}

interface ExtractedPathRef {
  rawReference: string;
  path: string;
}

/**
 * Extracts `stat_data.*` / `display_data.*` references from macros, EJS `getvar`,
 * `<UpdateVariable>` lodash calls, and JS `_.get` / member access expressions.
 */
export function extractVariableReferencesFromText(
  text: string,
  options: { includeBareUpdateVariableOps?: boolean } = {},
): ExtractedPathRef[] {
  if (!text) return [];
  const refs: ExtractedPathRef[] = [];
  const seen = new Set<string>();

  const addRef = (rawReference: string, path: string) => {
    const cleaned = path.trim();
    if (!cleaned || cleaned === 'stat_data' || cleaned === 'display_data' || cleaned === 'delta_data') {
      return;
    }
    // Skip dynamic template expressions like `${key}`
    if (cleaned.includes('${') || cleaned.includes('{{')) return;
    const key = cleaned;
    if (seen.has(key)) return;
    seen.add(key);
    refs.push({ rawReference, path: cleaned });
  };

  // 1. SillyTavern MVU macros: {{get_message_variable::stat_data.xxx}} / {{format_message_variable::stat_data.xxx}} / {{getvar::...}}
  const macroRe = /\{\{\s*(?:get_message_variable|format_message_variable|getvar)\s*::\s*([^}]+?)\s*\}\}/gi;
  let m: RegExpExecArray | null;
  while ((m = macroRe.exec(text)) !== null) {
    const candidate = m[1].trim();
    if (/^(?:stat_data|display_data|delta_data)\b/.test(candidate)) {
      addRef(m[0], candidate);
    }
  }

  // 2. EJS / JS `getvar('stat_data.xxx')` or `getvar("display_data.xxx")`
  const getvarRe = /\bgetvar\s*\(\s*(['"])((?:stat_data|display_data|delta_data)\.[^'"]+)\1/gi;
  while ((m = getvarRe.exec(text)) !== null) {
    addRef(m[0], m[2]);
  }

  // 3. JS `_.get(stat_data, 'a.b.c')` or `Mvu.getMvuVariable(data, 'a.b')`
  const lodashGetRe =
    /\b(?:_\.get|getMvuVariable|setMvuVariable)\s*\(\s*[^,]+,\s*(['"])([^'"]+)\1/g;
  while ((m = lodashGetRe.exec(text)) !== null) {
    const rawPath = m[2].trim();
    if (rawPath && !rawPath.startsWith('$')) {
      addRef(m[0], rawPath.startsWith('stat_data.') || rawPath.startsWith('display_data.') ? rawPath : `stat_data.${rawPath}`);
    }
  }

  // 4. Direct JS property chains: `stat_data.foo.bar`, `display_data.角色.好感度`
  const memberRe =
    /\b((?:stat_data|display_data)(?:\.[A-Za-z0-9_$\u4e00-\u9fff-]+|\[(?:'[^']+'|"[^"]+"|\d+)\])+)/g;
  while ((m = memberRe.exec(text)) !== null) {
    addRef(m[0], m[1]);
  }

  // 5. `<UpdateVariable>` lodash commands inside worldbook rules: `_.set('a.b', ...)` / `_.add('a.b', ...)`
  if (options.includeBareUpdateVariableOps) {
    for (const block of text.matchAll(/<JSONPatch>([\s\S]*?)<\/JSONPatch>/gi)) {
      try {
        const ops: unknown = JSON.parse(block[1]);
        if (!Array.isArray(ops)) continue;
        for (const op of ops) {
          for (const ptr of [op?.path, op?.from, op?.to]) {
            if (typeof ptr !== 'string' || !ptr.startsWith('/')) continue;
            const keys = ptr.slice(1).split('/').map(key => key.replace(/~1/g, '/').replace(/~0/g, '~'));
            if (keys.at(-1) === '-') keys.pop();
            if (keys.length) addRef(ptr, 'stat_data.' + keys.join('.'));
          }
        }
      } catch { /* Live floor diagnostics report malformed JSON separately. */ }
    }
    const updateOpRe = /\b_\.(?:set|add|assign|remove)\s*\(\s*(['"])([^'"]+)\1/g;
    while ((m = updateOpRe.exec(text)) !== null) {
      const p = m[2].trim();
      if (!p || p === '路径' || p === '对象路径' || p === '数组或对象路径') continue;
      addRef(m[0], p.startsWith('stat_data.') ? p : `stat_data.${p}`);
    }
  }

  return refs;
}

function collectObjectLeafPaths(
  obj: Record<string, unknown>,
  prefix = '',
  out: string[] = [],
): string[] {
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0) {
      collectObjectLeafPaths(v as Record<string, unknown>, next, out);
    } else {
      out.push(next);
    }
  }
  return out;
}

/**
 * Zero-Token cross-asset path consistency check (§1.2 item 3 & §2.2 item 3):
 * Compares Schema (or legacy `[InitVar]`) against Primary Worldbook entries,
 * Card-Scoped Regexes, Card Scripts, and `[InitVar]` keys.
 */
export function auditCrossAssetVariablePaths(
  asset: BoundAssetState | null | undefined,
  overrideTree?: ZodFieldNode | null,
): CrossAssetPathAuditResult {
  if (!asset) {
    return {
      schemaAvailable: false,
      schemaSource: 'none',
      definedPathCount: 0,
      scannedReferenceCount: 0,
      validReferenceCount: 0,
      findings: [],
      ejsErrors: [],
    };
  }

  const mvuState = resolveCardMvuState(asset);
  const tree = overrideTree ?? mvuState.activeTree;
  const schemaSource: CrossAssetPathAuditResult['schemaSource'] = overrideTree
    ? 'mvu_zod'
    : mvuState.parsedSchema
      ? 'mvu_zod'
      : mvuState.initVar.inferredTree
        ? 'initvar'
        : 'none';

  if (!tree) {
    return {
      schemaAvailable: false,
      schemaSource: 'none',
      definedPathCount: 0,
      scannedReferenceCount: 0,
      validReferenceCount: 0,
      findings: [],
      ejsErrors: [],
    };
  }

  const definedPaths = collectSchemaPathIndex(tree).map((p) => p.path);
  const findings: PathAuditFinding[] = [];
  const ejsErrors: Array<{ sourceLabel: string; message: string }> = [];
  let scannedReferenceCount = 0;
  let validReferenceCount = 0;
  let findingSeq = 0;

  const inspectRefs = (
    sourceKind: PathAuditSourceKind,
    sourceLabel: string,
    sourceId: string,
    refs: readonly ExtractedPathRef[],
  ) => {
    for (const ref of refs) {
      scannedReferenceCount++;
      const normalized = normalizeVariablePathSegments(ref.path);
      const res = matchPathAgainstZodTree(tree, ref.path);
      if (res.valid) {
        validReferenceCount++;
      } else {
        findings.push({
          id: `audit_${++findingSeq}`,
          severity: 'error',
          sourceKind,
          sourceLabel,
          sourceId,
          rawReference: ref.rawReference,
          normalizedPath: normalized.normalizedPath,
          reason: res.reason,
          suggestions: findClosestSuggestions(normalized.normalizedPath, definedPaths),
        });
      }
    }
  };

  // 1. Primary Worldbook entries + EJS syntax check
  const initVarEntry = findInitVarWorldbookEntry(asset);
  const wbEntries = getSortedWorldbookEntries(asset);
  for (const entry of wbEntries) {
    if (initVarEntry && entry.uid === initVarEntry.uid) continue;
    const label = `世界书 uid=${entry.uid}「${entry.comment || '未命名'}」`;
    const refs = extractVariableReferencesFromText(entry.content ?? '', {
      includeBareUpdateVariableOps: true,
    });
    inspectRefs('worldbook', label, String(entry.uid), refs);

    if (/<%[\s\S]*?%>/.test(entry.content ?? '')) {
      const ejsCheck = evaluateLightweightEjs(entry.content ?? '', { stat_data: {} });
      for (const err of ejsCheck.errors) {
        ejsErrors.push({ sourceLabel: label, message: err });
      }
    }
  }

  // 2. [InitVar] keys vs Schema (only when Schema is authoritative MVU_ZOD)
  if (schemaSource === 'mvu_zod' && initVarEntry) {
    const parsedInit = parseCardInitVar(asset);
    if (parsedInit.parseError) {
      findings.push({
        id: `audit_${++findingSeq}`,
        severity: 'error',
        sourceKind: 'initvar',
        sourceLabel: `[InitVar] (uid=${initVarEntry.uid})`,
        sourceId: String(initVarEntry.uid),
        rawReference: '[InitVar]',
        normalizedPath: '',
        reason: parsedInit.parseError,
        suggestions: [],
      });
    } else {
      const initPaths = collectObjectLeafPaths(parsedInit.data);
      for (const p of initPaths) {
        scannedReferenceCount++;
        const res = matchPathAgainstZodTree(tree, p);
        if (res.valid) {
          validReferenceCount++;
        } else {
          findings.push({
            id: `audit_${++findingSeq}`,
            severity: 'warning',
            sourceKind: 'initvar',
            sourceLabel: `[InitVar] (uid=${initVarEntry.uid})`,
            sourceId: String(initVarEntry.uid),
            rawReference: p,
            normalizedPath: p,
            reason: `[InitVar] 中的键「${p}」未在 Zod Schema 中声明（${res.reason}）`,
            suggestions: findClosestSuggestions(p, definedPaths),
          });
        }
      }
    }
  }

  // 3. Card-scoped Regexes
  for (const rx of getCardScopedRegexes(asset.card)) {
    const label = `局部正则「${rx.scriptName || rx.id}」`;
    const refs = extractVariableReferencesFromText(rx.replaceString ?? '');
    inspectRefs('regex', label, rx.id, refs);
  }

  // 4. Card-scoped Scripts (skip the MVU loader & Schema definition script itself)
  const scriptsInfo = normalizeCardScriptsReadOnly(asset.card);
  for (const sc of scriptsInfo.scripts) {
    if (mvuState.schemaScript && sc.id === mvuState.schemaScript.id) continue;
    if (mvuState.loaderScript && sc.id === mvuState.loaderScript.id) continue;
    if (sc.isProtectedLarge) continue;
    const label = `卡内脚本「${sc.name}」`;
    const refs = extractVariableReferencesFromText(sc.content);
    inspectRefs('script', label, sc.id, refs);
  }

  return {
    schemaAvailable: true,
    schemaSource,
    definedPathCount: definedPaths.length,
    scannedReferenceCount,
    validReferenceCount,
    findings,
    ejsErrors,
  };
}

/**
 * Formats cross-asset audit findings into a concise diagnostic prompt for AI patching.
 */
export function formatAuditFindingsForChat(audit: CrossAssetPathAuditResult): string {
  const lines: string[] = [
    '跨资产变量路径体检发现以下问题，请核对当前 MVU Schema 与各资产引用，并在改卡模式下给出最小 `<cw_patch>` 修复提案：',
  ];
  for (const f of audit.findings.slice(0, 20)) {
    const sug = f.suggestions.length > 0 ? `（相近有效路径：${f.suggestions.join(' / ')}）` : '';
    lines.push(`- [${f.sourceLabel}] 引用 \`${f.rawReference}\` -> ${f.reason}${sug}`);
  }
  for (const e of audit.ejsErrors.slice(0, 8)) {
    lines.push(`- [${e.sourceLabel}] EJS 语法错误：${e.message}`);
  }
  return lines.join('\n');
}

// --- Lightweight Zero-Eval EJS (`ST-Prompt-Template`) Evaluator & Snippets ---

export interface EjsSnippetTemplate {
  id: string;
  label: string;
  description: string;
  build: (varPath: string) => string;
}

export const WORLDBOOK_EJS_SNIPPETS: readonly EjsSnippetTemplate[] = [
  {
    id: 'ejs_if_gte',
    label: '数值大于等于条件',
    description: '当数值变量达到阈值时注入世界书段落',
    build: (p) =>
      `<%_ if (getvar('stat_data.${p}') >= 50) { _%>\n在此填写满足条件时注入的内容\n<%_ } _%>`,
  },
  {
    id: 'ejs_if_eq_else',
    label: '字符串/枚举双分支',
    description: '按变量值切换不同世界书分支内容',
    build: (p) =>
      `<%_ if (getvar('stat_data.${p}') === '开心') { _%>\n分支 A 内容\n<%_ } else { _%>\n分支 B 内容\n<%_ } _%>`,
  },
  {
    id: 'ejs_if_bool',
    label: '布尔开关条件',
    description: '当剧情标记为真时激活段落',
    build: (p) =>
      `<%_ if (getvar('stat_data.${p}')) { _%>\n标记开启时注入的内容\n<%_ } _%>`,
  },
  {
    id: 'ejs_output',
    label: '输出变量值',
    description: '直接渲染变量当前值到提示词中',
    build: (p) => `<%= getvar('stat_data.${p}') %>`,
  },
];

export interface LightweightEjsResult {
  output: string;
  errors: string[];
  undefinedReads: string[];
}

export function getVariableValueByPath(
  variables: Record<string, unknown>,
  rawPath: string,
): { found: boolean; value: unknown } {
  const { rootNamespace, segments } = normalizeVariablePathSegments(rawPath);
  let rootObj: unknown = variables;

  if (rootNamespace === 'stat_data') {
    rootObj = 'stat_data' in variables ? variables.stat_data : variables;
  } else if (rootNamespace === 'display_data') {
    rootObj =
      'display_data' in variables
        ? variables.display_data
        : 'stat_data' in variables
          ? variables.stat_data
          : variables;
  } else if (rootNamespace === 'delta_data') {
    rootObj = 'delta_data' in variables ? variables.delta_data : {};
  } else if ('stat_data' in variables && !(segments[0] in variables)) {
    rootObj = variables.stat_data;
  }

  let cursor: unknown = rootObj;
  for (const seg of segments) {
    if (cursor === null || cursor === undefined) {
      return { found: false, value: undefined };
    }
    if (Array.isArray(cursor)) {
      if (seg === 'length') return { found: true, value: cursor.length };
      const idx = Number.parseInt(seg, 10);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cursor.length) {
        return { found: false, value: undefined };
      }
      cursor = cursor[idx];
      continue;
    }
    if (typeof cursor === 'object') {
      const rec = cursor as Record<string, unknown>;
      if (!(seg in rec)) {
        return { found: false, value: undefined };
      }
      cursor = rec[seg];
      continue;
    }
    if (typeof cursor === 'string' && seg === 'length') {
      return { found: true, value: cursor.length };
    }
    return { found: false, value: undefined };
  }

  return { found: true, value: cursor };
}

// Pure zero-eval recursive-descent expression evaluator for EJS conditions & outputs
type ExprToken =
  | { type: 'str'; value: string }
  | { type: 'num'; value: number }
  | { type: 'bool'; value: boolean }
  | { type: 'null' }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'punct'; value: string };

function tokenizeEjsExpr(expr: string): ExprToken[] {
  const tokens: ExprToken[] = [];
  let i = 0;
  const len = expr.length;

  while (i < len) {
    const ch = expr[i];
    if (/\s/.test(ch)) { i++; continue; }

    if (ch === '\'' || ch === '"') {
      const q = ch;
      let val = '';
      i++;
      while (i < len && expr[i] !== q) {
        if (expr[i] === '\\' && i + 1 < len) {
          val += expr[i + 1];
          i += 2;
        } else {
          val += expr[i++];
        }
      }
      if (i >= len) throw new Error('EJS 表达式中存在未闭合字符串');
      i++;
      tokens.push({ type: 'str', value: val });
      continue;
    }

    if (/\d/.test(ch) || (ch === '-' && /\d/.test(expr[i + 1] ?? '') && (tokens.length === 0 || tokens[tokens.length - 1].type === 'op' || tokens[tokens.length - 1].type === 'punct'))) {
      let end = i + 1;
      while (end < len && /[\d.]/.test(expr[end])) end++;
      tokens.push({ type: 'num', value: Number(expr.slice(i, end)) });
      i = end;
      continue;
    }

    const three = expr.slice(i, i + 3);
    if (three === '===' || three === '!==') {
      tokens.push({ type: 'op', value: three });
      i += 3;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === '==' || two === '!=' || two === '>=' || two === '<=' || two === '&&' || two === '||') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if (ch === '>' || ch === '<' || ch === '!' || ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')' || ch === ',' || ch === '.') {
      tokens.push({ type: 'punct', value: ch });
      i++;
      continue;
    }

    const idMatch = expr.slice(i).match(/^[\p{ID_Start}$_][\p{ID_Continue}$]*/u);
    if (idMatch) {
      const word = idMatch[0];
      i += word.length;
      if (word === 'true') tokens.push({ type: 'bool', value: true });
      else if (word === 'false') tokens.push({ type: 'bool', value: false });
      else if (word === 'null' || word === 'undefined') tokens.push({ type: 'null' });
      else tokens.push({ type: 'ident', value: word });
      continue;
    }

    throw new Error(`EJS 表达式包含不支持的字符 "${ch}"`);
  }

  return tokens;
}

function evaluateSafeEjsExpression(
  expr: string,
  variables: Record<string, unknown>,
  undefinedReads: Set<string>,
): unknown {
  const tokens = tokenizeEjsExpr(expr);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseOr = (): unknown => {
    let left = parseAnd();
    while (peek()?.type === 'op' && (peek() as { value: string }).value === '||') {
      consume();
      const right = parseAnd();
      left = Boolean(left) ? left : right;
    }
    return left;
  };

  const parseAnd = (): unknown => {
    let left = parseEquality();
    while (peek()?.type === 'op' && (peek() as { value: string }).value === '&&') {
      consume();
      const right = parseEquality();
      left = Boolean(left) ? right : left;
    }
    return left;
  };

  const parseEquality = (): unknown => {
    let left = parseComparison();
    while (
      peek()?.type === 'op' &&
      ['===', '!==', '==', '!='].includes((peek() as { value: string }).value)
    ) {
      const op = (consume() as { value: string }).value;
      const right = parseComparison();
      if (op === '===') left = left === right;
      else if (op === '!==') left = left !== right;
      else if (op === '==') left = left == right; // eslint-disable-line eqeqeq
      else left = left != right; // eslint-disable-line eqeqeq
    }
    return left;
  };

  const parseComparison = (): unknown => {
    let left = parseAdditive();
    while (
      peek()?.type === 'op' &&
      ['>', '<', '>=', '<='].includes((peek() as { value: string }).value)
    ) {
      const op = (consume() as { value: string }).value;
      const right = parseAdditive();
      const a = Number(left);
      const b = Number(right);
      if (op === '>') left = a > b;
      else if (op === '<') left = a < b;
      else if (op === '>=') left = a >= b;
      else left = a <= b;
    }
    return left;
  };

  const parseAdditive = (): unknown => {
    let left = parseUnary();
    while (peek()?.type === 'op' && ['+', '-'].includes((peek() as { value: string }).value)) {
      const op = (consume() as { value: string }).value;
      const right = parseUnary();
      if (op === '+') {
        left =
          typeof left === 'string' || typeof right === 'string'
            ? `${String(left ?? '')}${String(right ?? '')}`
            : Number(left) + Number(right);
      } else {
        left = Number(left) - Number(right);
      }
    }
    return left;
  };

  const parseUnary = (): unknown => {
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '!') {
      consume();
      return !parseUnary();
    }
    return parsePostfix();
  };

  const parsePostfix = (): unknown => {
    let val = parsePrimary();
    while (peek()?.type === 'punct' && (peek() as { value: string }).value === '.') {
      consume();
      const prop = consume();
      if (!prop || prop.type !== 'ident') {
        throw new Error('EJS 属性访问语法无效');
      }
      if (prop.value === 'length') {
        val = typeof val === 'string' || Array.isArray(val) ? val.length : 0;
      } else if (prop.value === 'includes' && peek()?.type === 'punct' && (peek() as { value: string }).value === '(') {
        consume();
        const arg = parseOr();
        const close = consume();
        if (!close || close.type !== 'punct' || close.value !== ')') {
          throw new Error('EJS includes() 缺少右括号');
        }
        if (Array.isArray(val)) val = val.includes(arg);
        else if (typeof val === 'string') val = val.includes(String(arg ?? ''));
        else val = false;
      } else if (val && typeof val === 'object') {
        val = (val as Record<string, unknown>)[prop.value];
      } else {
        val = undefined;
      }
    }
    return val;
  };

  const parsePrimary = (): unknown => {
    const tok = consume();
    if (!tok) throw new Error('EJS 表达式意外结束');

    if (tok.type === 'str' || tok.type === 'num' || tok.type === 'bool') {
      return tok.value;
    }
    if (tok.type === 'null') return null;

    if (tok.type === 'punct' && tok.value === '(') {
      const inner = parseOr();
      const close = consume();
      if (!close || close.type !== 'punct' || close.value !== ')') {
        throw new Error('EJS 表达式缺少闭合右括号');
      }
      return inner;
    }

    if (tok.type === 'ident') {
      // Handle `getvar('stat_data.xxx')` / `Number(...)` / `String(...)`
      if (peek()?.type === 'punct' && (peek() as { value: string }).value === '(') {
        consume();
        const args: unknown[] = [];
        if (!(peek()?.type === 'punct' && (peek() as { value: string }).value === ')')) {
          args.push(parseOr());
          while (peek()?.type === 'punct' && (peek() as { value: string }).value === ',') {
            consume();
            args.push(parseOr());
          }
        }
        const close = consume();
        if (!close || close.type !== 'punct' || close.value !== ')') {
          throw new Error(`EJS 函数调用 ${tok.value}() 缺少右括号`);
        }

        if (tok.value === 'getvar' || tok.value === 'get_message_variable') {
          const path = String(args[0] ?? '');
          const lookup = getVariableValueByPath(variables, path);
          if (!lookup.found) {
            undefinedReads.add(path);
            return args.length >= 2 ? args[1] : undefined;
          }
          return lookup.value;
        }
        if (tok.value === 'Number') return Number(args[0]);
        if (tok.value === 'String') return String(args[0] ?? '');
        if (tok.value === 'Boolean') return Boolean(args[0]);
        throw new Error(`轻量 EJS 仅支持 getvar / Number / String / Boolean，不支持调用 ${tok.value}()`);
      }

      // Direct variable lookup (e.g. `stat_data.xxx`)
      const lookup = getVariableValueByPath(variables, tok.value);
      return lookup.found ? lookup.value : undefined;
    }

    throw new Error('EJS 表达式语法无法解析');
  };

  const result = parseOr();
  if (pos < tokens.length) {
    throw new Error('EJS 表达式末尾存在多余符号');
  }
  return result;
}

/**
 * Pure zero-eval lightweight EJS (`ST-Prompt-Template`) template evaluator
 * supporting `<%_ if (...) { _%>`, `<%_ } else if (...) { _%>`, `<%_ } else { _%>`,
 * `<%_ } _%>`, and `<%= expr %>` for worldbook & sandbox preview.
 */
export function evaluateLightweightEjs(
  template: string,
  variables: Record<string, unknown>,
): LightweightEjsResult {
  if (!template.includes('<%')) {
    return { output: template, errors: [], undefinedReads: [] };
  }

  const errors: string[] = [];
  const undefinedReads = new Set<string>();

  const tagRegex = /<%([_=-]?)([\s\S]*?)([_-]?)%>/g;
  interface BranchFrame {
    parentActive: boolean;
    anyMatched: boolean;
    currentActive: boolean;
  }
  const stack: BranchFrame[] = [];
  const isActive = () => stack.every((f) => f.currentActive);

  let out = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(template)) !== null) {
    const rawText = template.slice(lastIndex, match.index);
    const openMod = match[1];
    const code = match[2].trim();
    const closeMod = match[3];
    lastIndex = tagRegex.lastIndex;

    if (isActive()) {
      out += openMod === '_' ? rawText.replace(/[ \t]+$/, '') : rawText;
    }

    if (openMod === '=' || openMod === '-') {
      if (isActive()) {
        try {
          const val = evaluateSafeEjsExpression(code, variables, undefinedReads);
          out += val === undefined || val === null ? '' : String(val);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
      continue;
    }

    // Control tags (`if`, `else if`, `else`, `}`)
    const ifMatch = code.match(/^if\s*\(([\s\S]+)\)\s*\{$/);
    if (ifMatch) {
      const parentActive = isActive();
      let cond = false;
      if (parentActive) {
        try {
          cond = Boolean(evaluateSafeEjsExpression(ifMatch[1], variables, undefinedReads));
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
      stack.push({
        parentActive,
        anyMatched: cond,
        currentActive: parentActive && cond,
      });
    } else {
      const elseIfMatch = code.match(/^\}\s*else\s+if\s*\(([\s\S]+)\)\s*\{$/);
      if (elseIfMatch) {
        const top = stack[stack.length - 1];
        if (!top) {
          errors.push('EJS 出现多余的 `else if`，缺少对应的 `if`');
        } else if (!top.parentActive || top.anyMatched) {
          top.currentActive = false;
        } else {
          let cond = false;
          try {
            cond = Boolean(evaluateSafeEjsExpression(elseIfMatch[1], variables, undefinedReads));
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err));
          }
          top.anyMatched = cond;
          top.currentActive = cond;
        }
      } else if (/^\}\s*else\s*\{$/.test(code)) {
        const top = stack[stack.length - 1];
        if (!top) {
          errors.push('EJS 出现多余的 `else`，缺少对应的 `if`');
        } else {
          top.currentActive = top.parentActive && !top.anyMatched;
          top.anyMatched = true;
        }
      } else if (code === '}') {
        if (stack.length === 0) {
          errors.push('EJS 出现多余的闭合 `}`');
        } else {
          stack.pop();
        }
      } else if (code) {
        errors.push(`轻量 EJS 暂不支持控制语句: "${code.slice(0, 60)}"`);
      }
    }

    if (closeMod === '_' && template[lastIndex] === '\n') {
      lastIndex += 1;
    } else if (closeMod === '_' && template.slice(lastIndex, lastIndex + 2) === '\r\n') {
      lastIndex += 2;
    }
  }

  const tail = template.slice(lastIndex);
  if (tail.includes('<%')) {
    errors.push('检测到未闭合的 `<%` EJS 标签');
  }
  if (stack.length > 0) {
    errors.push(`存在 ${stack.length} 处未闭合的 EJS \`if { ... }\` 代码块`);
  }
  if (isActive()) {
    out += tail;
  }

  return {
    output: out,
    errors,
    undefinedReads: Array.from(undefinedReads),
  };
}
