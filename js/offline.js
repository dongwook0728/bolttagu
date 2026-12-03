// =============================================================
// offline.js — 오프라인 준비 (서비스 워커 등록)
// -------------------------------------------------------------
// sw.js(서비스 워커)를 켠다. 서비스 워커가 앱 파일과 AI 파일(약 19MB)을 폰에 저장해 두므로,
// 한 번 연 뒤로는 인터넷이 없어도 볼따구를 쓸 수 있다. ('홈 화면에 추가'와 함께 쓰면 진짜 앱처럼)
//
// · https 주소(GitHub Pages)에서만 켠다.
//   - 폰 개발 주소(http://192.168…)는 브라우저가 서비스 워커를 허용하지 않는다.
//   - PC 의 http://localhost 는 허용되지만, 고친 파일이 바로 보이도록 일부러 끈다.
//     시험해 보고 싶으면 주소 끝에 ?sw 를 붙인다 (http://localhost:3000/?sw).
// · 갤러리·카메라로 고른 사진은 서비스 워커를 거치지 않는다 (폰 안의 파일로만 다룸).
//   갤러리에서 '공유 → 볼따구'로 보낸 사진만 서비스 워커가 폰 안에서 잠깐 받아 넘겨준다 (share-target.js).
// =============================================================

export function registerOffline() {
  if (!('serviceWorker' in navigator)) return; // 아주 옛날 브라우저, 또는 https 가 아닌 주소

  const test = new URLSearchParams(location.search).has('sw');
  if (location.protocol === 'https:' || test) {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('[오프라인] 준비 실패', err));
  } else {
    // 예전에 ?sw 로 시험하며 켠 서비스 워커가 남아 있으면 끈다 (개발 중에 옛 파일이 보이지 않게)
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs.forEach((r) => r.unregister()))
      .catch(() => {});
  }
}
