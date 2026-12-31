/* pull.js — 🪐: lực hút của hố đen. Quỹ đạo bị kéo nhọn là do cluster-layout.js tính; ở đây lo công tắc và dòng bụi. Bụi rỉ ra ở
   mũi nhọn của vành ngoài cùng rồi xoắn vào hố đen, càng gần càng nhanh và càng dài, như hố đen thật rút khí của một ngôi sao.
   Dòng bụi chỉ là nền: mờ, và bay ngang một hệ khác thì mờ hẳn đi để không lấp lánh đè lên note của hệ đó. Đường rơi không
   đổi theo thời gian nên mỗi hạt chỉ gửi lên card một lần; mỗi khung chỉ gửi lại màu và độ sáng của từng hệ. */
import * as THREE from 'three';
import { S } from './state.js';
import { batch, SPLIT, CUT } from './link-batch.js';
import { stretch, unbend, outline, rimOf } from './cluster-layout.js';
import { ONTO, disc, still } from './black-hole.js';
import { hue } from './look.js';

export const pull = { force: 1 };       // 0..1: gạt công tắc thì quỹ đạo tròn lại hay nhọn ra trong TURN giây, đầu và cuối êm
const TURN = 1.4;
let way = 1;
export function stepPull(dt) {          // → true khi hình quỹ đạo đang đổi: hệ đang dừng cũng phải xếp lại note
  const to = Math.min(1, Math.max(0, way + (S.pullOn ? dt : -dt) / TURN));
  if (to === way) return false;
  way = to; pull.force = way * way * (3 - 2 * way);
  return true;
}

const LEAK = 0.62;                      // bụi rỉ ra trên cung rộng bao nhiêu (radian) quanh mũi nhọn
const MOST = 14000;                     // vault rất lớn thì mọi dòng thưa đi đều nhau để tổng số hạt không quá mức này
const CELLS = 256;                      // bản đồ nhìn từ trên xuống, chia ô: ô nào thuộc hệ nào
const VERT = ONTO + `
  uniform vec2 uView; uniform float uT; uniform float uRim; uniform float uHalf; uniform vec3 uEmber; uniform sampler2D uTint; uniform sampler2D uMask;
  attribute vec4 aFrom; attribute vec4 aOwn; attribute float aTime;             // (x, z lúc rời vành, lệch pha, hệ thứ mấy) · (lệch ngang, độ sáng, cỡ, độ cao) · số giây rơi
  varying vec3 vColor; varying float vA; varying vec2 vQ; varying float vZ;
  float slim() { return min(1.0, uRim / 26.0); }                                // vault nhỏ thì hố đen nhỏ: dòng bụi thon theo, không thì hạt lem thành cục trên nền đen
  vec3 at(float k) {                                                            // k = 0 ở mũi nhọn, 1 ở trong đĩa
    float r0 = length(aFrom.xy), r = mix(r0, uRim * 3.4, pow(k, 1.9)) + aOwn.x * slim() * (1.0 - k) * smoothstep(0.0, 0.15, k), a = atan(aFrom.y, aFrom.x) + log(r0 / r);
    return onto(vec3(cos(a) * r, aOwn.w * slim() * (1.0 - k), sin(a) * r), smoothstep(uRim * 10.0, uRim * 4.5, r));
  }
  void main() {
    vec4 tint = texelFetch(uTint, ivec2(0, int(aFrom.w + 0.5)), 0);
    float k = fract(uT / aTime + aFrom.z);
    vec3 here = at(k);
    vec4 a = viewMatrix * vec4(here, 1.0), b = viewMatrix * vec4(at(min(1.0, k + 0.007 + 0.022 * k * k)), 1.0);       // hạt là một vệt nối hai chỗ kề nhau trên đường rơi
    vec4 m = floor(texelFetch(uMask, ivec2(clamp((here.xz / uHalf * 0.5 + 0.5) * ${CELLS}.0, 0.0, ${CELLS - 1}.0)), 0) * 255.0 + 0.5);
    float veil = abs(m.r + 256.0 * m.g - aFrom.w) < 0.5 ? 0.0 : m.b / 255.0;    // đang bay ngang hệ khác tới đâu
    vA = tint.a * aOwn.y * smoothstep(0.0, 0.06, k) * smoothstep(1.0, 0.82, k) * mix(1.0, 0.4, smoothstep(0.3, 0.9, k)) * (1.0 - 0.8 * veil) * mix(0.5, 1.0, smoothstep(250.0, 900.0, -a.z));      // lại gần để đọc thì dòng bụi lùi thêm
    vQ = position.xy; vZ = a.z; vColor = mix(tint.rgb, uEmber, smoothstep(0.35, 0.95, k) * 0.75);
    if (vA < 0.004 || a.z > -2.0 || b.z > -2.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    vec4 A = projectionMatrix * a, B = projectionMatrix * b;
    vec2 d = (B.xy / B.w - A.xy / A.w) * uView * 0.5; float len = length(d); d = len > 0.01 ? d / len : vec2(1.0, 0.0);
    float r = clamp(aOwn.z * mix(1.0, slim(), k) * projectionMatrix[1][1] * uView.y * 0.5 / A.w, 0.6, 1.5);
    vec4 p = mix(A, B, position.x * 0.5 + 0.5);
    p.xy += (d * position.x + vec2(-d.y, d.x) * position.y) * r / (uView * 0.5) * p.w;
    gl_Position = p;
  }`;
const FRAG = SPLIT + `
  uniform float uReveal; varying vec3 vColor; varying float vA; varying vec2 vQ;
  void main() {
    ${CUT}
    gl_FragColor = vec4(vColor, uReveal * vA * smoothstep(1.0, 0.1, abs(vQ.y)) * smoothstep(1.0, 0.5, abs(vQ.x)));
    #include <colorspace_fragment>
  }`;

let fall = null, tint = null, mask = null, shown = '';           // lệnh vẽ, kèm danh sách hệ · màu + độ sáng từng hệ · ô nào thuộc hệ nào · hệ nào đang hiện lúc chia ô
const own = { uT: { value: 0 }, uHalf: { value: 1 }, uEmber: { value: new THREE.Color() }, uTint: { get value() { return tint; } }, uMask: { get value() { return mask; } }, uAxis: disc.uAxis, uRim: disc.uRim };
const C = new THREE.Color();
export function fallRefresh() {
  if (!fall) {
    const quad = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)).setIndex([0, 1, 2, 0, 2, 3]);
    fall = batch(quad, VERT, FRAG, { aFrom: 4, aOwn: 4, aTime: 1 }, 9, THREE.AdditiveBlending);
    fall.mesh.traverse(m => Object.assign(m.material.uniforms, own));
    own.uEmber.value.set(hue('disk-warm')); pull.force = way = S.pullOn ? 1 : 0;
    S.Graph.scene().add(fall.mesh);
  }
  const list = fall.list = S.islands.core ? S.islands.islands.flatMap(I => I.flowers.filter(f => f.rings.length).map(f => ({ I, f }))) : [];
  const want = f => 90 + f.r * 2.4, thin = Math.min(1, MOST / list.reduce((s, { f }) => s + want(f), 1)), many = f => Math.round(want(f) * thin);
  const total = fall.total = list.reduce((s, { f }) => s + many(f), 0);
  fall.reserve(total);
  if (tint) { tint.dispose(); mask.dispose(); }
  tint = new THREE.DataTexture(new Float32Array(Math.max(1, list.length) * 4), 1, Math.max(1, list.length), THREE.RGBAFormat, THREE.FloatType);
  mask = new THREE.DataTexture(new Uint8Array(CELLS * CELLS * 4), CELLS, CELLS, THREE.RGBAFormat, THREE.UnsignedByteType);
  shown = '';
  own.uHalf.value = list.reduce((m, { f }) => Math.max(m, Math.hypot(f.x, f.z) + f.r * 2), 1);
  const from = fall.attr('aFrom'), more = fall.attr('aOwn'), time = fall.attr('aTime');
  let s = 11, i = 0; const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  list.forEach(({ I, f }, row) => {
    const q = f.rings[f.rings.length - 1].q, R = Math.hypot(f.x, f.z);
    for (let k = many(f); k--; i++) {
      const b = ((rnd() + rnd() + rnd()) / 1.5 - 1) * LEAK + 0.12, [x, z] = stretch(f, q * Math.cos(b), q * Math.sin(b));    // dày ở mũi nhọn, thưa dần sang hai bên
      from.setXYZW(i, x, z, rnd(), row); time.setX(i, 9 + R / 90 + rnd() * 3);
      more.setXYZW(i, (rnd() + rnd() - 1) * 13, 0.07 + 0.2 * rnd(), 0.4 + 0.5 * rnd(), (rnd() - 0.5) * 5);
    }
    C.set(I.color); tint.image.data.set([C.r, C.g, C.b, 0], row * 4);
  });
  from.needsUpdate = more.needsUpdate = time.needsUpdate = true;
}
/* Chia bản đồ thành ô và ghi ô nào nằm trong hệ nào (kể cả phần mũi nhọn), nhạt dần ở mép. Hệ bị lọc mất thì không tính. */
function zone() {
  const d = mask.image.data, half = own.uHalf.value, cell = 2 * half / CELLS, spot = v => Math.min(CELLS - 1, Math.max(0, Math.floor((v + half) / cell)));
  d.fill(0);
  fall.list.forEach(({ f }, row) => {
    if (f.lit === 0) return;
    const rim = rimOf(f), edge = outline(f, rim * 1.2), xs = edge.map(p => p[0]), zs = edge.map(p => p[1]);
    for (let j = spot(Math.min(...zs)); j <= spot(Math.max(...zs)); j++) for (let i = spot(Math.min(...xs)); i <= spot(Math.max(...xs)); i++) {
      const k = (j * CELLS + i) * 4, in_ = Math.min(1, Math.max(0, (1.2 - unbend(f, (i + 0.5) * cell - half, (j + 0.5) * cell - half) / rim) / 0.3)) * 255;
      if (in_ > d[k + 2]) { d[k] = row & 255; d[k + 1] = row >> 8; d[k + 2] = in_; }
    }
  });
  mask.needsUpdate = true;
}
export function paintFall(now) {        // f.lit do islands.js đặt: hệ bị lọc thì dòng bụi mờ hoặc mất theo; f.near do orbits.js đặt
  const calm = (S.heatMode ? 0.35 : 1) * pull.force;
  fall.show(calm > 0 ? fall.total : 0);
  if (!calm || !fall.total) return;
  own.uT.value = still ? 0 : now / 1000 % 26000;
  const seen = fall.list.map(({ f }) => f.lit === 0 ? 0 : 1).join('');
  if (seen !== shown) { shown = seen; zone(); }
  fall.list.forEach(({ f }, row) => { tint.image.data[row * 4 + 3] = calm * (f.lit === undefined ? 1 : f.lit) * (1 + 0.35 * f.near); });
  tint.needsUpdate = true;
}
export const fallOff = () => { if (fall) fall.show(0); };
