// @vitest-environment jsdom
import { createApp, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawCharacterCard, RawWorldbookData, SillyTavernContext } from '@/types';
import { DEFAULT_UNSET_SENTINEL } from '@/domain/diffEngine';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import { HostAuditionBridge, WORKBENCH_TEST_CHAT_NAME } from '@/services/hostAuditionBridge';
import type { WorkbenchStorageProvider } from '@/services/storage/types';
import { createWorkbenchStore } from '@/state/workbenchStore';
import AssetsWorkspacePane from '@/ui/components/AssetsWorkspacePane.vue';
import LiveAuditionPane from '@/ui/components/LiveAuditionPane.vue';
import SandboxPreviewPane from '@/ui/components/SandboxPreviewPane.vue';
import StagingDiffPane from '@/ui/components/StagingDiffPane.vue';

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
    await new Promise((r) => setTimeout(r, 8));
  }
}

function makeTestHarness() {
  const diskCards = new Map<string, RawCharacterCard>([
    [
      'Alice.png',
      {
        avatar: 'Alice.png',
        name: 'Alice',
        description: 'Alice bio',
        first_mes: '你好，旅行者。',
        data: {
          name: 'Alice',
          description: 'Alice bio',
          first_mes: '你好，旅行者。',
          creator: 'CreatorA',
          character_version: '1.0',
          creator_notes: '',
          alternate_greetings: ['备选开场 1'],
          extensions: { world: 'Alice_WB', regex_scripts: [] },
        },
      },
    ],
  ]);

  const diskWbs = new Map<string, RawWorldbookData>([
    [
      'Alice_WB',
      {
        entries: {
          '0': {
            uid: 0,
            comment: '星光药剂配方',
            content: '星光药剂需要星尘草。',
            key: ['星光药剂'],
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
          '1': {
            uid: 1,
            comment: '地下密室',
            content: '密室藏在酒馆地下。',
            key: ['密室机关'],
            keysecondary: [],
            constant: false,
            selective: true,
            selectiveLogic: 0,
            order: 90,
            position: 1,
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

  const context: SillyTavernContext = {
    characters: [diskCards.get('Alice.png')!],
    characterId: 0,
    chatId: WORKBENCH_TEST_CHAT_NAME,
    chat: [{ name: 'User', is_user: true, mes: '我想买一瓶星光药剂。' }],
    constants: { unset: DEFAULT_UNSET_SENTINEL },
    getRequestHeaders: () => ({}),
    getWorldInfoNames: () => Array.from(diskWbs.keys()),
    updateWorldInfoList: vi.fn(async () => undefined),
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

  const assetBridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
  const auditionBridge = new HostAuditionBridge({ hostAssetBridge: assetBridge, activityDebounceMs: 0 });
  const store = createWorkbenchStore({
    hostAssetBridge: assetBridge,
    hostAuditionBridge: auditionBridge,
    storageFactory: () => createMemoryStorage(),
  });

  return { store, diskCards, diskWbs, context };
}

describe('Phase 6D: Right Panes, Write Safety Model, Split Assets & Consistency', () => {
  let mountEl: HTMLElement;

  beforeEach(() => {
    mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
  });

  afterEach(() => {
    mountEl.remove();
    vi.restoreAllMocks();
  });

  it('StagingDiffPane keeps only 写入选中项 & 叠加预览 on toolbar, shows Chinese metadata field labels, requires 2-step clear confirmation, and renders post-write next-step buttons', async () => {
    const { store } = makeTestHarness();
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');

    store.stageDiffItems([
      {
        id: 'diff_wb_meta',
        targetAvatar: 'Alice.png',
        op: {
          kind: 'worldbook_update',
          worldbookName: 'Alice_WB',
          uid: 0,
          fields: { comment: '星光药剂配方 v2', key: ['星光药剂', '魔药'], order: 120 },
          expectedBefore: { comment: '星光药剂配方', key: ['星光药剂'], order: 100 },
        },
        summary: '更新星光药剂元数据',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
    ]);

    let jumpedPreview = 0;
    let jumpedAudition = 0;
    let jumpedSnapshots = 0;

    const app = createApp(StagingDiffPane, {
      store,
      isDualPane: false,
      onOpenPreview: () => {
        jumpedPreview += 1;
      },
      onOpenAudition: () => {
        jumpedAudition += 1;
      },
      onOpenSnapshots: () => {
        jumpedSnapshots += 1;
      },
    });
    app.mount(mountEl);
    await flushUi();

    // Metadata diff table displays Chinese field labels
    const metaCells = Array.from(mountEl.querySelectorAll('.st-cw-meta-diff tbody td:first-child')).map(
      (td) => td.textContent?.trim(),
    );
    expect(metaCells).toContain('条目标题');
    expect(metaCells).toContain('主关键词');
    expect(metaCells).toContain('优先级');

    // Toolbar primary buttons are 写入选中项 and 叠加预览; secondary ops live inside ActionMenu (⋯)
    const toolbarBtns = Array.from(mountEl.querySelectorAll('.st-cw-panel-toolbar > .st-cw-toolbar-row button')).map(
      (b) => b.textContent?.trim(),
    );
    expect(toolbarBtns.some((t) => t?.includes('写入选中项'))).toBe(true);
    expect(toolbarBtns.some((t) => t?.includes('叠加预览'))).toBe(true);
    expect(toolbarBtns.some((t) => t?.includes('清空队列'))).toBe(false);

    // Open ActionMenu -> click 清空全部提案 -> requires 2-step confirmation, does NOT clear immediately!
    const menuTrigger = mountEl.querySelector('button[aria-label="提案队列更多操作"]') as HTMLButtonElement;
    menuTrigger.click();
    await flushUi();
    const clearMenuBtn = Array.from(mountEl.querySelectorAll('[role="menuitem"]')).find((el) =>
      el.textContent?.includes('清空全部提案'),
    ) as HTMLButtonElement;
    clearMenuBtn.click();
    await flushUi();
    expect(store.stagingDiffItems.value).toHaveLength(1);
    expect(mountEl.textContent).toContain('确认清空');
    const cancelClearBtn = Array.from(mountEl.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '取消',
    ) as HTMLButtonElement;
    cancelClearBtn.click();
    await flushUi();

    // Apply selected -> WriteOutcomeBar appears with next-step jumps: 去预览 / 进入试演 / 查看快照
    const applyBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('写入选中项'),
    ) as HTMLButtonElement;
    applyBtn.click();
    await flushUi(10);

    expect(store.lastWriteOutcome.value?.status).toBe('ok');
    const findBtn = (label: string) =>
      Array.from(mountEl.querySelectorAll('button')).find((b) => b.textContent?.includes(label)) as HTMLButtonElement;

    findBtn('去预览').click();
    findBtn('进入试演').click();
    findBtn('查看快照').click();
    expect(jumpedPreview).toBe(1);
    expect(jumpedAudition).toBe(1);
    expect(jumpedSnapshots).toBe(1);

    app.unmount();
    await store.dispose();
  });

  it('SandboxPreviewPane collapses Mock console by default, puts diagnostics upfront, and exposes jumps to 试演 and 提案', async () => {
    const { store } = makeTestHarness();
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');

    let jumpedAudition = 0;
    let jumpedDiff = 0;

    const app = createApp(SandboxPreviewPane, {
      store,
      isDualPane: false,
      onOpenAudition: () => {
        jumpedAudition += 1;
      },
      onOpenDiff: () => {
        jumpedDiff += 1;
      },
    });
    app.mount(mountEl);
    await flushUi();

    // Mock console <details> is collapsed by default
    const detailsPanels = Array.from(mountEl.querySelectorAll('details.st-cw-mock-panel'));
    expect(detailsPanels.length).toBeGreaterThanOrEqual(1);
    expect(detailsPanels[0].hasAttribute('open')).toBe(false);

    // Diagnostics card appears BEFORE Mock console in DOM order
    const diagEl = mountEl.querySelector('.st-cw-preview-diagnostics');
    expect(diagEl).not.toBeNull();
    expect(
      Boolean(diagEl!.compareDocumentPosition(detailsPanels[0]) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    // Cross-jump buttons work
    const auditionBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('进入试演'),
    ) as HTMLButtonElement;
    const diffBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('查看提案'),
    ) as HTMLButtonElement;
    auditionBtn.click();
    diffBtn.click();
    expect(jumpedAudition).toBe(1);
    expect(jumpedDiff).toBe(1);

    app.unmount();
    await store.dispose();
  });

  it('LiveAuditionPane supports in-place worldbook entry editing with save-and-rerun updating dry-run hits immediately', async () => {
    const { store, diskWbs } = makeTestHarness();
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');

    const app = createApp(LiveAuditionPane, {
      store,
      active: true,
      isDualPane: false,
    });
    app.mount(mountEl);
    await flushUi(8);

    // Entry #1 ('地下密室') initially misses because chat says '我想买一瓶星光药剂。' and its key is '密室机关'
    const itemsBefore = Array.from(mountEl.querySelectorAll('.st-cw-wi-item'));
    const entry1Row = itemsBefore.find((el) => el.textContent?.includes('地下密室'))!;
    expect(entry1Row.classList.contains('st-cw-wi-item--inactive_green')).toBe(true);

    // Click '就地修改' on entry #1 -> opens inline WorldbookEntryEditor with '保存并重跑'
    const inlineBtn = Array.from(entry1Row.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('就地修改'),
    ) as HTMLButtonElement;
    inlineBtn.click();
    await flushUi();

    expect(mountEl.textContent).toContain('就地修改条目 #1');
    expect(mountEl.textContent).toContain('自动快照 · 可回滚');

    // Update main keyword to match current chat ('星光药剂') and click '保存并重跑'
    const keyInput = Array.from(entry1Row.querySelectorAll('input[type="text"]')).find((el) =>
      (el as HTMLInputElement).value.includes('密室机关'),
    ) as HTMLInputElement;
    expect(keyInput).toBeDefined();
    keyInput.value = '星光药剂';
    keyInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushUi();

    const saveRerunBtn = Array.from(entry1Row.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('保存并重跑'),
    ) as HTMLButtonElement;
    saveRerunBtn.click();
    await flushUi(12);

    // Disk worldbook updated AND dry-run re-executed -> entry #1 is now activated!
    expect(diskWbs.get('Alice_WB')!.entries['1'].key).toEqual(['星光药剂']);
    const entry1RowAfter = Array.from(mountEl.querySelectorAll('.st-cw-wi-item')).find((el) =>
      el.textContent?.includes('地下密室'),
    )!;
    expect(entry1RowAfter.classList.contains('st-cw-wi-item--activated_keyword')).toBe(true);

    app.unmount();
    await store.dispose();
  });

  it('Empty states in mobile/docked single-column mode never mention 左侧, and AssetsPane exposes 角色卡/主世界书/检查/快照 with unified 选择角色卡', async () => {
    const { store } = makeTestHarness();
    await store.initialize();

    const appAssets = createApp(AssetsWorkspacePane, { store, isDualPane: false });
    appAssets.mount(mountEl);
    await flushUi();

    expect(mountEl.textContent).not.toContain('左侧');
    expect(mountEl.textContent).toContain('「对话」页');
    expect(mountEl.textContent).toContain('选择角色卡');
    appAssets.unmount();

    const appDiff = createApp(StagingDiffPane, { store, isDualPane: false });
    appDiff.mount(mountEl);
    await flushUi();
    expect(mountEl.textContent).not.toContain('左侧');
    expect(mountEl.textContent).toContain('选择角色卡');
    appDiff.unmount();

    // Bind card and verify AssetsWorkspacePane sub-tabs include '检查', '条目分布', and '自动快照 · 可回滚'
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');
    const appAssetsBound = createApp(AssetsWorkspacePane, { store, isDualPane: true });
    appAssetsBound.mount(mountEl);
    await flushUi(8);

    const subtabLabels = Array.from(mountEl.querySelectorAll('.st-cw-subtab')).map((b) =>
      b.textContent?.trim(),
    );
    expect(subtabLabels).toContain('检查');
    expect(mountEl.textContent).toContain('自动快照 · 可回滚');

    // Switch to Worldbook -> button is named '条目分布' (not '插槽拓扑')
    const wbSubtab = Array.from(mountEl.querySelectorAll('.st-cw-subtab')).find((b) =>
      b.textContent?.includes('主世界书'),
    ) as HTMLButtonElement;
    wbSubtab.click();
    await flushUi();
    expect(mountEl.textContent).toContain('条目分布');
    expect(mountEl.textContent).not.toContain('插槽拓扑');

    // Switch to 检查 -> unified inspection tab shows both full-card audit and variable path inspection
    const inspectTab = Array.from(mountEl.querySelectorAll('.st-cw-subtab')).find(
      (b) => b.textContent?.trim() === '检查',
    ) as HTMLButtonElement;
    inspectTab.click();
    await flushUi(8);
    expect(mountEl.textContent).toContain('跨资产变量路径检查');

    appAssetsBound.unmount();
    await store.dispose();
  });

  it('Live-audit polish: formats boolean & regex placement metadata in Chinese and ensures CompatAndBudgetPane inputs pass HTML5 step validity', async () => {
    const { default: CompatAndBudgetPane } = await import('@/ui/components/CompatAndBudgetPane.vue');
    const { store } = makeTestHarness();
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');

    store.stageDiffItems([
      {
        id: 'diff_rx_meta',
        targetAvatar: 'Alice.png',
        op: {
          kind: 'regex_add',
          script: {
            scriptName: '状态栏显示',
            findRegex: '/<status>/g',
            replaceString: '<div>ok</div>',
            trimStrings: [],
            placement: [2],
            disabled: false,
            markdownOnly: true,
            promptOnly: false,
            runOnEdit: true,
            substituteRegex: 0,
            minDepth: null,
            maxDepth: null,
          },
        },
        summary: '新增状态栏显示正则',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
    ]);

    const appDiff = createApp(StagingDiffPane, { store, isDualPane: true });
    appDiff.mount(mountEl);
    await flushUi();

    const diffText = mountEl.querySelector('.st-cw-meta-diff')?.textContent ?? '';
    expect(diffText).toContain('AI 输出');
    expect(diffText).toContain('不替换宏');
    expect(diffText).toContain('是');
    expect(diffText).toContain('否');
    expect(diffText).not.toContain('true');
    expect(diffText).not.toContain('false');
    appDiff.unmount();

    // Verify CompatAndBudgetPane HTML5 step validity & full-compat radio stays synced before confirmation
    const appCompat = createApp(CompatAndBudgetPane, { store });
    appCompat.mount(mountEl);
    await flushUi();

    const readCharsInput = mountEl.querySelector('#st_cw_cfg_read_chars') as HTMLInputElement;
    expect(readCharsInput.checkValidity()).toBe(true);
    const maxOutInput = mountEl.querySelector('#st_cw_cfg_max_out') as HTMLInputElement;
    maxOutInput.value = '8192';
    expect(maxOutInput.checkValidity()).toBe(true);

    const fullRadio = mountEl.querySelector('input[type="radio"][value="full"]') as HTMLInputElement;
    const stdRadio = mountEl.querySelector('input[type="radio"][value="standard"]') as HTMLInputElement;
    fullRadio.checked = true;
    fullRadio.dispatchEvent(new Event('change', { bubbles: true }));
    await flushUi();
    // Before clicking '确认开启完整档', native radio state must snap back to 'standard'!
    expect(fullRadio.checked).toBe(false);
    expect(stdRadio.checked).toBe(true);
    expect(mountEl.textContent).toContain('确认开启完整档');

    appCompat.unmount();
    await store.dispose();
  });
});
