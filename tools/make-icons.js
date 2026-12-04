// =============================================================
// 앱 아이콘 만들기
// -------------------------------------------------------------
// 실행:  node tools/make-icons.js   → icons/ 폴더에 PNG 파일들이 생긴다.
//
// ■ 그림: 동글동글한 '주아' 글꼴(앱 제목과 같은 글꼴)로 '볼' 한 글자를 쓰고,
//   전체를 1.15배, 가운데(ㅗ 가로획 근처)는 최대 1.65배까지 옆으로 늘려서 볼을 양쪽에서 잡아당긴 느낌을 낸다.
//   글자는 아이콘 높이의 78%로 크게 → 가운데 가로획은 아이콘 양옆 끝 밖까지 나간다(일부러 잘리게).
//   아래쪽에 진한 분홍 '두께'를 깔아서 앱의 말랑한 버튼처럼 통통해 보이게 한다.
//
// ■ 방법: 글꼴로 글자를 그리려면 브라우저가 필요해서, PC 에 있는 엣지(또는 크롬)를 화면 없이 띄워
//   그 안의 캔버스에서 그린 뒤 PNG 로 받아 저장한다. (외부 패키지 없음, 글꼴을 받으려면 인터넷 필요)
//   다른 브라우저를 쓰려면:  $env:BROWSER = "C:\...\chrome.exe"; node tools/make-icons.js
//
// ■ 만드는 파일
//   icon-192.png, icon-512.png        : 일반 아이콘 (둥근 사각형, 모서리 투명)
//   icon-maskable-192/512.png         : 안드로이드용. 폰이 둥근 네모(갤럭시) 등으로 잘라 쓰므로
//                                       배경을 꽉 채우고 글자는 조금 작게(95%) 넣는다
//   apple-touch-icon.png (180)        : 아이폰 홈 화면용. 투명하면 검게 나오므로 배경을 꽉 채운다
//                                       (모서리는 아이폰이 알아서 둥글게 자른다)
// =============================================================

// 글자 모양 값 (사용자가 고른 시안 4 '가운데만 화면 밖까지 당겨짐')
const GLYPH = {
  base: 1.15, // 전체를 옆으로 늘리는 배율
  peak: 0.5, // 가운데 높이에서 더 늘리는 양 (최대 1.65배)
  height: 0.78, // 글자(두께 포함) 높이 / 아이콘 높이
};

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const OUT = path.resolve(__dirname, '..', 'icons');

const ICONS = [
  { file: 'icon-192.png', size: 192, shape: 'rounded', scale: 1 },
  { file: 'icon-512.png', size: 512, shape: 'rounded', scale: 1 },
  { file: 'icon-maskable-192.png', size: 192, shape: 'full', scale: 0.95 },
  { file: 'icon-maskable-512.png', size: 512, shape: 'full', scale: 0.95 },
  { file: 'apple-touch-icon.png', size: 180, shape: 'full', scale: 1 },
];

const BROWSERS = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].filter(Boolean);

// ---------- 브라우저 안에서 실행되는 그림 코드 ----------
// (이 함수는 Node 가 아니라 브라우저 페이지 안에서 돌아간다 → 캔버스·글꼴을 쓸 수 있다)
async function drawAllInPage(icons, GLYPH) {
  // 주아 글꼴 받기 (Google Fonts, OFL 무료 글꼴)
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Jua&display=block';
  document.head.appendChild(link);
  await new Promise((resolve, reject) => {
    link.onload = resolve;
    link.onerror = () => reject(new Error('글꼴 CSS를 받지 못했어요 (인터넷 연결 확인)'));
  });
  await document.fonts.load('400 100px Jua', '볼');
  if (!document.fonts.check('400 100px Jua', '볼')) throw new Error('주아 글꼴을 불러오지 못했어요');

  const S = 2048; // 크게 그린 뒤 줄여서 매끈하게
  const GW = 2 * S; // 글자 캔버스는 가로 두 배 (많이 늘려도 안 잘리게. 아이콘 밖으로 나간 부분은 나중에 잘린다)
  const THICK = 0.022 * S; // 아래 두께가 내려가는 양
  const canvas = (w = S, h = S) => Object.assign(document.createElement('canvas'), { width: w, height: h });

  // ① '볼' 글자 (높이의 84%, 가운데 정렬)
  const plain = canvas(GW, S);
  {
    const g = plain.getContext('2d');
    g.textAlign = 'center';
    g.font = '900px Jua';
    let m = g.measureText('볼');
    const fontSize = ((0.84 * S) / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent)) * 900;
    g.font = `${fontSize}px Jua`;
    m = g.measureText('볼');
    const top = (S - (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent)) / 2;
    g.fillText('볼', GW / 2, top + m.actualBoundingBoxAscent);
  }

  // ② 양옆으로 당기기: 줄마다 늘리는 배율을 다르게.
  //    배율 = base + peak × 종 모양 곡선 → 가운데 높이(v ≈ 0.02, ㅗ 가로획)에서 가장 많이, 위아래는 덜
  //    픽셀마다 '늘리기 전 어디였는지'를 거꾸로 계산해 좌우 두 픽셀 사이를 섞는다 (위아래 줄은 섞지 않아 깔끔)
  const stretched = canvas(GW, S);
  {
    const src = plain.getContext('2d').getImageData(0, 0, GW, S).data;
    const dst = new ImageData(GW, S);
    for (let y = 0; y < S; y++) {
      const v = (y + 0.5) / S - 0.5;
      const sx = GLYPH.base + GLYPH.peak * Math.exp(-(((v - 0.02) / 0.2) ** 2));
      for (let x = 0; x < GW; x++) {
        const fx = GW / 2 + (x + 0.5 - GW / 2) / sx - 0.5;
        const x0 = Math.floor(fx);
        const t = fx - x0;
        const a0 = x0 >= 0 && x0 < GW ? src[(y * GW + x0) * 4 + 3] : 0;
        const a1 = x0 + 1 >= 0 && x0 + 1 < GW ? src[(y * GW + x0 + 1) * 4 + 3] : 0;
        dst.data[(y * GW + x) * 4 + 3] = a0 + (a1 - a0) * t;
      }
    }
    stretched.getContext('2d').putImageData(dst, 0, 0);
  }

  // ③ 테두리 다듬기: 살짝 흐리게 한 뒤 다시 또렷하게 → 글꼴의 손글씨 같은 잔물결이 펴지고 모서리가 더 동글해진다
  const pulled = canvas(GW, S);
  let glyphTop = S;
  let glyphBottom = 0;
  {
    const blur = canvas(GW, S);
    const bg = blur.getContext('2d');
    bg.filter = `blur(${S * 0.005}px)`;
    bg.drawImage(stretched, 0, 0);
    const img = bg.getImageData(0, 0, GW, S);
    const d = img.data;
    for (let i = 3; i < d.length; i += 4) {
      const t = Math.min(1, Math.max(0, (d[i] / 255 - 0.38) / 0.24));
      d[i] = 255 * t * t * (3 - 2 * t);
      if (d[i] > 100) {
        const y = Math.floor((i - 3) / 4 / GW);
        if (y < glyphTop) glyphTop = y;
        if (y > glyphBottom) glyphBottom = y;
      }
    }
    pulled.getContext('2d').putImageData(img, 0, 0);
  }
  // 글자 높이(두께 포함)와 세로 가운데 → 아이콘 높이에 맞춰 크기를 정할 때 쓴다
  const glyphHeight = glyphBottom + THICK - glyphTop;
  const glyphMid = (glyphTop + glyphBottom + THICK) / 2;

  // 글자 모양에 색 입히기
  const tinted = (fill) => {
    const c = canvas(GW, S);
    const g = c.getContext('2d');
    g.drawImage(pulled, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = fill;
    g.fillRect(0, 0, GW, S);
    return c;
  };
  const thick = tinted('#e8608c'); // 아래쪽 두께 (진한 분홍)
  const body = (() => {
    const g = canvas().getContext('2d');
    const grad = g.createLinearGradient(0, S * 0.1, 0, S * 0.9);
    grad.addColorStop(0, '#ffa3c1');
    grad.addColorStop(1, '#ff6f9c');
    return tinted(grad);
  })();

  // ④ 아이콘 한 장
  function drawIcon({ size, shape, scale }) {
    const c = canvas();
    const g = c.getContext('2d');
    // 배경: 크림 → 연분홍 + 가운데 하얀 빛
    const bg = g.createLinearGradient(0, 0, S * 0.3, S);
    bg.addColorStop(0, '#fff8ef');
    bg.addColorStop(1, '#ffe3ec');
    g.fillStyle = bg;
    g.beginPath();
    if (shape === 'rounded') g.roundRect(0, 0, S, S, S * 0.225);
    else g.rect(0, 0, S, S);
    g.fill();
    g.save();
    g.clip();
    const glow = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    glow.addColorStop(0, 'rgba(255,255,255,0.6)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, S, S);
    // 글자: 높이가 아이콘의 GLYPH.height(× scale)가 되게, 가운데에 → 두께(아래로 내려서) → 본체
    const k = ((GLYPH.height * S) / glyphHeight) * scale;
    g.translate(S / 2, S / 2);
    g.scale(k, k);
    g.translate(-GW / 2, -glyphMid);
    g.drawImage(thick, 0, THICK);
    g.drawImage(body, 0, 0);
    g.restore();

    // 반씩 여러 번 줄여서 계단 없이 매끈하게
    let cur = c;
    while (cur.width / 2 >= size) {
      const half = canvas(cur.width / 2, cur.height / 2);
      const hg = half.getContext('2d');
      hg.imageSmoothingQuality = 'high';
      hg.drawImage(cur, 0, 0, half.width, half.height);
      cur = half;
    }
    const out = canvas(size, size);
    const og = out.getContext('2d');
    og.imageSmoothingQuality = 'high';
    og.drawImage(cur, 0, 0, size, size);
    return out.toDataURL('image/png');
  }

  return icons.map(drawIcon);
}

// ---------- 브라우저를 화면 없이 띄워서 위 코드를 실행 ----------
async function main() {
  const exe = BROWSERS.find((p) => fs.existsSync(p));
  if (!exe) throw new Error('엣지나 크롬을 찾지 못했어요. BROWSER 환경 변수로 경로를 알려 주세요');

  const port = 9300 + Math.floor(Math.random() * 500);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bolttagu-icons-'));
  const browser = spawn(exe, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], {
    stdio: 'ignore',
  });

  try {
    // 브라우저와 연결 (Chrome DevTools Protocol)
    let target;
    for (let i = 0; i < 50 && !target; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        target = list.find((t) => t.type === 'page');
      } catch {
        /* 아직 안 켜짐 */
      }
      if (!target) await new Promise((r) => setTimeout(r, 200));
    }
    if (!target) throw new Error('브라우저에 연결하지 못했어요');

    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
    });
    const result = await new Promise((resolve, reject) => {
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id !== 1) return;
        if (msg.error) reject(new Error(msg.error.message));
        else if (msg.result.exceptionDetails) reject(new Error(msg.result.exceptionDetails.exception?.description || '그리기 실패'));
        else resolve(msg.result.result.value);
      });
      const expression = `(${drawAllInPage.toString()})(${JSON.stringify(ICONS)}, ${JSON.stringify(GLYPH)})`;
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    });
    ws.close();

    fs.mkdirSync(OUT, { recursive: true });
    result.forEach((dataUrl, i) => {
      const png = Buffer.from(dataUrl.split(',')[1], 'base64');
      fs.writeFileSync(path.join(OUT, ICONS[i].file), png);
      console.log(`  ✔ icons/${ICONS[i].file}  (${ICONS[i].size}×${ICONS[i].size}, ${(png.length / 1024).toFixed(1)}KB)`);
    });
  } finally {
    browser.kill();
    await new Promise((r) => setTimeout(r, 500));
    try {
      fs.rmSync(profile, { recursive: true, force: true });
    } catch {
      /* 임시 폴더 정리 실패는 무시 */
    }
  }
}

main().catch((err) => {
  console.error('  ⚠️ 아이콘을 만들지 못했어요:', err.message);
  process.exit(1);
});
