// =============================================================
// manual-picker.js — 직접 지정 모드
// -------------------------------------------------------------
// AI가 얼굴을 못 찾았거나(그림, 옆모습, 너무 작은 얼굴 등) 일부 얼굴을 놓쳤을 때,
// 사용자가 "왼쪽 볼 → 오른쪽 볼 → 입" 순서로 톡톡 눌러서 얼굴을 직접 만든다.
// 이 파일은 '몇 번째 점을 찍을 차례인지'만 관리하고, 화면 그리기는 stage.js가 한다.
// =============================================================

import { rigFromManual } from './face-rig.js';

/** 차례대로 보여줄 안내 문구 */
export const MANUAL_STEPS = ['왼쪽 볼을 톡 눌러주세요', '오른쪽 볼을 톡 눌러주세요', '입 가운데를 톡 눌러주세요'];

export class ManualPicker {
  constructor() {
    this.points = [];
  }

  reset() {
    this.points = [];
  }

  /** 지금 몇 번째 점을 찍을 차례인지 안내 (예: "1/3 · 왼쪽 볼을 톡 눌러주세요") */
  get guideText() {
    const i = this.points.length;
    return `${i + 1}/${MANUAL_STEPS.length} · ${MANUAL_STEPS[i]}`;
  }

  /**
   * 점 하나 추가. 세 점이 다 모이면 리그를 돌려주고, 아니면 null.
   * @param {{x:number,y:number}} p 사진 좌표
   */
  add(p) {
    this.points.push({ x: p.x, y: p.y });
    if (this.points.length < MANUAL_STEPS.length) return null;
    const [c1, c2, m] = this.points;
    this.reset();
    return rigFromManual(c1, c2, m);
  }
}
