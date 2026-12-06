// =============================================================
// body-segmenter.js — 목(몸 피부) 영역 찾기 (MediaPipe Image Segmenter, 여러 부위 구분 모델)
// -------------------------------------------------------------
// 얼굴 윤곽(얼굴 점 36개를 이은 선)은 턱 아래에서 실제 턱선보다 조금 아래, 목 쪽을 지나간다.
// 게다가 얼굴 층은 볼 끝선이 반투명해지지 않게 윤곽보다 조금 넓게 칠한다(warp-field.js 의 makeFaceMask).
// 그래서 볼을 늘리면 턱 밑 목 살이 얼굴 폭의 약 5% 폭으로 같이 끌려갔다.
//
// 이 모델은 사진을 픽셀마다 배경·머리카락·몸 피부·얼굴 피부·옷·기타 6가지로 나눈다.
// 그중 두 가지를 찾아서 얼굴 층과 움직임에서 뺀다(warp-field.js 의 setBodyMap):
//   · 몸 피부(목·팔·손) → 목 빼기 (BODY)
//   · 배경·옷·소품(얼굴·머리카락·몸이 아닌 것) → 볼 옆 띠 깎기 (BACK).
//     얼굴 층은 볼 끝선이 반투명해지지 않게 윤곽보다 얼굴 폭의 약 5% 넓게 칠하는데, 그 띠에 든 벽·의자·휴대폰이
//     볼을 늘릴 때 같이 끌려 나갔다. 배경과 옷은 AI가 서로 헷갈려도 둘 다 '빼는 것'이라 합쳐서 쓴다
//   · 귀는 이 모델이 '얼굴 피부'로 봐서 여기서는 못 뺀다 → 귀는 warp-field.js 의 EAR 방식 그대로
//   · 머리카락은 이미 따로 맞춰 둔 머리카락 모델(hair-segmenter.js)을 그대로 쓴다
// 그리고 '얼굴 피부'는 고개 돌린 사진에서 먼 쪽 볼의 실제 끝선을 찾는 데 쓴다 (contour-fix.js).
//   먼 쪽 볼은 AI 얼굴 점의 윤곽선이 실제 볼 끝보다 안쪽에 찍혀서, 늘리면 끝선이 중간에 끊겨 보였다
//
// 모델 입력은 256×256 이라 사진 전체를 넣으면 얼굴이 작게 들어가 경계가 거칠다.
// 그래서 얼굴마다 주변(얼굴 폭 × 2.2 정사각형)만 잘라서, 얼굴이 기울었으면 똑바로 세워서 넣는다.
//
// AI 계산은 화면이 멈추지 않게 웹 워커(body-worker.js)에서 한다. 여기서는 자르기와 결과 옮겨 담기만 한다.
// 결과는 사진과 같은 비율의 지도 세 장: data = 몸 피부일 확률, back = 배경·옷·소품일 확률, face = 얼굴 피부일 확률 (0 ~ 255).
// 사진은 폰 밖으로 나가지 않는다 — 모델이 브라우저 안에서 돈다.
// =============================================================

const CROP_HALF = 1.1; // 잘라 낼 정사각형 크기의 절반 (얼굴 폭 대비) → 귀·목·머리카락까지 들어간다
const CROP_UP = 0.1; // 잘라 낼 곳의 가운데: 입보다 얼굴 폭의 10% 위 (얼굴 가운데보다 조금 아래 → 목이 넉넉히 들어감)
const INPUT = 384; // 잘라 낸 그림 크기 (모델이 256으로 줄여 쓰므로 이 정도면 충분)
const MAP_MAX = 1024; // 몸 지도 긴 변 (얼굴 투명도 지도와 같은 크기)

let worker = null;
let nextId = 1;
const waiting = new Map(); // 워커 답을 기다리는 요청들 (id → { resolve, reject })

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./body-worker.js', import.meta.url));
    worker.onmessage = (event) => {
      const { id, error, ...answer } = event.data;
      const req = waiting.get(id);
      if (!req) return;
      waiting.delete(id);
      if (error) req.reject(new Error(error));
      else req.resolve(answer);
    };
    // 워커 자체가 못 뜨면(아주 오래된 브라우저) 기다리던 요청을 모두 실패로 → 목 빼기 없이 진행
    worker.onerror = (event) => {
      for (const req of waiting.values()) req.reject(new Error(event.message || '워커를 못 띄웠어요'));
      waiting.clear();
      worker = null;
    };
  }
  return worker;
}

/** 잘라 낸 그림 한 장을 워커에 보내 '몸 피부일 확률'·'배경일 확률'·'얼굴 피부일 확률' 지도를 받는다 */
function segmentInWorker(bitmap) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    getWorker().postMessage({ id, bitmap }, [bitmap]); // 그림은 복사하지 않고 넘겨준다
  });
}

/**
 * 얼굴마다 주변을 잘라서 몸(몸 피부) 지도·배경 지도·얼굴 피부 지도를 만든다. (잘라 낸 곳 밖은 모두 0)
 * @param {HTMLCanvasElement} photo
 * @param {Array} faces 얼굴 리그 목록 (faceWidth, mouthLeft, mouthRight, mouthCenter)
 * @returns {Promise<{width:number, height:number, data:Uint8Array, back:Uint8Array, face:Uint8Array}>}
 */
export async function segmentBody(photo, faces) {
  const s = Math.min(1, MAP_MAX / Math.max(photo.width, photo.height));
  const w = Math.max(1, Math.round(photo.width * s));
  const h = Math.max(1, Math.round(photo.height * s));
  const data = new Uint8Array(w * h);
  const back = new Uint8Array(w * h);
  const face = new Uint8Array(w * h);
  // 잘라 낸 그림이 겹치는 곳은 그 그림 가운데에 더 가까운 쪽 결과를 쓴다 (가장자리는 주변을 덜 봐서 덜 정확)
  const best = new Float32Array(w * h).fill(Infinity);

  const crop = document.createElement('canvas');
  crop.width = crop.height = INPUT;
  const ctx = crop.getContext('2d');

  for (const rig of faces) {
    const fw = rig.faceWidth;
    // 얼굴 기울기 = 입의 가로 방향. 그만큼 돌려서 얼굴을 똑바로 세운다
    const ex = rig.mouthRight.x - rig.mouthLeft.x;
    const ey = rig.mouthRight.y - rig.mouthLeft.y;
    const len = Math.hypot(ex, ey) || 1;
    const c = ex / len;
    const sn = ey / len;
    const half = CROP_HALF * fw;
    // 얼굴의 '위' = (sn, -c)
    const cx = rig.mouthCenter.x + sn * CROP_UP * fw;
    const cy = rig.mouthCenter.y - c * CROP_UP * fw;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, INPUT, INPUT);
    ctx.translate(INPUT / 2, INPUT / 2);
    ctx.scale(INPUT / (2 * half), INPUT / (2 * half));
    ctx.rotate(-Math.atan2(sn, c));
    ctx.translate(-cx, -cy);
    ctx.drawImage(photo, 0, 0);

    const { width: mw, height: mh, data: skin, back: bg, face: faceSkin } = await segmentInWorker(await createImageBitmap(crop));

    // 잘라 낸 정사각형이 지도에서 차지하는 범위 (돌아가 있으므로 넉넉히)
    const reach = half * (Math.abs(c) + Math.abs(sn));
    const x0 = Math.max(0, Math.floor((cx - reach) * s));
    const x1 = Math.min(w - 1, Math.ceil((cx + reach) * s));
    const y0 = Math.max(0, Math.floor((cy - reach) * s));
    const y1 = Math.min(h - 1, Math.ceil((cy + reach) * s));
    for (let y = y0; y <= y1; y++) {
      const py = (y + 0.5) / s - cy;
      for (let x = x0; x <= x1; x++) {
        const px = (x + 0.5) / s - cx;
        // 사진 좌표 → 잘라 낸 그림 좌표 (얼굴 기울기만큼 되돌려 돌림)
        const qx = px * c + py * sn;
        const qy = -px * sn + py * c;
        const dn = Math.max(Math.abs(qx), Math.abs(qy)) / half;
        const k = y * w + x;
        if (dn >= 1 || dn >= best[k]) continue;
        best[k] = dn;
        // 모델 결과 칸 사이는 이웃 네 칸을 섞어서 읽는다 (가장 가까운 칸만 쓰면 경계가 계단처럼 각졌다 —
        //   가만히 있을 땐 안 보이지만, 볼을 늘려 턱 밑이 의자 같은 배경 위로 나가면 들쭉날쭉하게 드러났다)
        const fx = Math.min(mw - 1, Math.max(0, (qx / (2 * half) + 0.5) * mw - 0.5));
        const fy = Math.min(mh - 1, Math.max(0, (qy / (2 * half) + 0.5) * mh - 0.5));
        const ax = Math.floor(fx);
        const ay = Math.floor(fy);
        const bx = Math.min(mw - 1, ax + 1);
        const by = Math.min(mh - 1, ay + 1);
        const tx = fx - ax;
        const ty = fy - ay;
        const k00 = ay * mw + ax;
        const k10 = ay * mw + bx;
        const k01 = by * mw + ax;
        const k11 = by * mw + bx;
        const w00 = (1 - tx) * (1 - ty);
        const w10 = tx * (1 - ty);
        const w01 = (1 - tx) * ty;
        const w11 = tx * ty;
        data[k] = Math.round((skin[k00] * w00 + skin[k10] * w10 + skin[k01] * w01 + skin[k11] * w11) * 255);
        back[k] = Math.round((bg[k00] * w00 + bg[k10] * w10 + bg[k01] * w01 + bg[k11] * w11) * 255);
        if (faceSkin) {
          face[k] = Math.round((faceSkin[k00] * w00 + faceSkin[k10] * w10 + faceSkin[k01] * w01 + faceSkin[k11] * w11) * 255);
        }
      }
    }
  }
  return { width: w, height: h, data, back, face };
}
