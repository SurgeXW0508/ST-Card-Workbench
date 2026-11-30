import { describe, expect, it, vi } from 'vitest';
import type { SillyTavernContext, SillyTavernEventSource, TavernHelperGlobal } from '@/types';
import {
  JS_STREAM_TOKEN_RECEIVED_FULLY,
  normalizeGenerateRawResult,
  TavernHelperBridge,
} from '@/services/tavernHelperBridge';

function createMockEventSource() {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  const eventSource: SillyTavernEventSource = {
    on(event, fn) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(fn);
    },
    removeListener(event, fn) {
      listeners.get(event)?.delete(fn);
    },
  };

  return {
    eventSource,
    emit(event: string, ...args: unknown[]) {
      for (const fn of Array.from(listeners.get(event) ?? [])) {
        fn(...args);
      }
    },
    listenerCount(event: string): number {
      return listeners.get(event)?.size ?? 0;
    },
  };
}

describe('TavernHelperBridge', () => {
  it('filters stream tokens strictly by generationId and removes eventSource listener in finally on success', async () => {
    const bus = createMockEventSource();
    const mockContext: SillyTavernContext = { eventSource: bus.eventSource };

    let capturedOptions: Record<string, unknown> | null = null;
    const mockHelper: TavernHelperGlobal = {
      generateRaw: vi.fn(async (options) => {
        capturedOptions = options as unknown as Record<string, unknown>;
        // Emit foreign stream events that MUST be ignored
        bus.emit(JS_STREAM_TOKEN_RECEIVED_FULLY, 'FOREIGN_CHAT_STREAM', 'other_gen_999');
        bus.emit(JS_STREAM_TOKEN_RECEIVED_FULLY, 'Part 1', options.generation_id);
        bus.emit(JS_STREAM_TOKEN_RECEIVED_FULLY, 'Part 1 + Part 2', options.generation_id);
        bus.emit(JS_STREAM_TOKEN_RECEIVED_FULLY, 'ANOTHER_FOREIGN', 'another_gen');
        return {
          content: 'Part 1 + Part 2 (Final)',
          reasoning: 'Step-by-step thought process',
          reasoning_signature: 'sig_mock_1',
        };
      }),
    };

    const bridge = new TavernHelperBridge({
      getTavernHelper: () => mockHelper,
      getContext: () => mockContext,
      createGenerationId: () => 'cw_fixed_gen_1',
    });

    const receivedChunks: string[] = [];
    const startedIds: string[] = [];

    const outcome = await bridge.generateWithStreaming({
      presetMode: 'in_use',
      orderedPrompts: [
        { role: 'system', content: 'System guide' },
        { role: 'user', content: 'Hello Alice' },
      ],
      onStarted: (id) => startedIds.push(id),
      onStreamFullText: (text) => receivedChunks.push(text),
    });

    expect(startedIds).toEqual(['cw_fixed_gen_1']);
    expect(receivedChunks).toEqual(['Part 1', 'Part 1 + Part 2']);
    expect(outcome.generationId).toBe('cw_fixed_gen_1');
    expect(outcome.result).toEqual({
      content: 'Part 1 + Part 2 (Final)',
      reasoning: 'Step-by-step thought process',
      reasoningSignature: 'sig_mock_1',
    });

    // Verify `user_input` was NOT passed so TavernHelper sends `ordered_prompts` verbatim
    expect(capturedOptions).not.toBeNull();
    expect('user_input' in capturedOptions!).toBe(false);
    expect(capturedOptions!.should_stream).toBe(true);
    expect(capturedOptions!.should_return_reasoning).toBe(true);
    expect(capturedOptions!.should_silence).toBe(true);
    expect(capturedOptions!.max_chat_history).toBe(0);

    // Zero lingering listeners after completion
    expect(bus.listenerCount(JS_STREAM_TOKEN_RECEIVED_FULLY)).toBe(0);
  });

  it('cleans up eventSource listener in finally when generateRaw rejects', async () => {
    const bus = createMockEventSource();
    const mockContext: SillyTavernContext = { eventSource: bus.eventSource };

    const mockHelper: TavernHelperGlobal = {
      generateRaw: vi.fn(async () => {
        expect(bus.listenerCount(JS_STREAM_TOKEN_RECEIVED_FULLY)).toBe(1);
        throw new Error('Mock upstream error');
      }),
    };

    const bridge = new TavernHelperBridge({
      getTavernHelper: () => mockHelper,
      getContext: () => mockContext,
      createGenerationId: () => 'cw_err_gen',
    });

    await expect(
      bridge.generateWithStreaming({
        presetMode: 'named',
        presetName: 'Mock-Preset',
        orderedPrompts: [{ role: 'user', content: 'Test' }],
      }),
    ).rejects.toThrow('Mock upstream error');

    expect(bus.listenerCount(JS_STREAM_TOKEN_RECEIVED_FULLY)).toBe(0);
  });

  it('calls stopGenerationById and cleans up listener when stopped mid-stream', async () => {
    const bus = createMockEventSource();
    const mockContext: SillyTavernContext = { eventSource: bus.eventSource };

    let resolveRaw!: (val: string) => void;
    const stopGenerationById = vi.fn((genId: string) => {
      resolveRaw(`Stopped cleanly for ${genId}`);
    });

    const mockHelper: TavernHelperGlobal = {
      generateRaw: vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveRaw = resolve;
          }),
      ),
      stopGenerationById,
    };

    const bridge = new TavernHelperBridge({
      getTavernHelper: () => mockHelper,
      getContext: () => mockContext,
      createGenerationId: () => 'cw_stop_gen',
    });

    const chunks: string[] = [];
    const pending = bridge.generateWithStreaming({
      presetMode: 'in_use',
      orderedPrompts: [{ role: 'user', content: 'Write a long outline' }],
      onStreamFullText: (text) => chunks.push(text),
    });

    expect(bus.listenerCount(JS_STREAM_TOKEN_RECEIVED_FULLY)).toBe(1);
    bus.emit(JS_STREAM_TOKEN_RECEIVED_FULLY, 'Partial draft...', 'cw_stop_gen');

    await bridge.stopGeneration('cw_stop_gen');
    const outcome = await pending;

    expect(stopGenerationById).toHaveBeenCalledWith('cw_stop_gen');
    expect(chunks).toEqual(['Partial draft...']);
    expect(outcome.result.content).toBe('Stopped cleanly for cw_stop_gen');
    expect(bus.listenerCount(JS_STREAM_TOKEN_RECEIVED_FULLY)).toBe(0);
  });

  it('handles missing TavernHelper gracefully without throwing on inspection APIs', async () => {
    const bridge = new TavernHelperBridge({
      getTavernHelper: () => null,
      getContext: () => null,
    });

    expect(bridge.isAvailable()).toBe(false);
    expect(bridge.getPresetNames()).toEqual([]);
    expect(bridge.getLoadedPresetName()).toBe('');
    expect(bridge.getReadOnlyPresetSnapshot('in_use')).toBeNull();
    await expect(bridge.stopGeneration('cw_noop')).resolves.toBeUndefined();

    await expect(
      bridge.generateWithStreaming({
        presetMode: 'in_use',
        orderedPrompts: [{ role: 'user', content: 'Hi' }],
      }),
    ).rejects.toThrow(/TavernHelper/);
  });

  it('returns frozen read-only preset snapshots keyed by getLoadedPresetName for in_use', () => {
    const rawPreset = {
      prompts: [
        { id: 'main', name: 'Main', enabled: true, role: 'system' as const, content: 'ORIGINAL' },
      ],
    };

    const mockHelper: TavernHelperGlobal = {
      generateRaw: vi.fn(),
      getPresetNames: () => ['Preset-Alpha', 'Preset-Beta'],
      getLoadedPresetName: () => 'Preset-Alpha',
      getPreset: vi.fn(() => rawPreset),
    };

    const bridge = new TavernHelperBridge({
      getTavernHelper: () => mockHelper,
    });

    const snapshot = bridge.getReadOnlyPresetSnapshot('in_use');
    expect(snapshot).not.toBeNull();
    expect(snapshot!.name).toBe('Preset-Alpha');
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot!.prompts)).toBe(true);
    expect(Object.isFrozen(snapshot!.prompts[0])).toBe(true);

    // Mutating host raw object afterward does not mutate captured snapshot
    rawPreset.prompts[0].content = 'MUTATED_EXTERNALLY';
    expect(snapshot!.prompts[0].content).toBe('ORIGINAL');
  });

  it('normalizes both string and object generateRaw return values', () => {
    expect(normalizeGenerateRawResult('Plain text')).toEqual({
      content: 'Plain text',
      reasoning: '',
    });
    expect(
      normalizeGenerateRawResult({
        content: 'Answer',
        reasoning: 'Thoughts',
        reasoning_signature: 'sig_123',
      }),
    ).toEqual({
      content: 'Answer',
      reasoning: 'Thoughts',
      reasoningSignature: 'sig_123',
    });
    expect(normalizeGenerateRawResult(null)).toEqual({
      content: '',
      reasoning: '',
    });
  });
});
