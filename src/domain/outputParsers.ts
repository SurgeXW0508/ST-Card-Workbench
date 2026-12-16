import type { RawWorldbookEntry, TaskProfileOutputParserId } from '@/types';
import { normalizeResponseEnvelope, type ResponseEnvelopeOptions } from './responseEnvelope';
import { splitWorldbookKeywords } from './worldbookDefaults';

// --- Shared Output Parser Types (Strictly Read-Only Views, Zero Write Authority) ---

export interface ImagePromptCharacterBlock {
  label: string;
  prompt: string;
  negative?: string;
  position?: string;
}

export interface ParsedImagePromptOutput {
  parserId: 'image_prompt';
  modeBadge: string | null;
  basePrompt: string;
  negativePrompt: string;
  negativeIsEmpty: boolean;
  characters: ImagePromptCharacterBlock[];
  settingsPills: string[];
  settingsRaw: string;
}

export interface LabeledSectionBlock {
  title: string;
  body: string;
}

export interface ParsedLabeledSectionsOutput {
  parserId: 'labeled_sections';
  sections: LabeledSectionBlock[];
}

export interface ParsedWorldbookEntryBlock {
  blockIndex: number;
  blockKey: string;
  tagName: string;
  title: string;
  /** Complete tagged body `<Type_Name>...</Type_Name>` preserved verbatim */
  content: string;
  /** Standardized worldbook entry field draft shared by local proposal staging AND editor quick-fill */
  fields: Partial<RawWorldbookEntry> & { content: string };
  /** Raw text of `【配置建议】` for transparent review */
  rawConfigNote: string;
  /** Non-blocking warnings for free-text/uncertain config mappings or template recursion defaults */
  warnings: string[];
}

export interface ToolboxMetadataWarning {
  field: 'name' | 'type' | 'summary' | 'description' | 'tags';
  message: string;
}

export interface ParsedToolboxMetadataCard {
  name: string;
  type: string;
  summary: string;
  tags: string[];
  tagsLine: string;
  description: string;
  rawBlock: string;
  warnings: ToolboxMetadataWarning[];
}

export interface ParsedWorldbookToolboxOutput {
  parserId: 'worldbook_toolbox';
  entries: ParsedWorldbookEntryBlock[];
  /** True when structural tag boundaries are ambiguous -> UI disables local proposal conversion (copy-only) */
  ambiguousBoundaries: boolean;
  ambiguousReason?: string;
  toolboxCard: ParsedToolboxMetadataCard | null;
}

export type ParsedAssistantOutput =
  | ParsedImagePromptOutput
  | ParsedLabeledSectionsOutput
  | ParsedWorldbookToolboxOutput;

// --- Utility Helpers ---

function unwrapSingleFencedCode(raw: string): string {
  const trimmed = raw.trim();
  const m = trimmed.match(/^```[a-zA-Z0-9_-]*[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```$/);
  return m ? m[1].trim() : trimmed;
}

function splitTopLevelBracketSections(cleanBody: string): Array<{ title: string; body: string; start: number; end: number }> {
  const lines = cleanBody.split('\n');
  const sections: Array<{ title: string; bodyLines: string[]; start: number; end: number }> = [];
  let inFence = false;
  let fenceChar = '';
  let offset = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineLen = line.length + (i < lines.length - 1 ? 1 : 0);
    const trimmed = line.trim();

    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const ch = fenceMatch[1][0];
      if (!inFence) {
        if (!(ch === '`' && trimmed.slice(fenceMatch[1].length).includes('`'))) {
          inFence = true;
          fenceChar = ch;
        }
      } else if (ch === fenceChar && /^(`{3,}|~{3,})\s*$/.test(trimmed)) {
        inFence = false;
        fenceChar = '';
      }
      if (sections.length > 0) {
        sections[sections.length - 1].bodyLines.push(line);
        sections[sections.length - 1].end = offset + lineLen;
      }
      offset += lineLen;
      continue;
    }

    if (!inFence) {
      // Match `【Title】` (optionally prefixed with `#`/`**`, optional parenthetical subtitle `（...）`, and optional inline value)
      const bracketMatch = trimmed.match(
        /^(?:#{1,4}\s*)?(?:\*\*)?【([^【】\n]{1,48})】(?:\*\*)?(?:\s*[（(]([^）)\n]{1,32})[）)])?(?:[：:]\s*(.*)|\s+(.*)|([^\s：:（(].*))?$/,
      );
      if (bracketMatch) {
        const title = bracketMatch[1].trim();
        const parenNote = (bracketMatch[2] ?? '').trim();
        const inlineTail = (bracketMatch[3] ?? bracketMatch[4] ?? bracketMatch[5] ?? '').trim();
        const bodyLines: string[] = [];
        if (parenNote) bodyLines.push(`位置：${parenNote}`);
        if (inlineTail) bodyLines.push(inlineTail);
        const nextSection = {
          title,
          bodyLines,
          start: offset,
          end: offset + lineLen,
        };
        sections.push(nextSection);
        offset += lineLen;
        continue;
      }
    }

    if (sections.length > 0) {
      sections[sections.length - 1].bodyLines.push(line);
      sections[sections.length - 1].end = offset + lineLen;
    }
    offset += lineLen;
  }

  return sections
    .map((s) => ({
      title: s.title,
      body: s.bodyLines.join('\n').trim(),
      start: s.start,
      end: s.end,
    }))
    .filter((s) => s.title.length > 0);
}

// --- Plugin 1: `labeled_sections` ---

export function parseLabeledSectionsOutput(cleanBody: string): ParsedLabeledSectionsOutput | null {
  const bracketSections = splitTopLevelBracketSections(cleanBody);
  const valid = bracketSections.filter((s) => s.body.length > 0);
  if (valid.length > 0) {
    return {
      parserId: 'labeled_sections',
      sections: valid.map((s) => ({ title: s.title, body: s.body })),
    };
  }

  // Fallback to `### Heading` sections if no `【...】` blocks were found
  const headingSections: LabeledSectionBlock[] = [];
  const lines = cleanBody.split('\n');
  let curTitle = '';
  let curLines: string[] = [];
  let inFence = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inFence = !inFence;
      if (curTitle) curLines.push(line);
      continue;
    }
    if (!inFence) {
      const hm = trimmed.match(/^#{2,3}\s+(.{1,60})$/);
      if (hm) {
        if (curTitle && curLines.join('\n').trim()) {
          headingSections.push({ title: curTitle, body: curLines.join('\n').trim() });
        }
        curTitle = hm[1].trim();
        curLines = [];
        continue;
      }
    }
    if (curTitle) curLines.push(line);
  }
  if (curTitle && curLines.join('\n').trim()) {
    headingSections.push({ title: curTitle, body: curLines.join('\n').trim() });
  }

  if (headingSections.length === 0) return null;
  return { parserId: 'labeled_sections', sections: headingSections };
}

// --- Plugin 2: `image_prompt` ---

function detectImageModeBadge(cleanBody: string, sections: Array<{ title: string; body: string }>): string | null {
  for (const sec of sections) {
    if (/^(?:模式|预设|工作流|编辑模式|生图模式|mode|workflow|preset)$/i.test(sec.title)) {
      const firstLine = sec.body.split('\n')[0]?.trim();
      if (firstLine) return firstLine.slice(0, 64);
    }
  }
  const explicitMatch = cleanBody.match(
    /\b(Focused\s+Inpaint|Inpaint|Img2Img|Txt2Img|Outpaint|ControlNet)\b/i,
  );
  return explicitMatch ? explicitMatch[1] : null;
}

function isEmptyNegativeText(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  return (
    !normalized ||
    normalized === '无' ||
    normalized === '暂无' ||
    normalized === '无特殊要求' ||
    normalized === 'none' ||
    normalized === 'n/a' ||
    normalized === '-' ||
    normalized === '默认'
  );
}

function parseSettingsPills(rawSettings: string): string[] {
  if (!rawSettings.trim()) return [];
  const pills: string[] = [];
  for (const rawLine of rawSettings.split(/\n|；|;/)) {
    const cleaned = rawLine.replace(/^[-*•\d.)\s]+/, '').trim();
    if (!cleaned) continue;
    const segments = cleaned.split(/[|｜,，]/).map((s) => s.trim()).filter(Boolean);
    if (segments.length > 1) {
      for (const seg of segments) {
        if (seg.length <= 48) pills.push(seg);
      }
    } else if (cleaned.length <= 48) {
      pills.push(cleaned);
    }
  }
  return pills.slice(0, 12);
}

export function parseImagePromptOutput(cleanBody: string): ParsedImagePromptOutput | null {
  const sections = splitTopLevelBracketSections(cleanBody);
  let basePrompt = '';
  let negativePrompt = '';
  let settingsRaw = '';
  const characters: ImagePromptCharacterBlock[] = [];

  for (const sec of sections) {
    const t = sec.title;
    if (/^(?:正面提示词|基础提示词|主体提示词|画面提示词|base\s*prompt|positive\s*prompt|prompt)$/i.test(t)) {
      basePrompt = unwrapSingleFencedCode(sec.body);
      continue;
    }
    if (/^(?:负面提示词|负向提示词|反向提示词|negative\s*prompt|uc|undesired\s*content)$/i.test(t)) {
      negativePrompt = unwrapSingleFencedCode(sec.body);
      continue;
    }
    if (/^(?:建议参数|生成参数|参数建议|建议设置|参数|settings|parameters)$/i.test(t)) {
      settingsRaw = sec.body;
      continue;
    }
    if (/^(?:角色|人物|character|char)\s*\d*.*$/i.test(t)) {
      const rawBody = sec.body.trim();
      if (rawBody) {
        // Detect optional inline Negative / Position sub-lines inside character block (BEFORE unwrapping fenced prompt)
        const negMatch = rawBody.match(/(?:^|\n)(?:负面|负向|Negative(?:\s*Prompt)?)[：:]\s*([^\n]+)/i);
        const posMatch = rawBody.match(/(?:^|\n)(?:站位|位置|Position)[：:]\s*([^\n]+)/i);
        let mainPrompt = rawBody;
        if (negMatch) mainPrompt = mainPrompt.replace(negMatch[0], '').trim();
        if (posMatch) mainPrompt = mainPrompt.replace(posMatch[0], '').trim();
        mainPrompt = mainPrompt.replace(/^(?:正面|Prompt)[：:]\s*/i, '').trim();
        const finalPrompt = unwrapSingleFencedCode(mainPrompt || rawBody);
        if (finalPrompt) {
          characters.push({
            label: t,
            prompt: finalPrompt,
            ...(negMatch ? { negative: negMatch[1].trim() } : {}),
            ...(posMatch ? { position: posMatch[1].trim() } : {}),
          });
        }
      }
    }
  }

  // Fallback for English Markdown label style (`Base Prompt:`, `Negative Prompt:`, `Character 1:`)
  if (!basePrompt && sections.length === 0) {
    const posRe = /(?:^|\n)(?:#{1,4}\s*|\*\*)?(?:Base\s*Prompt|Positive\s*Prompt)(?:\*\*)?[：:]?\s*\n?([\s\S]*?)(?=\n(?:#{1,4}\s*|\*\*)?(?:Negative\s*Prompt|Character\s*\d+|Settings|Parameters)|$)/i;
    const negRe = /(?:^|\n)(?:#{1,4}\s*|\*\*)?(?:Negative\s*Prompt|Undesired\s*Content)(?:\*\*)?[：:]?\s*\n?([\s\S]*?)(?=\n(?:#{1,4}\s*|\*\*)?(?:Character\s*\d+|Settings|Parameters)|$)/i;
    const pm = cleanBody.match(posRe);
    const nm = cleanBody.match(negRe);
    if (pm) basePrompt = unwrapSingleFencedCode(pm[1]);
    if (nm) negativePrompt = unwrapSingleFencedCode(nm[1]);
  }

  const modeBadge = detectImageModeBadge(cleanBody, sections);
  if (!basePrompt && !negativePrompt && characters.length === 0) {
    return null;
  }

  const negativeIsEmpty = isEmptyNegativeText(negativePrompt);
  return {
    parserId: 'image_prompt',
    modeBadge,
    basePrompt,
    negativePrompt: negativeIsEmpty ? '无' : negativePrompt,
    negativeIsEmpty,
    characters,
    settingsPills: parseSettingsPills(settingsRaw),
    settingsRaw,
  };
}

// --- Plugin 3: `worldbook_toolbox` (§3.3) ---

const WORLDBOOK_ENTRY_TAG_RE = /<([A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_\u4e00-\u9fff-]+)>/g;

function extractBusinessTagBlocks(cleanBody: string): {
  blocks: Array<{ tagName: string; rawText: string; start: number; end: number }>;
  ambiguous: boolean;
  ambiguousReason?: string;
} {
  const blocks: Array<{ tagName: string; rawText: string; start: number; end: number }> = [];
  const limit = cleanBody.length;
  let pos = 0;

  // Mask fenced code blocks so example `<Type_Name>` inside markdown code fences don't confuse boundaries
  const fencedRanges: Array<[number, number]> = [];
  {
    let cursor = 0;
    while (cursor < limit) {
      const nl = cleanBody.indexOf('\n', cursor);
      const lineEnd = nl === -1 ? limit : nl + 1;
      const line = cleanBody.slice(cursor, lineEnd).trimStart();
      const fm = line.match(/^(`{3,}|~{3,})/);
      if (fm) {
        const ch = fm[1][0];
        const len = fm[1].length;
        const rest = line.slice(len);
        if (!(ch === '`' && rest.includes('`'))) {
          const fenceStart = cursor;
          let scan = lineEnd;
          while (scan < limit) {
            const nextNl = cleanBody.indexOf('\n', scan);
            const nextEnd = nextNl === -1 ? limit : nextNl + 1;
            const closeLine = cleanBody.slice(scan, nextEnd).trim();
            if (closeLine.startsWith(ch.repeat(len)) && /^[`~]+$/.test(closeLine)) {
              scan = nextEnd;
              break;
            }
            scan = nextEnd;
          }
          fencedRanges.push([fenceStart, scan]);
          cursor = scan;
          continue;
        }
      }
      cursor = lineEnd;
    }
  }

  const isInsideFence = (idx: number) =>
    fencedRanges.some(([s, e]) => idx >= s && idx < e);

  WORLDBOOK_ENTRY_TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  let unmatchedOpenTags = 0;

  while ((match = WORLDBOOK_ENTRY_TAG_RE.exec(cleanBody)) !== null) {
    const start = match.index;
    if (start < pos || isInsideFence(start)) continue;
    const tagName = match[1];
    const lower = tagName.toLowerCase();
    if (lower === 'cw_read' || lower === 'cw_patch' || lower === 'final_output') continue;

    const openEnd = start + match[0].length;
    const closeToken = `</${tagName}>`;
    const closeIdx = cleanBody.indexOf(closeToken, openEnd);
    if (closeIdx === -1) {
      unmatchedOpenTags++;
      continue;
    }
    const end = closeIdx + closeToken.length;
    const inner = cleanBody.slice(openEnd, closeIdx);
    // Check if another `<Type_Name>` opening tag appears unclosed inside (ambiguous boundary)
    const nestedOpen = inner.match(/<([A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_\u4e00-\u9fff-]+)>/);
    if (nestedOpen && !inner.includes(`</${nestedOpen[1]}>`)) {
      return {
        blocks: [],
        ambiguous: true,
        ambiguousReason: `检测到嵌套未闭合标签 <${nestedOpen[1]}> 位于 <${tagName}> 内，边界不明确，仅开放原文复制。`,
      };
    }

    blocks.push({
      tagName,
      rawText: cleanBody.slice(start, end),
      start,
      end,
    });
    pos = end;
    WORLDBOOK_ENTRY_TAG_RE.lastIndex = end;
  }

  if (blocks.length === 0 && unmatchedOpenTags > 0) {
    return {
      blocks: [],
      ambiguous: true,
      ambiguousReason: '检测到未闭合的 <Type_Name> 条目标签，边界不完整，仅开放原文复制。',
    };
  }

  return { blocks, ambiguous: false };
}

function parseOptionalInt(text: string): number | null {
  const m = text.match(/-?\d+/);
  if (!m) return null;
  const n = Number.parseInt(m[0], 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * Standardized converter for `【配置建议】` -> `RawWorldbookEntry` fields (§3.3 items 1 & 2).
 * Shared identically by `[➕ 转为世界书写入提案]` and `[✏️ 填入世界书编辑器]`.
 *
 * Template recursion policy (§3.3 item 2):
 * Unlike low-level `createDefaultWorldbookEntry` (which stays `excludeRecursion: false, preventRecursion: false`),
 * this profile's parser explicitly sets `excludeRecursion: true, preventRecursion: true` when config specifies
 * "默认即可 / 无特殊要求" or omits recursion override, and records a visible note explaining the template policy.
 */
export function parseWorldbookConfigSuggestions(
  tagName: string,
  entryContent: string,
  configText: string,
): { fields: Partial<RawWorldbookEntry> & { content: string }; warnings: string[] } {
  const warnings: string[] = [];
  const defaultTitle = tagName.replace(/^[A-Za-z]+_/, '').replace(/_/g, ' ').trim() || tagName;

  const fields: Partial<RawWorldbookEntry> & { content: string } = {
    comment: defaultTitle,
    content: entryContent,
    constant: false,
    selective: true,
    selectiveLogic: 0,
    key: [],
    keysecondary: [],
    position: 0,
    depth: 4,
    role: 0,
    order: 100,
    disable: false,
    // Template policy for standalone worldbook extraction: default to anti-recursion ON
    excludeRecursion: true,
    preventRecursion: true,
    sticky: null,
    cooldown: null,
    delay: null,
  };

  let explicitRecursionMentioned = false;

  if (configText.trim()) {
    const lines = configText.split('\n').map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim()).filter(Boolean);
    for (const line of lines) {
      const kvMatch = line.match(/^([^：:]{1,24})[：:]\s*(.+)$/);
      if (!kvMatch) continue;
      const k = kvMatch[1].trim();
      const v = kvMatch[2].trim();

      if (/^(?:标题|条目名|名称|comment|title)$/i.test(k)) {
        if (v) fields.comment = v;
        continue;
      }

      if (/^(?:触发|触发策略|触发模式|策略|灯|常驻|strategy|mode)$/i.test(k)) {
        if (/常驻|蓝灯|constant/i.test(v)) {
          fields.constant = true;
        } else if (/关键词|绿灯|选择性|selective|keyword/i.test(v)) {
          fields.constant = false;
          fields.selective = true;
        } else if (/向量|vector/i.test(v)) {
          fields.constant = false;
          fields.vectorized = true;
        } else {
          warnings.push(`触发策略「${v}」未识别为标准枚举，已默认设为绿灯关键词触发，请人工核对。`);
        }
        continue;
      }

      if (/^(?:主关键词|关键词|触发词|keys?|primary\s*keys?)$/i.test(k)) {
        if (!/^(?:无|不需要|常驻无需|none|-)$/i.test(v)) {
          fields.key = splitWorldbookKeywords(v);
        }
        continue;
      }

      if (/^(?:次关键词|副关键词|二级关键词|secondary\s*keys?|keysecondary)$/i.test(k)) {
        if (!/^(?:无|不需要|none|-)$/i.test(v)) {
          if (/AND_ALL|全包含/i.test(v)) fields.selectiveLogic = 3;
          else if (/NOT_ANY|任一排除/i.test(v)) fields.selectiveLogic = 2;
          else if (/NOT_ALL|全排除/i.test(v)) fields.selectiveLogic = 1;
          else if (/AND_ANY|任一包含/i.test(v)) fields.selectiveLogic = 0;
          const cleanedKeys = v.replace(/\((?:AND_ANY|NOT_ALL|NOT_ANY|AND_ALL)[^)]*\)/gi, '').trim();
          fields.keysecondary = splitWorldbookKeywords(cleanedKeys);
        }
        continue;
      }

      if (/^(?:次关键词逻辑|逻辑|selectiveLogic)$/i.test(k)) {
        if (/AND_ALL|3/i.test(v)) fields.selectiveLogic = 3;
        else if (/NOT_ANY|2/i.test(v)) fields.selectiveLogic = 2;
        else if (/NOT_ALL|1/i.test(v)) fields.selectiveLogic = 1;
        else if (/AND_ANY|0/i.test(v)) fields.selectiveLogic = 0;
        else warnings.push(`次关键词逻辑「${v}」无法确定映射，请人工核对。`);
        continue;
      }

      if (/^(?:注入位置|插入位置|位置|position)$/i.test(k)) {
        if (/角色定义前|before\s*char/i.test(v)) {
          fields.position = 0;
        } else if (/角色定义后|after\s*char/i.test(v)) {
          fields.position = 1;
        } else if (/作者注释前|before\s*an/i.test(v)) {
          fields.position = 2;
        } else if (/作者注释后|after\s*an/i.test(v)) {
          fields.position = 3;
        } else if (/@D|深度|depth|in[_\s-]?chat/i.test(v)) {
          fields.position = 4;
          const dMatch = v.match(/(?:@D|深度|depth)\s*[:：=]?\s*(\d+)/i);
          if (dMatch) fields.depth = Number.parseInt(dMatch[1], 10);
          if (/user|用户/i.test(v)) fields.role = 1;
          else if (/assistant|助手|AI/i.test(v)) fields.role = 2;
          else if (/system|系统/i.test(v)) fields.role = 0;
        } else if (/示例前|before\s*em/i.test(v)) {
          fields.position = 5;
        } else if (/示例后|after\s*em/i.test(v)) {
          fields.position = 6;
        } else {
          warnings.push(`注入位置「${v}」为自由描述，已保留默认值（角色定义前），请人工核对。`);
        }
        continue;
      }

      if (/^(?:深度|注入深度|depth)$/i.test(k)) {
        const d = parseOptionalInt(v);
        if (d !== null && d >= 0) {
          fields.depth = d;
          if (fields.position === 0 && /@D|深度/i.test(configText)) {
            fields.position = 4;
          }
        }
        continue;
      }

      if (/^(?:角色|注入角色|role)$/i.test(k)) {
        if (/user|用户|1/i.test(v)) fields.role = 1;
        else if (/assistant|助手|AI|2/i.test(v)) fields.role = 2;
        else if (/system|系统|0/i.test(v)) fields.role = 0;
        else warnings.push(`注入角色「${v}」无法确定，已保留 system。`);
        continue;
      }

      if (/^(?:排序|顺序|排序顺序(?:[（(]order[）)])?|order|insertion_order)$/i.test(k)) {
        const o = parseOptionalInt(v);
        if (o !== null) fields.order = o;
        continue;
      }

      if (/^(?:递归|防递归|防递归策略|recursion)$/i.test(k)) {
        explicitRecursionMentioned = true;
        if (/允许递归|开启递归|不防递归|false/i.test(v)) {
          fields.excludeRecursion = false;
          fields.preventRecursion = false;
        } else if (/仅不可被递归|excludeRecursion/i.test(v)) {
          fields.excludeRecursion = true;
          fields.preventRecursion = false;
        } else if (/仅不触发递归|preventRecursion/i.test(v)) {
          fields.excludeRecursion = false;
          fields.preventRecursion = true;
        } else if (/默认|无特殊|禁递归|防递归|双关|true/i.test(v)) {
          fields.excludeRecursion = true;
          fields.preventRecursion = true;
          warnings.push(
            '防递归策略已按世界书模板约定设为 excludeRecursion/preventRecursion=true（SillyTavern 原生默认为 false），请在提案审阅时确认。',
          );
        } else {
          warnings.push(`递归策略「${v}」已按专项模板默认设为防递归（excludeRecursion/preventRecursion=true），请核对。`);
        }
        continue;
      }

      if (/^(?:sticky|黏性|粘性|持续回合|cooldown|冷却|冷却回合|delay|延迟|延迟回合|时序|时序控制|timing)$/i.test(k)) {
        const sm = line.match(/(?:sticky|黏性|粘性|持续回合)\s*[：:=]?\s*(\d+)/i);
        const cm = line.match(/(?:cooldown|冷却|冷却回合)\s*[：:=]?\s*(\d+)/i);
        const dm = line.match(/(?:delay|延迟|延迟回合)\s*[：:=]?\s*(\d+)/i);
        if (sm) fields.sticky = Number.parseInt(sm[1], 10);
        if (cm) fields.cooldown = Number.parseInt(cm[1], 10);
        if (dm) fields.delay = Number.parseInt(dm[1], 10);
        continue;
      }

      if (/^(?:启用|状态|disable|enabled)$/i.test(k)) {
        if (/禁用|关闭|disabled/i.test(v)) fields.disable = true;
        else if (/启用|开启|enabled/i.test(v)) fields.disable = false;
        else warnings.push(`状态项「${k}：${v}」未识别为启用/禁用，请人工核对。`);
        continue;
      }

      warnings.push(`配置项「${k}：${v}」未映射为标准世界书字段，请人工核对。`);
    }
  }

  if (!explicitRecursionMentioned) {
    warnings.push('已按独立世界书提炼模板策略默认开启防递归（excludeRecursion=true, preventRecursion=true）。');
  }

  if (!fields.constant && (!fields.key || fields.key.length === 0)) {
    warnings.push('绿灯条目未解析到主关键词，建议转提案或填入编辑器后补充关键词。');
  }

  return { fields, warnings };
}

export function parseToolboxMetadataCard(rawSection: string): ParsedToolboxMetadataCard | null {
  if (!rawSection.trim()) return null;

  let name = '';
  let type = '';
  let summary = '';
  let tagsRaw = '';
  let description = '';
  let currentField: 'name' | 'type' | 'summary' | 'tags' | 'description' | null = null;
  const descLines: string[] = [];

  for (const rawLine of rawSection.split('\n')) {
    const cleaned = rawLine.replace(/^[-*•\s]+/, '').trim();
    const kv = cleaned.match(/^(名称|标题|name|类型|分类|type|简介|摘要|summary|标签|tags?|描述|正文|详情|description)[：:]\s*(.*)$/i);
    if (kv) {
      const key = kv[1].toLowerCase();
      const val = kv[2].trim();
      if (key === '名称' || key === '标题' || key === 'name') {
        currentField = 'name';
        name = val;
      } else if (key === '类型' || key === '分类' || key === 'type') {
        currentField = 'type';
        type = val;
      } else if (key === '简介' || key === '摘要' || key === 'summary') {
        currentField = 'summary';
        summary = val;
      } else if (key === '标签' || key === 'tag' || key === 'tags') {
        currentField = 'tags';
        tagsRaw = val;
      } else {
        currentField = 'description';
        if (val) descLines.push(val);
      }
      continue;
    }
    if (currentField === 'description') {
      descLines.push(rawLine);
    } else if (currentField === 'summary' && cleaned) {
      summary = summary ? `${summary}\n${cleaned}` : cleaned;
    }
  }
  description = descLines.join('\n').trim();

  if (!name && !type && !summary && !tagsRaw && !description) {
    return null;
  }

  // Normalize tags to comma-separated single line (deduped)
  const seenTags = new Set<string>();
  const tags: string[] = [];
  for (const part of tagsRaw.split(/[,，、|｜/\n#]+/)) {
    const t = part.trim();
    if (t && !seenTags.has(t)) {
      seenTags.add(t);
      tags.push(t);
    }
  }
  const tagsLine = tags.join(', ');

  // Non-destructive dual-source warnings matching tavern-toolbox local (120) & server (80/60/160/20000/16x32)
  const warnings: ToolboxMetadataWarning[] = [];
  if (name.length > 120) {
    warnings.push({
      field: 'name',
      message: `名称共 ${name.length} 字，超出酒馆工具箱本地上限（120 字）与服务端同步上限（80 字）；展示与复制仍保留全文。`,
    });
  } else if (name.length > 80) {
    warnings.push({
      field: 'name',
      message: `名称共 ${name.length} 字，超出酒馆工具箱服务端同步上限（80 字，本地上限 120 字）；展示与复制仍保留全文。`,
    });
  }
  if (type.length > 60) {
    warnings.push({
      field: 'type',
      message: `类型共 ${type.length} 字，超出工具箱建议上限（60 字）。`,
    });
  }
  if (summary.length > 160) {
    warnings.push({
      field: 'summary',
      message: `简介共 ${summary.length} 字，超出工具箱简介上限（160 字）。`,
    });
  }
  if (description.length > 20_000) {
    warnings.push({
      field: 'description',
      message: `描述共 ${description.length} 字，超出工具箱服务端上限（20,000 字）。`,
    });
  }
  if (tags.length > 16) {
    warnings.push({
      field: 'tags',
      message: `标签共 ${tags.length} 项，超出工具箱建议上限（16 项）。`,
    });
  }
  const longTags = tags.filter((t) => t.length > 32);
  if (longTags.length > 0) {
    warnings.push({
      field: 'tags',
      message: `存在 ${longTags.length} 个单项超过 32 字的标签（如「${longTags[0].slice(0, 18)}…」）。`,
    });
  }

  return {
    name,
    type,
    summary,
    tags,
    tagsLine,
    description,
    rawBlock: rawSection.trim(),
    warnings,
  };
}

export function parseWorldbookToolboxOutput(cleanBody: string): ParsedWorldbookToolboxOutput | null {
  const { blocks, ambiguous, ambiguousReason } = extractBusinessTagBlocks(cleanBody);
  // Parse only the gaps. A heading or config-looking line in entry content is literal data.
  const sections: ReturnType<typeof splitTopLevelBracketSections> = [];
  let offset = 0;
  for (let i = 0; i <= blocks.length; i++) {
    const end = blocks[i]?.start ?? cleanBody.length;
    for (const sec of splitTopLevelBracketSections(cleanBody.slice(offset, end))) {
      sections.push({ ...sec, start: offset + sec.start, end: offset + sec.end });
    }
    offset = blocks[i]?.end ?? end;
  }

  let toolboxCard: ParsedToolboxMetadataCard | null = null;
  const configSections: Array<{ body: string; start: number; end: number }> = [];

  for (const sec of sections) {
    if (/^(?:酒馆工具箱资料信息|工具箱资料信息|工具箱资料卡|资料卡)$/i.test(sec.title)) {
      toolboxCard = parseToolboxMetadataCard(sec.body);
    } else if (/^(?:配置建议|条目配置|世界书配置|触发配置|配置)$/i.test(sec.title)) {
      configSections.push({ body: sec.body, start: sec.start, end: sec.end });
    }
  }

  if (ambiguous) {
    return {
      parserId: 'worldbook_toolbox',
      entries: [],
      ambiguousBoundaries: true,
      ambiguousReason,
      toolboxCard,
    };
  }

  if (blocks.length === 0 && !toolboxCard) {
    return null;
  }

  const entries: ParsedWorldbookEntryBlock[] = blocks.map((blk, idx) => {
    const nextBlockStart = idx + 1 < blocks.length ? blocks[idx + 1].start : cleanBody.length;
    // Associate the first `【配置建议】` appearing between this block and the next block;
    // if only 1 block and 1 config section exists anywhere, associate it too.
    const matchedCfg =
      configSections.find((c) => c.start >= blk.end && c.start < nextBlockStart) ??
      (blocks.length === 1 && configSections.length === 1 ? configSections[0] : undefined);
    const rawConfigNote = matchedCfg?.body ?? '';
    const { fields, warnings } = parseWorldbookConfigSuggestions(
      blk.tagName,
      blk.rawText,
      rawConfigNote,
    );
    return {
      blockIndex: idx,
      blockKey: `${idx}:${blk.tagName}`,
      tagName: blk.tagName,
      title: fields.comment || blk.tagName,
      content: blk.rawText,
      fields,
      rawConfigNote,
      warnings,
    };
  });

  return {
    parserId: 'worldbook_toolbox',
    entries,
    ambiguousBoundaries: false,
    toolboxCard,
  };
}

// --- Central Output Parser Registry ---

export type OutputParserFn = (cleanBody: string) => ParsedAssistantOutput | null;

const OUTPUT_PARSER_REGISTRY: Readonly<Record<TaskProfileOutputParserId, OutputParserFn | null>> = {
  none: null,
  image_prompt: parseImagePromptOutput,
  labeled_sections: parseLabeledSectionsOutput,
  worldbook_toolbox: parseWorldbookToolboxOutput,
};

/**
 * Runs the registered pure read-only output parser over the normalized `cleanBody` of `rawContent`.
 * Never mutates stored text and never grants any write authority.
 */
export function parseAssistantStructuredOutput(
  rawContent: string,
  parserId: TaskProfileOutputParserId,
  envelopeOptions?: ResponseEnvelopeOptions,
): ParsedAssistantOutput | null {
  const parser = OUTPUT_PARSER_REGISTRY[parserId];
  if (!parser) return null;
  const envelope = normalizeResponseEnvelope(rawContent, envelopeOptions);
  if (envelope.inUnclosedLeadingReasoning || !envelope.cleanBody.trim()) {
    return null;
  }
  return parser(envelope.cleanBody);
}
