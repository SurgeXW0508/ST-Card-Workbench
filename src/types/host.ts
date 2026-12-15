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

export type TavernRegexSource =
  | 'user_input'
  | 'ai_output'
  | 'slash_command'
  | 'world_info'
  | 'reasoning';

export type TavernRegexDestination = 'display' | 'prompt';

export interface TavernRegexFormatOptions {
  depth?: number;
  character_name?: string;
}

/**
 * Read-only TavernHelper preset & regex inspection contract.
 * Generation uses SillyTavern's ChatCompletionService; card/worldbook IO uses native endpoints.
 */
export interface TavernHelperGlobal {
  getPresetNames?: () => string[];
  getLoadedPresetName?: () => string;
  getPreset?: (target: string) => { prompts?: PresetPrompt[]; [key: string]: unknown } | null | undefined;
  getGlobalWorldbookNames?: () => string[];
  formatAsTavernRegexedString?: (
    text: string,
    source: TavernRegexSource,
    destination: TavernRegexDestination,
    options?: TavernRegexFormatOptions,
  ) => string;
}

export interface ChatCompletionSettings {
  stream_openai?: boolean;
  chat_completion_source?: string;
  openai_max_context?: number;
  openai_max_tokens?: number;
  max_tokens?: number;
  [key: string]: unknown;
}

export interface ChatCompletionExtractedData {
  content?: string;
  reasoning?: string;
  finish_reason?: string;
  finishReason?: string;
  choices?: Array<{ finish_reason?: string; [key: string]: unknown }>;
  [key: string]: unknown;
}

export interface ChatCompletionStreamChunk {
  text?: string;
  swipes?: string[];
  finish_reason?: string;
  finishReason?: string;
  choices?: Array<{ finish_reason?: string; [key: string]: unknown }>;
  state?: {
    reasoning?: string;
    finish_reason?: string;
    finishReason?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export type ChatCompletionStreamFactory = () => AsyncGenerator<ChatCompletionStreamChunk, void, unknown>;

export type ChatCompletionContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface ChatCompletionWireMessage {
  role: PromptRole;
  content: string | ChatCompletionContentPart[];
}

export interface ChatCompletionPayload {
  stream?: boolean;
  messages: RolePrompt[];
  model?: string;
  max_tokens?: number;
  include_reasoning?: boolean;
  [key: string]: unknown;
}

export interface ChatCompletionOutboundPayload extends Omit<ChatCompletionPayload, 'messages'> {
  messages: ChatCompletionWireMessage[];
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

export interface HostChatMessage {
  name?: string;
  is_user?: boolean;
  is_system?: boolean;
  mes?: string;
  send_date?: string | number;
  swipe_id?: number;
  swipes?: string[];
  variables?: Array<Record<string, unknown> | null | undefined>;
  extra?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface WIGlobalScanData {
  trigger: string;
  personaDescription: string;
  characterDescription: string;
  characterPersonality: string;
  characterDepthPrompt: string;
  scenario: string;
  creatorNotes: string;
}

export interface WIPromptEntrySource {
  world: string;
  uid: number | string;
  content: string;
}

export interface WIPromptExampleSource extends WIPromptEntrySource {
  position: number;
}

export interface WIPromptDepthSource {
  depth: number;
  role: number;
  entries: WIPromptEntrySource[];
}

export interface WIPromptEntrySources {
  version: 1;
  before: WIPromptEntrySource[];
  after: WIPromptEntrySource[];
  anBefore: WIPromptEntrySource[];
  anAfter: WIPromptEntrySource[];
  examples: WIPromptExampleSource[];
  depth: WIPromptDepthSource[];
  outlets: Record<string, WIPromptEntrySource[]>;
}

export interface WIActivatedEntryLike {
  world?: string;
  uid?: number | string;
  comment?: string;
  content?: string;
  constant?: boolean;
  disable?: boolean;
  key?: string[];
  keysecondary?: string[];
  position?: number;
  depth?: number;
  role?: number;
  order?: number;
  outletName?: string;
  scanDepth?: number | null;
  [key: string]: unknown;
}

export interface WIPromptResult {
  worldInfoString?: string;
  worldInfoBefore?: string;
  worldInfoAfter?: string;
  worldInfoExamples?: Array<{ position?: number; content?: string }>;
  EMEntries?: Array<{ position?: number; content?: string }>;
  worldInfoDepth?: Array<{ depth?: number; role?: number; entries?: string[] }>;
  WIDepthEntries?: Array<{ depth?: number; role?: number; entries?: string[] }>;
  anBefore?: string[];
  ANBeforeEntries?: string[];
  anAfter?: string[];
  ANAfterEntries?: string[];
  outletEntries?: Record<string, string[]>;
  allActivatedEntries?: Set<WIActivatedEntryLike> | WIActivatedEntryLike[];
  promptEntrySources?: WIPromptEntrySources;
}

export interface HostWorldInfoSettingsSnapshot {
  sensitive?: boolean;
  whole?: boolean;
  globalSelect: string[];
  includeNames?: boolean;
  depth?: number;
}

export interface HostExtensionPromptEntry {
  value?: string;
  position?: number;
  depth?: number;
  scan?: boolean;
  role?: number;
  filter?: (...args: unknown[]) => unknown;
  [key: string]: unknown;
}

export interface SillyTavernExtensionSettings {
  character_attachments?: Record<string, CharacterAttachmentPointer[]>;
  character_allowed_regex?: string[];
  st_card_workbench?: LegacyHostWorkbenchSettings;
  /** Strictly read-only inspection of host World Info global settings; NEVER mutate! */
  world_info?: {
    globalSelect?: string[];
    includeNames?: boolean;
    depth?: number;
    [key: string]: unknown;
  };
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
  /** Strictly read-only inspection of host global variables; NEVER mutate! */
  variables?: {
    global?: Record<string, unknown>;
    [key: string]: unknown;
  };
  /** Strictly read-only inspection of host regex rules; NEVER mutate! */
  regex?: unknown[];
  [key: string]: unknown;
}

export interface SubstituteParamsOptions {
  name1Override?: string;
  name2Override?: string;
  original?: string;
  groupOverride?: string;
  replaceCharacterCard?: boolean;
  dynamicMacros?: Record<string, unknown>;
  postProcessFn?: (value: string) => string;
}

export interface SillyTavernContext {
  mainApi?: string;
  characters?: RawCharacterCard[];
  characterId?: number | string;
  groupId?: string | null;
  groups?: Array<{ id?: string; name?: string; chat_id?: string; [key: string]: unknown }>;
  chat?: HostChatMessage[];
  chatId?: string;
  getCurrentChatId?: () => string | undefined;
  chatMetadata?: Record<string, unknown>;
  extensionPrompts?: Record<string, HostExtensionPromptEntry | undefined>;
  worldInfoSettings?: {
    world_info?: { globalSelect?: string[]; [key: string]: unknown };
    world_info_include_names?: boolean;
    world_info_depth?: number;
    world_info_match_whole_words?: boolean;
    world_info_case_sensitive?: boolean;
    globalSelect?: string[];
    includeNames?: boolean;
    depth?: number;
    [key: string]: unknown;
  };
  name1?: string;
  name2?: string;
  maxContext?: number;
  getTokenCountAsync?: (text: string, padding?: number) => Promise<number>;
  substituteParams?: (content: string, options?: SubstituteParamsOptions) => string;
  streamingProcessor?: { isFinished?: boolean; isStopped?: boolean; [key: string]: unknown } | null;
  powerUserSettings?: {
    persona_description?: string;
    reasoning?: {
      prefix?: string;
      suffix?: string;
      auto_parse?: boolean;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  ChatCompletionService?: ChatCompletionServiceApi;
  extractMessageFromData?: (data: unknown, activeApi: string) => string;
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
  reloadCurrentChat?: () => Promise<void>;
  saveChat?: () => Promise<boolean | void>;
  executeSlashCommandsWithOptions?: (
    command: string,
    options?: Record<string, unknown>,
  ) => Promise<unknown>;
  executeSlashCommands?: (command: string) => Promise<unknown>;
  getWorldInfoPrompt?: (
    chat: string[],
    maxContext: number,
    isDryRun: boolean,
    globalScanData: WIGlobalScanData,
  ) => Promise<WIPromptResult>;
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
