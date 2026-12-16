import localforage from 'localforage';
import type { CustomerAccount, Product, Role } from '../../types';
import type { ApiRequestOptions } from './api.config';

type JsonRecord = Record<string, unknown>;
export type SyncResource = 'catalog' | 'orders' | 'collections';
export type SyncStatus = 'pending' | 'failed';
export const SYNC_QUEUE_UPDATED_EVENT = 'sagrissa:sync-updated';

export interface CachedSnapshot<T> {
  items: T[];
  updatedAt: number;
}

export interface SyncTask {
  id: string;
  endpoint: string;
  method: 'POST' | 'PUT' | 'PATCH';
  payload: JsonRecord;
  timestamp: number;
  attempts: number;
  ownerId: string;
  resource: SyncResource;
  status: SyncStatus;
  lastError?: string;
  lastStatus?: number;
}

interface StoredUser { id?: string; role?: Role; }
interface QueueResult {
  processed: number;
  pending: number;
  failed: number;
  authExpired: boolean;
}

const catalogStore = localforage.createInstance({ name: 'sagrissa_catalog' });
const customerStore = localforage.createInstance({ name: 'sagrissa_customers' });
const pendingInvoicesStore = localforage.createInstance({ name: 'sagrissa_pending_invoices' });
const syncQueueStore = localforage.createInstance({ name: 'sagrissa_sync_queue' });
const failedQueueStore = localforage.createInstance({ name: 'sagrissa_failed_queue' });

function notifyQueueUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SYNC_QUEUE_UPDATED_EVENT));
  }
}

function getActiveOwnerId(): string {
  if (typeof window === 'undefined') return 'anonymous';
  try {
    const stored = localStorage.getItem('sagrissa_user') || sessionStorage.getItem('sagrissa_user');
    const user = stored ? JSON.parse(stored) as StoredUser : undefined;
    return user?.id?.trim() || 'anonymous';
  } catch {
    return 'anonymous';
  }
}

function getResource(endpoint: string): SyncResource {
  if (/^\/productos(?:\/|$)/i.test(endpoint)) return 'catalog';
  if (/^(?:\/orders|\/pedidos)(?:\/|$)/i.test(endpoint)) return 'orders';
  return 'collections';
}

const OFFLINE_QUEUE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const COBROS_SYNC_TIMEOUT_MS = 75000;

let inFlightSyncPromise: Promise<QueueResult> | null = null;
let inFlightSyncOwnerId: string | null = null;

async function readStoredQueue(store: LocalForage): Promise<SyncTask[]> {
  const value = await store.getItem<SyncTask[]>('queue');
  return Array.isArray(value) ? value : [];
}

function ownerTasks(tasks: SyncTask[], ownerId: string) {
  return tasks.filter(task => (task.ownerId || 'anonymous') === ownerId);
}

async function readActiveOwnerQueue(store: LocalForage, ownerId: string): Promise<SyncTask[]> {
  const all = await readStoredQueue(store);
  const cutoff = Date.now() - OFFLINE_QUEUE_TTL_MS;
  const expired = all.some(task => (task.ownerId || 'anonymous') === ownerId && task.timestamp < cutoff);
  const validAll = expired
    ? all.filter(task => (task.ownerId || 'anonymous') !== ownerId || task.timestamp >= cutoff)
    : all;
  if (expired) {
    await store.setItem('queue', validAll);
  }
  return ownerTasks(validAll, ownerId);
}

async function readQueue(ownerId = getActiveOwnerId()): Promise<SyncTask[]> {
  return readActiveOwnerQueue(syncQueueStore, ownerId);
}

async function writeOwnerQueue(store: LocalForage, ownerId: string, tasks: SyncTask[]) {
  const existing = await readStoredQueue(store);
  const otherOwners = existing.filter(task => (task.ownerId || 'anonymous') !== ownerId);
  await store.setItem('queue', [...otherOwners, ...tasks]);
}

function normalizeTask(task: SyncTask): SyncTask {
  return {
    ...task,
    ownerId: task.ownerId || 'anonymous',
    resource: task.resource || getResource(task.endpoint),
    status: task.status || 'pending',
    payload: task.payload && typeof task.payload === 'object' ? task.payload : {},
  };
}

export const syncService = {
  getCurrentOwnerId: getActiveOwnerId,

  saveCatalogLocally: async (products: Product[], ownerId = getActiveOwnerId()) => {
    await catalogStore.setItem(`products:${ownerId}`, products);
  },

  getCatalogLocally: async (ownerId = getActiveOwnerId()): Promise<Product[]> => {
    return (await catalogStore.getItem<Product[]>(`products:${ownerId}`)) ?? [];
  },

  clearCatalogLocally: async (ownerId = getActiveOwnerId()) => {
    await catalogStore.removeItem(`products:${ownerId}`);
  },

  saveCustomersLocally: async (customers: CustomerAccount[], ownerId = getActiveOwnerId()) => {
    await customerStore.setItem(`customers:${ownerId}`, customers);
  },

  getCustomersLocally: async (ownerId = getActiveOwnerId()): Promise<CustomerAccount[]> => {
    return (await customerStore.getItem<CustomerAccount[]>(`customers:${ownerId}`)) ?? [];
  },

  clearCustomersLocally: async (ownerId = getActiveOwnerId()) => {
    await customerStore.removeItem(`customers:${ownerId}`);
  },

  savePendingInvoicesLocally: async <T>(
    customerId: string,
    items: T[],
    ownerId = getActiveOwnerId(),
    updatedAt = Date.now()
  ): Promise<number> => {
    const key = `pending:${ownerId}:${customerId.trim().toUpperCase()}`;
    await pendingInvoicesStore.setItem<CachedSnapshot<T>>(key, { items, updatedAt });
    return updatedAt;
  },

  getPendingInvoicesLocally: async <T>(
    customerId: string,
    ownerId = getActiveOwnerId()
  ): Promise<CachedSnapshot<T> | null> => {
    const key = `pending:${ownerId}:${customerId.trim().toUpperCase()}`;
    const stored = await pendingInvoicesStore.getItem<CachedSnapshot<T>>(key);
    if (!stored || !Array.isArray(stored.items) || typeof stored.updatedAt !== 'number') {
      return null;
    }
    return stored;
  },

  getPendingInvoicesTimestamps: async (
    ownerId = getActiveOwnerId()
  ): Promise<Record<string, { count: number; updatedAt: number }>> => {
    const prefix = `pending:${ownerId}:`;
    const keys = await pendingInvoicesStore.keys();
    const entries = await Promise.all(
      keys
        .filter(key => key.startsWith(prefix))
        .map(async key => {
          const customerId = key.slice(prefix.length);
          const snap = await pendingInvoicesStore.getItem<CachedSnapshot<unknown>>(key);
          return snap && Array.isArray(snap.items) && typeof snap.updatedAt === 'number'
            ? ([customerId, { count: snap.items.length, updatedAt: snap.updatedAt }] as const)
            : null;
        })
    );
    const result: Record<string, { count: number; updatedAt: number }> = {};
    for (const entry of entries) {
      if (entry) result[entry[0]] = entry[1];
    }
    return result;
  },

  clearPendingInvoicesLocally: async (ownerId = getActiveOwnerId()) => {
    const prefix = `pending:${ownerId}:`;
    const keys = await pendingInvoicesStore.keys();
    await Promise.all(
      keys
        .filter(key => key.startsWith(prefix))
        .map(key => pendingInvoicesStore.removeItem(key))
    );
  },

  enqueueRequest: async (endpoint: string, options: RequestInit, ownerId = getActiveOwnerId()): Promise<SyncTask> => {
    const method = options.method?.toUpperCase();
    if (!method || !['POST', 'PUT', 'PATCH'].includes(method)) {
      throw new Error('Las operaciones offline deben usar POST, PUT o PATCH.');
    }
    if (typeof options.body !== 'string' || options.body.trim().length === 0) {
      throw new Error('La operación offline requiere un cuerpo JSON.');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(options.body);
    } catch {
      throw new Error('La operación offline requiere un cuerpo JSON válido.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('La operación offline requiere un objeto JSON.');
    }

    const resource = getResource(endpoint);
    const queue = (await readStoredQueue(syncQueueStore)).map(normalizeTask);
    const payload = parsed as JsonRecord;
    const duplicate = queue.find(task => task.ownerId === ownerId && task.endpoint === endpoint && task.method === method && JSON.stringify(task.payload) === JSON.stringify(payload));
    if (duplicate) return duplicate;

    const isUpdate = method === 'PUT' || method === 'PATCH';
    const compacted = isUpdate
      ? queue.filter(task => !(task.ownerId === ownerId && task.endpoint === endpoint && (task.method === 'PUT' || task.method === 'PATCH')))
      : queue;
    const task: SyncTask = {
      id: crypto.randomUUID(),
      endpoint,
      method: method as SyncTask['method'],
      payload,
      timestamp: Date.now(),
      attempts: 0,
      ownerId,
      resource,
      status: 'pending',
    };
    await syncQueueStore.setItem('queue', [...compacted, task]);
    notifyQueueUpdated();
    return task;
  },

  getQueue: readQueue,

  getFailedQueue: async (ownerId = getActiveOwnerId()): Promise<SyncTask[]> => {
    return (await readActiveOwnerQueue(failedQueueStore, ownerId)).map(normalizeTask);
  },

  clearQueue: async (ownerId = getActiveOwnerId()) => {
    await writeOwnerQueue(syncQueueStore, ownerId, []);
    notifyQueueUpdated();
  },

  discardFailed: async (taskId?: string, ownerId = getActiveOwnerId()) => {
    const failed = await readStoredQueue(failedQueueStore);
    const remaining = failed.filter(task => (task.ownerId || 'anonymous') !== ownerId || (taskId && task.id !== taskId));
    await failedQueueStore.setItem('queue', remaining);
    notifyQueueUpdated();
  },

  retryFailed: async (taskId?: string, ownerId = getActiveOwnerId()) => {
    const failed = (await readStoredQueue(failedQueueStore)).map(normalizeTask);
    const retryable = failed.filter(task => task.ownerId === ownerId && (!taskId || task.id === taskId));
    const remainingFailed = failed.filter(task => task.ownerId !== ownerId || (taskId ? task.id !== taskId : false));
    const pending = await readStoredQueue(syncQueueStore);
    const restored = retryable.map(task => ({ ...task, attempts: 0, status: 'pending' as const, lastError: undefined, lastStatus: undefined }));
    await syncQueueStore.setItem('queue', [...pending, ...restored]);
    await failedQueueStore.setItem('queue', remainingFailed);
    notifyQueueUpdated();
  },

  processQueue: async (apiCallback: (endpoint: string, options: ApiRequestOptions) => Promise<unknown>, ownerId = getActiveOwnerId()): Promise<QueueResult> => {
    if (inFlightSyncPromise && inFlightSyncOwnerId === ownerId) {
      return inFlightSyncPromise;
    }

    const executeForOwner = async (): Promise<QueueResult> => {
      const queue = (await readQueue(ownerId)).map(normalizeTask);
      const snapshotIds = new Set(queue.map(t => t.id));
      const remaining: SyncTask[] = [];
      const failedAll = (await readStoredQueue(failedQueueStore)).map(normalizeTask);
      const failedOwner = ownerTasks(failedAll, ownerId);
      let authExpired = false;
      let processed = 0;

      for (let index = 0; index < queue.length; index += 1) {
        const task = queue[index];
        try {
          const isCollectionUpload = task.resource === 'collections' && task.method === 'POST';
          const res = await apiCallback(task.endpoint, {
            method: task.method,
            headers: { 'X-Sync-Replay': '1' },
            body: JSON.stringify(task.payload),
            ...(isCollectionUpload ? { timeoutMs: COBROS_SYNC_TIMEOUT_MS } : {}),
          });
          // Defensa en profundidad: si el callback devolvió encolado offline en vez de enviar al servidor, conservar en cola.
          if (res && typeof res === 'object' && '_offlineQueued' in res && (res as { _offlineQueued?: boolean })._offlineQueued) {
            remaining.push(...queue.slice(index));
            break;
          }
          processed += 1;
        } catch (caught) {
          const status = typeof caught === 'object' && caught !== null && 'status' in caught && typeof caught.status === 'number'
            ? caught.status
            : undefined;
          if (status === 401) {
            authExpired = true;
            remaining.push(...queue.slice(index));
            break;
          }
          const errMessage = caught instanceof Error ? caught.message : 'Error desconocido';
          const isInProgressConflict = status === 409 && /en proceso/i.test(errMessage);
          // Si cayó la red, hubo rate limit (429) o el cobro sigue en proceso (409 transitorio), conservar pendiente sin quemar reintentos.
          if (!navigator.onLine || status === 429 || isInProgressConflict) {
            remaining.push(...queue.slice(index));
            break;
          }
          const nextTask: SyncTask = {
            ...task,
            attempts: task.attempts + 1,
            status: 'pending',
            lastError: errMessage,
            lastStatus: status,
          };
          const isPermanentClientError = status === 400 || status === 403 || status === 404 || status === 409 || status === 422;
          if (isPermanentClientError || nextTask.attempts >= 3) {
            failedOwner.push({ ...nextTask, status: 'failed' });
          } else {
            remaining.push(nextTask);
          }
        }
      }

      // Conservar cualquier tarea nueva encolada mientras esta sincronización estaba en vuelo.
      const latestOwnerQueue = (await readQueue(ownerId)).map(normalizeTask);
      const newlyAdded = latestOwnerQueue.filter(t => !snapshotIds.has(t.id));
      const finalOwnerPending = [...remaining, ...newlyAdded];

      await writeOwnerQueue(syncQueueStore, ownerId, finalOwnerPending);
      const otherFailed = failedAll.filter(task => (task.ownerId || 'anonymous') !== ownerId);
      await failedQueueStore.setItem('queue', [...otherFailed, ...failedOwner]);
      notifyQueueUpdated();
      return { processed, pending: finalOwnerPending.length, failed: failedOwner.length, authExpired };
    };

    const runPromise = inFlightSyncPromise
      ? inFlightSyncPromise.catch(() => undefined).then(() => executeForOwner())
      : executeForOwner();

    inFlightSyncOwnerId = ownerId;
    inFlightSyncPromise = runPromise;

    try {
      return await runPromise;
    } finally {
      if (inFlightSyncPromise === runPromise) {
        inFlightSyncPromise = null;
        inFlightSyncOwnerId = null;
      }
    }
  },
};
