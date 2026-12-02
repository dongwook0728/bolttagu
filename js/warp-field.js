// =============================================================
// warp-field.js — 변형장: "사진의 각 지점이 얼마나, 어느 쪽으로 움직이는가"
// -------------------------------------------------------------
// ■ 그물(메시)
//   사진 위에 촘촘한 격자 그물을 깐다. 그물의 꼭짓점(정점)만 옮기면,
//   WebGL이 칸 안의 사진을 늘리거나 줄여서 자연스럽게 따라 그려 준다.
//
// ■ 손가락 움직임 나누기 (늘리기 ↔ 찌부 전환이 끊기지 않게)
//   볼이 밀려난 양 d 를 두 성분으로 나눈다.
//     · s   = d 중 '얼굴 가운데 쪽(입의 가로축 방향)으로 미는' 성분 (0 이상)  → 찌부
//     · 나머지 = d − s                                                    → 늘리기(바깥·위·아래)
//   (아래로 당기기는 찌부가 아니라 늘리기 → 입꼬리가 내려갈 뿐 입이 오므라들지 않는다)
//   두 성분 모두 d 가 조금 바뀌면 조금만 바뀌므로, 방향을 바꿔도 모양이 '팡' 튀지 않고 이어진다.
//
// ■ 늘리기 (나머지 성분)
//   볼 중심에서 가장 많이, 멀어질수록 덜 움직이다가 범위 밖에서는 0.
//       이동량 = d × w(s),   w(s) = (1 − s²)⁴,   s = 얼굴 기준 가로·위·아래 범위로 나눈 거리
//   가운데는 둥글게 솟고 바깥으로 길고 완만하게 퍼져서, 잡은 곳이 가장 많이 나오고 뿌리는 넓게 따라오는
//   '물방울(텐트)' 모양이 된다. 아래(턱) 쪽 범위를 넓게 잡아 볼을 당기면 턱선도 함께 끌려온다.
//   (예전 (1 − s²)² 는 가운데가 평평해서 볼이 '판째로' 밀려 나가 혹처럼 붙고, 그 아래 턱선이 꺾였다)
//
// ■ 찌부 (s 성분) — 실제로 볼을 잡아 모은 사진을 보고 세 가지를 겹쳤다
//   ① 파임:  손가락이 누르는 곳(얼굴 옆선)이 입 쪽으로 이어진 넓은 띠 모양으로 둥글게 들어간다.
//   ② 볼 부풂: 밀린 살이 손가락 위쪽으로 몰려서 볼이 바깥·위로 동그랗게 부푼다(풍선처럼 바깥으로 퍼지는 움직임).
//   ③ 입 모임: 양쪽에서 밀린 만큼 입이 가로로 좁아지고 입술은 위아래로 두툼해진다(뽀뽀 입).
//              한쪽만 누르면 입이 반대쪽으로 밀린다.
//
// ■ 입체감 (computeShading)
//   사진은 평면이라 모양만 바꾸면 '사진을 구긴' 느낌이 난다. 그래서 정점마다 높이(손가락 자국은 오목,
//   부푼 볼·나온 입술은 볼록)를 정하고, 위쪽에서 비추는 빛을 얼마나 받는지로 밝기를 바꾼다.
//   → 부푼 볼 윗면은 밝고 아랫면·주름 속은 어두워져서 살이 실제로 솟은 것처럼 보인다.
//
// ■ 얼굴 층 / 배경 층 (배경이 볼을 따라 휘지 않게)
//   사진을 두 번 그린다.
//     · 위층 = 얼굴만 (얼굴 윤곽 안쪽만 보이게 오려 냄). 얼굴은 변형을 그대로 받는다.
//       → 볼이 바깥으로 부풀면 '가만히 있는 배경 위로' 얼굴이 덮인다.
//     · 아래층 = 배경. 배경은 '얼굴 쪽으로 끌려 들어오는' 움직임만 받는다.
//       → 얼굴이 안쪽으로 파여서 생긴 빈틈만 배경이 채우고, 그 밖의 배경은 움직이지 않는다.
//
// ■ 고정 마스크 (눈·눈썹·코는 움직이지 않게)
//   눈·눈썹·코를 각각 '볼록 다각형'으로 감싸고, 정점마다 다각형까지의 거리로 계산한다.
//   · mobility    : 움직여도 되는 정도. 다각형 안 0 → 멀어질수록 부드럽게 1
//   · approachMob : 다각형 '쪽으로 다가가는' 움직임만 따로, 더 멀리서부터 천천히 줄인 값
//   피부가 눈·코에 정면으로 밀려 들어가면 좁은 틈에서 찌그러져 접히므로, 다가가는 성분은
//   일찍부터 부드럽게 줄이고, 옆으로 '미끄러지는' 성분은 그대로 둔다(코 옆 살이 코를 따라 미끄러짐).
//
// ■ 사진 테두리
//   테두리 근처 정점은 '사진 안쪽으로' 들어오는 움직임만 막는다(빈 곳이 드러나지 않게).
//   바깥으로 나가는 건 허용 — 화면 밖으로 잘려 나갈 뿐이다.
//
// ■ 찢어짐·접힘 방지 (두 겹 안전장치)
//   ① 수학적 한계: 늘리기 w의 최대 기울기는 1.9/범위 이고 가로·아래 범위가 1.3r 이상이라서,
//      |d| < 0.68r 이면 그 방향으로는 뒤집히지 않는다. physics.js 가 |d| 를 0.55r 이하로 제한한다.
//   ② 검사: 매 프레임 '보이는' 얼굴 칸의 삼각형 넓이를 검사해, 너무 찌그러진(원래 넓이의 20% 미만)
//      칸이 있으면 접히지 않는 가장 큰 비율을 찾아 전체를 줄인다.
// =============================================================

import { LM } from './face-rig.js';

// 고정할 부위 (MediaPipe Face Mesh 점 번호). 점들을 감싸는 '볼록 다각형'을 통째로 고정한다.
// (점만 고정하면 콧구멍 사이 같은 빈틈이 살짝 움직여서, 볼을 밀 때 그 틈에서 그림이 접힌다)
const EYE_R = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]; // 본인 오른쪽 눈
const EYE_L = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
const BROW_R = [46, 53, 52, 65, 55, 70, 63, 105, 66, 107];
const BROW_L = [276, 283, 282, 295, 285, 300, 293, 334, 296, 336];
const NOSE = [168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 98, 327, 64, 294, 48, 278, 129, 358, 49, 279, 115, 344, 220, 440];

// 고정 영역 설정 (얼굴 폭 대비 비율)
//   inner    = 다각형 바깥으로 이만큼까지 완전히 고정
//   feather  = 그 바깥에서 1까지 부드럽게 풀리는 거리
//   approach = '고정 영역 쪽으로 다가가는' 움직임이 풀리는 거리 (feather 보다 넓게)
//   (값은 꽉 찬 얼굴 사진에서 늘리기·찌부·위아래 당기기를 접힘 없이 최대로 하도록 맞춘 것)
const ZONE = { inner: 0.02, feather: 0.12, approach: 0.3 };
const PROTECT = [
  { points: EYE_R, ...ZONE },
  { points: EYE_L, ...ZONE },
  { points: BROW_R, ...ZONE },
  { points: BROW_L, ...ZONE },
  { points: NOSE, ...ZONE, inner: 0.005 }, // 코는 볼과 가까워서 완전 고정 범위를 좁게
];

const MIN_AREA_RATIO = 0.2; // 삼각형이 원래 넓이의 20% 미만으로 찌그러지면 '접힐 위험'
const MAX_VERTS = 60000; // 정점 수 상한 (폰 성능 고려)
const STRETCH_BULGE = 0.08; // 늘릴 때 늘어난 쪽이 살짝 얇아지는 정도

// 늘리기 모양 (범위는 physics.js 의 변형 반경 r 대비)
//   (1−s²)⁴ 의 최대 기울기는 1.9/범위. 가로·아래는 최대 이동량 0.55r 에서도 1 미만이라 접히지 않는다.
//   위쪽(0.8r)은 위로 끝까지 당기면 1을 넘을 수 있지만, 그때는 접힘 검사(λ)가 줄여 준다 (위로 당기기는 원래 눈 때문에 λ로 제한됨)
export const STRETCH = {
  across: 1.3, // 가로 범위
  up: 0.8, // 위(광대) 쪽 범위 (넓으면 광대까지 딸려 가고, 너무 좁으면 늘린 볼 위쪽 윤곽이 꺾인다)
  down: 1.6, // 아래(턱) 쪽 범위 (넓게 → 볼을 당기면 턱선도 같이 끌려와 윤곽이 한 곡선으로 이어진다)
  height: 0.2, // 당겨진 피부가 솟는 높이 (음영용, 이동량 대비)
  soften: 1.4, // 늘리는 양 완화: 손가락 이동 x → soften·L·tanh(x / (soften·L))  (L = 최대 이동량)
  //            조금 당길 땐 거의 그대로 따라오고, 끝까지 당기면 약 14% 덜 늘어난다 (클수록 덜 줄어듦)
};
const LAMBDA_RISE = 0.05; // 접힘 방지로 줄였던 비율을 프레임마다 되돌리는 양

// 찌부 모양 설정 (길이는 얼굴 폭 대비 비율)
export const SQUEEZE = {
  push: 0.85, // ① 파임: 미는 양 중 실제로 들어가는 비율
  behind: 0.5, //    누르는 곳 뒤쪽(얼굴 바깥) 범위 (넓을수록 옆선이 완만하게 파임)
  side: 0.6, //    아래(턱) 쪽 범위 (좁으면 홈을 판 것처럼 턱선이 각지고, 넓으면 면이 둥글게 들어감)
  sideUp: 0.4, //    위(눈) 쪽 범위 (너무 넓으면 살이 눈·코에 막혀 쌓이면서 접힘 방지가 전체를 약하게 만든다)
  maxPush: 0.45, //    최대 파임 = 앞쪽(입까지) 범위 × 이 값 (접힘 방지)
  puff: 0.18, // ② 볼 부풂: 부푸는 양 = 미는 양 × 이 값 (0.32는 툭 튀어나와 보여서 줄임)
  puffRadius: 0.4, //    부푸는 볼의 크기 (넓게 → 한 점이 튀지 않고 볼 전체가 완만하게)
  puffUp: 0.22, //    부푸는 중심 = 누르는 곳에서 위로 이만큼,
  puffIn: 0.2, //    입 쪽으로 이만큼 (안쪽에서 부풀어야 파인 곳과 부딪쳐 각지지 않는다)
  narrow: 0.32, // ③ 입 모임: 입이 가로로 좁아지는 정도 (양쪽 끝까지 밀었을 때 32%)
  thick: 0.45, //    입술이 위아래로 두툼해지는 정도
  shift: 0.35, //    한쪽만 누를 때 입이 반대쪽으로 밀리는 정도 (입 폭의 절반 대비)
  // 입체감(높이) — 미는 양 대비. 높이는 음영에만 쓰인다
  dent: 0.25, // 손가락 자국 깊이
  dentRadius: 0.22, // 손가락 자국 크기 (얼굴 폭 대비)
  dome: 0.45, // 부푼 볼 높이
  pout: 0.25, // 입술이 나오는 높이 (입 폭의 절반 대비)
};

// 입체감 음영 설정
export const SHADE = {
  skin: 0.1, // 주름 음영의 길이 기준 = 얼굴 폭 × 이 값
  strength: 0.15, // 음영 세기 (1 = 실제 빛 계산 그대로. 폰에서 0.7·0.3도 진해서 줄임)
  crease: 0.06, // 오목한 주름 속 어두워지는 정도
  min: 0.92, // 가장 어두울 때 원래 밝기의 92%
  max: 1.05, // 가장 밝을 때 105%
};
// 빛 방향 (화면 위쪽 조금 왼쪽에서, 앞에서 비추는 빛). 단위 벡터 (x, y, 화면 밖 z)
const LIGHT = (() => {
  const v = [-0.2, -0.7, 1];
  const len = Math.hypot(...v);
  return v.map((a) => a / len);
})();

export class WarpField {
  /**
   * @param {number} photoW 사진 너비(px)
   * @param {number} photoH 사진 높이(px)
   * @param {Array} faces face-rig 의 리그 목록
   */
  constructor(photoW, photoH, faces) {
    this.photoW = photoW;
    this.photoH = photoH;

    // 칸 크기: 가장 작은 얼굴 폭의 1/40 (작은 얼굴도 매끈하게), 단 4~24px 범위
    const minFace = faces.length ? Math.min(...faces.map((f) => f.faceWidth)) : Math.max(photoW, photoH) / 4;
    let cell = Math.min(24, Math.max(4, minFace / 40));
    while ((photoW / cell + 2) * (photoH / cell + 2) > MAX_VERTS) cell *= 1.1;

    const cols = Math.ceil(photoW / cell) + 1; // 가로 정점 수
    const rows = Math.ceil(photoH / cell) + 1;
    this.cols = cols;
    this.rows = rows;
    this.cellW = photoW / (cols - 1);
    this.cellH = photoH / (rows - 1);
    const n = cols * rows;
    this.count = n;

    // 정점의 원래 위치(rest), 현재 위치(얼굴 층 positions / 배경 층 positionsBg), 텍스처 좌표(uv)
    this.rest = new Float32Array(n * 2);
    this.uv = new Float32Array(n * 2);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        this.rest[i * 2] = c * this.cellW;
        this.rest[i * 2 + 1] = r * this.cellH;
        this.uv[i * 2] = c / (cols - 1);
        this.uv[i * 2 + 1] = r / (rows - 1);
      }
    }
    this.positions = this.rest.slice();
    this.positionsBg = this.rest.slice();
    this.dispX = new Float32Array(n);
    this.dispY = new Float32Array(n);
    this.shade = new Float32Array(n).fill(1); // 밝기 배율 (1 = 원래, <1 그림자, >1 빛)
    this.height = new Float32Array(n); // 입체감용 높이 (px, 화면 앞쪽 +)
    this.lastShadeRect = null; // 지난 프레임에 음영을 칠한 범위

    // 테두리에서 '안쪽으로 들어오는 움직임'이 0 → 1로 풀리는 거리
    // (좁으면 얼굴이 꽉 찬 사진에서 찌부할 때 테두리 근처 턱선이 '꺾여' 보인다 → 사진 짧은 변의 15%)
    this.edgeFeather = Math.max(3 * Math.max(this.cellW, this.cellH), 0.15 * Math.min(photoW, photoH));

    // 칸마다 삼각형 2개: (왼위, 오위, 왼아래), (오위, 오아래, 왼아래)
    this.indices = new Uint32Array((cols - 1) * (rows - 1) * 6);
    let k = 0;
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;
        this.indices.set([a, b, d, b, e, d], k);
        k += 6;
      }
    }

    // 얼굴마다 입 모양 계산에 쓸 정보
    this.faceInfo = faces.map((f) => {
      const ex = f.mouthRight.x - f.mouthLeft.x;
      const ey = f.mouthRight.y - f.mouthLeft.y;
      const len = Math.hypot(ex, ey) || 1;
      return {
        fw: f.faceWidth,
        mx: f.mouthCenter.x,
        my: f.mouthCenter.y,
        ex: ex / len, // 입의 가로 방향 (화면 왼쪽 → 오른쪽)
        ey: ey / len,
        upX: ey / len, // 얼굴의 '위' 방향 (가로 방향을 90° 돌린 것)
        upY: -ex / len,
        mh: len / 2, // 입 폭의 절반
      };
    });

    this.mobility = new Float32Array(n).fill(1); // 움직여도 되는 정도 (0 = 고정)
    this.approachMob = new Float32Array(n).fill(1); // 고정 영역 '쪽으로' 움직여도 되는 정도
    this.awayX = new Float32Array(n); // 고정 영역에서 멀어지는 방향 (단위 벡터)
    this.awayY = new Float32Array(n);
    this.computeMobility(faces);

    this.faceIn = new Float32Array(n); // 얼굴 안쪽 정도 (1 = 얼굴 안, 0 = 배경)
    this.outX = new Float32Array(n); // 얼굴 윤곽에서 바깥쪽 방향 (배경 정점용)
    this.outY = new Float32Array(n);
    this.visible = new Uint8Array(n); // 얼굴 층에서 보이는 정점 (접힘 검사 대상)
    this.silhouettes = faces.map((f) => silhouetteOf(f));
    this.computeFaceRegion();

    this.lastRects = []; // 지난 프레임에 움직인 영역(다음 프레임에 원위치시킬 곳)
    this.dirtyFrom = 0; // GPU에 다시 보내야 할 정점 범위
    this.dirtyTo = 0;
    this.lambda = 1; // 접힘 방지로 줄인 비율(1 = 줄이지 않음)
  }

  /** 정점마다 '움직여도 되는 정도'(0~1) 계산: 눈·눈썹·코는 0 (사진 테두리는 apply 에서 따로) */
  computeMobility(faces) {
    const { rest, mobility, approachMob, awayX, awayY } = this;

    for (const face of faces) {
      if (!face.landmarks) continue; // 직접 지정한 얼굴은 눈 위치를 모르므로 생략
      const fw = face.faceWidth;
      for (const zone of PROTECT) {
        const hull = convexHull(zone.points.map((i) => face.landmarks[i]));
        const inner = zone.inner * fw;
        const feather = zone.feather * fw;
        const approach = zone.approach * fw;
        this.forEachNear(hull, inner + Math.max(feather, approach), (i) => {
          const { inside, dist, nx, ny } = hullDistance(hull, rest[i * 2], rest[i * 2 + 1]);
          const m = smooth01((dist - inner) / feather); // 0→1 부드럽게
          if (m < mobility[i]) mobility[i] = m;
          if (inside) {
            approachMob[i] = 0;
            return;
          }
          const ma = smooth01((dist - inner) / approach);
          if (ma < approachMob[i]) approachMob[i] = ma;
          // '멀어지는 방향'은 영역마다 (1 − ma) 무게로 더해 둔다 → 눈·코 영역이 겹치는 곳에서도
          // 방향이 갑자기 바뀌지 않고 부드럽게 섞인다 (갑자기 바뀌면 그 경계에서 그림이 접힌다)
          if (ma < 1 && dist > 1e-6) {
            awayX[i] += ((1 - ma) * nx) / dist;
            awayY[i] += ((1 - ma) * ny) / dist;
          }
        });
      }
    }
    normalizeField(awayX, awayY);
  }

  /** 얼굴 윤곽 안/밖과 바깥쪽 방향 계산 (얼굴 층·배경 층 나누기용) */
  computeFaceRegion() {
    const { rest, faceIn, outX, outY, visible } = this;
    const band = 2 * Math.max(this.cellW, this.cellH); // 윤곽 바깥으로 이만큼에서 0이 된다
    const best = new Float32Array(this.count).fill(Infinity);
    this.silhouettes.forEach((hull, k) => {
      const fw = this.faceInfo[k].fw;
      this.forEachNear(hull, fw * 0.6, (i) => {
        const { inside, dist, nx, ny } = hullDistance(hull, rest[i * 2], rest[i * 2 + 1]);
        const fin = inside ? 1 : 1 - smooth01(dist / band);
        if (fin > faceIn[i]) faceIn[i] = fin;
        if (dist <= 3 * band) visible[i] = 1;
        if (!inside && dist < best[i]) {
          best[i] = dist;
          outX[i] = nx / dist;
          outY[i] = ny / dist;
        }
      });
    });
  }

  /** 다각형 주변(reach 이내) 사각형 안의 정점마다 fn(i) */
  forEachNear(hull, reach, fn) {
    const xs = hull.map((p) => p.x);
    const ys = hull.map((p) => p.y);
    const c0 = Math.max(0, Math.floor((Math.min(...xs) - reach) / this.cellW));
    const c1 = Math.min(this.cols - 1, Math.ceil((Math.max(...xs) + reach) / this.cellW));
    const r0 = Math.max(0, Math.floor((Math.min(...ys) - reach) / this.cellH));
    const r1 = Math.min(this.rows - 1, Math.ceil((Math.max(...ys) + reach) / this.cellH));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) fn(r * this.cols + c);
    }
  }

  /**
   * 얼굴 층을 오려 낼 '얼굴 투명도 지도' (255 = 얼굴, 0 = 배경). 얼굴이 없으면 null
   * @returns {{width:number, height:number, data:Uint8Array}|null}
   */
  makeFaceMask() {
    if (!this.silhouettes.length) return null;
    const s = Math.min(1, 1024 / Math.max(this.photoW, this.photoH)); // 너무 크면 줄여서 (가장자리는 부드러워짐)
    const w = Math.max(1, Math.round(this.photoW * s));
    const h = Math.max(1, Math.round(this.photoH * s));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    for (const hull of this.silhouettes) {
      ctx.beginPath();
      hull.forEach((p, k) => (k ? ctx.lineTo(p.x * s, p.y * s) : ctx.moveTo(p.x * s, p.y * s)));
      ctx.closePath();
      ctx.fill();
    }
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const data = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) data[i] = rgba[i * 4];

    // 경계를 아주 살짝 흐린다: 칼로 오린 듯한 계단 대신 매끈한 선이 되게.
    // 흐림 폭(반경 × 2번 = 얼굴 폭의 ±1.2%)은 윤곽을 넓힌 여유(silhouetteOf 의 3% ≈ 얼굴 폭의 1.5%)보다 좁아서
    // 실제 볼 끝선은 완전히 불투명하다. (더 넓게 흐리면 볼을 늘릴 때 반투명한 띠도 같이 늘어나 끝선이 옅어 보였다)
    const minFw = Math.min(...this.faceInfo.map((f) => f.fw));
    const radius = Math.max(1, Math.round(minFw * 0.006 * s));
    boxBlur(data, w, h, radius);
    boxBlur(data, w, h, radius); // 두 번 하면 상자 모양이 아니라 종 모양으로 부드러워진다
    return { width: w, height: h, data };
  }

  /**
   * 핸들(잡은 볼)들의 현재 이동량으로 정점 위치를 다시 계산한다.
   * @param {Array<{cx,cy,px,py,gx,gy,dx,dy,r,limit,face,side}>} handles 사진 좌표 (physics.js 의 toWarp)
   */
  update(handles) {
    const { cols, rest, positions, positionsBg, dispX, dispY, shade, height } = this;

    // ① 지난 프레임에 움직였던 정점을 원래 자리로
    for (const [c0, c1, r0, r1] of this.lastRects) {
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const i = r * cols + c;
          positions[i * 2] = positionsBg[i * 2] = rest[i * 2];
          positions[i * 2 + 1] = positionsBg[i * 2 + 1] = rest[i * 2 + 1];
          dispX[i] = 0;
          dispY[i] = 0;
        }
      }
    }
    if (this.lastShadeRect) {
      const [c0, c1, r0, r1] = this.lastShadeRect;
      for (let r = r0; r <= r1; r++) {
        shade.fill(1, r * cols + c0, r * cols + c1 + 1);
        height.fill(0, r * cols + c0, r * cols + c1 + 1);
      }
    }

    // ② 핸들마다: 늘리기 성분 + 찌부 성분
    const rects = [];
    const squeeze = this.faceInfo.map(() => ({ left: 0, right: 0 })); // 얼굴마다 양쪽 볼의 찌부 정도(0~1)
    let skinSum = 0; // 움직이는 얼굴들의 폭 합계 (음영 계산의 길이 기준)
    let skinCount = 0;
    for (const h of handles) {
      if (Math.hypot(h.dx, h.dy) < 0.01) continue; // 거의 안 움직였으면 건너뜀
      const info = this.faceInfo[h.face];
      // 입 쪽 방향 u (누르는 곳 → 입 가운데): 파이는 '띠'의 모양을 정한다
      let ux = h.gx - h.px;
      let uy = h.gy - h.py;
      const uLen = Math.hypot(ux, uy) || 1;
      ux /= uLen;
      uy /= uLen;
      // 찌부 방향 n: 입의 가로축을 따라 '얼굴 가운데 쪽'. 손가락이 이 방향으로 민 만큼만 찌부가 된다.
      // (입 가운데를 기준으로 하면 입이 볼보다 아래에 있어서, '아래로 당기기'에도 찌부가 섞여 입이 오므라든다)
      let nx = ux;
      let ny = uy;
      if (info) {
        const sign = (info.mx - h.px) * info.ex + (info.my - h.py) * info.ey >= 0 ? 1 : -1;
        nx = sign * info.ex;
        ny = sign * info.ey;
        skinSum += info.fw;
        skinCount++;
      }
      const s = Math.max(0, h.dx * nx + h.dy * ny); // 가운데 쪽으로 미는 성분
      let restX = h.dx - s * nx; // 나머지 = 늘리기 (바깥·위·아래)
      let restY = h.dy - s * ny;
      const restLen = Math.hypot(restX, restY);
      if (restLen > 1e-6) {
        // 늘리기는 끝으로 갈수록 살짝 덜 늘어나게 (피부가 너무 많이 늘어나 보이지 않게)
        const Ls = STRETCH.soften * h.limit;
        const k = (Ls * Math.tanh(restLen / Ls)) / restLen;
        restX *= k;
        restY *= k;
      }

      if (Math.hypot(restX, restY) > 0.01) rects.push(this.addStretch(h.cx, h.cy, h.r, restX, restY, info));
      if (s > 0.01 && info) {
        const amount = Math.min(1, s / h.limit); // 0~1
        rects.push(this.addPush(h, info, ux, uy, nx, ny, s));
        rects.push(this.addPuff(h, info, ux, uy, s));
        squeeze[h.face][h.side] += amount;
      }
    }
    squeeze.forEach((sq, k) => {
      if (sq.left + sq.right > 0.001) rects.push(this.addPucker(this.faceInfo[k], sq.left, sq.right));
    });

    // ③ 적용 + 접힘 검사
    //   λ(줄이는 비율)는 접힐 것 같으면 바로 내리고, 올릴 때는 한 프레임에 0.05씩만 올린다
    //   → 한계 근처에서 모양이 '툭툭' 튀지 않고 부드럽게 이어진다. (계산도 보통 1~2번이면 끝)
    let lambda = Math.min(1, this.lambda + LAMBDA_RISE);
    this.apply(rects, lambda);
    if (this.hasFold(rects)) {
      lambda = Math.min(lambda, this.lambda);
      this.apply(rects, lambda);
      if (this.hasFold(rects)) {
        // 접히지 않는 가장 큰 비율을 이분 탐색으로 찾는다 (6번 → 1/64 정밀도)
        let lo = 0;
        let hi = lambda;
        for (let k = 0; k < 6; k++) {
          const mid = (lo + hi) / 2;
          this.apply(rects, mid);
          if (this.hasFold(rects)) hi = mid;
          else lo = mid;
        }
        lambda = lo;
        this.apply(rects, lambda);
      }
    }
    this.lambda = rects.length ? lambda : 1;

    // ④ 입체감: 높이 지도 → 빛 받는 정도(음영)
    const lastShade = this.lastShadeRect;
    const skin = (SHADE.skin * skinSum) / Math.max(1, skinCount);
    this.lastShadeRect = rects.length ? this.computeShading(rects, lambda, skin) : null;

    // ⑤ GPU에 다시 보낼 범위 = 지난번 + 이번에 건드린 행 전체
    const touched = [...this.lastRects, ...rects];
    if (lastShade) touched.push(lastShade);
    if (this.lastShadeRect) touched.push(this.lastShadeRect);
    let rMin = Infinity;
    let rMax = -Infinity;
    for (const [, , r0, r1] of touched) {
      rMin = Math.min(rMin, r0);
      rMax = Math.max(rMax, r1);
    }
    this.dirtyFrom = rMin === Infinity ? 0 : rMin * cols;
    this.dirtyTo = rMax === -Infinity ? 0 : (rMax + 1) * cols;
    this.lastRects = rects;
  }

  /** 늘리기: 중심 (cx, cy) 반경 r 의 둥근 변형, 이동량 (vx, vy) */
  addStretch(cx, cy, r, vx, vy, info) {
    const { cols, rest, dispX, dispY, height } = this;
    const p = Math.hypot(vx, vy);
    const ax = vx / p;
    const ay = vy / p;
    // 얼굴 기준 가로(입 방향)·세로(위 방향). 직접 지정한 얼굴 정보가 없으면 화면 기준
    const ex = info ? info.ex : 1;
    const ey = info ? info.ey : 0;
    const upX = info ? info.upX : 0;
    const upY = info ? info.upY : -1;
    const rx = STRETCH.across * r; // 가로 범위
    const rUp = STRETCH.up * r; // 위(눈) 쪽 범위
    const rDown = STRETCH.down * r; // 아래(턱) 쪽 범위 — 넓어서 턱선이 같이 끌려온다
    const rMean = (rx + rUp + rDown) / 3;
    const rect = this.rectAround(cx, cy, Math.max(rx, rUp, rDown));
    const [c0, c1, r0, r1] = rect;
    for (let row = r0; row <= r1; row++) {
      for (let c = c0; c <= c1; c++) {
        // (눈·코 고정은 apply 에서 처리. 여기서 건너뛰면 높이가 그 경계에서 뚝 끊겨 음영 줄무늬가 생긴다)
        const i = row * cols + c;
        const ox = rest[i * 2] - cx;
        const oy = rest[i * 2 + 1] - cy;
        const fx = (ox * ex + oy * ey) / rx; // 얼굴 기준 가로
        const fyRaw = ox * upX + oy * upY; // 얼굴 기준 세로 (위 +)
        const fy = fyRaw / (fyRaw > 0 ? rUp : rDown);
        const s2 = fx * fx + fy * fy;
        if (s2 >= 1) continue;
        // (1−s²)⁴: 가운데가 둥글게 솟고 바깥으로 길고 완만하게 퍼진다 → 잡은 곳이 가장 많이 나오고
        // 뿌리는 넓게 따라오는 '물방울(텐트)' 모양. (1−s²)² 는 가운데가 평평해서 볼이 '판째로' 밀려 혹처럼 보였다
        const t = 1 - s2;
        const w = t * t * t * t;
        const along = p * w;
        // 늘어나는 쪽은 살짝 얇아지고 앞쪽은 살짝 두꺼워진다 (피부의 부피 보존)
        const al = (ox * ax + oy * ay) / rMean; // 당기는 방향 성분
        const be = (-ox * ay + oy * ax) / rMean; // 옆 성분
        const side = STRETCH_BULGE * p * 13.5 * al * be * w * (al > 0 ? 1 : 0.3);
        dispX[i] += ax * along - ay * side;
        dispY[i] += ay * along + ax * side;
        height[i] += STRETCH.height * along; // 당겨진 피부가 살짝 솟은 능선 (아주 옅은 음영)
      }
    }
    return rect;
  }

  /**
   * ① 파임: 누르는 곳에서 입 쪽으로 이어진 띠가 손가락 방향(n)으로 들어간다.
   *    띠의 모양은 입 쪽 방향(u)을 따르고, 움직이는 방향은 손가락이 민 방향(n)
   */
  addPush(h, info, ux, uy, nx, ny, s) {
    const { cols, rest, dispX, dispY, height } = this;
    const fw = info.fw;
    const dentR2 = (SQUEEZE.dentRadius * fw) ** 2;
    const cx = h.px;
    const cy = h.py;
    const ahead = Math.max(0.2 * fw, (h.gx - cx) * ux + (h.gy - cy) * uy); // 입 가운데에서 끝나도록
    const behind = SQUEEZE.behind * fw;
    const sideDown = SQUEEZE.side * fw;
    const sideUp = SQUEEZE.sideUp * fw;
    // 옆 좌표(be)가 + 일 때 위쪽인지 (볼 방향에 따라 다름)
    const plusIsUp = -uy * info.upX + ux * info.upY > 0;
    const sidePlus = plusIsUp ? sideUp : sideDown;
    const sideMinus = plusIsUp ? sideDown : sideUp;
    const p = Math.min(s * SQUEEZE.push, SQUEEZE.maxPush * ahead);
    const rect = this.rectAround(cx, cy, Math.max(ahead, behind, sideDown, sideUp));
    const [c0, c1, r0, r1] = rect;
    for (let row = r0; row <= r1; row++) {
      for (let c = c0; c <= c1; c++) {
        const i = row * cols + c;
        const ox = rest[i * 2] - cx;
        const oy = rest[i * 2 + 1] - cy;
        const a = ox * ux + oy * uy;
        const al = a / (a > 0 ? ahead : behind);
        const b = -ox * uy + oy * ux;
        const be = b / (b > 0 ? sidePlus : sideMinus);
        const s2 = al * al + be * be;
        if (s2 >= 1) continue;
        // (1−s²)³: 가장자리에서 시작할 때 곡률까지 0이라, 얼굴 윤곽이 '꺾이지 않고' 부드럽게 들어간다
        const t = 1 - s2;
        const w = p * t * t * t;
        dispX[i] += nx * w;
        dispY[i] += ny * w;
        // 손가락 자국: 누르는 곳이 오목하게 (높이를 낮춤 → 위쪽 벽은 그늘, 아래쪽은 빛)
        const d2 = (ox * ox + oy * oy) / dentR2;
        if (d2 < 1) height[i] -= SQUEEZE.dent * s * (1 - d2) * (1 - d2);
      }
    }
    return rect;
  }

  /** ② 볼 부풂: 손가락 위쪽(입 쪽으로 조금)을 중심으로 풍선처럼 바깥으로 퍼진다 */
  addPuff(h, info, ux, uy, s) {
    const { cols, rest, dispX, dispY, height } = this;
    const fw = info.fw;
    const cx = h.px + ux * SQUEEZE.puffIn * fw + info.upX * SQUEEZE.puffUp * fw;
    const cy = h.py + uy * SQUEEZE.puffIn * fw + info.upY * SQUEEZE.puffUp * fw;
    const R = SQUEEZE.puffRadius * fw;
    // 중심에서 거리 ρ 인 곳이 바깥으로 A·4.2·ρ(1−ρ²)³ 만큼 (ρ ≈ 0.38 에서 최대 A)
    // 세제곱이라 부푼 곳의 시작이 매끈하다 (윤곽이 물결치지 않게)
    const A = s * SQUEEZE.puff * 4.2;
    const rect = this.rectAround(cx, cy, R);
    const [c0, c1, r0, r1] = rect;
    const inv = 1 / R;
    for (let row = r0; row <= r1; row++) {
      for (let c = c0; c <= c1; c++) {
        const i = row * cols + c;
        const ox = (rest[i * 2] - cx) * inv;
        const oy = (rest[i * 2 + 1] - cy) * inv;
        const s2 = ox * ox + oy * oy;
        if (s2 >= 1) continue;
        const t = 1 - s2;
        const w = A * t * t * t;
        dispX[i] += ox * w;
        dispY[i] += oy * w;
        height[i] += SQUEEZE.dome * s * t * t * t; // 부푼 볼은 둥근 언덕 (위는 빛, 아래는 그늘)
      }
    }
    return rect;
  }

  /** ③ 입 모임: 가로로 좁아지고 위아래로 두툼해진다. 한쪽만 누르면 반대쪽으로 밀린다 */
  addPucker(info, left, right) {
    const { cols, rest, dispX, dispY, height } = this;
    const k = Math.min(1, (left + right) / 1.3); // 양쪽 다 세게 누르면 1
    const pout = SQUEEZE.pout * k * info.mh; // 입술이 앞으로 나온 높이
    const shift = (left - right) * SQUEEZE.shift * info.mh; // 왼쪽 볼을 누르면 오른쪽(+가로)으로
    const rx = 1.7 * info.mh; // 입 주변 영향 범위 (가로)
    const ry = 1.4 * info.mh; // (세로)
    const rx2 = 2.3 * info.mh; // 밀리는 범위 (조금 더 넓게)
    const ry2 = 1.8 * info.mh;
    const rect = this.rectAround(info.mx, info.my, Math.max(rx2, ry2));
    const [c0, c1, r0, r1] = rect;
    const { ex, ey, upX, upY } = info;
    for (let row = r0; row <= r1; row++) {
      for (let c = c0; c <= c1; c++) {
        const i = row * cols + c;
        const ox = rest[i * 2] - info.mx;
        const oy = rest[i * 2 + 1] - info.my;
        const x = ox * ex + oy * ey; // 입 기준 가로 좌표
        const y = ox * upX + oy * upY; // 입 기준 세로(위 +) 좌표
        const g = bump(Math.hypot(x / rx, y / ry));
        const g2 = bump(Math.hypot(x / rx2, y / ry2));
        if (g === 0 && g2 === 0) continue;
        const lx = -SQUEEZE.narrow * k * x * g + shift * g2; // 가로: 가운데로 모이고, 한쪽이면 밀림
        const ly = SQUEEZE.thick * k * y * g; // 세로: 위아래로 두툼하게
        dispX[i] += lx * ex + ly * upX;
        dispY[i] += lx * ey + ly * upY;
        // 뽀뽀 입: 입술이 앞으로 동그랗게 나온다
        height[i] += pout * bump(Math.hypot(x / (1.25 * info.mh), y / (0.9 * info.mh)));
      }
    }
    return rect;
  }

  /**
   * 입체감 음영: 정점마다 '높이'를 정하고, 위에서 비추는 빛을 얼마나 받는지로 밝기를 정한다.
   *   높이 = ① 손가락 자국(오목) + ② 부푼 볼(볼록) + ③ 나온 입술(볼록)   — 각 add* 함수에서 더해 둔 값
   *   밝기 = 기울어진 면이 빛을 받는 정도 (위를 향한 면은 밝게, 아래를 향한 면은 어둡게)
   *          − 오목한 주름 속은 빛이 덜 들어가서 조금 더 어둡게
   *   (변형된 그물의 '넓이 변화'로 높이를 자동 계산하는 방법도 해 봤지만, 눈·코 고정 경계에서
   *    계단 무늬 얼룩이 생겨서 모양을 직접 정한 높이만 쓴다)
   * @param {number} scale 길이 기준 (움직이는 얼굴 폭 × SHADE.skin)
   * @returns {number[]} 음영을 계산한 범위 [c0, c1, r0, r1]
   */
  computeShading(rects, lambda, scale) {
    const { cols, rows, height, shade, cellW, cellH } = this;
    const pad = 3;
    let c0 = Infinity;
    let c1 = -Infinity;
    let r0 = Infinity;
    let r1 = -Infinity;
    for (const [a, b, c, d] of rects) {
      c0 = Math.min(c0, a);
      c1 = Math.max(c1, b);
      r0 = Math.min(r0, c);
      r1 = Math.max(r1, d);
    }
    c0 = Math.max(0, c0 - pad);
    c1 = Math.min(cols - 1, c1 + pad);
    r0 = Math.max(0, r0 - pad);
    r1 = Math.min(rows - 1, r1 + pad);
    const w = c1 - c0 + 1;
    const n = w * (r1 - r0 + 1);
    if (!this.hBuf || this.hBuf.length < n) {
      this.hBuf = new Float32Array(n);
      this.hTmp = new Float32Array(n);
    }
    const H = this.hBuf;
    const T = this.hTmp;

    // 높이 지도 (접힘 방지로 줄인 비율 λ 만큼 같이 줄인다)
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) H[(r - r0) * w + (c - c0)] = height[r * cols + c] * lambda;
    }

    // 3×3 평균으로 한 번 부드럽게 (격자 무늬가 음영에 비치지 않게)
    const rowsN = r1 - r0 + 1;
    for (let y = 0; y < rowsN; y++) {
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        T[k] = (H[x > 0 ? k - 1 : k] + H[k] + H[x < w - 1 ? k + 1 : k]) / 3;
      }
    }
    for (let y = 0; y < rowsN; y++) {
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        H[k] = (T[y > 0 ? k - w : k] + T[k] + T[y < rowsN - 1 ? k + w : k]) / 3;
      }
    }

    // 빛 받는 정도 → 밝기
    const [lx, ly, lz] = LIGHT;
    const crease = SHADE.crease * scale;
    for (let y = 0; y < rowsN; y++) {
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        const kl = x > 0 ? k - 1 : k;
        const kr = x < w - 1 ? k + 1 : k;
        const ku = y > 0 ? k - w : k;
        const kd = y < rowsN - 1 ? k + w : k;
        const hx = kr !== kl ? (H[kr] - H[kl]) / ((kr - kl) * cellW) : 0; // 가로 기울기
        const hy = kd !== ku ? (H[kd] - H[ku]) / (((kd - ku) / w) * cellH) : 0; // 세로 기울기
        // 면의 방향 (−hx, −hy, 1) 과 빛 방향의 내적 → 평평할 때(lz) 대비 비율
        const lit = (-hx * lx - hy * ly + lz) / Math.sqrt(1 + hx * hx + hy * hy);
        let v = 1 + SHADE.strength * (lit / lz - 1);
        // 오목한 곳(주변보다 낮은 골짜기)은 빛이 덜 들어간다
        const lap = (H[kr] + H[kl] - 2 * H[k]) / (cellW * cellW) + (H[kd] + H[ku] - 2 * H[k]) / (cellH * cellH);
        if (lap > 0) v -= crease * lap;
        shade[(r0 + y) * cols + c0 + x] = Math.min(SHADE.max, Math.max(SHADE.min, v));
      }
    }
    return [c0, c1, r0, r1];
  }

  /** 원 (cx, cy, r) 을 덮는 정점 사각형 [c0, c1, r0, r1] */
  rectAround(cx, cy, r) {
    return [
      Math.max(0, Math.floor((cx - r) / this.cellW)),
      Math.min(this.cols - 1, Math.ceil((cx + r) / this.cellW)),
      Math.max(0, Math.floor((cy - r) / this.cellH)),
      Math.min(this.rows - 1, Math.ceil((cy + r) / this.cellH)),
    ];
  }

  /**
   * 이동량 × lambda 를 실제 위치에 적용
   *  · 얼굴 층: 눈·코 고정, 테두리 처리까지 한 이동량 그대로
   *  · 배경 층: 얼굴 안은 같게, 얼굴 밖은 '얼굴 쪽으로 끌려 들어오는' 성분만
   */
  apply(rects, lambda) {
    const { cols, rest, positions, positionsBg, dispX, dispY, mobility, approachMob, awayX, awayY } = this;
    const { faceIn, outX, outY, photoW, photoH } = this;
    const invF = 1 / this.edgeFeather;
    for (const [c0, c1, r0, r1] of rects) {
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const i = r * cols + c;
          const x = rest[i * 2];
          const y = rest[i * 2 + 1];
          let dx = dispX[i] * lambda;
          let dy = dispY[i] * lambda;
          // 눈·코 고정: 고정 영역 '쪽으로' 들어가는 성분은 approachMob, 나머지(옆으로 미끄러짐·멀어짐)는 mobility
          const m = mobility[i];
          const ma = approachMob[i];
          if (ma < 1) {
            const nx = awayX[i];
            const ny = awayY[i];
            const dn = dx * nx + dy * ny;
            if (dn < 0) {
              const tx = dx - dn * nx;
              const ty = dy - dn * ny;
              dx = tx * m + dn * nx * ma;
              dy = ty * m + dn * ny * ma;
            } else {
              dx *= m;
              dy *= m;
            }
          }
          // 왼쪽 테두리에서 오른쪽으로(안쪽으로) 움직이면 빈 곳이 생기므로 줄인다. 나머지 세 변도 같은 원리
          if (dx > 0) dx *= smooth01(x * invF);
          else if (dx < 0) dx *= smooth01((photoW - x) * invF);
          if (dy > 0) dy *= smooth01(y * invF);
          else if (dy < 0) dy *= smooth01((photoH - y) * invF);
          positions[i * 2] = x + dx;
          positions[i * 2 + 1] = y + dy;

          // 배경 층
          const fin = faceIn[i];
          if (fin >= 1) {
            positionsBg[i * 2] = x + dx;
            positionsBg[i * 2 + 1] = y + dy;
          } else {
            const inward = Math.min(0, dx * outX[i] + dy * outY[i]); // 얼굴 쪽으로 끌리는 양 (음수)
            positionsBg[i * 2] = x + fin * dx + (1 - fin) * inward * outX[i];
            positionsBg[i * 2 + 1] = y + fin * dy + (1 - fin) * inward * outY[i];
          }
        }
      }
    }
  }

  /**
   * 얼굴 층에서 '보이는' 칸에 너무 찌그러지거나 뒤집힌 삼각형이 있는지.
   * (얼굴 밖 칸은 얼굴 층에서 투명하고, 배경 층은 얼굴에 가려지는 곳만 겹치므로 검사하지 않는다)
   */
  hasFold(rects) {
    const { cols, positions: p, visible } = this;
    const minCross = this.cellW * this.cellH * MIN_AREA_RATIO; // 외적 = 삼각형 넓이 × 2
    for (const [c0, c1, r0, r1] of rects) {
      for (let r = r0; r < r1; r++) {
        for (let c = c0; c < c1; c++) {
          const i = r * cols + c;
          if (!(visible[i] | visible[i + 1] | visible[i + cols] | visible[i + cols + 1])) continue;
          const a = i * 2;
          const b = a + 2;
          const d = a + cols * 2;
          const e = d + 2;
          if (cross(p, a, b, d) < minCross || cross(p, b, e, d) < minCross) return true;
        }
      }
    }
    return false;
  }
}

/**
 * 얼굴 윤곽 다각형. AI 얼굴은 윤곽선 점(살짝 바깥으로 3% 넓힘),
 * 직접 지정한 얼굴은 볼·입 위치로 어림한 타원.
 */
function silhouetteOf(face) {
  if (face.landmarks) {
    const pts = LM.faceOval.map((i) => face.landmarks[i]);
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    return convexHull(pts.map((p) => ({ x: cx + (p.x - cx) * 1.03, y: cy + (p.y - cy) * 1.03 })));
  }
  const fw = face.faceWidth;
  const ex = face.mouthRight.x - face.mouthLeft.x;
  const ey = face.mouthRight.y - face.mouthLeft.y;
  const len = Math.hypot(ex, ey) || 1;
  const ux = ex / len;
  const uy = ey / len;
  // 입보다 얼굴 폭의 25% 위가 얼굴 가운데쯤
  const cx = face.mouthCenter.x + uy * 0.25 * fw;
  const cy = face.mouthCenter.y - ux * 0.25 * fw;
  const pts = [];
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2;
    const x = Math.cos(a) * 0.55 * fw;
    const y = Math.sin(a) * 0.72 * fw;
    pts.push({ x: cx + x * ux - y * uy, y: cy + x * uy + y * ux });
  }
  return convexHull(pts);
}

/**
 * 볼록 다각형 hull 과 점 (x, y): 안에 있는지, 테두리까지 거리,
 * 가장 가까운 테두리 점 → (x, y) 벡터 (nx, ny)
 */
function hullDistance(hull, x, y) {
  let inside = true;
  let nearest = Infinity;
  let nx = 0;
  let ny = 0;
  for (let k = 0; k < hull.length; k++) {
    const p = hull[k];
    const q = hull[(k + 1) % hull.length];
    const ex = q.x - p.x;
    const ey = q.y - p.y;
    const vx = x - p.x;
    const vy = y - p.y;
    if (ex * vy - ey * vx < 0) inside = false; // 시계 반대 방향 다각형의 바깥쪽
    const el2 = ex * ex + ey * ey || 1;
    const t = Math.min(1, Math.max(0, (vx * ex + vy * ey) / el2));
    const ox = vx - ex * t;
    const oy = vy - ey * t;
    const dd = ox * ox + oy * oy;
    if (dd < nearest) {
      nearest = dd;
      nx = ox;
      ny = oy;
    }
  }
  return { inside, dist: inside ? 0 : Math.sqrt(nearest), nx, ny };
}

/** 벡터 배열을 길이 1로 */
function normalizeField(xs, ys) {
  for (let i = 0; i < xs.length; i++) {
    const len = Math.hypot(xs[i], ys[i]);
    if (len > 1e-9) {
      xs[i] /= len;
      ys[i] /= len;
    }
  }
}

/**
 * 점들을 감싸는 가장 작은 볼록 다각형 (Andrew 단조 사슬 알고리즘).
 * 결과는 (화면 좌표에서) 시계 반대 방향 = 외적이 양수인 순서
 */
function convexHull(points) {
  const pts = points.map((p) => ({ x: p.x, y: p.y })).sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const turn = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && turn(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && turn(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/**
 * 흑백 지도(Uint8Array)를 가로·세로로 평균 내어 흐리게 한다 (상자 흐림).
 * 이동 합계(sliding window)를 써서 반경이 커도 빠르다.
 */
function boxBlur(data, w, h, r) {
  const line = new Float32Array(Math.max(w, h));
  const pass = (count, len, index) => {
    for (let a = 0; a < count; a++) {
      for (let b = 0; b < len; b++) line[b] = data[index(a, b)];
      let sum = 0;
      for (let b = -r; b <= r; b++) sum += line[Math.min(len - 1, Math.max(0, b))];
      for (let b = 0; b < len; b++) {
        data[index(a, b)] = Math.round(sum / (2 * r + 1));
        sum += line[Math.min(len - 1, b + r + 1)] - line[Math.max(0, b - r)];
      }
    }
  };
  pass(h, w, (y, x) => y * w + x); // 가로
  pass(w, h, (x, y) => y * w + x); // 세로
}

/** 0~1 로 자른 뒤 부드러운 S자 곡선 (smoothstep) */
function smooth01(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

/** 가운데 1, |t| ≥ 1 에서 0 인 둥근 언덕 모양 (1 − t²)² */
function bump(t) {
  const s = 1 - t * t;
  return s > 0 ? s * s : 0;
}

/** 삼각형 (i, j, k) 의 외적 = 넓이×2. 원래 방향이면 양수, 뒤집히면 음수 */
function cross(p, i, j, k) {
  return (p[j] - p[i]) * (p[k + 1] - p[i + 1]) - (p[j + 1] - p[i + 1]) * (p[k] - p[i]);
}
