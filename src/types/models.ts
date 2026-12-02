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
}

export interface ScratchpadItem {
  id: string;
  title: string;
  content: string;
  sourceThreadId?: string;
  updatedAt: number;
}

export type StorageMode = 'server_files' | 'indexeddb';

export type PresetSourceMode = 'in_use' | 'named';

export type WorkbenchLayoutMode = 'full' | 'docked';

export type DockedWidthPreset = 'compact' | 'standard' | 'wide';

export type WorkbenchTab = 'chat' | 'assets' | 'diff' | 'preview' | 'audition' | 'config';

export type WorkbenchRightTab = 'assets' | 'diff' | 'preview' | 'audition' | 'config';

export type ConfigSubTab = 'packs' | 'preset' | 'scratchpad';

export type AssetSubTab = 'card' | 'worldbook' | 'regex' | 'scripts' | 'mvu' | 'snapshots';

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
  | 'card_catalog'
  | 'protocol_guide'
  | 'history'
  | 'pack_after_history'
  | 'user_input'
  | 'preset_post'
  | 'pack_post_user';

export interface AssembledPromptItem extends RolePrompt {
  source: AssembledPromptSource;
  sourceBadge: 'Preset' | 'Pack' | 'Card' | 'Protocol' | 'History' | 'User';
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
