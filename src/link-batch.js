/* link-batch.js — W05: vẽ MỌI đường nối bằng một lệnh vẽ và MỌI hạt bằng một lệnh vẽ.
   Thư viện dựng mỗi đường nối và mỗi hạt thành một object riêng: ~2.800 đường + ~4.900 hạt là
   ~7.700 lệnh vẽ mỗi khung, CPU nghẽn ở ~20 khung/giây dù GPU rảnh. Ở đây thư viện chỉ giữ link
   cho lực vật lý (linkVisibility = false), còn hình do hai mesh instanced này lo.
   Hình phải giống bản thư viện: cùng hình trụ 6 cạnh, cầu 4 đốt, cùng thứ tự vẽ và ánh sáng. */
import * as THREE from 'three';
import { S } from './state.js';
import { plan, writeEnds, writeDot, liveHops, hopProgress, PARTICLE_SPEED } from './link-batch-math.js';

const LINK_OPACITY = 0.85;
const DOT_ALPHA = LINK_OPACITY * 3;      // >1 có chủ đích: khung bloom là số thực nên hạt sáng vượt 1, nhờ vậy mới rực

/* Đèn mặc định của 3d-force-graph: ambient 0xcccccc × π + directional trắng 0.6π rọi từ +Y.
   Lambert chia π nên còn đúng hai số này (0xcc ở không gian tuyến tính = 0.6038). */
const FRAG = `
  varying vec3 vColor; varying float vAlpha; varying vec3 vNormalW;
  void main() {
    float light = 0.6038 + 0.6 * max(normalize(vNormalW).y, 0.0);
    gl_FragColor = vec4(vColor * light, vAlpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
const LINE_VERT = `
  attribute vec3 aFrom; attribute vec3 aTo; attribute vec3 aColor; attribute vec2 aLook;  // aLook = (bán kính, alpha)
  varying vec3 vColor; varying float vAlpha; varying vec3 vNormalW;
  void main() {
    vec3 d = aTo - aFrom;
    float len = max(length(d), 1e-5);
    vec3 z = d / len;
    vec3 x = cross(vec3(0.0, 1.0, 0.0), z);
    x = dot(x, x) < 1e-10 ? vec3(1.0, 0.0, 0.0) : normalize(x);
    vec3 y = cross(z, x);
    vColor = aColor; vAlpha = aLook.y;
    vNormalW = x * normal.x + y * normal.y;
    vec3 p = aFrom + (x * position.x + y * position.y) * aLook.x + z * position.z * len;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;
const DOT_VERT = `
  attribute vec3 aPos; attribute vec3 aColor; attribute float aRadius;
  varying vec3 vColor; varying float vAlpha; varying vec3 vNormalW;
  void main() {
    vColor = aColor; vAlpha = ${DOT_ALPHA.toFixed(2)}; vNormalW = normal;
    gl_Position = projectionMatrix * viewMatrix * vec4(aPos + position * aRadius, 1.0);
  }`;

/* Một mesh instanced tự nới chỗ. Nới = geometry MỚI: renderer nhớ số instance tối đa theo
   geometry, thay attribute trên geometry cũ thì phần vượt bị cắt mà không báo lỗi. */
function batch(shape, vert, attrs, order, depthWrite) {
  const mat = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: FRAG, transparent: true, depthWrite });
  const mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), mat);
  mesh.frustumCulled = false; mesh.renderOrder = order;
  let cap = 0;
  const reserve = n => {
    if (n <= cap) return;
    cap = Math.ceil(n * 1.25) + 64;
    const g = new THREE.InstancedBufferGeometry();
    g.index = shape.index;
    g.setAttribute('position', shape.getAttribute('position'));
    g.setAttribute('normal', shape.getAttribute('normal'));
    Object.entries(attrs).forEach(([name, size]) => g.setAttribute(name,
      new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size).setUsage(THREE.DynamicDrawUsage)));
    mesh.geometry.dispose();
    mesh.geometry = g;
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
  const tube = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
  lines = batch(tube, LINE_VERT, { aFrom: 3, aTo: 3, aColor: 3, aLook: 2 }, 10, false);
  dots = batch(new THREE.SphereGeometry(1, 4, 4), DOT_VERT, { aPos: 3, aColor: 3, aRadius: 1 }, -1, true);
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
  cur.lines.forEach((x, i) => { putColor(color, i, x.rgb); lk.setXY(i, radius(x.width), LINK_OPACITY * x.a); });
  color.needsUpdate = lk.needsUpdate = true;
  lines.attr('aFrom').array[0] = NaN;            // buộc gửi lại toạ độ: thứ tự đường nối vừa đổi
  lines.show(cur.lines.length);
}

function frame(now) {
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
