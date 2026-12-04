// =============================================================
// stage.js — 사진 영역(무대)
// -------------------------------------------------------------
// · 사진을 화면 크기에 맞춰 잘림 없이 가운데에 배치한다(contain 방식).
// · 화면 좌표(손가락 위치) ↔ 사진 좌표(픽셀) 변환을 담당한다.
//   얼굴 점·볼 위치는 모두 '사진 좌표'로 저장하고, 그릴 때만 화면 좌표로 바꾼다.
//   → 화면을 돌리거나 크기가 바뀌어도 얼굴 위치가 어긋나지 않는다.
// · 위에 겹친 투명 캔버스(overlay)에 얼굴 점·조절점을 그린다(확인용).
//
// · 사진 자체는 WebGL 변형 렌더러(warp-renderer.js)가 그린다.
//   WebGL2가 없는 브라우저에서는 변형 없이 일반 2D로 사진만 보여준다.
// =============================================================

const COLORS = {
  meshDot: 'rgba(255, 255, 255, 0.9)',
  meshDotEdge: 'rgba(90, 74, 85, 0.35)',
  cheekFill: 'rgba(255, 143, 177, 0.22)',
  cheekLine: '#ff8fb1',
  mouth: '#5fd0a8',
  mouthCenter: '#a58cff',
  label: '#5a4a55',
  manual: '#ff8fb1',
};

export class Stage {
  /**
   * @param {HTMLElement} el 사진 영역 요소
   * @param {HTMLCanvasElement} photoCanvas 사진을 그릴 캔버스
   * @param {HTMLCanvasElement} overlayCanvas 점을 그릴 캔버스
   * @param {import('./warp-renderer.js').WarpRenderer|null} renderer 변형 렌더러 (없으면 2D)
   */
  constructor(el, photoCanvas, overlayCanvas, renderer = null) {
    this.el = el;
    this.photoCanvas = photoCanvas;
    this.overlayCanvas = overlayCanvas;
    this.renderer = renderer;
    this.photo = null; // 현재 사진(canvas)
    // manualPoints: 직접 지정 표시 [{x, y, label, color, selected}]
    // sizePreview: 볼 크기를 가늠하는 분홍 원 { circles: [{x, y, r}], alpha } (크기 슬라이더를 움직일 때)
    this.scene = { faces: [], manualPoints: [], sizePreview: null, showDots: true };

    // 배치 정보: 사진 1px 이 화면에서 scale 배, 사진 왼쪽 위가 화면의 (offsetX, offsetY)
    this.view = { scale: 1, offsetX: 0, offsetY: 0, cssW: 0, cssH: 0, dpr: 1 };

    // 사진 영역 크기가 바뀌면(화면 회전, 주소창 숨김 등) 다시 배치
    this.resizeObserver = new ResizeObserver(() => this.layout());
    this.resizeObserver.observe(el);
  }

  setPhoto(photoCanvas) {
    this.photo = photoCanvas;
    this.layout();
  }

  /** 그릴 내용 갱신 (얼굴 리그 목록, 직접 지정 중인 점, 점 표시 여부) */
  setScene(partial) {
    Object.assign(this.scene, partial);
    this.drawOverlay();
  }

  /** 화면 크기에 맞춰 캔버스 해상도·사진 위치를 다시 계산하고 다시 그린다 */
  layout() {
    const rect = this.el.getBoundingClientRect();
    const cssW = rect.width;
    const cssH = rect.height;
    if (cssW === 0 || cssH === 0) return;

    // 레티나 화면에서도 선명하게, 단 너무 크면 느려지므로 최대 2배까지
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const c of [this.photoCanvas, this.overlayCanvas]) {
      c.width = Math.round(cssW * dpr);
      c.height = Math.round(cssH * dpr);
    }

    let scale = 1;
    let offsetX = 0;
    let offsetY = 0;
    if (this.photo) {
      const pad = 0; // 사진을 영역에 꽉 차게
      scale = Math.min((cssW - pad * 2) / this.photo.width, (cssH - pad * 2) / this.photo.height);
      offsetX = (cssW - this.photo.width * scale) / 2;
      offsetY = (cssH - this.photo.height * scale) / 2;
    }
    this.view = { scale, offsetX, offsetY, cssW, cssH, dpr };

    this.drawPhoto();
    this.drawOverlay();
  }

  /** 화면 좌표(clientX/Y) → 사진 좌표. 사진 밖이면 inside=false */
  toPhoto(clientX, clientY) {
    const rect = this.el.getBoundingClientRect();
    const { scale, offsetX, offsetY } = this.view;
    const x = (clientX - rect.left - offsetX) / scale;
    const y = (clientY - rect.top - offsetY) / scale;
    const inside = !!this.photo && x >= 0 && y >= 0 && x <= this.photo.width && y <= this.photo.height;
    return { x, y, inside };
  }

  drawPhoto() {
    if (this.renderer) {
      this.renderer.render(this.view);
      return;
    }
    // WebGL2가 없을 때: 변형 없이 사진만
    const ctx = this.photoCanvas.getContext('2d');
    const { dpr, scale, offsetX, offsetY } = this.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.photoCanvas.width, this.photoCanvas.height);
    if (!this.photo) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offsetX, dpr * offsetY);
    ctx.drawImage(this.photo, 0, 0);
  }

  drawOverlay() {
    const ctx = this.overlayCanvas.getContext('2d');
    const { dpr, scale, offsetX, offsetY } = this.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    if (!this.photo) return;

    // 이후 그리기는 '사진 좌표'로 한다. 화면에서 일정한 크기(px)로 보이게 하려면 /scale 해준다.
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offsetX, dpr * offsetY);
    const px = 1 / scale; // 화면 1px 이 사진에서는 몇 px 인지

    const { faces, manualPoints, sizePreview, showDots } = this.scene;
    if (showDots) {
      faces.forEach((rig, i) => drawRig(ctx, rig, px, faces.length > 1 ? i + 1 : null));
    }
    // 크기 원: 칠은 표시 밑에, 테두리는 표시 위에 (볼이 아주 작아 원이 '볼' 동그라미보다 작아져도 테두리는 보이게)
    const preview = sizePreview && sizePreview.alpha > 0 ? sizePreview : null;
    if (preview) drawSizePreview(ctx, preview, px, 'fill');
    drawManualPoints(ctx, manualPoints, px);
    if (preview) drawSizePreview(ctx, preview, px, 'line');
  }
}

// ---------- 그리기 도우미 ----------

function circle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

function drawRig(ctx, rig, px, number) {
  // ① 얼굴 점 478개 (작은 흰 점)
  if (rig.landmarks) {
    ctx.fillStyle = COLORS.meshDotEdge;
    for (const p of rig.landmarks) {
      circle(ctx, p.x, p.y, 1.9 * px);
      ctx.fill();
    }
    ctx.fillStyle = COLORS.meshDot;
    for (const p of rig.landmarks) {
      circle(ctx, p.x, p.y, 1.2 * px);
      ctx.fill();
    }
  }

  // ② 볼: 볼 범위를 점선 원으로 (직접 지정에서 한쪽만 찍었으면 하나만)
  const cheeks = [rig.cheekLeft, rig.cheekRight].filter(Boolean);
  ctx.lineWidth = 2.5 * px;
  ctx.setLineDash([6 * px, 5 * px]);
  for (const c of cheeks) {
    circle(ctx, c.x, c.y, rig.cheekRadius);
    ctx.fillStyle = COLORS.cheekFill;
    ctx.fill();
    ctx.strokeStyle = COLORS.cheekLine;
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const c of cheeks) {
    circle(ctx, c.x, c.y, 6 * px);
    ctx.fillStyle = COLORS.cheekLine;
    ctx.fill();
  }

  // ③ 입: 입꼬리(민트), 입술 위아래(민트), 입 중심(라벤더)
  ctx.fillStyle = COLORS.mouth;
  for (const m of [rig.mouthLeft, rig.mouthRight, rig.mouthTop, rig.mouthBottom]) {
    circle(ctx, m.x, m.y, 4.5 * px);
    ctx.fill();
  }
  ctx.fillStyle = COLORS.mouthCenter;
  circle(ctx, rig.mouthCenter.x, rig.mouthCenter.y, 4.5 * px);
  ctx.fill();

  // ④ 얼굴이 여러 개면 번호 표시
  if (number !== null) {
    const x = rig.box.x + rig.box.w / 2;
    const y = rig.box.y - 16 * px;
    circle(ctx, x, y, 13 * px);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.fillStyle = COLORS.label;
    ctx.font = `700 ${15 * px}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(number), x, y + 1 * px);
  }
}

/**
 * 직접 지정 표시: '볼'·'입' 이름표가 적힌 동그라미. 테두리는 사람마다 다른 색.
 * 크기 조절 화면에서 고른 볼은 그 색으로 꽉 채우고 바깥에 고리를 하나 더 둘러서 구분한다.
 */
function drawManualPoints(ctx, points, px) {
  points.forEach((p) => {
    const color = p.color || COLORS.manual;
    if (p.selected) {
      circle(ctx, p.x, p.y, 25 * px);
      ctx.lineWidth = 3 * px;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    circle(ctx, p.x, p.y, 18 * px);
    ctx.fillStyle = p.selected ? color : '#fff';
    ctx.fill();
    ctx.lineWidth = 3.5 * px;
    ctx.strokeStyle = p.selected ? '#fff' : color;
    ctx.stroke();
    ctx.fillStyle = p.selected ? '#fff' : COLORS.label;
    ctx.font = `800 ${14 * px}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.label, p.x, p.y + 1 * px);
  });
}

/**
 * 볼 크기를 가늠하는 반투명 분홍 원 (슬라이더를 움직이는 동안 보이고, 손을 떼면 서서히 사라진다)
 * @param {'fill'|'line'} part 칠(표시 밑) 또는 테두리(표시 위)
 */
function drawSizePreview(ctx, { circles, alpha }, px, part) {
  ctx.save();
  ctx.globalAlpha = alpha;
  for (const c of circles) {
    circle(ctx, c.x, c.y, c.r);
    if (part === 'fill') {
      ctx.fillStyle = 'rgba(255, 168, 196, 0.4)'; // 어두운 머리카락·옷 위에서도 분홍으로 보이게 조금 밝은 분홍
      ctx.fill();
    } else {
      ctx.lineWidth = 2.5 * px;
      ctx.strokeStyle = 'rgba(255, 128, 168, 0.95)';
      ctx.stroke();
    }
  }
  ctx.restore();
}
