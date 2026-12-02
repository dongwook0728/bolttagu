// =============================================================
// main.js — 앱의 시작점이자 '흐름' 담당
// -------------------------------------------------------------
// 사진 고르기 → 사진 열기 → 얼굴 찾기 → (못 찾으면) 직접 지정 → 놀기
// 각 단계의 실제 일은 다른 파일이 하고, 여기서는 순서와 화면 전환만 관리한다.
// =============================================================

import { loadPhoto, PhotoError } from './photo-loader.js';
import { prepareFaceDetector, detectFaces, isDetectorWarm } from './face-detector.js';
import { rigFromLandmarks } from './face-rig.js';
import { ManualPicker } from './manual-picker.js';
import { Stage } from './stage.js';
import * as ui from './ui.js';

const { els } = ui;

// 앱 전체 상태
const state = {
  photo: null, // 현재 사진(canvas)
  faces: [], // 얼굴 리그 목록 (AI가 찾은 것 + 직접 지정한 것)
  showDots: true, // 확인용 점 표시 여부
  loadToken: 0, // 사진을 연달아 고를 때 예전 작업 결과를 무시하기 위한 번호
};

const stage = new Stage(els.stage, els.photoCanvas, els.overlayCanvas);
const picker = new ManualPicker();

// 앱이 열리자마자 얼굴 인식 AI를 미리 준비해 둔다(사진 고르는 동안 로딩이 끝나도록).
// 여기서 실패해도 사진을 고를 때 한 번 더 시도하므로 경고만 남긴다.
prepareFaceDetector().catch((err) => console.warn('[얼굴 인식] 미리 준비 실패', err));

// ---------------- 사진 고르기 ----------------

els.pickBtn.addEventListener('click', ui.openFilePicker);
els.emptyPick.addEventListener('click', ui.openFilePicker);
els.againBtn.addEventListener('click', ui.openFilePicker);

els.fileInput.addEventListener('change', () => {
  const file = els.fileInput.files && els.fileInput.files[0];
  if (file) handleFile(file);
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
  state.photo = photo;
  state.faces = [];
  picker.reset();
  ui.setScreen('play');
  stage.setPhoto(photo);
  stage.setScene({ faces: [], manualPoints: [] });

  // 첫 인식은 AI 파일(약 18MB) 받기 + 준비로 몇 초 걸리므로 안내를 다르게 한다
  ui.setBusy(isDetectorWarm() ? '얼굴을 찾는 중…' : '얼굴 인식 AI 준비 중…\n(처음 한 번만 오래 걸려요)');
  // 안내 문구가 화면에 먼저 그려지도록 한 박자 쉬었다가 무거운 계산을 시작한다
  await nextPaint();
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
  stage.setScene({ faces: state.faces });

  if (state.faces.length === 0) {
    startManual('얼굴을 못 찾았어요. 직접 지정해 주세요');
  } else if (state.faces.length === 1) {
    ui.toast('얼굴을 찾았어요! 🍑');
  } else {
    ui.toast(`얼굴 ${state.faces.length}개를 찾았어요! 🍑`);
  }
}

/** 브라우저가 화면을 한 번 그릴 때까지 기다린다 */
function nextPaint() {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

// ---------------- 직접 지정 모드 ----------------

function startManual(message) {
  picker.reset();
  ui.setScreen('manual');
  ui.setGuide(picker.guideText);
  stage.setScene({ manualPoints: [] });
  if (message) ui.toast(message, 3200);
}

function endManual() {
  picker.reset();
  stage.setScene({ manualPoints: [] });
  ui.setScreen('play');
}

els.manualBtn.addEventListener('click', () => startManual());
els.manualCancelBtn.addEventListener('click', endManual);
els.manualRedoBtn.addEventListener('click', () => {
  picker.reset();
  ui.setGuide(picker.guideText);
  stage.setScene({ manualPoints: [] });
});

// 사진 위 '톡' 판정: 손가락을 거의 움직이지 않고(12px 이내) 짧게(0.5초 이내) 뗐을 때
const TAP_MOVE = 12;
const TAP_TIME = 500;
const downs = new Map(); // pointerId → { x, y, t }

els.stage.addEventListener('pointerdown', (e) => {
  downs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
});
els.stage.addEventListener('pointercancel', (e) => downs.delete(e.pointerId));
els.stage.addEventListener('pointerup', (e) => {
  const d = downs.get(e.pointerId);
  downs.delete(e.pointerId);
  if (!d) return;
  const isTap = Math.hypot(e.clientX - d.x, e.clientY - d.y) < TAP_MOVE && performance.now() - d.t < TAP_TIME;
  if (isTap && ui.getScreen() === 'manual') onManualTap(e.clientX, e.clientY);
});

function onManualTap(clientX, clientY) {
  const p = stage.toPhoto(clientX, clientY);
  if (!p.inside) {
    ui.toast('사진 안쪽을 눌러주세요');
    return;
  }
  const rig = picker.add(p);
  if (!rig) {
    // 아직 점이 더 필요함 → 찍은 점 보여주고 다음 안내
    stage.setScene({ manualPoints: picker.points });
    ui.setGuide(picker.guideText);
    return;
  }
  state.faces.push(rig);
  stage.setScene({ faces: state.faces, manualPoints: [] });
  ui.setScreen('play');
  ui.toast('볼을 지정했어요! 🍑');
}

// ---------------- 점 보이기/숨기기 ----------------

els.dotsBtn.addEventListener('click', () => {
  state.showDots = !state.showDots;
  ui.setDotsButton(state.showDots);
  stage.setScene({ showDots: state.showDots });
});

// iOS Safari는 확대 금지 설정을 무시하므로 두 손가락 확대 제스처를 직접 막는다
document.addEventListener('gesturestart', (e) => e.preventDefault());

// 개발자 확인용: 브라우저 콘솔에서 상태를 들여다볼 수 있게 (앱 동작에는 영향 없음)
window.__bolttagu = { state, stage, handleFile };
