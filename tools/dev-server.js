// =============================================================
// 볼따구 개발용 서버 (외부 패키지 없이 Node.js 기본 기능만 사용)
// -------------------------------------------------------------
// 실행:  npm run dev   (또는 node tools/dev-server.js)
// - 프로젝트 폴더의 파일을 그대로 웹으로 보여준다.
// - 같은 와이파이의 폰에서 접속할 수 있도록 PC의 내부 IP 주소를 출력한다.
// - 폰이 예전 파일을 붙잡고 있지 않도록 캐시를 끈다.
// 배포(GitHub Pages)에는 쓰이지 않는, 개발할 때만 쓰는 도구다.
// =============================================================

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = path.resolve(__dirname, '..'); // 프로젝트 최상위 폴더

// 파일 확장자 → 브라우저에게 알려줄 파일 종류(MIME 타입)
// 특히 .wasm 은 정확한 타입이 아니면 MediaPipe가 느리게 로드되거나 실패한다.
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.tflite': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.md': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  // 주소에서 경로만 뽑고(?뒤 제거), 한글 등 인코딩을 푼다
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400).end('잘못된 주소');
    return;
  }
  if (urlPath.endsWith('/')) urlPath += 'index.html';

  // 보안: 프로젝트 폴더 바깥 파일(예: ../../비밀파일)은 절대 보여주지 않는다
  const filePath = path.join(ROOT, urlPath);
  if (!filePath.startsWith(ROOT + path.sep)) {
    res.writeHead(403).end('접근 불가');
    return;
  }
  // .git 같은 숨김 폴더도 보여주지 않는다
  if (urlPath.split('/').some((part) => part.startsWith('.'))) {
    res.writeHead(404).end('없음');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('파일이 없어요: ' + urlPath);
      log(req, 404);
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store', // 수정한 파일이 폰에 바로 반영되도록
    });
    fs.createReadStream(filePath).pipe(res);
    log(req, 200);
  });
});

function log(req, status) {
  const time = new Date().toLocaleTimeString('ko-KR');
  console.log(`${time}  ${status}  ${req.url}`);
}

// PC의 내부 IP 주소(192.168.x.x 등) 찾기 → 폰에서 접속할 주소
function lanAddresses() {
  const list = [];
  for (const [name, nets] of Object.entries(os.networkInterfaces())) {
    for (const net of nets || []) {
      const isV4 = net.family === 'IPv4' || net.family === 4;
      // 가상 어댑터(VirtualBox, WSL, VPN 등)는 폰에서 접속이 안 되므로 뒤로 보낸다
      const isVirtual = /virtual|vethernet|wsl|vmware|vbox|hyper-v|loopback/i.test(name);
      if (isV4 && !net.internal) list.push({ address: net.address, name, isVirtual });
    }
  }
  return list.sort((a, b) => a.isVirtual - b.isVirtual);
}

server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('  🍑 볼따구 개발 서버가 켜졌어요!');
  console.log('');
  console.log(`  PC에서 열기  →  http://localhost:${PORT}`);
  const addrs = lanAddresses();
  if (addrs.length === 0) {
    console.log('  (와이파이 주소를 찾지 못했어요. PC가 와이파이/랜에 연결돼 있는지 확인해 주세요)');
  }
  for (const a of addrs) {
    const note = a.isVirtual ? '   ← 가상 어댑터라 폰에서는 안 될 수 있어요' : '';
    console.log(`  폰에서 열기  →  http://${a.address}:${PORT}   (${a.name})${note}`);
  }
  console.log('');
  console.log('  끄려면 이 창에서 Ctrl + C');
  console.log('');
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  ⚠️ ${PORT}번 포트를 이미 다른 프로그램이 쓰고 있어요. 서버가 이미 켜져 있는지 확인해 주세요.\n`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
