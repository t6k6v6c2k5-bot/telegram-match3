// Хранилище: IndexedDB (основной слой) → localStorage (запасной) → память (ТЗ 8.1).
import { LayeredKV, type KV } from '../core/save';

const DB = 'storm';
const STORE = 'kv';
const PREFIX = 'storm.';

class IdbKV implements KV {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (!this.db) {
      this.db = new Promise<IDBDatabase>((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
          reject(new Error('no indexedDB'));
          return;
        }
        const req = indexedDB.open(DB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('indexedDB'));
        req.onblocked = () => reject(new Error('indexedDB blocked'));
      });
    }
    return this.db;
  }

  private async run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? new Error('indexedDB'));
      tx.onabort = () => reject(tx.error ?? new Error('indexedDB abort'));
    });
  }

  async get(key: string): Promise<string | null> {
    const v = await this.run<unknown>('readonly', (s) => s.get(key));
    return typeof v === 'string' ? v : null;
  }

  async set(key: string, value: string): Promise<void> {
    await this.run('readwrite', (s) => s.put(value, key));
  }

  async del(key: string): Promise<void> {
    await this.run('readwrite', (s) => s.delete(key));
  }
}

class LocalKV implements KV {
  get(key: string): Promise<string | null> {
    try {
      return Promise.resolve(localStorage.getItem(PREFIX + key));
    } catch (e) {
      return Promise.reject(e);
    }
  }
  set(key: string, value: string): Promise<void> {
    try {
      localStorage.setItem(PREFIX + key, value);
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  }
  del(key: string): Promise<void> {
    try {
      localStorage.removeItem(PREFIX + key);
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  }
}

export function createStorage(onBroken: () => void): KV {
  // Просим браузер не вычищать хранилище; отказ ничего не ломает.
  try {
    void navigator.storage?.persist?.().catch(() => false);
  } catch {
    /* не поддерживается */
  }
  return new LayeredKV([new IdbKV(), new LocalKV()], onBroken);
}
