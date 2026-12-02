import { generateSafeId } from './fingerprint';

export type ZodNodeKind =
  | 'object'
  | 'record'
  | 'array'
  | 'number'
  | 'string'
  | 'boolean'
  | 'enum'
  | 'raw_expr';

export interface ZodFieldNode {
  id: string;
  key: string;
  kind: ZodNodeKind;
  /** `z.looseObject(...)` vs `z.object(...)` */
  loose?: boolean;
  /** `z.coerce.number()` / `z.coerce.boolean()` */
  coerce?: boolean;
  /** `.int()` on numbers */
  isInt?: boolean;
  /** `.min(n)` or `_.clamp(v, min, max)` min */
  min?: number;
  /** `.max(n)` or `_.clamp(v, min, max)` max */
  max?: number;
  /** Whether numeric range uses `.transform(v => _.clamp(v, min, max))` */
  clamp?: boolean;
  /** Enum string literals for `z.enum([...])` */
  enumValues?: string[];
  /** Extra `.or(z.literal(...))` union literals */
  orLiterals?: Array<string | number | boolean>;
  defaultMode?: 'none' | 'default' | 'prefault';
  defaultValue?: unknown;
  optional?: boolean;
  description?: string;
  /** For `object`: arbitrary-depth child properties */
  children?: ZodFieldNode[];
  /** For `record`: `z.partialRecord` flag, key schema expr, and value schema node */
  recordPartial?: boolean;
  recordKeyExpr?: string;
  valueNode?: ZodFieldNode;
  /** For `array`: item schema node */
  itemNode?: ZodFieldNode;
  /** For `raw_expr`: exact preserved source text for unrecognized complex chains */
  rawExpr?: string;
  /** Original parsed source expression used for verbatim emission when subtree is untouched */
  sourceExpr?: string;
  /** Deterministic parse-time signature of own attributes & direct child identity/order */
  parsedSignature?: string;
}

export interface ParsedMvuZodScript {
  ok: true;
  source: string;
  exprStart: number;
  exprEnd: number;
  root: ZodFieldNode;
  hasRegisterCall: boolean;
}

export interface FailedMvuZodScript {
  ok: false;
  error: string;
}

export type MvuZodParseResult = ParsedMvuZodScript | FailedMvuZodScript;

export interface SchemaPathInfo {
  /** Path relative to `stat_data`, e.g. `主角.好感度` or `背包[*]` */
  path: string;
  kind: ZodNodeKind;
  description?: string;
  defaultValue?: unknown;
  min?: number;
  max?: number;
  enumValues?: string[];
  optional?: boolean;
}

export interface ZodValidationIssue {
  path: string;
  message: string;
}

// --- Low-Level Balanced JS/TS Expression Scanner (Zero Heavy Dependencies) ---

function skipWhitespaceAndComments(src: string, pos: number): number {
  let i = pos;
  const len = src.length;
  while (i < len) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < len && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    break;
  }
  return i;
}

function scanStringLiteral(src: string, start: number): number {
  const quote = src[start];
  let i = start + 1;
  const len = src.length;
  while (i < len) {
    const ch = src[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (quote === '`' && ch === '$' && src[i + 1] === '{') {
      i = scanBalanced(src, i + 1, '{', '}');
      continue;
    }
    if (ch === quote) {
      return i + 1;
    }
    i++;
  }
  return len;
}

function scanBalanced(src: string, start: number, open: string, close: string): number {
  let depth = 0;
  let i = start;
  const len = src.length;
  while (i < len) {
    const ch = src[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      i = scanStringLiteral(src, i);
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < len && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (ch === open) {
      depth++;
    } else if (ch === close) {
      depth--;
      if (depth === 0) {
        return i + 1;
      }
    }
    i++;
  }
  return len;
}

function splitTopLevelByComma(inner: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let depthParen = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let i = 0;
  const len = inner.length;

  while (i < len) {
    const ch = inner[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      i = scanStringLiteral(inner, i);
      continue;
    }
    if (ch === '/' && inner[i + 1] === '/') {
      i += 2;
      while (i < len && inner[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && inner[i + 1] === '*') {
      i += 2;
      while (i < len && !(inner[i] === '*' && inner[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen--;
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace--;
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket--;
    else if (ch === ',' && depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
      const piece = inner.slice(start, i).trim();
      if (piece) parts.push(piece);
      start = i + 1;
    }
    i++;
  }

  const tail = inner.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function stripLeadingTrailingComments(expr: string): string {
  const start = skipWhitespaceAndComments(expr, 0);
  let end = expr.length;
  // Trim trailing whitespace and single-line comments carefully
  while (end > start) {
    const trimmed = expr.slice(start, end).trimEnd();
    if (trimmed.endsWith('*/')) {
      // Find matching /* outside strings
      let i = start;
      let lastBlockStart = -1;
      while (i < trimmed.length) {
        const ch = trimmed[i];
        if (ch === '\'' || ch === '"' || ch === '`') {
          i = scanStringLiteral(trimmed, i);
          continue;
        }
        if (ch === '/' && trimmed[i + 1] === '*') {
          const commentStart = i;
          i += 2;
          while (i < trimmed.length && !(trimmed[i] === '*' && trimmed[i + 1] === '/')) i++;
          i += 2;
          if (i === trimmed.length) {
            lastBlockStart = commentStart;
          }
          continue;
        }
        i++;
      }
      if (lastBlockStart >= 0) {
        end = lastBlockStart;
        continue;
      }
    }
    return trimmed;
  }
  return '';
}

function parseJsStringLiteral(raw: string): { ok: true; value: string } | { ok: false } {
  const t = stripLeadingTrailingComments(raw);
  if (t.length < 2) return { ok: false };
  const quote = t[0];
  if ((quote !== '\'' && quote !== '"' && quote !== '`') || t[t.length - 1] !== quote) {
    return { ok: false };
  }
  if (quote === '`' && t.includes('${')) {
    return { ok: false };
  }
  // Ensure there is no unescaped closing quote earlier
  if (scanStringLiteral(t, 0) !== t.length) {
    return { ok: false };
  }
  let out = '';
  for (let i = 1; i < t.length - 1; i++) {
    const ch = t[i];
    if (ch === '\\' && i + 1 < t.length - 1) {
      const next = t[i + 1];
      if (next === 'n') { out += '\n'; i++; continue; }
      if (next === 'r') { out += '\r'; i++; continue; }
      if (next === 't') { out += '\t'; i++; continue; }
      if (next === '\\') { out += '\\'; i++; continue; }
      if (next === '\'' || next === '"' || next === '`') { out += next; i++; continue; }
      if (next === 'u' && /^[0-9a-fA-F]{4}/.test(t.slice(i + 2, i + 6))) {
        out += String.fromCharCode(parseInt(t.slice(i + 2, i + 6), 16));
        i += 5;
        continue;
      }
    }
    out += ch;
  }
  return { ok: true, value: out };
}

function parseSafeLiteralValue(raw: string): { ok: true; value: unknown } | { ok: false } {
  const t = stripLeadingTrailingComments(raw);
  if (!t) return { ok: false };
  if (t === 'true') return { ok: true, value: true };
  if (t === 'false') return { ok: true, value: false };
  if (t === 'null') return { ok: true, value: null };
  if (/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)) {
    const num = Number(t);
    if (Number.isFinite(num)) return { ok: true, value: num };
  }
  const str = parseJsStringLiteral(t);
  if (str.ok) return str;

  if (t.startsWith('[') && t.endsWith(']') && scanBalanced(t, 0, '[', ']') === t.length) {
    const parts = splitTopLevelByComma(t.slice(1, -1));
    const arr: unknown[] = [];
    for (const part of parts) {
      const parsed = parseSafeLiteralValue(part);
      if (!parsed.ok) return { ok: false };
      arr.push(parsed.value);
    }
    return { ok: true, value: arr };
  }

  if (t.startsWith('{') && t.endsWith('}') && scanBalanced(t, 0, '{', '}') === t.length) {
    const entries = splitTopLevelByComma(t.slice(1, -1));
    const obj: Record<string, unknown> = {};
    for (const entry of entries) {
      const parsedEntry = splitObjectProperty(entry);
      if (!parsedEntry) return { ok: false };
      const val = parseSafeLiteralValue(parsedEntry.valueExpr);
      if (!val.ok) return { ok: false };
      obj[parsedEntry.key] = val.value;
    }
    return { ok: true, value: obj };
  }

  return { ok: false };
}

function splitObjectProperty(prop: string): { key: string; valueExpr: string } | null {
  const cleaned = stripLeadingTrailingComments(prop);
  if (!cleaned) return null;

  let i = 0;
  let key = '';
  if (cleaned[0] === '\'' || cleaned[0] === '"') {
    const strEnd = scanStringLiteral(cleaned, 0);
    const parsedKey = parseJsStringLiteral(cleaned.slice(0, strEnd));
    if (!parsedKey.ok) return null;
    key = parsedKey.value;
    i = skipWhitespaceAndComments(cleaned, strEnd);
  } else {
    const m = cleaned.match(/^([\p{ID_Start}$_][\p{ID_Continue}$-]*)/u);
    if (!m) return null;
    key = m[1];
    i = skipWhitespaceAndComments(cleaned, m[0].length);
  }

  if (cleaned[i] !== ':') return null;
  const valueExpr = stripLeadingTrailingComments(cleaned.slice(i + 1));
  if (!valueExpr) return null;
  return { key, valueExpr };
}

interface ChainCall {
  method: string;
  argsRaw: string;
}

interface ParsedZodChain {
  basePrefix: string;
  baseMethod: string;
  baseArgsRaw: string;
  calls: ChainCall[];
}

function parseZodCallChain(rawExpr: string): ParsedZodChain | null {
  const expr = stripLeadingTrailingComments(rawExpr);
  // Match `z.<method>(` or `z.coerce.<method>(`
  const m = expr.match(/^(z(?:\.coerce)?)\.([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
  if (!m) return null;

  const basePrefix = m[1];
  const baseMethod = m[2];
  const openParenIdx = m[0].length - 1;
  const closeEnd = scanBalanced(expr, openParenIdx, '(', ')');
  if (closeEnd <= openParenIdx + 1 || expr[closeEnd - 1] !== ')') return null;
  const baseArgsRaw = expr.slice(openParenIdx + 1, closeEnd - 1);

  const calls: ChainCall[] = [];
  let pos = skipWhitespaceAndComments(expr, closeEnd);

  while (pos < expr.length) {
    if (expr[pos] !== '.') {
      return null;
    }
    pos = skipWhitespaceAndComments(expr, pos + 1);
    const nameMatch = expr.slice(pos).match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    if (!nameMatch) {
      return null;
    }
    const method = nameMatch[1];
    const callOpenIdx = pos + nameMatch[0].length - 1;
    const callCloseEnd = scanBalanced(expr, callOpenIdx, '(', ')');
    if (callCloseEnd <= callOpenIdx + 1 || expr[callCloseEnd - 1] !== ')') {
      return null;
    }
    const argsRaw = expr.slice(callOpenIdx + 1, callCloseEnd - 1);
    calls.push({ method, argsRaw });
    pos = skipWhitespaceAndComments(expr, callCloseEnd);
  }

  return { basePrefix, baseMethod, baseArgsRaw, calls };
}

function tryParseClampTransform(argsRaw: string): { min: number; max: number } | null {
  const cleaned = stripLeadingTrailingComments(argsRaw);
  const m = cleaned.match(
    /^(?:\(?\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\)?\s*=>\s*_\.clamp\(\s*\1\s*,\s*(-?(?:\d+\.?\d*|\.\d+))\s*,\s*(-?(?:\d+\.?\d*|\.\d+))\s*\)|function\s*\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\)\s*\{\s*return\s+_\.clamp\(\s*\4\s*,\s*(-?(?:\d+\.?\d*|\.\d+))\s*,\s*(-?(?:\d+\.?\d*|\.\d+))\s*\)\s*;?\s*\})$/,
  );
  if (!m) return null;
  const minStr = m[2] ?? m[5];
  const maxStr = m[3] ?? m[6];
  const min = Number(minStr);
  const max = Number(maxStr);
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return { min, max };
}

function computeZodNodeSelfSignature(node: ZodFieldNode): string {
  return JSON.stringify({
    kind: node.kind,
    loose: Boolean(node.loose),
    coerce: Boolean(node.coerce),
    isInt: Boolean(node.isInt),
    min: node.min ?? null,
    max: node.max ?? null,
    clamp: Boolean(node.clamp),
    enumValues: node.enumValues ?? null,
    orLiterals: node.orLiterals ?? null,
    defaultMode: node.defaultMode ?? 'none',
    defaultValue: node.defaultValue === undefined ? '__UNDEF__' : node.defaultValue,
    optional: Boolean(node.optional),
    description: node.description ?? '',
    recordPartial: Boolean(node.recordPartial),
    recordKeyExpr: node.recordKeyExpr ?? '',
    rawExpr: node.rawExpr ?? '',
    children: node.kind === 'object' ? (node.children ?? []).map((c) => [c.id, c.key]) : null,
    valueNodeId: node.kind === 'record' ? (node.valueNode?.id ?? null) : null,
    itemNodeId: node.kind === 'array' ? (node.itemNode?.id ?? null) : null,
  });
}

function attachParsedSnapshot(node: ZodFieldNode, sourceExpr: string): ZodFieldNode {
  node.sourceExpr = sourceExpr;
  node.parsedSignature = computeZodNodeSelfSignature(node);
  return node;
}

function isZodSubtreeUnchanged(node: ZodFieldNode): boolean {
  if (typeof node.sourceExpr !== 'string' || typeof node.parsedSignature !== 'string') {
    return false;
  }
  if (computeZodNodeSelfSignature(node) !== node.parsedSignature) {
    return false;
  }
  if (node.kind === 'object') {
    return (node.children ?? []).every((child) => isZodSubtreeUnchanged(child));
  }
  if (node.kind === 'record') {
    return node.valueNode ? isZodSubtreeUnchanged(node.valueNode) : true;
  }
  if (node.kind === 'array') {
    return node.itemNode ? isZodSubtreeUnchanged(node.itemNode) : true;
  }
  return true;
}

function reindentMultilineExpr(sourceExpr: string, indentLevel: number): string {
  const trimmed = sourceExpr.trim();
  if (!trimmed.includes('\n')) return trimmed;
  const lines = trimmed.split('\n');
  let minIndent = Infinity;
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const match = lines[i].match(/^[ \t]*/);
    const len = match ? match[0].length : 0;
    if (len < minIndent) minIndent = len;
  }
  if (!Number.isFinite(minIndent)) minIndent = 0;
  const targetIndent = '  '.repeat(indentLevel);
  const out: string[] = [lines[0]];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) {
      out.push('');
    } else {
      out.push(`${targetIndent}${lines[i].slice(minIndent)}`);
    }
  }
  return out.join('\n');
}

function makeRawExprNode(key: string, originalExpr: string): ZodFieldNode {
  const cleaned = stripLeadingTrailingComments(originalExpr);
  const node: ZodFieldNode = {
    id: generateSafeId('zn'),
    key,
    kind: 'raw_expr',
    rawExpr: cleaned,
  };
  return attachParsedSnapshot(node, cleaned);
}

/**
 * Recursively parses a single Zod expression into a `ZodFieldNode`.
 * Any unrecognized complex chain (e.g. custom `.transform`, `.superRefine`) degrades
 * strictly at the individual node level (`kind: 'raw_expr'`) while preserving sibling nodes!
 */
export function parseZodFieldExpression(key: string, rawExpr: string): ZodFieldNode {
  const cleaned = stripLeadingTrailingComments(rawExpr);
  const chain = parseZodCallChain(cleaned);
  if (!chain) {
    return makeRawExprNode(key, cleaned);
  }

  const node: ZodFieldNode = {
    id: generateSafeId('zn'),
    key,
    kind: 'raw_expr',
    defaultMode: 'none',
  };

  // 1. Parse base constructor
  if (chain.basePrefix === 'z' && (chain.baseMethod === 'object' || chain.baseMethod === 'looseObject')) {
    const arg = stripLeadingTrailingComments(chain.baseArgsRaw);
    if (!arg.startsWith('{') || !arg.endsWith('}') || scanBalanced(arg, 0, '{', '}') !== arg.length) {
      return makeRawExprNode(key, cleaned);
    }
    const props = splitTopLevelByComma(arg.slice(1, -1));
    const children: ZodFieldNode[] = [];
    for (const prop of props) {
      const split = splitObjectProperty(prop);
      if (!split) {
        // Cannot split object syntax (e.g. spread `...other`) -> degrade this object node safely
        return makeRawExprNode(key, cleaned);
      }
      children.push(parseZodFieldExpression(split.key, split.valueExpr));
    }
    node.kind = 'object';
    node.loose = chain.baseMethod === 'looseObject';
    node.children = children;
  } else if (
    chain.basePrefix === 'z' &&
    (chain.baseMethod === 'record' || chain.baseMethod === 'partialRecord')
  ) {
    const args = splitTopLevelByComma(chain.baseArgsRaw);
    if (args.length === 1) {
      node.kind = 'record';
      node.recordPartial = chain.baseMethod === 'partialRecord';
      node.recordKeyExpr = 'z.string()';
      node.valueNode = parseZodFieldExpression('*', args[0]);
    } else if (args.length === 2) {
      node.kind = 'record';
      node.recordPartial = chain.baseMethod === 'partialRecord';
      node.recordKeyExpr = stripLeadingTrailingComments(args[0]);
      node.valueNode = parseZodFieldExpression('*', args[1]);
    } else {
      return makeRawExprNode(key, cleaned);
    }
  } else if (chain.basePrefix === 'z' && chain.baseMethod === 'array') {
    const args = splitTopLevelByComma(chain.baseArgsRaw);
    if (args.length !== 1) return makeRawExprNode(key, cleaned);
    node.kind = 'array';
    node.itemNode = parseZodFieldExpression('[0]', args[0]);
  } else if (chain.baseMethod === 'number' && !stripLeadingTrailingComments(chain.baseArgsRaw)) {
    node.kind = 'number';
    node.coerce = chain.basePrefix === 'z.coerce';
  } else if (chain.baseMethod === 'string' && !stripLeadingTrailingComments(chain.baseArgsRaw) && chain.basePrefix === 'z') {
    node.kind = 'string';
  } else if (chain.baseMethod === 'boolean' && !stripLeadingTrailingComments(chain.baseArgsRaw)) {
    node.kind = 'boolean';
    node.coerce = chain.basePrefix === 'z.coerce';
  } else if (chain.basePrefix === 'z' && chain.baseMethod === 'enum') {
    const args = splitTopLevelByComma(chain.baseArgsRaw);
    if (args.length !== 1) return makeRawExprNode(key, cleaned);
    const parsedArr = parseSafeLiteralValue(args[0]);
    if (!parsedArr.ok || !Array.isArray(parsedArr.value) || !parsedArr.value.every((v) => typeof v === 'string')) {
      return makeRawExprNode(key, cleaned);
    }
    node.kind = 'enum';
    node.enumValues = [...(parsedArr.value as string[])];
  } else {
    return makeRawExprNode(key, cleaned);
  }

  // 2. Parse chain modifiers; any unrecognized modifier degrades ONLY this node to `raw_expr`
  let explicitMin: number | undefined;
  let explicitMax: number | undefined;
  let clampRange: { min: number; max: number } | null = null;

  for (const call of chain.calls) {
    if (call.method === 'describe') {
      const parsed = parseJsStringLiteral(call.argsRaw);
      if (!parsed.ok) return makeRawExprNode(key, cleaned);
      node.description = parsed.value;
      continue;
    }

    if (call.method === 'optional') {
      if (stripLeadingTrailingComments(call.argsRaw)) return makeRawExprNode(key, cleaned);
      node.optional = true;
      continue;
    }

    if (call.method === 'default' || call.method === 'prefault') {
      const parsed = parseSafeLiteralValue(call.argsRaw);
      if (!parsed.ok) return makeRawExprNode(key, cleaned);
      node.defaultMode = call.method;
      node.defaultValue = parsed.value;
      continue;
    }

    if (call.method === 'int' && node.kind === 'number') {
      if (stripLeadingTrailingComments(call.argsRaw)) return makeRawExprNode(key, cleaned);
      node.isInt = true;
      continue;
    }

    if ((call.method === 'min' || call.method === 'max') && node.kind === 'number') {
      const args = splitTopLevelByComma(call.argsRaw);
      // Guard (§2.2 item 2): `.min(n, "custom msg")` (>1 arg) degrades safely to `raw_expr`
      if (args.length !== 1) return makeRawExprNode(key, cleaned);
      const parsed = parseSafeLiteralValue(args[0]);
      if (!parsed.ok || typeof parsed.value !== 'number') return makeRawExprNode(key, cleaned);
      if (call.method === 'min') {
        if (explicitMin !== undefined) return makeRawExprNode(key, cleaned);
        if (clampRange && clampRange.min !== parsed.value) return makeRawExprNode(key, cleaned);
        explicitMin = parsed.value;
        node.min = parsed.value;
      } else {
        if (explicitMax !== undefined) return makeRawExprNode(key, cleaned);
        if (clampRange && clampRange.max !== parsed.value) return makeRawExprNode(key, cleaned);
        explicitMax = parsed.value;
        node.max = parsed.value;
      }
      continue;
    }

    if (call.method === 'transform' && node.kind === 'number') {
      const clamp = tryParseClampTransform(call.argsRaw);
      if (!clamp || clampRange !== null) {
        return makeRawExprNode(key, cleaned);
      }
      // Guard (§2.2 item 2): never allow `_.clamp` to silently override discordant `.min`/`.max`
      if (
        (explicitMin !== undefined && explicitMin !== clamp.min) ||
        (explicitMax !== undefined && explicitMax !== clamp.max)
      ) {
        return makeRawExprNode(key, cleaned);
      }
      clampRange = clamp;
      node.min = clamp.min;
      node.max = clamp.max;
      node.clamp = true;
      continue;
    }

    if (call.method === 'or') {
      const litChain = parseZodCallChain(call.argsRaw);
      if (
        !litChain ||
        litChain.basePrefix !== 'z' ||
        litChain.baseMethod !== 'literal' ||
        litChain.calls.length > 0
      ) {
        return makeRawExprNode(key, cleaned);
      }
      const litVal = parseSafeLiteralValue(litChain.baseArgsRaw);
      if (
        !litVal.ok ||
        (typeof litVal.value !== 'string' &&
          typeof litVal.value !== 'number' &&
          typeof litVal.value !== 'boolean')
      ) {
        return makeRawExprNode(key, cleaned);
      }
      if (!node.orLiterals) node.orLiterals = [];
      node.orLiterals.push(litVal.value);
      continue;
    }

    // Any other modifier (.superRefine, .refine, custom .transform, .catch, etc.) -> node-level raw_expr
    return makeRawExprNode(key, cleaned);
  }

  return attachParsedSnapshot(node, cleaned);
}

/**
 * Locates `export const Schema = ...` (or `const Schema = ...`) in a card script
 * and parses its Zod schema expression while preserving exact surrounding offsets.
 */
export function parseMvuZodScript(source: string): MvuZodParseResult {
  if (typeof source !== 'string' || !source.trim()) {
    return { ok: false, error: '脚本内容为空' };
  }

  const declRegex = /\b(?:export\s+)?const\s+Schema\s*=/g;
  const match = declRegex.exec(source);
  if (!match) {
    return { ok: false, error: '未在脚本中找到 `export const Schema = ...` 声明' };
  }

  const exprStart = skipWhitespaceAndComments(source, match.index + match[0].length);
  if (exprStart >= source.length) {
    return { ok: false, error: 'Schema 声明后缺少表达式' };
  }

  // Scan the full expression until top-level `;` or top-level statement boundary
  let i = exprStart;
  const len = source.length;
  let depthParen = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let exprEnd = len;

  while (i < len) {
    const ch = source[i];
    if (ch === '\'' || ch === '"' || ch === '`') {
      i = scanStringLiteral(source, i);
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen--;
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace--;
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket--;
    else if (depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
      if (ch === ';') {
        exprEnd = i;
        break;
      }
      // Handle semicolon-less ASI followed by `$(` or `registerMvuSchema(` or `export `
      if (ch === '\n') {
        const nextPos = skipWhitespaceAndComments(source, i + 1);
        const nextSlice = source.slice(nextPos);
        if (
          nextSlice.startsWith('$(') ||
          nextSlice.startsWith('registerMvuSchema') ||
          nextSlice.startsWith('export ') ||
          nextSlice.startsWith('const ') ||
          nextSlice.startsWith('let ') ||
          nextSlice.startsWith('function ')
        ) {
          exprEnd = i;
          break;
        }
      }
    }
    i++;
  }

  const rawSchemaExpr = source.slice(exprStart, exprEnd).trimEnd();
  const actualExprEnd = exprStart + rawSchemaExpr.length;
  const root = parseZodFieldExpression('Schema', rawSchemaExpr);

  if (root.kind !== 'object') {
    return {
      ok: false,
      error: '顶层 Schema 必须是 `z.object({...})` 或 `z.looseObject({...})` 结构',
    };
  }

  return {
    ok: true,
    source,
    exprStart,
    exprEnd: actualExprEnd,
    root,
    hasRegisterCall: /\bregisterMvuSchema\s*\(/.test(source),
  };
}

// --- Deterministic Zod Code Emitter ---

function formatPropertyKey(key: string): string {
  if (/^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(key)) {
    return key;
  }
  return JSON.stringify(key);
}

function formatLiteralJs(value: unknown): string {
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return String(value);
  }
  return JSON.stringify(value);
}

export function emitZodFieldExpression(node: ZodFieldNode, indentLevel = 0): string {
  // §2.2 item 1: Unchanged nodes & subtrees emit their exact original parsed `sourceExpr`
  if (isZodSubtreeUnchanged(node) && typeof node.sourceExpr === 'string') {
    return reindentMultilineExpr(node.sourceExpr, indentLevel);
  }

  const indent = '  '.repeat(indentLevel);
  const childIndent = '  '.repeat(indentLevel + 1);

  if (node.kind === 'raw_expr') {
    return (node.rawExpr ?? 'z.any()').trim();
  }

  let expr = '';

  switch (node.kind) {
    case 'object': {
      const fnName = node.loose ? 'z.looseObject' : 'z.object';
      const children = node.children ?? [];
      if (children.length === 0) {
        expr = `${fnName}({})`;
      } else {
        const lines = children.map(
          (child) =>
            `${childIndent}${formatPropertyKey(child.key)}: ${emitZodFieldExpression(child, indentLevel + 1)},`,
        );
        expr = `${fnName}({\n${lines.join('\n')}\n${indent}})`;
      }
      break;
    }

    case 'record': {
      const fnName = node.recordPartial ? 'z.partialRecord' : 'z.record';
      const keyExpr = node.recordKeyExpr?.trim() || 'z.string()';
      const valNode = node.valueNode ?? createDefaultZodField('*', 'string');
      expr = `${fnName}(${keyExpr}, ${emitZodFieldExpression(valNode, indentLevel)})`;
      break;
    }

    case 'array': {
      const itemNode = node.itemNode ?? createDefaultZodField('[0]', 'string');
      expr = `z.array(${emitZodFieldExpression(itemNode, indentLevel)})`;
      break;
    }

    case 'number': {
      expr = node.coerce ? 'z.coerce.number()' : 'z.number()';
      if (node.isInt) expr += '.int()';
      if (node.clamp && typeof node.min === 'number' && typeof node.max === 'number') {
        expr += `.transform((v) => _.clamp(v, ${node.min}, ${node.max}))`;
      } else {
        if (typeof node.min === 'number') expr += `.min(${node.min})`;
        if (typeof node.max === 'number') expr += `.max(${node.max})`;
      }
      break;
    }

    case 'string': {
      expr = 'z.string()';
      break;
    }

    case 'boolean': {
      expr = node.coerce ? 'z.coerce.boolean()' : 'z.boolean()';
      break;
    }

    case 'enum': {
      // §2.2 item 2: Preserve legal empty string `""` enum options (only fallback if array is empty)
      const vals = (node.enumValues ?? []).filter((v) => typeof v === 'string');
      const list = vals.length > 0 ? vals : ['默认'];
      expr = `z.enum([${list.map((v) => JSON.stringify(v)).join(', ')}])`;
      break;
    }
  }

  if (Array.isArray(node.orLiterals)) {
    for (const lit of node.orLiterals) {
      expr += `.or(z.literal(${formatLiteralJs(lit)}))`;
    }
  }

  if (node.optional) {
    expr += '.optional()';
  }

  if (node.defaultMode === 'prefault' && node.defaultValue !== undefined) {
    expr += `.prefault(${formatLiteralJs(node.defaultValue)})`;
  } else if (node.defaultMode === 'default' && node.defaultValue !== undefined) {
    expr += `.default(${formatLiteralJs(node.defaultValue)})`;
  }

  if (typeof node.description === 'string' && node.description.length > 0) {
    expr += `.describe(${JSON.stringify(node.description)})`;
  }

  return expr;
}

/**
 * Splices an updated `ZodFieldNode` tree back into the original script source,
 * preserving imports, custom helpers, comments, and `registerMvuSchema(Schema)` untouched.
 */
export function emitMvuZodScript(parsed: ParsedMvuZodScript, nextRoot: ZodFieldNode): string {
  const nextExpr = emitZodFieldExpression(nextRoot, 0);
  return `${parsed.source.slice(0, parsed.exprStart)}${nextExpr}${parsed.source.slice(parsed.exprEnd)}`;
}

export function createDefaultZodField(key: string, kind: ZodNodeKind): ZodFieldNode {
  const id = generateSafeId('zn');
  switch (kind) {
    case 'object':
      return { id, key, kind: 'object', children: [], defaultMode: 'prefault', defaultValue: {} };
    case 'record':
      return {
        id,
        key,
        kind: 'record',
        recordKeyExpr: 'z.string()',
        valueNode: {
          id: generateSafeId('zn'),
          key: '*',
          kind: 'number',
          coerce: true,
          defaultMode: 'prefault',
          defaultValue: 0,
        },
        defaultMode: 'prefault',
        defaultValue: {},
      };
    case 'array':
      return {
        id,
        key,
        kind: 'array',
        itemNode: {
          id: generateSafeId('zn'),
          key: '[0]',
          kind: 'string',
          defaultMode: 'none',
        },
        defaultMode: 'prefault',
        defaultValue: [],
      };
    case 'number':
      return {
        id,
        key,
        kind: 'number',
        coerce: true,
        min: 0,
        max: 100,
        clamp: true,
        defaultMode: 'prefault',
        defaultValue: 0,
      };
    case 'boolean':
      return { id, key, kind: 'boolean', coerce: true, defaultMode: 'prefault', defaultValue: false };
    case 'enum':
      return {
        id,
        key,
        kind: 'enum',
        enumValues: ['选项A', '选项B'],
        defaultMode: 'prefault',
        defaultValue: '选项A',
      };
    case 'raw_expr':
      return { id, key, kind: 'raw_expr', rawExpr: 'z.string()' };
    case 'string':
    default:
      return { id, key, kind: 'string', defaultMode: 'prefault', defaultValue: '' };
  }
}

// --- Schema Path Index, Default Data Derivation & Runtime Validation ---

export function collectSchemaPathIndex(
  root: ZodFieldNode,
  prefix = '',
): SchemaPathInfo[] {
  const out: SchemaPathInfo[] = [];

  const walk = (node: ZodFieldNode, currentPath: string) => {
    if (currentPath) {
      out.push({
        path: currentPath,
        kind: node.kind,
        description: node.description,
        defaultValue: node.defaultValue,
        min: node.min,
        max: node.max,
        enumValues: node.enumValues ? [...node.enumValues] : undefined,
        optional: node.optional,
      });
    }

    if (node.kind === 'object' && Array.isArray(node.children)) {
      for (const child of node.children) {
        const nextPath = currentPath ? `${currentPath}.${child.key}` : child.key;
        walk(child, nextPath);
      }
    } else if (node.kind === 'record' && node.valueNode) {
      const nextPath = currentPath ? `${currentPath}[*]` : '[*]';
      walk(node.valueNode, nextPath);
    } else if (node.kind === 'array' && node.itemNode) {
      const nextPath = currentPath ? `${currentPath}[*]` : '[*]';
      walk(node.itemNode, nextPath);
    }
  };

  walk(root, prefix);
  return out;
}

export function deriveDefaultDataFromZodTree(node: ZodFieldNode): unknown {
  if (node.kind === 'object') {
    const base: Record<string, unknown> =
      node.defaultValue && typeof node.defaultValue === 'object' && !Array.isArray(node.defaultValue)
        ? JSON.parse(JSON.stringify(node.defaultValue))
        : {};
    for (const child of node.children ?? []) {
      if (!(child.key in base)) {
        base[child.key] = deriveDefaultDataFromZodTree(child);
      }
    }
    return base;
  }

  if (node.defaultMode && node.defaultMode !== 'none' && node.defaultValue !== undefined) {
    return JSON.parse(JSON.stringify(node.defaultValue));
  }

  switch (node.kind) {
    case 'record':
      return {};
    case 'array':
      return [];
    case 'number':
      return typeof node.min === 'number' ? node.min : 0;
    case 'boolean':
      return false;
    case 'enum':
      return node.enumValues?.[0] ?? '';
    case 'string':
      return '';
    case 'raw_expr':
    default:
      return '';
  }
}

export function validateDataAgainstZodTree(
  root: ZodFieldNode,
  data: unknown,
  basePath = 'stat_data',
): ZodValidationIssue[] {
  const issues: ZodValidationIssue[] = [];

  const check = (node: ZodFieldNode, value: unknown, path: string) => {
    if (value === undefined) {
      if (node.optional || (node.defaultMode && node.defaultMode !== 'none')) {
        return;
      }
      issues.push({ path, message: '缺少必填字段' });
      return;
    }

    if (node.orLiterals && node.orLiterals.includes(value as string | number | boolean)) {
      return;
    }

    switch (node.kind) {
      case 'raw_expr':
        return;

      case 'object': {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          issues.push({ path, message: '期望为对象 (object)' });
          return;
        }
        const rec = value as Record<string, unknown>;
        for (const child of node.children ?? []) {
          check(child, rec[child.key], `${path}.${child.key}`);
        }
        return;
      }

      case 'record': {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          issues.push({ path, message: '期望为键值字典 (record)' });
          return;
        }
        if (node.valueNode) {
          for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            check(node.valueNode, v, `${path}.${k}`);
          }
        }
        return;
      }

      case 'array': {
        if (!Array.isArray(value)) {
          issues.push({ path, message: '期望为数组 (array)' });
          return;
        }
        if (node.itemNode) {
          value.forEach((item, idx) => {
            check(node.itemNode!, item, `${path}[${idx}]`);
          });
        }
        return;
      }

      case 'number': {
        const num = node.coerce ? Number(value) : value;
        if (typeof num !== 'number' || !Number.isFinite(num)) {
          issues.push({ path, message: `期望为数字，当前值 "${String(value)}" 无效` });
          return;
        }
        if (node.isInt && !Number.isInteger(num)) {
          issues.push({ path, message: `期望为整数，当前值 ${num}` });
        }
        if (typeof node.min === 'number' && num < node.min) {
          issues.push({ path, message: `数值 ${num} 小于下限 ${node.min}` });
        }
        if (typeof node.max === 'number' && num > node.max) {
          issues.push({ path, message: `数值 ${num} 超过上限 ${node.max}` });
        }
        return;
      }

      case 'string': {
        if (typeof value !== 'string') {
          issues.push({ path, message: `期望为字符串，当前类型 ${typeof value}` });
        }
        return;
      }

      case 'boolean': {
        if (!node.coerce && typeof value !== 'boolean') {
          issues.push({ path, message: `期望为布尔值，当前类型 ${typeof value}` });
        }
        return;
      }

      case 'enum': {
        const allowed = node.enumValues ?? [];
        if (typeof value !== 'string' || (allowed.length > 0 && !allowed.includes(value))) {
          issues.push({
            path,
            message: `值 "${String(value)}" 不在枚举项 [${allowed.join(', ')}] 中`,
          });
        }
        return;
      }
    }
  };

  check(root, data, basePath);
  return issues;
}
