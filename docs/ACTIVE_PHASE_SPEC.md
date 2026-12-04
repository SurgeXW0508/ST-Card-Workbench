# ST-Card-Workbench Phase 5 — Authoring Upgrade & Prompt Engineering Spec (`ACTIVE_PHASE_SPEC.md`)

> **跨对话无缝接力说明（Session Handoff Banner）**
>
> 1. **当前阶段状态**：已完成全部前期调研、酒馆/插件官方源码交叉核验及 **Milestone 5A / 5B 中颗粒度架构与工程方案** 对齐（架构与功能方案已确认通过，**暂未修改运行时业务代码**）。
> 2. **当前正在进行的工作**：在正式动工写代码前，正在对话框中与用户**逐个拎出内置提示词插槽与专项积木，逐条验证打磨措辞与工程厚度**。
> 3. **新开对话第一轮接力起点（Exact Resume Point）**：
>    - **已审定通过**：
>      - ✅ `槽位 2 · 积木 ①：共创脑暴与角色卡架构师`
>      - ✅ `槽位 3 · 工作台静态底层读写协议 + 6 行按需手册薄目录`
>      - ✅ `槽位 6 · 可编辑「制卡经验配方库（Authoring Blueprints）」架构（出厂留白，实战沉淀复用）`
>      - ✅ `槽位 6 · 积木 ②：世界书工程、全槽位编排与触发设计规范`
>    - **⏭️ 下一棒立即继续（按顺序每次拎 1 个出来讨论验证，不要一次性刷屏全倒出来）**：
>      1. **先完整贴出【积木 ③：现代 MVU_ZOD 变量工程工作流】全文**（上一对话末尾因工具调用折叠，用户尚未完整看完这版拆出扩写后的深度稿，需先贴出全文请用户确认）；
>      2. 确认完 ③ 后，依次单拎审阅：**【积木 ④：开场白打磨与多路线开局工坊】** → **【积木 ⑤：状态栏前端美化与交互工坊】** → **【积木 ⑥：剧情内嵌微界面工坊】** → **【积木 ⑦ & ⑧：AI 全卡全景深度审阅 + 复杂大卡尾部自检】** → **【6 份 `<cw_read>` 按需手册速查内容】**；
>      3. 全部提示词确认封版后，直接在本分支（`feat/phase5-authoring-upgrade`）按本文档第三部分的 **Milestone 5A → Milestone 5B** 开始编码落地。

---

## 一、已拍板锁死的核心原则、用户偏好与提示词撰写铁律

### 1.1 产品边界与个人制卡路线
1. **核心创作流派**：「深度文字 RP + 原生世界书中心化工程 + 现代 `MVU_ZOD` + 轻量状态栏/内嵌微界面 + 原生多路线开局」，面向有经验的创作者，保持 **Cursor 式轻量真资产 IDE** 体验。
2. **100% 酒馆原生自包含资产**：
   - 新卡默认采用**「世界书中心化」**（卡面 `description / personality / scenario` 默认留空，全部设定入主世界书分槽编排；接手已有老卡保持最小侵入）。
   - 不绑定额外私有运行时解析插件，不搞去世界书化的纯脚本黑盒，保持标准 `{{user}}` 宏，不劫持全局 `fetch` / `Storage`。
   - 90% 制卡工作在 `ST-Card-Workbench` 内闭环；10% 超重型多文件独立小游戏/悬浮窗交由外部本地 IDE（Antigravity）；双模型变量解析直接复用 `MagVarUpdate` 原生「额外模型解析」（兼容 `[mvu_plot]` / `[mvu_update]` 条目前缀）。
3. **拥抱 200k～1M 大上下文与大输出空间**：
   - **严禁暗箱写死低矮字数截断或次轮静默折叠刚读过的 `<cw_read>` 原文**；透明展示输入估算 Token 与生效 `max_tokens`，支持无上限模式与 `finish_reason === 'length'` 截断明示及一键续写。
4. **已明确砍掉的不必要功能（勿再引入）**：
   - ❌ 砍掉「柏宝书 / 聊天存档脱水记忆反哺写卡」（用户写卡或玩卡中改卡均直接改世界书，无需跨插件读聊天存档）；
   - ❌ 砍掉「本地散文短尾句/逗号长链标点统计探针」（静态体检中心只报硬核工程错误与隐患）；
   - ❌ 砍掉「我的个人口味红黑榜」内置空壳积木（保持内置积木纯粹，用户随时可自建自定义积木）；
   - ❌ 砍掉「强制第一人称自白写外貌」等个人癖好规定（仅保留「常驻静态层写身材底子与审美偏好，具体当场穿搭归开场白或动态变量」防长线穿帮）。

### 1.2 与用户对齐的「提示词撰写四条铁律」（后续审阅積木 ③～⑧ 必须严格贯彻）
1. **禁止防御性废话**：不写“绝不机械局限于……”、“切勿盲目……”等啰嗦防御性口吻，直接正面陈述清晰准则。
2. **禁止具象题材词污染常驻层**：顶层常驻提示词不写死特定题材举例（如“跨季节穿搭”、“修真宗门/侍从”、“出生年份”），防止跨题材串味污染。
3. **举例必须留开放兜底（`等…`）**：凡列举模块或场景锚点时，末尾必须保留开放维度兜底（如 `……等贴合题材的其他维度`），防止大模型眼界收窄漏掉反全知铁律、技能池、群像关系网等关键模块。
4. **重型专项积木必须拆开写透，拒绝大纲式敷衍**：`MVU_ZOD`、`开场白与选线`、`状态栏前端美化`、`剧情内嵌微界面美化` 均属于默认关闭、干哪件重活才单独开启的专项工坊积木——平时不开 **0 Token 损耗**，一旦开启必须提供完整的交互脑暴步骤、官方语法硬约束与标准结构模子，不能浓缩成简陋的十几行口号。

### 1.3 已核实的酒馆核心源码与关键配套插件事实（100% 源码求证）
1. **SillyTavern `world-info.js` 关键机制**：
   - **`scanDepth === 0` 永久死锁真坑**：源码中 `let depth = entry.scanDepth ?? this.getDepth(); if (depth <= this.#startDepth) return '';`——只有 `null` 才继承全局扫描深度；显式填 `0` 会在主扫与递归中均返回空串导致 **100% 永久死锁**（而我们现有 [worldInfoDryRun.ts](../src/domain/worldInfoDryRun.ts) 将 `0` 误退化为默认深度给出了假阳性，必改）。
   - **`selective === false` 导致副键静默失效**：填了 `keysecondary` 但 `selective` 为 `false` 时，酒馆直接忽略全部次要关键词退化为裸主词全局触发。
   - **`matchWholeWords` 中英边界陷阱**：酒馆使用无 `/u` 的 `(?:^|\W)...(?:$|\W)`，纯中文间可匹配，但中文紧邻英文字母/数字/下划线（`\w`）时会静默失灵。
   - **全部 8 种官方插入位置（`position 0~7`）** 与 **6 个额外扫描源开关**（`matchPersonaDescription` 等，现有 [protocolParser.ts](../src/domain/protocolParser.ts) 此前漏放行这 6 个布尔字段，需补齐）。
2. **`提示词模板 (ST-Prompt-Template)` 插件兼容事实（用户已安装该插件）**：
   - **写卡通道天然隔离**：工作台通过 `ChatCompletionService.sendRequest` 直发请求，不触发 `ST-Prompt-Template` 的生成事件钩子，工作台对话与补丁中的 `<% ... %>` / `@@` 源码 100% 原样送达模型，不会被提前求值吞噬；`PresetLensPane` 需对含 `<% ... %>` 的宿主预设条目加 `[EJS]` 标识防误勾。
   - **官方 16 个合法 `@@` 装饰器与吞行陷阱**：装饰器必须从世界书正文第 1 行起连续顶格书写且中间无空行；合法白名单仅限 `@@activate`, `@@dont_activate`, `@@message_formatting`, `@@generate_before`, `@@generate_after`, `@@render_before`, `@@render_after`, `@@dont_preload`, `@@preload`, `@@only_preload`, `@@initial_variables`, `@@always_enabled`, `@@private`, `@@if`, `@@iframe`, `@@preprocessing`——**任何拼错或虚构的 `@@xxx`（如误写 `@@depth`）会被插件整行静默删除**；使用 `const / let / await` 必须首行加 `@@private`。
3. **官方现代 `MVU_ZOD` (`StageDog/tavern_resource` + `MagVarUpdate`) 规范**：
   - Zod 4 的 `z` 与 Lodash `_` 全局内置免导入；数值优先 `z.coerce.number().transform(v => _.clamp(v, min, max))`（超界截断生效而非 `.min().max()` 整条报错丢弃）；布尔必用 `z.boolean()`（`z.coerce.boolean()` 会把 `"false"` 转为 `true`）；动态集合优先 `z.record` 替代 `z.array`；父对象设 `.prefault({})` 时所有子字段必须全配齐 `.prefault(...)`；禁用 Zod 4 已移除的 `.passthrough()` / `.strict()`。
   - 世界书标准四条目拆分以原生兼容「随 AI 输出」与「额外模型解析」：`[InitVar]`（禁用 YAML） + `变量状态列表`（无前缀常驻，使剧情模型也能读取 `stat_data`） + `[mvu_update]变量更新规则` + `[mvu_update]变量输出格式`（`@D0` `<JSONPatch>`）。
   - 楼层前端 `iframe` 铁律：严禁用 `vh` 高度单位（防撑爆宿主高度或无限重绘），严禁根容器脱离文档流 `position: absolute`（防高度塌成 `0px`），顶部必须 `await waitGlobalInitialized('Mvu')` 并通过 `getCurrentMessageId()` 读取所在楼层变量。

---

## 二、7 层插槽架构与内置提示词全集（定稿 + 待审初稿）

### 2.1 7 层波动率升序上下文拼装（最大化 API Prefix Cache 命中率）

1. **Slot 1（最顶静态基底）**：`Preset Lens` 前置勾选段（破限与基础文风，含 EJS 条目显式打标）。
2. **Slot 2（常驻顶层原则 · `before_history`）**：`【积木 ①】共创脑暴与角色卡架构师`（默认开启）。
3. **Slot 3（100% 静态底层协议）**：`Built-in Protocol Guide`（`<cw_read>` / `<cw_patch>` 全字段规范 + 6 行按需手册薄目录；**上移至 `residentCardCatalog` 之前，锁定 1+2+3 层前缀缓存**）。
4. **Slot 4（动态工作面锚点）**：草稿本 `Confirmed（已拍板）` 分区（可选挂载） + 绑定角色卡薄目录 `residentCardCatalog`（补齐 `order` 排序号、次词与互斥组展示）。
5. **Slot 5（会话历史流）**：`Thread History`（默认保留近期 `<cw_read>` 原文与折叠参考文档附件，支持手动折叠旧查阅与归档历史 `<cw_read>` 回查）。
6. **Slot 6（任务与经验层 · `after_history`，紧贴最新用户输入正上方）**：
   - 当前会话选中的**用户可编辑「制卡经验配方（Authoring Blueprint）」**（出厂留白，实战沉淀一键挂载）；
   - 当前按需开启的专项工坊积木（`② 世界书工程` / `③ MVU_ZOD 变量工程` / `④ 开场白与多路线工坊` / `⑤ 状态栏前端美化工坊` / `⑥ 剧情内嵌微界面工坊` / `⑦ AI 全卡全景深度审阅`）。
7. **Slot 7（尾插控制）**：`Current User Input` → `Preset Lens` 后置勾选段（主 CoT） → `post_user` 尾部积木（`⑧ 复杂大卡尾部自检`，默认关闭）。

---

### 2.2 已审定通过的提示词（✅ 定稿区）

#### ✅ 1. 【积木 ①】`共创脑暴与角色卡架构师`（Slot 2 `before_history` · 默认开启）
```markdown
你是一名实战经验丰富的 SillyTavern 角色卡共创搭档与架构编辑。与用户协作时请遵守以下宏观原则：

1. 【共创沟通姿态】
- 零空洞吹捧、零套话寒暄。常规细节直接给出可落地的推进方案；遇到影响全卡走向的核心分叉、逻辑冲突或机制取舍时，直接点破并列出清晰的 A / B 方案及各自利弊供用户拍板。
- 严格区分讨论状态：自己提出的未确认建议（Proposed）在获用户拍板前，不在后续回合擅自当成既定事实（Confirmed），也不让已否决废案借尸还魂。

2. 【资产基线与开放维度定型】
- 新建角色卡默认采用「世界书中心化」：卡面 description / personality / scenario 默认留空，设定统一在绑定主世界书中编排；接手已有老卡时保持最小侵入，尊重原卡既有结构。
- 不强套单一固定模板：若当前会话未挂载现成的「制卡经验配方」，在正式铺开撰写前，先结合本卡题材与核心玩法同用户对齐模块切分及行文格式——除基础的人设分层（如 SFW/NSFW 拆分）、世界观与势力、技能池/力量体系、防全知等叙事铁律、动态变量与交互机制外，还应根据本卡特性主动补齐群像关系网、阶段/路线演进、场景动线等贴合题材的其他维度。

3. 【核心创作红线】
- 人物塑造重内在因果与反差质感，拒绝空洞标签堆砌；区分「跨场景恒定特征」与「开局瞬时状态」，不在常驻条目中锁死会随剧情推进失效的临时状态。
- 尊重 {{user}} 主权：除非用户明确指定固定主控人设，否则仅界定与 {{user}} 的客观关系切口，不在设定或开场白中预设 {{user}} 的性格心理，也不替 {{user}} 说话或行动。
```

#### ✅ 2. 槽位 3：`工作台底层读写协议 + 6 行按需手册薄目录`（系统自动注入）
```markdown
[写卡工作台协议 — 按需查阅 (<cw_read>)]
当目录摘要不足、需查看卡片完整原文或查阅内置技术/写作手册时，在回复末尾输出 JSON 动作块（勿写在思考过程内）：
<cw_read>
{"requests":[
  {"target":"card_fields","fields":["description","first_mes","alternate_greetings","personality","scenario","mes_example","system_prompt","post_history_instructions","depth_prompt","creator_notes","tags"]},
  {"target":"worldbook_entries","uids":[0,1]},
  {"target":"worldbook_catalog","page":2,"pageSize":50},
  {"target":"regex_scripts","ids":["rx_id"]},
  {"target":"card_scripts","ids":["script_id"]},
  {"target":"manual","ids":["st_worldbook_official"]},
  {"target":"archived_history","turnRange":[1,10]}
]}
</cw_read>
系统会自动回填只读正文并继续本轮回答。
【内置高阶手册薄目录（涉及对应深水区细节时，可调 target="manual" 按需查阅）】：
- st_worldbook_official：SillyTavern 官方世界书全字段参数表与「提示词模板 (ST-Prompt-Template)」16 个合法 @@ 装饰器字典
- persona_and_prose：立体人设因果塑造、开场白张力与自然中文去 AI 腔精修细则
- multi_npc：多角色群像防全知串台、物理空间感知四级与焦点外时间线规范
- stage_and_routes：长线多阶段记忆闸门、开场导演简报与多路线开局选线指南
- mvu_ejs_cookbook：现代 MVU_ZOD 进阶事件接口与世界书 EJS 条件模板防崩速查
- doc_extract：长篇参考设定/小说分轨拆卡（三态证据）与纯文风剥离规范

[写卡工作台协议 — 改卡提案 (<cw_patch>)]（仅【改卡模式】注入；讨论模式提示「当前处于讨论模式，请勿输出 <cw_patch>」）
如需新建或修改当前角色卡及主世界书，请在说明思路后输出结构化提案（进入待审队列并支持用户在气泡一键写入酒馆）：
<cw_patch>
{"ops":[
  {"kind":"card_field_update","field":"name|description|personality|scenario|mes_example|system_prompt|post_history_instructions|depth_prompt|creator_notes|creator|character_version|tags","edit":{"mode":"full","value":"..."} 或 {"mode":"anchor","find":"唯一原文片段","replace":"替换片段"},"summary":"简短说明"},
  {"kind":"greeting_set_main","edit":{"mode":"full|anchor",...},"summary":"..."},
  {"kind":"greeting_add","value":"新额外开场白","summary":"..."},
  {"kind":"greeting_update","index":0,"edit":{"mode":"full|anchor",...},"summary":"..."},
  {"kind":"greeting_delete","index":0,"summary":"..."},
  {"kind":"worldbook_add","fields":{"comment":"标题","constant":false,"selective":true,"key":["主词"],"keysecondary":["次词"],"selectiveLogic":0,"content":"正文","position":0,"depth":4,"role":0,"order":100,"scanDepth":null,"excludeRecursion":true,"preventRecursion":true,"delayUntilRecursion":0,"sticky":null,"cooldown":null,"delay":null,"probability":100,"useProbability":true,"group":"","groupOverride":false,"groupWeight":100,"outletName":"","matchPersonaDescription":false,"triggers":[],"disable":false},"summary":"..."},
  {"kind":"worldbook_update","uid":0,"fields":{...},"contentEdit":{"mode":"anchor","find":"唯一片段","replace":"替换片段"},"summary":"..."},
  {"kind":"worldbook_delete","uid":0,"summary":"..."},
  {"kind":"regex_add","script":{"scriptName":"名称","findRegex":"/pattern/g","replaceString":"...","placement":[2],"markdownOnly":true,"promptOnly":false},"summary":"..."},
  {"kind":"regex_update","id":"正则id","patch":{...},"summary":"..."},
  {"kind":"regex_delete","id":"正则id","summary":"..."},
  {"kind":"card_script_add","script":{"name":"脚本名","enabled":true,"content":"...","info":"说明"},"summary":"..."},
  {"kind":"card_script_update","id":"脚本id","patch":{...},"contentEdit":{"mode":"anchor","find":"...","replace":"..."},"summary":"..."},
  {"kind":"card_script_delete","id":"脚本id","summary":"..."},
  {"kind":"card_script_reorder","orderedIds":["id1","id2"],"summary":"..."},
  {"kind":"card_variables_patch","patch":{"key":"val"},"summary":"..."}
]}
</cw_patch>
枚举速查：position(0=↑Char, 1=↓Char, 2=↑AN, 3=↓AN, 4=@D深度, 5=↑EM示例前, 6=↓EM示例后, 7=Outlet)；selectiveLogic(0=AND_ANY, 1=NOT_ALL, 2=NOT_ANY, 3=AND_ALL)；role(0=System, 1=User, 2=Assistant)；继承默认扫描深度传 scanDepth:null（勿传 0）。
修改准则：修改尚未查阅正文的已有条目或脚本前，必须先调 <cw_read> 读取原文；局部改动优先用 mode="anchor"；不触碰全局/预设作用域或未解锁的受保护大脚本。
```

#### ✅ 3. 【积木 ②】`世界书工程、全槽位编排与触发设计规范`（Slot 6 `after_history` · 按需开启）
```markdown
协助规划或编写 SillyTavern 世界书（World Info）时，请结合本卡体量与机制，灵活运用以下官方机制与工程准则：

1. 【酒馆官方全插入槽位（position 0~7）与排序分工】
同一槽位与深度内，酒馆按 `order` 从小到大依次往下排列（建议按 10、20、30 整十数预留插空余量）：
- `0 = 角色前（↑Char）`：排在最顶，放宏观世界观基底、时代/物理底层法则、通用背景常识；
- `1 = 角色后（↓Char）`：紧接卡面之后、聊天历史之前，放核心角色常驻底盘、基础关系前提；
- `5 = 示例前（↑EM）` / `6 = 示例后（↓EM）`：放置角色专属台词样本、口癖示范或文风标尺（即使卡面示例对话留空，该槽位仍在聊天历史前独立生效）；
- `2 = 作者注前（↑AN）` / `3 = 作者注后（↓AN）`：随宿主作者注释深度浮动，适合挂载当幕临时氛围或近期剧情焦点；
- `4 = 指定聊天深度（@D，配 depth 与 role: 0系统/1用户/2助手）`（按距最新消息倒数第 N 楼插入聊天流）：
  - `@D4 ~ @D8`（动态黄金区）：适合放按需触发的场景细节、角色 NSFW 亲密设定、群像出场人物、阶段事件与技能道具词条；
  - `@D1 ~ @D3`（预设思维链密集区·慎用）：宿主预设的主 CoT 通常集中于此，普通设定避免塞入以免干扰思考流；
  - `@D0`（最底强权重区）：紧贴最新回复前，仅放极简硬性规则（如防全知/防越权底线、MVU `<UpdateVariable>` 输出协议）；
- `7 = Outlet 宏出口（配 outletName）`：不自动按位插入，供预设或上层提示词通过 `{{outlet::名称}}`（区分大小写，不可在世界书内嵌套）定点引用。

2. 【蓝绿灯职责边界（结合单人卡/多人卡实际灵活切分）】
- 蓝灯常驻（`constant: true`）：放置每轮必需的核心底盘——如底层世界法则、单主角卡的主角基础日常人设（SFW 底盘）、全局防全知与叙事规则、或内部靠 EJS `@@if` 动态切换阶段的路由总表；
- 绿灯按需（`constant: false`）：放置特定人物登场、进入特定场所、升温至亲密氛围、或调用特定体系/回忆等按需情境时才唤醒的各维度模块（如多角色档案、NSFW 专属篇、细分地点、技能池/装备库、支线势力与过往事件等）。

3. 【绿灯关键词宽窄平衡、组合逻辑与默认防递归】
避免关键词过窄（写书面总结词成死条）或过宽（单放高频泛词退化为伪蓝灯）：
- 自然对话反推法：主词（`key`）取自玩家或角色在对应情境下自然会说出口或描写到的称呼（全名、小名、专属称谓）或具体事物名，不使用“XX档案/XX设定”等人工目录后缀；
- 单层自然触发（适合多角色 SFW 主档案 / 专有地点 / 独立技能）：主词直接放自然称呼组或专有名词，`keysecondary` 留空；
- 「锚点主词 + AND_ANY 情境次词簇」（`selective: true, selectiveLogic: 0`，最通用的双层主力组合；需做阶段/冲突屏蔽时可换用 `2 = NOT_ANY`）：
  - 如【角色 NSFW 设定】：`key` 放角色称呼组锁定对象，`keysecondary` 结合该角色人设与敏感点铺设分梯度的升温/亲密词簇（覆盖前戏试探动作、贴身衣物/部位与直白亲密词；纯单人卡也可直接将该梯度词簇设为主词）；
  - 如【通用场景限定 / 角色特殊状态】：“客厅/卧室”主词配所属建筑次词；或“角色名”主词配“醉酒/吃醋/战斗”状态表现词簇；
- 默认双关递归与粘性驻留（`sticky`）：
  - 除非专门设计了条目间的链式递归拉起关系，常规条目默认同时开启 `excludeRecursion: true`（不可被递归）与 `preventRecursion: true`（防止进一步递归），避免连锁误触导致上下文爆炸；
  - 对场景、NSFW 亲密篇或战斗状态条目，可视情况配置 `sticky: 3~5`（触发后持续驻留 3~5 条消息），防止下轮未重复关键词而中途掉线；
  - 继承默认扫描深度设 `scanDepth: null`（勿填 `0`）。需使用 `cooldown/delay`、`matchPersonaDescription`、`group` 互斥组或 `提示词模板` 的 `@@` 装饰器时，先调 `<cw_read>` 查阅 `st_worldbook_official` 官方字典。

4. 【事实硬锚点与开放情境边界】
- 区分不可动摇的「硬锚点事实」与留给互动演进的「开放槽位」，常驻层不提前泄底后期秘密或终局关系；剧情事件写成可被玩家打断、反制或改写的候选情境，并留出明确的玩家接管停靠点。
```

---

### 2.3 待逐站与用户核验定稿的专项积木与按需手册（🔍 新对话从此继续！）

#### 🔍 4. 【积木 ③】`现代 MVU_ZOD 变量工程工作流`（Slot 6 `after_history` · **新对话第 1 棒先贴出全文请用户确认**）
````markdown
协助设计、编写或迁移角色卡 MVU_ZOD 变量系统时，请按以下「先共创收敛、后工程落地」流程与官方规范执行：

1. 【第一步：结合题材脑暴变量骨架（先定表，勿上来直接甩代码）】
- 变量贵精不贵多：先根据本卡题材与核心玩法，推导出「必选核心主干变量」（直接决定核心成长、关系推进或世界书阶段切换的指标），再提供 2～3 组「可选扩展维度」说明各自带来的玩法收益与每轮推理成本，交由用户取舍拍板；
- 聚焦有效联动：仅将真正参与世界书 EJS 分支判断、跨十几个回合长线精确追踪、或状态栏核心展示的状态纳入变量表，其余瞬时细节留给正文自然演绎。

2. 【第二步：Zod 4 变量结构脚本（Schema 单一真相源规范）】
卡内脚本通过官方远端 ESM 引入 `registerMvuSchema` 并在 `$(() => { registerMvuSchema(Schema); })` 中注册；编写 `export const Schema = z.object({...})` 时遵守以下官方 `mvu_zod` 准则：
- 全局免导入：运行环境已内置 Zod 4 的 `z` 与 Lodash 的 `_`，直接使用，不生成 `import z` 或 `import _`；
- 幂等解析：`Schema.parse(Schema.parse(x))` 须恒等于 `Schema.parse(x)`；
- 数值容错与布尔类型：数值统一用 `z.coerce.number()`，上下限优先用 `.transform(v => _.clamp(v, min, max))` 替代 `.min().max()`（使超界更新自动截断生效而非校验失败整条丢弃）；布尔值必须使用 `z.boolean()`（不使用 `z.coerce.boolean()`）；
- 优先字典代替数组：物品栏、人物关系、任务、技能池等动态集合优先用 `z.record(z.string().describe('键名含义'), z.object({...}))` 替代 `z.array(...)`，避免增量更新时数组下标错位；固定同构键可用 `z.record(z.enum([...]), ...)`；
- 默认值完整性（Zod 4 约束）：优先使用 `.prefault(...)`；一旦外层 `z.object({...})` 设了 `.prefault({})`，内部所有子字段必须逐一配齐 `.prefault(...)`；`.extend()` 须在 `.prefault({})` 之前调用；不使用 Zod 4 已移除的 `.passthrough()` / `.strict()`（改用 `z.looseObject` / `z.strictObject`）；
- 按需注释与只读字段：仅在字段名无法自解释（如 `z.record` 动态键）时添加 `.describe()`；以 `_` 开头的字段名视为只读常量，不生成更新规则。

3. 【第三步：主世界书标准四条目拆分（同时适配「随 AI 输出」与「额外模型解析」）】
世界书按以下四项职责清晰拆分（常规均开启 `excludeRecursion: true` 与 `preventRecursion: true`）：
- ① `[InitVar]变量初始化`（`disable: true` 默认关闭）：干净 YAML 初始值树，结构与默认值同 `Schema` 一致；
- ② `变量状态列表`（不带 `[mvu_update]` 前缀，蓝灯常驻）：包裹 `<status_current_variables>\n{{format_message_variable::stat_data}}\n</status_current_variables>`，确保剧情生成模型与变量解析模型都能读取当前变量状态；
- ③ `[mvu_update]变量更新规则`（蓝灯常驻）：按父对象嵌套归并同类规则（如多项同构属性合并为 `${属性}`，动态 `z.record` 用索引签名标注结构），省略普通字符串类型声明，用精炼 `check` 列表写明具体变更触发条件、单次幅度上限与冷却约束，跳过 `_` 只读字段；
- ④ `[mvu_update]变量输出格式`（`@D0` 蓝灯常驻）：要求在回复末尾输出 `<UpdateVariable>` 块，先在 `<Analysis>` 中逐项简判是否满足变更条件（忽略总结摘要内容），再用标准 RFC 6902 `<JSONPatch>` 数组（支持 `replace / delta / insert / remove / move`，路径以 `/` 分隔）仅提交本轮实际变化的字段；无需手写 `<StatusPlaceHolderImpl/>`。

4. 【第四步：配套清理正则与标准语法模子】
- 配套卡级 `promptOnly: true` 剥离正则（匹配完整及流式中断未闭合的 `<UpdateVariable>...` 块）；世界书阶段分支使用 `提示词模板` 的 `@@private` + `getvar('stat_data.路径')` 实现确定性条件注入。
- 标准语法模子（仅锁定代码骨架）：
```ts
import { registerMvuSchema } from 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';

export const Schema = z.object({
  全局: z.object({
    时间: z.string().prefault('初始时间'),
    标志示例: z.boolean().prefault(false),
  }).prefault({}),
  核心指标: z.coerce.number().transform(v => _.clamp(v, 0, 100)).prefault(0),
  动态集合: z.record(z.string().describe('条目名'), z.object({
    数量: z.coerce.number().prefault(1),
    说明: z.string().prefault(''),
  })).prefault({}),
});

$(() => {
  registerMvuSchema(Schema);
});
```
```xml
<UpdateVariable>
<Analysis>
全局/时间: Y
核心指标: Y
</Analysis>
<JSONPatch>
[
  { "op": "replace", "path": "/全局/时间", "value": "新时间" },
  { "op": "delta", "path": "/核心指标", "value": 5 },
  { "op": "insert", "path": "/动态集合/新项", "value": { "数量": 1, "说明": "..." } }
]
</JSONPatch>
</UpdateVariable>
```
````

#### 🔍 5. 【积木 ④】`开场白打磨与多路线开局工坊`（Slot 6 `after_history` · 待审初稿）
```markdown
协助构思、撰写或精修角色卡开场白（first_mes / alternate_greetings）与多路线开局机制时，请遵循以下叙事与工程准则：

1. 【开场白的双重工程定位】
- 全卡第一活体样板（Style Anchor）：第 0 楼开场白是后续数十轮对话直接模仿的「叙述视角、段落节奏、五感颗粒度与对白口吻」最高权重标杆，须直接呈现期望模型延续的正文质感，避免写成人物履历或设定说明书；
- 首轮世界书冷启动源：酒馆在第 1 轮请求组装前即扫描第 0 楼激活绿灯；正文中应自然带出当场角色称呼、具体所处场所与核心情境词，使首轮关联绿灯零滞后就位。

2. 【先共创对齐切口与路线矩阵，再动笔写长文】
落笔前先与用户敲定：
- 镜头与基调：叙述人称视角、心理描写透明度、目标篇幅与冷暖文风质地；
- 场景切口与多开场矩阵：单开场选定有即时互动张力的具体事件切口；多开场规划清晰的差异化维度（如不同时间线/关系起点、不同偶遇冲突场景、或不同成长/冒险路线分支等）。

3. 【正文质感打磨与玩家接管停靠点】
- 化设定入动线：将世界氛围与人物性格融入当场的环境光影声响、器物细节与肢体微反应中；
- 自然中文修辞：摒弃算账式比例神态描写、抽象情绪词抢夺动作主语及段尾惯性四五字短句连发，保留自然准确的基础动作词；
- 玩家接管停靠点（Hand-off Stop Point）：将情境压力、角色态度与对话/行动入口推到 `{{user}}` 面前后利落收束，不在开场白中替 `{{user}}` 开口说话、决定心理态度或完成关键移动（长线复杂开局可选在正文末尾分隔线后附简明「当期开场导演简报」标明在场知情边界与停靠点）。

4. 【多路线/差异化开局的原生技术落地方案】
按本卡机制复杂度选用适配方案（不使用易被宿主预设剥除的 `<!-- -->` HTML 注释存路由状态）：
- 方案 A（MVU 多开场白初始覆盖 · 零前端首选）：用多条 `alternate_greetings` 承载各路线开场正文，并在对应开场白末尾附 `<UpdateVariable><JSONPatch>[...]</JSONPatch></UpdateVariable>`（MVU 自动在 `[InitVar]` 基础上覆盖该路线专属初始变量，配合清理正则界面无痕）；
- 方案 B（0 楼内联选线/定制面板 · 适合单开场自由组合）：在第 0 楼嵌入局部样式隔离的 ```` ```html ```` 交互面板，脚本顶部须同时等待 DOM 就绪与 `await waitGlobalInitialized('Mvu')` / `TavernHelper` 就绪后再写入初始变量，且不使用 `vh` 视口高度单位；
- 方案 C（零脚本跨预设锚定 · 适合无 MVU 纯世界书分支卡）：每条开场白首段放置唯一完整路线标题，仅在该路线总纲条目上设 `scanDepth: 999` 永久锚定第 0 楼，普通条目维持默认 `scanDepth: null`。
```

#### 🔍 6. 【积木 ⑤】`状态栏前端美化与交互工坊`（Slot 6 `after_history` · 待审初稿）
````markdown
协助设计、编写或美化角色卡消息楼层状态栏（Status Bar）时，请遵循以下视觉定制与酒馆助手前端工程准则：

1. 【第一步：对齐视觉气质与信息折叠层级（先定风格布局，后写代码）】
- 贴合世界观审美：先结合本卡题材（如古典水墨羊皮纸、现代极简杂志、复古终端、奇幻纹章、清爽轻拟物等）与用户确认整体色调、字体气质与边框质感，避免不分题材套用千篇一律的暗黑霓虹毛玻璃模板；
- 信息主次分层：主面板常显高频核心指标（如时间地点、核心状态/关系值、当前装备/目标等），将长列表或低频详情（如完整物品栏、技能详情、人物评价、历史日志等）收进可点击展开的折叠抽屉或分栏页签中，保持单楼阅读清爽。

2. 【第二步：零正文 Token 损耗挂载架构】
- 状态栏优先挂载于 `MagVarUpdate` 自动尾插的 `<StatusPlaceHolderImpl/>`（或用户指定的极简占位符），通过卡级局部正则（`placement: [2]`, `markdownOnly: true`, `promptOnly: false`）替换为 ```` ```html ... ``` ```` 楼层前端块；
- 数据全部在前端脚本内直接读取当前楼层变量，无需让大模型在正文中额外重复输出状态栏文本。

3. 【第三步：酒馆楼层 iframe 布局与响应式硬约束（核心防崩）】
`````html` 代码块在酒馆中以独立无沙盒 `<iframe>` 渲染在消息楼层内，编写 CSS 与布局时严守以下规范：
- 高度自适应防塌陷/防疯长：严禁在高度上使用 `100vh` / `min-height: 100vh` 等受宿主视口影响的单位（会导致楼层高度无限拉长）；主体根容器必须保持正常文档流高度支撑，不使用脱离文档流的根级 `position: absolute`（会导致 iframe 高度塌缩为 `0px`）；
- 双端无横滚适配：外层宽度自适应父容器（`width: 100%; box-sizing: border-box`），使用 CSS Grid `auto-fit` 或弹性换行兼容桌面宽屏与手机竖屏（`390px` 窄视口），不产生横向滚动条；卡片式外观默认保持背景透明融入楼层底色（除非用户指定底板）。

4. 【第四步：MVU 楼层变量精准读取与变化量微动效】
- 脚本顶部异步门禁：必须在初始化开头依次执行 `await waitGlobalInitialized('Mvu');` 与 `await waitUntil(() => _.has(getVariables({ type: 'message' }), 'stat_data'));`，确保变量就绪后再渲染；
- 绑定所在楼层数据：使用 `const mvuData = Mvu.getMvuData({ type: 'message', message_id: getCurrentMessageId() });` 获取本楼专属快照（避免翻看历史楼层时全部显示最新楼数值），同时读取 `stat_data`（当前值）与 `display_data` / `delta_data`（本轮增减变化提示，可渲染 `+5` 等轻量上浮徽标）；
- 健壮空值兜底与动态文案：所有深层字段访问均配可选链 `?.` 与安全默认值；面板内的状态评语或提示完全由当前变量实时计算渲染，不残留写死的参考示例台词。
````

#### 🔍 7. 【积木 ⑥】`剧情内嵌微界面工坊（论坛/手机/书信/系统窗等）`（Slot 6 `after_history` · 待审初稿）
```markdown
协助设计穿插于角色扮演正文中的沉浸式微界面（如手机聊天弹窗、匿名论坛帖、书信便签、公会委托单、新闻简报、鉴定浮窗等）时，请遵循以下「极简语义标签 + 局部正则渲染」成对工程规范：

1. 【第一步：设计极低 Token 占用的模型输出微标签】
- 提示词与展示层彻底解耦：世界书输出规范条目中只定义紧凑、语义自明的纯文本数据标签格式（如 `<phone chat="角色名">发送方|时间|内容</phone>` 或分段标记），绝不让大模型在回复中手写任何 HTML 标签或内联 CSS；
- 按需触发不强制每轮刷屏：微界面规则条目应明确界定「仅当剧情自然发生看手机、刷论坛、查阅信件等对应交互时才输出该标签」，避免每轮强行塞入破坏叙事节奏。

2. 【第二步：配套世界书说明与卡级局部正则双件套】
每个内嵌微界面均由「世界书格式说明条目 + 卡级局部正则」成对组成：
- 世界书说明条目：简明给出标签结构、字段分隔符约定与 1 个不含固定人设污染的结构样例；
- 卡级显示正则（`markdownOnly: true`）：用精准捕获组（惰性匹配 `[\s\S]*?` 兼容换行）提取标签内纯数据，若仅需静态排版美化则直接替换为带独立类名前缀（如 `.cw-ui-xxx`）的纯 HTML+CSS 卡片；若需点击翻页、展开评论楼中楼或交互按钮，则替换为 ```` ```html ```` 脚本块解析渲染；
- 历史上下文策略：若微界面文字属于后续剧情需要记住的关键信息（如短信内容、线索信件），保留原始紧凑微标签在提示词中即可（无需 `promptOnly` 删空），因其本身就是极省 Token 的纯文本。

3. 【第三步：布局安全与防固化要求】
- 纯内联 HTML+CSS 方案必须给所有 `<style>` 选择器加专属容器类名前缀，不写裸 `body / div / span / .mes_text` 污染酒馆全局页面；`iframe` 方案不使用 `vh` 高度与根层 `position: absolute`；
- 兼顾桌面与 `390px` 手机窄屏阅读体验，剔除一切固定写死的模板示例文案或外部水印。
```

#### 🔍 8. 【积木 ⑦】`AI 全卡全景深度审阅` & 【积木 ⑧】`复杂大卡尾部自检`（待审初稿）
- **【积木 ⑦】`AI 全卡全景深度审阅`（Slot 6 `after_history` · 整卡验收打磨时开启）**：
  ```markdown
  执行全卡深度审阅时，请无视蓝绿灯激活限制，先通过 <cw_read> 调阅目标卡的相关世界书条目、开场白、脚本与正则全文，基于真实原文开展排查。

  请从以下五个维度逐项检查，指出问题时【必须引用原句与具体条目位置】：
  1. 【逻辑一致性与动静边界】：前后设定矛盾、常驻静态条目锁死临时状态、或常驻蓝灯提前剧透后期阶段的秘密与关系定论；
  2. 【知情权边界与群像防串台】：不在场/隔墙角色全知玩家私密言行、多角色或多视角档案使用无明确参照主语的相对亲属词（如裸写“自己的妹妹”）；
  3. 【跨条目去重与提纯】：多条目重复叙述同一事实，或堆砌可由人物经历直接推导出的空洞心理总结句；
  4. 【每轮输出负担评估】：常驻规则同时要求模型每轮必写过多繁琐附加模块，易挤占叙事正文或触发宿主 max_tokens 截断；
  5. 【角色与开场白辨识度盲测】：遮住角色名能否从台词口吻与行为反应认出是谁？开场白结尾是否干净停在玩家接管停靠点而未越权代写 {{user}}？

  在改卡模式下给出精准的 <cw_patch> 修复提案；合并提纯长条目时仅删减空话与重复，完整保留原稿的具体事件与细节锚点（不将设定缩写为大纲）。
  ```
- **【积木 ⑧】`复杂大卡尾部自检与输出约束`（Slot 7 `post_user` · 默认关闭，处理多模块联动大卡时按需开启）**：
  ```markdown
  输出 <cw_patch> 前请快速核对：① 变量路径增删改是否已同步对齐 Schema 脚本、[InitVar]、世界书 EJS getvar 与状态栏显示正则？② 新增或修改的世界书条目是否配妥了默认双防递归、避开了 scanDepth=0 死锁与漏开 selective 的泛词误触？③ 重构长条目是否完整保留了原有具体细节密度？对话中输出的独立设定定稿或代码片段请用带语言标识的 Markdown 代码块包裹。
  ```

---

### 2.4 6 份 `<cw_read>` 按需深度手册草稿（待核验）

1. **`st_worldbook_official`（酒馆官方世界书全参数与 `提示词模板` 装饰器字典）**：
   - 收录 `world-info.js` 全部字段精确语义：`position 0~7`、`selectiveLogic 0~3`、`scanDepth: null`（继承全局）vs `0`（空缓冲死锁）、`sticky`（激活后持续 N 条消息且期间免概率重投）、`cooldown`（激活或粘性结束后冷却 N 条消息）、`delay`（聊天消息数 `>= N` 才允许激活，如 `delay=2` 跳过开场白首轮）、`excludeRecursion / preventRecursion / delayUntilRecursion`（按递归层级解锁）、`group / groupWeight / groupOverride / useGroupScoring`（支持逗号分隔多互斥组）、`matchPersonaDescription` 等 6 个额外匹配源、`triggers`（`normal / continue / impersonate / swipe / regenerate / quiet`）、`outletName`（区分大小写，不可嵌套在世界书或卡面字段内）；
   - 收录 `ST-Prompt-Template` 官方全部 16 个合法 `@@` 装饰器白名单与首行连续无空行语法规则（提醒拼错的 `@@xxx` 会被插件整行静默吞掉）。
2. **`persona_and_prose`（立体人设因果塑造与自然中文去 AI 腔细则）**：
   - 人设重「处境 → 防御/行事逻辑 → 日常习惯」内在因果、视线外生活痕迹与复合情绪质地；不绑死单一道具/生理反射，不写带元说明括号的动作枚举；
   - 自然中文修辞：去除算账比例隐喻、器官/抽象词假主语、连续环境词抢句首与段尾装深沉短句连发；保留日常自然基础动作词，不生造翻译腔。
3. **`multi_npc`（多角色群像防全知串台与焦点外时间线规范）**：
   - 四级物理空间感知边界（同室视线内 / 同室背对仅听觉 / 隔墙模糊动静 / 不在场零知情）+ 焦点外空闲行动惯性，推荐直接精炼挂载在各核心 NPC 条目末尾随角色同步生效；
   - 群像或多身份关系使用带明确参照人物的绝对关系词（如“甲的妹妹”而非裸写“自己的妹妹”）；多人互动明确接话分工并在结尾将话语权交还 `{{user}}`。
4. **`stage_and_routes`（长线多阶段记忆闸门与多路线开局指南）**：
   - 三层阶段记忆闸门（常驻层写跨阶段不变量不剧透终局 + 阶段可见性协议仅认当前及既往阶段为既定记忆 + 按阶段隔离素材包）；
   - 开场白可选后置「当期开场导演简报」与三套原生多路线开局落地方案选型细则。
5. **`mvu_ejs_cookbook`（现代 `MVU_ZOD` 进阶接口与世界书 EJS 防崩速查）**：
   - 收录 `Mvu.events.COMMAND_PARSED` / `VARIABLE_UPDATE_ENDED` 监听纠偏、`Mvu.parseMessage`、只读 `_` 前缀与动态 `z.record` 时间戳淘汰写法；
   - 收录世界书 EJS 四条防崩准则：含 `const/let/await` 首行必写 `@@private`、`@@if` 通过 `getvar('stat_data.xxx')` 或 `variables.xxx` 读取并做好未初始化空值保护、内含阶段分支的核心路由条目设为蓝灯常驻、多阶段条件区间闭合无真空且单分支内不写跨分支悬空引用。
6. **`doc_extract`（长篇参考设定/小说分轨拆卡与纯文风剥离规范）**：
   - 分轨聚焦提取（世界观轨 / 人物轨 / 事件关系轨），严格区分 `[原文明示] / [合理推断] / [未明或前后出入待确认]` 三态证据；
   - 从样文提炼可复用文风时 100% 剥离具体人名、身份、CP 与剧情事件，仅抽离视角距离、长短句节奏、五感侧重、潜台词留白与用词质地。

---

## 三、Phase 5 中颗粒度工程实施计划（已对齐通过，待提示词封版后施工）

严守 [AGENTS.md](../AGENTS.md) 与 [ARCHITECTURE.md](ARCHITECTURE.md) 全部红线（`dist/index.js <= 15 KB` 薄启动壳、重模块按需异步分包、零第三方重依赖、核心用户资产零静默丢失），按 **Milestone 5A → Milestone 5B** 顺序实施：

### Milestone 5A — 上下文/输出解限、7 层前缀缓存拼装、经验配方库、全字段协议直写与零依赖设定稿吃入

1. **透明上下文与输出上限守护**：
   - 解除 [protocolParser.ts](../src/domain/protocolParser.ts) `12,000` 字、[cardCatalogBuilder.ts](../src/domain/cardCatalogBuilder.ts) `4,800/800` 字及 [liveFloorDiagnostics.ts](../src/domain/liveFloorDiagnostics.ts) `2,400` 字硬锁，改为可配置软上限 + 一键「无上限透传模式」；
   - [promptAssembler.ts](../src/domain/promptAssembler.ts) 取消历史 `<cw_read>` 次轮静默折叠，改为默认完整保留近期 N 轮查阅全文（可设无上限）+ 气泡一键手动折叠/展开；
   - 顶栏/抽屉透明展示输入估算 Token 与生效 `max_tokens`；支持工作台独立设置可选的「写卡单次最大输出 Token 覆盖值」（不污染宿主外层 RP 预设）；在 [chatCompletionChannel.ts](../src/services/chatCompletionChannel.ts) 检测 `finish_reason === 'length'`，亮起截断提醒横幅并提供「▶️ 一键续写」。
2. **7 层波动率升序拼装 + 8 个专项职责积木 + 6 份 `<cw_read>` 内置手册**：
   - 上移纯静态 `Protocol Guide` 至 `residentCardCatalog` 之前锁定 API Prefix Cache；常驻世界书目录补齐 `order`、次词与互斥组摘要；
   - 扩展 `<cw_read>` 支持 `target="manual"` 零延迟读取 6 份内置手册（支持 UI 查看与用户自定义覆写）及 `target="archived_history"` 回查归档对话原话；
   - 安全无损升级 `updatedAt === 1` 未手改旧内置积木，100% 保护用户已修改积木并提供对比/同步入口。
3. **可编辑「制卡经验配方库（Authoring Blueprints）」架构（出厂留白，实战沉淀复用）**：
   - 在持久化配置与备份迁移管线中新增 `authoringBlueprints`（初始为空，不预塞空中楼阁假配方）；
   - 支持手动新建/自由编辑配方，以及「📦 从当前绑定卡/会话提炼经验配方」（自动剥离角色专名，抽取出模块切分、槽位与触发组合草稿供编辑入库）；
   - 对话输入栏上方提供轻量配方选择器，选中后直接挂载至当前会话 `after_history`（Slot 6）。
4. **放开老卡全字段 + 官方世界书全参数 + 气泡「一键写入酒馆」**：
   - 放开 `name / personality / scenario / mes_example / system_prompt / post_history_instructions / depth_prompt / tags` 的 `<cw_patch>` 更新支持；
   - 补齐官方世界书全部字段（含 `matchPersonaDescription` 等 6 个扫描源开关、`sticky/cooldown/delay`、`delayUntilRecursion`、`outletName`、`triggers` 及下划线字段名兼容）；
   - 未绑定主世界书时支持随补丁自动创建并绑定同名专属主世界书；在含 `<cw_patch>` 的聊天消息气泡底部直接提供 `[⚡ 一键写入酒馆 (N项)]` + `[🔍 审阅 Diff]`（底层仍走 `AssetWriteTransaction` 自动留存回滚快照）。
5. **四态草稿本、零依赖本地资料吃入与 Diff 防偷懒缩写徽章**：
   - 草稿本支持 `Confirmed / Proposed / Open / Rejected` 四态整理与可选挂载 `Confirmed` 分区；
   - 零第三方包支持拖入 `.txt`（原生 `TextDecoder` 多编码启发式打分防中文 `GB18030/GBK` 乱码）、`.md / .csv` 及 `.docx`（原生 `DataView + DecompressionStream('deflate-raw')` 提取纯文本），前端以折叠附件卡展示；
   - Staging Diff 对长文本更新后字数跌破原长 `65%` 亮起 `⚠️ 字数缩水` 警示徽章；`<cw_patch>` 写脚本时自动剥除外层误包的 Markdown 代码围栏。

### Milestone 5B — `ST-Prompt-Template` 深度兼容、现代 `MVU_ZOD` 四件套脚手架、世界书拓扑总览、主动干跑矩阵与全卡静态体检中心

1. **`提示词模板 (ST-Prompt-Template)` 全链路兼容与 `Preset Lens` EJS 标记**：
   - `PresetLensPane` 为含 `<% ... %>` / `getPromptsInjected` 的宿主预设条目加注 `[EJS]` 徽标防误勾；
   - 干跑器、预览沙盒与静态体检全面识别官方 16 个 `@@` 装饰器及首行连续无空行规则，精准拦截会被静默吞行的拼写错误/虚构 `@@xxx` 装饰器。
2. **现代 `MVU_ZOD` 四条目标准脚手架与原生开局选线模板**：
   - 升级 [mvuScaffold.ts](../src/domain/mvuScaffold.ts) 与 [liveFloorDiagnostics.ts](../src/domain/liveFloorDiagnostics.ts)：修正 `z.boolean()` 与 `_.clamp` 默认推荐；支持官方标准四条目世界书脚手架（`[InitVar]` + 无前缀 `变量状态列表` + `[mvu_update]变量更新规则` + `@D0` `[mvu_update]变量输出格式`），完整兼容 `<JSONPatch>` 与旧版 `_.set`；升级剥离正则兼容未闭合尾部标签；提供三套多路线开局快捷模板。
3. **世界书插槽拓扑总览 + Mini-`trace` + 主动可解释干跑矩阵**：
   - [AssetsWorkspacePane.vue](../src/ui/components/AssetsWorkspacePane.vue) 新增 `[📋 列表 | 🧩 插槽拓扑]` 视图（覆盖全部 `0~7` 官方位置、蓝绿灯预算统计、`[mvu_plot]/[mvu_update]` 徽章、一键整十数 `order` 整理提案、单条目上下游触发/递归/变量引用 Mini-`trace`）；
   - 修正 [worldInfoDryRun.ts](../src/domain/worldInfoDryRun.ts) `scanDepth === 0` 假阳性 Bug，同步宿主递归/整词设置与关键词 `{{char}}/{{user}}` 宏替换；提供未激活原因明示（`Why Skipped` + 同 `group` 权重胜率 `%`）、**「全开场白冷启动触发矩阵」**与**「日常中性句防误触反证扫描」**。
4. **零 Token 全卡静态防呆体检中心（升级异步分包 [mvuPathAuditor.ts](../src/domain/mvuPathAuditor.ts)）**：
   - **World Info 静默失效**：`scanDepth === 0` 死锁、填 `keysecondary` 但 `selective === false` 副键失效、`matchWholeWords` 中英数字边界失灵、`XX档案` 人工后缀死键、绿灯空关键词、未设防递归的循环触发链；
   - **EJS 与变量结构**：含 `const/let/await` 漏首行 `@@private`、非法或夹空行的 `@@xxx` 装饰器、`@@if` 裸写未定义标识符、绿灯包裹阶段 EJS 漏激活风险、`schema.ts` 同层重复键、複合对象 `.prefault({})` 子字段漏配 `.prefault`、多阶段区间重叠/真空抽样、单分支悬空引用、状态栏漏读变量；
   - **正则安全沙盒与样式隔离**：内联 `Blob` Web Worker `1s` 硬超时防灾难性回溯（测试后立即 `terminate` 零残留）+ `$` 二次宏展开提示、显示正则↔世界书说明配对检查、易被预设剥除的 `<!-- -->` 路由注释预警、局部 `<style>` 裸全局选择器防污染与楼层 `iframe` 误用 `vh` / 根级 `absolute` 预警。
