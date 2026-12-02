// =============================================================
// face-detector.js — AI 얼굴 인식 (MediaPipe Face Landmarker)
// -------------------------------------------------------------
// 사진 속 얼굴마다 '얼굴 점(랜드마크)' 478개의 위치를 찾아준다.
// 모든 계산은 브라우저 안의 WebAssembly로 이루어지고, 사진은 어디에도 전송되지 않는다.
// 라이브러리·모델 파일도 저장소 안(vendor/, models/)에서 읽는다.
//
// 처음 한 번 모델(약 18MB)을 읽고 준비하는 데 시간이 걸리므로,
// 앱이 열리자마자 prepareFaceDetector()로 미리 준비를 시작해 둔다.
// =============================================================

import { FilesetResolver, FaceLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';

// import.meta.url 기준으로 경로를 만들면, GitHub Pages의 하위 주소(/bolttagu/)에서도 정확히 찾는다
const WASM_DIR = new URL('../vendor/mediapipe/wasm', import.meta.url).href;
const MODEL_URL = new URL('../models/face_landmarker.task', import.meta.url).href;

/** 한 사진에서 찾을 최대 얼굴 수 (단체사진 대비) */
const MAX_FACES = 10;

let landmarkerPromise = null; // 준비 작업은 한 번만 (여러 번 불러도 같은 결과를 기다림)
let usingGPU = false;
let warmedUp = false; // 첫 인식(그래픽 준비 때문에 몇 초 걸림)이 끝났는지

/** 인식기 준비 시작. 이미 시작했다면 같은 작업을 기다린다. */
export function prepareFaceDetector() {
  if (!landmarkerPromise) {
    landmarkerPromise = createLandmarker().catch((err) => {
      landmarkerPromise = null; // 실패하면 다음에 다시 시도할 수 있게 비워둔다
      throw err;
    });
  }
  return landmarkerPromise;
}

/** 다음 인식이 바로 끝날 상태인지 (아니면 '처음 한 번만 걸려요' 안내를 띄운다) */
export function isDetectorWarm() {
  return warmedUp;
}

async function createLandmarker() {
  const fileset = await FilesetResolver.forVisionTasks(WASM_DIR);
  // GPU가 빠르지만 일부 기기에서 실패하므로, 안 되면 CPU로 다시 만든다
  try {
    const lm = await FaceLandmarker.createFromOptions(fileset, makeOptions('GPU'));
    usingGPU = true;
    return lm;
  } catch (err) {
    console.warn('[얼굴 인식] GPU 사용 실패 → CPU로 전환', err);
    usingGPU = false;
    return FaceLandmarker.createFromOptions(fileset, makeOptions('CPU'));
  }
}

function makeOptions(delegate) {
  return {
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'IMAGE', // 영상이 아니라 사진 한 장씩
    numFaces: MAX_FACES,
    minFaceDetectionConfidence: 0.4, // 기본(0.5)보다 살짝 낮춰 옆모습·작은 얼굴도 잡히게
    minFacePresenceConfidence: 0.4,
    outputFaceBlendshapes: false, // 표정 수치는 쓰지 않음 → 더 빠르게
    outputFacialTransformationMatrixes: false,
  };
}

/**
 * 사진에서 얼굴들을 찾는다.
 * @param {HTMLCanvasElement} canvas  photo-loader 가 만든 사진
 * @returns {Promise<Array<Array<{x:number,y:number,z:number}>>>}
 *   얼굴마다 점 478개. 좌표는 사진의 픽셀 단위(왼쪽 위가 0,0)
 */
export async function detectFaces(canvas) {
  let lm = await prepareFaceDetector();
  let result;
  try {
    result = lm.detect(canvas);
  } catch (err) {
    if (!usingGPU) throw err;
    // GPU 인식기가 만들어졌는데 실제 계산에서 실패하는 기기 대비: CPU로 한 번 더
    console.warn('[얼굴 인식] GPU 계산 실패 → CPU로 다시 시도', err);
    lm.close();
    const fileset = await FilesetResolver.forVisionTasks(WASM_DIR);
    landmarkerPromise = FaceLandmarker.createFromOptions(fileset, makeOptions('CPU'));
    usingGPU = false;
    lm = await landmarkerPromise;
    result = lm.detect(canvas);
  }
  warmedUp = true;

  // MediaPipe 결과는 0~1 비율 좌표 → 사진 픽셀 좌표로 바꾼다
  const w = canvas.width;
  const h = canvas.height;
  return (result.faceLandmarks || []).map((points) =>
    points.map((p) => ({ x: p.x * w, y: p.y * h, z: p.z * w })),
  );
}
