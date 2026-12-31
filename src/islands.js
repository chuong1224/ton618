/* islands.js — W09: phần NHÌN của bố cục 🪐: tên đảo, nhãn theo khoảng cách, đường nối, khung camera.
   Chỗ đứng của từng note do cluster-layout.js tính, graph.js kéo node về đó, orbits.js cho note bay. */
import * as THREE from 'three';
import { S, $, groupName } from './state.js';
import { textSprite } from './sprites.js';
import { hue } from './look.js';
import { reveal } from './link-batch.js';
import { nodeActive, nodeShown } from './graph.js';
import { introWaiting } from './effects.js';
import { buildIslands, enclose, fitView, outline, pickLabels, stackTitles } from './cluster-layout.js';
import { orbitsRefresh, orbitsOff } from './orbits.js';
import { behindHole, radius as holeRadius } from './black-hole.js';

const WIDE = 8 * Math.PI / 180, OPEN = 74 * Math.PI / 180;       // cả bản đồ: đứng thấp nhìn ngang qua, và hướng nhìn lúc mở app. Cả hai đo từ ảnh anh Chương chọn
const TILT = 40 * Math.PI / 180;       // lọc thư mục và bay tới một note: nhìn từ trên xuống để đọc; ≥ 20° là không đảo nào che đảo nào
const clamp01 = v => Math.min(1, Math.max(0, v));

/* ---------- đường nối ----------
   ~2.400 đường nối phủ kín bản đồ là nguồn rối lớn nhất, nên lúc nghỉ mọi đường nối đều lùi làm nền; ranh giới từng hệ do
   vành bụi lo (dust.js). Rê chuột vào một note thì đường nối của nó sáng hẳn (linkHovered trong graph.js xét trước), và
   nan nối mục lục–note của cả hệ hiện ra. */
const FAINT = { color: `rgba(${hue('wire')},0.0045)`, width: 0.3 };
function looks(hex) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(',');
  const line = (a, width, flow) => ({ color: `rgba(${rgb},${a})`, width, flow });
  return { spoke: line(0.03, 0.5, true), lit: line(0.5, 0.7, true), leaf: line(0.012, 0.4), near: line(0.010, 0.3) };
}
export function islandLink(l) {         // null = vẽ như bình thường
  if (!S.islands || l.source.kind === 'file' || l.target.kind === 'file') return null;
  const a = S.islands.flowerOf.get(l.source), b = S.islands.flowerOf.get(l.target);
  if (!a || !b || a.group !== b.group) return FAINT;
  const look = S.islands.islandOf.get(l.source).look;
  if (a !== b) return look.near;
  if (a.hub !== l.source && a.hub !== l.target) return look.leaf;
  return a === S.islands.flowerOf.get(S.hoverNode) ? look.lit : look.spoke;
}

/* Nan nối sáng ở phía mục lục rồi tắt dần: ánh sáng đi từ sao ra hành tinh. Trả [độ sáng đầu, cuối]. */
export function islandFade(l) {
  const f = S.islands.flowerOf.get(l.source);
  if (!f || f !== S.islands.flowerOf.get(l.target)) return null;
  return f.hub === l.source ? [1, 0.1] : f.hub === l.target ? [0.1, 1] : null;
}

/* Cây vault che cạnh trái: dời tâm hình sang giữa phần còn trống, không thì nửa trái bản đồ nằm dưới cây
   còn bên phải bỏ không. Dời ở phép chiếu của camera nên tâm xoay giữ nguyên, rê/bấm/kéo vẫn trúng.
   Mỗi khung hình hỏi lại: ẩn/hiện hay kéo rộng cây, đổi cỡ cửa sổ thì bản đồ trượt về giữa theo. */
const railWidth = () => document.documentElement.classList.contains('rail-hidden') ? 0 : $('sidebar').offsetWidth + 24;
let shift = null, rise = 0, lift = 0;   // số px đang dời ngang (null = chưa dời) và dời lên; lift = phần nửa màn hình cần dời lên
function centerFree() {
  const wide = railWidth() / 2, high = lift * innerHeight / 2, cam = S.Graph.camera(), v = cam.view;
  const ease = (at, to) => (at === null || Math.abs(to - at) < 1 ? to : at + (to - at) * 0.15);
  shift = ease(shift, wide); rise = ease(rise, high);
  if (v && v.enabled && v.offsetX === -shift && v.offsetY === rise && v.fullWidth === innerWidth && v.fullHeight === innerHeight) return;
  cam.setViewOffset(innerWidth, innerHeight, -shift, rise, innerWidth, innerHeight);
}

/* ---------- bật / tắt / dữ liệu đổi ---------- */
let titles = null;                      // THREE.Group: tên các đảo
function clearTitles() {
  if (!titles) return;
  for (const s of [...titles.children]) { titles.remove(s); s.material.map.dispose(); s.material.dispose(); }
}
export function islandsRefresh() {      // → Map(node → toạ độ đích), null khi vault chưa có note
  S.islands = buildIslands(S.data, S.holeOn);
  clearTitles();
  if (!S.islands) return null;
  orbitsRefresh();
  centerFree();
  if (!titles) S.Graph.scene().add(titles = new THREE.Group());
  for (const I of S.islands.islands) {
    I.look = looks(I.color);
    const s = textSprite(groupName(I.group), tint(I.color), true, true);
    s.center.set(0.5, 0);               // neo ở mép dưới
    s.renderOrder = 20; s.material.depthTest = false;
    s.visible = false;                  // updateIslands đặt chỗ rồi mới hiện
    s.userData = { I, wide: s.scale.x / s.scale.y, px: Math.min(27, 17 + Math.sqrt(I.nodes.length)) };
    titles.add(s);
  }
  return S.islands.targets;
}
const tint = hex => '#' + new THREE.Color(hex).lerp(new THREE.Color(1, 1, 1), 0.35).getHexString();
export function islandsOff() {          // → null: không node nào có chỗ quy định
  if (!S.islands) return null;
  S.islands = null;
  clearTitles();
  orbitsOff();
  S.Graph.camera().clearViewOffset(); shift = null;
  return null;
}

/* ---------- mỗi khung hình (fxLoop gọi) ----------
   Tên đảo nằm sát trên đỉnh đảo THEO MÀN HÌNH nên không đè đảo phía sau. Cỡ chữ cố định; cửa sổ hẹp hay
   lùi xa làm bản đồ nhỏ lại thì chữ nhỏ theo, tối thiểu 11 px, không thì các tên chồng lên nhau.
   Nhãn note chỉ hiện khi đủ lớn để đọc: ở xa, 300 nhãn chỉ còn là vạch mờ dưới mỗi note. */
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), P = new THREE.Vector3();
export function updateIslands() {
  if (S.islands) centerFree();
  const cam = S.Graph.camera(), px = innerHeight / (2 * Math.tan(cam.fov * Math.PI / 360));  // px của 1 đơn vị ở cách 1 đơn vị
  cam.matrixWorld.extractBasis(X, Y, Z);                                                      // Z chỉ về phía camera
  const eye = cam.position, shown = [];
  for (const s of S.islands && titles ? titles.children : []) {
    const { I, wide, px: size } = s.userData, tops = new Map();     // hệ còn note đang hiện → đỉnh của nó trên màn hình
    let lit = false;
    for (const f of I.flowers) {
      let top = -Infinity, seen = false;
      for (const n of f.all) {
        if (n.x === undefined || !nodeShown(n)) continue;
        seen = seen || n.kind === 'note';                           // tag lơ lửng một mình không tính
        lit = lit || nodeActive(n);
        const d = -P.set(n.x, n.y, n.z).sub(eye).dot(Z);
        if (d > 1) top = Math.max(top, (P.dot(Y) + (n.__r || 3)) / d);
      }
      if (seen) tops.set(f, top);
    }
    // Lọc thư mục mà hệ nào không còn note thì vành bụi của nó (dust.js) cũng biến mất
    for (const f of I.flowers) f.lit = tops.has(f) ? (lit ? 1 : 0.1) : 0;
    const seat = I.seats.find(f => tops.has(f)), top = tops.get(seat);
    s.visible = S.labelsOn && !!seat && top > -Infinity;
    if (!s.visible) continue;
    const at = P.set(seat.x, 0, seat.z).sub(eye), depth = -at.dot(Z), side = at.dot(X);
    s.visible = depth > 1 && !behindHole(depth, side / depth, top);
    if (!s.visible) continue;
    const unit = px / depth;            // 1 đơn vị ở chỗ đảo bằng bao nhiêu px
    const h = Math.max(11, size * Math.min(1, unit / 0.42)) / unit;
    s.scale.set(h * wide, h, 1);
    s.material.opacity = clamp01((depth - seat.r * 1.5 - 250) / 250) * (lit ? 1 : 0.12) * reveal.value;
    s.position.copy(eye).addScaledVector(Z, -depth).addScaledVector(X, side).addScaledVector(Y, top * depth + h * 0.12);
    shown.push({ s, depth, unit, x: side * unit, y: top * px + h * unit * 0.12, w: h * wide * unit / 2, h: h * unit });
  }
  // Nhìn thấp thì các đảo xếp gần như một hàng ngang, bản đồ xoay là tên đảo này trôi qua tên đảo kia. Nâng từ từ cho khỏi giật
  const up = stackTitles(shown.filter(t => t.s.material.opacity > 0.05).sort((a, b) => a.depth - b.depth));
  for (const t of shown) {
    const u = t.s.userData; u.up = (u.up || 0) + ((up.get(t) || 0) - (u.up || 0)) * 0.12;
    t.s.position.addScaledVector(Y, u.up / t.unit);
  }
  labelRoom(px, eye);
}
/* Nhãn note, ở cả ba bố cục: chỉ hiện khi đủ lớn để đọc, và không nhãn nào đè nhãn nào. Chỗ chia theo thứ tự note
   đang rê, mục lục, nhãn đang hiện sẵn, note nhiều liên kết. Chia lại 8 lần mỗi giây, nhãn mờ dần chứ không tắt phụt.
   Note bay qua nhau liên tục nên nhãn đang hiện được giữ chỗ, và nhãn vừa phải nhường thì nghỉ REST_MS rồi mới xin lại.
   Nghỉ lâu hơn nữa thì ít chớp hơn, nhưng phóng to vào mà tên note mãi không hiện. */
const REST_MS = 2500;
let roomAt = 0, wanted = [];
/* Nạp một ảnh chữ lên card mất cỡ 4 ms. Nạp cả 300 ảnh vào lúc mở app hay lúc bay lại gần thì hình đứng hơn một giây,
   nên mỗi khung chỉ nạp một: note đang cần hiện trước, rồi tới các note còn lại. */
const loaded = new WeakSet();
function loadLabel(list) {
  const n = list.find(n => n.__label && !loaded.has(n.__label.material.map)); if (!n) return false;
  S.Graph.renderer().initTexture(n.__label.material.map); loaded.add(n.__label.material.map);
  return true;
}
function labelRoom(px, eye) {
  const now = performance.now(), again = now - roomAt > 125;
  if (again) roomAt = now;
  const asks = [];
  for (const n of S.data.nodes) {
    if (!n.__label || n.x === undefined) continue;
    const l = n.__label, depth = -P.set(n.x, n.y, n.z).sub(eye).dot(Z);
    const high = depth > 1 ? l.scale.y * px / depth : 0;
    if (again && high > 7 && l.visible && (n === S.hoverNode || now - (n.__left || 0) > REST_MS) && !behindHole(depth, P.dot(X) / depth, P.dot(Y) / depth)) asks.push({ n, x: P.dot(X) * px / depth, y: (P.dot(Y) - (l.center.y - 0.5) * l.scale.y) * px / depth,
        w: l.scale.x * px / depth * 0.47, h: high * 0.4, rank: (n === S.hoverNode ? 1e6 : 0) + (n.hub ? 1e4 : 0) + (n.__want ? 2e3 : 0) + (n.degree || 0) });
    n.__shown = (n.__shown || 0) + ((loaded.has(l.material.map) ? n.__want || 0 : 0) - (n.__shown || 0)) * 0.18;
    l.material.opacity = clamp01((high - 7) / 4) * n.__shown;
    l.material.visible = l.material.opacity > 0.01;      // nhãn trong suốt vẫn tốn một lần vẽ
  }
  if (again) {
    wanted = [...pickLabels(asks)].map(a => a.n);
    const kept = new Set(wanted);
    for (const n of S.data.nodes) {
      const want = kept.has(n) ? 1 : 0;
      if (n.__want && !want) n.__left = now;
      n.__want = want;
    }
  }
  if (!introWaiting() && !loadLabel(wanted)) loadLabel(S.data.nodes);
}

/* ---------- camera ---------- */
const stand = (c, d, up, az) => ({ x: c.x + d * Math.cos(up) * Math.sin(az), y: d * Math.sin(up), z: c.z + d * Math.cos(up) * Math.cos(az) });
const heading = () => { const p = S.Graph.camera().position, t = S.Graph.controls().target; return Math.atan2(p.x - t.x, p.z - t.z); };
function whole() {                      // chỗ đứng thu mọi note đang hiện vào khung, đúng ở mọi góc xoay
  // Lấy cả quỹ đạo ngoài cùng còn note đang hiện, không lấy chỗ của note lúc này: note bay tới đâu cũng không ra khỏi khung
  const at = S.islands.flowers.flatMap(f => {
    const ring = f.rings.filter(r => r.notes.some(nodeShown)).pop();
    return ring || nodeShown(f.sun) ? outline(f, ring ? ring.q : 0, S.pullOn ? 1 : 0).map(([x, z]) => ({ x, y: 0, z })) : [];
  });
  if (!at.length) return null;
  // Xem cả bản đồ thì tâm xoay là hố đen; đang lọc một thư mục thì là giữa phần còn hiện
  const c = S.islands.core && !S.folderIds ? { x: 0, z: 0 } : enclose(at), cam = S.Graph.camera(), up = S.folderIds ? TILT : WIDE;
  const v = fitView(at.map(p => ({ x: p.x - c.x, y: p.y, z: p.z - c.z })), {
    tilt: up * 180 / Math.PI, fov: cam.fov, aspect: cam.aspect,
    side: Math.max(0.5, 0.96 - railWidth() / innerWidth), up: 0.84, down: 0.8,
  });
  return { c, up, d: Math.max(v.dist, 220), lift: v.lift };
}
let opened = false;                     // đã vào tới toàn cảnh lần đầu chưa; từ đó về sau thì giữ hướng người dùng đang nhìn
export function frameIslands(ms) {
  const v = whole(); if (!v) return;
  const az = opened ? heading() : OPEN;
  lift = v.lift; opened = true;
  S.Graph.cameraPosition(stand(v.c, v.d, v.up, az), { x: v.c.x, y: 0, z: v.c.z }, ms);
}
/* Bấm vào hố đen: bay lại sát nó. Đủ gần để đĩa choán gần hết bề ngang, đủ cao để không va vào các hệ quanh đó. */
const CLOSE = 18, LOW = 22 * Math.PI / 180;
export function dive(ms) {
  lift = 0;
  S.Graph.cameraPosition(stand({ x: 0, z: 0 }, holeRadius() * CLOSE, LOW, heading()), { x: 0, y: 0, z: 0 }, ms);
}
/* Mở màn: k = 0 đứng sát hố đen, k = 1 là toàn cảnh. Lùi theo cấp số nhân nên mắt thấy tốc độ đều. */
let far = null;
export function pullBack(k) {
  if (!k || !far) far = whole();
  if (!far) return;
  opened = k >= 1;
  const near = holeRadius() * CLOSE, c = { x: far.c.x * k, z: far.c.z * k };
  lift = far.lift * k; rise = lift * innerHeight / 2;
  Object.assign(S.Graph.camera().position, stand(c, near * (far.d / near) ** k, LOW + (far.up - LOW) * k, OPEN + 0.6 * (k - 1)));
  Object.assign(S.Graph.controls().target, { x: c.x, y: 0, z: c.z });
}
/* Bay tới một note: từ phía camera đang đứng, nhìn chếch xuống. Bay theo tia từ gốc toạ độ như bố cục
   khác thì camera nằm ngang mặt phẳng đảo, mọi màu dồn thành một vệt. Mục lục chắn giữa thì vòng sang bên cho thấy note. */
export function fromAbove(node, d) {
  lift = 0;                             // note được xem nằm đúng giữa màn hình
  const cam = S.Graph.camera().position, f = S.islands.flowerOf.get(node);
  const unit = (x, z) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
  let [x, z] = unit(cam.x - node.x, cam.z - node.z);
  if (f && f.sun !== node) {
    const [ox, oz] = unit(node.x - f.x, node.z - f.z), k = Math.max(0, 0.6 - x * ox - z * oz);
    [x, z] = unit(x + ox * k, z + oz * k);
  }
  const flat = d * Math.cos(TILT);
  return { x: node.x + x * flat, y: node.y + d * Math.sin(TILT), z: node.z + z * flat };
}
