import type { FilmFile } from '../film/library';
import type { SessionRecord } from './session';

/** Small settings live in localStorage, workouts in IndexedDB. Private browsing can refuse both: the app then keeps going in memory. */
export function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(`mytraining.${key}`); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}
export function save(key: string, value: unknown) {
  try { localStorage.setItem(`mytraining.${key}`, JSON.stringify(value)); } catch { /* storage unavailable or full */ }
}

let db: Promise<IDBDatabase> | undefined;
const open = () => (db ??= new Promise((res, rej) => {
  const r = indexedDB.open('mytraining', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('sessions', { keyPath: 'id' }); r.result.createObjectStore('films', { keyPath: 'film.id' }); };
  // Browsers may close the database of an app left in the background: the next call then opens it again.
  r.onsuccess = () => { r.result.onclose = () => { db = undefined; }; res(r.result); };
  r.onerror = () => { db = undefined; rej(r.error); };
}));
async function run<T>(name: 'sessions' | 'films', mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const start = async () => (await open()).transaction(name, mode);
  const t = await start().catch(() => { db = undefined; return start(); });
  return new Promise((res, rej) => { const q = f(t.objectStore(name)); t.oncomplete = () => res(q.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
}
export const sessions = {
  all: async () => (await run<SessionRecord[]>('sessions', 'readonly', (s) => s.getAll())).filter((s) => typeof s?.startedAt === 'string').sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
  put: (r: SessionRecord) => run('sessions', 'readwrite', (s) => s.put(r)),
  remove: (id: string) => run('sessions', 'readwrite', (s) => s.delete(id)),
};
export const films = {
  all: () => run<FilmFile[]>('films', 'readonly', (s) => s.getAll()),
  get: (id: string) => run<FilmFile | undefined>('films', 'readonly', (s) => s.get(id)),
  put: (f: FilmFile) => run('films', 'readwrite', (s) => s.put(f)),
  remove: (id: string) => run('films', 'readwrite', (s) => s.delete(id)),
};
