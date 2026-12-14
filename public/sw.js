/* ▲ LE DUONG TREKKING V3.1.1 – Service Worker
 * - Cache App Shell & local Vite-bundled assets (CSS/JS/Fonts/Icons) để khởi động offline hoàn toàn.
 * - Chỉ cache tile OSM đã được người dùng xem qua, tuân thủ HTTP caching headers và LRU thực sự (giới hạn 800 tile).
 * - Không bulk-download, không cache trái phép tile Esri/OpenTopoMap.
 * - Không chạm tới IndexedDB hay OPFS (nơi chứa dữ liệu hành trình và gói PMTiles offline).
 */
const VERSION = 'v3.1.1';
const SHELL_CACHE = 'ldt-shell-' + VERSION;
const ASSET_CACHE = 'ldt-assets-' + VERSION;
const TILE_CACHE = 'ldt-osm-tiles-v1';
const TILE_LIMIT = 800;

const SHELL_FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

// Chỉ cache tile OSM chuẩn đã xem (không cache OpenTopoMap/Esri vượt quá HTTP cache của trình duyệt)
const OSM_TILE_HOST = /^(tile|[abc]\.tile)\.openstreetmap\.org$/;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await Promise.allSettled(SHELL_FILES.map((file) => shell.add(new Request(new URL(file, self.registration.scope), { cache: 'reload' }))));
    // Pre-cache Vite's fingerprinted JS/CSS assets during SW installation.
    // Without this, a user who installs the PWA and immediately goes offline
    // may get the HTML shell but miss the JS/CSS chunks required to start it.
    await precacheBuildAssets(shell);
  })());
});

async function precacheBuildAssets(shellCache) {
  const indexUrl = new URL('index.html', self.registration.scope);
  let indexResponse;
  try {
    indexResponse = await fetch(new Request(indexUrl.href, { cache: 'reload' }));
  } catch {
    return;
  }
  if (!indexResponse.ok) return;

  await shellCache.put(indexUrl.href, indexResponse.clone());
  const html = await indexResponse.text();
  const refs = [...html.matchAll(/(?:src|href)\s*=\s*["']([^"']*\/assets\/[^"']+)["']/gi)].map((m) => m[1]);
  const assetCache = await caches.open(ASSET_CACHE);
  const assetUrls = new Set();
  for (const ref of refs) {
    const url = new URL(ref, indexUrl);
    if (url.origin === self.location.origin && url.pathname.includes('/assets/')) assetUrls.add(url.href);
  }

  const cssEntries = [];
  await Promise.allSettled([...assetUrls].map(async (url) => {
    const response = await fetch(new Request(url, { cache: 'reload' }));
    if (!response.ok || response.type === 'opaque') return;
    await assetCache.put(url, response.clone());
    if (url.endsWith('.css')) cssEntries.push({ url, text: await response.text() });
  }));

  // Vite CSS may reference local Font Awesome/font files not linked directly by index.html.
  const fontUrls = new Set();
  for (const entry of cssEntries) {
    for (const match of entry.text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) {
      const ref = match[1];
      if (!ref || /^(data:|https?:|blob:|#)/i.test(ref)) continue;
      const url = new URL(ref, entry.url);
      if (url.origin === self.location.origin && url.pathname.includes('/assets/')) fontUrls.add(url.href);
    }
  }
  await Promise.allSettled([...fontUrls].map(async (url) => {
    const response = await fetch(new Request(url, { cache: 'reload' }));
    if (response.ok && response.type !== 'opaque') await assetCache.put(url, response);
  }));
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [SHELL_CACHE, ASSET_CACHE, TILE_CACHE];
    for (const key of await caches.keys()) {
      if (!keep.includes(key)) {
        await caches.delete(key);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (OSM_TILE_HOST.test(url.hostname)) {
    event.respondWith(handleOsmTile(req));
    return;
  }

  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate') {
      event.respondWith(handleNavigation(req));
    } else if (url.pathname.includes('/assets/')) {
      event.respondWith(handleImmutableAsset(req));
    } else {
      event.respondWith(handleStaticFile(req));
    }
  }
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (val) => { clearTimeout(timer); resolve(val); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

async function handleNavigation(req) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await withTimeout(fetch(req), 4000);
    if (res.ok) {
      await cache.put('index.html', res.clone());
    }
    return res;
  } catch {
    return (await cache.match('index.html')) || (await cache.match('./')) || Response.error();
  }
}

async function handleImmutableAsset(req) {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) await cache.put(req, res.clone());
    return res;
  } catch {
    return Response.error();
  }
}

async function handleStaticFile(req) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) await cache.put(req, res.clone());
    return res;
  } catch {
    return Response.error();
  }
}

async function handleOsmTile(req) {
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(req.url);
  if (hit) {
    const storedAt = Number(hit.headers.get('X-LDT-Stored-At')) || Date.parse(hit.headers.get('Date') || '') || 0;
    const ttl = Number(hit.headers.get('X-LDT-TTL-MS')) || (7 * 24 * 60 * 60 * 1000);
    if (storedAt && Date.now() - storedAt <= ttl) {
      // LRU promotion: xóa và ghi lại để đẩy mục vừa dùng xuống cuối hàng đợi
      await cache.delete(req.url);
      await cache.put(req.url, hit.clone());
      return hit;
    }
    await cache.delete(req.url);
  }

  try {
    const res = await fetch(req);
    if (res.ok && res.type !== 'opaque') {
      const cc = res.headers.get('Cache-Control') || '';
      const noStore = /(?:^|,)\s*no-store\b/i.test(cc);
      const noCache = /(?:^|,)\s*no-cache\b/i.test(cc);
      const maxAge = cc.match(/(?:^|,)\s*max-age=(\d+)/i);
      const expiresAt = Date.parse(res.headers.get('Expires') || '');
      const serverDate = Date.parse(res.headers.get('Date') || '') || Date.now();
      let ttlMs = maxAge
        ? Number(maxAge[1]) * 1000
        : (Number.isFinite(expiresAt) ? Math.max(0, expiresAt - serverDate) : 7 * 24 * 60 * 60 * 1000);
      if (noCache) ttlMs = 0;

      if (!noStore && ttlMs > 0) {
        const headers = new Headers(res.headers);
        headers.set('X-LDT-Stored-At', String(Date.now()));
        headers.set('X-LDT-TTL-MS', String(ttlMs));
        const stored = new Response(await res.clone().blob(), {
          status: res.status,
          statusText: res.statusText,
          headers
        });
        await cache.put(req.url, stored);
        await trimLruCache(cache, TILE_LIMIT);
      }
    }
    return res;
  } catch {
    return new Response('', { status: 504, statusText: 'Offline: tile OSM này chưa có trong cache' });
  }
}

async function trimLruCache(cache, limit) {
  const keys = await cache.keys();
  const excess = keys.length - limit;
  for (let i = 0; i < excess; i++) {
    await cache.delete(keys[i]);
  }
}
