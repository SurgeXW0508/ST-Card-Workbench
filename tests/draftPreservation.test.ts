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
});
