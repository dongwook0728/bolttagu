// =============================================================
// diag.js — ⚠️ 임시 진단 표시 (원인을 찾으면 지운다)
// -------------------------------------------------------------
// 갤럭시 홈 화면 앱에서 '당겨서 새로고침'을 하면 아래 버튼이 시스템 바(◁ ○ |||)에 가려지는 문제를
// PC 에서는 똑같이 만들 수 없어서, 폰 화면에 화면 높이 관련 숫자를 띄워 새로고침 전후를 비교한다.
// 홈 화면 앱(standalone)에서만, 또는 주소에 ?diag 가 있을 때만 main.js 가 불러온다.
// 터치는 막지 않는다(pointer-events: none). 사진·개인정보는 표시하지도 보내지도 않는다.
// =============================================================

const box = document.createElement('pre');
box.setAttribute('aria-hidden', 'true');
box.style.cssText = [
  'position:fixed',
  'left:8px',
  'top:64px',
  'z-index:9999',
  'margin:0',
  'padding:6px 8px',
  'border-radius:10px',
  'background:rgba(255,255,255,0.88)',
  'box-shadow:0 0 0 2px #ff8fb1',
  'color:#333',
  'font:11px/1.35 ui-monospace,Menlo,Consolas,monospace',
  'white-space:pre',
  'pointer-events:none',
].join(';');
document.body.appendChild(box);

// 단위별 높이를 재는 투명한 막대들 (화면에는 안 보임)
function probe(css) {
  const el = document.createElement('div');
  el.style.cssText = `position:absolute;left:0;top:0;width:1px;visibility:hidden;pointer-events:none;${css}`;
  document.body.appendChild(el);
  return el;
}
const probes = {
  vh: probe('height:100vh'),
  dvh: probe('height:100dvh'),
  svh: probe('height:100svh'),
  lvh: probe('height:100lvh'),
  fixed: probe('position:fixed;bottom:0;height:auto'),
  // env() 값: 지원 안 하면 -1 이 나오게 margin 으로 잰다 (padding 은 음수가 안 됨)
  env: probe(
    'margin-top:env(safe-area-inset-top,-1px);' +
      'margin-bottom:env(safe-area-inset-bottom,-1px);' +
      'margin-right:env(safe-area-max-inset-bottom,-1px)',
  ),
};

const nav = performance.getEntriesByType('navigation')[0];
const navType = nav ? nav.type : '?'; // navigate(처음 열기) / reload(새로고침)
const chrome = (navigator.userAgent.match(/Chrome\/(\d+)/) || [])[1] || '?';
const standalone = matchMedia('(display-mode: standalone)').matches;
const first = { inner: innerHeight, dvh: 0 };

const r = (n) => Math.round(n);
const h = (el) => r(el.getBoundingClientRect().height);
const px = (v) => r(parseFloat(v));

function update() {
  const app = document.getElementById('app').getBoundingClientRect();
  const dock = document.querySelector('.dock').getBoundingClientRect();
  const vv = window.visualViewport;
  const env = getComputedStyle(probes.env);
  if (!first.dvh) first.dvh = h(probes.dvh);
  box.textContent = [
    `진단 v2 · ${navType} · 크롬 ${chrome} · ${standalone ? '앱' : '브라우저'}`,
    `screen ${screen.width}×${screen.height} avail ${screen.availHeight} dpr ${devicePixelRatio.toFixed(2)}`,
    `inner ${innerWidth}×${innerHeight} (처음 ${first.inner}) outer ${outerHeight}`,
    `client ${document.documentElement.clientHeight}  scrollY ${r(scrollY)}`,
    `vv ${vv ? `${r(vv.height)} top ${r(vv.offsetTop)} ×${vv.scale.toFixed(2)}` : '-'}`,
    `vh ${h(probes.vh)} dvh ${h(probes.dvh)} (처음 ${first.dvh}) svh ${h(probes.svh)} lvh ${h(probes.lvh)}`,
    `fixed ${h(probes.fixed)}`,
    `safe 위 ${px(env.marginTop)} 아래 ${px(env.marginBottom)} 아래max ${px(env.marginRight)}`,
    `app ${r(app.top)}~${r(app.bottom)}  dock 아래 ${r(dock.bottom)}`,
  ].join('\n');
}

update();
setInterval(update, 300);
addEventListener('resize', update);
window.visualViewport?.addEventListener('resize', update);
