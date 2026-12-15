import type {
  BoundAssetState,
  CardSnapshotDocument,
  CardSnapshotIndex,
  CardSnapshotMeta,
  RawCharacterCard,
  SnapshotBackupBundle,
  SnapshotReason,
  SnapshotsManifestDocument,
  SnapshotTargetScope,
  StandaloneWorldbookState,
} from '@/types';
import { STANDALONE_WORLDBOOK_SNAPSHOT_PREFIX } from '@/types';
import { mergeSnapshotBundles } from '@/domain/assetMerge';
import { deepClone } from '@/domain/diffEngine';
import {
  computeFingerprint,
  deriveCardKey,
  generateSafeId,
} from '@/domain/fingerprint';
import {
  getSnapshotDocFileName,
  getSnapshotIndexFileName,
  SNAPSHOTS_MANIFEST_FILE_NAME,
  type WorkbenchStorageProvider,
} from './storage/types';

export const MAX_ROLLING_SNAPSHOTS = 12;

export function makeStandaloneWorldbookSnapshotKey(worldbookName: string): string {
  return `${STANDALONE_WORLDBOOK_SNAPSHOT_PREFIX}${worldbookName}`;
}

export function parseStandaloneWorldbookSnapshotKey(avatarKey: string): string | null {
  if (typeof avatarKey !== 'string' || !avatarKey.startsWith(STANDALONE_WORLDBOOK_SNAPSHOT_PREFIX)) {
    return null;
  }
  const name = avatarKey.slice(STANDALONE_WORLDBOOK_SNAPSHOT_PREFIX.length).trim();
  return name || null;
}

export interface CreateSnapshotOptions {
  reason: SnapshotReason;
  label?: string;
  isBaseline?: boolean;
}

export type CreateSnapshotResult =
  | { status: 'created'; snapshot: CardSnapshotMeta; index: CardSnapshotIndex }
  | { status: 'deduplicated'; existingId: string; index: CardSnapshotIndex };

/**
 * Prepares a full-fidelity snapshot copy of a character card:
 * - Removes ONLY redundant serialized mirror string `json_data`.
 * - Unconditionally retains `data.character_book` and all top-level / `data.*` / `data.extensions.*`
 *   fields verbatim (even when a standalone primary worldbook is also bound and loaded).
 */
export function sanitizeCardForSnapshot(card: RawCharacterCard): RawCharacterCard {
  const copy = deepClone(card);
  if ('json_data' in copy) {
    delete copy.json_data;
  }
  return copy;
}

function defaultSnapshotLabel(reason: SnapshotReason): string {
  switch (reason) {
    case 'baseline':
      return 'Initial Baseline（初始基线）';
    case 'pre_write':
      return '写入前自动快照';
    case 'pre_rollback':
      return '回滚前自动快照';
    case 'manual':
      return '手动快照';
  }
}

/**
 * Pure-ASCII card snapshot persistence repository backed by `WorkbenchStorageProvider`.
 * Guarantees:
 * - Non-ASCII `avatar` names never enter storage filenames (hashed to 16-hex ASCII `cardKey`).
 * - Index-level `avatar` equality verification detects cardKey collisions.
 * - 1 locked `Initial Baseline` per card (never evicted) + at most 12 rolling snapshots.
 * - Identical `contentHash` vs latest snapshot deduplicates cleanly.
 * - Fresh index read before every mutation + targeted deletion of rolling snapshots evicted beyond cap (12).
 */
export class SnapshotRepository {
  private readonly storage: WorkbenchStorageProvider;
  private mutationTail: Promise<unknown> = Promise.resolve();

  constructor(storage: WorkbenchStorageProvider) {
    this.storage = storage;
  }

  public getStorage(): WorkbenchStorageProvider {
    return this.storage;
  }

  /**
   * Serializes all snapshot write/index/eviction/merge/migration mutations
   * in strict FIFO order, preventing concurrent manual/baseline/pre-write/restore
   * operations from racing on index writes or evicting each other's files.
   */
  private enqueueMutation<T>(task: () => Promise<T>): Promise<T> {
    const run = this.mutationTail.then(task, task);
    this.mutationTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  public async loadManifest(): Promise<SnapshotsManifestDocument> {
    const raw = await this.storage.loadJson<SnapshotsManifestDocument>(SNAPSHOTS_MANIFEST_FILE_NAME);
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.cards)) {
      return { schemaVersion: 1, cards: [] };
    }
    return {
      schemaVersion: 1,
      cards: raw.cards.filter(
        (c) => c && typeof c.cardKey === 'string' && typeof c.avatar === 'string',
      ),
    };
  }

  private async upsertManifestEntry(
    cardKey: string,
    avatar: string,
    updatedAt: number,
    meta?: { targetScope?: SnapshotTargetScope; worldbookName?: string },
  ): Promise<void> {
    const manifest = await this.loadManifest();
    const entry = {
      cardKey,
      avatar,
      ...(meta?.targetScope ? { targetScope: meta.targetScope } : {}),
      ...(meta?.worldbookName ? { worldbookName: meta.worldbookName } : {}),
      updatedAt,
    };
    const idx = manifest.cards.findIndex((c) => c.cardKey === cardKey);
    if (idx >= 0) {
      manifest.cards[idx] = entry;
    } else {
      manifest.cards.push(entry);
    }
    await this.storage.saveJson(SNAPSHOTS_MANIFEST_FILE_NAME, manifest);
  }

  private async removeManifestEntry(cardKey: string): Promise<void> {
    const manifest = await this.loadManifest();
    const filtered = manifest.cards.filter((c) => c.cardKey !== cardKey);
    if (filtered.length !== manifest.cards.length) {
      manifest.cards = filtered;
      await this.storage.saveJson(SNAPSHOTS_MANIFEST_FILE_NAME, manifest);
    }
  }

  /**
   * Loads a card's snapshot index and verifies exact `avatar` match to catch cardKey collisions.
   */
  public async loadCardIndex(avatar: string): Promise<CardSnapshotIndex | null> {
    const cardKey = deriveCardKey(avatar);
    const indexFile = getSnapshotIndexFileName(cardKey);
    const raw = await this.storage.loadJson<CardSnapshotIndex>(indexFile);
    if (!raw) return null;

    if (raw.avatar !== avatar || raw.targetScope === 'standalone_worldbook') {
      throw new Error(
        `快照卡键冲突（cardKey=${cardKey}）：索引归属「${raw.avatar}」，与当前卡「${avatar}」不符，已中止操作以防止数据混淆`,
      );
    }

    return {
      schemaVersion: 1,
      cardKey: raw.cardKey || cardKey,
      avatar: raw.avatar,
      targetScope: 'character_card',
      baselineId: typeof raw.baselineId === 'string' ? raw.baselineId : null,
      snapshots: Array.isArray(raw.snapshots) ? raw.snapshots : [],
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    };
  }

  public async loadSnapshotDocument(
    avatar: string,
    snapshotId: string,
  ): Promise<CardSnapshotDocument | null> {
    const cardKey = deriveCardKey(avatar);
    const docFile = getSnapshotDocFileName(cardKey, snapshotId);
    const doc = await this.storage.loadJson<CardSnapshotDocument>(docFile);
    if (!doc) return null;
    if (doc.avatar !== avatar || doc.targetScope === 'standalone_worldbook') {
      throw new Error(
        `快照文档归属校验失败：期望角色卡「${avatar}」，实际「${doc.avatar}」`,
      );
    }
    return doc;
  }

  // --- Phase 7B (§4.1): Native Standalone Worldbook Snapshots (`wb://<worldbookName>`, card: null) ---

  public async loadStandaloneWorldbookIndex(
    worldbookName: string,
  ): Promise<CardSnapshotIndex | null> {
    const cleanName = worldbookName.trim();
    if (!cleanName) return null;
    const avatarKey = makeStandaloneWorldbookSnapshotKey(cleanName);
    const cardKey = deriveCardKey(avatarKey);
    const raw = await this.storage.loadJson<CardSnapshotIndex>(getSnapshotIndexFileName(cardKey));
    if (!raw) return null;

    if (
      raw.avatar !== avatarKey ||
      raw.targetScope !== 'standalone_worldbook' ||
      (raw.worldbookName && raw.worldbookName !== cleanName)
    ) {
      throw new Error(
        `独立世界书快照键冲突（key=${cardKey}）：索引归属「${raw.avatar}」，与目标世界书「${cleanName}」不符，已中止操作`,
      );
    }

    return {
      schemaVersion: 1,
      cardKey: raw.cardKey || cardKey,
      avatar: avatarKey,
      targetScope: 'standalone_worldbook',
      worldbookName: cleanName,
      baselineId: typeof raw.baselineId === 'string' ? raw.baselineId : null,
      snapshots: Array.isArray(raw.snapshots) ? raw.snapshots : [],
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    };
  }

  public async loadStandaloneWorldbookSnapshotDocument(
    worldbookName: string,
    snapshotId: string,
  ): Promise<CardSnapshotDocument | null> {
    const cleanName = worldbookName.trim();
    if (!cleanName) return null;
    const avatarKey = makeStandaloneWorldbookSnapshotKey(cleanName);
    const cardKey = deriveCardKey(avatarKey);
    const doc = await this.storage.loadJson<CardSnapshotDocument>(
      getSnapshotDocFileName(cardKey, snapshotId),
    );
    if (!doc) return null;
    if (
      doc.avatar !== avatarKey ||
      doc.targetScope !== 'standalone_worldbook' ||
      doc.worldbookName !== cleanName ||
      doc.card !== null
    ) {
      throw new Error(
        `独立世界书快照归属校验失败：期望「${cleanName}」，实际「${doc.worldbookName || doc.avatar}」`,
      );
    }
    return doc;
  }

  public ensureStandaloneWorldbookBaseline(
    state: StandaloneWorldbookState,
  ): Promise<CreateSnapshotResult | null> {
    if (state.status !== 'loaded' || !state.worldbook || !state.worldbookName.trim()) {
      return Promise.resolve(null);
    }
    return this.enqueueMutation(async () => {
      const existing = await this.loadStandaloneWorldbookIndex(state.worldbookName);
      if (existing && existing.baselineId) {
        return null;
      }
      return this.createStandaloneWorldbookSnapshotUnlocked(state, {
        reason: 'baseline',
        isBaseline: true,
        label: defaultSnapshotLabel('baseline'),
      });
    });
  }

  public createStandaloneWorldbookSnapshot(
    state: StandaloneWorldbookState,
    options: CreateSnapshotOptions,
  ): Promise<CreateSnapshotResult> {
    return this.enqueueMutation(() =>
      this.createStandaloneWorldbookSnapshotUnlocked(state, options),
    );
  }

  private async createStandaloneWorldbookSnapshotUnlocked(
    state: StandaloneWorldbookState,
    options: CreateSnapshotOptions,
  ): Promise<CreateSnapshotResult> {
    const wbName = state.worldbookName.trim();
    if (!wbName || state.status !== 'loaded' || !state.worldbook) {
      throw new Error('独立世界书尚未加载完成，无法创建快照');
    }
    const avatarKey = makeStandaloneWorldbookSnapshotKey(wbName);
    const cardKey = deriveCardKey(avatarKey);
    const freshIndex = (await this.loadStandaloneWorldbookIndex(wbName)) ?? {
      schemaVersion: 1 as const,
      cardKey,
      avatar: avatarKey,
      targetScope: 'standalone_worldbook' as const,
      worldbookName: wbName,
      baselineId: null,
      snapshots: [],
      updatedAt: Date.now(),
    };

    const worldbookCopy = deepClone(state.worldbook);
    const contentHash = computeFingerprint({
      targetScope: 'standalone_worldbook',
      worldbookName: wbName,
      worldbook: worldbookCopy,
    });

    const isBaseline = Boolean(
      options.isBaseline || (options.reason === 'baseline' && !freshIndex.baselineId),
    );

    if (!isBaseline && freshIndex.snapshots.length > 0) {
      const latest = [...freshIndex.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0];
      if (latest && latest.contentHash === contentHash) {
        return {
          status: 'deduplicated',
          existingId: latest.id,
          index: freshIndex,
        };
      }
    }

    const now = Date.now();
    const snapId = generateSafeId(isBaseline ? 'wbase' : 'wsnap');
    const label = options.label?.trim() || defaultSnapshotLabel(options.reason);

    const doc: CardSnapshotDocument = {
      schemaVersion: 1,
      id: snapId,
      cardKey,
      avatar: avatarKey,
      targetScope: 'standalone_worldbook',
      worldbookName: wbName,
      isBaseline,
      label,
      reason: options.reason,
      createdAt: now,
      contentHash,
      card: null,
      primaryWorldbookName: wbName,
      worldbook: worldbookCopy,
    };

    const approxBytes = JSON.stringify(doc).length;
    const wbCount = worldbookCopy.entries ? Object.keys(worldbookCopy.entries).length : 0;

    const meta: CardSnapshotMeta = {
      id: snapId,
      cardKey,
      targetScope: 'standalone_worldbook',
      worldbookName: wbName,
      isBaseline,
      label,
      reason: options.reason,
      createdAt: now,
      contentHash,
      primaryWorldbookName: wbName,
      worldbookEntryCount: wbCount,
      approxBytes,
    };

    await this.storage.saveJson(getSnapshotDocFileName(cardKey, snapId), doc);

    const allMetas = [...freshIndex.snapshots, meta];
    const baselines = allMetas
      .filter((m) => m.isBaseline)
      .sort((a, b) => a.createdAt - b.createdAt);
    const rolling = allMetas
      .filter((m) => !m.isBaseline)
      .sort((a, b) => b.createdAt - a.createdAt);

    const keptRolling = rolling.slice(0, MAX_ROLLING_SNAPSHOTS);
    const evictedRolling = rolling.slice(MAX_ROLLING_SNAPSHOTS);

    const updatedIndex: CardSnapshotIndex = {
      schemaVersion: 1,
      cardKey,
      avatar: avatarKey,
      targetScope: 'standalone_worldbook',
      worldbookName: wbName,
      baselineId: baselines[0]?.id ?? freshIndex.baselineId,
      snapshots: [...baselines, ...keptRolling],
      updatedAt: now,
    };

    await this.storage.saveJson(getSnapshotIndexFileName(cardKey), updatedIndex);
    await this.upsertManifestEntry(cardKey, avatarKey, now, {
      targetScope: 'standalone_worldbook',
      worldbookName: wbName,
    });

    for (const evicted of evictedRolling) {
      await this.storage
        .deleteFile(getSnapshotDocFileName(cardKey, evicted.id))
        .catch(() => undefined);
    }

    return {
      status: 'created',
      snapshot: meta,
      index: updatedIndex,
    };
  }

  public deleteStandaloneWorldbookRollingSnapshot(
    worldbookName: string,
    snapshotId: string,
  ): Promise<CardSnapshotIndex | null> {
    return this.enqueueMutation(async () => {
      const cleanName = worldbookName.trim();
      const index = await this.loadStandaloneWorldbookIndex(cleanName);
      if (!index) return null;

      const target = index.snapshots.find((m) => m.id === snapshotId);
      if (!target) return index;
      if (target.isBaseline) {
        throw new Error('初始基线快照（Initial Baseline）已锁定，不可删除');
      }

      const cardKey = deriveCardKey(makeStandaloneWorldbookSnapshotKey(cleanName));
      index.snapshots = index.snapshots.filter((m) => m.id !== snapshotId);
      index.updatedAt = Date.now();

      await this.storage.saveJson(getSnapshotIndexFileName(cardKey), index);
      await this.storage.deleteFile(getSnapshotDocFileName(cardKey, snapshotId)).catch(() => undefined);
      return index;
    });
  }

  /**
   * Ensures an existing card has its locked `Initial Baseline` snapshot on first load.
   */
  public ensureInitialBaseline(asset: BoundAssetState): Promise<CreateSnapshotResult | null> {
    return this.enqueueMutation(async () => {
      const existing = await this.loadCardIndex(asset.avatar);
      if (existing && existing.baselineId) {
        return null;
      }
      return this.createSnapshotUnlocked(asset, {
        reason: 'baseline',
        isBaseline: true,
        label: defaultSnapshotLabel('baseline'),
      });
    });
  }

  /**
   * Captures a bounded snapshot using fresh-read → append → save index/manifest → delete evicted rolling (>12).
   */
  public createSnapshot(
    asset: BoundAssetState,
    options: CreateSnapshotOptions,
  ): Promise<CreateSnapshotResult> {
    return this.enqueueMutation(() => this.createSnapshotUnlocked(asset, options));
  }

  private async createSnapshotUnlocked(
    asset: BoundAssetState,
    options: CreateSnapshotOptions,
  ): Promise<CreateSnapshotResult> {
    const cardKey = deriveCardKey(asset.avatar);
    const freshIndex = (await this.loadCardIndex(asset.avatar)) ?? {
      schemaVersion: 1 as const,
      cardKey,
      avatar: asset.avatar,
      baselineId: null,
      snapshots: [],
      updatedAt: Date.now(),
    };

    const hasLoadedWb = asset.primaryWorldbookStatus === 'loaded' && asset.worldbook !== null;
    const sanitizedCard = sanitizeCardForSnapshot(asset.card);
    const worldbookCopy = hasLoadedWb && asset.worldbook ? deepClone(asset.worldbook) : null;
    const primaryWorldbookName = asset.primaryWorldbookName || '';

    const contentHash = computeFingerprint({
      card: sanitizedCard,
      primaryWorldbookName,
      worldbook: worldbookCopy,
    });

    const isBaseline = Boolean(options.isBaseline || (options.reason === 'baseline' && !freshIndex.baselineId));

    // Content hash dedup against the most recent snapshot (unless explicitly creating missing baseline)
    if (!isBaseline && freshIndex.snapshots.length > 0) {
      const latest = [...freshIndex.snapshots].sort((a, b) => b.createdAt - a.createdAt)[0];
      if (latest && latest.contentHash === contentHash) {
        return {
          status: 'deduplicated',
          existingId: latest.id,
          index: freshIndex,
        };
      }
    }

    const now = Date.now();
    const snapId = generateSafeId(isBaseline ? 'base' : 'snap');
    const label = options.label?.trim() || defaultSnapshotLabel(options.reason);

    const doc: CardSnapshotDocument = {
      schemaVersion: 1,
      id: snapId,
      cardKey,
      avatar: asset.avatar,
      isBaseline,
      label,
      reason: options.reason,
      createdAt: now,
      contentHash,
      card: sanitizedCard,
      primaryWorldbookName,
      worldbook: worldbookCopy,
    };

    const approxBytes = JSON.stringify(doc).length;
    const wbCount = worldbookCopy?.entries ? Object.keys(worldbookCopy.entries).length : 0;

    const meta: CardSnapshotMeta = {
      id: snapId,
      cardKey,
      isBaseline,
      label,
      reason: options.reason,
      createdAt: now,
      contentHash,
      primaryWorldbookName,
      worldbookEntryCount: wbCount,
      approxBytes,
    };

    // 1. Write snapshot document first (if this fails, index stays clean)
    const docFileName = getSnapshotDocFileName(cardKey, snapId);
    await this.storage.saveJson(docFileName, doc);

    // 2. Append to index and enforce locked baseline + rolling cap (12)
    const allMetas = [...freshIndex.snapshots, meta];
    const baselines = allMetas
      .filter((m) => m.isBaseline)
      .sort((a, b) => a.createdAt - b.createdAt);
    const rolling = allMetas
      .filter((m) => !m.isBaseline)
      .sort((a, b) => b.createdAt - a.createdAt);

    const keptRolling = rolling.slice(0, MAX_ROLLING_SNAPSHOTS);
    const evictedRolling = rolling.slice(MAX_ROLLING_SNAPSHOTS);

    const keptMetas = [...baselines, ...keptRolling];

    const updatedIndex: CardSnapshotIndex = {
      schemaVersion: 1,
      cardKey,
      avatar: asset.avatar,
      baselineId: baselines[0]?.id ?? freshIndex.baselineId,
      snapshots: keptMetas,
      updatedAt: now,
    };

    // 3. Persist updated index & manifest
    await this.storage.saveJson(getSnapshotIndexFileName(cardKey), updatedIndex);
    await this.upsertManifestEntry(cardKey, asset.avatar, now);

    // 4. Delete ONLY known rolling snapshots evicted beyond MAX_ROLLING_SNAPSHOTS (12) — zero blind disk scans!
    for (const evicted of evictedRolling) {
      await this.storage
        .deleteFile(getSnapshotDocFileName(cardKey, evicted.id))
        .catch(() => undefined);
    }

    return {
      status: 'created',
      snapshot: meta,
      index: updatedIndex,
    };
  }

  /**
   * Deletes a single non-baseline rolling snapshot. Refuses to delete locked `Initial Baseline`.
   */
  public deleteRollingSnapshot(avatar: string, snapshotId: string): Promise<CardSnapshotIndex | null> {
    return this.enqueueMutation(async () => {
      const index = await this.loadCardIndex(avatar);
      if (!index) return null;

      const target = index.snapshots.find((m) => m.id === snapshotId);
      if (!target) return index;
      if (target.isBaseline) {
        throw new Error('初始基线快照（Initial Baseline）已锁定，不可删除');
      }

      const cardKey = deriveCardKey(avatar);
      index.snapshots = index.snapshots.filter((m) => m.id !== snapshotId);
      index.updatedAt = Date.now();

      await this.storage.saveJson(getSnapshotIndexFileName(cardKey), index);
      await this.storage.deleteFile(getSnapshotDocFileName(cardKey, snapshotId)).catch(() => undefined);
      return index;
    });
  }

  /**
   * Migrates snapshot index & documents when SillyTavern renames a card (`CHARACTER_RENAMED`).
   */
  public migrateCardRename(oldAvatar: string, newAvatar: string): Promise<boolean> {
    return this.enqueueMutation(async () => {
      if (!oldAvatar || !newAvatar || oldAvatar === newAvatar) {
        return false;
      }

      const oldIndex = await this.loadCardIndex(oldAvatar);
      if (!oldIndex) {
        return false;
      }

      const oldKey = deriveCardKey(oldAvatar);
      const newKey = deriveCardKey(newAvatar);

      // Ensure newKey isn't occupied by a different avatar
      const existingNewIndex = await this.loadCardIndex(newAvatar);
      if (existingNewIndex && existingNewIndex.avatar !== newAvatar) {
        throw new Error(`改名迁移目标卡键冲突（${newKey}）`);
      }

      const migratedDocs: CardSnapshotDocument[] = [];
      const migratedMetas: CardSnapshotMeta[] = [];

      for (const meta of oldIndex.snapshots) {
        const oldDoc = await this.loadSnapshotDocument(oldAvatar, meta.id);
        if (!oldDoc || !oldDoc.card || oldDoc.targetScope === 'standalone_worldbook') continue;

        const nextDoc: CardSnapshotDocument = {
          ...oldDoc,
          cardKey: newKey,
          avatar: newAvatar,
          card: {
            ...oldDoc.card,
            avatar: newAvatar,
          },
        };
        migratedDocs.push(nextDoc);
        migratedMetas.push({
          ...meta,
          cardKey: newKey,
        });
      }

      // Write under new key first (safe copy-before-delete)
      for (const doc of migratedDocs) {
        await this.storage.saveJson(getSnapshotDocFileName(newKey, doc.id), doc);
      }

      const nextIndex: CardSnapshotIndex = {
        schemaVersion: 1,
        cardKey: newKey,
        avatar: newAvatar,
        baselineId: oldIndex.baselineId,
        snapshots: migratedMetas,
        updatedAt: Date.now(),
      };

      await this.storage.saveJson(getSnapshotIndexFileName(newKey), nextIndex);
      await this.upsertManifestEntry(newKey, newAvatar, nextIndex.updatedAt);

      // Clean up old files when keys differ
      if (oldKey !== newKey) {
        await this.removeManifestEntry(oldKey);
        await this.storage.deleteFile(getSnapshotIndexFileName(oldKey)).catch(() => undefined);
        for (const meta of oldIndex.snapshots) {
          await this.storage.deleteFile(getSnapshotDocFileName(oldKey, meta.id)).catch(() => undefined);
        }
      }

      return true;
    });
  }

  /**
   * Lists all expected snapshot storage filenames from manifest + card indexes for Data Maid self-healing.
   */
  public async listAllTrackedSnapshotFileNames(): Promise<string[]> {
    const manifest = await this.loadManifest();
    if (manifest.cards.length === 0) {
      return [];
    }

    const fileNames: string[] = [SNAPSHOTS_MANIFEST_FILE_NAME];
    for (const entry of manifest.cards) {
      try {
        const indexFile = getSnapshotIndexFileName(entry.cardKey);
        const index = await this.storage.loadJson<CardSnapshotIndex>(indexFile);
        if (!index || !Array.isArray(index.snapshots)) continue;
        fileNames.push(indexFile);
        for (const meta of index.snapshots) {
          fileNames.push(getSnapshotDocFileName(entry.cardKey, meta.id));
        }
      } catch {
        // Skip unreadable index during best-effort pointer reconciliation
      }
    }
    return fileNames;
  }

  /**
   * Estimates total bytes across all persisted snapshots for UI display in Backup Export.
   */
  public async estimateTotalSnapshotBytes(): Promise<{ totalBytes: number; snapshotCount: number; cardCount: number }> {
    const manifest = await this.loadManifest();
    let totalBytes = 0;
    let snapshotCount = 0;
    let cardCount = 0;

    for (const entry of manifest.cards) {
      try {
        const index = await this.storage.loadJson<CardSnapshotIndex>(
          getSnapshotIndexFileName(entry.cardKey),
        );
        if (!index || !Array.isArray(index.snapshots) || index.snapshots.length === 0) {
          continue;
        }
        cardCount++;
        for (const meta of index.snapshots) {
          snapshotCount++;
          totalBytes += typeof meta.approxBytes === 'number' ? meta.approxBytes : 0;
        }
      } catch {
        // Ignore single broken index in estimation
      }
    }
    return { totalBytes, snapshotCount, cardCount };
  }

  /**
   * Collects all snapshot indexes and documents for Backup Export or Storage Migration.
   * Throws on missing/unreadable indexed snapshot docs so transfer never silently drops snapshots.
   */
  public async collectAllSnapshotsForTransfer(): Promise<SnapshotBackupBundle> {
    const manifest = await this.loadManifest();
    const indexes: CardSnapshotIndex[] = [];
    const documents: CardSnapshotDocument[] = [];

    for (const entry of manifest.cards) {
      const indexFile = getSnapshotIndexFileName(entry.cardKey);
      const index = await this.storage.loadJson<CardSnapshotIndex>(indexFile);
      if (!index || !Array.isArray(index.snapshots)) {
        continue;
      }
      indexes.push(index);

      for (const meta of index.snapshots) {
        const docFile = getSnapshotDocFileName(entry.cardKey, meta.id);
        const doc = await this.storage.loadJson<CardSnapshotDocument>(docFile);
        if (!doc) {
          throw new Error(
            `快照传输中止：角色卡「${index.avatar}」的快照「${meta.label}」(${meta.id}) 文件缺失`,
          );
        }
        documents.push(doc);
      }
    }

    return { indexes, documents };
  }

  /**
   * Non-destructively merges incoming snapshots with existing storage snapshots
   * (preserving earlier Initial Baseline per card) and writes in idempotent order:
   * snapshot docs -> card indexes -> manifest.
   */
  public mergeAndWriteSnapshots(
    incoming: SnapshotBackupBundle,
  ): Promise<SnapshotBackupBundle> {
    return this.enqueueMutation(async () => {
      const existing = await this.collectAllSnapshotsSafe();
      const merged = mergeSnapshotBundles(existing, incoming);

      // 1. Write snapshot documents first
      for (const doc of merged.documents) {
        await this.storage.saveJson(getSnapshotDocFileName(doc.cardKey, doc.id), doc);
      }

      // 2. Write per-card indexes
      const manifestCards: SnapshotsManifestDocument['cards'] = [];
      for (const index of merged.indexes) {
        await this.storage.saveJson(getSnapshotIndexFileName(index.cardKey), index);
        manifestCards.push({
          cardKey: index.cardKey,
          avatar: index.avatar,
          ...(index.targetScope ? { targetScope: index.targetScope } : {}),
          ...(index.worldbookName ? { worldbookName: index.worldbookName } : {}),
          updatedAt: index.updatedAt,
        });
      }

      // 3. Write manifest last
      if (manifestCards.length > 0) {
        await this.storage.saveJson(SNAPSHOTS_MANIFEST_FILE_NAME, {
          schemaVersion: 1,
          cards: manifestCards,
        });
      }

      return merged;
    });
  }

  private async collectAllSnapshotsSafe(): Promise<SnapshotBackupBundle> {
    const manifest = await this.loadManifest();
    const indexes: CardSnapshotIndex[] = [];
    const documents: CardSnapshotDocument[] = [];

    for (const entry of manifest.cards) {
      const index = await this.storage
        .loadJson<CardSnapshotIndex>(getSnapshotIndexFileName(entry.cardKey))
        .catch(() => null);
      if (!index || !Array.isArray(index.snapshots)) continue;
      indexes.push(index);
      for (const meta of index.snapshots) {
        const doc = await this.storage
          .loadJson<CardSnapshotDocument>(getSnapshotDocFileName(entry.cardKey, meta.id))
          .catch(() => null);
        if (doc) documents.push(doc);
      }
    }

    return { indexes, documents };
  }
}
