// =============================================================
// share-target.js — 갤러리에서 '공유 → 볼따구'로 보낸 사진 받기 (안드로이드)
// -------------------------------------------------------------
// 홈 화면에 설치한 볼따구는 안드로이드 공유 목록에 뜬다(manifest.webmanifest 의 share_target).
// 거기서 볼따구를 고르면 흐름은 이렇다:
//   ① 폰이 사진을 볼따구 주소(share-target)로 '보내는' 요청을 만든다.
//   ② 서비스 워커(sw.js)가 그 요청을 폰 안에서 가로채 사진을 잠깐 보관하고, 첫 화면(?shared=1)을 연다.
//      → 사진은 인터넷으로 나가지 않는다. GitHub Pages 서버까지 가지도 않는다.
//   ③ 여기서 보관된 사진을 꺼내고 바로 지운 뒤, 평소처럼 사진을 연다.
//
// · 아이폰은 웹앱을 공유 목록에 넣는 기능이 없어서 이 기능이 동작하지 않는다.
// =============================================================

// sw.js 와 같은 이름을 써야 한다
const SHARE_CACHE = 'bolttagu-share';
const SHARE_KEY = 'shared-photo';

/**
 * 공유로 받은 사진이 있으면 꺼내서 돌려준다(꺼낸 사진은 보관소에서 지운다).
 * @returns {Promise<File|null|undefined>} 사진 / null(공유로 열렸는데 사진이 없음) / undefined(공유로 열린 게 아님)
 */
export async function takeSharedPhoto() {
  if (!new URLSearchParams(location.search).has('shared')) return undefined;

  // 주소에서 ?shared 를 지운다 (새로고침했을 때 다시 공유 사진을 찾지 않게). 다른 것(?debug 등)은 그대로
  const rest = location.search
    .slice(1)
    .split('&')
    .filter((part) => part && part.split('=')[0] !== 'shared')
    .join('&');
  history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);

  if (!('caches' in window)) return null;
  try {
    const cache = await caches.open(SHARE_CACHE);
    const res = await cache.match(SHARE_KEY);
    if (!res) return null;
    const blob = await res.blob();
    await caches.delete(SHARE_CACHE); // 꺼냈으면 바로 지운다 — 폰에 사진을 남겨 두지 않는다
    const name = decodeURIComponent(res.headers.get('X-File-Name') || 'shared.jpg');
    return new File([blob], name, { type: blob.type || 'image/jpeg' });
  } catch (err) {
    console.warn('[공유] 사진 꺼내기 실패', err);
    return null;
  }
}
