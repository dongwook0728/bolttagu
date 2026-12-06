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
import { ManualPicker, MAX_PEOPLE, SCALE_MIN, SCALE_MAX } from './manual-picker.js';
import { Stage } from './stage.js';
import { WarpRenderer } from './warp-renderer.js';
import { WarpField } from './warp-field.js';
import { SkinPhysics, setSoftness, setStretch } from './physics.js';
import { PointerInput } from './input.js';
import { segmentHair } from './hair-segmenter.js';
import { segmentBody } from './body-segmenter.js';
import { findEarEdges } from './ear-edge.js';
import { fixTurnedContours } from './contour-fix.js';
import { savePhoto } from './capture.js';
import { registerOffline } from './offline.js';
import { takeSharedPhoto } from './share-target.js';
import { setupHelp } from './help.js';
import * as ui from './ui.js';

const { els } = ui;

// 오른쪽 위 ? 버튼 → 기능 안내 창 (help.js)
setupHelp({ button: els.helpBtn, sheet: els.helpSheet, backdrop: els.helpBackdrop, grab: els.helpGrab, body: els.helpBody });

// 앱 전체 상태
const state = {
  photo: null, // 현재 사진(canvas)
  faces: [], // 얼굴 리그 목록 (AI가 찾은 것, 또는 직접 지정한 것)
  manualSaved: null, // 마지막으로 [확인]한 직접 지정 표시 (다시 '직접 지정'을 누르면 그대로 꺼내서 고친다)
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
let facesVersion = 0; // 얼굴 목록을 새로 만들 때마다 +1 (뒤에서 끝난 머리카락·목 결과가 지금 얼굴들 것인지 확인)
let hairCover = null; // 지금 얼굴들의 머리카락 지도 (그물을 새로 만들면 다시 넣는다)
let earEdges = []; // 지금 얼굴들의 볼–귀 경계 (ear-edge.js)
// 고개 돌린 얼굴을 고친 그물로 바꾸기를 기다리는 것 { faces, body, version } (applyPendingFix).
//   그물을 새로 만드는 데 PC에서 약 0.1초 걸려서, 볼을 만지는 중에 바꾸면 그만큼 멈칫한다 → 손을 다 떼고 볼이 제자리에 멈춘 뒤 바꾼다
let pendingFix = null;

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

// ---------------- 첫 화면으로 (제목 '볼따구' 누르기) ----------------
// 사진을 닫고 처음 화면('사진을 골라주세요')으로 돌아간다. 새로고침한 것과 같지만, AI 를 다시 불러오지 않아 바로 된다.
// 사진을 여는 중이거나 얼굴을 찾는 중이어도 취소하고 돌아간다 (그 결과는 버림).
// 볼을 잡은 채 다른 손가락으로도 누를 수 있게 onPress (ui.js 설명 참고). 제목에서 당겨서 새로고침하면 누른 걸로 치지 않는다.

ui.onPress(els.homeBtn, goHome);

function goHome() {
  if (ui.getScreen() === 'pick' && !ui.isBusy()) return; // 이미 첫 화면
  state.loadToken++; // 여는 중·찾는 중이던 사진의 결과는 버린다 (handleFile 의 isStale)
  ui.setBusy(null);
  ui.hideTouchHint();
  ui.hideToast();
  grabs.clear();
  markDrags.clear();
  hidePreview();
  picker.reset();
  state.photo = null; // 머리카락·목·다시 찾기가 뒤에서 끝나도 사진이 달라졌으니 결과를 버린다
  state.faces = [];
  state.manualSaved = null;
  field = null;
  facesVersion++;
  hairCover = null;
  earEdges = [];
  pendingFix = null;
  physics.setFaces([]);
  setFreeze(false);
  if (renderer) renderer.clearPhoto();
  stage.setPhoto(null);
  stage.setScene({ faces: [], manualPoints: [] });
  ui.setScreen('pick');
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
  state.manualSaved = null;
  picker.reset();
  if (renderer) renderer.setPhoto(photo);
  rebuildFaces();
  ui.setScreen('play');
  stage.setPhoto(photo);
  stage.setScene({ faces: [], manualPoints: [] });

  // 첫 인식은 AI 파일(약 18MB) 받기 + 준비로 몇 초 걸리므로 안내를 다르게 한다
  ui.setBusy(isDetectorWarm() ? '얼굴을 찾는 중…' : '얼굴 인식 AI 준비 중…\n(처음 한 번만 오래 걸려요)');
  firstDetecting++;
  let landmarkSets;
  try {
    await nextPaint(); // 안내 문구가 화면에 먼저 그려지도록 한 박자 쉬었다가 무거운 계산 시작
    landmarkSets = await detectFaces(photo);
  } catch (err) {
    if (isStale()) return;
    console.error('[얼굴 인식] 실패', err);
    ui.setBusy(null);
    startManual('AI를 불러오지 못했어요. 직접 지정해 주세요');
    return;
  } finally {
    firstDetecting--;
  }
  if (isStale()) return;
  ui.setBusy(null);

  state.faces = landmarkSets.map(rigFromLandmarks);
  rebuildFaces();

  if (state.faces.length === 0) {
    startManual('얼굴을 못 찾았어요. 직접 지정해 주세요');
  } else {
    const who = state.faces.length === 1 ? '얼굴을' : `얼굴 ${state.faces.length}개를`;
    ui.toast(renderer ? `${who} 찾았어요! 볼을 만져보세요` : `${who} 찾았어요! (이 브라우저는 볼 늘리기를 지원하지 않아요)`, 3200);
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

// ---------------- AI 다시 찾기 (제목 옆 화살표) ----------------
// 지금 사진에서 AI로 얼굴을 다시 찾는다. 찾으면 직접 지정한 것(표시까지)은 지우고 AI가 찾은 얼굴로 바꾼다.
// 못 찾으면 직접 지정한 것은 그대로 두고 알림만 → 공들여 찍은 표시를 잃지 않게.

let firstDetecting = 0; // 사진을 열고 처음 찾는 중인 수 (0이 아니면 다시 찾기를 받지 않는다)
let redetecting = false;
const REDETECT_MIN_SPIN = 600; // 너무 빨리 끝나도 화살표가 이만큼(ms)은 돌아서 '찾았다'는 게 느껴지게

ui.onPress(els.redetectBtn, redetect);

async function redetect() {
  // 사진을 여는 중이거나 처음 찾는 중이면 받지 않는다 (곧 그 결과가 나오므로)
  if (!state.photo || redetecting || firstDetecting || ui.isBusy() || ui.getScreen() !== 'play') return;
  redetecting = true;
  ui.setRedetecting(true);
  const photo = state.photo;
  const t0 = performance.now();
  let landmarkSets = null;
  try {
    landmarkSets = await detectFaces(photo);
  } catch (err) {
    console.error('[얼굴 인식] 다시 찾기 실패', err);
  }
  await new Promise((r) => setTimeout(r, Math.max(0, REDETECT_MIN_SPIN - (performance.now() - t0))));
  redetecting = false;
  ui.setRedetecting(false);
  // 그사이 다른 사진을 골랐거나 직접 지정을 시작했으면 결과를 버린다
  if (photo !== state.photo || ui.getScreen() !== 'play') return;
  if (!landmarkSets) {
    ui.toast('AI를 불러오지 못했어요');
    return;
  }
  if (landmarkSets.length === 0) {
    ui.toast(state.manualSaved ? 'AI가 얼굴을 못 찾았어요. 직접 지정한 건 그대로 둘게요' : 'AI가 얼굴을 못 찾았어요');
    return;
  }
  grabs.clear(); // 잡고 있던 볼은 새 얼굴로 바뀌므로 놓는다
  state.faces = landmarkSets.map(rigFromLandmarks);
  state.manualSaved = null; // 직접 지정한 표시도 지운다 (다음 '직접 지정'은 처음부터)
  picker.reset();
  rebuildFaces();
  requestFrame();
  const who = state.faces.length === 1 ? '얼굴을' : `얼굴 ${state.faces.length}개를`;
  ui.toast(`AI가 ${who} 다시 찾았어요!`);
}

/** 얼굴 목록이 바뀌면: 변형 그물·볼 핸들·머리카락 층·화면 표시를 새로 만든다 */
function rebuildFaces() {
  physics.setFaces(state.faces);
  setFreeze(false); // 새 얼굴(새 사진·직접 지정·AI 다시 찾기)은 고정 모드 꺼진 채로 시작
  facesVersion++;
  hairCover = null;
  earEdges = [];
  pendingFix = null;
  if (state.photo && renderer) {
    field = new WarpField(state.photo.width, state.photo.height, state.faces);
    // 귀 앞에서 실제 볼–귀 경계를 사진에서 찾아 둔다 (얼굴 층에서 귀 조각을 빼려고). 실패해도 예전처럼 동작
    try {
      earEdges = findEarEdges(state.photo, state.faces);
      field.setEarEdges(earEdges);
    } catch (err) {
      earEdges = [];
      console.warn('[귀] 경계 찾기 실패 — 예전 방식으로 진행', err);
    }
    renderer.setField(field);
    renderer.setFaceMask(field.makeFaceMask()); // 얼굴만 따로 그려서 배경이 휘지 않게
    if (state.faces.length > 0) {
      updateHair();
      updateBody();
    }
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
  const version = facesVersion;
  try {
    const hair = await segmentHair(photo, faces);
    if (photo !== state.photo) return;
    renderer.setHairMask(hair);
    // 머리카락이 얹힌 곳은 움직임을 부드럽게 (그사이 얼굴 목록이 바뀌어 그물을 새로 만들었으면 그쪽이 다시 부른다).
    //   고개 돌린 얼굴을 고친 그물로 나중에 바꿀 때도 다시 넣도록 hairCover 에 둔다
    if (version === facesVersion) {
      hairCover = { width: hair.width, height: hair.height, data: hair.cover };
      if (field) field.setHairCover(hairCover);
    }
    stage.drawPhoto();
  } catch (err) {
    console.warn('[머리카락] 구분 실패 — 머리카락 층 없이 진행', err);
  }
}

/**
 * 목 빼기 (뒤에서 조용히). 끝나면 얼굴 층에서 목을 빼서, 볼을 늘려도 목이 따라오지 않는다.
 * 실패해도 앱은 그대로 동작한다 — 턱 밑 목이 조금 따라올 뿐. 그사이 사진이나 얼굴 목록이 바뀌었으면 결과를 버린다.
 */
async function updateBody() {
  const photo = state.photo;
  const faces = state.faces.slice();
  const version = facesVersion;
  try {
    const body = await segmentBody(photo, faces);
    if (photo !== state.photo || version !== facesVersion || !field) return;
    // 고개 돌린 얼굴: 같은 AI 결과의 '얼굴 피부'로 먼 쪽 볼 윤곽을 실제 볼 끝선까지 옮긴 얼굴로 그물을 다시 만든다
    //   (contour-fix.js — 정면 얼굴이면 null). 볼을 만지는 중이면 손을 다 떼고 볼이 멈춘 뒤에 바꾼다
    let fixed = null;
    try {
      fixed = fixTurnedContours(faces, body, earEdges, photo.width, photo.height);
    } catch (err) {
      console.warn('[윤곽] 고개 돌린 얼굴 고치기 실패 — 원래 윤곽으로 진행', err);
    }
    if (fixed) {
      pendingFix = { faces: fixed, body, version };
      if (applyPendingFix()) return;
    }
    // 지금 그물에도 목 빼기를 바로 넣는다 (고친 그물로 바꿀 때까지)
    field.setBodyMap(body);
    renderer.setFaceMask(field.makeFaceMask());
    stage.drawPhoto();
  } catch (err) {
    console.warn('[목] 구분 실패 — 목 빼기 없이 진행', err);
  }
}

/**
 * 기다리던 '고개 돌린 얼굴을 고친 그물'로 바꾼다 (updateBody 가 만들어 둔 pendingFix).
 * 볼을 잡고 있거나, 볼·톡 자국이 아직 제자리가 아니면(고정 모드로 늘려 둔 것 포함) 미룬다 → 볼이 다 돌아와 멈추면 frame 이 다시 부른다.
 * 그물만 바뀌고 볼을 잡는 위치·크기(physics)는 그대로다.
 * @returns {boolean} 바꿨으면 true
 */
function applyPendingFix() {
  const fix = pendingFix;
  if (!fix) return false;
  if (fix.version !== facesVersion || !state.photo || !renderer) {
    pendingFix = null; // 그사이 사진·얼굴이 바뀌었다
    return false;
  }
  if (grabs.size > 0 || !physics.atHome) return false;
  pendingFix = null;
  const next = new WarpField(state.photo.width, state.photo.height, fix.faces);
  // 볼–귀 경계는 옮긴 윤곽으로 다시 찾는다 (가까운 쪽은 윤곽이 그대로라 같은 결과)
  try {
    next.setEarEdges(findEarEdges(state.photo, fix.faces));
  } catch (err) {
    console.warn('[귀] 경계 찾기 실패 — 예전 방식으로 진행', err);
  }
  if (hairCover) next.setHairCover(hairCover);
  next.setBodyMap(fix.body);
  field = next;
  renderer.setField(field);
  renderer.setFaceMask(field.makeFaceMask());
  requestFrame();
  return true;
}

/** 브라우저가 화면을 한 번 그릴 때까지 기다린다 */
function nextPaint() {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

// ---------------- 볼 만지기 (터치 입력 → 물리) ----------------

const grabs = new Map(); // pointerId → 잡고 있는 볼 핸들
const markDrags = new Map(); // pointerId → 직접 지정에서 끌고 있는 표시 { key, dx, dy }

new PointerInput(els.stage, {
  down(id, x, y) {
    ui.hideTouchHint(); // 사진을 만지기 시작하면 안내는 바로 숨긴다
    const screen = ui.getScreen();
    if (screen === 'manual' || screen === 'size') return manualDown(id, x, y, screen);
    if (screen !== 'play' || !field) return false;
    const p = stage.toPhoto(x, y);
    // 사진 위라면 어디를 눌러도 가장 가까운 볼을 잡는다 (사진 바깥 흰 여백은 반응 없음).
    // 볼은 손가락이 '움직인 만큼' 따라가므로 멀리서 잡아도 볼이 손가락 쪽으로 튀지 않는다.
    // 70px: 가까운 볼을 고를 때 작은 얼굴도 볼 근처로 넉넉하게 치는 기준 (예전 잡는 범위와 같은 순서로 고르게)
    if (!p.inside) return false;
    const h = physics.pick(p, 70 / stage.view.scale, true);
    if (!h) return false;
    h.grab(p);
    cheekTouched = true;
    grabs.set(id, h);
    requestFrame();
    return true;
  },
  move(id, x, y) {
    const d = markDrags.get(id);
    if (d) {
      moveMark(d, x, y);
      return;
    }
    const h = grabs.get(id);
    if (!h) return;
    h.drag(stage.toPhoto(x, y));
    requestFrame();
  },
  up(id) {
    if (markDrags.delete(id)) return;
    const h = grabs.get(id);
    if (!h) return;
    grabs.delete(id);
    h.release();
    requestFrame();
  },
  tap(x, y, grabbed) {
    const screen = ui.getScreen();
    if (screen === 'manual') {
      onManualTap(grabbed);
    } else if (screen === 'size') {
      onSizeTap(x, y);
    } else if (screen === 'play' && field) {
      // 톡 치기: 사진 위 어디를 쳐도 가장 가까운 볼에 (친 쪽으로) 눌린 자국이 생겼다가 튕긴다
      const p = stage.toPhoto(x, y);
      if (p.inside && physics.poke(p, 70 / stage.view.scale, true)) requestFrame();
    }
  },
});

// ---------------- 고정 모드 (시계 버튼) ----------------
// 켜면 '시간 정지': 늘린 볼이 돌아가지 않고 그 모양 그대로 멈춰 있다 (여러 번 늘려서 모양 만들기, 그대로 저장하기).
// 다시 누르면 시간이 흘러 출렁이며 원래대로. 자세한 움직임은 physics.js 의 setFrozen.
// 볼을 한 손가락으로 잡은 채 다른 손가락으로도 누를 수 있게 onPress 사용 (ui.js 설명 참고)

let frozen = false;

function setFreeze(on) {
  frozen = !!on;
  physics.setFrozen(frozen);
  ui.setFreezeButton(frozen);
  requestFrame();
}

ui.onPress(els.freezeBtn, () => setFreeze(!frozen));
// WebGL 이 없는 브라우저는 볼이 안 움직이므로 시계도 숨긴다
els.freezeBtn.classList.toggle('off', !renderer);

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
  // 고개 돌린 얼굴을 고친 그물로 바꾸기가 미뤄져 있으면, 볼이 다 멈춘 지금 바꾼다 (볼이 제자리가 아니면 또 미룸)
  if (!rafId && pendingFix) applyPendingFix();
}

// ---------------- 직접 지정 모드 ----------------
// 흐름: [직접 지정] → 사람 수(count) → 표시 찍기(manual) ⇄ 볼 크기(size) → [확인]
//   · [확인]을 눌러야 지정된다. 지정하면 AI가 찾은 얼굴·예전에 지정한 얼굴은 모두 지우고 이번 것만 남긴다
//   · 한 번 지정한 뒤 다시 [직접 지정]을 누르면 그 표시가 그대로 나와서 조금씩 고칠 수 있다 (state.manualSaved)
//   · 중간에 [취소]하면 아무것도 바뀌지 않는다

// 표시를 손가락으로 잡을 수 있는 거리 (화면 px, 그려진 동그라미 반지름은 18)
//   · 다 찍었거나 크기 화면: 넉넉하게 (손가락이 조금 빗나가도 잡히게)
//   · 아직 찍는 중: 동그라미 위를 눌렀을 때만 잡는다 → 작은 얼굴에서 입을 볼 표시 바로 옆에 찍어도 볼 표시가 끌려오지 않게
const MARK_HIT = 28;
const MARK_HIT_PLACING = 20;
let countDraft = 1; // 사람 수 화면에서 고르는 중인 수

function startManual(message) {
  ui.hideTouchHint();
  physics.reset(); // 지정하는 동안 볼은 원래대로
  setFreeze(false);
  grabs.clear();
  requestFrame();
  countDraft = state.manualSaved ? state.manualSaved.count : 1;
  ui.setScreen('count');
  refreshCount();
  if (message) ui.toast(message, 3200);
}

/** 취소: 지정 중이던 것을 버리고 놀기 화면으로 (얼굴은 그대로) */
function endManual() {
  markDrags.clear();
  picker.clearSelection();
  hidePreview();
  stage.setScene({ manualPoints: [] });
  ui.setScreen('play');
}

/** 사람 수 화면 갱신 */
function refreshCount() {
  els.countValue.textContent = `${countDraft}명`;
  els.countMinusBtn.disabled = countDraft <= 1;
  els.countPlusBtn.disabled = countDraft >= MAX_PEOPLE;
  ui.setGuide('사진 속 몇 명의 볼을 지정할까요?');
  stage.setScene({ manualPoints: [] });
}

els.manualBtn.addEventListener('click', () => startManual());
els.manualCancelBtn.addEventListener('click', endManual);
els.countMinusBtn.addEventListener('click', () => {
  countDraft = Math.max(1, countDraft - 1);
  refreshCount();
});
els.countPlusBtn.addEventListener('click', () => {
  countDraft = Math.min(MAX_PEOPLE, countDraft + 1);
  refreshCount();
});
els.countOkBtn.addEventListener('click', () => {
  // 예전에 지정한 게 있으면 그 표시에서 시작 (사람 수를 늘리면 새 사람은 빈 칸, 줄이면 마지막 사람부터 지워짐)
  if (state.manualSaved) picker.copyFrom(state.manualSaved);
  else picker.reset();
  picker.setCount(countDraft);
  ui.setScreen('manual');
  refreshManual();
});

/** 표시 찍기 화면 갱신 (안내 문구, 버튼, 표시) */
function refreshManual() {
  const g = picker.guide;
  ui.setGuide(g.text, g.color);
  els.manualSkipBtn.classList.toggle('off', !picker.canSkip);
  els.manualSizeBtn.classList.toggle('off', !picker.complete);
  els.manualOkBtn.classList.toggle('off', !picker.complete);
  els.manualRedoBtn.disabled = picker.isEmpty;
  drawMarks();
}

/** 표시(와 크기 미리보기 원)만 다시 그리기 */
function drawMarks() {
  const sizePreview = preview.alpha > 0 ? { alpha: preview.alpha, circles: previewCircles() } : null;
  stage.setScene({ manualPoints: picker.marks, sizePreview });
}

els.manualRedoBtn.addEventListener('click', () => {
  picker.clearPoints();
  refreshManual();
});
els.manualSkipBtn.addEventListener('click', () => {
  picker.skip();
  refreshManual();
});
els.manualSizeBtn.addEventListener('click', () => {
  picker.clearSelection();
  ui.setScreen('size');
  refreshSize();
});
els.sizeBackBtn.addEventListener('click', () => {
  picker.clearSelection();
  hidePreview();
  ui.setScreen('manual');
  refreshManual();
});
els.manualOkBtn.addEventListener('click', confirmManual);

/** [확인]: 찍은 표시로 얼굴을 만든다. AI가 찾은 얼굴·예전에 지정한 얼굴은 지우고 이번 것만 남긴다 */
function confirmManual() {
  if (!picker.complete) return;
  markDrags.clear();
  picker.clearSelection();
  hidePreview();
  const saved = new ManualPicker();
  saved.copyFrom(picker);
  state.manualSaved = saved;
  state.faces = picker.buildRigs();
  rebuildFaces();
  stage.setScene({ manualPoints: [] });
  ui.setScreen('play');
  const n = state.faces.length;
  ui.toast(n > 1 ? `${n}명의 볼을 지정했어요! 잡고 당겨보세요` : '볼을 지정했어요! 잡고 당겨보세요');
}

/**
 * 표시 찍기·크기 화면에서 손가락이 닿았을 때.
 * 표시 위면 그 표시를 잡아서 끌 수 있게, 빈 곳이면(찍기 화면에서 아직 찍을 게 남았을 때) 새 표시를 찍고 바로 잡는다.
 * @returns {boolean} 이 손가락으로 표시를 잡았는지
 */
function manualDown(id, x, y, screen) {
  const p = stage.toPhoto(x, y);
  const placing = screen === 'manual' && !picker.complete;
  const key = picker.hit(p, (placing ? MARK_HIT_PLACING : MARK_HIT) / stage.view.scale);
  if (key) {
    const q = picker.pointOf(key);
    markDrags.set(id, { key, dx: q.x - p.x, dy: q.y - p.y });
    return true;
  }
  if (!placing) return false;
  if (!p.inside) {
    ui.toast('사진 안쪽을 눌러주세요');
    return false;
  }
  const placed = picker.place(p);
  markDrags.set(id, { key: placed, dx: 0, dy: 0 });
  refreshManual();
  return true;
}

/** 잡은 표시 끌기 (사진 밖으로는 못 나가게) */
function moveMark(d, x, y) {
  const p = stage.toPhoto(x, y);
  const W = state.photo.width;
  const H = state.photo.height;
  picker.move(d.key, { x: Math.min(W, Math.max(0, p.x + d.dx)), y: Math.min(H, Math.max(0, p.y + d.dy)) });
  drawMarks();
}

/** 찍기 화면에서 '톡': 표시는 손가락이 닿을 때 이미 찍었으므로, 다 찍은 뒤 빈 곳을 눌렀을 때만 안내 */
function onManualTap(grabbed) {
  if (!grabbed && picker.complete) ui.toast('표시를 끌어서 옮기거나 [확인]을 눌러주세요');
}

// ---------------- 직접 지정 — 볼 크기 ----------------
// 전체 슬라이더: 모든 볼의 크기를 같은 비율로 (볼마다 따로 정한 크기 차이는 그대로)
// 고른 볼 슬라이더: 볼 표시를 눌러 고른 볼만 (여러 개 고르면 각자 크기에서 같은 비율로)
// 둘 다 가운데 = 1배, 양 끝 = 0.5배 · 2배. 움직이는 동안 반투명 분홍 원으로 크기를 보여주고, 손을 떼면 서서히 사라진다.

const toSlider = (k) => String(Math.round(50 + 50 * Math.log2(k)));
const fromSlider = (v) => 2 ** ((v - 50) / 50);
const snapSlider = (input) => {
  let v = Number(input.value);
  if (Math.abs(v - 50) <= SLIDER_SNAP && v !== 50) {
    v = 50;
    input.value = '50';
  }
  return v;
};

let oneValue = 50; // 고른 볼 슬라이더를 움직이기 전 값
let oneStart = null; // 고른 볼 슬라이더를 움직이기 시작할 때 고른 볼들의 배율 { key → 배율 }

/** 크기 화면 갱신 (안내 문구, 슬라이더 위치, 표시) */
function refreshSize() {
  const one = picker.lastSelected;
  ui.setGuide(one ? '고른 볼만 따로 조절돼요 · 다시 누르면 풀려요' : '볼 표시를 누르면 그 볼만 따로 조절돼요 (여러 개 가능)');
  els.sizeAllRange.value = toSlider(picker.globalScale);
  els.sizeOneRange.disabled = !one;
  els.sizeOneRow.classList.toggle('disabled', !one);
  oneValue = one ? Number(toSlider(picker.scaleOf(one))) : 50;
  els.sizeOneRange.value = String(oneValue);
  oneStart = null;
  drawMarks();
}

/** 크기 화면에서 '톡': 볼 표시를 고르거나 고른 것을 푼다 */
function onSizeTap(x, y) {
  const key = picker.hit(stage.toPhoto(x, y), MARK_HIT / stage.view.scale);
  if (!key) return;
  if (!picker.isCheek(key)) {
    ui.toast('입 크기는 볼 크기에 맞춰 정해져요');
    return;
  }
  picker.toggleSelect(key);
  refreshSize();
}

els.sizeAllRange.addEventListener('input', () => {
  picker.setGlobalScale(fromSlider(snapSlider(els.sizeAllRange)));
  showPreview(() => picker.cheekKeys);
});
els.sizeOneRange.addEventListener('input', () => {
  if (!picker.selected.size) return;
  const v = snapSlider(els.sizeOneRange);
  if (!oneStart) oneStart = new Map([...picker.selected].map((key) => [key, picker.scaleOf(key)]));
  // 고른 볼 중 하나라도 끝(0.5배·2배)에 닿으면 다 같이 멈춘다 → 고른 볼끼리의 크기 비율이 끝까지 그대로
  const k0s = [...oneStart.values()];
  const lo = Math.max(...k0s.map((k0) => SCALE_MIN / k0));
  const hi = Math.min(...k0s.map((k0) => SCALE_MAX / k0));
  const want = fromSlider(v) / fromSlider(oneValue);
  const ratio = Math.min(hi, Math.max(lo, want));
  for (const [key, k0] of oneStart) picker.setScale(key, k0 * ratio);
  // 멈췄으면 손잡이도 그 자리에 붙잡아 둔다 (손잡이 = 마지막으로 고른 볼의 크기)
  if (ratio !== want) els.sizeOneRange.value = toSlider(picker.scaleOf(picker.lastSelected));
  showPreview(() => [...picker.selected]);
});
els.sizeOneRange.addEventListener('change', () => {
  oneValue = Number(els.sizeOneRange.value);
  oneStart = null;
});

// 슬라이더에 손가락을 대는 순간부터 분홍 원을 보여주고, 떼면 서서히 사라지게
for (const [input, keys] of [
  [els.sizeAllRange, () => picker.cheekKeys],
  [els.sizeOneRange, () => [...picker.selected]],
]) {
  input.addEventListener('pointerdown', () => {
    if (!input.disabled) showPreview(keys);
  });
  for (const type of ['pointerup', 'pointercancel', 'change']) input.addEventListener(type, fadePreview);
}

// 볼 크기 미리보기 원: 어느 볼에 그릴지(keys), 진하기(alpha), 사라지는 애니메이션
const preview = { keys: () => [], alpha: 0, raf: 0 };
const PREVIEW_FADE = 450; // 서서히 사라지는 시간 (ms)

function previewCircles() {
  return preview.keys().map((key) => {
    const p = picker.pointOf(key);
    return { x: p.x, y: p.y, r: picker.sizeOf(key) };
  });
}

function showPreview(keys) {
  cancelAnimationFrame(preview.raf);
  preview.raf = 0;
  preview.keys = keys;
  preview.alpha = 1;
  drawMarks();
}

function fadePreview() {
  if (preview.alpha <= 0 || preview.raf) return;
  const from = preview.alpha;
  const t0 = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - t0) / PREVIEW_FADE);
    preview.alpha = from * (1 - t) * (1 - t); // 처음엔 빨리, 끝에선 천천히 옅어진다
    drawMarks();
    preview.raf = t < 1 ? requestAnimationFrame(step) : 0;
  };
  preview.raf = requestAnimationFrame(step);
}

function hidePreview() {
  cancelAnimationFrame(preview.raf);
  preview.raf = 0;
  preview.alpha = 0;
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
window.__bolttagu = { state, stage, physics, renderer, picker, get field() { return field; }, handleFile };
