/**
 * Unified browser-local UI preferences stored under a single key (`st_cw_ui_prefs_v1`, §3.5).
 * Writes only on drag end or explicit user toggles; docked width retains its legacy key.
 */

export const UI_PREFS_STORAGE_KEY = 'st_cw_ui_prefs_v1';

export const DEFAULT_SPLIT_RATIO = 0.6;
export const MIN_SPLIT_RATIO = 0.25;
export const MAX_SPLIT_RATIO = 0.78;

export interface WorkbenchUiPrefs {
  /** Desktop dual-pane left-column ratio (0.25..0.78, default 0.6 = 6/4) */
  splitRatio: number;
  /** Collapsed edge side when user drags split pane all the way to one side */
  collapsedPane: 'none' | 'left' | 'right';
  /** Whether the user has acknowledged the first-time warning for Full compatibility mode */
  fullCompatWarningAck: boolean;
  /** Persisted collapsed state of collapsible sections keyed by section ID */
  collapsedSections: Record<string, boolean>;
}

export function clampSplitRatio(ratio: number): number {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) {
    return DEFAULT_SPLIT_RATIO;
  }
  return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, Math.round(ratio * 1000) / 1000));
}

export function createDefaultUiPrefs(): WorkbenchUiPrefs {
  return {
    splitRatio: DEFAULT_SPLIT_RATIO,
    collapsedPane: 'none',
    fullCompatWarningAck: false,
    collapsedSections: {},
  };
}

export function readUiPrefs(storage?: Pick<Storage, 'getItem'> | null): WorkbenchUiPrefs {
  const defaults = createDefaultUiPrefs();
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return defaults;
    const raw = store.getItem(UI_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return defaults;
    }
    const obj = parsed as Record<string, unknown>;
    const splitRatio =
      typeof obj.splitRatio === 'number' && Number.isFinite(obj.splitRatio)
        ? clampSplitRatio(obj.splitRatio)
        : defaults.splitRatio;
    const collapsedPane =
      obj.collapsedPane === 'left' || obj.collapsedPane === 'right'
        ? obj.collapsedPane
        : 'none';
    const fullCompatWarningAck = Boolean(obj.fullCompatWarningAck);
    const collapsedSections: Record<string, boolean> = {};
    if (obj.collapsedSections && typeof obj.collapsedSections === 'object' && !Array.isArray(obj.collapsedSections)) {
      for (const [k, v] of Object.entries(obj.collapsedSections as Record<string, unknown>)) {
        if (typeof v === 'boolean') collapsedSections[k] = v;
      }
    }
    return {
      splitRatio,
      collapsedPane,
      fullCompatWarningAck,
      collapsedSections,
    };
  } catch {
    return defaults;
  }
}

export function writeUiPrefs(
  prefs: WorkbenchUiPrefs,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return;
    const sanitized: WorkbenchUiPrefs = {
      splitRatio: clampSplitRatio(prefs.splitRatio),
      collapsedPane:
        prefs.collapsedPane === 'left' || prefs.collapsedPane === 'right'
          ? prefs.collapsedPane
          : 'none',
      fullCompatWarningAck: Boolean(prefs.fullCompatWarningAck),
      collapsedSections: { ...prefs.collapsedSections },
    };
    store.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore restricted storage environments
  }
}
