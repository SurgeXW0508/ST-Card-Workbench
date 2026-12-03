# ST-Card-Workbench — Phase 4 终审减法收口契约（砍除有副作用宿主干跑调用 · 单试演书签防覆盖）

> **交接定位**：本文档是 `feat/phase4-live-audition-and-diagnostics`（基于 `e06bdba`）合入 `main` 前的唯一现行收口契约。此前批次已验证通过的内容（世界书跳回同条目保留草稿与局部丢弃确认、单卡试演书签跨开关保留、`saveChat()` 失败硬熔断、全局世界书真实配置源对齐等）已从本文档清理，编码时仅以本文档为准，杜绝历史规格干扰。
>
> **活文档收口规则**：严格遵守 [AGENTS.md](../AGENTS.md) §2–§3，**彻底做减法删除脆弱的外层快照补丁，零改动 `SillyTavern` Core，不引入多卡书签栈等复杂状态机**。验证全绿后自动构建确定性 `dist/` 并推送至 `origin/feat/phase4-live-audition-and-diagnostics`；未经用户显式授权不得合入 `main`。

---

## 1. 待收口范围（1 项 P1 减法根治 + 1 项 P2 顺手收口）

1. **P1 · 彻底移除 `context.getWorldInfoPrompt` 调用，根除异步切档期间的串档写回污染**：
   - 现状问题：酒馆 `getWorldInfoPrompt` 在内部 `await` 之后会直接写模块级动态变量 `chat_metadata.timedWorldInfo` 与共享单例 `extension_prompts['2_floating_prompt']`；一旦干跑挂起期间发生切档，酒馆已将状态切换至新聊天，旧干跑醒来会把旧卡拼出的作者注记与 `timedWorldInfo` 写进新聊天，而外层 `finally` 快照补丁持有的仍是旧对象引用，原理上无法跨异步切档自洽。
2. **P2 · 拦截未退出前卡试演时直接开启后卡试演，防止覆盖单槽位返回书签**：
   - 现状问题：角色 A 仍处于 `[Workbench_Test]` 未退出时，直接切到角色 B 点击进入试演，新书签会覆盖单槽位 `auditionReturnBookmark`（且 `exitAuditionToOrigin` 操作非匹配目标卡时也会将 `bookmark` 置 `null`），导致依次退出两张卡后第一张卡丢失原返回目标而退回酒馆主页。

---

## 2. 减法收敛契约与核心不变量（单一方向）

### 2.1 P1 减法根治：世界书干跑统一收口为纯只读本地模拟（`worldInfoDryRun` & `LiveAuditionPane`）

1. **删除宿主 `getWorldInfoPrompt` 调用链与快照锁补丁（`src/domain/worldInfoDryRun.ts`）**：
   - 直接删除 `invokeIsolatedHostDryRun`、`runWithHostDryRunLock`、`hostDryRunTail`、`AUTHOR_NOTE_PROMPT_KEY`、`collectRecordsFromHostResult` 以及一切对 `context.getWorldInfoPrompt` 的调用（同步清理不再使用的辅助死代码）。
   - 无论绑定卡当前是否在酒馆前台打开，`runWorldInfoDryRun` 统一执行纯内存、零宿主副作用的确定性主世界书本地模拟（常驻蓝灯、主关键词/正则关键词、次关键词 `AND_ANY` / `NOT_ALL` / `NOT_ANY` / `AND_ALL`、条目级/默认 `scanDepth` 以及遵从 `preventRecursion` / `excludeRecursion` 的 1 轮递归扫描），物理上 100% 不触碰 `extensionPrompts` 与 `chatMetadata`，彻底消除切档与并发生成竞态。
2. **实机上下文跨卡隔离不变量**：
   - 当 `sourceMode === 'live_chat'` 时，**仅在 `liveHostAvatar === asset.avatar`（宿主当前正打开该绑定卡的聊天）时**读取 `context?.chat` 生成倒序扫描数组；若宿主当前停留在其他角色或酒馆主页，传入 `buildReversedChatForWorldInfo` 的 `hostChat` 必须为空数组 `[]`（绝不拿其他角色的聊天消息去扫当前绑定卡的主世界书）。
   - 当 `sourceMode === 'custom_text'` 时，始终按用户输入的 `customText` 扫描。
   - 保留 `getGlobalMountedWorldbooks` 与 `resolveHostWorldInfoScanConfig` 的全部只读配置源优先级（`TavernHelper` → `#world_info` DOM → `/api/settings/get` 顶层 `world_info_settings` 缓存 → 单测兼容回退）。
3. **界面状态与文案精简对齐（`src/ui/components/LiveAuditionPane.vue`）**：
   - 统一干跑模式徽章与提示语，移除“点击进入实机试演可运行含全局书与预算的完整宿主干跑”等旧文案：
     - 当 `liveHostAvatar === asset.avatar` 且 `sourceMode === 'live_chat'` 时，提示当前正基于实机聊天楼层执行主世界书零污染本地干跑；
     - 当宿主未打开当前绑定卡时，提示当前未打开该卡聊天（`live_chat` 仅统计常驻蓝灯，可切「模拟文本」测关键词，或点「进入实机试演 →」联动真实楼层上下文与 MVU 诊断）；
     - 底部外部世界书折叠抽屉精简为只读展示当前已挂载的全局世界书（`mountedGlobalWorldbooks`）与聊天绑定世界书（`chatBoundWorldbook`）名称清单，明确说明工作台采用纯只读主书本地模拟以避免宿主扫描接口写回污染。

### 2.2 P2 顺手收口：单活跃试演互斥保护与原位快捷退出（`hostAuditionBridge` / `workbenchStore` / `LiveAuditionPane`）

1. **开启新卡试演前拦截未退出的异卡试演（`src/services/hostAuditionBridge.ts`）**：
   - 在 `enterWorkbenchTestChat(targetAvatar, existingBookmark)` 捕获新书签之前检查是否存在另一张卡尚未退出的试演会话：
     1. `existingBookmark && existingBookmark.targetAvatar !== targetAvatar`，且宿主 `ctx.characters` 中仍存在 `prevChar`（`avatar === existingBookmark.targetAvatar`）并满足 `this.isInWorkbenchTestChat(existingBookmark.targetAvatar)` 或 `normalizeChatName(prevChar.chat) === '[Workbench_Test]'`；
     2. 或即使无匹配书签，宿主当前正打开的聊天本身就是另一张角色的 `[Workbench_Test]`（`!summary.isGroup && summary.liveAvatar && summary.liveAvatar !== targetAvatar && summary.liveChatId === '[Workbench_Test]'`）。
   - 命中上述任一条件时，**立即中止切档并返回 `{ ok: false, error: ... }`**（明确点出仍处于试演中的角色名，提示先退出当前试演恢复原聊天后再开启下一张卡试演），严禁修改任何角色 `chat` 指针或覆盖 `existingBookmark`。
   - **防死锁自愈规则**：若 `existingBookmark.targetAvatar` 在宿主角色列表中已不存在（已被删除），或该角色在宿主中的 `chat` 指针已不再是 `[Workbench_Test]`（用户已在酒馆原生界面手动切回普通聊天），则视为陈旧书签自动放行并允许新卡正常建立试演书签，绝不死锁。
2. **异卡清理操作保留既有书签（`src/services/hostAuditionBridge.ts`）**：
   - 在 `exitAuditionToOrigin(targetAvatar, bookmark, options)` 中，若传入的 `bookmark` 归属于另一张卡（`bookmark && bookmark.targetAvatar !== targetAvatar`，例如对非当前试演卡执行测试档清理），返回结果中的 `bookmark` 字段必须原样保留该 `bookmark`（不得返回 `bookmark: null` 误清另一张卡的返回书签）；仅当 `bookmark.targetAvatar === targetAvatar`（或原本即为 `null`）时才在退出后清空为 `null`。
3. **试演面板原位一键退出前卡试演（`src/state/workbenchStore.ts` & `src/ui/components/LiveAuditionPane.vue`）**：
   - 在 `workbenchStore` 上暴露只读计算属性（如 `foreignActiveAuditionAvatar` / 展示名，基于上述同源存活判定）与快捷动作 `exitForeignLiveAudition()`（直接对 `auditionReturnBookmark.value.targetAvatar` 调用 `exitAuditionToOrigin` 并清理书签）。
   - 当 `LiveAuditionPane` 检测到另一张角色卡仍处于未退出的 `[Workbench_Test]` 试演时，在试演控制条展示醒目提示与一键按钮「先退出『xxx』试演并返回原聊天」（经 `guardUnsaved` 保护），无需用户手动切换会话寻找旧卡。

---

## 3. 验证与收口清单

1. **`npm run verify` 全绿**：`vue-tsc`、全部 Vitest 测试套件（连续多次全量运行稳定通过）、`vite build`、`check:bundle` 与 `check:privacy`（0 findings）全部通过。
2. **更新与新增合成回归测试**（严禁真实卡片、预设或隐私数据）：
   - **干跑彻底零宿主调用与切档零串档**：更新 `tests/worldInfoDryRunAndFloors.test.ts` 中原依赖 `host_live_dry_run` 的旧用例——构造带副作用（会改写 `extensionPrompts['2_floating_prompt']` 与当前动态 `chat_metadata.timedWorldInfo`）的 `context.getWorldInfoPrompt` spy，验证无论 `liveHostAvatar === 'Alice.png'` 还是干跑前后/期间切换到 `'Bob.png'`，`runWorldInfoDryRun` **全程零次调用 `getWorldInfoPrompt`**（`expect(spy).not.toHaveBeenCalled()`），新旧聊天的作者注记与 `chatMetadata` 均 100% 零污染；同时验证 `liveHostAvatar === 'Alice.png'` 时 `live_chat` 正确扫描 Alice 聊天楼层命中常驻/关键词/递归条目，而 `liveHostAvatar === 'Bob.png'` 时 `live_chat` 绝不误扫 Bob 的聊天消息。
   - **跨卡试演互斥与书签不丢失**：在 `tests/liveAudition.test.ts` 新增用例——① 从 `Charlie`（或 `Bob`）的正式聊天进入 `Alice` 的 `[Workbench_Test]` 试演后，未退出 `Alice` 直接对 `Bob` 调用 `enterWorkbenchTestChat` / `enterLiveAudition`，断言被拦截返回 `ok: false`、`Alice` 的返回书签与 `Bob` 的正式聊天指针原封不动；随后调用 `exitForeignLiveAudition()`（或切回 `Alice` 退出试演），断言精确返回原正式聊天并恢复 `Alice` 聊天指针，之后 `Bob` 即可正常进入试演；② 验证若 `Alice` 在酒馆原生已切回普通聊天（`Alice.chat !== '[Workbench_Test]'`），旧书签不会死锁阻塞 `Bob` 进入试演。
3. **活文档与自动推送**：同步更新 [docs/ARCHITECTURE.md](ARCHITECTURE.md)（将世界书干跑描述收口为纯只读零副作用本地主书模拟 + 全局挂载胶囊提示，并补充单活跃试演跨卡书签互斥保护），重新构建 `dist/`，运行隐私检查后自动提交推送至 `origin/feat/phase4-live-audition-and-diagnostics`。
