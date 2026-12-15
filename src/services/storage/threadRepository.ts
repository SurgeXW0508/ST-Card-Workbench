import type {
  AuthoringMode,
  CardBinding,
  CompatLevel,
  ImageAttachmentMeta,
  ReferenceDocAttachment,
  ReferenceDocFileType,
  StagingDiffItem,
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

export function normalizeCardBinding(raw: unknown): CardBinding | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.avatar !== 'string' || !rec.avatar.trim()) {
    return null;
  }
  const binding: CardBinding = {
    avatar: rec.avatar,
    displayName: typeof rec.displayName === 'string' && rec.displayName.trim()
      ? rec.displayName
      : rec.avatar,
  };
  if (rec.missing === true) {
    binding.missing = true;
  }
  return binding;
}

export function normalizeAuthoringMode(raw: unknown): AuthoringMode | undefined {
  if (raw === 'patch' || raw === 'brainstorm') {
    return raw;
  }
  return undefined;
}

export function normalizeCompatLevel(raw: unknown): CompatLevel | undefined {
  if (raw === 'isolated' || raw === 'standard' || raw === 'full') {
    return raw;
  }
  return undefined;
}

export function normalizeStagingDiff(raw: unknown): StagingDiffItem[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return [];
  const result: StagingDiffItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || !rec.id.trim()) continue;
    if (!rec.op || typeof rec.op !== 'object') continue;
    const cloned = JSON.parse(JSON.stringify(item)) as StagingDiffItem;
    if (typeof rec.targetAvatar === 'string' && rec.targetAvatar.trim()) {
      cloned.targetAvatar = rec.targetAvatar.trim();
    } else {
      delete cloned.targetAvatar;
    }
    if (rec.targetScope === 'character_card' || rec.targetScope === 'standalone_worldbook') {
      cloned.targetScope = rec.targetScope;
    } else {
      delete cloned.targetScope;
    }
    if (typeof rec.reviewNote === 'string' && rec.reviewNote.trim()) {
      cloned.reviewNote = rec.reviewNote.trim();
    } else {
      delete cloned.reviewNote;
    }
    if (typeof rec.localBlockKey === 'string' && rec.localBlockKey.trim()) {
      cloned.localBlockKey = rec.localBlockKey.trim();
    } else {
      delete cloned.localBlockKey;
    }
    if (rec.userEdited === true) {
      cloned.userEdited = true;
    } else {
      delete cloned.userEdited;
    }
    cloned.selected = typeof cloned.selected === 'boolean' ? cloned.selected : true;
    cloned.status =
      cloned.status === 'applied' || cloned.status === 'conflict' || cloned.status === 'pending'
        ? cloned.status
        : 'pending';
    cloned.summary = typeof cloned.summary === 'string' ? cloned.summary : '';
    cloned.createdAt = typeof cloned.createdAt === 'number' && Number.isFinite(cloned.createdAt)
      ? cloned.createdAt
      : Date.now();
    cloned.updatedAt = typeof cloned.updatedAt === 'number' && Number.isFinite(cloned.updatedAt)
      ? cloned.updatedAt
      : cloned.createdAt;
    result.push(cloned);
  }
  return result;
}

/**
 * Self-heals legacy pending/conflict proposals that lack `targetAvatar` by stamping
 * the thread's bound card `avatar` so subsequent unbind/rebind flows can never miswrite across cards.
 */
export function backfillPendingDiffTargetAvatar(
  stagingDiff: StagingDiffItem[] | undefined,
  boundAvatar: string | undefined,
): void {
  const avatar = typeof boundAvatar === 'string' ? boundAvatar.trim() : '';
  if (!avatar || !Array.isArray(stagingDiff)) return;
  for (const item of stagingDiff) {
    if (
      item.status !== 'applied' &&
      item.targetScope !== 'standalone_worldbook' &&
      (!item.targetAvatar || !item.targetAvatar.trim())
    ) {
      item.targetAvatar = avatar;
    }
  }
}

const VALID_ATTACHMENT_TYPES = new Set<ReferenceDocFileType>(['txt', 'md', 'csv', 'docx']);

export function normalizeMessageAttachments(
  raw: unknown,
): ReferenceDocAttachment[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: ReferenceDocAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || !rec.id.trim()) continue;
    if (typeof rec.fileName !== 'string' || !rec.fileName.trim()) continue;
    if (typeof rec.content !== 'string') continue;
    const ft = typeof rec.fileType === 'string' && VALID_ATTACHMENT_TYPES.has(rec.fileType as ReferenceDocFileType)
      ? (rec.fileType as ReferenceDocFileType)
      : 'txt';
    const att: ReferenceDocAttachment = {
      id: rec.id.trim(),
      fileName: rec.fileName.trim(),
      fileType: ft,
      charCount: typeof rec.charCount === 'number' && Number.isFinite(rec.charCount) ? rec.charCount : rec.content.length,
      content: rec.content,
    };
    if (typeof rec.encoding === 'string' && rec.encoding.trim()) {
      att.encoding = rec.encoding.trim();
    }
    if (typeof rec.collapsed === 'boolean') {
      att.collapsed = rec.collapsed;
    }
    out.push(att);
  }
  return out.length > 0 ? out : undefined;
}

export function normalizeMessageImageMeta(
  raw: unknown,
): ImageAttachmentMeta[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: ImageAttachmentMeta[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || !rec.id.trim()) continue;
    if (typeof rec.fileName !== 'string' || !rec.fileName.trim()) continue;
    if (typeof rec.mimeType !== 'string' || !rec.mimeType.trim()) continue;
    const width = typeof rec.width === 'number' && Number.isFinite(rec.width) && rec.width > 0 ? Math.round(rec.width) : 0;
    const height = typeof rec.height === 'number' && Number.isFinite(rec.height) && rec.height > 0 ? Math.round(rec.height) : 0;
    const bytes = typeof rec.bytes === 'number' && Number.isFinite(rec.bytes) && rec.bytes >= 0 ? Math.round(rec.bytes) : 0;
    const estimatedTokens =
      typeof rec.estimatedTokens === 'number' && Number.isFinite(rec.estimatedTokens) && rec.estimatedTokens >= 0
        ? Math.round(rec.estimatedTokens)
        : 0;
    if (width <= 0 || height <= 0) continue;
    // Strictly whitelist lightweight metadata ONLY (zero dataUrl / base64 ever persisted)
    out.push({
      id: rec.id.trim(),
      fileName: rec.fileName.trim(),
      mimeType: rec.mimeType.trim(),
      width,
      height,
      bytes,
      estimatedTokens,
    });
  }
  return out.length > 0 ? out : undefined;
}

/**
 * Pure normalization applied on every load and import path:
 * converts any stale `'streaming'` message status to `'stopped'` while carrying through
 * all Phase 2, Phase 5A & Phase 7C optional fields.
 */
export function normalizeThreadMessages(
  messages: readonly WorkbenchMessage[],
): WorkbenchMessage[] {
  return messages.map((msg) => {
    const out: WorkbenchMessage = {
      id: msg.id,
      role: msg.role,
      content: msg.content,
      createdAt: typeof msg.createdAt === 'number' && Number.isFinite(msg.createdAt)
        ? msg.createdAt
        : Date.now(),
      status: msg.status === 'streaming' ? 'stopped' : (msg.status ?? 'done'),
    };
    if (typeof msg.reasoning === 'string') out.reasoning = msg.reasoning;
    if (typeof msg.errorMessage === 'string') out.errorMessage = msg.errorMessage;
    if (msg.kind === 'chat' || msg.kind === 'read_result') out.kind = msg.kind;
    if (typeof msg.readSummary === 'string') out.readSummary = msg.readSummary;
    if (typeof msg.readTurnRootId === 'string') out.readTurnRootId = msg.readTurnRootId;
    if (typeof msg.patchSummary === 'string') out.patchSummary = msg.patchSummary;
    if (typeof msg.protocolNotice === 'string') out.protocolNotice = msg.protocolNotice;
    if (typeof msg.collapsedInContext === 'boolean') out.collapsedInContext = msg.collapsedInContext;
    if (typeof msg.finishReason === 'string' && msg.finishReason.trim()) out.finishReason = msg.finishReason.trim();
    if (typeof msg.continuationScope === 'string') out.continuationScope = msg.continuationScope;
    if (msg.truncatedByLength === true) out.truncatedByLength = true;
    const attachments = normalizeMessageAttachments(msg.attachments);
    if (attachments) out.attachments = attachments;
    const imageMeta = normalizeMessageImageMeta(msg.imageAttachmentsMeta);
    if (imageMeta) out.imageAttachmentsMeta = imageMeta;
    return out;
  });
}

export function normalizeThreadDocument(raw: ThreadDocument): ThreadDocument {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !Array.isArray(raw.messages)) {
    throw new Error('线程文档结构损坏，缺少必需的 id 或 messages 字段');
  }

  const normalized: ThreadDocument = {
    schemaVersion: 1,
    id: raw.id,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : '写卡对话',
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
    messages: normalizeThreadMessages(raw.messages),
  };

  const boundCard = normalizeCardBinding(raw.boundCard);
  if (boundCard !== undefined) {
    normalized.boundCard = boundCard;
  }

  const authoringMode = normalizeAuthoringMode(raw.authoringMode);
  if (authoringMode !== undefined) {
    normalized.authoringMode = authoringMode;
  }

  const stagingDiff = normalizeStagingDiff(raw.stagingDiff);
  if (stagingDiff !== undefined) {
    backfillPendingDiffTargetAvatar(stagingDiff, boundCard?.avatar);
    normalized.stagingDiff = stagingDiff;
  }

  if (raw.activeBlueprintId === null) {
    normalized.activeBlueprintId = null;
  } else if (typeof raw.activeBlueprintId === 'string' && raw.activeBlueprintId.trim()) {
    normalized.activeBlueprintId = raw.activeBlueprintId.trim();
  }

  const compatLevel = normalizeCompatLevel(raw.compatLevel);
  if (compatLevel !== undefined) {
    normalized.compatLevel = compatLevel;
  }

  if (typeof raw.profileId === 'string' && raw.profileId.trim()) {
    normalized.profileId = raw.profileId.trim();
  }

  if (raw.boundWorldbookName === null) {
    normalized.boundWorldbookName = null;
  } else if (typeof raw.boundWorldbookName === 'string' && raw.boundWorldbookName.trim()) {
    normalized.boundWorldbookName = raw.boundWorldbookName.trim();
  }

  return normalized;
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
