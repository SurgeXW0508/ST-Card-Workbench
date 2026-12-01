import type { CharacterAttachmentPointer, SillyTavernContext } from '@/types';
import { getHostContext, getHostRequestHeaders } from '../hostContext';
import {
  assertValidStorageFileName,
  DATA_MAID_ATTACHMENT_KEY,
  encodeUtf8Base64,
  isValidStorageFileName,
  type WorkbenchStorageProvider,
} from './types';

export interface ServerFilesAdapterDeps {
  fetchImpl?: typeof fetch;
  getContext?: () => SillyTavernContext | null;
}

const USER_FILES_PREFIX = 'user/files/';

function extractTrackedFileNames(context: SillyTavernContext | null): string[] {
  const raw = context?.extensionSettings?.character_attachments?.[DATA_MAID_ATTACHMENT_KEY];
  if (!Array.isArray(raw)) {
    return [];
  }

  const names = new Set<string>();
  for (const entry of raw) {
    if (entry && typeof entry.url === 'string' && entry.url.startsWith(USER_FILES_PREFIX)) {
      const fileName = entry.url.slice(USER_FILES_PREFIX.length);
      if (isValidStorageFileName(fileName)) {
        names.add(fileName);
      }
    }
  }
  return Array.from(names).sort();
}

function isHostAttachmentListInSync(
  context: SillyTavernContext,
  desiredSortedNames: readonly string[],
): boolean {
  const raw = context.extensionSettings?.character_attachments?.[DATA_MAID_ATTACHMENT_KEY];
  if (!Array.isArray(raw) || raw.length !== desiredSortedNames.length) {
    return false;
  }

  for (let i = 0; i < desiredSortedNames.length; i++) {
    const entry = raw[i] as unknown as Record<string, unknown> | undefined;
    if (!entry || entry.url !== `${USER_FILES_PREFIX}${desiredSortedNames[i]}`) {
      return false;
    }
    if ('text' in entry) {
      return false;
    }
  }

  return true;
}

export class ServerFilesAdapter implements WorkbenchStorageProvider {
  public readonly mode = 'server_files' as const;
  private readonly fetchImpl: typeof fetch;
  private readonly getContextFn: () => SillyTavernContext | null;
  private readonly trackedFiles = new Set<string>();

  constructor(deps: ServerFilesAdapterDeps = {}) {
    this.fetchImpl = deps.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.getContextFn = deps.getContext ?? getHostContext;
    this.hydrateTrackedFromHost();
  }

  private hydrateTrackedFromHost(): void {
    const existing = extractTrackedFileNames(this.getContextFn());
    for (const fileName of existing) {
      this.trackedFiles.add(fileName);
    }
  }

  /**
   * Synchronizes `extensionSettings.character_attachments['__st_card_workbench__']`
   * strictly as `{ url: 'user/files/<fileName>' }` (NO `.text` field) ONLY when the
   * tracked file set actually changes, preventing settings.json write amplification.
   */
  private syncDataMaidPointersIfChanged(): void {
    const context = this.getContextFn();
    if (!context?.extensionSettings) {
      return;
    }

    const sortedNames = Array.from(this.trackedFiles).sort();
    if (isHostAttachmentListInSync(context, sortedNames)) {
      return;
    }

    if (
      !context.extensionSettings.character_attachments ||
      typeof context.extensionSettings.character_attachments !== 'object'
    ) {
      context.extensionSettings.character_attachments = {};
    }

    const pointers: CharacterAttachmentPointer[] = sortedNames.map((fn) => ({
      url: `${USER_FILES_PREFIX}${fn}`,
    }));

    context.extensionSettings.character_attachments[DATA_MAID_ATTACHMENT_KEY] = pointers;
    context.saveSettingsDebounced?.();
  }

  private buildJsonHeaders(): Record<string, string> {
    const hostHeaders = getHostRequestHeaders(this.getContextFn());
    return {
      'Content-Type': 'application/json',
      ...hostHeaders,
    };
  }

  public async loadJson<T>(fileName: string): Promise<T | null> {
    assertValidStorageFileName(fileName);

    const response = await this.fetchImpl(`/user/files/${fileName}`, {
      method: 'GET',
      cache: 'no-store',
      headers: getHostRequestHeaders(this.getContextFn()),
    });

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new Error(`Failed to read workbench file "${fileName}" (HTTP ${response.status})`);
    }

    const text = await response.text();
    if (!text.trim()) {
      return null;
    }

    return JSON.parse(text) as T;
  }

  public async saveJson<T>(fileName: string, data: T): Promise<void> {
    assertValidStorageFileName(fileName);

    const jsonText = JSON.stringify(data);
    const base64Data = encodeUtf8Base64(jsonText);

    const response = await this.fetchImpl('/api/files/upload', {
      method: 'POST',
      headers: this.buildJsonHeaders(),
      body: JSON.stringify({
        name: fileName,
        data: base64Data,
      }),
    });

    if (!response.ok) {
      throw new Error(`Failed to save workbench file "${fileName}" (HTTP ${response.status})`);
    }

    this.hydrateTrackedFromHost();
    this.trackedFiles.add(fileName);
    this.syncDataMaidPointersIfChanged();
  }

  public async deleteFile(fileName: string): Promise<void> {
    assertValidStorageFileName(fileName);

    const response = await this.fetchImpl('/api/files/delete', {
      method: 'POST',
      headers: this.buildJsonHeaders(),
      body: JSON.stringify({
        path: `${USER_FILES_PREFIX}${fileName}`,
      }),
    });

    if (!response.ok && response.status !== 404) {
      throw new Error(`Failed to delete workbench file "${fileName}" (HTTP ${response.status})`);
    }

    this.hydrateTrackedFromHost();
    this.trackedFiles.delete(fileName);
    this.syncDataMaidPointersIfChanged();
  }

  public async listTrackedFiles(): Promise<string[]> {
    this.hydrateTrackedFromHost();
    return Array.from(this.trackedFiles).sort();
  }

  /**
   * Mount-time Data Maid pointer self-healing (Phase 2 §2.5 item 4):
   * Merges missing expected workbench filenames (config, threads index, thread docs,
   * snapshot manifest/indexes/docs) into `character_attachments['__st_card_workbench__']`
   * without dropping any already-tracked files. Calls `saveSettingsDebounced()` ONLY
   * if the pointer list actually changed.
   */
  public reconcileDataMaidPointers(expectedFileNames: readonly string[]): void {
    this.hydrateTrackedFromHost();
    for (const fileName of expectedFileNames) {
      if (isValidStorageFileName(fileName)) {
        this.trackedFiles.add(fileName);
      }
    }
    this.syncDataMaidPointersIfChanged();
  }
}
