import type {
  AuthoringMode,
  BoundAssetState,
  ChatCompletionPayload,
  RolePrompt,
  StagingDiffItem,
  StandaloneWorldbookState,
  StopStringPolicy,
  ThreadDocument,
  ThreadsIndexDocument,
  WorkbenchMessage,
} from '@/types';
import { deepClone } from '@/domain/diffEngine';
import { generateSafeId } from '@/domain/fingerprint';
import {
  executeReadRequests,
  parseAssistantProtocolContent,
  type CwReadRequest,
} from '@/domain/protocolParser';
import { BUILTIN_CARD_PROFILE_ID } from '@/domain/taskProfiles';
import {
  scanExecutableProtocolBlocks,
  type ResponseEnvelopeOptions,
  type TextRange,
} from '@/domain/responseEnvelope';
import {
  ChatCompletionChannel,
  defaultChatCompletionChannel,
  isMultimodalPrefill400Error,
  isPreDispatchAbortError,
  type ChannelImageHydrationRequest,
} from './chatCompletionChannel';
import {
  backfillPendingDiffTargetAvatar,
  getThreadFileName,
  normalizeAuthoringMode,
  normalizeCardBinding,
  normalizeCompatLevel,
  normalizeStagingDiff,
  normalizeThreadMessages,
  PersistenceQueue,
  THREADS_INDEX_FILE_NAME,
  type WorkbenchStorageProvider,
} from './storage';

export const DEFAULT_MAX_READ_HOPS = 2;

export interface BoundGenerationTarget {
  /** Originating thread document locked for the entire run */
  thread: ThreadDocument;
  /** Originating storage instance locked for the entire run */
  storage: WorkbenchStorageProvider;
  /** Originating persistence queue bound to `storage` */
  persistenceQueue: PersistenceQueue;
  /** Updates the originating storage's index summary for this thread without altering activeThreadId */
  buildBoundIndexSnapshot: (thread: ThreadDocument) => ThreadsIndexDocument;
}

export interface HopPromptBuildResult {
  orderedPrompts: readonly RolePrompt[];
  overLimit?: boolean;
  measuredTokens?: number;
  inputBudget?: number | null;
  /** Optional per-hop hooks override (e.g. fresh sentinel map for hop N) */
  beforeBuildPayload?: (messages: RolePrompt[], signal: AbortSignal) => Promise<RolePrompt[]>;
  beforeSendPayload?: (
    payload: ChatCompletionPayload,
    signal: AbortSignal,
  ) => Promise<ChatCompletionPayload>;
  /** Phase 7C: Per-hop post-hook Fail-Closed multimodal hydration anchored to `turnRootUserMessageId` */
  imageHydration?: ChannelImageHydrationRequest;
  onBeforeNetworkDispatch?: (sanitizedFinalPrompts: RolePrompt[]) => void;
}

export type HopPromptBuilderOutput =
  | readonly RolePrompt[]
  | HopPromptBuildResult
  | Promise<readonly RolePrompt[] | HopPromptBuildResult>;

export interface ProtocolContinuationConfig {
  /** Bound card asset snapshot locked for this generation chain (`null` on unbound threads for manual/archived_history reads) */
  boundAsset: BoundAssetState | null;
  /** Authoring mode locked when this turn started */
  authoringMode: AuthoringMode;
  /** Root user message ID owning this turn's read continuation chain */
  turnRootUserMessageId: string;
  /** Max automatic <cw_read> continuation hops (defaults to 2) */
  maxReadHops?: number;
  /** Max characters per <cw_read> hop payload */
  maxReadChars?: number;
  /** Phase 5A: when true, disables soft truncation on <cw_read> while preserving nonce boundary */
  unlimitedRead?: boolean;
  /** Phase 5A: user custom overrides for built-in manuals */
  manualOverrides?: Readonly<Record<string, string>> | null;
  /** Re-assembles ordered prompts for continuation hops 1..N (sync or async with context limit check) */
  buildHopPrompts: (
    historyBeforePlaceholder: readonly WorkbenchMessage[],
    activeReadChainRootId: string,
  ) => HopPromptBuilderOutput;
  /** Optional hook fired whenever validated <cw_patch> items enter the thread's Staging Diff queue */
  onDiffItemsStaged?: (threadId: string, items: StagingDiffItem[]) => void;
  /** Optional session-scoped set of manually unlocked protected large card script IDs */
  getUnlockedScriptIds?: () => ReadonlySet<string>;
  /** Phase 7 (§3.1–3.2): locked response envelope options for raw-coordinate protocol & continuation scanning */
  envelopeOptions?: ResponseEnvelopeOptions;
  /** Phase 7A: active profile ID locked when this turn started */
  profileId?: string;
  /** Phase 7B: standalone worldbook name locked when this turn started */
  standaloneWorldbookName?: string | null;
  /** Phase 7B: standalone worldbook snapshot locked when this turn started */
  standaloneWorldbook?: StandaloneWorldbookState | null;
  /** Phase 7A: when false (`protocolPolicy === 'none'`), skips protocol scanning while still preserving continuationScope */
  protocolEnabled?: boolean;
  /** Phase 7A: unified read target whitelist */
  allowedReadTargets?: ReadonlySet<CwReadRequest['target']>;
  /** Phase 7A: unified patch capability gates */
  canStageCardPatches?: boolean;
  canStageWorldbookPatches?: boolean;
}

export interface SendRunParams {
  target: BoundGenerationTarget;
  userMessage: WorkbenchMessage;
  assistantMessage: WorkbenchMessage;
  orderedPrompts: readonly RolePrompt[];
  protocol?: ProtocolContinuationConfig;
  /** Phase 7A (§2.2): decoupled continuation scope key even when protocol is disabled (`none`) */
  continuationScopeKey?: string;
  /** Phase 5A: optional workbench-only `max_tokens` payload override */
  maxTokensOverride?: number | null;
  /** Phase 6A: stop string policy */
  stopStringPolicy?: StopStringPolicy;
  /** Phase 6B: optional hook callbacks for hop 0 */
  beforeBuildPayload?: (messages: RolePrompt[], signal: AbortSignal) => Promise<RolePrompt[]>;
  beforeSendPayload?: (
    payload: ChatCompletionPayload,
    signal: AbortSignal,
  ) => Promise<ChatCompletionPayload>;
  /** Phase 7C: Post-hook Fail-Closed multimodal hydration for hop 0 */
  imageHydration?: ChannelImageHydrationRequest;
  onBeforeNetworkDispatch?: (sanitizedFinalPrompts: RolePrompt[]) => void;
  /** Phase 7C: Called when hop 0 aborts pre-dispatch (0 network calls) or hits multimodal+prefill 400 and rolls back the pushed turn */
  onSendRolledBack?: (err: Error) => void;
}

export interface RegenerateRunParams {
  target: BoundGenerationTarget;
  assistantMessage: WorkbenchMessage;
  orderedPrompts: readonly RolePrompt[];
  protocol?: ProtocolContinuationConfig;
  /** Phase 7A (§2.2): decoupled continuation scope key even when protocol is disabled (`none`) */
  continuationScopeKey?: string;
  /** Explicit message range `[startIndex, endIndex)` for whole-chain lossless regenerate */
  chainRange?: { startIndex: number; endIndex: number };
  /** Phase 5A: optional workbench-only `max_tokens` payload override */
  maxTokensOverride?: number | null;
  /** Phase 6A: stop string policy */
  stopStringPolicy?: StopStringPolicy;
  /** Phase 6B: optional hook callbacks for hop 0 */
  beforeBuildPayload?: (messages: RolePrompt[], signal: AbortSignal) => Promise<RolePrompt[]>;
  beforeSendPayload?: (
    payload: ChatCompletionPayload,
    signal: AbortSignal,
  ) => Promise<ChatCompletionPayload>;
  /** Phase 7C: Post-hook Fail-Closed multimodal hydration for hop 0 */
  imageHydration?: ChannelImageHydrationRequest;
  onBeforeNetworkDispatch?: (sanitizedFinalPrompts: RolePrompt[]) => void;
  onPreDispatchError?: (err: Error) => void;
}

export interface ContinueRunParams {
  target: BoundGenerationTarget;
  assistantMessage: WorkbenchMessage;
  orderedPrompts: readonly RolePrompt[];
  protocol?: ProtocolContinuationConfig;
  /** Phase 7A (§2.2): decoupled continuation scope key even when protocol is disabled (`none`) */
  continuationScopeKey?: string;
  /** Phase 5A: optional workbench-only `max_tokens` payload override */
  maxTokensOverride?: number | null;
  /** Phase 6A: stop string policy */
  stopStringPolicy?: StopStringPolicy;
  /** Phase 6B: optional hook callbacks for hop 0 */
  beforeBuildPayload?: (messages: RolePrompt[], signal: AbortSignal) => Promise<RolePrompt[]>;
  beforeSendPayload?: (
    payload: ChatCompletionPayload,
    signal: AbortSignal,
  ) => Promise<ChatCompletionPayload>;
  /** Phase 7C: Post-hook Fail-Closed multimodal hydration for hop 0 */
  imageHydration?: ChannelImageHydrationRequest;
  onBeforeNetworkDispatch?: (sanitizedFinalPrompts: RolePrompt[]) => void;
  onPreDispatchError?: (err: Error) => void;
}

export function continuationScope(
  asset: Pick<BoundAssetState, 'avatar' | 'primaryWorldbookName'> | null,
  mode: AuthoringMode,
  profileId = BUILTIN_CARD_PROFILE_ID,
  standaloneWorldbookName?: string | null,
): string {
  const wbName = standaloneWorldbookName ?? asset?.primaryWorldbookName ?? null;
  return JSON.stringify([profileId || BUILTIN_CARD_PROFILE_ID, asset?.avatar ?? null, wbName, mode]);
}

function resolveRunContinuationScope(
  continuationScopeKey: string | undefined,
  protocol: ProtocolContinuationConfig | undefined,
): string | undefined {
  if (typeof continuationScopeKey === 'string' && continuationScopeKey) {
    return continuationScopeKey;
  }
  if (!protocol) return undefined;
  return continuationScope(
    protocol.boundAsset,
    protocol.authoringMode,
    protocol.profileId ?? BUILTIN_CARD_PROFILE_ID,
    protocol.standaloneWorldbookName,
  );
}

export interface GenerationRunState {
  isRunning: boolean;
  boundThreadId: string | null;
}

interface ActiveRunRecord {
  controller: AbortController;
  boundThreadId: string;
  settlement: Promise<void>;
}

interface ActiveRegenerateOverlay {
  threadId: string;
  startIndex: number;
  getInsertedCount: () => number;
  originalChain: WorkbenchMessage[];
  originalStagingDiff: StagingDiffItem[] | undefined;
  sideSaveTriggered: boolean;
}

/**
 * Lossless thread clone for disk persistence:
 * preserves ALL Phase 1 & Phase 2 optional fields (`boundCard`, `authoringMode`,
 * `stagingDiff`, and message `kind`/`readSummary`/`readTurnRootId`/`patchSummary`/`protocolNotice`).
 */
export function cloneThreadForPersistence(thread: ThreadDocument): ThreadDocument {
  const cloned: ThreadDocument = {
    schemaVersion: 1,
    id: thread.id,
    title: thread.title,
    updatedAt: thread.updatedAt,
    messages: normalizeThreadMessages(thread.messages),
  };

  const boundCard = normalizeCardBinding(thread.boundCard);
  if (boundCard !== undefined) cloned.boundCard = boundCard;

  const authoringMode = normalizeAuthoringMode(thread.authoringMode);
  if (authoringMode !== undefined) cloned.authoringMode = authoringMode;

  const stagingDiff = normalizeStagingDiff(thread.stagingDiff);
  if (stagingDiff !== undefined) {
    backfillPendingDiffTargetAvatar(stagingDiff, boundCard?.avatar);
    cloned.stagingDiff = stagingDiff;
  }

  if (thread.activeBlueprintId === null) {
    cloned.activeBlueprintId = null;
  } else if (typeof thread.activeBlueprintId === 'string' && thread.activeBlueprintId.trim()) {
    cloned.activeBlueprintId = thread.activeBlueprintId.trim();
  }

  const compatLevel = normalizeCompatLevel(thread.compatLevel);
  if (compatLevel !== undefined) {
    cloned.compatLevel = compatLevel;
  }

  if (typeof thread.profileId === 'string' && thread.profileId.trim()) {
    cloned.profileId = thread.profileId.trim();
  }

  if (thread.boundWorldbookName === null) {
    cloned.boundWorldbookName = null;
  } else if (typeof thread.boundWorldbookName === 'string' && thread.boundWorldbookName.trim()) {
    cloned.boundWorldbookName = thread.boundWorldbookName.trim();
  }

  return cloned;
}

function normalizeHopResult(raw: readonly RolePrompt[] | HopPromptBuildResult): HopPromptBuildResult {
  if (Array.isArray(raw)) {
    return { orderedPrompts: raw };
  }
  return raw as HopPromptBuildResult;
}

function appendNotice(existing: string | undefined, addition: string): string {
  const trimmed = addition.trim();
  if (!trimmed) return existing ?? '';
  if (!existing || !existing.trim()) return trimmed;
  return `${existing.trim()}\n${trimmed}`;
}

// A regenerated reply can reuse the assistant id. Retained work belongs to the old version.
export function detachMessageProposals(
  thread: ThreadDocument,
  replacedIds: ReadonlySet<string>,
  keepAll = false,
): void {
  if (!thread.stagingDiff) return;
  thread.stagingDiff = thread.stagingDiff.filter((item) => {
    if (!item.sourceMessageId || !replacedIds.has(item.sourceMessageId)) return true;
    if (!keepAll && item.status !== 'applied' && !item.userEdited &&
        !(item.op.kind === 'worldbook_add' && item.op.pendingBinding)) return false;
    delete item.sourceMessageId;
    delete item.localBlockKey;
    item.selected = false;
    return true;
  });
}

/**
 * Single-active-generation runner enforcing:
 * - At most ONE in-flight generation per workbench instance.
 * - Synchronous AbortController creation before the first await.
 * - Strict binding to originating `{ thread, storage, persistenceQueue }`.
 * - Immediate persistence on send before model response; memory-only stream updates; directed settlement write.
 * - Bounded `<= 2`-hop `<cw_read>` continuation loop & `<cw_patch>` staging strictly from final `content` (never `reasoning`).
 * - Whole-chain lossless regenerate with persistence isolation: side saves during regen NEVER write empty
 *   streaming placeholders to disk; abort/error restores full original chain & stagingDiff snapshot and reconciles disk state.
 * - Stop status determined strictly by local `controller.signal.aborted`.
 */
export class GenerationRunner {
  private readonly channel: ChatCompletionChannel;
  private activeRun: ActiveRunRecord | null = null;
  private activeRegenerate: ActiveRegenerateOverlay | null = null;
  private readonly listeners = new Set<(state: GenerationRunState) => void>();

  constructor(channel: ChatCompletionChannel = defaultChatCompletionChannel) {
    this.channel = channel;
  }

  /**
   * Produces a persistence-safe clone of `thread` (P1-6 + P2-1):
   * while a regeneration is in flight for `thread.id`, substitutes the full pre-regeneration
   * message chain and `originalStagingDiff` snapshot so concurrent side saves (e.g. thread rename)
   * NEVER flush an empty streaming placeholder or uncommitted mid-hop diff items to disk.
   */
  public cloneThreadSafeForPersistence(thread: ThreadDocument): ThreadDocument {
    const cloned = cloneThreadForPersistence(thread);
    const overlay = this.activeRegenerate;
    if (overlay && overlay.threadId === thread.id) {
      overlay.sideSaveTriggered = true;
      const restored = normalizeThreadMessages(overlay.originalChain);
      cloned.messages.splice(overlay.startIndex, overlay.getInsertedCount(), ...restored);
      if (overlay.originalStagingDiff !== undefined) {
        cloned.stagingDiff = deepClone(overlay.originalStagingDiff);
      } else {
        delete cloned.stagingDiff;
      }
    }
    return cloned;
  }

  public isRunning(): boolean {
    return this.activeRun !== null;
  }

  public getState(): GenerationRunState {
    return {
      isRunning: this.activeRun !== null,
      boundThreadId: this.activeRun?.boundThreadId ?? null,
    };
  }

  public subscribe(listener: (state: GenerationRunState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitState(): void {
    const snap = this.getState();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private persistBoundThreadAndIndex(target: BoundGenerationTarget): Promise<void> {
    const threadSnap = cloneThreadForPersistence(target.thread);
    const indexSnap = target.buildBoundIndexSnapshot(threadSnap);
    const threadFile = getThreadFileName(threadSnap.id);

    return Promise.all([
      target.persistenceQueue.enqueue(threadFile, threadSnap, { immediate: true }),
      target.persistenceQueue.enqueue(THREADS_INDEX_FILE_NAME, indexSnap, { immediate: true }),
    ]).then(() => undefined);
  }

  /**
   * Executes protocol post-processing on a settled assistant message's FINAL `content`
   * (never `reasoning`, never called on streaming chunks).
   * Returns follow-up read result if another continuation hop should run.
   */
  private processSettledAssistantProtocol(
    target: BoundGenerationTarget,
    assistantMessage: WorkbenchMessage,
    protocol: ProtocolContinuationConfig,
    hopCount: number,
    processedRawRanges?: ReadonlyArray<readonly [number, number]>,
  ): { nextReadMessage: WorkbenchMessage | null } {
    if (protocol.protocolEnabled === false) {
      return { nextReadMessage: null };
    }
    const parsed = parseAssistantProtocolContent(
      assistantMessage.content,
      protocol.authoringMode,
      protocol.boundAsset,
      assistantMessage.id,
      {
        processedRawRanges,
        envelopeOptions: protocol.envelopeOptions,
        protocolEnabled: protocol.protocolEnabled,
        allowedReadTargets: protocol.allowedReadTargets,
        canStageCardPatches: protocol.canStageCardPatches,
        canStageWorldbookPatches: protocol.canStageWorldbookPatches,
        standaloneWorldbook: protocol.standaloneWorldbook,
        unlockedScriptIds: protocol.getUnlockedScriptIds?.(),
      },
    );

    // 1. Handle <cw_patch>
    if (parsed.brainstormPatchBlocked) {
      assistantMessage.protocolNotice = appendNotice(
        assistantMessage.protocolNotice,
        '当前处于讨论模式，模型输出的 <cw_patch> 未入暂存区；切换到「改卡模式」后可整理为提案。',
      );
    } else if (parsed.stagedItems.length > 0) {
      if (!Array.isArray(target.thread.stagingDiff)) {
        target.thread.stagingDiff = [];
      }
      target.thread.stagingDiff.push(...parsed.stagedItems);
      const pending = target.thread.stagingDiff.filter(item =>
        item.sourceMessageId === assistantMessage.id && item.status !== 'applied');
      assistantMessage.patchSummary = '生成 ' + pending.length + ' 项待审改卡提案';
      protocol.onDiffItemsStaged?.(target.thread.id, parsed.stagedItems);
    }

    if (parsed.patchErrors.length > 0) {
      assistantMessage.protocolNotice = appendNotice(
        assistantMessage.protocolNotice,
        `改卡提案校验提示：\n- ${parsed.patchErrors.join('\n- ')}`,
      );
    }

    // 2. Handle <cw_read>
    if (!parsed.hasReadBlocks) {
      return { nextReadMessage: null };
    }

    if (parsed.readErrors.length > 0 && parsed.readRequests.length === 0) {
      assistantMessage.protocolNotice = appendNotice(
        assistantMessage.protocolNotice,
        `查阅协议解析失败：\n- ${parsed.readErrors.join('\n- ')}`,
      );
      return { nextReadMessage: null };
    }

    if (parsed.readErrors.length > 0) {
      assistantMessage.protocolNotice = appendNotice(
        assistantMessage.protocolNotice,
        `部分查阅请求无效：\n- ${parsed.readErrors.join('\n- ')}`,
      );
    }

    const maxHops = protocol.maxReadHops ?? DEFAULT_MAX_READ_HOPS;
    if (hopCount >= maxHops) {
      assistantMessage.protocolNotice = appendNotice(
        assistantMessage.protocolNotice,
        `已达到单轮自动续读上限（${maxHops} 轮），请继续追问或缩小查阅范围。`,
      );
      return { nextReadMessage: null };
    }

    const readOutcome = executeReadRequests(parsed.readRequests, protocol.boundAsset, {
      maxChars: protocol.maxReadChars,
      unlimited: protocol.unlimitedRead,
      manualOverrides: protocol.manualOverrides,
      threadMessages: target.thread.messages,
      standaloneWorldbook: protocol.standaloneWorldbook,
    });

    if (readOutcome.errors.length > 0) {
      assistantMessage.protocolNotice = appendNotice(
        assistantMessage.protocolNotice,
        `查阅提示：${readOutcome.errors.join('；')}`,
      );
    }

    if (!readOutcome.ok) {
      return { nextReadMessage: null };
    }

    // Tag assistant message as part of this turn's read chain
    assistantMessage.readTurnRootId = protocol.turnRootUserMessageId;

    const readMessage: WorkbenchMessage = {
      id: generateSafeId('read'),
      role: 'user',
      kind: 'read_result',
      content: readOutcome.content,
      readSummary: readOutcome.readSummary,
      readTurnRootId: protocol.turnRootUserMessageId,
      createdAt: Date.now(),
      status: 'done',
    };

    return { nextReadMessage: readMessage };
  }

  /**
   * Starts a send generation bound to `params.target`.
   * Synchronously creates AbortController and pushes messages before the first await.
   */
  public startSend(params: SendRunParams): Promise<void> {
    if (this.activeRun) {
      return Promise.reject(new Error('已有生成任务正在进行中'));
    }

    const {
      target,
      userMessage,
      assistantMessage,
      orderedPrompts,
      protocol,
      maxTokensOverride,
      stopStringPolicy,
      beforeBuildPayload,
      beforeSendPayload,
      imageHydration,
      onBeforeNetworkDispatch,
      onSendRolledBack,
    } = params;
    const controller = new AbortController();
    const previousUpdatedAt = target.thread.updatedAt;
    const insertedStartIndex = target.thread.messages.length;

    target.thread.messages.push(userMessage, assistantMessage);
    target.thread.updatedAt = Date.now();

    const settlement = (async () => {
      let persistedInitialTurn = false;
      let rolledBack = false;

      // Persist user message + assistant placeholder immediately on non-multimodal sends;
      // for multimodal turns, persist once post-hook Fail-Closed hydration passes right before `sendRequest`.
      if (!imageHydration) {
        await this.persistBoundThreadAndIndex(target);
        persistedInitialTurn = true;
      }

      let currentAssistant = assistantMessage;
      let currentPrompts: readonly RolePrompt[] = orderedPrompts;
      let currentBeforeBuild = beforeBuildPayload;
      let currentBeforeSend = beforeSendPayload;
      let currentImageHydration = imageHydration;
      let currentOnBeforeDispatch = onBeforeNetworkDispatch;
      let hopCount = 0;

      try {
        while (true) {
          const outcome = await this.channel.generate({
            orderedPrompts: currentPrompts,
            signal: controller.signal,
            maxTokensOverride,
            stopStringPolicy,
            beforeBuildPayload: currentBeforeBuild,
            beforeSendPayload: currentBeforeSend,
            imageHydration: currentImageHydration,
            onBeforeNetworkDispatch: (sanitized) => {
              currentOnBeforeDispatch?.(sanitized);
              if (!persistedInitialTurn) {
                persistedInitialTurn = true;
                void this.persistBoundThreadAndIndex(target);
              }
            },
            onProgress: ({ content, reasoning }) => {
              // Hot path: memory-only text updates; never run protocol parsing or fingerprinting here.
              if (content) {
                currentAssistant.content = content;
              }
              if (reasoning) {
                currentAssistant.reasoning = reasoning;
              }
            },
          });

          if (controller.signal.aborted || outcome.aborted) {
            currentAssistant.status = 'stopped';
            currentAssistant.errorMessage = undefined;
            currentAssistant.finishReason = undefined;
            currentAssistant.truncatedByLength = undefined;
            break;
          }

          currentAssistant.content = outcome.content;
          currentAssistant.reasoning = outcome.reasoning;
          currentAssistant.status = 'done';
          currentAssistant.errorMessage = undefined;
          currentAssistant.finishReason = outcome.finishReason;
          currentAssistant.truncatedByLength = outcome.truncatedByLength ? true : undefined;
          const settledScope = resolveRunContinuationScope(params.continuationScopeKey, protocol);
          if (settledScope) {
            currentAssistant.continuationScope = settledScope;
          }

          if (!protocol || protocol.protocolEnabled === false) {
            break;
          }

          const { nextReadMessage } = this.processSettledAssistantProtocol(
            target,
            currentAssistant,
            protocol,
            hopCount,
          );

          if (!nextReadMessage || controller.signal.aborted) {
            break;
          }

          // Phase 6A (§3.3): Check hop context limit BEFORE appending the next assistant placeholder
          const candidateHistory = [...target.thread.messages, nextReadMessage];
          const hopBuilt = normalizeHopResult(
            await protocol.buildHopPrompts(
              candidateHistory,
              protocol.turnRootUserMessageId,
            ),
          );

          if (controller.signal.aborted) {
            break;
          }

          if (hopBuilt.overLimit) {
            const limitDesc =
              typeof hopBuilt.measuredTokens === 'number' && typeof hopBuilt.inputBudget === 'number'
                ? `（约 ${hopBuilt.measuredTokens} / ${hopBuilt.inputBudget} tokens）`
                : '';
            currentAssistant.protocolNotice = appendNotice(
              currentAssistant.protocolNotice,
              `自动续读已停止：续读后的上下文超出上限${limitDesc}。可折叠更早的查阅结果或调整预算后继续追问。`,
            );
            break;
          }

          hopCount++;
          const nextAssistant: WorkbenchMessage = {
            id: generateSafeId('msg'),
            role: 'assistant',
            kind: 'chat',
            content: '',
            reasoning: '',
            readTurnRootId: protocol.turnRootUserMessageId,
            createdAt: Date.now(),
            status: 'streaming',
          };

          target.thread.messages.push(nextReadMessage, nextAssistant);
          target.thread.updatedAt = Date.now();
          await this.persistBoundThreadAndIndex(target);

          if (controller.signal.aborted) {
            nextAssistant.status = 'stopped';
            break;
          }

          currentPrompts = hopBuilt.orderedPrompts;
          currentBeforeBuild = hopBuilt.beforeBuildPayload;
          currentBeforeSend = hopBuilt.beforeSendPayload;
          currentImageHydration = hopBuilt.imageHydration;
          currentOnBeforeDispatch = hopBuilt.onBeforeNetworkDispatch;
          currentAssistant = nextAssistant;
        }
      } catch (err) {
        if (controller.signal.aborted) {
          currentAssistant.status = 'stopped';
          currentAssistant.errorMessage = undefined;
        } else if (
          hopCount === 0 &&
          (isPreDispatchAbortError(err) || isMultimodalPrefill400Error(err))
        ) {
          // Fail-Closed hydration/capability abort (0 network calls) or multimodal+prefill 400:
          // roll back the uncommitted turn cleanly so draft text, images, and prior cache stay intact!
          if (
            target.thread.messages[insertedStartIndex]?.id === userMessage.id &&
            target.thread.messages[insertedStartIndex + 1]?.id === assistantMessage.id
          ) {
            target.thread.messages.splice(insertedStartIndex, 2);
          }
          target.thread.updatedAt = previousUpdatedAt;
          rolledBack = true;
          onSendRolledBack?.(err instanceof Error ? err : new Error(String(err)));
        } else {
          currentAssistant.status = 'error';
          currentAssistant.errorMessage = err instanceof Error ? err.message : String(err);
        }
      } finally {
        if (!rolledBack || persistedInitialTurn) {
          if (!rolledBack) {
            target.thread.updatedAt = Date.now();
          }
          await this.persistBoundThreadAndIndex(target);
        }
      }
    })();

    const record: ActiveRunRecord = {
      controller,
      boundThreadId: target.thread.id,
      settlement: settlement.finally(() => {
        if (this.activeRun === record) {
          this.activeRun = null;
          this.emitState();
        }
      }),
    };

    this.activeRun = record;
    this.emitState();

    return record.settlement;
  }

  /**
   * Starts a lossless regeneration bound to `params.target`.
   * Supports both single assistant messages and whole `<cw_read>` continuation chains:
   * snapshots the entire original chain; only commits replacement when the chain settles
   * cleanly with non-empty output, otherwise restores the entire original chain losslessly.
   */
  public startRegenerate(params: RegenerateRunParams): Promise<void> {
    return this.replaceChain(params, false);
  }

  public startContinue(params: ContinueRunParams): Promise<void> {
    const { target, assistantMessage, protocol, continuationScopeKey } = params;
    const index = target.thread.messages.indexOf(assistantMessage);
    if (index < 0 || assistantMessage.role !== 'assistant') {
      return Promise.reject(new Error('未找到原回复'));
    }
    const expectedScope = resolveRunContinuationScope(continuationScopeKey, protocol);
    if (expectedScope && assistantMessage.continuationScope !== expectedScope) {
      assistantMessage.errorMessage = '原回复的模式、绑定目标或创作状态已变化，或旧消息缺少来源。请核对后重新提问。';
      return Promise.resolve();
    }
    return this.replaceChain({ ...params, chainRange: { startIndex: index, endIndex: index + 1 } }, true);
  }

  private replaceChain(params: RegenerateRunParams, append: boolean): Promise<void> {
    if (this.activeRun) {
      return Promise.reject(new Error('已有生成任务正在进行中'));
    }

    const {
      target,
      assistantMessage,
      orderedPrompts,
      protocol,
      maxTokensOverride,
      stopStringPolicy,
      beforeBuildPayload,
      beforeSendPayload,
      imageHydration,
      onBeforeNetworkDispatch,
      onPreDispatchError,
    } = params;
    const controller = new AbortController();

    // Determine chain range `[startIndex, endIndex)` in `target.thread.messages`
    let startIndex: number;
    let endIndex: number;

    if (params.chainRange) {
      startIndex = params.chainRange.startIndex;
      endIndex = params.chainRange.endIndex;
    } else {
      const targetIdx = target.thread.messages.findIndex((m) => m.id === assistantMessage.id);
      if (targetIdx === -1) {
        return Promise.reject(new Error('未在当前会话中找到待重新生成的消息'));
      }
      startIndex = targetIdx;
      endIndex = targetIdx + 1;

      if (assistantMessage.readTurnRootId) {
        const rootId = assistantMessage.readTurnRootId;
        while (
          startIndex > 0 &&
          target.thread.messages[startIndex - 1].readTurnRootId === rootId
        ) {
          startIndex--;
        }
        while (
          endIndex < target.thread.messages.length &&
          target.thread.messages[endIndex].readTurnRootId === rootId
        ) {
          endIndex++;
        }
      }
    }

    // Snapshot original chain & full stagingDiff array for lossless rollback on abort/error (P2-1)
    const originalChain: WorkbenchMessage[] = target.thread.messages
      .slice(startIndex, endIndex)
      .map((m) => ({ ...m }));
    const previousUpdatedAt = target.thread.updatedAt;
    const originalStagingDiff: StagingDiffItem[] | undefined = Array.isArray(target.thread.stagingDiff)
      ? deepClone(target.thread.stagingDiff)
      : undefined;

    if (!append) detachMessageProposals(target.thread, new Set(originalChain.map((m) => m.id)));

    // Anchor object for hop 0 (reuse `assistantMessage` when single-message regen so external refs stay synced)
    const firstAssistant: WorkbenchMessage =
      originalChain.length === 1 && target.thread.messages[startIndex] === assistantMessage
        ? assistantMessage
        : {
            id: generateSafeId('msg'),
            role: 'assistant',
            kind: 'chat',
            content: '',
            reasoning: '',
            createdAt: Date.now(),
            status: 'streaming',
          };

    const prefix = append ? originalChain[0].content : '';
    const priorClosedRawRanges: TextRange[] = [];
    if (append && prefix) {
      const priorScan = scanExecutableProtocolBlocks(prefix, protocol?.envelopeOptions);
      for (const b of priorScan.readBlocks) {
        priorClosedRawRanges.push([b.rawStart, b.rawEnd]);
      }
      for (const b of priorScan.patchBlocks) {
        priorClosedRawRanges.push([b.rawStart, b.rawEnd]);
      }
    }
    const previousReasoning = append ? originalChain[0].reasoning ?? '' : '';
    const action = append ? '续写' : '重生成';
    firstAssistant.content = prefix;
    firstAssistant.reasoning = previousReasoning;
    firstAssistant.status = 'streaming';
    firstAssistant.errorMessage = undefined;
    firstAssistant.patchSummary = append ? originalChain[0].patchSummary : undefined;
    firstAssistant.continuationScope = undefined;
    firstAssistant.protocolNotice = undefined;
    firstAssistant.readTurnRootId = append ? originalChain[0].readTurnRootId : undefined;
    firstAssistant.finishReason = undefined;
    firstAssistant.truncatedByLength = undefined;

    // Replace original chain range with single fresh streaming placeholder
    target.thread.messages.splice(startIndex, endIndex - startIndex, firstAssistant);
    let insertedCount = 1;

    // P1-6 + P2-1: Register persistence overlay synchronously so any side save during regen
    // writes `originalChain` and full `originalStagingDiff` rather than temporary placeholders.
    const regenOverlay: ActiveRegenerateOverlay = {
      threadId: target.thread.id,
      startIndex,
      getInsertedCount: () => insertedCount,
      originalChain,
      originalStagingDiff,
      sideSaveTriggered: false,
    };
    this.activeRegenerate = regenOverlay;

    const restoreOriginalChain = (notice: string): void => {
      // Restore full pre-regeneration stagingDiff snapshot (zero length arithmetic!)
      if (originalStagingDiff !== undefined) {
        target.thread.stagingDiff = deepClone(originalStagingDiff);
      } else {
        delete target.thread.stagingDiff;
      }

      if (originalChain.length === 1 && target.thread.messages[startIndex] === assistantMessage) {
        const prev = originalChain[0];
        // Remove any extra hop messages appended inside our slice
        if (insertedCount > 1) {
          target.thread.messages.splice(startIndex + 1, insertedCount - 1);
        }
        assistantMessage.content = prev.content;
        assistantMessage.reasoning = prev.reasoning;
        assistantMessage.status =
          prev.status && prev.status !== 'streaming' ? prev.status : 'done';
        assistantMessage.createdAt = prev.createdAt;
        assistantMessage.readTurnRootId = prev.readTurnRootId;
        assistantMessage.patchSummary = prev.patchSummary;
        assistantMessage.protocolNotice = prev.protocolNotice;
        assistantMessage.continuationScope = prev.continuationScope;
        assistantMessage.finishReason = prev.finishReason;
        assistantMessage.truncatedByLength = prev.truncatedByLength;
        assistantMessage.errorMessage = notice;
      } else {
        const restored = originalChain.map((m) => ({
          ...m,
          status: m.status && m.status !== 'streaming' ? m.status : ('done' as const),
        }));
        for (let i = restored.length - 1; i >= 0; i--) {
          if (restored[i].role === 'assistant') {
            restored[i].errorMessage = notice;
            break;
          }
        }
        target.thread.messages.splice(startIndex, insertedCount, ...restored);
      }
      target.thread.updatedAt = previousUpdatedAt;
    };

    const settlement = (async () => {
      let replaced = false;
      let currentAssistant = firstAssistant;
      const combinedReasoning = (suffix: string) => currentAssistant === firstAssistant && previousReasoning
        ? previousReasoning + (suffix ? '\n\n[续写思考]\n' + suffix : '')
        : suffix;
      let currentPrompts: readonly RolePrompt[] = orderedPrompts;
      let currentBeforeBuild = beforeBuildPayload;
      let currentBeforeSend = beforeSendPayload;
      let currentImageHydration = imageHydration;
      let currentOnBeforeDispatch = onBeforeNetworkDispatch;
      let hopCount = 0;

      try {
        while (true) {
          const outcome = await this.channel.generate({
            orderedPrompts: currentPrompts,
            signal: controller.signal,
            maxTokensOverride,
            stopStringPolicy,
            beforeBuildPayload: currentBeforeBuild,
            beforeSendPayload: currentBeforeSend,
            imageHydration: currentImageHydration,
            onBeforeNetworkDispatch: currentOnBeforeDispatch,
            onProgress: ({ content, reasoning }) => {
              if (content) {
                currentAssistant.content = (currentAssistant === firstAssistant ? prefix : '') + content;
              }
              if (reasoning) {
                currentAssistant.reasoning = combinedReasoning(reasoning);
              }
            },
          });

          const hasNonEmptyOutput =
            outcome.content.trim().length > 0 || outcome.reasoning.trim().length > 0;

          if (controller.signal.aborted || outcome.aborted) {
            restoreOriginalChain(action + '已停止，已保留原有回复。');
            return;
          }

          if (!hasNonEmptyOutput || (append && currentAssistant === firstAssistant && !outcome.content.trim())) {
            restoreOriginalChain(action + '返回空响应，已保留原有回复。');
            return;
          }

          currentAssistant.content = (currentAssistant === firstAssistant ? prefix : '') + outcome.content;
          currentAssistant.reasoning = combinedReasoning(outcome.reasoning);
          currentAssistant.status = 'done';
          currentAssistant.errorMessage = undefined;
          currentAssistant.finishReason = outcome.finishReason;
          currentAssistant.truncatedByLength = outcome.truncatedByLength ? true : undefined;
          currentAssistant.createdAt = Date.now();
          const settledScope = resolveRunContinuationScope(params.continuationScopeKey, protocol);
          if (settledScope) {
            currentAssistant.continuationScope = settledScope;
          }

          if (!protocol || protocol.protocolEnabled === false) {
            target.thread.updatedAt = Date.now();
            replaced = true;
            return;
          }

          const { nextReadMessage } = this.processSettledAssistantProtocol(
            target,
            currentAssistant,
            protocol,
            hopCount,
            currentAssistant === firstAssistant && append ? priorClosedRawRanges : undefined,
          );

          if (!nextReadMessage) {
            target.thread.updatedAt = Date.now();
            replaced = true;
            return;
          }

          if (controller.signal.aborted) {
            restoreOriginalChain(action + '已停止，已保留原有回复。');
            return;
          }

          // Phase 6A (§3.3): Check hop context limit BEFORE inserting the next assistant placeholder
          const insertAt = startIndex + insertedCount;
          const candidateHistory = [
            ...target.thread.messages.slice(0, insertAt),
            nextReadMessage,
          ];
          const hopBuilt = normalizeHopResult(
            await protocol.buildHopPrompts(
              candidateHistory,
              protocol.turnRootUserMessageId,
            ),
          );

          if (controller.signal.aborted) {
            restoreOriginalChain(action + '已停止，已保留原有回复。');
            return;
          }

          if (hopBuilt.overLimit) {
            const limitDesc =
              typeof hopBuilt.measuredTokens === 'number' && typeof hopBuilt.inputBudget === 'number'
                ? `（约 ${hopBuilt.measuredTokens} / ${hopBuilt.inputBudget} tokens）`
                : '';
            currentAssistant.protocolNotice = appendNotice(
              currentAssistant.protocolNotice,
              `自动续读已停止：续读后的上下文超出上限${limitDesc}。可折叠更早的查阅结果或调整预算后继续追问。`,
            );
            target.thread.updatedAt = Date.now();
            replaced = true;
            return;
          }

          hopCount++;
          const nextAssistant: WorkbenchMessage = {
            id: generateSafeId('msg'),
            role: 'assistant',
            kind: 'chat',
            content: '',
            reasoning: '',
            readTurnRootId: protocol.turnRootUserMessageId,
            createdAt: Date.now(),
            status: 'streaming',
          };

          target.thread.messages.splice(insertAt, 0, nextReadMessage, nextAssistant);
          insertedCount += 2;

          currentPrompts = hopBuilt.orderedPrompts;
          currentBeforeBuild = hopBuilt.beforeBuildPayload;
          currentBeforeSend = hopBuilt.beforeSendPayload;
          currentImageHydration = hopBuilt.imageHydration;
          currentOnBeforeDispatch = hopBuilt.onBeforeNetworkDispatch;
          currentAssistant = nextAssistant;
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        if (isPreDispatchAbortError(err) || isMultimodalPrefill400Error(err)) {
          onPreDispatchError?.(err instanceof Error ? err : new Error(reason));
        }
        restoreOriginalChain(
          controller.signal.aborted
            ? action + '已停止，已保留原有回复。'
            : `${action}失败（${reason}），已保留原有回复。`,
        );
      } finally {
        const hadSideSave = regenOverlay.sideSaveTriggered;
        if (this.activeRegenerate === regenOverlay) {
          this.activeRegenerate = null;
        }
        if (replaced || hadSideSave || append) {
          await this.persistBoundThreadAndIndex(target);
        }
      }
    })();

    const record: ActiveRunRecord = {
      controller,
      boundThreadId: target.thread.id,
      settlement: settlement.finally(() => {
        if (this.activeRun === record) {
          this.activeRun = null;
          this.emitState();
        }
      }),
    };

    this.activeRun = record;
    this.emitState();

    return record.settlement;
  }

  /**
   * Synchronously signals cancellation for the currently active generation.
   */
  public stop(): void {
    this.activeRun?.controller.abort();
  }

  /**
   * Synchronously signals cancellation and awaits complete settlement and persistence.
   */
  public async stopAndWait(): Promise<void> {
    const run = this.activeRun;
    if (!run) return;
    run.controller.abort();
    await run.settlement;
  }

  public clearListeners(): void {
    this.listeners.clear();
  }
}
