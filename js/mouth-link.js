// =============================================================
// mouth-link.js — 볼과 입의 연동 ("입이 볼을 따라 살아 있는 것처럼")
// -------------------------------------------------------------
// ■ 지연·관성 (MouthLag)
//   입은 볼에 붙어 있지만 볼보다 살짝 늦게, 살짝 더 출렁이며 따라온다.
//   볼 핸들마다 '입이 느끼는 볼 이동량' m 을 따로 두고, 실제 볼 이동량 d 를 목표로 하는
//   더 느슨한 스프링으로 따라가게 한다.
//       가속도 = ω²·(d − m) − 2ζω·(속도)      (ω: 2.8Hz, ζ: 0.85)
//   → 볼을 확 당기면 입은 한 박자 늦게 따라가고, 볼이 멈추면 출렁임 없이 부드럽게 따라붙는다.
//   warp-field 는 입 주변(mouthWeight)에서만 d 대신 m 을 섞어 쓴다. 그래서 볼은 손가락에 딱 붙어
//   움직이고, 입 주변만 한 박자 늦게 따라온다. 멈춰 있으면 m = d 라서 모양은 똑같다.
//
// ■ 연동 규칙 (addMouthLink, 모두 '늦게 따라오는' m 으로 계산)
//   · 바깥으로 늘림 → 입꼬리가 볼을 더 따라가서 입이 옆으로 늘어나고, 입술은 위아래로 얇아진다
//   · 위로 당김     → 입꼬리가 올라간다 (smile 만큼 더. 입 가운데는 덜 움직여서 웃는 입 곡선이 생긴다)
//   · 아래로 당김   → 입꼬리가 내려간다
//   · 가운데로 찌부 → warp-field 의 addPucker (입 모임·뽀뽀 입·한쪽만 누르면 반대로 밀림)
// =============================================================

/** 입 연동 설정 */
export const MOUTH = {
  frequency: 2.8, // 입이 볼을 따라가는 빠르기 (Hz). 볼이 놓였을 때 돌아오는 빠르기(3.2Hz)보다 살짝 느리게
  damping: 0.85, // 감쇠비 ζ — 작을수록 입이 더 출렁인다 (0.5는 너무 출렁여서, 거의 출렁임 없이 늦게만 따라오게)
  region: 1.9, // 늦게 따라오는 '입 주변' 크기 (입 폭의 절반 대비, 가로). 세로는 이 값의 0.8배
  follow: 0.15, // 입꼬리가 볼의 '위아래' 움직임을 추가로 따라가는 비율 (위 → 웃는 입, 아래 → 시무룩한 입)
  followSide: 0, // 입꼬리가 볼의 '옆' 움직임을 추가로 따라가는 비율 (0.15였을 때 입이 너무 많이 늘어났다)
  sideDamp: 0.7, // 늘리기에서 입술·입꼬리 근처의 '옆' 움직임을 줄이는 정도 (입 가운데 70% → 입꼬리 약 40% 덜 움직임)
  //               → 끝까지 늘려도 입꼬리는 볼의 약 25%만 따라가 입 폭이 실제처럼 20~30% 정도만 늘어난다
  sideDampX: 2.0, // 줄이는 범위 (입 폭의 절반 대비) — 가로
  sideDampY: 1.1, //                                — 세로
  cornerRadius: 1.3, // 입꼬리를 끄는 범위 (입 폭의 절반 대비). 좁으면(0.95) 입꼬리만 꺾여 내려가/올라가 입술 선이 각졌다
  thin: 0.25, // 입이 옆으로 늘어날 때 입술이 얇아지는 정도 (입이 덜 늘어나게 바꾸면서 0.35 → 0.25)
  smile: 0.3, // 볼을 위로 밀 때 입꼬리가 '추가로' 올라가는 비율 (위로 올리기는 턱이 안 들리게 범위를 좁혀서
  //            입꼬리까지 잘 안 닿는다 → 입꼬리만 따로 올려 웃는 입을 만든다. 0.6은 입이 V자로 너무 웃어서 줄임)
};

/** 볼 하나에 대해 '입이 느끼는 볼 이동량' (볼보다 늦게, 살짝 출렁이며 따라감) */
export class MouthLag {
  constructor() {
    this.m = { x: 0, y: 0 };
    this.v = { x: 0, y: 0 };
  }

  /**
   * @param {{x:number,y:number}} d 실제 볼 이동량 (목표)
   * @param {number} limit 볼 최대 이동량 (출렁여도 이보다 많이 넘지 않게)
   * @param {number} dt 시간 간격(초)
   */
  step(d, limit, dt) {
    const w = 2 * Math.PI * MOUTH.frequency;
    const k = w * w;
    const c = 2 * MOUTH.damping * w;
    this.v.x += (k * (d.x - this.m.x) - c * this.v.x) * dt;
    this.v.y += (k * (d.y - this.m.y) - c * this.v.y) * dt;
    this.m.x += this.v.x * dt;
    this.m.y += this.v.y * dt;

    const len = Math.hypot(this.m.x, this.m.y);
    const max = limit * 1.1;
    if (len > max) {
      this.m.x *= max / len;
      this.m.y *= max / len;
    }
    // 목표에 충분히 붙었으면 딱 맞춘다 (계산을 멈출 수 있게)
    if (Math.hypot(d.x - this.m.x, d.y - this.m.y) < 0.05 && Math.hypot(this.v.x, this.v.y) < 0.5) {
      this.m.x = d.x;
      this.m.y = d.y;
      this.v.x = this.v.y = 0;
    }
  }

  /** 목표(d)에 붙어서 멈춰 있는지 */
  settledAt(d) {
    return this.m.x === d.x && this.m.y === d.y && this.v.x === 0 && this.v.y === 0;
  }

  reset() {
    this.m = { x: 0, y: 0 };
    this.v = { x: 0, y: 0 };
  }
}

/**
 * 입 주변 정도 (0~1): 입 가운데 1 → 바깥으로 부드럽게 0. 이 안에서는 볼 이동량 대신 '늦은' 값을 쓴다.
 * @param {object} info warp-field 의 faceInfo (mx, my, ex, ey, upX, upY, mh)
 */
export function mouthWeight(info, x, y) {
  const ox = x - info.mx;
  const oy = y - info.my;
  const rx = MOUTH.region * info.mh;
  const ry = rx * 0.8;
  const a = (ox * info.ex + oy * info.ey) / rx;
  const b = (ox * info.upX + oy * info.upY) / ry;
  const t = 1 - (a * a + b * b);
  return t > 0 ? t * t : 0;
}

/**
 * 늘리기에서 '옆' 움직임을 줄이는 정도 (0~sideDamp): 입 가운데에서 가장 크고, 입꼬리를 지나 볼 쪽으로 가며 0
 * @param {object} info warp-field 의 faceInfo
 */
export function mouthSideDamp(info, x, y) {
  const ox = x - info.mx;
  const oy = y - info.my;
  const a = (ox * info.ex + oy * info.ey) / (MOUTH.sideDampX * info.mh);
  const b = (ox * info.upX + oy * info.upY) / (MOUTH.sideDampY * info.mh);
  return MOUTH.sideDamp * bumpR(Math.hypot(a, b));
}

/**
 * 볼 → 입 연동 변형을 field 의 이동량(dispX/Y)에 더한다.
 * @param {import('./warp-field.js').WarpField} field
 * @param {object} info 얼굴 정보 (faceInfo)
 * @param {{left: ?{x:number,y:number,rise:number,limit:number}, right: ?{x:number,y:number,rise:number,limit:number}}} pulls
 *        양쪽 볼의 '늦게 따라오는' 늘리기 이동량 (찌부 성분은 뺀 것), rise = 위로 민 양(제한 전)
 * @returns {number[]} 건드린 범위 [c0, c1, r0, r1]
 */
export function addMouthLink(field, info, pulls) {
  const { cols, rest, dispX, dispY } = field;
  const { ex, ey, upX, upY, mh } = info;
  const cornerR = MOUTH.cornerRadius * mh;

  // 입이 옆으로 늘어난 정도 (0~1): 각 볼이 '바깥쪽'으로 당겨진 양 / 최대 이동량
  let widen = 0;
  for (const side of ['left', 'right']) {
    const p = pulls[side];
    if (!p) continue;
    const outward = side === 'left' ? -(p.x * ex + p.y * ey) : p.x * ex + p.y * ey;
    widen += Math.max(0, outward) / p.limit;
  }
  widen = Math.min(1, widen / 1.5); // 양쪽을 끝까지 당기면 1 (한쪽만 끝까지 당겨도 2/3)

  const reach = Math.max(2.2 * mh, MOUTH.region * mh);
  const rect = field.rectAround(info.mx, info.my, reach);
  const [c0, c1, r0, r1] = rect;
  const lipRx = 1.25 * mh; // 입술 범위
  const lipRy = 0.75 * mh;
  for (let row = r0; row <= r1; row++) {
    for (let c = c0; c <= c1; c++) {
      const i = row * cols + c;
      const x0 = rest[i * 2];
      const y0 = rest[i * 2 + 1];
      let dx = 0;
      let dy = 0;
      // ① 입꼬리가 볼을 더 따라간다 (바깥 → 입이 늘어남, 위 → 웃는 입, 아래 → 시무룩한 입)
      for (const side of ['left', 'right']) {
        const p = pulls[side];
        if (!p) continue;
        const corner = side === 'left' ? info.cornerL : info.cornerR;
        const g = bumpR(Math.hypot(x0 - corner.x, y0 - corner.y) / cornerR);
        if (g === 0) continue;
        // 볼 움직임을 입 기준 가로(옆)·세로(위아래)로 나눠 따로 따라간다
        const pSide = p.x * ex + p.y * ey;
        const pUp = p.x * upX + p.y * upY;
        dx += (MOUTH.followSide * pSide * ex + MOUTH.follow * pUp * upX) * g;
        dy += (MOUTH.followSide * pSide * ey + MOUTH.follow * pUp * upY) * g;
        // 위로 민 만큼 입꼬리를 더 올린다 (웃는 입). 볼은 눈 밑에 막혀 조금만 올라가도
        // 입꼬리는 손가락을 따라 더 올라간다 (rise = 제한 전 위로 민 양, 볼 최대 이동량까지만)
        const rise = Math.min(p.rise || 0, p.limit);
        dx += MOUTH.smile * rise * upX * g;
        dy += MOUTH.smile * rise * upY * g;
      }
      // ② 옆으로 늘어나면 입술이 위아래로 얇아진다 (입 선 쪽으로 모임)
      if (widen > 0) {
        const ox = x0 - info.mx;
        const oy = y0 - info.my;
        const x = ox * ex + oy * ey;
        const y = ox * upX + oy * upY;
        const g = bumpR(Math.hypot(x / lipRx, y / lipRy));
        if (g > 0) {
          const ly = -MOUTH.thin * widen * y * g;
          dx += ly * upX;
          dy += ly * upY;
        }
      }
      dispX[i] += dx;
      dispY[i] += dy;
    }
  }
  return rect;
}

/** 0에서 1, 1 이상에서 0 으로 매끈하게 줄어드는 종 모양 (1 − t²)² */
function bumpR(t) {
  const s = 1 - t * t;
  return s > 0 ? s * s : 0;
}
