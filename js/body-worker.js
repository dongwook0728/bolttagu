// =============================================================
// body-worker.js — 목 구분 AI를 화면과 따로 돌리는 '웹 워커'(백그라운드 일꾼)
// -------------------------------------------------------------
// body-segmenter.js 가 얼굴 주변을 잘라 낸 그림을 보내면, 여러 부위 구분 모델로
// '몸 피부일 확률', '배경(얼굴·머리카락·몸이 아닌 것)일 확률', '얼굴 피부일 확률'을 계산해 돌려준다.
//
// 왜 따로 돌리나: AI를 화면(메인 스레드)에서 돌리면 계산하는 동안 화면이 멈춘다.
//   GPU로 돌리면 처음 한 번 준비(그래픽 프로그램 만들기)에 이 PC에서 약 4초가 걸려, 얼굴을 찾자마자
//   그만큼 볼을 만져도 반응이 없었다. 워커에서는 아무리 오래 걸려도 화면은 그대로 부드럽다.
//   → 여기서는 GPU 대신 CPU로 돌린다 (준비가 빠르고, 그래픽 카드를 화면과 나눠 쓰지 않아서).
//     한 얼굴에 이 PC에서 약 0.5초 — 그사이 볼을 당기면 예전처럼 목이 조금 따라올 뿐이다.
//
// 일반 워커(모듈 아님)로 만든다: MediaPipe 는 워커 안에서 importScripts 로 AI 실행 파일을 읽는데,
//   모듈 워커에는 그 기능이 없어서 실패한다. 라이브러리 자체는 import() 로 불러온다.
// 사진은 폰 밖으로 나가지 않는다 — 워커도 같은 브라우저 안이다.
// =============================================================

// 모델 결과 칸 번호: 0 배경, 1 머리카락, 2 몸 피부, 3 얼굴 피부, 4 옷, 5 기타(소품)
const BACKGROUND = 0;
const BODY_SKIN = 2;
const FACE_SKIN = 3;
const CLOTHES = 4;
const OTHERS = 5;
const WASM_DIR = new URL('../vendor/mediapipe/wasm', self.location.href).href;
const MODEL_URL = new URL('../models/selfie_multiclass_256x256.tflite', self.location.href).href;

let segmenterPromise = null;

function prepare() {
  if (!segmenterPromise) {
    segmenterPromise = create().catch((err) => {
      segmenterPromise = null; // 다음에 다시 시도
      throw err;
    });
  }
  return segmenterPromise;
}

async function create() {
  const { FilesetResolver, ImageSegmenter } = await import('../vendor/mediapipe/vision_bundle.mjs');
  const fileset = await FilesetResolver.forVisionTasks(WASM_DIR);
  return ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
    runningMode: 'IMAGE',
    outputConfidenceMasks: true, // 칸마다 '그 부위일 확률'(0~1) → 경계가 부드럽다
    outputCategoryMask: false,
  });
}

// 받는 것: { id, bitmap(잘라 낸 그림) }
// 돌려주는 것: { id, width, height, data(몸 피부일 확률), back(배경·옷·소품일 확률), face(얼굴 피부일 확률) } 또는 { id, error }
self.onmessage = async (event) => {
  const { id, bitmap } = event.data;
  try {
    const segmenter = await prepare();
    const result = segmenter.segment(bitmap);
    const masks = result.confidenceMasks || [];
    try {
      if (masks.length <= OTHERS) throw new Error('부위 구분 결과가 없어요');
      const mask = masks[BODY_SKIN];
      const data = mask.getAsFloat32Array().slice(); // 복사해 두고 원본은 아래에서 정리
      // 얼굴·머리카락·몸이 아닌 것 = 배경 + 옷 + 소품 (볼 옆 벽·의자·휴대폰 등)
      const back = masks[BACKGROUND].getAsFloat32Array().slice();
      const clothes = masks[CLOTHES].getAsFloat32Array();
      const others = masks[OTHERS].getAsFloat32Array();
      for (let i = 0; i < back.length; i++) back[i] = Math.min(1, back[i] + clothes[i] + others[i]);
      // 얼굴 피부 = 고개 돌린 사진에서 먼 쪽 볼의 실제 끝선을 찾는 데 쓴다 (contour-fix.js)
      const face = masks[FACE_SKIN].getAsFloat32Array().slice();
      self.postMessage({ id, width: mask.width, height: mask.height, data, back, face }, [data.buffer, back.buffer, face.buffer]);
    } finally {
      for (const m of masks) m.close(); // 메모리 정리
    }
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  } finally {
    bitmap.close();
  }
};
