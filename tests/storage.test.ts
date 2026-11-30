import { describe, expect, it, vi } from 'vitest';
import type {
  PromptPack,
  SillyTavernContext,
  ThreadDocument,
  WorkbenchConfigDocument,
} from '@/types';
import {
  exportPromptPackLibraryJson,
  exportSinglePromptPackJson,
  exportWorkbenchBackupJson,
  parseImportedPromptPacksJson,
  parseWorkbenchBackupJson,
} from '@/domain/packTransfer';
import {
  assertValidStorageFileName,
  CONFIG_FILE_NAME,
  DATA_MAID_ATTACHMENT_KEY,
  decodeUtf8Base64,
  encodeUtf8Base64,
  getThreadFileName,
  IndexedDBAdapter,
  isValidStorageFileName,
  sanitizeStorageSegment,
  ServerFilesAdapter,
} from '@/services/storage';

/**
 * Minimal in-memory IDBFactory shim conforming to the IDBRequest/IDBTransaction
 * lifecycle so IndexedDBAdapter is verified end-to-end under Node Vitest.
 */
function createInMemoryIDBFactory(): IDBFactory {
  const stores = new Map<string, Map<string, unknown>>();

  function createRequest<T>(executor: () => T): IDBRequest<T> {
    const req: Record<string, unknown> = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
    };

    queueMicrotask(() => {
      try {
        req.result = executor();
        if (typeof req.onsuccess === 'function') {
          (req.onsuccess as (ev: Event) => void)({ target: req } as unknown as Event);
        }
      } catch (err) {
        req.error = err;
        if (typeof req.onerror === 'function') {
          (req.onerror as (ev: Event) => void)({ target: req } as unknown as Event);
        }
      }
    });

    return req as unknown as IDBRequest<T>;
  }

  return {
    open(dbName: string): IDBOpenDBRequest {
      let storeMap = stores.get(dbName);
      const isNew = !storeMap;
      if (!storeMap) {
        storeMap = new Map<string, unknown>();
        stores.set(dbName, storeMap);
      }

      const objectStoreNames = new Set<string>();
      const db = {
        objectStoreNames: {
          contains: (name: string) => objectStoreNames.has(name),
        },
        createObjectStore: (name: string) => {
          objectStoreNames.add(name);
          return {};
        },
        close: vi.fn(),
        transaction: (_storeName: string) => ({
          objectStore: () => ({
            get: (key: string) => createRequest(() => storeMap!.get(key)),
            put: (record: { fileName: string }) =>
              createRequest(() => {
                storeMap!.set(record.fileName, structuredClone(record));
                return record.fileName;
              }),
            delete: (key: string) =>
              createRequest(() => {
                storeMap!.delete(key);
                return undefined;
              }),
            getAllKeys: () => createRequest(() => Array.from(storeMap!.keys())),
          }),
        }),
      };

      const openReq: Record<string, unknown> = {
        result: db,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };

      queueMicrotask(() => {
        if (isNew && typeof openReq.onupgradeneeded === 'function') {
          (openReq.onupgradeneeded as (ev: Event) => void)({ target: openReq } as unknown as Event);
        }
        if (typeof openReq.onsuccess === 'function') {
          (openReq.onsuccess as (ev: Event) => void)({ target: openReq } as unknown as Event);
        }
      });

      return openReq as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
}

describe('UTF-8 Base64 & ASCII filename constraints', () => {
  it('round-trips UTF-8 Chinese, emoji, and large JSON payloads cleanly', () => {
    const payload = {
      title: '写卡工作台：爱丽丝设定集 🎭✨',
      content: '包含中文、日文（こんにちは）、韩文（안녕하세요）与长文本：' + '测试片段_'.repeat(4000),
      nested: { url: 'https://example.invalid/mock', model: 'mock-model' },
    };

    const json = JSON.stringify(payload);
    const encoded = encodeUtf8Base64(json);
    expect(encoded).toMatch(/^[A-Za-z0-9+/=]+$/);

    const decoded = decodeUtf8Base64(encoded);
    expect(JSON.parse(decoded)).toEqual(payload);
  });

  it('validates and sanitizes filenames according to SillyTavern validateAssetFileName', () => {
    expect(isValidStorageFileName('st_cw_config_v1.json')).toBe(true);
    expect(isValidStorageFileName('st_cw_thread_abc-123_XYZ.json')).toBe(true);

    expect(isValidStorageFileName('.hidden.json')).toBe(false);
    expect(isValidStorageFileName('../escape.json')).toBe(false);
    expect(isValidStorageFileName('中文文件名.json')).toBe(false);
    expect(isValidStorageFileName('spaces not allowed.json')).toBe(false);
    expect(isValidStorageFileName('script.js')).toBe(false);
    expect(isValidStorageFileName('CON.json')).toBe(false);

    expect(() => assertValidStorageFileName('bad/path.json')).toThrow();
    expect(sanitizeStorageSegment('  Alice 世界书 #1!!  ')).toBe('Alice_1');
    expect(sanitizeStorageSegment('***')).toBe('default');
    expect(getThreadFileName('th_alpha_01')).toBe('st_cw_thread_th_alpha_01.json');
    expect(() => getThreadFileName('bad/id')).toThrow();
  });
});

describe('ServerFilesAdapter & Data Maid reference protection', () => {
  it('uploads UTF-8 base64 JSON, reads with cache no-store, treats 404 as null, and syncs Data Maid pointers without .text', async () => {
    const serverDisk = new Map<string, string>();
    const saveSettingsDebounced = vi.fn();

    const mockContext: SillyTavernContext = {
      extensionSettings: {
        character_attachments: {
          'Alice.png': [{ url: 'user/files/existing_char_attachment.txt' }],
        },
      },
      saveSettingsDebounced,
      getRequestHeaders: () => ({ 'X-CSRF-Token': 'mock-csrf' }),
    };

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url === '/api/files/upload' && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as { name: string; data: string };
        serverDisk.set(body.name, decodeUtf8Base64(body.data));
        return new Response(JSON.stringify({ path: `user/files/${body.name}` }), { status: 200 });
      }

      if (url.startsWith('/user/files/') && method === 'GET') {
        expect(init?.cache).toBe('no-store');
        const fileName = url.slice('/user/files/'.length);
        const content = serverDisk.get(fileName);
        if (content === undefined) {
          return new Response('Not Found', { status: 404 });
        }
        return new Response(content, { status: 200 });
      }

      if (url === '/api/files/delete' && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as { path: string };
        const fileName = body.path.replace(/^user\/files\//, '');
        if (!serverDisk.has(fileName)) {
          return new Response('Not Found', { status: 404 });
        }
        serverDisk.delete(fileName);
        return new Response('OK', { status: 200 });
      }

      return new Response('Unexpected route', { status: 500 });
    });

    const adapter = new ServerFilesAdapter({
      fetchImpl: fetchMock,
      getContext: () => mockContext,
    });

    // 404 returns null silently
    expect(await adapter.loadJson(CONFIG_FILE_NAME)).toBeNull();

    // Save Chinese UTF-8 JSON document
    const sampleDoc = { title: '写卡配置', tags: ['世界书', '状态栏'] };
    await adapter.saveJson(CONFIG_FILE_NAME, sampleDoc);
    await adapter.saveJson('st_cw_thread_t1.json', { title: '对话一' });

    expect(await adapter.loadJson(CONFIG_FILE_NAME)).toEqual(sampleDoc);

    // Data Maid pointers updated cleanly under `__st_card_workbench__`, zero `.text` field
    const pointers = mockContext.extensionSettings!.character_attachments![DATA_MAID_ATTACHMENT_KEY];
    expect(pointers).toEqual([
      { url: 'user/files/st_cw_config_v1.json' },
      { url: 'user/files/st_cw_thread_t1.json' },
    ]);
    for (const ptr of pointers) {
      expect('text' in ptr).toBe(false);
    }
    // Other characters' attachments remain untouched
    expect(mockContext.extensionSettings!.character_attachments!['Alice.png']).toEqual([
      { url: 'user/files/existing_char_attachment.txt' },
    ]);
    const callsAfterFirstTwoCreates = saveSettingsDebounced.mock.calls.length;
    expect(callsAfterFirstTwoCreates).toBe(2);

    // Repeated save of already-tracked file must NOT trigger saveSettingsDebounced again
    await adapter.saveJson(CONFIG_FILE_NAME, { title: '写卡配置 v2', tags: ['更新'] });
    expect(saveSettingsDebounced.mock.calls.length).toBe(callsAfterFirstTwoCreates);

    // Delete removes file and updates Data Maid pointers once
    await adapter.deleteFile('st_cw_thread_t1.json');
    expect(await adapter.loadJson('st_cw_thread_t1.json')).toBeNull();
    expect(mockContext.extensionSettings!.character_attachments![DATA_MAID_ATTACHMENT_KEY]).toEqual([
      { url: 'user/files/st_cw_config_v1.json' },
    ]);
    expect(saveSettingsDebounced.mock.calls.length).toBe(callsAfterFirstTwoCreates + 1);
    expect(await adapter.listTrackedFiles()).toEqual([CONFIG_FILE_NAME]);

    // Deleting an already-untracked file must NOT trigger saveSettingsDebounced
    await adapter.deleteFile('st_cw_thread_t1.json');
    expect(saveSettingsDebounced.mock.calls.length).toBe(callsAfterFirstTwoCreates + 1);
  });
});

describe('Browser-local storageMode preference (localStorage + legacy fallback)', () => {
  it('reads localStorage first, falls back read-only to legacy extensionSettings, and writes only to localStorage', async () => {
    const { readLocalStorageMode, STORAGE_MODE_LOCAL_KEY, writeLocalStorageMode } = await import(
      '@/services/storage/storagePreference'
    );

    const lsMap = new Map<string, string>();
    const mockLocalStorage = {
      getItem: (k: string) => lsMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        lsMap.set(k, v);
      },
    };

    const legacyContext: SillyTavernContext = {
      extensionSettings: {
        st_card_workbench: { enabled: true, storageMode: 'indexeddb' },
      },
      saveSettingsDebounced: vi.fn(),
    };

    // No localStorage value yet -> read-only fallback to legacy extensionSettings
    expect(
      readLocalStorageMode({ localStorageImpl: mockLocalStorage, getContext: () => legacyContext }),
    ).toBe('indexeddb');

    // Writing storage mode updates ONLY localStorage, never mutates legacy extensionSettings
    writeLocalStorageMode('server_files', { localStorageImpl: mockLocalStorage });
    expect(lsMap.get(STORAGE_MODE_LOCAL_KEY)).toBe('server_files');
    expect(legacyContext.extensionSettings!.st_card_workbench!.storageMode).toBe('indexeddb');
    expect(legacyContext.saveSettingsDebounced).not.toHaveBeenCalled();

    // Subsequent reads honor localStorage over legacy extensionSettings
    expect(
      readLocalStorageMode({ localStorageImpl: mockLocalStorage, getContext: () => legacyContext }),
    ).toBe('server_files');

    // Empty localStorage & no legacy setting defaults to 'server_files'
    lsMap.clear();
    expect(
      readLocalStorageMode({ localStorageImpl: mockLocalStorage, getContext: () => null }),
    ).toBe('server_files');
  });
});

describe('IndexedDBAdapter parity', () => {
  it('supports load/save/delete/listTrackedFiles with UTF-8 JSON and strict filename validation', async () => {
    const adapter = new IndexedDBAdapter({
      dbName: 'st_cw_test_db',
      indexedDBFactory: createInMemoryIDBFactory(),
    });

    expect(await adapter.loadJson(CONFIG_FILE_NAME)).toBeNull();

    const doc = { name: '爱丽丝', notes: ['第一条设定', '第二条设定'] };
    await adapter.saveJson(CONFIG_FILE_NAME, doc);
    await adapter.saveJson('st_cw_thread_01.json', { messages: [{ content: '你好' }] });

    expect(await adapter.loadJson(CONFIG_FILE_NAME)).toEqual(doc);
    expect(await adapter.listTrackedFiles()).toEqual([
      'st_cw_config_v1.json',
      'st_cw_thread_01.json',
    ]);

    await adapter.deleteFile('st_cw_thread_01.json');
    expect(await adapter.loadJson('st_cw_thread_01.json')).toBeNull();
    expect(await adapter.listTrackedFiles()).toEqual([CONFIG_FILE_NAME]);

    await expect(adapter.saveJson('../bad.json', {})).rejects.toThrow();
    adapter.dispose();
  });
});

describe('JSON Prompt Pack & Full Backup import/export validation', () => {
  const validPack: PromptPack = {
    id: 'pack_alice_spec',
    name: '爱丽丝写卡模板',
    category: '角色卡规范',
    description: '测试用提示词积木',
    enabled: true,
    order: 10,
    role: 'system',
    placement: 'before_history',
    content: 'Use concise markdown sections for Alice.',
    quickPrompts: [
      { id: 'qp_1', label: '生成大纲', prompt: '请生成大纲', action: 'fill' },
      { id: 'qp_2', label: '检查逻辑', prompt: '请检查逻辑', action: 'send' },
    ],
    updatedAt: 12345,
  };

  it('round-trips single pack and pack library exports cleanly', () => {
    const singleJson = exportSinglePromptPackJson(validPack);
    const singleImported = parseImportedPromptPacksJson(singleJson);
    expect(singleImported.ok).toBe(true);
    if (singleImported.ok) {
      expect(singleImported.packs).toHaveLength(1);
      expect(singleImported.packs[0].name).toBe('爱丽丝写卡模板');
      expect(singleImported.packs[0].quickPrompts).toHaveLength(2);
    }

    const libraryJson = exportPromptPackLibraryJson([validPack]);
    const libImported = parseImportedPromptPacksJson(libraryJson);
    expect(libImported.ok).toBe(true);
    if (libImported.ok) {
      expect(libImported.packs).toHaveLength(1);
      expect(libImported.packs[0].placement).toBe('before_history');
    }
  });

  it('rejects malformed pack JSON, invalid roles, invalid placements, and broken quickPrompts', () => {
    expect(parseImportedPromptPacksJson('{not-json').ok).toBe(false);
    expect(parseImportedPromptPacksJson('{}').ok).toBe(false);

    const invalidPack = parseImportedPromptPacksJson(
      JSON.stringify({
        name: 'Broken Pack',
        role: 'tool',
        placement: 'middle_of_nowhere',
        content: 'hello',
        quickPrompts: [{ label: '', prompt: 'x', action: 'explode' }],
      }),
    );

    expect(invalidPack.ok).toBe(false);
    if (!invalidPack.ok) {
      expect(invalidPack.errors.some((e) => e.includes('.role'))).toBe(true);
      expect(invalidPack.errors.some((e) => e.includes('.placement'))).toBe(true);
      expect(invalidPack.errors.some((e) => e.includes('.quickPrompts[0]'))).toBe(true);
    }
  });

  it('round-trips full workbench backups and sanitizes unsafe imported thread IDs', () => {
    const config: WorkbenchConfigDocument = {
      schemaVersion: 1,
      storageMode: 'server_files',
      presetSourceMode: 'in_use',
      selectedNamedPreset: '',
      presetProfiles: {
        'Mock-Preset': {
          presetName: 'Mock-Preset',
          selectedPromptIds: ['main'],
          updatedAt: 100,
        },
      },
      promptPacks: [validPack],
      scratchpad: [{ id: 'n1', title: '草稿一', content: 'Alice 背景笔记', updatedAt: 100 }],
    };

    const threads: ThreadDocument[] = [
      {
        schemaVersion: 1,
        id: 'unsafe/../thread id',
        title: '测试线程',
        updatedAt: 200,
        messages: [{ id: 'm1', role: 'user', content: '你好', createdAt: 200, status: 'done' }],
      },
    ];

    const backupJson = exportWorkbenchBackupJson(config, threads);
    const parsed = parseWorkbenchBackupJson(backupJson);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.config.promptPacks).toHaveLength(1);
      expect(parsed.config.scratchpad[0].title).toBe('草稿一');
      expect(parsed.threads).toHaveLength(1);
      expect(parsed.threads[0].id).toMatch(/^[a-zA-Z0-9_-]+$/);
      expect(() => getThreadFileName(parsed.threads[0].id)).not.toThrow();
    }
  });
});
