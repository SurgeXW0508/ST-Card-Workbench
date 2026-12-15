import { describe, expect, it } from 'vitest';
import type {
  BoundAssetState,
  RawCharacterCard,
  RawWorldbookData,
  RawWorldbookEntry,
  StagingDiffItem,
} from '@/types';
import {
  computeWorldbookDeleteEntryFingerprint,
  deepClone,
  evaluateSingleOpAgainstFresh,
} from '@/domain/diffEngine';
import { computeFingerprint } from '@/domain/fingerprint';
import { parseAssistantProtocolContent } from '@/domain/protocolParser';
import { scanExecutableProtocolBlocks } from '@/domain/responseEnvelope';
import { ChatCompletionChannel } from '@/services/chatCompletionChannel';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import type { WorkbenchStorageProvider } from '@/services/storage';
import { createWorkbenchStore } from '@/state/workbenchStore';

function createMemoryStorage(): WorkbenchStorageProvider {
  const files = new Map<string, string>();
  return {
    mode: 'indexeddb',
    async loadJson<T>(fileName: string): Promise<T | null> {
      const raw = files.get(fileName);
      return raw === undefined ? null : (JSON.parse(raw) as T);
    },
    async saveJson(fileName: string, data: unknown): Promise<void> {
      files.set(fileName, JSON.stringify(data));
    },
    async deleteFile(fileName: string): Promise<void> {
      files.delete(fileName);
    },
    async listTrackedFiles(): Promise<string[]> {
      return [...files.keys()];
    },
  };
}

function makeEntry(uid: number, overrides: Partial<RawWorldbookEntry> = {}): RawWorldbookEntry {
  return {
    uid,
    key: ['magic'],
    keysecondary: [],
    comment: `Entry ${uid}`,
    content: `Body ${uid}`,
    constant: false,
    selective: true,
    selectiveLogic: 0,
    order: 100,
    position: 0,
    disable: false,
    excludeRecursion: false,
    preventRecursion: false,
    delayUntilRecursion: false,
    depth: 4,
    role: 0,
    scanDepth: null,
    ...overrides,
  };
}

function makeCard(avatar: string, name: string, world: string): RawCharacterCard {
  return {
    avatar,
    name,
    description: 'Desc',
    first_mes: 'Hello',
    data: {
      name,
      description: 'Desc',
      first_mes: 'Hello',
      alternate_greetings: [],
      extensions: {
        world,
        regex_scripts: [],
      },
    },
  };
}

function makeAsset(avatar: string, worldName: string, wb: RawWorldbookData): BoundAssetState {
  const card = makeCard(avatar, 'Alice', worldName);
  return {
    avatar,
    card,
    primaryWorldbookName: worldName,
    primaryWorldbookStatus: 'loaded',
    worldbook: wb,
    cardFingerprint: computeFingerprint(card),
    worldbookFingerprint: computeFingerprint(wb),
    loadedAt: Date.now(),
    externalModified: false,
  };
}

function makeJsonResponse(data: unknown, status = 200): Response {
  const text = JSON.stringify(data);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => JSON.parse(text),
  } as Response;
}

describe('Stage 7.0 — Pre-Phase-7 P1 Regression Fixes', () => {
  it('P1-A: blocks cross-worldbook delete on force-overwrite AND refuses rebaseline target hijack; enforces full-field delete baseline', async () => {
    const wbA: RawWorldbookData = { entries: { '3': makeEntry(3, { comment: 'Lore A', content: 'Content A', key: ['alpha'], order: 100 }) } };
    const wbB: RawWorldbookData = { entries: { '3': makeEntry(3, { comment: 'Lore A', content: 'Content A', key: ['alpha'], order: 100 }) } };
    const diskCards = new Map<string, RawCharacterCard>([['Alice.png', makeCard('Alice.png', 'Alice', 'WB_A')]]);
    const diskWbs = new Map<string, RawWorldbookData>([
      ['WB_A', wbA],
      ['WB_B', wbB],
    ]);
    let wbBSaveCount = 0;

    const bridge = new HostAssetBridge({
      getContext: () => ({
        characters: [...diskCards.values()],
        getRequestHeaders: () => ({}),
        saveWorldInfo: async (name: string, data: RawWorldbookData) => {
          if (name === 'WB_B') wbBSaveCount++;
          diskWbs.set(name, deepClone(data));
        },
      }),
      fetchImpl: (async (url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        if (url === '/api/settings/get') {
          return makeJsonResponse({ world_names: [...diskWbs.keys()] });
        }
        if (url === '/api/characters/get') {
          const card = diskCards.get(body.avatar_url);
          return card ? makeJsonResponse(deepClone(card)) : makeJsonResponse({}, 404);
        }
        if (url === '/api/worldinfo/get') {
          const wb = diskWbs.get(body.name);
          return wb ? makeJsonResponse(deepClone(wb)) : makeJsonResponse({}, 404);
        }
        if (url === '/api/worldinfo/edit') {
          if (body.name === 'WB_B') wbBSaveCount++;
          diskWbs.set(body.name, deepClone(body.data));
          return makeJsonResponse({ ok: true });
        }
        return makeJsonResponse({ ok: true });
      }) as typeof fetch,
    });

    const storage = createMemoryStorage();
    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      storageFactory: () => storage,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');
    store.setAuthoringMode('patch');

    // Stage a worldbook_delete for UID 3 while bound to WB_A
    const parsed = parseAssistantProtocolContent(
      '<cw_patch>{"ops":[{"kind":"worldbook_delete","uid":3,"summary":"Delete UID 3 in WB_A"}]}</cw_patch>',
      'patch',
      store.boundAsset.value,
      'm1',
    );
    expect(parsed.stagedItems).toHaveLength(1);
    const delItem = parsed.stagedItems[0];
    expect(delItem.op.kind).toBe('worldbook_delete');
    if (delItem.op.kind === 'worldbook_delete') {
      expect(delItem.op.worldbookName).toBe('WB_A');
      expect(delItem.op.expectedBefore.entryFingerprint).toBe(
        computeWorldbookDeleteEntryFingerprint(wbA.entries['3']),
      );
    }
    store.stageDiffItems(parsed.stagedItems);

    // Rebind Alice.png -> WB_B (which also has UID 3 with identical title/content)
    diskCards.get('Alice.png')!.data!.extensions!.world = 'WB_B';
    await store.refreshLatestState();
    expect(store.boundAsset.value?.primaryWorldbookName).toBe('WB_B');

    // 1. Normal apply must report identity conflict
    const firstTry = await store.applySelectedStagingDiff();
    expect(firstTry.status).toBe('conflict');

    // 2. Force-overwrite MUST STILL BLOCK cross-worldbook delete (0 writes to WB_B!)
    const forcedTry = await store.applySelectedStagingDiff({
      forceOverwriteConflictIds: [delItem.id],
    });
    expect(forcedTry.status).toBe('conflict');
    if (forcedTry.status === 'conflict') {
      expect(forcedTry.conflicts[0].nonOverridable).toBe(true);
      expect(forcedTry.conflicts[0].conflictKind).toBe('identity');
    }
    expect(wbBSaveCount).toBe(0);
    expect(diskWbs.get('WB_B')!.entries['3']).toBeDefined();
    expect(diskWbs.get('WB_A')!.entries['3']).toBeDefined();

    // 3. Rebaseline while viewing WB_B MUST NOT rewrite op.worldbookName to WB_B
    store.rebaselineDiffItem(delItem.id);
    const afterRebaseline = store.stagingDiffItems.value.find((i) => i.id === delItem.id)!;
    expect(afterRebaseline.op.kind).toBe('worldbook_delete');
    if (afterRebaseline.op.kind === 'worldbook_delete') {
      expect(afterRebaseline.op.worldbookName).toBe('WB_A');
    }
    expect(afterRebaseline.status).toBe('conflict');
    expect(wbBSaveCount).toBe(0);

    // 4. Switch back to WB_A, then externally mutate ONLY keywords & order on UID 3 -> delete MUST report conflict!
    diskCards.get('Alice.png')!.data!.extensions!.world = 'WB_A';
    diskWbs.get('WB_A')!.entries['3'].key = ['alpha', 'beta_external'];
    diskWbs.get('WB_A')!.entries['3'].order = 250;
    await store.refreshLatestState();

    const metaConflict = evaluateSingleOpAgainstFresh(
      store.stagingDiffItems.value[0],
      store.boundAsset.value!.card,
      store.boundAsset.value!.worldbook,
      'WB_A',
      'Alice.png',
    );
    expect(metaConflict).not.toBeNull();
    expect(metaConflict?.conflictKind).toBe('content');
    expect(metaConflict?.nonOverridable).toBeFalsy();

    // Rebaseline on the ORIGINAL WB_A succeeds (updates entryFingerprint) and then delete applies cleanly to WB_A!
    store.rebaselineDiffItem(delItem.id);
    const appliedBackOnA = await store.applySelectedStagingDiff();
    expect(appliedBackOnA.status).toBe('ok');
    expect(diskWbs.get('WB_A')!.entries['3']).toBeUndefined();
    expect(diskWbs.get('WB_B')!.entries['3']).toBeDefined();
    expect(wbBSaveCount).toBe(0);

    await store.dispose();
  });

  it('P1-B: invalidates in-flight pre-flight token counting across A->B and A->B->A switches and isolates per-thread drafts', async () => {
    const pendingTokenResolvers: Array<(tokens: number) => void> = [];
    let tokenCountCalls = 0;
    let sendRequestCount = 0;

    const channel = new ChatCompletionChannel({
      getContext: () => ({
        mainApi: 'openai',
        chatCompletionSettings: { openai_max_context: 16000, openai_max_tokens: 1000, stream_openai: false },
        getChatCompletionModel: () => 'mock-model',
        ChatCompletionService: {
          presetToGeneratePayload: async () => ({ messages: [], model: 'mock-model' }),
          sendRequest: async () => {
            sendRequestCount++;
            return { content: 'Should never run', reasoning: '' };
          },
        },
        getTokenCountAsync: () => {
          tokenCountCalls++;
          return new Promise<number>((resolve) => {
            pendingTokenResolvers.push(resolve);
          });
        },
      }),
    });

    const storage = createMemoryStorage();
    const store = createWorkbenchStore({
      channel,
      storageFactory: () => storage,
    });
    await store.initialize();

    const threadAId = store.activeThread.value.id;
    store.draftInput.value = 'Message from Thread A';

    // Start send on Thread A (pauses inside host getTokenCountAsync)
    const sendPromiseA = store.sendUserMessage();
    await new Promise((r) => setTimeout(r, 10));
    expect(tokenCountCalls).toBeGreaterThan(0);

    // Create Thread B and type a draft in B while A's pre-flight is pending
    await store.createThread('Thread B');
    const threadBId = store.activeThread.value.id;
    expect(threadBId).not.toBe(threadAId);
    store.draftInput.value = 'Unsent draft in B';

    // Even if user switches back A -> B -> A before token count resolves, old pre-flight must stay dead
    await store.selectThread(threadAId);
    expect(store.draftInput.value).toBe('Message from Thread A');
    await store.selectThread(threadBId);
    expect(store.draftInput.value).toBe('Unsent draft in B');

    // Release stalled token count from Thread A's pre-flight
    while (pendingTokenResolvers.length > 0) {
      pendingTokenResolvers.shift()!(120);
    }
    await sendPromiseA;

    expect(sendRequestCount).toBe(0);
    // Thread B must have 0 messages and untouched draft!
    expect(store.activeThread.value.id).toBe(threadBId);
    expect(store.activeThread.value.messages).toHaveLength(0);
    expect(store.draftInput.value).toBe('Unsent draft in B');

    // Switch to Thread A: must also have 0 messages and preserved draft!
    await store.selectThread(threadAId);
    expect(store.activeThread.value.messages).toHaveLength(0);
    expect(store.draftInput.value).toBe('Message from Thread A');

    await store.dispose();
  });

  it('P1-C: ignores <cw_read>/<cw_patch> inside fenced code, inline code, blockquotes, leading thinking, business tags, and JSON literals while preserving inner json fences on real top-level tags', async () => {
    const asset = makeAsset('Alice.png', 'Alice_WB', { entries: { '0': makeEntry(0) } });
    const exampleReply = [
      '<thinking>在思考中引用 <cw_read>{"requests":[{"target":"manual","ids":["worldbook"]}]}</cw_read></thinking>',
      '',
      '下面是一个用法示例：',
      '```xml',
      '<cw_read>{"requests":[{"target":"archived_history","turnRange":[1,2]}]}</cw_read>',
      '<cw_patch>{"ops":[{"kind":"card_field_update","field":"description","value":"fake"}]}</cw_patch>',
      '```',
      '',
      '~~~html',
      '<cw_read>{"requests":[{"target":"card_fields","fields":["name"]}]}</cw_read>',
      '~~~',
      '',
      '行内示例：`<cw_read>{"requests":[{"target":"manual","ids":["worldbook"]}]}</cw_read>` 不会被执行。',
      '',
      '> 引用示例：<cw_read>{"requests":[{"target":"card_fields","fields":["description"]}]}</cw_read>',
      '',
      '<Item_Guide>业务标签内部举例：<cw_patch>{"ops":[{"kind":"worldbook_delete","uid":0}]}</cw_patch></Item_Guide>',
      '',
      '{"rawJsonExample": "<cw_read>{\\"requests\\":[{\\"target\\":\\"manual\\",\\"ids\\":[\\"worldbook\\"]}]}</cw_read>"}',
    ].join('\n');

    const scannedExamples = scanExecutableProtocolBlocks(exampleReply);
    expect(scannedExamples.readBlocks).toHaveLength(0);
    expect(scannedExamples.patchBlocks).toHaveLength(0);
    expect(scannedExamples.unclosedRead).toBe(false);
    expect(scannedExamples.unclosedPatch).toBe(false);

    const parsedExamples = parseAssistantProtocolContent(exampleReply, 'patch', asset, 'm_ex');
    expect(parsedExamples.hasReadBlocks).toBe(false);
    expect(parsedExamples.hasPatchBlocks).toBe(false);
    expect(parsedExamples.stagedItems).toHaveLength(0);

    // End-to-end store check: example <cw_read> triggers ONLY 1 model call (0 auto-read hops!)
    let sendCalls = 0;
    const channel = new ChatCompletionChannel({
      getContext: () => ({
        mainApi: 'openai',
        chatCompletionSettings: { openai_max_context: 16000, openai_max_tokens: 1000, stream_openai: false },
        getChatCompletionModel: () => 'mock-model',
        ChatCompletionService: {
          presetToGeneratePayload: async () => ({ messages: [], model: 'mock-model' }),
          sendRequest: async () => {
            sendCalls++;
            return { content: exampleReply, reasoning: '' };
          },
        },
      }),
    });
    const store = createWorkbenchStore({
      channel,
      storageFactory: () => createMemoryStorage(),
    });
    await store.initialize();
    await store.sendUserMessage('请给我展示一个 cw_read 协议示例');
    expect(sendCalls).toBe(1);
    expect(store.activeThread.value.messages.filter((m) => m.kind === 'read_result')).toHaveLength(0);
    await store.dispose();

    // Real top-level <cw_patch> wrapping ```json ... ``` inside its body MUST still execute!
    const realWithInnerFence = [
      '我将更新角色简介：',
      '<cw_patch>',
      '```json',
      '{"ops":[{"kind":"card_field_update","field":"description","value":"Updated via fenced json"}]}',
      '```',
      '</cw_patch>',
    ].join('\n');
    const parsedReal = parseAssistantProtocolContent(realWithInnerFence, 'patch', asset, 'm_real');
    expect(parsedReal.hasPatchBlocks).toBe(true);
    expect(parsedReal.stagedItems).toHaveLength(1);
    expect(parsedReal.patchErrors).toHaveLength(0);
  });

  it('P1-A scope guard: rejects standalone_worldbook-scoped proposals evaluated against a character card as non-overridable identity conflict', () => {
    const asset = makeAsset('Alice.png', 'Alice_WB', { entries: { '0': makeEntry(0) } });
    const standaloneItem: StagingDiffItem = {
      id: 'd_swb',
      targetScope: 'standalone_worldbook',
      op: {
        kind: 'worldbook_add',
        worldbookName: 'Alice_WB',
        fields: { comment: 'Standalone', content: 'Body' },
      },
      summary: 'Standalone add',
      selected: true,
      status: 'pending',
      createdAt: 1,
      updatedAt: 1,
    };
    const conflict = evaluateSingleOpAgainstFresh(
      standaloneItem,
      asset.card,
      asset.worldbook,
      'Alice_WB',
      'Alice.png',
    );
    expect(conflict).not.toBeNull();
    expect(conflict?.nonOverridable).toBe(true);
    expect(conflict?.conflictKind).toBe('identity');
  });
});
