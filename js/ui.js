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
  cameraInput: $('cameraInput'),
  emptyPick: $('emptyPick'),
  pickBtn: $('pickBtn'),
  cameraBtn: $('cameraBtn'),
  againBtn: $('againBtn'),
  manualBtn: $('manualBtn'),
  dotsBtn: $('dotsBtn'),
  saveBtn: $('saveBtn'),
  softRange: $('softRange'),
  stretchRange: $('stretchRange'),
  manualCancelBtn: $('manualCancelBtn'),
  manualRedoBtn: $('manualRedoBtn'),
  manualSkipBtn: $('manualSkipBtn'),
  manualSizeBtn: $('manualSizeBtn'),
  manualOkBtn: $('manualOkBtn'),
  countMinusBtn: $('countMinusBtn'),
  countPlusBtn: $('countPlusBtn'),
  countValue: $('countValue'),
  countOkBtn: $('countOkBtn'),
  sizeBackBtn: $('sizeBackBtn'),
  sizeAllRange: $('sizeAllRange'),
  sizeOneRange: $('sizeOneRange'),
  sizeOneRow: $('sizeOneRow'),
  guide: $('guide'),
  guideDot: $('guideDot'),
  guideText: $('guideText'),
  busy: $('busy'),
  busyText: $('busyText'),
  toast: $('toast'),
  touchHint: $('touchHint'),
  homeBtn: $('homeBtn'),
  freezeBtn: $('freezeBtn'),
  redetectBtn: $('redetectBtn'),
  helpBtn: $('helpBtn'),
  helpSheet: $('helpSheet'),
  helpBackdrop: $('helpBackdrop'),
  helpGrab: $('helpGrab'),
  helpBody: $('helpBody'),
};

/** 고정 모드 시계 버튼 모양: 켜면 시계판이 진분홍 + 바늘 멈춤, 끄면 크림색 시계판 + 바늘이 아주 천천히 돈다 */
export function setFreezeButton(on) {
  els.freezeBtn.classList.toggle('on', on);
  els.freezeBtn.setAttribute('aria-pressed', String(on));
}

/** AI 다시 찾기 화살표: 찾는 동안 빙글빙글 */
export function setRedetecting(on) {
  els.redetectBtn.classList.toggle('spinning', on);
  els.redetectBtn.setAttribute('aria-busy', String(on));
}

/** 화면 모드 전환: 'pick'(사진 고르기) | 'play'(놀기) | 'count' · 'manual' · 'size'(직접 지정의 사람 수 · 표시 찍기 · 볼 크기) */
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

/** 처리 중(사진 여는 중·얼굴 찾는 중) 표시가 떠 있는지 */
export function isBusy() {
  return els.busy.classList.contains('on');
}

/**
 * 직접 지정 모드의 안내 문구
 * @param {string} text
 * @param {string|null} [color] 지금 차례인 사람의 색 (여러 명일 때 문구 앞에 그 색 점)
 */
export function setGuide(text, color = null) {
  els.guideText.textContent = text.replace(/ · /g, ' · '); // 가운뎃점이 줄 맨 앞에 오지 않게
  els.guideDot.classList.toggle('on', !!color);
  if (color) els.guideDot.style.setProperty('--dot', color);
}

let toastTimer = 0;
/** 화면 아래에 잠깐 떴다 사라지는 알림 */
export function toast(text, ms = 2600) {
  els.toast.textContent = text;
  els.toast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('on'), ms);
}

/** 떠 있는 알림을 바로 숨긴다 */
export function hideToast() {
  clearTimeout(toastTimer);
  els.toast.classList.remove('on');
}

let hintTimer = 0;
/**
 * 볼 위에 '잡고 당기는' 손가락 안내를 잠깐 보여준다 (약 3초, 두 번 당기는 모습)
 * @param {number} x 사진 영역 안에서의 위치 (css px)
 * @param {number} y
 * @param {1|-1} dir 당기는 방향 (1 = 오른쪽, −1 = 왼쪽)
 */
export function showTouchHint(x, y, dir) {
  const el = els.touchHint;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.style.setProperty('--dir', String(dir));
  // 애니메이션을 처음부터 다시 시작하려면 한 번 껐다가 켠다
  el.classList.remove('on');
  void el.offsetWidth;
  el.classList.add('on');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(hideTouchHint, 3200);
}

export function hideTouchHint() {
  clearTimeout(hintTimer);
  els.touchHint.classList.remove('on');
}

/** 점 보이기/숨기기 버튼 글자 */
export function setDotsButton(showing) {
  els.dotsBtn.textContent = showing ? '점 숨기기' : '점 보이기';
  els.dotsBtn.setAttribute('aria-pressed', String(showing));
}

/**
 * 버튼 누르기 — 다른 손가락이 화면에 닿아 있어도 동작하게.
 * 폰 브라우저는 한 손가락이 화면(볼)을 누르고 있을 때 다른 손가락으로 버튼을 누르면
 * '두 손가락 동작'으로 보고 click 을 만들어 주지 않는다. (볼을 당긴 채 저장을 누를 수 없었다)
 * 그래서 손가락을 버튼 위에서 뗄 때(pointerup) 직접 실행한다. 키보드(Enter·Space)는 click 으로 받는다.
 * @param {HTMLElement} el
 * @param {() => void} fn
 */
export function onPress(el, fn) {
  let downId = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    downId = e.pointerId;
  });
  el.addEventListener('pointerup', (e) => {
    if (e.pointerId !== downId) return;
    downId = null;
    // 누른 채 버튼 밖으로 미끄러져 나가서 뗐으면 취소 (보통 버튼과 같은 느낌)
    const r = el.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    fn();
  });
  el.addEventListener('pointercancel', () => {
    downId = null;
  });
  el.addEventListener('click', (e) => {
    if (e.detail === 0) fn(); // detail 0 = 마우스·손가락이 아닌 키보드로 누른 click
  });
}

/** 사진 선택 창(갤러리) 열기 */
export function openFilePicker() {
  els.fileInput.value = ''; // 같은 사진을 다시 골라도 change 이벤트가 오도록 비워둔다
  els.fileInput.click();
}

/** 카메라 열기 (PC 등 카메라 앱이 없는 곳에서는 브라우저가 파일 선택 창을 대신 연다) */
export function openCamera() {
  els.cameraInput.value = '';
  els.cameraInput.click();
}

/**
 * 주로 손가락으로 쓰는 기기(폰·태블릿)인지 — 카메라 버튼은 이때만 보여준다.
 * '터치 가능'으로 판단하면 터치스크린 노트북도 포함되는데, PC 브라우저는 capture 를 무시하고
 * 파일 창만 열므로 '주 입력 장치가 손가락(pointer: coarse)'인지로 판단한다.
 */
export function isTouchDevice() {
  return matchMedia('(pointer: coarse)').matches;
}
