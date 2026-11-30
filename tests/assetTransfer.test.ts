import { describe, expect, it } from 'vitest';
import type {
  PromptPack,
  StorageMode,
  ThreadDocument,
  ThreadsIndexDocument,
  WorkbenchConfigDocument,
} from '@/types';
import { mergeWorkbenchData } from '@/domain/assetMerge';
import { exportWorkbenchBackupJson } from '@/domain/packTransfer';
import { AssetTransferService } from '@/services/assetTransferService';
import {
  CONFIG_FILE_NAME,
  getThreadFileName,
  THREADS_INDEX_FILE_NAME,
  type WorkbenchStorageProvider,
} from '@/services/storage';

function createMemoryStorage(mode: StorageMode = 'server_files') {
  const files = new Map<string, unknown>();
  const writeOrder: string[] = [];

  const provider: WorkbenchStorageProvider = {
    mode,
    async loadJson<T>(fileName: string): Promise<T | null> {
      const val = files.get(fileName);
      return val === undefined ? null : (structuredClone(val) as T);
    },
    async saveJson<T>(fileName: string, data: T): Promise<void> {
      writeOrder.push(fileName);
      files.set(fileName, structuredClone(data));
    },
    async deleteFile(fileName: string): Promise<void> {
      files.delete(fileName);
    },
    async listTrackedFiles(): Promise<string[]> {
      return Array.from(files.keys()).sort();
    },
  };

  return { provider, files, writeOrder };
}

function makePack(id: string, name: string, updatedAt: number): PromptPack {
  return {
    id,
    name,
    category: 'Test',
    enabled: true,
    order: 10,
    role: 'system',
    placement: 'before_history',
    content: `Content of ${name}`,
    quickPrompts: [],
    updatedAt,
  };
}

function makeThread(id: string, title: string, updatedAt: number, status: 'done' | 'streaming' = 'done'): ThreadDocument {
  return {
    schemaVersion: 1,
    id,
    title,
    updatedAt,
    messages: [
      { id: `${id}_m1`, role: 'user', content: `Prompt ${title}`, createdAt: updatedAt, status: 'done' },
      { id: `${id}_m2`, role: 'assistant', content: `Reply ${title}`, createdAt: updatedAt, status },
    ],
  };
}

describe('mergeWorkbenchData (pure union & updatedAt conflict rules)', () => {
  it('merges union of threads, packs, scratchpad, and presetProfiles by ID/key using updatedAt newer-wins (tie -> incoming)', () => {
    const existingConfig: WorkbenchConfigDocument = {
      schemaVersion: 1,
      storageMode: 'indexeddb',
      presetSourceMode: 'in_use',
      selectedNamedPreset: '',
      presetProfiles: {
        'Preset-Keep': { presetName: 'Preset-Keep', selectedPromptIds: ['main'], updatedAt: 500 },
        'Preset-Tie': { presetName: 'Preset-Tie', selectedPromptIds: ['old'], updatedAt: 300 },
      },
      promptPacks: [
        makePack('pack_only_existing', 'Existing Only', 100),
        makePack('pack_conflict_existing_newer', 'Existing Newer', 900),
        makePack('pack_conflict_tie', 'Existing Tie', 500),
      ],
      scratchpad: [
        { id: 'note_existing', title: 'Existing Note', content: 'Keep me', updatedAt: 100 },
      ],
    };

    const incomingConfig: WorkbenchConfigDocument = {
      schemaVersion: 1,
      storageMode: 'server_files', // Must NOT overwrite targetStorageMode ('indexeddb')
      presetSourceMode: 'named',
      selectedNamedPreset: 'Preset-Named',
      presetProfiles: {
        'Preset-Keep': { presetName: 'Preset-Keep', selectedPromptIds: ['older'], updatedAt: 200 },
        'Preset-Tie': { presetName: 'Preset-Tie', selectedPromptIds: ['incoming_wins'], updatedAt: 300 },
      },
      promptPacks: [
        makePack('pack_only_incoming', 'Incoming Only', 100),
        makePack('pack_conflict_existing_newer', 'Incoming Older', 400),
        makePack('pack_conflict_tie', 'Incoming Tie Wins', 500),
      ],
      scratchpad: [
        { id: 'note_incoming', title: 'Incoming Note', content: 'Merged in', updatedAt: 200 },
      ],
    };

    const merged = mergeWorkbenchData(
      {
        config: existingConfig,
        threadsIndex: { schemaVersion: 1, activeThreadId: 'th_existing', threads: [] },
        threads: [
          makeThread('th_existing', 'Existing Thread', 500),
          makeThread('th_conflict', 'Older Existing', 200),
        ],
      },
      {
        config: incomingConfig,
        threads: [
          makeThread('th_incoming', 'Incoming Thread', 600, 'streaming'),
          makeThread('th_conflict', 'Newer Incoming', 800),
        ],
      },
      'indexeddb',
    );

    // Target storageMode preserved (backup storageMode ignored)
    expect(merged.config.storageMode).toBe('indexeddb');
    expect(merged.config.presetSourceMode).toBe('named');
    expect(merged.config.selectedNamedPreset).toBe('Preset-Named');

    // Packs union + updatedAt resolution
    const packById = new Map(merged.config.promptPacks.map((p) => [p.id, p]));
    expect(packById.has('pack_only_existing')).toBe(true);
    expect(packById.has('pack_only_incoming')).toBe(true);
    expect(packById.get('pack_conflict_existing_newer')!.name).toBe('Existing Newer');
    expect(packById.get('pack_conflict_tie')!.name).toBe('Incoming Tie Wins');

    // Preset profiles updatedAt resolution
    expect(merged.config.presetProfiles['Preset-Keep'].selectedPromptIds).toEqual(['main']);
    expect(merged.config.presetProfiles['Preset-Tie'].selectedPromptIds).toEqual(['incoming_wins']);

    // Scratchpad union
    expect(merged.config.scratchpad.map((s) => s.id).sort()).toEqual(['note_existing', 'note_incoming']);

    // Threads union + updatedAt + streaming -> stopped normalization
    const threadById = new Map(merged.threads.map((t) => [t.id, t]));
    expect(Array.from(threadById.keys()).sort()).toEqual(['th_conflict', 'th_existing', 'th_incoming']);
    expect(threadById.get('th_conflict')!.title).toBe('Newer Incoming');
    expect(threadById.get('th_incoming')!.messages[1].status).toBe('stopped');
  });
});

describe('AssetTransferService (export, restore, migration invariants)', () => {
  it('aborts export with specific thread details if any indexed thread is missing or unreadable', async () => {
    const src = createMemoryStorage('server_files');
    const indexDoc: ThreadsIndexDocument = {
      schemaVersion: 1,
      activeThreadId: 'th_ok',
      threads: [
        { id: 'th_ok', title: '完整对话', updatedAt: 200, messageCount: 2 },
        { id: 'th_missing', title: '丢失的对话', updatedAt: 100, messageCount: 1 },
      ],
    };
    src.files.set(THREADS_INDEX_FILE_NAME, indexDoc);
    src.files.set(getThreadFileName('th_ok'), makeThread('th_ok', '完整对话', 200));

    const service = new AssetTransferService();
    await expect(service.buildExportBundle(src.provider)).rejects.toThrow(/丢失的对话.*th_missing/);
  });

  it('rejects invalid backup data BEFORE performing any write to target storage', async () => {
    const target = createMemoryStorage('indexeddb');
    const service = new AssetTransferService();

    const invalidBackup = JSON.stringify({
      format: 'st-card-workbench-backup',
      schemaVersion: 1,
      config: {
        schemaVersion: 1,
        storageMode: 'server_files',
        presetSourceMode: 'in_use',
        selectedNamedPreset: '',
        presetProfiles: {},
        promptPacks: [{ name: '', role: 'invalid', placement: 'bad', content: 'x' }],
        scratchpad: [],
      },
      threads: [{ id: 'th_1', title: 'Broken', updatedAt: 1, messages: [{ role: 'alien', content: 'x' }] }],
    });

    const outcome = await service.restoreBackupJson(target.provider, invalidBackup);
    expect(outcome.ok).toBe(false);
    expect(target.writeOrder).toEqual([]);
    expect(target.files.size).toBe(0);
  });

  it('preserves existing target assets on restore and writes in idempotent order (threads -> index -> config)', async () => {
    const target = createMemoryStorage('indexeddb');
    const existingConfig: WorkbenchConfigDocument = {
      schemaVersion: 1,
      storageMode: 'indexeddb',
      presetSourceMode: 'in_use',
      selectedNamedPreset: '',
      presetProfiles: {},
      promptPacks: [makePack('pack_target', 'Target Pack', 100)],
      scratchpad: [],
    };
    target.files.set(CONFIG_FILE_NAME, existingConfig);
    target.files.set(THREADS_INDEX_FILE_NAME, {
      schemaVersion: 1,
      activeThreadId: 'th_target',
      threads: [{ id: 'th_target', title: 'Target Thread', updatedAt: 100, messageCount: 2 }],
    });
    target.files.set(getThreadFileName('th_target'), makeThread('th_target', 'Target Thread', 100));

    const backupJson = exportWorkbenchBackupJson(
      {
        schemaVersion: 1,
        storageMode: 'server_files',
        presetSourceMode: 'in_use',
        selectedNamedPreset: '',
        presetProfiles: {},
        promptPacks: [makePack('pack_backup', 'Backup Pack', 200)],
        scratchpad: [],
      },
      [makeThread('th_backup', 'Backup Thread', 200)],
    );

    const service = new AssetTransferService();
    const res = await service.restoreBackupJson(target.provider, backupJson);

    expect(res.ok).toBe(true);
    // Target existing pack & thread are preserved alongside restored ones
    const finalConfig = target.files.get(CONFIG_FILE_NAME) as WorkbenchConfigDocument;
    const finalIndex = target.files.get(THREADS_INDEX_FILE_NAME) as ThreadsIndexDocument;
    expect(finalConfig.storageMode).toBe('indexeddb');
    expect(finalConfig.promptPacks.map((p) => p.id).sort()).toEqual(['pack_backup', 'pack_target']);
    expect(finalIndex.threads.map((t) => t.id).sort()).toEqual(['th_backup', 'th_target']);

    // Verify strict write order: all thread files FIRST, then index, then config LAST
    const indexWritePos = target.writeOrder.indexOf(THREADS_INDEX_FILE_NAME);
    const configWritePos = target.writeOrder.indexOf(CONFIG_FILE_NAME);
    expect(indexWritePos).toBeGreaterThanOrEqual(2);
    expect(configWritePos).toBe(indexWritePos + 1);
  });

  it('migrates source storage into target storage non-destructively without losing target threads or packs', async () => {
    const source = createMemoryStorage('server_files');
    const target = createMemoryStorage('indexeddb');

    source.files.set(CONFIG_FILE_NAME, {
      schemaVersion: 1,
      storageMode: 'server_files',
      presetSourceMode: 'in_use',
      selectedNamedPreset: '',
      presetProfiles: {},
      promptPacks: [makePack('pack_source', 'Source Pack', 300)],
      scratchpad: [],
    });
    source.files.set(THREADS_INDEX_FILE_NAME, {
      schemaVersion: 1,
      activeThreadId: 'th_source',
      threads: [{ id: 'th_source', title: 'Source Thread', updatedAt: 300, messageCount: 2 }],
    });
    source.files.set(getThreadFileName('th_source'), makeThread('th_source', 'Source Thread', 300));

    target.files.set(CONFIG_FILE_NAME, {
      schemaVersion: 1,
      storageMode: 'indexeddb',
      presetSourceMode: 'in_use',
      selectedNamedPreset: '',
      presetProfiles: {},
      promptPacks: [makePack('pack_existing_target', 'Existing Target Pack', 200)],
      scratchpad: [],
    });
    target.files.set(THREADS_INDEX_FILE_NAME, {
      schemaVersion: 1,
      activeThreadId: 'th_existing_target',
      threads: [{ id: 'th_existing_target', title: 'Existing Target Thread', updatedAt: 200, messageCount: 2 }],
    });
    target.files.set(
      getThreadFileName('th_existing_target'),
      makeThread('th_existing_target', 'Existing Target Thread', 200),
    );

    const service = new AssetTransferService();
    const merged = await service.migrateStorage(source.provider, target.provider);

    expect(merged.config.storageMode).toBe('indexeddb');
    expect(merged.config.promptPacks.map((p) => p.id).sort()).toEqual([
      'pack_existing_target',
      'pack_source',
    ]);
    expect(merged.threads.map((t) => t.id).sort()).toEqual([
      'th_existing_target',
      'th_source',
    ]);
  });
});
