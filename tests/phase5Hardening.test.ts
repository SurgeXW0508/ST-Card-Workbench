// @vitest-environment jsdom
import { oldArchitect, oldWidget, oldWorldbook } from './legacyPackFixtures';
import { describe, expect, it, vi } from 'vitest';
import type {
  BoundAssetState,
  ChatCompletionPayload,
  PromptPack,
  RawWorldbookEntry,
  SillyTavernContext,
  StorageMode,
} from '@/types';
import {
  getBuiltinPromptPackById,
  reconcileBuiltinPackSeeding,
} from '@/domain/builtinPacks';
import { inspectCard, inspectMarkup, sampleStageRanges } from '@/domain/cardAudit';
import { getSortedWorldbookEntries } from '@/domain/cardCatalogBuilder';
import { applyOpsToFresh, evaluateSingleOpAgainstFresh } from '@/domain/diffEngine';
import { ingestReferenceDocument } from '@/domain/docIngest';
import {
  extractPlainTextFromDocx,
  extractTextFromWordDocumentXml,
} from '@/domain/docxParser';
import { openingSetupProposals } from '@/domain/greetingTemplates';
import {
  analyzeLiveFloor,
  extractHostFloorSnapshots,
  extractUpdateVariableBlocks,
} from '@/domain/liveFloorDiagnostics';
import { buildMvuZodScaffoldOps, resolveCardMvuState } from '@/domain/mvuScaffold';
import {
  composePreviewScene,
  composeVirtualPreviewAsset,
} from '@/domain/previewSceneComposer';
import { assembleOrderedPrompts } from '@/domain/promptAssembler';
import { parseAssistantProtocolContent } from '@/domain/protocolParser';
import { buildSandboxSrcdoc } from '@/domain/sandboxRuntimeProvider';
import { parseTemplateHeader, previewSlashInput } from '@/domain/templateDirectives';
import { createDefaultWorldbookEntry } from '@/domain/worldbookDefaults';
import { runWorldInfoDryRun } from '@/domain/worldInfoDryRun';
import { bookLanes, orderProposals } from '@/domain/worldbookTopology';
import { parseWorkbenchBackupJson } from '@/domain/packTransfer';
import { mergeWorkbenchData } from '@/domain/assetMerge';
import { ChatCompletionChannel } from '@/services/chatCompletionChannel';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import type { WorkbenchStorageProvider } from '@/services/storage';
import { createWorkbenchStore } from '@/state/workbenchStore';

function makeMemoryStorage(mode: StorageMode = 'server_files'): WorkbenchStorageProvider {
  const files = new Map<string, string>();
  return {
    mode,
    async loadJson<T>(name: string) {
      return JSON.parse(files.get(name) ?? 'null') as T | null;
    },
    async saveJson(name, value) {
      files.set(name, JSON.stringify(value));
    },
    async deleteFile(name) {
      files.delete(name);
    },
    async listTrackedFiles() {
      return [...files.keys()];
    },
  };
}

function makeAsset(
  entries: Partial<RawWorldbookEntry>[] = [],
  options: { unbound?: boolean } = {},
): BoundAssetState {
  return {
    avatar: 'Alice.png',
    cardFingerprint: 'fp_card',
    worldbookFingerprint: options.unbound ? null : 'fp_wb',
    primaryWorldbookName: options.unbound ? '' : 'Alice_WB',
    primaryWorldbookStatus: options.unbound ? 'none' : 'loaded',
    loadedAt: 1,
    externalModified: false,
    card: {
      name: 'Alice',
      avatar: 'Alice.png',
      data: {
        name: 'Alice',
        first_mes: 'Alice waits by the window.',
        alternate_greetings: [],
        extensions: {
          world: options.unbound ? '' : 'Alice_WB',
          depth_prompt: { prompt: 'Base depth', depth: 4, role: 'system' },
          regex_scripts: [],
        },
      },
    },
    worldbook: options.unbound
      ? null
      : {
          entries: Object.fromEntries(
            entries.map((e, i) => [String(i), createDefaultWorldbookEntry(i, e)]),
          ),
        },
  };
}

function buildMinimalZip(entries: Array<{ name: string; data: Uint8Array; method?: number; flags?: number; declaredUncompressedSize?: number }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const method = entry.method ?? 0;
    const flags = entry.flags ?? 0;
    const compSize = entry.data.byteLength;
    const uncompSize = entry.declaredUncompressedSize ?? entry.data.byteLength;

    const local = new Uint8Array(30 + nameBytes.length + compSize);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, flags, true);
    lv.setUint16(8, method, true);
    lv.setUint32(18, compSize, true);
    lv.setUint32(22, uncompSize, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(entry.data, 30 + nameBytes.length);
    localParts.push(local);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, flags, true);
    cv.setUint16(10, method, true);
    cv.setUint32(20, compSize, true);
    cv.setUint32(24, uncompSize, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    cdParts.push(cd);

    offset += local.byteLength;
  }

  const cdSize = cdParts.reduce((s, p) => s + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + cdSize + eocd.byteLength;
  const out = new Uint8Array(total);
  let ptr = 0;
  for (const p of [...localParts, ...cdParts, eocd]) {
    out.set(p, ptr);
    ptr += p.byteLength;
  }
  return out;
}

describe('Phase 5 pre-merge hardening regressions', () => {
  it('exposes getCurrentMessageId, Mvu.events.COMMAND_PARSED and TavernHelper.createChatMessages in sandbox stub', async () => {
    const doc = new DOMParser().parseFromString(
      buildSandboxSrcdoc({
        segments: [],
        sessionToken: 'tok',
        initialVariables: { stat_data: { hp: 50 } },
      }),
      'text/html',
    );
    const postMessage = vi.fn();
    const win: Record<string, unknown> = {
      parent: { postMessage },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    new Function('window', 'document', 'console', doc.querySelector('script')!.textContent!)(
      win,
      doc,
      { error: vi.fn() },
    );

    const getCurrentMessageId = win.getCurrentMessageId as () => number;
    const mvu = win.Mvu as {
      events: Record<string, string>;
      getMvuData: (opts: object) => { stat_data: Record<string, unknown> };
    };
    const th = win.TavernHelper as {
      getCurrentMessageId: () => number;
      createChatMessages: (msgs: Array<{ role: string; message: string }>) => Promise<void>;
    };

    expect(getCurrentMessageId()).toBe(0);
    expect(th.getCurrentMessageId()).toBe(0);
    expect(mvu.events.COMMAND_PARSED).toBe('mag_command_parsed');
    expect(mvu.getMvuData({ type: 'message', message_id: getCurrentMessageId() }).stat_data.hp).toBe(50);

    await th.createChatMessages([{ role: 'user', message: 'start scene' }]);
    const slashMsg = postMessage.mock.calls.map((c) => c[0]).find((m) => m.action === 'ext:slash_command');
    expect(previewSlashInput(slashMsg.payload)).toBe('start scene');
    expect(previewSlashInput({ command: '/setinput' })).toBe('');
    expect(previewSlashInput({ command: '/setinput   ' })).toBe('');
  });

  it('renders [开局设置] proposal as a valid frontend iframe block with zero markup audit warnings', () => {
    const asset = makeAsset();
    const ops = openingSetupProposals(asset, []);
    const applied = applyOpsToFresh(asset.avatar, ops, asset.card, asset.worldbook);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const nextAsset: BoundAssetState = { ...asset, card: applied.nextCard, worldbook: applied.nextWorldbook };
    const scene = composePreviewScene({
      virtualAsset: nextAsset,
      mvuState: resolveCardMvuState(nextAsset),
      sampleMessage: '[开局设置]',
      mockStatData: {},
    });

    expect(scene.mode).toBe('frontend');
    expect(scene.segments).toHaveLength(1);
    expect(scene.segments[0].kind).toBe('frontend_block');
    if (scene.segments[0].kind === 'frontend_block') {
      expect(scene.segments[0].html).toContain('<!DOCTYPE html>');
      expect(scene.segments[0].html).toContain('id="cw-opening"');
    }

    const audit = inspectCard(nextAsset);
    expect(audit.issues.filter((i) => i.category === '正则与前端')).toEqual([]);
  });

  it('drops discarded unapplied proposals on regenerate/delete while preserving rollback on regen failure', async () => {
    const asset = makeAsset();
    const bridge = new HostAssetBridge({ getContext: () => null });
    bridge.readFreshBoundAsset = async () => ({ status: 'ok', asset: structuredClone(asset) });
    bridge.listWorldbookNames = async () => ['Alice_WB'];

    const replies: Array<string | Error> = [
      '<cw_patch>{"ops":[{"kind":"worldbook_add","fields":{"comment":"Old Draft","content":"old"}}]}</cw_patch>',
      Error('regen boom'),
      '<cw_patch>{"ops":[{"kind":"worldbook_add","fields":{"comment":"New Draft","content":"new"}}]}</cw_patch>',
    ];

    const channel = new ChatCompletionChannel({
      getContext: () => ({
        mainApi: 'openai',
        getChatCompletionModel: () => 'mock-model',
        ChatCompletionService: {
          presetToGeneratePayload: async () => ({ messages: [] }),
          sendRequest: async () => {
            const next = replies.shift();
            if (next instanceof Error) throw next;
            return { choices: [{ message: { content: next }, finish_reason: 'stop' }] };
          },
        },
      }),
    });

    const store = createWorkbenchStore({
      storageFactory: makeMemoryStorage,
      storagePreferenceDeps: { localStorageImpl: null },
      hostAssetBridge: bridge,
      channel,
    });

    try {
      await store.initialize();
      await store.bindActiveThreadToExistingCard(asset.avatar, 'Alice');
      store.setAuthoringMode('patch');

      await store.sendUserMessage('add entry');
      const msg = store.activeThread.value.messages.find((m) => m.role === 'assistant')!;
      expect(store.stagingDiffItems.value).toHaveLength(1);
      expect(store.stagingDiffItems.value[0].summary).toContain('Old Draft');

      // Failed regenerate must restore the original unapplied proposal losslessly
      await store.regenerateAssistantMessage(msg.id);
      expect(store.stagingDiffItems.value).toHaveLength(1);
      expect(store.stagingDiffItems.value[0].summary).toContain('Old Draft');

      // Successful regenerate replaces the discarded proposal under the same message ID
      await store.regenerateAssistantMessage(msg.id);
      expect(store.stagingDiffItems.value).toHaveLength(1);
      expect(store.stagingDiffItems.value[0].summary).toContain('New Draft');
      expect(store.stagingDiffItems.value[0].sourceMessageId).toBe(msg.id);

      // Deleting the assistant message also cleans up its unapplied proposals
      store.deleteMessage(msg.id);
      expect(store.stagingDiffItems.value).toHaveLength(0);
    } finally {
      await store.dispose();
    }
  });

  it('upgrades toggled/reordered Phase 1-4 factory built-in packs, retires toggled builtin_mvu_widget_spec, and keeps updatedAt=1 on UI toggles', async () => {
    const toggledLegacyPacks: PromptPack[] = [
      { ...oldWorldbook, enabled: true, order: 77, updatedAt: 1_750_000_000_000 },
      { ...oldWidget, enabled: true, updatedAt: 1_750_000_000_000 },
    ];

    const reconciled = reconcileBuiltinPackSeeding(toggledLegacyPacks, [
      'builtin_worldbook_spec',
      'builtin_mvu_widget_spec',
    ]);
    const upgradedWb = reconciled.packs.find((p) => p.id === 'builtin_worldbook_spec')!;
    expect(upgradedWb.placement).toBe('after_history');
    expect(upgradedWb.content).toBe(getBuiltinPromptPackById('builtin_worldbook_spec')!.content);
    expect(upgradedWb.order).toBe(77);
    expect(upgradedWb.enabled).toBe(true);
    expect(upgradedWb.updatedAt).toBe(1);
    expect(reconciled.packs.some((p) => p.id === 'builtin_mvu_widget_spec')).toBe(false);
    expect(reconciled.retiredIds).toContain('builtin_mvu_widget_spec');

    const store = createWorkbenchStore({
      storageFactory: makeMemoryStorage,
      storagePreferenceDeps: { localStorageImpl: null },
    });
    try {
      await store.initialize();
      store.togglePackEnabled('builtin_worldbook_spec');
      store.movePromptPackOrder('builtin_worldbook_spec', 'up');
      const wb = store.config.promptPacks.find((p) => p.id === 'builtin_worldbook_spec')!;
      expect(wb.enabled).toBe(true);
      expect(wb.updatedAt).toBe(1);
    } finally {
      await store.dispose();
    }
  });

  it('keeps custom settings and retired capsules even with legacy text or a stale timestamp', () => {
    for (const base of [oldWorldbook, oldWidget]) {
      for (const change of [
        { role: 'assistant' as const }, { name: 'Alice' }, { category: 'demo' }, { description: 'demo' },
        { placement: 'post_user' as const }, { quickPrompts: [] },
        { quickPrompts: base.quickPrompts.map(q => ({ ...q, prompt: 'demo' })) },
      ]) {
        for (const updatedAt of [1, 12345]) {
          const custom = { ...base, ...change, updatedAt };
          const result = reconcileBuiltinPackSeeding([custom], [custom.id]);
          expect(result.packs.find(p => p.id === custom.id)).toEqual(custom);
          expect(result.retiredIds).toEqual([]);
          expect(result.upgradedIds).toEqual([]);
        }
      }
    }
  });

  it('persists custom capsule, order and enabled state through a full store reopen', async () => {
    const storage = makeMemoryStorage();
    const open = async () => {
      const store = createWorkbenchStore({ storageFactory: () => storage, storagePreferenceDeps: { localStorageImpl: null } });
      await store.initialize();
      return store;
    };
    const first = await open();
    const id = oldWorldbook.id;
    const architect = oldArchitect.id;
    try {
      first.togglePackEnabled(id);
      first.movePromptPackOrder(id, 'up');
      const pack = first.config.promptPacks.find(p => p.id === 'builtin_status_bar_studio')!;
      first.savePromptPack({ ...pack, quickPrompts: [{ id: 'demo', label: 'demo', prompt: 'demo', action: 'fill' }] });
      await first.flushSaves();
    } finally { await first.dispose(); }
    const second = await open();
    try {
      const wb = second.config.promptPacks.find(p => p.id === id)!;
      expect(wb.order).toBe(10);
      expect(wb.enabled).toBe(true);
      const studio = second.config.promptPacks.find(p => p.id === 'builtin_status_bar_studio')!;
      expect(studio.quickPrompts.map(q => q.prompt)).toEqual(['demo']);
      expect(second.config.promptPacks.find(p => p.id === architect)!.order).toBe(20);
    } finally { await second.dispose(); }
  });

  it('resolves shared groups before recursion and weighting regardless of group spelling order', async () => {
    for (const group of ['A, B', 'B, A']) {
      for (const withPeer of [true, false]) {
        const asset = makeAsset([
          { key: ['go'], group, order: 50 },
          { key: ['go'], group: 'A', groupOverride: true, order: 100, content: 'triggerB' },
          { key: ['triggerB'], group: 'B' },
          { key: ['go'], group: 'B', disable: !withPeer },
        ]);
        const { primaryItems } = await runWorldInfoDryRun({
          asset, context: null, liveHostAvatar: null, sourceMode: 'custom_text', customText: 'go',
        });
        expect(primaryItems.map(i => i.activated)).toEqual([false, true, !withPeer, withPeer]);
        expect(primaryItems[withPeer ? 3 : 2].groupOdds).toEqual(['B 100%']);
      }
    }
  });

  it('overrides max_completion_tokens without adding conflicting max_tokens on o1/o3/gpt-5 payloads', async () => {
    const captured: ChatCompletionPayload[] = [];
    const presetToGeneratePayload = vi.fn(
      async (_preset: Record<string, unknown>, overridePreset?: Record<string, unknown>, overridePayload?: Partial<ChatCompletionPayload>) => ({
        model: overridePayload?.model ?? 'gpt-5',
        messages: overridePayload?.messages ?? [],
        max_completion_tokens: Number(overridePreset?.openai_max_tokens ?? 4096),
      }),
    );

    const ctx: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { openai_max_tokens: 4096, stream_openai: false },
      getChatCompletionModel: () => 'gpt-5',
      ChatCompletionService: {
        presetToGeneratePayload,
        sendRequest: vi.fn(async (payload: ChatCompletionPayload) => {
          captured.push(JSON.parse(JSON.stringify(payload)));
          return { choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] };
        }),
      },
    };

    const channel = new ChatCompletionChannel({ getContext: () => ctx });
    const res = await channel.generate({
      orderedPrompts: [{ role: 'user', content: 'hi' }],
      signal: new AbortController().signal,
      maxTokensOverride: 16384,
    });

    expect(res.content).toBe('ok');
    expect(presetToGeneratePayload).toHaveBeenCalledWith(
      {},
      { openai_max_tokens: 16384 },
      { model: 'gpt-5', messages: [{ role: 'user', content: 'hi' }] },
    );
    expect(captured[0].max_completion_tokens).toBe(16384);
    expect('max_tokens' in captured[0]).toBe(false);
  });

  it('omits <StatusPlaceHolderImpl/> from MVU OUTPUT_FORMAT, skips all-readonly objects in updateRules, and accepts RFC 6902 move with path', () => {
    const asset = makeAsset();
    const ops = buildMvuZodScaffoldOps(asset);
    const applied = applyOpsToFresh(asset.avatar, ops, asset.card, asset.worldbook);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const entries = getSortedWorldbookEntries({ ...asset, worldbook: applied.nextWorldbook });
    const outputEntry = entries.find((e) => e.comment === '[mvu_update]变量输出格式')!;
    expect(outputEntry.content).not.toContain('<StatusPlaceHolderImpl/>');

    const readonlyOnlyAsset = makeAsset();
    const customOps = buildMvuZodScaffoldOps(readonlyOnlyAsset, {
      schemaRoot: {
        id: 'root',
        key: 'Schema',
        kind: 'object',
        children: [
          {
            id: 'cfg',
            key: '常量组',
            kind: 'object',
            children: [{ id: 'lim', key: '_上限', kind: 'number', defaultMode: 'prefault', defaultValue: 100 }],
          },
          { id: 'hp', key: '生命值', kind: 'number', defaultMode: 'prefault', defaultValue: 50 },
        ],
      },
    });
    const rulesOp = customOps.find(
      (i) => i.op.kind === 'worldbook_add' && i.op.fields.comment === '[mvu_update]变量更新规则',
    )!;
    if (rulesOp.op.kind === 'worldbook_add') {
      expect(rulesOp.op.fields.content).not.toContain('常量组');
      expect(rulesOp.op.fields.content).toContain('生命值');
    }

    const moveWithPath = '<UpdateVariable><JSONPatch>[{"op":"move","from":"/a","path":"/b"}]</JSONPatch></UpdateVariable>';
    expect(extractUpdateVariableBlocks(moveWithPath).hasUpdateCommands).toBe(true);
    const floors = extractHostFloorSnapshots([{ mes: 'start' }, { mes: moveWithPath, variables: [{ stat_data: { b: 1 } }] }]);
    const analysis = analyzeLiveFloor(floors, 1, resolveCardMvuState({ ...asset, card: applied.nextCard, worldbook: applied.nextWorldbook }));
    expect(analysis.anomalies.some((a) => a.includes('JSONPatch'))).toBe(false);
  });

  it('eliminates false positives on monotonic else-if ladders, iframe styles, and multi-decorator @@private while catching real hazards', () => {
    // Standard monotonic ladders should NOT trigger overlap false positives
    expect(sampleStageRanges('if (x >= 80) { a(); } else if (x >= 40) { b(); } else { c(); }')).toEqual([]);
    expect(sampleStageRanges('if (x < 20) { a(); } else if (x < 60) { b(); } else if (x >= 60) { c(); }')).toEqual([]);
    // Separate if blocks on the same variable should NOT be pooled as overlapping
    expect(sampleStageRanges('if (x >= 50) { a(); }\nif (x >= 50) { b(); }')).toEqual([]);
    // Shadowed unreachable branch MUST be flagged
    expect(sampleStageRanges('if (x >= 40) { a(); } else if (x >= 80) { b(); }').join()).toContain('重叠');
    // Manual 5 defensive Number(getvar(...) ?? 0) pattern MUST be parsed and catch gaps
    expect(
      sampleStageRanges(
        "if (Number(getvar('stat_data.角色.好感度') ?? 0) < 20) {} else if (Number(getvar('stat_data.角色.好感度') ?? 0) > 20) {}",
      ).join(),
    ).toContain('空缺');

    // Spec-compliant floor iframe using `*` and `body { margin: 0 }` must produce 0 warnings
    const cleanIframe = '```html\n<!DOCTYPE html><html><head><style>*{box-sizing:border-box}body{margin:0;background:transparent}</style></head><body><div>ok</div></body></html>\n```';
    expect(inspectMarkup(cleanIframe, true)).toEqual([]);
    // Inline HTML bare descendant selector and multiline template literal $1 MUST be caught
    expect(inspectMarkup('<style>div span { color: red; }</style>', true).join()).toContain('全局样式');
    expect(inspectMarkup('<script>const s = `\n$1\n`;</script>', true).join()).toContain('text/plain');

    // Multi-decorator header with @@private on line 2 must NOT false-positive, and non-directive `@@ -1,2` lines in body must NOT warn
    const parsedHeader = parseTemplateHeader('@@activate\n@@private\n@@ -1,2 +1,2 @@\n<% const v = 1; %>');
    expect(parsedHeader.warnings).toEqual([]);
    const a = makeAsset([
      {
        constant: true,
        content: '@@activate\n@@private\n<% const v = 1; %>',
      },
      {
        key: ['/api/files', '/[bad/i'],
      },
    ]);
    const report = inspectCard(a);
    expect(report.issues.some((i) => i.problem.includes('@@private'))).toBe(false);
    expect(report.issues.some((i) => i.problem.includes('正则关键词无法编译'))).toBe(true);
    expect(report.jobs).toEqual([]);
  });

  it('guards .docx nested paragraphs, out-of-range entities, encrypted ZIPs, size limits and corrupt deflate without unhandled rejections', async () => {
    // Nested <w:p> textbox inside outer <w:p> + <mc:Fallback> duplicate + out-of-range numeric entity
    const xml = [
      '<w:document><w:body>',
      '<w:p><w:r><w:t>Before </w:t></w:r>',
      '<mc:AlternateContent><mc:Choice><w:drawing><w:txbxContent><w:p><w:r><w:t>BoxText</w:t></w:r></w:p></w:txbxContent></w:drawing></mc:Choice>',
      '<mc:Fallback><w:p><w:r><w:t>DuplicateFallback</w:t></w:r></w:p></mc:Fallback></mc:AlternateContent>',
      '<w:r><w:t>After &#99999999; &#x4E2D;</w:t></w:r></w:p>',
      '</w:body></w:document>',
    ].join('');
    const extracted = extractTextFromWordDocumentXml(xml);
    expect(extracted).toContain('Before After &#99999999; 中');
    expect(extracted).toContain('BoxText');
    expect(extracted).not.toContain('DuplicateFallback');

    // Encrypted docx must fail cleanly
    const encryptedZip = buildMinimalZip([
      { name: 'word/document.xml', data: new TextEncoder().encode('<w:document/>'), flags: 0x0001 },
    ]);
    await expect(extractPlainTextFromDocx(encryptedZip)).rejects.toThrow('已加密');

    // Declared oversized XML must fail cleanly
    const giantZip = buildMinimalZip([
      { name: 'word/document.xml', data: new Uint8Array([1]), declaredUncompressedSize: 64 * 1024 * 1024 },
    ]);
    await expect(extractPlainTextFromDocx(giantZip)).rejects.toThrow('安全上限');

    // Corrupt deflate stream must reject cleanly with zero unhandledRejection
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    const proc = (globalThis as {
      process?: {
        on?: (ev: string, fn: (reason: unknown) => void) => void;
        off?: (ev: string, fn: (reason: unknown) => void) => void;
      };
    }).process;
    proc?.on?.('unhandledRejection', onUnhandled);
    try {
      const corruptZip = buildMinimalZip([
        { name: 'word/document.xml', data: new Uint8Array([0xff, 0xff, 0xff, 0xff]), method: 8 },
      ]);
      await expect(extractPlainTextFromDocx(corruptZip)).rejects.toThrow();
      await new Promise((r) => setTimeout(r, 20));
      expect(unhandled).toEqual([]);
    } finally {
      proc?.off?.('unhandledRejection', onUnhandled);
    }

    // Raw file size cap in docIngest
    await expect(
      ingestReferenceDocument(
        { name: 'huge.txt', size: 25 * 1024 * 1024, arrayBuffer: async () => new ArrayBuffer(0) },
      ),
    ).rejects.toThrow('超过上限');
  });

  it('validates card.name non-empty, depth_prompt.role, and worldbook/regex patch field types', () => {
    const asset = makeAsset([{ comment: 'Base', content: 'hello' }]);

    const emptyName = parseAssistantProtocolContent(
      '<cw_patch>{"ops":[{"kind":"card_field_update","field":"name","edit":{"mode":"full","value":"   "}}]}</cw_patch>',
      'patch',
      asset,
    );
    expect(emptyName.stagedItems).toHaveLength(0);
    expect(emptyName.patchErrors.join()).toContain('不能为空');

    // Defense-in-depth inside diffEngine even for pre-existing/tweaked ops
    const forgedEmptyName = {
      id: 'd1',
      targetAvatar: 'Alice.png',
      summary: 'blank',
      selected: true,
      status: 'pending' as const,
      createdAt: 1,
      updatedAt: 1,
      op: {
        kind: 'card_field_update' as const,
        field: 'name' as const,
        edit: { mode: 'full' as const, value: '' },
        expectedBefore: 'Alice',
      },
    };
    expect(evaluateSingleOpAgainstFresh(forgedEmptyName, asset.card, asset.worldbook)).not.toBeNull();
    expect(applyOpsToFresh('Alice.png', [forgedEmptyName], asset.card, asset.worldbook).ok).toBe(false);

    // depth_prompt role normalization & validation
    const normalizedDp = parseAssistantProtocolContent(
      '<cw_patch>{"ops":[{"kind":"card_field_update","field":"depth_prompt","value":{"prompt":"p","role":"User","depth":2}}]}</cw_patch>',
      'patch',
      asset,
    );
    expect(normalizedDp.stagedItems).toHaveLength(1);
    if (normalizedDp.stagedItems[0].op.kind === 'card_field_update') {
      expect(normalizedDp.stagedItems[0].op.depthPromptMeta?.role).toBe('user');
    }
    const badDp = parseAssistantProtocolContent(
      '<cw_patch>{"ops":[{"kind":"card_field_update","field":"depth_prompt","value":{"prompt":"p","role":"narrator"}}]}</cw_patch>',
      'patch',
      asset,
    );
    expect(badDp.stagedItems).toHaveLength(0);
    expect(badDp.patchErrors.join()).toContain('depth_prompt.role');

    // Wrong field types in worldbook_update and regex_add must be rejected
    const badWb = parseAssistantProtocolContent(
      '<cw_patch>{"ops":[{"kind":"worldbook_update","uid":0,"fields":{"position":"4"}},{"kind":"worldbook_update","uid":0,"fields":{"content":null}}]}</cw_patch>',
      'patch',
      asset,
    );
    expect(badWb.stagedItems).toHaveLength(0);
    expect(badWb.patchErrors).toHaveLength(2);
  });

  it('overlays staged worldbook_add on unbound cards in sandbox preview, respects prompt order in topology, and fixes multi-group dry-run', async () => {
    // 1. Unbound card virtual preview overlay
    const unbound = makeAsset([], { unbound: true });
    const parsed = parseAssistantProtocolContent(
      '<cw_patch>{"ops":[{"kind":"worldbook_add","fields":{"comment":"[InitVar]","disable":true,"content":"hp: 99"}}]}</cw_patch>',
      'patch',
      unbound,
    );
    const virtual = composeVirtualPreviewAsset(unbound, {
      overlayStagedDiff: true,
      stagedDiffItems: parsed.stagedItems,
    });
    expect(virtual.overlaidDiffCount).toBe(1);
    expect(virtual.overlayWarnings).toEqual([]);
    expect(virtual.mvuState.initVar.found).toBe(true);
    expect(virtual.mvuState.initVar.data.hp).toBe(99);

    // 2. Topology slot order (↑EM/↓EM before @D) and ascending order within position 0..6
    const orderedAsset = makeAsset([
      { comment: 'output', position: 4, depth: 0, order: 120 },
      { comment: 'state', position: 4, depth: 0, order: 100 },
      { comment: 'rules', position: 4, depth: 0, order: 110 },
      { comment: 'em', position: 5, order: 10 },
    ]);
    const lanes = bookLanes(orderedAsset);
    const emIdx = lanes.findIndex((l) => l.position === 5);
    const d0Idx = lanes.findIndex((l) => l.position === 4 && l.depth === 0);
    expect(emIdx).toBeLessThan(d0Idx);
    expect(lanes[d0Idx].items.map((e) => e.comment)).toEqual(['state', 'rules', 'output']);
    const reordered = orderProposals(orderedAsset);
    expect(reordered.map((i) => (i.op.kind === 'worldbook_update' ? [i.op.uid, i.op.fields.order] : []))).toEqual([
      [1, 10],
      [2, 20],
      [0, 30],
    ]);

    // 3. Multi-group Inclusion Group: entry eliminated in group A must not poison group B
    const multiGroupAsset = makeAsset([
      { comment: 'A_win', key: ['go'], group: 'A', groupOverride: true, order: 100, content: 'triggerB' },
      { comment: 'AB_lose', key: ['go'], group: 'A, B', groupOverride: false, order: 50, content: 'x' },
      { comment: 'B_rec', key: ['triggerB'], group: 'B', order: 50, content: 'survived' },
      { comment: 'slash_literal', key: ['/api/files'], content: 'literal path' },
    ]);
    const dry = await runWorldInfoDryRun({
      asset: multiGroupAsset,
      context: null,
      liveHostAvatar: null,
      sourceMode: 'custom_text',
      customText: 'go /API/FILES',
    });
    expect(dry.primaryItems[0].activated).toBe(true);
    expect(dry.primaryItems[1].activated).toBe(false);
    expect(dry.primaryItems[2].activated).toBe(true);
    expect(dry.primaryItems[3].activated).toBe(true);
  });

  it('includes 1-based turn cue in folded Slot 5 placeholders and whitelists manualOverrides on backup import/merge', () => {
    const assembled = assembleOrderedPrompts({
      presetSnapshot: null,
      lensProfile: null,
      promptPacks: [],
      threadHistory: [
        {
          id: 'u1',
          role: 'user',
          kind: 'chat',
          content: 'Turn 1',
          createdAt: 1,
          status: 'done',
          attachments: [
            { id: 'att1', fileName: 'lore.txt', fileType: 'txt', encoding: 'utf-8', charCount: 10, content: 'secret', collapsed: true },
          ],
        },
        {
          id: 'r1',
          role: 'user',
          kind: 'read_result',
          readTurnRootId: 'u1',
          readSummary: 'T1 read',
          content: 'body',
          collapsedInContext: true,
          createdAt: 2,
          status: 'done',
        },
      ],
    });
    const text = assembled.orderedPrompts.map((p) => p.content).join('\n');
    expect(text).toContain('第 1 轮');
    expect(text).toContain('turnRange:[1,1]');

    const imported = parseWorkbenchBackupJson(
      JSON.stringify({
        format: 'st-card-workbench-backup',
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        config: {
          schemaVersion: 1,
          presetSourceMode: 'in_use',
          presetProfiles: {},
          promptPacks: [],
          scratchpad: [],
          manualOverrides: {
            st_worldbook_official: 'custom official',
            __proto_evil__: 'injected',
          },
        },
        threads: [],
      }),
    );
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(Object.keys(imported.config.manualOverrides ?? {})).toEqual(['st_worldbook_official']);

    const merged = mergeWorkbenchData(
      {
        config: {
          schemaVersion: 1,
          storageMode: 'server_files',
          presetSourceMode: 'in_use',
          selectedNamedPreset: '',
          presetProfiles: {},
          promptPacks: [],
          scratchpad: [],
          manualOverrides: { unknown_key: 'bad', multi_npc: 'keep' },
        },
        threadsIndex: null,
        threads: [],
      },
      {
        config: imported.config,
        threads: imported.threads,
      },
      'server_files',
    );
    expect(Object.keys(merged.config.manualOverrides ?? {}).sort()).toEqual([
      'multi_npc',
      'st_worldbook_official',
    ]);
  });
});
