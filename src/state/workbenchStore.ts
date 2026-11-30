import { computed, reactive, ref } from 'vue';
import type {
  AssembledPromptResult,
  PresetLensProfile,
  PresetSnapshot,
  PresetSourceMode,
  PromptPack,
  QuickPromptCapsule,
  ScratchpadItem,
  StorageMode,
  ThreadDocument,
  ThreadsIndexDocument,
  ThreadSummary,
  WorkbenchConfigDocument,
  WorkbenchLayoutMode,
  WorkbenchMessage,
} from '@/types';
import { createBuiltinPromptPacks, getBuiltinPromptPackById } from '@/domain/builtinPacks';
import {
  exportPromptPackLibraryJson,
  exportSinglePromptPackJson,
  parseImportedPromptPacksJson,
} from '@/domain/packTransfer';
import {
  classifyPresetPrompts,
  getEnabledNonPlaceholderPromptIds,
} from '@/domain/presetLens';
import { assembleOrderedPrompts } from '@/domain/promptAssembler';
import {
  AssetTransferService,
  defaultAssetTransferService,
} from '@/services/assetTransferService';
import {
  ChatCompletionChannel,
  defaultChatCompletionChannel,
} from '@/services/chatCompletionChannel';
import {
  GenerationRunner,
  type BoundGenerationTarget,
} from '@/services/generationRunner';
import {
  getHostWorkbenchSettings,
  notifyHost,
  updateHostWorkbenchSettings,
} from '@/services/hostContext';
import { HostPresetSync } from '@/services/hostPresetSync';
import {
  CONFIG_FILE_NAME,
  createStorageProvider,
  getThreadFileName,
  PersistenceQueue,
  readLocalStorageMode,
  ThreadRepository,
  THREADS_INDEX_FILE_NAME,
  writeLocalStorageMode,
  type SaveQueueStatus,
  type StoragePreferenceDeps,
  type WorkbenchStorageProvider,
} from '@/services/storage';

export interface ActiveQuickPromptChip extends QuickPromptCapsule {
  packId: string;
  packName: string;
}

export interface WorkbenchStoreDeps {
  channel?: ChatCompletionChannel;
  presetSync?: HostPresetSync;
  transferService?: AssetTransferService;
  storageFactory?: (mode: StorageMode) => WorkbenchStorageProvider;
  storagePreferenceDeps?: StoragePreferenceDeps;
}

function createId(prefix: string): string {
  const token = typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${token}`;
}

function createDefaultConfig(mode: StorageMode): WorkbenchConfigDocument {
  return {
    schemaVersion: 1,
    storageMode: mode,
    presetSourceMode: 'in_use',
    selectedNamedPreset: '',
    presetProfiles: {},
    promptPacks: createBuiltinPromptPacks(),
    scratchpad: [],
  };
}

function createDefaultThread(): ThreadDocument {
  return {
    schemaVersion: 1,
    id: createId('th'),
    title: '新写卡对话',
    updatedAt: Date.now(),
    messages: [],
  };
}

function deriveThreadTitle(text: string): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (!singleLine) return '新写卡对话';
  return singleLine.length > 24 ? `${singleLine.slice(0, 24)}…` : singleLine;
}

export function createWorkbenchStore(deps: WorkbenchStoreDeps = {}) {
  const channel = deps.channel ?? defaultChatCompletionChannel;
  const presetSync = deps.presetSync ?? new HostPresetSync();
  const transferService = deps.transferService ?? defaultAssetTransferService;
  const storageFactory = deps.storageFactory ?? createStorageProvider;
  const storagePrefDeps = deps.storagePreferenceDeps;
  const generationRunner = new GenerationRunner(channel);

  const hostSettings = getHostWorkbenchSettings();
  const initialStorageMode = readLocalStorageMode(storagePrefDeps);

  const storageMode = ref<StorageMode>(initialStorageMode);
  const layoutMode = ref<WorkbenchLayoutMode>(hostSettings.layoutMode);

  let storage: WorkbenchStorageProvider = storageFactory(initialStorageMode);
  let persistenceQueue = new PersistenceQueue(storage);
  let threadRepo = new ThreadRepository(storage);

  const isLoading = ref(true);
  const coreReadError = ref<string | null>(null);
  const threadReadError = ref<string | null>(null);
  const threadActionError = ref<string | null>(null);

  const saveStatus = ref<SaveQueueStatus>('idle');
  const lastSaveError = ref<string | null>(null);

  const generationAvailable = ref<boolean>(false);
  const generationUnavailableReason = ref<string | null>(null);
  const presetReaderAvailable = ref<boolean>(presetSync.isPresetReaderAvailable());
  const availablePresets = ref<string[]>([]);
  const loadedPresetName = ref<string>('');
  const presetSnapshot = ref<PresetSnapshot | null>(null);
  const missingNamedPreset = ref<string | null>(null);

  const config = reactive<WorkbenchConfigDocument>(createDefaultConfig(initialStorageMode));
  const threadsIndex = reactive<ThreadsIndexDocument>({
    schemaVersion: 1,
    activeThreadId: null,
    threads: [],
  });
  const activeThread = ref<ThreadDocument>(createDefaultThread());
  const draftInput = ref('');

  const isGenerating = ref(false);
  const generatingThreadId = ref<string | null>(null);

  let disposed = false;
  let initPromise: Promise<void> | null = null;

  let unsubscribeQueue = persistenceQueue.subscribe((snap) => {
    saveStatus.value = snap.status;
    lastSaveError.value = snap.lastError;
  });

  const unsubscribeRunner = generationRunner.subscribe((state) => {
    isGenerating.value = state.isRunning;
    generatingThreadId.value = state.boundThreadId;
  });

  const isCoreReadOnly = computed(() => coreReadError.value !== null);

  const resolvedPresetName = computed<string>(() => {
    if (config.presetSourceMode === 'named' && config.selectedNamedPreset.trim()) {
      return config.selectedNamedPreset.trim();
    }
    return loadedPresetName.value || presetSnapshot.value?.name || '';
  });

  const classifiedPreset = computed(() => classifyPresetPrompts(presetSnapshot.value));

  const activeLensProfile = computed<PresetLensProfile | null>(() => {
    const key = resolvedPresetName.value;
    if (!key) return null;
    return config.presetProfiles[key] ?? null;
  });

  const selectedPresetPromptIds = computed<Set<string>>(
    () => new Set(activeLensProfile.value?.selectedPromptIds ?? []),
  );

  const retainedPresetEntryCount = computed<number>(() => {
    const validIds = new Set(classifiedPreset.value.checklistEntries.map((e) => e.id));
    let count = 0;
    for (const id of selectedPresetPromptIds.value) {
      if (validIds.has(id)) count += 1;
    }
    return count;
  });

  const enabledPacks = computed<PromptPack[]>(() =>
    [...config.promptPacks]
      .filter((pack) => pack.enabled)
      .sort((a, b) => a.order - b.order),
  );

  const activeQuickPrompts = computed<ActiveQuickPromptChip[]>(() => {
    const chips: ActiveQuickPromptChip[] = [];
    for (const pack of enabledPacks.value) {
      for (const capsule of pack.quickPrompts) {
        if (!capsule.label.trim() || !capsule.prompt.trim()) continue;
        chips.push({
          ...capsule,
          packId: pack.id,
          packName: pack.name,
        });
      }
    }
    return chips;
  });

  const assembledPreview = computed<AssembledPromptResult>(() =>
    assembleOrderedPrompts({
      presetSnapshot: presetSnapshot.value,
      lensProfile: activeLensProfile.value,
      promptPacks: config.promptPacks,
      threadHistory: activeThread.value.messages,
      currentUserInput: draftInput.value,
    }),
  );

  function canMutate(): boolean {
    return !disposed && coreReadError.value === null;
  }

  function snapshotConfig(): WorkbenchConfigDocument {
    return {
      schemaVersion: 1,
      storageMode: storageMode.value,
      presetSourceMode: config.presetSourceMode,
      selectedNamedPreset: config.selectedNamedPreset,
      presetProfiles: Object.fromEntries(
        Object.entries(config.presetProfiles).map(([key, profile]) => [
          key,
          {
            presetName: profile.presetName,
            selectedPromptIds: [...profile.selectedPromptIds],
            updatedAt: profile.updatedAt,
          },
        ]),
      ),
      promptPacks: config.promptPacks.map((pack) => ({
        ...pack,
        quickPrompts: pack.quickPrompts.map((qp) => ({ ...qp })),
      })),
      scratchpad: config.scratchpad.map((item) => ({ ...item })),
    };
  }

  function snapshotThreadsIndex(): ThreadsIndexDocument {
    return {
      schemaVersion: 1,
      activeThreadId: threadsIndex.activeThreadId,
      threads: threadsIndex.threads.map((summary) => ({ ...summary })),
    };
  }

  function snapshotThread(thread: ThreadDocument): ThreadDocument {
    return {
      schemaVersion: 1,
      id: thread.id,
      title: thread.title,
      updatedAt: thread.updatedAt,
      messages: thread.messages.map((msg) => ({ ...msg })),
    };
  }

  function upsertSummaryInIndex(indexDoc: ThreadsIndexDocument, thread: ThreadDocument): ThreadsIndexDocument {
    const summary: ThreadSummary = {
      id: thread.id,
      title: thread.title,
      updatedAt: thread.updatedAt,
      messageCount: thread.messages.length,
    };

    const nextList = indexDoc.threads
      .filter((t) => t.id !== thread.id)
      .map((t) => ({ ...t }));
    nextList.unshift(summary);
    nextList.sort((a, b) => b.updatedAt - a.updatedAt);

    return {
      schemaVersion: 1,
      activeThreadId: indexDoc.activeThreadId,
      threads: nextList,
    };
  }

  function syncActiveThreadSummaryInMemory(): void {
    const updated = upsertSummaryInIndex(
      {
        schemaVersion: 1,
        activeThreadId: activeThread.value.id,
        threads: threadsIndex.threads,
      },
      activeThread.value,
    );
    threadsIndex.threads = updated.threads;
    threadsIndex.activeThreadId = updated.activeThreadId;
  }

  function enqueueConfigSave(immediate = false): Promise<void> {
    if (!canMutate()) return Promise.resolve();
    return persistenceQueue.enqueue(CONFIG_FILE_NAME, snapshotConfig(), { immediate });
  }

  function enqueueActiveThreadSave(immediate = false): Promise<void> {
    if (!canMutate() || threadReadError.value !== null) return Promise.resolve();
    syncActiveThreadSummaryInMemory();
    const threadSnap = snapshotThread(activeThread.value);
    const indexSnap = snapshotThreadsIndex();
    return Promise.all([
      persistenceQueue.enqueue(getThreadFileName(threadSnap.id), threadSnap, { immediate }),
      persistenceQueue.enqueue(THREADS_INDEX_FILE_NAME, indexSnap, { immediate }),
    ]).then(() => undefined);
  }

  function refreshGenerationCapability(): void {
    const cap = channel.checkCapability();
    generationAvailable.value = cap.available;
    generationUnavailableReason.value = cap.reason;
  }

  function refreshHostPresets(): void {
    refreshGenerationCapability();

    const result = presetSync.refreshSnapshot(
      config.presetSourceMode,
      config.selectedNamedPreset,
    );

    presetReaderAvailable.value = result.helperAvailable;
    availablePresets.value = result.availablePresets;
    loadedPresetName.value = result.loadedPresetName;
    presetSnapshot.value = result.snapshot;
    missingNamedPreset.value = result.missingNamedPreset;
  }

  function applyConfigDocument(loaded: WorkbenchConfigDocument | null): void {
    const fallback = createDefaultConfig(storageMode.value);
    if (!loaded) {
      Object.assign(config, fallback);
      return;
    }

    config.schemaVersion = 1;
    config.storageMode = storageMode.value;
    config.presetSourceMode = loaded.presetSourceMode === 'named' ? 'named' : 'in_use';
    config.selectedNamedPreset = typeof loaded.selectedNamedPreset === 'string'
      ? loaded.selectedNamedPreset
      : '';
    config.presetProfiles = loaded.presetProfiles && typeof loaded.presetProfiles === 'object'
      ? { ...loaded.presetProfiles }
      : {};
    config.promptPacks = Array.isArray(loaded.promptPacks) && loaded.promptPacks.length > 0
      ? loaded.promptPacks.map((pack) => ({
          ...pack,
          quickPrompts: Array.isArray(pack.quickPrompts)
            ? pack.quickPrompts.map((qp) => ({ ...qp }))
            : [],
        }))
      : createBuiltinPromptPacks();
    config.scratchpad = Array.isArray(loaded.scratchpad)
      ? loaded.scratchpad.map((item) => ({ ...item }))
      : [];
  }

  async function loadThreadIntoView(threadId: string): Promise<void> {
    threadReadError.value = null;
    threadActionError.value = null;

    try {
      const loaded = await threadRepo.loadThread(threadId);
      if (disposed) return;

      if (loaded.status === 'ok') {
        activeThread.value = loaded.thread;
        threadsIndex.activeThreadId = loaded.thread.id;
        return;
      }

      // 404 for an indexed thread: isolate to thread-level error without overwriting anything.
      threadReadError.value = `目标对话文件缺失（${threadId}），请选择其他对话或新建对话。`;
    } catch (err) {
      if (disposed) return;
      threadReadError.value = err instanceof Error ? err.message : String(err);
    }
  }

  async function loadFromCurrentStorage(): Promise<void> {
    isLoading.value = true;
    coreReadError.value = null;
    threadReadError.value = null;
    threadActionError.value = null;

    try {
      const loadedConfig = await threadRepo.loadConfig();
      if (disposed) return;

      const loadedIndex = await threadRepo.loadThreadsIndex();
      if (disposed) return;

      applyConfigDocument(loadedConfig);

      if (loadedIndex && loadedIndex.threads.length > 0) {
        threadsIndex.threads = loadedIndex.threads.map((t) => ({ ...t }));
        const targetId = loadedIndex.activeThreadId ?? loadedIndex.threads[0].id;
        threadsIndex.activeThreadId = targetId;

        if (targetId) {
          await loadThreadIntoView(targetId);
          if (disposed) return;
        }
      } else {
        const fresh = createDefaultThread();
        activeThread.value = fresh;
        threadsIndex.threads = [];
        syncActiveThreadSummaryInMemory();
      }
    } catch (err) {
      if (disposed) return;
      // Core config or index read error: enter read-only error mode, zero default overwrite, zero writes.
      coreReadError.value = err instanceof Error ? err.message : String(err);
    } finally {
      if (!disposed) {
        refreshHostPresets();
        presetSync.subscribe(() => {
          if (!disposed) {
            refreshHostPresets();
          }
        });
        isLoading.value = false;
      }
    }
  }

  async function initialize(): Promise<void> {
    if (disposed) return;
    if (initPromise) {
      return initPromise;
    }

    initPromise = loadFromCurrentStorage().finally(() => {
      initPromise = null;
    });

    return initPromise;
  }

  async function retryCoreLoad(): Promise<void> {
    if (disposed) return;
    await initialize();
  }

  async function retryActiveThreadLoad(): Promise<void> {
    if (!canMutate()) return;
    const targetId = threadsIndex.activeThreadId ?? activeThread.value.id;
    if (!targetId) return;
    await loadThreadIntoView(targetId);
  }

  async function flushSaves() {
    return persistenceQueue.flushAll();
  }

  function setLayoutMode(mode: WorkbenchLayoutMode): void {
    layoutMode.value = mode;
    updateHostWorkbenchSettings({ layoutMode: mode });
  }

  function setPresetSourceMode(mode: PresetSourceMode): void {
    if (!canMutate()) return;
    config.presetSourceMode = mode;
    if (mode === 'named' && !config.selectedNamedPreset) {
      config.selectedNamedPreset = loadedPresetName.value || availablePresets.value[0] || '';
    }
    refreshHostPresets();
    void enqueueConfigSave();
  }

  function setSelectedNamedPreset(name: string): void {
    if (!canMutate()) return;
    config.selectedNamedPreset = name;
    refreshHostPresets();
    void enqueueConfigSave();
  }

  function ensureActiveLensProfile(): PresetLensProfile | null {
    const key = resolvedPresetName.value;
    if (!key) return null;
    if (!config.presetProfiles[key]) {
      config.presetProfiles[key] = {
        presetName: key,
        selectedPromptIds: [],
        updatedAt: Date.now(),
      };
    }
    return config.presetProfiles[key];
  }

  function togglePresetPrompt(promptId: string): void {
    if (!canMutate()) return;
    const profile = ensureActiveLensProfile();
    if (!profile) return;

    const current = new Set(profile.selectedPromptIds);
    if (current.has(promptId)) {
      current.delete(promptId);
    } else {
      current.add(promptId);
    }

    profile.selectedPromptIds = Array.from(current);
    profile.updatedAt = Date.now();
    void enqueueConfigSave();
  }

  function selectEnabledPresetPrompts(): void {
    if (!canMutate()) return;
    const profile = ensureActiveLensProfile();
    if (!profile) return;
    profile.selectedPromptIds = getEnabledNonPlaceholderPromptIds(presetSnapshot.value);
    profile.updatedAt = Date.now();
    void enqueueConfigSave();
  }

  function clearSelectedPresetPrompts(): void {
    if (!canMutate()) return;
    const profile = ensureActiveLensProfile();
    if (!profile) return;
    profile.selectedPromptIds = [];
    profile.updatedAt = Date.now();
    void enqueueConfigSave();
  }

  // --- Prompt Packs CRUD ---

  function togglePackEnabled(packId: string): void {
    if (!canMutate()) return;
    const pack = config.promptPacks.find((p) => p.id === packId);
    if (!pack) return;
    pack.enabled = !pack.enabled;
    pack.updatedAt = Date.now();
    void enqueueConfigSave();
  }

  function createPromptPack(partial?: Partial<PromptPack>): PromptPack | null {
    if (!canMutate()) return null;
    const maxOrder = config.promptPacks.reduce((max, p) => Math.max(max, p.order), 0);
    const pack: PromptPack = {
      id: createId('pack'),
      name: partial?.name?.trim() || '新建提示词积木',
      category: partial?.category?.trim() || '自定义',
      description: partial?.description ?? '',
      enabled: partial?.enabled ?? true,
      order: partial?.order ?? maxOrder + 10,
      role: partial?.role ?? 'system',
      placement: partial?.placement ?? 'before_history',
      content: partial?.content ?? '',
      quickPrompts: partial?.quickPrompts ? partial.quickPrompts.map((q) => ({ ...q })) : [],
      builtin: false,
      updatedAt: Date.now(),
    };
    config.promptPacks.push(pack);
    void enqueueConfigSave();
    return pack;
  }

  function savePromptPack(updated: PromptPack): void {
    if (!canMutate()) return;
    const idx = config.promptPacks.findIndex((p) => p.id === updated.id);
    const cloned: PromptPack = {
      ...updated,
      name: updated.name.trim() || '未命名积木',
      category: updated.category.trim() || '自定义',
      order: Number.isFinite(updated.order) ? updated.order : 100,
      quickPrompts: updated.quickPrompts.map((q) => ({
        id: q.id || createId('qp'),
        label: q.label.trim(),
        prompt: q.prompt,
        action: q.action === 'send' ? 'send' : 'fill',
      })),
      updatedAt: Date.now(),
    };

    if (idx >= 0) {
      config.promptPacks.splice(idx, 1, cloned);
    } else {
      config.promptPacks.push(cloned);
    }
    void enqueueConfigSave();
  }

  function resetBuiltinPack(packId: string): boolean {
    if (!canMutate()) return false;
    const template = getBuiltinPromptPackById(packId);
    if (!template) return false;
    const idx = config.promptPacks.findIndex((p) => p.id === packId);
    if (idx >= 0) {
      config.promptPacks.splice(idx, 1, template);
    } else {
      config.promptPacks.push(template);
    }
    void enqueueConfigSave();
    return true;
  }

  function duplicatePromptPack(packId: string): PromptPack | null {
    if (!canMutate()) return null;
    const source = config.promptPacks.find((p) => p.id === packId);
    if (!source) return null;
    return createPromptPack({
      ...source,
      name: `${source.name} (副本)`,
      builtin: false,
      quickPrompts: source.quickPrompts.map((q) => ({ ...q, id: createId('qp') })),
    });
  }

  function deletePromptPack(packId: string): void {
    if (!canMutate()) return;
    const idx = config.promptPacks.findIndex((p) => p.id === packId);
    if (idx < 0) return;
    config.promptPacks.splice(idx, 1);
    void enqueueConfigSave();
  }

  function movePromptPackOrder(packId: string, direction: 'up' | 'down'): void {
    if (!canMutate()) return;
    const sorted = [...config.promptPacks].sort((a, b) => a.order - b.order);
    const idx = sorted.findIndex((p) => p.id === packId);
    if (idx < 0) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= sorted.length) return;

    const current = sorted[idx];
    const neighbor = sorted[targetIdx];
    const currentOrder = current.order;
    current.order = neighbor.order;
    neighbor.order = currentOrder;
    if (current.order === neighbor.order) {
      current.order = direction === 'up' ? neighbor.order - 1 : neighbor.order + 1;
    }
    current.updatedAt = Date.now();
    neighbor.updatedAt = Date.now();
    void enqueueConfigSave();
  }

  function exportSinglePack(packId: string): string | null {
    const pack = config.promptPacks.find((p) => p.id === packId);
    if (!pack) return null;
    return exportSinglePromptPackJson(pack);
  }

  function exportAllPacks(): string {
    return exportPromptPackLibraryJson(config.promptPacks);
  }

  function importPromptPacksFromJson(
    jsonText: string,
  ): { ok: true; importedCount: number } | { ok: false; errors: string[] } {
    if (!canMutate()) {
      return { ok: false, errors: ['工作台处于只读错误态，禁止导入修改。'] };
    }
    const parsed = parseImportedPromptPacksJson(jsonText);
    if (!parsed.ok) {
      return parsed;
    }

    const existingIds = new Set(config.promptPacks.map((p) => p.id));
    for (const incoming of parsed.packs) {
      const normalizedPack: PromptPack = {
        ...incoming,
        id: existingIds.has(incoming.id) ? createId('pack') : incoming.id,
        builtin: false,
        quickPrompts: incoming.quickPrompts.map((q) => ({
          ...q,
          id: q.id || createId('qp'),
        })),
        updatedAt: Date.now(),
      };
      existingIds.add(normalizedPack.id);
      config.promptPacks.push(normalizedPack);
    }

    void enqueueConfigSave();
    return { ok: true, importedCount: parsed.packs.length };
  }

  // --- Threads & Bound Generation ---

  function createBoundTargetForActiveThread(): BoundGenerationTarget {
    const boundStorage = storage;
    const boundQueue = persistenceQueue;
    const boundThread = activeThread.value;
    let boundIndexCache = snapshotThreadsIndex();

    return {
      thread: boundThread,
      storage: boundStorage,
      persistenceQueue: boundQueue,
      buildBoundIndexSnapshot(settledThread: ThreadDocument): ThreadsIndexDocument {
        // Update originating storage's index summary without altering activeThreadId if view moved on.
        const baseIndex = boundStorage === storage ? snapshotThreadsIndex() : boundIndexCache;
        const updated = upsertSummaryInIndex(baseIndex, settledThread);
        boundIndexCache = updated;
        if (boundStorage === storage) {
          threadsIndex.threads = updated.threads.map((t) => ({ ...t }));
        }
        return updated;
      },
    };
  }

  async function createThread(title = '新写卡对话'): Promise<void> {
    if (!canMutate()) return;
    await generationRunner.stopAndWait();
    await persistenceQueue.flushAll();

    threadReadError.value = null;
    threadActionError.value = null;

    const fresh = createDefaultThread();
    fresh.title = title.trim() || '新写卡对话';
    activeThread.value = fresh;
    draftInput.value = '';
    await enqueueActiveThreadSave(true);
  }

  async function selectThread(threadId: string): Promise<void> {
    if (!canMutate()) return;
    if (threadId === activeThread.value.id && threadReadError.value === null) return;

    await generationRunner.stopAndWait();
    await persistenceQueue.flushAll();

    threadActionError.value = null;

    try {
      const loaded = await threadRepo.loadThread(threadId);
      if (disposed) return;

      if (loaded.status === 'missing') {
        threadActionError.value = `无法切换：对话文件不存在（${threadId}），已保留当前对话。`;
        return;
      }

      threadReadError.value = null;
      activeThread.value = loaded.thread;
      threadsIndex.activeThreadId = loaded.thread.id;
      await persistenceQueue.enqueue(THREADS_INDEX_FILE_NAME, snapshotThreadsIndex(), { immediate: true });
    } catch (err) {
      if (disposed) return;
      const reason = err instanceof Error ? err.message : String(err);
      threadActionError.value = `切换对话失败（${reason}），已保留当前对话。`;
    }
  }

  function renameThread(threadId: string, newTitle: string): void {
    if (!canMutate()) return;
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    if (activeThread.value.id === threadId) {
      activeThread.value.title = trimmed;
      activeThread.value.updatedAt = Date.now();
    }
    const summary = threadsIndex.threads.find((t) => t.id === threadId);
    if (summary) {
      summary.title = trimmed;
      summary.updatedAt = Date.now();
    }
    void enqueueActiveThreadSave();
  }

  async function deleteThread(threadId: string): Promise<void> {
    if (!canMutate()) return;
    if (generatingThreadId.value === threadId) {
      await generationRunner.stopAndWait();
    }
    await persistenceQueue.flushAll();

    threadActionError.value = null;
    try {
      await threadRepo.deleteThreadFile(threadId);
      persistenceQueue.clearKey(getThreadFileName(threadId));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      threadActionError.value = `删除对话文件失败：${reason}`;
      return;
    }

    threadsIndex.threads = threadsIndex.threads.filter((t) => t.id !== threadId);

    if (activeThread.value.id === threadId || threadsIndex.activeThreadId === threadId) {
      threadReadError.value = null;
      if (threadsIndex.threads.length > 0) {
        const nextId = threadsIndex.threads[0].id;
        threadsIndex.activeThreadId = nextId;
        await persistenceQueue.enqueue(THREADS_INDEX_FILE_NAME, snapshotThreadsIndex(), { immediate: true });
        await loadThreadIntoView(nextId);
      } else {
        const fresh = createDefaultThread();
        activeThread.value = fresh;
        await enqueueActiveThreadSave(true);
      }
    } else {
      await persistenceQueue.enqueue(THREADS_INDEX_FILE_NAME, snapshotThreadsIndex(), { immediate: true });
    }
  }

  function checkPreSendGuards(): string | null {
    if (!canMutate()) {
      return '工作台处于只读错误态，请先重试加载配置。';
    }
    if (threadReadError.value !== null) {
      return '当前对话加载失败，请先重试加载、切换对话或新建对话。';
    }
    if (generationRunner.isRunning()) {
      return '已有生成任务正在进行中。';
    }

    // Refresh host capability & read-only preset snapshot fresh before every assembly.
    refreshHostPresets();

    if (!generationAvailable.value) {
      return generationUnavailableReason.value ?? '当前连接不支持 Chat Completion 生成。';
    }

    if (config.presetSourceMode === 'named' && missingNamedPreset.value) {
      return `指定的预设「${missingNamedPreset.value}」不存在，无法组装提示词。请重新选择预设或切换为跟随当前预设。`;
    }

    return null;
  }

  async function sendUserMessage(rawText?: string): Promise<void> {
    const text = (rawText !== undefined ? rawText : draftInput.value).trim();
    if (!text) return;

    threadActionError.value = null;
    const guardError = checkPreSendGuards();
    if (guardError) {
      threadActionError.value = guardError;
      return;
    }

    const historyBeforeTurn = activeThread.value.messages.map((m) => ({ ...m }));
    const assembled = assembleOrderedPrompts({
      presetSnapshot: presetSnapshot.value,
      lensProfile: activeLensProfile.value,
      promptPacks: config.promptPacks,
      threadHistory: historyBeforeTurn,
      currentUserInput: text,
    });

    if (assembled.orderedPrompts.length === 0) {
      threadActionError.value = '组装后的提示词为空，请先输入内容或启用提示词积木。';
      return;
    }

    if (
      activeThread.value.messages.length === 0 &&
      (activeThread.value.title === '新写卡对话' || !activeThread.value.title.trim())
    ) {
      activeThread.value.title = deriveThreadTitle(text);
    }

    const userMessage: WorkbenchMessage = {
      id: createId('msg'),
      role: 'user',
      content: text,
      createdAt: Date.now(),
      status: 'done',
    };

    const assistantMessage = reactive<WorkbenchMessage>({
      id: createId('msg'),
      role: 'assistant',
      content: '',
      reasoning: '',
      createdAt: Date.now(),
      status: 'streaming',
    });

    if (rawText === undefined) {
      draftInput.value = '';
    }

    const target = createBoundTargetForActiveThread();
    await generationRunner.startSend({
      target,
      userMessage,
      assistantMessage,
      orderedPrompts: assembled.orderedPrompts,
    });
  }

  async function regenerateAssistantMessage(messageId: string): Promise<void> {
    threadActionError.value = null;
    const guardError = checkPreSendGuards();
    if (guardError) {
      threadActionError.value = guardError;
      return;
    }

    const idx = activeThread.value.messages.findIndex((m) => m.id === messageId);
    if (idx < 0) return;

    const targetMsg = activeThread.value.messages[idx];
    if (targetMsg.role !== 'assistant') return;

    const preceding = idx > 0 ? activeThread.value.messages[idx - 1] : null;
    let historyBeforeTurn: WorkbenchMessage[];
    let currentUserInput = '';

    if (preceding && preceding.role === 'user') {
      historyBeforeTurn = activeThread.value.messages.slice(0, idx - 1).map((m) => ({ ...m }));
      currentUserInput = preceding.content;
    } else {
      historyBeforeTurn = activeThread.value.messages.slice(0, idx).map((m) => ({ ...m }));
    }

    const assembled = assembleOrderedPrompts({
      presetSnapshot: presetSnapshot.value,
      lensProfile: activeLensProfile.value,
      promptPacks: config.promptPacks,
      threadHistory: historyBeforeTurn,
      currentUserInput,
    });

    if (assembled.orderedPrompts.length === 0) {
      threadActionError.value = '组装后的提示词为空，无法重新生成。';
      return;
    }

    const target = createBoundTargetForActiveThread();
    await generationRunner.startRegenerate({
      target,
      assistantMessage: targetMsg,
      orderedPrompts: assembled.orderedPrompts,
    });
  }

  function stopActiveGeneration(): void {
    generationRunner.stop();
  }

  async function stopActiveGenerationAndWait(): Promise<void> {
    await generationRunner.stopAndWait();
  }

  function editMessage(messageId: string, newContent: string): void {
    if (!canMutate() || threadReadError.value !== null) return;
    const msg = activeThread.value.messages.find((m) => m.id === messageId);
    if (!msg) return;
    msg.content = newContent;
    if (msg.status === 'error') {
      msg.status = 'done';
    }
    msg.errorMessage = undefined;
    activeThread.value.updatedAt = Date.now();
    void enqueueActiveThreadSave();
  }

  function deleteMessage(messageId: string): void {
    if (!canMutate() || threadReadError.value !== null) return;
    const idx = activeThread.value.messages.findIndex((m) => m.id === messageId);
    if (idx < 0) return;
    activeThread.value.messages.splice(idx, 1);
    activeThread.value.updatedAt = Date.now();
    void enqueueActiveThreadSave();
  }

  // --- Scratchpad ---

  function pinMessageToScratchpad(message: WorkbenchMessage, customTitle?: string): ScratchpadItem | null {
    if (!canMutate()) return null;
    const fallbackTitle = deriveThreadTitle(message.content);
    const item: ScratchpadItem = {
      id: createId('note'),
      title: customTitle?.trim() || `摘录：${fallbackTitle}`,
      content: message.content,
      sourceThreadId: activeThread.value.id,
      updatedAt: Date.now(),
    };
    config.scratchpad.unshift(item);
    void enqueueConfigSave();
    return item;
  }

  function createScratchpadItem(title = '新建草稿', content = ''): ScratchpadItem | null {
    if (!canMutate()) return null;
    const item: ScratchpadItem = {
      id: createId('note'),
      title: title.trim() || '新建草稿',
      content,
      updatedAt: Date.now(),
    };
    config.scratchpad.unshift(item);
    void enqueueConfigSave();
    return item;
  }

  function updateScratchpadItem(
    id: string,
    patch: Partial<Pick<ScratchpadItem, 'title' | 'content'>>,
  ): void {
    if (!canMutate()) return;
    const item = config.scratchpad.find((n) => n.id === id);
    if (!item) return;
    if (typeof patch.title === 'string') {
      item.title = patch.title;
    }
    if (typeof patch.content === 'string') {
      item.content = patch.content;
    }
    item.updatedAt = Date.now();
    void enqueueConfigSave();
  }

  function deleteScratchpadItem(id: string): void {
    if (!canMutate()) return;
    const idx = config.scratchpad.findIndex((n) => n.id === id);
    if (idx < 0) return;
    config.scratchpad.splice(idx, 1);
    void enqueueConfigSave();
  }

  // --- Unified Backup / Merge-Restore / Storage Switch ---

  async function exportFullBackupJson(): Promise<string> {
    if (!canMutate()) {
      throw new Error('工作台处于只读错误态，无法导出完整备份。');
    }
    await generationRunner.stopAndWait();
    const bundle = await transferService.buildExportBundle(
      storage,
      persistenceQueue,
      snapshotConfig(),
    );
    return bundle.json;
  }

  async function importFullBackupJson(
    jsonText: string,
  ): Promise<{ ok: true; threadCount: number } | { ok: false; errors: string[] }> {
    if (!canMutate()) {
      return { ok: false, errors: ['工作台处于只读错误态，无法执行合并恢复。'] };
    }

    await generationRunner.stopAndWait();
    const outcome = await transferService.restoreBackupJson(storage, jsonText, persistenceQueue);
    if (!outcome.ok) {
      return outcome;
    }

    await loadFromCurrentStorage();
    return { ok: true, threadCount: outcome.merged.threads.length };
  }

  async function switchStorageMode(nextMode: StorageMode, migrateCurrentData = false): Promise<void> {
    if (disposed || nextMode === storageMode.value) return;

    await generationRunner.stopAndWait();

    if (coreReadError.value === null) {
      const flushResult = await persistenceQueue.flushAll();
      if (!flushResult.ok) {
        const detail = flushResult.errors.map((e) => `${e.fileName}: ${e.message}`).join('；');
        throw new Error(`源存储落盘失败，已中止切换：${detail}`);
      }
    } else if (migrateCurrentData) {
      throw new Error('当前源存储处于读取错误状态，无法执行迁移；请取消勾选迁移或先修复源存储。');
    }

    const candidateStorage = storageFactory(nextMode);
    try {
      await transferService.verifyStorageReadable(candidateStorage);

      if (migrateCurrentData) {
        await transferService.migrateStorage(
          storage,
          candidateStorage,
          persistenceQueue,
          snapshotConfig(),
        );
      }
    } catch (err) {
      candidateStorage.dispose?.();
      throw err;
    }

    // All verification and optional merge-writes succeeded: now commit swap.
    const previousStorage = storage;
    const previousQueue = persistenceQueue;

    unsubscribeQueue();
    previousQueue.close();
    previousStorage.dispose?.();

    storage = candidateStorage;
    persistenceQueue = new PersistenceQueue(storage);
    threadRepo = new ThreadRepository(storage);
    unsubscribeQueue = persistenceQueue.subscribe((snap) => {
      saveStatus.value = snap.status;
      lastSaveError.value = snap.lastError;
    });

    storageMode.value = nextMode;
    config.storageMode = nextMode;
    writeLocalStorageMode(nextMode, storagePrefDeps);

    await loadFromCurrentStorage();
  }

  /**
   * Closed-loop disposal order (ACTIVE_PHASE_SPEC v2 section 2.2):
   * 1. Mark disposed synchronously
   * 2. Wait for in-flight init to exit
   * 3. Remove host event listeners
   * 4. Stop active generation and wait for settlement
   * 5. Flush persistence queue (surface visible error if flush fails)
   * 6. Close queue and dispose storage (zero subsequent reads/writes)
   */
  async function dispose(): Promise<void> {
    if (disposed) return;
    disposed = true;

    if (initPromise) {
      try {
        await initPromise;
      } catch {
        // Init failure handled inside loadFromCurrentStorage.
      }
    }

    presetSync.dispose();
    await generationRunner.stopAndWait();

    const flushResult = await persistenceQueue.flushAll();
    if (!flushResult.ok) {
      const detail = flushResult.errors.map((e) => `${e.fileName}: ${e.message}`).join('；');
      notifyHost('error', `关闭工作台时部分保存失败：${detail}`);
    }

    unsubscribeQueue();
    unsubscribeRunner();
    generationRunner.clearListeners();
    persistenceQueue.close();
    storage.dispose?.();
  }

  return {
    // View state
    isLoading,
    coreReadError,
    isCoreReadOnly,
    threadReadError,
    threadActionError,
    saveStatus,
    lastSaveError,
    layoutMode,
    storageMode,
    generationAvailable,
    generationUnavailableReason,
    presetReaderAvailable,
    availablePresets,
    loadedPresetName,
    presetSnapshot,
    missingNamedPreset,
    config,
    threadsIndex,
    activeThread,
    draftInput,
    isGenerating,
    generatingThreadId,

    // Computed
    resolvedPresetName,
    classifiedPreset,
    activeLensProfile,
    selectedPresetPromptIds,
    retainedPresetEntryCount,
    enabledPacks,
    activeQuickPrompts,
    assembledPreview,

    // Actions
    initialize,
    retryCoreLoad,
    retryActiveThreadLoad,
    flushSaves,
    dispose,
    setLayoutMode,
    refreshHostPresets,
    setPresetSourceMode,
    setSelectedNamedPreset,
    togglePresetPrompt,
    selectEnabledPresetPrompts,
    clearSelectedPresetPrompts,
    togglePackEnabled,
    createPromptPack,
    savePromptPack,
    resetBuiltinPack,
    duplicatePromptPack,
    deletePromptPack,
    movePromptPackOrder,
    exportSinglePack,
    exportAllPacks,
    importPromptPacksFromJson,
    createThread,
    selectThread,
    renameThread,
    deleteThread,
    sendUserMessage,
    regenerateAssistantMessage,
    stopActiveGeneration,
    stopActiveGenerationAndWait,
    editMessage,
    deleteMessage,
    pinMessageToScratchpad,
    createScratchpadItem,
    updateScratchpadItem,
    deleteScratchpadItem,
    exportFullBackupJson,
    importFullBackupJson,
    switchStorageMode,
  };
}

export type WorkbenchStore = ReturnType<typeof createWorkbenchStore>;
