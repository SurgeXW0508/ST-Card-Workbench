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
