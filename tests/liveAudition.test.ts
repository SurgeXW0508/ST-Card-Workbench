// @vitest-environment jsdom
import { createApp, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  RawCharacterCard,
  RawWorldbookData,
  SillyTavernContext,
} from '@/types';
import { deepClone, DEFAULT_UNSET_SENTINEL } from '@/domain/diffEngine';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import {
  assertWorkbenchTestChatFile,
  HostAuditionBridge,
  WORKBENCH_TEST_CHAT_FILE,
  WORKBENCH_TEST_CHAT_NAME,
} from '@/services/hostAuditionBridge';
import type { WorkbenchStorageProvider } from '@/services/storage/types';
import { createWorkbenchStore } from '@/state/workbenchStore';
import WorkbenchApp from '@/ui/WorkbenchApp.vue';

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

function makeCard(avatar: string, name: string, chat: string, world: string): RawCharacterCard {
  return {
    avatar,
    name,
    chat,
    description: `${name} character description.`,
    first_mes: `Hello from ${name}!`,
    data: {
      name,
      description: `${name} character description.`,
      first_mes: `Hello from ${name}!`,
      alternate_greetings: [],
      extensions: {
        world,
        regex_scripts: [],
        tavern_helper: {
          scripts: [
            {
              type: 'script',
              id: 'sc_schema',
              name: '变量结构',
              enabled: true,
              content:
                'export const Schema = z.object({ 好感度: z.coerce.number().min(0).max(100).default(20) });\n$(() => { registerMvuSchema(Schema); });',
            },
          ],
          variables: {},
        },
      },
    },
  };
}

interface MockHostRig {
  context: SillyTavernContext;
  fetchImpl: typeof fetch;
  emitEvent: (name: string, ...args: unknown[]) => void;
  getListenerCount: (name?: string) => number;
  calls: {
    mergeAttrs: Array<Record<string, unknown>>;
    deleteChats: Array<Record<string, unknown>>;
    forbiddenEditCalls: number;
    openCharacterChatCalls: number;
    selectCharacterCalls: Array<{ id: number | string; switchMenu?: boolean }>;
    reloadCurrentChatCalls: number;
    slashCommands: string[];
    saveChatCalls: number;
    getOneCharacterCalls: string[];
    sequence: string[];
  };
  diskCards: Map<string, RawCharacterCard>;
}

function createMockHostRig(initial: {
  characterId?: number | string;
  chatId?: string;
  aliceChat?: string;
  bobChat?: string;
  aliceFormalChatsOnDisk?: Array<{ file_id: string; file_name: string; last_mes: number }>;
} = {}): MockHostRig {
  const alice = makeCard('Alice.png', 'Alice', initial.aliceChat ?? 'Alice_Formal_Chat', 'Alice_WB');
  const bob = makeCard('Bob.png', 'Bob', initial.bobChat ?? 'Bob_Main_Chat', 'Bob_WB');
  const diskCards = new Map<string, RawCharacterCard>([
    ['Alice.png', deepClone(alice)],
    ['Bob.png', deepClone(bob)],
  ]);
  const diskWbs = new Map<string, RawWorldbookData>([
    ['Alice_WB', { entries: {} }],
    ['Bob_WB', { entries: {} }],
  ]);

  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const emitEvent = (name: string, ...args: unknown[]) => {
    const set = listeners.get(name);
    if (!set) return;
    for (const fn of Array.from(set)) {
      fn(...args);
    }
  };
  const getListenerCount = (name?: string): number => {
    if (name) return listeners.get(name)?.size ?? 0;
    let total = 0;
    for (const set of listeners.values()) total += set.size;
    return total;
  };

  const calls: MockHostRig['calls'] = {
    mergeAttrs: [],
    deleteChats: [],
    forbiddenEditCalls: 0,
    openCharacterChatCalls: 0,
    selectCharacterCalls: [],
    reloadCurrentChatCalls: 0,
    slashCommands: [],
    saveChatCalls: 0,
    getOneCharacterCalls: [],
    sequence: [],
  };

  const context: SillyTavernContext & { openCharacterChat?: () => void } = {
    characters: [alice, bob],
    characterId: initial.characterId,
    groupId: null,
    chatId: initial.chatId ?? '',
    chat:
      initial.characterId !== undefined
        ? [
            { name: 'Alice', is_user: false, mes: 'Floor 0 greeting' },
            { name: 'User', is_user: true, mes: 'Hi Alice' },
            { name: 'Alice', is_user: false, mes: 'Floor 2 reply' },
          ]
        : [],
    constants: { unset: DEFAULT_UNSET_SENTINEL },
    eventTypes: {
      CHAT_CHANGED: 'chat_id_changed',
      MESSAGE_RECEIVED: 'message_received',
      MESSAGE_EDITED: 'message_edited',
      MESSAGE_SWIPED: 'message_swiped',
      MESSAGE_DELETED: 'message_deleted',
      GENERATION_STARTED: 'generation_started',
      GENERATION_ENDED: 'generation_ended',
      GENERATION_STOPPED: 'generation_stopped',
      CHARACTER_RENAMED: 'character_renamed',
      CHARACTER_DELETED: 'characterDeleted',
      CHARACTER_EDITED: 'character_edited',
      WORLDINFO_UPDATED: 'worldinfo_updated',
    },
    eventSource: {
      on(ev, fn) {
        const set = listeners.get(ev) ?? new Set();
        set.add(fn);
        listeners.set(ev, set);
      },
      removeListener(ev, fn) {
        listeners.get(ev)?.delete(fn);
      },
      emit(ev, ...args) {
        emitEvent(ev, ...args);
      },
    },
    getRequestHeaders: () => ({}),
    getWorldInfoNames: () => Array.from(diskWbs.keys()),
    updateWorldInfoList: vi.fn(async () => undefined),
    saveWorldInfo: vi.fn(async (name: string, data: RawWorldbookData) => {
      diskWbs.set(name, deepClone(data));
    }),
    getCharacters: vi.fn(async () => undefined),
    getOneCharacter: vi.fn(async (avatar: string) => {
      calls.getOneCharacterCalls.push(avatar);
      calls.sequence.push(`getOneCharacter:${avatar}`);
      const fresh = diskCards.get(avatar);
      if (fresh && Array.isArray(context.characters)) {
        const idx = context.characters.findIndex((c) => c.avatar === avatar);
        if (idx >= 0) context.characters[idx] = deepClone(fresh);
      }
    }),
    saveChat: vi.fn(async () => {
      calls.saveChatCalls += 1;
      calls.sequence.push('saveChat');
    }),
    selectCharacterById: vi.fn(async (id: number | string, opts?: { switchMenu?: boolean }) => {
      calls.selectCharacterCalls.push({ id, switchMenu: opts?.switchMenu });
      calls.sequence.push(`selectCharacterById:${id}`);
      const numId = Number(id);
      context.characterId = numId;
      context.groupId = null;
      const ch = context.characters?.[numId];
      context.chatId = typeof ch?.chat === 'string' ? ch.chat : '';
      context.chat = [
        { name: ch?.name || 'AI', is_user: false, mes: `Greeting for ${context.chatId}` },
      ];
      emitEvent('chat_id_changed', context.chatId);
    }),
    reloadCurrentChat: vi.fn(async () => {
      calls.reloadCurrentChatCalls += 1;
      calls.sequence.push('reloadCurrentChat');
      const idx = Number(context.characterId);
      const ch = Number.isInteger(idx) ? context.characters?.[idx] : undefined;
      context.chatId = typeof ch?.chat === 'string' ? ch.chat : '';
      context.chat = [
        { name: ch?.name || 'AI', is_user: false, mes: `Reloaded ${context.chatId}` },
      ];
      emitEvent('chat_id_changed', context.chatId);
    }),
    executeSlashCommandsWithOptions: vi.fn(async (cmd: string) => {
      calls.slashCommands.push(cmd);
      calls.sequence.push(`slash:${cmd}`);
      if (cmd.trim() === '/closechat') {
        context.characterId = undefined;
        context.groupId = null;
        context.chatId = '';
        context.chat = [];
        emitEvent('chat_id_changed', '');
      }
    }),
    // Poison pill: MUST NEVER be called!
    openCharacterChat: vi.fn(() => {
      calls.openCharacterChatCalls += 1;
      throw new Error('FORBIDDEN: openCharacterChat must never be called!');
    }),
  };

  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (url.includes('/api/characters/edit')) {
      calls.forbiddenEditCalls += 1;
      throw new Error('FORBIDDEN: /api/characters/edit must never be called!');
    }
    if (url.includes('/api/characters/get')) {
      return new Response(JSON.stringify(deepClone(diskCards.get(String(body.avatar_url))!)), {
        status: 200,
      });
    }
    if (url.includes('/api/characters/merge-attributes')) {
      calls.mergeAttrs.push(deepClone(body));
      calls.sequence.push(`merge:${String(body.avatar)}:${String(body.chat ?? '')}`);
      const card = diskCards.get(String(body.avatar));
      if (card && typeof body.chat === 'string') {
        card.chat = body.chat;
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url.includes('/api/characters/chats')) {
      const list = initial.aliceFormalChatsOnDisk ?? [
        { file_id: WORKBENCH_TEST_CHAT_NAME, file_name: WORKBENCH_TEST_CHAT_FILE, last_mes: 9999 },
        { file_id: 'Alice_Formal_Chat', file_name: 'Alice_Formal_Chat.jsonl', last_mes: 5000 },
      ];
      return new Response(JSON.stringify(list), { status: 200 });
    }
    if (url.includes('/api/chats/delete')) {
      calls.deleteChats.push(deepClone(body));
      calls.sequence.push(`deleteChat:${String(body.chatfile)}`);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url.includes('/api/worldinfo/get')) {
      return new Response(JSON.stringify(deepClone(diskWbs.get(String(body.name))!)), { status: 200 });
    }
    if (url.includes('/api/settings/get')) {
      return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), {
        status: 200,
      });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as unknown as typeof fetch;

  return { context, fetchImpl, emitEvent, getListenerCount, calls, diskCards };
}

describe('Phase 4 [Workbench_Test] Live Audition Lifecycle, Script Hot-Reload, Edge Pill & Mobile Capsule', () => {
  let mountEl: HTMLElement;

  beforeEach(() => {
    mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
    localStorage.clear();
  });

  afterEach(() => {
    mountEl.remove();
    vi.restoreAllMocks();
  });

  it('hard-locks chat deletion strictly to [Workbench_Test].jsonl and blocks every formal chat filename', async () => {
    expect(() => assertWorkbenchTestChatFile(WORKBENCH_TEST_CHAT_FILE)).not.toThrow();
    expect(() => assertWorkbenchTestChatFile('Alice_Formal_Chat.jsonl')).toThrow(/安全拦截/);
    expect(() => assertWorkbenchTestChatFile('[Workbench_Test]')).toThrow(/安全拦截/);
    expect(() => assertWorkbenchTestChatFile('../[Workbench_Test].jsonl')).toThrow(/安全拦截/);
    expect(() => assertWorkbenchTestChatFile('')).toThrow(/安全拦截/);

    const rig = createMockHostRig();
    const assetBridge = new HostAssetBridge({ getContext: () => rig.context, fetchImpl: rig.fetchImpl });
    const auditionBridge = new HostAuditionBridge({ hostAssetBridge: assetBridge });

    await expect(
      auditionBridge.deleteWorkbenchTestChatFile('Alice.png', 'Alice_Formal_Chat.jsonl'),
    ).rejects.toThrow(/安全拦截/);
    expect(rig.calls.deleteChats).toHaveLength(0);
  });

  it('losslessly enters [Workbench_Test] from home / other char / same formal chat (zero openCharacterChat or /api/characters/edit), retains test chat on exit, and restores original chat pointer', async () => {
    // Scenario 1: Starting from Bob.png (another character)
    const rigOther = createMockHostRig({
      characterId: 1,
      chatId: 'Bob_Main_Chat',
      aliceChat: 'Alice_Formal_Chat',
      bobChat: 'Bob_Main_Chat',
    });
    const assetBridge1 = new HostAssetBridge({
      getContext: () => rigOther.context,
      fetchImpl: rigOther.fetchImpl,
    });
    const auditionBridge1 = new HostAuditionBridge({
      hostAssetBridge: assetBridge1,
      activityDebounceMs: 0,
    });

    const enterRes = await auditionBridge1.enterWorkbenchTestChat('Alice.png');
    expect(enterRes.ok).toBe(true);
    if (!enterRes.ok) return;
    expect(enterRes.bookmark?.kind).toBe('character');
    expect(enterRes.bookmark?.originAvatar).toBe('Bob.png');
    expect(enterRes.bookmark?.originChatId).toBe('Bob_Main_Chat');
    expect(enterRes.bookmark?.targetPreviousChatId).toBe('Alice_Formal_Chat');
    expect(rigOther.calls.openCharacterChatCalls).toBe(0);
    expect(rigOther.calls.forbiddenEditCalls).toBe(0);
    expect(rigOther.calls.selectCharacterCalls).toEqual([{ id: '0', switchMenu: false }]);
    expect(rigOther.context.chatId).toBe(WORKBENCH_TEST_CHAT_NAME);

    // Exit retaining test chat (default): zero delete calls, restores Alice's chat pointer to Alice_Formal_Chat and returns to Bob!
    const exitRes = await auditionBridge1.exitAuditionToOrigin('Alice.png', enterRes.bookmark ?? null);
    expect(exitRes.ok).toBe(true);
    expect(rigOther.calls.deleteChats).toHaveLength(0);
    expect(rigOther.diskCards.get('Alice.png')?.chat).toBe('Alice_Formal_Chat');
    expect(rigOther.context.characterId).toBe(1);
    expect(rigOther.context.chatId).toBe('Bob_Main_Chat');

    // Scenario 2: Starting from Alice's own formal chat -> uses reloadCurrentChat (never openCharacterChat!)
    const rigSame = createMockHostRig({
      characterId: 0,
      chatId: 'Alice_Formal_Chat',
      aliceChat: 'Alice_Formal_Chat',
    });
    const assetBridge2 = new HostAssetBridge({
      getContext: () => rigSame.context,
      fetchImpl: rigSame.fetchImpl,
    });
    const auditionBridge2 = new HostAuditionBridge({
      hostAssetBridge: assetBridge2,
      activityDebounceMs: 0,
    });

    const enterSame = await auditionBridge2.enterWorkbenchTestChat('Alice.png');
    expect(enterSame.ok).toBe(true);
    expect(rigSame.calls.reloadCurrentChatCalls).toBe(1);
    expect(rigSame.calls.selectCharacterCalls).toHaveLength(0);
    expect(rigSame.context.chatId).toBe(WORKBENCH_TEST_CHAT_NAME);

    // Exit back to Alice's formal chat
    const exitSame = await auditionBridge2.exitAuditionToOrigin(
      'Alice.png',
      enterSame.ok ? enterSame.bookmark ?? null : null,
    );
    expect(exitSame.ok).toBe(true);
    expect(rigSame.calls.reloadCurrentChatCalls).toBe(2);
    expect(rigSame.context.chatId).toBe('Alice_Formal_Chat');
    expect(rigSame.calls.deleteChats).toHaveLength(0);

    // Scenario 3: Starting from Home -> enters via selectCharacterById, exits back to Home via /closechat
    const rigHome = createMockHostRig({
      characterId: undefined,
      chatId: '',
      aliceChat: 'Alice_Formal_Chat',
    });
    const assetBridge3 = new HostAssetBridge({
      getContext: () => rigHome.context,
      fetchImpl: rigHome.fetchImpl,
    });
    const auditionBridge3 = new HostAuditionBridge({
      hostAssetBridge: assetBridge3,
      activityDebounceMs: 0,
    });
    const enterHome = await auditionBridge3.enterWorkbenchTestChat('Alice.png');
    expect(enterHome.ok).toBe(true);
    expect(enterHome.ok && enterHome.bookmark?.kind).toBe('home');
    expect(rigHome.context.chatId).toBe(WORKBENCH_TEST_CHAT_NAME);

    const exitHome = await auditionBridge3.exitAuditionToOrigin(
      'Alice.png',
      enterHome.ok ? enterHome.bookmark ?? null : null,
      { deleteTestChat: true },
    );
    expect(exitHome.ok).toBe(true);
    expect(rigHome.calls.deleteChats).toEqual([
      { avatar_url: 'Alice.png', chatfile: WORKBENCH_TEST_CHAT_FILE },
    ]);
    expect(rigHome.diskCards.get('Alice.png')?.chat).toBe('Alice_Formal_Chat');
    expect(rigHome.context.characterId).toBeUndefined();
  });

  it('executes /closechat -> CHAT_CHANGED(unset) -> selectCharacterById on script hot-reload & test reset, and blocks operations while host RP is generating', async () => {
    const rig = createMockHostRig({
      characterId: 0,
      chatId: WORKBENCH_TEST_CHAT_NAME,
      aliceChat: WORKBENCH_TEST_CHAT_NAME,
    });
    const assetBridge = new HostAssetBridge({
      getContext: () => rig.context,
      fetchImpl: rig.fetchImpl,
    });
    const auditionBridge = new HostAuditionBridge({
      hostAssetBridge: assetBridge,
      activityDebounceMs: 0,
    });

    const store = createWorkbenchStore({
      storageFactory: () => createMemoryStorage(),
      hostAssetBridge: assetBridge,
      hostAuditionBridge: auditionBridge,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png');

    // 1. Block audition transitions while host is generating RP response
    rig.emitEvent('generation_started');
    expect(store.hostLiveChat.value.isHostGenerating).toBe(true);
    const blockedReload = await store.reloadAuditionScripts();
    expect(blockedReload.ok).toBe(false);
    expect(!blockedReload.ok && blockedReload.error).toContain('正在生成');
    expect(rig.calls.slashCommands).toHaveLength(0);

    // End generation -> allow hot-reload
    rig.emitEvent('generation_ended');
    expect(store.hostLiveChat.value.isHostGenerating).toBe(false);

    // 2. Script hot-reload: saveChat -> getOneCharacter -> merge -> /closechat -> selectCharacterById
    rig.calls.sequence.length = 0;
    const reloadRes = await store.reloadAuditionScripts();
    expect(reloadRes.ok).toBe(true);
    expect(rig.calls.sequence).toEqual([
      'saveChat',
      'getOneCharacter:Alice.png',
      `merge:Alice.png:${WORKBENCH_TEST_CHAT_NAME}`,
      'slash:/closechat',
      'selectCharacterById:0',
    ]);
    expect(rig.calls.openCharacterChatCalls).toBe(0);
    expect(rig.calls.forbiddenEditCalls).toBe(0);

    // 3. Reset test chat: deletes ONLY [Workbench_Test].jsonl and recreates floor 0 via selectCharacterById
    rig.calls.sequence.length = 0;
    const resetRes = await store.resetAuditionTestChat();
    expect(resetRes.ok).toBe(true);
    expect(rig.calls.deleteChats).toEqual([
      { avatar_url: 'Alice.png', chatfile: WORKBENCH_TEST_CHAT_FILE },
    ]);
    expect(rig.calls.sequence).toEqual([
      'saveChat',
      'slash:/closechat',
      `deleteChat:${WORKBENCH_TEST_CHAT_FILE}`,
      'getOneCharacter:Alice.png',
      `merge:Alice.png:${WORKBENCH_TEST_CHAT_NAME}`,
      'selectCharacterById:0',
    ]);

    await store.dispose();
    // Zero lingering host listeners after dispose!
    expect(rig.getListenerCount()).toBe(0);
  });

  it('supports desktop docked width presets & collapsible edge pill, auto-minimizes to floating capsule on mobile audition, and leaves zero residue on dispose', async () => {
    const rig = createMockHostRig({
      characterId: undefined,
      chatId: '',
      aliceChat: 'Alice_Formal_Chat',
    });
    const assetBridge = new HostAssetBridge({
      getContext: () => rig.context,
      fetchImpl: rig.fetchImpl,
    });
    const auditionBridge = new HostAuditionBridge({
      hostAssetBridge: assetBridge,
      activityDebounceMs: 0,
    });

    // Mock matchMedia for desktop first (matches = false)
    let mobileMatches = false;
    const mqlListeners = new Set<(ev: MediaQueryListEvent) => void>();
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        get matches() {
          return mobileMatches;
        },
        media: '(max-width: 1023px)',
        addEventListener: (_: string, fn: (ev: MediaQueryListEvent) => void) => mqlListeners.add(fn),
        removeEventListener: (_: string, fn: (ev: MediaQueryListEvent) => void) =>
          mqlListeners.delete(fn),
      })),
    );

    const store = createWorkbenchStore({
      storageFactory: () => createMemoryStorage(),
      hostAssetBridge: assetBridge,
      hostAuditionBridge: auditionBridge,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png');

    // Confirm all 8 chat/gen events + 4 asset events are subscribed while open
    expect(rig.getListenerCount('chat_id_changed')).toBe(1);
    expect(rig.getListenerCount('message_received')).toBe(1);
    expect(rig.getListenerCount('generation_started')).toBe(1);

    const app = createApp(WorkbenchApp, { store });
    app.mount(mountEl);
    await flushUi();

    // 0. Unsaved asset draft interception: open 试演 tab, wait for async LiveAuditionPane chunk, mark dirty draft, click enter -> blocked by guard banner!
    const auditionTabBtn = Array.from(mountEl.querySelectorAll('.st-cw-tab')).find((b) =>
      b.textContent?.includes('试演'),
    ) as HTMLButtonElement;
    expect(auditionTabBtn).toBeTruthy();
    auditionTabBtn.click();

    let enterBtn: HTMLButtonElement | undefined;
    for (let attempt = 0; attempt < 40; attempt++) {
      await nextTick();
      enterBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(`进入 / 继续 ${WORKBENCH_TEST_CHAT_NAME}`),
      ) as HTMLButtonElement | undefined;
      if (enterBtn) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(enterBtn).toBeTruthy();

    store.setHasUnsavedAssetDrafts(true);
    await flushUi();
    enterBtn!.click();
    await flushUi();

    // Guard banner intercepts and blocks host chat switch!
    expect(mountEl.textContent).toContain('资产编辑器存在未保存修改');
    expect(rig.calls.selectCharacterCalls).toHaveLength(0);

    // Cancel guard -> clears banner without switching; reset dirty flag for desktop/mobile pill tests
    const cancelGuardBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('返回编辑'),
    ) as HTMLButtonElement;
    cancelGuardBtn.click();
    store.setHasUnsavedAssetDrafts(false);
    await flushUi();

    // 1. Desktop: enter live audition -> switches to docked drawer
    const resDesktop = await store.enterLiveAudition({ isMobile: false });
    expect(resDesktop.ok).toBe(true);
    await flushUi();
    expect(store.layoutMode.value).toBe('docked');

    const overlay = mountEl.querySelector('.st-cw-overlay') as HTMLElement;
    expect(overlay.classList.contains('st-cw-overlay--docked')).toBe(true);
    expect(overlay.classList.contains('st-cw-overlay--dock-standard')).toBe(true);

    // Switch width preset to 'wide' -> persists to localStorage and updates CSS class
    const wideBtn = Array.from(mountEl.querySelectorAll('.st-cw-dock-width-btn')).find((b) =>
      b.textContent?.includes('宽展'),
    ) as HTMLButtonElement;
    expect(wideBtn).toBeTruthy();
    wideBtn.click();
    await flushUi();
    expect(store.dockedWidthPreset.value).toBe('wide');
    expect(localStorage.getItem('st_cw_docked_width_v1')).toBe('wide');
    expect(overlay.classList.contains('st-cw-overlay--dock-wide')).toBe(true);

    // Click collapse-to-edge-pill -> overlay hidden, edge pill visible with floor info
    const collapseBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('收折浮标'),
    ) as HTMLButtonElement;
    expect(collapseBtn).toBeTruthy();
    collapseBtn.click();
    await flushUi();

    const edgePill = mountEl.querySelector('.st-cw-minimized-pill--edge') as HTMLButtonElement | null;
    expect(edgePill).not.toBeNull();
    expect(edgePill!.textContent).toContain('试演中');
    expect(edgePill!.textContent).toContain('#0');
    expect(overlay.style.display).toBe('none');

    // Click edge pill -> expands workbench back
    edgePill!.click();
    await flushUi();
    expect(mountEl.querySelector('.st-cw-minimized-pill')).toBeNull();
    expect(overlay.style.display).not.toBe('none');

    // 2. Mobile viewport (< 1024px): entering live audition auto-minimizes to floating mobile capsule
    mobileMatches = true;
    for (const fn of mqlListeners) {
      fn({ matches: true } as MediaQueryListEvent);
    }
    await flushUi();

    await store.enterLiveAudition({ isMobile: true });
    await flushUi();
    const mobileCapsule = mountEl.querySelector(
      '.st-cw-minimized-pill--mobile',
    ) as HTMLButtonElement | null;
    expect(mobileCapsule).not.toBeNull();
    expect(mobileCapsule!.textContent).toContain('试演中');

    // 3. Unmount + dispose -> zero DOM pills, zero lingering host listeners
    app.unmount();
    await store.dispose();
    expect(mountEl.querySelector('.st-cw-minimized-pill')).toBeNull();
    expect(mountEl.querySelector('.st-cw-overlay')).toBeNull();
    expect(rig.getListenerCount()).toBe(0);
  });
});
