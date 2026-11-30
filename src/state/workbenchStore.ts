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
  exportWorkbenchBackupJson,
  parseImportedPromptPacksJson,
  parseWorkbenchBackupJson,
} from '@/domain/packTransfer';
import {
  classifyPresetPrompts,
  getEnabledNonPlaceholderPromptIds,
} from '@/domain/presetLens';
import { assembleOrderedPrompts } from '@/domain/promptAssembler';
import {
  getHostWorkbenchSettings,
  notifyHost,
  updateHostWorkbenchSettings,
} from '@/services/hostContext';
import {
  CONFIG_FILE_NAME,
  createStorageProvider,
  getThreadFileName,
  THREADS_INDEX_FILE_NAME,
  type WorkbenchStorageProvider,
} from '@/services/storage';
import {
  defaultTavernHelperBridge,
  type TavernHelperBridge,
} from '@/services/tavernHelperBridge';

export interface ActiveQuickPromptChip extends QuickPromptCapsule {
  packId: string;
  packName: string;
}

function createId(prefix: string): string {
  const token = typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${token}`;
}

function createDefaultConfig(storageMode: StorageMode): WorkbenchConfigDocument {
  return {
    schemaVersion: 1,
    storageMode,
    presetSourceMode: 'in_use',
    selectedNamedPreset: '',
    presetProfiles: {},
    promptPacks: createBuiltinPromptPacks(),
    scratchpad: [],
  };
}

function createDefaultThread(): ThreadDocument {
  const now = Date.now();
  return {
    schemaVersion: 1,
    id: createId('th'),
    title: '新写卡对话',
    updatedAt: now,
    messages: [],
  };
}

function deriveThreadTitle(text: string): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (!singleLine) return '新写卡对话';
  return singleLine.length > 24 ? `${singleLine.slice(0, 24)}…` : singleLine;
}

export interface WorkbenchStoreDeps {
  bridge?: TavernHelperBridge;
  storageFactory?: (mode: StorageMode) => WorkbenchStorageProvider;
}

export function createWorkbenchStore(deps: WorkbenchStoreDeps = {}) {
  const bridge = deps.bridge ?? defaultTavernHelperBridge;
  const storageFactory = deps.storageFactory ?? createStorageProvider;

  const hostSettings = getHostWorkbenchSettings();
  let storage: WorkbenchStorageProvider = storageFactory(hostSettings.storageMode);

  const isLoading = ref(true);
  const loadError = ref<string | null>(null);
  const saveStatus = ref<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const lastSaveError = ref<string | null>(null);

  const layoutMode = ref<WorkbenchLayoutMode>(hostSettings.layoutMode);
  const tavernHelperAvailable = ref<boolean>(bridge.isAvailable());
  const availablePresets = ref<string[]>([]);
  const loadedPresetName = ref<string>('');
  const presetSnapshot = ref<PresetSnapshot | null>(null);

  const config = reactive<WorkbenchConfigDocument>(createDefaultConfig(hostSettings.storageMode));
  const threadsIndex = reactive<ThreadsIndexDocument>({
    schemaVersion: 1,
    activeThreadId: null,
    threads: [],
  });
  const activeThread = ref<ThreadDocument>(createDefaultThread());
  const draftInput = ref('');

  const isGenerating = ref(false);
  const activeGenerationId = ref<string | null>(null);
  let stopRequestedForId: string | null = null;

  let configSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let threadSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let dirtyConfig = false;
  let dirtyThread = false;
  let disposed = false;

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

  function snapshotConfig(): WorkbenchConfigDocument {
    return {
      schemaVersion: 1,
      storageMode: config.storageMode,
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

  function snapshotActiveThread(): ThreadDocument {
    return {
      schemaVersion: 1,
      id: activeThread.value.id,
      title: activeThread.value.title,
      updatedAt: activeThread.value.updatedAt,
      messages: activeThread.value.messages.map((msg) => ({ ...msg })),
    };
  }

  function syncActiveThreadSummary(): void {
    const current = activeThread.value;
    const summary: ThreadSummary = {
      id: current.id,
      title: current.title,
      updatedAt: current.updatedAt,
      messageCount: current.messages.length,
    };

    const existingIdx = threadsIndex.threads.findIndex((t) => t.id === current.id);
    if (existingIdx >= 0) {
      threadsIndex.threads.splice(existingIdx, 1, summary);
    } else {
      threadsIndex.threads.unshift(summary);
    }

    threadsIndex.threads.sort((a, b) => b.updatedAt - a.updatedAt);
    threadsIndex.activeThreadId = current.id;
  }

  async function persistConfigNow(): Promise<void> {
    if (configSaveTimer !== null) {
      clearTimeout(configSaveTimer);
      configSaveTimer = null;
    }
    dirtyConfig = false;
    saveStatus.value = 'saving';
    lastSaveError.value = null;

    try {
      await storage.saveJson(CONFIG_FILE_NAME, snapshotConfig());
      saveStatus.value = 'saved';
    } catch (err) {
      saveStatus.value = 'error';
      lastSaveError.value = err instanceof Error ? err.message : String(err);
    }
  }

  async function persistThreadNow(): Promise<void> {
    if (threadSaveTimer !== null) {
      clearTimeout(threadSaveTimer);
      threadSaveTimer = null;
    }
    dirtyThread = false;
    syncActiveThreadSummary();
    saveStatus.value = 'saving';
    lastSaveError.value = null;

    try {
      const threadSnap = snapshotActiveThread();
      await storage.saveJson(getThreadFileName(threadSnap.id), threadSnap);
      await storage.saveJson(THREADS_INDEX_FILE_NAME, snapshotThreadsIndex());
      saveStatus.value = 'saved';
    } catch (err) {
      saveStatus.value = 'error';
      lastSaveError.value = err instanceof Error ? err.message : String(err);
    }
  }

  function scheduleConfigSave(): void {
    if (disposed) return;
    dirtyConfig = true;
    if (configSaveTimer !== null) {
      clearTimeout(configSaveTimer);
    }
    configSaveTimer = setTimeout(() => {
      configSaveTimer = null;
      void persistConfigNow();
    }, 350);
  }

  function scheduleThreadSave(): void {
    if (disposed) return;
    dirtyThread = true;
    syncActiveThreadSummary();
    if (threadSaveTimer !== null) {
      clearTimeout(threadSaveTimer);
    }
    threadSaveTimer = setTimeout(() => {
      threadSaveTimer = null;
      void persistThreadNow();
    }, 350);
  }

  async function flushSaves(): Promise<void> {
    const tasks: Promise<void>[] = [];
    if (dirtyConfig || configSaveTimer !== null) {
      tasks.push(persistConfigNow());
    }
    if (dirtyThread || threadSaveTimer !== null) {
      tasks.push(persistThreadNow());
    }
    await Promise.all(tasks);
  }

  function refreshHostPresets(): void {
    tavernHelperAvailable.value = bridge.isAvailable();
    if (!tavernHelperAvailable.value) {
      availablePresets.value = [];
      loadedPresetName.value = '';
      presetSnapshot.value = null;
      return;
    }

    availablePresets.value = bridge.getPresetNames();
    loadedPresetName.value = bridge.getLoadedPresetName();

    if (
      config.presetSourceMode === 'named' &&
      !config.selectedNamedPreset &&
      availablePresets.value.length > 0
    ) {
      config.selectedNamedPreset = loadedPresetName.value || availablePresets.value[0];
    }

    presetSnapshot.value = bridge.getReadOnlyPresetSnapshot(
      config.presetSourceMode,
      config.selectedNamedPreset,
    );
  }

  function applyConfigDocument(loaded: WorkbenchConfigDocument | null): void {
    const fallback = createDefaultConfig(storage.mode);
    if (!loaded) {
      Object.assign(config, fallback);
      return;
    }

    config.schemaVersion = 1;
    config.storageMode = storage.mode;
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

  async function initialize(): Promise<void> {
    isLoading.value = true;
    loadError.value = null;

    try {
      const loadedConfig = await storage.loadJson<WorkbenchConfigDocument>(CONFIG_FILE_NAME);
      applyConfigDocument(loadedConfig);

      const loadedIndex = await storage.loadJson<ThreadsIndexDocument>(THREADS_INDEX_FILE_NAME);
      if (loadedIndex && Array.isArray(loadedIndex.threads) && loadedIndex.threads.length > 0) {
        threadsIndex.threads = loadedIndex.threads.map((t) => ({ ...t }));
        threadsIndex.activeThreadId = loadedIndex.activeThreadId ?? loadedIndex.threads[0].id;

        const targetId = threadsIndex.activeThreadId;
        const loadedThread = targetId
          ? await storage.loadJson<ThreadDocument>(getThreadFileName(targetId))
          : null;

        if (loadedThread && Array.isArray(loadedThread.messages)) {
          activeThread.value = {
            schemaVersion: 1,
            id: loadedThread.id,
            title: loadedThread.title || '写卡对话',
            updatedAt: loadedThread.updatedAt || Date.now(),
            messages: loadedThread.messages.map((m) => ({
              ...m,
              status: m.status === 'streaming' ? 'stopped' : m.status,
            })),
          };
        } else {
          const fresh = createDefaultThread();
          activeThread.value = fresh;
          syncActiveThreadSummary();
        }
      } else {
        const fresh = createDefaultThread();
        activeThread.value = fresh;
        threadsIndex.threads = [];
        syncActiveThreadSummary();
      }
    } catch (err) {
      loadError.value = err instanceof Error ? err.message : String(err);
      applyConfigDocument(null);
      const fresh = createDefaultThread();
      activeThread.value = fresh;
      threadsIndex.threads = [];
      syncActiveThreadSummary();
    } finally {
      refreshHostPresets();
      isLoading.value = false;
    }
  }

  function setLayoutMode(mode: WorkbenchLayoutMode): void {
    layoutMode.value = mode;
    updateHostWorkbenchSettings({ layoutMode: mode });
  }

  function setPresetSourceMode(mode: PresetSourceMode): void {
    config.presetSourceMode = mode;
    if (mode === 'named' && !config.selectedNamedPreset) {
      config.selectedNamedPreset = loadedPresetName.value || availablePresets.value[0] || '';
    }
    refreshHostPresets();
    scheduleConfigSave();
  }

  function setSelectedNamedPreset(name: string): void {
    config.selectedNamedPreset = name;
    refreshHostPresets();
    scheduleConfigSave();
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
    scheduleConfigSave();
  }

  function selectEnabledPresetPrompts(): void {
    const profile = ensureActiveLensProfile();
    if (!profile) return;
    profile.selectedPromptIds = getEnabledNonPlaceholderPromptIds(presetSnapshot.value);
    profile.updatedAt = Date.now();
    scheduleConfigSave();
  }

  function clearSelectedPresetPrompts(): void {
    const profile = ensureActiveLensProfile();
    if (!profile) return;
    profile.selectedPromptIds = [];
    profile.updatedAt = Date.now();
    scheduleConfigSave();
  }

  // --- Prompt Packs CRUD ---

  function togglePackEnabled(packId: string): void {
    const pack = config.promptPacks.find((p) => p.id === packId);
    if (!pack) return;
    pack.enabled = !pack.enabled;
    pack.updatedAt = Date.now();
    scheduleConfigSave();
  }

  function createPromptPack(partial?: Partial<PromptPack>): PromptPack {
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
    scheduleConfigSave();
    return pack;
  }

  function savePromptPack(updated: PromptPack): void {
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
    scheduleConfigSave();
  }

  function resetBuiltinPack(packId: string): boolean {
    const template = getBuiltinPromptPackById(packId);
    if (!template) return false;
    const idx = config.promptPacks.findIndex((p) => p.id === packId);
    if (idx >= 0) {
      config.promptPacks.splice(idx, 1, template);
    } else {
      config.promptPacks.push(template);
    }
    scheduleConfigSave();
    return true;
  }

  function duplicatePromptPack(packId: string): PromptPack | null {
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
    const idx = config.promptPacks.findIndex((p) => p.id === packId);
    if (idx < 0) return;
    config.promptPacks.splice(idx, 1);
    scheduleConfigSave();
  }

  function movePromptPackOrder(packId: string, direction: 'up' | 'down'): void {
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
    scheduleConfigSave();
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

    scheduleConfigSave();
    return { ok: true, importedCount: parsed.packs.length };
  }

  // --- Threads & Streaming Chat ---

  async function createThread(title = '新写卡对话'): Promise<void> {
    if (isGenerating.value) {
      await stopActiveGeneration();
    }
    await flushSaves();

    const fresh = createDefaultThread();
    fresh.title = title.trim() || '新写卡对话';
    activeThread.value = fresh;
    draftInput.value = '';
    syncActiveThreadSummary();
    await persistThreadNow();
  }

  async function selectThread(threadId: string): Promise<void> {
    if (threadId === activeThread.value.id) return;
    if (isGenerating.value) {
      await stopActiveGeneration();
    }
    await flushSaves();

    const loaded = await storage.loadJson<ThreadDocument>(getThreadFileName(threadId));
    if (loaded && Array.isArray(loaded.messages)) {
      activeThread.value = {
        schemaVersion: 1,
        id: loaded.id,
        title: loaded.title || '写卡对话',
        updatedAt: loaded.updatedAt || Date.now(),
        messages: loaded.messages.map((m) => ({
          ...m,
          status: m.status === 'streaming' ? 'stopped' : m.status,
        })),
      };
      threadsIndex.activeThreadId = loaded.id;
      await storage.saveJson(THREADS_INDEX_FILE_NAME, snapshotThreadsIndex());
    } else {
      notifyHost('warning', '目标对话文件不存在，已保留当前对话。');
    }
  }

  function renameThread(threadId: string, newTitle: string): void {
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
    scheduleThreadSave();
  }

  async function deleteThread(threadId: string): Promise<void> {
    if (isGenerating.value && activeThread.value.id === threadId) {
      await stopActiveGeneration();
    }
    await flushSaves();

    try {
      await storage.deleteFile(getThreadFileName(threadId));
    } catch {
      // Ignore deletion errors for unsaved threads.
    }

    threadsIndex.threads = threadsIndex.threads.filter((t) => t.id !== threadId);

    if (activeThread.value.id === threadId) {
      if (threadsIndex.threads.length > 0) {
        const nextId = threadsIndex.threads[0].id;
        const loaded = await storage.loadJson<ThreadDocument>(getThreadFileName(nextId));
        if (loaded) {
          activeThread.value = loaded;
          threadsIndex.activeThreadId = loaded.id;
        } else {
          activeThread.value = createDefaultThread();
          syncActiveThreadSummary();
        }
      } else {
        activeThread.value = createDefaultThread();
        syncActiveThreadSummary();
      }
    }

    await persistThreadNow();
  }

  async function runGeneration(
    historyForPrompt: WorkbenchMessage[],
    currentUserInput: string,
    assistantMsg: WorkbenchMessage,
  ): Promise<void> {
    tavernHelperAvailable.value = bridge.isAvailable();
    if (!tavernHelperAvailable.value) {
      assistantMsg.status = 'error';
      assistantMsg.errorMessage = '未检测到 TavernHelper (JS-Slash-Runner)，无法发起流式生成。';
      scheduleThreadSave();
      return;
    }

    const assembled = assembleOrderedPrompts({
      presetSnapshot: presetSnapshot.value,
      lensProfile: activeLensProfile.value,
      promptPacks: config.promptPacks,
      threadHistory: historyForPrompt,
      currentUserInput,
    });

    if (assembled.orderedPrompts.length === 0) {
      assistantMsg.status = 'error';
      assistantMsg.errorMessage = '组装后的提示词为空，请先输入内容或启用提示词积木。';
      scheduleThreadSave();
      return;
    }

    isGenerating.value = true;
    stopRequestedForId = null;

    let trackedGenerationId = '';

    try {
      const outcome = await bridge.generateWithStreaming({
        presetMode: config.presetSourceMode,
        presetName: config.selectedNamedPreset,
        orderedPrompts: assembled.orderedPrompts,
        onStarted: (generationId) => {
          trackedGenerationId = generationId;
          activeGenerationId.value = generationId;
        },
        onStreamFullText: (fullText) => {
          assistantMsg.content = fullText;
        },
      });

      const wasStopped = stopRequestedForId !== null && stopRequestedForId === outcome.generationId;
      if (outcome.result.content) {
        assistantMsg.content = outcome.result.content;
      }
      if (outcome.result.reasoning) {
        assistantMsg.reasoning = outcome.result.reasoning;
      }
      assistantMsg.status = wasStopped ? 'stopped' : 'done';
      assistantMsg.errorMessage = undefined;
    } catch (err) {
      const wasStopped = stopRequestedForId !== null && stopRequestedForId === trackedGenerationId;
      if (wasStopped) {
        assistantMsg.status = 'stopped';
        assistantMsg.errorMessage = undefined;
      } else {
        assistantMsg.status = 'error';
        assistantMsg.errorMessage = err instanceof Error ? err.message : String(err);
      }
    } finally {
      isGenerating.value = false;
      activeGenerationId.value = null;
      stopRequestedForId = null;
      activeThread.value.updatedAt = Date.now();
      syncActiveThreadSummary();
      await persistThreadNow();
    }
  }

  async function sendUserMessage(rawText?: string): Promise<void> {
    if (isGenerating.value) return;
    const text = (rawText !== undefined ? rawText : draftInput.value).trim();
    if (!text) return;

    const historyBeforeTurn = activeThread.value.messages.map((m) => ({ ...m }));

    const userMsg: WorkbenchMessage = {
      id: createId('msg'),
      role: 'user',
      content: text,
      createdAt: Date.now(),
      status: 'done',
    };

    if (
      activeThread.value.messages.length === 0 &&
      (activeThread.value.title === '新写卡对话' || !activeThread.value.title.trim())
    ) {
      activeThread.value.title = deriveThreadTitle(text);
    }

    const assistantMsg = reactive<WorkbenchMessage>({
      id: createId('msg'),
      role: 'assistant',
      content: '',
      reasoning: '',
      createdAt: Date.now(),
      status: 'streaming',
    });

    activeThread.value.messages.push(userMsg, assistantMsg);
    activeThread.value.updatedAt = Date.now();
    if (rawText === undefined) {
      draftInput.value = '';
    }
    syncActiveThreadSummary();

    await runGeneration(historyBeforeTurn, text, assistantMsg);
  }

  async function regenerateAssistantMessage(messageId: string): Promise<void> {
    if (isGenerating.value) return;
    const idx = activeThread.value.messages.findIndex((m) => m.id === messageId);
    if (idx < 0) return;

    const target = activeThread.value.messages[idx];
    if (target.role !== 'assistant') return;

    // Build prior context cleanly: if immediately preceded by a user message,
    // pass that user message as `currentUserInput` so `after_history` and `post_user`
    // packs retain exact slot symmetry with initial send.
    const preceding = idx > 0 ? activeThread.value.messages[idx - 1] : null;
    let historyBeforeTurn: WorkbenchMessage[];
    let currentUserInput = '';

    if (preceding && preceding.role === 'user') {
      historyBeforeTurn = activeThread.value.messages.slice(0, idx - 1).map((m) => ({ ...m }));
      currentUserInput = preceding.content;
    } else {
      historyBeforeTurn = activeThread.value.messages.slice(0, idx).map((m) => ({ ...m }));
    }

    target.content = '';
    target.reasoning = '';
    target.status = 'streaming';
    target.errorMessage = undefined;
    target.createdAt = Date.now();

    await runGeneration(historyBeforeTurn, currentUserInput, target);
  }

  async function stopActiveGeneration(): Promise<void> {
    const genId = activeGenerationId.value;
    if (!genId) return;
    stopRequestedForId = genId;
    await bridge.stopGeneration(genId);
  }

  function editMessage(messageId: string, newContent: string): void {
    const msg = activeThread.value.messages.find((m) => m.id === messageId);
    if (!msg) return;
    msg.content = newContent;
    if (msg.status === 'error') {
      msg.status = 'done';
      msg.errorMessage = undefined;
    }
    activeThread.value.updatedAt = Date.now();
    scheduleThreadSave();
  }

  function deleteMessage(messageId: string): void {
    const idx = activeThread.value.messages.findIndex((m) => m.id === messageId);
    if (idx < 0) return;
    activeThread.value.messages.splice(idx, 1);
    activeThread.value.updatedAt = Date.now();
    scheduleThreadSave();
  }

  // --- Scratchpad ---

  function pinMessageToScratchpad(message: WorkbenchMessage, customTitle?: string): ScratchpadItem {
    const fallbackTitle = deriveThreadTitle(message.content);
    const item: ScratchpadItem = {
      id: createId('note'),
      title: customTitle?.trim() || `摘录：${fallbackTitle}`,
      content: message.content,
      sourceThreadId: activeThread.value.id,
      updatedAt: Date.now(),
    };
    config.scratchpad.unshift(item);
    scheduleConfigSave();
    return item;
  }

  function createScratchpadItem(title = '新建草稿', content = ''): ScratchpadItem {
    const item: ScratchpadItem = {
      id: createId('note'),
      title: title.trim() || '新建草稿',
      content,
      updatedAt: Date.now(),
    };
    config.scratchpad.unshift(item);
    scheduleConfigSave();
    return item;
  }

  function updateScratchpadItem(
    id: string,
    patch: Partial<Pick<ScratchpadItem, 'title' | 'content'>>,
  ): void {
    const item = config.scratchpad.find((n) => n.id === id);
    if (!item) return;
    if (typeof patch.title === 'string') {
      item.title = patch.title;
    }
    if (typeof patch.content === 'string') {
      item.content = patch.content;
    }
    item.updatedAt = Date.now();
    scheduleConfigSave();
  }

  function deleteScratchpadItem(id: string): void {
    const idx = config.scratchpad.findIndex((n) => n.id === id);
    if (idx < 0) return;
    config.scratchpad.splice(idx, 1);
    scheduleConfigSave();
  }

  // --- Storage Mode & Full State Backup ---

  async function collectAllThreadsForExport(): Promise<ThreadDocument[]> {
    await flushSaves();
    const docs: ThreadDocument[] = [];
    const seen = new Set<string>();

    docs.push(snapshotActiveThread());
    seen.add(activeThread.value.id);

    for (const summary of threadsIndex.threads) {
      if (seen.has(summary.id)) continue;
      try {
        const doc = await storage.loadJson<ThreadDocument>(getThreadFileName(summary.id));
        if (doc) {
          docs.push(doc);
          seen.add(summary.id);
        }
      } catch {
        // Skip unreadable archived threads during export.
      }
    }

    return docs;
  }

  async function exportFullBackupJson(): Promise<string> {
    const threads = await collectAllThreadsForExport();
    return exportWorkbenchBackupJson(snapshotConfig(), threads);
  }

  async function importFullBackupJson(
    jsonText: string,
  ): Promise<{ ok: true; threadCount: number } | { ok: false; errors: string[] }> {
    const parsed = parseWorkbenchBackupJson(jsonText);
    if (!parsed.ok) {
      return parsed;
    }

    await flushSaves();
    applyConfigDocument(parsed.config);
    await persistConfigNow();

    const importedThreads = parsed.threads.length > 0 ? parsed.threads : [createDefaultThread()];
    threadsIndex.threads = importedThreads.map((t) => ({
      id: t.id,
      title: t.title,
      updatedAt: t.updatedAt,
      messageCount: t.messages.length,
    }));
    threadsIndex.activeThreadId = importedThreads[0].id;
    activeThread.value = importedThreads[0];

    for (const thread of importedThreads) {
      await storage.saveJson(getThreadFileName(thread.id), thread);
    }
    await storage.saveJson(THREADS_INDEX_FILE_NAME, snapshotThreadsIndex());

    refreshHostPresets();
    return { ok: true, threadCount: importedThreads.length };
  }

  async function switchStorageMode(nextMode: StorageMode, migrateCurrentData = true): Promise<void> {
    if (nextMode === storage.mode) return;
    if (isGenerating.value) {
      await stopActiveGeneration();
    }

    const currentThreads = migrateCurrentData ? await collectAllThreadsForExport() : [];
    const currentConfig = snapshotConfig();
    currentConfig.storageMode = nextMode;

    storage.dispose?.();
    storage = storageFactory(nextMode);
    config.storageMode = nextMode;
    updateHostWorkbenchSettings({ storageMode: nextMode });

    if (migrateCurrentData) {
      await storage.saveJson(CONFIG_FILE_NAME, currentConfig);
      for (const thread of currentThreads) {
        await storage.saveJson(getThreadFileName(thread.id), thread);
      }
      await storage.saveJson(THREADS_INDEX_FILE_NAME, snapshotThreadsIndex());
      saveStatus.value = 'saved';
    } else {
      await initialize();
    }
  }

  async function dispose(): Promise<void> {
    disposed = true;
    if (isGenerating.value) {
      await stopActiveGeneration();
    }
    if (configSaveTimer !== null) {
      clearTimeout(configSaveTimer);
      configSaveTimer = null;
    }
    if (threadSaveTimer !== null) {
      clearTimeout(threadSaveTimer);
      threadSaveTimer = null;
    }
    if (dirtyConfig) {
      try {
        await storage.saveJson(CONFIG_FILE_NAME, snapshotConfig());
      } catch {
        // Best-effort flush on close.
      }
      dirtyConfig = false;
    }
    if (dirtyThread) {
      try {
        const threadSnap = snapshotActiveThread();
        await storage.saveJson(getThreadFileName(threadSnap.id), threadSnap);
        await storage.saveJson(THREADS_INDEX_FILE_NAME, snapshotThreadsIndex());
      } catch {
        // Best-effort flush on close.
      }
      dirtyThread = false;
    }
    storage.dispose?.();
  }

  return {
    // State
    isLoading,
    loadError,
    saveStatus,
    lastSaveError,
    layoutMode,
    tavernHelperAvailable,
    availablePresets,
    loadedPresetName,
    presetSnapshot,
    config,
    threadsIndex,
    activeThread,
    draftInput,
    isGenerating,
    activeGenerationId,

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
