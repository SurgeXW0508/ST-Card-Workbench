import type { BoundAssetState, RawWorldbookEntry, StandaloneWorldbookState } from '@/types';
import { getCardScopedRegexes, getCardAlternateGreetings, getCardTextField, getSortedWorldbookEntries } from './cardCatalogBuilder';
import { auditCrossAssetVariablePaths, extractVariableReferencesFromText, matchPathAgainstZodTree } from './mvuPathAuditor';
import { resolveCardMvuState } from './mvuScaffold';
import type { ZodFieldNode } from './mvuZodParser';
import { parseTemplateHeader } from './templateDirectives';
import { getSortedStandaloneWorldbookEntries, traceBook } from './worldbookTopology';
import { parseWorldbookSlashRegex } from './worldbookDefaults';
import type { Probe } from './regexProbe';

export interface CardIssue {
  category: string;
  label: string;
  problem: string;
  uid?: number;
}

function schemaIssues(root: ZodFieldNode) {
  const issues: string[] = [];
  function visit(node: ZodFieldNode, path: string) {
    const seen = new Set<string>();
    if (node.kind === 'boolean' && node.coerce) issues.push(path + ' 使用 z.coerce.boolean()，字符串 "false" 会变为真。');
    if (node.kind === 'raw_expr') {
      if (/\bz\.coerce\.boolean\s*\(/.test(node.rawExpr ?? '')) issues.push(path + ' 含布尔强制转换。');
      if (/\.(?:passthrough|strict)\s*\(/.test(node.rawExpr ?? '')) {
        issues.push(path + ' 使用了 Zod 4 已移除的 .passthrough() / .strict()，请改用 z.looseObject / z.strictObject。');
      }
      return;
    }
    for (const child of node.children ?? []) {
      const name = path + '.' + child.key;
      if (seen.has(child.key)) issues.push(name + ' 同层重复定义，前一个键会被覆盖。');
      seen.add(child.key);
      if (node.defaultMode === 'prefault' && JSON.stringify(node.defaultValue) === '{}' &&
          !child.optional && (!child.defaultMode || child.defaultMode === 'none') && child.kind !== 'raw_expr') {
        issues.push(name + ' 在父对象 prefault({}) 下缺少默认值。');
      }
      visit(child, name);
    }
    if (node.valueNode) visit(node.valueNode, path + '[*]');
    if (node.itemNode) visit(node.itemNode, path + '[]');
  }
  visit(root, 'stat_data');
  return issues;
}

interface RangeTerm {
  op: '<' | '<=' | '>' | '>=' | '==' | '===';
  bound: number;
}

function evalRangeTerms(terms: readonly RangeTerm[], x: number): boolean {
  return terms.every(({ op, bound: b }) =>
    op === '<' ? x < b : op === '<=' ? x <= b : op === '>' ? x > b : op === '>=' ? x >= b : x === b);
}

function branchDirection(terms: readonly RangeTerm[]): 'upper' | 'lower' | 'other' {
  if (terms.length !== 1) return 'other';
  const op = terms[0].op;
  if (op === '<' || op === '<=') return 'upper';
  if (op === '>' || op === '>=') return 'lower';
  return 'other';
}

function skipBalanced(src: string, start: number, openCh: string, closeCh: string): number {
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i + 2);
      i = nl < 0 ? src.length : nl;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 1;
      continue;
    }
    if (ch === openCh) depth++;
    else if (ch === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function extractIfChains(code: string): Array<{ conditions: string[]; hasElse: boolean }> {
  const chains: Array<{ conditions: string[]; hasElse: boolean }> = [];
  const skipWs = (pos: number): number => {
    let i = pos;
    while (i < code.length) {
      if (/\s/.test(code[i])) { i++; continue; }
      if (code[i] === '/' && code[i + 1] === '/') {
        const nl = code.indexOf('\n', i + 2);
        i = nl < 0 ? code.length : nl + 1;
        continue;
      }
      if (code[i] === '/' && code[i + 1] === '*') {
        const end = code.indexOf('*/', i + 2);
        i = end < 0 ? code.length : end + 2;
        continue;
      }
      break;
    }
    return i;
  };
  const matchKw = (pos: number, kw: string): boolean => {
    if (!code.startsWith(kw, pos)) return false;
    const prev = pos > 0 ? code[pos - 1] : ' ';
    const next = code[pos + kw.length] ?? ' ';
    return !/[\w$]/.test(prev) && !/[\w$]/.test(next);
  };
  const skipBody = (pos: number): number => {
    const start = skipWs(pos);
    if (start >= code.length) return start;
    if (code[start] === '{') {
      const end = skipBalanced(code, start, '{', '}');
      return end < 0 ? code.length : end + 1;
    }
    const semi = code.indexOf(';', start);
    const nl = code.indexOf('\n', start);
    const cut = semi >= 0 && (nl < 0 || semi < nl) ? semi + 1 : nl >= 0 ? nl + 1 : code.length;
    return cut;
  };

  let i = 0;
  let quote: string | null = null;
  let escaped = false;
  while (i < code.length) {
    const ch = code[i];
    if (quote) {
      if (escaped) { escaped = false; i++; continue; }
      if (ch === '\\') { escaped = true; i++; continue; }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; i++; continue; }
    if (ch === '/' && code[i + 1] === '/') {
      const nl = code.indexOf('\n', i + 2);
      i = nl < 0 ? code.length : nl + 1;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      i = end < 0 ? code.length : end + 2;
      continue;
    }
    if (matchKw(i, 'if')) {
      const lp = skipWs(i + 2);
      if (code[lp] === '(') {
        const rp = skipBalanced(code, lp, '(', ')');
        if (rp > lp) {
          const conditions = [code.slice(lp + 1, rp)];
          let hasElse = false;
          let cursor = skipBody(rp + 1);
          while (cursor < code.length) {
            const after = skipWs(cursor);
            if (!matchKw(after, 'else')) break;
            const afterElse = skipWs(after + 4);
            if (matchKw(afterElse, 'if')) {
              const elp = skipWs(afterElse + 2);
              if (code[elp] !== '(') break;
              const erp = skipBalanced(code, elp, '(', ')');
              if (erp <= elp) break;
              conditions.push(code.slice(elp + 1, erp));
              cursor = skipBody(erp + 1);
            } else {
              hasElse = true;
              cursor = skipBody(afterElse);
              break;
            }
          }
          chains.push({ conditions, hasElse });
          i = cursor;
          continue;
        }
      }
    }
    i++;
  }
  return chains;
}

function parseNumericBranchCondition(rawCond: string): { key: string; terms: RangeTerm[] } | null {
  const normalized = rawCond
    .replace(/Number\(\s*getvar\(\s*['"]([^'"]+)['"]\s*\)\s*(?:\?\?|\|\|)\s*-?\d+(?:\.\d+)?\s*\)/g, '$1')
    .replace(/Number\(\s*getvar\(\s*['"]([^'"]+)['"]\s*\)\s*\)/g, '$1')
    .replace(/getvar\(\s*['"]([^'"]+)['"]\s*\)/g, '$1')
    .replace(/\(\s*([\w$.\-\u3400-\u9fff]+)\s*(?:\?\?|\|\|)\s*-?\d+(?:\.\d+)?\s*\)/g, '$1');
  if (normalized.includes('||')) return null;

  const flip: Record<string, RangeTerm['op']> = { '<': '>', '<=': '>=', '>': '<', '>=': '<=', '==': '==', '===': '===' };
  const terms: RangeTerm[] = [];
  let key: string | null = null;
  for (const part of normalized.split('&&')) {
    const clean = part.trim().replace(/^\((.+)\)$/, '$1').trim();
    const fwd = /^([\w$.\-\u3400-\u9fff]+)\s*(<=|>=|<|>|===?)\s*(-?\d+(?:\.\d+)?)$/.exec(clean);
    const rev = !fwd ? /^(-?\d+(?:\.\d+)?)\s*(<=|>=|<|>|===?)\s*([\w$.\-\u3400-\u9fff]+)$/.exec(clean) : null;
    if (!fwd && !rev) return null;
    const termKey = fwd ? fwd[1] : rev![3];
    const op = (fwd ? fwd[2] : flip[rev![2]]) as RangeTerm['op'];
    const bound = Number(fwd ? fwd[3] : rev![1]);
    if (!key) key = termKey;
    else if (key !== termKey) return null;
    terms.push({ op, bound });
  }
  return key && terms.length ? { key, terms } : null;
}

// Sample only simple numeric comparisons per if/else-if chain. Never evaluate user-provided code.
export function sampleStageRanges(code: string): string[] {
  const warnings: string[] = [];
  for (const chain of extractIfChains(code)) {
    if (chain.conditions.length < 2) continue;
    const parsed = chain.conditions.map(parseNumericBranchCondition);
    const key = parsed[0]?.key;
    if (!key || parsed.some(p => !p || p.key !== key)) continue;
    const branches = parsed.map(p => p!.terms);
    const bounds = [...new Set(branches.flat().map(c => c.bound))].sort((a, b) => a - b);
    const innerSamples = [...bounds, ...bounds.slice(1).map((v, i) => (bounds[i] + v) / 2)];
    const fullSamples = [bounds[0] - 1, ...innerSamples, bounds[bounds.length - 1] + 1];

    const exclusiveMatches = branches.map((terms, idx) =>
      fullSamples.filter(x =>
        evalRangeTerms(terms, x) && branches.slice(0, idx).every(prev => !evalRangeTerms(prev, x)),
      ),
    );

    const seen = new Set<string>();
    for (let idx = 1; idx < branches.length; idx++) {
      if (exclusiveMatches[idx].length === 0 && !seen.has('区间重叠')) {
        const sampleX = branches[idx][0].bound;
        warnings.push(key + ' = ' + sampleX + ' 时可能出现区间重叠（后续分支被前序条件完全覆盖），请核对阶段条件。');
        seen.add('区间重叠');
      }
    }

    for (const x of innerSamples) {
      const matched = branches
        .map((terms, idx) => ({ idx, terms }))
        .filter(({ terms }) => evalRangeTerms(terms, x));

      if (matched.length > 1 && !seen.has('区间重叠')) {
        let accidentalOverlap = false;
        for (let a = 0; a < matched.length && !accidentalOverlap; a++) {
          for (let b = a + 1; b < matched.length; b++) {
            const dirA = branchDirection(matched[a].terms);
            const dirB = branchDirection(matched[b].terms);
            const isShortCircuitLadder = dirA !== 'other' && dirA === dirB && exclusiveMatches[matched[b].idx].length > 0;
            if (!isShortCircuitLadder) {
              accidentalOverlap = true;
              break;
            }
          }
        }
        if (accidentalOverlap) {
          warnings.push(key + ' = ' + x + ' 时可能出现区间重叠，请核对阶段条件。');
          seen.add('区间重叠');
        }
      } else if (matched.length === 0 && !chain.hasElse && !seen.has('区间空缺')) {
        warnings.push(key + ' = ' + x + ' 时可能出现区间空缺，请核对阶段条件。');
        seen.add('区间空缺');
      }
    }
  }
  return warnings;
}

export function inspectMarkup(text: string, replacement: boolean): string[] {
  const warnings = new Set<string>();
  const isIsolatedIframeDoc = /~{3}html|\x60{3}html|<iframe\b|<html\b|<!doctype\s+html/i.test(text);
  if (replacement) {
    for (const [, script, body] of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (/type\s*=\s*["']?text\/plain/i.test(script)) continue;
      if (/\$(?:\d+|<[^>]+>)/.test(body)) warnings.add('脚本中的 $数字 或命名捕获会先被酒馆替换，未匹配值可能消失。');
      if (/["'][^\n"']*\$(?:\d+|<[^>]+>)|`[^`]*\$(?:\d+|<[^>]+>)/.test(body)) {
        warnings.add('捕获值直接拼进 JS 字符串，可能破坏语法。建议用 text/plain 数据岛。');
      }
    }
  }
  if (!isIsolatedIframeDoc) {
    for (const [, css] of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
      if (/(?:^|[{},])\s*(?:\*|html|body|p|div|button|input|span|a|h[1-6]|textarea|img|table|ul|li|pre|code)(?=\s*[{,:>+~]|\s+[a-z.#\[*])/im.test(css)) {
        warnings.add('存在裸标签或全局样式选择器，可能影响其他楼层。');
      }
    }
  }
  if (isIsolatedIframeDoc) {
    if (/\d(?:\.\d+)?vh\b/i.test(text)) warnings.add('楼层 iframe 使用 vh，可能导致高度反馈循环。');
    if (/(?:html|body|:root|#(?:app|root)|\.container)\s*\{[^}]*position\s*:\s*(absolute|fixed)|<body[^>]*position\s*:\s*(absolute|fixed)/i.test(text)) {
      warnings.add('iframe 根容器使用绝对或固定定位，可能无法撑开楼层。');
    }
  }
  return [...warnings];
}

function inspectWorldbookEntries(
  entries: RawWorldbookEntry[],
  names: { char: string; user: string },
): { issues: CardIssue[]; jobs: Probe[] } {
  const issues: CardIssue[] = [];
  const jobs: Probe[] = [];
  const add = (category: string, label: string, problem: string, uid?: number) =>
    issues.push({ category, label, problem, uid });

  for (const e of entries) {
    const label = '#' + e.uid + ' ' + e.comment;
    const warn = (problem: string) => add('世界书', label, problem, e.uid);
    const keys = (e.key ?? []).filter(k => k.trim());
    if (!e.constant && !e.disable) {
      if (e.scanDepth === 0) warn('扫描深度为 0，无法通过主词或递归激活。继承全局请留空。');
      if (!keys.length) warn('绿灯条目没有主关键词。');
      if (!e.selective && e.keysecondary?.some(k => k.trim())) warn('未启用 selective，副关键词会被忽略。');
      if (keys.some(k => /(?:档案|设定)$/.test(k))) warn('主词带目录后缀「档案 / 设定」，正文可能无法直接命中。');
      if (e.matchWholeWords && keys.some(k => /[\u3400-\u9fff]/.test(k))) warn('中文整词匹配遇相邻英文字母、数字或下划线可能失效。');
    }
    for (const rawKey of [...keys, ...(e.keysecondary ?? [])]) {
      const trimmed = rawKey.trim();
      const slashMatch = /^\/([\s\S]+?)\/([gimsuy]*)$/.exec(trimmed);
      if (slashMatch && !/(^|[^\\])\//.test(slashMatch[1])) {
        if (parseWorldbookSlashRegex(trimmed)) jobs.push({ label, pattern: trimmed });
        else warn('正则关键词无法编译，将被酒馆退化为纯文本匹配：' + trimmed);
      }
    }
    const header = parseTemplateHeader(e.content ?? '');
    const template = (problem: string) => add('模板', label, problem, e.uid);
    header.warnings.forEach(template);
    const code = [...header.body.matchAll(/<%([\s\S]*?)%>/g)].map(m => m[1]).join('\n');
    if (/\b(?:const|let|await)\b/.test(code) && !header.directives.has('private')) template('使用局部声明或 await 时，头部应包含 @@private。');
    if (header.directives.has('if')) {
      const condition = header.directives.get('if')!;
      if (!condition || (/^[\w$\u3400-\u9fff]+(?:\s*(?:[<>!=]|$))/.test(condition) && !/^(?:true|false|\d+)\b/.test(condition))) {
        template('@@if 缺少表达式或直接引用可能未定义的标识符。');
      }
    }
    if (!e.disable && !e.constant && /\belse\b/.test(code) && /\bif\s*\(/.test(code)) template('绿灯多阶段分支可能因未命中关键词而整段跳过。');
    sampleStageRanges(code).forEach(template);
    for (const problem of inspectMarkup(header.body, false)) add('前端', label, problem, e.uid);
  }

  const graph = new Map<number, number[]>();
  for (const edge of traceBook(entries, names)) {
    if (!edge.blocked) {
      const next = graph.get(edge.from) ?? [];
      next.push(edge.to);
      graph.set(edge.from, next);
    }
  }
  const stack = new Set<number>();
  const visited = new Set<number>();
  function walk(uid: number) {
    if (stack.has(uid)) {
      const path = [...stack];
      warnCycle(path.slice(path.indexOf(uid)).concat(uid));
      return;
    }
    if (visited.has(uid)) return;
    visited.add(uid);
    stack.add(uid);
    for (const next of graph.get(uid) ?? []) walk(next);
    stack.delete(uid);
  }
  function warnCycle(path: number[]) {
    add('世界书', '#' + path[0], '可能循环触发：' + path.join(' → ') + '。检查双向防递归设置。', path[0]);
  }
  for (const uid of graph.keys()) walk(uid);

  return { issues, jobs };
}

/**
 * Pure standalone worldbook static audit (Phase 7B):
 * - Zero fake RawCharacterCard; skips card MVU schema, card regexes, and greetings.
 */
export function inspectStandaloneWorldbook(
  standaloneWorldbook: StandaloneWorldbookState,
  user = 'User',
) {
  const entries = getSortedStandaloneWorldbookEntries(standaloneWorldbook);
  return inspectWorldbookEntries(entries, { char: '', user });
}

export function inspectCard(asset: BoundAssetState, user = 'User') {
  const entries = getSortedWorldbookEntries(asset);
  const wbReport = inspectWorldbookEntries(entries, {
    char: getCardTextField(asset.card, 'name'),
    user,
  });
  const issues: CardIssue[] = [...wbReport.issues];
  const jobs: Probe[] = [...wbReport.jobs];
  const add = (category: string, label: string, problem: string, uid?: number) =>
    issues.push({ category, label, problem, uid });

  const state = resolveCardMvuState(asset);
  if (state.schemaParseError) add('Schema', 'MVU', state.schemaParseError);
  if (state.parsedSchema) {
    for (const problem of schemaIssues(state.parsedSchema.root)) add('Schema', 'MVU', problem);
  }
  const paths = auditCrossAssetVariablePaths(asset);
  for (const item of paths.findings) {
    add('变量路径', item.sourceLabel, item.normalizedPath + ' · ' + item.reason,
      item.sourceKind === 'worldbook' ? Number(item.sourceId) : undefined);
  }
  for (const rx of getCardScopedRegexes(asset.card)) {
    const label = rx.scriptName || rx.id;
    jobs.push({ label, pattern: rx.findRegex });
    for (const problem of inspectMarkup(rx.replaceString ?? '', true)) add('正则与前端', label, problem);
  }
  const greetings = [getCardTextField(asset.card, 'first_mes'), ...getCardAlternateGreetings(asset.card)];
  greetings.forEach((text, i) => {
    const label = i ? '备选开场 ' + i : '主开场';
    for (const problem of inspectMarkup(text, false)) add('前端', label, problem);
    if (!state.activeTree) return;
    for (const ref of extractVariableReferencesFromText(text, { includeBareUpdateVariableOps: true })) {
      const match = matchPathAgainstZodTree(state.activeTree, ref.path);
      if (!match.valid) add('变量路径', label, ref.path + ' · ' + match.reason);
    }
  });
  return { issues, jobs, pathCount: paths.scannedReferenceCount, schemaAvailable: paths.schemaAvailable };
}
