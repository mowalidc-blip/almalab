/* ============================================================================
   الملعب — Service Worker
   ----------------------------------------------------------------------------
   وظيفتين بس:
   1) يخلي الموقع يفتح من غير نت (app shell + صفحات اتزارت قبل كده).
   2) يستقبل إشعارات الويب من الـ Worker ويعرضها، ويفتح صفحة المباراة لما
      القارئ يدوس على الإشعار.

   مفيش أي تخزين لطلبات /api/ — النتائج لازم تفضل لايف.
   ========================================================================== */
importScripts('/assets/pwa-config.js');

const CFG = self.ALMALAB_PWA || {};
const VERSION = 'almalab-sw-v1';
const SHELL_CACHE = VERSION + '-shell';
const PAGE_CACHE = VERSION + '-pages';
const ASSET_CACHE = VERSION + '-assets';

const SHELL = [
  '/',
  '/index.html',
  '/offline.html',
  '/follow.html',
  '/assets/style.css',
  '/assets/pwa.css',
  '/assets/pwa-config.js',
  '/assets/pwa.js',
  '/manifest.webmanifest',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/badge-72.png'
];

const NAV_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // كل ملف لوحده: لو واحد ناقص (صفحة اتشالت مثلاً) الباقي يتخزن عادي
      await Promise.all(
        SHELL.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
        )
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, PAGE_CACHE, ASSET_CACHE]);
      const names = await caches.keys();
      await Promise.all(names.map((n) => (keep.has(n) ? null : caches.delete(n))));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'skip-waiting') self.skipWaiting();
  if (data.type === 'clear-caches') {
    event.waitUntil(caches.keys().then((ns) => Promise.all(ns.map((n) => caches.delete(n)))));
  }
});

function isCacheableAsset(url) {
  return (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/data/pwa/') ||
    url.pathname === '/manifest.webmanifest'
  );
}

async function networkFirst(request) {
  const cache = await caches.open(PAGE_CACHE);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), NAV_TIMEOUT_MS);
    const res = await fetch(request, { signal: controller.signal });
    clearTimeout(timer);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    const hit = (await cache.match(request)) || (await caches.match(request));
    if (hit) return hit;
    const shell = await caches.match('/index.html');
    if (shell) return shell;
    return new Response('مفيش نت ومفيش نسخة محفوظة من الصفحة دي.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(request);
  const network = fetch(request)
    .then((res) => {
      if (res && res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => null);
  return hit || (await network) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // الصور والخطوط الخارجية: سيبها للشبكة
  if (url.pathname.startsWith('/api/')) return; // لايف = مفيش كاش

  const isPage = request.mode === 'navigate' || request.destination === 'document' ||
    url.pathname.endsWith('.html') || url.pathname === '/';
  if (isPage) {
    event.respondWith(networkFirst(request));
    return;
  }
  if (isCacheableAsset(url)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

/* ---------------------------------------------------------------- الإشعارات */

function absolute(path) {
  if (!path) return '/';
  if (/^https?:\/\//i.test(path)) return path;
  const base = CFG.siteUrl || self.location.origin;
  return base.replace(/\/+$/, '') + (path.startsWith('/') ? path : '/' + path);
}

function parsePush(event) {
  if (!event.data) return null;
  try {
    const data = event.data.json();
    if (!data || typeof data !== 'object') throw new Error('bad');
    return data;
  } catch (err) {
    try {
      return { t: 'هدف جديد', b: event.data.text() };
    } catch (e) {
      return null;
    }
  }
}

// الإشعار ممكن يجي بشعار النادي مع الـpayload؛ بنستخدمه لو موجود وبس، وإلا الأيقونة الثابتة.
function pushImg(v, fallback) {
  const u = String(v || '').trim();
  return /^https?:\/\//i.test(u) ? u : fallback;
}

self.addEventListener('push', (event) => {
  const payload = parsePush(event);
  if (!payload) return;

  // الـ Worker بيبعت {m: matchId, u: url, g: [{t, b, s, tag}]}
  // ولو الهدف واحد ممكن يبعت الحقول على المستوى الأول.
  const goals = Array.isArray(payload.g) && payload.g.length ? payload.g : [payload];
  const matchUrl = payload.u || goals[0].u || '/';

  event.waitUntil(
    (async () => {
      for (const goal of goals) {
        const tag = goal.tag || 'alm-' + (payload.m || 'x') + '-' + (goal.s != null ? goal.s : 0);
        try {
          await self.registration.showNotification(String(goal.t || 'هدف جديد'), {
            body: String(goal.b || ''),
            dir: 'rtl',
            lang: 'ar',
            icon: pushImg(goal.i || goal.icon, '/assets/icons/icon-192.png'),
            badge: pushImg(goal.badge || goal.bd || goal.bdg, '/assets/icons/badge-72.png'),
            tag,
            renotify: true,
            requireInteraction: false,
            vibrate: [90, 40, 90],
            timestamp: Date.now(),
            data: { url: absolute(goal.u || matchUrl), match: payload.m || null, tag }
          });
        } catch (err) {
          /* إشعار واحد فشل ميفشّلش الباقي */
        }
      }
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  const data = event.notification.data || {};
  const target = absolute(data.url);
  event.notification.close();

  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of all) {
        const cu = new URL(client.url);
        if (cu.origin === self.location.origin) {
          try {
            await client.focus();
            if ('navigate' in client) {
              await client.navigate(target).catch(() => {});
            }
            return;
          } catch (err) {
            /* جرّب اللي بعده */
          }
        }
      }
      await self.clients.openWindow(target);
    })()
  );
});

/* ------------------------------------------------------- تجديد الاشتراك */

function idbGet(store, key) {
  return new Promise((resolve) => {
    try {
      const open = indexedDB.open('almalab-pwa', 1);
      open.onupgradeneeded = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      open.onerror = () => resolve(null);
      open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains('kv')) return resolve(null);
        const tx = db.transaction('kv', 'readonly');
        const req = tx.objectStore('kv').get(key);
        req.onsuccess = () => resolve(req.result == null ? null : req.result);
        req.onerror = () => resolve(null);
      };
    } catch (err) {
      resolve(null);
    }
  });
}

function b64urlToBytes(value) {
  const pad = value.length % 4 === 0 ? '' : '='.repeat(4 - (value.length % 4));
  const raw = atob((value + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

async function resubscribe() {
  const prefs = (await idbGet('kv', 'prefs')) || { c: [], t: [] };
  if (!prefs.c.length && !prefs.t.length) return;
  if (!CFG.vapidPublicKey || !CFG.workerUrl) return;
  const reg = self.registration;
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: b64urlToBytes(CFG.vapidPublicKey)
  });
  await fetch(CFG.workerUrl.replace(/\/+$/, '') + '/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON(), prefs })
  });
}

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        await resubscribe();
      } catch (err) {
        // لو فشل، الصفحة هتحاول تاني لما القارئ يفتحها
        const all = await self.clients.matchAll({ type: 'window' });
        all.forEach((c) => c.postMessage({ type: 'resubscribe-needed' }));
      }
    })()
  );
});
