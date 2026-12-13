import type {
  BoundAssetState,
  MvuCdnPreference,
  NormalizedCardScript,
  RawCharacterCard,
  RawWorldbookEntry,
  RegexScriptData,
  StagingDiffItem,
} from '@/types';
import {
  getCardScopedRegexes,
  getSortedWorldbookEntries,
} from './cardCatalogBuilder';
import { normalizeCardScriptsReadOnly } from './cardScriptsNormalizer';
import { deepClone } from './diffEngine';
import { generateSafeId } from './fingerprint';
import {
  findInitVarWorldbookEntry,
  parseCardInitVar,
  serializeInitVarYaml,
  type ParsedInitVarResult,
} from './initVarParser';
import {
  collectSchemaPathIndex,
  deriveDefaultDataFromZodTree,
  emitZodFieldExpression,
  parseMvuZodScript,
  type ParsedMvuZodScript,
  type ZodFieldNode,
} from './mvuZodParser';
import {
  REGEX_PLACEMENT,
  WORLDBOOK_POSITION,
  WORLDBOOK_ROLE,
} from './worldbookDefaults';

export const DEFAULT_MVU_CDN_HOST = 'testingcf.jsdelivr.net';

export const MVU_CDN_PRESETS = [
  'testingcf.jsdelivr.net',
  'gcore.jsdelivr.net',
  'cdn.jsdelivr.net',
] as const;

export const MAG_VAR_UPDATE_REPO = 'MagicalAstrogy/MagVarUpdate';
export const TAVERN_RESOURCE_REPO = 'StageDog/tavern_resource';

export interface MvuRemoteUrlOptions {
  cdnHost?: string;
  customPrefix?: string;
  /** Optional commit SHA for MagVarUpdate (omitted = floating latest) */
  mvuCommitSha?: string;
  /** Optional commit SHA for tavern_resource (omitted = floating latest) */
  zodCommitSha?: string;
}

export interface MvuRemoteUrls {
  mvuBundleUrl: string;
  mvuZodUtilUrl: string;
  pinned: boolean;
}

export interface FetchedCommitShasResult {
  ok: true;
  mvuCommitSha: string;
  zodCommitSha: string;
  fetchedAt: number;
}

export interface FailedCommitShasResult {
  ok: false;
  error: string;
}

export interface ResolvedCardMvuState {
  mode: 'mvu_zod' | 'legacy_initvar' | 'modern_initvar_only' | 'none';
  loaderScript: NormalizedCardScript | null;
  schemaScript: NormalizedCardScript | null;
  parsedSchema: ParsedMvuZodScript | null;
  schemaParseError?: string;
  initVar: ParsedInitVarResult;
  /** Active Zod tree (authoritative from MVU_ZOD script, or inferred read-only from [InitVar]) */
  activeTree: ZodFieldNode | null;
}

export interface MvuScaffoldOptions extends MvuRemoteUrlOptions {
  /** Optional custom Zod root tree (defaults to starter template or migrated legacy tree) */
  schemaRoot?: ZodFieldNode;
  /** Include card-scoped status bar display & tag-stripping regexes (defaults to true) */
  includeRegexes?: boolean;
  /** Include primary worldbook [InitVar], current state, update rules and output format (defaults to true when primary WB is loaded) */
  includeWorldbookEntries?: boolean;
  /**
   * Explicitly converts a legacy JSON `[InitVar]` entry into clean YAML (used ONLY by
   * `buildLegacyInitVarMigrationOps` on `legacy_json` cards without a modern Schema script).
   * Regular scaffold runs NEVER overwrite existing `[InitVar]`, `D1`, or card regexes.
   */
  migrateLegacyInitVar?: boolean;
  /** Initial variable data preserved verbatim during explicit legacy `[InitVar]` migration */
  legacyInitVarData?: Record<string, unknown>;
}

const MVU_BUNDLE_URL_RE =
  /https?:\/\/[^'"`\s()]+?\/(?:MagicalAstrogy\/)?MagVarUpdate(?:@[A-Za-z0-9._-]+)?\/artifact\/bundle\.js/gi;
const MVU_ZOD_UTIL_URL_RE =
  /https?:\/\/[^'"`\s()]+?\/(?:StageDog\/)?tavern_resource(?:@[A-Za-z0-9._-]+)?\/dist\/util\/mvu_zod\.js/gi;

/**
 * Performs surgical in-place replacement of official `MagVarUpdate` / `mvu_zod.js` remote
 * ESM import URLs while keeping 100% of custom Schema expressions, helpers, comments,
 * and `$(() => { ... })` initialization logic untouched (§2.1 item 1).
 */
export function replaceMvuRemoteImportUrls(content: string, urls: MvuRemoteUrls): string {
  return content
    .replace(MVU_BUNDLE_URL_RE, urls.mvuBundleUrl)
    .replace(MVU_ZOD_UTIL_URL_RE, urls.mvuZodUtilUrl);
}

function normalizeCdnHost(cdnHost?: string): string {
  const trimmed = (cdnHost ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return trimmed || DEFAULT_MVU_CDN_HOST;
}

function normalizeCustomPrefix(customPrefix?: string): string {
  const trimmed = (customPrefix ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function sanitizeCommitSha(sha?: string): string {
  const trimmed = (sha ?? '').trim();
  return /^[0-9a-f]{7,40}$/i.test(trimmed) ? trimmed : '';
}

/**
 * Builds official remote ESM import URLs for `MagVarUpdate` and `mvu_zod.js`.
 * Defaults to floating latest (`gh/owner/repo/...`), with optional `@<sha>` pinning.
 * Zero third-party bundle code is embedded in this repository.
 */
export function buildMvuRemoteUrls(options: MvuRemoteUrlOptions = {}): MvuRemoteUrls {
  const mvuSha = sanitizeCommitSha(options.mvuCommitSha);
  const zodSha = sanitizeCommitSha(options.zodCommitSha);
  const customPrefix = normalizeCustomPrefix(options.customPrefix);
  const host = normalizeCdnHost(options.cdnHost);
  const basePrefix = customPrefix || `https://${host}/gh`;

  const mvuRef = mvuSha ? `@${mvuSha}` : '';
  const zodRef = zodSha ? `@${zodSha}` : '';

  return {
    mvuBundleUrl: `${basePrefix}/${MAG_VAR_UPDATE_REPO}${mvuRef}/artifact/bundle.js`,
    mvuZodUtilUrl: `${basePrefix}/${TAVERN_RESOURCE_REPO}${zodRef}/dist/util/mvu_zod.js`,
    pinned: Boolean(mvuSha || zodSha),
  };
}

/**
 * Queries GitHub public commits API on demand to resolve the current latest commit SHAs
 * for `MagVarUpdate` and `tavern_resource` so users can optionally lock `@<sha>`.
 * Fails gracefully without ever blocking the floating remote-ESM workflow.
 */
export async function fetchLatestMvuCommitShas(
  fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<FetchedCommitShasResult | FailedCommitShasResult> {
  const fetchRepoSha = async (repo: string): Promise<string> => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
    try {
      const resp = await fetchImpl(`https://api.github.com/repos/${repo}/commits?per_page=1`, {
        method: 'GET',
        headers: { Accept: 'application/vnd.github+json' },
        signal: controller?.signal,
      });
      if (!resp.ok) {
        throw new Error(`GitHub API ${repo} 返回 HTTP ${resp.status}`);
      }
      const list = (await resp.json()) as Array<{ sha?: unknown }>;
      const sha = Array.isArray(list) && typeof list[0]?.sha === 'string' ? list[0].sha.trim() : '';
      if (!/^[0-9a-f]{7,40}$/i.test(sha)) {
        throw new Error(`GitHub API ${repo} 未返回有效 Commit SHA`);
      }
      return sha;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  };

  try {
    const [mvuCommitSha, zodCommitSha] = await Promise.all([
      fetchRepoSha(MAG_VAR_UPDATE_REPO),
      fetchRepoSha(TAVERN_RESOURCE_REPO),
    ]);
    return {
      ok: true,
      mvuCommitSha,
      zodCommitSha,
      fetchedAt: Date.now(),
    };
  } catch (err) {
    return {
      ok: false,
      error: `查询远端最新 Commit SHA 失败（已回退为浮动最新导入路径）：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function createStarterMvuZodTree(): ZodFieldNode {
  return {
    id: generateSafeId('zn'),
    key: 'Schema',
    kind: 'object',
    children: [
      {
        id: generateSafeId('zn'),
        key: '世界',
        kind: 'object',
        defaultMode: 'prefault',
        defaultValue: {},
        description: '当前时间与场景环境状态',
        children: [
          {
            id: generateSafeId('zn'),
            key: '时间',
            kind: 'string',
            defaultMode: 'prefault',
            defaultValue: '第一天 清晨',
            description: '当前故事时间',
          },
          {
            id: generateSafeId('zn'),
            key: '地点',
            kind: 'string',
            defaultMode: 'prefault',
            defaultValue: '初始场景',
            description: '当前所处位置',
          },
        ],
      },
      {
        id: generateSafeId('zn'),
        key: '角色',
        kind: 'object',
        defaultMode: 'prefault',
        defaultValue: {},
        description: '核心角色数值与情绪状态',
        children: [
          {
            id: generateSafeId('zn'),
            key: '好感度',
            kind: 'number',
            coerce: true,
            min: 0,
            max: 100,
            clamp: true,
            defaultMode: 'prefault',
            defaultValue: 20,
            description: '对用户的好感程度（0-100）',
          },
          {
            id: generateSafeId('zn'),
            key: '心情',
            kind: 'enum',
            enumValues: ['平静', '开心', '害羞', '警惕', '低落'],
            defaultMode: 'prefault',
            defaultValue: '平静',
            description: '当前情绪状态',
          },
          {
            id: generateSafeId('zn'),
            key: '状态标记',
            kind: 'record',
            recordKeyExpr: 'z.string()',
            valueNode: {
              id: generateSafeId('zn'),
              key: '*',
              kind: 'boolean',
              coerce: false,
              defaultMode: 'prefault',
              defaultValue: false,
            },
            defaultMode: 'prefault',
            defaultValue: {},
            description: '动态剧情开关标记',
          },
        ],
      },
    ],
  };
}

export function generateMvuLoaderScriptContent(urls: MvuRemoteUrls): string {
  return [
    '// MVU (MagVarUpdate) 远端 ESM 加载器 — 由 ST-Card-Workbench 脚手架生成',
    `import '${urls.mvuBundleUrl}';`,
  ].join('\n');
}

export function generateMvuSchemaScriptContent(
  root: ZodFieldNode,
  urls: MvuRemoteUrls,
): string {
  const schemaExpr = emitZodFieldExpression(root, 0);
  return [
    '// MVU_ZOD 变量结构单一真相源 — 由 ST-Card-Workbench 脚手架生成',
    `import { registerMvuSchema } from '${urls.mvuZodUtilUrl}';`,
    '',
    `export const Schema = ${schemaExpr};`,
    '',
    '$(() => {',
    '  registerMvuSchema(Schema);',
    '});',
  ].join('\n');
}

function fieldType(node: ZodFieldNode): string {
  if (node.kind === 'object') return '{ ' + (node.children ?? []).filter(n => !n.key.startsWith('_'))
    .map(n => JSON.stringify(n.key) + ': ' + fieldType(n)).join('; ') + ' }';
  if (node.kind === 'record') return '{ [键名: string]: ' + (node.valueNode ? fieldType(node.valueNode) : 'unknown') + ' }';
  if (node.kind === 'array') return 'Array<' + (node.itemNode ? fieldType(node.itemNode) : 'unknown') + '>';
  if (node.kind === 'enum') return node.enumValues?.map(v => JSON.stringify(v)).join(' | ') || 'string';
  return node.kind === 'raw_expr' ? '按 Schema' : node.kind;
}

function updateRules(root: ZodFieldNode): string {
  const lines = ['---', '变量更新规则:'];
  function walk(node: ZodFieldNode, indent: string) {
    for (const field of node.children ?? []) {
      if (field.key.startsWith('_')) continue;
      if (field.kind === 'object') {
        const writableChildren = (field.children ?? []).filter(n => !n.key.startsWith('_'));
        if (!writableChildren.length) continue;
        lines.push(indent + JSON.stringify(field.key) + ':');
        walk(field, indent + '  ');
        continue;
      }
      lines.push(indent + JSON.stringify(field.key) + ':');
      if (field.kind !== 'string') lines.push(indent + '  type: ' + JSON.stringify(fieldType(field)));
      if (field.min !== undefined || field.max !== undefined) {
        lines.push(indent + '  range: ' + (field.min ?? '-∞') + '~' + (field.max ?? '+∞'));
      }
      lines.push(indent + '  check:', indent + '    - ' +
        JSON.stringify((field.description ? field.description + '。' : '') + '仅在本轮发生相关变化时更新，保持与剧情一致。'));
    }
  }
  walk(root, '  ');
  if (lines.length === 2) lines.push('  说明: 依据 Schema 更新可写字段，保留只读字段。');
  return lines.join('\n');
}

const STATE_LIST = [
  '<status_current_variable>',
  '{{format_message_variable::stat_data}}',
  '</status_current_variable>',
  '// Readonly reference state; do NOT output or repeat <status_current_variable> in your reply.',
].join('\n');

const OUTPUT_FORMAT = [
  '---', '变量输出格式:', '  rule:',
  '    - 在回复末尾同时输出分析与更新指令。JSONPatch 必须是合法 JSON 数组，无变化时输出 []。',
  '    - 使用 / 分隔的 JSON Pointer 路径，从 stat_data 内部开始。不得修改下划线开头的只读字段。',
  '    - replace 覆盖已有值、delta 增减数值、insert 新增键或向数组 /- 追加，均使用 path 和 value。',
  '    - remove 使用 path 删除已有项，move 使用 from 和 to 移动已有值。',
  '  format: |-', '    <UpdateVariable>', '    <Analysis>简述经过的时间与本轮事件对各变量的影响。</Analysis>',
  '    <JSONPatch>', '    []', '    </JSONPatch>', '    </UpdateVariable>',
].join('\n');

export function generateStatusBarRegexReplace(root: ZodFieldNode): string {
  const leafFields = collectSchemaPathIndex(root)
    .filter((p) => p.kind !== 'object' && p.kind !== 'record' && p.kind !== 'array')
    .slice(0, 6);

  const itemsHtml =
    leafFields.length > 0
      ? leafFields
          .map((f) => {
            const label = f.path.split('.').pop() || f.path;
            return `    <div class="cw-sb-item"><span class="cw-sb-label">${label}</span><span class="cw-sb-val">{{get_message_variable::stat_data.${f.path}}}</span></div>`;
          })
          .join('\n')
      : '    <div class="cw-sb-item"><span class="cw-sb-label">状态</span><span class="cw-sb-val">{{format_message_variable::stat_data}}</span></div>';

  return [
    '<div class="cw-status-bar" style="border:1px solid rgba(109,139,255,0.35);border-radius:10px;padding:10px 12px;margin:8px 0;background:rgba(20,25,37,0.88);color:#eef2f9;font-size:13px;">',
    '  <div style="font-weight:700;margin-bottom:6px;color:#819bff;">📊 当前状态栏</div>',
    '  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px;">',
    itemsHtml,
    '  </div>',
    '</div>',
  ].join('\n');
}

// --- Detection Helpers for Existing MVU Components ---

export function findMvuLoaderScript(card: RawCharacterCard): NormalizedCardScript | null {
  const { scripts } = normalizeCardScriptsReadOnly(card);
  return (
    scripts.find(
      (s) =>
        /MagVarUpdate/i.test(s.content) ||
        /^mvu(?:\s*加载器)?$/i.test(s.name.trim()),
    ) ?? null
  );
}

export function findMvuSchemaScript(card: RawCharacterCard): NormalizedCardScript | null {
  const { scripts } = normalizeCardScriptsReadOnly(card);
  return (
    scripts.find(
      (s) =>
        /\bregisterMvuSchema\s*\(/.test(s.content) ||
        /\b(?:export\s+)?const\s+Schema\s*=\s*z\./.test(s.content),
    ) ?? null
  );
}

export function findD1UpdateRuleEntry(
  asset: BoundAssetState,
): RawWorldbookEntry | null {
  const entries = getSortedWorldbookEntries(asset);
  return (
    entries.find(
      (e) =>
        /\bD1\b.*(?:变量|UpdateVariable)/i.test(e.comment ?? '') ||
        (/<UpdateVariable>/i.test(e.content ?? '') &&
          /format_message_variable::stat_data|\b_\.(?:set|add|assign|remove)\s*\(/i.test(e.content ?? '')),
    ) ?? null
  );
}

function findExistingRegexByRole(
  regexes: readonly RegexScriptData[],
  role: 'strip_prompt' | 'hide_update_display' | 'status_bar',
): RegexScriptData | null {
  if (role === 'strip_prompt') {
    return (
      regexes.find(
        (r) =>
          r.promptOnly &&
          !r.markdownOnly &&
          /UpdateVariable/i.test(r.findRegex) &&
          /StatusPlaceHolderImpl/i.test(r.findRegex),
      ) ??
      regexes.find((r) => r.scriptName.includes('去除变量更新标签') && r.promptOnly) ??
      null
    );
  }
  if (role === 'hide_update_display') {
    return (
      regexes.find(
        (r) =>
          r.markdownOnly &&
          !r.promptOnly &&
          /UpdateVariable/i.test(r.findRegex) &&
          !/StatusPlaceHolderImpl/i.test(r.findRegex),
      ) ??
      regexes.find((r) => r.scriptName.includes('隐藏变量更新块') && r.markdownOnly) ??
      null
    );
  }
  return (
    regexes.find(
      (r) =>
        r.markdownOnly &&
        !r.promptOnly &&
        /StatusPlaceHolderImpl/i.test(r.findRegex),
    ) ??
    regexes.find((r) => r.scriptName.includes('[界面]') && r.scriptName.includes('状态栏')) ??
    null
  );
}

/**
 * Resolves the active MVU state for a bound card:
 * - Prefers an explicit `MVU_ZOD` schema script (`export const Schema = ...`) as single source of truth.
 * - Falls back read-only to modern or legacy `[InitVar]` worldbook entry so path auditing,
 *   resident catalog summary, and sandbox Mock controls work on legacy cards too.
 */
export function resolveCardMvuState(
  asset: BoundAssetState | null | undefined,
): ResolvedCardMvuState {
  if (!asset) {
    return {
      mode: 'none',
      loaderScript: null,
      schemaScript: null,
      parsedSchema: null,
      initVar: {
        found: false,
        format: 'none',
        data: {},
        descriptions: {},
        inferredTree: null,
      },
      activeTree: null,
    };
  }

  const loaderScript = findMvuLoaderScript(asset.card);
  const schemaScript = findMvuSchemaScript(asset.card);
  const initVar = parseCardInitVar(asset);

  if (schemaScript) {
    const parsed = parseMvuZodScript(schemaScript.content);
    if (parsed.ok) {
      return {
        mode: 'mvu_zod',
        loaderScript,
        schemaScript,
        parsedSchema: parsed,
        initVar,
        activeTree: parsed.root,
      };
    }
    return {
      mode: 'mvu_zod',
      loaderScript,
      schemaScript,
      parsedSchema: null,
      schemaParseError: parsed.error,
      initVar,
      activeTree: initVar.inferredTree,
    };
  }

  if (initVar.found) {
    return {
      mode: initVar.format === 'legacy_json' ? 'legacy_initvar' : 'modern_initvar_only',
      loaderScript,
      schemaScript: null,
      parsedSchema: null,
      initVar,
      activeTree: initVar.inferredTree,
    };
  }

  return {
    mode: 'none',
    loaderScript,
    schemaScript: null,
    parsedSchema: null,
    initVar,
    activeTree: null,
  };
}

/**
 * Builds an idempotent set of `StagingDiffItem` proposals for the full modern `MVU_ZOD` kit:
 * 1. `MVU` remote-ESM loader script
 * 2. `变量结构` (`registerMvuSchema(Schema)`) script
 * 3. Primary worldbook `[InitVar]` YAML entry (`disable: true`)
 * 4. State list, update rules and JSONPatch output entries at depth 0 (preserve legacy D1)
 * 5. Card-scoped regexes: prompt-only strip, display hide `<UpdateVariable>`, `[界面] 状态栏显示`
 *
 * Existing MVU loader/Schema scripts receive surgical URL-only updates (preserving all custom code);
 * existing `[InitVar]` (unless explicit legacy JSON migration), `D1`, and card regexes are preserved untouched.
 */
export function buildMvuZodScaffoldOps(
  asset: BoundAssetState,
  options: MvuScaffoldOptions = {},
): StagingDiffItem[] {
  const now = Date.now();
  const urls = buildMvuRemoteUrls(options);
  const root = options.schemaRoot ?? resolveCardMvuState(asset).activeTree ?? createStarterMvuZodTree();
  const items: StagingDiffItem[] = [];

  const pushItem = (op: StagingDiffItem['op'], summary: string) => {
    items.push({
      id: generateSafeId('mvu'),
      op,
      targetAvatar: asset.avatar,
      summary,
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    });
  };

  // 1. MVU Loader Script: surgical URL-only replacement when existing; create when missing
  const existingLoader = findMvuLoaderScript(asset.card);
  if (existingLoader) {
    const nextLoaderContent = replaceMvuRemoteImportUrls(existingLoader.content, urls);
    const contentChanged = nextLoaderContent !== existingLoader.content;
    const needsEnable = !existingLoader.enabled;
    if (contentChanged || needsEnable) {
      const patch: { enabled?: boolean; content?: string } = {};
      const expectedBefore: { enabled?: boolean; content?: string } = {};
      if (needsEnable) {
        patch.enabled = true;
        expectedBefore.enabled = existingLoader.enabled;
      }
      if (contentChanged) {
        patch.content = nextLoaderContent;
        expectedBefore.content = existingLoader.content;
      }
      pushItem(
        {
          kind: 'card_script_update',
          id: existingLoader.id,
          patch,
          expectedBefore,
        },
        `更新 MVU 远端加载脚本导入地址「${existingLoader.name}」${urls.pinned ? '（SHA 锁定）' : '（浮动最新）'}`,
      );
    }
  } else {
    pushItem(
      {
        kind: 'card_script_add',
        script: {
          name: 'MVU',
          enabled: true,
          info: 'Official MagVarUpdate remote ESM loader (MVU_ZOD)',
          content: generateMvuLoaderScriptContent(urls),
        },
      },
      `新增 MVU 远端加载脚本${urls.pinned ? '（SHA 锁定）' : '（浮动最新）'}`,
    );
  }

  // 2. Zod Schema Registration Script: surgical URL-only replacement when existing; create when missing
  const existingSchema = findMvuSchemaScript(asset.card);
  if (existingSchema) {
    if (existingSchema.id !== existingLoader?.id) {
      const nextSchemaContent = replaceMvuRemoteImportUrls(existingSchema.content, urls);
      const contentChanged = nextSchemaContent !== existingSchema.content;
      const needsEnable = !existingSchema.enabled;
      if (contentChanged || needsEnable) {
        const patch: { enabled?: boolean; content?: string } = {};
        const expectedBefore: { enabled?: boolean; content?: string } = {};
        if (needsEnable) {
          patch.enabled = true;
          expectedBefore.enabled = existingSchema.enabled;
        }
        if (contentChanged) {
          patch.content = nextSchemaContent;
          expectedBefore.content = existingSchema.content;
        }
        pushItem(
          {
            kind: 'card_script_update',
            id: existingSchema.id,
            patch,
            expectedBefore,
          },
          `更新 MVU_ZOD 变量结构脚本导入地址「${existingSchema.name}」`,
        );
      }
    }
  } else {
    pushItem(
      {
        kind: 'card_script_add',
        script: {
          name: '变量结构 (MVU_ZOD)',
          enabled: true,
          info: 'MVU_ZOD Schema single source of truth',
          content: generateMvuSchemaScriptContent(root, urls),
        },
      },
      '新增 MVU_ZOD 变量结构脚本 (registerMvuSchema)',
    );
  }

  // 3 & 4. Primary Worldbook Entries ([InitVar] + three modern responsibilities):
  // Existing entries are protected untouched (except explicit legacy JSON [InitVar] migration)
  if (
    options.includeWorldbookEntries !== false &&
    asset.primaryWorldbookStatus === 'loaded' &&
    asset.worldbook
  ) {
    const existingInit = findInitVarWorldbookEntry(asset);
    if (existingInit) {
      if (options.migrateLegacyInitVar) {
        const initData =
          options.legacyInitVarData ?? (deriveDefaultDataFromZodTree(root) as Record<string, unknown>);
        const initYaml = serializeInitVarYaml(initData);
        if (existingInit.content !== initYaml || !existingInit.disable) {
          pushItem(
            {
              kind: 'worldbook_update',
              worldbookName: asset.primaryWorldbookName,
              uid: existingInit.uid,
              fields: {
                disable: true,
                constant: false,
                content: initYaml,
              },
              expectedBefore: {
                disable: existingInit.disable,
                constant: existingInit.constant,
                content: existingInit.content,
              },
            },
            `迁移旧版 [InitVar] 条目为现代 YAML (uid=${existingInit.uid})`,
          );
        }
      }
    } else {
      const defaultData = deriveDefaultDataFromZodTree(root) as Record<string, unknown>;
      const initYaml = serializeInitVarYaml(defaultData);
      pushItem(
        {
          kind: 'worldbook_add',
          worldbookName: asset.primaryWorldbookName,
          fields: {
            comment: '[InitVar]变量初始化',
            excludeRecursion: true, preventRecursion: true,
            constant: false,
            disable: true,
            key: [],
            position: WORLDBOOK_POSITION.BEFORE_CHAR,
            order: 1,
            content: initYaml,
          },
        },
        '新增主世界书 [InitVar] 初始值条目（YAML，默认禁用发送）',
      );
    }

    if (!findD1UpdateRuleEntry(asset)) {
      const entries = getSortedWorldbookEntries(asset);
      const roles = [
        { comment: '变量状态列表', order: 100, content: STATE_LIST,
          exists: entries.some(e => /变量状态列表/.test(e.comment) || /<status_current_variables?>/i.test(e.content)) },
        { comment: '[mvu_update]变量更新规则', order: 110, content: updateRules(root),
          exists: entries.some(e => /变量更新规则/.test(e.comment) || /变量更新规则[:：]/.test(e.content)) },
        { comment: '[mvu_update]变量输出格式', order: 120, content: OUTPUT_FORMAT,
          exists: entries.some(e => /变量输出格式/.test(e.comment) || /<JSONPatch>/i.test(e.content)) },
      ];
      for (const { comment, order, content, exists } of roles) {
        if (exists) continue;
        pushItem({
          kind: 'worldbook_add', worldbookName: asset.primaryWorldbookName,
          fields: { comment, order, content, constant: true, disable: false, key: [],
            position: WORLDBOOK_POSITION.AT_DEPTH, depth: 0, role: WORLDBOOK_ROLE.SYSTEM,
            excludeRecursion: true, preventRecursion: true },
        }, '新增主世界书 ' + comment);
      }
    }
  }

  // 5. Card-Scoped Regexes: create missing responsibilities only; never overwrite existing user regexes
  if (options.includeRegexes !== false) {
    const regexes = getCardScopedRegexes(asset.card);

    // 5a. Prompt-only strip <UpdateVariable> and <StatusPlaceHolderImpl/>
    const existingStrip = findExistingRegexByRole(regexes, 'strip_prompt');
    if (!existingStrip) {
      pushItem(
        {
          kind: 'regex_add',
          script: {
            scriptName: '[MVU] 去除变量更新标签与占位符 (不发给AI)',
            findRegex: '/<UpdateVariable\\b[^>]*>[\\s\\S]*?(?:<\\/UpdateVariable>|$)|<StatusPlaceHolderImpl\\s*\\/>/gi',
            replaceString: '',
            placement: [REGEX_PLACEMENT.USER_INPUT, REGEX_PLACEMENT.AI_OUTPUT],
            disabled: false,
            markdownOnly: false,
            promptOnly: true,
            runOnEdit: true,
          },
        },
        '新增卡级正则：剥离 <UpdateVariable> 与占位符（仅提示词）',
      );
    }

    // 5b. Display-only hide <UpdateVariable>
    const existingHide = findExistingRegexByRole(regexes, 'hide_update_display');
    if (!existingHide) {
      pushItem(
        {
          kind: 'regex_add',
          script: {
            scriptName: '[MVU] 隐藏变量更新块 (显示层)',
            findRegex: '/<UpdateVariable\\b[^>]*>[\\s\\S]*?(?:<\\/UpdateVariable>|$)/gi',
            replaceString: '',
            placement: [REGEX_PLACEMENT.USER_INPUT, REGEX_PLACEMENT.AI_OUTPUT],
            disabled: false,
            markdownOnly: true,
            promptOnly: false,
            runOnEdit: true,
          },
        },
        '新增卡级正则：隐藏 <UpdateVariable>（仅显示层）',
      );
    }

    // 5c. Display-only Status Bar replacement
    const existingStatusBar = findExistingRegexByRole(regexes, 'status_bar');
    if (!existingStatusBar) {
      const statusReplace = generateStatusBarRegexReplace(root);
      pushItem(
        {
          kind: 'regex_add',
          script: {
            scriptName: '[界面] 状态栏显示',
            findRegex: '/<StatusPlaceHolderImpl\\s*\\/>/gi',
            replaceString: statusReplace,
            placement: [REGEX_PLACEMENT.AI_OUTPUT],
            disabled: false,
            markdownOnly: true,
            promptOnly: false,
            runOnEdit: true,
          },
        },
        '新增卡级正则：[界面] 状态栏显示 (<StatusPlaceHolderImpl/>)',
      );
    }
  }

  return items;
}

/**
 * Generates a single-click migration proposal converting a legacy `[InitVar]` card
 * (`[value, "desc"]` 2-tuples / `$meta`) into a modern `MVU_ZOD` setup while preserving
 * all existing variable paths and default values.
 */
export function buildLegacyInitVarMigrationOps(
  asset: BoundAssetState,
  cdnPref?: MvuCdnPreference,
  shaOptions?: { mvuCommitSha?: string; zodCommitSha?: string },
): { ok: true; items: StagingDiffItem[]; migratedFieldCount: number } | { ok: false; error: string } {
  const initVar = parseCardInitVar(asset);
  if (!initVar.found || !initVar.inferredTree) {
    return {
      ok: false,
      error: initVar.parseError || '未在主世界书中检测到可迁移的 [InitVar] 条目',
    };
  }

  const hasModernSchema = findMvuSchemaScript(asset.card) !== null;
  const shouldConvertLegacyInitVar = initVar.format === 'legacy_json' && !hasModernSchema;

  const paths = collectSchemaPathIndex(initVar.inferredTree);
  const items = buildMvuZodScaffoldOps(asset, {
    cdnHost: cdnPref?.cdnHost,
    customPrefix: cdnPref?.customPrefix,
    mvuCommitSha: shaOptions?.mvuCommitSha,
    zodCommitSha: shaOptions?.zodCommitSha,
    schemaRoot: deepClone(initVar.inferredTree),
    includeRegexes: true,
    includeWorldbookEntries: true,
    migrateLegacyInitVar: shouldConvertLegacyInitVar,
    legacyInitVarData: shouldConvertLegacyInitVar ? deepClone(initVar.data) : undefined,
  });

  return {
    ok: true,
    items,
    migratedFieldCount: paths.length,
  };
}

/**
 * Builds an idempotent Staging Diff op to sync `[InitVar]` YAML from the current Zod tree.
 */
export function buildSyncInitVarFromSchemaOp(
  asset: BoundAssetState,
  root: ZodFieldNode,
): StagingDiffItem | null {
  if (asset.primaryWorldbookStatus !== 'loaded' || !asset.worldbook) {
    return null;
  }

  const defaultData = deriveDefaultDataFromZodTree(root) as Record<string, unknown>;
  const existingInit = findInitVarWorldbookEntry(asset);

  // Merge existing modern values with missing defaults so user-tuned initial values are preserved
  const existingParsed = existingInit ? parseCardInitVar(asset) : null;
  const merged = deepMergeDefaults(
    existingParsed && existingParsed.format !== 'legacy_json' ? existingParsed.data : {},
    defaultData,
  );
  const nextYaml = serializeInitVarYaml(merged);
  const now = Date.now();

  if (existingInit) {
    return {
      id: generateSafeId('mvu'),
      targetAvatar: asset.avatar,
      op: {
        kind: 'worldbook_update',
        worldbookName: asset.primaryWorldbookName,
        uid: existingInit.uid,
        fields: {
          disable: true,
          content: nextYaml,
        },
        expectedBefore: {
          disable: existingInit.disable,
          content: existingInit.content,
        },
      },
      summary: `按 Schema 默认值同步补全 [InitVar] (uid=${existingInit.uid})`,
      selected: true,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
  }

  return {
    id: generateSafeId('mvu'),
    targetAvatar: asset.avatar,
    op: {
      kind: 'worldbook_add',
      worldbookName: asset.primaryWorldbookName,
      fields: {
        comment: '[InitVar]变量初始化',
        excludeRecursion: true, preventRecursion: true,
        constant: false,
        disable: true,
        key: [],
        position: WORLDBOOK_POSITION.BEFORE_CHAR,
        order: 1,
        content: nextYaml,
      },
    },
    summary: '按 Schema 默认值新建 [InitVar] 条目（YAML）',
    selected: true,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
}

function deepMergeDefaults(
  existing: Record<string, unknown>,
  defaults: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = deepClone(existing);
  for (const [k, defVal] of Object.entries(defaults)) {
    if (!(k in out) || out[k] === undefined) {
      out[k] = deepClone(defVal);
    } else if (
      defVal &&
      typeof defVal === 'object' &&
      !Array.isArray(defVal) &&
      out[k] &&
      typeof out[k] === 'object' &&
      !Array.isArray(out[k])
    ) {
      out[k] = deepMergeDefaults(
        out[k] as Record<string, unknown>,
        defVal as Record<string, unknown>,
      );
    }
  }
  return out;
}
