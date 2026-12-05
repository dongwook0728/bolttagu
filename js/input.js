// =============================================================
// input.js — 손가락(터치)·마우스 입력
// -------------------------------------------------------------
// Pointer Events 로 터치·마우스·펜을 같은 코드로 받는다.
// 손가락마다 pointerId 가 달라서 여러 손가락을 따로 추적할 수 있다(4단계 두 손가락 찌부 대비).
//
// 이 파일은 '무엇을 잡을지'는 모른다. 손가락이 닿고·움직이고·떨어진 사실과
// '톡'(짧게 누름)인지 여부만 알려주고, 판단은 main.js 가 넘겨준 함수가 한다.
// =============================================================

const TAP_MOVE = 12; // 이 거리(px) 이상 움직이면 '톡'이 아니다
const TAP_TIME = 350; // 이 시간(ms)보다 길게 누르면 '톡'이 아니다

export class PointerInput {
  /**
   * @param {HTMLElement} el 입력을 받을 요소(사진 영역)
   * @param {object} handlers
   *   down(id, clientX, clientY) → 이 손가락을 '잡기'에 쓰면 true
   *   move(id, clientX, clientY)
   *   up(id, clientX, clientY)
   *   tap(clientX, clientY, grabbed)  ← '톡' 했을 때 (grabbed: 볼을 잡았던 손가락인지)
   */
  constructor(el, handlers) {
    this.el = el;
    this.h = handlers;
    this.pointers = new Map(); // pointerId → { x0, y0, t0, grabbed, moved }

    el.addEventListener('pointerdown', (e) => this.onDown(e));
    el.addEventListener('pointermove', (e) => this.onMove(e));
    el.addEventListener('pointerup', (e) => this.onUp(e, false));
    el.addEventListener('pointercancel', (e) => this.onUp(e, true));
    el.addEventListener('lostpointercapture', (e) => this.onUp(e, true));
    // 길게 눌렀을 때 뜨는 메뉴(이미지 저장 등) 막기
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return; // 마우스는 왼쪽 버튼만
    // 사진 영역 위에 올린 버튼(시계 = 고정 모드)을 누른 건 볼 잡기가 아니다
    if (e.target !== this.el && e.target instanceof Element && e.target.closest('button')) return;
    const grabbed = !!this.h.down(e.pointerId, e.clientX, e.clientY);
    if (grabbed) {
      // 볼을 잡았을 때만: 손가락이 사진 영역 밖으로 나가도 계속 움직임을 받도록 붙잡기
      // (항상 붙잡으면 사진 영역 안의 버튼 '클릭'이 사라지는 브라우저가 있다)
      try {
        this.el.setPointerCapture(e.pointerId);
      } catch {
        /* 이미 해제된 포인터면 실패할 수 있음 → 무시 */
      }
    }
    this.pointers.set(e.pointerId, { x0: e.clientX, y0: e.clientY, t0: performance.now(), grabbed, moved: false });
  }

  onMove(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    if (!p.moved && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) >= TAP_MOVE) p.moved = true;
    // 고성능 기기는 한 프레임 사이에 여러 번의 움직임을 묶어 보낸다 → 마지막 위치만 쓰면 충분
    if (p.grabbed) this.h.move(e.pointerId, e.clientX, e.clientY);
  }

  onUp(e, cancelled) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    if (p.grabbed) this.h.up(e.pointerId, e.clientX, e.clientY);
    const isTap = !cancelled && !p.moved && performance.now() - p.t0 < TAP_TIME;
    if (isTap) this.h.tap(e.clientX, e.clientY, p.grabbed);
  }
}
