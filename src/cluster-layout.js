/* cluster-layout.js — W09: bố cục 🪐 xếp note thành ĐẢO, mỗi nhóm màu một đảo. Toán thuần, không chạm
   DOM/Three nên test được bằng Node; graph.js kéo node về chỗ, islands.js lo phần nhìn.

   Ba tầng: đảo (nhóm màu) → bông (một mục lục + note của nó) → note. Mọi bông nằm trên MỘT mặt phẳng
   ngang, tầng nào cũng là hình tròn không chạm nhau. Nhờ vậy nhìn nghiêng từ trên xuống thì xoay góc
   nào đảo này cũng không che đảo kia. Lực gom cụm cũ (v1.29–v1.31) kéo cụm trong khối cầu: trong không
   gian 5 note gần nhất 92% cùng màu, nhưng TRÊN MÀN HÌNH chỉ 70% vì cụm trước đè cụm sau. */

const HUB = 'Index / MOC';
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const STEP = 24;            // cỡ chỗ của một note: hai note cạnh nhau cách ~43, vừa nhãn tên dài nhất (~41)
const GAP_FLOWER = 18;      // khe giữa hai bông trong một đảo
const GAP_ISLAND = 100;     // khe giữa hai đảo — đủ chỗ cho tên đảo phía sau
const DOME = 0.32;          // mỗi bông hơi vồng lên, mục lục ở đỉnh
const TAG_UP = 30;          // tag lơ lửng trên bông của nó

const isIndex = n => n.group === HUB;
const segs = f => (!f || f === '/') ? [] : String(f).split('/');
const byIdStr = (a, b) => String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
const tally = keys => { const m = new Map(); for (const k of keys) m.set(k, (m.get(k) || 0) + 1); return m; };
/* Khoá đông nhất; hoà thì lấy khoá nhỏ hơn, để kết quả không phụ thuộc thứ tự quét. */
const topKey = m => { let best; for (const e of m) if (!best || e[1] > best[1] || (e[1] === best[1] && e[0] < best[0])) best = e; return best && best[0]; };

export const noteRadius = n => (n.hub ? 3.4 : 2.1) + Math.sqrt(n.degree || 0) * 1.05;

function* ends(data) {      // hai đầu của mỗi link dưới dạng node — link có thể còn là id chuỗi
  const id2n = new Map(data.nodes.map(n => [n.id, n]));
  const res = x => (typeof x === 'object' && x !== null) ? x : id2n.get(x);
  for (const l of data.links) {
    const s = res(l.source), t = res(l.target);
    if (s && t && s !== t) yield [s, t];
  }
}

/* ---------- cây mục lục ----------
   Cây index thật là DAG 2 CHIỀU (index con backlink "←" lên cha → MỌI index đều bị trỏ, tiêu chí root
   "không bị trỏ" phá sản khi probe) → root = index có folder NÔNG nhất ('/'); tie: degree lớn hơn, rồi id.
   FOLDER làm trọng tài cha chính: index nằm TRONG folder nó quản, note folder-per-note nằm dưới đó →
   cha của note = index có link tới nó + folder prefix DÀI nhất của folder note; không index nào link →
   index folder-prefix dài nhất. Cha của INDEX bắt buộc folder NGẮN HƠN HẲN → chuỗi cha giảm dần =
   CẤU TRÚC TỰ DIỆT CYCLE. Con sort theo id trước khi gán: cùng dữ liệu thì luôn cùng bố cục. */
function indexTree(data) {
  const notes = data.nodes.filter(n => n.kind === 'note');
  const idxs = notes.filter(isIndex);
  if (!idxs.length) return null;
  const linkedIdx = new Map();         // note → Set(index có link trực tiếp tới nó)
  const add = (n, i) => { let a = linkedIdx.get(n); if (!a) linkedIdx.set(n, a = new Set()); a.add(i); };
  for (const [s, t] of ends(data)) {
    if (s.kind !== 'note' || t.kind !== 'note') continue;
    if (isIndex(s)) add(t, s);
    if (isIndex(t)) add(s, t);
  }
  const root = [...idxs].sort((a, b) =>
    segs(a.folder).length - segs(b.folder).length ||
    (b.degree || 0) - (a.degree || 0) || byIdStr(a, b))[0];

  const isPrefix = (p, f) => p.length <= f.length && p.every((x, i) => x === f[i]);
  const pickParent = n => {            // cha chính của n (note hoặc index ≠ root)
    const f = segs(n.folder);
    const need = isIndex(n) ? p => p.length < f.length : p => p.length <= f.length;
    const best = pool => {
      let out = null, bl = -1;
      for (const c of pool) {
        if (c === n || !isIndex(c)) continue;
        const p = segs(c.folder);
        if (!need(p) || !isPrefix(p, f)) continue;
        if (p.length > bl || (p.length === bl && out &&
            ((c.degree || 0) > (out.degree || 0) || ((c.degree || 0) === (out.degree || 0) && byIdStr(c, out) < 0))))
          { out = c; bl = p.length; }
      }
      return out;
    };
    return best(linkedIdx.get(n) || []) || best(idxs) || root;
  };
  const parentOf = new Map();          // node → index cha
  const kids = new Map();              // index → { leaves: [], subs: [] }
  idxs.forEach(i => kids.set(i, { leaves: [], subs: [] }));
  for (const n of notes) {
    if (n === root) continue;
    const p = pickParent(n);
    parentOf.set(n, p);
    kids.get(p)[isIndex(n) ? 'subs' : 'leaves'].push(n);
  }
  // sort MỘT lần — mọi chỗ dùng cây phải nhìn cùng một thứ tự
  for (const k of kids.values()) { k.leaves.sort(byIdStr); k.subs.sort(byIdStr); }
  return { root, parentOf, kids };
}

/* ---------- chia note vào đảo và bông ----------
   Mục lục mang màu của đa số note nó quản; không quản note nào thì theo mục lục con, rồi tới cha.
   Note lạc (mục lục cha thuộc đảo khác) về bông lớn nhất của đảo mình. Vault không có mục lục thì
   mỗi thư mục cấp một là một bông. */
function split(data) {
  const tree = indexTree(data), tint = new Map(), islands = new Map();
  const flower = (group, key) => {
    let fs = islands.get(group);
    if (!fs) islands.set(group, fs = new Map());
    let f = fs.get(key);
    if (!f) {
      const hub = typeof key === 'object' ? key : null;
      fs.set(key, f = { group, hub, key: group + '\t' + (hub ? hub.id : key), leaves: [] });
    }
    return f;
  };
  if (tree) {
    const own = h => topKey(tally(tree.kids.get(h).leaves.map(n => n.group))) ||
                     topKey(tally(tree.kids.get(h).subs.map(own).filter(Boolean)));
    const paint = (h, up) => { const g = own(h) || up; tint.set(h, g); tree.kids.get(h).subs.forEach(s => paint(s, g)); };
    paint(tree.root, HUB);
  }
  for (const n of data.nodes) {
    if (n.kind !== 'note' || (tree && isIndex(n))) continue;
    const p = tree && tree.parentOf.get(n);
    flower(n.group, !tree ? segs(n.folder)[0] || '/' : tint.get(p) === n.group ? p : '').leaves.push(n);
  }
  for (const [h, g] of tint) {         // mục lục không có note cùng màu: nằm như một note ở bông cha
    if (islands.has(g) && islands.get(g).has(h)) continue;
    let p = tree.parentOf.get(h);
    while (p && !(tint.get(p) === g && islands.has(g) && islands.get(g).has(p))) p = tree.parentOf.get(p);
    flower(g, p || '').leaves.push(h);
  }
  return [...islands].map(([group, fs]) => {
    const lost = tree && fs.get('');
    if (lost && fs.size > 1) {
      fs.delete('');
      [...fs.values()].sort((a, b) => b.leaves.length - a.leaves.length || (a.key < b.key ? -1 : 1))[0].leaves.push(...lost.leaves);
    }
    return { group, key: group, flowers: [...fs.values()] };
  });
}

/* Tâm + bán kính hình tròn bao ngoài (xấp xỉ: nhích dần về phía hình xa nhất). */
export function enclose(discs) {
  let x = 0, z = 0, r = 0;
  const reach = d => Math.hypot(d.x - x, d.z - z) + (d.r || 0);
  const far = () => discs.reduce((a, b) => reach(b) > reach(a) ? b : a);
  if (!discs.length) return { x, z, r };
  x = discs[0].x; z = discs[0].z;
  for (let i = 0; i < 300; i++) { const d = far(); x += (d.x - x) / (i + 2); z += (d.z - z) / (i + 2); }
  r = reach(far());
  return { x, z, r };
}

/* Xếp hình tròn không chạm nhau: to trước; hình sau áp sát một hình đã xếp, chọn chỗ gần tâm và gần
   những hình nó nối nhiều. Sửa x, z tại chỗ, đưa cả cụm về gốc toạ độ, trả bán kính bao ngoài. */
function pack(discs, weight, gap) {
  const done = [];
  for (const it of [...discs].sort((a, b) => b.r - a.r || (a.key < b.key ? -1 : 1))) {
    let best = null;
    const w = done.map(d => weight(it, d)), sum = w.reduce((a, b) => a + b, 0);
    for (const d of done) for (let k = 0; k < 72; k++) {
      const R = d.r + it.r + gap, x = d.x + R * Math.cos(k * Math.PI / 36), z = d.z + R * Math.sin(k * Math.PI / 36);
      if (done.some(o => o !== d && Math.hypot(o.x - x, o.z - z) < o.r + it.r + gap - 1e-6)) continue;
      const pull = sum ? done.reduce((s, o, i) => s + w[i] * Math.hypot(o.x - x, o.z - z), 0) / sum : 0;
      const cost = Math.hypot(x, z) + 0.6 * pull;
      if (!best || cost < best.cost - 1e-6) best = { cost, x, z };
    }
    it.x = best ? best.x : 0; it.z = best ? best.z : 0;
    done.push(it);
  }
  const c = enclose(done);
  done.forEach(d => { d.x -= c.x; d.z -= c.z; });
  return c.r;
}

/* Bông hướng dương: note nhiều liên kết ở trong, ít liên kết ở ngoài; góc vàng nên không note nào che
   note nào. Bán kính làm tròn lên bội 6: thêm một note thường không làm cả bản đồ xếp lại. */
function bloom(f) {
  f.leaves.sort((a, b) => (b.degree || 0) - (a.degree || 0) || byIdStr(a, b));
  let area = f.hub ? (noteRadius(f.hub) + 16) ** 2 : 0;
  f.at = f.leaves.map((n, i) => {
    const own = Math.max(STEP, noteRadius(n) + 9) ** 2;
    const q = f.hub || i ? Math.sqrt(area + own / 2) : 0;
    area += own;
    return { x: q * Math.cos(i * GOLDEN), z: q * Math.sin(i * GOLDEN), q };
  });
  f.edge = Math.max(STEP * 0.6, ...f.at.map(p => p.q));
  f.r = Math.ceil((f.edge + STEP * 0.45) / 6) * 6;
}

/* Bố cục đầy đủ → { targets: Map(node → {x,y,z}), islandOf: Map(node → đảo), flowerOf: Map(note → bông), islands } */
export function buildIslands(data) {
  const islands = split(data);
  if (!islands.length) return null;
  const targets = new Map(), islandOf = new Map(), flowerOf = new Map();
  for (const I of islands) for (const f of I.flowers) {
    bloom(f);
    [f.hub, ...f.leaves].forEach(n => { if (n) { islandOf.set(n, I); flowerOf.set(n, f); } });
  }
  // Số đường nối giữa hai bông / hai đảo → hình nối nhiều nằm gần nhau; log2 để vài link mới không xáo bản đồ
  const pair = (a, b) => a.key < b.key ? a.key + '\n' + b.key : b.key + '\n' + a.key;
  const links = [], tagged = new Map();
  for (const [s, t] of ends(data)) {
    const a = flowerOf.get(s), b = flowerOf.get(t);
    if (a && b && a !== b) links.push(islandOf.get(s) === islandOf.get(t) ? pair(a, b) : pair(islandOf.get(s), islandOf.get(t)));
    const tag = s.kind === 'tag' ? s : t.kind === 'tag' ? t : null, n = tag === s ? t : s;
    if (tag && flowerOf.has(n)) { if (!tagged.has(tag)) tagged.set(tag, []); tagged.get(tag).push(n); }
  }
  const count = tally(links), weight = (a, b) => Math.round(Math.log2(1 + (count.get(pair(a, b)) || 0)));
  for (const I of islands) I.r = pack(I.flowers, weight, GAP_FLOWER);
  pack(islands, weight, GAP_ISLAND);

  for (const I of islands) {
    I.nodes = [];
    for (const f of I.flowers) {
      f.x += I.x; f.z += I.z;
      const h = DOME * f.edge;
      if (f.hub) targets.set(f.hub, { x: f.x, y: h + 6, z: f.z });
      f.leaves.forEach((n, i) => targets.set(n, { x: f.x + f.at[i].x, y: h * (1 - (f.at[i].q / f.edge) ** 2), z: f.z + f.at[i].z }));
      I.nodes.push(...(f.hub ? [f.hub] : []), ...f.leaves);
    }
    I.color = (I.nodes.find(n => !isIndex(n)) || I.nodes[0]).color;
  }
  // Tag lơ lửng trên bông có nhiều note của nó nhất, trong đảo có nhiều note của nó nhất
  const stack = new Map(), size = t => (tagged.get(t) || []).length;
  for (const t of data.nodes.filter(n => n.kind === 'tag').sort((a, b) => size(b) - size(a) || byIdStr(a, b))) {
    const fs = (tagged.get(t) || []).map(n => flowerOf.get(n));
    if (!fs.length) { targets.set(t, { x: 0, y: TAG_UP * 2, z: 0 }); continue; }
    const group = topKey(tally(fs.map(f => f.group))), key = topKey(tally(fs.filter(f => f.group === group).map(f => f.key)));
    const f = fs.find(x => x.group === group && x.key === key), k = stack.get(f) || 0;
    stack.set(f, k + 1);
    islands.find(I => I.group === group).nodes.push(t);
    targets.set(t, { x: f.x, y: DOME * f.edge + TAG_UP + k * 13, z: f.z });
  }
  return { targets, islandOf, flowerOf, islands };
}

/* Camera nhìn nghiêng `tilt` độ quanh gốc: khoảng cách + độ cao điểm ngắm nhỏ nhất để MỌI điểm lọt khung
   ở MỌI góc xoay. side/up/down = phần nửa khung được dùng (0..1). */
export function fitView(points, { tilt, fov, aspect, side, up, down }) {
  const a = tilt * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), f = 1 / Math.tan(fov * Math.PI / 360);
  const rim = points.map(p => ({ q: Math.hypot(p.x, p.z), y: p.y }));
  const R = Math.max(1, ...rim.map(p => p.q));
  let best = null;
  for (let k = -30; k <= 10; k++) {
    const look = R * k / 100;
    let dist = 1;
    for (const p of rim) for (let i = 0; i < 24; i++) {
      const x = p.q * Math.sin(i * Math.PI / 12), d = p.q * Math.cos(i * Math.PI / 12), y = p.y - look;
      const v = y * c - d * s, near = d * c + y * s;     // v = cao/thấp trên màn hình, near = gần camera hơn bao nhiêu
      dist = Math.max(dist, near + Math.abs(x) * f / (aspect * side), near + f * (v > 0 ? v / up : -v / down));
    }
    if (!best || dist < best.dist) best = { dist, look };
  }
  return best;
}

/* Nhãn nào được hiện: không nhãn nào đè nhãn nào, nhãn `rank` cao giành chỗ trước. Mỗi nhãn = { x, y, w, h, rank }
   tính bằng px, w và h là NỬA bề rộng và nửa bề cao. */
export function pickLabels(asks) {
  const kept = [];
  for (const a of [...asks].sort((p, q) => q.rank - p.rank))
    if (kept.every(b => Math.abs(a.x - b.x) > a.w + b.w || Math.abs(a.y - b.y) > a.h + b.h)) kept.push(a);
  return new Set(kept);
}
