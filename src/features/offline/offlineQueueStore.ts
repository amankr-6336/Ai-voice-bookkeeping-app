export interface OfflineQueueEntry {
  id: string;
  shopId: string;
  mode: 'normal' | 'rush';
  audioBlob: Blob;
  mimeType: string;
  recordedAt: string;
  status: 'queued' | 'syncing' | 'failed';
  lastError: string | null;
}

const DB_NAME = 'bolokhata_offline_queue_db';
const STORE_NAME = 'offline_audio_queue';
const DB_VERSION = 1;

const memoryStore = new Map<string, OfflineQueueEntry>();

function openQueueDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function enqueueOfflineAudio(input: {
  shopId: string;
  mode: 'normal' | 'rush';
  audioBlob: Blob;
  mimeType: string;
  recordedAt?: string;
}): Promise<OfflineQueueEntry> {
  const entry: OfflineQueueEntry = {
    id: crypto.randomUUID(),
    shopId: input.shopId,
    mode: input.mode,
    audioBlob: input.audioBlob,
    mimeType: input.mimeType || 'audio/webm',
    recordedAt: input.recordedAt ?? new Date().toISOString(),
    status: 'queued',
    lastError: null,
  };

  memoryStore.set(entry.id, entry);

  const db = await openQueueDb();
  if (!db) return entry;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });

  return entry;
}

export async function listOfflineQueue(
  shopId: string,
): Promise<OfflineQueueEntry[]> {
  const db = await openQueueDb();
  if (!db) {
    return Array.from(memoryStore.values())
      .filter((e) => e.shopId === shopId)
      .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const rows = ((req.result as OfflineQueueEntry[] | undefined) ?? [])
          .filter((e) => e.shopId === shopId)
          .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
        resolve(rows);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}

export async function updateOfflineQueueEntry(
  id: string,
  patch: Partial<Pick<OfflineQueueEntry, 'status' | 'lastError'>>,
): Promise<void> {
  const mem = memoryStore.get(id);
  if (mem) {
    memoryStore.set(id, { ...mem, ...patch });
  }

  const db = await openQueueDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as OfflineQueueEntry | undefined;
        if (existing) {
          store.put({ ...existing, ...patch });
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function removeOfflineQueueEntry(id: string): Promise<void> {
  memoryStore.delete(id);

  const db = await openQueueDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function clearMemoryOfflineQueueForTests(): void {
  memoryStore.clear();
}
