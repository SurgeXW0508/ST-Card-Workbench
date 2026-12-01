import type { StorageMode } from '@/types';

export const CONFIG_FILE_NAME = 'st_cw_config_v1.json';
export const THREADS_INDEX_FILE_NAME = 'st_cw_threads_index_v1.json';
export const THREAD_FILE_PREFIX = 'st_cw_thread_';
export const SNAPSHOTS_MANIFEST_FILE_NAME = 'st_cw_snapshots_manifest_v1.json';
export const SNAPSHOT_INDEX_PREFIX = 'st_cw_snap_idx_';
export const SNAPSHOT_DOC_PREFIX = 'st_cw_snap_';
export const DATA_MAID_ATTACHMENT_KEY = '__st_card_workbench__';

const ASCII_FILENAME_REGEX = /^[a-zA-Z0-9_\-.]+$/;
const RESERVED_WINDOWS_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

export interface WorkbenchStorageProvider {
  readonly mode: StorageMode;
  loadJson<T>(fileName: string): Promise<T | null>;
  saveJson<T>(fileName: string, data: T): Promise<void>;
  deleteFile(fileName: string): Promise<void>;
  listTrackedFiles(): Promise<string[]>;
  /** Server-files only: merges missing known workbench filenames into Data Maid pointers */
  reconcileDataMaidPointers?: (expectedFileNames: readonly string[]) => void;
  dispose?: () => void;
}

/**
 * Matches SillyTavern `validateAssetFileName` constraints strictly:
 * ASCII `[a-zA-Z0-9_.-]`, no leading dot, no path traversal, no reserved names,
 * and restricted to `.json` documents for workbench storage.
 */
export function isValidStorageFileName(fileName: string): boolean {
  if (!fileName || fileName.length > 200) return false;
  if (!ASCII_FILENAME_REGEX.test(fileName)) return false;
  if (fileName.startsWith('.') || fileName.endsWith('.')) return false;
  if (fileName.includes('..')) return false;
  if (!fileName.toLowerCase().endsWith('.json')) return false;

  const stem = fileName.slice(0, fileName.indexOf('.')).toUpperCase();
  if (RESERVED_WINDOWS_NAMES.has(stem)) return false;

  return true;
}

export function assertValidStorageFileName(fileName: string): void {
  if (!isValidStorageFileName(fileName)) {
    throw new Error(`Invalid workbench storage filename: "${fileName}"`);
  }
}

/**
 * Converts arbitrary input into an ASCII `[a-zA-Z0-9_-]` segment safe for thread IDs.
 */
export function sanitizeStorageSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || 'default';
}

export function getThreadFileName(threadId: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(threadId) || threadId.length > 64) {
    throw new Error(`Invalid thread ID for storage filename: "${threadId}"`);
  }
  const fileName = `${THREAD_FILE_PREFIX}${threadId}.json`;
  assertValidStorageFileName(fileName);
  return fileName;
}

export function getSnapshotIndexFileName(cardKey: string): string {
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(cardKey)) {
    throw new Error(`Invalid snapshot cardKey: "${cardKey}"`);
  }
  const fileName = `${SNAPSHOT_INDEX_PREFIX}${cardKey}.json`;
  assertValidStorageFileName(fileName);
  return fileName;
}

export function getSnapshotDocFileName(cardKey: string, snapshotId: string): string {
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(cardKey)) {
    throw new Error(`Invalid snapshot cardKey: "${cardKey}"`);
  }
  if (!/^[a-zA-Z0-9_-]{3,64}$/.test(snapshotId)) {
    throw new Error(`Invalid snapshot ID: "${snapshotId}"`);
  }
  const fileName = `${SNAPSHOT_DOC_PREFIX}${cardKey}_${snapshotId}.json`;
  assertValidStorageFileName(fileName);
  return fileName;
}

/**
 * UTF-8 safe base64 encoder avoiding `btoa` Latin-1 failure on Chinese/emoji JSON.
 */
export function encodeUtf8Base64(jsonText: string): string {
  const bytes = new TextEncoder().encode(jsonText);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * UTF-8 safe base64 decoder matching `encodeUtf8Base64`.
 */
export function decodeUtf8Base64(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}
