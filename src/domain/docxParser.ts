/**
 * Zero-dependency `.docx` plain-text extractor (Phase 5A §3.1 item 5).
 * Loaded lazily via dynamic `import('./docxParser')` only when a user drops/attaches a `.docx` file.
 *
 * Implements:
 * 1. Native `DataView` ZIP End-of-Central-Directory (EOCD) & Central Directory parsing.
 * 2. Native `DecompressionStream('deflate-raw')` (and STORED method 0) extraction of `word/document.xml`.
 * 3. Paragraph-preserving XML text extraction (`<w:p>`, `<w:t>`, `<w:tab/>`, `<w:br/>`, XML entities).
 */

const EOCD_SIGNATURE = 0x06054b50;
const CD_HEADER_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;

interface ZipEntryRecord {
  fileName: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function findEocdOffset(view: DataView, byteLength: number): number {
  const minOffset = Math.max(0, byteLength - 65557);
  for (let pos = byteLength - 22; pos >= minOffset; pos--) {
    if (view.getUint32(pos, true) === EOCD_SIGNATURE) {
      const commentLen = view.getUint16(pos + 20, true);
      if (pos + 22 + commentLen <= byteLength) {
        return pos;
      }
    }
  }
  return -1;
}

function parseZipCentralDirectory(bytes: Uint8Array): ZipEntryRecord[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 22) {
    throw new Error('文件过小，不是有效的 .docx (ZIP) 压缩包');
  }

  const eocdOffset = findEocdOffset(view, bytes.byteLength);
  if (eocdOffset < 0) {
    throw new Error('未找到 ZIP 中央目录结束标记（EOCD），文件可能已损坏或非标准 .docx');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (cdOffset + cdSize > bytes.byteLength) {
    throw new Error('ZIP 中央目录偏移越界，无法解析该 .docx 文件');
  }

  const decoder = new TextDecoder('utf-8');
  const entries: ZipEntryRecord[] = [];
  let ptr = cdOffset;

  for (let i = 0; i < totalEntries && ptr + 46 <= cdOffset + cdSize; i++) {
    const sig = view.getUint32(ptr, true);
    if (sig !== CD_HEADER_SIGNATURE) {
      throw new Error('ZIP 中央目录条目签名无效');
    }

    const compressionMethod = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const uncompressedSize = view.getUint32(ptr + 24, true);
    const fileNameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const nameStart = ptr + 46;
    const nameEnd = nameStart + fileNameLen;
    if (nameEnd > bytes.byteLength) {
      throw new Error('ZIP 条目文件名长度越界');
    }

    const fileName = decoder.decode(bytes.subarray(nameStart, nameEnd));
    entries.push({
      fileName,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    ptr = nameEnd + extraLen + commentLen;
  }

  return entries;
}

async function inflateDeflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器环境不支持原生 DecompressionStream，无法解压 .docx 文件');
  }

  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const writePromise = writer
    .write(new Uint8Array(compressed))
    .then(() => writer.close());

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLen = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        totalLen += value.byteLength;
      }
    }
    await writePromise;
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function extractZipEntryBytes(
  bytes: Uint8Array,
  entry: ZipEntryRecord,
): Promise<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const offset = entry.localHeaderOffset;
  if (offset + 30 > bytes.byteLength) {
    throw new Error('ZIP 本地文件头偏移越界');
  }
  if (view.getUint32(offset, true) !== LOCAL_HEADER_SIGNATURE) {
    throw new Error('ZIP 本地文件头签名无效');
  }

  const localNameLen = view.getUint16(offset + 26, true);
  const localExtraLen = view.getUint16(offset + 28, true);
  const dataStart = offset + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + entry.compressedSize;

  if (dataEnd > bytes.byteLength) {
    throw new Error('ZIP 压缩数据长度越界');
  }

  const slice = bytes.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    return slice;
  }
  if (entry.compressionMethod === 8) {
    return inflateDeflateRaw(slice);
  }
  throw new Error(`不支持的 ZIP 压缩算法（method=${entry.compressionMethod}）`);
}

function decodeXmlEntities(raw: string): string {
  return raw.replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,
    (match, entity: string) => {
      switch (entity) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        default: {
          if (entity.startsWith('#x') || entity.startsWith('#X')) {
            const cp = Number.parseInt(entity.slice(2), 16);
            return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
          }
          if (entity.startsWith('#')) {
            const cp = Number.parseInt(entity.slice(1), 10);
            return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
          }
          return match;
        }
      }
    },
  );
}

/**
 * Extracts clean paragraph text from OOXML `word/document.xml`.
 */
export function extractTextFromWordDocumentXml(xml: string): string {
  // Split by closing paragraph tags to preserve Word paragraph boundaries reliably
  const rawParagraphs = xml.split(/<\/w:p>/i);
  const paragraphs: string[] = [];

  for (const para of rawParagraphs) {
    // Only inspect content inside a `<w:p ...>` block
    const startIdx = para.search(/<w:p(?:\s|>)/i);
    if (startIdx < 0) continue;
    const body = para.slice(startIdx);

    // Strip `<w:instrText>...</w:instrText>` and `<w:delText>...</w:delText>` so field codes / deleted revisions don't pollute
    const cleaned = body
      .replace(/<w:instrText\b[^>]*>[\s\S]*?<\/w:instrText>/gi, '')
      .replace(/<w:delText\b[^>]*>[\s\S]*?<\/w:delText>/gi, '');

    const tokenRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:(?:br|cr)\b[^>]*\/>/gi;
    let match: RegExpExecArray | null;
    const parts: string[] = [];
    while ((match = tokenRe.exec(cleaned)) !== null) {
      if (match[1] !== undefined) {
        parts.push(decodeXmlEntities(match[1]));
      } else if (/^<w:tab/i.test(match[0])) {
        parts.push('\t');
      } else {
        parts.push('\n');
      }
    }

    const line = parts.join('').replace(/\r\n?/g, '\n');
    paragraphs.push(line);
  }

  return paragraphs
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Parses a `.docx` ArrayBuffer/Uint8Array into clean UTF-8 plain text with zero external dependencies.
 */
export async function extractPlainTextFromDocx(
  input: ArrayBuffer | Uint8Array,
): Promise<string> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const entries = parseZipCentralDirectory(bytes);
  const docEntry = entries.find((e) => e.fileName.toLowerCase() === 'word/document.xml');
  if (!docEntry) {
    throw new Error('该 .docx 文件中未找到 word/document.xml 正文节点');
  }

  const xmlBytes = await extractZipEntryBytes(bytes, docEntry);
  const xmlText = new TextDecoder('utf-8').decode(xmlBytes);
  return extractTextFromWordDocumentXml(xmlText);
}
