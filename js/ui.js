// =============================================================
// ui.js — 화면 요소(버튼·안내·알림) 다루기
// -------------------------------------------------------------
// HTML 요소를 직접 건드리는 코드를 여기 모아서, main.js는 '무엇을 할지'에만 집중하게 한다.
// =============================================================

const $ = (id) => document.getElementById(id);

export const els = {
  app: $('app'),
  stage: $('stage'),
  photoCanvas: $('photoCanvas'),
  overlayCanvas: $('overlayCanvas'),
  fileInput: $('fileInput'),
  emptyPick: $('emptyPick'),
  pickBtn: $('pickBtn'),
  againBtn: $('againBtn'),
  manualBtn: $('manualBtn'),
  dotsBtn: $('dotsBtn'),
  manualCancelBtn: $('manualCancelBtn'),
  manualRedoBtn: $('manualRedoBtn'),
  manualSkipBtn: $('manualSkipBtn'),
  guide: $('guide'),
  busy: $('busy'),
  busyText: $('busyText'),
  toast: $('toast'),
};

/** 화면 모드 전환: 'pick'(사진 고르기) | 'play'(놀기) | 'manual'(직접 지정) */
export function setScreen(name) {
  els.app.dataset.screen = name;
}

export function getScreen() {
  return els.app.dataset.screen;
}

/** 처리 중 표시. text 를 주면 켜고, null 이면 끈다 */
export function setBusy(text) {
  els.busy.classList.toggle('on', !!text);
  if (text) els.busyText.textContent = text;
}

/** 직접 지정 모드의 안내 문구 */
export function setGuide(text) {
  els.guide.textContent = text;
}

let toastTimer = 0;
/** 화면 아래에 잠깐 떴다 사라지는 알림 */
export function toast(text, ms = 2600) {
  els.toast.textContent = text;
  els.toast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('on'), ms);
}

/** 점 보이기/숨기기 버튼 글자 */
export function setDotsButton(showing) {
  els.dotsBtn.textContent = showing ? '점 숨기기' : '점 보이기';
  els.dotsBtn.setAttribute('aria-pressed', String(showing));
}

/** 사진 선택 창 열기 */
export function openFilePicker() {
  els.fileInput.value = ''; // 같은 사진을 다시 골라도 change 이벤트가 오도록 비워둔다
  els.fileInput.click();
}
