# ST-Card-Workbench Phase 7 架构与实施规范：前置安全修复、通用专项模式（Task Profiles）、独立世界书事务与单轮多模态管道

> **跨会话执行导引（供独立编码会话直接对齐）**
> 1. **必读上下文**：开工前依次阅读 `c:\Workspace\AGENTS.md`、`c:\Workspace\workspaces\tavern\README.md`、`repos\tavern\ST-Card-Workbench\AGENTS.md` 与 `repos\tavern\ST-Card-Workbench\docs\ARCHITECTURE.md`。
> 2. **分支与工作树基线**：当前 `ST-Card-Workbench` 源码仓位于 `feat/phase6-ux-polish`（`e34dbb0`，领先 `main` `v0.6.0` 两个已推送的 UX 修复提交，根目录存在未跟踪的 `.editorconfig` / `.gitattributes`，工作区运行副本哈希与源码仓一致，既有 28 组 / 210 项单测全绿）。开工前保留已有文件，基于 `feat/phase6-ux-polish`（`e34dbb0`）切出 `feat/phase7-task-profiles`，将本规范收敛写入仓内 `docs/ACTIVE_PHASE_SPEC.md` 作为阶段契约；全部里程碑收口时同步更新 `docs/ARCHITECTURE.md`。
> 3. **工程务实与公开仓红线**：
>    - 遵循 `AGENTS.md` §3.1 个人工具务实原则：单实例闭环执行，不引入跨标签页分布式锁、后台轮询或过度复杂的审批状态机，**但任何异常路径绝不静默丢失、截断、串写或跨目标覆盖核心资产**（失败关闭 Fail-Closed，由用户刷新、重试或明确选择）。
>    - `ST-Card-Workbench` 为公开仓库：内置模式模板仅限**中立通用的工程说明文本**，严禁将私人画师串（Artist Recipe）、个人长提示词或真实资产写入源码与 `dist/`；个人完整提示词通过本规范 §2.3 的标准 JSON 导入接口存入酒馆用户存储。

---

## 1. Stage 7.0 · 前置必修（现有链路三处 P1 缺陷根治）

在合入 Phase 7 新特性前，先在现有代码基线上修复以下三处经源码核实的 P1 问题并固化回归单测（因为引入独立世界书与多模式线程后会直接放大这三处风险）：

| 编号 | 现有缺陷根因（已核实源码） | 根治契约与通过标准 |
| :--- | :--- | :--- |
| **P1-A**<br>**跨世界书误删 / 重核基线偷换目标** | 1. `AssetWriteTransaction.executeOps` 按 `forceOverwriteConflictIds` 过滤全部冲突，未区分「同目标内容变化」与「目标卡/目标书身份不符」；<br>2. `rebaselineDiffItem` 直接把 `item.targetAvatar` 与 `op.worldbookName` 改写成当前新绑定的卡/书；<br>3. `worldbook_delete` 冲突评估仅核对标题与正文，外部修改关键词/顺序未报冲突。 | 1. **硬锁身份冲突**：凡 `targetAvatar`、提案作用域（卡级 vs 独立书）、`worldbookName` 不一致，或目标资产缺失、存在 `pendingBinding` 未确认状态，**一律归为不可覆盖的身份冲突（`forceOverwriteConflictIds` 严禁放行）**；<br>2. **重核基线不改归属**：`rebaselineDiffItem` 仅在提案原归属目标与当前已加载目标身份完全一致时刷新内容基线，严禁篡改 `targetAvatar` / `targetScope` / 已绑定的 `worldbookName`（换绑 B 书后旧 A 书提案保持挂起，待切回 A 书或手动移除，B 书写请求恒为 `0`）；<br>3. **删除全字段基线**：`worldbook_delete` 基线核对覆盖完整条目有效字段指纹（标题、正文、常驻/选择策略、主次关键词、位置、深度、角色与顺序）。 |
| **P1-B**<br>**发送准备期（Pre-Flight）异步切线程串写** | `sendUserMessage` 在 `await runPromptPipelineAsync`（宿主异步 Token 计数）及超限弹窗交互**之后**，才在 `executeSend` 中读取当时的 `activeThread.value` 并清空当前 `draftInput`；而 `selectThread` 等切换动作未使在途 Pre-Flight 失效。 | 1. **首行同步快照锁定**：在 `send / regenerate / continue` 的首个 `await` 之前，同步锁定本次任务的 `preFlightSeq`、`originThread` 引用、`originStorage`、有效模式快照、预分配的 `turnRootUserMessageId` 及当次提交的输入与附件副本；<br>2. **切换即失效**：`selectThread`、`createThread`、`deleteThread`、`switchStorage`、`stopGeneration`、`loadFromCurrentStorage` 与 `dispose` 均递增 `preFlightGenerationSeq` 使在途准备任务立即作废（即使 `A → B → A` 切回也不复活旧准备任务）；<br>3. **按线程隔离草稿**：未发送的输入文本与待发附件按 `threadId` 保存在内存草稿映射中；切换线程后旧准备任务零请求发出，新线程对话与输入草稿纹丝不动。 |
| **P1-C**<br>**代码块 / 示例文本误触发真实协议** | `protocolParser` 使用全局正则直接在完整回复字符串上扫描 `<cw_read>` 与 `<cw_patch>`，模型在 Markdown 代码围栏或行内代码中举例展示协议时会被当成真实指令执行自动二跳。 | **非可执行区间屏蔽**：在原文坐标系上先识别并排除所有非可执行区间（前导推理块、顶层 Markdown 代码围栏 ```` ``` ```` / `~~~`、行内反引号代码段、Markdown 引用行 `>` 及其他业务标签内部；同时保留**顶层合法 `<cw_read>/<cw_patch>` 标签内部**用 ```` ```json ```` 包裹 JSON 载荷的既有兼容）。仅顶层可执行区的闭合协议块可触发查阅或提案，代码示例场景恒只有首轮 1 次请求。 |

---

## 2. 子系统契约一：通用专项模式（`TaskProfile`）、上下文隔离与线程归属

```mermaid
flowchart TB
  subgraph Profile["模式层 (TaskProfile)"]
    P1["bindingKind: character_card | standalone_worldbook | unbound"]
    P2["上下文继承策略 + Slot 2 顶层指令 + 本地欢迎卡"]
    P3["protocolPolicy (仅允许在 bindingKind 能力上限内收窄)"]
    P4["outputParserId (纯只读结构化视图注册表)"]
  end

  subgraph Pipeline["出站请求管道 (对任意预设/脚本正交透明)"]
    O1["S1~S4 确定性组装 (历史零图片回带 + 原始用户消息 ID 锁定)"]
    O1 --> O2["事件 Hook 期 (100% 纯 string + 唯一图片锚点)"]
    O2 --> O3["sendRequest 前严格水合 (校验锚点唯一且归属原 user 消息，否则 Fail-Closed)"]
  end

  subgraph Incoming["入站原文区间投影层 (零落盘篡改)"]
    I1["原文与原生 reasoning 原样落盘"] --> I2["ResponseEnvelopeNormalizer (输出原文有效正文区间 [start, end) 与屏蔽区间)"]
    I2 --> I3["按原文区间去重的协议扫描 (<cw_read>/<cw_patch>) & 可插拔 OutputParserRegistry"]
  end

  Profile --> Pipeline
  Pipeline --> Incoming
```

### 2.1 `TaskProfile` 领域模型与能力上限矩阵（保持 `schemaVersion: 1` 向后兼容）

- **配置持久化与种子对账**：在 `WorkbenchConfigDocument` 中扩展 `taskProfiles?: TaskProfile[]` 与 `seededBuiltinProfileIds?: string[]`。首次加载自动注入 3 个通用内置模板；用户编辑后保留自定义内容（支持在 UI 一键恢复内置默认）；用户删除非默认内置模板后绝不静默复活；默认写卡模板 `builtin_profile_card` 的 `id`、`bindingKind: 'character_card'` 与核心能力受保护不可删除。
- **核心字段职责**：
  - `id`、`name`、`badge?: string`、`description?: string`、`builtin?: boolean`、`order: number`、`updatedAt: number`
  - `bindingKind: 'character_card' | 'standalone_worldbook' | 'unbound'`
  - `systemPrompt: string`：非空时作为独立工作台自有 `system` 段注入 **Slot 2（History 之前）**（在 `full` 兼容模式下享受与既有工作台自有段同等哨兵保护，防止被宿主预设 EJS 误渲染）。
  - `inheritGlobalCardContext: boolean`：**完整全局写卡上下文继承开关**（替代仅控制 `before_history` 的半截开关）：
    - 默认写卡模式为 `true`（完整保留全局 `before_history / after_history / post_user` 三处积木及其快捷胶囊、Slot 4a 已确认草稿本、Slot 6a 线程制卡经验配方）；
    - 局外专项模式默认为 `false`（**一次性隔离全部三处全局写卡积木、全局已确认草稿本、制卡经验配方及全局积木快捷胶囊**，彻底杜绝写卡指令串入生图或世界书提炼；同时始终保留用户主动选择的 `Preset Lens` 预设条目、线程兼容等级 `compatLevel` 与用户个人独立自定义快捷指令）。
  - `greeting?: string`：新建该模式会话时在消息流顶部展示的**本地只读欢迎卡（零 Token UI 投影）**，严禁拼入发往模型 API 的 `messages[]`。
  - `protocolPolicy: 'card_full' | 'worldbook_only' | 'manuals_only' | 'none'`
  - `outputParserId: 'none' | 'worldbook_toolbox' | 'image_prompt' | 'labeled_sections'`
  - `outerContentTags?: string[]`：可选的外层正文容器标签名列表（仅允许合法 XML/HTML 标识符名称，硬性禁止填写 `cw_read`、`cw_patch` 或推理标签名）。
  - `quickPrompts: QuickPromptCapsule[]`：模式专属快捷指令胶囊，排序与隐藏偏好键采用 `profile:<profileId>:<capsuleId>` 独立命名空间，与 `pack:*`、`custom:*` 互不干扰。

- **统一能力边界矩阵（UI、模型协议、解析卡片、提案队列与写入事务共用同一份判定函数）**：

| 线程状态 | `protocolPolicy` 合法上限 | 模型 `<cw_read>` 可读范围 | 提案生成与宿主写入权限 |
| :--- | :--- | :--- | :--- |
| **写卡模式 · 未绑卡** | `'manuals_only'` / `'none'` | 内置手册、本线程归档历史 | 零宿主资产写入，保持自由讨论 |
| **写卡模式 · 已绑卡** | `'card_full'`（兼容讨论/改卡切换） | 当前绑定卡、主世界书、手册、归档 | 按讨论/改卡态审阅写入当前卡与主世界书 |
| **独立世界书 · 未选书** | `'worldbook_only'` / `'manuals_only'` / `'none'` | 内置手册、本线程归档历史 | 可对话提炼与复制；用户点「转为写入提案」时弹窗选书/建书，取消则零入队 |
| **独立世界书 · 目标就绪** | `'worldbook_only'` / `'manuals_only'` / `'none'` | **该目标世界书目录与条目**、手册、归档 | 仅接受针对**该书**的 `worldbook_add / update / delete` 提案与手动编辑；零角色卡接口调用 |
| **纯局外模式 (`unbound`)** | `'none'`（默认）或 `'manuals_only'` | 默认关闭（或仅手册与本线程归档） | **绝对禁止任何宿主资产写入**，输出解析卡仅提供结构化复制 |

> **铁律**：`bindingKind` 决定能力硬上限，`protocolPolicy` 只能收窄不能越权，`outputParserId` 只产出一个纯只读结构化视图、不拥有任何写权限；任何越权组合在模式保存、JSON 导入与备份恢复时一律拦截报错。免绑角色卡线程（`standalone_worldbook` 与 `unbound`）调用宿主宏桥接与历史正则桥接时，`boundCardName` 恒传空/中立占位，严禁将宿主主聊天当前打开的 RP 角色名带入局外会话。

### 2.2 线程模式归属、缺失保护与 `protocolPolicy: 'none'` 解耦

1. **创建即定型（首版不支持已有线程跨 `bindingKind` 切换）**：
   - 线程创建时确定 `profileId` 与对应的连接目标槽位（`boundCard` 或 `boundWorldbookName`）；已有线程可在同类型内换卡或换独立书，需跨类型时直接新建会话，避免复杂的异构提案与草稿迁移状态机。
2. **严格的旧线程回退 vs 异常只读保护态**：
   - **合法老线程回退**：仅当线程既无 `profileId`、也无 `boundWorldbookName`（纯 Phase 1~6 存量线程）时，无缝归一化为 `builtin_profile_card`。
   - **缺失模式 / 矛盾绑定保护（禁止静默回退写卡模式）**：若线程显式记录的 `profileId` 已被用户删除，或文档同时含有 `boundCard` 与 `boundWorldbookName`、或绑定数据与模式 `bindingKind` 矛盾：完整保留线程全部消息、草稿与待审提案供阅读、复制与导出，但将该线程置为**「模式待修复只读保护态」**（阻塞发送与资产写入），在顶栏提供一键「绑定到匹配的同类型模式」或「新建匹配模式」入口，修复前绝不静默套用写卡模式污染上下文。
   - **删除与编辑防护**：在 `设置 → 模式` 删除自定义模式前，若统计到现有线程索引引用了该模式，明确展示受影响会话数并执行两步确认；编辑保存已有模式时禁止修改其 `bindingKind`（需不同绑定形态时使用「克隆为新模式」）。
3. **`protocolPolicy: 'none'` 完整关闭协议痕迹并保留普通续写**：
   - 当模式为 `'none'` 时，预览、发送、重生成、续写及超限重组装全路径同步关闭：Slot 3 协议说明、折叠附件提示语中的 `<cw_read>` 指引、截断续写提示语中的协议闭合指令、以及历史 `<cw_patch>` 压缩，且流结束后不触发协议扫描。
   - 解耦 `GenerationRunner` 中 `continuationScope` 的写入位置：即使 `protocol` 关闭，截断回复仍照常写入含 `(profileId, avatar, boundWorldbookName, authoringMode)` 的 `continuationScope`，保障纯文本长回复（如长生图方案或设定）被 `max_tokens` 截断后依然可以安全点击「继续生成」。

### 2.3 确定性 JSON 导入导出与整站备份合并契约

单模式/模式库导入导出统一使用信封 `format: 'st-card-workbench-profiles'`（`schemaVersion: 1`，兼容单对象与 `profiles` 数组，全包预校验通过后才落盘，错误精确到字段路径）：
- **同 ID 导入保护**：单独导入模式 JSON 时，若目标 `id` 已存在但 `bindingKind` 与现有模式不同（或试图篡改 `builtin_profile_card` 的绑定类型），直接拒绝覆盖并提示另存/克隆，防止存量线程立即失配。
- **整站备份与存储迁移闭环**：`WorkbenchConfigDocument.taskProfiles`、`seededBuiltinProfileIds`、线程的 `profileId` / `boundWorldbookName`、消息的 `imageAttachmentsMeta` 及提案目标作用域必须完整贯穿常规持久化、生成期落盘、重载、`exportWorkbenchBackupJson`、`parseWorkbenchBackupJson`、`mergeWorkbenchData` 与 `IndexedDB ↔ ServerFiles` 迁移。整站备份合并恢复（`mergeWorkbenchData`）若遇到同 `id` 但 `bindingKind` 不同的冲突模式，保留本地现有模式定义，将备份中的冲突模式重映射为新 `id` 并同步修正该备份包内关联线程的 `profileId`，做到零数据丢失且幂等不重复创建。

---

## 3. 子系统契约二：原文区间映射净水、无偏移续写与零请求转提案

### 3.1 `ResponseEnvelopeNormalizer`（原文坐标区间投影，零落盘篡改）

`WorkbenchMessage.content` 与 `reasoning` 始终按模型原始返回原样落盘。净水层以**本轮启动时锁定的模式与宿主配置**对 `rawContent` 计算纯只读视图，返回 **`{ cleanSliceRange: [start, end), maskedRanges: Array<[from, to]>, inlineReasoning?: string, cleanBody: string }`**（始终维护与 `rawContent` 的精确字符偏移映射）：

1. **宿主推理模板优先 + 安全的前导思维链切分**：
   - 优先读取宿主 `powerUserSettings?.reasoning`（非空的 `prefix / suffix`），结合标准推理标签（`think / thinking / thought / reasoning / reflection / cot`）识别消息**前导位置**的闭合推理块。
   - **前导孤立闭合标签的严格安全条件**：针对预设尾置 `<think>` 预填充导致响应无开标签、直接以 `思考内容...\n</think>\n正式正文` 返回的场景，仅当该孤立闭合签位于顶层（不在代码围栏 ```` ``` ```` / `~~~` 或行内反引号内）、早于任何有效协议块或结构化成品段（`<cw_read>` / `<cw_patch>` / `<Type_Name>` / `【配置建议】` / `【正面提示词】`），**且闭合签之后确实存在非空正式正文**时，才将其切分为 `inlineReasoning`；若闭合签后无正文则保留全文展示，绝不把正文吞空。流式生成尚处于未闭合前导推理块内时，可执行区暂为空。
   - 当原生 `message.reasoning` 为空而切分出 `inlineReasoning` 时，UI 气泡将其折叠进顶部思考抽屉（点编辑时仍编辑完整原始 `content`）。
2. **受控的外层正文容器解包**：
   - 在前导推理块之后，仅对合法的外层容器标签（默认 `content / response / final_output` + 当前模式的合法 `outerContentTags`）执行最外层成对包裹解包或流尾断流补全残留尾签（如末尾孤立 `\n</content>`）剥离，通过原文偏移区间记录边界，绝不触碰 `<Item_xxx>` 等业务正文标签。

### 3.2 按原文区间识别续写增量（彻底消除净水偏移漏判）

- **替换旧的 `previousContentLength` 纯长度跳过逻辑**：`GenerationRunner` 在 `startContinue` 续写时，记录续写前在**原文坐标系**中已闭合处理过的协议块原文区间 `[rawStart, rawEnd)`。续写完成后，净水与非可执行区屏蔽仍在完整原文坐标系上运行，仅提取**尚未处理过的新闭合顶层协议块**。
- **反重放红线**：无论前导 `<thinking>` 有多长、协议块是否恰好跨截断点闭合，均不漏判、不重放；用户此前对同消息旧提案做出的「已写入 / 手动微调 / 移除」决定绝不因续写被覆盖；停止、报错、编辑历史消息或事后切换酒馆预设仅更新 UI 展示，**严禁从历史消息重放执行任何协议指令**。

### 3.3 可插拔 `OutputParserRegistry` 与纯本地零请求转提案

解析器统一注册于 `OutputParserRegistry`（内置 `'none'`、`'worldbook_toolbox'`、`'image_prompt'`、`'labeled_sections'` 四个插件），仅输出只读结构化数据：

1. **纯本地零模型请求转提案 & 两条填入路径统一**：
   - `worldbook_toolbox` 解析卡上的 **`[➕ 转为世界书写入提案]`** 与 **`[✏️ 填入世界书编辑器]`** 均直接使用本地解析出的完整 `<Type_Name>` 正文与标准化配置对象，**零额外 LLM 请求**（严格区别于旧菜单截取 1500 字调模型的「整理为提案」）。
   - **共用标准化映射与表单补齐**：两条路径共用同一套字段转换器，并同步补齐 `WorldbookEntryEditor` 表单与快速填入通道对 `sticky / cooldown / delay` 等字段的完整携带；对于解析器无法确定枚举值的自由文本配置项，在卡片与提案备注中显式提示人工核对并保留原文说明。单条回复若检出多个独立 `<Type_Name>` 成品块，按块分别渲染独立操作卡；结构边界歧义无法拆分时仅开放复制，不盲目拼装提案。
   - **幂等与防丢保护**：同一消息同一成品块若已存在待审或已应用的等价提案，再次点击直接定位/提示已有结果，不重复入队；点击「重新生成」替换某条助手回复前，若该回复关联的待审提案已被用户手工修改过，保留用户改过的提案不静默丢弃；该本地解析卡仅生成**新增条目（`worldbook_add`）**提案（更新或删除已有条目必须走拥有明确目标 `uid` 的提案或编辑器，严禁按条目标题猜测覆盖）。
2. **精确字段默认值与工具箱双源长度提示**：
   - **防递归默认值边界**：保持工作台底层 `createDefaultWorldbookEntry` 的 `excludeRecursion: false, preventRecursion: false` 原状不变，避免影响既有写卡行为；仅在 `worldbook_toolbox` 解析器将世界书提炼成品的 `"默认即可 / 无特殊要求"` 映射为新条目时，按该专项模板策略显式置为 `excludeRecursion: true, preventRecursion: true`（并在界面注明）；常规更新操作对未声明字段一律保持原条目现值，严格区分「未提供 / 明确清空 / `0` / `false`」。
   - **工具箱资料卡兼容性提醒**：`【酒馆工具箱资料信息】` 复制卡保留全文展示与完整复制，同时按 `tavern-toolbox` 真实双端约束提供非破坏性字数提醒：`名称` 超过 `80` 字提示工具箱服务端同步上限（本地上限 `120` 字）、`类型 <= 60` 字、`简介` 超过 `160` 字高亮提醒、`描述` 超过 `20,000` 字提醒、`标签` 归一化为逗号分隔单行并在超过 `16` 项或单项超 `32` 字时提醒。
3. **`image_prompt` 与 `labeled_sections` 插件**：
   - `image_prompt` 稳定提取预设/编辑模式徽章（含 `Img2Img / Inpaint / Focused Inpaint`）、Base Prompt、Negative Prompt（`无` 置灰）、Multi-Character 独立角色子块与建议设置胶囊，提供分块一键复制。
   - `labeled_sections` 为用户自定义局外模式提供通用的 `【段落标题】` 分块一键复制能力。

---

## 4. 子系统契约三：独立世界书原生事务、快照备份与只读素材摘取

### 4.1 独立世界书原生资产模型（不伪造虚拟角色卡）

1. **真实世界书目标与共用风险透明化**：
   - 为独立世界书定义显式资产状态与快照类型（记录真实 `worldbookName`，内部快照键采用 `wb://<worldbookName>` 隔离命名空间，**绝不伪造空壳 `RawCharacterCard` 对象**）。
   - 角色卡主世界书与独立世界书线程若指向宿主同一个世界书文件，各自独立维护工作台快照，并在选书、写入确认及快照回滚界面醒目展示**确切世界书名、受影响条目及回滚整书覆盖范围**，同时提示“该世界书可能同时被角色卡或全局挂载引用；若刚在酒馆原生世界书面板手动改过该书，请确认酒馆已保存后再刷新写入”（不遍历全库角色卡，也不侵入接管宿主原生保存定时器）。
   - **缺失书保护**：若线程已指定 `boundWorldbookName`，但加载时宿主该书被删或改名，**保留原 `boundWorldbookName` 并标记 `missing`**，展示明确的重试、重新选书或新建同名书入口，绝不当作“从未选过书”静默跳过。
2. **锁内重读、完整保留与异常未确认态闭环**：
   - 独立世界书的手动编辑保存、提案应用、新建绑定与快照回滚统一走 `AssetWriteTransaction` 全局单飞互斥锁，全程零 `/api/characters/*` 请求。
   - 写入前在锁内重读 `/api/worldinfo/get`：新增校验目标书与 UID 分配，更新核对被修改字段基线，删除核对完整条目有效指纹，回滚核对整书指纹；整书保存必须 100% 原样保留未触及条目、条目内未知扩展字段与世界书顶层元数据。
   - 新建独立世界书时，先重读宿主世界书名称列表确认书名真实存在，再核对内容指纹（防止宿主对不存在的书名返回空条目假象）。若写入请求已发出但回读失败，或书已创建成功但线程绑定保存失败，保留目标书名、预期指纹与未确认提示状态（`UNCONFIRMED_READBACK_PREFIX`），刷新核实前拦截重复新增。
3. **快照备份、合并恢复与存储迁移全链路适配**：
   - 扩展 `SnapshotRepository`、`packTransfer.ts`（更新 `parseSnapshotBackupBundle` 以显式支持独立世界书快照结构，严格校验快照类型与真实书名归属，拒绝跨类型、跨书或缺失目标的伪造记录）、`assetMerge.ts` 与 `AssetTransferService`。
   - 常规写入维持每本独立世界书 **1 份锁定初始基线 + 最多 12 份滚动快照**；备份合并恢复时先完整合并双方不重复历史快照（超额部分在下次常规新写入时再按滚动上限自然淘汰，不在导入恢复瞬间静默丢弃历史备份）。

### 4.2 只读酒馆素材摘取器（`摘取酒馆素材`）

- 输入框工具栏提供按需懒加载的只读摘取弹窗，支持检索任意角色卡字段或任意世界书条目（清晰展示来源名称与字数统计，仅读取用户勾选内容）。
- 异步读取返回时严格校验发起时的 `originThreadId`；摘取结果作为发送时的静态 `ReferenceDocAttachment` 文本副本随线程持久化、备份与折叠查阅——**绝不改变当前线程绑定目标，也绝不执行素材内部的宏、EJS、脚本或 `<cw_read>/<cw_patch>` 示例标签**。

---

## 5. 子系统契约四：单轮即焚多模态识图（严格按原始用户消息锚定 & Fail-Closed）

### 5.1 有界解码预算、未发送/已发送状态分离与内存上限

1. **安全解码与转码门禁**：
   - 支持粘贴、拖放、文件选择及**仅发图片（无手写文字时在界面与组装层使用极简中性占位说明）**，单轮最多 4 张。
   - **先验头再解码**：完整图像解码前先校验原文件字节上限（如 `<= 20 MiB`）、栅格头宽高与最大像素总量（防止超大畸形图撑爆内存），限制并行转码数；经 `<canvas>` 等比缩放（长边 `<= 1536px`）重编码为 WebP/JPEG 后二次核对输出格式与字节上限（单图 `<= 1.5 MiB`），同时剥离原图 PNG 元数据块。工作台关闭时立即中止未完成的转码任务并释放临时 `ObjectURL`。
2. **未发送草稿 vs 已派发轮次严格隔离**：
   - 发送前取消、超限弹窗取消、或水合校验失败时，**完整保留当前输入框文字草稿、待发图片及上一轮有效热缓存**。
   - 请求真正派发后：落盘 `ThreadDocument` 仅保存轻量 `imageAttachmentsMeta`（**历史文件、备份包、预览文本与错误日志中严禁出现 Base64 数据与内部随机锚点**）；实际图片 Data URL 存入带**全局总字节上限**的内存活跃轮次缓存（单线程仅保留最新已派发轮次，跨线程超出总容量时按 LRU 淘汰非生成中线程的旧图；删除消息、切存储、恢复备份、发出下一轮新消息或 `dispose` 时同步清理）。
   - **旧图已释放时的显式确认**：当用户对历史轮次（或重开工作台后内存图已释放的轮次）点 `重新生成` 或 `继续生成` 时，若检测到该轮原有 `imageAttachmentsMeta` 但内存原图已释放，**弹窗明确提示“原轮次内存图片已释放，请重新附图或确认改按纯文本执行”，绝不静默用无图请求覆盖原回复**。
3. **上下文 Token 预算一致性**：
   - 预览、宿主精确文本计数、超限重算、续写与 `<cw_read>` 二跳均统一计入当轮活跃图片的估算 Token 开销一次；超限折叠策略（`fold_reads_and_attachments` / `recent_turns`）**绝不裁剪掉当前挂载图片的原始用户消息或待续写目标消息**。

### 5.2 按原始用户消息 ID 严格水合与 Fail-Closed 边界（废除盲猜尾条 `user`）

1. **严格绑定 `turnRootUserMessageId`**：
   - 首发、重生成、续写与 `<cw_read>` 自动二跳（二跳时列表最后一条 `user` 是查阅回填而非用户原话！）均严格根据本轮锁定的 **`turnRootUserMessageId`** 在组装层将一次性随机锚点植入**该条原始用户消息**，绝不向最后一条 `user` 消息盲猜挂载，也绝不凭空补造额外 `user` 消息。
2. **Hook 期纯字符串 + `sendRequest` 前唯一性硬校验（Fail-Closed）**：
   - 复用现有兼容等级（仅 `full` 触发宿主 `prompt_ready / settings_ready` 事件 Hook；`isolated / standard / full` 三个等级均在同一终态出口执行单次多模态转换）。Hook 执行全过程 `messages[].content` 100% 为纯 `string`。
   - 在 `sendRequest` 发出前核验 `payload.messages` 中的当次随机锚点：**锚点必须且只能出现 1 次，且所在消息必须仍为 `role === 'user'`**。
   - **一旦锚点丢失、被脚本复制出多份、所在消息角色被改成非 `user`、或宿主连接在异步期间被切离 Chat Completion**：**立即中止本次发送（0 网络请求）**，保留用户输入与图片草稿，明确提示冲突原因并引导用户切换兼容等级（如改用 `standard`）、调整预设脚本或确认改发纯文本——**严禁自动降级无图重发或自动切连接**。
3. **如实界定第三方传输脚本与上游接口边界**：
   - 预览抽屉清晰区分「工作台组装内容」与「经宿主 Hook 处理后的最终发送结构」（仅展示图片归属角色、张数、分辨率与水合状态）。
   - 明确兼容边界：工作台可保证交付给 `ChatCompletionService.sendRequest` 的多模态消息无 `[object Object]` 污染（已验证与「输出流监视助手 v2.4.0」默认配置协同正常）；但其他未知全局 `window.fetch` 脚本仍可能在更底层改写请求，且上游 Gemini / Vertex 接口在「多模态附图 + 尾置 `assistant` 预填充」并存时会返回 HTTP 400——捕获此类上游报错时原样保留草稿并给出可读诊断提示（建议移除尾置预填充或启用预填桥接），不把普通请求伪装成续写，也不修改宿主或其他扩展代码。

---

## 6. UI 动态收束与按需懒加载契约

1. **薄入口与懒加载预算**：`dist/index.js <= 15 KB` 薄外壳保持不变；新增的 `TaskProfilesPane`（`设置 → 模式`）、`AssetExcerptModal`（`摘取酒馆素材`）、独立世界书选择器与图片压缩模块均按需动态加载，零独立 `.css` 产物。
2. **跨模式布局与试演逃生通道保护**：
   - `unbound` 模式默认临时收起右栏进入专注对话，**切回 `character_card` 或 `standalone_worldbook` 线程时自动恢复用户此前的分栏展开状态与比例**（不覆写全局持久化分栏偏好）。
   - 移动端（`< 1024px`）切入隐藏了 `资产 / 预览 / 试演` 的专项线程时，若当前停留在不可用页签，自动平滑切回 `对话` 页签。
   - **试演返回入口常驻保护**：若当前浏览器存在尚未退出的角色卡实况试演书签（`auditionReturnBookmark` / `foreignActiveAudition`），即使当前切换到隐藏了 `试演` 页签的独立世界书或纯局外线程，顶栏状态条仍照常展示「一键退出试演返回原聊天」横幅，杜绝试演入口被隐藏。

---

## 7. 四阶段渐进交付顺序与验收门禁

请编码会话严格按以下四个子阶段顺序推进，每完成一阶段均跑通 `vue-tsc` + Vitest 回归后再进入下一阶段：

| 阶段 | 交付范围 | 必测关键正例与反例 |
| :--- | :--- | :--- |
| **Stage 7.0**<br>**前置 P1 修复** | 修复 §1 的 **P1-A（跨书误删/重核偷换目标/删除全字段基线）**、**P1-B（Pre-Flight 切线程串写）**、**P1-C（代码块示例触发二跳）** | **反例**：A 书删 UID 3 换绑同有 UID 3 的 B 书后点强制覆盖与重核基线，B 书零改动；Token 计数挂起期 `A → B` 及 `A → B → A` 零串写零清草稿；代码块与行内代码含 `<cw_read>` 仅发 1 次请求 |
| **Phase 7A**<br>**模式底座与纯文本解析** | `TaskProfile` 存储/种子对账/JSON 导入导出、全局写卡上下文完整隔离、缺失模式只读保护、原文区间 `ResponseEnvelopeNormalizer`、无偏移续写、`image_prompt` / `labeled_sections` 解析卡、`设置 → 模式` 面板与 UI 动态收束 | **反例**：开齐全局 `after_history / post_user` 积木、已确认草稿与配方后切生图线程验证零泄漏；删除被引用模式后旧线程进只读保护不静默回退写卡；同 ID 异 `bindingKind` 导入被拦截；`protocolPolicy: 'none'` 下截断普通续写正常；超长前导 `<thinking>` + 预填孤立 `</think>` + 跨截断点闭合协议不漏不重放 |
| **Phase 7B**<br>**独立世界书与素材摘取** | 独立世界书原生状态与 `wb://` 快照模型、备份/恢复/迁移兼容、`worldbook_toolbox` 解析卡、纯本地零请求转提案与表单 `sticky/cooldown/delay` 补齐、只读角色卡/世界书素材摘取器 | **反例**：独立书与某角色卡共用同一本书的提示与快照回滚；外部仅改关键词后删除报冲突；新建书回读失败防重复创建；已有独立书缺失保留原书名不静默重置；同消息重复点转提案幂等；重生成不丢用户已改提案；素材内含宏与 `<cw_patch>` 示例绝不执行；跨 `ServerFiles ↔ IndexedDB` 迁移与整站恢复保留独立书快照 |
| **Phase 7C**<br>**单轮多模态与最终联调** | 客户端先验头有界图片转码、单轮总容量上限热缓存、原始用户消息 ID 严格锚定、Hook 后 Fail-Closed 水合、旧图释放重生成确认提示、本地酒馆全流程实测与 `docs/ARCHITECTURE.md` 收口 | **反例**：`<cw_read>` 二跳末条 `user` 为查阅回填时图片仍精准挂在首条原用户消息；Hook 脚本删锚点/复制双锚点/改非 `user` 角色时 Fail-Closed 零请求并保草稿；`recentTurnsLimit: 0` 不裁掉当轮带图消息；下一轮发送与落盘 JSON 零历史图数据；关闭工作台立即终止未完转码；核验 `dist/index.js <= 15 KB`、`robocopy /MIR` 同步干净及 `check-privacy.mjs` 0 命中 |
