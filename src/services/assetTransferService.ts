import type {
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
import {
  CONFIG_FILE_NAME,
  getThreadFileName,
  PersistenceQueue,
  ThreadRepository,
  THREADS_INDEX_FILE_NAME,
  type WorkbenchStorageProvider,
} from './storage';

export interface ExportBundleResult {
  config: WorkbenchConfigDocument;
  threads: ThreadDocument[];
  json: string;
}

export type RestoreOutcome =
  | { ok: true; merged: MergedWorkbenchData }
  | { ok: false; errors: string[] };

/**
 * Unified non-destructive Asset Transfer Service shared across:
 * 1. Backup Export (strict zero-silent-drop: fails if any indexed thread is missing/unreadable)
 * 2. Backup Merge-Restore (pre-write validation → union merge → idempotent write order)
 * 3. Storage Migration (export from source → pre-write validation → merge into target → write)
 *
 * Never mutates the active storage pointer or localStorage preference.
 */
export class AssetTransferService {
  /**
   * Builds a complete verified export bundle from `sourceStorage`.
   * Flushes `sourceQueue` first when provided. Aborts immediately if ANY indexed thread
   * is missing or fails to read so backups never silently omit data.
   */
  public async buildExportBundle(
    sourceStorage: WorkbenchStorageProvider,
    sourceQueue?: PersistenceQueue | null,
    fallbackConfig?: WorkbenchConfigDocument | null,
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

    const json = exportWorkbenchBackupJson(config, threads);
    return { config, threads, json };
  }

  /**
   * Validates incoming data BEFORE any write, reads existing target data, performs
   * pure union merge, and writes strictly in idempotent order:
   * 1. All merged thread files (`st_cw_thread_<id>.json`)
   * 2. Threads index (`st_cw_threads_index_v1.json`)
   * 3. Config document (`st_cw_config_v1.json`)
   */
  public async mergeAndWriteToStorage(
    targetStorage: WorkbenchStorageProvider,
    incomingConfig: WorkbenchConfigDocument,
    incomingThreads: readonly ThreadDocument[],
  ): Promise<MergedWorkbenchData> {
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

    return merged;
  }

  /**
   * Parses and validates backup JSON before performing non-destructive merge-restore
   * into `targetStorage`. Zero writes occur if JSON or schema validation fails.
   */
  public async restoreBackupJson(
    targetStorage: WorkbenchStorageProvider,
    jsonText: string,
    targetQueue?: PersistenceQueue | null,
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
      );
      return { ok: true, merged };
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
   * Non-destructive migration: builds a verified export bundle from `sourceStorage`,
   * then merges and writes it into `targetStorage` without losing target assets.
   */
  public async migrateStorage(
    sourceStorage: WorkbenchStorageProvider,
    targetStorage: WorkbenchStorageProvider,
    sourceQueue?: PersistenceQueue | null,
    fallbackConfig?: WorkbenchConfigDocument | null,
  ): Promise<MergedWorkbenchData> {
    const bundle = await this.buildExportBundle(sourceStorage, sourceQueue, fallbackConfig);
    return this.mergeAndWriteToStorage(targetStorage, bundle.config, bundle.threads);
  }
}

export const defaultAssetTransferService = new AssetTransferService();
