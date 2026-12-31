/* link-batch.js — W05: vẽ MỌI đường nối bằng một lệnh vẽ và MỌI hạt bằng một lệnh vẽ.
   Thư viện dựng mỗi đường nối và mỗi hạt thành một object riêng: ~2.800 đường + ~4.900 hạt là
   ~7.700 lệnh vẽ mỗi khung, CPU nghẽn ở ~20 khung/giây dù GPU rảnh. Ở đây thư viện chỉ giữ link
   cho lực vật lý (linkVisibility = false), còn hình do hai mesh instanced này lo. */
import * as THREE from 'three';
import { S } from './state.js';
import { plan, writeEnds, writeDot, liveHops, hopProgress, PARTICLE_SPEED } from './link-batch-math.js';

const LINK_OPACITY = 0.85;
const SEGS = 24;                                // đường nối chia mấy khúc để lượn được quanh hố đen
/* Đường nối là một dải phẳng quay về camera, mép mềm. Dải mảnh hơn 1 px thì vẽ 1 px và giảm độ đậm: bản hình
   trụ cũ rơi xuống dưới 1 px là đứt thành nét chấm. Đường nối cũng rẻ hơn: 2 tam giác thay vì 12. */
const view = { value: new THREE.Vector2(1, 1) };
export const reveal = { value: 1 };             // 0..1, màn mở đầu cho đường nối và hạt sáng dần theo note
/* Đường nối đi ngang tâm bản đồ thì lượn quanh hố đen, không cắt qua mặt nó: đi thẳng tới chỗ chạm vòng tránh, theo cung tròn,
   rồi thẳng tới đích. Đó là đường ngắn nhất vòng qua một hình tròn nên không có góc gãy. Mỗi đường một vòng tránh riêng:
   chung một vòng thì cả trăm đường dồn lại thành một đường tròn quanh hố đen. Note ở mũi nhọn (lực hút) vào gần hơn vòng tránh
   thì vòng co theo note, không thì đường nối lúc vòng lúc cắt thẳng qua mặt hố đen. */
const hole = { value: new THREE.Vector4(0, 0, 0, 0) };           // (tâm x, y, z, bán kính vòng tránh); 0 = không có hố đen
const midway = { value: -1e9 }, fars = [];                              // chiều sâu của hố đen tính từ camera; các lượt vẽ phần sau nó
export function splitAt(z, round) {      // gọi mỗi khung; z = null là không có hố đen
  midway.value = z === null ? -1e9 : z; hole.value.w = round;
  for (const m of fars) m.visible = z !== null;
}
const BENT = `
  uniform vec4 uHole;
  vec3 onLink(vec3 from, vec3 to, float k) {
    vec2 A = from.xz - uHole.xz, B = to.xz - uHole.xz;
    float a = length(A), b = length(B), R = min(uHole.w * (1.0 + 0.42 * fract(float(gl_InstanceID) * 0.618034)), 0.97 * min(a, b));
    if (uHole.w <= 0.0 || R <= 0.0) return mix(from, to, k);
    float turn = atan(A.x * B.y - A.y * B.x, dot(A, B)), D = abs(turn), p = acos(R / a), q = acos(R / b);     // góc nhìn từ tâm: cả đường, đoạn thẳng đầu, đoạn thẳng cuối
    if (D <= p + q) return mix(from, to, k);                                                                 // đi thẳng cũng không chạm vòng tránh
    float n = float(SEGS), i = k * n, arc = D - p - q;                       // hai đoạn thẳng mỗi đoạn một khúc, còn lại dành hết cho cung
    float phi = i < 1.0 ? p * i : i > n - 1.0 ? D - q * (n - i) : p + arc * (i - 1.0) / (n - 2.0);
    float past = phi - D + q, r = R / cos(max(max(p - phi, past), 0.0)), at = atan(A.y, A.x) + sign(turn) * phi;
    float gone = phi < p ? tan(p) - tan(p - phi) : past < 0.0 ? tan(p) + phi - p : tan(p) + arc + tan(past);
    return vec3(uHole.x + r * cos(at), mix(from.y, to.y, gone / (tan(p) + arc + tan(q))), uHole.z + r * sin(at));
  }`;
/* Phần nằm sau hố đen vẽ TRƯỚC nó (để bị bẻ cong cùng note), phần nằm trước vẽ sau: cùng một mesh, hai lượt. */
export const SPLIT = 'uniform float uMid; uniform float uNear; varying float vZ;';
export const CUT = 'if ((vZ > uMid) != (uNear > 0.5)) discard;';
const LINE_VERT = BENT + `
  varying float vZ;
  attribute vec3 aFrom; attribute vec3 aTo; attribute vec3 aColor; attribute vec4 aLook;  // (nửa bề rộng, độ đậm, sáng đầu, sáng cuối)
  uniform vec2 uView; varying vec3 vColor; varying float vAlpha; varying float vSide; varying float vHalf;
  void main() {
    float at = position.y, on = position.z;                 // đoạn thứ mấy trên đường nối, đầu nào của đoạn
    vec4 a = viewMatrix * vec4(onLink(aFrom, aTo, at), 1.0), b = viewMatrix * vec4(onLink(aFrom, aTo, at + 1.0 / float(SEGS)), 1.0);
    const float near = -1.0;                              // phần sau lưng camera phải cắt, không thì dải lật ngược
    if (a.z > near && b.z > near) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    if (a.z > near) a = mix(b, a, (near - b.z) / (a.z - b.z));
    if (b.z > near) b = mix(a, b, (near - a.z) / (b.z - a.z));
    vec4 A = projectionMatrix * a, B = projectionMatrix * b;
    vec2 d = (B.xy / B.w - A.xy / A.w) * uView;
    vec2 n = vec2(-d.y, d.x) / max(length(d), 1e-4);
    vec4 p = mix(A, B, on); vZ = mix(a.z, b.z, on);
    float k = mix(aLook.z, aLook.w, at + on / float(SEGS));          // sáng theo mắt nhìn: bình phương để tắt dần thật
    float real = aLook.x * mix(0.45, 1.0, k) * projectionMatrix[1][1] * uView.y * 0.5 / p.w;
    vHalf = clamp(real, 0.5, uView.y * 0.0017);          // chặn trên: đường nối sát camera không thành tấm ván
    vSide = position.x * (vHalf + 0.6);
    vColor = aColor; vAlpha = aLook.y * k * k * pow(min(real / vHalf, 1.0), 0.55);
    p.xy += n * vSide / (uView * 0.5) * p.w;
    gl_Position = p;
  }`;
const LINE_FRAG = SPLIT + `
  uniform float uReveal; varying vec3 vColor; varying float vAlpha; varying float vSide; varying float vHalf;
  void main() {
    ${CUT}
    gl_FragColor = vec4(vColor, uReveal * vAlpha * smoothstep(vHalf + 0.6, vHalf - 0.6, abs(vSide)));
    #include <colorspace_fragment>
  }`;
/* Hạt là đốm sáng tròn. 🪐 chỉ có hạt trên tia mục lục–note nên cho to và rực; Bung / Calm có hạt trên MỌI đường
   nối (~5.600 hạt) nên phải nhỏ và dịu, không thì cả đồ thị thành một đám cháy trắng. */
const dotLook = { value: new THREE.Vector3(1.9, 2.4, 0.9) };        // (cỡ tối thiểu px, độ sáng, độ đậm)
const DOT_VERT = `
  attribute vec3 aPos; attribute vec3 aColor; attribute float aRadius;
  uniform vec2 uView; uniform vec3 uDot; varying vec3 vColor; varying vec2 vQ; varying float vZ;
  void main() {
    vec4 v = viewMatrix * vec4(aPos, 1.0), p = projectionMatrix * v; vZ = v.z;
    float r = max(aRadius * 1.5 * projectionMatrix[1][1] * uView.y * 0.5 / p.w, uDot.x * clamp(1000.0 / p.w, 0.35, 1.0));   // lùi xa thì hạt nhỏ theo, không lấn át note
    vColor = aColor; vQ = position.xy * vec2(1.0, 2.0) - vec2(0.0, 1.0);
    p.xy += vQ * r / (uView * 0.5) * p.w;
    gl_Position = p;
  }`;
const DOT_FRAG = SPLIT + `
  uniform vec3 uDot; uniform float uReveal; varying vec3 vColor; varying vec2 vQ;
  void main() {
    ${CUT}
    float d = length(vQ); if (d > 1.0) discard;
    gl_FragColor = vec4(mix(vColor, vec3(1.0), 0.45) * uDot.y, uReveal * uDot.z * smoothstep(1.0, 0.1, d));
    #include <colorspace_fragment>
  }`;

/* Một mesh instanced tự nới chỗ. Nới = geometry MỚI: renderer nhớ số instance tối đa theo
   geometry, thay attribute trên geometry cũ thì phần vượt bị cắt mà không báo lỗi. */
export function batch(shape, vert, frag, attrs, order, blending = THREE.NormalBlending) {
  const skin = near => new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending,
    defines: { SEGS }, uniforms: { uView: view, uDot: dotLook, uReveal: reveal, uHole: hole, uMid: midway, uNear: { value: near } } });
  const mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), skin(1)), far = new THREE.Mesh(mesh.geometry, skin(0));
  mesh.frustumCulled = far.frustumCulled = false; mesh.renderOrder = order; far.renderOrder = order - 30;   // -30: trước note và hố đen
  far.visible = false; fars.push(far); mesh.add(far);
  let cap = 0;
  const reserve = n => {
    if (n <= cap) return;
    cap = Math.ceil(n * 1.25) + 64;
    const g = new THREE.InstancedBufferGeometry();
    g.index = shape.index;
    g.setAttribute('position', shape.getAttribute('position'));
    Object.entries(attrs).forEach(([name, size]) => g.setAttribute(name,
      new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size).setUsage(THREE.DynamicDrawUsage)));
    mesh.geometry.dispose();
    mesh.geometry = far.geometry = g;
  };
  reserve(1);
  return {
    mesh, reserve,
    attr: name => mesh.geometry.getAttribute(name),
    show: n => { mesh.geometry.instanceCount = n; mesh.visible = n > 0; },
  };
}

let lines = null, dots = null, look = null;      // look = hàm hỏi trạng thái (graph.js truyền vào)
let cur = { lines: [], dots: [] }, hops = [];
let dirty = true, phase = 0, lastT = 0, dotKey = '';
const rgbCache = new Map();
function putColor(attr, i, css) {
  let c = rgbCache.get(css);
  if (!c) rgbCache.set(css, c = new THREE.Color(css));
  attr.setXYZ(i, c.r, c.g, c.b);
}
// Thư viện làm tròn bề rộng lên 0.1 rồi mới chia đôi
const radius = w => Math.ceil(w * 10) / 10 / 2;

export function initLinkBatch(states) {
  look = states;
  const strip = new THREE.BufferGeometry(), at = [], ix = [];      // x = -1..1 ngang dải, y = chỗ bắt đầu của đoạn, z = đầu 0 / đầu 1 của đoạn
  for (let i = 0; i < SEGS; i++) { at.push(-1, i / SEGS, 0, 1, i / SEGS, 0, 1, i / SEGS, 1, -1, i / SEGS, 1); ix.push(...[0, 1, 2, 0, 2, 3].map(k => i * 4 + k)); }
  strip.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); strip.setIndex(ix);
  const quad = new THREE.BufferGeometry();         // x = -1..1, y = 0..1
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]);
  lines = batch(strip, LINE_VERT, LINE_FRAG, { aFrom: 3, aTo: 3, aColor: 3, aLook: 4 }, 10);
  dots = batch(quad, DOT_VERT, DOT_FRAG, { aPos: 3, aColor: 3, aRadius: 1 }, 11);
  const scene = S.Graph.scene();
  scene.add(lines.mesh); scene.add(dots.mesh);
  // Chạy ngay trước khi vẽ, sau khi vật lý đã dời node: đường nối không trễ một khung so với node
  scene.onBeforeRender = () => { try { frame(performance.now()); } catch (e) { console.error('link-batch:', e); } };
}
/* Lọc, hover, hot link, bật/tắt hạt, đổi dữ liệu → tính lại ở khung kế tiếp. */
export function markLinksDirty() { dirty = true; }
export function emitParticle(link) {
  // Gọi trễ qua setTimeout: dữ liệu có thể đã đổi hoặc thư mục đã lọc, link cũ thì bỏ
  if (!S.data.links.includes(link) || !look.shown(link)) return;
  hops.push({ link, t0: performance.now(), ...look.particle(link) });
}

function restyle() {
  const next = plan(S.data.links, look);
  if (!next) return;                             // dữ liệu mới chưa nối xong — giữ hình cũ, khung sau hỏi lại
  dirty = false; cur = next; dotKey = '';
  const drawn = new Set(cur.lines.map(x => x.link));
  hops = hops.filter(h => drawn.has(h.link));    // đường nối đã bị gỡ hoặc ẩn thì hạt của nó cũng mất
  lines.reserve(cur.lines.length);
  const color = lines.attr('aColor'), lk = lines.attr('aLook');
  cur.lines.forEach((x, i) => { putColor(color, i, x.rgb); const f = look.fade(x.link) || [1, 1]; lk.setXYZW(i, radius(x.width), LINK_OPACITY * x.a, f[0], f[1]); });
  color.needsUpdate = lk.needsUpdate = true;
  lines.attr('aFrom').array[0] = NaN;            // buộc gửi lại toạ độ: thứ tự đường nối vừa đổi
  lines.show(cur.lines.length);
}

function frame(now) {
  const el = S.Graph.renderer().domElement; view.value.set(el.width, el.height);
  if (S.islands) dotLook.value.set(1.9, 2.4, 0.9); else dotLook.value.set(1.05, 0.95, 0.5);
  phase = (phase + Math.min((now - lastT) / 1000, 0.1) * PARTICLE_SPEED) % 1;
  lastT = now;
  if (dirty) restyle();
  const from = lines.attr('aFrom'), to = lines.attr('aTo');
  if (writeEnds(cur.lines, from.array, to.array)) from.needsUpdate = to.needsUpdate = true;

  if (hops.length) hops = liveHops(hops, now);
  const all = hops.length ? cur.dots.concat(hops) : cur.dots;
  dots.reserve(all.length); dots.show(all.length);
  if (!all.length) return;
  // Màu + cỡ chỉ gửi lại khi danh sách hạt đổi; vị trí thì khung nào cũng đổi
  const key = cur.dots.length + '|' + hops.length + '|' + (hops.length ? hops[0].t0 + '|' + hops[hops.length - 1].t0 : '');
  if (key !== dotKey) {
    dotKey = key;
    const color = dots.attr('aColor'), rad = dots.attr('aRadius');
    all.forEach((d, i) => { putColor(color, i, d.color); rad.setX(i, radius(d.width)); });
    color.needsUpdate = rad.needsUpdate = true;
  }
  const pos = dots.attr('aPos');
  cur.dots.forEach((d, i) => writeDot(pos.array, i, d.link, (phase + d.offset) % 1));
  hops.forEach((h, i) => writeDot(pos.array, cur.dots.length + i, h.link, hopProgress(h, now)));
  pos.needsUpdate = true;
}
