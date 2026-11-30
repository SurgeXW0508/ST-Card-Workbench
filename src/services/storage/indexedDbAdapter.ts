import {
  assertValidStorageFileName,
  type WorkbenchStorageProvider,
} from './types';

export interface IndexedDBAdapterOptions {
  dbName?: string;
  storeName?: string;
  indexedDBFactory?: IDBFactory | null;
}

interface StoredDocumentRecord {
  fileName: string;
  json: string;
  updatedAt: number;
}

const DEFAULT_DB_NAME = 'st_card_workbench_v1';
const DEFAULT_STORE_NAME = 'documents';
const DB_VERSION = 1;

export class IndexedDBAdapter implements WorkbenchStorageProvider {
  public readonly mode = 'indexeddb' as const;
  private readonly dbName: string;
  private readonly storeName: string;
  private readonly idbFactory: IDBFactory | null;
  private dbPromise: Promise<IDBDatabase> | null = null;
  private openedDb: IDBDatabase | null = null;

  constructor(options: IndexedDBAdapterOptions = {}) {
    this.dbName = options.dbName ?? DEFAULT_DB_NAME;
    this.storeName = options.storeName ?? DEFAULT_STORE_NAME;
    this.idbFactory = options.indexedDBFactory !== undefined
      ? options.indexedDBFactory
      : (typeof globalThis.indexedDB !== 'undefined' ? globalThis.indexedDB : null);
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }

    if (!this.idbFactory) {
      return Promise.reject(new Error('IndexedDB is not available in this browser environment'));
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = this.idbFactory!.open(this.dbName, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName, { keyPath: 'fileName' });
        }
      };

      request.onsuccess = () => {
        this.openedDb = request.result;
        resolve(request.result);
      };

      request.onerror = () => {
        this.dbPromise = null;
        reject(request.error ?? new Error('Failed to open IndexedDB database'));
      };
    });

    return this.dbPromise;
  }

  public async loadJson<T>(fileName: string): Promise<T | null> {
    assertValidStorageFileName(fileName);
    const db = await this.openDatabase();

    return new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly');
      const store = tx.objectStore(this.storeName);
      const req = store.get(fileName);

      req.onsuccess = () => {
        const record = req.result as StoredDocumentRecord | undefined;
        if (!record || typeof record.json !== 'string') {
          resolve(null);
          return;
        }
        try {
          resolve(JSON.parse(record.json) as T);
        } catch (err) {
          reject(err);
        }
      };

      req.onerror = () => {
        reject(req.error ?? new Error(`IndexedDB read failed for "${fileName}"`));
      };
    });
  }

  public async saveJson<T>(fileName: string, data: T): Promise<void> {
    assertValidStorageFileName(fileName);
    const db = await this.openDatabase();

    const record: StoredDocumentRecord = {
      fileName,
      json: JSON.stringify(data),
      updatedAt: Date.now(),
    };

    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      const req = store.put(record);

      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error(`IndexedDB write failed for "${fileName}"`));
    });
  }

  public async deleteFile(fileName: string): Promise<void> {
    assertValidStorageFileName(fileName);
    const db = await this.openDatabase();

    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      const req = store.delete(fileName);

      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error(`IndexedDB delete failed for "${fileName}"`));
    });
  }

  public async listTrackedFiles(): Promise<string[]> {
    const db = await this.openDatabase();

    return new Promise<string[]>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly');
      const store = tx.objectStore(this.storeName);
      const req = store.getAllKeys();

      req.onsuccess = () => {
        const keys = Array.isArray(req.result)
          ? req.result.filter((k): k is string => typeof k === 'string').sort()
          : [];
        resolve(keys);
      };

      req.onerror = () => reject(req.error ?? new Error('IndexedDB key listing failed'));
    });
  }

  public dispose(): void {
    if (this.openedDb) {
      this.openedDb.close();
      this.openedDb = null;
    }
    this.dbPromise = null;
  }
}
