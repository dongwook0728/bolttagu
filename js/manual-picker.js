// =============================================================
// manual-picker.js — 직접 지정 모드의 '찍은 표시' 관리
// -------------------------------------------------------------
// AI가 얼굴을 못 찾았거나(그림, 옆모습, 너무 작은 얼굴 등) 일부 얼굴을 놓쳤을 때,
// 사람마다 "볼 → (반대쪽 볼) → 입" 순서로 톡톡 눌러서 얼굴을 직접 만든다.
//   · 사람 수를 먼저 정한다 (1~MAX_PEOPLE명). 단계는 사람 수 × 3 (예: 2명이면 6단계)
//   · 사람마다 표시 테두리 색이 다르다 (PEOPLE_COLORS)
//   · 찍은 표시는 끌어서 옮길 수 있고, [확인]을 눌러야 실제로 지정된다
//   · 옆모습·반만 나온 얼굴을 위해 두 번째 볼은 '한쪽 볼만' 버튼으로 건너뛸 수 있다
//   · 볼 크기: 사람마다 점 위치로 어림한 기본 크기 × 볼마다 배율(scale) × 전체 배율(globalScale)
//     → 전체 슬라이더로 바꿔도 볼마다 정한 크기 차이는 그대로 유지된다
// 이 파일은 표시의 위치·크기·고른 상태만 관리하고, 화면 그리기는 stage.js, 버튼·손가락은 main.js 가 한다.
// =============================================================

import { rigFromManual, manualFaceWidth, CHEEK_SIZE } from './face-rig.js';

/** 사람마다 표시 테두리 색 (분홍·민트·라벤더·노랑·하늘·주황) */
export const PEOPLE_COLORS = ['#ff8fb1', '#4cc79d', '#9d84f5', '#f2b822', '#4aa8ec', '#ff9550'];
export const MAX_PEOPLE = PEOPLE_COLORS.length;

/** 크기 배율의 범위 (볼마다·전체 각각) */
export const SCALE_MIN = 0.5;
export const SCALE_MAX = 2;

/** 사람마다 찍는 순서: 볼 → 반대쪽 볼 → 입 */
const SLOTS = [
  { label: '볼', text: '볼을 하나 톡 눌러주세요' },
  { label: '볼', text: '반대쪽 볼을 눌러주세요' },
  { label: '입', text: '입 가운데를 톡 눌러주세요' },
];

const clampScale = (k) => Math.min(SCALE_MAX, Math.max(SCALE_MIN, k));

/** 빈 사람 한 명: 칸 3개(아직 안 찍음 = undefined, 건너뜀 = null), 볼 배율 2개 */
function emptyPerson() {
  return { points: [undefined, undefined, undefined], scales: [1, 1] };
}

/** 표시 하나를 가리키는 이름 (예: "1:2" = 두 번째 사람의 입) */
const keyOf = (person, slot) => `${person}:${slot}`;

export class ManualPicker {
  constructor() {
    this.selected = new Set(); // 크기 조절 화면에서 고른 볼 표시 (keyOf)
    this.reset();
  }

  /** 처음 상태로 (1명, 표시 없음, 크기 기본) */
  reset() {
    this.people = [emptyPerson()];
    this.globalScale = 1;
    this.selected.clear();
    this.lastSelected = null; // 가장 최근에 고른 볼 (개별 슬라이더가 이 볼의 크기를 보여준다)
  }

  /** 사람 수 */
  get count() {
    return this.people.length;
  }

  /**
   * 사람 수 정하기. 늘리면 새 사람은 빈 칸부터, 줄이면 마지막 사람의 표시가 지워진다.
   * @param {number} n
   */
  setCount(n) {
    n = Math.max(1, Math.min(MAX_PEOPLE, Math.round(n)));
    while (this.people.length < n) this.people.push(emptyPerson());
    this.people.length = n;
    for (const key of [...this.selected]) if (Number(key.split(':')[0]) >= n) this.selected.delete(key);
  }

  /** 표시를 모두 지우고 처음부터 (사람 수는 그대로) */
  clearPoints() {
    this.people = this.people.map(() => emptyPerson());
    this.globalScale = 1;
    this.selected.clear();
    this.lastSelected = null;
  }

  /** 다른 picker 의 내용 그대로 복사 (지정한 것을 기억해 두거나, 다시 수정할 때) */
  copyFrom(other) {
    this.people = other.people.map((p) => ({ points: p.points.map((q) => (q ? { ...q } : q)), scales: [...p.scales] }));
    this.globalScale = other.globalScale;
    this.selected.clear();
    this.lastSelected = null;
  }

  /** 전체 단계 수 (사람 수 × 3) */
  get total() {
    return this.people.length * SLOTS.length;
  }

  /** 지금 찍을 차례인 단계 번호 (다 찍었으면 total) */
  get step() {
    for (let i = 0; i < this.total; i++) {
      if (this.slotAt(i) === undefined) return i;
    }
    return this.total;
  }

  slotAt(i) {
    return this.people[Math.floor(i / SLOTS.length)].points[i % SLOTS.length];
  }

  /** 다 찍었는지 */
  get complete() {
    return this.step >= this.total;
  }

  /** 아직 아무것도 안 찍었는지 */
  get isEmpty() {
    return this.people.every((p) => p.points.every((q) => q === undefined));
  }

  /** 지금 차례의 사람 번호와 칸 번호 */
  get current() {
    const i = this.step;
    return { person: Math.floor(i / SLOTS.length), slot: i % SLOTS.length };
  }

  /** 두 번째 볼 차례라서 '한쪽 볼만' 버튼을 보여줘야 하는지 */
  get canSkip() {
    return !this.complete && this.current.slot === 1;
  }

  /**
   * 안내 문구와 그 사람의 색
   * 1명: "1/3 · 볼을 하나 톡 눌러주세요" / 여러 명: "4/6 · 2번째 사람 · 볼을 하나 톡 눌러주세요"
   */
  get guide() {
    if (this.complete) return { text: '표시를 끌어서 옮길 수 있어요 · [확인]을 누르면 지정돼요', color: null };
    const { person, slot } = this.current;
    const who = this.count > 1 ? `${person + 1}번째 사람 · ` : '';
    return { text: `${this.step + 1}/${this.total} · ${who}${SLOTS[slot].text}`, color: this.count > 1 ? PEOPLE_COLORS[person] : null };
  }

  /** 반대쪽 볼 건너뛰기 */
  skip() {
    if (!this.canSkip) return;
    const { person, slot } = this.current;
    this.people[person].points[slot] = null;
  }

  /**
   * 지금 차례의 칸에 표시를 찍는다.
   * @param {{x:number,y:number}} p 사진 좌표
   * @returns {string|null} 찍은 표시의 이름 (바로 끌어서 옮길 수 있게)
   */
  place(p) {
    if (this.complete) return null;
    const { person, slot } = this.current;
    this.people[person].points[slot] = { x: p.x, y: p.y };
    return keyOf(person, slot);
  }

  /** 표시 옮기기 */
  move(key, p) {
    const [person, slot] = key.split(':').map(Number);
    const target = this.people[person] && this.people[person].points[slot];
    if (!target) return;
    target.x = p.x;
    target.y = p.y;
  }

  /** 표시 위치 */
  pointOf(key) {
    const [person, slot] = key.split(':').map(Number);
    return this.people[person] && this.people[person].points[slot];
  }

  /** 볼 표시인지 (입 표시는 크기 조절을 하지 않는다 — 입 크기는 볼 크기를 따라간다) */
  isCheek(key) {
    return Number(key.split(':')[1]) < 2;
  }

  /**
   * 점 p 에서 가장 가까운 표시 (radius 안에 있을 때만)
   * @returns {string|null}
   */
  hit(p, radius) {
    let best = null;
    let bestD = radius;
    this.people.forEach((person, pi) => {
      person.points.forEach((q, si) => {
        if (!q) return;
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d <= bestD) {
          bestD = d;
          best = keyOf(pi, si);
        }
      });
    });
    return best;
  }

  /** 볼 표시 고르기/고른 것 풀기 (여러 개 고를 수 있다) */
  toggleSelect(key) {
    if (!this.isCheek(key)) return;
    if (this.selected.has(key)) {
      this.selected.delete(key);
      if (this.lastSelected === key) this.lastSelected = [...this.selected].pop() || null;
    } else {
      this.selected.add(key);
      this.lastSelected = key;
    }
  }

  clearSelection() {
    this.selected.clear();
    this.lastSelected = null;
  }

  /** 볼 표시의 배율 (볼마다 정한 것, 전체 배율 제외) */
  scaleOf(key) {
    const [person, slot] = key.split(':').map(Number);
    return this.people[person].scales[slot];
  }

  setScale(key, k) {
    const [person, slot] = key.split(':').map(Number);
    this.people[person].scales[slot] = clampScale(k);
  }

  setGlobalScale(k) {
    this.globalScale = clampScale(k);
  }

  /**
   * 볼 표시의 실제 크기 (분홍 원의 반지름, 사진 px) = 기본 크기 × 볼 배율 × 전체 배율
   * 기본 크기는 그 사람의 점 위치로 어림한 얼굴 폭 × CHEEK_SIZE (그 사람을 다 찍어야 알 수 있다)
   */
  sizeOf(key) {
    const [person, slot] = key.split(':').map(Number);
    const p = this.people[person];
    const [c1, c2, m] = p.points;
    if (!c1 || !m) return 0;
    return manualFaceWidth(c1, c2, m) * CHEEK_SIZE * p.scales[slot] * this.globalScale;
  }

  /** 모든 볼 표시의 이름 */
  get cheekKeys() {
    const keys = [];
    this.people.forEach((p, pi) => p.points.forEach((q, si) => q && si < 2 && keys.push(keyOf(pi, si))));
    return keys;
  }

  /** 화면에 그릴 표시 목록 */
  get marks() {
    const out = [];
    this.people.forEach((p, pi) => {
      p.points.forEach((q, si) => {
        if (!q) return;
        const key = keyOf(pi, si);
        out.push({ key, x: q.x, y: q.y, label: SLOTS[si].label, color: PEOPLE_COLORS[pi], selected: this.selected.has(key) });
      });
    });
    return out;
  }

  /** 다 찍은 표시로 얼굴 리그 목록 만들기 (사람마다 하나) */
  buildRigs() {
    return this.people.map(({ points: [c1, c2, m], scales }) =>
      rigFromManual(c1, c2, m, [scales[0] * this.globalScale, scales[1] * this.globalScale]),
    );
  }
}
