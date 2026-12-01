import type { RawWorldbookData, RawWorldbookEntry, RegexScriptData } from '@/types';
import { generateSafeId } from './fingerprint';

/**
 * Mirrors SillyTavern `world_info_position` enum (`public/scripts/world-info.js`).
 */
export const WORLDBOOK_POSITION = {
  BEFORE_CHAR: 0,
  AFTER_CHAR: 1,
  AN_TOP: 2,
  AN_BOTTOM: 3,
  AT_DEPTH: 4,
  EM_TOP: 5,
  EM_BOTTOM: 6,
  OUTLET: 7,
} as const;

/**
 * Mirrors SillyTavern `world_info_logic` enum (`public/scripts/world-info.js`).
 */
export const WORLDBOOK_LOGIC = {
  AND_ANY: 0,
  NOT_ALL: 1,
  NOT_ANY: 2,
  AND_ALL: 3,
} as const;

/**
 * Mirrors SillyTavern `extension_prompt_roles` enum (`public/script.js`).
 */
export const WORLDBOOK_ROLE = {
  SYSTEM: 0,
  USER: 1,
  ASSISTANT: 2,
} as const;

/**
 * Mirrors SillyTavern `regex_placement` enum (`public/scripts/extensions/regex/engine.js`).
 */
export const REGEX_PLACEMENT = {
  USER_INPUT: 1,
  AI_OUTPUT: 2,
  SLASH_COMMAND: 3,
  WORLD_INFO: 5,
  REASONING: 6,
} as const;

export const REGEX_SUBSTITUTE = {
  NONE: 0,
  RAW: 1,
  ESCAPED: 2,
} as const;

export const WORLDBOOK_POSITION_LABELS: Record<number, string> = {
  0: '角色前 (↑Char)',
  1: '角色后 (↓Char)',
  2: '作者注前 (↑AN)',
  3: '作者注后 (↓AN)',
  4: '指定深度 (@D)',
  5: '示例前 (↑EM)',
  6: '示例后 (↓EM)',
  7: 'Outlet 出口',
};

export const WORLDBOOK_LOGIC_LABELS: Record<number, string> = {
  0: 'AND ANY (含任一次键)',
  1: 'NOT ALL (不含全部次键)',
  2: 'NOT ANY (不含任一次键)',
  3: 'AND ALL (含全部次键)',
};

export const WORLDBOOK_ROLE_LABELS: Record<number, string> = {
  0: 'System',
  1: 'User',
  2: 'Assistant',
};

/**
 * Authoritative new World Info entry defaults aligned with SillyTavern's
 * `newWorldInfoEntryTemplate` (`public/scripts/world-info.js`).
 */
export function createDefaultWorldbookEntry(
  uid: number,
  overrides: Partial<RawWorldbookEntry> = {},
): RawWorldbookEntry {
  const base: RawWorldbookEntry = {
    uid,
    key: [],
    keysecondary: [],
    comment: '',
    content: '',
    constant: false,
    vectorized: false,
    selective: true,
    selectiveLogic: WORLDBOOK_LOGIC.AND_ANY,
    addMemo: true,
    order: 100,
    position: WORLDBOOK_POSITION.BEFORE_CHAR,
    disable: false,
    ignoreBudget: false,
    excludeRecursion: false,
    preventRecursion: false,
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    delayUntilRecursion: 0,
    probability: 100,
    useProbability: true,
    depth: 4,
    outletName: '',
    group: '',
    groupOverride: false,
    groupWeight: 100,
    scanDepth: null,
    caseSensitive: null,
    matchWholeWords: null,
    useGroupScoring: null,
    automationId: '',
    role: WORLDBOOK_ROLE.SYSTEM,
    sticky: null,
    cooldown: null,
    delay: null,
    triggers: [],
  };

  return {
    ...base,
    ...overrides,
    uid,
    key: Array.isArray(overrides.key) ? [...overrides.key] : base.key,
    keysecondary: Array.isArray(overrides.keysecondary) ? [...overrides.keysecondary] : base.keysecondary,
  };
}

export function allocateNextWorldbookUid(worldbook: RawWorldbookData | null | undefined): number {
  const entries = worldbook?.entries;
  if (!entries || typeof entries !== 'object') {
    return 0;
  }
  let maxUid = -1;
  for (const [k, entry] of Object.entries(entries)) {
    const candidateUid = typeof entry?.uid === 'number' && Number.isInteger(entry.uid)
      ? entry.uid
      : Number.parseInt(k, 10);
    if (Number.isInteger(candidateUid) && candidateUid > maxUid) {
      maxUid = candidateUid;
    }
  }
  return maxUid + 1;
}

/**
 * Fallback converter for embedded `data.character_book` when host `convertCharacterBook`
 * is not available (e.g. unit tests). Preserves `originalData` and all entry metadata.
 */
export function convertCharacterBookFallback(
  characterBook: Record<string, unknown>,
): RawWorldbookData {
  const result: RawWorldbookData = {
    entries: {},
    originalData: JSON.parse(JSON.stringify(characterBook)),
  };

  const rawEntries = Array.isArray(characterBook.entries) ? characterBook.entries : [];
  rawEntries.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const e = item as Record<string, unknown>;
    const ext = (e.extensions && typeof e.extensions === 'object' ? e.extensions : {}) as Record<string, unknown>;
    const uid = typeof e.id === 'number' && Number.isInteger(e.id) ? e.id : index;
    const position = typeof ext.position === 'number'
      ? ext.position
      : e.position === 'after_char'
        ? WORLDBOOK_POSITION.AFTER_CHAR
        : WORLDBOOK_POSITION.BEFORE_CHAR;

    result.entries[String(uid)] = createDefaultWorldbookEntry(uid, {
      key: Array.isArray(e.keys) ? e.keys.map(String) : [],
      keysecondary: Array.isArray(e.secondary_keys) ? e.secondary_keys.map(String) : [],
      comment: typeof e.comment === 'string' ? e.comment : (typeof e.name === 'string' ? e.name : ''),
      content: typeof e.content === 'string' ? e.content : '',
      constant: Boolean(e.constant),
      selective: e.selective !== undefined ? Boolean(e.selective) : true,
      selectiveLogic: typeof ext.selectiveLogic === 'number' ? ext.selectiveLogic : WORLDBOOK_LOGIC.AND_ANY,
      order: typeof e.insertion_order === 'number' ? e.insertion_order : 100,
      position,
      disable: e.enabled === false,
      excludeRecursion: Boolean(ext.exclude_recursion),
      preventRecursion: Boolean(ext.prevent_recursion),
      delayUntilRecursion: typeof ext.delay_until_recursion === 'number' || typeof ext.delay_until_recursion === 'boolean'
        ? ext.delay_until_recursion
        : 0,
      depth: typeof ext.depth === 'number' ? ext.depth : 4,
      role: typeof ext.role === 'number' ? ext.role : WORLDBOOK_ROLE.SYSTEM,
      scanDepth: typeof ext.scan_depth === 'number' ? ext.scan_depth : null,
      probability: typeof ext.probability === 'number' ? ext.probability : 100,
      useProbability: ext.useProbability !== undefined ? Boolean(ext.useProbability) : true,
    });
  });

  return result;
}

/**
 * Mirrors SillyTavern's `regexFromString` (`public/scripts/utils.js`) so regex scripts
 * proposed by AI or edited manually are validated identically to host execution.
 */
export function parseHostRegexString(input: string): RegExp | null {
  if (typeof input !== 'string' || !input.length) {
    return null;
  }
  try {
    const m = input.match(/^(\/?)(.+)\1([a-z]*)$/is);
    if (!m) {
      return new RegExp(input);
    }
    if (m[1] === '/') {
      if (m[3] && !/^(?!.*?(.).*?\1)[gimsuyd]+$/.test(m[3])) {
        return new RegExp(input);
      }
      return new RegExp(m[2], m[3]);
    }
    return new RegExp(input);
  } catch {
    return null;
  }
}

export function createDefaultRegexScript(
  overrides: Partial<RegexScriptData> = {},
): RegexScriptData {
  return {
    id: overrides.id?.trim() || generateSafeId('rx'),
    scriptName: overrides.scriptName ?? '新局部正则',
    findRegex: overrides.findRegex ?? '',
    replaceString: overrides.replaceString ?? '',
    trimStrings: Array.isArray(overrides.trimStrings) ? [...overrides.trimStrings] : [],
    placement: Array.isArray(overrides.placement) && overrides.placement.length > 0
      ? [...overrides.placement]
      : [REGEX_PLACEMENT.AI_OUTPUT],
    disabled: Boolean(overrides.disabled ?? false),
    markdownOnly: Boolean(overrides.markdownOnly ?? false),
    promptOnly: Boolean(overrides.promptOnly ?? false),
    runOnEdit: Boolean(overrides.runOnEdit ?? false),
    substituteRegex: typeof overrides.substituteRegex === 'number'
      ? overrides.substituteRegex
      : REGEX_SUBSTITUTE.NONE,
    minDepth: typeof overrides.minDepth === 'number' ? overrides.minDepth : null,
    maxDepth: typeof overrides.maxDepth === 'number' ? overrides.maxDepth : null,
    ...overrides,
  };
}

// --- Worldbook Slash-Regex Keyword Splitter (Mirrors SillyTavern `parseRegexFromString`) ---

/**
 * Mirrors SillyTavern's `parseRegexFromString` (`public/scripts/world-info.js:3032`)
 * for `/pattern/flags` worldbook trigger keywords.
 */
export function parseWorldbookSlashRegex(input: string): RegExp | null {
  const match = input.match(/^\/([\s\S]+?)\/([gimsuy]*)$/);
  if (!match) return null;
  const [, rawPattern, flags] = match;
  if (/(^|[^\\])\//.test(rawPattern)) {
    return null;
  }
  try {
    return new RegExp(rawPattern.replace(/\\\//g, '/'), flags);
  } catch {
    return null;
  }
}

/**
 * Splits a comma-separated worldbook keyword string while preserving commas inside valid
 * `/pattern/flags` regex literals (e.g. `"/fox{1,2}/i, wolf"` -> `["/fox{1,2}/i", "wolf"]`).
 * Unclosed or invalid `/...` tokens fall back cleanly to ordinary comma splitting.
 */
export function splitWorldbookKeywords(text: string): string[] {
  if (typeof text !== 'string' || !text.trim()) {
    return [];
  }
  const result: string[] = [];
  const len = text.length;
  let i = 0;

  while (i < len) {
    while (i < len && (text[i] === ',' || text[i] === '，' || /\s/.test(text[i]))) {
      i++;
    }
    if (i >= len) break;

    if (text[i] === '/') {
      let j = i + 1;
      let escaped = false;
      let closingSlash = -1;
      while (j < len) {
        const ch = text[j];
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '/') {
          closingSlash = j;
          break;
        }
        j++;
      }

      if (closingSlash > i + 1) {
        let flagsEnd = closingSlash + 1;
        while (flagsEnd < len && /[a-zA-Z]/.test(text[flagsEnd])) {
          flagsEnd++;
        }
        let afterFlags = flagsEnd;
        while (afterFlags < len && /\s/.test(text[afterFlags])) {
          afterFlags++;
        }
        if (afterFlags === len || text[afterFlags] === ',' || text[afterFlags] === '，') {
          const candidate = text.slice(i, flagsEnd);
          if (parseWorldbookSlashRegex(candidate)) {
            result.push(candidate);
            i = afterFlags < len ? afterFlags + 1 : len;
            continue;
          }
        }
      }
    }

    let end = i;
    while (end < len && text[end] !== ',' && text[end] !== '，') {
      end++;
    }
    const token = text.slice(i, end).trim();
    if (token) {
      result.push(token);
    }
    i = end < len ? end + 1 : len;
  }

  return result;
}

// --- Worldbook Filename Sanitization (Mirrors SillyTavern `sanitize-filename`) ---

const ILLEGAL_FILENAME_RE = /[/?<>\\:*|"]/g;
const CONTROL_FILENAME_RE = /[\x00-\x1f\x80-\x9f]/g;
const DOTS_ONLY_RE = /^\.+$/;
const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
const WINDOWS_TRAILING_RE = /[. ]+$/;
// Leave headroom below 255-byte filesystem cap for `.json` + dedup suffix
export const MAX_WORLDBOOK_NAME_UTF8_BYTES = 240;

const utf8Encoder = new TextEncoder();

export function getUtf8ByteLength(input: string): number {
  return utf8Encoder.encode(input).length;
}

export function truncateUtf8Bytes(input: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  if (utf8Encoder.encode(input).length <= maxBytes) {
    return input;
  }
  let out = '';
  let usedBytes = 0;
  for (const ch of Array.from(input)) {
    const chBytes = utf8Encoder.encode(ch).length;
    if (usedBytes + chBytes > maxBytes) {
      break;
    }
    out += ch;
    usedBytes += chBytes;
  }
  return out;
}

/**
 * Pure equivalent of SillyTavern's `sanitize-filename` rule applied before `/api/worldinfo/edit`:
 * strips illegal path/wildcard chars (`/ ? < > \ : * | "`), control chars, leading/trailing spaces,
 * trailing dots/spaces, Windows reserved device names, and truncates safely on UTF-8 boundaries.
 */
export function sanitizeWorldbookName(raw: string): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw
    .replace(ILLEGAL_FILENAME_RE, '')
    .replace(CONTROL_FILENAME_RE, '')
    .trim()
    .replace(WINDOWS_TRAILING_RE, '');

  if (!cleaned || DOTS_ONLY_RE.test(cleaned) || WINDOWS_RESERVED_RE.test(cleaned)) {
    return '';
  }

  cleaned = truncateUtf8Bytes(cleaned, MAX_WORLDBOOK_NAME_UTF8_BYTES)
    .trim()
    .replace(WINDOWS_TRAILING_RE, '');

  if (!cleaned || DOTS_ONLY_RE.test(cleaned) || WINDOWS_RESERVED_RE.test(cleaned)) {
    return '';
  }

  return cleaned;
}
