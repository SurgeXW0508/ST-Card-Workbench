import { describe, expect, it, vi } from 'vitest';
import type { RawCharacterCard, RawWorldbookData, SillyTavernContext } from '@/types';
import { normalizeCardScriptsReadOnly } from '@/domain/cardScriptsNormalizer';
import { applyOpsToFresh, DEFAULT_UNSET_SENTINEL } from '@/domain/diffEngine';
import { deriveCardKey } from '@/domain/fingerprint';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import {
  getSnapshotDocFileName,
  getSnapshotIndexFileName,
  isValidStorageFileName,
} from '@/services/storage/types';

function createSyntheticHostHarness() {
  const diskCards = new Map<string, RawCharacterCard>();
  const diskWorldbooks = new Map<string, RawWorldbookData>();
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  const aliceCard: RawCharacterCard = {
    avatar: 'Alice.png',
    name: 'Alice',
    description: 'Disk full description for Alice',
    first_mes: 'Hello from Alice on disk!',
    creatorcomment: 'Disk notes',
    tags: ['fantasy', 'heroine'],
    fav: true,
    spec: 'chara_card_v3',
    spec_version: '3.0',
    v3_unknown_top_field: { preserveMe: 42 },
    data: {
      name: 'Alice',
      description: 'Disk full description for Alice',
      first_mes: 'Hello from Alice on disk!',
      personality: 'Brave legacy personality',
      scenario: 'Legacy castle scenario',
      mes_example: '<START>\n{{char}}: Hi',
      creator: 'SyntheticAuthor',
      creator_notes: 'Disk notes',
      character_version: '1.0',
      system_prompt: 'Preserve system prompt!',
      post_history_instructions: 'Preserve PHI!',
      alternate_greetings: ['Alt greeting 0', 'Alt greeting 1'],
      tags: ['fantasy', 'heroine'],
      extensions: {
        world: 'Alice_WB',
        depth_prompt: { prompt: 'Preserve depth prompt!', depth: 4, role: 'system' },
        regex_scripts: [
          {
            id: 'rx_1',
            scriptName: 'Clean Tag',
            findRegex: '/<note>(.*?)<\\/note>/g',
            replaceString: '$1',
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
        tavern_helper: {
          scripts: [
            {
              type: 'folder',
              name: 'UI',
              scripts: [
                { id: 'sc_1', name: 'StatusBar', enabled: true, content: 'console.log("status");' },
              ],
            },
          ],
          variables: { hp: 100 },
        },
        custom_extension_keep: { nested: true },
      },
    },
  };

  const bobCard: RawCharacterCard = {
    avatar: 'Bob.png',
    name: 'Bob',
    description: 'Bob description',
    first_mes: 'Hi, I am Bob',
    data: {
      name: 'Bob',
      description: 'Bob description',
      first_mes: 'Hi, I am Bob',
      extensions: { world: '' },
    },
  };

  diskCards.set('Alice.png', JSON.parse(JSON.stringify(aliceCard)));
  diskCards.set('Bob.png', JSON.parse(JSON.stringify(bobCard)));

  diskWorldbooks.set('Alice_WB', {
    entries: {
      '0': {
        uid: 0,
        key: ['castle'],
        keysecondary: [],
        comment: 'Castle Lore',
        content: 'Ancient stone castle.',
        constant: false,
        selective: true,
        selectiveLogic: 0,
        order: 100,
        position: 0,
        disable: false,
        excludeRecursion: false,
        preventRecursion: false,
        delayUntilRecursion: true, // Verified SillyTavern boolean quirk!
        depth: 4,
        role: 0,
        scanDepth: null,
        custom_unknown_entry_field: 'keep_me_lossless',
      },
      '1': {
        uid: 1,
        key: ['sword'],
        keysecondary: [],
        comment: 'Magic Sword',
        content: 'Forged in starlight.',
        constant: true,
        selective: true,
        selectiveLogic: 0,
        order: 90,
        position: 1,
        disable: false,
        excludeRecursion: false,
        preventRecursion: false,
        delayUntilRecursion: 0,
        depth: 4,
        role: 0,
        scanDepth: 3,
      },
    },
    extra_book_metadata: { author: 'synthetic' },
  });

  // Intentionally shallow host memory objects (missing description, extensions, etc.)
  const shallowCharacters: RawCharacterCard[] = [
    { avatar: 'Bob.png', name: 'Bob', tags: ['npc'] },
    { avatar: 'Alice.png', name: 'Alice', tags: ['fantasy'] },
  ];

  let worldNamesCache = Array.from(diskWorldbooks.keys());
  let silentSaveWorldInfoFailure = false;
  let sanitizeWorldNameOnCreate: ((name: string) => string) | null = null;
  let settingsGetOverride: (() => Response) | null = null;

  function deepMergeAttributes(target: Record<string, unknown>, patch: Record<string, unknown>): void {
    for (const [key, val] of Object.entries(patch)) {
      if (key === 'avatar') continue;
      if (val === DEFAULT_UNSET_SENTINEL) {
        delete target[key];
      } else if (Array.isArray(val)) {
        target[key] = JSON.parse(JSON.stringify(val));
      } else if (val && typeof val === 'object') {
        if (!target[key] || typeof target[key] !== 'object' || Array.isArray(target[key])) {
          target[key] = {};
        }
        deepMergeAttributes(target[key] as Record<string, unknown>, val as Record<string, unknown>);
      } else {
        target[key] = val;
      }
    }
  }

  const selectCharacterById = vi.fn(async () => undefined);
  const getOneCharacter = vi.fn(async () => undefined);
  const getCharacters = vi.fn(async () => undefined);
  const reloadWorldInfoEditor = vi.fn();
  const saveSettingsDebounced = vi.fn();

  const emitEvent = async (event: string, ...args: unknown[]) => {
    const set = listeners.get(event);
    if (!set) return;
    for (const fn of Array.from(set)) {
      fn(...args);
    }
  };

  const context: SillyTavernContext = {
    characters: shallowCharacters,
    characterId: 0, // Currently open character in host is Bob.png (index 0)
    groupId: null,
    constants: { unset: DEFAULT_UNSET_SENTINEL },
    extensionSettings: {
      character_allowed_regex: [],
    },
    getRequestHeaders: () => ({ 'X-CSRF-Token': 'synthetic-csrf' }),
    getOneCharacter,
    getCharacters,
    selectCharacterById,
    reloadWorldInfoEditor,
    saveSettingsDebounced,
    updateWorldInfoList: vi.fn(async () => {
      worldNamesCache = Array.from(diskWorldbooks.keys());
    }),
    getWorldInfoNames: () => [...worldNamesCache],
    saveWorldInfo: vi.fn(async (name: string, data: RawWorldbookData) => {
      // Mirrors SillyTavern's real quirk: does NOT throw even when write fails silently!
      if (!silentSaveWorldInfoFailure) {
        diskWorldbooks.set(name, JSON.parse(JSON.stringify(data)));
      }
      await emitEvent('worldinfo_updated', name, data);
    }),
    eventTypes: {
      CHARACTER_RENAMED: 'character_renamed',
      CHARACTER_DELETED: 'characterDeleted',
      CHARACTER_EDITED: 'character_edited',
      WORLDINFO_UPDATED: 'worldinfo_updated',
    },
    eventSource: {
      on: (event, fn) => {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event)!.add(fn);
      },
      removeListener: (event, fn) => {
        listeners.get(event)?.delete(fn);
      },
      emit: emitEvent,
    },
  };

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : {};

    if (url === '/api/settings/get') {
      if (settingsGetOverride) {
        return settingsGetOverride();
      }
      return new Response(JSON.stringify({ world_names: Array.from(diskWorldbooks.keys()) }), {
        status: 200,
      });
    }

    if (url === '/api/characters/get') {
      const card = diskCards.get(body.avatar_url);
      if (!card) return new Response('Not found', { status: 404 });
      return new Response(JSON.stringify(card), { status: 200 });
    }

    if (url === '/api/characters/merge-attributes') {
      const card = diskCards.get(body.avatar);
      if (!card) return new Response('Not found', { status: 404 });
      deepMergeAttributes(card as Record<string, unknown>, body);
      return new Response('OK', { status: 200 });
    }

    if (url === '/api/characters/create') {
      const base = String(body.ch_name || 'Card');
      const actualAvatar = diskCards.has(`${base}.png`) ? `${base} (2).png` : `${base}.png`;
      diskCards.set(actualAvatar, {
        avatar: actualAvatar,
        name: base,
        description: body.description ?? '',
        first_mes: body.first_mes ?? '',
        data: {
          name: base,
          description: body.description ?? '',
          first_mes: body.first_mes ?? '',
          creator: body.creator ?? '',
          creator_notes: body.creator_notes ?? '',
          character_version: body.character_version ?? '',
          alternate_greetings: body.alternate_greetings ?? [],
          extensions: { world: body.world ?? '' },
        },
      });
      return new Response(actualAvatar, { status: 200 });
    }

    if (url === '/api/characters/duplicate') {
      const src = diskCards.get(body.avatar_url);
      if (!src) return new Response('Not found', { status: 404 });
      const newAvatar = `${body.avatar_url.replace(/\.png$/i, '')}_copy.png`;
      const dup = JSON.parse(JSON.stringify(src)) as RawCharacterCard;
      dup.avatar = newAvatar;
      diskCards.set(newAvatar, dup);
      return new Response(JSON.stringify({ path: newAvatar }), { status: 200 });
    }

    if (url === '/api/worldinfo/get') {
      // Mirrors SillyTavern's real allowDummy=true quirk: returns { entries: {} } even when missing!
      const wb = diskWorldbooks.get(body.name) ?? { entries: {} };
      return new Response(JSON.stringify(wb), { status: 200 });
    }

    if (url === '/api/worldinfo/edit') {
      const finalName = sanitizeWorldNameOnCreate ? sanitizeWorldNameOnCreate(body.name) : body.name;
      diskWorldbooks.set(finalName, JSON.parse(JSON.stringify(body.data)));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }

    return new Response('Unknown endpoint', { status: 404 });
  });
  const fetchImpl = fetchMock as unknown as typeof fetch;

  const bridge = new HostAssetBridge({
    fetchImpl,
    getContext: () => context,
  });

  return {
    bridge,
    context,
    diskCards,
    diskWorldbooks,
    fetchImpl: fetchMock,
    selectCharacterById,
    getOneCharacter,
    getCharacters,
    reloadWorldInfoEditor,
    saveSettingsDebounced,
    listeners,
    emitEvent,
    setSilentSaveWorldInfoFailure: (v: boolean) => {
      silentSaveWorldInfoFailure = v;
    },
    setSanitizeWorldNameOnCreate: (fn: ((name: string) => string) | null) => {
      sanitizeWorldNameOnCreate = fn;
    },
    setSettingsGetOverride: (fn: (() => Response) | null) => {
      settingsGetOverride = fn;
    },
  };
}

describe('HostAssetBridge — native lossless SillyTavern asset IO', () => {
  it('addresses non-current character by explicit avatar, ignores shallow host memory, and preserves all untouched/legacy/V3/tavern_helper fields', async () => {
    const h = createSyntheticHostHarness();

    // Host currently has Bob.png open (index 0), while workbench edits Alice.png
    expect(h.bridge.getActiveHostCharacter()?.avatar).toBe('Bob.png');

    // Fresh read must pull from /api/characters/get, NOT shallow memory
    const fresh = await h.bridge.readFreshBoundAsset('Alice.png');
    expect(fresh.status).toBe('ok');
    if (fresh.status !== 'ok') return;

    expect(fresh.asset.card.data?.description).toBe('Disk full description for Alice');
    expect(fresh.asset.primaryWorldbookName).toBe('Alice_WB');
    expect(fresh.asset.primaryWorldbookStatus).toBe('loaded');

    // Apply a single description update
    const applied = applyOpsToFresh(
      'Alice.png',
      [
        {
          id: 'd1',
          op: {
            kind: 'card_field_update',
            field: 'description',
            edit: { mode: 'full', value: 'Updated Alice description' },
            expectedBefore: 'Disk full description for Alice',
          },
          summary: 'Update description',
          selected: true,
          status: 'pending',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      fresh.asset.card,
      fresh.asset.worldbook,
    );
    expect(applied.ok).toBe(true);
    if (!applied.ok || !applied.characterMergePayload) return;

    await h.bridge.mergeCharacterAttributes('Alice.png', applied.characterMergePayload);

    // Must NOT call selectCharacterById since Bob.png (idx 0) is active, not Alice.png (idx 1)
    expect(h.selectCharacterById).not.toHaveBeenCalled();
    expect(h.getOneCharacter).toHaveBeenCalledWith('Alice.png');

    // Verify disk Alice card preserved ALL untouched fields verbatim
    const savedAlice = h.diskCards.get('Alice.png')!;
    expect(savedAlice.description).toBe('Updated Alice description');
    expect(savedAlice.data?.description).toBe('Updated Alice description');
    expect(savedAlice.data?.system_prompt).toBe('Preserve system prompt!');
    expect(savedAlice.data?.post_history_instructions).toBe('Preserve PHI!');
    expect(savedAlice.data?.extensions?.depth_prompt?.prompt).toBe('Preserve depth prompt!');
    expect(savedAlice.tags).toEqual(['fantasy', 'heroine']);
    expect(savedAlice.v3_unknown_top_field).toEqual({ preserveMe: 42 });
    expect(savedAlice.data?.extensions?.tavern_helper).toBeDefined();
    expect(savedAlice.data?.extensions?.custom_extension_keep).toEqual({ nested: true });

    // Bob.png must be completely untouched
    expect(h.diskCards.get('Bob.png')!.description).toBe('Bob description');

    // Now edit currently active Bob.png -> MUST call selectCharacterById(0, { switchMenu: false })
    await h.bridge.mergeCharacterAttributes('Bob.png', {
      avatar: 'Bob.png',
      description: 'Updated Bob',
      data: { description: 'Updated Bob' },
    });
    expect(h.selectCharacterById).toHaveBeenCalledWith(0, { switchMenu: false });
  });

  it('preserves boolean delayUntilRecursion and unknown worldbook entry fields losslessly, and catches silent saveWorldInfo failure via read-back verification', async () => {
    const h = createSyntheticHostHarness();
    const fresh = await h.bridge.readFreshBoundAsset('Alice.png');
    expect(fresh.status).toBe('ok');
    if (fresh.status !== 'ok' || !fresh.asset.worldbook) return;

    // Modify entry 0 content only; delayUntilRecursion: true and custom_unknown_entry_field must survive
    const applied = applyOpsToFresh(
      'Alice.png',
      [
        {
          id: 'w1',
          op: {
            kind: 'worldbook_update',
            uid: 0,
            fields: {},
            contentEdit: { mode: 'anchor', find: 'Ancient stone', replace: 'Crystal sky' },
            expectedBefore: { content: 'Ancient stone castle.' },
          },
          summary: 'Update castle lore',
          selected: true,
          status: 'pending',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      fresh.asset.card,
      fresh.asset.worldbook,
    );
    expect(applied.ok).toBe(true);
    if (!applied.ok || !applied.nextWorldbook) return;

    await h.bridge.saveWorldbookVerified('Alice_WB', applied.nextWorldbook);
    expect(h.reloadWorldInfoEditor).toHaveBeenCalledWith('Alice_WB');

    const savedWb = h.diskWorldbooks.get('Alice_WB')!;
    expect(savedWb.entries['0'].content).toBe('Crystal sky castle.');
    expect(savedWb.entries['0'].delayUntilRecursion).toBe(true);
    expect(savedWb.entries['0'].custom_unknown_entry_field).toBe('keep_me_lossless');
    expect(savedWb.extra_book_metadata).toEqual({ author: 'synthetic' });

    // Simulate SillyTavern's silent HTTP failure inside saveWorldInfo
    h.setSilentSaveWorldInfoFailure(true);
    const modifiedWb = JSON.parse(JSON.stringify(savedWb)) as RawWorldbookData;
    modifiedWb.entries['0'].content = 'Should fail read-back!';

    await expect(h.bridge.saveWorldbookVerified('Alice_WB', modifiedWb)).rejects.toThrow(
      /回读指纹校验不一致/,
    );
  });

  it('detects missing primary worldbook despite /api/worldinfo/get allowDummy quirk, blocks unsafe custom names pre-write (P1-1), auto-sanitizes derived names, and keeps post-write rename guard', async () => {
    const h = createSyntheticHostHarness();

    // Missing worldbook must NOT return dummy empty worldbook
    const missingWb = await h.bridge.readFreshWorldbook('NonExistent_WB');
    expect(missingWb.status).toBe('missing');

    // Case-insensitive deduplication when creating 'alice_wb'
    const created = await h.bridge.createUniqueWorldbook('alice_wb', { entries: {} });
    expect(created.name).toBe('alice_wb_2');
    expect(h.diskWorldbooks.has('alice_wb_2')).toBe(true);

    // P1-1: Explicit custom name containing illegal chars (`:`, `/`, `?`) whose sanitized form collides
    // with existing `AliceWB` MUST be rejected BEFORE calling `/api/worldinfo/edit` (zero overwrite!)
    h.diskWorldbooks.set('AliceWB', {
      entries: {
        '0': {
          uid: 0,
          key: ['keep'],
          keysecondary: [],
          comment: 'Existing Protected Book',
          content: 'Must NOT be overwritten!',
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
    });
    h.fetchImpl.mockClear();

    for (const unsafeName of ['Alice:WB', 'Alice/WB', 'Alice?WB', 'CON', '...']) {
      await expect(
        h.bridge.createUniqueWorldbook(unsafeName, { entries: {} }),
      ).rejects.toThrow(/包含非法文件名字符|无法清洗为合法文件名/);
    }
    // Zero `/api/worldinfo/edit` requests fired & existing AliceWB 100% intact
    const editCallsAfterReject = h.fetchImpl.mock.calls.filter(
      ([url]) => String(url) === '/api/worldinfo/edit',
    );
    expect(editCallsAfterReject).toHaveLength(0);
    expect(h.diskWorldbooks.get('AliceWB')!.entries['0'].content).toBe('Must NOT be overwritten!');

    // P1-1: Derived default name with special chars (`autoSanitize: true`) sanitizes FIRST then deduplicates!
    const derived = await h.bridge.createUniqueWorldbook(
      'Alice:WB',
      { entries: {} },
      { autoSanitize: true },
    );
    expect(derived.name).toBe('AliceWB_2');
    expect(h.diskWorldbooks.get('AliceWB')!.entries['0'].content).toBe('Must NOT be overwritten!');
    expect(h.diskWorldbooks.has('AliceWB_2')).toBe(true);

    // Fallback post-write verification: even if a clean ASCII name is unexpectedly rewritten server-side, abort
    h.setSanitizeWorldNameOnCreate((n) => `${n}_rewritten`);
    await expect(
      h.bridge.createUniqueWorldbook('CleanAsciiName', { entries: {} }),
    ).rejects.toThrow(/未出现在宿主世界书列表中/);
  });

  it('re-checks live host characterId AFTER awaits in mergeCharacterAttributes so switching host from A to B mid-write never snaps back to A (§2.7)', async () => {
    const h = createSyntheticHostHarness();
    // Host starts with Alice.png (index 1) selected
    h.context.characterId = 1;
    h.context.groupId = null;

    // Simulate user switching SillyTavern from Alice.png (idx 1) to Bob.png (idx 0) during async getOneCharacter wait
    h.getOneCharacter.mockImplementationOnce(async () => {
      h.context.characterId = 0;
    });

    await h.bridge.mergeCharacterAttributes('Alice.png', {
      avatar: 'Alice.png',
      description: 'Async updated Alice',
      data: { description: 'Async updated Alice' },
    });

    // Must NOT call selectCharacterById(1) since host has already switched to Bob (idx 0)!
    expect(h.selectCharacterById).not.toHaveBeenCalled();

    // Also verify group chat switch mid-write blocks selectCharacterById
    h.context.characterId = 1;
    h.getOneCharacter.mockImplementationOnce(async () => {
      h.context.groupId = 'grp_123';
    });
    await h.bridge.mergeCharacterAttributes('Alice.png', {
      avatar: 'Alice.png',
      description: 'Group switch mid-write',
      data: { description: 'Group switch mid-write' },
    });
    expect(h.selectCharacterById).not.toHaveBeenCalled();

    // When host stays on Alice.png (idx 1) with no groupId, selectCharacterById(1, { switchMenu: false }) IS called
    h.context.characterId = 1;
    h.context.groupId = null;
    await h.bridge.mergeCharacterAttributes('Alice.png', {
      avatar: 'Alice.png',
      description: 'Still on Alice',
      data: { description: 'Still on Alice' },
    });
    expect(h.selectCharacterById).toHaveBeenCalledWith(1, { switchMenu: false });
  });

  it('uses server-returned actual filenames for create/duplicate and enforces pure ASCII snapshot filenames for non-ASCII avatars', async () => {
    const h = createSyntheticHostHarness();

    // Creating a card with an existing name returns deduplicated server filename "Alice (2).png"
    const actualAvatar = await h.bridge.createCharacterCard({ name: 'Alice', description: 'Second Alice' });
    expect(actualAvatar).toBe('Alice (2).png');
    expect(h.getCharacters).toHaveBeenCalled();

    // Duplicating returns server `{ path }`
    const dupRes = await h.bridge.duplicateCharacterCard('Alice.png');
    expect(dupRes).toEqual({ status: 'ok', avatar: 'Alice_copy.png' });

    // Non-ASCII avatar derives pure ASCII cardKey & valid storage filenames
    const nonAsciiAvatar = '爱丽丝 (1).png';
    const cardKey = deriveCardKey(nonAsciiAvatar);
    expect(/^[a-f0-9]{16}$/.test(cardKey)).toBe(true);
    const idxFile = getSnapshotIndexFileName(cardKey);
    const docFile = getSnapshotDocFileName(cardKey, 'snap_abc123');
    expect(isValidStorageFileName(idxFile)).toBe(true);
    expect(isValidStorageFileName(docFile)).toBe(true);
  });

  it('normalizes all 3 tavern_helper script formats read-only, filters self-triggered host events, and cleans up all listeners on dispose', async () => {
    const h = createSyntheticHostHarness();

    // Format 1: object with nested folders
    const fmt1 = normalizeCardScriptsReadOnly(h.diskCards.get('Alice.png')!);
    expect(fmt1.sourceFormat).toBe('object');
    expect(fmt1.scripts).toHaveLength(1);
    expect(fmt1.scripts[0].folderPath).toEqual(['UI']);
    expect(fmt1.variables).toEqual({ hp: 100 });

    // Format 2: tuple entries array
    const fmt2 = normalizeCardScriptsReadOnly({
      data: {
        extensions: {
          tavern_helper: [
            ['scripts', [{ id: 's2', name: 'TupleScript', enabled: false, content: 'return 1;' }]],
            ['variables', { gold: 50 }],
          ],
        },
      },
    });
    expect(fmt2.sourceFormat).toBe('entries_array');
    expect(fmt2.scripts[0].name).toBe('TupleScript');
    expect(fmt2.variables).toEqual({ gold: 50 });

    // Format 3: legacy keys
    const fmt3 = normalizeCardScriptsReadOnly({
      data: {
        extensions: {
          TavernHelper_scripts: [{ id: 's3', name: 'LegacyScript', enabled: true, content: '// legacy' }],
          TavernHelper_characterScriptVariables: { mp: 20 },
        },
      },
    });
    expect(fmt3.sourceFormat).toBe('legacy_keys');
    expect(fmt3.scripts[0].name).toBe('LegacyScript');
    expect(fmt3.variables).toEqual({ mp: 20 });

    // Host event subscription + self-write suppression + explicit regex auth + zero-leak cleanup
    const onEditedExternal = vi.fn();
    const onWorldbookExternal = vi.fn();
    const onRenamed = vi.fn();
    const onDeleted = vi.fn();

    const dispose = h.bridge.subscribeHostAssetEvents({
      onCharacterEditedExternal: onEditedExternal,
      onWorldbookUpdatedExternal: onWorldbookExternal,
      onCharacterRenamed: onRenamed,
      onCharacterDeleted: onDeleted,
    });

    // Self write should NOT trigger external edit callback
    await h.bridge.mergeCharacterAttributes('Alice.png', {
      avatar: 'Alice.png',
      description: 'Self edit',
      data: { description: 'Self edit' },
    });
    expect(onEditedExternal).not.toHaveBeenCalled();

    // External edit on Bob.png (not recently self-written) DOES trigger
    await h.emitEvent('character_edited', { detail: { id: 0, character: { avatar: 'Bob.png' } } });
    expect(onEditedExternal).toHaveBeenCalledWith('Bob.png');

    await h.emitEvent('character_renamed', 'Bob.png', 'Bobby.png');
    expect(onRenamed).toHaveBeenCalledWith('Bob.png', 'Bobby.png');

    await h.emitEvent('characterDeleted', { id: 0, character: { avatar: 'Bobby.png' } });
    expect(onDeleted).toHaveBeenCalledWith('Bobby.png');

    // Explicit regex auth requires explicit user action
    expect(h.bridge.isCardRegexAuthorized('Alice.png')).toBe(false);
    h.bridge.authorizeCardRegex('Alice.png');
    expect(h.bridge.isCardRegexAuthorized('Alice.png')).toBe(true);
    expect(h.saveSettingsDebounced).toHaveBeenCalled();

    // Unsubscribe cleans all 4 event listeners
    dispose();
    for (const set of h.listeners.values()) {
      expect(set.size).toBe(0);
    }
  });

  it('P1-1 & P2-3: aborts createUniqueWorldbook on HTTP 500 /api/settings/get without stale cache fallback, and truncates 240-byte CJK names by UTF-8 byte budget without infinite loop', async () => {
    const h = createSyntheticHostHarness();
    const { getUtf8ByteLength, MAX_WORLDBOOK_NAME_UTF8_BYTES } = await import('@/domain/worldbookDefaults');

    // Confirm host memory cache is non-empty (stale cache trap!)
    expect(h.context.getWorldInfoNames!()).toContain('Alice_WB');

    // P1-1: /api/settings/get returns HTTP 500 -> MUST throw immediately with ZERO /api/worldinfo/edit calls
    h.setSettingsGetOverride(() => new Response('Internal server error', { status: 500 }));
    h.fetchImpl.mockClear();

    await expect(h.bridge.listWorldbookNames({ refresh: true })).rejects.toThrow(/HTTP 500/);
    await expect(
      h.bridge.createUniqueWorldbook('Alice_WB', { entries: {} }),
    ).rejects.toThrow(/HTTP 500/);

    const editCallsOn500 = h.fetchImpl.mock.calls.filter(
      ([url]) => String(url) === '/api/worldinfo/edit',
    );
    expect(editCallsOn500).toHaveLength(0);
    expect(h.diskWorldbooks.get('Alice_WB')!.entries['0'].content).toBe('Ancient stone castle.');

    // Also reject HTTP 200 payload missing valid `world_names` array
    h.setSettingsGetOverride(() => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await expect(
      h.bridge.createUniqueWorldbook('Alice_WB', { entries: {} }),
    ).rejects.toThrow(/缺少有效的 world_names/);

    // Restore healthy /api/settings/get
    h.setSettingsGetOverride(null);

    // P2-3: 80 CJK characters = exactly 240 UTF-8 bytes; existing duplicate must truncate stem to 79 CJK chars + "_2" (239 bytes)
    const cjk240 = '龙'.repeat(80);
    expect(getUtf8ByteLength(cjk240)).toBe(240);
    expect(MAX_WORLDBOOK_NAME_UTF8_BYTES).toBe(240);
    h.diskWorldbooks.set(cjk240, { entries: {} });

    const created = await h.bridge.createUniqueWorldbook(cjk240, { entries: {} });
    const expectedName = `${'龙'.repeat(79)}_2`;
    expect(created.name).toBe(expectedName);
    expect(getUtf8ByteLength(created.name)).toBeLessThanOrEqual(MAX_WORLDBOOK_NAME_UTF8_BYTES);
    expect(h.diskWorldbooks.has(cjk240)).toBe(true);
    expect(h.diskWorldbooks.has(expectedName)).toBe(true);

    // Also verify second collision creates "_3" cleanly
    const created3 = await h.bridge.createUniqueWorldbook(cjk240, { entries: {} });
    expect(created3.name).toBe(`${'龙'.repeat(79)}_3`);
    expect(getUtf8ByteLength(created3.name)).toBeLessThanOrEqual(MAX_WORLDBOOK_NAME_UTF8_BYTES);
  });
});
