import type { SillyTavernContext, WorkbenchHostSettings } from '@/types';

const DEFAULT_HOST_SETTINGS: WorkbenchHostSettings = {
  enabled: true,
  storageMode: 'server_files',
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
    storageMode: raw?.storageMode === 'indexeddb' ? 'indexeddb' : 'server_files',
    layoutMode: raw?.layoutMode === 'docked' ? 'docked' : 'full',
  };
}

export function updateHostWorkbenchSettings(
  patch: Partial<WorkbenchHostSettings>,
  context?: SillyTavernContext | null,
): WorkbenchHostSettings {
  const ctx = context ?? getHostContext();
  const current = getHostWorkbenchSettings(ctx);
  const next: WorkbenchHostSettings = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    storageMode: patch.storageMode === 'indexeddb' || patch.storageMode === 'server_files'
      ? patch.storageMode
      : current.storageMode,
    layoutMode: patch.layoutMode === 'docked' || patch.layoutMode === 'full'
      ? patch.layoutMode
      : current.layoutMode,
  };

  if (ctx?.extensionSettings) {
    ctx.extensionSettings.st_card_workbench = { ...next };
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
