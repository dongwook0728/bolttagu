// =============================================================
// help.js — 기능 안내 창 (오른쪽 위 ? 버튼)
// -------------------------------------------------------------
// 화면 아래에서 올라오는 창(바텀 시트). 안내 글은 index.html 에 있고, 여기서는 열고 닫는 움직임만 맡는다.
//
// ■ 열기: ? 버튼 → 아래에서 아주 살짝 튕기며 올라온다 (움직임 곡선은 style.css 의 .sheet.open)
// ■ 닫기: 아래로 쑥 내려가 화면 밖으로 사라진다. 닫는 방법 세 가지
//   ① 위쪽 바(제목 포함)를 손가락으로 잡고 끌어내리기 — 손가락을 따라 내려오다가,
//      창 높이의 25% 넘게 내렸거나 휙 내렸으면 닫히고, 아니면 제자리로 살짝 튕기며 돌아간다
//   ② 창 바깥(어두운 곳) 톡
//   ③ 폰의 '뒤로가기' — 창을 열 때 브라우저 방문 기록에 한 칸을 넣어 두어서, 뒤로가기를 누르면
//      앱이 꺼지거나 이전 페이지로 가지 않고 창만 닫힌다
// ■ 내용이 창보다 길면 창 안에서 위아래로 스크롤된다
// =============================================================

const CLOSE_RATIO = 0.25; // 창 높이의 이만큼 넘게 끌어내리면 닫는다
const FLICK_SPEED = 0.5; // 이 속도(px/ms)보다 빠르게 휙 내리면 조금만 내려도 닫는다

/**
 * @param {object} o
 * @param {HTMLElement} o.button ? 버튼
 * @param {HTMLElement} o.sheet 창
 * @param {HTMLElement} o.backdrop 창 뒤 어두운 바탕
 * @param {HTMLElement} o.grab 끌어내릴 수 있는 위쪽 바
 * @param {HTMLElement} o.body 스크롤되는 내용
 */
export function setupHelp({ button, sheet, backdrop, grab, body }) {
  let open = false;
  let drag = null; // { id, y0, dy, samples: [{y, t}] }
  let skipPop = false; // 우리가 직접 history.back() 한 것이면 popstate 를 무시
  button.setAttribute('aria-expanded', 'false');
  // 창을 연 채로 새로고침하면 방문 기록의 '창 열림' 표시가 남아 있다 → 처음 열 때 지워 둔다
  if (history.state && history.state.bolttaguHelp) {
    try {
      history.replaceState(null, '');
    } catch {
      /* 무시 */
    }
  }

  function show() {
    if (open) return;
    open = true;
    body.scrollTop = 0;
    sheet.style.transform = '';
    backdrop.style.opacity = '';
    sheet.classList.add('open');
    backdrop.classList.add('open');
    button.setAttribute('aria-expanded', 'true');
    // 뒤로가기로 닫을 수 있게 방문 기록에 한 칸 (주소는 그대로)
    try {
      history.pushState({ bolttaguHelp: true }, '');
    } catch {
      /* 방문 기록을 못 쓰는 환경이면 뒤로가기 닫기만 빠진다 */
    }
    sheet.focus({ preventScroll: true });
  }

  /** @param {boolean} fromHistory 뒤로가기로 닫는 중이면 true (방문 기록을 또 되돌리지 않게) */
  function hide(fromHistory = false) {
    if (!open) return;
    open = false;
    drag = null;
    sheet.classList.remove('open', 'dragging');
    backdrop.classList.remove('open');
    // 끌던 위치에서 그대로 이어서 내려가도록, 인라인 위치는 클래스를 바꾼 '같은 순간'에 지운다
    sheet.style.transform = '';
    backdrop.style.opacity = '';
    button.setAttribute('aria-expanded', 'false');
    if (!fromHistory && history.state && history.state.bolttaguHelp) {
      skipPop = true;
      history.back();
    }
    // 키보드로 열었을 때만 ? 버튼으로 초점을 돌려준다 (손가락으로 쓸 땐 버튼에 초점 테두리가 남지 않게)
    if (byKeyboard) button.focus({ preventScroll: true });
    else if (sheet.contains(document.activeElement)) document.activeElement.blur();
  }

  let byKeyboard = false;
  button.addEventListener('click', (e) => {
    byKeyboard = e.detail === 0; // detail 0 = 키보드(Enter·Space)로 누른 click
    show();
  });
  backdrop.addEventListener('click', () => hide());
  window.addEventListener('popstate', () => {
    if (skipPop) {
      skipPop = false;
      return;
    }
    if (open) hide(true);
  });
  // PC: Esc 키로도 닫기
  document.addEventListener('keydown', (e) => {
    if (open && e.key === 'Escape') hide();
  });

  // ---- 위쪽 바 끌어내리기 ----
  grab.addEventListener('pointerdown', (e) => {
    if (!open || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag = { id: e.pointerId, y0: e.clientY, dy: 0, samples: [{ y: e.clientY, t: e.timeStamp }] };
    try {
      grab.setPointerCapture(e.pointerId);
    } catch {
      /* 무시 */
    }
    sheet.classList.add('dragging'); // 끄는 동안엔 움직임 효과 없이 손가락에 딱 붙어서
  });

  grab.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    let dy = e.clientY - drag.y0;
    // 위로 끌면 고무줄처럼 아주 조금만 따라온다
    if (dy < 0) dy = -Math.min(24, Math.sqrt(-dy) * 2);
    drag.dy = dy;
    sheet.style.transform = `translateY(${dy}px)`;
    backdrop.style.opacity = String(1 - Math.max(0, dy) / Math.max(1, sheet.offsetHeight));
    drag.samples.push({ y: e.clientY, t: e.timeStamp });
    if (drag.samples.length > 12) drag.samples.shift();
  });

  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    // 손을 떼기 직전 0.1초 동안의 내려가는 속도
    const recent = d.samples.filter((s) => e.timeStamp - s.t <= 100);
    const from = recent[0] || d.samples[d.samples.length - 1];
    const speed = (e.clientY - from.y) / Math.max(1, e.timeStamp - from.t);
    const farEnough = d.dy > sheet.offsetHeight * CLOSE_RATIO;
    const flicked = speed > FLICK_SPEED && d.dy > 12;
    if (farEnough || flicked) {
      hide();
      return;
    }
    // 제자리로: 'dragging' 을 빼고 인라인 위치를 지우면 .sheet.open 의 튕기는 곡선으로 돌아간다
    sheet.classList.remove('dragging');
    sheet.style.transform = '';
    backdrop.style.opacity = '';
  };
  grab.addEventListener('pointerup', endDrag);
  grab.addEventListener('pointercancel', endDrag);
}
