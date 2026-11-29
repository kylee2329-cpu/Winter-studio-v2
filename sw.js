/* sw.js — 겨울 스튜디오 디지털 액자
   오프라인(앱 셸) + PWA 설치 지원 · *.github.io 공유 오리진에서 안전하도록 스코프 한정
   - 이 앱의 캐시(CACHE_PREFIX)만 다룬다. 이웃 앱 캐시는 절대 지우지 않는다.
   - 캐시 조회는 반드시 이 앱 캐시(cache.match)만 사용한다(오리진 전역 caches.match 금지).
   - 오프라인 시 캐시된 index는 '같은 스코프의 내비게이션'에만 제공한다.
   - 런타임 캐시는 고정된 앱 셸(CORE)로 한정한다(비핵심 GET은 캐시하지 않음). */
var CACHE_PREFIX = 'ws2-fs-';
var CACHE = CACHE_PREFIX + 'v2';

/* 이 서비스 워커가 놓인 디렉터리 = 앱 스코프 */
var SCOPE = new URL('./', self.location.href).href;

/* 고정 앱 셸(상대 경로 → 스코프 기준으로 해석됨) */
var CORE = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './js/scene.js',
  './js/music.js',
  './js/app.js',
  './assets/audio/tracks.js',
  './assets/office.jpg',
  './assets/plate.jpg',
  './assets/glass-mask.png',
  './assets/trees.png',
  './assets/vine.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png'
];

function startsWith(s, p) { return s.lastIndexOf(p, 0) === 0; }

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return c.addAll(CORE).catch(function () { });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        /* 이 앱의 '이전 버전' 캐시만 삭제. 이웃 앱(다른 prefix) 캐시는 건드리지 않는다. */
        if (k !== CACHE && startsWith(k, CACHE_PREFIX)) {
          return caches.delete(k);
        }
        return null;
      }));
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') { return; }

  var url;
  try { url = new URL(req.url); } catch (err) { return; }

  /* 다른 오리진(날씨 API 등)·다른 앱 스코프는 손대지 않고 그대로 통과 */
  if (url.origin !== self.location.origin) { return; }
  if (!startsWith(url.href, SCOPE)) { return; }

  /* 같은 스코프의 내비게이션: 네트워크 우선, 오프라인이면 캐시된 index 제공 */
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).catch(function () {
        return caches.open(CACHE).then(function (c) {
          return c.match('./index.html').then(function (idx) {
            return idx || Response.error();
          });
        });
      })
    );
    return;
  }

  /* 그 외: 고정 앱 셸이면 캐시 우선, 아니면 네트워크 통과(비핵심 GET은 캐시하지 않음) */
  e.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(req).then(function (hit) {
        return hit || fetch(req);
      });
    })
  );
});
