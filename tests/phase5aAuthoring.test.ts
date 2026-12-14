// @vitest-environment jsdom
import { oldArchitect, oldWidget } from './legacyPackFixtures';
import { createApp, h, nextTick } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import BlueprintsPane from '@/ui/components/BlueprintsPane.vue';
import ManualsPane from '@/ui/components/ManualsPane.vue';
import MessageItem from '@/ui/components/MessageItem.vue';
import ScratchpadPane from '@/ui/components/ScratchpadPane.vue';
import {
  exportBlueprintsLibraryJson,
  exportSingleBlueprintJson,
  extractBlueprintDraftFromAsset,
  parseImportedBlueprintsJson,
} from '@/domain/authoringBlueprints';
import { BUILTIN_MANUALS, getEffectiveManualContent } from '@/domain/builtinManuals';
import {
  createBuiltinPromptPacks,
  getBuiltinPromptPackById,
  isBuiltinPackOutdatedOrCustomized,
  reconcileBuiltinPackSeeding,
} from '@/domain/builtinPacks';
import {
  buildResidentCardCatalog,
  getBuiltInProtocolGuide,
  getCardTextField,
} from '@/domain/cardCatalogBuilder';
import { computeDiffShrinkWarning, DEFAULT_UNSET_SENTINEL } from '@/domain/diffEngine';
import { decodeTextBuffer, ingestReferenceDocument } from '@/domain/docIngest';
import { extractPlainTextFromDocx } from '@/domain/docxParser';
import { formatLiveAuditionDiagnosticsForChat } from '@/domain/liveFloorDiagnostics';
import { mergeWorkbenchData } from '@/domain/assetMerge';
import { assembleOrderedPrompts, isReadResultFoldedInContext } from '@/domain/promptAssembler';
import {
  executeReadRequests,
  parseAssistantProtocolContent,
} from '@/domain/protocolParser';
import { createDefaultWorldbookEntry } from '@/domain/worldbookDefaults';
import { AssetWriteTransaction } from '@/services/assetWriteTransaction';
import { ChatCompletionChannel } from '@/services/chatCompletionChannel';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import { HostAuditionBridge } from '@/services/hostAuditionBridge';
import { HostPresetSync } from '@/services/hostPresetSync';
import { SnapshotRepository } from '@/services/snapshotRepository';
import type { WorkbenchStorageProvider } from '@/services/storage';
import { createWorkbenchStore } from '@/state/workbenchStore';
import type {
  AuthoringBlueprint,
  BoundAssetState,
  ChatCompletionPayload,
  PromptPack,
  RawCharacterCard,
  RawWorldbookData,
  SillyTavernContext,
  StagingDiffItem,
  ThreadDocument,
  WorkbenchConfigDocument,
  WorkbenchMessage,
} from '@/types';

// --- Synthetic Fixture Helpers ---

function makeMemoryStorage(): WorkbenchStorageProvider {
  const files = new Map<string, string>();
  return {
    mode: 'server_files',
    async loadJson<T>(fileName: string): Promise<T | null> {
      const raw = files.get(fileName);
      return raw === undefined ? null : (JSON.parse(raw) as T);
    },
    async saveJson<T>(fileName: string, data: T): Promise<void> {
      files.set(fileName, JSON.stringify(data));
    },
    async deleteFile(fileName: string): Promise<void> {
      files.delete(fileName);
    },
    async listTrackedFiles(): Promise<string[]> {
      return [...files.keys()].sort();
    },
  };
}

function makeRichCard(overrides: Partial<RawCharacterCard> = {}): RawCharacterCard {
  return {
    avatar: 'Alice.png',
    name: 'Alice',
    description: 'Alice tends the silver observatory tower.',
    personality: 'Calm, observant, mildly ironic.',
    scenario: 'Late autumn in a quiet mountain observatory.',
    first_mes: 'Alice looks up from the brass astrolabe.',
    mes_example: '<START>\n{{char}}: The lenses are frost-free tonight.',
    creatorcomment: 'Author notes v1',
    tags: ['fantasy', 'observatory'],
    fav: true,
    chat: 'Alice - 2026-01-01',
    data: {
      name: 'Alice',
      description: 'Alice tends the silver observatory tower.',
      personality: 'Calm, observant, mildly ironic.',
      scenario: 'Late autumn in a quiet mountain observatory.',
      first_mes: 'Alice looks up from the brass astrolabe.',
      mes_example: '<START>\n{{char}}: The lenses are frost-free tonight.',
      system_prompt: 'Keep replies grounded in sensory detail.',
      post_history_instructions: 'Maintain narrative continuity.',
      creator_notes: 'Author notes v1',
      creator: 'TestAuthor',
      character_version: '1.0.0',
      tags: ['fantasy', 'observatory'],
      alternate_greetings: ['Second greeting for Alice.'],
      extensions: {
        world: 'Alice_WB',
        fav: true,
        depth_prompt: {
          prompt: 'Remember Alice carries a brass pocket watch.',
          depth: 4,
          role: 'system',
        },
        regex_scripts: [],
        tavern_helper: {
          scripts: [],
          variables: { mood: 50 },
        },
      },
    },
    ...overrides,
  };
}

function makeRichWorldbook(): RawWorldbookData {
  return {
    entries: {
      '0': createDefaultWorldbookEntry(0, {
        key: ['observatory', 'astrolabe'],
        keysecondary: ['night', 'lens'],
        comment: 'Alice Observatory Lore',
        content: 'The observatory sits above the cedar ridge.',
        constant: false,
        selective: true,
        selectiveLogic: 0,
        order: 100,
        position: 1,
        disable: false,
        sticky: 3,
        group: 'location_group',
      }),
      '1': createDefaultWorldbookEntry(1, {
        key: [],
        keysecondary: [],
        comment: 'Core World Rule',
        content: 'Magic requires starlight.',
        constant: true,
        order: 50,
        position: 0,
        disable: false,
      }),
    },
  };
}

function makeRichAsset(
  card = makeRichCard(),
  worldbook: RawWorldbookData | null = makeRichWorldbook(),
  primaryWorldbookName = 'Alice_WB',
): BoundAssetState {
  return {
    avatar: card.avatar || 'Alice.png',
    card,
    cardFingerprint: 'fp_card',
    primaryWorldbookName,
    primaryWorldbookStatus: worldbook ? 'loaded' : primaryWorldbookName ? 'missing' : 'none',
    worldbook,
    worldbookFingerprint: worldbook ? 'fp_wb' : '',
    loadedAt: Date.now(),
    externalModified: false,
  };
}

async function compressDeflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  void writer.write(copy);
  void writer.close();
  const ab = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(ab);
}

/**
 * Builds a minimal valid synthetic ZIP archive in memory using native Web Streams
 * supporting both STORED (method 0) and DEFLATE (method 8).
 */
async function buildSyntheticZip(
  entries: Array<{ name: string; data: Uint8Array; method: 0 | 8 }>,
): Promise<ArrayBuffer> {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const compressed =
      entry.method === 8 ? await compressDeflateRaw(entry.data) : entry.data;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lView = new DataView(localHeader.buffer);
    lView.setUint32(0, 0x04034b50, true);
    lView.setUint16(4, 20, true);
    lView.setUint16(6, 0, true);
    lView.setUint16(8, entry.method, true);
    lView.setUint32(18, compressed.byteLength, true);
    lView.setUint32(22, entry.data.byteLength, true);
    lView.setUint16(26, nameBytes.length, true);
    lView.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, compressed);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cView = new DataView(centralHeader.buffer);
    cView.setUint32(0, 0x02014b50, true);
    cView.setUint16(4, 20, true);
    cView.setUint16(6, 20, true);
    cView.setUint16(10, entry.method, true);
    cView.setUint32(20, compressed.byteLength, true);
    cView.setUint32(24, entry.data.byteLength, true);
    cView.setUint16(28, nameBytes.length, true);
    cView.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);
    centralParts.push(centralHeader);

    offset += localHeader.byteLength + compressed.byteLength;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const eView = new DataView(eocd.buffer);
  eView.setUint32(0, 0x06054b50, true);
  eView.setUint16(8, entries.length, true);
  eView.setUint16(10, entries.length, true);
  eView.setUint32(12, centralSize, true);
  eView.setUint32(16, offset, true);

  const totalSize = offset + centralSize + eocd.byteLength;
  const out = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, cursor);
    cursor += part.byteLength;
  }
  return out.buffer;
}

// ============================================================================
// Tests
// ============================================================================

describe('Phase 5A — Context Budgets, Output Limit Guard & Lossless Continue', () => {
  it('supports configurable soft caps and unlimited pass-through (preserving nonce boundary) across read, catalog & diagnostics', () => {
    const hugeBody = 'A'.repeat(20_000);
    const card = makeRichCard();
    card.description = hugeBody;
    card.data!.description = hugeBody;
    const asset = makeRichAsset(card);

    // 1. <cw_read> soft cap default is now 48,000 (> 20,000, so NOT truncated!)
    const defaultRead = executeReadRequests(
      [{ target: 'card_fields', fields: ['description'] }],
      asset,
    );
    expect(defaultRead.truncated).toBe(false);
    expect(defaultRead.content).toContain(hugeBody);
    expect(defaultRead.content).toMatch(/<<<CW_READ_DATA_[a-z0-9]+>>>/);
    expect(defaultRead.content).toMatch(/<<<END_CW_READ_DATA_[a-z0-9]+>>>/);

    // Custom smaller cap truncates cleanly
    const cappedRead = executeReadRequests(
      [{ target: 'card_fields', fields: ['description'] }],
      asset,
      { maxChars: 1500 },
    );
    expect(cappedRead.truncated).toBe(true);
    expect(cappedRead.content).toContain('查阅正文超出软上限 1500 字');

    // Unlimited pass-through bypasses small cap AND preserves nonce boundary
    const unlimitedRead = executeReadRequests(
      [{ target: 'card_fields', fields: ['description'] }],
      asset,
      { maxChars: 1500, unlimited: true },
    );
    expect(unlimitedRead.truncated).toBe(false);
    expect(unlimitedRead.content).toContain(hugeBody);
    expect(unlimitedRead.content).toMatch(/<<<CW_READ_DATA_[a-z0-9]+>>>/);
    expect(unlimitedRead.content).toMatch(/<<<END_CW_READ_DATA_[a-z0-9]+>>>/);

    // 2. Resident card catalog exposes order, sec(...), group, sticky and respects unlimited
    const catalog = buildResidentCardCatalog(asset, { maxChars: 400, unlimited: true });
    expect(catalog.truncated).toBe(false);
    expect(catalog.text).toContain('order:100');
    expect(catalog.text).toContain('sec(');
    expect(catalog.text).toContain('group:location_group');
    expect(catalog.text).toContain('sticky:3');

    // 3. Diagnostics respects soft cap and unlimited
    const longUpdateBlock = `<UpdateVariable>${'B'.repeat(3000)}</UpdateVariable>`;
    const richAnalysis = {
      floor: {
        floorIndex: 1,
        name: 'Alice',
        isUser: false,
        isSystem: false,
        swipeId: 0,
        swipeCount: 1,
        messageText: 'Test reply',
        updateVariableBlocks: [longUpdateBlock],
        hasUpdateCommands: true,
        statData: { mood: 50 },
        displayData: null,
        deltaData: null,
        hasVariables: true,
      },
      previousVarFloorIndex: 0,
      varDiffs: [],
      schemaIssues: [],
      anomalies: [],
    };
    const diagText = formatLiveAuditionDiagnosticsForChat({
      cardName: 'Alice',
      avatar: 'Alice.png',
      chatId: 'test',
      isWorkbenchTest: true,
      analysis: richAnalysis,
      dryRunReport: null,
      userNote: 'C'.repeat(500),
      maxChars: 600,
    });
    expect(diagText).toContain('诊断摘要已按上限裁剪');

    const diagUnlimited = formatLiveAuditionDiagnosticsForChat({
      cardName: 'Alice',
      avatar: 'Alice.png',
      chatId: 'test',
      isWorkbenchTest: true,
      analysis: richAnalysis,
      dryRunReport: null,
      userNote: 'C'.repeat(2000),
      maxChars: 600,
      unlimited: true,
    });
    expect(diagUnlimited).not.toContain('诊断摘要已按上限裁剪');
    expect(diagUnlimited).toContain(longUpdateBlock);
    expect(diagUnlimited).toContain('C'.repeat(2000));
  });

  it('overrides only request payload max_tokens without mutating host settings, detects length finish_reason, and heals split <cw_patch> on continue', async () => {
    const capturedPayloads: ChatCompletionPayload[] = [];
    let callIdx = 0;

    const hostSettings = {
      chat_completion_source: 'openai',
      openai_model: 'mock-model',
      openai_max_tokens: 4096,
      stream_openai: false,
    };

    const mockContext: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: hostSettings,
      getChatCompletionModel: () => 'mock-model',
      ChatCompletionService: {
        presetToGeneratePayload: vi.fn(async (_preset, _overridePreset, overridePayload) => ({
          messages: (overridePayload?.messages ?? []) as ChatCompletionPayload['messages'],
          model: 'mock-model',
          max_tokens:
            typeof overridePayload?.max_tokens === 'number'
              ? overridePayload.max_tokens
              : hostSettings.openai_max_tokens,
          stream: false,
        })),
        sendRequest: vi.fn(async (payload: ChatCompletionPayload) => {
          capturedPayloads.push(JSON.parse(JSON.stringify(payload)));
          callIdx += 1;
          if (callIdx === 1) {
            return {
              content:
                '开始改卡：\n<cw_patch>{"ops":[{"kind":"card_field_update","field":"personality","edit":{"mode":"full","value":"Sharp and',
              finish_reason: 'length',
            };
          }
          return {
            content: ' observant."}}]}</cw_patch>\n已完成。',
            finish_reason: 'stop',
          };
        }),
      },
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      getWorldInfoNames: () => ['Alice_WB'],
      updateWorldInfoList: vi.fn(async () => undefined),
      getOneCharacter: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
    };

    const channel = new ChatCompletionChannel({ getContext: () => mockContext });
    const info = channel.getEffectiveMaxTokensInfo(16384);
    expect(info.hostMaxTokens).toBe(4096);
    expect(info.effectiveMaxTokens).toBe(16384);
    expect(info.isOverridden).toBe(true);

    const storage = makeMemoryStorage();
    const asset = makeRichAsset();
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: ['Alice_WB'] }), { status: 200 });
      }
      if (url === '/api/characters/get') {
        return new Response(JSON.stringify(asset.card), { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(asset.worldbook), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;

    const hostAssetBridge = new HostAssetBridge({ fetchImpl, getContext: () => mockContext });
    const store = createWorkbenchStore({
      storageFactory: () => storage,
      channel,
      hostAssetBridge,
      hostAuditionBridge: new HostAuditionBridge({ hostAssetBridge }),
      presetSync: new HostPresetSync({
        getTavernHelper: () => null,
        getContext: () => mockContext,
      }),
    });

    await store.initialize();
    store.updateContextBudget({ maxOutputTokensOverride: 16384 });
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');
    store.setAuthoringMode('patch');

    await store.sendUserMessage('请修改 personality');

    // Host settings were NEVER mutated!
    expect(hostSettings.openai_max_tokens).toBe(4096);
    expect(capturedPayloads[0].max_tokens).toBe(16384);

    const assistantMsg = store.activeThread.value.messages.find((m) => m.role === 'assistant')!;
    expect(assistantMsg.truncatedByLength).toBe(true);
    expect(assistantMsg.finishReason).toBe('length');
    expect(store.stagingDiffItems.value).toHaveLength(0);

    // One-click continue seamlessly appends suffix and heals the split <cw_patch>!
    await store.continueAssistantMessage(assistantMsg.id);

    expect(assistantMsg.truncatedByLength).toBeFalsy();
    expect(assistantMsg.finishReason).toBe('stop');
    expect(assistantMsg.content).toContain('Sharp and observant.');
    expect(store.stagingDiffItems.value).toHaveLength(1);
    expect(store.stagingDiffItems.value[0].op.kind).toBe('card_field_update');
    if (store.stagingDiffItems.value[0].op.kind === 'card_field_update') {
      expect(store.stagingDiffItems.value[0].op.field).toBe('personality');
    }

    await store.dispose();
  });
});

describe('Phase 5A — 7-Layer Volatility Assembly, 8 Finalized Packs & 6 On-Demand Manuals', () => {
  it('assembles all 7 layers in strict ascending volatility order and supports recent-N <cw_read> retention + manual collapse', () => {
    const bp: AuthoringBlueprint = {
      id: 'bp_1',
      name: 'Observatory Skeleton',
      content: 'Slot 6 blueprint guidance',
      updatedAt: 1,
    };

    const packs: PromptPack[] = [
      {
        id: 'p_before',
        name: 'BeforePack',
        category: 'Test',
        enabled: true,
        order: 10,
        role: 'system',
        placement: 'before_history',
        content: 'SLOT2_BEFORE_PACK',
        quickPrompts: [],
        updatedAt: 1,
      },
      {
        id: 'p_after',
        name: 'AfterPack',
        category: 'Test',
        enabled: true,
        order: 20,
        role: 'system',
        placement: 'after_history',
        content: 'SLOT6_AFTER_PACK',
        quickPrompts: [],
        updatedAt: 1,
      },
      {
        id: 'p_post',
        name: 'PostPack',
        category: 'Test',
        enabled: true,
        order: 30,
        role: 'system',
        placement: 'post_user',
        content: 'SLOT7_POST_PACK',
        quickPrompts: [],
        updatedAt: 1,
      },
    ];

    const history: WorkbenchMessage[] = [
      { id: 'u1', role: 'user', kind: 'chat', content: 'Turn 1', createdAt: 1, status: 'done' },
      {
        id: 'r1',
        role: 'user',
        kind: 'read_result',
        readTurnRootId: 'u1',
        readSummary: 'T1 read',
        content: 'TURN1_READ_BODY',
        createdAt: 2,
        status: 'done',
      },
      { id: 'a1', role: 'assistant', kind: 'chat', content: 'A1', createdAt: 3, status: 'done' },
      { id: 'u2', role: 'user', kind: 'chat', content: 'Turn 2', createdAt: 4, status: 'done' },
      {
        id: 'r2',
        role: 'user',
        kind: 'read_result',
        readTurnRootId: 'u2',
        readSummary: 'T2 read',
        content: 'TURN2_READ_BODY',
        collapsedInContext: true,
        createdAt: 5,
        status: 'done',
      },
      { id: 'a2', role: 'assistant', kind: 'chat', content: 'A2', createdAt: 6, status: 'done' },
    ];

    // Default retainRecentReadTurns = 4 keeps r1 intact, while r2 is manually collapsed
    expect(isReadResultFoldedInContext(history, 1)).toBe(false);
    expect(isReadResultFoldedInContext(history, 4)).toBe(true);

    const assembled = assembleOrderedPrompts({
      presetSnapshot: null,
      lensProfile: null,
      promptPacks: packs,
      protocolGuide: 'SLOT3_PROTOCOL',
      confirmedScratchpad: 'SLOT4_CONFIRMED',
      residentCardCatalog: 'SLOT4_CATALOG',
      threadHistory: history,
      activeBlueprint: bp,
      currentUserInput: 'SLOT7_USER_INPUT',
    });

    const sources = assembled.items.map((i) => i.source);
    const idxBeforePack = sources.indexOf('pack_before_history');
    const idxProtocol = sources.indexOf('protocol_guide');
    const idxScratch = sources.indexOf('confirmed_scratchpad');
    const idxCatalog = sources.indexOf('card_catalog');
    const idxFirstHistory = sources.indexOf('history');
    const idxBlueprint = sources.indexOf('blueprint');
    const idxAfterPack = sources.indexOf('pack_after_history');
    const idxUser = sources.indexOf('user_input');
    const idxPostPack = sources.indexOf('pack_post_user');

    expect(idxBeforePack).toBeLessThan(idxProtocol);
    expect(idxProtocol).toBeLessThan(idxScratch);
    expect(idxScratch).toBeLessThan(idxCatalog);
    expect(idxCatalog).toBeLessThan(idxFirstHistory);
    expect(idxFirstHistory).toBeLessThan(idxBlueprint);
    expect(idxBlueprint).toBeLessThan(idxAfterPack);
    expect(idxAfterPack).toBeLessThan(idxUser);
    expect(idxUser).toBeLessThan(idxPostPack);

    const joined = assembled.orderedPrompts.map((p) => p.content).join('\n');
    expect(joined).toContain('TURN1_READ_BODY');
    expect(joined).not.toContain('TURN2_READ_BODY');
  });

  it('seeds exact 8 finalized built-in packs, upgrades unmodified packs in-place, retires unmodified builtin_mvu_widget_spec, preserves customized packs, and never resurrects deleted packs', () => {
    const fresh = createBuiltinPromptPacks();
    expect(fresh).toHaveLength(8);
    expect(fresh.filter((p) => p.enabled).map((p) => p.id)).toEqual(['builtin_card_architect']);
    expect(getBuiltinPromptPackById('builtin_output_format_guard')?.placement).toBe('post_user');
    expect(getBuiltinPromptPackById('builtin_worldbook_spec')?.placement).toBe('after_history');
    expect(getBuiltinPromptPackById('builtin_mvu_zod_workflow')?.content).toContain('<JSONPatch>');

    const legacyPacks: PromptPack[] = [
      { ...oldArchitect, enabled: false },
      {
        id: 'builtin_worldbook_spec',
        name: 'My Custom Worldbook Rules',
        category: '自定义',
        enabled: true,
        order: 20,
        role: 'system',
        placement: 'before_history',
        content: 'MY PERSONAL CUSTOM CONTENT',
        quickPrompts: [],
        builtin: true,
        updatedAt: 999_999,
      },
      oldWidget,
    ];

    const reconciled = reconcileBuiltinPackSeeding(legacyPacks, [
      'builtin_card_architect',
      'builtin_worldbook_spec',
      'builtin_greetings_workshop', // deleted by user!
      'builtin_mvu_widget_spec',
    ]);

    const architect = reconciled.packs.find((p) => p.id === 'builtin_card_architect')!;
    expect(architect.content).toBe(getBuiltinPromptPackById('builtin_card_architect')!.content);
    expect(architect.enabled).toBe(false);

    const customWb = reconciled.packs.find((p) => p.id === 'builtin_worldbook_spec')!;
    expect(customWb.content).toBe('MY PERSONAL CUSTOM CONTENT');
    expect(isBuiltinPackOutdatedOrCustomized(customWb)).toBe(true);
    expect(isBuiltinPackOutdatedOrCustomized(architect)).toBe(false);

    expect(reconciled.packs.some((p) => p.id === 'builtin_mvu_widget_spec')).toBe(false);
    expect(reconciled.packs.some((p) => p.id === 'builtin_greetings_workshop')).toBe(false);
    expect(reconciled.packs.some((p) => p.id === 'builtin_status_bar_studio')).toBe(true);
    expect(reconciled.packs.some((p) => p.id === 'builtin_micro_ui_studio')).toBe(true);
    expect(reconciled.packs.some((p) => p.id === 'builtin_full_card_review')).toBe(true);
    expect(reconciled.packs.some((p) => p.id === 'builtin_output_format_guard')).toBe(true);
  });

  it('supports <cw_read> target="manual" (6 official manuals + custom override, even unbound) and target="archived_history"', () => {
    expect(BUILTIN_MANUALS).toHaveLength(6);
    expect(getBuiltInProtocolGuide('brainstorm')).toContain('st_worldbook_official');
    expect(getBuiltInProtocolGuide('patch')).toContain('card_variables_patch');

    // Read official manual with asset === null (unbound brainstorming!)
    const officialRes = executeReadRequests(
      [{ target: 'manual', ids: ['st_worldbook_official'] }],
      null,
    );
    expect(officialRes.content).toContain('@@private');
    expect(officialRes.content).toContain('scanDepth');

    // Read custom overridden manual
    const customRes = executeReadRequests(
      [{ target: 'manual', ids: ['persona_and_prose'] }],
      null,
      { manualOverrides: { persona_and_prose: 'CUSTOM MANUAL BODY FOR ALICE' } },
    );
    expect(customRes.content).toContain('CUSTOM MANUAL BODY FOR ALICE');
    expect(
      getEffectiveManualContent('persona_and_prose', { persona_and_prose: 'X' })?.isOverridden,
    ).toBe(true);

    // Read archived_history by turnRange
    const msgs: WorkbenchMessage[] = [
      { id: 'u1', role: 'user', kind: 'chat', content: 'Early brainstorm turn 1', createdAt: 1, status: 'done' },
      { id: 'a1', role: 'assistant', kind: 'chat', content: 'Early reply 1', createdAt: 2, status: 'done' },
      { id: 'u2', role: 'user', kind: 'chat', content: 'Turn 2 question', createdAt: 3, status: 'done' },
      { id: 'a2', role: 'assistant', kind: 'chat', content: 'Turn 2 answer', createdAt: 4, status: 'done' },
    ];
    const archivedRes = executeReadRequests(
      [{ target: 'archived_history', turnRange: [1, 1] }],
      null,
      { threadMessages: msgs },
    );
    expect(archivedRes.content).toContain('Early brainstorm turn 1');
    expect(archivedRes.content).toContain('Early reply 1');
    expect(archivedRes.content).not.toContain('Turn 2 question');
  });
});

describe('Phase 5A — Authoring Blueprints, 4-State Scratchpad & Merge Carry-Through', () => {
  it('extracts a character-name-stripped blueprint draft from a bound card and round-trips export/import & backup merge', () => {
    const asset = makeRichAsset();
    const draft = extractBlueprintDraftFromAsset(asset);
    expect(draft.name).not.toContain('Alice');
    expect(draft.content).not.toContain('Alice');
    expect(draft.content).toContain('{{char}}');
    expect(draft.content).toContain('location_group');

    const bp: AuthoringBlueprint = {
      id: 'bp_alpha',
      name: 'Observatory Skeleton',
      description: 'Slow-burn skeleton',
      content: draft.content,
      updatedAt: 100,
    };

    const singleParsed = parseImportedBlueprintsJson(exportSingleBlueprintJson(bp));
    expect(singleParsed.ok).toBe(true);
    if (singleParsed.ok) {
      expect(singleParsed.blueprints[0].name).toBe('Observatory Skeleton');
    }

    const libParsed = parseImportedBlueprintsJson(exportBlueprintsLibraryJson([bp]));
    expect(libParsed.ok).toBe(true);

    const localCfg: WorkbenchConfigDocument = {
      schemaVersion: 1,
      storageMode: 'server_files',
      presetSourceMode: 'in_use',
      selectedNamedPreset: '',
      presetProfiles: {},
      promptPacks: createBuiltinPromptPacks(),
      scratchpad: [{ id: 's1', title: 'Locked Rule', content: 'Use slow burn', status: 'confirmed', updatedAt: 10 }],
      authoringBlueprints: [bp],
      manualOverrides: { doc_extract: 'Local override' },
      mountConfirmedScratchpad: true,
    };
    const incomingCfg: WorkbenchConfigDocument = {
      ...localCfg,
      scratchpad: [
        { id: 's2', title: 'Idea', content: 'Maybe add rival', status: 'proposed', updatedAt: 20 },
      ],
      authoringBlueprints: [
        { id: 'bp_beta', name: 'Second BP', content: 'B', updatedAt: 200 },
      ],
      manualOverrides: { multi_npc: 'Incoming override' },
    };

    const tLocal: ThreadDocument = {
      schemaVersion: 1,
      id: 'th_1',
      title: 'T',
      updatedAt: 10,
      activeBlueprintId: 'bp_alpha',
      messages: [
        {
          id: 'm1',
          role: 'user',
          kind: 'chat',
          content: 'Hi',
          createdAt: 1,
          status: 'done',
          attachments: [
            {
              id: 'att_1',
              fileName: 'notes.md',
              fileType: 'md',
              charCount: 5,
              content: 'Hello',
              collapsed: false,
            },
          ],
        },
      ],
    };

    const merged = mergeWorkbenchData(
      {
        config: localCfg,
        threadsIndex: {
          schemaVersion: 1,
          activeThreadId: 'th_1',
          threads: [{ id: 'th_1', title: 'T', updatedAt: 10, messageCount: 1 }],
        },
        threads: [tLocal],
      },
      {
        config: incomingCfg,
        threads: [{ ...tLocal, updatedAt: 5, activeBlueprintId: null }],
      },
      'server_files',
    );

    expect((merged.config.authoringBlueprints ?? []).map((b) => b.id).sort()).toEqual([
      'bp_alpha',
      'bp_beta',
    ]);
    expect(merged.config.scratchpad.find((s) => s.id === 's1')?.status).toBe('confirmed');
    expect(merged.config.scratchpad.find((s) => s.id === 's2')?.status).toBe('proposed');
    expect(merged.config.manualOverrides).toEqual({
      doc_extract: 'Local override',
      multi_npc: 'Incoming override',
    });
    expect(merged.threads[0].activeBlueprintId).toBe('bp_alpha');
    expect(merged.threads[0].messages[0].attachments?.[0].fileName).toBe('notes.md');
  });
});

describe('Phase 5A — Full Card/WB Protocol, Auto-Create WB, Script Fence Strip, Shrink Warning & Bubble Quick Apply', () => {
  it('supports all 12 card fields, official WB extra match sources & aliases, code-fence stripping, auto-creating WB & rollback', async () => {
    const diskCards = new Map<string, RawCharacterCard>();
    const diskWorldbooks = new Map<string, RawWorldbookData>();
    const cardNoWb = makeRichCard();
    cardNoWb.data!.extensions!.world = '';
    diskCards.set('Alice.png', JSON.parse(JSON.stringify(cardNoWb)));

    const mockContext: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      getWorldInfoNames: () => [...diskWorldbooks.keys()],
      updateWorldInfoList: vi.fn(async () => undefined),
      saveWorldInfo: vi.fn(async (name: string, data: RawWorldbookData) => {
        diskWorldbooks.set(name, JSON.parse(JSON.stringify(data)));
      }),
      reloadWorldInfoEditor: vi.fn(),
      getOneCharacter: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
    };

    const deepMerge = (target: Record<string, unknown>, patch: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(patch)) {
        if (v === DEFAULT_UNSET_SENTINEL) {
          delete target[k];
        } else if (v && typeof v === 'object' && !Array.isArray(v)) {
          if (!target[k] || typeof target[k] !== 'object' || Array.isArray(target[k])) {
            target[k] = {};
          }
          deepMerge(target[k] as Record<string, unknown>, v as Record<string, unknown>);
        } else {
          target[k] = JSON.parse(JSON.stringify(v));
        }
      }
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: [...diskWorldbooks.keys()] }), {
          status: 200,
        });
      }
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/merge-attributes') {
        const c = diskCards.get(body.avatar)!;
        const copy = JSON.parse(JSON.stringify(body));
        delete copy.avatar;
        deepMerge(c as unknown as Record<string, unknown>, copy);
        return new Response('OK', { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        const wb = diskWorldbooks.get(body.name);
        return wb ? new Response(JSON.stringify(wb), { status: 200 }) : new Response(JSON.stringify({ entries: {} }), { status: 200 });
      }
      if (url === '/api/worldinfo/edit') {
        diskWorldbooks.set(body.name, JSON.parse(JSON.stringify(body.data)));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const storage = makeMemoryStorage();
    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => mockContext });
    const snapRepo = new SnapshotRepository(storage);
    const tx = new AssetWriteTransaction(bridge, () => snapRepo);

    const unboundWbAsset = makeRichAsset(JSON.parse(JSON.stringify(cardNoWb)), null, '');
    const patchContent = `<cw_patch>${JSON.stringify({
      ops: [
        { kind: 'card_field_update', field: 'name', edit: { mode: 'full', value: 'Alice V2' } },
        { kind: 'card_field_update', field: 'system_prompt', edit: { mode: 'full', value: 'Updated system prompt.' } },
        {
          kind: 'card_field_update',
          field: 'depth_prompt',
          edit: { mode: 'full', value: 'Keep pocket watch ticking.' },
          depthPromptMeta: { depth: 2, role: 'user' },
        },
        { kind: 'card_field_update', field: 'tags', edit: { mode: 'full', value: 'sci-fi, mystery' } },
        {
          kind: 'worldbook_add',
          fields: {
            comment: 'Persona Triggered Lore',
            keys: ['star', 'chart'],
            secondary_keys: ['map'],
            selective: true,
            selective_logic: 3,
            match_persona_description: true,
            scan_depth: null,
            sticky: 4,
            cooldown: 2,
            delay: 1,
            delay_until_recursion: 1,
            outlet_name: 'LoreOutlet',
            triggers: ['normal', 'continue'],
            enabled: true,
            content: 'Detailed star chart entry.',
          },
        },
        {
          kind: 'card_script_add',
          script: {
            name: 'HelperScript',
            enabled: true,
            content: '```ts\nconsole.log("hello alice");\n```',
          },
        },
        {
          kind: 'card_variables_patch',
          set: { affinity: 10 },
          unsetKeys: ['mood'],
        },
      ],
    })}</cw_patch>`;

    const parsed = parseAssistantProtocolContent(patchContent, 'patch', unboundWbAsset, 'msg_bubble');
    expect(parsed.patchErrors).toEqual([]);
    expect(parsed.stagedItems).toHaveLength(7);

    const scriptOp = parsed.stagedItems.find((i) => i.op.kind === 'card_script_add')!.op;
    if (scriptOp.kind === 'card_script_add') {
      expect(scriptOp.script.content).toBe('console.log("hello alice");');
    }

    const wbOp = parsed.stagedItems.find((i) => i.op.kind === 'worldbook_add')!.op;
    if (wbOp.kind === 'worldbook_add') {
      expect(wbOp.fields.key).toEqual(['star', 'chart']);
      expect(wbOp.fields.keysecondary).toEqual(['map']);
      expect(wbOp.fields.selectiveLogic).toBe(3);
      expect(wbOp.fields.matchPersonaDescription).toBe(true);
      expect(wbOp.fields.sticky).toBe(4);
      expect(wbOp.fields.cooldown).toBe(2);
      expect(wbOp.fields.delay).toBe(1);
      expect(wbOp.fields.delayUntilRecursion).toBe(1);
      expect(wbOp.fields.outletName).toBe('LoreOutlet');
      expect(wbOp.fields.triggers).toEqual(['normal', 'continue']);
      expect(wbOp.fields.disable).toBe(false);
    }

    const outcome = await tx.executeOps({
      avatar: 'Alice.png',
      items: parsed.stagedItems,
      snapshotLabel: 'Before full patch',
    });
    expect(outcome.status).toBe('ok');
    if (outcome.status !== 'ok') return;

    expect(getCardTextField(outcome.freshAsset.card, 'name')).toBe('Alice V2');
    expect(getCardTextField(outcome.freshAsset.card, 'system_prompt')).toBe('Updated system prompt.');
    expect(getCardTextField(outcome.freshAsset.card, 'depth_prompt')).toBe('Keep pocket watch ticking.');
    expect(outcome.freshAsset.card.data?.extensions?.depth_prompt?.depth).toBe(2);
    expect(outcome.freshAsset.card.data?.extensions?.depth_prompt?.role).toBe('user');
    expect(outcome.freshAsset.card.data?.tags).toEqual(['sci-fi', 'mystery']);
    expect(outcome.freshAsset.primaryWorldbookStatus).toBe('loaded');
    expect(outcome.freshAsset.primaryWorldbookName).toBe('Alice_WB');
    expect(diskWorldbooks.get('Alice_WB')?.entries['0'].matchPersonaDescription).toBe(true);

    const preSnap = await snapRepo.loadSnapshotDocument('Alice.png', outcome.preWriteSnapshotId!);
    const rb = await tx.executeRollback({ avatar: 'Alice.png', snapshotDoc: preSnap! });
    expect(rb.status).toBe('ok');
    const restored = diskCards.get('Alice.png')!;
    expect(restored.data?.name).toBe('Alice');
    expect(restored.data?.system_prompt).toBe('Keep replies grounded in sensory detail.');
    expect(restored.data?.tags).toEqual(['fantasy', 'observatory']);
    expect(restored.fav).toBe(true);
    expect(restored.chat).toBe('Alice - 2026-01-01');

    expect(computeDiffShrinkWarning('x'.repeat(150), 'x'.repeat(10)).isShrunk).toBe(false);
    const shrunk = computeDiffShrinkWarning('x'.repeat(300), 'x'.repeat(120));
    expect(shrunk.isShrunk).toBe(true);
    expect(shrunk.beforeChars).toBe(300);
    expect(shrunk.afterChars).toBe(120);
    expect(shrunk.ratioPercent).toBe(40);
    expect(computeDiffShrinkWarning('x'.repeat(300), 'x'.repeat(210)).isShrunk).toBe(false);
  });

  it('applies only the targeted bubble diffs via store.applyDiffItemsByMessageId through the full transaction guard', async () => {
    const diskCards = new Map<string, RawCharacterCard>([['Alice.png', makeRichCard()]]);
    const diskWorldbooks = new Map<string, RawWorldbookData>([['Alice_WB', makeRichWorldbook()]]);
    const mockContext: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      getWorldInfoNames: () => [...diskWorldbooks.keys()],
      updateWorldInfoList: vi.fn(async () => undefined),
      saveWorldInfo: vi.fn(async (name: string, data: RawWorldbookData) => {
        diskWorldbooks.set(name, JSON.parse(JSON.stringify(data)));
      }),
      getOneCharacter: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
    };
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: [...diskWorldbooks.keys()] }), {
          status: 200,
        });
      }
      if (url === '/api/characters/get') {
        return new Response(JSON.stringify(diskCards.get(body.avatar_url)), { status: 200 });
      }
      if (url === '/api/characters/merge-attributes') {
        const c = diskCards.get(body.avatar)!;
        if (body.scenario !== undefined) c.scenario = body.scenario;
        if (body.data?.scenario !== undefined) c.data!.scenario = body.data.scenario;
        return new Response('OK', { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWorldbooks.get(body.name)), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const storage = makeMemoryStorage();
    const hostAssetBridge = new HostAssetBridge({ fetchImpl, getContext: () => mockContext });
    const store = createWorkbenchStore({
      storageFactory: () => storage,
      hostAssetBridge,
      hostAuditionBridge: new HostAuditionBridge({ hostAssetBridge }),
      presetSync: new HostPresetSync({
        getTavernHelper: () => null,
        getContext: () => mockContext,
      }),
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');

    const itemA: StagingDiffItem = {
      id: 'd_a',
      sourceMessageId: 'msg_A',
      targetAvatar: 'Alice.png',
      op: {
        kind: 'card_field_update',
        field: 'scenario',
        expectedBefore: 'Late autumn in a quiet mountain observatory.',
        edit: { mode: 'full', value: 'Winter solstice in the observatory.' },
      },
      summary: 'Update scenario',
      selected: false,
      status: 'pending',
      createdAt: 1,
      updatedAt: 1,
    };
    const itemB: StagingDiffItem = {
      id: 'd_b',
      sourceMessageId: 'msg_B',
      targetAvatar: 'Alice.png',
      op: {
        kind: 'card_field_update',
        field: 'personality',
        expectedBefore: 'Calm, observant, mildly ironic.',
        edit: { mode: 'full', value: 'Should NOT be applied yet.' },
      },
      summary: 'Update personality',
      selected: true,
      status: 'pending',
      createdAt: 2,
      updatedAt: 2,
    };

    store.stageDiffItems([itemA, itemB]);
    const res = await store.applyDiffItemsByMessageId('msg_A');
    expect(res.status).toBe('ok');
    expect(diskCards.get('Alice.png')!.data?.scenario).toBe('Winter solstice in the observatory.');
    expect(store.stagingDiffItems.value.find((i) => i.id === 'd_a')?.status).toBe('applied');
    expect(store.stagingDiffItems.value.find((i) => i.id === 'd_b')?.status).toBe('pending');

    store.addPendingAttachment({
      id: 'att_temp',
      fileName: 'ref.txt',
      fileType: 'txt',
      charCount: 4,
      content: 'test',
      collapsed: false,
    });
    expect(store.pendingAttachments.value).toHaveLength(1);
    await store.dispose();
    expect(store.pendingAttachments.value).toHaveLength(0);
  });
});

describe('Phase 5A — Zero-Dependency Reference Doc Ingest (UTF-8, GB18030 & Native ZIP .docx)', () => {
  it('decodes UTF-8, UTF-8 BOM, and raw GB18030 Chinese bytes without garbling', () => {
    const utf8Bytes = new TextEncoder().encode('你好，Alice！\r\nLine 2');
    const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8Bytes]);
    const bomDecoded = decodeTextBuffer(bomBytes);
    expect(bomDecoded.encoding).toBe('utf-8-bom');
    expect(bomDecoded.text).toBe('你好，Alice！\nLine 2');

    // Genuine GB18030/GBK bytes for "中文设定" (中=D6 D0, 文=CE C4, 设=C9 E8, 定=B6 A8)
    const gbkBytes = new Uint8Array([0xd6, 0xd0, 0xce, 0xc4, 0xc9, 0xe8, 0xb6, 0xa8]);
    const gbkDecoded = decodeTextBuffer(gbkBytes);
    expect(gbkDecoded.encoding).toBe('gb18030');
    expect(gbkDecoded.text).toBe('中文设定');
  });

  it('extracts clean paragraphs from synthetic .docx ZIP files for both DEFLATE (method 8) and STORED (method 0)', async () => {
    const docXml = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
      '  <w:body>',
      '    <w:p><w:r><w:t>第一章：星象台</w:t></w:r></w:p>',
      '    <w:p><w:r><w:t>Alice &amp; Bob&#x2014;测试</w:t><w:tab/><w:t>备注&lt;1&gt;</w:t><w:br/><w:t>第二行</w:t></w:r></w:p>',
      '  </w:body>',
      '</w:document>',
    ].join('');
    const xmlBytes = new TextEncoder().encode(docXml);

    const deflatedZip = await buildSyntheticZip([
      { name: '[Content_Types].xml', data: new TextEncoder().encode('<Types/>'), method: 0 },
      { name: 'word/document.xml', data: xmlBytes, method: 8 },
    ]);
    const extractedDeflate = await extractPlainTextFromDocx(deflatedZip);
    expect(extractedDeflate).toContain('第一章：星象台');
    expect(extractedDeflate).toContain('Alice & Bob—测试\t备注<1>\n第二行');

    const storedZip = await buildSyntheticZip([
      { name: 'word/document.xml', data: xmlBytes, method: 0 },
    ]);
    const att = await ingestReferenceDocument({
      name: 'world_bible.docx',
      arrayBuffer: async () => storedZip,
    });
    expect(att.fileType).toBe('docx');
    expect(att.encoding).toBe('docx-xml');
    expect(att.content).toContain('第一章：星象台');
    expect(att.charCount).toBe(att.content.length);

    await expect(
      ingestReferenceDocument({
        name: 'image.png',
        arrayBuffer: async () => new ArrayBuffer(0),
      }),
    ).rejects.toThrow('不支持的文件类型');
  });
});

describe('Phase 5A — UI Component Verification (Blueprints, Manuals, 4-State Scratchpad, Bubble Quick Apply & Truncation Banner)', () => {
  it('mounts BlueprintsPane, ManualsPane, ScratchpadPane (4-state + Slot 4 toggle) and MessageItem (truncation banner + quick-apply + read toggle)', async () => {
    const storage = makeMemoryStorage();
    const asset = makeRichAsset();
    const mockContext: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      getWorldInfoNames: () => ['Alice_WB'],
      updateWorldInfoList: vi.fn(async () => undefined),
      getOneCharacter: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
    };
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: ['Alice_WB'] }), { status: 200 });
      }
      if (url === '/api/characters/get') {
        return new Response(JSON.stringify(asset.card), { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(asset.worldbook), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;

    const hostAssetBridge = new HostAssetBridge({ fetchImpl, getContext: () => mockContext });
    const store = createWorkbenchStore({
      storageFactory: () => storage,
      hostAssetBridge,
      hostAuditionBridge: new HostAuditionBridge({ hostAssetBridge }),
      presetSync: new HostPresetSync({ getTavernHelper: () => null, getContext: () => mockContext }),
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');

    const mountComponent = (component: Parameters<typeof h>[0], props: Record<string, unknown>) => {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const app = createApp({ render: () => h(component, props) });
      app.mount(container);
      return {
        container,
        text: () => container.textContent ?? '',
        findButton: (label: string) =>
          Array.from(container.querySelectorAll('button')).find((b) =>
            (b.textContent ?? '').includes(label),
          ),
        unmount: () => {
          app.unmount();
          container.remove();
        },
      };
    };

    // 1. BlueprintsPane: starts empty, extracts from bound card, saves & mounts on thread
    const bpView = mountComponent(BlueprintsPane, { store });
    expect(bpView.text()).toContain('经验配方库目前为空');
    const extractBtn = bpView.findButton('从当前卡提炼草稿');
    expect(extractBtn).toBeDefined();
    extractBtn!.click();
    await nextTick();
    const saveBpBtn = bpView.findButton('保存配方');
    expect(saveBpBtn).toBeDefined();
    saveBpBtn!.click();
    await nextTick();
    expect(store.config.authoringBlueprints?.length).toBe(1);
    bpView.unmount();

    // 2. ManualsPane: displays all 6 manuals and saves/resets custom override
    const manualView = mountComponent(ManualsPane, { store });
    expect(manualView.text()).toContain('st_worldbook_official');
    expect(manualView.text()).toContain('doc_extract');
    store.saveManualOverride('doc_extract', 'Custom doc extract guidelines');
    await nextTick();
    expect(manualView.text()).toContain('已自定义覆写');
    manualView.unmount();

    // 3. ScratchpadPane: 4-state filters + Confirmed Slot 4 mount toggle
    store.createScratchpadItem('Confirmed Rule', 'Must keep slow burn', 'confirmed');
    store.createScratchpadItem('Rejected Idea', 'No slapstick', 'rejected');
    const spView = mountComponent(ScratchpadPane, { store });
    expect(spView.text()).toContain('已拍板 (1)');
    expect(spView.text()).toContain('已否决 (1)');
    store.setMountConfirmedScratchpad(true);
    expect(store.confirmedScratchpadText.value).toContain('Must keep slow burn');
    expect(store.confirmedScratchpadText.value).not.toContain('No slapstick');
    spView.unmount();

    // 4. MessageItem: length truncation banner, bubble quick-apply, and read_result collapse toggle
    const onContinue = vi.fn();
    const onQuickApply = vi.fn();
    const truncMsg: WorkbenchMessage = {
      id: 'm_trunc',
      role: 'assistant',
      kind: 'chat',
      content: 'Partial response...',
      createdAt: 1,
      status: 'done',
      finishReason: 'length',
      truncatedByLength: true,
    };
    const msgView = mountComponent(MessageItem, {
      message: truncMsg,
      isBusy: false,
      hasBoundCard: true,
      linkedDiff: {
        totalCount: 2,
        pendingCount: 2,
        appliedCount: 0,
        conflictCount: 0,
        hasShrinkWarning: true,
      },
      onContinue,
      onQuickApplyDiff: onQuickApply,
    });
    expect(msgView.text()).toContain('一键续写');
    expect(msgView.text()).toContain('直接写入 2 项（可回滚）');
    expect(msgView.text()).toContain('含大幅缩水项');
    msgView.findButton('一键续写')!.click();
    expect(onContinue).toHaveBeenCalledWith('m_trunc');
    // Phase 6 §3.4: Direct write is disabled when shrink warning is present
    const blockedQuickBtn = msgView.findButton('直接写入 2 项（可回滚）')!;
    expect(blockedQuickBtn.disabled).toBe(true);
    msgView.unmount();

    // When no shrink warning or conflicts exist, direct write emits quick-apply-diff
    const safeMsgView = mountComponent(MessageItem, {
      message: truncMsg,
      isBusy: false,
      hasBoundCard: true,
      linkedDiff: {
        totalCount: 2,
        pendingCount: 2,
        appliedCount: 0,
        conflictCount: 0,
        hasShrinkWarning: false,
      },
      onContinue,
      onQuickApplyDiff: onQuickApply,
    });
    const safeQuickBtn = safeMsgView.findButton('直接写入 2 项（可回滚）')!;
    expect(safeQuickBtn.disabled).toBe(false);
    safeQuickBtn.click();
    expect(onQuickApply).toHaveBeenCalledWith('m_trunc');
    safeMsgView.unmount();

    const onToggleRead = vi.fn();
    const readMsg: WorkbenchMessage = {
      id: 'm_read',
      role: 'user',
      kind: 'read_result',
      readSummary: '已查阅：角色描述',
      content: 'Read body',
      createdAt: 2,
      status: 'done',
    };
    const readView = mountComponent(MessageItem, {
      message: readMsg,
      isBusy: false,
      isReadFolded: false,
      onToggleReadCollapse: onToggleRead,
    });
    expect(readView.text()).toContain('上下文：完整保留');
    readView.findButton('折叠出上下文')!.click();
    expect(onToggleRead).toHaveBeenCalledWith('m_read');
    readView.unmount();

    await store.dispose();
  });
});
