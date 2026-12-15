import type {
  AssembledPromptItem,
  CompatLevel,
  ContextBudgetMetrics,
  PipelinePromptSegment,
  PipelineWarning,
  PromptPipelineResult,
  PromptPipelineScenario,
  PromptSegmentOrigin,
  RolePrompt,
  SegmentMacroStatus,
  WorkbenchMessage,
} from '@/types';
import type { HostMacroBridgeAdapter } from '@/services/hostMacroBridge';
import type { HostRegexBridgeAdapter } from '@/services/hostRegexBridge';
import { generateSafeId } from './fingerprint';
import {
  createEphemeralVarTable,
  detectEjsSyntax,
  detectVolatileMacros,
  evaluateLocalVariableMacros,
} from './localVariableMacros';
import {
  assembleOrderedPrompts,
  estimateTokens,
  formatMessageWithAttachments,
  isReadResultFoldedInContext,
  type AssemblePromptInput,
} from './promptAssembler';

export const DEFAULT_COMPAT_LEVEL: CompatLevel = 'standard';

export function createImageAnchorToken(): string {
  return `__ST_CW_IMG_ANCHOR_${generateSafeId('img').replace(/[^a-zA-Z0-9_]/g, '')}__`;
}

export function stripImageAnchorToken(text: string, anchorToken?: string | null): string {
  if (!anchorToken || !text) return text;
  if (!text.includes(anchorToken)) return text;
  return text
    .split(`\n${anchorToken}`)
    .join('')
    .split(`${anchorToken}\n`)
    .join('')
    .split(anchorToken)
    .join('');
}

export interface PromptPipelineInput extends AssemblePromptInput {
  scenario: PromptPipelineScenario;
  compatLevel?: CompatLevel;
  /** Bound card display name used to override `{{char}}` in host macro substitution */
  boundCardName?: string;
  /** Phase 7A: When true (`standalone_worldbook` / `unbound`), forces empty neutral char scope so main-chat RP character never leaks */
  neutralCharScope?: boolean;
  /** Host active context window limit (tokens) */
  hostMaxContext?: number | null;
  /** Effective max output tokens for this request (workbench override or host setting) */
  effectiveMaxOutputTokens?: number | null;
}

export interface PromptPipelineAdapters {
  macroBridge?: HostMacroBridgeAdapter | null;
  regexBridge?: HostRegexBridgeAdapter | null;
  /** Optional host async tokenizer (`context.getTokenCountAsync`) used on send/hop/regen/continue */
  countTokensAsync?: (text: string) => Promise<number | null>;
  /** Optional cancellation check to short-circuit abandoned pre-flight tokenization */
  isCancelled?: () => boolean;
}

export function resolveSegmentOrigin(item: AssembledPromptItem): PromptSegmentOrigin {
  if (item.segmentOrigin) return item.segmentOrigin;
  switch (item.source) {
    case 'preset_pre':
    case 'preset_post':
      return 'preset';
    case 'pack_before_history':
    case 'pack_after_history':
    case 'pack_post_user':
      return 'pack';
    case 'profile_system':
    case 'protocol_guide':
    case 'confirmed_scratchpad':
    case 'blueprint':
      return 'protocol';
    case 'card_catalog':
      return 'card_catalog';
    case 'history':
      return 'history';
    case 'user_input':
      return 'user_input';
    default:
      return 'protocol';
  }
}

export function computeContextBudgetMetrics(params: {
  totalChars: number;
  estimatedTokens: number;
  measuredTokens: number;
  tokenCountSource: 'estimated' | 'host_exact';
  hostMaxContext?: number | null;
  effectiveMaxOutputTokens?: number | null;
  imageEstimatedTokens?: number;
}): ContextBudgetMetrics {
  const maxCtx =
    typeof params.hostMaxContext === 'number' && Number.isFinite(params.hostMaxContext) && params.hostMaxContext > 0
      ? Math.floor(params.hostMaxContext)
      : null;
  const maxOut =
    typeof params.effectiveMaxOutputTokens === 'number' &&
    Number.isFinite(params.effectiveMaxOutputTokens) &&
    params.effectiveMaxOutputTokens > 0
      ? Math.floor(params.effectiveMaxOutputTokens)
      : null;

  const inputBudget =
    maxCtx !== null
      ? maxOut !== null
        ? Math.max(0, maxCtx - maxOut)
        : maxCtx
      : null;

  const usageRatio =
    inputBudget !== null && inputBudget > 0
      ? params.measuredTokens / inputBudget
      : inputBudget === 0 && params.measuredTokens > 0
        ? 1
        : null;

  const isOverLimit = inputBudget !== null && params.measuredTokens > inputBudget;
  const isNearLimit =
    inputBudget !== null && !isOverLimit && usageRatio !== null && usageRatio >= 0.9;

  const imgTokens =
    typeof params.imageEstimatedTokens === 'number' &&
    Number.isFinite(params.imageEstimatedTokens) &&
    params.imageEstimatedTokens > 0
      ? Math.round(params.imageEstimatedTokens)
      : 0;

  return {
    totalChars: params.totalChars,
    estimatedTokens: params.estimatedTokens,
    measuredTokens: params.measuredTokens,
    tokenCountSource: params.tokenCountSource,
    hostMaxContext: maxCtx,
    effectiveMaxOutputTokens: maxOut,
    inputBudget,
    usageRatio,
    isNearLimit,
    isOverLimit,
    ...(imgTokens > 0 ? { imageEstimatedTokens: imgTokens } : {}),
  };
}

/**
 * Unified synchronous stages S1 → S2 → S3 → S4(estimated) of the Prompt Pipeline (§3.1).
 *
 * Core Invariants:
 * - Source-tag driven: S2 (macros) processes ONLY `preset` and `pack` segments; S3 (regex)
 *   processes ONLY send copies of `history` segments (never stored messages, never `read_result`,
 *   never attachment content, never `protocol` / `card_catalog` / `user_input`).
 * - Pure / side-effect free: local variable macros use a fresh ephemeral table per run and NEVER
 *   write to host `chatMetadata`; preview NEVER dispatches hooks.
 * - Stage failure fallback: any stage exception on a segment falls back to its prior text and
 *   records a structured warning without aborting assembly.
 */
export function runPromptPipelineSync(
  input: PromptPipelineInput,
  adapters: PromptPipelineAdapters = {},
): PromptPipelineResult {
  const compatLevel: CompatLevel = input.compatLevel ?? DEFAULT_COMPAT_LEVEL;
  const rawAssembly = assembleOrderedPrompts(input);

  const warnings: PipelineWarning[] = [];
  let macroDegraded = false;
  let regexDegraded = false;
  let macroDegradedWarned = false;
  let regexDegradedWarned = false;
  let hasVolatileMacros = false;
  let hasEjsInActivePrompts = false;

  const macroEnabled = compatLevel !== 'isolated';
  const regexEnabled = compatLevel !== 'isolated';

  const varTable = macroEnabled
    ? createEphemeralVarTable(adapters.macroBridge?.getInitialGlobalVars?.() ?? null)
    : createEphemeralVarTable(null);

  const processedItems: PipelinePromptSegment[] = rawAssembly.items.map((rawItem, idx) => {
    const origin = resolveSegmentOrigin(rawItem);
    const rawContent = rawItem.content;
    const segVolatile = detectVolatileMacros(rawContent);
    const segEjs = detectEjsSyntax(rawContent);

    if (segVolatile) hasVolatileMacros = true;
    if (segEjs && (origin === 'preset' || origin === 'pack')) {
      hasEjsInActivePrompts = true;
    }

    let currentContent = rawContent;
    let macroStatus: SegmentMacroStatus = 'skipped';
    let regexApplied = false;
    const stageWarnings: string[] = [];

    // S2: Macro Stage — ONLY `preset` and `pack` segments when compatLevel !== 'isolated'
    if (macroEnabled && (origin === 'preset' || origin === 'pack')) {
      let afterLocalText = rawContent;
      let localChanged = false;
      try {
        const localRes = evaluateLocalVariableMacros(rawContent, varTable);
        afterLocalText = localRes.text;
        localChanged = localRes.changed;
      } catch (err) {
        const msg = `本地变量宏执行异常（${err instanceof Error ? err.message : String(err)}），已回退到原文。`;
        stageWarnings.push(msg);
        warnings.push({
          stage: 'macro',
          code: 'local_var_macro_error',
          message: msg,
          segmentIndex: idx,
          sourceName: rawItem.sourceName,
        });
        macroStatus = 'fallback_error';
      }

      if (macroStatus !== 'fallback_error') {
        if (adapters.macroBridge) {
          const hostOutcome = adapters.macroBridge.substitute({
            content: afterLocalText,
            boundCardName: input.neutralCharScope ? '' : input.boundCardName,
            neutralCharScope: input.neutralCharScope,
          });
          if (hostOutcome.degraded) {
            macroDegraded = true;
            if (!macroDegradedWarned && hostOutcome.warning) {
              macroDegradedWarned = true;
              warnings.push({
                stage: 'macro',
                code: 'host_macro_unavailable',
                message: hostOutcome.warning,
              });
            }
          }
          if (!hostOutcome.ok) {
            // Fall back to pre-host-macro text (still keeping local var macro results or raw)
            currentContent = afterLocalText;
            macroStatus = 'fallback_error';
            if (hostOutcome.warning) {
              stageWarnings.push(hostOutcome.warning);
              warnings.push({
                stage: 'macro',
                code: 'host_macro_error',
                message: hostOutcome.warning,
                segmentIndex: idx,
                sourceName: rawItem.sourceName,
              });
            }
          } else {
            currentContent = hostOutcome.text;
            macroStatus = localChanged || hostOutcome.changed ? 'resolved' : 'untouched';
          }
        } else {
          currentContent = afterLocalText;
          macroStatus = localChanged ? 'resolved' : 'untouched';
        }
      }
    }

    // S3: Regex Stage — ONLY `history` send copies when compatLevel !== 'isolated'
    if (regexEnabled && origin === 'history' && (rawItem.role === 'user' || rawItem.role === 'assistant')) {
      const regexSource = rawItem.role === 'user' ? 'user_input' : 'ai_output';
      const depth = typeof rawItem.historyDepth === 'number' ? rawItem.historyDepth : 0;

      if (adapters.regexBridge) {
        const textToFormat =
          rawItem.rawHistoryText !== undefined ? rawItem.rawHistoryText : currentContent;
        const outcome = adapters.regexBridge.formatHistoryMessage({
          messageId: rawItem.messageId,
          content: textToFormat,
          source: regexSource,
          depth,
          boundCardName: input.neutralCharScope ? '' : input.boundCardName,
          neutralCharScope: input.neutralCharScope,
        });

        if (outcome.degraded) {
          regexDegraded = true;
          if (!regexDegradedWarned && outcome.warning) {
            regexDegradedWarned = true;
            warnings.push({
              stage: 'regex',
              code: 'regex_helper_unavailable',
              message: outcome.warning,
            });
          }
        } else if (!outcome.ok) {
          if (outcome.warning) {
            stageWarnings.push(outcome.warning);
            warnings.push({
              stage: 'regex',
              code: 'host_regex_error',
              message: outcome.warning,
              segmentIndex: idx,
              sourceName: rawItem.sourceName,
            });
          }
        } else {
          if (outcome.changed) {
            regexApplied = true;
            currentContent =
              rawItem.historyAttachments && rawItem.historyAttachments.length > 0
                ? formatMessageWithAttachments(
                    outcome.text,
                    rawItem.historyAttachments,
                    rawItem.historyTurnNumber,
                    input.forceFoldAttachments,
                    input.protocolEnabled ?? true,
                  )
                : outcome.text;
          }
        }
      } else {
        regexDegraded = true;
        if (!regexDegradedWarned) {
          regexDegradedWarned = true;
          warnings.push({
            stage: 'regex',
            code: 'regex_helper_unavailable',
            message: '未检测到酒馆助手正则接口，历史段正则已降级跳过。',
          });
        }
      }
    }

    return {
      ...rawItem,
      segmentOrigin: origin,
      rawContent,
      content: currentContent,
      charCount: currentContent.length,
      estimatedTokens: estimateTokens(currentContent),
      macroStatus,
      regexApplied,
      hasVolatileMacros: segVolatile,
      hasEjs: segEjs,
      stageWarnings,
    };
  });

  // Omit segments that became whitespace-only after macro evaluation (e.g. pure `{{setvar::...}}` preset toggles)
  // from outgoing `orderedPrompts`, while keeping them in `items` for transparent preview inspection.
  // Phase 7C (§5.2): Embed one-time `imageAnchorToken` strictly onto the single target user message AFTER S2/S3
  // so regex never touches the anchor and preview `items` stay 100% anchor-free!
  const orderedPrompts: RolePrompt[] = [];
  let textTotalChars = 0;
  let textEstimatedTokens = 0;
  let hasAnchoredOutputSegment = false;

  for (const seg of processedItems) {
    if (seg.content.trim().length === 0 && !seg.imageAnchorToken) continue;
    textTotalChars += seg.content.length;
    textEstimatedTokens += estimateTokens(seg.content);
    if ((seg.attachedImagesMeta?.length ?? 0) > 0) {
      hasAnchoredOutputSegment = true;
    }
    const outgoingContent = seg.imageAnchorToken
      ? seg.content.trim().length > 0
        ? `${seg.content}\n${seg.imageAnchorToken}`
        : seg.imageAnchorToken
      : seg.content;
    orderedPrompts.push({ role: seg.role, content: outgoingContent });
  }

  const imageEstimatedTokens =
    hasAnchoredOutputSegment &&
    input.activeTurnImageAnchor &&
    Number.isFinite(input.activeTurnImageAnchor.estimatedImageTokens) &&
    input.activeTurnImageAnchor.estimatedImageTokens > 0
      ? Math.round(input.activeTurnImageAnchor.estimatedImageTokens)
      : 0;

  const totalChars = textTotalChars;
  const estimatedTokens = textEstimatedTokens + imageEstimatedTokens;

  const metrics = computeContextBudgetMetrics({
    totalChars,
    estimatedTokens,
    measuredTokens: estimatedTokens,
    tokenCountSource: 'estimated',
    hostMaxContext: input.hostMaxContext,
    effectiveMaxOutputTokens: input.effectiveMaxOutputTokens,
    imageEstimatedTokens,
  });

  return {
    scenario: input.scenario,
    compatLevel,
    orderedPrompts,
    rawItems: rawAssembly.items,
    items: processedItems,
    totalChars,
    estimatedTokens,
    metrics,
    warnings,
    macroDegraded,
    regexDegraded,
    hasVolatileMacros,
    hasEjsInActivePrompts,
  };
}

/**
 * Full async pipeline for send / hop / regenerate / continue:
 * executes S1 → S2 → S3 synchronously, then S4 with host `getTokenCountAsync` when available
 * (gracefully falling back to CJK-aware estimation).
 */
export async function runPromptPipelineAsync(
  input: PromptPipelineInput,
  adapters: PromptPipelineAdapters = {},
): Promise<PromptPipelineResult> {
  const base = runPromptPipelineSync(input, adapters);
  if (!adapters.countTokensAsync || base.orderedPrompts.length === 0) {
    return base;
  }

  try {
    const anchorToken = input.activeTurnImageAnchor?.anchorToken;
    const imageTokens = base.metrics.imageEstimatedTokens ?? 0;
    let exactSum = 0;
    let valid = true;
    for (const msg of base.orderedPrompts) {
      if (adapters.isCancelled?.()) {
        return base;
      }
      const cleanForTokenizer = stripImageAnchorToken(msg.content, anchorToken);
      const count = await adapters.countTokensAsync(cleanForTokenizer);
      if (adapters.isCancelled?.()) {
        return base;
      }
      if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
        valid = false;
        break;
      }
      // Small chat-message framing overhead (~4 tokens/message, matching ST ChatCompletion framing)
      exactSum += Math.ceil(count) + 4;
    }

    if (valid) {
      const metrics = computeContextBudgetMetrics({
        totalChars: base.totalChars,
        estimatedTokens: base.estimatedTokens,
        measuredTokens: exactSum + imageTokens,
        tokenCountSource: 'host_exact',
        hostMaxContext: input.hostMaxContext,
        effectiveMaxOutputTokens: input.effectiveMaxOutputTokens,
        imageEstimatedTokens: imageTokens,
      });
      return {
        ...base,
        metrics,
      };
    }
  } catch (err) {
    base.warnings.push({
      stage: 'context',
      code: 'tokenizer_fallback',
      message: `宿主精确 Token 计数失败（${err instanceof Error ? err.message : String(err)}），已回退到估算值。`,
    });
  }

  return base;
}

/**
 * Inspects thread history to populate actionable counts for the Context Overflow Intercept Panel (§3.3).
 */
export function inspectOverflowRemediationInfo(params: {
  threadHistory: readonly WorkbenchMessage[];
  currentAttachments?: readonly { collapsed?: boolean }[];
  retainRecentReadTurns?: number | null;
  activeReadChainRootId?: string;
  inputBudget: number | null;
  measuredTokens: number;
}): {
  foldableReadCount: number;
  foldableAttachmentCount: number;
  totalUserTurns: number;
  suggestedRecentTurns: number;
} {
  let foldableReadCount = 0;
  let foldableAttachmentCount = 0;
  let totalUserTurns = 0;

  params.threadHistory.forEach((msg, idx) => {
    if (!msg || msg.status === 'error' || msg.status === 'streaming') return;
    if (msg.kind === 'read_result') {
      const folded = isReadResultFoldedInContext(params.threadHistory, idx, {
        activeReadChainRootId: params.activeReadChainRootId,
        retainRecentReadTurns: params.retainRecentReadTurns,
      });
      if (!folded) foldableReadCount++;
    } else if (msg.role === 'user') {
      totalUserTurns++;
      if (Array.isArray(msg.attachments)) {
        for (const att of msg.attachments) {
          if (att && !att.collapsed) foldableAttachmentCount++;
        }
      }
    }
  });

  if (Array.isArray(params.currentAttachments)) {
    for (const att of params.currentAttachments) {
      if (att && !att.collapsed) foldableAttachmentCount++;
    }
  }

  let suggestedRecentTurns = Math.min(4, Math.max(1, Math.floor(totalUserTurns / 2)));
  if (totalUserTurns === 0) {
    suggestedRecentTurns = 0;
  } else if (params.inputBudget && params.inputBudget > 0 && params.measuredTokens > params.inputBudget) {
    const ratio = params.inputBudget / params.measuredTokens;
    suggestedRecentTurns = Math.max(1, Math.min(totalUserTurns - 1 || 1, Math.floor(totalUserTurns * ratio * 0.7)));
  }

  return {
    foldableReadCount,
    foldableAttachmentCount,
    totalUserTurns,
    suggestedRecentTurns,
  };
}
