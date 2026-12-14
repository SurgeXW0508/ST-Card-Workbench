// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createApp, nextTick } from 'vue';
import type { PresetLensEntry } from '@/domain/presetLens';
import {
  computeGroupToggleSelection,
  computeSplitDragOutcome,
  computeSplitKeyboardOutcome,
  computeTristate,
  getChatLocationPhrase,
  groupPresetChecklistEntries,
  parsePresetSeparatorTitle,
  transitionConfirmState,
} from '@/domain/uiPrimitives';
import {
  clampSplitRatio,
  DEFAULT_SPLIT_RATIO,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
  readUiPrefs,
  UI_PREFS_STORAGE_KEY,
  writeUiPrefs,
} from '@/services/uiPrefs';
import { HostPresetSync } from '@/services/hostPresetSync';
import type { WorkbenchStorageProvider } from '@/services/storage';
import { createWorkbenchStore } from '@/state/workbenchStore';
import WorkbenchApp from '@/ui/WorkbenchApp.vue';

function makePresetEntry(
  overrides: Partial<PresetLensEntry> & Pick<PresetLensEntry, 'id' | 'name' | 'content'>,
): PresetLensEntry {
  return {
    role: 'system',
    originalEnabled: true,
    charCount: overrides.content.length,
    originalIndex: 0,
    bucket: 'pre_history',
    isInChat: false,
    placementLabel: 'Pre-History',
    ...overrides,
  };
}

describe('Phase 6C — Pure UI Primitives (Preset Grouping, Tristate, Split Clamping, Two-Step Confirm)', () => {
  it('detects SillyTavern separator titles, groups entries, and excludes separators & empty entries from selection', () => {
    expect(parsePresetSeparatorTitle({ name: '======字数=======', content: '' })).toBe('字数');
    expect(parsePresetSeparatorTitle({ name: '--- 文风控制 ---', content: '   ' })).toBe('文风控制');
    expect(parsePresetSeparatorTitle({ name: '=== 有正文条目 ===', content: '实际提示词内容' })).toBeNull();

    const entries: PresetLensEntry[] = [
      makePresetEntry({ id: 'intro', name: '基础规则', content: 'Base rule' }),
      makePresetEntry({ id: 'sep_wc', name: '======字数=======', content: '' }),
      makePresetEntry({ id: 'wc_short', name: '短回复', content: '{{setvar::wc::500}}' }),
      makePresetEntry({ id: 'wc_long', name: '长回复', content: '{{setvar::wc::1500}}' }),
      makePresetEntry({ id: 'empty_note', name: '占位说明', content: '   ' }),
      makePresetEntry({ id: 'sep_ejs', name: '═══ 高级模板 ═══', content: '' }),
      makePresetEntry({ id: 'ejs_block', name: 'EJS条件', content: '<% if (true) { %>ok<% } %>', isInChat: true, inChatDepth: 1, bucket: 'post_history' }),
    ];

    const grouped = groupPresetChecklistEntries(entries);
    expect(grouped.separatorCount).toBe(2);
    expect(grouped.emptyCount).toBe(1);
    expect(grouped.selectableCount).toBe(4);
    expect(grouped.groups.map((g) => g.title)).toEqual(['常规条目', '字数', '高级模板']);

    const wcGroup = grouped.groups[1];
    expect(wcGroup.selectableIds).toEqual(['wc_short', 'wc_long']);
    expect(wcGroup.items.find((i) => i.entry.id === 'empty_note')?.isSelectable).toBe(false);
    expect(wcGroup.items.find((i) => i.entry.id === 'wc_short')?.hasMacros).toBe(true);

    const ejsItem = grouped.groups[2].items[0];
    expect(ejsItem.hasEjs).toBe(true);
    expect(ejsItem.positionShortLabel).toBe('对话内·深度 1');
  });

  it('computes tristate values and atomic group toggle selections accurately', () => {
    expect(computeTristate(0, 3)).toBe('unchecked');
    expect(computeTristate(1, 3)).toBe('indeterminate');
    expect(computeTristate(3, 3)).toBe('checked');
    expect(computeTristate(0, 0)).toBe('unchecked');

    const groupIds = ['a', 'b'];
    expect(computeGroupToggleSelection(groupIds, new Set(['x']))).toEqual(['x', 'a', 'b']);
    expect(computeGroupToggleSelection(groupIds, new Set(['x', 'a']))).toEqual(['x', 'a', 'b']);
    expect(computeGroupToggleSelection(groupIds, new Set(['x', 'a', 'b']))).toEqual(['x']);
  });

  it('clamps split pane ratios, detects edge collapse, handles keyboard nudges, and persists via st_cw_ui_prefs_v1', () => {
    expect(clampSplitRatio(0.6)).toBe(0.6);
    expect(clampSplitRatio(0.1)).toBe(MIN_SPLIT_RATIO);
    expect(clampSplitRatio(0.95)).toBe(MAX_SPLIT_RATIO);
    expect(clampSplitRatio(Number.NaN)).toBe(DEFAULT_SPLIT_RATIO);

    expect(computeSplitDragOutcome(0.1, 0.6)).toEqual({ splitRatio: 0.6, collapsedPane: 'left' });
    expect(computeSplitDragOutcome(0.9, 0.6)).toEqual({ splitRatio: 0.6, collapsedPane: 'right' });
    expect(computeSplitDragOutcome(0.55, 0.6)).toEqual({ splitRatio: 0.55, collapsedPane: 'none' });

    expect(computeSplitKeyboardOutcome('ArrowLeft', 0.6, 'none')).toEqual({
      splitRatio: 0.55,
      collapsedPane: 'none',
    });
    expect(computeSplitKeyboardOutcome('Enter', 0.4, 'left')).toEqual({
      splitRatio: DEFAULT_SPLIT_RATIO,
      collapsedPane: 'none',
    });

    const mem = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    };
    writeUiPrefs(
      {
        splitRatio: 0.65,
        collapsedPane: 'none',
        fullCompatWarningAck: true,
        collapsedSections: { s1: true },
      },
      fakeStorage,
    );
    expect(mem.has(UI_PREFS_STORAGE_KEY)).toBe(true);
    expect(readUiPrefs(fakeStorage)).toEqual({
      splitRatio: 0.65,
      collapsedPane: 'none',
      fullCompatWarningAck: true,
      collapsedSections: { s1: true },
    });
  });

  it('enforces two-step confirmation state transitions and layout-aware chat phrasing', () => {
    expect(transitionConfirmState('idle', 'confirm')).toEqual({ nextState: 'idle', shouldExecute: false });
    expect(transitionConfirmState('idle', 'trigger')).toEqual({ nextState: 'confirming', shouldExecute: false });
    expect(transitionConfirmState('confirming', 'cancel')).toEqual({ nextState: 'idle', shouldExecute: false });
    expect(transitionConfirmState('confirming', 'blur')).toEqual({ nextState: 'idle', shouldExecute: false });
    expect(transitionConfirmState('confirming', 'confirm')).toEqual({ nextState: 'idle', shouldExecute: true });

    expect(getChatLocationPhrase(true)).toBe('左侧对话');
    expect(getChatLocationPhrase(false)).toBe('「对话」页');
  });
});

describe('Phase 6C — Mounted Shell, 6/4 SplitPane, 4-Pill Drawer & Onboarding Smoke', () => {
  it('renders 6/4 SplitPane, <=4 summary pills, 3-step onboarding, and unified right tab labels', async () => {
    window.matchMedia = (() => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;

    const files = new Map<string, string>();
    const storage: WorkbenchStorageProvider = {
      mode: 'indexeddb',
      async loadJson<T>(k: string) {
        const raw = files.get(k);
        return raw ? (JSON.parse(raw) as T) : null;
      },
      async saveJson<T>(k: string, v: T) {
        files.set(k, JSON.stringify(v));
      },
      async deleteFile(k: string) {
        files.delete(k);
      },
      async listTrackedFiles() {
        return Array.from(files.keys());
      },
    };

    const store = createWorkbenchStore({
      presetSync: new HostPresetSync({ getTavernHelper: () => null, getContext: () => null }),
      storageFactory: () => storage,
    });
    await store.initialize();

    const mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
    const app = createApp(WorkbenchApp, { store });
    app.mount(mountEl);
    await nextTick();
    await nextTick();

    // 1. Default 6/4 SplitPane rendered
    const splitEl = mountEl.querySelector('.st-cw-split') as HTMLElement | null;
    expect(splitEl).not.toBeNull();
    expect(splitEl?.getAttribute('style')).toContain('60.00%');

    // 2. Top bar omits token badge & uses unified '选择角色卡' pill
    expect(mountEl.querySelector('.st-cw-top-budget-badge')).toBeNull();
    expect(mountEl.querySelector('.st-cw-card-pill')?.textContent?.trim()).toBe('选择角色卡');

    // 3. Summary drawer bar strictly has 4 pills
    const summaryPills = mountEl.querySelectorAll('.st-cw-summary-bar .st-cw-summary-pills .st-cw-badge');
    expect(summaryPills.length).toBe(4);

    // 4. 3-Step Onboarding visible on empty thread
    expect(mountEl.querySelectorAll('.st-cw-onboarding-step').length).toBe(3);

    // 5. Right tabs use unified names: 资产 / 提案 / 预览 / 试演 / 设置
    const rightTabs = Array.from(mountEl.querySelectorAll<HTMLElement>('.st-cw-pane--right .st-cw-tab')).map((el) =>
      el.textContent?.trim() ?? '',
    );
    expect(rightTabs.map((t) => t.replace(/^[^\u4e00-\u9fa5]+/, ''))).toEqual([
      '资产',
      '提案',
      '预览',
      '试演',
      '设置',
    ]);

    app.unmount();
    mountEl.remove();
    await store.dispose();
  });
});
