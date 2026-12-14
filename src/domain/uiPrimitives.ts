import type { PresetLensEntry } from './presetLens';
import { detectAnyMacroSyntax, detectEjsSyntax } from './localVariableMacros';
import {
  clampSplitRatio,
  DEFAULT_SPLIT_RATIO,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
} from '@/services/uiPrefs';

export type TristateValue = 'unchecked' | 'indeterminate' | 'checked';

export interface PresetGroupItem {
  entry: PresetLensEntry;
  isSeparator: boolean;
  isEmpty: boolean;
  isSelectable: boolean;
  hasMacros: boolean;
  hasEjs: boolean;
  positionShortLabel: string;
  positionTooltip: string;
}

export interface PresetEntryGroup {
  id: string;
  title: string;
  isDefaultGroup: boolean;
  separatorEntryId?: string;
  items: PresetGroupItem[];
  selectableIds: string[];
}

export interface GroupedPresetResult {
  groups: PresetEntryGroup[];
  selectableCount: number;
  separatorCount: number;
  emptyCount: number;
}

const SEPARATOR_WRAPPER_RE =
  /^[\s=\-_~*─═━★☆◆◇■□●○·•+|\\/「」【】\[\]()<>《》]{2,}(.+?)[\s=\-_~*─═━★☆◆◇■□●○·•+|\\/「」【】\[\]()<>《》]{2,}$/;
const PURE_DECORATION_RE = /^[\s=\-_~*─═━★☆◆◇■□●○·•+|\\/]+$/;

/**
 * Detects SillyTavern preset separator entries (e.g. `======字数=======`, `--- 文风 ---`,
 * `═══ 系统 ═══`) and extracts a clean group title.
 * An entry with substantial non-empty prompt content (> 0 non-whitespace chars) is only
 * treated as a separator if its content is ALSO purely decorative or empty.
 */
export function parsePresetSeparatorTitle(entry: Pick<PresetLensEntry, 'name' | 'content'>): string | null {
  const trimmedName = (entry.name ?? '').trim();
  const trimmedContent = (entry.content ?? '').trim();

  // If entry carries real prompt body text, it is NOT a pure separator header.
  if (trimmedContent.length > 0 && !PURE_DECORATION_RE.test(trimmedContent)) {
    return null;
  }

  if (!trimmedName) return null;

  // Pattern 1: wrapped in decorative characters like `======字数=======` or `--- 角色设置 ---`
  const wrapped = SEPARATOR_WRAPPER_RE.exec(trimmedName);
  if (wrapped) {
    const cleaned = wrapped[1].replace(/^[\s=\-_~*─═━★☆◆◇■□●○·•+|\\/]+|[\s=\-_~*─═━★☆◆◇■□●○·•+|\\/]+$/g, '').trim();
    if (cleaned.length > 0) {
      return cleaned;
    }
  }

  // Pattern 2: leading heading markers `### 分组` or `=== 分组` on an empty entry
  const leading = /^[\s#=\-_~*─═━]{2,}\s*(.+?)\s*$/.exec(trimmedName);
  if (leading) {
    const cleaned = leading[1].replace(/[\s=\-_~*─═━]+$/g, '').trim();
    if (cleaned.length > 0 && !PURE_DECORATION_RE.test(cleaned)) {
      return cleaned;
    }
  }

  return null;
}

export function formatPresetPositionBadge(entry: PresetLensEntry): {
  shortLabel: string;
  tooltip: string;
} {
  if (entry.isInChat) {
    const depth = entry.inChatDepth ?? 0;
    const order = entry.inChatOrder ?? 100;
    return {
      shortLabel: `对话内·深度 ${depth}`,
      tooltip: `原预设为 In-Chat (depth ${depth}, order ${order})；工作台为保护 Prefix Cache 统一放在历史与用户输入末尾发送`,
    };
  }
  if (entry.bucket === 'post_history') {
    return {
      shortLabel: '历史后',
      tooltip: 'Post-History：位于对话历史与用户输入之后发送',
    };
  }
  return {
    shortLabel: '历史前',
    tooltip: 'Pre-History：位于对话历史之前发送（参与 Prefix Cache 前缀）',
  };
}

/**
 * Groups preset checklist entries under detected separator headers (§4.3).
 * Separator entries and empty entries are non-selectable and excluded from selectable counts.
 */
export function groupPresetChecklistEntries(
  entries: readonly PresetLensEntry[],
): GroupedPresetResult {
  const groups: PresetEntryGroup[] = [];
  let currentGroup: PresetEntryGroup | null = null;
  let selectableCount = 0;
  let separatorCount = 0;
  let emptyCount = 0;

  const ensureDefaultGroup = (): PresetEntryGroup => {
    if (!currentGroup) {
      currentGroup = {
        id: 'group_default',
        title: '常规条目',
        isDefaultGroup: true,
        items: [],
        selectableIds: [],
      };
      groups.push(currentGroup);
    }
    return currentGroup;
  };

  for (const entry of entries) {
    const sepTitle = parsePresetSeparatorTitle(entry);
    if (sepTitle !== null) {
      separatorCount++;
      currentGroup = {
        id: `group_${entry.id}_${groups.length}`,
        title: sepTitle,
        isDefaultGroup: false,
        separatorEntryId: entry.id,
        items: [],
        selectableIds: [],
      };
      groups.push(currentGroup);
      continue;
    }

    const isEmpty = entry.content.trim().length === 0 || PURE_DECORATION_RE.test(entry.content.trim());
    if (isEmpty) {
      emptyCount++;
    }
    const isSelectable = !isEmpty;
    if (isSelectable) {
      selectableCount++;
    }

    const pos = formatPresetPositionBadge(entry);
    const group = ensureDefaultGroup();
    group.items.push({
      entry,
      isSeparator: false,
      isEmpty,
      isSelectable,
      hasMacros: detectAnyMacroSyntax(entry.content),
      hasEjs: detectEjsSyntax(entry.content),
      positionShortLabel: pos.shortLabel,
      positionTooltip: pos.tooltip,
    });
    if (isSelectable) {
      group.selectableIds.push(entry.id);
    }
  }

  return {
    groups,
    selectableCount,
    separatorCount,
    emptyCount,
  };
}

export function computeTristate(selectedCount: number, totalCount: number): TristateValue {
  if (totalCount <= 0 || selectedCount <= 0) return 'unchecked';
  if (selectedCount >= totalCount) return 'checked';
  return 'indeterminate';
}

export function computeGroupToggleSelection(
  groupSelectableIds: readonly string[],
  currentSelectedIds: ReadonlySet<string>,
): string[] {
  const next = new Set(currentSelectedIds);
  const allSelected =
    groupSelectableIds.length > 0 && groupSelectableIds.every((id) => next.has(id));
  if (allSelected) {
    for (const id of groupSelectableIds) {
      next.delete(id);
    }
  } else {
    for (const id of groupSelectableIds) {
      next.add(id);
    }
  }
  return Array.from(next);
}

// Split pane drag/collapse helpers (§4.1)
export const SPLIT_COLLAPSE_LEFT_THRESHOLD = 0.14;
export const SPLIT_COLLAPSE_RIGHT_THRESHOLD = 0.86;
export const SPLIT_KEYBOARD_STEP = 0.05;

export interface SplitDragOutcome {
  splitRatio: number;
  collapsedPane: 'none' | 'left' | 'right';
}

export function computeSplitDragOutcome(
  rawRatio: number,
  previousRatio: number = DEFAULT_SPLIT_RATIO,
): SplitDragOutcome {
  if (!Number.isFinite(rawRatio)) {
    return { splitRatio: clampSplitRatio(previousRatio), collapsedPane: 'none' };
  }
  if (rawRatio < SPLIT_COLLAPSE_LEFT_THRESHOLD) {
    return { splitRatio: clampSplitRatio(previousRatio), collapsedPane: 'left' };
  }
  if (rawRatio > SPLIT_COLLAPSE_RIGHT_THRESHOLD) {
    return { splitRatio: clampSplitRatio(previousRatio), collapsedPane: 'right' };
  }
  return {
    splitRatio: clampSplitRatio(rawRatio),
    collapsedPane: 'none',
  };
}

export function computeSplitKeyboardOutcome(
  key: string,
  currentRatio: number,
  currentCollapsed: 'none' | 'left' | 'right',
): SplitDragOutcome | null {
  if (key === 'Enter' || key === ' ') {
    return { splitRatio: DEFAULT_SPLIT_RATIO, collapsedPane: 'none' };
  }
  if (key === 'Home') {
    return { splitRatio: MIN_SPLIT_RATIO, collapsedPane: 'none' };
  }
  if (key === 'End') {
    return { splitRatio: MAX_SPLIT_RATIO, collapsedPane: 'none' };
  }
  if (key === 'ArrowLeft') {
    if (currentCollapsed === 'right') {
      return { splitRatio: MAX_SPLIT_RATIO, collapsedPane: 'none' };
    }
    return {
      splitRatio: clampSplitRatio(currentRatio - SPLIT_KEYBOARD_STEP),
      collapsedPane: 'none',
    };
  }
  if (key === 'ArrowRight') {
    if (currentCollapsed === 'left') {
      return { splitRatio: MIN_SPLIT_RATIO, collapsedPane: 'none' };
    }
    return {
      splitRatio: clampSplitRatio(currentRatio + SPLIT_KEYBOARD_STEP),
      collapsedPane: 'none',
    };
  }
  return null;
}

// Two-step confirmation state machine (§3.4 & §6)
export type TwoStepConfirmState = 'idle' | 'confirming';
export type TwoStepConfirmEvent = 'trigger' | 'confirm' | 'cancel' | 'blur' | 'reset';

export function transitionConfirmState(
  state: TwoStepConfirmState,
  event: TwoStepConfirmEvent,
): { nextState: TwoStepConfirmState; shouldExecute: boolean } {
  if (state === 'idle') {
    if (event === 'trigger') {
      return { nextState: 'confirming', shouldExecute: false };
    }
    return { nextState: 'idle', shouldExecute: false };
  }
  if (event === 'confirm') {
    return { nextState: 'idle', shouldExecute: true };
  }
  if (event === 'cancel' || event === 'blur' || event === 'reset') {
    return { nextState: 'idle', shouldExecute: false };
  }
  return { nextState: 'confirming', shouldExecute: false };
}

/**
 * Layout-aware phrase replacing hardcoded directional wording ("左侧") on mobile/docked layouts (§4.6).
 */
export function getChatLocationPhrase(isDualPane: boolean): string {
  return isDualPane ? '左侧对话' : '「对话」页';
}
