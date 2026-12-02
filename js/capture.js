// =============================================================
// capture.js — 지금 모습을 사진으로 저장
// -------------------------------------------------------------
// 변형된 모습을 사진 원래 크기로 그린 캔버스(warp-renderer 의 snapshot)를 JPEG 파일로 만들어 저장한다.
// 사진은 서버로 보내지 않는다 — 폰 안에서 파일을 만들어 폰에 바로 저장한다.
//
// ■ 기기별 저장 방법
//   · 아이폰: '공유' 창을 띄운다(Web Share). 거기서 '이미지 저장'을 누르면 사진 앱에 들어간다.
//     (아이폰 사파리는 그냥 내려받으면 '파일' 앱으로 가서 사진 앱에서 안 보인다)
//   · 안드로이드·PC: 바로 내려받는다(다운로드 폴더). 갤러리의 'Download' 앨범에서 보인다.
//   · 공유 창을 못 띄우면(https가 아닌 주소 등) 아이폰도 내려받기로 대신한다.
// =============================================================

/**
 * @param {HTMLCanvasElement} canvas 저장할 그림
 * @returns {Promise<'shared'|'downloaded'|'cancelled'>}
 */
export async function savePhoto(canvas) {
  const blob = await toJpeg(canvas);
  const name = `bolttagu-${timestamp()}.jpg`;

  if (isApple() && typeof File === 'function') {
    const file = new File([blob], name, { type: 'image/jpeg' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return 'shared';
      } catch (err) {
        if (err && err.name === 'AbortError') return 'cancelled'; // 사용자가 공유 창을 닫음
        console.warn('[저장] 공유 실패 → 내려받기로', err);
      }
    }
  }
  download(blob, name);
  return 'downloaded';
}

function toJpeg(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('사진 파일 만들기 실패'))), 'image/jpeg', 0.92);
  });
}

/** 파일 내려받기: 보이지 않는 링크를 만들어 눌러 준다 */
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000); // 내려받기가 시작될 시간을 준 뒤 정리
}

/** 아이폰·아이패드인지 (아이패드는 맥인 척하므로 터치 지원 여부로 구분) */
function isApple() {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** 파일 이름용 시각: 20261203-153012 */
function timestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
