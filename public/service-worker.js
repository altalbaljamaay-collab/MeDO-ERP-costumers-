/* ============================================================================
 * MeDo ERP (ميدو ارب) — Offline-First Service Worker
 * - Cache-First for static assets
 * - Network-First with cache fallback for navigation & GET requests
 * - Intercepts failed/offline POST requests to /rest/v1/rpc/post_ar_recovery_settlement
 *   and stores them in IndexedDB (medo_ar_sw_outbox_db / recovery_outbox)
 * - Background Sync ('medo-ar-recovery-sync') + online event + manual TRIGGER_MEDO_AR_SYNC
 * - Always broadcasts MEDO_AR_QUEUED_OFFLINE and MEDO_AR_SYNC_COMPLETE
 * ============================================================================ */

const STATIC_CACHE = 'medo-ar-static-v1';
const RUNTIME_CACHE = 'medo-ar-runtime-v1';
const OUTBOX_DB_NAME = 'medo_ar_sw_outbox_db';
const OUTBOX_DB_VERSION = 1;
const OUTBOX_STORE = 'recovery_outbox';
const SYNC_TAG = 'medo-ar-recovery-sync';
const RPC_PATH_FRAGMENT = '/rest/v1/rpc/post_ar_recovery_settlement';

const PRECACHE_URLS = [
  '/',
  '/manifest.json',
  '/icons/icon.svg',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
];

function openOutboxDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OUTBOX_DB_NAME, OUTBOX_DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        const store = db.createObjectStore(OUTBOX_STORE, { keyPath: 'id' });
        store.createIndex('tenant_slug', 'tenant_slug', { unique: false });
        store.createIndex('created_at', 'created_at', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function putOutboxItem(item) {
  const db = await openOutboxDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE, 'readwrite');
    tx.objectStore(OUTBOX_STORE).put(item);
    tx.oncomplete = () => {
      db.close();
      resolve(item);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function getAllOutboxItems() {
  const db = await openOutboxDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE, 'readonly');
    const req = tx.objectStore(OUTBOX_STORE).getAll();
    req.onsuccess = () => {
      db.close();
      resolve(req.result || []);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

async function deleteOutboxItem(id) {
  const db = await openOutboxDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE, 'readwrite');
    tx.objectStore(OUTBOX_STORE).delete(id);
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

async function broadcastMessage(payload) {
  try {
    const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
    clients.forEach((client) => client.postMessage(payload));
  } catch (_) {
    // Ignore broadcast failures when no clients are attached
  }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('medo-ar-sync-channel');
      ch.postMessage(payload);
      ch.close();
    }
  } catch (_) {
    // Ignore BroadcastChannel unavailability
  }
}

async function flushOutboxQueue() {
  let synced = 0;
  let failed = 0;
  let remaining = 0;

  try {
    const items = await getAllOutboxItems();
    for (const item of items) {
      // Items marked with remoteUrl are replayed via fetch; local-only items are flushed by client listener
      if (!item.url || !item.url.startsWith('http')) {
        remaining += 1;
        continue;
      }
      try {
        const res = await fetch(item.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(item.headers || {}),
          },
          body: JSON.stringify(item.payload),
        });
        if (res.ok || res.status === 409) {
          await deleteOutboxItem(item.id);
          synced += 1;
        } else {
          failed += 1;
          remaining += 1;
        }
      } catch (_) {
        failed += 1;
        remaining += 1;
      }
    }
  } finally {
    // Always emit MEDO_AR_SYNC_COMPLETE on flush completion
    await broadcastMessage({
      type: 'MEDO_AR_SYNC_COMPLETE',
      synced,
      failed,
      remaining,
      completedAt: new Date().toISOString(),
    });
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== STATIC_CACHE && k !== RUNTIME_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Intercept POST requests to post_ar_recovery_settlement RPC
  if (request.method === 'POST' && url.pathname.includes(RPC_PATH_FRAGMENT)) {
    event.respondWith(
      (async () => {
        const clonedReq = request.clone();
        try {
          const response = await fetch(request);
          return response;
        } catch (networkErr) {
          let payload = {};
          try {
            payload = await clonedReq.json();
          } catch (_) {
            payload = {};
          }
          const tenantSlug =
            clonedReq.headers.get('x-tenant-slug') ||
            payload.p_tenant_slug ||
            'badr-main';
          const outboxItem = {
            id: payload.p_idempotency_key || `sw-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            tenant_slug: tenantSlug,
            url: request.url,
            headers: {
              'x-tenant-slug': tenantSlug,
              ...(clonedReq.headers.get('apikey') ? { apikey: clonedReq.headers.get('apikey') } : {}),
              ...(clonedReq.headers.get('authorization') ? { authorization: clonedReq.headers.get('authorization') } : {}),
            },
            payload,
            status: 'PENDING',
            created_at: new Date().toISOString(),
            reason: 'OFFLINE_INTERCEPTED',
          };
          await putOutboxItem(outboxItem);
          if (self.registration && 'sync' in self.registration) {
            try {
              await self.registration.sync.register(SYNC_TAG);
            } catch (_) {
              // Background sync may not be supported on all browsers (e.g., iOS Safari)
            }
          }
          await broadcastMessage({
            type: 'MEDO_AR_QUEUED_OFFLINE',
            item: outboxItem,
            tenantSlug,
          });
          return new Response(
            JSON.stringify({
              status: 'QUEUED_OFFLINE',
              outbox_id: outboxItem.id,
              tenant_slug: tenantSlug,
            }),
            {
              status: 202,
              headers: { 'Content-Type': 'application/json' },
            }
          );
        }
      })()
    );
    return;
  }

  if (request.method !== 'GET') return;

  // Navigation requests: Network-First with cache fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(RUNTIME_CACHE).then((c) => c.put(request, copy));
          return res;
        })
        .catch(() => caches.match(request).then((m) => m || caches.match('/')))
    );
    return;
  }

  // Static assets: Cache-First with network fill
  const isStaticAsset =
    url.origin === self.location.origin &&
    /\.(js|css|svg|png|jpg|jpeg|webp|woff2?|json|ico)$/i.test(url.pathname);

  if (isStaticAsset) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(STATIC_CACHE).then((c) => c.put(request, copy));
            }
            return res;
          })
          .catch(() => caches.match('/icons/icon.svg'));
      })
    );
    return;
  }

  // Other GET requests: Network-First with runtime cache fallback
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(RUNTIME_CACHE).then((c) => c.put(request, copy));
          }
          return res;
        })
        .catch(() => caches.match(request))
    );
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag === SYNC_TAG) {
    event.waitUntil(flushOutboxQueue());
  }
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'TRIGGER_MEDO_AR_SYNC') {
    event.waitUntil(flushOutboxQueue());
  }
});
