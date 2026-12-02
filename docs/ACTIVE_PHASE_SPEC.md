# ST-Card-Workbench — Phase 4 合入前收口契约（草稿无损跳转 · 试演书签与切档保护 · 零副作用干跑隔离）

> **交接定位**：本文档是 `feat/phase4-live-audition-and-diagnostics`（基于 `11cefab`）合入 `main` 前的唯一现行收口契约。Phase 4 主体已验证交付的能力（`[Workbench_Test]` 指针无损切换、`assertWorkbenchTestChatFile` 删除硬门禁、`/closechat` 脚本热重载跳变、桌面侧边停靠宽度档位与边缘浮标/移动端胶囊、三层世界书干跑视图、真实楼层 MVU 变量 Diff 与诊断转发等）已从本文档清理，编码时仅以本文档为准，避免历史规格干扰。
>
> **活文档收口规则**：严格遵守 [AGENTS.md](../AGENTS.md) §2–§3，**零改动 `SillyTavern` Core、零驻留后台开销、不引入复杂状态机**。验证全绿后自动构建确定性 `dist/` 并提交推送至 `origin/feat/phase4-live-audition-and-diagnostics`；未经用户显式授权不得合入 `main`。

---

## 1. 待收口范围（3 项 P1 + 1 项全局世界书读取修正 + 全量单测稳定性加固）

1. **P1 · 从试演诊断页（及同页列表）编辑世界书条目会静默冲掉未保存草稿**：
   - 现状问题：在「资产 → 世界书」修改某条目正文但尚未保存，切到「试演」点击同一条目的「编辑」（或在世界书列表点击「编辑」/「+ 新建条目」），`openWorldbookEntry` 无条件调用 `startEditWorldbookEntry` 用磁盘旧值覆盖内存草稿，全程无提示。
2. **P1 · 试演切档缺少跨开关书签保留与 `saveChat()` 失败熔断**：
   - 现状问题：① 从角色 B 的正式聊天进入角色 A 的 `[Workbench_Test]` 试演后，关闭并重开工作台（触发 `dispose()` 将内存 `auditionReturnBookmark` 清空），再点「退出试演返回原聊天」会退回酒馆主页而非角色 B 原聊天；② 在 Personal SillyTavern Fork 中 `ctx.saveChat()` 落盘失败时返回 `false` 而不抛错，`HostAuditionBridge` 忽略返回值继续切入测试档并报成功，存在丢失原聊天未落盘内容的风险。
3. **P1 · 宿主世界书干跑（`isDryRun=true`）会污染作者注记与 `chat_metadata.timedWorldInfo`**：
   - 现状问题：酒馆 `getWorldInfoPrompt(..., true, ...)` 存在两处上游副作用——① 当启用 Author's Note 的 `shouldWIAddPrompt` 时，干跑仍会向 `extensionPrompts['2_floating_prompt']` 写回拼接内容，连续干跑会重复叠加命中条目；② `WorldInfoTimedEffects` 构造函数无视 `isDryRun` 执行 `#ensureChatMetadata()`，在干净聊天（含正打开的正式聊天）上初始化或清理 `chat_metadata.timedWorldInfo`。
4. **P2 · 全局世界书胶囊读取路径偏差 + 全量测试时序收口**：
   - 现状问题：① `getGlobalMountedWorldbooks` 读取了 `extensionSettings.world_info.globalSelect`，而酒馆实际保存在顶层 `world_info_settings.world_info.globalSelect` 及实时宿主多选框 `#world_info` 中；② `tests/liveAudition.test.ts` 手工调用 `setHasUnsavedAssetDrafts(true)` 造假脏标记，全量并发跑测时易被异步挂载的 `AssetsWorkspacePane` 调用 `recomputeHasUnsavedAssetDrafts()` 冲回 `false`。

---

## 2. 收敛契约与核心不变量（单一方向）

### 2.1 世界书条目编辑跳转与同页切换的草稿无损保护（`workbenchStore` / `WorkbenchApp` / `AssetsWorkspacePane`）

1. **子编辑器粒度的脏态暴露与局部重置**：
   - 在 `workbenchStore` 上暴露只读判断 `isWorldbookDraftDirty()` 与局部重置方法 `resetWorldbookSubEditorDraft()`（仅清空/关闭世界书子编辑器的 `editingWbUid` / `wbBaselineEntry` / `wbInitialForm` / `wbDraftForm` 并调用 `recomputeHasUnsavedAssetDrafts()`，**严禁清空角色卡、局部正则、卡内脚本或 MVU Schema 的未保存草稿**）。
   - 扩展 `WorkbenchApp` 的未保存确认守卫以支持可选的局部丢弃回调（未传时默认仍执行全局 `syncAssetEditorDraftWithBoundAsset(true)` 用于关窗/强刷/换绑卡/试演切档；世界书切条目时传入 `resetWorldbookSubEditorDraft`）。
2. **同条目幂等直达与跨条目局部拦截**：
   - 统一收敛从「试演 → 世界书干跑」跳转（`openWorldbookEntryInAssets` → `openWorldbookEntry(uid)`）以及「资产 → 世界书」列表内点击「编辑」/「+ 新建条目」的行为：
     - **同书同 `uid` 幂等直开**：当 `editingWbUid === uid` 且 `wbOwnerName` 与当前绑定卡主世界书名一致时，仅切到「资产 → 世界书」视图（若搜索词遮蔽列表可清空搜索框），**100% 原样保留现有 `wbDraftForm` / `wbInitialForm` / `wbBaselineEntry`**，不重置表单、不弹确认框。
     - **跨条目或新建条目的局部草稿保护**：仅当 `isWorldbookDraftDirty()` 为 `true` 且目标条目不同（切往另一 `uid`、点击「+ 新建条目」或 `wbOwnerName` 已变更）时，弹出未保存确认提示，用户确认丢弃后仅执行 `resetWorldbookSubEditorDraft()` 并加载目标条目；当 `isWorldbookDraftDirty()` 为 `false` 时（即使角色描述等其他子编辑器存在脏草稿），直接打开目标世界书条目，不误弹拦截、不丢失其他子编辑器草稿。

### 2.2 试演返回书签跨开关持久化与切档前 `saveChat()` 强校验（`workbenchStore` / `hostAuditionBridge`）

1. **试演返回书签浏览器本地轻量持久化（`st_cw_audition_bookmark_v1`）**：
   - 将 `auditionReturnBookmark` 同步镜像至 `localStorage` 的 `st_cw_audition_bookmark_v1`（与 `st_cw_docked_width_v1` 同级，不写酒馆 `settings.json`，工作台关闭期间零驻留监听器或定时器）。
   - **生命周期闭环**：
     - `dispose()` 仅释放当前 Store 内存引用，**严禁删除 `localStorage` 中的 `st_cw_audition_bookmark_v1`**；
     - 工作台重新打开 `init()` 时自动从 `localStorage` 读取并校验结构回填 `auditionReturnBookmark`；
     - `enterLiveAudition` 成功切入/续接试演时更新内存与 `localStorage`（若目标卡当前 `chat` 仍指向 `[Workbench_Test]`，继承已有书签中的 `targetPreviousChatId` 以防丢失原正式聊天指针）；
     - 宿主触发 `CHARACTER_RENAMED` 时，同步迁移内存与 `localStorage` 书签中匹配的 `originAvatar` / `targetAvatar`；
     - 仅在 `exitLiveAudition` 成功返回（`ok: true`）后清除内存与 `localStorage` 中的书签。
2. **切档前 `saveChat()` 强校验与主页/自删豁免守卫**：
   - 在 `HostAuditionBridge` 中提炼统一的切档前保存守卫，覆盖 `enterWorkbenchTestChat`、`reloadScriptsAndRefreshAudition`、`resetWorkbenchTestChat` 与 `exitAuditionToOrigin` 四处入口：
     - **酒馆主页无打开聊天豁免（防主页 `saveChat() === false` 误杀）**：当酒馆当前未打开任何群聊且未选中有效角色聊天（`!ctx.groupId && (ctx.characterId === undefined || ctx.characterId === null || ctx.characterId === '')`，或当前选中角色尚无任何聊天文件名）时，跳过 `ctx.saveChat()` 调用，确保从酒馆主页可正常进入试演。
     - **销毁当前测试档自身豁免**：当 `resetWorkbenchTestChat` 或 `exitAuditionToOrigin(..., { deleteTestChat: true })` 当前正处于即将被关闭并删除的 `targetAvatar` `[Workbench_Test]` 聊天本身时，无需对即将删除的测试档重复要求保存成功；若宿主当前打开的是任何其他聊天（如角色 B 的正式聊天），仍必须先保存该打开聊天。
     - **失败硬熔断**：其余所有存在已打开聊天的场景，若 `typeof ctx.saveChat === 'function'`，必须在 `try / catch` 中执行 `await ctx.saveChat()`；一旦返回 `=== false` 或抛出异常，**立即中止切档**（严禁修改角色 `chat` 指针、严禁执行 `/closechat` 或删除聊天、严禁调用 `selectCharacterById` / `reloadCurrentChat`、严禁覆盖返回书签），直接返回 `{ ok: false, error: ... }` 由界面横幅报错。

### 2.3 零副作用世界书干跑隔离与面板可见态按需触发（`worldInfoDryRun` / `WorkbenchApp` / `LiveAuditionPane`）

1. **宿主干跑单飞串行锁 + 原地事务快照还原（`worldInfoDryRun`）**：
   - 所有对 `context.getWorldInfoPrompt(reversedChat, maxContext, true, globalScanData)` 的实机调用必须经过模块级 FIFO 单飞 Promise 串行锁依次执行，杜绝两次干跑在 `await` 间隙交叉读取彼此的中间态快照。
   - 进入串行临界区后，再次确认宿主当前**未处于真实 RP 生成中**（`streamingProcessor` 未结束或传入的宿主生成态为真时，不调用宿主 `getWorldInfoPrompt`，安全降级走离线主书模拟并在 `modeNote` 说明，避免与真实生成争用宿主状态）。
   - 在调用 `getWorldInfoPrompt` 前原地记录两项宿主可变状态，并在 `try ... finally` 中无条件精确复原：
     1. **Author's Note 扩展提示词（`'2_floating_prompt'`）**：记录 `context.extensionPrompts` 中原本是否存在自有键 `'2_floating_prompt'` 及该条目对象的浅拷贝快照（完整保留 `value`、`position`、`depth`、`scan`、`role` 与可能的 `filter` 函数引用）；`finally` 中若原本存在则原样写回，若原本不存在则 `delete`。
     2. **聊天元数据定时世界书（`chatMetadata.timedWorldInfo`）**：保存调用前的 `originChatMeta = context.chatMetadata` 对象引用、其是否拥有自有属性 `'timedWorldInfo'` 以及 `timedWorldInfo` 的深拷贝快照；`finally` 中当 `context.chatMetadata === originChatMeta` 时，若原本存在则还原深拷贝值，若原本不存在则 `delete originChatMeta.timedWorldInfo`。
2. **试演面板可见态按需触发门禁（`WorkbenchApp` & `LiveAuditionPane`）**：
   - 由 `WorkbenchApp` 向 `LiveAuditionPane` 传入布尔属性 `active`（仅当工作台未收折为浮标、且当前双栏右窗格或单栏激活页签确实处于 `audition` 时为 `true`）。
   - 当 `active === false` 时，`LiveAuditionPane` 暂停响应后台 `hostChatRevision` / `worldbookFingerprint` 变化引发的自动干跑（仅标记待刷新，待用户再次切回/展开试演面板使 `active` 变为 `true` 时补跑一次），杜绝在其他页签编辑资产或最小化游玩时后台空跑 `getWorldInfoPrompt`。

### 2.4 全局世界书真实配置源对齐与测试收口（`hostAssetBridge` / `worldInfoDryRun` / `tests`）

1. **只读全局世界书挂载与扫描参数真实读取**：
   - 在 `HostAssetBridge` 执行 `POST /api/settings/get`（如读取 `world_names` 时，不新增启动期额外请求）时，顺带只读解析并缓存顶层 `world_info_settings` 中的 `world_info.globalSelect`、`world_info_include_names` 与 `world_info_depth`（通过只读 getter 提供给上层）。
   - 在 `worldInfoDryRun` 中更新全局挂载世界书与默认扫描参数（`includeNames`、`defaultScanDepth`）的读取优先级：
     1. **实时宿主运行时 / DOM 状态**：优先只读读取 `window.TavernHelper?.getGlobalWorldbookNames?.()` 或宿主 `<select id="world_info" multiple>`（当该节点存在且包含选项时取 `selectedOptions` 文本；同步支持从 `#world_info_include_names` / `#world_info_depth` 读取实时开关与深度）；
     2. **服务端设置缓存**：回退读取 `HostAssetBridge` 缓存的顶层 `world_info_settings`（或 `context.worldInfoSettings`）；
     3. **合成测试兼容回退**：最后回退读取 `context.extensionSettings?.world_info`。
2. **全量单测确定性修复**：
   - 将 `tests/liveAudition.test.ts` 中手工调用 `store.setHasUnsavedAssetDrafts(true)` 的写法替换为真实修改 `store.assetEditorDraft.cardDraft` 字段并触发 `store.recomputeHasUnsavedAssetDrafts()`，彻底消除与异步分包 `AssetsWorkspacePane` 挂载重算之间的时序竞态。

---

## 3. 验证与收口清单

1. **`npm run verify` 全绿**：`vue-tsc`、全部 Vitest 测试套件（单跑与全量跑均 100% 稳定通过）、`vite build`、`check:bundle` 与 `check:privacy`（0 findings）全部通过。
2. **新增合成回归测试**（严禁真实卡片、预设或隐私数据）：
   - **世界书条目跳转草稿保护**：① 在资产页将条目 `#1` 正文改为未保存草稿，切到试演页再点条目 `#1` 的「编辑」，断言编辑器保持未保存新正文且不弹确认框；② 在条目 `#1` 有未保存草稿（同时角色卡 `description` 也有未保存草稿）时，从试演页或世界书列表点击条目 `#2` 的「编辑」，断言弹出未保存确认提示；取消则留在 `#1` 草稿，确认丢弃则打开 `#2` 且角色卡 `description` 草稿完好保留；③ 仅角色卡 `description` 有未保存草稿而世界书子编辑器干净时，从试演页点条目 `#1`「编辑」直接打开且不丢角色卡草稿。
   - **试演返回书签跨开关保留 & `saveChat()` 失败熔断**：① 从 `Bob` 的正式聊天进入 `Alice` 试演 → 执行 `dispose()` 关闭工作台并重新实例化 Store `init()` → 点击「退出试演返回原聊天」，断言精确切回 `Bob` 的正式聊天且恢复 `Alice` 原正式聊天指针；② 当宿主存在已打开聊天且 `ctx.saveChat()` 返回 `false` 时，断言 `enterWorkbenchTestChat` / `reloadScriptsAndRefreshAudition` / `exitAuditionToOrigin` 立即返回 `ok: false`、不发 `merge-attributes`、不调 `selectCharacterById` / `/closechat`；③ 当宿主处于无打开聊天的酒馆主页（`characterId === undefined`）时，即使 `ctx.saveChat` 在无聊天时返回 `false`，`enterWorkbenchTestChat` 仍能正常进入 `[Workbench_Test]`。
   - **世界书干跑零宿主副作用**：构造模拟酒馆上下文（`extensionPrompts['2_floating_prompt']` 含初始作者注记、`getWorldInfoPrompt` 模拟酒馆真实行为拼接 `ANTop` 并初始化/修改 `chatMetadata.timedWorldInfo`），连续执行及并发触发多次 `runWorldInfoDryRun`，断言返回干跑命中报告的同时，`extensionPrompts['2_floating_prompt']`（含 `value` 与 `filter` 引用）及 `chatMetadata`（原本无 `timedWorldInfo` 时保持键不存在，原本有时保持原值）100% 无残留改动。
   - **全局世界书真实配置源读取**：验证宿主 DOM `<select id="world_info" multiple>` 选中项及 `/api/settings/get` 返回的顶层 `world_info_settings.world_info.globalSelect` 均能被顶部全局世界书挂载胶囊准确识别。
3. **活文档与自动推送**：同步更新 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 中关于世界书子编辑器局部草稿保护、试演书签 `localStorage` 跨开关保留与 `saveChat()` 强校验、干跑单飞快照还原隔离及全局世界书读取源的描述，重新生成 `dist/`，运行隐私检查后自动提交推送到 `origin/feat/phase4-live-audition-and-diagnostics`。
