// =============================================================
// sw.js — 서비스 워커 (오프라인 저장 담당)
// -------------------------------------------------------------
// 서비스 워커는 브라우저와 인터넷 사이에 서서, 앱이 파일을 달라고 할 때 대신 응답해 주는 작은 스크립트다.
// 한 번 열 때 앱 파일과 AI 파일을 폰에 저장해 두고, 인터넷이 없으면 저장해 둔 것으로 응답한다.
// → '홈 화면에 추가'한 볼따구를 비행기 모드에서도 열 수 있다.
//
// ■ 파일 종류별 방법
//   · 앱 파일(html·css·js·아이콘): '인터넷 먼저'. 고친 내용이 바로 보이게 늘 새로 받고, 받은 것을 저장해 둔다.
//     인터넷이 없거나 3.5초 안에 안 오면 저장해 둔 것을 쓴다.
//   · AI 파일(vendor/·models/, 약 19MB): '저장본 먼저'. 바뀌지 않는 큰 파일이라 한 번 받으면 다시 안 받는다.
//     → MediaPipe 나 모델 파일을 바꿀 때는 아래 AI_CACHE 의 번호(v1)를 올려야 새 파일을 받는다.
//   · 글꼴(Google Fonts): 쓴 글자 묶음만 저장해 두고 다음부터 저장본을 쓴다.
//
// ■ 사진은 여기를 거치지 않는다
//   사진은 인터넷 주소가 아니라 폰 안의 파일(blob)로만 다루기 때문에 서비스 워커가 볼 수도, 저장할 수도 없다.
// =============================================================

const APP_CACHE = 'bolttagu-app-v1';
const AI_CACHE = 'bolttagu-ai-v1';
const FONT_CACHE = 'bolttagu-font-v1';
const KEEP = [APP_CACHE, AI_CACHE, FONT_CACHE];

// 처음 설치할 때 미리 받아 둘 파일 (이 파일 위치 기준 경로)
const APP_FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/main.js',
  'js/ui.js',
  'js/stage.js',
  'js/photo-loader.js',
  'js/face-detector.js',
  'js/face-rig.js',
  'js/hair-segmenter.js',
  'js/manual-picker.js',
  'js/input.js',
  'js/physics.js',
  'js/mouth-link.js',
  'js/warp-field.js',
  'js/warp-renderer.js',
  'js/capture.js',
  'js/offline.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-192.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];
const AI_FILES = [
  'vendor/mediapipe/vision_bundle.mjs',
  'vendor/mediapipe/wasm/vision_wasm_internal.js',
  'vendor/mediapipe/wasm/vision_wasm_internal.wasm',
  'models/face_landmarker.task',
  'models/hair_segmenter.tflite',
];

const NETWORK_TIMEOUT = 3500; // 앱 파일: 이 시간 안에 인터넷 응답이 없으면 저장본을 쓴다 (와이파이가 약할 때)

// ---------- 설치: 파일 미리 받아 두기 ----------
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const app = await caches.open(APP_CACHE);
      await app.addAll(APP_FILES);
      // AI 파일은 이미 저장돼 있으면 건너뛴다 (sw.js 를 고칠 때마다 19MB 를 다시 받지 않게)
      const ai = await caches.open(AI_CACHE);
      for (const file of AI_FILES) {
        if (!(await ai.match(file))) await ai.add(file);
      }
      // 기다리지 않고 바로 새 버전으로 바꾼다
      await self.skipWaiting();
    })(),
  );
});

// ---------- 켜짐: 예전 버전 저장소 지우기 ----------
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith('bolttagu-') && !KEEP.includes(n)).map((n) => caches.delete(n)));
      await self.clients.claim(); // 지금 열린 화면도 바로 이 서비스 워커가 맡는다
    })(),
  );
});

// ---------- 파일 요청 가로채기 ----------
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return; // 받기 요청만 다룬다
  const url = new URL(req.url);

  // 글꼴
  if (url.origin === 'https://fonts.googleapis.com') {
    event.respondWith(staleWhileRevalidate(event, FONT_CACHE));
    return;
  }
  if (url.origin === 'https://fonts.gstatic.com') {
    event.respondWith(cacheFirst(req, FONT_CACHE));
    return;
  }
  if (url.origin !== self.location.origin) return; // 그 밖의 다른 사이트는 손대지 않는다

  // 이 앱 범위 밖(같은 github.io 의 다른 저장소 등)은 손대지 않는다
  if (!url.href.startsWith(self.registration.scope)) return;

  const rel = url.href.slice(self.registration.scope.length);
  if (rel.startsWith('vendor/') || rel.startsWith('models/')) {
    event.respondWith(cacheFirst(req, AI_CACHE));
    return;
  }
  event.respondWith(networkFirst(event));
});

/** 인터넷 먼저 → 실패하거나 늦으면 저장본 */
async function networkFirst(event) {
  const req = event.request;
  const cache = await caches.open(APP_CACHE);

  const network = fetch(req).then((res) => {
    if (res.ok) {
      // 주소 끝의 ?debug 같은 것은 빼고 저장 (같은 파일을 여러 벌 저장하지 않게)
      event.waitUntil(cache.put(stripSearch(req.url), res.clone()));
    }
    return res;
  });
  event.waitUntil(network.then(() => {}, () => {})); // 늦게 온 응답도 끝까지 받아 저장

  try {
    return await withTimeout(network, NETWORK_TIMEOUT);
  } catch {
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    // 화면 이동(주소창 열기)인데 저장본이 없으면 첫 화면이라도
    if (req.mode === 'navigate') {
      const index = await cache.match('./');
      if (index) return index;
    }
    return network; // 저장본도 없으면 인터넷을 끝까지 기다린다 (실패하면 그대로 실패)
  }
}

/** 저장본 먼저 → 없으면 받아서 저장 */
async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req, { ignoreSearch: true, ignoreVary: true });
  if (cached) return cached;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}

/** 저장본을 바로 주고, 뒤에서 새로 받아 저장본을 바꿔 둔다 (다음번에 반영) */
async function staleWhileRevalidate(event, cacheName) {
  const req = event.request;
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req, { ignoreVary: true });
  const network = fetch(req).then((res) => {
    if (res.ok) return cache.put(req, res.clone()).then(() => res);
    return res;
  });
  if (cached) {
    event.waitUntil(network.catch(() => {}));
    return cached;
  }
  return network;
}

function stripSearch(href) {
  const u = new URL(href);
  u.search = '';
  u.hash = '';
  return u.href;
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}
