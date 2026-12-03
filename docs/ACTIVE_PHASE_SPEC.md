# ST-Card-Workbench — Phase 4 封板收尾契约（统一角色切档重载出口，修复异卡已选中态返回未重载聊天）

> **交接定位**：本文档是 `feat/phase4-live-audition-and-diagnostics`（基于 `c351b14`）合入 `main` 前的唯一现行收尾契约。此前各轮已全部验证闭环的内容（纯本地零污染世界书干跑、单活跃试演跨卡书签互斥、世界书草稿局部保护、书签跨开关持久化与切档前 `saveChat()` 强校验、全局世界书真实配置源对齐等）已从本文档彻底清理，编码时仅以本文档为准，避免任何历史规格干扰。
>
> **活文档收口规则**：遵守 [AGENTS.md](../AGENTS.md) §2–§3，**合并重复切档分支，零改动 `SillyTavern` Core**。验证全绿后自动构建确定性 `dist/` 并推送至 `origin/feat/phase4-live-audition-and-diagnostics`；未经用户显式授权不得合入 `main`。

---

## 1. 待收口唯一问题（P1）

- **P1 · 原位退出前卡试演返回已打开角色时，仅更新了 `chat` 指针而未重载屏幕聊天消息**：
  - 复现路径：从角色 `Bob` 的「聊天 1」进入 `Alice` 的 `[Workbench_Test]` 试演后，中途在酒馆原生界面切到 `Bob` 的「聊天 2」，随后点击「退出 `Alice` 试演并返回原聊天」。
  - 根因：酒馆原生 `selectCharacterById(id)` 在当前已选中同一角色（`!selected_group && String(this_chid) === String(id)`）时不会调用 `getChat()` 重载消息。`HostAuditionBridge` 在 `enterWorkbenchTestChat` 与 `exitAuditionToOrigin` 的同卡返回分支已处理该特性（已选中时改调 `reloadCurrentChat()`），但 `exitAuditionToOrigin` 的异卡返回 `else` 分支仍写死为 `selectCharacterById(originIdx)`（且使用了 `?.` 可选链忽略缺失方法），导致界面仍停留在「聊天 2」、保存指针却被改回「聊天 1」并清除了返回书签。

---

## 2. 收敛契约与核心不变量（单一方向）

### 2.1 收拢唯一角色聊天激活出口（`src/services/hostAuditionBridge.ts`）

1. **提取统一私有辅助方法（如 `activateCharacterLoadedChat(charIdx)`），消除三处切档分支重复**：
   - 供 `enterWorkbenchTestChat` 与 `exitAuditionToOrigin`（含同卡返回与异卡返回）统一复用：
     - 读取最新 `liveCtx = this.getContext()`，判定宿主当前是否已选中目标单人角色：`isAlreadySelectedChar = Boolean(liveCtx) && !liveCtx.groupId && liveCtx.characterId !== undefined && liveCtx.characterId !== null && String(liveCtx.characterId) === String(charIdx)`；
     - **当 `isAlreadySelectedChar === true` 时**：必须校验 `typeof liveCtx?.reloadCurrentChat === 'function'`（缺失则返回 `{ ok: false, error: ... }`），并执行 `await liveCtx.reloadCurrentChat()`，强制酒馆按刚写好的 `character.chat` 指针重新加载屏幕聊天消息与 `chatId`；
     - **当 `isAlreadySelectedChar === false` 时**：必须校验 `typeof liveCtx?.selectCharacterById === 'function'`（缺失则返回 `{ ok: false, error: ... }`），并执行 `await liveCtx.selectCharacterById(String(charIdx), { switchMenu: false })`；
     - **严禁使用 `?.` 静默跳过导航调用**：一旦导航方法缺失或抛错，直接返回 `{ ok: false, error: ... }`，确保上层 `workbenchStore` 不会谎报成功、也不会清除尚未完成返回的 `auditionReturnBookmark`。
2. **统一 `exitAuditionToOrigin` 的同卡/异卡角色返回与群聊返回收尾**：
   - 在 `matchingBookmark.kind === 'character' && matchingBookmark.originAvatar` 分支中合并同卡与异卡逻辑：
     - 当 `matchingBookmark.originAvatar === targetAvatar` 时，目标聊天即为前面已写回 `targetAvatar` 的 `restoreTargetChat`；
     - 当 `matchingBookmark.originAvatar !== targetAvatar` 时，通过 `resolveFallbackNonTestChat(matchingBookmark.originAvatar, matchingBookmark.originChatId)` 解析有效非测试聊天名 `restoreOriginChat`，若非空则调用 `updateCharacterChatPointer(matchingBookmark.originAvatar, restoreOriginChat)`；
     - 若最终目标角色无任何可用非测试聊天名（空字符串），统一执行 `await this.closeHostChatViaSlash()` 安全返回主页；否则统一调用 `activateCharacterLoadedChat(originIdx)` 完成屏幕消息同步加载后再返回 `{ ok: true, bookmark: nextBookmark, ... }`。
   - 在 `matchingBookmark.kind === 'group'` 分支中：调用 `openGroupChat` 前若宿主当前处于单人角色态（`!liveCtx?.groupId`），先调用 `await this.closeHostChatViaSlash()` 清空残留 `characterId`；若缺失 `openGroupChat` 则安全退回主页。

---

## 3. 验证与收口清单

1. **`npm run verify` 全绿**：`vue-tsc`、全部 Vitest 测试、`vite build`、`check:bundle` 与 `check:privacy`（0 findings）全部通过。
2. **新增精确合成回归测试（`tests/liveAudition.test.ts`）**：
   - 在测试桩中真实对齐酒馆 `selectCharacterById` 行为（当 `!context.groupId && String(context.characterId) === String(id)` 时 `selectCharacterById` **不切换**内存 `chatId`/`chat` 消息，仅 `reloadCurrentChat()` 会按当前选中角色的 `character.chat` 指针重新加载对应聊天消息）；
   - 完整复现顺序：「宿主处于 `Bob` 的 `Bob_Chat_1` → 进入 `Alice` 的 `[Workbench_Test]` 试演 → 模拟用户在酒馆原生切回 `Bob` 并打开 `Bob_Chat_2`（更新 `characterId = Bob`、`Bob.chat = 'Bob_Chat_2'`、`chatId = 'Bob_Chat_2'` 及对应消息）→ 点击原位退出 `Alice` 试演并返回原聊天」：
     - 断言先保存了 `Bob_Chat_2`，随后将 `Alice.chat` 恢复为原正式聊天、将 `Bob.chat` 恢复为 `Bob_Chat_1`，并**调用了 `reloadCurrentChat()`**（而非无效的同角色 `selectCharacterById`），最终屏幕 `getCurrentChatId()` 与消息内容真实切回 `Bob_Chat_1`；
   - 补充验证：当宿主已选中返回角色但上下文缺失 `reloadCurrentChat` 时，`exitAuditionToOrigin` 返回 `ok: false` 且保留原 `auditionReturnBookmark` 不丢失。
3. **活文档与自动推送**：微调同步 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 中试演切档统一角色加载出口说明，重新构建 `dist/`，通过隐私检查后自动提交推送至 `origin/feat/phase4-live-audition-and-diagnostics`。
