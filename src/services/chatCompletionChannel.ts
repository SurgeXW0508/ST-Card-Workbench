import type {
  ChatCompletionContentPart,
  ChatCompletionExtractedData,
  ChatCompletionOutboundPayload,
  ChatCompletionPayload,
  ChatCompletionStreamFactory,
  ChatCompletionWireMessage,
  EphemeralTurnImage,
  PromptRole,
  RolePrompt,
  SillyTavernContext,
  StopStringPolicy,
} from '@/types';
import { stripImageAnchorToken } from '@/domain/promptPipeline';
import { getHostContext } from './hostContext';

const IMAGE_ONLY_FALLBACK_TEXT = '请查看我附加的图片。';

export type ImageHydrationErrorCode =
  | 'anchor_missing'
  | 'anchor_duplicated'
  | 'invalid_role'
  | 'capability_lost'
  | 'multimodal_prefill_400';

export class ImageHydrationError extends Error {
  public readonly code: ImageHydrationErrorCode;
  public readonly preDispatch: boolean;

  constructor(code: ImageHydrationErrorCode, message: string, preDispatch = true) {
    super(message);
    this.name = 'ImageHydrationError';
    this.code = code;
    this.preDispatch = preDispatch;
  }
}

export function isImageHydrationError(err: unknown): err is ImageHydrationError {
  return err instanceof ImageHydrationError;
}

export function isPreDispatchAbortError(err: unknown): err is ImageHydrationError {
  return err instanceof ImageHydrationError && err.preDispatch === true;
}

export function isMultimodalPrefill400Error(err: unknown): err is ImageHydrationError {
  return err instanceof ImageHydrationError && err.code === 'multimodal_prefill_400';
}

export interface ChannelImageHydrationRequest {
  anchorToken: string;
  images: readonly EphemeralTurnImage[];
  onHydrationResult?: (result: {
    status: 'hydrated' | 'failed';
    targetRole?: PromptRole;
    targetIndex?: number;
    failureReason?: string;
  }) => void;
}

export interface ChannelCapability {
  available: boolean;
  reason: string | null;
}

export interface ChannelProgress {
  content: string;
  reasoning: string;
}

export interface ChannelGenerateRequest {
  orderedPrompts: readonly RolePrompt[];
  signal: AbortSignal;
  onProgress?: (progress: ChannelProgress) => void;
  /** Optional workbench-only `max_tokens` override for this request payload (never mutates host settings/presets) */
  maxTokensOverride?: number | null;
  /** Phase 6A: `'strip'` (default) deletes `stop` from payload; `'follow_host'` keeps host stop strings */
  stopStringPolicy?: StopStringPolicy;
  /** Phase 6B hook extension point: optional async transform for outgoing messages before payload build */
  beforeBuildPayload?: (
    messages: RolePrompt[],
    signal: AbortSignal,
  ) => Promise<RolePrompt[]>;
  /** Phase 6B hook extension point: optional async transform for built payload before `sendRequest` */
  beforeSendPayload?: (
    payload: ChatCompletionPayload,
    signal: AbortSignal,
  ) => Promise<ChatCompletionPayload>;
  /** Phase 7C (§5.2): Final single-exit post-hook Fail-Closed multimodal image hydration */
  imageHydration?: ChannelImageHydrationRequest;
  /** Phase 7C: Fired strictly AFTER hooks, capability re-check, and Fail-Closed hydration pass (right before `sendRequest`) */
  onBeforeNetworkDispatch?: (sanitizedFinalPrompts: RolePrompt[]) => void;
}

export interface ChannelGenerateResult {
  content: string;
  reasoning: string;
  aborted: boolean;
  finishReason?: string;
  truncatedByLength?: boolean;
}

export interface EffectiveMaxTokensInfo {
  hostMaxTokens: number | null;
  effectiveMaxTokens: number | null;
  isOverridden: boolean;
  hostMaxContext: number | null;
}

export interface ChatCompletionChannelDeps {
  getContext?: () => SillyTavernContext | null;
}

const CHAT_COMPLETION_API_TYPE = 'openai';

export function isLengthFinishReason(reason: unknown): boolean {
  if (typeof reason !== 'string') return false;
  const normalized = reason.trim().toLowerCase();
  return (
    normalized === 'length' ||
    normalized === 'max_tokens' ||
    normalized === 'max_output_tokens'
  );
}

function extractFinishReason(obj: unknown): string | undefined {
  if (!obj || typeof obj !== 'object') return undefined;
  const rec = obj as Record<string, unknown>;
  const candidates: unknown[] = [
    rec.finish_reason,
    rec.stop_reason,
    (rec.vertexMeta as Record<string, unknown> | undefined)?.finishReason,
    (rec.candidates as Array<Record<string, unknown>> | undefined)?.[0]?.finishReason,
    rec.finishReason,
    (rec.state as Record<string, unknown> | undefined)?.finish_reason,
    (rec.state as Record<string, unknown> | undefined)?.finishReason,
  ];
  if (Array.isArray(rec.choices) && rec.choices.length > 0) {
    const first = rec.choices[0] as Record<string, unknown> | undefined;
    candidates.push(first?.finish_reason, first?.finishReason);
  }
  for (const cand of candidates) {
    if (typeof cand === 'string' && cand.trim()) {
      return cand.trim();
    }
  }
  return undefined;
}

// Raw responses retain the finish reason that the host's extracted pair omits.
function normalizeRawReply(response: ChatCompletionExtractedData, ctx: SillyTavernContext) {
  const message = response?.choices?.[0]?.message as Record<string, unknown> | undefined;
  const parts = (response?.responseContent as { parts?: unknown } | undefined)?.parts ??
    (response?.candidates as Array<{ content?: { parts?: unknown } }> | undefined)?.[0]?.content?.parts;
  const blocks = Array.isArray(parts) ? parts : Array.isArray(response?.content) ? response.content : [];
  const thoughts = blocks.filter(p => p?.thought || p?.type === 'thinking')
    .map(p => p.thinking ?? p.text).filter(Boolean).join('\n\n');
  const directMsgContent = typeof message?.content === 'string' ? message.content : '';
  const content = typeof response?.content === 'string' ? response.content :
    ctx.extractMessageFromData?.(response, CHAT_COMPLETION_API_TYPE) ||
    directMsgContent || response?.choices?.[0]?.text || response?.text ||
    blocks.filter(p => !p?.thought && p?.type !== 'thinking').map(p => p?.text).filter(Boolean).join('\n\n');
  const mistral = Array.isArray(message?.content) ? message.content[0]?.thinking : undefined;
  const reasoning = response?.reasoning ?? message?.reasoning_content ?? message?.reasoning ??
    (Array.isArray(mistral) ? mistral.map(p => p?.text).filter(Boolean).join('\n\n') : thoughts);
  return normalizeChannelParts(content, reasoning);
}

function parsePositiveInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
  }
  return null;
}

function countLiteralOccurrences(text: string, needle: string): number {
  if (!needle || !text) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = text.indexOf(needle, pos);
    if (idx === -1) break;
    count++;
    pos = idx + needle.length;
  }
  return count;
}

function looksLikeHttp400Error(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    if (rec.status === 400 || rec.statusCode === 400) return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /\b400\b|bad\s*request|invalid_argument/i.test(msg);
}

/**
 * Pure normalization helper shared by streaming and non-streaming responses.
 */
export function normalizeChannelParts(
  content: unknown,
  reasoning: unknown,
): { content: string; reasoning: string } {
  return {
    content: typeof content === 'string' ? content : '',
    reasoning: typeof reasoning === 'string' ? reasoning : '',
  };
}

export function isEmptyChannelOutput(content: string, reasoning: string): boolean {
  return content.trim().length === 0 && reasoning.trim().length === 0;
}

/**
 * Isolated authoring generation channel backed exclusively by SillyTavern's public
 * `getContext().ChatCompletionService`.
 *
 * Invariants:
 * - Zero RP side effects (no World Info scan, no extension_prompts mutation, no RP events).
 * - Does NOT fall back to `TavernHelper.generateRaw`.
 * - Follows host `chatCompletionSettings.stream_openai` and normalizes stream / non-stream results.
 * - Supports synchronous cancellation via AbortSignal even before the first await resolves.
 * - Treats non-aborted empty content + empty reasoning as an explicit error.
 */
export class ChatCompletionChannel {
  private readonly getContextFn: () => SillyTavernContext | null;

  constructor(deps: ChatCompletionChannelDeps = {}) {
    this.getContextFn = deps.getContext ?? getHostContext;
  }

  public checkCapability(): ChannelCapability {
    const ctx = this.getContextFn();
    if (!ctx) {
      return {
        available: false,
        reason: '未检测到 SillyTavern 宿主上下文（window.SillyTavern.getContext）。',
      };
    }

    if (ctx.mainApi !== CHAT_COMPLETION_API_TYPE) {
      const currentApi = ctx.mainApi ? String(ctx.mainApi) : '未知';
      return {
        available: false,
        reason: `当前酒馆未处于 Chat Completion 模式（当前模式：${currentApi}）。写卡工作台仅支持 Chat Completion 连接，请切换后重试。`,
      };
    }

    if (
      !ctx.ChatCompletionService ||
      typeof ctx.ChatCompletionService.presetToGeneratePayload !== 'function' ||
      typeof ctx.ChatCompletionService.sendRequest !== 'function' ||
      typeof ctx.getChatCompletionModel !== 'function'
    ) {
      return {
        available: false,
        reason: '当前酒馆上下文缺少 ChatCompletionService 或 getChatCompletionModel 公开服务，无法发起生成。',
      };
    }

    return {
      available: true,
      reason: null,
    };
  }

  public getEffectiveMaxTokensInfo(maxTokensOverride?: number | null): EffectiveMaxTokensInfo {
    const ctx = this.getContextFn();
    const settings = ctx?.chatCompletionSettings ?? null;
    const hostMaxTokens =
      parsePositiveInt(settings?.openai_max_tokens) ??
      parsePositiveInt(settings?.max_tokens);
    const hostMaxContext =
      parsePositiveInt(settings?.openai_max_context) ??
      parsePositiveInt(ctx?.maxContext);
    const overrideInt = parsePositiveInt(maxTokensOverride);
    return {
      hostMaxTokens,
      effectiveMaxTokens: overrideInt ?? hostMaxTokens,
      isOverridden: overrideInt !== null,
      hostMaxContext,
    };
  }

  public hasExactTokenizer(): boolean {
    const ctx = this.getContextFn();
    return typeof ctx?.getTokenCountAsync === 'function';
  }

  public async countTokensAsync(text: string): Promise<number | null> {
    const ctx = this.getContextFn();
    if (typeof ctx?.getTokenCountAsync !== 'function') {
      return null;
    }
    const count = await ctx.getTokenCountAsync(text, 0);
    return typeof count === 'number' && Number.isFinite(count) && count >= 0
      ? Math.ceil(count)
      : null;
  }

  public async generate(request: ChannelGenerateRequest): Promise<ChannelGenerateResult> {
    const {
      orderedPrompts,
      signal,
      onProgress,
      maxTokensOverride,
      stopStringPolicy = 'strip',
      beforeBuildPayload,
      beforeSendPayload,
      imageHydration,
      onBeforeNetworkDispatch,
    } = request;

    if (signal.aborted) {
      return { content: '', reasoning: '', aborted: true };
    }

    const capability = this.checkCapability();
    if (!capability.available) {
      throw new Error(capability.reason ?? '当前环境不支持 Chat Completion 生成。');
    }

    const ctx = this.getContextFn()!;
    const service = ctx.ChatCompletionService!;
    const settings = ctx.chatCompletionSettings ?? null;
    const shouldStream = Boolean(settings?.stream_openai);
    const model = ctx.getChatCompletionModel!(settings);

    let messages: RolePrompt[] = orderedPrompts.map(({ role, content }) => ({ role, content }));

    if (beforeBuildPayload) {
      messages = await beforeBuildPayload(messages, signal);
      if (signal.aborted) {
        return { content: '', reasoning: '', aborted: true };
      }
    }

    const overrideMaxTokens = parsePositiveInt(maxTokensOverride);
    const overridePreset = overrideMaxTokens !== null ? { openai_max_tokens: overrideMaxTokens } : {};

    // Build quiet-semantic base payload using cloned preset override + active model + ordered messages.
    const basePayload = await service.presetToGeneratePayload(
      {},
      overridePreset,
      {
        model,
        messages,
      },
    );

    if (signal.aborted) {
      return { content: '', reasoning: '', aborted: true };
    }

    const useCompletionTokensField =
      'max_completion_tokens' in basePayload && !('max_tokens' in basePayload);
    const maxTokensPatch =
      overrideMaxTokens === null
        ? {}
        : useCompletionTokensField
          ? { max_completion_tokens: overrideMaxTokens }
          : { max_tokens: overrideMaxTokens };

    let payload: ChatCompletionPayload = {
      ...basePayload,
      stream: shouldStream,
      include_reasoning: true,
      ...maxTokensPatch,
    };

    // Phase 6A (§3.3): Remove host `stop` field by default (delete key only; never set empty array)
    // so roleplay stop strings (e.g. `</content>`) cannot truncate authoring output.
    if (stopStringPolicy !== 'follow_host' && 'stop' in payload) {
      delete payload.stop;
    }

    if (beforeSendPayload) {
      payload = await beforeSendPayload(payload, signal);
      if (signal.aborted) {
        return { content: '', reasoning: '', aborted: true };
      }
      // Enforce stop-string policy after settings hook as well unless explicitly following host
      if (stopStringPolicy !== 'follow_host' && 'stop' in payload) {
        delete payload.stop;
      }
    }

    // Phase 7C (§5.2): Re-verify Chat Completion capability right before `sendRequest`
    // so an async host connection switch during hooks fails closed with 0 network requests!
    const preDispatchCap = this.checkCapability();
    if (!preDispatchCap.available) {
      const reason =
        preDispatchCap.reason ??
        '发送前检测到宿主连接已切离 Chat Completion 模式，已中止发送并保留草稿（0 次网络请求）。';
      imageHydration?.onHydrationResult?.({ status: 'failed', failureReason: reason });
      throw new ImageHydrationError('capability_lost', reason, true);
    }

    const activeService = this.getContextFn()!.ChatCompletionService!;
    const rawMessages = Array.isArray(payload.messages) ? payload.messages : [];
    let outboundPayload: ChatCompletionPayload | ChatCompletionOutboundPayload = payload;
    let sanitizedFinalPrompts: RolePrompt[] = rawMessages.map((m) => ({
      role: m.role,
      content:
        typeof m.content === 'string'
          ? stripImageAnchorToken(m.content, imageHydration?.anchorToken)
          : '',
    }));

    // Phase 7C (§5.2): Single-exit post-hook Fail-Closed multimodal hydration for ALL compat levels
    if (imageHydration && imageHydration.images.length > 0) {
      const { anchorToken, images, onHydrationResult } = imageHydration;
      let totalOccurrences = 0;
      let matchedIndex = -1;

      for (let i = 0; i < rawMessages.length; i++) {
        const msg = rawMessages[i];
        if (!msg || typeof msg.content !== 'string') {
          const reason =
            '多模态图片水合校验失败：发送前消息内容结构被外部脚本破坏（非纯字符串），已中止发送（0 次网络请求）并保留草稿。建议切换兼容级别为「标准」或检查预设脚本。';
          onHydrationResult?.({ status: 'failed', failureReason: reason });
          throw new ImageHydrationError('anchor_missing', reason, true);
        }
        const occ = countLiteralOccurrences(msg.content, anchorToken);
        if (occ > 0) {
          totalOccurrences += occ;
          if (matchedIndex === -1) {
            matchedIndex = i;
          }
        }
      }

      if (totalOccurrences === 0 || matchedIndex < 0) {
        const reason =
          '多模态图片水合校验失败：图片锚点在发送前丢失（可能被宿主钩子或预设脚本移除/改写），已中止发送（0 次网络请求）并保留输入框草稿与图片。建议将本对话兼容级别切换为「标准」、检查预设脚本，或移除图片改发纯文本。';
        onHydrationResult?.({ status: 'failed', failureReason: reason });
        throw new ImageHydrationError('anchor_missing', reason, true);
      }

      if (totalOccurrences > 1) {
        const reason = `多模态图片水合校验失败：图片锚点在发送前被复制出 ${totalOccurrences} 份，已中止发送（0 次网络请求）并保留输入框草稿与图片。建议将本对话兼容级别切换为「标准」、检查预设脚本，或移除图片改发纯文本。`;
        onHydrationResult?.({ status: 'failed', failureReason: reason });
        throw new ImageHydrationError('anchor_duplicated', reason, true);
      }

      const matchedMsg = rawMessages[matchedIndex];
      if (matchedMsg.role !== 'user') {
        const reason = `多模态图片水合校验失败：附图目标消息的角色在发送前被修改为「${matchedMsg.role}」（必须为 user），已中止发送（0 次网络请求）并保留输入框草稿与图片。建议将本对话兼容级别切换为「标准」或检查预设脚本。`;
        onHydrationResult?.({ status: 'failed', failureReason: reason });
        throw new ImageHydrationError('invalid_role', reason, true);
      }

      const cleanText = stripImageAnchorToken(matchedMsg.content, anchorToken);
      const parts: ChatCompletionContentPart[] = [
        {
          type: 'text',
          text: cleanText.trim().length > 0 ? cleanText : IMAGE_ONLY_FALLBACK_TEXT,
        },
        ...images.map(
          (img): ChatCompletionContentPart => ({
            type: 'image_url',
            image_url: { url: img.dataUrl },
          }),
        ),
      ];

      const wireMessages: ChatCompletionWireMessage[] = rawMessages.map((m, idx) =>
        idx === matchedIndex
          ? { role: 'user', content: parts }
          : { role: m.role, content: m.content },
      );

      outboundPayload = {
        ...payload,
        messages: wireMessages,
      };
      sanitizedFinalPrompts = rawMessages.map((m, idx) => ({
        role: m.role,
        content: idx === matchedIndex ? (cleanText.trim().length > 0 ? cleanText : IMAGE_ONLY_FALLBACK_TEXT) : m.content,
      }));
      onHydrationResult?.({
        status: 'hydrated',
        targetRole: 'user',
        targetIndex: matchedIndex,
      });
    }

    onBeforeNetworkDispatch?.(sanitizedFinalPrompts);

    const hasTrailingAssistantPrefill =
      outboundPayload.messages.length > 0 &&
      outboundPayload.messages[outboundPayload.messages.length - 1]?.role === 'assistant';

    let response: ChatCompletionExtractedData | ChatCompletionStreamFactory;
    try {
      // SillyTavern's untyped JS ChatCompletionService natively forwards OpenAI multimodal content part arrays
      response = await activeService.sendRequest(
        outboundPayload as unknown as ChatCompletionPayload,
        shouldStream,
        signal,
      );
    } catch (err) {
      if (signal.aborted) {
        return { content: '', reasoning: '', aborted: true };
      }
      if (
        imageHydration &&
        imageHydration.images.length > 0 &&
        hasTrailingAssistantPrefill &&
        looksLikeHttp400Error(err)
      ) {
        const rawErr = err instanceof Error ? err.message : String(err);
        throw new ImageHydrationError(
          'multimodal_prefill_400',
          `上游接口返回 HTTP 400：当前请求同时包含多模态附图与末尾 assistant 预填充消息（Gemini / Vertex 等接口可能拒绝该组合）。已保留你的草稿与图片，建议在预设中移除末尾预填充或启用预填桥接后重试。原始报错：${rawErr}`,
          false,
        );
      }
      throw err;
    }

    if (signal.aborted) {
      return { content: '', reasoning: '', aborted: true };
    }

    if (typeof response === 'function') {
      const generator = response();
      let content = '';
      let reasoning = '';
      let finishReason: string | undefined;

      try {
        for await (const chunk of generator) {
          if (signal.aborted) {
            break;
          }
          if (chunk && typeof chunk.text === 'string') {
            content = chunk.text;
          }
          if (chunk?.state && typeof chunk.state.reasoning === 'string') {
            reasoning = chunk.state.reasoning;
          }
          const chunkFinish = extractFinishReason(chunk);
          if (chunkFinish) {
            finishReason = chunkFinish;
          }
          onProgress?.({ content, reasoning });
        }
      } catch (err) {
        if (signal.aborted) {
          return { content, reasoning, aborted: true };
        }
        throw err;
      } finally {
        try {
          await generator.return?.(undefined);
        } catch {
          // Ignore cleanup errors when stream was already terminated by abort.
        }
      }

      if (signal.aborted) {
        return { content, reasoning, aborted: true };
      }

      if (isEmptyChannelOutput(content, reasoning)) {
        throw new Error('模型返回空响应或流内错误，请重试或检查当前连接配置。');
      }

      const truncatedByLength = isLengthFinishReason(finishReason);
      return {
        content,
        reasoning,
        aborted: false,
        ...(finishReason ? { finishReason } : {}),
        ...(truncatedByLength ? { truncatedByLength: true } : {}),
      };
    }

    const normalized = normalizeRawReply(response, ctx);
    if (isEmptyChannelOutput(normalized.content, normalized.reasoning)) {
      throw new Error('模型返回空响应，请重试或检查当前连接配置。');
    }

    const finishReason = extractFinishReason(response);
    const truncatedByLength = isLengthFinishReason(finishReason);
    onProgress?.(normalized);
    return {
      content: normalized.content,
      reasoning: normalized.reasoning,
      aborted: false,
      ...(finishReason ? { finishReason } : {}),
      ...(truncatedByLength ? { truncatedByLength: true } : {}),
    };
  }
}

export const defaultChatCompletionChannel = new ChatCompletionChannel();
