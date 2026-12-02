import type {
  AuthoringMode,
  BoundAssetState,
  RawCharacterCard,
  RawWorldbookEntry,
  RegexScriptData,
} from '@/types';
import { normalizeCardScriptsReadOnly } from './cardScriptsNormalizer';
import { parseCardInitVar } from './initVarParser';
import { collectSchemaPathIndex, parseMvuZodScript } from './mvuZodParser';
import { WORLDBOOK_POSITION_LABELS } from './worldbookDefaults';

export interface CatalogBuildOptions {
  maxChars?: number;
}

export interface ResidentCatalogResult {
  text: string;
  omittedWorldbookEntries: number;
  truncated: boolean;
}

const DEFAULT_CATALOG_MAX_CHARS = 4800;
const MVU_SUMMARY_MAX_CHARS = 800;

export function getCardTextField(
  card: RawCharacterCard,
  field: 'name' | 'description' | 'first_mes' | 'creator_notes' | 'creator' | 'character_version' | 'personality' | 'scenario' | 'mes_example' | 'system_prompt' | 'post_history_instructions',
): string {
  const dataVal = card.data?.[field];
  if (typeof dataVal === 'string') return dataVal;
  if (field === 'creator_notes' && typeof card.creatorcomment === 'string') {
    return card.creatorcomment;
  }
  const topVal = card[field];
  if (typeof topVal === 'string') return topVal;
  return '';
}

export function getCardAlternateGreetings(card: RawCharacterCard): string[] {
  const raw = card.data?.alternate_greetings;
  if (!Array.isArray(raw)) return [];
  return raw.map((g) => (typeof g === 'string' ? g : String(g ?? '')));
}

export function getCardScopedRegexes(card: RawCharacterCard): RegexScriptData[] {
  const raw = card.data?.extensions?.regex_scripts;
  if (!Array.isArray(raw)) return [];
  return raw.filter((r): r is RegexScriptData => Boolean(r && typeof r === 'object'));
}

export function getSortedWorldbookEntries(
  asset: BoundAssetState,
): RawWorldbookEntry[] {
  const entriesObj = asset.worldbook?.entries;
  if (!entriesObj || typeof entriesObj !== 'object') return [];
  return Object.values(entriesObj)
    .filter((e): e is RawWorldbookEntry => Boolean(e && typeof e === 'object' && typeof e.uid === 'number'))
    .sort((a, b) => a.uid - b.uid);
}

function previewHeadTail(text: string, head = 45, tail = 25): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (!compact) return '（空）';
  if (compact.length <= head + tail + 6) return compact;
  return `${compact.slice(0, head)} … ${compact.slice(-tail)}`;
}

function buildCompactMvuCatalogLines(
  asset: BoundAssetState,
  scripts: ReturnType<typeof normalizeCardScriptsReadOnly>['scripts'],
  budgetChars: number,
): string[] {
  if (budgetChars < 120) return [];

  const schemaScript = scripts.find(
    (s) =>
      /\bregisterMvuSchema\s*\(/.test(s.content) ||
      /\b(?:export\s+)?const\s+Schema\s*=\s*z\./.test(s.content),
  );
  const parsedZod = schemaScript ? parseMvuZodScript(schemaScript.content) : null;
  const initVar = parseCardInitVar(asset);

  const tree = parsedZod?.ok ? parsedZod.root : initVar.inferredTree;
  if (!tree) return [];

  const modeLabel = parsedZod?.ok
    ? `MVU_ZOD (脚本 id="${schemaScript!.id}")`
    : initVar.format === 'legacy_json'
      ? `旧版 [InitVar] (世界书 uid=${initVar.entryUid ?? '?'}, 可升级为 MVU_ZOD)`
      : `现代 [InitVar] (世界书 uid=${initVar.entryUid ?? '?'})`;

  const paths = collectSchemaPathIndex(tree);
  const out: string[] = [`- MVU 变量体系摘要: ${modeLabel} | 共 ${paths.length} 个路径节点`];
  let used = out[0].length;

  const formattedItems: string[] = [];
  let omitted = 0;
  for (let i = 0; i < paths.length; i++) {
    const p = paths[i];
    const range =
      typeof p.min === 'number' || typeof p.max === 'number'
        ? `[${p.min ?? ''}..${p.max ?? ''}]`
        : '';
    const item = `stat_data.${p.path}(${p.kind}${range})`;
    if (used + item.length + 36 > budgetChars) {
      omitted = paths.length - i;
      break;
    }
    formattedItems.push(item);
    used += item.length + 2;
  }

  if (formattedItems.length > 0) {
    out.push(
      `  * 路径: ${formattedItems.join(', ')}${omitted > 0 ? ` (+${omitted} 项省略，可用 <cw_read> 查阅完整 Schema)` : ''}`,
    );
  }

  return out;
}

/**
 * Builds the token-efficient resident card catalog injected before conversation history
 * whenever the active thread is bound to a character card.
 */
export function buildResidentCardCatalog(
  asset: BoundAssetState,
  options: CatalogBuildOptions = {},
): ResidentCatalogResult {
  const maxChars = options.maxChars ?? DEFAULT_CATALOG_MAX_CHARS;
  const card = asset.card;
  const name = getCardTextField(card, 'name') || asset.avatar;
  const desc = getCardTextField(card, 'description');
  const firstMes = getCardTextField(card, 'first_mes');
  const creator = getCardTextField(card, 'creator');
  const version = getCardTextField(card, 'character_version');
  const creatorNotes = getCardTextField(card, 'creator_notes');
  const altGreetings = getCardAlternateGreetings(card);

  const nonEmptyLegacy: string[] = [];
  for (const lf of ['personality', 'scenario', 'mes_example', 'system_prompt', 'post_history_instructions'] as const) {
    if (getCardTextField(card, lf).trim()) {
      nonEmptyLegacy.push(lf);
    }
  }
  if (card.data?.extensions?.depth_prompt?.prompt?.trim()) {
    nonEmptyLegacy.push('depth_prompt');
  }

  const lines: string[] = [
    `[当前绑定角色卡目录 — 只读摘要]`,
    `- 角色名: ${name} | 文件标识(avatar): ${asset.avatar}`,
    `- 创作者: ${creator || '未填'} | 版本: ${version || '未填'} | 创作者注释: ${creatorNotes.length} 字`,
    `- 角色描述(description): ${desc.length} 字 | 预览: ${previewHeadTail(desc)}`,
    `- 主开场白(first_mes): ${firstMes.length} 字 | 预览: ${previewHeadTail(firstMes)}`,
    `- 额外开场白(alternate_greetings): ${altGreetings.length} 条${
      altGreetings.length > 0
        ? ' -> ' + altGreetings.map((g, i) => `[#${i}] ${g.length}字 "${previewHeadTail(g, 20, 10)}"`).join(' ; ')
        : ''
    }`,
    `- 遗留/高级只读字段非空: ${nonEmptyLegacy.length > 0 ? nonEmptyLegacy.join(', ') : '无'}`,
  ];

  // Primary Worldbook summary
  const wbEntries = getSortedWorldbookEntries(asset);
  if (asset.primaryWorldbookStatus === 'none') {
    lines.push(`- 主绑定世界书: 未绑定`);
  } else if (asset.primaryWorldbookStatus === 'missing') {
    lines.push(`- 主绑定世界书: 「${asset.primaryWorldbookName}」(文件缺失)`);
  } else {
    lines.push(`- 主绑定世界书: 「${asset.primaryWorldbookName}」 (共 ${wbEntries.length} 条)`);
  }

  // Card-scoped regex summary
  const regexes = getCardScopedRegexes(card);
  lines.push(`- 卡级局部正则(regex_scripts): 共 ${regexes.length} 条`);
  for (const rx of regexes) {
    const scope = rx.markdownOnly ? '仅显示' : rx.promptOnly ? '仅提示词' : '显示+提示词';
    lines.push(
      `  * id="${rx.id}" | ${rx.scriptName || '未命名'} | ${rx.disabled ? '禁用' : '启用'} | ${scope}`,
    );
  }

  // Card-scoped scripts summary
  const scriptsInfo = normalizeCardScriptsReadOnly(card);
  lines.push(`- 卡级酒馆助手脚本(card_scripts): 共 ${scriptsInfo.scripts.length} 条`);
  for (const sc of scriptsInfo.scripts) {
    const folderPrefix = sc.folderPath.length > 0 ? `${sc.folderPath.join('/')}/` : '';
    const lockTag = sc.isProtectedLarge ? ' | 🔒受保护大脚本' : '';
    lines.push(
      `  * id="${sc.id}" | ${folderPrefix}${sc.name} | ${sc.enabled ? '启用' : '禁用'} | ${sc.content.length} 字${lockTag}`,
    );
  }

  // Compact MVU variable path summary (bounded by both MVU sub-budget and overall maxChars)
  const currentCharsBeforeMvu = lines.join('\n').length;
  const mvuBudget = Math.min(MVU_SUMMARY_MAX_CHARS, Math.max(0, maxChars - currentCharsBeforeMvu - 180));
  const mvuLines = buildCompactMvuCatalogLines(asset, scriptsInfo.scripts, mvuBudget);
  if (mvuLines.length > 0) {
    lines.push(...mvuLines);
  }

  // Append worldbook entry directory lines respecting character budget
  let omittedWorldbookEntries = 0;
  let truncated = false;
  if (asset.primaryWorldbookStatus === 'loaded' && wbEntries.length > 0) {
    lines.push(`- 世界书条目目录 (按 uid 升序):`);
    let currentLen = lines.join('\n').length;

    for (let i = 0; i < wbEntries.length; i++) {
      const e = wbEntries[i];
      const strategy = e.constant ? '蓝灯常驻' : '绿灯触发';
      const posLabel = WORLDBOOK_POSITION_LABELS[e.position] ?? `pos=${e.position}`;
      const depthPart = e.position === 4 ? `@D${e.depth ?? 4}` : '';
      const keysText = Array.isArray(e.key) && e.key.length > 0
        ? e.key.slice(0, 5).join(', ') + (e.key.length > 5 ? ` (+${e.key.length - 5})` : '')
        : '无';
      const entryLine = `  * uid=${e.uid} | ${e.comment || '未命名'} | ${strategy} | keys:[${keysText}] | ${posLabel}${depthPart} | ${e.disable ? '禁用' : '启用'} | ${(e.content ?? '').length}字`;

      if (currentLen + entryLine.length + 120 > maxChars) {
        omittedWorldbookEntries = wbEntries.length - i;
        truncated = true;
        lines.push(
          `  ... (目录达到长度上限，已省略后续 ${omittedWorldbookEntries} 条世界书条目；请使用 <cw_read> 按 catalog_page 或 uid 读取)`,
        );
        break;
      }

      lines.push(entryLine);
      currentLen += entryLine.length + 1;
    }
  }

  return {
    text: lines.join('\n'),
    omittedWorldbookEntries,
    truncated,
  };
}

const READ_PROTOCOL_GUIDE = [
  '[写卡工作台协议 — 按需查阅 (<cw_read>)]',
  '当上方目录摘要不足、需要查看完整正文时，可在回复末尾输出 JSON 动作块（禁止在思考过程内使用）：',
  '<cw_read>',
  '{"requests":[',
  '  {"target":"card_fields","fields":["description","first_mes","alternate_greetings","creator_notes","legacy"]},',
  '  {"target":"worldbook_entries","uids":[0,1]},',
  '  {"target":"worldbook_catalog","page":2,"pageSize":30},',
  '  {"target":"regex_scripts","ids":["rx_id"]},',
  '  {"target":"card_scripts","ids":["script_id"]}',
  ']}',
  '</cw_read>',
  '系统会自动回填只读正文并继续本轮回答（单次最多自动续读 2 轮）。',
].join('\n');

const PATCH_PROTOCOL_GUIDE = [
  '[写卡工作台协议 — 改卡提案 (<cw_patch>)]',
  '当前处于【改卡模式】。如需修改当前绑定角色卡，请在说明完设计思路后输出结构化提案（仅进入待审 Staging Diff，绝不直接改盘）：',
  '<cw_patch>',
  '{"ops":[',
  '  {"kind":"card_field_update","field":"description|creator_notes|creator|character_version","edit":{"mode":"full","value":"..."} 或 {"mode":"anchor","find":"唯一原文片段","replace":"替换片段"},"summary":"简短说明"},',
  '  {"kind":"greeting_set_main","edit":{"mode":"full","value":"..."} 或 {"mode":"anchor","find":"...","replace":"..."},"summary":"..."},',
  '  {"kind":"greeting_add","value":"新额外开场白","summary":"..."},',
  '  {"kind":"greeting_update","index":0,"edit":{"mode":"full","value":"..."} 或 {"mode":"anchor","find":"...","replace":"..."},"summary":"..."},',
  '  {"kind":"greeting_delete","index":0,"summary":"..."},',
  '  {"kind":"worldbook_add","fields":{"comment":"标题","constant":false,"key":["关键词"],"content":"正文","position":0,"depth":4,"order":100},"summary":"..."},',
  '  {"kind":"worldbook_update","uid":0,"fields":{"comment":"...","key":["..."]},"contentEdit":{"mode":"anchor","find":"唯一片段","replace":"替换片段"},"summary":"..."},',
  '  {"kind":"worldbook_delete","uid":0,"summary":"..."},',
  '  {"kind":"regex_add","script":{"scriptName":"名称","findRegex":"/pattern/g","replaceString":"...","placement":[2],"markdownOnly":true,"promptOnly":false},"summary":"..."},',
  '  {"kind":"regex_update","id":"正则id","patch":{"scriptName":"...","findRegex":"...","replaceString":"..."},"summary":"..."},',
  '  {"kind":"regex_delete","id":"正则id","summary":"..."},',
  '  {"kind":"card_script_add","script":{"name":"脚本名称","enabled":true,"content":"...","info":"可选说明"},"summary":"..."},',
  '  {"kind":"card_script_update","id":"脚本id","patch":{"name":"...","enabled":true},"contentEdit":{"mode":"anchor","find":"唯一片段","replace":"替换片段"},"summary":"..."},',
  '  {"kind":"card_script_delete","id":"脚本id","summary":"..."}',
  ']}',
  '</cw_patch>',
  '约束：长文本与长脚本局部改动优先使用 mode="anchor" 并确保 find 在原文中唯一命中；严禁提议修改未解锁的受保护大脚本、遗留高级字段（personality/scenario/mes_example/system_prompt/post_history_instructions/depth_prompt/tags）、附加世界书或全局/预设脚本与正则。',
].join('\n');

export function getBuiltInProtocolGuide(mode: AuthoringMode): string {
  if (mode === 'patch') {
    return `${READ_PROTOCOL_GUIDE}\n\n${PATCH_PROTOCOL_GUIDE}`;
  }
  return `${READ_PROTOCOL_GUIDE}\n\n当前处于【讨论模式】：请勿输出 <cw_patch> 块，仅专注讨论、构思或按需查阅。`;
}
