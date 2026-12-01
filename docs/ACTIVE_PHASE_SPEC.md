# Active Phase Specification — Phase 2 合入前最终收口契约（减法封版）

> **交接定位**：本文档是 `feat/phase2-card-assets-and-diff` 合入 `main` 前的最终收口契约（基于 `f4b15d8`）。遵循 [AGENTS.md](../AGENTS.md) §3 个人工具尺度：**本轮严禁引入新状态机、严禁顺手做大范围文件拆分搬家重构**；统一采用「删掉激进冗余逻辑 + 补齐入口硬互斥 + 定点修正判据」的百行级减法方案封版。
>
> **活文档收口规则**：验证全绿并获准合入 `main` 时，将最终基线同步至 [docs/ARCHITECTURE.md](ARCHITECTURE.md)，并在合入时移除本文件。

---

## 1. 收口范围与实施红线

### 1.1 本轮收口项（In Scope）
1. **服务端权威世界书名单与 UTF-8 字节级重名后缀安全（P1-1 + P2-3）**：消除宿主 `updateWorldInfoList` 非 2xx 静默沿用旧缓存导致的同名书覆盖，以及 240 字节中文书名重名时的死循环。
2. **统一宿主写动作门禁、新建卡首行绑会话与关窗结算闭环（P1-2 + P1-3）**：消除新建角色卡中途切会话绑错目标、只写世界书后读卡失败吞掉已应用状态，以及写入中途关窗漏存会话结算。
3. **快照减法收口：移除盲目扫盘删孤儿、复用单队列与保护唯一内嵌书（P1-4① + P1-4②）**：消除备份恢复与手动快照互删文件，以及快照记录缺失主世界书名时回滚误删 `data.character_book`。
4. **重生成期间硬互斥 + 全量 Diff 快照还原，以及斜杠正则感知的关键词分词（P2-1 + P2-2）**：消除多跳重生成交叉删改 Diff 的残留与手动编辑关键词拆坏 `/fox{1,2}/`。

### 1.2 实施克制红线（Strict Restraints）
- **只做减法与单点收口**：不新增后台覆盖层、不新增跨页同步协议、不在本轮拆分重组 `workbenchStore.ts`（结构拆分留待合入 `main` 后的下一阶段干净起点执行）。
- **保持薄启动壳与双门禁**：`dist/index.js <= 15 KB`、无哈希 chunk、零独立 CSS、隐私扫描 0 findings 不变。

---

## 2. 收敛方向与核心不变量

### 2.1 服务端权威世界书名单与有界 UTF-8 去重（单一方向）
- **已核实宿主事实**：SillyTavern `updateWorldInfoList()` 在 `/api/settings/get` 返回非 2xx 时不抛错、静默保留内存旧 `world_names`。依赖该缓存查重会在刷新失败时漏检同名世界书并直接覆盖磁盘原文件。
- **核心不变量**：
  1. **刷新强制直读服务端并验 HTTP 状态**：当 `listWorldbookNames({ refresh: true })`（含新建世界书查重、写后确认、新鲜读取主世界书存在性判定）执行时，必须直接请求 `POST /api/settings/get` 并检查 `response.ok`——非 2xx 或响应缺少有效 `world_names` 数组时**直接抛错中止**，绝不回退读取宿主内存 `getWorldInfoNames()` 旧缓存（仅在请求成功后可顺带调用 `ctx.updateWorldInfoList()` 同步酒馆原生下拉框 UI）。
  2. **按 UTF-8 字节预算截断基名 + 有界循环兜底**：`createUniqueWorldbook` 在追加 `_2, _3...` 去重后缀时，必须按 **UTF-8 字节上限减去后缀字节长度**（`MAX_WORLDBOOK_NAME_UTF8_BYTES - utf8Bytes(suffixTag)`）截断基名后再做安全清洗（禁止用按 UTF-16 码元计数的 `.slice(0, 180)` 截断后去和 240 字节上限比较）；同时设置明确的最大尝试次数上限（如 `1000` 次，超限抛错），保证任何输入下绝不发生死循环。

### 2.2 统一宿主写门禁、首行锁定原会话与关窗结算闭环（单一方向）
- **核心不变量**：
  1. **新建角色卡纳入同一写互斥与首行会话锁定**：`createNewCardAndBindCurrentThread` 必须在入口首个 `await` 之前同步锁定 `originThread`、`originStorage` 与 `originQueue`，并纳入与改卡/换绑/回滚相同的单一宿主写互斥状态（`isWritingAsset` 为真，期间阻断切会话、新建/删除会话、换绑与存储切换）；网络创建完成后，绑定信息与标题更新严格写回 `originThread` 并持久化至 `originStorage`，仅当当前视图仍停留在 `originThread` 时才刷新 `boundAsset` 视图，彻底杜绝绑到中途切过去的会话 B。
  2. **只要世界书已验真落盘就保留其已应用状态**：在 `AssetWriteTransaction.executeOps` 中，一旦 `worldbookWritten === true`（`saveWorldbookVerified` 已完成写后指纹验真），后续无论是在写角色卡阶段失败，还是在写后 `readFreshBoundAsset` 回读角色卡时抛错或返回非 `ok`（哪怕本次 `applied.cardChanged === false` 仅修改了世界书），都必须返回 `partial_failure`（或携带 `appliedIds: applied.worldbookOpIds` 的等价结果），让已落盘的世界书 Diff 项准确标记为 `applied`，绝不留在 `pending` 诱发重试重复新增条目。
  3. **关窗等待在途写动作完成会话入队后再排空关闭**：Store 级所有会改写宿主资产并回写会话状态的动作（Diff 应用、手动保存、新建卡绑会话、换绑世界书、回滚、另存副本、备份合并恢复）统一登记当前在途结算 Promise；`dispose()` 在停止生成后、`persistenceQueue.flushAll()` 与 `close()` 之前，必须先 `await` 该在途写动作完成（含其写后将 `originThread` 变更压入 `persistenceQueue` 的收尾步骤，该落盘入队不得因 `disposed === true` 被提前跳过，仅跳过视图刷新），确保写卡中途关窗不丢会话结算。

### 2.3 快照减法收口與唯一内嵌世界书保护（单一方向）
- **核心不变量**：
  1. **删除日常写快照的盲目全盘孤儿清理（做减法）**：从 `SnapshotRepository.createSnapshot` 中**直接移除**遍历 `listTrackedFiles()` 删除“不在本次内存 `keptIdSet` 内的同卡文件”的逻辑，仅精确删除本次超出滚动上限（`> 12`）而被淘汰的 `evictedRolling` 已知快照文件；同时让当前活动存储上的备份合并恢复（`importFullBackupJson`）走同一宿主写门禁并复用 Store 现有的同一个 `SnapshotRepository` 实例，从根源消除跨队列误删刚恢复或并发写入快照的可能。
  2. **按“实际存在独立世界书数据”判定是否保留 `data.character_book`**：在 `buildRollbackMergePayload`（及回滚/另存副本调用方）中，区分“卡扩展字段里写了世界书名字”与“目标状态实际拥有独立世界书数据”（回滚时为 `snapshotDoc.worldbook !== null`，另存副本时为已实际创建出独立主世界书）：
     - 凡目标状态**无实际独立世界书数据**（例如快照记录了缺失的 `primaryWorldbookName`，故 `snapshotDoc.worldbook === null` 且快照卡内保留了唯一一份 `data.character_book`），回滚与另存副本都必须完整保留/恢复 `snapshotCard.data.character_book`，**严禁仅因 `extensions.world` 字符串非空就把卡内唯一的 `character_book` 置为 unset 删除**。

### 2.4 重生成硬互斥全量还原与正则关键词安全分词（单一方向）
- **核心不变量**：
  1. **生成期间锁住会话 Diff/模式变更 + 全量 `originalStagingDiff` 快照还原（做减法）**：
     - 当 `isGenerating` 为真时，Store 与 UI 直接禁止修改当前生成会话的 `stagingDiff`（增删、勾选、清空、微调、重设基线）以及切换「讨论/改卡」模式（生成结束后再改）。
     - 将 `GenerationRunner` 重生成覆盖层中按 `originalStagingLength` 数组长度截断的做法，直接替换为缓存重生成启动前的**完整 `originalStagingDiff` 深拷贝数组**：运行期间旁路持久化克隆与中止/报错还原时，均直接用该完整快照整组还原 `stagingDiff`，不再做易错的长度算术。
  2. **跳过斜杠正则内部逗号的关键词分词**：将手动世界书编辑器的关键词拆分函数改为识别 `/pattern/flags` 斜杠正则字面量（处理反斜杠转义 `\/`，并用宿主同款规则校验闭合后的 `/pattern/flags` 是否为合法正则）：位于合法斜杠正则字面量内部的 `,` / `，` 不作分隔符，仅在正则外部的逗号处切分（若以 `/` 开头但并非合法闭合正则，则按普通逗号切分），使在 `/fox{1,2}/` 后追加普通词时原正则毫发无损。

---

## 3. 验证与收口清单

1. **`npm run verify` 全绿**：`vue-tsc`、全部测试、`vite build`、`check:bundle` 与 `check:privacy`（0 findings）全部通过。
2. **新增合成回归测试**（纯合成数据，禁止真实卡、预设、路径或凭据）：
   - **P1-1 & P2-3**：模拟 `/api/settings/get` 返回 HTTP `500`（即使宿主 `getWorldInfoNames()` 缓存非空），`createUniqueWorldbook` 立即抛错且零 `/api/worldinfo/edit` 请求；传入 80 个汉字（240 UTF-8 字节）且同名已存在的世界书名，能正常按字节截断生成 `_2` 后缀并成功返回，不死循环。
   - **P1-2**：在会话 A 发起 `createNewCardAndBindCurrentThread`，网络请求未返回前尝试切会话被拦截，且即便模拟强制切换当前视图到会话 B，返回后新卡也只绑定在会话 A、会话 B 原绑定纹丝不动。
   - **P1-3**：① 仅勾选世界书 Diff 应用，`saveWorldbookVerified` 成功后模拟写后回读角色卡抛错，结果仍将世界书 Diff 标为 `applied` 并持久化；② 在 `applySelectedStagingDiff` 写盘期间调用 `dispose()` 关闭工作台，关闭完成后存储中的原会话已将成功项持久化为 `applied`。
   - **P1-4**：① 备份恢复（含快照）与手动拍快照交替/紧接执行，恢复出的历史快照文件零丢失；② 快照含非空 `primaryWorldbookName: "Missing_WB"`、`worldbook: null` 且 `card.data.character_book` 非空，执行回滚后回读卡片的 `data.character_book` 完整保留未被 unset。
   - **P2-1 & P2-2**：① 重生成期间禁止 `removeDiffItem` / `setAuthoringMode`，且多跳重生成第 1 跳产生临时提案、第 2 跳失败后内存与磁盘 `stagingDiff` 均精确等于重生成前快照；② 关键词框将 `"/fox{1,2}/i, wolf"` 解析为 `["/fox{1,2}/i", "wolf"]`。
3. **架构台账同步与推送**：
   - 简要同步 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 对应描述（移除“每次写快照扫盘删孤儿”的过期表述，补充服务端权威世界书名单校验），验证通过后提交并推送至 `origin/feat/phase2-card-assets-and-diff`；未经用户显式授权不得合入 `main`。
