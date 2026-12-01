import { describe, expect, it, vi } from 'vitest';
import type {
  RawCharacterCard,
  RawWorldbookData,
  SillyTavernContext,
  StagingDiffItem,
} from '@/types';
import { DEFAULT_UNSET_SENTINEL } from '@/domain/diffEngine';
import { AssetWriteTransaction } from '@/services/assetWriteTransaction';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import { SnapshotRepository } from '@/services/snapshotRepository';
import type { WorkbenchStorageProvider } from '@/services/storage/types';

function createMemoryStorage(failSaves = false): WorkbenchStorageProvider & {
  files: Map<string, string>;
  setFailSaves: (v: boolean) => void;
} {
  const files = new Map<string, string>();
  let shouldFail = failSaves;
  return {
    mode: 'server_files',
    files,
    setFailSaves: (v: boolean) => {
      shouldFail = v;
    },
    async loadJson<T>(fileName: string): Promise<T | null> {
      const raw = files.get(fileName);
      return raw ? (JSON.parse(raw) as T) : null;
    },
    async saveJson<T>(fileName: string, data: T): Promise<void> {
      if (shouldFail) throw new Error('Simulated snapshot disk full');
      files.set(fileName, JSON.stringify(data));
    },
    async deleteFile(fileName: string): Promise<void> {
      files.delete(fileName);
    },
    async listTrackedFiles(): Promise<string[]> {
      return Array.from(files.keys()).sort();
    },
  };
}

function createTxHarness() {
  const storage = createMemoryStorage();
  const snapRepo = new SnapshotRepository(storage);

  const diskCards = new Map<string, RawCharacterCard>([
    [
      'Alice.png',
      {
        avatar: 'Alice.png',
        name: 'Alice',
        description: 'Original description',
        first_mes: 'Original greeting',
        creatorcomment: 'Original notes',
        data: {
          name: 'Alice',
          description: 'Original description',
          first_mes: 'Original greeting',
          creator_notes: 'Original notes',
          alternate_greetings: ['Alt A', 'Alt B'],
          extensions: {
            world: 'Alice_WB',
            regex_scripts: [],
          },
        },
      },
    ],
  ]);

  const diskWorldbooks = new Map<string, RawWorldbookData>([
    [
      'Alice_WB',
      {
        entries: {
          '0': {
            uid: 0,
            key: ['k0'],
            keysecondary: [],
            comment: 'Entry 0',
            content: 'Content 0',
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
          '1': {
            uid: 1,
            key: ['k1'],
            keysecondary: [],
            comment: 'Entry 1',
            content: 'Content 1',
            constant: false,
            selective: true,
            selectiveLogic: 0,
            order: 90,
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

  let failCardMerge = false;

  function mergeDeep(target: Record<string, unknown>, patch: Record<string, unknown>) {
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
        mergeDeep(target[k] as Record<string, unknown>, v as Record<string, unknown>);
      } else {
        target[k] = v;
      }
    }
  }

  let worldNames = Array.from(diskWorldbooks.keys());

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
      const card = diskCards.get(body.avatar_url);
      return card
        ? new Response(JSON.stringify(card), { status: 200 })
        : new Response('Not found', { status: 404 });
    }
    if (url === '/api/characters/merge-attributes') {
      if (failCardMerge) {
        return new Response('Simulated card write failure', { status: 500 });
      }
      const card = diskCards.get(body.avatar);
      if (!card) return new Response('Not found', { status: 404 });
      mergeDeep(card as Record<string, unknown>, body);
      return new Response('OK', { status: 200 });
    }
    if (url === '/api/characters/duplicate') {
      const src = diskCards.get(body.avatar_url);
      if (!src) return new Response('Not found', { status: 404 });
      const path = `${body.avatar_url.replace(/\.png$/i, '')}_copy.png`;
      const dup = JSON.parse(JSON.stringify(src)) as RawCharacterCard;
      dup.avatar = path;
      diskCards.set(path, dup);
      return new Response(JSON.stringify({ path }), { status: 200 });
    }
    if (url === '/api/worldinfo/get') {
      const wb = diskWorldbooks.get(body.name) ?? { entries: {} };
      return new Response(JSON.stringify(wb), { status: 200 });
    }
    if (url === '/api/worldinfo/edit') {
      diskWorldbooks.set(body.name, JSON.parse(JSON.stringify(body.data)));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response('Not found', { status: 404 });
  }) as unknown as typeof fetch;

  const bridge = new HostAssetBridge({ fetchImpl, getContext: () => context });
  const tx = new AssetWriteTransaction(bridge, () => snapRepo);

  return {
    storage,
    snapRepo,
    bridge,
    tx,
    diskCards,
    diskWorldbooks,
    setFailCardMerge: (v: boolean) => {
      failCardMerge = v;
    },
  };
}

describe('AssetWriteTransaction — op-level conflict detection, partial failure & snapshot gating', () => {
  it('merges cleanly without false conflicts and preserves unrelated external edits on another device', async () => {
    const h = createTxHarness();

    // Another device edits creator_notes and worldbook entry uid=1 externally
    const card = h.diskCards.get('Alice.png')!;
    card.creatorcomment = 'External device notes';
    card.data!.creator_notes = 'External device notes';
    h.diskWorldbooks.get('Alice_WB')!.entries['1'].content = 'External device updated sword';

    // Our pending ops touch ONLY description and worldbook entry uid=0
    const items: StagingDiffItem[] = [
      {
        id: 'd_desc',
        op: {
          kind: 'card_field_update',
          field: 'description',
          edit: { mode: 'full', value: 'Local updated description' },
          expectedBefore: 'Original description',
        },
        summary: 'Update description',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'd_wb0',
        op: {
          kind: 'worldbook_update',
          uid: 0,
          fields: { content: 'Local updated entry 0' },
          expectedBefore: { content: 'Content 0' },
        },
        summary: 'Update entry 0',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const outcome = await h.tx.executeOps({ avatar: 'Alice.png', items });
    expect(outcome.status).toBe('ok');
    if (outcome.status !== 'ok') return;

    // Both local edits AND unrelated external edits are preserved!
    expect(h.diskCards.get('Alice.png')!.data?.description).toBe('Local updated description');
    expect(h.diskCards.get('Alice.png')!.data?.creator_notes).toBe('External device notes');
    expect(h.diskWorldbooks.get('Alice_WB')!.entries['0'].content).toBe('Local updated entry 0');
    expect(h.diskWorldbooks.get('Alice_WB')!.entries['1'].content).toBe('External device updated sword');
  });

  it('blocks same-item external conflict and supports force-overwrite exit only on confirmed conflict IDs', async () => {
    const h = createTxHarness();

    // Another device modifies description externally
    const card = h.diskCards.get('Alice.png')!;
    card.description = 'External device description';
    card.data!.description = 'External device description';

    const items: StagingDiffItem[] = [
      {
        id: 'd_conflict',
        op: {
          kind: 'card_field_update',
          field: 'description',
          edit: { mode: 'full', value: 'My local description' },
          expectedBefore: 'Original description',
        },
        summary: 'Update description',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    // 1. Default executeOps must pause with conflict without touching disk
    const blocked = await h.tx.executeOps({ avatar: 'Alice.png', items });
    expect(blocked.status).toBe('conflict');
    if (blocked.status !== 'conflict') return;
    expect(blocked.conflicts).toHaveLength(1);
    expect(blocked.conflicts[0].diffId).toBe('d_conflict');
    expect(h.diskCards.get('Alice.png')!.data?.description).toBe('External device description');

    // 2. Exit 3: user explicitly confirms force overwrite on conflict ID
    const forced = await h.tx.executeOps({
      avatar: 'Alice.png',
      items,
      forceOverwriteConflictIds: new Set(['d_conflict']),
    });
    expect(forced.status).toBe('ok');
    expect(h.diskCards.get('Alice.png')!.data?.description).toBe('My local description');
  });

  it('reports partial_failure when worldbook succeeds but card write fails, and rolls back cleanly via preWriteSnapshotId', async () => {
    const h = createTxHarness();
    h.setFailCardMerge(true);

    const items: StagingDiffItem[] = [
      {
        id: 'd_wb0',
        op: {
          kind: 'worldbook_update',
          uid: 0,
          fields: { content: 'New WB content' },
          expectedBefore: { content: 'Content 0' },
        },
        summary: 'Update WB 0',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'd_card',
        op: {
          kind: 'card_field_update',
          field: 'description',
          edit: { mode: 'full', value: 'New card desc' },
          expectedBefore: 'Original description',
        },
        summary: 'Update desc',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const res = await h.tx.executeOps({ avatar: 'Alice.png', items });
    expect(res.status).toBe('partial_failure');
    if (res.status !== 'partial_failure') return;

    expect(res.appliedIds).toEqual(['d_wb0']);
    expect(res.failedIds).toEqual(['d_card']);
    expect(res.preWriteSnapshotId).toBeTruthy();
    expect(h.diskWorldbooks.get('Alice_WB')!.entries['0'].content).toBe('New WB content');
    expect(h.diskCards.get('Alice.png')!.data?.description).toBe('Original description');

    // Recover consistency using preWriteSnapshotId once card endpoint recovers
    h.setFailCardMerge(false);
    const snapDoc = await h.snapRepo.loadSnapshotDocument('Alice.png', res.preWriteSnapshotId!);
    expect(snapDoc).not.toBeNull();

    const rb = await h.tx.executeRollback({
      avatar: 'Alice.png',
      snapshotDoc: snapDoc!,
    });
    expect(rb.status).toBe('ok');
    expect(h.diskWorldbooks.get('Alice_WB')!.entries['0'].content).toBe('Content 0');
  });

  it('aborts write by default if pre-write snapshot fails, and proceeds only when skipSnapshotOnFailure is explicitly true', async () => {
    const h = createTxHarness();
    h.storage.setFailSaves(true);

    const items: StagingDiffItem[] = [
      {
        id: 'd1',
        op: {
          kind: 'card_field_update',
          field: 'description',
          edit: { mode: 'full', value: 'After write' },
          expectedBefore: 'Original description',
        },
        summary: 'Update desc',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    // Default: must abort with snapshot_failed and ZERO host mutations
    const aborted = await h.tx.executeOps({ avatar: 'Alice.png', items });
    expect(aborted.status).toBe('snapshot_failed');
    expect(h.diskCards.get('Alice.png')!.data?.description).toBe('Original description');

    // Explicit user override: skipSnapshotOnFailure = true
    const continued = await h.tx.executeOps({
      avatar: 'Alice.png',
      items,
      skipSnapshotOnFailure: true,
    });
    expect(continued.status).toBe('ok');
    if (continued.status === 'ok') {
      expect(continued.preWriteSnapshotId).toBeNull();
    }
    expect(h.diskCards.get('Alice.png')!.data?.description).toBe('After write');
  });
});
