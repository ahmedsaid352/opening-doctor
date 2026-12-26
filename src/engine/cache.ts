// Saved engine results, so a re-run (or a run cut short by an ad, a call or the screen locking) only does new work.
import type { EvalResult } from './uci';
import { ENGINE_ID } from './uci';

export interface EvalCache {
  get(key: string): Promise<EvalResult | undefined>;
  set(key: string, value: EvalResult): Promise<void>;
}

export const cacheKey = (positionKey: string, nodes: number, multipv: number) =>
  `${ENGINE_ID}|${nodes}|${multipv}|${positionKey}`;

export function memoryCache(): EvalCache {
  const m = new Map<string, EvalResult>();
  return { get: async k => m.get(k), set: async (k, v) => void m.set(k, v) };
}

const DB = 'chess-analyzer', STORE = 'evals';

export function idbCache(factory: IDBFactory = globalThis.indexedDB): EvalCache {
  let dbp: Promise<IDBDatabase> | null = null;
  const db = () => (dbp ??= new Promise((resolve, reject) => {
    const r = factory.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
  const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
    const d = await db();
    return new Promise<T>((resolve, reject) => {
      const req = fn(d.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  };
  return {
    get: k => tx('readonly', s => s.get(k)) as Promise<EvalResult | undefined>,
    set: async (k, v) => { await tx('readwrite', s => s.put(v, k)); },
  };
}
