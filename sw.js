// 인터넷이 빠르면 최신 버전, 느리거나 끊기면 2.5초 안에 마지막으로 본 버전을 보여준다.
// 저장본을 보여준 경우에도 최신 버전은 뒤에서 계속 받아 두고, 다 받으면 화면에 "새 버전" 알림을 띄운다.
// BUILD 는 배포할 때마다 바뀐다 → 브라우저가 sw.js 가 바뀐 걸 알고 새 버전을 미리 받아 둔다.
const BUILD = '8efd00480a';
const CACHE = 'honeymoon-v1';
const IMG = 'honeymoon-img-v1';   // 위키백과 요약·사진 (한 번 본 것은 오프라인에서도)
const IMG_MAX = 150;
const WAIT = 2500;                 // 보통: 2.5초 안에 못 받으면 저장본
const WAIT_FRESH = 45000;          // "새 버전 받기"를 눌렀을 때: 끝까지 기다림
const PAGE = new URL('./', self.location).href;
let pending = false;               // 저장본을 보여준 뒤 새 버전을 받아 둔 상태

const notify = async () => {
  const cs = await self.clients.matchAll({ type: 'window' });
  cs.forEach(cl => cl.postMessage({ type: 'hm-updated', build: BUILD }));
};

self.addEventListener('install', e => {
  self.skipWaiting();
  // 새 버전 설치 때 최신 페이지를 끝까지 받아서 저장 (실패해도 설치는 진행)
  e.waitUntil(caches.open(CACHE).then(async c => {
    try {
      const r = await fetch(PAGE, { cache: 'reload' });
      if (r.ok) await c.put(PAGE, r);
    } catch (_) {}
  }));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim().then(notify)));

self.addEventListener('message', e => {
  if (e.data && e.data.type === 'hm-check' && pending && e.source) e.source.postMessage({ type: 'hm-updated', build: BUILD });
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.endsWith('/sw.js')) return;   // 버전 확인용: 항상 네트워크
    return e.respondWith(sameOrigin(e, req, url));
  }
  if (/(^|\.)(wikipedia|wikimedia)\.org$/.test(url.hostname)) return e.respondWith(cacheFirst(req));
});

const stamp = r => r && (r.headers.get('etag') || r.headers.get('last-modified') || r.headers.get('content-length') || '');

async function sameOrigin(e, req, url) {
  const c = await caches.open(CACHE);
  const nav = req.mode === 'navigate';
  const key = nav ? PAGE : req;                     // 페이지는 주소(?fresh 등)와 상관없이 하나로 저장
  const cached = nav ? ((await c.match(PAGE)) || (await c.match(req, { ignoreSearch: true })))
                     : (await c.match(req, { ignoreSearch: true }));
  const fresh = nav && url.searchParams.has('fresh');
  let servedCache = false;

  const net = fetch(nav ? PAGE : req, { cache: 'no-store' }).then(async r => {
    if (r.ok) {
      const changed = cached && stamp(r) !== stamp(cached);
      await c.put(key, r.clone());
      if (nav && servedCache && changed) { pending = true; await notify(); }
    }
    return r;
  });
  e.waitUntil(net.then(() => {}, () => {}));

  if (!cached) return net.catch(() => Response.error());   // 처음 방문: 받을 때까지 기다림
  const timer = new Promise(res => setTimeout(() => res(null), fresh ? WAIT_FRESH : WAIT));
  const r = await Promise.race([net.catch(() => null), timer]);
  if (r && r.ok) { if (nav) pending = false; return r; }
  servedCache = true;
  return cached;
}

async function cacheFirst(req) {
  const c = await caches.open(IMG);
  const hit = await c.match(req);
  if (hit) return hit;
  try {
    const r = await fetch(req);
    if (r.ok || r.type === 'opaque') {
      await c.put(req, r.clone());
      const keys = await c.keys();
      for (let i = 0; i < keys.length - IMG_MAX; i++) await c.delete(keys[i]);
    }
    return r;
  } catch (_) {
    return Response.error();
  }
}
