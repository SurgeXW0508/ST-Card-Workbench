import type {
  BoundAssetState,
  HostChatMessage,
  HostWorldInfoSettingsSnapshot,
  RawWorldbookEntry,
  SillyTavernContext,
  TavernHelperGlobal,
  WIActivatedEntryLike,
  WIGlobalScanData,
  WIPromptResult,
} from '@/types';
import {
  getCardTextField,
  getSortedWorldbookEntries,
} from './cardCatalogBuilder';
import { deepClone } from './diffEngine';
import { estimateTokens } from './promptAssembler';
import {
  parseHostRegexString,
  WORLDBOOK_LOGIC,
  WORLDBOOK_POSITION,
} from './worldbookDefaults';

export type WorldInfoDryRunSourceMode = 'live_chat' | 'custom_text';
export type WorldInfoDryRunEngineMode = 'host_live_dry_run' | 'offline_primary_simulation';

export type PrimaryWorldbookEntryStatus =
  | 'activated_constant'
  | 'activated_keyword'
  | 'activated_recursive'
  | 'inactive_green'
  | 'disabled';

export interface PrimaryWorldbookInspectItem {
  uid: number;
  comment: string;
  status: PrimaryWorldbookEntryStatus;
  activated: boolean;
  slotBadge: string;
  position: number;
  depth: number;
  role: number;
  order: number;
  constant: boolean;
  disable: boolean;
  keys: string[];
  secondaryKeys: string[];
  matchedKeys: string[];
  scanDepth: number | null;
  charCount: number;
  content: string;
}

export interface ExternalActivatedEntryItem {
  world: string;
  uid: string;
  comment: string;
  slotBadge: string;
  reasonLabel: string;
  charCount: number;
  content: string;
}

export interface ExternalWorldbookGroup {
  worldName: string;
  entryCount: number;
  totalChars: number;
  charSharePercent: number;
  entries: ExternalActivatedEntryItem[];
}

export interface WorldInfoDryRunReport {
  mode: WorldInfoDryRunEngineMode;
  modeNote: string;
  sourceMode: WorldInfoDryRunSourceMode;
  scannedMessageCount: number;
  primaryWorldbookName: string;
  totalActivatedCount: number;
  totalChars: number;
  estimatedTokens: number;
  primaryActivatedCount: number;
  primaryTotalChars: number;
  mountedGlobalWorldbooks: string[];
  chatBoundWorldbook: string;
  externalActivatedCount: number;
  externalTotalChars: number;
  primaryItems: PrimaryWorldbookInspectItem[];
  externalGroups: ExternalWorldbookGroup[];
  usedFallbackMatcher: boolean;
}

/**
 * Formats a SillyTavern World Info insertion slot into a concise, visually clear badge.
 */
export function formatWorldInfoSlotBadge(
  position: number | undefined,
  depth?: number,
  outletName?: string,
): string {
  switch (position) {
    case WORLDBOOK_POSITION.BEFORE_CHAR:
      return '角色前';
    case WORLDBOOK_POSITION.AFTER_CHAR:
      return '角色后';
    case WORLDBOOK_POSITION.AN_TOP:
      return 'AN前';
    case WORLDBOOK_POSITION.AN_BOTTOM:
      return 'AN后';
    case WORLDBOOK_POSITION.AT_DEPTH:
      return `D${Number.isFinite(Number(depth)) ? Number(depth) : 4}`;
    case WORLDBOOK_POSITION.EM_TOP:
      return '示例前';
    case WORLDBOOK_POSITION.EM_BOTTOM:
      return '示例后';
    case WORLDBOOK_POSITION.OUTLET:
      return outletName ? `Outlet:${outletName}` : 'Outlet';
    default:
      return '默认槽位';
  }
}

/**
 * Builds the exact `chatForWI` argument expected by SillyTavern's `getWorldInfoPrompt` (§2.2 item 1):
 * - Filters out `is_system` messages
 * - Maps each message to `string` (`name: mes` when includeNames is enabled and name exists)
 * - Strictly REVERSES order so index `0` is the newest message and the tail is oldest.
 */
export function buildReversedChatForWorldInfo(
  sourceMode: WorldInfoDryRunSourceMode,
  options: {
    hostChat?: readonly HostChatMessage[] | null;
    customText?: string;
    includeNames?: boolean;
  },
): string[] {
  if (sourceMode === 'custom_text') {
    const raw = (options.customText ?? '').trim();
    if (!raw) return [];
    const blocks = raw.includes('\n---\n')
      ? raw.split(/\r?\n---\r?\n/)
      : raw.split(/\r?\n/);
    return blocks
      .map((s) => s.trim())
      .filter(Boolean)
      .reverse();
  }

  const chat = Array.isArray(options.hostChat) ? options.hostChat : [];
  const includeNames = options.includeNames !== false;
  const chronological: string[] = [];

  for (const msg of chat) {
    if (!msg || msg.is_system) continue;
    const mes = typeof msg.mes === 'string' ? msg.mes : '';
    if (!mes.trim()) continue;
    const name = typeof msg.name === 'string' ? msg.name.trim() : '';
    chronological.push(includeNames && name ? `${name}: ${mes}` : mes);
  }

  return chronological.reverse();
}

export function buildGlobalScanDataFromAsset(
  asset: BoundAssetState,
  ctx?: SillyTavernContext | null,
): WIGlobalScanData {
  const depthPromptObj = asset.card.data?.extensions?.depth_prompt as
    | { prompt?: unknown }
    | undefined;
  const personaDescription =
    typeof ctx?.powerUserSettings?.persona_description === 'string'
      ? ctx.powerUserSettings.persona_description
      : '';

  return {
    trigger: 'normal',
    personaDescription,
    characterDescription: getCardTextField(asset.card, 'description'),
    characterPersonality: getCardTextField(asset.card, 'personality'),
    characterDepthPrompt: typeof depthPromptObj?.prompt === 'string' ? depthPromptObj.prompt : '',
    scenario: getCardTextField(asset.card, 'scenario'),
    creatorNotes: getCardTextField(asset.card, 'creator_notes'),
  };
}

function readGlobalWorldbooksFromDom(): string[] | null {
  if (typeof document === 'undefined') return null;
  const el = document.getElementById('world_info');
  if (!el || el.tagName !== 'SELECT') return null;
  const select = el as HTMLSelectElement;
  if (!select.options || select.options.length === 0) return null;

  const selectedList =
    select.selectedOptions && select.selectedOptions.length > 0
      ? Array.from(select.selectedOptions)
      : Array.from(select.options).filter((opt) => opt.selected);

  const out: string[] = [];
  for (const opt of selectedList) {
    const label = (opt.text || opt.textContent || opt.value || '').trim();
    if (label && !out.includes(label)) {
      out.push(label);
    }
  }
  return out;
}

function readGlobalWorldbooksFromTavernHelper(): string[] | null {
  try {
    const th = (globalThis as { TavernHelper?: TavernHelperGlobal }).TavernHelper;
    if (typeof th?.getGlobalWorldbookNames !== 'function') return null;
    const raw = th.getGlobalWorldbookNames();
    if (!Array.isArray(raw)) return null;
    return raw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
  } catch {
    return null;
  }
}

function readDomWorldInfoScanOverrides(): { includeNames?: boolean; depth?: number } {
  if (typeof document === 'undefined') return {};
  const out: { includeNames?: boolean; depth?: number } = {};
  const includeEl = document.getElementById('world_info_include_names');
  if (includeEl && includeEl.tagName === 'INPUT') {
    out.includeNames = Boolean((includeEl as HTMLInputElement).checked);
  }
  const depthEl = document.getElementById('world_info_depth');
  if (depthEl && depthEl.tagName === 'INPUT') {
    const num = Number((depthEl as HTMLInputElement).value);
    if (Number.isFinite(num) && num > 0) {
      out.depth = num;
    }
  }
  return out;
}

function extractCtxWorldInfoSettings(
  ctx?: SillyTavernContext | null,
): HostWorldInfoSettingsSnapshot | null {
  const wiSettings = ctx?.worldInfoSettings;
  if (!wiSettings || typeof wiSettings !== 'object') return null;

  const rawGlobal = Array.isArray(wiSettings.world_info?.globalSelect)
    ? wiSettings.world_info.globalSelect
    : Array.isArray(wiSettings.globalSelect)
      ? wiSettings.globalSelect
      : null;

  const includeNames =
    typeof wiSettings.world_info_include_names === 'boolean'
      ? wiSettings.world_info_include_names
      : typeof wiSettings.includeNames === 'boolean'
        ? wiSettings.includeNames
        : undefined;

  const rawDepth = wiSettings.world_info_depth ?? wiSettings.depth;
  const depth = typeof rawDepth === 'number' && Number.isFinite(rawDepth) && rawDepth > 0
    ? rawDepth
    : undefined;

  if (rawGlobal === null && includeNames === undefined && depth === undefined) {
    return null;
  }
  return {
    globalSelect: Array.isArray(rawGlobal)
      ? rawGlobal.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [],
    ...(includeNames !== undefined ? { includeNames } : {}),
    ...(depth !== undefined ? { depth } : {}),
  };
}

/**
 * Reads mounted global & chat-bound worldbooks strictly read-only with verified priority (§2.4):
 * 1. Live host runtime / DOM (`TavernHelper.getGlobalWorldbookNames()` -> `<select id="world_info">`)
 * 2. Cached server `/api/settings/get` `world_info_settings` or `ctx.worldInfoSettings`
 * 3. Synthetic test fallback `ctx.extensionSettings?.world_info?.globalSelect`
 */
export function getGlobalMountedWorldbooks(
  ctx?: SillyTavernContext | null,
  cachedSettings?: HostWorldInfoSettingsSnapshot | null,
): {
  globalSelect: string[];
  chatBoundWorldbook: string;
} {
  let globalSelect: string[] | null = readGlobalWorldbooksFromTavernHelper();

  if (globalSelect === null) {
    globalSelect = readGlobalWorldbooksFromDom();
  }

  if (globalSelect === null) {
    const serverSnapshot = cachedSettings ?? extractCtxWorldInfoSettings(ctx);
    if (serverSnapshot) {
      globalSelect = [...serverSnapshot.globalSelect];
    }
  }

  if (globalSelect === null) {
    const rawGlobal = ctx?.extensionSettings?.world_info?.globalSelect;
    globalSelect = Array.isArray(rawGlobal)
      ? rawGlobal.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
  }

  const rawChatWb = ctx?.chatMetadata?.world_info;
  const chatBoundWorldbook =
    typeof rawChatWb === 'string' && rawChatWb.trim() ? rawChatWb.trim() : '';
  return { globalSelect, chatBoundWorldbook };
}

function resolveHostWorldInfoScanConfig(
  ctx?: SillyTavernContext | null,
  cachedSettings?: HostWorldInfoSettingsSnapshot | null,
): { includeNames: boolean; defaultScanDepth: number } {
  const domOverrides = readDomWorldInfoScanOverrides();
  const ctxSettings = extractCtxWorldInfoSettings(ctx);
  const extWi = ctx?.extensionSettings?.world_info;

  const includeNames =
    domOverrides.includeNames ??
    cachedSettings?.includeNames ??
    ctxSettings?.includeNames ??
    (typeof extWi?.includeNames === 'boolean' ? extWi.includeNames : true);

  const depthCandidates = [
    domOverrides.depth,
    cachedSettings?.depth,
    ctxSettings?.depth,
    typeof extWi?.depth === 'number' && Number.isFinite(extWi.depth) && extWi.depth > 0
      ? extWi.depth
      : undefined,
  ];
  const defaultScanDepth = depthCandidates.find(
    (d): d is number => typeof d === 'number' && Number.isFinite(d) && d > 0,
  ) ?? 4;

  return { includeNames, defaultScanDepth };
}

function matchSingleKeyword(haystack: string, keyword: string): boolean {
  const trimmed = keyword.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && trimmed.lastIndexOf('/') > 0) {
    const compiled = parseHostRegexString(trimmed);
    if (compiled) {
      return compiled.test(haystack);
    }
  }
  return haystack.toLowerCase().includes(trimmed.toLowerCase());
}

function findMatchedKeywords(haystack: string, keywords: readonly string[]): string[] {
  const hits: string[] = [];
  for (const kw of keywords) {
    if (matchSingleKeyword(haystack, kw)) {
      hits.push(kw.trim());
    }
  }
  return hits;
}

function passesSecondaryLogic(
  haystack: string,
  secondaryKeys: readonly string[],
  selectiveLogic: number,
): boolean {
  const clean = secondaryKeys.map((k) => k.trim()).filter(Boolean);
  if (clean.length === 0) return true;
  const matchedCount = clean.filter((k) => matchSingleKeyword(haystack, k)).length;

  switch (selectiveLogic) {
    case WORLDBOOK_LOGIC.AND_ANY:
      return matchedCount > 0;
    case WORLDBOOK_LOGIC.NOT_ALL:
      return matchedCount < clean.length;
    case WORLDBOOK_LOGIC.NOT_ANY:
      return matchedCount === 0;
    case WORLDBOOK_LOGIC.AND_ALL:
      return matchedCount === clean.length;
    default:
      return matchedCount > 0;
  }
}

function buildScanHaystack(
  reversedChat: readonly string[],
  entryScanDepth: number | null | undefined,
  defaultDepth: number,
): string {
  const effectiveDepth =
    typeof entryScanDepth === 'number' && Number.isFinite(entryScanDepth) && entryScanDepth > 0
      ? entryScanDepth
      : defaultDepth;
  return reversedChat.slice(0, Math.max(1, effectiveDepth)).join('\n');
}

interface ParsedActivatedRecord {
  world: string;
  uid: string;
  comment: string;
  slotBadge: string;
  content: string;
  constant?: boolean;
  keys?: string[];
  position?: number;
  depth?: number;
  role?: number;
}

function collectRecordsFromHostResult(
  result: WIPromptResult,
  primaryEntries: readonly RawWorldbookEntry[],
  primaryWbName: string,
): { records: ParsedActivatedRecord[]; usedFallbackMatcher: boolean } {
  const activatedMetaMap = new Map<string, WIActivatedEntryLike>();
  const rawSet = result.allActivatedEntries;
  const activatedList: WIActivatedEntryLike[] =
    rawSet instanceof Set
      ? Array.from(rawSet.values())
      : Array.isArray(rawSet)
        ? rawSet
        : [];

  for (const item of activatedList) {
    if (!item || typeof item !== 'object') continue;
    const world = typeof item.world === 'string' ? item.world : String(item.world ?? '');
    const uid = item.uid !== undefined && item.uid !== null ? String(item.uid) : '';
    if (world || uid) {
      activatedMetaMap.set(`${world}::${uid}`, item);
    }
  }

  const records: ParsedActivatedRecord[] = [];
  const seenKey = new Set<string>();

  const pushRecord = (
    world: string,
    uidVal: number | string,
    slotBadge: string,
    content: string,
  ) => {
    const uidStr = String(uidVal ?? '');
    const dedupeKey = `${world}::${uidStr}::${slotBadge}`;
    if (seenKey.has(dedupeKey)) return;
    seenKey.add(dedupeKey);

    const meta = activatedMetaMap.get(`${world}::${uidStr}`);
    const primaryMatch =
      world === primaryWbName
        ? primaryEntries.find((e) => String(e.uid) === uidStr)
        : undefined;

    records.push({
      world: world || '未知世界书',
      uid: uidStr,
      comment:
        (typeof meta?.comment === 'string' && meta.comment) ||
        primaryMatch?.comment ||
        (uidStr ? `条目 #${uidStr}` : '未命名条目'),
      slotBadge,
      content: content || (typeof meta?.content === 'string' ? meta.content : primaryMatch?.content ?? ''),
      constant: meta?.constant ?? primaryMatch?.constant,
      keys: Array.isArray(meta?.key) ? meta.key : primaryMatch?.key,
      position: typeof meta?.position === 'number' ? meta.position : primaryMatch?.position,
      depth: typeof meta?.depth === 'number' ? meta.depth : primaryMatch?.depth,
      role: typeof meta?.role === 'number' ? meta.role : primaryMatch?.role,
    });
  };

  // Path 1: Consume enhanced `promptEntrySources` (version: 1) when exposed by host
  const sources = result.promptEntrySources;
  if (sources && sources.version === 1) {
    for (const s of sources.before ?? []) {
      pushRecord(s.world, s.uid, '角色前', s.content);
    }
    for (const s of sources.after ?? []) {
      pushRecord(s.world, s.uid, '角色后', s.content);
    }
    for (const s of sources.anBefore ?? []) {
      pushRecord(s.world, s.uid, 'AN前', s.content);
    }
    for (const s of sources.anAfter ?? []) {
      pushRecord(s.world, s.uid, 'AN后', s.content);
    }
    for (const s of sources.examples ?? []) {
      pushRecord(s.world, s.uid, s.position === 0 ? '示例前' : '示例后', s.content);
    }
    for (const group of sources.depth ?? []) {
      const badge = `D${group.depth ?? 4}`;
      for (const s of group.entries ?? []) {
        pushRecord(s.world, s.uid, badge, s.content);
      }
    }
    for (const [outletName, list] of Object.entries(sources.outlets ?? {})) {
      for (const s of list ?? []) {
        pushRecord(s.world, s.uid, `Outlet:${outletName}`, s.content);
      }
    }
    // Include any entry present in allActivatedEntries not already captured in promptEntrySources
    for (const meta of activatedList) {
      const world = typeof meta.world === 'string' ? meta.world : '';
      const uidStr = meta.uid !== undefined && meta.uid !== null ? String(meta.uid) : '';
      const alreadyPresent = records.some((r) => r.world === world && r.uid === uidStr);
      if (!alreadyPresent && (world || uidStr)) {
        pushRecord(
          world,
          uidStr,
          formatWorldInfoSlotBadge(meta.position, meta.depth, meta.outletName),
          typeof meta.content === 'string' ? meta.content : '',
        );
      }
    }
    return { records, usedFallbackMatcher: false };
  }

  // Path 2: `allActivatedEntries` present without `promptEntrySources`
  if (activatedList.length > 0) {
    for (const meta of activatedList) {
      const world = typeof meta.world === 'string' ? meta.world : '';
      const uidStr = meta.uid !== undefined && meta.uid !== null ? String(meta.uid) : '';
      pushRecord(
        world,
        uidStr,
        formatWorldInfoSlotBadge(meta.position, meta.depth, meta.outletName),
        typeof meta.content === 'string' ? meta.content : '',
      );
    }
    return { records, usedFallbackMatcher: true };
  }

  // Path 3: Vanilla SillyTavern fallback — match slot texts against loaded primary worldbook entries
  const slotTexts: Array<{ slotBadge: string; text: string }> = [];
  if (result.worldInfoBefore?.trim()) {
    slotTexts.push({ slotBadge: '角色前', text: result.worldInfoBefore });
  }
  if (result.worldInfoAfter?.trim()) {
    slotTexts.push({ slotBadge: '角色后', text: result.worldInfoAfter });
  }
  for (const s of result.anBefore ?? result.ANBeforeEntries ?? []) {
    if (s?.trim()) slotTexts.push({ slotBadge: 'AN前', text: s });
  }
  for (const s of result.anAfter ?? result.ANAfterEntries ?? []) {
    if (s?.trim()) slotTexts.push({ slotBadge: 'AN后', text: s });
  }
  for (const ex of result.worldInfoExamples ?? result.EMEntries ?? []) {
    if (ex?.content?.trim()) {
      slotTexts.push({ slotBadge: ex.position === 0 ? '示例前' : '示例后', text: ex.content });
    }
  }
  for (const d of result.worldInfoDepth ?? result.WIDepthEntries ?? []) {
    const badge = `D${d.depth ?? 4}`;
    for (const entryText of d.entries ?? []) {
      if (entryText?.trim()) slotTexts.push({ slotBadge: badge, text: entryText });
    }
  }
  for (const [outletName, list] of Object.entries(result.outletEntries ?? {})) {
    for (const t of list ?? []) {
      if (t?.trim()) slotTexts.push({ slotBadge: `Outlet:${outletName}`, text: t });
    }
  }

  const matchedSlotIndices = new Set<number>();
  for (const entry of primaryEntries) {
    if (entry.disable) continue;
    const needle = (entry.content ?? '').trim();
    if (!needle) continue;
    const hitIdx = slotTexts.findIndex((st) => st.text.includes(needle));
    if (hitIdx >= 0) {
      matchedSlotIndices.add(hitIdx);
      pushRecord(
        primaryWbName || '主世界书',
        entry.uid,
        formatWorldInfoSlotBadge(entry.position, entry.depth),
        entry.content ?? '',
      );
    }
  }

  // Surface any remaining non-primary slot text as external/global activation
  slotTexts.forEach((st, idx) => {
    if (matchedSlotIndices.has(idx)) return;
    // Strip matched primary snippets to see if external text remains
    let residual = st.text;
    for (const entry of primaryEntries) {
      const needle = (entry.content ?? '').trim();
      if (needle && residual.includes(needle)) {
        residual = residual.split(needle).join('').trim();
      }
    }
    if (residual.trim()) {
      pushRecord('外部/全局世界书', `slot_${idx}`, st.slotBadge, residual.trim());
    }
  });

  return { records, usedFallbackMatcher: true };
}

const AUTHOR_NOTE_PROMPT_KEY = '2_floating_prompt';

/**
 * Module-level FIFO single-flight lock serializing every live host `getWorldInfoPrompt` dry-run
 * so overlapping calls never read each other's mid-flight Author's Note / timedWorldInfo state (§2.3).
 */
let hostDryRunTail: Promise<void> = Promise.resolve();

async function runWithHostDryRunLock<T>(task: () => Promise<T>): Promise<T> {
  const previous = hostDryRunTail;
  let release!: () => void;
  hostDryRunTail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await task();
  } finally {
    release();
  }
}

function isHostCurrentlyGenerating(
  ctx: SillyTavernContext | null | undefined,
  generatingFlag?: boolean,
): boolean {
  if (generatingFlag) return true;
  const sp = ctx?.streamingProcessor;
  return Boolean(sp && !sp.isFinished && !sp.isStopped);
}

/**
 * Invokes `context.getWorldInfoPrompt(..., true, ...)` inside the FIFO single-flight lock while
 * snapshotting and unconditionally restoring upstream mutable side-effects in `finally` (§2.3):
 * 1. `context.extensionPrompts['2_floating_prompt']` (Author's Note ANTop/ANBottom accumulation)
 * 2. `context.chatMetadata.timedWorldInfo` (WorldInfoTimedEffects constructor initialization)
 */
async function invokeIsolatedHostDryRun(
  context: SillyTavernContext,
  reversedChat: string[],
  maxContext: number,
  globalScanData: WIGlobalScanData,
  isHostGeneratingFlag?: boolean,
): Promise<{ skippedForGeneration: true } | { skippedForGeneration: false; result: WIPromptResult }> {
  return runWithHostDryRunLock(async () => {
    if (isHostCurrentlyGenerating(context, isHostGeneratingFlag)) {
      return { skippedForGeneration: true };
    }

    const extPrompts =
      context.extensionPrompts && typeof context.extensionPrompts === 'object'
        ? context.extensionPrompts
        : null;
    const hadFloatingPrompt = Boolean(
      extPrompts && Object.prototype.hasOwnProperty.call(extPrompts, AUTHOR_NOTE_PROMPT_KEY),
    );
    const rawFloatingPrompt = hadFloatingPrompt ? extPrompts![AUTHOR_NOTE_PROMPT_KEY] : undefined;
    const savedFloatingPrompt =
      rawFloatingPrompt && typeof rawFloatingPrompt === 'object'
        ? { ...rawFloatingPrompt }
        : rawFloatingPrompt;

    const originChatMeta =
      context.chatMetadata && typeof context.chatMetadata === 'object'
        ? context.chatMetadata
        : null;
    const hadTimedWorldInfo = Boolean(
      originChatMeta && Object.prototype.hasOwnProperty.call(originChatMeta, 'timedWorldInfo'),
    );
    const savedTimedWorldInfo = hadTimedWorldInfo
      ? deepClone(originChatMeta!.timedWorldInfo)
      : undefined;

    try {
      const result = await context.getWorldInfoPrompt!(
        reversedChat,
        maxContext,
        true,
        globalScanData,
      );
      return { skippedForGeneration: false, result };
    } finally {
      if (extPrompts) {
        if (hadFloatingPrompt) {
          extPrompts[AUTHOR_NOTE_PROMPT_KEY] = savedFloatingPrompt;
        } else {
          delete extPrompts[AUTHOR_NOTE_PROMPT_KEY];
        }
      }
      if (originChatMeta && context.chatMetadata === originChatMeta) {
        if (hadTimedWorldInfo) {
          originChatMeta.timedWorldInfo = deepClone(savedTimedWorldInfo);
        } else {
          delete originChatMeta.timedWorldInfo;
        }
      }
    }
  });
}

/**
 * Deterministic offline simulation strictly over the bound card's primary worldbook
 * when the host is NOT currently opened to `boundAsset.avatar` (§2.2 item 2).
 */
function runOfflinePrimarySimulation(
  primaryEntries: readonly RawWorldbookEntry[],
  reversedChat: readonly string[],
  defaultScanDepth: number,
): Map<number, { status: 'activated_constant' | 'activated_keyword' | 'activated_recursive'; matchedKeys: string[] }> {
  const hits = new Map<
    number,
    { status: 'activated_constant' | 'activated_keyword' | 'activated_recursive'; matchedKeys: string[] }
  >();

  // Pass 1: Constant blue-light & primary keyword scan
  for (const entry of primaryEntries) {
    if (entry.disable) continue;
    if (entry.constant) {
      hits.set(entry.uid, { status: 'activated_constant', matchedKeys: [] });
      continue;
    }
    const keys = Array.isArray(entry.key) ? entry.key : [];
    if (keys.length === 0) continue;
    const haystack = buildScanHaystack(reversedChat, entry.scanDepth, defaultScanDepth);
    const matched = findMatchedKeywords(haystack, keys);
    if (matched.length === 0) continue;
    if (
      entry.selective &&
      !passesSecondaryLogic(haystack, entry.keysecondary ?? [], entry.selectiveLogic ?? 0)
    ) {
      continue;
    }
    hits.set(entry.uid, { status: 'activated_keyword', matchedKeys: matched });
  }

  // Pass 2: One bounded recursion pass over activated entries' content (honoring preventRecursion/excludeRecursion)
  const recursionTexts: string[] = [];
  for (const entry of primaryEntries) {
    if (!hits.has(entry.uid) || entry.preventRecursion) continue;
    if (entry.content?.trim()) recursionTexts.push(entry.content);
  }
  if (recursionTexts.length > 0) {
    const recursionHaystack = recursionTexts.join('\n');
    for (const entry of primaryEntries) {
      if (entry.disable || hits.has(entry.uid) || entry.excludeRecursion) continue;
      const keys = Array.isArray(entry.key) ? entry.key : [];
      if (keys.length === 0) continue;
      const matched = findMatchedKeywords(recursionHaystack, keys);
      if (matched.length === 0) continue;
      if (
        entry.selective &&
        !passesSecondaryLogic(
          recursionHaystack,
          entry.keysecondary ?? [],
          entry.selectiveLogic ?? 0,
        )
      ) {
        continue;
      }
      hits.set(entry.uid, { status: 'activated_recursive', matchedKeys: matched });
    }
  }

  return hits;
}

export interface RunWorldInfoDryRunParams {
  asset: BoundAssetState;
  context: SillyTavernContext | null;
  liveHostAvatar: string | null;
  sourceMode: WorldInfoDryRunSourceMode;
  customText?: string;
  isHostGenerating?: boolean;
  cachedWorldInfoSettings?: HostWorldInfoSettingsSnapshot | null;
}

/**
 * Executes a zero-side-effect World Info Dry-Run Inspection (§2.2 & §2.3):
 * - When `liveHostAvatar === asset.avatar` and `context.getWorldInfoPrompt` is present (and host is
 *   not currently generating an RP reply): runs host `getWorldInfoPrompt(..., true, ...)` inside
 *   the module-level FIFO lock with unconditional Author's Note & `chatMetadata.timedWorldInfo`
 *   snapshot restoration.
 * - Otherwise (offline / different host character / host generating): NEVER mutates `this_chid`,
 *   runs deterministic primary-worldbook simulation and reports read-only `globalSelect` mounts.
 */
export async function runWorldInfoDryRun(
  params: RunWorldInfoDryRunParams,
): Promise<WorldInfoDryRunReport> {
  const {
    asset,
    context,
    liveHostAvatar,
    sourceMode,
    customText,
    isHostGenerating,
    cachedWorldInfoSettings,
  } = params;
  const primaryWbName = asset.primaryWorldbookName || '';
  const primaryEntries = getSortedWorldbookEntries(asset);
  const { globalSelect, chatBoundWorldbook } = getGlobalMountedWorldbooks(
    context,
    cachedWorldInfoSettings,
  );
  const { includeNames, defaultScanDepth } = resolveHostWorldInfoScanConfig(
    context,
    cachedWorldInfoSettings,
  );

  const reversedChat = buildReversedChatForWorldInfo(sourceMode, {
    hostChat: context?.chat,
    customText,
    includeNames,
  });

  const canUseLiveHostDryRun =
    Boolean(context) &&
    liveHostAvatar === asset.avatar &&
    typeof context!.getWorldInfoPrompt === 'function';

  let fallbackModeNote =
    '当前为离线主书模拟 · 点击进入实机试演可运行含全局书与预算的完整宿主干跑';

  if (canUseLiveHostDryRun) {
    const maxContext =
      typeof context!.maxContext === 'number' && context!.maxContext > 0
        ? context!.maxContext
        : 8192;
    const globalScanData = buildGlobalScanDataFromAsset(asset, context);
    const isolatedOutcome = await invokeIsolatedHostDryRun(
      context!,
      reversedChat,
      maxContext,
      globalScanData,
      isHostGenerating,
    );

    if (isolatedOutcome.skippedForGeneration) {
      fallbackModeNote =
        '酒馆正在生成回复，已自动切换为离线主书模拟以避免争用宿主状态';
    } else {
      const hostResult = isolatedOutcome.result;
      const { records, usedFallbackMatcher } = collectRecordsFromHostResult(
        hostResult,
        primaryEntries,
        primaryWbName,
      );

      const primaryActivatedByUid = new Map<number, ParsedActivatedRecord>();
      const externalRecords: ParsedActivatedRecord[] = [];

      for (const rec of records) {
        if (primaryWbName && rec.world === primaryWbName) {
          const uidNum = Number(rec.uid);
        if (Number.isInteger(uidNum)) {
          primaryActivatedByUid.set(uidNum, rec);
          continue;
        }
      }
      externalRecords.push(rec);
    }

    const primaryItems: PrimaryWorldbookInspectItem[] = primaryEntries.map((entry) => {
      const activeRec = primaryActivatedByUid.get(entry.uid);
      const keys = Array.isArray(entry.key) ? entry.key.filter(Boolean) : [];
      const secondaryKeys = Array.isArray(entry.keysecondary)
        ? entry.keysecondary.filter(Boolean)
        : [];
      const content = activeRec?.content ?? entry.content ?? '';

      if (entry.disable) {
        return {
          uid: entry.uid,
          comment: entry.comment || `条目 #${entry.uid}`,
          status: 'disabled',
          activated: false,
          slotBadge: formatWorldInfoSlotBadge(entry.position, entry.depth),
          position: entry.position,
          depth: entry.depth,
          role: entry.role,
          order: entry.order,
          constant: Boolean(entry.constant),
          disable: true,
          keys,
          secondaryKeys,
          matchedKeys: [],
          scanDepth: entry.scanDepth ?? null,
          charCount: content.length,
          content,
        };
      }

      if (activeRec) {
        let status: PrimaryWorldbookEntryStatus = 'activated_keyword';
        let matchedKeys: string[] = [];
        if (entry.constant) {
          status = 'activated_constant';
        } else {
          const haystack = buildScanHaystack(reversedChat, entry.scanDepth, defaultScanDepth);
          matchedKeys = findMatchedKeywords(haystack, keys);
          status = matchedKeys.length > 0 ? 'activated_keyword' : 'activated_recursive';
        }
        return {
          uid: entry.uid,
          comment: entry.comment || activeRec.comment || `条目 #${entry.uid}`,
          status,
          activated: true,
          slotBadge: activeRec.slotBadge || formatWorldInfoSlotBadge(entry.position, entry.depth),
          position: entry.position,
          depth: entry.depth,
          role: entry.role,
          order: entry.order,
          constant: Boolean(entry.constant),
          disable: false,
          keys,
          secondaryKeys,
          matchedKeys,
          scanDepth: entry.scanDepth ?? null,
          charCount: content.length,
          content,
        };
      }

      return {
        uid: entry.uid,
        comment: entry.comment || `条目 #${entry.uid}`,
        status: 'inactive_green',
        activated: false,
        slotBadge: formatWorldInfoSlotBadge(entry.position, entry.depth),
        position: entry.position,
        depth: entry.depth,
        role: entry.role,
        order: entry.order,
        constant: Boolean(entry.constant),
        disable: false,
        keys,
        secondaryKeys,
        matchedKeys: [],
        scanDepth: entry.scanDepth ?? null,
        charCount: content.length,
        content,
      };
    });

    const primaryActivatedItems = primaryItems.filter((i) => i.activated);
    const primaryTotalChars = primaryActivatedItems.reduce((sum, i) => sum + i.charCount, 0);
    const externalTotalChars = externalRecords.reduce((sum, r) => sum + r.content.length, 0);
    const totalChars = primaryTotalChars + externalTotalChars;
    const totalActivatedCount = primaryActivatedItems.length + externalRecords.length;

    const extByWorld = new Map<string, ExternalActivatedEntryItem[]>();
    for (const rec of externalRecords) {
      const list = extByWorld.get(rec.world) ?? [];
      list.push({
        world: rec.world,
        uid: rec.uid,
        comment: rec.comment,
        slotBadge: rec.slotBadge,
        reasonLabel: rec.constant ? '常驻蓝灯' : '宿主命中',
        charCount: rec.content.length,
        content: rec.content,
      });
      extByWorld.set(rec.world, list);
    }

    const externalGroups: ExternalWorldbookGroup[] = Array.from(extByWorld.entries())
      .map(([worldName, entries]) => {
        const groupChars = entries.reduce((sum, e) => sum + e.charCount, 0);
        return {
          worldName,
          entryCount: entries.length,
          totalChars: groupChars,
          charSharePercent: totalChars > 0 ? Math.round((groupChars / totalChars) * 100) : 0,
          entries,
        };
      })
      .sort((a, b) => b.totalChars - a.totalChars);

    const liveTokenTotal =
      primaryActivatedItems.reduce((sum, i) => sum + estimateTokens(i.content), 0) +
      externalRecords.reduce((sum, r) => sum + estimateTokens(r.content), 0);

      return {
        mode: 'host_live_dry_run',
        modeNote: usedFallbackMatcher
          ? '宿主真实干跑（isDryRun=true · 槽位兼容还原）'
          : '宿主真实干跑（isDryRun=true · 含全局书与预算）',
        sourceMode,
        scannedMessageCount: reversedChat.length,
        primaryWorldbookName: primaryWbName,
        totalActivatedCount,
        totalChars,
        estimatedTokens: liveTokenTotal,
        primaryActivatedCount: primaryActivatedItems.length,
        primaryTotalChars,
        mountedGlobalWorldbooks: globalSelect,
        chatBoundWorldbook,
        externalActivatedCount: externalRecords.length,
        externalTotalChars,
        primaryItems,
        externalGroups,
        usedFallbackMatcher,
      };
    }
  }

  // Offline primary-worldbook deterministic simulation (never mutates host `this_chid`!)
  const offlineHits = runOfflinePrimarySimulation(primaryEntries, reversedChat, defaultScanDepth);
  const primaryItems: PrimaryWorldbookInspectItem[] = primaryEntries.map((entry) => {
    const keys = Array.isArray(entry.key) ? entry.key.filter(Boolean) : [];
    const secondaryKeys = Array.isArray(entry.keysecondary)
      ? entry.keysecondary.filter(Boolean)
      : [];
    const content = entry.content ?? '';
    const hit = offlineHits.get(entry.uid);

    const status: PrimaryWorldbookEntryStatus = entry.disable
      ? 'disabled'
      : hit
        ? hit.status
        : 'inactive_green';

    return {
      uid: entry.uid,
      comment: entry.comment || `条目 #${entry.uid}`,
      status,
      activated: Boolean(hit),
      slotBadge: formatWorldInfoSlotBadge(entry.position, entry.depth),
      position: entry.position,
      depth: entry.depth,
      role: entry.role,
      order: entry.order,
      constant: Boolean(entry.constant),
      disable: Boolean(entry.disable),
      keys,
      secondaryKeys,
      matchedKeys: hit?.matchedKeys ?? [],
      scanDepth: entry.scanDepth ?? null,
      charCount: content.length,
      content,
    };
  });

  const primaryActivatedItems = primaryItems.filter((i) => i.activated);
  const primaryTotalChars = primaryActivatedItems.reduce((sum, i) => sum + i.charCount, 0);
  const offlineTokenTotal = primaryActivatedItems.reduce(
    (sum, i) => sum + estimateTokens(i.content),
    0,
  );

  return {
    mode: 'offline_primary_simulation',
    modeNote: fallbackModeNote,
    sourceMode,
    scannedMessageCount: reversedChat.length,
    primaryWorldbookName: primaryWbName,
    totalActivatedCount: primaryActivatedItems.length,
    totalChars: primaryTotalChars,
    estimatedTokens: offlineTokenTotal,
    primaryActivatedCount: primaryActivatedItems.length,
    primaryTotalChars,
    mountedGlobalWorldbooks: globalSelect,
    chatBoundWorldbook,
    externalActivatedCount: 0,
    externalTotalChars: 0,
    primaryItems,
    externalGroups: [],
    usedFallbackMatcher: false,
  };
}
