/* luhrck.com — background
   The namecard's HUD-1 cleanroom studio shader (design 20-3, aperture 0.22), rendered once as a still
   image on load and again only when the viewport size changes (no animation loop).
   Pipeline: studio + optical depth-of-field at 1/2 resolution (64 aperture samples) -> 2x separable
   Gaussian -> full-resolution composite (sun / cool bounce / vignette / grain). */
(() => {
  "use strict";

  const canvas = document.querySelector(".bg-canvas");
  if (!canvas) return;
  const fail = () => document.documentElement.classList.add("no-webgl");

  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: "low-power",
  });
  if (!gl) return fail();

  const VS = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  v_uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const COMMON = `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}`;

  const FS_SCENE = `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform float u_aspect;
uniform float u_aperture;
out vec4 outColor;
${COMMON}
float sdBox2D(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

vec3 traceStudio(vec3 ro, vec3 rd) {
  float tMin = 1e6;
  int hitFace = 0;
  if (rd.z < -1e-4) { float t = (-8.6 - ro.z) / rd.z; if (t > 0.0 && t < tMin) { tMin = t; hitFace = 1; } }
  if (rd.x < -1e-4) { float t = (-4.2 - ro.x) / rd.x; if (t > 0.0 && t < tMin) { tMin = t; hitFace = 2; } }
  if (rd.x > 1e-4)  { float t = (4.2 - ro.x) / rd.x;  if (t > 0.0 && t < tMin) { tMin = t; hitFace = 3; } }
  if (rd.y < -1e-4) { float t = (-2.15 - ro.y) / rd.y; if (t > 0.0 && t < tMin) { tMin = t; hitFace = 4; } }
  if (rd.y > 1e-4)  { float t = (2.55 - ro.y) / rd.y;  if (t > 0.0 && t < tMin) { tMin = t; hitFace = 5; } }

  vec3 col = vec3(0.76, 0.81, 0.855);
  vec3 p = ro + rd * tMin;
  float depthFog = clamp((tMin - 2.2) / 11.5, 0.0, 1.0);
  vec3 wallBase = vec3(0.745, 0.798, 0.842);
  vec3 deepTint = vec3(0.84, 0.885, 0.925);

  if (hitFace == 1) {
    col = mix(wallBase * 0.98, deepTint, 0.35);
    float seam = smoothstep(0.035, 0.0, abs(abs(p.x) - 1.52)) + smoothstep(0.035, 0.0, abs(abs(p.x) - 3.05));
    col -= seam * 0.045;
    float hCove = exp(-pow((p.y - 0.16) / 0.38, 2.0)) * smoothstep(4.2, 1.6, abs(p.x));
    col += vec3(0.88, 0.95, 1.0) * hCove * 0.24;
    float hLow = exp(-pow((p.y + 1.05) / 0.14, 2.0)) * smoothstep(3.2, 0.5, abs(p.x));
    col += vec3(0.76, 0.90, 0.98) * hLow * 0.16;

    float dSlabR = sdBox2D(p.xy - vec2(1.92, 0.22), vec2(0.30, 1.78));
    float slabR = smoothstep(0.06, -0.02, dSlabR);
    float haloR = exp(-max(dSlabR, 0.0) * 1.9);
    float dMulR = sdBox2D(p.xy - vec2(1.50, 0.20), vec2(0.08, 2.40));
    col -= smoothstep(0.06, -0.02, dMulR) * 0.095;
    col += vec3(0.68, 0.87, 0.99) * haloR * 0.28;
    col = mix(col, vec3(0.97, 0.99, 1.0), slabR * 0.82);

    float dSlabL = sdBox2D(p.xy - vec2(-1.98, 0.06), vec2(0.24, 1.56));
    float slabL = smoothstep(0.06, -0.02, dSlabL);
    float haloL = exp(-max(dSlabL, 0.0) * 2.1);
    float dMulL = sdBox2D(p.xy - vec2(-1.60, 0.15), vec2(0.07, 2.40));
    col -= smoothstep(0.06, -0.02, dMulL) * 0.075;
    col += vec3(0.68, 0.87, 0.99) * haloL * 0.20;
    col = mix(col, vec3(0.95, 0.985, 1.0), slabL * 0.64);
  } else if (hitFace == 2 || hitFace == 3) {
    float side = (hitFace == 3) ? 1.0 : -1.0;
    col = mix(wallBase * 0.90, wallBase * 0.99, smoothstep(-2.0, -8.6, p.z));
    float bayMod = abs(fract((p.z + 1.0) / 2.2) - 0.5) * 2.2;
    col -= smoothstep(0.04, 0.0, bayMod) * 0.05;
    float z = p.z;
    if (side > 0.0) {
      float dBar1 = sdBox2D(vec2(z + 5.2, p.y - 0.96), vec2(1.45, 0.11));
      float dBar2 = sdBox2D(vec2(z + 5.6, p.y - 0.62), vec2(1.05, 0.055));
      float dBar3 = sdBox2D(vec2(z + 4.8, p.y + 0.08), vec2(1.60, 0.14));
      float h1 = exp(-max(dBar1, 0.0) * 2.8);
      float h2 = exp(-max(dBar2, 0.0) * 3.4);
      float h3 = exp(-max(dBar3, 0.0) * 2.4);
      col += vec3(0.66, 0.86, 0.99) * (h1 * 0.22 + h2 * 0.14 + h3 * 0.18);
      col = mix(col, vec3(0.97, 0.995, 1.0), smoothstep(0.03, -0.01, dBar1) * 0.82);
      col = mix(col, vec3(0.95, 0.99, 1.0), smoothstep(0.03, -0.01, dBar2) * 0.66);
      col = mix(col, vec3(0.94, 0.985, 1.0), smoothstep(0.04, -0.01, dBar3) * 0.55);
    } else {
      float dBarL = sdBox2D(vec2(z + 5.1, p.y - 0.06), vec2(1.55, 0.10));
      float hL = exp(-max(dBarL, 0.0) * 2.6);
      col += vec3(0.66, 0.86, 0.99) * hL * 0.22;
      col = mix(col, vec3(0.96, 0.99, 1.0), smoothstep(0.03, -0.01, dBarL) * 0.78);
    }
  } else if (hitFace == 4) {
    col = mix(wallBase * 0.84, wallBase * 0.95, smoothstep(-1.5, -8.6, p.z));
    float reflR = exp(-pow((p.x - 1.92) / 0.55, 2.0)) * smoothstep(-1.2, -8.6, p.z);
    float reflL = exp(-pow((p.x + 1.98) / 0.50, 2.0)) * smoothstep(-1.2, -8.6, p.z);
    col += vec3(0.76, 0.90, 0.98) * (reflR * 0.20 + reflL * 0.14);
  } else if (hitFace == 5) {
    col = mix(wallBase * 0.92, vec3(0.86, 0.90, 0.93), smoothstep(-1.5, -8.6, p.z));
    float ceilBand = smoothstep(2.6, 0.4, abs(p.x)) * smoothstep(-2.0, -7.5, p.z);
    col += vec3(0.95, 0.97, 0.99) * ceilBand * 0.12;
  }

  float aoZ = smoothstep(0.0, 0.85, abs(p.z + 8.6));
  float aoX = smoothstep(0.0, 0.85, 4.2 - abs(p.x));
  float aoY = smoothstep(0.0, 0.70, min(p.y + 2.15, 2.55 - p.y));
  col *= mix(0.88, 1.0, (aoZ + aoX + aoY) / 3.0);
  col = mix(col, vec3(0.81, 0.86, 0.90), depthFog * 0.22);
  return col;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 ndc = uv * 2.0 - 1.0;
  ndc.x *= u_aspect;

  vec3 camPos = vec3(0.0, 0.10, 1.85);
  vec3 rayCenter = normalize(vec3(ndc.x, ndc.y, -2.05));
  float focusT = (-1.6 - camPos.z) / rayCenter.z;
  vec3 focusPoint = camPos + rayCenter * focusT;

  const int SAMPLES = 64;
  vec3 accum = vec3(0.0);
  float randAngle = hash12(gl_FragCoord.xy) * 6.2831853;
  for (int i = 0; i < SAMPLES; i++) {
    float r = sqrt((float(i) + 0.5) / float(SAMPLES)) * u_aperture;
    float theta = float(i) * 2.3999632 + randAngle;
    vec3 ro = camPos + vec3(cos(theta) * r, sin(theta) * r, 0.0);
    accum += traceStudio(ro, normalize(focusPoint - ro));
  }
  outColor = vec4(accum / float(SAMPLES), 1.0);
}`;

  const FS_BLUR = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_step;
out vec4 outColor;
void main() {
  vec3 c = texture(u_tex, v_uv).rgb * 0.2270270270;
  c += texture(u_tex, v_uv + u_step * 1.3846153846).rgb * 0.3162162162;
  c += texture(u_tex, v_uv - u_step * 1.3846153846).rgb * 0.3162162162;
  c += texture(u_tex, v_uv + u_step * 3.2307692308).rgb * 0.0702702703;
  c += texture(u_tex, v_uv - u_step * 3.2307692308).rgb * 0.0702702703;
  outColor = vec4(c, 1.0);
}`;

  const FS_FINAL = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_aspect;
out vec4 outColor;
${COMMON}
void main() {
  vec2 uv = v_uv;
  vec3 col = texture(u_tex, uv).rgb;

  // Light shapes live in "card space" fitted to cover the screen, so they keep the namecard's
  // proportions on wide desktops and tall phones alike.
  const float CARD = 1.6545;
  vec2 cover = u_aspect > CARD ? vec2(1.0, CARD / u_aspect) : vec2(u_aspect / CARD, 1.0);
  vec2 sunUV = vec2(0.5 + (uv.x - 0.5) * cover.x, 1.0 - (1.0 - uv.y) * cover.y);
  vec2 coolUV = vec2(0.5 + (uv.x - 0.5) * cover.x, uv.y * cover.y);

  vec2 sunVec = (sunUV - vec2(0.50, 1.04)) / vec2(0.46, 0.28);
  float sunGlow = exp(-dot(sunVec, sunVec) * 1.45);
  vec3 sunGold = vec3(246.0, 201.0, 95.0) / 255.0;
  col = mix(col, sunGold, clamp(sunGlow * 0.44, 0.0, 1.0));
  col += sunGold * sunGlow * 0.14;

  vec2 coolVec = (coolUV - vec2(0.50, -0.05)) / vec2(0.52, 0.25);
  float coolGlow = exp(-dot(coolVec, coolVec) * 1.55);
  col = mix(col, vec3(165.0, 199.0, 218.0) / 255.0, coolGlow * 0.40);

  vec2 vig = (uv - vec2(0.50, 0.52)) * vec2(1.18, 1.12);
  col *= mix(1.0, 0.80, smoothstep(0.32, 0.92, length(vig)));

  col += (hash12(gl_FragCoord.xy * 1.37) - 0.5) * 0.018;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
    return s;
  }
  function program(fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "link");
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(p, i).name;
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  }

  const APERTURE = 0.22; // design 20-3 ("ボケ ×2.5")
  const LOW_RES_DIVISOR = 2;
  const BLUR_ITERATIONS = 2;
  const MAX_DPR = 1.5;
  const RESIZE_DEBOUNCE_MS = 180;

  let scene = null, blur = null, finalPass = null;
  let A = null, B = null, lw = 0, lh = 0, sizeKey = "";

  function init() {
    try {
      scene = program(FS_SCENE);
      blur = program(FS_BLUR);
      finalPass = program(FS_FINAL);
    } catch (e) {
      console.warn("luhrck.com background disabled:", e);
      scene = null;
      fail();
      return false;
    }
    gl.bindVertexArray(gl.createVertexArray());
    A = B = null;
    lw = lh = 0;
    sizeKey = "";
    return true;
  }

  function makeTarget(w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo };
  }
  function freeTarget(t) {
    if (!t) return;
    gl.deleteTexture(t.tex);
    gl.deleteFramebuffer(t.fbo);
  }

  function measure() {
    const cw = Math.max(1, canvas.clientWidth);
    const ch = Math.max(1, canvas.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    return { cw, ch, W: Math.round(cw * dpr), H: Math.round(ch * dpr) };
  }

  function blurPass(src, dst, sx, sy) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform2f(blur.u.u_step, sx, sy);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Resizing the canvas and drawing happen in the same task, so the previous image stays on screen
  // (stretched by CSS) until the new one is ready: no blank flash while the window is being resized.
  function render() {
    if (!scene || gl.isContextLost()) return;
    const { cw, ch, W, H } = measure();
    sizeKey = W + "x" + H;
    const aspect = cw / ch;
    canvas.width = W;
    canvas.height = H;
    const nlw = Math.max(64, Math.round(cw / LOW_RES_DIVISOR));
    const nlh = Math.max(48, Math.round(ch / LOW_RES_DIVISOR));
    if (nlw !== lw || nlh !== lh || !A) {
      lw = nlw;
      lh = nlh;
      freeTarget(A);
      freeTarget(B);
      A = makeTarget(lw, lh);
      B = makeTarget(lw, lh);
    }

    // 1) studio + depth of field at reduced resolution
    gl.bindFramebuffer(gl.FRAMEBUFFER, A.fbo);
    gl.viewport(0, 0, lw, lh);
    gl.useProgram(scene.p);
    gl.uniform2f(scene.u.u_res, lw, lh);
    gl.uniform1f(scene.u.u_aspect, aspect);
    gl.uniform1f(scene.u.u_aperture, APERTURE);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2) smooth the aperture-sampling noise (separable Gaussian)
    gl.useProgram(blur.p);
    gl.uniform1i(blur.u.u_tex, 0);
    for (let i = 0; i < BLUR_ITERATIONS; i++) {
      blurPass(A, B, 1 / lw, 0);
      blurPass(B, A, 0, 1 / lh);
    }

    // 3) full-resolution composite
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(finalPass.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, A.tex);
    gl.uniform1i(finalPass.u.u_tex, 0);
    gl.uniform1f(finalPass.u.u_aspect, aspect);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    canvas.classList.add("is-live");
  }

  if (!init()) return;
  render();

  let timer = 0;
  new ResizeObserver(() => {
    const { W, H } = measure();
    if (W + "x" + H === sizeKey) return;
    clearTimeout(timer);
    timer = setTimeout(render, RESIZE_DEBOUNCE_MS);
  }).observe(canvas);

  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    clearTimeout(timer);
    scene = null;
    canvas.classList.remove("is-live"); // fall back to the CSS gradient until the context returns
  });
  canvas.addEventListener("webglcontextrestored", () => {
    if (init()) render();
  });
})();
