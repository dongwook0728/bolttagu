// =============================================================
// ear-edge.js — 볼과 귀 사이 경계 찾기 (사진 밝기·붉은 정도로)
// -------------------------------------------------------------
// 얼굴 층(볼과 같이 움직이는 부분)은 얼굴 윤곽 점으로 오린다. 그런데 귀 앞에서는 윤곽 점이
// 실제 볼–귀 경계보다 조금 바깥(귀 쪽)에 찍히는 사진이 있어서, 그 사이 귀 앞쪽 조각(어둡고 붉은 띠)이
// 얼굴 층에 들어가 볼을 늘릴 때 볼 끝에 붙어 같이 끌려 나갔다.
//
// 귀 구분 AI는 없으므로(여러 부위 구분 AI도 귀를 '얼굴 피부'로 본다), 사진에서 직접 경계를 찾는다:
//   1. 귀 앞 윤곽 점(얼굴 쪽 4개)을 따라 촘촘히 표본을 잡고, 표본마다 얼굴 안팎 방향(법선)으로 밝기·붉은 정도를 읽는다
//   2. 안쪽(볼 쪽)과 바깥쪽(귀 쪽) 평균이 가장 크게 달라지는 곳 = 경계. 귀는 볼보다 어둡고 붉다
//   3. 믿을 수 있는 표본만 쓴다: 경계가 뚜렷하고, 안쪽이 볼 색이고, 바깥쪽이 볼보다 붉고 머리카락처럼 아주 어둡지 않을 때
//      (머리카락이 귀나 볼 옆을 덮은 사진은 손대지 않는다 — 머리카락은 볼보다 덜 붉다. 머리카락 층이 따로 맡는다)
//   4. 표본 사이를 매끈하게 이어, 경계 바깥(귀 쪽)을 덮는 다각형을 만든다 → warp-field.js 가 얼굴 층에서 뺀다
//
// 경계를 못 찾으면 다각형을 만들지 않는다 → 예전과 똑같이 동작한다.
// 사진은 폰 밖으로 나가지 않는다 — 브라우저 안에서 픽셀을 읽기만 한다.
// =============================================================

import { LM } from './face-rig.js';

// 귀 앞 윤곽 점 (위 → 아래). 본인 오른쪽 귀, 왼쪽 귀.
//   양 끝 점(관자놀이·턱 쪽)은 경계를 찾지 않고, 귀 앞 구간에서 찾은 경계를 이어서 서서히 줄이는 데만 쓴다
//   (귀 앞 구간 끝에서 바로 줄이면 귓불 맨 아래가 남아, 늘린 볼 끝에 작은 귀 점이 붙어 나왔다)
const SIDES = [
  [162, 127, 234, 93, 132, 58],
  [389, 356, 454, 323, 361, 288],
];

// 모든 길이는 얼굴 폭 대비
export const EAR_EDGE = {
  spacing: 0.006, // 표본 간격
  out: 0.03, // 윤곽 점에서 바깥(귀 쪽)으로 이만큼까지 경계를 찾는다
  in: 0.02, // 안쪽(볼 쪽)으로 이만큼까지 (더 깊은 곳은 볼을 깎을 위험이 커서 안 찾는다)
  half: 0.008, // 경계 양쪽 평균을 낼 폭
  ref: [0.025, 0.045], // 볼 색 기준을 잴 안쪽 범위
  contrast: 20, // 경계로 인정할 최소 차이 (밝기 + 붉은 정도 × 1.5, 0~255 단위)
  hairDark: 0.45, // 바깥쪽이 볼 밝기의 이만큼보다 어두우면 머리카락으로 보고 건너뛴다
  redder: 2, // 바깥쪽(귀)이 볼보다 이만큼 이상 붉어야 귀로 본다 (붉은 정도 = 빨강 − 초록, 0~255)
  skinRed: 10, // 안쪽(볼)의 붉은 정도가 이보다 낮으면 볼 피부가 아니라고 보고 건너뛴다
  inset: 0.003, // 경계에서 이만큼 안쪽부터 뺀다 (경계 위 반쯤 귀 색인 픽셀까지 빼려고)
  fill: 0.03, // 경계를 못 찾은 표본은 이 거리 안에서 가장 가까운 찾은 경계를 이어 쓴다
  endLen: 0.04, // 귀 앞 구간 밖(위: 관자놀이, 아래: 턱)으로 이 거리에 걸쳐 서서히 원래대로
  minValid: 0.3, // 믿을 만한 표본이 이 비율보다 적으면 그쪽 귀는 손대지 않는다
  far: 0.06, // 다각형 바깥쪽 끝 (얼굴 층을 넓혀 칠한 띠보다 바깥)
};

/**
 * 얼굴마다 양쪽 귀 앞에서 '귀 쪽' 다각형을 찾는다.
 * @param {HTMLCanvasElement} photo
 * @param {Array} faces 얼굴 리그 목록 (landmarks, faceWidth)
 * @returns {Array<{face:number, fw:number, polygon:Array<{x:number,y:number}>, point:number}>} point = 그쪽 귀 앞 가운데 윤곽 점 번호(234 또는 454)
 */
export function findEarEdges(photo, faces) {
  const out = [];
  let ctx = null;
  faces.forEach((face, k) => {
    if (!face.landmarks) return; // 직접 지정한 얼굴은 귀 위치를 모른다
    if (!ctx) ctx = photo.getContext('2d', { willReadFrequently: true });
    for (const ids of SIDES) {
      const polygon = findSide(ctx, photo, face, ids);
      if (polygon) out.push({ face: k, fw: face.faceWidth, polygon, point: ids[2] });
    }
  });
  return out;
}

function findSide(ctx, photo, face, ids) {
  const E = EAR_EDGE;
  const lm = face.landmarks;
  const fw = face.faceWidth;
  // 얼굴 가운데 (윤곽 점 평균) → 법선을 안쪽으로 맞출 때 쓴다
  let cx = 0;
  let cy = 0;
  for (const i of LM.faceOval) {
    cx += lm[i].x;
    cy += lm[i].y;
  }
  cx /= LM.faceOval.length;
  cy /= LM.faceOval.length;

  // 1. 윤곽 점을 이은 선 위에 촘촘한 표본 (core = 귀 앞 구간(양 끝 점 제외) 안인지, outside = 그 밖으로 떨어진 거리)
  const pts = ids.map((i) => lm[i]);
  const lens = [];
  let total = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const l = Math.hypot(pts[k + 1].x - pts[k].x, pts[k + 1].y - pts[k].y);
    lens.push(l);
    total += l;
  }
  if (total < 1) return null;
  const coreStart = lens[0];
  const coreEnd = total - lens[lens.length - 1];
  const count = Math.max(4, Math.round(total / (E.spacing * fw)));
  const samples = [];
  for (let j = 0; j <= count; j++) {
    let d = (j / count) * total;
    let k = 0;
    while (k < lens.length - 1 && d > lens[k]) d -= lens[k++];
    const u = lens[k] ? Math.min(1, d / lens[k]) : 0;
    const at = (j / count) * total;
    samples.push({
      x: pts[k].x + (pts[k + 1].x - pts[k].x) * u,
      y: pts[k].y + (pts[k + 1].y - pts[k].y) * u,
      outside: Math.max(0, coreStart - at, at - coreEnd),
    });
  }
  // 법선 (접선에 수직, 얼굴 가운데 쪽)
  samples.forEach((s, k) => {
    const p = samples[Math.max(0, k - 2)];
    const q = samples[Math.min(samples.length - 1, k + 2)];
    const tl = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    let nx = -(q.y - p.y) / tl;
    let ny = (q.x - p.x) / tl;
    if ((cx - s.x) * nx + (cy - s.y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    s.nx = nx;
    s.ny = ny;
  });

  // 2. 주변 사진 픽셀 (밝기, 붉은 정도 = 빨강 − 초록)
  const pad = (Math.max(E.out, E.ref[1]) + 0.02) * fw;
  const xs = samples.map((s) => s.x);
  const ys = samples.map((s) => s.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - pad));
  const y0 = Math.max(0, Math.floor(Math.min(...ys) - pad));
  const x1 = Math.min(photo.width, Math.ceil(Math.max(...xs) + pad));
  const y1 = Math.min(photo.height, Math.ceil(Math.max(...ys) + pad));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 3 || h < 3) return null;
  const rgba = ctx.getImageData(x0, y0, w, h).data;
  const lum = new Float32Array(w * h);
  const red = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * rgba[i * 4 + 2];
    red[i] = r - g;
  }
  const read = (arr, x, y) => {
    const fx = Math.min(w - 1.001, Math.max(0, x - x0 - 0.5));
    const fy = Math.min(h - 1.001, Math.max(0, y - y0 - 0.5));
    const ax = Math.floor(fx);
    const ay = Math.floor(fy);
    const tx = fx - ax;
    const ty = fy - ay;
    const i = ay * w + ax;
    return (arr[i] * (1 - tx) + arr[i + 1] * tx) * (1 - ty) + (arr[i + w] * (1 - tx) + arr[i + w + 1] * tx) * ty;
  };

  // 3. 표본마다 법선을 따라 읽고 경계 찾기
  const step = 0.001;
  const o0 = -E.out - E.half;
  const n = Math.round((E.ref[1] - o0) / step) + 1;
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const idx = (o) => Math.round((o - o0) / step);
  const hw = Math.round(E.half / step);
  const cut = new Float32Array(samples.length).fill(NaN); // 찾은 경계 (얼굴 폭 대비 오프셋, 안쪽 +)
  let valid = 0;
  let coreCount = 0;
  for (let k = 0; k < samples.length; k++) {
    const s = samples[k];
    if (s.outside > 0) continue; // 귀 앞 구간 밖은 찾지 않는다
    coreCount++;
    for (let j = 0; j < n; j++) {
      const o = (o0 + j * step) * fw;
      // 접선 방향으로 세 점 평균 (잡티 줄이기)
      let sl = 0;
      let sr = 0;
      for (const tt of [-0.004, 0, 0.004]) {
        const px = s.x + s.nx * o - s.ny * tt * fw;
        const py = s.y + s.ny * o + s.nx * tt * fw;
        sl += read(lum, px, py);
        sr += read(red, px, py);
      }
      L[j] = sl / 3;
      R[j] = sr / 3;
    }
    // 볼 색 기준 (안쪽 범위의 중앙값)
    const refL = [];
    const refR = [];
    for (let j = idx(E.ref[0]); j <= idx(E.ref[1]); j++) {
      refL.push(L[j]);
      refR.push(R[j]);
    }
    const Lc = median(refL);
    const Rc = median(refR);
    if (Lc < 50 || Rc < E.skinRed) continue; // 안쪽이 볼 색이 아님 (너무 어둡거나 붉은 기가 없음: 머리카락이 볼을 덮음 등)
    let best = -1;
    let bestC = 0;
    let bestOut = 0;
    let bestROut = 0;
    for (let j = idx(-E.out); j <= idx(E.in); j++) {
      let li = 0;
      let ri = 0;
      let lo = 0;
      let ro = 0;
      for (let q = 1; q <= hw; q++) {
        li += L[j + q];
        ri += R[j + q];
        lo += L[j - q];
        ro += R[j - q];
      }
      li /= hw;
      ri /= hw;
      lo /= hw;
      ro /= hw;
      // 안쪽은 볼 색이어야 한다 (볼 안의 점·그림자를 경계로 잘못 잡지 않게)
      if (Math.abs(li - Lc) > 0.15 * Lc + 6 || Math.abs(ri - Rc) > 12) continue;
      const c = Math.abs(li - lo) + 1.5 * Math.abs(ri - ro);
      if (c > bestC) {
        bestC = c;
        best = j;
        bestOut = lo;
        bestROut = ro;
      }
    }
    // 귀로 인정: 경계가 뚜렷하고, 바깥쪽이 머리카락처럼 아주 어둡지 않고, 볼보다 붉다(redder).
    //   귀는 볼보다 붉게 찍힌다(원본 셀카: 볼보다 7~11 더 붉음). 머리카락은 볼보다 훨씬 덜 붉어서(20 넘게 덜 붉음)
    //   머리카락이 볼을 덮은 사진에서 머리카락 경계를 귀로 잘못 잡아 볼 끝을 계단처럼 깎던 것을 막는다
    if (best < 0 || bestC < E.contrast || bestOut < E.hairDark * Lc) continue;
    if (bestROut < Rc + E.redder) continue;
    cut[k] = o0 + best * step + E.inset;
    valid++;
  }
  if (valid < E.minValid * coreCount) return null;

  // 4. 매끈하게: 믿을 만한 표본끼리 중앙값으로 튀는 값 없애기 → 못 찾은 곳은 가까운(fill 안) 찾은 값을 이어 쓰고,
  //    그래도 없으면 '안 뺌'(far) → 귀 앞 구간 밖으로 endLen 에 걸쳐 far 로 → 이웃 평균
  const med = new Float32Array(samples.length);
  for (let k = 0; k < samples.length; k++) {
    if (Number.isNaN(cut[k])) {
      med[k] = NaN;
      continue;
    }
    const win = [];
    for (let q = Math.max(0, k - 3); q <= Math.min(samples.length - 1, k + 3); q++) if (!Number.isNaN(cut[q])) win.push(cut[q]);
    med[k] = median(win);
  }
  const reach = Math.max(1, Math.round(E.fill / E.spacing));
  const filled = Array.from(med, (v, k) => {
    if (!Number.isNaN(v)) return v;
    for (let q = 1; q <= reach; q++) {
      if (k - q >= 0 && !Number.isNaN(med[k - q])) return med[k - q];
      if (k + q < med.length && !Number.isNaN(med[k + q])) return med[k + q];
    }
    return NaN;
  });
  const far = -E.far;
  const eff = samples.map((s, k) => {
    const taper = 1 - smooth01(s.outside / (E.endLen * fw));
    return Number.isNaN(filled[k]) ? far : far + (filled[k] - far) * taper;
  });
  const smooth = eff.map((_, k) => {
    let sum = 0;
    let m = 0;
    for (let q = Math.max(0, k - 2); q <= Math.min(eff.length - 1, k + 2); q++) {
      sum += eff[q];
      m++;
    }
    return sum / m;
  });

  // 다각형: 경계 선(안쪽) → 바깥 끝(far) 을 거꾸로
  const inner = samples.map((s, k) => ({ x: s.x + s.nx * smooth[k] * fw, y: s.y + s.ny * smooth[k] * fw }));
  const outer = samples.map((s) => ({ x: s.x + s.nx * far * fw, y: s.y + s.ny * far * fw })).reverse();
  return inner.concat(outer);
}

function median(arr) {
  if (!arr.length) return 0;
  const a = Array.from(arr).sort((p, q) => p - q);
  return a[a.length >> 1];
}

function smooth01(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}
