# Active Phase Specification — Phase 3 减法收口契约（Schema 草稿门禁、Zod 1:1 无损边界与第 0 字节 CSP）

> **交接定位**：本文档是 `feat/phase3-mvu-zod-and-sandbox`（基于 `4415dc3`）合入 `main` 前的唯一现行收口契约。此前批次已验证落盘的内容（存量脚本与 `[InitVar]` 保真、沙盒首帧 `stat_data` 对齐、世界书换绑预览拦截、基础 CSP 生成等）已从本文档清理，编码时仅以本文档为准。
>
> **活文档收口规则**：遵守 [AGENTS.md](../AGENTS.md) §3，**以做减法、删掉有损近似代码与切清边界为主，严禁叠加复杂补丁**。验证全绿后自动推送工作分支；获准合入 `main` 时同步 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 并移除本文件。

---

## 1. 待收口范围（2 项 P1 + 1 项沙盒 CSP 顺序加固）

1. **P1 · Schema 存在未保存草稿时阻断脚手架生成/直写（防冲掉未保存 Schema 手稿）**：
   - 现状问题：在下方 Schema 编辑器修改默认值等草稿但尚未保存时，直接到上方切换 CDN 镜像并点击「一键直写脚手架」，脚手架基于磁盘旧卡落盘后调用 `hydrateMvuDraftFromBoundSchema(true)` 清掉了未保存草稿。
2. **P1 · 删除多行缩进重排 + 树视图严守 1:1 无损表达边界（防篡改多行模板字面量或静默丢掉同范围 `.min/.max`）**：
   - 现状问题：① `reindentMultilineExpr` 按 `\n` 切行剥离缩进，破坏了未改动节点内多行反引号模板字符串的真实空格内容；② `parseZodFieldExpression` 将同时含 `.min/.max` 与同范围 `_.clamp` 的节点合并为 `clamp: true`，一旦在树视图修改该节点的 `.describe` 等属性，发射器只输出 `_.clamp` 而丢掉了原本拒绝越界值的 `.min/.max`。
3. **沙盒整页 HTML 始终由工作台掌控第 0 字节 `<head>` 与 CSP（防模板前置标签或注释绕过 CSP）**：
   - 现状问题：`injectStubIntoFrontendDocument` 依赖正则查找模板内的 `<head>` 插入 CSP；若外部模板在 `<head>` 之前放置外链标签，或用 HTML 注释 `<!-- <head> -->` 诱导匹配，CSP 会落于外链之后或注释内部而失效。

---

## 2. 减法收敛契约与核心不变量（单一方向）

### 2.1 Schema 草稿脏态门禁（`MvuStudioPane`）
1. **禁用脚手架按钮并就近提示**：
   - 当 `isSchemaDraftDirty` 为 `true`（即当前 Schema 编辑器存在未保存修改）时，禁用上方脚手架卡片中的「生成脚手架并推入暂存 Diff」与「一键直写脚手架」按钮（函数入口同步设早退守卫），并在按钮上方展示清晰提示：「下方 Schema 编辑器有未保存修改，请先点击『保存 Schema 修改』或『还原草稿』后再执行脚手架 / 更新远端镜像」。
   - 不做复杂的“内存草稿与磁盘脚手架双路合并”，保持单一数据源清晰直观。

### 2.2 Zod 变量树：删除缩进重排 + 严格 1:1 无损往返门禁（`mvuZodParser`）
1. **删除 `reindentMultilineExpr`，未改子树逐字节原样返回**：
   - 直接移除 `reindentMultilineExpr` 函数；当 `isZodSubtreeUnchanged(node)` 为真且 `node.sourceExpr` 存在时，`emitZodFieldExpression` 直接 `return node.sourceExpr`，不对换行或空白字符做任何增删重排，确保未触碰节点内的多行模板字符串、注释与格式 100% 逐字节一致。
2. **严守「树控件无法 1:1 无损发射的组合一律归入 `raw_expr`」铁律**：
   - 在 `parseZodFieldExpression` 中砍掉一切有损合并与隐式重排：
     - **禁止 `.min/.max` 与 `_.clamp` 合并**：只要同一数值链上同时出现了 `.min`/`.max` 与 `.transform(v => _.clamp(...))`（**无论二者数值范围是否一致**），一律将该单节点降级为 `kind: 'raw_expr'`（保留完整原始表达式供行内或源码视图编辑；同步将 `tests/mvuZodAndAudit.test.ts` 中原 `.min(0).max(100).transform(v => _.clamp(v, 0, 100))` 夹具调整拆分为纯 `_.clamp` 结构化节点测试与 `.min + clamp` 降级 `raw_expr` 保真测试）。
     - **禁止修饰符乱序或重复调用的有损重排**：发射器的固定链序为 `<基础构造> → [.int()] → [.min()/.max() 或 .transform(clamp)] → [.or(z.literal)] → [.optional()] → [.default()/.prefault()] → [.describe()]`；若解析时检测到某节点的修饰符顺序违背该阶段单调序（例如 `.default()` 之后又接 `.or()` 或 `.optional()`、`.optional()` 之后又接 `.min()`），或重复调用了单值修饰符（如两个 `.default()`、两个 `.describe()`、两个 `.optional()`），一律将该单节点安全降级为 `raw_expr`，确保任何能进入结构化树控件的节点在编辑任意属性后发射出的代码绝不改变其余规则语义。

### 2.3 沙盒 `srcdoc` 第 0 字节文档壳与前置 CSP 保证（`sandboxRuntimeProvider`）
1. **工作台固定接管 `srcdoc` 起始文档头**：
   - 重写 `injectStubIntoFrontendDocument`，不再在模板中间搜索 `<head>` 插入点：
     - 仅在模板字符串**起始位置**（`^` 锚定，可跳过前导空白与顶层前导 HTML 注释 `<!-- ... -->`，**严禁对全文做全局正则替换以免破坏 `<script>` 内部的字符串字面量**）剥离外层可选的 `<!doctype ...>`、`<html ...>` 与 `<head ...>` 开标签（若原 `<html ...>` 带有安全属性如 `lang`/`class`/`style`/`data-*` 可予以保留；若模板不含 `<body` 标签则用 `<body>...</body>` 包裹主体，若已含则确保末尾闭合 `</html>`）；
     - 无论模板内容如何构造（包括前置 `<script src=...>` / `<img src=...>` 或前置 `<!-- <head> -->` 注释），生成的 `srcdoc` **第 0 字节起固定依次输出** `<!DOCTYPE html>\n<html...>\n<head>\n<meta http-equiv="Content-Security-Policy" ... />\n`（紧随可选 CDN 与宿主运行时桩脚本），从物理字节顺序上保证浏览器解析任何模板内容前 CSP 已在真实 `<head>` 内生效。

---

## 3. 验证与收口清单

1. **`npm run verify` 全绿**：`vue-tsc`、全部 Vitest 测试、`vite build`、`check:bundle` 与 `check:privacy`（0 findings）全部通过。
2. **新增合成回归测试**（严禁真实卡片或隐私数据）：
   - **Schema 脏草稿防冲刷**：挂载 `MvuStudioPane`，将某变量默认值从 `0` 改为 `65`（未保存，`isSchemaDraftDirty === true`），验证上方脚手架直写/暂存按钮处于禁用态并显示保存/还原提示，直接调用动作也不会覆盖内存中的 `65` 草稿；点击「还原草稿」或「保存 Schema 修改」后脚手架按钮恢复可用。
   - **多行模板字符串逐字节保真 & `.min/.max + clamp` 降级保护**：① 构造字段 A（默认值 `"Workshop"`）与字段 B（含带缩进的多行反引号模板字符串 ``z.string().default(`line1\n    indented_line2`)``），修改字段 A 默认值为 `"Library"` 后发射源码，断言字段 B 的多行模板字符串空白与换行逐字符完全不变；② 构造同时含 `.min(0).max(100)` 与 `.transform(v => _.clamp(v, 0, 100))`（以及 `.default("a").optional()` 乱序链）的字段，验证其安全解析为 `raw_expr`，既不阻塞同层常规数值/枚举字段的树形编辑，也不会因树编辑丢失 `.min(0).max(100)`。
   - **沙盒前置外链与注释伪造 `<head>` 的 CSP 顺序保证**：分别向 `buildSandboxSrcdoc`（`allowExternalCdn: false`）传入 `<!-- <head> --><img src="https://example.invalid/x.png"><html><head></head><body>Hi</body></html>` 与 `<script src="https://example.invalid/x.js"></script><html><head></head><body>Hi</body></html>`，断言生成的 `srcdoc` 中 `<meta http-equiv="Content-Security-Policy"` 位于真实 `<head>` 内、不在 HTML 注释中，且字符下标严格小于一切模板标签下标（同时验证 `<script>` 内部包含 `"<head>"` 字面量时不被破坏）。
3. **文档与推送**：微调同步 [docs/ARCHITECTURE.md](ARCHITECTURE.md) 中关于 Zod 1:1 无损结构化门禁与沙盒第 0 字节 CSP 壳的描述，构建确定性 `dist/` 并自动提交推送至 `origin/feat/phase3-mvu-zod-and-sandbox`；未经用户显式授权不得合入 `main`。
