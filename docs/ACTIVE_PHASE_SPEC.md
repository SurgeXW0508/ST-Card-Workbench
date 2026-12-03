# ST-Card-Workbench — Phase 4 最终减法封板契约（移除半成品 `openGroupChat` 自动重开，群聊起点统一安全退回主页）

> **交接定位**：本文档是 `feat/phase4-live-audition-and-diagnostics`（基于 `8652c38`）合入 `main` 前的唯一现行封板契约。单卡聊天试演、世界书本地零污染干跑、草稿局部保护、书签跨开关保留与同卡/异卡 `reloadCurrentChat` 重载等已全部复验通过并从本文档清理，编码时仅以本文档为准，避免任何历史规格干扰。
>
> **活文档收口规则**：遵守 [AGENTS.md](../AGENTS.md) §2–§3，**直接做减法删除半成品群聊重开分支，零改动 `SillyTavern` Core，零 DOM 模拟选群胶水**。验证全绿后自动构建确定性 `dist/` 并推送至 `origin/feat/phase4-live-audition-and-diagnostics`；未经用户显式授权不得合入 `main`。

---

## 1. 待收口唯一问题（减法移除 `openGroupChat` 返回分支）

- **背景与根因**：
  - 本项目面向单张角色卡（含单卡挂载的大世界/多人物世界书卡，在酒馆底层均走单卡 `Character Chat`）开发；单聊试演全路径已复验通过。
  - 酒馆原生的多卡拼盘群聊（`Group Chat`）在 `SillyTavern.getContext()` 上仅暴露了加载消息的 `openGroupChat(groupId, chatId)`，**未暴露真正切换当前选中群组 `selected_group` 的 `openGroupById(groupId)`**。因此在单人试演或另一群组态下调用 `openGroupChat`，会出现屏幕加载了群 A 消息但 `groupId` 为空或仍指向群 B 的错位。
- **收敛决策（做减法）**：不保留「退出试演自动重开原群聊」，彻底删除 `openGroupChat` 调用分支；从群聊进入单卡试演时照常先保存当前群聊，退出试演时统一走已验证的 `/closechat` 干净退回酒馆主页。

---

## 2. 减法收敛契约与核心不变量（单一方向）

### 2.1 群聊起点归并为主页安全返回（`src/services/hostAuditionBridge.ts` & `src/state/workbenchStore.ts`）

1. **切档前保存保护保持不变**：
   - `hasOpenHostChat` 与 `ensureCurrentHostChatSaved` 保持对 `ctx.groupId` 的保存守卫不变：无论进入试演前宿主正打开某个群聊，还是试演中途用户在酒馆切到了另一群聊 B，切换或退出前均照常调用 `await ctx.saveChat()`（酒馆内部路由至 `saveGroupChat`）并校验返回值 `!== false`，确保群聊消息零丢失。
2. **书签捕获与反序列化归并**：
   - 在 `captureReturnBookmark` 中，当宿主当前处于群聊态（`Boolean(ctx.groupId)`）时，不再记录 `kind: 'group'` / `originGroupId` / `originGroupChatId`，直接返回 `{ kind: 'home', targetAvatar, targetPreviousChatId }`。
   - 在 `workbenchStore` 读取 `localStorage` 持久化书签时，若遇到旧版遗留的 `kind === 'group'` 书签，自动归一化为 `{ kind: 'home', targetAvatar, targetPreviousChatId }`（同步清理 `AuditionReturnBookmark` 与 `SillyTavernContext` 中不再使用的 `originGroupId` / `originGroupChatId` / `openGroupChat` 死字段）。
3. **删除 `exitAuditionToOrigin` 中的 `openGroupChat` 分支**：
   - 直接删除 `matchingBookmark.kind === 'group'` 整段 `openGroupChat` 调用逻辑。
   - 当 `!matchingBookmark || matchingBookmark.kind !== 'character'` 时，恢复完 `targetAvatar` 的原正式 `chat` 指针后统一执行 `await this.closeHostChatViaSlash()`（执行 `/closechat` 将 `groupId` 与 `characterId` 全部清空回酒馆主页），绝不调用 `openGroupChat`，从根源上消除群组 ID 与屏幕消息错位。

---

## 3. 验证与收口清单

1. **`npm run verify` 全绿**：`vue-tsc`、全部 Vitest 测试、`vite build`、`check:bundle` 与 `check:privacy`（0 findings）全部通过。
2. **更新合成回归测试（`tests/liveAudition.test.ts`）**：
   - 将原检验 `openGroupChat` 的子用例更新为验证群聊起点的安全退回主页闭环：
     1. 宿主处于群聊 `grp_alpha`（`Group_Chat_1`）时点击进入 `Alice` 的 `[Workbench_Test]` 试演 → 断言先调用了 `saveChat()` 保存群聊、书签记录为 `kind: 'home'` 且保留 `Alice` 的 `targetPreviousChatId`；
     2. 模拟中途在酒馆切到群聊 `grp_beta`（`Group_Chat_2`）后再点击退出 `Alice` 试演 → 断言先保存了 `grp_beta`、恢复了 `Alice.chat` 指针、执行了 `/closechat` 清空 `groupId` 与 `characterId` 安全退回主页、**全程零次调用 `openGroupChat`**，且清除返回书签。
3. **活文档与自动推送**：同步更新 [docs/ARCHITECTURE.md](ARCHITECTURE.md)（移除 `openGroupChat` 描述，明确从群聊进入试演在保存群聊后于退出时经 `/closechat` 安全返回酒馆主页），重新构建 `dist/`，通过隐私检查后自动提交推送至 `origin/feat/phase4-live-audition-and-diagnostics`。
