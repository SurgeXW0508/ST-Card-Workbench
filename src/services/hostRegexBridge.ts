import type {
  SillyTavernContext,
  TavernHelperGlobal,
  TavernRegexSource,
} from '@/types';
import { getHostContext } from './hostContext';

export interface HostRegexFormatParams {
  messageId?: string;
  content: string;
  source: Extract<TavernRegexSource, 'user_input' | 'ai_output'>;
  depth: number;
  boundCardName?: string;
  /** Phase 7A: Forces `character_name: ''` on card-free modes so main-chat RP card regexes never execute */
  neutralCharScope?: boolean;
}

export interface HostRegexFormatOutcome {
  text: string;
  changed: boolean;
  ok: boolean;
  degraded: boolean;
  cacheHit: boolean;
  warning?: string;
}

export interface HostRegexBridgeAdapter {
  isAvailable: () => boolean;
  getConfigVersion: () => string;
  formatHistoryMessage: (params: HostRegexFormatParams) => HostRegexFormatOutcome;
  clearCache: () => void;
}

function defaultGetTavernHelper(): TavernHelperGlobal | null {
  if (typeof window === 'undefined') return null;
  return window.TavernHelper ?? null;
}

/** Fast deterministic FNV-1a 32-bit hash for cache keying (not cryptographic). */
function quickHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

/**
 * Host regex bridge backed by TavernHelper's `formatAsTavernRegexedString`.
 *
 * Invariants (§3.1, §3.2 & §5.1):
 * - Applied ONLY to send copies of history segments (`destination: 'prompt'`).
 * - Passes `source` (`'user_input'` / `'ai_output'`), `depth`, and optional `character_name`.
 * - Caches per `(messageId, contentHash, depth, source, character_name, configVersion)` so
 *   typing in the composer does not re-run regex across unchanged history messages.
 * - Gracefully degrades without throwing when TavernHelper is absent.
 */
export function createHostRegexBridge(deps: {
  getTavernHelper?: () => TavernHelperGlobal | null;
  getContext?: () => SillyTavernContext | null;
  getExternalVersion?: () => string;
} = {}): HostRegexBridgeAdapter {
  const getHelper = deps.getTavernHelper ?? defaultGetTavernHelper;
  const getCtx = deps.getContext ?? getHostContext;
  const cache = new Map<string, string>();
  const MAX_CACHE_ENTRIES = 500;

  function computeConfigVersion(): string {
    const extVer = deps.getExternalVersion?.() ?? '';
    const ctx = getCtx();
    const globalRegex = ctx?.extensionSettings?.regex;
    const allowedChars = ctx?.extensionSettings?.character_allowed_regex;
    let sig = extVer;
    try {
      if (Array.isArray(globalRegex)) {
        sig += `|g:${quickHash(JSON.stringify(globalRegex))}`;
      }
      if (Array.isArray(allowedChars)) {
        sig += `|a:${allowedChars.join(',')}`;
      }
    } catch {
      sig += '|err';
    }
    return sig;
  }

  return {
    isAvailable(): boolean {
      const helper = getHelper();
      return typeof helper?.formatAsTavernRegexedString === 'function';
    },

    getConfigVersion: computeConfigVersion,

    clearCache(): void {
      cache.clear();
    },

    formatHistoryMessage(params: HostRegexFormatParams): HostRegexFormatOutcome {
      const { messageId, content, source, depth, boundCardName, neutralCharScope } = params;
      if (!content) {
        return { text: content, changed: false, ok: true, degraded: false, cacheHit: false };
      }

      const helper = getHelper();
      if (typeof helper?.formatAsTavernRegexedString !== 'function') {
        return {
          text: content,
          changed: false,
          ok: true,
          degraded: true,
          cacheHit: false,
          warning: '未检测到酒馆助手正则接口（formatAsTavernRegexedString），历史段正则已降级跳过。',
        };
      }

      const charName = neutralCharScope
        ? ''
        : typeof boundCardName === 'string' && boundCardName.trim()
          ? boundCardName.trim()
          : undefined;
      const cfgVersion = computeConfigVersion();
      const cacheKey = `${messageId ?? ''}|${source}|${depth}|${neutralCharScope ? '__neutral__' : (charName ?? '')}|${cfgVersion}|${content.length}:${quickHash(content)}`;

      if (cache.has(cacheKey)) {
        const cached = cache.get(cacheKey)!;
        return {
          text: cached,
          changed: cached !== content,
          ok: true,
          degraded: false,
          cacheHit: true,
        };
      }

      try {
        const result = helper.formatAsTavernRegexedString(content, source, 'prompt', {
          depth,
          ...(charName !== undefined ? { character_name: charName } : {}),
        });
        if (typeof result !== 'string') {
          return {
            text: content,
            changed: false,
            ok: false,
            degraded: false,
            cacheHit: false,
            warning: '宿主正则接口返回了非字符串结果，该历史段已回退到原文。',
          };
        }

        if (cache.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = cache.keys().next().value;
          if (oldestKey !== undefined) cache.delete(oldestKey);
        }
        cache.set(cacheKey, result);

        return {
          text: result,
          changed: result !== content,
          ok: true,
          degraded: false,
          cacheHit: false,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        return {
          text: content,
          changed: false,
          ok: false,
          degraded: false,
          cacheHit: false,
          warning: `历史段正则执行失败（${reason}），已回退到原文。`,
        };
      }
    },
  };
}
