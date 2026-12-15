import type {
  AuthoringMode,
  QuickPromptCapsule,
  TaskProfile,
  TaskProfileBindingKind,
  TaskProfileOutputParserId,
  TaskProfileProtocolPolicy,
  ThreadDocument,
  WorkbenchRightTab,
} from '@/types';
import type { CwReadRequest } from './protocolParser';
import { computeFingerprint, generateSafeId } from './fingerprint';
import { validateQuickPromptCapsule } from './packTransfer';
import { isValidOuterContentTagName } from './responseEnvelope';

export const BUILTIN_CARD_PROFILE_ID = 'builtin_profile_card';
export const BUILTIN_WORLDBOOK_PROFILE_ID = 'builtin_profile_worldbook';
export const BUILTIN_IMAGE_PROMPT_PROFILE_ID = 'builtin_profile_image_prompt';

export const ALL_BUILTIN_PROFILE_IDS = [
  BUILTIN_CARD_PROFILE_ID,
  BUILTIN_WORLDBOOK_PROFILE_ID,
  BUILTIN_IMAGE_PROMPT_PROFILE_ID,
] as const;

const BUILTIN_PROFILE_ID_SET = new Set<string>(ALL_BUILTIN_PROFILE_IDS);

export const VALID_BINDING_KINDS = new Set<TaskProfileBindingKind>([
  'character_card',
  'standalone_worldbook',
  'unbound',
]);

export const VALID_PROTOCOL_POLICIES = new Set<TaskProfileProtocolPolicy>([
  'card_full',
  'worldbook_only',
  'manuals_only',
  'none',
]);

export const VALID_OUTPUT_PARSER_IDS = new Set<TaskProfileOutputParserId>([
  'none',
  'worldbook_toolbox',
  'image_prompt',
  'labeled_sections',
]);

export const BINDING_KIND_LABELS: Record<TaskProfileBindingKind, string> = {
  character_card: '角色卡创作',
  standalone_worldbook: '独立世界书',
  unbound: '纯局外对话',
};

export const PROTOCOL_POLICY_LABELS: Record<TaskProfileProtocolPolicy, string> = {
  card_full: '完整卡/书读写协议',
  worldbook_only: '仅独立世界书协议',
  manuals_only: '仅手册与归档查阅',
  none: '关闭协议',
};

export const OUTPUT_PARSER_LABELS: Record<TaskProfileOutputParserId, string> = {
  none: '关闭结构化解析',
  worldbook_toolbox: '独立世界书 / 工具箱卡片',
  image_prompt: '生图提示词分块卡片',
  labeled_sections: '通用【段落】复制卡片',
};

/**
 * Hard capability ceiling: `bindingKind` defines the maximum allowed `protocolPolicy`;
 * `protocolPolicy` can only narrow permissions, never escalate beyond `bindingKind`.
 */
export function getAllowedProtocolPolicies(
  bindingKind: TaskProfileBindingKind,
): readonly TaskProfileProtocolPolicy[] {
  switch (bindingKind) {
    case 'character_card':
      return ['card_full', 'manuals_only', 'none'];
    case 'standalone_worldbook':
      return ['worldbook_only', 'manuals_only', 'none'];
    case 'unbound':
      return ['none', 'manuals_only'];
  }
}

export function isProtocolPolicyAllowed(
  bindingKind: TaskProfileBindingKind,
  policy: TaskProfileProtocolPolicy,
): boolean {
  return getAllowedProtocolPolicies(bindingKind).includes(policy);
}

export function isBuiltinProfileId(id: string): boolean {
  return BUILTIN_PROFILE_ID_SET.has(id);
}

export function isProtectedBuiltinProfileId(id: string): boolean {
  return id === BUILTIN_CARD_PROFILE_ID;
}

export function makeProfileQuickPromptKey(profileId: string, capsuleId: string): string {
  return `profile:${profileId}:${capsuleId}`;
}

export function createBuiltinTaskProfiles(): TaskProfile[] {
  const now = 1;
  return [
    {
      id: BUILTIN_CARD_PROFILE_ID,
      name: '角色卡创作',
      badge: '写卡',
      description: '默认角色卡、主世界书、局部正则与 MVU 脚本全链路创作模式。',
      builtin: true,
      order: 10,
      updatedAt: now,
      bindingKind: 'character_card',
      systemPrompt: '',
      inheritGlobalCardContext: true,
      greeting: '',
      protocolPolicy: 'card_full',
      outputParserId: 'none',
      quickPrompts: [],
    },
    {
      id: BUILTIN_WORLDBOOK_PROFILE_ID,
      name: '独立世界书提炼',
      badge: '世界书',
      description: '免绑角色卡的独立世界书条目提炼、结构化拆解与酒馆工具箱资料整理模式。',
      builtin: true,
      order: 20,
      updatedAt: now,
      bindingKind: 'standalone_worldbook',
      systemPrompt: [
        '你现在处于「独立世界书提炼」专项模式，负责将用户提供的背景资料、设定草稿或摘取素材提炼为结构清晰、可直接写入 SillyTavern 世界书的独立条目。',
        '',
        '## 输出结构约定',
        '1. 每条成品条目使用唯一且具描述性的业务标签包裹正文，格式如 `<Lore_条目名>...</Lore_条目名>`、`<Item_条目名>...</Item_条目名>` 或 `<Faction_条目名>...</Faction_条目名>`。',
        '2. 紧跟每条正文给出 `【配置建议】` 段，列出：',
        '   - 触发策略：常驻（蓝灯）或关键词触发（绿灯）',
        '   - 主关键词：逗号分隔（绿灯条目必填）',
        '   - 次关键词：可选，注明逻辑（AND_ANY / NOT_ALL / NOT_ANY / AND_ALL）',
        '   - 注入位置：角色定义前 / 角色定义后 / 指定深度（如 `@D4 system`）',
        '   - 排序顺序（order）：默认 100',
        '   - 防递归策略：无特殊要求时注明「默认即可（防递归）」',
        '   - 时序控制：按需注明 Sticky / Cooldown / Delay（无则省略）',
        '3. 如用户需要归档到酒馆工具箱，可附加 `【酒馆工具箱资料信息】` 段，包含：名称（建议 <= 80 字以兼容服务端同步）、类型（<= 60 字）、简介（<= 160 字）、标签（逗号分隔，<= 16 项）与描述。',
        '4. 当本会话已绑定目标独立世界书且处于「提案模式」时，也可以在用户明确要求下通过 `<cw_patch>` 提交针对该书的新增/更新/删除提案。',
      ].join('\n'),
      inheritGlobalCardContext: false,
      greeting:
        '欢迎使用「独立世界书提炼」模式。本模式已自动隔离全局写卡积木、已拍板草稿与制卡配方；你可以直接粘贴设定素材或点击输入框下方的「摘取酒馆素材」引入只读参考。模型输出结构化条目后，可直接在消息卡片中本地一键转为世界书写入提案（零额外模型调用）或填入编辑器。',
      protocolPolicy: 'worldbook_only',
      outputParserId: 'worldbook_toolbox',
      quickPrompts: [
        {
          id: 'wb_extract_entry',
          label: '提炼世界书条目',
          prompt: '请将上述资料提炼为结构化的独立世界书条目，附带【配置建议】与【酒馆工具箱资料信息】。',
          action: 'fill',
        },
        {
          id: 'wb_split_multi',
          label: '拆分为多条目',
          prompt: '请按主题将上述内容拆分为多条互补的独立世界书条目，分别给出标签正文、关键词与排序建议。',
          action: 'fill',
        },
        {
          id: 'wb_toolbox_card',
          label: '整理工具箱资料卡',
          prompt: '请为刚才的条目整理一份【酒馆工具箱资料信息】（名称 <= 80 字、类型、简介 <= 160 字、标签、描述）。',
          action: 'fill',
        },
      ],
    },
    {
      id: BUILTIN_IMAGE_PROMPT_PROFILE_ID,
      name: '生图提示词',
      badge: '生图',
      description: '纯局外生图提示词编写与改图方案拆解模式，零写卡上下文干扰，支持分块一键复制。',
      builtin: true,
      order: 30,
      updatedAt: now,
      bindingKind: 'unbound',
      systemPrompt: [
        '你现在处于「生图提示词」专项模式，负责根据用户的画面构想或参考图编写结构清晰、可直接复制使用的 AI 绘图提示词方案。',
        '',
        '## 输出结构约定',
        '1. `【模式】`：标明适用工作流（如 `Txt2Img`、`Img2Img`、`Inpaint`、`Focused Inpaint`）。',
        '2. `【正面提示词】`：输出英文标签或自然语言主体提示词（可使用代码块便于单行复制）。',
        '3. `【负面提示词】`：输出需要排除的画面元素；如无需负面提示词，写 `无`。',
        '4. 多角色场景时，可追加 `【角色 1】`、`【角色 2】` 等独立子块，写明各角色的外貌、动作、站位与互动关系。',
        '5. `【建议参数】`：按需给出建议分辨率、宽高比、步数、CFG 或重绘幅度。',
        '6. 本模式仅用于生成可复制的生图提示词，严禁输出任何角色卡或世界书修改协议标签。',
      ].join('\n'),
      inheritGlobalCardContext: false,
      greeting:
        '欢迎使用「生图提示词」模式。本模式已完全隔离写卡上下文与读写协议，不会触碰任何角色卡或世界书资产。你可以在「设置 → 模式」中自定义指令或通过标准 JSON 导入个人提示词模板，生成的正面/负面/多角色提示词会自动拆分为可一键复制的分块卡片。',
      protocolPolicy: 'none',
      outputParserId: 'image_prompt',
      quickPrompts: [
        {
          id: 'img_portrait',
          label: '角色立绘提示词',
          prompt: '请根据以下角色外貌与氛围描述，编写一套完整的角色立绘生图提示词（含正负面提示词与建议参数）：\n',
          action: 'fill',
        },
        {
          id: 'img_multi_char',
          label: '多角色互动构图',
          prompt: '请拆解以下多角色互动画面，分别输出全局【正面提示词】、【负面提示词】以及【角色 1】【角色 2】独立提示词：\n',
          action: 'fill',
        },
        {
          id: 'img_inpaint',
          label: '局部重绘 (Inpaint)',
          prompt: '请针对当前参考图给出局部重绘（Inpaint / Focused Inpaint）修改提示词与重绘幅度建议：\n',
          action: 'fill',
        },
      ],
    },
  ];
}

export function getBuiltinTaskProfileById(id: string): TaskProfile | null {
  const found = createBuiltinTaskProfiles().find((p) => p.id === id);
  return found ? cloneTaskProfile(found) : null;
}

export function cloneTaskProfile(profile: TaskProfile): TaskProfile {
  return {
    id: profile.id,
    name: profile.name,
    ...(profile.badge !== undefined && profile.badge.trim() ? { badge: profile.badge.trim() } : {}),
    ...(profile.description !== undefined && profile.description.trim()
      ? { description: profile.description.trim() }
      : {}),
    ...(isBuiltinProfileId(profile.id) ? { builtin: true } : {}),
    order: typeof profile.order === 'number' && Number.isFinite(profile.order) ? profile.order : 100,
    updatedAt:
      typeof profile.updatedAt === 'number' && Number.isFinite(profile.updatedAt)
        ? profile.updatedAt
        : Date.now(),
    bindingKind: profile.bindingKind,
    systemPrompt: typeof profile.systemPrompt === 'string' ? profile.systemPrompt : '',
    inheritGlobalCardContext: Boolean(profile.inheritGlobalCardContext),
    ...(typeof profile.greeting === 'string' && profile.greeting.trim()
      ? { greeting: profile.greeting }
      : {}),
    protocolPolicy: profile.protocolPolicy,
    outputParserId: profile.outputParserId,
    ...(Array.isArray(profile.outerContentTags) && profile.outerContentTags.length > 0
      ? { outerContentTags: [...profile.outerContentTags] }
      : {}),
    quickPrompts: Array.isArray(profile.quickPrompts)
      ? profile.quickPrompts.map((q) => ({ ...q }))
      : [],
  };
}

/**
 * Reconciles built-in task profiles once without write-on-read and without resurrecting
 * user-deleted optional built-ins. Always ensures protected `builtin_profile_card` exists
 * with intact `bindingKind: 'character_card'` and `protocolPolicy: 'card_full'`.
 */
export function reconcileBuiltinProfileSeeding(
  existingProfiles: readonly TaskProfile[] | undefined,
  seededIds: readonly string[] | undefined,
): { profiles: TaskProfile[]; seededIds: string[]; changed: boolean } {
  const builtins = createBuiltinTaskProfiles();
  const seededSet = new Set<string>(
    Array.isArray(seededIds)
      ? seededIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : [],
  );

  let changed = false;
  const profiles: TaskProfile[] = Array.isArray(existingProfiles)
    ? existingProfiles.map((p) => cloneTaskProfile(p))
    : [];

  // Enforce protected default card profile presence & invariants
  const cardIdx = profiles.findIndex((p) => p.id === BUILTIN_CARD_PROFILE_ID);
  if (cardIdx === -1) {
    profiles.unshift(builtins[0]);
    seededSet.add(BUILTIN_CARD_PROFILE_ID);
    changed = true;
  } else {
    const existingCard = profiles[cardIdx];
    if (
      existingCard.bindingKind !== 'character_card' ||
      existingCard.protocolPolicy !== 'card_full' ||
      existingCard.builtin !== true
    ) {
      profiles[cardIdx] = {
        ...existingCard,
        builtin: true,
        bindingKind: 'character_card',
        protocolPolicy: 'card_full',
      };
      changed = true;
    }
    if (!seededSet.has(BUILTIN_CARD_PROFILE_ID)) {
      seededSet.add(BUILTIN_CARD_PROFILE_ID);
      changed = true;
    }
  }

  // Seed remaining built-ins strictly once if not yet recorded in seededIds
  const existingIdSet = new Set(profiles.map((p) => p.id));
  for (const builtin of builtins) {
    if (builtin.id === BUILTIN_CARD_PROFILE_ID) continue;
    if (existingIdSet.has(builtin.id)) {
      if (!seededSet.has(builtin.id)) {
        seededSet.add(builtin.id);
        changed = true;
      }
      continue;
    }
    if (!seededSet.has(builtin.id)) {
      profiles.push(cloneTaskProfile(builtin));
      existingIdSet.add(builtin.id);
      seededSet.add(builtin.id);
      changed = true;
    }
  }

  profiles.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
  return {
    profiles,
    seededIds: Array.from(seededSet),
    changed,
  };
}

// --- Validation & Deterministic JSON Import / Export (§2.3) ---

export interface TaskProfilesExportEnvelope {
  format: 'st-card-workbench-profiles';
  schemaVersion: 1;
  exportedAt: string;
  profiles: TaskProfile[];
}

export type TaskProfileImportResult =
  | { ok: true; profiles: TaskProfile[] }
  | { ok: false; errors: string[] };

const SAFE_PROFILE_ID_RE = /^[a-zA-Z0-9_-]{2,64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateTaskProfile(
  raw: unknown,
  pathPrefix = 'profile',
): { profile?: TaskProfile; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { errors: [`${pathPrefix}: must be an object`] };
  }

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) {
    errors.push(`${pathPrefix}.name: must be a non-empty string`);
  }

  const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (raw.id !== undefined && (!rawId || !SAFE_PROFILE_ID_RE.test(rawId))) {
    errors.push(`${pathPrefix}.id: must match /^[a-zA-Z0-9_-]{2,64}$/`);
  }
  const id = rawId || generateSafeId('prof');

  const bindingKind = raw.bindingKind;
  if (typeof bindingKind !== 'string' || !VALID_BINDING_KINDS.has(bindingKind as TaskProfileBindingKind)) {
    errors.push(
      `${pathPrefix}.bindingKind: must be 'character_card', 'standalone_worldbook', or 'unbound'`,
    );
  }

  const protocolPolicy = raw.protocolPolicy;
  if (
    typeof protocolPolicy !== 'string' ||
    !VALID_PROTOCOL_POLICIES.has(protocolPolicy as TaskProfileProtocolPolicy)
  ) {
    errors.push(
      `${pathPrefix}.protocolPolicy: must be 'card_full', 'worldbook_only', 'manuals_only', or 'none'`,
    );
  }

  const outputParserId = raw.outputParserId ?? 'none';
  if (
    typeof outputParserId !== 'string' ||
    !VALID_OUTPUT_PARSER_IDS.has(outputParserId as TaskProfileOutputParserId)
  ) {
    errors.push(
      `${pathPrefix}.outputParserId: must be 'none', 'worldbook_toolbox', 'image_prompt', or 'labeled_sections'`,
    );
  }

  if (
    typeof bindingKind === 'string' &&
    VALID_BINDING_KINDS.has(bindingKind as TaskProfileBindingKind) &&
    typeof protocolPolicy === 'string' &&
    VALID_PROTOCOL_POLICIES.has(protocolPolicy as TaskProfileProtocolPolicy)
  ) {
    if (
      !isProtocolPolicyAllowed(
        bindingKind as TaskProfileBindingKind,
        protocolPolicy as TaskProfileProtocolPolicy,
      )
    ) {
      errors.push(
        `${pathPrefix}.protocolPolicy: "${protocolPolicy}" exceeds capability ceiling for bindingKind "${bindingKind}" (allowed: ${getAllowedProtocolPolicies(bindingKind as TaskProfileBindingKind).join(', ')})`,
      );
    }
  }

  if (isProtectedBuiltinProfileId(id)) {
    if (bindingKind !== 'character_card') {
      errors.push(
        `${pathPrefix}.bindingKind: protected default profile "${BUILTIN_CARD_PROFILE_ID}" must keep bindingKind "character_card"`,
      );
    }
    if (protocolPolicy !== 'card_full') {
      errors.push(
        `${pathPrefix}.protocolPolicy: protected default profile "${BUILTIN_CARD_PROFILE_ID}" must keep protocolPolicy "card_full"`,
      );
    }
  }

  if (raw.systemPrompt !== undefined && typeof raw.systemPrompt !== 'string') {
    errors.push(`${pathPrefix}.systemPrompt: must be a string`);
  }
  if (raw.greeting !== undefined && typeof raw.greeting !== 'string') {
    errors.push(`${pathPrefix}.greeting: must be a string`);
  }
  if (raw.badge !== undefined && typeof raw.badge !== 'string') {
    errors.push(`${pathPrefix}.badge: must be a string`);
  }
  if (raw.description !== undefined && typeof raw.description !== 'string') {
    errors.push(`${pathPrefix}.description: must be a string`);
  }
  if (raw.inheritGlobalCardContext !== undefined && typeof raw.inheritGlobalCardContext !== 'boolean') {
    errors.push(`${pathPrefix}.inheritGlobalCardContext: must be a boolean`);
  }

  const outerContentTags: string[] = [];
  if (raw.outerContentTags !== undefined) {
    if (!Array.isArray(raw.outerContentTags)) {
      errors.push(`${pathPrefix}.outerContentTags: must be an array of legal tag names`);
    } else {
      const seenTags = new Set<string>();
      raw.outerContentTags.forEach((tag, idx) => {
        if (typeof tag !== 'string' || !isValidOuterContentTagName(tag)) {
          errors.push(
            `${pathPrefix}.outerContentTags[${idx}]: invalid or forbidden tag name "${String(tag)}" (protocol & reasoning tags are prohibited)`,
          );
          return;
        }
        const trimmed = tag.trim();
        const lower = trimmed.toLowerCase();
        if (!seenTags.has(lower)) {
          seenTags.add(lower);
          outerContentTags.push(trimmed);
        }
      });
    }
  }

  const quickPrompts: QuickPromptCapsule[] = [];
  if (raw.quickPrompts !== undefined) {
    if (!Array.isArray(raw.quickPrompts)) {
      errors.push(`${pathPrefix}.quickPrompts: must be an array`);
    } else {
      raw.quickPrompts.forEach((item, idx) => {
        const res = validateQuickPromptCapsule(item, `${pathPrefix}.quickPrompts[${idx}]`);
        if (res.errors.length > 0) {
          errors.push(...res.errors);
        } else if (res.capsule) {
          quickPrompts.push(res.capsule);
        }
      });
    }
  }

  if (errors.length > 0) {
    return { errors };
  }

  const validBinding = bindingKind as TaskProfileBindingKind;
  const inheritDefault = validBinding === 'character_card';

  const profile: TaskProfile = {
    id,
    name,
    ...(typeof raw.badge === 'string' && raw.badge.trim() ? { badge: raw.badge.trim() } : {}),
    ...(typeof raw.description === 'string' && raw.description.trim()
      ? { description: raw.description.trim() }
      : {}),
    // Built-in identity is determined strictly by the local built-in catalog, never untrusted JSON.
    ...(isBuiltinProfileId(id) ? { builtin: true } : {}),
    order: typeof raw.order === 'number' && Number.isFinite(raw.order) ? raw.order : 100,
    updatedAt:
      typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : Date.now(),
    bindingKind: validBinding,
    systemPrompt: typeof raw.systemPrompt === 'string' ? raw.systemPrompt : '',
    inheritGlobalCardContext:
      typeof raw.inheritGlobalCardContext === 'boolean'
        ? raw.inheritGlobalCardContext
        : inheritDefault,
    ...(typeof raw.greeting === 'string' && raw.greeting.trim() ? { greeting: raw.greeting } : {}),
    protocolPolicy: protocolPolicy as TaskProfileProtocolPolicy,
    outputParserId: outputParserId as TaskProfileOutputParserId,
    ...(outerContentTags.length > 0 ? { outerContentTags } : {}),
    quickPrompts,
  };

  return { errors: [], profile };
}

export function exportSingleTaskProfileJson(profile: TaskProfile): string {
  const envelope: TaskProfilesExportEnvelope = {
    format: 'st-card-workbench-profiles',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    profiles: [cloneTaskProfile(profile)],
  };
  return JSON.stringify(envelope, null, 2);
}

export function exportTaskProfilesLibraryJson(profiles: readonly TaskProfile[]): string {
  const envelope: TaskProfilesExportEnvelope = {
    format: 'st-card-workbench-profiles',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    profiles: profiles.map(cloneTaskProfile),
  };
  return JSON.stringify(envelope, null, 2);
}

export function parseImportedTaskProfilesJson(jsonText: string): TaskProfileImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`],
    };
  }

  let rawList: unknown[] = [];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (isRecord(parsed)) {
    if (parsed.format === 'st-card-workbench-profiles') {
      if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== 1) {
        return {
          ok: false,
          errors: [`schemaVersion: unsupported version ${String(parsed.schemaVersion)}`],
        };
      }
      if (Array.isArray(parsed.profiles)) {
        rawList = parsed.profiles;
      } else if ('profile' in parsed && isRecord(parsed.profile)) {
        rawList = [parsed.profile];
      } else {
        return {
          ok: false,
          errors: ['profiles: expected a non-empty profiles array or profile object'],
        };
      }
    } else if (Array.isArray(parsed.profiles)) {
      rawList = parsed.profiles;
    } else if (typeof parsed.name === 'string' && typeof parsed.bindingKind === 'string') {
      rawList = [parsed];
    } else {
      return {
        ok: false,
        errors: ['Unrecognized Task Profile JSON format (expected format: "st-card-workbench-profiles")'],
      };
    }
  } else {
    return {
      ok: false,
      errors: ['Root JSON value must be an object or array'],
    };
  }

  if (rawList.length === 0) {
    return { ok: false, errors: ['Imported JSON contains zero task profiles'] };
  }

  const profiles: TaskProfile[] = [];
  const errors: string[] = [];
  const seenIds = new Set<string>();

  rawList.forEach((rawItem, idx) => {
    const validated = validateTaskProfile(rawItem, `profiles[${idx}]`);
    if (validated.errors.length > 0) {
      errors.push(...validated.errors);
      return;
    }
    if (validated.profile) {
      if (seenIds.has(validated.profile.id)) {
        errors.push(`profiles[${idx}].id: duplicate profile ID "${validated.profile.id}" inside import payload`);
        return;
      }
      seenIds.add(validated.profile.id);
      profiles.push(validated.profile);
    }
  });

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, profiles };
}

/**
 * Deterministic non-colliding remapped ID used when full-site backup merge encounters
 * a same-ID profile with a DIFFERENT `bindingKind` (§2.3).
 * Guarantees idempotent repeated imports without creating duplicates.
 */
export function deriveConflictingProfileRemapId(profile: TaskProfile): string {
  const sig = computeFingerprint({
    id: profile.id,
    bindingKind: profile.bindingKind,
    protocolPolicy: profile.protocolPolicy,
    outputParserId: profile.outputParserId,
    name: profile.name,
  }).slice(0, 8);
  const base = profile.id.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 44) || 'prof';
  return `${base}_imp_${sig}`;
}

// --- Single-Truth Thread Profile & Capability Resolution (§2.1 & §2.2) ---

export type ThreadProfileStatus = 'ok' | 'missing_profile' | 'binding_conflict';

export interface ThreadProfileResolution {
  status: ThreadProfileStatus;
  blockReason: string | null;
  effectiveProfileId: string;
  profile: TaskProfile | null;
  bindingKind: TaskProfileBindingKind | null;
  effectiveProtocolPolicy: TaskProfileProtocolPolicy;
  protocolEnabled: boolean;
  allowedReadTargets: ReadonlySet<CwReadRequest['target']>;
  canStageCardPatches: boolean;
  canStageWorldbookPatches: boolean;
  canEditCardAssets: boolean;
  canEditWorldbookAssets: boolean;
  inheritGlobalCardContext: boolean;
  visibleRightTabs: ReadonlySet<WorkbenchRightTab>;
  passBoundCardNameToHostBridges: boolean;
  /** Suggested bindingKind for repair UI when profile is missing or conflicted */
  inferredBindingKind: TaskProfileBindingKind;
}

const EMPTY_READ_TARGETS: ReadonlySet<CwReadRequest['target']> = new Set();
const MANUAL_READ_TARGETS: ReadonlySet<CwReadRequest['target']> = new Set([
  'manual',
  'archived_history',
]);
const WORLDBOOK_READ_TARGETS: ReadonlySet<CwReadRequest['target']> = new Set([
  'worldbook_entries',
  'worldbook_catalog',
  'manual',
  'archived_history',
]);
const CARD_FULL_READ_TARGETS: ReadonlySet<CwReadRequest['target']> = new Set([
  'card_fields',
  'worldbook_entries',
  'worldbook_catalog',
  'regex_scripts',
  'card_scripts',
  'manual',
  'archived_history',
]);

const CARD_TABS: ReadonlySet<WorkbenchRightTab> = new Set([
  'assets',
  'diff',
  'preview',
  'audition',
  'config',
]);
const STANDALONE_WB_TABS: ReadonlySet<WorkbenchRightTab> = new Set([
  'assets',
  'diff',
  'config',
]);
const UNBOUND_TABS: ReadonlySet<WorkbenchRightTab> = new Set(['config']);

export function resolveThreadProfileState(params: {
  thread: Pick<ThreadDocument, 'profileId' | 'boundCard' | 'boundWorldbookName' | 'authoringMode'>;
  profiles: readonly TaskProfile[];
  hasLoadedCard: boolean;
  hasLoadedWorldbook: boolean;
  authoringMode?: AuthoringMode;
}): ThreadProfileResolution {
  const { thread, profiles, hasLoadedCard, hasLoadedWorldbook } = params;
  const authoringMode: AuthoringMode = params.authoringMode ?? thread.authoringMode ?? 'brainstorm';

  const hasCardBinding = Boolean(thread.boundCard?.avatar?.trim());
  const hasWorldbookBinding =
    typeof thread.boundWorldbookName === 'string' && thread.boundWorldbookName.trim().length > 0;
  const explicitProfileId =
    typeof thread.profileId === 'string' && thread.profileId.trim().length > 0
      ? thread.profileId.trim()
      : null;

  const makeBlocked = (
    status: 'missing_profile' | 'binding_conflict',
    blockReason: string,
    effectiveProfileId: string,
    profile: TaskProfile | null,
    inferredBindingKind: TaskProfileBindingKind,
  ): ThreadProfileResolution => ({
    status,
    blockReason,
    effectiveProfileId,
    profile,
    bindingKind: profile?.bindingKind ?? null,
    effectiveProtocolPolicy: 'none',
    protocolEnabled: false,
    allowedReadTargets: EMPTY_READ_TARGETS,
    canStageCardPatches: false,
    canStageWorldbookPatches: false,
    canEditCardAssets: false,
    canEditWorldbookAssets: false,
    inheritGlobalCardContext: false,
    visibleRightTabs:
      inferredBindingKind === 'character_card'
        ? CARD_TABS
        : inferredBindingKind === 'standalone_worldbook'
          ? STANDALONE_WB_TABS
          : UNBOUND_TABS,
    passBoundCardNameToHostBridges: false,
    inferredBindingKind,
  });

  // 1. Mutually exclusive bindings check (card + standalone worldbook simultaneously)
  if (hasCardBinding && hasWorldbookBinding) {
    const matched = explicitProfileId ? profiles.find((p) => p.id === explicitProfileId) ?? null : null;
    const inferred = matched?.bindingKind ?? 'character_card';
    return makeBlocked(
      'binding_conflict',
      '该会话同时存在角色卡绑定与独立世界书绑定（数据冲突），已进入只读保护态。请清理冲突绑定后再继续生成或写入。',
      explicitProfileId ?? BUILTIN_CARD_PROFILE_ID,
      matched,
      inferred,
    );
  }

  // 2. Legacy thread fallback ONLY when BOTH profileId and standalone worldbook binding are absent (§2.2)
  if (!explicitProfileId && hasWorldbookBinding) {
    return makeBlocked(
      'missing_profile',
      '该独立世界书会话缺少模式标识（profileId），已进入只读保护态（保留全部消息、草稿与提案）。请在顶栏重新匹配独立世界书模式后再继续。',
      '',
      null,
      'standalone_worldbook',
    );
  }

  const effectiveProfileId = explicitProfileId ?? BUILTIN_CARD_PROFILE_ID;
  const profile = profiles.find((p) => p.id === effectiveProfileId) ?? null;

  if (!profile) {
    const inferred: TaskProfileBindingKind = hasWorldbookBinding
      ? 'standalone_worldbook'
      : hasCardBinding
        ? 'character_card'
        : 'unbound';
    return makeBlocked(
      'missing_profile',
      `该会话绑定的模式「${effectiveProfileId}」已不存在，已进入只读保护态（保留全部消息、草稿与提案，可正常阅读、复制和导出）。请在顶栏绑定匹配的同类型模式或新建模式后再继续。`,
      effectiveProfileId,
      null,
      inferred,
    );
  }

  // 3. Validate bindingKind consistency & protocolPolicy ceiling
  if (!isProtocolPolicyAllowed(profile.bindingKind, profile.protocolPolicy)) {
    return makeBlocked(
      'binding_conflict',
      `模式「${profile.name}」的协议策略（${profile.protocolPolicy}）超出绑定类型（${profile.bindingKind}）的能力上限，已进入只读保护态。请在「设置 → 模式」中修正后再继续。`,
      effectiveProfileId,
      profile,
      profile.bindingKind,
    );
  }
  if (profile.bindingKind === 'character_card' && hasWorldbookBinding) {
    return makeBlocked(
      'binding_conflict',
      `模式「${profile.name}」为角色卡模式，但当前会话带有独立世界书绑定「${thread.boundWorldbookName}」，已进入只读保护态。`,
      effectiveProfileId,
      profile,
      'character_card',
    );
  }
  if (profile.bindingKind === 'standalone_worldbook' && hasCardBinding) {
    return makeBlocked(
      'binding_conflict',
      `模式「${profile.name}」为独立世界书模式，但当前会话带有角色卡绑定「${thread.boundCard?.avatar}」，已进入只读保护态。`,
      effectiveProfileId,
      profile,
      'standalone_worldbook',
    );
  }
  if (profile.bindingKind === 'unbound' && (hasCardBinding || hasWorldbookBinding)) {
    return makeBlocked(
      'binding_conflict',
      `模式「${profile.name}」为纯局外模式，不允许绑定角色卡或独立世界书，已进入只读保护态。`,
      effectiveProfileId,
      profile,
      'unbound',
    );
  }

  // 4. Resolve effective capabilities strictly bounded by bindingKind & loaded target state
  if (profile.bindingKind === 'character_card') {
    const effectivePolicy: TaskProfileProtocolPolicy =
      profile.protocolPolicy === 'none'
        ? 'none'
        : !hasLoadedCard
          ? 'manuals_only'
          : profile.protocolPolicy;
    const allowedReadTargets =
      effectivePolicy === 'none'
        ? EMPTY_READ_TARGETS
        : effectivePolicy === 'manuals_only'
          ? MANUAL_READ_TARGETS
          : CARD_FULL_READ_TARGETS;
    const canPatch =
      effectivePolicy === 'card_full' && hasLoadedCard && authoringMode === 'patch';

    return {
      status: 'ok',
      blockReason: null,
      effectiveProfileId,
      profile,
      bindingKind: 'character_card',
      effectiveProtocolPolicy: effectivePolicy,
      protocolEnabled: effectivePolicy !== 'none',
      allowedReadTargets,
      canStageCardPatches: canPatch,
      canStageWorldbookPatches: canPatch,
      canEditCardAssets: hasLoadedCard,
      canEditWorldbookAssets: hasLoadedCard,
      inheritGlobalCardContext: profile.inheritGlobalCardContext,
      visibleRightTabs: CARD_TABS,
      passBoundCardNameToHostBridges: hasCardBinding,
      inferredBindingKind: 'character_card',
    };
  }

  if (profile.bindingKind === 'standalone_worldbook') {
    const effectivePolicy: TaskProfileProtocolPolicy =
      profile.protocolPolicy === 'none'
        ? 'none'
        : !hasLoadedWorldbook
          ? 'manuals_only'
          : profile.protocolPolicy;
    const allowedReadTargets =
      effectivePolicy === 'none'
        ? EMPTY_READ_TARGETS
        : effectivePolicy === 'manuals_only'
          ? MANUAL_READ_TARGETS
          : WORLDBOOK_READ_TARGETS;
    const canPatchWb =
      effectivePolicy === 'worldbook_only' && hasLoadedWorldbook && authoringMode === 'patch';

    return {
      status: 'ok',
      blockReason: null,
      effectiveProfileId,
      profile,
      bindingKind: 'standalone_worldbook',
      effectiveProtocolPolicy: effectivePolicy,
      protocolEnabled: effectivePolicy !== 'none',
      allowedReadTargets,
      canStageCardPatches: false,
      canStageWorldbookPatches: canPatchWb,
      canEditCardAssets: false,
      canEditWorldbookAssets: hasLoadedWorldbook,
      inheritGlobalCardContext: profile.inheritGlobalCardContext,
      visibleRightTabs: STANDALONE_WB_TABS,
      passBoundCardNameToHostBridges: false,
      inferredBindingKind: 'standalone_worldbook',
    };
  }

  // unbound
  const effectivePolicy: TaskProfileProtocolPolicy =
    profile.protocolPolicy === 'manuals_only' ? 'manuals_only' : 'none';
  return {
    status: 'ok',
    blockReason: null,
    effectiveProfileId,
    profile,
    bindingKind: 'unbound',
    effectiveProtocolPolicy: effectivePolicy,
    protocolEnabled: effectivePolicy !== 'none',
    allowedReadTargets: effectivePolicy === 'manuals_only' ? MANUAL_READ_TARGETS : EMPTY_READ_TARGETS,
    canStageCardPatches: false,
    canStageWorldbookPatches: false,
    canEditCardAssets: false,
    canEditWorldbookAssets: false,
    inheritGlobalCardContext: profile.inheritGlobalCardContext,
    visibleRightTabs: UNBOUND_TABS,
    passBoundCardNameToHostBridges: false,
    inferredBindingKind: 'unbound',
  };
}
