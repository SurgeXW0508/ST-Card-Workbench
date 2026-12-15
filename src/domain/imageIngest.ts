import type { EphemeralTurnImage, ImageAttachmentMeta } from '@/types';
import { generateSafeId } from './fingerprint';

export const MAX_IMAGES_PER_TURN = 4;
export const MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MiB
export const MAX_IMAGE_PIXELS = 40_000_000; // 40 MP decompression-bomb guard
export const MAX_IMAGE_DIMENSION = 16_384;
export const MAX_LONG_EDGE_PX = 1536;
export const MAX_ENCODED_IMAGE_BYTES = Math.floor(1.5 * 1024 * 1024); // 1.5 MiB
export const MAX_CONCURRENT_TRANSCODES = 2;
export const IMAGE_ONLY_PLACEHOLDER_TEXT = '请查看我附加的图片。';

const HEADER_PEEK_BYTES = 65_536;
const ALLOWED_ENCODED_MIMES = new Set(['image/webp', 'image/jpeg']);

export type SupportedHeaderFormat = 'png' | 'jpeg' | 'webp' | 'gif';

export interface ParsedImageHeader {
  format: SupportedHeaderFormat;
  width: number;
  height: number;
}

export interface ImageTranscodeResult {
  dataUrl: string;
  mimeType: string;
  width: number;
  height: number;
  bytes: number;
}

export type ImageTranscodeAdapter = (params: {
  file: Blob;
  targetWidth: number;
  targetHeight: number;
  signal?: AbortSignal;
}) => Promise<ImageTranscodeResult>;

export interface IngestImageFilesOptions {
  existingCount?: number;
  signal?: AbortSignal;
  transcodeAdapter?: ImageTranscodeAdapter;
}

export interface IngestImageFilesResult {
  images: EphemeralTurnImage[];
  errors: string[];
  aborted: boolean;
}

function createAbortError(): Error {
  const err = new Error('图片处理已中止');
  err.name = 'AbortError';
  return err;
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) >>> 0) +
    ((bytes[offset + 1] ?? 0) << 16) +
    ((bytes[offset + 2] ?? 0) << 8) +
    (bytes[offset + 3] ?? 0)
  );
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] ?? 0) |
    ((bytes[offset + 1] ?? 0) << 8) |
    ((bytes[offset + 2] ?? 0) << 16)
  );
}

function asciiAt(bytes: Uint8Array, offset: number, len: number): string {
  let out = '';
  for (let i = 0; i < len && offset + i < bytes.length; i++) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

/**
 * Header-first raster dimension parser executed BEFORE decoding any pixel buffer (§5.1).
 * Supports PNG (IHDR), GIF (LSD), WebP (VP8X / VP8L / VP8), and JPEG (SOF0..SOF15).
 */
export function parseImageDimensionsFromHeader(bytes: Uint8Array): ParsedImageHeader | null {
  if (!bytes || bytes.length < 10) return null;

  // 1. PNG: 89 50 4E 47 0D 0A 1A 0A + IHDR at offset 12
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a &&
    asciiAt(bytes, 12, 4) === 'IHDR'
  ) {
    const width = readUint32BE(bytes, 16);
    const height = readUint32BE(bytes, 20);
    if (width > 0 && height > 0) {
      return { format: 'png', width, height };
    }
    return null;
  }

  // 2. GIF: GIF87a / GIF89a
  if (bytes.length >= 10 && (asciiAt(bytes, 0, 6) === 'GIF87a' || asciiAt(bytes, 0, 6) === 'GIF89a')) {
    const width = readUint16LE(bytes, 6);
    const height = readUint16LE(bytes, 8);
    if (width > 0 && height > 0) {
      return { format: 'gif', width, height };
    }
    return null;
  }

  // 3. WebP: RIFF....WEBP
  if (bytes.length >= 30 && asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'WEBP') {
    const chunkTag = asciiAt(bytes, 12, 4);
    if (chunkTag === 'VP8X' && bytes.length >= 30) {
      const width = readUint24LE(bytes, 24) + 1;
      const height = readUint24LE(bytes, 27) + 1;
      if (width > 0 && height > 0) return { format: 'webp', width, height };
    } else if (chunkTag === 'VP8L' && bytes.length >= 25 && bytes[20] === 0x2f) {
      const b1 = bytes[21];
      const b2 = bytes[22];
      const b3 = bytes[23];
      const b4 = bytes[24];
      const width = 1 + (((b2 & 0x3f) << 8) | b1);
      const height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
      if (width > 0 && height > 0) return { format: 'webp', width, height };
    } else if (
      chunkTag === 'VP8 ' &&
      bytes.length >= 30 &&
      bytes[23] === 0x9d &&
      bytes[24] === 0x01 &&
      bytes[25] === 0x2a
    ) {
      const width = readUint16LE(bytes, 26) & 0x3fff;
      const height = readUint16LE(bytes, 28) & 0x3fff;
      if (width > 0 && height > 0) return { format: 'webp', width, height };
    }
    return null;
  }

  // 4. JPEG: FF D8 ... SOF marker
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 3 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      while (offset < bytes.length && bytes[offset] === 0xff) {
        offset++;
      }
      if (offset >= bytes.length) break;
      const marker = bytes[offset];
      offset++;

      // Standalone markers without length field
      if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
        if (marker === 0xd9) break; // EOI
        continue;
      }
      if (marker === 0xda) {
        // Start of Scan — no SOF beyond here
        break;
      }
      if (offset + 1 >= bytes.length) break;
      const segmentLen = readUint16BE(bytes, offset);
      if (segmentLen < 2) break;

      const isSofMarker =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);

      if (isSofMarker && offset + 6 < bytes.length) {
        const height = readUint16BE(bytes, offset + 3);
        const width = readUint16BE(bytes, offset + 5);
        if (width > 0 && height > 0) {
          return { format: 'jpeg', width, height };
        }
        return null;
      }

      offset += segmentLen;
    }
    return null;
  }

  return null;
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxLongEdge = MAX_LONG_EDGE_PX,
): { width: number; height: number } {
  const longEdge = Math.max(width, height);
  if (longEdge <= maxLongEdge) {
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  }
  const scale = maxLongEdge / longEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Deterministic vision tile token estimator (512px tile grid + base framing tokens).
 */
export function estimateImageTokens(width: number, height: number): number {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const tiles = Math.ceil(safeW / 512) * Math.ceil(safeH / 512);
  return Math.max(85, tiles * 170 + 85);
}

export function parseDataUrlInfo(dataUrl: string): { mimeType: string; bytes: number } | null {
  const match = dataUrl.match(/^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const b64 = match[2];
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  const bytes = Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
  return { mimeType, bytes };
}

async function readFileHeaderBytes(file: Blob): Promise<Uint8Array> {
  const slice = file.slice(0, Math.min(file.size, HEADER_PEEK_BYTES));
  if (typeof slice.arrayBuffer === 'function') {
    return new Uint8Array(await slice.arrayBuffer());
  }
  if (typeof FileReader !== 'undefined') {
    const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          resolve(reader.result);
        } else {
          reject(new Error('无法读取图片文件头字节'));
        }
      };
      reader.onerror = () => reject(reader.error ?? new Error('读取图片文件头失败'));
      reader.readAsArrayBuffer(slice);
    });
    return new Uint8Array(buf);
  }
  const buf = await new Response(slice).arrayBuffer();
  return new Uint8Array(buf);
}

async function defaultCanvasTranscode(params: {
  file: Blob;
  targetWidth: number;
  targetHeight: number;
  signal?: AbortSignal;
}): Promise<ImageTranscodeResult> {
  const { file, signal } = params;
  if (signal?.aborted) throw createAbortError();

  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('当前运行环境缺少浏览器 Canvas/URL 能力，无法转码图片。');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      if (signal?.aborted) {
        reject(createAbortError());
        return;
      }
      const el = new Image();
      const onAbort = () => {
        el.onload = null;
        el.onerror = null;
        el.src = '';
        reject(createAbortError());
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      el.onload = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve(el);
      };
      el.onerror = () => {
        signal?.removeEventListener('abort', onAbort);
        reject(new Error('图片解码失败，文件可能已损坏或不受浏览器支持。'));
      };
      el.src = objectUrl;
    });

    if (signal?.aborted) throw createAbortError();

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('无法创建 2D Canvas 绘图上下文。');
    }

    const qualitySteps = [0.86, 0.74, 0.62, 0.5, 0.38];
    const scalePasses = [1, 0.75, 0.55];

    for (const scaleFactor of scalePasses) {
      if (signal?.aborted) throw createAbortError();
      const w = Math.max(1, Math.round(params.targetWidth * scaleFactor));
      const h = Math.max(1, Math.round(params.targetHeight * scaleFactor));
      canvas.width = w;
      canvas.height = h;
      // Fill solid neutral background so JPEG fallback has clean pixels and all PNG metadata chunks are stripped
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      for (const mime of ['image/webp', 'image/jpeg'] as const) {
        for (const q of qualitySteps) {
          if (signal?.aborted) throw createAbortError();
          const dataUrl = canvas.toDataURL(mime, q);
          const info = parseDataUrlInfo(dataUrl);
          if (!info || info.mimeType !== mime) {
            // Browser fell back to PNG for unsupported WebP encoder; switch directly to JPEG
            break;
          }
          if (info.bytes <= MAX_ENCODED_IMAGE_BYTES) {
            return {
              dataUrl,
              mimeType: info.mimeType,
              width: w,
              height: h,
              bytes: info.bytes,
            };
          }
        }
      }
    }

    throw new Error(
      `图片压缩后仍超过单张体积上限（${(MAX_ENCODED_IMAGE_BYTES / (1024 * 1024)).toFixed(1)} MiB），请裁剪或降低分辨率后重试。`,
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function ingestSingleImageFile(
  file: File,
  options: { signal?: AbortSignal; transcodeAdapter?: ImageTranscodeAdapter } = {},
): Promise<EphemeralTurnImage> {
  const { signal, transcodeAdapter = defaultCanvasTranscode } = options;
  if (signal?.aborted) throw createAbortError();

  const fileName = file.name?.trim() || 'image';

  // 1. Pre-read raw byte cap
  if (file.size <= 0) {
    throw new Error(`图片「${fileName}」内容为空。`);
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error(
      `图片「${fileName}」原始体积过大（${(file.size / (1024 * 1024)).toFixed(1)} MiB），单张上限 ${(MAX_RAW_IMAGE_BYTES / (1024 * 1024)).toFixed(0)} MiB。`,
    );
  }

  // 2. Header-first binary dimension verification BEFORE allocating any decoded pixel buffer
  const headerBytes = await readFileHeaderBytes(file);
  if (signal?.aborted) throw createAbortError();

  const header = parseImageDimensionsFromHeader(headerBytes);
  if (!header) {
    throw new Error(
      `图片「${fileName}」不是受支持的 PNG / JPEG / WebP / GIF 格式或文件头损坏，已拒绝解码。`,
    );
  }

  if (header.width > MAX_IMAGE_DIMENSION || header.height > MAX_IMAGE_DIMENSION) {
    throw new Error(
      `图片「${fileName}」单边尺寸过大（${header.width}×${header.height}，单边上限 ${MAX_IMAGE_DIMENSION}px），已在解码前拦截。`,
    );
  }

  const totalPixels = header.width * header.height;
  if (totalPixels > MAX_IMAGE_PIXELS) {
    throw new Error(
      `图片「${fileName}」像素总量过大（${header.width}×${header.height} = ${(totalPixels / 1_000_000).toFixed(1)}MP，上限 ${(MAX_IMAGE_PIXELS / 1_000_000).toFixed(0)}MP），已在解码前拦截以防内存溢出。`,
    );
  }

  // 3. Proportional resize + Canvas re-encode (strips PNG chunks/metadata)
  const scaled = computeScaledDimensions(header.width, header.height, MAX_LONG_EDGE_PX);
  const encoded = await transcodeAdapter({
    file,
    targetWidth: scaled.width,
    targetHeight: scaled.height,
    signal,
  });
  if (signal?.aborted) throw createAbortError();

  // 4. Post-encode format & byte cap verification
  const parsedUrl = parseDataUrlInfo(encoded.dataUrl);
  if (!parsedUrl || !ALLOWED_ENCODED_MIMES.has(parsedUrl.mimeType)) {
    throw new Error(
      `图片「${fileName}」转码输出格式不受支持（${parsedUrl?.mimeType ?? encoded.mimeType}），仅允许 WebP 或 JPEG。`,
    );
  }
  const actualBytes = parsedUrl.bytes;
  if (actualBytes <= 0 || actualBytes > MAX_ENCODED_IMAGE_BYTES) {
    throw new Error(
      `图片「${fileName}」转码后体积超出单张上限（${(actualBytes / (1024 * 1024)).toFixed(2)} MiB > ${(MAX_ENCODED_IMAGE_BYTES / (1024 * 1024)).toFixed(1)} MiB）。`,
    );
  }

  const meta: ImageAttachmentMeta = {
    id: generateSafeId('img'),
    fileName,
    mimeType: parsedUrl.mimeType,
    width: encoded.width,
    height: encoded.height,
    bytes: actualBytes,
    estimatedTokens: estimateImageTokens(encoded.width, encoded.height),
  };

  return {
    meta,
    dataUrl: encoded.dataUrl,
  };
}

/**
 * Bounded-concurrency (<= 2) batch image ingestion for file pickers, clipboard paste, and drag-drop.
 */
export async function ingestImageFiles(
  files: readonly File[] | FileList,
  options: IngestImageFilesOptions = {},
): Promise<IngestImageFilesResult> {
  const { existingCount = 0, signal, transcodeAdapter } = options;
  const list = Array.from(files);
  const remainingSlots = Math.max(0, MAX_IMAGES_PER_TURN - existingCount);
  const errors: string[] = [];

  if (list.length === 0) {
    return { images: [], errors: [], aborted: Boolean(signal?.aborted) };
  }

  if (remainingSlots <= 0) {
    return {
      images: [],
      errors: [`每轮最多附加 ${MAX_IMAGES_PER_TURN} 张图片，请先移除已有图片后再添加。`],
      aborted: false,
    };
  }

  const acceptedInput = list.slice(0, remainingSlots);
  if (list.length > remainingSlots) {
    errors.push(
      `每轮最多附加 ${MAX_IMAGES_PER_TURN} 张图片，已跳过超出上限的 ${list.length - remainingSlots} 张图片。`,
    );
  }

  const results: Array<EphemeralTurnImage | null> = new Array(acceptedInput.length).fill(null);
  let nextIdx = 0;
  let aborted = Boolean(signal?.aborted);

  const worker = async (): Promise<void> => {
    while (true) {
      if (signal?.aborted) {
        aborted = true;
        return;
      }
      const idx = nextIdx++;
      if (idx >= acceptedInput.length) return;
      const file = acceptedInput[idx];
      try {
        results[idx] = await ingestSingleImageFile(file, { signal, transcodeAdapter });
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) {
          aborted = true;
          return;
        }
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const concurrency = Math.min(MAX_CONCURRENT_TRANSCODES, acceptedInput.length);
  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  if (signal?.aborted) {
    return { images: [], errors: [], aborted: true };
  }

  return {
    images: results.filter((item): item is EphemeralTurnImage => item !== null),
    errors,
    aborted,
  };
}
