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
    openGroupChatCalls: Array<{ groupId: string; chatId: string }>;
    slashCommands: string[];
    saveChatCalls: number;
    savedChatIds: string[];
    getOneCharacterCalls: string[];
    sequence: string[];
  };
  diskCards: Map<string, RawCharacterCard>;
}

function createMockHostRig(initial: {
  characterId?: number | string;
  groupId?: string | null;
  chatId?: string;
  aliceChat?: string;
  bobChat?: string;
  aliceWorldbook?: RawWorldbookData;
  saveChatReturn?: boolean | (() => boolean | Promise<boolean>);
  aliceFormalChatsOnDisk?: Array<{ file_id: string; file_name: string; last_mes: number }>;
} = {}): MockHostRig {
  const alice = makeCard('Alice.png', 'Alice', initial.aliceChat ?? 'Alice_Formal_Chat', 'Alice_WB');
  const bob = makeCard('Bob.png', 'Bob', initial.bobChat ?? 'Bob_Main_Chat', 'Bob_WB');
  const diskCards = new Map<string, RawCharacterCard>([
    ['Alice.png', deepClone(alice)],
    ['Bob.png', deepClone(bob)],
  ]);
  const diskWbs = new Map<string, RawWorldbookData>([
    ['Alice_WB', deepClone(initial.aliceWorldbook ?? { entries: {} })],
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
    openGroupChatCalls: [],
    slashCommands: [],
    saveChatCalls: 0,
    savedChatIds: [],
    getOneCharacterCalls: [],
    sequence: [],
  };

  const context: SillyTavernContext & {
    openCharacterChat?: () => void;
    openGroupChat?: (groupId: string, chatId: string) => Promise<void>;
  } = {
    characters: [alice, bob],
    characterId: initial.characterId,
    groupId: initial.groupId ?? null,
    groups: initial.groupId
      ? [{ id: initial.groupId, chat_id: initial.chatId ?? 'Group_Chat_1' }]
      : [],
    chatId: initial.chatId ?? '',
    getCurrentChatId: () => (typeof context.chatId === 'string' ? context.chatId : ''),
    chat:
      initial.characterId !== undefined || initial.groupId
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
      calls.savedChatIds.push(typeof context.chatId === 'string' ? context.chatId : '');
      calls.sequence.push('saveChat');
      if (typeof initial.saveChatReturn === 'function') {
        return await initial.saveChatReturn();
      }
      if (typeof initial.saveChatReturn === 'boolean') {
        return initial.saveChatReturn;
      }
      return true;
    }),
    selectCharacterById: vi.fn(async (id: number | string, opts?: { switchMenu?: boolean }) => {
      calls.selectCharacterCalls.push({ id, switchMenu: opts?.switchMenu });
      calls.sequence.push(`selectCharacterById:${id}`);
      // Mirror real SillyTavern public/script.js: when the target single character is ALREADY
      // selected (!selected_group && String(this_chid) === String(id)), selectCharacterById does
      // NOT call getChat() or reload chatId/chat messages! Only reloadCurrentChat() reloads.
      if (
        !context.groupId &&
        context.characterId !== undefined &&
        context.characterId !== null &&
        String(context.characterId) === String(id)
      ) {
        return;
      }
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
    // Poison pills: MUST NEVER be called!
    openCharacterChat: vi.fn(() => {
      calls.openCharacterChatCalls += 1;
      throw new Error('FORBIDDEN: openCharacterChat must never be called!');
    }),
    openGroupChat: vi.fn(async (groupId: string, chatId: string) => {
      calls.openGroupChatCalls.push({ groupId, chatId });
      throw new Error('FORBIDDEN: openGroupChat must never be called!');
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

    // 3. Reset test chat while ALREADY inside [Workbench_Test]: skips redundant saveChat for the
    //    test file being destroyed, deletes ONLY [Workbench_Test].jsonl, and recreates floor 0 via selectCharacterById
    rig.calls.sequence.length = 0;
    const resetRes = await store.resetAuditionTestChat();
    expect(resetRes.ok).toBe(true);
    expect(rig.calls.deleteChats).toEqual([
      { avatar_url: 'Alice.png', chatfile: WORKBENCH_TEST_CHAT_FILE },
    ]);
    expect(rig.calls.sequence).toEqual([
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

    // 0. Unsaved asset draft interception: open 试演 tab, wait for async LiveAuditionPane chunk,
    //    mutate real cardDraft.description + recomputeHasUnsavedAssetDrafts (deterministic even if AssetsWorkspacePane mounts asynchronously!)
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

    store.assetEditorDraft.cardDraft.description = 'Unsaved description change in test';
    store.recomputeHasUnsavedAssetDrafts();
    await flushUi();
    enterBtn!.click();
    await flushUi();

    // Guard banner intercepts and blocks host chat switch!
    expect(mountEl.textContent).toContain('资产编辑器存在未保存修改');
    expect(rig.calls.selectCharacterCalls).toHaveLength(0);

    // Cancel guard -> clears banner without switching; reset card draft cleanly
    const cancelGuardBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('返回编辑'),
    ) as HTMLButtonElement;
    cancelGuardBtn.click();
    store.resetCardSubEditorDraft();
    await flushUi();

    // 1. Desktop: enter live audition -> switches to docked drawer
    const resDesktop = await store.enterLiveAudition({ isMobile: false });
    expect(resDesktop.ok).toBe(true);
    await flushUi();
    expect(store.layoutMode.value).toBe('docked');

    const overlay = mountEl.querySelector('.st-cw-overlay') as HTMLElement;
    expect(overlay.classList.contains('st-cw-overlay--docked')).toBe(true);
    expect(overlay.classList.contains('st-cw-overlay--dock-standard')).toBe(true);

    // Open layout dropdown and switch width preset to 'wide' -> persists to localStorage and updates CSS class
    const layoutMenuBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('停靠 ▾'),
    ) as HTMLButtonElement;
    expect(layoutMenuBtn).toBeTruthy();
    layoutMenuBtn.click();
    await flushUi();

    const wideBtn = Array.from(mountEl.querySelectorAll('.st-cw-menu-item')).find((b) =>
      b.textContent?.includes('宽展'),
    ) as HTMLButtonElement;
    expect(wideBtn).toBeTruthy();
    wideBtn.click();
    await flushUi();
    expect(store.dockedWidthPreset.value).toBe('wide');
    expect(localStorage.getItem('st_cw_docked_width_v1')).toBe('wide');
    expect(overlay.classList.contains('st-cw-overlay--dock-wide')).toBe(true);

    // Open layout dropdown and click collapse-to-edge-pill -> overlay hidden, edge pill visible with floor info
    layoutMenuBtn.click();
    await flushUi();
    const collapseBtn = Array.from(mountEl.querySelectorAll('.st-cw-menu-item')).find((b) =>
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

  it('persists auditionReturnBookmark across dispose/reopen, aborts switch when saveChat() fails on open chats, and exempts home screen & self-destroying test chats', async () => {
    // Part A: Cross-close/reopen bookmark persistence (Bob formal chat -> Alice [Workbench_Test] -> dispose -> reopen -> exit back to Bob!)
    const sharedStorage = createMemoryStorage();
    let saveChatShouldSucceed = true;
    const rig = createMockHostRig({
      characterId: 1, // Bob.png
      chatId: 'Bob_Main_Chat',
      aliceChat: 'Alice_Formal_Chat',
      bobChat: 'Bob_Main_Chat',
      saveChatReturn: () => saveChatShouldSucceed,
    });
    const assetBridge = new HostAssetBridge({
      getContext: () => rig.context,
      fetchImpl: rig.fetchImpl,
    });
    const auditionBridge = new HostAuditionBridge({
      hostAssetBridge: assetBridge,
      activityDebounceMs: 0,
    });

    const store1 = createWorkbenchStore({
      storageFactory: () => sharedStorage,
      hostAssetBridge: assetBridge,
      hostAuditionBridge: auditionBridge,
    });
    await store1.initialize();
    await store1.bindActiveThreadToExistingCard('Alice.png');

    // Before entering: simulate saveChat() returning false while Bob's formal chat is open -> MUST ABORT!
    saveChatShouldSucceed = false;
    const blockedEnter = await store1.enterLiveAudition();
    expect(blockedEnter.ok).toBe(false);
    expect(rig.calls.mergeAttrs).toHaveLength(0);
    expect(rig.calls.selectCharacterCalls).toHaveLength(0);
    expect(rig.calls.slashCommands).toHaveLength(0);
    expect(localStorage.getItem('st_cw_audition_bookmark_v1')).toBeNull();
    expect(rig.context.characterId).toBe(1);

    // Also verify resetWorkbenchTestChat for Alice while host is on Bob's formal chat requires saveChat and aborts on false!
    const blockedResetOnOther = await store1.resetAuditionTestChat();
    expect(blockedResetOnOther.ok).toBe(false);
    expect(rig.calls.deleteChats).toHaveLength(0);
    expect(rig.calls.slashCommands).toHaveLength(0);

    // Now allow saveChat to succeed and enter Alice [Workbench_Test] from Bob's formal chat
    saveChatShouldSucceed = true;
    const enterOk = await store1.enterLiveAudition();
    expect(enterOk.ok).toBe(true);
    expect(rig.context.characterId).toBe(0);
    expect(rig.context.chatId).toBe(WORKBENCH_TEST_CHAT_NAME);
    const savedRaw = localStorage.getItem('st_cw_audition_bookmark_v1');
    expect(savedRaw).toBeTruthy();
    expect(JSON.parse(savedRaw!)).toMatchObject({
      kind: 'character',
      originAvatar: 'Bob.png',
      originChatId: 'Bob_Main_Chat',
      targetAvatar: 'Alice.png',
      targetPreviousChatId: 'Alice_Formal_Chat',
    });

    // While in Alice [Workbench_Test], verify reloadScriptsAndRefreshAudition & non-delete exit abort cleanly if saveChat() returns false!
    saveChatShouldSucceed = false;
    const prevMergeCount = rig.calls.mergeAttrs.length;
    const prevSelectCount = rig.calls.selectCharacterCalls.length;
    const prevSlashCount = rig.calls.slashCommands.length;

    const blockedReload = await store1.reloadAuditionScripts();
    expect(blockedReload.ok).toBe(false);
    const blockedExit = await store1.exitLiveAudition({ deleteTestChat: false });
    expect(blockedExit.ok).toBe(false);
    expect(rig.calls.mergeAttrs.length).toBe(prevMergeCount);
    expect(rig.calls.selectCharacterCalls.length).toBe(prevSelectCount);
    expect(rig.calls.slashCommands.length).toBe(prevSlashCount);
    // Failed exit MUST NOT clear persisted bookmark!
    expect(localStorage.getItem('st_cw_audition_bookmark_v1')).toBeTruthy();

    // Close workbench via dispose() -> memory ref cleared, localStorage bookmark PRESERVED!
    await store1.dispose();
    expect(store1.auditionReturnBookmark.value).toBeNull();
    expect(localStorage.getItem('st_cw_audition_bookmark_v1')).toBeTruthy();

    // Reopen workbench with a brand-new Store instance -> hydrates bookmark automatically!
    saveChatShouldSucceed = true;
    const store2 = createWorkbenchStore({
      storageFactory: () => sharedStorage,
      hostAssetBridge: assetBridge,
      hostAuditionBridge: auditionBridge,
    });
    await store2.initialize();
    expect(store2.auditionReturnBookmark.value).toMatchObject({
      kind: 'character',
      originAvatar: 'Bob.png',
      originChatId: 'Bob_Main_Chat',
      targetAvatar: 'Alice.png',
      targetPreviousChatId: 'Alice_Formal_Chat',
    });

    // Verify CHARACTER_RENAMED migrates both in-memory and localStorage bookmark
    rig.emitEvent('character_renamed', 'Bob.png', 'Bob_Renamed.png');
    await flushUi(2);
    expect(store2.auditionReturnBookmark.value?.originAvatar).toBe('Bob_Renamed.png');
    expect(JSON.parse(localStorage.getItem('st_cw_audition_bookmark_v1')!).originAvatar).toBe(
      'Bob_Renamed.png',
    );
    // Rename back so Bob.png in mock rig matches index 1 cleanly for return assertion
    rig.emitEvent('character_renamed', 'Bob_Renamed.png', 'Bob.png');
    await flushUi(2);

    // Exit audition after reopen -> restores Alice's formal chat pointer, returns to Bob's formal chat, clears bookmark!
    const exitOk = await store2.exitLiveAudition({ deleteTestChat: false });
    expect(exitOk.ok).toBe(true);
    expect(rig.diskCards.get('Alice.png')?.chat).toBe('Alice_Formal_Chat');
    expect(rig.context.characterId).toBe(1);
    expect(rig.context.chatId).toBe('Bob_Main_Chat');
    expect(store2.auditionReturnBookmark.value).toBeNull();
    expect(localStorage.getItem('st_cw_audition_bookmark_v1')).toBeNull();
    await store2.dispose();

    // Part B: Home-screen exemption (characterId === undefined) — even if saveChat() returns false (real ST behavior on home!), enter succeeds!
    const homeRig = createMockHostRig({
      characterId: undefined,
      chatId: '',
      aliceChat: 'Alice_Formal_Chat',
      saveChatReturn: false,
    });
    const homeAssetBridge = new HostAssetBridge({
      getContext: () => homeRig.context,
      fetchImpl: homeRig.fetchImpl,
    });
    const homeAuditionBridge = new HostAuditionBridge({
      hostAssetBridge: homeAssetBridge,
      activityDebounceMs: 0,
    });
    const homeStore = createWorkbenchStore({
      storageFactory: () => createMemoryStorage(),
      hostAssetBridge: homeAssetBridge,
      hostAuditionBridge: homeAuditionBridge,
    });
    await homeStore.initialize();
    await homeStore.bindActiveThreadToExistingCard('Alice.png');

    const enterFromHome = await homeStore.enterLiveAudition();
    expect(enterFromHome.ok).toBe(true);
    expect(homeRig.calls.saveChatCalls).toBe(0);
    expect(homeRig.context.characterId).toBe(0);
    expect(homeRig.context.chatId).toBe(WORKBENCH_TEST_CHAT_NAME);

    // Self-destroying delete exit while ALREADY inside Alice [Workbench_Test]: succeeds even with saveChatReturn: false!
    const deleteExit = await homeStore.exitLiveAudition({ deleteTestChat: true });
    expect(deleteExit.ok).toBe(true);
    expect(homeRig.calls.saveChatCalls).toBe(0);
    expect(homeRig.calls.deleteChats).toEqual([
      { avatar_url: 'Alice.png', chatfile: WORKBENCH_TEST_CHAT_FILE },
    ]);
    await homeStore.dispose();
  });

  it('preserves unsaved worldbook draft on same-entry jump and guards cross-entry switches locally without losing card drafts', async () => {
    const rig = createMockHostRig({
      characterId: undefined,
      chatId: '',
      aliceChat: 'Alice_Formal_Chat',
      aliceWorldbook: {
        entries: {
          '1': {
            uid: 1,
            comment: '条目一：星光规则',
            content: '原始条目一正文',
            key: ['星光'],
            keysecondary: [],
            selective: false,
            selectiveLogic: 0,
            constant: true,
            disable: false,
            position: 4,
            depth: 1,
            role: 0,
            order: 100,
            excludeRecursion: false,
            preventRecursion: false,
            delayUntilRecursion: false,
            scanDepth: null,
          },
          '2': {
            uid: 2,
            comment: '条目二：银月设定',
            content: '原始条目二正文',
            key: ['银月'],
            keysecondary: [],
            selective: false,
            selectiveLogic: 0,
            constant: false,
            disable: false,
            position: 0,
            depth: 4,
            role: 0,
            order: 90,
            excludeRecursion: false,
            preventRecursion: false,
            delayUntilRecursion: false,
            scanDepth: null,
          },
        },
      },
    });

    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: false,
        media: '(max-width: 1023px)',
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      })),
    );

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

    const app = createApp(WorkbenchApp, { store });
    app.mount(mountEl);

    // Wait for async AssetsWorkspacePane chunk to mount and render sub-tabs
    let wbSubTab: HTMLButtonElement | undefined;
    for (let attempt = 0; attempt < 40; attempt++) {
      await nextTick();
      wbSubTab = Array.from(mountEl.querySelectorAll('.st-cw-subtab')).find((b) =>
        b.textContent?.includes('世界书'),
      ) as HTMLButtonElement | undefined;
      if (wbSubTab) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(wbSubTab).toBeTruthy();
    wbSubTab!.click();
    await flushUi();

    const entry1Row = Array.from(mountEl.querySelectorAll('.st-cw-card')).find((el) =>
      el.textContent?.includes('条目一：星光规则'),
    );
    const editEntry1Btn = Array.from(entry1Row?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.trim() === '编辑',
    ) as HTMLButtonElement;
    expect(editEntry1Btn).toBeTruthy();
    editEntry1Btn.click();
    await flushUi();

    // Modify Entry #1 content as an unsaved draft
    store.assetEditorDraft.wbDraftForm.content = '未保存的条目一新草稿正文';
    store.recomputeHasUnsavedAssetDrafts();
    expect(store.isWorldbookDraftDirty()).toBe(true);
    await flushUi();

    // Switch to 试演 tab and wait for LiveAuditionPane to render Entry #1 and #2
    const auditionTabBtn = Array.from(mountEl.querySelectorAll('.st-cw-tab')).find((b) =>
      b.textContent?.includes('试演'),
    ) as HTMLButtonElement;
    auditionTabBtn.click();

    let auditionEditBtns: HTMLButtonElement[] = [];
    for (let attempt = 0; attempt < 40; attempt++) {
      await nextTick();
      const rows = Array.from(mountEl.querySelectorAll('.st-cw-wi-item'));
      if (rows.length >= 2) {
        auditionEditBtns = rows.map(
          (r) =>
            Array.from(r.querySelectorAll('button')).find((b) =>
              b.textContent?.includes('编辑'),
            ) as HTMLButtonElement,
        );
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(auditionEditBtns).toHaveLength(2);

    // Case 1: Click Edit on SAME entry (#1) from LiveAuditionPane -> idempotent! NO banner, draft preserved!
    auditionEditBtns[0].click();
    await flushUi();
    expect(mountEl.textContent).not.toContain('丢弃并继续');
    expect(store.assetEditorDraft.editingWbUid).toBe(1);
    expect(store.assetEditorDraft.wbDraftForm.content).toBe('未保存的条目一新草稿正文');

    // Also add an unsaved Card description draft alongside dirty Entry #1
    store.assetEditorDraft.cardDraft.description = '未保存的角色描述草稿';
    store.recomputeHasUnsavedAssetDrafts();
    await flushUi();

    // Case 2: Switch to 试演 and click Edit on DIFFERENT entry (#2) -> confirmation banner MUST appear!
    auditionTabBtn.click();
    await flushUi();
    const rows2 = Array.from(mountEl.querySelectorAll('.st-cw-wi-item'));
    const entry2AuditionEditBtn = Array.from(rows2[1].querySelectorAll('button')).find((b) =>
      b.textContent?.includes('编辑'),
    ) as HTMLButtonElement;
    entry2AuditionEditBtn.click();
    await flushUi();

    expect(mountEl.textContent).toContain('丢弃并继续');
    expect(store.assetEditorDraft.editingWbUid).toBe(1);

    // Cancel -> remains on Entry #1 dirty draft AND Card draft intact
    const cancelBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('返回编辑'),
    ) as HTMLButtonElement;
    cancelBtn.click();
    await flushUi();
    expect(store.assetEditorDraft.editingWbUid).toBe(1);
    expect(store.assetEditorDraft.wbDraftForm.content).toBe('未保存的条目一新草稿正文');
    expect(store.assetEditorDraft.cardDraft.description).toBe('未保存的角色描述草稿');

    // Click Edit on Entry #2 again and CONFIRM discard -> opens Entry #2, ONLY worldbook draft reset, Card draft PRESERVED!
    entry2AuditionEditBtn.click();
    await flushUi();
    const confirmBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('丢弃并继续'),
    ) as HTMLButtonElement;
    confirmBtn.click();
    await flushUi();

    expect(store.assetEditorDraft.editingWbUid).toBe(2);
    expect(store.assetEditorDraft.wbDraftForm.content).toBe('原始条目二正文');
    expect(store.isWorldbookDraftDirty()).toBe(false);
    // Card draft MUST survive localized worldbook reset!
    expect(store.assetEditorDraft.cardDraft.description).toBe('未保存的角色描述草稿');
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    // Case 3: Worldbook editor is now clean while Card description is STILL dirty ->
    // jumping from 试演 to Entry #1 opens immediately with NO prompt and preserves Card draft!
    auditionTabBtn.click();
    await flushUi();
    const rows3 = Array.from(mountEl.querySelectorAll('.st-cw-wi-item'));
    const entry1AuditionEditBtn = Array.from(rows3[0].querySelectorAll('button')).find((b) =>
      b.textContent?.includes('编辑'),
    ) as HTMLButtonElement;
    entry1AuditionEditBtn.click();
    await flushUi();

    expect(mountEl.textContent).not.toContain('丢弃并继续');
    expect(store.assetEditorDraft.editingWbUid).toBe(1);
    expect(store.assetEditorDraft.wbDraftForm.content).toBe('原始条目一正文');
    expect(store.assetEditorDraft.cardDraft.description).toBe('未保存的角色描述草稿');

    // Case 4: Same-page Worldbook list "+ 新建条目" also guards dirty WB draft locally while preserving Card draft
    store.assetEditorDraft.wbDraftForm.content = '在世界书列表页未保存的改动';
    store.recomputeHasUnsavedAssetDrafts();
    await flushUi();
    const createWbBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('+ 新建条目'),
    ) as HTMLButtonElement;
    expect(createWbBtn).toBeTruthy();
    createWbBtn.click();
    await flushUi();
    expect(mountEl.textContent).toContain('丢弃并继续');

    const confirmCreateBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('丢弃并继续'),
    ) as HTMLButtonElement;
    confirmCreateBtn.click();
    await flushUi();
    expect(store.assetEditorDraft.editingWbUid).toBe('new');
    expect(store.assetEditorDraft.cardDraft.description).toBe('未保存的角色描述草稿');

    app.unmount();
    await store.dispose();
  });

  it('blocks starting a second card audition before exiting the active one, preserves foreign bookmarks on non-matching exit, supports in-place exitForeignLiveAudition, and self-heals stale bookmarks', async () => {
    const rig = createMockHostRig({
      characterId: 1, // Start on Bob's formal chat
      chatId: 'Bob_Main_Chat',
      aliceChat: 'Alice_Formal_Chat',
      bobChat: 'Bob_Main_Chat',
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

    // 1. From Bob's formal chat, enter Alice's [Workbench_Test] audition
    const enterAlice = await store.enterLiveAudition();
    expect(enterAlice.ok).toBe(true);
    expect(rig.context.characterId).toBe(0);
    expect(rig.context.chatId).toBe(WORKBENCH_TEST_CHAT_NAME);
    expect(store.auditionReturnBookmark.value).toMatchObject({
      kind: 'character',
      originAvatar: 'Bob.png',
      originChatId: 'Bob_Main_Chat',
      targetAvatar: 'Alice.png',
      targetPreviousChatId: 'Alice_Formal_Chat',
    });

    // 2. Without exiting Alice, switch workbench binding to Bob.png and try to enter Bob's audition -> MUST BE BLOCKED!
    await store.switchToTargetCard('Bob.png');
    expect(store.foreignActiveAudition.value).toEqual({
      avatar: 'Alice.png',
      name: 'Alice',
      source: 'bookmark',
    });

    const mergeCountBefore = rig.calls.mergeAttrs.length;
    const selectCountBefore = rig.calls.selectCharacterCalls.length;
    const blockedBobEnter = await store.enterLiveAudition();
    expect(blockedBobEnter.ok).toBe(false);
    if (!blockedBobEnter.ok) {
      expect(blockedBobEnter.error).toContain('Alice');
    }
    // Alice's bookmark & Bob's formal chat pointer are 100% untouched!
    expect(rig.calls.mergeAttrs.length).toBe(mergeCountBefore);
    expect(rig.calls.selectCharacterCalls.length).toBe(selectCountBefore);
    expect(rig.diskCards.get('Bob.png')?.chat).toBe('Bob_Main_Chat');
    expect(store.auditionReturnBookmark.value?.targetAvatar).toBe('Alice.png');
    expect(JSON.parse(localStorage.getItem('st_cw_audition_bookmark_v1')!).targetAvatar).toBe('Alice.png');

    // 3. Direct bridge exitAuditionToOrigin for non-matching card ('Bob.png') MUST preserve Alice's bookmark!
    const aliceBookmarkSnapshot = deepClone(store.auditionReturnBookmark.value!);
    const nonMatchingExit = await auditionBridge.exitAuditionToOrigin(
      'Bob.png',
      aliceBookmarkSnapshot,
      { deleteTestChat: false },
    );
    expect(nonMatchingExit.ok).toBe(true);
    if (nonMatchingExit.ok) {
      expect(nonMatchingExit.bookmark).toEqual(aliceBookmarkSnapshot);
    }

    // Re-sync Alice as active in [Workbench_Test] before testing in-place UI button on Bob's LiveAuditionPane
    rig.context.characterId = 0;
    rig.context.chatId = WORKBENCH_TEST_CHAT_NAME;
    rig.context.characters![0].chat = WORKBENCH_TEST_CHAT_NAME;
    rig.emitEvent('chat_id_changed', WORKBENCH_TEST_CHAT_NAME);

    // 4. Mount LiveAuditionPane while bound to Bob.png -> shows warning & one-click button to exit Alice
    const app = createApp(LiveAuditionPane, { store });
    app.mount(mountEl);
    await flushUi();

    const exitForeignBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('先退出「Alice」试演并返回原聊天'),
    ) as HTMLButtonElement | undefined;
    expect(exitForeignBtn).toBeTruthy();

    // Enter button for Bob is disabled while Alice is un-exited
    const enterBobBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes(`进入 / 继续 ${WORKBENCH_TEST_CHAT_NAME}`),
    ) as HTMLButtonElement | undefined;
    expect(enterBobBtn?.disabled).toBe(true);

    // Click one-click foreign exit -> exits Alice, restores Alice's formal chat & returns to Bob_Main_Chat!
    exitForeignBtn!.click();
    await flushUi();

    expect(rig.diskCards.get('Alice.png')?.chat).toBe('Alice_Formal_Chat');
    expect(rig.context.characterId).toBe(1);
    expect(rig.context.chatId).toBe('Bob_Main_Chat');
    expect(store.auditionReturnBookmark.value).toBeNull();
    expect(localStorage.getItem('st_cw_audition_bookmark_v1')).toBeNull();
    expect(store.foreignActiveAudition.value).toBeNull();

    // 5. Now Bob can cleanly enter [Workbench_Test]!
    const enterBobOk = await store.enterLiveAudition();
    expect(enterBobOk.ok).toBe(true);
    expect(rig.context.characterId).toBe(1);
    expect(rig.context.chatId).toBe(WORKBENCH_TEST_CHAT_NAME);
    expect(store.auditionReturnBookmark.value?.targetAvatar).toBe('Bob.png');

    // 6. Anti-deadlock self-healing: user manually switches Bob back to normal chat in native ST UI
    //    -> old bookmark for Bob MUST NOT deadlock Alice from starting audition!
    rig.context.characters![1].chat = 'Bob_Main_Chat';
    rig.context.chatId = 'Bob_Main_Chat';
    rig.emitEvent('chat_id_changed', 'Bob_Main_Chat');
    await store.switchToTargetCard('Alice.png');
    await flushUi();

    expect(store.foreignActiveAudition.value).toBeNull();
    const enterAliceAfterManualReturn = await store.enterLiveAudition();
    expect(enterAliceAfterManualReturn.ok).toBe(true);
    expect(rig.context.characterId).toBe(0);
    expect(rig.context.chatId).toBe(WORKBENCH_TEST_CHAT_NAME);
    expect(store.auditionReturnBookmark.value?.targetAvatar).toBe('Alice.png');

    app.unmount();
    await store.dispose();
  });

  it('reloads screen messages via reloadCurrentChat when exiting foreign audition back to an already-selected character, preserves bookmark if reloadCurrentChat is missing, and exits group-origin auditions safely to home without calling openGroupChat', async () => {
    // Part A: Full P1 regression sequence:
    // Host starts on Bob (Bob_Chat_1) -> enter Alice [Workbench_Test] -> user manually switches
    // back to Bob and opens Bob_Chat_2 in native ST UI -> click in-place exit Alice audition!
    const rig = createMockHostRig({
      characterId: 1,
      chatId: 'Bob_Chat_1',
      aliceChat: 'Alice_Formal_Chat',
      bobChat: 'Bob_Chat_1',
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

    // 1. Enter Alice [Workbench_Test] from Bob's Bob_Chat_1
    const enterAlice = await store.enterLiveAudition();
    expect(enterAlice.ok).toBe(true);
    expect(rig.context.characterId).toBe(0);
    expect(rig.context.getCurrentChatId?.()).toBe(WORKBENCH_TEST_CHAT_NAME);
    expect(store.auditionReturnBookmark.value).toMatchObject({
      kind: 'character',
      originAvatar: 'Bob.png',
      originChatId: 'Bob_Chat_1',
      targetAvatar: 'Alice.png',
      targetPreviousChatId: 'Alice_Formal_Chat',
    });

    // 2. Simulate user manually switching in native SillyTavern UI back to Bob and opening Bob_Chat_2
    //    (while Alice.png's saved pointer still points to [Workbench_Test]!)
    rig.context.characterId = 1;
    rig.context.groupId = null;
    rig.context.characters![1].chat = 'Bob_Chat_2';
    rig.diskCards.get('Bob.png')!.chat = 'Bob_Chat_2';
    rig.context.chatId = 'Bob_Chat_2';
    rig.context.chat = [{ name: 'Bob', is_user: false, mes: 'Active conversation in Bob_Chat_2' }];
    rig.emitEvent('chat_id_changed', 'Bob_Chat_2');

    // Switch workbench binding to Bob.png and mount LiveAuditionPane to click the in-place exit button
    await store.switchToTargetCard('Bob.png');
    expect(store.foreignActiveAudition.value).toEqual({
      avatar: 'Alice.png',
      name: 'Alice',
      source: 'bookmark',
    });

    const app = createApp(LiveAuditionPane, { store });
    app.mount(mountEl);
    await flushUi();

    const exitForeignBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('先退出「Alice」试演并返回原聊天'),
    ) as HTMLButtonElement | undefined;
    expect(exitForeignBtn).toBeTruthy();

    // Reset call counters right before clicking so assertions target this exact exit cleanly
    rig.calls.sequence.length = 0;
    rig.calls.savedChatIds.length = 0;
    rig.calls.selectCharacterCalls.length = 0;
    const reloadCountBefore = rig.calls.reloadCurrentChatCalls;

    exitForeignBtn!.click();
    await flushUi();

    // Must save Bob_Chat_2 FIRST, restore Alice -> Alice_Formal_Chat and Bob -> Bob_Chat_1,
    // and call reloadCurrentChat() (NEVER ineffective same-character selectCharacterById!)
    expect(rig.calls.savedChatIds).toEqual(['Bob_Chat_2']);
    expect(rig.calls.sequence).toEqual([
      'saveChat',
      'merge:Alice.png:Alice_Formal_Chat',
      'merge:Bob.png:Bob_Chat_1',
      'reloadCurrentChat',
    ]);
    expect(rig.calls.reloadCurrentChatCalls).toBe(reloadCountBefore + 1);
    expect(rig.calls.selectCharacterCalls).toHaveLength(0);
    expect(rig.diskCards.get('Alice.png')?.chat).toBe('Alice_Formal_Chat');
    expect(rig.diskCards.get('Bob.png')?.chat).toBe('Bob_Chat_1');
    // Screen chatId AND chat messages MUST genuinely reflect Bob_Chat_1 (no stale Bob_Chat_2!)
    expect(rig.context.characterId).toBe(1);
    expect(rig.context.getCurrentChatId?.()).toBe('Bob_Chat_1');
    expect(rig.context.chat?.[0]?.mes).toBe('Reloaded Bob_Chat_1');
    expect(store.auditionReturnBookmark.value).toBeNull();
    expect(localStorage.getItem('st_cw_audition_bookmark_v1')).toBeNull();

    app.unmount();
    await store.dispose();

    // Part B: When host is already on the returning character (Bob) and reloadCurrentChat is missing,
    // exitAuditionToOrigin MUST return { ok: false } without falling back to no-op selectCharacterById
    // and MUST preserve auditionReturnBookmark intact in memory & localStorage!
    const rigNoReload = createMockHostRig({
      characterId: 1,
      chatId: 'Bob_Chat_1',
      aliceChat: 'Alice_Formal_Chat',
      bobChat: 'Bob_Chat_1',
    });
    const assetBridgeB = new HostAssetBridge({
      getContext: () => rigNoReload.context,
      fetchImpl: rigNoReload.fetchImpl,
    });
    const auditionBridgeB = new HostAuditionBridge({
      hostAssetBridge: assetBridgeB,
      activityDebounceMs: 0,
    });
    const storeB = createWorkbenchStore({
      storageFactory: () => createMemoryStorage(),
      hostAssetBridge: assetBridgeB,
      hostAuditionBridge: auditionBridgeB,
    });
    await storeB.initialize();
    await storeB.bindActiveThreadToExistingCard('Alice.png');

    const enterB = await storeB.enterLiveAudition();
    expect(enterB.ok).toBe(true);
    const savedBookmarkBefore = deepClone(storeB.auditionReturnBookmark.value!);

    // Simulate user switching back to Bob_Chat_2 AND host missing reloadCurrentChat
    rigNoReload.context.characterId = 1;
    rigNoReload.context.groupId = null;
    rigNoReload.context.characters![1].chat = 'Bob_Chat_2';
    rigNoReload.context.chatId = 'Bob_Chat_2';
    rigNoReload.context.chat = [{ name: 'Bob', is_user: false, mes: 'Still on Bob_Chat_2' }];
    rigNoReload.context.reloadCurrentChat = undefined;
    rigNoReload.emitEvent('chat_id_changed', 'Bob_Chat_2');

    await storeB.switchToTargetCard('Bob.png');
    rigNoReload.calls.selectCharacterCalls.length = 0;

    const failedExit = await storeB.exitForeignLiveAudition();
    expect(failedExit.ok).toBe(false);
    if (!failedExit.ok) {
      expect(failedExit.error).toContain('reloadCurrentChat');
    }
    expect(rigNoReload.calls.selectCharacterCalls).toHaveLength(0);
    // Bookmark MUST remain preserved in both store and localStorage!
    expect(storeB.auditionReturnBookmark.value).toEqual(savedBookmarkBefore);
    expect(JSON.parse(localStorage.getItem('st_cw_audition_bookmark_v1')!)).toEqual(
      savedBookmarkBefore,
    );
    await storeB.dispose();

    // Part C: Group-origin audition saves active group chats before switch/exit, records a safe
    // `home` bookmark (also normalizing any legacy persisted `group` bookmark), and exits cleanly
    // via `/closechat` to home with ZERO `openGroupChat` calls even after switching to `grp_beta`.
    localStorage.clear();
    const rigGroup = createMockHostRig({
      characterId: undefined,
      groupId: 'grp_alpha',
      chatId: 'Group_Chat_1',
      aliceChat: 'Alice_Formal_Chat',
    });
    const assetBridgeC = new HostAssetBridge({
      getContext: () => rigGroup.context,
      fetchImpl: rigGroup.fetchImpl,
    });
    const auditionBridgeC = new HostAuditionBridge({
      hostAssetBridge: assetBridgeC,
      activityDebounceMs: 0,
    });

    // Verify legacy persisted `kind: 'group'` bookmark normalizes safely to `kind: 'home'` on load
    localStorage.setItem(
      'st_cw_audition_bookmark_v1',
      JSON.stringify({
        kind: 'group',
        originGroupId: 'grp_legacy',
        originGroupChatId: 'Legacy_Group_Chat',
        targetAvatar: 'Alice.png',
        targetPreviousChatId: 'Alice_Formal_Chat',
      }),
    );
    const storeLegacy = createWorkbenchStore({
      storageFactory: () => createMemoryStorage(),
      hostAssetBridge: assetBridgeC,
      hostAuditionBridge: auditionBridgeC,
    });
    await storeLegacy.initialize();
    expect(storeLegacy.auditionReturnBookmark.value).toEqual({
      kind: 'home',
      targetAvatar: 'Alice.png',
      targetPreviousChatId: 'Alice_Formal_Chat',
    });
    await storeLegacy.dispose();
    localStorage.clear();

    const storeC = createWorkbenchStore({
      storageFactory: () => createMemoryStorage(),
      hostAssetBridge: assetBridgeC,
      hostAuditionBridge: auditionBridgeC,
    });
    await storeC.initialize();
    await storeC.bindActiveThreadToExistingCard('Alice.png');

    // 1. From grp_alpha (Group_Chat_1), enter Alice [Workbench_Test]
    const enterFromGroup = await storeC.enterLiveAudition();
    expect(enterFromGroup.ok).toBe(true);
    expect(rigGroup.calls.savedChatIds).toEqual(['Group_Chat_1']);
    expect(storeC.auditionReturnBookmark.value).toEqual({
      kind: 'home',
      targetAvatar: 'Alice.png',
      targetPreviousChatId: 'Alice_Formal_Chat',
    });
    expect(rigGroup.context.characterId).toBe(0);
    expect(rigGroup.context.groupId).toBeNull();
    expect(rigGroup.context.getCurrentChatId?.()).toBe(WORKBENCH_TEST_CHAT_NAME);

    // 2. Simulate user manually switching in native SillyTavern UI to another group grp_beta (Group_Chat_2)
    rigGroup.context.characterId = undefined;
    rigGroup.context.groupId = 'grp_beta';
    rigGroup.context.chatId = 'Group_Chat_2';
    rigGroup.context.chat = [{ name: 'GroupBeta', is_user: false, mes: 'Messages in Group_Chat_2' }];
    rigGroup.emitEvent('chat_id_changed', 'Group_Chat_2');

    // 3. Exit Alice audition -> saves Group_Chat_2, restores Alice.chat, runs /closechat to clear
    //    both groupId & characterId safely back to home, ZERO openGroupChat calls, bookmark cleared!
    rigGroup.calls.sequence.length = 0;
    rigGroup.calls.savedChatIds.length = 0;
    const exitFromGroup = await storeC.exitLiveAudition();
    expect(exitFromGroup.ok).toBe(true);
    expect(rigGroup.calls.savedChatIds).toEqual(['Group_Chat_2']);
    expect(rigGroup.calls.sequence).toEqual([
      'saveChat',
      'merge:Alice.png:Alice_Formal_Chat',
      'slash:/closechat',
    ]);
    expect(rigGroup.diskCards.get('Alice.png')?.chat).toBe('Alice_Formal_Chat');
    expect(rigGroup.context.groupId).toBeNull();
    expect(rigGroup.context.characterId).toBeUndefined();
    expect(rigGroup.context.getCurrentChatId?.()).toBe('');
    expect(rigGroup.calls.openGroupChatCalls).toHaveLength(0);
    expect(storeC.auditionReturnBookmark.value).toBeNull();
    expect(localStorage.getItem('st_cw_audition_bookmark_v1')).toBeNull();

    await storeC.dispose();
  });
});
