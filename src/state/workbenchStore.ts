import { computeFingerprint } from '@/domain/fingerprint';
import { computed, reactive, ref } from 'vue';
import type {
  AssetSubTab,
  AssetWriteOutcome,
  AuthoringBlueprint,
  AuthoringMode,
  BoundAssetState,
  CardSnapshotDocument,
  CardSnapshotIndex,
  CharacterListItem,
  CompatLevel,
  ContextBudgetSettings,
  ContextOverflowAction,
  ContextOverflowState,
  CustomQuickPrompt,
  DockedWidthPreset,
  EphemeralTurnImage,
  ImageAttachmentMeta,
  LastSentImageHydrationInfo,
  LastSentPromptSnapshot,
  MvuCdnPreference,
  NormalizedCardScript,
  PresetLensProfile,
  PresetSnapshot,
  PresetSourceMode,
  PromptPack,
  PromptPipelineResult,
  PromptPipelineScenario,
  QuickPromptAction,
  QuickPromptBarPrefs,
  QuickPromptCapsule,
  RawWorldbookData,
  RawWorldbookEntry,
  ReferenceDocAttachment,
  RegexScriptData,
  RolePrompt,
  ScratchpadItem,
  ScratchpadStatus,
  StagingDiffItem,
  StandaloneWorldbookState,
  StandaloneWorldbookWriteOutcome,
  StorageMode,
  TaskProfile,
  TaskProfileBindingKind,
  TaskProfileOutputParserId,
  TaskProfileProtocolPolicy,
  ThreadDocument,
  ThreadsIndexDocument,
  ThreadSummary,
  WorkbenchConfigDocument,
  WorkbenchLayoutMode,
  WorkbenchMessage,
} from '@/types';
import {
  exportBlueprintsLibraryJson,
  exportSingleBlueprintJson,
  extractBlueprintDraftFromAsset,
  parseImportedBlueprintsJson,
  type ExtractedBlueprintDraft,
} from '@/domain/authoringBlueprints';
import {
  getBuiltinManualById,
  listEffectiveManuals,
} from '@/domain/builtinManuals';
import {
  ALL_BUILTIN_PACK_IDS,
  createBuiltinPromptPacks,
  getBuiltinPromptPackById,
  isBuiltinPackId,
  reconcileBuiltinPackSeeding,
} from '@/domain/builtinPacks';
import {
  buildResidentCardCatalog,
  buildResidentStandaloneWorldbookCatalog,
  DEFAULT_CATALOG_MAX_CHARS,
  DEFAULT_MVU_SUMMARY_MAX_CHARS,
  getBuiltInProtocolGuide,
  getCardAlternateGreetings,
  getCardScopedRegexes,
  getCardTextField,
  getStandaloneWorldbookProtocolGuide,
  getUnboundManualProtocolGuide,
} from '@/domain/cardCatalogBuilder';
import { DEFAULT_DIAGNOSTICS_MAX_CHARS } from '@/domain/liveFloorDiagnostics';
import { ingestReferenceDocument, type FileLikeInput } from '@/domain/docIngest';
import type { ParsedWorldbookEntryBlock } from '@/domain/outputParsers';
import { DEFAULT_READ_MAX_CHARS } from '@/domain/protocolParser';
import type { ResponseEnvelopeOptions } from '@/domain/responseEnvelope';
import {
  ALL_BUILTIN_PROFILE_IDS,
  BUILTIN_CARD_PROFILE_ID,
  cloneTaskProfile,
  createBuiltinTaskProfiles,
  exportSingleTaskProfileJson,
  exportTaskProfilesLibraryJson,
  getBuiltinTaskProfileById,
  isBuiltinProfileId,
  isProtectedBuiltinProfileId,
  makeProfileQuickPromptKey,
  parseImportedTaskProfilesJson,
  reconcileBuiltinProfileSeeding,
  resolveThreadProfileState,
  validateTaskProfile,
  type ThreadProfileResolution,
} from '@/domain/taskProfiles';
import {
  extractEditableTavernHelperState,
  getTopLevelScriptIds,
  normalizeCardScriptsReadOnly,
} from '@/domain/cardScriptsNormalizer';
import {
  buildIncrementalCardScriptUpdateOp,
  buildIncrementalRegexUpdateOp,
  buildIncrementalWorldbookUpdateOp,
  canRebaselineDiffItemAgainstCard,
  canRebaselineDiffItemAgainstStandaloneWorldbook,
  computeWorldbookDeleteEntryFingerprint,
  createCardScriptFormState,
  createRegexScriptFormState,
  createWorldbookEntryFormState,
  deepClone,
  depthPromptBaseline,
  evaluateSingleOpAgainstFresh,
  evaluateSingleOpAgainstStandaloneWorldbook,
  findWorldbookEntryKey,
  type CardScriptFormState,
  type RegexScriptFormState,
  type WorldbookEntryFormState,
} from '@/domain/diffEngine';
import { generateSafeId } from '@/domain/fingerprint';
import { DEFAULT_MVU_CDN_HOST } from '@/domain/mvuScaffold';
import {
  exportPromptPackLibraryJson,
  exportSinglePromptPackJson,
  parseImportedPromptPacksJson,
} from '@/domain/packTransfer';
import {
  classifyPresetPrompts,
} from '@/domain/presetLens';
import {
  groupPresetChecklistEntries,
  type GroupedPresetResult,
} from '@/domain/uiPrimitives';
import {
  DEFAULT_RETAIN_RECENT_READ_TURNS,
  estimateTokens,
  formatMessageWithAttachments,
  isReadResultFoldedInContext,
  type ActiveTurnImageAnchorSpec,
} from '@/domain/promptAssembler';
import {
  computeContextBudgetMetrics,
  createImageAnchorToken,
  DEFAULT_COMPAT_LEVEL,
  inspectOverflowRemediationInfo,
  runPromptPipelineAsync,
  runPromptPipelineSync,
  stripImageAnchorToken,
  type PromptPipelineAdapters,
  type PromptPipelineInput,
} from '@/domain/promptPipeline';
import {
  createHostMacroBridge,
  type HostMacroBridgeAdapter,
} from '@/services/hostMacroBridge';
import {
  createHostRegexBridge,
  type HostRegexBridgeAdapter,
} from '@/services/hostRegexBridge';
import {
  createHostHookBridge,
  type HostHookBridgeAdapter,
} from '@/services/hostHookBridge';
import {
  clampSplitRatio,
  readUiPrefs,
  writeUiPrefs,
  type WorkbenchUiPrefs,
} from '@/services/uiPrefs';
import {
  AssetTransferService,
  defaultAssetTransferService,
} from '@/services/assetTransferService';
import {
  AssetWriteTransaction,
  type BindWorldbookParams,
  type CreateStandaloneWorldbookOutcome,
  type SaveAsNewCardCopyOutcome,
} from '@/services/assetWriteTransaction';
import {
  ChatCompletionChannel,
  defaultChatCompletionChannel,
  type ChannelImageHydrationRequest,
  type EffectiveMaxTokensInfo,
} from '@/services/chatCompletionChannel';
import { TurnImageCache } from '@/services/turnImageCache';
import {
  continuationScope,
  GenerationRunner,
  detachMessageProposals,
  type BoundGenerationTarget,
  type ProtocolContinuationConfig,
} from '@/services/generationRunner';
import { HostAssetBridge, UNCONFIRMED_READBACK_PREFIX } from '@/services/hostAssetBridge';
import {
  HostAuditionBridge,
  type AuditionActionOutcome,
  type AuditionReturnBookmark,
  type ForeignActiveAuditionInfo,
  type HostLiveChatSummary,
} from '@/services/hostAuditionBridge';
import {
  getHostWorkbenchSettings,
  notifyHost,
  updateHostWorkbenchSettings,
} from '@/services/hostContext';
import { HostPresetSync } from '@/services/hostPresetSync';
import { SnapshotRepository } from '@/services/snapshotRepository';
import {
  backfillPendingDiffTargetAvatar,
  CONFIG_FILE_NAME,
  createStorageProvider,
  getThreadFileName,
  PersistenceQueue,
  readLocalStorageMode,
  ThreadRepository,
  THREADS_INDEX_FILE_NAME,
  writeLocalStorageMode,
  type SaveQueueStatus,
  type StoragePreferenceDeps,
  type WorkbenchStorageProvider,
} from '@/services/storage';

export interface ActiveQuickPromptChip extends QuickPromptCapsule {
  key: string;
  source: 'pack' | 'custom' | 'profile';
  packId: string;
  packName: string;
  hidden: boolean;
  category?: string;
}

export function makePackQuickPromptKey(packId: string, capsuleId: string): string {
  return `pack:${packId}:${capsuleId}`;
}

export function makeCustomQuickPromptKey(id: string): string {
  return `custom:${id}`;
}

export interface QuickFillRequest {
  target: 'description' | 'greeting_new' | 'worldbook_new';
  content: string;
  title?: string;
  /** Phase 7B: standardized worldbook entry fields shared by local proposal staging & editor quick-fill */
  worldbookFields?: Partial<RawWorldbookEntry> & { content: string };
  nonce: number;
}

export interface CreateCardAndBindParams {
  name: string;
  description?: string;
  first_mes?: string;
  creator?: string;
  creator_notes?: string;
  character_version?: string;
  createWorldbook?: boolean;
  worldbookName?: string;
}

export interface MvuSchemaEditorDraft {
  ownerScriptId: string | null;
  initialCode: string;
  draftCode: string;
  baselineScript: NormalizedCardScript | null;
}

export interface AssetEditorDraftState {
  ownerKey: string | null;
  wbOwnerName: string;
  activeSubTab: AssetSubTab;
  cardDraft: {
    description: string;
    first_mes: string;
    creator: string;
    character_version: string;
    creator_notes: string;
    alternate_greetings: string[];
  };
  cardBaseline: {
    description: string;
    first_mes: string;
    creator: string;
    character_version: string;
    creator_notes: string;
    alternate_greetings: string[];
  };
  editingWbUid: number | 'new' | null;
  wbInitialForm: WorldbookEntryFormState;
  wbDraftForm: WorldbookEntryFormState;
  wbBaselineEntry: RawWorldbookEntry | null;
  editingRegexId: string | 'new' | null;
  rxInitialForm: RegexScriptFormState;
  rxDraftForm: RegexScriptFormState;
  rxBaselineEntry: RegexScriptData | null;
  editingScriptId: string | 'new' | null;
  scriptInitialForm: CardScriptFormState;
  scriptDraftForm: CardScriptFormState;
  scriptBaselineEntry: NormalizedCardScript | null;
  mvuSchemaDraft: MvuSchemaEditorDraft;
}

function createEmptyAssetEditorDraft(): AssetEditorDraftState {
  return {
    ownerKey: null,
    wbOwnerName: '',
    activeSubTab: 'card',
    cardDraft: {
      description: '',
      first_mes: '',
      creator: '',
      character_version: '',
      creator_notes: '',
      alternate_greetings: [],
    },
    cardBaseline: {
      description: '',
      first_mes: '',
      creator: '',
      character_version: '',
      creator_notes: '',
      alternate_greetings: [],
    },
    editingWbUid: null,
    wbInitialForm: createWorldbookEntryFormState(),
    wbDraftForm: createWorldbookEntryFormState(),
    wbBaselineEntry: null,
    editingRegexId: null,
    rxInitialForm: createRegexScriptFormState(),
    rxDraftForm: createRegexScriptFormState(),
    rxBaselineEntry: null,
    editingScriptId: null,
    scriptInitialForm: createCardScriptFormState(),
    scriptDraftForm: createCardScriptFormState(),
    scriptBaselineEntry: null,
    mvuSchemaDraft: {
      ownerScriptId: null,
      initialCode: '',
      draftCode: '',
      baselineScript: null,
    },
  };
}

export interface ReleasedImageConfirmState {
  actionKind: 'regenerate' | 'continue';
  messageId: string;
  rootUserMessageId: string;
  imageCount: number;
  fileNames: string[];
}

export interface WorkbenchStoreDeps {
  channel?: ChatCompletionChannel;
  presetSync?: HostPresetSync;
  transferService?: AssetTransferService;
  hostAssetBridge?: HostAssetBridge;
  storageFactory?: (mode: StorageMode) => WorkbenchStorageProvider;
  storagePreferenceDeps?: StoragePreferenceDeps;
  hostAuditionBridge?: HostAuditionBridge;
  macroBridge?: HostMacroBridgeAdapter;
  regexBridge?: HostRegexBridgeAdapter;
  hookBridge?: HostHookBridgeAdapter;
  /** Phase 7C: Optional global byte cap override for ephemeral TurnImageCache (tests) */
  turnImageCacheMaxBytes?: number;
  /** Phase 7C: Optional image transcode adapter override (tests; browser uses Canvas) */
  imageTranscodeAdapter?: import('@/domain/imageIngest').ImageTranscodeAdapter;
}

const DOCKED_WIDTH_STORAGE_KEY = 'st_cw_docked_width_v1';

function readDockedWidthPreference(): DockedWidthPreset {
  try {
    if (typeof localStorage !== 'undefined') {
      const val = localStorage.getItem(DOCKED_WIDTH_STORAGE_KEY);
      if (val === 'compact' || val === 'standard' || val === 'wide') {
        return val;
      }
    }
  } catch {
    // Ignore restricted storage environments
  }
  return 'standard';
}

function writeDockedWidthPreference(preset: DockedWidthPreset): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DOCKED_WIDTH_STORAGE_KEY, preset);
    }
  } catch {
    // Ignore restricted storage environments
  }
}

const AUDITION_BOOKMARK_STORAGE_KEY = 'st_cw_audition_bookmark_v1';

function parseStoredAuditionBookmark(raw: string | null): AuditionReturnBookmark | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    const rawKind = obj.kind;
    if (rawKind !== 'home' && rawKind !== 'character' && rawKind !== 'group') return null;
    if (typeof obj.targetAvatar !== 'string' || !obj.targetAvatar.trim()) return null;

    // Legacy 'group' bookmarks normalize safely to 'home' while preserving targetPreviousChatId.
    const kind: AuditionReturnBookmark['kind'] = rawKind === 'character' ? 'character' : 'home';
    const bookmark: AuditionReturnBookmark = {
      kind,
      targetAvatar: obj.targetAvatar,
    };
    if (kind === 'character') {
      if (typeof obj.originAvatar === 'string' && obj.originAvatar) {
        bookmark.originAvatar = obj.originAvatar;
      }
      if (typeof obj.originChatId === 'string' && obj.originChatId) {
        bookmark.originChatId = obj.originChatId;
      }
    }
    if (typeof obj.targetPreviousChatId === 'string' && obj.targetPreviousChatId) {
      bookmark.targetPreviousChatId = obj.targetPreviousChatId;
    }
    return bookmark;
  } catch {
    return null;
  }
}

function readStoredAuditionBookmark(): AuditionReturnBookmark | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return parseStoredAuditionBookmark(localStorage.getItem(AUDITION_BOOKMARK_STORAGE_KEY));
    }
  } catch {
    // Ignore restricted storage environments
  }
  return null;
}

function writeStoredAuditionBookmark(bookmark: AuditionReturnBookmark | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!bookmark) {
      localStorage.removeItem(AUDITION_BOOKMARK_STORAGE_KEY);
    } else {
      localStorage.setItem(AUDITION_BOOKMARK_STORAGE_KEY, JSON.stringify(bookmark));
    }
  } catch {
    // Ignore restricted storage environments
  }
}

function createId(prefix: string): string {
  return generateSafeId(prefix);
}

const DEFAULT_CONTEXT_BUDGET: ContextBudgetSettings = {
  unlimitedPassThrough: false,
  readMaxChars: DEFAULT_READ_MAX_CHARS,
  catalogMaxChars: DEFAULT_CATALOG_MAX_CHARS,
  mvuSummaryMaxChars: DEFAULT_MVU_SUMMARY_MAX_CHARS,
  diagnosticsMaxChars: DEFAULT_DIAGNOSTICS_MAX_CHARS,
  retainRecentReadTurns: DEFAULT_RETAIN_RECENT_READ_TURNS,
  maxOutputTokensOverride: null,
  stopStringPolicy: 'strip',
};

function normalizeContextBudget(raw?: Partial<ContextBudgetSettings> | null): ContextBudgetSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CONTEXT_BUDGET };
  }
  return {
    unlimitedPassThrough: Boolean(raw.unlimitedPassThrough),
    readMaxChars:
      typeof raw.readMaxChars === 'number' && Number.isFinite(raw.readMaxChars) && raw.readMaxChars >= 1000
        ? Math.floor(raw.readMaxChars)
        : DEFAULT_CONTEXT_BUDGET.readMaxChars,
    catalogMaxChars:
      typeof raw.catalogMaxChars === 'number' && Number.isFinite(raw.catalogMaxChars) && raw.catalogMaxChars >= 1000
        ? Math.floor(raw.catalogMaxChars)
        : DEFAULT_CONTEXT_BUDGET.catalogMaxChars,
    mvuSummaryMaxChars:
      typeof raw.mvuSummaryMaxChars === 'number' && Number.isFinite(raw.mvuSummaryMaxChars) && raw.mvuSummaryMaxChars >= 200
        ? Math.floor(raw.mvuSummaryMaxChars)
        : DEFAULT_CONTEXT_BUDGET.mvuSummaryMaxChars,
    diagnosticsMaxChars:
      typeof raw.diagnosticsMaxChars === 'number' && Number.isFinite(raw.diagnosticsMaxChars) && raw.diagnosticsMaxChars >= 600
        ? Math.floor(raw.diagnosticsMaxChars)
        : DEFAULT_CONTEXT_BUDGET.diagnosticsMaxChars,
    retainRecentReadTurns:
      raw.retainRecentReadTurns === null
        ? null
        : typeof raw.retainRecentReadTurns === 'number' && Number.isFinite(raw.retainRecentReadTurns) && raw.retainRecentReadTurns >= 0
          ? Math.floor(raw.retainRecentReadTurns)
          : DEFAULT_CONTEXT_BUDGET.retainRecentReadTurns,
    maxOutputTokensOverride:
      typeof raw.maxOutputTokensOverride === 'number' && Number.isFinite(raw.maxOutputTokensOverride) && raw.maxOutputTokensOverride > 0
        ? Math.floor(raw.maxOutputTokensOverride)
        : null,
    stopStringPolicy: raw.stopStringPolicy === 'follow_host' ? 'follow_host' : 'strip',
  };
}

function createDefaultConfig(mode: StorageMode): WorkbenchConfigDocument {
  return {
    schemaVersion: 1,
    storageMode: mode,
    presetSourceMode: 'in_use',
    selectedNamedPreset: '',
    presetProfiles: {},
    promptPacks: createBuiltinPromptPacks(),
    scratchpad: [],
    seededBuiltinPackIds: [...ALL_BUILTIN_PACK_IDS],
    mvuCdnPreference: {
      cdnHost: DEFAULT_MVU_CDN_HOST,
      allowSandboxCdn: false,
    },
    authoringBlueprints: [],
    manualOverrides: {},
    contextBudget: { ...DEFAULT_CONTEXT_BUDGET },
    mountConfirmedScratchpad: false,
    customQuickPrompts: [],
    quickPromptPrefs: {},
    taskProfiles: createBuiltinTaskProfiles(),
    seededBuiltinProfileIds: [...ALL_BUILTIN_PROFILE_IDS],
  };
}

function createDefaultThread(): ThreadDocument {
  return {
    schemaVersion: 1,
    id: createId('th'),
    title: '新写卡对话',
    updatedAt: Date.now(),
    messages: [],
  };
}

function deriveThreadTitle(text: string): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (!singleLine) return '新写卡对话';
  return singleLine.length > 24 ? `${singleLine.slice(0, 24)}…` : singleLine;
}

export function createWorkbenchStore(deps: WorkbenchStoreDeps = {}) {
  const channel = deps.channel ?? defaultChatCompletionChannel;
  const presetSync = deps.presetSync ?? new HostPresetSync();
  const transferService = deps.transferService ?? defaultAssetTransferService;
  const hostAssetBridge = deps.hostAssetBridge ?? new HostAssetBridge();
  const hostAuditionBridge =
    deps.hostAuditionBridge ?? new HostAuditionBridge({ hostAssetBridge });
  const storageFactory = deps.storageFactory ?? createStorageProvider;
  const storagePrefDeps = deps.storagePreferenceDeps;
  const macroBridge = deps.macroBridge ?? createHostMacroBridge();
  const regexBridge = deps.regexBridge ?? createHostRegexBridge();
  const hookBridge = deps.hookBridge ?? createHostHookBridge();
  const generationRunner = new GenerationRunner(channel);

  // Phase 6B/6C: Browser-local UI preferences (`st_cw_ui_prefs_v1`)
  const uiPrefs = reactive<WorkbenchUiPrefs>(readUiPrefs());

  function updateUiPrefs(patch: Partial<WorkbenchUiPrefs>): void {
    if (patch.splitRatio !== undefined) {
      uiPrefs.splitRatio = clampSplitRatio(patch.splitRatio);
    }
    if (patch.collapsedPane !== undefined) {
      uiPrefs.collapsedPane = patch.collapsedPane;
    }
    if (patch.fullCompatWarningAck !== undefined) {
      uiPrefs.fullCompatWarningAck = Boolean(patch.fullCompatWarningAck);
    }
    if (patch.collapsedSections !== undefined) {
      uiPrefs.collapsedSections = { ...uiPrefs.collapsedSections, ...patch.collapsedSections };
    }
    writeUiPrefs(uiPrefs);
  }

  function setSectionCollapsed(sectionId: string, collapsed: boolean): void {
    if (uiPrefs.collapsedSections[sectionId] === collapsed) return;
    uiPrefs.collapsedSections = {
      ...uiPrefs.collapsedSections,
      [sectionId]: collapsed,
    };
    writeUiPrefs(uiPrefs);
  }

  // Phase 6A / Stage 7.0 P1-B: Unified pipeline telemetry, pre-flight invalidation & context overflow intercept
  const lastSentPromptSnapshot = ref<LastSentPromptSnapshot | null>(null);
  const pendingContextOverflow = ref<ContextOverflowState | null>(null);
  let preFlightGenerationSeq = 0;
  interface PendingOverflowContext {
    actionKind: 'send' | 'regenerate' | 'continue';
    preFlightSeq: number;
    isStillValid: () => boolean;
    basePipelineInput: PromptPipelineInput;
    pipelineResult: PromptPipelineResult;
    forceFoldReadResults: boolean;
    forceFoldAttachments: boolean;
    recentTurnsLimit: number | null;
    executeWithResult: (finalPipelineResult: PromptPipelineResult) => Promise<void>;
  }
  let pendingOverflowCtx: PendingOverflowContext | null = null;

  interface ThreadComposerDraft {
    text: string;
    attachments: ReferenceDocAttachment[];
    images: EphemeralTurnImage[];
  }
  const composerDraftsByThreadId = new Map<string, ThreadComposerDraft>();
  // Phase 7C (§5.1): In-memory-only single-turn active dispatched image cache (never persisted)
  const turnImageCache = new TurnImageCache(deps.turnImageCacheMaxBytes);
  const turnImageCacheRevision = ref(0);
  const activeImageIngestControllers = new Set<AbortController>();
  const pendingReleasedImageConfirm = ref<ReleasedImageConfirmState | null>(null);

  const hostSettings = getHostWorkbenchSettings();
  const initialStorageMode = readLocalStorageMode(storagePrefDeps);

  const storageMode = ref<StorageMode>(initialStorageMode);
  const layoutMode = ref<WorkbenchLayoutMode>(hostSettings.layoutMode);
  const dockedWidthPreset = ref<DockedWidthPreset>(readDockedWidthPreference());
  const isMinimizedPill = ref(false);

  let storage: WorkbenchStorageProvider = storageFactory(initialStorageMode);
  let persistenceQueue = new PersistenceQueue(storage);
  let initialUnsavedThreadId: string | null = null;
  let threadRepo = new ThreadRepository(storage);
  let snapshotRepo = new SnapshotRepository(storage);
  const writeTx = new AssetWriteTransaction(hostAssetBridge, () => snapshotRepo);

  const isLoading = ref(true);
  const coreReadError = ref<string | null>(null);
  const threadReadError = ref<string | null>(null);
  const threadActionError = ref<string | null>(null);

  const saveStatus = ref<SaveQueueStatus>('idle');
  const lastSaveError = ref<string | null>(null);

  const generationAvailable = ref<boolean>(false);
  const generationUnavailableReason = ref<string | null>(null);
  const presetReaderAvailable = ref<boolean>(presetSync.isPresetReaderAvailable());
  const availablePresets = ref<string[]>([]);
  const loadedPresetName = ref<string>('');
  const presetSnapshot = ref<PresetSnapshot | null>(null);
  const missingNamedPreset = ref<string | null>(null);

  const config = reactive<WorkbenchConfigDocument>(createDefaultConfig(initialStorageMode));
  const threadsIndex = reactive<ThreadsIndexDocument>({
    schemaVersion: 1,
    activeThreadId: null,
    threads: [],
  });
  const activeThread = ref<ThreadDocument>(createDefaultThread());
  const draftInput = ref('');
  const pendingAttachments = ref<ReferenceDocAttachment[]>([]);
  const isParsingAttachment = ref(false);
  const attachmentError = ref<string | null>(null);
  let attachmentRevision = 0;
  // Phase 7C: Composer unsent image drafts (strictly isolated from dispatched TurnImageCache)
  const pendingImages = ref<EphemeralTurnImage[]>([]);
  const isProcessingImages = ref(false);
  const imageAttachError = ref<string | null>(null);
  let imageDraftRevision = 0;
  const hostPresetRevision = ref(0);

  const isGenerating = ref(false);
  const generatingThreadId = ref<string | null>(null);

  // --- Phase 2 Card Asset, Diff & Snapshot State ---
  const boundAsset = ref<BoundAssetState | null>(null);
  const assetLoading = ref(false);
  const assetError = ref<string | null>(null);
  const isWritingAsset = ref(false);
  const cardSnapshotsIndex = ref<CardSnapshotIndex | null>(null);
  const hasUnsavedAssetDrafts = ref(false);
  const lastWriteOutcome = ref<AssetWriteOutcome | null>(null);
  const pendingRegexAuthAvatar = ref<string | null>(null);
  const hostWorldbookNames = ref<string[]>([]);
  const activeHostCharacter = ref<{ avatar: string; name: string } | null>(null);
  const pendingQuickFill = ref<QuickFillRequest | null>(null);
  const assetEditorDraft = reactive<AssetEditorDraftState>(createEmptyAssetEditorDraft());
  // --- Phase 7B Native Standalone Worldbook State (Zero fake RawCharacterCard) ---
  const standaloneWorldbookAsset = ref<StandaloneWorldbookState | null>(null);
  const standaloneWorldbookLoading = ref(false);
  const standaloneWorldbookError = ref<string | null>(null);
  const standaloneWorldbookSnapshotsIndex = ref<CardSnapshotIndex | null>(null);
  const lastStandaloneWriteOutcome = ref<StandaloneWorldbookWriteOutcome | null>(null);
  const unconfirmedStandaloneCreate = ref<{
    worldbookName: string;
    expectedFingerprint: string;
    detail: string;
  } | null>(null);
  // --- Phase 3 Card Scripts & MVU Session State ---
  const activeCharScriptReloadNotice = ref<string | null>(null);
  const unlockedProtectedScriptKeys = reactive(new Set<string>());
  // --- Phase 4 Live Audition & Host Chat Telemetry State ---
  const isAuditionBusy = ref(false);
  const auditionReturnBookmark = ref<AuditionReturnBookmark | null>(readStoredAuditionBookmark());
  const auditionError = ref<string | null>(null);
  const auditionNotice = ref<string | null>(null);
  const hostLiveChat = ref<HostLiveChatSummary>(hostAuditionBridge.getLiveChatSummary());
  const hostChatRevision = ref(0);

  function setAuditionReturnBookmark(next: AuditionReturnBookmark | null): void {
    auditionReturnBookmark.value = next ? { ...next } : null;
    writeStoredAuditionBookmark(auditionReturnBookmark.value);
  }

  let disposed = false;
  let disposePromise: Promise<void> | null = null;
  let initPromise: Promise<void> | null = null;
  let unsubscribeHostAssets: (() => void) | null = null;
  let unsubscribeHostChatEvents: (() => void) | null = null;
  let assetLoadSeq = 0;
  let standaloneWbLoadSeq = 0;
  let writeTxWriting = false;
  const activeWriteSettlements = new Set<Promise<unknown>>();

  function makeScriptUnlockKey(avatar: string, scriptId: string): string {
    return `${avatar}::${scriptId}`;
  }

  function isCardScriptUnlocked(avatar: string, scriptId: string): boolean {
    if (!avatar || !scriptId) return false;
    return unlockedProtectedScriptKeys.has(makeScriptUnlockKey(avatar, scriptId));
  }

  function toggleCardScriptUnlock(avatar: string, scriptId: string): boolean {
    if (!avatar || !scriptId) return false;
    const key = makeScriptUnlockKey(avatar, scriptId);
    let nextUnlocked: boolean;
    if (unlockedProtectedScriptKeys.has(key)) {
      unlockedProtectedScriptKeys.delete(key);
      nextUnlocked = false;
    } else {
      unlockedProtectedScriptKeys.add(key);
      nextUnlocked = true;
    }
    if (boundAsset.value && boundAsset.value.avatar === avatar) {
      void recheckStagingDiffAgainstAsset(boundAsset.value);
    }
    return nextUnlocked;
  }

  function getUnlockedScriptIdSetForAvatar(avatar: string | undefined): Set<string> {
    const out = new Set<string>();
    if (!avatar) return out;
    const prefix = `${avatar}::`;
    for (const key of unlockedProtectedScriptKeys) {
      if (key.startsWith(prefix)) {
        out.add(key.slice(prefix.length));
      }
    }
    return out;
  }

  function dismissActiveCharScriptReloadNotice(): void {
    activeCharScriptReloadNotice.value = null;
  }

  function maybeNotifyActiveCharTavernHelperChanged(avatar: string, source: 'write' | 'rollback'): void {
    if (!hostAssetBridge.isActiveHostCharacter(avatar)) return;
    const msg =
      source === 'rollback'
        ? '回滚修改了酒馆当前正打开角色的卡内脚本（tavern_helper）。在导出卡片、打开酒馆助手脚本面板或实机运行新脚本前，请先切换一次角色或刷新页面，防止酒馆助手内存旧副本回写覆盖。'
        : '本次写入修改了酒馆当前正打开角色的卡内脚本（tavern_helper）。在导出卡片、打开酒馆助手脚本面板或实机运行新脚本前，请先切换一次角色或刷新页面，防止酒馆助手内存旧副本回写覆盖。';
    activeCharScriptReloadNotice.value = msg;
    notifyHost('warning', msg);
  }

  function syncWritingAssetFlag(): void {
    isWritingAsset.value =
      writeTxWriting || activeWriteSettlements.size > 0 || isAuditionBusy.value;
  }

  let unsubscribeQueue = persistenceQueue.subscribe((snap) => {
    saveStatus.value = snap.status;
    lastSaveError.value = snap.lastError;
  });

  const unsubscribeRunner = generationRunner.subscribe((state) => {
    isGenerating.value = state.isRunning;
    generatingThreadId.value = state.boundThreadId;
  });

  const unsubscribeWriteTx = writeTx.subscribe((writing) => {
    writeTxWriting = writing;
    syncWritingAssetFlag();
  });

  const isCoreReadOnly = computed(() => coreReadError.value !== null);

  const resolvedPresetName = computed<string>(() => {
    if (config.presetSourceMode === 'named' && config.selectedNamedPreset.trim()) {
      return config.selectedNamedPreset.trim();
    }
    return loadedPresetName.value || presetSnapshot.value?.name || '';
  });

  const classifiedPreset = computed(() => classifyPresetPrompts(presetSnapshot.value));

  const activeLensProfile = computed<PresetLensProfile | null>(() => {
    const key = resolvedPresetName.value;
    if (!key) return null;
    return config.presetProfiles[key] ?? null;
  });

  const selectedPresetPromptIds = computed<Set<string>>(
    () => new Set(activeLensProfile.value?.selectedPromptIds ?? []),
  );

  const groupedPreset = computed<GroupedPresetResult>(() =>
    groupPresetChecklistEntries(classifiedPreset.value.checklistEntries),
  );

  const selectablePresetEntryIdSet = computed<Set<string>>(() => {
    const out = new Set<string>();
    for (const g of groupedPreset.value.groups) {
      for (const id of g.selectableIds) out.add(id);
    }
    return out;
  });

  const selectablePresetEntryCount = computed<number>(() => groupedPreset.value.selectableCount);

  const retainedPresetEntryCount = computed<number>(() => {
    const validIds = selectablePresetEntryIdSet.value;
    let count = 0;
    for (const id of selectedPresetPromptIds.value) {
      if (validIds.has(id)) count += 1;
    }
    return count;
  });

  const taskProfiles = computed<TaskProfile[]>(() =>
    [...(config.taskProfiles ?? [])].sort((a, b) => (a.order ?? 100) - (b.order ?? 100)),
  );

  const threadProfileState = computed<ThreadProfileResolution>(() =>
    resolveThreadProfileState({
      thread: activeThread.value,
      profiles: taskProfiles.value,
      hasLoadedCard: Boolean(
        boundAsset.value && boundAsset.value.avatar === activeThread.value.boundCard?.avatar,
      ),
      hasLoadedWorldbook: Boolean(
        standaloneWorldbookAsset.value &&
          standaloneWorldbookAsset.value.status === 'loaded' &&
          standaloneWorldbookAsset.value.worldbookName === activeThread.value.boundWorldbookName,
      ),
      authoringMode: activeThread.value.authoringMode ?? 'brainstorm',
    }),
  );

  const activeTaskProfile = computed<TaskProfile | null>(
    () => threadProfileState.value.profile,
  );

  function getHostEnvelopeOptions(profile: TaskProfile | null = activeTaskProfile.value): ResponseEnvelopeOptions {
    const hostCtx = hostAssetBridge.getLiveContext();
    const reasoningCfg = hostCtx?.powerUserSettings?.reasoning;
    const hostReasoningPrefix =
      typeof reasoningCfg?.prefix === 'string' && reasoningCfg.prefix.trim()
        ? reasoningCfg.prefix
        : undefined;
    const hostReasoningSuffix =
      typeof reasoningCfg?.suffix === 'string' && reasoningCfg.suffix.trim()
        ? reasoningCfg.suffix
        : undefined;
    return {
      ...(hostReasoningPrefix ? { hostReasoningPrefix } : {}),
      ...(hostReasoningSuffix ? { hostReasoningSuffix } : {}),
      ...(profile?.outerContentTags?.length ? { outerContentTags: [...profile.outerContentTags] } : {}),
    };
  }

  const enabledPacks = computed<PromptPack[]>(() =>
    [...config.promptPacks]
      .filter((pack) => pack.enabled)
      .sort((a, b) => a.order - b.order),
  );

  const allQuickPrompts = computed<ActiveQuickPromptChip[]>(() => {
    const prefs = config.quickPromptPrefs ?? {};
    const hiddenSet = new Set<string>(prefs.hiddenKeys ?? []);
    const rawList: ActiveQuickPromptChip[] = [];
    const profState = threadProfileState.value;

    // 1. Active TaskProfile's own quick prompt capsules (isolated by `profile:<profileId>:<capsuleId>`)
    if (profState.profile && Array.isArray(profState.profile.quickPrompts)) {
      for (const capsule of profState.profile.quickPrompts) {
        if (!capsule.label.trim() || !capsule.prompt.trim()) continue;
        const key = makeProfileQuickPromptKey(profState.profile.id, capsule.id);
        rawList.push({
          ...capsule,
          key,
          source: 'profile',
          packId: profState.profile.id,
          packName: `模式 · ${profState.profile.name}`,
          hidden: hiddenSet.has(key),
        });
      }
    }

    // 2. Standalone user custom quick prompts (always available across modes)
    for (const item of config.customQuickPrompts ?? []) {
      if (!item.label.trim() || !item.prompt.trim()) continue;
      const key = makeCustomQuickPromptKey(item.id);
      rawList.push({
        id: item.id,
        label: item.label,
        prompt: item.prompt,
        action: item.action === 'send' ? 'send' : 'fill',
        category: item.category,
        key,
        source: 'custom',
        packId: '__custom__',
        packName: item.category?.trim() ? `自定义 · ${item.category.trim()}` : '自定义',
        hidden: hiddenSet.has(key),
      });
    }

    // 3. Global card-writing prompt pack capsules (strictly gated by `inheritGlobalCardContext`)
    if (profState.inheritGlobalCardContext) {
      for (const pack of enabledPacks.value) {
        for (const capsule of pack.quickPrompts) {
          if (!capsule.label.trim() || !capsule.prompt.trim()) continue;
          const key = makePackQuickPromptKey(pack.id, capsule.id);
          rawList.push({
            ...capsule,
            key,
            source: 'pack',
            packId: pack.id,
            packName: pack.name,
            hidden: hiddenSet.has(key),
          });
        }
      }
    }

    const orderList = prefs.order ?? [];
    if (orderList.length === 0) {
      return rawList;
    }

    const rankMap = new Map<string, number>();
    orderList.forEach((k, idx) => {
      if (!rankMap.has(k)) rankMap.set(k, idx);
    });

    return rawList
      .map((chip, naturalIdx) => ({ chip, naturalIdx }))
      .sort((a, b) => {
        const ra = rankMap.get(a.chip.key);
        const rb = rankMap.get(b.chip.key);
        if (ra !== undefined && rb !== undefined) return ra - rb;
        if (ra !== undefined) return -1;
        if (rb !== undefined) return 1;
        return a.naturalIdx - b.naturalIdx;
      })
      .map((entry) => entry.chip);
  });

  const activeQuickPrompts = computed<ActiveQuickPromptChip[]>(() =>
    allQuickPrompts.value.filter((chip) => !chip.hidden),
  );

  const quickPromptMaxVisible = computed<number | null>(() => {
    const val = config.quickPromptPrefs?.maxVisible;
    return typeof val === 'number' && Number.isFinite(val) && val > 0 ? Math.floor(val) : null;
  });

  function ensureQuickPromptPrefs(): QuickPromptBarPrefs {
    if (!config.quickPromptPrefs || typeof config.quickPromptPrefs !== 'object') {
      config.quickPromptPrefs = {};
    }
    return config.quickPromptPrefs;
  }

  function saveCustomQuickPrompt(input: {
    id?: string;
    label: string;
    prompt: string;
    action?: QuickPromptAction;
    category?: string;
  }): CustomQuickPrompt | null {
    if (!canMutate()) return null;
    const label = input.label.trim();
    const prompt = input.prompt;
    if (!label || !prompt.trim()) return null;

    if (!Array.isArray(config.customQuickPrompts)) {
      config.customQuickPrompts = [];
    }
    const now = Date.now();
    const existingIdx = input.id
      ? config.customQuickPrompts.findIndex((q) => q.id === input.id)
      : -1;

    const item: CustomQuickPrompt = {
      id: input.id?.trim() || createId('cqp'),
      label,
      prompt,
      action: input.action === 'send' ? 'send' : 'fill',
      ...(input.category?.trim() ? { category: input.category.trim() } : {}),
      updatedAt: now,
    };

    if (existingIdx >= 0) {
      config.customQuickPrompts.splice(existingIdx, 1, item);
    } else {
      config.customQuickPrompts.unshift(item);
      const prefs = ensureQuickPromptPrefs();
      const key = makeCustomQuickPromptKey(item.id);
      if (Array.isArray(prefs.hiddenKeys) && prefs.hiddenKeys.includes(key)) {
        prefs.hiddenKeys = prefs.hiddenKeys.filter((k) => k !== key);
      }
      if (Array.isArray(prefs.order) && prefs.order.length > 0 && !prefs.order.includes(key)) {
        prefs.order = [key, ...prefs.order];
      }
    }

    void enqueueConfigSave();
    return item;
  }

  function deleteCustomQuickPrompt(id: string): void {
    if (!canMutate() || !Array.isArray(config.customQuickPrompts)) return;
    const idx = config.customQuickPrompts.findIndex((q) => q.id === id);
    if (idx < 0) return;
    config.customQuickPrompts.splice(idx, 1);
    const key = makeCustomQuickPromptKey(id);
    if (config.quickPromptPrefs) {
      if (Array.isArray(config.quickPromptPrefs.order)) {
        config.quickPromptPrefs.order = config.quickPromptPrefs.order.filter((k) => k !== key);
      }
      if (Array.isArray(config.quickPromptPrefs.hiddenKeys)) {
        config.quickPromptPrefs.hiddenKeys = config.quickPromptPrefs.hiddenKeys.filter(
          (k) => k !== key,
        );
      }
    }
    void enqueueConfigSave();
  }

  function setQuickPromptHidden(key: string, hidden: boolean): void {
    if (!canMutate() || !key.trim()) return;
    const prefs = ensureQuickPromptPrefs();
    const set = new Set<string>(prefs.hiddenKeys ?? []);
    if (hidden) {
      set.add(key);
    } else {
      set.delete(key);
    }
    prefs.hiddenKeys = Array.from(set);
    void enqueueConfigSave();
  }

  function setQuickPromptOrder(orderedKeys: string[]): void {
    if (!canMutate()) return;
    const prefs = ensureQuickPromptPrefs();
    const cleaned = Array.from(
      new Set(orderedKeys.filter((k) => typeof k === 'string' && k.trim().length > 0)),
    );
    prefs.order = cleaned;
    void enqueueConfigSave();
  }

  function setQuickPromptMaxVisible(maxVisible: number | null): void {
    if (!canMutate()) return;
    const prefs = ensureQuickPromptPrefs();
    prefs.maxVisible =
      typeof maxVisible === 'number' && Number.isFinite(maxVisible) && maxVisible > 0
        ? Math.floor(maxVisible)
        : null;
    void enqueueConfigSave();
  }

  function resetQuickPromptBarPrefs(): void {
    if (!canMutate()) return;
    config.quickPromptPrefs = {};
    void enqueueConfigSave();
  }

  function setPackCapsuleAction(
    packId: string,
    capsuleId: string,
    action: QuickPromptAction,
  ): void {
    if (!canMutate()) return;
    const pack = config.promptPacks.find((p) => p.id === packId);
    if (!pack) return;
    const capsule = pack.quickPrompts.find((c) => c.id === capsuleId);
    if (!capsule || capsule.action === action) return;
    capsule.action = action === 'send' ? 'send' : 'fill';
    pack.updatedAt = Date.now();
    void enqueueConfigSave();
  }

  const authoringMode = computed<AuthoringMode>(
    () => activeThread.value.authoringMode ?? 'brainstorm',
  );

  const activeCompatLevel = computed<CompatLevel>(
    () => activeThread.value.compatLevel ?? DEFAULT_COMPAT_LEVEL,
  );

  function setActiveThreadCompatLevel(level: CompatLevel): void {
    if (!canMutate() || blockIfGenerating('切换兼容级别')) return;
    if (level !== 'isolated' && level !== 'standard' && level !== 'full') return;
    if (level === 'full' && !uiPrefs.fullCompatWarningAck) {
      updateUiPrefs({ fullCompatWarningAck: true });
    }
    if (activeThread.value.compatLevel === level) return;
    activeThread.value.compatLevel = level;
    activeThread.value.updatedAt = Date.now();
    void enqueueActiveThreadSave();
  }

  const IMAGE_ONLY_FALLBACK_TEXT = '请查看我附加的图片。';

  function cloneEphemeralImages(images: readonly EphemeralTurnImage[]): EphemeralTurnImage[] {
    return images.map((img) => ({
      meta: { ...img.meta },
      dataUrl: img.dataUrl,
    }));
  }

  function sumImageEstimatedTokens(images: readonly { meta: ImageAttachmentMeta }[]): number {
    let total = 0;
    for (const img of images) {
      total += img.meta.estimatedTokens;
    }
    return total;
  }

  function findPipelineImageAnchorToken(pipelineResult: PromptPipelineResult): string | undefined {
    for (const seg of pipelineResult.items) {
      if (seg.imageAnchorToken) return seg.imageAnchorToken;
    }
    return undefined;
  }

  function sanitizePromptsForSnapshot(
    prompts: readonly RolePrompt[],
    anchorToken?: string,
  ): RolePrompt[] {
    return prompts.map((m) => ({
      role: m.role,
      content: stripImageAnchorToken(m.content, anchorToken),
    }));
  }

  function buildChannelImageHydration(
    anchorToken: string | undefined,
    images: readonly EphemeralTurnImage[],
  ): ChannelImageHydrationRequest | undefined {
    if (!anchorToken || images.length === 0) return undefined;
    const metas = images.map((img) => ({ ...img.meta }));
    return {
      anchorToken,
      images: cloneEphemeralImages(images),
      onHydrationResult: (res) => {
        if (!lastSentPromptSnapshot.value) return;
        const info: LastSentImageHydrationInfo = {
          status: res.status,
          ...(res.targetRole ? { targetRole: res.targetRole } : {}),
          ...(typeof res.targetIndex === 'number' ? { targetIndex: res.targetIndex } : {}),
          imageCount: metas.length,
          images: metas.map((m) => ({ ...m })),
          ...(res.failureReason ? { failureReason: res.failureReason } : {}),
        };
        lastSentPromptSnapshot.value = {
          ...lastSentPromptSnapshot.value,
          imageHydration: info,
        };
      },
    };
  }

  function createFullCompatHookCallbacks(
    pipelineResult: PromptPipelineResult,
  ): {
    beforeBuildPayload?: (messages: RolePrompt[], signal: AbortSignal) => Promise<RolePrompt[]>;
    beforeSendPayload?: (
      payload: import('@/types').ChatCompletionPayload,
      signal: AbortSignal,
    ) => Promise<import('@/types').ChatCompletionPayload>;
  } {
    if (pipelineResult.compatLevel !== 'full') {
      return {};
    }

    const anchorToken = findPipelineImageAnchorToken(pipelineResult);

    return {
      beforeBuildPayload: async (_messages, signal) => {
        const res = await hookBridge.runPromptReadyHook({
          segments: pipelineResult.items.map((seg) => ({
            role: seg.role,
            content: seg.imageAnchorToken
              ? seg.content.trim().length > 0
                ? `${seg.content}\n${seg.imageAnchorToken}`
                : seg.imageAnchorToken
              : seg.content,
            segmentOrigin: seg.segmentOrigin,
          })),
          signal,
        });
        if (!res.aborted && lastSentPromptSnapshot.value) {
          lastSentPromptSnapshot.value = {
            ...lastSentPromptSnapshot.value,
            finalPrompts: sanitizePromptsForSnapshot(res.messages, anchorToken),
            hookApplied: res.applied,
            hookTimedOut: lastSentPromptSnapshot.value.hookTimedOut || res.timedOut,
            hookFallbackUsed: lastSentPromptSnapshot.value.hookFallbackUsed || res.fallbackUsed,
            hookDiffs: res.diffs.map((d) => ({
              ...d,
              ...(d.before
                ? {
                    before: {
                      role: d.before.role,
                      content: stripImageAnchorToken(d.before.content, anchorToken),
                    },
                  }
                : {}),
              ...(d.after
                ? {
                    after: {
                      role: d.after.role,
                      content: stripImageAnchorToken(d.after.content, anchorToken),
                    },
                  }
                : {}),
            })),
            warnings: [...lastSentPromptSnapshot.value.warnings, ...res.warnings],
          };
        }
        return res.messages;
      },
      beforeSendPayload: async (payload, signal) => {
        const res = await hookBridge.runSettingsReadyHook({ payload, signal });
        if (!res.aborted && lastSentPromptSnapshot.value) {
          lastSentPromptSnapshot.value = {
            ...lastSentPromptSnapshot.value,
            hookApplied: lastSentPromptSnapshot.value.hookApplied || res.applied,
            hookTimedOut: lastSentPromptSnapshot.value.hookTimedOut || res.timedOut,
            hookFallbackUsed: lastSentPromptSnapshot.value.hookFallbackUsed || res.fallbackUsed,
            settingsMutatedKeys: res.mutatedKeys,
            warnings: [...lastSentPromptSnapshot.value.warnings, ...res.warnings],
          };
        }
        return res.payload;
      },
    };
  }

  function getPipelineAdapters(includeExactTokenizer: boolean): PromptPipelineAdapters {
    const canExactCount =
      includeExactTokenizer &&
      typeof channel.countTokensAsync === 'function' &&
      (typeof channel.hasExactTokenizer !== 'function' || channel.hasExactTokenizer());
    return {
      macroBridge,
      regexBridge,
      ...(canExactCount
        ? { countTokensAsync: (text: string) => channel.countTokensAsync(text) }
        : {}),
    };
  }

  function hasHostExactTokenizer(): boolean {
    return (
      typeof channel.countTokensAsync === 'function' &&
      typeof channel.hasExactTokenizer === 'function' &&
      channel.hasExactTokenizer()
    );
  }

  function getBoundCardDisplayName(): string | undefined {
    const assetName = boundAsset.value?.card?.name || boundAsset.value?.card?.data?.name;
    if (typeof assetName === 'string' && assetName.trim()) return assetName.trim();
    const bindingName = activeThread.value.boundCard?.displayName;
    if (typeof bindingName === 'string' && bindingName.trim()) return bindingName.trim();
    return undefined;
  }

  function buildUnifiedPipelineInput(
    scenario: PromptPipelineScenario,
    overrides: Partial<PromptPipelineInput> = {},
  ): PromptPipelineInput {
    const tokenInfo = effectiveMaxTokensInfo.value;
    const profState = threadProfileState.value;
    const profile = profState.profile;
    const inheritGlobal = profState.inheritGlobalCardContext;
    const neutralCharScope = !profState.passBoundCardNameToHostBridges;
    return {
      scenario,
      compatLevel: activeCompatLevel.value,
      boundCardName: neutralCharScope ? '' : getBoundCardDisplayName(),
      neutralCharScope,
      hostMaxContext: tokenInfo.hostMaxContext,
      effectiveMaxOutputTokens: tokenInfo.effectiveMaxTokens,
      presetSnapshot: presetSnapshot.value,
      lensProfile: activeLensProfile.value,
      profileSystemPrompt: profile?.systemPrompt?.trim() ? profile.systemPrompt : undefined,
      profileSystemPromptName: profile ? `模式 · ${profile.name}` : undefined,
      protocolEnabled: profState.protocolEnabled,
      promptPacks: inheritGlobal ? config.promptPacks : [],
      threadHistory: activeThread.value.messages,
      currentUserInput: '',
      currentAttachments: undefined,
      protocolGuide: profState.protocolEnabled ? (activeProtocolGuide.value || undefined) : undefined,
      confirmedScratchpad: inheritGlobal ? (confirmedScratchpadText.value || undefined) : undefined,
      residentCardCatalog:
        profState.bindingKind === 'character_card'
          ? residentCatalogResult.value?.text
          : profState.bindingKind === 'standalone_worldbook'
            ? residentStandaloneCatalogResult.value?.text
            : undefined,
      activeBlueprint: inheritGlobal ? activeBlueprint.value : null,
      retainRecentReadTurns: effectiveRetainReadTurns.value,
      ...overrides,
    };
  }

  function recordLastSentSnapshot(
    pipelineResult: PromptPipelineResult,
    extras?: Partial<LastSentPromptSnapshot>,
  ): void {
    const anchorToken = findPipelineImageAnchorToken(pipelineResult);
    const anchoredSeg = pipelineResult.items.find((i) => (i.attachedImagesMeta?.length ?? 0) > 0);
    const initialHydration: LastSentImageHydrationInfo = anchoredSeg?.attachedImagesMeta?.length
      ? {
          status: 'none',
          targetRole: anchoredSeg.role,
          imageCount: anchoredSeg.attachedImagesMeta.length,
          images: anchoredSeg.attachedImagesMeta.map((m) => ({ ...m })),
        }
      : {
          status: 'none',
          imageCount: 0,
          images: [],
        };

    lastSentPromptSnapshot.value = {
      timestamp: Date.now(),
      scenario: pipelineResult.scenario,
      compatLevel: pipelineResult.compatLevel,
      rawItems: pipelineResult.rawItems.map((i) => {
        const copy = { ...i };
        delete copy.imageAnchorToken;
        return copy;
      }),
      processedItems: pipelineResult.items.map((i) => {
        const copy = { ...i, stageWarnings: [...i.stageWarnings] };
        delete copy.imageAnchorToken;
        return copy;
      }),
      finalPrompts: sanitizePromptsForSnapshot(pipelineResult.orderedPrompts, anchorToken),
      hookApplied: false,
      hookTimedOut: false,
      hookFallbackUsed: false,
      hookDiffs: [],
      settingsMutatedKeys: [],
      warnings: pipelineResult.warnings.map((w) => ({ ...w })),
      metrics: { ...pipelineResult.metrics },
      imageHydration: initialHydration,
      ...extras,
    };
  }

  function clearPendingContextOverflow(): void {
    pendingContextOverflow.value = null;
    pendingOverflowCtx = null;
  }

  function invalidatePreFlightGeneration(): void {
    preFlightGenerationSeq++;
    clearPendingContextOverflow();
    pendingReleasedImageConfirm.value = null;
  }

  function abortActiveImageIngest(): void {
    imageDraftRevision++;
    for (const ctrl of activeImageIngestControllers) {
      try {
        ctrl.abort();
      } catch {
        // Ignore abort errors
      }
    }
    activeImageIngestControllers.clear();
    isProcessingImages.value = false;
  }

  function clearPendingImages(): void {
    abortActiveImageIngest();
    pendingImages.value = [];
    imageAttachError.value = null;
  }

  function removePendingImage(imageId: string): void {
    pendingImages.value = pendingImages.value.filter((img) => img.meta.id !== imageId);
  }

  function hasLiveTurnImagesForMessage(messageId: string): boolean {
    void turnImageCacheRevision.value;
    const tid = activeThread.value?.id;
    if (!tid || !messageId) return false;
    return turnImageCache.hasTurnImages(tid, messageId);
  }

  function getTurnImageCacheStats() {
    void turnImageCacheRevision.value;
    return turnImageCache.getStats();
  }

  async function ingestPendingImages(files: FileList | readonly File[]): Promise<void> {
    const fileList = Array.from(files);
    if (!fileList.length || !canMutate() || threadReadError.value || isLoading.value || isWritingAsset.value) {
      return;
    }
    if (isProcessingImages.value) {
      imageAttachError.value = '上一批图片正在压缩转码，请完成后再添加。';
      return;
    }
    const revision = ++imageDraftRevision;
    const originThreadId = activeThread.value.id;
    const originStorage = storage;
    const controller = new AbortController();
    activeImageIngestControllers.add(controller);
    imageAttachError.value = null;
    isProcessingImages.value = true;

    const isStillCurrent = () =>
      !disposed &&
      !controller.signal.aborted &&
      revision === imageDraftRevision &&
      activeThread.value.id === originThreadId &&
      storage === originStorage;

    try {
      // Lazy-loaded image ingestion module (§6.1) — never bundled into thin launcher or eager core
      const mod = await import('@/domain/imageIngest');
      if (!isStillCurrent()) return;

      const result = await mod.ingestImageFiles(fileList, {
        existingCount: pendingImages.value.length,
        signal: controller.signal,
        transcodeAdapter: deps.imageTranscodeAdapter,
      });
      if (!isStillCurrent() || result.aborted) return;

      if (result.images.length > 0) {
        pendingImages.value = [...pendingImages.value, ...result.images];
      }
      if (result.errors.length > 0) {
        imageAttachError.value = result.errors.join('；');
      }
    } catch (err) {
      if (isStillCurrent()) {
        imageAttachError.value = err instanceof Error ? err.message : String(err);
      }
    } finally {
      activeImageIngestControllers.delete(controller);
      if (revision === imageDraftRevision) {
        isProcessingImages.value = false;
      }
    }
  }

  function saveActiveThreadComposerDraft(): void {
    const tid = activeThread.value?.id;
    if (!tid) return;
    const text = draftInput.value;
    const atts = pendingAttachments.value.map((a) => ({ ...a }));
    const imgs = cloneEphemeralImages(pendingImages.value);
    if (text || atts.length > 0 || imgs.length > 0) {
      composerDraftsByThreadId.set(tid, { text, attachments: atts, images: imgs });
    } else {
      composerDraftsByThreadId.delete(tid);
    }
  }

  function restoreThreadComposerDraft(threadId: string): void {
    attachmentRevision++;
    attachmentError.value = null;
    isParsingAttachment.value = false;
    abortActiveImageIngest();
    imageAttachError.value = null;
    const saved = composerDraftsByThreadId.get(threadId);
    draftInput.value = saved?.text ?? '';
    pendingAttachments.value = saved ? saved.attachments.map((a) => ({ ...a })) : [];
    pendingImages.value = saved ? cloneEphemeralImages(saved.images) : [];
  }

  function clearAllComposerDrafts(): void {
    composerDraftsByThreadId.clear();
    draftInput.value = '';
    clearPendingAttachments();
    clearPendingImages();
  }

  const stagingDiffItems = computed<StagingDiffItem[]>(
    () => activeThread.value.stagingDiff ?? [],
  );

  const pendingDiffCount = computed<number>(
    () => stagingDiffItems.value.filter((item) => item.status !== 'applied').length,
  );

  const contextBudget = computed<ContextBudgetSettings>(() =>
    normalizeContextBudget(config.contextBudget),
  );

  const effectiveMaxTokensInfo = computed<EffectiveMaxTokensInfo>(() => {
    void hostPresetRevision.value;
    if (typeof channel.getEffectiveMaxTokensInfo === 'function') {
      return channel.getEffectiveMaxTokensInfo(contextBudget.value.maxOutputTokensOverride);
    }
    const override = contextBudget.value.maxOutputTokensOverride;
    return {
      hostMaxTokens: null,
      effectiveMaxTokens: override,
      isOverridden: override !== null,
      hostMaxContext: null,
    };
  });

  const effectiveRetainReadTurns = computed<number | null>(() =>
    contextBudget.value.unlimitedPassThrough
      ? null
      : contextBudget.value.retainRecentReadTurns,
  );

  const residentCatalogResult = computed(() =>
    boundAsset.value
      ? buildResidentCardCatalog(boundAsset.value, {
          maxChars: contextBudget.value.catalogMaxChars,
          mvuSummaryMaxChars: contextBudget.value.mvuSummaryMaxChars,
          unlimited: contextBudget.value.unlimitedPassThrough,
        })
      : null,
  );

  const residentStandaloneCatalogResult = computed(() =>
    standaloneWorldbookAsset.value && standaloneWorldbookAsset.value.status === 'loaded'
      ? buildResidentStandaloneWorldbookCatalog(standaloneWorldbookAsset.value, {
          maxChars: contextBudget.value.catalogMaxChars,
          unlimited: contextBudget.value.unlimitedPassThrough,
        })
      : null,
  );

  const activeProtocolGuide = computed(() => {
    const state = threadProfileState.value;
    if (!state.protocolEnabled) return '';
    if (state.effectiveProtocolPolicy === 'card_full' && boundAsset.value) {
      return getBuiltInProtocolGuide(authoringMode.value);
    }
    if (
      state.effectiveProtocolPolicy === 'worldbook_only' &&
      standaloneWorldbookAsset.value?.status === 'loaded'
    ) {
      return getStandaloneWorldbookProtocolGuide(authoringMode.value);
    }
    if (state.effectiveProtocolPolicy === 'manuals_only' || state.effectiveProtocolPolicy === 'worldbook_only') {
      return getUnboundManualProtocolGuide();
    }
    return '';
  });

  const confirmedScratchpadText = computed<string>(() => {
    if (!config.mountConfirmedScratchpad) return '';
    const confirmedItems = config.scratchpad.filter(
      (item) => item.status === 'confirmed' && typeof item.content === 'string' && item.content.trim().length > 0,
    );
    if (confirmedItems.length === 0) return '';
    const blocks = confirmedItems.map(
      (item) => `### ${item.title || '已拍板设定'}\n${item.content.trim()}`,
    );
    return `[草稿本 — 已拍板共识 (Confirmed)]\n以下为创作者已明确拍板的共识锚点，后续构思与改卡请直接遵守，勿推翻重来：\n\n${blocks.join('\n\n')}`;
  });

  const activeBlueprint = computed<AuthoringBlueprint | null>(() => {
    const bpId = activeThread.value.activeBlueprintId;
    if (!bpId) return null;
    const list = config.authoringBlueprints ?? [];
    return list.find((bp) => bp.id === bpId) ?? null;
  });

  const effectiveManuals = computed(() => listEffectiveManuals(config.manualOverrides));

  const boundCardHasRegex = computed(() =>
    boundAsset.value ? getCardScopedRegexes(boundAsset.value.card).length > 0 : false,
  );

  const boundCardRegexAuthorized = computed(() =>
    boundAsset.value ? hostAssetBridge.isCardRegexAuthorized(boundAsset.value.avatar) : true,
  );

  const boundCardScriptsEnabledStatus = computed<'enabled' | 'disabled' | 'unknown'>(() =>
    boundAsset.value ? hostAssetBridge.getCardScriptsEnabledStatus(boundAsset.value.avatar) : 'unknown',
  );

  const mvuCdnPreference = computed<MvuCdnPreference>(() => ({
    cdnHost: config.mvuCdnPreference?.cdnHost || DEFAULT_MVU_CDN_HOST,
    customPrefix: config.mvuCdnPreference?.customPrefix || '',
    allowSandboxCdn: Boolean(config.mvuCdnPreference?.allowSandboxCdn),
  }));

  /**
   * P1-2: Blocks sending/regenerating on a card-bound thread whenever its bound asset is still
   * loading, failed to load, missing on disk, or mismatched with the thread's bound avatar.
   */
  const boundAssetBlockReason = computed<string | null>(() => {
    const avatar = activeThread.value.boundCard?.avatar;
    if (avatar) {
      if (assetLoading.value) {
        return '正在加载绑定角色卡资产，请稍候完成后再发送。';
      }
      if (activeThread.value.boundCard?.missing) {
        return '目标角色卡在服务端已不存在，已禁止带卡对话发送。请先从快照另存恢复、重新绑定现有卡或解绑转为自由脑暴会话。';
      }
      if (!boundAsset.value || boundAsset.value.avatar !== avatar) {
        return '绑定角色卡资产尚未加载就绪，已禁止带卡对话发送。请先点击刷新重试或解除绑卡。';
      }
      return null;
    }

    const wbName = activeThread.value.boundWorldbookName?.trim();
    if (wbName) {
      if (standaloneWorldbookLoading.value) {
        return `正在加载独立世界书「${wbName}」，请稍候完成后再发送。`;
      }
      if (standaloneWorldbookAsset.value?.status === 'missing') {
        return `绑定的独立世界书「${wbName}」在服务端已不存在（已保留原书名）。请刷新重试、重新选书、重建同名书或解绑。`;
      }
      if (
        !standaloneWorldbookAsset.value ||
        standaloneWorldbookAsset.value.worldbookName !== wbName ||
        standaloneWorldbookAsset.value.status !== 'loaded'
      ) {
        return `独立世界书「${wbName}」尚未加载就绪，请先点击刷新重试或重新选书。`;
      }
    }
    return null;
  });

  const TYPING_PLACEHOLDER_SENTINEL = '__ST_CW_TYPING_TURN_PLACEHOLDER__';

  const hasDraftOrAttachments = computed<boolean>(
    () =>
      draftInput.value.trim().length > 0 ||
      pendingAttachments.value.length > 0 ||
      pendingImages.value.length > 0,
  );

  // Layer 1 preview pipeline: caches S1 + S2 (macros) + S3 (regex) independent of per-keystroke composer edits.
  const basePreviewPipeline = computed<PromptPipelineResult>(() => {
    void hostPresetRevision.value;
    return runPromptPipelineSync(
      buildUnifiedPipelineInput('preview', {
        currentUserInput: hasDraftOrAttachments.value ? TYPING_PLACEHOLDER_SENTINEL : '',
        currentAttachments: undefined,
      }),
      getPipelineAdapters(false),
    );
  });

  // Layer 2 preview pipeline: substitutes only the live composer segment on keystrokes without re-running S2/S3.
  const assembledPreview = computed<PromptPipelineResult>(() => {
    const base = basePreviewPipeline.value;
    if (!hasDraftOrAttachments.value) {
      return base;
    }

    const rawLiveTurnText = formatMessageWithAttachments(
      draftInput.value,
      pendingAttachments.value,
      undefined,
      false,
      threadProfileState.value.protocolEnabled,
    );
    const hasPendingImgs = pendingImages.value.length > 0;
    const liveTurnText =
      rawLiveTurnText.trim().length > 0
        ? rawLiveTurnText
        : hasPendingImgs
          ? IMAGE_ONLY_FALLBACK_TEXT
          : '';
    const onlyAttachments =
      draftInput.value.trim().length === 0 && !hasPendingImgs && pendingAttachments.value.length > 0;
    const liveOrigin = onlyAttachments ? ('attachment' as const) : ('user_input' as const);
    const liveTokens = estimateTokens(liveTurnText);
    const liveImagesMeta = hasPendingImgs
      ? pendingImages.value.map((img) => ({ ...img.meta }))
      : undefined;
    const liveImageTokens = hasPendingImgs ? sumImageEstimatedTokens(pendingImages.value) : 0;

    const updatedRawItems = base.rawItems.map((item) =>
      item.source === 'user_input'
        ? {
            ...item,
            segmentOrigin: liveOrigin,
            sourceName: hasPendingImgs ? '当前用户输入（含附图）' : '当前用户输入',
            content: liveTurnText,
            charCount: liveTurnText.length,
            estimatedTokens: liveTokens,
            ...(liveImagesMeta ? { attachedImagesMeta: liveImagesMeta } : {}),
          }
        : item,
    );

    const updatedItems = base.items.map((seg) =>
      seg.source === 'user_input'
        ? {
            ...seg,
            segmentOrigin: liveOrigin,
            sourceName: hasPendingImgs ? '当前用户输入（含附图）' : '当前用户输入',
            rawContent: liveTurnText,
            content: liveTurnText,
            charCount: liveTurnText.length,
            estimatedTokens: liveTokens,
            ...(liveImagesMeta ? { attachedImagesMeta: liveImagesMeta } : {}),
          }
        : seg,
    );

    const orderedPrompts: RolePrompt[] = [];
    for (const seg of updatedItems) {
      if (seg.content.trim().length === 0) continue;
      orderedPrompts.push({ role: seg.role, content: seg.content });
    }

    const totalChars = orderedPrompts.reduce((sum, m) => sum + m.content.length, 0);
    const estimatedTokensTotal =
      orderedPrompts.reduce((sum, m) => sum + estimateTokens(m.content), 0) + liveImageTokens;
    const metrics = computeContextBudgetMetrics({
      totalChars,
      estimatedTokens: estimatedTokensTotal,
      measuredTokens: estimatedTokensTotal,
      tokenCountSource: 'estimated',
      hostMaxContext: base.metrics.hostMaxContext,
      effectiveMaxOutputTokens: base.metrics.effectiveMaxOutputTokens,
      imageEstimatedTokens: liveImageTokens,
    });

    return {
      ...base,
      rawItems: updatedRawItems,
      items: updatedItems,
      orderedPrompts,
      totalChars,
      estimatedTokens: estimatedTokensTotal,
      metrics,
    };
  });

  function resetAssetEditorDraft(): void {
    const empty = createEmptyAssetEditorDraft();
    assetEditorDraft.ownerKey = empty.ownerKey;
    assetEditorDraft.wbOwnerName = empty.wbOwnerName;
    assetEditorDraft.activeSubTab = empty.activeSubTab;
    assetEditorDraft.cardDraft = empty.cardDraft;
    assetEditorDraft.cardBaseline = empty.cardBaseline;
    assetEditorDraft.editingWbUid = null;
    assetEditorDraft.wbInitialForm = empty.wbInitialForm;
    assetEditorDraft.wbDraftForm = empty.wbDraftForm;
    assetEditorDraft.wbBaselineEntry = null;
    assetEditorDraft.editingRegexId = null;
    assetEditorDraft.rxInitialForm = empty.rxInitialForm;
    assetEditorDraft.rxDraftForm = empty.rxDraftForm;
    assetEditorDraft.rxBaselineEntry = null;
    assetEditorDraft.editingScriptId = null;
    assetEditorDraft.scriptInitialForm = empty.scriptInitialForm;
    assetEditorDraft.scriptDraftForm = empty.scriptDraftForm;
    assetEditorDraft.scriptBaselineEntry = null;
    assetEditorDraft.mvuSchemaDraft = empty.mvuSchemaDraft;
  }

  function extractCardDraftFields(asset: BoundAssetState): AssetEditorDraftState['cardBaseline'] {
    const c = asset.card;
    return {
      description: getCardTextField(c, 'description'),
      first_mes: getCardTextField(c, 'first_mes'),
      creator: getCardTextField(c, 'creator'),
      character_version: getCardTextField(c, 'character_version'),
      creator_notes: getCardTextField(c, 'creator_notes'),
      alternate_greetings: [...getCardAlternateGreetings(c)],
    };
  }

  function isCardDraftDirty(): boolean {
    if (!boundAsset.value) return false;
    const cur = assetEditorDraft.cardDraft;
    const base = assetEditorDraft.cardBaseline;
    if (
      cur.description !== base.description ||
      cur.first_mes !== base.first_mes ||
      cur.creator !== base.creator ||
      cur.character_version !== base.character_version ||
      cur.creator_notes !== base.creator_notes
    ) {
      return true;
    }
    if (cur.alternate_greetings.length !== base.alternate_greetings.length) {
      return true;
    }
    for (let i = 0; i < cur.alternate_greetings.length; i++) {
      if (cur.alternate_greetings[i] !== base.alternate_greetings[i]) {
        return true;
      }
    }
    return false;
  }

  function isWorldbookDraftDirty(): boolean {
    const hasActiveWb = Boolean(
      boundAsset.value || standaloneWorldbookAsset.value?.status === 'loaded',
    );
    if (!hasActiveWb || assetEditorDraft.editingWbUid === null) return false;
    if (assetEditorDraft.editingWbUid === 'new') return true;
    if (!assetEditorDraft.wbBaselineEntry) return false;
    return (
      buildIncrementalWorldbookUpdateOp(
        assetEditorDraft.wbBaselineEntry,
        assetEditorDraft.wbInitialForm,
        assetEditorDraft.wbDraftForm,
        assetEditorDraft.wbOwnerName,
      ) !== null
    );
  }

  function isRegexDraftDirty(): boolean {
    if (!boundAsset.value || assetEditorDraft.editingRegexId === null) return false;
    if (assetEditorDraft.editingRegexId === 'new') return true;
    if (!assetEditorDraft.rxBaselineEntry) return false;
    return (
      buildIncrementalRegexUpdateOp(
        assetEditorDraft.rxBaselineEntry,
        assetEditorDraft.rxInitialForm,
        assetEditorDraft.rxDraftForm,
      ) !== null
    );
  }

  function isScriptDraftDirty(): boolean {
    if (!boundAsset.value || assetEditorDraft.editingScriptId === null) return false;
    if (assetEditorDraft.editingScriptId === 'new') return true;
    if (!assetEditorDraft.scriptBaselineEntry) return false;
    return (
      buildIncrementalCardScriptUpdateOp(
        assetEditorDraft.scriptBaselineEntry,
        assetEditorDraft.scriptInitialForm,
        assetEditorDraft.scriptDraftForm,
      ) !== null
    );
  }

  function isMvuSchemaDraftDirty(): boolean {
    if (!boundAsset.value || !assetEditorDraft.mvuSchemaDraft.ownerScriptId) return false;
    return assetEditorDraft.mvuSchemaDraft.draftCode !== assetEditorDraft.mvuSchemaDraft.initialCode;
  }

  function recomputeHasUnsavedAssetDrafts(): void {
    hasUnsavedAssetDrafts.value =
      isCardDraftDirty() ||
      isWorldbookDraftDirty() ||
      isRegexDraftDirty() ||
      isScriptDraftDirty() ||
      isMvuSchemaDraftDirty();
  }

  /**
   * Resets ONLY the Card sub-editor (`cardDraft` / `cardBaseline`) back to the current
   * bound asset baseline without touching any in-progress Worldbook, Regex, Script, or MVU draft.
   */
  function resetCardSubEditorDraft(): void {
    const asset = boundAsset.value;
    if (!asset) return;
    const fresh = extractCardDraftFields(asset);
    assetEditorDraft.cardBaseline = {
      ...fresh,
      alternate_greetings: [...fresh.alternate_greetings],
    };
    assetEditorDraft.cardDraft = {
      ...fresh,
      alternate_greetings: [...fresh.alternate_greetings],
    };
    recomputeHasUnsavedAssetDrafts();
  }

  /**
   * Resets ONLY the Worldbook sub-editor (`editingWbUid` / `wbBaselineEntry` / `wbInitialForm` /
   * `wbDraftForm`) and recomputes global dirty state without touching Card, Regex, Script, or MVU
   * Schema unsaved drafts (§2.1 item 1).
   */
  function resetWorldbookSubEditorDraft(): void {
    const freshForm = createWorldbookEntryFormState();
    assetEditorDraft.editingWbUid = null;
    assetEditorDraft.wbBaselineEntry = null;
    assetEditorDraft.wbInitialForm = deepClone(freshForm);
    assetEditorDraft.wbDraftForm = freshForm;
    assetEditorDraft.wbOwnerName =
      boundAsset.value?.primaryWorldbookName ??
      standaloneWorldbookAsset.value?.worldbookName ??
      '';
    recomputeHasUnsavedAssetDrafts();
  }

  function syncAssetEditorDraftWithStandaloneWorldbook(force = false): void {
    const wbState = standaloneWorldbookAsset.value;
    if (!wbState || wbState.status !== 'loaded' || !wbState.worldbook) {
      if (force || !isWorldbookDraftDirty()) {
        assetEditorDraft.editingWbUid = null;
        assetEditorDraft.wbBaselineEntry = null;
        assetEditorDraft.wbOwnerName = wbState?.worldbookName ?? '';
        recomputeHasUnsavedAssetDrafts();
      }
      return;
    }

    const ownerKey = `${activeThread.value.id}::wb://${wbState.worldbookName}`;
    if (force || assetEditorDraft.ownerKey !== ownerKey) {
      assetEditorDraft.ownerKey = ownerKey;
      assetEditorDraft.activeSubTab = 'worldbook';
      assetEditorDraft.wbOwnerName = wbState.worldbookName;
      assetEditorDraft.editingWbUid = null;
      assetEditorDraft.wbBaselineEntry = null;
      const freshForm = createWorldbookEntryFormState();
      assetEditorDraft.wbInitialForm = deepClone(freshForm);
      assetEditorDraft.wbDraftForm = freshForm;
      recomputeHasUnsavedAssetDrafts();
      return;
    }

    if (typeof assetEditorDraft.editingWbUid === 'number' && !isWorldbookDraftDirty()) {
      const entryKey =
        assetEditorDraft.wbOwnerName === wbState.worldbookName
          ? findWorldbookEntryKey(wbState.worldbook, assetEditorDraft.editingWbUid)
          : null;
      if (entryKey) {
        const freshEntry = wbState.worldbook.entries[entryKey];
        const nextForm = createWorldbookEntryFormState(freshEntry);
        assetEditorDraft.wbBaselineEntry = deepClone(freshEntry);
        assetEditorDraft.wbInitialForm = deepClone(nextForm);
        assetEditorDraft.wbDraftForm = nextForm;
      } else {
        assetEditorDraft.editingWbUid = null;
        assetEditorDraft.wbBaselineEntry = null;
      }
    } else if (assetEditorDraft.editingWbUid === null) {
      assetEditorDraft.wbOwnerName = wbState.worldbookName;
    }
    recomputeHasUnsavedAssetDrafts();
  }

  function syncAssetEditorDraftWithBoundAsset(force = false): void {
    const asset = boundAsset.value;
    if (!asset) {
      if (force) {
        resetAssetEditorDraft();
        hasUnsavedAssetDrafts.value = false;
      }
      return;
    }

    const ownerKey = `${activeThread.value.id}::${asset.avatar}`;
    const fresh = extractCardDraftFields(asset);
    const sameOwner = !force && assetEditorDraft.ownerKey === ownerKey;

    if (!sameOwner) {
      assetEditorDraft.ownerKey = ownerKey;
      assetEditorDraft.wbOwnerName = asset.primaryWorldbookName ?? '';
      assetEditorDraft.cardBaseline = {
        ...fresh,
        alternate_greetings: [...fresh.alternate_greetings],
      };
      assetEditorDraft.cardDraft = {
        ...fresh,
        alternate_greetings: [...fresh.alternate_greetings],
      };
      assetEditorDraft.editingWbUid = null;
      assetEditorDraft.wbBaselineEntry = null;
      assetEditorDraft.editingRegexId = null;
      assetEditorDraft.rxBaselineEntry = null;
      assetEditorDraft.editingScriptId = null;
      assetEditorDraft.scriptBaselineEntry = null;
      assetEditorDraft.scriptInitialForm = createCardScriptFormState();
      assetEditorDraft.scriptDraftForm = createCardScriptFormState();
      assetEditorDraft.mvuSchemaDraft = {
        ownerScriptId: null,
        initialCode: '',
        draftCode: '',
        baselineScript: null,
      };
      if (force) {
        hasUnsavedAssetDrafts.value = false;
      } else {
        recomputeHasUnsavedAssetDrafts();
      }
      return;
    }

    // Same thread & same card (`force === false`):
    // Advance baselines and sync ONLY clean fields/sub-editors while preserving unsaved drafts
    // and freezing starting conflict baselines on dirty fields (e.g. a second plain save after
    // conflict still checks against the original baseline instead of silently overwriting).
    const scalarKeys = [
      'description',
      'first_mes',
      'creator',
      'character_version',
      'creator_notes',
    ] as const;
    for (const k of scalarKeys) {
      if (assetEditorDraft.cardDraft[k] === assetEditorDraft.cardBaseline[k]) {
        assetEditorDraft.cardDraft[k] = fresh[k];
        assetEditorDraft.cardBaseline[k] = fresh[k];
      }
    }

    const curAlts = assetEditorDraft.cardDraft.alternate_greetings;
    const prevAlts = assetEditorDraft.cardBaseline.alternate_greetings;
    const altsClean =
      curAlts.length === prevAlts.length && curAlts.every((v, i) => v === prevAlts[i]);
    if (altsClean) {
      assetEditorDraft.cardDraft.alternate_greetings = [...fresh.alternate_greetings];
      assetEditorDraft.cardBaseline.alternate_greetings = [...fresh.alternate_greetings];
    }

    // Worldbook sub-editor: preserve dirty form & locked wbOwnerName (even if externally unbound/missing);
    // refresh or close only when clean.
    if (asset.primaryWorldbookStatus !== 'loaded' || !asset.worldbook) {
      if (!isWorldbookDraftDirty()) {
        assetEditorDraft.editingWbUid = null;
        assetEditorDraft.wbBaselineEntry = null;
        assetEditorDraft.wbOwnerName = asset.primaryWorldbookName ?? '';
      }
    } else if (typeof assetEditorDraft.editingWbUid === 'number') {
      if (!isWorldbookDraftDirty()) {
        const wbSwitched =
          Boolean(assetEditorDraft.wbOwnerName) &&
          assetEditorDraft.wbOwnerName !== asset.primaryWorldbookName;
        const entryKey = wbSwitched
          ? null
          : findWorldbookEntryKey(asset.worldbook, assetEditorDraft.editingWbUid);
        if (entryKey) {
          const freshEntry = asset.worldbook.entries[entryKey];
          const nextForm = createWorldbookEntryFormState(freshEntry);
          assetEditorDraft.wbBaselineEntry = deepClone(freshEntry);
          assetEditorDraft.wbInitialForm = deepClone(nextForm);
          assetEditorDraft.wbDraftForm = nextForm;
          assetEditorDraft.wbOwnerName = asset.primaryWorldbookName ?? '';
        } else {
          assetEditorDraft.editingWbUid = null;
          assetEditorDraft.wbBaselineEntry = null;
          assetEditorDraft.wbOwnerName = asset.primaryWorldbookName ?? '';
        }
      }
    } else if (assetEditorDraft.editingWbUid === null) {
      assetEditorDraft.wbOwnerName = asset.primaryWorldbookName ?? '';
    }

    // Regex sub-editor: preserve dirty form; refresh or close only when clean
    if (typeof assetEditorDraft.editingRegexId === 'string' && assetEditorDraft.editingRegexId !== 'new') {
      if (!isRegexDraftDirty()) {
        const freshRx = getCardScopedRegexes(asset.card).find(
          (r) => r.id === assetEditorDraft.editingRegexId,
        );
        if (freshRx) {
          const nextForm = createRegexScriptFormState(freshRx);
          assetEditorDraft.rxBaselineEntry = deepClone(freshRx);
          assetEditorDraft.rxInitialForm = deepClone(nextForm);
          assetEditorDraft.rxDraftForm = nextForm;
        } else {
          assetEditorDraft.editingRegexId = null;
          assetEditorDraft.rxBaselineEntry = null;
        }
      }
    }

    // Card Script sub-editor (§2.1 item 4): freeze dirty scriptBaselineEntry across sibling saves & external refreshes;
    // refresh or close ONLY when clean!
    const freshScripts = normalizeCardScriptsReadOnly(asset.card).scripts;
    if (typeof assetEditorDraft.editingScriptId === 'string' && assetEditorDraft.editingScriptId !== 'new') {
      if (!isScriptDraftDirty()) {
        const freshSc = freshScripts.find((s) => s.id === assetEditorDraft.editingScriptId);
        if (freshSc) {
          const nextForm = createCardScriptFormState(freshSc);
          assetEditorDraft.scriptBaselineEntry = deepClone(freshSc);
          assetEditorDraft.scriptInitialForm = deepClone(nextForm);
          assetEditorDraft.scriptDraftForm = nextForm;
        } else {
          assetEditorDraft.editingScriptId = null;
          assetEditorDraft.scriptBaselineEntry = null;
        }
      }
    }

    // MVU Schema Studio sub-editor (§2.1 item 4): freeze dirty schema draft & baseline across sibling saves/refreshes!
    if (assetEditorDraft.mvuSchemaDraft.ownerScriptId && !isMvuSchemaDraftDirty()) {
      const freshSchemaSc = freshScripts.find(
        (s) => s.id === assetEditorDraft.mvuSchemaDraft.ownerScriptId,
      );
      if (freshSchemaSc) {
        assetEditorDraft.mvuSchemaDraft.baselineScript = deepClone(freshSchemaSc);
        assetEditorDraft.mvuSchemaDraft.initialCode = freshSchemaSc.content;
        assetEditorDraft.mvuSchemaDraft.draftCode = freshSchemaSc.content;
      } else {
        assetEditorDraft.mvuSchemaDraft = {
          ownerScriptId: null,
          initialCode: '',
          draftCode: '',
          baselineScript: null,
        };
      }
    }

    recomputeHasUnsavedAssetDrafts();
  }

  /**
   * P1-2: Synchronously clears any previous thread/card projection in the exact tick
   * that `activeThread` or `activeThread.boundCard` changes, preventing stale cross-card reads.
   */
  function clearBoundAssetProjection(): void {
    assetLoadSeq++;
    standaloneWbLoadSeq++;
    boundAsset.value = null;
    cardSnapshotsIndex.value = null;
    assetLoading.value = false;
    assetError.value = null;
    lastWriteOutcome.value = null;
    standaloneWorldbookAsset.value = null;
    standaloneWorldbookLoading.value = false;
    standaloneWorldbookError.value = null;
    standaloneWorldbookSnapshotsIndex.value = null;
    lastStandaloneWriteOutcome.value = null;
    unconfirmedStandaloneCreate.value = null;
    activeCharScriptReloadNotice.value = null;
    hasUnsavedAssetDrafts.value = false;
    resetAssetEditorDraft();
  }

  function canMutate(): boolean {
    return !disposed && coreReadError.value === null;
  }

  function assetWriteBlockReason(kind: 'character_card' | 'standalone_worldbook'): string | null {
    const profile = threadProfileState.value;
    if (!canMutate() || threadReadError.value !== null || profile.status !== 'ok' ||
        profile.bindingKind !== kind) {
      return profile.blockReason || '当前对话只读或目标类型不匹配，无法写入资产。';
    }
    return null;
  }

  function blockIfWritingAsset(actionLabel?: string): boolean {
    if (!isWritingAsset.value) return false;
    threadActionError.value = actionLabel
      ? `正在写入宿主资产，无法${actionLabel}，请等待写入完成后再操作。`
      : '正在写入宿主资产，请等待写入完成后再操作。';
    return true;
  }

  function blockIfGenerating(actionLabel?: string): boolean {
    if (!isGenerating.value) return false;
    threadActionError.value = actionLabel
      ? `正在生成回复，暂不允许${actionLabel}，请等待生成结束或先停止。`
      : '正在生成回复，请等待生成结束或先停止后再操作。';
    return true;
  }

  function trackAssetWrite<T>(task: () => Promise<T>): Promise<T> {
    let settleDone!: () => void;
    const token = new Promise<void>((resolve) => {
      settleDone = resolve;
    });
    activeWriteSettlements.add(token);
    syncWritingAssetFlag();

    let promise: Promise<T>;
    try {
      promise = task();
    } catch (err) {
      activeWriteSettlements.delete(token);
      syncWritingAssetFlag();
      settleDone();
      return Promise.reject(err);
    }

    const tracked = promise.then(
      () => undefined,
      () => undefined,
    );
    void tracked.finally(() => {
      activeWriteSettlements.delete(token);
      syncWritingAssetFlag();
      settleDone();
    });
    return promise;
  }

  function snapshotConfig(): WorkbenchConfigDocument {
    const snap: WorkbenchConfigDocument = {
      schemaVersion: 1,
      storageMode: storageMode.value,
      presetSourceMode: config.presetSourceMode,
      selectedNamedPreset: config.selectedNamedPreset,
      presetProfiles: Object.fromEntries(
        Object.entries(config.presetProfiles).map(([key, profile]) => [
          key,
          {
            presetName: profile.presetName,
            selectedPromptIds: [...profile.selectedPromptIds],
            updatedAt: profile.updatedAt,
          },
        ]),
      ),
      promptPacks: config.promptPacks.map((pack) => ({
        ...pack,
        quickPrompts: pack.quickPrompts.map((qp) => ({ ...qp })),
      })),
      scratchpad: config.scratchpad.map((item) => ({ ...item })),
    };
    if (Array.isArray(config.seededBuiltinPackIds)) {
      snap.seededBuiltinPackIds = [...config.seededBuiltinPackIds];
    }
    if (config.mvuCdnPreference) {
      snap.mvuCdnPreference = {
        cdnHost: config.mvuCdnPreference.cdnHost || DEFAULT_MVU_CDN_HOST,
        ...(config.mvuCdnPreference.customPrefix ? { customPrefix: config.mvuCdnPreference.customPrefix } : {}),
        allowSandboxCdn: Boolean(config.mvuCdnPreference.allowSandboxCdn),
      };
    }
    if (Array.isArray(config.authoringBlueprints)) {
      snap.authoringBlueprints = config.authoringBlueprints.map((bp) => ({ ...bp }));
    }
    if (config.manualOverrides && Object.keys(config.manualOverrides).length > 0) {
      const cleaned: Record<string, string> = {};
      for (const [k, v] of Object.entries(config.manualOverrides)) {
        if (typeof v === 'string' && v.trim()) cleaned[k] = v;
      }
      if (Object.keys(cleaned).length > 0) {
        snap.manualOverrides = cleaned;
      }
    }
    snap.contextBudget = normalizeContextBudget(config.contextBudget);
    snap.mountConfirmedScratchpad = Boolean(config.mountConfirmedScratchpad);
    if (Array.isArray(config.customQuickPrompts) && config.customQuickPrompts.length > 0) {
      snap.customQuickPrompts = config.customQuickPrompts.map((item) => ({ ...item }));
    }
    if (config.quickPromptPrefs) {
      const cleanedPrefs: QuickPromptBarPrefs = {};
      if (Array.isArray(config.quickPromptPrefs.order) && config.quickPromptPrefs.order.length > 0) {
        cleanedPrefs.order = [...config.quickPromptPrefs.order];
      }
      if (
        Array.isArray(config.quickPromptPrefs.hiddenKeys) &&
        config.quickPromptPrefs.hiddenKeys.length > 0
      ) {
        cleanedPrefs.hiddenKeys = [...config.quickPromptPrefs.hiddenKeys];
      }
      if (
        typeof config.quickPromptPrefs.maxVisible === 'number' &&
        Number.isFinite(config.quickPromptPrefs.maxVisible) &&
        config.quickPromptPrefs.maxVisible > 0
      ) {
        cleanedPrefs.maxVisible = Math.floor(config.quickPromptPrefs.maxVisible);
      }
      if (Object.keys(cleanedPrefs).length > 0) {
        snap.quickPromptPrefs = cleanedPrefs;
      }
    }
    if (Array.isArray(config.taskProfiles)) {
      snap.taskProfiles = config.taskProfiles.map(cloneTaskProfile);
    }
    if (Array.isArray(config.seededBuiltinProfileIds)) {
      snap.seededBuiltinProfileIds = [...config.seededBuiltinProfileIds];
    }
    return snap;
  }

  function snapshotThreadsIndex(): ThreadsIndexDocument {
    return {
      schemaVersion: 1,
      activeThreadId: threadsIndex.activeThreadId,
      threads: threadsIndex.threads.map((summary) => ({ ...summary })),
    };
  }

  function snapshotThread(thread: ThreadDocument): ThreadDocument {
    return generationRunner.cloneThreadSafeForPersistence(thread);
  }

  function upsertSummaryInIndex(indexDoc: ThreadsIndexDocument, thread: ThreadDocument): ThreadsIndexDocument {
    const summary: ThreadSummary = {
      id: thread.id,
      title: thread.title,
      updatedAt: thread.updatedAt,
      messageCount: thread.messages.length,
    };
    if (thread.boundCard?.avatar) {
      summary.boundCardAvatar = thread.boundCard.avatar;
      summary.boundCardName = thread.boundCard.displayName;
    }
    if (typeof thread.profileId === 'string' && thread.profileId.trim()) {
      summary.profileId = thread.profileId.trim();
    }
    if (typeof thread.boundWorldbookName === 'string' && thread.boundWorldbookName.trim()) {
      summary.boundWorldbookName = thread.boundWorldbookName.trim();
    }

    const nextList = indexDoc.threads
      .filter((t) => t.id !== thread.id)
      .map((t) => ({ ...t }));
    nextList.unshift(summary);
    nextList.sort((a, b) => b.updatedAt - a.updatedAt);

    return {
      schemaVersion: 1,
      activeThreadId: indexDoc.activeThreadId,
      threads: nextList,
    };
  }

  function syncActiveThreadSummaryInMemory(): void {
    const updated = upsertSummaryInIndex(
      {
        schemaVersion: 1,
        activeThreadId: activeThread.value.id,
        threads: threadsIndex.threads,
      },
      activeThread.value,
    );
    threadsIndex.threads = updated.threads;
    threadsIndex.activeThreadId = updated.activeThreadId;
  }

  function enqueueConfigSave(immediate = false): Promise<void> {
    if (!canMutate()) return Promise.resolve();
    return persistenceQueue.enqueue(CONFIG_FILE_NAME, snapshotConfig(), { immediate });
  }

  function updateMvuCdnPreference(patch: Partial<MvuCdnPreference>): void {
    if (!canMutate()) return;
    const prev = config.mvuCdnPreference ?? {
      cdnHost: DEFAULT_MVU_CDN_HOST,
      allowSandboxCdn: false,
    };
    config.mvuCdnPreference = {
      cdnHost:
        typeof patch.cdnHost === 'string' && patch.cdnHost.trim()
          ? patch.cdnHost.trim()
          : prev.cdnHost || DEFAULT_MVU_CDN_HOST,
      customPrefix:
        typeof patch.customPrefix === 'string'
          ? patch.customPrefix.trim() || undefined
          : prev.customPrefix,
      allowSandboxCdn:
        typeof patch.allowSandboxCdn === 'boolean'
          ? patch.allowSandboxCdn
          : Boolean(prev.allowSandboxCdn),
    };
    void enqueueConfigSave();
  }

  function updateContextBudget(patch: Partial<ContextBudgetSettings>): void {
    if (!canMutate()) return;
    const prev = normalizeContextBudget(config.contextBudget);
    config.contextBudget = normalizeContextBudget({
      ...prev,
      ...patch,
    });
    void enqueueConfigSave();
  }

  function setMountConfirmedScratchpad(enabled: boolean): void {
    if (!canMutate()) return;
    config.mountConfirmedScratchpad = Boolean(enabled);
    void enqueueConfigSave();
  }

  function saveManualOverride(manualId: string, content: string): boolean {
    if (!canMutate()) return false;
    const official = getBuiltinManualById(manualId);
    if (!official) return false;
    if (!config.manualOverrides || typeof config.manualOverrides !== 'object') {
      config.manualOverrides = {};
    }
    const trimmed = content.trim();
    if (!trimmed || content === official.content) {
      delete config.manualOverrides[manualId];
    } else {
      config.manualOverrides[manualId] = content;
    }
    void enqueueConfigSave();
    return true;
  }

  function resetManualOverride(manualId: string): boolean {
    if (!canMutate()) return false;
    if (!config.manualOverrides || !(manualId in config.manualOverrides)) return false;
    delete config.manualOverrides[manualId];
    void enqueueConfigSave();
    return true;
  }

  // --- Authoring Blueprints Library CRUD (§3.1 item 3) ---

  function ensureBlueprintsArray(): AuthoringBlueprint[] {
    if (!Array.isArray(config.authoringBlueprints)) {
      config.authoringBlueprints = [];
    }
    return config.authoringBlueprints;
  }

  function createAuthoringBlueprint(
    partial?: Partial<AuthoringBlueprint>,
  ): AuthoringBlueprint | null {
    if (!canMutate()) return null;
    const bp: AuthoringBlueprint = {
      id: createId('bp'),
      name: partial?.name?.trim() || '新建制卡经验配方',
      description: partial?.description ?? '',
      content: partial?.content ?? '',
      updatedAt: Date.now(),
    };
    ensureBlueprintsArray().unshift(bp);
    void enqueueConfigSave();
    return bp;
  }

  function saveAuthoringBlueprint(updated: AuthoringBlueprint): void {
    if (!canMutate()) return;
    const list = ensureBlueprintsArray();
    const idx = list.findIndex((b) => b.id === updated.id);
    const cloned: AuthoringBlueprint = {
      id: updated.id || createId('bp'),
      name: updated.name.trim() || '未命名经验配方',
      description: updated.description ?? '',
      content: updated.content,
      updatedAt: Date.now(),
    };
    if (idx >= 0) {
      list.splice(idx, 1, cloned);
    } else {
      list.unshift(cloned);
    }
    void enqueueConfigSave();
  }

  function duplicateAuthoringBlueprint(bpId: string): AuthoringBlueprint | null {
    if (!canMutate()) return null;
    const source = ensureBlueprintsArray().find((b) => b.id === bpId);
    if (!source) return null;
    return createAuthoringBlueprint({
      name: `${source.name} (副本)`,
      description: source.description,
      content: source.content,
    });
  }

  function deleteAuthoringBlueprint(bpId: string): void {
    if (!canMutate()) return;
    const list = ensureBlueprintsArray();
    const idx = list.findIndex((b) => b.id === bpId);
    if (idx < 0) return;
    list.splice(idx, 1);
    if (activeThread.value.activeBlueprintId === bpId) {
      activeThread.value.activeBlueprintId = null;
      void enqueueActiveThreadSave();
    }
    void enqueueConfigSave();
  }

  function setActiveThreadBlueprint(bpId: string | null): void {
    if (!canMutate() || threadReadError.value !== null) return;
    const normalized = typeof bpId === 'string' && bpId.trim() ? bpId.trim() : null;
    activeThread.value.activeBlueprintId = normalized;
    activeThread.value.updatedAt = Date.now();
    void enqueueActiveThreadSave();
  }

  function exportSingleBlueprint(bpId: string): string | null {
    const bp = ensureBlueprintsArray().find((b) => b.id === bpId);
    if (!bp) return null;
    return exportSingleBlueprintJson(bp);
  }

  function exportAllBlueprints(): string {
    return exportBlueprintsLibraryJson(ensureBlueprintsArray());
  }

  function importBlueprintsFromJson(
    jsonText: string,
  ): { ok: true; importedCount: number } | { ok: false; errors: string[] } {
    if (!canMutate()) {
      return { ok: false, errors: ['工作台处于只读错误态，禁止导入修改。'] };
    }
    const parsed = parseImportedBlueprintsJson(jsonText);
    if (!parsed.ok) {
      return parsed;
    }
    const list = ensureBlueprintsArray();
    const existingIds = new Set(list.map((b) => b.id));
    for (const incoming of parsed.blueprints) {
      const normalized: AuthoringBlueprint = {
        ...incoming,
        id: existingIds.has(incoming.id) ? createId('bp') : incoming.id,
        updatedAt: Date.now(),
      };
      existingIds.add(normalized.id);
      list.unshift(normalized);
    }
    void enqueueConfigSave();
    return { ok: true, importedCount: parsed.blueprints.length };
  }

  function extractBlueprintDraftFromBoundCard(): ExtractedBlueprintDraft | null {
    if (!boundAsset.value) return null;
    return extractBlueprintDraftFromAsset(boundAsset.value);
  }

  // --- Pending Reference Document Attachments (§3.1 item 5) ---

  function addPendingAttachment(att: ReferenceDocAttachment): void {
    pendingAttachments.value = [...pendingAttachments.value, { ...att }];
  }

  function removePendingAttachment(attId: string): void {
    pendingAttachments.value = pendingAttachments.value.filter((a) => a.id !== attId);
  }

  function clearPendingAttachments(): void {
    attachmentRevision++;
    pendingAttachments.value = [];
    attachmentError.value = null;
    isParsingAttachment.value = false;
  }

  async function ingestAttachments(files: readonly FileLikeInput[]): Promise<void> {
    if (!files.length || !canMutate() || threadReadError.value || isLoading.value || isWritingAsset.value) return;
    if (isParsingAttachment.value) {
      attachmentError.value = '上一批附件正在读取，请完成后再添加。';
      return;
    }
    const revision = ++attachmentRevision;
    const threadId = activeThread.value.id;
    const provider = storage;
    const current = () => !disposed && revision === attachmentRevision &&
      activeThread.value.id === threadId && storage === provider;
    attachmentError.value = null;
    isParsingAttachment.value = true;
    const errors: string[] = [];
    try {
      for (const file of files) {
        if (!current()) return;
        try {
          const attachment = await ingestReferenceDocument(file);
          if (current()) addPendingAttachment(attachment);
        } catch (error) {
          errors.push(file.name + '：' + (error instanceof Error ? error.message : String(error)));
        }
      }
      if (current() && errors.length) attachmentError.value = errors.join('；');
    } finally {
      if (revision === attachmentRevision) isParsingAttachment.value = false;
    }
  }

  function toggleMessageReadCollapse(messageId: string): void {
    if (!canMutate() || threadReadError.value !== null) return;
    const msgs = activeThread.value.messages;
    const idx = msgs.findIndex((m) => m.id === messageId);
    if (idx < 0 || msgs[idx].kind !== 'read_result') return;
    const currentlyFolded = isReadResultFoldedInContext(msgs, idx, {
      retainRecentReadTurns: effectiveRetainReadTurns.value,
    });
    msgs[idx].collapsedInContext = !currentlyFolded;
    activeThread.value.updatedAt = Date.now();
    void enqueueActiveThreadSave();
  }

  function toggleMessageAttachmentCollapse(messageId: string, attachmentId: string): void {
    if (!canMutate() || threadReadError.value !== null) return;
    const msg = activeThread.value.messages.find((m) => m.id === messageId);
    if (!msg || !Array.isArray(msg.attachments)) return;
    const att = msg.attachments.find((a) => a.id === attachmentId);
    if (!att) return;
    att.collapsed = !att.collapsed;
    activeThread.value.updatedAt = Date.now();
    void enqueueActiveThreadSave();
  }

  function enqueueActiveThreadSave(immediate = false): Promise<void> {
    if (!canMutate() || threadReadError.value !== null) return Promise.resolve();
    syncActiveThreadSummaryInMemory();
    initialUnsavedThreadId = null;
    const threadSnap = snapshotThread(activeThread.value);
    const indexSnap = snapshotThreadsIndex();
    return Promise.all([
      persistenceQueue.enqueue(getThreadFileName(threadSnap.id), threadSnap, { immediate }),
      persistenceQueue.enqueue(THREADS_INDEX_FILE_NAME, indexSnap, { immediate }),
    ]).then(() => undefined);
  }

  function refreshGenerationCapability(): void {
    const cap = channel.checkCapability();
    generationAvailable.value = cap.available;
    generationUnavailableReason.value = cap.reason;
  }

  function refreshActiveHostCharacter(): void {
    activeHostCharacter.value = hostAssetBridge.getActiveHostCharacter();
  }

  function refreshHostPresets(): void {
    refreshGenerationCapability();
    refreshActiveHostCharacter();
    hostPresetRevision.value += 1;

    const result = presetSync.refreshSnapshot(
      config.presetSourceMode,
      config.selectedNamedPreset,
    );

    presetReaderAvailable.value = result.helperAvailable;
    availablePresets.value = result.availablePresets;
    loadedPresetName.value = result.loadedPresetName;
    presetSnapshot.value = result.snapshot;
    missingNamedPreset.value = result.missingNamedPreset;
  }

  function applyConfigDocument(loaded: WorkbenchConfigDocument | null): void {
    const fallback = createDefaultConfig(storageMode.value);
    if (!loaded) {
      Object.assign(config, fallback);
      return;
    }

    config.schemaVersion = 1;
    config.storageMode = storageMode.value;
    config.presetSourceMode = loaded.presetSourceMode === 'named' ? 'named' : 'in_use';
    config.selectedNamedPreset = typeof loaded.selectedNamedPreset === 'string'
      ? loaded.selectedNamedPreset
      : '';
    config.presetProfiles = loaded.presetProfiles && typeof loaded.presetProfiles === 'object'
      ? { ...loaded.presetProfiles }
      : {};

    const loadedPacks = Array.isArray(loaded.promptPacks)
      ? loaded.promptPacks.map((pack) => ({
          ...pack,
          quickPrompts: Array.isArray(pack.quickPrompts)
            ? pack.quickPrompts.map((qp) => ({ ...qp }))
            : [],
        }))
      : createBuiltinPromptPacks();

    // Phase 3 §2.4 item 1: One-time safe built-in pack seeding without resurrecting user-deleted packs
    const seeded = reconcileBuiltinPackSeeding(loadedPacks, loaded.seededBuiltinPackIds);
    config.promptPacks = seeded.packs;
    config.seededBuiltinPackIds = seeded.seededBuiltinPackIds;

    config.scratchpad = Array.isArray(loaded.scratchpad)
      ? loaded.scratchpad.map((item) => ({ ...item }))
      : [];

    config.mvuCdnPreference = loaded.mvuCdnPreference
      ? {
          cdnHost: loaded.mvuCdnPreference.cdnHost || DEFAULT_MVU_CDN_HOST,
          ...(loaded.mvuCdnPreference.customPrefix
            ? { customPrefix: loaded.mvuCdnPreference.customPrefix }
            : {}),
          allowSandboxCdn: Boolean(loaded.mvuCdnPreference.allowSandboxCdn),
        }
      : {
          cdnHost: DEFAULT_MVU_CDN_HOST,
          allowSandboxCdn: false,
        };

    config.authoringBlueprints = Array.isArray(loaded.authoringBlueprints)
      ? loaded.authoringBlueprints.map((bp) => ({ ...bp }))
      : [];

    config.manualOverrides =
      loaded.manualOverrides && typeof loaded.manualOverrides === 'object'
        ? Object.fromEntries(
            Object.entries(loaded.manualOverrides).filter(
              ([, v]) => typeof v === 'string' && v.trim().length > 0,
            ),
          )
        : {};

    config.contextBudget = normalizeContextBudget(loaded.contextBudget);
    config.mountConfirmedScratchpad = Boolean(loaded.mountConfirmedScratchpad);
    config.customQuickPrompts = Array.isArray(loaded.customQuickPrompts)
      ? loaded.customQuickPrompts
          .filter((item) => item && typeof item.id === 'string' && typeof item.label === 'string')
          .map((item) => ({
            id: item.id,
            label: item.label,
            prompt: typeof item.prompt === 'string' ? item.prompt : '',
            action: item.action === 'send' ? 'send' : 'fill',
            ...(typeof item.category === 'string' && item.category.trim()
              ? { category: item.category.trim() }
              : {}),
            updatedAt:
              typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt)
                ? item.updatedAt
                : Date.now(),
          }))
      : [];
    config.quickPromptPrefs =
      loaded.quickPromptPrefs && typeof loaded.quickPromptPrefs === 'object'
        ? {
            ...(Array.isArray(loaded.quickPromptPrefs.order)
              ? { order: [...loaded.quickPromptPrefs.order] }
              : {}),
            ...(Array.isArray(loaded.quickPromptPrefs.hiddenKeys)
              ? { hiddenKeys: [...loaded.quickPromptPrefs.hiddenKeys] }
              : {}),
            ...(typeof loaded.quickPromptPrefs.maxVisible === 'number' &&
            Number.isFinite(loaded.quickPromptPrefs.maxVisible) &&
            loaded.quickPromptPrefs.maxVisible > 0
              ? { maxVisible: Math.floor(loaded.quickPromptPrefs.maxVisible) }
              : {}),
          }
        : {};
    const seededProfiles = reconcileBuiltinProfileSeeding(
      Array.isArray(loaded.taskProfiles) ? loaded.taskProfiles : undefined,
      loaded.seededBuiltinProfileIds,
    );
    config.taskProfiles = seededProfiles.profiles;
    config.seededBuiltinProfileIds = seededProfiles.seededIds;
  }

  // --- Data Maid Pointer Self-Healing (§2.5 item 4) ---

  async function reconcileDataMaidPointersOnMount(): Promise<void> {
    if (disposed || typeof storage.reconcileDataMaidPointers !== 'function') {
      return;
    }
    try {
      const expected: string[] = [CONFIG_FILE_NAME, THREADS_INDEX_FILE_NAME];
      for (const summary of threadsIndex.threads) {
        try {
          expected.push(getThreadFileName(summary.id));
        } catch {
          // Ignore malformed IDs
        }
      }
      const snapFiles = await snapshotRepo.listAllTrackedSnapshotFileNames();
      expected.push(...snapFiles);
      storage.reconcileDataMaidPointers(expected);
    } catch {
      // Self-healing is best-effort and must never break mount
    }
  }

  // --- Phase 2 Bound Asset Loading & Staging Diff Baseline Check ---

  // Only proposals from the same assistant message may follow its own confirmed first bind.
  function adoptCreatedBook(thread: ThreadDocument, source: StagingDiffItem, asset: BoundAssetState): void {
    if (!source.sourceMessageId || !asset.primaryWorldbookName || source.targetAvatar !== asset.avatar) return;
    const message = thread.messages.find(m => m.id === source.sourceMessageId);
    const profId = thread.profileId?.trim() || BUILTIN_CARD_PROFILE_ID;
    const before = continuationScope({ avatar: asset.avatar, primaryWorldbookName: '' }, 'patch', profId);
    if (message?.continuationScope === before) {
      message.continuationScope = continuationScope(
        { avatar: asset.avatar, primaryWorldbookName: asset.primaryWorldbookName },
        'patch',
        profId,
      );
    }
    for (const sibling of thread.stagingDiff ?? []) {
      if (sibling.sourceMessageId === source.sourceMessageId && sibling.targetAvatar === asset.avatar &&
          sibling.op.kind === 'worldbook_add' && sibling.op.worldbookName === '' && !sibling.op.pendingBinding) {
        sibling.op.worldbookName = asset.primaryWorldbookName;
      }
    }
  }

  function recheckStagingDiffAgainstAsset(
    asset: BoundAssetState | null,
    targetThread: ThreadDocument = activeThread.value,
    targetQueue: PersistenceQueue = persistenceQueue,
    targetStorage: WorkbenchStorageProvider = storage,
    options?: { allowDuringDispose?: boolean; immediate?: boolean; skipSave?: boolean },
  ): Promise<void> {
    const list = targetThread.stagingDiff;
    if (!asset || !Array.isArray(list) || list.length === 0) return Promise.resolve();

    let changed = false;
    for (const item of list) {
      const op = item.op;
      if (op.kind !== 'worldbook_add' || !op.pendingBinding || item.targetAvatar !== asset.avatar) continue;
      if (asset.primaryWorldbookStatus === 'loaded' && asset.primaryWorldbookName === op.pendingBinding.name &&
          asset.worldbookFingerprint === op.pendingBinding.fingerprint) {
        delete op.pendingBinding;
        op.worldbookName = asset.primaryWorldbookName;
        item.status = 'applied';
        item.selected = false;
        item.conflictReason = undefined;
        item.updatedAt = Date.now();
        adoptCreatedBook(targetThread, item, asset);
        changed = true;
      }
    }
    for (const item of list) {
      if (item.status === 'applied') continue;
      const conflict = evaluateSingleOpAgainstFresh(
        item,
        asset.card,
        asset.worldbook,
        asset.primaryWorldbookName,
        asset.avatar,
        getUnlockedScriptIdSetForAvatar(asset.avatar),
      );
      if (conflict) {
        if (item.status !== 'conflict' || item.conflictReason !== conflict.reason) {
          item.status = 'conflict';
          item.conflictReason = conflict.reason;
          changed = true;
        }
      } else if (
        item.status === 'conflict' &&
        !item.conflictReason?.startsWith(UNCONFIRMED_READBACK_PREFIX)
      ) {
        item.status = 'pending';
        item.conflictReason = undefined;
        changed = true;
      }
    }

    if (changed && !options?.skipSave) {
      if (
        !options?.allowDuringDispose &&
        targetThread === activeThread.value &&
        targetStorage === storage
      ) {
        return enqueueActiveThreadSave(options?.immediate ?? false);
      }
      return persistOriginThread(
        targetThread,
        targetStorage,
        targetQueue,
        options?.immediate ?? false,
        { allowDuringDispose: options?.allowDuringDispose },
      );
    }

    return Promise.resolve();
  }

  function persistOriginThread(
    originThread: ThreadDocument,
    originStorage: WorkbenchStorageProvider,
    originQueue: PersistenceQueue,
    immediate = true,
    options?: { allowDuringDispose?: boolean },
  ): Promise<void> {
    if ((!options?.allowDuringDispose && disposed) || coreReadError.value !== null) {
      return Promise.resolve();
    }
    const threadSnap = generationRunner.cloneThreadSafeForPersistence(originThread);
    const threadFile = getThreadFileName(threadSnap.id);

    if (originStorage === storage) {
      const updatedIndex = upsertSummaryInIndex(snapshotThreadsIndex(), threadSnap);
      if (!disposed) {
        threadsIndex.threads = updatedIndex.threads.map((t) => ({ ...t }));
      }
      return Promise.all([
        originQueue.enqueue(threadFile, threadSnap, { immediate }),
        originQueue.enqueue(THREADS_INDEX_FILE_NAME, updatedIndex, { immediate }),
      ]).then(() => undefined);
    }

    return originQueue.enqueue(threadFile, threadSnap, { immediate });
  }

  function isStillViewingOrigin(
    originThread: ThreadDocument,
    originAvatar: string,
    originStorage: WorkbenchStorageProvider,
  ): boolean {
    return (
      !disposed &&
      storage === originStorage &&
      activeThread.value === originThread &&
      activeThread.value.boundCard?.avatar === originAvatar
    );
  }

  async function loadSnapshotsForAvatar(
    avatar: string,
    expectedThreadId?: string,
    repo: SnapshotRepository = snapshotRepo,
  ): Promise<void> {
    try {
      const idx = await repo.loadCardIndex(avatar);
      if (
        !disposed &&
        repo === snapshotRepo &&
        activeThread.value.boundCard?.avatar === avatar &&
        (!expectedThreadId || activeThread.value.id === expectedThreadId)
      ) {
        cardSnapshotsIndex.value = idx;
      }
    } catch (err) {
      if (
        !disposed &&
        repo === snapshotRepo &&
        activeThread.value.boundCard?.avatar === avatar
      ) {
        assetError.value = err instanceof Error ? err.message : String(err);
      }
    }
  }

  async function loadBoundAssetForActiveThread(
    options: { ensureBaseline?: boolean } = {},
  ): Promise<void> {
    const originThread = activeThread.value;
    const originThreadId = originThread.id;
    const binding = originThread.boundCard;
    if (!binding?.avatar) {
      clearBoundAssetProjection();
      assetLoading.value = false;
      return;
    }

    const avatar = binding.avatar;
    const seq = ++assetLoadSeq;
    const originRepo = snapshotRepo;
    const originStorage = storage;
    assetLoading.value = true;
    assetError.value = null;

    const isStillCurrent = () =>
      !disposed &&
      seq === assetLoadSeq &&
      storage === originStorage &&
      activeThread.value.id === originThreadId &&
      activeThread.value.boundCard?.avatar === avatar;

    try {
      const fresh = await hostAssetBridge.readFreshBoundAsset(avatar);
      if (!isStillCurrent()) {
        return;
      }

      if (fresh.status === 'card_missing') {
        boundAsset.value = null;
        if (!activeThread.value.boundCard?.missing) {
          activeThread.value.boundCard = {
            ...activeThread.value.boundCard!,
            missing: true,
          };
          void enqueueActiveThreadSave();
        }
        await loadSnapshotsForAvatar(avatar, originThreadId, originRepo);
        return;
      }

      boundAsset.value = fresh.asset;
      syncAssetEditorDraftWithBoundAsset(false);

      const freshDisplayName = getCardTextField(fresh.asset.card, 'name') || avatar;
      if (
        activeThread.value.boundCard!.missing ||
        activeThread.value.boundCard!.displayName !== freshDisplayName
      ) {
        activeThread.value.boundCard = {
          avatar,
          displayName: freshDisplayName,
        };
        void enqueueActiveThreadSave();
      }

      if (options.ensureBaseline !== false) {
        try {
          await originRepo.ensureInitialBaseline(fresh.asset);
        } catch (snapErr) {
          if (isStillCurrent()) {
            assetError.value = `创建初始基线快照失败：${snapErr instanceof Error ? snapErr.message : String(snapErr)}`;
          }
        }
      }

      if (!isStillCurrent()) return;
      await loadSnapshotsForAvatar(avatar, originThreadId, originRepo);
      if (!isStillCurrent()) return;
      recheckStagingDiffAgainstAsset(fresh.asset);
    } catch (err) {
      if (!isStillCurrent()) return;
      boundAsset.value = null;
      assetError.value = err instanceof Error ? err.message : String(err);
    } finally {
      if (!disposed && seq === assetLoadSeq) {
        assetLoading.value = false;
      }
    }
  }

  // --- Host Asset Event Subscriptions (Mount-scoped, zero idle footprint) ---

  function refreshHostLiveChatSummary(): void {
    hostLiveChat.value = hostAuditionBridge.getLiveChatSummary();
    activeHostCharacter.value = hostAssetBridge.getActiveHostCharacter();
  }

  function ensureHostChatEventSubscription(): void {
    if (unsubscribeHostChatEvents) return;
    refreshHostLiveChatSummary();
    unsubscribeHostChatEvents = hostAuditionBridge.subscribeHostChatEvents({
      onChatActivity: (summary) => {
        if (disposed) return;
        hostLiveChat.value = summary;
        activeHostCharacter.value = hostAssetBridge.getActiveHostCharacter();
        hostChatRevision.value += 1;
      },
      onGeneratingStateChange: () => {
        if (disposed) return;
        hostLiveChat.value = hostAuditionBridge.getLiveChatSummary();
      },
    });
  }

  function ensureHostAssetEventSubscription(): void {
    if (unsubscribeHostAssets) return;
    unsubscribeHostAssets = hostAssetBridge.subscribeHostAssetEvents({
      onCharacterRenamed: (oldAvatar, newAvatar) => {
        if (disposed) return;
        if (auditionReturnBookmark.value) {
          let bookmarkChanged = false;
          const updated = { ...auditionReturnBookmark.value };
          if (updated.targetAvatar === oldAvatar) {
            updated.targetAvatar = newAvatar;
            bookmarkChanged = true;
          }
          if (updated.originAvatar === oldAvatar) {
            updated.originAvatar = newAvatar;
            bookmarkChanged = true;
          }
          if (bookmarkChanged) {
            setAuditionReturnBookmark(updated);
          }
        }
        void handleHostCharacterRenamed(oldAvatar, newAvatar);
      },
      onCharacterDeleted: (avatar) => {
        if (disposed) return;
        handleHostCharacterDeleted(avatar);
      },
      onCharacterEditedExternal: (avatar) => {
        if (disposed) return;
        if (boundAsset.value && boundAsset.value.avatar === avatar) {
          boundAsset.value.externalModified = true;
          boundAsset.value.externalModifiedReason = '角色卡已在酒馆外部修改，建议点击刷新';
        }
      },
      onWorldbookUpdatedExternal: (name) => {
        if (disposed) return;
        if (
          boundAsset.value &&
          boundAsset.value.primaryWorldbookName &&
          boundAsset.value.primaryWorldbookName === name
        ) {
          boundAsset.value.externalModified = true;
          boundAsset.value.externalModifiedReason = `主世界书「${name}」已在外部修改，建议点击刷新`;
        }
        if (
          standaloneWorldbookAsset.value &&
          standaloneWorldbookAsset.value.worldbookName === name
        ) {
          standaloneWorldbookAsset.value.externalModified = true;
          standaloneWorldbookAsset.value.externalModifiedReason = `独立世界书「${name}」已在外部修改，建议点击刷新`;
        }
      },
    });
  }

  function migrateStagingDiffTargetAvatar(
    stagingDiff: StagingDiffItem[] | undefined,
    oldAvatar: string,
    newAvatar: string,
  ): boolean {
    if (!Array.isArray(stagingDiff)) return false;
    let changed = false;
    for (const item of stagingDiff) {
      if (item.targetAvatar === oldAvatar) {
        item.targetAvatar = newAvatar;
        changed = true;
      }
    }
    return changed;
  }

  async function handleHostCharacterRenamed(oldAvatar: string, newAvatar: string): Promise<void> {
    if (!oldAvatar || !newAvatar || oldAvatar === newAvatar) return;

    // 1. Migrate snapshot index & documents
    try {
      await snapshotRepo.migrateCardRename(oldAvatar, newAvatar);
    } catch (err) {
      notifyHost('warning', `角色卡改名后快照迁移失败：${err instanceof Error ? err.message : String(err)}`);
    }

    // 2. Update thread index summaries & ALL inactive thread docs (including unbound/rebound threads
    //    that still carry pending stagingDiff items belonging to `oldAvatar`).
    let indexChanged = false;
    const inactiveThreadIds: string[] = [];
    for (const summary of threadsIndex.threads) {
      if (summary.boundCardAvatar === oldAvatar) {
        summary.boundCardAvatar = newAvatar;
        indexChanged = true;
      }
      if (summary.id !== activeThread.value.id) {
        inactiveThreadIds.push(summary.id);
      }
    }
    if (canMutate()) {
      for (const tid of inactiveThreadIds) {
        try {
          const loaded = await threadRepo.loadThread(tid);
          if (loaded.status !== 'ok') continue;
          let docChanged = false;
          if (loaded.thread.boundCard?.avatar === oldAvatar) {
            backfillPendingDiffTargetAvatar(loaded.thread.stagingDiff, oldAvatar);
            loaded.thread.boundCard = {
              ...loaded.thread.boundCard,
              avatar: newAvatar,
            };
            docChanged = true;
          }
          if (migrateStagingDiffTargetAvatar(loaded.thread.stagingDiff, oldAvatar, newAvatar)) {
            docChanged = true;
          }
          if (docChanged) {
            await persistenceQueue.enqueue(getThreadFileName(tid), loaded.thread, { immediate: true });
          }
        } catch {
          // Best-effort inactive thread update
        }
      }
    }
    if (indexChanged && canMutate()) {
      void persistenceQueue.enqueue(THREADS_INDEX_FILE_NAME, snapshotThreadsIndex(), { immediate: true });
    }

    // 3. Update active thread: both bound card identity AND any stagingDiff items targeting `oldAvatar`
    //    (even when active thread is currently unbound or bound to another card).
    if (activeThread.value.boundCard?.avatar === oldAvatar) {
      backfillPendingDiffTargetAvatar(activeThread.value.stagingDiff, oldAvatar);
      migrateStagingDiffTargetAvatar(activeThread.value.stagingDiff, oldAvatar, newAvatar);
      clearBoundAssetProjection();
      activeThread.value.boundCard = {
        avatar: newAvatar,
        displayName: activeThread.value.boundCard.displayName,
      };
      activeThread.value.updatedAt = Date.now();
      await enqueueActiveThreadSave(true);
      await loadBoundAssetForActiveThread({ ensureBaseline: false });
    } else if (migrateStagingDiffTargetAvatar(activeThread.value.stagingDiff, oldAvatar, newAvatar)) {
      activeThread.value.updatedAt = Date.now();
      if (boundAsset.value) {
        await recheckStagingDiffAgainstAsset(
          boundAsset.value,
          activeThread.value,
          persistenceQueue,
          storage,
          { skipSave: true },
        );
      }
      await enqueueActiveThreadSave(true);
    }
  }

  function handleHostCharacterDeleted(avatar: string): void {
    if (activeThread.value.boundCard?.avatar === avatar) {
      assetLoadSeq++;
      boundAsset.value = null;
      assetLoading.value = false;
      hasUnsavedAssetDrafts.value = false;
      resetAssetEditorDraft();
      activeThread.value.boundCard = {
        ...activeThread.value.boundCard,
        missing: true,
      };
      void enqueueActiveThreadSave();
    }
  }

  async function loadThreadIntoView(threadId: string): Promise<void> {
    threadReadError.value = null;
    threadActionError.value = null;
    lastWriteOutcome.value = null;

    try {
      const loaded = await threadRepo.loadThread(threadId);
      if (disposed) return;

      if (loaded.status === 'ok') {
        // P1-2: Synchronously clear old asset projection in the exact tick activeThread switches
        clearBoundAssetProjection();
        if (activeThread.value.id !== loaded.thread.id) {
          restoreThreadComposerDraft(loaded.thread.id);
        }
        activeThread.value = loaded.thread;
        threadsIndex.activeThreadId = loaded.thread.id;
        await loadBoundAssetForActiveThread();
        if (activeThread.value.id === loaded.thread.id && loaded.thread.boundWorldbookName) {
          await loadStandaloneWorldbookForActiveThread();
        }
        return;
      }

      // 404 for an indexed thread: isolate to thread-level error without overwriting anything.
      threadReadError.value = `目标对话文件缺失（${threadId}），请选择其他对话或新建对话。`;
    } catch (err) {
      if (disposed) return;
      threadReadError.value = err instanceof Error ? err.message : String(err);
    }
  }

  async function loadFromCurrentStorage(): Promise<void> {
    invalidatePreFlightGeneration();
    clearAllComposerDrafts();
    isLoading.value = true;
    coreReadError.value = null;
    threadReadError.value = null;
    threadActionError.value = null;

    try {
      const loadedConfig = await threadRepo.loadConfig();
      if (disposed) return;

      const loadedIndex = await threadRepo.loadThreadsIndex();
      if (disposed) return;

      applyConfigDocument(loadedConfig);

      initialUnsavedThreadId = null;
      if (loadedIndex && loadedIndex.threads.length > 0) {
        threadsIndex.threads = loadedIndex.threads.map((t) => ({ ...t }));
        const targetId = loadedIndex.activeThreadId ?? loadedIndex.threads[0].id;
        threadsIndex.activeThreadId = targetId;

        if (targetId) {
          await loadThreadIntoView(targetId);
          if (disposed) return;
        }
      } else {
        clearBoundAssetProjection();
        const fresh = createDefaultThread();
        activeThread.value = fresh;
        initialUnsavedThreadId = fresh.id;
        threadsIndex.threads = [];
        syncActiveThreadSummaryInMemory();
      }

      await reconcileDataMaidPointersOnMount();
    } catch (err) {
      if (disposed) return;
      // Core config or index read error: enter read-only error mode, zero default overwrite, zero writes.
      coreReadError.value = err instanceof Error ? err.message : String(err);
    } finally {
      if (!disposed) {
        refreshHostPresets();
        presetSync.subscribe(() => {
          if (!disposed) {
            refreshHostPresets();
          }
        });
        ensureHostAssetEventSubscription();
        ensureHostChatEventSubscription();
        isLoading.value = false;
      }
    }
  }

  async function initialize(): Promise<void> {
    if (disposed) return;
    if (initPromise) {
      return initPromise;
    }

    auditionReturnBookmark.value = readStoredAuditionBookmark();

    initPromise = loadFromCurrentStorage().finally(() => {
      initPromise = null;
    });

    return initPromise;
  }

  async function retryCoreLoad(): Promise<void> {
    if (disposed) return;
    await initialize();
  }

  async function retryActiveThreadLoad(): Promise<void> {
    if (!canMutate()) return;
    const targetId = threadsIndex.activeThreadId ?? activeThread.value.id;
    if (!targetId) return;
    await loadThreadIntoView(targetId);
  }

  async function flushSaves() {
    return persistenceQueue.flushAll();
  }

  function setLayoutMode(mode: WorkbenchLayoutMode): void {
    layoutMode.value = mode;
    if (mode === 'full') {
      isMinimizedPill.value = false;
    }
    updateHostWorkbenchSettings({ layoutMode: mode });
  }

  function setDockedWidthPreset(preset: DockedWidthPreset): void {
    dockedWidthPreset.value = preset;
    writeDockedWidthPreference(preset);
  }

  function setMinimizedPill(minimized: boolean): void {
    isMinimizedPill.value = minimized;
  }

  function dismissAuditionFeedback(): void {
    auditionError.value = null;
    auditionNotice.value = null;
  }

  function getHostLiveContext() {
    return hostAssetBridge.getLiveContext();
  }

  function getCachedHostWorldInfoSettings() {
    return hostAssetBridge.getCachedWorldInfoSettings();
  }

  const isBoundCardActiveInHost = computed(() => {
    const avatar = boundAsset.value?.avatar;
    if (!avatar) return false;
    return !hostLiveChat.value.isGroup && hostLiveChat.value.liveAvatar === avatar;
  });

  const isBoundCardInLiveAudition = computed(() => {
    const avatar = boundAsset.value?.avatar;
    if (!avatar) return false;
    // Touch reactive hostLiveChat so computed updates whenever host chat changes
    void hostLiveChat.value.liveChatId;
    void hostLiveChat.value.liveAvatar;
    return hostAuditionBridge.isInWorkbenchTestChat(avatar);
  });

  const foreignActiveAudition = computed<ForeignActiveAuditionInfo | null>(() => {
    const avatar = boundAsset.value?.avatar ?? '';
    void hostLiveChat.value.liveAvatar;
    void hostLiveChat.value.liveChatId;
    void hostLiveChat.value.isGroup;
    void hostChatRevision.value;
    return hostAuditionBridge.findForeignActiveAudition(avatar, auditionReturnBookmark.value);
  });

  async function runAuditionOperation(
    operation: (avatar: string) => Promise<AuditionActionOutcome>,
    options: { targetAvatarOverride?: string } = {},
  ): Promise<AuditionActionOutcome> {
    if (disposed) {
      return { ok: false, error: '工作台已关闭。' };
    }
    const avatar = options.targetAvatarOverride ?? boundAsset.value?.avatar;
    if (!avatar) {
      const err = '请先绑定一张目标角色卡后再执行实机试演操作。';
      auditionError.value = err;
      return { ok: false, error: err };
    }
    if (isWritingAsset.value || isGenerating.value) {
      const err = '当前有正在进行的资产写入、AI 生成或试演切换，请稍候完成后重试。';
      auditionError.value = err;
      return { ok: false, error: err };
    }

    auditionError.value = null;
    auditionNotice.value = null;
    isAuditionBusy.value = true;
    syncWritingAssetFlag();

    try {
      const res = await operation(avatar);
      if (res.ok && res.bookmark !== undefined) {
        if (disposed) {
          writeStoredAuditionBookmark(res.bookmark);
        } else {
          setAuditionReturnBookmark(res.bookmark);
        }
      }
      if (disposed) return res;
      refreshHostLiveChatSummary();
      hostChatRevision.value += 1;
      if (res.ok) {
        if (res.message) {
          auditionNotice.value = res.message;
        }
      } else {
        auditionError.value = res.error;
      }
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!disposed) {
        auditionError.value = msg;
      }
      return { ok: false, error: msg };
    } finally {
      isAuditionBusy.value = false;
      syncWritingAssetFlag();
    }
  }

  async function enterLiveAudition(options: { isMobile?: boolean } = {}): Promise<AuditionActionOutcome> {
    const res = await runAuditionOperation((avatar) =>
      hostAuditionBridge.enterWorkbenchTestChat(avatar, auditionReturnBookmark.value),
    );
    if (res.ok && !disposed) {
      if (options.isMobile) {
        isMinimizedPill.value = true;
      } else {
        setLayoutMode('docked');
      }
    }
    return res;
  }

  async function reloadAuditionScripts(): Promise<AuditionActionOutcome> {
    const res = await runAuditionOperation((avatar) =>
      hostAuditionBridge.reloadScriptsAndRefreshAudition(avatar),
    );
    if (res.ok && !disposed) {
      activeCharScriptReloadNotice.value = null;
    }
    return res;
  }

  async function resetAuditionTestChat(): Promise<AuditionActionOutcome> {
    const res = await runAuditionOperation((avatar) =>
      hostAuditionBridge.resetWorkbenchTestChat(avatar),
    );
    if (res.ok && !disposed) {
      activeCharScriptReloadNotice.value = null;
    }
    return res;
  }

  async function exitLiveAudition(
    options: { deleteTestChat?: boolean } = {},
  ): Promise<AuditionActionOutcome> {
    const res = await runAuditionOperation((avatar) =>
      hostAuditionBridge.exitAuditionToOrigin(avatar, auditionReturnBookmark.value, options),
    );
    if (res.ok && !disposed) {
      isMinimizedPill.value = false;
    }
    return res;
  }

  async function exitForeignLiveAudition(
    options: { deleteTestChat?: boolean } = {},
  ): Promise<AuditionActionOutcome> {
    const foreignAvatar =
      foreignActiveAudition.value?.avatar ?? auditionReturnBookmark.value?.targetAvatar ?? '';
    if (!foreignAvatar) {
      return { ok: false, error: '当前没有其他角色的活跃试演需要退出。' };
    }
    const res = await runAuditionOperation(
      (targetAvatar) =>
        hostAuditionBridge.exitAuditionToOrigin(targetAvatar, auditionReturnBookmark.value, options),
      { targetAvatarOverride: foreignAvatar },
    );
    if (res.ok && !disposed) {
      isMinimizedPill.value = false;
    }
    return res;
  }

  function setPresetSourceMode(mode: PresetSourceMode): void {
    if (!canMutate()) return;
    config.presetSourceMode = mode;
    if (mode === 'named' && !config.selectedNamedPreset) {
      config.selectedNamedPreset = loadedPresetName.value || availablePresets.value[0] || '';
    }
    refreshHostPresets();
    void enqueueConfigSave();
  }

  function setSelectedNamedPreset(name: string): void {
    if (!canMutate()) return;
    config.selectedNamedPreset = name;
    refreshHostPresets();
    void enqueueConfigSave();
  }

  function ensureActiveLensProfile(): PresetLensProfile | null {
    const key = resolvedPresetName.value;
    if (!key) return null;
    if (!config.presetProfiles[key]) {
      config.presetProfiles[key] = {
        presetName: key,
        selectedPromptIds: [],
        updatedAt: Date.now(),
      };
    }
    return config.presetProfiles[key];
  }

  function togglePresetPrompt(promptId: string): void {
    if (!canMutate()) return;
    if (!selectablePresetEntryIdSet.value.has(promptId)) return;
    const profile = ensureActiveLensProfile();
    if (!profile) return;

    const current = new Set(profile.selectedPromptIds);
    if (current.has(promptId)) {
      current.delete(promptId);
    } else {
      current.add(promptId);
    }

    profile.selectedPromptIds = Array.from(current);
    profile.updatedAt = Date.now();
    void enqueueConfigSave();
  }

  function setSelectedPresetPrompts(promptIds: readonly string[]): void {
    if (!canMutate()) return;
    const profile = ensureActiveLensProfile();
    if (!profile) return;
    const validIds = selectablePresetEntryIdSet.value;
    profile.selectedPromptIds = Array.from(new Set(promptIds.filter((id) => validIds.has(id))));
    profile.updatedAt = Date.now();
    void enqueueConfigSave();
  }

  function selectEnabledPresetPrompts(): void {
    if (!canMutate()) return;
    const profile = ensureActiveLensProfile();
    if (!profile) return;
    const validIds = selectablePresetEntryIdSet.value;
    profile.selectedPromptIds = classifiedPreset.value.checklistEntries
      .filter((e) => e.originalEnabled && validIds.has(e.id))
      .map((e) => e.id);
    profile.updatedAt = Date.now();
    void enqueueConfigSave();
  }

  function clearSelectedPresetPrompts(): void {
    if (!canMutate()) return;
    const profile = ensureActiveLensProfile();
    if (!profile) return;
    profile.selectedPromptIds = [];
    profile.updatedAt = Date.now();
    void enqueueConfigSave();
  }

  // --- Prompt Packs CRUD ---

  function togglePackEnabled(packId: string): void {
    if (!canMutate()) return;
    const pack = config.promptPacks.find((p) => p.id === packId);
    if (!pack) return;
    pack.enabled = !pack.enabled;
    // Preference changes do not count as template edits.
    if (!(pack.builtin && pack.updatedAt === 1)) {
      pack.updatedAt = Date.now();
    }
    void enqueueConfigSave();
  }

  function createPromptPack(partial?: Partial<PromptPack>): PromptPack | null {
    if (!canMutate()) return null;
    const maxOrder = config.promptPacks.reduce((max, p) => Math.max(max, p.order), 0);
    const pack: PromptPack = {
      id: createId('pack'),
      name: partial?.name?.trim() || '新建提示词积木',
      category: partial?.category?.trim() || '自定义',
      description: partial?.description ?? '',
      enabled: partial?.enabled ?? true,
      order: partial?.order ?? maxOrder + 10,
      role: partial?.role ?? 'system',
      placement: partial?.placement ?? 'before_history',
      content: partial?.content ?? '',
      quickPrompts: partial?.quickPrompts ? partial.quickPrompts.map((q) => ({ ...q })) : [],
      builtin: false,
      updatedAt: Date.now(),
    };
    config.promptPacks.push(pack);
    void enqueueConfigSave();
    return pack;
  }

  function savePromptPack(updated: PromptPack): void {
    if (!canMutate()) return;
    const idx = config.promptPacks.findIndex((p) => p.id === updated.id);
    const cloned: PromptPack = {
      ...updated,
      name: updated.name.trim() || '未命名积木',
      category: updated.category.trim() || '自定义',
      order: Number.isFinite(updated.order) ? updated.order : 100,
      quickPrompts: updated.quickPrompts.map((q) => ({
        id: q.id || createId('qp'),
        label: q.label.trim(),
        prompt: q.prompt,
        action: q.action === 'send' ? 'send' : 'fill',
      })),
      updatedAt: Date.now(),
    };

    if (idx >= 0) {
      config.promptPacks.splice(idx, 1, cloned);
    } else {
      config.promptPacks.push(cloned);
    }
    void enqueueConfigSave();
  }

  function resetBuiltinPack(packId: string): boolean {
    if (!canMutate()) return false;
    const template = getBuiltinPromptPackById(packId);
    if (!template) return false;
    const idx = config.promptPacks.findIndex((p) => p.id === packId);
    if (idx >= 0) {
      config.promptPacks.splice(idx, 1, template);
    } else {
      config.promptPacks.push(template);
    }
    void enqueueConfigSave();
    return true;
  }

  function duplicatePromptPack(packId: string): PromptPack | null {
    if (!canMutate()) return null;
    const source = config.promptPacks.find((p) => p.id === packId);
    if (!source) return null;
    return createPromptPack({
      ...source,
      name: `${source.name} (副本)`,
      builtin: false,
      quickPrompts: source.quickPrompts.map((q) => ({ ...q, id: createId('qp') })),
    });
  }

  function deletePromptPack(packId: string): void {
    if (!canMutate()) return;
    const idx = config.promptPacks.findIndex((p) => p.id === packId);
    if (idx < 0) return;
    config.promptPacks.splice(idx, 1);
    if (isBuiltinPackId(packId)) {
      const ledger = Array.isArray(config.seededBuiltinPackIds)
        ? [...config.seededBuiltinPackIds]
        : [...ALL_BUILTIN_PACK_IDS];
      if (!ledger.includes(packId)) {
        ledger.push(packId);
      }
      config.seededBuiltinPackIds = ledger;
    }
    void enqueueConfigSave();
  }

  function movePromptPackOrder(packId: string, direction: 'up' | 'down'): void {
    if (!canMutate()) return;
    const sorted = [...config.promptPacks].sort((a, b) => a.order - b.order);
    const idx = sorted.findIndex((p) => p.id === packId);
    if (idx < 0) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= sorted.length) return;

    const current = sorted[idx];
    const neighbor = sorted[targetIdx];
    const currentOrder = current.order;
    current.order = neighbor.order;
    neighbor.order = currentOrder;
    if (current.order === neighbor.order) {
      current.order = direction === 'up' ? neighbor.order - 1 : neighbor.order + 1;
    }
    if (!(current.builtin && current.updatedAt === 1)) {
      current.updatedAt = Date.now();
    }
    if (!(neighbor.builtin && neighbor.updatedAt === 1)) {
      neighbor.updatedAt = Date.now();
    }
    void enqueueConfigSave();
  }

  function exportSinglePack(packId: string): string | null {
    const pack = config.promptPacks.find((p) => p.id === packId);
    if (!pack) return null;
    return exportSinglePromptPackJson(pack);
  }

  function exportAllPacks(): string {
    return exportPromptPackLibraryJson(config.promptPacks);
  }

  function importPromptPacksFromJson(
    jsonText: string,
  ): { ok: true; importedCount: number } | { ok: false; errors: string[] } {
    if (!canMutate()) {
      return { ok: false, errors: ['工作台处于只读错误态，禁止导入修改。'] };
    }
    const parsed = parseImportedPromptPacksJson(jsonText);
    if (!parsed.ok) {
      return parsed;
    }

    const existingIds = new Set(config.promptPacks.map((p) => p.id));
    for (const incoming of parsed.packs) {
      const normalizedPack: PromptPack = {
        ...incoming,
        id: existingIds.has(incoming.id) ? createId('pack') : incoming.id,
        builtin: false,
        quickPrompts: incoming.quickPrompts.map((q) => ({
          ...q,
          id: q.id || createId('qp'),
        })),
        updatedAt: Date.now(),
      };
      existingIds.add(normalizedPack.id);
      config.promptPacks.push(normalizedPack);
    }

    void enqueueConfigSave();
    return { ok: true, importedCount: parsed.packs.length };
  }

  // --- Phase 7A Task Profiles CRUD, JSON Import/Export & Thread Profile Repair ---

  function countThreadsUsingProfile(profileId: string): number {
    const ids = new Set<string>();
    for (const summary of threadsIndex.threads) {
      const effective = summary.profileId?.trim() || BUILTIN_CARD_PROFILE_ID;
      if (effective === profileId) {
        ids.add(summary.id);
      }
    }
    if (activeThread.value?.id) {
      const activeEffective = activeThread.value.profileId?.trim() || BUILTIN_CARD_PROFILE_ID;
      if (activeEffective === profileId) {
        ids.add(activeThread.value.id);
      }
    }
    return ids.size;
  }

  function saveTaskProfile(
    draft: Partial<TaskProfile> & {
      name: string;
      bindingKind: TaskProfileBindingKind;
      protocolPolicy: TaskProfileProtocolPolicy;
      outputParserId: TaskProfileOutputParserId;
    },
  ): { ok: true; profile: TaskProfile } | { ok: false; errors: string[] } {
    if (!canMutate() || blockIfWritingAsset('修改模式') || blockIfGenerating('修改模式')) {
      return { ok: false, errors: ['工作台处于只读错误态，禁止修改模式配置。'] };
    }
    invalidatePreFlightGeneration();
    const existingList = config.taskProfiles ?? [];
    const existingIdx = draft.id ? existingList.findIndex((p) => p.id === draft.id) : -1;
    const existing = existingIdx >= 0 ? existingList[existingIdx] : null;

    if (existing && existing.bindingKind !== draft.bindingKind) {
      return {
        ok: false,
        errors: [
          `已存在的模式「${existing.name}」不允许修改绑定类型（原为 ${existing.bindingKind}，请求改为 ${draft.bindingKind}）。请克隆或新建模式。`,
        ],
      };
    }

    const candidate: Record<string, unknown> = {
      ...draft,
      id: existing ? existing.id : draft.id?.trim() || createId('prof'),
      order:
        typeof draft.order === 'number' && Number.isFinite(draft.order)
          ? draft.order
          : existing
            ? existing.order
            : (existingList.reduce((max, p) => Math.max(max, p.order ?? 100), 100) + 10),
      updatedAt: Date.now(),
    };
    const validated = validateTaskProfile(candidate, 'profile');
    if (validated.errors.length > 0 || !validated.profile) {
      return { ok: false, errors: validated.errors };
    }

    const finalProfile = cloneTaskProfile({
      ...validated.profile,
      builtin: isBuiltinProfileId(validated.profile.id) ? true : undefined,
      updatedAt: Date.now(),
    });

    if (!Array.isArray(config.taskProfiles)) {
      config.taskProfiles = [];
    }
    if (existingIdx >= 0) {
      config.taskProfiles.splice(existingIdx, 1, finalProfile);
    } else {
      config.taskProfiles.push(finalProfile);
      if (isBuiltinProfileId(finalProfile.id)) {
        const seeded = new Set(config.seededBuiltinProfileIds ?? []);
        seeded.add(finalProfile.id);
        config.seededBuiltinProfileIds = Array.from(seeded);
      }
    }
    config.taskProfiles.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
    void enqueueConfigSave();
    return { ok: true, profile: finalProfile };
  }

  function cloneTaskProfileById(profileId: string): TaskProfile | null {
    if (!canMutate()) return null;
    const source = (config.taskProfiles ?? []).find((p) => p.id === profileId);
    if (!source) return null;
    const nextOrder =
      (config.taskProfiles ?? []).reduce((max, p) => Math.max(max, p.order ?? 100), 100) + 10;
    const copy: TaskProfile = {
      ...cloneTaskProfile(source),
      id: createId('prof'),
      name: `${source.name} (副本)`,
      builtin: undefined,
      order: nextOrder,
      updatedAt: Date.now(),
    };
    if (!Array.isArray(config.taskProfiles)) {
      config.taskProfiles = [];
    }
    config.taskProfiles.push(copy);
    void enqueueConfigSave();
    return copy;
  }

  function deleteTaskProfile(profileId: string): { ok: boolean; error?: string; affectedThreadCount?: number } {
    if (!canMutate() || blockIfWritingAsset('修改模式') || blockIfGenerating('修改模式')) {
      return { ok: false, error: '工作台处于只读错误态，禁止删除模式。' };
    }
    if (isProtectedBuiltinProfileId(profileId)) {
      return { ok: false, error: '默认「角色卡创作」模式受保护，不可删除。' };
    }
    invalidatePreFlightGeneration();
    const list = config.taskProfiles ?? [];
    const idx = list.findIndex((p) => p.id === profileId);
    if (idx < 0) {
      return { ok: false, error: '未找到目标模式。' };
    }
    const affectedThreadCount = countThreadsUsingProfile(profileId);
    list.splice(idx, 1);
    if (isBuiltinProfileId(profileId)) {
      const seeded = new Set(config.seededBuiltinProfileIds ?? []);
      seeded.add(profileId);
      config.seededBuiltinProfileIds = Array.from(seeded);
    }
    const keyPrefix = `profile:${profileId}:`;
    if (config.quickPromptPrefs) {
      if (Array.isArray(config.quickPromptPrefs.order)) {
        config.quickPromptPrefs.order = config.quickPromptPrefs.order.filter(
          (k) => !k.startsWith(keyPrefix),
        );
      }
      if (Array.isArray(config.quickPromptPrefs.hiddenKeys)) {
        config.quickPromptPrefs.hiddenKeys = config.quickPromptPrefs.hiddenKeys.filter(
          (k) => !k.startsWith(keyPrefix),
        );
      }
    }
    void enqueueConfigSave();
    return { ok: true, affectedThreadCount };
  }

  function resetBuiltinTaskProfile(profileId: string): boolean {
    if (!canMutate() || blockIfWritingAsset('修改模式') || blockIfGenerating('修改模式')) return false;
    invalidatePreFlightGeneration();
    const builtin = getBuiltinTaskProfileById(profileId);
    if (!builtin) return false;
    if (!Array.isArray(config.taskProfiles)) {
      config.taskProfiles = [];
    }
    const restored: TaskProfile = {
      ...builtin,
      updatedAt: Date.now(),
    };
    const idx = config.taskProfiles.findIndex((p) => p.id === profileId);
    if (idx >= 0) {
      config.taskProfiles.splice(idx, 1, restored);
    } else {
      config.taskProfiles.push(restored);
      config.taskProfiles.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
    }
    const seeded = new Set(config.seededBuiltinProfileIds ?? []);
    seeded.add(profileId);
    config.seededBuiltinProfileIds = Array.from(seeded);
    void enqueueConfigSave();
    return true;
  }

  function exportSingleTaskProfile(profileId: string): string | null {
    const profile = (config.taskProfiles ?? []).find((p) => p.id === profileId);
    if (!profile) return null;
    return exportSingleTaskProfileJson(profile);
  }

  function exportAllTaskProfiles(): string {
    return exportTaskProfilesLibraryJson(taskProfiles.value);
  }

  function importTaskProfilesFromJson(
    jsonText: string,
  ): { ok: true; importedCount: number; updatedCount: number } | { ok: false; errors: string[] } {
    if (!canMutate() || blockIfWritingAsset('修改模式') || blockIfGenerating('修改模式')) {
      return { ok: false, errors: ['工作台处于只读错误态，禁止导入模式配置。'] };
    }
    invalidatePreFlightGeneration();
    const parsed = parseImportedTaskProfilesJson(jsonText);
    if (!parsed.ok) {
      return parsed;
    }

    const existingMap = new Map<string, TaskProfile>();
    for (const p of config.taskProfiles ?? []) {
      existingMap.set(p.id, p);
    }

    // Fail-closed cross-bindingKind collision check before mutating anything (§2.3)
    const collisionErrors: string[] = [];
    for (const incoming of parsed.profiles) {
      const existing = existingMap.get(incoming.id);
      if (existing && existing.bindingKind !== incoming.bindingKind) {
        collisionErrors.push(
          `模式 ID「${incoming.id}」与本地已有模式「${existing.name}」冲突且 bindingKind 不同（本地：${existing.bindingKind}，导入：${incoming.bindingKind}）。已拒绝覆盖，请修改导入 JSON 的 id 后重新导入。`,
        );
      }
    }
    if (collisionErrors.length > 0) {
      return { ok: false, errors: collisionErrors };
    }

    if (!Array.isArray(config.taskProfiles)) {
      config.taskProfiles = [];
    }
    let importedCount = 0;
    let updatedCount = 0;
    const seededSet = new Set(config.seededBuiltinProfileIds ?? []);
    const now = Date.now();

    for (const incoming of parsed.profiles) {
      const normalized = cloneTaskProfile({
        ...incoming,
        builtin: isBuiltinProfileId(incoming.id) ? true : undefined,
        updatedAt: now,
      });
      const existingIdx = config.taskProfiles.findIndex((p) => p.id === incoming.id);
      if (existingIdx >= 0) {
        config.taskProfiles.splice(existingIdx, 1, normalized);
        updatedCount += 1;
      } else {
        config.taskProfiles.push(normalized);
        importedCount += 1;
      }
      if (isBuiltinProfileId(incoming.id)) {
        seededSet.add(incoming.id);
      }
    }

    config.seededBuiltinProfileIds = Array.from(seededSet);
    config.taskProfiles.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
    void enqueueConfigSave();
    return { ok: true, importedCount, updatedCount };
  }

  async function repairThreadBindProfile(profileId: string): Promise<{ ok: boolean; error?: string }> {
    if (!canMutate() || threadReadError.value !== null || blockIfGenerating('修复会话模式') || blockIfWritingAsset('修复会话模式')) {
      return { ok: false, error: '当前状态不允许修改会话模式。' };
    }
    const target = (config.taskProfiles ?? []).find((p) => p.id === profileId);
    if (!target) {
      return { ok: false, error: `未找到目标模式「${profileId}」。` };
    }
    const hasCard = Boolean(activeThread.value.boundCard?.avatar?.trim());
    const hasWb = Boolean(activeThread.value.boundWorldbookName?.trim());
    if (hasCard && target.bindingKind !== 'character_card') {
      return { ok: false, error: '该会话已绑定角色卡，只能绑定「角色卡创作」类型的模式。' };
    }
    if (hasWb && target.bindingKind !== 'standalone_worldbook') {
      return { ok: false, error: '该会话已绑定独立世界书，只能绑定「独立世界书」类型的模式。' };
    }
    invalidatePreFlightGeneration();
    activeThread.value.profileId = target.id;
    activeThread.value.updatedAt = Date.now();
    await enqueueActiveThreadSave(true);
    return { ok: true };
  }

  async function repairThreadCreateMatchingProfile(
    customName?: string,
  ): Promise<{ ok: boolean; profile?: TaskProfile; error?: string }> {
    if (!canMutate() || threadReadError.value !== null || blockIfGenerating('新建匹配模式') || blockIfWritingAsset('新建匹配模式')) {
      return { ok: false, error: '当前状态不允许创建并绑定模式。' };
    }
    const kind = threadProfileState.value.inferredBindingKind;
    const defaultPolicy: TaskProfileProtocolPolicy =
      kind === 'character_card'
        ? 'card_full'
        : kind === 'standalone_worldbook'
          ? 'worldbook_only'
          : 'none';
    const defaultParser: TaskProfileOutputParserId =
      kind === 'standalone_worldbook'
        ? 'worldbook_toolbox'
        : kind === 'unbound'
          ? 'labeled_sections'
          : 'none';
    const defaultLabel =
      kind === 'character_card'
        ? '恢复的角色卡模式'
        : kind === 'standalone_worldbook'
          ? '恢复的独立世界书模式'
          : '恢复的纯局外模式';

    const saved = saveTaskProfile({
      name: customName?.trim() || defaultLabel,
      bindingKind: kind,
      protocolPolicy: defaultPolicy,
      outputParserId: defaultParser,
      inheritGlobalCardContext: kind === 'character_card',
      systemPrompt: '',
      quickPrompts: [],
    });
    if (!saved.ok) {
      return { ok: false, error: saved.errors.join('；') };
    }
    const bound = await repairThreadBindProfile(saved.profile.id);
    if (!bound.ok) {
      return { ok: false, error: bound.error };
    }
    return { ok: true, profile: saved.profile };
  }

  async function repairThreadClearBindingConflict(
    keepBinding: 'card' | 'worldbook' | 'none',
  ): Promise<{ ok: boolean; error?: string }> {
    if (!canMutate() || threadReadError.value !== null || blockIfGenerating('清理绑定冲突') || blockIfWritingAsset('清理绑定冲突')) {
      return { ok: false, error: '当前状态不允许清理绑定冲突。' };
    }
    invalidatePreFlightGeneration();
    if (keepBinding === 'card') {
      activeThread.value.boundWorldbookName = null;
    } else if (keepBinding === 'worldbook') {
      clearBoundAssetProjection();
      activeThread.value.boundCard = null;
    } else {
      clearBoundAssetProjection();
      activeThread.value.boundCard = null;
      activeThread.value.boundWorldbookName = null;
    }
    activeThread.value.updatedAt = Date.now();
    await enqueueActiveThreadSave(true);
    if (activeThread.value.boundCard?.avatar) {
      await loadBoundAssetForActiveThread({ ensureBaseline: true });
    }
    return { ok: true };
  }

  // --- Phase 2 Card Binding, One-Thread-One-Card & Asset Operations ---

  function listHostCharactersLight(): CharacterListItem[] {
    refreshActiveHostCharacter();
    return hostAssetBridge.listCharactersLight();
  }

  async function refreshHostWorldbookNames(): Promise<string[]> {
    try {
      const names = await hostAssetBridge.listWorldbookNames({ refresh: true });
      hostWorldbookNames.value = names;
      return names;
    } catch {
      return hostWorldbookNames.value;
    }
  }

  async function bindActiveThreadToExistingCard(
    avatar: string,
    displayName?: string,
  ): Promise<void> {
    if (!canMutate() || threadReadError.value !== null || blockIfWritingAsset('绑定角色卡')) return;
    if (threadProfileState.value.status !== 'ok' || threadProfileState.value.bindingKind !== 'character_card') {
      threadActionError.value = '当前会话模式不支持绑定角色卡。';
      return;
    }
    if (!avatar.trim()) return;

    invalidatePreFlightGeneration();
    await generationRunner.stopAndWait();
    if (disposed || blockIfWritingAsset('绑定角色卡')) return;

    const targetThreadId = activeThread.value.id;
    backfillPendingDiffTargetAvatar(
      activeThread.value.stagingDiff,
      activeThread.value.boundCard?.avatar,
    );
    clearBoundAssetProjection();
    activeThread.value.boundCard = {
      avatar,
      displayName: displayName?.trim() || avatar,
    };
    assetLoading.value = true;
    if (activeThread.value.title === '新写卡对话') {
      activeThread.value.title = `${displayName?.trim() || avatar} 写卡`;
    }
    activeThread.value.updatedAt = Date.now();
    try {
      await enqueueActiveThreadSave(true);
    } finally {
      if (!disposed && activeThread.value.id === targetThreadId && activeThread.value.boundCard?.avatar === avatar) {
        await loadBoundAssetForActiveThread({ ensureBaseline: true });
      }
    }
  }

  async function bindActiveThreadToHostActiveCard(): Promise<boolean> {
    if (blockIfWritingAsset('绑定当前角色卡')) return false;
    refreshActiveHostCharacter();
    const active = activeHostCharacter.value;
    if (!active) return false;
    await bindActiveThreadToExistingCard(active.avatar, active.name);
    return true;
  }

  async function createNewCardAndBindCurrentThread(
    params: CreateCardAndBindParams,
  ): Promise<{ ok: true; avatar: string; worldbookName: string } | { ok: false; error: string }> {
    const originThread = activeThread.value;
    const originStorage = storage;
    const originQueue = persistenceQueue;

    if (!canMutate() || threadReadError.value !== null) {
      return { ok: false, error: '当前处于只读态或对话加载失败，无法新建角色卡' };
    }
    if (threadProfileState.value.status !== 'ok' || threadProfileState.value.bindingKind !== 'character_card') {
      return { ok: false, error: '当前会话模式不支持新建并绑定角色卡' };
    }
    if (isGenerating.value) {
      return { ok: false, error: '正在生成回复，请等待生成结束或先停止后再新建角色卡' };
    }
    if (isWritingAsset.value) {
      return { ok: false, error: '正在写入宿主资产或切换存储，请等待完成后再新建角色卡' };
    }
    const name = params.name.trim();
    if (!name) {
      return { ok: false, error: '请输入角色名称' };
    }

    invalidatePreFlightGeneration();
    return trackAssetWrite(async () => {
      try {
        const created = await writeTx.runExclusive(async () => {
          await generationRunner.stopAndWait();
          if (disposed) {
            return null;
          }

          let worldName = '';
          if (params.createWorldbook !== false) {
            const explicitWbName = params.worldbookName?.trim() ?? '';
            const createdWb = await hostAssetBridge.createUniqueWorldbook(
              explicitWbName || `${name}_WB`,
              { entries: {} },
              { autoSanitize: !explicitWbName },
            );
            worldName = createdWb.name;
          }

          const actualAvatar = await hostAssetBridge.createCharacterCard({
            name,
            description: params.description ?? '',
            first_mes: params.first_mes ?? '',
            creator: params.creator ?? '',
            creator_notes: params.creator_notes ?? '',
            character_version: params.character_version ?? '',
            world: worldName,
          });

          backfillPendingDiffTargetAvatar(
            originThread.stagingDiff,
            originThread.boundCard?.avatar,
          );
          originThread.boundCard = {
            avatar: actualAvatar,
            displayName: name,
          };
          if (originThread.title === '新写卡对话') {
            originThread.title = `${name} 写卡`;
          }
          originThread.updatedAt = Date.now();
          await persistOriginThread(originThread, originStorage, originQueue, true, {
            allowDuringDispose: true,
          });

          return { actualAvatar, worldName };
        });

        if (!created) {
          return { ok: false, error: '工作台已关闭，已中止新建角色卡' };
        }

        if (
          !disposed &&
          storage === originStorage &&
          activeThread.value === originThread &&
          activeThread.value.boundCard?.avatar === created.actualAvatar
        ) {
          clearBoundAssetProjection();
          assetLoading.value = true;
          await loadBoundAssetForActiveThread({ ensureBaseline: true });
        }

        return { ok: true, avatar: created.actualAvatar, worldbookName: created.worldName };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    });
  }

  /**
   * One-Thread-One-Card switcher (§1.2 item 1):
   * Switches to the most recently active thread bound to `avatar`, or creates a fresh
   * thread bound to `avatar` if none exists—preventing cross-card context & Diff pollution.
   */
  async function switchToTargetCard(avatar: string, displayName?: string): Promise<void> {
    if (!canMutate() || !avatar.trim() || blockIfWritingAsset('切换目标角色卡')) return;
    if (activeThread.value.boundCard?.avatar === avatar && threadReadError.value === null) {
      await loadBoundAssetForActiveThread({ ensureBaseline: true });
      return;
    }

    invalidatePreFlightGeneration();
    if (!(await prepareThreadCreation())) return;

    const matching = threadsIndex.threads
      .filter((t) => t.boundCardAvatar === avatar)
      .sort((a, b) => b.updatedAt - a.updatedAt);

    if (matching.length > 0) {
      await selectThread(matching[0].id);
      return;
    }

    saveActiveThreadComposerDraft();
    const fresh = createDefaultThread();
    const label = displayName?.trim() || avatar;
    fresh.title = `${label} 写卡`;
    fresh.boundCard = { avatar, displayName: label };
    fresh.authoringMode = 'brainstorm';
    fresh.stagingDiff = [];
    // P1-2: Synchronously clear previous bound-card projection in the exact tick activeThread switches
    clearBoundAssetProjection();
    activeThread.value = fresh;
    assetLoading.value = true;
    draftInput.value = '';
    clearPendingAttachments();
    clearPendingImages();
    threadReadError.value = null;
    threadActionError.value = null;
    try {
      await enqueueActiveThreadSave(true);
    } finally {
      if (!disposed && activeThread.value.id === fresh.id) {
        await loadBoundAssetForActiveThread({ ensureBaseline: true });
      }
    }
  }

  async function unbindActiveThreadCard(): Promise<void> {
    if (!canMutate() || threadReadError.value !== null || blockIfWritingAsset('解除角色卡绑定')) return;
    invalidatePreFlightGeneration();
    await generationRunner.stopAndWait();
    if (disposed || blockIfWritingAsset('解除角色卡绑定')) return;
    backfillPendingDiffTargetAvatar(
      activeThread.value.stagingDiff,
      activeThread.value.boundCard?.avatar,
    );
    clearBoundAssetProjection();
    activeThread.value.boundCard = null;
    activeThread.value.updatedAt = Date.now();
    await enqueueActiveThreadSave(true);
  }

  /**
   * Top-bar "刷新最新状态" (§2.2 item 6):
   * Re-reads active thread document from storage (picks up diffs/messages written on another
   * device) AND fresh-reads bound card + primary worldbook + snapshots when no write is active.
   */
  async function refreshLatestState(): Promise<void> {
    if (disposed || blockIfWritingAsset('刷新最新状态')) return;
    await generationRunner.stopAndWait();
    await persistenceQueue.flushAll();
    if (disposed || blockIfWritingAsset('刷新最新状态')) return;

    refreshHostPresets();

    const currentId = activeThread.value.id;
    try {
      const reloaded = await threadRepo.loadThread(currentId);
      if (!disposed && reloaded.status === 'ok') {
        clearBoundAssetProjection();
        activeThread.value = reloaded.thread;
        syncActiveThreadSummaryInMemory();
      } else if (!disposed) {
        clearBoundAssetProjection();
      }
    } catch (err) {
      if (!disposed) {
        threadActionError.value = `刷新对话失败：${err instanceof Error ? err.message : String(err)}`;
        clearBoundAssetProjection();
      }
    }

    await loadBoundAssetForActiveThread({ ensureBaseline: true });
    if (activeThread.value.boundWorldbookName) {
      await loadStandaloneWorldbookForActiveThread({ ensureBaseline: true });
    }
  }

  // --- Phase 7B Native Standalone Worldbook State, Snapshots, Local Proposals & Read-Only Excerpts ---

  function isStillViewingStandaloneOrigin(
    originThread: ThreadDocument,
    originWbName: string,
    originStorage: WorkbenchStorageProvider,
  ): boolean {
    return (
      !disposed &&
      storage === originStorage &&
      activeThread.value === originThread &&
      activeThread.value.boundWorldbookName === originWbName
    );
  }

  async function loadStandaloneSnapshotsForWorldbook(
    worldbookName: string,
    expectedThreadId?: string,
    repo: SnapshotRepository = snapshotRepo,
  ): Promise<void> {
    try {
      const idx = await repo.loadStandaloneWorldbookIndex(worldbookName);
      if (
        !disposed &&
        repo === snapshotRepo &&
        activeThread.value.boundWorldbookName === worldbookName &&
        (!expectedThreadId || activeThread.value.id === expectedThreadId)
      ) {
        standaloneWorldbookSnapshotsIndex.value = idx;
      }
    } catch (err) {
      if (
        !disposed &&
        repo === snapshotRepo &&
        activeThread.value.boundWorldbookName === worldbookName
      ) {
        standaloneWorldbookError.value = err instanceof Error ? err.message : String(err);
      }
    }
  }

  function recheckStagingDiffAgainstStandaloneWorldbook(
    wbState: StandaloneWorldbookState | null,
    targetThread: ThreadDocument = activeThread.value,
    targetQueue: PersistenceQueue = persistenceQueue,
    targetStorage: WorkbenchStorageProvider = storage,
    options?: { allowDuringDispose?: boolean; immediate?: boolean; skipSave?: boolean },
  ): Promise<void> {
    const list = targetThread.stagingDiff;
    if (!wbState || wbState.status !== 'loaded' || !wbState.worldbook || !Array.isArray(list) || list.length === 0) {
      return Promise.resolve();
    }

    let changed = false;
    for (const item of list) {
      if (item.status === 'applied') continue;
      const conflict = evaluateSingleOpAgainstStandaloneWorldbook(
        item,
        wbState.worldbook,
        wbState.worldbookName,
      );
      if (conflict) {
        if (item.status !== 'conflict' || item.conflictReason !== conflict.reason) {
          item.status = 'conflict';
          item.conflictReason = conflict.reason;
          changed = true;
        }
      } else if (
        item.status === 'conflict' &&
        !item.conflictReason?.startsWith(UNCONFIRMED_READBACK_PREFIX)
      ) {
        item.status = 'pending';
        item.conflictReason = undefined;
        changed = true;
      }
    }

    if (changed && !options?.skipSave) {
      if (
        !options?.allowDuringDispose &&
        targetThread === activeThread.value &&
        targetStorage === storage
      ) {
        return enqueueActiveThreadSave(options?.immediate ?? false);
      }
      return persistOriginThread(
        targetThread,
        targetStorage,
        targetQueue,
        options?.immediate ?? false,
        { allowDuringDispose: options?.allowDuringDispose },
      );
    }

    return Promise.resolve();
  }

  async function loadStandaloneWorldbookForActiveThread(
    options: { ensureBaseline?: boolean } = {},
  ): Promise<void> {
    const originThread = activeThread.value;
    const originThreadId = originThread.id;
    const wbName = originThread.boundWorldbookName?.trim() || '';
    if (!wbName) {
      standaloneWbLoadSeq++;
      standaloneWorldbookAsset.value = null;
      standaloneWorldbookSnapshotsIndex.value = null;
      standaloneWorldbookLoading.value = false;
      standaloneWorldbookError.value = null;
      return;
    }

    const seq = ++standaloneWbLoadSeq;
    const originRepo = snapshotRepo;
    const originStorage = storage;
    standaloneWorldbookLoading.value = true;
    standaloneWorldbookError.value = null;

    const isStillCurrent = () =>
      !disposed &&
      seq === standaloneWbLoadSeq &&
      storage === originStorage &&
      activeThread.value.id === originThreadId &&
      activeThread.value.boundWorldbookName === wbName;

    try {
      const fresh = await hostAssetBridge.readFreshStandaloneWorldbook(wbName);
      if (!isStillCurrent()) return;

      standaloneWorldbookAsset.value = fresh;
      if (fresh.status === 'loaded') {
        unconfirmedStandaloneCreate.value = null;
        syncAssetEditorDraftWithStandaloneWorldbook(false);
        if (options.ensureBaseline !== false) {
          try {
            await originRepo.ensureStandaloneWorldbookBaseline(fresh);
          } catch (snapErr) {
            if (isStillCurrent()) {
              standaloneWorldbookError.value = `创建独立世界书初始基线快照失败：${snapErr instanceof Error ? snapErr.message : String(snapErr)}`;
            }
          }
        }
        if (!isStillCurrent()) return;
        await loadStandaloneSnapshotsForWorldbook(wbName, originThreadId, originRepo);
        if (!isStillCurrent()) return;
        await recheckStagingDiffAgainstStandaloneWorldbook(fresh);
      } else {
        // Missing book protection (§4.1): PRESERVE `boundWorldbookName` so user sees retry/rebind/recreate.
        syncAssetEditorDraftWithStandaloneWorldbook(false);
        await loadStandaloneSnapshotsForWorldbook(wbName, originThreadId, originRepo);
      }
    } catch (err) {
      if (!isStillCurrent()) return;
      standaloneWorldbookAsset.value = null;
      standaloneWorldbookError.value = err instanceof Error ? err.message : String(err);
    } finally {
      if (!disposed && seq === standaloneWbLoadSeq) {
        standaloneWorldbookLoading.value = false;
      }
    }
  }

  async function bindActiveThreadToStandaloneWorldbook(worldbookName: string): Promise<void> {
    if (!canMutate() || threadReadError.value !== null || blockIfWritingAsset('绑定独立世界书')) return;
    if (
      threadProfileState.value.status !== 'ok' ||
      threadProfileState.value.bindingKind !== 'standalone_worldbook'
    ) {
      threadActionError.value = '当前会话模式不支持绑定独立世界书。';
      return;
    }
    const cleanName = worldbookName.trim();
    if (!cleanName) return;

    invalidatePreFlightGeneration();
    await generationRunner.stopAndWait();
    if (disposed || blockIfWritingAsset('绑定独立世界书')) return;

    const targetThreadId = activeThread.value.id;
    clearBoundAssetProjection();
    activeThread.value.boundWorldbookName = cleanName;
    standaloneWorldbookLoading.value = true;
    if (
      activeThread.value.title === '新写卡对话' ||
      /^新.+对话$/.test(activeThread.value.title)
    ) {
      activeThread.value.title = `${cleanName} 世界书`;
    }
    activeThread.value.updatedAt = Date.now();
    try {
      await enqueueActiveThreadSave(true);
    } finally {
      if (
        !disposed &&
        activeThread.value.id === targetThreadId &&
        activeThread.value.boundWorldbookName === cleanName
      ) {
        await loadStandaloneWorldbookForActiveThread({ ensureBaseline: true });
      }
    }
  }

  async function createAndBindStandaloneWorldbook(params: {
    name: string;
    initialData?: RawWorldbookData;
    autoSanitize?: boolean;
  }): Promise<CreateStandaloneWorldbookOutcome> {
    const originThread = activeThread.value;
    const originStorage = storage;
    const originQueue = persistenceQueue;

    if (!canMutate() || threadReadError.value !== null) {
      return { status: 'error', error: '当前处于只读态或对话加载失败，无法新建独立世界书' };
    }
    if (
      threadProfileState.value.status !== 'ok' ||
      threadProfileState.value.bindingKind !== 'standalone_worldbook'
    ) {
      return { status: 'error', error: '当前会话模式不支持新建独立世界书' };
    }
    if (isGenerating.value) {
      return { status: 'error', error: '正在生成回复，请等待生成结束或先停止后再新建独立世界书' };
    }
    if (isWritingAsset.value) {
      return { status: 'error', error: '正在写入宿主资产或切换存储，请等待完成后重试' };
    }
    if (unconfirmedStandaloneCreate.value) {
      return {
        status: 'unconfirmed',
        worldbookName: unconfirmedStandaloneCreate.value.worldbookName,
        expectedFingerprint: unconfirmedStandaloneCreate.value.expectedFingerprint,
        error: unconfirmedStandaloneCreate.value.detail,
      };
    }

    invalidatePreFlightGeneration();
    return trackAssetWrite(async () => {
      const outcome = await writeTx.createStandaloneWorldbook({
        worldbookName: params.name,
        initialData: params.initialData,
        autoSanitize: params.autoSanitize,
      });

      if (outcome.status === 'unconfirmed') {
        if (!disposed && storage === originStorage && activeThread.value === originThread) {
          unconfirmedStandaloneCreate.value = {
            worldbookName: outcome.worldbookName,
            expectedFingerprint: outcome.expectedFingerprint,
            detail: outcome.error,
          };
          standaloneWorldbookError.value = outcome.error;
        }
        return outcome;
      }

      if (outcome.status !== 'ok') {
        return outcome;
      }

      const createdName = outcome.freshWorldbook.worldbookName;
      const prevBoundWb = originThread.boundWorldbookName;
      const prevTitle = originThread.title;
      originThread.boundWorldbookName = createdName;
      if (originThread.title === '新写卡对话' || /^新.+对话$/.test(originThread.title)) {
        originThread.title = `${createdName} 世界书`;
      }
      originThread.updatedAt = Date.now();
      try {
        await persistOriginThread(originThread, originStorage, originQueue, true, {
          allowDuringDispose: true,
        });
        const queueStatus = originQueue.getStatusSnapshot();
        const threadFile = getThreadFileName(originThread.id);
        if (queueStatus.status === 'error' || queueStatus.dirtyKeys.includes(threadFile)) {
          throw new Error(queueStatus.lastError ?? '线程绑定落盘失败');
        }
      } catch (saveErr) {
        originThread.boundWorldbookName = prevBoundWb;
        originThread.title = prevTitle;
        const detail = `${UNCONFIRMED_READBACK_PREFIX}：独立世界书「${createdName}」已在宿主创建成功，但会话绑定落盘失败（${saveErr instanceof Error ? saveErr.message : String(saveErr)}）。请刷新后直接绑定该书，勿重复新建。`;
        if (!disposed && storage === originStorage && activeThread.value === originThread) {
          unconfirmedStandaloneCreate.value = {
            worldbookName: createdName,
            expectedFingerprint: outcome.freshWorldbook.worldbookFingerprint ?? '',
            detail,
          };
          standaloneWorldbookError.value = detail;
        }
        return {
          status: 'unconfirmed',
          worldbookName: createdName,
          expectedFingerprint: outcome.freshWorldbook.worldbookFingerprint ?? '',
          error: detail,
        };
      }

      if (
        !disposed &&
        storage === originStorage &&
        activeThread.value === originThread &&
        activeThread.value.boundWorldbookName === createdName
      ) {
        clearBoundAssetProjection();
        standaloneWorldbookAsset.value = outcome.freshWorldbook;
        syncAssetEditorDraftWithStandaloneWorldbook(true);
        await snapshotRepo.ensureStandaloneWorldbookBaseline(outcome.freshWorldbook).catch(() => undefined);
        await loadStandaloneSnapshotsForWorldbook(createdName, originThread.id, snapshotRepo);
        await refreshHostWorldbookNames();
      }
      return outcome;
    });
  }

  async function verifyUnconfirmedStandaloneCreate(): Promise<
    | { status: 'none' }
    | { status: 'absent' }
    | { status: 'exists'; worldbookName: string; fingerprintMatched: boolean }
    | { status: 'error'; error: string }
  > {
    const pending = unconfirmedStandaloneCreate.value;
    if (!pending) return { status: 'none' };
    try {
      const names = await hostAssetBridge.listWorldbookNames({ refresh: true });
      hostWorldbookNames.value = names;
      if (!names.includes(pending.worldbookName)) {
        unconfirmedStandaloneCreate.value = null;
        if (standaloneWorldbookError.value === pending.detail) {
          standaloneWorldbookError.value = null;
        }
        return { status: 'absent' };
      }
      const fresh = await hostAssetBridge.readFreshStandaloneWorldbook(pending.worldbookName);
      const fingerprintMatched =
        fresh.status === 'loaded' &&
        Boolean(pending.expectedFingerprint) &&
        fresh.worldbookFingerprint === pending.expectedFingerprint;
      const nextDetail = fingerprintMatched
        ? `已核实：独立世界书「${pending.worldbookName}」已存在于宿主且内容指纹一致，请直接点击绑定该书，无需重复创建。`
        : `已核实：宿主已存在同名世界书「${pending.worldbookName}」（内容指纹与预期不同），请核对后直接绑定或更换名称。`;
      unconfirmedStandaloneCreate.value = {
        ...pending,
        detail: nextDetail,
      };
      standaloneWorldbookError.value = nextDetail;
      return { status: 'exists', worldbookName: pending.worldbookName, fingerprintMatched };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { status: 'error', error: msg };
    }
  }

  async function unbindActiveThreadStandaloneWorldbook(): Promise<void> {
    if (!canMutate() || threadReadError.value !== null || blockIfWritingAsset('解除独立世界书绑定')) return;
    invalidatePreFlightGeneration();
    await generationRunner.stopAndWait();
    if (disposed || blockIfWritingAsset('解除独立世界书绑定')) return;
    clearBoundAssetProjection();
    activeThread.value.boundWorldbookName = null;
    activeThread.value.updatedAt = Date.now();
    await enqueueActiveThreadSave(true);
  }

  async function executeStandaloneWorldbookDiffBatch(
    targetItems: readonly StagingDiffItem[],
    options: {
      forceOverwriteConflictIds?: string[];
      skipSnapshotOnFailure?: boolean;
      snapshotLabel?: string;
    } = {},
  ): Promise<StandaloneWorldbookWriteOutcome> {
    const blocked = assetWriteBlockReason('standalone_worldbook');
    if (blocked) return { status: 'error', error: blocked };
    const originThread = activeThread.value;
    const originWbName = originThread.boundWorldbookName?.trim() || '';
    const originStorage = storage;
    const originQueue = persistenceQueue;
    const originRepo = snapshotRepo;

    if (isGenerating.value) {
      return { status: 'error', error: '正在生成回复，请等待生成结束或先停止后再写入独立世界书。' };
    }
    if (isWritingAsset.value) {
      return { status: 'error', error: '正在写入宿主资产或切换存储，请等待完成后重试。' };
    }
    if (!originWbName) {
      return { status: 'error', error: '当前会话尚未绑定独立世界书。' };
    }
    if (targetItems.length === 0) {
      return { status: 'error', error: '没有可写入的待审独立世界书提案。' };
    }

    return trackAssetWrite(async () => {
      const outcome = await writeTx.executeStandaloneWorldbookOps({
        worldbookName: originWbName,
        items: targetItems,
        forceOverwriteConflictIds: options.forceOverwriteConflictIds
          ? new Set(options.forceOverwriteConflictIds)
          : undefined,
        skipSnapshotOnFailure: options.skipSnapshotOnFailure,
        snapshotLabel: options.snapshotLabel ?? `应用 ${targetItems.length} 项独立世界书提案前`,
      });

      const stillViewing = isStillViewingStandaloneOrigin(originThread, originWbName, originStorage);
      if (stillViewing) {
        lastStandaloneWriteOutcome.value = outcome;
      }

      if (outcome.status === 'ok') {
        const appliedSet = new Set(outcome.appliedIds);
        for (const item of originThread.stagingDiff ?? []) {
          if (appliedSet.has(item.id)) {
            item.status = 'applied';
            item.selected = false;
            item.conflictReason = undefined;
            item.updatedAt = Date.now();
          }
        }
        await recheckStagingDiffAgainstStandaloneWorldbook(
          outcome.freshWorldbook,
          originThread,
          originQueue,
          originStorage,
          { allowDuringDispose: true, skipSave: true },
        );
        originThread.updatedAt = Date.now();
        await persistOriginThread(originThread, originStorage, originQueue, true, {
          allowDuringDispose: true,
        });
        if (isStillViewingStandaloneOrigin(originThread, originWbName, originStorage)) {
          standaloneWorldbookAsset.value = outcome.freshWorldbook;
          syncAssetEditorDraftWithStandaloneWorldbook(false);
          await loadStandaloneSnapshotsForWorldbook(originWbName, originThread.id, originRepo);
        }
      } else if (outcome.status === 'conflict') {
        const conflictMap = new Map(outcome.conflicts.map((c) => [c.diffId, c.reason]));
        for (const item of originThread.stagingDiff ?? []) {
          const reason = conflictMap.get(item.id);
          if (reason) {
            item.status = 'conflict';
            item.conflictReason = reason;
            item.updatedAt = Date.now();
          }
        }
        originThread.updatedAt = Date.now();
        await persistOriginThread(originThread, originStorage, originQueue, true, {
          allowDuringDispose: true,
        });
        if (isStillViewingStandaloneOrigin(originThread, originWbName, originStorage)) {
          standaloneWorldbookAsset.value = outcome.freshWorldbook;
        }
      } else if (outcome.status === 'worldbook_missing') {
        if (isStillViewingStandaloneOrigin(originThread, originWbName, originStorage)) {
          standaloneWorldbookAsset.value = {
            worldbookName: originWbName,
            status: 'missing',
            worldbook: null,
            worldbookFingerprint: null,
            loadedAt: Date.now(),
            externalModified: false,
          };
        }
      }

      return outcome;
    });
  }

  async function applySelectedStandaloneWorldbookDiff(
    options: { forceOverwriteConflictIds?: string[]; skipSnapshotOnFailure?: boolean } = {},
  ): Promise<StandaloneWorldbookWriteOutcome> {
    const selectedItems = (activeThread.value.stagingDiff ?? []).filter(
      (item) => item.selected && item.status !== 'applied',
    );
    return executeStandaloneWorldbookDiffBatch(selectedItems, options);
  }

  async function applyManualStandaloneWorldbookOps(
    items: readonly StagingDiffItem[],
    options: {
      forceOverwriteConflictIds?: string[];
      skipSnapshotOnFailure?: boolean;
      snapshotLabel?: string;
    } = {},
  ): Promise<StandaloneWorldbookWriteOutcome> {
    const blocked = assetWriteBlockReason('standalone_worldbook');
    if (blocked) return { status: 'error', error: blocked };
    const originThread = activeThread.value;
    const originWbName = originThread.boundWorldbookName?.trim() || '';
    const originStorage = storage;
    const originQueue = persistenceQueue;
    const originRepo = snapshotRepo;

    if (isGenerating.value) {
      return { status: 'error', error: '正在生成回复，请等待生成结束或先停止后再保存修改。' };
    }
    if (isWritingAsset.value) {
      return { status: 'error', error: '正在写入宿主资产或切换存储，请等待完成后重试。' };
    }
    if (!originWbName) {
      return { status: 'error', error: '当前会话尚未绑定独立世界书。' };
    }

    const normalizedItems = items.map((item) => ({
      ...deepClone(item),
      targetScope: 'standalone_worldbook' as const,
      targetAvatar: undefined,
    }));

    return trackAssetWrite(async () => {
      const outcome = await writeTx.executeStandaloneWorldbookOps({
        worldbookName: originWbName,
        items: normalizedItems,
        forceOverwriteConflictIds: options.forceOverwriteConflictIds
          ? new Set(options.forceOverwriteConflictIds)
          : undefined,
        skipSnapshotOnFailure: options.skipSnapshotOnFailure,
        snapshotLabel: options.snapshotLabel ?? '手动保存独立世界书前',
      });

      if (isStillViewingStandaloneOrigin(originThread, originWbName, originStorage)) {
        lastStandaloneWriteOutcome.value = outcome;
      }

      if (outcome.status === 'ok') {
        await recheckStagingDiffAgainstStandaloneWorldbook(
          outcome.freshWorldbook,
          originThread,
          originQueue,
          originStorage,
          { allowDuringDispose: true, immediate: true },
        );
        if (isStillViewingStandaloneOrigin(originThread, originWbName, originStorage)) {
          standaloneWorldbookAsset.value = outcome.freshWorldbook;
          syncAssetEditorDraftWithStandaloneWorldbook(false);
          await loadStandaloneSnapshotsForWorldbook(originWbName, originThread.id, originRepo);
        }
      } else if (outcome.status === 'conflict') {
        await recheckStagingDiffAgainstStandaloneWorldbook(
          outcome.freshWorldbook,
          originThread,
          originQueue,
          originStorage,
          { allowDuringDispose: true, immediate: true },
        );
        if (isStillViewingStandaloneOrigin(originThread, originWbName, originStorage)) {
          standaloneWorldbookAsset.value = outcome.freshWorldbook;
        }
      } else if (outcome.status === 'worldbook_missing') {
        if (isStillViewingStandaloneOrigin(originThread, originWbName, originStorage)) {
          standaloneWorldbookAsset.value = {
            worldbookName: originWbName,
            status: 'missing',
            worldbook: null,
            worldbookFingerprint: null,
            loadedAt: Date.now(),
            externalModified: false,
          };
        }
      }

      return outcome;
    });
  }

  async function createManualStandaloneWorldbookSnapshot(label?: string): Promise<string | null> {
    const originThread = activeThread.value;
    const originWbName = originThread.boundWorldbookName?.trim() || '';
    const originStorage = storage;
    const originRepo = snapshotRepo;
    if (!originWbName) return null;

    const fresh = await hostAssetBridge.readFreshStandaloneWorldbook(originWbName);
    if (fresh.status !== 'loaded' || !fresh.worldbook) {
      throw new Error(`独立世界书「${originWbName}」不存在，无法创建快照`);
    }
    const res = await originRepo.createStandaloneWorldbookSnapshot(fresh, {
      reason: 'manual',
      label: label?.trim() || '手动快照',
    });
    if (isStillViewingStandaloneOrigin(originThread, originWbName, originStorage)) {
      standaloneWorldbookAsset.value = fresh;
      standaloneWorldbookSnapshotsIndex.value = res.index;
    }
    return res.status === 'created' ? res.snapshot.id : res.existingId;
  }

  async function deleteStandaloneWorldbookRollingSnapshot(snapshotId: string): Promise<void> {
    const originThread = activeThread.value;
    const originWbName = originThread.boundWorldbookName?.trim() || '';
    const originStorage = storage;
    const originRepo = snapshotRepo;
    if (!originWbName) return;

    const nextIdx = await originRepo.deleteStandaloneWorldbookRollingSnapshot(
      originWbName,
      snapshotId,
    );
    if (nextIdx && isStillViewingStandaloneOrigin(originThread, originWbName, originStorage)) {
      standaloneWorldbookSnapshotsIndex.value = nextIdx;
    }
  }

  async function loadStandaloneWorldbookSnapshotDetail(
    snapshotId: string,
  ): Promise<CardSnapshotDocument | null> {
    const wbName = activeThread.value.boundWorldbookName?.trim() || '';
    if (!wbName) return null;
    return snapshotRepo.loadStandaloneWorldbookSnapshotDocument(wbName, snapshotId);
  }

  async function rollbackStandaloneWorldbookToSnapshot(
    snapshotId: string,
    options: { skipSnapshotOnFailure?: boolean } = {},
  ): Promise<StandaloneWorldbookWriteOutcome> {
    const blocked = assetWriteBlockReason('standalone_worldbook');
    if (blocked) return { status: 'error', error: blocked };
    const originThread = activeThread.value;
    const originWbName = originThread.boundWorldbookName?.trim() || '';
    const originStorage = storage;
    const originQueue = persistenceQueue;
    const originRepo = snapshotRepo;

    if (isGenerating.value) {
      return { status: 'error', error: '正在生成回复，请等待生成结束或先停止后再执行回滚。' };
    }
    if (isWritingAsset.value) {
      return { status: 'error', error: '正在写入宿主资产或切换存储，请等待完成后再执行回滚。' };
    }
    if (!originWbName) {
      return { status: 'error', error: '当前会话尚未绑定独立世界书。' };
    }

    return trackAssetWrite(async () => {
      const doc = await originRepo.loadStandaloneWorldbookSnapshotDocument(originWbName, snapshotId);
      if (!doc) {
        return { status: 'error', error: `未找到独立世界书快照文档（${snapshotId}）` };
      }
      const outcome = await writeTx.executeStandaloneWorldbookRollback({
        worldbookName: originWbName,
        snapshotDoc: doc,
        skipSnapshotOnFailure: options.skipSnapshotOnFailure,
      });

      if (isStillViewingStandaloneOrigin(originThread, originWbName, originStorage)) {
        lastStandaloneWriteOutcome.value = outcome;
      }

      if (outcome.status === 'ok') {
        await recheckStagingDiffAgainstStandaloneWorldbook(
          outcome.freshWorldbook,
          originThread,
          originQueue,
          originStorage,
          { allowDuringDispose: true, immediate: true },
        );
        if (isStillViewingStandaloneOrigin(originThread, originWbName, originStorage)) {
          standaloneWorldbookAsset.value = outcome.freshWorldbook;
          syncAssetEditorDraftWithStandaloneWorldbook(true);
          await loadStandaloneSnapshotsForWorldbook(originWbName, originThread.id, originRepo);
        }
      }

      return outcome;
    });
  }

  /**
   * Phase 7B (§3.3): Zero-LLM local conversion from a parsed `worldbook_toolbox` block
   * into an idempotent `worldbook_add` staging proposal.
   */
  function stageLocalWorldbookProposal(params: {
    sourceMessageId: string;
    block: ParsedWorldbookEntryBlock;
  }):
    | { status: 'staged'; item: StagingDiffItem }
    | { status: 'duplicate'; existingId: string; existingStatus: StagingDiffItem['status'] }
    | { status: 'need_worldbook' }
    | { status: 'error'; error: string } {
    if (!canMutate()) {
      return { status: 'error', error: '当前工作台处于只读状态，无法暂存提案。' };
    }
    if (blockIfGenerating('转为世界书提案') || blockIfWritingAsset('转为世界书提案')) {
      return { status: 'error', error: threadActionError.value || '当前正在生成或写入，请稍候。' };
    }
    const prof = threadProfileState.value;
    if (prof.status !== 'ok') {
      return { status: 'error', error: prof.blockReason ?? '当前模式处于只读保护态。' };
    }

    let targetScope: 'character_card' | 'standalone_worldbook';
    let targetAvatar: string | undefined;
    let targetWorldbookName = '';

    if (prof.bindingKind === 'standalone_worldbook') {
      if (
        !standaloneWorldbookAsset.value ||
        standaloneWorldbookAsset.value.status !== 'loaded' ||
        !standaloneWorldbookAsset.value.worldbookName
      ) {
        return { status: 'need_worldbook' };
      }
      targetScope = 'standalone_worldbook';
      targetWorldbookName = standaloneWorldbookAsset.value.worldbookName;
    } else if (prof.bindingKind === 'character_card') {
      if (!boundAsset.value) {
        return { status: 'error', error: '请先绑定目标角色卡后再转为世界书写入提案。' };
      }
      targetScope = 'character_card';
      targetAvatar = boundAsset.value.avatar;
      targetWorldbookName = boundAsset.value.primaryWorldbookName || '';
    } else {
      return { status: 'error', error: '当前纯局外模式不支持直接写入世界书。' };
    }

    const list = ensureStagingDiffArray();
    const fields = deepClone(params.block.fields);
    const comment = (fields.comment || params.block.title || params.block.tagName).trim();
    fields.comment = comment;

    const fingerprint = computeFingerprint(fields);
    const existing = list.find((item) =>
      item.op.kind === 'worldbook_add' &&
      item.targetScope === targetScope && item.targetAvatar === targetAvatar &&
      (item.op.worldbookName ?? '') === targetWorldbookName &&
      ((item.sourceMessageId === params.sourceMessageId && item.localBlockKey === params.block.blockKey) ||
        computeFingerprint(item.op.fields) === fingerprint),
    );
    if (existing) {
      return {
        status: 'duplicate',
        existingId: existing.id,
        existingStatus: existing.status,
      };
    }

    const noteParts: string[] = [];
    if (params.block.warnings.length > 0) {
      noteParts.push(...params.block.warnings);
    }
    if (params.block.rawConfigNote.trim()) {
      noteParts.push(`原【配置建议】：\n${params.block.rawConfigNote.trim()}`);
    }

    const now = Date.now();
    const item: StagingDiffItem = {
      id: generateSafeId('diff'),
      op: {
        kind: 'worldbook_add',
        worldbookName: targetWorldbookName,
        fields,
      },
      targetScope,
      ...(targetAvatar ? { targetAvatar } : {}),
      localBlockKey: params.block.blockKey,
      ...(noteParts.length > 0 ? { reviewNote: noteParts.join('\n') } : {}),
      summary:
        targetScope === 'standalone_worldbook'
          ? `新增独立世界书条目「${comment}」`
          : targetWorldbookName
            ? `新增世界书条目「${comment}」`
            : `新增世界书条目「${comment}」（写入时自动创建主世界书）`,
      selected: true,
      status: 'pending',
      sourceMessageId: params.sourceMessageId,
      createdAt: now,
      updatedAt: now,
    };

    list.push(item);
    activeThread.value.updatedAt = now;
    if (targetScope === 'standalone_worldbook' && standaloneWorldbookAsset.value) {
      void recheckStagingDiffAgainstStandaloneWorldbook(standaloneWorldbookAsset.value);
    } else if (boundAsset.value) {
      void recheckStagingDiffAgainstAsset(boundAsset.value);
    }
    void enqueueActiveThreadSave();
    return { status: 'staged', item };
  }

  function requestQuickFillWorldbookEntry(
    fields: Partial<RawWorldbookEntry> & { content: string },
    title?: string,
  ): void {
    pendingQuickFill.value = {
      target: 'worldbook_new',
      content: fields.content,
      title: title || fields.comment || '',
      worldbookFields: deepClone(fields),
      nonce: Date.now() + Math.random(),
    };
  }

  // --- Phase 7B (§4.2): Read-Only Host Asset Excerpts (Zero binding mutation, static text copy) ---

  async function readCharacterCardReadOnlyForExcerpt(avatar: string) {
    return hostAssetBridge.readFreshCharacter(avatar);
  }

  async function readWorldbookReadOnlyForExcerpt(worldbookName: string) {
    return hostAssetBridge.readFreshWorldbook(worldbookName);
  }

  function attachHostExcerptToThread(
    originThreadId: string,
    params: { title: string; sourceLabel: string; content: string },
  ): { ok: boolean; error?: string } {
    if (disposed || activeThread.value.id !== originThreadId) {
      return { ok: false, error: '当前对话已切换，已取消向旧会话附加摘取素材。' };
    }
    const content = params.content.trim();
    if (!content) {
      return { ok: false, error: '摘取内容为空，未附加。' };
    }
    const cleanTitle = params.title.trim() || '酒馆素材摘录';
    const fileName = `[素材] ${params.sourceLabel} · ${cleanTitle}`;
    const attachment: ReferenceDocAttachment = {
      id: createId('att'),
      fileName,
      fileType: 'txt',
      charCount: content.length,
      content,
      collapsed: false,
    };
    addPendingAttachment(attachment);
    return { ok: true };
  }

  function setAuthoringMode(mode: AuthoringMode): void {
    if (!canMutate() || threadReadError.value !== null || blockIfGenerating('切换写卡模式')) return;
    invalidatePreFlightGeneration();
    activeThread.value.authoringMode = mode;
    activeThread.value.updatedAt = Date.now();
    void enqueueActiveThreadSave();
  }

  async function triggerOrganizeIntoPatch(excerpt?: string): Promise<void> {
    if (blockIfGenerating('整理改卡提案') || blockIfWritingAsset('整理改卡提案')) return;
    if (
      threadProfileState.value.status !== 'ok' ||
      threadProfileState.value.bindingKind !== 'character_card' ||
      threadProfileState.value.effectiveProtocolPolicy !== 'card_full'
    ) {
      threadActionError.value = '当前模式未启用角色卡改卡提案协议。';
      return;
    }
    if (boundAssetBlockReason.value) {
      threadActionError.value = boundAssetBlockReason.value;
      return;
    }
    if (!boundAsset.value) {
      threadActionError.value = '请先绑定目标角色卡后再整理改卡提案。';
      return;
    }
    setAuthoringMode('patch');
    const prompt = excerpt?.trim()
      ? `请基于以下刚讨论的结论，整理为结构化的 <cw_patch> 改卡提案（长文本优先使用 anchor 局部替换）：\n\n${excerpt.trim().slice(0, 1500)}`
      : '请将我们刚才讨论确定的修改方案整理为结构化的 <cw_patch> 改卡提案，以便我审阅后勾选落盘。';
    await sendUserMessage(prompt);
  }

  // --- Staging Diff Actions ---

  function ensureStagingDiffArray(): StagingDiffItem[] {
    if (!Array.isArray(activeThread.value.stagingDiff)) {
      activeThread.value.stagingDiff = [];
    }
    return activeThread.value.stagingDiff;
  }

  function toggleDiffItemSelected(diffId: string): void {
    if (!canMutate() || blockIfGenerating('修改待审提案勾选状态')) return;
    const item = ensureStagingDiffArray().find((d) => d.id === diffId);
    if (!item || item.status === 'applied') return;
    item.selected = !item.selected;
    item.updatedAt = Date.now();
    void enqueueActiveThreadSave();
  }

  function setAllDiffItemsSelected(selected: boolean): void {
    if (!canMutate() || blockIfGenerating('批量修改待审提案勾选状态')) return;
    for (const item of ensureStagingDiffArray()) {
      if (item.status !== 'applied') {
        item.selected = selected;
        item.updatedAt = Date.now();
      }
    }
    void enqueueActiveThreadSave();
  }

  function updateDiffItem(
    diffId: string,
    updater: (item: StagingDiffItem) => StagingDiffItem,
  ): void {
    if (!canMutate() || blockIfWritingAsset('微调待审提案') || blockIfGenerating('微调待审提案')) return;
    const list = ensureStagingDiffArray();
    const idx = list.findIndex((d) => d.id === diffId);
    if (idx < 0) return;
    const op = list[idx].op;
    if (op.kind === 'worldbook_add' && op.pendingBinding) return;
    const updated = updater(deepClone(list[idx]));
    updated.userEdited = true;
    updated.updatedAt = Date.now();
    list.splice(idx, 1, updated);
    if (standaloneWorldbookAsset.value?.status === 'loaded') {
      void recheckStagingDiffAgainstStandaloneWorldbook(standaloneWorldbookAsset.value);
    } else if (boundAsset.value) {
      void recheckStagingDiffAgainstAsset(boundAsset.value);
    }
    void enqueueActiveThreadSave();
  }

  function stageDiffItems(items: readonly StagingDiffItem[]): number {
    if (!canMutate() || blockIfGenerating('推入待审提案')) return 0;
    const kind = threadProfileState.value.bindingKind;
    if (!items.length || (kind !== 'character_card' && kind !== 'standalone_worldbook') ||
        assetWriteBlockReason(kind) || items.some((item) => item.targetScope && item.targetScope !== kind)) return 0;
    const list = ensureStagingDiffArray();
    const isStandalone = kind === 'standalone_worldbook';
    const avatar = isStandalone
      ? undefined
      : (boundAsset.value?.avatar ?? activeThread.value.boundCard?.avatar);
    const now = Date.now();
    for (const raw of items) {
      const cloned = deepClone(raw);
      cloned.id = cloned.id || generateSafeId('diff');
      if (isStandalone) {
        cloned.targetScope = 'standalone_worldbook';
        delete cloned.targetAvatar;
      } else {
        cloned.targetScope = cloned.targetScope ?? 'character_card';
        cloned.targetAvatar = cloned.targetAvatar || avatar;
      }
      cloned.status = cloned.status ?? 'pending';
      cloned.selected = cloned.selected ?? true;
      cloned.createdAt = cloned.createdAt || now;
      cloned.updatedAt = now;
      list.push(cloned);
    }
    if (isStandalone) {
      if (standaloneWorldbookAsset.value?.status === 'loaded') {
        void recheckStagingDiffAgainstStandaloneWorldbook(standaloneWorldbookAsset.value);
      }
    } else if (boundAsset.value) {
      void recheckStagingDiffAgainstAsset(boundAsset.value);
    }
    activeThread.value.updatedAt = now;
    void enqueueActiveThreadSave();
    return items.length;
  }

  function rebaselineDiffItem(diffId: string): void {
    if (!canMutate() || blockIfGenerating('重新核对待审提案基线')) return;
    const existingItem = activeThread.value.stagingDiff?.find((d) => d.id === diffId);
    if (!existingItem) return;

    // Phase 7B: Standalone worldbook rebaseline path (strictly identity-locked)
    if (
      threadProfileState.value.bindingKind === 'standalone_worldbook' &&
      standaloneWorldbookAsset.value?.status === 'loaded' &&
      standaloneWorldbookAsset.value.worldbook
    ) {
      const wbState = standaloneWorldbookAsset.value;
      if (!canRebaselineDiffItemAgainstStandaloneWorldbook(existingItem, wbState.worldbookName)) {
        threadActionError.value =
          '该提案归属的目标独立世界书或作用域与当前绑定不符，禁止通过重新核对基线偷换写入目标。';
        return;
      }
      updateDiffItem(diffId, (item) => {
        const op = item.op;
        if (op.kind === 'worldbook_update') {
          const key = findWorldbookEntryKey(wbState.worldbook!, op.uid);
          if (key) {
            const entry = wbState.worldbook!.entries[key];
            const nextExpected: Record<string, unknown> = {};
            for (const k of Object.keys(op.expectedBefore)) {
              nextExpected[k] = deepClone(entry[k]);
            }
            op.expectedBefore = nextExpected;
          }
        } else if (op.kind === 'worldbook_delete') {
          const key = findWorldbookEntryKey(wbState.worldbook!, op.uid);
          if (key) {
            const entry = wbState.worldbook!.entries[key];
            op.expectedBefore = {
              comment: entry.comment,
              content: entry.content,
              entryFingerprint: computeWorldbookDeleteEntryFingerprint(entry),
            };
          }
        }
        item.status = 'pending';
        item.conflictReason = undefined;
        return item;
      });
      return;
    }

    if (!boundAsset.value) return;
    const asset = boundAsset.value;

    // Stage 7.0 P1-A: Never hijack targetAvatar, targetScope, or worldbookName on rebaseline.
    const identityCheck = canRebaselineDiffItemAgainstCard(existingItem, asset);
    if (!identityCheck.ok) {
      threadActionError.value = identityCheck.reason;
      return;
    }

    updateDiffItem(diffId, (item) => {
      const op = item.op;
      if (op.kind === 'card_field_update') {
        op.expectedBefore = getCardTextField(asset.card, op.field);
        if (op.depthPromptMeta) op.expectedDepthPromptMeta = depthPromptBaseline(asset.card);
      } else if (op.kind === 'greeting_set_main') {
        op.expectedBefore = getCardTextField(asset.card, 'first_mes');
      } else if (op.kind === 'greeting_update' || op.kind === 'greeting_delete') {
        const alts = getCardAlternateGreetings(asset.card);
        if (op.index >= 0 && op.index < alts.length) {
          op.expectedBefore = alts[op.index];
        }
      } else if (op.kind === 'worldbook_add') {
        // Identity already verified to match asset.primaryWorldbookName; do not alter worldbookName.
      } else if (op.kind === 'worldbook_update') {
        if (asset.worldbook) {
          const key = findWorldbookEntryKey(asset.worldbook, op.uid);
          if (key) {
            const entry = asset.worldbook.entries[key];
            const nextExpected: Record<string, unknown> = {};
            for (const k of Object.keys(op.expectedBefore)) {
              nextExpected[k] = deepClone(entry[k]);
            }
            op.expectedBefore = nextExpected;
          }
        }
      } else if (op.kind === 'worldbook_delete') {
        if (asset.worldbook) {
          const key = findWorldbookEntryKey(asset.worldbook, op.uid);
          if (key) {
            const entry = asset.worldbook.entries[key];
            op.expectedBefore = {
              comment: entry.comment,
              content: entry.content,
              entryFingerprint: computeWorldbookDeleteEntryFingerprint(entry),
            };
          }
        }
      } else if (op.kind === 'regex_update') {
        const rx = getCardScopedRegexes(asset.card).find((r) => r.id === op.id);
        if (rx) {
          const nextExpected: Record<string, unknown> = {};
          for (const k of Object.keys(op.expectedBefore)) {
            nextExpected[k] = deepClone(rx[k]);
          }
          op.expectedBefore = nextExpected;
        }
      } else if (op.kind === 'regex_delete') {
        const rx = getCardScopedRegexes(asset.card).find((r) => r.id === op.id);
        if (rx) {
          op.expectedBefore = { scriptName: rx.scriptName, findRegex: rx.findRegex };
        }
      } else if (op.kind === 'card_script_update') {
        const sc = normalizeCardScriptsReadOnly(asset.card).scripts.find((s) => s.id === op.id);
        if (sc) {
          const nextExpected: typeof op.expectedBefore = {};
          if (op.expectedBefore.name !== undefined) nextExpected.name = sc.name;
          if (op.expectedBefore.enabled !== undefined) nextExpected.enabled = sc.enabled;
          if (op.expectedBefore.info !== undefined) nextExpected.info = sc.info ?? '';
          if (op.expectedBefore.content !== undefined) nextExpected.content = sc.content;
          op.expectedBefore = nextExpected;
        }
      } else if (op.kind === 'card_script_delete') {
        const sc = normalizeCardScriptsReadOnly(asset.card).scripts.find((s) => s.id === op.id);
        if (sc) {
          const nextExpected: typeof op.expectedBefore = {};
          if (op.expectedBefore.name !== undefined) nextExpected.name = sc.name;
          if (op.expectedBefore.content !== undefined) nextExpected.content = sc.content;
          op.expectedBefore = nextExpected;
        }
      } else if (op.kind === 'card_script_reorder') {
        const editable = extractEditableTavernHelperState(asset.card);
        op.expectedBeforeIds = getTopLevelScriptIds(editable.rawTree);
      } else if (op.kind === 'card_variables_patch') {
        const editable = extractEditableTavernHelperState(asset.card);
        const nextExpected: Record<string, unknown> = {};
        for (const k of Object.keys(op.expectedBefore)) {
          nextExpected[k] = deepClone(editable.variables[k]);
        }
        op.expectedBefore = nextExpected;
      }
      item.status = 'pending';
      item.conflictReason = undefined;
      return item;
    });
  }

  function removeDiffItem(diffId: string): void {
    if (!canMutate() || blockIfWritingAsset('移除待审提案') || blockIfGenerating('移除待审提案')) return;
    const list = ensureStagingDiffArray();
    const idx = list.findIndex((d) => d.id === diffId);
    if (idx < 0) return;
    list.splice(idx, 1);
    void enqueueActiveThreadSave();
  }

  function clearStagingDiff(onlyApplied = false): void {
    if (!canMutate() || blockIfWritingAsset('清空待审提案队列') || blockIfGenerating('清空待审提案队列')) return;
    const list = ensureStagingDiffArray();
    activeThread.value.stagingDiff = onlyApplied
      ? list.filter((item) => item.status !== 'applied')
      : [];
    lastWriteOutcome.value = null;
    void enqueueActiveThreadSave();
  }

  async function executeStagingDiffBatch(
    targetItems: readonly StagingDiffItem[],
    options: {
      forceOverwriteConflictIds?: string[];
      skipSnapshotOnFailure?: boolean;
      snapshotLabel?: string;
    } = {},
  ): Promise<AssetWriteOutcome> {
    const blocked = assetWriteBlockReason('character_card');
    if (blocked) return { status: 'error', error: blocked };
    const originThread = activeThread.value;
    const originAvatar = originThread.boundCard?.avatar;
    const originStorage = storage;
    const originQueue = persistenceQueue;
    const originRepo = snapshotRepo;

    if (isGenerating.value) {
      return { status: 'error', error: '正在生成回复，请等待生成结束或先停止后再应用待审提案。' };
    }
    if (isWritingAsset.value) {
      return { status: 'error', error: '正在写入宿主资产或切换存储，请等待完成后再应用待审提案。' };
    }

    if (!originAvatar) {
      return { status: 'error', error: '当前会话未绑定角色卡' };
    }

    if (!Array.isArray(originThread.stagingDiff)) {
      originThread.stagingDiff = [];
    }
    if (targetItems.length === 0) {
      return { status: 'error', error: '请先勾选至少一条待审提案' };
    }

    return trackAssetWrite(async () => {
      const outcome = await writeTx.executeOps({
        avatar: originAvatar,
        items: targetItems,
        forceOverwriteConflictIds: options.forceOverwriteConflictIds
          ? new Set(options.forceOverwriteConflictIds)
          : undefined,
        unlockedScriptIds: getUnlockedScriptIdSetForAvatar(originAvatar),
        skipSnapshotOnFailure: options.skipSnapshotOnFailure,
        snapshotLabel: options.snapshotLabel ?? `应用 ${targetItems.length} 项 Diff 提案前`,
      });

      const stillViewing = isStillViewingOrigin(originThread, originAvatar, originStorage);
      if (stillViewing) {
        lastWriteOutcome.value = outcome;
      }

      if (outcome.status === 'ok') {
        const appliedSet = new Set(outcome.appliedIds);
        for (const item of originThread.stagingDiff!) {
          if (appliedSet.has(item.id)) {
            if (outcome.createdWorldbookName && item.op.kind === 'worldbook_add' && item.op.worldbookName === '') {
              adoptCreatedBook(originThread, item, outcome.freshAsset);
            }
            item.status = 'applied';
            item.selected = false;
            item.conflictReason = undefined;
            item.updatedAt = Date.now();
          }
        }
        const updatedDisplayName = getCardTextField(outcome.freshAsset.card, 'name').trim();
        if (updatedDisplayName && originThread.boundCard && originThread.boundCard.displayName !== updatedDisplayName) {
          originThread.boundCard = {
            ...originThread.boundCard,
            displayName: updatedDisplayName,
          };
        }
        originThread.updatedAt = Date.now();
        await recheckStagingDiffAgainstAsset(
          outcome.freshAsset,
          originThread,
          originQueue,
          originStorage,
          { skipSave: true },
        );
        await persistOriginThread(originThread, originStorage, originQueue, true, {
          allowDuringDispose: true,
        });

        if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
          boundAsset.value = outcome.freshAsset;
          syncAssetEditorDraftWithBoundAsset(false);
          await loadSnapshotsForAvatar(originAvatar, originThread.id, originRepo);
          if (outcome.freshAsset.primaryWorldbookStatus === 'loaded') {
            void refreshHostWorldbookNames();
          }
          if (
            getCardScopedRegexes(outcome.freshAsset.card).length > 0 &&
            !hostAssetBridge.isCardRegexAuthorized(originAvatar)
          ) {
            pendingRegexAuthAvatar.value = originAvatar;
          }
          if (outcome.tavernHelperChanged) {
            maybeNotifyActiveCharTavernHelperChanged(originAvatar, 'write');
          }
        }
      } else if (outcome.status === 'conflict') {
        const conflictMap = new Map(outcome.conflicts.map((c) => [c.diffId, c]));
        for (const item of originThread.stagingDiff!) {
          const conflict = conflictMap.get(item.id);
          if (conflict?.pendingBinding && item.op.kind === 'worldbook_add') {
            item.op.pendingBinding = conflict.pendingBinding;
          }
          const reason = conflict?.reason;
          if (reason) {
            item.status = 'conflict';
            item.conflictReason = reason;
            item.updatedAt = Date.now();
          }
        }
        originThread.updatedAt = Date.now();
        await persistOriginThread(originThread, originStorage, originQueue, true, {
          allowDuringDispose: true,
        });

        if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
          boundAsset.value = outcome.freshAsset;
        }
      } else if (outcome.status === 'partial_failure') {
        const appliedSet = new Set(outcome.appliedIds);
        for (const item of originThread.stagingDiff!) {
          if (appliedSet.has(item.id)) {
            item.status = 'applied';
            item.selected = false;
            item.conflictReason = undefined;
            item.updatedAt = Date.now();
          }
        }
        originThread.updatedAt = Date.now();
        await persistOriginThread(originThread, originStorage, originQueue, true, {
          allowDuringDispose: true,
        });

        if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
          if (outcome.freshAsset) {
            boundAsset.value = outcome.freshAsset;
            syncAssetEditorDraftWithBoundAsset(false);
          }
          await loadSnapshotsForAvatar(originAvatar, originThread.id, originRepo);
        }
      } else if (outcome.status === 'card_missing') {
        if (originThread.boundCard) {
          originThread.boundCard = { ...originThread.boundCard, missing: true };
          originThread.updatedAt = Date.now();
          await persistOriginThread(originThread, originStorage, originQueue, true, {
            allowDuringDispose: true,
          });
        }
        if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
          handleHostCharacterDeleted(originAvatar);
        }
      }

      return outcome;
    });
  }

  async function applySelectedStagingDiff(
    options: { forceOverwriteConflictIds?: string[]; skipSnapshotOnFailure?: boolean } = {},
  ): Promise<AssetWriteOutcome> {
    const selectedItems = (activeThread.value.stagingDiff ?? []).filter(
      (item) => item.selected && item.status !== 'applied',
    );
    return executeStagingDiffBatch(selectedItems, options);
  }

  /**
   * Phase 5A (§3.1 item 4): One-click "⚡ 写入酒馆" right from a chat message bubble.
   * Reuses the exact same bidirectional mutex, fresh-read conflict guard, and pre-write snapshot transaction.
   */
  async function applyDiffItemsByMessageId(
    messageId: string,
    options: { forceOverwriteConflictIds?: string[]; skipSnapshotOnFailure?: boolean } = {},
  ): Promise<AssetWriteOutcome | StandaloneWorldbookWriteOutcome> {
    const matching = (activeThread.value.stagingDiff ?? []).filter(
      (item) => item.sourceMessageId === messageId && item.status !== 'applied',
    );
    if (matching.length === 0) {
      return { status: 'error', error: '该消息关联的提案均已应用或已移除' };
    }
    if (threadProfileState.value.bindingKind === 'standalone_worldbook') {
      return executeStandaloneWorldbookDiffBatch(matching, {
        ...options,
        snapshotLabel: `气泡一键写入独立世界书 ${matching.length} 项提案前`,
      });
    }
    return executeStagingDiffBatch(matching, {
      ...options,
      snapshotLabel: `气泡一键写入 ${matching.length} 项提案前`,
    });
  }

  /**
   * Executes manual asset edits from `AssetsWorkspacePane` through the exact same
   * op-level conflict checking, pre-write snapshot, and lossless merge transaction.
   */
  async function applyManualAssetOps(
    items: readonly StagingDiffItem[],
    options: {
      forceOverwriteConflictIds?: string[];
      skipSnapshotOnFailure?: boolean;
      snapshotLabel?: string;
    } = {},
  ): Promise<AssetWriteOutcome> {
    const blocked = assetWriteBlockReason('character_card');
    if (blocked) return { status: 'error', error: blocked };
    const originThread = activeThread.value;
    const originAvatar = originThread.boundCard?.avatar;
    const originStorage = storage;
    const originQueue = persistenceQueue;
    const originRepo = snapshotRepo;

    if (isGenerating.value) {
      return { status: 'error', error: '正在生成回复，请等待生成结束或先停止后再保存修改。' };
    }
    if (isWritingAsset.value) {
      return { status: 'error', error: '正在写入宿主资产或切换存储，请等待完成后再保存修改。' };
    }

    if (!originAvatar) {
      return { status: 'error', error: '当前会话未绑定角色卡' };
    }

    return trackAssetWrite(async () => {
      const outcome = await writeTx.executeOps({
        avatar: originAvatar,
        items,
        forceOverwriteConflictIds: options.forceOverwriteConflictIds
          ? new Set(options.forceOverwriteConflictIds)
          : undefined,
        unlockedScriptIds: getUnlockedScriptIdSetForAvatar(originAvatar),
        skipSnapshotOnFailure: options.skipSnapshotOnFailure,
        snapshotLabel: options.snapshotLabel ?? '手动编辑保存前',
      });

      const stillViewing = isStillViewingOrigin(originThread, originAvatar, originStorage);
      if (stillViewing) {
        lastWriteOutcome.value = outcome;
      }

      if (outcome.status === 'ok') {
        const updatedDisplayName = getCardTextField(outcome.freshAsset.card, 'name').trim();
        if (updatedDisplayName && originThread.boundCard && originThread.boundCard.displayName !== updatedDisplayName) {
          originThread.boundCard = {
            ...originThread.boundCard,
            displayName: updatedDisplayName,
          };
          originThread.updatedAt = Date.now();
          await persistOriginThread(originThread, originStorage, originQueue, true, {
            allowDuringDispose: true,
          });
        }
        await recheckStagingDiffAgainstAsset(
          outcome.freshAsset,
          originThread,
          originQueue,
          originStorage,
          { allowDuringDispose: true, immediate: true },
        );
        if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
          boundAsset.value = outcome.freshAsset;
          syncAssetEditorDraftWithBoundAsset(false);
          await loadSnapshotsForAvatar(originAvatar, originThread.id, originRepo);
          if (
            getCardScopedRegexes(outcome.freshAsset.card).length > 0 &&
            !hostAssetBridge.isCardRegexAuthorized(originAvatar)
          ) {
            pendingRegexAuthAvatar.value = originAvatar;
          }
          if (outcome.tavernHelperChanged) {
            maybeNotifyActiveCharTavernHelperChanged(originAvatar, 'write');
          }
        }
      } else if (outcome.status === 'conflict') {
        await recheckStagingDiffAgainstAsset(
          outcome.freshAsset,
          originThread,
          originQueue,
          originStorage,
          { allowDuringDispose: true, immediate: true },
        );
        if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
          boundAsset.value = outcome.freshAsset;
        }
      } else if (outcome.status === 'partial_failure') {
        if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
          if (outcome.freshAsset) {
            boundAsset.value = outcome.freshAsset;
            syncAssetEditorDraftWithBoundAsset(false);
          }
          await loadSnapshotsForAvatar(originAvatar, originThread.id, originRepo);
        }
      } else if (outcome.status === 'card_missing') {
        if (originThread.boundCard) {
          originThread.boundCard = { ...originThread.boundCard, missing: true };
          originThread.updatedAt = Date.now();
          await persistOriginThread(originThread, originStorage, originQueue, true, {
            allowDuringDispose: true,
          });
        }
        if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
          handleHostCharacterDeleted(originAvatar);
        }
      }

      return outcome;
    });
  }

  async function bindOrCreatePrimaryWorldbook(
    params: Omit<BindWorldbookParams, 'avatar'>,
  ): Promise<AssetWriteOutcome> {
    const blocked = assetWriteBlockReason('character_card');
    if (blocked) return { status: 'error', error: blocked };
    const originThread = activeThread.value;
    const originAvatar = originThread.boundCard?.avatar;
    const originStorage = storage;
    const originQueue = persistenceQueue;
    const originRepo = snapshotRepo;

    if (isGenerating.value) {
      return { status: 'error', error: '正在生成回复，请等待生成结束或先停止后再绑定主世界书。' };
    }
    if (isWritingAsset.value) {
      return { status: 'error', error: '正在写入宿主资产或切换存储，请等待完成后再绑定主世界书。' };
    }

    if (!originAvatar) {
      return { status: 'error', error: '当前会话未绑定角色卡' };
    }

    return trackAssetWrite(async () => {
      const outcome = await writeTx.bindOrCreatePrimaryWorldbook({
        ...params,
        avatar: originAvatar,
      });

      if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
        lastWriteOutcome.value = outcome;
      }

      if (outcome.status === 'ok') {
        await recheckStagingDiffAgainstAsset(
          outcome.freshAsset,
          originThread,
          originQueue,
          originStorage,
          { allowDuringDispose: true, immediate: true },
        );
        if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
          boundAsset.value = outcome.freshAsset;
          syncAssetEditorDraftWithBoundAsset(false);
          await loadSnapshotsForAvatar(originAvatar, originThread.id, originRepo);
          await refreshHostWorldbookNames();
        }
      } else if (outcome.status === 'card_missing') {
        if (originThread.boundCard) {
          originThread.boundCard = { ...originThread.boundCard, missing: true };
          originThread.updatedAt = Date.now();
          await persistOriginThread(originThread, originStorage, originQueue, true, {
            allowDuringDispose: true,
          });
        }
        if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
          handleHostCharacterDeleted(originAvatar);
        }
      }
      return outcome;
    });
  }

  async function importEmbeddedCharacterBookAsPrimary(
    customName?: string,
  ): Promise<AssetWriteOutcome> {
    if (!boundAsset.value) {
      return { status: 'error', error: '未加载绑定角色卡' };
    }
    const embedded = boundAsset.value.card.data?.character_book;
    if (!embedded || typeof embedded !== 'object') {
      return { status: 'error', error: '当前角色卡不含内嵌世界书（character_book）' };
    }
    const converted: RawWorldbookData = hostAssetBridge.convertEmbeddedCharacterBook(embedded);
    const charName = getCardTextField(boundAsset.value.card, 'name') || boundAsset.value.avatar;
    const explicitCustom = customName?.trim() ?? '';
    const baseName =
      explicitCustom ||
      (typeof embedded.name === 'string' && embedded.name.trim() ? embedded.name.trim() : `${charName}_WB`);

    return bindOrCreatePrimaryWorldbook({
      mode: 'create_new',
      worldbookName: baseName,
      initialData: converted,
      autoSanitizeWorldbookName: !explicitCustom,
    });
  }

  // --- Snapshots, Rollback, Save as Copy & Regex Auth ---

  async function createManualSnapshot(label?: string): Promise<string | null> {
    const originThread = activeThread.value;
    const originAvatar = boundAsset.value?.avatar;
    const originStorage = storage;
    const originRepo = snapshotRepo;
    if (!originAvatar) return null;

    const fresh = await hostAssetBridge.readFreshBoundAsset(originAvatar);
    if (fresh.status !== 'ok') {
      throw new Error('目标角色卡不存在，无法创建快照');
    }
    const res = await originRepo.createSnapshot(fresh.asset, {
      reason: 'manual',
      label: label?.trim() || '手动快照',
    });
    if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
      boundAsset.value = fresh.asset;
      cardSnapshotsIndex.value = res.index;
    }
    return res.status === 'created' ? res.snapshot.id : res.existingId;
  }

  async function deleteRollingSnapshot(snapshotId: string): Promise<void> {
    const originThread = activeThread.value;
    const originAvatar = originThread.boundCard?.avatar;
    const originStorage = storage;
    const originRepo = snapshotRepo;
    if (!originAvatar) return;

    const nextIdx = await originRepo.deleteRollingSnapshot(originAvatar, snapshotId);
    if (nextIdx && isStillViewingOrigin(originThread, originAvatar, originStorage)) {
      cardSnapshotsIndex.value = nextIdx;
    }
  }

  async function loadSnapshotDetail(snapshotId: string): Promise<CardSnapshotDocument | null> {
    const avatar = activeThread.value.boundCard?.avatar;
    if (!avatar) return null;
    return snapshotRepo.loadSnapshotDocument(avatar, snapshotId);
  }

  async function rollbackToSnapshot(
    snapshotId: string,
    options: { skipSnapshotOnFailure?: boolean } = {},
  ): Promise<AssetWriteOutcome> {
    const blocked = assetWriteBlockReason('character_card');
    if (blocked) return { status: 'error', error: blocked };
    const originThread = activeThread.value;
    const originAvatar = originThread.boundCard?.avatar;
    const originStorage = storage;
    const originQueue = persistenceQueue;
    const originRepo = snapshotRepo;

    if (isGenerating.value) {
      return { status: 'error', error: '正在生成回复，请等待生成结束或先停止后再执行回滚。' };
    }
    if (isWritingAsset.value) {
      return { status: 'error', error: '正在写入宿主资产或切换存储，请等待完成后再执行回滚。' };
    }

    if (!originAvatar) {
      return { status: 'error', error: '当前会话未绑定角色卡' };
    }

    return trackAssetWrite(async () => {
      const doc = await originRepo.loadSnapshotDocument(originAvatar, snapshotId);
      if (!doc) {
        return { status: 'error', error: `未找到目标快照文档（${snapshotId}）` };
      }

      const outcome = await writeTx.executeRollback({
        avatar: originAvatar,
        snapshotDoc: doc,
        skipSnapshotOnFailure: options.skipSnapshotOnFailure,
      });

      if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
        lastWriteOutcome.value = outcome;
      }

      if (outcome.status === 'ok') {
        const rolledBackName = getCardTextField(outcome.freshAsset.card, 'name').trim();
        if (rolledBackName && originThread.boundCard && originThread.boundCard.displayName !== rolledBackName) {
          originThread.boundCard = {
            ...originThread.boundCard,
            displayName: rolledBackName,
          };
          originThread.updatedAt = Date.now();
          await persistOriginThread(originThread, originStorage, originQueue, true, {
            allowDuringDispose: true,
          });
        }
        await recheckStagingDiffAgainstAsset(
          outcome.freshAsset,
          originThread,
          originQueue,
          originStorage,
          { allowDuringDispose: true, immediate: true },
        );
        if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
          boundAsset.value = outcome.freshAsset;
          syncAssetEditorDraftWithBoundAsset(true);
          await loadSnapshotsForAvatar(originAvatar, originThread.id, originRepo);
          if (outcome.tavernHelperChanged) {
            maybeNotifyActiveCharTavernHelperChanged(originAvatar, 'rollback');
          }
        }
      } else if (outcome.status === 'partial_failure') {
        if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
          if (outcome.freshAsset) {
            boundAsset.value = outcome.freshAsset;
            syncAssetEditorDraftWithBoundAsset(true);
          }
          await loadSnapshotsForAvatar(originAvatar, originThread.id, originRepo);
        }
      } else if (outcome.status === 'card_missing') {
        if (originThread.boundCard) {
          originThread.boundCard = { ...originThread.boundCard, missing: true };
          originThread.updatedAt = Date.now();
          await persistOriginThread(originThread, originStorage, originQueue, true, {
            allowDuringDispose: true,
          });
        }
        if (isStillViewingOrigin(originThread, originAvatar, originStorage)) {
          handleHostCharacterDeleted(originAvatar);
        }
      }

      return outcome;
    });
  }

  async function saveAsNewCardCopy(params: {
    newName: string;
    snapshotId?: string;
    switchThreadToCopy?: boolean;
    worldbookBaseName?: string;
  }): Promise<SaveAsNewCardCopyOutcome> {
    const blocked = assetWriteBlockReason('character_card');
    if (blocked) return { ok: false, error: blocked };
    const originThread = activeThread.value;
    const sourceAvatar = originThread.boundCard?.avatar;
    const originStorage = storage;
    const originQueue = persistenceQueue;
    const originRepo = snapshotRepo;

    if (isGenerating.value) {
      return { ok: false, error: '正在生成回复，请等待生成结束或先停止后再另存为新卡副本。' };
    }
    if (isWritingAsset.value) {
      return { ok: false, error: '正在写入宿主资产或切换存储，请等待完成后再另存为新卡副本。' };
    }

    if (!sourceAvatar) {
      return { ok: false, error: '当前会话未绑定角色卡' };
    }

    return trackAssetWrite(async () => {
      if (params.switchThreadToCopy) {
        await generationRunner.stopAndWait();
        if (disposed) {
          return { ok: false, error: '工作台已关闭，已中止另存副本' };
        }
      }

      let sourceCard;
      let sourceWorldbook: RawWorldbookData | null = null;

      if (params.snapshotId) {
        const doc = await originRepo.loadSnapshotDocument(sourceAvatar, params.snapshotId);
        if (!doc || !doc.card || doc.targetScope === 'standalone_worldbook') {
          return { ok: false, error: `未找到角色卡快照（${params.snapshotId}）` };
        }
        sourceCard = doc.card;
        sourceWorldbook = doc.worldbook;
      } else {
        const fresh = await hostAssetBridge.readFreshBoundAsset(sourceAvatar);
        if (fresh.status !== 'ok') {
          return { ok: false, error: '原角色卡已不存在，请从历史快照列表中选择一份快照另存为新卡副本' };
        }
        sourceCard = fresh.asset.card;
        sourceWorldbook = fresh.asset.worldbook;
      }

      const outcome = await writeTx.saveAsNewCardCopy({
        sourceAvatar,
        newName: params.newName,
        sourceCard,
        sourceWorldbook,
        worldbookBaseName: params.worldbookBaseName,
      });

      if (outcome.ok) {
        if (params.switchThreadToCopy) {
          const nextDisplayName = params.newName.trim() || outcome.newAvatar;
          backfillPendingDiffTargetAvatar(
            originThread.stagingDiff,
            originThread.boundCard?.avatar,
          );
          originThread.boundCard = {
            avatar: outcome.newAvatar,
            displayName: nextDisplayName,
          };
          if (originThread.title === '新写卡对话') {
            originThread.title = `${nextDisplayName} 写卡`;
          }
          originThread.updatedAt = Date.now();
          await persistOriginThread(originThread, originStorage, originQueue, true, {
            allowDuringDispose: true,
          });
        }

        if (!disposed && storage === originStorage && activeThread.value === originThread) {
          if (outcome.hasCardRegex) {
            pendingRegexAuthAvatar.value = outcome.newAvatar;
          }
          if (params.switchThreadToCopy) {
            clearBoundAssetProjection();
            assetLoading.value = true;
            await loadBoundAssetForActiveThread({ ensureBaseline: true });
          }
        }
      }

      return outcome;
    });
  }

  function authorizeCardRegex(avatar?: string): boolean {
    if (assetWriteBlockReason('character_card')) return false;
    const targetAvatar = avatar ?? pendingRegexAuthAvatar.value ?? boundAsset.value?.avatar;
    if (!targetAvatar) return false;
    const ok = hostAssetBridge.authorizeCardRegex(targetAvatar);
    if (ok && pendingRegexAuthAvatar.value === targetAvatar) {
      pendingRegexAuthAvatar.value = null;
    }
    return ok;
  }

  function dismissPendingRegexAuth(): void {
    pendingRegexAuthAvatar.value = null;
  }

  function setHasUnsavedAssetDrafts(dirty: boolean): void {
    hasUnsavedAssetDrafts.value = dirty;
  }

  function clearLastWriteOutcome(): void {
    lastWriteOutcome.value = null;
  }

  function requestQuickFill(
    target: 'description' | 'greeting_new' | 'worldbook_new',
    content: string,
    title?: string,
  ): void {
    pendingQuickFill.value = {
      target,
      content,
      title,
      nonce: Date.now() + Math.random(),
    };
  }

  function consumeQuickFill(): QuickFillRequest | null {
    const current = pendingQuickFill.value;
    pendingQuickFill.value = null;
    return current;
  }

  // --- Threads & Bound Generation ---

  function createBoundTargetForThread(
    boundThread: ThreadDocument = activeThread.value,
    boundStorage: WorkbenchStorageProvider = storage,
    boundQueue: PersistenceQueue = persistenceQueue,
  ): BoundGenerationTarget {
    let boundIndexCache = snapshotThreadsIndex();

    return {
      thread: boundThread,
      storage: boundStorage,
      persistenceQueue: boundQueue,
      buildBoundIndexSnapshot(settledThread: ThreadDocument): ThreadsIndexDocument {
        // Update originating storage's index summary without altering activeThreadId if view moved on.
        const baseIndex = boundStorage === storage ? snapshotThreadsIndex() : boundIndexCache;
        const updated = upsertSummaryInIndex(baseIndex, settledThread);
        boundIndexCache = updated;
        if (boundStorage === storage) {
          threadsIndex.threads = updated.threads.map((t) => ({ ...t }));
        }
        return updated;
      },
    };
  }

  function buildProtocolContinuationConfig(
    turnRootUserMessageId: string,
    lockedOverrides?: {
      boundAsset?: BoundAssetState | null;
      authoringMode?: AuthoringMode;
      compatLevel?: CompatLevel;
      cardName?: string;
      profileState?: ThreadProfileResolution;
      envelopeOptions?: ResponseEnvelopeOptions;
      standaloneWorldbookName?: string | null;
      standaloneWorldbook?: StandaloneWorldbookState | null;
      /** Phase 7C: Live single-turn images locked for all `<cw_read>` hops of this turn */
      lockedTurnImages?: readonly EphemeralTurnImage[];
    },
  ): ProtocolContinuationConfig {
    const asset = lockedOverrides && 'boundAsset' in lockedOverrides ? lockedOverrides.boundAsset ?? null : boundAsset.value;
    const lockedAsset = asset ? deepClone(asset) : null;
    const lockedMode = lockedOverrides?.authoringMode ?? authoringMode.value;
    const lockedProfileState = lockedOverrides?.profileState ?? threadProfileState.value;
    const lockedProfile = lockedProfileState.profile ? cloneTaskProfile(lockedProfileState.profile) : null;
    const lockedEnvelopeOptions = lockedOverrides?.envelopeOptions
      ? {
          ...lockedOverrides.envelopeOptions,
          ...(lockedOverrides.envelopeOptions.outerContentTags
            ? { outerContentTags: [...lockedOverrides.envelopeOptions.outerContentTags] }
            : {}),
        }
      : getHostEnvelopeOptions(lockedProfile);
    const lockedStandaloneWbName =
      lockedOverrides && 'standaloneWorldbookName' in lockedOverrides
        ? lockedOverrides.standaloneWorldbookName ?? null
        : activeThread.value.boundWorldbookName ?? null;
    const lockedStandaloneWbRaw =
      lockedOverrides && 'standaloneWorldbook' in lockedOverrides
        ? lockedOverrides.standaloneWorldbook ?? null
        : standaloneWorldbookAsset.value;
    const lockedStandaloneWb = lockedStandaloneWbRaw ? deepClone(lockedStandaloneWbRaw) : null;
    const lockedInheritGlobal = lockedProfileState.inheritGlobalCardContext;
    const lockedNeutralCharScope = !lockedProfileState.passBoundCardNameToHostBridges;
    const lockedBudget = { ...contextBudget.value };
    const lockedRetainTurns = lockedBudget.unlimitedPassThrough
      ? null
      : lockedBudget.retainRecentReadTurns;
    const lockedCatalog =
      lockedProfileState.bindingKind === 'character_card' && lockedAsset
        ? buildResidentCardCatalog(lockedAsset, {
            maxChars: lockedBudget.catalogMaxChars,
            mvuSummaryMaxChars: lockedBudget.mvuSummaryMaxChars,
            unlimited: lockedBudget.unlimitedPassThrough,
          }).text
        : lockedProfileState.bindingKind === 'standalone_worldbook' &&
            lockedStandaloneWb?.status === 'loaded'
          ? buildResidentStandaloneWorldbookCatalog(lockedStandaloneWb, {
              maxChars: lockedBudget.catalogMaxChars,
              unlimited: lockedBudget.unlimitedPassThrough,
            }).text
          : undefined;
    const lockedGuide = !lockedProfileState.protocolEnabled
      ? undefined
      : lockedProfileState.effectiveProtocolPolicy === 'card_full' && lockedAsset
        ? getBuiltInProtocolGuide(lockedMode)
        : lockedProfileState.effectiveProtocolPolicy === 'worldbook_only' &&
            lockedStandaloneWb?.status === 'loaded'
          ? getStandaloneWorldbookProtocolGuide(lockedMode)
          : getUnboundManualProtocolGuide();
    const lockedConfirmed = lockedInheritGlobal ? (confirmedScratchpadText.value || undefined) : undefined;
    const lockedBlueprint = lockedInheritGlobal && activeBlueprint.value ? { ...activeBlueprint.value } : null;
    const lockedManualOverrides = config.manualOverrides ? { ...config.manualOverrides } : null;
    const lockedPresetSnap = presetSnapshot.value;
    const lockedLens = activeLensProfile.value
      ? {
          presetName: activeLensProfile.value.presetName,
          selectedPromptIds: [...activeLensProfile.value.selectedPromptIds],
          updatedAt: activeLensProfile.value.updatedAt,
        }
      : null;
    const lockedPacks = lockedInheritGlobal
      ? config.promptPacks.map((p) => ({
          ...p,
          quickPrompts: p.quickPrompts.map((q) => ({ ...q })),
        }))
      : [];
    const lockedCompatLevel = lockedOverrides?.compatLevel ?? activeCompatLevel.value;
    const lockedCardName = lockedNeutralCharScope
      ? ''
      : (lockedOverrides?.cardName ?? getBoundCardDisplayName());
    const lockedTokenInfo = effectiveMaxTokensInfo.value;
    const lockedTurnImages = lockedOverrides?.lockedTurnImages?.length
      ? cloneEphemeralImages(lockedOverrides.lockedTurnImages)
      : [];

    return {
      boundAsset: lockedProfileState.bindingKind === 'character_card' ? lockedAsset : null,
      authoringMode: lockedMode,
      turnRootUserMessageId,
      maxReadChars: lockedBudget.readMaxChars,
      unlimitedRead: lockedBudget.unlimitedPassThrough,
      manualOverrides: lockedManualOverrides,
      envelopeOptions: lockedEnvelopeOptions,
      profileId: lockedProfileState.effectiveProfileId,
      standaloneWorldbookName: lockedStandaloneWbName,
      standaloneWorldbook:
        lockedProfileState.bindingKind === 'standalone_worldbook' ? lockedStandaloneWb : null,
      protocolEnabled: lockedProfileState.protocolEnabled,
      allowedReadTargets: lockedProfileState.allowedReadTargets,
      canStageCardPatches: lockedProfileState.canStageCardPatches,
      canStageWorldbookPatches: lockedProfileState.canStageWorldbookPatches,
      getUnlockedScriptIds: () =>
        lockedAsset ? getUnlockedScriptIdSetForAvatar(lockedAsset.avatar) : new Set<string>(),
      buildHopPrompts: async (historyBeforePlaceholder, activeReadChainRootId) => {
        const hopAnchorToken =
          lockedTurnImages.length > 0 ? createImageAnchorToken() : undefined;
        const hopImageAnchor: ActiveTurnImageAnchorSpec | null =
          lockedTurnImages.length > 0 && hopAnchorToken
            ? {
                targetUserMessageId: turnRootUserMessageId,
                anchorToken: hopAnchorToken,
                imagesMeta: lockedTurnImages.map((img) => ({ ...img.meta })),
                estimatedImageTokens: sumImageEstimatedTokens(lockedTurnImages),
                targetsCurrentUserInput: false,
              }
            : null;
        const hopResult = await runPromptPipelineAsync(
          {
            scenario: 'hop',
            compatLevel: lockedCompatLevel,
            boundCardName: lockedCardName,
            neutralCharScope: lockedNeutralCharScope,
            hostMaxContext: lockedTokenInfo.hostMaxContext,
            effectiveMaxOutputTokens: lockedTokenInfo.effectiveMaxTokens,
            presetSnapshot: lockedPresetSnap,
            lensProfile: lockedLens,
            profileSystemPrompt: lockedProfile?.systemPrompt?.trim()
              ? lockedProfile.systemPrompt
              : undefined,
            profileSystemPromptName: lockedProfile ? `模式 · ${lockedProfile.name}` : undefined,
            protocolEnabled: lockedProfileState.protocolEnabled,
            promptPacks: lockedPacks,
            threadHistory: historyBeforePlaceholder,
            protocolGuide: lockedGuide,
            confirmedScratchpad: lockedConfirmed,
            residentCardCatalog: lockedCatalog,
            activeBlueprint: lockedBlueprint,
            activeReadChainRootId,
            retainRecentReadTurns: lockedRetainTurns,
            activeTurnImageAnchor: hopImageAnchor,
          },
          getPipelineAdapters(true),
        );
        if (!hopResult.metrics.isOverLimit) {
          recordLastSentSnapshot(hopResult);
        }
        const hopHooks = hopResult.metrics.isOverLimit
          ? {}
          : createFullCompatHookCallbacks(hopResult);
        const hopImageHydration = hopResult.metrics.isOverLimit
          ? undefined
          : buildChannelImageHydration(hopAnchorToken, lockedTurnImages);
        return {
          orderedPrompts: hopResult.orderedPrompts,
          overLimit: hopResult.metrics.isOverLimit,
          measuredTokens: hopResult.metrics.measuredTokens,
          inputBudget: hopResult.metrics.inputBudget,
          ...hopHooks,
          ...(hopImageHydration ? { imageHydration: hopImageHydration } : {}),
          onBeforeNetworkDispatch: (sanitized) => {
            if (lastSentPromptSnapshot.value) {
              lastSentPromptSnapshot.value = {
                ...lastSentPromptSnapshot.value,
                finalPrompts: sanitized.map((m) => ({ ...m })),
              };
            }
          },
        };
      },
    };
  }

  // Flush actual edits, never save an old window's cached copy just because we leave it.
  async function prepareThreadCreation(): Promise<boolean> {
    const origin = activeThread.value;
    const repo = threadRepo;
    const queue = persistenceQueue;
    const valid = () => canMutate() && repo === threadRepo && activeThread.value === origin &&
      !isWritingAsset.value && !generationRunner.isRunning();
    await generationRunner.stopAndWait();
    try {
      const flushed = await queue.flushAll();
      if (!valid()) return false;
      if (!flushed.ok) throw new Error(flushed.errors.map((e) => e.message).join('；'));
      const latest = await repo.loadThreadsIndex();
      if (!valid()) return false;
      if (!latest && initialUnsavedThreadId === null && threadsIndex.threads.length > 0) {
        throw new Error('对话索引已不存在，请刷新后重试。');
      }
      const summaries = latest?.threads ?? [];
      // Only the empty first-run thread can exist solely in memory.
      if (origin.id === initialUnsavedThreadId && !summaries.some((t) => t.id === origin.id)) {
        const previous = await repo.loadThread(origin.id);
        if (!valid()) return false;
        if (previous.status === 'missing' && initialUnsavedThreadId === origin.id) {
          await queue.enqueue(getThreadFileName(origin.id), snapshotThread(origin), { immediate: true });
          if (!valid()) return false;
          const saved = await queue.flushAll();
          if (!valid()) return false;
          if (!saved.ok) throw new Error(saved.errors.map((e) => e.message).join('；'));
          const summary = threadsIndex.threads.find((t) => t.id === origin.id);
          if (summary) summaries.push(summary);
        }
      }
      threadsIndex.threads = summaries;
      return true;
    } catch (err) {
      if (valid()) threadActionError.value = '新建对话失败，已保留当前对话。' + String(err);
      return false;
    }
  }

  async function createThread(
    title?: string,
    options?: { profileId?: string },
  ): Promise<void> {
    if (!canMutate() || blockIfWritingAsset('新建对话')) return;
    invalidatePreFlightGeneration();
    if (!(await prepareThreadCreation())) return;
    saveActiveThreadComposerDraft();
    threadReadError.value = null;
    threadActionError.value = null;

    const requestedProfileId = options?.profileId?.trim() || '';
    const matchedProfile = requestedProfileId
      ? (config.taskProfiles ?? []).find((p) => p.id === requestedProfileId) ?? null
      : null;

    const fresh = createDefaultThread();
    if (matchedProfile && matchedProfile.id !== BUILTIN_CARD_PROFILE_ID) {
      fresh.profileId = matchedProfile.id;
    } else if (requestedProfileId === BUILTIN_CARD_PROFILE_ID) {
      fresh.profileId = BUILTIN_CARD_PROFILE_ID;
    }

    const defaultTitle =
      matchedProfile && matchedProfile.id !== BUILTIN_CARD_PROFILE_ID
        ? `新${matchedProfile.name}对话`
        : '新写卡对话';
    fresh.title = title?.trim() || defaultTitle;
    // P1-2: Synchronously clear old bound-card projection in the exact tick activeThread switches
    clearBoundAssetProjection();
    clearPendingContextOverflow();
    lastSentPromptSnapshot.value = null;
    activeThread.value = fresh;
    draftInput.value = '';
    clearPendingAttachments();
    clearPendingImages();
    await enqueueActiveThreadSave(true);
  }

  async function selectThread(threadId: string): Promise<void> {
    if (!canMutate() || blockIfWritingAsset('切换对话')) return;
    if (threadId === activeThread.value.id && threadReadError.value === null) return;

    invalidatePreFlightGeneration();
    await generationRunner.stopAndWait();
    await persistenceQueue.flushAll();
    if (disposed || blockIfWritingAsset('切换对话')) return;

    threadActionError.value = null;

    try {
      const loaded = await threadRepo.loadThread(threadId);
      if (disposed || blockIfWritingAsset('切换对话')) return;

      if (loaded.status === 'missing') {
        threadActionError.value = `无法切换：对话文件不存在（${threadId}），已保留当前对话。`;
        return;
      }

      saveActiveThreadComposerDraft();
      threadReadError.value = null;
      // P1-2: Synchronously clear old bound-card projection in the exact tick activeThread switches
      clearBoundAssetProjection();
      clearPendingContextOverflow();
      lastSentPromptSnapshot.value = null;
      activeThread.value = loaded.thread;
      restoreThreadComposerDraft(loaded.thread.id);
      threadsIndex.activeThreadId = loaded.thread.id;
      if (loaded.thread.boundCard?.avatar) {
        assetLoading.value = true;
      }
      if (loaded.thread.boundWorldbookName) {
        standaloneWorldbookLoading.value = true;
      }
      try {
        await persistenceQueue.enqueue(THREADS_INDEX_FILE_NAME, snapshotThreadsIndex(), { immediate: true });
      } finally {
        if (!disposed && activeThread.value.id === loaded.thread.id) {
          await loadBoundAssetForActiveThread({ ensureBaseline: true });
          if (activeThread.value.id === loaded.thread.id && loaded.thread.boundWorldbookName) {
            await loadStandaloneWorldbookForActiveThread({ ensureBaseline: true });
          }
        }
      }
    } catch (err) {
      if (disposed) return;
      const reason = err instanceof Error ? err.message : String(err);
      threadActionError.value = `切换对话失败（${reason}），已保留当前对话。`;
    }
  }

  function renameThread(threadId: string, newTitle: string): void {
    if (!canMutate()) return;
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    if (activeThread.value.id === threadId) {
      activeThread.value.title = trimmed;
      activeThread.value.updatedAt = Date.now();
    }
    const summary = threadsIndex.threads.find((t) => t.id === threadId);
    if (summary) {
      summary.title = trimmed;
      summary.updatedAt = Date.now();
    }
    void enqueueActiveThreadSave();
  }

  async function deleteThread(threadId: string): Promise<void> {
    if (!canMutate() || blockIfWritingAsset('删除对话')) return;
    invalidatePreFlightGeneration();
    if (generatingThreadId.value === threadId) {
      await generationRunner.stopAndWait();
    }
    await persistenceQueue.flushAll();
    if (disposed || blockIfWritingAsset('删除对话')) return;

    threadActionError.value = null;
    try {
      await threadRepo.deleteThreadFile(threadId);
      persistenceQueue.clearKey(getThreadFileName(threadId));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      threadActionError.value = `删除对话文件失败：${reason}`;
      return;
    }

    composerDraftsByThreadId.delete(threadId);
    turnImageCache.clearThread(threadId);
    turnImageCacheRevision.value++;
    threadsIndex.threads = threadsIndex.threads.filter((t) => t.id !== threadId);

    if (activeThread.value.id === threadId || threadsIndex.activeThreadId === threadId) {
      threadReadError.value = null;
      draftInput.value = '';
      clearPendingAttachments();
      clearPendingImages();
      clearBoundAssetProjection();
      clearPendingContextOverflow();
      lastSentPromptSnapshot.value = null;
      if (threadsIndex.threads.length > 0) {
        const nextId = threadsIndex.threads[0].id;
        threadsIndex.activeThreadId = nextId;
        await persistenceQueue.enqueue(THREADS_INDEX_FILE_NAME, snapshotThreadsIndex(), { immediate: true });
        await loadThreadIntoView(nextId);
      } else {
        const fresh = createDefaultThread();
        activeThread.value = fresh;
        await enqueueActiveThreadSave(true);
      }
    } else {
      await persistenceQueue.enqueue(THREADS_INDEX_FILE_NAME, snapshotThreadsIndex(), { immediate: true });
    }
  }

  function checkPreSendGuards(): string | null {
    if (!canMutate()) {
      return '工作台处于只读错误态，请先重试加载配置。';
    }
    if (threadReadError.value !== null) {
      return '当前对话加载失败，请先重试加载、切换对话或新建对话。';
    }
    if (generationRunner.isRunning()) {
      return '已有生成任务正在进行中。';
    }
    if (isWritingAsset.value) {
      return '正在写入宿主资产或切换存储，请等待完成后再发送或重新生成。';
    }
    if (threadProfileState.value.status !== 'ok') {
      return threadProfileState.value.blockReason ?? '当前会话模式不可用，已进入只读保护态。';
    }
    if (boundAssetBlockReason.value) {
      return boundAssetBlockReason.value;
    }

    // Refresh host capability & read-only preset snapshot fresh before every assembly.
    refreshHostPresets();

    if (!generationAvailable.value) {
      return generationUnavailableReason.value ?? '当前连接不支持 Chat Completion 生成。';
    }

    if (config.presetSourceMode === 'named' && missingNamedPreset.value) {
      return `指定的预设「${missingNamedPreset.value}」不存在，无法组装提示词。请重新选择预设或切换为跟随当前预设。`;
    }

    return null;
  }

  async function sendUserMessage(
    rawText?: string,
    explicitAttachments?: readonly ReferenceDocAttachment[],
    explicitImages?: readonly EphemeralTurnImage[],
  ): Promise<void> {
    if (isParsingAttachment.value && rawText === undefined) {
      threadActionError.value = '正在读取参考文档，请稍后发送。';
      return;
    }
    if (isProcessingImages.value && rawText === undefined) {
      threadActionError.value = '正在压缩转码图片，请稍后发送。';
      return;
    }
    const attachmentsToSend =
      explicitAttachments !== undefined
        ? explicitAttachments.map((a) => ({ ...a }))
        : rawText === undefined
          ? pendingAttachments.value.map((a) => ({ ...a }))
          : [];
    const imagesToSend =
      explicitImages !== undefined
        ? cloneEphemeralImages(explicitImages)
        : rawText === undefined
          ? cloneEphemeralImages(pendingImages.value)
          : [];
    const rawTrimmed = (rawText !== undefined ? rawText : draftInput.value).trim();
    const text =
      rawTrimmed ||
      (attachmentsToSend.length > 0
        ? '请先查阅我附加的参考文档。'
        : imagesToSend.length > 0
          ? IMAGE_ONLY_FALLBACK_TEXT
          : '');
    if (!text) return;

    threadActionError.value = null;
    pendingReleasedImageConfirm.value = null;
    const guardError = checkPreSendGuards();
    if (guardError) {
      threadActionError.value = guardError;
      return;
    }

    // Stage 7.0 P1-B / Phase 7A / Phase 7C: Synchronously lock ALL origin state BEFORE the first await.
    const preFlightSeq = ++preFlightGenerationSeq;
    const originThread = activeThread.value;
    const originThreadId = originThread.id;
    const originStorage = storage;
    const originQueue = persistenceQueue;
    const originProfileState = threadProfileState.value;
    const originEnvelopeOptions = getHostEnvelopeOptions(originProfileState.profile);
    const originBoundAsset =
      originProfileState.bindingKind === 'character_card' && boundAsset.value
        ? deepClone(boundAsset.value)
        : null;
    const originStandaloneWbName = originThread.boundWorldbookName ?? null;
    const originStandaloneWb =
      originProfileState.bindingKind === 'standalone_worldbook' &&
      standaloneWorldbookAsset.value?.status === 'loaded'
        ? deepClone(standaloneWorldbookAsset.value)
        : null;
    const originAuthoringMode = authoringMode.value;
    const originCompatLevel = activeCompatLevel.value;
    const originCardName = originProfileState.passBoundCardNameToHostBridges
      ? getBoundCardDisplayName()
      : '';
    const originMaxTokensOverride = contextBudget.value.maxOutputTokensOverride;
    const originStopStringPolicy = contextBudget.value.stopStringPolicy ?? 'strip';
    const originContinuationScopeKey = continuationScope(
      originBoundAsset,
      originAuthoringMode,
      originProfileState.effectiveProfileId,
      originStandaloneWbName,
    );
    const turnRootUserMessageId = createId('msg');
    const submittedFromComposer = rawText === undefined;
    const submittedDraftTextSnapshot = submittedFromComposer ? draftInput.value : null;
    const submittedAttachmentIds = new Set(attachmentsToSend.map((a) => a.id));
    const submittedImageIds = new Set(imagesToSend.map((i) => i.meta.id));
    const hop0AnchorToken = imagesToSend.length > 0 ? createImageAnchorToken() : undefined;
    const hop0ImageAnchor: ActiveTurnImageAnchorSpec | null =
      imagesToSend.length > 0 && hop0AnchorToken
        ? {
            targetUserMessageId: turnRootUserMessageId,
            anchorToken: hop0AnchorToken,
            imagesMeta: imagesToSend.map((i) => ({ ...i.meta })),
            estimatedImageTokens: sumImageEstimatedTokens(imagesToSend),
            targetsCurrentUserInput: true,
          }
        : null;
    const originProtocol = buildProtocolContinuationConfig(turnRootUserMessageId, {
      boundAsset: originBoundAsset,
      authoringMode: originAuthoringMode,
      compatLevel: originCompatLevel,
      cardName: originCardName,
      profileState: originProfileState,
      envelopeOptions: originEnvelopeOptions,
      standaloneWorldbookName: originStandaloneWbName,
      standaloneWorldbook: originStandaloneWb,
      lockedTurnImages: imagesToSend,
    });

    const isPreFlightStillValid = (): boolean =>
      !disposed &&
      threadProfileState.value.status === 'ok' &&
      preFlightSeq === preFlightGenerationSeq &&
      storage === originStorage &&
      activeThread.value === originThread &&
      activeThread.value.id === originThreadId &&
      !generationRunner.isRunning() &&
      !isWritingAsset.value;

    const historyBeforeTurn = originThread.messages.map((m) => ({ ...m }));
    const pipelineInput = buildUnifiedPipelineInput('send', {
      threadHistory: historyBeforeTurn,
      currentUserInput: text,
      currentAttachments: attachmentsToSend,
      activeTurnImageAnchor: hop0ImageAnchor,
    });
    const pipelineResult = hasHostExactTokenizer()
      ? await runPromptPipelineAsync(pipelineInput, {
          ...getPipelineAdapters(true),
          isCancelled: () => !isPreFlightStillValid(),
        })
      : runPromptPipelineSync(pipelineInput, getPipelineAdapters(false));

    if (!isPreFlightStillValid()) return;

    if (pipelineResult.orderedPrompts.length === 0) {
      threadActionError.value = '组装后的提示词为空，请先输入内容或启用提示词积木。';
      return;
    }

    const executeSend = async (finalResult: PromptPipelineResult): Promise<void> => {
      if (!isPreFlightStillValid()) return;
      if (finalResult.orderedPrompts.length === 0) {
        threadActionError.value = '组装后的提示词为空，请先输入内容或启用提示词积木。';
        return;
      }

      const prevThreadTitle = originThread.title;
      const prevCachedTurn = turnImageCache.getActiveRecord(originThreadId);

      if (
        originThread.messages.length === 0 &&
        (originThread.title === '新写卡对话' ||
          /^新.+对话$/.test(originThread.title) ||
          !originThread.title.trim())
      ) {
        originThread.title = deriveThreadTitle(
          rawTrimmed || attachmentsToSend[0]?.fileName || imagesToSend[0]?.meta.fileName || text,
        );
      }

      const imageMetas: ImageAttachmentMeta[] = imagesToSend.map((img) => ({ ...img.meta }));
      const userMessage: WorkbenchMessage = {
        id: turnRootUserMessageId,
        role: 'user',
        kind: 'chat',
        content: text,
        createdAt: Date.now(),
        status: 'done',
        ...(attachmentsToSend.length > 0 ? { attachments: attachmentsToSend } : {}),
        ...(imageMetas.length > 0 ? { imageAttachmentsMeta: imageMetas } : {}),
      };

      const assistantMessage = reactive<WorkbenchMessage>({
        id: createId('msg'),
        role: 'assistant',
        kind: 'chat',
        content: '',
        reasoning: '',
        createdAt: Date.now(),
        status: 'streaming',
      });

      if (submittedFromComposer) {
        composerDraftsByThreadId.delete(originThreadId);
        if (activeThread.value === originThread) {
          if (draftInput.value === submittedDraftTextSnapshot) {
            draftInput.value = '';
          }
          if (submittedAttachmentIds.size > 0) {
            pendingAttachments.value = pendingAttachments.value.filter(
              (a) => !submittedAttachmentIds.has(a.id),
            );
          }
          if (submittedImageIds.size > 0) {
            pendingImages.value = pendingImages.value.filter(
              (i) => !submittedImageIds.has(i.meta.id),
            );
          }
          attachmentError.value = null;
          imageAttachError.value = null;
        }
      }

      const target = createBoundTargetForThread(originThread, originStorage, originQueue);
      recordLastSentSnapshot(finalResult);
      const hookCallbacks = createFullCompatHookCallbacks(finalResult);
      const imageHydration = buildChannelImageHydration(hop0AnchorToken, imagesToSend);

      await generationRunner.startSend({
        target,
        userMessage,
        assistantMessage,
        orderedPrompts: finalResult.orderedPrompts,
        protocol: originProtocol,
        continuationScopeKey: originContinuationScopeKey,
        maxTokensOverride: originMaxTokensOverride,
        stopStringPolicy: originStopStringPolicy,
        ...hookCallbacks,
        ...(imageHydration ? { imageHydration } : {}),
        onBeforeNetworkDispatch: (sanitized) => {
          // Commit ephemeral TurnImageCache ONLY once hooks + Fail-Closed hydration pass!
          // Sending a new text-only turn drops the prior turn's cached images immediately (§5.1).
          const protectedSet = new Set<string>([originThreadId]);
          if (generatingThreadId.value) protectedSet.add(generatingThreadId.value);
          if (imagesToSend.length > 0) {
            turnImageCache.setTurnImages(
              originThreadId,
              turnRootUserMessageId,
              imagesToSend,
              protectedSet,
            );
          } else {
            turnImageCache.clearThread(originThreadId);
          }
          turnImageCacheRevision.value++;
          if (lastSentPromptSnapshot.value) {
            lastSentPromptSnapshot.value = {
              ...lastSentPromptSnapshot.value,
              finalPrompts: sanitized.map((m) => ({ ...m })),
            };
          }
        },
        onSendRolledBack: (err) => {
          // Restore prior TurnImageCache, thread title, and composer drafts cleanly on Fail-Closed / 400 abort!
          originThread.title = prevThreadTitle;
          turnImageCache.restoreRecord(originThreadId, prevCachedTurn);
          turnImageCacheRevision.value++;
          if (submittedFromComposer) {
            if (!disposed && activeThread.value === originThread) {
              if (!draftInput.value && submittedDraftTextSnapshot) {
                draftInput.value = submittedDraftTextSnapshot;
              }
              if (attachmentsToSend.length > 0) {
                const existingAttIds = new Set(pendingAttachments.value.map((a) => a.id));
                pendingAttachments.value = [
                  ...attachmentsToSend.filter((a) => !existingAttIds.has(a.id)),
                  ...pendingAttachments.value,
                ];
              }
              if (imagesToSend.length > 0) {
                const existingImgIds = new Set(pendingImages.value.map((i) => i.meta.id));
                pendingImages.value = [
                  ...imagesToSend.filter((i) => !existingImgIds.has(i.meta.id)),
                  ...pendingImages.value,
                ];
              }
            } else {
              composerDraftsByThreadId.set(originThreadId, {
                text: submittedDraftTextSnapshot ?? '',
                attachments: attachmentsToSend.map((a) => ({ ...a })),
                images: cloneEphemeralImages(imagesToSend),
              });
            }
          }
          if (!disposed) {
            threadActionError.value = err.message;
          }
        },
      });
    };

    if (pipelineResult.metrics.isOverLimit) {
      openContextOverflowIntercept(
        'send',
        preFlightSeq,
        isPreFlightStillValid,
        pipelineInput,
        pipelineResult,
        executeSend,
      );
      return;
    }

    await executeSend(pipelineResult);
  }

  function openContextOverflowIntercept(
    actionKind: 'send' | 'regenerate' | 'continue',
    preFlightSeq: number,
    isStillValid: () => boolean,
    basePipelineInput: PromptPipelineInput,
    pipelineResult: PromptPipelineResult,
    executeWithResult: (finalResult: PromptPipelineResult) => Promise<void>,
  ): void {
    const info = inspectOverflowRemediationInfo({
      threadHistory: basePipelineInput.threadHistory,
      currentAttachments: basePipelineInput.currentAttachments,
      retainRecentReadTurns: basePipelineInput.retainRecentReadTurns,
      activeReadChainRootId: basePipelineInput.activeReadChainRootId,
      inputBudget: pipelineResult.metrics.inputBudget,
      measuredTokens: pipelineResult.metrics.measuredTokens,
    });
    pendingOverflowCtx = {
      actionKind,
      preFlightSeq,
      isStillValid,
      basePipelineInput,
      pipelineResult,
      forceFoldReadResults: false,
      forceFoldAttachments: false,
      recentTurnsLimit: null,
      executeWithResult,
    };
    pendingContextOverflow.value = {
      actionKind,
      metrics: { ...pipelineResult.metrics },
      ...info,
    };
  }

  async function resolveContextOverflow(action: ContextOverflowAction): Promise<void> {
    if (generationRunner.isRunning()) return;
    const ctx = pendingOverflowCtx;
    if (!ctx) return;

    if (action.kind === 'cancel') {
      clearPendingContextOverflow();
      return;
    }

    if (!ctx.isStillValid()) {
      clearPendingContextOverflow();
      return;
    }

    if (action.kind === 'send_anyway') {
      const exactResult = ctx.pipelineResult;
      const runFn = ctx.executeWithResult;
      clearPendingContextOverflow();
      await runFn(exactResult);
      return;
    }

    if (action.kind === 'fold_reads_and_attachments') {
      ctx.forceFoldReadResults = true;
      ctx.forceFoldAttachments = true;
      const rechecked = await runPromptPipelineAsync(
        {
          ...ctx.basePipelineInput,
          forceFoldReadResults: true,
          forceFoldAttachments: true,
          recentTurnsLimit: ctx.recentTurnsLimit,
        },
        getPipelineAdapters(true),
      );
      if (disposed || pendingOverflowCtx !== ctx || !ctx.isStillValid()) return;
      ctx.pipelineResult = rechecked;
      if (!rechecked.metrics.isOverLimit) {
        const runFn = ctx.executeWithResult;
        clearPendingContextOverflow();
        await runFn(rechecked);
        return;
      }
      const info = inspectOverflowRemediationInfo({
        threadHistory: ctx.basePipelineInput.threadHistory,
        currentAttachments: ctx.basePipelineInput.currentAttachments,
        retainRecentReadTurns: ctx.basePipelineInput.retainRecentReadTurns,
        activeReadChainRootId: ctx.basePipelineInput.activeReadChainRootId,
        inputBudget: rechecked.metrics.inputBudget,
        measuredTokens: rechecked.metrics.measuredTokens,
      });
      pendingContextOverflow.value = {
        actionKind: ctx.actionKind,
        metrics: { ...rechecked.metrics },
        ...info,
        foldableReadCount: 0,
        foldableAttachmentCount: 0,
        note: '折叠查阅结果与附件后仍超出上下文上限，可改为「本次只发最近 N 轮」或选择「仍然发送」。',
      };
      return;
    }

    if (action.kind === 'recent_turns') {
      const turns = Math.max(0, Math.floor(action.turns));
      ctx.recentTurnsLimit = turns;
      const rechecked = await runPromptPipelineAsync(
        {
          ...ctx.basePipelineInput,
          forceFoldReadResults: ctx.forceFoldReadResults,
          forceFoldAttachments: ctx.forceFoldAttachments,
          recentTurnsLimit: turns,
        },
        getPipelineAdapters(true),
      );
      if (disposed || pendingOverflowCtx !== ctx || !ctx.isStillValid()) return;
      ctx.pipelineResult = rechecked;
      if (!rechecked.metrics.isOverLimit) {
        const runFn = ctx.executeWithResult;
        clearPendingContextOverflow();
        await runFn(rechecked);
        return;
      }
      const info = inspectOverflowRemediationInfo({
        threadHistory: ctx.basePipelineInput.threadHistory,
        currentAttachments: ctx.basePipelineInput.currentAttachments,
        retainRecentReadTurns: ctx.basePipelineInput.retainRecentReadTurns,
        activeReadChainRootId: ctx.basePipelineInput.activeReadChainRootId,
        inputBudget: rechecked.metrics.inputBudget,
        measuredTokens: rechecked.metrics.measuredTokens,
      });
      pendingContextOverflow.value = {
        actionKind: ctx.actionKind,
        metrics: { ...rechecked.metrics },
        ...info,
        suggestedRecentTurns: Math.max(0, turns - 1),
        note: `仅发送最近 ${turns} 轮后仍超出上限（${rechecked.metrics.measuredTokens} / ${rechecked.metrics.inputBudget} tokens），可继续减少轮数或选择「仍然发送」。`,
      };
    }
  }

  async function regenerateAssistantMessage(
    messageId: string,
    options: { confirmTextOnlyIfImagesReleased?: boolean } = {},
  ): Promise<void> {
    threadActionError.value = null;
    pendingReleasedImageConfirm.value = null;
    const guardError = checkPreSendGuards();
    if (guardError) {
      threadActionError.value = guardError;
      return;
    }

    const originThread = activeThread.value;
    const originThreadId = originThread.id;
    const originStorage = storage;
    const originQueue = persistenceQueue;
    const messages = originThread.messages;
    const idx = messages.findIndex((m) => m.id === messageId);
    if (idx < 0) return;

    const targetMsg = messages[idx];
    if (targetMsg.role !== 'assistant') return;

    // Resolve whole-chain range if this assistant belongs to a <cw_read> continuation chain (§2.3 item 6)
    let chainStart = idx;
    let chainEnd = idx + 1;
    let rootUserIdx = -1;

    if (targetMsg.readTurnRootId) {
      const rootId = targetMsg.readTurnRootId;
      while (chainStart > 0 && messages[chainStart - 1].readTurnRootId === rootId) {
        chainStart--;
      }
      while (chainEnd < messages.length && messages[chainEnd].readTurnRootId === rootId) {
        chainEnd++;
      }
      rootUserIdx = messages.findIndex((m) => m.id === rootId);
      if (rootUserIdx >= 0 && rootUserIdx < chainStart) {
        chainStart = rootUserIdx + 1;
      }
    } else if (idx > 0 && messages[idx - 1].role === 'user' && messages[idx - 1].kind !== 'read_result') {
      rootUserIdx = idx - 1;
    }

    let historyBeforeTurn: WorkbenchMessage[];
    let currentUserInput = '';
    let currentAttachments: ReferenceDocAttachment[] | undefined;
    let rootUserMessageId = createId('turn');
    let rootUserMsg: WorkbenchMessage | null = null;

    if (rootUserIdx >= 0) {
      rootUserMsg = messages[rootUserIdx];
      historyBeforeTurn = messages.slice(0, rootUserIdx).map((m) => ({ ...m }));
      currentUserInput = rootUserMsg.content;
      currentAttachments = rootUserMsg.attachments;
      rootUserMessageId = rootUserMsg.id;
    } else {
      historyBeforeTurn = messages.slice(0, chainStart).map((m) => ({ ...m }));
    }

    // Phase 7C (§5.1): Check live TurnImageCache vs released historical imageAttachmentsMeta
    let liveTurnImages: EphemeralTurnImage[] = [];
    if (rootUserMsg && Array.isArray(rootUserMsg.imageAttachmentsMeta) && rootUserMsg.imageAttachmentsMeta.length > 0) {
      const cached = turnImageCache.getTurnImages(originThreadId, rootUserMsg.id);
      if (cached && cached.length > 0) {
        liveTurnImages = cached;
      } else if (!options.confirmTextOnlyIfImagesReleased) {
        pendingReleasedImageConfirm.value = {
          actionKind: 'regenerate',
          messageId,
          rootUserMessageId: rootUserMsg.id,
          imageCount: rootUserMsg.imageAttachmentsMeta.length,
          fileNames: rootUserMsg.imageAttachmentsMeta.map((i) => i.fileName),
        };
        return;
      }
    }

    const preFlightSeq = ++preFlightGenerationSeq;
    const originProfileState = threadProfileState.value;
    const originEnvelopeOptions = getHostEnvelopeOptions(originProfileState.profile);
    const originBoundAsset =
      originProfileState.bindingKind === 'character_card' && boundAsset.value
        ? deepClone(boundAsset.value)
        : null;
    const originStandaloneWbName = originThread.boundWorldbookName ?? null;
    const originStandaloneWb =
      originProfileState.bindingKind === 'standalone_worldbook' &&
      standaloneWorldbookAsset.value?.status === 'loaded'
        ? deepClone(standaloneWorldbookAsset.value)
        : null;
    const originAuthoringMode = authoringMode.value;
    const originCompatLevel = activeCompatLevel.value;
    const originCardName = originProfileState.passBoundCardNameToHostBridges
      ? getBoundCardDisplayName()
      : '';
    const originMaxTokensOverride = contextBudget.value.maxOutputTokensOverride;
    const originStopStringPolicy = contextBudget.value.stopStringPolicy ?? 'strip';
    const originContinuationScopeKey = continuationScope(
      originBoundAsset,
      originAuthoringMode,
      originProfileState.effectiveProfileId,
      originStandaloneWbName,
    );
    const hop0AnchorToken = liveTurnImages.length > 0 ? createImageAnchorToken() : undefined;
    const hop0ImageAnchor: ActiveTurnImageAnchorSpec | null =
      liveTurnImages.length > 0 && hop0AnchorToken
        ? {
            targetUserMessageId: rootUserMessageId,
            anchorToken: hop0AnchorToken,
            imagesMeta: liveTurnImages.map((i) => ({ ...i.meta })),
            estimatedImageTokens: sumImageEstimatedTokens(liveTurnImages),
            targetsCurrentUserInput: true,
          }
        : null;
    const originProtocol = buildProtocolContinuationConfig(rootUserMessageId, {
      boundAsset: originBoundAsset,
      authoringMode: originAuthoringMode,
      compatLevel: originCompatLevel,
      cardName: originCardName,
      profileState: originProfileState,
      envelopeOptions: originEnvelopeOptions,
      standaloneWorldbookName: originStandaloneWbName,
      standaloneWorldbook: originStandaloneWb,
      lockedTurnImages: liveTurnImages,
    });

    const isPreFlightStillValid = (): boolean =>
      !disposed &&
      originThread.messages[idx] === targetMsg &&
      threadProfileState.value.status === 'ok' &&
      preFlightSeq === preFlightGenerationSeq &&
      storage === originStorage &&
      activeThread.value === originThread &&
      activeThread.value.id === originThreadId &&
      !generationRunner.isRunning() &&
      !isWritingAsset.value;

    const pipelineInput = buildUnifiedPipelineInput('regenerate', {
      threadHistory: historyBeforeTurn,
      currentUserInput,
      currentAttachments,
      activeTurnImageAnchor: hop0ImageAnchor,
    });
    const pipelineResult = hasHostExactTokenizer()
      ? await runPromptPipelineAsync(pipelineInput, {
          ...getPipelineAdapters(true),
          isCancelled: () => !isPreFlightStillValid(),
        })
      : runPromptPipelineSync(pipelineInput, getPipelineAdapters(false));

    if (!isPreFlightStillValid()) return;

    if (pipelineResult.orderedPrompts.length === 0) {
      threadActionError.value = '组装后的提示词为空，无法重新生成。';
      return;
    }

    const executeRegenerate = async (finalResult: PromptPipelineResult): Promise<void> => {
      if (!isPreFlightStillValid()) return;
      const target = createBoundTargetForThread(originThread, originStorage, originQueue);
      recordLastSentSnapshot(finalResult);
      const hookCallbacks = createFullCompatHookCallbacks(finalResult);
      const imageHydration = buildChannelImageHydration(hop0AnchorToken, liveTurnImages);

      await generationRunner.startRegenerate({
        target,
        assistantMessage: targetMsg,
        orderedPrompts: finalResult.orderedPrompts,
        protocol: originProtocol,
        continuationScopeKey: originContinuationScopeKey,
        chainRange: { startIndex: chainStart, endIndex: chainEnd },
        maxTokensOverride: originMaxTokensOverride,
        stopStringPolicy: originStopStringPolicy,
        ...hookCallbacks,
        ...(imageHydration ? { imageHydration } : {}),
        onBeforeNetworkDispatch: (sanitized) => {
          if (lastSentPromptSnapshot.value) {
            lastSentPromptSnapshot.value = {
              ...lastSentPromptSnapshot.value,
              finalPrompts: sanitized.map((m) => ({ ...m })),
            };
          }
        },
        onPreDispatchError: (err) => {
          if (!disposed) {
            threadActionError.value = err.message;
          }
        },
      });
    };

    if (pipelineResult.metrics.isOverLimit) {
      openContextOverflowIntercept(
        'regenerate',
        preFlightSeq,
        isPreFlightStillValid,
        pipelineInput,
        pipelineResult,
        executeRegenerate,
      );
      return;
    }

    await executeRegenerate(pipelineResult);
  }

  /**
   * Phase 5A (§3.1 item 1): One-click continue for a length-truncated assistant message.
   */
  async function continueAssistantMessage(
    messageId: string,
    options: { confirmTextOnlyIfImagesReleased?: boolean } = {},
  ): Promise<void> {
    threadActionError.value = null;
    pendingReleasedImageConfirm.value = null;
    const guardError = checkPreSendGuards();
    if (guardError) {
      threadActionError.value = guardError;
      return;
    }

    const originThread = activeThread.value;
    const originThreadId = originThread.id;
    const originStorage = storage;
    const originQueue = persistenceQueue;
    const messages = originThread.messages;
    const idx = messages.findIndex((m) => m.id === messageId);
    if (idx < 0) return;

    const targetMsg = messages[idx];
    if (targetMsg.role !== 'assistant') return;

    // Locate originating user message for this turn (checking readTurnRootId or nearest preceding non-read_result user message)
    let rootUserMsg: WorkbenchMessage | null = null;
    if (targetMsg.readTurnRootId) {
      rootUserMsg = messages.find((m) => m.id === targetMsg.readTurnRootId) ?? null;
    }
    if (!rootUserMsg) {
      for (let i = idx - 1; i >= 0; i--) {
        if (messages[i].role === 'user' && messages[i].kind !== 'read_result') {
          rootUserMsg = messages[i];
          break;
        }
      }
    }
    const rootUserMessageId = rootUserMsg?.id ?? createId('cont');

    // Phase 7C (§5.1): Check live TurnImageCache vs released historical imageAttachmentsMeta
    let liveTurnImages: EphemeralTurnImage[] = [];
    if (rootUserMsg && Array.isArray(rootUserMsg.imageAttachmentsMeta) && rootUserMsg.imageAttachmentsMeta.length > 0) {
      const cached = turnImageCache.getTurnImages(originThreadId, rootUserMsg.id);
      if (cached && cached.length > 0) {
        liveTurnImages = cached;
      } else if (!options.confirmTextOnlyIfImagesReleased) {
        pendingReleasedImageConfirm.value = {
          actionKind: 'continue',
          messageId,
          rootUserMessageId: rootUserMsg.id,
          imageCount: rootUserMsg.imageAttachmentsMeta.length,
          fileNames: rootUserMsg.imageAttachmentsMeta.map((i) => i.fileName),
        };
        return;
      }
    }

    const preFlightSeq = ++preFlightGenerationSeq;
    const originProfileState = threadProfileState.value;
    const originEnvelopeOptions = getHostEnvelopeOptions(originProfileState.profile);
    const originBoundAsset =
      originProfileState.bindingKind === 'character_card' && boundAsset.value
        ? deepClone(boundAsset.value)
        : null;
    const originStandaloneWbName = originThread.boundWorldbookName ?? null;
    const originStandaloneWb =
      originProfileState.bindingKind === 'standalone_worldbook' &&
      standaloneWorldbookAsset.value?.status === 'loaded'
        ? deepClone(standaloneWorldbookAsset.value)
        : null;
    const originAuthoringMode = authoringMode.value;
    const originCompatLevel = activeCompatLevel.value;
    const originCardName = originProfileState.passBoundCardNameToHostBridges
      ? getBoundCardDisplayName()
      : '';
    const originMaxTokensOverride = contextBudget.value.maxOutputTokensOverride;
    const originStopStringPolicy = contextBudget.value.stopStringPolicy ?? 'strip';
    const originContinuationScopeKey = continuationScope(
      originBoundAsset,
      originAuthoringMode,
      originProfileState.effectiveProfileId,
      originStandaloneWbName,
    );
    const hop0AnchorToken = liveTurnImages.length > 0 ? createImageAnchorToken() : undefined;
    const hop0ImageAnchor: ActiveTurnImageAnchorSpec | null =
      liveTurnImages.length > 0 && hop0AnchorToken
        ? {
            targetUserMessageId: rootUserMessageId,
            anchorToken: hop0AnchorToken,
            imagesMeta: liveTurnImages.map((i) => ({ ...i.meta })),
            estimatedImageTokens: sumImageEstimatedTokens(liveTurnImages),
            targetsCurrentUserInput: false,
          }
        : null;
    const originProtocol = buildProtocolContinuationConfig(rootUserMessageId, {
      boundAsset: originBoundAsset,
      authoringMode: originAuthoringMode,
      compatLevel: originCompatLevel,
      cardName: originCardName,
      profileState: originProfileState,
      envelopeOptions: originEnvelopeOptions,
      standaloneWorldbookName: originStandaloneWbName,
      standaloneWorldbook: originStandaloneWb,
      lockedTurnImages: liveTurnImages,
    });

    const isPreFlightStillValid = (): boolean =>
      !disposed &&
      threadProfileState.value.status === 'ok' &&
      preFlightSeq === preFlightGenerationSeq &&
      storage === originStorage &&
      activeThread.value === originThread &&
      activeThread.value.id === originThreadId &&
      !generationRunner.isRunning() &&
      !isWritingAsset.value;

    const historyUpToTarget = messages.slice(0, idx + 1).map((m) => ({ ...m }));
    const continueInstruction = originProfileState.protocolEnabled
      ? '上一条回复因达到单次输出上限（max_tokens）被截断。请紧接着上文最后一个字符无缝续写剩余内容，不要重复已输出部分；若刚才正在输出 <cw_patch> 或 <cw_read> JSON，请直接续接未闭合部分并补全闭合标签。'
      : '上一条回复因达到单次输出上限（max_tokens）被截断。请紧接着上文最后一个字符无缝续写剩余内容，不要重复已输出部分。';

    const pipelineInput = buildUnifiedPipelineInput('continue', {
      threadHistory: historyUpToTarget,
      currentUserInput: continueInstruction,
      preservePatchMessageId: targetMsg.id,
      activeTurnImageAnchor: hop0ImageAnchor,
    });
    const pipelineResult = hasHostExactTokenizer()
      ? await runPromptPipelineAsync(pipelineInput, {
          ...getPipelineAdapters(true),
          isCancelled: () => !isPreFlightStillValid(),
        })
      : runPromptPipelineSync(pipelineInput, getPipelineAdapters(false));

    if (!isPreFlightStillValid()) return;

    if (pipelineResult.orderedPrompts.length === 0) {
      threadActionError.value = '组装后的提示词为空，无法续写。';
      return;
    }

    const executeContinue = async (finalResult: PromptPipelineResult): Promise<void> => {
      if (!isPreFlightStillValid()) return;
      const target = createBoundTargetForThread(originThread, originStorage, originQueue);
      recordLastSentSnapshot(finalResult);
      const hookCallbacks = createFullCompatHookCallbacks(finalResult);
      const imageHydration = buildChannelImageHydration(hop0AnchorToken, liveTurnImages);

      await generationRunner.startContinue({
        target,
        assistantMessage: targetMsg,
        orderedPrompts: finalResult.orderedPrompts,
        protocol: originProtocol,
        continuationScopeKey: originContinuationScopeKey,
        maxTokensOverride: originMaxTokensOverride,
        stopStringPolicy: originStopStringPolicy,
        ...hookCallbacks,
        ...(imageHydration ? { imageHydration } : {}),
        onBeforeNetworkDispatch: (sanitized) => {
          if (lastSentPromptSnapshot.value) {
            lastSentPromptSnapshot.value = {
              ...lastSentPromptSnapshot.value,
              finalPrompts: sanitized.map((m) => ({ ...m })),
            };
          }
        },
        onPreDispatchError: (err) => {
          if (!disposed) {
            threadActionError.value = err.message;
          }
        },
      });
    };

    if (pipelineResult.metrics.isOverLimit) {
      openContextOverflowIntercept(
        'continue',
        preFlightSeq,
        isPreFlightStillValid,
        pipelineInput,
        pipelineResult,
        executeContinue,
      );
      return;
    }

    await executeContinue(pipelineResult);
  }

  async function confirmReleasedImageAction(): Promise<void> {
    const pending = pendingReleasedImageConfirm.value;
    if (!pending) return;
    pendingReleasedImageConfirm.value = null;
    if (pending.actionKind === 'regenerate') {
      await regenerateAssistantMessage(pending.messageId, {
        confirmTextOnlyIfImagesReleased: true,
      });
    } else {
      await continueAssistantMessage(pending.messageId, {
        confirmTextOnlyIfImagesReleased: true,
      });
    }
  }

  function cancelReleasedImageAction(): void {
    pendingReleasedImageConfirm.value = null;
  }

  function stopActiveGeneration(): void {
    invalidatePreFlightGeneration();
    generationRunner.stop();
  }

  async function stopActiveGenerationAndWait(): Promise<void> {
    invalidatePreFlightGeneration();
    await generationRunner.stopAndWait();
  }

  function editMessage(messageId: string, newContent: string): void {
    if (!canMutate() || threadReadError.value !== null || blockIfGenerating('编辑消息')) return;
    const msg = activeThread.value.messages.find((m) => m.id === messageId);
    if (!msg || msg.content === newContent || blockIfWritingAsset('编辑消息')) return;
    invalidatePreFlightGeneration();
    detachMessageProposals(activeThread.value, new Set([messageId]), true);
    delete msg.patchSummary;
    msg.content = newContent;
    delete msg.continuationScope;
    delete msg.truncatedByLength;
    delete msg.finishReason;
    if (msg.status === 'error') {
      msg.status = 'done';
    }
    msg.errorMessage = undefined;
    activeThread.value.updatedAt = Date.now();
    // Per §2.3 item 6: editing messages never re-parses previously staged proposals.
    void enqueueActiveThreadSave();
  }

  function deleteMessage(messageId: string): void {
    if (!canMutate() || threadReadError.value !== null || blockIfGenerating('删除消息')) return;
    const idx = activeThread.value.messages.findIndex((m) => m.id === messageId);
    if (idx < 0 || blockIfWritingAsset('删除消息')) return;
    invalidatePreFlightGeneration();
    activeThread.value.messages.splice(idx, 1);
    turnImageCache.clearMessage(activeThread.value.id, messageId);
    turnImageCacheRevision.value++;
    detachMessageProposals(activeThread.value, new Set([messageId]));
    activeThread.value.updatedAt = Date.now();
    void enqueueActiveThreadSave();
  }

  // --- Scratchpad ---

  function pinMessageToScratchpad(
    message: WorkbenchMessage,
    customTitle?: string,
    status: ScratchpadStatus = 'proposed',
  ): ScratchpadItem | null {
    if (!canMutate()) return null;
    const fallbackTitle = deriveThreadTitle(message.content);
    const item: ScratchpadItem = {
      id: createId('note'),
      title: customTitle?.trim() || `摘录：${fallbackTitle}`,
      content: message.content,
      status,
      sourceThreadId: activeThread.value.id,
      updatedAt: Date.now(),
    };
    config.scratchpad.unshift(item);
    void enqueueConfigSave();
    return item;
  }

  function createScratchpadItem(
    title = '新建草稿',
    content = '',
    status: ScratchpadStatus = 'open',
  ): ScratchpadItem | null {
    if (!canMutate()) return null;
    const item: ScratchpadItem = {
      id: createId('note'),
      title: title.trim() || '新建草稿',
      content,
      status,
      updatedAt: Date.now(),
    };
    config.scratchpad.unshift(item);
    void enqueueConfigSave();
    return item;
  }

  function updateScratchpadItem(
    id: string,
    patch: Partial<Pick<ScratchpadItem, 'title' | 'content' | 'status'>>,
  ): void {
    if (!canMutate()) return;
    const item = config.scratchpad.find((n) => n.id === id);
    if (!item) return;
    if (typeof patch.title === 'string') {
      item.title = patch.title;
    }
    if (typeof patch.content === 'string') {
      item.content = patch.content;
    }
    if (
      patch.status === 'confirmed' ||
      patch.status === 'proposed' ||
      patch.status === 'open' ||
      patch.status === 'rejected'
    ) {
      item.status = patch.status;
    }
    item.updatedAt = Date.now();
    void enqueueConfigSave();
  }

  function deleteScratchpadItem(id: string): void {
    if (!canMutate()) return;
    const idx = config.scratchpad.findIndex((n) => n.id === id);
    if (idx < 0) return;
    config.scratchpad.splice(idx, 1);
    void enqueueConfigSave();
  }

  // --- Unified Backup / Merge-Restore / Storage Switch ---

  async function estimateSnapshotBackupStats(): Promise<{
    totalBytes: number;
    snapshotCount: number;
    cardCount: number;
  }> {
    return transferService.estimateSnapshotBackupStats(storage);
  }

  async function exportFullBackupJson(includeSnapshots = true): Promise<string> {
    if (!canMutate()) {
      throw new Error('工作台处于只读错误态，无法导出完整备份。');
    }
    await generationRunner.stopAndWait();
    const bundle = await transferService.buildExportBundle(
      storage,
      persistenceQueue,
      snapshotConfig(),
      { includeSnapshots },
    );
    return bundle.json;
  }

  async function importFullBackupJson(
    jsonText: string,
  ): Promise<
    | { ok: true; threadCount: number; snapshotCount: number }
    | { ok: false; errors: string[] }
  > {
    if (!canMutate()) {
      return { ok: false, errors: ['工作台处于只读错误态，无法执行合并恢复。'] };
    }
    if (isGenerating.value) {
      return { ok: false, errors: ['正在生成回复，请等待生成结束或先停止后再执行合并恢复。'] };
    }
    if (isWritingAsset.value) {
      return { ok: false, errors: ['正在写入宿主资产或切换存储，请等待完成后再执行合并恢复。'] };
    }

    const originStorage = storage;
    const originQueue = persistenceQueue;
    const originRepo = snapshotRepo;

    invalidatePreFlightGeneration();
    return trackAssetWrite(async () => {
      try {
        const outcome = await writeTx.runExclusive(async () => {
          await generationRunner.stopAndWait();
          if (disposed) {
            return { ok: false as const, errors: ['工作台已关闭，已中止合并恢复。'] };
          }
          return transferService.restoreBackupJson(
            originStorage,
            jsonText,
            originQueue,
            originRepo,
          );
        });

        if (!outcome.ok) {
          return outcome;
        }

        if (!disposed && storage === originStorage) {
          turnImageCache.clearAll();
          turnImageCacheRevision.value++;
          abortActiveImageIngest();
          await loadFromCurrentStorage();
        }
        return {
          ok: true as const,
          threadCount: outcome.merged.threads.length,
          snapshotCount: outcome.mergedSnapshotCount,
        };
      } catch (err) {
        return {
          ok: false as const,
          errors: [err instanceof Error ? err.message : String(err)],
        };
      }
    });
  }

  async function switchStorageMode(nextMode: StorageMode, migrateCurrentData = false): Promise<void> {
    if (disposed || nextMode === storageMode.value) return;
    if (isWritingAsset.value) {
      throw new Error('正在写入宿主资产或切换存储，无法切换存储模式，请等待完成后重试。');
    }

    invalidatePreFlightGeneration();
    return trackAssetWrite(async () => {
      await generationRunner.stopAndWait();
      if (disposed) return;

      if (coreReadError.value === null) {
        const flushResult = await persistenceQueue.flushAll();
        if (!flushResult.ok) {
          const detail = flushResult.errors.map((e) => `${e.fileName}: ${e.message}`).join('；');
          throw new Error(`源存储落盘失败，已中止切换：${detail}`);
        }
      } else if (migrateCurrentData) {
        throw new Error('当前源存储处于读取错误状态，无法执行迁移；请取消勾选迁移或先修复源存储。');
      }

      if (disposed) return;

      const candidateStorage = storageFactory(nextMode);
      try {
        await transferService.verifyStorageReadable(candidateStorage);

        if (migrateCurrentData) {
          await transferService.migrateStorage(
            storage,
            candidateStorage,
            persistenceQueue,
            snapshotConfig(),
          );
        }
      } catch (err) {
        candidateStorage.dispose?.();
        throw err;
      }

      if (disposed) {
        candidateStorage.dispose?.();
        return;
      }

      // All verification and optional merge-writes succeeded: now commit swap.
      clearBoundAssetProjection();
      turnImageCache.clearAll();
      turnImageCacheRevision.value++;
      abortActiveImageIngest();
      const previousStorage = storage;
      const previousQueue = persistenceQueue;

      unsubscribeQueue();
      previousQueue.close();
      previousStorage.dispose?.();

      storage = candidateStorage;
      persistenceQueue = new PersistenceQueue(storage);
      threadRepo = new ThreadRepository(storage);
      snapshotRepo = new SnapshotRepository(storage);
      unsubscribeQueue = persistenceQueue.subscribe((snap) => {
        saveStatus.value = snap.status;
        lastSaveError.value = snap.lastError;
      });

      storageMode.value = nextMode;
      config.storageMode = nextMode;
      writeLocalStorageMode(nextMode, storagePrefDeps);

      if (!disposed) {
        await loadFromCurrentStorage();
      }
    });
  }

  /**
   * Closed-loop disposal order (Phase 1 v2 + Phase 2 zero-idle-footprint):
   * 1. Mark disposed synchronously
   * 2. Wait for in-flight init to exit
   * 3. Remove ALL host event listeners (presets + character/worldbook events)
   * 4. Stop active generation and wait for settlement
   * 5. Wait for any in-flight host asset writes to settle & enqueue thread updates
   * 6. Flush persistence queue (surface visible error if flush fails)
   * 7. Close queue and dispose storage (zero subsequent reads/writes)
   */
  function dispose(): Promise<void> {
    if (disposePromise) return disposePromise;
    disposed = true;
    invalidatePreFlightGeneration();
    abortActiveImageIngest();
    turnImageCache.clearAll();
    turnImageCacheRevision.value++;

    disposePromise = (async () => {
      if (initPromise) {
        try {
          await initPromise;
        } catch {
          // Init failure handled inside loadFromCurrentStorage.
        }
      }

      presetSync.dispose();
      if (unsubscribeHostAssets) {
        unsubscribeHostAssets();
        unsubscribeHostAssets = null;
      }
      if (unsubscribeHostChatEvents) {
        unsubscribeHostChatEvents();
        unsubscribeHostChatEvents = null;
      }
      await generationRunner.stopAndWait();

      while (activeWriteSettlements.size > 0) {
        await Promise.all([...activeWriteSettlements]);
      }

      const flushResult = await persistenceQueue.flushAll();
      if (!flushResult.ok) {
        const detail = flushResult.errors.map((e) => `${e.fileName}: ${e.message}`).join('；');
        notifyHost('error', `关闭工作台时部分保存失败：${detail}`);
      }

      unsubscribeQueue();
      unsubscribeRunner();
      unsubscribeWriteTx();
      generationRunner.clearListeners();
      persistenceQueue.close();
      storage.dispose?.();
      unlockedProtectedScriptKeys.clear();
      clearAllComposerDrafts();
      clearPendingContextOverflow();
      lastSentPromptSnapshot.value = null;
      regexBridge.clearCache();
      activeCharScriptReloadNotice.value = null;
      isMinimizedPill.value = false;
      auditionReturnBookmark.value = null;
      auditionError.value = null;
      auditionNotice.value = null;
    })();

    return disposePromise;
  }

  return {
    // View state
    isLoading,
    coreReadError,
    isCoreReadOnly,
    threadReadError,
    threadActionError,
    saveStatus,
    lastSaveError,
    layoutMode,
    dockedWidthPreset,
    isMinimizedPill,
    storageMode,
    generationAvailable,
    generationUnavailableReason,
    presetReaderAvailable,
    availablePresets,
    loadedPresetName,
    presetSnapshot,
    missingNamedPreset,
    config,
    threadsIndex,
    activeThread,
    draftInput,
    pendingAttachments,
    isGenerating,
    generatingThreadId,

    // Phase 2 Asset / Diff / Snapshot state
    boundAsset,
    assetLoading,
    assetError,
    isWritingAsset,
    cardSnapshotsIndex,
    hasUnsavedAssetDrafts,
    lastWriteOutcome,
    pendingRegexAuthAvatar,
    hostWorldbookNames,
    activeHostCharacter,
    pendingQuickFill,
    assetEditorDraft,

    // Phase 7B Native Standalone Worldbook State
    standaloneWorldbookAsset,
    standaloneWorldbookLoading,
    standaloneWorldbookError,
    standaloneWorldbookSnapshotsIndex,
    lastStandaloneWriteOutcome,
    unconfirmedStandaloneCreate,

    // Phase 3 Card Scripts & MVU state
    activeCharScriptReloadNotice,

    // Phase 4 Live Audition & Host Chat Telemetry state
    isAuditionBusy,
    auditionReturnBookmark,
    auditionError,
    auditionNotice,
    hostLiveChat,
    hostChatRevision,

    // Phase 6A/6B Pipeline, Context Guard & UI Prefs state
    lastSentPromptSnapshot,
    pendingContextOverflow,
    uiPrefs,

    // Phase 7A Task Profiles computed
    taskProfiles,
    threadProfileState,
    activeTaskProfile,
    getHostEnvelopeOptions,

    // Computed
    resolvedPresetName,
    classifiedPreset,
    groupedPreset,
    selectablePresetEntryCount,
    activeLensProfile,
    selectedPresetPromptIds,
    retainedPresetEntryCount,
    enabledPacks,
    allQuickPrompts,
    activeQuickPrompts,
    quickPromptMaxVisible,
    authoringMode,
    activeCompatLevel,
    stagingDiffItems,
    pendingDiffCount,
    residentCatalogResult,
    activeProtocolGuide,
    contextBudget,
    effectiveMaxTokensInfo,
    effectiveRetainReadTurns,
    confirmedScratchpadText,
    activeBlueprint,
    effectiveManuals,
    boundCardHasRegex,
    boundCardRegexAuthorized,
    boundCardScriptsEnabledStatus,
    mvuCdnPreference,
    boundAssetBlockReason,
    assembledPreview,
    isBoundCardActiveInHost,
    isBoundCardInLiveAudition,
    foreignActiveAudition,

    // Actions
    initialize,
    retryCoreLoad,
    retryActiveThreadLoad,
    flushSaves,
    dispose,
    setLayoutMode,
    setDockedWidthPreset,
    setMinimizedPill,
    refreshHostPresets,
    setPresetSourceMode,
    setSelectedNamedPreset,
    togglePresetPrompt,
    setSelectedPresetPrompts,
    selectEnabledPresetPrompts,
    clearSelectedPresetPrompts,
    togglePackEnabled,
    createPromptPack,
    savePromptPack,
    resetBuiltinPack,
    duplicatePromptPack,
    deletePromptPack,
    movePromptPackOrder,
    exportSinglePack,
    exportAllPacks,
    importPromptPacksFromJson,
    createThread,
    selectThread,
    renameThread,
    deleteThread,
    sendUserMessage,
    regenerateAssistantMessage,
    continueAssistantMessage,
    stopActiveGeneration,
    stopActiveGenerationAndWait,
    editMessage,
    deleteMessage,
    toggleMessageReadCollapse,
    toggleMessageAttachmentCollapse,
    addPendingAttachment,
    ingestAttachments,
    attachmentError,
    isParsingAttachment,
    removePendingAttachment,
    clearPendingAttachments,
    pinMessageToScratchpad,
    createScratchpadItem,
    updateScratchpadItem,
    deleteScratchpadItem,
    setMountConfirmedScratchpad,
    updateContextBudget,
    setActiveThreadCompatLevel,
    updateUiPrefs,
    setSectionCollapsed,
    saveCustomQuickPrompt,
    deleteCustomQuickPrompt,
    setQuickPromptHidden,
    setQuickPromptOrder,
    setQuickPromptMaxVisible,
    resetQuickPromptBarPrefs,
    setPackCapsuleAction,
    resolveContextOverflow,
    clearPendingContextOverflow,
    saveManualOverride,
    resetManualOverride,
    createAuthoringBlueprint,
    saveAuthoringBlueprint,
    duplicateAuthoringBlueprint,
    deleteAuthoringBlueprint,
    setActiveThreadBlueprint,
    exportSingleBlueprint,
    exportAllBlueprints,
    importBlueprintsFromJson,
    extractBlueprintDraftFromBoundCard,
    estimateSnapshotBackupStats,
    exportFullBackupJson,
    importFullBackupJson,
    switchStorageMode,

    // Phase 2 Card / Asset / Diff / Snapshot Actions
    listHostCharactersLight,
    refreshHostWorldbookNames,
    loadBoundAssetForActiveThread,
    bindActiveThreadToExistingCard,
    bindActiveThreadToHostActiveCard,
    createNewCardAndBindCurrentThread,
    switchToTargetCard,
    unbindActiveThreadCard,
    refreshLatestState,
    setAuthoringMode,
    triggerOrganizeIntoPatch,
    toggleDiffItemSelected,
    setAllDiffItemsSelected,
    updateDiffItem,
    stageDiffItems,
    rebaselineDiffItem,
    removeDiffItem,
    clearStagingDiff,
    applySelectedStagingDiff,
    applyDiffItemsByMessageId,
    applyManualAssetOps,
    bindOrCreatePrimaryWorldbook,
    importEmbeddedCharacterBookAsPrimary,
    createManualSnapshot,
    deleteRollingSnapshot,
    loadSnapshotDetail,
    rollbackToSnapshot,
    saveAsNewCardCopy,
    authorizeCardRegex,
    dismissPendingRegexAuth,
    setHasUnsavedAssetDrafts,
    recomputeHasUnsavedAssetDrafts,
    isWorldbookDraftDirty,
    syncAssetEditorDraftWithBoundAsset,
    resetCardSubEditorDraft,
    resetWorldbookSubEditorDraft,
    resetAssetEditorDraft,
    clearLastWriteOutcome,
    requestQuickFill,
    consumeQuickFill,

    // Phase 3 Card Scripts & MVU Actions
    isCardScriptUnlocked,
    toggleCardScriptUnlock,
    dismissActiveCharScriptReloadNotice,
    updateMvuCdnPreference,

    // Phase 7A Task Profiles Actions
    countThreadsUsingProfile,
    saveTaskProfile,
    cloneTaskProfileById,
    deleteTaskProfile,
    resetBuiltinTaskProfile,
    exportSingleTaskProfile,
    exportAllTaskProfiles,
    importTaskProfilesFromJson,
    repairThreadBindProfile,
    repairThreadCreateMatchingProfile,
    repairThreadClearBindingConflict,

    // Phase 7B Native Standalone Worldbook & Read-Only Excerpt Actions
    loadStandaloneWorldbookForActiveThread,
    bindActiveThreadToStandaloneWorldbook,
    createAndBindStandaloneWorldbook,
    verifyUnconfirmedStandaloneCreate,
    unbindActiveThreadStandaloneWorldbook,
    applySelectedStandaloneWorldbookDiff,
    executeStandaloneWorldbookDiffBatch,
    applyManualStandaloneWorldbookOps,
    createManualStandaloneWorldbookSnapshot,
    deleteStandaloneWorldbookRollingSnapshot,
    loadStandaloneWorldbookSnapshotDetail,
    rollbackStandaloneWorldbookToSnapshot,
    stageLocalWorldbookProposal,
    requestQuickFillWorldbookEntry,
    readCharacterCardReadOnlyForExcerpt,
    readWorldbookReadOnlyForExcerpt,
    attachHostExcerptToThread,
    syncAssetEditorDraftWithStandaloneWorldbook,
    clearLastStandaloneWriteOutcome: () => {
      lastStandaloneWriteOutcome.value = null;
    },

    // Phase 7C Single-Turn Ephemeral Multimodal Images
    pendingImages,
    isProcessingImages,
    imageAttachError,
    pendingReleasedImageConfirm,
    ingestPendingImages,
    removePendingImage,
    clearPendingImages,
    abortActiveImageIngest,
    hasLiveTurnImagesForMessage,
    getTurnImageCacheStats,
    confirmReleasedImageAction,
    cancelReleasedImageAction,

    // Phase 4 Live Audition Actions
    getHostLiveContext,
    getCachedHostWorldInfoSettings,
    refreshHostLiveChatSummary,
    dismissAuditionFeedback,
    enterLiveAudition,
    reloadAuditionScripts,
    resetAuditionTestChat,
    exitLiveAudition,
    exitForeignLiveAudition,
  };
}

export type WorkbenchStore = ReturnType<typeof createWorkbenchStore>;
