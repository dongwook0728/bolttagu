// =============================================================
// hair-segmenter.js — 머리카락 영역 찾기 (MediaPipe Image Segmenter)
// -------------------------------------------------------------
// 볼 옆 머리카락까지 같이 휘면 '공간이 휘는' 것처럼 부자연스럽다.
// 그래서 머리카락이 어디인지 AI로 찾아서, 머리카락만 맨 위에 따로 그린다(warp-renderer.js).
// 얼굴 위에 얹힌 머리카락은 피부와 똑같이 움직이고, 그 바깥 머리카락은 볼이 바깥으로 밀 때만
// 밀려난다(찌부할 때는 제자리). 위아래로 미끄러지는 움직임은 따라가지 않아서
// 볼을 올리고 내릴 때 머리카락이 공간째 휘지 않는다. (계산은 warp-field.js 의 apply)
// (완전히 고정하면 볼이 머리카락 밑에서 튀어나와 각진 모서리가 생기거나, 머리카락 테두리가 밝은 선으로 보였다)
// 머리카락이 얹힌 곳은 움직임을 넓게 펴서 써서(warp-field.js 의 smoothHair) 머리카락이 꺾이지 않고 완만하게 휜다.
//
// 결과는 사진과 같은 비율의 '머리카락 투명도 지도'(0 = 머리카락 아님, 255 = 머리카락) 두 장.
//   · data : 머리카락 층용. 살색이 섞인 가장자리는 빼고 확실한 머리카락만. 얼굴 안쪽(볼·입 주변)은 AI가 눈썹·그림자를 머리카락으로 착각하는 일이 있어서 0으로 지운다.
//   · cover: 움직임 펴기용. 지우지 않은 그대로 (얼굴 위로 깊이 내려온 머리카락까지 펴야 해서. 착각해도 조금 펴질 뿐)
// =============================================================

import { FilesetResolver, ImageSegmenter } from '../vendor/mediapipe/vision_bundle.mjs';
import { LM } from './face-rig.js';

const WASM_DIR = new URL('../vendor/mediapipe/wasm', import.meta.url).href;
const MODEL_URL = new URL('../models/hair_segmenter.tflite', import.meta.url).href;

const FACE_OVAL = LM.faceOval; // 얼굴 윤곽선 점 번호
const OVAL_SHRINK = 0.85; // 얼굴 윤곽을 중심 쪽으로 15% 줄인 안쪽만 지운다 (옆머리·구레나룻은 남김)

let segmenterPromise = null;

function prepare() {
  if (!segmenterPromise) {
    segmenterPromise = create().catch((err) => {
      segmenterPromise = null;
      throw err;
    });
  }
  return segmenterPromise;
}

async function create() {
  const fileset = await FilesetResolver.forVisionTasks(WASM_DIR);
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'IMAGE',
    outputConfidenceMasks: true, // 픽셀마다 '머리카락일 확률'(0~1) → 경계가 부드럽다
    outputCategoryMask: false,
  });
  try {
    return await ImageSegmenter.createFromOptions(fileset, options('GPU'));
  } catch (err) {
    console.warn('[머리카락] GPU 사용 실패 → CPU로 전환', err);
    return ImageSegmenter.createFromOptions(fileset, options('CPU'));
  }
}

/**
 * 사진에서 머리카락 투명도 지도를 만든다.
 * @param {HTMLCanvasElement} photo
 * @param {Array} faces 얼굴 리그 목록 (얼굴 안쪽을 지우는 데 사용)
 * @returns {Promise<{width:number, height:number, data:Uint8Array, cover:Uint8Array}>}
 */
export async function segmentHair(photo, faces) {
  const segmenter = await prepare();
  const result = segmenter.segment(photo);
  const masks = result.confidenceMasks || [];
  const mask = masks[masks.length - 1]; // 마지막 칸이 '머리카락' (0번은 배경)
  if (!mask) throw new Error('머리카락 결과가 없어요');

  const w = mask.width;
  const h = mask.height;
  const prob = mask.getAsFloat32Array();

  // 확률 → 투명도 (lo 이하는 투명, hi 이상은 불투명, 그 사이는 부드럽게)
  //   · 머리카락 층(data): 0.6 ~ 0.9 로 '확실한 머리카락'만. 머리카락 가장자리(확률 0.35~0.6쯤)에는 살색이 섞여 있어서,
  //     볼을 늘려 머리카락 층이 바깥으로 밀려나면 그 살색 테두리가 어두운 머리카락 위에 밝은 선으로 떠서
  //     늘어난 볼 아래에 줄이 하나 더 생긴 것처럼(층이 진 것처럼) 보였다.
  //     가장자리를 빼도 가만히 있을 땐 밑의 배경 층에 같은 그림이 있어서 똑같이 보인다.
  //   · 움직임 펴기(cover): 0.35 ~ 0.65 그대로 (가장자리 바로 옆까지 펴야 머리카락 끝이 꺾이지 않는다)
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.createImageData(w, h);
  const cover = new Uint8Array(w * h); // 얼굴 안쪽을 지우기 전 지도
  const ramp = (p, lo, hi) => {
    const t = Math.min(1, Math.max(0, (p - lo) / (hi - lo)));
    return Math.round(t * t * (3 - 2 * t) * 255);
  };
  for (let i = 0; i < w * h; i++) {
    img.data[i * 4] = 255;
    img.data[i * 4 + 1] = 255;
    img.data[i * 4 + 2] = 255;
    img.data[i * 4 + 3] = ramp(prob[i], 0.6, 0.9);
    cover[i] = ramp(prob[i], 0.35, 0.65);
  }
  ctx.putImageData(img, 0, 0);
  for (const m of masks) m.close(); // GPU·메모리 정리

  // 얼굴 안쪽 지우기 (볼·입이 머리카락으로 잘못 고정되지 않게)
  const sx = w / photo.width;
  const sy = h / photo.height;
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  for (const face of faces) {
    if (!face.landmarks) continue;
    const pts = FACE_OVAL.map((i) => face.landmarks[i]);
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    ctx.beginPath();
    pts.forEach((p, k) => {
      const x = (cx + (p.x - cx) * OVAL_SHRINK) * sx;
      const y = (cy + (p.y - cy) * OVAL_SHRINK) * sy;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
  }

  // 투명도(A) 값만 뽑아서 돌려준다
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const data = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) data[i] = rgba[i * 4 + 3];
  return { width: w, height: h, data, cover };
}
