// =============================================================
// manual-picker.js — 직접 지정 모드
// -------------------------------------------------------------
// AI가 얼굴을 못 찾았거나(그림, 옆모습, 너무 작은 얼굴 등) 일부 얼굴을 놓쳤을 때,
// 사용자가 "볼 → (반대쪽 볼) → 입" 순서로 톡톡 눌러서 얼굴을 직접 만든다.
// 옆모습·반만 나온 얼굴을 위해 두 번째 볼은 '한쪽만' 버튼으로 건너뛸 수 있다.
// 이 파일은 '몇 번째 점을 찍을 차례인지'만 관리하고, 화면 그리기는 stage.js가 한다.
// =============================================================

import { rigFromManual } from './face-rig.js';

/** 차례대로 보여줄 안내 문구 */
const STEPS = ['볼을 하나 톡 눌러주세요', '반대쪽 볼을 눌러주세요', '입 가운데를 톡 눌러주세요'];

export class ManualPicker {
  constructor() {
    this.points = []; // 찍은 점 (건너뛴 볼은 null)
  }

  reset() {
    this.points = [];
  }

  /** 지금 몇 번째 점을 찍을 차례인지 (0, 1, 2) */
  get step() {
    return this.points.length;
  }

  /** 두 번째 볼 차례라서 '한쪽만' 버튼을 보여줘야 하는지 */
  get canSkip() {
    return this.step === 1;
  }

  /** 안내 문구 (예: "1/3 · 볼을 하나 톡 눌러주세요") */
  get guideText() {
    return `${this.step + 1}/${STEPS.length} · ${STEPS[this.step]}`;
  }

  /** 화면에 표시할 점 (건너뛴 것 제외) */
  get visiblePoints() {
    return this.points.filter(Boolean);
  }

  /** 반대쪽 볼 건너뛰기 */
  skip() {
    if (this.canSkip) this.points.push(null);
  }

  /**
   * 점 하나 추가. 다 모이면 리그를 돌려주고, 아니면 null.
   * @param {{x:number,y:number}} p 사진 좌표
   */
  add(p) {
    this.points.push({ x: p.x, y: p.y });
    if (this.points.length < STEPS.length) return null;
    const [c1, c2, m] = this.points;
    this.reset();
    return rigFromManual(c1, c2, m);
  }
}
