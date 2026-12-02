import type { RawCharacterCard, RawWorldbookData } from './assets';
import type { PromptRole, RolePrompt, StorageMode, WorkbenchHostSettings } from './models';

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

/**
 * Read-only TavernHelper preset inspection contract.
 * Generation uses SillyTavern's ChatCompletionService; card/worldbook IO uses native endpoints.
 */
export interface TavernHelperGlobal {
  getPresetNames?: () => string[];
  getLoadedPresetName?: () => string;
  getPreset?: (target: string) => { prompts?: PresetPrompt[]; [key: string]: unknown } | null | undefined;
}

export interface ChatCompletionSettings {
  stream_openai?: boolean;
  chat_completion_source?: string;
  [key: string]: unknown;
}

export interface ChatCompletionExtractedData {
  content?: string;
  reasoning?: string;
}

export interface ChatCompletionStreamChunk {
  text?: string;
  swipes?: string[];
  state?: {
    reasoning?: string;
    [key: string]: unknown;
  };
}

export type ChatCompletionStreamFactory = () => AsyncGenerator<ChatCompletionStreamChunk, void, unknown>;

export interface ChatCompletionPayload {
  stream?: boolean;
  messages: RolePrompt[];
  model?: string;
  include_reasoning?: boolean;
  [key: string]: unknown;
}

export interface ChatCompletionServiceApi {
  TYPE?: string;
  presetToGeneratePayload: (
    preset: Record<string, unknown>,
    overridePreset?: Record<string, unknown>,
    overridePayload?: Partial<ChatCompletionPayload> & Record<string, unknown>,
  ) => Promise<ChatCompletionPayload>;
  sendRequest: (
    data: ChatCompletionPayload,
    extractData?: boolean,
    signal?: AbortSignal | null,
  ) => Promise<ChatCompletionExtractedData | ChatCompletionStreamFactory>;
}

export interface SillyTavernEventSource {
  on: (event: string, listener: (...args: unknown[]) => void) => void;
  once?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener: (event: string, listener: (...args: unknown[]) => void) => void;
  off?: (event: string, listener: (...args: unknown[]) => void) => void;
  emit?: (event: string, ...args: unknown[]) => Promise<void> | void;
}

export interface CharacterAttachmentPointer {
  url: string;
}

export interface LegacyHostWorkbenchSettings extends Partial<WorkbenchHostSettings> {
  /** Legacy field read-only fallback for users upgrading before localStorage migration */
  storageMode?: StorageMode;
}

export interface SillyTavernExtensionSettings {
  character_attachments?: Record<string, CharacterAttachmentPointer[]>;
  character_allowed_regex?: string[];
  st_card_workbench?: LegacyHostWorkbenchSettings;
  /** Strictly read-only inspection of TavernHelper character script enablement; NEVER mutate! */
  tavern_helper?: {
    script?: {
      enabled?: {
        characters?: string[] | Record<string, boolean>;
        [key: string]: unknown;
      };
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface SillyTavernContext {
  mainApi?: string;
  characters?: RawCharacterCard[];
  characterId?: number | string;
  groupId?: string | null;
  ChatCompletionService?: ChatCompletionServiceApi;
  chatCompletionSettings?: ChatCompletionSettings;
  getChatCompletionModel?: (settings?: ChatCompletionSettings | null) => string;
  eventSource?: SillyTavernEventSource;
  eventTypes?: Record<string, string>;
  event_types?: Record<string, string>;
  extensionSettings?: SillyTavernExtensionSettings;
  saveSettingsDebounced?: () => void;
  getRequestHeaders?: (options?: { omitContentType?: boolean }) => Record<string, string>;
  getCharacters?: () => Promise<void>;
  getOneCharacter?: (avatar: string) => Promise<void>;
  selectCharacterById?: (id: number | string, options?: { switchMenu?: boolean }) => Promise<void>;
  saveWorldInfo?: (name: string, data: RawWorldbookData, immediately?: boolean) => Promise<void>;
  reloadWorldInfoEditor?: (name: string) => void;
  updateWorldInfoList?: () => Promise<void>;
  getWorldInfoNames?: () => string[];
  convertCharacterBook?: (characterBook: Record<string, unknown>) => RawWorldbookData;
  constants?: {
    unset?: string;
  };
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
