import type {
  SnapshotBackupBundle,
  ThreadDocument,
  ThreadsIndexDocument,
  WorkbenchConfigDocument,
} from '@/types';
import {
  mergeWorkbenchData,
  validateTransferData,
  type MergedWorkbenchData,
} from '@/domain/assetMerge';
import { createBuiltinPromptPacks } from '@/domain/builtinPacks';
import {
  exportWorkbenchBackupJson,
  parseWorkbenchBackupJson,
} from '@/domain/packTransfer';
import { SnapshotRepository } from './snapshotRepository';
import {
  CONFIG_FILE_NAME,
  getThreadFileName,
  PersistenceQueue,
  ThreadRepository,
  THREADS_INDEX_FILE_NAME,
  type WorkbenchStorageProvider,
} from './storage';

export interface ExportBundleOptions {
  /** Whether to include Phase 2 card snapshots in the exported backup (defaults to true) */
  includeSnapshots?: boolean;
}

export interface ExportBundleResult {
  config: WorkbenchConfigDocument;
  threads: ThreadDocument[];
  snapshots?: SnapshotBackupBundle;
  json: string;
}

export type RestoreOutcome =
  | { ok: true; merged: MergedWorkbenchData; mergedSnapshotCount: number }
  | { ok: false; errors: string[] };

/**
 * Unified non-destructive Asset Transfer Service shared across:
 * 1. Backup Export (strict zero-silent-drop: fails if any indexed thread or snapshot is missing/unreadable)
 * 2. Backup Merge-Restore (pre-write validation → union merge → idempotent write order)
 * 3. Storage Migration (export from source WITH snapshots → pre-write validation → merge into target → write)
 *
 * Never mutates the active storage pointer or localStorage preference.
 */
export class AssetTransferService {
  /**
   * Estimates total bytes & counts of stored snapshots for UI preview before backup export.
   */
  public async estimateSnapshotBackupStats(
    sourceStorage: WorkbenchStorageProvider,
  ): Promise<{ totalBytes: number; snapshotCount: number; cardCount: number }> {
    const snapRepo = new SnapshotRepository(sourceStorage);
    return snapRepo.estimateTotalSnapshotBytes();
  }

  /**
   * Builds a complete verified export bundle from `sourceStorage`.
   * Flushes `sourceQueue` first when provided. Aborts immediately if ANY indexed thread
   * (or indexed snapshot when `includeSnapshots !== false`) is missing or fails to read.
   */
  public async buildExportBundle(
    sourceStorage: WorkbenchStorageProvider,
    sourceQueue?: PersistenceQueue | null,
    fallbackConfig?: WorkbenchConfigDocument | null,
    options: ExportBundleOptions = {},
  ): Promise<ExportBundleResult> {
    if (sourceQueue) {
      const flushResult = await sourceQueue.flushAll();
      if (!flushResult.ok) {
        const detail = flushResult.errors.map((e) => `${e.fileName}: ${e.message}`).join('；');
        throw new Error(`导出前落盘失败，已中止导出：${detail}`);
      }
    }

    const repo = new ThreadRepository(sourceStorage);
    const loadedConfig = await repo.loadConfig();
    const loadedIndex = await repo.loadThreadsIndex();

    const config: WorkbenchConfigDocument = loadedConfig
      ? { ...loadedConfig, storageMode: sourceStorage.mode }
      : fallbackConfig
        ? { ...fallbackConfig, storageMode: sourceStorage.mode }
        : {
            schemaVersion: 1,
            storageMode: sourceStorage.mode,
            presetSourceMode: 'in_use',
            selectedNamedPreset: '',
            presetProfiles: {},
            promptPacks: createBuiltinPromptPacks(),
            scratchpad: [],
          };

    const threads: ThreadDocument[] = [];
    const seen = new Set<string>();

    if (loadedIndex && Array.isArray(loadedIndex.threads)) {
      for (const summary of loadedIndex.threads) {
        if (seen.has(summary.id)) continue;
        seen.add(summary.id);

        let loaded;
        try {
          loaded = await repo.loadThread(summary.id);
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          throw new Error(
            `导出中止：线程「${summary.title || summary.id}」(${summary.id}) 读取失败（${reason}）`,
          );
        }

        if (loaded.status === 'missing') {
          throw new Error(
            `导出中止：索引中的线程「${summary.title || summary.id}」(${summary.id}) 文件缺失`,
          );
        }

        threads.push(loaded.thread);
      }
    }

    const validation = validateTransferData({ config, threads });
    if (!validation.ok) {
      throw new Error(`导出数据校验失败：${validation.errors.join('；')}`);
    }

    let snapshots: SnapshotBackupBundle | undefined;
    if (options.includeSnapshots !== false) {
      const snapRepo = new SnapshotRepository(sourceStorage);
      const collected = await snapRepo.collectAllSnapshotsForTransfer();
      if (collected.indexes.length > 0 || collected.documents.length > 0) {
        snapshots = collected;
      }
    }

    const json = exportWorkbenchBackupJson(config, threads, snapshots);
    return { config, threads, snapshots, json };
  }

  /**
   * Validates incoming data BEFORE any write, reads existing target data, performs
   * pure union merge, and writes strictly in idempotent order:
   * 1. All merged thread files (`st_cw_thread_<id>.json`)
   * 2. Threads index (`st_cw_threads_index_v1.json`)
   * 3. Config document (`st_cw_config_v1.json`)
   * 4. Card snapshots (when present: docs -> per-card indexes -> manifest)
   */
  public async mergeAndWriteToStorage(
    targetStorage: WorkbenchStorageProvider,
    incomingConfig: WorkbenchConfigDocument,
    incomingThreads: readonly ThreadDocument[],
    incomingSnapshots?: SnapshotBackupBundle,
    targetSnapshotRepo?: SnapshotRepository | null,
  ): Promise<MergedWorkbenchData & { mergedSnapshotCount: number }> {
    const validation = validateTransferData({
      config: incomingConfig,
      threads: incomingThreads,
    });
    if (!validation.ok) {
      throw new Error(`写入前校验失败：${validation.errors.join('；')}`);
    }

    const targetRepo = new ThreadRepository(targetStorage);
    const existingConfig = await targetRepo.loadConfig();
    const existingIndex = await targetRepo.loadThreadsIndex();

    const existingThreads: ThreadDocument[] = [];
    if (existingIndex && Array.isArray(existingIndex.threads)) {
      const seen = new Set<string>();
      for (const summary of existingIndex.threads) {
        if (seen.has(summary.id)) continue;
        seen.add(summary.id);
        const loaded = await targetRepo.loadThread(summary.id);
        if (loaded.status === 'ok') {
          existingThreads.push(loaded.thread);
        }
      }
    }

    const merged = mergeWorkbenchData(
      {
        config: existingConfig,
        threadsIndex: existingIndex,
        threads: existingThreads,
      },
      {
        config: incomingConfig,
        threads: incomingThreads,
      },
      targetStorage.mode,
    );

    const postMergeCheck = validateTransferData({
      config: merged.config,
      threads: merged.threads,
    });
    if (!postMergeCheck.ok) {
      throw new Error(`合并结果校验失败：${postMergeCheck.errors.join('；')}`);
    }

    // Idempotent write order: threads -> index -> config
    for (const thread of merged.threads) {
      await targetStorage.saveJson(getThreadFileName(thread.id), thread);
    }
    await targetStorage.saveJson(THREADS_INDEX_FILE_NAME, merged.threadsIndex);
    await targetStorage.saveJson(CONFIG_FILE_NAME, merged.config);

    let mergedSnapshotCount = 0;
    if (
      incomingSnapshots &&
      (incomingSnapshots.indexes.length > 0 || incomingSnapshots.documents.length > 0)
    ) {
      const targetSnapRepo = targetSnapshotRepo ?? new SnapshotRepository(targetStorage);
      const mergedSnaps = await targetSnapRepo.mergeAndWriteSnapshots(incomingSnapshots);
      mergedSnapshotCount = mergedSnaps.documents.length;
    }

    return { ...merged, mergedSnapshotCount };
  }

  /**
   * Parses and validates backup JSON before performing non-destructive merge-restore
   * into `targetStorage`. Zero writes occur if JSON or schema validation fails.
   * Backward compatible with Phase 1 backups that contain no `snapshots` property.
   */
  public async restoreBackupJson(
    targetStorage: WorkbenchStorageProvider,
    jsonText: string,
    targetQueue?: PersistenceQueue | null,
    targetSnapshotRepo?: SnapshotRepository | null,
  ): Promise<RestoreOutcome> {
    const parsed = parseWorkbenchBackupJson(jsonText);
    if (!parsed.ok) {
      return { ok: false, errors: parsed.errors };
    }

    const validation = validateTransferData({
      config: parsed.config,
      threads: parsed.threads,
    });
    if (!validation.ok) {
      return { ok: false, errors: validation.errors };
    }

    if (targetQueue) {
      const flushResult = await targetQueue.flushAll();
      if (!flushResult.ok) {
        return {
          ok: false,
          errors: flushResult.errors.map((e) => `恢复前落盘失败 (${e.fileName}): ${e.message}`),
        };
      }
    }

    try {
      const merged = await this.mergeAndWriteToStorage(
        targetStorage,
        parsed.config,
        parsed.threads,
        parsed.snapshots,
        targetSnapshotRepo,
      );
      return {
        ok: true,
        merged,
        mergedSnapshotCount: merged.mergedSnapshotCount,
      };
    } catch (err) {
      return {
        ok: false,
        errors: [err instanceof Error ? err.message : String(err)],
      };
    }
  }

  /**
   * Verifies that `targetStorage` can be opened and read cleanly before any switch/migration.
   */
  public async verifyStorageReadable(
    targetStorage: WorkbenchStorageProvider,
  ): Promise<{ config: WorkbenchConfigDocument | null; threadsIndex: ThreadsIndexDocument | null }> {
    const repo = new ThreadRepository(targetStorage);
    const config = await repo.loadConfig();
    const threadsIndex = await repo.loadThreadsIndex();
    return { config, threadsIndex };
  }

  /**
   * Non-destructive migration: builds a verified export bundle (ALWAYS including snapshots)
   * from `sourceStorage`, then merges and writes it into `targetStorage` without losing target assets.
   */
  public async migrateStorage(
    sourceStorage: WorkbenchStorageProvider,
    targetStorage: WorkbenchStorageProvider,
    sourceQueue?: PersistenceQueue | null,
    fallbackConfig?: WorkbenchConfigDocument | null,
  ): Promise<MergedWorkbenchData & { mergedSnapshotCount: number }> {
    const bundle = await this.buildExportBundle(sourceStorage, sourceQueue, fallbackConfig, {
      includeSnapshots: true,
    });
    return this.mergeAndWriteToStorage(
      targetStorage,
      bundle.config,
      bundle.threads,
      bundle.snapshots,
    );
  }
}

export const defaultAssetTransferService = new AssetTransferService();
