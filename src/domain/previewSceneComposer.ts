import { parseTemplateHeader } from './templateDirectives';
import type {
  BoundAssetState,
  RawCharacterCard,
  RawWorldbookData,
  RawWorldbookEntry,
  RegexScriptData,
  StagingDiffItem,
} from '@/types';
import {
  getCardScopedRegexes,
  getCardTextField,
} from './cardCatalogBuilder';
import {
  extractEditableTavernHelperState,
  updateScriptNodeInTree,
} from './cardScriptsNormalizer';
import {
  applyOpsToFresh,
  buildIncrementalCardScriptUpdateOp,
  buildIncrementalRegexUpdateOp,
  buildIncrementalWorldbookUpdateOp,
  deepClone,
  evaluateSingleOpAgainstFresh,
  findWorldbookEntryKey,
  parseWorldbookDelayValue,
  type CardScriptFormState,
  type RegexScriptFormState,
  type WorldbookEntryFormState,
} from './diffEngine';
import { generateSafeId } from './fingerprint';
import {
  evaluateLightweightEjs,
  getVariableValueByPath,
} from './mvuPathAuditor';
import {
  resolveCardMvuState,
  type ResolvedCardMvuState,
} from './mvuScaffold';
import {
  deriveDefaultDataFromZodTree,
  validateDataAgainstZodTree,
  type ZodValidationIssue,
} from './mvuZodParser';
import {
  createDefaultRegexScript,
  createDefaultWorldbookEntry,
  parseHostRegexString,
  REGEX_PLACEMENT,
  splitWorldbookKeywords,
  allocateNextWorldbookUid,
} from './worldbookDefaults';

export interface PreviewUnsavedDraftInput {
  cardDraft?: {
    description: string;
    first_mes: string;
    creator: string;
    character_version: string;
    creator_notes: string;
    alternate_greetings: string[];
  };
  cardBaseline?: {
    description: string;
    first_mes: string;
    creator: string;
    character_version: string;
    creator_notes: string;
    alternate_greetings: string[];
  };
  wbOwnerName?: string;
  editingWbUid?: number | 'new' | null;
  wbInitialForm?: WorldbookEntryFormState;
  wbDraftForm?: WorldbookEntryFormState;
  wbBaselineEntry?: RawWorldbookEntry | null;
  editingRegexId?: string | 'new' | null;
  rxInitialForm?: RegexScriptFormState;
  rxDraftForm?: RegexScriptFormState;
  rxBaselineEntry?: RegexScriptData | null;
  editingScriptId?: string | 'new' | null;
  scriptInitialForm?: CardScriptFormState;
  scriptDraftForm?: CardScriptFormState;
  scriptBaselineEntry?: { id: string; name: string; enabled: boolean; content: string; info?: string; folderPath: string[] } | null;
  mvuSchemaDraft?: {
    ownerScriptId: string | null;
    initialCode: string;
    draftCode: string;
  };
}

export interface VirtualPreviewAssetOptions {
  overlayStagedDiff?: boolean;
  stagedDiffItems?: readonly StagingDiffItem[];
  overlayUnsavedDraft?: boolean;
  unsavedDraft?: PreviewUnsavedDraftInput | null;
  unlockedScriptIds?: ReadonlySet<string>;
}

export interface VirtualPreviewAssetResult {
  virtualAsset: BoundAssetState;
  overlaidDiffCount: number;
  overlaidDraftCount: number;
  overlayWarnings: string[];
  mvuState: ResolvedCardMvuState;
}

export interface PreviewDiagnosticItem {
  id: string;
  source: 'regex' | 'ejs' | 'sandbox' | 'variable' | 'zod' | 'overlay';
  severity: 'error' | 'warning';
  label: string;
  message: string;
}

export type PreviewRenderSegment =
  | { kind: 'inline_html'; html: string }
  | { kind: 'frontend_block'; html: string; index: number };

export interface ComposedPreviewScene {
  processedText: string;
  segments: PreviewRenderSegment[];
  mode: 'frontend' | 'inline' | 'mixed';
  appliedRegexCount: number;
  diagnostics: PreviewDiagnosticItem[];
  undefinedVariableReads: string[];
  validationIssues: ZodValidationIssue[];
  ejsEntryOutput?: string;
}

export interface PreviewSampleTemplate {
  id: string;
  label: string;
  content: string;
}

export const PREVIEW_SAMPLE_TEMPLATES: readonly PreviewSampleTemplate[] = [
  {
    id: 'status_placeholder',
    label: '标准正文 + 状态栏占位符',
    content: [
      '夜色微凉，窗外细雨轻敲着玻璃。她放下手中的茶杯，抬眼望向你，唇角浮起一丝若有似无的笑意。',
      '',
      '<StatusPlaceHolderImpl/>',
    ].join('\n'),
  },
  {
    id: 'update_and_status',
    label: '含 <UpdateVariable> + 状态栏',
    content: [
      '「原来你还记得这件事呀。」她轻轻拨开额前碎发，神情明显柔和了下来。',
      '',
      '<UpdateVariable>',
      '<Analysis>',
      '对话氛围融洽，好感度小幅提升。',
      '</Analysis>',
      "_.add('角色.好感度', 3);",
      "_.set('角色.心情', '开心');",
      '</UpdateVariable>',
      '<StatusPlaceHolderImpl/>',
    ].join('\n'),
  },
  {
    id: 'forum_micro_ui',
    label: '微界面示例 (<forum>)',
    content: [
      '她把手机递给你，屏幕上正显示着校园匿名论坛刚刷新出来的热帖。',
      '',
      '<forum>',
      'title: 【热议】今晚图书馆三楼是不是又停电了？',
      'author: 匿名同学A | replies: 12',
      'content: 刚路过看到有人提着银灯走过去，气氛直接拉满……',
      '</forum>',
    ].join('\n'),
  },
];

/**
 * Composes an in-memory virtual `BoundAssetState` by optionally overlaying:
 * 1. Selected pending Staging Diff items (for the same card), AND/OR
 * 2. Unsaved editor drafts (Card, Worldbook, Regex, Script, MVU Schema).
 * NEVER mutates `baseAsset` or touches disk!
 */
export function composeVirtualPreviewAsset(
  baseAsset: BoundAssetState,
  options: VirtualPreviewAssetOptions = {},
): VirtualPreviewAssetResult {
  let workingCard: RawCharacterCard = deepClone(baseAsset.card);
  let workingWb: RawWorldbookData | null = baseAsset.worldbook ? deepClone(baseAsset.worldbook) : null;
  const overlayWarnings: string[] = [];
  let overlaidDiffCount = 0;
  let overlaidDraftCount = 0;

  // 1. Overlay checked pending Staging Diff items (reusing save-time conflict checks)
  if (options.overlayStagedDiff && Array.isArray(options.stagedDiffItems)) {
    const eligible = options.stagedDiffItems.filter(
      (item) => item.selected && item.status !== 'applied',
    );
    if (eligible.length > 0) {
      // Validate and apply item-by-item so one stale or cross-target op doesn't block other valid ops
      for (const item of eligible) {
        const conflict = evaluateSingleOpAgainstFresh(
          item,
          workingCard,
          workingWb,
          baseAsset.primaryWorldbookName,
          baseAsset.avatar,
          options.unlockedScriptIds,
        );
        if (conflict) {
          overlayWarnings.push(`待审提案「${item.summary}」已跳过预览叠加：${conflict.reason}`);
          continue;
        }
        const canAutoCreateVirtualWb =
          !workingWb &&
          baseAsset.primaryWorldbookStatus === 'none' &&
          !baseAsset.primaryWorldbookName &&
          item.op.kind === 'worldbook_add';
        const applied = applyOpsToFresh(
          baseAsset.avatar,
          [item],
          workingCard,
          canAutoCreateVirtualWb ? { entries: {} } : workingWb,
        );
        if (applied.ok) {
          workingCard = applied.nextCard;
          workingWb = applied.nextWorldbook;
          overlaidDiffCount++;
        } else {
          overlayWarnings.push(`待审提案「${item.summary}」无法叠加到预览：${applied.error}`);
        }
      }
    }
  }

  // 2. Overlay unsaved editor drafts in memory
  const draft = options.overlayUnsavedDraft ? options.unsavedDraft : null;
  if (draft) {
    if (!workingCard.data) workingCard.data = {};
    if (!workingCard.data.extensions) workingCard.data.extensions = {};

    // 2a. Unsaved card first_mes / description draft
    if (draft.cardDraft && draft.cardBaseline) {
      if (draft.cardDraft.first_mes !== draft.cardBaseline.first_mes) {
        workingCard.first_mes = draft.cardDraft.first_mes;
        workingCard.data.first_mes = draft.cardDraft.first_mes;
        overlaidDraftCount++;
      }
      if (draft.cardDraft.description !== draft.cardBaseline.description) {
        workingCard.description = draft.cardDraft.description;
        workingCard.data.description = draft.cardDraft.description;
        overlaidDraftCount++;
      }
    }

    // 2b. Unsaved worldbook entry draft (guarded by wbOwnerName against cross-worldbook leaks)
    if (draft.editingWbUid !== null && draft.editingWbUid !== undefined && draft.wbDraftForm) {
      const draftWbOwner = (draft.wbOwnerName ?? '').trim();
      const currentWbName = (baseAsset.primaryWorldbookName ?? '').trim();
      const isCrossWorldbookDraft = Boolean(draftWbOwner && draftWbOwner !== currentWbName);

      if (draft.editingWbUid === 'new') {
        if (isCrossWorldbookDraft) {
          overlayWarnings.push(
            `未保存世界书新建草稿归属「${draftWbOwner}」，与当前主世界书「${currentWbName || '未绑定'}」不一致，已跳过跨世界书预览叠加。`,
          );
        } else if (workingWb) {
          const uid = allocateNextWorldbookUid(workingWb);
          const cur = draft.wbDraftForm;
          workingWb.entries[String(uid)] = createDefaultWorldbookEntry(uid, {
            comment: cur.comment,
            content: cur.content,
            constant: cur.constant,
            disable: cur.disable,
            key: splitWorldbookKeywords(cur.keyText),
            keysecondary: splitWorldbookKeywords(cur.keysecondaryText),
            selective: cur.selective,
            selectiveLogic: cur.selectiveLogic,
            position: cur.position,
            depth: cur.depth,
            role: cur.role,
            order: cur.order,
            delayUntilRecursion: parseWorldbookDelayValue(cur.delayUntilRecursionText),
          });
          overlaidDraftCount++;
        }
      } else if (
        typeof draft.editingWbUid === 'number' &&
        draft.wbBaselineEntry &&
        draft.wbInitialForm
      ) {
        const op = buildIncrementalWorldbookUpdateOp(
          draft.wbBaselineEntry,
          draft.wbInitialForm,
          draft.wbDraftForm,
          draftWbOwner || currentWbName,
        );
        if (op) {
          if (isCrossWorldbookDraft) {
            overlayWarnings.push(
              `未保存世界书条目草稿 (uid=${draft.editingWbUid}) 归属「${draftWbOwner}」，与当前主世界书「${currentWbName || '未绑定'}」不一致，已跳过跨世界书预览叠加。`,
            );
          } else if (workingWb) {
            const key = findWorldbookEntryKey(workingWb, op.uid);
            if (key) {
              workingWb.entries[key] = { ...workingWb.entries[key], ...deepClone(op.fields) };
              overlaidDraftCount++;
            }
          }
        }
      }
    }

    // 2c. Unsaved regex draft
    if (draft.editingRegexId !== null && draft.editingRegexId !== undefined && draft.rxDraftForm) {
      const list = [...getCardScopedRegexes(workingCard)];
      if (draft.editingRegexId === 'new') {
        const cur = draft.rxDraftForm;
        if (cur.findRegex.trim()) {
          list.push(
            createDefaultRegexScript({
              id: generateSafeId('rx_preview'),
              scriptName: cur.scriptName || '未保存正则草稿',
              findRegex: cur.findRegex,
              replaceString: cur.replaceString,
              trimStrings: cur.trimStringsText.split('\n').map((s) => s.trim()).filter(Boolean),
              placement: cur.placement.length > 0 ? [...cur.placement] : [REGEX_PLACEMENT.AI_OUTPUT],
              disabled: cur.disabled,
              markdownOnly: cur.markdownOnly,
              promptOnly: cur.promptOnly,
              runOnEdit: cur.runOnEdit,
              substituteRegex: cur.substituteRegex,
            }),
          );
          workingCard.data.extensions.regex_scripts = list;
          overlaidDraftCount++;
        }
      } else if (draft.rxBaselineEntry && draft.rxInitialForm) {
        const op = buildIncrementalRegexUpdateOp(
          draft.rxBaselineEntry,
          draft.rxInitialForm,
          draft.rxDraftForm,
        );
        if (op) {
          const idx = list.findIndex((r) => r.id === op.id);
          if (idx >= 0) {
            list[idx] = { ...list[idx], ...deepClone(op.patch) };
            workingCard.data.extensions.regex_scripts = list;
            overlaidDraftCount++;
          }
        }
      }
    }

    // 2d. Unsaved script draft
    if (
      draft.editingScriptId !== null &&
      draft.editingScriptId !== undefined &&
      draft.scriptDraftForm &&
      draft.scriptInitialForm
    ) {
      if (draft.editingScriptId === 'new' && draft.scriptDraftForm.content.trim()) {
        const th = extractEditableTavernHelperState(workingCard);
        th.rawTree.push({
          type: 'script',
          id: 'preview_draft_script',
          name: draft.scriptDraftForm.name || '未保存脚本草稿',
          enabled: draft.scriptDraftForm.enabled,
          info: draft.scriptDraftForm.info,
          content: draft.scriptDraftForm.content,
        });
        workingCard.data.extensions.tavern_helper = {
          ...th.topExtras,
          scripts: th.rawTree,
          variables: th.variables,
        };
        overlaidDraftCount++;
      } else if (typeof draft.editingScriptId === 'string' && draft.scriptBaselineEntry) {
        const op = buildIncrementalCardScriptUpdateOp(
          draft.scriptBaselineEntry,
          draft.scriptInitialForm,
          draft.scriptDraftForm,
        );
        if (op) {
          const th = extractEditableTavernHelperState(workingCard);
          updateScriptNodeInTree(th.rawTree, op.id, op.patch);
          workingCard.data.extensions.tavern_helper = {
            ...th.topExtras,
            scripts: th.rawTree,
            variables: th.variables,
          };
          overlaidDraftCount++;
        }
      }
    }

    // 2e. Unsaved MVU Schema Studio draft
    if (
      draft.mvuSchemaDraft &&
      draft.mvuSchemaDraft.ownerScriptId &&
      draft.mvuSchemaDraft.draftCode !== draft.mvuSchemaDraft.initialCode
    ) {
      const th = extractEditableTavernHelperState(workingCard);
      if (
        updateScriptNodeInTree(th.rawTree, draft.mvuSchemaDraft.ownerScriptId, {
          content: draft.mvuSchemaDraft.draftCode,
        })
      ) {
        workingCard.data.extensions.tavern_helper = {
          ...th.topExtras,
          scripts: th.rawTree,
          variables: th.variables,
        };
        overlaidDraftCount++;
      }
    }
  }

  const virtualAsset: BoundAssetState = {
    ...baseAsset,
    card: workingCard,
    worldbook: workingWb,
  };

  const mvuState = resolveCardMvuState(virtualAsset);

  return {
    virtualAsset,
    overlaidDiffCount,
    overlaidDraftCount,
    overlayWarnings,
    mvuState,
  };
}

/**
 * Matches TavernHelper `isFrontend` semantics (§2.3 item 1):
 * HTML code fences containing `html>`, `<head>`, or `<body` are rendered as full frontend blocks.
 */
export function isFrontendHtmlBlock(code: string): boolean {
  return /html>|<head\b|<body\b/i.test(code);
}

function escapeHtmlBasic(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function applySingleDisplayRegex(
  text: string,
  rx: RegexScriptData,
): { ok: true; output: string } | { ok: false; error: string } {
  const compiled = parseHostRegexString(rx.findRegex);
  if (!compiled) {
    return { ok: false, error: `正则语法无效: ${rx.findRegex}` };
  }

  try {
    const trimStrings = Array.isArray(rx.trimStrings) ? rx.trimStrings.filter(Boolean) : [];
    const output = text.replace(compiled, (...args) => {
      const fullMatch = String(args[0] ?? '');
      let trimmedMatch = fullMatch;
      for (const trim of trimStrings) {
        trimmedMatch = trimmedMatch.split(trim).join('');
      }
      // Replace `{{match}}` and numbered captures `$1..$9` / `$&`
      let replacement = (rx.replaceString ?? '').replace(/\{\{match\}\}/gi, trimmedMatch);
      replacement = replacement.replace(/\$(\d+|&)/g, (_tok, group) => {
        if (group === '&') return trimmedMatch;
        const idx = Number.parseInt(group, 10);
        if (Number.isInteger(idx) && idx >= 1 && idx < args.length - 2) {
          return args[idx] === undefined ? '' : String(args[idx]);
        }
        return _tok;
      });
      return replacement;
    });
    return { ok: true, output };
  } catch (err) {
    return {
      ok: false,
      error: `正则运行异常: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function formatVariableMacroValue(value: unknown, formatMode: boolean): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (formatMode) {
    return JSON.stringify(value, null, 2);
  }
  return JSON.stringify(value);
}

function expandMacrosInPreview(
  input: string,
  charName: string,
  userName: string,
  mockVariables: Record<string, unknown>,
  undefinedReads: Set<string>,
): string {
  let out = input
    .replace(/\{\{char\}\}/gi, charName)
    .replace(/\{\{user\}\}/gi, userName);

  const varMacroRe = /\{\{\s*(get_message_variable|format_message_variable|getvar)\s*::\s*([^}]+?)\s*\}\}/gi;
  out = out.replace(varMacroRe, (_full, fnName: string, rawPath: string) => {
    const path = rawPath.trim();
    const lookup = getVariableValueByPath(mockVariables, path);
    if (!lookup.found) {
      undefinedReads.add(path);
      return `[未定义:${path}]`;
    }
    return formatVariableMacroValue(
      lookup.value,
      fnName.toLowerCase() === 'format_message_variable',
    );
  });

  return out;
}

/**
 * Splits processed text into inline HTML/text segments and full TavernHelper frontend
 * code-block segments (` ```html ` containing `html>` / `<head` / `<body`).
 */
export function extractPreviewSegments(processedText: string): PreviewRenderSegment[] {
  const trimmed = processedText.trim();
  if (!trimmed) {
    return [{ kind: 'inline_html', html: '<p style="opacity:0.6;">（渲染输出为空）</p>' }];
  }

  // Whole output is already a standalone HTML document
  if (/^<!doctype\s+html/i.test(trimmed) || /^<html\b/i.test(trimmed)) {
    return [{ kind: 'frontend_block', html: trimmed, index: 0 }];
  }

  const segments: PreviewRenderSegment[] = [];
  const fenceRegex = /```(?:html|htm)\s*\r?\n([\s\S]*?)```/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let frontendIdx = 0;

  while ((match = fenceRegex.exec(processedText)) !== null) {
    const code = match[1];
    if (!isFrontendHtmlBlock(code)) {
      continue;
    }

    const before = processedText.slice(lastIndex, match.index);
    if (before.trim()) {
      segments.push({ kind: 'inline_html', html: formatInlinePreviewFragment(before) });
    }
    segments.push({ kind: 'frontend_block', html: code.trim(), index: frontendIdx++ });
    lastIndex = fenceRegex.lastIndex;
  }

  const tail = processedText.slice(lastIndex);
  if (tail.trim()) {
    segments.push({ kind: 'inline_html', html: formatInlinePreviewFragment(tail) });
  }

  return segments.length > 0
    ? segments
    : [{ kind: 'inline_html', html: formatInlinePreviewFragment(processedText) }];
}

function formatInlinePreviewFragment(fragment: string): string {
  // Preserve inline HTML markup emitted by status-bar display regexes, while
  // turning plain newline paragraphs outside HTML tags into readable spacing.
  if (/<(?:div|table|section|article|style|svg|details|span|p|b|i|strong|em|br|hr|ul|ol|li|h[1-6])\b/i.test(fragment)) {
    return fragment;
  }
  const paragraphs = fragment
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtmlBasic(p).replace(/\n/g, '<br/>')}</p>`);
  return paragraphs.join('\n');
}

export interface ComposePreviewSceneParams {
  virtualAsset: BoundAssetState;
  mvuState: ResolvedCardMvuState;
  sampleMessage: string;
  mockStatData: Record<string, unknown>;
  userName?: string;
  worldbookPreviewUid?: number | null;
  overlayWarnings?: readonly string[];
}

/**
 * Executes the SillyTavern-ordered preview scene pipeline (§2.3 item 1):
 * 1. Applicable card-scoped display regexes (capturing per-regex errors)
 * 2. Basic ST macros + `{{get_message_variable}}` / `{{format_message_variable}}`
 * 3. Lightweight EJS evaluation (on message text and optional selected worldbook entry)
 * 4. Dual-mode inline HTML vs ```` ```html ```` frontend block extraction + Zod validation
 */
export function composePreviewScene(params: ComposePreviewSceneParams): ComposedPreviewScene {
  const diagnostics: PreviewDiagnosticItem[] = [];
  const undefinedReads = new Set<string>();
  let diagSeq = 0;

  for (const w of params.overlayWarnings ?? []) {
    diagnostics.push({
      id: `diag_${++diagSeq}`,
      source: 'overlay',
      severity: 'warning',
      label: '暂存叠加提示',
      message: w,
    });
  }

  const charName =
    getCardTextField(params.virtualAsset.card, 'name') || params.virtualAsset.avatar || 'Alice';
  const userName = params.userName?.trim() || 'User';

  const mockVariables: Record<string, unknown> = {
    stat_data: params.mockStatData,
    display_data: params.mockStatData,
    delta_data: {},
  };

  // 1. Apply active card-scoped display regexes in order
  const regexes = getCardScopedRegexes(params.virtualAsset.card);
  let text = params.sampleMessage;
  let appliedRegexCount = 0;

  for (const rx of regexes) {
    if (rx.disabled) continue;
    const placements = Array.isArray(rx.placement) ? rx.placement : [REGEX_PLACEMENT.AI_OUTPUT];
    if (!placements.includes(REGEX_PLACEMENT.AI_OUTPUT)) continue;
    // Skip promptOnly regexes during display rendering
    if (rx.promptOnly && !rx.markdownOnly) continue;

    const res = applySingleDisplayRegex(text, rx);
    if (!res.ok) {
      diagnostics.push({
        id: `diag_${++diagSeq}`,
        source: 'regex',
        severity: 'error',
        label: `局部正则「${rx.scriptName || rx.id}」`,
        message: res.error,
      });
    } else {
      text = res.output;
      appliedRegexCount++;
    }
  }

  // 2. Expand ST & MVU macros
  text = expandMacrosInPreview(text, charName, userName, mockVariables, undefinedReads);

  // 3. Lightweight EJS evaluation in message text
  if (text.includes('<%')) {
    const ejsRes = evaluateLightweightEjs(text, mockVariables);
    text = ejsRes.output;
    for (const err of ejsRes.errors) {
      diagnostics.push({
        id: `diag_${++diagSeq}`,
        source: 'ejs',
        severity: 'error',
        label: '示例正文 EJS',
        message: err,
      });
    }
    for (const u of ejsRes.undefinedReads) {
      undefinedReads.add(u);
    }
  }

  // Optional worldbook entry EJS preview
  let ejsEntryOutput: string | undefined;
  if (
    typeof params.worldbookPreviewUid === 'number' &&
    params.virtualAsset.worldbook
  ) {
    const key = findWorldbookEntryKey(params.virtualAsset.worldbook, params.worldbookPreviewUid);
    if (key) {
      const entry = params.virtualAsset.worldbook.entries[key];
      const header = parseTemplateHeader(entry.content ?? '');
      for (const message of header.warnings) {
        diagnostics.push({ id: 'diag_' + ++diagSeq, source: 'ejs', severity: 'warning',
          label: '世界书条目 #' + entry.uid, message });
      }
      const expanded = expandMacrosInPreview(
        header.body,
        charName,
        userName,
        mockVariables,
        undefinedReads,
      );
      const ejsRes = evaluateLightweightEjs(expanded, mockVariables);
      ejsEntryOutput = ejsRes.output;
      for (const err of ejsRes.errors) {
        diagnostics.push({
          id: `diag_${++diagSeq}`,
          source: 'ejs',
          severity: 'error',
          label: `世界书条目 uid=${entry.uid} EJS`,
          message: err,
        });
      }
      for (const u of ejsRes.undefinedReads) {
        undefinedReads.add(u);
      }
    }
  }

  // 4. Record undefined macro/EJS variable reads as diagnostics
  for (const path of undefinedReads) {
    diagnostics.push({
      id: `diag_${++diagSeq}`,
      source: 'variable',
      severity: 'warning',
      label: '未定义变量读取',
      message: `引用了未定义的变量路径 \`${path}\``,
    });
  }

  // 5. Validate current Mock stat_data against active Zod Schema tree
  const validationIssues = params.mvuState.activeTree
    ? validateDataAgainstZodTree(params.mvuState.activeTree, params.mockStatData)
    : [];
  for (const issue of validationIssues) {
    diagnostics.push({
      id: `diag_${++diagSeq}`,
      source: 'zod',
      severity: 'warning',
      label: `Schema 校验 (${issue.path})`,
      message: issue.message,
    });
  }

  // 6. Segment inline HTML vs frontend code blocks
  const segments = extractPreviewSegments(text);
  const hasFrontend = segments.some((s) => s.kind === 'frontend_block');
  const hasInline = segments.some((s) => s.kind === 'inline_html');
  const mode: ComposedPreviewScene['mode'] =
    hasFrontend && hasInline ? 'mixed' : hasFrontend ? 'frontend' : 'inline';

  return {
    processedText: text,
    segments,
    mode,
    appliedRegexCount,
    diagnostics,
    undefinedVariableReads: Array.from(undefinedReads),
    validationIssues,
    ejsEntryOutput,
  };
}

/**
 * Derives initial Mock `stat_data` object from active Zod Schema or `[InitVar]` defaults.
 */
export function deriveInitialMockStatData(
  mvuState: ResolvedCardMvuState,
): Record<string, unknown> {
  if (mvuState.activeTree) {
    const derived = deriveDefaultDataFromZodTree(mvuState.activeTree);
    if (derived && typeof derived === 'object' && !Array.isArray(derived)) {
      return derived as Record<string, unknown>;
    }
  }
  if (mvuState.initVar.found && Object.keys(mvuState.initVar.data).length > 0) {
    return deepClone(mvuState.initVar.data);
  }
  return {};
}

export interface PreviewFeedbackContext {
  viewportLabel: string;
  viewportWidth: number | 'auto';
  viewportHeight: number;
  overlaidDiffCount: number;
  overlaidDraftCount: number;
  diagnostics: readonly PreviewDiagnosticItem[];
  runtimeErrors: readonly string[];
  undefinedPaths: readonly string[];
  userNote?: string;
}

/**
 * Formats compact sandbox preview diagnostics into an actionable authoring chat prompt (§2.3 item 3).
 */
export function formatPreviewDiagnosticsForChat(ctx: PreviewFeedbackContext): string {
  const lines: string[] = [
    '我在隔离沙盒预览状态栏/微界面时遇到了以下问题，请帮我定位并给出修复后的 `<cw_patch>` 提案：',
    `- 预览视口：${ctx.viewportLabel} (${ctx.viewportWidth === 'auto' ? '自适应宽' : `${ctx.viewportWidth}px`} × ${ctx.viewportHeight}px)`,
    `- 预览叠加态：待审 Diff ${ctx.overlaidDiffCount} 项，未保存草稿 ${ctx.overlaidDraftCount} 项`,
  ];

  if (ctx.runtimeErrors.length > 0) {
    lines.push('- 沙盒运行时报错：');
    for (const err of ctx.runtimeErrors.slice(0, 8)) {
      lines.push(`  * ${err}`);
    }
  }

  const nonVarDiags = ctx.diagnostics.filter((d) => d.source !== 'variable');
  if (nonVarDiags.length > 0) {
    lines.push('- 合成/校验诊断：');
    for (const d of nonVarDiags.slice(0, 10)) {
      lines.push(`  * [${d.label}] ${d.message}`);
    }
  }

  if (ctx.undefinedPaths.length > 0) {
    lines.push(`- 捕获到未定义变量读取：${ctx.undefinedPaths.slice(0, 12).map((p) => `\`${p}\``).join('、')}`);
  }

  if (ctx.userNote?.trim()) {
    lines.push(`- 补充需求：${ctx.userNote.trim()}`);
  } else if (
    ctx.runtimeErrors.length === 0 &&
    nonVarDiags.length === 0 &&
    ctx.undefinedPaths.length === 0
  ) {
    lines.push('- 请进一步优化该视口下的排版美观度与信息密度：');
  }

  return lines.join('\n');
}
