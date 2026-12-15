import { describe, expect, it, vi } from 'vitest';
import type {
  RawCharacterCard,
  RawWorldbookData,
  SillyTavernContext,
  StagingDiffItem,
} from '@/types';
import {
  buildIncrementalRegexUpdateOp,
  buildIncrementalWorldbookUpdateOp,
  createRegexScriptFormState,
  createWorldbookEntryFormState,
  deepClone,
  DEFAULT_UNSET_SENTINEL,
} from '@/domain/diffEngine';
import { parseAssistantProtocolContent } from '@/domain/protocolParser';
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
  let silentCardMergeDrop = false;
  let failCardGetAfterCalls: number | null = null;
  let cardGetCallCount = 0;
  let failWorldInfoGetOnCall: { call: number; status: number } | null = null;
  let worldInfoGetCallCount = 0;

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

    if (url === '/api/settings/get') {
      return new Response(JSON.stringify({ world_names: Array.from(diskWorldbooks.keys()) }), {
        status: 200,
      });
    }
    if (url === '/api/characters/get') {
      cardGetCallCount++;
      if (failCardGetAfterCalls !== null && cardGetCallCount > failCardGetAfterCalls) {
        return new Response('Simulated post-write card read failure', { status: 500 });
      }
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
      // Mirrors SillyTavern writeCharacterData returning false while mergeCharacterUpdate returns HTTP 200!
      if (!silentCardMergeDrop) {
        mergeDeep(card as Record<string, unknown>, body);
      }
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
    if (url === '/api/characters/create') {
      const path = `${body.ch_name}.png`;
      diskCards.set(path, {
        avatar: path,
        name: body.ch_name,
        data: { name: body.ch_name, extensions: {} },
      });
      return new Response(path, { status: 200 });
    }
    if (url === '/api/worldinfo/get') {
      worldInfoGetCallCount++;
      if (failWorldInfoGetOnCall && worldInfoGetCallCount === failWorldInfoGetOnCall.call) {
        return new Response('Service Unavailable', { status: failWorldInfoGetOnCall.status });
      }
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
    setSilentCardMergeDrop: (v: boolean) => {
      silentCardMergeDrop = v;
    },
    setFailCardGetAfterCalls: (limit: number | null) => {
      cardGetCallCount = 0;
      failCardGetAfterCalls = limit;
    },
    setFailWorldInfoGetOnCall: (rule: { call: number; status: number } | null) => {
      worldInfoGetCallCount = 0;
      failWorldInfoGetOnCall = rule;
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
          worldbookName: 'Alice_WB',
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
          worldbookName: 'Alice_WB',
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

  it('P1-3: blocks worldbook op after rebinding WB_1 -> WB_2 even when uid & fields match, and emits strictly dirty fields on manual worldbook & regex saves', async () => {
    const h = createTxHarness();

    // 1. Parse AI proposal while Alice is bound to Alice_WB (WB_1) -> must stamp worldbookName='Alice_WB'
    const freshV1 = await h.bridge.readFreshBoundAsset('Alice.png');
    expect(freshV1.status).toBe('ok');
    if (freshV1.status !== 'ok') return;

    const parsed = parseAssistantProtocolContent(
      `<cw_patch>${JSON.stringify({
        ops: [
          {
            kind: 'worldbook_update',
            uid: 0,
            fields: { content: 'Should not silently land in WB_2' },
            summary: 'Update entry 0 in WB_1',
          },
        ],
      })}</cw_patch>`,
      'patch',
      freshV1.asset,
    );
    expect(parsed.stagedItems).toHaveLength(1);
    expect(parsed.stagedItems[0].op.kind).toBe('worldbook_update');
    if (parsed.stagedItems[0].op.kind === 'worldbook_update') {
      expect(parsed.stagedItems[0].op.worldbookName).toBe('Alice_WB');
    }

    // 2. Create WB_2 with IDENTICAL uid=0 and IDENTICAL content='Content 0', then rebind Alice.png -> WB_2
    h.diskWorldbooks.set('WB_2', deepClone(h.diskWorldbooks.get('Alice_WB')!));
    h.diskCards.get('Alice.png')!.data!.extensions!.world = 'WB_2';

    // Default apply MUST report worldbook identity conflict (naming both Alice_WB and WB_2) and NOT mutate WB_2
    const blocked = await h.tx.executeOps({
      avatar: 'Alice.png',
      items: parsed.stagedItems,
    });
    expect(blocked.status).toBe('conflict');
    if (blocked.status !== 'conflict') return;
    expect(blocked.conflicts[0].reason).toContain('Alice_WB');
    expect(blocked.conflicts[0].reason).toContain('WB_2');
    expect(h.diskWorldbooks.get('WB_2')!.entries['0'].content).toBe('Content 0');

    // Stage 7.0 P1-A: Identity mismatch (WB_1 vs WB_2) is non-overridable — even explicit
    // forceOverwriteConflictIds MUST still block and leave WB_2 completely untouched!
    const forced = await h.tx.executeOps({
      avatar: 'Alice.png',
      items: parsed.stagedItems,
      forceOverwriteConflictIds: new Set([parsed.stagedItems[0].id]),
    });
    expect(forced.status).toBe('conflict');
    if (forced.status === 'conflict') {
      expect(forced.conflicts[0].nonOverridable).toBe(true);
      expect(forced.conflicts[0].conflictKind).toBe('identity');
    }
    expect(h.diskWorldbooks.get('WB_2')!.entries['0'].content).toBe('Content 0');

    // 3. Manual Worldbook editor: untouched comma-regex keyword `["/foo,bar/i"]` & boolean `delayUntilRecursion: true` stay 100% lossless!
    const wbEntry0 = h.diskWorldbooks.get('WB_2')!.entries['0'];
    wbEntry0.key = ['/foo,bar/i', 'plain_key'];
    wbEntry0.delayUntilRecursion = true;
    wbEntry0.custom_unrendered_prop = { nested: 'untouched' };

    const initWbForm = createWorldbookEntryFormState(wbEntry0);
    expect(initWbForm.delayUntilRecursionText).toBe('true');

    // No changes -> returns null (no transaction)
    expect(buildIncrementalWorldbookUpdateOp(wbEntry0, initWbForm, deepClone(initWbForm), 'WB_2')).toBeNull();

    // Edit ONLY content
    const dirtyWbForm = deepClone(initWbForm);
    dirtyWbForm.content = 'Edited content only';
    const incWbOp = buildIncrementalWorldbookUpdateOp(wbEntry0, initWbForm, dirtyWbForm, 'WB_2');
    expect(incWbOp).not.toBeNull();
    expect(Object.keys(incWbOp!.fields)).toEqual(['content']);
    expect(incWbOp!.worldbookName).toBe('WB_2');

    const wbApply = await h.tx.executeOps({
      avatar: 'Alice.png',
      items: [
        {
          id: 'man_wb',
          op: incWbOp!,
          summary: 'Edit wb content only',
          selected: true,
          status: 'pending',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });
    expect(wbApply.status).toBe('ok');
    const savedWb0 = h.diskWorldbooks.get('WB_2')!.entries['0'];
    expect(savedWb0.content).toBe('Edited content only');
    expect(savedWb0.key).toEqual(['/foo,bar/i', 'plain_key']);
    expect(savedWb0.delayUntilRecursion).toBe(true);
    expect(savedWb0.custom_unrendered_prop).toEqual({ nested: 'untouched' });

    // 4. Manual Regex editor: editing ONLY replaceString preserves trimStrings, findRegex, minDepth & unknown fields verbatim
    h.diskCards.get('Alice.png')!.data!.extensions!.regex_scripts = [
      {
        id: 'rx_keep',
        scriptName: 'Keep Regex',
        findRegex: '/(foo,bar)/gi',
        replaceString: 'old_rep',
        trimStrings: ['trim_a', 'trim_b'],
        placement: [2, 5],
        disabled: false,
        markdownOnly: true,
        promptOnly: false,
        runOnEdit: true,
        substituteRegex: 1,
        minDepth: 2,
        maxDepth: 8,
        extra_rx_meta: 'keep_rx_meta',
      },
    ];
    const origRx = h.diskCards.get('Alice.png')!.data!.extensions!.regex_scripts![0];
    const initRxForm = createRegexScriptFormState(origRx);
    expect(buildIncrementalRegexUpdateOp(origRx, initRxForm, deepClone(initRxForm))).toBeNull();

    const dirtyRxForm = deepClone(initRxForm);
    dirtyRxForm.replaceString = 'new_rep';
    const incRxOp = buildIncrementalRegexUpdateOp(origRx, initRxForm, dirtyRxForm);
    expect(incRxOp).not.toBeNull();
    expect(Object.keys(incRxOp!.patch)).toEqual(['replaceString']);

    const rxApply = await h.tx.executeOps({
      avatar: 'Alice.png',
      items: [
        {
          id: 'man_rx',
          op: incRxOp!,
          summary: 'Edit regex replaceString only',
          selected: true,
          status: 'pending',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });
    expect(rxApply.status).toBe('ok');
    const savedRx = h.diskCards.get('Alice.png')!.data!.extensions!.regex_scripts![0];
    expect(savedRx.replaceString).toBe('new_rep');
    expect(savedRx.findRegex).toBe('/(foo,bar)/gi');
    expect(savedRx.trimStrings).toEqual(['trim_a', 'trim_b']);
    expect(savedRx.minDepth).toBe(2);
    expect(savedRx.maxDepth).toBe(8);
    expect(savedRx.extra_rx_meta).toBe('keep_rx_meta');
  });

  it('P1-4: detects silent HTTP 200 card write failure via post-write read-back across executeOps, rollback, bindWorldbook, and saveAsNewCardCopy', async () => {
    const h = createTxHarness();
    // Capture a baseline snapshot first while writes still work
    const initialFresh = await h.bridge.readFreshBoundAsset('Alice.png');
    expect(initialFresh.status).toBe('ok');
    if (initialFresh.status !== 'ok') return;
    const baseSnap = await h.snapRepo.ensureInitialBaseline(initialFresh.asset);
    expect(baseSnap?.status).toBe('created');
    const baseDoc = await h.snapRepo.loadSnapshotDocument(
      'Alice.png',
      baseSnap?.status === 'created' ? baseSnap.snapshot.id : '',
    );

    // Mutate disk Alice so rollback has a real diff to restore
    h.diskCards.get('Alice.png')!.description = 'Mutated before silent failure';
    h.diskCards.get('Alice.png')!.data!.description = 'Mutated before silent failure';

    // Enable silent HTTP 200 drop on /api/characters/merge-attributes (SillyTavern writeCharacterData=false)
    h.setSilentCardMergeDrop(true);

    // 1. Single card op -> MUST return 'error', NOT 'ok'
    const singleCardRes = await h.tx.executeOps({
      avatar: 'Alice.png',
      items: [
        {
          id: 'd_card_only',
          op: {
            kind: 'card_field_update',
            field: 'description',
            edit: { mode: 'full', value: 'Should fail read-back' },
            expectedBefore: 'Mutated before silent failure',
          },
          summary: 'Card-only edit',
          selected: true,
          status: 'pending',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });
    expect(singleCardRes.status).toBe('error');
    if (singleCardRes.status === 'error') {
      expect(singleCardRes.error).toContain('回读验真失败');
    }

    // 2. Mixed worldbook + card batch -> worldbook succeeds on disk, card read-back fails -> MUST return 'partial_failure'
    const mixedRes = await h.tx.executeOps({
      avatar: 'Alice.png',
      items: [
        {
          id: 'd_wb_ok',
          op: {
            kind: 'worldbook_update',
            worldbookName: 'Alice_WB',
            uid: 0,
            fields: { content: 'WB persisted' },
            expectedBefore: { content: 'Content 0' },
          },
          summary: 'WB edit',
          selected: true,
          status: 'pending',
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'd_card_drop',
          op: {
            kind: 'card_field_update',
            field: 'description',
            edit: { mode: 'full', value: 'Dropped silently' },
            expectedBefore: 'Mutated before silent failure',
          },
          summary: 'Card edit',
          selected: true,
          status: 'pending',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });
    expect(mixedRes.status).toBe('partial_failure');
    if (mixedRes.status === 'partial_failure') {
      expect(mixedRes.appliedIds).toEqual(['d_wb_ok']);
      expect(mixedRes.failedIds).toEqual(['d_card_drop']);
      expect(mixedRes.preWriteSnapshotId).toBeTruthy();
      expect(mixedRes.error).toContain('回读验真未通过');
    }

    // 3. executeRollback with silent card drop -> MUST report partial_failure (since WB restored) or error
    const rbRes = await h.tx.executeRollback({
      avatar: 'Alice.png',
      snapshotDoc: baseDoc!,
    });
    expect(rbRes.status).toBe('partial_failure');
    if (rbRes.status === 'partial_failure') {
      expect(rbRes.error).toContain('回读验真失败');
    }

    // 4. bindOrCreatePrimaryWorldbook with silent card drop -> MUST report 'error'
    h.diskWorldbooks.set('Other_WB', { entries: {} });
    const bindRes = await h.tx.bindOrCreatePrimaryWorldbook({
      avatar: 'Alice.png',
      mode: 'existing',
      worldbookName: 'Other_WB',
    });
    expect(bindRes.status).toBe('error');
    if (bindRes.status === 'error') {
      expect(bindRes.error).toContain('回读验真失败');
    }

    // 5. saveAsNewCardCopy with silent card drop -> MUST return { ok: false }
    const copyRes = await h.tx.saveAsNewCardCopy({
      sourceAvatar: 'Alice.png',
      newName: 'AliceCopySilentFail',
      sourceCard: baseDoc!.card!,
      sourceWorldbook: baseDoc!.worldbook,
    });
    expect(copyRes.ok).toBe(false);
    if (!copyRes.ok) {
      expect(copyRes.error).toContain('回读验真失败');
    }

    // 6. Store-level settlement check: single-card silent drop keeps diff pending + selected;
    //    mixed wb+card silent drop marks ONLY wb applied and keeps card pending + selected!
    const { createWorkbenchStore } = await import('@/state/workbenchStore');
    const storeStorage = createMemoryStorage();
    const store = createWorkbenchStore({
      hostAssetBridge: h.bridge,
      storageFactory: () => storeStorage,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');

    store.activeThread.value.stagingDiff = [
      {
        id: 'store_card_only',
        op: {
          kind: 'card_field_update',
          field: 'description',
          edit: { mode: 'full', value: 'Dropped desc' },
          expectedBefore: 'Mutated before silent failure',
        },
        summary: 'Store card only',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    const storeSingleRes = await store.applySelectedStagingDiff();
    expect(storeSingleRes.status).toBe('error');
    expect(store.stagingDiffItems.value[0].status).toBe('pending');
    expect(store.stagingDiffItems.value[0].selected).toBe(true);

    // Mixed batch through store
    const currentWb0Content = h.diskWorldbooks.get('Alice_WB')!.entries['0'].content;
    store.activeThread.value.stagingDiff.unshift({
      id: 'store_wb_ok',
      op: {
        kind: 'worldbook_update',
        worldbookName: 'Alice_WB',
        uid: 0,
        fields: { content: 'Store WB persisted' },
        expectedBefore: { content: currentWb0Content },
      },
      summary: 'Store WB update',
      selected: true,
      status: 'pending',
      createdAt: 1,
      updatedAt: 1,
    });

    const storeMixedRes = await store.applySelectedStagingDiff();
    expect(storeMixedRes.status).toBe('partial_failure');
    const wbDiff = store.stagingDiffItems.value.find((i) => i.id === 'store_wb_ok')!;
    const cardDiff = store.stagingDiffItems.value.find((i) => i.id === 'store_card_only')!;
    expect(wbDiff.status).toBe('applied');
    expect(wbDiff.selected).toBe(false);
    expect(cardDiff.status).toBe('pending');
    expect(cardDiff.selected).toBe(true);

    await store.dispose();
  });

  it('P1-3①: settles worldbook-only apply as partial_failure with appliedIds when post-write card read throws, so store persists applied status and prevents retry duplication', async () => {
    const h = createTxHarness();
    const { createWorkbenchStore } = await import('@/state/workbenchStore');
    const { ThreadRepository } = await import('@/services/storage');

    const storeStorage = createMemoryStorage();
    const store = createWorkbenchStore({
      hostAssetBridge: h.bridge,
      storageFactory: () => storeStorage,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');
    const threadId = store.activeThread.value.id;

    store.activeThread.value.stagingDiff = [
      {
        id: 'wb_only_add_1',
        op: {
          kind: 'worldbook_add',
          worldbookName: 'Alice_WB',
          fields: {
            comment: 'Unique Lore Entry',
            key: ['unique_lore'],
            content: 'Persisted before post-write card read failure.',
          },
        },
        summary: 'Add Unique Lore Entry',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    await store.flushSaves();

    // Allow the pre-write fresh read (call #1) to succeed, then fail the post-write card read (call #2) with HTTP 500
    h.setFailCardGetAfterCalls(1);

    const outcome = await store.applySelectedStagingDiff();
    expect(outcome.status).toBe('partial_failure');
    if (outcome.status === 'partial_failure') {
      expect(outcome.appliedIds).toEqual(['wb_only_add_1']);
      expect(outcome.failedIds).toEqual([]);
      expect(outcome.error).toContain('主世界书已验真落盘');
    }

    // Worldbook entry genuinely landed on disk
    const entries = Object.values(h.diskWorldbooks.get('Alice_WB')!.entries);
    expect(entries.some((e) => e.comment === 'Unique Lore Entry')).toBe(true);

    // Store MUST mark the worldbook diff as `applied` (selected: false) AND persist it to storage!
    const memItem = store.stagingDiffItems.value.find((i) => i.id === 'wb_only_add_1')!;
    expect(memItem.status).toBe('applied');
    expect(memItem.selected).toBe(false);

    const reloaded = await new ThreadRepository(storeStorage).loadThread(threadId);
    expect(reloaded.status).toBe('ok');
    if (reloaded.status === 'ok') {
      const diskItem = reloaded.thread.stagingDiff?.find((i) => i.id === 'wb_only_add_1');
      expect(diskItem?.status).toBe('applied');
      expect(diskItem?.selected).toBe(false);
    }

    await store.dispose();
  });

  it('P2-2: preserves commas inside valid /pattern/flags regex keywords while splitting external English/Chinese commas and safely falling back for invalid slash text', async () => {
    const { splitWorldbookKeywords } = await import('@/domain/worldbookDefaults');

    // Primary spec case: valid /fox{1,2}/i followed by plain keyword
    expect(splitWorldbookKeywords('/fox{1,2}/i, wolf')).toEqual(['/fox{1,2}/i', 'wolf']);

    // Escaped slash inside regex + Chinese comma + second regex with quantifier comma
    expect(splitWorldbookKeywords('/foo\\/a,b/gi， 银狼, /bar{2,4}/u')).toEqual([
      '/foo\\/a,b/gi',
      '银狼',
      '/bar{2,4}/u',
    ]);

    // Unclosed / invalid slash expression falls back cleanly to plain comma split
    expect(splitWorldbookKeywords('/unclosed, plain_word')).toEqual(['/unclosed', 'plain_word']);
    expect(splitWorldbookKeywords('/[invalid, regex/i, next')).toEqual(['/[invalid', 'regex/i', 'next']);

    // Integration with manual worldbook editor incremental update op: appending ", wolf" after "/fox{1,2}/i" preserves regex verbatim
    const originalEntry = {
      uid: 7,
      key: ['/fox{1,2}/i'],
      keysecondary: [],
      comment: 'Fox Regex',
      content: 'Fox lore',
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
    const initialForm = createWorldbookEntryFormState(originalEntry);
    const editedForm = deepClone(initialForm);
    editedForm.keyText = '/fox{1,2}/i, wolf';

    const updateOp = buildIncrementalWorldbookUpdateOp(
      originalEntry,
      initialForm,
      editedForm,
      'Alice_WB',
    );
    expect(updateOp).not.toBeNull();
    expect(updateOp!.fields.key).toEqual(['/fox{1,2}/i', 'wolf']);
  });

  it('P1-2 (final closure): converts post-write 503 read-back on worldbook_add and card-only greeting_add into existing conflict state and prevents blind duplicate insertion on retry', async () => {
    const h = createTxHarness();
    const { createWorkbenchStore } = await import('@/state/workbenchStore');
    const { ThreadRepository } = await import('@/services/storage');

    const storeStorage = createMemoryStorage();
    const store = createWorkbenchStore({
      hostAssetBridge: h.bridge,
      storageFactory: () => storeStorage,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png', 'Alice');
    const threadId = store.activeThread.value.id;

    // --- Part A: worldbook_add succeeds on saveWorldInfo, then /api/worldinfo/get returns HTTP 503 ONCE ---
    store.activeThread.value.stagingDiff = [
      {
        id: 'wb_add_503',
        op: {
          kind: 'worldbook_add',
          worldbookName: 'Alice_WB',
          fields: {
            comment: 'Unique 503 Entry',
            key: ['entry_503'],
            content: 'Written on first click before 503 read-back.',
          },
        },
        summary: 'Add Unique 503 Entry',
        selected: true,
        status: 'pending',
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    await store.flushSaves();

    // Call #1 is pre-write fresh read inside executeOps (succeeds); Call #2 is saveWorldbookVerified read-back -> HTTP 503!
    h.setFailWorldInfoGetOnCall({ call: 2, status: 503 });

    const firstOutcome = await store.applySelectedStagingDiff();
    expect(firstOutcome.status).toBe('conflict');
    if (firstOutcome.status === 'conflict') {
      expect(firstOutcome.conflicts).toHaveLength(1);
      expect(firstOutcome.conflicts[0].diffId).toBe('wb_add_503');
      expect(firstOutcome.conflicts[0].reason).toContain('写入请求已发出但回读确认失败');
      expect(firstOutcome.conflicts[0].reason).toContain('刷新');
    }

    // Entry landed on disk once
    const countOnDiskAfterFirst = Object.values(h.diskWorldbooks.get('Alice_WB')!.entries).filter(
      (e) => e.comment === 'Unique 503 Entry',
    ).length;
    expect(countOnDiskAfterFirst).toBe(1);

    // Store persisted item as `conflict` (never left `pending`)
    expect(store.stagingDiffItems.value[0].status).toBe('conflict');
    const diskAfterFirst = await new ThreadRepository(storeStorage).loadThread(threadId);
    expect(diskAfterFirst.status === 'ok' ? diskAfterFirst.thread.stagingDiff?.[0].status : null).toBe(
      'conflict',
    );

    // Now /api/worldinfo/get is healthy 200 again: clicking Apply directly a SECOND time MUST stay blocked as `conflict` and NEVER insert a 2nd duplicate entry!
    h.setFailWorldInfoGetOnCall(null);
    const secondOutcome = await store.applySelectedStagingDiff();
    expect(secondOutcome.status).toBe('conflict');
    const countOnDiskAfterRetry = Object.values(h.diskWorldbooks.get('Alice_WB')!.entries).filter(
      (e) => e.comment === 'Unique 503 Entry',
    ).length;
    expect(countOnDiskAfterRetry).toBe(1);

    // Clicking Refresh loads the latest worldbook so user sees the entry on disk, while keeping sticky unconfirmed conflict intact (never auto-resetting to pending!)
    await store.refreshLatestState();
    expect(
      Object.values(store.boundAsset.value!.worldbook!.entries).some(
        (e) => e.comment === 'Unique 503 Entry',
      ),
    ).toBe(true);
    expect(store.stagingDiffItems.value[0].status).toBe('conflict');

    // --- Part B: card-only greeting_add succeeds on merge-attributes (200), then post-write card read throws HTTP 500 -> conflict + no duplicate on blind retry ---
    store.clearStagingDiff(false);
    store.activeThread.value.stagingDiff = [
      {
        id: 'greet_add_500',
        op: {
          kind: 'greeting_add',
          value: 'Unique Greeting Added Before Readback Fail',
        },
        summary: 'Add Unique Greeting',
        selected: true,
        status: 'pending',
        createdAt: 2,
        updatedAt: 2,
      },
    ];
    await store.flushSaves();

    // Call #1 pre-write card read succeeds; Call #2 post-write card read fails HTTP 500
    h.setFailCardGetAfterCalls(1);
    const cardFirst = await store.applySelectedStagingDiff();
    expect(cardFirst.status).toBe('conflict');
    if (cardFirst.status === 'conflict') {
      expect(cardFirst.conflicts[0].diffId).toBe('greet_add_500');
      expect(cardFirst.conflicts[0].reason).toContain('写入请求已发出但回读确认失败');
    }
    expect(
      h.diskCards
        .get('Alice.png')!
        .data!.alternate_greetings!.filter((g) => g === 'Unique Greeting Added Before Readback Fail'),
    ).toHaveLength(1);

    // Recover card read; blind second Apply MUST stay blocked as conflict and NOT duplicate greeting!
    h.setFailCardGetAfterCalls(null);
    const cardSecond = await store.applySelectedStagingDiff();
    expect(cardSecond.status).toBe('conflict');
    expect(
      h.diskCards
        .get('Alice.png')!
        .data!.alternate_greetings!.filter((g) => g === 'Unique Greeting Added Before Readback Fail'),
    ).toHaveLength(1);

    await store.dispose();
  });
});
