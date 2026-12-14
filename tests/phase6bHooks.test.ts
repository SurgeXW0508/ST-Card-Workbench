import { describe, expect, it, vi } from 'vitest';
import type {
  ChatCompletionPayload,
  PresetSnapshot,
  RolePrompt,
  SillyTavernContext,
} from '@/types';
import { ChatCompletionChannel } from '@/services/chatCompletionChannel';
import {
  CHAT_COMPLETION_PROMPT_READY_EVENT,
  CHAT_COMPLETION_SETTINGS_READY_EVENT,
  createHostHookBridge,
  WORKBENCH_HOOK_SOURCE,
} from '@/services/hostHookBridge';
import { HostPresetSync } from '@/services/hostPresetSync';
import type { WorkbenchStorageProvider } from '@/services/storage';
import { createWorkbenchStore } from '@/state/workbenchStore';

function createMemoryStorage(initial: Record<string, unknown> = {}): WorkbenchStorageProvider {
  const files = new Map<string, string>();
  for (const [k, v] of Object.entries(initial)) {
    files.set(k, JSON.stringify(v));
  }
  return {
    mode: 'indexeddb',
    async loadJson<T>(fileName: string): Promise<T | null> {
      const raw = files.get(fileName);
      return raw ? (JSON.parse(raw) as T) : null;
    },
    async saveJson<T>(fileName: string, data: T): Promise<void> {
      files.set(fileName, JSON.stringify(data));
    },
    async deleteFile(fileName: string): Promise<void> {
      files.delete(fileName);
    },
    async listTrackedFiles(): Promise<string[]> {
      return Array.from(files.keys());
    },
  };
}

describe('Phase 6B — Host Hook Bridge (sentinels, timeout, validation, abort, diffs)', () => {
  it('shields workbench-owned <% and {{ with random sentinels while letting preset EJS render and recording diffs', async () => {
    const emitted: Array<{ event: string; data: unknown }> = [];

    const mockCtx: SillyTavernContext = {
      eventTypes: {
        CHAT_COMPLETION_PROMPT_READY: 'CHAT_COMPLETION_PROMPT_READY',
        CHAT_COMPLETION_SETTINGS_READY: 'CHAT_COMPLETION_SETTINGS_READY',
      },
      eventSource: {
        on: vi.fn(),
        removeListener: vi.fn(),
        emit: async (event: string, ...args: unknown[]) => {
          emitted.push({ event, data: args[0] });
          if (event === 'CHAT_COMPLETION_PROMPT_READY') {
            const ev = args[0] as { chat: RolePrompt[]; dryRun: boolean; source: string };
            expect(ev.dryRun).toBe(false);
            expect(ev.source).toBe(WORKBENCH_HOOK_SOURCE);
            // Simulate ST-Prompt-Template evaluating any `<% ... %>` it sees in `ev.chat`
            for (const m of ev.chat) {
              m.content = m.content.replace(/<%=\s*['"]([^'"]+)['"]\s*%>/g, '$1');
            }
            // Simulate an external script injecting a reminder message
            ev.chat.push({ role: 'system', content: 'Injected by host script' });
          }
        },
      },
    };

    const bridge = createHostHookBridge({ getContext: () => mockCtx, timeoutMs: 200 });
    const res = await bridge.runPromptReadyHook({
      segments: [
        { role: 'system', content: 'Preset: <%= "RENDERED_EJS" %>', segmentOrigin: 'preset' },
        { role: 'system', content: 'Protocol: <%= "MUST_NOT_RUN" %> and {{user}}', segmentOrigin: 'protocol' },
        { role: 'user', content: 'User code: <%= "KEEP_LITERAL" %> {{getvar::hp}}', segmentOrigin: 'user_input' },
      ],
      signal: new AbortController().signal,
    });

    expect(res.applied).toBe(true);
    expect(res.fallbackUsed).toBe(false);
    expect(res.warnings).toHaveLength(0);
    // Preset EJS rendered, workbench-owned EJS & macros restored verbatim!
    expect(res.messages).toEqual([
      { role: 'system', content: 'Preset: RENDERED_EJS' },
      { role: 'system', content: 'Protocol: <%= "MUST_NOT_RUN" %> and {{user}}' },
      { role: 'user', content: 'User code: <%= "KEEP_LITERAL" %> {{getvar::hp}}' },
      { role: 'system', content: 'Injected by host script' },
    ]);
    expect(res.diffs.some((d) => d.kind === 'modified' && d.index === 0)).toBe(true);
    expect(res.diffs.some((d) => d.kind === 'added' && d.index === 3)).toBe(true);
  });

  it('warns on sentinel count mismatch when a hook strips or mutates shielded workbench content', async () => {
    const mockCtx: SillyTavernContext = {
      eventSource: {
        on: vi.fn(),
        removeListener: vi.fn(),
        emit: async (_event: string, data: unknown) => {
          const ev = data as { chat: RolePrompt[] };
          // Hook wipes the protected workbench segment
          ev.chat[0].content = 'wiped';
        },
      },
    };

    const bridge = createHostHookBridge({ getContext: () => mockCtx });
    const res = await bridge.runPromptReadyHook({
      segments: [
        { role: 'user', content: 'Code <% if (a) {} %> {{foo}}', segmentOrigin: 'user_input' },
      ],
      signal: new AbortController().signal,
    });

    expect(res.applied).toBe(true);
    expect(res.warnings.some((w) => w.code === 'hook_sentinel_mismatch')).toBe(true);
  });

  it('falls back to pre-hook copy with warning when hook times out', async () => {
    const mockCtx: SillyTavernContext = {
      eventSource: {
        on: vi.fn(),
        removeListener: vi.fn(),
        emit: () => new Promise<void>(() => {
          // Intentionally never settles
        }),
      },
    };

    const bridge = createHostHookBridge({ getContext: () => mockCtx, timeoutMs: 30 });
    const res = await bridge.runPromptReadyHook({
      segments: [{ role: 'user', content: 'Original prompt', segmentOrigin: 'user_input' }],
      signal: new AbortController().signal,
    });

    expect(res.applied).toBe(false);
    expect(res.timedOut).toBe(true);
    expect(res.fallbackUsed).toBe(true);
    expect(res.messages).toEqual([{ role: 'user', content: 'Original prompt' }]);
    expect(res.warnings.some((w) => w.code === 'hook_timeout')).toBe(true);
  });

  it('falls back to pre-hook copy when hook corrupts chat into an invalid structure', async () => {
    const mockCtx: SillyTavernContext = {
      eventSource: {
        on: vi.fn(),
        removeListener: vi.fn(),
        emit: async (_event: string, data: unknown) => {
          (data as { chat: unknown }).chat = [{ role: 'user', content: 12345 }];
        },
      },
    };

    const bridge = createHostHookBridge({ getContext: () => mockCtx });
    const res = await bridge.runPromptReadyHook({
      segments: [{ role: 'user', content: 'Safe original', segmentOrigin: 'user_input' }],
      signal: new AbortController().signal,
    });

    expect(res.applied).toBe(false);
    expect(res.fallbackUsed).toBe(true);
    expect(res.messages).toEqual([{ role: 'user', content: 'Safe original' }]);
    expect(res.warnings.some((w) => w.code === 'hook_invalid_prompt_result')).toBe(true);
  });

  it('aborts immediately when AbortSignal fires while a hook is pending', async () => {
    const mockCtx: SillyTavernContext = {
      eventSource: {
        on: vi.fn(),
        removeListener: vi.fn(),
        emit: () => new Promise<void>(() => {
          // Slow listener
        }),
      },
    };

    const controller = new AbortController();
    const bridge = createHostHookBridge({ getContext: () => mockCtx, timeoutMs: 5000 });
    const start = Date.now();
    const pending = bridge.runPromptReadyHook({
      segments: [{ role: 'user', content: 'Hello', segmentOrigin: 'user_input' }],
      signal: controller.signal,
    });

    setTimeout(() => controller.abort(), 15);
    const res = await pending;

    expect(res.aborted).toBe(true);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('dispatches CHAT_COMPLETION_SETTINGS_READY, strips synthetic source tag, validates payload, and tracks mutated keys', async () => {
    let sawSource: unknown;
    const mockCtx: SillyTavernContext = {
      eventSource: {
        on: vi.fn(),
        removeListener: vi.fn(),
        emit: async (event: string, payload: unknown) => {
          expect(event).toBe(CHAT_COMPLETION_SETTINGS_READY_EVENT);
          const rec = payload as Record<string, unknown>;
          sawSource = rec.source;
          rec.temperature = 0.42;
        },
      },
    };

    const bridge = createHostHookBridge({ getContext: () => mockCtx });
    const basePayload: ChatCompletionPayload = {
      model: 'mock-model',
      messages: [{ role: 'user', content: 'Hi' }],
      temperature: 0.9,
    };

    const res = await bridge.runSettingsReadyHook({
      payload: basePayload,
      signal: new AbortController().signal,
    });

    expect(sawSource).toBe(WORKBENCH_HOOK_SOURCE);
    expect(res.applied).toBe(true);
    expect(res.payload.temperature).toBe(0.42);
    expect('source' in res.payload).toBe(false);
    expect(res.mutatedKeys).toEqual(['temperature']);
    // Original payload was not mutated
    expect(basePayload.temperature).toBe(0.9);
  });

  it('never dispatches hooks during preview, and dispatches on real send (including hops) only in full compat mode', async () => {
    const emittedEvents: string[] = [];
    const sentPayloads: ChatCompletionPayload[] = [];
    const preset: PresetSnapshot = {
      name: 'EjsPreset',
      prompts: [
        { id: 'ejs1', name: 'EJS Rule', enabled: true, role: 'system', position: { type: 'relative' }, content: 'Rule: <%= "OK" %>' },
      ],
    };

    const mockCtx: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: false, openai_max_context: 128000, openai_max_tokens: 4096 },
      getChatCompletionModel: () => 'mock-model',
      eventSource: {
        on: vi.fn(),
        removeListener: vi.fn(),
        emit: async (event: string, data: unknown) => {
          emittedEvents.push(event);
          if (event === CHAT_COMPLETION_PROMPT_READY_EVENT) {
            const ev = data as { chat: RolePrompt[] };
            for (const m of ev.chat) {
              m.content = m.content.replace(/<%=\s*"OK"\s*%>/g, 'OK_RENDERED');
            }
          }
        },
      },
      ChatCompletionService: {
        presetToGeneratePayload: async (_p, _o, override) => ({
          model: override?.model,
          messages: override?.messages ?? [],
        }),
        sendRequest: async (payload) => {
          sentPayloads.push(JSON.parse(JSON.stringify(payload)));
          return { content: 'Done', reasoning: '' };
        },
      },
    };

    const storage = createMemoryStorage({
      'st_cw_config_v1.json': {
        schemaVersion: 1,
        storageMode: 'indexeddb',
        presetSourceMode: 'in_use',
        selectedNamedPreset: '',
        presetProfiles: {
          EjsPreset: { presetName: 'EjsPreset', selectedPromptIds: ['ejs1'], updatedAt: 1 },
        },
        promptPacks: [],
        scratchpad: [],
        seededBuiltinPackIds: ['builtin_card_architect'],
      },
    });

    const store = createWorkbenchStore({
      channel: new ChatCompletionChannel({ getContext: () => mockCtx }),
      presetSync: new HostPresetSync({
        getTavernHelper: () => ({
          getPresetNames: () => ['EjsPreset'],
          getLoadedPresetName: () => 'EjsPreset',
          getPreset: () => ({ prompts: [...preset.prompts] }),
        }),
        getContext: () => mockCtx,
      }),
      hookBridge: createHostHookBridge({ getContext: () => mockCtx }),
      storageFactory: () => storage,
    });
    await store.initialize();

    // Switch to full compat & access assembledPreview — preview must emit ZERO hooks!
    store.setActiveThreadCompatLevel('full');
    store.draftInput.value = 'User EJS: <%= "OK" %>';
    expect(store.assembledPreview.value.hasEjsInActivePrompts).toBe(true);
    expect(emittedEvents).toHaveLength(0);

    // Send real request — hooks emit once for PROMPT_READY and once for SETTINGS_READY
    await store.sendUserMessage();
    expect(emittedEvents).toEqual([
      CHAT_COMPLETION_PROMPT_READY_EVENT,
      CHAT_COMPLETION_SETTINGS_READY_EVENT,
    ]);
    expect(sentPayloads[0].messages.some((m) => m.content === 'Rule: OK_RENDERED')).toBe(true);
    // User's EJS was shielded and restored verbatim!
    expect(sentPayloads[0].messages.some((m) => m.content === 'User EJS: <%= "OK" %>')).toBe(true);
    expect(store.lastSentPromptSnapshot.value?.hookApplied).toBe(true);
    expect(store.lastSentPromptSnapshot.value?.hookDiffs.some((d) => d.kind === 'modified')).toBe(true);

    // Switch back to standard — zero hooks emitted on send
    emittedEvents.length = 0;
    store.setActiveThreadCompatLevel('standard');
    await store.sendUserMessage('Standard send');
    expect(emittedEvents).toHaveLength(0);

    await store.dispose();
  });
});
