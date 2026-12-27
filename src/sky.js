/* sky.js — bầu trời: màn tinh vân rất tối, sao xa nhấp nháy chậm, bụi gần trôi giữa các đảo cho có chiều sâu.
   Trời là một mặt cầu chứ KHÔNG dùng backgroundColor(): màu xoá khung ghi thẳng vào bộ đệm tuyến tính rồi bị mã hoá
   sRGB lần nữa, #020208 lên màn hình thành (22,22,50), nên nền app từng sáng nhầm nhiều tháng. */
import * as THREE from 'three';
import { S } from './state.js';
import { hue } from './look.js';

const time = { value: 0 }, height = { value: 1 };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const color = name => ({ value: new THREE.Color(hue(name)) });
/* Vật ở "vô cực": chỉ xoay theo camera, không dịch theo. */
const FAR = 'projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)';

/* Tinh vân tính MỘT lần thành ảnh nhỏ (nhiễu 3 chiều trên mặt cầu nên không có đường nối), mỗi khung chỉ đọc ảnh. */
function nebula(w, h) {
  const P = new Uint8Array(512); let s = 618;
  for (let i = 0; i < 256; i++) P[i] = P[i + 256] = (s = (s * 16807) % 2147483647) / 2147483647 * 256;
  const ease = t => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
  const noise = (x, y, z) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), u = ease(x - X), v = ease(y - Y), k = ease(z - Z);
    const at = (i, j, l) => P[(P[(P[(X + i) & 255] + Y + j) & 255] + Z + l) & 255] / 255;
    return mix(mix(mix(at(0,0,0), at(1,0,0), u), mix(at(0,1,0), at(1,1,0), u), v),
               mix(mix(at(0,0,1), at(1,0,1), u), mix(at(0,1,1), at(1,1,1), u), v), k);
  };
  const out = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const a = i / w * Math.PI * 2, b = (j + 0.5) / h * Math.PI, k = (j * w + i) * 4;
    const x = Math.sin(b) * Math.cos(a), y = Math.cos(b), z = Math.sin(b) * Math.sin(a);
    for (let c = 0; c < 3; c++) {
      let v = 0, amp = 0.55, q = 1.7;
      for (let o = 0; o < 4; o++) { v += amp * noise(x * q + 9 + c * 21, y * q + 5 + c * 7, z * q + 3); amp *= 0.5; q *= 2.1; }
      out[k + c] = 255 * Math.min(1, Math.max(0, (v - 0.42) * 2.6)) ** 1.5;
    }
    out[k + 3] = 255;
  }
  const t = new THREE.DataTexture(out, w, h);
  t.wrapS = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
function points(n, attrs, material, order) {
  const g = new THREE.BufferGeometry();
  for (const [name, size, fill] of attrs) {
    const a = new Float32Array(n * size);
    for (let i = 0; i < n; i++) a.set(fill(i), i * size);
    g.setAttribute(name, new THREE.BufferAttribute(a, size));
  }
  const p = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...material }));
  p.renderOrder = order; p.frustumCulled = false;
  return p;
}

export function buildSky() {
  const scene = S.Graph.scene(), R = Math.random, TAU = Math.PI * 2;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false, depthWrite: false,
    uniforms: { tNeb: { value: nebula(384, 192) }, uBase: color('sky'), uA: color('nebula-1'), uB: color('nebula-2'), uC: color('nebula-3') },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = ${FAR}; }`,
    fragmentShader: `uniform sampler2D tNeb; uniform vec3 uBase; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; varying vec2 vUv;
      void main() { vec3 n = texture2D(tNeb, vUv).rgb;
        gl_FragColor = vec4(uBase + (uA * n.r + uB * n.g + uC * n.b) * 0.085, 1.0); }` }));
  dome.renderOrder = -100; dome.frustumCulled = false;

  const tilt = new THREE.Euler(0.95, 0, 0.35);
  const stars = points(1500, [
    ['position', 3, i => {
      const th = R() * TAU, belt = i % 5 < 2;                             // 2/5 số sao dồn về một dải, như Ngân Hà
      const y = belt ? (R() - 0.5) * R() * 0.55 : R() * 2 - 1, r = Math.sqrt(1 - y * y);
      const p = new THREE.Vector3(r * Math.cos(th), y, r * Math.sin(th));
      return (belt ? p.applyEuler(tilt) : p).multiplyScalar(300).toArray();
    }],
    ['aLook', 4, () => { const m = R() ** 7; return [1.1 + m * 2.3, 0.16 + m * 0.84, R() * TAU, R()]; }],   // đa số chỉ là chấm mờ
  ], {
    depthTest: false, uniforms: { uT: time, uDpr: { value: S.Graph.renderer().getPixelRatio() } },
    vertexShader: `attribute vec4 aLook; uniform float uT; uniform float uDpr; varying vec4 vC;
      void main() { gl_Position = ${FAR}; gl_PointSize = aLook.x * uDpr;
        vC = vec4(mix(vec3(1.0, 0.86, 0.72), vec3(0.74, 0.86, 1.0), aLook.w), aLook.y * (0.78 + 0.22 * sin(uT * (0.4 + aLook.w) + aLook.z))); }`,
    fragmentShader: `varying vec4 vC; void main() { gl_FragColor = vec4(vC.rgb, vC.a * smoothstep(0.5, 0.12, length(gl_PointCoord - 0.5))); }`,
  }, -90);

  const dust = points(240, [
    ['position', 3, () => { const a = R() * TAU, q = Math.sqrt(R()) * 720; return [q * Math.cos(a), R() * 300 - 90, q * Math.sin(a)]; }],
    ['aLook', 2, () => [0.8 + R() * 1.6, R() * TAU]],
  ], {
    uniforms: { uT: time, uH: height, uCol: color('dust') },
    vertexShader: `attribute vec2 aLook; uniform float uT; uniform float uH; varying float vA;
      void main() { vec3 p = position + vec3(sin(uT * 0.05 + aLook.y) * 26.0, sin(uT * 0.08 + aLook.y * 2.0) * 14.0, cos(uT * 0.04 + aLook.y) * 26.0);
        vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        float s = aLook.x * projectionMatrix[1][1] * uH * 0.5 / -mv.z;
        gl_PointSize = clamp(s, 1.4, 9.0); vA = 0.34 * min(1.0, s / 1.4) * (0.6 + 0.4 * sin(uT * 0.5 + aLook.y * 3.0)); }`,
    fragmentShader: `uniform vec3 uCol; varying float vA; void main() { gl_FragColor = vec4(uCol, vA * smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5))); }`,
  }, 5);
  scene.add(dome, stars, dust);
}
export function updateSky(now) {
  if (!still) time.value = now / 1000;
  height.value = S.Graph.renderer().domElement.height;
}
