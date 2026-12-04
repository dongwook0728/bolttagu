# MediaPipe Tasks Vision (저장소에 포함한 외부 라이브러리)

얼굴 랜드마크(점 478개) 인식에 쓰는 Google MediaPipe 라이브러리입니다.
외부 서버(CDN)에 의존하지 않도록 필요한 파일만 이 폴더에 복사해 두었습니다.

| 파일 | 설명 |
|---|---|
| `vision_bundle.mjs` | 자바스크립트 API (`FaceLandmarker`, `FilesetResolver`) |
| `wasm/vision_wasm_internal.js` · `.wasm` | 실제 계산을 하는 WebAssembly 엔진 |
| `../../models/face_landmarker.task` | 얼굴 인식 모델 (float16) |
| `../../models/hair_segmenter.tflite` | 머리카락 구분 모델 (float32) — 머리카락을 변형하지 않고 따로 그리기 위해 사용 |
| `../../models/selfie_multiclass_256x256.tflite` | 여러 부위 구분 모델 (float32, 배경·머리카락·몸 피부·얼굴 피부·옷·기타) — 목(몸 피부)을 얼굴 층에서 빼기 위해 사용 |

- 버전: `@mediapipe/tasks-vision` **1.2.3** (npm, 2026-11-11 배포)
- 모델 출처: `storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
  `storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/latest/hair_segmenter.tflite` (2026-12-02 받음),
  `storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite` (2026-12-04 받음)
- 라이선스: Apache License 2.0 — © Google LLC / The MediaPipe Authors

업데이트할 때는 버전 번호를 바꿔 위 파일들을 다시 받고, 이 문서의 버전도 함께 고칩니다.
