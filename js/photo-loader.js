// =============================================================
// photo-loader.js — 사진 불러오기
// -------------------------------------------------------------
// 사용자가 고른 사진 파일을 읽어서, 앱에서 쓰기 좋은 크기의 <canvas>로 만든다.
//
// ① 회전(EXIF 방향) 처리
//    폰 카메라는 사진을 '옆으로 누운 채' 저장하고 "이건 90도 돌려서 보세요"라는
//    메모(EXIF Orientation)만 붙이는 경우가 많다. 요즘 브라우저(iOS 13.4+, Chrome 81+)는
//    <img>로 읽을 때 이 메모를 자동으로 적용해 주고, 그 <img>를 canvas에 그리면
//    바로 세워진 모습으로 그려진다. 그래서 EXIF를 직접 해석하지 않아도 된다.
//
// ② 크기 줄이기
//    요즘 폰 사진은 4000×3000(1200만 화소)이 넘는다. 그대로 쓰면 메모리를 많이 먹고
//    얼굴 인식과 변형이 느려진다. 긴 변을 MAX_SIDE로 줄인다.
//    한 번에 크게 줄이면 계단 현상(자글자글)이 생기므로 절반씩 여러 번 줄인다.
// =============================================================

/** 줄인 뒤 사진의 긴 변 최대 길이(px). 폰 화면을 꽉 채워도 충분히 선명한 크기 */
export const MAX_SIDE = 1600;

/**
 * 사진 파일 → 크기를 줄이고 방향을 바로잡은 canvas
 * @param {File} file
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function loadPhoto(file) {
  if (!file) throw new PhotoError('사진이 선택되지 않았어요');
  if (file.type && !file.type.startsWith('image/')) {
    throw new PhotoError('사진 파일만 열 수 있어요');
  }

  // 파일을 서버에 올리지 않고, 브라우저 안에서만 쓰는 임시 주소(blob:)를 만든다
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    try {
      await img.decode(); // 사진 해석이 끝날 때까지 기다린다
    } catch {
      // 대표적인 경우: 아이폰/갤럭시의 HEIC 사진을 지원하지 않는 브라우저
      throw new PhotoError('이 사진은 열 수 없어요. 다른 사진(JPG·PNG)을 골라주세요');
    }

    // naturalWidth/Height 는 EXIF 회전이 이미 적용된 '세워진' 크기다
    const srcW = img.naturalWidth;
    const srcH = img.naturalHeight;
    if (!srcW || !srcH) throw new PhotoError('사진 크기를 읽을 수 없어요');

    const scale = Math.min(1, MAX_SIDE / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    return downscale(img, srcW, srcH, dstW, dstH);
  } finally {
    URL.revokeObjectURL(url); // 임시 주소 정리(메모리 반납)
  }
}

/**
 * 고품질 축소: 목표 크기의 2배까지 한 번에 줄인 뒤, 그다음부터 절반씩 줄인다.
 * (처음부터 원본 크기의 canvas를 만들지 않아서 아이폰의 canvas 메모리 한계도 피한다)
 */
function downscale(img, srcW, srcH, dstW, dstH) {
  let w = Math.min(srcW, dstW * 2);
  let h = Math.min(srcH, dstH * 2);
  let canvas = drawTo(img, w, h);

  while (w > dstW) {
    const nextW = Math.max(dstW, Math.floor(w / 2));
    const nextH = Math.max(dstH, Math.floor(h / 2));
    canvas = drawTo(canvas, nextW, nextH);
    w = nextW;
    h = nextH;
  }
  return canvas;
}

function drawTo(source, w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return canvas;
}

/** 사용자에게 그대로 보여줘도 되는 오류(한국어 메시지) */
export class PhotoError extends Error {}
