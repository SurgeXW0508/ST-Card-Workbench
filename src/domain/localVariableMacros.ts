/**
 * Pure ephemeral SillyTavern variable-macro evaluator for Phase 6A (§3.2).
 *
 * Invariants:
 * - Operates strictly on a per-assembly ephemeral table (`local` and `global` maps).
 * - NEVER mutates SillyTavern `chatMetadata` or `extensionSettings.variables`.
 * - Evaluates local & global `setvar/getvar/addvar/incvar/decvar/hasvar/deletevar/*varkey`
 *   (and SillyTavern aliases `varexists/flushvar/setvarindex/getvarindex`).
 * - Leaves all non-variable / unknown macros (e.g. `{{char}}`, `{{user}}`, `{{random::...}}`,
 *   `{{unknown}}`, `<% ... %>`) untouched verbatim.
 */

export interface EphemeralVarTable {
  local: Map<string, string>;
  global: Map<string, string>;
}

export interface LocalVariableMacroResult {
  text: string;
  changed: boolean;
  evaluatedCount: number;
}

const SINGLE_ARG_MACROS = new Set([
  'getvar',
  'incvar',
  'decvar',
  'hasvar',
  'varexists',
  'deletevar',
  'flushvar',
  'getglobalvar',
  'incglobalvar',
  'decglobalvar',
  'hasglobalvar',
  'globalvarexists',
  'deleteglobalvar',
  'flushglobalvar',
]);

const TWO_ARG_MACROS = new Set([
  'setvar',
  'addvar',
  'getvarkey',
  'getvarindex',
  'setglobalvar',
  'addglobalvar',
  'getglobalvarkey',
  'getglobalvarindex',
]);

const THREE_ARG_MACROS = new Set([
  'setvarkey',
  'setvarindex',
  'setglobalvarkey',
  'setglobalvarindex',
]);

const ALL_VAR_MACROS = new Set([
  ...SINGLE_ARG_MACROS,
  ...TWO_ARG_MACROS,
  ...THREE_ARG_MACROS,
]);

const VOLATILE_MACRO_RE = /\{\{\s*(?:random|pick|roll)\b/i;
const EJS_SYNTAX_RE = /<%/;
const ANY_MACRO_RE = /\{\{[\s\S]*?\}\}/;

export function detectVolatileMacros(text: string): boolean {
  return typeof text === 'string' && VOLATILE_MACRO_RE.test(text);
}

export function detectEjsSyntax(text: string): boolean {
  return typeof text === 'string' && EJS_SYNTAX_RE.test(text);
}

export function detectAnyMacroSyntax(text: string): boolean {
  return typeof text === 'string' && ANY_MACRO_RE.test(text);
}

export function createEphemeralVarTable(
  initialGlobalVars?: Readonly<Record<string, unknown>> | null,
): EphemeralVarTable {
  const local = new Map<string, string>();
  const global = new Map<string, string>();
  if (initialGlobalVars && typeof initialGlobalVars === 'object') {
    for (const [k, v] of Object.entries(initialGlobalVars)) {
      if (v === undefined || v === null) continue;
      global.set(k, typeof v === 'string' ? v : String(v));
    }
  }
  return { local, global };
}

function normalizeReadValue(raw: string | undefined): string {
  if (raw === undefined || raw === null) return '';
  if (raw.trim() === '') return raw;
  const n = Number(raw);
  return Number.isNaN(n) ? raw : String(n);
}

function addVarValue(store: Map<string, string>, name: string, value: string): string {
  const rawCurrent = store.get(name);
  const current = rawCurrent !== undefined ? rawCurrent : '0';

  // SillyTavern compatibility: if current value is a JSON array string, push to it.
  if (rawCurrent !== undefined) {
    try {
      const parsed = JSON.parse(rawCurrent);
      if (Array.isArray(parsed)) {
        parsed.push(value);
        const serialized = JSON.stringify(parsed);
        store.set(name, serialized);
        return serialized;
      }
    } catch {
      // Fall through to numeric/string addition
    }
  }

  const trimmedVal = value.trim();
  const trimmedCur = current.trim();
  const incNum = trimmedVal === '' ? Number.NaN : Number(trimmedVal);
  const curNum = trimmedCur === '' ? Number.NaN : Number(trimmedCur);

  if (Number.isNaN(incNum) || Number.isNaN(curNum)) {
    const baseStr = rawCurrent !== undefined ? rawCurrent : '';
    const nextStr = baseStr + value;
    store.set(name, nextStr);
    return nextStr;
  }

  const sum = curNum + incNum;
  if (Number.isNaN(sum)) {
    return '';
  }
  const next = String(sum);
  store.set(name, next);
  return next;
}

function setVarKeyValue(
  store: Map<string, string>,
  name: string,
  key: string,
  value: string,
): void {
  const raw = store.get(name);
  let container: unknown = null;
  if (raw !== undefined) {
    try {
      container = JSON.parse(raw);
    } catch {
      return;
    }
  }

  const numIdx = key.trim() === '' ? Number.NaN : Number(key);
  if (Number.isNaN(numIdx)) {
    if (container === null || typeof container !== 'object' || Array.isArray(container)) {
      if (container !== null) return;
      container = {};
    }
    (container as Record<string, unknown>)[key] = value;
  } else {
    if (container === null) {
      container = [];
    }
    if (!Array.isArray(container) && (typeof container !== 'object' || container === null)) {
      return;
    }
    if (Array.isArray(container)) {
      container[numIdx] = value;
    } else {
      (container as Record<string, unknown>)[key] = value;
    }
  }

  try {
    store.set(name, JSON.stringify(container));
  } catch {
    // Ignore serialization failure
  }
}

function getVarKeyValue(
  store: Map<string, string>,
  name: string,
  key: string,
): string {
  const raw = store.get(name);
  if (raw === undefined) return '';
  try {
    const parsed = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object') return '';
    const numIdx = key.trim() === '' ? Number.NaN : Number(key);
    const val =
      !Number.isNaN(numIdx) && Array.isArray(parsed)
        ? parsed[numIdx]
        : (parsed as Record<string, unknown>)[key];
    if (val === undefined || val === null) return '';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  } catch {
    return '';
  }
}

function splitMacroParts(inner: string): { name: string; args: string[] } | null {
  const colonIdx = inner.indexOf('::');
  if (colonIdx !== -1) {
    const name = inner.slice(0, colonIdx).trim().toLowerCase();
    if (!ALL_VAR_MACROS.has(name)) return null;
    const rest = inner.slice(colonIdx + 2);

    if (SINGLE_ARG_MACROS.has(name)) {
      return { name, args: [rest] };
    }

    if (TWO_ARG_MACROS.has(name)) {
      const secondIdx = rest.indexOf('::');
      if (secondIdx === -1) return null;
      return {
        name,
        args: [rest.slice(0, secondIdx), rest.slice(secondIdx + 2)],
      };
    }

    if (THREE_ARG_MACROS.has(name)) {
      const secondIdx = rest.indexOf('::');
      if (secondIdx === -1) return null;
      const afterKey = rest.slice(secondIdx + 2);
      const thirdIdx = afterKey.indexOf('::');
      if (thirdIdx === -1) return null;
      return {
        name,
        args: [
          rest.slice(0, secondIdx),
          afterKey.slice(0, thirdIdx),
          afterKey.slice(thirdIdx + 2),
        ],
      };
    }
    return null;
  }

  // Space-separated shorthand supported by SillyTavern's experimental macro engine for 1-arg macros
  const spaceMatch = /^\s*([a-zA-Z_]+)\s+([^\s{}]+)\s*$/.exec(inner);
  if (spaceMatch) {
    const name = spaceMatch[1].toLowerCase();
    if (SINGLE_ARG_MACROS.has(name)) {
      return { name, args: [spaceMatch[2]] };
    }
  }
  return null;
}

function executeVariableMacro(
  name: string,
  args: string[],
  table: EphemeralVarTable,
): string | null {
  const isGlobal = name.includes('global');
  const store = isGlobal ? table.global : table.local;
  const baseOp = name.replace('global', '');

  switch (baseOp) {
    case 'setvar': {
      const varName = args[0]?.trim();
      if (!varName) return null;
      store.set(varName, args[1] ?? '');
      return '';
    }
    case 'getvar': {
      const varName = args[0]?.trim();
      if (!varName) return null;
      return normalizeReadValue(store.get(varName));
    }
    case 'addvar': {
      const varName = args[0]?.trim();
      if (!varName) return null;
      addVarValue(store, varName, args[1] ?? '');
      return '';
    }
    case 'incvar': {
      const varName = args[0]?.trim();
      if (!varName) return null;
      return addVarValue(store, varName, '1');
    }
    case 'decvar': {
      const varName = args[0]?.trim();
      if (!varName) return null;
      return addVarValue(store, varName, '-1');
    }
    case 'hasvar':
    case 'varexists': {
      const varName = args[0]?.trim();
      if (!varName) return null;
      return store.has(varName) ? 'true' : 'false';
    }
    case 'deletevar':
    case 'flushvar': {
      const varName = args[0]?.trim();
      if (!varName) return null;
      store.delete(varName);
      return '';
    }
    case 'setvarkey':
    case 'setvarindex': {
      const varName = args[0]?.trim();
      const key = args[1]?.trim();
      if (!varName || key === undefined || key === '') return null;
      setVarKeyValue(store, varName, key, args[2] ?? '');
      return '';
    }
    case 'getvarkey':
    case 'getvarindex': {
      const varName = args[0]?.trim();
      const key = args[1]?.trim();
      if (!varName || key === undefined || key === '') return null;
      return getVarKeyValue(store, varName, key);
    }
    default:
      return null;
  }
}

/**
 * Evaluates SillyTavern variable macros inside `text` against an ephemeral variable table
 * in strict left-to-right order (recursively evaluating nested `{{...}}` arguments before
 * applying the enclosing macro), so `{{setvar::outer::Hi {{getvar::inner}}}}{{getvar::outer}}`
 * resolves deterministically while non-variable / unknown macros remain untouched verbatim.
 */
export function evaluateLocalVariableMacros(
  text: string,
  table: EphemeralVarTable,
): LocalVariableMacroResult {
  if (!text || !text.includes('{{')) {
    return { text, changed: false, evaluatedCount: 0 };
  }

  let totalEvaluated = 0;

  function evalSpan(input: string, depth: number): string {
    if (depth > 16 || !input.includes('{{')) return input;

    let out = '';
    let i = 0;
    const len = input.length;

    while (i < len) {
      const start = input.indexOf('{{', i);
      if (start === -1) {
        out += input.slice(i);
        break;
      }

      out += input.slice(i, start);

      // Find matching closing `}}` respecting nested `{{ ... }}`
      let braceDepth = 1;
      let cursor = start + 2;
      let end = -1;
      while (cursor < len - 1) {
        if (input[cursor] === '{' && input[cursor + 1] === '{') {
          braceDepth++;
          cursor += 2;
          continue;
        }
        if (input[cursor] === '}' && input[cursor + 1] === '}') {
          braceDepth--;
          if (braceDepth === 0) {
            end = cursor;
            break;
          }
          cursor += 2;
          continue;
        }
        cursor++;
      }

      if (end === -1) {
        // Unclosed `{{` — preserve verbatim
        out += input.slice(start);
        break;
      }

      const rawInner = input.slice(start + 2, end);
      const evaluatedInner = rawInner.includes('{{') ? evalSpan(rawInner, depth + 1) : rawInner;

      const parsed = splitMacroParts(evaluatedInner);
      if (parsed) {
        const replacement = executeVariableMacro(parsed.name, parsed.args, table);
        if (replacement !== null) {
          totalEvaluated++;
          out += replacement;
          i = end + 2;
          continue;
        }
      }

      out += `{{${evaluatedInner}}}`;
      i = end + 2;
    }

    return out;
  }

  const result = evalSpan(text, 0);
  return {
    text: result,
    changed: result !== text,
    evaluatedCount: totalEvaluated,
  };
}
