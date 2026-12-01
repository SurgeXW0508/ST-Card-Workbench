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
import { compressHistoricalPatchBlocks } from './protocolParser';

export interface AssemblePromptInput {
  presetSnapshot: PresetSnapshot | null | undefined;
  lensProfile: PresetLensProfile | null | undefined;
  promptPacks: readonly PromptPack[];
  threadHistory: readonly WorkbenchMessage[];
  currentUserInput?: string;
  /** Phase 2: resident read-only card catalog text (injected only when bound) */
  residentCardCatalog?: string;
  /** Phase 2: built-in read/patch protocol guide (injected only when bound) */
  protocolGuide?: string;
  /** Phase 2: root user message ID of the currently running read continuation chain */
  activeReadChainRootId?: string;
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
 * 3. Resident Card Catalog & Protocol Guide (when active thread is bound to a card)
 * 4. Completed Thread History messages (compressing historical `read_result` and `<cw_patch>` blocks)
 * 5. `after_history` Prompt Packs (sorted by `order` asc)
 * 6. Current User Input (when non-empty)
 * 7. Preset Post-History / Tail Prompts (`after chatHistory` + `in_chat` sorted by depth desc, order asc)
 * 8. `post_user` Prompt Packs (sorted by `order` asc)
 */
export function assembleOrderedPrompts(input: AssemblePromptInput): AssembledPromptResult {
  const {
    presetSnapshot,
    lensProfile,
    promptPacks,
    threadHistory,
    currentUserInput = '',
    residentCardCatalog,
    protocolGuide,
    activeReadChainRootId,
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

  // 2.5 Resident Card Catalog & Built-in Protocol Guide (card-bound threads only)
  if (typeof residentCardCatalog === 'string' && residentCardCatalog.trim().length > 0) {
    pushItem(items, {
      role: 'system',
      content: residentCardCatalog,
      source: 'card_catalog',
      sourceBadge: 'Card',
      sourceName: '绑定角色卡常驻目录',
      placementLabel: 'Card Catalog',
    });
  }

  if (typeof protocolGuide === 'string' && protocolGuide.trim().length > 0) {
    pushItem(items, {
      role: 'system',
      content: protocolGuide,
      source: 'protocol_guide',
      sourceBadge: 'Protocol',
      sourceName: '工作台读写协议说明',
      placementLabel: 'Protocol Guide',
    });
  }

  // 3. Thread History (completed non-empty messages only, with Phase 2 history compression)
  threadHistory.forEach((msg, index) => {
    if (!msg || typeof msg.content !== 'string') return;
    if (msg.status === 'error' || msg.status === 'streaming') return;
    if (msg.content.trim().length === 0) return;

    let effectiveContent = msg.content;
    let sourceName = `消息 #${index + 1}`;

    if (msg.kind === 'read_result') {
      const inActiveChain =
        Boolean(activeReadChainRootId) &&
        msg.readTurnRootId === activeReadChainRootId;
      if (!inActiveChain) {
        effectiveContent = `[历史按需查阅已折叠：${msg.readSummary || '曾查阅绑定角色卡正文'}；如需最新内容请重新发起 <cw_read>]`;
        sourceName = `查阅记录(已折叠) #${index + 1}`;
      } else {
        sourceName = `查阅回填(本轮) #${index + 1}`;
      }
    } else if (msg.role === 'assistant') {
      effectiveContent = compressHistoricalPatchBlocks(msg.content, msg.patchSummary);
    }

    pushItem(items, {
      role: msg.role,
      content: effectiveContent,
      source: 'history',
      sourceBadge: 'History',
      sourceName,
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
