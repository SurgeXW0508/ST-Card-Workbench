import type { ReferenceDocAttachment, ReferenceDocFileType } from '@/types';
import { generateSafeId } from './fingerprint';

export interface DecodedTextResult {
  text: string;
  encoding: string;
}

const SUPPORTED_EXT_MAP: Record<string, ReferenceDocFileType> = {
  txt: 'txt',
  md: 'md',
  markdown: 'md',
  csv: 'csv',
  docx: 'docx',
};

export function detectReferenceDocType(fileName: string): ReferenceDocFileType | null {
  const match = fileName.trim().toLowerCase().match(/\.([a-z0-9]+)$/);
  if (!match) return null;
  return SUPPORTED_EXT_MAP[match[1]] ?? null;
}

/**
 * Zero-dependency heuristic text decoder (§3.1 item 5):
 * 1. Honors UTF-8 / UTF-16LE / UTF-16BE BOM when present.
 * 2. Attempts strict `TextDecoder('utf-8', { fatal: true })`.
 * 3. Falls back to native `gb18030` (superset of GBK/GB2312) to eliminate garbled Chinese TXT files.
 */
export function decodeTextBuffer(input: ArrayBuffer | Uint8Array): DecodedTextResult {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength === 0) {
    return { text: '', encoding: 'utf-8' };
  }

  // 1. BOM checks
  if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const text = new TextDecoder('utf-8').decode(bytes.subarray(3)).replace(/\r\n?/g, '\n');
    return { text, encoding: 'utf-8-bom' };
  }
  if (bytes.byteLength >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const text = new TextDecoder('utf-16le').decode(bytes.subarray(2)).replace(/\r\n?/g, '\n');
    return { text, encoding: 'utf-16le' };
  }
  if (bytes.byteLength >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const text = new TextDecoder('utf-16be').decode(bytes.subarray(2)).replace(/\r\n?/g, '\n');
    return { text, encoding: 'utf-16be' };
  }

  // 2. Strict UTF-8 check
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n');
    return { text, encoding: 'utf-8' };
  } catch {
    // Fall through to GB18030 heuristic fallback
  }

  // 3. GB18030 fallback (covers GBK / GB2312 / GB18030 Chinese TXT files)
  try {
    const text = new TextDecoder('gb18030', { fatal: false }).decode(bytes).replace(/\r\n?/g, '\n');
    return { text, encoding: 'gb18030' };
  } catch {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/\r\n?/g, '\n');
    return { text, encoding: 'utf-8-lossy' };
  }
}

export const MAX_REFERENCE_DOC_BYTES = 20 * 1024 * 1024;

export interface FileLikeInput {
  name: string;
  size?: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

/**
 * Ingests a local `.txt / .md / .csv / .docx` reference document into a structured
 * `ReferenceDocAttachment` ready to attach to a chat message.
 * `.docx` parsing is dynamically imported on demand (`docxParser.chunk.js`).
 */
export async function ingestReferenceDocument(
  file: FileLikeInput,
  options: { maxBytes?: number } = {},
): Promise<ReferenceDocAttachment> {
  const fileType = detectReferenceDocType(file.name);
  if (!fileType) {
    throw new Error(`不支持的文件类型「${file.name}」，仅支持 .txt / .md / .csv / .docx`);
  }

  const maxBytes = options.maxBytes ?? MAX_REFERENCE_DOC_BYTES;
  if (typeof file.size === 'number' && file.size > maxBytes) {
    throw new Error(
      `参考文档「${file.name}」体积超过上限（最大 ${Math.round(maxBytes / (1024 * 1024))} MB），请拆分后导入`,
    );
  }

  const buffer = await file.arrayBuffer();
  if (buffer.byteLength > maxBytes) {
    throw new Error(
      `参考文档「${file.name}」体积超过上限（最大 ${Math.round(maxBytes / (1024 * 1024))} MB），请拆分后导入`,
    );
  }
  let content = '';
  let encoding = 'utf-8';

  if (fileType === 'docx') {
    const { extractPlainTextFromDocx } = await import('./docxParser');
    content = await extractPlainTextFromDocx(buffer);
    encoding = 'docx-xml';
  } else {
    const decoded = decodeTextBuffer(buffer);
    content = decoded.text;
    encoding = decoded.encoding;
  }

  return {
    id: generateSafeId('doc'),
    fileName: file.name,
    fileType,
    encoding,
    charCount: content.length,
    content,
    collapsed: false,
  };
}
