import type { BoundAssetState } from '@/types';
import { getCardScopedRegexes, getCardAlternateGreetings, getCardTextField, getSortedWorldbookEntries } from './cardCatalogBuilder';
import { auditCrossAssetVariablePaths, extractVariableReferencesFromText, matchPathAgainstZodTree } from './mvuPathAuditor';
import { resolveCardMvuState } from './mvuScaffold';
import type { ZodFieldNode } from './mvuZodParser';
import { parseTemplateHeader } from './templateDirectives';
import { traceBook } from './worldbookTopology';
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

// Sample only simple numeric comparisons. Never evaluate user-provided code.
export function sampleStageRanges(code: string): string[] {
  const ranges = new Map<string, Array<Array<{ op: string; bound: number }>>>();
  const normalized = code.replace(/getvar\(\s*['"]([\w.\u3400-\u9fff]+)['"]\s*\)/g, '$1');
  for (const [, condition] of normalized.matchAll(/\bif\s*\(([^()]*)\)/g)) {
    const parts = condition.split('&&').map(term =>
      /^\s*([\w$.\u3400-\u9fff]+)\s*(<=|>=|<|>|===?)\s*(-?\d+(?:\.\d+)?)\s*$/.exec(term));
    const key = parts[0]?.[1];
    if (!key || parts.some(p => p?.[1] !== key)) continue;
    const list = ranges.get(key) ?? [];
    list.push(parts.map(p => ({ op: p![2], bound: Number(p![3]) })));
    ranges.set(key, list);
  }
  const warnings: string[] = [];
  for (const [key, branches] of ranges) {
    if (branches.length < 2) continue;
    const bounds = [...new Set(branches.flat().map(c => c.bound))].sort((a,b) => a - b);
    const samples = [...bounds, ...bounds.slice(1).map((v,i) => (bounds[i] + v) / 2)];
    const seen = new Set<string>();
    for (const x of samples) {
      const count = branches.filter(terms => terms.every(({ op, bound: b }) =>
        op === '<' ? x < b : op === '<=' ? x <= b : op === '>' ? x > b : op === '>=' ? x >= b : x === b)).length;
      const issue = count > 1 ? '区间重叠' : !count && !/\belse\s*\{/.test(code) ? '区间空缺' : '';
      if (issue && !seen.has(issue)) {
        warnings.push(key + ' = ' + x + ' 时可能出现' + issue + '，请核对阶段条件。');
        seen.add(issue);
      }
    }
  }
  return warnings;
}

export function inspectMarkup(text: string, replacement: boolean): string[] {
  const warnings = new Set<string>();
  if (replacement) {
    for (const [, script, body] of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (/type\s*=\s*["']?text\/plain/i.test(script)) continue;
      if (/\$(?:\d+|<[^>]+>)/.test(body)) warnings.add('脚本中的 $数字 或命名捕获会先被酒馆替换，未匹配值可能消失。');
      if (/["'\x60][^\n"'\x60]*\$(?:\d+|<[^>]+>)/.test(body)) warnings.add('捕获值直接拼进 JS 字符串，可能破坏语法。建议用 text/plain 数据岛。');
    }
  }
  for (const [, css] of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    if (/(?:^|[{},])\s*(?:\*|html|body|p|div|button|input|span|a|h[1-6]|textarea|img|table|ul|li|pre|code)(?=\s*[{,:])/im.test(css)) {
      warnings.add('存在裸标签或全局样式选择器，可能影响其他楼层。');
    }
  }
  if (/~{3}html|\x60{3}html|<iframe\b|<html\b/i.test(text)) {
    if (/\d(?:\.\d+)?vh\b/i.test(text)) warnings.add('楼层 iframe 使用 vh，可能导致高度反馈循环。');
    if (/(?:html|body|:root|#(?:app|root)|\.container)\s*\{[^}]*position\s*:\s*(absolute|fixed)|<body[^>]*position\s*:\s*(absolute|fixed)/i.test(text)) {
      warnings.add('iframe 根容器使用绝对或固定定位，可能无法撑开楼层。');
    }
  }
  return [...warnings];
}

export function inspectCard(asset: BoundAssetState, user = 'User') {
  const entries = getSortedWorldbookEntries(asset);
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
    for (const key of [...keys, ...(e.keysecondary ?? [])]) {
      if (/^\/.+\/[a-z]*$/i.test(key)) jobs.push({ label, pattern: key });
    }
    const header = parseTemplateHeader(e.content ?? '');
    const template = (problem: string) => add('模板', label, problem, e.uid);
    header.warnings.forEach(template);
    const code = [...header.body.matchAll(/<%([\s\S]*?)%>/g)].map(m => m[1]).join('\n');
    if (/\b(?:const|let|await)\b/.test(code) && !/^@@private(?:\s|$)/.test(e.content)) template('使用局部声明或 await 时，首行应为 @@private。');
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
  for (const edge of traceBook(entries, { char: getCardTextField(asset.card, 'name'), user })) {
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
