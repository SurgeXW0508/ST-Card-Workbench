import type {
  BoundAssetState,
  HostChatMessage,
  HostWorldInfoSettingsSnapshot,
  RawWorldbookEntry,
  SillyTavernContext,
  TavernHelperGlobal,
} from '@/types';
import { getSortedWorldbookEntries } from './cardCatalogBuilder';
import { estimateTokens } from './promptAssembler';
import {
  parseHostRegexString,
  WORLDBOOK_LOGIC,
  WORLDBOOK_POSITION,
} from './worldbookDefaults';

export type WorldInfoDryRunSourceMode = 'live_chat' | 'custom_text';
export type WorldInfoDryRunEngineMode = 'local_primary_dry_run';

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

export interface WorldInfoDryRunReport {
  mode: WorldInfoDryRunEngineMode;
  modeNote: string;
  sourceMode: WorldInfoDryRunSourceMode;
  isLiveHostCardMatched: boolean;
  scannedMessageCount: number;
  primaryWorldbookName: string;
  totalActivatedCount: number;
  totalChars: number;
  estimatedTokens: number;
  primaryActivatedCount: number;
  primaryTotalChars: number;
  mountedGlobalWorldbooks: string[];
  chatBoundWorldbook: string;
  primaryItems: PrimaryWorldbookInspectItem[];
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
 * Builds the reversed `string[]` scan buffer matching SillyTavern World Info scan order:
 * - Filters out `is_system` messages
 * - Maps each message to `string` (`name: mes` when `includeNames` is enabled and name exists)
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
  const depth =
    typeof rawDepth === 'number' && Number.isFinite(rawDepth) && rawDepth > 0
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
 * Reads mounted global & chat-bound worldbooks strictly read-only with verified priority:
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
  const defaultScanDepth =
    depthCandidates.find((d): d is number => typeof d === 'number' && Number.isFinite(d) && d > 0) ??
    4;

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

/**
 * Pure in-memory deterministic primary-worldbook dry-run simulator.
 * Evaluates constant blue-light entries, primary keywords (including `/regex/flags`),
 * secondary logic (`AND_ANY` / `NOT_ALL` / `NOT_ANY` / `AND_ALL`), per-entry or default
 * `scanDepth`, and 1 bounded recursion pass honoring `preventRecursion` & `excludeRecursion`.
 */
function runLocalPrimarySimulation(
  primaryEntries: readonly RawWorldbookEntry[],
  reversedChat: readonly string[],
  defaultScanDepth: number,
): Map<
  number,
  { status: 'activated_constant' | 'activated_keyword' | 'activated_recursive'; matchedKeys: string[] }
> {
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

  // Pass 2: Bounded 1-round recursion over activated entries' content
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
  cachedWorldInfoSettings?: HostWorldInfoSettingsSnapshot | null;
}

/**
 * Pure read-only, zero-host-side-effect World Info dry-run inspector (§2.1):
 * - NEVER invokes `context.getWorldInfoPrompt` and NEVER mutates `extensionPrompts` or `chatMetadata`.
 * - For `sourceMode === 'live_chat'`, strictly reads `context.chat` ONLY when `liveHostAvatar === asset.avatar`
 *   (cross-card isolation: passes `[]` when host is on another character or home screen).
 * - Reports read-only host global mounted worldbooks and chat-bound worldbook for visibility.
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
    cachedWorldInfoSettings,
  } = params;
  const primaryWbName = asset.primaryWorldbookName || '';
  const primaryEntries = getSortedWorldbookEntries(asset);
  const isLiveHostCardMatched = Boolean(liveHostAvatar && liveHostAvatar === asset.avatar);

  const { globalSelect, chatBoundWorldbook: rawChatBoundWb } = getGlobalMountedWorldbooks(
    context,
    cachedWorldInfoSettings,
  );
  const chatBoundWorldbook = isLiveHostCardMatched ? rawChatBoundWb : '';
  const { includeNames, defaultScanDepth } = resolveHostWorldInfoScanConfig(
    context,
    cachedWorldInfoSettings,
  );

  // Cross-card isolation invariant (§2.1 item 2): NEVER scan another character's chat messages!
  const reversedChat = buildReversedChatForWorldInfo(sourceMode, {
    hostChat: isLiveHostCardMatched ? context?.chat : [],
    customText,
    includeNames,
  });

  const hits = runLocalPrimarySimulation(primaryEntries, reversedChat, defaultScanDepth);

  const primaryItems: PrimaryWorldbookInspectItem[] = primaryEntries.map((entry) => {
    const keys = Array.isArray(entry.key) ? entry.key.filter(Boolean) : [];
    const secondaryKeys = Array.isArray(entry.keysecondary)
      ? entry.keysecondary.filter(Boolean)
      : [];
    const content = entry.content ?? '';
    const hit = hits.get(entry.uid);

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
  const estimatedTokenTotal = primaryActivatedItems.reduce(
    (sum, i) => sum + estimateTokens(i.content),
    0,
  );

  const modeNote =
    sourceMode === 'custom_text'
      ? '纯只读本地主书模拟（基于自定义模拟文本 · 零宿主副作用）'
      : isLiveHostCardMatched
        ? '纯只读本地主书干跑（基于当前实机聊天楼层 · 零宿主副作用）'
        : '当前未打开该卡聊天（实机上下文仅统计常驻蓝灯；可切「模拟文本」测关键词，或进入实机试演联动真实楼层上下文与 MVU 诊断）';

  return {
    mode: 'local_primary_dry_run',
    modeNote,
    sourceMode,
    isLiveHostCardMatched,
    scannedMessageCount: reversedChat.length,
    primaryWorldbookName: primaryWbName,
    totalActivatedCount: primaryActivatedItems.length,
    totalChars: primaryTotalChars,
    estimatedTokens: estimatedTokenTotal,
    primaryActivatedCount: primaryActivatedItems.length,
    primaryTotalChars,
    mountedGlobalWorldbooks: globalSelect,
    chatBoundWorldbook,
    primaryItems,
  };
}
