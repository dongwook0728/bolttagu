// =============================================================
// main.js — 앱의 시작점이자 '흐름' 담당
// -------------------------------------------------------------
// 사진 고르기(갤러리·카메라·공유로 받기) → 사진 열기 → 얼굴 찾기 → (못 찾으면) 직접 지정 → 볼 만지며 놀기
// 각 단계의 실제 일은 다른 파일이 하고, 여기서는 순서·화면 전환·매 프레임 갱신만 관리한다.
//
// 볼을 움직이는 입력: 손가락으로 잡기·당기기(input) · 톡 치기(input → physics.poke)
//
// 매 프레임 하는 일 (움직이는 볼이 있을 때만):
//   물리 계산(physics) → 정점 이동(warp-field) → GPU로 그리기(warp-renderer)
// =============================================================

import { loadPhoto, PhotoError } from './photo-loader.js';
import { prepareFaceDetector, detectFaces, isDetectorWarm } from './face-detector.js';
import { rigFromLandmarks } from './face-rig.js';
import { ManualPicker } from './manual-picker.js';
import { Stage } from './stage.js';
import { WarpRenderer } from './warp-renderer.js';
import { WarpField } from './warp-field.js';
import { SkinPhysics, setSoftness, setStretch } from './physics.js';
import { PointerInput } from './input.js';
import { segmentHair } from './hair-segmenter.js';
import { savePhoto } from './capture.js';
import { registerOffline } from './offline.js';
import { takeSharedPhoto } from './share-target.js';
import * as ui from './ui.js';

const { els } = ui;

// 앱 전체 상태
const state = {
  photo: null, // 현재 사진(canvas)
  faces: [], // 얼굴 리그 목록 (AI가 찾은 것 + 직접 지정한 것)
  showDots: false, // 확인용 점 표시 여부
  loadToken: 0, // 사진을 연달아 고를 때 예전 작업 결과를 무시하기 위한 번호
};

// WebGL2 변형 렌더러 (지원 안 하면 null → 사진만 보여주고 안내)
let renderer = null;
try {
  if (WarpRenderer.isSupported()) renderer = new WarpRenderer(els.photoCanvas);
} catch (err) {
  console.warn('[렌더러] WebGL 초기화 실패', err);
}

const stage = new Stage(els.stage, els.photoCanvas, els.overlayCanvas, renderer);
const picker = new ManualPicker();
const physics = new SkinPhysics();
let field = null; // 현재 사진의 변형장(그물)

if (renderer) renderer.onRestored = () => requestFrame();

// 앱이 열리자마자 얼굴 인식 AI를 미리 준비해 둔다(사진 고르는 동안 로딩이 끝나도록).
// 준비가 끝나면 오프라인 저장(서비스 워커)을 켠다 — AI 파일을 이미 받은 뒤라 같은 파일을 두 번 받지 않는다.
prepareFaceDetector()
  .catch((err) => console.warn('[얼굴 인식] 미리 준비 실패', err))
  .finally(registerOffline);

// ---------------- 사진 고르기 ----------------

els.pickBtn.addEventListener('click', ui.openFilePicker);
els.emptyPick.addEventListener('click', ui.openFilePicker);
els.againBtn.addEventListener('click', ui.openFilePicker);

// 카메라로 바로 찍기 — PC(마우스)에서는 카메라 앱이 없어 파일 창만 열리므로 버튼을 숨긴다
els.cameraBtn.classList.toggle('off', !ui.isTouchDevice());
els.cameraBtn.addEventListener('click', ui.openCamera);

for (const input of [els.fileInput, els.cameraInput]) {
  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    if (file) handleFile(file);
  });
}

// 갤러리에서 '공유 → 볼따구'로 열렸으면 그 사진으로 바로 시작 (안드로이드, share-target.js 참고)
takeSharedPhoto().then((file) => {
  if (file) handleFile(file);
  else if (file === null) ui.toast('공유한 사진을 받지 못했어요. 사진 고르기로 열어 주세요', 3200);
});

async function handleFile(file) {
  const token = ++state.loadToken;
  const isStale = () => token !== state.loadToken; // 그사이 다른 사진을 골랐으면 true

  ui.setBusy('사진 여는 중…');
  let photo;
  try {
    photo = await loadPhoto(file);
  } catch (err) {
    if (isStale()) return;
    ui.setBusy(null);
    ui.toast(err instanceof PhotoError ? err.message : '사진을 여는 중에 문제가 생겼어요');
    console.error(err);
    return;
  }
  if (isStale()) return;

  // 사진부터 먼저 보여주고, 그 위에서 얼굴을 찾는다
  ui.hideTouchHint();
  state.photo = photo;
  state.faces = [];
  picker.reset();
  if (renderer) renderer.setPhoto(photo);
  rebuildFaces();
  ui.setScreen('play');
  stage.setPhoto(photo);
  stage.setScene({ faces: [], manualPoints: [] });

  // 첫 인식은 AI 파일(약 18MB) 받기 + 준비로 몇 초 걸리므로 안내를 다르게 한다
  ui.setBusy(isDetectorWarm() ? '얼굴을 찾는 중…' : '얼굴 인식 AI 준비 중…\n(처음 한 번만 오래 걸려요)');
  await nextPaint(); // 안내 문구가 화면에 먼저 그려지도록 한 박자 쉬었다가 무거운 계산 시작
  let landmarkSets;
  try {
    landmarkSets = await detectFaces(photo);
  } catch (err) {
    if (isStale()) return;
    console.error('[얼굴 인식] 실패', err);
    ui.setBusy(null);
    startManual('AI를 불러오지 못했어요. 직접 지정해 주세요');
    return;
  }
  if (isStale()) return;
  ui.setBusy(null);

  state.faces = landmarkSets.map(rigFromLandmarks);
  rebuildFaces();

  if (state.faces.length === 0) {
    startManual('얼굴을 못 찾았어요. 직접 지정해 주세요');
  } else {
    const who = state.faces.length === 1 ? '얼굴을' : `얼굴 ${state.faces.length}개를`;
    ui.toast(renderer ? `${who} 찾았어요! 볼을 만져보세요 🍑` : `${who} 찾았어요! (이 브라우저는 볼 늘리기를 지원하지 않아요)`, 3200);
    if (renderer) showCheekHint();
  }
}

// 처음 쓰는 사람을 위해: 볼을 한 번 잡아 보기 전까지는, 얼굴을 찾을 때마다 볼 위에서 손가락이 '잡고 당기는' 모습을 보여준다
let cheekTouched = false;

/** 가장 큰 얼굴의 (화면 기준) 오른쪽 볼에 손가락 안내 — 오른손 엄지로 당기기 쉬운 쪽 */
function showCheekHint() {
  if (cheekTouched) return;
  const face = state.faces.reduce((a, b) => (b.faceWidth > a.faceWidth ? b : a));
  const right = !!face.cheekRight;
  const cheek = right ? face.cheekRight : face.cheekLeft;
  if (!cheek) return;
  const { scale, offsetX, offsetY } = stage.view;
  ui.showTouchHint(offsetX + cheek.x * scale, offsetY + cheek.y * scale, right ? 1 : -1);
}

/** 얼굴 목록이 바뀌면: 변형 그물·볼 핸들·머리카락 층·화면 표시를 새로 만든다 */
function rebuildFaces() {
  physics.setFaces(state.faces);
  if (state.photo && renderer) {
    field = new WarpField(state.photo.width, state.photo.height, state.faces);
    renderer.setField(field);
    renderer.setFaceMask(field.makeFaceMask()); // 얼굴만 따로 그려서 배경이 휘지 않게
    if (state.faces.length > 0) updateHair();
  }
  stage.setScene({ faces: state.faces });
  stage.drawPhoto();
}

/**
 * 머리카락 층 만들기 (뒤에서 조용히). 실패해도 앱은 그대로 동작한다 — 머리카락이 같이 휠 뿐.
 * 사진을 그사이 바꿨으면 결과를 버린다.
 */
async function updateHair() {
  const photo = state.photo;
  const faces = state.faces.slice();
  try {
    const hair = await segmentHair(photo, faces);
    if (photo !== state.photo) return;
    renderer.setHairMask(hair);
    stage.drawPhoto();
  } catch (err) {
    console.warn('[머리카락] 구분 실패 — 머리카락 층 없이 진행', err);
  }
}

/** 브라우저가 화면을 한 번 그릴 때까지 기다린다 */
function nextPaint() {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

// ---------------- 볼 만지기 (터치 입력 → 물리) ----------------

const grabs = new Map(); // pointerId → 잡고 있는 볼 핸들

new PointerInput(els.stage, {
  down(id, x, y) {
    ui.hideTouchHint(); // 사진을 만지기 시작하면 안내는 바로 숨긴다
    if (ui.getScreen() !== 'play' || !field) return false;
    const p = stage.toPhoto(x, y);
    // 작은 얼굴도 잡을 수 있게 화면에서 최소 70px 거리까지는 허용
    const h = physics.pick(p, 70 / stage.view.scale);
    if (!h) return false;
    h.grab(p);
    cheekTouched = true;
    grabs.set(id, h);
    requestFrame();
    return true;
  },
  move(id, x, y) {
    const h = grabs.get(id);
    if (!h) return;
    h.drag(stage.toPhoto(x, y));
    requestFrame();
  },
  up(id) {
    const h = grabs.get(id);
    if (!h) return;
    grabs.delete(id);
    h.release();
    requestFrame();
  },
  tap(x, y) {
    const screen = ui.getScreen();
    if (screen === 'manual') {
      onManualTap(x, y);
    } else if (screen === 'play' && field) {
      // 톡 치기: 친 자리의 볼에 눌린 자국이 생겼다가 튕긴다 (잡는 범위와 같은 기준으로 볼을 고른다)
      if (physics.poke(stage.toPhoto(x, y), 70 / stage.view.scale)) requestFrame();
    }
  },
});

// ---------------- 매 프레임 갱신 ----------------

let rafId = 0;
let lastTime = 0;

/** 다음 화면 그리기를 예약 (이미 예약돼 있으면 무시) */
function requestFrame() {
  if (rafId || !renderer) return;
  lastTime = performance.now();
  rafId = requestAnimationFrame(frame);
}

function frame(now) {
  const dt = Math.max(0, (now - lastTime) / 1000);
  lastTime = now;

  physics.advance(dt);
  if (field) {
    field.update(physics.toWarp());
    renderer.uploadPositions();
  }
  stage.drawPhoto();

  // 아직 움직이는 볼이 있으면 다음 프레임도, 다 멈췄으면 쉰다(배터리 절약)
  rafId = physics.resting ? 0 : requestAnimationFrame(frame);
}

// ---------------- 직접 지정 모드 ----------------

function startManual(message) {
  ui.hideTouchHint();
  picker.reset();
  ui.setScreen('manual');
  refreshManual();
  if (message) ui.toast(message, 3200);
}

function endManual() {
  picker.reset();
  refreshManual();
  ui.setScreen('play');
}

/** 직접 지정 진행 상황을 화면에 반영 (안내 문구, 찍은 점, '한쪽 볼만' 버튼) */
function refreshManual() {
  ui.setGuide(picker.guideText);
  els.manualSkipBtn.classList.toggle('off', !picker.canSkip);
  // 찍은 점에 '볼'·'입' 이름표를 붙여서 보여준다
  const labels = ['볼', '볼', '입'];
  const marks = picker.points
    .map((p, i) => (p ? { x: p.x, y: p.y, label: labels[i] } : null))
    .filter(Boolean);
  stage.setScene({ manualPoints: marks });
}

els.manualBtn.addEventListener('click', () => {
  physics.reset(); // 지정하는 동안 볼은 원래대로
  grabs.clear();
  requestFrame();
  startManual();
});
els.manualCancelBtn.addEventListener('click', endManual);
els.manualRedoBtn.addEventListener('click', () => {
  picker.reset();
  refreshManual();
});
els.manualSkipBtn.addEventListener('click', () => {
  picker.skip();
  refreshManual();
});

function onManualTap(clientX, clientY) {
  const p = stage.toPhoto(clientX, clientY);
  if (!p.inside) {
    ui.toast('사진 안쪽을 눌러주세요');
    return;
  }
  const rig = picker.add(p);
  if (!rig) {
    refreshManual(); // 아직 점이 더 필요함 → 찍은 점 보여주고 다음 안내
    return;
  }
  state.faces.push(rig);
  rebuildFaces();
  refreshManual();
  ui.setScreen('play');
  ui.toast('볼을 지정했어요! 잡고 당겨보세요 🍑');
}

// ---------------- 볼 느낌 슬라이더 (말랑함 · 늘어남) ----------------

const SLIDER_SNAP = 4; // 가운데(기본값) 근처 이만큼 안이면 가운데로 붙인다 → 기본값으로 돌아가기 쉽게

/**
 * 슬라이더 하나 연결. 둘 다 0~100, 가운데(50) = 기본값.
 * 고른 값은 이 폰에 기억해 두고 다음에 열 때 그대로 쓴다 (편의용, 저장이 안 돼도 앱은 그대로 동작).
 * @param {HTMLInputElement} input
 * @param {string} key 기억해 둘 이름
 * @param {(t: number) => void} apply 0~1 값을 물리에 적용하는 함수
 */
function setupSlider(input, key, apply) {
  let saved = null;
  try {
    saved = localStorage.getItem(key);
  } catch {
    /* 사생활 보호 모드 등에선 저장소를 못 쓸 수 있음 → 무시 */
  }
  const v0 = saved === null ? NaN : Number(saved);
  const start = v0 >= 0 && v0 <= 100 ? v0 : 50;
  input.value = String(start);
  apply(start / 100);

  input.addEventListener('input', () => {
    let v = Number(input.value);
    if (Math.abs(v - 50) <= SLIDER_SNAP && v !== 50) {
      v = 50;
      input.value = '50';
    }
    apply(v / 100);
    try {
      localStorage.setItem(key, String(v));
    } catch {
      /* 무시 */
    }
  });
}

setupSlider(els.softRange, 'bolttagu.softness', setSoftness);
setupSlider(els.stretchRange, 'bolttagu.stretch', (t) => {
  setStretch(t);
  requestFrame(); // 늘어난 채로 바꾸면 새 한계에 맞춰 다시 그린다
});

// ---------------- 사진 저장 ----------------

let saving = false;
// 볼을 한 손가락으로 당긴 채 다른 손가락으로 누를 수 있게 onPress 사용 (ui.js 설명 참고)
ui.onPress(els.saveBtn, async () => {
  if (!state.photo || saving) return;
  saving = true;
  els.saveBtn.disabled = true;
  try {
    // 지금 모습을 사진 원래 크기로 (WebGL 이 없으면 원본 사진 그대로)
    const canvas = (renderer && renderer.snapshot()) || state.photo;
    const result = await savePhoto(canvas);
    if (result === 'downloaded') ui.toast('사진을 저장했어요 📸 (다운로드 폴더)');
  } catch (err) {
    console.error('[저장] 실패', err);
    ui.toast('사진을 저장하지 못했어요');
  } finally {
    saving = false;
    els.saveBtn.disabled = false;
  }
});

// ---------------- 점 보이기/숨기기 (개발 확인용) ----------------
// 친구들이 쓰는 화면에는 필요 없어서 숨겨 두고, 주소 끝에 ?debug 를 붙였을 때만 버튼을 보여준다

els.dotsBtn.classList.toggle('off', !new URLSearchParams(location.search).has('debug'));
ui.setDotsButton(state.showDots);
stage.setScene({ showDots: state.showDots });
els.dotsBtn.addEventListener('click', () => {
  state.showDots = !state.showDots;
  ui.setDotsButton(state.showDots);
  stage.setScene({ showDots: state.showDots });
});

// iOS Safari는 확대 금지 설정을 무시하므로 두 손가락 확대 제스처를 직접 막는다
document.addEventListener('gesturestart', (e) => e.preventDefault());
// iOS Safari는 터치 이벤트를 듣는 곳이 있어야 버튼의 :active(눌린 모양)를 보여준다
document.addEventListener('touchstart', () => {}, { passive: true });

// 개발자 확인용: 브라우저 콘솔에서 상태를 들여다볼 수 있게 (앱 동작에는 영향 없음)
window.__bolttagu = { state, stage, physics, renderer, get field() { return field; }, handleFile };
