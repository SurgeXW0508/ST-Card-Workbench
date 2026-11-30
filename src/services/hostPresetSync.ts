import type {
  PresetPrompt,
  PresetSnapshot,
  PresetSourceMode,
  SillyTavernContext,
  TavernHelperGlobal,
} from '@/types';
import { getHostContext } from './hostContext';

export const OAI_PRESET_CHANGED_AFTER_EVENT = 'oai_preset_changed_after';

export interface HostPresetSyncDeps {
  getTavernHelper?: () => TavernHelperGlobal | null;
  getContext?: () => SillyTavernContext | null;
}

export interface PresetRefreshResult {
  helperAvailable: boolean;
  availablePresets: string[];
  loadedPresetName: string;
  resolvedPresetName: string;
  snapshot: PresetSnapshot | null;
  missingNamedPreset: string | null;
}

function defaultGetTavernHelper(): TavernHelperGlobal | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.TavernHelper ?? null;
}

function clonePresetPrompt(prompt: PresetPrompt): PresetPrompt {
  const clonedPosition = prompt.position
    ? prompt.position.type === 'in_chat'
      ? {
          type: 'in_chat' as const,
          depth: Number(prompt.position.depth ?? 0),
          order: Number(prompt.position.order ?? 100),
        }
      : { type: 'relative' as const }
    : undefined;

  return Object.freeze({
    id: String(prompt.id ?? ''),
    name: String(prompt.name ?? prompt.id ?? ''),
    enabled: Boolean(prompt.enabled),
    position: clonedPosition ? Object.freeze(clonedPosition) : undefined,
    role: prompt.role,
    content: typeof prompt.content === 'string' ? prompt.content : '',
  });
}

/**
 * Read-only host preset projection and single-event synchronization (`oai_preset_changed_after`).
 * Never mutates SillyTavern presets and never participates in generation parameters.
 */
export class HostPresetSync {
  private readonly getTavernHelperFn: () => TavernHelperGlobal | null;
  private readonly getContextFn: () => SillyTavernContext | null;

  private activeListener: (() => void) | null = null;
  private activeEventName: string | null = null;

  constructor(deps: HostPresetSyncDeps = {}) {
    this.getTavernHelperFn = deps.getTavernHelper ?? defaultGetTavernHelper;
    this.getContextFn = deps.getContext ?? getHostContext;
  }

  public isPresetReaderAvailable(): boolean {
    const helper = this.getTavernHelperFn();
    return typeof helper?.getPreset === 'function';
  }

  public getPresetNames(): string[] {
    const helper = this.getTavernHelperFn();
    if (typeof helper?.getPresetNames !== 'function') {
      return [];
    }
    try {
      const names = helper.getPresetNames();
      return Array.isArray(names)
        ? names.filter((name): name is string => typeof name === 'string' && name.length > 0)
        : [];
    } catch {
      return [];
    }
  }

  public getLoadedPresetName(): string {
    const helper = this.getTavernHelperFn();
    if (typeof helper?.getLoadedPresetName !== 'function') {
      return '';
    }
    try {
      const loaded = helper.getLoadedPresetName();
      return typeof loaded === 'string' ? loaded : '';
    } catch {
      return '';
    }
  }

  /**
   * Refreshes the read-only preset snapshot fresh from TavernHelper.
   * When `mode === 'named'` and the named preset does not exist, clears `snapshot` to `null`
   * and sets `missingNamedPreset` so stale snapshots are never reused.
   */
  public refreshSnapshot(
    mode: PresetSourceMode,
    selectedNamedPreset = '',
  ): PresetRefreshResult {
    const helper = this.getTavernHelperFn();
    if (typeof helper?.getPreset !== 'function') {
      return {
        helperAvailable: false,
        availablePresets: [],
        loadedPresetName: '',
        resolvedPresetName: '',
        snapshot: null,
        missingNamedPreset: null,
      };
    }

    const availablePresets = this.getPresetNames();
    const loadedPresetName = this.getLoadedPresetName();

    if (mode === 'named') {
      const targetName = selectedNamedPreset.trim();
      if (!targetName) {
        return {
          helperAvailable: true,
          availablePresets,
          loadedPresetName,
          resolvedPresetName: '',
          snapshot: null,
          missingNamedPreset: null,
        };
      }

      if (typeof helper.getPresetNames === 'function' && !availablePresets.includes(targetName)) {
        return {
          helperAvailable: true,
          availablePresets,
          loadedPresetName,
          resolvedPresetName: targetName,
          snapshot: null,
          missingNamedPreset: targetName,
        };
      }

      try {
        const raw = helper.getPreset(targetName);
        if (!raw || !Array.isArray(raw.prompts)) {
          return {
            helperAvailable: true,
            availablePresets,
            loadedPresetName,
            resolvedPresetName: targetName,
            snapshot: null,
            missingNamedPreset: targetName,
          };
        }

        return {
          helperAvailable: true,
          availablePresets,
          loadedPresetName,
          resolvedPresetName: targetName,
          snapshot: Object.freeze({
            name: targetName,
            prompts: Object.freeze(raw.prompts.map(clonePresetPrompt)),
          }),
          missingNamedPreset: null,
        };
      } catch {
        return {
          helperAvailable: true,
          availablePresets,
          loadedPresetName,
          resolvedPresetName: targetName,
          snapshot: null,
          missingNamedPreset: targetName,
        };
      }
    }

    // `in_use` mode: key strictly by resolved loaded preset name.
    const resolvedName = loadedPresetName || 'in_use';
    try {
      const raw = helper.getPreset('in_use');
      if (!raw || !Array.isArray(raw.prompts)) {
        return {
          helperAvailable: true,
          availablePresets,
          loadedPresetName,
          resolvedPresetName: loadedPresetName,
          snapshot: null,
          missingNamedPreset: null,
        };
      }

      return {
        helperAvailable: true,
        availablePresets,
        loadedPresetName,
        resolvedPresetName: resolvedName,
        snapshot: Object.freeze({
          name: resolvedName,
          prompts: Object.freeze(raw.prompts.map(clonePresetPrompt)),
        }),
        missingNamedPreset: null,
      };
    } catch {
      return {
        helperAvailable: true,
        availablePresets,
        loadedPresetName,
        resolvedPresetName: loadedPresetName,
        snapshot: null,
        missingNamedPreset: null,
      };
    }
  }

  /**
   * Subscribes exclusively to `oai_preset_changed_after` (single subscription per lifecycle).
   */
  public subscribe(onPresetChanged: () => void): () => void {
    this.dispose();

    const ctx = this.getContextFn();
    const eventSource = ctx?.eventSource;
    if (!eventSource || typeof eventSource.on !== 'function') {
      return () => {};
    }

    const eventName =
      ctx.eventTypes?.OAI_PRESET_CHANGED_AFTER ??
      ctx.event_types?.OAI_PRESET_CHANGED_AFTER ??
      OAI_PRESET_CHANGED_AFTER_EVENT;

    this.activeEventName = eventName;
    this.activeListener = () => {
      onPresetChanged();
    };

    eventSource.on(eventName, this.activeListener);

    return () => {
      this.dispose();
    };
  }

  public dispose(): void {
    if (this.activeListener && this.activeEventName) {
      const ctx = this.getContextFn();
      ctx?.eventSource?.removeListener(this.activeEventName, this.activeListener);
    }
    this.activeListener = null;
    this.activeEventName = null;
  }
}
