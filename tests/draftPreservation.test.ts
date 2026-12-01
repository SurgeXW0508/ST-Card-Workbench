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

    // 2. Switch right tab: Assets -> Diff -> Assets (dual-pane)
    findButtonByText('Diff').click();
    await flushUi();
    findButtonByText('资产').click();
    await flushUi();

    expect((await waitForDescriptionTextarea()).value).toBe('Unsaved Draft Text for Alice');
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    // 3. Toggle desktop layout: Full Dual-Pane -> Side Docked Drawer -> open Assets tab -> back to Full Dual-Pane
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

    // Toggle back to Full Dual-Pane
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

    // 2. Switch to Diff tab and click Apply -> MUST be intercepted by unsaved guard banner with ZERO writes
    findButton('Diff').click();
    await flushUi(10);
    findButton('应用选中项').click();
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
    findButton('应用选中项').click();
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

    findButton('角色卡').click();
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
});
