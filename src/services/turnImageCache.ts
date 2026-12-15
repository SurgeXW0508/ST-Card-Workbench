import type { EphemeralTurnImage } from '@/types';

/** Default global memory budget across all threads' active single-turn cached images (24 MiB) */
export const DEFAULT_TURN_IMAGE_CACHE_MAX_BYTES = 24 * 1024 * 1024;

export interface CachedTurnImagesRecord {
  threadId: string;
  rootUserMessageId: string;
  images: EphemeralTurnImage[];
  totalBytes: number;
  lastUsedAt: number;
}

export interface TurnImageCacheStats {
  threadCount: number;
  imageCount: number;
  totalBytes: number;
  maxBytes: number;
}

function cloneEphemeralImages(images: readonly EphemeralTurnImage[]): EphemeralTurnImage[] {
  return images.map((img) => ({
    meta: { ...img.meta },
    dataUrl: img.dataUrl,
  }));
}

function measureEntryBytes(images: readonly EphemeralTurnImage[]): number {
  let sum = 0;
  for (const img of images) {
    // Account for actual UTF-16 string memory (~dataUrl length) and encoded byte size
    sum += Math.max(img.meta.bytes, img.dataUrl.length);
  }
  return sum;
}

/**
 * Phase 7C (§5.1): In-memory-only single-turn multimodal image cache.
 *
 * Invariants:
 * - Never persisted to IndexedDB, ServerFiles, or backup JSON.
 * - Strictly keeps AT MOST ONE active dispatched turn per thread (sending a new turn drops prior turn immediately).
 * - Enforces a global byte cap across threads via LRU eviction, excluding protected/generating threads.
 */
export class TurnImageCache {
  private readonly entries = new Map<string, CachedTurnImagesRecord>();
  private readonly maxBytes: number;
  private logicalClock = 0;

  constructor(maxBytes = DEFAULT_TURN_IMAGE_CACHE_MAX_BYTES) {
    this.maxBytes =
      typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes > 0
        ? Math.floor(maxBytes)
        : DEFAULT_TURN_IMAGE_CACHE_MAX_BYTES;
  }

  private tick(): number {
    this.logicalClock += 1;
    return this.logicalClock;
  }

  public setTurnImages(
    threadId: string,
    rootUserMessageId: string,
    images: readonly EphemeralTurnImage[],
    protectedThreadIds?: ReadonlySet<string>,
  ): void {
    if (!threadId) return;
    if (!rootUserMessageId || images.length === 0) {
      this.entries.delete(threadId);
      return;
    }

    const cloned = cloneEphemeralImages(images);
    const record: CachedTurnImagesRecord = {
      threadId,
      rootUserMessageId,
      images: cloned,
      totalBytes: measureEntryBytes(cloned),
      lastUsedAt: this.tick(),
    };
    this.entries.set(threadId, record);
    this.evictIfNeeded(threadId, protectedThreadIds);
  }

  public getTurnImages(threadId: string, rootUserMessageId: string): EphemeralTurnImage[] | null {
    const entry = this.entries.get(threadId);
    if (!entry || entry.rootUserMessageId !== rootUserMessageId) {
      return null;
    }
    entry.lastUsedAt = this.tick();
    return cloneEphemeralImages(entry.images);
  }

  public hasTurnImages(threadId: string, rootUserMessageId: string): boolean {
    const entry = this.entries.get(threadId);
    return Boolean(entry && entry.rootUserMessageId === rootUserMessageId && entry.images.length > 0);
  }

  public getActiveRecord(threadId: string): CachedTurnImagesRecord | null {
    const entry = this.entries.get(threadId);
    if (!entry) return null;
    return {
      ...entry,
      images: cloneEphemeralImages(entry.images),
    };
  }

  public restoreRecord(
    threadId: string,
    record: CachedTurnImagesRecord | null,
    protectedThreadIds?: ReadonlySet<string>,
  ): void {
    if (!record || record.images.length === 0) {
      this.entries.delete(threadId);
      return;
    }
    this.setTurnImages(threadId, record.rootUserMessageId, record.images, protectedThreadIds);
  }

  public clearThread(threadId: string): void {
    this.entries.delete(threadId);
  }

  public clearMessage(threadId: string, messageId: string): void {
    const entry = this.entries.get(threadId);
    if (entry && entry.rootUserMessageId === messageId) {
      this.entries.delete(threadId);
    }
  }

  public clearAll(): void {
    this.entries.clear();
  }

  public getStats(): TurnImageCacheStats {
    let imageCount = 0;
    let totalBytes = 0;
    for (const entry of this.entries.values()) {
      imageCount += entry.images.length;
      totalBytes += entry.totalBytes;
    }
    return {
      threadCount: this.entries.size,
      imageCount,
      totalBytes,
      maxBytes: this.maxBytes,
    };
  }

  private evictIfNeeded(
    keepThreadId: string,
    protectedThreadIds?: ReadonlySet<string>,
  ): void {
    let totalBytes = 0;
    for (const entry of this.entries.values()) {
      totalBytes += entry.totalBytes;
    }
    if (totalBytes <= this.maxBytes) return;

    const candidates = Array.from(this.entries.values())
      .filter(
        (entry) =>
          entry.threadId !== keepThreadId &&
          !protectedThreadIds?.has(entry.threadId),
      )
      .sort((a, b) => a.lastUsedAt - b.lastUsedAt);

    for (const victim of candidates) {
      if (totalBytes <= this.maxBytes) break;
      this.entries.delete(victim.threadId);
      totalBytes -= victim.totalBytes;
    }
  }
}
