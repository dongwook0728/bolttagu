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
//     ⚠️ GitHub Pages 는 '받은 파일을 10분 동안 다시 묻지 말라'(max-age=600)고 알려 주고, 서비스 워커의 fetch 도
//       보통은 이 규칙을 따른다 → 배포 직전에 열어 본 폰은 배포 뒤 최대 10분 동안 예전 파일을 받았다.
//       그래서 앱 파일은 늘 cache: 'no-cache'(받기 전에 서버에 '바뀐 거 있어?'를 꼭 물어봄)로 받는다.
//       안 바뀌었으면 서버가 '그대로야'(304)라고만 답하므로 데이터는 거의 안 든다.
//   · AI 파일(vendor/·models/, 약 35MB): '저장본 먼저'. 바뀌지 않는 큰 파일이라 한 번 받으면 다시 안 받는다.
//     → MediaPipe 나 모델 파일을 바꿀 때는 아래 AI_CACHE 의 번호(v1)를 올려야 새 파일을 받는다.
//       (새 파일을 AI_FILES 에 '추가'만 할 때는 안 올려도 된다 — 설치할 때 없는 파일만 받으므로)
//   · 글꼴(Google Fonts): 쓴 글자 묶음만 저장해 두고 다음부터 저장본을 쓴다.
//
// ■ 공유로 받은 사진 (안드로이드: 갤러리 → 공유 → 볼따구)
//   폰이 사진을 share-target 주소로 보내면, 여기서 폰 안에서 가로채 잠깐 보관하고 첫 화면(?shared=1)을 연다.
//   첫 화면(js/share-target.js)이 사진을 꺼내 가면서 바로 지운다. 인터넷으로는 나가지 않는다.
//
// ■ 그 밖의 사진은 여기를 거치지 않는다
//   갤러리·카메라로 고른 사진은 인터넷 주소가 아니라 폰 안의 파일(blob)로만 다루기 때문에
//   서비스 워커가 볼 수도, 저장할 수도 없다.
// =============================================================

const APP_CACHE = 'bolttagu-app-v1';
const AI_CACHE = 'bolttagu-ai-v1';
const FONT_CACHE = 'bolttagu-font-v1';
const SHARE_CACHE = 'bolttagu-share'; // 공유로 받은 사진을 잠깐 두는 곳 (js/share-target.js 와 같은 이름)
const SHARE_KEY = 'shared-photo';
const KEEP = [APP_CACHE, AI_CACHE, FONT_CACHE, SHARE_CACHE];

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
  'js/body-segmenter.js',
  'js/body-worker.js',
  'js/ear-edge.js',
  'js/contour-fix.js',
  'js/manual-picker.js',
  'js/input.js',
  'js/physics.js',
  'js/mouth-link.js',
  'js/warp-field.js',
  'js/warp-renderer.js',
  'js/capture.js',
  'js/offline.js',
  'js/share-target.js',
  'js/help.js',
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
  'models/selfie_multiclass_256x256.tflite',
];

const NETWORK_TIMEOUT = 3500; // 앱 파일: 이 시간 안에 인터넷 응답이 없으면 저장본을 쓴다 (와이파이가 약할 때)

// ---------- 설치: 파일 미리 받아 두기 ----------
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const app = await caches.open(APP_CACHE);
      // 브라우저에 남은 10분짜리 예전 파일이 저장되지 않게 서버에 꼭 물어보고 받는다 (위 ⚠️)
      await app.addAll(APP_FILES.map((file) => new Request(file, { cache: 'no-cache' })));
      // AI 파일은 이미 저장돼 있으면 건너뛴다 (sw.js 를 고칠 때마다 35MB 를 다시 받지 않게)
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
  const url = new URL(req.url);

  // 갤러리에서 '공유 → 볼따구' (manifest 의 share_target)
  if (req.method === 'POST' && url.origin + url.pathname === new URL('share-target', self.registration.scope).href) {
    event.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET') return; // 그 밖에는 받기 요청만 다룬다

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

/** 공유로 받은 사진을 잠깐 보관하고 첫 화면으로 보낸다 */
async function receiveShare(req) {
  try {
    const form = await req.formData();
    const files = form.getAll('photo').filter((f) => f && typeof f !== 'string');
    const file = files.find((f) => (f.type || '').startsWith('image/')) || files[0]; // 여러 장이면 첫 사진만
    const cache = await caches.open(SHARE_CACHE);
    if (file) {
      const headers = { 'Content-Type': file.type || 'image/jpeg', 'X-File-Name': encodeURIComponent(file.name || 'shared.jpg') };
      await cache.put(SHARE_KEY, new Response(file, { headers }));
    } else {
      await cache.delete(SHARE_KEY); // 예전 사진이 대신 열리지 않게
    }
  } catch (err) {
    console.warn('[공유] 사진 받기 실패', err);
  }
  // 303 = '이 주소로 다시 열어라'. 첫 화면이 ?shared 를 보고 보관된 사진을 꺼낸다
  return Response.redirect(new URL('./?shared=1', self.registration.scope).href, 303);
}

/** 인터넷 먼저 → 실패하거나 늦으면 저장본 */
async function networkFirst(event) {
  const req = event.request;
  const cache = await caches.open(APP_CACHE);

  // cache: 'no-cache' = 브라우저가 가진 파일이 있어도 서버에 '바뀐 거 있어?'를 꼭 물어본다 (위 ⚠️, 배포가 바로 보이게)
  const network = fetch(req, { cache: 'no-cache' }).then((res) => {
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
