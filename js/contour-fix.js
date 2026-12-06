// =============================================================
// contour-fix.js — 고개 돌린 얼굴: 먼 쪽 볼 윤곽을 실제 볼 끝선까지 옮기기
// -------------------------------------------------------------
// 얼굴을 옆으로 돌린 사진에서는 AI 얼굴 점(Face Landmarker)의 '먼 쪽'(카메라에서 멀어진 쪽) 윤곽 점이
// 실제 볼 끝선보다 얼굴 폭의 7~13% 안쪽에 찍힌다. 얼굴 층(볼과 같이 움직이는 부분)은 이 윤곽으로 오리므로
//   · 윤곽과 실제 볼 끝선 사이의 볼 살은 배경 층에 남아 제자리에 있고
//   · 늘린 얼굴 층은 볼 '가운데'를 자른 가짜 끝선을 드러낸다
// → 늘리면 끝선이 중간에 끊기고, 광대 쪽과 이어지지 않고 색이 다르고, (아기 사진처럼) 끝이 뿌옇게 보였다.
//
// 그래서 여러 부위 구분 AI(body-segmenter.js)의 '얼굴 피부' 지도로 실제 볼 끝선을 찾아 먼 쪽 윤곽 점을 거기까지 옮긴다.
//   1. 고개를 돌린 정도 = 코끝에서 양쪽 귀 앞 점까지 거리의 비 (시험 사진: 정면 0.97~1.12, 돌린 사진 1.8~3.6).
//      TURN.from(1.3) 미만이면 손대지 않고(정면 사진은 예전과 똑같다), TURN.full(1.6)까지 옮기는 양을 0 → 100% 로
//   2. 먼 쪽 윤곽 점(관자놀이 아래 ~ 턱 옆 8개)마다 얼굴 가운데에서 바깥쪽으로 조금씩 나가며
//      '얼굴 피부일 확률'이 50% 아래로 떨어지는 곳까지 간다 (최대 얼굴 폭의 20%)
//   3. 이웃 점과 가운데 값으로 고르고(한 점만 튀지 않게), 양 끝 점은 덜 옮겨 원래 윤곽과 매끈하게 잇는다
//
// 이 AI는 귀도 '얼굴 피부'로 본다 → 먼 쪽에서 볼–귀 경계(ear-edge.js)를 찾았으면 그쪽은 옮기지 않는다 (귀까지 넘어가지 않게).
// 다른 사람 얼굴에 닿으면 거기서 멈춘다 (볼을 맞댄 단체사진).
// 고친 얼굴은 warp-field.js 만 쓴다. 볼을 잡는 위치·크기(physics.js)는 원래 얼굴 그대로다.
// 사진은 폰 밖으로 나가지 않는다 — 브라우저 안에서 만든 AI 결과 지도를 읽기만 한다.
// =============================================================

import { LM } from './face-rig.js';

// 먼 쪽 윤곽 점 (위 → 아래). 귀 앞 가운데 점(234 / 454) 번호로 어느 쪽인지 고른다
const CHAINS = {
  234: [162, 127, 234, 93, 132, 58, 172, 136], // 본인 오른쪽
  454: [389, 356, 454, 323, 361, 288, 397, 365], // 본인 왼쪽
};
// 점마다 옮기는 비율: 양 끝(관자놀이·턱 옆)은 그대로, 그 다음 점은 절반 → 고친 곳과 원래 윤곽이 계단 없이 이어진다
const TAPER = [0, 0.5, 1, 1, 1, 1, 0.5, 0];

export const TURN = {
  from: 1.3, // 고개 돌린 정도(위 1번)가 이보다 작으면 손대지 않는다
  full: 1.6, // 이 이상이면 찾은 만큼 다 옮긴다 (사이는 비례)
  skin: 0.5, // '얼굴 피부일 확률'이 이 아래로 떨어지는 곳 = 실제 볼 끝선
  step: 0.005, // 바깥으로 나가며 확인하는 간격 (얼굴 폭 대비)
  max: 0.2, // 가장 많이 옮기는 거리 (얼굴 폭 대비)
};

/**
 * 고개 돌린 얼굴의 먼 쪽 윤곽 점을 실제 볼 끝선까지 옮긴 얼굴 목록을 만든다.
 * @param {Array} faces 얼굴 리그 목록 (face-rig.js)
 * @param {{width:number, height:number, face:Uint8Array}} map body-segmenter.js 의 결과 (face = 얼굴 피부일 확률 0~255)
 * @param {Array<{face:number, point:number}>} earEdges ear-edge.js 의 결과 (원래 얼굴로 찾은 것)
 * @param {number} photoW 사진 폭
 * @param {number} photoH 사진 높이
 * @returns {Array|null} 고친 얼굴 목록 — 고친 얼굴은 landmarks 가 바뀌고 turnFix { base(원래 점), farPoint, amount, shift } 가 붙는다.
 *   고칠 얼굴이 없으면 null
 */
export function fixTurnedContours(faces, map, earEdges, photoW, photoH) {
  if (!map || !map.face || !faces.length) return null;
  const sx = map.width / photoW;
  const sy = map.height / photoH;
  // 사진 좌표 (x, y)가 얼굴 피부일 확률 (0~1)
  const skinAt = (x, y) => {
    const mx = Math.min(map.width - 1, Math.max(0, Math.floor(x * sx)));
    const my = Math.min(map.height - 1, Math.max(0, Math.floor(y * sy)));
    return map.face[my * map.width + mx] / 255;
  };
  const ovals = faces.map((f) => (f.landmarks ? LM.faceOval.map((i) => f.landmarks[i]) : null));

  let changed = false;
  const out = faces.map((face, k) => {
    const lm = face.landmarks;
    if (!lm) return face; // 직접 지정한 얼굴은 윤곽 점이 없다
    const fw = face.faceWidth;
    const dist = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
    const toR = dist(1, 234); // 코끝 → 본인 오른쪽 귀 앞
    const toL = dist(1, 454);
    const ratio = Math.max(toR, toL) / Math.max(1e-6, Math.min(toR, toL));
    const amount = clamp01((ratio - TURN.from) / (TURN.full - TURN.from));
    if (amount <= 0) return face;
    // 먼 쪽 = 코끝에서 더 가까운 쪽 (고개를 돌리면 먼 쪽 볼이 납작하게 보인다)
    const farPoint = toL < toR ? 454 : 234;
    if (earEdges && earEdges.some((e) => e.face === k && e.point === farPoint)) return face;

    const chain = CHAINS[farPoint];
    // 얼굴 가운데 (윤곽 점들의 평균) → 점마다 바깥쪽 방향
    const oval = ovals[k];
    const cx = oval.reduce((s, p) => s + p.x, 0) / oval.length;
    const cy = oval.reduce((s, p) => s + p.y, 0) / oval.length;
    const step = TURN.step * fw;
    const reach = TURN.max * fw;
    const found = chain.map((id) => {
      const p = lm[id];
      const len = Math.hypot(p.x - cx, p.y - cy) || 1;
      const ux = (p.x - cx) / len;
      const uy = (p.y - cy) / len;
      // 윤곽 점 자리부터 피부가 아니면(머리카락이 덮었거나 이미 볼 밖) 옮기지 않는다
      if (skinAt(p.x, p.y) < TURN.skin) return { ux, uy, d: 0 };
      let d = 0;
      while (d + step <= reach) {
        const x = p.x + ux * (d + step);
        const y = p.y + uy * (d + step);
        if (x < 0 || y < 0 || x > photoW || y > photoH) break; // 사진 밖
        if (skinAt(x, y) < TURN.skin) break; // 실제 볼 끝선
        if (ovals.some((o, j) => j !== k && o && insidePolygon(o, x, y))) break; // 다른 사람 얼굴
        d += step;
      }
      return { ux, uy, d };
    });
    // 이웃과 가운데 값 (한 점만 튀어나가거나 들어가지 않게)
    const smooth = found.map((_, j) => {
      const a = found[Math.max(0, j - 1)].d;
      const b = found[j].d;
      const c = found[Math.min(found.length - 1, j + 1)].d;
      return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
    });
    const shift = smooth.map((d, j) => d * TAPER[j] * amount);
    if (!shift.some((d) => d > 0)) return face;

    const moved = lm.slice();
    chain.forEach((id, j) => {
      moved[id] = { ...lm[id], x: lm[id].x + found[j].ux * shift[j], y: lm[id].y + found[j].uy * shift[j] };
    });
    changed = true;
    return { ...face, landmarks: moved, turnFix: { base: lm, farPoint, amount, shift } };
  });
  return changed ? out : null;
}

/** 점 (x, y)가 다각형(꼭짓점 순서대로) 안에 있는지 */
function insidePolygon(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j];
    const b = poly[i];
    if (b.y > y !== a.y > y && x < ((a.x - b.x) * (y - b.y)) / (a.y - b.y) + b.x) inside = !inside;
  }
  return inside;
}

function clamp01(t) {
  return Math.max(0, Math.min(1, t));
}
