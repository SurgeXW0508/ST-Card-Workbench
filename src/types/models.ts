import type { AuthoringMode, CardBinding, StagingDiffItem } from './assets';

export type PromptRole = 'system' | 'user' | 'assistant';

export type PromptPlacement = 'before_history' | 'after_history' | 'post_user';

export type QuickPromptAction = 'fill' | 'send';

export interface QuickPromptCapsule {
  id: string;
  label: string;
  prompt: string;
  action: QuickPromptAction;
}

export interface PromptPack {
  id: string;
  name: string;
  category: string;
  description?: string;
  enabled: boolean;
  order: number;
  role: PromptRole;
  placement: PromptPlacement;
  content: string;
  quickPrompts: QuickPromptCapsule[];
  builtin?: boolean;
  updatedAt: number;
}

export interface PresetLensProfile {
  presetName: string;
  /** Prompt IDs explicitly enabled inside the workbench for this preset */
  selectedPromptIds: string[];
  updatedAt: number;
}

export type WorkbenchMessageStatus = 'streaming' | 'done' | 'stopped' | 'error';

export type WorkbenchMessageKind = 'chat' | 'read_result';

export type ReferenceDocFileType = 'txt' | 'md' | 'csv' | 'docx';

export interface ReferenceDocAttachment {
  id: string;
  fileName: string;
  fileType: ReferenceDocFileType;
  encoding?: string;
  charCount: number;
  content: string;
  /** Manual context fold toggle for this attachment (default false = full text in prompt) */
  collapsed?: boolean;
}

export interface WorkbenchMessage {
  id: string;
  role: PromptRole;
  content: string;
  reasoning?: string;
  createdAt: number;
  status?: WorkbenchMessageStatus;
  errorMessage?: string;
  /** Phase 2 optional fields (schemaVersion: 1 backward compatible) */
  kind?: WorkbenchMessageKind;
  readSummary?: string;
  readTurnRootId?: string;
  patchSummary?: string;
  protocolNotice?: string;
  /** Phase 5A optional fields (schemaVersion: 1 backward compatible) */
  /** Explicit user toggle for folding/expanding `read_result` in prompt context */
  collapsedInContext?: boolean;
  /** Normalized finish_reason reported by ChatCompletionService (e.g. 'stop', 'length', 'max_tokens') */
  finishReason?: string;
  /** True when response ended due to output length limit (`finish_reason === 'length' | 'max_tokens'`) */
  truncatedByLength?: boolean;
  /** Immutable generation target used to validate an appended protocol fragment. */
  continuationScope?: string;
  /** Local reference documents attached to a user turn */
  attachments?: ReferenceDocAttachment[];
}

export interface ThreadSummary {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
  /** Phase 2 optional card binding metadata for zero-load card switching */
  boundCardAvatar?: string;
  boundCardName?: string;
}

export interface ThreadsIndexDocument {
  schemaVersion: 1;
  activeThreadId: string | null;
  threads: ThreadSummary[];
}

export interface ThreadDocument {
  schemaVersion: 1;
  id: string;
  title: string;
  updatedAt: number;
  messages: WorkbenchMessage[];
  /** Phase 2 optional fields (schemaVersion: 1 backward compatible) */
  boundCard?: CardBinding | null;
  authoringMode?: AuthoringMode;
  stagingDiff?: StagingDiffItem[];
  /** Phase 5A optional thread-mounted Authoring Blueprint ID (injected into Slot 6 after_history) */
  activeBlueprintId?: string | null;
}

export type ScratchpadStatus = 'confirmed' | 'proposed' | 'open' | 'rejected';

export interface ScratchpadItem {
  id: string;
  title: string;
  content: string;
  /** Phase 5A 4-state partition (`confirmed` can optionally mount into Slot 4) */
  status?: ScratchpadStatus;
  sourceThreadId?: string;
  updatedAt: number;
}

export interface AuthoringBlueprint {
  id: string;
  name: string;
  description?: string;
  content: string;
  updatedAt: number;
}

export interface ContextBudgetSettings {
  /** One-click pass-through mode disabling soft truncation on read/catalog/diagnostics while preserving nonce boundaries */
  unlimitedPassThrough: boolean;
  /** Soft character limit for `<cw_read>` per hop (ignored when `unlimitedPassThrough` is true) */
  readMaxChars: number;
  /** Soft character limit for resident card catalog (ignored when `unlimitedPassThrough` is true) */
  catalogMaxChars: number;
  /** Soft character limit for MVU variable summary inside catalog (ignored when `unlimitedPassThrough` is true) */
  mvuSummaryMaxChars: number;
  /** Soft character limit for live-audition diagnostic summary (ignored when `unlimitedPassThrough` is true) */
  diagnosticsMaxChars: number;
  /** Recent user turns whose `<cw_read>` results stay expanded in context (`null` = retain all) */
  retainRecentReadTurns: number | null;
  /** Optional workbench-only `max_tokens` payload override (`null` = follow host active connection; never mutates host presets) */
  maxOutputTokensOverride: number | null;
}

export type StorageMode = 'server_files' | 'indexeddb';

export type PresetSourceMode = 'in_use' | 'named';

export type WorkbenchLayoutMode = 'full' | 'docked';

export type DockedWidthPreset = 'compact' | 'standard' | 'wide';

export type WorkbenchTab = 'chat' | 'assets' | 'diff' | 'preview' | 'audition' | 'config';

export type WorkbenchRightTab = 'assets' | 'diff' | 'preview' | 'audition' | 'config';

export type ConfigSubTab = 'packs' | 'blueprints' | 'manuals' | 'preset' | 'scratchpad';

export type AssetSubTab = 'card' | 'worldbook' | 'regex' | 'scripts' | 'mvu' | 'audit' | 'snapshots';

export interface MvuCdnPreference {
  /** Preferred jsDelivr mirror host (e.g. testingcf.jsdelivr.net / gcore.jsdelivr.net / cdn.jsdelivr.net) */
  cdnHost: string;
  /** Optional custom HTTPS URL prefix overriding default jsDelivr gh path */
  customPrefix?: string;
  /** Whether Sandbox Preview is allowed to load external CDN helper libraries (jQuery/Lodash/Tailwind/Vue) */
  allowSandboxCdn?: boolean;
}

export interface WorkbenchConfigDocument {
  schemaVersion: 1;
  storageMode: StorageMode;
  presetSourceMode: PresetSourceMode;
  selectedNamedPreset: string;
  presetProfiles: Record<string, PresetLensProfile>;
  promptPacks: PromptPack[];
  scratchpad: ScratchpadItem[];
  /** Phase 3 optional one-time seeding ledger so new built-in packs seed once and deleted built-ins never resurrect */
  seededBuiltinPackIds?: string[];
  /** Phase 3 optional CDN mirror & sandbox external-lib preferences */
  mvuCdnPreference?: MvuCdnPreference;
  /** Phase 5A optional editable Authoring Blueprints library (factory default empty `[]`) */
  authoringBlueprints?: AuthoringBlueprint[];
  /** Phase 5A optional user overrides for built-in `<cw_read>` on-demand manuals (`manualId -> content`) */
  manualOverrides?: Record<string, string>;
  /** Phase 5A optional context budget & output guard settings */
  contextBudget?: ContextBudgetSettings;
  /** Phase 5A optional toggle to mount `confirmed` Scratchpad items into Slot 4 */
  mountConfirmedScratchpad?: boolean;
}

export interface WorkbenchHostSettings {
  enabled: boolean;
  layoutMode: WorkbenchLayoutMode;
}

export interface RolePrompt {
  role: PromptRole;
  content: string;
}

export type AssembledPromptSource =
  | 'preset_pre'
  | 'pack_before_history'
  | 'protocol_guide'
  | 'confirmed_scratchpad'
  | 'card_catalog'
  | 'history'
  | 'blueprint'
  | 'pack_after_history'
  | 'user_input'
  | 'preset_post'
  | 'pack_post_user';

export interface AssembledPromptItem extends RolePrompt {
  source: AssembledPromptSource;
  sourceBadge: 'Preset' | 'Pack' | 'Protocol' | 'Scratchpad' | 'Card' | 'History' | 'Blueprint' | 'User';
  sourceName: string;
  placementLabel: string;
  charCount: number;
  estimatedTokens: number;
}

export interface AssembledPromptResult {
  orderedPrompts: RolePrompt[];
  items: AssembledPromptItem[];
  totalChars: number;
  estimatedTokens: number;
}
