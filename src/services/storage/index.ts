import type { StorageMode } from '@/types';
import { IndexedDBAdapter } from './indexedDbAdapter';
import { ServerFilesAdapter } from './serverFilesAdapter';
import type { WorkbenchStorageProvider } from './types';

export * from './types';
export * from './serverFilesAdapter';
export * from './indexedDbAdapter';
export * from './storagePreference';
export * from './persistenceQueue';
export * from './threadRepository';

export function createStorageProvider(mode: StorageMode): WorkbenchStorageProvider {
  if (mode === 'indexeddb') {
    return new IndexedDBAdapter();
  }
  return new ServerFilesAdapter();
}
