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

export interface WorkbenchMessage {
  id: string;
  role: PromptRole;
  content: string;
  reasoning?: string;
  createdAt: number;
  status?: WorkbenchMessageStatus;
  errorMessage?: string;
}

export interface ThreadSummary {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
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

export type WorkbenchTab = 'chat' | 'packs' | 'preset' | 'scratchpad';

export type WorkbenchRightTab = 'packs' | 'preset' | 'scratchpad';

export interface WorkbenchConfigDocument {
  schemaVersion: 1;
  storageMode: StorageMode;
  presetSourceMode: PresetSourceMode;
  selectedNamedPreset: string;
  presetProfiles: Record<string, PresetLensProfile>;
  promptPacks: PromptPack[];
  scratchpad: ScratchpadItem[];
}

export interface WorkbenchHostSettings {
  enabled: boolean;
  storageMode: StorageMode;
  layoutMode: WorkbenchLayoutMode;
}

export interface RolePrompt {
  role: PromptRole;
  content: string;
}

export type AssembledPromptSource =
  | 'preset_pre'
  | 'pack_before_history'
  | 'history'
  | 'pack_after_history'
  | 'user_input'
  | 'preset_post'
  | 'pack_post_user';

export interface AssembledPromptItem extends RolePrompt {
  source: AssembledPromptSource;
  sourceBadge: 'Preset' | 'Pack' | 'History' | 'User';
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
