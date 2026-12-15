import type {
  AuthoringBlueprint,
  CardSnapshotDocument,
  CardSnapshotIndex,
  CardSnapshotMeta,
  CustomQuickPrompt,
  PresetLensProfile,
  PromptPack,
  QuickPromptBarPrefs,
  ScratchpadItem,
  SnapshotBackupBundle,
  StorageMode,
  ThreadDocument,
  ThreadsIndexDocument,
  ThreadSummary,
  WorkbenchConfigDocument,
  WorkbenchMessage,
} from '@/types';
import { validateAuthoringBlueprint } from './authoringBlueprints';
import { getBuiltinManualById } from './builtinManuals';
import { validatePromptPack } from './packTransfer';
import {
  backfillPendingDiffTargetAvatar,
  getThreadFileName,
  normalizeAuthoringMode,
  normalizeCardBinding,
  normalizeCompatLevel,
  normalizeStagingDiff,
  normalizeThreadMessages,
} from '@/services/storage';

export interface ExistingStorageSnapshot {
  config: WorkbenchConfigDocument | null;
  threadsIndex: ThreadsIndexDocument | null;
  threads: readonly ThreadDocument[];
}

export interface IncomingTransferData {
  config: WorkbenchConfigDocument;
  threads: readonly ThreadDocument[];
}

export interface MergedWorkbenchData {
  config: WorkbenchConfigDocument;
  threadsIndex: ThreadsIndexDocument;
  threads: ThreadDocument[];
}

export interface ValidationOutcome {
  ok: boolean;
  errors: string[];
}

const VALID_ROLES = new Set(['system', 'user', 'assistant']);

function clonePack(pack: PromptPack): PromptPack {
  return {
    ...pack,
    quickPrompts: pack.quickPrompts.map((qp) => ({ ...qp })),
  };
}

function cloneProfile(profile: PresetLensProfile): PresetLensProfile {
  return {
    presetName: profile.presetName,
    selectedPromptIds: [...profile.selectedPromptIds],
    updatedAt: profile.updatedAt,
  };
}

function cloneScratchpad(item: ScratchpadItem): ScratchpadItem {
  return { ...item };
}

function cloneBlueprint(bp: AuthoringBlueprint): AuthoringBlueprint {
  return { ...bp };
}

function cloneCustomQuickPrompt(qp: CustomQuickPrompt): CustomQuickPrompt {
  return {
    id: qp.id,
    label: qp.label,
    prompt: qp.prompt,
    action: qp.action === 'send' ? 'send' : 'fill',
    ...(typeof qp.category === 'string' && qp.category.trim() ? { category: qp.category.trim() } : {}),
    updatedAt: typeof qp.updatedAt === 'number' && Number.isFinite(qp.updatedAt) ? qp.updatedAt : Date.now(),
  };
}

function normalizeQuickPromptPrefs(raw: unknown): QuickPromptBarPrefs | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const out: QuickPromptBarPrefs = {};
  if (Array.isArray(rec.order)) {
    const order = Array.from(
      new Set(rec.order.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)),
    );
    if (order.length > 0) out.order = order;
  }
  if (Array.isArray(rec.hiddenKeys)) {
    const hiddenKeys = Array.from(
      new Set(rec.hiddenKeys.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)),
    );
    if (hiddenKeys.length > 0) out.hiddenKeys = hiddenKeys;
  }
  if (rec.maxVisible === null) {
    out.maxVisible = null;
  } else if (typeof rec.maxVisible === 'number' && Number.isFinite(rec.maxVisible) && rec.maxVisible > 0) {
    out.maxVisible = Math.floor(rec.maxVisible);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function cloneThread(thread: ThreadDocument): ThreadDocument {
  const cloned: ThreadDocument = {
    schemaVersion: 1,
    id: thread.id,
    title: thread.title,
    updatedAt: thread.updatedAt,
    messages: normalizeThreadMessages(thread.messages),
  };
  const boundCard = normalizeCardBinding(thread.boundCard);
  if (boundCard !== undefined) cloned.boundCard = boundCard;
  const authoringMode = normalizeAuthoringMode(thread.authoringMode);
  if (authoringMode !== undefined) cloned.authoringMode = authoringMode;
  const stagingDiff = normalizeStagingDiff(thread.stagingDiff);
  if (stagingDiff !== undefined) {
    backfillPendingDiffTargetAvatar(stagingDiff, boundCard?.avatar);
    cloned.stagingDiff = stagingDiff;
  }
  if (thread.activeBlueprintId === null) {
    cloned.activeBlueprintId = null;
  } else if (typeof thread.activeBlueprintId === 'string' && thread.activeBlueprintId.trim()) {
    cloned.activeBlueprintId = thread.activeBlueprintId.trim();
  }
  const compatLevel = normalizeCompatLevel(thread.compatLevel);
  if (compatLevel !== undefined) {
    cloned.compatLevel = compatLevel;
  }
  return cloned;
}

/**
 * Full pre-write validation shared by backup restore AND storage migration.
 * Ensures zero writes happen if any entity ID, filename, or field is invalid.
 */
export function validateTransferData(data: IncomingTransferData): ValidationOutcome {
  const errors: string[] = [];
  const { config, threads } = data;

  if (!config || typeof config !== 'object') {
    errors.push('config: must be an object');
  } else {
    if (config.schemaVersion !== 1) {
      errors.push(`config.schemaVersion: unsupported version ${String(config.schemaVersion)}`);
    }
    if (!Array.isArray(config.promptPacks)) {
      errors.push('config.promptPacks: must be an array');
    } else {
      config.promptPacks.forEach((pack, idx) => {
        const res = validatePromptPack(pack, `config.promptPacks[${idx}]`);
        if (res.errors.length > 0) {
          errors.push(...res.errors);
        }
      });
    }

    if (!config.presetProfiles || typeof config.presetProfiles !== 'object' || Array.isArray(config.presetProfiles)) {
      errors.push('config.presetProfiles: must be an object');
    } else {
      for (const [key, profile] of Object.entries(config.presetProfiles)) {
        if (!profile || typeof profile !== 'object' || !Array.isArray(profile.selectedPromptIds)) {
          errors.push(`config.presetProfiles["${key}"]: invalid preset lens profile`);
        }
      }
    }

    if (!Array.isArray(config.scratchpad)) {
      errors.push('config.scratchpad: must be an array');
    } else {
      config.scratchpad.forEach((item, idx) => {
        if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim()) {
          errors.push(`config.scratchpad[${idx}].id: must be a non-empty string`);
        }
        if (!item || typeof item.content !== 'string') {
          errors.push(`config.scratchpad[${idx}].content: must be a string`);
        }
      });
    }

    if (config.authoringBlueprints !== undefined) {
      if (!Array.isArray(config.authoringBlueprints)) {
        errors.push('config.authoringBlueprints: must be an array');
      } else {
        config.authoringBlueprints.forEach((bp, idx) => {
          const res = validateAuthoringBlueprint(bp, `config.authoringBlueprints[${idx}]`);
          if (res.errors.length > 0) {
            errors.push(...res.errors);
          }
        });
      }
    }
  }

  if (!Array.isArray(threads)) {
    errors.push('threads: must be an array');
  } else {
    const seenIds = new Set<string>();
    threads.forEach((thread, idx) => {
      if (!thread || typeof thread !== 'object') {
        errors.push(`threads[${idx}]: must be an object`);
        return;
      }
      if (typeof thread.id !== 'string' || !thread.id.trim()) {
        errors.push(`threads[${idx}].id: must be a non-empty string`);
      } else {
        try {
          getThreadFileName(thread.id);
        } catch (err) {
          errors.push(`threads[${idx}].id: ${err instanceof Error ? err.message : String(err)}`);
        }
        if (seenIds.has(thread.id)) {
          errors.push(`threads[${idx}].id: duplicate thread ID "${thread.id}"`);
        }
        seenIds.add(thread.id);
      }

      if (!Array.isArray(thread.messages)) {
        errors.push(`threads[${idx}].messages: must be an array`);
      } else {
        thread.messages.forEach((msg: WorkbenchMessage, mIdx: number) => {
          if (!msg || typeof msg !== 'object') {
            errors.push(`threads[${idx}].messages[${mIdx}]: must be an object`);
            return;
          }
          if (!VALID_ROLES.has(msg.role)) {
            errors.push(`threads[${idx}].messages[${mIdx}].role: invalid role "${String(msg.role)}"`);
          }
          if (typeof msg.content !== 'string') {
            errors.push(`threads[${idx}].messages[${mIdx}].content: must be a string`);
          }
        });
      }
    });
  }

  return {
    ok: errors.length === 0,
    errors,
  };
}

function mergeById<T extends { id: string; updatedAt: number }>(
  existing: readonly T[],
  incoming: readonly T[],
  clone: (item: T) => T,
): T[] {
  const map = new Map<string, T>();

  for (const item of existing) {
    map.set(item.id, clone(item));
  }

  for (const item of incoming) {
    const prev = map.get(item.id);
    if (!prev) {
      map.set(item.id, clone(item));
      continue;
    }
    const prevTs = Number.isFinite(prev.updatedAt) ? prev.updatedAt : 0;
    const nextTs = Number.isFinite(item.updatedAt) ? item.updatedAt : 0;
    // Newer updatedAt wins; tie favors incoming.
    if (nextTs >= prevTs) {
      map.set(item.id, clone(item));
    }
  }

  return Array.from(map.values());
}

function mergePresetProfiles(
  existing: Record<string, PresetLensProfile>,
  incoming: Record<string, PresetLensProfile>,
): Record<string, PresetLensProfile> {
  const merged: Record<string, PresetLensProfile> = {};

  for (const [key, profile] of Object.entries(existing)) {
    merged[key] = cloneProfile(profile);
  }

  for (const [key, profile] of Object.entries(incoming)) {
    const prev = merged[key];
    if (!prev) {
      merged[key] = cloneProfile(profile);
      continue;
    }
    const prevTs = Number.isFinite(prev.updatedAt) ? prev.updatedAt : 0;
    const nextTs = Number.isFinite(profile.updatedAt) ? profile.updatedAt : 0;
    if (nextTs >= prevTs) {
      merged[key] = cloneProfile(profile);
    }
  }

  return merged;
}

/**
 * Pure non-destructive union merge shared by Backup Restore and Storage Migration:
 * - Threads, Prompt Packs, Scratchpad items, Preset Lens profiles take union by ID/key.
 * - On ID/key collision: newer `updatedAt` wins; equal timestamps favor incoming.
 * - Scalar settings (`presetSourceMode`, `selectedNamedPreset`) take incoming values.
 * - `storageMode` is ALWAYS bound to `targetStorageMode` (backup mode never overrides target).
 * - Deletions do not propagate.
 */
export function mergeWorkbenchData(
  existing: ExistingStorageSnapshot,
  incoming: IncomingTransferData,
  targetStorageMode: StorageMode,
): MergedWorkbenchData {
  const existingConfig = existing.config;

  const mergedPacks = mergeById(
    existingConfig?.promptPacks ?? [],
    incoming.config.promptPacks,
    clonePack,
  );

  const mergedScratchpad = mergeById(
    existingConfig?.scratchpad ?? [],
    incoming.config.scratchpad,
    cloneScratchpad,
  ).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));

  const mergedProfiles = mergePresetProfiles(
    existingConfig?.presetProfiles ?? {},
    incoming.config.presetProfiles ?? {},
  );

  const mergedThreads = mergeById(
    existing.threads,
    incoming.threads,
    cloneThread,
  ).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));

  const threadSummaries: ThreadSummary[] = mergedThreads.map((t) => {
    const summary: ThreadSummary = {
      id: t.id,
      title: t.title,
      updatedAt: t.updatedAt,
      messageCount: t.messages.length,
    };
    if (t.boundCard?.avatar) {
      summary.boundCardAvatar = t.boundCard.avatar;
      summary.boundCardName = t.boundCard.displayName;
    }
    return summary;
  });

  const mergedThreadIds = new Set(mergedThreads.map((t) => t.id));
  const preservedActiveId = existing.threadsIndex?.activeThreadId;
  const activeThreadId =
    preservedActiveId && mergedThreadIds.has(preservedActiveId)
      ? preservedActiveId
      : (mergedThreads[0]?.id ?? null);

  const mergedConfig: WorkbenchConfigDocument = {
    schemaVersion: 1,
    storageMode: targetStorageMode,
    presetSourceMode: incoming.config.presetSourceMode === 'named' ? 'named' : 'in_use',
    selectedNamedPreset: incoming.config.selectedNamedPreset ?? '',
    presetProfiles: mergedProfiles,
    promptPacks: mergedPacks,
    scratchpad: mergedScratchpad,
  };

  // Preserve union of seededBuiltinPackIds so deleted built-in packs never resurrect across merge/restore
  const hasExistingSeeded = Array.isArray(existingConfig?.seededBuiltinPackIds);
  const hasIncomingSeeded = Array.isArray(incoming.config.seededBuiltinPackIds);
  if (hasExistingSeeded || hasIncomingSeeded) {
    const unionSeeded = new Set<string>();
    for (const id of existingConfig?.seededBuiltinPackIds ?? []) {
      if (typeof id === 'string' && id.trim()) unionSeeded.add(id.trim());
    }
    for (const id of incoming.config.seededBuiltinPackIds ?? []) {
      if (typeof id === 'string' && id.trim()) unionSeeded.add(id.trim());
    }
    mergedConfig.seededBuiltinPackIds = Array.from(unionSeeded);
  }

  // Carry MVU CDN preference (incoming takes precedence if defined, else existing)
  const prefSource = incoming.config.mvuCdnPreference ?? existingConfig?.mvuCdnPreference;
  if (prefSource && typeof prefSource.cdnHost === 'string' && prefSource.cdnHost.trim()) {
    mergedConfig.mvuCdnPreference = {
      cdnHost: prefSource.cdnHost.trim(),
      ...(typeof prefSource.customPrefix === 'string' && prefSource.customPrefix.trim()
        ? { customPrefix: prefSource.customPrefix.trim() }
        : {}),
      ...(typeof prefSource.allowSandboxCdn === 'boolean'
        ? { allowSandboxCdn: prefSource.allowSandboxCdn }
        : {}),
    };
  }

  // Phase 5A: Union merge Authoring Blueprints by ID (newer updatedAt wins)
  const hasExistingBlueprints = Array.isArray(existingConfig?.authoringBlueprints);
  const hasIncomingBlueprints = Array.isArray(incoming.config.authoringBlueprints);
  if (hasExistingBlueprints || hasIncomingBlueprints) {
    mergedConfig.authoringBlueprints = mergeById(
      existingConfig?.authoringBlueprints ?? [],
      incoming.config.authoringBlueprints ?? [],
      cloneBlueprint,
    ).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  }

  // Phase 5A: Union merge manualOverrides (incoming wins on key collision, whitelisted to known manual IDs)
  if (existingConfig?.manualOverrides || incoming.config.manualOverrides) {
    const mergedOverrides: Record<string, string> = {};
    for (const [k, v] of Object.entries(existingConfig?.manualOverrides ?? {})) {
      if (getBuiltinManualById(k) && typeof v === 'string' && v.trim()) mergedOverrides[k] = v;
    }
    for (const [k, v] of Object.entries(incoming.config.manualOverrides ?? {})) {
      if (getBuiltinManualById(k) && typeof v === 'string' && v.trim()) mergedOverrides[k] = v;
    }
    if (Object.keys(mergedOverrides).length > 0) {
      mergedConfig.manualOverrides = mergedOverrides;
    }
  }

  // Phase 5A: Carry contextBudget & mountConfirmedScratchpad
  const budgetSource = incoming.config.contextBudget ?? existingConfig?.contextBudget;
  if (budgetSource) {
    mergedConfig.contextBudget = { ...budgetSource };
  }
  const mountConfirmed =
    incoming.config.mountConfirmedScratchpad ?? existingConfig?.mountConfirmedScratchpad;
  if (typeof mountConfirmed === 'boolean') {
    mergedConfig.mountConfirmedScratchpad = mountConfirmed;
  }

  // Phase 6 polish: Union merge standalone CustomQuickPrompts by ID (newer updatedAt wins)
  const hasExistingCustomQp = Array.isArray(existingConfig?.customQuickPrompts);
  const hasIncomingCustomQp = Array.isArray(incoming.config.customQuickPrompts);
  if (hasExistingCustomQp || hasIncomingCustomQp) {
    mergedConfig.customQuickPrompts = mergeById(
      existingConfig?.customQuickPrompts ?? [],
      incoming.config.customQuickPrompts ?? [],
      cloneCustomQuickPrompt,
    );
  }

  // Phase 6 polish: Carry quickPromptPrefs (incoming takes precedence if defined, else existing)
  const qpPrefs = normalizeQuickPromptPrefs(
    incoming.config.quickPromptPrefs ?? existingConfig?.quickPromptPrefs,
  );
  if (qpPrefs) {
    mergedConfig.quickPromptPrefs = qpPrefs;
  }

  const mergedIndex: ThreadsIndexDocument = {
    schemaVersion: 1,
    activeThreadId,
    threads: threadSummaries,
  };

  return {
    config: mergedConfig,
    threadsIndex: mergedIndex,
    threads: mergedThreads,
  };
}

/**
 * Pure non-destructive union merge for Phase 2 card snapshots:
 * - Takes union by `(cardKey, snapshotId)`.
 * - If the same card already has an `Initial Baseline` on both sides, preserves the earlier one
 *   (smallest `createdAt`) as the locked baseline and demotes any later baseline entry to rolling
 *   so zero snapshot history is lost.
 */
export function mergeSnapshotBundles(
  existing: SnapshotBackupBundle,
  incoming: SnapshotBackupBundle,
): SnapshotBackupBundle {
  const docMap = new Map<string, CardSnapshotDocument>();

  const makeKey = (cardKey: string, id: string) => `${cardKey}::${id}`;

  for (const doc of existing.documents) {
    docMap.set(makeKey(doc.cardKey, doc.id), JSON.parse(JSON.stringify(doc)) as CardSnapshotDocument);
  }
  for (const doc of incoming.documents) {
    const k = makeKey(doc.cardKey, doc.id);
    if (!docMap.has(k)) {
      docMap.set(k, JSON.parse(JSON.stringify(doc)) as CardSnapshotDocument);
    }
  }

  // Group indexes & metadata by cardKey
  const indexMap = new Map<
    string,
    { avatar: string; metas: Map<string, CardSnapshotMeta>; updatedAt: number }
  >();

  const ingestIndex = (idx: CardSnapshotIndex) => {
    let bucket = indexMap.get(idx.cardKey);
    if (!bucket) {
      bucket = {
        avatar: idx.avatar,
        metas: new Map<string, CardSnapshotMeta>(),
        updatedAt: idx.updatedAt ?? Date.now(),
      };
      indexMap.set(idx.cardKey, bucket);
    } else if (bucket.avatar !== idx.avatar) {
      // Skip mismatched avatar collision
      return;
    } else {
      bucket.updatedAt = Math.max(bucket.updatedAt, idx.updatedAt ?? 0);
    }

    for (const meta of idx.snapshots) {
      const prev = bucket.metas.get(meta.id);
      if (!prev) {
        bucket.metas.set(meta.id, { ...meta });
      } else if (meta.isBaseline && !prev.isBaseline) {
        bucket.metas.set(meta.id, { ...prev, isBaseline: true });
      }
    }
  };

  for (const idx of existing.indexes) ingestIndex(idx);
  for (const idx of incoming.indexes) ingestIndex(idx);

  // Also ensure any document whose meta wasn't in an index gets synthesized
  for (const doc of docMap.values()) {
    let bucket = indexMap.get(doc.cardKey);
    if (!bucket) {
      bucket = {
        avatar: doc.avatar,
        metas: new Map<string, CardSnapshotMeta>(),
        updatedAt: doc.createdAt ?? Date.now(),
      };
      indexMap.set(doc.cardKey, bucket);
    }
    if (bucket.avatar === doc.avatar && !bucket.metas.has(doc.id)) {
      const wbCount = doc.worldbook?.entries ? Object.keys(doc.worldbook.entries).length : 0;
      bucket.metas.set(doc.id, {
        id: doc.id,
        cardKey: doc.cardKey,
        isBaseline: doc.isBaseline,
        label: doc.label,
        reason: doc.reason,
        createdAt: doc.createdAt,
        contentHash: doc.contentHash,
        primaryWorldbookName: doc.primaryWorldbookName,
        worldbookEntryCount: wbCount,
        approxBytes: JSON.stringify(doc).length,
      });
    }
  }

  const mergedIndexes: CardSnapshotIndex[] = [];
  const mergedDocs: CardSnapshotDocument[] = [];

  for (const [cardKey, bucket] of indexMap.entries()) {
    // Only keep metadata entries that have a matching document
    const validMetas: CardSnapshotMeta[] = [];
    for (const meta of bucket.metas.values()) {
      const doc = docMap.get(makeKey(cardKey, meta.id));
      if (doc && doc.avatar === bucket.avatar) {
        validMetas.push({ ...meta });
      }
    }

    // Resolve single locked Initial Baseline: preserve the earliest createdAt
    const baselines = validMetas
      .filter((m) => m.isBaseline)
      .sort((a, b) => a.createdAt - b.createdAt);

    const chosenBaselineId = baselines.length > 0 ? baselines[0].id : null;

    for (const meta of validMetas) {
      const shouldBeBaseline = meta.id === chosenBaselineId;
      meta.isBaseline = shouldBeBaseline;
      const doc = docMap.get(makeKey(cardKey, meta.id));
      if (doc) {
        doc.isBaseline = shouldBeBaseline;
        mergedDocs.push(doc);
      }
    }

    // Sort: baseline first, then newest rolling snapshots descending
    validMetas.sort((a, b) => {
      if (a.isBaseline !== b.isBaseline) return a.isBaseline ? -1 : 1;
      return b.createdAt - a.createdAt;
    });

    mergedIndexes.push({
      schemaVersion: 1,
      cardKey,
      avatar: bucket.avatar,
      baselineId: chosenBaselineId,
      snapshots: validMetas,
      updatedAt: Math.max(bucket.updatedAt, Date.now()),
    });
  }

  return {
    indexes: mergedIndexes,
    documents: mergedDocs,
  };
}
