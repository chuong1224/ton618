/* dust.js — 🪐: mỗi quỹ đạo là một vành bụi, như vành sao Thổ. Nhìn vành là biết note nào chung một hệ và bay theo đường nào,
   mà không có nét vẽ nào. Vành ngoài cùng dày và sáng hơn để làm ranh giới của hệ. Bụi bay cùng tốc độ với note và chừa một
   khe quanh từng note: note mới là chính, hạt không lấp lánh đè lên nó. Khe đó cũng có thật, vệ tinh của sao Thổ dọn ra.
   Mọi hạt một lệnh vẽ. Hạt nào cũng đứng yên trong bộ nhớ card; mỗi khung chỉ gửi lại một bảng nhỏ, mỗi quỹ đạo bốn ô. */
import * as THREE from 'three';
import { S } from './state.js';
import { batch, SPLIT, CUT } from './link-batch.js';
import { noteRadius, BEND } from './cluster-layout.js';
import { pull } from './pull.js';

const TAU = 2 * Math.PI;
const RIM = { dense: 10, wide: 2.6, light: 0.34 }, INNER = { dense: 5, wide: 1.8, light: 0.2 };   // số hạt mỗi đơn vị bán kính · nửa bề rộng vành · độ sáng
const MOST = 40000;                     // vault rất lớn thì mọi vành thưa đi đều nhau để tổng số hạt không quá mức này
const DRIFT = 0.06;                     // hạt nhanh hay chậm hơn note tới 6% nên vành không cứng như cái đĩa

/* Bảng uRing, mỗi hàng một quỹ đạo: (tâm x, z, góc đã quay, góc trôi thêm) · (màu, độ sáng) · (góc giữa hai note, khe quanh note, bán kính, bán kính hệ) ·
   (lực hút: hướng hố đen, tide, egg, warp) */
const VERT = BEND + `
  uniform sampler2D uRing; uniform vec2 uView;
  attribute float aRing; attribute vec4 aDust; attribute vec2 aLook;           // hạt: (góc, lệch bán kính, lệch độ cao, trôi -1/0/1) · (độ sáng, thứ tự nhường chỗ khi nhìn gần)
  varying vec3 vColor; varying float vA; varying vec2 vQ; varying float vZ;
  void main() {
    int row = int(aRing + 0.5);
    vec4 at = texelFetch(uRing, ivec2(0, row), 0), tint = texelFetch(uRing, ivec2(1, row), 0), room = texelFetch(uRing, ivec2(2, row), 0), pull = texelFetch(uRing, ivec2(3, row), 0);
    float a = aDust.x + aDust.w * at.w, q = room.z + aDust.y;                   // góc tính từ note đầu tiên của quỹ đạo
    float near = abs(mod(a + room.x * 0.5, room.x) - room.x * 0.5) * room.z;     // cách note gần nhất bao xa, đo dọc quỹ đạo
    a += at.z;
    near *= (1.0 + pull.w * cos(a - pull.x + 0.6)) * (1.0 - pull.y);             // chỗ bay chậm thì bụi dồn lại, khe quanh note cũng hẹp đi: đo theo khoảng cách thật
    vec2 on = bend(at.xy, a, q, pull, room.w);
    vec4 v = viewMatrix * vec4(on.x, aDust.z, on.y, 1.0);
    float stand = length((viewMatrix * vec4(at.x, 0.0, at.y, 1.0)).xyz) / room.w;                 // camera cách hệ mấy lần bán kính của nó
    float keep = mix(0.6, 1.0, smoothstep(1.5, 5.0, stand));                    // lại gần để đọc thì bớt hạt, không thì rối
    float real = (0.5 + aLook.x) * projectionMatrix[1][1] * uView.y * 0.5 / -v.z, r = clamp(real, 0.7, uView.y * 0.0014);   // chặn trên: nhìn gần vẫn là bụi, không thành hột cườm
    vA = tint.a * aLook.x * clamp(real * 1.5, 0.45, 1.0) * smoothstep(room.y, room.y + 5.0, near) * smoothstep(keep, keep - 0.08, aLook.y);
    vColor = tint.rgb; vQ = position.xy; vZ = v.z;
    if (v.z > -2.0 || vA < 0.004) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    vec4 p = projectionMatrix * v; p.xy += position.xy * r / (uView * 0.5) * p.w; gl_Position = p;
  }`;
const FRAG = SPLIT + `
  uniform float uReveal; varying vec3 vColor; varying float vA; varying vec2 vQ;
  void main() {
    ${CUT}
    gl_FragColor = vec4(vColor, uReveal * vA * smoothstep(1.0, 0.2, length(vQ)));
    #include <colorspace_fragment>
  }`;

let grains = null, table = null;        // lệnh vẽ, kèm danh sách quỹ đạo · bảng uRing
const C = new THREE.Color(), WHITE = new THREE.Color(1, 1, 1), lap = a => ((a % TAU) + TAU) % TAU;
export function dustRefresh() {
  if (!grains) {
    const quad = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)).setIndex([0, 1, 2, 0, 2, 3]);
    grains = batch(quad, VERT, FRAG, { aRing: 1, aDust: 4, aLook: 2 }, 9, THREE.AdditiveBlending);
    grains.mesh.traverse(m => { m.material.uniforms.uRing = { get value() { return table; } }; });
    S.Graph.scene().add(grains.mesh);
  }
  const list = grains.list = S.islands.islands.flatMap(I => I.flowers.flatMap(f => f.rings.map((ring, k) => ({ I, f, ring, kind: k === f.rings.length - 1 ? RIM : INNER }))));
  const thin = Math.min(1, MOST / list.reduce((s, { ring, kind }) => s + ring.q * kind.dense, 1)), many = ({ ring, kind }) => Math.round(ring.q * kind.dense * thin);
  const total = grains.total = list.reduce((s, o) => s + many(o), 0);
  grains.reserve(total);
  if (table) table.dispose();
  table = new THREE.DataTexture(new Float32Array(Math.max(1, list.length) * 16), 4, Math.max(1, list.length), THREE.RGBAFormat, THREE.FloatType);
  const own = grains.attr('aRing'), dust = grains.attr('aDust'), look = grains.attr('aLook');
  let s = 5, i = 0; const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647, bell = () => (rnd() + rnd() + rnd()) / 1.5 - 1;    // bell: dày ở giữa vành, thưa ra hai mép
  list.forEach((o, row) => {
    const { I, f, ring, kind } = o, step = TAU / ring.notes.length, gap = Math.max(...ring.notes.map(noteRadius)) + 3;
    for (let k = many(o); k--; i++) {
      own.setX(i, row); dust.setXYZW(i, rnd() * TAU, bell() * kind.wide, bell() * 0.7, Math.floor(rnd() * 3) - 1); look.setXY(i, kind.light * (0.35 + 0.65 * rnd()), rnd());
    }
    C.set(I.color).lerp(WHITE, 0.08);
    table.image.data.set([f.x, f.z, 0, 0, C.r, C.g, C.b, 0, step, gap, ring.q, f.r, f.pull.h, 0, 0, 0], row * 16);
  });
  own.needsUpdate = dust.needsUpdate = look.needsUpdate = true;
}
export function paintDust() {           // f.lit do islands.js đặt: hệ bị lọc thì vành mờ hoặc mất theo; f.near do orbits.js đặt
  const calm = S.heatMode ? 0.35 : 1, d = table.image.data;       // đang tô sáng theo tần suất thì nhường màu cho note
  grains.list.forEach(({ f, ring }, row) => {
    const turn = ring.speed * f.clock.t, i = row * 16;
    d[i + 2] = lap(ring.phase + turn); d[i + 3] = lap(turn * DRIFT);
    d[i + 13] = f.pull.tide * pull.force; d[i + 14] = f.pull.egg * pull.force; d[i + 15] = ring.warp * pull.force;
    d[i + 7] = calm * (f.lit === undefined ? 1 : f.lit) * (1 + 0.35 * f.near);
  });
  table.needsUpdate = true;
  grains.show(grains.total);
}
export const dustOff = () => { if (grains) grains.show(0); };
