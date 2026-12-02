# Active Phase Specification — Phase 2 脏草稿基线与目标世界书冻结收口契约

> **交接定位**：本文档是 `feat/phase2-card-assets-and-diff`（基于 `dd66413`）合入 `main` 前的唯一现行收口契约。此前批次（生成/写入/切存储全程互斥、跨卡提案 `targetAvatar` 拦截、跨面板未保存手稿守卫、全保真快照与宿主黑名单恢复）均已在 `dd66413` 完成落盘并通过验证；历史已完成条目已全部清理，编码时仅以本文档为准。
>
> **活文档收口规则**：遵守 [AGENTS.md](../AGENTS.md) §3。本轮验证全绿后推送工作分支；获准合入 `main` 时同步 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 并移除本文件。

---

## 1. 待收口范围与明确不做

### 1.1 修复范围（2 项单人顺序操作数据安全漏口）
1. **脏角色卡草稿冻结起始冲突基线（防二次点击普通保存静默覆盖外部修改）**：
   - 现状漏洞：`syncAssetEditorDraftWithBoundAsset(false)` 在同会话同卡片下保留脏 `cardDraft` 时，仍无条件将 `cardBaseline` 更新为了回读的新值。由于手动保存以 `cardBaseline` 作为冲突检测的 `expectedBefore`，第一次保存报冲突并刷新 `boundAsset` 后，用户无需点击「强制覆盖冲突项」，只要再次点击普通「保存角色卡修改」就会把酒馆原生刚改的内容覆盖掉。
2. **世界书条目草稿保存绑定起始目标书名 `wbOwnerName`（防外部换绑后旧草稿写进新书）**：
   - 现状漏洞：打开新建/编辑世界书条目表单时虽已将当时的世界书名锁入 `draft.wbOwnerName`，但保存入口 `saveWorldbookEntry` 仍读取实时 `boundAsset.primaryWorldbookName` 构造操作项（且主世界书未加载分支未检查脏状态即清空表单），导致在酒馆原生换绑至新世界书并经其他子栏保存刷新后，点击「保存条目」绕过了现成跨书冲突守卫直接写进新书。

### 1.2 明确不做（Out of Scope）
- **不为未上线的开发期旧快照增加兼容字段**：Phase 2 尚未合入 `main` 或部署至生产环境，正式环境无旧版裁剪过 `character_book` 的历史快照（且回滚默认留存 `pre_rollback` 快照兜底），不引入额外快照版本位或兼容分支。
- **不引入新弹窗、新状态枚举或新异步锁**：完全复用现有的 op 级期望值冲突检测、跨世界书 `worldbookName` 冲突拦截与三出口冲突横幅。

---

## 2. 核心不变量与收敛契约（单一方向）

**唯一总则**：任何子编辑器字段或表单只要处于**未保存脏编辑态**，就严格冻结其**起始冲突基线**与**起始写入目标**；仅在干净态、该子栏自身保存成功、用户显式确认强制覆盖或主动放弃/重载时才推进基线与目标。

### 2.1 角色卡子编辑器：仅对干净字段推进 `cardBaseline`
1. 在 `workbenchStore` 的非强制同卡同步（`syncAssetEditorDraftWithBoundAsset(false)`）中：
   - 对标量字段（`description`、`first_mes`、`creator`、`character_version`、`creator_notes`）逐项判定：**仅当 `cardDraft[k] === cardBaseline[k]`（干净态）时**，才将 `cardDraft[k]` 与 `cardBaseline[k]` 一并更新为新鲜资产值；若该字段处于脏编辑态，**同时保持 `cardDraft[k]` 与起始 `cardBaseline[k]` 不变**。
   - 对 `alternate_greetings` 数组同理：**仅当草稿数组与 `cardBaseline.alternate_greetings` 完全一致（干净态）时**，才同步更新 `cardDraft.alternate_greetings` 与 `cardBaseline.alternate_greetings`；脏态下保持起始 `cardBaseline.alternate_greetings` 不变。
2. 退出冲突与基线推进时机保持闭合：仅当该子栏普通保存返回 `ok`、点击冲突横幅「3. 强制覆盖冲突项」返回 `ok`、点击「放弃未保存修改」（`resetCardSubEditorDraft`）或点击「1. 重新加载最新资产」（经确认重置）时，才将 `cardBaseline` 与 `cardDraft` 对齐至最新 `boundAsset`。

### 2.2 世界书子编辑器：保存与脏保活全程绑定 `wbOwnerName`
1. **保存与脏检测统一取起始书名**：
   - 在 `AssetsWorkspacePane` 的 `saveWorldbookEntry`（含 `worldbook_add` 与 `worldbook_update`）及 `isWbDirty` 中，一律使用打开/创建该条目表单时锁定的 `draft.wbOwnerName` 作为操作的 `worldbookName`（严禁在保存时改读实时 `boundAsset.primaryWorldbookName`）。
   - 若期间主世界书在外部换绑、重命名或解绑，点击「保存条目」将直接命中 `diffEngine` 现成的 `op.worldbookName !== actualWorldbookName` 冲突拦截，不会静默写入新书；仅当用户在冲突横幅显式点击「3. 强制覆盖冲突项」时，才按现有覆盖出口写入当前绑定世界书。
2. **外部解绑/缺失时保留脏表单与起始归属**：
   - 在 `syncAssetEditorDraftWithBoundAsset(false)` 处理 `primaryWorldbookStatus !== 'loaded' || !asset.worldbook` 分支时，先检查 `!isWorldbookDraftDirty()`：仅当世界书子编辑器无未保存脏草稿时才清空 `editingWbUid` / `wbBaselineEntry` 并更新 `wbOwnerName`；若存在未保存条目草稿，则完整保留表单内容与原 `wbOwnerName` 供用户查看、复制或触发冲突提示。
3. **关闭表单时归位 `wbOwnerName`**：
   - 当条目保存成功（含冲突强制覆盖成功）或用户取消编辑将 `editingWbUid` 置回 `null` 时，同步将 `draft.wbOwnerName` 更新为当前 `boundAsset.primaryWorldbookName ?? ''`。

---

## 3. 验证与收口清单

1. **`npm run verify` 全绿**：`vue-tsc`、全部 Vitest 测试、`vite build`、`check:bundle` 与 `check:privacy`（0 findings）全部通过。
2. **新增合成回归测试**（补充于 `tests/draftPreservation.test.ts`，严禁真实卡片或隐私数据）：
   - **冲突后二次普通保存不覆盖外部修改**：工作台留有未保存 `description`（基线 `V0`、草稿 `V1`），模拟酒馆外部将磁盘卡 `description` 改为 `V2` → 第一次点「保存角色卡修改」返回 `conflict` 且磁盘保持 `V2` → 不点强制覆盖、直接第二次点普通「保存角色卡修改」，**依然返回 `conflict` 且磁盘仍为 `V2`** → 随后点击「3. 强制覆盖冲突项」才写入 `V1` 并对齐新基线。
   - **外部换绑主世界书后旧条目草稿拦截**：卡绑定 `WB_A` 时打开「+ 新建条目」（或编辑存量条目）填写未保存草稿 → 模拟酒馆外部将卡换绑至 `WB_B` → 先在「角色卡」子栏修改另一干净字段并保存（触发同卡资产回读刷新至 `WB_B`，世界书草稿保留）→ 切回「主世界书」点击「保存条目」，**精确返回跨世界书 `conflict`（指明原针对 `WB_A`、当前为 `WB_B`）且 `WB_B` 零改动**；覆盖外部解绑为无世界书时同样不静默丢草稿、保存时报冲突拦截。
3. **文档与推送**：微调同步 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 中子栏草稿冻结起始基线与 `wbOwnerName` 的描述，重新构建确定性 `dist/` 并自动提交推送至 `origin/feat/phase2-card-assets-and-diff`；未经用户显式授权不得合入 `main`。
