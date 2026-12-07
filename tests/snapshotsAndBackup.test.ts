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
  it('locks Initial Baseline forever, enforces rolling cap 12, deduplicates identical hashes, cleans orphans, and unconditionally retains data.character_book', async () => {
    const storage = createInMemoryStorage();
    const repo = new SnapshotRepository(storage);
    const avatar = '爱丽丝 (1).png';
    const cardKey = deriveCardKey(avatar);

    // 1. Baseline snapshot with loaded worldbook: strips ONLY json_data and unconditionally retains data.character_book
    const initialAsset = makeAsset(avatar, 'V0', { withWb: true, withCharacterBook: true });
    const baseRes = await repo.ensureInitialBaseline(initialAsset);
    expect(baseRes?.status).toBe('created');
    if (!baseRes || baseRes.status !== 'created') return;
    const baselineId = baseRes.snapshot.id;

    const baseDoc = await repo.loadSnapshotDocument(avatar, baselineId);
    expect(baseDoc).not.toBeNull();
    expect('json_data' in baseDoc!.card).toBe(false);
    expect(baseDoc!.card.data?.character_book).toEqual(initialAsset.card.data?.character_book);

    // Unbound card snapshot ALSO retains data.character_book verbatim
    const unboundAsset = makeAsset('Unbound.png', 'Unbound V0', { withWb: false, withCharacterBook: true });
    const unboundRes = await repo.ensureInitialBaseline(unboundAsset);
    expect(unboundRes?.status).toBe('created');
    if (unboundRes?.status === 'created') {
      const unboundDoc = await repo.loadSnapshotDocument('Unbound.png', unboundRes.snapshot.id);
      expect(unboundDoc?.card.data?.character_book).toEqual(unboundAsset.card.data?.character_book);
    }

    // 2. Identical content hash deduplicates without writing a second rolling file
    const dedup = await repo.createSnapshot(initialAsset, { reason: 'manual' });
    expect(dedup.status).toBe('deduplicated');
    expect(dedup.status === 'deduplicated' ? dedup.existingId : '').toBe(baselineId);

    // 3. Inject an unrelated file under cardKey: P1-4① subtraction MUST NOT blindly delete it,
    //    while evicted rolling snapshots (> 12) MUST still be deleted precisely.
    const externalFile = getSnapshotDocFileName(cardKey, 'snap_external999');
    storage.files.set(externalFile, JSON.stringify({ external: true }));

    // 4. Create 15 distinct rolling snapshots -> baseline MUST survive + exactly 12 rolling kept
    const createdRollingIds: string[] = [];
    for (let i = 1; i <= 15; i++) {
      await new Promise((r) => setTimeout(r, 2));
      const asset = makeAsset(avatar, `Version ${i}`);
      const res = await repo.createSnapshot(asset, { reason: 'pre_write', label: `Snap ${i}` });
      expect(res.status).toBe('created');
      if (res.status === 'created') {
        createdRollingIds.push(res.snapshot.id);
      }
    }

    const index = await repo.loadCardIndex(avatar);
    expect(index).not.toBeNull();
    expect(index!.baselineId).toBe(baselineId);
    const baselines = index!.snapshots.filter((s) => s.isBaseline);
    const rolling = index!.snapshots.filter((s) => !s.isBaseline);
    expect(baselines).toHaveLength(1);
    expect(baselines[0].id).toBe(baselineId);
    expect(rolling).toHaveLength(MAX_ROLLING_SNAPSHOTS);
    // The 3 oldest evicted rolling snapshots (> 12) MUST have been deleted
    for (const evictedId of createdRollingIds.slice(0, 3)) {
      expect(storage.files.has(getSnapshotDocFileName(cardKey, evictedId))).toBe(false);
    }
    // Non-evicted external file MUST NOT be blindly deleted by createSnapshot
    expect(storage.files.has(externalFile)).toBe(true);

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
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWorldbooks.keys()) }), {
          status: 200,
        });
      }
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
    // Operational runtime metadata NOT rolled back (`fav`, `chat`), while editable card `tags` ARE rolled back (Phase 5A §3.1.4)
    expect(restoredCard.fav).toBe(false);
    expect(restoredCard.tags).toEqual(['original_tag']);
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
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), {
          status: 200,
        });
      }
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

  it('P1-5: protects overwritten WB_old during cross-worldbook rollback, preserves embedded character_book on deleted-card copy, and serializes concurrent snapshots', async () => {
    // --- Part 1: Cross-worldbook rollback dual protection backup ---
    const storage = createInMemoryStorage('server_files');
    const snapRepo = new SnapshotRepository(storage);

    const diskCards = new Map<string, RawCharacterCard>([
      ['Alice.png', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'V0 on WB_old', { worldName: 'WB_old' }).card))],
    ]);
    const diskWbs = new Map<string, RawWorldbookData>([
      ['WB_old', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'V0 on WB_old', { worldName: 'WB_old' }).worldbook!))],
      ['WB_new', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'V1 on WB_new', { worldName: 'WB_new' }).worldbook!))],
    ]);
    let wbNames = Array.from(diskWbs.keys());

    function applyMerge(target: Record<string, unknown>, patch: Record<string, unknown>) {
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
          applyMerge(target[k] as Record<string, unknown>, v as Record<string, unknown>);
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
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), {
          status: 200,
        });
      }
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/merge-attributes') {
        const c = diskCards.get(body.avatar);
        if (!c) return new Response('404', { status: 404 });
        applyMerge(c as Record<string, unknown>, body);
        return new Response('OK', { status: 200 });
      }
      if (url === '/api/characters/duplicate') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify({ path: 'dup.png' }), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/create') {
        const path = `${body.ch_name}.png`;
        diskCards.set(path, { avatar: path, name: body.ch_name, data: { name: body.ch_name, extensions: {} } });
        return new Response(path, { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWbs.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      if (url === '/api/worldinfo/edit') {
        diskWbs.set(body.name, JSON.parse(JSON.stringify(body.data)));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
    const tx = new AssetWriteTransaction(bridge, () => snapRepo);

    const initialRead = await bridge.readFreshBoundAsset('Alice.png');
    expect(initialRead.status).toBe('ok');
    if (initialRead.status !== 'ok') return;
    const baseRes = await snapRepo.ensureInitialBaseline(initialRead.asset);
    const oldSnapId = baseRes?.status === 'created' ? baseRes.snapshot.id : '';
    const oldSnapDoc = (await snapRepo.loadSnapshotDocument('Alice.png', oldSnapId))!;

    // Rebind Alice -> WB_new, and add a new valuable entry uid=99 to WB_old in the meantime!
    diskCards.get('Alice.png')!.data!.extensions!.world = 'WB_new';
    diskWbs.get('WB_old')!.entries['99'] = {
      uid: 99,
      key: ['later_secret'],
      keysecondary: [],
      comment: 'Added Later In WB_old',
      content: 'Important lore added while unbound',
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
    };

    const rb1 = await tx.executeRollback({ avatar: 'Alice.png', snapshotDoc: oldSnapDoc });
    expect(rb1.status).toBe('ok');
    expect(diskWbs.get('WB_old')!.entries['99']).toBeUndefined();

    // Verify dual pre_rollback protection snapshot for WB_old was saved AND can recover uid=99!
    const idxAfter = await snapRepo.loadCardIndex('Alice.png');
    const protectionMeta = idxAfter?.snapshots.find(
      (s) => s.reason === 'pre_rollback' && s.label.includes('WB_old'),
    );
    expect(protectionMeta).toBeDefined();
    const protectionDoc = (await snapRepo.loadSnapshotDocument('Alice.png', protectionMeta!.id))!;
    expect(protectionDoc.worldbook?.entries['99']?.content).toBe('Important lore added while unbound');

    // Recover WB_old from that protection snapshot
    const rb2 = await tx.executeRollback({ avatar: 'Alice.png', snapshotDoc: protectionDoc });
    expect(rb2.status).toBe('ok');
    expect(diskWbs.get('WB_old')!.entries['99']?.content).toBe('Important lore added while unbound');

    // --- Part 2: Deleted original card Save-as-Copy from embedded-only `data.character_book` snapshot ---
    const embAsset = makeAsset('EmbeddedOnly.png', 'Emb V0', {
      withWb: false,
      withCharacterBook: true,
    });
    const embSnapRes = await snapRepo.ensureInitialBaseline(embAsset);
    expect(embSnapRes?.status).toBe('created');
    const embDoc = (await snapRepo.loadSnapshotDocument(
      'EmbeddedOnly.png',
      embSnapRes?.status === 'created' ? embSnapRes.snapshot.id : '',
    ))!;
    expect(embDoc.card.data?.character_book).toBeDefined();

    // Original PNG does NOT exist in diskCards -> forces `/api/characters/create` fallback
    const copyEmb = await tx.saveAsNewCardCopy({
      sourceAvatar: 'EmbeddedOnly.png',
      newName: 'EmbeddedRecovered',
      sourceCard: embDoc.card,
      sourceWorldbook: embDoc.worldbook,
    });
    expect(copyEmb.ok).toBe(true);
    if (copyEmb.ok) {
      expect(copyEmb.usedFallbackCreate).toBe(true);
      expect(copyEmb.newWorldbookName).toBe('');
      const recovered = diskCards.get('EmbeddedRecovered.png')!;
      expect(recovered.data?.character_book).toEqual(embDoc.card.data?.character_book);
    }

    // --- Part 3: Concurrent createSnapshot calls on same card serialize with ZERO orphan deletion ---
    const delayedFiles = new Map<string, string>();
    const delayedStorage: WorkbenchStorageProvider = {
      mode: 'server_files',
      async loadJson<T>(fileName: string): Promise<T | null> {
        await new Promise((r) => setTimeout(r, 8));
        const raw = delayedFiles.get(fileName);
        return raw ? (JSON.parse(raw) as T) : null;
      },
      async saveJson<T>(fileName: string, data: T): Promise<void> {
        await new Promise((r) => setTimeout(r, 10));
        delayedFiles.set(fileName, JSON.stringify(data));
      },
      async deleteFile(fileName: string): Promise<void> {
        delayedFiles.delete(fileName);
      },
      async listTrackedFiles(): Promise<string[]> {
        return Array.from(delayedFiles.keys()).sort();
      },
    };
    const concurrentRepo = new SnapshotRepository(delayedStorage);
    const v1 = makeAsset('RaceCard.png', 'Version Alpha');
    const v2 = makeAsset('RaceCard.png', 'Version Beta');

    const [r1, r2] = await Promise.all([
      concurrentRepo.createSnapshot(v1, { reason: 'manual', label: 'Manual Alpha' }),
      concurrentRepo.createSnapshot(v2, { reason: 'pre_write', label: 'PreWrite Beta' }),
    ]);

    expect(r1.status).toBe('created');
    expect(r2.status).toBe('created');
    if (r1.status !== 'created' || r2.status !== 'created') return;

    const finalIdx = await concurrentRepo.loadCardIndex('RaceCard.png');
    expect(finalIdx?.snapshots).toHaveLength(2);
    expect(await concurrentRepo.loadSnapshotDocument('RaceCard.png', r1.snapshot.id)).not.toBeNull();
    expect(await concurrentRepo.loadSnapshotDocument('RaceCard.png', r2.snapshot.id)).not.toBeNull();
  });

  it('P1-2 & P1-6: sync-clears projection on switch + blocks send while loading + locks navigation during write + isolates late settlement + prevents empty regen disk writes', async () => {
    const storage = createInMemoryStorage('server_files');
    const diskCards = new Map<string, RawCharacterCard>([
      ['Alice.png', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice V0').card))],
      ['Bob.png', JSON.parse(JSON.stringify(makeAsset('Bob.png', 'Bob V0', { worldName: 'Bob_WB' }).card))],
    ]);
    const diskWbs = new Map<string, RawWorldbookData>([
      ['Alice_WB', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice V0').worldbook!))],
      ['Bob_WB', JSON.parse(JSON.stringify(makeAsset('Bob.png', 'Bob V0', { worldName: 'Bob_WB' }).worldbook!))],
    ]);
    let wbNames = Array.from(diskWbs.keys());

    let holdBobGet: (() => void) | null = null;
    let holdAliceMerge: (() => void) | null = null;
    let aliceMergeEntered: (() => void) | null = null;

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
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), {
          status: 200,
        });
      }
      if (url === '/api/characters/get') {
        if (body.avatar_url === 'Bob.png' && holdBobGet) {
          await new Promise<void>((resolve) => {
            holdBobGet = resolve;
          });
        }
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/merge-attributes') {
        if (body.avatar === 'Alice.png' && holdAliceMerge) {
          aliceMergeEntered?.();
          await new Promise<void>((resolve) => {
            holdAliceMerge = resolve;
          });
        }
        const c = diskCards.get(body.avatar)!;
        if (body.description !== undefined) c.description = body.description;
        if (body.data?.description !== undefined) c.data!.description = body.data.description;
        return new Response('OK', { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWbs.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });

    let rejectRegen!: (err: Error) => void;
    let regenStarted!: () => void;
    let callCount = 0;

    const fakeChannel = {
      checkCapability: () => ({ available: true, reason: null }),
      generate: vi.fn(async () => {
        callCount++;
        if (callCount === 1) {
          return {
            content: 'Original complete reply',
            reasoning: 'Original reasoning chain',
            aborted: false,
          };
        }
        regenStarted();
        return new Promise<never>((_resolve, reject) => {
          rejectRegen = reject;
        });
      }),
    };

    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      channel: fakeChannel as never,
      storageFactory: () => storage,
    });
    await store.initialize();

    // Create thread A bound to Alice and thread B bound to Bob
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');
    const threadAId = store.activeThread.value.id;

    // Seed thread A with a completed reply & one staged diff item
    await store.sendUserMessage('Draft intro for Alice');
    expect(store.activeThread.value.messages).toHaveLength(2);
    const origAssistantId = store.activeThread.value.messages[1].id;

    store.activeThread.value.stagingDiff = [
      {
        id: 'diff_a1',
        op: {
          kind: 'card_field_update',
          field: 'description',
          edit: { mode: 'full', value: 'Alice V1 Updated' },
          expectedBefore: 'Alice V0',
        },
        summary: 'Update Alice desc',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    await store.flushSaves();

    // --- P1-6: Mid-regenerate side save must NEVER write empty content placeholder to disk ---
    const regenStartedPromise = new Promise<void>((r) => {
      regenStarted = r;
    });
    const regenPromise = store.regenerateAssistantMessage(origAssistantId);
    await regenStartedPromise;

    // Trigger a side save (renaming thread) while regen placeholder is empty!
    store.renameThread(threadAId, 'Mid Regen Renamed Title');
    await store.flushSaves();

    const midDisk = await new ThreadRepository(storage).loadThread(threadAId);
    expect(midDisk.status).toBe('ok');
    if (midDisk.status === 'ok') {
      expect(midDisk.thread.title).toBe('Mid Regen Renamed Title');
      expect(midDisk.thread.messages[1].content).toBe('Original complete reply');
      expect(midDisk.thread.messages[1].reasoning).toBe('Original reasoning chain');
    }

    // Fail the regeneration -> must restore original reply in memory AND persist cleanly to disk
    rejectRegen(new Error('Simulated network timeout'));
    await regenPromise;
    await store.flushSaves();

    const postDisk = await new ThreadRepository(storage).loadThread(threadAId);
    expect(postDisk.status).toBe('ok');
    if (postDisk.status === 'ok') {
      expect(postDisk.thread.title).toBe('Mid Regen Renamed Title');
      expect(postDisk.thread.messages[1].content).toBe('Original complete reply');
      expect(postDisk.thread.messages[1].reasoning).toBe('Original reasoning chain');
      expect(postDisk.thread.messages[1].status).toBe('done');
    }

    // Create thread B bound to Bob, then switch back to thread A
    await store.switchToTargetCard('Bob.png', 'Bob');
    const threadBId = store.activeThread.value.id;
    await store.selectThread(threadAId);
    expect(store.boundAsset.value?.avatar).toBe('Alice.png');

    // --- P1-2 Part A: Switch A -> B while B's asset read is pending ---
    holdBobGet = () => undefined; // arm gate
    const selectBPromise = store.selectThread(threadBId);

    // Wait until activeThread switches to B while Bob's asset fetch is still held
    await new Promise((r) => setTimeout(r, 15));
    expect(store.activeThread.value.id).toBe(threadBId);
    // Old Alice projection MUST already be cleared synchronously (NEVER stale Alice!)
    expect(store.boundAsset.value).toBeNull();
    expect(store.boundAssetBlockReason.value).toContain('正在加载绑定角色卡资产');

    // Attempting to send while B is still loading MUST be blocked!
    const callsBeforeBlockedSend = fakeChannel.generate.mock.calls.length;
    await store.sendUserMessage('Should be blocked while Bob loads');
    expect(fakeChannel.generate.mock.calls.length).toBe(callsBeforeBlockedSend);
    expect(store.threadActionError.value).toContain('正在加载绑定角色卡资产');

    // Release Bob's asset fetch -> B finishes loading cleanly
    const releaseBob = holdBobGet as () => void;
    holdBobGet = null;
    releaseBob();
    await selectBPromise;
    expect(store.boundAsset.value?.avatar).toBe('Bob.png');
    expect(store.boundAssetBlockReason.value).toBeNull();

    // --- P1-2 Part B: Write-in-progress lock & origin-locked late settlement ---
    await store.selectThread(threadAId);
    expect(store.boundAsset.value?.avatar).toBe('Alice.png');

    holdAliceMerge = () => undefined;
    const mergeEnteredPromise = new Promise<void>((r) => {
      aliceMergeEntered = r;
    });
    const writeAPromise = store.applySelectedStagingDiff();
    await mergeEnteredPromise;
    expect(store.isWritingAsset.value).toBe(true);

    // All navigation / storage / unbind mutations MUST be blocked while isWritingAsset === true
    await store.selectThread(threadBId);
    expect(store.activeThread.value.id).toBe(threadAId);
    await store.createThread('Blocked Thread');
    expect(store.activeThread.value.id).toBe(threadAId);
    await store.unbindActiveThreadCard();
    expect(store.activeThread.value.boundCard?.avatar).toBe('Alice.png');
    await expect(store.switchStorageMode('indexeddb')).rejects.toThrow(/正在写入宿主资产/);

    // Simulate a forced view change to thread B before A's write settles (origin-locked settlement proof)
    const threadBLoaded = await new ThreadRepository(storage).loadThread(threadBId);
    expect(threadBLoaded.status).toBe('ok');
    if (threadBLoaded.status === 'ok') {
      store.activeThread.value = threadBLoaded.thread;
      store.boundAsset.value = makeAsset('Bob.png', 'Bob V0', { worldName: 'Bob_WB' });
    }

    // Release A's in-flight write
    const releaseAlice = holdAliceMerge as () => void;
    holdAliceMerge = null;
    releaseAlice();
    const writeRes = await writeAPromise;
    expect(writeRes.status).toBe('ok');

    // Thread B's live boundAsset MUST NOT be overwritten by late-settling Alice write!
    expect(store.activeThread.value.id).toBe(threadBId);
    expect(store.boundAsset.value?.avatar).toBe('Bob.png');

    // AND Thread A's persisted stagingDiff on disk MUST accurately mark diff_a1 as 'applied'!
    const reloadedA = await new ThreadRepository(storage).loadThread(threadAId);
    expect(reloadedA.status).toBe('ok');
    if (reloadedA.status === 'ok') {
      const settledItem = reloadedA.thread.stagingDiff?.find((d) => d.id === 'diff_a1');
      expect(settledItem?.status).toBe('applied');
      expect(settledItem?.selected).toBe(false);
    }

    await store.dispose();
  });

  it('P1-2: locks originThread at line 1 of createNewCardAndBindCurrentThread under write mutex so mid-flight switch attempts are blocked and forced view swap never binds thread B', async () => {
    const storage = createInMemoryStorage('server_files');
    const diskCards = new Map<string, RawCharacterCard>([
      ['Alice.png', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice V0').card))],
      ['Bob.png', JSON.parse(JSON.stringify(makeAsset('Bob.png', 'Bob V0', { worldName: 'Bob_WB' }).card))],
    ]);
    const diskWbs = new Map<string, RawWorldbookData>([
      ['Alice_WB', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice V0').worldbook!))],
      ['Bob_WB', JSON.parse(JSON.stringify(makeAsset('Bob.png', 'Bob V0', { worldName: 'Bob_WB' }).worldbook!))],
    ]);

    let holdCreateCard: (() => void) | null = null;
    let createCardEntered: (() => void) | null = null;

    const context: SillyTavernContext = {
      characters: [
        { avatar: 'Alice.png', name: 'Alice' },
        { avatar: 'Bob.png', name: 'Bob' },
      ],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      updateWorldInfoList: vi.fn(async () => undefined),
      getWorldInfoNames: () => Array.from(diskWbs.keys()),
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
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), { status: 200 });
      }
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWbs.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      if (url === '/api/worldinfo/edit') {
        diskWbs.set(body.name, JSON.parse(JSON.stringify(body.data)));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url === '/api/characters/create') {
        if (holdCreateCard) {
          createCardEntered?.();
          await new Promise<void>((resolve) => {
            holdCreateCard = resolve;
          });
        }
        const avatar = `${body.ch_name}.png`;
        diskCards.set(avatar, {
          avatar,
          name: body.ch_name,
          description: body.description ?? '',
          first_mes: body.first_mes ?? '',
          data: {
            name: body.ch_name,
            description: body.description ?? '',
            first_mes: body.first_mes ?? '',
            extensions: { world: body.world ?? '' },
          },
        });
        return new Response(avatar, { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      storageFactory: () => storage,
    });
    await store.initialize();

    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');
    const threadAId = store.activeThread.value.id;
    await store.switchToTargetCard('Bob.png', 'Bob');
    const threadBId = store.activeThread.value.id;
    await store.selectThread(threadAId);
    expect(store.activeThread.value.id).toBe(threadAId);

    // Arm deferred gate on `/api/characters/create`
    holdCreateCard = () => undefined;
    const createEnteredPromise = new Promise<void>((r) => {
      createCardEntered = r;
    });

    const createPromise = store.createNewCardAndBindCurrentThread({
      name: 'NewHero',
      description: 'Hero bio',
      createWorldbook: true,
    });
    // Synchronous mutex lock before any await completes!
    expect(store.isWritingAsset.value).toBe(true);

    await createEnteredPromise;

    // Attempting to switch to thread B while creating card MUST be blocked!
    await store.selectThread(threadBId);
    expect(store.activeThread.value.id).toBe(threadAId);

    // Simulate forced view switch to thread B before response settles
    const threadBLoaded = await new ThreadRepository(storage).loadThread(threadBId);
    expect(threadBLoaded.status).toBe('ok');
    if (threadBLoaded.status === 'ok') {
      store.activeThread.value = threadBLoaded.thread;
      store.boundAsset.value = makeAsset('Bob.png', 'Bob V0', { worldName: 'Bob_WB' });
    }

    // Release card creation response
    const releaseCreate = holdCreateCard as () => void;
    holdCreateCard = null;
    releaseCreate();

    const createdRes = await createPromise;
    expect(createdRes).toEqual({ ok: true, avatar: 'NewHero.png', worldbookName: 'NewHero_WB' });

    // Thread B (active view & disk) MUST remain bound to Bob.png untouched!
    expect(store.activeThread.value.id).toBe(threadBId);
    expect(store.activeThread.value.boundCard?.avatar).toBe('Bob.png');
    expect(store.boundAsset.value?.avatar).toBe('Bob.png');
    const diskB = await new ThreadRepository(storage).loadThread(threadBId);
    expect(diskB.status === 'ok' ? diskB.thread.boundCard?.avatar : null).toBe('Bob.png');

    // Thread A on disk MUST hold the newly created NewHero.png binding!
    const diskA = await new ThreadRepository(storage).loadThread(threadAId);
    expect(diskA.status === 'ok' ? diskA.thread.boundCard?.avatar : null).toBe('NewHero.png');

    await store.dispose();
  });

  it('P1-3②: dispose() waits for in-flight applySelectedStagingDiff settlement before flushing and closing so applied diff status is never dropped on close', async () => {
    const storage = createInMemoryStorage('server_files');
    const diskCards = new Map<string, RawCharacterCard>([
      ['Alice.png', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice Before Close').card))],
    ]);
    const diskWbs = new Map<string, RawWorldbookData>([
      ['Alice_WB', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice Before Close').worldbook!))],
    ]);

    let holdMerge: (() => void) | null = null;
    let mergeEntered: (() => void) | null = null;

    const context: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      updateWorldInfoList: vi.fn(async () => undefined),
      getWorldInfoNames: () => Array.from(diskWbs.keys()),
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
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), { status: 200 });
      }
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/merge-attributes') {
        if (holdMerge) {
          mergeEntered?.();
          await new Promise<void>((resolve) => {
            holdMerge = resolve;
          });
        }
        const c = diskCards.get(body.avatar)!;
        if (body.description !== undefined) c.description = body.description;
        if (body.data?.description !== undefined) c.data!.description = body.data.description;
        return new Response('OK', { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWbs.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      storageFactory: () => storage,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');
    const threadAId = store.activeThread.value.id;

    store.activeThread.value.stagingDiff = [
      {
        id: 'diff_close_1',
        op: {
          kind: 'card_field_update',
          field: 'description',
          edit: { mode: 'full', value: 'Alice After Mid-Close Write' },
          expectedBefore: 'Alice Before Close',
        },
        summary: 'Update desc before close',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    await store.flushSaves();

    holdMerge = () => undefined;
    const mergeEnteredPromise = new Promise<void>((r) => {
      mergeEntered = r;
    });
    const applyPromise = store.applySelectedStagingDiff();
    await mergeEnteredPromise;

    // Close workbench while write is mid-flight!
    let disposeSettled = false;
    const disposePromise = store.dispose().then(() => {
      disposeSettled = true;
    });

    await new Promise((r) => setTimeout(r, 15));
    expect(disposeSettled).toBe(false);

    // Now release the host merge request
    const releaseMerge = holdMerge as () => void;
    holdMerge = null;
    releaseMerge();

    const [applyRes] = await Promise.all([applyPromise, disposePromise]);
    expect(applyRes.status).toBe('ok');
    expect(disposeSettled).toBe(true);

    // Reload from storage after dispose(): applied status MUST have been flushed cleanly!
    const reloaded = await new ThreadRepository(storage).loadThread(threadAId);
    expect(reloaded.status).toBe('ok');
    if (reloaded.status === 'ok') {
      const item = reloaded.thread.stagingDiff?.find((d) => d.id === 'diff_close_1');
      expect(item?.status).toBe('applied');
      expect(item?.selected).toBe(false);
    }
  });

  it('P1-4① & ②: preserves all restored snapshots across alternating restore + manual snapshot calls, and protects unique embedded character_book when snapshot has non-empty missing primaryWorldbookName', async () => {
    // --- Part 1 (P1-4①): Alternating backup restore & manual snapshots -> zero lost snapshot files ---
    const sourceStorage = createInMemoryStorage('server_files');
    const sourceRepo = new SnapshotRepository(sourceStorage);
    const baseAsset = makeAsset('Alice.png', 'Backup V0');
    const b1 = await sourceRepo.ensureInitialBaseline(baseAsset);
    await new Promise((r) => setTimeout(r, 3));
    const b2 = await sourceRepo.createSnapshot(makeAsset('Alice.png', 'Backup V1'), {
      reason: 'manual',
      label: 'Backup Rolling 1',
    });
    expect(b1?.status).toBe('created');
    expect(b2.status).toBe('created');
    const backupBaseId = b1?.status === 'created' ? b1.snapshot.id : '';
    const backupRollingId = b2.status === 'created' ? b2.snapshot.id : '';

    const backupBundle = await new AssetTransferService().buildExportBundle(sourceStorage, null, null, {
      includeSnapshots: true,
    });

    const targetStorage = createInMemoryStorage('server_files');
    const diskCards = new Map<string, RawCharacterCard>([
      ['Alice.png', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Live V2').card))],
    ]);
    const diskWbs = new Map<string, RawWorldbookData>([
      ['Alice_WB', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Live V2').worldbook!))],
    ]);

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
      updateWorldInfoList: vi.fn(async () => undefined),
      getWorldInfoNames: () => Array.from(diskWbs.keys()),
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
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), { status: 200 });
      }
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
        const src = diskCards.get(body.avatar_url);
        if (!src) return new Response('404', { status: 404 });
        const path = `${body.avatar_url.replace(/\.png$/i, '')}_copy.png`;
        const dup = JSON.parse(JSON.stringify(src)) as RawCharacterCard;
        dup.avatar = path;
        diskCards.set(path, dup);
        return new Response(JSON.stringify({ path }), { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWbs.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      storageFactory: () => targetStorage,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');

    // Run backup restore AND manual snapshot back-to-back & concurrently on the same store!
    diskCards.get('Alice.png')!.description = 'Live V3 Manual';
    diskCards.get('Alice.png')!.data!.description = 'Live V3 Manual';
    const [restoreOutcome1, manualId1] = await Promise.all([
      store.importFullBackupJson(backupBundle.json),
      store.createManualSnapshot('Concurrent Manual 1'),
    ]);
    expect(restoreOutcome1.ok).toBe(true);
    expect(manualId1).toBeTruthy();

    diskCards.get('Alice.png')!.description = 'Live V4 Manual';
    diskCards.get('Alice.png')!.data!.description = 'Live V4 Manual';
    const manualId2 = await store.createManualSnapshot('After Restore Manual 2');
    expect(manualId2).toBeTruthy();

    const checkRepo = new SnapshotRepository(targetStorage);
    expect(await checkRepo.loadSnapshotDocument('Alice.png', backupBaseId)).not.toBeNull();
    expect(await checkRepo.loadSnapshotDocument('Alice.png', backupRollingId)).not.toBeNull();
    expect(await checkRepo.loadSnapshotDocument('Alice.png', manualId1!)).not.toBeNull();
    expect(await checkRepo.loadSnapshotDocument('Alice.png', manualId2!)).not.toBeNull();

    // --- Part 2 (P1-4②): Snapshot with missing primaryWorldbookName + worldbook:null + non-empty data.character_book ---
    const embeddedBook = {
      name: 'Only Embedded Lore',
      entries: [{ id: 0, keys: ['relic'], content: 'Must NEVER be unset on rollback!' }],
    };
    const missingWbCard: RawCharacterCard = {
      avatar: 'MissingWbCard.png',
      name: 'MissingWbCard',
      description: 'V0 with missing WB name',
      first_mes: 'Hi',
      data: {
        name: 'MissingWbCard',
        description: 'V0 with missing WB name',
        first_mes: 'Hi',
        character_book: JSON.parse(JSON.stringify(embeddedBook)),
        extensions: {
          world: 'Missing_WB',
        },
      },
    };
    diskCards.set('MissingWbCard.png', JSON.parse(JSON.stringify(missingWbCard)));

    // Capture baseline snapshot while Missing_WB does NOT exist on disk (status: 'missing', worldbook: null)
    const freshMissing = await bridge.readFreshBoundAsset('MissingWbCard.png');
    expect(freshMissing.status).toBe('ok');
    if (freshMissing.status !== 'ok') return;
    expect(freshMissing.asset.primaryWorldbookName).toBe('Missing_WB');
    expect(freshMissing.asset.primaryWorldbookStatus).toBe('missing');
    expect(freshMissing.asset.worldbook).toBeNull();

    const snapRepo2 = new SnapshotRepository(createInMemoryStorage('server_files'));
    const snapRes = await snapRepo2.ensureInitialBaseline(freshMissing.asset);
    expect(snapRes?.status).toBe('created');
    const missingWbSnapDoc = (await snapRepo2.loadSnapshotDocument(
      'MissingWbCard.png',
      snapRes?.status === 'created' ? snapRes.snapshot.id : '',
    ))!;
    expect(missingWbSnapDoc.primaryWorldbookName).toBe('Missing_WB');
    expect(missingWbSnapDoc.worldbook).toBeNull();
    expect(missingWbSnapDoc.card.data?.character_book).toEqual(embeddedBook);

    // Mutate card on disk and then rollback to snapshot
    diskCards.get('MissingWbCard.png')!.description = 'V1 Mutated';
    diskCards.get('MissingWbCard.png')!.data!.description = 'V1 Mutated';
    delete diskCards.get('MissingWbCard.png')!.data!.character_book;

    const tx2 = new AssetWriteTransaction(bridge, () => snapRepo2);
    const rbMissing = await tx2.executeRollback({
      avatar: 'MissingWbCard.png',
      snapshotDoc: missingWbSnapDoc,
    });
    expect(rbMissing.status).toBe('ok');
    // Embedded character_book MUST be fully restored and NOT unset despite extensions.world === 'Missing_WB'!
    expect(diskCards.get('MissingWbCard.png')!.data?.character_book).toEqual(embeddedBook);
    expect(diskCards.get('MissingWbCard.png')!.data?.extensions?.world).toBe('Missing_WB');

    // Save-as-copy from that snapshot also preserves embedded character_book
    const copyMissing = await tx2.saveAsNewCardCopy({
      sourceAvatar: 'MissingWbCard.png',
      newName: 'MissingWbCopy',
      sourceCard: missingWbSnapDoc.card,
      sourceWorldbook: missingWbSnapDoc.worldbook,
    });
    expect(copyMissing.ok).toBe(true);
    if (copyMissing.ok) {
      expect(copyMissing.newWorldbookName).toBe('');
      expect(diskCards.get(copyMissing.newAvatar)?.data?.character_book).toEqual(embeddedBook);
    }

    await store.dispose();
  });

  it('P2-1: blocks removeDiffItem/setAuthoringMode during active regeneration and restores exact pre-regeneration stagingDiff in memory and disk when multi-hop regen fails at hop 2', async () => {
    const storage = createInMemoryStorage('server_files');
    const diskCards = new Map<string, RawCharacterCard>([
      ['Alice.png', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice V0').card))],
    ]);
    const diskWbs = new Map<string, RawWorldbookData>([
      ['Alice_WB', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice V0').worldbook!))],
    ]);

    const context: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      updateWorldInfoList: vi.fn(async () => undefined),
      getWorldInfoNames: () => Array.from(diskWbs.keys()),
      saveWorldInfo: vi.fn(async () => undefined),
      reloadWorldInfoEditor: vi.fn(),
      getOneCharacter: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), { status: 200 });
      }
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWbs.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });

    let hop2Started!: () => void;
    let rejectHop2!: (err: Error) => void;
    let genCall = 0;

    const fakeChannel = {
      checkCapability: () => ({ available: true, reason: null }),
      generate: vi.fn(async () => {
        genCall++;
        if (genCall === 1) {
          return { content: 'Initial complete answer', reasoning: '', aborted: false };
        }
        if (genCall === 2) {
          // Multi-hop regen hop 1: emits BOTH a temporary <cw_patch> AND a <cw_read> triggering hop 2!
          return {
            content:
              '<cw_read>{"requests":[{"target":"card_fields","fields":["description"]}]}</cw_read>\n' +
              '<cw_patch>{"ops":[{"kind":"card_field_update","field":"creator","edit":{"mode":"full","value":"TempHop1Author"},"summary":"Temp Hop 1 Proposal"}]}</cw_patch>',
            reasoning: '',
            aborted: false,
          };
        }
        // Multi-hop regen hop 2: pauses so we can test locks, then fails!
        hop2Started();
        return new Promise<never>((_resolve, reject) => {
          rejectHop2 = reject;
        });
      }),
    };

    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      channel: fakeChannel as never,
      storageFactory: () => storage,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');
    const threadAId = store.activeThread.value.id;
    store.setAuthoringMode('patch');

    await store.sendUserMessage('Inspect and refine Alice');
    const origAssistantId = store.activeThread.value.messages[1].id;

    // Seed 2 pre-existing pending diffs before regeneration
    const preRegenDiffs: StagingDiffItem[] = [
      {
        id: 'diff_pre_1',
        op: {
          kind: 'card_field_update',
          field: 'description',
          edit: { mode: 'full', value: 'Pre Regen Desc 1' },
          expectedBefore: 'Alice V0',
        },
        summary: 'Pre Regen Diff 1',
        selected: true,
        status: 'pending',
        createdAt: 10,
        updatedAt: 10,
      },
      {
        id: 'diff_pre_2',
        op: {
          kind: 'card_field_update',
          field: 'character_version',
          edit: { mode: 'full', value: '2.0' },
          expectedBefore: '',
        },
        summary: 'Pre Regen Diff 2',
        selected: false,
        status: 'pending',
        createdAt: 20,
        updatedAt: 20,
      },
    ];
    store.activeThread.value.stagingDiff = JSON.parse(JSON.stringify(preRegenDiffs));
    // Persist the pre-regeneration stagingDiff baseline cleanly to disk before starting regen
    store.renameThread(threadAId, 'Pre Regen Thread');
    await store.flushSaves();

    const hop2StartedPromise = new Promise<void>((r) => {
      hop2Started = r;
    });
    const regenPromise = store.regenerateAssistantMessage(origAssistantId);
    await hop2StartedPromise;

    expect(store.isGenerating.value).toBe(true);
    // Hop 1 temporarily appended a 3rd diff item in memory
    expect(store.stagingDiffItems.value).toHaveLength(3);

    // Triggering a legitimate side-save (rename) mid-hop-2 MUST write ONLY the pre-regen stagingDiff to disk!
    store.renameThread(threadAId, 'Mid Multi-Hop Rename');
    await store.flushSaves();
    const midHopDisk = await new ThreadRepository(storage).loadThread(threadAId);
    expect(midHopDisk.status).toBe('ok');
    if (midHopDisk.status === 'ok') {
      expect(midHopDisk.thread.title).toBe('Mid Multi-Hop Rename');
      expect(midHopDisk.thread.stagingDiff?.map((d) => d.id)).toEqual(['diff_pre_1', 'diff_pre_2']);
      expect(midHopDisk.thread.messages[1].content).toBe('Initial complete answer');
    }

    // ALL diff and mode mutations MUST be blocked while regenerating!
    store.removeDiffItem('diff_pre_1');
    store.clearStagingDiff(false);
    store.toggleDiffItemSelected('diff_pre_1');
    store.setAuthoringMode('brainstorm');
    const blockedApply = await store.applySelectedStagingDiff();
    expect(blockedApply.status).toBe('error');

    expect(store.authoringMode.value).toBe('patch');
    expect(store.stagingDiffItems.value).toHaveLength(3);
    expect(store.stagingDiffItems.value[0].id).toBe('diff_pre_1');
    expect(store.stagingDiffItems.value[0].selected).toBe(true);

    // Fail hop 2 -> MUST restore exact pre-regeneration stagingDiff in BOTH memory and disk!
    rejectHop2(new Error('Simulated hop 2 stream failure'));
    await regenPromise;
    await store.flushSaves();

    expect(store.isGenerating.value).toBe(false);
    expect(store.stagingDiffItems.value.map((d) => d.id)).toEqual(['diff_pre_1', 'diff_pre_2']);
    expect(store.stagingDiffItems.value[0].selected).toBe(true);
    expect(store.stagingDiffItems.value[1].selected).toBe(false);
    expect(store.activeThread.value.messages[1].content).toBe('Initial complete answer');

    const reloaded = await new ThreadRepository(storage).loadThread(threadAId);
    expect(reloaded.status).toBe('ok');
    if (reloaded.status === 'ok') {
      expect(reloaded.thread.title).toBe('Mid Multi-Hop Rename');
      expect(reloaded.thread.stagingDiff?.map((d) => d.id)).toEqual(['diff_pre_1', 'diff_pre_2']);
      expect(reloaded.thread.messages[1].content).toBe('Initial complete answer');
      expect(reloaded.thread.authoringMode).toBe('patch');
    }

    await store.dispose();
  });

  it('P1-1 (final closure): keeps isWritingAsset true through post-writeTx persistOriginThread settlement and blocks regenerateAssistantMessage & sendUserMessage so applied diffs never revert to pending', async () => {
    const files = new Map<string, string>();
    let holdThreadSave: (() => void) | null = null;
    let threadSaveEntered: (() => void) | null = null;
    let targetThreadFile = '';

    const storage: WorkbenchStorageProvider & { files: Map<string, string> } = {
      mode: 'server_files',
      files,
      async loadJson<T>(fileName: string): Promise<T | null> {
        const raw = files.get(fileName);
        return raw ? (JSON.parse(raw) as T) : null;
      },
      async saveJson<T>(fileName: string, data: T): Promise<void> {
        if (targetThreadFile && fileName === targetThreadFile && holdThreadSave) {
          threadSaveEntered?.();
          await new Promise<void>((resolve) => {
            holdThreadSave = resolve;
          });
        }
        files.set(fileName, JSON.stringify(data));
      },
      async deleteFile(fileName: string): Promise<void> {
        files.delete(fileName);
      },
      async listTrackedFiles(): Promise<string[]> {
        return Array.from(files.keys()).sort();
      },
    };

    const diskCards = new Map<string, RawCharacterCard>([
      ['Alice.png', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice V0').card))],
    ]);
    const diskWbs = new Map<string, RawWorldbookData>([
      ['Alice_WB', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice V0').worldbook!))],
    ]);

    const context: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      updateWorldInfoList: vi.fn(async () => undefined),
      getWorldInfoNames: () => Array.from(diskWbs.keys()),
      saveWorldInfo: vi.fn(async () => undefined),
      reloadWorldInfoEditor: vi.fn(),
      getOneCharacter: vi.fn(async () => undefined),
      getCharacters: vi.fn(async () => undefined),
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), { status: 200 });
      }
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/merge-attributes') {
        const c = diskCards.get(body.avatar)!;
        if (body.description !== undefined) c.description = body.description;
        if (body.data?.description !== undefined) c.data!.description = body.data.description;
        return new Response('OK', { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWbs.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const fakeChannel = {
      checkCapability: () => ({ available: true, reason: null }),
      generate: vi.fn(async () => ({ content: 'Initial reply', reasoning: '', aborted: false })),
    };

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      channel: fakeChannel as never,
      storageFactory: () => storage,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');
    const threadId = store.activeThread.value.id;

    await store.sendUserMessage('Seed message');
    expect(fakeChannel.generate).toHaveBeenCalledTimes(1);
    const assistantId = store.activeThread.value.messages[1].id;

    store.activeThread.value.stagingDiff = [
      {
        id: 'diff_settle_1',
        op: {
          kind: 'card_field_update',
          field: 'description',
          edit: { mode: 'full', value: 'Alice V1 Settled' },
          expectedBefore: 'Alice V0',
        },
        summary: 'Update Alice desc',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    await store.flushSaves();

    // Pause AFTER writeTx.executeOps finishes, specifically during persistOriginThread's thread file save!
    targetThreadFile = getThreadFileName(threadId);
    holdThreadSave = () => undefined;
    const settleEnteredPromise = new Promise<void>((r) => {
      threadSaveEntered = r;
    });

    const applyPromise = store.applySelectedStagingDiff();
    // Synchronous lock before first await!
    expect(store.isWritingAsset.value).toBe(true);

    // Blocked while writeTx is in flight
    await store.sendUserMessage('Blocked during host write');
    await store.regenerateAssistantMessage(assistantId);
    expect(fakeChannel.generate).toHaveBeenCalledTimes(1);

    // Wait until writeTx has already finished and persistOriginThread is now paused on disk write
    await settleEnteredPromise;
    expect(store.isWritingAsset.value).toBe(true);

    // MUST STILL block sendUserMessage & regenerateAssistantMessage during settlement gap!
    await store.sendUserMessage('Blocked during post-writeTx settlement');
    expect(store.threadActionError.value).toContain('正在写入宿主资产或切换存储');
    await store.regenerateAssistantMessage(assistantId);
    expect(store.threadActionError.value).toContain('正在写入宿主资产或切换存储');
    expect(fakeChannel.generate).toHaveBeenCalledTimes(1);

    // Release settlement write
    const releaseSave = holdThreadSave as () => void;
    holdThreadSave = null;
    releaseSave();

    const applyRes = await applyPromise;
    expect(applyRes.status).toBe('ok');
    expect(store.isWritingAsset.value).toBe(false);

    // Applied diff stays applied in memory and on disk (never reverted to pending)
    expect(store.stagingDiffItems.value[0].status).toBe('applied');
    const diskThread = await new ThreadRepository(storage).loadThread(threadId);
    expect(diskThread.status === 'ok' ? diskThread.thread.stagingDiff?.[0].status : null).toBe('applied');

    await store.dispose();
  });

  it('P2-1 (final closure): locks isWritingAsset across switchStorageMode verification/migration so createNewCardAndBindCurrentThread is synchronously blocked with zero orphan card writes', async () => {
    const serverStorage = createInMemoryStorage('server_files');
    const idbFiles = new Map<string, string>();
    let holdTargetRead: (() => void) | null = null;
    let targetReadEntered: (() => void) | null = null;

    const idbStorage: WorkbenchStorageProvider = {
      mode: 'indexeddb',
      async loadJson<T>(fileName: string): Promise<T | null> {
        if (holdTargetRead) {
          targetReadEntered?.();
          await new Promise<void>((resolve) => {
            holdTargetRead = resolve;
          });
        }
        const raw = idbFiles.get(fileName);
        return raw ? (JSON.parse(raw) as T) : null;
      },
      async saveJson<T>(fileName: string, data: T): Promise<void> {
        idbFiles.set(fileName, JSON.stringify(data));
      },
      async deleteFile(fileName: string): Promise<void> {
        idbFiles.delete(fileName);
      },
      async listTrackedFiles(): Promise<string[]> {
        return Array.from(idbFiles.keys()).sort();
      },
    };

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ world_names: [] }), { status: 200 }));
    const bridge = new HostAssetBridge({
      fetchImpl: fetchMock as unknown as typeof fetch,
      getContext: () => ({
        characters: [],
        constants: { unset: DEFAULT_UNSET_SENTINEL },
        getRequestHeaders: () => ({}),
      }),
    });

    const store = createWorkbenchStore({
      hostAssetBridge: bridge,
      storageFactory: (mode) => (mode === 'server_files' ? serverStorage : idbStorage),
      storagePreferenceDeps: {
        localStorageImpl: {
          getItem: () => null,
          setItem: () => undefined,
        },
        getContext: () => null,
      },
    });
    await store.initialize();
    expect(store.storageMode.value).toBe('server_files');

    // Arm gate during candidate target storage verification inside switchStorageMode
    holdTargetRead = () => undefined;
    const readEnteredPromise = new Promise<void>((r) => {
      targetReadEntered = r;
    });

    const switchPromise = store.switchStorageMode('indexeddb', true);
    expect(store.isWritingAsset.value).toBe(true);

    await readEnteredPromise;
    expect(store.isWritingAsset.value).toBe(true);

    // Creating a new card during storage switch MUST be synchronously blocked with ZERO host API calls!
    fetchMock.mockClear();
    const blockedCreate = await store.createNewCardAndBindCurrentThread({
      name: 'OrphanBlockedHero',
      createWorldbook: true,
    });
    expect(blockedCreate.ok).toBe(false);
    if (!blockedCreate.ok) {
      expect(blockedCreate.error).toContain('正在写入宿主资产或切换存储');
    }
    expect(fetchMock).not.toHaveBeenCalled();

    // Release target storage verification -> storage switch completes cleanly
    const releaseRead = holdTargetRead as () => void;
    holdTargetRead = null;
    releaseRead();

    await switchPromise;
    expect(store.storageMode.value).toBe('indexeddb');
    expect(store.isWritingAsset.value).toBe(false);

    await store.dispose();
  });

  it('§2.1: enforces targetAvatar ownership across unbind, boundCard.missing direct rebind, CHARACTER_RENAMED on unbound active & inactive threads, explicit rebaseline, and force-overwrite', async () => {
    const storage = createInMemoryStorage('server_files');
    const diskCards = new Map<string, RawCharacterCard>([
      ['Alice.png', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice V0', { worldName: 'Alice_WB' }).card))],
      ['Bob.png', JSON.parse(JSON.stringify(makeAsset('Bob.png', 'Bob V0', { worldName: 'Bob_WB' }).card))],
    ]);
    diskCards.get('Bob.png')!.name = 'Bob';
    diskCards.get('Bob.png')!.data!.name = 'Bob';
    diskCards.get('Bob.png')!.data!.alternate_greetings = ['Bob Alt 0'];
    diskCards.get('Bob.png')!.data!.extensions!.regex_scripts = [];

    const diskWbs = new Map<string, RawWorldbookData>([
      ['Alice_WB', JSON.parse(JSON.stringify(makeAsset('Alice.png', 'Alice V0', { worldName: 'Alice_WB' }).worldbook!))],
      ['Bob_WB', JSON.parse(JSON.stringify(makeAsset('Bob.png', 'Bob V0', { worldName: 'Bob_WB' }).worldbook!))],
    ]);

    const eventHandlers = new Map<string, Set<(...args: unknown[]) => void>>();
    const eventSource = {
      on(ev: string, fn: (...args: unknown[]) => void) {
        if (!eventHandlers.has(ev)) eventHandlers.set(ev, new Set());
        eventHandlers.get(ev)!.add(fn);
      },
      removeListener(ev: string, fn: (...args: unknown[]) => void) {
        eventHandlers.get(ev)?.delete(fn);
      },
      emit(ev: string, ...args: unknown[]) {
        for (const fn of eventHandlers.get(ev) ?? []) {
          fn(...args);
        }
      },
    };

    function applyMerge(target: Record<string, unknown>, patch: Record<string, unknown>) {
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
          applyMerge(target[k] as Record<string, unknown>, v as Record<string, unknown>);
        } else {
          target[k] = v;
        }
      }
    }

    const context: SillyTavernContext = {
      characters: [
        { avatar: 'Alice.png', name: 'Alice' },
        { avatar: 'Bob.png', name: 'Bob' },
      ],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      eventSource: eventSource as never,
      eventTypes: {
        CHARACTER_RENAMED: 'character_renamed',
        CHARACTER_DELETED: 'characterDeleted',
        CHARACTER_EDITED: 'character_edited',
        WORLDINFO_UPDATED: 'worldinfo_updated',
      },
      getRequestHeaders: () => ({}),
      updateWorldInfoList: vi.fn(async () => undefined),
      getWorldInfoNames: () => Array.from(diskWbs.keys()),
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
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), { status: 200 });
      }
      if (url === '/api/characters/get') {
        const c = diskCards.get(body.avatar_url);
        return c ? new Response(JSON.stringify(c), { status: 200 }) : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/merge-attributes') {
        const c = diskCards.get(body.avatar);
        if (!c) return new Response('404', { status: 404 });
        applyMerge(c as Record<string, unknown>, body);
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
            { kind: 'greeting_add', value: 'Alice Exclusive Greeting', summary: 'Add Alice greeting' },
            {
              kind: 'regex_add',
              script: { scriptName: 'AliceRx', findRegex: '/alice/g', replaceString: 'ALICE' },
              summary: 'Add Alice regex',
            },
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

    // 1. Bind Thread 1 to Alice.png and generate greeting_add + regex_add via <cw_patch>
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');
    const thread1Id = store.activeThread.value.id;
    store.setAuthoringMode('patch');
    await store.sendUserMessage('Add greeting and regex for Alice');

    expect(store.stagingDiffItems.value).toHaveLength(2);
    expect(store.stagingDiffItems.value[0].targetAvatar).toBe('Alice.png');
    expect(store.stagingDiffItems.value[1].targetAvatar).toBe('Alice.png');

    // Also add an unstamped legacy pending greeting_add to verify unbind self-healing stamp
    store.activeThread.value.stagingDiff!.push({
      id: 'legacy_no_avatar',
      op: { kind: 'greeting_add', value: 'Legacy Alice Greeting' },
      summary: 'Legacy unstamped greeting_add',
      selected: true,
      status: 'pending',
      createdAt: 5,
      updatedAt: 5,
    });

    // 2. Unbind -> rebind to Bob.png -> applySelectedStagingDiff MUST block ALL items as cross-card conflict with ZERO Bob writes
    await store.unbindActiveThreadCard();
    expect(store.stagingDiffItems.value.every((i) => i.targetAvatar === 'Alice.png')).toBe(true);

    await store.bindActiveThreadToExistingCard('Bob.png', 'Bob');
    const crossCardBlocked = await store.applySelectedStagingDiff();
    expect(crossCardBlocked.status).toBe('conflict');
    if (crossCardBlocked.status === 'conflict') {
      expect(crossCardBlocked.conflicts).toHaveLength(3);
      for (const c of crossCardBlocked.conflicts) {
        expect(c.reason).toContain('Alice.png');
        expect(c.reason).toContain('Bob.png');
      }
    }
    expect(diskCards.get('Bob.png')!.data?.alternate_greetings).toEqual(['Bob Alt 0']);
    expect(diskCards.get('Bob.png')!.data?.extensions?.regex_scripts).toEqual([]);

    // 3. Verify `boundCard.missing` direct rebind (without unbind!) also stamps legacy items & blocks cross-card write
    await store.createThread('Missing Rebind Thread');
    const missingThreadId = store.activeThread.value.id;
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');
    store.activeThread.value.stagingDiff = [
      {
        id: 'missing_legacy_add',
        op: { kind: 'greeting_add', value: 'From Missing Alice' },
        summary: 'Unstamped before missing direct rebind',
        selected: true,
        status: 'pending',
        createdAt: 10,
        updatedAt: 10,
      },
    ];
    store.activeThread.value.boundCard = { avatar: 'Alice.png', displayName: 'Alice', missing: true };
    await store.bindActiveThreadToExistingCard('Bob.png', 'Bob');
    expect(store.stagingDiffItems.value[0].targetAvatar).toBe('Alice.png');
    const missingRebindBlocked = await store.applySelectedStagingDiff();
    expect(missingRebindBlocked.status).toBe('conflict');
    expect(diskCards.get('Bob.png')!.data?.alternate_greetings).toEqual(['Bob Alt 0']);

    // 4. Test CHARACTER_RENAMED (Alice.png -> Alice_New.png) while Thread 1 is UNBOUND and missingThread is INACTIVE & bound to Bob!
    await store.selectThread(thread1Id);
    await store.unbindActiveThreadCard();
    expect(store.activeThread.value.boundCard).toBeNull();

    // Perform rename on mock disk
    const renamedAlice = JSON.parse(JSON.stringify(diskCards.get('Alice.png')!)) as RawCharacterCard;
    renamedAlice.avatar = 'Alice_New.png';
    diskCards.delete('Alice.png');
    diskCards.set('Alice_New.png', renamedAlice);

    eventSource.emit('character_renamed', 'Alice.png', 'Alice_New.png');
    await new Promise((r) => setTimeout(r, 30));
    await store.flushSaves();

    // Active UNBOUND thread's pending proposals MUST have migrated to Alice_New.png
    expect(store.stagingDiffItems.value.every((i) => i.targetAvatar === 'Alice_New.png')).toBe(true);
    // Inactive thread bound to Bob MUST ALSO have its Alice-owned proposal migrated to Alice_New.png on disk!
    const inactiveReloaded = await new ThreadRepository(storage).loadThread(missingThreadId);
    expect(inactiveReloaded.status).toBe('ok');
    if (inactiveReloaded.status === 'ok') {
      expect(inactiveReloaded.thread.stagingDiff?.[0].targetAvatar).toBe('Alice_New.png');
    }

    // Rebind active thread back to Alice_New.png -> proposals now apply cleanly!
    await store.bindActiveThreadToExistingCard('Alice_New.png', 'Alice');
    const appliedAfterRename = await store.applySelectedStagingDiff();
    expect(appliedAfterRename.status).toBe('ok');
    expect(diskCards.get('Alice_New.png')!.data?.alternate_greetings).toContain('Alice Exclusive Greeting');
    expect(diskCards.get('Alice_New.png')!.data?.extensions?.regex_scripts?.some((r) => r.scriptName === 'AliceRx')).toBe(true);

    // 5. On Bob.png: explicit rebaselineDiffItem updates targetAvatar & rechecks bounds; force-overwrite explicitly allows apply
    await store.selectThread(missingThreadId);
    expect(store.activeThread.value.boundCard?.avatar).toBe('Bob.png');

    // Add an out-of-bounds greeting_update and a regex_add both owned by Alice_New.png
    store.activeThread.value.stagingDiff!.push(
      {
        id: 'oob_greet_update',
        targetAvatar: 'Alice_New.png',
        op: {
          kind: 'greeting_update',
          index: 5,
          edit: { mode: 'full', value: 'OOB' },
          expectedBefore: 'Old 5',
        },
        summary: 'Out-of-bounds greeting #5',
        selected: false,
        status: 'conflict',
        conflictReason: '目标角色卡不匹配',
        createdAt: 11,
        updatedAt: 11,
      },
      {
        id: 'force_rx_add',
        targetAvatar: 'Alice_New.png',
        op: {
          kind: 'regex_add',
          script: { scriptName: 'ForcedBobRx', findRegex: '/bob/g', replaceString: 'BOB' },
        },
        summary: 'Forced regex add',
        selected: false,
        status: 'conflict',
        conflictReason: '目标角色卡不匹配',
        createdAt: 12,
        updatedAt: 12,
      },
    );

    // Rebaseline valid greeting_add to Bob.png -> clears conflict and applies!
    store.rebaselineDiffItem('missing_legacy_add');
    const rebaselinedAdd = store.stagingDiffItems.value.find((i) => i.id === 'missing_legacy_add')!;
    expect(rebaselinedAdd.targetAvatar).toBe('Bob.png');
    expect(rebaselinedAdd.status).toBe('pending');

    // Rebaseline out-of-bounds greeting_update #5 -> targetAvatar becomes Bob.png, but immediate recheck honestly keeps conflict!
    store.rebaselineDiffItem('oob_greet_update');
    const rebaselinedOob = store.stagingDiffItems.value.find((i) => i.id === 'oob_greet_update')!;
    expect(rebaselinedOob.targetAvatar).toBe('Bob.png');
    expect(rebaselinedOob.status).toBe('conflict');
    expect(rebaselinedOob.conflictReason).toContain('#5');

    // Apply rebaselined greeting_add cleanly to Bob.png
    const bobApplyRebaselined = await store.applySelectedStagingDiff();
    expect(bobApplyRebaselined.status).toBe('ok');
    expect(diskCards.get('Bob.png')!.data?.alternate_greetings).toEqual(['Bob Alt 0', 'From Missing Alice']);

    // Explicitly force-overwrite cross-card regex_add onto Bob.png
    store.toggleDiffItemSelected('force_rx_add');
    const bobForced = await store.applySelectedStagingDiff({
      forceOverwriteConflictIds: ['force_rx_add'],
    });
    expect(bobForced.status).toBe('ok');
    expect(
      diskCards.get('Bob.png')!.data?.extensions?.regex_scripts?.some((r) => r.scriptName === 'ForcedBobRx'),
    ).toBe(true);

    // 6. Verify targetAvatar survives backup export -> merge-restore round-trip
    const transfer = new AssetTransferService();
    const exported = await transfer.buildExportBundle(storage, null, null, { includeSnapshots: false });
    const restoredStorage = createInMemoryStorage('indexeddb');
    const restored = await transfer.restoreBackupJson(restoredStorage, exported.json);
    expect(restored.ok).toBe(true);
    const loadedBack = await new ThreadRepository(restoredStorage).loadThread(missingThreadId);
    expect(loadedBack.status).toBe('ok');
    if (loadedBack.status === 'ok') {
      expect(loadedBack.thread.stagingDiff?.find((i) => i.id === 'oob_greet_update')?.targetAvatar).toBe(
        'Bob.png',
      );
    }

    await store.dispose();
  });

  it('§2.3: retains differing data.character_book alongside WB_Main on rollback, and passes ST-verified read-back & full-card field retention on deleted-card saveAsNewCardCopy', async () => {
    const storage = createInMemoryStorage('server_files');
    const snapRepo = new SnapshotRepository(storage);

    const embeddedBook = {
      name: 'UniqueEmbeddedBook',
      extensions: { book_flag: true },
      entries: [{ id: 7, content: 'Unique embedded lore distinct from WB_Main', keys: ['emb'] }],
    };

    const diskCards = new Map<string, RawCharacterCard>([
      [
        'HeroV3.png',
        {
          avatar: 'HeroV3.png',
          name: 'HeroV3',
          description: 'V3 Hero Desc',
          personality: 'Brave',
          scenario: 'Citadel',
          first_mes: 'Greetings!',
          mes_example: '<START>\nHero: Hi',
          creatorcomment: 'Author notes V3',
          fav: true,
          tags: ['fantasy', 'v3_card'],
          spec: 'chara_card_v3',
          spec_version: '3.0',
          custom_v3_root: 'keep_root_value',
          chat_size: 98765,
          data_size: 4321,
          date_last_chat: 1700000000000,
          date_added: 1690000000000,
          create_date: '2026-01-01T00:00:00.000Z',
          chat: 'HeroV3 - 2026-01-01',
          data: {
            name: 'HeroV3',
            description: 'V3 Hero Desc',
            personality: 'Brave',
            scenario: 'Citadel',
            first_mes: 'Greetings!',
            mes_example: '<START>\nHero: Hi',
            creator_notes: 'Author notes V3',
            system_prompt: 'Sys V3',
            post_history_instructions: 'Post V3',
            creator: 'CreatorX',
            character_version: '3.1',
            tags: ['fantasy', 'v3_card'],
            alternate_greetings: ['Alt V3'],
            group_only_greetings: ['Group greeting 1', 'Group greeting 2'],
            nickname: 'HeroNick',
            character_book: JSON.parse(JSON.stringify(embeddedBook)),
            extensions: {
              world: 'WB_Main',
              fav: true,
              regex_scripts: [],
              custom_plugin: { enabled: true, nested: { level: 3 } },
              // Deliberately omit `talkativeness` to test real ST readFromV2 line-552 behavior!
            },
          },
        },
      ],
    ]);

    const diskWbs = new Map<string, RawWorldbookData>([
      [
        'WB_Main',
        {
          entries: {
            '0': {
              uid: 0,
              key: ['main'],
              keysecondary: [],
              comment: 'WB_Main Entry',
              content: 'Standalone WB_Main content (different from embeddedBook!)',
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
        },
      ],
    ]);

    const recordedMergePayloads: Array<Record<string, unknown>> = [];

    function applyMerge(target: Record<string, unknown>, patch: Record<string, unknown>) {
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
          applyMerge(target[k] as Record<string, unknown>, v as Record<string, unknown>);
        } else {
          target[k] = v;
        }
      }
    }

    // Mirrors real SillyTavern `processCharacter` + `readFromV2` (including line-552 talkativeness quirk)
    function simulateRealSTGet(avatar: string, raw: RawCharacterCard): RawCharacterCard {
      const c = JSON.parse(JSON.stringify(raw)) as RawCharacterCard;
      const d = (c.data ?? {}) as Record<string, unknown>;
      const ext = (d.extensions ?? {}) as Record<string, unknown>;
      // `readFromV2` fieldMappings
      c.name = (d.name as string) ?? c.name;
      c.description = (d.description as string) ?? c.description;
      c.personality = (d.personality as string) ?? c.personality;
      c.scenario = (d.scenario as string) ?? c.scenario;
      c.first_mes = (d.first_mes as string) ?? c.first_mes;
      c.mes_example = (d.mes_example as string) ?? c.mes_example;
      c.tags = (d.tags as string[]) ?? c.tags;
      // Exact ST characters.js:526-552 behavior: `v2Value` overwrites even after defaultValue!
      if (ext.talkativeness === undefined) {
        delete c.talkativeness;
      } else {
        c.talkativeness = ext.talkativeness;
      }
      if (ext.fav === undefined) {
        delete c.fav;
      } else {
        c.fav = ext.fav;
      }
      // `processCharacter` dynamically recomputed runtime fields
      c.avatar = avatar;
      c.json_data = JSON.stringify(raw);
      c.date_added = Date.now();
      c.date_last_chat = 1711111111111;
      c.chat_size = 55555;
      c.data_size = 9999;
      c.create_date = c.create_date || '2026-02-02T00:00:00.000Z';
      c.chat = c.chat ?? `${c.name} - 2026-02-02`;
      return c;
    }

    // Mirrors real SillyTavern `TavernCardValidator.validate()`
    function validateLikeST(card: Record<string, unknown>): string | null {
      const v1Req = ['name', 'description', 'personality', 'scenario', 'first_mes', 'mes_example'];
      if (v1Req.every((f) => Object.prototype.hasOwnProperty.call(card, f))) {
        return null;
      }
      const d = card.data as Record<string, unknown> | undefined;
      if (card.spec === 'chara_card_v3' && Number(card.spec_version) >= 3 && d && typeof d === 'object') {
        return null;
      }
      return 'TavernCardValidator rejected card';
    }

    const context: SillyTavernContext = {
      characters: [{ avatar: 'HeroV3.png', name: 'HeroV3' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      updateWorldInfoList: vi.fn(async () => undefined),
      getWorldInfoNames: () => Array.from(diskWbs.keys()),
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
      if (url === '/api/settings/get') {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), { status: 200 });
      }
      if (url === '/api/characters/get') {
        const raw = diskCards.get(body.avatar_url);
        return raw
          ? new Response(JSON.stringify(simulateRealSTGet(body.avatar_url, raw)), { status: 200 })
          : new Response('404', { status: 404 });
      }
      if (url === '/api/characters/merge-attributes') {
        recordedMergePayloads.push(JSON.parse(JSON.stringify(body)));
        const c = diskCards.get(body.avatar);
        if (!c) return new Response('404', { status: 404 });
        applyMerge(c as Record<string, unknown>, body);
        const valErr = validateLikeST(c as Record<string, unknown>);
        if (valErr) return new Response(JSON.stringify({ error: valErr }), { status: 400 });
        return new Response('OK', { status: 200 });
      }
      if (url === '/api/characters/duplicate') {
        const src = diskCards.get(body.avatar_url);
        if (!src) return new Response('404', { status: 404 });
        const path = `${body.avatar_url.replace(/\.png$/i, '')}_dup.png`;
        const dup = JSON.parse(JSON.stringify(src)) as RawCharacterCard;
        dup.avatar = path;
        diskCards.set(path, dup);
        return new Response(JSON.stringify({ path }), { status: 200 });
      }
      if (url === '/api/characters/create') {
        // Mirrors real SillyTavern `charaFormatData` default keys (`depth_prompt`, `talkativeness: 0.5`, `fav: false`)
        const path = `${body.ch_name}.png`;
        diskCards.set(path, {
          avatar: path,
          name: body.ch_name,
          description: body.description || '',
          personality: '',
          scenario: '',
          first_mes: body.first_mes || '',
          mes_example: '',
          creatorcomment: '',
          talkativeness: 0.5,
          fav: false,
          tags: [],
          spec: 'chara_card_v2',
          spec_version: '2.0',
          data: {
            name: body.ch_name,
            description: body.description || '',
            personality: '',
            scenario: '',
            first_mes: body.first_mes || '',
            mes_example: '',
            creator_notes: '',
            system_prompt: '',
            post_history_instructions: '',
            tags: [],
            creator: '',
            character_version: '',
            alternate_greetings: [],
            extensions: {
              talkativeness: 0.5,
              fav: false,
              world: '',
              depth_prompt: { prompt: '', depth: 4, role: 'system' },
            },
          },
        });
        return new Response(path, { status: 200 });
      }
      if (url === '/api/worldinfo/get') {
        return new Response(JSON.stringify(diskWbs.get(body.name) ?? { entries: {} }), { status: 200 });
      }
      if (url === '/api/worldinfo/edit') {
        diskWbs.set(body.name, JSON.parse(JSON.stringify(body.data)));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('404', { status: 404 });
    }) as unknown as typeof fetch;

    const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
    const tx = new AssetWriteTransaction(bridge, () => snapRepo);

    // 1. Capture snapshot when BOTH WB_Main AND differing embedded `data.character_book` exist
    const fresh = await bridge.readFreshBoundAsset('HeroV3.png');
    expect(fresh.status).toBe('ok');
    if (fresh.status !== 'ok') return;

    const baseRes = await snapRepo.ensureInitialBaseline(fresh.asset);
    expect(baseRes?.status).toBe('created');
    if (!baseRes || baseRes.status !== 'created') return;
    const snapDoc = (await snapRepo.loadSnapshotDocument('HeroV3.png', baseRes.snapshot.id))!;

    // Snapshot MUST preserve embedded `data.character_book` verbatim even though WB_Main is loaded!
    expect(snapDoc.card.data?.character_book).toEqual(embeddedBook);
    expect(snapDoc.worldbook?.entries['0'].content).toContain('Standalone WB_Main');

    // 2. Delete embedded `character_book` & mutate custom plugin on disk, then rollback -> MUST restore embedded `character_book` cleanly!
    delete diskCards.get('HeroV3.png')!.data!.character_book;
    (diskCards.get('HeroV3.png')!.data!.extensions as Record<string, unknown>).extra_stale = 'remove_me';
    diskCards.get('HeroV3.png')!.data!.tags = ['keep_current_tag_on_rollback'];
    diskCards.get('HeroV3.png')!.data!.extensions!.fav = false;

    const rb = await tx.executeRollback({ avatar: 'HeroV3.png', snapshotDoc: snapDoc });
    expect(rb.status).toBe('ok');
    const afterRb = diskCards.get('HeroV3.png')!;
    expect(afterRb.data?.character_book).toEqual(embeddedBook);
    expect((afterRb.data?.extensions as Record<string, unknown>).extra_stale).toBeUndefined();
    expect((afterRb.data?.extensions as Record<string, unknown>).custom_plugin).toEqual({
      enabled: true,
      nested: { level: 3 },
    });
    // Rollback restores editable card `tags` (Phase 5A §3.1.4) while preserving operational `fav`
    expect(afterRb.data?.tags).toEqual(['fantasy', 'v3_card']);
    expect(afterRb.data?.extensions?.fav).toBe(false);

    // 3. Delete original card on disk -> Save-as-Copy from snapshot degrades to `/api/characters/create`
    //    MUST pass real ST `processCharacter` + `readFromV2` + `TavernCardValidator` + `verifyCardMatchesMergePayload`!
    recordedMergePayloads.length = 0;
    diskCards.delete('HeroV3.png');

    const recoveredCopy = await tx.saveAsNewCardCopy({
      sourceAvatar: 'HeroV3.png',
      newName: 'HeroV3Recovered',
      sourceCard: snapDoc.card,
      sourceWorldbook: snapDoc.worldbook,
    });
    expect(recoveredCopy.ok).toBe(true);
    if (!recoveredCopy.ok) return;
    expect(recoveredCopy.usedFallbackCreate).toBe(true);
    expect(recoveredCopy.newAvatar).toBe('HeroV3Recovered.png');
    expect(recoveredCopy.newWorldbookName).toBe('HeroV3Recovered_WB');

    // Verify merge payload NEVER wrote host runtime stats (`chat_size`, `data_size`, `date_last_chat`, etc.)
    const copyPayload = recordedMergePayloads[recordedMergePayloads.length - 1];
    for (const runtimeKey of ['json_data', 'shallow', 'date_added', 'date_last_chat', 'chat_size', 'data_size', 'chat', 'create_date']) {
      expect(runtimeKey in copyPayload).toBe(false);
    }

    const newCard = diskCards.get('HeroV3Recovered.png')!;
    expect(newCard.name).toBe('HeroV3Recovered');
    expect(newCard.data?.name).toBe('HeroV3Recovered');
    expect(newCard.fav).toBe(false);
    expect(newCard.data?.extensions?.fav).toBe(false);
    expect(newCard.tags).toEqual(['fantasy', 'v3_card']);
    expect(newCard.data?.tags).toEqual(['fantasy', 'v3_card']);
    expect(newCard.spec).toBe('chara_card_v3');
    expect(newCard.spec_version).toBe('3.0');
    expect(newCard.custom_v3_root).toBe('keep_root_value');
    expect(newCard.data?.group_only_greetings).toEqual(['Group greeting 1', 'Group greeting 2']);
    expect(newCard.data?.nickname).toBe('HeroNick');
    expect(newCard.data?.character_book).toEqual(embeddedBook);
    expect((newCard.data?.extensions as Record<string, unknown>).custom_plugin).toEqual({
      enabled: true,
      nested: { level: 3 },
    });
    // Stale default `depth_prompt` and `talkativeness` from `/api/characters/create` cleaned up cleanly!
    expect('depth_prompt' in (newCard.data?.extensions ?? {})).toBe(false);
    expect('talkativeness' in (newCard.data?.extensions ?? {})).toBe(false);
    // Standalone worldbook also cloned & isolated!
    expect(diskWbs.get('HeroV3Recovered_WB')?.entries['0'].content).toContain('Standalone WB_Main');
  });
});
