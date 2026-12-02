// =============================================================
// hair-segmenter.js — 머리카락 영역 찾기 (MediaPipe Image Segmenter)
// -------------------------------------------------------------
// 볼 옆 머리카락까지 같이 휘면 '공간이 휘는' 것처럼 부자연스럽다.
// 그래서 머리카락이 어디인지 AI로 찾아서, 머리카락은 변형하지 않은 원래 사진 그대로
// 맨 위에 따로 그린다(warp-renderer.js). 그러면 볼은 머리카락 '뒤에서' 움직이고,
// 머리카락은 별개의 물체처럼 가만히 있는다.
//
// 결과는 사진과 같은 비율의 '머리카락 투명도 지도'(0 = 머리카락 아님, 255 = 머리카락).
// 얼굴 안쪽(볼·입 주변)은 AI가 눈썹·그림자를 머리카락으로 착각하는 일이 있어서 0으로 지운다.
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
 * @returns {Promise<{width:number, height:number, data:Uint8Array}>}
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

  // 확률 → 투명도. 0.35 이하는 투명, 0.65 이상은 불투명, 그 사이는 부드럽게
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const t = Math.min(1, Math.max(0, (prob[i] - 0.35) / 0.3));
    img.data[i * 4] = 255;
    img.data[i * 4 + 1] = 255;
    img.data[i * 4 + 2] = 255;
    img.data[i * 4 + 3] = Math.round(t * t * (3 - 2 * t) * 255);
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
  return { width: w, height: h, data };
}
