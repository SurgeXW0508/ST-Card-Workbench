import type {
  AssetWriteOutcome,
  BoundAssetState,
  CardSnapshotDocument,
  RawCharacterCard,
  RawWorldbookData,
  StagingDiffItem,
  StandaloneWorldbookState,
  StandaloneWorldbookWriteOutcome,
} from '@/types';
import { getCardScopedRegexes, getCardTextField } from '@/domain/cardCatalogBuilder';
import {
  applyOpsToFresh,
  applyWorldbookOpsToFresh,
  buildCardRestoreMergePayload,
  deepClone,
  evaluateOpsAgainstFresh,
  evaluateOpsAgainstStandaloneWorldbook,
  isWorldbookOperation,
  verifyCardMatchesMergePayload,
} from '@/domain/diffEngine';
import { computeFingerprint } from '@/domain/fingerprint';
import {
  HostAssetBridge,
  isPostWriteReadbackError,
  stripRedundantJsonData,
  UNCONFIRMED_READBACK_PREFIX,
} from './hostAssetBridge';
import { SnapshotRepository } from './snapshotRepository';

export interface ExecuteOpsParams {
  avatar: string;
  items: readonly StagingDiffItem[];
  forceOverwriteConflictIds?: ReadonlySet<string>;
  unlockedScriptIds?: ReadonlySet<string>;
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
  autoSanitizeWorldbookName?: boolean;
  skipSnapshotOnFailure?: boolean;
}

export interface ExecuteStandaloneWorldbookOpsParams {
  worldbookName: string;
  items: readonly StagingDiffItem[];
  forceOverwriteConflictIds?: ReadonlySet<string>;
  skipSnapshotOnFailure?: boolean;
  snapshotLabel?: string;
}

export interface ExecuteStandaloneWorldbookRollbackParams {
  worldbookName: string;
  snapshotDoc: CardSnapshotDocument;
  skipSnapshotOnFailure?: boolean;
}

export type CreateStandaloneWorldbookOutcome =
  | {
      status: 'ok';
      freshWorldbook: StandaloneWorldbookState;
    }
  | {
      status: 'unconfirmed';
      worldbookName: string;
      expectedFingerprint: string;
      error: string;
    }
  | {
      status: 'error';
      error: string;
    };

// All proposals are checked against one fresh snapshot. Reject overlapping writes
// before any snapshot or host change, including when forcing an external conflict.
function overlappingWriteError(items: readonly StagingDiffItem[]): string | null {
  const seen = new Map<string, Set<string>>();
  for (const { op } of items) {
    let target: string;
    let fields = ['*'];
    switch (op.kind) {
      case 'card_field_update':
        target = 'card:' + op.field;
        break;
      case 'greeting_set_main':
        target = 'card:first_mes';
        break;
      case 'greeting_update':
      case 'greeting_delete':
        target = 'greeting:' + op.index;
        break;
      case 'worldbook_update':
      case 'worldbook_delete':
        target = 'worldbook:' + op.uid;
        if (op.kind === 'worldbook_update') {
          fields = Object.keys(op.fields);
          if (op.contentEdit) fields.push('content');
        }
        break;
      case 'regex_update':
      case 'regex_delete':
        target = 'regex:' + op.id;
        if (op.kind === 'regex_update') fields = Object.keys(op.patch);
        break;
      case 'card_script_update':
      case 'card_script_delete':
        target = 'script:' + op.id;
        if (op.kind === 'card_script_update') {
          fields = Object.keys(op.patch);
          if (op.contentEdit) fields.push('content');
        }
        break;
      default:
        continue;
    }
    const previous = seen.get(target) ?? new Set<string>();
    if (previous.has('*') || fields.some((f) => previous.has(f) || (f === '*' && previous.size))) {
      return '多项提案修改了同一目标的相同字段，请只勾选其中一项后再写入。';
    }
    for (const field of fields) previous.add(field);
    seen.set(target, previous);
  }
  return null;
}

/**
 * Serialized host asset write transaction coordinator (Phase 2 §2.2, §2.4 & Pre-Merge Safety Hardening).
 * Ensures:
 * - Single in-flight host write per workbench instance (never blocks chat generation).
 * - Fresh server read before every op-level & worldbook-identity conflict check and lossless field merge.
 * - Pre-write bounded snapshot (default abort on snapshot failure unless explicitly overridden), plus
 *   cross-worldbook dual backup before overwriting a different existing worldbook during rollback.
 * - Deterministic write order: Primary Worldbook (with read-back check) -> Card merge-attributes.
 * - Mandatory post-write card read-back field verification (guards against silent `writeCharacterData` false).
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

  /**
   * Shares the single host-asset write mutex with store-level mutating flows
   * (`createNewCardAndBindCurrentThread`, `importFullBackupJson`) without introducing a second lock.
   */
  public runExclusive<T>(task: () => Promise<T>): Promise<T> {
    return this.runSerialized(task);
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
    const overlap = overlappingWriteError(params.items);
    if (overlap) return { status: 'error', error: overlap };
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

      // 2. Op-level, target-avatar, protected-script & primary-worldbook-identity conflict evaluation against fresh data
      const allConflicts = evaluateOpsAgainstFresh(
        params.items,
        freshAsset.card,
        freshAsset.worldbook,
        freshAsset.primaryWorldbookName,
        freshAsset.avatar,
        params.unlockedScriptIds,
      );
      // Preserve sticky conflict items (e.g. post-write unconfirmed read-back on non-idempotent add ops)
      // so blind retries without explicit refresh/rebaseline never duplicate entries.
      const detectedIds = new Set(allConflicts.map((c) => c.diffId));
      for (const item of params.items) {
        if (item.status === 'conflict' && !detectedIds.has(item.id)) {
          const isUnconfirmed = Boolean(item.conflictReason?.startsWith(UNCONFIRMED_READBACK_PREFIX));
          allConflicts.push({
            diffId: item.id,
            summary: item.summary,
            reason:
              item.conflictReason ||
              '该提案处于未确认冲突态，请先点击顶栏「刷新」核对最新内容，再决定移除或重新应用。',
            ...(isUnconfirmed ? { nonOverridable: true, conflictKind: 'unconfirmed_readback' as const } : {}),
          });
        }
      }
      if (params.items.some(item => item.op.kind === 'worldbook_add' && item.op.pendingBinding)) {
        // A second add, even via force overwrite, would duplicate an already dispatched create.
        return { status: 'conflict', conflicts: allConflicts, freshAsset };
      }
      const overrideSet = params.forceOverwriteConflictIds;
      // Stage 7.0 P1-A: Identity, missing target, pendingBinding, unconfirmed readback, and locked-script
      // conflicts are non-overridable and MUST NEVER be bypassed via forceOverwriteConflictIds.
      const blockingConflicts = overrideSet
        ? allConflicts.filter((c) => c.nonOverridable || !overrideSet.has(c.diffId))
        : allConflicts;

      if (blockingConflicts.length > 0) {
        return {
          status: 'conflict',
          conflicts: blockingConflicts,
          freshAsset,
        };
      }

      // 3. Dry-run lossless merge on top of fresh data before any side effects
      // Phase 5A (§3.1 item 4): when card has NO bound primary worldbook yet (`primaryWorldbookStatus === 'none'`)
      // and the batch contains `worldbook_add` ops, dry-run against a fresh blank `{ entries: {} }` worldbook
      // and auto-create & bind a dedicated `<cardName>_WB` inside this transaction.
      const hasWorldbookOps = params.items.some((item) => isWorldbookOperation(item.op));
      const shouldAutoCreateWorldbook =
        hasWorldbookOps &&
        freshAsset.primaryWorldbookStatus === 'none' &&
        !freshAsset.primaryWorldbookName &&
        !freshAsset.worldbook;

      const unsetSentinel = this.bridge.getUnsetSentinel();
      const applied = applyOpsToFresh(
        params.avatar,
        params.items,
        freshAsset.card,
        shouldAutoCreateWorldbook ? { entries: {} } : freshAsset.worldbook,
        unsetSentinel,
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
          tavernHelperChanged: false,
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

      const buildUnconfirmedReadbackConflicts = (opIds: readonly string[], detail: string) => {
        const idSet = new Set(opIds);
        return params.items
          .filter((item) => idSet.has(item.id))
          .map((item) => ({
            diffId: item.id,
            summary: item.summary,
            reason: `${UNCONFIRMED_READBACK_PREFIX}（${detail}），修改可能已在磁盘生效；请先点击顶栏「刷新」核对最新内容，避免重复新增。`,
            nonOverridable: true,
            conflictKind: 'unconfirmed_readback' as const,
          }));
      };

      // 5. Write order: Primary Worldbook FIRST (auto-create if unbound, or save existing with read-back check),
      //    then Card merge-attributes (including `data.extensions.world` binding when auto-created).
      let worldbookWritten = false;
      let effectiveCardChanged = applied.cardChanged;
      let effectiveMergePayload: Record<string, unknown> | null = applied.characterMergePayload
        ? deepClone(applied.characterMergePayload)
        : null;

      let createdName = '';
      const unconfirmedBinding = (detail: string, asset = freshAsset, cardDispatched = true): AssetWriteOutcome => {
        const fingerprint = computeFingerprint(applied.nextWorldbook);
        return {
          status: 'conflict',
          freshAsset: asset,
          conflicts: params.items.filter(item => cardDispatched || item.op.kind === 'worldbook_add').map(item => ({
            diffId: item.id,
            summary: item.summary,
            ...(item.op.kind === 'worldbook_add' ? { pendingBinding: { name: createdName, fingerprint } } : {}),
            reason: UNCONFIRMED_READBACK_PREFIX + '：专属书「' + createdName + '」绑定未确认（' + detail +
              '）。请先刷新，若书已创建但未绑定，请在资产页绑定该书，勿重复新增。',
            nonOverridable: true,
            conflictKind: item.op.kind === 'worldbook_add' ? 'pending_binding' as const : 'unconfirmed_readback' as const,
          })),
        };
      };

      if (applied.worldbookChanged) {
        if (shouldAutoCreateWorldbook && applied.nextWorldbook) {
          try {
            const cardName =
              getCardTextField(freshAsset.card, 'name').trim() ||
              params.avatar.replace(/\.[^.]+$/, '').trim() ||
              'Card';
            const createdWb = await this.bridge.createUniqueWorldbook(
              `${cardName}_WB`,
              applied.nextWorldbook,
              { autoSanitize: true, onCreateDispatched: name => { createdName = name; } },
            );
            createdName = createdWb.name;
            // Creating a book spans several host requests. Do not overwrite a binding changed meanwhile.
            const beforeBind = await this.bridge.readFreshBoundAsset(params.avatar);
            if (beforeBind.status !== 'ok' || beforeBind.asset.primaryWorldbookStatus !== 'none' ||
                beforeBind.asset.cardFingerprint !== freshAsset.cardFingerprint) {
              return unconfirmedBinding('建书期间角色卡发生变化，未执行绑定',
                beforeBind.status === 'ok' ? beforeBind.asset : freshAsset, false);
            }
            worldbookWritten = true;
            effectiveCardChanged = true;
            if (!effectiveMergePayload) {
              effectiveMergePayload = { avatar: params.avatar };
            }
            const dataPatch = (
              effectiveMergePayload.data &&
              typeof effectiveMergePayload.data === 'object' &&
              !Array.isArray(effectiveMergePayload.data)
                ? effectiveMergePayload.data
                : {}
            ) as Record<string, unknown>;
            const extPatch = (
              dataPatch.extensions &&
              typeof dataPatch.extensions === 'object' &&
              !Array.isArray(dataPatch.extensions)
                ? dataPatch.extensions
                : {}
            ) as Record<string, unknown>;
            extPatch.world = createdWb.name;
            dataPatch.extensions = extPatch;
            effectiveMergePayload.data = dataPatch;
          } catch (err) {
            if (createdName) return unconfirmedBinding(err instanceof Error ? err.message : String(err), freshAsset, false);
            return {
              status: 'error',
              error: err instanceof Error ? err.message : String(err),
            };
          }
        } else {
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
            if (isPostWriteReadbackError(err)) {
              return {
                status: 'conflict',
                conflicts: buildUnconfirmedReadbackConflicts(applied.worldbookOpIds, err.message),
                freshAsset,
              };
            }
            return {
              status: 'error',
              error: err instanceof Error ? err.message : String(err),
            };
          }
        }
      }

      if (effectiveCardChanged && effectiveMergePayload) {
        try {
          if (applied.preUnsetPayload) {
            await this.bridge.mergeCharacterAttributes(
              params.avatar,
              applied.preUnsetPayload,
            );
          }
          await this.bridge.mergeCharacterAttributes(
            params.avatar,
            effectiveMergePayload,
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          if (worldbookWritten) {
            const refreshed = await this.bridge.readFreshBoundAsset(params.avatar).catch(() => null);
            if (createdName) return unconfirmedBinding(message, refreshed?.status === 'ok' ? refreshed.asset : freshAsset);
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

      // 6. Post-write fresh read & mandatory card read-back field verification (P1-4 / P1-3 / P1-2)
      let postRead;
      try {
        postRead = await this.bridge.readFreshBoundAsset(params.avatar);
      } catch (err) {
        const message = `写入后回读角色卡失败：${err instanceof Error ? err.message : String(err)}`;
        if (createdName) return unconfirmedBinding(message);
        if (worldbookWritten) {
          return {
            status: 'partial_failure',
            appliedIds: applied.worldbookOpIds,
            failedIds: applied.cardOpIds,
            preWriteSnapshotId,
            error: `主世界书已验真落盘，但${message}；世界书提案已标记为已应用，请点击刷新同步视图。`,
            freshAsset: null,
          };
        }
        if (effectiveCardChanged) {
          return {
            status: 'conflict',
            conflicts: buildUnconfirmedReadbackConflicts(applied.cardOpIds, message),
            freshAsset,
          };
        }
        return { status: 'error', error: message };
      }

      if (postRead.status !== 'ok') {
        const message = '写入后回读角色卡失败：服务端未返回有效卡片';
        if (createdName) return unconfirmedBinding(message);
        if (worldbookWritten) {
          return {
            status: 'partial_failure',
            appliedIds: applied.worldbookOpIds,
            failedIds: applied.cardOpIds,
            preWriteSnapshotId,
            error: `主世界书已验真落盘，但${message}；世界书提案已标记为已应用。`,
            freshAsset: null,
          };
        }
        if (effectiveCardChanged) {
          return {
            status: 'conflict',
            conflicts: buildUnconfirmedReadbackConflicts(applied.cardOpIds, message),
            freshAsset,
          };
        }
        return { status: 'error', error: message };
      }

      if (createdName && (postRead.asset.primaryWorldbookName !== createdName ||
        postRead.asset.primaryWorldbookStatus !== 'loaded' ||
        postRead.asset.worldbookFingerprint !== computeFingerprint(applied.nextWorldbook))) {
        return unconfirmedBinding('绑定或内容与新建结果不符', postRead.asset);
      }
      if (effectiveCardChanged && effectiveMergePayload) {
        const verified = verifyCardMatchesMergePayload(
          postRead.asset.card,
          effectiveMergePayload,
          unsetSentinel,
        );
        if (!verified.ok) {
          const detail = verified.mismatches.slice(0, 4).join('；');
          if (worldbookWritten) {
            return {
              status: 'partial_failure',
              appliedIds: applied.worldbookOpIds,
              failedIds: applied.cardOpIds,
              preWriteSnapshotId,
              error: `主世界书已写入成功，但角色卡写后回读验真未通过（宿主可能静默落盘失败：${detail}）；角色卡项已保留在待审队列，可一键回滚至写前快照。`,
              freshAsset: postRead.asset,
            };
          }
          return {
            status: 'error',
            error: `角色卡写后回读验真失败，宿主未成功落盘（${detail}），修改未结算。`,
          };
        }
      }

      return {
        status: 'ok',
        appliedIds: [...applied.worldbookOpIds, ...applied.cardOpIds],
        preWriteSnapshotId,
        freshAsset: postRead.asset,
        tavernHelperChanged: applied.tavernHelperChanged,
        ...(createdName ? { createdWorldbookName: createdName } : {}),
      };
    });
  }

  /**
   * Exact full-card & primary-worldbook rollback to a captured snapshot (Phase 2 §2.4 item 3 + P1-4 + P1-5).
   * - Captures `pre_rollback` snapshot of current state first.
   * - When rolling back across worldbooks (target worldbook differs from current bound worldbook and
   *   already exists on host with differing content), captures an additional `pre_rollback` protection
   *   snapshot of the target worldbook BEFORE overwriting it (P1-5 item 1).
   * - Preserves embedded `data.character_book` whenever snapshot has NO actual standalone worldbook data
   *   (even if `primaryWorldbookName` is a non-empty missing worldbook name!).
   * - Verifies post-write card read-back fields (P1-4).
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
      if (snapshotDoc.targetScope === 'standalone_worldbook' || !snapshotDoc.card) {
        return {
          status: 'error',
          error: '该快照为独立世界书快照，不能用于角色卡回滚',
        };
      }
      let resolvedWorldName: string | null = snapshotDoc.primaryWorldbookName || null;
      let worldbookRestored = false;

      // 1. Restore primary worldbook first when present in snapshot
      if (snapshotDoc.primaryWorldbookName && snapshotDoc.worldbook) {
        let existingNames: string[];
        try {
          existingNames = await this.bridge.listWorldbookNames({ refresh: true });
        } catch (err) {
          return {
            status: 'error',
            error: `回滚前读取世界书列表失败：${err instanceof Error ? err.message : String(err)}`,
          };
        }

        const targetWbExists = existingNames.includes(snapshotDoc.primaryWorldbookName);

        // P1-5 item 1: Cross-worldbook rollback dual protection backup BEFORE overwriting existing WB_target
        if (
          targetWbExists &&
          snapshotDoc.primaryWorldbookName !== freshAsset.primaryWorldbookName
        ) {
          const currentTargetWbRead = await this.bridge.readFreshWorldbook(
            snapshotDoc.primaryWorldbookName,
            { knownNames: existingNames },
          );
          if (
            currentTargetWbRead.status === 'ok' &&
            computeFingerprint(currentTargetWbRead.worldbook) !==
              computeFingerprint(snapshotDoc.worldbook)
          ) {
            const protectionCard = deepClone(freshAsset.card);
            if (!protectionCard.data || typeof protectionCard.data !== 'object') {
              protectionCard.data = {};
            }
            if (
              !protectionCard.data.extensions ||
              typeof protectionCard.data.extensions !== 'object'
            ) {
              protectionCard.data.extensions = {};
            }
            protectionCard.data.extensions.world = snapshotDoc.primaryWorldbookName;

            const protectionAsset: BoundAssetState = {
              avatar: freshAsset.avatar,
              card: protectionCard,
              primaryWorldbookName: snapshotDoc.primaryWorldbookName,
              primaryWorldbookStatus: 'loaded',
              worldbook: currentTargetWbRead.worldbook,
              cardFingerprint: computeFingerprint(stripRedundantJsonData(protectionCard)),
              worldbookFingerprint: computeFingerprint(currentTargetWbRead.worldbook),
              loadedAt: Date.now(),
              externalModified: false,
            };

            const crossSnap = await this.capturePreWriteSnapshot(
              protectionAsset,
              'pre_rollback',
              `跨书回滚保护：覆盖「${snapshotDoc.primaryWorldbookName}」前备份`,
              Boolean(params.skipSnapshotOnFailure),
            );
            if (!crossSnap.ok) {
              return {
                status: 'snapshot_failed',
                error: `跨世界书覆盖前备份「${snapshotDoc.primaryWorldbookName}」失败，已中止回滚：${crossSnap.error}`,
              };
            }
          }
        }

        try {
          if (targetWbExists) {
            await this.bridge.saveWorldbookVerified(
              snapshotDoc.primaryWorldbookName,
              snapshotDoc.worldbook,
            );
            resolvedWorldName = snapshotDoc.primaryWorldbookName;
          } else {
            const recreated = await this.bridge.createUniqueWorldbook(
              snapshotDoc.primaryWorldbookName,
              snapshotDoc.worldbook,
              { autoSanitize: true },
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

      // 2. Restore full card content (including data.character_book, group_only_greetings, V2/V3 & custom extensions)
      //    minus host runtime & operational identity blacklist (`name`, `fav`, `tags`).
      const unsetSentinel = this.bridge.getUnsetSentinel();
      const { payload, preUnsetPayload, tavernHelperChanged } = buildCardRestoreMergePayload({
        mode: 'rollback',
        avatar: params.avatar,
        currentCard: freshAsset.card,
        sourceCard: snapshotDoc.card,
        targetWorldbookName: resolvedWorldName,
        unsetSentinel,
      });

      try {
        if (preUnsetPayload) {
          await this.bridge.mergeCharacterAttributes(params.avatar, preUnsetPayload);
        }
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

      // 3. Post-write fresh read & mandatory card read-back verification (P1-4)
      let postRead;
      try {
        postRead = await this.bridge.readFreshBoundAsset(params.avatar);
      } catch (err) {
        const message = `回滚后回读角色卡失败：${err instanceof Error ? err.message : String(err)}`;
        if (worldbookRestored) {
          return {
            status: 'partial_failure',
            appliedIds: ['rollback_worldbook'],
            failedIds: ['rollback_card'],
            preWriteSnapshotId,
            error: message,
            freshAsset: null,
          };
        }
        return { status: 'error', error: message };
      }

      if (postRead.status !== 'ok') {
        const message = '回滚后回读角色卡失败';
        if (worldbookRestored) {
          return {
            status: 'partial_failure',
            appliedIds: ['rollback_worldbook'],
            failedIds: ['rollback_card'],
            preWriteSnapshotId,
            error: message,
            freshAsset: null,
          };
        }
        return { status: 'error', error: message };
      }

      const verified = verifyCardMatchesMergePayload(
        postRead.asset.card,
        payload,
        unsetSentinel,
      );
      if (!verified.ok) {
        const detail = verified.mismatches.slice(0, 4).join('；');
        if (worldbookRestored) {
          return {
            status: 'partial_failure',
            appliedIds: ['rollback_worldbook'],
            failedIds: ['rollback_card'],
            preWriteSnapshotId,
            error: `回滚时主世界书已恢复，但角色卡回读验真失败（宿主未落盘：${detail}）；可使用回滚前快照恢复。`,
            freshAsset: postRead.asset,
          };
        }
        return {
          status: 'error',
          error: `回滚后角色卡回读验真失败，宿主未成功落盘（${detail}）。`,
        };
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
   * converted from embedded `data.character_book`) and writes `data.extensions.world` via
   * merge-attributes, verified by post-write card read-back.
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
            { autoSanitize: Boolean(params.autoSanitizeWorldbookName) },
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

      const bindPayload: Record<string, unknown> = {
        avatar: params.avatar,
        data: {
          extensions: {
            world: targetWorldName,
          },
        },
      };

      try {
        await this.bridge.mergeCharacterAttributes(params.avatar, bindPayload);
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

      // P1-4: Verify `data.extensions.world` actually persisted on disk
      const verified = verifyCardMatchesMergePayload(
        postRead.asset.card,
        bindPayload,
        this.bridge.getUnsetSentinel(),
      );
      if (!verified.ok) {
        return {
          status: 'error',
          error: `换绑世界书后角色卡回读验真失败，宿主未成功落盘（${verified.mismatches.join('；')}）。`,
        };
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
   * with its own unique primary worldbook (`<newName>_WB` + dedup suffix) or preserved embedded
   * `data.character_book` when no standalone worldbook exists (P1-4②), verified by post-write read-back.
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
        // 1. Validate / create independent cloned primary worldbook FIRST if source has one
        //    so invalid custom worldbook names fail cleanly before duplicating/creating the PNG!
        let newWorldbookName = '';
        if (params.sourceWorldbook) {
          const hasExplicitWbName = Boolean(params.worldbookBaseName?.trim());
          const baseName = hasExplicitWbName ? params.worldbookBaseName!.trim() : `${newName}_WB`;
          const createdWb = await this.bridge.createUniqueWorldbook(
            baseName,
            deepClone(params.sourceWorldbook),
            { autoSanitize: !hasExplicitWbName },
          );
          newWorldbookName = createdWb.name;
        }

        // 2. Duplicate original PNG (preserving avatar) or degrade to create if source missing
        let newAvatar = '';
        let usedFallbackCreate = false;

        const dupRes = await this.bridge.duplicateCharacterCard(params.sourceAvatar);
        if (dupRes.status === 'ok') {
          newAvatar = dupRes.avatar;
        } else {
          usedFallbackCreate = true;
          newAvatar = await this.bridge.createCharacterCard({ name: newName });
        }

        // 3. Read fresh target copy and write new name + full source content (tags, group_only_greetings,
        //    character_book, V2/V3 & custom extensions, fav=false) + isolated worldbook
        const freshCopy = await this.bridge.readFreshCharacter(newAvatar);
        const currentCopyCard = freshCopy.status === 'ok' ? freshCopy.card : {};
        const unsetSentinel = this.bridge.getUnsetSentinel();

        const { payload, preUnsetPayload } = buildCardRestoreMergePayload({
          mode: 'save_copy',
          avatar: newAvatar,
          currentCard: currentCopyCard,
          sourceCard: params.sourceCard,
          targetWorldbookName: newWorldbookName,
          newName,
          unsetSentinel,
        });

        if (preUnsetPayload) {
          await this.bridge.mergeCharacterAttributes(newAvatar, preUnsetPayload);
        }
        await this.bridge.mergeCharacterAttributes(newAvatar, payload);

        // 4. Mandatory post-write read-back verification (P1-4)
        const postCopy = await this.bridge.readFreshCharacter(newAvatar);
        if (postCopy.status !== 'ok') {
          return {
            ok: false,
            error: `另存副本「${newAvatar}」写后回读失败，服务端未找到新卡`,
          };
        }
        const verified = verifyCardMatchesMergePayload(
          postCopy.card,
          payload,
          unsetSentinel,
        );
        if (!verified.ok) {
          return {
            ok: false,
            error: `另存副本「${newAvatar}」回读验真失败，宿主未成功落盘（${verified.mismatches.slice(0, 4).join('；')}）`,
          };
        }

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

  // --- Phase 7B (§4.1): Native Standalone Worldbook Transactions (Zero `/api/characters/*` calls) ---

  private async captureStandalonePreWriteSnapshot(
    freshWorldbook: StandaloneWorldbookState,
    reason: 'pre_write' | 'pre_rollback',
    label: string | undefined,
    skipSnapshotOnFailure: boolean,
  ): Promise<{ ok: true; snapshotId: string | null } | { ok: false; error: string }> {
    try {
      const repo = this.getSnapshotRepo();
      const snapRes = await repo.createStandaloneWorldbookSnapshot(freshWorldbook, {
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

  public async executeStandaloneWorldbookOps(
    params: ExecuteStandaloneWorldbookOpsParams,
  ): Promise<StandaloneWorldbookWriteOutcome> {
    const overlap = overlappingWriteError(params.items);
    if (overlap) return { status: 'error', error: overlap };
    if (params.items.length === 0) {
      return { status: 'error', error: '没有待写入的独立世界书修改项' };
    }
    const wbName = params.worldbookName.trim();
    if (!wbName) {
      return { status: 'error', error: '当前会话尚未绑定独立世界书' };
    }

    return this.runSerialized<StandaloneWorldbookWriteOutcome>(async () => {
      let freshWb: StandaloneWorldbookState;
      try {
        freshWb = await this.bridge.readFreshStandaloneWorldbook(wbName);
      } catch (err) {
        return {
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        };
      }

      if (freshWb.status !== 'loaded' || !freshWb.worldbook) {
        return {
          status: 'worldbook_missing',
          error: `目标独立世界书「${wbName}」在服务端已不存在（可能被删除或改名）。原绑定书名已保留，请刷新核实、重新选书或新建同名书。`,
        };
      }

      const allConflicts = evaluateOpsAgainstStandaloneWorldbook(
        params.items,
        freshWb.worldbook,
        wbName,
      );
      const detectedIds = new Set(allConflicts.map((c) => c.diffId));
      for (const item of params.items) {
        if (item.status === 'conflict' && !detectedIds.has(item.id)) {
          const isUnconfirmed = Boolean(
            item.conflictReason?.startsWith(UNCONFIRMED_READBACK_PREFIX),
          );
          allConflicts.push({
            diffId: item.id,
            summary: item.summary,
            reason:
              item.conflictReason ||
              '该独立世界书提案处于未确认冲突态，请先点击顶栏「刷新」核对最新内容。',
            ...(isUnconfirmed
              ? { nonOverridable: true, conflictKind: 'unconfirmed_readback' as const }
              : {}),
          });
        }
      }

      const overrideSet = params.forceOverwriteConflictIds;
      const blockingConflicts = overrideSet
        ? allConflicts.filter((c) => c.nonOverridable || !overrideSet.has(c.diffId))
        : allConflicts;

      if (blockingConflicts.length > 0) {
        return {
          status: 'conflict',
          conflicts: blockingConflicts,
          freshWorldbook: freshWb,
        };
      }

      const applied = applyWorldbookOpsToFresh(params.items, freshWb.worldbook);
      if (!applied.ok) {
        return { status: 'error', error: applied.error };
      }

      if (!applied.changed) {
        return {
          status: 'ok',
          appliedIds: params.items.map((i) => i.id),
          preWriteSnapshotId: null,
          freshWorldbook: freshWb,
        };
      }

      const snapCheck = await this.captureStandalonePreWriteSnapshot(
        freshWb,
        'pre_write',
        params.snapshotLabel,
        Boolean(params.skipSnapshotOnFailure),
      );
      if (!snapCheck.ok) {
        return { status: 'snapshot_failed', error: snapCheck.error };
      }

      try {
        const saved = await this.bridge.saveWorldbookVerified(wbName, applied.nextWorldbook);
        return {
          status: 'ok',
          appliedIds: applied.appliedIds,
          preWriteSnapshotId: snapCheck.snapshotId,
          freshWorldbook: {
            worldbookName: wbName,
            status: 'loaded',
            worldbook: saved.worldbook,
            worldbookFingerprint: saved.fingerprint,
            loadedAt: Date.now(),
            externalModified: false,
          },
        };
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        if (isPostWriteReadbackError(err)) {
          return {
            status: 'conflict',
            conflicts: params.items.map((item) => ({
              diffId: item.id,
              summary: item.summary,
              reason: `${UNCONFIRMED_READBACK_PREFIX}（${detail}），修改可能已在磁盘生效；请先点击顶栏「刷新」核对最新内容，避免重复新增。`,
              nonOverridable: true,
              conflictKind: 'unconfirmed_readback' as const,
            })),
            freshWorldbook: freshWb,
          };
        }
        return { status: 'error', error: detail };
      }
    });
  }

  public async executeStandaloneWorldbookRollback(
    params: ExecuteStandaloneWorldbookRollbackParams,
  ): Promise<StandaloneWorldbookWriteOutcome> {
    const wbName = params.worldbookName.trim();
    const { snapshotDoc } = params;
    if (
      !wbName ||
      snapshotDoc.targetScope !== 'standalone_worldbook' ||
      snapshotDoc.worldbookName !== wbName ||
      !snapshotDoc.worldbook ||
      snapshotDoc.card !== null
    ) {
      return {
        status: 'error',
        error: `快照归属校验失败：无法将快照「${snapshotDoc.worldbookName || snapshotDoc.avatar}」回滚至独立世界书「${wbName}」`,
      };
    }

    return this.runSerialized<StandaloneWorldbookWriteOutcome>(async () => {
      let freshWb: StandaloneWorldbookState;
      try {
        freshWb = await this.bridge.readFreshStandaloneWorldbook(wbName);
      } catch (err) {
        return {
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        };
      }

      let preWriteSnapshotId: string | null = null;
      if (freshWb.status === 'loaded' && freshWb.worldbook) {
        const snapCheck = await this.captureStandalonePreWriteSnapshot(
          freshWb,
          'pre_rollback',
          `回滚至「${snapshotDoc.label}」前自动备份`,
          Boolean(params.skipSnapshotOnFailure),
        );
        if (!snapCheck.ok) {
          return { status: 'snapshot_failed', error: snapCheck.error };
        }
        preWriteSnapshotId = snapCheck.snapshotId;
      }

      try {
        const existingNames = await this.bridge.listWorldbookNames({ refresh: true });
        if (existingNames.includes(wbName)) {
          const saved = await this.bridge.saveWorldbookVerified(wbName, snapshotDoc.worldbook!);
          return {
            status: 'ok',
            appliedIds: [],
            preWriteSnapshotId,
            freshWorldbook: {
              worldbookName: wbName,
              status: 'loaded',
              worldbook: saved.worldbook,
              worldbookFingerprint: saved.fingerprint,
              loadedAt: Date.now(),
              externalModified: false,
            },
          };
        }

        // Recreate deleted book under the exact original name if it was removed externally
        const recreated = await this.bridge.createUniqueWorldbook(wbName, snapshotDoc.worldbook!, {
          autoSanitize: false,
        });
        return {
          status: 'ok',
          appliedIds: [],
          preWriteSnapshotId,
          freshWorldbook: {
            worldbookName: recreated.name,
            status: 'loaded',
            worldbook: recreated.worldbook,
            worldbookFingerprint: recreated.fingerprint,
            loadedAt: Date.now(),
            externalModified: false,
          },
        };
      } catch (err) {
        return {
          status: 'error',
          error: `回滚独立世界书「${wbName}」失败：${err instanceof Error ? err.message : String(err)}`,
        };
      }
    });
  }

  public async createStandaloneWorldbook(params: {
    worldbookName: string;
    initialData?: RawWorldbookData;
    autoSanitize?: boolean;
  }): Promise<CreateStandaloneWorldbookOutcome> {
    const initialClone = deepClone(params.initialData ?? { entries: {} });
    if (!initialClone.entries || typeof initialClone.entries !== 'object') {
      initialClone.entries = {};
    }
    const expectedFingerprint = computeFingerprint(initialClone);

    return this.runSerialized<CreateStandaloneWorldbookOutcome>(async () => {
      let dispatchedName = '';
      try {
        const created = await this.bridge.createUniqueWorldbook(
          params.worldbookName,
          initialClone,
          {
            autoSanitize: Boolean(params.autoSanitize),
            onCreateDispatched: (name) => {
              dispatchedName = name;
            },
          },
        );
        return {
          status: 'ok',
          freshWorldbook: {
            worldbookName: created.name,
            status: 'loaded',
            worldbook: created.worldbook,
            worldbookFingerprint: created.fingerprint,
            loadedAt: Date.now(),
            externalModified: false,
          },
        };
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        if (dispatchedName && isPostWriteReadbackError(err)) {
          return {
            status: 'unconfirmed',
            worldbookName: dispatchedName,
            expectedFingerprint,
            error: `${UNCONFIRMED_READBACK_PREFIX}：独立世界书「${dispatchedName}」已发送创建请求但回读校验失败（${detail}）。请先点击刷新核实宿主列表，避免重复新建同名书。`,
          };
        }
        return { status: 'error', error: detail };
      }
    });
  }
}
