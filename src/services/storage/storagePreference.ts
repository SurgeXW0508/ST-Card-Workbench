import type { SillyTavernContext, StorageMode } from '@/types';
import { getHostContext, getLegacyHostStorageMode } from '../hostContext';

export const STORAGE_MODE_LOCAL_KEY = 'st_cw_storage_mode_v1';

export interface StoragePreferenceDeps {
  localStorageImpl?: Pick<Storage, 'getItem' | 'setItem'> | null;
  getContext?: () => SillyTavernContext | null;
}

function getDefaultLocalStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis.localStorage !== 'undefined') {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Resolves storage mode strictly in browser-local scope (`localStorage`),
 * falling back read-only to legacy `extensionSettings.st_card_workbench.storageMode`
 * and finally to `'server_files'`.
 */
export function readLocalStorageMode(deps: StoragePreferenceDeps = {}): StorageMode {
  const ls = deps.localStorageImpl !== undefined ? deps.localStorageImpl : getDefaultLocalStorage();
  if (ls) {
    try {
      const saved = ls.getItem(STORAGE_MODE_LOCAL_KEY);
      if (saved === 'server_files' || saved === 'indexeddb') {
        return saved;
      }
    } catch {
      // Ignore storage access errors and fall back cleanly.
    }
  }

  const ctx = (deps.getContext ?? getHostContext)();
  const legacy = getLegacyHostStorageMode(ctx);
  if (legacy) {
    return legacy;
  }

  return 'server_files';
}

/**
 * Persists storage mode strictly in browser `localStorage` so IndexedDB mode
 * remains scoped to the current browser without polluting cross-device account settings.
 */
export function writeLocalStorageMode(
  mode: StorageMode,
  deps: StoragePreferenceDeps = {},
): boolean {
  const ls = deps.localStorageImpl !== undefined ? deps.localStorageImpl : getDefaultLocalStorage();
  if (!ls) return false;
  try {
    ls.setItem(STORAGE_MODE_LOCAL_KEY, mode);
    return true;
  } catch {
    return false;
  }
}
