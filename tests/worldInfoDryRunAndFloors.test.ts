// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BoundAssetState,
  HostChatMessage,
  RawCharacterCard,
  RawWorldbookData,
  SillyTavernContext,
} from '@/types';
import { deepClone, DEFAULT_UNSET_SENTINEL } from '@/domain/diffEngine';
import {
  analyzeLiveFloor,
  computeStatDataDiff,
  extractHostFloorSnapshots,
  formatLiveAuditionDiagnosticsForChat,
  selectDefaultFloorIndex,
} from '@/domain/liveFloorDiagnostics';
import { resolveCardMvuState } from '@/domain/mvuScaffold';
import {
  buildReversedChatForWorldInfo,
  runWorldInfoDryRun,
} from '@/domain/worldInfoDryRun';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import { HostAuditionBridge, WORKBENCH_TEST_CHAT_NAME } from '@/services/hostAuditionBridge';
import type { WorkbenchStorageProvider } from '@/services/storage/types';
import { createWorkbenchStore } from '@/state/workbenchStore';
import LiveAuditionPane from '@/ui/components/LiveAuditionPane.vue';

function createMemoryStorage(): WorkbenchStorageProvider {
  const files = new Map<string, string>();
  return {
    mode: 'server_files',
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

async function flushUi(rounds = 5): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await nextTick();
    await new Promise((r) => setTimeout(r, 15));
  }
}

function makeAliceAssetWithWb(): BoundAssetState {
  const card: RawCharacterCard = {
    avatar: 'Alice.png',
    name: 'Alice',
    chat: WORKBENCH_TEST_CHAT_NAME,
    description: 'Alice is a master alchemist in the workshop.',
    personality: 'Calm and curious',
    scenario: 'Evening rain at the alchemy tower',
    first_mes: 'Welcome to the workshop!',
    data: {
      name: 'Alice',
      description: 'Alice is a master alchemist in the workshop.',
      personality: 'Calm and curious',
      scenario: 'Evening rain at the alchemy tower',
      creator_notes: 'Synthetic test card',
      first_mes: 'Welcome to the workshop!',
      alternate_greetings: [],
      extensions: {
        world: 'Alice_WB',
        depth_prompt: { prompt: 'Keep tone cozy.' },
        regex_scripts: [],
        tavern_helper: {
          scripts: [
            {
              type: 'script',
              id: 'sc_schema',
              name: '变量结构 (MVU_ZOD)',
              enabled: true,
              content: [
                'export const Schema = z.object({',
                '  角色: z.object({',
                '    好感度: z.coerce.number().min(0).max(100).default(20),',
                '    心情: z.string().default("平静"),',
                '  }).prefault({}),',
                '});',
                '$(() => { registerMvuSchema(Schema); });',
              ].join('\n'),
            },
          ],
          variables: {},
        },
      },
    },
  };

  const worldbook: RawWorldbookData = {
    entries: {
      '0': {
        uid: 0,
        key: [],
        keysecondary: [],
        comment: '[InitVar]',
        content: '角色:\n  好感度: 20\n  心情: 平静\n',
        constant: false,
        selective: false,
        selectiveLogic: 0,
        order: 1,
        position: 0,
        disable: true,
        excludeRecursion: true,
        preventRecursion: true,
        delayUntilRecursion: 0,
        depth: 4,
        role: 0,
        scanDepth: null,
      },
      '1': {
        uid: 1,
        key: [],
        keysecondary: [],
        comment: 'D1 变量更新规则',
        content: '每次回复末尾输出 <UpdateVariable> 块。',
        constant: true,
        selective: false,
        selectiveLogic: 0,
        order: 100,
        position: 4,
        disable: false,
        excludeRecursion: false,
        preventRecursion: false,
        delayUntilRecursion: 0,
        depth: 1,
        role: 0,
        scanDepth: null,
      },
      '2': {
        uid: 2,
        key: ['星光药剂', '魔药'],
        keysecondary: [],
        comment: '星光药剂配方',
        content: '星光药剂需要银月露与星尘草共同熬制。',
        constant: false,
        selective: false,
        selectiveLogic: 0,
        order: 80,
        position: 0,
        disable: false,
        excludeRecursion: false,
        preventRecursion: false,
        delayUntilRecursion: 0,
        depth: 4,
        role: 0,
        scanDepth: 3,
      },
      '3': {
        uid: 3,
        key: ['地下密室'],
        keysecondary: [],
        comment: '地下密室机关',
        content: '书架第三格藏有通往密室的黄铜钥匙。',
        constant: false,
        selective: false,
        selectiveLogic: 0,
        order: 70,
        position: 1,
        disable: false,
        excludeRecursion: false,
        preventRecursion: false,
        delayUntilRecursion: 0,
        depth: 4,
        role: 0,
        scanDepth: 2,
      },
      '4': {
        uid: 4,
        key: ['银月露'],
        keysecondary: [],
        comment: '银月露采集地（递归）',
        content: '银月露仅在满月夜于北岭湖畔凝结。',
        constant: false,
        selective: false,
        selectiveLogic: 0,
        order: 60,
        position: 1,
        disable: false,
        excludeRecursion: false,
        preventRecursion: false,
        delayUntilRecursion: 0,
        depth: 4,
        role: 0,
        scanDepth: 2,
      },
    },
  };

  return {
    avatar: 'Alice.png',
    primaryWorldbookName: 'Alice_WB',
    primaryWorldbookStatus: 'loaded',
    cardFingerprint: 'fp_c',
    worldbookFingerprint: 'fp_w',
    loadedAt: 1000,
    externalModified: false,
    card,
    worldbook,
  };
}

describe('Phase 4 World Info Dry-Run Inspector & Live Floor MVU Variable Diagnostics', () => {
  let mountEl: HTMLElement;

  beforeEach(() => {
    mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
  });

  afterEach(() => {
    mountEl.remove();
    vi.restoreAllMocks();
  });

  it('runs pure read-only local primary-WB dry-run with zero getWorldInfoPrompt calls, isolates cross-card live chats, and scans constant/keyword/recursive entries', async () => {
    const asset = makeAliceAssetWithWb();
    const hostChat: HostChatMessage[] = [
      { name: 'Alice', is_user: false, mes: '欢迎来到炼金工坊！' },
      { name: 'System', is_user: false, is_system: true, mes: '系统隐藏提示应被过滤（地下密室）' },
      { name: 'User', is_user: true, mes: '请给我看看今天的星光药剂。' },
    ];

    // Verify reversed string[] helper directly (excludes is_system)
    const reversed = buildReversedChatForWorldInfo('live_chat', { hostChat, includeNames: true });
    expect(reversed).toEqual([
      'User: 请给我看看今天的星光药剂。',
      'Alice: 欢迎来到炼金工坊！',
    ]);

    const forbiddenHostDryRunSpy = vi.fn(async () => {
      throw new Error('getWorldInfoPrompt MUST NEVER be called!');
    });

    const hostCtx: SillyTavernContext = {
      characters: [asset.card],
      characterId: 0,
      chat: hostChat,
      maxContext: 16384,
      chatMetadata: { world_info: 'Alice_Chat_Lore' },
      extensionSettings: {
        world_info: { globalSelect: ['GlobalLore', 'ExtraGlobal'], includeNames: true, depth: 4 },
      },
      getWorldInfoPrompt: forbiddenHostDryRunSpy,
    };

    // 1. Live in-character mode ('Alice.png'): scans Alice's chat locally, ZERO host getWorldInfoPrompt calls
    const liveReport = await runWorldInfoDryRun({
      asset,
      context: hostCtx,
      liveHostAvatar: 'Alice.png',
      sourceMode: 'live_chat',
    });

    expect(forbiddenHostDryRunSpy).not.toHaveBeenCalled();
    expect(liveReport.mode).toBe('local_primary_dry_run');
    expect(liveReport.isLiveHostCardMatched).toBe(true);
    expect(liveReport.scannedMessageCount).toBe(2);
    // Constant uid=1 + keyword uid=2 ('星光药剂') + 1-pass recursive uid=4 ('银月露' inside uid=2 content)
    expect(liveReport.primaryActivatedCount).toBe(3);
    expect(liveReport.mountedGlobalWorldbooks).toEqual(['GlobalLore', 'ExtraGlobal']);
    expect(liveReport.chatBoundWorldbook).toBe('Alice_Chat_Lore');
    expect(liveReport.primaryItems.find((i) => i.uid === 1)?.status).toBe('activated_constant');
    expect(liveReport.primaryItems.find((i) => i.uid === 2)?.status).toBe('activated_keyword');
    expect(liveReport.primaryItems.find((i) => i.uid === 2)?.matchedKeys).toContain('星光药剂');
    expect(liveReport.primaryItems.find((i) => i.uid === 4)?.status).toBe('activated_recursive');
    expect(liveReport.primaryItems.find((i) => i.uid === 3)?.status).toBe('inactive_green');
    expect(liveReport.primaryItems.find((i) => i.uid === 0)?.status).toBe('disabled');

    // 2. Cross-card isolation ('Bob.png' open in host with Alice's keywords in Bob's chat):
    //    live_chat MUST pass [] so Bob's chat NEVER triggers Alice's green-light keywords!
    const bobCtx: SillyTavernContext = {
      ...hostCtx,
      chat: [
        { name: 'User', is_user: true, mes: 'Bob，我找到星光药剂和地下密室了！' },
      ],
      chatMetadata: { world_info: 'Bob_Chat_Lore' },
      getWorldInfoPrompt: forbiddenHostDryRunSpy,
    };
    const crossCardLiveReport = await runWorldInfoDryRun({
      asset,
      context: bobCtx,
      liveHostAvatar: 'Bob.png',
      sourceMode: 'live_chat',
    });
    expect(forbiddenHostDryRunSpy).not.toHaveBeenCalled();
    expect(crossCardLiveReport.isLiveHostCardMatched).toBe(false);
    expect(crossCardLiveReport.scannedMessageCount).toBe(0);
    // Only constant uid=1 activates; uid=2 ('星光药剂') and uid=3 ('地下密室') MUST stay inactive!
    expect(crossCardLiveReport.primaryActivatedCount).toBe(1);
    expect(crossCardLiveReport.primaryItems.find((i) => i.uid === 1)?.status).toBe('activated_constant');
    expect(crossCardLiveReport.primaryItems.find((i) => i.uid === 2)?.status).toBe('inactive_green');
    expect(crossCardLiveReport.primaryItems.find((i) => i.uid === 3)?.status).toBe('inactive_green');
    // Bob's chat-bound worldbook does not bleed into Alice's report; global list still shown
    expect(crossCardLiveReport.chatBoundWorldbook).toBe('');
    expect(crossCardLiveReport.mountedGlobalWorldbooks).toEqual(['GlobalLore', 'ExtraGlobal']);

    // 3. Custom text mode works regardless of which character is open in host
    const customReport = await runWorldInfoDryRun({
      asset,
      context: bobCtx,
      liveHostAvatar: 'Bob.png',
      sourceMode: 'custom_text',
      customText: 'User: 给我介绍一下星光药剂吧',
    });
    expect(forbiddenHostDryRunSpy).not.toHaveBeenCalled();
    expect(customReport.mode).toBe('local_primary_dry_run');
    expect(customReport.primaryItems.find((i) => i.uid === 1)?.status).toBe('activated_constant');
    expect(customReport.primaryItems.find((i) => i.uid === 2)?.status).toBe('activated_keyword');
    expect(customReport.primaryItems.find((i) => i.uid === 4)?.status).toBe('activated_recursive');
    expect(customReport.primaryItems.find((i) => i.uid === 3)?.status).toBe('inactive_green');
    expect(customReport.primaryItems.find((i) => i.uid === 0)?.status).toBe('disabled');
  });

  it('reads active swipe_id floor variables without mutating host chat, computes recursive stat_data Diff ignoring $meta/__schema, flags anomalies/Zod issues, and caps diagnostic pack size', () => {
    const asset = makeAliceAssetWithWb();
    const mvuState = resolveCardMvuState(asset);

    const chat: HostChatMessage[] = [
      {
        name: 'Alice',
        is_user: false,
        mes: '第 0 楼开场白',
        swipe_id: 0,
        swipes: ['第 0 楼开场白'],
        variables: [
          {
            stat_data: {
              $meta: { extensible: true },
              __schema: 'ignored',
              角色: { 好感度: 30, 心情: '平静', 旧标签: '初始' },
            },
          },
        ],
      },
      {
        name: 'User',
        is_user: true,
        mes: '你做的药剂真棒！',
      },
      {
        name: 'Alice',
        is_user: false,
        mes: '谢谢夸奖！\n<UpdateVariable>\n_.add("角色.好感度", 5);\n_.set("角色.心情", "开心");\n</UpdateVariable>',
        swipe_id: 1,
        swipes: ['旧 swipe', '谢谢夸奖！\n<UpdateVariable>\n_.add("角色.好感度", 5);\n_.set("角色.心情", "开心");\n</UpdateVariable>'],
        variables: [
          { stat_data: { 角色: { 好感度: 10, 心情: '低落' } } },
          {
            stat_data: {
              $meta: { extensible: false },
              __schema: 'changed_but_ignored',
              角色: { 好感度: 150, 心情: '开心', 新勋章: '炼金赞誉' },
            },
          },
        ],
      },
    ];

    const originalSnapshot = JSON.stringify(chat);
    const floors = extractHostFloorSnapshots(chat);
    expect(floors).toHaveLength(3);
    expect(selectDefaultFloorIndex(floors)).toBe(2);

    // Must read swipe_id=1 (150 / '开心'), NOT swipe_id=0 (10 / '低落')
    expect((floors[2].statData!.角色 as Record<string, unknown>).好感度).toBe(150);
    expect(floors[2].updateVariableBlocks).toHaveLength(1);
    expect(floors[2].hasUpdateCommands).toBe(true);

    // Recursive diff ignores $meta and __schema
    const directDiff = computeStatDataDiff(floors[0].statData, floors[2].statData);
    expect(directDiff.some((d) => d.path.includes('$meta') || d.path.includes('__schema'))).toBe(false);
    expect(directDiff.find((d) => d.path === '角色.好感度')?.numericDelta).toBe(120);
    expect(directDiff.find((d) => d.path === '角色.好感度')?.summaryLine).toContain('30 -> 150 (+120)');
    expect(directDiff.find((d) => d.path === '角色.心情')?.kind).toBe('changed');
    expect(directDiff.find((d) => d.path === '角色.新勋章')?.kind).toBe('added');
    expect(directDiff.find((d) => d.path === '角色.旧标签')?.kind).toBe('removed');

    // Analyze floor catches out-of-range Zod schema issue (150 > max 100)
    const analysis = analyzeLiveFloor(floors, 2, mvuState);
    expect(analysis.previousVarFloorIndex).toBe(0);
    expect(analysis.schemaIssues.some((i) => i.path.includes('好感度'))).toBe(true);
    expect(analysis.anomalies.some((a) => a.includes('好感度'))).toBe(true);

    // Host chat object MUST remain 100% unmutated
    expect(JSON.stringify(chat)).toBe(originalSnapshot);

    // Diagnostic pack stays strictly bounded under maxChars even with long notes
    const pack = formatLiveAuditionDiagnosticsForChat({
      cardName: 'Alice',
      avatar: 'Alice.png',
      chatId: WORKBENCH_TEST_CHAT_NAME,
      isWorkbenchTest: true,
      analysis,
      userNote: '请帮我检查为什么好感度超出上限了。',
      maxChars: 900,
    });
    expect(pack.length).toBeLessThanOrEqual(900);
    expect(pack).toContain('第 #2 楼');
    expect(pack).toContain('角色.好感度: 30 -> 150 (+120)');
  });

  it('mounts LiveAuditionPane with layered World Info filters, default-collapsed global drawer, jump-to-edit event, and one-click diagnostic forwarding', async () => {
    const asset = makeAliceAssetWithWb();
    const diskCards = new Map<string, RawCharacterCard>([['Alice.png', deepClone(asset.card)]]);
    const diskWbs = new Map<string, RawWorldbookData>([['Alice_WB', deepClone(asset.worldbook!)]]);

    const context: SillyTavernContext = {
      characters: [deepClone(asset.card)],
      characterId: 0,
      chatId: WORKBENCH_TEST_CHAT_NAME,
      chat: [
        {
          name: 'Alice',
          is_user: false,
          mes: '欢迎来到工坊！',
          swipe_id: 0,
          variables: [{ stat_data: { 角色: { 好感度: 20, 心情: '平静' } } }],
        },
        { name: 'User', is_user: true, mes: '今天有星光药剂吗？' },
        {
          name: 'Alice',
          is_user: false,
          mes: '当然有！\n<UpdateVariable>\n_.add("角色.好感度", 5);\n</UpdateVariable>',
          swipe_id: 0,
          variables: [{ stat_data: { 角色: { 好感度: 25, 心情: '平静' } } }],
        },
      ],
      maxContext: 8192,
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      extensionSettings: {
        world_info: { globalSelect: ['GlobalLore'], includeNames: true, depth: 4 },
      },
      getRequestHeaders: () => ({}),
      getWorldInfoNames: () => ['Alice_WB', 'GlobalLore'],
      updateWorldInfoList: vi.fn(async () => undefined),
      saveWorldInfo: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
      getWorldInfoPrompt: vi.fn(async () => {
        throw new Error('getWorldInfoPrompt must never be called by LiveAuditionPane');
      }),
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (url.includes('/api/characters/get')) {
        return new Response(JSON.stringify(deepClone(diskCards.get(String(body.avatar_url))!)), { status: 200 });
      }
      if (url.includes('/api/worldinfo/get')) {
        return new Response(JSON.stringify(deepClone(diskWbs.get(String(body.name))!)), { status: 200 });
      }
      if (url.includes('/api/settings/get')) {
        return new Response(JSON.stringify({ world_names: ['Alice_WB', 'GlobalLore'] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const assetBridge = new HostAssetBridge({ getContext: () => context, fetchImpl });
    const auditionBridge = new HostAuditionBridge({ hostAssetBridge: assetBridge, activityDebounceMs: 0 });
    const store = createWorkbenchStore({
      storageFactory: () => createMemoryStorage(),
      hostAssetBridge: assetBridge,
      hostAuditionBridge: auditionBridge,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png');

    const jumpedUids: number[] = [];
    const insertedDiag: string[] = [];

    const app = createApp(LiveAuditionPane, {
      store,
      onOpenWorldbookEntry: (uid: number) => jumpedUids.push(uid),
      onInsertToChat: (text: string) => insertedDiag.push(text),
    });
    app.mount(mountEl);
    await flushUi();

    expect(context.getWorldInfoPrompt).not.toHaveBeenCalled();

    // 1. Top global-mount reminder pill shows mounted GlobalLore
    const globalPill = mountEl.querySelector('.st-cw-wi-global-pill--mounted') as HTMLButtonElement | null;
    expect(globalPill).not.toBeNull();
    expect(globalPill!.textContent).toContain('已挂载 1 本全局书');

    // 2. Bottom external drawer is COLLAPSED by default!
    expect(mountEl.querySelector('.st-cw-wi-external-body')).toBeNull();

    // Clicking global pill expands bottom read-only external mount list showing GlobalLore & local dry-run notice
    globalPill!.click();
    await flushUi();
    const extBody = mountEl.querySelector('.st-cw-wi-external-body');
    expect(extBody).not.toBeNull();
    expect(extBody!.textContent).toContain('GlobalLore');
    expect(extBody!.textContent).toContain('纯只读主书本地模拟');

    // 3. Filter pills: filter to "未命中绿灯" shows uid=3 ('地下密室机关') with its keys
    const missFilterBtn = Array.from(mountEl.querySelectorAll('.st-cw-filter-pill')).find((b) =>
      b.textContent?.includes('未命中绿灯'),
    ) as HTMLButtonElement;
    missFilterBtn.click();
    await flushUi();
    const visibleItems = mountEl.querySelectorAll('.st-cw-wi-item');
    expect(visibleItems.length).toBeGreaterThanOrEqual(1);
    expect(mountEl.textContent).toContain('地下密室机关');
    expect(mountEl.textContent).toContain('地下密室');

    // Click jump-to-edit on first visible item -> emits uid=3
    const editBtn = visibleItems[0].querySelector('button[title*="编辑"]') as HTMLButtonElement;
    editBtn.click();
    await flushUi();
    expect(jumpedUids).toEqual([3]);

    // 4. Floor diff displays `角色.好感度: 20 -> 25 (+5)` and one-click forward emits diagnostic text
    expect(mountEl.textContent).toContain('角色.好感度: 20 -> 25 (+5)');
    const forwardBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('抓取本楼实机表现填入对话'),
    ) as HTMLButtonElement;
    forwardBtn.click();
    await flushUi();
    expect(insertedDiag).toHaveLength(1);
    expect(insertedDiag[0]).toContain('角色.好感度: 20 -> 25 (+5)');
    expect(insertedDiag[0]).toContain('Alice_WB');

    app.unmount();
    await store.dispose();
  });

  it('never calls side-effect-armed getWorldInfoPrompt across Alice -> Bob switches (100% zero host pollution) and pauses background dry-runs when pane active=false', async () => {
    const asset = makeAliceAssetWithWb();
    const originalFilterFn = () => true;

    const aliceMeta: Record<string, unknown> = { note_prompt: 'Alice clean note' };
    const bobMeta: Record<string, unknown> = { note_prompt: 'Bob clean note' };

    const context: SillyTavernContext = {
      characters: [asset.card],
      characterId: 0,
      chatId: WORKBENCH_TEST_CHAT_NAME,
      chat: [{ name: 'User', is_user: true, mes: '星光药剂怎么配？' }],
      maxContext: 8192,
      chatMetadata: aliceMeta,
      extensionPrompts: {
        '2_floating_prompt': {
          value: 'Original Author Note',
          position: 1,
          depth: 4,
          scan: true,
          role: 0,
          filter: originalFilterFn,
        },
      },
      getWorldInfoPrompt: vi.fn(async () => {
        // Armed with real SillyTavern upstream side-effects:
        context.extensionPrompts!['2_floating_prompt'] = {
          value: '[POLLUTED ANTop]\nOriginal Author Note',
          position: 1,
          depth: 4,
        };
        context.chatMetadata!.timedWorldInfo = { sticky: { 'Alice_WB::2': 3 }, cooldown: {} };
        return {};
      }),
    };

    // 1. Run dry-run on Alice -> ZERO calls to getWorldInfoPrompt, zero pollution on Alice!
    const aliceReport = await runWorldInfoDryRun({
      asset,
      context,
      liveHostAvatar: 'Alice.png',
      sourceMode: 'live_chat',
    });
    expect(context.getWorldInfoPrompt).not.toHaveBeenCalled();
    expect(aliceReport.mode).toBe('local_primary_dry_run');
    expect(aliceReport.isLiveHostCardMatched).toBe(true);
    expect(aliceReport.primaryItems.find((i) => i.uid === 2)?.status).toBe('activated_keyword');
    expect(aliceReport.primaryItems.find((i) => i.uid === 4)?.status).toBe('activated_recursive');
    expect(context.extensionPrompts?.['2_floating_prompt']?.value).toBe('Original Author Note');
    expect(context.extensionPrompts?.['2_floating_prompt']?.filter).toBe(originalFilterFn);
    expect(Object.prototype.hasOwnProperty.call(aliceMeta, 'timedWorldInfo')).toBe(false);

    // 2. Switch host chat to Bob -> run dry-run again -> ZERO calls to getWorldInfoPrompt,
    //    Bob's chatMetadata & extensionPrompts untouched, and Bob's chat text NEVER triggers Alice's keywords!
    context.chatMetadata = bobMeta;
    context.chat = [{ name: 'User', is_user: true, mes: '星光药剂与地下密室都在Bob聊天里' }];
    const bobSwitchReport = await runWorldInfoDryRun({
      asset,
      context,
      liveHostAvatar: 'Bob.png',
      sourceMode: 'live_chat',
    });
    expect(context.getWorldInfoPrompt).not.toHaveBeenCalled();
    expect(bobSwitchReport.isLiveHostCardMatched).toBe(false);
    expect(bobSwitchReport.scannedMessageCount).toBe(0);
    expect(bobSwitchReport.primaryItems.find((i) => i.uid === 2)?.status).toBe('inactive_green');
    expect(bobSwitchReport.primaryItems.find((i) => i.uid === 3)?.status).toBe('inactive_green');
    expect(context.extensionPrompts?.['2_floating_prompt']?.value).toBe('Original Author Note');
    expect(context.extensionPrompts?.['2_floating_prompt']?.filter).toBe(originalFilterFn);
    expect(Object.prototype.hasOwnProperty.call(aliceMeta, 'timedWorldInfo')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(bobMeta, 'timedWorldInfo')).toBe(false);

    // 3. Visibility gate: LiveAuditionPane with active=false skips initial & background dry-runs until active=true
    context.chatMetadata = aliceMeta;
    context.chat = [{ name: 'User', is_user: true, mes: '星光药剂怎么配？' }];
    context.constants = { unset: DEFAULT_UNSET_SENTINEL };
    context.getRequestHeaders = () => ({});
    context.getWorldInfoNames = () => ['Alice_WB'];

    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/characters/get')) {
        return new Response(JSON.stringify(deepClone(asset.card)), { status: 200 });
      }
      if (url.includes('/api/worldinfo/get')) {
        return new Response(JSON.stringify(deepClone(asset.worldbook!)), { status: 200 });
      }
      if (url.includes('/api/settings/get')) {
        return new Response(JSON.stringify({ world_names: ['Alice_WB'] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const assetBridge = new HostAssetBridge({ getContext: () => context, fetchImpl });
    const auditionBridge = new HostAuditionBridge({ hostAssetBridge: assetBridge, activityDebounceMs: 0 });
    const store = createWorkbenchStore({
      storageFactory: () => createMemoryStorage(),
      hostAssetBridge: assetBridge,
      hostAuditionBridge: auditionBridge,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png');

    const activeFlag = ref(false);
    const app = createApp({
      setup() {
        return () => h(LiveAuditionPane, { store, active: activeFlag.value });
      },
    });
    app.mount(mountEl);
    await flushUi();

    // While hidden (active=false), dry-run report is not computed yet even after hostChatRevision bumps
    store.hostChatRevision.value += 1;
    await flushUi();
    expect(mountEl.querySelector('.st-cw-wi-summary-strip')).toBeNull();
    expect(context.getWorldInfoPrompt).not.toHaveBeenCalled();

    // Switching pane to active=true computes the local dry-run report immediately (still 0 host calls!)
    activeFlag.value = true;
    await flushUi();
    expect(mountEl.querySelector('.st-cw-wi-summary-strip')).not.toBeNull();
    expect(mountEl.textContent).toContain('实机楼层本地干跑');
    expect(context.getWorldInfoPrompt).not.toHaveBeenCalled();

    app.unmount();
    await store.dispose();
  });

  it('reads global mounted worldbooks from /api/settings/get world_info_settings and live DOM #world_info select', async () => {
    const asset = makeAliceAssetWithWb();

    // 1. Verify HostAssetBridge piggyback-parses top-level world_info_settings from POST /api/settings/get
    const fetchTopLevel = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/characters/get')) {
        return new Response(JSON.stringify(deepClone(asset.card)), { status: 200 });
      }
      if (url.includes('/api/worldinfo/get')) {
        return new Response(JSON.stringify(deepClone(asset.worldbook!)), { status: 200 });
      }
      if (url.includes('/api/settings/get')) {
        return new Response(
          JSON.stringify({
            world_names: ['Alice_WB', 'GlobalServerA', 'GlobalServerB'],
            world_info_settings: {
              world_info: { globalSelect: ['GlobalServerA', 'GlobalServerB'] },
              world_info_include_names: false,
              world_info_depth: 6,
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const bareContext: SillyTavernContext = {
      characters: [asset.card],
      characterId: undefined,
      chat: [{ name: 'User', is_user: true, mes: '星光药剂' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
    };

    const bridge1 = new HostAssetBridge({ getContext: () => bareContext, fetchImpl: fetchTopLevel });
    const names1 = await bridge1.listWorldbookNames({ refresh: true });
    expect(names1).toEqual(['Alice_WB', 'GlobalServerA', 'GlobalServerB']);
    expect(bridge1.getCachedWorldInfoSettings()).toEqual({
      globalSelect: ['GlobalServerA', 'GlobalServerB'],
      includeNames: false,
      depth: 6,
    });

    // Also verify real SillyTavern JSON-string `settings` payload format is parsed cleanly
    const fetchRealSt = vi.fn(async () =>
      new Response(
        JSON.stringify({
          world_names: ['Alice_WB', 'JsonStrGlobal'],
          settings: JSON.stringify({
            world_info_settings: {
              world_info: { globalSelect: ['JsonStrGlobal'] },
              world_info_include_names: true,
              world_info_depth: 3,
            },
          }),
        }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;
    const bridgeReal = new HostAssetBridge({ getContext: () => bareContext, fetchImpl: fetchRealSt });
    await bridgeReal.listWorldbookNames({ refresh: true });
    expect(bridgeReal.getCachedWorldInfoSettings()).toEqual({
      globalSelect: ['JsonStrGlobal'],
      includeNames: true,
      depth: 3,
    });

    // Dry-run & mounted LiveAuditionPane top capsule reflect server-cached global worldbooks even when extensionSettings.world_info is absent!
    const reportFromCache = await runWorldInfoDryRun({
      asset,
      context: bareContext,
      liveHostAvatar: null,
      sourceMode: 'live_chat',
      cachedWorldInfoSettings: bridge1.getCachedWorldInfoSettings(),
    });
    expect(reportFromCache.mountedGlobalWorldbooks).toEqual(['GlobalServerA', 'GlobalServerB']);

    const auditionBridge = new HostAuditionBridge({ hostAssetBridge: bridge1, activityDebounceMs: 0 });
    const store = createWorkbenchStore({
      storageFactory: () => createMemoryStorage(),
      hostAssetBridge: bridge1,
      hostAuditionBridge: auditionBridge,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png');

    const app = createApp(LiveAuditionPane, { store });
    app.mount(mountEl);
    await flushUi();

    const serverPill = mountEl.querySelector('.st-cw-wi-global-pill--mounted');
    expect(serverPill).not.toBeNull();
    expect(serverPill!.textContent).toContain('已挂载 2 本全局书');

    // 2. Host DOM <select id="world_info" multiple> (numeric option values, worldbook name textContent) overrides server cache in real time
    const hostSelect = document.createElement('select');
    hostSelect.id = 'world_info';
    hostSelect.multiple = true;
    const opt0 = document.createElement('option');
    opt0.value = '0';
    opt0.textContent = 'DomGlobalAlpha';
    opt0.selected = true;
    const opt1 = document.createElement('option');
    opt1.value = '1';
    opt1.textContent = 'DomUnselected';
    opt1.selected = false;
    const opt2 = document.createElement('option');
    opt2.value = '2';
    opt2.textContent = 'DomGlobalBeta';
    opt2.selected = true;
    hostSelect.append(opt0, opt1, opt2);
    document.body.appendChild(hostSelect);

    const includeCheckbox = document.createElement('input');
    includeCheckbox.id = 'world_info_include_names';
    includeCheckbox.type = 'checkbox';
    includeCheckbox.checked = false;
    document.body.appendChild(includeCheckbox);

    try {
      const reportFromDom = await runWorldInfoDryRun({
        asset,
        context: bareContext,
        liveHostAvatar: null,
        sourceMode: 'live_chat',
        cachedWorldInfoSettings: bridge1.getCachedWorldInfoSettings(),
      });
      expect(reportFromDom.mountedGlobalWorldbooks).toEqual(['DomGlobalAlpha', 'DomGlobalBeta']);
    } finally {
      hostSelect.remove();
      includeCheckbox.remove();
      app.unmount();
      await store.dispose();
    }
  });
});
