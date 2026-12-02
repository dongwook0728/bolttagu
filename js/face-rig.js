// =============================================================
// face-rig.js — 얼굴 점 478개 → '볼·입 조절점'
// -------------------------------------------------------------
// 얼굴 점은 너무 많아서 그대로 쓰기 어렵다. 이 파일은 그중에서
// "볼을 어디서 잡을지, 입꼬리가 어디인지, 얼굴이 얼마나 큰지"만 뽑아
// 이후 단계(변형·물리·볼-입 연동)가 쓰기 쉬운 형태(리그, rig)로 정리한다.
//
// 번호는 MediaPipe 얼굴 메시(Face Mesh)의 공식 점 번호다.
// 'R/L'은 사진 속 '본인' 기준(본인의 오른쪽 = 정면 사진에서는 화면 왼쪽).
// 화면에서 쓸 때는 실제 x 좌표를 비교해 left(화면 왼쪽)/right(화면 오른쪽)로 다시 나눈다.
// =============================================================

export const LM = {
  // 입
  mouthCornerR: 61, // 입꼬리
  mouthCornerL: 291,
  upperLipTop: 0, // 윗입술 바깥 위
  lowerLipBottom: 17, // 아랫입술 바깥 아래
  upperLipInner: 13, // 입술 사이(위)
  lowerLipInner: 14, // 입술 사이(아래)
  // 볼 — 광대 아래 / 콧방울 옆 / 입꼬리 옆, 세 점의 평균을 볼 중심으로 쓴다
  cheekR: [50, 205, 187],
  cheekL: [280, 425, 411],
  // 얼굴 폭을 잴 때 쓰는 양쪽 끝(귀 앞)
  faceEdgeR: 234,
  faceEdgeL: 454,
  // 고정할 부위 (3단계에서 '움직이면 안 되는 곳'으로 사용)
  noseTip: 1,
  eyeOuterR: 33,
  eyeOuterL: 263,
  // 얼굴 윤곽선 (이마 위 → 오른쪽 → 턱 → 왼쪽 순서)
  faceOval: [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
    152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
  ],
};

/** 두 점의 거리 */
export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function average(points) {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}

function pt(p) {
  return { x: p.x, y: p.y };
}

/**
 * AI가 찾은 얼굴 점 → 리그
 * @param {Array<{x,y,z}>} lm 사진 픽셀 좌표의 얼굴 점 478개
 */
export function rigFromLandmarks(lm) {
  let cheekA = average(LM.cheekR.map((i) => lm[i])); // 본인 오른쪽 볼
  let cheekB = average(LM.cheekL.map((i) => lm[i]));
  let cornerA = pt(lm[LM.mouthCornerR]);
  let cornerB = pt(lm[LM.mouthCornerL]);

  // 화면 기준 왼쪽/오른쪽으로 정리 (셀카 좌우반전 사진이어도 헷갈리지 않게)
  if (cornerA.x > cornerB.x) {
    [cheekA, cheekB] = [cheekB, cheekA];
    [cornerA, cornerB] = [cornerB, cornerA];
  }

  const faceWidth = dist(lm[LM.faceEdgeR], lm[LM.faceEdgeL]);
  const xs = lm.map((p) => p.x);
  const ys = lm.map((p) => p.y);

  return {
    manual: false,
    landmarks: lm,
    cheekLeft: cheekA,
    cheekRight: cheekB,
    mouthLeft: cornerA,
    mouthRight: cornerB,
    mouthTop: pt(lm[LM.upperLipTop]),
    mouthBottom: pt(lm[LM.lowerLipBottom]),
    mouthCenter: average([lm[LM.upperLipInner], lm[LM.lowerLipInner]]),
    faceWidth,
    // 볼을 잡을 수 있는 반경: 얼굴 폭에 비례 (3단계에서 손맛을 보며 조정)
    cheekRadius: faceWidth * 0.2,
    box: {
      x: Math.min(...xs),
      y: Math.min(...ys),
      w: Math.max(...xs) - Math.min(...xs),
      h: Math.max(...ys) - Math.min(...ys),
    },
  };
}

/**
 * 직접 지정한 점(볼 1~2개 + 입) → 리그
 * 얼굴 점이 없으므로 볼·입 사이 거리로 얼굴 크기를 어림한다.
 * 옆모습이나 얼굴이 반만 나온 사진을 위해 볼은 하나만 있어도 된다(cheek2 = null).
 */
export function rigFromManual(cheek1, cheek2, mouth) {
  let cheekLeft = null;
  let cheekRight = null;
  let faceWidth;
  let ux = 1; // 얼굴의 '가로' 방향 (얼굴이 기울어져도 그 방향을 따르도록)
  let uy = 0;

  if (cheek2) {
    [cheekLeft, cheekRight] = cheek1.x <= cheek2.x ? [cheek1, cheek2] : [cheek2, cheek1];
    const span = dist(cheekLeft, cheekRight) || 1; // 두 볼 사이 거리
    faceWidth = span * 1.6; // 얼굴 폭 ≈ 두 볼 중심 사이 거리의 1.6배
    ux = (cheekRight.x - cheekLeft.x) / span;
    uy = (cheekRight.y - cheekLeft.y) / span;
  } else {
    // 볼 하나: 볼이 입보다 왼쪽이면 왼쪽 볼. 얼굴 폭 ≈ 볼~입 거리의 3배
    if (cheek1.x <= mouth.x) cheekLeft = cheek1;
    else cheekRight = cheek1;
    faceWidth = (dist(cheek1, mouth) || 1) * 3;
  }

  const half = faceWidth * 0.16; // 입 폭의 절반
  const lipHalf = faceWidth * 0.055; // 입 높이의 절반
  const cheeks = [cheekLeft, cheekRight].filter(Boolean);
  const xs = [...cheeks.map((c) => c.x), mouth.x];
  const ys = [...cheeks.map((c) => c.y), mouth.y];

  return {
    manual: true,
    landmarks: null,
    cheekLeft,
    cheekRight,
    mouthLeft: { x: mouth.x - ux * half, y: mouth.y - uy * half },
    mouthRight: { x: mouth.x + ux * half, y: mouth.y + uy * half },
    mouthTop: { x: mouth.x + uy * lipHalf, y: mouth.y - ux * lipHalf },
    mouthBottom: { x: mouth.x - uy * lipHalf, y: mouth.y + ux * lipHalf },
    mouthCenter: { ...mouth },
    faceWidth,
    cheekRadius: faceWidth * 0.2,
    box: {
      x: Math.min(...xs) - faceWidth * 0.2,
      y: Math.min(...ys) - faceWidth * 0.6,
      w: Math.max(...xs) - Math.min(...xs) + faceWidth * 0.4,
      h: Math.max(...ys) - Math.min(...ys) + faceWidth * 0.8,
    },
  };
}
