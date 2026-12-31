/* cluster-layout.js — bố cục 🪐: mỗi nhóm màu một ĐẢO, mỗi mục lục một HỆ HÀNH TINH, tất cả quây quanh hố đen ở gốc toạ
   độ. Toán thuần, không chạm DOM/Three nên test được bằng Node; graph.js kéo node về chỗ, orbits.js cho note bay, islands.js
   lo phần nhìn.

   Ba tầng: đảo (nhóm màu) → hệ (một mục lục + note của nó, trong mã là flower) → note. Mọi hệ nằm trên MỘT mặt phẳng
   ngang và là hình tròn không chạm nhau. Nhờ vậy nhìn nghiêng từ trên xuống thì xoay góc nào đảo này cũng không che đảo
   kia. Lực gom cụm cũ (v1.29–v1.31) kéo cụm trong khối cầu: trong không gian 5 note gần nhất 92% cùng màu, nhưng TRÊN MÀN
   HÌNH chỉ 70% vì cụm trước đè cụm sau. */

const HUB = 'Index / MOC';
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const STEP = 24;            // nửa cỡ chỗ của một note: hai note cạnh nhau cách ~43, vừa nhãn tên dài nhất (~41)
const FIRST = 40, LANE = 34;   // quỹ đạo trong cùng, và khe giữa hai quỹ đạo liền nhau
const GAP_FLOWER = 30;      // khe giữa hai hệ trong một đảo
const GAP_ISLAND = 100;     // khe giữa hai đảo — đủ chỗ cho tên đảo phía sau
const TAG_UP = 30;          // tag lơ lửng trên hệ của nó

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

/* ---------- chia note vào đảo và hệ ----------
   Mục lục mang màu của đa số note nó quản; không quản note nào thì theo mục lục con, rồi tới cha.
   Note lạc (mục lục cha thuộc đảo khác) về hệ lớn nhất của đảo mình. Vault không có mục lục thì
   mỗi thư mục cấp một là một hệ. */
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
  for (const [h, g] of tint) {         // mục lục không có note cùng màu: nằm như một note ở hệ của mục lục cha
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

/* Xếp mọi hệ quanh khoảng trống `core` ở gốc toạ độ (chỗ của hố đen). Đảo to vào trước nên nằm sát tâm; mỗi đảo thử
   nhiều hướng rồi giữ cách gọn nhất. Hệ cùng đảo đứng sát nhau, khác đảo thì cách GAP_ISLAND. Đảo không cần tròn: nó ôm
   theo khoảng trống nên cả bản đồ gọn hơn cách cũ xếp hình tròn trong hình tròn. */
const TURN = 48, dirs = Array.from({ length: TURN }, (_, k) => [Math.cos(k * 2 * Math.PI / TURN), Math.sin(k * 2 * Math.PI / TURN)]);
const len = (x, z) => Math.sqrt(x * x + z * z);        // Math.hypot chậm gấp nhiều lần, mà ở đây gọi hàng trăm nghìn lượt
const area = I => I.flowers.reduce((s, f) => s + f.r * f.r, 0);
function settle(islands, weight, core) {
  const done = [];
  const clear = (list, x, z, r) => {
    for (const o of list) { const dx = o.x - x, dz = o.z - z, d = o.r + r; if (dx * dx + dz * dz < d * d - 1e-3) return false; }
    return true;
  };
  const free = (x, z, r, own) => len(x, z) >= core + r - 1e-6 && clear(own, x, z, r + GAP_FLOWER) && clear(done, x, z, r + GAP_ISLAND);
  for (const I of [...islands].sort((a, b) => area(b) - area(a) || (a.key < b.key ? -1 : 1))) {
    const list = [...I.flowers].sort((a, b) => b.r - a.r || (a.key < b.key ? -1 : 1)), [first, ...rest] = list;
    const near = done.map(o => weight(I, o.I)), sum = near.reduce((a, b) => a + b, 0);
    let best = null;
    for (const [cx, cz] of dirs) {
      let q = core + first.r;
      while (!free(cx * q, cz * q, first.r, [])) q += 8;
      const own = [{ x: cx * q, z: cz * q, r: first.r }];
      let mass = first.r ** 2, mx = cx * q, mz = cz * q, cost = q * mass, reach = q + first.r;      // (mx, mz) = trọng tâm của đảo
      for (const f of rest) {
        let spot = null;
        for (const o of own) for (const [dx, dz] of dirs) {
          const R = o.r + f.r + GAP_FLOWER, x = o.x + R * dx, z = o.z + R * dz;
          const c = len(x, z) + 0.9 * len(x - mx, z - mz);
          if ((!spot || c < spot.c - 1e-6) && free(x, z, f.r, own)) spot = { c, x, z };
        }
        if (!spot) { cost = Infinity; break; }
        const m = f.r ** 2, d = len(spot.x, spot.z);
        own.push({ x: spot.x, z: spot.z, r: f.r });
        mx = (mx * mass + spot.x * m) / (mass + m); mz = (mz * mass + spot.z * m) / (mass + m); mass += m;
        cost += d * m; reach = Math.max(reach, d + f.r);
      }
      const pull = sum ? done.reduce((s, o, i) => s + near[i] * len(o.x - mx, o.z - mz), 0) / sum : 0;
      cost = cost / mass + 0.6 * reach + 0.25 * pull;
      if (!best || cost < best.cost - 1e-6) best = { cost, own, mx, mz };
    }
    list.forEach((f, i) => { f.x = best.own[i].x; f.z = best.own[i].z; done.push({ x: f.x, z: f.z, r: f.r, I }); });
    // Tên đảo đứng trên đầu hệ gần trọng tâm nhất. Không đặt ở tâm: đảo cong ôm quanh hố đen thì tâm rơi vào chỗ trống
    const off = f => len(f.x - best.mx, f.z - best.mz);
    I.seats = [...list].sort((f, g) => off(f) - off(g) || (f.key < g.key ? -1 : 1));
  }
}

/* Hệ hành tinh: note nằm trên các quỹ đạo tròn quanh mục lục, note nhiều liên kết ở trong. Các note trên cùng một quỹ
   đạo cách đều nhau và bay cùng tốc độ, hai quỹ đạo cách nhau đủ xa, nên bay cả ngày cũng không note nào chạm note
   nào. Vòng trong quay xong trước, nhưng cố ý không theo đúng định luật Kepler (mũ 1,5): đúng thì vòng ngoài của hệ nhiều
   lớp gần như đứng yên. */
const YEAR = 14;      // giây cho một vòng ở quỹ đạo bán kính FIRST
const SLOW = 0.65;    // chu kỳ tỉ lệ bán kính mũ SLOW. Dưới 1 thì vòng ngoài lướt nhanh hơn vòng trong tính theo đường đi
function system(f) {
  const wide = n => Math.max(STEP, noteRadius(n) + 9) * 1.8, big = ns => Math.max(0, ...ns.map(noteRadius));
  const rest = f.leaves.sort((a, b) => (b.degree || 0) - (a.degree || 0) || byIdStr(a, b));
  f.sun = f.hub || rest[0];              // vault không có mục lục: note nhiều liên kết nhất đứng giữa
  const ns = f.hub ? rest : rest.slice(1), need = ns.reduce((s, n) => s + wide(n), 0);
  let room = 0, k = 0;
  while (room < need) room += 2 * Math.PI * (FIRST + LANE * k++);
  f.rings = [];
  let prev = noteRadius(f.sun) + 3;      // bán kính note to nhất ở quỹ đạo liền trong
  for (let i = 0, from = 0, q = 0; i < k; i++) {
    const share = 2 * Math.PI * (FIRST + LANE * i) / room;                      // chia theo chu vi: quỹ đạo nào cũng thưa như nhau
    const to = i === k - 1 ? ns.length : Math.min(ns.length, from + Math.max(1, Math.round(ns.length * share)));
    const notes = ns.slice(from, to).sort(byIdStr); from = to;
    if (!notes.length) continue;
    const r = big(notes);
    q = Math.max(q + LANE, FIRST, q + prev + r + 8, notes.reduce((s, n) => s + wide(n), 0) / (2 * Math.PI));
    prev = r;
    f.rings.push({ q, notes, big: r, phase: i * GOLDEN + q, speed: 2 * Math.PI / YEAR * (FIRST / q) ** SLOW, warp: 0 });
  }
  f.edge = f.rings.length ? f.rings[f.rings.length - 1].q : STEP * 0.6;
  f.r = Math.ceil((f.edge + Math.max(STEP * 0.45, prev + 2)) / 6) * 6;            // hình tròn của hệ phải chứa trọn note ngoài cùng, kể cả note to
}
const angleOf = (ring, i) => ring.phase + i * 2 * Math.PI / ring.notes.length;

/* ---------- lực hút của hố đen ----------
   Quỹ đạo của mỗi hệ bị kéo nhọn về phía hố đen, càng gần càng mạnh. Note lao nhanh lúc rơi về phía đó, chậm lại lúc vùng ra.
   pull của một hệ = { h: hướng hố đen, tide: kéo dãn cả vành, egg: mũi nhọn }, và mỗi quỹ đạo có warp: nhanh chậm tới đâu.
   Trong hệ toạ độ của mục lục, u chỉ về hố đen, v vuông góc với nó:
     u → u·(1 + 2·tide) + egg·u²/r khi u > 0, v → v·(1 − tide).
   Hai chỗ khác nhau không bao giờ sát lại quá (1 − tide) lần khoảng cách cũ, nên chặn được chuyện note chạm nhau bằng tính
   toán chứ không phải thử: xem pullOf(). `force` 0..1 là công tắc trong Cài đặt; 0 thì quỹ đạo tròn đều. */
const TIDE = 0.13, EGG = 0.5, WARP = 0.45;    // mức kéo của hệ sát hố đen
const SNUG = 2, APART = 8;                    // khe ít nhất giữa hai note cùng hệ, và giữa vành của hai hệ
const DEEP = 0.7;                             // mũi nhọn dừng ở 0,7 bán kính khoảng trống: vừa ra ngoài đĩa của hố đen
const nearness = (R, core) => Math.min(1, (core * 1.45 / R) ** 1.3);
/* Điểm (u, v) trong hệ f, trước khi bị kéo → chỗ thật trên bản đồ. */
export function stretch(f, u, v, force = 1) {
  const p = f.pull, tide = p.tide * force, U = u * (1 + 2 * tide) + p.egg * force * Math.max(u, 0) ** 2 / f.r, V = v * (1 - tide), c = Math.cos(p.h), s = Math.sin(p.h);
  return [f.x + U * c - V * s, f.z + U * s + V * c];
}
/* Chỗ của một vật trên quỹ đạo `ring`, ở góc M nếu nó bay đều. */
export function bend(f, ring, M, force = 1) {
  const a = M + ring.warp * force * Math.sin(M - f.pull.h + 0.6) - f.pull.h;
  return stretch(f, ring.q * Math.cos(a), ring.q * Math.sin(a), force);
}
/* bend() cho card đồ hoạ, sửa một bên thì sửa cả hai. p = (hướng, tide, egg, warp) đã nhân force, r = bán kính hệ. */
export const BEND = `
  vec2 bend(vec2 sun, float M, float q, vec4 p, float r) {
    float a = M + p.w * sin(M - p.x + 0.6) - p.x, u = q * cos(a), v = q * sin(a) * (1.0 - p.y);
    u = u * (1.0 + 2.0 * p.y) + p.z * max(u, 0.0) * max(u, 0.0) / r;
    return sun + vec2(u * cos(p.x) - v * sin(p.x), u * sin(p.x) + v * cos(p.x));
  }`;
/* Ngược với stretch(): điểm (x, z) trên bản đồ vốn cách mục lục của hệ f bao xa. Nhỏ hơn bán kính vành là nằm trong hệ. */
export function unbend(f, x, z) {
  const { h, tide, egg } = f.pull, dx = x - f.x, dz = z - f.z, c = Math.cos(h), s = Math.sin(h);
  const U = dx * c + dz * s, a = 1 + 2 * tide, e = egg / f.r;
  return len(U > 0 && e > 0 ? (Math.sqrt(a * a + 4 * e * U) - a) / (2 * e) : U / a, (dz * c - dx * s) / (1 - tide));
}
export const rimOf = f => f.rings.reduce((m, r) => Math.max(m, r.q + r.big), noteRadius(f.sun));      // mép ngoài cùng của note xa nhất
const LOOP = Array.from({ length: 32 }, (_, k) => [Math.cos(k * Math.PI / 16), Math.sin(k * Math.PI / 16)]);
export const outline = (f, q = rimOf(f), force = 1) => LOOP.map(([c, s]) => stretch(f, q * c, q * s, force));
/* Mức kéo của mọi hệ. Trong một hệ: tide và warp bị chặn sao cho note cùng quỹ đạo và note ở hai quỹ đạo kề nhau vẫn hở SNUG.
   Giữa các hệ: xét từ hệ gần hố đen ra xa, hạ dần mức kéo cho tới khi vành không chạm vành nào đã xét, không chạm hình tròn của
   hệ chưa xét, và mũi nhọn không vào quá DEEP. */
function pullOf(flowers, core) {
  for (const f of flowers) { f.pull = { h: 0, tide: 0, egg: 0 }; for (const r of f.rings) r.warp = 0; }
  if (!core) return;
  const laid = new Map(), away = f => len(f.x, f.z) - f.r;       // hệ đã xét → vành của nó
  for (const f of [...flowers].sort((a, b) => away(a) - away(b) || (a.key < b.key ? -1 : 1))) {
    const near = nearness(len(f.x, f.z), core), rim = rimOf(f), h = Math.atan2(-f.z, -f.x);
    const tight = f.rings.map(({ notes: ns }) => ns.length < 2 ? 0 : SNUG + Math.max(...ns.map((n, i) => noteRadius(n) + noteRadius(ns[(i + 1) % ns.length]))));
    let tide = TIDE * near, prev = { q: 0, big: noteRadius(f.sun) };
    f.rings.forEach((r, i) => {
      tide = Math.min(tide, 1 - (prev.big + r.big + SNUG) / (r.q - prev.q)); prev = r;
      if (tight[i]) tide = Math.min(tide, 1 - tight[i] / (2 * r.q * Math.sin(Math.PI / r.notes.length)));
    });
    tide = Math.max(0, tide);
    f.rings.forEach((r, i) => {        // bay chậm thì note cùng quỹ đạo dồn lại: dây cung ngắn nhất là 2·q·sin((1 − warp)·bước/2)
      const most = tight[i] ? 1 - Math.asin(Math.min(1, tight[i] / (2 * r.q * (1 - tide)))) * r.notes.length / Math.PI : 1;
      r.warp = Math.max(0, Math.min(WARP * near, most));
    });
    const close = flowers.filter(g => g !== f && len(g.x - f.x, g.z - f.z) < 2 * (f.r + g.r)).map(g => ({ g, rim: rimOf(g), loop: laid.get(g) }));
    let own;
    for (let k = 10; k >= 0; k--) {
      f.pull = { h, tide: tide * k / 10, egg: EGG * near * k / 10 }; own = outline(f, rim);
      if (own.every(([x, z]) => len(x, z) >= DEEP * core && close.every(o => o.loop ? unbend(o.g, x, z) >= o.rim + APART : len(x - o.g.x, z - o.g.z) >= o.g.r))
        && close.every(o => !o.loop || o.loop.every(([x, z]) => unbend(f, x, z) >= rim + APART))) break;
    }
    laid.set(f, own);
  }
}

/* Khoảng trống ở tâm lớn theo bản đồ: vault ít note thì hố đen cũng nhỏ lại, lúc nào cũng chiếm cùng một phần màn hình.
   Tính bằng bán kính hố đen: khoảng trống rộng ROOM, và hình phía sau bị bẻ cong tới LENS. LENS phải nhỏ hơn chỗ note gần
   nhất TRÊN MÀN HÌNH ở góc 40°, không thì note hiện một nơi mà bấm trúng một nẻo. Đó là tính cho quỹ đạo tròn: lực hút bật thì
   mũi nhọn lấn vào rìa LENS, note đi qua đó lệch vài điểm ảnh nhưng không bị che. */
export const ROOM = 14.5, LENS = 7.4;
const heart = islands => Math.round(0.53 * Math.sqrt(islands.reduce((s, I) => s + I.flowers.reduce((t, f) => t + (f.r + GAP_ISLAND / 2) ** 2, 0), 0)) / 20) * 20;

/* Bố cục đầy đủ (`hole` = chừa chỗ cho hố đen ở tâm) → { targets: Map(node → {x,y,z}), islandOf: Map(node → đảo),
   flowerOf: Map(note → hệ), islands, flowers: mọi hệ, core: bán kính khoảng trống ở tâm }. orbits.js dời targets theo thời gian. */
export function buildIslands(data, hole = false) {
  const islands = split(data);
  if (!islands.length) return null;
  const targets = new Map(), islandOf = new Map(), flowerOf = new Map();
  for (const I of islands) for (const f of I.flowers) {
    system(f);
    [f.hub, ...f.leaves].forEach(n => { if (n) { islandOf.set(n, I); flowerOf.set(n, f); } });
  }
  // Số đường nối giữa hai hệ / hai đảo → hình nối nhiều nằm gần nhau; log2 để vài link mới không xáo bản đồ
  const pair = (a, b) => a.key < b.key ? a.key + '\n' + b.key : b.key + '\n' + a.key;
  const links = [], tagged = new Map();
  for (const [s, t] of ends(data)) {
    const a = flowerOf.get(s), b = flowerOf.get(t);
    if (a && b && a !== b) links.push(islandOf.get(s) === islandOf.get(t) ? pair(a, b) : pair(islandOf.get(s), islandOf.get(t)));
    const tag = s.kind === 'tag' ? s : t.kind === 'tag' ? t : null, n = tag === s ? t : s;
    if (tag && flowerOf.has(n)) { if (!tagged.has(tag)) tagged.set(tag, []); tagged.get(tag).push(n); }
  }
  const count = tally(links), weight = (a, b) => Math.round(Math.log2(1 + (count.get(pair(a, b)) || 0)));
  const core = hole ? heart(islands) : 0;
  settle(islands, weight, core);
  pullOf(islands.flatMap(I => I.flowers), core);

  for (const I of islands) {
    I.nodes = [];
    for (const f of I.flowers) {
      targets.set(f.sun, { x: f.x, y: 0, z: f.z });
      for (const ring of f.rings) {
        ring.notes.forEach((n, i) => { const [x, z] = bend(f, ring, angleOf(ring, i)); targets.set(n, { x, y: 0, z }); });
      }
      I.nodes.push(...(f.hub ? [f.hub] : []), ...f.leaves);
    }
    I.color = (I.nodes.find(n => !isIndex(n)) || I.nodes[0]).color;
    I.flowers.forEach(f => { f.all = f.hub ? [f.hub, ...f.leaves] : [...f.leaves]; });
  }
  // Tag lơ lửng trên hệ có nhiều note của nó nhất, trong đảo có nhiều note của nó nhất
  const stack = new Map(), size = t => (tagged.get(t) || []).length;
  for (const t of data.nodes.filter(n => n.kind === 'tag').sort((a, b) => size(b) - size(a) || byIdStr(a, b))) {
    const fs = (tagged.get(t) || []).map(n => flowerOf.get(n));
    if (!fs.length) { targets.set(t, { x: 0, y: TAG_UP * 2 + core * 0.6, z: 0 }); continue; }
    const group = topKey(tally(fs.map(f => f.group))), key = topKey(tally(fs.filter(f => f.group === group).map(f => f.key)));
    const f = fs.find(x => x.group === group && x.key === key), k = stack.get(f) || 0;
    stack.set(f, k + 1);
    islands.find(I => I.group === group).nodes.push(t); f.all.push(t);
    targets.set(t, { x: f.x, y: noteRadius(f.sun) + TAG_UP + k * 13, z: f.z });
  }
  return { targets, islandOf, flowerOf, islands, flowers: islands.flatMap(I => I.flowers), core };
}

/* Camera nhìn nghiêng `tilt` độ vào gốc toạ độ: khoảng cách nhỏ nhất để MỌI điểm lọt khung ở MỌI góc xoay, kèm `lift` =
   hình phải dời lên bao nhiêu nửa màn hình cho cân. Dời ở ống kính chứ không dời điểm ngắm, để tâm xoay và tâm phóng to
   luôn là hố đen ở gốc toạ độ. side/up/down = phần nửa khung được dùng (0..1). */
export function fitView(points, { tilt, fov, aspect, side, up, down }) {
  const a = tilt * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), f = 1 / Math.tan(fov * Math.PI / 360);
  // Chỉ note ngoài rìa mới quyết định: đi từ xa vào gần, note nào không cao hơn cũng không thấp hơn mọi note xa hơn nó thì bỏ
  const rim = [], wide = Math.hypot(c, f / (aspect * side)); let hi = -Infinity, lo = Infinity, best = null;
  for (const p of points.map(p => ({ q: Math.hypot(p.x, p.z), y: p.y })).sort((p, q) => q.q - p.q))
    if (p.y > hi || p.y < lo) { rim.push(p); hi = Math.max(hi, p.y); lo = Math.min(lo, p.y); }
  for (let k = -30; k <= 30; k++) {
    const lift = k / 60;
    let dist = 1;
    // Góc xoay xấu nhất tính thẳng ra được: hai bên là chỗ q·√(c² + K²), trên và dưới là lúc điểm đứng ngay trước hay ngay sau tâm
    for (const p of rim) for (const d of [p.q, -p.q]) {
      const v = p.y * c - d * s, near = d * c + p.y * s;           // v = cao/thấp trên màn hình, near = gần camera hơn bao nhiêu
      dist = Math.max(dist, p.y * s + p.q * wide, near + f * (v > 0 ? v / (up - lift) : -v / (down + lift)));
    }
    if (!best || dist < best.dist) best = { dist, lift };
  }
  // Khung cao hơn bản đồ thì nhiều mức dời cho cùng khoảng cách: chọn mức chia đều chỗ thừa trên và dưới
  let top = -Infinity, low = Infinity;
  for (const p of rim) for (const d of [p.q, -p.q]) {
    const y = f * (p.y * c - d * s) / (best.dist - d * c - p.y * s);
    top = Math.max(top, y); low = Math.min(low, y);
  }
  return { dist: best.dist, lift: (up - down - top - low) / 2 };
}

/* Nhãn nào được hiện: không nhãn nào đè nhãn nào, nhãn `rank` cao giành chỗ trước. Mỗi nhãn = { x, y, w, h, rank }
   tính bằng px, w và h là NỬA bề rộng và nửa bề cao. */
export function pickLabels(asks) {
  const kept = [];
  for (const a of [...asks].sort((p, q) => q.rank - p.rank))
    if (kept.every(b => Math.abs(a.x - b.x) > a.w + b.w || Math.abs(a.y - b.y) > a.h + b.h)) kept.push(a);
  return new Set(kept);
}

/* Tên đảo không đè nhau: xếp từ gần tới xa, tên nào chạm tên đã xếp thì nâng lên ngay trên tên đó. Mỗi tên = { x, y, w, h }
   tính bằng px, y là mép dưới và hướng lên, w là NỬA bề rộng. → Map(tên → số px phải nâng). */
export function stackTitles(titles) {
  const kept = [], up = new Map();
  for (const t of titles) {
    let y = t.y;
    for (let hit; (hit = kept.find(k => Math.abs(k.x - t.x) < k.w + t.w && y < k.y + k.h && k.y < y + t.h));) y = hit.y + hit.h;
    kept.push({ ...t, y }); up.set(t, y - t.y);
  }
  return up;
}
