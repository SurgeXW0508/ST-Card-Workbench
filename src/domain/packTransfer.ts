import type {
  PromptPack,
  PromptPlacement,
  PromptRole,
  QuickPromptAction,
  QuickPromptCapsule,
  ThreadDocument,
  WorkbenchConfigDocument,
} from '@/types';

const VALID_ROLES = new Set<PromptRole>(['system', 'user', 'assistant']);
const VALID_PLACEMENTS = new Set<PromptPlacement>(['before_history', 'after_history', 'post_user']);
const VALID_ACTIONS = new Set<QuickPromptAction>(['fill', 'send']);

export interface SinglePackExportEnvelope {
  format: 'st-card-workbench-pack';
  schemaVersion: 1;
  exportedAt: string;
  pack: PromptPack;
}

export interface PackLibraryExportEnvelope {
  format: 'st-card-workbench-packs';
  schemaVersion: 1;
  exportedAt: string;
  packs: PromptPack[];
}

export interface WorkbenchBackupEnvelope {
  format: 'st-card-workbench-backup';
  schemaVersion: 1;
  exportedAt: string;
  config: WorkbenchConfigDocument;
  threads: ThreadDocument[];
}

export type PackImportResult =
  | { ok: true; packs: PromptPack[] }
  | { ok: false; errors: string[] };

export type BackupImportResult =
  | { ok: true; config: WorkbenchConfigDocument; threads: ThreadDocument[] }
  | { ok: false; errors: string[] };

function createSafeId(prefix: string): string {
  const rand = typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${rand}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateQuickPromptCapsule(
  raw: unknown,
  pathPrefix: string,
): { capsule?: QuickPromptCapsule; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { errors: [`${pathPrefix}: must be an object`] };
  }

  const label = typeof raw.label === 'string' ? raw.label.trim() : '';
  const prompt = typeof raw.prompt === 'string' ? raw.prompt : '';
  const action = raw.action;

  if (!label) {
    errors.push(`${pathPrefix}.label: must be a non-empty string`);
  }
  if (!prompt.trim()) {
    errors.push(`${pathPrefix}.prompt: must be a non-empty string`);
  }
  if (typeof action !== 'string' || !VALID_ACTIONS.has(action as QuickPromptAction)) {
    errors.push(`${pathPrefix}.action: must be 'fill' or 'send'`);
  }

  if (errors.length > 0) {
    return { errors };
  }

  const id = typeof raw.id === 'string' && raw.id.trim()
    ? raw.id.trim()
    : createSafeId('qp');

  return {
    errors: [],
    capsule: {
      id,
      label,
      prompt,
      action: action as QuickPromptAction,
    },
  };
}

export function validatePromptPack(
  raw: unknown,
  pathPrefix = 'pack',
): { pack?: PromptPack; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { errors: [`${pathPrefix}: must be an object`] };
  }

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const category = typeof raw.category === 'string' && raw.category.trim()
    ? raw.category.trim()
    : '自定义';
  const role = raw.role;
  const placement = raw.placement;
  const content = typeof raw.content === 'string' ? raw.content : '';

  if (!name) {
    errors.push(`${pathPrefix}.name: must be a non-empty string`);
  }
  if (typeof role !== 'string' || !VALID_ROLES.has(role as PromptRole)) {
    errors.push(`${pathPrefix}.role: must be 'system', 'user', or 'assistant'`);
  }
  if (typeof placement !== 'string' || !VALID_PLACEMENTS.has(placement as PromptPlacement)) {
    errors.push(`${pathPrefix}.placement: must be 'before_history', 'after_history', or 'post_user'`);
  }
  if (typeof raw.content !== 'string') {
    errors.push(`${pathPrefix}.content: must be a string`);
  }

  const quickPrompts: QuickPromptCapsule[] = [];
  if (raw.quickPrompts !== undefined) {
    if (!Array.isArray(raw.quickPrompts)) {
      errors.push(`${pathPrefix}.quickPrompts: must be an array`);
    } else {
      raw.quickPrompts.forEach((item, idx) => {
        const res = validateQuickPromptCapsule(item, `${pathPrefix}.quickPrompts[${idx}]`);
        if (res.errors.length > 0) {
          errors.push(...res.errors);
        } else if (res.capsule) {
          quickPrompts.push(res.capsule);
        }
      });
    }
  }

  if (errors.length > 0) {
    return { errors };
  }

  const id = typeof raw.id === 'string' && raw.id.trim()
    ? raw.id.trim()
    : createSafeId('pack');
  const order = typeof raw.order === 'number' && Number.isFinite(raw.order) ? raw.order : 100;
  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : true;
  const description = typeof raw.description === 'string' ? raw.description : undefined;
  const builtin = typeof raw.builtin === 'boolean' ? raw.builtin : undefined;
  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
    ? raw.updatedAt
    : Date.now();

  return {
    errors: [],
    pack: {
      id,
      name,
      category,
      description,
      enabled,
      order,
      role: role as PromptRole,
      placement: placement as PromptPlacement,
      content,
      quickPrompts,
      builtin,
      updatedAt,
    },
  };
}

export function exportSinglePromptPackJson(pack: PromptPack): string {
  const envelope: SinglePackExportEnvelope = {
    format: 'st-card-workbench-pack',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    pack: {
      ...pack,
      quickPrompts: pack.quickPrompts.map((q) => ({ ...q })),
    },
  };
  return JSON.stringify(envelope, null, 2);
}

export function exportPromptPackLibraryJson(packs: readonly PromptPack[]): string {
  const envelope: PackLibraryExportEnvelope = {
    format: 'st-card-workbench-packs',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    packs: packs.map((pack) => ({
      ...pack,
      quickPrompts: pack.quickPrompts.map((q) => ({ ...q })),
    })),
  };
  return JSON.stringify(envelope, null, 2);
}

export function parseImportedPromptPacksJson(jsonText: string): PackImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`],
    };
  }

  let rawPacks: unknown[] = [];

  if (Array.isArray(parsed)) {
    rawPacks = parsed;
  } else if (isRecord(parsed)) {
    if (parsed.format === 'st-card-workbench-pack' && 'pack' in parsed) {
      rawPacks = [parsed.pack];
    } else if (parsed.format === 'st-card-workbench-packs' && Array.isArray(parsed.packs)) {
      rawPacks = parsed.packs;
    } else if (Array.isArray(parsed.packs)) {
      rawPacks = parsed.packs;
    } else if (typeof parsed.name === 'string' && 'content' in parsed) {
      rawPacks = [parsed];
    } else {
      return {
        ok: false,
        errors: ['Unrecognized Prompt Pack JSON format'],
      };
    }
  } else {
    return {
      ok: false,
      errors: ['Root JSON value must be an object or array'],
    };
  }

  if (rawPacks.length === 0) {
    return {
      ok: false,
      errors: ['Imported JSON contains zero prompt packs'],
    };
  }

  const packs: PromptPack[] = [];
  const errors: string[] = [];

  rawPacks.forEach((rawPack, idx) => {
    const validated = validatePromptPack(rawPack, `packs[${idx}]`);
    if (validated.errors.length > 0) {
      errors.push(...validated.errors);
    } else if (validated.pack) {
      packs.push(validated.pack);
    }
  });

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, packs };
}

export function exportWorkbenchBackupJson(
  config: WorkbenchConfigDocument,
  threads: readonly ThreadDocument[],
): string {
  const envelope: WorkbenchBackupEnvelope = {
    format: 'st-card-workbench-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    config,
    threads: [...threads],
  };
  return JSON.stringify(envelope, null, 2);
}

export function parseWorkbenchBackupJson(jsonText: string): BackupImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`],
    };
  }

  if (!isRecord(parsed) || parsed.format !== 'st-card-workbench-backup' || !isRecord(parsed.config)) {
    return {
      ok: false,
      errors: ['Not a valid ST-Card-Workbench backup file'],
    };
  }

  const rawConfig = parsed.config;
  const errors: string[] = [];

  if (rawConfig.schemaVersion !== 1) {
    errors.push(`Unsupported config schemaVersion: ${String(rawConfig.schemaVersion)}`);
  }

  const validatedPacks: PromptPack[] = [];
  if (Array.isArray(rawConfig.promptPacks)) {
    rawConfig.promptPacks.forEach((rawPack, idx) => {
      const res = validatePromptPack(rawPack, `config.promptPacks[${idx}]`);
      if (res.errors.length > 0) {
        errors.push(...res.errors);
      } else if (res.pack) {
        validatedPacks.push(res.pack);
      }
    });
  } else {
    errors.push('config.promptPacks must be an array');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const storageMode = rawConfig.storageMode === 'indexeddb' ? 'indexeddb' : 'server_files';
  const presetSourceMode = rawConfig.presetSourceMode === 'named' ? 'named' : 'in_use';
  const selectedNamedPreset = typeof rawConfig.selectedNamedPreset === 'string'
    ? rawConfig.selectedNamedPreset
    : '';

  const presetProfiles: WorkbenchConfigDocument['presetProfiles'] = {};
  if (rawConfig.presetProfiles !== undefined) {
    if (!isRecord(rawConfig.presetProfiles)) {
      errors.push('config.presetProfiles: must be an object');
    } else {
      for (const [key, val] of Object.entries(rawConfig.presetProfiles)) {
        if (!isRecord(val) || !Array.isArray(val.selectedPromptIds)) {
          errors.push(`config.presetProfiles["${key}"]: invalid preset lens profile`);
          continue;
        }
        presetProfiles[key] = {
          presetName: typeof val.presetName === 'string' ? val.presetName : key,
          selectedPromptIds: val.selectedPromptIds.filter((id): id is string => typeof id === 'string'),
          updatedAt: typeof val.updatedAt === 'number' && Number.isFinite(val.updatedAt) ? val.updatedAt : Date.now(),
        };
      }
    }
  }

  const scratchpad: WorkbenchConfigDocument['scratchpad'] = [];
  if (rawConfig.scratchpad !== undefined) {
    if (!Array.isArray(rawConfig.scratchpad)) {
      errors.push('config.scratchpad: must be an array');
    } else {
      rawConfig.scratchpad.forEach((item, idx) => {
        if (!isRecord(item) || typeof item.content !== 'string') {
          errors.push(`config.scratchpad[${idx}]: invalid scratchpad item`);
          return;
        }
        scratchpad.push({
          id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : createSafeId('note'),
          title: typeof item.title === 'string' && item.title.trim() ? item.title : '未命名草稿',
          content: item.content,
          sourceThreadId: typeof item.sourceThreadId === 'string' ? item.sourceThreadId : undefined,
          updatedAt: typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : Date.now(),
        });
      });
    }
  }

  const threads: ThreadDocument[] = [];
  const seenThreadIds = new Set<string>();
  if (parsed.threads !== undefined) {
    if (!Array.isArray(parsed.threads)) {
      errors.push('threads: must be an array');
    } else {
      parsed.threads.forEach((rawThread, tIdx) => {
        if (!isRecord(rawThread) || typeof rawThread.id !== 'string' || !Array.isArray(rawThread.messages)) {
          errors.push(`threads[${tIdx}]: must be an object with string id and messages array`);
          return;
        }
        const sanitizedId = rawThread.id.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64);
        const safeId = sanitizedId && !seenThreadIds.has(sanitizedId) ? sanitizedId : createSafeId('th');
        seenThreadIds.add(safeId);

        const messages: ThreadDocument['messages'] = [];
        rawThread.messages.forEach((msg, mIdx) => {
          if (!isRecord(msg) || typeof msg.content !== 'string' || !VALID_ROLES.has(msg.role as PromptRole)) {
            errors.push(`threads[${tIdx}].messages[${mIdx}]: invalid message role or content`);
            return;
          }
          const normalizedStatus =
            msg.status === 'streaming'
              ? 'stopped'
              : msg.status === 'done' || msg.status === 'stopped' || msg.status === 'error'
                ? msg.status
                : 'done';
          messages.push({
            id: typeof msg.id === 'string' && msg.id ? msg.id : createSafeId('msg'),
            role: msg.role as PromptRole,
            content: msg.content,
            reasoning: typeof msg.reasoning === 'string' ? msg.reasoning : undefined,
            createdAt: typeof msg.createdAt === 'number' && Number.isFinite(msg.createdAt) ? msg.createdAt : Date.now(),
            status: normalizedStatus,
            errorMessage: typeof msg.errorMessage === 'string' ? msg.errorMessage : undefined,
          });
        });

        threads.push({
          schemaVersion: 1,
          id: safeId,
          title: typeof rawThread.title === 'string' && rawThread.title.trim() ? rawThread.title : '导入对话',
          updatedAt: typeof rawThread.updatedAt === 'number' && Number.isFinite(rawThread.updatedAt) ? rawThread.updatedAt : Date.now(),
          messages,
        });
      });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    config: {
      schemaVersion: 1,
      storageMode,
      presetSourceMode,
      selectedNamedPreset,
      presetProfiles,
      promptPacks: validatedPacks,
      scratchpad,
    },
    threads,
  };
}
