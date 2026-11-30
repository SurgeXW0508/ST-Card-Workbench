import type {
  ThreadDocument,
  ThreadsIndexDocument,
  WorkbenchConfigDocument,
  WorkbenchMessage,
} from '@/types';
import {
  CONFIG_FILE_NAME,
  getThreadFileName,
  THREADS_INDEX_FILE_NAME,
  type WorkbenchStorageProvider,
} from './types';

export type ThreadLoadResult =
  | { status: 'ok'; thread: ThreadDocument }
  | { status: 'missing' };

/**
 * Pure normalization applied on every load and import path:
 * converts any stale `'streaming'` message status to `'stopped'`.
 */
export function normalizeThreadMessages(
  messages: readonly WorkbenchMessage[],
): WorkbenchMessage[] {
  return messages.map((msg) => ({
    ...msg,
    status: msg.status === 'streaming' ? 'stopped' : (msg.status ?? 'done'),
  }));
}

export function normalizeThreadDocument(raw: ThreadDocument): ThreadDocument {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !Array.isArray(raw.messages)) {
    throw new Error('线程文档结构损坏，缺少必需的 id 或 messages 字段');
  }

  return {
    schemaVersion: 1,
    id: raw.id,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : '写卡对话',
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
    messages: normalizeThreadMessages(raw.messages),
  };
}

/**
 * Unified storage repository for Workbench config, threads index, and thread documents.
 * Distinguishes 404 (`null` / `'missing'`) from non-404 read/parse errors (throws).
 */
export class ThreadRepository {
  private readonly storage: WorkbenchStorageProvider;

  constructor(storage: WorkbenchStorageProvider) {
    this.storage = storage;
  }

  public getStorage(): WorkbenchStorageProvider {
    return this.storage;
  }

  public async loadConfig(): Promise<WorkbenchConfigDocument | null> {
    const raw = await this.storage.loadJson<WorkbenchConfigDocument>(CONFIG_FILE_NAME);
    if (raw === null) {
      return null;
    }
    if (typeof raw !== 'object' || raw === null || !Array.isArray(raw.promptPacks)) {
      throw new Error('配置文档结构损坏，无法解析 promptPacks 字段');
    }
    return raw;
  }

  public async loadThreadsIndex(): Promise<ThreadsIndexDocument | null> {
    const raw = await this.storage.loadJson<ThreadsIndexDocument>(THREADS_INDEX_FILE_NAME);
    if (raw === null) {
      return null;
    }
    if (typeof raw !== 'object' || raw === null || !Array.isArray(raw.threads)) {
      throw new Error('线程索引文档结构损坏，无法解析 threads 列表');
    }
    return raw;
  }

  public async loadThread(threadId: string): Promise<ThreadLoadResult> {
    const fileName = getThreadFileName(threadId);
    const raw = await this.storage.loadJson<ThreadDocument>(fileName);
    if (raw === null) {
      return { status: 'missing' };
    }
    return {
      status: 'ok',
      thread: normalizeThreadDocument(raw),
    };
  }

  public async deleteThreadFile(threadId: string): Promise<void> {
    const fileName = getThreadFileName(threadId);
    await this.storage.deleteFile(fileName);
  }
}
