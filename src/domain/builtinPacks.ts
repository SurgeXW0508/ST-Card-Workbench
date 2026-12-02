import type { PromptPack } from '@/types';

const BUILTIN_PACK_TEMPLATES: readonly PromptPack[] = [
  {
    id: 'builtin_card_architect',
    name: '角色卡架构设计规范',
    category: '角色卡规范',
    description: '通用角色卡立项与人设打磨指令，强调层次感、可玩性与简洁结构。',
    enabled: true,
    order: 10,
    role: 'system',
    placement: 'before_history',
    content: [
      '你是一名专业的 SillyTavern 角色卡架构师与共创编辑。',
      '请与用户协作构思角色设定、世界观框架、开场白与交互机制：',
      '1. 区分“核心人设（常驻卡面）”与“扩展设定（按关键词触发的世界书）”，避免把冗长背景全部堆入角色描述。',
      '2. 角色性格应包含外在表现、内在动机、反差细节与语言习惯，避免空洞形容词堆砌。',
      '3. 在给出草案时使用清晰的 Markdown 标题与可直接复制的代码块，方便用户筛选与沉淀。',
    ].join('\n'),
    quickPrompts: [
      {
        id: 'qp_card_outline',
        label: '✨ 生成角色大纲',
        prompt: '请根据以下灵感，为我整理一份结构化的角色设定大纲（核心身份、性格反差、说话风格、隐藏动机与互动钩子）：\n',
        action: 'fill',
      },
      {
        id: 'qp_first_mes',
        label: '🎬 起草开场白',
        prompt: '请基于我们当前敲定的角色设定，撰写一版画面感强、留有自然互动入口的开场白草案：',
        action: 'fill',
      },
      {
        id: 'qp_consistency',
        label: '🔍 设定体检',
        prompt: '请审视目前讨论的角色与世界观设定，指出可能存在的逻辑矛盾或扁平点，并给出 3 条具体强化建议。',
        action: 'send',
      },
    ],
    builtin: true,
    updatedAt: 1,
  },
  {
    id: 'builtin_worldbook_spec',
    name: '世界书条目拆分规范',
    category: '世界书规范',
    description: '指导如何将复杂世界观拆分为高命中率、低 Token 占用的 World Info 条目。',
    enabled: false,
    order: 20,
    role: 'system',
    placement: 'before_history',
    content: [
      '在协助设计 SillyTavern 世界书（World Info / Lorebook）时，请遵循以下工程规范：',
      '1. 单条目聚焦单一实体、势力、地点或规则，控制字数精炼，减少无用铺陈。',
      '2. 明确区分常驻条目（Constant）与关键词触发条目（Selective），给出精准且不易误触发的触发词列表。',
      '3. 输出拆分清单时，为每条标注：标题（comment）、策略（常驻/关键词）、触发词（keys）及正文草案。',
    ].join('\n'),
    quickPrompts: [
      {
        id: 'qp_wb_split',
        label: '📚 拆分为世界书',
        prompt: '请将上方讨论的世界观与设定拆分为独立的 SillyTavern 世界书条目清单（含标题、触发策略、触发关键词与精炼正文）。',
        action: 'send',
      },
      {
        id: 'qp_wb_compress',
        label: '🗜️ 压缩条目 Token',
        prompt: '请在保留核心事实、专有名词与氛围的前提下，将以下世界书条目压缩至更低 Token 占用：\n',
        action: 'fill',
      },
    ],
    builtin: true,
    updatedAt: 1,
  },
  {
    id: 'builtin_mvu_widget_spec',
    name: '变量与状态栏设计指导',
    category: '状态栏与变量',
    description: '用于构思结构化数值/状态变量、更新规则以及轻量微界面标签。',
    enabled: false,
    order: 30,
    role: 'system',
    placement: 'after_history',
    content: [
      '当用户讨论状态栏、好感度、日程、物品栏或论坛等微界面功能时：',
      '1. 优先以单一 Schema 视角梳理变量字段名、数据类型、合法范围与默认值，保持路径命名扁平清晰。',
      '2. 将“模型输出更新标签的规则”与“前端展示美化样式”解耦，确保模型仅输出极简数据标记。',
    ].join('\n'),
    quickPrompts: [
      {
        id: 'qp_mvu_schema',
        label: '📊 设计状态变量',
        prompt: '请为当前角色卡设计一套精简的状态变量 Schema（字段名、类型、初始值、增减规则与状态栏展示要点）：\n',
        action: 'fill',
      },
    ],
    builtin: true,
    updatedAt: 1,
  },
  {
    id: 'builtin_mvu_zod_workflow',
    name: 'MVU (Zod) 变量与迁移工作流',
    category: 'MVU 与变量',
    description: '现代 MVU_ZOD 单一真相源工作流：远端 ESM 脚手架、任意深度 Zod Schema、YAML [InitVar]、D1 更新规则与老卡迁移规范。',
    enabled: false,
    order: 32,
    role: 'system',
    placement: 'before_history',
    content: [
      '在协助设计、修改或迁移角色卡 MVU 变量系统时，请严格遵循现代 MVU_ZOD 单一真相源规范：',
      '1. 优先以卡内变量结构脚本中的 `export const Schema = z.object({...})` + `registerMvuSchema(Schema)` 作为唯一真相源；加载脚本通过远端 ESM URL 导入官方 `MagVarUpdate` 构建，绝不粘贴大段第三方压缩代码。',
      '2. 数值边界优先用 `z.coerce.number().transform(v => _.clamp(v, min, max)).prefault(默认值)` 或 `.min()/.max()`，并为每个字段补齐简明的 `.describe("...")`。',
      '3. 主世界书配置两条核心条目：默认禁用的 `[InitVar]`（干净 YAML 键值树，与 Schema 默认值一致）以及 `@D1` 常驻的 `<UpdateVariable>` 更新规则（使用 `{{format_message_variable::stat_data}}` 注入当前状态，约束模型仅调用 `_.set` / `_.add` / `_.assign` / `_.remove`）。',
      '4. 迁移旧版 `[InitVar]`（含 `[初始值, "说明"]` 二元数组或 `$meta`）时，保持原有变量路径与语义平稳过渡为干净 Zod Schema + 现代 YAML `[InitVar]`，并检查世界书/正则中的 `stat_data.*` 路径一致性。',
      '5. 输出 `<cw_patch>` 时仅限目标卡作用域（`card_script_*` / `worldbook_*` / `regex_*`），长脚本修改优先用 `contentEdit.mode="anchor"`；绝不尝试重写受保护的压缩大脚本或触碰全局作用域。',
    ].join('\n'),
    quickPrompts: [
      {
        id: 'qp_mvu_zod_design',
        label: '🧱 设计 MVU_ZOD 结构',
        prompt: '请根据当前角色卡设定，设计一套现代 MVU_ZOD 变量结构（支持多层嵌套 Schema、范围约束、初始 YAML 与 D1 更新规则），并说明各字段含义：\n',
        action: 'fill',
      },
      {
        id: 'qp_mvu_migrate_legacy',
        label: '🔄 老卡 [InitVar] 迁移',
        prompt: '请先查阅当前角色卡的 `[InitVar]` 条目与现有脚本/正则，将旧版变量结构平滑迁移为现代 MVU_ZOD（Schema 脚本 + 干净 YAML [InitVar] + D1 更新规则 + 必要局部正则），并在改卡模式下输出 `<cw_patch>` 提案。',
        action: 'send',
      },
      {
        id: 'qp_mvu_fix_paths',
        label: '🩺 修复跨资产死路径',
        prompt: '请针对以下跨资产路径体检发现的未定义变量路径，核对 Schema 并给出最小修复补丁提案：\n',
        action: 'fill',
      },
      {
        id: 'qp_live_audition_diagnose',
        label: '🧪 诊断本轮实机问题',
        prompt: '请根据以下实机试演现场抓取的楼层变量变化、`<UpdateVariable>` 语句与世界书干跑命中情况，定位异常根因并在改卡模式下给出最小 `<cw_patch>` 修复提案：\n',
        action: 'fill',
      },
    ],
    builtin: true,
    updatedAt: 1,
  },
  {
    id: 'builtin_status_bar_studio',
    name: '状态栏与微界面工坊',
    category: '状态栏与微界面',
    description: '指导制作高颜值、低 Token 的成对「微标签 + 显示正则」状态栏、论坛/手机等互动微界面，并结合隔离沙盒预览闭环修复报错。',
    enabled: false,
    order: 35,
    role: 'system',
    placement: 'after_history',
    content: [
      '当用户希望设计或修改状态栏、好感面板、`<forum>` 论坛、`<phone>` 聊天弹窗等微界面时，请遵循以下工程规范：',
      '1. **模型输出极简化**：世界书规则中仅让 AI 输出极简占位标签（如 `<StatusPlaceHolderImpl/>`）或紧凑结构化微标签，绝不让 AI 直接吐出冗长 HTML/CSS。',
      '2. **显示层与提示词层解耦**：用卡级局部正则实现「仅提示词剥离 `<UpdateVariable>` / 占位符（`promptOnly: true`）」与「仅显示渲染界面（`markdownOnly: true`）」。',
      '3. **前端代码规范**：需要交互或读取复杂变量时使用 ```` ```html ```` 完整前端块，通过 `getVariables()` / `Mvu.getMvuData()` 读取 `stat_data` 并做好空值兜底（`?.` 与默认值）；样式使用局部命名空间避免冲突，同时兼顾桌面宽屏与手机竖屏（390px）布局。',
      '4. **按沙盒反馈迭代**：收到用户从预览沙盒回传的报错、未定义路径或视口异常时，精准定位对应的局部正则或 Schema 脚本并输出最小 `<cw_patch>` 修正提案。',
    ].join('\n'),
    quickPrompts: [
      {
        id: 'qp_statusbar_scratch',
        label: '📊 从零做状态栏',
        prompt: '请基于当前角色卡的 MVU 变量路径，设计一款兼具桌面与手机端美观度的状态栏显示正则（替换 `<StatusPlaceHolderImpl/>`），并在改卡模式下给出 `<cw_patch>` 提案：\n风格要求：',
        action: 'fill',
      },
      {
        id: 'qp_micro_ui_widget',
        label: '💬 做 <论坛>/<手机> 微界面',
        prompt: '请设计一套成对的「世界书微标签规范 + 卡级局部显示正则」互动微界面（例如 `<forum>` 论坛贴或 `<phone>` 聊天窗），要求极低正文 Token 占用且适配 390px 手机窄屏：\n主题需求：',
        action: 'fill',
      },
      {
        id: 'qp_fix_preview_error',
        label: '🛠️ 修复预览报错',
        prompt: '请根据以下隔离沙盒预览收集到的异常信息与视口上下文，修复对应局部正则或变量引用：\n',
        action: 'fill',
      },
    ],
    builtin: true,
    updatedAt: 1,
  },
  {
    id: 'builtin_output_format_guard',
    name: '可复制成果物输出约束',
    category: '输出约束',
    description: '位于用户输入之后（post_user），促使回复结构清晰并便于复制沉淀。',
    enabled: false,
    order: 40,
    role: 'system',
    placement: 'post_user',
    content: '请保持回答条理清晰；对于已经成型的设定文本、条目草案或 JSON/模板代码，请使用带语言标识的 Markdown 代码块包裹以便一键复制或固定到草稿本。',
    quickPrompts: [
      {
        id: 'qp_copy_block',
        label: '📦 整理为代码块',
        prompt: '请将刚才定稿的内容整理为干净、可直接复制使用的代码块，并附简短改动说明。',
        action: 'send',
      },
    ],
    builtin: true,
    updatedAt: 1,
  },
];

/**
 * Built-in packs shipped in Phase 1-2. Treated as already seeded when hydrating
 * legacy configs that predate `seededBuiltinPackIds` so user-deleted Phase 1-2 packs
 * are never resurrected on upgrade.
 */
export const LEGACY_PHASE1_BUILTIN_PACK_IDS: readonly string[] = [
  'builtin_card_architect',
  'builtin_worldbook_spec',
  'builtin_mvu_widget_spec',
  'builtin_output_format_guard',
];

export const PHASE3_MVU_PACK_ID = 'builtin_mvu_zod_workflow';
export const PHASE3_STUDIO_PACK_ID = 'builtin_status_bar_studio';

export const ALL_BUILTIN_PACK_IDS: readonly string[] = BUILTIN_PACK_TEMPLATES.map((p) => p.id);

function clonePack(pack: PromptPack): PromptPack {
  return {
    ...pack,
    quickPrompts: pack.quickPrompts.map((capsule) => ({ ...capsule })),
  };
}

export function createBuiltinPromptPacks(): PromptPack[] {
  return BUILTIN_PACK_TEMPLATES.map(clonePack);
}

export function getBuiltinPromptPackById(id: string): PromptPack | null {
  const found = BUILTIN_PACK_TEMPLATES.find((pack) => pack.id === id);
  return found ? clonePack(found) : null;
}

export function isBuiltinPackId(id: string): boolean {
  return BUILTIN_PACK_TEMPLATES.some((pack) => pack.id === id);
}

/**
 * One-time safe built-in pack seeding for upgrading configs (§2.4 item 1):
 * - Legacy configs without `seededBuiltinPackIds` treat Phase 1-2 built-in IDs as already seeded
 *   (never resurrecting user-deleted Phase 1-2 packs) while seeding new Phase 3 packs once (`enabled: false`).
 * - Configs with `seededBuiltinPackIds` only seed built-in templates whose IDs are NOT yet recorded,
 *   so deleting any built-in pack leaves its ID in `seededBuiltinPackIds` and never resurrects it.
 */
export function reconcileBuiltinPackSeeding(
  existingPacks: readonly PromptPack[],
  existingSeededIds?: readonly string[],
): {
  packs: PromptPack[];
  seededBuiltinPackIds: string[];
  addedIds: string[];
} {
  const nextPacks = existingPacks.map(clonePack);
  const existingPackIdSet = new Set(nextPacks.map((p) => p.id));

  const seededSet = new Set<string>(
    Array.isArray(existingSeededIds)
      ? existingSeededIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : LEGACY_PHASE1_BUILTIN_PACK_IDS,
  );

  // Also mark any currently present built-in pack as seeded
  for (const pack of nextPacks) {
    if (isBuiltinPackId(pack.id)) {
      seededSet.add(pack.id);
    }
  }

  const addedIds: string[] = [];
  for (const template of BUILTIN_PACK_TEMPLATES) {
    if (!seededSet.has(template.id)) {
      if (!existingPackIdSet.has(template.id)) {
        nextPacks.push(clonePack({ ...template, enabled: false }));
        existingPackIdSet.add(template.id);
        addedIds.push(template.id);
      }
      seededSet.add(template.id);
    }
  }

  return {
    packs: nextPacks,
    seededBuiltinPackIds: Array.from(seededSet),
    addedIds,
  };
}
