// =============================================================
// warp-renderer.js — WebGL2로 '변형된 사진' 그리기
// -------------------------------------------------------------
// 사진을 텍스처(그래픽카드에 올린 그림)로 만들고, warp-field 의 그물(정점·삼각형)에
// 붙여서 그린다. 정점 위치만 매 프레임 바꿔 보내면 GPU가 수만 개 삼각형을
// 한 번에 그려 주므로 폰에서도 60fps가 나온다.
//
// 좌표: 정점은 '사진 픽셀 좌표'. 셰이더에서 stage 의 배치(scale, offset)로
//       화면 좌표로 바꾼 뒤, WebGL 화면 좌표(-1~1)로 바꾼다.
//
// 세 겹으로 그린다:
//   ① 배경 층: 같은 그물, 배경용 정점 위치(얼굴 쪽 빈틈을 채우는 움직임만) — 배경이 볼을 따라 휘지 않게
//   ② 얼굴 층: 변형된 사진을 '얼굴 투명도 지도'로 오려서 덮는다. 지도도 사진에 붙어 같이 움직이므로
//      볼이 부풀면 얼굴이 가만히 있는 배경 위로 덮인다. 찌부 음영도 이 층에만.
//   ③ 머리카락 층: 사진을 '머리카락 투명도 지도'로 오려서 맨 위에 덮는다. 머리카락용 정점 위치는
//      볼이 얼굴 안팎으로 움직인 만큼만 따라간다 → 볼을 늘리면 머리카락이 같이 밀려나고, 찌부하면 같이
//      들어오고, 위아래로 움직일 땐 머리카락은 제자리, 볼은 그 뒤로 지나간다 (warp-field.js 의 apply)
// =============================================================

const VERTEX_SHADER = `#version 300 es
in vec2 a_pos;      // 정점 위치 (사진 px, 변형 적용됨)
in vec2 a_uv;       // 사진의 어느 지점을 붙일지 (0~1, 변형 안 됨)
in float a_shade;   // 밝기 배율 (찌부할 때 파인 곳은 어둡게, 부푼 곳은 밝게)
uniform vec3 u_view; // (scale, offsetX, offsetY) 사진 → 화면(css px)
uniform vec2 u_size; // 화면(사진 영역) 크기 css px
out vec2 v_uv;
out float v_shade;
void main() {
  vec2 css = a_pos * u_view.x + u_view.yz;
  vec2 clip = css / u_size * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0); // 화면은 y가 아래로, WebGL은 위로
  v_uv = a_uv;
  v_shade = a_shade;
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 v_uv;
in float v_shade;
uniform sampler2D u_tex;
uniform sampler2D u_mask; // 얼굴 투명도 (r 채널)
uniform bool u_useMask;   // 얼굴 층이면 true
out vec4 outColor;
void main() {
  vec3 c = min(texture(u_tex, v_uv).rgb * v_shade, vec3(1.0));
  float a = u_useMask ? texture(u_mask, v_uv).r : 1.0;
  outColor = vec4(c * a, a); // 미리 곱한 알파(premultiplied)
}`;

export class WarpRenderer {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    this.photo = null;
    this.field = null;
    this.hair = null; // 머리카락 투명도 지도 (없으면 머리카락 층을 그리지 않음)
    this.faceMask = null; // 얼굴 투명도 지도 (없으면 층을 나누지 않음)
    this.lost = false;

    // 그래픽 드라이버가 리셋되면(앱 전환 등) 컨텍스트를 잃을 수 있다 → 복구되면 다시 올린다
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.init();
      if (this.photo) this.setPhoto(this.photo);
      if (this.field) this.setField(this.field);
      if (this.faceMask) this.setFaceMask(this.faceMask);
      if (this.hair) this.setHairMask(this.hair);
      this.onRestored?.();
    });

    this.init();
  }

  /** WebGL2를 쓸 수 있는 브라우저인지 */
  static isSupported() {
    try {
      return !!document.createElement('canvas').getContext('webgl2');
    } catch {
      return false;
    }
  }

  init() {
    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      antialias: false, // 사진 그물은 칸이 촘촘해서 안티앨리어싱이 필요 없다(더 빠름)
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('WebGL2를 지원하지 않는 브라우저');
    this.gl = gl;

    const program = link(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    this.program = program;
    this.loc = {
      pos: gl.getAttribLocation(program, 'a_pos'),
      uv: gl.getAttribLocation(program, 'a_uv'),
      shade: gl.getAttribLocation(program, 'a_shade'),
      view: gl.getUniformLocation(program, 'u_view'),
      size: gl.getUniformLocation(program, 'u_size'),
      tex: gl.getUniformLocation(program, 'u_tex'),
      mask: gl.getUniformLocation(program, 'u_mask'),
      useMask: gl.getUniformLocation(program, 'u_useMask'),
    };

    this.vao = gl.createVertexArray(); // 얼굴 층
    this.bgVao = gl.createVertexArray(); // 배경 층
    this.hairVao = gl.createVertexArray(); // 머리카락 층
    this.posBuffer = gl.createBuffer();
    this.bgPosBuffer = gl.createBuffer();
    this.hairPosBuffer = gl.createBuffer();
    this.maskTexture = gl.createTexture();
    this.uvBuffer = gl.createBuffer();
    this.shadeBuffer = gl.createBuffer();
    this.indexBuffer = gl.createBuffer();
    this.texture = gl.createTexture();
    this.indexCount = 0;
    this.hairTexture = gl.createTexture();
  }

  /**
   * 얼굴 투명도 지도를 올린다. null 이면 층을 나누지 않고 사진 한 장으로 그린다.
   * @param {{width:number, height:number, data:Uint8Array}|null} mask
   */
  setFaceMask(mask) {
    this.faceMask = mask;
    if (this.lost || !mask) return;
    uploadR8(this.gl, this.maskTexture, mask);
  }

  /**
   * 머리카락 투명도 지도를 올린다. null 이면 머리카락 층을 끈다.
   * @param {{width:number, height:number, data:Uint8Array}|null} hair
   */
  setHairMask(hair) {
    this.hair = hair;
    if (this.lost || !hair) return;
    uploadR8(this.gl, this.hairTexture, hair);
  }

  /** 사진을 텍스처로 올린다 */
  setPhoto(photo) {
    this.photo = photo;
    this.hair = null; // 새 사진이면 머리카락 지도도 새로 만들어야 한다
    if (this.lost) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo);
    // 밉맵: 큰 사진을 작게 보여줄 때 자글거림 없이 부드럽게
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** 사진을 닫는다 (첫 화면으로 돌아갈 때). GPU 에 올려 둔 사진도 1×1 로 바꿔 메모리를 비운다 */
  clearPhoto() {
    this.photo = null;
    this.field = null;
    this.hair = null;
    this.faceMask = null;
    this.indexCount = 0;
    if (this.lost) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }

  /** 그물(정점·삼각형)을 GPU에 올린다. 사진이나 얼굴 목록이 바뀔 때만 호출 */
  setField(field) {
    this.field = field;
    if (this.lost) return;
    const gl = this.gl;
    gl.bindVertexArray(this.vao);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, field.positions, gl.DYNAMIC_DRAW); // 매 프레임 바뀜
    gl.enableVertexAttribArray(this.loc.pos);
    gl.vertexAttribPointer(this.loc.pos, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, field.uv, gl.STATIC_DRAW); // 변하지 않음
    gl.enableVertexAttribArray(this.loc.uv);
    gl.vertexAttribPointer(this.loc.uv, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.shadeBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, field.shade, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.loc.shade);
    gl.vertexAttribPointer(this.loc.shade, 1, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, field.indices, gl.STATIC_DRAW);
    this.indexCount = field.indices.length;

    // 배경 층·머리카락 층: 같은 uv·삼각형, 위치만 각자 것. 음영은 없음(항상 1)
    for (const [vao, buffer, data] of [
      [this.bgVao, this.bgPosBuffer, field.positionsBg],
      [this.hairVao, this.hairPosBuffer, field.positionsHair],
    ]) {
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(this.loc.pos);
      gl.vertexAttribPointer(this.loc.pos, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuffer);
      gl.enableVertexAttribArray(this.loc.uv);
      gl.vertexAttribPointer(this.loc.uv, 2, gl.FLOAT, false, 0, 0);
      gl.disableVertexAttribArray(this.loc.shade);
      gl.vertexAttrib1f(this.loc.shade, 1);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    }

    gl.bindVertexArray(null);
  }

  /** 이번 프레임에 바뀐 정점만 GPU에 다시 보낸다 */
  uploadPositions() {
    const f = this.field;
    if (!f || this.lost || f.dirtyTo <= f.dirtyFrom) return;
    const gl = this.gl;
    const n = f.dirtyTo - f.dirtyFrom;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, f.dirtyFrom * 8, f.positions, f.dirtyFrom * 2, n * 2);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bgPosBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, f.dirtyFrom * 8, f.positionsBg, f.dirtyFrom * 2, n * 2);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.hairPosBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, f.dirtyFrom * 8, f.positionsHair, f.dirtyFrom * 2, n * 2);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shadeBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, f.dirtyFrom * 4, f.shade, f.dirtyFrom, n);
  }

  /**
   * 그리기
   * @param {{scale:number, offsetX:number, offsetY:number, cssW:number, cssH:number}} view stage 의 배치
   * @param {?{w:number, h:number}} target 화면이 아닌 곳(사진 저장용 그림판)에 그릴 때 그 크기
   */
  render(view, target = null) {
    if (this.lost) return;
    const gl = this.gl;
    gl.viewport(0, 0, target ? target.w : this.canvas.width, target ? target.h : this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!this.photo || !this.field) return;

    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(this.loc.tex, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTexture);
    gl.uniform1i(this.loc.mask, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform3f(this.loc.view, view.scale, view.offsetX, view.offsetY);
    gl.uniform2f(this.loc.size, view.cssW, view.cssH);

    if (this.faceMask) {
      // ① 배경 층 (불투명)
      gl.uniform1i(this.loc.useMask, 0);
      gl.bindVertexArray(this.bgVao);
      gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0);
      // ② 얼굴 층 (얼굴 모양으로 오려서 위에)
      gl.uniform1i(this.loc.useMask, 1);
      gl.bindVertexArray(this.vao);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0);
      gl.disable(gl.BLEND);
    } else {
      // 얼굴이 없으면 한 장으로
      gl.uniform1i(this.loc.useMask, 0);
      gl.bindVertexArray(this.vao);
      gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0);
    }

    // ③ 머리카락 층 (머리카락 모양으로 오려서 맨 위에. 볼이 바깥으로 미는 만큼만 같이 밀려남)
    if (this.hair) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.hairTexture); // 투명도 지도만 머리카락 것으로 바꿔 같은 프로그램 사용
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(this.loc.useMask, 1);
      gl.bindVertexArray(this.hairVao);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }

  /**
   * 지금 모습을 '사진 원래 크기'로 그려서 캔버스로 돌려준다 (사진 저장용).
   * 화면에 보이는 캔버스는 화면 크기라서 작고, 점 표시 같은 것도 섞일 수 있어서
   * 화면 밖 그림판(프레임버퍼)에 사진 크기 그대로 한 번 더 그린다.
   * @returns {HTMLCanvasElement|null}
   */
  snapshot() {
    if (this.lost || !this.photo || !this.field) return null;
    const gl = this.gl;
    const w = this.photo.width;
    const h = this.photo.height;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    // 사진 좌표 그대로 (배율 1, 여백 0)
    this.render({ scale: 1, offsetX: 0, offsetY: 0, cssW: w, cssH: h }, { w, h });
    const pixels = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);

    // WebGL 은 아래 줄부터 읽어 오므로 위아래를 뒤집어서 캔버스에 옮긴다
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const row = w * 4;
    for (let y = 0; y < h; y++) {
      img.data.set(pixels.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }
}

/** 흑백 한 채널(투명도 지도) 텍스처 올리기 */
function uploadR8(gl, texture, img) {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); // 한 줄 길이가 4의 배수가 아니어도 되게
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, img.width, img.height, 0, gl.RED, gl.UNSIGNED_BYTE, img.data);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

function link(gl, vsSource, fsSource) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vsSource));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fsSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error('셰이더 연결 실패: ' + gl.getProgramInfoLog(program));
  }
  return program;
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error('셰이더 컴파일 실패: ' + gl.getShaderInfoLog(shader));
  }
  return shader;
}
