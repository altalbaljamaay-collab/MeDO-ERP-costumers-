import type { OutboxRecord, SettlementRpcPayload } from '../types/erp';
import { getSupabaseRpcUrl, isSupabaseConfigured } from './supabaseClient';

export const OUTBOX_DB_NAME = 'medo_ar_sw_outbox_db';
export const OUTBOX_DB_VERSION = 1;
export const OUTBOX_STORE_NAME = 'recovery_outbox';
export const SYNC_CHANNEL_NAME = 'medo-ar-sync-channel';
export const SYNC_TAG = 'medo-ar-recovery-sync';

export interface SyncCompleteDetail {
  synced: number;
  failed: number;
  remaining: number;
  completedAt: string;
}

type OutboxEventCallback = (event: {
  type: 'MEDO_AR_QUEUED_OFFLINE' | 'MEDO_AR_SYNC_COMPLETE';
  detail?: SyncCompleteDetail | { item: OutboxRecord; tenantSlug: string };
}) => void;

function openOutboxDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OUTBOX_DB_NAME, OUTBOX_DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(OUTBOX_STORE_NAME)) {
        const store = db.createObjectStore(OUTBOX_STORE_NAME, { keyPath: 'id' });
        store.createIndex('tenant_slug', 'tenant_slug', { unique: false });
        store.createIndex('created_at', 'created_at', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function emitLocalBroadcast(
  type: 'MEDO_AR_QUEUED_OFFLINE' | 'MEDO_AR_SYNC_COMPLETE',
  payload: Record<string, unknown>,
) {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      ch.postMessage({ type, ...payload });
      ch.close();
    }
  } catch {
    // Ignore when BroadcastChannel is unsupported
  }
  window.dispatchEvent(new CustomEvent(type, { detail: payload }));
}

export async function enqueueOutboxSettlement(
  payload: SettlementRpcPayload,
  tenantSlug: string,
  customerName?: string,
  reason = 'OFFLINE_QUEUE',
): Promise<OutboxRecord> {
  const db = await openOutboxDatabase();
  const rpcUrl = getSupabaseRpcUrl();
  const record: OutboxRecord = {
    id: payload.p_idempotency_key,
    tenant_slug: tenantSlug,
    customer_name: customerName,
    url: rpcUrl ?? undefined,
    headers: {
      'x-tenant-slug': tenantSlug,
    },
    payload,
    status: 'PENDING',
    created_at: new Date().toISOString(),
    reason,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE_NAME, 'readwrite');
    tx.objectStore(OUTBOX_STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });

  // Register background sync if available
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const syncReg = reg as ServiceWorkerRegistration & {
        sync?: { register: (tag: string) => Promise<void> };
      };
      if (syncReg.sync) {
        await syncReg.sync.register(SYNC_TAG);
      }
    } catch {
      // Fallback handled by online event + manual sync
    }
  }

  emitLocalBroadcast('MEDO_AR_QUEUED_OFFLINE', { item: record, tenantSlug });
  return record;
}

export async function getPendingOutboxItems(tenantSlug?: string): Promise<OutboxRecord[]> {
  try {
    const db = await openOutboxDatabase();
    return await new Promise<OutboxRecord[]>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE_NAME, 'readonly');
      const req = tx.objectStore(OUTBOX_STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const items = (req.result as OutboxRecord[]) || [];
        const filtered = tenantSlug
          ? items.filter((item) => item.tenant_slug === tenantSlug)
          : items;
        filtered.sort((a, b) => a.created_at.localeCompare(b.created_at));
        resolve(filtered);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return [];
  }
}

export async function getPendingOutboxCount(tenantSlug?: string): Promise<number> {
  const items = await getPendingOutboxItems(tenantSlug);
  return items.length;
}

export async function removeOutboxItem(id: string): Promise<void> {
  const db = await openOutboxDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE_NAME, 'readwrite');
    tx.objectStore(OUTBOX_STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

/**
 * Triggers immediate outbox synchronization without reloading the page.
 * Notifies the Service Worker (TRIGGER_MEDO_AR_SYNC) AND flushes queued items
 * via the supplied processor function (which posts to Supabase RPC or the
 * local atomic IndexedDB ledger engine). Always emits MEDO_AR_SYNC_COMPLETE.
 */
export async function triggerImmediateOutboxSync(
  tenantSlug?: string,
  processor?: (item: OutboxRecord) => Promise<void>,
): Promise<SyncCompleteDetail> {
  let synced = 0;
  let failed = 0;

  try {
    // 1. Signal active Service Worker if registered
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller && isSupabaseConfigured()) {
      navigator.serviceWorker.controller.postMessage({ type: 'TRIGGER_MEDO_AR_SYNC' });
    }

    // 2. Directly flush items via processor so sync works deterministically offline/online
    const items = await getPendingOutboxItems(tenantSlug);
    for (const item of items) {
      if (!processor) break;
      try {
        await processor(item);
        await removeOutboxItem(item.id);
        synced += 1;
      } catch {
        failed += 1;
      }
    }
  } finally {
    const remaining = await getPendingOutboxCount(tenantSlug);
    const summary: SyncCompleteDetail = {
      synced,
      failed,
      remaining,
      completedAt: new Date().toISOString(),
    };
    emitLocalBroadcast('MEDO_AR_SYNC_COMPLETE', summary as unknown as Record<string, unknown>);
    return summary;
  }
}

export function subscribeOutboxEvents(callback: OutboxEventCallback): () => void {
  const onChannelMessage = (event: MessageEvent) => {
    const type = event.data?.type;
    if (type === 'MEDO_AR_QUEUED_OFFLINE' || type === 'MEDO_AR_SYNC_COMPLETE') {
      callback({ type, detail: event.data });
    }
  };

  const onSwMessage = (event: MessageEvent) => {
    const type = event.data?.type;
    if (type === 'MEDO_AR_QUEUED_OFFLINE' || type === 'MEDO_AR_SYNC_COMPLETE') {
      callback({ type, detail: event.data });
    }
  };

  const onQueuedCustom = (e: Event) => {
    callback({
      type: 'MEDO_AR_QUEUED_OFFLINE',
      detail: (e as CustomEvent).detail,
    });
  };

  const onCompleteCustom = (e: Event) => {
    callback({
      type: 'MEDO_AR_SYNC_COMPLETE',
      detail: (e as CustomEvent).detail,
    });
  };

  let ch: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    ch.addEventListener('message', onChannelMessage);
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', onSwMessage);
  }
  window.addEventListener('MEDO_AR_QUEUED_OFFLINE', onQueuedCustom);
  window.addEventListener('MEDO_AR_SYNC_COMPLETE', onCompleteCustom);

  return () => {
    if (ch) {
      ch.removeEventListener('message', onChannelMessage);
      ch.close();
    }
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    }
    window.removeEventListener('MEDO_AR_QUEUED_OFFLINE', onQueuedCustom);
    window.removeEventListener('MEDO_AR_SYNC_COMPLETE', onCompleteCustom);
  };
}
