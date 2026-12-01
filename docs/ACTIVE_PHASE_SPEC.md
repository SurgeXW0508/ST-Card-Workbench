# Active Phase Specification — Phase 2 数据归属、手稿守卫与全字段快照收口契约

> **交接定位**：本文档是 `feat/phase2-card-assets-and-diff`（基于 `d6cd429`）合入 `main` 前的收口契约。并发互斥底座已在 `d6cd429` 封死；本轮聚焦修正三处静态数据模型与守卫漏口（跨卡提案归属、应用提案覆盖未保存手稿、快照/另存手写白名单漏字段）。编码须遵守 [AGENTS.md](../AGENTS.md) §3，以修正数据契约为主，不引入新异步状态机。
>
> **活文档收口规则**：验证全绿并获准合入 `main` 时，同步 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 并在合入时移除本文件。

---

## 1. 修复范围

1. **待审提案绑定角色卡身份 `targetAvatar`（防解绑重绑写串卡）**：消除“对 A 卡生成提案 → 解绑 → 绑定 B 卡 → 应用提案写进 B 卡”的归属漏口。
2. **外部落盘刷新前复用未保存手稿确认守卫（防应用 Diff 洗掉无关编辑草稿）**：消除资产页存在未保存手稿时，切去应用 Diff（或回滚/换绑）落盘后整卡指纹变化静默重置手稿的问题。
3. **快照原样保留 `character_book` + 回滚/另存改用“全卡克隆减运行态黑名单”（防恢复与另存漏字段）**：废除快照裁剪内嵌世界书的省空间假设与恢复时的手写字段白名单，保证 `group_only_greetings`、内嵌世界书、标签及任意自定义扩展字段 100% 无损往返。

---

## 2. 收敛方向与核心不变量

### 2.1 待审提案绑定角色卡身份（单一方向）
1. **提案创建即绑定 `targetAvatar`**：所有进入会话 `stagingDiff` 的提案（无论来自协议解析还是其他入口）均记录生成时的绑定角色卡标识 `targetAvatar`（可选字符串字段，保持存储 schema 兼容）。
2. **解绑补齐历史归属 & 改名同步迁移**：
   - 在 `unbindActiveThreadCard` 清空 `boundCard` 之前，遍历当前会话未应用的 `stagingDiff` 条目：凡尚未记录 `targetAvatar` 的历史遗留项，一律补记为解绑前的原卡 `avatar`，确保旧数据也不会在重绑他卡后裸奔。
   - 宿主触发 `CHARACTER_RENAMED`（`oldAvatar -> newAvatar`）时，在迁移会话 `boundCard.avatar` 的同时，同步将活跃与非活跃会话中 `targetAvatar === oldAvatar` 的提案更新为 `newAvatar`。
3. **跨卡应用冲突拦截**：在 `evaluateOpsAgainstFresh`（含 `executeOps` 写前核对与绑定/刷新后的 `recheckStagingDiffAgainstAsset`）中校验 `targetAvatar`：若提案带有 `targetAvatar` 且不等于当前目标角色卡 `avatar`，无论该操作是否为无旧值校验的新增项（如 `greeting_add`、`regex_add`、`worldbook_add`），均必须判定为 `conflict`（明确提示该提案归属原角色卡而非当前绑定卡），严禁静默写入另一张卡（仅当用户显式确认强制覆盖或重设基线到当前卡时才允许更新 `targetAvatar` 并继续）。

### 2.2 应用提案 / 回滚 / 换绑前复用未保存草稿确认（单一方向）
1. **统一接入现有 `guardUnsavedAction`**：当 `hasUnsavedAssetDrafts` 为真时，从 `StagingDiffPane` 触发「应用已勾选」（含冲突强制覆盖重试），以及触发快照回滚、换绑/新建主世界书等会写盘并重置 `assetEditorDraft` 的入口，统一经工作台现成的 `guardUnsavedAction` 未保存修改确认横幅拦截。
2. **确认丢弃时强制同步新基线**：仅在无未保存手稿、或用户明确点击「丢弃并继续」后才执行写入事务并用回读的新鲜资产重置编辑器草稿与 `hasUnsavedAssetDrafts = false`，杜绝无提示洗掉用户在另一标签页刚写的描述/条目草稿。

### 2.3 全保真快照与“全卡克隆减运行态黑名单”恢复（单一方向）
1. **快照无条件保留 `data.character_book`**：修改 `sanitizeCardForSnapshot`，仅移除宿主冗余序列化镜像键 `json_data`，**不再删除 `data.character_book`**（无论当时是否绑定并加载了主世界书，均忠实保留卡片自身当时的内嵌世界书及全部顶层/`data.*` 字段）。
2. **废除手写白名单，改以快照整卡为底构造恢复负载**：重写 `buildRollbackMergePayload`（回滚与另存副本共用），不再手写 11 个基础字段与 5 个扩展键的正向白名单，而是以 `snapshotCard` 深拷贝为完整真实数据源，按黑名单仅排除宿主运行态元数据：
   - **原位回滚模式（`executeRollback`）**：仅保留 `currentCard` 上的宿主运营与身份字段（顶层 `avatar`、`name`、`fav`、`tags`、`chat`、`create_date`、`date_last_chat`、`date_added`，以及 `data.name`、`data.tags`、`data.extensions.fav`）；其余全部顶层字段、`data.*`（含 `group_only_greetings`、`character_book`、V2/V3 扩展属性等）及 `data.extensions.*`（含 `regex_scripts`、`tavern_helper`、任意第三方插件自定义键）均通过 `buildDeepMergePatchWithUnset` 精确对齐至 `snapshotCard`（`currentCard` 存在而 `snapshotCard` 不存在的非运营键以 unset 哨兵删除；V1 必填文本键保持字符串以通过宿主 `TavernCardValidator` 校验；`data.extensions.world` 按回滚解析出的目标世界书名写入或还原）。
   - **另存为新角色卡副本模式（`saveAsNewCardCopy`，含 `duplicate` 与原卡已删退化走 `create`）**：仅排除原卡的会话/时间戳/收藏运行态身份（顶层 `avatar`、`chat`、`create_date`、`date_last_chat`、`date_added`、`fav` 与 `data.extensions.fav`），将新 `avatar` 与新 `name`（含 `data.name`）写入副本，并把 `sourceCard` 中包括 `tags` / `data.tags`、`data.group_only_greetings`、`data.character_book`、全部自定义 `data.extensions.*` 及其他 V2/V3 内容字段完整写入新卡（若本次新建了独立克隆主世界书，则将 `data.extensions.world` 设为新主世界书名）。
   - 写后回读验真（`verifyCardMatchesMergePayload`）自动随该完整 `payload` 校验全部恢复字段均已真实落盘。

---

## 3. 验证与收口清单

1. **`npm run verify` 全绿**：`vue-tsc`、全部测试、`vite build`、`check:bundle` 与 `check:privacy`（0 findings）全部通过。
2. **新增合成回归测试**：
   - **跨卡提案拦截**：绑定 A 卡生成 `greeting_add` 提案 → `unbindActiveThreadCard` → 绑定 B 卡 → 调用 `applySelectedStagingDiff`：返回 `conflict` 且零写入 B 卡；`CHARACTER_RENAMED` 后原卡提案 `targetAvatar` 同步更新可正常应用。
   - **未保存手稿保护**：在资产编辑器修改描述使 `hasUnsavedAssetDrafts === true`，切换到 `StagingDiffPane` 点击「应用已勾选」时触发未保存确认横幅，未确认前不发起写入、不丢失描述草稿。
   - **全保真快照回滚与删卡另存**：① 卡片同时拥有主世界书 `WB_Main` 与内容不同的内嵌 `data.character_book`，创建快照并修改/删除内嵌书后执行回滚，卡内原 `data.character_book` 完整恢复；② 卡片含 `data.group_only_greetings`、`tags` 与自定义 `data.extensions.custom_plugin` 字段，创建快照后模拟原卡已从服务端删除，从该快照执行 `saveAsNewCardCopy`（走 fallback `create`），新卡回读完整包含 `group_only_greetings`、`tags` 与 `custom_plugin`。
3. **文档同步与推送**：同步更新 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 中关于快照保留 `character_book`、全卡黑名单排除恢复与提案 `targetAvatar` 归属的描述，验证通过后自动提交并推送至 `origin/feat/phase2-card-assets-and-diff`；未经用户显式授权不得合入 `main`。
