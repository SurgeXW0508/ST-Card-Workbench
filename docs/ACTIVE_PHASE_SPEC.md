# Active Phase Specification — Phase 4: Side-Docked `[Workbench_Test]` Live Audition, World Info Dry-Run & Floor Diagnostics

> **交接定位**：本文档是 **Phase 4（架构路线图收官阶段）** 的唯一有效实施契约，基于 `main` 已完成的 Phase 1–3 基线演进。开始编码前请先通读 [AGENTS.md](../AGENTS.md)（特别是 §3 务实尺度、中等颗粒度规范与按需懒加载预算）及 [docs/ARCHITECTURE.md](ARCHITECTURE.md)。
>
> **活文档收口规则**：Phase 4 在特性分支完成验证并获准合入 `main` 时，须将落地子系统与契约并入 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 的 `Current Implemented Baseline`、将 Phase 4 状态更新为 `Completed`、清理 `Planned Roadmap Summary` 中已完成条目，并在合入时移除本文件，保持仓库内无过期阶段说明。
>
> **已核实宿主行为**：§2.1–§2.3 中标注「已核实」的条目均基于对 SillyTavern（`public/script.js`、`public/scripts/world-info.js`、`src/endpoints/chats.js`）与 `JS-Slash-Runner`（`src/store/settings/character.ts`、`src/function/variables.ts`）源码的逐行核查，实现时严格按核实路径执行，严禁回退到会触发 `/api/characters/edit` 表单覆盖的旧接口。

---

## 1. 阶段目标与边界

### 1.1 核心目标
在 Phase 1–3 离线写卡、无损资产读写、`MVU_ZOD` 工坊与隔离沙盒预览之上，补齐写卡最后一公里的**真机联调闭环**：**「一键进入隔离的 `[Workbench_Test]` 专用测试聊天（桌面侧边停靠可贴边收折 / 移动端悬浮胶囊兜底）→ 零副作用世界书干跑激活透视（主书聚焦 + 全局挂载清晰提示）→ 真实聊天楼层 MVU 变量变化与异常检视 → 一键抓现场发回写卡对话出 `<cw_patch>` → 一键重载角色脚本继续试演」**。

### 1.2 纳入范围（In Scope）
1. **隔离的 `[Workbench_Test]` 实机试演生命周期（默认保留进度 + 原聊天无损往返）**：
   - 每张绑定角色卡固定复用唯一测试聊天文件名 **`[Workbench_Test]`**（落盘于宿主该角色聊天目录 `[Workbench_Test].jsonl`）；退出试演或关闭工作台时**默认保留该测试档**，下次进入接着上次进度继续测，不丢失聊到一半的多轮剧情。
   - 提供需二次确认的**「🔄 重置测试档（重回第 0 楼并重新触发开场白与 MVU 初始化）」**与**「🗑️ 删除测试档并切回原聊天」**；严格锁死仅允许重置/删除精确等于 `[Workbench_Test]` 的文件，**绝对禁止触碰任何正式游玩聊天存档**。
   - 进入试演前记录用户原本所处的宿主状态（主页 / 原角色与原聊天档 / 群聊）及目标卡原本的 `chat` 指针；点击「退出试演返回原聊天」时恢复目标卡原 `chat` 指针并切回原聊天。
   - **一键热重载脚本（`⚡ 重载脚本并刷新试演`）**：在试演态下应用了涉及 `tavern_helper` 脚本或 Schema 的修改后，支持一键安全完成宿主角色卸载再重进 `[Workbench_Test]`，使酒馆助手立即挂载最新卡内脚本。
2. **侧边停靠防遮挡收折与移动端救急悬浮胶囊**：
   - **桌面端（`>= 1024px`，写卡与试演主平台）**：进入实机试演自动切换为右侧停靠抽屉（`docked`），新增**停靠宽度档位切换**（紧凑 / 标准 / 宽展，偏好存 `localStorage`）与**「⇥ 收折为贴边浮标」**——在左侧真酒馆打字或阅读回复时一键收成右侧窄浮标（仅浮标自身响应点击，完全不遮挡酒馆聊天区与按钮，实时显示试演状态与最新楼层号），点一下浮标即刻展开工作台。
   - **手机/小平板端（`< 1024px`，玩卡途中救急快修兜底）**：进入试演后自动收折为角落不挡操作的**悬浮胶囊按钮**（触控热区 `>= 40px`），点开即可查看刚跑完一楼的变量/世界书诊断或快修资产，点「返回试演聊天」再次收成胶囊。
   - **严守闲置零驻留**：收折为浮标/胶囊属于工作台打开态的最小化视图；点击「✕ 关闭工作台」或禁用扩展时依然完整走 `dispose()`，彻底移除浮标、样式节点与全部宿主事件监听。
3. **层次清爽的世界书干跑激活透视器（`World Info Dry-Run Inspector`）**：
   - 支持**「当前实机聊天上下文」**与**「自定义模拟对话文本」**两种输入源，零模型 Token 消耗、零聊天/定时状态污染。
   - **精心设计视觉层级（严禁堆砌杂乱长列表）**：
     - **顶部概览与全局挂载提醒条**：一行紧凑展示本次扫描总命中条目数、注入总字符/预估 Token，以及醒目克制的**全局/聊天世界书挂载胶囊**（如 `🌐 当前已挂载 2 本全局世界书 · 命中 4 条 (1,280 字)`；未挂载时弱化显示），一眼发现是否挂着无关全局书抢占预算，点击可直达底部明细；
     - **中部主视图（聚焦当前绑定卡的主世界书）**：提供清爽筛选胶囊（`全部` / `🟢 本次命中` / `⚪ 未命中绿灯` / `🔵 常驻蓝灯` / `⏸️ 已禁用`）。命中项清晰展示 `[插入槽位徽章 D1 / 角色前等]` + `标题 (#uid)` + `命中依据（常驻 / 命中的关键词 / 递归）` + `字数`；未命中绿灯项弱化展示其配置的关键词与扫描深度，方便排查为何漏触发；正文默认单行折叠可点开，每条均支持一键跳转到资产面板对应条目编辑；
     - **底部默认折叠区（全局 / 聊天 / 人设世界书命中明细）**：默认收起不干扰主视线，展开后按世界书名称分组列出命中条目与字数占比。
4. **真聊天楼层 MVU 变量检视与一键抓现场回传对话**：
   - 当宿主当前打开的正是绑定角色卡时（含 `[Workbench_Test]` 试演态及玩卡途中直接快修当前角色），可按楼层（默认最新 AI 楼层，可切换历史楼层）读取真实聊天消息数据：
     - 提取该楼原始消息中的 `<UpdateVariable>...</UpdateVariable>`（或变量补丁块）语句；
     - 读取该楼当前 swipe 的真实变量快照（`stat_data` / `display_data`），与上一有效楼层计算**结构化增量变化 Diff**（标注新增、删除、数值增减与文本变更），并结合当前卡的 `MVU_ZOD` Schema 做静态校验提示（如类型/范围不符或有更新语句但变量未变化）；
   - 提供一键**「📋 抓取本楼实机表现发给 AI 诊断」**（可选填入输入框补充描述或直接发送），自动打包精简受控的现场摘要（楼层号、本楼 `<UpdateVariable>` 原文或缺失提示、楼层变量前后变化 Diff、静态校验异常、以及最近一次世界书干跑的主书命中摘要），与 Phase 1–3 的提示词插槽和 `<cw_patch>` 形成完整排错闭环。

### 1.3 明确不做（Out of Scope）
- **严禁接管宿主真实 RP 生成链路**：实机试演中的正常聊天生成 100% 由酒馆原生发送按钮与宿主生成生命周期拥有，工作台绝不拦截 `fetch`、绝不重发请求、也不触碰 `Save Generate`。
- 不修改或删除任何非 `[Workbench_Test]` 的用户聊天记录，也不自动开关用户的全局世界书。

---

## 2. 核心架构方向与不变量

### 2.1 无损 `[Workbench_Test]` 聊天切换与脚本热重载契约（已核实）
1. **严禁调用 `context.openCharacterChat`（已核实）**：
   - 核查 `SillyTavern/public/script.js` 确认：`openCharacterChat(file_name)` 末尾会无条件执行 `createOrEditCharacter(new CustomEvent('newChat'))`，读取 `#form_create` DOM 表单向 `/api/characters/edit` 提交整卡覆盖，存在表单未同步时冲掉卡片高级字段的风险。
   - **唯一无损切档路径**：
     - 切换前先检查工作台自身无进行中资产写入（`!isWritingAsset`）且宿主无进行中 RP 生成（跟踪宿主 `GENERATION_STARTED` / `GENERATION_ENDED` / `GENERATION_STOPPED` 及 `streamingProcessor` 状态；若宿主正在生成则友好拦截提示先停止或等待生成结束），并调用 `await context.saveChat?.()` 落盘当前聊天；
     - 通过原生无损 `POST /api/characters/merge-attributes`（`{ avatar: boundAvatar, chat: '[Workbench_Test]' }`）更新磁盘 `chat` 指针并同步 `characters[targetIdx].chat = '[Workbench_Test]'`；
     - 若宿主当前不在该角色（`String(context.characterId) !== String(targetIdx)` 或处于群聊），调用 `await context.selectCharacterById(String(targetIdx), { switchMenu: false })`；若已在该角色的其他聊天档，调用 `await context.reloadCurrentChat()`（内部执行 `clearChat` + `getChat()`，首次进入自动生成第 0 楼开场白与多开场白 swipes 并落盘 `[Workbench_Test].jsonl`，全程零 `/api/characters/edit` 调用）。
2. **脚本热重载的 `avatar` 跳变契约（已核实）**：
   - 核查 `JS-Slash-Runner` 源码确认：`useCharacterSettingsStore` 仅在 `CHAT_CHANGED` 事件观察到当前角色 `avatar` 发生变化时才重新读取卡片 `data.extensions.tavern_helper` 并重建角色脚本运行沙盒；同角色原地 `reloadCurrentChat()` 不会刷新酒馆助手内存脚本。
   - 因此「⚡ 重载脚本并刷新试演」与「重置测试档」必须执行**先关闭当前聊天再重选角色**的完整跳变：`await context.saveChat?.()` → `await context.getOneCharacter(boundAvatar)` 确保内存卡数据最新 → 触发宿主关闭当前聊天（经 `executeSlashCommandsWithOptions('/closechat')` 使 `characterId` 归为 `undefined` 并等待 `CHAT_CHANGED` 结算，设超时保护）→ 再调用 `await context.selectCharacterById(String(targetIdx), { switchMenu: false })` 重新进入 `[Workbench_Test]`，从而在不触碰 `/api/characters/edit` 的前提下让酒馆助手干净卸载旧脚本并挂载新脚本。
3. **测试档删除与原聊天恢复安全围栏**：
   - 删除/重置测试档前必须通过独立断言函数校验目标文件名恒等于 `'[Workbench_Test].jsonl'`，再调用 `POST /api/chats/delete`（`{ avatar_url: boundAvatar, chatfile: '[Workbench_Test].jsonl' }`）；
   - 退出试演或删除测试档时，若进入试演前记录过该卡的非测试聊天名（或通过 `POST /api/characters/chats` 查得最近一条非 `[Workbench_Test]` 聊天），先经 `/api/characters/merge-attributes` 恢复该卡的 `chat` 指针，再按 `returnBookmark` 切回原角色/原聊天或关闭聊天回到主页，防止角色默认聊天指针永久停留在测试档。
   - 与 Phase 2–3 全局互斥锁对齐：宿主聊天切换/重置/脚本重载操作统一纳入 Store 互斥守卫（执行期间锁定导航与资产写入按钮，未保存资产手稿按既有 `confirmPendingGuardedAction` 提示保护）。

### 2.2 世界书干跑激活透视契约（已核实宿主参数与跨卡边界）
1. **宿主 `getWorldInfoPrompt` 精确参数契约（已核实）**：
   - 核查 `SillyTavern/public/script.js` 与 `world-info.js` 确认：`getWorldInfoPrompt(chatForWI, maxContext, isDryRun, globalScanData)` 的第一个参数 `chatForWI` **必须是按时间倒序排列的字符串数组 `string[]`（`index 0` 为最新一条消息，末尾为最早消息；过滤 `is_system` 消息）**，而非 `context.chat` 对象数组或正序数组；第四个参数 `globalScanData` 传入绑定卡的 `characterDescription`、`characterPersonality`、`scenario`、`creatorNotes`、`characterDepthPrompt`、`personaDescription` 与 `trigger: 'normal'`。必须始终传 `isDryRun = true`。
2. **在场宿主干跑 vs 离线主书模拟（已核实跨卡边界）**：
   - 核查 `getCharacterLore()` 确认：宿主干跑内部固定读取 `characters[this_chid]` 的绑定世界书。
   - **当宿主当前打开角色正是绑定角色卡时**（`liveCurrentAvatar === boundAvatar`，如处于 `[Workbench_Test]` 试演态）：直接调用宿主 `getWorldInfoPrompt(chatForWI, maxContext, true, globalScanData)`。解析结果时**优先消费 `promptEntrySources`（`version: 1` 平行来源表）与 `allActivatedEntries`** 获取精确 `{ world, uid, comment, slot/depth, content }`；若运行在未暴露 `promptEntrySources` 的原版酒馆上，则自动降级通过已加载世界书条目与返回槽位文本匹配还原，保证公开仓库在两类宿主上均稳定可用。
   - **当宿主当前未打开该绑定卡时**（离线改卡态）：**严禁暗中篡改宿主 `this_chid`**；改为直接对 `boundAsset.primaryWorldbook` 执行确定性的本地关键词/常驻/深度扫描模拟，同时只读读取宿主全局启用的世界书列表（`extensionSettings.world_info.globalSelect`）在顶部挂载胶囊中提示当前挂着几本全局世界书，并标注「当前为离线主书模拟 · 点击进入实机试演可运行含全局书与预算的完整宿主干跑」。

### 2.3 真实楼层变量读取与诊断组装契约（已核实）
1. **楼层变量无损只读提取（已核实）**：
   - 核查 `JS-Slash-Runner/src/function/variables.ts` 确认：酒馆助手与 MVU 的楼层变量存储在 `chatMessage.variables?.[chatMessage.swipe_id ?? 0]`（含 `stat_data`、`display_data`、`delta_data`）。工作台统一对 `context.chat` 做深克隆只读快照提取，绝不直接修改宿主 `context.chat` 对象。
   - 计算楼层变量 Diff 时，取目标楼层与往前最近一层含 `stat_data` 的楼层做键值树递归对比（忽略内部元数据键如 `$meta` / `__schema`），输出扁平可读路径变更列表（如 `角色.好感度: 30 -> 35`）。
2. **宿主事件监听与闭环清理**：
   - 仅在工作台打开挂载期间监听宿主聊天事件（`CHAT_CHANGED`、`MESSAGE_RECEIVED`、`MESSAGE_EDITED`、`MESSAGE_SWIPED`、`MESSAGE_DELETED`、`GENERATION_STARTED`、`GENERATION_ENDED`、`GENERATION_STOPPED`），驱动试演状态栏楼层计数与最新楼层变量面板自动刷新（带轻量防抖，不在流式每个 token 上重跑干跑或深克隆整段长聊天）；`dispose()` 时全部精确解绑。
   - 一键回传给写卡 AI 的诊断包须做严格字符上限裁剪（仅摘取目标楼层相关片段与增量变化，不把整本世界书或几十楼聊天全文塞爆上下文），并在新增内置快捷胶囊（并入现有状态栏/MVU 工坊积木或试演面板快捷按钮）中提供「诊断本轮实机问题并生成修复提案」。

### 2.4 按需懒加载与性能预算（遵守 AGENTS.md §3.5）
- `dist/index.js` 薄启动壳继续严守 `<= 15 KB` 门禁。
- 新增 **`试演`（`LiveAuditionPane`）** 面板与世界书干跑/楼层诊断逻辑作为独立异步分块（无哈希 `[name].chunk.js`），仅在用户切换到 `试演` 标签或点击「进入实机试演」时按需加载；禁止使用 SFC `<style>` 块（样式统一合入 `?inline` 样式表，保持零独立 `.css` 文件）。

---

## 3. 验证与收口清单

1. **分支约束**：从最新 `main` 切出 `feat/phase4-live-audition-and-diagnostics` 开发，本地验证全绿后按 `AGENTS.md` 自动推送工作分支，等待用户授权再合入 `main`。
2. **`npm run verify` 全绿**（全部使用合成假数据如 `"Alice"` / `"Alice.png"` / `"Alice_WB"`，严禁引入真实卡片或隐私数据）：
   - **`[Workbench_Test]` 试演生命周期测试**：验证从主页/其他角色/同角色正式聊天进入试演时记录返回书签、经 `merge-attributes` + `selectCharacterById`/`reloadCurrentChat` 无损切入 `[Workbench_Test]`（全程零 `/api/characters/edit` 调用）；验证退出试演默认保留测试档并准确恢复原卡 `chat` 指针与原聊天；验证重置/删除测试档的 `'[Workbench_Test].jsonl'` 硬断言绝不误删正式聊天；验证「重载脚本并刷新试演」完整执行 `/closechat` → `CHAT_CHANGED(undefined)` → `selectCharacterById` 跳变；验证宿主正在生成 RP 回复或存在未保存资产草稿时的安全拦截。
   - **侧边停靠收折与移动端悬浮胶囊测试**：验证桌面停靠宽度档位与贴边浮标收折/展开切换、手机视口进入试演自动最小化为悬浮胶囊、以及关闭工作台 `dispose()` 时浮标与全部聊天/生成监听器零残留卸载。
   - **世界书干跑透视测试**：验证在场态传给 `getWorldInfoPrompt` 的 `chatForWI` 严格为倒序 `string[]` 且 `isDryRun === true`；验证同时兼容含 `promptEntrySources` + `allActivatedEntries` 的增强返回与原版酒馆槽位返回；验证离线非当前角色态自动走本地主书模拟且不误扫其他角色世界书；验证主世界书命中/未命中绿灯筛选、跳转编辑与全局挂载胶囊/折叠区分组展示。
   - **真实楼层变量 Diff 与一键诊断回传测试**：验证按 `swipe_id` 提取楼层 `stat_data` 前后增量 Diff、提取 `<UpdateVariable>` 语句、静态 Schema 校验告警、字符预算裁剪以及一键填入/发送诊断上下文到写卡对话。
   - **构建与双门禁**：`vue-tsc`、`vitest`、`vite build`、`check:bundle`（薄启动壳预算 + 无哈希分块 + 零独立 CSS）、`check:privacy`（0 findings）全部通过。
3. **收官文档同步**：在 `docs/ARCHITECTURE.md` 中将 Phase 4 更新为 `Completed`，将实机试演、世界书干跑透视与楼层诊断并入 `Current Implemented Baseline`，并同步清理 `Planned Roadmap Summary` 中已全部交付的里程碑说明。
