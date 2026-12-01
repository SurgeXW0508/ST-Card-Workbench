# Active Phase Specification — Phase 2 合入前收尾与资产安全加固方案

> **交接定位**：本文档是 `feat/phase2-card-assets-and-diff` 合入 `main` 前的唯一有效收尾契约。Phase 2 主体功能已在 `5ffac0ab` 落地（原始阶段契约保留在 Git 历史 `021ef3c` 中）；本轮聚焦修复合入前审查确认的 6 项 P1 数据安全问题与 2 项交互收尾，编码须严格遵守 [AGENTS.md](../AGENTS.md) §3（个人工具尺度、核心资产零静默丢失红线、薄启动壳性能预算）与 [docs/ARCHITECTURE.md](ARCHITECTURE.md)。
>
> **活文档收口规则**：本轮修复验证通过并获准合入 `main` 时，须将加固后的契约同步写入 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 的 `Current Implemented Baseline`，并在合入时移除本文件。

---

## 1. 修复范围与边界

### 1.1 本轮修复范围（In Scope）
1. **新建世界书写前清洗与去重（P1-1）**：消除“先按原名查重、落盘清洗后撞名覆盖已有世界书”的时序漏洞。
2. **会话—资产身份强绑定与切换/写入闭环（P1-2）**：消除切会话加载窗口内“带旧卡目录发新会话”以及异步写入晚到覆盖新会话视图的串卡问题。
3. **世界书操作绑定书本身份 & 手动编辑仅提交脏字段（P1-3）**：阻断换绑后旧提案凭巧合 `uid` 误写新书；消除手动保存世界书条目/局部正则时改坏未编辑字段（含逗号正则关键词拆分、`delayUntilRecursion` 布尔变数字等）。
4. **角色卡写后按期望结果回读验真（P1-4）**：针对宿主 `writeCharacterData` 写盘失败返回 `false` 但 `/api/characters/merge-attributes` 仍回 HTTP `200` 的行为，改为按回读卡实际字段验真结算。
5. **快照恢复三项闭环（P1-5）**：补齐跨世界书回滚前的目标旧书备份保护、原卡已删另存副本时的内嵌世界书（`data.character_book`）携带恢复，以及快照仓库同卡单飞串行化（消除孤儿清理误删并发新快照）。
6. **重生成候选隔离与恢复必落盘（P1-6）**：防止重生成期间旁路操作（如切换讨论/改卡模式）将临时空占位写入磁盘，确保失败/停止恢复后磁盘与内存一致。
7. **面板切换草稿保活与宿主刷新即时重验（两项收尾）**：消除切面板/切布局无提示丢弃未保存编辑草稿，以及侧边停靠写卡后用过期上下文把酒馆当前角色切回旧卡的问题。

### 1.2 明确不做（Explicit Non-Goals）
- 不引入跨标签页/跨设备文件锁、后台多角色并行生成队列或重型事务状态机。
- 不修改 SillyTavern Core 或伴生扩展源码；所有防护均在工作台边界内闭环。
- 不改变薄启动壳架构（`dist/index.js <= 15 KB`、零独立 CSS 门禁保持不变）。

---

## 2. 子系统收敛方向与核心不变量

### 2.1 新建世界书写前名称清洗与碰撞拦截（单一方向）
- **已核实宿主事实**：SillyTavern `/api/worldinfo/edit` 对请求中的 `name` 执行 `sanitize-filename` 清洗后直接原子写盘，若清洗后文件名与既有世界书重合，磁盘原文件立即被覆盖，事后检查列表无法挽回。
- **收敛方向**：在发出任何 `/api/worldinfo/edit` 创建请求之前，先在客户端完成等价的文件名安全清洗与大小写不敏感查重。
- **核心不变量**：
  1. **写前合法性与等价清洗**：提取与宿主 `sanitize-filename` 规则对齐的纯函数（剔除控制字符、`/ ? < > \ : * | "`、末尾点与空格、Windows 保留设备名及超长字节截断）：
     - 若用户显式输入的自定义世界书名含非法字符导致清洗后为空或与输入不一致，直接报错拒绝创建并提示合法命名，**严禁发往 `/api/worldinfo/edit`**；
     - 若由角色名自动派生的默认世界书基名（如 `<卡名>_WB`）含需清洗字符，先清洗为安全非空基名，再进入去重流程。
  2. **按清洗后键集合去重**：拉取宿主最新世界书列表后，同时构建原始名与清洗后名称的小写集合；候选名及自动追加的 `_2, _3...` 后缀必须满足“清洗后等于自身，且不在小写集合中”，校验通过后才首次调用 `/api/worldinfo/edit`。
  3. **保留写后双确认**：写后刷新宿主世界书列表确认精确名称存在、直读 `/api/worldinfo/get` 校验指纹继续保留作为兜底校验。

### 2.2 会话—资产身份强绑定与切换/写入门禁（单一方向）
- **收敛方向**：保持“单活动生成、单串行宿主写入”的简单模型——切会话同步清退旧资产投影，资产加载或写入未就绪时在入口处直接拦截跨卡操作，同时在结算侧校验发起时的绑定身份。
- **核心不变量**：
  1. **切换同步清空旧投影**：在 `selectThread`、`loadThreadIntoView`、`switchToTargetCard`、`createThread`、`unbindActiveThreadCard` 等任何改变当前活跃会话或绑定卡的路径中，改变 `activeThread`（或其 `boundCard`）的**同一同步节拍内立即清空 `boundAsset` 与 `cardSnapshotsIndex`**，彻底消除“`activeThread` 已切到 B，`boundAsset` 仍留着 A”的异步窗口。
  2. **绑卡会话未就绪禁发**：若当前活跃会话存在 `boundCard.avatar`：
     - 当 `assetLoading` 为真时，禁止发起 `sendUserMessage`、`regenerateAssistantMessage` 与 `triggerOrganizeIntoPatch`（界面禁用发送并给出加载中提示）；
     - 当绑定资产读取失败或目标卡缺失（`boundAsset === null`）时，同样阻断带卡对话发送并提示先重试加载、恢复卡片或解绑为自由脑暴会话，防止绑卡会话在无目录状态下裸发产生错位提案。
  3. **写入期间禁切与定向结算双保险**：
     - 当 `isWritingAsset` 为真时，Store 与 UI 统一阻断切换会话、新建/删除会话、换绑/解绑角色卡、刷新状态与切换存储模式（写完再切）。
     - 所有资产写入动作在入口处同步锁定 `{ originThread, originAvatar, originStorage }`：写后对 `stagingDiff` 条目状态的更新仅作用于 `originThread` 并持久化至 `originStorage`；对视图 `boundAsset`、`cardSnapshotsIndex` 与 `hasUnsavedAssetDrafts` 的刷新，仅当 `activeThread === originThread` 且当前绑定 `avatar === originAvatar` 时才写入界面状态。

### 2.3 世界书操作书本身份校验 & 手动编辑器脏字段增量提交（单一方向）
- **收敛方向**：世界书补丁操作显式携带目标世界书名称；手动编辑器只为实际修改过的字段生成补丁。
- **核心不变量**：
  1. **世界书补丁携带 `worldbookName`**：`worldbook_add`、`worldbook_update`、`worldbook_delete` 在创建时（含 AI `<cw_patch>` 解析与手动编辑）均记录当时的主世界书名称 `worldbookName`（对不含该字段的历史遗留待审项，按“书名未知需人工重新核对”或兼容当前书处理，但新生成项必填）。
  2. **换绑冲突拦截**：在 `evaluateOpsAgainstFresh`（含写前校验与切换/刷新后的 `recheckStagingDiffAgainstAsset`）中，将新鲜读取的 `primaryWorldbookName` 一并传入核对。若世界书操作的 `worldbookName` 与当前卡实际绑定的主世界书名不一致（含已换绑他书或主世界书缺失），立即判定为冲突并指明原书名与当前书名，即使新书中碰巧存在同 `uid` 且字段值相同也严禁静默写入；仅当用户显式执行“确认强制覆盖到当前主世界书”时才允许应用。
  3. **手动编辑严格只提交脏字段**：
     - 世界书条目编辑器（编辑已有 `uid`）与局部正则编辑器（编辑已有 `id`）在载入条目时保存初始表单状态与原始条目快照；点击保存时逐项比对表单控件是否被用户修改：
       - 若无任何控件变化，直接提示无改动并返回，不发起写入事务；
       - 仅将用户实际改动过的字段写入更新补丁（`fields` / `patch`）及对应的 `expectedBefore`；未触碰的控件（如未改动的关键词框、未改动的递归设置、未改动的正则 `trimStrings`）以及编辑器未展示的未知原始字段一律不进入补丁，从而 100% 保留含逗号正则关键词（如 `/a,b/`）与原始数据类型。
     - 对 `delayUntilRecursion` 字段，编辑器模型须忠实保持原始条目的布尔或数值语义：未改动时不提交；用户主动修改时按酒馆对应语义写入，不得因打开再保存其他字段就把 `true/false` 静默转成 `1/0`。

### 2.4 角色卡写后按期望结果回读验真（单一方向）
- **已核实宿主事实**：SillyTavern `writeCharacterData` 内部 `catch` 写盘错误仅返回 `false`，而 `mergeCharacterUpdate` 未检查该返回值直接返回 `{ ok: true }`（HTTP `200`）。
- **收敛方向**：所有经 `/api/characters/merge-attributes` 的写入均以写后新鲜回读 `/api/characters/get` 的实际字段内容作为唯一成功判据。
- **核心不变量**：
  1. **逐项验真结算（`executeOps`）**：在写前内存试算阶段保留每条角色卡操作合并后的期望目标状态（或期望字段快照）；`merge-attributes` 返回后读取新鲜卡 JSON，校验被触及的角色文本字段（含 V1 顶层与 `data.*`）、主/额外开场白数组及局部正则数组是否与期望状态完全一致：
     - 一致则正常结算为 `applied`；
     - 若回读结果未反映期望修改（如仍为写前旧值），必须按角色卡写入失败结算：同批无世界书写入时整体返回 `error`（全部卡提案保持 `pending` 与原勾选态）；同批世界书已写成功时返回 `partial_failure`（仅世界书项标为 `applied`，未生效的卡项留在待审并提供一键回滚至写前快照）。
  2. **全写卡路径一致验真**：`executeRollback`、`bindOrCreatePrimaryWorldbook` 与 `saveAsNewCardCopy` 在执行 `merge-attributes` 后，同样校验回读卡的受控内容字段、`data.extensions` 受管键与 `data.extensions.world` 绑定值均已精确落盘，任一不符立即报错返回失败。

### 2.5 快照恢复三项闭环（单一方向）
- **收敛方向**：在不引入额外存储表或复杂向导的前提下，补齐跨书回滚保护、内嵌世界书携带与同卡快照串行锁。
- **核心不变量**：
  1. **跨世界书回滚双侧留底**：在 `executeRollback` 中，若目标快照记录的 `WB_target = snapshotDoc.primaryWorldbookName` 非空、与当前卡绑定的 `freshAsset.primaryWorldbookName` 不同，且宿主当前存在同名世界书 `WB_target`：
     - 在覆盖 `WB_target` 之前，先直读服务端当前的 `WB_target`；若其内容与 `snapshotDoc.worldbook` 不同，除留存当前卡的常规 `pre_rollback` 快照外，**额外向当前卡的快照库追加一份携带该 `WB_target` 覆写前完整内容的 `pre_rollback` 保护快照**（标题明确标注原世界书名，若快照失败且未显式跳过则中止回滚），确保 `WB_target` 在换绑期间新增的内容可随时一键恢复。
  2. **无主世界书时的内嵌世界书（`data.character_book`）闭环**：
     - 在 `buildRollbackMergePayload`（回滚与另存副本共用）中纳入对 `data.character_book` 的精确处理：当目标状态无独立主世界书且源快照卡内含有非空 `data.character_book` 时，在合并负载中完整写入 `data.character_book`；当目标状态无该内嵌书而当前卡存在时，在回滚路径使用 unset 哨兵清除（另存副本走 `duplicate` 或原卡已删退化走 `create` 时均完整保留快照内的唯一内嵌世界书，不发生静默丢失）。
  3. **快照仓库按卡单飞串行化**：
     - 在 `SnapshotRepository` 内按 `cardKey`（或仓库实例级单飞队列）串行化所有变更操作（`ensureInitialBaseline`、`createSnapshot`、`deleteRollingSnapshot`、`migrateCardRename` 及导入恢复写入），保证同一张卡的“写快照文件 → 读改写索引 → 孤儿文件扫描清理”严格原子串行执行，彻底消除手动快照、初始基线与写前快照并发互删刚落盘文件的竞态。

### 2.6 重生成候选隔离与异常恢复必落盘（单一方向）
- **收敛方向**：重生成全过程对持久化层保持无副作用隔离——未成功替换前绝不让空占位落盘，失败/停止还原后确保磁盘与内存一致。
- **核心不变量**：
  1. **旁路保存不写出空回复**：重生成（含单条回复与 `<cw_read>` 多跳续读链重生成）运行期间，无论是切换「讨论/改卡」模式、调整待审 Diff、重命名会话还是触发排空，写入存储的会话文档快照都必须保留**重生成启动前的原始消息链与原 `stagingDiff` 基线**（可通过运行器提供待落盘安全克隆转换，或将流式候选与已提交消息数组解耦直至整轮成功再原子替换），绝不允许把 `content: ''` 的临时重生成占位写进磁盘。
  2. **终态一致性**：重生成成功替换时正常持久化新链；重生成因取消、空响应或报错而还原原消息链（并附加提示信息）时，内存与磁盘上保留的都必须是完整原回复（若运行期间发生过旁路元数据修改并落盘，收尾时同步补写一次含原回复与最新元数据的会话文档）。

### 2.7 编辑器草稿保活与宿主活动角色刷新重验（单一方向）
- **面板与布局切换草稿不丢失**：
  1. 在同一绑定卡会话内切换工作台标签页（双栏右侧 `资产 / Diff / 配置` 及单栏/停靠态 `对话 / 资产 / Diff / 配置`）时，保持 `AssetsWorkspacePane` 的未保存编辑草稿存活（如对已打开的资产面板采用 `v-show` 保活，或将编辑草稿托管于会话级内存状态），切去查看 Diff/对话再切回时表单内容原样保留。
  2. 切换全屏双栏与侧边停靠布局（或视口跨越断点）时，同样保留当前编辑草稿；若因结构切换会导致草稿重置，必须先走 `guardUnsavedAction` 确认提示，严禁静默清空。
- **宿主原生角色面板刷新前即时重验上下文**：
  - 在 `HostAssetBridge.mergeCharacterAttributes` 完成写卡请求、`await getOneCharacter(avatar)` 与 `await eventSource.emit(CHARACTER_EDITED, ...)` 之后，在决定是否调用 `selectCharacterById` 之前，**必须重新调用 `this.getContext()` 获取宿主此刻最新的 `characterId`、`groupId` 与 `characters` 索引**；仅当此刻宿主未处于群聊且当前选中角色仍精确等于刚写入的 `avatar` 时，才调用同 ID `selectCharacterById(idx, { switchMenu: false })`，绝不把期间已切到角色 B 的宿主界面强行切回角色 A。

---

## 3. 验证与文档收口清单

1. **`npm run verify` 全绿**：`vue-tsc`、全部单元/集成测试、`vite build`、`check:bundle`（薄启动壳预算 + 无哈希分块 + 零独立 CSS）与 `check:privacy`（0 findings）全部通过。
2. **必须新增的合成回归测试**（纯合成数据，禁止真实卡、预设、路径或凭据）：
   - **P1-1**：新建世界书传入含 `:` / `/` / `?` 等将被清洗字符且清洗后撞上既有世界书名时，在发起 `/api/worldinfo/edit` 前即拦截报错，既有世界书零写入；默认派生名含特殊字符时先清洗再去重成功创建。
   - **P1-2**：从绑卡会话 A 切到会话 B，在 B 的资产请求尚未返回时：`boundAsset` 已为 `null` 且发送被拦截；A 的在途资产写入期间禁止切会话，且即便模拟晚到结算也不会改写 B 的 `boundAsset` 或遗漏更新 A 的 `stagingDiff`。
   - **P1-3**：卡从 `WB_1` 换绑到含相同 `uid` 与相同字段值的 `WB_2` 后，旧世界书 Diff 提案准确报书名不一致冲突；手动编辑已有世界书条目仅修改 `content` 时，原有的含逗号正则关键词（如 `["/foo,bar/i"]`）与布尔型 `delayUntilRecursion: true` 在落盘后分毫不差；手动编辑局部正则仅改 `replaceString` 时未触碰字段不变。
   - **P1-4**：模拟宿主 `/api/characters/merge-attributes` 返回 HTTP `200` 但后续 `/api/characters/get` 仍返回未修改旧卡：单卡修改返回 `error` 且 Diff 保持 `pending` + 勾选；世界书+角色卡同批修改返回 `partial_failure`（世界书标 `applied`，角色卡项留待审）。回滚、换绑、另存副本遇静默未落盘同样准确报错。
   - **P1-5**：① 卡从 `WB_old` 换绑 `WB_new` 且 `WB_old` 新增条目后回滚至旧快照，自动额外留存含 `WB_old` 覆写前内容的保护快照并可由此恢复 `WB_old`；② 原卡已删除、从仅含 `data.character_book`（无主世界书）的历史快照另存为新卡副本，新卡完整携带 `data.character_book`；③ 并发调用手动快照与写前快照（同卡），两个快照文件与索引均完整保留，零孤儿误删。
   - **P1-6**：重生成流式进行中调用 `setAuthoringMode` 触发会话落盘，随后模型请求抛错或中止：重新从存储加载该会话后，原助手回复正文与思考链完整无损（非空串）。
   - **收尾两项**：① 在资产面板修改描述草稿未保存，切到 `Diff` 再切回 `资产`（以及切换全屏/停靠），草稿不静默丢失；② 模拟写角色 A 的异步等待期间宿主 `characterId` 切至角色 B，写完后不调用针对 A 的 `selectCharacterById`。
3. **架构台账同步（[docs/ARCHITECTURE.md](ARCHITECTURE.md)）**：
   - 更新 Phase 2 基线说明，记录写前文件名清洗去重、会话—资产同步清退与定向结算、世界书操作书名绑定与手动增量补丁、角色卡写后字段级回读验真、跨书回滚双侧快照保护及重生成持久化隔离。
4. **分支提交与推送**：
   - 在 `feat/phase2-card-assets-and-diff` 完成验证后自动提交并推送至 `origin/feat/phase2-card-assets-and-diff`；未经用户显式授权不得合入 `main`。
