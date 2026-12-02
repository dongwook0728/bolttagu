// =============================================================
// 1단계 테스트용 main.js
// 이 폰(브라우저)이 앞으로 쓸 기능을 지원하는지 확인하고, 멀티터치를 시험한다.
// 2단계부터는 실제 앱의 시작 파일로 바뀐다.
// =============================================================

// ---------- 1) 기능 지원 여부 확인 ----------

/** WebGL2(사진 변형을 GPU로 그릴 때 사용) 지원 여부 */
function hasWebGL2() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

/** 공유 시트로 '파일'(사진·영상)을 보낼 수 있는지 */
function canShareFiles() {
  try {
    const file = new File([''], 'test.png', { type: 'image/png' });
    return !!(navigator.canShare && navigator.canShare({ files: [file] }));
  } catch {
    return false;
  }
}

/** 녹화 시 쓸 수 있는 영상 형식 찾기 (안드로이드는 보통 webm, 아이폰은 mp4) */
function recordFormat() {
  if (typeof MediaRecorder === 'undefined') return null;
  const types = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  return types.find((t) => MediaRecorder.isTypeSupported(t)) || null;
}

const secure = window.isSecureContext; // https 또는 localhost 인가?

// [이름, 지원 여부, 보여줄 값, 지원 안 될 때 안내]
const checks = [
  ['화면 크기', true, `${innerWidth} × ${innerHeight} (배율 ${devicePixelRatio})`],
  ['동시 터치', navigator.maxTouchPoints > 1, `최대 ${navigator.maxTouchPoints}개`, 'PC 마우스는 0개가 정상'],
  ['WebGL2 (사진 변형)', hasWebGL2(), null],
  ['WebAssembly (얼굴 인식)', typeof WebAssembly === 'object', null],
  ['HTTPS 보안 연결', secure, null, '흔들기·공유는 5단계에서 https 주소로 확인'],
  ['흔들기 센서', 'DeviceMotionEvent' in window && secure, null, secure ? '' : 'https에서만 켜져요'],
  ['영상 녹화', !!recordFormat(), recordFormat() || '', ''],
  ['사진·영상 공유', canShareFiles(), null, secure ? '' : 'https에서만 켜져요'],
];

const list = document.getElementById('checks');
for (const [name, ok, value, note] of checks) {
  const li = document.createElement('li');
  const label = document.createElement('span');
  label.textContent = name;
  const val = document.createElement('span');
  val.className = 'val';
  const mark = document.createElement('span');
  mark.className = ok ? 'ok' : 'no';
  mark.textContent = ok ? '✓ ' : '✗ ';
  val.append(mark, value || (ok ? '지원' : note || '미지원'));
  li.append(label, val);
  list.append(li);
}

// ---------- 2) 멀티터치 테스트 ----------
// Pointer Events: 터치·마우스·펜을 같은 코드로 받는 표준 방식.
// 손가락마다 pointerId 가 달라서, 여러 손가락을 따로 추적할 수 있다.

const pad = document.getElementById('touchpad');
const countEl = document.getElementById('touchcount');
const fingers = new Map(); // pointerId → 화면에 그린 동그라미

function placeDot(dot, e) {
  const rect = pad.getBoundingClientRect();
  dot.style.left = `${e.clientX - rect.left}px`;
  dot.style.top = `${e.clientY - rect.top}px`;
}

function updateCount() {
  countEl.textContent = `${fingers.size}개`;
}

pad.addEventListener('pointerdown', (e) => {
  // 손가락이 영역 밖으로 나가도 계속 이 영역이 움직임을 받도록 '붙잡기'
  pad.setPointerCapture(e.pointerId);
  const dot = document.createElement('div');
  dot.className = 'finger';
  placeDot(dot, e);
  pad.append(dot);
  fingers.set(e.pointerId, dot);
  updateCount();
});

pad.addEventListener('pointermove', (e) => {
  const dot = fingers.get(e.pointerId);
  if (dot) placeDot(dot, e);
});

function release(e) {
  const dot = fingers.get(e.pointerId);
  if (!dot) return;
  dot.remove();
  fingers.delete(e.pointerId);
  updateCount();
}
pad.addEventListener('pointerup', release);
pad.addEventListener('pointercancel', release); // 전화가 오는 등 터치가 강제로 끊겼을 때

// iOS Safari는 viewport 설정을 무시하고 두 손가락 확대를 허용하므로, 확대 제스처를 직접 막는다
document.addEventListener('gesturestart', (e) => e.preventDefault());
