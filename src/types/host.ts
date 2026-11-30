import type { PromptRole, RolePrompt, WorkbenchHostSettings } from './models';

export type PresetPromptPosition =
  | { type: 'relative' }
  | { type: 'in_chat'; depth: number; order: number };

export interface PresetPrompt {
  id: string;
  name: string;
  enabled: boolean;
  position?: PresetPromptPosition;
  role?: PromptRole;
  content?: string;
}

export interface PresetSnapshot {
  name: string;
  prompts: readonly PresetPrompt[];
}

export interface GenerateRawOptions {
  generation_id: string;
  preset_name?: string;
  ordered_prompts: RolePrompt[];
  max_chat_history?: number;
  should_stream?: boolean;
  should_return_reasoning?: boolean;
  should_silence?: boolean;
}

export interface GenerateRawObjectResult {
  content?: string;
  reasoning?: string;
  reasoning_signature?: string;
}

export type GenerateRawResult = string | GenerateRawObjectResult;

export interface NormalizedGenerateResult {
  content: string;
  reasoning: string;
  reasoningSignature?: string;
}

export interface TavernHelperGlobal {
  generateRaw?: (options: GenerateRawOptions) => Promise<GenerateRawResult>;
  stopGenerationById?: (generationId: string) => void | Promise<void>;
  getPresetNames?: () => string[];
  getLoadedPresetName?: () => string;
  getPreset?: (target: string) => { prompts?: PresetPrompt[]; [key: string]: unknown } | null | undefined;
}

export interface SillyTavernEventSource {
  on: (event: string, listener: (...args: unknown[]) => void) => void;
  once?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener: (event: string, listener: (...args: unknown[]) => void) => void;
  off?: (event: string, listener: (...args: unknown[]) => void) => void;
}

export interface CharacterAttachmentPointer {
  url: string;
}

export interface SillyTavernExtensionSettings {
  character_attachments?: Record<string, CharacterAttachmentPointer[]>;
  st_card_workbench?: Partial<WorkbenchHostSettings>;
  [key: string]: unknown;
}

export interface SillyTavernContext {
  eventSource?: SillyTavernEventSource;
  eventTypes?: Record<string, string>;
  event_types?: Record<string, string>;
  extensionSettings?: SillyTavernExtensionSettings;
  saveSettingsDebounced?: () => void;
  getRequestHeaders?: (options?: { omitContentType?: boolean }) => Record<string, string>;
}

export interface SillyTavernGlobal {
  getContext: () => SillyTavernContext;
}

export interface ToastrGlobal {
  info?: (msg: string, title?: string) => void;
  success?: (msg: string, title?: string) => void;
  warning?: (msg: string, title?: string) => void;
  error?: (msg: string, title?: string) => void;
}
