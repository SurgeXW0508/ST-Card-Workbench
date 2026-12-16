/**
 * Raw-coordinate Response Envelope Normalizer & Non-Executable Protocol Scanner (Phase 7 §1 P1-C & §3.1–3.2).
 *
 * Guarantees:
 * - Never mutates stored `WorkbenchMessage.content` or `reasoning`.
 * - Computes exact `[start, end)` character coordinates against `rawContent` so continuation
 *   delta matching works cleanly regardless of leading reasoning blocks or outer content wrappers.
 * - Masks non-executable regions (leading reasoning, top-level fenced code blocks, inline backtick
 *   code spans, Markdown blockquotes, paired non-protocol business tags, and top-level raw JSON
 *   literals) while preserving legacy ```` ```json ```` fences INSIDE top-level `<cw_read>` / `<cw_patch>`.
 */

export const STANDARD_REASONING_TAGS = [
  'think',
  'thinking',
  'thought',
  'reasoning',
  'reflection',
  'cot',
] as const;

export const DEFAULT_OUTER_CONTENT_TAGS = [
  'content',
  'response',
  'final_output',
] as const;

const FORBIDDEN_OUTER_CONTENT_TAGS = new Set<string>([
  'cw_read',
  'cw_patch',
  ...STANDARD_REASONING_TAGS,
]);

const VOID_HTML_TAGS = new Set<string>([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const VALID_TAG_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;

export function isValidOuterContentTagName(tag: string): boolean {
  if (typeof tag !== 'string') return false;
  const trimmed = tag.trim();
  if (!trimmed || !VALID_TAG_NAME_RE.test(trimmed)) return false;
  return !FORBIDDEN_OUTER_CONTENT_TAGS.has(trimmed.toLowerCase());
}

export function sanitizeOuterContentTags(tags?: readonly string[]): string[] {
  if (!Array.isArray(tags) || tags.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!isValidOuterContentTagName(trimmed)) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(trimmed);
  }
  return out;
}

export interface ResponseEnvelopeOptions {
  hostReasoningPrefix?: string;
  hostReasoningSuffix?: string;
  outerContentTags?: readonly string[];
}

export type TextRange = [number, number];

export interface ResponseEnvelopeResult {
  rawContent: string;
  cleanSliceRange: TextRange;
  maskedRanges: TextRange[];
  inlineReasoning?: string;
  cleanBody: string;
  inUnclosedLeadingReasoning: boolean;
}

export interface ScannedProtocolBlock {
  tag: 'cw_read' | 'cw_patch';
  rawStart: number;
  rawEnd: number;
  innerStart: number;
  innerEnd: number;
  body: string;
}

export interface ScanProtocolBlocksResult {
  envelope: ResponseEnvelopeResult;
  readBlocks: ScannedProtocolBlock[];
  patchBlocks: ScannedProtocolBlock[];
  unclosedRead: boolean;
  unclosedPatch: boolean;
}

function skipWsForward(text: string, pos: number, limit: number): number {
  let i = pos;
  while (i < limit && (text[i] === ' ' || text[i] === '\t' || text[i] === '\r' || text[i] === '\n')) {
    i++;
  }
  return i;
}

function skipWsBackward(text: string, start: number, end: number): number {
  let i = end;
  while (i > start && (text[i - 1] === ' ' || text[i - 1] === '\t' || text[i - 1] === '\r' || text[i - 1] === '\n')) {
    i--;
  }
  return i;
}

function findLineEnd(text: string, pos: number, limit: number): number {
  const nl = text.indexOf('\n', pos);
  if (nl === -1 || nl >= limit) return limit;
  return nl + 1;
}

function matchFenceOpen(text: string, lineStart: number, limit: number): { char: '`' | '~'; len: number; lineEnd: number } | null {
  let p = lineStart;
  let spaces = 0;
  while (p < limit && spaces < 3 && (text[p] === ' ' || text[p] === '\t')) {
    p++;
    spaces++;
  }
  if (p >= limit) return null;
  const ch = text[p];
  if (ch !== '`' && ch !== '~') return null;
  let len = 0;
  while (p + len < limit && text[p + len] === ch) {
    len++;
  }
  if (len < 3) return null;
  const lineEnd = findLineEnd(text, p + len, limit);
  // CommonMark: backtick fence info strings cannot contain backticks (so ```foo``` on one line is inline code)
  if (ch === '`') {
    const info = text.slice(p + len, lineEnd);
    if (info.includes('`')) return null;
  }
  return { char: ch, len, lineEnd };
}

function isFenceCloseLine(text: string, lineStart: number, limit: number, char: '`' | '~', minLen: number): number {
  let p = lineStart;
  let spaces = 0;
  while (p < limit && spaces < 3 && (text[p] === ' ' || text[p] === '\t')) {
    p++;
    spaces++;
  }
  let len = 0;
  while (p + len < limit && text[p + len] === char) {
    len++;
  }
  if (len < minLen) return -1;
  let q = p + len;
  while (q < limit && (text[q] === ' ' || text[q] === '\t' || text[q] === '\r')) {
    q++;
  }
  if (q === limit) return limit;
  if (text[q] === '\n') return q + 1;
  return -1;
}

function consumeFencedBlock(text: string, _fenceStart: number, limit: number, char: '`' | '~', len: number, firstLineEnd: number): number {
  let cursor = firstLineEnd;
  while (cursor < limit) {
    const closeEnd = isFenceCloseLine(text, cursor, limit, char, len);
    if (closeEnd !== -1) return closeEnd;
    cursor = findLineEnd(text, cursor, limit);
  }
  return limit;
}

function findInlineCodeEnd(text: string, start: number, limit: number): number {
  let tickLen = 0;
  while (start + tickLen < limit && text[start + tickLen] === '`') {
    tickLen++;
  }
  let i = start + tickLen;
  while (i < limit) {
    if (text[i] === '`') {
      let run = 0;
      while (i + run < limit && text[i + run] === '`') {
        run++;
      }
      if (run === tickLen) {
        return i + run;
      }
      i += run;
      continue;
    }
    i++;
  }
  return -1;
}

function isBlockquoteLine(text: string, lineStart: number, limit: number): boolean {
  let p = lineStart;
  let spaces = 0;
  while (p < limit && spaces < 3 && (text[p] === ' ' || text[p] === '\t')) {
    p++;
    spaces++;
  }
  return p < limit && text[p] === '>';
}

function containsProtectedArtifactBefore(prefix: string): boolean {
  if (/<cw_(?:read|patch)\b/i.test(prefix)) return true;
  if (/<[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_\u4e00-\u9fff-]+(?:\s[^>]*)?>/.test(prefix)) return true;
  if (/【(?:配置建议|正面提示词|负面提示词|酒馆工具箱资料信息|生成参数|基础提示词)】/.test(prefix)) {
    return true;
  }
  return false;
}

function findEarliestTopLevelClosingMarker(
  raw: string,
  startPos: number,
  markers: readonly string[],
): { start: number; end: number; marker: string } | null {
  const limit = raw.length;
  let pos = startPos;

  while (pos < limit) {
    const atLineStart = pos === startPos || raw[pos - 1] === '\n';
    if (atLineStart) {
      const fence = matchFenceOpen(raw, pos, limit);
      if (fence) {
        pos = consumeFencedBlock(raw, pos, limit, fence.char, fence.len, fence.lineEnd);
        continue;
      }
    }

    if (raw[pos] === '`') {
      const codeEnd = findInlineCodeEnd(raw, pos, limit);
      if (codeEnd !== -1) {
        pos = codeEnd;
        continue;
      }
      let run = 0;
      while (pos + run < limit && raw[pos + run] === '`') run++;
      pos += run;
      continue;
    }

    for (const marker of markers) {
      if (!marker) continue;
      if (raw.length - pos >= marker.length) {
        const slice = raw.slice(pos, pos + marker.length);
        if (slice.toLowerCase() === marker.toLowerCase()) {
          return { start: pos, end: pos + marker.length, marker };
        }
      }
    }
    pos++;
  }

  return null;
}

function findLeadingOpeningReasoning(
  raw: string,
  pos: number,
  hostPrefix: string,
  hostSuffix: string,
): { matched: true; openEnd: number; closeStart: number; closeEnd: number; closed: boolean } | { matched: false } {
  const limit = raw.length;

  // 1. Host reasoning prefix/suffix takes priority when both are configured
  if (hostPrefix && hostSuffix && raw.startsWith(hostPrefix, pos)) {
    const openEnd = pos + hostPrefix.length;
    const closeIdx = raw.indexOf(hostSuffix, openEnd);
    if (closeIdx !== -1) {
      return {
        matched: true,
        openEnd,
        closeStart: closeIdx,
        closeEnd: closeIdx + hostSuffix.length,
        closed: true,
      };
    }
    return {
      matched: true,
      openEnd,
      closeStart: limit,
      closeEnd: limit,
      closed: false,
    };
  }

  // 2. Standard leading reasoning XML tag
  const openRe = /^<(think|thinking|thought|reasoning|reflection|cot)(?:\s[^>]*)?>/i;
  const sub = raw.slice(pos, Math.min(limit, pos + 128));
  const m = openRe.exec(sub);
  if (!m) return { matched: false };

  const tagName = m[1];
  const openEnd = pos + m[0].length;
  const closeRe = new RegExp(`</${tagName}\\s*>`, 'i');
  const tail = raw.slice(openEnd);
  const cm = closeRe.exec(tail);
  if (cm) {
    return {
      matched: true,
      openEnd,
      closeStart: openEnd + cm.index,
      closeEnd: openEnd + cm.index + cm[0].length,
      closed: true,
    };
  }
  return {
    matched: true,
    openEnd,
    closeStart: limit,
    closeEnd: limit,
    closed: false,
  };
}

function findBalancedClosingTag(
  raw: string,
  openEnd: number,
  limit: number,
  tagName: string,
): { closeStart: number; closeEnd: number } | null {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tagRe = new RegExp(`<(\\/)?${escaped}(?:\\s[^>]*)?>`, 'gi');
  const sub = raw.slice(openEnd, limit);
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(sub)) !== null) {
    const full = match[0];
    const isClose = Boolean(match[1]);
    const isSelfClose = !isClose && /\/\s*>$/.test(full);
    if (isSelfClose) continue;
    if (isClose) {
      depth--;
      if (depth === 0) {
        return {
          closeStart: openEnd + match.index,
          closeEnd: openEnd + match.index + full.length,
        };
      }
    } else {
      depth++;
    }
  }
  return null;
}

function unwrapOuterContentContainer(
  raw: string,
  start: number,
  end: number,
  allowedTagsLower: ReadonlySet<string>,
): TextRange {
  let s = skipWsForward(raw, start, end);
  let e = skipWsBackward(raw, s, end);
  if (s >= e) return [start, end];

  // Attempt at most 2 layers of explicit outer wrapper unwrapping (e.g. <response><content>...</content></response>)
  for (let depth = 0; depth < 2; depth++) {
    const headSlice = raw.slice(s, Math.min(e, s + 128));
    const openMatch = /^<([A-Za-z][A-Za-z0-9_-]{0,47})(?:\s[^>]*)?>/.exec(headSlice);

    if (openMatch && !/\/\s*>$/.test(openMatch[0])) {
      const tagName = openMatch[1];
      if (allowedTagsLower.has(tagName.toLowerCase())) {
        const openEnd = s + openMatch[0].length;
        const balanced = findBalancedClosingTag(raw, openEnd, e, tagName);
        if (balanced && balanced.closeEnd === e) {
          // Exact paired outer wrapper spanning entire body
          const innerStart = skipWsForward(raw, openEnd, balanced.closeStart);
          const innerEnd = skipWsBackward(raw, innerStart, balanced.closeStart);
          s = innerStart;
          e = innerEnd;
          continue;
        }
        if (!balanced) {
          // Truncated stream inside an explicit outer container (no closing tag yet)
          const innerStart = skipWsForward(raw, openEnd, e);
          if (innerStart < e) {
            s = innerStart;
            continue;
          }
        }
      }
    }

    // Trailing orphan close tag (e.g. preset prefill opened `<content>` so reply ends with `\n</content>`)
    const tailWindowStart = Math.max(s, e - 80);
    const tailSlice = raw.slice(tailWindowStart, e);
    const tailCloseMatch = /<\/([A-Za-z][A-Za-z0-9_-]{0,47})\s*>$/.exec(tailSlice);
    if (tailCloseMatch) {
      const tagName = tailCloseMatch[1];
      if (allowedTagsLower.has(tagName.toLowerCase())) {
        const closeStart = tailWindowStart + tailCloseMatch.index;
        const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const hasOpenInside = new RegExp(`<${escaped}(?:\\s[^>]*)?>`, 'i').test(raw.slice(s, closeStart));
        if (!hasOpenInside) {
          const innerEnd = skipWsBackward(raw, s, closeStart);
          if (innerEnd > s) {
            e = innerEnd;
            continue;
          }
        }
      }
    }

    break;
  }

  return [s, e];
}

function findProtocolCloseTag(
  raw: string,
  openEnd: number,
  limit: number,
  tagName: 'cw_read' | 'cw_patch',
): { closeStart: number; closeEnd: number } | null {
  const closeToken = `</${tagName}`;
  const closeTokenLower = closeToken.toLowerCase();

  // Pass 1: Respect JSON string literals when payload contains `{` or `[` so a string value
  // mentioning `"</cw_patch>"` does not terminate the block early.
  let i = openEnd;
  let braceDepth = 0;
  let inString = false;
  let escaping = false;

  while (i < limit) {
    const ch = raw[i];
    if (inString) {
      if (escaping) {
        escaping = false;
      } else if (ch === '\\') {
        escaping = true;
      } else if (ch === '"') {
        inString = false;
      } else if (ch === '\n' || ch === '\r') {
        // Unescaped newline ends broken string tracking to avoid swallowing a real close tag
        inString = false;
      }
      i++;
      continue;
    }

    if (ch === '{' || ch === '[') {
      braceDepth++;
      i++;
      continue;
    }
    if (ch === '}' || ch === ']') {
      if (braceDepth > 0) braceDepth--;
      i++;
      continue;
    }
    if (ch === '"' && braceDepth > 0) {
      inString = true;
      i++;
      continue;
    }
    if (ch === '<' && raw.slice(i, i + closeTokenLower.length).toLowerCase() === closeTokenLower) {
      let j = i + closeTokenLower.length;
      while (j < limit && (raw[j] === ' ' || raw[j] === '\t' || raw[j] === '\r' || raw[j] === '\n')) {
        j++;
      }
      if (j < limit && raw[j] === '>') {
        return { closeStart: i, closeEnd: j + 1 };
      }
    }
    i++;
  }

  // Pass 2 fallback for malformed/unclosed JSON quotes inside an otherwise closed tag
  const fallbackRe = new RegExp(`</${tagName}\\s*>`, 'i');
  const m = fallbackRe.exec(raw.slice(openEnd, limit));
  if (m) {
    return {
      closeStart: openEnd + m.index,
      closeEnd: openEnd + m.index + m[0].length,
    };
  }
  return null;
}

function findValidJsonLiteralEnd(raw: string, start: number, limit: number): number {
  const opener = raw[start];
  if (opener !== '{' && opener !== '[') return -1;
  // Cap raw JSON literal probe length so huge non-JSON prose stays O(1)
  const probeLimit = Math.min(limit, start + 32_768);
  let depth = 0;
  let inString = false;
  let escaping = false;

  for (let i = start; i < probeLimit; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaping) {
        escaping = false;
      } else if (ch === '\\') {
        escaping = true;
      } else if (ch === '"') {
        inString = false;
      } else if (ch === '\n' || ch === '\r') {
        return -1;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{' || ch === '[') {
      depth++;
      continue;
    }
    if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) {
        const candidate = raw.slice(start, i + 1);
        try {
          JSON.parse(candidate);
          return i + 1;
        } catch {
          return -1;
        }
      }
      if (depth < 0) return -1;
    }
  }
  return -1;
}

function scanInsideCleanSlice(
  raw: string,
  cleanStart: number,
  cleanEnd: number,
): {
  maskedRanges: TextRange[];
  readBlocks: ScannedProtocolBlock[];
  patchBlocks: ScannedProtocolBlock[];
  unclosedRead: boolean;
  unclosedPatch: boolean;
} {
  const maskedRanges: TextRange[] = [];
  const readBlocks: ScannedProtocolBlock[] = [];
  const patchBlocks: ScannedProtocolBlock[] = [];
  let unclosedRead = false;
  let unclosedPatch = false;

  let pos = cleanStart;
  while (pos < cleanEnd) {
    const atLineStart = pos === cleanStart || raw[pos - 1] === '\n';

    if (atLineStart) {
      const fence = matchFenceOpen(raw, pos, cleanEnd);
      if (fence) {
        const fenceEnd = consumeFencedBlock(raw, pos, cleanEnd, fence.char, fence.len, fence.lineEnd);
        maskedRanges.push([pos, fenceEnd]);
        pos = fenceEnd;
        continue;
      }
      if (isBlockquoteLine(raw, pos, cleanEnd)) {
        const lineEnd = findLineEnd(raw, pos, cleanEnd);
        maskedRanges.push([pos, lineEnd]);
        pos = lineEnd;
        continue;
      }
    }

    const ch = raw[pos];

    if (ch === '`') {
      const codeEnd = findInlineCodeEnd(raw, pos, cleanEnd);
      if (codeEnd !== -1) {
        maskedRanges.push([pos, codeEnd]);
        pos = codeEnd;
        continue;
      }
      let run = 0;
      while (pos + run < cleanEnd && raw[pos + run] === '`') run++;
      pos += run;
      continue;
    }

    if (ch === '<') {
      const probe = raw.slice(pos, Math.min(cleanEnd, pos + 160));
      const protoMatch = /^<(cw_read|cw_patch)(?:\s[^>]*)?>/i.exec(probe);
      if (protoMatch && !/\/\s*>$/.test(protoMatch[0])) {
        const tag = protoMatch[1].toLowerCase() as 'cw_read' | 'cw_patch';
        const openEnd = pos + protoMatch[0].length;
        const closed = findProtocolCloseTag(raw, openEnd, cleanEnd, tag);
        if (closed) {
          const block: ScannedProtocolBlock = {
            tag,
            rawStart: pos,
            rawEnd: closed.closeEnd,
            innerStart: openEnd,
            innerEnd: closed.closeStart,
            body: raw.slice(openEnd, closed.closeStart),
          };
          if (tag === 'cw_read') {
            readBlocks.push(block);
          } else {
            patchBlocks.push(block);
          }
          pos = closed.closeEnd;
          continue;
        }
        if (tag === 'cw_read') {
          unclosedRead = true;
        } else {
          unclosedPatch = true;
        }
        pos = openEnd;
        continue;
      }

      // Paired non-protocol XML/business tag (e.g. <Item_Sword>...</Item_Sword>, <example>...</example>, <think>...</think>)
      const otherTagMatch = /^<([A-Za-z][A-Za-z0-9_:\u4e00-\u9fff-]*)(?:\s[^>]*)?>/.exec(probe);
      if (otherTagMatch && !/\/\s*>$/.test(otherTagMatch[0])) {
        const tagName = otherTagMatch[1];
        const lower = tagName.toLowerCase();
        if (lower !== 'cw_read' && lower !== 'cw_patch' && !VOID_HTML_TAGS.has(lower)) {
          const openEnd = pos + otherTagMatch[0].length;
          const closed = findBalancedClosingTag(raw, openEnd, cleanEnd, tagName);
          if (closed) {
            maskedRanges.push([pos, closed.closeEnd]);
            pos = closed.closeEnd;
            continue;
          }
          pos = openEnd;
          continue;
        }
      }
    }

    if (ch === '{' || ch === '[') {
      const jsonEnd = findValidJsonLiteralEnd(raw, pos, cleanEnd);
      if (jsonEnd !== -1) {
        maskedRanges.push([pos, jsonEnd]);
        pos = jsonEnd;
        continue;
      }
    }

    pos++;
  }

  return { maskedRanges, readBlocks, patchBlocks, unclosedRead, unclosedPatch };
}

/**
 * Computes the read-only raw-coordinate envelope view for an assistant message without mutating raw text.
 */
export function normalizeResponseEnvelope(
  rawContent: string,
  options: ResponseEnvelopeOptions = {},
): ResponseEnvelopeResult {
  const raw = typeof rawContent === 'string' ? rawContent : '';
  const limit = raw.length;
  if (limit === 0) {
    return {
      rawContent: raw,
      cleanSliceRange: [0, 0],
      maskedRanges: [],
      cleanBody: '',
      inUnclosedLeadingReasoning: false,
    };
  }

  const hostPrefix = typeof options.hostReasoningPrefix === 'string' ? options.hostReasoningPrefix.trim() : '';
  const hostSuffix = typeof options.hostReasoningSuffix === 'string' ? options.hostReasoningSuffix.trim() : '';

  const reasoningParts: string[] = [];
  let cursor = skipWsForward(raw, 0, limit);
  let inUnclosedLeadingReasoning = false;
  let consumedExplicitReasoning = false;

  // 1. Explicit leading reasoning blocks (host prefix/suffix or standard reasoning tags)
  while (cursor < limit) {
    const lead = findLeadingOpeningReasoning(raw, cursor, hostPrefix, hostSuffix);
    if (!lead.matched) break;
    consumedExplicitReasoning = true;
    const chunk = raw.slice(lead.openEnd, lead.closeStart).trim();
    if (chunk) reasoningParts.push(chunk);
    if (!lead.closed) {
      inUnclosedLeadingReasoning = true;
      cursor = limit;
      break;
    }
    cursor = skipWsForward(raw, lead.closeEnd, limit);
  }

  // 2. Orphan leading closing reasoning tag (e.g. preset prefill `<think>` -> reply starts with thought + `</think>`)
  if (!consumedExplicitReasoning && cursor < limit) {
    const closeMarkers: string[] = [];
    if (hostSuffix) closeMarkers.push(hostSuffix);
    for (const tag of STANDARD_REASONING_TAGS) {
      const closeTag = `</${tag}>`;
      if (!closeMarkers.some((m) => m.toLowerCase() === closeTag)) {
        closeMarkers.push(closeTag);
      }
    }

    const hit = findEarliestTopLevelClosingMarker(raw, cursor, closeMarkers);
    if (hit) {
      const beforeClose = raw.slice(cursor, hit.start);
      const afterClose = raw.slice(hit.end);
      const followedByLineOrTag = /^[ \t]*(?:\r?\n|<[A-Za-z])/.test(afterClose);
      const markerAtOwnLine = hit.start === cursor || /(?:^|\n)[ \t]*$/.test(beforeClose);
      const looksLikeReasoningTail =
        markerAtOwnLine ||
        beforeClose.includes('\n') ||
        /[。！？.!?：:]\s*$/.test(beforeClose) ||
        /(?:thinking|thought|reasoning|analysis|步骤|分析|思考)/i.test(beforeClose);
      // Strict safety gate (§3.1 item 1): never swallow formal body, mid-sentence literal mentions, or artifacts
      if (
        followedByLineOrTag &&
        looksLikeReasoningTail &&
        !containsProtectedArtifactBefore(beforeClose) &&
        afterClose.trim().length > 0
      ) {
        const thought = beforeClose.trim();
        if (thought) reasoningParts.push(thought);
        cursor = skipWsForward(raw, hit.end, limit);
      }
    }
  }

  const inlineReasoning = reasoningParts.length > 0 ? reasoningParts.join('\n\n') : undefined;

  if (inUnclosedLeadingReasoning) {
    return {
      rawContent: raw,
      cleanSliceRange: [limit, limit],
      maskedRanges: [[0, limit]],
      inlineReasoning,
      cleanBody: '',
      inUnclosedLeadingReasoning: true,
    };
  }

  // If no reasoning was stripped, preserve original leading offset from 0 when no outer wrapper is stripped
  const bodyStart = inlineReasoning ? cursor : 0;

  // 3. Controlled outer content wrapper unwrapping
  const allowedOuterTags = new Set<string>(DEFAULT_OUTER_CONTENT_TAGS);
  for (const customTag of sanitizeOuterContentTags(options.outerContentTags)) {
    allowedOuterTags.add(customTag.toLowerCase());
  }

  const [unwrappedStart, unwrappedEnd] = unwrapOuterContentContainer(raw, bodyStart, limit, allowedOuterTags);
  const wasUnwrapped = unwrappedStart !== skipWsForward(raw, bodyStart, limit) || unwrappedEnd !== skipWsBackward(raw, bodyStart, limit);
  const cleanStart = wasUnwrapped ? unwrappedStart : bodyStart;
  const cleanEnd = wasUnwrapped ? unwrappedEnd : limit;

  const { maskedRanges: innerMasked } = scanInsideCleanSlice(raw, cleanStart, cleanEnd);
  const maskedRanges: TextRange[] = [];
  if (cleanStart > 0) maskedRanges.push([0, cleanStart]);
  maskedRanges.push(...innerMasked);
  if (cleanEnd < limit) maskedRanges.push([cleanEnd, limit]);

  return {
    rawContent: raw,
    cleanSliceRange: [cleanStart, cleanEnd],
    maskedRanges,
    inlineReasoning,
    cleanBody: raw.slice(cleanStart, cleanEnd),
    inUnclosedLeadingReasoning: false,
  };
}

/**
 * Scans ONLY top-level executable `<cw_read>` and `<cw_patch>` blocks in rawContent coordinates.
 */
export function scanExecutableProtocolBlocks(
  rawContent: string,
  options: ResponseEnvelopeOptions = {},
): ScanProtocolBlocksResult {
  const envelope = normalizeResponseEnvelope(rawContent, options);
  if (envelope.inUnclosedLeadingReasoning) {
    return {
      envelope,
      readBlocks: [],
      patchBlocks: [],
      unclosedRead: false,
      unclosedPatch: false,
    };
  }

  const [cleanStart, cleanEnd] = envelope.cleanSliceRange;
  const scanned = scanInsideCleanSlice(envelope.rawContent, cleanStart, cleanEnd);
  return {
    envelope,
    readBlocks: scanned.readBlocks,
    patchBlocks: scanned.patchBlocks,
    unclosedRead: scanned.unclosedRead,
    unclosedPatch: scanned.unclosedPatch,
  };
}
