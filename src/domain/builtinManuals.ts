export type BuiltinManualId =
  | 'st_worldbook_official'
  | 'persona_and_prose'
  | 'multi_npc'
  | 'stage_and_routes'
  | 'mvu_ejs_cookbook'
  | 'doc_extract';

export interface BuiltinManualDefinition {
  id: BuiltinManualId;
  title: string;
  summary: string;
  content: string;
}

export interface EffectiveManualItem extends BuiltinManualDefinition {
  officialContent: string;
  isOverridden: boolean;
}

export const BUILTIN_MANUALS: readonly BuiltinManualDefinition[] = [
  {
    id: 'st_worldbook_official',
    title: '酒馆官方世界书全参数与提示词模板装饰器字典',
    summary: 'SillyTavern 官方世界书全字段参数表与「提示词模板 (ST-Prompt-Template)」16 个合法 @@ 装饰器字典',
    content: [
      '[手册: st_worldbook_official — SillyTavern 世界书全字段与 ST-Prompt-Template 装饰器官方字典]',
      '1. 核心触发与扫描边界（world-info.js 源码语义）：',
      '- scanDepth：传 null 继承全局扫描深度；严禁传 0（源码 depth <= startDepth 直接返回空缓冲导致永久死锁）。',
      '- selective 与 selectiveLogic：填了 keysecondary 时必须同时设 selective: true（否则次词静默失效退化为裸主词触发）；0=AND_ANY(任一次词命中)、1=NOT_ALL(非全部次词同时出现)、2=NOT_ANY(出现任一次词即屏蔽)、3=AND_ALL(全部次词同时命中)。',
      '- matchWholeWords：底层使用无 /u 的 \\W 边界；纯中文词建议保持 false 或 null，否则中文紧邻英文字母、数字或下划线时会静默失灵。',
      '- 额外扫描源开关（默认均 false）：matchPersonaDescription(扫玩家人设)、matchCharacterDescription / Personality / DepthPrompt / Scenario / CreatorNotes。',
      '- triggers（生成类型过滤）：空数组 [] 表示全场景生效；可限定 ["normal","continue","impersonate","swipe","regenerate","quiet"]。',
      '',
      '2. 时序状态、递归与互斥组：',
      '- sticky：激活后持续驻留 N 条消息（驻留期内免除 probability 概率重投）；cooldown：激活或粘性结束后冷却 N 条消息；delay：聊天总消息数 >= N 时才允许激活（如 delay: 2 可跳过第 0 楼开场白首轮）。',
      '- 递归三开关：excludeRecursion: true(不被其他条目文本递归拉起)；preventRecursion: true(自身正文不再去触发其他绿灯)；delayUntilRecursion: N(仅在第 N 轮及更深递归扫描时才解锁参与匹配)。',
      '- Inclusion Group（互斥包含组）：同 group 名称（支持逗号分隔归属多组）默认仅胜出 1 条；groupOverride: true 按优先级直接胜出，否则开启 useGroupScoring 时比命中词数、未开时按 groupWeight（默认 100）权重随机抽签。',
      '- Outlet（position: 7 + outletName）：不自动按位插入，仅在角色卡或预设中通过 {{outlet::名称}}（严格区分大小写，不可在世界书条目内嵌套）定点展开。',
      '',
      '3. ST-Prompt-Template（提示词模板）16 个合法 @@ 装饰器白名单：',
      '- 语法铁律：必须从条目正文第 1 行起顶格连续书写，装饰器之间严禁夹杂空行；任何拼写错误或名单外的虚构 @@xxx 会被插件整行静默吞除！',
      '- 合法白名单（仅此 16 项）：@@activate（强制激活）、@@dont_activate（强制不激活）、@@always_enabled、@@only_preload、@@preload、@@dont_preload、@@private（独立函数作用域，正文含 const/let/await 时首行必加）、@@if 条件表达式（整条条件开关）、@@initial_variables（声明初始变量）、@@generate_before、@@generate_after、@@render_before、@@render_after、@@message_formatting、@@preprocessing、@@iframe。',
    ].join('\n'),
  },
  {
    id: 'persona_and_prose',
    title: '立体人设因果塑造与自然中文去 AI 腔精修细则',
    summary: '立体人设因果塑造、开场白张力与自然中文去 AI 腔精修细则',
    content: [
      '[手册: persona_and_prose — 立体人设因果链与自然中文去 AI 腔精修细则]',
      '1. 人物内在因果与动静分离：',
      '- 因果立体化：按「成长处境/过往烙印 → 内在防御机制与行事准则 → 日常微习惯、说话节奏与反差切面」构建人物，不堆砌互不关联的空洞性格标签；不将人物全部情绪反应绑死在单一道具或机械生理动作上，不在设定中写带元说明括号的动作枚举。',
      '- 静态底子与动态表象分离：常驻人设仅写跨场景恒定的体态骨相、气质底色与审美偏好；会随时间、季节或剧情变化的具体当场穿搭与临时状态归入开场白或动态变量。',
      '',
      '2. 自然中文叙事与去 AI 腔准则：',
      '- 禁用套路化伪修辞：剔除算账式比例神态（如“三分凉薄七分漫不经心”）、器官或抽象情绪词抢夺主语（如“一丝苦涩爬上喉头”“理智的弦崩断”）、机械复读玩家尾句反问、以及段尾连续四五字装深沉短句刷屏。',
      '- 具象动线承载潜台词：保留准确自然的日常基础动词，用具体的视线停顿、手头器物交互、语速断句变化与环境声光反衬人物心理温度。',
    ].join('\n'),
  },
  {
    id: 'multi_npc',
    title: '多角色群像防全知串台、空间感知四级与焦点外时间线规范',
    summary: '多角色群像防全知串台、物理空间感知四级与焦点外时间线规范',
    content: [
      '[手册: multi_npc — 多角色群像防全知串台、物理空间四级感知与焦点外时间线]',
      '1. 物理空间四级感知边界（防角色开启上帝视角全知玩家私密言行）：',
      '- 同室视线内：可感知公开动作、神态微表情与正常交谈，仍不可直接读心；',
      '- 同室背对/视线遮挡：仅凭听觉感知声响与对话，不知无声小动作或屏幕/信件私密文字；',
      '- 隔门/隔墙邻室：仅能察觉剧烈响动或高声呼喊，对室内正常音量交谈零知情；',
      '- 不在场：对当场事件零实时知情，仅能在事后经由目击者转述、公开传闻或亲眼见到遗留痕迹后按自身性格做出反应。',
      '',
      '2. 群像防串台与多人同场调度：',
      '- 绝对参照称谓：多角色世界书条目中严禁裸写无参照主语的相对关系词（如“自己的妹妹/师父/上司”），统一写明带姓名的绝对参照（如“甲的妹妹”“乙的直属上司”），防止多条目同时激活时身份张冠李戴。',
      '- 焦点外时间线惯性：未登场角色按各自职责、作息与既有目标推进日常动线，不在原地冻结等待玩家召唤。',
      '- 同场主次分工：多人同场互动时按利害关系与性格主动性区分主次接话，避免所有在场角色按固定顺序排队逐一表态，结尾干净停在 {{user}} 接管点。',
    ].join('\n'),
  },
  {
    id: 'stage_and_routes',
    title: '长线多阶段记忆闸门、开局导演简报与多线隔离指南',
    summary: '长线多阶段记忆闸门、开场导演简报与多路线开局选线指南',
    content: [
      '[手册: stage_and_routes — 长线多阶段记忆闸门、复杂开局简报与多线隔离指南]',
      '1. 长线演进卡的三层阶段记忆闸门（防早期剧透与跨阶段记忆错乱）：',
      '- 常驻不变量层：蓝灯底盘仅记录跨全周期成立的世界法则与角色本性底色，不提前写入中后期才会揭晓的真相或终局关系定论；',
      '- 阶段可见性协议：在阶段路由条目中明确规定角色仅拥有「当前及已历经阶段」的记忆与情感刻度，未解锁阶段的事件与称谓尚未发生；',
      '- 阶段素材隔离：各阶段专属的态度反馈、亲密尺度与核心矛盾通过 EJS 条件区间或阶段关键词（配合 selectiveLogic: 2 NOT_ANY 屏蔽旧阶段）严格隔离。',
      '',
      '2. 复杂开局辅助与无脚本纯世界书路线锚定（备选）：',
      '- 当期开场导演简报（适合多方暗流交汇的复杂开局）：可在开场白正文末尾分隔线后附极简简报，标明当场在场者知情范围、暗处未触发伏笔及玩家接管停靠点。',
      '- 纯世界书无 MVU 跨长线选线锚定（仅在不启用任何脚本却需跨数十轮硬隔离平行路线总纲时使用）：在各路线开场白首段埋入唯一完整路线标识短语，仅将该路线总纲条目的 scanDepth 设为 999 以永久锚定第 0 楼，其余普通绿灯维持 scanDepth: null。',
    ].join('\n'),
  },
  {
    id: 'mvu_ejs_cookbook',
    title: '现代 MVU_ZOD 进阶事件接口与世界书 EJS 条件防崩速查',
    summary: '现代 MVU_ZOD 进阶事件接口与世界书 EJS 条件模板防崩速查',
    content: [
      '[手册: mvu_ejs_cookbook — 现代 MVU_ZOD 进阶脚本事件与世界书 EJS 防崩速查]',
      '1. 卡级脚本 MVU 进阶监听与手动解析（顶部须先 await waitGlobalInitialized(\'Mvu\')）：',
      '- 入库前修正命令路径：eventOn(Mvu.events.COMMAND_PARSED, (vars, commands, msg) => { ... })（注意第 2 个参数才是 commands 数组）可在执行前清洗模型偶发写歪的路径连字符或繁简字。',
      '- 更新后对比旧值联动：eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, (newVars, oldVars) => { ... }) 可读取 oldVars 强制钳制单轮最大增减幅度（如 _.clamp(cur, old - 5, old + 5)）、在首次突破阈值时写入一次性里程碑布尔标记、或用 _.pickBy 自动清理数量 <= 0 的动态字典项及按上限淘汰最旧记录。',
      '- 自定义生成手动结算：脚本自行调用 generate() 不会自动触发楼层变量更新，需配合 const next = await Mvu.parseMessage(replyText, oldMvuData); await Mvu.replaceMvuData(next, { type: \'message\', message_id: targetId }); 手动落盘。',
      '',
      '2. 世界书 EJS（ST-Prompt-Template）四条防崩铁律：',
      '- 局部作用域保护：条目内凡使用 const / let / await 或定义临时变量，正文第 1 行顶格必写 @@private，防止多条目拼合进同一执行上下文时因变量重名整批编译崩溃。',
      '- 未初始化空值兜底：第 0 楼或新存档首轮可能尚未生成深层字段，读取统一写安全兜底（如 const val = Number(getvar(\'stat_data.角色.指标\') ?? 0);），不裸写未保护的深层链式属性。',
      '- 路由条目蓝灯常驻：内含多阶段 <% if ... else if ... %> 分支的核心路由条目应设为蓝灯常驻（因实际仅命中的单一分支文本会发给模型，Token 可控且不会因漏关键词导致阶段表现掉线）。',
      '- 区间闭合无真空且分支自洽：多阶段数值判断须首尾严丝合缝（如 < 20、20~59、>= 60），避免边界值落空；单一分支内部不引用仅在其他分支才声明的专属设定概念。',
    ].join('\n'),
  },
  {
    id: 'doc_extract',
    title: '长篇参考设定/小说分轨拆卡与纯文风剥离规范',
    summary: '长篇参考设定/小说分轨拆卡（三态证据）与纯文风剥离规范',
    content: [
      '[手册: doc_extract — 长篇参考资料分轨拆卡（三态证据）与样文纯文风剥离规范]',
      '1. 长篇设定集/原著小说分轨拆卡与三态证据准则：',
      '- 三轨结构化拆解：面对长篇参考文本，按「① 世界观法则与势力地理轨 → ② 核心及群像人物因果、口癖与关系轨 → ③ 关键历史事件与开局切口时间线轨」分轨提炼，再映射为世界书蓝绿灯编排方案。',
      '- 三态证据严格标定：汇报拆卡结论时显式区分 [原文明示]（原文直接给出的硬事实）、[合理推断]（由多处细节交叉推导的衔接设定）与 [未明/前后出入待确认]（原文留白或前后冲突处，集中列出供用户拍板，不擅自脑补定死）。',
      '',
      '2. 参考样文「纯文风标尺」100% 去剧情剥离准则：',
      '- 当用户提供小说片段用于提炼文风标尺（如写入 ↓EM 示例槽或文风条目）时，必须 100% 剥离样文中的一切具体人名、专有地名、特定身份、CP 关系与故事情节；仅抽象提取「叙述视角距离、段落与长短句呼吸节奏、五感侧重偏好、对白与动作穿插比例、潜台词克制度与用词冷暖质地」，确保零跨作品串味污染。',
    ].join('\n'),
  },
];

const MANUAL_MAP = new Map<string, BuiltinManualDefinition>(
  BUILTIN_MANUALS.map((m) => [m.id, m]),
);

export const ALL_BUILTIN_MANUAL_IDS: readonly BuiltinManualId[] = BUILTIN_MANUALS.map((m) => m.id);

export function getBuiltinManualById(id: string): BuiltinManualDefinition | null {
  return MANUAL_MAP.get(id) ?? null;
}

export function getEffectiveManualContent(
  id: string,
  manualOverrides?: Readonly<Record<string, string>> | null,
): { title: string; content: string; isOverridden: boolean } | null {
  const official = MANUAL_MAP.get(id);
  if (!official) return null;
  const custom = manualOverrides?.[id];
  if (typeof custom === 'string' && custom.trim().length > 0) {
    return {
      title: official.title,
      content: custom,
      isOverridden: true,
    };
  }
  return {
    title: official.title,
    content: official.content,
    isOverridden: false,
  };
}

export function listEffectiveManuals(
  manualOverrides?: Readonly<Record<string, string>> | null,
): EffectiveManualItem[] {
  return BUILTIN_MANUALS.map((official) => {
    const custom = manualOverrides?.[official.id];
    const isOverridden = typeof custom === 'string' && custom.trim().length > 0;
    return {
      ...official,
      content: isOverridden ? custom : official.content,
      officialContent: official.content,
      isOverridden,
    };
  });
}
