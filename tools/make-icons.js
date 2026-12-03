// =============================================================
// 앱 아이콘 만들기 (외부 패키지 없이 Node.js 기본 기능만 사용)
// -------------------------------------------------------------
// 실행:  node tools/make-icons.js   → icons/ 폴더에 PNG 파일들이 생긴다.
//
// 그림 프로그램 없이 '수식'으로 그린다: 각 도형을 '경계까지의 거리'(SDF)로 표현하고,
// 픽셀마다 거리를 계산해 색을 칠한다. 경계에서는 거리에 따라 반투명하게 칠해서 계단 현상이 없다.
// 그린 그림은 PNG 형식으로 직접 저장한다(zlib 압축 + CRC 검사값).
//
// ■ 만드는 파일
//   icon-192.png, icon-512.png        : 일반 아이콘 (둥근 사각형, 모서리 투명)
//   icon-maskable-192/512.png         : 안드로이드용. 폰이 동그라미·물방울 등으로 잘라 쓰므로
//                                       배경을 꽉 채우고 그림은 가운데 안전 영역(지름 80%) 안에 넣는다
//   apple-touch-icon.png (180)        : 아이폰 홈 화면용. 투명하면 검게 나오므로 배경을 꽉 채운다
// =============================================================

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.resolve(__dirname, '..', 'icons');

// ---------- 색 ----------
const C = {
  bgTop: '#ffe1ec', // 연분홍
  bgBottom: '#fff6e8', // 크림
  peachTop: '#ffdcc4', // 살구
  peachBottom: '#ffa4ba', // 분홍
  peachRim: '#ff8fab',
  shadow: '#f2a7b9',
  blush: '#ff6f9c',
  eye: '#5a3d4a',
  leafA: '#74d3a2', // 민트
  leafB: '#b6ecd0',
  stem: '#b07f63',
};

// ---------- 작은 수학 도우미 ----------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const len = (x, y) => Math.hypot(x, y);
function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}
function hex(s) {
  return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
}
function mixColor(a, b, t) {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}
/** 두 거리장을 부드럽게 합치기 (이음매 없이 둥글게) */
function smin(a, b, k) {
  const h = clamp(0.5 + (0.5 * (b - a)) / k);
  return mix(b, a, h) - k * h * (1 - h);
}

// ---------- 도형까지의 거리 (안쪽이면 음수) ----------
const sdCircle = (x, y, cx, cy, r) => len(x - cx, y - cy) - r;
function sdEllipse(x, y, cx, cy, a, b, angle = 0) {
  // 근사식: 경계 근처에서 충분히 정확하다 (아이콘 크기에선 차이가 안 보임)
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dx = x - cx;
  const dy = y - cy;
  const u = (dx * c + dy * s) / a;
  const v = (-dx * s + dy * c) / b;
  return (len(u, v) - 1) * Math.min(a, b);
}
function sdRoundBox(x, y, half, r) {
  const qx = Math.abs(x) - half + r;
  const qy = Math.abs(y) - half + r;
  return len(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function sdSegment(x, y, ax, ay, bx, by, r) {
  const px = x - ax;
  const py = y - ay;
  const vx = bx - ax;
  const vy = by - ay;
  const h = clamp((px * vx + py * vy) / (vx * vx + vy * vy));
  return len(px - vx * h, py - vy * h) - r;
}
/** 아래로 볼록한 반원 호 (입 'ω' 의 한쪽) */
function sdLowerArc(x, y, cx, cy, r, th) {
  if (y < cy) return Math.min(len(x - (cx - r), y - cy), len(x - (cx + r), y - cy)) - th;
  return Math.abs(len(x - cx, y - cy) - r) - th;
}

// ---------- 복숭아 그림 (복숭아 좌표: 대략 가로 ±0.38, 세로 -0.37 ~ 0.40) ----------

/** 복숭아 몸통: 위쪽 두 원은 그대로 겹쳐(가운데 홈) + 아래 원과 부드럽게 합침 */
function peachBody(x, y) {
  const top = Math.min(sdCircle(x, y, -0.12, 0.01, 0.27), sdCircle(x, y, 0.12, 0.01, 0.27));
  return smin(top, sdCircle(x, y, 0, 0.09, 0.31), 0.07);
}

/**
 * 한 점(복숭아 좌표)의 색을 층층이 칠한다.
 * @param {number[]} dst [r,g,b,a] (0~255, a 는 0~1) — 그 위에 덧칠한다
 * @param {number} aa 픽셀 하나의 크기(복숭아 좌표) — 경계 부드럽게
 */
function paintPeach(dst, x, y, aa) {
  const fill = (d) => clamp(0.5 - d / aa); // 또렷한 경계
  const soft = (d, w) => 1 - smoothstep(-w, w, d); // 흐린 경계

  // 바닥 그림자
  over(dst, hex(C.shadow), 0.45 * soft(sdEllipse(x, y, 0, 0.415, 0.24, 0.035), 0.03));

  // 몸통: 위 살구색 → 아래 분홍, 가장자리는 살짝 진하게(동글동글 입체감)
  const body = peachBody(x, y);
  const k = fill(body);
  if (k > 0) {
    let col = mixColor(hex(C.peachTop), hex(C.peachBottom), smoothstep(-0.25, 0.4, y));
    col = mixColor(col, hex(C.peachRim), 0.45 * smoothstep(-0.07, 0, body));
    over(dst, col, k);
  }

  // 복숭아 골: 꼭지 홈에서 왼쪽 아래로 휘어 내려가는 옅은 선 (사과가 아니라 복숭아로 보이게)
  if (k > 0) {
    const cx = 0.2;
    const cy = -0.05;
    const ang = Math.atan2(-(y - cy), -(x - cx)); // 0 = 선의 아래 끝, 0.8 = 꼭지 홈
    if (ang > 0 && ang < 0.8) {
      const crease = Math.abs(len(x - cx, y - cy) - 0.27) - 0.007;
      over(dst, hex(C.peachRim), k * 0.5 * smoothstep(0, 0.5, ang) * fill(crease));
    }
  }

  // 반짝이(왼쪽 위)
  over(dst, [255, 255, 255], 0.55 * soft(sdEllipse(x, y, -0.19, -0.1, 0.055, 0.085, 0.45), 0.035));

  // 볼 홍조 — 이 앱의 주인공
  for (const sx of [-1, 1]) {
    over(dst, hex(C.blush), 0.42 * soft(sdEllipse(x, y, sx * 0.19, 0.145, 0.07, 0.045), 0.02));
  }

  // 눈 + 눈 반짝이
  for (const sx of [-1, 1]) {
    over(dst, hex(C.eye), fill(sdCircle(x, y, sx * 0.105, 0.065, 0.033)));
    over(dst, [255, 255, 255], fill(sdCircle(x, y, sx * 0.105 - 0.011, 0.053, 0.0115)));
  }

  // 입 'ω'
  const mouth = Math.min(sdLowerArc(x, y, -0.027, 0.135, 0.027, 0.0095), sdLowerArc(x, y, 0.027, 0.135, 0.027, 0.0095));
  over(dst, hex(C.eye), fill(mouth));

  // 꼭지
  over(dst, hex(C.stem), fill(sdSegment(x, y, 0.0, -0.215, 0.018, -0.3, 0.017)));

  // 잎: 민트 그러데이션 + 가운데 잎맥
  const la = -0.5; // 잎 기울기(라디안) — 오른쪽 위로
  const lx = 0.115;
  const ly = -0.305;
  const leaf = sdEllipse(x, y, lx, ly, 0.115, 0.05, la);
  const kl = fill(leaf);
  if (kl > 0) {
    const along = ((x - lx) * Math.cos(la) + (y - ly) * Math.sin(la)) / 0.115; // -1(꼭지 쪽) ~ 1(끝)
    over(dst, mixColor(hex(C.leafA), hex(C.leafB), smoothstep(-1, 1, along)), kl);
    const vein = sdSegment(x, y, lx - 0.09 * Math.cos(la), ly - 0.09 * Math.sin(la), lx + 0.07 * Math.cos(la), ly + 0.07 * Math.sin(la), 0.006);
    over(dst, [255, 255, 255], 0.6 * kl * fill(vein));
  }
}

/** 덧칠하기 (보통의 '위에 겹쳐 칠하기') */
function over(dst, rgb, a) {
  if (a <= 0) return;
  const outA = a + dst[3] * (1 - a);
  for (let i = 0; i < 3; i++) {
    dst[i] = outA > 0 ? (rgb[i] * a + dst[i] * dst[3] * (1 - a)) / outA : 0;
  }
  dst[3] = outA;
}

/**
 * 아이콘 한 장 그리기
 * @param {number} size 픽셀 크기
 * @param {'rounded'|'full'} shape 배경 모양
 * @param {number} scale 복숭아 크기 (1 = 칸을 거의 꽉 채움)
 */
function drawIcon(size, shape, scale) {
  const data = Buffer.alloc(size * size * 4);
  const aaUnit = 1 / size; // 픽셀 하나 = 단위 좌표로 1/size
  const px = [0, 0, 0, 0];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      // 단위 좌표: 가운데가 (0,0), 가장자리가 ±0.5
      const ux = (i + 0.5) / size - 0.5;
      const uy = (j + 0.5) / size - 0.5;
      px[0] = px[1] = px[2] = px[3] = 0;

      // 배경: 연분홍 → 크림 (대각선) + 가운데 하얀 빛
      const bgK = shape === 'full' ? 1 : clamp(0.5 - sdRoundBox(ux, uy, 0.5, 0.22) / aaUnit);
      if (bgK > 0) {
        over(px, mixColor(hex(C.bgTop), hex(C.bgBottom), smoothstep(-0.5, 0.5, (ux + uy) * 0.7 + 0.1)), bgK);
        over(px, [255, 255, 255], bgK * 0.55 * (1 - smoothstep(0.05, 0.45, len(ux, uy + 0.01))));
      }

      // 복숭아 (복숭아 좌표로 바꿔서 그린다)
      const qx = ux / scale;
      const qy = uy / scale + 0.02;
      paintPeach(px, qx, qy, aaUnit / scale);

      const o = (j * size + i) * 4;
      data[o] = Math.round(px[0]);
      data[o + 1] = Math.round(px[1]);
      data[o + 2] = Math.round(px[2]);
      data[o + 3] = Math.round(px[3] * 255);
    }
  }
  return encodePNG(size, size, data);
}

// ---------- PNG 저장 ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
}
function encodePNG(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 색 하나당 8비트
  ihdr[9] = 6; // RGBA
  // 줄마다 맨 앞에 '필터 없음(0)' 표시를 붙인다
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- 실행 ----------

const ICONS = [
  { file: 'icon-192.png', size: 192, shape: 'rounded', scale: 0.98 },
  { file: 'icon-512.png', size: 512, shape: 'rounded', scale: 0.98 },
  { file: 'icon-maskable-192.png', size: 192, shape: 'full', scale: 0.8 },
  { file: 'icon-maskable-512.png', size: 512, shape: 'full', scale: 0.8 },
  { file: 'apple-touch-icon.png', size: 180, shape: 'full', scale: 0.9 },
];

fs.mkdirSync(OUT, { recursive: true });
for (const ic of ICONS) {
  const png = drawIcon(ic.size, ic.shape, ic.scale);
  fs.writeFileSync(path.join(OUT, ic.file), png);
  console.log(`  ✔ icons/${ic.file}  (${ic.size}×${ic.size}, ${(png.length / 1024).toFixed(1)}KB)`);
}
