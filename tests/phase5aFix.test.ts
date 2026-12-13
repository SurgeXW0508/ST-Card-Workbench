import { assert, it } from 'vitest';
import { createWorkbenchStore } from '@/state/workbenchStore';
import { ChatCompletionChannel } from '@/services/chatCompletionChannel';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import { computeFingerprint } from '@/domain/fingerprint';
import { parseAssistantProtocolContent as parse } from '@/domain/protocolParser';
import { evaluateSingleOpAgainstFresh as check } from '@/domain/diffEngine';
import type { BoundAssetState, RawWorldbookData, StorageMode } from '@/types';
import type { WorkbenchStorageProvider } from '@/services/storage';

function memory(mode: StorageMode): WorkbenchStorageProvider {
  const files = new Map<string, string>();
  return {
    mode,
    async loadJson<T>(name: string) { return JSON.parse(files.get(name) ?? 'null') as T | null; },
    async saveJson(name, value) { files.set(name, JSON.stringify(value)); },
    async deleteFile(name) { files.delete(name); },
    async listTrackedFiles() { return [...files.keys()]; },
  };
}

function blank(): BoundAssetState {
  return {
    avatar: 'Alice.png',
    card: { name: 'Alice', avatar: 'Alice.png', data: { name: 'Alice', extensions: {
      world: '', depth_prompt: { prompt: 'original', role: 'system', depth: 4 },
    } } },
    primaryWorldbookStatus: 'none', primaryWorldbookName: '', worldbook: null,
    cardFingerprint: 'initial', worldbookFingerprint: null, loadedAt: 1, externalModified: false,
  };
}

const add = '<cw_patch>{"kind":"worldbook_add","fields":{"content":"sample"}}</cw_patch>';
const read = '<cw_read>{"target":"card_fields","fields":["name"]}</cw_read>';

async function setup(replies: (string | Error)[] = []) {
  const asset = blank();
  const bridge = new HostAssetBridge({ getContext: () => null });
  bridge.readFreshBoundAsset = async () => ({ status: 'ok', asset: structuredClone(asset) });
  bridge.listWorldbookNames = async () => ['Alice_WB_1'];
  const channel = new ChatCompletionChannel({ getContext: () => ({
    mainApi: 'openai', getChatCompletionModel: () => 'mock-model',
    ChatCompletionService: {
      presetToGeneratePayload: async () => ({ messages: [] }),
      sendRequest: async (_, extract) => {
        assert.equal(extract, false);
        const reply = replies.shift();
        if (reply instanceof Error) throw reply;
        return { choices: [{ message: { content: reply, reasoning_content: 'analysis' }, finish_reason: 'length' }] };
      },
    },
  }) });
  const storage = memory('server_files');
  const store = createWorkbenchStore({
    storageFactory: mode => mode === 'server_files' ? storage : memory(mode),
    storagePreferenceDeps: { localStorageImpl: null },
    hostAssetBridge: bridge, channel,
  });
  await store.initialize();
  await store.bindActiveThreadToExistingCard(asset.avatar, 'Alice');
  store.setAuthoringMode('patch');
  return { store, bridge, asset, storage };
}

it('locks explicit unbound adds and checks only touched depth metadata', () => {
  const a = blank();
  const [item] = parse(add, 'patch', a).stagedItems;
  assert.equal(check(item, a.card, null, ''), null);
  assert.ok(check(item, a.card, { entries: {} }, 'Shared'));
  if (item.op.kind === 'worldbook_add') delete item.op.worldbookName;
  assert.ok(check(item, a.card, null, ''));
  const [dp] = parse('<cw_patch>{"kind":"card_field_update","field":"depth_prompt","value":{"prompt":"new","depth":2}}</cw_patch>', 'patch', a).stagedItems;
  a.card.data!.extensions!.depth_prompt!.role = 'user';
  assert.equal(check(dp, a.card, null), null);
  a.card.data!.extensions!.depth_prompt!.depth = 9;
  assert.ok(check(dp, a.card, null));
});

it('persists a failed first bind, blocks duplicate creates, settles only after matching book is bound', async () => {
  const { store, bridge, asset } = await setup();
  let creates = 0;
  let book: RawWorldbookData = { entries: {} };
  bridge.createUniqueWorldbook = async (_, data) => {
    creates++;
    book = data!;
    return { name: 'Alice_WB_1', worldbook: book, fingerprint: computeFingerprint(book) };
  };
  bridge.mergeCharacterAttributes = async () => { throw Error('bind failed'); };
  try {
    const items = parse(add + add, 'patch', asset, 'bubble').stagedItems;
    items[1].selected = false;
    store.stageDiffItems(items);
    assert.equal((await store.applySelectedStagingDiff()).status, 'conflict');
    await store.refreshLatestState();
    assert.equal(store.stagingDiffItems.value[0].status, 'conflict');
    assert.equal((await store.applySelectedStagingDiff({ forceOverwriteConflictIds: [items[0].id] })).status, 'conflict');
    assert.equal(creates, 1);
    asset.primaryWorldbookStatus = 'loaded';
    asset.primaryWorldbookName = 'Alice_WB_1';
    asset.card.data!.extensions!.world = 'Alice_WB_1';
    asset.worldbook = book;
    asset.worldbookFingerprint = 'different';
    await store.refreshLatestState();
    assert.equal(store.stagingDiffItems.value[0].status, 'conflict');
    asset.worldbookFingerprint = computeFingerprint(book);
    await store.refreshLatestState();
    const [first, sibling] = store.stagingDiffItems.value;
    assert.equal(first.status, 'applied');
    assert.equal(sibling.status, 'pending');
    assert.ok(sibling.op.kind === 'worldbook_add' && sibling.op.worldbookName === 'Alice_WB_1');
  } finally { await store.dispose(); }
});

it('continues only new blocks, retaining applied, dismissed and edited decisions across reload', async () => {
  const { store } = await setup([add + add + add + add.slice(0, 14), add.slice(14), 'end']);
  try {
    await store.sendUserMessage('test');
    const msg = store.activeThread.value.messages[1];
    assert.equal(msg.truncatedByLength, true);
    assert.equal(msg.reasoning, 'analysis');
    const [first, second, third] = store.activeThread.value.stagingDiff!;
    first.status = 'applied';
    third.summary = 'edited';
    store.removeDiffItem(second.id);
    await store.refreshLatestState();
    await store.continueAssistantMessage(msg.id);
    await store.continueAssistantMessage(msg.id);
    const items = store.activeThread.value.stagingDiff!;
    assert.equal(items.length, 3);
    assert.equal(items[0].status, 'applied');
    assert.equal(items[1].summary, 'edited');
    assert.ok(store.activeThread.value.messages[1].content.endsWith('end'));
  } finally { await store.dispose(); }
});

it('rolls back a failed read hop and refuses a different continuation target', async () => {
  const replies = ['prefix', add + read, Error('failed hop'), 'should not be requested'];
  const { store } = await setup(replies);
  try {
    await store.sendUserMessage('test');
    const msg = store.activeThread.value.messages[1];
    await store.continueAssistantMessage(msg.id);
    await store.refreshLatestState();
    const thread = store.activeThread.value;
    assert.equal(thread.messages.length, 2);
    assert.equal(thread.messages[1].content, 'prefix');
    assert.equal(thread.stagingDiff?.length ?? 0, 0);
    store.boundAsset.value!.avatar = 'Bob.png';
    await store.continueAssistantMessage(msg.id);
    assert.equal(replies.length, 1);
    assert.equal(thread.messages[1].content, 'prefix');
  } finally { await store.dispose(); }
});

it('drops stale file reads, clears attachments on storage swap and preserves a deleted pack library', async () => {
  const { store, storage } = await setup();
  try {
    let release!: (value: ArrayBuffer) => void;
    const pending = store.ingestAttachments([{ name: 'sample.txt', arrayBuffer: () =>
      new Promise<ArrayBuffer>(resolve => { release = resolve; }) }]);
    await store.createThread();
    release(new Uint8Array([65]).buffer);
    await pending;
    assert.equal(store.pendingAttachments.value.length, 0);
    for (const pack of [...store.config.promptPacks]) store.deletePromptPack(pack.id);
    await store.flushSaves();
    await store.ingestAttachments([{ name: 'next.txt', arrayBuffer: async () => new Uint8Array([66]).buffer }]);
    assert.equal(store.pendingAttachments.value.length, 1);
    await store.switchStorageMode('indexeddb');
    assert.equal(store.pendingAttachments.value.length, 0);
    await store.switchStorageMode(storage.mode);
    assert.equal(store.config.promptPacks.length, 0);
  } finally { await store.dispose(); }
});

it('does not manufacture a length finish for host streams with no finish metadata', async () => {
  const channel = new ChatCompletionChannel({ getContext: () => ({
    mainApi: 'openai', getChatCompletionModel: () => 'mock-model', chatCompletionSettings: { stream_openai: true },
    ChatCompletionService: {
      presetToGeneratePayload: async () => ({ messages: [] }),
      sendRequest: async () => async function* () { yield { text: 'answer', state: { reasoning: 'analysis' } }; },
    },
  }) });
  const result = await channel.generate({ orderedPrompts: [], signal: new AbortController().signal });
  assert.equal(result.content, 'answer');
  assert.equal(result.finishReason, undefined);
  assert.equal(result.truncatedByLength, undefined);
});

it('allows a verified first bind to carry the same reply forward without replaying its first add', async () => {
  const { store, bridge, asset } = await setup([add + add.slice(0, 10), add.slice(10)]);
  let book: RawWorldbookData = { entries: {} };
  bridge.createUniqueWorldbook = async (_, data) => {
    book = data!;
    return { name: 'Alice_WB_1', worldbook: book, fingerprint: computeFingerprint(book) };
  };
  bridge.mergeCharacterAttributes = async () => {
    asset.card.data!.extensions!.world = 'Alice_WB_1';
    asset.primaryWorldbookName = 'Alice_WB_1';
    asset.primaryWorldbookStatus = 'loaded';
    asset.worldbook = book;
    asset.worldbookFingerprint = computeFingerprint(book);
  };
  try {
    await store.sendUserMessage('sample');
    const msg = store.activeThread.value.messages[1];
    assert.equal((await store.applyDiffItemsByMessageId(msg.id)).status, 'ok');
    await store.continueAssistantMessage(msg.id);
    assert.equal(store.stagingDiffItems.value.length, 2);
    const [first, next] = store.stagingDiffItems.value;
    assert.equal(first.status, 'applied');
    assert.equal(next.status, 'pending');
    assert.ok(next.op.kind === 'worldbook_add' && next.op.worldbookName === 'Alice_WB_1');
  } finally { await store.dispose(); }
});

it('does not replace a different binding that appeared while creating a book', async () => {
  const { store, bridge, asset } = await setup();
  let merges = 0;
  bridge.createUniqueWorldbook = async (_, data) => {
    asset.primaryWorldbookStatus = 'loaded';
    asset.primaryWorldbookName = 'Shared';
    asset.card.data!.extensions!.world = 'Shared';
    return { name: 'Alice_WB_1', worldbook: data!, fingerprint: computeFingerprint(data) };
  };
  bridge.mergeCharacterAttributes = async () => { merges++; };
  try {
    store.stageDiffItems(parse(add, 'patch', asset, 'm').stagedItems);
    assert.equal((await store.applyDiffItemsByMessageId('m')).status, 'conflict');
    assert.equal(merges, 0);
    assert.equal(asset.primaryWorldbookName, 'Shared');
  } finally { await store.dispose(); }
});

it('preserves Vertex MAX_TOKENS and thinking separately from the authored text', async () => {
  const channel = new ChatCompletionChannel({ getContext: () => ({
    mainApi: 'openai', getChatCompletionModel: () => 'mock-model',
    ChatCompletionService: {
      presetToGeneratePayload: async () => ({ messages: [] }),
      sendRequest: async () => ({
        choices: [{ message: { content: 'partial' } }],
        responseContent: { parts: [{ thought: true, text: 'analysis' }, { text: 'partial' }] },
        vertexMeta: { finishReason: 'MAX_TOKENS' },
      }),
    },
  }) });
  const result = await channel.generate({ orderedPrompts: [], signal: new AbortController().signal });
  assert.equal(result.content, 'partial');
  assert.equal(result.reasoning, 'analysis');
  assert.equal(result.truncatedByLength, true);
});

it('restores original content on stop and prevents a side save of the provisional suffix', async () => {
  const { store } = await setup(['original', 'discard']);
  try {
    await store.sendUserMessage('sample');
    const msg = store.activeThread.value.messages[1];
    const run = store.continueAssistantMessage(msg.id);
    store.stopActiveGeneration();
    await run;
    await store.refreshLatestState();
    const restored = store.activeThread.value.messages[1];
    assert.equal(restored.content, 'original');
    assert.equal(restored.truncatedByLength, true);
    assert.equal(restored.status, 'done');
  } finally { await store.dispose(); }
});
