import type {
  AuthoringBlueprint,
  CardSnapshotDocument,
  CardSnapshotIndex,
  ContextBudgetSettings,
  CustomQuickPrompt,
  PromptPack,
  PromptPlacement,
  PromptRole,
  QuickPromptAction,
  QuickPromptBarPrefs,
  QuickPromptCapsule,
  ScratchpadStatus,
  SnapshotBackupBundle,
  TaskProfile,
  ThreadDocument,
  WorkbenchConfigDocument,
  WorkbenchMessage,
} from '@/types';
import { STANDALONE_WORLDBOOK_SNAPSHOT_PREFIX } from '@/types';
import {
  backfillPendingDiffTargetAvatar,
  normalizeAuthoringMode,
  normalizeCardBinding,
  normalizeCompatLevel,
  normalizeMessageAttachments,
  normalizeStagingDiff,
} from '@/services/storage/threadRepository';
import { validateAuthoringBlueprint } from './authoringBlueprints';
import { getBuiltinManualById } from './builtinManuals';
import { deriveCardKey, generateSafeId } from './fingerprint';
import { validateTaskProfile } from './taskProfiles';

const VALID_ROLES = new Set<PromptRole>(['system', 'user', 'assistant']);
const VALID_PLACEMENTS = new Set<PromptPlacement>(['before_history', 'after_history', 'post_user']);
const VALID_ACTIONS = new Set<QuickPromptAction>(['fill', 'send']);
const VALID_SCRATCHPAD_STATUSES = new Set<ScratchpadStatus>(['confirmed', 'proposed', 'open', 'rejected']);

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
  /** Phase 2 optional card snapshots bundle (omitted in Phase 1 backups or when unchecked) */
  snapshots?: SnapshotBackupBundle;
}

export type PackImportResult =
  | { ok: true; packs: PromptPack[] }
  | { ok: false; errors: string[] };

export type BackupImportResult =
  | {
      ok: true;
      config: WorkbenchConfigDocument;
      threads: ThreadDocument[];
      snapshots?: SnapshotBackupBundle;
    }
  | { ok: false; errors: string[] };

function createSafeId(prefix: string): string {
  return generateSafeId(prefix);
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
  snapshots?: SnapshotBackupBundle,
): string {
  const envelope: WorkbenchBackupEnvelope = {
    format: 'st-card-workbench-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    config,
    threads: [...threads],
  };
  if (snapshots && (snapshots.indexes.length > 0 || snapshots.documents.length > 0)) {
    envelope.snapshots = snapshots;
  }
  return JSON.stringify(envelope, null, 2);
}

function parseSnapshotBackupBundle(
  raw: unknown,
  errors: string[],
): SnapshotBackupBundle | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (!isRecord(raw)) {
    errors.push('snapshots: must be an object');
    return undefined;
  }
  if (!Array.isArray(raw.indexes) || !Array.isArray(raw.documents)) {
    errors.push('snapshots: must contain indexes and documents arrays');
    return undefined;
  }

  const indexes: CardSnapshotIndex[] = [];
  raw.indexes.forEach((item, idx) => {
    if (
      !isRecord(item) ||
      typeof item.cardKey !== 'string' ||
      !/^[a-zA-Z0-9_-]{4,64}$/.test(item.cardKey) ||
      typeof item.avatar !== 'string' ||
      !item.avatar.trim() ||
      !Array.isArray(item.snapshots)
    ) {
      errors.push(`snapshots.indexes[${idx}]: invalid snapshot index`);
      return;
    }

    const rawScope = item.targetScope;
    const isWbPrefix = item.avatar.startsWith(STANDALONE_WORLDBOOK_SNAPSHOT_PREFIX);
    if (rawScope !== undefined && rawScope !== 'character_card' && rawScope !== 'standalone_worldbook') {
      errors.push(`snapshots.indexes[${idx}].targetScope: invalid scope "${String(rawScope)}"`);
      return;
    }

    if (rawScope === 'standalone_worldbook' || isWbPrefix) {
      if (rawScope !== 'standalone_worldbook') {
        errors.push(`snapshots.indexes[${idx}]: wb:// snapshot index must declare targetScope="standalone_worldbook"`);
        return;
      }
      const wbName = typeof item.worldbookName === 'string' ? item.worldbookName.trim() : '';
      const expectedAvatar = `${STANDALONE_WORLDBOOK_SNAPSHOT_PREFIX}${wbName}`;
      if (!wbName || item.avatar !== expectedAvatar) {
        errors.push(`snapshots.indexes[${idx}]: standalone worldbook snapshot avatar must match "wb://<worldbookName>"`);
        return;
      }
      const expectedKey = deriveCardKey(expectedAvatar);
      if (item.cardKey !== expectedKey) {
        errors.push(`snapshots.indexes[${idx}]: standalone worldbook cardKey mismatch for "${wbName}"`);
        return;
      }
    } else {
      const expectedKey = deriveCardKey(item.avatar);
      if (item.cardKey !== expectedKey) {
        errors.push(`snapshots.indexes[${idx}]: card snapshot cardKey mismatch for "${item.avatar}"`);
        return;
      }
    }

    indexes.push(JSON.parse(JSON.stringify(item)) as CardSnapshotIndex);
  });

  const documents: CardSnapshotDocument[] = [];
  raw.documents.forEach((item, idx) => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{3,64}$/.test(item.id) ||
      typeof item.cardKey !== 'string' ||
      !/^[a-zA-Z0-9_-]{4,64}$/.test(item.cardKey) ||
      typeof item.avatar !== 'string' ||
      !item.avatar.trim()
    ) {
      errors.push(`snapshots.documents[${idx}]: invalid snapshot document`);
      return;
    }

    const rawScope = item.targetScope;
    const isWbPrefix = item.avatar.startsWith(STANDALONE_WORLDBOOK_SNAPSHOT_PREFIX);
    if (rawScope !== undefined && rawScope !== 'character_card' && rawScope !== 'standalone_worldbook') {
      errors.push(`snapshots.documents[${idx}].targetScope: invalid scope "${String(rawScope)}"`);
      return;
    }

    if (rawScope === 'standalone_worldbook' || isWbPrefix) {
      if (rawScope !== 'standalone_worldbook') {
        errors.push(`snapshots.documents[${idx}]: wb:// snapshot document must declare targetScope="standalone_worldbook"`);
        return;
      }
      const wbName = typeof item.worldbookName === 'string' ? item.worldbookName.trim() : '';
      const expectedAvatar = `${STANDALONE_WORLDBOOK_SNAPSHOT_PREFIX}${wbName}`;
      if (!wbName || item.avatar !== expectedAvatar) {
        errors.push(`snapshots.documents[${idx}]: standalone worldbook snapshot avatar must match "wb://<worldbookName>"`);
        return;
      }
      if (item.cardKey !== deriveCardKey(expectedAvatar)) {
        errors.push(`snapshots.documents[${idx}]: standalone worldbook snapshot cardKey mismatch for "${wbName}"`);
        return;
      }
      if (item.card !== null && item.card !== undefined) {
        errors.push(`snapshots.documents[${idx}]: standalone worldbook snapshot must not contain a character card`);
        return;
      }
      if (!isRecord(item.worldbook) || !isRecord(item.worldbook.entries)) {
        errors.push(`snapshots.documents[${idx}]: standalone worldbook snapshot requires a valid worldbook object`);
        return;
      }
      const cloned = JSON.parse(JSON.stringify(item)) as CardSnapshotDocument;
      cloned.card = null;
      cloned.targetScope = 'standalone_worldbook';
      cloned.worldbookName = wbName;
      cloned.primaryWorldbookName = wbName;
      documents.push(cloned);
      return;
    }

    // Standard character_card snapshot
    if (!isRecord(item.card)) {
      errors.push(`snapshots.documents[${idx}]: character card snapshot requires a valid card object`);
      return;
    }
    if (item.cardKey !== deriveCardKey(item.avatar)) {
      errors.push(`snapshots.documents[${idx}]: character card snapshot cardKey mismatch for "${item.avatar}"`);
      return;
    }
    documents.push(JSON.parse(JSON.stringify(item)) as CardSnapshotDocument);
  });

  return { indexes, documents };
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
        const status =
          typeof item.status === 'string' && VALID_SCRATCHPAD_STATUSES.has(item.status as ScratchpadStatus)
            ? (item.status as ScratchpadStatus)
            : undefined;
        scratchpad.push({
          id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : createSafeId('note'),
          title: typeof item.title === 'string' && item.title.trim() ? item.title : '未命名草稿',
          content: item.content,
          ...(status ? { status } : {}),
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
          const normalizedMsg: WorkbenchMessage = {
            id: typeof msg.id === 'string' && msg.id ? msg.id : createSafeId('msg'),
            role: msg.role as PromptRole,
            content: msg.content,
            reasoning: typeof msg.reasoning === 'string' ? msg.reasoning : undefined,
            createdAt: typeof msg.createdAt === 'number' && Number.isFinite(msg.createdAt) ? msg.createdAt : Date.now(),
            status: normalizedStatus,
            errorMessage: typeof msg.errorMessage === 'string' ? msg.errorMessage : undefined,
          };
          if (msg.kind === 'chat' || msg.kind === 'read_result') normalizedMsg.kind = msg.kind;
          if (typeof msg.readSummary === 'string') normalizedMsg.readSummary = msg.readSummary;
          if (typeof msg.readTurnRootId === 'string') normalizedMsg.readTurnRootId = msg.readTurnRootId;
          if (typeof msg.patchSummary === 'string') normalizedMsg.patchSummary = msg.patchSummary;
          if (typeof msg.protocolNotice === 'string') normalizedMsg.protocolNotice = msg.protocolNotice;
          if (typeof msg.collapsedInContext === 'boolean') normalizedMsg.collapsedInContext = msg.collapsedInContext;
          if (typeof msg.finishReason === 'string' && msg.finishReason.trim()) normalizedMsg.finishReason = msg.finishReason.trim();
          if (typeof msg.continuationScope === 'string') normalizedMsg.continuationScope = msg.continuationScope;
          if (msg.truncatedByLength === true) normalizedMsg.truncatedByLength = true;
          const attachments = normalizeMessageAttachments(msg.attachments);
          if (attachments) normalizedMsg.attachments = attachments;
          messages.push(normalizedMsg);
        });

        const threadDoc: ThreadDocument = {
          schemaVersion: 1,
          id: safeId,
          title: typeof rawThread.title === 'string' && rawThread.title.trim() ? rawThread.title : '导入对话',
          updatedAt: typeof rawThread.updatedAt === 'number' && Number.isFinite(rawThread.updatedAt) ? rawThread.updatedAt : Date.now(),
          messages,
        };

        const boundCard = normalizeCardBinding(rawThread.boundCard);
        if (boundCard !== undefined) threadDoc.boundCard = boundCard;
        const authoringMode = normalizeAuthoringMode(rawThread.authoringMode);
        if (authoringMode !== undefined) threadDoc.authoringMode = authoringMode;
        const stagingDiff = normalizeStagingDiff(rawThread.stagingDiff);
        if (stagingDiff !== undefined) {
          backfillPendingDiffTargetAvatar(stagingDiff, boundCard?.avatar);
          threadDoc.stagingDiff = stagingDiff;
        }
        if (rawThread.activeBlueprintId === null) {
          threadDoc.activeBlueprintId = null;
        } else if (typeof rawThread.activeBlueprintId === 'string' && rawThread.activeBlueprintId.trim()) {
          threadDoc.activeBlueprintId = rawThread.activeBlueprintId.trim();
        }
        const compatLevel = normalizeCompatLevel(rawThread.compatLevel);
        if (compatLevel !== undefined) {
          threadDoc.compatLevel = compatLevel;
        }
        if (typeof rawThread.profileId === 'string' && rawThread.profileId.trim()) {
          threadDoc.profileId = rawThread.profileId.trim();
        }
        if (rawThread.boundWorldbookName === null) {
          threadDoc.boundWorldbookName = null;
        } else if (typeof rawThread.boundWorldbookName === 'string' && rawThread.boundWorldbookName.trim()) {
          threadDoc.boundWorldbookName = rawThread.boundWorldbookName.trim();
        }

        threads.push(threadDoc);
      });
    }
  }

  const snapshots = parseSnapshotBackupBundle(parsed.snapshots, errors);

  let seededBuiltinPackIds: string[] | undefined;
  if (Array.isArray(rawConfig.seededBuiltinPackIds)) {
    seededBuiltinPackIds = Array.from(
      new Set(
        rawConfig.seededBuiltinPackIds.filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0,
        ),
      ),
    );
  }

  let mvuCdnPreference: WorkbenchConfigDocument['mvuCdnPreference'];
  if (isRecord(rawConfig.mvuCdnPreference) && typeof rawConfig.mvuCdnPreference.cdnHost === 'string') {
    const cdnHost = rawConfig.mvuCdnPreference.cdnHost.trim();
    if (cdnHost) {
      mvuCdnPreference = {
        cdnHost,
        ...(typeof rawConfig.mvuCdnPreference.customPrefix === 'string' &&
        rawConfig.mvuCdnPreference.customPrefix.trim()
          ? { customPrefix: rawConfig.mvuCdnPreference.customPrefix.trim() }
          : {}),
        ...(typeof rawConfig.mvuCdnPreference.allowSandboxCdn === 'boolean'
          ? { allowSandboxCdn: rawConfig.mvuCdnPreference.allowSandboxCdn }
          : {}),
      };
    }
  }

  let authoringBlueprints: AuthoringBlueprint[] | undefined;
  if (rawConfig.authoringBlueprints !== undefined) {
    if (!Array.isArray(rawConfig.authoringBlueprints)) {
      errors.push('config.authoringBlueprints: must be an array');
    } else {
      authoringBlueprints = [];
      rawConfig.authoringBlueprints.forEach((rawBp, idx) => {
        const res = validateAuthoringBlueprint(rawBp, `config.authoringBlueprints[${idx}]`);
        if (res.errors.length > 0) {
          errors.push(...res.errors);
        } else if (res.blueprint) {
          authoringBlueprints!.push(res.blueprint);
        }
      });
    }
  }

  let manualOverrides: Record<string, string> | undefined;
  if (isRecord(rawConfig.manualOverrides)) {
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawConfig.manualOverrides)) {
      if (getBuiltinManualById(k) && typeof v === 'string' && v.trim()) {
        cleaned[k] = v;
      }
    }
    if (Object.keys(cleaned).length > 0) {
      manualOverrides = cleaned;
    }
  }

  let contextBudget: ContextBudgetSettings | undefined;
  if (isRecord(rawConfig.contextBudget)) {
    const cb = rawConfig.contextBudget;
    contextBudget = {
      unlimitedPassThrough: Boolean(cb.unlimitedPassThrough),
      readMaxChars:
        typeof cb.readMaxChars === 'number' && Number.isFinite(cb.readMaxChars) && cb.readMaxChars >= 1000
          ? Math.floor(cb.readMaxChars)
          : 48000,
      catalogMaxChars:
        typeof cb.catalogMaxChars === 'number' && Number.isFinite(cb.catalogMaxChars) && cb.catalogMaxChars >= 1000
          ? Math.floor(cb.catalogMaxChars)
          : 16000,
      mvuSummaryMaxChars:
        typeof cb.mvuSummaryMaxChars === 'number' && Number.isFinite(cb.mvuSummaryMaxChars) && cb.mvuSummaryMaxChars >= 200
          ? Math.floor(cb.mvuSummaryMaxChars)
          : 3200,
      diagnosticsMaxChars:
        typeof cb.diagnosticsMaxChars === 'number' && Number.isFinite(cb.diagnosticsMaxChars) && cb.diagnosticsMaxChars >= 600
          ? Math.floor(cb.diagnosticsMaxChars)
          : 6000,
      retainRecentReadTurns:
        cb.retainRecentReadTurns === null
          ? null
          : typeof cb.retainRecentReadTurns === 'number' && Number.isFinite(cb.retainRecentReadTurns) && cb.retainRecentReadTurns >= 0
            ? Math.floor(cb.retainRecentReadTurns)
            : 4,
      maxOutputTokensOverride:
        typeof cb.maxOutputTokensOverride === 'number' && Number.isFinite(cb.maxOutputTokensOverride) && cb.maxOutputTokensOverride > 0
          ? Math.floor(cb.maxOutputTokensOverride)
          : null,
      ...(cb.stopStringPolicy === 'strip' || cb.stopStringPolicy === 'follow_host'
        ? { stopStringPolicy: cb.stopStringPolicy }
        : {}),
    };
  }

  const mountConfirmedScratchpad =
    typeof rawConfig.mountConfirmedScratchpad === 'boolean'
      ? rawConfig.mountConfirmedScratchpad
      : undefined;

  let customQuickPrompts: CustomQuickPrompt[] | undefined;
  if (Array.isArray(rawConfig.customQuickPrompts)) {
    customQuickPrompts = [];
    for (const item of rawConfig.customQuickPrompts) {
      if (!isRecord(item)) continue;
      if (typeof item.id !== 'string' || !item.id.trim()) continue;
      if (typeof item.label !== 'string' || !item.label.trim()) continue;
      if (typeof item.prompt !== 'string' || !item.prompt.trim()) continue;
      customQuickPrompts.push({
        id: item.id.trim(),
        label: item.label.trim(),
        prompt: item.prompt,
        action: item.action === 'send' ? 'send' : 'fill',
        ...(typeof item.category === 'string' && item.category.trim()
          ? { category: item.category.trim() }
          : {}),
        updatedAt:
          typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt)
            ? item.updatedAt
            : Date.now(),
      });
    }
  }

  let quickPromptPrefs: QuickPromptBarPrefs | undefined;
  if (isRecord(rawConfig.quickPromptPrefs)) {
    const qp = rawConfig.quickPromptPrefs;
    const out: QuickPromptBarPrefs = {};
    if (Array.isArray(qp.order)) {
      const order = Array.from(
        new Set(qp.order.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)),
      );
      if (order.length > 0) out.order = order;
    }
    if (Array.isArray(qp.hiddenKeys)) {
      const hiddenKeys = Array.from(
        new Set(
          qp.hiddenKeys.filter((k): k is string => typeof k === 'string' && k.trim().length > 0),
        ),
      );
      if (hiddenKeys.length > 0) out.hiddenKeys = hiddenKeys;
    }
    if (qp.maxVisible === null) {
      out.maxVisible = null;
    } else if (typeof qp.maxVisible === 'number' && Number.isFinite(qp.maxVisible) && qp.maxVisible > 0) {
      out.maxVisible = Math.floor(qp.maxVisible);
    }
    if (Object.keys(out).length > 0) {
      quickPromptPrefs = out;
    }
  }

  let taskProfiles: TaskProfile[] | undefined;
  if (rawConfig.taskProfiles !== undefined) {
    if (!Array.isArray(rawConfig.taskProfiles)) {
      errors.push('config.taskProfiles: must be an array');
    } else {
      taskProfiles = [];
      const seenProfileIds = new Set<string>();
      rawConfig.taskProfiles.forEach((rawProf, idx) => {
        const res = validateTaskProfile(rawProf, `config.taskProfiles[${idx}]`);
        if (res.errors.length > 0) {
          errors.push(...res.errors);
        } else if (res.profile) {
          if (seenProfileIds.has(res.profile.id)) {
            errors.push(`config.taskProfiles[${idx}].id: duplicate profile ID "${res.profile.id}"`);
          } else {
            seenProfileIds.add(res.profile.id);
            taskProfiles!.push(res.profile);
          }
        }
      });
    }
  }

  let seededBuiltinProfileIds: string[] | undefined;
  if (Array.isArray(rawConfig.seededBuiltinProfileIds)) {
    seededBuiltinProfileIds = Array.from(
      new Set(
        rawConfig.seededBuiltinProfileIds.filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0,
        ),
      ),
    );
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const parsedConfig: WorkbenchConfigDocument = {
    schemaVersion: 1,
    storageMode,
    presetSourceMode,
    selectedNamedPreset,
    presetProfiles,
    promptPacks: validatedPacks,
    scratchpad,
  };
  if (seededBuiltinPackIds !== undefined) {
    parsedConfig.seededBuiltinPackIds = seededBuiltinPackIds;
  }
  if (mvuCdnPreference !== undefined) {
    parsedConfig.mvuCdnPreference = mvuCdnPreference;
  }
  if (authoringBlueprints !== undefined) {
    parsedConfig.authoringBlueprints = authoringBlueprints;
  }
  if (manualOverrides !== undefined) {
    parsedConfig.manualOverrides = manualOverrides;
  }
  if (contextBudget !== undefined) {
    parsedConfig.contextBudget = contextBudget;
  }
  if (mountConfirmedScratchpad !== undefined) {
    parsedConfig.mountConfirmedScratchpad = mountConfirmedScratchpad;
  }
  if (customQuickPrompts !== undefined) {
    parsedConfig.customQuickPrompts = customQuickPrompts;
  }
  if (quickPromptPrefs !== undefined) {
    parsedConfig.quickPromptPrefs = quickPromptPrefs;
  }
  if (taskProfiles !== undefined) {
    parsedConfig.taskProfiles = taskProfiles;
  }
  if (seededBuiltinProfileIds !== undefined) {
    parsedConfig.seededBuiltinProfileIds = seededBuiltinProfileIds;
  }

  return {
    ok: true,
    config: parsedConfig,
    threads,
    snapshots,
  };
}
