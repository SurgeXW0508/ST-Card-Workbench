import type { BoundAssetState, RawWorldbookEntry } from '@/types';
import { generateSafeId } from './fingerprint';
import type { ZodFieldNode } from './mvuZodParser';

export interface ParsedInitVarResult {
  found: boolean;
  entryUid?: number;
  entryComment?: string;
  format: 'none' | 'modern_yaml' | 'modern_json' | 'legacy_json';
  data: Record<string, unknown>;
  descriptions: Record<string, string>;
  inferredTree: ZodFieldNode | null;
  parseError?: string;
}

const LEGACY_META_KEYS = new Set(['$meta', '$__META_EXTENSIBLE__$']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Strips JSON5-style `//` and `/* ... *\/` comments and trailing commas
 * outside string literals so legacy `[InitVar]` JSON5 blocks parse cleanly.
 */
function sanitizeJson5(raw: string): string {
  let out = '';
  let i = 0;
  const len = raw.length;
  let inString = false;
  let stringQuote = '"';

  while (i < len) {
    const ch = raw[i];
    if (inString) {
      if (ch === '\\' && i + 1 < len) {
        out += ch + raw[i + 1];
        i += 2;
        continue;
      }
      if (ch === stringQuote) {
        inString = false;
        out += '"';
        i++;
        continue;
      }
      if (stringQuote === '\'' && ch === '"') {
        out += '\\"';
        i++;
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    if (ch === '"' || ch === '\'') {
      inString = true;
      stringQuote = ch;
      out += '"';
      i++;
      continue;
    }

    if (ch === '/' && raw[i + 1] === '/') {
      i += 2;
      while (i < len && raw[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && raw[i + 1] === '*') {
      i += 2;
      while (i < len && !(raw[i] === '*' && raw[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    out += ch;
    i++;
  }

  return out.replace(/,\s*([}\]])/g, '$1');
}

function parseScalarYamlValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'null' || trimmed === '~') return null;
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === '{}') return {};
  if (trimmed === '[]') return [];

  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith('\'') && trimmed.endsWith('\''))
  ) {
    if (trimmed.startsWith('"')) {
      try {
        return JSON.parse(trimmed);
      } catch {
        return trimmed.slice(1, -1);
      }
    }
    return trimmed.slice(1, -1).replace(/''/g, '\'');
  }

  if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return num;
  }

  // Inline JSON array/object
  if (
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}'))
  ) {
    try {
      return JSON.parse(sanitizeJson5(trimmed));
    } catch {
      return trimmed;
    }
  }

  return trimmed;
}

function stripYamlInlineComment(raw: string): { valueText: string; comment?: string } {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inDouble) {
      if (ch === '\\') { i++; continue; }
      if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === '\'') inSingle = false;
      continue;
    }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === '\'') { inSingle = true; continue; }
    if (ch === '#' && (i === 0 || /\s/.test(raw[i - 1]))) {
      return {
        valueText: raw.slice(0, i).trimEnd(),
        comment: raw.slice(i + 1).trim(),
      };
    }
  }
  return { valueText: raw.trimEnd() };
}

/**
 * Clean, zero-dependency indentation-based YAML subset parser covering modern MVU `[InitVar]`
 * documents (nested objects, lists, scalars, quoted strings, and `#` comments).
 */
export function parseSimpleYamlObject(
  yamlText: string,
): { ok: true; data: Record<string, unknown>; comments: Record<string, string> } | { ok: false; error: string } {
  const rawLines = yamlText.split(/\r?\n/);
  interface LineToken {
    indent: number;
    text: string;
    comment?: string;
    lineNo: number;
  }

  const tokens: LineToken[] = [];
  for (let idx = 0; idx < rawLines.length; idx++) {
    const raw = rawLines[idx];
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    const indentMatch = raw.match(/^( *)/);
    const indent = indentMatch ? indentMatch[1].length : 0;
    const stripped = stripYamlInlineComment(raw.slice(indent));
    const text = stripped.valueText.trim();
    if (!text) continue;
    tokens.push({ indent, text, comment: stripped.comment, lineNo: idx + 1 });
  }

  if (tokens.length === 0) {
    return { ok: true, data: {}, comments: {} };
  }

  const comments: Record<string, string> = {};
  let cursor = 0;

  const parseBlock = (minIndent: number, pathPrefix: string): unknown => {
    if (cursor >= tokens.length) return {};
    const first = tokens[cursor];

    // Sequence block (`- item`)
    if (first.text.startsWith('- ') || first.text === '-') {
      const arr: unknown[] = [];
      const seqIndent = first.indent;
      while (cursor < tokens.length && tokens[cursor].indent === seqIndent) {
        const line = tokens[cursor];
        if (!(line.text.startsWith('- ') || line.text === '-')) break;
        const rest = line.text.slice(1).trim();
        cursor++;
        if (rest) {
          arr.push(parseScalarYamlValue(rest));
        } else if (cursor < tokens.length && tokens[cursor].indent > seqIndent) {
          arr.push(parseBlock(tokens[cursor].indent, `${pathPrefix}[${arr.length}]`));
        } else {
          arr.push(null);
        }
      }
      return arr;
    }

    // Mapping block (`key: value`)
    const obj: Record<string, unknown> = {};
    const mapIndent = first.indent;

    while (cursor < tokens.length && tokens[cursor].indent >= minIndent) {
      const line = tokens[cursor];
      if (line.indent !== mapIndent) break;
      if (line.text.startsWith('- ')) break;

      // Split first `:` outside quotes
      let colonIdx = -1;
      let inQ: string | null = null;
      for (let i = 0; i < line.text.length; i++) {
        const ch = line.text[i];
        if (inQ) {
          if (ch === '\\') { i++; continue; }
          if (ch === inQ) inQ = null;
        } else if (ch === '"' || ch === '\'') {
          inQ = ch;
        } else if (ch === ':' && (i + 1 === line.text.length || /\s/.test(line.text[i + 1]))) {
          colonIdx = i;
          break;
        }
      }

      if (colonIdx <= 0) {
        throw new Error(`YAML 第 ${line.lineNo} 行缺少有效键值分隔符 ":"`);
      }

      let key = line.text.slice(0, colonIdx).trim();
      if (
        (key.startsWith('"') && key.endsWith('"')) ||
        (key.startsWith('\'') && key.endsWith('\''))
      ) {
        key = key.slice(1, -1);
      }

      const valPart = line.text.slice(colonIdx + 1).trim();
      const fullPath = pathPrefix ? `${pathPrefix}.${key}` : key;
      if (line.comment) {
        comments[fullPath] = line.comment;
      }
      cursor++;

      if (valPart.length > 0) {
        obj[key] = parseScalarYamlValue(valPart);
      } else if (cursor < tokens.length && tokens[cursor].indent > mapIndent) {
        obj[key] = parseBlock(tokens[cursor].indent, fullPath);
      } else {
        obj[key] = {};
      }
    }

    return obj;
  };

  try {
    const parsed = parseBlock(tokens[0].indent, '');
    if (!isRecord(parsed)) {
      return { ok: false, error: 'YAML 顶层必须是键值对对象' };
    }
    return { ok: true, data: parsed, comments };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Detects whether a parsed JSON object uses legacy MVU `[InitVar]` conventions:
 * `"$meta"`, `"$__META_EXTENSIBLE__$"`, or `[initialValue, "description"]` 2-tuples.
 */
function hasLegacyInitVarMarkers(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some((item) => hasLegacyInitVarMarkers(item));
  }
  if (!isRecord(value)) return false;

  for (const [k, v] of Object.entries(value)) {
    if (LEGACY_META_KEYS.has(k)) return true;
    if (
      Array.isArray(v) &&
      v.length === 2 &&
      typeof v[1] === 'string' &&
      (typeof v[0] !== 'string' || v[1].length >= 2)
    ) {
      // Strong signal for legacy `[value, "desc"]` tuple
      if (
        typeof v[0] === 'number' ||
        typeof v[0] === 'boolean' ||
        v[0] === null ||
        isRecord(v[0])
      ) {
        return true;
      }
    }
    if (hasLegacyInitVarMarkers(v)) return true;
  }
  return false;
}

function unwrapLegacyInitVarNode(
  value: unknown,
  path: string,
  descriptions: Record<string, string>,
  isLegacy: boolean,
): unknown {
  if (
    isLegacy &&
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[1] === 'string' &&
    !Array.isArray(value[0])
  ) {
    if (path && value[1].trim()) {
      descriptions[path] = value[1].trim();
    }
    return unwrapLegacyInitVarNode(value[0], path, descriptions, isLegacy);
  }

  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== '$__META_EXTENSIBLE__$')
      .map((item, idx) => unwrapLegacyInitVarNode(item, `${path}[${idx}]`, descriptions, isLegacy));
  }

  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (LEGACY_META_KEYS.has(k)) continue;
      const childPath = path ? `${path}.${k}` : k;
      out[k] = unwrapLegacyInitVarNode(v, childPath, descriptions, isLegacy);
    }
    return out;
  }

  return value;
}

/**
 * Infers a structured `ZodFieldNode` tree from a parsed `[InitVar]` data object
 * and extracted descriptions (used for legacy path auditing, Sandbox Mock controls,
 * and one-click migration to `MVU_ZOD`).
 */
export function inferZodTreeFromData(
  key: string,
  value: unknown,
  descriptions: Record<string, string> = {},
  path = '',
): ZodFieldNode {
  const desc = path ? descriptions[path] : undefined;

  if (isRecord(value)) {
    const children: ZodFieldNode[] = [];
    for (const [k, v] of Object.entries(value)) {
      const childPath = path ? `${path}.${k}` : k;
      children.push(inferZodTreeFromData(k, v, descriptions, childPath));
    }
    return {
      id: generateSafeId('zn'),
      key,
      kind: 'object',
      children,
      defaultMode: path ? 'prefault' : 'none',
      defaultValue: path ? {} : undefined,
      description: desc,
    };
  }

  if (Array.isArray(value)) {
    const sample = value.length > 0 ? value[0] : '';
    const itemNode = inferZodTreeFromData('[0]', sample, descriptions, `${path}[*]`);
    return {
      id: generateSafeId('zn'),
      key,
      kind: 'array',
      itemNode,
      defaultMode: 'prefault',
      defaultValue: JSON.parse(JSON.stringify(value)),
      description: desc,
    };
  }

  if (typeof value === 'number') {
    return {
      id: generateSafeId('zn'),
      key,
      kind: 'number',
      coerce: true,
      defaultMode: 'prefault',
      defaultValue: value,
      description: desc,
    };
  }

  if (typeof value === 'boolean') {
    return {
      id: generateSafeId('zn'),
      key,
      kind: 'boolean',
      coerce: false,
      defaultMode: 'prefault',
      defaultValue: value,
      description: desc,
    };
  }

  return {
    id: generateSafeId('zn'),
    key,
    kind: 'string',
    defaultMode: 'prefault',
    defaultValue: value === null || value === undefined ? '' : String(value),
    description: desc,
  };
}

export function findInitVarWorldbookEntry(
  asset: BoundAssetState | null | undefined,
): RawWorldbookEntry | null {
  const entries = asset?.worldbook?.entries;
  if (!entries || typeof entries !== 'object') return null;
  const sorted = Object.values(entries)
    .filter((e): e is RawWorldbookEntry => Boolean(e && typeof e === 'object'))
    .sort((a, b) => a.uid - b.uid);
  return sorted.find((e) => /\[initvar\]/i.test(e.comment ?? '')) ?? null;
}

export function parseInitVarContent(
  content: string,
  meta?: { uid?: number; comment?: string },
): ParsedInitVarResult {
  const trimmed = (content ?? '').trim();
  if (!trimmed) {
    return {
      found: true,
      entryUid: meta?.uid,
      entryComment: meta?.comment,
      format: 'modern_yaml',
      data: {},
      descriptions: {},
      inferredTree: { id: generateSafeId('zn'), key: 'Schema', kind: 'object', children: [] },
    };
  }

  // Strip optional markdown code fences
  const fenceMatch = trimmed.match(/^```(?:json5?|yaml|yml)?\s*\n?([\s\S]*?)\n?```$/i);
  const body = fenceMatch ? fenceMatch[1].trim() : trimmed;

  // Try JSON / JSON5 first if starts with `{`
  if (body.startsWith('{')) {
    try {
      const parsed = JSON.parse(sanitizeJson5(body)) as unknown;
      if (!isRecord(parsed)) {
        return {
          found: true,
          entryUid: meta?.uid,
          entryComment: meta?.comment,
          format: 'modern_json',
          data: {},
          descriptions: {},
          inferredTree: null,
          parseError: '[InitVar] JSON 顶层必须是对象',
        };
      }
      const isLegacy = hasLegacyInitVarMarkers(parsed);
      const descriptions: Record<string, string> = {};
      const cleanData = unwrapLegacyInitVarNode(parsed, '', descriptions, isLegacy) as Record<
        string,
        unknown
      >;
      return {
        found: true,
        entryUid: meta?.uid,
        entryComment: meta?.comment,
        format: isLegacy ? 'legacy_json' : 'modern_json',
        data: cleanData,
        descriptions,
        inferredTree: inferZodTreeFromData('Schema', cleanData, descriptions),
      };
    } catch (err) {
      return {
        found: true,
        entryUid: meta?.uid,
        entryComment: meta?.comment,
        format: 'legacy_json',
        data: {},
        descriptions: {},
        inferredTree: null,
        parseError: `[InitVar] JSON/JSON5 解析失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  // Otherwise parse modern YAML
  const yamlRes = parseSimpleYamlObject(body);
  if (!yamlRes.ok) {
    return {
      found: true,
      entryUid: meta?.uid,
      entryComment: meta?.comment,
      format: 'modern_yaml',
      data: {},
      descriptions: {},
      inferredTree: null,
      parseError: yamlRes.error,
    };
  }

  const isLegacy = hasLegacyInitVarMarkers(yamlRes.data);
  const descriptions: Record<string, string> = { ...yamlRes.comments };
  const cleanData = isLegacy
    ? (unwrapLegacyInitVarNode(yamlRes.data, '', descriptions, true) as Record<string, unknown>)
    : yamlRes.data;

  return {
    found: true,
    entryUid: meta?.uid,
    entryComment: meta?.comment,
    format: isLegacy ? 'legacy_json' : 'modern_yaml',
    data: cleanData,
    descriptions,
    inferredTree: inferZodTreeFromData('Schema', cleanData, descriptions),
  };
}

export function parseCardInitVar(asset: BoundAssetState | null | undefined): ParsedInitVarResult {
  const entry = findInitVarWorldbookEntry(asset);
  if (!entry) {
    return {
      found: false,
      format: 'none',
      data: {},
      descriptions: {},
      inferredTree: null,
    };
  }
  return parseInitVarContent(entry.content ?? '', {
    uid: entry.uid,
    comment: entry.comment,
  });
}

function formatYamlScalar(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    if (
      value === '' ||
      /[:#\n\r"']|^\s|\s$|^(true|false|null|~|-?\d+(\.\d+)?)$/i.test(value)
    ) {
      return JSON.stringify(value);
    }
    return value;
  }
  return JSON.stringify(value);
}

/**
 * Serializes a clean modern `[InitVar]` YAML document from a plain variable data object.
 */
export function serializeInitVarYaml(
  data: Record<string, unknown>,
  indentLevel = 0,
): string {
  const indent = '  '.repeat(indentLevel);
  const lines: string[] = [];

  for (const [key, value] of Object.entries(data)) {
    const safeKey = /[:#\s"']/.test(key) ? JSON.stringify(key) : key;
    if (isRecord(value)) {
      const keys = Object.keys(value);
      if (keys.length === 0) {
        lines.push(`${indent}${safeKey}: {}`);
      } else {
        lines.push(`${indent}${safeKey}:`);
        lines.push(serializeInitVarYaml(value, indentLevel + 1));
      }
    } else if (Array.isArray(value)) {
      if (value.length === 0) {
        lines.push(`${indent}${safeKey}: []`);
      } else if (value.every((v) => !isRecord(v) && !Array.isArray(v))) {
        lines.push(`${indent}${safeKey}:`);
        for (const item of value) {
          lines.push(`${indent}  - ${formatYamlScalar(item)}`);
        }
      } else {
        lines.push(`${indent}${safeKey}: ${JSON.stringify(value)}`);
      }
    } else {
      lines.push(`${indent}${safeKey}: ${formatYamlScalar(value)}`);
    }
  }

  return lines.join('\n');
}
