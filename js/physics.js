// =============================================================
// physics.js — 볼의 '피부 같은' 움직임
// -------------------------------------------------------------
// 볼 하나 = 핸들 하나. 핸들은 '원래 자리에서 얼마나 밀려났는가'(d)와 속도(v)를 가진다.
//
// ■ 잡고 있을 때
//   · 손가락이 움직인 만큼(raw) 볼이 따라오되, 많이 당길수록 덜 따라온다(뻑뻑해짐).
//       d = L · tanh(|raw| / L) · (raw 방향)
//     tanh 는 처음엔 직선(1:1로 따라옴)이다가 점점 L 에 다가가며 멈추는 곡선이다.
//     L(최대 이동량)은 변형 반경의 55% → warp-field 의 '접힘 없는 한계(65%)'보다 작다.
//   · 아무리 멀리 당겨도 손가락을 떼기 전까지는 놓치지 않는다 — 한계(L)에서 버티며 유지된다.
//   · 핸들은 '어디서 늘릴지(center)'와 '어디를 누르는지(pressPoint)'를 따로 기억한다.
//     입 쪽으로 밀면 warp-field 가 pressPoint 를 중심으로 '찌부' 모양을 만든다.
//
// ■ 놓았을 때: 감쇠 스프링
//     가속도 = −ω²·(1 + β·(|d|/L)²)·d − 2ζω·v
//   · ω(고유 진동수): 클수록 빨리 돌아온다 (3.2Hz)
//   · ζ(감쇠비): 1이면 출렁임 없이 멈춤, 작을수록 많이 출렁임. 0.55 = 한 번 살짝 출렁
//   · β: 많이 늘어난 상태일수록 더 세게 당겨지는 비선형 탄성 (진짜 피부처럼)
//
// ■ 톡 치기 (Poke)
//   볼을 톡 치면 그 자리에 '눌린 자국'이 생겼다가 튕겨 돌아온다. 자국 깊이 z 도 감쇠 스프링이다.
//   톡 치는 순간 z 에 속도를 한 번 주면(충격) → 재빨리 눌렸다가(z = 1) → 살짝 부풀며 튕기고(약 −0.37) → 멈춘다.
//   빠르게 여러 번 쳐도 자국마다 따로 움직인다 (볼 하나에 최대 3개).
//
// ■ 고정 모드 (SkinPhysics.setFrozen) — '시간 정지'
//   켜면 출렁이던 볼도 그 자리에서 멈추고, 그다음부터 당겼다 놓은 볼은 돌아가지 않고 그 모양 그대로 남는다.
//   · 볼(d)은 손을 떼는 순간 그 자리에 멈춘다. 입(MouthLag)은 볼을 마저 따라온 뒤 멈춘다 → 얼굴 모양이 어색하지 않게
//   · 톡 친 자국은 가장 깊이 눌린 순간에 멈춰서 보조개처럼 남는다
//   · 끄면 멈춰 있던 볼·자국이 평소처럼 스프링으로 출렁이며 돌아간다 (멈췄던 시간이 다시 흐르는 느낌)
//
// ■ 말랑함 슬라이더 (setSoftness)
//   0(단단) ~ 0.5(실제 피부, 기본) ~ 1(말랑). 돌아오는 빠르기(ω)·출렁임(ζ)·단단해지는 정도(β)를
//   세 가지 기준값 사이에서 이어지게 바꾼다. 톡 자국·입 따라오기도 같은 비율로 바뀐다.
//
// ■ 늘어남 슬라이더 (setStretch)
//   0(조금) ~ 0.5(기본) ~ 1(많이). 최대 이동량 L 을 변형 반경의 32% ~ 55% ~ 78% 로 바꾼다.
//   작은 움직임은 어느 쪽이든 손가락을 1:1로 따라오고, 많이 당겼을 때 어디서 멈추는지가 달라진다
//   (조금 = 일찍 뻑뻑해짐, 많이 = 멀리까지 늘어남).
//   늘리기의 실제 이동은 L × 0.85(warp-field 의 STRETCH.gain) 이하라서 가장 많이(78%)에서도 0.66r
//   → warp-field 의 '접힘 없는 한계(0.68r)' 안이다. 찌부·위로 당기기는 접힘 검사(λ)가 마저 막는다.
//
// ■ 입의 지연 (mouth-link.js 의 MouthLag)
//   핸들마다 '입이 느끼는 볼 이동량'을 따로 두고, 볼보다 느슨한 스프링으로 따라가게 한다.
//   잡고 있을 때도, 놓았을 때도 항상 계산한다 → 입은 늘 볼보다 한 박자 늦게, 살짝 더 출렁인다.
//
// ■ 고정 시간 간격
//   화면 주사율(60/90/120Hz)이나 순간 끊김과 상관없이 같은 느낌이 나도록,
//   항상 1/120초 단위로 잘라서 계산한다.
// =============================================================

/** 피부 느낌 설정값 (말랑함 슬라이더가 setSoftness 로 이 값들을 바꾼다) */
export const SKIN = {
  frequency: 3.2, // 돌아오는 빠르기 (Hz)
  damping: 0.55, // 감쇠비 ζ (작을수록 출렁) — 한 번 살짝(약 12%) 넘어갔다 돌아옴
  stiffening: 1.2, // β: 늘어날수록 단단해지는 정도
  limitRatio: 0.55, // 최대 이동량 L = 변형 반경 × 이 값 (늘어남 슬라이더가 0.32~0.78 로 바꾼다)
  followRate: 45, // 잡고 있을 때 손가락을 따라붙는 빠르기 (클수록 즉각적)
};

/** 톡 치기 설정 */
export const POKE = {
  frequency: 3.0, // 눌린 자국이 튕겨 돌아오는 빠르기 (Hz). 눌리는 데 약 0.07초, 다 멈추는 데 약 0.5초
  damping: 0.3, // 감쇠비 — 한 번 살짝(눌린 깊이의 약 37%) 부풀었다가 멈춘다 (0.4는 튕김이 1px 남짓이라 안 보였다)
  max: 3, // 볼 하나에 동시에 남는 자국 수
};

import { MouthLag, MOUTH } from './mouth-link.js';

// 말랑함 슬라이더의 양 끝과 가운데(= 위 기본값, 실제 피부)
//   단단: 빨리 돌아오고 거의 안 출렁임 / 말랑: 천천히 돌아오며 두어 번 출렁임 (과하지 않게)
const FIRM = { frequency: 4.2, damping: 0.75, stiffening: 1.6, pokeDamping: 0.42 };
const REAL = { frequency: SKIN.frequency, damping: SKIN.damping, stiffening: SKIN.stiffening, pokeDamping: POKE.damping };
const SOFT = { frequency: 2.5, damping: 0.4, stiffening: 0.8, pokeDamping: 0.24 };
const POKE_FREQ = POKE.frequency; // 실제 피부일 때 값 (볼과 같은 비율로 바꾼다)
const MOUTH_FREQ = MOUTH.frequency;

/**
 * 말랑함 바꾸기. 바로 다음 계산부터 적용된다.
 * @param {number} t 0(단단) ~ 0.5(실제 피부) ~ 1(말랑)
 */
export function setSoftness(t) {
  t = Math.min(1, Math.max(0, t));
  // 가운데(0.5)를 기준으로 단단 쪽·말랑 쪽을 따로 섞는다 → 0.5 는 정확히 기본값
  const [a, b, k] = t < 0.5 ? [FIRM, REAL, t / 0.5] : [REAL, SOFT, (t - 0.5) / 0.5];
  const mix = (key) => a[key] + (b[key] - a[key]) * k;
  SKIN.frequency = mix('frequency');
  SKIN.damping = mix('damping');
  SKIN.stiffening = mix('stiffening');
  POKE.damping = mix('pokeDamping');
  const ratio = SKIN.frequency / REAL.frequency;
  POKE.frequency = POKE_FREQ * ratio;
  MOUTH.frequency = MOUTH_FREQ * ratio; // 입도 볼과 같은 비율로 (늘 볼보다 살짝 늦게)
}

// 늘어남 슬라이더의 양 끝과 가운데(= 위 기본값)
const STRETCH_LIMIT = { less: 0.32, normal: SKIN.limitRatio, more: 0.78 };

/**
 * 볼이 늘어나는 정도 바꾸기. 바로 다음 계산부터 적용된다.
 * @param {number} t 0(조금) ~ 0.5(기본) ~ 1(많이)
 */
export function setStretch(t) {
  t = Math.min(1, Math.max(0, t));
  const { less, normal, more } = STRETCH_LIMIT;
  SKIN.limitRatio = t < 0.5 ? less + (normal - less) * (t / 0.5) : normal + (more - normal) * ((t - 0.5) / 0.5);
}

const STEP = 1 / 120; // 물리 계산 간격 (초)
const MAX_FRAME = 1 / 20; // 한 프레임이 이보다 길면(앱 전환 등) 잘라서 폭주를 막는다

export class CheekHandle {
  /**
   * @param {object} o
   * @param {{x:number,y:number}} o.rest 볼 중심 (사진 좌표)
   * @param {number} o.radius 변형 반경 (사진 px)
   * @param {{x:number,y:number}} o.outward 얼굴 바깥쪽 방향 (단위 벡터)
   * @param {{x:number,y:number}} o.gather 찌부할 때 살이 모이는 곳 (입 가운데)
   * @param {number} o.edgeDist 볼 중심 ~ 얼굴 옆선 거리 (사진 px)
   * @param {{out:number, in:number, side:number}} o.reach 잡을 수 있는 거리 (바깥쪽/안쪽/위아래)
   * @param {number} o.centerSlack 늘릴 때 변형 중심이 볼 중심에서 벗어날 수 있는 거리
   */
  constructor({ rest, radius, outward, gather, edgeDist, reach, centerSlack }) {
    this.rest = { ...rest };
    this.center = { ...rest }; // 늘릴 때 변형의 중심 (손가락 쪽으로 살짝 이동)
    this.pressPoint = { ...rest }; // 찌부할 때 변형의 중심 = 손가락이 누르는 곳 (얼굴 옆선까지)
    this.radius = radius;
    this.outward = outward;
    this.gather = gather;
    this.edgeDist = edgeDist;
    this.reach = reach;
    this.centerSlack = centerSlack;
    this.d = { x: 0, y: 0 }; // 밀려난 양
    this.v = { x: 0, y: 0 }; // 속도
    this.target = { x: 0, y: 0 }; // 잡고 있을 때 따라갈 목표
    this.grabbed = false;
    this.grabStart = null; // 잡은 순간 손가락 위치
    this.rawBase = { x: 0, y: 0 }; // 잡은 순간 이미 밀려나 있던 양(움직이는 볼을 다시 잡을 때 튀지 않게)
    this.mouth = new MouthLag(); // 입이 느끼는 볼 이동량 (볼보다 살짝 늦게 따라감, mouth-link.js)
    this.pokes = []; // 톡 친 자국들 { x, y, z(깊이 0~1), v(속도) }
  }

  get limit() {
    return this.radius * SKIN.limitRatio;
  }

  /**
   * 손가락 위치 p 가 이 볼에서 얼마나 가까운지 (잡는 범위 = 1, 작을수록 가까움).
   * 잡는 범위는 타원: 얼굴 바깥쪽으로 길게(볼 옆 멀리서도 잡히게), 안쪽(코·입 쪽)은 짧게.
   * @param {number} minGrab 어느 방향이든 최소 이 거리까지는 잡히게 (작은 얼굴 대비)
   * @param {boolean} anywhere true 면 범위 밖이어도 거리를 그대로 돌려준다 (사진 어디를 눌러도 가장 가까운 볼을 잡게).
   *                           false 면 범위 밖은 Infinity
   */
  hitDistance(p, minGrab = 0, anywhere = false) {
    const ox = p.x - (this.rest.x + this.d.x);
    const oy = p.y - (this.rest.y + this.d.y);
    const a = ox * this.outward.x + oy * this.outward.y; // 바깥쪽(+) / 안쪽(−) 성분
    const b = -ox * this.outward.y + oy * this.outward.x; // 위아래 성분
    const ra = Math.max(a >= 0 ? this.reach.out : this.reach.in, minGrab);
    const rb = Math.max(this.reach.side, minGrab);
    const rho = Math.hypot(a / ra, b / rb);
    return anywhere || rho <= 1 ? rho : Infinity;
  }

  grab(p) {
    const L = this.limit;
    const moving = Math.hypot(this.d.x, this.d.y) > 0.5;
    if (!moving) {
      // 가만히 있는 볼: 손가락을 댄 쪽으로 변형 중심을 옮긴다.
      //  · 늘리기용 중심: 볼 안쪽에서만 살짝 (볼 옆·얼굴 밖을 눌러도 볼 전체가 퍼지며 늘어나게)
      //  · 찌부용 중심: 얼굴 옆선까지 (손가락이 누르는 자리가 '파이도록')
      this.center = offsetToward(this.rest, p, this.centerSlack);
      this.pressPoint = offsetToward(this.rest, p, this.edgeDist * 0.85);
      this.d = { x: 0, y: 0 };
    }
    // 이미 밀려나 있는 만큼을 tanh 의 역함수로 되돌려 시작점으로 삼는다
    const len = Math.hypot(this.d.x, this.d.y);
    const raw = len > 1e-6 ? (L * Math.atanh(Math.min(len / L, 0.98))) / len : 1;
    this.rawBase = { x: this.d.x * raw, y: this.d.y * raw };
    this.grabStart = { x: p.x, y: p.y };
    this.target = { ...this.d };
    this.grabbed = true;
  }

  /**
   * 손가락 이동
   * @param {{x:number,y:number}} p 손가락 위치 (사진 좌표)
   */
  drag(p) {
    if (!this.grabbed) return;
    const L = this.limit;
    const rx = this.rawBase.x + p.x - this.grabStart.x;
    const ry = this.rawBase.y + p.y - this.grabStart.y;
    const len = Math.hypot(rx, ry);
    // 당길수록 뻑뻑하게. 멀리 가도 L 에 붙어서 유지 (손가락 방향은 계속 따라감)
    const k = len > 1e-6 ? (L * Math.tanh(len / L)) / len : 1;
    this.target = { x: rx * k, y: ry * k };
  }

  release() {
    this.grabbed = false;
    // 손을 놓는 순간의 속도가 너무 크면 과하게 출렁이므로 제한
    const L = this.limit;
    const maxV = 2 * Math.PI * SKIN.frequency * L * 1.2;
    const sp = Math.hypot(this.v.x, this.v.y);
    if (sp > maxV) {
      this.v.x *= maxV / sp;
      this.v.y *= maxV / sp;
    }
  }

  /**
   * 톡 치기: p 자리에 눌린 자국을 만든다 (볼 안쪽으로 당겨서, 볼 밖이나 코 쪽을 쳐도 볼에 생기게)
   * @param {{x:number,y:number}} p 손가락 위치 (사진 좌표)
   * @param {boolean} frozen 고정 모드인지
   */
  poke(p, frozen = false) {
    const c = offsetToward(this.rest, p, Math.min(this.edgeDist * 0.8, this.radius * 0.45));
    // 충격 크기: 첫 번째로 가장 깊이 눌리는 순간 z = 1 이 되도록 정한 속도
    //   감쇠 스프링에 속도 v₀ 를 주면 최대 깊이 = (v₀/ω)·exp(−ζφ/√(1−ζ²)),  φ = atan(√(1−ζ²)/ζ)
    const w = 2 * Math.PI * POKE.frequency;
    const z = POKE.damping;
    const q = Math.sqrt(1 - z * z);
    const v0 = w * Math.exp((z * Math.atan2(q, z)) / q);
    // frozen: 고정 모드에서 멈춰 있는 자국 / released: 고정 모드에서 풀려나 튕기며 사라지는 중 (다시 멈추지 않게)
    this.pokes.push({ x: c.x, y: c.y, z: 0, v: v0, frozen: false, released: false });
    if (!frozen) {
      if (this.pokes.length > POKE.max) this.pokes.shift(); // 가장 오래된 자국부터 정리
      return;
    }
    // 고정 모드: 남아 있을 자국이 너무 많으면 가장 오래된 것을 풀어 준다 → 톡 튕기며 사라진다 (뚝 없어지지 않게)
    const held = this.pokes.filter((k) => !k.released);
    if (held.length > POKE.max) {
      held[0].frozen = false;
      held[0].released = true;
    }
    if (this.pokes.length > POKE.max * 2) this.pokes.shift(); // 아주 빠르게 연타해도 계산이 늘어나지 않게
  }

  /**
   * 1/120초만큼 시간 진행
   * @param {boolean} frozen 고정 모드인지 (손을 뗀 볼·다 눌린 자국은 그 자리에 멈춘다)
   */
  step(dt, frozen = false) {
    this.stepCheek(dt, frozen);
    this.stepPokes(dt, frozen);
    this.mouth.step(this.d, this.limit, dt); // 입은 볼을 한 박자 늦게 따라간다 (고정 모드에서도 마저 따라온 뒤 멈춘다)
  }

  stepPokes(dt, frozen) {
    if (!this.pokes.length) return;
    const w = 2 * Math.PI * POKE.frequency;
    const k = w * w;
    const c = 2 * POKE.damping * w;
    for (const p of this.pokes) {
      if (p.frozen) continue;
      const before = p.v;
      p.v += (-k * p.z - c * p.v) * dt;
      p.z += p.v * dt;
      // 고정 모드: 눌려 들어가다가(속도 +) 멈추는 순간 = 가장 깊이 눌린 순간 → 거기서 멈춘다
      if (frozen && !p.released && before > 0 && p.v <= 0) {
        p.v = 0;
        p.frozen = true;
      }
    }
    // 다 멈춘 자국은 지운다 (고정된 자국은 남긴다)
    this.pokes = this.pokes.filter((p) => p.frozen || Math.abs(p.z) > 0.002 || Math.abs(p.v) > 0.05);
  }

  stepCheek(dt, frozen) {
    if (!this.grabbed && frozen) {
      // 고정 모드: 놓은 자리에 그대로 멈춘다 (늘어남 슬라이더를 줄였으면 새 한계 안으로만 맞춘다)
      this.v.x = this.v.y = 0;
      const L = this.limit * 1.05;
      const len = Math.hypot(this.d.x, this.d.y);
      if (len > L) {
        this.d.x *= L / len;
        this.d.y *= L / len;
      }
      return;
    }
    if (this.grabbed) {
      // 목표(손가락)를 향해 지수적으로 빠르게 따라붙기 — 떨림 없이 부드럽고, 놓을 때 쓸 속도도 얻는다
      const a = 1 - Math.exp(-SKIN.followRate * dt);
      const nx = this.d.x + (this.target.x - this.d.x) * a;
      const ny = this.d.y + (this.target.y - this.d.y) * a;
      // 속도는 살짝 평활(흔들림 방지)
      this.v.x = this.v.x * 0.5 + ((nx - this.d.x) / dt) * 0.5;
      this.v.y = this.v.y * 0.5 + ((ny - this.d.y) / dt) * 0.5;
      this.d.x = nx;
      this.d.y = ny;
      return;
    }

    // 감쇠 스프링 (반-암시적 오일러: 속도 먼저, 위치 나중 → 안정적)
    const w = 2 * Math.PI * SKIN.frequency;
    const L = this.limit;
    const stretch = (this.d.x * this.d.x + this.d.y * this.d.y) / (L * L);
    const k = w * w * (1 + SKIN.stiffening * stretch);
    const c = 2 * SKIN.damping * w;
    this.v.x += (-k * this.d.x - c * this.v.x) * dt;
    this.v.y += (-k * this.d.y - c * this.v.y) * dt;
    this.d.x += this.v.x * dt;
    this.d.y += this.v.y * dt;

    // 출렁이다가도 한계를 넘지 않게
    const len = Math.hypot(this.d.x, this.d.y);
    if (len > L * 1.05) {
      this.d.x *= (L * 1.05) / len;
      this.d.y *= (L * 1.05) / len;
    }

    // 충분히 멈췄으면 정확히 0으로 (계산 멈추고 배터리 아끼기)
    if (len < 0.05 && Math.hypot(this.v.x, this.v.y) < 0.5) {
      this.d.x = this.d.y = this.v.x = this.v.y = 0;
    }
  }

  /**
   * 더 계산할 게 없는지 (다 멈췄으면 화면 갱신을 쉬어 배터리를 아낀다)
   * @param {boolean} frozen 고정 모드면 '제자리(0)'가 아니어도 멈춰 있으면 쉰다
   */
  isResting(frozen = false) {
    return (
      !this.grabbed &&
      (frozen || (this.d.x === 0 && this.d.y === 0)) &&
      this.v.x === 0 &&
      this.v.y === 0 &&
      this.pokes.every((p) => p.frozen) &&
      this.mouth.settledAt(this.d)
    );
  }

  /** warp-field 가 쓰는 형태 */
  toWarp() {
    return {
      cx: this.center.x, // 늘리기 중심
      cy: this.center.y,
      px: this.pressPoint.x, // 찌부 중심(누르는 곳)
      py: this.pressPoint.y,
      gx: this.gather.x, // 살이 모이는 곳(입 가운데)
      gy: this.gather.y,
      dx: this.d.x,
      dy: this.d.y,
      mdx: this.mouth.m.x, // 입이 느끼는 이동량 (볼보다 늦음)
      mdy: this.mouth.m.y,
      r: this.radius,
      limit: this.limit,
      face: this.faceIndex, // 몇 번째 얼굴의 볼인지 (입 모양 계산용)
      side: this.side, // 'left' | 'right' (화면 기준)
      pokes: this.pokes, // 톡 친 자국들 (x, y, z)
    };
  }
}

/** from 에서 to 쪽으로, 최대 maxLen 만큼 옮긴 점 */
function offsetToward(from, to, maxLen) {
  const ox = to.x - from.x;
  const oy = to.y - from.y;
  const len = Math.hypot(ox, oy);
  const k = len > maxLen ? maxLen / len : 1;
  return { x: from.x + ox * k, y: from.y + oy * k };
}

function normalize(x, y) {
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
}

/** 볼 중심에서 얼굴 옆선(귀 앞)까지 바깥쪽 거리. 직접 지정한 얼굴은 얼굴 폭으로 어림 */
function cheekToEdge(rig, cheek, outward) {
  const fw = rig.faceWidth;
  if (!rig.landmarks) return fw * 0.2;
  let best = 0;
  for (const i of [234, 454]) {
    const e = rig.landmarks[i];
    best = Math.max(best, (e.x - cheek.x) * outward.x + (e.y - cheek.y) * outward.y);
  }
  return Math.max(fw * 0.1, best);
}

/** 모든 볼 핸들을 한꺼번에 관리 */
export class SkinPhysics {
  constructor() {
    this.handles = [];
    this.acc = 0; // 아직 계산 안 한 남은 시간
    this.frozen = false; // 고정 모드(시간 정지)
  }

  /**
   * 고정 모드 켜고 끄기
   *   · 켜기: 출렁이던 볼은 그 자리에서 멈춘다. 눌리는 중인 톡 자국은 가장 깊이 눌린 순간에, 튕겨 나오던 자국은 바로 멈춘다
   *   · 끄기: 멈춰 있던 볼·자국이 평소처럼 스프링으로 출렁이며 돌아간다 (속도 0에서 출발)
   */
  setFrozen(on) {
    this.frozen = !!on;
    for (const h of this.handles) {
      if (this.frozen) {
        if (!h.grabbed) h.v = { x: 0, y: 0 };
        for (const p of h.pokes) {
          p.released = false;
          if (p.v <= 0) {
            p.v = 0;
            p.frozen = true;
          }
        }
      } else {
        for (const p of h.pokes) p.frozen = false;
      }
    }
  }

  /** 얼굴 리그 목록으로 핸들(얼굴마다 볼 2개)을 만든다 */
  setFaces(faces) {
    this.handles = [];
    faces.forEach((rig, faceIndex) => {
      const fw = rig.faceWidth;
      // 변형 반경: 얼굴 폭의 42% (넓을수록 볼 전체가 퍼지며 늘어남).
      //   직접 지정한 얼굴은 볼마다 크기를 따로 정할 수 있어서 리그에 적힌 값을 쓴다 (face-rig.js 의 warpRadius)
      const radiusOf = (side) => (rig.warpRadius ? rig.warpRadius[side] : fw * 0.42);
      // 얼굴의 '가로' 방향 (화면 왼쪽 → 오른쪽). 얼굴이 기울어도 그 방향을 따른다
      const axis = normalize(rig.mouthRight.x - rig.mouthLeft.x, rig.mouthRight.y - rig.mouthLeft.y);
      for (const side of ['left', 'right']) {
        const rest = side === 'left' ? rig.cheekLeft : rig.cheekRight;
        if (!rest) continue; // 직접 지정에서 볼을 하나만 찍은 경우
        const outward = side === 'left' ? { x: -axis.x, y: -axis.y } : axis;
        const edgeDist = cheekToEdge(rig, rest, outward);
        const h = new CheekHandle({
          rest,
          radius: radiusOf(side),
          outward,
          gather: rig.mouthCenter,
          edgeDist,
          // 잡는 범위: 바깥쪽은 얼굴 옆선에서 얼굴 폭의 70%만큼 더 (볼 옆 멀리서 잡고 찌부할 수 있게),
          // 위아래는 55%, 안쪽(코·입 쪽)은 30%
          reach: { out: edgeDist + fw * 0.7, in: fw * 0.3, side: fw * 0.55 },
          centerSlack: rig.cheekRadius * 0.5,
        });
        h.faceIndex = faceIndex;
        h.side = side;
        this.handles.push(h);
      }
    });
  }

  /**
   * 손가락 위치에서 가장 가까운 '아직 안 잡힌' 볼
   *   → 두 손가락을 모두 얼굴 한쪽에 대도, 두 번째 손가락은 남은 볼을 잡아서 양 볼 찌부가 된다
   * @param {{x:number,y:number}} p 사진 좌표
   * @param {number} minGrab 화면에서 최소 이 거리(사진 px 환산)까지는 잡히게 (작은 얼굴 대비)
   * @param {boolean} anywhere true 면 잡는 범위 밖이어도 가장 가까운 볼 (사진 어디를 눌러도 잡히게)
   */
  pick(p, minGrab = 0, anywhere = false) {
    let best = null;
    let bestD = Infinity;
    for (const h of this.handles) {
      if (h.grabbed) continue;
      const d = h.hitDistance(p, minGrab, anywhere);
      if (d < bestD) {
        bestD = d;
        best = h;
      }
    }
    return best;
  }

  /** 지난 프레임 이후 흐른 시간만큼 계산 */
  advance(frameDt) {
    this.acc += Math.min(frameDt, MAX_FRAME);
    while (this.acc >= STEP) {
      for (const h of this.handles) h.step(STEP, this.frozen);
      this.acc -= STEP;
    }
  }

  get resting() {
    return this.handles.every((h) => h.isResting(this.frozen));
  }

  /** 모든 볼이 원래 자리에 가만히 있는지 (고정 모드에서 늘린 채 멈춘 볼이나 남은 톡 자국이 있으면 false) */
  get atHome() {
    return this.handles.every((h) => h.pokes.length === 0 && h.isResting(false));
  }

  /**
   * 톡 치기: 손가락 위치에서 가장 가까운 볼에 눌린 자국을 만든다
   * @returns {boolean} 볼을 쳤으면 true
   */
  poke(p, minGrab = 0, anywhere = false) {
    const h = this.pick(p, minGrab, anywhere);
    if (!h) return false;
    h.poke(p, this.frozen);
    return true;
  }

  toWarp() {
    return this.handles.map((h) => h.toWarp());
  }

  /** 모두 원래대로 */
  reset() {
    for (const h of this.handles) {
      h.grabbed = false;
      h.d = { x: 0, y: 0 };
      h.v = { x: 0, y: 0 };
      h.pokes = [];
      h.mouth.reset();
    }
  }
}
