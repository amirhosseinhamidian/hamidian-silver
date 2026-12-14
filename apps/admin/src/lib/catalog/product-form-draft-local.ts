import { snapshotText, type DraftCreationAttempt, type DraftSnapshot } from './product-form-draft';

const database = 'hamidian-product-form-drafts';
const storeName = 'drafts';
const lifetime = 7 * 86_400_000;
const imageBudget = 30 * 1024 * 1024;
export const productDraftLogoutSignal = 'hamidian-product-draft-logout';

export type LocalDraft = {
  key: string;
  version: number;
  token: string;
  expiresAt: number;
  schemaVersion: 1;
  snapshot: DraftSnapshot;
  attempt?: DraftCreationAttempt;
};

const keyOf = (ownerId: string, draftId: string) => `${ownerId}:${draftId}`;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => {
      request.result
        .createObjectStore(storeName, { keyPath: 'key' })
        .createIndex('expiresAt', 'expiresAt');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Local product drafts database is busy.'));
  });
}

async function transaction<T>(
  mode: IDBTransactionMode,
  operations: (store: IDBObjectStore, result: (value: T) => void) => void,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      let value: T;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
      operations(tx.objectStore(storeName), (result) => {
        value = result;
      });
    });
  } finally {
    db.close();
  }
}

export function loadLocalProductDraft(ownerId: string, draftId: string) {
  return transaction<LocalDraft | undefined>('readwrite', (store, result) => {
    store.index('expiresAt').openKeyCursor(IDBKeyRange.upperBound(Date.now())).onsuccess = (
      event,
    ) => {
      const cursor = (event.target as IDBRequest<IDBCursor | null>).result;
      if (!cursor) return;
      store.delete(cursor.primaryKey);
      cursor.continue();
    };
    const request = store.get(keyOf(ownerId, draftId));
    request.onsuccess = () => {
      const record = request.result as LocalDraft | undefined;
      result(record?.schemaVersion === 1 && record.expiresAt > Date.now() ? record : undefined);
    };
  });
}

export function saveLocalProductDraft(
  ownerId: string,
  draftId: string,
  expectedToken: string | undefined,
  version: number,
  snapshot: DraftSnapshot,
  attempt?: DraftCreationAttempt,
) {
  let bytes = 0;
  const files = snapshot.files.filter(({ file }) => {
    if (bytes + file.size > imageBudget) return false;
    bytes += file.size;
    return true;
  });
  const entry: LocalDraft = {
    key: keyOf(ownerId, draftId),
    version,
    schemaVersion: 1,
    token: crypto.randomUUID(),
    expiresAt: Date.now() + lifetime,
    snapshot: { ...snapshot, files },
    attempt,
  };
  return transaction<{ token: string; limited: boolean } | { conflict: LocalDraft }>(
    'readwrite',
    (store, result) => {
      const request = store.get(entry.key);
      request.onsuccess = () => {
        const current = request.result as LocalDraft | undefined;
        if (current && current.expiresAt > Date.now() && current.token !== expectedToken) {
          result({ conflict: current });
          return;
        }
        if (
          current &&
          current.expiresAt > Date.now() &&
          current.attempt?.body === attempt?.body &&
          snapshotText(current.snapshot) === snapshotText(entry.snapshot)
        )
          entry.expiresAt = current.expiresAt;
        try {
          store.put(entry);
          result({ token: entry.token, limited: files.length < snapshot.files.length });
        } catch {
          store.transaction.abort();
        }
      };
    },
  );
}

export function deleteLocalProductDraft(ownerId: string, draftId: string) {
  return transaction<void>('readwrite', (store) => {
    store.delete(keyOf(ownerId, draftId));
  });
}

export async function clearLocalProductDrafts() {
  window.dispatchEvent(new Event(productDraftLogoutSignal));
  try {
    localStorage.setItem(productDraftLogoutSignal, String(Date.now()));
  } catch {
    // The local database can still be cleared when other browser storage is blocked.
  }
  await transaction<void>('readwrite', (store) => {
    store.clear();
  });
}
