export type AuthoringMode = 'brainstorm' | 'patch';

export interface CardBinding {
  /** Authoritative card file identifier (e.g. "Alice.png" or "爱丽丝 (1).png") */
  avatar: string;
  displayName: string;
  /** True when host card was deleted or could not be found on disk */
  missing?: boolean;
}

export interface CharacterListItem {
  avatar: string;
  name: string;
  tags: string[];
  creator: string;
}

export interface RawCharacterData {
  name?: string;
  description?: string;
  personality?: string;
  scenario?: string;
  first_mes?: string;
  mes_example?: string;
  creator_notes?: string;
  system_prompt?: string;
  post_history_instructions?: string;
  alternate_greetings?: string[];
  tags?: string[];
  creator?: string;
  character_version?: string;
  character_book?: Record<string, unknown>;
  extensions?: {
    world?: string;
    regex_scripts?: RegexScriptData[];
    tavern_helper?: unknown;
    depth_prompt?: {
      prompt?: string;
      depth?: number;
      role?: string;
      [key: string]: unknown;
    };
    fav?: boolean;
    talkativeness?: number | string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface RawCharacterCard {
  avatar?: string;
  name?: string;
  description?: string;
  personality?: string;
  scenario?: string;
  first_mes?: string;
  mes_example?: string;
  creatorcomment?: string;
  tags?: string[];
  spec?: string;
  spec_version?: string;
  data?: RawCharacterData;
  [key: string]: unknown;
}

export interface RawWorldbookEntry {
  uid: number;
  key: string[];
  keysecondary: string[];
  comment: string;
  content: string;
  constant: boolean;
  vectorized?: boolean;
  selective: boolean;
  selectiveLogic: number;
  addMemo?: boolean;
  order: number;
  position: number;
  disable: boolean;
  ignoreBudget?: boolean;
  excludeRecursion: boolean;
  preventRecursion: boolean;
  delayUntilRecursion: number | boolean;
  probability?: number;
  useProbability?: boolean;
  depth: number;
  role: number;
  scanDepth: number | null;
  outletName?: string;
  group?: string;
  groupOverride?: boolean;
  groupWeight?: number;
  caseSensitive?: boolean | null;
  matchWholeWords?: boolean | null;
  useGroupScoring?: boolean | null;
  automationId?: string;
  sticky?: number | null;
  cooldown?: number | null;
  delay?: number | null;
  triggers?: string[];
  matchPersonaDescription?: boolean;
  matchCharacterDescription?: boolean;
  matchCharacterPersonality?: boolean;
  matchCharacterDepthPrompt?: boolean;
  matchScenario?: boolean;
  matchCreatorNotes?: boolean;
  [key: string]: unknown;
}

export interface RawWorldbookData {
  entries: Record<string, RawWorldbookEntry>;
  [key: string]: unknown;
}

export interface RegexScriptData {
  id: string;
  scriptName: string;
  findRegex: string;
  replaceString: string;
  trimStrings: string[];
  placement: number[];
  disabled: boolean;
  markdownOnly: boolean;
  promptOnly: boolean;
  runOnEdit: boolean;
  substituteRegex: number;
  minDepth: number | null;
  maxDepth: number | null;
  [key: string]: unknown;
}

export interface RawTavernHelperScriptNode {
  type?: 'script';
  id?: string;
  name?: string;
  enabled?: boolean;
  content?: string;
  info?: string;
  button?: unknown;
  data?: unknown;
  export_with?: unknown;
  [key: string]: unknown;
}

export interface RawTavernHelperFolderNode {
  type: 'folder';
  id?: string;
  name?: string;
  icon?: string;
  color?: string;
  scripts: RawTavernHelperScriptTreeNode[];
  [key: string]: unknown;
}

export type RawTavernHelperScriptTreeNode =
  | RawTavernHelperScriptNode
  | RawTavernHelperFolderNode;

export interface NormalizedCardScript {
  id: string;
  name: string;
  enabled: boolean;
  content: string;
  info?: string;
  folderPath: string[];
  /** True when script exceeds large-file or minified heuristic threshold (default read-only locked) */
  isProtectedLarge?: boolean;
  protectedReason?: string;
}

export interface NormalizedCardScriptsInfo {
  sourceFormat: 'none' | 'object' | 'entries_array' | 'legacy_keys';
  scripts: NormalizedCardScript[];
  variables: Record<string, unknown> | null;
}

export type PrimaryWorldbookStatus = 'none' | 'loaded' | 'missing';

export type StandaloneWorldbookStatus = 'none' | 'loaded' | 'missing';

/**
 * Phase 7B (§4.1): Native standalone worldbook asset state — never fabricates a fake `RawCharacterCard`.
 * When `status === 'missing'`, `worldbookName` preserves the missing book's name so UI shows explicit
 * retry / rebind / recreate actions instead of silently resetting to unbound.
 */
export interface StandaloneWorldbookState {
  worldbookName: string;
  status: StandaloneWorldbookStatus;
  worldbook: RawWorldbookData | null;
  worldbookFingerprint: string | null;
  loadedAt: number;
  externalModified: boolean;
  externalModifiedReason?: string;
}

export interface BoundAssetState {
  avatar: string;
  card: RawCharacterCard;
  primaryWorldbookName: string;
  primaryWorldbookStatus: PrimaryWorldbookStatus;
  worldbook: RawWorldbookData | null;
  cardFingerprint: string;
  worldbookFingerprint: string | null;
  loadedAt: number;
  externalModified: boolean;
  externalModifiedReason?: string;
}

// --- Protocol & Staging Diff Operations ---

export type EditableCardField =
  | 'name'
  | 'description'
  | 'personality'
  | 'scenario'
  | 'mes_example'
  | 'system_prompt'
  | 'post_history_instructions'
  | 'depth_prompt'
  | 'creator_notes'
  | 'creator'
  | 'character_version'
  | 'tags';

export interface DepthPromptMetaPatch {
  depth?: number;
  role?: string;
}

export type TextEditSpec =
  | { mode: 'full'; value: string }
  | { mode: 'anchor'; find: string; replace: string };

export interface CardScriptAddInput {
  id?: string;
  name: string;
  enabled?: boolean;
  content: string;
  info?: string;
  button?: unknown;
  data?: unknown;
  [key: string]: unknown;
}

export interface CardScriptPatchFields {
  name?: string;
  enabled?: boolean;
  info?: string;
  content?: string;
}

export type PatchOperation =
  | {
      kind: 'card_field_update';
      field: EditableCardField;
      edit: TextEditSpec;
      expectedBefore: string;
      /** Optional metadata when updating `depth_prompt` (`depth` / `role`) */
      depthPromptMeta?: DepthPromptMetaPatch;
      expectedDepthPromptMeta?: DepthPromptMetaPatch;
    }
  | {
      kind: 'greeting_set_main';
      edit: TextEditSpec;
      expectedBefore: string;
    }
  | {
      kind: 'greeting_add';
      value: string;
      insertIndex?: number;
    }
  | {
      kind: 'greeting_update';
      /** 0-based index inside `data.alternate_greetings` */
      index: number;
      edit: TextEditSpec;
      expectedBefore: string;
    }
  | {
      kind: 'greeting_delete';
      /** 0-based index inside `data.alternate_greetings` */
      index: number;
      expectedBefore: string;
    }
  | {
      kind: 'worldbook_add';
      /** Empty means explicitly unbound. An absent name is an unverified legacy target. */
      worldbookName?: string;
      pendingBinding?: WorldbookBindingReceipt;
      fields: Partial<RawWorldbookEntry> & { content: string };
    }
  | {
      kind: 'worldbook_update';
      /** Target primary worldbook name locked when the op was created */
      worldbookName?: string;
      uid: number;
      fields: Partial<RawWorldbookEntry>;
      contentEdit?: TextEditSpec;
      expectedBefore: Partial<RawWorldbookEntry>;
    }
  | {
      kind: 'worldbook_delete';
      /** Target primary/standalone worldbook name locked when the op was created */
      worldbookName?: string;
      uid: number;
      expectedBefore: {
        comment?: string;
        content?: string;
        /** Phase 7 Stage 7.0: full effective entry fingerprint (title, content, strategy, keys, position, depth, role, order, etc.) */
        entryFingerprint?: string;
      };
    }
  | {
      kind: 'regex_add';
      script: Partial<RegexScriptData> & {
        scriptName: string;
        findRegex: string;
        replaceString: string;
      };
    }
  | {
      kind: 'regex_update';
      id: string;
      patch: Partial<RegexScriptData>;
      expectedBefore: Partial<RegexScriptData>;
    }
  | {
      kind: 'regex_delete';
      id: string;
      expectedBefore: {
        scriptName?: string;
        findRegex?: string;
      };
    }
  | {
      kind: 'card_script_add';
      script: CardScriptAddInput;
      insertIndex?: number;
    }
  | {
      kind: 'card_script_update';
      id: string;
      patch: CardScriptPatchFields;
      contentEdit?: TextEditSpec;
      expectedBefore: CardScriptPatchFields;
    }
  | {
      kind: 'card_script_delete';
      id: string;
      expectedBefore: {
        name?: string;
        content?: string;
      };
    }
  | {
      kind: 'card_script_reorder';
      orderedIds: string[];
      expectedBeforeIds: string[];
    }
  | {
      kind: 'card_variables_patch';
      set: Record<string, unknown>;
      unsetKeys: string[];
      expectedBefore: Record<string, unknown>;
    };

export type StagingDiffStatus = 'pending' | 'applied' | 'conflict';

export type StagingDiffTargetScope = 'character_card' | 'standalone_worldbook';

export interface StagingDiffItem {
  id: string;
  op: PatchOperation;
  /** Target character card avatar filename locked when the proposal was created/rebaselined */
  targetAvatar?: string;
  /** Phase 7: explicit target scope distinguishing card-bound vs standalone-worldbook proposals */
  targetScope?: StagingDiffTargetScope;
  /** Phase 7B: optional non-blocking note (e.g., manual review hint for free-text parsed config) */
  reviewNote?: string;
  /** Phase 7B: optional deduplication key for local parsed-block -> proposal conversion */
  localBlockKey?: string;
  /** Phase 7B: true when the user manually edited this pending proposal */
  userEdited?: boolean;
  summary: string;
  selected: boolean;
  status: StagingDiffStatus;
  conflictReason?: string;
  sourceMessageId?: string;
  createdAt: number;
  updatedAt: number;
}

// --- Snapshots ---

export type SnapshotReason = 'baseline' | 'pre_write' | 'pre_rollback' | 'manual';

export type SnapshotTargetScope = 'character_card' | 'standalone_worldbook';

export const STANDALONE_WORLDBOOK_SNAPSHOT_PREFIX = 'wb://';

export interface CardSnapshotMeta {
  id: string;
  cardKey: string;
  isBaseline: boolean;
  label: string;
  reason: SnapshotReason;
  createdAt: number;
  contentHash: string;
  primaryWorldbookName: string;
  worldbookEntryCount: number;
  approxBytes: number;
  targetScope?: SnapshotTargetScope;
  worldbookName?: string;
}

export interface CardSnapshotIndex {
  schemaVersion: 1;
  cardKey: string;
  /** For `character_card`: real card avatar. For `standalone_worldbook`: isolated `wb://<worldbookName>` namespace key */
  avatar: string;
  /** Phase 7B (§4.1): defaults to `'character_card'` when omitted for legacy snapshots */
  targetScope?: SnapshotTargetScope;
  /** Phase 7B (§4.1): real standalone worldbook name when `targetScope === 'standalone_worldbook'` */
  worldbookName?: string;
  baselineId: string | null;
  snapshots: CardSnapshotMeta[];
  updatedAt: number;
}

export interface CardSnapshotDocument {
  schemaVersion: 1;
  id: string;
  cardKey: string;
  /** For `character_card`: real card avatar. For `standalone_worldbook`: isolated `wb://<worldbookName>` namespace key */
  avatar: string;
  /** Phase 7B (§4.1): defaults to `'character_card'` when omitted for legacy snapshots */
  targetScope?: SnapshotTargetScope;
  /** Phase 7B (§4.1): real standalone worldbook name when `targetScope === 'standalone_worldbook'` */
  worldbookName?: string;
  isBaseline: boolean;
  label: string;
  reason: SnapshotReason;
  createdAt: number;
  contentHash: string;
  /** Strictly `null` for `standalone_worldbook` snapshots (never fabricates a fake card) */
  card: RawCharacterCard | null;
  primaryWorldbookName: string;
  worldbook: RawWorldbookData | null;
}

export interface SnapshotsManifestEntry {
  cardKey: string;
  avatar: string;
  targetScope?: SnapshotTargetScope;
  worldbookName?: string;
  updatedAt: number;
}

export interface SnapshotsManifestDocument {
  schemaVersion: 1;
  cards: SnapshotsManifestEntry[];
}

export interface SnapshotBackupBundle {
  indexes: CardSnapshotIndex[];
  documents: CardSnapshotDocument[];
}

// --- Write Transaction Outcomes ---

export interface WorldbookBindingReceipt {
  name: string;
  fingerprint: string;
}

export type OpConflictKind =
  | 'identity'
  | 'missing'
  | 'pending_binding'
  | 'unconfirmed_readback'
  | 'locked_script'
  | 'content'
  | 'invalid';

export interface OpConflictItem {
  pendingBinding?: WorldbookBindingReceipt;
  diffId: string;
  summary: string;
  reason: string;
  expectedValue?: string;
  actualValue?: string;
  /** Stage 7.0 P1-A: identity, missing target, pendingBinding, unconfirmed readback, and locked script conflicts CANNOT be bypassed via forceOverwriteConflictIds */
  nonOverridable?: boolean;
  conflictKind?: OpConflictKind;
}

export type AssetWriteOutcome =
  | {
      status: 'ok';
      appliedIds: string[];
      preWriteSnapshotId: string | null;
      freshAsset: BoundAssetState;
      tavernHelperChanged?: boolean;
      createdWorldbookName?: string;
    }
  | {
      status: 'conflict';
      conflicts: OpConflictItem[];
      freshAsset: BoundAssetState;
    }
  | {
      status: 'snapshot_failed';
      error: string;
    }
  | {
      status: 'partial_failure';
      appliedIds: string[];
      failedIds: string[];
      preWriteSnapshotId: string | null;
      error: string;
      freshAsset: BoundAssetState | null;
    }
  | {
      status: 'card_missing';
      error: string;
    }
  | {
      status: 'error';
      error: string;
    };

export type StandaloneWorldbookWriteOutcome =
  | {
      status: 'ok';
      appliedIds: string[];
      preWriteSnapshotId: string | null;
      freshWorldbook: StandaloneWorldbookState;
    }
  | {
      status: 'conflict';
      conflicts: OpConflictItem[];
      freshWorldbook: StandaloneWorldbookState;
    }
  | {
      status: 'snapshot_failed';
      error: string;
    }
  | {
      status: 'worldbook_missing';
      error: string;
    }
  | {
      status: 'error';
      error: string;
    };
