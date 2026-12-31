/* black-hole.js — hố đen TON 618 ở tâm bản đồ 🪐. Mỗi điểm ảnh lần theo MỘT tia sáng đi ngược từ mắt về phía hố đen, bẻ
   cong đúng theo nghiệm Schwarzschild của thuyết tương đối rộng: đĩa vật chất phía sau vì thế vồng lên trên và dưới bóng
   đen, sao và note đi ngang phía sau bị kéo cong quanh nó. Đơn vị trong shader: bán kính chân trời sự kiện = 1.
   Đường đi của tia nằm trong một mặt phẳng nên chỉ cần tích phân u = 1/r theo góc φ: u'' = 1,5u² - u. Ta biết trước góc
   mà tia cắt mặt đĩa, nên bước thẳng tới đó: vài chục phép cộng nhân cho mỗi điểm, không phải dò từng bước trong không gian.
   Hố đen đứng trong khoảng trống mà cluster-layout.js chừa sẵn, không note nào nằm trước hay sau nó ở góc nhìn mặc định. */
import * as THREE from 'three';
import { S } from './state.js';
import { hue } from './look.js';
import { splitAt } from './link-batch.js';
import { ROOM, LENS } from './cluster-layout.js';

const REACH = 11, ROUND = 9.4;                    // hình vẽ tới đâu, đường nối vòng tránh ở đâu (tính bằng bán kính hố đen, như ROOM và LENS)
const FRAG = `
const float LENS = ${(LENS / REACH).toFixed(4)}, PI = 3.14159265, RIN = 2.7, RFALL = 1.55, ROUT = 9.8;    // đĩa: từ RIN tới ROUT; trong RIN khí đang rơi
uniform vec3 uEye; uniform mat3 uToHole; uniform vec3 uCenter; uniform float uRs; uniform float uPx; uniform float uT; uniform float uPower;
uniform int uAA; uniform sampler2D tBack; uniform vec4 uBox; uniform mat4 projectionMatrix;
uniform vec3 uCold; uniform vec3 uWarm; uniform vec3 uHot; uniform vec3 uSky;
varying vec3 vP; varying vec2 vQ;
float h2(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y); }
float n2(vec2 x, float turn) {                    // nhiễu mượt, khép kín sau turn ô theo chiều quay
  vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  float a = mod(i.x, turn), b = mod(i.x + 1.0, turn);
  return mix(mix(h2(vec2(a, i.y)), h2(vec2(b, i.y)), f.x), mix(h2(vec2(a, i.y + 1.0)), h2(vec2(b, i.y + 1.0)), f.x), f.y);
}
float gas(float psi, float r, float seed) {       // sợi khí dài theo chiều quay; sợi mảnh hơn điểm ảnh thì bỏ cho khỏi lấm tấm
  float a = psi / (2.0 * PI);
  return 0.46 * n2(vec2(a * 4.0, r * 1.25 + seed), 4.0) + 0.28 * n2(vec2(a * 9.0, r * 3.1 + seed * 1.7), 9.0)
    + 0.17 * mix(0.5, n2(vec2(a * 19.0, r * 7.3 + seed * 2.3), 19.0), smoothstep(0.3, 0.08, uPx))
    + 0.09 * mix(0.5, n2(vec2(a * 41.0, r * 17.0 + seed * 3.1), 41.0), smoothstep(0.16, 0.03, uPx));
}
/* Màu và độ đục của đĩa ở bán kính r. lam = mô men động lượng của tia sáng quanh trục đĩa: bên đang lao về phía mắt thì
   sáng và trắng hơn, bên đang lùi ra xa thì tối và đỏ đi. */
vec4 disk(vec3 p, float r, float lam) {
  float om = sqrt(0.5 / (r * r * r)), g = sqrt(1.0 - 1.5 / r) / (1.0 - om * lam), psi = atan(p.z, p.x), turn = om * 3.4 * 26.0;
  // Vòng trong quay nhanh hơn vòng ngoài nên hoa văn bị kéo dài mãi: cho hai lớp thay phiên nhau, lớp nào làm lại thì đang tắt
  float k1 = fract(uT / 26.0), k2 = fract(uT / 26.0 + 0.5);
  float v = mix(gas(psi - turn * (k1 - 0.5), r, 3.0), gas(psi - turn * (k2 - 0.5), r, 47.0), abs(2.0 * k1 - 1.0));
  float rim = smoothstep(RFALL, RIN + 0.5, r) * smoothstep(ROUT, ROUT * 0.45, r), d = smoothstep(0.3, 0.74, v); d *= d * 1.25;
  float heat = pow(RIN / r, 0.62) * g;
  vec3 c = mix(mix(uCold, uWarm, smoothstep(0.42, 0.8, heat)), uHot, smoothstep(0.78, 1.25, heat));
  return vec4(c * rim * pow(RIN / max(r, RIN), 1.15) * pow(g, 1.9) * (0.2 + 1.55 * d), clamp(rim * (0.35 + 0.8 * d), 0.0, 0.97));
}
float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec3 stars(vec3 d) {                              // sao xa nhìn qua thấu kính: ngay sau hố đen thì bị kéo thành cung
  vec3 c = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    vec3 q = d * (k == 0 ? 34.0 : 71.0), i = floor(q); float r = h3(i + float(k) * 17.0);
    if (r < 0.93) continue;
    float m = smoothstep(0.2, 0.02, length(q - i - vec3(h3(i + 3.1), h3(i + 5.7), h3(i + 9.2)) * 0.6 - 0.2));
    c += m * m * mix(vec3(1.0, 0.8, 0.6), vec3(0.75, 0.86, 1.0), h3(i + 1.3)) * (r - 0.93) * 14.0;
  }
  return c;
}
vec3 trace(vec3 P, float keep) {
  vec3 D = uToHole * normalize(P);
  float far = length(uEye); vec3 er = uEye / far;
  float along = dot(D, er); vec3 et = D - along * er; float s = max(length(et), 1e-5); et /= s;
  float u = 1.0 / far, dim = sqrt(max(1.0 - u, 1e-3)), w = -u * along / s * dim, b = far * s / dim, lam = b * cross(er, et).y;
  float phi = 0.0, next = atan(-er.y, et.y); if (next <= 0.0) next += PI;       // góc tia gặp mặt đĩa (y = 0) lần đầu
  vec3 col = vec3(0.0); float seen = 1.0, front = 1.0; int end = 0;             // end: 1 = thoát ra ngoài, 2 = rơi vào hố đen
  for (int k = 0; k < 3; k++) {
    float h = (next - phi) / 22.0;
    for (int i = 0; i < 22; i++) {
      float m = w + 0.5 * h * (1.5 * u * u - u), v = u + h * m;
      if (v < 0.0) { phi += h * u / (u - v); end = 1; break; }
      if (v > 1.0) { end = 2; break; }
      w = m + 0.5 * h * (1.5 * v * v - v); u = v; phi += h;
    }
    if (end > 0) break;
    float r = 1.0 / u;
    if (r > RFALL && r < ROUT) {
      vec4 d = disk(r * (cos(next) * er + sin(next) * et), r, lam);
      col += seen * d.rgb; seen *= 1.0 - d.a;
    }
    if (k == 0) front = seen;
    phi = next; next += PI;
  }
  if (end == 0) end = u > 0.6 ? 2 : 1;
  // Vành photon: ánh sáng chạy vài vòng quanh hố đen rồi mới tới mắt. Mảnh hơn điểm ảnh nên vẽ bằng công thức cho khỏi răng cưa
  float thin = max(0.022, uPx * 0.7), e = (b - 2.605) / thin;
  col = col * uPower + front * uHot * exp(-e * e) * min(1.0, 0.06 / thin) * (0.5 + 0.17 * lam) * min(1.0, uPower * 3.0);
  if (end == 1) {
    vec3 out3 = cos(phi) * er + sin(phi) * et, side = sin(phi) * er - cos(phi) * et;
    vec3 q = uCenter + (side * b + out3 * 34.0) * uToHole * uRs;                // chỗ tia tới khi đã ra xa sau lưng hố đen (toạ độ camera)
    vec4 c = projectionMatrix * vec4(q, 1.0);
    vec2 there = q.z < -1.0 ? (c.xy / c.w * 0.5 + 0.5) * uBox.zw : vec2(-1e4);
    vec2 at = (mix(there, gl_FragCoord.xy, keep) - uBox.xy) / vec2(textureSize(tBack, 0));
    vec3 back = all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0))) ? textureLod(tBack, at, 0.0).rgb : uSky;
    col += seen * (back + stars(out3 * uToHole) * (1.0 - keep) * 0.5);
  }
  return col;
}
void main() {
  float q = length(vQ); if (q > 1.0) discard;
  float keep = smoothstep(LENS * 0.55, LENS, q), cell = uPx * uRs;              // ra tới rìa thì trả dần về hình gốc, không lộ đường viền
  // Sát vành photon, cả cái đĩa bị ép vào một dải mảnh hơn điểm ảnh: riêng dải đó lấy nhiều mẫu, không thì lấm tấm chấm cam
  float far = length(uEye), b = length(cross(uToHole * normalize(vP), uEye)) / sqrt(max(1.0 - 1.0 / far, 1e-3));
  int n = abs(b - 2.72) < 0.24 ? (uPx > 0.012 ? 16 : 6) : uAA;
  vec3 c = vec3(0.0);
  for (int i = 0; i < n; i++) c += trace(vP + vec3(n == 1 ? vec2(0.0) : (fract(vec2(0.7549, 0.5698) * float(i) + 0.5) - 0.5) * cell, 0.0), keep);
  gl_FragColor = vec4(c / float(n), 1.0);
}`;
const VERT = `
uniform vec3 uCenter; uniform float uSize; varying vec3 vP; varying vec2 vQ;
void main() { vQ = position.xy; vP = uCenter + vec3(position.xy * uSize, 0.0); gl_Position = projectionMatrix * vec4(vP, 1.0); }`;

export const radius = () => (S.islands ? S.islands.core / ROOM : 0);
export const glow = { power: 1 };                 // 0..1: màn mở đầu cho đĩa bùng sáng dần
export const dark = new THREE.Vector4();          // bóng đen trên màn hình cho finish.js: (tâm x, y, bán kính theo chiều cao, tỉ lệ khung); z = 0 là không có
export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let hole = null, block = null;
const U = {
  uEye: { value: new THREE.Vector3() }, uToHole: { value: new THREE.Matrix3() }, uCenter: { value: new THREE.Vector3() }, uRs: { value: 1 },
  uPx: { value: 1 }, uSize: { value: 1 }, uT: { value: 0 }, uPower: { value: 1 }, uAA: { value: 4 }, tBack: { value: null }, uBox: { value: new THREE.Vector4() },
};
export function buildBlackHole() {
  const tint = css => ({ value: new THREE.Color(css) });
  Object.assign(U, { uCold: tint(hue('disk-cold')), uWarm: tint(hue('disk-warm')), uHot: tint(hue('disk-hot')), uSky: tint(hue('sky')) });
  hole = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: U, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.NoBlending }));
  hole.frustumCulled = hole.visible = false; hole.onBeforeRender = grab;
  // Bóng đen chắn đường nối và nhãn nằm phía sau nó: chỉ ghi chiều sâu, không tô màu
  block = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true }));
  block.renderOrder = 1;
  S.Graph.scene().add(hole, block, buildFlow());
  // Gửi shader đi dịch ngay lúc app còn đang nạp phần khác; để tới khung đầu mới dịch thì đen màn hình thêm nửa giây.
  // Phải đặt đích vẽ kiểu số thực như khâu hậu kỳ, không thì dịch ra một bản khác và tới lúc vẽ lại phải dịch lần nữa.
  const r = S.Graph.renderer(), rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  r.setRenderTarget(rt); r.compile(hole, S.Graph.camera(), S.Graph.scene()); r.setRenderTarget(null); rt.dispose();
}

/* Chụp lại phần hình đã vẽ phía sau (trời, sao, note ở xa hơn) để bẻ cong. Chỉ chụp vùng quanh hố đen; cỡ ảnh làm tròn
   lên bội 256 điểm để lúc phóng to thu nhỏ không phải tạo ảnh mới từng khung. */
let tex = null;
const spot = new THREE.Vector3(), corner = new THREE.Vector2();       // tâm hố đen trên màn hình (-1..1) · góc dưới trái của vùng chụp
function grab(renderer) {
  const { width: W, height: H } = renderer.domElement, rt = renderer.getRenderTarget();
  const size = Math.ceil(40 / U.uPx.value / 256) * 256, w = Math.min(W, size), h = Math.min(H, size);
  const type = rt ? rt.texture.type : THREE.UnsignedByteType;         // vài khung đầu khâu hậu kỳ chưa nạp xong, app vẽ thẳng ra màn hình
  if (!tex || tex.image.width !== w || tex.image.height !== h || tex.type !== type) {
    if (tex) tex.dispose();
    tex = new THREE.FramebufferTexture(w, h);
    tex.type = type; tex.minFilter = tex.magFilter = THREE.LinearFilter;
  }
  const low = (c, full, part) => Math.round(Math.min(full - part, Math.max(0, (c / 2 + 0.5) * full - part / 2)));
  renderer.copyFramebufferToTexture(tex, corner.set(low(spot.x, W, w), low(spot.y, H, h)));
  U.tBack.value = tex; U.uBox.value.set(corner.x, corner.y, W, H);
}

/* ---------- mỗi khung hình (fxLoop gọi) ---------- */
const q = new THREE.Quaternion(), axis = new THREE.Vector3(), eye = new THREE.Vector3(), turnH = new THREE.Matrix4(), turnC = new THREE.Matrix4();
const seen = new THREE.Vector4();                 // hố đen nhìn từ camera: (x, y) chia chiều sâu, chiều sâu, bán kính vùng bẻ cong; w = 0 là không có
let dim = 1;
export function updateBlackHole(now) {
  if (!hole) return;
  const on = !!S.islands && S.holeOn && S.islands.core > 0, rs = radius(), ctl = S.Graph.controls();
  // Lăn chuột vào thì dừng ở ngoài đĩa, không chui qua chân trời sự kiện
  ctl.minDistance = on && ctl.target.lengthSq() < 1 ? rs * 6 : 0;
  if (!on) { hole.visible = block.visible = flow.visible = false; seen.w = dark.z = 0; splitAt(null, 0); return; }

  const cam = S.Graph.camera(), H = S.Graph.renderer().domElement.height, t = Math.tan(cam.fov * Math.PI / 360);
  cam.updateMatrixWorld();
  const c = U.uCenter.value.set(0, 0, 0).applyMatrix4(cam.matrixWorldInverse), z = -c.z;
  eye.copy(cam.position);
  /* Đĩa nằm trong mặt phẳng bản đồ thì nhìn chếch 40° chỉ thấy một cái bánh vòng. Nghiêng thêm về phía sau, để ở góc nhìn
     mặc định mắt chỉ cao hơn mặt đĩa ~15°: đúng góc mà đĩa vồng qua đầu bóng đen. Nhìn thẳng từ trên hoặc nằm ngang thì
     độ nghiêng thêm về 0, nên xoay góc nào hình cũng chuyển mượt. */
  const far = eye.length(), e = Math.asin(eye.y / far), a = Math.abs(e) / (Math.PI / 2);
  const tilt = e - Math.sign(e) * (Math.PI / 2) * (0.22 * a + 0.78 * a ** 3);
  if (axis.set(eye.z, 0, -eye.x).lengthSq() < 1e-6) axis.set(1, 0, 0);
  q.setFromAxisAngle(axis.normalize(), tilt);
  U.uToHole.value.setFromMatrix4(turnH.makeRotationFromQuaternion(q).multiply(turnC.extractRotation(cam.matrixWorld)));
  U.uEye.value.copy(eye).applyQuaternion(q).divideScalar(rs);
  U.uRs.value = rs; U.uPx.value = Math.max(z, 1) * 2 * t / H / rs; U.uT.value = still ? 0 : now / 1000 % 26000;
  const R = REACH * rs, wide = R / Math.sqrt(1 - Math.min(0.92, R / far) ** 2), px = 2 * REACH / U.uPx.value;
  U.uSize.value = wide; U.uAA.value = px < 560 ? 4 : px < 900 ? 2 : 1;            // hình càng to càng ít răng cưa, và càng tốn: bớt số lần lấy mẫu
  spot.copy(c).applyMatrix4(cam.projectionMatrix);
  const room = 1 + wide / (Math.max(z, 1) * t);
  hole.visible = z > 0 && Math.abs(spot.y) < room && Math.abs(spot.x) < room;     // khuất khỏi khung thì khỏi vẽ, khỏi chụp
  block.visible = hole.visible; block.scale.setScalar(rs * 2.5);
  splitAt(-z, rs * ROUND);
  if (z > 0) seen.set(c.x / z, c.y / z, z, LENS * rs / z); else seen.w = 0;
  dark.set(spot.x / 2 + 0.5, spot.y / 2 + 0.5, hole.visible ? 2.6 * rs / z / t / 2 : 0, cam.aspect);
  updateFlow(now / 1000, rs, H, tilt);
  dim += ((S.selectedGroup ? 0.35 : 1) - dim) * 0.1;                              // đang soi riêng một nhóm màu thì hố đen lùi làm nền
  U.uPower.value = glow.power * dim * (0.62 + S.neon * 1.2) * (1 + 0.55 * flare);
}
/* Chữ không bị bẻ cong được: nhãn của note nằm khuất sau hố đen thì giấu đi. (x, y) = toạ độ camera chia chiều sâu. */
export const behindHole = (depth, x, y) => seen.w > 0 && depth > seen.z && Math.hypot(x - seen.x, y - seen.y) < seen.w;
export function onHole(x, y) {                    // điểm (px) trên màn hình có nằm trên hố đen không
  if (!seen.w) return false;
  const px = innerHeight / 2 / Math.tan(S.Graph.camera().fov * Math.PI / 360) / seen.z;
  return Math.hypot(x - (spot.x + 1) / 2 * innerWidth, y - (1 - spot.y) / 2 * innerHeight) < radius() * 4 * px;
}

/* ---------- agent đọc xong một note thì một dòng sáng từ note đó xoắn vào hố đen, đĩa loé lên ----------
   Đường xoắn tính trong shader theo tuổi của dòng nên mỗi khung CPU không phải làm gì. Tối đa 8 dòng cùng lúc. */
const FLOWS = 8, DROPS = 56, FALL = 2.6;          // số dòng, số hạt mỗi dòng, giây từ note tới hố đen
const F = { uFrom: { value: Array.from({ length: FLOWS }, () => new THREE.Vector4(0, 0, 0, -99)) }, uTint: { value: Array.from({ length: FLOWS }, () => new THREE.Vector3()) },
  uAxis: { value: new THREE.Vector4() }, uNow: { value: 0 }, uRim: { value: 1 }, uTall: { value: 1 } };
/* Đĩa của hố đen nghiêng so với mặt bản đồ, nên vật rơi vào phải chuyển dần từ mặt bản đồ (share = 0) sang mặt đĩa (1). Dòng bụi
   ở pull.js cũng dùng. uAxis = (trục, góc nghiêng), uRim = bán kính hố đen; cả hai đặt lại mỗi khung. */
export const disc = { uAxis: F.uAxis, uRim: F.uRim };
export const ONTO = `
  uniform vec4 uAxis;
  vec3 onto(vec3 p, float share) {
    float w = -uAxis.w * share, c = cos(w);
    return p * c + cross(uAxis.xyz, p) * sin(w) + uAxis.xyz * dot(uAxis.xyz, p) * (1.0 - c);
  }`;
let flow = null, slot = 0, flare = 0, lastAt = 0;
function buildFlow() {
  const at = [];
  for (let i = 0; i < FLOWS; i++) for (let k = 0; k < DROPS; k++) at.push(i, k / DROPS, Math.random());     // (dòng, chỗ trong dòng, ngẫu nhiên)
  flow = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)), new THREE.ShaderMaterial({
    uniforms: F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: ONTO + `uniform vec4 uFrom[${FLOWS}]; uniform vec3 uTint[${FLOWS}]; uniform float uNow; uniform float uRim; uniform float uTall; varying vec4 vC;
      void main() {
        vec4 s = uFrom[int(position.x)]; float k = (uNow - s.w) / ${FALL.toFixed(1)} * 1.3 - position.y * 0.3;
        if (k <= 0.0 || k >= 1.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); gl_PointSize = 0.0; vC = vec4(0.0); return; }
        float r0 = length(s.xz), r = mix(r0, uRim * 2.6, pow(k, 1.6)) + (position.z - 0.5) * uRim * 0.7 * (1.0 - k);
        float a = atan(s.z, s.x) + 1.35 * log(r0 / r);                                  // càng vào gần càng quay nhanh, như nước xoáy
        vec3 p = onto(vec3(cos(a) * r, s.y * (1.0 - k), sin(a) * r), smoothstep(uRim * 13.0, uRim * 5.0, r));
        vec4 v = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v;
        gl_PointSize = clamp((4.5 + 4.0 * position.z) * projectionMatrix[1][1] * uTall * 0.5 / -v.z, 4.0, 22.0) * (1.0 - 0.45 * position.y);
        vC = vec4(mix(uTint[int(position.x)], vec3(1.0, 0.86, 0.66), k * 0.7) * 1.7, smoothstep(0.0, 0.12, k) * smoothstep(1.0, 0.86, k) * (1.0 - 0.8 * position.y));
      }`,
    fragmentShader: 'varying vec4 vC; void main() { gl_FragColor = vec4(vC.rgb, vC.a * smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5))); }' }));
  flow.frustumCulled = false; flow.renderOrder = 12; flow.visible = false;
  return flow;
}
const drip = new THREE.Color();
export function feed(node, color) {
  const now = performance.now() / 1000;
  if (!hole || !seen.w || node.x === undefined || now - lastAt < 0.25) return;           // agent dồn dập thì gộp bớt, không thành đám sương
  lastAt = now; drip.set(color);
  F.uFrom.value[slot].set(node.x, node.y, node.z, now); F.uTint.value[slot].set(drip.r, drip.g, drip.b);
  slot = (slot + 1) % FLOWS;
}
function updateFlow(s, rs, H, tilt) {
  const live = F.uFrom.value.filter(f => s - f.w < FALL * 1.1);
  flow.visible = live.length > 0;
  F.uNow.value = s; F.uRim.value = rs; F.uTall.value = H; F.uAxis.value.set(axis.x, axis.y, axis.z, tilt);
  flare += ((live.some(f => s - f.w > FALL * 0.72) ? 1 : 0) - flare) * 0.06;             // vật chất vừa rơi tới nơi thì đĩa loé lên rồi dịu dần
}
