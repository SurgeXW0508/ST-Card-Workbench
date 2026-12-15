import type {
  BoundAssetState,
  CharacterListItem,
  HostWorldInfoSettingsSnapshot,
  RawCharacterCard,
  RawWorldbookData,
  SillyTavernContext,
  StandaloneWorldbookState,
} from '@/types';
import { deepClone, DEFAULT_UNSET_SENTINEL } from '@/domain/diffEngine';
import { computeFingerprint } from '@/domain/fingerprint';
import {
  convertCharacterBookFallback,
  getUtf8ByteLength,
  MAX_WORLDBOOK_NAME_UTF8_BYTES,
  sanitizeWorldbookName,
  truncateUtf8Bytes,
} from '@/domain/worldbookDefaults';
import { getHostContext, getHostRequestHeaders } from './hostContext';

export interface HostAssetBridgeDeps {
  fetchImpl?: typeof fetch;
  getContext?: () => SillyTavernContext | null;
}

export interface HostAssetEventHandlers {
  onCharacterRenamed?: (oldAvatar: string, newAvatar: string) => void;
  onCharacterDeleted?: (avatar: string) => void;
  onCharacterEditedExternal?: (avatar: string) => void;
  onWorldbookUpdatedExternal?: (name: string) => void;
}

export interface CreateCharacterCardParams {
  name: string;
  description?: string;
  first_mes?: string;
  creator?: string;
  creator_notes?: string;
  character_version?: string;
  alternate_greetings?: string[];
  world?: string;
}

export type FreshCardReadResult =
  | { status: 'ok'; card: RawCharacterCard }
  | { status: 'missing' };

export type FreshWorldbookReadResult =
  | { status: 'ok'; worldbook: RawWorldbookData }
  | { status: 'missing' };

export type FreshBoundAssetResult =
  | { status: 'ok'; asset: BoundAssetState }
  | { status: 'card_missing' };

export type DuplicateCardResult =
  | { status: 'ok'; avatar: string }
  | { status: 'source_missing' };

export const UNCONFIRMED_READBACK_PREFIX = '写入请求已发出但回读确认失败';

/**
 * Thrown when a host write request itself returned normally, but the immediately following
 * read-back verification failed (e.g. HTTP 503, transport error, invalid JSON) leaving disk
 * state unconfirmed (P1-2). Callers convert affected items into existing `conflict` state to
 * prevent blind duplicate retries of non-idempotent add ops.
 */
export class PostWriteReadbackError extends Error {
  public readonly isPostWriteReadbackUnconfirmed = true;

  constructor(message: string) {
    super(message);
    this.name = 'PostWriteReadbackError';
  }
}

export function isPostWriteReadbackError(err: unknown): err is PostWriteReadbackError {
  return Boolean(
    err &&
      typeof err === 'object' &&
      (err as { isPostWriteReadbackUnconfirmed?: unknown }).isPostWriteReadbackUnconfirmed === true,
  );
}

const SELF_WRITE_GRACE_MS = 2000;

/**
 * Strips redundant `json_data` mirror before computing card fingerprints so fingerprint
 * comparisons stay deterministic across SillyTavern versions.
 */
export function stripRedundantJsonData(card: RawCharacterCard): RawCharacterCard {
  const copy = deepClone(card);
  if ('json_data' in copy) {
    delete copy.json_data;
  }
  return copy;
}

/**
 * Native lossless SillyTavern asset IO bridge.
 * Strictly avoids `window.TavernHelper` card/worldbook write paths and `/api/characters/edit`:
 * - Explicit case-sensitive `avatar` addressing (never `'current'` or display name).
 * - Always fresh-reads card & worldbook from server endpoints (never relies on shallow host memory).
 * - Uses `/api/characters/merge-attributes` for lossless card updates + post-write host sync.
 * - Uses `saveWorldInfo(..., true)` + immediate `/api/worldinfo/get` read-back fingerprint check.
 */
export class HostAssetBridge {
  private readonly fetchImpl: typeof fetch;
  private readonly getContextFn: () => SillyTavernContext | null;
  private readonly activeCardWrites = new Map<string, number>();
  private readonly recentCardWriteUntil = new Map<string, number>();
  private readonly activeWorldbookWrites = new Map<string, number>();
  private readonly recentWorldbookWriteUntil = new Map<string, number>();
  private cachedWorldInfoSettings: HostWorldInfoSettingsSnapshot | null = null;

  constructor(deps: HostAssetBridgeDeps = {}) {
    this.fetchImpl = deps.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.getContextFn = deps.getContext ?? getHostContext;
  }

  private getContext(): SillyTavernContext | null {
    return this.getContextFn();
  }

  public getLiveContext(): SillyTavernContext | null {
    return this.getContextFn();
  }

  public getFetchImpl(): typeof fetch {
    return this.fetchImpl;
  }

  public getCachedWorldInfoSettings(): HostWorldInfoSettingsSnapshot | null {
    if (!this.cachedWorldInfoSettings) return null;
    return {
      globalSelect: [...this.cachedWorldInfoSettings.globalSelect],
      ...(this.cachedWorldInfoSettings.includeNames !== undefined
        ? { includeNames: this.cachedWorldInfoSettings.includeNames }
        : {}),
      ...(this.cachedWorldInfoSettings.depth !== undefined
        ? { depth: this.cachedWorldInfoSettings.depth }
        : {}),
    };
  }

  private buildJsonHeaders(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      ...getHostRequestHeaders(this.getContext()),
    };
  }

  /**
   * Losslessly updates only a character's `chat` pointer via `/api/characters/merge-attributes`
   * and syncs the matching in-memory `context.characters[idx].chat` without ever calling
   * `/api/characters/edit` or triggering UI form reloads (§2.1).
   */
  public async updateCharacterChatPointer(avatar: string, chatName: string): Promise<void> {
    if (!avatar || typeof avatar !== 'string') {
      throw new Error('更新角色聊天指针失败：缺少 avatar 标识');
    }
    this.beginCardWrite(avatar);
    try {
      const response = await this.fetchImpl('/api/characters/merge-attributes', {
        method: 'POST',
        headers: this.buildJsonHeaders(),
        body: JSON.stringify({
          avatar,
          chat: chatName,
        }),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(
          `更新角色「${avatar}」聊天指针失败（HTTP ${response.status}${detail ? `: ${detail.slice(0, 140)}` : ''}）`,
        );
      }
      const ctx = this.getContext();
      if (Array.isArray(ctx?.characters)) {
        const idx = ctx.characters.findIndex((c) => c?.avatar === avatar);
        if (idx >= 0 && ctx.characters[idx]) {
          ctx.characters[idx].chat = chatName;
        }
      }
    } finally {
      this.endCardWrite(avatar);
    }
  }

  public getUnsetSentinel(): string {
    const ctx = this.getContext();
    return typeof ctx?.constants?.unset === 'string' && ctx.constants.unset
      ? ctx.constants.unset
      : DEFAULT_UNSET_SENTINEL;
  }

  private beginCardWrite(avatar: string): void {
    this.activeCardWrites.set(avatar, (this.activeCardWrites.get(avatar) ?? 0) + 1);
  }

  private endCardWrite(avatar: string): void {
    const cur = (this.activeCardWrites.get(avatar) ?? 1) - 1;
    if (cur <= 0) {
      this.activeCardWrites.delete(avatar);
    } else {
      this.activeCardWrites.set(avatar, cur);
    }
    this.recentCardWriteUntil.set(avatar, Date.now() + SELF_WRITE_GRACE_MS);
  }

  private isSelfCardWrite(avatar: string): boolean {
    if ((this.activeCardWrites.get(avatar) ?? 0) > 0) return true;
    const until = this.recentCardWriteUntil.get(avatar) ?? 0;
    return Date.now() <= until;
  }

  private beginWorldbookWrite(name: string): void {
    this.activeWorldbookWrites.set(name, (this.activeWorldbookWrites.get(name) ?? 0) + 1);
  }

  private endWorldbookWrite(name: string): void {
    const cur = (this.activeWorldbookWrites.get(name) ?? 1) - 1;
    if (cur <= 0) {
      this.activeWorldbookWrites.delete(name);
    } else {
      this.activeWorldbookWrites.set(name, cur);
    }
    this.recentWorldbookWriteUntil.set(name, Date.now() + SELF_WRITE_GRACE_MS);
  }

  private isSelfWorldbookWrite(name: string): boolean {
    if ((this.activeWorldbookWrites.get(name) ?? 0) > 0) return true;
    const until = this.recentWorldbookWriteUntil.get(name) ?? 0;
    return Date.now() <= until;
  }

  /**
   * Lists host characters using ONLY lightweight fields from `context.characters`.
   * NEVER fetches full character payloads during search/browse.
   */
  public listCharactersLight(): CharacterListItem[] {
    const ctx = this.getContext();
    const list = ctx?.characters;
    if (!Array.isArray(list)) return [];

    const out: CharacterListItem[] = [];
    for (const ch of list) {
      if (!ch || typeof ch !== 'object' || typeof ch.avatar !== 'string' || !ch.avatar) {
        continue;
      }
      const tagsRaw = Array.isArray(ch.tags)
        ? ch.tags
        : Array.isArray(ch.data?.tags)
          ? ch.data.tags
          : [];
      out.push({
        avatar: ch.avatar,
        name: typeof ch.name === 'string' && ch.name.trim()
          ? ch.name
          : (typeof ch.data?.name === 'string' && ch.data.name.trim() ? ch.data.name : ch.avatar),
        tags: tagsRaw.filter((t): t is string => typeof t === 'string'),
        creator: typeof ch.data?.creator === 'string' ? ch.data.creator : '',
      });
    }
    return out;
  }

  /**
   * Returns the currently open non-group host character, or `null` in home/group views.
   */
  public getActiveHostCharacter(): { avatar: string; name: string } | null {
    const ctx = this.getContext();
    if (!ctx) return null;
    if (ctx.groupId) return null;
    if (ctx.characterId === undefined || ctx.characterId === null || ctx.characterId === '') {
      return null;
    }
    const idx = Number(ctx.characterId);
    if (!Number.isInteger(idx) || idx < 0 || !Array.isArray(ctx.characters)) {
      return null;
    }
    const ch = ctx.characters[idx];
    if (!ch || typeof ch.avatar !== 'string' || !ch.avatar) {
      return null;
    }
    return {
      avatar: ch.avatar,
      name: typeof ch.name === 'string' && ch.name.trim() ? ch.name : ch.avatar,
    };
  }

  public isActiveHostCharacter(avatar: string): boolean {
    const active = this.getActiveHostCharacter();
    return Boolean(active && active.avatar === avatar);
  }

  /**
   * Direct fresh server read of a single character card via `/api/characters/get`.
   * Ignores shallow host memory objects completely.
   */
  public async readFreshCharacter(avatar: string): Promise<FreshCardReadResult> {
    if (!avatar || typeof avatar !== 'string') {
      return { status: 'missing' };
    }

    const response = await this.fetchImpl('/api/characters/get', {
      method: 'POST',
      headers: this.buildJsonHeaders(),
      body: JSON.stringify({ avatar_url: avatar }),
    });

    if (response.status === 404) {
      return { status: 'missing' };
    }

    if (!response.ok) {
      throw new Error(`读取角色卡「${avatar}」失败（HTTP ${response.status}）`);
    }

    const text = await response.text();
    if (!text.trim()) {
      return { status: 'missing' };
    }

    const parsed = JSON.parse(text) as RawCharacterCard;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`角色卡「${avatar}」返回了无效 JSON 结构`);
    }
    if (typeof parsed.avatar !== 'string' || !parsed.avatar) {
      parsed.avatar = avatar;
    }
    return { status: 'ok', card: parsed };
  }

  /**
   * Returns server-authoritative worldbook names (P1-1):
   * - When `refresh !== false` (default): queries `POST /api/settings/get` directly and strictly
   *   validates HTTP 2xx and a valid `world_names` array—NEVER falling back to SillyTavern's
   *   `updateWorldInfoList()` / `getWorldInfoNames()` cache which silently retains stale names on error.
   * - When `refresh === false`: may read in-memory host cache if available, otherwise queries server.
   */
  private extractWorldInfoSettingsFromPayload(
    payload: Record<string, unknown>,
  ): HostWorldInfoSettingsSnapshot | null {
    let candidate: Record<string, unknown> | null = null;

    if (
      payload.world_info_settings &&
      typeof payload.world_info_settings === 'object' &&
      !Array.isArray(payload.world_info_settings)
    ) {
      candidate = payload.world_info_settings as Record<string, unknown>;
    } else if (payload.settings !== undefined) {
      let parsedSettings: Record<string, unknown> | null = null;
      if (typeof payload.settings === 'string' && payload.settings.trim()) {
        try {
          const obj = JSON.parse(payload.settings) as unknown;
          if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
            parsedSettings = obj as Record<string, unknown>;
          }
        } catch {
          parsedSettings = null;
        }
      } else if (
        payload.settings &&
        typeof payload.settings === 'object' &&
        !Array.isArray(payload.settings)
      ) {
        parsedSettings = payload.settings as Record<string, unknown>;
      }

      if (parsedSettings) {
        if (
          parsedSettings.world_info_settings &&
          typeof parsedSettings.world_info_settings === 'object' &&
          !Array.isArray(parsedSettings.world_info_settings)
        ) {
          candidate = parsedSettings.world_info_settings as Record<string, unknown>;
        } else if (
          'world_info' in parsedSettings ||
          'world_info_include_names' in parsedSettings ||
          'world_info_depth' in parsedSettings
        ) {
          candidate = parsedSettings;
        }
      }
    }

    if (!candidate) return null;

    const wiObj =
      candidate.world_info &&
      typeof candidate.world_info === 'object' &&
      !Array.isArray(candidate.world_info)
        ? (candidate.world_info as Record<string, unknown>)
        : null;

    const rawGlobal = Array.isArray(wiObj?.globalSelect)
      ? wiObj.globalSelect
      : Array.isArray(candidate.globalSelect)
        ? candidate.globalSelect
        : null;

    const includeNames =
      typeof candidate.world_info_include_names === 'boolean'
        ? candidate.world_info_include_names
        : typeof wiObj?.includeNames === 'boolean'
          ? wiObj.includeNames
          : undefined;

    const rawDepth = candidate.world_info_depth ?? wiObj?.depth;
    const depthNum =
      typeof rawDepth === 'number'
        ? rawDepth
        : typeof rawDepth === 'string' && rawDepth.trim() !== ''
          ? Number(rawDepth)
          : NaN;
    const depth = Number.isFinite(depthNum) && depthNum > 0 ? depthNum : undefined;

    const whole = candidate.world_info_match_whole_words;
    const sensitive = candidate.world_info_case_sensitive;
    if (rawGlobal === null && includeNames === undefined && depth === undefined && whole === undefined && sensitive === undefined) {
      return null;
    }

    return {
      globalSelect: Array.isArray(rawGlobal)
        ? rawGlobal.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : [],
      ...(includeNames !== undefined ? { includeNames } : {}),
      ...(depth !== undefined ? { depth } : {}),
      ...(typeof whole === 'boolean' ? { whole } : {}),
      ...(typeof sensitive === 'boolean' ? { sensitive } : {}),
    };
  }

  public async listWorldbookNames(options: { refresh?: boolean } = {}): Promise<string[]> {
    const ctx = this.getContext();
    const shouldRefresh = options.refresh !== false;

    if (!shouldRefresh && typeof ctx?.getWorldInfoNames === 'function') {
      const cached = ctx.getWorldInfoNames();
      if (Array.isArray(cached)) {
        return cached.filter((n): n is string => typeof n === 'string');
      }
    }

    const response = await this.fetchImpl('/api/settings/get', {
      method: 'POST',
      headers: this.buildJsonHeaders(),
      body: JSON.stringify({}),
    });
    if (!response.ok) {
      throw new Error(`获取服务端世界书列表失败（HTTP ${response.status}），已中止以避免误覆盖同名世界书`);
    }

    let payload: Record<string, unknown> | null = null;
    try {
      const parsed = (await response.json()) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      throw new Error('服务端世界书列表返回了无效 JSON，已中止操作');
    }

    if (!payload || !Array.isArray(payload.world_names)) {
      throw new Error('服务端响应缺少有效的 world_names 列表，已中止操作');
    }

    const parsedWiSettings = this.extractWorldInfoSettingsFromPayload(payload);
    if (parsedWiSettings) {
      this.cachedWorldInfoSettings = parsedWiSettings;
    }

    return payload.world_names.filter((n): n is string => typeof n === 'string');
  }

  /**
   * Direct fresh server read of a worldbook via `/api/worldinfo/get`.
   * Verified SillyTavern quirk: `/api/worldinfo/get` returns `{ entries: {} }` even when the file
   * does NOT exist (`allowDummy = true`), so we ALWAYS verify exact name presence first!
   */
  public async readFreshWorldbook(
    name: string,
    options: { knownNames?: readonly string[] } = {},
  ): Promise<FreshWorldbookReadResult> {
    if (!name || typeof name !== 'string') {
      return { status: 'missing' };
    }

    const knownNames = options.knownNames ?? (await this.listWorldbookNames({ refresh: true }));
    if (!knownNames.includes(name)) {
      return { status: 'missing' };
    }

    const response = await this.fetchImpl('/api/worldinfo/get', {
      method: 'POST',
      headers: this.buildJsonHeaders(),
      body: JSON.stringify({ name }),
    });

    if (response.status === 404) {
      return { status: 'missing' };
    }
    if (!response.ok) {
      throw new Error(`读取世界书「${name}」失败（HTTP ${response.status}）`);
    }

    const parsed = (await response.json()) as RawWorldbookData;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`世界书「${name}」返回了无效结构`);
    }
    if (!parsed.entries || typeof parsed.entries !== 'object') {
      parsed.entries = {};
    }
    return { status: 'ok', worldbook: parsed };
  }

  /**
   * Freshly loads a bound character card + its primary worldbook (if bound) and computes
   * pure-JS SHA-256 fingerprints.
   */
  public async readFreshBoundAsset(avatar: string): Promise<FreshBoundAssetResult> {
    const cardResult = await this.readFreshCharacter(avatar);
    if (cardResult.status === 'missing') {
      return { status: 'card_missing' };
    }

    const card = cardResult.card;
    const rawWorldName = card.data?.extensions?.world;
    const primaryWorldbookName = typeof rawWorldName === 'string' ? rawWorldName.trim() : '';

    const cardFingerprint = computeFingerprint(stripRedundantJsonData(card));

    if (!primaryWorldbookName) {
      return {
        status: 'ok',
        asset: {
          avatar,
          card,
          primaryWorldbookName: '',
          primaryWorldbookStatus: 'none',
          worldbook: null,
          cardFingerprint,
          worldbookFingerprint: null,
          loadedAt: Date.now(),
          externalModified: false,
        },
      };
    }

    const wbResult = await this.readFreshWorldbook(primaryWorldbookName);
    if (wbResult.status === 'missing') {
      return {
        status: 'ok',
        asset: {
          avatar,
          card,
          primaryWorldbookName,
          primaryWorldbookStatus: 'missing',
          worldbook: null,
          cardFingerprint,
          worldbookFingerprint: null,
          loadedAt: Date.now(),
          externalModified: false,
        },
      };
    }

    return {
      status: 'ok',
      asset: {
        avatar,
        card,
        primaryWorldbookName,
        primaryWorldbookStatus: 'loaded',
        worldbook: wbResult.worldbook,
        cardFingerprint,
        worldbookFingerprint: computeFingerprint(wbResult.worldbook),
        loadedAt: Date.now(),
        externalModified: false,
      },
    };
  }

  /**
   * Phase 7B (§4.1): Direct fresh server read of a standalone worldbook with ZERO `/api/characters/*` requests.
   * Always preserves `worldbookName` when missing so callers display retry/rebind/recreate instead of silently unbinding.
   */
  public async readFreshStandaloneWorldbook(
    worldbookName: string,
  ): Promise<StandaloneWorldbookState> {
    const cleanName = typeof worldbookName === 'string' ? worldbookName.trim() : '';
    if (!cleanName) {
      return {
        worldbookName: '',
        status: 'none',
        worldbook: null,
        worldbookFingerprint: null,
        loadedAt: Date.now(),
        externalModified: false,
      };
    }

    const wbResult = await this.readFreshWorldbook(cleanName);
    if (wbResult.status === 'missing') {
      return {
        worldbookName: cleanName,
        status: 'missing',
        worldbook: null,
        worldbookFingerprint: null,
        loadedAt: Date.now(),
        externalModified: false,
      };
    }

    return {
      worldbookName: cleanName,
      status: 'loaded',
      worldbook: wbResult.worldbook,
      worldbookFingerprint: computeFingerprint(wbResult.worldbook),
      loadedAt: Date.now(),
      externalModified: false,
    };
  }

  /**
   * Losslessly merges character card attributes via `/api/characters/merge-attributes`
   * (single-card mode), then syncs host memory via `getOneCharacter`, emits `CHARACTER_EDITED`,
   * and safely refreshes the active native editor form ONLY if this exact card is currently open.
   */
  public async mergeCharacterAttributes(
    avatar: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    this.beginCardWrite(avatar);
    try {
      const response = await this.fetchImpl('/api/characters/merge-attributes', {
        method: 'POST',
        headers: this.buildJsonHeaders(),
        body: JSON.stringify({
          ...payload,
          avatar,
        }),
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(
          `写入角色卡「${avatar}」失败（HTTP ${response.status}${detail ? `: ${detail.slice(0, 160)}` : ''}）`,
        );
      }

      const ctxAfterFetch = this.getContext();
      if (typeof ctxAfterFetch?.getOneCharacter === 'function') {
        await ctxAfterFetch.getOneCharacter(avatar);
      }

      const ctxForEmit = this.getContext();
      const emitIdx = Array.isArray(ctxForEmit?.characters)
        ? ctxForEmit.characters.findIndex((c) => c?.avatar === avatar)
        : -1;

      if (emitIdx >= 0 && ctxForEmit) {
        const editedEvent =
          ctxForEmit.eventTypes?.CHARACTER_EDITED ??
          ctxForEmit.event_types?.CHARACTER_EDITED ??
          'character_edited';
        await ctxForEmit.eventSource?.emit?.(editedEvent, {
          detail: { id: emitIdx, character: ctxForEmit.characters?.[emitIdx] },
        });
      }

      // §2.7: Re-read live host context AFTER all awaits before deciding whether to refresh
      // the native character editor form—never yank host UI back if user switched cards mid-write!
      const liveCtx = this.getContext();
      if (
        liveCtx &&
        !liveCtx.groupId &&
        liveCtx.characterId !== undefined &&
        liveCtx.characterId !== null &&
        liveCtx.characterId !== '' &&
        Array.isArray(liveCtx.characters) &&
        typeof liveCtx.selectCharacterById === 'function'
      ) {
        const liveIdx = Number(liveCtx.characterId);
        const liveChar = Number.isInteger(liveIdx) ? liveCtx.characters[liveIdx] : undefined;
        if (liveChar && liveChar.avatar === avatar) {
          await liveCtx.selectCharacterById(liveIdx, { switchMenu: false });
        }
      }
    } finally {
      this.endCardWrite(avatar);
    }
  }

  /**
   * Writes a worldbook via host `saveWorldInfo(name, deepClone, true)` (syncing host cache
   * and emitting `WORLDINFO_UPDATED`), then ALWAYS reads back `/api/worldinfo/get` and verifies
   * the SHA-256 fingerprint because SillyTavern's `saveWorldInfo` does not check `response.ok`.
   */
  public async saveWorldbookVerified(
    name: string,
    data: RawWorldbookData,
  ): Promise<{ worldbook: RawWorldbookData; fingerprint: string }> {
    const clone = deepClone(data);
    if (!clone.entries || typeof clone.entries !== 'object') {
      clone.entries = {};
    }
    const expectedFingerprint = computeFingerprint(clone);

    this.beginWorldbookWrite(name);
    try {
      const ctx = this.getContext();
      if (typeof ctx?.saveWorldInfo === 'function') {
        await ctx.saveWorldInfo(name, clone, true);
      } else {
        const saveResp = await this.fetchImpl('/api/worldinfo/edit', {
          method: 'POST',
          headers: this.buildJsonHeaders(),
          body: JSON.stringify({ name, data: clone }),
        });
        if (!saveResp.ok) {
          throw new Error(`保存世界书「${name}」失败（HTTP ${saveResp.status}）`);
        }
      }

      // Mandatory read-back verification against server disk state.
      // Once the save request above returned normally, any transport/HTTP/parse failure here leaves
      // disk state unconfirmed -> throw PostWriteReadbackError so callers convert ops to `conflict`.
      let verifyResp: Response;
      try {
        verifyResp = await this.fetchImpl('/api/worldinfo/get', {
          method: 'POST',
          headers: this.buildJsonHeaders(),
          body: JSON.stringify({ name }),
        });
      } catch (err) {
        throw new PostWriteReadbackError(
          `世界书「${name}」写后回读网络异常（${err instanceof Error ? err.message : String(err)}）`,
        );
      }

      if (!verifyResp.ok) {
        throw new PostWriteReadbackError(
          `世界书「${name}」写后回读失败（HTTP ${verifyResp.status}）`,
        );
      }

      let readBack: RawWorldbookData;
      try {
        readBack = (await verifyResp.json()) as RawWorldbookData;
      } catch (err) {
        throw new PostWriteReadbackError(
          `世界书「${name}」写后回读 JSON 解析失败（${err instanceof Error ? err.message : String(err)}）`,
        );
      }

      if (!readBack || typeof readBack !== 'object' || !readBack.entries) {
        throw new PostWriteReadbackError(`世界书「${name}」回读数据格式无效，写入未确认`);
      }

      let actualFingerprint: string;
      try {
        actualFingerprint = computeFingerprint(readBack);
      } catch (err) {
        throw new PostWriteReadbackError(
          `世界书「${name}」写后回读校验异常（${err instanceof Error ? err.message : String(err)}）`,
        );
      }

      if (actualFingerprint !== expectedFingerprint) {
        throw new Error(
          `世界书「${name}」写后回读指纹校验不一致，写入可能已被拒绝或失败`,
        );
      }

      ctx?.reloadWorldInfoEditor?.(name);
      return { worldbook: readBack, fingerprint: actualFingerprint };
    } finally {
      this.endWorldbookWrite(name);
    }
  }

  /**
   * Creates a brand-new worldbook with pre-write filename sanitization and case-insensitive
   * collision deduplication (P1-1):
   * - When `autoSanitize` is false (default, user-entered custom names): rejects any input that
   *   contains illegal filename characters, control chars, trailing dots, or reserved names BEFORE
   *   ever calling `/api/worldinfo/edit` so host sanitization cannot overwrite an existing file.
   * - When `autoSanitize` is true (auto-derived default names like `<cardName>_WB`): sanitizes to
   *   a safe non-empty base name first, then deduplicates against both raw and sanitized host names.
   */
  public async createUniqueWorldbook(
    requestedBaseName: string,
    initialData: RawWorldbookData = { entries: {} },
    options: { autoSanitize?: boolean; onCreateDispatched?: (name: string) => void } = {},
  ): Promise<{ name: string; worldbook: RawWorldbookData; fingerprint: string }> {
    const rawTrimmed = typeof requestedBaseName === 'string' ? requestedBaseName.trim() : '';
    const sanitizedInput = sanitizeWorldbookName(rawTrimmed);

    let safeBase: string;
    if (options.autoSanitize) {
      safeBase = sanitizedInput || 'Workbench_WB';
    } else {
      if (!rawTrimmed) {
        throw new Error('世界书名称不能为空，请输入合法名称。');
      }
      if (!sanitizedInput || sanitizedInput !== rawTrimmed) {
        throw new Error(
          `世界书名称「${rawTrimmed}」包含非法文件名字符（如 / ? < > \\ : * | "、控制字符、末尾点号、保留设备名或超长），已拒绝创建以防止服务端清洗后覆盖已有世界书。请修改为合法名称（例如：${sanitizedInput || 'Workbench_WB'}）。`,
        );
      }
      safeBase = sanitizedInput;
    }

    const existingNames = await this.listWorldbookNames({ refresh: true });
    const lowerCollisionSet = new Set<string>();
    for (const existing of existingNames) {
      lowerCollisionSet.add(existing.toLowerCase());
      const sanitizedExisting = sanitizeWorldbookName(existing);
      if (sanitizedExisting) {
        lowerCollisionSet.add(sanitizedExisting.toLowerCase());
      }
    }

    const MAX_DEDUP_ATTEMPTS = 1000;
    let candidate = safeBase;
    let suffix = 2;
    let attempts = 0;
    while (
      lowerCollisionSet.has(candidate.toLowerCase()) ||
      sanitizeWorldbookName(candidate) !== candidate
    ) {
      if (attempts >= MAX_DEDUP_ATTEMPTS) {
        throw new Error(
          `世界书「${safeBase}」去重尝试超过 ${MAX_DEDUP_ATTEMPTS} 次仍无法生成唯一名称，已中止创建`,
        );
      }
      attempts++;
      const suffixTag = `_${suffix}`;
      const maxStemBytes = Math.max(1, MAX_WORLDBOOK_NAME_UTF8_BYTES - getUtf8ByteLength(suffixTag));
      const truncatedStem =
        sanitizeWorldbookName(truncateUtf8Bytes(safeBase, maxStemBytes)) || 'Workbench_WB';
      candidate = `${truncatedStem}${suffixTag}`;
      suffix++;
    }

    const clone = deepClone(initialData);
    if (!clone.entries || typeof clone.entries !== 'object') {
      clone.entries = {};
    }
    const expectedFingerprint = computeFingerprint(clone);

    this.beginWorldbookWrite(candidate);
    try {
      options.onCreateDispatched?.(candidate);
      const createResp = await this.fetchImpl('/api/worldinfo/edit', {
        method: 'POST',
        headers: this.buildJsonHeaders(),
        body: JSON.stringify({ name: candidate, data: clone }),
      });
      if (!createResp.ok) {
        throw new Error(`创建世界书「${candidate}」失败（HTTP ${createResp.status}）`);
      }

      let refreshedNames: string[];
      try {
        refreshedNames = await this.listWorldbookNames({ refresh: true });
      } catch (err) {
        throw new PostWriteReadbackError(
          `新建世界书「${candidate}」创建请求已发出，但刷新世界书列表失败（${err instanceof Error ? err.message : String(err)}）`,
        );
      }
      if (!refreshedNames.includes(candidate)) {
        throw new PostWriteReadbackError(
          `新建世界书「${candidate}」未出现在宿主世界书列表中（名称可能被服务端文件名清洗修改），请刷新核实后再决定是否重试`,
        );
      }

      // Read-back verification
      let verifyResp: Response;
      try {
        verifyResp = await this.fetchImpl('/api/worldinfo/get', {
          method: 'POST',
          headers: this.buildJsonHeaders(),
          body: JSON.stringify({ name: candidate }),
        });
      } catch (err) {
        throw new PostWriteReadbackError(
          `新建世界书「${candidate}」回读网络异常（${err instanceof Error ? err.message : String(err)}）`,
        );
      }
      if (!verifyResp.ok) {
        throw new PostWriteReadbackError(
          `新建世界书「${candidate}」回读校验失败（HTTP ${verifyResp.status}）`,
        );
      }
      let readBack: RawWorldbookData;
      try {
        readBack = (await verifyResp.json()) as RawWorldbookData;
      } catch (err) {
        throw new PostWriteReadbackError(
          `新建世界书「${candidate}」回读 JSON 解析失败（${err instanceof Error ? err.message : String(err)}）`,
        );
      }
      const actualFingerprint = computeFingerprint(readBack);
      if (actualFingerprint !== expectedFingerprint) {
        throw new PostWriteReadbackError(`新建世界书「${candidate}」回读指纹不匹配，写入未确认`);
      }

      const liveCtx = this.getContext();
      if (typeof liveCtx?.updateWorldInfoList === 'function') {
        await liveCtx.updateWorldInfoList().catch(() => undefined);
      }
      liveCtx?.reloadWorldInfoEditor?.(candidate);
      return { name: candidate, worldbook: readBack, fingerprint: actualFingerprint };
    } finally {
      this.endWorldbookWrite(candidate);
    }
  }

  /**
   * Creates a new character card via native `/api/characters/create` using default placeholder
   * avatar, returns the exact server-generated `avatar` filename, and refreshes host list.
   */
  public async createCharacterCard(params: CreateCharacterCardParams): Promise<string> {
    const chName = params.name.trim();
    if (!chName) {
      throw new Error('新建角色卡必须填写角色名称');
    }

    const response = await this.fetchImpl('/api/characters/create', {
      method: 'POST',
      headers: this.buildJsonHeaders(),
      body: JSON.stringify({
        ch_name: chName,
        description: params.description ?? '',
        first_mes: params.first_mes ?? '',
        creator: params.creator ?? '',
        creator_notes: params.creator_notes ?? '',
        character_version: params.character_version ?? '',
        alternate_greetings: params.alternate_greetings ?? [],
        world: params.world ?? '',
      }),
    });

    if (!response.ok) {
      throw new Error(`新建角色卡失败（HTTP ${response.status}）`);
    }

    const actualAvatar = (await response.text()).trim();
    if (!actualAvatar) {
      throw new Error('服务端未返回新建角色卡的 avatar 文件名');
    }

    await this.getContext()?.getCharacters?.();
    return actualAvatar;
  }

  /**
   * Byte-for-byte duplicates an existing card PNG (preserving avatar image) via native
   * `/api/characters/duplicate` and returns the server-generated `{ path }` avatar filename.
   */
  public async duplicateCharacterCard(sourceAvatar: string): Promise<DuplicateCardResult> {
    const response = await this.fetchImpl('/api/characters/duplicate', {
      method: 'POST',
      headers: this.buildJsonHeaders(),
      body: JSON.stringify({ avatar_url: sourceAvatar }),
    });

    if (response.status === 404) {
      return { status: 'source_missing' };
    }
    if (!response.ok) {
      throw new Error(`复制角色卡「${sourceAvatar}」失败（HTTP ${response.status}）`);
    }

    const data = (await response.json()) as { path?: unknown };
    if (typeof data?.path !== 'string' || !data.path.trim()) {
      throw new Error('复制角色卡成功但服务端未返回新文件 path');
    }

    await this.getContext()?.getCharacters?.();
    return { status: 'ok', avatar: data.path.trim() };
  }

  /**
   * Converts embedded `data.character_book` into SillyTavern World Info structure using
   * host `convertCharacterBook` when available, with lossless fallback.
   */
  public convertEmbeddedCharacterBook(characterBook: Record<string, unknown>): RawWorldbookData {
    const ctx = this.getContext();
    if (typeof ctx?.convertCharacterBook === 'function') {
      return ctx.convertCharacterBook(deepClone(characterBook));
    }
    return convertCharacterBookFallback(characterBook);
  }

  /**
   * Checks whether SillyTavern has authorized card-scoped regex scripts for `avatar`.
   */
  public isCardRegexAuthorized(avatar: string): boolean {
    const allowed = this.getContext()?.extensionSettings?.character_allowed_regex;
    return Array.isArray(allowed) && allowed.includes(avatar);
  }

  /**
   * Explicit user-initiated authorization of card-scoped regex scripts for `avatar`.
   * NEVER call silently without a user button click.
   */
  public authorizeCardRegex(avatar: string): boolean {
    const ctx = this.getContext();
    if (!ctx?.extensionSettings || !avatar) {
      return false;
    }
    if (!Array.isArray(ctx.extensionSettings.character_allowed_regex)) {
      ctx.extensionSettings.character_allowed_regex = [];
    }
    if (!ctx.extensionSettings.character_allowed_regex.includes(avatar)) {
      ctx.extensionSettings.character_allowed_regex.push(avatar);
      ctx.saveSettingsDebounced?.();
    }
    return true;
  }

  /**
   * Read-only inspection of whether TavernHelper has enabled card-scoped scripts for `avatar`
   * (§2.1 item 3). NEVER mutates `extensionSettings.tavern_helper` (Pinia store owns writes).
   */
  public getCardScriptsEnabledStatus(avatar: string): 'enabled' | 'disabled' | 'unknown' {
    if (!avatar) return 'unknown';
    const characters = this.getContext()?.extensionSettings?.tavern_helper?.script?.enabled?.characters;
    if (Array.isArray(characters)) {
      return characters.includes(avatar) ? 'enabled' : 'disabled';
    }
    if (characters && typeof characters === 'object') {
      return (characters as Record<string, unknown>)[avatar] === true ? 'enabled' : 'disabled';
    }
    return 'unknown';
  }

  /**
   * Subscribes to SillyTavern host asset events while the workbench is mounted.
   * Filters self-triggered edits/worldbook updates and removes all listeners on `dispose()`.
   */
  public subscribeHostAssetEvents(handlers: HostAssetEventHandlers): () => void {
    const ctx = this.getContext();
    const eventSource = ctx?.eventSource;
    if (!eventSource || typeof eventSource.on !== 'function') {
      return () => undefined;
    }

    const types = ctx.eventTypes ?? ctx.event_types ?? {};
    const RENAMED = types.CHARACTER_RENAMED ?? 'character_renamed';
    const DELETED = types.CHARACTER_DELETED ?? 'characterDeleted';
    const EDITED = types.CHARACTER_EDITED ?? 'character_edited';
    const WI_UPDATED = types.WORLDINFO_UPDATED ?? 'worldinfo_updated';

    const onRenamed = (...args: unknown[]) => {
      const oldAvatar = typeof args[0] === 'string' ? args[0] : '';
      const newAvatar = typeof args[1] === 'string' ? args[1] : '';
      if (oldAvatar && newAvatar && oldAvatar !== newAvatar) {
        handlers.onCharacterRenamed?.(oldAvatar, newAvatar);
      }
    };

    const onDeleted = (...args: unknown[]) => {
      const payload = args[0] as { character?: { avatar?: string }; avatar?: string } | undefined;
      const avatar = payload?.character?.avatar ?? payload?.avatar ?? '';
      if (typeof avatar === 'string' && avatar) {
        handlers.onCharacterDeleted?.(avatar);
      }
    };

    const onEdited = (...args: unknown[]) => {
      const payload = args[0] as
        | { detail?: { character?: { avatar?: string } }; character?: { avatar?: string } }
        | undefined;
      const avatar = payload?.detail?.character?.avatar ?? payload?.character?.avatar ?? '';
      if (typeof avatar === 'string' && avatar && !this.isSelfCardWrite(avatar)) {
        handlers.onCharacterEditedExternal?.(avatar);
      }
    };

    const onWorldbookUpdated = (...args: unknown[]) => {
      const name = typeof args[0] === 'string' ? args[0] : '';
      if (name && !this.isSelfWorldbookWrite(name)) {
        handlers.onWorldbookUpdatedExternal?.(name);
      }
    };

    eventSource.on(RENAMED, onRenamed);
    eventSource.on(DELETED, onDeleted);
    eventSource.on(EDITED, onEdited);
    eventSource.on(WI_UPDATED, onWorldbookUpdated);

    return () => {
      const remove = eventSource.removeListener?.bind(eventSource) ?? eventSource.off?.bind(eventSource);
      if (!remove) return;
      remove(RENAMED, onRenamed);
      remove(DELETED, onDeleted);
      remove(EDITED, onEdited);
      remove(WI_UPDATED, onWorldbookUpdated);
    };
  }
}

export const defaultHostAssetBridge = new HostAssetBridge();
