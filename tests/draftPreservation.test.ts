// @vitest-environment jsdom
import { createApp, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawCharacterCard, RawWorldbookData, SillyTavernContext } from '@/types';
import { DEFAULT_UNSET_SENTINEL } from '@/domain/diffEngine';
import { HostAssetBridge } from '@/services/hostAssetBridge';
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
      return Array.from(files.keys()).sort();
    },
  };
}

async function flushUi(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await nextTick();
    await new Promise((r) => setTimeout(r, 5));
  }
}

describe('§2.7 Unsaved Asset Editor Draft Preservation across Tab Switches & Layout Toggles', () => {
  let mountEl: HTMLElement;

  beforeEach(() => {
    mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
    // Desktop viewport (>= 1024px)
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    mountEl.remove();
    vi.restoreAllMocks();
  });

  it('preserves unsaved card description draft when switching Assets -> Diff -> Assets and toggling Full <-> Docked layout', async () => {
    const diskCards = new Map<string, RawCharacterCard>([
      [
        'Alice.png',
        {
          avatar: 'Alice.png',
          name: 'Alice',
          description: 'Original Alice Description',
          first_mes: 'Hello!',
          data: {
            name: 'Alice',
            description: 'Original Alice Description',
            first_mes: 'Hello!',
            alternate_greetings: [],
            extensions: { world: 'Alice_WB', regex_scripts: [] },
          },
        },
      ],
    ]);
    const diskWbs = new Map<string, RawWorldbookData>([
      ['Alice_WB', { entries: {} }],
    ]);

    const context: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      updateWorldInfoList: vi.fn(async () => undefined),
      getWorldInfoNames: () => ['Alice_WB'],
      saveWorldInfo: vi.fn(async () => undefined),
      reloadWorldInfoEditor: vi.fn(),
      getOneCharacter: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), { status: 200 });
      }
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWbs.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      storageFactory: () => createMemoryStorage(),
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');

    const app = createApp(WorkbenchApp, { store });
    app.mount(mountEl);
    await flushUi();

    const tryFindDescriptionTextarea = (): HTMLTextAreaElement | undefined => {
      const textareas = Array.from(mountEl.querySelectorAll('textarea'));
      return textareas.find(
        (el) =>
          el.value.includes('Original Alice Description') ||
          el.value.includes('Unsaved Draft Text'),
      );
    };

    const waitForDescriptionTextarea = async (): Promise<HTMLTextAreaElement> => {
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline) {
        await nextTick();
        const found = tryFindDescriptionTextarea();
        if (found) return found;
        await new Promise((r) => setTimeout(r, 15));
      }
      throw new Error('Could not find description textarea in AssetsWorkspacePane');
    };

    const findButtonByText = (snippet: string): HTMLButtonElement => {
      const btn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
        (b.textContent ?? '').includes(snippet),
      );
      if (!btn) {
        throw new Error(`Could not find button containing "${snippet}"`);
      }
      return btn;
    };

    // 1. Edit description in Assets pane (unsaved)
    const descArea = await waitForDescriptionTextarea();
    expect(descArea.value).toBe('Original Alice Description');
    descArea.value = 'Unsaved Draft Text for Alice';
    descArea.dispatchEvent(new Event('input', { bubbles: true }));
    await flushUi();
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);
    expect(store.assetEditorDraft.cardDraft.description).toBe('Unsaved Draft Text for Alice');

    // 2. Switch right tab: Assets -> 提案 -> Assets (dual-pane)
    findButtonByText('提案').click();
    await flushUi();
    findButtonByText('资产').click();
    await flushUi();

    expect((await waitForDescriptionTextarea()).value).toBe('Unsaved Draft Text for Alice');
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    // 3. Toggle desktop layout via layout dropdown: Full Dual-Pane -> Side Docked Drawer -> open Assets tab -> back to Full Dual-Pane
    findButtonByText('布局').click();
    await flushUi();
    findButtonByText('侧边停靠').click();
    await flushUi();
    expect(store.layoutMode.value).toBe('docked');

    findButtonByText('资产').click();
    await flushUi();
    expect((await waitForDescriptionTextarea()).value).toBe('Unsaved Draft Text for Alice');
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    // Switch single-column tabs: Assets -> 对话 -> Assets
    findButtonByText('对话').click();
    await flushUi();
    findButtonByText('资产').click();
    await flushUi();
    expect((await waitForDescriptionTextarea()).value).toBe('Unsaved Draft Text for Alice');

    // Toggle back to Full Dual-Pane via layout dropdown
    findButtonByText('停靠').click();
    await flushUi();
    findButtonByText('全屏双栏').click();
    await flushUi();
    expect(store.layoutMode.value).toBe('full');
    expect((await waitForDescriptionTextarea()).value).toBe('Unsaved Draft Text for Alice');
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    app.unmount();
    await store.dispose();
  });

  it('§2.2.1: guards Diff apply, snapshot rollback, and worldbook rebind with unsaved draft banner, resets draft cleanly on confirm, and allows non-switching Save-as-Copy without interruption', async () => {
    const diskCards = new Map<string, RawCharacterCard>([
      [
        'Alice.png',
        {
          avatar: 'Alice.png',
          name: 'Alice',
          description: 'Original Alice Description',
          first_mes: 'Hello!',
          spec: 'chara_card_v2',
          spec_version: '2.0',
          data: {
            name: 'Alice',
            description: 'Original Alice Description',
            first_mes: 'Hello!',
            personality: '',
            scenario: '',
            mes_example: '',
            creator_notes: '',
            system_prompt: '',
            post_history_instructions: '',
            creator: '',
            character_version: '',
            tags: [],
            alternate_greetings: ['Alt 0'],
            extensions: { world: 'Alice_WB', regex_scripts: [], fav: false, talkativeness: 0.5 },
          },
        },
      ],
    ]);
    const diskWbs = new Map<string, RawWorldbookData>([
      ['Alice_WB', { entries: {} }],
      ['Other_WB', { entries: {} }],
    ]);

    function applyMerge(target: Record<string, unknown>, patch: Record<string, unknown>) {
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'avatar') continue;
        if (v === DEFAULT_UNSET_SENTINEL) {
          delete target[k];
        } else if (Array.isArray(v)) {
          target[k] = JSON.parse(JSON.stringify(v));
        } else if (v && typeof v === 'object') {
          if (!target[k] || typeof target[k] !== 'object' || Array.isArray(target[k])) {
            target[k] = {};
          }
          applyMerge(target[k] as Record<string, unknown>, v as Record<string, unknown>);
        } else {
          target[k] = v;
        }
      }
    }

    let mergeCallCount = 0;
    const context: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      updateWorldInfoList: vi.fn(async () => undefined),
      getWorldInfoNames: () => Array.from(diskWbs.keys()),
      saveWorldInfo: vi.fn(async (name: string, data: RawWorldbookData) => {
        diskWbs.set(name, JSON.parse(JSON.stringify(data)));
      }),
      reloadWorldInfoEditor: vi.fn(),
      getOneCharacter: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), { status: 200 });
      }
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/merge-attributes') {
        mergeCallCount++;
        const c = diskCards.get(body.avatar);
        if (!c) return new Response('404', { status: 404 });
        applyMerge(c as Record<string, unknown>, body);
        return new Response('OK', { status: 200 });
      }
      if (url === '/api/characters/duplicate') {
        const src = diskCards.get(body.avatar_url);
        if (!src) return new Response('404', { status: 404 });
        const path = 'Alice_copy.png';
        const dup = JSON.parse(JSON.stringify(src)) as RawCharacterCard;
        dup.avatar = path;
        diskCards.set(path, dup);
        return new Response(JSON.stringify({ path }), { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWbs.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      if (url === '/api/worldinfo/edit') {
        diskWbs.set(body.name, JSON.parse(JSON.stringify(body.data)));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      storageFactory: () => createMemoryStorage(),
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');

    // Stage a greeting_add proposal belonging to Alice.png
    store.activeThread.value.stagingDiff = [
      {
        id: 'diff_g1',
        targetAvatar: 'Alice.png',
        op: { kind: 'greeting_add', value: 'New Diff Greeting' },
        summary: '新增开场白',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const app = createApp(WorkbenchApp, { store });
    app.mount(mountEl);
    await flushUi(10);

    const findButton = (snippet: string): HTMLButtonElement => {
      const btn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
        (b.textContent ?? '').includes(snippet),
      );
      if (!btn) throw new Error(`Button not found: ${snippet}`);
      return btn;
    };

    const getDescTextarea = (): HTMLTextAreaElement => {
      const ta = Array.from(mountEl.querySelectorAll('textarea')).find(
        (el) => el.value === store.assetEditorDraft.cardDraft.description,
      );
      if (!ta) throw new Error('Description textarea not found');
      return ta;
    };

    // 1. Write unsaved description draft in Card sub-tab
    const descTa = getDescTextarea();
    descTa.value = 'Unsaved Handcrafted Story';
    descTa.dispatchEvent(new Event('input', { bubbles: true }));
    await flushUi();
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    // 2. Switch to 提案 tab and click Apply -> MUST be intercepted by unsaved guard banner with ZERO writes
    findButton('提案').click();
    await flushUi(10);
    findButton('写入选中项').click();
    await flushUi();

    expect(mountEl.textContent).toContain('资产编辑器存在未保存修改');
    expect(mergeCallCount).toBe(0);
    expect(store.assetEditorDraft.cardDraft.description).toBe('Unsaved Handcrafted Story');

    // Cancel guard -> still zero writes & draft intact
    findButton('返回编辑').click();
    await flushUi();
    expect(mountEl.textContent).not.toContain('资产编辑器存在未保存修改');
    expect(mergeCallCount).toBe(0);
    expect(store.assetEditorDraft.cardDraft.description).toBe('Unsaved Handcrafted Story');

    // Click Apply again -> confirm "丢弃并继续" -> MUST reset draft + dirty flag cleanly AND apply Diff
    findButton('写入选中项').click();
    await flushUi();
    findButton('丢弃并继续').click();
    await flushUi(10);

    expect(store.assetEditorDraft.cardDraft.description).toBe('Original Alice Description');
    expect(store.hasUnsavedAssetDrafts.value).toBe(false);
    expect(diskCards.get('Alice.png')!.data?.alternate_greetings).toEqual(['Alt 0', 'New Diff Greeting']);

    // 3. Re-enter unsaved description draft, test Rollback & Worldbook rebind guards
    findButton('资产').click();
    await flushUi();
    const descTa2 = getDescTextarea();
    descTa2.value = 'Unsaved Before Rollback';
    descTa2.dispatchEvent(new Event('input', { bubbles: true }));
    await flushUi();
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    const writesBeforeRollbackGuard = mergeCallCount;
    findButton('快照').click();
    await flushUi();
    findButton('一键回滚').click();
    await flushUi();
    findButton('确认执行回滚').click();
    await flushUi();

    expect(mountEl.textContent).toContain('资产编辑器存在未保存修改');
    expect(mergeCallCount).toBe(writesBeforeRollbackGuard);
    expect(store.assetEditorDraft.cardDraft.description).toBe('Unsaved Before Rollback');
    findButton('返回编辑').click();
    await flushUi();

    // Test Worldbook rebind guard
    findButton('主世界书').click();
    await flushUi();
    findButton('换绑世界书').click();
    await flushUi();
    const selectEl = mountEl.querySelector('select') as HTMLSelectElement;
    selectEl.value = 'Other_WB';
    selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    await flushUi();
    // Click exact "绑定" button (not "新建并绑定")
    const bindBtn = Array.from(mountEl.querySelectorAll('button')).find(
      (b) => (b.textContent ?? '').trim() === '绑定',
    );
    expect(bindBtn).toBeDefined();
    bindBtn!.click();
    await flushUi();

    expect(mountEl.textContent).toContain('资产编辑器存在未保存修改');
    expect(diskCards.get('Alice.png')!.data?.extensions?.world).toBe('Alice_WB');
    expect(store.assetEditorDraft.cardDraft.description).toBe('Unsaved Before Rollback');
    findButton('返回编辑').click();
    await flushUi();

    // 4. Pure Save-as-Copy (switchThreadToCopy = UNCHECKED) MUST NOT trigger guard or wipe unsaved draft!
    findButton('快照').click();
    await flushUi();
    findButton('当前态另存副本').click();
    await flushUi();
    const switchCheckbox = Array.from(mountEl.querySelectorAll('input[type="checkbox"]')).find((el) =>
      (el.parentElement?.textContent ?? '').includes('切绑至该新副本'),
    ) as HTMLInputElement;
    expect(switchCheckbox).toBeDefined();
    switchCheckbox.checked = false;
    switchCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    await flushUi();
    findButton('确认另存副本').click();
    await flushUi(10);

    expect(mountEl.textContent).not.toContain('资产编辑器存在未保存修改');
    expect(diskCards.has('Alice_copy.png')).toBe(true);
    expect(store.activeThread.value.boundCard?.avatar).toBe('Alice.png');
    expect(store.assetEditorDraft.cardDraft.description).toBe('Unsaved Before Rollback');
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    app.unmount();
    await store.dispose();
  });

  it('§2.2.2: isolates sub-editor dirty drafts on the same card across Regex save, Worldbook save, and Card discard', async () => {
    const diskCards = new Map<string, RawCharacterCard>([
      [
        'Alice.png',
        {
          avatar: 'Alice.png',
          name: 'Alice',
          description: 'Base Alice Description',
          first_mes: 'Hello!',
          data: {
            name: 'Alice',
            description: 'Base Alice Description',
            first_mes: 'Hello!',
            alternate_greetings: [],
            extensions: { world: 'Alice_WB', regex_scripts: [] },
          },
        },
      ],
    ]);
    const diskWbs = new Map<string, RawWorldbookData>([
      ['Alice_WB', { entries: {} }],
    ]);

    function applyMerge(target: Record<string, unknown>, patch: Record<string, unknown>) {
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'avatar') continue;
        if (v === DEFAULT_UNSET_SENTINEL) {
          delete target[k];
        } else if (Array.isArray(v)) {
          target[k] = JSON.parse(JSON.stringify(v));
        } else if (v && typeof v === 'object') {
          if (!target[k] || typeof target[k] !== 'object' || Array.isArray(target[k])) {
            target[k] = {};
          }
          applyMerge(target[k] as Record<string, unknown>, v as Record<string, unknown>);
        } else {
          target[k] = v;
        }
      }
    }

    const context: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      updateWorldInfoList: vi.fn(async () => undefined),
      getWorldInfoNames: () => ['Alice_WB'],
      saveWorldInfo: vi.fn(async (name: string, data: RawWorldbookData) => {
        diskWbs.set(name, JSON.parse(JSON.stringify(data)));
      }),
      reloadWorldInfoEditor: vi.fn(),
      getOneCharacter: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: ['Alice_WB'] }), { status: 200 });
      }
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/merge-attributes') {
        const c = diskCards.get(body.avatar);
        if (!c) return new Response('404', { status: 404 });
        applyMerge(c as Record<string, unknown>, body);
        return new Response('OK', { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWbs.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      storageFactory: () => createMemoryStorage(),
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');

    const app = createApp(WorkbenchApp, { store });
    app.mount(mountEl);
    await flushUi(10);

    const findButton = (snippet: string): HTMLButtonElement => {
      const btn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
        (b.textContent ?? '').includes(snippet),
      );
      if (!btn) throw new Error(`Button not found: ${snippet}`);
      return btn;
    };

    // 1. Write unsaved description in Card sub-tab
    const descTa = Array.from(mountEl.querySelectorAll('textarea')).find(
      (el) => el.value === 'Base Alice Description',
    )!;
    descTa.value = 'Unsaved Card Description Kept Across SubTabs';
    descTa.dispatchEvent(new Event('input', { bubbles: true }));
    await flushUi();
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    // 2. Switch to Regex sub-tab and save a new card-scoped regex (mutates cardFingerprint!)
    findButton('局部正则').click();
    await flushUi();
    findButton('+ 新建局部正则').click();
    await flushUi();

    store.assetEditorDraft.rxDraftForm.scriptName = 'Strip Tag';
    store.assetEditorDraft.rxDraftForm.findRegex = '/<tag>/g';
    store.assetEditorDraft.rxDraftForm.replaceString = '';
    await flushUi();
    findButton('保存正则').click();
    await flushUi(10);

    expect(diskCards.get('Alice.png')!.data?.extensions?.regex_scripts).toHaveLength(1);
    // Unsaved Card description MUST remain 100% preserved!
    expect(store.assetEditorDraft.cardDraft.description).toBe(
      'Unsaved Card Description Kept Across SubTabs',
    );
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    // 3. Switch to Worldbook sub-tab and save a new entry (mutates worldbookFingerprint!)
    findButton('主世界书').click();
    await flushUi();
    findButton('+ 新建条目').click();
    await flushUi();

    store.assetEditorDraft.wbDraftForm.comment = 'Lore Entry';
    store.assetEditorDraft.wbDraftForm.keyText = 'lore';
    store.assetEditorDraft.wbDraftForm.content = 'Worldbook lore content';
    await flushUi();
    findButton('保存条目').click();
    await flushUi(10);

    expect(Object.keys(diskWbs.get('Alice_WB')!.entries)).toHaveLength(1);
    // Unsaved Card description STILL 100% preserved!
    expect(store.assetEditorDraft.cardDraft.description).toBe(
      'Unsaved Card Description Kept Across SubTabs',
    );
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    // 4. Open an unsaved Regex edit, switch to Card sub-tab, and click Card-only "放弃未保存修改"
    findButton('局部正则').click();
    await flushUi();
    const editRegexBtn = Array.from(mountEl.querySelectorAll('button')).find(
      (b) => (b.textContent ?? '').trim() === '编辑',
    )!;
    editRegexBtn.click();
    await flushUi();
    store.assetEditorDraft.rxDraftForm.replaceString = 'Unsaved Regex Replacement';
    await flushUi();

    Array.from(mountEl.querySelectorAll<HTMLButtonElement>('.st-cw-subtab'))
      .find((b) => (b.textContent ?? '').includes('角色卡'))!
      .click();
    await flushUi();
    findButton('放弃未保存修改').click();
    await flushUi();

    // Card draft resets to baseline, while Regex sub-editor draft remains intact!
    expect(store.assetEditorDraft.cardDraft.description).toBe('Base Alice Description');
    expect(store.assetEditorDraft.editingRegexId).not.toBeNull();
    expect(store.assetEditorDraft.rxDraftForm.replaceString).toBe('Unsaved Regex Replacement');
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    app.unmount();
    await store.dispose();
  });

  it('§2.1: freezes starting cardBaseline on dirty fields so a second plain save after conflict still blocks external overwrites', async () => {
    const diskCards = new Map<string, RawCharacterCard>([
      [
        'Alice.png',
        {
          avatar: 'Alice.png',
          name: 'Alice',
          description: 'V0',
          first_mes: 'Hello!',
          data: {
            name: 'Alice',
            description: 'V0',
            first_mes: 'Hello!',
            creator: 'Author0',
            alternate_greetings: ['Alt0'],
            extensions: { world: 'Alice_WB', regex_scripts: [] },
          },
        },
      ],
    ]);
    const diskWbs = new Map<string, RawWorldbookData>([
      ['Alice_WB', { entries: {} }],
    ]);

    function applyMerge(target: Record<string, unknown>, patch: Record<string, unknown>) {
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'avatar') continue;
        if (v === DEFAULT_UNSET_SENTINEL) {
          delete target[k];
        } else if (Array.isArray(v)) {
          target[k] = JSON.parse(JSON.stringify(v));
        } else if (v && typeof v === 'object') {
          if (!target[k] || typeof target[k] !== 'object' || Array.isArray(target[k])) {
            target[k] = {};
          }
          applyMerge(target[k] as Record<string, unknown>, v as Record<string, unknown>);
        } else {
          target[k] = v;
        }
      }
    }

    let mergeCallCount = 0;
    const context: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      updateWorldInfoList: vi.fn(async () => undefined),
      getWorldInfoNames: () => ['Alice_WB'],
      saveWorldInfo: vi.fn(async (name: string, data: RawWorldbookData) => {
        diskWbs.set(name, JSON.parse(JSON.stringify(data)));
      }),
      reloadWorldInfoEditor: vi.fn(),
      getOneCharacter: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: ['Alice_WB'] }), { status: 200 });
      }
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/merge-attributes') {
        mergeCallCount++;
        const c = diskCards.get(body.avatar);
        if (!c) return new Response('404', { status: 404 });
        applyMerge(c as Record<string, unknown>, body);
        return new Response('OK', { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWbs.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      storageFactory: () => createMemoryStorage(),
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');

    const app = createApp(WorkbenchApp, { store });
    app.mount(mountEl);
    await flushUi(10);

    const findButton = (snippet: string): HTMLButtonElement => {
      const btn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
        (b.textContent ?? '').includes(snippet),
      );
      if (!btn) throw new Error(`Button not found: ${snippet}`);
      return btn;
    };

    // 1. User edits description (V0 -> V1) and alternate_greetings[0] (Alt0 -> Alt1)
    const descTa = Array.from(mountEl.querySelectorAll('textarea')).find((el) => el.value === 'V0')!;
    descTa.value = 'V1';
    descTa.dispatchEvent(new Event('input', { bubbles: true }));
    store.assetEditorDraft.cardDraft.alternate_greetings[0] = 'Alt1';
    await flushUi();
    expect(store.assetEditorDraft.cardBaseline.description).toBe('V0');
    expect(store.assetEditorDraft.cardBaseline.alternate_greetings).toEqual(['Alt0']);
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    // 2. External SillyTavern edits description to V2, alternate_greetings[0] to Alt2, and clean creator to AuthorExt
    const diskCard = diskCards.get('Alice.png')!;
    diskCard.description = 'V2';
    diskCard.data!.description = 'V2';
    diskCard.data!.alternate_greetings = ['Alt2'];
    diskCard.data!.creator = 'AuthorExt';

    // 3. First plain click on "保存角色卡修改" -> conflict; disk remains V2; dirty baselines stay frozen at V0 / Alt0
    findButton('保存角色卡修改').click();
    await flushUi(10);

    expect(store.lastWriteOutcome.value?.status).toBe('conflict');
    expect(mergeCallCount).toBe(0);
    expect(diskCards.get('Alice.png')!.data?.description).toBe('V2');
    expect(diskCards.get('Alice.png')!.data?.alternate_greetings).toEqual(['Alt2']);
    expect(store.assetEditorDraft.cardDraft.description).toBe('V1');
    expect(store.assetEditorDraft.cardBaseline.description).toBe('V0');
    expect(store.assetEditorDraft.cardDraft.alternate_greetings).toEqual(['Alt1']);
    expect(store.assetEditorDraft.cardBaseline.alternate_greetings).toEqual(['Alt0']);
    // Clean sibling field advances both draft and baseline to external value
    expect(store.assetEditorDraft.cardDraft.creator).toBe('AuthorExt');
    expect(store.assetEditorDraft.cardBaseline.creator).toBe('AuthorExt');

    // 4. Second plain click on "保存角色卡修改" (WITHOUT clicking force-overwrite) -> STILL conflict & disk STILL V2!
    findButton('保存角色卡修改').click();
    await flushUi(10);

    expect(store.lastWriteOutcome.value?.status).toBe('conflict');
    expect(mergeCallCount).toBe(0);
    expect(diskCards.get('Alice.png')!.data?.description).toBe('V2');
    expect(diskCards.get('Alice.png')!.data?.alternate_greetings).toEqual(['Alt2']);
    expect(store.assetEditorDraft.cardBaseline.description).toBe('V0');
    expect(store.assetEditorDraft.cardBaseline.alternate_greetings).toEqual(['Alt0']);

    // 5. Explicit two-step click on "3. 强制覆盖冲突项" -> "确认强制覆盖" -> writes V1 / Alt1 and aligns baseline cleanly
    findButton('3. 强制覆盖冲突项').click();
    await flushUi();
    expect(mergeCallCount).toBe(0);
    findButton('确认强制覆盖').click();
    await flushUi(10);

    expect(store.lastWriteOutcome.value?.status).toBe('ok');
    expect(mergeCallCount).toBe(1);
    expect(diskCards.get('Alice.png')!.data?.description).toBe('V1');
    expect(diskCards.get('Alice.png')!.data?.alternate_greetings).toEqual(['Alt1']);
    expect(diskCards.get('Alice.png')!.data?.creator).toBe('AuthorExt');
    expect(store.assetEditorDraft.cardDraft.description).toBe('V1');
    expect(store.assetEditorDraft.cardBaseline.description).toBe('V1');
    expect(store.assetEditorDraft.cardDraft.alternate_greetings).toEqual(['Alt1']);
    expect(store.assetEditorDraft.cardBaseline.alternate_greetings).toEqual(['Alt1']);
    expect(store.hasUnsavedAssetDrafts.value).toBe(false);

    app.unmount();
    await store.dispose();
  });

  it('§2.2: locks worldbook drafts to originating wbOwnerName across external rebind and unbind so saves trigger cross-worldbook conflict without corrupting WB_B', async () => {
    const diskCards = new Map<string, RawCharacterCard>([
      [
        'Alice.png',
        {
          avatar: 'Alice.png',
          name: 'Alice',
          description: 'Alice Bio',
          first_mes: 'Hello!',
          data: {
            name: 'Alice',
            description: 'Alice Bio',
            first_mes: 'Hello!',
            creator: 'Author0',
            alternate_greetings: [],
            extensions: { world: 'WB_A', regex_scripts: [] },
          },
        },
      ],
    ]);
    const diskWbs = new Map<string, RawWorldbookData>([
      [
        'WB_A',
        {
          entries: {
            '0': {
              uid: 0,
              comment: 'Entry A0',
              content: 'Original Content A0',
              key: ['alpha'],
              keysecondary: [],
              constant: false,
              selective: true,
              selectiveLogic: 0,
              order: 100,
              position: 0,
              depth: 4,
              role: 0,
              disable: false,
              excludeRecursion: false,
              preventRecursion: false,
              delayUntilRecursion: false,
              scanDepth: null,
            },
          },
        },
      ],
      [
        'WB_B',
        {
          entries: {
            '0': {
              uid: 0,
              comment: 'Entry B0',
              content: 'Original Content B0',
              key: ['beta'],
              keysecondary: [],
              constant: false,
              selective: true,
              selectiveLogic: 0,
              order: 100,
              position: 0,
              depth: 4,
              role: 0,
              disable: false,
              excludeRecursion: false,
              preventRecursion: false,
              delayUntilRecursion: false,
              scanDepth: null,
            },
          },
        },
      ],
    ]);

    function applyMerge(target: Record<string, unknown>, patch: Record<string, unknown>) {
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'avatar') continue;
        if (v === DEFAULT_UNSET_SENTINEL) {
          delete target[k];
        } else if (Array.isArray(v)) {
          target[k] = JSON.parse(JSON.stringify(v));
        } else if (v && typeof v === 'object') {
          if (!target[k] || typeof target[k] !== 'object' || Array.isArray(target[k])) {
            target[k] = {};
          }
          applyMerge(target[k] as Record<string, unknown>, v as Record<string, unknown>);
        } else {
          target[k] = v;
        }
      }
    }

    const saveWorldInfoMock = vi.fn(async (name: string, data: RawWorldbookData) => {
      diskWbs.set(name, JSON.parse(JSON.stringify(data)));
    });

    const context: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      updateWorldInfoList: vi.fn(async () => undefined),
      getWorldInfoNames: () => Array.from(diskWbs.keys()),
      saveWorldInfo: saveWorldInfoMock,
      reloadWorldInfoEditor: vi.fn(),
      getOneCharacter: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), { status: 200 });
      }
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/merge-attributes') {
        const c = diskCards.get(body.avatar);
        if (!c) return new Response('404', { status: 404 });
        applyMerge(c as Record<string, unknown>, body);
        return new Response('OK', { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        const wb = diskWbs.get(body.name);
        return wb ? new Response(JSON.stringify(wb), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/worldinfo/edit') {
        diskWbs.set(body.name, JSON.parse(JSON.stringify(body.data)));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      storageFactory: () => createMemoryStorage(),
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');

    const app = createApp(WorkbenchApp, { store });
    app.mount(mountEl);
    await flushUi(10);

    const findButton = (snippet: string): HTMLButtonElement => {
      const btn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
        (b.textContent ?? '').includes(snippet),
      );
      if (!btn) throw new Error(`Button not found: ${snippet}`);
      return btn;
    };

    const findExactButton = (label: string): HTMLButtonElement => {
      const btn = Array.from(mountEl.querySelectorAll('button')).find(
        (b) => (b.textContent ?? '').trim() === label,
      );
      if (!btn) throw new Error(`Exact button not found: ${label}`);
      return btn;
    };

    // --- Scenario A: "+ 新建条目" opened on WB_A -> external rebind to WB_B -> Card save reload -> Save hits conflict ---
    findButton('主世界书').click();
    await flushUi();
    findButton('+ 新建条目').click();
    await flushUi();

    store.assetEditorDraft.wbDraftForm.comment = 'Draft For WB_A';
    store.assetEditorDraft.wbDraftForm.keyText = 'secret';
    store.assetEditorDraft.wbDraftForm.content = 'Must never leak into WB_B';
    await flushUi();
    expect(store.assetEditorDraft.wbOwnerName).toBe('WB_A');

    // External SillyTavern rebinds Alice.png from WB_A to WB_B
    diskCards.get('Alice.png')!.data!.extensions!.world = 'WB_B';

    // Save a clean Card field (triggers same-card asset refresh to WB_B while keeping worldbook draft!)
    Array.from(mountEl.querySelectorAll<HTMLButtonElement>('.st-cw-subtab'))
      .find((b) => (b.textContent ?? '').includes('角色卡'))!
      .click();
    await flushUi();
    store.assetEditorDraft.cardDraft.creator = 'Author1';
    await flushUi();
    findButton('保存角色卡修改').click();
    await flushUi(10);

    expect(store.boundAsset.value?.primaryWorldbookName).toBe('WB_B');
    expect(store.assetEditorDraft.editingWbUid).toBe('new');
    expect(store.assetEditorDraft.wbOwnerName).toBe('WB_A');
    expect(store.assetEditorDraft.wbDraftForm.content).toBe('Must never leak into WB_B');

    // Switch back to Worldbook tab and click "保存条目" -> MUST return cross-worldbook conflict & ZERO writes to WB_B!
    findButton('主世界书').click();
    await flushUi();
    findButton('保存条目').click();
    await flushUi(10);

    expect(store.lastWriteOutcome.value?.status).toBe('conflict');
    if (store.lastWriteOutcome.value?.status === 'conflict') {
      const reasons = store.lastWriteOutcome.value.conflicts.map((c) => c.reason).join(' | ');
      expect(reasons).toContain('WB_A');
      expect(reasons).toContain('WB_B');
    }
    expect(saveWorldInfoMock).toHaveBeenCalledTimes(0);
    expect(Object.keys(diskWbs.get('WB_B')!.entries)).toEqual(['0']);
    expect(diskWbs.get('WB_B')!.entries['0'].content).toBe('Original Content B0');

    // Cancel closes the editor and realigns wbOwnerName to current bound WB_B
    findExactButton('取消').click();
    await flushUi();
    expect(store.assetEditorDraft.editingWbUid).toBeNull();
    expect(store.assetEditorDraft.wbOwnerName).toBe('WB_B');
    expect(store.hasUnsavedAssetDrafts.value).toBe(false);

    // --- Scenario B: Edit existing entry uid=0 on WB_A -> external rebind to WB_B -> conflict -> external unbind -> still visible & conflict ---
    diskCards.get('Alice.png')!.data!.extensions!.world = 'WB_A';
    await store.refreshLatestState();
    await flushUi(10);
    expect(store.boundAsset.value?.primaryWorldbookName).toBe('WB_A');

    findButton('主世界书').click();
    await flushUi();
    findExactButton('编辑').click();
    await flushUi();
    expect(store.assetEditorDraft.editingWbUid).toBe(0);
    expect(store.assetEditorDraft.wbOwnerName).toBe('WB_A');

    store.assetEditorDraft.wbDraftForm.content = 'Edited Content For WB_A Only';
    await flushUi();
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    // Externally rebind to WB_B (which also has uid=0) and trigger same-card refresh via Card save
    diskCards.get('Alice.png')!.data!.extensions!.world = 'WB_B';
    Array.from(mountEl.querySelectorAll<HTMLButtonElement>('.st-cw-subtab'))
      .find((b) => (b.textContent ?? '').includes('角色卡'))!
      .click();
    await flushUi();
    store.assetEditorDraft.cardDraft.creator = 'Author2';
    await flushUi();
    findButton('保存角色卡修改').click();
    await flushUi(10);

    expect(store.boundAsset.value?.primaryWorldbookName).toBe('WB_B');
    expect(store.assetEditorDraft.editingWbUid).toBe(0);
    expect(store.assetEditorDraft.wbOwnerName).toBe('WB_A');

    findButton('主世界书').click();
    await flushUi();
    findButton('保存条目').click();
    await flushUi(10);

    expect(store.lastWriteOutcome.value?.status).toBe('conflict');
    if (store.lastWriteOutcome.value?.status === 'conflict') {
      const reasons = store.lastWriteOutcome.value.conflicts.map((c) => c.reason).join(' | ');
      expect(reasons).toContain('WB_A');
      expect(reasons).toContain('WB_B');
    }
    expect(saveWorldInfoMock).toHaveBeenCalledTimes(0);
    expect(diskWbs.get('WB_B')!.entries['0'].content).toBe('Original Content B0');

    // --- Scenario C: External unbind (world = '') must NOT silently drop the dirty draft; editor stays visible & save hits conflict ---
    diskCards.get('Alice.png')!.data!.extensions!.world = '';
    Array.from(mountEl.querySelectorAll<HTMLButtonElement>('.st-cw-subtab'))
      .find((b) => (b.textContent ?? '').includes('角色卡'))!
      .click();
    await flushUi();
    store.assetEditorDraft.cardDraft.creator = 'Author3';
    await flushUi();
    findButton('保存角色卡修改').click();
    await flushUi(10);

    expect(store.boundAsset.value?.primaryWorldbookStatus).toBe('none');
    expect(store.boundAsset.value?.primaryWorldbookName).toBe('');
    expect(store.assetEditorDraft.editingWbUid).toBe(0);
    expect(store.assetEditorDraft.wbOwnerName).toBe('WB_A');
    expect(store.assetEditorDraft.wbDraftForm.content).toBe('Edited Content For WB_A Only');
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    // Switch back to Worldbook tab: editor MUST remain visible for viewing/copying/saving!
    findButton('主世界书').click();
    await flushUi();
    expect(mountEl.textContent).toContain('编辑条目 uid=0');
    const wbTextarea = Array.from(mountEl.querySelectorAll('textarea')).find(
      (el) => el.value === 'Edited Content For WB_A Only',
    );
    expect(wbTextarea).toBeDefined();

    // Clicking "保存条目" while unbound triggers cross-worldbook conflict (WB_A vs 未绑定) with zero writes
    findButton('保存条目').click();
    await flushUi(10);

    expect(store.lastWriteOutcome.value?.status).toBe('conflict');
    if (store.lastWriteOutcome.value?.status === 'conflict') {
      const reasons = store.lastWriteOutcome.value.conflicts.map((c) => c.reason).join(' | ');
      expect(reasons).toContain('WB_A');
      expect(reasons).toContain('未绑定');
    }
    expect(saveWorldInfoMock).toHaveBeenCalledTimes(0);

    // Canceling closes the preserved form and realigns wbOwnerName to ''
    findExactButton('取消').click();
    await flushUi();
    expect(store.assetEditorDraft.editingWbUid).toBeNull();
    expect(store.assetEditorDraft.wbOwnerName).toBe('');
    expect(store.hasUnsavedAssetDrafts.value).toBe(false);

    app.unmount();
    await store.dispose();
  });
});
