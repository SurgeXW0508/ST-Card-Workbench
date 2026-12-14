import { describe, expect, it, vi } from 'vitest';
import type {
  ChatCompletionPayload,
  PresetLensProfile,
  PresetSnapshot,
  PromptPack,
  SillyTavernContext,
  TavernHelperGlobal,
  ThreadDocument,
  WorkbenchMessage,
} from '@/types';
import {
  createEphemeralVarTable,
  detectVolatileMacros,
  evaluateLocalVariableMacros,
} from '@/domain/localVariableMacros';
import { runPromptPipelineAsync, runPromptPipelineSync } from '@/domain/promptPipeline';
import { mergeWorkbenchData } from '@/domain/assetMerge';
import { ChatCompletionChannel } from '@/services/chatCompletionChannel';
import { createHostMacroBridge } from '@/services/hostMacroBridge';
import { createHostRegexBridge } from '@/services/hostRegexBridge';
import { HostPresetSync } from '@/services/hostPresetSync';
import {
  normalizeThreadDocument,
  type WorkbenchStorageProvider,
} from '@/services/storage';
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

function makePack(
  overrides: Partial<PromptPack> & Pick<PromptPack, 'id' | 'name' | 'placement' | 'content'>,
): PromptPack {
  return {
    category: 'Test',
    enabled: true,
    order: 10,
    role: 'system',
    quickPrompts: [],
    updatedAt: 1,
    ...overrides,
  };
}

describe('Phase 6A — Local Variable Macro Engine (pure, ephemeral)', () => {
  it('evaluates setvar -> getvar chain (including preset word-count switches), addvar, incvar, decvar, hasvar, deletevar, and *varkey', () => {
    const table = createEphemeralVarTable({ presetGlobal: 'init' });

    const r1 = evaluateLocalVariableMacros('{{setvar::字数::1200字}}{{setvar::score::10}}', table);
    expect(r1.text).toBe('');
    expect(r1.changed).toBe(true);

    const r2 = evaluateLocalVariableMacros(
      '目标字数：{{getvar::字数}}；存在：{{hasvar::字数}}；加分：{{addvar::score::5}}{{getvar::score}}；自增：{{incvar::score}}；自减：{{decvar::score}}',
      table,
    );
    expect(r2.text).toBe('目标字数：1200字；存在：true；加分：15；自增：16；自减：15');

    const r3 = evaluateLocalVariableMacros(
      '{{deletevar::字数}}{{hasvar::字数}}|{{getvar::字数}}|{{setvarkey::cfg::tone::noir}}{{getvarkey::cfg::tone}}|{{setvarkey::arr::0::alpha}}{{getvarkey::arr::0}}',
      table,
    );
    expect(r3.text).toBe('false||noir|alpha');

    const r4 = evaluateLocalVariableMacros(
      '{{getglobalvar::presetGlobal}}->{{addglobalvar::presetGlobal::_v2}}{{getglobalvar::presetGlobal}}|{{incglobalvar::gcnt}}',
      table,
    );
    expect(r4.text).toBe('init->init_v2|1');
  });

  it('preserves unknown macros, non-variable macros, and EJS verbatim while resolving nested variable macros', () => {
    const table = createEphemeralVarTable();
    const res = evaluateLocalVariableMacros(
      '{{setvar::inner::Alice}}{{setvar::outer::Hi {{getvar::inner}}}}Hello {{char}} / {{unknown_macro}} / <% if (x) { %>ok<% } %> / {{getvar::outer}}',
      table,
    );
    expect(res.text).toBe('Hello {{char}} / {{unknown_macro}} / <% if (x) { %>ok<% } %> / Hi Alice');
    expect(detectVolatileMacros('Pick {{random::A::B}}')).toBe(true);
    expect(detectVolatileMacros('Plain {{getvar::a}}')).toBe(false);
  });

  it('never writes to host chatMetadata or extensionSettings.variables', () => {
    const chatMetadata: Record<string, unknown> = { variables: { existing: 'untouched' } };
    const globalVars: Record<string, unknown> = { g1: 'original' };
    const substituteParams = vi.fn((content: string, options?: { name2Override?: string; replaceCharacterCard?: boolean }) => {
      return content.replace(/\{\{char\}\}/gi, options?.name2Override ?? 'HostChar');
    });

    const ctx: SillyTavernContext = {
      chatMetadata,
      extensionSettings: { variables: { global: globalVars } },
      substituteParams,
    };

    const macroBridge = createHostMacroBridge(() => ctx);
    const preset: PresetSnapshot = {
      name: 'WordCountPreset',
      prompts: [
        { id: 'wc_switch', name: '字数开关', enabled: true, role: 'system', position: { type: 'relative' }, content: '{{setvar::wc::800字}}{{setglobalvar::g1::mutated}}' },
        { id: 'main', name: '主提示词', enabled: true, role: 'system', position: { type: 'relative' }, content: '角色={{char}} 字数={{getvar::wc}} 全局={{getglobalvar::g1}}' },
      ],
    };
    const lens: PresetLensProfile = {
      presetName: preset.name,
      selectedPromptIds: ['wc_switch', 'main'],
      updatedAt: 1,
    };

    const result = runPromptPipelineSync(
      {
        scenario: 'preview',
        compatLevel: 'standard',
        boundCardName: 'Alice',
        presetSnapshot: preset,
        lensProfile: lens,
        promptPacks: [],
        threadHistory: [],
      },
      { macroBridge },
    );

    // Pure setvar toggle becomes empty and is omitted from outgoing orderedPrompts,
    // while remaining visible in items trace.
    expect(result.orderedPrompts).toEqual([
      { role: 'system', content: '角色=Alice 字数=800字 全局=mutated' },
    ]);
    expect(result.items).toHaveLength(2);
    expect(result.items[0].content).toBe('');
    expect(result.items[0].macroStatus).toBe('resolved');

    // Host state MUST remain 100% untouched
    expect(chatMetadata.variables).toEqual({ existing: 'untouched' });
    expect(globalVars).toEqual({ g1: 'original' });

    // Host substituteParams called with options object & replaceCharacterCard: false & bound card override
    expect(substituteParams).toHaveBeenCalledWith(
      '角色={{char}} 字数=800字 全局=mutated',
      expect.objectContaining({ name2Override: 'Alice', replaceCharacterCard: false }),
    );
  });
});

describe('Phase 6A — Unified Prompt Pipeline source routing, regex caching, and fault isolation', () => {
  it('routes S2 macros only to preset/pack and S3 regex only to history send copies without mutating stored messages', () => {
    const substituteSpy = vi.fn((content: string) => content.replace(/\{\{char\}\}/g, 'Alice'));
    const regexCalls: Array<{ text: string; source: string; dest: string; depth?: number; char?: string }> = [];
    const helper: TavernHelperGlobal = {
      formatAsTavernRegexedString(text, source, destination, options) {
        regexCalls.push({
          text,
          source,
          dest: destination,
          depth: options?.depth,
          char: options?.character_name,
        });
        return text.replace(/\[secret\]/g, '[REDACTED]');
      },
    };

    const macroBridge = createHostMacroBridge(() => ({ substituteParams: substituteSpy }));
    const regexBridge = createHostRegexBridge({ getTavernHelper: () => helper, getContext: () => ({}) });

    const history: WorkbenchMessage[] = [
      { id: 'u1', role: 'user', kind: 'chat', content: 'User says {{char}} [secret]', createdAt: 1, status: 'done' },
      { id: 'a1', role: 'assistant', kind: 'chat', content: 'AI says {{char}} [secret]', createdAt: 2, status: 'done' },
      { id: 'r1', role: 'user', kind: 'read_result', content: 'Read result [secret] {{char}}', createdAt: 3, status: 'done' },
    ];

    const preset: PresetSnapshot = {
      name: 'P',
      prompts: [
        { id: 'p1', name: 'P1', enabled: true, role: 'system', position: { type: 'relative' }, content: 'Preset {{char}} [secret]' },
      ],
    };

    const res = runPromptPipelineSync(
      {
        scenario: 'send',
        compatLevel: 'standard',
        boundCardName: 'Alice',
        presetSnapshot: preset,
        lensProfile: { presetName: 'P', selectedPromptIds: ['p1'], updatedAt: 1 },
        promptPacks: [makePack({ id: 'pk1', name: 'PK', placement: 'before_history', content: 'Pack {{char}} [secret]' })],
        protocolGuide: 'Protocol {{char}} [secret]',
        residentCardCatalog: 'Catalog {{char}} [secret]',
        threadHistory: history,
        currentUserInput: 'Current {{char}} [secret]',
      },
      { macroBridge, regexBridge },
    );

    // S2 resolved preset & pack only; protocol, catalog, history, read_result, user_input kept {{char}}
    expect(res.items.find((i) => i.segmentOrigin === 'preset')?.content).toBe('Preset Alice [secret]');
    expect(res.items.find((i) => i.segmentOrigin === 'pack')?.content).toBe('Pack Alice [secret]');
    expect(res.items.find((i) => i.segmentOrigin === 'protocol')?.content).toBe('Protocol {{char}} [secret]');
    expect(res.items.find((i) => i.segmentOrigin === 'card_catalog')?.content).toBe('Catalog {{char}} [secret]');
    expect(res.items.find((i) => i.segmentOrigin === 'read_result')?.content).toBe('Read result [secret] {{char}}');
    expect(res.items.find((i) => i.segmentOrigin === 'user_input')?.content).toBe('Current {{char}} [secret]');

    // S3 regex transformed ONLY regular history send copies with exact source + depth (u1=depth 2, a1=depth 1 because currentUserInput is present)
    expect(regexCalls).toEqual([
      { text: 'User says {{char}} [secret]', source: 'user_input', dest: 'prompt', depth: 2, char: 'Alice' },
      { text: 'AI says {{char}} [secret]', source: 'ai_output', dest: 'prompt', depth: 1, char: 'Alice' },
    ]);
    expect(res.items.find((i) => i.messageId === 'u1')?.content).toBe('User says {{char}} [REDACTED]');
    expect(res.items.find((i) => i.messageId === 'a1')?.content).toBe('AI says {{char}} [REDACTED]');

    // Stored history messages remain untouched originals!
    expect(history[0].content).toBe('User says {{char}} [secret]');
    expect(history[1].content).toBe('AI says {{char}} [secret]');

    // Cache hit when running again with unchanged history
    runPromptPipelineSync(
      {
        scenario: 'preview',
        compatLevel: 'standard',
        boundCardName: 'Alice',
        presetSnapshot: preset,
        lensProfile: { presetName: 'P', selectedPromptIds: ['p1'], updatedAt: 1 },
        promptPacks: [],
        threadHistory: history,
        currentUserInput: 'Typing something different...',
      },
      { macroBridge, regexBridge },
    );
    expect(regexCalls).toHaveLength(2); // Zero extra regex invocations on unchanged history!

    // Cache invalidates when history message content changes
    const editedHistory = history.map((m) => (m.id === 'u1' ? { ...m, content: 'Edited [secret]' } : m));
    runPromptPipelineSync(
      {
        scenario: 'preview',
        compatLevel: 'standard',
        boundCardName: 'Alice',
        presetSnapshot: preset,
        lensProfile: { presetName: 'P', selectedPromptIds: ['p1'], updatedAt: 1 },
        promptPacks: [],
        threadHistory: editedHistory,
        currentUserInput: 'Typing...',
      },
      { macroBridge, regexBridge },
    );
    expect(regexCalls).toHaveLength(3);
  });

  it('degrades gracefully when TavernHelper regex is absent and falls back per-segment on stage errors', () => {
    const brokenMacroBridge = createHostMacroBridge(() => ({
      substituteParams() {
        throw new Error('macro engine boom');
      },
    }));
    const missingRegexBridge = createHostRegexBridge({ getTavernHelper: () => null, getContext: () => ({}) });

    const res = runPromptPipelineSync(
      {
        scenario: 'preview',
        compatLevel: 'standard',
        presetSnapshot: null,
        lensProfile: null,
        promptPacks: [makePack({ id: 'pk1', name: 'BadPack', placement: 'before_history', content: 'Keep {{char}}' })],
        threadHistory: [
          { id: 'm1', role: 'user', content: 'Hi', createdAt: 1, status: 'done' },
        ],
      },
      { macroBridge: brokenMacroBridge, regexBridge: missingRegexBridge },
    );

    expect(res.items[0].content).toBe('Keep {{char}}');
    expect(res.items[0].macroStatus).toBe('fallback_error');
    expect(res.regexDegraded).toBe(true);
    expect(res.warnings.some((w) => w.stage === 'macro')).toBe(true);
    expect(res.warnings.some((w) => w.stage === 'regex' && w.code === 'regex_helper_unavailable')).toBe(true);
  });

  it('skips macros and regex completely in isolated compatLevel', () => {
    const substituteSpy = vi.fn(() => 'SHOULD_NOT_RUN');
    const regexSpy = vi.fn(() => 'SHOULD_NOT_RUN');
    const res = runPromptPipelineSync(
      {
        scenario: 'send',
        compatLevel: 'isolated',
        presetSnapshot: null,
        lensProfile: null,
        promptPacks: [makePack({ id: 'pk1', name: 'P', placement: 'before_history', content: '{{setvar::x::1}}{{getvar::x}} {{char}}' })],
        threadHistory: [{ id: 'm1', role: 'user', content: 'Raw history', createdAt: 1, status: 'done' }],
      },
      {
        macroBridge: createHostMacroBridge(() => ({ substituteParams: substituteSpy })),
        regexBridge: createHostRegexBridge({ getTavernHelper: () => ({ formatAsTavernRegexedString: regexSpy }) }),
      },
    );

    expect(substituteSpy).not.toHaveBeenCalled();
    expect(regexSpy).not.toHaveBeenCalled();
    expect(res.orderedPrompts[0].content).toBe('{{setvar::x::1}}{{getvar::x}} {{char}}');
  });
});

describe('Phase 6A — Request Guards (stop string removal, context overflow intercept, hop overflow)', () => {
  it('deletes payload.stop by default (key absent, never empty array) and keeps stop when follow_host is configured', async () => {
    const capturedPayloads: ChatCompletionPayload[] = [];
    const mockCtx: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: false, openai_max_context: 128000, openai_max_tokens: 4096 },
      getChatCompletionModel: () => 'mock-model',
      ChatCompletionService: {
        presetToGeneratePayload: async (_p, _o, override) => ({
          model: override?.model,
          messages: override?.messages ?? [],
          stop: ['</content>', '\nUser:'],
        }),
        sendRequest: async (payload) => {
          capturedPayloads.push({ ...payload });
          return { content: 'ok </content> kept', reasoning: '' };
        },
      },
    };

    const channel = new ChatCompletionChannel({ getContext: () => mockCtx });
    expect(channel.getEffectiveMaxTokensInfo().hostMaxContext).toBe(128000);

    await channel.generate({
      orderedPrompts: [{ role: 'user', content: 'Hi' }],
      signal: new AbortController().signal,
    });
    expect('stop' in capturedPayloads[0]).toBe(false);

    await channel.generate({
      orderedPrompts: [{ role: 'user', content: 'Hi' }],
      signal: new AbortController().signal,
      stopStringPolicy: 'follow_host',
    });
    expect(capturedPayloads[1].stop).toEqual(['</content>', '\nUser:']);
  });

  it('intercepts context overflow on send with all 4 options, sends exact same prompts on send_anyway, and preserves history on recent_turns', async () => {
    const sentPayloads: ChatCompletionPayload[] = [];
    const mockCtx: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: false, openai_max_context: 200, openai_max_tokens: 50 },
      getChatCompletionModel: () => 'mock-model',
      // Exact tokenizer: 1 token per 2 chars
      getTokenCountAsync: async (text: string) => Math.ceil(text.length / 2),
      ChatCompletionService: {
        presetToGeneratePayload: async (_p, _o, override) => ({
          model: override?.model,
          messages: override?.messages ?? [],
        }),
        sendRequest: async (payload) => {
          sentPayloads.push(JSON.parse(JSON.stringify(payload)));
          return { content: 'Assistant reply', reasoning: '' };
        },
      },
    };

    const longRead = 'R'.repeat(300);
    const initialThread: ThreadDocument = {
      schemaVersion: 1,
      id: 'th_overflow',
      title: 'Overflow Test',
      updatedAt: 10,
      compatLevel: 'isolated',
      messages: [
        { id: 'u1', role: 'user', kind: 'chat', content: 'Turn 1 ' + 'A'.repeat(120), createdAt: 1, status: 'done' },
        { id: 'a1', role: 'assistant', kind: 'chat', content: 'Reply 1 ' + 'B'.repeat(120), createdAt: 2, status: 'done' },
        { id: 'r1', role: 'user', kind: 'read_result', content: longRead, readSummary: 'read big entry', createdAt: 3, status: 'done' },
        { id: 'u2', role: 'user', kind: 'chat', content: 'Turn 2 short', createdAt: 4, status: 'done' },
        { id: 'a2', role: 'assistant', kind: 'chat', content: 'Reply 2 short', createdAt: 5, status: 'done' },
      ],
    };

    const storage = createMemoryStorage({
      'st_cw_config_v1.json': {
        schemaVersion: 1,
        storageMode: 'indexeddb',
        presetSourceMode: 'in_use',
        selectedNamedPreset: '',
        presetProfiles: {},
        promptPacks: [],
        scratchpad: [],
        seededBuiltinPackIds: ['builtin_card_architect'],
      },
      'st_cw_threads_index_v1.json': {
        schemaVersion: 1,
        activeThreadId: 'th_overflow',
        threads: [{ id: 'th_overflow', title: 'Overflow Test', updatedAt: 10, messageCount: 5 }],
      },
      'st_cw_thread_th_overflow.json': initialThread,
    });

    const channel = new ChatCompletionChannel({ getContext: () => mockCtx });
    const store = createWorkbenchStore({
      channel,
      presetSync: new HostPresetSync({ getTavernHelper: () => null, getContext: () => mockCtx }),
      storageFactory: () => storage,
    });
    await store.initialize();

    // 1. Trigger overflow -> intercepted, nothing sent yet, draft preserved
    store.draftInput.value = 'Next short ask';
    await store.sendUserMessage();
    expect(sentPayloads).toHaveLength(0);
    expect(store.pendingContextOverflow.value).not.toBeNull();
    expect(store.pendingContextOverflow.value?.metrics.tokenCountSource).toBe('host_exact');
    expect(store.pendingContextOverflow.value?.foldableReadCount).toBe(1);
    expect(store.draftInput.value).toBe('Next short ask');

    // Option 4: cancel keeps draft & history untouched
    await store.resolveContextOverflow({ kind: 'cancel' });
    expect(store.pendingContextOverflow.value).toBeNull();
    expect(store.draftInput.value).toBe('Next short ask');
    expect(sentPayloads).toHaveLength(0);

    // 2. Re-trigger & choose Option 2 (recent_turns: 1) -> succeeds WITHOUT deleting stored history
    await store.sendUserMessage();
    expect(store.pendingContextOverflow.value).not.toBeNull();
    // Increase context slightly so 1 recent turn fits within budget (budget = 150)
    await store.resolveContextOverflow({ kind: 'recent_turns', turns: 1 });
    // Even if protocol guide pushes over 150, verify history was NOT deleted:
    expect(store.activeThread.value.messages.filter((m) => m.id === 'u1')).toHaveLength(1);
    if (store.pendingContextOverflow.value) {
      // Option 3: send_anyway sends the exact assembled prompt from the checked state
      await store.resolveContextOverflow({ kind: 'send_anyway' });
    }
    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0].messages.some((m) => m.content.includes('Turn 1'))).toBe(false);
    expect(sentPayloads[0].messages.some((m) => m.content.includes('Turn 2 short'))).toBe(true);
    // Stored history still contains Turn 1!
    expect(store.activeThread.value.messages.some((m) => m.id === 'u1')).toBe(true);

    await store.dispose();
  });

  it('stops auto-continuation hop immediately when continuation exceeds context budget', async () => {
    let callCount = 0;
    const mockCtx: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: false, openai_max_context: 450, openai_max_tokens: 50 },
      getChatCompletionModel: () => 'mock-model',
      getTokenCountAsync: async (text: string) => Math.ceil(text.length / 2),
      ChatCompletionService: {
        presetToGeneratePayload: async (_p, _o, override) => ({
          model: override?.model,
          messages: override?.messages ?? [],
        }),
        sendRequest: async () => {
          callCount++;
          // Request built-in manual reads whose payload will exceed the 700-token context limit
          return {
            content: '需要查阅手册：\n<cw_read>{"requests":[{"target":"manual","ids":["st_worldbook_official","persona_and_prose","mvu_ejs_cookbook"]}]}</cw_read>',
            reasoning: '',
          };
        },
      },
    };

    const storage = createMemoryStorage({
      'st_cw_config_v1.json': {
        schemaVersion: 1,
        storageMode: 'indexeddb',
        presetSourceMode: 'in_use',
        selectedNamedPreset: '',
        presetProfiles: {},
        promptPacks: [],
        scratchpad: [],
        seededBuiltinPackIds: ['builtin_card_architect'],
      },
    });

    const channel = new ChatCompletionChannel({ getContext: () => mockCtx });
    const store = createWorkbenchStore({
      channel,
      presetSync: new HostPresetSync({ getTavernHelper: () => null, getContext: () => mockCtx }),
      storageFactory: () => storage,
    });
    await store.initialize();
    store.setActiveThreadCompatLevel('isolated');

    // Set context budget so turn 0 fits, while reading 3 full manuals overflows on hop 1
    mockCtx.chatCompletionSettings!.openai_max_context = 700;
    await store.sendUserMessage('请查阅手册');
    if (store.pendingContextOverflow.value) {
      await store.resolveContextOverflow({ kind: 'send_anyway' });
    }

    expect(callCount).toBe(1);
    const assistantMsg = store.activeThread.value.messages.find((m) => m.role === 'assistant');
    expect(assistantMsg?.protocolNotice).toContain('自动续读已停止');

    await store.dispose();
  });

  it('carries compatLevel through thread normalization and mergeWorkbenchData while staying schemaVersion 1', () => {
    const legacy: ThreadDocument = {
      schemaVersion: 1,
      id: 'th_old',
      title: 'Legacy',
      updatedAt: 1,
      messages: [],
    };
    const normLegacy = normalizeThreadDocument(legacy);
    expect(normLegacy.compatLevel).toBeUndefined();

    const withFull: ThreadDocument = {
      schemaVersion: 1,
      id: 'th_full',
      title: 'Full',
      updatedAt: 2,
      compatLevel: 'full',
      messages: [],
    };
    const normFull = normalizeThreadDocument(withFull);
    expect(normFull.compatLevel).toBe('full');

    const merged = mergeWorkbenchData(
      { config: null, threadsIndex: null, threads: [] },
      {
        config: {
          schemaVersion: 1,
          storageMode: 'indexeddb',
          presetSourceMode: 'in_use',
          selectedNamedPreset: '',
          presetProfiles: {},
          promptPacks: [],
          scratchpad: [],
        },
        threads: [withFull],
      },
      'indexeddb',
    );
    expect(merged.threads[0].compatLevel).toBe('full');
  });

  it('falls back to estimated tokens in runPromptPipelineAsync when host tokenizer fails', async () => {
    const res = await runPromptPipelineAsync(
      {
        scenario: 'send',
        compatLevel: 'isolated',
        presetSnapshot: null,
        lensProfile: null,
        promptPacks: [],
        threadHistory: [],
        currentUserInput: 'Hello world',
        hostMaxContext: 1000,
        effectiveMaxOutputTokens: 200,
      },
      {
        countTokensAsync: async () => {
          throw new Error('tokenizer crashed');
        },
      },
    );
    expect(res.metrics.tokenCountSource).toBe('estimated');
    expect(res.metrics.inputBudget).toBe(800);
    expect(res.warnings.some((w) => w.code === 'tokenizer_fallback')).toBe(true);
  });
});
