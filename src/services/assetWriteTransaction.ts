import type {
  AssetWriteOutcome,
  BoundAssetState,
  CardSnapshotDocument,
  RawCharacterCard,
  RawWorldbookData,
  StagingDiffItem,
} from '@/types';
import { getCardScopedRegexes } from '@/domain/cardCatalogBuilder';
import {
  applyOpsToFresh,
  buildRollbackMergePayload,
  deepClone,
  evaluateOpsAgainstFresh,
} from '@/domain/diffEngine';
import { HostAssetBridge } from './hostAssetBridge';
import { SnapshotRepository } from './snapshotRepository';

export interface ExecuteOpsParams {
  avatar: string;
  items: readonly StagingDiffItem[];
  forceOverwriteConflictIds?: ReadonlySet<string>;
  skipSnapshotOnFailure?: boolean;
  snapshotLabel?: string;
}

export interface ExecuteRollbackParams {
  avatar: string;
  snapshotDoc: CardSnapshotDocument;
  skipSnapshotOnFailure?: boolean;
}

export interface SaveAsNewCardCopyParams {
  sourceAvatar: string;
  newName: string;
  sourceCard: RawCharacterCard;
  sourceWorldbook: RawWorldbookData | null;
  worldbookBaseName?: string;
}

export type SaveAsNewCardCopyOutcome =
  | {
      ok: true;
      newAvatar: string;
      newWorldbookName: string;
      hasCardRegex: boolean;
      usedFallbackCreate: boolean;
    }
  | {
      ok: false;
      error: string;
    };

export interface BindWorldbookParams {
  avatar: string;
  mode: 'existing' | 'create_new';
  worldbookName: string;
  initialData?: RawWorldbookData;
  skipSnapshotOnFailure?: boolean;
}

/**
 * Serialized host asset write transaction coordinator (Phase 2 §2.2 & §2.4).
 * Ensures:
 * - Single in-flight host write per workbench instance (never blocks chat generation).
 * - Fresh server read before every op-level conflict check and lossless field merge.
 * - Pre-write bounded snapshot (default abort on snapshot failure unless explicitly overridden).
 * - Deterministic write order: Primary Worldbook (with read-back check) -> Card merge-attributes.
 * - Explicit partial-failure reporting with pre-write snapshot handle (no blind auto-retry).
 */
export class AssetWriteTransaction {
  private readonly bridge: HostAssetBridge;
  private readonly getSnapshotRepo: () => SnapshotRepository;
  private writing = false;
  private readonly listeners = new Set<(writing: boolean) => void>();

  constructor(
    bridge: HostAssetBridge,
    getSnapshotRepo: () => SnapshotRepository,
  ) {
    this.bridge = bridge;
    this.getSnapshotRepo = getSnapshotRepo;
  }

  public isWriting(): boolean {
    return this.writing;
  }

  public subscribe(listener: (writing: boolean) => void): () => void {
    this.listeners.add(listener);
    listener(this.writing);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setWriting(next: boolean): void {
    this.writing = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  private async runSerialized<T>(task: () => Promise<T>): Promise<T> {
    if (this.writing) {
      throw new Error('已有宿主资产写入任务正在进行，请稍候完成后再试');
    }
    this.setWriting(true);
    try {
      return await task();
    } finally {
      this.setWriting(false);
    }
  }

  private async capturePreWriteSnapshot(
    freshAsset: BoundAssetState,
    reason: 'pre_write' | 'pre_rollback',
    label: string | undefined,
    skipSnapshotOnFailure: boolean,
  ): Promise<{ ok: true; snapshotId: string | null } | { ok: false; error: string }> {
    try {
      const repo = this.getSnapshotRepo();
      const snapRes = await repo.createSnapshot(freshAsset, {
        reason,
        label,
      });
      const snapshotId =
        snapRes.status === 'created' ? snapRes.snapshot.id : snapRes.existingId;
      return { ok: true, snapshotId };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (skipSnapshotOnFailure) {
        return { ok: true, snapshotId: null };
      }
      return { ok: false, error: msg };
    }
  }

  /**
   * Unified transaction for Manual Editor Save & Staging Diff Apply.
   */
  public async executeOps(params: ExecuteOpsParams): Promise<AssetWriteOutcome> {
    if (params.items.length === 0) {
      return { status: 'error', error: '没有待写入的修改项' };
    }

    return this.runSerialized<AssetWriteOutcome>(async () => {
      // 1. Fresh read card & primary worldbook
      let freshRead;
      try {
        freshRead = await this.bridge.readFreshBoundAsset(params.avatar);
      } catch (err) {
        return {
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        };
      }

      if (freshRead.status === 'card_missing') {
        return {
          status: 'card_missing',
          error: `目标角色卡「${params.avatar}」在服务端已不存在（可能在其他设备被删除或改名）`,
        };
      }

      const freshAsset = freshRead.asset;

      // 2. Op-level conflict evaluation against fresh data
      const allConflicts = evaluateOpsAgainstFresh(
        params.items,
        freshAsset.card,
        freshAsset.worldbook,
      );
      const overrideSet = params.forceOverwriteConflictIds;
      const blockingConflicts = overrideSet
        ? allConflicts.filter((c) => !overrideSet.has(c.diffId))
        : allConflicts;

      if (blockingConflicts.length > 0) {
        return {
          status: 'conflict',
          conflicts: blockingConflicts,
          freshAsset,
        };
      }

      // 3. Dry-run lossless merge on top of fresh data before any side effects
      const applied = applyOpsToFresh(
        params.avatar,
        params.items,
        freshAsset.card,
        freshAsset.worldbook,
      );
      if (!applied.ok) {
        return {
          status: 'error',
          error: applied.error,
        };
      }

      if (!applied.worldbookChanged && !applied.cardChanged) {
        return {
          status: 'ok',
          appliedIds: params.items.map((i) => i.id),
          preWriteSnapshotId: null,
          freshAsset,
        };
      }

      // 4. Pre-write snapshot (default abort on failure)
      const snapCheck = await this.capturePreWriteSnapshot(
        freshAsset,
        'pre_write',
        params.snapshotLabel,
        Boolean(params.skipSnapshotOnFailure),
      );
      if (!snapCheck.ok) {
        return {
          status: 'snapshot_failed',
          error: snapCheck.error,
        };
      }
      const preWriteSnapshotId = snapCheck.snapshotId;

      // 5. Write order: Primary Worldbook FIRST (with read-back verification), then Card merge-attributes
      let worldbookWritten = false;
      if (applied.worldbookChanged) {
        if (!freshAsset.primaryWorldbookName || !applied.nextWorldbook) {
          return {
            status: 'error',
            error: '当前角色卡未绑定可用主世界书，无法写入世界书条目',
          };
        }
        try {
          await this.bridge.saveWorldbookVerified(
            freshAsset.primaryWorldbookName,
            applied.nextWorldbook,
          );
          worldbookWritten = true;
        } catch (err) {
          return {
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }

      if (applied.cardChanged && applied.characterMergePayload) {
        try {
          await this.bridge.mergeCharacterAttributes(
            params.avatar,
            applied.characterMergePayload,
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          if (worldbookWritten) {
            const refreshed = await this.bridge.readFreshBoundAsset(params.avatar).catch(() => null);
            return {
              status: 'partial_failure',
              appliedIds: applied.worldbookOpIds,
              failedIds: applied.cardOpIds,
              preWriteSnapshotId,
              error: `主世界书已写入成功，但角色卡字段写入失败（${message}）；未自动重试，可一键回滚至写前快照。`,
              freshAsset: refreshed && refreshed.status === 'ok' ? refreshed.asset : null,
            };
          }
          return {
            status: 'error',
            error: message,
          };
        }
      }

      // 6. Post-write fresh read to confirm baseline & fingerprints
      const postRead = await this.bridge.readFreshBoundAsset(params.avatar);
      if (postRead.status !== 'ok') {
        return {
          status: 'error',
          error: '写入后回读角色卡失败',
        };
      }

      return {
        status: 'ok',
        appliedIds: [...applied.worldbookOpIds, ...applied.cardOpIds],
        preWriteSnapshotId,
        freshAsset: postRead.asset,
      };
    });
  }

  /**
   * Exact full-card & primary-worldbook rollback to a captured snapshot (Phase 2 §2.4 item 3).
   * Captures a `pre_rollback` snapshot first, restores worldbook, then restores content fields
   * & extensions using SillyTavern's `UNSET_VALUE` sentinel for removed keys.
   */
  public async executeRollback(params: ExecuteRollbackParams): Promise<AssetWriteOutcome> {
    return this.runSerialized<AssetWriteOutcome>(async () => {
      const freshRead = await this.bridge.readFreshBoundAsset(params.avatar);
      if (freshRead.status === 'card_missing') {
        return {
          status: 'card_missing',
          error: `目标角色卡「${params.avatar}」已不存在，无法原位回滚（可使用「另存为新角色卡副本」恢复）`,
        };
      }
      const freshAsset = freshRead.asset;

      const snapCheck = await this.capturePreWriteSnapshot(
        freshAsset,
        'pre_rollback',
        `回滚前自动备份（目标：${params.snapshotDoc.label}）`,
        Boolean(params.skipSnapshotOnFailure),
      );
      if (!snapCheck.ok) {
        return {
          status: 'snapshot_failed',
          error: snapCheck.error,
        };
      }
      const preWriteSnapshotId = snapCheck.snapshotId;

      const { snapshotDoc } = params;
      let resolvedWorldName: string | null = snapshotDoc.primaryWorldbookName || null;
      let worldbookRestored = false;

      // 1. Restore primary worldbook first when present in snapshot
      if (snapshotDoc.primaryWorldbookName && snapshotDoc.worldbook) {
        try {
          const existingNames = await this.bridge.listWorldbookNames({ refresh: true });
          if (existingNames.includes(snapshotDoc.primaryWorldbookName)) {
            await this.bridge.saveWorldbookVerified(
              snapshotDoc.primaryWorldbookName,
              snapshotDoc.worldbook,
            );
            resolvedWorldName = snapshotDoc.primaryWorldbookName;
          } else {
            const recreated = await this.bridge.createUniqueWorldbook(
              snapshotDoc.primaryWorldbookName,
              snapshotDoc.worldbook,
            );
            resolvedWorldName = recreated.name;
          }
          worldbookRestored = true;
        } catch (err) {
          return {
            status: 'error',
            error: `回滚主世界书失败：${err instanceof Error ? err.message : String(err)}`,
          };
        }
      }

      // 2. Restore card content fields & extensions with unset sentinel
      const { payload, tavernHelperChanged } = buildRollbackMergePayload(
        params.avatar,
        freshAsset.card,
        snapshotDoc.card,
        resolvedWorldName,
        this.bridge.getUnsetSentinel(),
      );

      try {
        await this.bridge.mergeCharacterAttributes(params.avatar, payload);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (worldbookRestored) {
          const refreshed = await this.bridge.readFreshBoundAsset(params.avatar).catch(() => null);
          return {
            status: 'partial_failure',
            appliedIds: ['rollback_worldbook'],
            failedIds: ['rollback_card'],
            preWriteSnapshotId,
            error: `回滚时主世界书已恢复，但角色卡字段恢复失败（${message}）；可回滚至刚才的回滚前快照。`,
            freshAsset: refreshed && refreshed.status === 'ok' ? refreshed.asset : null,
          };
        }
        return { status: 'error', error: message };
      }

      const postRead = await this.bridge.readFreshBoundAsset(params.avatar);
      if (postRead.status !== 'ok') {
        return { status: 'error', error: '回滚后回读角色卡失败' };
      }

      return {
        status: 'ok',
        appliedIds: [],
        preWriteSnapshotId,
        freshAsset: postRead.asset,
        tavernHelperChanged,
      };
    });
  }

  /**
   * Binds an existing primary worldbook or creates a new unique worldbook (e.g. blank or
   * converted from embedded `data.character_book`) and writes `data.extensions.world` via merge-attributes.
   */
  public async bindOrCreatePrimaryWorldbook(
    params: BindWorldbookParams,
  ): Promise<AssetWriteOutcome> {
    return this.runSerialized<AssetWriteOutcome>(async () => {
      const freshRead = await this.bridge.readFreshBoundAsset(params.avatar);
      if (freshRead.status === 'card_missing') {
        return {
          status: 'card_missing',
          error: `目标角色卡「${params.avatar}」已不存在`,
        };
      }
      const freshAsset = freshRead.asset;

      const snapCheck = await this.capturePreWriteSnapshot(
        freshAsset,
        'pre_write',
        params.mode === 'create_new'
          ? `新建并绑定主世界书「${params.worldbookName}」前`
          : `换绑主世界书「${params.worldbookName}」前`,
        Boolean(params.skipSnapshotOnFailure),
      );
      if (!snapCheck.ok) {
        return { status: 'snapshot_failed', error: snapCheck.error };
      }

      let targetWorldName = params.worldbookName.trim();
      if (params.mode === 'create_new') {
        try {
          const created = await this.bridge.createUniqueWorldbook(
            targetWorldName,
            params.initialData ?? { entries: {} },
          );
          targetWorldName = created.name;
        } catch (err) {
          return {
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
          };
        }
      } else {
        const names = await this.bridge.listWorldbookNames({ refresh: true });
        if (targetWorldName && !names.includes(targetWorldName)) {
          return {
            status: 'error',
            error: `所选世界书「${targetWorldName}」在服务端不存在，已中止换绑`,
          };
        }
      }

      try {
        await this.bridge.mergeCharacterAttributes(params.avatar, {
          avatar: params.avatar,
          data: {
            extensions: {
              world: targetWorldName,
            },
          },
        });
      } catch (err) {
        return {
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        };
      }

      const postRead = await this.bridge.readFreshBoundAsset(params.avatar);
      if (postRead.status !== 'ok') {
        return { status: 'error', error: '绑定世界书后回读角色卡失败' };
      }

      return {
        status: 'ok',
        appliedIds: [],
        preWriteSnapshotId: snapCheck.snapshotId,
        freshAsset: postRead.asset,
      };
    });
  }

  /**
   * Saves the current card state or any historical snapshot as a brand-new isolated card copy
   * with its own unique primary worldbook (`<newName>_WB` + dedup suffix).
   * Preserves original PNG avatar via `/api/characters/duplicate`; degrades to `/api/characters/create`
   * when original PNG no longer exists on disk.
   */
  public async saveAsNewCardCopy(
    params: SaveAsNewCardCopyParams,
  ): Promise<SaveAsNewCardCopyOutcome> {
    const newName = params.newName.trim();
    if (!newName) {
      return { ok: false, error: '副本角色名称不能为空' };
    }

    return this.runSerialized<SaveAsNewCardCopyOutcome>(async () => {
      try {
        let newAvatar = '';
        let usedFallbackCreate = false;

        // 1. Duplicate original PNG (preserving avatar) or degrade to create if source missing
        const dupRes = await this.bridge.duplicateCharacterCard(params.sourceAvatar);
        if (dupRes.status === 'ok') {
          newAvatar = dupRes.avatar;
        } else {
          usedFallbackCreate = true;
          newAvatar = await this.bridge.createCharacterCard({ name: newName });
        }

        // 2. Create independent cloned primary worldbook when source has one
        let newWorldbookName = '';
        if (params.sourceWorldbook) {
          const baseName = params.worldbookBaseName?.trim() || `${newName}_WB`;
          const createdWb = await this.bridge.createUniqueWorldbook(
            baseName,
            deepClone(params.sourceWorldbook),
          );
          newWorldbookName = createdWb.name;
        }

        // 3. Read fresh target copy and write new name + full source content + isolated worldbook binding
        const freshCopy = await this.bridge.readFreshCharacter(newAvatar);
        const currentCopyCard = freshCopy.status === 'ok' ? freshCopy.card : {};

        const { payload } = buildRollbackMergePayload(
          newAvatar,
          currentCopyCard,
          params.sourceCard,
          newWorldbookName,
          this.bridge.getUnsetSentinel(),
        );

        payload.name = newName;
        const dataObj = (payload.data && typeof payload.data === 'object'
          ? payload.data
          : {}) as Record<string, unknown>;
        dataObj.name = newName;
        payload.data = dataObj;

        await this.bridge.mergeCharacterAttributes(newAvatar, payload);

        const hasCardRegex = getCardScopedRegexes(params.sourceCard).length > 0;
        return {
          ok: true,
          newAvatar,
          newWorldbookName,
          hasCardRegex,
          usedFallbackCreate,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    });
  }
}
