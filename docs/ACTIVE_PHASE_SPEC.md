# Active Phase Specification — Phase 3: Modern MVU (Zod) Studio, Card Script IO & Live Widget Sandbox Preview

> **交接定位**：本文档是 **Phase 3** 的唯一有效实施契约，基于 `main` 已完成的 Phase 1–2 基线演进。开始编码前请先通读 [AGENTS.md](../AGENTS.md)（特别是 §3 务实尺度、中等颗粒度规范与按需懒加载预算）及 [docs/ARCHITECTURE.md](ARCHITECTURE.md)。
>
> **活文档收口规则**：Phase 3 在特性分支完成验证并获准合入 `main` 时，须将落地子系统与契约并入 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 的 `Current Implemented Baseline`、将 Phase 3 状态更新为 `Completed`，并在合入时移除本文件，保持仓库内无过期阶段说明。
>
> **已核实宿主与生态行为**：§2.1–§2.2 中标注「已核实」的条目均基于对 SillyTavern、JS-Slash-Runner（酒馆助手）及官方 `MagVarUpdate` / `MVU_ZOD` 源码与教程的逐行核查，是选型依据；实现时不要回退到被否决的有损路径，也严禁将第三方脚本产物（尤其是 PolyForm 非商业许可代码）直接拷贝内置到本公开仓库中。

---

## 1. 阶段目标与边界

### 1.1 核心目标
在 Phase 2 单卡无损资产读写与暂存 Diff 底座之上，打通**「插槽提示词驱动 → 卡级脚本无损读写与现代 `MVU_ZOD` 动态导入脚手架 → 任意深度嵌套 Zod 变量树双视图与跨资产路径体检 → 状态栏/微界面隔离沙盒实时预览（支持直接叠加待审 Diff 预览与一键报错回传修改）」**的闭环，无需切出工作台开卡实跑即可完成变量体系与状态栏/微界面制作。

### 1.2 纳入范围（In Scope）
1. **卡级酒馆助手脚本读写与大脚本防误改保护（`data.extensions.tavern_helper`）**：
   - 将 Phase 2 只读的卡级脚本升级为支持**可视化增删改查、启停排序与 `<cw_patch>` 结构化提案**（严格限定目标角色卡局部作用域，严禁触碰全局脚本或预设脚本）。
   - **复杂/压缩大脚本保护**：对超出体积或单行压缩阈值的外部打包产物脚本（如 `> 25 KB` 或平均行长符合 minified 特征）默认标记为**「受保护大脚本（只读锁定）」**，阻止 AI 盲目整段重写；提供当前会话内的**「手动解锁编辑与提案」**开关。
2. **官方远端动态导入的现代 `MVU_ZOD` 一键脚手架与老卡迁移口子**：
   - **不内置死版本**：脚手架生成的角色卡脚本采用酒馆助手原生支持的 **ESM 远端 URL `import`**（默认浮动跟随官方 Git 仓库最新构建，支持切换常见 jsDelivr 镜像域名，并提供可选「查询远端当前最新 Commit SHA 并锁定版本」按钮防未来上游破坏性变更；本仓库零内置第三方 bundle）。
   - **一键成套生成（走 Staging Diff 审阅或一键事务落盘）**：配齐 `MVU` 加载脚本、`registerMvuSchema(Schema)` 变量结构脚本、主世界书 `[InitVar]` 初始值条目（默认关闭发送，YAML/JSON）与 `D1` 变量状态及 `<UpdateVariable>` 更新规则条目（覆盖 `_.set` / `_.add` / `_.assign` / `_.remove` 与 `{{format_message_variable::stat_data}}`）、以及卡级局部正则（剥离 `<UpdateVariable>`、`<StatusPlaceHolderImpl/>` 不发送给 AI、`[界面]状态栏` 显示替换）。已存在同类条目/脚本时按职责识别更新而非重复堆叠。
   - **老卡 `[InitVar]` 兼容与升级口子**：新建与脚手架一律采用 `MVU_ZOD`；遇到仅含旧版 `[InitVar]`（如 `[初始值, "说明"]` 二元数组与 `"$meta"` / `"$__META_EXTENSIBLE__$"`）的存量卡时，只读识别其变量树供路径体检与沙盒 Mock 使用，并配合内置迁移提示词插槽提供一键**「升级迁移为 `MVU_ZOD` 提案」**入口。
3. **任意深度嵌套 Zod 变量树双视图 + 轻量 EJS 辅助 + 跨资产路径体检**：
   - **树形表单 ↔ 代码双视图**：支持多层嵌套结构（如 `A -> B -> C, D` 任意层级展开、单独增删改任一子字段的类型、默认值 `.default/.prefault`、数值范围/`clamp`、枚举项、`z.record` 动态键值容器及 `.describe` 说明）与源码双向同步；对树视图子集之外的手写复杂链式表达式（如自定义 `.transform` / `.superRefine`）按**单字段不透明表达式节点**原样保留源码片段，确保同层其他常规字段仍可正常可视化编辑，绝不整文件覆盖弄丢手写逻辑。
   - **轻量 EJS（`ST-Prompt-Template`）支持**：世界书条目编辑器提供默认折叠的 EJS 常用条件片段插入助手（`<%_ if (getvar('stat_data.xxx') ...) { _%>` 结合已知变量路径补全），并在路径体检与沙盒预览中支持基础 EJS 条件展开。
   - **零 Token 跨资产变量路径体检**：静态比对 `Schema`、主世界书（`{{format_message_variable}}` / `{{get_message_variable}}` / EJS `getvar` / `[InitVar]`）、局部正则与卡内脚本中的 `stat_data.*` / `display_data.*` 路径（正确处理 `z.record` / `z.array` 动态键通配），标出未定义死路径并支持一键送入对话让 AI 生成修复补丁。
4. **专属内置插槽积木 + 状态栏/微界面隔离沙盒预览闭环（留好复杂状态栏扩展接口）**：
   - 新增/升级开箱即用的通用内置提示词积木（默认不启用，配置页与工坊面板顶栏均可一键开关，并为升级上来的存量配置安全补种一次）：**`MVU (Zod) 变量与迁移工作流`** 与 **`状态栏与微界面工坊`**（含从零做状态栏、做 `<论坛>`/`<手机>` 微界面、老卡迁移、修预览报错等快捷胶囊）。
   - 右侧工作区与移动端导航新增按需懒加载的 **`预览`** 面板：
     - 支持**「叠加待审 Staging Diff / 当前未保存草稿预览」**（无需先写入真卡或启动聊天，AI 生成提案后当场看渲染与交互效果）；
     - 支持**视口预设档位 + 自定义宽高 `px` 输入与自适应缩放**（桌面宽屏、平板、手机竖屏及任意自定义像素尺寸）；
     - 基于 Schema / `[InitVar]` 自动生成可折叠 **Mock 变量控制台**（滑块/开关/文本/动态键值实时调参，联动沙盒内状态栏刷新与 Zod 校验反馈）；
     - 捕获沙盒内脚本异常、正则错误、EJS 错误与未定义变量读取，提供一键**「带预览上下文反馈给 AI 继续改」**按钮。

### 1.3 明确不做（Deferred / Out of Scope）
- 不在浏览器内集成重型多文件 TypeScript/Webpack/Vite 打包编译器（保持单脚本源码与远端 ESM 模块工作流）。
- `[Workbench_Test]` 真实酒馆聊天自动切入与宿主 `getWorldInfoPrompt` 干跑激活透视仍归属 **Phase 4**。

---

## 2. 核心架构方向与不变量

### 2.1 卡级脚本宿主桥接与写入安全契约（无损优先）
1. **严禁调用酒馆助手写卡接口（已核实）**：
   - 酒馆助手的 `replaceScriptTrees(..., { type: 'character' })` / `updateScriptTreesWith` 会触发内部 `useCharacterSettingsStore` 监听并调用 `writeExtensionField`，后者经 `/api/characters/edit` 重建卡片且不提交 `json_data`、`system_prompt`、`post_history_instructions`，会静默清空这些高级字段与未知顶层字段。
   - **唯一写入路径**：卡级脚本与卡级初始变量统一经宿主原生 `/api/characters/merge-attributes` 写入 `data.extensions.tavern_helper`，并纳入 `verifyCardMatchesMergePayload` 写后回读强校验。
2. **三种历史存储格式兼容与 `deepMerge` 类型翻转守卫（已核实）**：
   - 读取端继续兼容三种存量形态：标准对象 `{ scripts, variables }`、旧版键值对元组数组 `[['scripts', ...], ['variables', ...]]`、以及更早的顶层扩展键 `TavernHelper_scripts` / `TavernHelper_characterScriptVariables`。
   - 写入端落盘为酒馆助手当前标准结构 `{ scripts: ScriptTree[], variables: Record<string, unknown> }`，并完整保留脚本节点上未被编辑的元数据（`id`、`button`、`data`、`export_with`、`info` 及文件夹 `icon`/`color`）：
     - 若原卡 `tavern_helper` 为数组形态，必须先执行类型翻转前置清理（遵循 `SillyTavern` `deepMerge` 对 `Array -> Object` 的已知边界），防止数组被合并为下标对象；
     - 若原卡来自旧键 `TavernHelper_scripts` / `TavernHelper_characterScriptVariables`，写入标准 `tavern_helper` 时同步以宿主 `UNSET_VALUE`（`'__@@UNSET@@__'`）清理旧键；删除 `tavern_helper.variables` 内键时同样使用 `UNSET_VALUE`。
3. **当前打开角色的内存缓存同步提示与启用状态只读检测（已核实）**：
   - 酒馆助手的 `useGlobalSettingsStore` 与 `useCharacterSettingsStore` 在内存中持有 Pinia 副本并监听回写：工作台**严禁直接篡改** `extensionSettings.tavern_helper`（会被 Pinia 下次保存覆盖），改为只读读取 `extensionSettings.tavern_helper.script.enabled.characters` 展示「该卡脚本是否已在酒馆助手启用」（未启用时提示进入该角色聊天会自动弹出启用确认，或可在酒馆助手脚本面板开启）。
   - 若写入或回滚修改了**酒馆当前正打开角色**的 `tavern_helper`，写后展示醒目非阻塞提示：在导出卡片、打开酒馆助手脚本面板或实机运行新脚本前，请先切换一次角色或刷新页面，防止酒馆助手内存旧副本回写覆盖。
4. **全面接入 Phase 2 互斥锁、子编辑器草稿隔离与快照契约**：
   - 卡级脚本与 Zod 编辑器作为独立子栏切片并入 Store 托管的 `assetEditorDraft`（`ownerKey = ${threadId}::${avatar}`）：处于未保存脏状态时严格冻结其起始冲突基线 `scriptBaseline`，其他子栏保存或外部刷新绝不冲掉未保存脚本草稿、也不推进脏脚本的冲突基线；切换/应用 Diff/回滚/重载前统一受现有未保存手稿确认守卫保护。
   - 所有新增脚本类 `StagingDiffItem` 一律打上 `targetAvatar` 与按脚本 `id` 定位的 `expectedBefore`，完整参与改名迁移、跨卡拦截、写前全保真快照与三出口冲突处理。

### 2.2 `MVU_ZOD` 脚手架、任意深度变量树与跨资产路径体检
1. **官方远端 URL 模板与可选 SHA 锁定（已核实）**：
   - 官方单脚本标准写法为两条独立角色脚本：
     - `MVU` 加载器：`import 'https://<cdn_host>/gh/MagicalAstrogy/MagVarUpdate/artifact/bundle.js';`
     - `变量结构` 注册器：`import { registerMvuSchema } from 'https://<cdn_host>/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';` + `export const Schema = z.object({ ... });` + `$(() => { registerMvuSchema(Schema); });`
   - 默认镜像域名采用 `testingcf.jsdelivr.net`（支持在脚手架面板切换 `gcore.jsdelivr.net` / `cdn.jsdelivr.net` 或自定义前缀，偏好保存在工作台配置中并随备份迁移携带）。
   - 默认生成不带固定版本号的浮动导入路径（自动跟随官方仓库更新）；同时提供可选的「锁定当前远端最新 Commit」动作（点击时实时请求 GitHub 公开 API 解析最新 SHA 生成 `@<sha>` 路径，请求失败时降级提示且不阻塞浮动模板使用）。
2. **零重型依赖的任意深度嵌套 Zod 解析/发射器**：
   - 不引入 `@babel/parser` 或 `typescript` 编译器等大体积 AST 库；采用精简确定性的括号平衡与链式调用解析器处理 `export const Schema = ...`（保留文件头尾其余自定义代码不动）：
     - 结构化支持任意层级的 `z.object` / `z.looseObject`、`z.record` / `z.partialRecord`、`z.array`、`z.coerce.number()` / `z.number()`（含 `.int()`、`.min()`、`.max()`、`_.clamp` 转换）、`z.string()`、`z.boolean()` / `z.coerce.boolean()`、`z.enum([...])`、常见 `.or(z.literal('...'))` 联合、以及任意节点上的 `.describe(...)`、`.default(...)`、`.prefault(...)`、`.optional()`；
     - **节点级降级保护**：单个字段若包含未识别的复杂自定义链式调用（如复杂 `.transform` / `.superRefine`），仅将该字段标记为 `raw_expr`（保留原始代码文本供行内编辑），其父级与兄弟节点（如 `A.B` 下的其他字段）依然保持完整树形可视化增删改能力。
3. **`[InitVar]` 识别、同步与路径一致性检查**：
   - 同时支持解析现代 `[InitVar]`（干净 YAML 或普通 JSON 键值树）与旧版 `[InitVar]`（含 `[值, "描述"]` 二元数组、`$meta`、`$__META_EXTENSIBLE__$` 的 JSON/JSON5），支持从当前 `Schema` 默认值一键生成或补全缺失的 `[InitVar]` YAML 条目。
   - 常驻卡片目录（`cardCatalogBuilder`）在检测到 `MVU_ZOD` 或 `[InitVar]` 时注入紧凑的变量路径摘要（受常驻字符上限约束），让模型在讨论与编写状态栏时准确掌握现有变量层级与类型；`<cw_patch>` 新增 `card_scripts` 操作集（新增脚本、按 `id` 整段或唯一锚点局部替换、启停/重命名、删除；拒绝写入未解锁的受保护大脚本）。

### 2.3 可扩展隔离沙盒预览架构（`PreviewSceneComposer` + `SandboxRuntimeProvider`）
为兼顾本阶段稳固落地与未来超复杂多面板/多动作状态栏扩展，预览子系统拆分为清晰的合成层与沙盒桥接层：
1. **场景合成层（`PreviewSceneComposer`）**：
   - 输入由「当前绑定卡基线资产」可选叠加「当前已勾选的待审 Staging Diff 项（或当前编辑器未保存草稿）」合成虚拟预览态，无需先落盘即可即时验证 AI 提案中的正则、脚本 Schema 与模板改动。
   - 按酒馆真实顺序对示例消息文本（内置常用带 `<StatusPlaceHolderImpl/>` 及 `<forum>` 等示例模板，可自由编辑）依次执行：适用显示正则替换（捕获单条正则异常并定位报错条目）→ 酒馆基础宏与 `{{format_message_variable::...}}` / `{{get_message_variable::...}}` 变量替换（以及世界书片段的轻量 EJS `<% ... getvar(...) ... %>` 条件求值预览）→ 识别普通内联 HTML/Markdown 与酒馆助手前端代码块（匹配含 `html>` / `<head>` / `<body` 的 ```` ```html ```` 块，`isFrontend` 语义一致）。
2. **强隔离沙盒与可扩展宿主桩（`SandboxRuntimeProvider`）**：
   - **安全铁律**：预览 `<iframe sandbox="allow-scripts">` **严禁开启 `allow-same-origin`**，确保预览代码运行在不透明源中，无法触碰宿主 `window.parent.SillyTavern`、Cookie、鉴权头或真实后端接口；所有序列化进 `srcdoc` `<script>` 的 JSON 一律转义 `<`（`\u003c`）防止闭合注入；父子通信仅走校验 `event.source === iframe.contentWindow` 与会话随机令牌的结构化 `postMessage` 通道，组件卸载或关闭工作台时立即销毁 iframe 与监听器。
   - **内置核心运行时桩 & 扩展协议槽**：在前端界面沙盒内预置 `getAllVariables`、`getVariables`、`insertOrAssignVariables`、`updateVariablesWith`、`Mvu.getMvuData`、`Mvu.parseMessage`、`waitGlobalInitialized`、`errorCatched`、`eventOn`/`eventEmit` 及轻量 DOM/路径辅助（支持按需开启外部 CDN 库加载开关以渲染依赖 jQuery/Lodash/Vue/Tailwind 的界面）；沙盒内交互修改变量时经 `postMessage` 反向同步更新工作台 Mock 变量面板并执行 Schema 校验。通信协议按命名空间动作（如变量读写、事件广播、控制台/异常上报、高度自适应、以及预留的生成/斜杠命令 Mock 拦截器注册点）模块化设计，方便后续无缝扩展复杂交互状态栏。
3. **多档视口缩放与一键问题回传**：
   - 提供预设视口（自适应全宽、桌面 `960×640`、平板 `768×1024`、手机 `390×844`）+ 自定义宽高 `px` 数值输入与容器宽度不足时的等比缩放显示。
   - 实时收集沙盒 `onerror` / `unhandledrejection`、正则/EJS 报错及读取到的未定义变量路径；点击「带预览问题反馈给 AI」即可将精简诊断上下文（含当前视口、相关报错与缺失路径摘要）填入或发送至对话，形成「提需求 → AI 出补丁 → 直接预览待审效果 → 反馈微调 → 满意落盘」的极短闭环。

### 2.4 配置演进兼容与按需懒加载预算（遵守 AGENTS.md §3.5）
1. **存量配置内置积木补种兼容**：在 `WorkbenchConfigDocument` 增加可选的 `seededBuiltinPackIds?: string[]`（及可选 CDN 偏好字段，维持 `schemaVersion: 1`，并在 `hydrateConfig`、`packTransfer` 与 `assetMerge.mergeWorkbenchData` 中做并集保留），使已有 Phase 1–2 配置的老用户自动获得一次新增内置插槽积木（默认 `enabled: false`），且不会复活用户主动删除过的内置积木。
2. **按需分块与热路径边界**：
   - `dist/index.js` 薄启动壳继续严守 `<= 15 KB`；
   - Zod 变量树/路径体检工作台与隔离沙盒预览面板作为异步组件分块（无哈希 `[name].chunk.js`）在进入对应视图时按需加载；禁止使用 SFC `<style>` 块（样式统一走 `?inline` 注入，保持零独立 `.css` 产物）；
   - 流式生成期间不触发沙盒重渲染或全量路径体检，仅在流式收尾或用户停止输入防抖后更新预览。

---

## 3. 验证与收口清单

1. **分支约束**：从最新 `main` 切出 `feat/phase3-mvu-zod-and-sandbox` 开发，本地验证全绿后按 `AGENTS.md` 自动推送工作分支，等待用户授权再合入 `main`。
2. **`npm run verify` 全绿**（全部使用合成假数据如 `"Alice"` / `"Alice.png"` / `"Alice_WB"`，零真实卡片、零内置第三方非商业脚本源码）：
   - **卡级脚本无损读写测试**：验证标准对象、键值对元组数组（含 `Array -> Object` 类型翻转防护）、旧版 `TavernHelper_scripts` 迁移清理与 `variables` 键删除（`UNSET_VALUE`）经 `merge-attributes` 写入及回读校验后，`system_prompt`、`post_history_instructions`、未知扩展键及未编辑脚本的 `button`/`data`/`export_with` 100% 原样保留；受保护大脚本默认拦截 AI 补丁并在手动解锁后放行；脏脚本草稿在同卡其他子栏保存或外部刷新时保持基线冻结。
   - **`MVU_ZOD` 脚手架与任意深度变量树测试**：验证官方远端 ESM 导入脚手架生成（浮动默认与 SHA 锁定构造、已有同类资产幂等更新）；多层嵌套 `A.B.{C, D}` 树形增删改与源码往返一致，且含自定义链式表达式的兄弟节点原样保留不丢失；现代 YAML `[InitVar]` 与旧版二元数组/`$meta` `[InitVar]` 解析正确；跨资产路径体检准确识别死路径并兼容 `z.record`/`z.array` 通配段。
   - **协议与内置积木补种测试**：验证常驻目录 MVU 摘要受长度预算控制、`<cw_patch>` 的 `card_scripts` 整段/唯一锚点替换及跨卡 `targetAvatar` 拦截、存量配置加载与备份合并时新内置插槽积木精准补种一次且不复活已删积木。
   - **隔离沙盒预览测试**：验证 `iframe` 严格为 `sandbox="allow-scripts"`（不含 `allow-same-origin`）、`srcdoc` 内 `</script>` 安全转义、待审 Staging Diff 叠加预览（无需落盘即可渲染新状态栏正则与新 Schema 默认值）、内联宏状态栏与 ```` ```html ```` 前端界面双模式合成、沙盒内修改变量经 `postMessage` 反向更新 Mock 变量与 Schema 校验、自定义宽高 `px` 视口切换及报错一键组装诊断反馈。
   - **构建与双门禁**：`vue-tsc`、`vitest`、`vite build`、`check:bundle`（薄启动壳预算 + 无哈希分块 + 零独立 CSS）、`check:privacy`（0 findings）全部通过。
3. **文档同步**：在 `docs/ARCHITECTURE.md` 中将 Phase 3 更新为 `Completed` 并将落地实现并入 `Current Implemented Baseline`。
