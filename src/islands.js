/* islands.js — W09: phần NHÌN của bố cục 🪐: tên đảo, nhãn theo khoảng cách, đường nối, khung camera.
   Chỗ đứng của từng note do cluster-layout.js tính, graph.js kéo node về đó. */
import * as THREE from 'three';
import { S, $, groupName } from './state.js';
import { textSprite } from './sprites.js';
import { nodeActive, nodeShown } from './graph.js';
import { buildIslands, enclose, fitView } from './cluster-layout.js';

const TILT = 40 * Math.PI / 180;       // camera nhìn từ trên xuống; nghiêng ≥ 20° là không đảo nào che đảo nào
const clamp01 = v => Math.min(1, Math.max(0, v));

/* ---------- đường nối ----------
   ~2.400 đường nối cùng màu phủ kín khoảng trống giữa các nhóm là một nửa của cái rối. Chỉ nan hoa
   mục lục–note mang màu đảo và có hạt chạy; đường nối khác lùi làm nền. Rê chuột vào note thì đường
   nối của nó vẫn sáng như cũ (linkHovered trong graph.js xét trước). */
const FAINT = { color: 'rgba(150,138,205,0.035)', width: 0.3 };
function looks(hex) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(',');
  const look = (a, width, flow) => ({ color: `rgba(${rgb},${a})`, width, flow });
  return { spoke: look(0.5, 0.8, true), leaf: look(0.13, 0.5), near: look(0.045, 0.3) };
}
export function islandLink(l) {         // null = vẽ như bình thường
  if (!S.islands || l.source.kind === 'file' || l.target.kind === 'file') return null;
  const a = S.islands.flowerOf.get(l.source), b = S.islands.flowerOf.get(l.target);
  if (!a || !b || a.group !== b.group) return FAINT;
  const look = S.islands.islandOf.get(l.source).look;
  return a !== b ? look.near : a.hub === l.source || a.hub === l.target ? look.spoke : look.leaf;
}

/* Cây vault che cạnh trái: dời tâm hình sang giữa phần còn trống, không thì nửa trái bản đồ nằm dưới cây
   còn bên phải bỏ không. Dời ở phép chiếu của camera nên tâm xoay giữ nguyên, rê/bấm/kéo vẫn trúng.
   Mỗi khung hình hỏi lại: ẩn/hiện hay kéo rộng cây, đổi cỡ cửa sổ thì bản đồ trượt về giữa theo. */
const railWidth = () => document.documentElement.classList.contains('rail-hidden') ? 0 : $('sidebar').offsetWidth + 24;
let shift = null;                       // số px đang dời; null = chưa dời
function centerFree() {
  const want = railWidth() / 2, cam = S.Graph.camera(), v = cam.view;
  shift = shift === null || Math.abs(want - shift) < 1 ? want : shift + (want - shift) * 0.15;
  if (v && v.enabled && v.offsetX === -shift && v.fullWidth === innerWidth && v.fullHeight === innerHeight) return;
  cam.setViewOffset(innerWidth, innerHeight, -shift, 0, innerWidth, innerHeight);
}

/* ---------- bật / tắt / dữ liệu đổi ---------- */
let titles = null;                      // THREE.Group: tên các đảo
function clearTitles() {
  if (!titles) return;
  for (const s of [...titles.children]) { titles.remove(s); s.material.map.dispose(); s.material.dispose(); }
}
export function islandsRefresh() {      // → Map(node → toạ độ đích), null khi vault chưa có note
  S.islands = buildIslands(S.data);
  clearTitles();
  if (!S.islands) return null;
  centerFree();
  if (!titles) S.Graph.scene().add(titles = new THREE.Group());
  for (const I of S.islands.islands) {
    I.look = looks(I.color);
    const s = textSprite(groupName(I.group), I.color, true);
    s.center.set(0.5, 0);               // neo ở mép dưới
    s.renderOrder = 20; s.material.depthTest = false;
    s.visible = false;                  // updateIslands đặt chỗ rồi mới hiện
    s.userData = { I, wide: s.scale.x / s.scale.y, px: Math.min(27, 17 + Math.sqrt(I.nodes.length)) };
    titles.add(s);
  }
  return S.islands.targets;
}
export function islandsOff() {          // → null: không node nào có chỗ quy định
  if (!S.islands) return null;
  S.islands = null;
  clearTitles();
  S.Graph.camera().clearViewOffset(); shift = null;
  S.data.nodes.forEach(n => { if (n.__label) n.__label.material.opacity = 1; });
  return null;
}

/* ---------- mỗi khung hình (fxLoop gọi) ----------
   Tên đảo nằm sát trên đỉnh đảo THEO MÀN HÌNH nên không đè đảo phía sau. Cỡ chữ cố định; cửa sổ hẹp hay
   lùi xa làm bản đồ nhỏ lại thì chữ nhỏ theo, tối thiểu 11 px, không thì các tên chồng lên nhau.
   Nhãn note chỉ hiện khi đủ lớn để đọc: ở xa, 300 nhãn chỉ còn là vạch mờ dưới mỗi note. */
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), P = new THREE.Vector3();
export function updateIslands() {
  if (!S.islands || !titles) return;
  centerFree();
  const cam = S.Graph.camera(), px = innerHeight / (2 * Math.tan(cam.fov * Math.PI / 360));  // px của 1 đơn vị ở cách 1 đơn vị
  cam.matrixWorld.extractBasis(X, Y, Z);                                                      // Z chỉ về phía camera
  const eye = cam.position;
  for (const s of titles.children) {
    const { I, wide, px: size } = s.userData;
    const at = P.set(I.x, 0, I.z).sub(eye), depth = -at.dot(Z), side = at.dot(X);
    let top = -Infinity, lit = false;
    for (const n of I.nodes) {
      if (n.x === undefined || !nodeShown(n)) continue;
      lit = lit || nodeActive(n);
      const d = -P.set(n.x, n.y, n.z).sub(eye).dot(Z);
      if (d > 1) top = Math.max(top, (P.dot(Y) + (n.__r || 3)) / d);
    }
    s.visible = S.labelsOn && depth > 1 && top > -Infinity;
    if (!s.visible) continue;
    const unit = px / depth;            // 1 đơn vị ở chỗ đảo bằng bao nhiêu px
    const h = Math.max(11, size * Math.min(1, unit / 0.42)) / unit;
    s.scale.set(h * wide, h, 1);
    s.position.copy(eye).addScaledVector(Z, -depth).addScaledVector(X, side).addScaledVector(Y, top * depth + h * 0.12);
    s.material.opacity = clamp01((depth - I.r * 1.5 - 100) / 250) * (lit ? 1 : 0.15);
  }
  for (const n of S.data.nodes) {
    if (!n.__label || n.x === undefined) continue;
    const high = n.__label.scale.y * px / Math.max(1, eye.distanceTo(P.set(n.x, n.y, n.z)));
    n.__label.material.opacity = clamp01((high - 5) / 3);
  }
}

/* ---------- camera ---------- */
export function frameIslands(ms) {      // thu mọi note đang hiện vào khung, đúng ở mọi góc xoay
  const at = S.data.nodes.filter(n => n.kind === 'note' && nodeShown(n)).map(n => S.islands.targets.get(n));
  if (!at.length) return;
  const c = enclose(at), cam = S.Graph.camera(), t = S.Graph.controls().target;
  const v = fitView(at.map(p => ({ x: p.x - c.x, y: p.y, z: p.z - c.z })), {
    tilt: TILT * 180 / Math.PI, fov: cam.fov, aspect: cam.aspect,
    side: Math.max(0.5, 0.92 - railWidth() / innerWidth), up: 0.84, down: 0.8,
  });
  const az = Math.atan2(cam.position.x - t.x, cam.position.z - t.z), d = Math.max(v.dist, 220), flat = d * Math.cos(TILT);
  S.Graph.cameraPosition({ x: c.x + flat * Math.sin(az), y: v.look + d * Math.sin(TILT), z: c.z + flat * Math.cos(az) },
    { x: c.x, y: v.look, z: c.z }, ms);
}
/* Bay tới một note: từ phía camera đang đứng, nhìn chếch xuống. Bay theo tia từ gốc toạ độ như bố cục
   khác thì camera nằm ngang mặt phẳng đảo, mọi màu dồn thành một vệt. */
export function fromAbove(node, d) {
  const cam = S.Graph.camera().position, dx = cam.x - node.x, dz = cam.z - node.z, l = Math.hypot(dx, dz) || 1;
  const flat = d * Math.cos(TILT) / l;
  return { x: node.x + dx * flat, y: node.y + d * Math.sin(TILT), z: node.z + dz * flat };
}
