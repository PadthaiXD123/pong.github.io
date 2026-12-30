const CACHE_VERSION = 'shiba-wallet-v1.0.0';
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

// ไฟล์หลักของแอปที่ต้องแคชไว้ใช้งานแบบ Offline-First ทันที
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

// โดเมน CDN ที่ใช้แสดงผล UI / กราฟ / ไอคอน / ฟอนต์ (แคชไว้ให้เปิดออฟไลน์ได้สวยงาม 100%)
const CACHEABLE_CDN_HOSTS = [
  'cdn.tailwindcss.com',
  'unpkg.com',
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(async (cache) => {
      // แคชทีละไฟล์เพื่อป้องกันกรณีบางไฟล์โหลดช้าแล้วทำให้ install ล้มเหลวทั้งหมด
      await Promise.allSettled(
        PRECACHE_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' }))
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== STATIC_CACHE && key !== RUNTIME_CACHE)
          .map((oldKey) => caches.delete(oldKey))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // 1. ห้ามแคชการเรียกใช้งาน Google Gemini API หรือคำสั่งที่ไม่ใช่ GET เด็ดขาด
  if (
    request.method !== 'GET' ||
    url.hostname.includes('generativelanguage.googleapis.com')
  ) {
    return;
  }

  // 2. กรณีเปิดหน้าเว็บ (Navigation Request) -> Network First พร้อม Fallback เป็น index.html จาก Cache
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((networkResp) => {
          const clone = networkResp.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put('./index.html', clone));
          return networkResp;
        })
        .catch(async () => {
          const cachedIndex =
            (await caches.match(request)) ||
            (await caches.match('./index.html')) ||
            (await caches.match('./'));
          return cachedIndex;
        })
    );
    return;
  }

  // 3. ไฟล์ภายในโปรเจกต์เดียวกัน (Same-Origin) -> Stale-While-Revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cachedResp) => {
        const fetchPromise = fetch(request)
          .then((networkResp) => {
            if (networkResp && networkResp.status === 200) {
              const clone = networkResp.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
            }
            return networkResp;
          })
          .catch(() => cachedResp);

        return cachedResp || fetchPromise;
      })
    );
    return;
  }

  // 4. ไลบรารีและฟอนต์จาก CDN -> Cache First แล้วอัปเดตเบื้องหลัง (ให้เปิดแอปตอนไม่มีเน็ตได้ครบทุกไอคอนและกราฟ)
  if (CACHEABLE_CDN_HOSTS.some((host) => url.hostname.includes(host))) {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then(async (cache) => {
        const cachedResp = await cache.match(request);
        const networkPromise = fetch(request)
          .then((networkResp) => {
            if (networkResp && (networkResp.status === 200 || networkResp.type === 'opaque')) {
              cache.put(request, networkResp.clone());
            }
            return networkResp;
          })
          .catch(() => cachedResp);

        return cachedResp || networkPromise;
      })
    );
  }
});

// รองรับการสั่งอัปเดต Service Worker ทันทีจากหน้าเว็บ
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
