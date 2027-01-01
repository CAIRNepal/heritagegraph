/**
 * Notes and photos kept on the phone until the contributor sends them.
 *
 * Every item carries the account that wrote it and is only ever listed or sent
 * for that account. An item leaves the store when the server has confirmed it,
 * never before.
 */

export interface OfflineItem {
  id: string;
  owner: string;
  title: string;
  note: string;
  photo: Blob | null;
  photoName: string;
  createdAt: number;
  error?: string;
}

export interface OfflineStore {
  all(): Promise<OfflineItem[]>;
  put(item: OfflineItem): Promise<void>;
  remove(id: string): Promise<void>;
}

const DB = "hg-contributor-offline";
const STORE = "items";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = work(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

export const indexedDbStore: OfflineStore = {
  all: () => run("readonly", (s) => s.getAll() as IDBRequest<OfflineItem[]>),
  put: async (item) => {
    await run("readwrite", (s) => s.put(item));
  },
  remove: async (id) => {
    await run("readwrite", (s) => s.delete(id));
  },
};

export async function itemsFor(store: OfflineStore, owner: string): Promise<{ mine: OfflineItem[]; others: number }> {
  const all = await store.all();
  const mine = all.filter((i) => i.owner === owner).sort((a, b) => a.createdAt - b.createdAt);
  return { mine, others: all.length - mine.length };
}

/**
 * Sends one item. It is removed only after `send` resolves, which must mean the
 * server answered with the saved record.
 */
export async function sendItem(
  store: OfflineStore,
  owner: string,
  item: OfflineItem,
  send: (item: OfflineItem) => Promise<void>,
): Promise<boolean> {
  if (!owner || item.owner !== owner) return false;
  try {
    await send(item);
  } catch (error) {
    await store.put({ ...item, error: error instanceof Error ? error.message : String(error) });
    return false;
  }
  await store.remove(item.id);
  return true;
}
