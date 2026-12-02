import { describe, expect, it, vi } from 'vitest';
import type {
  RawCharacterCard,
  RawWorldbookData,
  SillyTavernContext,
  StagingDiffItem,
} from '@/types';
import {
  classifyCardScriptProtection,
  normalizeCardScriptsReadOnly,
} from '@/domain/cardScriptsNormalizer';
import {
  createCardScriptFormState,
  deepClone,
  DEFAULT_UNSET_SENTINEL,
} from '@/domain/diffEngine';
import { AssetWriteTransaction } from '@/services/assetWriteTransaction';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import { SnapshotRepository } from '@/services/snapshotRepository';
import type { WorkbenchStorageProvider } from '@/services/storage/types';
import { createWorkbenchStore } from '@/state/workbenchStore';

function createMemoryStorage(): WorkbenchStorageProvider & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    mode: 'server_files',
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
}

/**
 * Simulates SillyTavern's real server-side `deepMerge` behavior on `/api/characters/merge-attributes`:
 * - `UNSET_VALUE` deletes the key.
 * - Arrays in `patch` replace the target key.
 * - Plain objects in `patch` recursively merge into existing objects (AND if target was an Array
 *   that was NOT unset first, mutates it into an indexed object `{ 0: ..., 1: ..., ... }` —
 *   reproducing the exact SillyTavern `deepMerge` hazard that `preUnsetPayload` must prevent!).
 */
function simulateSillyTavernDeepMerge(
  target: Record<string, unknown>,
  patch: Record<string, unknown>,
): void {
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'avatar') continue;
    if (v === DEFAULT_UNSET_SENTINEL) {
      delete target[k];
    } else if (Array.isArray(v)) {
      target[k] = JSON.parse(JSON.stringify(v));
    } else if (v && typeof v === 'object') {
      if (Array.isArray(target[k])) {
        // Reproduce real ST Array->Object deepMerge hazard when pre-unset was skipped!
        const corrupted: Record<string, unknown> = {};
        (target[k] as unknown[]).forEach((item, idx) => {
          corrupted[String(idx)] = JSON.parse(JSON.stringify(item));
        });
        target[k] = corrupted;
      } else if (!target[k] || typeof target[k] !== 'object') {
        target[k] = {};
      }
      simulateSillyTavernDeepMerge(target[k] as Record<string, unknown>, v as Record<string, unknown>);
    } else {
      target[k] = v;
    }
  }
}

function createCardScriptsHarness(initialCard: RawCharacterCard, options?: { activeCharId?: number; enabledChars?: string[] }) {
  const storage = createMemoryStorage();
  const snapRepo = new SnapshotRepository(storage);
  const avatarKey = initialCard.avatar ?? 'Alice.png';
  const diskCards = new Map<string, RawCharacterCard>([[avatarKey, deepClone(initialCard)]]);
  const diskWorldbooks = new Map<string, RawWorldbookData>([['Alice_WB', { entries: {} }]]);

  const mergePayloads: Array<Record<string, unknown>> = [];
  const calledUrls: string[] = [];

  const tavernHelperSettings = options?.enabledChars
    ? {
        script: {
          enabled: {
            characters: [...options.enabledChars],
          },
        },
      }
    : undefined;

  const context: SillyTavernContext = {
    characterId: options?.activeCharId,
    characters: [{ avatar: avatarKey, name: initialCard.name ?? 'Alice' }],
    constants: { unset: DEFAULT_UNSET_SENTINEL },
    extensionSettings: tavernHelperSettings
      ? { tavern_helper: tavernHelperSettings }
      : {},
    getRequestHeaders: () => ({}),
    getWorldInfoNames: () => Array.from(diskWorldbooks.keys()),
    updateWorldInfoList: vi.fn(async () => undefined),
    saveWorldInfo: vi.fn(async (name: string, data: RawWorldbookData) => {
      diskWorldbooks.set(name, deepClone(data));
    }),
    getCharacters: vi.fn(async () => undefined),
  };

  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calledUrls.push(url);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

    if (url.includes('/api/characters/get')) {
      const card = diskCards.get(String(body.avatar_url ?? ''));
      if (!card) return new Response('Not Found', { status: 404 });
      return new Response(JSON.stringify(deepClone(card)), { status: 200 });
    }
    if (url.includes('/api/characters/merge-attributes')) {
      const avatar = String(body.avatar ?? '');
      const card = diskCards.get(avatar);
      if (!card) return new Response('Not Found', { status: 404 });
      mergePayloads.push(deepClone(body));
      simulateSillyTavernDeepMerge(card as unknown as Record<string, unknown>, body);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url.includes('/api/worldinfo/get')) {
      const wb = diskWorldbooks.get(String(body.name ?? ''));
      if (!wb) return new Response('Not Found', { status: 404 });
      return new Response(JSON.stringify(deepClone(wb)), { status: 200 });
    }
    if (url.includes('/api/settings/get')) {
      return new Response(JSON.stringify({ world_names: Array.from(diskWorldbooks.keys()) }), {
        status: 200,
      });
    }
    return new Response('Unexpected URL', { status: 500 });
  }) as unknown as typeof fetch;

  const bridge = new HostAssetBridge({ getContext: () => context, fetchImpl });
  const tx = new AssetWriteTransaction(bridge, () => snapRepo);

  return {
    storage,
    snapRepo,
    diskCards,
    diskWorldbooks,
    mergePayloads,
    calledUrls,
    context,
    bridge,
    tx,
  };
}

function makeRichAliceCard(tavernHelperExtensions: Record<string, unknown>): RawCharacterCard {
  return {
    avatar: 'Alice.png',
    name: 'Alice',
    description: 'Alice lives in a clockwork observatory.',
    first_mes: 'Welcome to the observatory.',
    system_prompt: 'KEEP_SYSTEM_PROMPT_VERBATIM',
    post_history_instructions: 'KEEP_PHI_VERBATIM',
    data: {
      name: 'Alice',
      description: 'Alice lives in a clockwork observatory.',
      first_mes: 'Welcome to the observatory.',
      system_prompt: 'KEEP_SYSTEM_PROMPT_VERBATIM',
      post_history_instructions: 'KEEP_PHI_VERBATIM',
      alternate_greetings: ['Alt greeting 1'],
      extensions: {
        world: 'Alice_WB',
        regex_scripts: [],
        custom_third_party_ext: { preserveMe: true, nested: [1, 2, 3] },
        ...tavernHelperExtensions,
      },
    },
  };
}

describe('Phase 3 Card Scripts Lossless IO, Type-Flip Guards, Protection & Draft Isolation', () => {
  it('handles entries_array (Array -> Object) type-flip via preUnsetPayload and preserves untouched script metadata, folders, system_prompt, and post_history_instructions', async () => {
    const initialCard = makeRichAliceCard({
      tavern_helper: [
        [
          'scripts',
          [
            {
              type: 'folder',
              id: 'folder_1',
              name: 'UI Folder',
              icon: 'fa-star',
              color: '#ff9900',
              scripts: [
                {
                  type: 'script',
                  id: 'sc_in_folder',
                  name: 'Nested Helper',
                  enabled: true,
                  content: 'console.log("nested");',
                  info: 'nested note',
                  button: { enabled: true, buttons: [{ name: 'Run', visible: true }] },
                  data: { customFlag: 123 },
                  export_with: ['foo'],
                },
              ],
            },
            {
              type: 'script',
              id: 'sc_main',
              name: 'Main Script',
              enabled: true,
              content: 'const x = 1;',
              info: 'orig info',
              button: { enabled: true, buttons: [{ name: 'Action', visible: true }] },
              data: { keepData: 'yes' },
              export_with: ['bar'],
            },
          ],
        ],
        ['variables', { score: 10, legacyTag: 'remove_me' }],
      ],
    });

    const h = createCardScriptsHarness(initialCard);
    const now = Date.now();
    const ops: StagingDiffItem[] = [
      {
        id: 'op_update_script',
        targetAvatar: 'Alice.png',
        op: {
          kind: 'card_script_update',
          id: 'sc_main',
          patch: { name: 'Main Script v2' },
          contentEdit: { mode: 'anchor', find: 'const x = 1;', replace: 'const x = 2;' },
          expectedBefore: { name: 'Main Script', content: 'const x = 1;' },
        },
        summary: '更新 Main Script',
        selected: true,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      },
    ];

    const outcome = await h.tx.executeOps({ avatar: 'Alice.png', items: ops });
    expect(outcome.status).toBe('ok');
    if (outcome.status !== 'ok') return;
    expect(outcome.tavernHelperChanged).toBe(true);

    // Must NEVER call /api/characters/edit
    expect(h.calledUrls.some((u) => u.includes('/api/characters/edit'))).toBe(false);
    // Must execute TWO merge-attributes calls: preliminary UNSET for Array->Object flip, then normalized object
    expect(h.mergePayloads).toHaveLength(2);
    expect(
      (h.mergePayloads[0].data as { extensions: { tavern_helper: unknown } }).extensions.tavern_helper,
    ).toBe(DEFAULT_UNSET_SENTINEL);

    const savedCard = h.diskCards.get('Alice.png')!;
    const th = savedCard.data!.extensions!.tavern_helper as Record<string, unknown>;
    // Zero array-index corruption keys (`0`, `1`)
    expect(Object.keys(th)).not.toContain('0');
    expect(Object.keys(th)).not.toContain('1');
    expect(Array.isArray(th.scripts)).toBe(true);

    // Folder icon/color & untouched script metadata 100% preserved
    const rawTree = th.scripts as Array<Record<string, unknown>>;
    expect(rawTree[0].type).toBe('folder');
    expect(rawTree[0].icon).toBe('fa-star');
    expect(rawTree[0].color).toBe('#ff9900');

    const editedMain = rawTree[1] as Record<string, unknown>;
    expect(editedMain.name).toBe('Main Script v2');
    expect(editedMain.content).toBe('const x = 2;');
    expect(editedMain.button).toEqual({ enabled: true, buttons: [{ name: 'Action', visible: true }] });
    expect(editedMain.data).toEqual({ keepData: 'yes' });
    expect(editedMain.export_with).toEqual(['bar']);

    // Advanced card fields & unknown extension keys 100% verbatim
    expect(savedCard.system_prompt).toBe('KEEP_SYSTEM_PROMPT_VERBATIM');
    expect(savedCard.post_history_instructions).toBe('KEEP_PHI_VERBATIM');
    expect(savedCard.data!.system_prompt).toBe('KEEP_SYSTEM_PROMPT_VERBATIM');
    expect(savedCard.data!.post_history_instructions).toBe('KEEP_PHI_VERBATIM');
    expect(savedCard.data!.extensions!.custom_third_party_ext).toEqual({
      preserveMe: true,
      nested: [1, 2, 3],
    });
  });

  it('migrates legacy TavernHelper_scripts/TavernHelper_characterScriptVariables with UNSET cleanup and deletes variables keys via UNSET_VALUE', async () => {
    const initialCard = makeRichAliceCard({
      TavernHelper_scripts: [
        { type: 'script', id: 'legacy_sc_1', name: 'LegacyScript', enabled: true, content: 'return 1;' },
      ],
      TavernHelper_characterScriptVariables: {
        keepKey: 'hello',
        dropKey: 'obsolete',
      },
    });

    const h = createCardScriptsHarness(initialCard);
    const now = Date.now();
    const ops: StagingDiffItem[] = [
      {
        id: 'op_vars',
        targetAvatar: 'Alice.png',
        op: {
          kind: 'card_variables_patch',
          set: { keepKey: 'updated', addedKey: 42 },
          unsetKeys: ['dropKey'],
          expectedBefore: { keepKey: 'hello', dropKey: 'obsolete' },
        },
        summary: '更新卡级初始变量',
        selected: true,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      },
    ];

    const outcome = await h.tx.executeOps({ avatar: 'Alice.png', items: ops });
    expect(outcome.status).toBe('ok');
    if (outcome.status !== 'ok') return;

    const savedExt = h.diskCards.get('Alice.png')!.data!.extensions as Record<string, unknown>;
    expect('TavernHelper_scripts' in savedExt).toBe(false);
    expect('TavernHelper_characterScriptVariables' in savedExt).toBe(false);
    const th = savedExt.tavern_helper as { scripts: Array<{ id: string }>; variables: Record<string, unknown> };
    expect(th.scripts).toHaveLength(1);
    expect(th.scripts[0].id).toBe('legacy_sc_1');
    expect(th.variables).toEqual({ keepKey: 'updated', addedKey: 42 });
    expect('dropKey' in th.variables).toBe(false);
  });

  it('blocks edits to protected large (>25KB) and minified scripts by default, then allows after session unlock', async () => {
    const largeContent = `// big runtime\n${'x'.repeat(26_000)}`;
    const minifiedContent = `${'var a=1;function f(x){return x+1;}'.repeat(80)}`;
    expect(classifyCardScriptProtection(largeContent).isProtectedLarge).toBe(true);
    expect(classifyCardScriptProtection(minifiedContent).isProtectedLarge).toBe(true);
    expect(classifyCardScriptProtection('export const Schema = z.object({ hp: z.number() });').isProtectedLarge).toBe(false);

    const initialCard = makeRichAliceCard({
      tavern_helper: {
        scripts: [
          { type: 'script', id: 'sc_big', name: 'BigBundle', enabled: true, content: largeContent },
        ],
        variables: {},
      },
    });
    const normalized = normalizeCardScriptsReadOnly(initialCard);
    expect(normalized.scripts[0].isProtectedLarge).toBe(true);

    const h = createCardScriptsHarness(initialCard);
    const now = Date.now();
    const editBigOp: StagingDiffItem = {
      id: 'op_edit_big',
      targetAvatar: 'Alice.png',
      op: {
        kind: 'card_script_update',
        id: 'sc_big',
        patch: {},
        contentEdit: { mode: 'full', value: 'console.log("replaced");' },
        expectedBefore: { content: largeContent },
      },
      summary: '修改大脚本',
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    // Locked by default
    const blocked = await h.tx.executeOps({ avatar: 'Alice.png', items: [editBigOp] });
    expect(blocked.status).toBe('conflict');
    if (blocked.status === 'conflict') {
      expect(blocked.conflicts[0].reason).toContain('受保护大脚本');
    }

    // Allowed when explicitly unlocked in current session
    const allowed = await h.tx.executeOps({
      avatar: 'Alice.png',
      items: [editBigOp],
      unlockedScriptIds: new Set(['sc_big']),
    });
    expect(allowed.status).toBe('ok');
  });

  it('reads TavernHelper script enabled status read-only, freezes dirty script baseline across sibling saves, and surfaces activeCharScriptReloadNotice', async () => {
    const initialCard = makeRichAliceCard({
      tavern_helper: {
        scripts: [
          { type: 'script', id: 'sc_1', name: 'Helper', enabled: true, content: 'const v = 1;' },
        ],
        variables: {},
      },
    });

    const h = createCardScriptsHarness(initialCard, {
      activeCharId: 0,
      enabledChars: ['Alice.png'],
    });
    const beforeSettingsSnapshot = JSON.stringify(h.context.extensionSettings);

    const store = createWorkbenchStore({
      storageFactory: () => h.storage,
      hostAssetBridge: h.bridge,
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png');

    // Read-only detection without mutating extensionSettings.tavern_helper
    expect(store.boundCardScriptsEnabledStatus.value).toBe('enabled');
    expect(JSON.stringify(h.context.extensionSettings)).toBe(beforeSettingsSnapshot);

    // Start editing script and leave it dirty
    const sc = normalizeCardScriptsReadOnly(store.boundAsset.value!.card).scripts[0];
    const form = createCardScriptFormState(sc);
    store.assetEditorDraft.editingScriptId = sc.id;
    store.assetEditorDraft.scriptBaselineEntry = deepClone(sc);
    store.assetEditorDraft.scriptInitialForm = deepClone(form);
    store.assetEditorDraft.scriptDraftForm = { ...deepClone(form), content: 'const v = 999;' };
    store.recomputeHasUnsavedAssetDrafts();
    expect(store.hasUnsavedAssetDrafts.value).toBe(true);

    // Save an unrelated Card field edit on the same card -> dirty script draft & frozen baseline stay intact!
    const now = Date.now();
    const cardEdit: StagingDiffItem = {
      id: 'op_card_desc',
      targetAvatar: 'Alice.png',
      op: {
        kind: 'card_field_update',
        field: 'description',
        edit: { mode: 'full', value: 'Updated Alice description' },
        expectedBefore: 'Alice lives in a clockwork observatory.',
      },
      summary: '修改描述',
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    const resCard = await store.applyManualAssetOps([cardEdit]);
    expect(resCard.status).toBe('ok');
    expect(store.activeCharScriptReloadNotice.value).toBeNull();
    expect(store.assetEditorDraft.scriptDraftForm.content).toBe('const v = 999;');
    expect(store.assetEditorDraft.scriptBaselineEntry?.content).toBe('const v = 1;');

    // Now write a script change on SillyTavern's active character -> triggers activeCharScriptReloadNotice
    const scriptEdit: StagingDiffItem = {
      id: 'op_sc_write',
      targetAvatar: 'Alice.png',
      op: {
        kind: 'card_script_update',
        id: 'sc_1',
        patch: {},
        contentEdit: { mode: 'full', value: 'const v = 999;' },
        expectedBefore: { content: 'const v = 1;' },
      },
      summary: '修改脚本',
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    const resScript = await store.applyManualAssetOps([scriptEdit]);
    expect(resScript.status).toBe('ok');
    expect(store.activeCharScriptReloadNotice.value).toContain('tavern_helper');
    expect(JSON.stringify(h.context.extensionSettings)).toBe(beforeSettingsSnapshot);

    store.dismissActiveCharScriptReloadNotice();
    expect(store.activeCharScriptReloadNotice.value).toBeNull();
    await store.dispose();
  });
});
