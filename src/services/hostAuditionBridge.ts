import type { SillyTavernContext } from '@/types';
import { getHostRequestHeaders } from './hostContext';
import type { HostAssetBridge } from './hostAssetBridge';

/**
 * Dedicated isolated audition chat identity (§1.2 & §2.1).
 * Reset and delete operations are hard-locked to this exact filename and NEVER touch formal chats.
 */
export const WORKBENCH_TEST_CHAT_NAME = '[Workbench_Test]' as const;
export const WORKBENCH_TEST_CHAT_FILE = '[Workbench_Test].jsonl' as const;

export function normalizeChatName(raw: string | undefined | null): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\.jsonl$/i, '');
}

/**
 * Hard safety invariant (§2.1 item 3):
 * MUST execute immediately before every `/api/chats/delete` call so formal play chats
 * can NEVER be deleted even under malformed input or accidental state drift.
 */
export function assertWorkbenchTestChatFile(chatFile: string): void {
  if (chatFile !== WORKBENCH_TEST_CHAT_FILE) {
    throw new Error(
      `安全拦截：禁止删除非测试聊天文件「${chatFile}」（仅允许操作 ${WORKBENCH_TEST_CHAT_FILE}）`,
    );
  }
}

export interface AuditionReturnBookmark {
  kind: 'home' | 'character' | 'group';
  originAvatar?: string;
  originChatId?: string;
  originGroupId?: string;
  originGroupChatId?: string;
  targetAvatar: string;
  targetPreviousChatId?: string;
}

export interface ForeignActiveAuditionInfo {
  avatar: string;
  name: string;
  source: 'bookmark' | 'live_host';
}

export interface HostLiveChatSummary {
  liveAvatar: string | null;
  liveCharacterName: string;
  liveChatId: string;
  isGroup: boolean;
  messageCount: number;
  latestFloorIndex: number;
  isHostGenerating: boolean;
}

export type AuditionActionOutcome =
  | { ok: true; bookmark?: AuditionReturnBookmark | null; message?: string }
  | { ok: false; error: string };

export interface HostChatEventHandlers {
  onChatActivity?: (summary: HostLiveChatSummary) => void;
  onGeneratingStateChange?: (generating: boolean) => void;
}

export interface HostAuditionBridgeDeps {
  hostAssetBridge: HostAssetBridge;
  /** Optional timeout override (ms) for `/closechat` CHAT_CHANGED settlement */
  closeChatTimeoutMs?: number;
  /** Optional debounce delay (ms) for chat/message activity refreshes */
  activityDebounceMs?: number;
}

interface CharacterChatListItem {
  file_id?: unknown;
  file_name?: unknown;
  last_mes?: unknown;
}

/**
 * Lossless SillyTavern `[Workbench_Test]` audition lifecycle controller (§2.1 & §2.3):
 * - Strictly NEVER calls `openCharacterChat` or `/api/characters/edit`.
 * - Switches chats via `/api/characters/merge-attributes` + `selectCharacterById` / `reloadCurrentChat`.
 * - Performs TavernHelper script hot-reload via `/closechat` -> `CHAT_CHANGED` -> `selectCharacterById`.
 * - Enforces `assertWorkbenchTestChatFile('[Workbench_Test].jsonl')` before any chat deletion.
 * - Subscribes to verified host chat/generation events only while mounted and unbinds cleanly on dispose.
 */
export class HostAuditionBridge {
  private readonly hostAssetBridge: HostAssetBridge;
  private readonly closeChatTimeoutMs: number;
  private readonly activityDebounceMs: number;
  private hostGeneratingByEvent = false;

  constructor(deps: HostAuditionBridgeDeps) {
    this.hostAssetBridge = deps.hostAssetBridge;
    this.closeChatTimeoutMs = deps.closeChatTimeoutMs ?? 3500;
    this.activityDebounceMs = deps.activityDebounceMs ?? 120;
  }

  private getContext(): SillyTavernContext | null {
    return this.hostAssetBridge.getLiveContext();
  }

  private getFetch(): typeof fetch {
    return this.hostAssetBridge.getFetchImpl();
  }

  private buildJsonHeaders(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      ...getHostRequestHeaders(this.getContext()),
    };
  }

  public isHostGenerating(): boolean {
    if (this.hostGeneratingByEvent) return true;
    const sp = this.getContext()?.streamingProcessor;
    return Boolean(sp && !sp.isFinished && !sp.isStopped);
  }

  public getLiveChatSummary(): HostLiveChatSummary {
    const ctx = this.getContext();
    const isGenerating = this.isHostGenerating();
    if (!ctx) {
      return {
        liveAvatar: null,
        liveCharacterName: '',
        liveChatId: '',
        isGroup: false,
        messageCount: 0,
        latestFloorIndex: -1,
        isHostGenerating: isGenerating,
      };
    }

    const isGroup = Boolean(ctx.groupId);
    const activeChar = isGroup ? null : this.hostAssetBridge.getActiveHostCharacter();
    const rawChatId =
      typeof ctx.getCurrentChatId === 'function'
        ? ctx.getCurrentChatId()
        : ctx.chatId;
    const chatArr = Array.isArray(ctx.chat) ? ctx.chat : [];

    let latestFloorIndex = -1;
    let nonSystemCount = 0;
    for (let i = 0; i < chatArr.length; i++) {
      const msg = chatArr[i];
      if (!msg || msg.is_system) continue;
      nonSystemCount++;
      latestFloorIndex = i;
    }

    return {
      liveAvatar: activeChar?.avatar ?? null,
      liveCharacterName: activeChar?.name ?? '',
      liveChatId: normalizeChatName(rawChatId),
      isGroup,
      messageCount: nonSystemCount,
      latestFloorIndex,
      isHostGenerating: isGenerating,
    };
  }

  public isInWorkbenchTestChat(avatar: string): boolean {
    if (!avatar) return false;
    const summary = this.getLiveChatSummary();
    return (
      !summary.isGroup &&
      summary.liveAvatar === avatar &&
      summary.liveChatId === WORKBENCH_TEST_CHAT_NAME
    );
  }

  /**
   * Detects whether ANOTHER character card currently has an un-exited `[Workbench_Test]` audition
   * session that would be overwritten if `targetAvatar` starts a new audition (§2.2 item 1):
   * 1. Existing bookmark for another card whose character still exists in host AND either is
   *    actively open in `[Workbench_Test]` OR still points `chat === '[Workbench_Test]'`
   *    (if the previous card was deleted or already manually returned to a normal chat, treats the
   *    bookmark as stale so it never deadlocks).
   * 2. Or even without a matching bookmark, host is currently open inside another character's
   *    `[Workbench_Test]` chat.
   */
  public findForeignActiveAudition(
    targetAvatar: string,
    existingBookmark?: AuditionReturnBookmark | null,
  ): ForeignActiveAuditionInfo | null {
    const ctx = this.getContext();

    if (existingBookmark && existingBookmark.targetAvatar && existingBookmark.targetAvatar !== targetAvatar) {
      const prevAvatar = existingBookmark.targetAvatar;
      const prevChar = Array.isArray(ctx?.characters)
        ? ctx.characters.find((c) => c?.avatar === prevAvatar)
        : undefined;
      if (prevChar) {
        const prevPointerIsTest =
          normalizeChatName(typeof prevChar.chat === 'string' ? prevChar.chat : '') ===
          WORKBENCH_TEST_CHAT_NAME;
        if (this.isInWorkbenchTestChat(prevAvatar) || prevPointerIsTest) {
          const name =
            typeof prevChar.name === 'string' && prevChar.name.trim()
              ? prevChar.name.trim()
              : prevAvatar;
          return { avatar: prevAvatar, name, source: 'bookmark' };
        }
      }
    }

    const summary = this.getLiveChatSummary();
    if (
      !summary.isGroup &&
      summary.liveAvatar &&
      summary.liveAvatar !== targetAvatar &&
      summary.liveChatId === WORKBENCH_TEST_CHAT_NAME
    ) {
      return {
        avatar: summary.liveAvatar,
        name: summary.liveCharacterName || summary.liveAvatar,
        source: 'live_host',
      };
    }

    return null;
  }

  public captureReturnBookmark(
    targetAvatar: string,
    existing?: AuditionReturnBookmark | null,
  ): AuditionReturnBookmark {
    // Preserve original bookmark if already auditing this exact target card
    if (existing && existing.targetAvatar === targetAvatar && this.isInWorkbenchTestChat(targetAvatar)) {
      return { ...existing };
    }

    const ctx = this.getContext();
    const targetChar = Array.isArray(ctx?.characters)
      ? ctx!.characters.find((c) => c?.avatar === targetAvatar)
      : undefined;
    const rawTargetChat = normalizeChatName(
      typeof targetChar?.chat === 'string' ? targetChar.chat : '',
    );
    const targetPreviousChatId =
      rawTargetChat && rawTargetChat !== WORKBENCH_TEST_CHAT_NAME
        ? rawTargetChat
        : existing?.targetAvatar === targetAvatar
          ? existing.targetPreviousChatId
          : undefined;

    if (!ctx) {
      return { kind: 'home', targetAvatar, targetPreviousChatId };
    }

    if (ctx.groupId) {
      const groupId = String(ctx.groupId);
      const groupObj = Array.isArray(ctx.groups)
        ? ctx.groups.find((g) => String(g?.id) === groupId)
        : undefined;
      const originGroupChatId = normalizeChatName(
        typeof ctx.chatId === 'string' && ctx.chatId
          ? ctx.chatId
          : typeof groupObj?.chat_id === 'string'
            ? groupObj.chat_id
            : '',
      );
      return {
        kind: 'group',
        originGroupId: groupId,
        originGroupChatId: originGroupChatId || undefined,
        targetAvatar,
        targetPreviousChatId,
      };
    }

    const activeChar = this.hostAssetBridge.getActiveHostCharacter();
    if (activeChar) {
      const currentChat = normalizeChatName(
        typeof ctx.getCurrentChatId === 'function' ? ctx.getCurrentChatId() : ctx.chatId,
      );
      return {
        kind: 'character',
        originAvatar: activeChar.avatar,
        originChatId:
          currentChat && currentChat !== WORKBENCH_TEST_CHAT_NAME
            ? currentChat
            : activeChar.avatar === targetAvatar
              ? targetPreviousChatId
              : currentChat || undefined,
        targetAvatar,
        targetPreviousChatId,
      };
    }

    return { kind: 'home', targetAvatar, targetPreviousChatId };
  }

  private async findCharacterIndex(avatar: string): Promise<number> {
    let ctx = this.getContext();
    let idx = Array.isArray(ctx?.characters)
      ? ctx!.characters.findIndex((c) => c?.avatar === avatar)
      : -1;
    if (idx < 0 && typeof ctx?.getCharacters === 'function') {
      await ctx.getCharacters();
      ctx = this.getContext();
      idx = Array.isArray(ctx?.characters)
        ? ctx!.characters.findIndex((c) => c?.avatar === avatar)
        : -1;
    }
    return idx;
  }

  private async resolveFallbackNonTestChat(avatar: string, preferred?: string): Promise<string> {
    const cleanPreferred = normalizeChatName(preferred);
    if (cleanPreferred && cleanPreferred !== WORKBENCH_TEST_CHAT_NAME) {
      return cleanPreferred;
    }

    try {
      const resp = await this.getFetch()('/api/characters/chats', {
        method: 'POST',
        headers: this.buildJsonHeaders(),
        body: JSON.stringify({ avatar_url: avatar, simple: false }),
      });
      if (!resp.ok) return '';
      const raw = (await resp.json()) as unknown;
      if (!Array.isArray(raw)) return '';

      const candidates = (raw as CharacterChatListItem[])
        .map((item) => {
          const name = normalizeChatName(
            typeof item.file_id === 'string' && item.file_id
              ? item.file_id
              : typeof item.file_name === 'string'
                ? item.file_name
                : '',
          );
          const ts =
            typeof item.last_mes === 'number'
              ? item.last_mes
              : typeof item.last_mes === 'string'
                ? Date.parse(item.last_mes) || 0
                : 0;
          return { name, ts };
        })
        .filter((c) => Boolean(c.name) && c.name !== WORKBENCH_TEST_CHAT_NAME)
        .sort((a, b) => b.ts - a.ts);

      return candidates[0]?.name ?? '';
    } catch {
      return '';
    }
  }

  /**
   * Executes `/closechat` and waits for `CHAT_CHANGED` settlement so `characterId` becomes
   * unset (`undefined`/`null`/`''`), guaranteeing TavernHelper observes an avatar transition.
   */
  private async closeHostChatViaSlash(): Promise<void> {
    const ctx = this.getContext();
    if (!ctx) return;

    const isUnset = (live: SillyTavernContext | null): boolean =>
      !live ||
      (!live.groupId &&
        (live.characterId === undefined || live.characterId === null || live.characterId === ''));

    if (isUnset(ctx)) {
      return;
    }

    const execSlash =
      typeof ctx.executeSlashCommandsWithOptions === 'function'
        ? (cmd: string) =>
            ctx.executeSlashCommandsWithOptions!(cmd, {
              handleExecutionErrors: false,
              handleParserErrors: false,
            })
        : typeof ctx.executeSlashCommands === 'function'
          ? (cmd: string) => ctx.executeSlashCommands!(cmd)
          : null;

    if (!execSlash) {
      throw new Error('当前酒馆上下文缺少 executeSlashCommandsWithOptions，无法执行 /closechat');
    }

    const eventSource = ctx.eventSource;
    const types = ctx.eventTypes ?? ctx.event_types ?? {};
    const CHAT_CHANGED = types.CHAT_CHANGED ?? 'chat_id_changed';

    let settled = false;
    let resolveWait!: () => void;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const waitPromise = new Promise<void>((resolve) => {
      resolveWait = resolve;
    });

    const cleanupAndResolve = () => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (eventSource) {
        const remove =
          eventSource.removeListener?.bind(eventSource) ?? eventSource.off?.bind(eventSource);
        remove?.(CHAT_CHANGED, onChanged);
      }
      resolveWait();
    };

    const onChanged = () => {
      if (isUnset(this.getContext())) {
        cleanupAndResolve();
      }
    };

    if (eventSource && typeof eventSource.on === 'function') {
      eventSource.on(CHAT_CHANGED, onChanged);
    }
    timer = setTimeout(cleanupAndResolve, this.closeChatTimeoutMs);

    try {
      await execSlash('/closechat');
      if (isUnset(this.getContext())) {
        cleanupAndResolve();
      } else {
        await waitPromise;
      }
    } finally {
      cleanupAndResolve();
    }
  }

  /**
   * Safely deletes ONLY `[Workbench_Test].jsonl` for `avatar` via `POST /api/chats/delete`.
   * Hard-guarded by `assertWorkbenchTestChatFile` before any fetch occurs.
   */
  public async deleteWorkbenchTestChatFile(
    avatar: string,
    chatFile: string = WORKBENCH_TEST_CHAT_FILE,
    options: { ignoreMissing?: boolean } = {},
  ): Promise<void> {
    assertWorkbenchTestChatFile(chatFile);

    const response = await this.getFetch()('/api/chats/delete', {
      method: 'POST',
      headers: this.buildJsonHeaders(),
      body: JSON.stringify({
        avatar_url: avatar,
        chatfile: chatFile,
      }),
    });

    if (!response.ok) {
      // SillyTavern returns HTTP 400 when trying to delete a chat file that does not exist yet
      if (options.ignoreMissing && (response.status === 400 || response.status === 404)) {
        return;
      }
      throw new Error(`删除测试聊天档 ${WORKBENCH_TEST_CHAT_FILE} 失败（HTTP ${response.status}）`);
    }
  }

  /**
   * Returns whether SillyTavern currently has an open character or group chat with a valid chat
   * target. On the home screen (`characterId` unset and no group), or on a character with no chat
   * filename yet, SillyTavern's `saveChatConditional()` returns `false` by design, so switches
   * from home must skip `saveChat()` rather than falsely aborting (§2.2 item 2).
   */
  private hasOpenHostChat(ctx: SillyTavernContext): boolean {
    if (ctx.groupId) {
      return true;
    }
    if (ctx.characterId === undefined || ctx.characterId === null || ctx.characterId === '') {
      return false;
    }
    const activeChar = this.hostAssetBridge.getActiveHostCharacter();
    if (!activeChar) {
      return false;
    }
    const currentChatId = normalizeChatName(
      typeof ctx.getCurrentChatId === 'function' ? ctx.getCurrentChatId() : ctx.chatId,
    );
    const idx = Number(ctx.characterId);
    const charChat =
      Number.isInteger(idx) && idx >= 0 && Array.isArray(ctx.characters)
        ? normalizeChatName(
            typeof ctx.characters[idx]?.chat === 'string' ? ctx.characters[idx].chat : '',
          )
        : '';
    return Boolean(currentChatId || charChat);
  }

  /**
   * Unified pre-switch save guard (§2.2 item 2):
   * - Exempts home screen / no open chat file (`hasOpenHostChat === false`).
   * - Exempts saving the exact `[Workbench_Test]` chat when that very chat is about to be
   *   destroyed by `resetWorkbenchTestChat` or `exitAuditionToOrigin(..., { deleteTestChat: true })`.
   * - For all other open chats, strictly checks `await ctx.saveChat()`: if it returns `false` or
   *   throws, aborts the switch immediately before any pointer, delete, or navigation mutation.
   */
  private async ensureCurrentHostChatSaved(
    ctx: SillyTavernContext,
    options: { skipIfDestroyingTestChatForAvatar?: string } = {},
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!this.hasOpenHostChat(ctx)) {
      return { ok: true };
    }
    if (
      options.skipIfDestroyingTestChatForAvatar &&
      this.isInWorkbenchTestChat(options.skipIfDestroyingTestChatForAvatar)
    ) {
      return { ok: true };
    }
    if (typeof ctx.saveChat !== 'function') {
      return { ok: true };
    }
    try {
      const saved = await ctx.saveChat();
      if (saved === false) {
        return {
          ok: false,
          error:
            '保存当前酒馆聊天失败（saveChat 返回 false），已中止切档以保护未落盘对话内容，请重试或手动保存后再切换。',
        };
      }
      return { ok: true };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        error: `保存当前酒馆聊天失败，已中止切档以保护未落盘对话内容：${detail}`,
      };
    }
  }

  /**
   * Single unified character chat activation exit shared by `enterWorkbenchTestChat` and
   * `exitAuditionToOrigin` (both same-card and foreign-card returns):
   * - SillyTavern's `selectCharacterById(id)` does not call `getChat()` when
   *   `!selected_group && String(this_chid) === String(id)`, so already-selected single characters
   *   MUST reload via `reloadCurrentChat()` after `character.chat` is updated.
   * - Never silently skips missing navigation APIs with optional chaining; returns `{ ok: false }`
   *   on missing method or runtime error so callers never falsely report success or clear bookmarks.
   */
  private async activateCharacterLoadedChat(
    charIdx: number,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const liveCtx = this.getContext();
    if (!liveCtx) {
      return { ok: false, error: '未检测到 SillyTavern 宿主上下文，无法加载角色聊天。' };
    }

    const isAlreadySelectedChar =
      !liveCtx.groupId &&
      liveCtx.characterId !== undefined &&
      liveCtx.characterId !== null &&
      String(liveCtx.characterId) === String(charIdx);

    if (isAlreadySelectedChar) {
      if (typeof liveCtx.reloadCurrentChat !== 'function') {
        return {
          ok: false,
          error: '宿主上下文缺少 reloadCurrentChat，无法重载当前已选中角色的聊天消息。',
        };
      }
      try {
        await liveCtx.reloadCurrentChat();
        return { ok: true };
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        return { ok: false, error: `重载角色聊天失败：${detail}` };
      }
    }

    if (typeof liveCtx.selectCharacterById !== 'function') {
      return {
        ok: false,
        error: '宿主上下文缺少 selectCharacterById，无法切换加载目标角色聊天。',
      };
    }
    try {
      await liveCtx.selectCharacterById(String(charIdx), { switchMenu: false });
      return { ok: true };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `切换加载角色聊天失败：${detail}` };
    }
  }

  /**
   * Losslessly enters or resumes `[Workbench_Test]` for `targetAvatar` (§2.1 item 1):
   * - Guards active host RP generation and enforces pre-switch `saveChat()` check.
   * - Merges `{ avatar, chat: '[Workbench_Test]' }`, then switches via unified
   *   `activateCharacterLoadedChat(targetIdx)` (`reloadCurrentChat()` or `selectCharacterById()`).
   * - NEVER calls `openCharacterChat` or `/api/characters/edit`.
   */
  public async enterWorkbenchTestChat(
    targetAvatar: string,
    existingBookmark?: AuditionReturnBookmark | null,
  ): Promise<AuditionActionOutcome> {
    if (!targetAvatar) {
      return { ok: false, error: '当前对话未绑定角色卡，无法进入实机试演。' };
    }
    if (this.isHostGenerating()) {
      return {
        ok: false,
        error: '酒馆当前正在生成对话回复，请等待回复完成或停止生成后再切入试演。',
      };
    }

    const ctx = this.getContext();
    if (!ctx) {
      return { ok: false, error: '未检测到 SillyTavern 宿主上下文。' };
    }

    const targetIdx = await this.findCharacterIndex(targetAvatar);
    if (targetIdx < 0) {
      return { ok: false, error: `宿主角色列表中未找到「${targetAvatar}」，请先刷新。` };
    }

    const foreignActive = this.findForeignActiveAudition(targetAvatar, existingBookmark);
    if (foreignActive) {
      return {
        ok: false,
        error: `角色「${foreignActive.name}」仍处于 ${WORKBENCH_TEST_CHAT_NAME} 试演中尚未退出。请先退出「${foreignActive.name}」试演并恢复原聊天，再开启当前角色的试演。`,
      };
    }

    const bookmark = this.captureReturnBookmark(targetAvatar, existingBookmark);

    if (this.isInWorkbenchTestChat(targetAvatar)) {
      return { ok: true, bookmark, message: `已在「${WORKBENCH_TEST_CHAT_NAME}」试演聊天中。` };
    }

    const saveGuard = await this.ensureCurrentHostChatSaved(ctx);
    if (!saveGuard.ok) {
      return saveGuard;
    }

    await this.hostAssetBridge.updateCharacterChatPointer(targetAvatar, WORKBENCH_TEST_CHAT_NAME);

    const navResult = await this.activateCharacterLoadedChat(targetIdx);
    if (!navResult.ok) {
      return navResult;
    }

    return { ok: true, bookmark, message: `已进入隔离试演聊天「${WORKBENCH_TEST_CHAT_NAME}」。` };
  }

  /**
   * Hot-reloads TavernHelper card scripts via verified `avatar` jump (§2.1 item 2):
   * `saveChat` guard -> `getOneCharacter` -> `/closechat` (`CHAT_CHANGED` unset) -> `selectCharacterById`.
   */
  public async reloadScriptsAndRefreshAudition(
    targetAvatar: string,
  ): Promise<AuditionActionOutcome> {
    if (!targetAvatar) {
      return { ok: false, error: '当前未绑定角色卡，无法重载脚本。' };
    }
    if (this.isHostGenerating()) {
      return {
        ok: false,
        error: '酒馆当前正在生成对话回复，请等待回复完成后再重载脚本。',
      };
    }

    const ctx = this.getContext();
    if (!ctx) {
      return { ok: false, error: '未检测到 SillyTavern 宿主上下文。' };
    }

    const saveGuard = await this.ensureCurrentHostChatSaved(ctx);
    if (!saveGuard.ok) {
      return saveGuard;
    }

    await ctx.getOneCharacter?.(targetAvatar);
    await this.hostAssetBridge.updateCharacterChatPointer(targetAvatar, WORKBENCH_TEST_CHAT_NAME);

    const targetIdx = await this.findCharacterIndex(targetAvatar);
    if (targetIdx < 0) {
      return { ok: false, error: `宿主角色列表中未找到「${targetAvatar}」。` };
    }

    await this.closeHostChatViaSlash();

    const liveCtx = this.getContext();
    if (typeof liveCtx?.selectCharacterById !== 'function') {
      return { ok: false, error: '宿主上下文缺少 selectCharacterById，无法重新进入试演。' };
    }
    await liveCtx.selectCharacterById(String(targetIdx), { switchMenu: false });

    return { ok: true, message: '已完成角色卸载并重进试演，最新卡内脚本已挂载生效。' };
  }

  /**
   * Resets `[Workbench_Test].jsonl` back to floor 0 with fresh greeting & MVU initialization:
   * saveChat guard (exempt only if currently inside the test chat being destroyed) ->
   * `/closechat` -> deletes ONLY `[Workbench_Test].jsonl` -> refreshes card -> re-enters.
   */
  public async resetWorkbenchTestChat(targetAvatar: string): Promise<AuditionActionOutcome> {
    if (!targetAvatar) {
      return { ok: false, error: '当前未绑定角色卡，无法重置测试档。' };
    }
    if (this.isHostGenerating()) {
      return {
        ok: false,
        error: '酒馆当前正在生成对话回复，请先停止生成后再重置测试档。',
      };
    }

    const ctx = this.getContext();
    if (!ctx) {
      return { ok: false, error: '未检测到 SillyTavern 宿主上下文。' };
    }

    const saveGuard = await this.ensureCurrentHostChatSaved(ctx, {
      skipIfDestroyingTestChatForAvatar: targetAvatar,
    });
    if (!saveGuard.ok) {
      return saveGuard;
    }

    await this.closeHostChatViaSlash();
    await this.deleteWorkbenchTestChatFile(targetAvatar, WORKBENCH_TEST_CHAT_FILE, {
      ignoreMissing: true,
    });
    await ctx.getOneCharacter?.(targetAvatar);
    await this.hostAssetBridge.updateCharacterChatPointer(targetAvatar, WORKBENCH_TEST_CHAT_NAME);

    const targetIdx = await this.findCharacterIndex(targetAvatar);
    if (targetIdx < 0) {
      return { ok: false, error: `宿主角色列表中未找到「${targetAvatar}」。` };
    }

    const liveCtx = this.getContext();
    if (typeof liveCtx?.selectCharacterById !== 'function') {
      return { ok: false, error: '宿主上下文缺少 selectCharacterById，无法重建第 0 楼试演。' };
    }
    await liveCtx.selectCharacterById(String(targetIdx), { switchMenu: false });

    return { ok: true, message: '测试档已重置回第 0 楼，开场白与变量初始化已重新触发。' };
  }

  /**
   * Exits `[Workbench_Test]` (retaining the test file by default unless `deleteTestChat: true`),
   * restores `targetAvatar`'s original non-test `chat` pointer via `merge-attributes`, and returns
   * host UI cleanly to the origin bookmark (character / group / home) via unified
   * `activateCharacterLoadedChat` / group-clean exit.
   */
  public async exitAuditionToOrigin(
    targetAvatar: string,
    bookmark: AuditionReturnBookmark | null,
    options: { deleteTestChat?: boolean } = {},
  ): Promise<AuditionActionOutcome> {
    if (!targetAvatar) {
      return { ok: false, error: '当前未绑定角色卡。' };
    }
    if (this.isHostGenerating()) {
      return {
        ok: false,
        error: '酒馆当前正在生成对话回复，请等待完成后再退出试演。',
      };
    }

    const ctx = this.getContext();
    if (!ctx) {
      return { ok: false, error: '未检测到 SillyTavern 宿主上下文。' };
    }

    const saveGuard = await this.ensureCurrentHostChatSaved(ctx, {
      skipIfDestroyingTestChatForAvatar: options.deleteTestChat ? targetAvatar : undefined,
    });
    if (!saveGuard.ok) {
      return saveGuard;
    }

    const matchingBookmark = bookmark && bookmark.targetAvatar === targetAvatar ? bookmark : null;
    const nextBookmark: AuditionReturnBookmark | null =
      bookmark && bookmark.targetAvatar !== targetAvatar ? { ...bookmark } : null;

    const restoreTargetChat = await this.resolveFallbackNonTestChat(
      targetAvatar,
      matchingBookmark?.targetPreviousChatId,
    );

    if (options.deleteTestChat) {
      await this.closeHostChatViaSlash();
      await this.deleteWorkbenchTestChatFile(targetAvatar, WORKBENCH_TEST_CHAT_FILE, {
        ignoreMissing: true,
      });
    }

    await this.hostAssetBridge.updateCharacterChatPointer(targetAvatar, restoreTargetChat);

    if (!matchingBookmark || matchingBookmark.kind === 'home') {
      await this.closeHostChatViaSlash();
      return {
        ok: true,
        bookmark: nextBookmark,
        message: options.deleteTestChat
          ? '已删除测试档、恢复角色聊天指针并返回酒馆主页。'
          : '已保留测试档进度、恢复角色聊天指针并返回酒馆主页。',
      };
    }

    if (matchingBookmark.kind === 'group' && matchingBookmark.originGroupId) {
      const liveCtx = this.getContext();
      if (typeof liveCtx?.openGroupChat === 'function' && matchingBookmark.originGroupChatId) {
        if (!liveCtx.groupId) {
          await this.closeHostChatViaSlash();
        }
        const postCloseCtx = this.getContext();
        if (typeof postCloseCtx?.openGroupChat !== 'function') {
          await this.closeHostChatViaSlash();
          return {
            ok: true,
            bookmark: nextBookmark,
            message: options.deleteTestChat
              ? '已删除测试档并返回主页（宿主缺少 openGroupChat）。'
              : '已保留测试档进度并返回主页（宿主缺少 openGroupChat）。',
          };
        }
        try {
          await postCloseCtx.openGroupChat(
            matchingBookmark.originGroupId,
            matchingBookmark.originGroupChatId,
          );
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err);
          return { ok: false, error: `切回原群聊失败：${detail}` };
        }
        return {
          ok: true,
          bookmark: nextBookmark,
          message: options.deleteTestChat
            ? '已删除测试档并切回原群聊。'
            : '已保留测试档进度并切回原群聊。',
        };
      }
      await this.closeHostChatViaSlash();
      return {
        ok: true,
        bookmark: nextBookmark,
        message: options.deleteTestChat
          ? '已删除测试档并返回主页（原群聊入口不可用）。'
          : '已保留测试档进度并返回主页（原群聊入口不可用）。',
      };
    }

    if (matchingBookmark.kind === 'character' && matchingBookmark.originAvatar) {
      const originIdx = await this.findCharacterIndex(matchingBookmark.originAvatar);
      if (originIdx < 0) {
        await this.closeHostChatViaSlash();
        return { ok: true, bookmark: nextBookmark, message: '已退出试演并返回主页。' };
      }

      let restoreOriginChat: string;
      if (matchingBookmark.originAvatar === targetAvatar) {
        restoreOriginChat = restoreTargetChat;
      } else {
        restoreOriginChat = await this.resolveFallbackNonTestChat(
          matchingBookmark.originAvatar,
          matchingBookmark.originChatId,
        );
        if (restoreOriginChat) {
          await this.hostAssetBridge.updateCharacterChatPointer(
            matchingBookmark.originAvatar,
            restoreOriginChat,
          );
        }
      }

      if (!restoreOriginChat) {
        await this.closeHostChatViaSlash();
        return {
          ok: true,
          bookmark: nextBookmark,
          message: options.deleteTestChat
            ? '已删除测试档（该卡此前无正式聊天记录，已返回主页）。'
            : '已保留测试档进度（该卡此前无正式聊天记录，已返回主页）。',
        };
      }

      const navResult = await this.activateCharacterLoadedChat(originIdx);
      if (!navResult.ok) {
        return navResult;
      }

      return {
        ok: true,
        bookmark: nextBookmark,
        message: options.deleteTestChat
          ? '已删除测试档并恢复切回原聊天。'
          : '已保留测试档进度并恢复切回原聊天。',
      };
    }

    await this.closeHostChatViaSlash();
    return { ok: true, bookmark: nextBookmark, message: '已退出试演。' };
  }

  /**
   * Subscribes to verified host chat & generation events strictly while the workbench is mounted (§2.3 item 2).
   * Returns a deterministic teardown callback removing all 8 listeners and clearing pending debounce timers.
   */
  public subscribeHostChatEvents(handlers: HostChatEventHandlers): () => void {
    const ctx = this.getContext();
    const eventSource = ctx?.eventSource;
    if (!eventSource || typeof eventSource.on !== 'function') {
      return () => undefined;
    }

    const types = ctx.eventTypes ?? ctx.event_types ?? {};
    const CHAT_CHANGED = types.CHAT_CHANGED ?? 'chat_id_changed';
    const MESSAGE_RECEIVED = types.MESSAGE_RECEIVED ?? 'message_received';
    const MESSAGE_EDITED = types.MESSAGE_EDITED ?? 'message_edited';
    const MESSAGE_SWIPED = types.MESSAGE_SWIPED ?? 'message_swiped';
    const MESSAGE_DELETED = types.MESSAGE_DELETED ?? 'message_deleted';
    const GENERATION_STARTED = types.GENERATION_STARTED ?? 'generation_started';
    const GENERATION_ENDED = types.GENERATION_ENDED ?? 'generation_ended';
    const GENERATION_STOPPED = types.GENERATION_STOPPED ?? 'generation_stopped';

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const emitSummaryNow = () => {
      if (disposed) return;
      handlers.onChatActivity?.(this.getLiveChatSummary());
    };

    const scheduleSummary = () => {
      if (disposed) return;
      if (this.activityDebounceMs <= 0) {
        emitSummaryNow();
        return;
      }
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
      }
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        emitSummaryNow();
      }, this.activityDebounceMs);
    };

    const onChatChanged = () => {
      this.hostGeneratingByEvent = false;
      handlers.onGeneratingStateChange?.(this.isHostGenerating());
      emitSummaryNow();
    };

    const onMessageMutated = () => {
      scheduleSummary();
    };

    const onGenStarted = () => {
      this.hostGeneratingByEvent = true;
      handlers.onGeneratingStateChange?.(true);
      emitSummaryNow();
    };

    const onGenFinished = () => {
      this.hostGeneratingByEvent = false;
      handlers.onGeneratingStateChange?.(false);
      scheduleSummary();
    };

    eventSource.on(CHAT_CHANGED, onChatChanged);
    eventSource.on(MESSAGE_RECEIVED, onMessageMutated);
    eventSource.on(MESSAGE_EDITED, onMessageMutated);
    eventSource.on(MESSAGE_SWIPED, onMessageMutated);
    eventSource.on(MESSAGE_DELETED, onMessageMutated);
    eventSource.on(GENERATION_STARTED, onGenStarted);
    eventSource.on(GENERATION_ENDED, onGenFinished);
    eventSource.on(GENERATION_STOPPED, onGenFinished);

    return () => {
      disposed = true;
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      this.hostGeneratingByEvent = false;
      const remove =
        eventSource.removeListener?.bind(eventSource) ?? eventSource.off?.bind(eventSource);
      if (!remove) return;
      remove(CHAT_CHANGED, onChatChanged);
      remove(MESSAGE_RECEIVED, onMessageMutated);
      remove(MESSAGE_EDITED, onMessageMutated);
      remove(MESSAGE_SWIPED, onMessageMutated);
      remove(MESSAGE_DELETED, onMessageMutated);
      remove(GENERATION_STARTED, onGenStarted);
      remove(GENERATION_ENDED, onGenFinished);
      remove(GENERATION_STOPPED, onGenFinished);
    };
  }
}
