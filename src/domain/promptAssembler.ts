import type {
  AssembledPromptItem,
  AssembledPromptResult,
  AuthoringBlueprint,
  ImageAttachmentMeta,
  PresetLensProfile,
  PresetSnapshot,
  PromptPack,
  PromptPlacement,
  ReferenceDocAttachment,
  RolePrompt,
  WorkbenchMessage,
} from '@/types';
import { classifyPresetPrompts } from './presetLens';
import { compressHistoricalPatchBlocks } from './protocolParser';

export const DEFAULT_RETAIN_RECENT_READ_TURNS = 4;
const IMAGE_ONLY_FALLBACK_TEXT = '请查看我附加的图片。';

/** Phase 7C (§5.2): Strict per-turn image anchor bound to a single originating user message */
export interface ActiveTurnImageAnchorSpec {
  targetUserMessageId: string;
  /** Optional one-time random anchor token (omitted in preview; strictly appended post-S3 for outgoing requests) */
  anchorToken?: string;
  imagesMeta: readonly ImageAttachmentMeta[];
  estimatedImageTokens: number;
  /** True when targeting Slot 7a current unsent user turn; false when targeting an existing Slot 5 history user message */
  targetsCurrentUserInput?: boolean;
}

export interface AssemblePromptInput {
  presetSnapshot: PresetSnapshot | null | undefined;
  lensProfile: PresetLensProfile | null | undefined;
  promptPacks: readonly PromptPack[];
  threadHistory: readonly WorkbenchMessage[];
  currentUserInput?: string;
  /** Phase 5A: pending reference documents attached to the current unsent user input */
  currentAttachments?: readonly ReferenceDocAttachment[];
  /** Phase 7A: TaskProfile system instruction injected into Slot 2 (Before History) as workbench-owned text */
  profileSystemPrompt?: string;
  /** Phase 7A: Display name for the Slot 2 TaskProfile segment */
  profileSystemPromptName?: string;
  /** Phase 7A: When false (`protocolPolicy === 'none'`), suppresses protocol guide, folded `<cw_read>` hints, and `<cw_patch>` history compression */
  protocolEnabled?: boolean;
  /** Slot 3: static built-in read/patch protocol guide (placed BEFORE Slot 4 for Prefix Cache hit) */
  protocolGuide?: string;
  /** Slot 4a: optional Confirmed Scratchpad consensus block */
  confirmedScratchpad?: string;
  /** Slot 4b: resident read-only card catalog text (injected only when bound) */
  residentCardCatalog?: string;
  /** Slot 6a: optional thread-mounted Authoring Blueprint (injected before after_history packs) */
  activeBlueprint?: Pick<AuthoringBlueprint, 'name' | 'content'> | null;
  /** Root user message ID of the currently running read continuation chain */
  activeReadChainRootId?: string;
  /**
   * Phase 5A: Number of recent user turns whose `<cw_read>` bodies stay expanded by default.
   * `null` / `Infinity` retains all non-manually-folded `<cw_read>` bodies; `0` folds all non-active ones.
   * Defaults to `4` (never silently folding the immediately previous turn).
   */
  retainRecentReadTurns?: number | null;
  /** Phase 5A: Message ID whose raw `<cw_patch>` should NOT be compressed (used during one-click continue) */
  preservePatchMessageId?: string;
  /** Phase 6A: Non-destructive send-time override folding all non-active `<cw_read>` results */
  forceFoldReadResults?: boolean;
  /** Phase 6A: Non-destructive send-time override folding all historical & current reference attachments */
  forceFoldAttachments?: boolean;
  /** Phase 6A: Non-destructive send-time override keeping only the most recent N user turns of history */
  recentTurnsLimit?: number | null;
  /** Phase 7C: Single-turn multimodal image anchor strictly tied to `turnRootUserMessageId` */
  activeTurnImageAnchor?: ActiveTurnImageAnchorSpec | null;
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
 * Formats a user message with its optional local reference document attachments.
 */
export function formatMessageWithAttachments(
  baseText: string,
  attachments?: readonly ReferenceDocAttachment[],
  turnNumber?: number,
  forceFoldAll = false,
  protocolEnabled = true,
): string {
  if (!Array.isArray(attachments) || attachments.length === 0) {
    return baseText;
  }
  const blocks: string[] = [];
  if (baseText.trim().length > 0) {
    blocks.push(baseText);
  }
  const turnCue = typeof turnNumber === 'number' && turnNumber >= 1 ? ` · 第 ${turnNumber} 轮` : '';
  for (const att of attachments) {
    if (!att || typeof att.content !== 'string') continue;
    const encLabel = att.encoding ? `, ${att.encoding}` : '';
    if (att.collapsed || forceFoldAll) {
      blocks.push(
        protocolEnabled
          ? `[参考文档附件已折叠${turnCue}: ${att.fileName} (${att.charCount} 字${encLabel})；如需全文请展开附件或调 <cw_read> target="archived_history"${turnCue ? ` turnRange:[${turnNumber},${turnNumber}]` : ''} 回查]`
          : `[参考文档附件已折叠${turnCue}: ${att.fileName} (${att.charCount} 字${encLabel})；如需全文请展开附件]`,
      );
    } else {
      blocks.push(
        `[参考文档附件: ${att.fileName} (${att.charCount} 字${encLabel})]\n${att.content}\n[/参考文档附件]`,
      );
    }
  }
  return blocks.join('\n\n');
}

/**
 * Computes the message index cutoff for retaining recent `<cw_read>` turns.
 * Any `read_result` at index >= cutoff stays expanded by default unless manually folded.
 */
export function computeReadRetentionCutoffIndex(
  threadHistory: readonly WorkbenchMessage[],
  retainRecentReadTurns: number | null | undefined,
): number {
  if (retainRecentReadTurns === null || retainRecentReadTurns === Infinity) {
    return 0;
  }
  const keepTurns =
    typeof retainRecentReadTurns === 'number' && Number.isFinite(retainRecentReadTurns)
      ? Math.max(0, Math.floor(retainRecentReadTurns))
      : DEFAULT_RETAIN_RECENT_READ_TURNS;

  if (keepTurns === 0) {
    return threadHistory.length;
  }

  const userTurnIndices: number[] = [];
  for (let i = 0; i < threadHistory.length; i++) {
    const m = threadHistory[i];
    if (m && m.role === 'user' && m.kind !== 'read_result') {
      userTurnIndices.push(i);
    }
  }

  if (userTurnIndices.length <= keepTurns) {
    return 0;
  }
  return userTurnIndices[userTurnIndices.length - keepTurns];
}

/**
 * Determines whether a specific `read_result` message at `index` is currently folded in prompt context.
 * Shared by `assembleOrderedPrompts` and `MessageItem.vue` for 100% UI/prompt parity.
 */
export function isReadResultFoldedInContext(
  threadHistory: readonly WorkbenchMessage[],
  index: number,
  options: {
    activeReadChainRootId?: string;
    retainRecentReadTurns?: number | null;
  } = {},
): boolean {
  const msg = threadHistory[index];
  if (!msg || msg.kind !== 'read_result') return false;

  const inActiveChain =
    Boolean(options.activeReadChainRootId) &&
    msg.readTurnRootId === options.activeReadChainRootId;
  if (inActiveChain) return false;

  // Explicit user toggle overrides automatic window
  if (msg.collapsedInContext === true) return true;
  if (msg.collapsedInContext === false) return false;

  const cutoff = computeReadRetentionCutoffIndex(threadHistory, options.retainRecentReadTurns);
  return index < cutoff;
}

/**
 * Deterministically assembles ordered Chat Completion messages in strict 7-layer ascending volatility
 * order (Phase 5A §2.1) to maximize API Prefix Cache hit rate:
 *
 * - Slot 1: Preset Pre-History Prompts
 * - Slot 2: `before_history` Prompt Packs (sorted by `order` asc)
 * - Slot 3: Static Built-in Protocol Guide (moved BEFORE Slot 4 to lock Prefix Cache on Slots 1+2+3)
 * - Slot 4: Dynamic Workspace Anchor — Confirmed Scratchpad (optional) + Resident Card Catalog
 * - Slot 5: Completed Thread History (retaining recent `<cw_read>` turns + manual fold/expand + reference doc attachments)
 * - Slot 6: Task & Experience Layer — Active Authoring Blueprint + `after_history` Prompt Packs
 * - Slot 7: Tail Control — Current User Input (+ attachments) → Preset Post-History/in_chat → `post_user` Prompt Packs
 */
export function assembleOrderedPrompts(input: AssemblePromptInput): AssembledPromptResult {
  const {
    presetSnapshot,
    lensProfile,
    promptPacks,
    threadHistory,
    currentUserInput = '',
    currentAttachments,
    profileSystemPrompt,
    profileSystemPromptName,
    protocolEnabled = true,
    protocolGuide,
    confirmedScratchpad,
    residentCardCatalog,
    activeBlueprint,
    activeReadChainRootId,
    retainRecentReadTurns = DEFAULT_RETAIN_RECENT_READ_TURNS,
    preservePatchMessageId,
    forceFoldReadResults = false,
    forceFoldAttachments = false,
    recentTurnsLimit = null,
    activeTurnImageAnchor = null,
  } = input;

  const items: AssembledPromptItem[] = [];
  const selectedIds = new Set<string>(lensProfile?.selectedPromptIds ?? []);
  const classifiedPreset = classifyPresetPrompts(presetSnapshot);

  // Slot 1: Preset Pre-History Prompts
  for (const entry of classifiedPreset.preHistory) {
    if (!selectedIds.has(entry.id)) continue;
    if (entry.content.trim().length === 0) continue;
    pushItem(items, {
      role: entry.role,
      content: entry.content,
      source: 'preset_pre',
      segmentOrigin: 'preset',
      presetEntryId: entry.id,
      sourceBadge: 'Preset',
      sourceName: entry.name,
      placementLabel: entry.placementLabel,
    });
  }

  // Slot 2a: TaskProfile System Instruction (workbench-owned segment before history for prefix stability)
  if (typeof profileSystemPrompt === 'string' && profileSystemPrompt.trim().length > 0) {
    pushItem(items, {
      role: 'system',
      content: profileSystemPrompt,
      source: 'profile_system',
      segmentOrigin: 'protocol',
      sourceBadge: 'Profile',
      sourceName: profileSystemPromptName?.trim() || '模式系统指令',
      placementLabel: 'Slot 2 · Task Profile',
    });
  }

  // Slot 2b: `before_history` Prompt Packs
  for (const pack of getSortedActivePacks(promptPacks, 'before_history')) {
    pushItem(items, {
      role: pack.role,
      content: pack.content,
      source: 'pack_before_history',
      segmentOrigin: 'pack',
      sourceBadge: 'Pack',
      sourceName: pack.name,
      placementLabel: 'Slot 2 · Before History',
    });
  }

  // Slot 3: Static Built-in Protocol Guide (locked before dynamic Slot 4 for Prefix Cache!)
  if (protocolEnabled && typeof protocolGuide === 'string' && protocolGuide.trim().length > 0) {
    pushItem(items, {
      role: 'system',
      content: protocolGuide,
      source: 'protocol_guide',
      segmentOrigin: 'protocol',
      sourceBadge: 'Protocol',
      sourceName: '工作台读写协议与手册目录',
      placementLabel: 'Slot 3 · Static Protocol',
    });
  }

  // Slot 4a: Optional Confirmed Scratchpad
  if (typeof confirmedScratchpad === 'string' && confirmedScratchpad.trim().length > 0) {
    pushItem(items, {
      role: 'system',
      content: confirmedScratchpad,
      source: 'confirmed_scratchpad',
      segmentOrigin: 'protocol',
      sourceBadge: 'Scratchpad',
      sourceName: '草稿本 · 已拍板共识 (Confirmed)',
      placementLabel: 'Slot 4 · Confirmed',
    });
  }

  // Slot 4b: Resident Card Catalog (card-bound threads only)
  if (typeof residentCardCatalog === 'string' && residentCardCatalog.trim().length > 0) {
    pushItem(items, {
      role: 'system',
      content: residentCardCatalog,
      source: 'card_catalog',
      segmentOrigin: 'card_catalog',
      sourceBadge: 'Card',
      sourceName: '绑定角色卡常驻目录',
      placementLabel: 'Slot 4 · Card Catalog',
    });
  }

  // Slot 5: Thread History (completed non-empty messages only)
  const retentionCutoff = computeReadRetentionCutoffIndex(threadHistory, retainRecentReadTurns);
  const recentTurnStartIndex =
    typeof recentTurnsLimit === 'number' && Number.isFinite(recentTurnsLimit)
      ? computeReadRetentionCutoffIndex(threadHistory, Math.max(0, Math.floor(recentTurnsLimit)))
      : 0;
  let turnCounter = 0;

  const hasCurrentTurnImages = Boolean(
    activeTurnImageAnchor &&
      activeTurnImageAnchor.targetsCurrentUserInput &&
      activeTurnImageAnchor.imagesMeta.length > 0,
  );
  const rawEffectiveUserTurn = formatMessageWithAttachments(
    currentUserInput,
    currentAttachments,
    undefined,
    forceFoldAttachments,
    protocolEnabled,
  );
  const effectiveUserTurn =
    rawEffectiveUserTurn.trim().length > 0
      ? rawEffectiveUserTurn
      : hasCurrentTurnImages
        ? IMAGE_ONLY_FALLBACK_TEXT
        : '';
  const hasCurrentUserTurn = effectiveUserTurn.trim().length > 0;

  const pendingHistoryItems: Array<Omit<AssembledPromptItem, 'charCount' | 'estimatedTokens'>> = [];

  threadHistory.forEach((msg, index) => {
    if (!msg || typeof msg.content !== 'string') return;
    if (msg.status === 'error' || msg.status === 'streaming') return;
    if (msg.role === 'user' && msg.kind !== 'read_result') {
      turnCounter++;
    } else if (turnCounter === 0) {
      turnCounter = 1;
    }

    const isProtectedImageRoot = Boolean(
      activeTurnImageAnchor &&
        !activeTurnImageAnchor.targetsCurrentUserInput &&
        activeTurnImageAnchor.imagesMeta.length > 0 &&
        msg.role === 'user' &&
        msg.kind !== 'read_result' &&
        msg.id === activeTurnImageAnchor.targetUserMessageId,
    );
    const isProtectedPatchTarget = Boolean(
      preservePatchMessageId && msg.id === preservePatchMessageId,
    );
    const isActiveReadChainMsg = Boolean(
      msg.kind === 'read_result' &&
        activeReadChainRootId &&
        msg.readTurnRootId === activeReadChainRootId,
    );

    // Phase 7C (§5.1): Overflow pruning (`recentTurnsLimit`, including `0`) MUST NEVER drop
    // the active image turn's originating user message, active read chain, or continue target!
    if (
      index < recentTurnStartIndex &&
      !isProtectedImageRoot &&
      !isProtectedPatchTarget &&
      !isActiveReadChainMsg
    ) {
      return;
    }

    const hasAttachments = Array.isArray(msg.attachments) && msg.attachments.length > 0;
    if (msg.content.trim().length === 0 && !hasAttachments && !isProtectedImageRoot) return;

    let effectiveContent = msg.content || (isProtectedImageRoot ? IMAGE_ONLY_FALLBACK_TEXT : '');
    let sourceName = `消息 #${index + 1}`;
    let segmentOrigin: AssembledPromptItem['segmentOrigin'] = 'history';
    let rawHistoryText: string | undefined;
    let historyAttachments: readonly ReferenceDocAttachment[] | undefined;
    let historyTurnNumber: number | undefined;

    if (msg.kind === 'read_result') {
      segmentOrigin = 'read_result';
      const inActiveChain =
        Boolean(activeReadChainRootId) &&
        msg.readTurnRootId === activeReadChainRootId;
      const shouldFold =
        !inActiveChain &&
        (forceFoldReadResults ||
          msg.collapsedInContext === true ||
          (msg.collapsedInContext !== false && index < retentionCutoff));

      if (shouldFold) {
        effectiveContent = protocolEnabled
          ? `[历史按需查阅已折叠 · 第 ${turnCounter} 轮：${msg.readSummary || '曾查阅绑定资产正文'}；如需回查可展开消息或调 <cw_read> target="archived_history" turnRange:[${turnCounter},${turnCounter}] / 重新查阅]`
          : `[历史按需查阅已折叠 · 第 ${turnCounter} 轮：${msg.readSummary || '曾查阅历史只读数据'}；如需回查可展开消息]`;
        sourceName = `查阅记录(已折叠) #${index + 1}`;
      } else {
        sourceName = inActiveChain
          ? `查阅回填(本轮) #${index + 1}`
          : `查阅回填(保留) #${index + 1}`;
      }
    } else if (msg.role === 'assistant') {
      effectiveContent =
        !protocolEnabled || (preservePatchMessageId && msg.id === preservePatchMessageId)
          ? msg.content
          : compressHistoricalPatchBlocks(msg.content, msg.patchSummary);
    } else if (msg.role === 'user' && hasAttachments) {
      rawHistoryText = msg.content;
      historyAttachments = forceFoldAttachments
        ? msg.attachments!.map((att) => ({ ...att, collapsed: true }))
        : msg.attachments;
      historyTurnNumber = turnCounter;
      effectiveContent = formatMessageWithAttachments(
        msg.content,
        msg.attachments,
        turnCounter,
        forceFoldAttachments,
        protocolEnabled,
      );
      if (msg.content.trim().length === 0) {
        segmentOrigin = 'attachment';
      }
    }

    pendingHistoryItems.push({
      role: msg.role,
      content: effectiveContent,
      source: 'history',
      segmentOrigin,
      messageId: msg.id,
      ...(rawHistoryText !== undefined ? { rawHistoryText } : {}),
      ...(historyAttachments ? { historyAttachments } : {}),
      ...(historyTurnNumber !== undefined ? { historyTurnNumber } : {}),
      ...(isProtectedImageRoot && activeTurnImageAnchor
        ? {
            attachedImagesMeta: activeTurnImageAnchor.imagesMeta.map((m) => ({ ...m })),
            ...(activeTurnImageAnchor.anchorToken
              ? { imageAnchorToken: activeTurnImageAnchor.anchorToken }
              : {}),
          }
        : {}),
      sourceBadge: 'History',
      sourceName,
      placementLabel: 'Slot 5 · History',
    });
  });

  // Compute SillyTavern-aligned reverse depth for regular chat history items (excluding read_result).
  const regularHistoryIndices: number[] = [];
  pendingHistoryItems.forEach((item, idx) => {
    if (item.segmentOrigin === 'history') {
      regularHistoryIndices.push(idx);
    }
  });
  const regularCount = regularHistoryIndices.length;
  regularHistoryIndices.forEach((itemIdx, pos) => {
    const depthOffset = hasCurrentUserTurn ? 1 : 0;
    pendingHistoryItems[itemIdx].historyDepth = regularCount - 1 - pos + depthOffset;
  });

  for (const item of pendingHistoryItems) {
    pushItem(items, item);
  }

  // Slot 6a: Active Authoring Blueprint (thread-mounted)
  if (activeBlueprint && typeof activeBlueprint.content === 'string' && activeBlueprint.content.trim().length > 0) {
    pushItem(items, {
      role: 'system',
      content: `[当前挂载制卡经验配方 — ${activeBlueprint.name}]\n${activeBlueprint.content}`,
      source: 'blueprint',
      segmentOrigin: 'protocol',
      sourceBadge: 'Blueprint',
      sourceName: activeBlueprint.name,
      placementLabel: 'Slot 6 · Blueprint',
    });
  }

  // Slot 6b: `after_history` Prompt Packs
  for (const pack of getSortedActivePacks(promptPacks, 'after_history')) {
    pushItem(items, {
      role: pack.role,
      content: pack.content,
      source: 'pack_after_history',
      segmentOrigin: 'pack',
      sourceBadge: 'Pack',
      sourceName: pack.name,
      placementLabel: 'Slot 6 · After History',
    });
  }

  // Slot 7a: Current User Input (+ pending reference attachments + optional single-turn images)
  if (hasCurrentUserTurn) {
    const onlyAttachments =
      currentUserInput.trim().length === 0 &&
      !hasCurrentTurnImages &&
      Array.isArray(currentAttachments) &&
      currentAttachments.length > 0;
    pushItem(items, {
      role: 'user',
      content: effectiveUserTurn,
      source: 'user_input',
      segmentOrigin: onlyAttachments ? 'attachment' : 'user_input',
      ...(hasCurrentTurnImages && activeTurnImageAnchor
        ? {
            messageId: activeTurnImageAnchor.targetUserMessageId,
            attachedImagesMeta: activeTurnImageAnchor.imagesMeta.map((m) => ({ ...m })),
            ...(activeTurnImageAnchor.anchorToken
              ? { imageAnchorToken: activeTurnImageAnchor.anchorToken }
              : {}),
          }
        : {}),
      sourceBadge: 'User',
      sourceName: hasCurrentTurnImages ? '当前用户输入（含附图）' : '当前用户输入',
      placementLabel: 'Slot 7 · Current Turn',
    });
  }

  // Slot 7b: Preset Post-History / Tail Prompts
  for (const entry of classifiedPreset.postHistory) {
    if (!selectedIds.has(entry.id)) continue;
    if (entry.content.trim().length === 0) continue;
    pushItem(items, {
      role: entry.role,
      content: entry.content,
      source: 'preset_post',
      segmentOrigin: 'preset',
      presetEntryId: entry.id,
      sourceBadge: 'Preset',
      sourceName: entry.name,
      placementLabel: entry.placementLabel,
    });
  }

  // Slot 7c: `post_user` Prompt Packs
  for (const pack of getSortedActivePacks(promptPacks, 'post_user')) {
    pushItem(items, {
      role: pack.role,
      content: pack.content,
      source: 'pack_post_user',
      segmentOrigin: 'pack',
      sourceBadge: 'Pack',
      sourceName: pack.name,
      placementLabel: 'Slot 7 · Post User',
    });
  }

  const orderedPrompts: RolePrompt[] = items.map(({ role, content }) => ({ role, content }));
  const totalChars = items.reduce((sum, item) => sum + item.charCount, 0);
  const hasAnchoredItem = items.some((item) => (item.attachedImagesMeta?.length ?? 0) > 0);
  const imageTokens =
    hasAnchoredItem &&
    activeTurnImageAnchor &&
    Number.isFinite(activeTurnImageAnchor.estimatedImageTokens) &&
    activeTurnImageAnchor.estimatedImageTokens > 0
      ? Math.round(activeTurnImageAnchor.estimatedImageTokens)
      : 0;
  const estimatedTokens =
    items.reduce((sum, item) => sum + item.estimatedTokens, 0) + imageTokens;

  return {
    orderedPrompts,
    items,
    totalChars,
    estimatedTokens,
  };
}
