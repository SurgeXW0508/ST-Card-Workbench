import { describe, expect, it, vi } from 'vitest';
import type { WorkbenchStorageProvider } from '@/services/storage';
import {
  CONFIG_FILE_NAME,
  PersistenceQueue,
} from '@/services/storage';

describe('PersistenceQueue (single-flight coalesced saves & failure retention)', () => {
  it('coalesces overlapping writes so an older slow write never overwrites a newer snapshot', async () => {
    const writtenVersions: number[] = [];
    let releaseFirstWrite!: () => void;

    const storage: WorkbenchStorageProvider = {
      mode: 'server_files',
      async loadJson() {
        return null;
      },
      async saveJson<T>(_fileName: string, data: T) {
        const version = (data as { version: number }).version;
        if (version === 1) {
          await new Promise<void>((resolve) => {
            releaseFirstWrite = resolve;
          });
        }
        writtenVersions.push(version);
      },
      async deleteFile() {},
      async listTrackedFiles() {
        return [];
      },
    };

    const queue = new PersistenceQueue(storage);

    const payload = { version: 1 };
    const first = queue.enqueue(CONFIG_FILE_NAME, payload, { immediate: true });

    // Mutate same object and enqueue newer snapshots while write #1 is still in flight
    payload.version = 2;
    void queue.enqueue(CONFIG_FILE_NAME, payload, { immediate: true });
    payload.version = 3;
    void queue.enqueue(CONFIG_FILE_NAME, payload, { immediate: true });

    expect(queue.isKeyDirty(CONFIG_FILE_NAME)).toBe(true);

    releaseFirstWrite();
    await first;
    await queue.flushAll();

    // Write #1 ran with its deep-cloned snapshot (version 1), then intermediate #2 coalesced into latest #3
    expect(writtenVersions).toEqual([1, 3]);
    expect(queue.isKeyDirty(CONFIG_FILE_NAME)).toBe(false);
    expect(queue.hasDirty()).toBe(false);
  });

  it('retains dirty flag and failed snapshot on write error and succeeds on subsequent flush retry', async () => {
    let failNext = true;
    const saved = new Map<string, unknown>();

    const storage: WorkbenchStorageProvider = {
      mode: 'server_files',
      async loadJson() {
        return null;
      },
      saveJson: vi.fn(async <T>(fileName: string, data: T) => {
        if (failNext) {
          failNext = false;
          throw new Error('HTTP 503 transient failure');
        }
        saved.set(fileName, data);
      }),
      async deleteFile() {},
      async listTrackedFiles() {
        return [];
      },
    };

    const queue = new PersistenceQueue(storage);
    await queue.enqueue(CONFIG_FILE_NAME, { title: 'Alice Config' }, { immediate: true });

    expect(queue.isKeyDirty(CONFIG_FILE_NAME)).toBe(true);
    expect(queue.getStatusSnapshot().status).toBe('error');
    expect(queue.getStatusSnapshot().lastError).toContain('503');
    expect(saved.has(CONFIG_FILE_NAME)).toBe(false);

    // Retry flush succeeds and clears dirty flag
    const retryResult = await queue.flushAll();
    expect(retryResult.ok).toBe(true);
    expect(retryResult.errors).toEqual([]);
    expect(queue.isKeyDirty(CONFIG_FILE_NAME)).toBe(false);
    expect(saved.get(CONFIG_FILE_NAME)).toEqual({ title: 'Alice Config' });
  });
});
