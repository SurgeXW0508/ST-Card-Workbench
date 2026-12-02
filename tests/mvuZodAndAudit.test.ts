// @vitest-environment jsdom
import { createApp, nextTick } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import type {
  BoundAssetState,
  RawCharacterCard,
  RawWorldbookData,
  SillyTavernContext,
  WorkbenchConfigDocument,
} from '@/types';
import { mergeWorkbenchData } from '@/domain/assetMerge';
import {
  ALL_BUILTIN_PACK_IDS,
  createBuiltinPromptPacks,
  LEGACY_PHASE1_BUILTIN_PACK_IDS,
  PHASE3_MVU_PACK_ID,
  PHASE3_STUDIO_PACK_ID,
  reconcileBuiltinPackSeeding,
} from '@/domain/builtinPacks';
import { buildResidentCardCatalog } from '@/domain/cardCatalogBuilder';
import { applyOpsToFresh, deepClone, DEFAULT_UNSET_SENTINEL } from '@/domain/diffEngine';
import {
  parseCardInitVar,
  parseInitVarContent,
  serializeInitVarYaml,
} from '@/domain/initVarParser';
import {
  auditCrossAssetVariablePaths,
  evaluateLightweightEjs,
  formatAuditFindingsForChat,
} from '@/domain/mvuPathAuditor';
import {
  buildLegacyInitVarMigrationOps,
  buildMvuRemoteUrls,
  buildMvuZodScaffoldOps,
  buildSyncInitVarFromSchemaOp,
  DEFAULT_MVU_CDN_HOST,
  fetchLatestMvuCommitShas,
  resolveCardMvuState,
} from '@/domain/mvuScaffold';
import {
  collectSchemaPathIndex,
  createDefaultZodField,
  deriveDefaultDataFromZodTree,
  emitMvuZodScript,
  parseMvuZodScript,
  validateDataAgainstZodTree,
} from '@/domain/mvuZodParser';
import { HostAssetBridge } from '@/services/hostAssetBridge';
import type { WorkbenchStorageProvider } from '@/services/storage/types';
import { createWorkbenchStore } from '@/state/workbenchStore';
import MvuStudioPane from '@/ui/components/MvuStudioPane.vue';

function makeEmptyAliceAsset(): BoundAssetState {
  return {
    avatar: 'Alice.png',
    primaryWorldbookName: 'Alice_WB',
    primaryWorldbookStatus: 'loaded',
    cardFingerprint: 'fp_c',
    worldbookFingerprint: 'fp_w',
    loadedAt: 1000,
    externalModified: false,
    card: {
      avatar: 'Alice.png',
      name: 'Alice',
      description: 'Alice is an apprentice alchemist.',
      first_mes: 'Welcome to the workshop!\n<StatusPlaceHolderImpl/>',
      data: {
        name: 'Alice',
        description: 'Alice is an apprentice alchemist.',
        first_mes: 'Welcome to the workshop!\n<StatusPlaceHolderImpl/>',
        alternate_greetings: [],
        extensions: {
          world: 'Alice_WB',
          regex_scripts: [],
        },
      },
    },
    worldbook: {
      entries: {},
    },
  };
}

describe('Phase 3 MVU (Zod) Scaffold, Arbitrary-Depth Tree, Legacy Migration, Path Audit & Pack Seeding', () => {
  it('builds official remote ESM URLs (floating default, mirrors, custom prefix, SHA lock) and handles GitHub API fallback', async () => {
    const def = buildMvuRemoteUrls();
    expect(def.pinned).toBe(false);
    expect(def.mvuBundleUrl).toBe(
      `https://${DEFAULT_MVU_CDN_HOST}/gh/MagicalAstrogy/MagVarUpdate/artifact/bundle.js`,
    );
    expect(def.mvuZodUtilUrl).toBe(
      `https://${DEFAULT_MVU_CDN_HOST}/gh/StageDog/tavern_resource/dist/util/mvu_zod.js`,
    );

    const gcorePinned = buildMvuRemoteUrls({
      cdnHost: 'gcore.jsdelivr.net',
      mvuCommitSha: 'abcdef1234567',
      zodCommitSha: '9876543210fed',
    });
    expect(gcorePinned.pinned).toBe(true);
    expect(gcorePinned.mvuBundleUrl).toBe(
      'https://gcore.jsdelivr.net/gh/MagicalAstrogy/MagVarUpdate@abcdef1234567/artifact/bundle.js',
    );
    expect(gcorePinned.mvuZodUtilUrl).toBe(
      'https://gcore.jsdelivr.net/gh/StageDog/tavern_resource@9876543210fed/dist/util/mvu_zod.js',
    );

    const customPrefix = buildMvuRemoteUrls({ customPrefix: 'https://mirror.example.invalid/jsdelivr/gh' });
    expect(customPrefix.mvuBundleUrl).toBe(
      'https://mirror.example.invalid/jsdelivr/gh/MagicalAstrogy/MagVarUpdate/artifact/bundle.js',
    );

    const okFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('MagVarUpdate')) {
        return new Response(JSON.stringify([{ sha: '1111111aaaaaaa' }]), { status: 200 });
      }
      return new Response(JSON.stringify([{ sha: '2222222bbbbbbb' }]), { status: 200 });
    }) as unknown as typeof fetch;
    const shaOk = await fetchLatestMvuCommitShas(okFetch);
    expect(shaOk.ok).toBe(true);
    if (shaOk.ok) {
      expect(shaOk.mvuCommitSha).toBe('1111111aaaaaaa');
      expect(shaOk.zodCommitSha).toBe('2222222bbbbbbb');
    }

    const failFetch = vi.fn(async () => new Response('rate limit', { status: 403 })) as unknown as typeof fetch;
    const shaFail = await fetchLatestMvuCommitShas(failFetch);
    expect(shaFail.ok).toBe(false);
  });

  it('generates MVU_ZOD scaffold idempotently without duplicating scripts, worldbook entries, or regexes', () => {
    const asset = makeEmptyAliceAsset();
    const firstOps = buildMvuZodScaffoldOps(asset);
    // Loader + Schema + [InitVar] + D1 rule + 3 card regexes = 7 ops
    expect(firstOps.length).toBe(7);
    expect(firstOps.every((o) => o.targetAvatar === 'Alice.png')).toBe(true);

    const applied = applyOpsToFresh('Alice.png', firstOps, asset.card, asset.worldbook);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const updatedAsset: BoundAssetState = {
      ...asset,
      card: applied.nextCard,
      worldbook: applied.nextWorldbook,
    };

    const resolved = resolveCardMvuState(updatedAsset);
    expect(resolved.mode).toBe('mvu_zod');
    expect(resolved.loaderScript?.content).toContain(`import 'https://${DEFAULT_MVU_CDN_HOST}/gh/MagicalAstrogy/MagVarUpdate/artifact/bundle.js'`);
    expect(resolved.schemaScript?.content).toContain('registerMvuSchema(Schema)');
    expect(resolved.initVar.found).toBe(true);
    expect(resolved.initVar.format).toBe('modern_yaml');

    // Re-running scaffold with identical options produces 0 duplicate ops!
    const secondOps = buildMvuZodScaffoldOps(updatedAsset);
    expect(secondOps).toHaveLength(0);

    // Switching CDN mirror updates loader & schema scripts in place via card_script_update (zero new adds!)
    const mirrorOps = buildMvuZodScaffoldOps(updatedAsset, { cdnHost: 'cdn.jsdelivr.net' });
    expect(mirrorOps.length).toBeGreaterThan(0);
    expect(mirrorOps.every((o) => o.op.kind === 'card_script_update')).toBe(true);
  });

  it('round-trips arbitrary-depth A.B.{C, D} Zod trees while preserving complex sibling raw_expr nodes verbatim', () => {
    const schemaSource = [
      "import { registerMvuSchema } from 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';",
      '// Custom header comment to preserve',
      'export const Schema = z.object({',
      '  角色: z.object({',
      '    爱丽丝: z.object({',
      '      好感度: z.coerce.number().int().transform(v => _.clamp(v, 0, 100)).default(30).describe("关系值"),',
      '      同范围双限制: z.coerce.number().min(0).max(100).transform(v => _.clamp(v, 0, 100)).default(30),',
      '      心情: z.enum(["平静", "开心", "警惕"]).default("平静"),',
      '      高级校验: z.string().superRefine((val, ctx) => { if (!val) ctx.addIssue({ code: "custom", message: "empty" }); }).default("ok"),',
      '    }).prefault({}),',
      '  }).prefault({}),',
      '  背包: z.record(z.string(), z.object({ 数量: z.coerce.number().default(1) })).default({}),',
      '  标签: z.array(z.string()).default([]),',
      '});',
      '$(() => {',
      '  registerMvuSchema(Schema);',
      '});',
    ].join('\n');

    const parsed = parseMvuZodScript(schemaSource);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const charNode = parsed.root.children?.find((c) => c.key === '角色');
    const aliceNode = charNode?.children?.find((c) => c.key === '爱丽丝');
    expect(aliceNode?.kind).toBe('object');

    const affNode = aliceNode?.children?.find((c) => c.key === '好感度');
    expect(affNode?.kind).toBe('number');
    expect(affNode?.min).toBe(0);
    expect(affNode?.max).toBe(100);
    expect(affNode?.clamp).toBe(true);
    expect(affNode?.defaultValue).toBe(30);

    // Same-range `.min(0).max(100)` + `_.clamp(v, 0, 100)` degrades cleanly to raw_expr (never silently drops .min/.max)
    const dualBoundNode = aliceNode?.children?.find((c) => c.key === '同范围双限制');
    expect(dualBoundNode?.kind).toBe('raw_expr');
    expect(dualBoundNode?.rawExpr).toBe(
      'z.coerce.number().min(0).max(100).transform(v => _.clamp(v, 0, 100)).default(30)',
    );

    // Sibling with .superRefine degrades at SINGLE-NODE level to raw_expr
    const rawNode = aliceNode?.children?.find((c) => c.key === '高级校验');
    expect(rawNode?.kind).toBe('raw_expr');
    expect(rawNode?.rawExpr).toContain('.superRefine(');

    // Mutate nested sibling nodes inside A.B (edit 好感度, add 信任度 under 角色.爱丽丝)
    affNode!.defaultValue = 55;
    const trustNode = createDefaultZodField('信任度', 'number');
    trustNode.min = 0;
    trustNode.max = 100;
    trustNode.defaultValue = 20;
    aliceNode!.children!.push(trustNode);

    const emitted = emitMvuZodScript(parsed, parsed.root);
    // Header & footer & raw_expr sibling are 100% preserved
    expect(emitted).toContain('// Custom header comment to preserve');
    expect(emitted).toContain('registerMvuSchema(Schema);');
    expect(emitted).toContain('.superRefine((val, ctx) =>');
    expect(emitted).toContain('信任度:');

    // Re-parse emitted source and verify deep structure & validation
    const reparsed = parseMvuZodScript(emitted);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    const paths = collectSchemaPathIndex(reparsed.root).map((p) => p.path);
    expect(paths).toContain('角色.爱丽丝.好感度');
    expect(paths).toContain('角色.爱丽丝.信任度');
    expect(paths).toContain('角色.爱丽丝.高级校验');
    expect(paths).toContain('背包[*].数量');

    const defaults = deriveDefaultDataFromZodTree(reparsed.root) as Record<string, unknown>;
    expect(((defaults.角色 as Record<string, unknown>).爱丽丝 as Record<string, unknown>).好感度).toBe(55);
    expect(((defaults.角色 as Record<string, unknown>).爱丽丝 as Record<string, unknown>).信任度).toBe(20);

    // Validation catches out-of-range numeric value
    const invalidData = deepClone(defaults);
    (((invalidData.角色 as Record<string, unknown>).爱丽丝 as Record<string, unknown>).好感度) = 999;
    const issues = validateDataAgainstZodTree(reparsed.root, invalidData);
    expect(issues.some((i) => i.path.includes('好感度'))).toBe(true);
  });

  it('parses legacy JSON5 [InitVar] ([value, desc] tuples + $meta) and generates clean MVU_ZOD migration & YAML sync ops', () => {
    const legacyJson5 = `{
      // Legacy comment
      "$meta": { "extensible": true },
      "$__META_EXTENSIBLE__$": true,
      "主角": {
        "生命值": [100, "当前生命"],
        "状态": ["健康", "角色状态"],
      },
      "金币": [50, "持有货币"],
    }`;
    const parsedLegacy = parseInitVarContent(legacyJson5);
    expect(parsedLegacy.found).toBe(true);
    expect(parsedLegacy.format).toBe('legacy_json');
    expect(parsedLegacy.data).toEqual({
      主角: { 生命值: 100, 状态: '健康' },
      金币: 50,
    });
    expect(parsedLegacy.descriptions['主角.生命值']).toBe('当前生命');
    expect(parsedLegacy.inferredTree).not.toBeNull();

    const asset = makeEmptyAliceAsset();
    asset.worldbook = {
      entries: {
        '0': {
          uid: 0,
          key: [],
          keysecondary: [],
          comment: '[InitVar]',
          content: legacyJson5,
          constant: false,
          selective: false,
          selectiveLogic: 0,
          order: 100,
          position: 0,
          disable: true,
          excludeRecursion: true,
          preventRecursion: true,
          delayUntilRecursion: 0,
          depth: 4,
          role: 0,
          scanDepth: null,
        },
      },
    };

    const resolved = resolveCardMvuState(asset);
    expect(resolved.mode).toBe('legacy_initvar');

    const migration = buildLegacyInitVarMigrationOps(asset);
    expect(migration.ok).toBe(true);
    if (!migration.ok) return;
    expect(migration.migratedFieldCount).toBeGreaterThanOrEqual(3);

    const applied = applyOpsToFresh('Alice.png', migration.items, asset.card, asset.worldbook);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const migratedAsset: BoundAssetState = {
      ...asset,
      card: applied.nextCard,
      worldbook: applied.nextWorldbook,
    };
    const nextInit = parseCardInitVar(migratedAsset);
    expect(nextInit.format).toBe('modern_yaml');
    expect((nextInit.data.主角 as Record<string, unknown>).生命值).toBe(100);
    expect(nextInit.data.金币).toBe(50);

    // Sync [InitVar] YAML from modified tree preserves existing YAML values & adds missing defaults
    const nextResolved = resolveCardMvuState(migratedAsset);
    const rootClone = deepClone(nextResolved.activeTree!);
    rootClone.children!.push(createDefaultZodField('声望', 'number'));
    const syncOp = buildSyncInitVarFromSchemaOp(migratedAsset, rootClone);
    expect(syncOp?.op.kind).toBe('worldbook_update');
    const yaml = serializeInitVarYaml({ 主角: { 生命值: 100 }, 声望: 0 });
    expect(yaml).toContain('生命值: 100');
    expect(yaml).toContain('声望: 0');
  });

  it('audits cross-asset variable paths with z.record/z.array wildcards, evaluates lightweight EJS, and caps catalog MVU summary', () => {
    const asset = makeEmptyAliceAsset();
    const schemaScript = [
      'export const Schema = z.object({',
      '  角色: z.object({ 好感度: z.coerce.number().default(40) }).prefault({}),',
      '  背包: z.record(z.string(), z.object({ 数量: z.coerce.number().default(1) })).default({}),',
      '  任务: z.array(z.string()).default([]),',
      '});',
      '$(() => { registerMvuSchema(Schema); });',
    ].join('\n');

    asset.card.data!.extensions!.tavern_helper = {
      scripts: [{ type: 'script', id: 'sc_schema', name: '变量结构', enabled: true, content: schemaScript }],
      variables: {},
    };
    asset.worldbook = {
      entries: {
        '0': {
          uid: 0,
          key: [],
          keysecondary: [],
          comment: 'EJS Rule',
          content: [
            "<%_ if (getvar('stat_data.角色.好感度') >= 30) { _%>",
            '好感达标：{{get_message_variable::stat_data.角色.好感度}}',
            '背包数量：{{get_message_variable::stat_data.背包.魔药.数量}}',
            '首条任务：{{get_message_variable::stat_data.任务[0]}}',
            '死路径测试：{{get_message_variable::stat_data.角色.好感值}}',
            '<%_ } else { _%>低好感<%_ } _%>',
          ].join('\n'),
          constant: true,
          selective: false,
          selectiveLogic: 0,
          order: 100,
          position: 4,
          disable: false,
          excludeRecursion: false,
          preventRecursion: false,
          delayUntilRecursion: 0,
          depth: 1,
          role: 0,
          scanDepth: null,
        },
      },
    };

    const audit = auditCrossAssetVariablePaths(asset);
    expect(audit.schemaAvailable).toBe(true);
    // Valid paths including record wildcard (`背包.魔药.数量`) and array index (`任务[0]`) pass; dead path (`角色.好感值`) is flagged!
    expect(audit.findings).toHaveLength(1);
    expect(audit.findings[0].normalizedPath).toBe('角色.好感值');
    expect(audit.findings[0].suggestions).toContain('角色.好感度');

    const chatPrompt = formatAuditFindingsForChat(audit);
    expect(chatPrompt).toContain('角色.好感值');
    expect(chatPrompt).toContain('<cw_patch>');

    // Lightweight zero-eval EJS evaluation
    const ejsHigh = evaluateLightweightEjs(
      "<%_ if (getvar('stat_data.角色.好感度') >= 30) { _%>好感=<%= getvar('stat_data.角色.好感度') %><%_ } else { _%>低<%_ } _%>",
      { 角色: { 好感度: 50 } },
    );
    expect(ejsHigh.errors).toHaveLength(0);
    expect(ejsHigh.output).toBe('好感=50');

    const ejsLow = evaluateLightweightEjs(
      "<%_ if (getvar('stat_data.角色.好感度') >= 30) { _%>高<%_ } else { _%>低<%_ } _%>",
      { 角色: { 好感度: 10 } },
    );
    expect(ejsLow.output).toBe('低');

    // Catalog MVU summary stays strictly bounded even with 50 variables
    const manyFields = Array.from({ length: 50 }, (_, i) => `  变量_${i}: z.coerce.number().default(${i}).describe("超长描述文本${'x'.repeat(30)}"),`).join('\n');
    const bigSchema = `export const Schema = z.object({\n${manyFields}\n});\n$(() => { registerMvuSchema(Schema); });`;
    asset.card.data!.extensions!.tavern_helper = {
      scripts: [{ type: 'script', id: 'sc_big_schema', name: '变量结构', enabled: true, content: bigSchema }],
      variables: {},
    };
    const catalog = buildResidentCardCatalog(asset, { maxChars: 2400 });
    expect(catalog.text).toContain('MVU 变量体系摘要');
    expect(catalog.text.length).toBeLessThanOrEqual(2400);
  });

  it('seeds new Phase 3 built-in prompt packs once for legacy configs and never resurrects user-deleted built-in packs across reloads or backup merges', async () => {
    // 1. Legacy Phase 1-2 config (no seededBuiltinPackIds, only original 3 packs, and user deleted one original pack)
    const legacyPacks = createBuiltinPromptPacks().filter(
      (p) => LEGACY_PHASE1_BUILTIN_PACK_IDS.includes(p.id) && p.id !== 'builtin_worldbook_mechanics',
    );
    const reconciled = reconcileBuiltinPackSeeding(legacyPacks, undefined);
    expect(reconciled.addedIds).toEqual(expect.arrayContaining([PHASE3_MVU_PACK_ID, PHASE3_STUDIO_PACK_ID]));
    // Original deleted pack stays deleted!
    expect(reconciled.packs.some((p) => p.id === 'builtin_worldbook_mechanics')).toBe(false);
    // New Phase 3 packs are seeded once with enabled: false
    const mvuPack = reconciled.packs.find((p) => p.id === PHASE3_MVU_PACK_ID);
    const studioPack = reconciled.packs.find((p) => p.id === PHASE3_STUDIO_PACK_ID);
    expect(mvuPack?.enabled).toBe(false);
    expect(studioPack?.enabled).toBe(false);
    expect(reconciled.seededBuiltinPackIds).toEqual(expect.arrayContaining([...ALL_BUILTIN_PACK_IDS]));

    // 2. Store hydration + deleting a Phase 3 built-in pack persists ledger so reloading NEVER resurrects it
    const files = new Map<string, string>();
    const storage: WorkbenchStorageProvider = {
      mode: 'server_files',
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
        return Array.from(files.keys());
      },
    };

    const legacyDoc: WorkbenchConfigDocument = {
      schemaVersion: 1,
      storageMode: 'server_files',
      presetSourceMode: 'in_use',
      selectedNamedPreset: '',
      presetProfiles: {},
      promptPacks: legacyPacks,
      scratchpad: [],
    };
    files.set('st_cw_config_v1.json', JSON.stringify(legacyDoc));

    const store1 = createWorkbenchStore({ storageFactory: () => storage });
    await store1.initialize();
    expect(store1.config.promptPacks.some((p) => p.id === PHASE3_MVU_PACK_ID)).toBe(true);
    expect(store1.config.promptPacks.some((p) => p.id === 'builtin_worldbook_mechanics')).toBe(false);

    // User deletes PHASE3_MVU_PACK_ID
    store1.deletePromptPack(PHASE3_MVU_PACK_ID);
    await store1.flushSaves();
    await store1.dispose();

    // Re-open workbench: deleted Phase 3 pack stays deleted!
    const store2 = createWorkbenchStore({ storageFactory: () => storage });
    await store2.initialize();
    expect(store2.config.promptPacks.some((p) => p.id === PHASE3_MVU_PACK_ID)).toBe(false);
    expect(store2.config.promptPacks.some((p) => p.id === PHASE3_STUDIO_PACK_ID)).toBe(true);
    await store2.dispose();

    // 3. Backup merge takes union of seededBuiltinPackIds and preserves mvuCdnPreference
    const merged = mergeWorkbenchData(
      {
        config: {
          ...legacyDoc,
          seededBuiltinPackIds: [...ALL_BUILTIN_PACK_IDS],
          mvuCdnPreference: { cdnHost: 'gcore.jsdelivr.net', allowSandboxCdn: true },
        },
        threadsIndex: { schemaVersion: 1, activeThreadId: null, threads: [] },
        threads: [],
      },
      {
        config: {
          ...legacyDoc,
          seededBuiltinPackIds: [PHASE3_MVU_PACK_ID],
          mvuCdnPreference: { cdnHost: 'cdn.jsdelivr.net', allowSandboxCdn: false },
        },
        threads: [],
      },
      'server_files',
    );
    expect(merged.config.seededBuiltinPackIds).toEqual(expect.arrayContaining([...ALL_BUILTIN_PACK_IDS]));
    expect(merged.config.mvuCdnPreference?.cdnHost).toBe('cdn.jsdelivr.net');

    const mergedFallback = mergeWorkbenchData(
      {
        config: {
          ...legacyDoc,
          seededBuiltinPackIds: [...ALL_BUILTIN_PACK_IDS],
          mvuCdnPreference: { cdnHost: 'gcore.jsdelivr.net', allowSandboxCdn: true },
        },
        threadsIndex: { schemaVersion: 1, activeThreadId: null, threads: [] },
        threads: [],
      },
      {
        config: {
          ...legacyDoc,
          seededBuiltinPackIds: [PHASE3_MVU_PACK_ID],
        },
        threads: [],
      },
      'server_files',
    );
    expect(mergedFallback.config.mvuCdnPreference?.cdnHost).toBe('gcore.jsdelivr.net');
  });

  it('switches CDN mirror and SHA pin on an existing MVU card by updating only remote import URLs without overwriting custom Schema code, [InitVar] tuned values, D1 rules, or status bar regexes', () => {
    const asset = makeEmptyAliceAsset();
    const customLoaderContent = [
      '// Custom loader note to keep',
      "import 'https://testingcf.jsdelivr.net/gh/MagicalAstrogy/MagVarUpdate/artifact/bundle.js';",
    ].join('\n');
    const customSchemaContent = [
      "import { registerMvuSchema } from 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';",
      "const CUSTOM_TAG = 'alchemist_v2';",
      'export const Schema = z.object({',
      '  角色: z.object({',
      '    好感度: z.coerce.number().min(0).max(100).default(0),',
      '  }).prefault({}),',
      '});',
      '$(() => {',
      '  console.info(CUSTOM_TAG);',
      '  registerMvuSchema(Schema);',
      '});',
    ].join('\n');

    asset.card.data!.extensions!.tavern_helper = {
      scripts: [
        { type: 'script', id: 'sc_loader_custom', name: 'MVU', enabled: false, content: customLoaderContent },
        { type: 'script', id: 'sc_schema_custom', name: '自定义变量结构', enabled: true, content: customSchemaContent },
      ],
      variables: {},
    };

    const customInitVarYaml = '# Author hand-tuned InitVar\n角色:\n  好感度: 65\n';
    const customD1Content = '<status_current_variables>\n{{format_message_variable::stat_data}}\n</status_current_variables>\n<UpdateVariable>\nCUSTOM_D1_RULE_KEEP_ME\n</UpdateVariable>';
    asset.worldbook = {
      entries: {
        '0': {
          uid: 0,
          key: [],
          keysecondary: [],
          comment: '[InitVar]',
          content: customInitVarYaml,
          constant: false,
          selective: false,
          selectiveLogic: 0,
          order: 1,
          position: 0,
          disable: true,
          excludeRecursion: true,
          preventRecursion: true,
          delayUntilRecursion: 0,
          depth: 4,
          role: 0,
          scanDepth: null,
        },
        '1': {
          uid: 1,
          key: [],
          keysecondary: [],
          comment: '[MVU] D1 变量更新规则',
          content: customD1Content,
          constant: true,
          selective: false,
          selectiveLogic: 0,
          order: 100,
          position: 4,
          disable: false,
          excludeRecursion: false,
          preventRecursion: false,
          delayUntilRecursion: 0,
          depth: 1,
          role: 0,
          scanDepth: null,
        },
      },
    };
    asset.card.data!.extensions!.regex_scripts = [
      {
        id: 'rx_strip_existing',
        scriptName: '[MVU] 去除变量更新标签',
        findRegex: '/<(?:UpdateVariable|StatusPlaceHolderImpl)[\\s\\S]*?(?:<\\/UpdateVariable>|\\/>)/gi',
        replaceString: '',
        trimStrings: [],
        placement: [2],
        disabled: false,
        markdownOnly: false,
        promptOnly: true,
        runOnEdit: true,
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
      },
      {
        id: 'rx_hide_existing',
        scriptName: '[MVU] 隐藏变量更新块',
        findRegex: '/<UpdateVariable>[\\s\\S]*?<\\/UpdateVariable>/gi',
        replaceString: '',
        trimStrings: [],
        placement: [2],
        disabled: false,
        markdownOnly: true,
        promptOnly: false,
        runOnEdit: true,
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
      },
      {
        id: 'rx_status_existing',
        scriptName: '[界面] 状态栏显示',
        findRegex: '/<StatusPlaceHolderImpl\\s*\\/>/gi',
        replaceString: '<div class="custom-hud">CUSTOM_STATUS_BAR_KEEP_ME</div>',
        trimStrings: [],
        placement: [2],
        disabled: false,
        markdownOnly: true,
        promptOnly: false,
        runOnEdit: true,
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
      },
    ];

    const ops = buildMvuZodScaffoldOps(asset, {
      cdnHost: 'gcore.jsdelivr.net',
      mvuCommitSha: 'abcdef1234567',
      zodCommitSha: '9876543210fed',
    });

    // ONLY the two existing MVU scripts are updated (no worldbook/regex overwrites or duplicates!)
    expect(ops).toHaveLength(2);
    expect(ops.every((o) => o.op.kind === 'card_script_update')).toBe(true);

    const applied = applyOpsToFresh('Alice.png', ops, asset.card, asset.worldbook);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const updatedAsset: BoundAssetState = {
      ...asset,
      card: applied.nextCard,
      worldbook: applied.nextWorldbook,
    };
    const resolved = resolveCardMvuState(updatedAsset);

    // 1. Loader script: enabled + URL updated + custom comment intact
    expect(resolved.loaderScript?.enabled).toBe(true);
    expect(resolved.loaderScript?.content).toContain(
      'https://gcore.jsdelivr.net/gh/MagicalAstrogy/MagVarUpdate@abcdef1234567/artifact/bundle.js',
    );
    expect(resolved.loaderScript?.content).toContain('// Custom loader note to keep');

    // 2. Schema script: URL updated + custom helper & init logic 100% intact
    expect(resolved.schemaScript?.content).toContain(
      'https://gcore.jsdelivr.net/gh/StageDog/tavern_resource@9876543210fed/dist/util/mvu_zod.js',
    );
    expect(resolved.schemaScript?.content).toContain("const CUSTOM_TAG = 'alchemist_v2';");
    expect(resolved.schemaScript?.content).toContain('console.info(CUSTOM_TAG);');
    expect(resolved.schemaScript?.content).toContain('registerMvuSchema(Schema);');

    // 3. [InitVar] keeps hand-tuned value 65 & comment (NOT reset to Schema default 0)
    expect(updatedAsset.worldbook?.entries['0'].content).toBe(customInitVarYaml);
    expect((resolved.initVar.data.角色 as Record<string, unknown>).好感度).toBe(65);

    // 4. D1 rule & existing status bar regex are 100% untouched
    expect(updatedAsset.worldbook?.entries['1'].content).toBe(customD1Content);
    const statusRx = updatedAsset.card.data!.extensions!.regex_scripts!.find(
      (r) => r.id === 'rx_status_existing',
    );
    expect(statusRx?.replaceString).toBe('<div class="custom-hud">CUSTOM_STATUS_BAR_KEEP_ME</div>');
  });

  it('preserves untouched Zod sibling expressions verbatim on local edit, guards discordant clamp/.min chains, and round-trips legal empty-string enum options', () => {
    const schemaSource = [
      "import { registerMvuSchema } from 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';",
      'export const Schema = z.object({',
      '  角色: z.object({',
      '    体力: z.coerce.number().min(10),',
      '    魔力: z.coerce.number().min(10).transform(v => _.clamp(v, 0, 100)).default(25),',
      '    意志: z.coerce.number().min(5, "至少5点").default(10),',
      '    称号: z.enum(["", "Workshop", "Library"]).default(""),',
      '    地点: z.string().default("Workshop"),',
      '  }).prefault({}),',
      '  属性: z.object({',
      '    等级: z.coerce.number().min(1),',
      '  }).prefault({}),',
      '});',
      '$(() => {',
      '  registerMvuSchema(Schema);',
      '});',
    ].join('\n');

    const parsed = parseMvuZodScript(schemaSource);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const charNode = parsed.root.children!.find((c) => c.key === '角色')!;
    const staminaNode = charNode.children!.find((c) => c.key === '体力')!;
    const manaNode = charNode.children!.find((c) => c.key === '魔力')!;
    const willNode = charNode.children!.find((c) => c.key === '意志')!;
    const titleNode = charNode.children!.find((c) => c.key === '称号')!;
    const placeNode = charNode.children!.find((c) => c.key === '地点')!;

    // Discordant `.min(10)` + `_.clamp(v, 0, 100)` and multi-arg `.min(5, "至少5点")` safely degrade to raw_expr
    expect(staminaNode.kind).toBe('number');
    expect(staminaNode.min).toBe(10);
    expect(manaNode.kind).toBe('raw_expr');
    expect(manaNode.rawExpr).toBe('z.coerce.number().min(10).transform(v => _.clamp(v, 0, 100)).default(25)');
    expect(willNode.kind).toBe('raw_expr');
    expect(willNode.rawExpr).toBe('z.coerce.number().min(5, "至少5点").default(10)');
    expect(titleNode.kind).toBe('enum');
    expect(titleNode.enumValues).toEqual(['', 'Workshop', 'Library']);
    expect(titleNode.defaultValue).toBe('');

    // Edit ONLY 地点.defaultValue from "Workshop" -> "Library"
    placeNode.defaultValue = 'Library';
    const emittedAfterLocalEdit = emitMvuZodScript(parsed, parsed.root);

    // Every untouched sibling node & subtree keeps its exact verbatim sourceExpr!
    expect(emittedAfterLocalEdit).toContain('体力: z.coerce.number().min(10),');
    expect(emittedAfterLocalEdit).toContain(
      '魔力: z.coerce.number().min(10).transform(v => _.clamp(v, 0, 100)).default(25),',
    );
    expect(emittedAfterLocalEdit).toContain('意志: z.coerce.number().min(5, "至少5点").default(10),');
    expect(emittedAfterLocalEdit).toContain('称号: z.enum(["", "Workshop", "Library"]).default(""),');
    expect(emittedAfterLocalEdit).toContain('地点: z.string().default("Library"),');
    expect(emittedAfterLocalEdit).toContain('等级: z.coerce.number().min(1),');

    // Now directly edit the enum node itself while retaining legal empty string `""`
    titleNode.enumValues = ['', 'Workshop', 'Library', 'Tower'];
    titleNode.defaultValue = '';
    const emittedAfterEnumEdit = emitMvuZodScript(parsed, parsed.root);
    expect(emittedAfterEnumEdit).toContain('称号: z.enum(["", "Workshop", "Library", "Tower"]).default(""),');

    const reparsed = parseMvuZodScript(emittedAfterEnumEdit);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    const reparsedTitle = reparsed.root.children!
      .find((c) => c.key === '角色')!
      .children!.find((c) => c.key === '称号')!;
    expect(reparsedTitle.kind).toBe('enum');
    expect(reparsedTitle.enumValues).toEqual(['', 'Workshop', 'Library', 'Tower']);
    expect(reparsedTitle.defaultValue).toBe('');
  });

  it('preserves multiline backtick template literals byte-for-byte without reindenting and degrades .min/.max+clamp, out-of-order, and duplicate modifiers strictly to raw_expr', () => {
    const multilineExpr = 'z.string().default(`line1\n    indented_line2\n        deep_line3`)';
    const sameRangeDualBoundExpr =
      'z.coerce.number().min(0).max(100).transform(v => _.clamp(v, 0, 100)).default(30)';
    const outOfOrderDefaultOptExpr = 'z.string().default("a").optional()';
    const outOfOrderOptMinExpr = 'z.number().optional().min(0)';
    const outOfOrderDefaultOrExpr = 'z.string().default("a").or(z.literal("x"))';
    const dupDefaultExpr = 'z.string().default("a").default("b")';
    const dupDescribeExpr = 'z.string().describe("first").describe("second")';
    const dupOptionalExpr = 'z.string().optional().optional()';

    const schemaSource = [
      "import { registerMvuSchema } from 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';",
      'export const Schema = z.object({',
      '  地点: z.string().default("Workshop"),',
      `  备注: ${multilineExpr},`,
      `  同范围双限制: ${sameRangeDualBoundExpr},`,
      `  乱序可选: ${outOfOrderDefaultOptExpr},`,
      `  乱序下限: ${outOfOrderOptMinExpr},`,
      `  乱序联合: ${outOfOrderDefaultOrExpr},`,
      `  重复默认: ${dupDefaultExpr},`,
      `  重复描述: ${dupDescribeExpr},`,
      `  重复可选: ${dupOptionalExpr},`,
      '  常规数值: z.coerce.number().min(1).default(5),',
      '  常规枚举: z.enum(["待机", "探索"]).default("待机"),',
      '});',
      '$(() => {',
      '  registerMvuSchema(Schema);',
      '});',
    ].join('\n');

    const parsed = parseMvuZodScript(schemaSource);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const findField = (k: string) => parsed.root.children!.find((c) => c.key === k)!;

    // 1. All non-1:1 chains safely degrade to raw_expr without disturbing structured siblings
    expect(findField('同范围双限制').kind).toBe('raw_expr');
    expect(findField('乱序可选').kind).toBe('raw_expr');
    expect(findField('乱序下限').kind).toBe('raw_expr');
    expect(findField('乱序联合').kind).toBe('raw_expr');
    expect(findField('重复默认').kind).toBe('raw_expr');
    expect(findField('重复描述').kind).toBe('raw_expr');
    expect(findField('重复可选').kind).toBe('raw_expr');

    // Sibling standard numeric/enum/string nodes remain structured & editable
    expect(findField('地点').kind).toBe('string');
    expect(findField('备注').kind).toBe('string');
    expect(findField('常规数值').kind).toBe('number');
    expect(findField('常规枚举').kind).toBe('enum');

    // 2. Edit ONLY 地点 ("Workshop" -> "Library") and emit
    findField('地点').defaultValue = 'Library';
    const emitted = emitMvuZodScript(parsed, parsed.root);

    expect(emitted).toContain('地点: z.string().default("Library"),');
    // Multiline backtick template literal whitespace/newlines are 100% byte-for-byte identical!
    expect(emitted).toContain(`备注: ${multilineExpr},`);
    // Same-range .min/.max + clamp and out-of-order chains are 100% verbatim!
    expect(emitted).toContain(`同范围双限制: ${sameRangeDualBoundExpr},`);
    expect(emitted).toContain(`乱序可选: ${outOfOrderDefaultOptExpr},`);
    expect(emitted).toContain(`乱序下限: ${outOfOrderOptMinExpr},`);
    expect(emitted).toContain(`乱序联合: ${outOfOrderDefaultOrExpr},`);
    expect(emitted).toContain(`重复默认: ${dupDefaultExpr},`);
    expect(emitted).toContain(`重复描述: ${dupDescribeExpr},`);
    expect(emitted).toContain(`重复可选: ${dupOptionalExpr},`);
  });

  it('blocks MvuStudioPane scaffold staging and direct apply while Schema editor has unsaved dirty drafts and re-enables them after revert or save', async () => {
    const initialSchemaCode = [
      "import { registerMvuSchema } from 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';",
      'export const Schema = z.object({',
      '  好感度: z.coerce.number().min(0).max(100).default(0),',
      '});',
      '$(() => {',
      '  registerMvuSchema(Schema);',
      '});',
    ].join('\n');

    const aliceCard: RawCharacterCard = {
      avatar: 'Alice.png',
      name: 'Alice',
      description: 'Alice is an apprentice alchemist.',
      first_mes: 'Welcome!',
      data: {
        name: 'Alice',
        description: 'Alice is an apprentice alchemist.',
        first_mes: 'Welcome!',
        alternate_greetings: [],
        extensions: {
          world: 'Alice_WB',
          regex_scripts: [],
          tavern_helper: {
            scripts: [
              {
                type: 'script',
                id: 'sc_loader',
                name: 'MVU',
                enabled: true,
                content: "import 'https://testingcf.jsdelivr.net/gh/MagicalAstrogy/MagVarUpdate/artifact/bundle.js';",
              },
              {
                type: 'script',
                id: 'sc_schema',
                name: '变量结构 (MVU_ZOD)',
                enabled: true,
                content: initialSchemaCode,
              },
            ],
            variables: {},
          },
        },
      },
    };

    const diskCards = new Map<string, RawCharacterCard>([['Alice.png', aliceCard]]);
    const diskWbs = new Map<string, RawWorldbookData>([['Alice_WB', { entries: {} }]]);
    const writeCalls: string[] = [];

    const files = new Map<string, string>();
    const storage: WorkbenchStorageProvider = {
      mode: 'server_files',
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
        return Array.from(files.keys());
      },
    };

    const mergeIntoObj = (target: Record<string, unknown>, patch: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(patch)) {
        if (v === DEFAULT_UNSET_SENTINEL) {
          delete target[k];
        } else if (
          v &&
          typeof v === 'object' &&
          !Array.isArray(v) &&
          target[k] &&
          typeof target[k] === 'object' &&
          !Array.isArray(target[k])
        ) {
          mergeIntoObj(target[k] as Record<string, unknown>, v as Record<string, unknown>);
        } else {
          target[k] = deepClone(v);
        }
      }
    };

    const context: SillyTavernContext = {
      characters: [{ avatar: 'Alice.png', name: 'Alice' }],
      constants: { unset: DEFAULT_UNSET_SENTINEL },
      getRequestHeaders: () => ({}),
      getWorldInfoNames: () => ['Alice_WB'],
      updateWorldInfoList: vi.fn(async () => undefined),
      saveWorldInfo: vi.fn(async (name: string, data: RawWorldbookData) => {
        writeCalls.push(`saveWorldInfo:${name}`);
        diskWbs.set(name, deepClone(data));
      }),
      getCharacters: vi.fn(async () => undefined),
      getOneCharacter: vi.fn(async () => undefined),
    };

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (url.includes('/api/characters/get')) {
        return new Response(JSON.stringify(deepClone(diskCards.get(String(body.avatar_url))!)), { status: 200 });
      }
      if (url.includes('/api/characters/merge-attributes')) {
        writeCalls.push(url);
        const avatar = String(body.avatar);
        const current = diskCards.get(avatar)!;
        const { avatar: _av, ...rest } = body;
        mergeIntoObj(current as Record<string, unknown>, rest);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes('/api/worldinfo/get')) {
        return new Response(JSON.stringify(deepClone(diskWbs.get(String(body.name))!)), { status: 200 });
      }
      if (url.includes('/api/settings/get')) {
        return new Response(JSON.stringify({ world_names: Array.from(diskWbs.keys()) }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const store = createWorkbenchStore({
      storageFactory: () => storage,
      hostAssetBridge: new HostAssetBridge({ getContext: () => context, fetchImpl }),
    });
    await store.initialize();
    await store.bindActiveThreadToExistingCard('Alice.png');

    const mountEl = document.createElement('div');
    document.body.appendChild(mountEl);
    const app = createApp(MvuStudioPane, { store });
    app.mount(mountEl);

    const flush = async () => {
      for (let i = 0; i < 4; i++) {
        await nextTick();
        await new Promise((r) => setTimeout(r, 10));
      }
    };
    await flush();

    const findBtn = (label: string) =>
      Array.from(mountEl.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label),
      ) as HTMLButtonElement | undefined;

    const stageBtn = findBtn('生成脚手架并推入暂存 Diff')!;
    const directBtn = findBtn('一键直写脚手架')!;
    expect(stageBtn.disabled).toBe(false);
    expect(directBtn.disabled).toBe(false);

    // 1. Modify variable default from 0 -> 65 in the Zod tree editor (unsaved dirty draft)
    const defaultInput = mountEl.querySelector('.st-cw-zod-node-controls input[type="number"]') as HTMLInputElement;
    expect(defaultInput).not.toBeNull();
    defaultInput.value = '65';
    defaultInput.dispatchEvent(new Event('input'));
    await flush();

    expect(store.assetEditorDraft.mvuSchemaDraft.draftCode).toContain('.default(65)');
    expect(stageBtn.disabled).toBe(true);
    expect(directBtn.disabled).toBe(true);
    expect(mountEl.textContent).toContain('下方 Schema 编辑器有未保存修改');

    // Switch CDN mirror while dirty, and attempt direct invocation bypassing disabled attribute
    store.updateMvuCdnPreference({ cdnHost: 'gcore.jsdelivr.net' });
    await flush();
    stageBtn.disabled = false;
    stageBtn.click();
    directBtn.disabled = false;
    directBtn.click();
    await flush();

    // Entry guard must prevent clobbering the 65 draft, staging diffs, or writing disk!
    expect(writeCalls).toHaveLength(0);
    expect(store.stagingDiffItems.value).toHaveLength(0);
    expect(store.assetEditorDraft.mvuSchemaDraft.draftCode).toContain('.default(65)');

    // 2. Click 「还原草稿」 -> draft resets to 0 and scaffold buttons re-enable
    const revertBtn = findBtn('还原草稿')!;
    revertBtn.click();
    await flush();
    expect(store.assetEditorDraft.mvuSchemaDraft.draftCode).toContain('.default(0)');
    expect(stageBtn.disabled).toBe(false);
    expect(directBtn.disabled).toBe(false);

    // 3. Edit default again to 65 -> buttons disable -> click 「保存 Schema 修改」 -> saves 65 & re-enables scaffold buttons
    const defaultInput2 = mountEl.querySelector('.st-cw-zod-node-controls input[type="number"]') as HTMLInputElement;
    defaultInput2.value = '65';
    defaultInput2.dispatchEvent(new Event('input'));
    await flush();
    expect(stageBtn.disabled).toBe(true);
    expect(directBtn.disabled).toBe(true);

    const saveBtn = findBtn('保存 Schema 修改')!;
    expect(saveBtn.disabled).toBe(false);
    saveBtn.click();
    await flush();

    expect(writeCalls.length).toBeGreaterThan(0);
    expect(store.assetEditorDraft.mvuSchemaDraft.draftCode).toContain('.default(65)');
    expect(store.assetEditorDraft.mvuSchemaDraft.initialCode).toContain('.default(65)');
    expect(stageBtn.disabled).toBe(false);
    expect(directBtn.disabled).toBe(false);

    app.unmount();
    mountEl.remove();
    await store.dispose();
  });
});
