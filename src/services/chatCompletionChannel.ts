import type {
  ChatCompletionExtractedData,
  ChatCompletionStreamFactory,
  RolePrompt,
  SillyTavernContext,
} from '@/types';
import { getHostContext } from './hostContext';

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
}

export interface ChannelGenerateResult {
  content: string;
  reasoning: string;
  aborted: boolean;
}

export interface ChatCompletionChannelDeps {
  getContext?: () => SillyTavernContext | null;
}

const CHAT_COMPLETION_API_TYPE = 'openai';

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

  public async generate(request: ChannelGenerateRequest): Promise<ChannelGenerateResult> {
    const { orderedPrompts, signal, onProgress } = request;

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

    const messages = orderedPrompts.map(({ role, content }) => ({ role, content }));

    // Build quiet-semantic base payload using empty preset override + active model + ordered messages.
    const basePayload = await service.presetToGeneratePayload(
      {},
      {},
      {
        model,
        messages,
      },
    );

    if (signal.aborted) {
      return { content: '', reasoning: '', aborted: true };
    }

    const payload = {
      ...basePayload,
      stream: shouldStream,
      include_reasoning: true,
    };

    let response: ChatCompletionExtractedData | ChatCompletionStreamFactory;
    try {
      response = await service.sendRequest(payload, true, signal);
    } catch (err) {
      if (signal.aborted) {
        return { content: '', reasoning: '', aborted: true };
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

      return { content, reasoning, aborted: false };
    }

    const normalized = normalizeChannelParts(response?.content, response?.reasoning);
    if (isEmptyChannelOutput(normalized.content, normalized.reasoning)) {
      throw new Error('模型返回空响应，请重试或检查当前连接配置。');
    }

    onProgress?.(normalized);
    return {
      content: normalized.content,
      reasoning: normalized.reasoning,
      aborted: false,
    };
  }
}

export const defaultChatCompletionChannel = new ChatCompletionChannel();
