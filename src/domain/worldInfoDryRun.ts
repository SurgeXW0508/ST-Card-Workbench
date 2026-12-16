import type {
  BoundAssetState,
  HostChatMessage,
  HostWorldInfoSettingsSnapshot,
  RawWorldbookEntry,
  SillyTavernContext,
  StandaloneWorldbookState,
  TavernHelperGlobal,
} from '@/types';
import { parseTemplateHeader } from './templateDirectives';
import { getCardTextField, getSortedWorldbookEntries } from './cardCatalogBuilder';
import { estimateTokens } from './promptAssembler';
import {
  parseWorldbookSlashRegex,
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
  skipReason?: string;
  groupOdds?: string[];
  warnings?: string[];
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

export interface ScanNames {
  char: string;
  user: string;
  whole?: boolean;
  sensitive?: boolean;
}

export function expandScanNames(text: string, names: ScanNames): string {
  return text.replace(/\{\{\s*(char|user)\s*\}\}/gi, (_, key: string) =>
    key.toLowerCase() === 'char' ? names.char : names.user);
}

export function matchesWorldKey(haystack: string, raw: string, entry: RawWorldbookEntry, names: ScanNames): boolean {
  const keyword = expandScanNames(raw.trim(), names);
  if (!keyword) return false;
  const pattern = parseWorldbookSlashRegex(keyword);
  if (pattern) return pattern.test(haystack);
  const sensitive = entry.caseSensitive ?? names.sensitive;
  const text = sensitive ? haystack : haystack.toLowerCase();
  const needle = sensitive ? keyword : keyword.toLowerCase();
  if (!(entry.matchWholeWords ?? names.whole) || /\s/.test(needle)) return text.includes(needle);
  const literal = needle.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
  return new RegExp('(?:^|\\W)' + literal + '(?:$|\\W)').test(text);
}

function secondaryPass(entry: RawWorldbookEntry, match: (key: string) => boolean) {
  const keys = (entry.keysecondary ?? []).filter(k => k.trim());
  if (!entry.selective || !keys.length) return true;
  switch (entry.selectiveLogic) {
    case WORLDBOOK_LOGIC.NOT_ALL: return !keys.every(match);
    case WORLDBOOK_LOGIC.NOT_ANY: return !keys.some(match);
    case WORLDBOOK_LOGIC.AND_ALL: return keys.every(match);
    default: return keys.some(match);
  }
}

interface Hit {
  status: 'activated_constant' | 'activated_keyword' | 'activated_recursive';
  matchedKeys: string[];
}

// Dry runs expose candidate probabilities, never draw a random winner or mutate host timers.
function runLocalPrimarySimulation(entries: RawWorldbookEntry[], chat: string[], depth: number,
  names: ScanNames, asset: BoundAssetState | null, persona: string) {
  const hits = new Map<number, Hit>();
  const reasons = new Map<number, string>();
  const chances = new Map<number, string[]>();
  const headers = new Map(entries.map(e => [e.uid, parseTemplateHeader(e.content ?? '')]));
  const messages = chat.map(s => expandScanNames(s, names));
  const groups = (e: RawWorldbookEntry) => (e.group ?? '').split(',').map(g => g.trim()).filter(Boolean);
  const claimed = new Set<string>();

  function scan(e: RawWorldbookEntry, recursion?: string): string {
    const directives = headers.get(e.uid)!.directives;
    if (e.disable) return '已禁用';
    if (directives.has('dont_activate') || directives.has('only_preload')) return '装饰器禁止普通激活';
    if (e.useProbability && e.probability === 0) return '激活概率为 0';
    if (recursion !== undefined && e.excludeRecursion) return reasons.get(e.uid) + '，已排除递归';
    if (e.delayUntilRecursion && recursion === undefined) return '等待递归轮次';
    if (Number(e.delayUntilRecursion) > 1) return '超出单轮递归模拟范围';
    if (e.constant || directives.has('activate') || directives.has('always_enabled')) {
      hits.set(e.uid, { status: 'activated_constant', matchedKeys: [] });
      return '';
    }
    const limit = e.scanDepth ?? depth;
    if (limit <= 0) return '扫描深度为 0，主扫和递归缓冲均为空';
    const keys = (e.key ?? []).filter(k => k.trim());
    if (!keys.length) return '未配置主关键词';
    const parts = messages.slice(0, limit);
    if (e.matchPersonaDescription) parts.push(persona);
    if (asset) {
      if (e.matchCharacterDescription) parts.push(getCardTextField(asset.card, 'description'));
      if (e.matchCharacterPersonality) parts.push(getCardTextField(asset.card, 'personality'));
      if (e.matchCharacterDepthPrompt) parts.push(getCardTextField(asset.card, 'depth_prompt'));
      if (e.matchScenario) parts.push(getCardTextField(asset.card, 'scenario'));
      if (e.matchCreatorNotes) parts.push(getCardTextField(asset.card, 'creator_notes'));
    }
    if (recursion) parts.push(recursion);
    const text = expandScanNames(parts.filter(Boolean).join('\n'), names);
    if (!text) return '扫描范围内无文本';
    const match = (key: string) => matchesWorldKey(text, key, e, names);
    const matchedKeys = keys.filter(match);
    if (!matchedKeys.length) return '扫描范围内未命中主词';
    if (!secondaryPass(e, match)) return '副词条件未满足（' + ['AND_ANY', 'NOT_ALL', 'NOT_ANY', 'AND_ALL'][e.selectiveLogic] + '）';
    hits.set(e.uid, { status: recursion === undefined ? 'activated_keyword' : 'activated_recursive', matchedKeys });
    return '';
  }

  function pass(recursion?: string) {
    const pools = new Map<string, RawWorldbookEntry[]>();
    for (const e of entries) {
      if (hits.has(e.uid) || chances.has(e.uid)) continue;
      const reason = scan(e, recursion);
      if (reason) { reasons.set(e.uid, reason); continue; }
      reasons.delete(e.uid);
      for (const g of new Set(groups(e))) {
        const pool = pools.get(g) ?? [];
        pool.push(e);
        pools.set(g, pool);
      }
    }
    // Resolve deterministic exclusions before computing odds or claiming groups.
    // A candidate rejected in any group must not reserve its other groups.
    const reject = (e: RawWorldbookEntry, g: string) => {
      hits.delete(e.uid);
      chances.set(e.uid, [g + ' 0%']);
      reasons.set(e.uid, '互斥组 ' + g + (claimed.has(g) ? ' 已在主扫激活' : ' 被高优先级或权重排除'));
    };
    for (const [g, pool] of pools) {
      if (claimed.has(g)) for (const e of pool) reject(e, g);
    }
    const winners = new Map<string, RawWorldbookEntry>();
    const overrides = entries.filter(e => e.groupOverride && hits.has(e.uid) && !chances.has(e.uid))
      .sort((a, b) => b.order - a.order || a.uid - b.uid);
    for (const e of overrides) {
      const keys = groups(e);
      const blocked = keys.find(g => winners.has(g));
      if (blocked) reject(e, blocked);
      else for (const g of keys) winners.set(g, e);
    }
    for (const [g, winner] of winners) {
      for (const e of pools.get(g) ?? []) {
        if (e !== winner && hits.has(e.uid)) reject(e, g);
      }
    }
    const weight = (e: RawWorldbookEntry) => Math.max(0, e.groupWeight ?? 100);
    for (const [g, pool] of pools) {
      if (pool.some(e => hits.has(e.uid) && weight(e) > 0)) {
        for (const e of pool) if (hits.has(e.uid) && !weight(e)) reject(e, g);
      }
    }
    for (const [g, rawPool] of pools) {
      const pool = rawPool.filter(e => hits.has(e.uid));
      if (!pool.length) continue;
      claimed.add(g);
      const total = pool.reduce((sum, e) => sum + weight(e), 0);
      for (const e of pool) {
        const pct = total ? 100 * weight(e) / total : 100 / pool.length;
        chances.set(e.uid, [...(chances.get(e.uid) ?? []), g + ' ' + Number(pct.toFixed(2)) + '%']);
      }
    }
  }
  pass();
  const buffer = entries.filter(e => hits.has(e.uid) && !e.preventRecursion)
    .map(e => headers.get(e.uid)!.body).filter(Boolean).join('\n');
  if (buffer) pass(buffer);
  return { hits, reasons, chances, headers };
}

export interface RunWorldInfoDryRunParams {
  asset: BoundAssetState;
  context: SillyTavernContext | null;
  liveHostAvatar: string | null;
  sourceMode: WorldInfoDryRunSourceMode;
  customText?: string;
  singleMessage?: boolean;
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
  const reversedChat = params.singleMessage && sourceMode === 'custom_text'
    ? (customText?.trim() ? [customText] : [])
    : buildReversedChatForWorldInfo(sourceMode, {
    hostChat: isLiveHostCardMatched ? context?.chat : [],
    customText,
    includeNames,
  });

  const { hits, reasons, chances, headers } = runLocalPrimarySimulation(primaryEntries, reversedChat, defaultScanDepth, {
    char: getCardTextField(asset.card, 'name') || asset.avatar.replace(/\.png$/i, ''),
    user: context?.name1 || 'User',
    whole: cachedWorldInfoSettings?.whole ?? context?.worldInfoSettings?.world_info_match_whole_words,
    sensitive: cachedWorldInfoSettings?.sensitive ?? context?.worldInfoSettings?.world_info_case_sensitive,
  }, asset, context?.powerUserSettings?.persona_description ?? '');

  const primaryItems: PrimaryWorldbookInspectItem[] = primaryEntries.map((entry) => {
    const keys = Array.isArray(entry.key) ? entry.key.filter(Boolean) : [];
    const secondaryKeys = Array.isArray(entry.keysecondary)
      ? entry.keysecondary.filter(Boolean)
      : [];
    const header = headers.get(entry.uid)!;
    const content = header.body;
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
      slotBadge: formatWorldInfoSlotBadge(entry.position, entry.depth, entry.outletName),
      position: entry.position,
      depth: entry.depth,
      role: entry.role,
      order: entry.order,
      constant: Boolean(entry.constant),
      disable: Boolean(entry.disable),
      keys,
      secondaryKeys,
      matchedKeys: hit?.matchedKeys ?? [],
      skipReason: reasons.get(entry.uid),
      groupOdds: chances.get(entry.uid),
      warnings: [...header.warnings, ...(header.directives.has('if') ? ['@@if 动态条件未执行，仅展示候选'] : [])],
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

export interface RunStandaloneWorldbookDryRunParams {
  standaloneWorldbook: StandaloneWorldbookState;
  context: SillyTavernContext | null;
  customText?: string;
  singleMessage?: boolean;
  cachedWorldInfoSettings?: HostWorldInfoSettingsSnapshot | null;
}

/**
 * Pure read-only standalone worldbook dry-run (Phase 7B):
 * - Zero fake RawCharacterCard, zero host side effects, scans only the provided custom text.
 */
export async function runStandaloneWorldbookDryRun(
  params: RunStandaloneWorldbookDryRunParams,
): Promise<WorldInfoDryRunReport> {
  const { standaloneWorldbook, context, customText, cachedWorldInfoSettings } = params;
  const primaryWbName = standaloneWorldbook.worldbookName || '';
  const rawEntries =
    standaloneWorldbook.status === 'loaded' && standaloneWorldbook.worldbook
      ? Object.values(standaloneWorldbook.worldbook.entries ?? {})
          .filter((e): e is RawWorldbookEntry => Boolean(e && typeof e === 'object'))
          .sort((a, b) => (a.uid ?? 0) - (b.uid ?? 0))
      : [];

  const { globalSelect } = getGlobalMountedWorldbooks(context, cachedWorldInfoSettings);
  const { includeNames, defaultScanDepth } = resolveHostWorldInfoScanConfig(
    context,
    cachedWorldInfoSettings,
  );

  const reversedChat = params.singleMessage
    ? customText?.trim()
      ? [customText]
      : []
    : buildReversedChatForWorldInfo('custom_text', {
        customText,
        includeNames,
      });

  const { hits, reasons, chances, headers } = runLocalPrimarySimulation(
    rawEntries,
    reversedChat,
    defaultScanDepth,
    {
      char: '',
      user: context?.name1 || 'User',
      whole: cachedWorldInfoSettings?.whole ?? context?.worldInfoSettings?.world_info_match_whole_words,
      sensitive:
        cachedWorldInfoSettings?.sensitive ?? context?.worldInfoSettings?.world_info_case_sensitive,
    },
    null,
    context?.powerUserSettings?.persona_description ?? '',
  );

  const primaryItems: PrimaryWorldbookInspectItem[] = rawEntries.map((entry) => {
    const keys = Array.isArray(entry.key) ? entry.key.filter(Boolean) : [];
    const secondaryKeys = Array.isArray(entry.keysecondary)
      ? entry.keysecondary.filter(Boolean)
      : [];
    const header = headers.get(entry.uid)!;
    const content = header.body;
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
      slotBadge: formatWorldInfoSlotBadge(entry.position, entry.depth, entry.outletName),
      position: entry.position,
      depth: entry.depth,
      role: entry.role,
      order: entry.order,
      constant: Boolean(entry.constant),
      disable: Boolean(entry.disable),
      keys,
      secondaryKeys,
      matchedKeys: hit?.matchedKeys ?? [],
      skipReason: reasons.get(entry.uid),
      groupOdds: chances.get(entry.uid),
      warnings: [
        ...header.warnings,
        ...(header.directives.has('if') ? ['@@if 动态条件未执行，仅展示候选'] : []),
      ],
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

  return {
    mode: 'local_primary_dry_run',
    modeNote: '纯只读本地独立世界书模拟（基于模拟文本 · 零宿主副作用）',
    sourceMode: 'custom_text',
    isLiveHostCardMatched: false,
    scannedMessageCount: reversedChat.length,
    primaryWorldbookName: primaryWbName,
    totalActivatedCount: primaryActivatedItems.length,
    totalChars: primaryTotalChars,
    estimatedTokens: estimatedTokenTotal,
    primaryActivatedCount: primaryActivatedItems.length,
    primaryTotalChars,
    mountedGlobalWorldbooks: globalSelect,
    chatBoundWorldbook: '',
    primaryItems,
  };
}
