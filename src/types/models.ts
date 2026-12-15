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

export interface CustomQuickPrompt extends QuickPromptCapsule {
  /** Optional short note/category for grouping in the Quick Prompt Manager */
  category?: string;
  updatedAt: number;
}

export interface QuickPromptBarPrefs {
  /** Ordered quick-prompt keys (`pack:<packId>:<capsuleId>` or `custom:<id>`) */
  order?: string[];
  /** Keys hidden from the chat quick-prompt bar (preserves underlying pack capsules) */
  hiddenKeys?: string[];
  /** Max visible capsules shown directly in the bar before overflowing to "更多" (`null` = unlimited) */
  maxVisible?: number | null;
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

/** Phase 7C (§5.1): Lightweight persisted metadata for ephemeral single-turn multimodal images (ZERO Base64) */
export interface ImageAttachmentMeta {
  id: string;
  fileName: string;
  mimeType: string;
  width: number;
  height: number;
  bytes: number;
  estimatedTokens: number;
}

/** Phase 7C (§5.1): In-memory only image payload held in composer draft or ephemeral TurnImageCache */
export interface EphemeralTurnImage {
  meta: ImageAttachmentMeta;
  dataUrl: string;
}

export interface LastSentImageHydrationInfo {
  status: 'none' | 'hydrated' | 'failed';
  targetRole?: PromptRole;
  targetIndex?: number;
  imageCount: number;
  images: ImageAttachmentMeta[];
  failureReason?: string;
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
  /** Phase 7C lightweight persisted metadata for single-turn images (NEVER stores Base64 or anchors) */
  imageAttachmentsMeta?: ImageAttachmentMeta[];
}

export type TaskProfileBindingKind = 'character_card' | 'standalone_worldbook' | 'unbound';

export type TaskProfileProtocolPolicy = 'card_full' | 'worldbook_only' | 'manuals_only' | 'none';

export type TaskProfileOutputParserId =
  | 'none'
  | 'worldbook_toolbox'
  | 'image_prompt'
  | 'labeled_sections';

export interface TaskProfile {
  id: string;
  name: string;
  badge?: string;
  description?: string;
  builtin?: boolean;
  order: number;
  updatedAt: number;
  bindingKind: TaskProfileBindingKind;
  /** Non-empty system instructions injected into Slot 2 (Before History) as workbench-owned text */
  systemPrompt: string;
  /** Complete global card-writing context inheritance switch (all 3 pack slots + confirmed scratchpad + blueprints + pack quick prompts) */
  inheritGlobalCardContext: boolean;
  /** Zero-token local read-only welcome card displayed at top of thread (never sent to API) */
  greeting?: string;
  protocolPolicy: TaskProfileProtocolPolicy;
  outputParserId: TaskProfileOutputParserId;
  /** Optional legal outer content container tag names (protocol & reasoning tags forbidden) */
  outerContentTags?: string[];
  /** Profile-scoped quick prompt capsules (prefs keyed by `profile:<profileId>:<capsuleId>`) */
  quickPrompts: QuickPromptCapsule[];
}

export interface ThreadSummary {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
  /** Phase 2 optional card binding metadata for zero-load card switching */
  boundCardAvatar?: string;
  boundCardName?: string;
  /** Phase 7 optional task profile & standalone worldbook metadata */
  profileId?: string;
  boundWorldbookName?: string;
}

export interface ThreadsIndexDocument {
  schemaVersion: 1;
  activeThreadId: string | null;
  threads: ThreadSummary[];
}

export type CompatLevel = 'isolated' | 'standard' | 'full';

export type StopStringPolicy = 'strip' | 'follow_host';

export type PromptPipelineScenario = 'preview' | 'send' | 'hop' | 'regenerate' | 'continue';

export type PromptPreviewStage = 'raw' | 'processed' | 'last_sent';

export type PromptSegmentOrigin =
  | 'preset'
  | 'pack'
  | 'protocol'
  | 'card_catalog'
  | 'history'
  | 'read_result'
  | 'attachment'
  | 'user_input';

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
  /** Phase 6 optional per-thread host compatibility level (defaults to 'standard' when omitted) */
  compatLevel?: CompatLevel;
  /** Phase 7 optional task profile ID (omitted on legacy Phase 1-6 threads -> defaults to builtin_profile_card) */
  profileId?: string;
  /** Phase 7B optional standalone worldbook target name (mutually exclusive with boundCard) */
  boundWorldbookName?: string | null;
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
  /** Phase 6A: whether to remove host `stop` strings on workbench requests (default `'strip'`) or follow host */
  stopStringPolicy?: StopStringPolicy;
}

export type StorageMode = 'server_files' | 'indexeddb';

export type PresetSourceMode = 'in_use' | 'named';

export type WorkbenchLayoutMode = 'full' | 'docked';

export type DockedWidthPreset = 'compact' | 'standard' | 'wide';

export type WorkbenchTab = 'chat' | 'assets' | 'diff' | 'preview' | 'audition' | 'config';

export type WorkbenchRightTab = 'assets' | 'diff' | 'preview' | 'audition' | 'config';

export type ConfigSubTab =
  | 'profiles'
  | 'preset'
  | 'packs'
  | 'blueprints'
  | 'manuals'
  | 'scratchpad'
  | 'compat'
  | 'storage';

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
  /** Phase 6 polish optional standalone user-authored quick prompts */
  customQuickPrompts?: CustomQuickPrompt[];
  /** Phase 6 polish optional quick-prompt bar pinning, hiding, ordering, and maxVisible cap */
  quickPromptPrefs?: QuickPromptBarPrefs;
  /** Phase 7A optional task profiles library */
  taskProfiles?: TaskProfile[];
  /** Phase 7A optional one-time seeding ledger for built-in task profiles */
  seededBuiltinProfileIds?: string[];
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
  | 'profile_system'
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
  /** Phase 6A canonical pipeline origin tag for stage routing (never guess by content) */
  segmentOrigin?: PromptSegmentOrigin;
  sourceBadge: 'Preset' | 'Profile' | 'Pack' | 'Protocol' | 'Scratchpad' | 'Card' | 'History' | 'Blueprint' | 'User';
  sourceName: string;
  placementLabel: string;
  charCount: number;
  estimatedTokens: number;
  /** Optional provenance metadata for S2/S3 stage processing & caching */
  presetEntryId?: string;
  messageId?: string;
  historyDepth?: number;
  /** For history messages with attachments, raw user text before attachment formatting so regex only runs on user text */
  rawHistoryText?: string;
  historyAttachments?: readonly ReferenceDocAttachment[];
  historyTurnNumber?: number;
  /** Phase 7C: Lightweight metadata for live single-turn images anchored to this exact prompt segment */
  attachedImagesMeta?: readonly ImageAttachmentMeta[];
  /** Phase 7C: Internal one-time anchor token for post-hook hydration (NEVER persisted or shown in preview) */
  imageAnchorToken?: string;
}

export interface AssembledPromptResult {
  orderedPrompts: RolePrompt[];
  items: AssembledPromptItem[];
  totalChars: number;
  estimatedTokens: number;
}

export type SegmentMacroStatus = 'skipped' | 'untouched' | 'resolved' | 'fallback_error';

export interface PipelineWarning {
  stage: 'macro' | 'regex' | 'context' | 'hook';
  code: string;
  message: string;
  segmentIndex?: number;
  sourceName?: string;
}

export interface PipelinePromptSegment extends AssembledPromptItem {
  segmentOrigin: PromptSegmentOrigin;
  rawContent: string;
  macroStatus: SegmentMacroStatus;
  regexApplied: boolean;
  hasVolatileMacros: boolean;
  hasEjs: boolean;
  stageWarnings: string[];
}

export interface ContextBudgetMetrics {
  totalChars: number;
  estimatedTokens: number;
  measuredTokens: number;
  tokenCountSource: 'estimated' | 'host_exact';
  hostMaxContext: number | null;
  effectiveMaxOutputTokens: number | null;
  inputBudget: number | null;
  usageRatio: number | null;
  isNearLimit: boolean;
  isOverLimit: boolean;
  /** Phase 7C: Total estimated vision tokens included once in `estimatedTokens` / `measuredTokens` */
  imageEstimatedTokens?: number;
}

export interface PromptPipelineResult {
  scenario: PromptPipelineScenario;
  compatLevel: CompatLevel;
  orderedPrompts: RolePrompt[];
  rawItems: AssembledPromptItem[];
  items: PipelinePromptSegment[];
  totalChars: number;
  estimatedTokens: number;
  metrics: ContextBudgetMetrics;
  warnings: PipelineWarning[];
  macroDegraded: boolean;
  regexDegraded: boolean;
  hasVolatileMacros: boolean;
  hasEjsInActivePrompts: boolean;
}

export interface HookPromptDiffEntry {
  index: number;
  kind: 'added' | 'removed' | 'modified' | 'unchanged';
  before?: RolePrompt;
  after?: RolePrompt;
}

export interface LastSentPromptSnapshot {
  timestamp: number;
  scenario: PromptPipelineScenario;
  compatLevel: CompatLevel;
  rawItems: AssembledPromptItem[];
  processedItems: PipelinePromptSegment[];
  finalPrompts: RolePrompt[];
  hookApplied: boolean;
  hookTimedOut: boolean;
  hookFallbackUsed: boolean;
  hookDiffs: HookPromptDiffEntry[];
  settingsMutatedKeys: string[];
  warnings: PipelineWarning[];
  metrics: ContextBudgetMetrics;
  /** Phase 7C: Sanitized multimodal hydration summary (ZERO Base64, ZERO internal anchors) */
  imageHydration?: LastSentImageHydrationInfo;
}

export type ContextOverflowAction =
  | { kind: 'fold_reads_and_attachments' }
  | { kind: 'recent_turns'; turns: number }
  | { kind: 'send_anyway' }
  | { kind: 'cancel' };

export interface ContextOverflowState {
  actionKind: 'send' | 'regenerate' | 'continue';
  metrics: ContextBudgetMetrics;
  foldableReadCount: number;
  foldableAttachmentCount: number;
  totalUserTurns: number;
  suggestedRecentTurns: number;
  note?: string;
}
