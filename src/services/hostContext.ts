import type { SillyTavernContext, StorageMode, WorkbenchHostSettings } from '@/types';

const DEFAULT_HOST_SETTINGS: WorkbenchHostSettings = {
  enabled: true,
  layoutMode: 'full',
};

export function getHostContext(): SillyTavernContext | null {
  try {
    if (typeof window !== 'undefined' && typeof window.SillyTavern?.getContext === 'function') {
      return window.SillyTavern.getContext() ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

export function getHostRequestHeaders(context?: SillyTavernContext | null): Record<string, string> {
  const ctx = context ?? getHostContext();
  try {
    if (typeof ctx?.getRequestHeaders === 'function') {
      return { ...ctx.getRequestHeaders() };
    }
  } catch {
    // Fallback to empty headers when host is unavailable.
  }
  return {};
}

export function getHostWorkbenchSettings(context?: SillyTavernContext | null): WorkbenchHostSettings {
  const ctx = context ?? getHostContext();
  const raw = ctx?.extensionSettings?.st_card_workbench;
  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : DEFAULT_HOST_SETTINGS.enabled,
    layoutMode: raw?.layoutMode === 'docked' ? 'docked' : 'full',
  };
}

/**
 * Read-only legacy fallback for storageMode previously written to extensionSettings.
 */
export function getLegacyHostStorageMode(context?: SillyTavernContext | null): StorageMode | null {
  const ctx = context ?? getHostContext();
  const raw = ctx?.extensionSettings?.st_card_workbench?.storageMode;
  if (raw === 'server_files' || raw === 'indexeddb') {
    return raw;
  }
  return null;
}

export function updateHostWorkbenchSettings(
  patch: Partial<WorkbenchHostSettings>,
  context?: SillyTavernContext | null,
): WorkbenchHostSettings {
  const ctx = context ?? getHostContext();
  const current = getHostWorkbenchSettings(ctx);
  const next: WorkbenchHostSettings = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    layoutMode: patch.layoutMode === 'docked' || patch.layoutMode === 'full'
      ? patch.layoutMode
      : current.layoutMode,
  };

  if (ctx?.extensionSettings) {
    // Preserve any legacy fields read-only without rewriting storageMode here.
    const prev = ctx.extensionSettings.st_card_workbench ?? {};
    ctx.extensionSettings.st_card_workbench = {
      ...prev,
      enabled: next.enabled,
      layoutMode: next.layoutMode,
    };
    ctx.saveSettingsDebounced?.();
  }

  return next;
}

export function notifyHost(
  level: 'info' | 'success' | 'warning' | 'error',
  message: string,
): void {
  try {
    if (typeof window !== 'undefined') {
      window.toastr?.[level]?.(message, '写卡工作台');
    }
  } catch {
    // Notifications are best-effort only.
  }
}
