// @vitest-environment jsdom
import { createApp, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BoundAssetState,
  HostChatMessage,
  RawCharacterCard,
  RawWorldbookData,
  SillyTavernContext,
  WIGlobalScanData,
  WIPromptResult,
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

  it('passes strictly reversed string[] and isDryRun=true to getWorldInfoPrompt, supports promptEntrySources + vanilla fallback, and runs offline primary-WB simulation when host is on another character', async () => {
    const asset = makeAliceAssetWithWb();
    const hostChat: HostChatMessage[] = [
      { name: 'Alice', is_user: false, mes: '欢迎来到炼金工坊！' },
      { name: 'System', is_user: false, is_system: true, mes: '系统隐藏提示应被过滤' },
      { name: 'User', is_user: true, mes: '请给我看看今天的星光药剂。' },
    ];

    // Verify reversed string[] helper directly
    const reversed = buildReversedChatForWorldInfo('live_chat', { hostChat, includeNames: true });
    expect(reversed).toEqual([
      'User: 请给我看看今天的星光药剂。',
      'Alice: 欢迎来到炼金工坊！',
    ]);

    // 1. Live in-character mode with enhanced promptEntrySources + allActivatedEntries
    const getWorldInfoPrompt = vi.fn(
      async (
        chatForWI: string[],
        maxContext: number,
        isDryRun: boolean,
        globalScanData: WIGlobalScanData,
      ): Promise<WIPromptResult> => {
        expect(chatForWI).toEqual([
          'User: 请给我看看今天的星光药剂。',
          'Alice: 欢迎来到炼金工坊！',
        ]);
        expect(maxContext).toBe(16384);
        expect(isDryRun).toBe(true);
        expect(globalScanData.trigger).toBe('normal');
        expect(globalScanData.characterDescription).toContain('master alchemist');
        expect(globalScanData.personaDescription).toBe('Traveler persona');

        return {
          worldInfoBefore: '星光药剂需要银月露与星尘草共同熬制。\n全局世界观规则。',
          worldInfoAfter: '',
          allActivatedEntries: new Set([
            {
              world: 'Alice_WB',
              uid: 1,
              comment: 'D1 变量更新规则',
              constant: true,
              position: 4,
              depth: 1,
              content: '每次回复末尾输出 <UpdateVariable> 块。',
            },
            {
              world: 'Alice_WB',
              uid: 2,
              comment: '星光药剂配方',
              constant: false,
              key: ['星光药剂'],
              position: 0,
              content: '星光药剂需要银月露与星尘草共同熬制。',
            },
            {
              world: 'GlobalLore',
              uid: 99,
              comment: '全局通用设定',
              constant: true,
              position: 0,
              content: '全局世界观规则。',
            },
          ]),
          promptEntrySources: {
            version: 1,
            before: [
              { world: 'Alice_WB', uid: 2, content: '星光药剂需要银月露与星尘草共同熬制。' },
              { world: 'GlobalLore', uid: 99, content: '全局世界观规则。' },
            ],
            after: [],
            anBefore: [],
            anAfter: [],
            examples: [],
            depth: [
              {
                depth: 1,
                role: 0,
                entries: [
                  { world: 'Alice_WB', uid: 1, content: '每次回复末尾输出 <UpdateVariable> 块。' },
                ],
              },
            ],
            outlets: {},
          },
        };
      },
    );

    const hostCtx: SillyTavernContext = {
      characters: [asset.card],
      characterId: 0,
      chat: hostChat,
      maxContext: 16384,
      powerUserSettings: { persona_description: 'Traveler persona' },
      extensionSettings: {
        world_info: { globalSelect: ['GlobalLore', 'ExtraGlobal'], includeNames: true, depth: 4 },
      },
      getWorldInfoPrompt,
    };

    const liveReport = await runWorldInfoDryRun({
      asset,
      context: hostCtx,
      liveHostAvatar: 'Alice.png',
      sourceMode: 'live_chat',
    });

    expect(getWorldInfoPrompt).toHaveBeenCalledTimes(1);
    expect(liveReport.mode).toBe('host_live_dry_run');
    expect(liveReport.usedFallbackMatcher).toBe(false);
    expect(liveReport.primaryActivatedCount).toBe(2);
    expect(liveReport.externalActivatedCount).toBe(1);
    expect(liveReport.mountedGlobalWorldbooks).toEqual(['GlobalLore', 'ExtraGlobal']);
    expect(liveReport.externalGroups).toHaveLength(1);
    expect(liveReport.externalGroups[0].worldName).toBe('GlobalLore');
    expect(liveReport.primaryItems.find((i) => i.uid === 1)?.status).toBe('activated_constant');
    expect(liveReport.primaryItems.find((i) => i.uid === 2)?.status).toBe('activated_keyword');
    expect(liveReport.primaryItems.find((i) => i.uid === 2)?.matchedKeys).toContain('星光药剂');
    expect(liveReport.primaryItems.find((i) => i.uid === 3)?.status).toBe('inactive_green');
    expect(liveReport.primaryItems.find((i) => i.uid === 0)?.status).toBe('disabled');

    // 2. Vanilla SillyTavern fallback (no promptEntrySources, no allActivatedEntries)
    const vanillaCtx: SillyTavernContext = {
      ...hostCtx,
      getWorldInfoPrompt: vi.fn(async (_c, _m, isDryRun) => {
        expect(isDryRun).toBe(true);
        return {
          worldInfoBefore: '星光药剂需要银月露与星尘草共同熬制。',
          worldInfoDepth: [{ depth: 1, role: 0, entries: ['每次回复末尾输出 <UpdateVariable> 块。'] }],
        };
      }),
    };
    const vanillaReport = await runWorldInfoDryRun({
      asset,
      context: vanillaCtx,
      liveHostAvatar: 'Alice.png',
      sourceMode: 'live_chat',
    });
    expect(vanillaReport.mode).toBe('host_live_dry_run');
    expect(vanillaReport.usedFallbackMatcher).toBe(true);
    expect(vanillaReport.primaryActivatedCount).toBe(2);

    // 3. Offline / different active host character ('Bob.png'): NEVER calls getWorldInfoPrompt!
    const bobGuardSpy = vi.fn();
    const offlineCtx: SillyTavernContext = {
      ...hostCtx,
      getWorldInfoPrompt: bobGuardSpy,
    };
    const offlineReport = await runWorldInfoDryRun({
      asset,
      context: offlineCtx,
      liveHostAvatar: 'Bob.png',
      sourceMode: 'custom_text',
      customText: 'User: 给我介绍一下星光药剂吧',
    });
    expect(bobGuardSpy).not.toHaveBeenCalled();
    expect(offlineReport.mode).toBe('offline_primary_simulation');
    expect(offlineReport.mountedGlobalWorldbooks).toEqual(['GlobalLore', 'ExtraGlobal']);
    // Constant uid=1 + keyword uid=2 ('星光药剂') + 1-pass recursive uid=4 ('银月露' inside uid=2 content!)
    expect(offlineReport.primaryItems.find((i) => i.uid === 1)?.status).toBe('activated_constant');
    expect(offlineReport.primaryItems.find((i) => i.uid === 2)?.status).toBe('activated_keyword');
    expect(offlineReport.primaryItems.find((i) => i.uid === 4)?.status).toBe('activated_recursive');
    expect(offlineReport.primaryItems.find((i) => i.uid === 3)?.status).toBe('inactive_green');
    expect(offlineReport.primaryItems.find((i) => i.uid === 0)?.status).toBe('disabled');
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
      getWorldInfoPrompt: vi.fn(async () => ({
        allActivatedEntries: new Set([
          { world: 'Alice_WB', uid: 1, comment: 'D1 变量更新规则', constant: true, position: 4, depth: 1, content: '每次回复末尾输出 <UpdateVariable> 块。' },
          { world: 'Alice_WB', uid: 2, comment: '星光药剂配方', constant: false, key: ['星光药剂'], position: 0, content: '星光药剂需要银月露与星尘草共同熬制。' },
          { world: 'GlobalLore', uid: 99, comment: '全局规则', constant: true, position: 0, content: '这是全局世界书内容。' },
        ]),
        promptEntrySources: {
          version: 1 as const,
          before: [
            { world: 'Alice_WB', uid: 2, content: '星光药剂需要银月露与星尘草共同熬制。' },
            { world: 'GlobalLore', uid: 99, content: '这是全局世界书内容。' },
          ],
          after: [],
          anBefore: [],
          anAfter: [],
          examples: [],
          depth: [{ depth: 1, role: 0, entries: [{ world: 'Alice_WB', uid: 1, content: '每次回复末尾输出 <UpdateVariable> 块。' }] }],
          outlets: {},
        },
      })),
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

    // 1. Top global-mount reminder pill shows mounted GlobalLore
    const globalPill = mountEl.querySelector('.st-cw-wi-global-pill--mounted') as HTMLButtonElement | null;
    expect(globalPill).not.toBeNull();
    expect(globalPill!.textContent).toContain('已挂载 1 本全局书');

    // 2. Bottom external drawer is COLLAPSED by default!
    expect(mountEl.querySelector('.st-cw-wi-external-body')).toBeNull();

    // Clicking global pill expands bottom external drawer showing GlobalLore group
    globalPill!.click();
    await flushUi();
    const extBody = mountEl.querySelector('.st-cw-wi-external-body');
    expect(extBody).not.toBeNull();
    expect(extBody!.textContent).toContain('GlobalLore');
    expect(extBody!.textContent).toContain('全局规则');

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
});
