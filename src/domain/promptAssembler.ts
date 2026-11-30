import type {
  AssembledPromptItem,
  AssembledPromptResult,
  PresetLensProfile,
  PresetSnapshot,
  PromptPack,
  PromptPlacement,
  RolePrompt,
  WorkbenchMessage,
} from '@/types';
import { classifyPresetPrompts } from './presetLens';

export interface AssemblePromptInput {
  presetSnapshot: PresetSnapshot | null | undefined;
  lensProfile: PresetLensProfile | null | undefined;
  promptPacks: readonly PromptPack[];
  threadHistory: readonly WorkbenchMessage[];
  currentUserInput?: string;
}

const CJK_REGEX = /[\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff]/g;

/**
 * Deterministic lightweight token estimate (CJK-aware) for preview display.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const cjkMatches = text.match(CJK_REGEX);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjkCount = Math.max(0, text.length - cjkCount);
  return Math.max(1, Math.ceil(cjkCount * 0.75 + nonCjkCount / 4));
}

function getSortedActivePacks(
  packs: readonly PromptPack[],
  placement: PromptPlacement,
): PromptPack[] {
  return packs
    .map((pack, index) => ({ pack, index }))
    .filter(
      ({ pack }) =>
        pack.enabled &&
        pack.placement === placement &&
        typeof pack.content === 'string' &&
        pack.content.trim().length > 0,
    )
    .sort((a, b) => {
      const orderDiff = (a.pack.order ?? 0) - (b.pack.order ?? 0);
      if (orderDiff !== 0) return orderDiff;
      return a.index - b.index;
    })
    .map(({ pack }) => pack);
}

function pushItem(
  items: AssembledPromptItem[],
  entry: Omit<AssembledPromptItem, 'charCount' | 'estimatedTokens'>,
): void {
  items.push({
    ...entry,
    charCount: entry.content.length,
    estimatedTokens: estimateTokens(entry.content),
  });
}

/**
 * Deterministically assembles ordered Chat Completion messages for `ChatCompletionService`:
 * 1. Preset Pre-History Prompts
 * 2. `before_history` Prompt Packs (sorted by `order` asc)
 * 3. Completed Thread History messages (omitting empty, streaming, or errored placeholders)
 * 4. `after_history` Prompt Packs (sorted by `order` asc)
 * 5. Current User Input (when non-empty)
 * 6. Preset Post-History / Tail Prompts (`after chatHistory` + `in_chat` sorted by depth desc, order asc)
 * 7. `post_user` Prompt Packs (sorted by `order` asc)
 */
export function assembleOrderedPrompts(input: AssemblePromptInput): AssembledPromptResult {
  const {
    presetSnapshot,
    lensProfile,
    promptPacks,
    threadHistory,
    currentUserInput = '',
  } = input;

  const items: AssembledPromptItem[] = [];
  const selectedIds = new Set<string>(lensProfile?.selectedPromptIds ?? []);
  const classifiedPreset = classifyPresetPrompts(presetSnapshot);

  // 1. Preset Pre-History Prompts
  for (const entry of classifiedPreset.preHistory) {
    if (!selectedIds.has(entry.id)) continue;
    if (entry.content.trim().length === 0) continue;
    pushItem(items, {
      role: entry.role,
      content: entry.content,
      source: 'preset_pre',
      sourceBadge: 'Preset',
      sourceName: entry.name,
      placementLabel: entry.placementLabel,
    });
  }

  // 2. `before_history` Prompt Packs
  for (const pack of getSortedActivePacks(promptPacks, 'before_history')) {
    pushItem(items, {
      role: pack.role,
      content: pack.content,
      source: 'pack_before_history',
      sourceBadge: 'Pack',
      sourceName: pack.name,
      placementLabel: 'Before History',
    });
  }

  // 3. Thread History (completed non-empty messages only)
  threadHistory.forEach((msg, index) => {
    if (!msg || typeof msg.content !== 'string') return;
    if (msg.status === 'error' || msg.status === 'streaming') return;
    if (msg.content.trim().length === 0) return;

    pushItem(items, {
      role: msg.role,
      content: msg.content,
      source: 'history',
      sourceBadge: 'History',
      sourceName: `消息 #${index + 1}`,
      placementLabel: 'History',
    });
  });

  // 4. `after_history` Prompt Packs
  for (const pack of getSortedActivePacks(promptPacks, 'after_history')) {
    pushItem(items, {
      role: pack.role,
      content: pack.content,
      source: 'pack_after_history',
      sourceBadge: 'Pack',
      sourceName: pack.name,
      placementLabel: 'After History',
    });
  }

  // 5. Current User Input
  if (currentUserInput.trim().length > 0) {
    pushItem(items, {
      role: 'user',
      content: currentUserInput,
      source: 'user_input',
      sourceBadge: 'User',
      sourceName: '当前用户输入',
      placementLabel: 'Current Turn',
    });
  }

  // 6. Preset Post-History / Tail Prompts
  for (const entry of classifiedPreset.postHistory) {
    if (!selectedIds.has(entry.id)) continue;
    if (entry.content.trim().length === 0) continue;
    pushItem(items, {
      role: entry.role,
      content: entry.content,
      source: 'preset_post',
      sourceBadge: 'Preset',
      sourceName: entry.name,
      placementLabel: entry.placementLabel,
    });
  }

  // 7. `post_user` Prompt Packs
  for (const pack of getSortedActivePacks(promptPacks, 'post_user')) {
    pushItem(items, {
      role: pack.role,
      content: pack.content,
      source: 'pack_post_user',
      sourceBadge: 'Pack',
      sourceName: pack.name,
      placementLabel: 'Post User',
    });
  }

  const orderedPrompts: RolePrompt[] = items.map(({ role, content }) => ({ role, content }));
  const totalChars = items.reduce((sum, item) => sum + item.charCount, 0);
  const estimatedTokens = items.reduce((sum, item) => sum + item.estimatedTokens, 0);

  return {
    orderedPrompts,
    items,
    totalChars,
    estimatedTokens,
  };
}
