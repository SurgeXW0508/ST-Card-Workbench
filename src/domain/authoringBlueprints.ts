import type { AuthoringBlueprint, BoundAssetState, RawWorldbookEntry } from '@/types';
import {
  getCardScopedRegexes,
  getCardTextField,
  getSortedWorldbookEntries,
} from './cardCatalogBuilder';
import { normalizeCardScriptsReadOnly } from './cardScriptsNormalizer';
import { generateSafeId } from './fingerprint';
import { parseCardInitVar } from './initVarParser';
import { parseMvuZodScript } from './mvuZodParser';
import { WORLDBOOK_LOGIC_LABELS, WORLDBOOK_POSITION_LABELS } from './worldbookDefaults';

export interface SingleBlueprintExportEnvelope {
  format: 'st-card-workbench-blueprint';
  schemaVersion: 1;
  exportedAt: string;
  blueprint: AuthoringBlueprint;
}

export interface BlueprintLibraryExportEnvelope {
  format: 'st-card-workbench-blueprints';
  schemaVersion: 1;
  exportedAt: string;
  blueprints: AuthoringBlueprint[];
}

export type BlueprintImportResult =
  | { ok: true; blueprints: AuthoringBlueprint[] }
  | { ok: false; errors: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateAuthoringBlueprint(
  raw: unknown,
  pathPrefix = 'blueprint',
): { blueprint?: AuthoringBlueprint; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { errors: [`${pathPrefix}: must be an object`] };
  }

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const content = typeof raw.content === 'string' ? raw.content : '';

  if (!name) {
    errors.push(`${pathPrefix}.name: must be a non-empty string`);
  }
  if (typeof raw.content !== 'string') {
    errors.push(`${pathPrefix}.content: must be a string`);
  }

  if (errors.length > 0) {
    return { errors };
  }

  const id =
    typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim()
      : generateSafeId('bp');
  const description = typeof raw.description === 'string' ? raw.description : undefined;
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
      ? raw.updatedAt
      : Date.now();

  return {
    errors: [],
    blueprint: {
      id,
      name,
      ...(description !== undefined ? { description } : {}),
      content,
      updatedAt,
    },
  };
}

export function exportSingleBlueprintJson(bp: AuthoringBlueprint): string {
  const envelope: SingleBlueprintExportEnvelope = {
    format: 'st-card-workbench-blueprint',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    blueprint: { ...bp },
  };
  return JSON.stringify(envelope, null, 2);
}

export function exportBlueprintsLibraryJson(list: readonly AuthoringBlueprint[]): string {
  const envelope: BlueprintLibraryExportEnvelope = {
    format: 'st-card-workbench-blueprints',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    blueprints: list.map((bp) => ({ ...bp })),
  };
  return JSON.stringify(envelope, null, 2);
}

export function parseImportedBlueprintsJson(jsonText: string): BlueprintImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`],
    };
  }

  let rawList: unknown[] = [];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (isRecord(parsed)) {
    if (parsed.format === 'st-card-workbench-blueprint' && 'blueprint' in parsed) {
      rawList = [parsed.blueprint];
    } else if (parsed.format === 'st-card-workbench-blueprints' && Array.isArray(parsed.blueprints)) {
      rawList = parsed.blueprints;
    } else if (Array.isArray(parsed.blueprints)) {
      rawList = parsed.blueprints;
    } else if (typeof parsed.name === 'string' && 'content' in parsed) {
      rawList = [parsed];
    } else {
      return {
        ok: false,
        errors: ['Unrecognized Authoring Blueprint JSON format'],
      };
    }
  } else {
    return {
      ok: false,
      errors: ['Root JSON value must be an object or array'],
    };
  }

  if (rawList.length === 0) {
    return {
      ok: false,
      errors: ['Imported JSON contains zero authoring blueprints'],
    };
  }

  const blueprints: AuthoringBlueprint[] = [];
  const errors: string[] = [];

  rawList.forEach((rawItem, idx) => {
    const res = validateAuthoringBlueprint(rawItem, `blueprints[${idx}]`);
    if (res.errors.length > 0) {
      errors.push(...res.errors);
    } else if (res.blueprint) {
      blueprints.push(res.blueprint);
    }
  });

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, blueprints };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips occurrences of the bound card's character name / avatar stem to neutral `{{char}}`
 * placeholders so extracted blueprint skeletons stay clean and reusable across future cards.
 */
function stripCharacterTokens(text: string, tokens: readonly string[]): string {
  if (!text) return '';
  let result = text;
  for (const token of tokens) {
    if (!token || token.length < 2) continue;
    const re = new RegExp(escapeRegExp(token), 'gi');
    result = result.replace(re, '{{char}}');
  }
  return result;
}

function slotSortKey(entry: RawWorldbookEntry): string {
  const pos = entry.position ?? 0;
  if (pos === 4) {
    return `4:${String(9999 - (entry.depth ?? 4)).padStart(4, '0')}`;
  }
  const rankMap: Record<number, number> = {
    0: 10, // ↑Char
    1: 20, // ↓Char
    5: 30, // ↑EM
    6: 40, // ↓EM
    2: 50, // ↑AN
    3: 60, // ↓AN
    4: 70, // @D
    7: 80, // Outlet
  };
  return `${rankMap[pos] ?? 90}:0000`;
}

function slotDisplayLabel(entry: RawWorldbookEntry): string {
  const pos = entry.position ?? 0;
  const base = WORLDBOOK_POSITION_LABELS[pos] ?? `position=${pos}`;
  if (pos === 4) {
    const roleLabel = entry.role === 1 ? 'User' : entry.role === 2 ? 'Assistant' : 'System';
    return `${base}${entry.depth ?? 4} (${roleLabel})`;
  }
  if (pos === 7) {
    return `${base}${entry.outletName ? ` :: ${entry.outletName}` : ''}`;
  }
  return base;
}

export interface ExtractedBlueprintDraft {
  name: string;
  description: string;
  content: string;
}

/**
 * Extracts a reusable Authoring Blueprint draft from the currently bound card asset (§3.1 item 3):
 * captures architecture style, worldbook slot distribution, module partitioning, trigger logic,
 * MVU/regex/script structure, and strips the source character name into `{{char}}`.
 */
export function extractBlueprintDraftFromAsset(asset: BoundAssetState): ExtractedBlueprintDraft {
  const rawName = getCardTextField(asset.card, 'name').trim();
  const avatarStem = asset.avatar.replace(/\.[^.]+$/, '').trim();
  const stripTokens = Array.from(
    new Set([rawName, avatarStem].filter((t) => t.length >= 2)),
  ).sort((a, b) => b.length - a.length);

  const descLen = getCardTextField(asset.card, 'description').trim().length;
  const persLen = getCardTextField(asset.card, 'personality').trim().length;
  const scenLen = getCardTextField(asset.card, 'scenario').trim().length;
  const cardSurfaceChars = descLen + persLen + scenLen;

  const entries = getSortedWorldbookEntries(asset);
  const enabledEntries = entries.filter((e) => !e.disable);
  const constantEntries = enabledEntries.filter((e) => e.constant);
  const greenEntries = enabledEntries.filter((e) => !e.constant);
  const disabledEntries = entries.filter((e) => e.disable);

  const scriptsInfo = normalizeCardScriptsReadOnly(asset.card);
  const regexes = getCardScopedRegexes(asset.card);
  const schemaScript = scriptsInfo.scripts.find(
    (s) =>
      /\bregisterMvuSchema\s*\(/.test(s.content) ||
      /\b(?:export\s+)?const\s+Schema\s*=\s*z\./.test(s.content),
  );
  const parsedZod = schemaScript ? parseMvuZodScript(schemaScript.content) : null;
  const initVar = parseCardInitVar(asset);

  const archStyle =
    cardSurfaceChars <= 80 && entries.length > 0
      ? '世界书中心化（卡面 description / personality / scenario 保持留空或极简，核心设定在主世界书分槽编排）'
      : '卡面 + 主世界书混合结构';

  const mvuStyle = parsedZod?.ok
    ? '现代 MVU_ZOD（卡级加载器 + Zod Schema 脚本 + 世界书变量体系）'
    : initVar.found
      ? `旧版/现代 [InitVar] 变量体系（${initVar.format}）`
      : '纯文字 / 无 MVU 变量脚本';

  // Group entries by slot label preserving deterministic slot order
  const slotMap = new Map<string, { sortKey: string; label: string; entries: RawWorldbookEntry[] }>();
  for (const e of entries) {
    const label = slotDisplayLabel(e);
    const key = `${slotSortKey(e)}|${label}`;
    let bucket = slotMap.get(key);
    if (!bucket) {
      bucket = { sortKey: key, label, entries: [] };
      slotMap.set(key, bucket);
    }
    bucket.entries.push(e);
  }

  const orderedSlots = Array.from(slotMap.values()).sort((a, b) =>
    a.sortKey.localeCompare(b.sortKey),
  );

  const lines: string[] = [
    `# 制卡经验配方草稿（提炼自当前绑定卡结构，已辅助剥离原角色名）`,
    '',
    `## 1. 整体架构基线`,
    `- 架构路线：${archStyle}`,
    `- 变量体系：${mvuStyle}`,
    `- 资产规模参考：主世界书共 ${entries.length} 条（蓝灯常驻 ${constantEntries.length} 条 / 绿灯按需 ${greenEntries.length} 条 / 默认禁用 ${disabledEntries.length} 条），卡级局部正则 ${regexes.length} 条，卡级脚本 ${scriptsInfo.scripts.length} 条`,
    '',
    `## 2. 主世界书槽位分布与模块骨架`,
  ];

  if (orderedSlots.length === 0) {
    lines.push('- （当前卡暂无主世界书条目，可在此手动补充期望的槽位与模块切分规范）');
  } else {
    for (const slot of orderedSlots) {
      slot.entries.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
      lines.push(`### ${slot.label}（${slot.entries.length} 条）`);
      for (const e of slot.entries) {
        const cleanTitle = stripCharacterTokens(e.comment || '未命名模块', stripTokens);
        const mode = e.disable ? '默认禁用' : e.constant ? '蓝灯常驻' : '绿灯触发';
        const triggerParts: string[] = [];
        if (!e.constant && !e.disable) {
          const keyCount = Array.isArray(e.key) ? e.key.length : 0;
          const secCount = Array.isArray(e.keysecondary) ? e.keysecondary.length : 0;
          if (secCount > 0) {
            const logicLabel = WORLDBOOK_LOGIC_LABELS[e.selectiveLogic ?? 0] ?? `logic=${e.selectiveLogic}`;
            triggerParts.push(`主词 ${keyCount} 个 + ${e.selective === false ? 'selective:OFF' : logicLabel} 次词 ${secCount} 个`);
          } else {
            triggerParts.push(`单层主词 ${keyCount} 个`);
          }
        }
        if (typeof e.sticky === 'number' && e.sticky > 0) {
          triggerParts.push(`sticky:${e.sticky}`);
        }
        if (typeof e.group === 'string' && e.group.trim()) {
          triggerParts.push(`互斥组:${stripCharacterTokens(e.group.trim(), stripTokens)}`);
        }
        if (e.excludeRecursion && e.preventRecursion) {
          triggerParts.push('双防递归');
        }
        const extra = triggerParts.length > 0 ? ` | ${triggerParts.join(' · ')}` : '';
        lines.push(`- [order:${e.order ?? 100}] **${cleanTitle}**（${mode}${extra}，约 ${(e.content ?? '').length} 字）`);
      }
      lines.push('');
    }
  }

  if (regexes.length > 0 || scriptsInfo.scripts.length > 0) {
    lines.push('## 3. 配套卡级局部正则与脚本职责');
    for (const rx of regexes) {
      const rxName = stripCharacterTokens(rx.scriptName || '未命名正则', stripTokens);
      const scope = rx.markdownOnly ? '仅显示(markdownOnly)' : rx.promptOnly ? '仅提示词(promptOnly)' : '显示+提示词';
      lines.push(`- 正则「${rxName}」：${scope}，placement=${JSON.stringify(rx.placement ?? [])}`);
    }
    for (const sc of scriptsInfo.scripts) {
      const scName = stripCharacterTokens(sc.name || '未命名脚本', stripTokens);
      lines.push(`- 脚本「${scName}」：${sc.enabled ? '启用' : '禁用'}（约 ${sc.content.length} 字）`);
    }
    lines.push('');
  }

  lines.push('## 4. 写作习惯与补充约束（请按个人偏好增删）');
  lines.push('- 沿用以上槽位顺序、order 间隔与蓝绿灯职责分工规划新卡；');
  lines.push('- 结合新卡题材与玩法灵活增删具体模块，勿机械照搬无关条目。');

  return {
    name: `经验配方（提炼自 ${entries.length} 条世界书骨架）`,
    description: `${archStyle.slice(0, 24)} · 蓝${constantEntries.length}/绿${greenEntries.length} · 正则${regexes.length}/脚本${scriptsInfo.scripts.length}`,
    content: lines.join('\n'),
  };
}
