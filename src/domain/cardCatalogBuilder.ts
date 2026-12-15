import type {
  AuthoringMode,
  BoundAssetState,
  EditableCardField,
  RawCharacterCard,
  RawWorldbookEntry,
  RegexScriptData,
  StandaloneWorldbookState,
} from '@/types';
import { normalizeCardScriptsReadOnly } from './cardScriptsNormalizer';
import { parseCardInitVar } from './initVarParser';
import { collectSchemaPathIndex, parseMvuZodScript } from './mvuZodParser';
import { WORLDBOOK_LOGIC_LABELS, WORLDBOOK_POSITION_LABELS } from './worldbookDefaults';

export interface CatalogBuildOptions {
  maxChars?: number;
  mvuSummaryMaxChars?: number;
  /** Phase 5A: when true, disables soft truncation for both MVU summary and worldbook catalog */
  unlimited?: boolean;
}

export interface ResidentCatalogResult {
  text: string;
  omittedWorldbookEntries: number;
  truncated: boolean;
}

export const DEFAULT_CATALOG_MAX_CHARS = 16000;
export const DEFAULT_MVU_SUMMARY_MAX_CHARS = 3200;

export function getCardTags(card: RawCharacterCard): string[] {
  const raw = Array.isArray(card.data?.tags)
    ? card.data.tags
    : Array.isArray(card.tags)
      ? card.tags
      : [];
  return raw.map((t) => String(t).trim()).filter(Boolean);
}

export function getCardTextField(
  card: RawCharacterCard,
  field: EditableCardField | 'first_mes',
): string {
  if (field === 'depth_prompt') {
    const prompt = card.data?.extensions?.depth_prompt?.prompt;
    return typeof prompt === 'string' ? prompt : '';
  }
  if (field === 'tags') {
    return getCardTags(card).join(', ');
  }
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

function formatCompactLogic(logic: number | undefined): string {
  if (logic === 1) return 'NOT_ALL';
  if (logic === 2) return 'NOT_ANY';
  if (logic === 3) return 'AND_ALL';
  return 'AND_ANY';
}

export function formatWorldbookCatalogLine(e: RawWorldbookEntry): string {
  const strategy = e.constant ? '蓝灯常驻' : '绿灯触发';
  const posLabel = WORLDBOOK_POSITION_LABELS[e.position] ?? `pos=${e.position}`;
  const depthPart = e.position === 4 ? `@D${e.depth ?? 4}` : e.position === 7 && e.outletName ? `[${e.outletName}]` : '';
  const orderPart = `order:${e.order ?? 100}`;
  const keysText = Array.isArray(e.key) && e.key.length > 0
    ? e.key.slice(0, 6).join(', ') + (e.key.length > 6 ? ` (+${e.key.length - 6})` : '')
    : '无';

  const parts: string[] = [
    `uid=${e.uid}`,
    e.comment || '未命名',
    strategy,
    `keys:[${keysText}]`,
  ];

  if (Array.isArray(e.keysecondary) && e.keysecondary.length > 0) {
    const secText = e.keysecondary.slice(0, 5).join(', ') + (e.keysecondary.length > 5 ? ` (+${e.keysecondary.length - 5})` : '');
    const logicTag = e.selective === false ? 'selective:OFF' : formatCompactLogic(e.selectiveLogic);
    parts.push(`sec(${logicTag}):[${secText}]`);
  }

  parts.push(`${posLabel}${depthPart}`);
  parts.push(orderPart);

  if (typeof e.group === 'string' && e.group.trim()) {
    parts.push(`group:${e.group.trim()}`);
  }
  if (typeof e.sticky === 'number' && e.sticky > 0) {
    parts.push(`sticky:${e.sticky}`);
  }

  parts.push(e.disable ? '禁用' : '启用');
  parts.push(`${(e.content ?? '').length}字`);

  return `  * ${parts.join(' | ')}`;
}

function buildCompactMvuCatalogLines(
  asset: BoundAssetState,
  scripts: ReturnType<typeof normalizeCardScriptsReadOnly>['scripts'],
  budgetChars: number,
  unlimited: boolean,
): string[] {
  if (!unlimited && budgetChars < 120) return [];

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
    if (!unlimited && used + item.length + 36 > budgetChars) {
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
 * Builds the resident card catalog injected in Slot 4 (after Slot 3 static protocol guide)
 * whenever the active thread is bound to a character card.
 * Respects configurable soft limits or unlimited pass-through mode (Phase 5A §3.1).
 */
export function buildResidentCardCatalog(
  asset: BoundAssetState,
  options: CatalogBuildOptions = {},
): ResidentCatalogResult {
  const unlimited =
    Boolean(options.unlimited) ||
    options.maxChars === 0 ||
    options.maxChars === Infinity;
  const maxChars = unlimited
    ? Number.POSITIVE_INFINITY
    : Math.max(800, options.maxChars ?? DEFAULT_CATALOG_MAX_CHARS);
  const mvuMaxChars = unlimited
    ? Number.POSITIVE_INFINITY
    : Math.max(200, options.mvuSummaryMaxChars ?? DEFAULT_MVU_SUMMARY_MAX_CHARS);

  const card = asset.card;
  const name = getCardTextField(card, 'name') || asset.avatar;
  const desc = getCardTextField(card, 'description');
  const firstMes = getCardTextField(card, 'first_mes');
  const creator = getCardTextField(card, 'creator');
  const version = getCardTextField(card, 'character_version');
  const creatorNotes = getCardTextField(card, 'creator_notes');
  const tags = getCardTags(card);
  const altGreetings = getCardAlternateGreetings(card);

  const nonEmptyExtraFields: string[] = [];
  for (const lf of ['personality', 'scenario', 'mes_example', 'system_prompt', 'post_history_instructions'] as const) {
    const val = getCardTextField(card, lf);
    if (val.trim()) {
      nonEmptyExtraFields.push(`${lf}(${val.length}字)`);
    }
  }
  const dp = card.data?.extensions?.depth_prompt;
  if (dp?.prompt?.trim()) {
    nonEmptyExtraFields.push(`depth_prompt(@D${dp.depth ?? 4}, ${dp.prompt.length}字)`);
  }

  const lines: string[] = [
    `[当前绑定角色卡目录 — 只读摘要]`,
    `- 角色名: ${name} | 文件标识(avatar): ${asset.avatar}`,
    `- 创作者: ${creator || '未填'} | 版本: ${version || '未填'} | 标签(tags): ${tags.length > 0 ? tags.join(', ') : '无'} | 创作者注释: ${creatorNotes.length} 字`,
    `- 角色描述(description): ${desc.length} 字 | 预览: ${previewHeadTail(desc)}`,
    `- 主开场白(first_mes): ${firstMes.length} 字 | 预览: ${previewHeadTail(firstMes)}`,
    `- 额外开场白(alternate_greetings): ${altGreetings.length} 条${
      altGreetings.length > 0
        ? ' -> ' + altGreetings.map((g, i) => `[#${i}] ${g.length}字 "${previewHeadTail(g, 20, 10)}"`).join(' ; ')
        : ''
    }`,
    `- 其他卡面字段非空: ${nonEmptyExtraFields.length > 0 ? nonEmptyExtraFields.join(', ') : '无'}`,
  ];

  // Primary Worldbook summary
  const wbEntries = getSortedWorldbookEntries(asset);
  if (asset.primaryWorldbookStatus === 'none') {
    lines.push(`- 主绑定世界书: 未绑定（改卡模式下新增 worldbook_add 时可自动创建并绑定同名专属主世界书）`);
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

  // Compact MVU variable path summary (bounded by soft cap unless unlimited)
  const currentCharsBeforeMvu = lines.join('\n').length;
  const mvuBudget = unlimited
    ? Number.POSITIVE_INFINITY
    : Math.min(mvuMaxChars, Math.max(0, maxChars - currentCharsBeforeMvu - 180));
  const mvuLines = buildCompactMvuCatalogLines(asset, scriptsInfo.scripts, mvuBudget, unlimited);
  if (mvuLines.length > 0) {
    lines.push(...mvuLines);
  }

  // Append worldbook entry directory lines respecting soft budget (or unlimited)
  let omittedWorldbookEntries = 0;
  let truncated = false;
  if (asset.primaryWorldbookStatus === 'loaded' && wbEntries.length > 0) {
    lines.push(`- 世界书条目目录 (按 uid 升序，含 order / 次词 / group 互斥组):`);
    let currentLen = lines.join('\n').length;

    for (let i = 0; i < wbEntries.length; i++) {
      const e = wbEntries[i];
      const entryLine = formatWorldbookCatalogLine(e);

      if (!unlimited && currentLen + entryLine.length + 120 > maxChars) {
        omittedWorldbookEntries = wbEntries.length - i;
        truncated = true;
        lines.push(
          `  ... (目录达到软上限 ${maxChars} 字，已省略后续 ${omittedWorldbookEntries} 条世界书条目；请使用 <cw_read> 按 worldbook_catalog 分页或 uid 读取，或在抽屉切换「无上限透传」)`,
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

const MANUAL_DIRECTORY_LINES = [
  '【内置高阶手册薄目录（涉及对应深水区细节时，可调 target="manual" 按需查阅）】：',
  '- st_worldbook_official：SillyTavern 官方世界书全字段参数表与「提示词模板 (ST-Prompt-Template)」16 个合法 @@ 装饰器字典',
  '- persona_and_prose：立体人设因果塑造、开场白张力与自然中文去 AI 腔精修细则',
  '- multi_npc：多角色群像防全知串台、物理空间感知四级与焦点外时间线规范',
  '- stage_and_routes：长线多阶段记忆闸门、开场导演简报与多路线开局选线指南',
  '- mvu_ejs_cookbook：现代 MVU_ZOD 进阶事件接口与世界书 EJS 条件模板防崩速查',
  '- doc_extract：长篇参考设定/小说分轨拆卡（三态证据）与纯文风剥离规范',
].join('\n');

const READ_PROTOCOL_GUIDE = [
  '[写卡工作台协议 — 按需查阅 (<cw_read>)]',
  '当目录摘要不足、需查看卡片完整原文或查阅内置技术/写作手册时，在回复末尾输出 JSON 动作块（勿写在思考过程内）：',
  '<cw_read>',
  '{"requests":[',
  '  {"target":"card_fields","fields":["description","first_mes","alternate_greetings","personality","scenario","mes_example","system_prompt","post_history_instructions","depth_prompt","creator_notes","tags"]},',
  '  {"target":"worldbook_entries","uids":[0,1]},',
  '  {"target":"worldbook_catalog","page":2,"pageSize":50},',
  '  {"target":"regex_scripts","ids":["rx_id"]},',
  '  {"target":"card_scripts","ids":["script_id"]},',
  '  {"target":"manual","ids":["st_worldbook_official"]},',
  '  {"target":"archived_history","turnRange":[1,10]}',
  ']}',
  '</cw_read>',
  '系统会自动回填只读正文并继续本轮回答。',
  MANUAL_DIRECTORY_LINES,
].join('\n');

const UNBOUND_READ_PROTOCOL_GUIDE = [
  '[写卡工作台协议 — 按需查阅 (<cw_read>)]',
  '当前会话尚未绑定角色卡。如需查阅内置高阶技术/写作手册或回查早期对话，可在回复末尾输出 JSON 动作块（勿写在思考过程内）：',
  '<cw_read>',
  '{"requests":[',
  '  {"target":"manual","ids":["st_worldbook_official"]},',
  '  {"target":"archived_history","turnRange":[1,10]}',
  ']}',
  '</cw_read>',
  '系统会自动回填只读正文并继续本轮回答。',
  MANUAL_DIRECTORY_LINES,
].join('\n');

const PATCH_PROTOCOL_GUIDE = [
  '[写卡工作台协议 — 改卡提案 (<cw_patch>)]',
  '如需新建或修改当前角色卡及主世界书，请在说明思路后输出结构化提案（进入待审队列并支持用户在气泡一键写入酒馆）：',
  '<cw_patch>',
  '{"ops":[',
  '  {"kind":"card_field_update","field":"name|description|personality|scenario|mes_example|system_prompt|post_history_instructions|depth_prompt|creator_notes|creator|character_version|tags","edit":{"mode":"full","value":"..."} 或 {"mode":"anchor","find":"唯一原文片段","replace":"替换片段"},"summary":"简短说明"},',
  '  {"kind":"greeting_set_main","edit":{"mode":"full|anchor",...},"summary":"..."},',
  '  {"kind":"greeting_add","value":"新额外开场白","summary":"..."},',
  '  {"kind":"greeting_update","index":0,"edit":{"mode":"full|anchor",...},"summary":"..."},',
  '  {"kind":"greeting_delete","index":0,"summary":"..."},',
  '  {"kind":"worldbook_add","fields":{"comment":"标题","constant":false,"selective":true,"key":["主词"],"keysecondary":["次词"],"selectiveLogic":0,"content":"正文","position":0,"depth":4,"role":0,"order":100,"scanDepth":null,"excludeRecursion":true,"preventRecursion":true,"delayUntilRecursion":0,"sticky":null,"cooldown":null,"delay":null,"probability":100,"useProbability":true,"group":"","groupOverride":false,"groupWeight":100,"outletName":"","matchPersonaDescription":false,"triggers":[],"disable":false},"summary":"..."},',
  '  {"kind":"worldbook_update","uid":0,"fields":{...},"contentEdit":{"mode":"anchor","find":"唯一片段","replace":"替换片段"},"summary":"..."},',
  '  {"kind":"worldbook_delete","uid":0,"summary":"..."},',
  '  {"kind":"regex_add","script":{"scriptName":"名称","findRegex":"/pattern/g","replaceString":"...","placement":[2],"markdownOnly":true,"promptOnly":false},"summary":"..."},',
  '  {"kind":"regex_update","id":"正则id","patch":{...},"summary":"..."},',
  '  {"kind":"regex_delete","id":"正则id","summary":"..."},',
  '  {"kind":"card_script_add","script":{"name":"脚本名","enabled":true,"content":"...","info":"说明"},"summary":"..."},',
  '  {"kind":"card_script_update","id":"脚本id","patch":{...},"contentEdit":{"mode":"anchor","find":"...","replace":"..."},"summary":"..."},',
  '  {"kind":"card_script_delete","id":"脚本id","summary":"..."},',
  '  {"kind":"card_script_reorder","orderedIds":["id1","id2"],"summary":"..."},',
  '  {"kind":"card_variables_patch","patch":{"key":"val"},"summary":"..."}',
  ']}',
  '</cw_patch>',
  '枚举速查：position(0=↑Char, 1=↓Char, 2=↑AN, 3=↓AN, 4=@D深度, 5=↑EM示例前, 6=↓EM示例后, 7=Outlet)；selectiveLogic(0=AND_ANY, 1=NOT_ALL, 2=NOT_ANY, 3=AND_ALL)；role(0=System, 1=User, 2=Assistant)；继承默认扫描深度传 scanDepth:null（勿传 0）。',
  '修改准则：修改尚未查阅正文的已有条目或脚本前，必须先调 <cw_read> 读取原文；局部改动优先用 mode="anchor"；不触碰全局/预设作用域或未解锁的受保护大脚本。',
].join('\n');

export function getBuiltInProtocolGuide(mode: AuthoringMode): string {
  if (mode === 'patch') {
    return `${READ_PROTOCOL_GUIDE}\n\n${PATCH_PROTOCOL_GUIDE}`;
  }
  return `${READ_PROTOCOL_GUIDE}\n\n当前处于讨论模式，请勿输出 <cw_patch>（仅专注讨论、构思或按需查阅）。`;
}

export function getUnboundManualProtocolGuide(): string {
  return UNBOUND_READ_PROTOCOL_GUIDE;
}

// --- Phase 7B: Standalone Worldbook Resident Catalog & Protocol Guide ---

export function buildResidentStandaloneWorldbookCatalog(
  state: StandaloneWorldbookState,
  options: CatalogBuildOptions = {},
): ResidentCatalogResult {
  const maxChars = options.maxChars ?? DEFAULT_CATALOG_MAX_CHARS;
  const unlimited = Boolean(options.unlimited);

  if (state.status !== 'loaded' || !state.worldbook) {
    return {
      text: `[独立世界书目录]\n- 目标独立世界书：「${state.worldbookName || '未绑定'}」（状态：${state.status === 'missing' ? '宿主文件缺失' : '未绑定'}）`,
      omittedWorldbookEntries: 0,
      truncated: false,
    };
  }

  const wbEntries = Object.values(state.worldbook.entries ?? {})
    .filter((e): e is RawWorldbookEntry => Boolean(e && typeof e === 'object'))
    .sort((a, b) => (a.uid ?? 0) - (b.uid ?? 0));

  const lines: string[] = [
    `[常驻独立世界书目录（只读索引，按需用 <cw_read> 查全文）]`,
    `- 目标独立世界书：「${state.worldbookName}」（共 ${wbEntries.length} 条）`,
  ];

  let omittedWorldbookEntries = 0;
  let truncated = false;
  if (wbEntries.length > 0) {
    lines.push(`- 条目目录 (按 uid 升序，含 order / 次词 / group 互斥组):`);
    let currentLen = lines.join('\n').length;
    for (let i = 0; i < wbEntries.length; i++) {
      const entryLine = formatWorldbookCatalogLine(wbEntries[i]);
      if (!unlimited && currentLen + entryLine.length + 120 > maxChars) {
        omittedWorldbookEntries = wbEntries.length - i;
        truncated = true;
        lines.push(
          `  ... (目录达到软上限 ${maxChars} 字，已省略后续 ${omittedWorldbookEntries} 条；请使用 <cw_read> 按 worldbook_catalog 分页或 uid 读取)`,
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

const STANDALONE_WB_READ_GUIDE = [
  '[独立世界书协议 — 按需查阅 (<cw_read>)]',
  '当目录摘要不足、需查看已有世界书条目完整原文或查阅内置手册时，可在回复末尾输出 JSON 动作块（勿写在思考过程内）：',
  '<cw_read>',
  '{"requests":[',
  '  {"target":"worldbook_entries","uids":[0,1]},',
  '  {"target":"worldbook_catalog","page":2,"pageSize":50},',
  '  {"target":"manual","ids":["st_worldbook_official"]},',
  '  {"target":"archived_history","turnRange":[1,10]}',
  ']}',
  '</cw_read>',
  MANUAL_DIRECTORY_LINES,
].join('\n');

const STANDALONE_WB_PATCH_GUIDE = [
  '[独立世界书协议 — 条目修改提案 (<cw_patch>)]',
  '当前处于独立世界书提案模式，仅允许提交针对本独立世界书的条目新增/更新/删除提案（严禁输出角色卡字段/正则/脚本提案）：',
  '<cw_patch>',
  '{"ops":[',
  '  {"kind":"worldbook_add","fields":{"comment":"标题","constant":false,"selective":true,"key":["主词"],"keysecondary":[],"selectiveLogic":0,"content":"正文","position":0,"depth":4,"role":0,"order":100,"scanDepth":null,"excludeRecursion":true,"preventRecursion":true,"delayUntilRecursion":0,"sticky":null,"cooldown":null,"delay":null},"summary":"..."},',
  '  {"kind":"worldbook_update","uid":0,"fields":{...},"contentEdit":{"mode":"anchor","find":"唯一片段","replace":"替换片段"},"summary":"..."},',
  '  {"kind":"worldbook_delete","uid":0,"summary":"..."}',
  ']}',
  '</cw_patch>',
].join('\n');

export function getStandaloneWorldbookProtocolGuide(mode: AuthoringMode): string {
  if (mode === 'patch') {
    return `${STANDALONE_WB_READ_GUIDE}\n\n${STANDALONE_WB_PATCH_GUIDE}`;
  }
  return `${STANDALONE_WB_READ_GUIDE}\n\n当前处于讨论/提炼模式，请直接输出结构化条目正文与配置建议，勿输出 <cw_patch>。`;
}

// Re-export logic labels used by catalog helpers if needed by callers
export { WORLDBOOK_LOGIC_LABELS };
