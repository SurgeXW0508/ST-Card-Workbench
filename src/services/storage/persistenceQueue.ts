import type { WorkbenchStorageProvider } from './types';

export type SaveQueueStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface SaveQueueStatusSnapshot {
  status: SaveQueueStatus;
  dirtyKeys: string[];
  lastError: string | null;
}

export interface FlushErrorItem {
  fileName: string;
  message: string;
}

export interface FlushAllResult {
  ok: boolean;
  errors: FlushErrorItem[];
}

export interface EnqueueOptions {
  immediate?: boolean;
  debounceMs?: number;
}

interface DocumentSlot {
  debounceTimer: ReturnType<typeof setTimeout> | null;
  inFlight: Promise<void> | null;
  hasPending: boolean;
  pendingSnapshot: unknown;
  pendingSeq: number;
  hasFailedRetry: boolean;
  failedSnapshot: unknown;
  failedSeq: number;
  latestSeq: number;
  lastSavedSeq: number;
  dirty: boolean;
  lastError: string | null;
}

const DEFAULT_DEBOUNCE_MS = 350;

function cloneSnapshot<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Per-document-key single-flight coalesced persistence queue.
 * - Deep-clones snapshots on enqueue so later mutations never corrupt in-flight writes.
 * - Ensures older writes can never overwrite newer snapshots for the same document key.
 * - Retains dirty flag and failed snapshot on write failure for retry on next write or flush.
 */
export class PersistenceQueue {
  private readonly storage: WorkbenchStorageProvider;
  private readonly slots = new Map<string, DocumentSlot>();
  private readonly statusListeners = new Set<(snapshot: SaveQueueStatusSnapshot) => void>();
  private hasEverSaved = false;
  private closed = false;

  constructor(storage: WorkbenchStorageProvider) {
    this.storage = storage;
  }

  public getStorage(): WorkbenchStorageProvider {
    return this.storage;
  }

  public subscribe(listener: (snapshot: SaveQueueStatusSnapshot) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.getStatusSnapshot());
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public getStatusSnapshot(): SaveQueueStatusSnapshot {
    const dirtyKeys: string[] = [];
    let anyInFlight = false;
    let lastError: string | null = null;

    for (const [key, slot] of this.slots.entries()) {
      if (slot.dirty) {
        dirtyKeys.push(key);
      }
      if (slot.inFlight) {
        anyInFlight = true;
      }
      if (slot.lastError) {
        lastError = slot.lastError;
      }
    }

    let status: SaveQueueStatus = 'idle';
    if (anyInFlight) {
      status = 'saving';
    } else if (lastError) {
      status = 'error';
    } else if (dirtyKeys.length > 0) {
      status = 'saving';
    } else if (this.hasEverSaved) {
      status = 'saved';
    }

    return {
      status,
      dirtyKeys,
      lastError,
    };
  }

  private emitStatus(): void {
    const snap = this.getStatusSnapshot();
    for (const listener of this.statusListeners) {
      listener(snap);
    }
  }

  private getOrCreateSlot(fileName: string): DocumentSlot {
    let slot = this.slots.get(fileName);
    if (!slot) {
      slot = {
        debounceTimer: null,
        inFlight: null,
        hasPending: false,
        pendingSnapshot: undefined,
        pendingSeq: 0,
        hasFailedRetry: false,
        failedSnapshot: undefined,
        failedSeq: 0,
        latestSeq: 0,
        lastSavedSeq: 0,
        dirty: false,
        lastError: null,
      };
      this.slots.set(fileName, slot);
    }
    return slot;
  }

  public enqueue<T>(fileName: string, snapshot: T, options: EnqueueOptions = {}): Promise<void> {
    if (this.closed) {
      return Promise.resolve();
    }

    const slot = this.getOrCreateSlot(fileName);
    const cloned = cloneSnapshot(snapshot);

    slot.latestSeq += 1;
    slot.pendingSeq = slot.latestSeq;
    slot.pendingSnapshot = cloned;
    slot.hasPending = true;
    slot.hasFailedRetry = false;
    slot.failedSnapshot = undefined;
    slot.dirty = true;
    this.emitStatus();

    const immediate = options.immediate === true || options.debounceMs === 0;
    if (immediate) {
      if (slot.debounceTimer !== null) {
        clearTimeout(slot.debounceTimer);
        slot.debounceTimer = null;
      }
      return this.kickDrain(fileName, slot);
    }

    const delay = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    if (slot.debounceTimer !== null) {
      clearTimeout(slot.debounceTimer);
    }
    slot.debounceTimer = setTimeout(() => {
      slot.debounceTimer = null;
      void this.kickDrain(fileName, slot);
    }, delay);

    return Promise.resolve();
  }

  private kickDrain(fileName: string, slot: DocumentSlot): Promise<void> {
    if (slot.inFlight) {
      return slot.inFlight;
    }

    const runner = (async () => {
      while (slot.hasPending) {
        const seq = slot.pendingSeq;
        const data = slot.pendingSnapshot;
        slot.hasPending = false;
        slot.pendingSnapshot = undefined;
        this.emitStatus();

        try {
          await this.storage.saveJson(fileName, data);
          this.hasEverSaved = true;
          slot.lastSavedSeq = seq;
          slot.lastError = null;
          if (!slot.hasPending && slot.lastSavedSeq === slot.latestSeq) {
            slot.dirty = false;
          }
        } catch (err) {
          slot.lastError = err instanceof Error ? err.message : String(err);
          slot.dirty = true;
          if (!slot.hasPending) {
            slot.hasFailedRetry = true;
            slot.failedSnapshot = data;
            slot.failedSeq = seq;
            break;
          }
          // A newer snapshot arrived during the failed write; continue loop to try the latest one.
        }
      }
    })();

    slot.inFlight = runner.finally(() => {
      slot.inFlight = null;
      this.emitStatus();
    });

    this.emitStatus();
    return slot.inFlight;
  }

  public async flushKey(fileName: string): Promise<FlushErrorItem | null> {
    const slot = this.slots.get(fileName);
    if (!slot) return null;

    if (slot.debounceTimer !== null) {
      clearTimeout(slot.debounceTimer);
      slot.debounceTimer = null;
    }

    if (slot.inFlight) {
      await slot.inFlight;
    }

    if (!slot.hasPending && slot.hasFailedRetry) {
      slot.hasPending = true;
      slot.pendingSnapshot = slot.failedSnapshot;
      slot.pendingSeq = slot.failedSeq;
      slot.hasFailedRetry = false;
      slot.failedSnapshot = undefined;
    }

    if (slot.hasPending) {
      await this.kickDrain(fileName, slot);
    }

    if (slot.dirty && slot.lastError) {
      return { fileName, message: slot.lastError };
    }
    return null;
  }

  public async flushAll(): Promise<FlushAllResult> {
    const keys = Array.from(this.slots.keys());
    const results = await Promise.all(keys.map((key) => this.flushKey(key)));
    const errors = results.filter((item): item is FlushErrorItem => item !== null);
    this.emitStatus();
    return {
      ok: errors.length === 0,
      errors,
    };
  }

  public hasDirty(): boolean {
    for (const slot of this.slots.values()) {
      if (slot.dirty) return true;
    }
    return false;
  }

  public isKeyDirty(fileName: string): boolean {
    return this.slots.get(fileName)?.dirty ?? false;
  }

  public clearKey(fileName: string): void {
    const slot = this.slots.get(fileName);
    if (!slot) return;
    if (slot.debounceTimer !== null) {
      clearTimeout(slot.debounceTimer);
      slot.debounceTimer = null;
    }
    slot.hasPending = false;
    slot.pendingSnapshot = undefined;
    slot.hasFailedRetry = false;
    slot.failedSnapshot = undefined;
    slot.dirty = false;
    slot.lastError = null;
    this.emitStatus();
  }

  /**
   * Cancels pending timers and prevents further enqueues after storage disposal.
   */
  public close(): void {
    this.closed = true;
    for (const slot of this.slots.values()) {
      if (slot.debounceTimer !== null) {
        clearTimeout(slot.debounceTimer);
        slot.debounceTimer = null;
      }
    }
    this.statusListeners.clear();
  }
}
