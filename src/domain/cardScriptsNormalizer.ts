import type {
  CardScriptAddInput,
  CardScriptPatchFields,
  NormalizedCardScript,
  NormalizedCardScriptsInfo,
  RawCharacterCard,
  RawTavernHelperFolderNode,
  RawTavernHelperScriptNode,
  RawTavernHelperScriptTreeNode,
} from '@/types';
import { generateSafeId } from './fingerprint';

export const LARGE_SCRIPT_CHAR_THRESHOLD = 25_000;
const MINIFIED_MIN_LENGTH = 2_000;
const MINIFIED_AVG_LINE_THRESHOLD = 300;
const MINIFIED_MAX_LINE_THRESHOLD = 4_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneJson<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Classifies whether a card script looks like an external large or minified bundle
 * (§1.2 item 1: > 25 KB or minified line-length signature) that should default to
 * read-only protection against blind AI rewrites until unlocked for the session.
 */
export function classifyCardScriptProtection(content: string): {
  isProtectedLarge: boolean;
  reason?: string;
} {
  const text = typeof content === 'string' ? content : '';
  if (text.length > LARGE_SCRIPT_CHAR_THRESHOLD) {
    const kb = (text.length / 1024).toFixed(1);
    return {
      isProtectedLarge: true,
      reason: `脚本体积 ${kb} KB 超过 25 KB 保护阈值（疑似打包产物）`,
    };
  }

  if (text.length >= MINIFIED_MIN_LENGTH) {
    const nonEmptyLines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
    if (nonEmptyLines.length > 0) {
      let maxLen = 0;
      let totalLen = 0;
      for (const line of nonEmptyLines) {
        if (line.length > maxLen) maxLen = line.length;
        totalLen += line.length;
      }
      const avgLen = totalLen / nonEmptyLines.length;
      if (avgLen >= MINIFIED_AVG_LINE_THRESHOLD || maxLen >= MINIFIED_MAX_LINE_THRESHOLD) {
        return {
          isProtectedLarge: true,
          reason: `脚本呈单行/压缩特征（平均行长 ${Math.round(avgLen)} 字，最长行 ${maxLen} 字）`,
        };
      }
    }
  }

  return { isProtectedLarge: false };
}

function collectScriptNodes(
  nodes: unknown,
  folderPath: string[],
  out: NormalizedCardScript[],
): void {
  if (!Array.isArray(nodes)) return;

  for (let i = 0; i < nodes.length; i++) {
    const item = nodes[i];
    if (!isRecord(item)) continue;

    // Nested folder container (`type: 'folder'` with `scripts: [...]`)
    if (item.type === 'folder' && Array.isArray(item.scripts)) {
      const folderName =
        typeof item.name === 'string' && item.name.trim()
          ? item.name.trim()
          : `Folder_${i + 1}`;
      collectScriptNodes(item.scripts, [...folderPath, folderName], out);
      continue;
    }

    const content = typeof item.content === 'string' ? item.content : '';
    const name =
      typeof item.name === 'string' && item.name.trim()
        ? item.name.trim()
        : typeof item.id === 'string' && item.id.trim()
          ? item.id.trim()
          : `Script_${out.length + 1}`;
    const id =
      typeof item.id === 'string' && item.id.trim()
        ? item.id.trim()
        : `idx_${out.length}`;

    const protection = classifyCardScriptProtection(content);

    out.push({
      id,
      name,
      enabled: item.enabled !== false,
      content,
      info: typeof item.info === 'string' && item.info.trim() ? item.info : undefined,
      folderPath: [...folderPath],
      isProtectedLarge: protection.isProtectedLarge,
      protectedReason: protection.reason,
    });
  }
}

/**
 * Lossless normalizer for SillyTavern / TavernHelper card-level scripts & variables.
 * Supports all 3 verified storage shapes without mutating the underlying raw card:
 * 1. `data.extensions.tavern_helper = { scripts, variables }`
 * 2. `data.extensions.tavern_helper = [['scripts', [...]], ['variables', {...}]]`
 * 3. Legacy keys `data.extensions.TavernHelper_scripts` & `TavernHelper_characterScriptVariables`
 */
export function normalizeCardScriptsReadOnly(
  card: RawCharacterCard | null | undefined,
): NormalizedCardScriptsInfo {
  const ext = card?.data?.extensions;
  if (!isRecord(ext)) {
    return { sourceFormat: 'none', scripts: [], variables: null };
  }

  const th = ext.tavern_helper;

  // Shape 1: Object `{ scripts, variables }`
  if (isRecord(th)) {
    const scripts: NormalizedCardScript[] = [];
    collectScriptNodes(th.scripts, [], scripts);
    const variables = isRecord(th.variables) ? th.variables : null;
    return {
      sourceFormat: 'object',
      scripts,
      variables,
    };
  }

  // Shape 2: Key-value tuple array `[['scripts', ...], ['variables', ...]]`
  if (Array.isArray(th)) {
    let rawScripts: unknown = null;
    let rawVariables: unknown = null;

    for (const pair of th) {
      if (Array.isArray(pair) && pair.length >= 2) {
        if (pair[0] === 'scripts') {
          rawScripts = pair[1];
        } else if (pair[0] === 'variables') {
          rawVariables = pair[1];
        }
      }
    }

    const scripts: NormalizedCardScript[] = [];
    collectScriptNodes(rawScripts, [], scripts);
    const variables = isRecord(rawVariables) ? rawVariables : null;
    return {
      sourceFormat: 'entries_array',
      scripts,
      variables,
    };
  }

  // Shape 3: Legacy extension keys
  const legacyScripts = ext.TavernHelper_scripts;
  const legacyVars = ext.TavernHelper_characterScriptVariables;
  if (legacyScripts !== undefined || legacyVars !== undefined) {
    const scripts: NormalizedCardScript[] = [];
    collectScriptNodes(legacyScripts, [], scripts);
    const variables = isRecord(legacyVars) ? legacyVars : null;
    return {
      sourceFormat: 'legacy_keys',
      scripts,
      variables,
    };
  }

  return { sourceFormat: 'none', scripts: [], variables: null };
}

// --- Lossless Editable State Extraction & Tree Mutations (Phase 3 §2.1) ---

export interface EditableTavernHelperState {
  sourceFormat: NormalizedCardScriptsInfo['sourceFormat'];
  rawTree: RawTavernHelperScriptTreeNode[];
  variables: Record<string, unknown>;
  /** Extra non-standard keys found on `tavern_helper` object (preserved untouched) */
  topExtras: Record<string, unknown>;
  hasLegacyScriptsKey: boolean;
  hasLegacyVariablesKey: boolean;
}

function cloneRawTree(rawScripts: unknown, indexCounter: { n: number }): RawTavernHelperScriptTreeNode[] {
  if (!Array.isArray(rawScripts)) return [];
  const out: RawTavernHelperScriptTreeNode[] = [];

  for (const item of rawScripts) {
    if (!isRecord(item)) continue;
    if (item.type === 'folder' && Array.isArray(item.scripts)) {
      const folderClone = cloneJson(item) as RawTavernHelperFolderNode;
      folderClone.scripts = cloneRawTree(item.scripts, indexCounter);
      out.push(folderClone);
      continue;
    }

    const nodeClone = cloneJson(item) as RawTavernHelperScriptNode;
    if (typeof nodeClone.id !== 'string' || !nodeClone.id.trim()) {
      nodeClone.id = `idx_${indexCounter.n}`;
    }
    indexCounter.n += 1;
    out.push(nodeClone);
  }

  return out;
}

/**
 * Extracts a deep-cloned lossless editable representation of `tavern_helper`
 * from any of the 3 verified card storage formats, preserving every untouched
 * node field (`button`, `data`, `export_with`, `info`, folder `icon`/`color`, etc.).
 */
export function extractEditableTavernHelperState(
  card: RawCharacterCard | null | undefined,
): EditableTavernHelperState {
  const ext = isRecord(card?.data?.extensions) ? card!.data!.extensions! : {};
  const hasLegacyScriptsKey = 'TavernHelper_scripts' in ext && ext.TavernHelper_scripts !== undefined;
  const hasLegacyVariablesKey =
    'TavernHelper_characterScriptVariables' in ext &&
    ext.TavernHelper_characterScriptVariables !== undefined;

  const th = ext.tavern_helper;

  if (isRecord(th)) {
    const topExtras: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(th)) {
      if (k !== 'scripts' && k !== 'variables') {
        topExtras[k] = cloneJson(v);
      }
    }
    return {
      sourceFormat: 'object',
      rawTree: cloneRawTree(th.scripts, { n: 0 }),
      variables: isRecord(th.variables) ? cloneJson(th.variables) : {},
      topExtras,
      hasLegacyScriptsKey,
      hasLegacyVariablesKey,
    };
  }

  if (Array.isArray(th)) {
    let rawScripts: unknown = null;
    let rawVariables: unknown = null;
    const topExtras: Record<string, unknown> = {};

    for (const pair of th) {
      if (Array.isArray(pair) && pair.length >= 2 && typeof pair[0] === 'string') {
        if (pair[0] === 'scripts') {
          rawScripts = pair[1];
        } else if (pair[0] === 'variables') {
          rawVariables = pair[1];
        } else {
          topExtras[pair[0]] = cloneJson(pair[1]);
        }
      }
    }

    return {
      sourceFormat: 'entries_array',
      rawTree: cloneRawTree(rawScripts, { n: 0 }),
      variables: isRecord(rawVariables) ? cloneJson(rawVariables) : {},
      topExtras,
      hasLegacyScriptsKey,
      hasLegacyVariablesKey,
    };
  }

  if (hasLegacyScriptsKey || hasLegacyVariablesKey) {
    return {
      sourceFormat: 'legacy_keys',
      rawTree: cloneRawTree(ext.TavernHelper_scripts, { n: 0 }),
      variables: isRecord(ext.TavernHelper_characterScriptVariables)
        ? cloneJson(ext.TavernHelper_characterScriptVariables)
        : {},
      topExtras: {},
      hasLegacyScriptsKey,
      hasLegacyVariablesKey,
    };
  }

  return {
    sourceFormat: 'none',
    rawTree: [],
    variables: {},
    topExtras: {},
    hasLegacyScriptsKey,
    hasLegacyVariablesKey,
  };
}

export function isFolderNode(
  node: RawTavernHelperScriptTreeNode,
): node is RawTavernHelperFolderNode {
  return node.type === 'folder' && Array.isArray((node as RawTavernHelperFolderNode).scripts);
}

export function createStandardCardScriptNode(
  input: CardScriptAddInput,
): RawTavernHelperScriptNode {
  const { id, name, enabled, content, info, button, data, ...extras } = input;
  return {
    ...cloneJson(extras),
    type: 'script',
    id: typeof id === 'string' && id.trim() ? id.trim() : generateSafeId('sc'),
    name: name.trim() || '未命名脚本',
    content,
    info: typeof info === 'string' ? info : '',
    enabled: enabled !== false,
    button: button !== undefined ? cloneJson(button) : { enabled: false, buttons: [] },
    data: data !== undefined ? cloneJson(data) : {},
  };
}

export function findScriptNodeInTree(
  tree: RawTavernHelperScriptTreeNode[],
  id: string,
): RawTavernHelperScriptNode | null {
  for (const node of tree) {
    if (isFolderNode(node)) {
      const found = findScriptNodeInTree(node.scripts, id);
      if (found) return found;
    } else if (node.id === id) {
      return node;
    }
  }
  return null;
}

export function updateScriptNodeInTree(
  tree: RawTavernHelperScriptTreeNode[],
  id: string,
  patch: CardScriptPatchFields,
): boolean {
  const target = findScriptNodeInTree(tree, id);
  if (!target) return false;
  if (patch.name !== undefined) {
    target.name = patch.name;
  }
  if (patch.enabled !== undefined) {
    target.enabled = patch.enabled;
  }
  if (patch.info !== undefined) {
    target.info = patch.info;
  }
  if (patch.content !== undefined) {
    target.content = patch.content;
  }
  return true;
}

export function deleteScriptNodeFromTree(
  tree: RawTavernHelperScriptTreeNode[],
  id: string,
): boolean {
  for (let i = 0; i < tree.length; i++) {
    const node = tree[i];
    if (isFolderNode(node)) {
      if (deleteScriptNodeFromTree(node.scripts, id)) {
        return true;
      }
    } else if (node.id === id) {
      tree.splice(i, 1);
      return true;
    }
  }
  return false;
}

export function getTopLevelScriptIds(tree: readonly RawTavernHelperScriptTreeNode[]): string[] {
  const ids: string[] = [];
  for (const node of tree) {
    if (!isFolderNode(node) && typeof node.id === 'string' && node.id) {
      ids.push(node.id);
    }
  }
  return ids;
}

/**
 * Reorders top-level script nodes according to `orderedIds` while leaving
 * folder nodes and any unlisted script nodes in stable relative positions.
 */
export function reorderTopLevelScriptsInTree(
  tree: RawTavernHelperScriptTreeNode[],
  orderedIds: readonly string[],
): boolean {
  const scriptById = new Map<string, RawTavernHelperScriptNode>();
  const scriptSlots: number[] = [];

  for (let i = 0; i < tree.length; i++) {
    const node = tree[i];
    if (!isFolderNode(node) && typeof node.id === 'string') {
      scriptById.set(node.id, node);
      scriptSlots.push(i);
    }
  }

  if (scriptSlots.length === 0) return false;

  const placed = new Set<string>();
  const nextOrder: RawTavernHelperScriptNode[] = [];

  for (const id of orderedIds) {
    const found = scriptById.get(id);
    if (found && !placed.has(id)) {
      nextOrder.push(found);
      placed.add(id);
    }
  }

  // Append any top-level scripts not mentioned in orderedIds in original order
  for (const slotIdx of scriptSlots) {
    const node = tree[slotIdx] as RawTavernHelperScriptNode;
    if (node.id && !placed.has(node.id)) {
      nextOrder.push(node);
      placed.add(node.id);
    }
  }

  if (nextOrder.length !== scriptSlots.length) return false;
  for (let i = 0; i < scriptSlots.length; i++) {
    tree[scriptSlots[i]] = nextOrder[i];
  }
  return true;
}
