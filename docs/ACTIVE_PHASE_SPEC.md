# Active Phase Specification — Phase 3 存量资产保真、变量树局部发射与沙盒隔离收口契约

> **交接定位**：本文档是 `feat/phase3-mvu-zod-and-sandbox`（基于 `9aa877f`）合入 `main` 前的唯一现行收口契约。Phase 3 主体能力已在 `9aa877f` 落盘并通过基础门禁；历史初始规划内容已全部清理，编码时仅以本文档为准。
>
> **活文档收口规则**：遵守 [AGENTS.md](../AGENTS.md) §3（零重型新依赖、零复杂状态机、局部纯函数收口）。本轮验证全绿后自动推送工作分支；获准合入 `main` 时同步 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 并移除本文件。

---

## 1. 待收口范围（4 项主修复 + 1 项 P2 预览一致性）

1. **存量 MVU 卡切镜像/执行脚手架时保真（防覆盖手写脚本与 `[InitVar]` 调优值）**：消除在已有 `Schema` 脚本和 `[InitVar]` 的角色卡上切换 CDN 镜像或运行脚手架时，整段重写 `Schema` 脚本、丢失自定义初始化逻辑及将 `[InitVar]` 手调值重置回 Schema 默认值的问题。
2. **Zod 变量树局部无损重排与枚举空串保真（防树编辑连带篡改未触碰字段）**：消除修改树上单个字段时重排改写未触碰兄弟/旁系节点源码（如丢失 `.min(10)`）以及枚举发射器过滤合法空字符串 `""` 的问题。
3. **前端界面沙盒首帧 Mock 变量结构对齐（防首帧 `Mvu.getMvuData().stat_data` 为空）**：消除 `SandboxPreviewPane` 首帧传入裸变量表而沙盒运行时按 `{ stat_data }` 结构读取导致首帧空白或报错的问题。
4. **预览沙盒 `srcdoc` 注入显式 CSP 网络隔离策略（防关闭外部 CDN 时仍可外连）**：补齐 `<meta http-equiv="Content-Security-Policy">`，使默认关闭「允许外部 CDN」时彻底阻断模板自带外链图片/样式/脚本及 `fetch` / `XHR` / `WebSocket` 请求。
5. **虚拟预览叠加复用现成目标与基线冲突校验（P2 预览与保存一致性）**：消除主世界书从 `A` 换绑到 `B` 后，沙盒预览仍把原针对 `A` 书的待审 Diff 或未保存草稿叠加进 `B` 书的问题。

---

## 2. 收敛方向与核心不变量（单一方向 · 零复杂机制）

### 2.1 脚手架幂等策略：存量组件仅改导入地址、缺失职责才补齐
1. **已有 MVU 脚本原位替换远端 `import` URL**：
   - 在 `buildMvuZodScaffoldOps` 中，若卡内已存在 `MVU` 加载脚本或 `Schema` 注册脚本，**严禁使用默认模板整段覆盖脚本全文**；改为仅对脚本源码中匹配的官方远端导入地址（`MagVarUpdate(?:@[0-9a-f]+)?/artifact/bundle.js` 与 `tavern_resource(?:@[0-9a-f]+)?/dist/util/mvu_zod.js`）做原位 URL 替换（若原脚本处于禁用态则顺带启用），**100% 保留作者手写的 `Schema` 表达式、辅助函数与自定义 `$(() => { ... })` 初始化逻辑**。
2. **已有世界书条目与局部正则默认存在即保护**：
   - 常规脚手架（非旧版二元数组迁移态）遇到主世界书中**已存在**的 `[InitVar]` 条目、`D1` 更新规则条目，以及卡内**已存在**的对应职责局部正则时，一律**原样保留现有正文与规则，绝不覆盖**（仅在对应职责组件缺失时新建补齐）。
   - 仅在显式执行旧卡迁移（`buildLegacyInitVarMigrationOps`，针对 `legacy_json` 格式 `[InitVar]` 且无现代 `Schema` 脚本的场景）时将旧格式 `[InitVar]` 转换为保留原初始值的干净 YAML；日常从 Schema 向 `[InitVar]` 增量补新键继续走独立且保留存量手调值的 `buildSyncInitVarFromSchemaOp`。

### 2.2 Zod 变量树：未改子树原样保留 `sourceExpr` + 修复枚举空串与数值边界
1. **基于解析快照的未触碰子树原字输出（零 UI 事件耦合）**：
   - 在 `parseZodFieldExpression` 解析每个 `ZodFieldNode` 时，同时记录该节点的原始表达式文本 `sourceExpr` 与解析属性快照（覆盖自身标量规则与直接子节点标识/顺序，兼容 Vue 树组件交互修改与单元测试直接修改节点属性两种路径）。
   - 在 `emitZodFieldExpression` 中，凡某节点及其整棵子树相对解析快照**未发生任何变更**，直接原样输出其 `sourceExpr`（多行嵌套对象保持缩进对齐）；当某容器下仅部分子节点被修改时，容器重排属性列表，**所有未修改的兄弟节点与旁系子树仍各自原字输出 `sourceExpr`**，从根源上保证修改字段 A 绝不改变未触碰字段 B 的任何链式规则或写法。
2. **被编辑节点自身的无损规则修复**：
   - **允许合法空字符串枚举项**：移除 `emitZodFieldExpression` 中对 `enumValues` 的 `v.length > 0` 过滤（仅在数组本身为空时兜底默认项）；在 `ZodTreeNodeItem` 的枚举编辑框展示与解析中支持显式 `""`（或 `''`）字面量与空项往返，不再以 `.filter(Boolean)` 吞掉合法空串选项。
   - **防止 `_.clamp` 静默覆盖独立 `.min/.max`**：在 `parseZodFieldExpression` 解析数值链时，若存在带自定义错误消息参数的 `.min/.max`（多于 1 个参数），或同时存在独立 `.min/.max` 与范围不一致的 `_.clamp` 转换，将该单节点安全降级为 `raw_expr` 保留完整源码，绝不静默丢弃 `.min(n)` / `.max(n)`。

### 2.3 沙盒首帧变量结构统一与 CSP 网络硬隔离
1. **首帧 `initialVariables` 与运行态 `stat_data` 结构对齐**：
   - `SandboxPreviewPane` 调用 `buildSandboxSrcdoc` 时统一传入 `{ stat_data: deepClone(mockStatData.value) }`（与 `syncVariablesToSandbox` 及 `composePreviewScene` 的 `{ stat_data, display_data, delta_data }` 契约一致）。
   - 同时在 `buildRuntimeStubScript` 初始化入口兼容两种入参形态：若传入非空对象未包含对象类型的 `stat_data` 外壳，则将其自身深拷贝作为初始 `state.stat_data`（并同步初始化 `state.display_data`），确保 `getVariables()` 与 `Mvu.getMvuData().stat_data` 在首帧同步脚本与 `$(...)` 回调中均可立即读到完整 Mock 默认值。
2. **`srcdoc` 顶层注入 `<meta http-equiv="Content-Security-Policy">`**：
   - 在 `buildSandboxSrcdoc` 构造 `<head>` 最顶部（位于任何脚本与模板内容之前，覆盖单前端块注入与混合内联容器两种分支）注入显式 CSP `<meta>`（若前端模板源码自带 `<meta http-equiv="Content-Security-Policy"...>` 则一并受更严策略交集约束）：
     - **当 `allowExternalCdn` 为 `false`（默认关闭）时**：注入严格离线策略 `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; style-src 'unsafe-inline' data: blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src blob:; form-action 'none';`，由浏览器内核阻断一切外部脚本/图片/字体/样式及 `fetch` / `XHR` / `WebSocket` 外传通道。
     - **当 `allowExternalCdn` 为 `true`（用户显式开启）时**：仅放行 `https:` 外部资源与请求（`script-src` / `style-src` / `img-src` / `font-src` / `media-src` / `connect-src` 增加 `https:`），仍维持 `frame-src 'none'; form-action 'none';` 与 `sandbox="allow-scripts"` 无同源隔离。

### 2.4 虚拟预览叠加与保存冲突校验对齐（P2）
1. **待审 Diff 逐项叠加前复用 `evaluateSingleOpAgainstFresh`**：
   - 在 `composeVirtualPreviewAsset` 逐条叠加已勾选未应用的 `StagingDiffItem` 前，先以当前 `workingCard`、`workingWb`、`baseAsset.primaryWorldbookName` 与 `baseAsset.avatar` 调用现成的 `evaluateSingleOpAgainstFresh`：凡命中跨卡 `targetAvatar`、跨世界书 `worldbookName` 或 `expectedBefore` 冲突的项一律跳过叠加，并将冲突原因推入 `overlayWarnings` 在预览面板诊断区展示。
2. **未保存世界书草稿叠加校验 `wbOwnerName`**：
   - 叠加未保存世界书条目草稿（`editingWbUid` 为 `'new'` 或条目 `uid`）前，校验 `draft.wbOwnerName`：若非空且与 `baseAsset.primaryWorldbookName` 不一致，同样跳过跨书叠加并写入 `overlayWarnings` 提示。

---

## 3. 验证与收口清单

1. **`npm run verify` 全绿**：`vue-tsc`、全部 Vitest 测试、`vite build`、`check:bundle`（薄启动壳预算 + 无哈希分块 + 零独立 CSS）与 `check:privacy`（0 findings）全部通过。
2. **新增合成回归测试**（严禁真实卡片、私网地址或隐私数据）：
   - **存量 MVU 卡切镜像零破坏**：构造已含自定义初始化代码的 `Schema` 脚本与手调初始值 `65`（不同于 Schema 默认值 `0`）的 `[InitVar]` 卡片，调用切换 `cdnHost`（及 SHA 锁定）的 `buildMvuZodScaffoldOps` 并应用：断言仅更新两条脚本中的远端导入域名/SHA，自定义初始化代码与 `[InitVar]` 中的 `65` 及已有 `D1`/状态栏正则 100% 原样保留。
   - **Zod 树局部编辑保真与空串枚举**：构造含字段 A（带 `z.coerce.number().min(10)` 或 `.min(10).transform(v => _.clamp(v, 0, 100))`）、字段 B（`z.enum(["", "Workshop", "Library"]).default("")`）与字段 C（地点默认值 `"Workshop"`）的 `Schema` 脚本；仅修改字段 C 默认值为 `"Library"` 后发射源码：断言字段 A 的 `.min(10)` 与原表达式及字段 B 的 `""` 枚举项一字未丢；再直接编辑枚举节点本身，验证包含 `""` 的枚举仍能完整往返。
   - **沙盒首帧 Mock 变量可读**：使用Mock 变量 `{ 好感度: 40 }` 生成前端界面 `srcdoc` 并在沙盒环境中执行内联脚本读取 `Mvu.getMvuData().stat_data.好感度` 与 `getVariables().stat_data.好感度`，断言首帧无需等待二次 `postMessage` 即精确读到 `40`。
   - **沙盒 CSP 离线与开启双态校验**：断言 `allowExternalCdn: false` 生成的 `srcdoc`（含整块前端 HTML 与混合内联 HTML 两种模式）在 `<head>` 顶部包含 `default-src 'none'` 与 `connect-src 'none'` 且不含 `https:` 放行源；`allowExternalCdn: true` 时正确放行 `https:` 并保留 `form-action 'none'`。
   - **换绑世界书后预览拦截旧书叠加**：生成针对 `WB_A` 的待审 `worldbook_add` 提案与 `wbOwnerName: 'WB_A'` 的未保存草稿，将资产主世界书换为 `WB_B` 后调用 `composeVirtualPreviewAsset`：断言 `WB_B` 预览内容未被混入 `WB_A` 条目，且 `overlayWarnings` 包含跨世界书提示。
3. **文档与推送**：同步微调 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 中关于脚手架仅更新存量脚本导入 URL、Zod 树未改节点原字保留及沙盒 CSP 隔离的表述，构建确定性 `dist/` 并自动提交推送至 `origin/feat/phase3-mvu-zod-and-sandbox`；未经用户显式授权不得合入 `main`。
