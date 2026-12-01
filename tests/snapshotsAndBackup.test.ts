import { describe, expect, it, vi } from 'vitest';
import type {
  BoundAssetState,
  RawCharacterCard,
  RawWorldbookData,
  SillyTavernContext,
  StagingDiffItem,
  ThreadDocument,
} from '@/types';
import { DEFAULT_UNSET_SENTINEL } from '@/domain/diffEngine';
import { computeFingerprint, deriveCardKey } from '@/domain/fingerprint';
import { AssetTransferService } from '@/services/assetTransferService';
import { AssetWriteTransaction } from '@/services/assetWriteTransaction';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import { MAX_ROLLING_SNAPSHOTS, SnapshotRepository } from '@/services/snapshotRepository';
import {
  CONFIG_FILE_NAME,
  getSnapshotDocFileName,
  getSnapshotIndexFileName,
  getThreadFileName,
  ServerFilesAdapter,
  ThreadRepository,
  THREADS_INDEX_FILE_NAME,
  type WorkbenchStorageProvider,
} from '@/services/storage';
import { createWorkbenchStore } from '@/state/workbenchStore';

function createInMemoryStorage(mode: 'server_files' | 'indexeddb' = 'server_files') {
  const files = new Map<string, string>();
  const storage: WorkbenchStorageProvider & { files: Map<string, string> } = {
    mode,
    files,
    async loadJson<T>(fileName: string): Promise<T | null> {
      const raw = files.get(fileName);
      return raw ? (JSON.parse(raw) as T) : null;
    },
    async saveJson<T>(fileName: string, data: T): Promise<void> {
      files.set(fileName, JSON.stringify(data));
    },
    async deleteFile(fileName: string): Promise<void> {
      files.delete(fileName);
    },
    async listTrackedFiles(): Promise<string[]> {
      return Array.from(files.keys()).sort();
    },
  };
  return storage;
}

function makeAsset(
  avatar: string,
  desc: string,
  opts: { worldName?: string; withWb?: boolean; withCharacterBook?: boolean; extraExtKey?: boolean } = {},
): BoundAssetState {
  const worldName = opts.worldName ?? 'Alice_WB';
  const withWb = opts.withWb !== false;
  const card: RawCharacterCard = {
    avatar,
    name: 'Alice',
    description: desc,
    first_mes: 'Hello!',
    fav: true,
    tags: ['original_tag'],
    chat: 'Alice - 2026-01-01',
    json_data: '{"redundant":"must_be_stripped"}',
    data: {
      name: 'Alice',
      description: desc,
      first_mes: 'Hello!',
      personality: 'Legacy P',
      system_prompt: 'Keep Sys',
      alternate_greetings: ['Alt 0'],
      tags: ['original_tag'],
      character_book: opts.withCharacterBook ? { name: 'Embedded', entries: [{ id: 0, content: 'Emb' }] } : undefined,
      extensions: {
        world: withWb ? worldName : '',
        regex_scripts: [
          {
            id: 'rx_base',
            scriptName: 'BaseRx',
            findRegex: '/foo/g',
            replaceString: 'bar',
            trimStrings: [],
            placement: [2],
            disabled: false,
            markdownOnly: true,
            promptOnly: false,
            runOnEdit: false,
            substituteRegex: 0,
            minDepth: null,
            maxDepth: null,
          },
        ],
        tavern_helper: { scripts: [{ id: 's1', name: 'Helper', enabled: true, content: 'v1' }] },
        ...(opts.extraExtKey ? { depth_prompt: { prompt: 'Later added', depth: 4, role: 'system' } } : {}),
      },
    },
  };
  const worldbook: RawWorldbookData | null = withWb
    ? {
        entries: {
          '0': {
            uid: 0,
            key: ['alice'],
            keysecondary: [],
            comment: 'Alice Bio',
            content: `WB content for ${desc}`,
            constant: false,
            selective: true,
            selectiveLogic: 0,
            order: 100,
            position: 0,
            disable: false,
            excludeRecursion: false,
            preventRecursion: false,
            delayUntilRecursion: 0,
            depth: 4,
            role: 0,
            scanDepth: null,
          },
        },
      }
    : null;

  return {
    avatar,
    card,
    primaryWorldbookName: withWb ? worldName : '',
    primaryWorldbookStatus: withWb ? 'loaded' : 'none',
    worldbook,
    cardFingerprint: computeFingerprint(card),
    worldbookFingerprint: worldbook ? computeFingerprint(worldbook) : null,
    loadedAt: Date.now(),
    externalModified: false,
  };
}

describe('Snapshots, Rollback (with UNSET), Save-as-Copy, Rename Migration & 3-Path Carry-Through', () => {
  it('locks Initial Baseline forever, enforces rolling cap 12, deduplicates identical hashes, cleans orphans, and handles character_book stripping rules', async () => {
    const storage = createInMemoryStorage();
    const repo = new SnapshotRepository(storage);
    const avatar = '爱丽丝 (1).png';
    const cardKey = deriveCardKey(avatar);

    // 1. Baseline snapshot with loaded worldbook: strips json_data & data.character_book
    const initialAsset = makeAsset(avatar, 'V0', { withWb: true, withCharacterBook: true });
    const baseRes = await repo.ensureInitialBaseline(initialAsset);
    expect(baseRes?.status).toBe('created');
    if (!baseRes || baseRes.status !== 'created') return;
    const baselineId = baseRes.snapshot.id;

    const baseDoc = await repo.loadSnapshotDocument(avatar, baselineId);
    expect(baseDoc).not.toBeNull();
    expect('json_data' in baseDoc!.card).toBe(false);
    expect('character_book' in (baseDoc!.card.data ?? {})).toBe(false);

    // Unbound card snapshot PRESERVES data.character_book (only copy!)
    const unboundAsset = makeAsset('Unbound.png', 'Unbound V0', { withWb: false, withCharacterBook: true });
    const unboundRes = await repo.ensureInitialBaseline(unboundAsset);
    expect(unboundRes?.status).toBe('created');
    if (unboundRes?.status === 'created') {
      const unboundDoc = await repo.loadSnapshotDocument('Unbound.png', unboundRes.snapshot.id);
      expect(unboundDoc?.card.data?.character_book).toBeDefined();
    }

    // 2. Identical content hash deduplicates without writing a second rolling file
    const dedup = await repo.createSnapshot(initialAsset, { reason: 'manual' });
    expect(dedup.status).toBe('deduplicated');
    expect(dedup.status === 'deduplicated' ? dedup.existingId : '').toBe(baselineId);

    // 3. Inject an orphan snapshot file under cardKey to verify orphan cleanup
    const orphanFile = getSnapshotDocFileName(cardKey, 'snap_orphan999');
    storage.files.set(orphanFile, JSON.stringify({ orphan: true }));

    // 4. Create 15 distinct rolling snapshots -> baseline MUST survive + exactly 12 rolling kept
    for (let i = 1; i <= 15; i++) {
      await new Promise((r) => setTimeout(r, 2));
      const asset = makeAsset(avatar, `Version ${i}`);
      const res = await repo.createSnapshot(asset, { reason: 'pre_write', label: `Snap ${i}` });
      expect(res.status).toBe('created');
    }

    const index = await repo.loadCardIndex(avatar);
    expect(index).not.toBeNull();
    expect(index!.baselineId).toBe(baselineId);
    const baselines = index!.snapshots.filter((s) => s.isBaseline);
    const rolling = index!.snapshots.filter((s) => !s.isBaseline);
    expect(baselines).toHaveLength(1);
    expect(baselines[0].id).toBe(baselineId);
    expect(rolling).toHaveLength(MAX_ROLLING_SNAPSHOTS);
    // Evicted snapshots and orphan file must have been deleted
    expect(storage.files.has(orphanFile)).toBe(false);

    // Cannot delete locked Initial Baseline
    await expect(repo.deleteRollingSnapshot(avatar, baselineId)).rejects.toThrow(/不可删除/);

    // 5. CardKey collision verification detects mismatched avatar in index
    const idxFile = getSnapshotIndexFileName(cardKey);
    const tampered = JSON.parse(storage.files.get(idxFile)!);
    tampered.avatar = 'DifferentCard.png';
    storage.files.set(idxFile, JSON.stringify(tampered));
    await expect(repo.loadCardIndex(avatar)).rejects.toThrow(/卡键冲突/);
  });

  it('performs exact rollback with UNSET_VALUE key deletion, preserves operational metadata, and isolates Save-as-Copy worldbooks (plus create fallback when original deleted)', async () => {
    const storage = createInMemoryStorage();
    const snapRepo = new SnapshotRepository(storage);

    const baseAsset = makeAsset('Alice.png', 'V0 Original', { extraExtKey: false });
    const baseRes = await snapRepo.ensureInitialBaseline(baseAsset);
    expect(baseRes?.status).toBe('created');
    const baselineId = baseRes?.status === 'created' ? baseRes.snapshot.id : '';

    // Mutated card on disk: adds depth_prompt extension key (absent in baseline!), alters fav/tags, changes description & tavern_helper & worldbook
    const diskCards = new Map<string, RawCharacterCard>([
      [
        'Alice.png',
        {
          ...JSON.parse(JSON.stringify(makeAsset('Alice.png', 'V2 Mutated', { extraExtKey: true }).card)),
          fav: false,
          tags: ['user_kept_tag'],
          chat: 'Alice - 2026-09-09',
        },
      ],
    ]);
    diskCards.get('Alice.png')!.data!.extensions!.tavern_helper = {
      scripts: [{ id: 's1', name: 'Helper', enabled: true, content: 'v2_changed' }],
      extraNestedKey: 'must_be_unset',
    };

    const diskWorldbooks = new Map<string, RawWorldbookData>([
      ['Alice_WB', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'V2 Mutated').worldbook!))],
    ]);
    let worldNames = Array.from(diskWorldbooks.keys());

    function applyMergeWithUnset(target: Record<string, unknown>, patch: Record<string, unknown>) {
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'avatar') continue;
        if (v === DEFAULT_UNSET_SENTINEL) {
          delete target[k];
        } else if (Array.isArray(v)) {
          target[k] = JSON.parse(JSON.stringify(v));
        } else if (v && typeof v === 'object') {
          if (!target[k] || typeof target[k] !== 'object' || Array.isArray(target[k])) {
            target[k] = {};
          }
          applyMergeWithUnset(target[k] as Record<string, unknown>, v as Record<string, unknown>);
        } else {
          target[k] = v;
        }
      }
    }

    const context: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      updateWorldInfoList: vi.fn(async () => {
        worldNames = Array.from(diskWorldbooks.keys());
      }),
      getWorldInfoNames: () => [...worldNames],
      saveWorldInfo: vi.fn(async (name: string, data: RawWorldbookData) => {
        diskWorldbooks.set(name, JSON.parse(JSON.stringify(data)));
      }),
      reloadWorldInfoEditor: vi.fn(),
      getOneCharacter: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/merge-attributes') {
        const c = diskCards.get(body.avatar);
        if (!c) return new Response('404', { status: 404 });
        applyMergeWithUnset(c as Record<string, unknown>, body);
        return new Response('OK', { status: 200 });
      }
      if (url === '/api/characters/duplicate') {
        const c = diskCards.get(body.avatar_url);
        if (!c) return new Response('404', { status: 404 });
        const path = `${body.avatar_url.replace(/\.png$/i, '')}_dup.png`;
        const dup = JSON.parse(JSON.stringify(c)) as RawCharacterCard;
        dup.avatar = path;
        diskCards.set(path, dup);
        return new Response(JSON.stringify({ path }), { status: 200 });
      }
      if (url === '/api/characters/create') {
        const path = `${body.ch_name}.png`;
        diskCards.set(path, { avatar: path, name: body.ch_name, data: { name: body.ch_name, extensions: {} } });
        return new Response(path, { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWorldbooks.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      if (url === '/api/worldinfo/edit') {
        diskWorldbooks.set(body.name, JSON.parse(JSON.stringify(body.data)));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
    const tx = new AssetWriteTransaction(bridge, () => snapRepo);

    // 1. Exact rollback to baseline
    const baseDoc = await snapRepo.loadSnapshotDocument('Alice.png', baselineId);
    const rb = await tx.executeRollback({ avatar: 'Alice.png', snapshotDoc: baseDoc! });
    expect(rb.status).toBe('ok');
    if (rb.status === 'ok') {
      expect(rb.tavernHelperChanged).toBe(true);
    }

    const restoredCard = diskCards.get('Alice.png')!;
    expect(restoredCard.data?.description).toBe('V0 Original');
    // Keys added after baseline must be deleted via UNSET_VALUE!
    expect('depth_prompt' in (restoredCard.data?.extensions ?? {})).toBe(false);
    expect('extraNestedKey' in ((restoredCard.data?.extensions?.tavern_helper ?? {}) as Record<string, unknown>)).toBe(false);
    // Operational metadata NOT rolled back!
    expect(restoredCard.fav).toBe(false);
    expect(restoredCard.tags).toEqual(['user_kept_tag']);
    expect(restoredCard.chat).toBe('Alice - 2026-09-09');
    // Primary worldbook restored
    expect(diskWorldbooks.get('Alice_WB')!.entries['0'].content).toBe('WB content for V0 Original');

    // 2. Save as New Card Copy creates isolated worldbook
    const copyRes = await tx.saveAsNewCardCopy({
      sourceAvatar: 'Alice.png',
      newName: 'AliceBranch',
      sourceCard: restoredCard,
      sourceWorldbook: diskWorldbooks.get('Alice_WB')!,
    });
    expect(copyRes.ok).toBe(true);
    if (!copyRes.ok) return;
    expect(copyRes.newAvatar).toBe('Alice_dup.png');
    expect(copyRes.newWorldbookName).toBe('AliceBranch_WB');
    expect(copyRes.hasCardRegex).toBe(true);
    expect(copyRes.usedFallbackCreate).toBe(false);

    // Modifying copy's worldbook does NOT mutate original Alice_WB
    diskWorldbooks.get('AliceBranch_WB')!.entries['0'].content = 'Mutated Copy WB';
    expect(diskWorldbooks.get('Alice_WB')!.entries['0'].content).toBe('WB content for V0 Original');

    // 3. If original PNG is deleted on disk, Save-as-Copy from snapshot gracefully falls back to `/api/characters/create`
    diskCards.delete('Alice.png');
    const fallbackCopy = await tx.saveAsNewCardCopy({
      sourceAvatar: 'Alice.png',
      newName: 'AliceRecovered',
      sourceCard: baseDoc!.card,
      sourceWorldbook: baseDoc!.worldbook,
    });
    expect(fallbackCopy.ok).toBe(true);
    if (fallbackCopy.ok) {
      expect(fallbackCopy.usedFallbackCreate).toBe(true);
      expect(fallbackCopy.newAvatar).toBe('AliceRecovered.png');
      expect(diskCards.get('AliceRecovered.png')?.data?.description).toBe('V0 Original');
    }
  });

  it('migrates snapshot index on card rename and preserves all Phase 2 thread fields across all 3 persistence/merge/backup/migration paths + Data Maid self-healing', async () => {
    const serverStorage = createInMemoryStorage('server_files');
    const idbStorage = createInMemoryStorage('indexeddb');
    const transfer = new AssetTransferService();

    // Seed snapshots under original avatar and migrate rename
    const snapRepo = new SnapshotRepository(serverStorage);
    const oldAvatar = '爱丽丝 (1).png';
    const newAvatar = '爱丽丝_新版.png';
    await snapRepo.ensureInitialBaseline(makeAsset(oldAvatar, 'Baseline V0'));
    await new Promise((r) => setTimeout(r, 2));
    await snapRepo.createSnapshot(makeAsset(oldAvatar, 'Rolling V1'), { reason: 'manual' });

    const migrated = await snapRepo.migrateCardRename(oldAvatar, newAvatar);
    expect(migrated).toBe(true);
    expect(await snapRepo.loadCardIndex(oldAvatar)).toBeNull();
    const renamedIndex = await snapRepo.loadCardIndex(newAvatar);
    expect(renamedIndex?.avatar).toBe(newAvatar);
    expect(renamedIndex?.snapshots).toHaveLength(2);

    // Create a rich Phase 2 ThreadDocument with boundCard, authoringMode, stagingDiff, and read_result/patchSummary/protocolNotice
    const diffItem: StagingDiffItem = {
      id: 'diff_roundtrip',
      op: {
        kind: 'card_field_update',
        field: 'description',
        edit: { mode: 'anchor', find: 'old', replace: 'new' },
        expectedBefore: 'old text',
      },
      summary: 'Anchor edit',
      selected: true,
      status: 'pending',
      createdAt: 100,
      updatedAt: 100,
    };

    const richThread: ThreadDocument = {
      schemaVersion: 1,
      id: 'th_phase2_rt',
      title: 'Alice Authoring',
      updatedAt: 5000,
      boundCard: { avatar: newAvatar, displayName: '爱丽丝' },
      authoringMode: 'patch',
      stagingDiff: [diffItem],
      messages: [
        { id: 'm1', role: 'user', kind: 'chat', content: 'Edit desc', createdAt: 10, status: 'done' },
        {
          id: 'm2',
          role: 'user',
          kind: 'read_result',
          readSummary: '已查阅：角色字段(description)',
          readTurnRootId: 'm1',
          content: 'Read payload',
          createdAt: 11,
          status: 'done',
        },
        {
          id: 'm3',
          role: 'assistant',
          kind: 'chat',
          content: 'Done!',
          readTurnRootId: 'm1',
          patchSummary: '生成 1 项待审改卡提案',
          protocolNotice: '校验提示测试',
          createdAt: 12,
          status: 'done',
        },
      ],
    };

    // Path 1: ThreadRepository save -> load round-trip
    await serverStorage.saveJson(getThreadFileName(richThread.id), richThread);
    await serverStorage.saveJson(THREADS_INDEX_FILE_NAME, {
      schemaVersion: 1,
      activeThreadId: richThread.id,
      threads: [
        {
          id: richThread.id,
          title: richThread.title,
          updatedAt: richThread.updatedAt,
          messageCount: richThread.messages.length,
          boundCardAvatar: newAvatar,
          boundCardName: '爱丽丝',
        },
      ],
    });
    const loaded1 = await new ThreadRepository(serverStorage).loadThread(richThread.id);
    expect(loaded1.status).toBe('ok');
    if (loaded1.status !== 'ok') return;
    expect(loaded1.thread.boundCard).toEqual(richThread.boundCard);
    expect(loaded1.thread.authoringMode).toBe('patch');
    expect(loaded1.thread.stagingDiff).toHaveLength(1);
    expect(loaded1.thread.messages[1].kind).toBe('read_result');
    expect(loaded1.thread.messages[1].readSummary).toBe('已查阅：角色字段(description)');
    expect(loaded1.thread.messages[2].patchSummary).toBe('生成 1 项待审改卡提案');
    expect(loaded1.thread.messages[2].protocolNotice).toBe('校验提示测试');

    // Path 2: Export backup WITH snapshots -> Restore into another storage that already has a LATER baseline -> preserves EARLIER baseline!
    const backupWithSnaps = await transfer.buildExportBundle(serverStorage, null, null, {
      includeSnapshots: true,
    });
    expect(backupWithSnaps.snapshots?.documents).toHaveLength(2);

    // Seed target storage with a later baseline for the same card
    const targetSnapRepo = new SnapshotRepository(idbStorage);
    await new Promise((r) => setTimeout(r, 5));
    await targetSnapRepo.createSnapshot(makeAsset(newAvatar, 'Later Device Baseline'), {
      reason: 'baseline',
      isBaseline: true,
      label: 'Later Baseline',
    });

    const restoreRes = await transfer.restoreBackupJson(idbStorage, backupWithSnaps.json);
    expect(restoreRes.ok).toBe(true);
    if (!restoreRes.ok) return;
    expect(restoreRes.mergedSnapshotCount).toBe(3);

    const mergedSnapIdx = await targetSnapRepo.loadCardIndex(newAvatar);
    // Earlier baseline from backup MUST win as locked baseline!
    expect(mergedSnapIdx?.baselineId).toBe(renamedIndex?.baselineId);
    expect(mergedSnapIdx?.snapshots.filter((s) => s.isBaseline)).toHaveLength(1);

    // Verify thread fields survived backup -> merge-restore (Path 3: assetMerge.cloneThread)
    const restoredThread = await new ThreadRepository(idbStorage).loadThread(richThread.id);
    expect(restoredThread.status).toBe('ok');
    if (restoredThread.status === 'ok') {
      expect(restoredThread.thread.boundCard?.avatar).toBe(newAvatar);
      expect(restoredThread.thread.authoringMode).toBe('patch');
      expect(restoredThread.thread.stagingDiff?.[0].id).toBe('diff_roundtrip');
      expect(restoredThread.thread.messages[1].readTurnRootId).toBe('m1');
    }

    // Verify Phase 1 old backup (WITHOUT `snapshots` field) imports cleanly with zero errors
    const backupWithoutSnaps = await transfer.buildExportBundle(serverStorage, null, null, {
      includeSnapshots: false,
    });
    expect(JSON.parse(backupWithoutSnaps.json).snapshots).toBeUndefined();
    const oldBackupRestore = await transfer.restoreBackupJson(
      createInMemoryStorage('indexeddb'),
      backupWithoutSnaps.json,
    );
    expect(oldBackupRestore.ok).toBe(true);

    // Verify storage migration ALWAYS includes snapshots
    const migratedStorage = createInMemoryStorage('indexeddb');
    const migRes = await transfer.migrateStorage(serverStorage, migratedStorage);
    expect(migRes.mergedSnapshotCount).toBe(2);

    // Verify Data Maid pointer self-healing on ServerFilesAdapter (writes host settings ONLY when changed)
    const saveSettingsDebounced = vi.fn();
    const mockCtx: SillyTavernContext = {
      extensionSettings: {
        character_attachments: {
          __st_card_workbench__: [{ url: `user/files/${CONFIG_FILE_NAME}` }],
        },
      },
      saveSettingsDebounced,
    };
    const adapter = new ServerFilesAdapter({ getContext: () => mockCtx });
    adapter.reconcileDataMaidPointers([
      CONFIG_FILE_NAME,
      THREADS_INDEX_FILE_NAME,
      getThreadFileName(richThread.id),
      getSnapshotIndexFileName(deriveCardKey(newAvatar)),
    ]);
    expect(saveSettingsDebounced).toHaveBeenCalledTimes(1);
    // Calling again with same set must NOT amplify settings.json writes!
    adapter.reconcileDataMaidPointers([
      CONFIG_FILE_NAME,
      THREADS_INDEX_FILE_NAME,
      getThreadFileName(richThread.id),
      getSnapshotIndexFileName(deriveCardKey(newAvatar)),
    ]);
    expect(saveSettingsDebounced).toHaveBeenCalledTimes(1);
  });

  it('enforces One-Thread-One-Card switching, selective Diff apply with inline tweak, and GenerationRunner persistence carry-through via store', async () => {
    const storage = createInMemoryStorage('server_files');
    const diskCards = new Map<string, RawCharacterCard>([
      ['Alice.png', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice Desc').card))],
      ['Bob.png', JSON.parse(JSON.stringify(makeAsset('Bob.png', 'Bob Desc', { worldName: 'Bob_WB' }).card))],
    ]);
    const diskWbs = new Map<string, RawWorldbookData>([
      ['Alice_WB', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice Desc').worldbook!))],
      ['Bob_WB', JSON.parse(JSON.stringify(makeAsset('Bob.png', 'Bob Desc', { worldName: 'Bob_WB' }).worldbook!))],
    ]);
    let wbNames = Array.from(diskWbs.keys());

    const context: SillyTavernContext = {
      characters: [
        { avatar: 'Alice.png', name: 'Alice' },
        { avatar: 'Bob.png', name: 'Bob' },
      ],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      updateWorldInfoList: vi.fn(async () => {
        wbNames = Array.from(diskWbs.keys());
      }),
      getWorldInfoNames: () => [...wbNames],
      saveWorldInfo: vi.fn(async (n: string, d: RawWorldbookData) => {
        diskWbs.set(n, JSON.parse(JSON.stringify(d)));
      }),
      reloadWorldInfoEditor: vi.fn(),
      getOneCharacter: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/merge-attributes') {
        const c = diskCards.get(body.avatar)!;
        if (body.description !== undefined) c.description = body.description;
        if (body.data?.description !== undefined) c.data!.description = body.data.description;
        if (body.data?.creator !== undefined) c.data!.creator = body.data.creator;
        return new Response('OK', { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWbs.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
    const fakeChannel = {
      checkCapability: () => ({ available: true, reason: null }),
      generate: vi.fn(async () => ({
        content: `<cw_patch>${JSON.stringify({
          ops: [
            { kind: 'card_field_update', field: 'description', edit: { mode: 'full', value: 'AI Desc Draft' }, summary: 'Update desc' },
            { kind: 'card_field_update', field: 'creator', edit: { mode: 'full', value: 'AI Author' }, summary: 'Update creator' },
          ],
        })}</cw_patch>`,
        reasoning: '',
        aborted: false,
      })),
    };

    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      channel: fakeChannel as never,
      storageFactory: () => storage,
    });
    await store.initialize();

    // Bind thread 1 to Alice.png and switch to patch mode
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');
    const aliceThreadId = store.activeThread.value.id;
    store.setAuthoringMode('patch');

    // Send message -> stages 2 diff items AND persists boundCard/authoringMode/stagingDiff through GenerationRunner!
    await store.sendUserMessage('Please update Alice');
    expect(store.stagingDiffItems.value).toHaveLength(2);

    // Reload directly from storage to verify GenerationRunner persisted Phase 2 fields!
    const persistedAlice = await new ThreadRepository(storage).loadThread(aliceThreadId);
    expect(persistedAlice.status).toBe('ok');
    if (persistedAlice.status === 'ok') {
      expect(persistedAlice.thread.boundCard?.avatar).toBe('Alice.png');
      expect(persistedAlice.thread.authoringMode).toBe('patch');
      expect(persistedAlice.thread.stagingDiff).toHaveLength(2);
    }

    // Unselect item 2 (creator), inline-tweak item 1 (description), and apply ONLY selected item
    const [item1, item2] = store.stagingDiffItems.value;
    store.toggleDiffItemSelected(item2.id);
    store.updateDiffItem(item1.id, (clone) => {
      if (clone.op.kind === 'card_field_update') {
        clone.op.edit = { mode: 'full', value: 'User Tweaked Desc' };
      }
      return clone;
    });

    const applyRes = await store.applySelectedStagingDiff();
    expect(applyRes.status).toBe('ok');
    expect(diskCards.get('Alice.png')!.data?.description).toBe('User Tweaked Desc');
    expect(diskCards.get('Alice.png')!.data?.creator ?? '').toBe('');
    expect(store.stagingDiffItems.value.find((i) => i.id === item1.id)?.status).toBe('applied');
    expect(store.stagingDiffItems.value.find((i) => i.id === item2.id)?.status).toBe('pending');

    // Switch target card to Bob.png -> creates isolated thread for Bob, zero diff/message pollution!
    await store.switchToTargetCard('Bob.png', 'Bob');
    expect(store.activeThread.value.id).not.toBe(aliceThreadId);
    expect(store.activeThread.value.boundCard?.avatar).toBe('Bob.png');
    expect(store.stagingDiffItems.value).toHaveLength(0);

    // Switch back to Alice.png -> automatically returns to Alice's thread with pending item2 intact!
    await store.switchToTargetCard('Alice.png', 'Alice');
    expect(store.activeThread.value.id).toBe(aliceThreadId);
    expect(store.stagingDiffItems.value).toHaveLength(2);

    await store.dispose();
  });
});
