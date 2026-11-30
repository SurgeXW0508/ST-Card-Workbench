import type {
  PresetLensProfile,
  PromptPack,
  ScratchpadItem,
  StorageMode,
  ThreadDocument,
  ThreadsIndexDocument,
  ThreadSummary,
  WorkbenchConfigDocument,
  WorkbenchMessage,
} from '@/types';
import { validatePromptPack } from './packTransfer';
import { getThreadFileName, normalizeThreadMessages } from '@/services/storage';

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

function cloneThread(thread: ThreadDocument): ThreadDocument {
  return {
    schemaVersion: 1,
    id: thread.id,
    title: thread.title,
    updatedAt: thread.updatedAt,
    messages: normalizeThreadMessages(thread.messages),
  };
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

  const threadSummaries: ThreadSummary[] = mergedThreads.map((t) => ({
    id: t.id,
    title: t.title,
    updatedAt: t.updatedAt,
    messageCount: t.messages.length,
  }));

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
