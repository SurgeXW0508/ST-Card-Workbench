import { describe, expect, it, vi } from 'vitest';
import type {
  ChatCompletionPayload,
  ChatCompletionStreamChunk,
  SillyTavernContext,
} from '@/types';
import { ChatCompletionChannel } from '@/services/chatCompletionChannel';

describe('ChatCompletionChannel (isolated public ChatCompletionService)', () => {
  it('uses ChatCompletionService without touching TavernHelper or World Info and normalizes streaming responses', async () => {
    const presetToGeneratePayload = vi.fn(
      async (
        preset: Record<string, unknown>,
        overridePreset?: Record<string, unknown>,
        overridePayload?: Partial<ChatCompletionPayload>,
      ) => ({
        model: overridePayload?.model,
        messages: overridePayload?.messages ?? [],
        stream: false, // SillyTavern quiet semantics force stream=false initially
        include_reasoning: false,
        chat_completion_source: 'mock-source',
        _presetKeys: Object.keys(preset).length + Object.keys(overridePreset ?? {}).length,
      }),
    );

    const returnSpy = vi.fn(async () => ({ value: undefined, done: true as const }));
    const sendRequest = vi.fn(async (payload: ChatCompletionPayload) => {
      expect(payload.stream).toBe(true);
      expect(payload.include_reasoning).toBe(true);
      expect(payload.model).toBe('mock-model');

      return () => {
        const chunks: ChatCompletionStreamChunk[] = [
          { text: 'Hello ', state: { reasoning: 'Think 1' } },
          { text: 'Hello Alice', state: { reasoning: 'Think 1 + 2' } },
        ];
        let idx = 0;
        const gen = {
          async next() {
            if (idx < chunks.length) {
              return { value: chunks[idx++], done: false as const };
            }
            return { value: undefined, done: true as const };
          },
          return: returnSpy,
          async throw(err: unknown) {
            throw err;
          },
          [Symbol.asyncIterator]() {
            return this;
          },
        } as unknown as AsyncGenerator<ChatCompletionStreamChunk, void, unknown>;
        return gen;
      };
    });

    const mockContext: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: true },
      getChatCompletionModel: () => 'mock-model',
      ChatCompletionService: {
        presetToGeneratePayload,
        sendRequest,
      },
    };

    const channel = new ChatCompletionChannel({ getContext: () => mockContext });
    const progressLog: Array<{ content: string; reasoning: string }> = [];
    const controller = new AbortController();

    const result = await channel.generate({
      orderedPrompts: [
        { role: 'system', content: 'Guide' },
        { role: 'user', content: 'Draft Alice' },
      ],
      signal: controller.signal,
      onProgress: (p) => progressLog.push({ ...p }),
    });

    expect(presetToGeneratePayload).toHaveBeenCalledWith(
      {},
      {},
      {
        model: 'mock-model',
        messages: [
          { role: 'system', content: 'Guide' },
          { role: 'user', content: 'Draft Alice' },
        ],
      },
    );
    expect(sendRequest).toHaveBeenCalledTimes(1);
    expect(returnSpy).toHaveBeenCalled();
    expect(progressLog).toEqual([
      { content: 'Hello ', reasoning: 'Think 1' },
      { content: 'Hello Alice', reasoning: 'Think 1 + 2' },
    ]);
    expect(result).toEqual({
      content: 'Hello Alice',
      reasoning: 'Think 1 + 2',
      aborted: false,
    });
  });

  it('normalizes non-streaming ChatCompletionService responses when host stream_openai is false', async () => {
    const sendRequest = vi.fn(async (payload: ChatCompletionPayload) => {
      expect(payload.stream).toBe(false);
      expect(payload.include_reasoning).toBe(true);
      return {
        content: 'Non-stream Alice outline',
        reasoning: 'Outline reasoning',
      };
    });

    const mockContext: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: false },
      getChatCompletionModel: () => 'mock-model',
      ChatCompletionService: {
        presetToGeneratePayload: async (_p, _o, payload) => ({
          messages: payload?.messages ?? [],
          model: payload?.model,
        }),
        sendRequest,
      },
    };

    const channel = new ChatCompletionChannel({ getContext: () => mockContext });
    const result = await channel.generate({
      orderedPrompts: [{ role: 'user', content: 'Hi' }],
      signal: new AbortController().signal,
    });

    expect(result).toEqual({
      content: 'Non-stream Alice outline',
      reasoning: 'Outline reasoning',
      aborted: false,
    });
  });

  it('aborts immediately before sendRequest if cancelled synchronously before first await resolves', async () => {
    let resolvePayload!: (val: ChatCompletionPayload) => void;
    const sendRequest = vi.fn();

    const mockContext: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: true },
      getChatCompletionModel: () => 'mock-model',
      ChatCompletionService: {
        presetToGeneratePayload: () =>
          new Promise<ChatCompletionPayload>((resolve) => {
            resolvePayload = resolve;
          }),
        sendRequest,
      },
    };

    const channel = new ChatCompletionChannel({ getContext: () => mockContext });
    const controller = new AbortController();

    const pending = channel.generate({
      orderedPrompts: [{ role: 'user', content: 'Test abort' }],
      signal: controller.signal,
    });

    // Abort synchronously BEFORE presetToGeneratePayload resolves
    controller.abort();
    resolvePayload({ messages: [{ role: 'user', content: 'Test abort' }] });

    const result = await pending;
    expect(result.aborted).toBe(true);
    expect(sendRequest).not.toHaveBeenCalled();
  });

  it('treats non-aborted empty content and empty reasoning as an explicit error (streaming & non-streaming)', async () => {
    const emptyStreamContext: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: true },
      getChatCompletionModel: () => 'mock-model',
      ChatCompletionService: {
        presetToGeneratePayload: async (_p, _o, payload) => ({
          messages: payload?.messages ?? [],
        }),
        sendRequest: async () =>
          async function* () {
            yield { text: '', state: { reasoning: '' } };
          },
      },
    };

    const streamChannel = new ChatCompletionChannel({ getContext: () => emptyStreamContext });
    await expect(
      streamChannel.generate({
        orderedPrompts: [{ role: 'user', content: 'Trigger empty stream' }],
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(/空响应/);

    const emptyNonStreamContext: SillyTavernContext = {
      mainApi: 'openai',
      chatCompletionSettings: { stream_openai: false },
      getChatCompletionModel: () => 'mock-model',
      ChatCompletionService: {
        presetToGeneratePayload: async (_p, _o, payload) => ({
          messages: payload?.messages ?? [],
        }),
        sendRequest: async () => ({ content: '   ', reasoning: '' }),
      },
    };

    const nonStreamChannel = new ChatCompletionChannel({ getContext: () => emptyNonStreamContext });
    await expect(
      nonStreamChannel.generate({
        orderedPrompts: [{ role: 'user', content: 'Trigger empty object' }],
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(/空响应/);
  });

  it('fails clearly in non-Chat-Completion mode or missing ChatCompletionService without falling back to TavernHelper', async () => {
    const textGenContext: SillyTavernContext = {
      mainApi: 'textgenerationwebui',
    };

    const channel = new ChatCompletionChannel({ getContext: () => textGenContext });
    const cap = channel.checkCapability();
    expect(cap.available).toBe(false);
    expect(cap.reason).toContain('Chat Completion');

    await expect(
      channel.generate({
        orderedPrompts: [{ role: 'user', content: 'Hello' }],
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(/Chat Completion/);
  });
});
