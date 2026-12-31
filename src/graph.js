/* graph.js — dựng ForceGraph3D + node/link + lọc hiển thị + physics + camera.
   Top-level chỉ ĐỊNH NGHĨA (không gọi chéo module lúc eval) — an toàn với vòng import. */
import * as THREE from 'three';
import { tr } from './i18n.js';
import { S, byId, adjacency, tagOn, extOn, $, esc, idOf, linkKey, icon } from './state.js';
import { glowSprite, glowTexture, coronaTexture, textSprite, sweepLabels } from './sprites.js';
import { hue } from './look.js';
import { bodyMaterial } from './bodies.js';
import { pulses, hotLinks, visitFx, introWaiting } from './effects.js';
import { heatActive, heatNorm } from './heat.js';
import { openReader } from './reader.js';
import { openFileActions } from './file-actions.js';
import { shownIds } from './folder-filter.js';
import { initLinkBatch, markLinksDirty } from './link-batch.js';
import { noteRadius } from './cluster-layout.js';
import { islandLink, islandFade, islandsRefresh, islandsOff, frameIslands, fromAbove, dive } from './islands.js';
import { onHole } from './black-hole.js';
import { initOrbits, ride } from './orbits.js';

/* ---------- node 3D object (theo kind) ---------- */
export function nodeObject(node) {
  const group = new THREE.Group();
  let r, core;
  if (node.kind === 'tag') {
    r = node.__r = 2.2 + Math.min(Math.sqrt(node.degree || 0), 4) * 0.7;
    core = new THREE.Mesh(new THREE.OctahedronGeometry(r * 1.25), bodyMaterial(node, false, false));
  } else if (node.kind === 'file') {
    r = node.__r = 2.1 + Math.min(node.degree || 0, 3) * 0.3;
    core = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 12), bodyMaterial(node, false, true));
  } else {
    r = node.__r = noteRadius(node);
    core = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), bodyMaterial(node, node.hub, true));
  }
  const glow = glowSprite(node.hub ? coronaTexture() : glowTexture('#ffffff'));   // ảnh trắng, applyNodeState nhuộm màu
  const gs = node.__gs = node.hub ? 14 + r * 5.4 : Math.min(r, 5.5) * (node.kind === 'note' ? 4.6 : 3.4);
  if (node.hub) glow.raycast = () => {};         // quầng sao rất rộng: tính vào vùng bấm thì note sát mục lục không bấm trúng được
  glow.scale.set(gs, gs, 1);
  group.add(glow); group.add(core);
  node.__core = core; node.__glow = glow; node.__label = null;
  if (node.kind !== 'file') {
    const label = textSprite(labelText(node), node.hub ? '#ffffff' : hue('note-name'), node.hub);
    label.center.set(0.5, 1 + (r * 1.06 + (node.hub ? 2.2 : 0.8)) / label.scale.y);   // dưới quả cầu THEO MÀN HÌNH, không bị chính nó che
    label.raycast = function (ray, hits) { if (this.material.visible) THREE.Sprite.prototype.raycast.call(this, ray, hits); };   // nhãn đang ẩn thì không bắt chuột
    label.material.visible = false;            // labelRoom (islands.js) nạp ảnh chữ rồi mới cho hiện
    group.add(label);
    node.__label = label;
  }
  applyNodeState(node);
  if (S.islands && introWaiting()) group.scale.setScalar(0.0001);   // chờ màn mở đầu thắp lên
  return group;
}
/* W03: lọc thư mục. Node ngoài thư mục KHÔNG bị gỡ khỏi S.data — nó chỉ không được vẽ
   (nodeVisibility). Nhờ vậy byId vẫn đủ mọi note (Work Map, Reader, 🩺 mở được note ngoài
   thư mục), vị trí không đổi và bỏ lọc là graph về đúng chỗ cũ, không reheat. */
export const nodeShown = x => !S.folderIds || S.folderIds.has(idOf(x));
const linkShown = l => nodeShown(l.source) && nodeShown(l.target);
export function applyFolder() {
  S.folderIds = shownIds(S.data, S.selectedFolder);
  S.Graph.nodeVisibility(nodeShown);
  refreshAllNodes();
  updateStats();
  // Thư viện dựng lại object ở nhịp digest kế tiếp — đợi rồi mới đo khung để camera ôm đúng phần đang hiện
  setTimeout(() => { fitAll(900); pauseRotate(); }, 150);
}
export function nodeActive(n) {
  if (!nodeShown(n)) return false;
  if (!S.selectedGroup) return true;
  return n.kind === 'note' && n.group === S.selectedGroup;
}
export function glowOp(n) {
  const base = n.hub ? 0.62 : 0;       // note không có quầng riêng (chỉ hiện khi agent ghé): bớt ~260 lần vẽ mỗi khung
  return base * (0.35 + S.neon * 1.1);
}
export function applyNodeState(n) {
  if (!n.__core) return;
  const on = nodeActive(n);
  const ha = heatActive();
  const hn = ha ? heatNorm(n) : 0;
  const vf = on ? visitFx(n) : null;               // agent đang xử lý / vừa rời node này
  const sc = (1 + hn * 1.7) * (vf ? 1 + vf.k * (0.3 + 0.14 * vf.breath) : 1);
  n.__core.scale.setScalar(sc);
  n.__glow.scale.set(n.__gs * sc, n.__gs * sc, 1);
  if (!on) {                                       // bị lọc ẩn
    n.__core.material.opacity = 0.045;
    n.__glow.material.opacity = 0;
  } else if (ha) {                                 // heatmap: nóng sáng rực, nguội chìm xuống
    n.__core.material.opacity = 0.2 + 0.8 * Math.max(hn, vf ? vf.k : 0);
    n.__glow.material.opacity = glowOp(n) * (0.45 + 0.55 * hn) + 0.6 * hn;
  } else {
    n.__core.material.opacity = 1;
    n.__glow.material.opacity = glowOp(n);
  }
  if (vf) {                                        // glow mang màu agent, "thở" khi đang xử lý
    n.__glow.material.color.set(vf.color);
    n.__glow.material.opacity = Math.min(0.95, n.__glow.material.opacity + vf.k * (0.4 + 0.2 * vf.breath));
  } else {
    n.__glow.material.color.set(glowColor(n));
  }
  n.__glow.visible = n.__glow.material.opacity > 0.02;
  if (n.__label) n.__label.visible = S.labelsOn && on && (vf ? true : (!ha || hn > 0.15));
}
/* Quầng của mục lục mang màu đảo; note mang màu của chính nó. */
const glowColor = n => (n.hub && S.islands && S.islands.islandOf.has(n) ? S.islands.islandOf.get(n).color : n.color);
export function refreshAllNodes() { S.data.nodes.forEach(applyNodeState); refreshLinkStyles(); }
export const refreshLinkStyles = markLinksDirty;

/* ---------- link accessors ----------
   Trộn màu ở không gian tuyến tính nên độ trong nhỏ vẫn thấy rõ: 0.075 lên màn hình cỡ 30% độ sáng. */
const WIRE = hue('wire'), WIRE_HOVER = `rgba(${hue('wire-hover')},0.72)`;
export const linkActive = l => nodeActive(l.source) && nodeActive(l.target);
export const linkHot = l => (hotLinks.get(linkKey(l)) || 0) > performance.now();
export const linkHovered = l => S.hoverNode && (l.source === S.hoverNode || l.target === S.hoverNode);
export const linkAux = l => (l.source.kind && l.source.kind !== 'note') || (l.target.kind && l.target.kind !== 'note');
export function linkColor(l) {
  if (!linkActive(l)) return `rgba(${WIRE},0.0035)`;
  if (linkHot(l)) return '#ffffff';
  if (linkHovered(l)) return WIRE_HOVER;
  const isl = islandLink(l);
  if (isl) return isl.color;
  return `rgba(${WIRE},${linkAux(l) ? 0.05 : 0.075})`;
}
export function linkWidth(l) {
  if (linkHot(l)) return 2.6;
  if (linkHovered(l)) return 1.2;
  const isl = islandLink(l);
  if (isl) return isl.width;
  return linkAux(l) ? 0.9 : 0.7;
}

/* ---------- lọc hiển thị (tag + đuôi file) ---------- */
export function visibleData() {
  const nodes = S.all.nodes.filter(n =>
    n.kind === 'note' ? true :
    n.kind === 'file' ? extOn.has(n.ext) :
    tagOn.has(n.id));
  const vis = new Set(nodes.map(n => n.id));
  const links = S.all.links.filter(l => vis.has(idOf(l.source)) && vis.has(idOf(l.target)));
  return { nodes, links };
}
const labelText = n => n.stem.length > 30 ? n.stem.slice(0, 29) + '…' : n.stem;
/* Note đổi tên hoặc bị xoá: huỷ ảnh chữ cũ. Gọi SAU applyFilters, tính trên S.all để note đang bị lọc không mất ảnh. */
export const dropOldLabels = () => sweepLabels(new Set(S.all.nodes.filter(n => n.kind !== 'file').map(labelText)));
export function applyFilters() {
  S.data = visibleData();
  indexData();
  retarget();                         // 🪐: chỗ đứng theo data mới + node mới sinh tại chỗ của nó
  softDecay();                        // V4a: reheat do lọc phải ÊM — node cũ đứng yên
  S.Graph.graphData(S.data);
  refreshLinkStyles();
  updateStats();
}
export function updateStats() {
  // Ư2.3: đang lọc → "hiện/tổng" (tổng nhỏ, màu faint); đủ → chỉ một con số.
  // "Hiện" = đang SÁNG trên graph: qua lọc tag/đuôi (gỡ khỏi data) VÀ qua lọc
  // nhóm màu (dim bằng nodeActive — node mờ 0.07 với người dùng là "ẩn").
  const cnt = (nodes, kind) => nodes.filter(n => n.kind === kind).length;
  const vis = kind => S.data.nodes.filter(n => n.kind === kind && nodeActive(n)).length;
  const nodeOf = x => (typeof x === 'object' && x !== null) ? x : byId.get(x);
  const linkVis = l => { const s = nodeOf(l.source), t = nodeOf(l.target); return s && t && nodeActive(s) && nodeActive(t); };
  const fmt = (v, tot) => v === tot ? String(tot) : v + '<i>/' + tot + '</i>';
  $('st-n').innerHTML = fmt(vis('note'), cnt(S.all.nodes, 'note'));
  $('st-l').innerHTML = fmt(S.data.links.filter(linkVis).length, S.all.links.length);
  $('st-f').innerHTML = fmt(vis('file'), cnt(S.all.nodes, 'file'));
  $('st-t').innerHTML = fmt(vis('tag'), cnt(S.all.nodes, 'tag'));
  $('st-gen').textContent = (S.all.meta && S.all.meta.generated) || '—';
}
export function indexData() {
  byId.clear(); adjacency.clear();
  S.data.nodes.forEach(n => { byId.set(n.id, n); adjacency.set(n, []); });
  S.data.links.forEach(l => {
    const s = typeof l.source === 'object' ? l.source : byId.get(l.source);
    const t = typeof l.target === 'object' ? l.target : byId.get(l.target);
    if (s && t) { adjacency.get(s).push(l); adjacency.get(t).push(l); }
  });
  S.folderIds = shownIds(S.data, S.selectedFolder);   // W03: data đổi (tag/đuôi file/vault) → tính lại
}

/* ---------- Ư3.1: thả ghim node (kéo tay = ghim vĩnh viễn, trước đây không có đường gỡ) ---------- */
let _lastClick = { id: null, t: 0 };
export function unpinNode(n) {
  if (n.fx == null && n.fy == null && n.fz == null) return;   // node chưa ghim — không reheat vô cớ
  n.fx = n.fy = n.fz = null;
  pulses.push({ node: n, t0: performance.now(), dur: 900, color: '#ffffff', soft: true });   // nháy xác nhận
  restoreDecay();                     // V4: thả ghim = reheat ĐẦY có chủ đích
  S.Graph.d3ReheatSimulation();
}

/* ---------- physics ---------- */
const nodeKind = x => (x && x.kind) || (byId.get(x) || {}).kind || 'note';
const nodeDeg = x => ((x && typeof x === 'object') ? x : (byId.get(x) || {})).degree || 0;
export function physics(mode, first) {
  const bung = mode === 'bung';
  const uni = mode === 'uni';
  S.mode = mode;
  _bung = bung;
  // File node gần như không đẩy — kẻo 100+ ảnh nổ tung layout và văng ra xa
  // Note co giãn theo degree (V2): hệ số TÁI ĐỊNH TÂM quanh 1 (lá ~0.5, hub trần ×3) —
  // nếu mọi note cùng ≥1 (bản nháp 1+0.35√deg) là bơm phồng toàn cục, graph nổ ×2.4
  // W09: 🪐 mỗi note đã có chỗ riêng, đẩy mạnh là xô nhau khỏi quỹ đạo — chỉ giữ chút xíu cho đỡ cứng
  S.Graph.d3Force('charge').strength(n =>
    n.kind === 'file' ? -10
      : uni ? -6
      : n.kind === 'tag' ? (bung ? -150 : -45)
      : (bung ? -150 : -45) * Math.min(Math.max(0.35 * Math.sqrt(n.degree || 0), 0.5), 3));
  S.Graph.d3Force('link').distance(l => {
    const base = bung ? 85 : 42;
    if (nodeKind(l.source) === 'file' || nodeKind(l.target) === 'file') return base * 0.28;
    if (nodeKind(l.source) === 'tag' || nodeKind(l.target) === 'tag') return base * 0.5;
    // V2: đo theo đầu degree NHỎ hơn — nan hoa lá→hub ngắn (lá quây quanh hub),
    // chỉ xương sống hub-hub mới dài ra; √min chứ không √sum kẻo link lá bị hub kéo dài
    const k = 0.45 + 0.28 * Math.sqrt(Math.min(nodeDeg(l.source), nodeDeg(l.target)));
    return base * Math.min(Math.max(k, 0.7), 2.4);
  });
  // 🪐: orbitPull giữ note ở chỗ của nó. Link note–note và link tag thôi kéo, để nguyên là note bị ghì
  // lửng lơ giữa đường. Link FILE giữ mặc định (mây file phải bám note — chuẩn #11). forceCenter của thư
  // viện phải TẮT: nó dịch cả hệ về trọng tâm mỗi tick, mọi note lệch chỗ đúng một vector chung.
  // Rời 🪐 thì trả lại cả hai như lúc đầu.
  const linkF = S.Graph.d3Force('link'), isFile = x => nodeKind(x) === 'file';
  if (_linkStrength0 === null) _linkStrength0 = linkF.strength();
  if (_centerF0 === undefined) _centerF0 = S.Graph.d3Force('center');
  retarget();
  linkF.strength(uni ? l => (isFile(l.source) || isFile(l.target) ? _linkStrength0(l) : 0) : _linkStrength0);
  S.Graph.d3Force('center', uni ? null : _centerF0);
  S.Graph.d3Force('orbitPull', uni ? orbitPull : null);
  refreshLinkStyles();                // 🪐 vẽ đường nối khác
  restoreDecay();                     // V4b: Calm/🪐 đặc (velocityDecay 0.55) / Bung 0.4; huỷ soft window nếu đang treo
  if (!first) S.Graph.d3ReheatSimulation();
  $('ph-bung').classList.toggle('on', bung);
  $('ph-calm').classList.toggle('on', mode === 'calm');
  $('ph-uni').classList.toggle('on', uni);
}

/* ---------- V4a: reheat-êm khi LỌC ----------
   Bật/tắt chip lọc → graphData() làm lib reheat alpha ĐẦY → cả layout nổ lại dù chỉ
   thêm/bớt vài node. Chữa: quanh reheat-do-lọc tạm đặt alphaDecay 0.09 + velocityDecay
   0.55 — alpha tắt trong ~40 tick, node cũ gần như đứng yên, node mới vẫn kịp tìm chỗ
   theo link force — rồi trả về mặc định. Đếm lùi theo TICK ENGINE (onEngineTick, đăng
   ký trong initGraph) chứ KHÔNG setTimeout wall-clock: tab/pane ẩn rAF đứng nhưng đồng
   hồ vẫn chạy (gotcha #9) — restore bắn trước khi engine kịp tick nào là soft window
   thành vô nghĩa. Đổi preset / thả ghim vẫn reheat ĐẦY có chủ đích — các
   đường đó gọi restoreDecay() trước khi reheat. */
const ALPHA_DECAY = 0.0228;            // mặc định d3
const SOFT_ALPHA_DECAY = 0.09;
const SOFT_V_DECAY = 0.55;
const SOFT_TICKS = 150;                // ~2.5s ở 60fps — quá đủ cho alpha 0.09 tắt hẳn
let _bung = true;                      // physics() cập nhật — restore đúng velocityDecay preset
let _softLeft = 0;                     // onEngineTick đếm lùi, 0 = không trong soft window
export function restoreDecay() {
  _softLeft = 0;
  S.Graph.d3AlphaDecay(ALPHA_DECAY);
  S.Graph.d3VelocityDecay(_bung ? 0.4 : SOFT_V_DECAY);
}
function softDecay() {
  S.Graph.d3AlphaDecay(SOFT_ALPHA_DECAY);
  S.Graph.d3VelocityDecay(SOFT_V_DECAY);
  _softLeft = SOFT_TICKS;
}
export const softTick = () => { if (_softLeft && !--_softLeft) restoreDecay(); };

/* ---------- V3: chống chồng node (collide, luôn bật) ----------
   Bundle không có d3.forceCollide — tự viết pattern orphanPull, ngữ nghĩa theo forceCollide
   gốc: cặp node chạm (dist < r1+r2+pad, r = __r bán kính lõi) bị dịch vận tốc dọc trục nối,
   chia theo r² (node to "nặng" hơn — ít bị đẩy), KHÔNG nhân alpha — nhân alpha là cuối phiên
   lắng lực teo dần, cặp chạm không được gỡ hết. Node ghim (fx) position bị fix nên chỉ node
   tự do bị đẩy ra — kéo node thả đè lên node khác sẽ tự tách. Baseline khi thêm lực: layout
   lắng đã ≈0 cặp chạm (charge degree lo phần lớn) — đây là LƯỚI AN TOÀN cứng cho kéo-ghim,
   vault phình to sau này. O(n²) ~430 node ≈ 92k cặp/tick đo THỰC TẾ
   ~6ms (object node dictionary-mode, property access đắt — không phải phép toán) → GATE
   alpha > 0.03: chỉ chạy pha nóng ~150 tick đầu mỗi reheat (lúc node còn bay, chồng mới
   sinh), pha lắng charge tự giữ khoảng cách, tick về 0 chi phí; kéo node cũng reheat nên
   thả-đè vẫn được tách. Vault phình to mới cần grid hash — đừng tối ưu sớm. */
const COLLIDE_PAD = 2;
const COLLIDE_K = 0.4;
const COLLIDE_ALPHA_MIN = 0.03;
export const collide = (() => {
  let ns = [];
  const f = alpha => {
    if (alpha <= COLLIDE_ALPHA_MIN) return;
    for (let i = 0; i < ns.length; i++) {
      const a = ns[i];
      if (a.x === undefined) continue;
      const ra = a.__r || 3;
      for (let j = i + 1; j < ns.length; j++) {
        const b = ns[j];
        if (b.x === undefined) continue;
        const rb = b.__r || 3;
        const R = ra + rb + COLLIDE_PAD;
        let dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        let d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= R * R) continue;
        if (!d2) {                                 // trùng toạ độ tuyệt đối — jiggle như d3
          dx = (Math.random() - 0.5) * 1e-3;
          dy = (Math.random() - 0.5) * 1e-3;
          dz = (Math.random() - 0.5) * 1e-3;
          d2 = dx * dx + dy * dy + dz * dz;
        }
        const d = Math.sqrt(d2);
        const l = (R - d) / d * COLLIDE_K;
        const wa = rb * rb / (ra * ra + rb * rb);
        a.vx += dx * l * wa; a.vy += dy * l * wa; a.vz += dz * l * wa;
        const wb = 1 - wa;
        b.vx -= dx * l * wb; b.vy -= dy * l * wb; b.vz -= dz * l * wb;
      }
    }
  };
  f.initialize = arr => ns = arr;
  return f;
})();

/* ---------- 🪐 Vũ Trụ: mỗi nhóm màu một đảo ----------
   Mặc định khi mở app. Chỗ đứng do cluster-layout.js tính, phần nhìn ở islands.js; ở đây chỉ kéo note về
   chỗ. LAI chứ không layout chết: không gán fx/fy/fz, collide vẫn chạy, kéo-ghim vẫn được.
   Bản đầu (v1.35–v2.4) xếp cầu lồng cầu theo cây mục lục: rộng gấp 2,3 lần nên lên màn hình nhỏ xíu, mà
   cụm trước vẫn che cụm sau. */
const K_ORBIT = 0.25;                  // vị trí quy định, không phải gợi ý
let targets = null;                    // Map node → {x,y,z}; null = vật lý tự do (Bung / Calm)
let _linkStrength0 = null;             // strength mặc định của link force — lưu 1 lần để trả lại khi rời 🪐
let _centerF0;                         // force 'center' mặc định của thư viện (undefined = chưa lưu)
const orbitPull = (() => {
  const f = alpha => {
    if (!targets) return;
    const K = K_ORBIT * alpha;
    for (const [n, t] of targets) {
      if (n.x === undefined) continue;
      n.vx -= (n.x - t.x) * K; n.vy -= (n.y - t.y) * K; n.vz -= (n.z - t.z) * K;
    }
  };
  f.initialize = () => {};             // chỗ đứng tự quản theo node object — không cần danh sách ns
  return f;
})();
/* Tính lại chỗ đứng. Gọi khi đổi bố cục và mỗi lần data đổi (applyFilters là choke point — phủ luôn
   refreshData). Node MỚI chưa có vị trí sinh NGAY TẠI chỗ của nó, không bay từ gốc toạ độ. */
function retarget() {
  targets = S.mode === 'uni' ? islandsRefresh() : islandsOff();
  if (!targets) return;
  for (const [n, t] of targets)
    if (n.x === undefined) { n.x = t.x; n.y = t.y; n.z = t.z; }
}

/* ---------- camera ---------- */
export function flyTo(node, ms) {
  if (!nodeShown(node)) return;       // W03: note ngoài thư mục đang lọc — đừng bay tới khoảng trống
  const d = 150 + (node.__r || 3) * 10;
  const len = Math.hypot(node.x, node.y, node.z) || 1;
  const k = 1 + d / len;
  ride(node);
  S.Graph.cameraPosition(S.islands ? fromAbove(node, d) : { x: node.x * k, y: node.y * k, z: node.z * k }, node, ms);
  pauseRotate();
}
export function fitAll(ms) {          // ⌖ Toàn cảnh, lọc thư mục, lúc mở app
  ride(null);
  if (S.islands) frameIslands(ms); else S.Graph.zoomToFit(ms, 70);
}
let rotateTimer = null;
export function pauseRotate() {
  if (!$('sw-rotate').classList.contains('on')) return;
  S.Graph.controls().autoRotate = false;
  clearTimeout(rotateTimer);
  rotateTimer = setTimeout(() => {
    if ($('sw-rotate').classList.contains('on')) {
      S.Graph.controls().autoRotate = true;
    }
  }, 9000);
}

/* ---------- Ư1.1: follow guard — camera không giật khỏi tay người dùng ----------
   Mọi cú bay TỰ ĐỘNG theo agent phải qua followFlyTo: (a) user vừa xoay/zoom/kéo canvas
   → follow nhường quyền camera FOLLOW_IDLE ms (cùng tinh thần pauseRotate); (b) node đến
   ĐÃ nằm trong khung nhìn → khỏi bay (hết cảnh camera không bao giờ đứng yên khi hop dày).
   Bay do NGƯỜI DÙNG chủ động (click feed/chuỗi/heatrow/search/reader) vẫn gọi thẳng flyTo. */
const FOLLOW_IDLE = 8000;
let lastUserCam = -1e9;                          // -∞: follow hoạt động ngay từ lúc mở trang
const _pV = new THREE.Vector3();
export function nodeOnScreen(n) {
  if (!S.Graph || n.x === undefined) return false;
  const cam = S.Graph.camera();
  _pV.set(n.x, n.y, n.z).applyMatrix4(cam.matrixWorldInverse);
  if (_pV.z > -1) return false;                  // sau lưng / sát mặt camera — NDC sẽ là toạ độ ảo
  _pV.applyMatrix4(cam.projectionMatrix);        // → NDC (applyMatrix4 đã chia phối cảnh w)
  return Math.abs(_pV.x) < 0.92 && Math.abs(_pV.y) < 0.92;
}
export function followFlyTo(node, ms) {
  if (!$('sw-follow').classList.contains('on')) return;
  if (performance.now() - lastUserCam < FOLLOW_IDLE) return;
  if (nodeOnScreen(node)) return;
  flyTo(node, ms);
}

/* ---------- quầng sáng + khâu cuối ---------- */
/* Chỉ vật tự phát sáng (sao, hạt, vệt agent) vượt ngưỡng 0.85 mới toả quầng. Ngưỡng cũ 0.3 làm cả chữ
   lẫn note toả sáng nên mọi thứ nhoè vào nhau. */
const bloomPower = () => 0.14 + S.neon * 1.5;
export async function addBloom() {
  try {
    // Hụt file thì hỏi lại một lần: mất bước này là mất quầng sáng cả phiên, mà app không báo gì
    const load = path => import(path).catch(() => import(path + '?lai'));
    const [{ UnrealBloomPass }, { FinishPass }] = await Promise.all([
      load('three/addons/postprocessing/UnrealBloomPass.js'), load('./finish.js')]);
    S.bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), bloomPower(), 0.55, 0.85);
    // Quầng vốn mờ nên tính ở nửa cỡ: rẻ hơn khoảng 4 lần, mắt không phân biệt được
    const setSize = S.bloomPass.setSize.bind(S.bloomPass);
    S.bloomPass.setSize = (w, h) => setSize(w / 2, h / 2);
    S.bloomPass.highPassUniforms.smoothWidth.value = 0.35;
    // Bộ làm mờ của thư viện cắt đường cong Gauss ở đúng 1 sigma nên quầng quanh sao nhỏ ra hình vuông.
    // Tính lại cho rìa về gần 0, tổng vẫn bằng 1 để độ sáng không đổi.
    for (const m of S.bloomPass.separableBlurMaterials) {
      const c = m.uniforms.gaussianCoefficients.value, sigma = c.length / 2.7;
      const w = c.map((_, i) => Math.exp(-0.5 * (i / sigma) ** 2)), sum = w.reduce((a, b, i) => a + (i ? 2 * b : b), 0);
      w.forEach((v, i) => { c[i] = v / sum; });
    }
    const composer = S.Graph.postProcessingComposer();
    composer.addPass(S.bloomPass);
    composer.addPass(new FinishPass(S.bloomPass));
  } catch (e) { console.warn('bloom disabled:', e); }
}
export function setNeon(v) {
  S.neon = v;
  if (S.bloomPass) S.bloomPass.strength = bloomPower();
  S.data.nodes.forEach(applyNodeState);
}

/* ---------- khởi tạo Graph (gọi từ boot, sau khi S.all/S.data sẵn sàng) ---------- */
export function initGraph() {
  S.Graph = ForceGraph3D({ controlType: 'orbit' })($('graph'))
    .backgroundColor('#000000')                   // nền do sky.js vẽ, xem lý do ở đầu file đó
    .showNavInfo(false)
    .nodeThreeObject(nodeObject)
    .nodeLabel(n => n.kind === 'file'
      ? `<div class="tt-title">${icon('clip')} ${esc(n.name)}</div><div class="tt-tags">${esc(n.folder)} · ${tr('tt.links', { n: n.degree })}</div>`
      : n.kind === 'tag'
      ? `<div class="tt-title">${esc(n.name)}</div><div class="tt-tags">${n.degree} note</div>`
      : `<div class="tt-title">${esc(n.name)}</div>` +
        (n.summary ? `<div class="tt-sum">${esc(n.summary)}</div>` : '') +
        (n.tags.length ? `<div class="tt-tags">#${n.tags.map(esc).join(' · #')}</div>` : ''))
    .nodeVisibility(nodeShown)
    .linkVisibility(false)                        // W05: thư viện chỉ giữ link cho vật lý, hình do link-batch.js vẽ
    .onNodeClick(n => {
      // Ư3.1: click đúp (≤400ms, cùng node) = thả ghim node đã kéo tay — kéo là cách DUY NHẤT tạo ghim
      const now = performance.now();
      if (_lastClick.id === n.id && now - _lastClick.t < 400) { _lastClick = { id: null, t: 0 }; unpinNode(n); return; }
      _lastClick = { id: n.id, t: now };
      if (n.kind === 'note') openReader(n);
      else if (n.kind === 'file') openFileActions(n);
      else flyTo(n, 1000);
    })
    .showPointerCursor(o => !!o)                  // có onBackgroundClick là thư viện coi cả nền trời như bấm được
    .onBackgroundClick(e => { if (onHole(e.clientX, e.clientY)) { ride(null); dive(1800); pauseRotate(); } })
    .onNodeHover(n => { S.hoverNode = n || null; refreshLinkStyles(); document.body.style.cursor = n ? 'pointer' : 'default'; })
    .onNodeDragEnd(n => { n.fx = n.x; n.fy = n.y; n.fz = n.z; })
    .graphData(S.data);
  initLinkBatch({
    shown: linkShown, color: linkColor, width: linkWidth,
    flowing: l => S.particlesOn && linkActive(l) && !linkAux(l) && (!S.islands || !!islandLink(l).flow),
    particle: l => linkHot(l) ? { color: '#ffffff', width: 3.2 } : { color: (S.islands && S.islands.islandOf.get(l.source) || l.source).color, width: 1.5 },
    fade: l => (S.islands ? islandFade(l) : null),
  });

  // Node mồ côi (degree 0, không dây neo) chỉ chịu lực đẩy -> trôi mãi ra rìa. Lực hút nhẹ về tâm giữ
  // chúng bên trong không gian graph. Note đẩy mạnh gấp ~10 lần file nên phải hút mạnh hơn: hai note lẻ
  // văng xa là đủ làm ⌖ Toàn cảnh thu cả đồ thị còn một góc màn hình (W09). Node đã có chỗ ở 🪐 thì
  // không hút: v2.4 quên điều kiện này nên hai note lẻ nằm lệch khỏi đảo của chúng gần 200 đơn vị.
  const orphanPull = (() => {
    let ns = [];
    const f = alpha => {
      for (const n of ns) if (!n.degree && !(targets && targets.has(n))) {
        const k = (n.kind === 'file' ? 0.04 : 0.12) * alpha;
        n.vx -= n.x * k; n.vy -= n.y * k; n.vz -= n.z * k;
      }
    };
    f.initialize = arr => ns = arr;
    return f;
  })();
  S.Graph.d3Force('orphanPull', orphanPull);
  S.Graph.d3Force('collide', collide);            // V3: chống chồng node — luôn bật
  S.Graph.onEngineTick(softTick);                 // V4a: đồng hồ đếm lùi soft window theo tick engine

  initOrbits();
  S.Graph.controls().autoRotate = true;
  S.Graph.controls().autoRotateSpeed = 0.45;
  // Ư1.1: thao tác chuột/chạm/lăn trên canvas → follow nhường quyền camera (xem followFlyTo)
  ['pointerdown', 'wheel'].forEach(evt =>
    $('graph').addEventListener(evt, () => { lastUserCam = performance.now(); }, { passive: true }));
  $('graph').addEventListener('pointermove', e => { $('graph').style.cursor = onHole(e.clientX, e.clientY) ? 'pointer' : ''; }, { passive: true });
  if (!introWaiting()) setTimeout(() => fitAll(1200), 1600);      // có màn mở đầu thì nó tự đưa camera ra toàn cảnh

  S.trailGroup = new THREE.Group();               // lớp vệt đường đi agent (v1.7)
  S.Graph.scene().add(S.trailGroup);
  // Chưa vẽ vội: khung đầu mà tới trước khâu hậu kỳ thì shader phải dịch hai lần, 1,2 giây thay vì 0,65 (main.js cho chạy lại)
  S.Graph.pauseAnimation();
}
