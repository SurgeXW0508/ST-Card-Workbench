import { describe, expect, it, vi } from 'vitest';
import type {
  GenerateRawOptions,
  SillyTavernContext,
  SillyTavernEventSource,
  StorageMode,
  TavernHelperGlobal,
} from '@/types';
import { createWorkbenchStore } from '@/state/workbenchStore';
import type { WorkbenchStorageProvider } from '@/services/storage';
import { JS_STREAM_TOKEN_RECEIVED_FULLY, TavernHelperBridge } from '@/services/tavernHelperBridge';

function createMemoryStorage(mode: StorageMode = 'server_files'): WorkbenchStorageProvider & {
  files: Map<string, unknown>;
} {
  const files = new Map<string, unknown>();
  return {
    mode,
    files,
    async loadJson<T>(fileName: string): Promise<T | null> {
      const val = files.get(fileName);
      return val === undefined ? null : (structuredClone(val) as T);
    },
    async saveJson<T>(fileName: string, data: T): Promise<void> {
      files.set(fileName, structuredClone(data));
    },
    async deleteFile(fileName: string): Promise<void> {
      files.delete(fileName);
    },
    async listTrackedFiles(): Promise<string[]> {
      return Array.from(files.keys()).sort();
    },
  };
}

describe('WorkbenchStore integration', () => {
  it('keys Preset Lens selections by resolved loaded preset name and streams without duplicating user messages on send/regenerate', async () => {
    const storage = createMemoryStorage('server_files');
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const eventSource: SillyTavernEventSource = {
      on(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      },
      removeListener(ev, fn) {
        listeners.get(ev)?.delete(fn);
      },
    };

    const recordedCalls: GenerateRawOptions[] = [];
    const mockHelper: TavernHelperGlobal = {
      getPresetNames: () => ['Preset-Alpha', 'Preset-Beta'],
      getLoadedPresetName: () => 'Preset-Alpha',
      getPreset: () => ({
        prompts: [
          { id: 'main', name: 'Main', enabled: true, role: 'system', position: { type: 'relative' }, content: 'PRESET_MAIN' },
          { id: 'chatHistory', name: 'Chat History', enabled: true },
          { id: 'anti_trunc', name: 'Tail', enabled: true, role: 'system', position: { type: 'in_chat', depth: 0, order: 1 }, content: 'PRESET_TAIL' },
        ],
      }),
      generateRaw: vi.fn(async (options) => {
        recordedCalls.push(options);
        for (const fn of listeners.get(JS_STREAM_TOKEN_RECEIVED_FULLY) ?? []) {
          fn('流式草稿片段', options.generation_id);
        }
        return { content: '最终回复：Alice 角色卡草案', reasoning: '内部推演' };
      }),
    };

    const mockContext: SillyTavernContext = { eventSource };
    const bridge = new TavernHelperBridge({
      getTavernHelper: () => mockHelper,
      getContext: () => mockContext,
    });

    const store = createWorkbenchStore({
      bridge,
      storageFactory: () => storage,
    });

    await store.initialize();
    expect(store.resolvedPresetName.value).toBe('Preset-Alpha');
    expect(store.config.promptPacks.length).toBeGreaterThan(0);

    // Select enabled preset entries -> stored under resolved name 'Preset-Alpha'
    store.selectEnabledPresetPrompts();
    expect(store.config.presetProfiles['Preset-Alpha'].selectedPromptIds).toEqual([
      'main',
      'anti_trunc',
    ]);

    // Send user turn
    await store.sendUserMessage('帮我设计 Alice 的核心人设');

    expect(recordedCalls).toHaveLength(1);
    const sendPrompts = recordedCalls[0].ordered_prompts;
    expect(sendPrompts.filter((p) => p.content === '帮我设计 Alice 的核心人设')).toHaveLength(1);
    expect(sendPrompts[0]).toEqual({ role: 'system', content: 'PRESET_MAIN' });
    expect(sendPrompts[sendPrompts.length - 1]).toEqual({ role: 'system', content: 'PRESET_TAIL' });

    const assistantMsg = store.activeThread.value.messages[1];
    expect(assistantMsg.content).toBe('最终回复：Alice 角色卡草案');
    expect(assistantMsg.reasoning).toBe('内部推演');
    expect(assistantMsg.status).toBe('done');

    // Pin to scratchpad
    const pinned = store.pinMessageToScratchpad(assistantMsg);
    expect(store.config.scratchpad[0].id).toBe(pinned.id);
    expect(store.config.scratchpad[0].sourceThreadId).toBe(store.activeThread.value.id);

    // Regenerate assistant turn -> exact same prompt structure, no duplicate user turn
    await store.regenerateAssistantMessage(assistantMsg.id);
    expect(recordedCalls).toHaveLength(2);
    expect(recordedCalls[1].ordered_prompts).toEqual(sendPrompts);

    // Clean teardown flushes pending saves and leaves zero stream listeners
    await store.dispose();
    expect(listeners.get(JS_STREAM_TOKEN_RECEIVED_FULLY)?.size ?? 0).toBe(0);
    expect(storage.files.has('st_cw_config_v1.json')).toBe(true);
    expect(storage.files.has('st_cw_threads_index_v1.json')).toBe(true);
  });
});
