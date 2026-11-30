import type {
  GenerateRawOptions,
  NormalizedGenerateResult,
  PresetPrompt,
  PresetSnapshot,
  RolePrompt,
  SillyTavernContext,
  SillyTavernEventSource,
  TavernHelperGlobal,
} from '@/types';
import { getHostContext } from './hostContext';

export const JS_GENERATION_STARTED = 'js_generation_started';
export const JS_STREAM_TOKEN_RECEIVED_FULLY = 'js_stream_token_received_fully';
export const JS_STREAM_TOKEN_RECEIVED_INCREMENTALLY = 'js_stream_token_received_incrementally';
export const JS_GENERATION_ENDED = 'js_generation_ended';

export interface TavernHelperBridgeDeps {
  getTavernHelper?: () => TavernHelperGlobal | null;
  getContext?: () => SillyTavernContext | null;
  createGenerationId?: () => string;
}

export interface StreamGenerateRequest {
  presetMode: 'in_use' | 'named';
  presetName?: string;
  orderedPrompts: RolePrompt[];
  onStarted?: (generationId: string) => void;
  onStreamFullText?: (fullText: string, generationId: string) => void;
}

export interface StreamGenerateOutcome {
  generationId: string;
  result: NormalizedGenerateResult;
}

function defaultGetTavernHelper(): TavernHelperGlobal | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.TavernHelper ?? null;
}

export function createWorkbenchGenerationId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `cw_${globalThis.crypto.randomUUID()}`;
  }
  const fallback = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `cw_${fallback}`;
}

export function normalizeGenerateRawResult(result: unknown): NormalizedGenerateResult {
  if (typeof result === 'string') {
    return {
      content: result,
      reasoning: '',
    };
  }

  if (result && typeof result === 'object') {
    const record = result as Record<string, unknown>;
    return {
      content: typeof record.content === 'string' ? record.content : '',
      reasoning: typeof record.reasoning === 'string' ? record.reasoning : '',
      reasoningSignature:
        typeof record.reasoning_signature === 'string' ? record.reasoning_signature : undefined,
    };
  }

  return {
    content: '',
    reasoning: '',
  };
}

function clonePresetPrompt(prompt: PresetPrompt): PresetPrompt {
  const clonedPosition = prompt.position
    ? prompt.position.type === 'in_chat'
      ? {
          type: 'in_chat' as const,
          depth: Number(prompt.position.depth ?? 0),
          order: Number(prompt.position.order ?? 100),
        }
      : { type: 'relative' as const }
    : undefined;

  return Object.freeze({
    id: String(prompt.id ?? ''),
    name: String(prompt.name ?? prompt.id ?? ''),
    enabled: Boolean(prompt.enabled),
    position: clonedPosition ? Object.freeze(clonedPosition) : undefined,
    role: prompt.role,
    content: typeof prompt.content === 'string' ? prompt.content : '',
  });
}

export class TavernHelperBridge {
  private readonly getTavernHelperFn: () => TavernHelperGlobal | null;
  private readonly getContextFn: () => SillyTavernContext | null;
  private readonly createGenerationIdFn: () => string;

  constructor(deps: TavernHelperBridgeDeps = {}) {
    this.getTavernHelperFn = deps.getTavernHelper ?? defaultGetTavernHelper;
    this.getContextFn = deps.getContext ?? getHostContext;
    this.createGenerationIdFn = deps.createGenerationId ?? createWorkbenchGenerationId;
  }

  public isAvailable(): boolean {
    const helper = this.getTavernHelperFn();
    return typeof helper?.generateRaw === 'function';
  }

  public getPresetNames(): string[] {
    const helper = this.getTavernHelperFn();
    if (typeof helper?.getPresetNames !== 'function') {
      return [];
    }
    try {
      const names = helper.getPresetNames();
      return Array.isArray(names)
        ? names.filter((name): name is string => typeof name === 'string' && name.length > 0)
        : [];
    } catch {
      return [];
    }
  }

  public getLoadedPresetName(): string {
    const helper = this.getTavernHelperFn();
    if (typeof helper?.getLoadedPresetName !== 'function') {
      return '';
    }
    try {
      const loaded = helper.getLoadedPresetName();
      return typeof loaded === 'string' ? loaded : '';
    } catch {
      return '';
    }
  }

  /**
   * Resolves the real preset name used for keying saved Preset Lens profiles.
   * For `'in_use'`, resolves via `getLoadedPresetName()`.
   */
  public resolvePresetName(mode: 'in_use' | 'named', selectedNamedPreset: string): string {
    if (mode === 'named' && selectedNamedPreset.trim()) {
      return selectedNamedPreset.trim();
    }
    return this.getLoadedPresetName();
  }

  /**
   * Returns a read-only deep-cloned preset snapshot without ever mutating SillyTavern presets.
   */
  public getReadOnlyPresetSnapshot(
    mode: 'in_use' | 'named',
    selectedNamedPreset = '',
  ): PresetSnapshot | null {
    const helper = this.getTavernHelperFn();
    if (typeof helper?.getPreset !== 'function') {
      return null;
    }

    const target = mode === 'named' && selectedNamedPreset.trim()
      ? selectedNamedPreset.trim()
      : 'in_use';
    const resolvedName = this.resolvePresetName(mode, selectedNamedPreset) || (target === 'in_use' ? 'in_use' : target);

    try {
      const raw = helper.getPreset(target);
      if (!raw || !Array.isArray(raw.prompts)) {
        return null;
      }

      const clonedPrompts = Object.freeze(raw.prompts.map(clonePresetPrompt));
      return Object.freeze({
        name: resolvedName,
        prompts: clonedPrompts,
      });
    } catch {
      return null;
    }
  }

  /**
   * Executes silent streaming generation via `window.TavernHelper.generateRaw`,
   * attaching a temporary `eventSource` listener filtered strictly by `generationId`
   * and guaranteeing listener cleanup in `finally`.
   */
  public async generateWithStreaming(request: StreamGenerateRequest): Promise<StreamGenerateOutcome> {
    const helper = this.getTavernHelperFn();
    if (typeof helper?.generateRaw !== 'function') {
      throw new Error(
        '未检测到 TavernHelper (JS-Slash-Runner)。请确认已安装并启用酒馆助手扩展后再发起生成。',
      );
    }

    const generationId = this.createGenerationIdFn();
    const context = this.getContextFn();
    const eventSource: SillyTavernEventSource | undefined = context?.eventSource;

    const onStream = (...args: unknown[]) => {
      const fullText = args[0];
      const incomingId = args[1];
      if (incomingId !== generationId) {
        return;
      }
      if (typeof fullText === 'string') {
        request.onStreamFullText?.(fullText, generationId);
      }
    };

    const presetName = request.presetMode === 'named' && request.presetName?.trim()
      ? request.presetName.trim()
      : 'in_use';

    // Explicitly omit `user_input` so `ordered_prompts` is dispatched verbatim with no duplicate user turn.
    const options: GenerateRawOptions = {
      generation_id: generationId,
      preset_name: presetName,
      ordered_prompts: request.orderedPrompts.map(({ role, content }) => ({ role, content })),
      max_chat_history: 0,
      should_stream: true,
      should_return_reasoning: true,
      should_silence: true,
    };

    request.onStarted?.(generationId);
    eventSource?.on(JS_STREAM_TOKEN_RECEIVED_FULLY, onStream);

    try {
      const rawResult = await helper.generateRaw(options);
      return {
        generationId,
        result: normalizeGenerateRawResult(rawResult),
      };
    } finally {
      eventSource?.removeListener(JS_STREAM_TOKEN_RECEIVED_FULLY, onStream);
    }
  }

  public async stopGeneration(generationId: string): Promise<void> {
    if (!generationId) return;
    const helper = this.getTavernHelperFn();
    if (typeof helper?.stopGenerationById !== 'function') {
      return;
    }
    try {
      await helper.stopGenerationById(generationId);
    } catch {
      // Stop is best-effort if the generation already settled.
    }
  }
}

export const defaultTavernHelperBridge = new TavernHelperBridge();
