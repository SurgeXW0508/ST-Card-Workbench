import { describe, expect, it, vi } from 'vitest';
import type {
  ChatCompletionPayload,
  ChatCompletionStreamChunk,
  SillyTavernContext,
  SillyTavernEventSource,
  StorageMode,
  TavernHelperGlobal,
  ThreadDocument,
  ThreadsIndexDocument,
  WorkbenchConfigDocument,
} from '@/types';
import { ChatCompletionChannel } from '@/services/chatCompletionChannel';
import {
  HostPresetSync,
  OAI_PRESET_CHANGED_AFTER_EVENT,
} from '@/services/hostPresetSync';
import {
  CONFIG_FILE_NAME,
  getThreadFileName,
  THREADS_INDEX_FILE_NAME,
  type WorkbenchStorageProvider,
} from '@/services/storage';
import { createWorkbenchStore } from '@/state/workbenchStore';

function createMemoryStorage(mode: StorageMode = 'server_files') {
  const files = new Map<string, unknown>();
  const events: string[] = [];
  let disposed = false;

  const provider: WorkbenchStorageProvider & {
    files: Map<string, unknown>;
    events: string[];
    isDisposed: () => boolean;
  } = {
    mode,
    files,
    events,
    isDisposed: () => disposed,
    async loadJson<T>(fileName: string): Promise<T | null> {
      if (disposed) throw new Error('Storage accessed after dispose');
      events.push(`load:${fileName}`);
      const val = files.get(fileName);
      return val === undefined ? null : (structuredClone(val) as T);
    },
    async saveJson<T>(fileName: string, data: T): Promise<void> {
      if (disposed) throw new Error('Storage written after dispose');
      events.push(`save:${fileName}`);
      files.set(fileName, structuredClone(data));
    },
    async deleteFile(fileName: string): Promise<void> {
      if (disposed) throw new Error('Storage deleted after dispose');
      events.push(`delete:${fileName}`);
      files.delete(fileName);
    },
    async listTrackedFiles(): Promise<string[]> {
      return Array.from(files.keys()).sort();
    },
    dispose() {
      disposed = true;
      events.push('dispose');
    },
  };

  return provider;
}

function createMockEventBus() {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const eventSource: SillyTavernEventSource = {
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    },
    removeListener(event, fn) {
      listeners.get(event)?.delete(fn);
    },
  };
  return {
    eventSource,
    count(event: string) {
      return listeners.get(event)?.size ?? 0;
    },
    emit(event: string) {
      for (const fn of Array.from(listeners.get(event) ?? [])) {
        fn();
      }
    },
  };
}

function createLocalStorageMock() {
  const map = new Map<string, string>();
  return {
    map,
    impl: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    },
  };
}

describe('WorkbenchStore v2 lifecycle, target binding, lossless regenerate, and layered errors', () => {
  it('stops and settles partial reply into original thread on mid-stream thread switch without writing to target thread', async () => {
    const storage = createMemoryStorage('server_files');
    const ls = createLocalStorageMock();

    const threadA: ThreadDocument = {
      schemaVersion: 1,
      id: 'th_alpha',
      title: '对话 A',
      updatedAt: 200,
      messages: [],
    };
    const threadB: ThreadDocument = {
      schemaVersion: 1,
      id: 'th_beta',
      title: '对话 B',
      updatedAt: 100,
      messages: [{ id: 'b1', role: 'user', content: 'Thread B original', createdAt: 100, status: 'done' }],
    };
    const indexDoc: ThreadsIndexDocument = {
      schemaVersion: 1,
      activeThreadId: 'th_alpha',
      threads: [
        { id: 'th_alpha', title: '对话 A', updatedAt: 200, messageCount: 0 },
        { id: 'th_beta', title: '对话 B', updatedAt: 100, messageCount: 1 },
      ],
    };
    storage.files.set(THREADS_INDEX_FILE_NAME, indexDoc);
    storage.files.set(getThreadFileName('th_alpha'), threadA);
    storage.files.set(getThreadFileName('th_beta'), threadB);

    let notifyFirstChunk!: () => void;
    const firstChunkDelivered = new Promise<void>((resolve) => {
      notifyFirstChunk = resolve;
    });

    const ctx: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: true },
      getChatCompletionModel: () => 'mock-model',
      ChatCompletionService: {
        presetToGeneratePayload: async (_p, _o, payload) => ({
          messages: payload?.messages ?? [],
          model: payload?.model,
        }),
        sendRequest: async (_data, _extract, signal) =>
          async function* () {
            yield { text: '部分流式正文 Alice', state: { reasoning: '部分思考' } };
            notifyFirstChunk();
            await new Promise<void>((resolve) => {
              signal?.addEventListener('abort', () => resolve(), { once: true });
            });
          },
      },
    };

    const store = createWorkbenchStore({
      channel: new ChatCompletionChannel({ getContext: () => ctx }),
      presetSync: new HostPresetSync({ getContext: () => ctx, getTavernHelper: () => null }),
      storageFactory: () => storage,
      storagePreferenceDeps: { localStorageImpl: ls.impl, getContext: () => ctx },
    });

    await store.initialize();
    expect(store.activeThread.value.id).toBe('th_alpha');

    // Start generating in thread A
    const sendPromise = store.sendUserMessage('给 Alice 写大纲');
    await firstChunkDelivered;

    // Switch to thread B mid-stream
    await store.selectThread('th_beta');
    await sendPromise;

    // Active view is now thread B, untouched
    expect(store.activeThread.value.id).toBe('th_beta');
    expect(store.activeThread.value.messages).toHaveLength(1);
    expect(store.activeThread.value.messages[0].content).toBe('Thread B original');

    // Thread B file was NEVER overwritten during generation
    const persistedB = storage.files.get(getThreadFileName('th_beta')) as ThreadDocument;
    expect(persistedB.messages).toHaveLength(1);

    // Thread A persisted user message + partial reply marked stopped
    const persistedA = storage.files.get(getThreadFileName('th_alpha')) as ThreadDocument;
    expect(persistedA.messages).toHaveLength(2);
    expect(persistedA.messages[0].content).toBe('给 Alice 写大纲');
    expect(persistedA.messages[1].content).toBe('部分流式正文 Alice');
    expect(persistedA.messages[1].status).toBe('stopped');

    await store.dispose();
  });

  it('settles mid-stream generation into original storage before switching storage mode, with zero cross-storage writes', async () => {
    const serverStorage = createMemoryStorage('server_files');
    const idbStorage = createMemoryStorage('indexeddb');
    const ls = createLocalStorageMock();

    let notifyChunk!: () => void;
    const chunkDelivered = new Promise<void>((resolve) => {
      notifyChunk = resolve;
    });

    const ctx: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: true },
      getChatCompletionModel: () => 'mock-model',
      ChatCompletionService: {
        presetToGeneratePayload: async (_p, _o, payload) => ({
          messages: payload?.messages ?? [],
        }),
        sendRequest: async (_data, _extract, signal) =>
          async function* () {
            yield { text: 'Server partial', state: { reasoning: '' } };
            notifyChunk();
            await new Promise<void>((resolve) => {
              signal?.addEventListener('abort', () => resolve(), { once: true });
            });
          },
      },
    };

    const store = createWorkbenchStore({
      channel: new ChatCompletionChannel({ getContext: () => ctx }),
      presetSync: new HostPresetSync({ getContext: () => ctx, getTavernHelper: () => null }),
      storageFactory: (mode) => (mode === 'server_files' ? serverStorage : idbStorage),
      storagePreferenceDeps: { localStorageImpl: ls.impl, getContext: () => ctx },
    });

    await store.initialize();
    const originalThreadId = store.activeThread.value.id;

    const sendPromise = store.sendUserMessage('保存到服务端');
    await chunkDelivered;

    // Switch to IndexedDB without migration while streaming
    await store.switchStorageMode('indexeddb', false);
    await sendPromise;

    // Original storage received the settled stopped thread; new storage had ZERO writes
    const savedOnServer = serverStorage.files.get(getThreadFileName(originalThreadId)) as ThreadDocument;
    expect(savedOnServer.messages).toHaveLength(2);
    expect(savedOnServer.messages[1].content).toBe('Server partial');
    expect(savedOnServer.messages[1].status).toBe('stopped');
    expect(idbStorage.files.size).toBe(0);
    expect(store.storageMode.value).toBe('indexeddb');

    await store.dispose();
  });

  it('keeps original storage and mode unchanged when target storage fails readability check on switch', async () => {
    const serverStorage = createMemoryStorage('server_files');
    const brokenIdb: WorkbenchStorageProvider = {
      mode: 'indexeddb',
      async loadJson() {
        throw new Error('IndexedDB blocked in private mode');
      },
      async saveJson() {},
      async deleteFile() {},
      async listTrackedFiles() {
        return [];
      },
      dispose: vi.fn(),
    };
    const ls = createLocalStorageMock();

    const store = createWorkbenchStore({
      channel: new ChatCompletionChannel({ getContext: () => null }),
      presetSync: new HostPresetSync({ getContext: () => null, getTavernHelper: () => null }),
      storageFactory: (mode) => (mode === 'server_files' ? serverStorage : brokenIdb),
      storagePreferenceDeps: { localStorageImpl: ls.impl, getContext: () => null },
    });

    await store.initialize();
    expect(store.storageMode.value).toBe('server_files');

    await expect(store.switchStorageMode('indexeddb', false)).rejects.toThrow(/IndexedDB blocked/);
    expect(store.storageMode.value).toBe('server_files');
    expect(serverStorage.isDisposed()).toBe(false);
    expect(brokenIdb.dispose).toHaveBeenCalledTimes(1);

    await store.dispose();
  });

  it('performs lossless regenerate: restores old reply and reasoning on error or stop, and replaces only on non-empty done', async () => {
    const storage = createMemoryStorage('server_files');
    const ls = createLocalStorageMock();

    let mode: 'fail' | 'stop' | 'ok' = 'fail';
    let notifyStopReady!: () => void;

    const ctx: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: true },
      getChatCompletionModel: () => 'mock-model',
      ChatCompletionService: {
        presetToGeneratePayload: async (_p, _o, payload) => ({
          messages: payload?.messages ?? [],
        }),
        sendRequest: async (_data, _extract, signal) => {
          if (mode === 'fail') {
            throw new Error('Upstream 500');
          }
          if (mode === 'stop') {
            return async function* (): AsyncGenerator<ChatCompletionStreamChunk, void, unknown> {
              yield { text: 'Halfway new draft', state: { reasoning: 'Half reasoning' } };
              notifyStopReady();
              await new Promise<void>((resolve) => {
                signal?.addEventListener('abort', () => resolve(), { once: true });
              });
            };
          }
          return async function* (): AsyncGenerator<ChatCompletionStreamChunk, void, unknown> {
            yield { text: 'Fresh accepted reply', state: { reasoning: 'Fresh reasoning' } };
          };
        },
      },
    };

    const existingThread: ThreadDocument = {
      schemaVersion: 1,
      id: 'th_regen',
      title: '重生成测试',
      updatedAt: 100,
      messages: [
        { id: 'u1', role: 'user', content: '润色这段描述', createdAt: 90, status: 'done' },
        { id: 'a1', role: 'assistant', content: '旧版本高质量回复', reasoning: '旧思考过程', createdAt: 100, status: 'done' },
      ],
    };
    storage.files.set(THREADS_INDEX_FILE_NAME, {
      schemaVersion: 1,
      activeThreadId: 'th_regen',
      threads: [{ id: 'th_regen', title: '重生成测试', updatedAt: 100, messageCount: 2 }],
    });
    storage.files.set(getThreadFileName('th_regen'), existingThread);

    const store = createWorkbenchStore({
      channel: new ChatCompletionChannel({ getContext: () => ctx }),
      presetSync: new HostPresetSync({ getContext: () => ctx, getTavernHelper: () => null }),
      storageFactory: () => storage,
      storagePreferenceDeps: { localStorageImpl: ls.impl, getContext: () => ctx },
    });

    await store.initialize();

    // 1) Error during regenerate -> old reply & reasoning restored, zero empty overwrite on disk
    mode = 'fail';
    await store.regenerateAssistantMessage('a1');
    expect(store.activeThread.value.messages[1].content).toBe('旧版本高质量回复');
    expect(store.activeThread.value.messages[1].reasoning).toBe('旧思考过程');
    expect(store.activeThread.value.messages[1].status).toBe('done');
    expect(store.activeThread.value.messages[1].errorMessage).toContain('保留原有回复');
    expect((storage.files.get(getThreadFileName('th_regen')) as ThreadDocument).messages[1].content).toBe(
      '旧版本高质量回复',
    );

    // 2) Stop mid-regenerate -> old reply & reasoning restored
    mode = 'stop';
    const stopReady = new Promise<void>((resolve) => {
      notifyStopReady = resolve;
    });
    const regenStopPromise = store.regenerateAssistantMessage('a1');
    await stopReady;
    await store.stopActiveGenerationAndWait();
    await regenStopPromise;

    expect(store.activeThread.value.messages[1].content).toBe('旧版本高质量回复');
    expect(store.activeThread.value.messages[1].reasoning).toBe('旧思考过程');
    expect(store.activeThread.value.messages[1].errorMessage).toContain('重生成已停止');

    // 3) Successful non-empty regenerate -> replaces and persists
    mode = 'ok';
    await store.regenerateAssistantMessage('a1');
    expect(store.activeThread.value.messages[1].content).toBe('Fresh accepted reply');
    expect(store.activeThread.value.messages[1].reasoning).toBe('Fresh reasoning');
    expect(store.activeThread.value.messages[1].errorMessage).toBeUndefined();
    expect((storage.files.get(getThreadFileName('th_regen')) as ThreadDocument).messages[1].content).toBe(
      'Fresh accepted reply',
    );

    await store.dispose();
  });

  it('isolates core read errors into read-only mode (zero writes) and isolates single-thread read errors while preserving config/index', async () => {
    const ls = createLocalStorageMock();
    const saveSpy = vi.fn();

    // Part A: Core config read error -> read-only mode, zero writes
    const coreErrorStorage: WorkbenchStorageProvider = {
      mode: 'server_files',
      async loadJson(fileName) {
        if (fileName === CONFIG_FILE_NAME) {
          throw new Error('HTTP 500 server unavailable');
        }
        return null;
      },
      saveJson: saveSpy,
      async deleteFile() {},
      async listTrackedFiles() {
        return [];
      },
    };

    const coreErrStore = createWorkbenchStore({
      channel: new ChatCompletionChannel({ getContext: () => null }),
      presetSync: new HostPresetSync({ getContext: () => null, getTavernHelper: () => null }),
      storageFactory: () => coreErrorStorage,
      storagePreferenceDeps: { localStorageImpl: ls.impl, getContext: () => null },
    });

    await coreErrStore.initialize();
    expect(coreErrStore.isCoreReadOnly.value).toBe(true);
    expect(coreErrStore.coreReadError.value).toContain('500');

    // Mutations must be completely blocked with ZERO storage writes
    expect(coreErrStore.createPromptPack({ name: 'Should Be Blocked' })).toBeNull();
    await coreErrStore.sendUserMessage('Blocked message');
    await coreErrStore.dispose();
    expect(saveSpy).not.toHaveBeenCalled();

    // Part B: Only active thread fails to read -> config & index preserved, damaged thread NOT overwritten
    const threadSaveSpy = vi.fn();
    const validConfig: WorkbenchConfigDocument = {
      schemaVersion: 1,
      storageMode: 'server_files',
      presetSourceMode: 'in_use',
      selectedNamedPreset: '',
      presetProfiles: {},
      promptPacks: [
        {
          id: 'p_keep',
          name: 'Preserved Pack',
          category: 'Test',
          enabled: true,
          order: 1,
          role: 'system',
          placement: 'before_history',
          content: 'Keep intact',
          quickPrompts: [],
          updatedAt: 1,
        },
      ],
      scratchpad: [{ id: 'n_keep', title: 'Preserved Note', content: 'Safe', updatedAt: 1 }],
    };

    const partialErrorStorage: WorkbenchStorageProvider = {
      mode: 'server_files',
      async loadJson<T>(fileName: string): Promise<T | null> {
        if (fileName === CONFIG_FILE_NAME) return structuredClone(validConfig) as T;
        if (fileName === THREADS_INDEX_FILE_NAME) {
          return {
            schemaVersion: 1,
            activeThreadId: 'th_broken',
            threads: [{ id: 'th_broken', title: '损坏对话', updatedAt: 1, messageCount: 3 }],
          } as T;
        }
        if (fileName === getThreadFileName('th_broken')) {
          throw new Error('Corrupted JSON syntax');
        }
        return null;
      },
      saveJson: threadSaveSpy,
      async deleteFile() {},
      async listTrackedFiles() {
        return [];
      },
    };

    const partialStore = createWorkbenchStore({
      channel: new ChatCompletionChannel({ getContext: () => null }),
      presetSync: new HostPresetSync({ getContext: () => null, getTavernHelper: () => null }),
      storageFactory: () => partialErrorStorage,
      storagePreferenceDeps: { localStorageImpl: ls.impl, getContext: () => null },
    });

    await partialStore.initialize();
    expect(partialStore.isCoreReadOnly.value).toBe(false);
    expect(partialStore.threadReadError.value).toContain('Corrupted JSON');
    expect(partialStore.config.promptPacks[0].id).toBe('p_keep');
    expect(partialStore.config.scratchpad[0].id).toBe('n_keep');
    expect(partialStore.threadsIndex.threads).toHaveLength(1);
    expect(threadSaveSpy).not.toHaveBeenCalled();

    await partialStore.dispose();
    expect(threadSaveSpy).not.toHaveBeenCalled();
  });

  it('handles close during in-flight initialize without leaking listeners or reopening disposed storage', async () => {
    const bus = createMockEventBus();
    const ls = createLocalStorageMock();
    let releaseConfigRead!: () => void;
    let disposeCalls = 0;
    let readsAfterDispose = 0;
    let isDisposed = false;

    const slowStorage: WorkbenchStorageProvider = {
      mode: 'indexeddb',
      async loadJson() {
        if (isDisposed) {
          readsAfterDispose += 1;
          throw new Error('Reopened after dispose');
        }
        await new Promise<void>((resolve) => {
          releaseConfigRead = resolve;
        });
        return null;
      },
      async saveJson() {
        if (isDisposed) throw new Error('Write after dispose');
      },
      async deleteFile() {},
      async listTrackedFiles() {
        return [];
      },
      dispose() {
        isDisposed = true;
        disposeCalls += 1;
      },
    };

    const ctx: SillyTavernContext = {
      eventSource: bus.eventSource,
      eventTypes: { OAI_PRESET_CHANGED_AFTER: 'oai_preset_changed_after' },
    };

    const store = createWorkbenchStore({
      channel: new ChatCompletionChannel({ getContext: () => ctx }),
      presetSync: new HostPresetSync({ getContext: () => ctx, getTavernHelper: () => null }),
      storageFactory: () => slowStorage,
      storagePreferenceDeps: { localStorageImpl: ls.impl, getContext: () => ctx },
    });

    const initPromise = store.initialize();
    // Dispose while initialize() is suspended on loadConfig()
    const disposePromise = store.dispose();

    // Release the pending read after dispose started
    releaseConfigRead();
    await Promise.all([initPromise, disposePromise]);

    expect(disposeCalls).toBe(1);
    expect(readsAfterDispose).toBe(0);
    expect(bus.count(OAI_PRESET_CHANGED_AFTER_EVENT)).toBe(0);
  });

  it('enforces exact dispose sequence (stop generation -> settle -> flush queue -> dispose storage) and rejects missing named preset on send', async () => {
    const lifecycleOrder: string[] = [];
    const storage = createMemoryStorage('server_files');
    const origSave = storage.saveJson.bind(storage);
    const origDispose = storage.dispose!.bind(storage);
    storage.saveJson = async (fileName, data) => {
      lifecycleOrder.push(`save:${fileName}`);
      return origSave(fileName, data);
    };
    storage.dispose = () => {
      lifecycleOrder.push('dispose:storage');
      origDispose();
    };

    const ls = createLocalStorageMock();
    const bus = createMockEventBus();
    let presets = ['Preset-Valid'];
    let notifyChunk!: () => void;
    const chunkSeen = new Promise<void>((resolve) => {
      notifyChunk = resolve;
    });

    const helper: TavernHelperGlobal = {
      getPresetNames: () => presets,
      getLoadedPresetName: () => 'Preset-Valid',
      getPreset: (target) =>
        target === 'in_use' || presets.includes(target)
          ? { prompts: [{ id: 'main', name: 'Main', enabled: true, role: 'system', content: 'MAIN' }] }
          : null,
    };

    const sendRequest = vi.fn(async (_data: ChatCompletionPayload, _extract?: boolean, signal?: AbortSignal | null) =>
      async function* () {
        yield { text: 'Streaming before close', state: { reasoning: '' } };
        notifyChunk();
        await new Promise<void>((resolve) => {
          signal?.addEventListener(
            'abort',
            () => {
              lifecycleOrder.push('generation:aborted');
              resolve();
            },
            { once: true },
          );
        });
      },
    );

    const ctx: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: true },
      getChatCompletionModel: () => 'mock-model',
      eventSource: bus.eventSource,
      eventTypes: { OAI_PRESET_CHANGED_AFTER: 'oai_preset_changed_after' },
      ChatCompletionService: {
        presetToGeneratePayload: async (_p, _o, payload) => ({ messages: payload?.messages ?? [] }),
        sendRequest,
      },
    };

    const store = createWorkbenchStore({
      channel: new ChatCompletionChannel({ getContext: () => ctx }),
      presetSync: new HostPresetSync({ getContext: () => ctx, getTavernHelper: () => helper }),
      storageFactory: () => storage,
      storagePreferenceDeps: { localStorageImpl: ls.impl, getContext: () => ctx },
    });

    await store.initialize();
    expect(bus.count(OAI_PRESET_CHANGED_AFTER_EVENT)).toBe(1);

    // Select a named preset, then delete it externally -> send must block clearly without reusing stale snapshot
    store.setPresetSourceMode('named');
    store.setSelectedNamedPreset('Preset-Valid');
    expect(store.presetSnapshot.value).not.toBeNull();

    presets = [];
    await store.sendUserMessage('Attempt with deleted named preset');
    expect(store.missingNamedPreset.value).toBe('Preset-Valid');
    expect(store.presetSnapshot.value).toBeNull();
    expect(store.threadActionError.value).toContain('Preset-Valid');
    expect(sendRequest).not.toHaveBeenCalled();

    // Switch back to in_use and test close sequence while generating
    presets = ['Preset-Valid'];
    store.setPresetSourceMode('in_use');
    const sendPromise = store.sendUserMessage('Start stream before close');
    await chunkSeen;

    await store.dispose();
    await sendPromise;

    expect(bus.count(OAI_PRESET_CHANGED_AFTER_EVENT)).toBe(0);
    const abortIdx = lifecycleOrder.indexOf('generation:aborted');
    const disposeIdx = lifecycleOrder.indexOf('dispose:storage');
    const lastSaveIdx = lifecycleOrder.reduce(
      (last, item, idx) => (item.startsWith('save:') ? idx : last),
      -1,
    );
    expect(abortIdx).toBeGreaterThan(-1);
    expect(lastSaveIdx).toBeGreaterThan(abortIdx);
    expect(disposeIdx).toBeGreaterThan(lastSaveIdx);
  });

  it('enforces single-active-generation invariant and notifies visibly if close flush fails', async () => {
    const ls = createLocalStorageMock();
    let failAllSaves = false;

    const storage: WorkbenchStorageProvider = {
      mode: 'server_files',
      async loadJson() {
        return null;
      },
      async saveJson() {
        if (failAllSaves) {
          throw new Error('Disk full HTTP 507');
        }
      },
      async deleteFile() {},
      async listTrackedFiles() {
        return [];
      },
      dispose: vi.fn(),
    };

    let notifyStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    const sendRequest = vi.fn(async (_data: ChatCompletionPayload, _extract?: boolean, signal?: AbortSignal | null) =>
      async function* () {
        yield { text: 'First active stream', state: { reasoning: '' } };
        notifyStarted();
        await new Promise<void>((resolve) => {
          signal?.addEventListener('abort', () => resolve(), { once: true });
        });
      },
    );

    const ctx: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: true },
      getChatCompletionModel: () => 'mock-model',
      ChatCompletionService: {
        presetToGeneratePayload: async (_p, _o, payload) => ({ messages: payload?.messages ?? [] }),
        sendRequest,
      },
    };

    const errorToast = vi.fn();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { toastr: { error: errorToast } };

    try {
      const store = createWorkbenchStore({
        channel: new ChatCompletionChannel({ getContext: () => ctx }),
        presetSync: new HostPresetSync({ getContext: () => ctx, getTavernHelper: () => null }),
        storageFactory: () => storage,
        storagePreferenceDeps: { localStorageImpl: ls.impl, getContext: () => ctx },
      });

      await store.initialize();

      const firstRun = store.sendUserMessage('First turn');
      await started;

      // Second concurrent send must be blocked by single-active-generation invariant
      await store.sendUserMessage('Concurrent second turn');
      expect(sendRequest).toHaveBeenCalledTimes(1);
      expect(store.threadActionError.value).toContain('正在进行中');

      // Fail saves on close -> dispose must surface visible error notification instead of silent drop
      failAllSaves = true;
      await store.dispose();
      await firstRun;

      expect(errorToast).toHaveBeenCalledWith(expect.stringContaining('507'), '写卡工作台');
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});
