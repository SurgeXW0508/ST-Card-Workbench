// @vitest-environment jsdom
import { createApp, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PromptPack, RawCharacterCard, SillyTavernContext } from '@/types';
import {
  createBuiltinPromptPacks,
  isBuiltinPackOutdatedOrCustomized,
  reconcileBuiltinPackSeeding,
} from '@/domain/builtinPacks';
import { mergeWorkbenchData } from '@/domain/assetMerge';
import { exportWorkbenchBackupJson, parseWorkbenchBackupJson } from '@/domain/packTransfer';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import { HostPresetSync } from '@/services/hostPresetSync';
import { UI_PREFS_STORAGE_KEY } from '@/services/uiPrefs';
import type { WorkbenchStorageProvider } from '@/services/storage/types';
import { createWorkbenchStore, makePackQuickPromptKey } from '@/state/workbenchStore';
import WorkbenchApp from '@/ui/WorkbenchApp.vue';
import CardPickerModal from '@/ui/components/CardPickerModal.vue';
import CompatAndBudgetPane from '@/ui/components/CompatAndBudgetPane.vue';
import ManualsPane from '@/ui/components/ManualsPane.vue';
import PresetLensPane from '@/ui/components/PresetLensPane.vue';
import PromptPacksPane from '@/ui/components/PromptPacksPane.vue';
import PromptPreviewDrawer from '@/ui/components/PromptPreviewDrawer.vue';
import QuickPromptManagerModal from '@/ui/components/QuickPromptManagerModal.vue';
import ScratchpadPane from '@/ui/components/ScratchpadPane.vue';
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

async function flushUi(rounds = 4): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await nextTick();
    await new Promise((r) => setTimeout(r, 5));
  }
}

function makeRawPresetPrompts() {
  return [
    {
      id: 'sep_a',
      name: '=== 写作风格 ===',
      enabled: true,
      role: 'system' as const,
      content: '',
      position: { type: 'relative' as const },
    },
    {
      id: 'p_style_1',
      name: '文风基调',
      enabled: true,
      role: 'system' as const,
      content: '保持自然流畅的叙事风格。',
      position: { type: 'relative' as const },
    },
    {
      id: 'p_style_2',
      name: '对白规范',
      enabled: false,
      role: 'system' as const,
      content: '人物对白口吻鲜明。',
      position: { type: 'relative' as const },
    },
    {
      id: 'sep_b',
      name: '=== 思维链模块 ===',
      enabled: true,
      role: 'system' as const,
      content: '',
      position: { type: 'relative' as const },
    },
    {
      id: 'p_cot_1',
      name: '思考大纲',
      enabled: true,
      role: 'system' as const,
      content: '先思考再落笔。',
      position: { type: 'relative' as const },
    },
  ];
}

function makeTestStore(options: { withPreset?: boolean; withCharacters?: RawCharacterCard[] } = {}) {
  const storage = createMemoryStorage();
  const cards = options.withCharacters ?? [
    { avatar: 'Alice.png', name: 'Alice', data: { name: 'Alice', creator: 'AuthorA' } },
    { avatar: 'Bob.png', name: 'Bob', data: { name: 'Bob', creator: 'AuthorB' } },
  ];
  const ctx: SillyTavernContext = {
    characters: cards,
    characterId: 0,
    getRequestHeaders: () => ({ 'X-Test': '1' }),
    ChatCompletionService: {
      sendRequest: vi.fn(),
      presetToGeneratePayload: vi.fn(),
    },
  };
  const hostAssetBridge = new HostAssetBridge({ getContext: () => ctx });
  const presetSync = new HostPresetSync({
    getTavernHelper: () =>
      options.withPreset
        ? {
            getLoadedPresetName: () => 'TestPreset',
            getPresetNames: () => ['TestPreset'],
            getPreset: () => ({
              prompts: makeRawPresetPrompts(),
            }),
          }
        : null,
  });

  const store = createWorkbenchStore({
    storageFactory: () => storage,
    hostAssetBridge,
    presetSync,
  });
  return { store, storage };
}

describe('Phase 6 UX Polish: Built-in Fill Default, Quick Prompts, Drawer, Presets, Picker & Wide Modals', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('defaults all built-in pack capsules to fill and seamlessly upgrades untouched v0.6.0 send capsules', () => {
    const freshPacks = createBuiltinPromptPacks();
    for (const pack of freshPacks) {
      for (const capsule of pack.quickPrompts) {
        expect(capsule.action).toBe('fill');
      }
    }

    // Simulate a v0.6.0 user config where builtin_card_architect still has factory `action: 'send'`
    const v060Architect: PromptPack = {
      ...freshPacks.find((p) => p.id === 'builtin_card_architect')!,
      enabled: true,
      order: 15,
      quickPrompts: freshPacks
        .find((p) => p.id === 'builtin_card_architect')!
        .quickPrompts.map((q) =>
          q.id === 'qp_doc_extract' || q.id === 'qp_consistency'
            ? { ...q, action: 'send' as const }
            : { ...q },
        ),
    };
    const customPack: PromptPack = {
      ...freshPacks.find((p) => p.id === 'builtin_worldbook_spec')!,
      enabled: true,
      content: '用户自己魔改过的世界书规范',
    };

    const reconciled = reconcileBuiltinPackSeeding(
      [v060Architect, customPack],
      freshPacks.map((p) => p.id),
    );
    expect(reconciled.upgradedIds).toContain('builtin_card_architect');
    expect(reconciled.upgradedIds).not.toContain('builtin_worldbook_spec');

    const upgradedArch = reconciled.packs.find((p) => p.id === 'builtin_card_architect')!;
    expect(upgradedArch.order).toBe(15);
    expect(upgradedArch.enabled).toBe(true);
    expect(upgradedArch.quickPrompts.every((q) => q.action === 'fill')).toBe(true);
    expect(isBuiltinPackOutdatedOrCustomized(upgradedArch)).toBe(false);

    const preservedCustom = reconciled.packs.find((p) => p.id === 'builtin_worldbook_spec')!;
    expect(preservedCustom.content).toBe('用户自己魔改过的世界书规范');
  });

  it('supports standalone custom quick prompts, hiding defaults, reordering, maxVisible, and backup round-trip', async () => {
    const { store } = makeTestStore();
    await store.initialize();

    const defaultArchKey = makePackQuickPromptKey('builtin_card_architect', 'qp_doc_extract');
    expect(store.activeQuickPrompts.value.some((c) => c.key === defaultArchKey)).toBe(true);

    // Hide a built-in default capsule without mutating the underlying pack
    store.setQuickPromptHidden(defaultArchKey, true);
    expect(store.activeQuickPrompts.value.some((c) => c.key === defaultArchKey)).toBe(false);
    expect(
      store.config.promptPacks
        .find((p) => p.id === 'builtin_card_architect')!
        .quickPrompts.some((q) => q.id === 'qp_doc_extract'),
    ).toBe(true);

    // Add a standalone custom quick prompt
    const created = store.saveCustomQuickPrompt({
      label: '🌟 自定义润色',
      prompt: '请润色下面这段对话：\n',
      action: 'fill',
      category: '文风',
    });
    expect(created).not.toBeNull();
    expect(store.activeQuickPrompts.value[0]?.label).toBe('🌟 自定义润色');

    // Reorder and cap maxVisible
    const keys = store.allQuickPrompts.value.map((c) => c.key).reverse();
    store.setQuickPromptOrder(keys);
    expect(store.allQuickPrompts.value.map((c) => c.key)).toEqual(keys);

    store.setQuickPromptMaxVisible(2);
    expect(store.quickPromptMaxVisible.value).toBe(2);

    // Backup export / parse / merge round-trip preserves customQuickPrompts & quickPromptPrefs
    const backupJson = exportWorkbenchBackupJson(store.config, [store.activeThread.value]);
    const parsed = parseWorkbenchBackupJson(backupJson);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.config.customQuickPrompts?.length).toBe(1);
      expect(parsed.config.quickPromptPrefs?.maxVisible).toBe(2);
      expect(parsed.config.quickPromptPrefs?.hiddenKeys).toContain(defaultArchKey);

      const merged = mergeWorkbenchData(
        { config: null, threadsIndex: null, threads: [] },
        { config: parsed.config, threads: parsed.threads },
        'server_files',
      );
      expect(merged.config.customQuickPrompts?.[0]?.label).toBe('🌟 自定义润色');
      expect(merged.config.quickPromptPrefs?.maxVisible).toBe(2);
    }

    // Mount QuickPromptManagerModal and confirm UI controls render cleanly
    const mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
    const app = createApp(QuickPromptManagerModal, { open: true, store });
    app.mount(mountEl);
    await flushUi();

    expect(mountEl.textContent).toContain('快捷指令栏管理');
    expect(mountEl.textContent).toContain('🌟 自定义润色');
    expect(mountEl.querySelectorAll('.st-cw-qp-row').length).toBe(store.allQuickPrompts.value.length);

    app.unmount();
    await store.dispose();
  });

  it('persists PromptPreviewDrawer section collapse state across close/reopen without redundant preview button', async () => {
    const { store } = makeTestStore();
    await store.initialize();

    const mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
    const app = createApp(PromptPreviewDrawer, { store });
    app.mount(mountEl);
    await flushUi();

    expect(mountEl.querySelector('.st-cw-summary-preview-btn')).toBeNull();

    // Open drawer -> Section 1 starts open by default
    const summaryBtn = mountEl.querySelector('.st-cw-summary-bar') as HTMLButtonElement;
    summaryBtn.click();
    await flushUi();

    let sections = mountEl.querySelectorAll('details.st-cw-drawer-section');
    expect(sections.length).toBe(3);
    expect((sections[0] as HTMLDetailsElement).open).toBe(true);
    expect((sections[2] as HTMLDetailsElement).open).toBe(false);

    // User collapses Section 1 ("提示词来源") and expands Section 3 ("发送预览")
    (sections[0] as HTMLDetailsElement).open = false;
    sections[0].dispatchEvent(new Event('toggle'));
    (sections[2] as HTMLDetailsElement).open = true;
    sections[2].dispatchEvent(new Event('toggle'));
    await flushUi();
    expect(store.uiPrefs.collapsedSections['drawer_sources']).toBe(true);
    expect(store.uiPrefs.collapsedSections['drawer_preview']).toBe(false);

    // Close drawer, then reopen drawer -> Section 1 STAYS collapsed & Section 3 STAYS open!
    summaryBtn.click();
    await flushUi();
    summaryBtn.click();
    await flushUi();

    sections = mountEl.querySelectorAll('details.st-cw-drawer-section');
    expect((sections[0] as HTMLDetailsElement).open).toBe(false);
    expect((sections[2] as HTMLDetailsElement).open).toBe(true);

    app.unmount();
    await store.dispose();
  });

  it('auto-expands selected PresetLens groups, collapses unselected groups, contrasts items, and toggles all', async () => {
    const { store } = makeTestStore({ withPreset: true });
    await store.initialize();
    store.setSelectedPresetPrompts(['p_style_1']);

    const mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
    const app = createApp(PresetLensPane, { store });
    app.mount(mountEl);
    await flushUi();

    const groups = mountEl.querySelectorAll('details.st-cw-preset-group');
    expect(groups.length).toBe(2);
    // Group 1 has 1 selected entry -> expanded by default
    expect((groups[0] as HTMLDetailsElement).open).toBe(true);
    // Group 2 has 0 selected entries -> collapsed by default
    expect((groups[1] as HTMLDetailsElement).open).toBe(false);

    // Strong visual contrast classes between selected and unselected entries
    expect(mountEl.querySelectorAll('.st-cw-preset-item--selected').length).toBe(1);
    expect(mountEl.querySelectorAll('.st-cw-preset-item--unselected').length).toBe(2);

    // Toggle "全部展开" -> opens both groups
    const expandAllBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('全部展开'),
    ) as HTMLButtonElement;
    expect(expandAllBtn).toBeDefined();
    expandAllBtn.click();
    await flushUi();

    expect((groups[0] as HTMLDetailsElement).open).toBe(true);
    expect((groups[1] as HTMLDetailsElement).open).toBe(true);

    // Toggle "全部折叠" -> collapses both groups
    const collapseAllBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('全部折叠'),
    ) as HTMLButtonElement;
    expect(collapseAllBtn).toBeDefined();
    collapseAllBtn.click();
    await flushUi();

    expect((groups[0] as HTMLDetailsElement).open).toBe(false);
    expect((groups[1] as HTMLDetailsElement).open).toBe(false);

    app.unmount();
    await store.dispose();
  });

  it('clarifies CardPickerModal semantics on blank vs non-empty threads and shows thread counts', async () => {
    const { store } = makeTestStore();
    await store.initialize();

    const mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
    const app = createApp(CardPickerModal, { store });
    app.mount(mountEl);
    await flushUi();

    // Reassuring isolation banner is visible
    expect(mountEl.textContent).toContain('绝不会修改或干扰酒馆正常的 RP 聊天存档');
    // Blank unbound thread simplifies to "绑定此卡开始写卡"
    expect(mountEl.textContent).toContain('绑定此卡开始写卡');
    expect(mountEl.textContent).not.toContain('在当前对话改绑');

    // Add a message to the current thread -> switches to explicit rebind vs dedicated thread actions
    store.activeThread.value.messages.push({
      id: 'm1',
      role: 'user',
      content: '先讨论个设定',
      createdAt: Date.now(),
    });
    await flushUi();

    expect(mountEl.textContent).toContain('在当前对话改绑');
    expect(mountEl.textContent).toContain('新建该卡专属对话');

    app.unmount();
    await store.dispose();
  });

  it('toggles Focus Discussion mode in WorkbenchApp and auto-expands right pane on tab navigation', async () => {
    localStorage.setItem(
      UI_PREFS_STORAGE_KEY,
      JSON.stringify({ splitRatio: 0.6, collapsedPane: 'none', fullCompatWarningAck: false, collapsedSections: {} }),
    );
    const { store } = makeTestStore();
    await store.initialize();

    const mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
    const app = createApp(WorkbenchApp, { store });
    app.mount(mountEl);
    await flushUi();

    const focusBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('专注对话'),
    ) as HTMLButtonElement;
    expect(focusBtn).toBeDefined();
    focusBtn.click();
    await flushUi();

    expect(store.uiPrefs.collapsedPane).toBe('right');
    expect(mountEl.textContent).toContain('展开工作区');

    // Clicking "预设：已选 0 条 →" inside onboarding auto-expands right pane
    const presetJumpBtn = Array.from(mountEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('预设：已选'),
    ) as HTMLButtonElement;
    expect(presetJumpBtn).toBeDefined();
    presetJumpBtn.click();
    await flushUi();

    expect(store.uiPrefs.collapsedPane).toBe('none');

    app.unmount();
    await store.dispose();
  });

  it('opens centered wide modals in PromptPacksPane, ManualsPane, ScratchpadPane and aligns CompatAndBudgetPane', async () => {
    const { store } = makeTestStore();
    await store.initialize();

    // 1. PromptPacksPane wide modal reader
    const packEl = document.createElement('div');
    document.body.appendChild(packEl);
    const packApp = createApp(PromptPacksPane, { store });
    packApp.mount(packEl);
    await flushUi();

    const viewPackBtn = Array.from(packEl.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '查看',
    ) as HTMLButtonElement;
    expect(viewPackBtn).toBeDefined();
    viewPackBtn.click();
    await flushUi();
    expect(packEl.querySelector('dialog.st-cw-wide-dialog[open]')).not.toBeNull();
    packApp.unmount();

    // 2. ManualsPane wide modal reader
    const manualEl = document.createElement('div');
    document.body.appendChild(manualEl);
    const manualApp = createApp(ManualsPane, { store });
    manualApp.mount(manualEl);
    await flushUi();

    const readManualBtn = Array.from(manualEl.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '阅读',
    ) as HTMLButtonElement;
    expect(readManualBtn).toBeDefined();
    readManualBtn.click();
    await flushUi();
    expect(manualEl.querySelector('dialog.st-cw-wide-dialog[open]')).not.toBeNull();
    manualApp.unmount();

    // 3. ScratchpadPane guide + wide modal editor
    const scratchEl = document.createElement('div');
    document.body.appendChild(scratchEl);
    const scratchApp = createApp(ScratchpadPane, { store });
    scratchApp.mount(scratchEl);
    await flushUi();

    expect(scratchEl.textContent).toContain('草稿本怎么用');
    const createScratchBtn = Array.from(scratchEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('新建草稿'),
    ) as HTMLButtonElement;
    createScratchBtn.click();
    await flushUi();
    expect(scratchEl.querySelector('dialog.st-cw-wide-dialog[open]')).not.toBeNull();
    scratchApp.unmount();

    // 4. CompatAndBudgetPane aligned single-column compat stack + full-width max_tokens + 2-col budget grid
    const compatEl = document.createElement('div');
    document.body.appendChild(compatEl);
    const compatApp = createApp(CompatAndBudgetPane, { store });
    compatApp.mount(compatEl);
    await flushUi();

    expect(compatEl.querySelector('.st-cw-compat-stack')).not.toBeNull();
    expect(compatEl.querySelector('.st-cw-budget-max-row')).not.toBeNull();
    expect(compatEl.querySelector('.st-cw-budget-grid--2col')).not.toBeNull();
    compatApp.unmount();

    // 5. StagingDiffPane renders regex_add in 2-column fixed layout and moves long replaceString to diff box
    store.activeThread.value.boundCard = { avatar: 'Alice.png', displayName: 'Alice' };
    store.stageDiffItems([
      {
        id: 'rx_add_1',
        targetAvatar: 'Alice.png',
        op: {
          kind: 'regex_add',
          script: {
            scriptName: '开局设置·旁白人称',
            findRegex: '/\\[开局设置\\]/g',
            replaceString: '```html\n<div>' + 'x'.repeat(2000) + '</div>\n```',
            placement: [2],
            markdownOnly: true,
            promptOnly: false,
            runOnEdit: true,
            substituteRegex: 0,
            trimStrings: [],
          },
        },
        summary: '新增开局设置表单·卡级显示正则',
        selected: true,
        status: 'pending',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ]);
    const diffEl = document.createElement('div');
    document.body.appendChild(diffEl);
    const diffApp = createApp(StagingDiffPane, { store });
    diffApp.mount(diffEl);
    await flushUi();

    const metaTable = diffEl.querySelector('table.st-cw-meta-diff--add') as HTMLTableElement;
    expect(metaTable).not.toBeNull();
    // 2 columns only ("属性" | "设定值") — no redundant "原值" column for additions
    expect(metaTable.querySelectorAll('thead th').length).toBe(2);
    expect(metaTable.textContent).not.toContain('xxxx');
    // Long replaceString is rendered inside the dedicated scrollable diff box instead of squishing the table
    const diffBox = diffEl.querySelector('.st-cw-diff-box');
    expect(diffBox).not.toBeNull();
    expect(diffBox?.textContent).toContain('```html');
    diffApp.unmount();

    await store.dispose();
  });
});
