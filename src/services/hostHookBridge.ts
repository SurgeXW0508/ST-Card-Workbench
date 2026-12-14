import type {
  ChatCompletionPayload,
  HookPromptDiffEntry,
  PipelineWarning,
  PromptRole,
  PromptSegmentOrigin,
  RolePrompt,
  SillyTavernContext,
} from '@/types';
import { deepClone } from '@/domain/diffEngine';
import { generateSafeId } from '@/domain/fingerprint';
import { getHostContext } from './hostContext';

export const DEFAULT_HOOK_TIMEOUT_MS = 10_000;
export const WORKBENCH_HOOK_SOURCE = 'st_card_workbench';
export const CHAT_COMPLETION_PROMPT_READY_EVENT = 'chat_completion_prompt_ready';
export const CHAT_COMPLETION_SETTINGS_READY_EVENT = 'chat_completion_settings_ready';

export interface ShieldedPromptSegmentInput {
  role: PromptRole;
  content: string;
  segmentOrigin: PromptSegmentOrigin;
}

export interface PromptHookResult {
  messages: RolePrompt[];
  applied: boolean;
  timedOut: boolean;
  fallbackUsed: boolean;
  aborted: boolean;
  diffs: HookPromptDiffEntry[];
  warnings: PipelineWarning[];
}

export interface SettingsHookResult {
  payload: ChatCompletionPayload;
  applied: boolean;
  timedOut: boolean;
  fallbackUsed: boolean;
  aborted: boolean;
  mutatedKeys: string[];
  warnings: PipelineWarning[];
}

export interface HostHookBridgeAdapter {
  isAvailable: () => boolean;
  runPromptReadyHook: (params: {
    segments: readonly ShieldedPromptSegmentInput[];
    signal: AbortSignal;
  }) => Promise<PromptHookResult>;
  runSettingsReadyHook: (params: {
    payload: ChatCompletionPayload;
    signal: AbortSignal;
  }) => Promise<SettingsHookResult>;
}

export interface HostHookBridgeDeps {
  getContext?: () => SillyTavernContext | null;
  timeoutMs?: number;
}

const VALID_PROMPT_ROLES = new Set<string>(['system', 'user', 'assistant']);

function isValidRolePromptArray(value: unknown, requireNonEmpty: boolean): value is RolePrompt[] {
  if (!Array.isArray(value)) return false;
  if (requireNonEmpty && value.length === 0) return false;
  for (const item of value) {
    if (!item || typeof item !== 'object') return false;
    const rec = item as Record<string, unknown>;
    if (typeof rec.role !== 'string' || !VALID_PROMPT_ROLES.has(rec.role)) return false;
    if (typeof rec.content !== 'string') return false;
  }
  return true;
}

function countOccurrences(text: string, needle: string): number {
  if (!needle || !text) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = text.indexOf(needle, pos);
    if (idx === -1) break;
    count++;
    pos = idx + needle.length;
  }
  return count;
}

function replaceAllLiteral(text: string, needle: string, replacement: string): { text: string; count: number } {
  const count = countOccurrences(text, needle);
  if (count === 0) return { text, count: 0 };
  return { text: text.split(needle).join(replacement), count };
}

export function computeHookPromptDiffs(
  before: readonly RolePrompt[],
  after: readonly RolePrompt[],
): HookPromptDiffEntry[] {
  const maxLen = Math.max(before.length, after.length);
  const diffs: HookPromptDiffEntry[] = [];
  for (let i = 0; i < maxLen; i++) {
    const b = before[i];
    const a = after[i];
    if (b && !a) {
      diffs.push({ index: i, kind: 'removed', before: { ...b } });
    } else if (!b && a) {
      diffs.push({ index: i, kind: 'added', after: { ...a } });
    } else if (b && a) {
      if (b.role !== a.role || b.content !== a.content) {
        diffs.push({ index: i, kind: 'modified', before: { ...b }, after: { ...a } });
      } else {
        diffs.push({ index: i, kind: 'unchanged', before: { ...b }, after: { ...a } });
      }
    }
  }
  return diffs;
}

type RaceOutcome =
  | { status: 'resolved' }
  | { status: 'timeout' }
  | { status: 'aborted' }
  | { status: 'error'; error: unknown };

async function raceWithTimeoutAndAbort(
  task: () => Promise<void> | void,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<RaceOutcome> {
  if (signal.aborted) {
    return { status: 'aborted' };
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  let onAbort: (() => void) | null = null;

  try {
    return await new Promise<RaceOutcome>((resolve) => {
      let settled = false;
      const finish = (outcome: RaceOutcome) => {
        if (settled) return;
        settled = true;
        resolve(outcome);
      };

      onAbort = () => finish({ status: 'aborted' });
      signal.addEventListener('abort', onAbort, { once: true });

      timer = setTimeout(() => {
        finish({ status: 'timeout' });
      }, timeoutMs);

      try {
        const ret = task();
        Promise.resolve(ret).then(
          () => finish({ status: 'resolved' }),
          (error) => finish({ status: 'error', error }),
        );
      } catch (error) {
        finish({ status: 'error', error });
      }
    });
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (onAbort !== null) {
      signal.removeEventListener('abort', onAbort);
      onAbort = null;
    }
  }
}

/**
 * Full-compatibility host hook bridge (§3.2 & §5.4).
 *
 * Invariants:
 * - Dispatched ONLY in `'full'` compatibility mode and ONLY on real outgoing requests
 *   (`send`, `hop`, `regenerate`, `continue`); NEVER during preview.
 * - Deep-clones prompts/payload before emitting; shields workbench-owned segments
 *   (`segmentOrigin !== 'preset'`) by replacing `<%` and `{{` with per-request random
 *   sentinels, restoring them after hooks complete and warning on any sentinel count mismatch.
 * - Enforces bounded timeout (default 10s), immediate AbortSignal cancellation, strict
 *   structural validation, automatic fallback to pre-hook copy, and diff capture.
 */
export function createHostHookBridge(deps: HostHookBridgeDeps = {}): HostHookBridgeAdapter {
  const getContextFn = deps.getContext ?? getHostContext;
  const timeoutMs =
    typeof deps.timeoutMs === 'number' && Number.isFinite(deps.timeoutMs) && deps.timeoutMs > 0
      ? Math.floor(deps.timeoutMs)
      : DEFAULT_HOOK_TIMEOUT_MS;

  return {
    isAvailable(): boolean {
      const ctx = getContextFn();
      return typeof ctx?.eventSource?.emit === 'function';
    },

    async runPromptReadyHook({ segments, signal }): Promise<PromptHookResult> {
      const activeSegments = segments.filter((s) => s.content.trim().length > 0);
      const beforeMessages: RolePrompt[] = activeSegments.map(({ role, content }) => ({
        role,
        content,
      }));

      if (signal.aborted) {
        return {
          messages: beforeMessages,
          applied: false,
          timedOut: false,
          fallbackUsed: false,
          aborted: true,
          diffs: [],
          warnings: [],
        };
      }

      const ctx = getContextFn();
      const emitFn = ctx?.eventSource?.emit;
      if (typeof emitFn !== 'function') {
        return {
          messages: beforeMessages,
          applied: false,
          timedOut: false,
          fallbackUsed: false,
          aborted: false,
          diffs: [],
          warnings: [
            {
              stage: 'hook',
              code: 'hook_event_source_unavailable',
              message: '宿主未提供 eventSource.emit，已跳过 CHAT_COMPLETION_PROMPT_READY 钩子。',
            },
          ],
        };
      }

      const eventName =
        ctx?.eventTypes?.CHAT_COMPLETION_PROMPT_READY ??
        ctx?.event_types?.CHAT_COMPLETION_PROMPT_READY ??
        CHAT_COMPLETION_PROMPT_READY_EVENT;

      // Shield `<%` and `{{` in all workbench-owned segments (everything except `preset`).
      const nonce = generateSafeId('snt').replace(/[^a-zA-Z0-9]/g, '');
      const ejsSentinel = `__ST_CW_EJS_${nonce}__`;
      const macroSentinel = `__ST_CW_MCO_${nonce}__`;

      let expectedEjsCount = 0;
      let expectedMacroCount = 0;

      const shieldedChat: RolePrompt[] = activeSegments.map((seg) => {
        if (seg.segmentOrigin === 'preset') {
          return { role: seg.role, content: seg.content };
        }
        const ejsReplaced = replaceAllLiteral(seg.content, '<%', ejsSentinel);
        expectedEjsCount += ejsReplaced.count;
        const macroReplaced = replaceAllLiteral(ejsReplaced.text, '{{', macroSentinel);
        expectedMacroCount += macroReplaced.count;
        return { role: seg.role, content: macroReplaced.text };
      });

      const eventData: { chat: unknown; dryRun: boolean; source: string } = {
        chat: deepClone(shieldedChat),
        dryRun: false,
        source: WORKBENCH_HOOK_SOURCE,
      };

      const race = await raceWithTimeoutAndAbort(
        () => emitFn.call(ctx!.eventSource, eventName, eventData),
        timeoutMs,
        signal,
      );

      if (race.status === 'aborted' || signal.aborted) {
        return {
          messages: beforeMessages,
          applied: false,
          timedOut: false,
          fallbackUsed: false,
          aborted: true,
          diffs: [],
          warnings: [],
        };
      }

      if (race.status === 'timeout') {
        return {
          messages: beforeMessages,
          applied: false,
          timedOut: true,
          fallbackUsed: true,
          aborted: false,
          diffs: [],
          warnings: [
            {
              stage: 'hook',
              code: 'hook_timeout',
              message: `CHAT_COMPLETION_PROMPT_READY 钩子超过 ${Math.round(timeoutMs / 1000)} 秒未完成，已回退到钩子执行前的提示词发送。`,
            },
          ],
        };
      }

      if (race.status === 'error') {
        const reason = race.error instanceof Error ? race.error.message : String(race.error);
        return {
          messages: beforeMessages,
          applied: false,
          timedOut: false,
          fallbackUsed: true,
          aborted: false,
          diffs: [],
          warnings: [
            {
              stage: 'hook',
              code: 'hook_error',
              message: `CHAT_COMPLETION_PROMPT_READY 钩子抛出异常（${reason}），已回退到钩子执行前的提示词。`,
            },
          ],
        };
      }

      if (!isValidRolePromptArray(eventData.chat, beforeMessages.length > 0)) {
        return {
          messages: beforeMessages,
          applied: false,
          timedOut: false,
          fallbackUsed: true,
          aborted: false,
          diffs: [],
          warnings: [
            {
              stage: 'hook',
              code: 'hook_invalid_prompt_result',
              message:
                'CHAT_COMPLETION_PROMPT_READY 钩子返回的 chat 结构不合法（不是有效的 {role, content: string} 数组），已回退到钩子执行前的提示词。',
            },
          ],
        };
      }

      // Restore sentinels and verify round-trip count integrity.
      let restoredEjsCount = 0;
      let restoredMacroCount = 0;
      const warnings: PipelineWarning[] = [];

      const restoredMessages: RolePrompt[] = eventData.chat.map((msg) => {
        const ejsRestored = replaceAllLiteral(msg.content, ejsSentinel, '<%');
        restoredEjsCount += ejsRestored.count;
        const macroRestored = replaceAllLiteral(ejsRestored.text, macroSentinel, '{{');
        restoredMacroCount += macroRestored.count;
        return {
          role: msg.role,
          content: macroRestored.text,
        };
      });

      if (restoredEjsCount !== expectedEjsCount || restoredMacroCount !== expectedMacroCount) {
        warnings.push({
          stage: 'hook',
          code: 'hook_sentinel_mismatch',
          message: `钩子执行后受保护段落的哨兵数量不匹配（EJS 预期 ${expectedEjsCount}/还原 ${restoredEjsCount}，宏预期 ${expectedMacroCount}/还原 ${restoredMacroCount}），外部脚本可能改动了工作台自有段落，请在「上次发送」预览中核对差异。`,
        });
      }

      const diffs = computeHookPromptDiffs(beforeMessages, restoredMessages);

      return {
        messages: restoredMessages,
        applied: true,
        timedOut: false,
        fallbackUsed: false,
        aborted: false,
        diffs,
        warnings,
      };
    },

    async runSettingsReadyHook({ payload, signal }): Promise<SettingsHookResult> {
      const beforePayload = deepClone(payload);

      if (signal.aborted) {
        return {
          payload: beforePayload,
          applied: false,
          timedOut: false,
          fallbackUsed: false,
          aborted: true,
          mutatedKeys: [],
          warnings: [],
        };
      }

      const ctx = getContextFn();
      const emitFn = ctx?.eventSource?.emit;
      if (typeof emitFn !== 'function') {
        return {
          payload: beforePayload,
          applied: false,
          timedOut: false,
          fallbackUsed: false,
          aborted: false,
          mutatedKeys: [],
          warnings: [],
        };
      }

      const eventName =
        ctx?.eventTypes?.CHAT_COMPLETION_SETTINGS_READY ??
        ctx?.event_types?.CHAT_COMPLETION_SETTINGS_READY ??
        CHAT_COMPLETION_SETTINGS_READY_EVENT;

      const workingPayload: ChatCompletionPayload = deepClone(beforePayload);
      const hadOwnSource = Object.prototype.hasOwnProperty.call(workingPayload, 'source');
      if (!hadOwnSource) {
        workingPayload.source = WORKBENCH_HOOK_SOURCE;
      }

      const race = await raceWithTimeoutAndAbort(
        () => emitFn.call(ctx!.eventSource, eventName, workingPayload),
        timeoutMs,
        signal,
      );

      if (!hadOwnSource && workingPayload.source === WORKBENCH_HOOK_SOURCE) {
        delete workingPayload.source;
      }

      if (race.status === 'aborted' || signal.aborted) {
        return {
          payload: beforePayload,
          applied: false,
          timedOut: false,
          fallbackUsed: false,
          aborted: true,
          mutatedKeys: [],
          warnings: [],
        };
      }

      if (race.status === 'timeout') {
        return {
          payload: beforePayload,
          applied: false,
          timedOut: true,
          fallbackUsed: true,
          aborted: false,
          mutatedKeys: [],
          warnings: [
            {
              stage: 'hook',
              code: 'hook_settings_timeout',
              message: `CHAT_COMPLETION_SETTINGS_READY 钩子超过 ${Math.round(timeoutMs / 1000)} 秒未完成，已回退到原始请求参数。`,
            },
          ],
        };
      }

      if (race.status === 'error') {
        const reason = race.error instanceof Error ? race.error.message : String(race.error);
        return {
          payload: beforePayload,
          applied: false,
          timedOut: false,
          fallbackUsed: true,
          aborted: false,
          mutatedKeys: [],
          warnings: [
            {
              stage: 'hook',
              code: 'hook_settings_error',
              message: `CHAT_COMPLETION_SETTINGS_READY 钩子抛出异常（${reason}），已回退到原始请求参数。`,
            },
          ],
        };
      }

      if (
        !workingPayload ||
        typeof workingPayload !== 'object' ||
        !isValidRolePromptArray(workingPayload.messages, beforePayload.messages.length > 0)
      ) {
        return {
          payload: beforePayload,
          applied: false,
          timedOut: false,
          fallbackUsed: true,
          aborted: false,
          mutatedKeys: [],
          warnings: [
            {
              stage: 'hook',
              code: 'hook_invalid_settings_result',
              message: 'CHAT_COMPLETION_SETTINGS_READY 钩子破坏了请求结构，已回退到原始请求参数。',
            },
          ],
        };
      }

      const mutatedKeys: string[] = [];
      const allKeys = new Set([...Object.keys(beforePayload), ...Object.keys(workingPayload)]);
      for (const k of allKeys) {
        if (k === 'messages') continue;
        if (JSON.stringify(beforePayload[k]) !== JSON.stringify(workingPayload[k])) {
          mutatedKeys.push(k);
        }
      }

      return {
        payload: workingPayload,
        applied: true,
        timedOut: false,
        fallbackUsed: false,
        aborted: false,
        mutatedKeys,
        warnings: [],
      };
    },
  };
}
