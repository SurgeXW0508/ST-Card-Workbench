# Active Phase Specification — Phase 2 终局封口补丁（总互斥锁 + 回读不确定转冲突）

> **交接定位**：本文档是 `feat/phase2-card-assets-and-diff`（基于 `4cffb99`）合入 `main` 前的最后一项轻量封口契约。**严格控制在几十行以内收口，禁止新增状态枚举、禁止新增对账状态机、禁止大范围重构。**
>
> **活文档收口规则**：验证全绿并获准合入 `main` 时，同步 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 并在合入时移除本文件。

---

## 1. 修复范围（仅此三项，一次性封口）

1. **三类重异步动作全程两两硬互斥（P1-1 + P2-1）**：废除早期“写卡期间允许继续生成”的无益并发假设，将「对话生成/重生成」「宿主资产写动作（含写后会话落盘结算全程）」「存储模式切换/迁移」收口为同一把互斥门禁，彻底消灭交叉点击竞态。
2. **写请求已发出但回读校验失败时复用现成 `conflict` 拦截盲目重试（P1-2）**：不引入“写入待确认”新状态机；当写请求本身未报错但紧随其后的写后回读（如 `503`）失败时，将涉及的待审项转为现成的 `conflict` 状态并提示先刷新核对，防止用户盲点重试导致 `worldbook_add` 等非幂等新增重复写入。

---

## 2. 核心不变量

### 2.1 全程互斥门禁（覆盖至会话结算完毕）
1. **忙碌态覆盖完整结算周期**：Store 的 `isWritingAsset` 忙碌标志不仅覆盖底层 `AssetWriteTransaction` 执行期，**必须从 Store 动作入口同步置位，一直保持到写后 `originThread` 状态更新入队（`persistOriginThread`）或存储切换重载全部完成为止**（即与 `trackAssetWrite` / `activeWriteSettlements` 同生命周期），消除“`writeTx` 刚结束、`originThread` 尚未改完 `applied` 的微任务空隙内 `isWritingAsset` 提前变回 `false`”的窗口。
2. **存储切换纳入同一互斥锁**：`switchStorageMode`（含目标库校验、可选数据迁移、旧队列关闭与新库加载全程）纳入同一 `trackAssetWrite` 忙碌门禁；执行期间禁止新建角色卡、绑卡、写资产、发消息或再次切换存储。
3. **生成与写资产双向硬拦截**：
   - 在 `checkPreSendGuards()`（统一门控 `sendUserMessage`、`regenerateAssistantMessage`、`triggerOrganizeIntoPatch`）中显式拦截 `isWritingAsset.value === true`（界面同步禁用发送/重生成/整理提案按钮）；
   - 在所有宿主资产写动作入口（`applySelectedStagingDiff`、`applyManualAssetOps`、`bindOrCreatePrimaryWorldbook`、`createNewCardAndBindCurrentThread`、`rollbackToSnapshot`、`saveAsNewCardCopy`、`importFullBackupJson`）中同步拦截 `isGenerating.value === true`。

### 2.2 写后回读不确定态复用 `conflict` 防重插（零新状态）
1. **区分“写前/写中失败”与“写后回读未确认”**：
   - 在 `saveWorldbookVerified` 中，若保存调用（`saveWorldInfo` 或 `/api/worldinfo/edit`）已正常返回，而在随后的 `/api/worldinfo/get` 回读校验阶段发生 HTTP 错误（如 `503`）、无效响应或校验异常，抛出带明确“写后回读未确认”标记的错误（同样适用于角色卡 `merge-attributes` 返回 `200` 后紧接着 `readFreshBoundAsset` 回读请求本身报错的场景）。
2. **转为现成 `conflict` 阻断盲目二次新增**：
   - 在 `executeOps` 捕获上述“写已发出、回读未确认”错误时，不将其当作普通未发出写入的 `error` 留作勾选 `pending` 态，而是将本次已发出写入但未能回读确认的操作项返回为**现成的 `conflict` 结果**（冲突原因明确提示：“写入请求已发出但回读确认失败，修改可能已在磁盘生效；请先点击顶栏「刷新」核对最新内容，避免重复新增”）。
   - Store 收到后按既有 `conflict` 分支持久化到 `originThread.stagingDiff`，无需新增任何状态枚举或后台自动对账逻辑，用户点一次顶栏「刷新」即可看清是否已落盘。

---

## 3. 验证与收口清单

1. **`npm run verify` 全绿**：`vue-tsc`、全部测试、`vite build`、`check:bundle` 与 `check:privacy`（0 findings）全部通过。
2. **合成回归测试（3 例）**：
   - **P1-1**：`applySelectedStagingDiff` 执行及会话结算尚未全部完成期间，调用 `regenerateAssistantMessage` 与 `sendUserMessage` 均被同步拦截，已应用的提案绝不退回 `pending`。
   - **P1-2**：勾选 `worldbook_add` 应用，模拟保存成功但紧随其后的 `/api/worldinfo/get` 返回一次 `503`：该提案转为 `conflict`（含刷新核对提示），再次直接点「应用已勾选」不会重复插入第二条。
   - **P2-1**：`switchStorageMode` 正在校验/迁移目标存储期间，调用 `createNewCardAndBindCurrentThread` 被同步拦截，不发生无归属建卡。
3. **提交与推送**：简要同步 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 中“生成与宿主资产写/存储切换双向互斥”的表述，验证通过后自动提交并推送至 `origin/feat/phase2-card-assets-and-diff`；未经用户显式授权不得合入 `main`。
