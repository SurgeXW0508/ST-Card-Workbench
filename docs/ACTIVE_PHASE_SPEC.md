# Active Phase Specification — Phase 2 数据归属、手稿守卫与全字段快照收口契约

> **交接定位**：本文档是 `feat/phase2-card-assets-and-diff` 合入 `main` 前的最终收口契约。生成与资产写入/存储切换的并发互斥已在 `d6cd429` 收口；本轮聚焦根治单人顺序操作即可触发的三条数据安全漏洞（**解绑/换绑写串卡**、**应用提案或跨子栏操作静默覆盖未保存手稿**、**快照裁剪内嵌书与恢复白名单漏字段**），并补齐顺着宿主与工作台全链路核查出的边界缺口。编码须遵守 [AGENTS.md](../AGENTS.md) §3，仅收敛静态数据归属、草稿边界与恢复负载契约，不引入新的异步状态机。
>
> **活文档收口规则**：验证全绿并获准合入 `main` 时，同步 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 并在合入时移除本文件。

---

## 1. 问题根因与全链路梳理

1. **待审提案缺少角色卡级归属（解绑/换绑串卡链路）**：
   - **现状漏洞**：世界书操作虽记录了 `worldbookName`，但角色卡字段、开场白、局部正则等提案（尤其 `greeting_add`、`regex_add` 等无 `expectedBefore` 的纯新增项）未绑定目标卡 `avatar`；解绑或换绑保留了会话 `stagingDiff`，应用时却直接按当前 `boundCard.avatar` 落盘，导致 A 卡提案静默写进 B 卡。
   - **全链路盲区**：除 `unbindActiveThreadCard` 外，当原卡缺失（`boundCard.missing`）直接重绑已有卡/新建卡、或另存副本勾选「切绑当前会话」时，均会**跳过解绑直接替换 `boundCard`**；此外宿主触发 `CHARACTER_RENAMED` 时若仅按会话摘要 `boundCardAvatar === oldAvatar` 过滤，会漏掉已解绑或已切绑他卡会话中仍归属 `oldAvatar` 的待审提案。
2. **整卡指纹驱动的草稿重置吞掉未保存手稿（跨面板与跨子栏双链路）**：
   - **跨面板链路**：在资产页手写描述后切到 `Diff` 应用一条仅改开场白的提案（或触发冲突重载、快照回滚、换绑/导入世界书、切绑式另存副本），未经过 `guardUnsavedAction` 确认；写后回读使 `cardFingerprint` 变化，`syncAssetEditorDraftWithBoundAsset` 直接按新卡重建草稿，无提示洗掉手写描述。
   - **守卫结算与跨子栏盲区**：① 现成 `confirmPendingGuardedAction` 点击「丢弃并继续」时仅将 `hasUnsavedAssetDrafts` 置 `false`，并未重置 `assetEditorDraft`，若后续动作仅改世界书、遇冲突中止或取消弹窗，脏草稿仍残留且状态失步；② 资产页内部存在三个独立子编辑器（`角色卡`、`主世界书`、`局部正则`），在同一张卡上保存其中一个子栏（或点击角色卡「放弃未保存修改」）时，当前实现会连坐重置另外两个子栏里尚未保存的草稿。
3. **快照省空间裁剪 + 手写字段白名单恢复（结合酒馆后端源码核实的回读陷阱）**：
   - **现状漏洞**：`sanitizeCardForSnapshot` 在已加载主世界书时主动删除了 `data.character_book`（忽略了卡内嵌世界书可能与当前主世界书内容不同），且 `buildRollbackMergePayload` 在有独立世界书时对现存 `character_book` 发送 `unset` 删除；同时恢复负载采用 11 个基础字段 + 5 个扩展键的手写正向白名单，原卡已删退化走 `/api/characters/create`（或从历史快照 `duplicate`）时，快照里的 `data.group_only_greetings`、`tags` 及第三方插件自定义 `data.extensions.*` / V3 字段会被漏掉或残留新期脏键。
   - **已核实酒馆后端契约（防止全卡克隆触发校验 `400` 或回读验真误报）**：
     - `/api/characters/get`（`processCharacter` + `readFromV2`）每次读取都会动态覆写顶层统计与运行态字段（`avatar`、`json_data`、`date_added`、`date_last_chat`、`chat_size`、`data_size`、`chat`、`create_date`），并将 `data.*` 镜像回顶层 V1 字段；当 `data.extensions.talkativeness` 缺失时还会自动回填顶层 `talkativeness = 0.5`（`fav` 同理回填 `false`）。若恢复负载把 `chat_size` / `data_size` 带入写后回读验真，或对顶层 `talkativeness` / V1 必填键发送 `unset`，会直接触发 `TavernCardValidator` `400` 拒绝或 `verifyCardMatchesMergePayload` 必败误报。

---

## 2. 收敛方向与核心不变量

### 2.1 待审提案绑定角色卡身份 `targetAvatar`（单一方向）
1. **提案创建与持久化全链路透传**：
   - `StagingDiffItem` 新增可选字段 `targetAvatar?: string`（保持 `schemaVersion: 1` 向后兼容）。协议解析（`<cw_patch>`）与手动编辑生成提案时，一律写入当前绑定卡 `avatar`。
   - 会话加载归一化（`normalizeStagingDiff`）、生成落盘克隆与备份合并克隆三条路径均完整保留非空 `targetAvatar`。
2. **历史遗留项自愈与全换绑入口锁定**：
   - 在 `normalizeThreadDocument` 加载期，以及**任何**清空或替换会话 `boundCard` 的入口（`unbindActiveThreadCard`、`bindActiveThreadToExistingCard`、`createNewCardAndBindCurrentThread`、`saveAsNewCardCopy` 切绑分支）变更 `boundCard` 之前：若原 `boundCard?.avatar` 存在，先为当前会话所有 `status !== 'applied'` 且尚未记录 `targetAvatar` 的提案补记原 `avatar`，杜绝任何绕过 `unbind` 的换绑路径裸奔。
3. **宿主改名全会话同步迁移**：
   - 宿主触发 `CHARACTER_RENAMED`（`oldAvatar -> newAvatar`）时，除迁移活跃会话与索引摘要外，遍历加载非活跃会话文档：凡 `boundCard?.avatar === oldAvatar` **或** `stagingDiff` 中含 `targetAvatar === oldAvatar` 的会话，一并更新为 `newAvatar` 并持久化（已解绑但保留了原卡待审提案的会话同样准确跟随改名）。
4. **跨卡冲突硬拦截与显式重核对出口**：
   - `evaluateOpsAgainstFresh` / `evaluateSingleOpAgainstFresh` 显式接收当前目标卡权威 `avatar`，并在**所有操作类型分支之前**（含 `greeting_add`、`regex_add`、`worldbook_add` 等无旧值比对的新增项）优先校验：若 `item.targetAvatar` 存在且不等于当前目标卡 `avatar`，一律判定为 `conflict`（明确提示提案原归属角色卡与当前绑定卡不符），阻断静默跨卡落盘。
   - 用户显式点击单条「按当前基线重新核对」（`rebaselineDiffItem`）时，将该条目的 `targetAvatar`（及世界书类操作的 `worldbookName`）更新为当前绑定卡并刷新 `expectedBefore`，随后立即对当前资产重跑一次冲突核验（若当前卡不存在对应序号/`uid`/`id` 仍诚实保持冲突提示）；或在冲突横幅点击「仅对冲突项确认强制覆盖」显式放行本次写入。

### 2.2 未保存手稿守卫闭环与子编辑器隔离（单一方向）
1. **修复 `guardUnsavedAction` 确认语义并覆盖全部整卡变更入口**：
   - 用户在未保存确认横幅点击「丢弃并继续」时，**先调用 `syncAssetEditorDraftWithBoundAsset(true)` 真正将全部未落盘草稿重置回当前基线并清零脏状态**，再执行挂起动作，消除确认后草稿残留与脏标记失步。
   - 向 `StagingDiffPane` 与 `AssetsWorkspacePane`（双栏与单栏布局一致）注入 `guardUnsavedAction`，统一门控以下会重写整卡基线或切换绑定目标的操作：
     - `StagingDiffPane`：应用已勾选提案（含强制覆盖冲突重试、跳过快照重试）、部分失败一键回滚、冲突出口「重新加载最新资产」、**勾选了「切绑至新副本」**的另存副本；
     - `AssetsWorkspacePane`：快照回滚（含部分失败回滚）、换绑/新建/导入内嵌主世界书、冲突出口「重新加载最新资产」、**勾选了「切绑至新副本」**的另存副本、未绑卡态快修绑定。（注：**未勾选**切绑当前会话的纯另存副本不改动当前绑定卡，无需打断或丢弃手稿。）
2. **同卡局部手动保存的子编辑器脏状态隔离**：
   - 将草稿归属键改为仅绑定会话与卡片身份（`${threadId}::${avatar}`），把整卡/世界书指纹变化从“全量推倒重来”改为**按子栏脏状态增量同步**：
     - 当 `force === false` 且仍处同一会话同一角色卡时（例如用户在「角色卡」子栏改了描述未保存，先切去「局部正则」或「主世界书」保存了一条修改）：仅推进 `cardBaseline` 并同步**未处于脏编辑态**的字段与子编辑器，完整保留另一子栏尚未保存的手写草稿；
     - 「角色卡」子栏自身的保存成功与「放弃未保存修改」仅重置 `cardDraft` / `cardBaseline`，不再连带清空正在编辑的「主世界书」或「局部正则」表单草稿。

### 2.3 全保真快照与“全卡克隆减宿主运行态黑名单”恢复（单一方向）
1. **快照无条件保留 `data.character_book`**：
   - `sanitizeCardForSnapshot` 仅移除冗余序列化镜像串 `json_data`，**无条件原样保留 `data.character_book` 及卡内全部顶层/`data.*`/`data.extensions.*` 字段**（不再因当前加载了主世界书而剥离内嵌书；同步更新旧单测中关于剥离 `character_book` 的过期断言）。
2. **废除手写正向白名单，按宿主读写契约构造全卡恢复负载**：
   - 重构角色卡恢复负载构造器（供原位回滚 `executeRollback` 与另存副本 `saveAsNewCardCopy` 的 `duplicate` / 删卡 `create` 退化路径共用）：以 `snapshotCard` / `sourceCard` 深拷贝为完整内容真值，结合 `buildDeepMergePatchWithUnset` 对齐 `currentCard`（快照不存在而当前卡多出的非运营键发送宿主 `unset` 哨兵删除），仅按模式排除宿主运行态与动态计算字段：
   - **两模式共同排除的宿主瞬态与运行态键**（绝不写入、绝不 `unset`，避免污染 PNG 或与 `/api/characters/get` 动态重算值冲突）：
     - 顶层 `avatar`（仅作路由主键）、`json_data`、`shallow`、`date_added`、`date_last_chat`、`chat_size`、`data_size`、`chat`、`create_date`。
   - **原位回滚模式（`executeRollback`）额外保留当前卡的运营身份**：
     - 排除顶层 `name`、`fav`、`tags` 以及 `data.name`、`data.tags`、`data.extensions.fav`（保持当前角色名、收藏与标签不变）；
     - `data.extensions.world` 按回滚解析出的目标主世界书名写入（若快照本身无 `world` 且当前有，则按快照精确还原为空或 `unset`）；
     - 其余全部 `data.*`（含 `character_book`、`group_only_greetings` 及任意 V2/V3/自定义键）、全部 `data.extensions.*`（含 `regex_scripts`、`tavern_helper`、`depth_prompt` 及任意第三方扩展自定义键）与其余非运营顶层键，一律按 `snapshotCard` 全量精确恢复或 `unset`（彻底移除旧的 `hasStandaloneWorldbookData` 条件删 `character_book` 逻辑）。
   - **另存为新角色卡副本模式（`saveAsNewCardCopy`，含 `duplicate` 与原卡已删退化走 `create`）**：
     - 写入新 `name` 与 `data.name`，将副本私有收藏态初始化为 `fav: false`、`data.extensions.fav: false`，将 `data.extensions.world` 设为新建独立克隆主世界书名（无独立世界书时为 `""`）；
     - 将 `sourceCard` 中的 `tags` / `data.tags`、`data.character_book`、`data.group_only_greetings`、全部自定义 `data.extensions.*` 及其他 V2/V3 内容字段完整写入新卡（并对 `duplicate` / `create` 初始卡上多出的非源卡扩展键如多余默认键执行精确对齐/清理）。
   - **宿主校验器与 `readFromV2` 镜像一致性保障**：
     - 保持 `spec` / `spec_version`、6 个 V1 顶层字符串镜像键（`name`、`description`、`personality`、`scenario`、`first_mes`、`mes_example`）、`creatorcomment`（镜像 `data.creator_notes`）及 V2 `TavernCardValidator` 必填基础键始终为合法类型且绝不置为 `unset`；
     - 顶层 `talkativeness` 严格对齐宿主 `readFromV2` 语义（`sourceCard` 含 `data.extensions.talkativeness` 时同步同值；缺失时对 `data.extensions.talkativeness` 发 `unset` 并将顶层 `talkativeness` 置为宿主回填默认值 `0.5`），确保写后 `verifyCardMatchesMergePayload` 全字段回读验真 100% 精确通过；同时保留 `tavernHelperChanged` 检测以维持脚本变更重进角色提示。

---

## 3. 验证与收口清单

1. **`npm run verify` 全绿**：`vue-tsc`、全部测试、`vite build`、`check:bundle`（薄启动壳预算 + 无哈希分块 + 零独立 CSS）与 `check:privacy`（0 findings）全部通过。
2. **合成数据专项回归测试（严禁真实卡片或隐私数据）**：
   - **跨卡提案归属与改名闭环**：① 绑定 A 卡生成 `greeting_add` / `regex_add` 提案 → 解绑（及测试 `boundCard.missing` 直接重绑）→ 绑定 B 卡 → `applySelectedStagingDiff` 精确返回跨卡 `conflict` 且 B 卡零改动；② 解绑后触发宿主 `CHARACTER_RENAMED (A -> A_new)`，重绑回 `A_new` 后原提案 `targetAvatar` 已同步迁移可正常应用；③ 在 B 卡显式执行 `rebaselineDiffItem` 或冲突强制覆盖后可按用户意图应用。
   - **手稿守卫与跨子栏草稿隔离**：① 在「角色卡」子栏手写未保存描述，切去 `Diff` 点击「应用选中项」（以及测试点击快照回滚、换绑世界书）时均被未保存确认横幅拦截，未确认前零写盘、手稿不丢；点击「丢弃并继续」后草稿与脏状态同步归零并完成应用；② 在「角色卡」子栏保留未保存描述的同时，切去「局部正则」或「主世界书」子栏保存单条修改，保存成功后「角色卡」子栏中的未保存描述依然完整保留。
   - **全保真快照、回滚与删卡另存恢复**：① 卡片同时绑定主世界书 `WB_Main` 并携带内容不同的内嵌 `data.character_book`，拍快照后修改或删空卡内 `character_book` 再执行回滚，卡内原 `data.character_book` 完整恢复且不报错；② 卡片含 `data.group_only_greetings`、`tags`、自定义 `data.extensions.custom_plugin`、自定义 V3 字段及宿主统计字段（`chat_size`、`data_size`、`date_last_chat`），拍快照后模拟服务端删除原卡，从快照执行 `saveAsNewCardCopy`（退化走 `/api/characters/create`），新卡写后回读验真通过且完整保留 `group_only_greetings`、`tags`、`custom_plugin` 与内嵌/独立世界书内容。
3. **文档同步与分支推送**：编码收口时同步更新 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 中关于快照无条件保留 `character_book`、全卡黑名单排除恢复、子栏草稿隔离与提案 `targetAvatar` 归属的表述；验证全绿后自动提交并推送至 `origin/feat/phase2-card-assets-and-diff`，等待用户授权后再合入 `main`。
