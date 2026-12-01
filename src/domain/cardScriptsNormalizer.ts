import type {
  NormalizedCardScript,
  NormalizedCardScriptsInfo,
  RawCharacterCard,
} from '@/types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
      const folderName = typeof item.name === 'string' && item.name.trim()
        ? item.name.trim()
        : `Folder_${i + 1}`;
      collectScriptNodes(item.scripts, [...folderPath, folderName], out);
      continue;
    }

    const content = typeof item.content === 'string' ? item.content : '';
    const name = typeof item.name === 'string' && item.name.trim()
      ? item.name.trim()
      : (typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `Script_${out.length + 1}`);
    const id = typeof item.id === 'string' && item.id.trim()
      ? item.id.trim()
      : `idx_${out.length}`;

    out.push({
      id,
      name,
      enabled: item.enabled !== false,
      content,
      info: typeof item.info === 'string' && item.info.trim() ? item.info : undefined,
      folderPath: [...folderPath],
    });
  }
}

/**
 * Lossless read-only normalizer for SillyTavern / TavernHelper card-level scripts & variables.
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
