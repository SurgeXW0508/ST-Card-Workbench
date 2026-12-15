import type { SillyTavernContext, SubstituteParamsOptions } from '@/types';
import { getHostContext } from './hostContext';

export interface HostMacroSubstituteParams {
  content: string;
  boundCardName?: string;
  /** Phase 7A: Forces `name2Override: ''` on card-free modes so main-chat RP character never leaks into `{{char}}` */
  neutralCharScope?: boolean;
}

export interface HostMacroSubstituteOutcome {
  text: string;
  changed: boolean;
  ok: boolean;
  degraded: boolean;
  warning?: string;
}

export interface HostMacroBridgeAdapter {
  isAvailable: () => boolean;
  getInitialGlobalVars: () => Readonly<Record<string, unknown>> | null;
  substitute: (params: HostMacroSubstituteParams) => HostMacroSubstituteOutcome;
}

/**
 * Host macro bridge backed by SillyTavern's `getContext().substituteParams`.
 *
 * Invariants (§3.2 & §5.2):
 * - Always invokes `substituteParams` with an options object (compatible with both legacy
 *   and experimental SillyTavern macro engines).
 * - Overrides `name2Override` with the bound card name when present and passes
 *   `replaceCharacterCard: false` so active RP character fields never leak into workbench prompts.
 * - Never throws; per-segment failures fall back to original text with a warning.
 */
export function createHostMacroBridge(
  getContextFn: () => SillyTavernContext | null = getHostContext,
): HostMacroBridgeAdapter {
  return {
    isAvailable(): boolean {
      const ctx = getContextFn();
      return typeof ctx?.substituteParams === 'function';
    },

    getInitialGlobalVars(): Readonly<Record<string, unknown>> | null {
      const ctx = getContextFn();
      const raw = ctx?.extensionSettings?.variables?.global;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return null;
      }
      // Return a shallow read-only copy so callers never touch host settings
      return { ...raw };
    },

    substitute({ content, boundCardName, neutralCharScope }: HostMacroSubstituteParams): HostMacroSubstituteOutcome {
      if (!content || !content.includes('{{')) {
        return { text: content, changed: false, ok: true, degraded: false };
      }

      const ctx = getContextFn();
      if (typeof ctx?.substituteParams !== 'function') {
        return {
          text: content,
          changed: false,
          ok: true,
          degraded: true,
          warning: '宿主未提供 substituteParams，非变量宏保持原文。',
        };
      }

      const options: SubstituteParamsOptions = {
        replaceCharacterCard: false,
      };
      if (neutralCharScope) {
        options.name2Override = '';
      } else if (typeof boundCardName === 'string' && boundCardName.trim()) {
        options.name2Override = boundCardName.trim();
      }

      try {
        const result = ctx.substituteParams(content, options);
        if (typeof result !== 'string') {
          return {
            text: content,
            changed: false,
            ok: false,
            degraded: false,
            warning: '宿主宏解析返回了非字符串结果，已回退到原文。',
          };
        }
        return {
          text: result,
          changed: result !== content,
          ok: true,
          degraded: false,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        return {
          text: content,
          changed: false,
          ok: false,
          degraded: false,
          warning: `宿主宏解析异常（${reason}），已回退到原文。`,
        };
      }
    },
  };
}
