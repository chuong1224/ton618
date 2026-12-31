# -*- coding: utf-8 -*-
"""Test xep dao theo nhom mau (W09) va he hanh tinh quanh ho den (W736) — chay CHINH src/cluster-layout.js bang Node.
Bao ve: nhin tu tren xuong 40 do (goc loc thu muc va bay toi note), xoay goc nao note khac mau cung khong lan vao nhau; note ve
dung dao mau va dung muc luc cua no; note bay bao lau cung khong cham nhau, vong ngoai
khong i ach hon vong trong; luc hut cua ho den keo nhon quy dao ma note va he van khong cham nhau, tat thi quy dao tron lai; ho den va vung be cong cua no
khong phu len note nao khi quy dao tron; cung du lieu thi luon cung mot ban do; camera thu du moi note ca o goc 40 do lan goc
thap luc mo app;
nhan ten note khong de nhau va khong nhan nao bi an oan; ten dao khong de nhau.
Do TREN MAN HINH chu khong do trong khong gian: ban cu dat 92% trong khong gian ma mat van thay lan."""
import json, os, pathlib, shutil, subprocess, sys
sys.dont_write_bytecode = True
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

from _scratch import SCRATCH, G3D

fails = []
def check(name, cond, info=""):
    print(("PASS " if cond else "FAIL ") + name + (("  ->  " + repr(info)) if not cond else ""))
    if not cond:
        fails.append(name)

JS = r"""
import { buildIslands, fitView, pickLabels, stackTitles, noteRadius, bend, unbend, stretch, rimOf, ROOM, LENS } from %s;
let seed = 7;
const rnd = n => (seed = (seed * 48271) %% 2147483647) %% n;
const HUB = 'Index / MOC', nodes = [], links = [];
const add = (id, folder, group, kind = 'note') => {
  const n = { id, kind, folder, group, hub: group === HUB, degree: 0, color: '#' + group };
  nodes.push(n); return n;
};
const link = (a, b) => { links.push({ source: a.id, target: b.id }); a.degree++; b.degree++; };
const area = (folder, group, size) => {              // mot muc luc + note cua no, moi note mot thu muc nhu vault that
  const hub = add(folder + '/Index.md', folder, HUB);
  const own = Array.from({ length: size }, (_, i) => add(`${folder}/n${i}/n${i}.md`, `${folder}/n${i}`, group));
  own.forEach(n => link(hub, n));
  return { hub, own };
};
const root = add('Index.md', '/', HUB);
const a = [12, 9, 6, 4].map((k, i) => area('A/a' + i, 'A', k));
const b = area('B', 'B', 16), c = area('C', 'C', 11), d = area('D', 'D', 11);
const empty = add('C/trong/Index.md', 'C/trong', HUB);
[...a, b, c, d].forEach(x => link(root, x.hub)); link(c.hub, empty);
const lost = add('B/lac/lac.md', 'B/lac', 'A'); link(b.hub, lost);          // mau A nam trong muc luc cua mau B
const twice = a[3].own[0]; link(a[0].hub, twice);                            // hai muc luc cung tro toi, muc luc kia dong hon
const alone = add('D/le/le.md', 'D/le', 'D');                                // khong lien ket nao
const plain = nodes.filter(n => !n.hub);
plain.forEach(n => { for (let k = 0; k < 6; k++) link(n, plain[rnd(plain.length)]); });   // noi cheo mau day dac
for (let k = 0; k < 18; k++) plain.forEach(n => link(a[0].own[k %% 6], n));   // sau note rat to trong mot he, moi note tro toi ca vault ba lan
const tag = add('#mix', '', '', 'tag'), bare = add('#bo-trong', '', '', 'tag');
b.own.slice(0, 5).forEach(n => link(tag, n)); c.own.slice(0, 3).forEach(n => link(tag, n));

const data = { nodes, links }, M = buildIslands(data, true);
const pts = [...M.targets].filter(([n]) => n.kind === 'note').map(([, p]) => p);
const lens = { tilt: 40, fov: 50, aspect: 1.9, side: 0.7, up: 0.84, down: 0.8 }, view = fitView(pts, lens);
const rad = v => v * Math.PI / 180, dot = (p, q) => p.x * q.x + p.y * q.y + p.z * q.z;
const shoot = (p, az, cam = view, tilt = lens.tilt) => {                            // chieu phoi canh bang vector, khong muon cong thuc cua fitView
  const e = rad(tilt), back = { x: Math.cos(e) * Math.sin(az), y: Math.sin(e), z: Math.cos(e) * Math.cos(az) };
  const right = { x: Math.cos(az), y: 0, z: -Math.sin(az) };
  const up = { x: -Math.sin(e) * Math.sin(az), y: Math.cos(e), z: -Math.sin(e) * Math.cos(az) };
  const deep = cam.dist - dot(p, back), f = 1 / Math.tan(rad(lens.fov / 2));
  return { x: dot(p, right) * f / deep, y: dot(p, up) * f / deep + cam.lift, scale: f / deep };
};
const turns = Array.from({ length: 24 }, (_, i) => i * Math.PI / 12);
/* 4 note gan nhat TREN MAN HINH: bao nhieu phan cung nhan; lay goc xoay xau nhat */
const pure = (list, label) => Math.min(...turns.map(az => {
  const s = list.map(n => ({ n, ...shoot(M.targets.get(n), az) }));
  return s.reduce((sum, p) => sum + s.filter(q => q !== p)
    .sort((q, r) => Math.hypot(q.x - p.x, q.y - p.y) - Math.hypot(r.x - p.x, r.y - p.y)).slice(0, 4)
    .filter(q => label(q.n) === label(p.n)).length / 4, 0) / s.length;
}));
const flower = n => M.flowerOf.get(n);
let wide = 0, high = 0, low = 0;
for (const az of turns) for (const p of pts) { const q = shoot(p, az); wide = Math.max(wide, Math.abs(q.x) / lens.aspect); high = Math.max(high, q.y); low = Math.max(low, -q.y); }
/* Cho note dung sau `t` giay bay khi tat luc hut: quy dao tron deu */
const later = t => M.flowers.flatMap(f => f.rings.flatMap(r => r.notes.map((n, i) => {
  const a = r.phase + r.speed * t + i * 2 * Math.PI / r.notes.length;
  return { n, x: f.x + r.q * Math.cos(a), y: M.targets.get(n).y, z: f.z + r.q * Math.sin(a) };
})).concat(M.targets.has(f.sun) ? [{ n: f.sun, ...M.targets.get(f.sun) }] : []));
const times = [0, 7, 61, 400, 3600, 86400].map(later);
/* Khe hep nhat giua hai note o MOI thoi diem: hai quy dao khac toc do thi som muon note cung thang hang, nen do bang
   hinh hoc chu khong lay mau theo gio. Gom ca hai note ke nhau tren mot quy dao, va hai he canh nhau. */
const big = ns => Math.max(...ns.map(noteRadius)), rim = f => f.edge + big(f.leaves);
const gap = Math.min(...M.flowers.flatMap((f, i) => {
  const lanes = [{ q: 0, notes: [f.sun] }, ...f.rings], high = r => M.targets.get(r.notes[0]).y;
  return [...lanes.flatMap((p, k) => lanes.slice(k + 1).map(q => Math.hypot(q.q - p.q, high(q) - high(p)) - big(p.notes) - big(q.notes))),
    ...f.rings.filter(r => r.notes.length > 1).flatMap(r => r.notes.map((n, k) =>
      2 * r.q * Math.sin(Math.PI / r.notes.length) - noteRadius(n) - noteRadius(r.notes[(k + 1) %% r.notes.length]))),
    ...M.flowers.slice(i + 1).map(g => Math.hypot(f.x - g.x, f.z - g.z) - rim(f) - rim(g))];
}));
/* Luc hut: do theo hinh hoc tren ca quy dao nhu tren, vi cho hep nhat co khi vai phut moi gap mot lan. Vault mau o tren thua
   qua, khong cham toi cac cai chan trong pullOf(), nen do them vai vault ngau nhien: he rat to dung sat he rat nho, vai note rat
   to. Hat giong chon tu 260 vault sao cho bo bat ky cai chan nao cung co vault do. */
const LAP = Array.from({ length: 240 }, (_, k) => k * Math.PI / 120), apart = (P, Q) => { let m = 1e9; for (const [a, b] of P) for (const [c, d] of Q) { const s = (a - c) ** 2 + (b - d) ** 2; if (s < m) m = s; } return Math.sqrt(m); };
const tightest = (f, force) => {                               // khe hep nhat giua hai note cung he, o moi thoi diem
  const lanes = [{ at: [[f.x, f.z]], big: noteRadius(f.sun) }, ...f.rings.map(r => ({ at: LAP.map(a => bend(f, r, a, force)), big: big(r.notes) }))];
  return Math.min(...lanes.slice(1).map((q, k) => apart(lanes[k].at, q.at) - lanes[k].big - q.big),
    ...f.rings.filter(r => r.notes.length > 1).flatMap(r => { const step = 2 * Math.PI / r.notes.length, near = Math.min(...LAP.map(a => { const [x, z] = bend(f, r, a, force), [u, v] = bend(f, r, a + step, force); return Math.hypot(x - u, z - v); }));
      return r.notes.map((n, k) => near - noteRadius(n) - noteRadius(r.notes[(k + 1) %% r.notes.length])); }));
};
const city = from => { seed = from; const ns = [], ls = [], put = (id, folder, group) => { const n = { id, kind: 'note', folder, group, hub: group === HUB, degree: 0, color: '#' + group }; ns.push(n); return n; };
  const tie = (p, q) => { ls.push({ source: p.id, target: q.id }); p.degree++; q.degree++; }, top = put('Index.md', '/', HUB);
  for (let g = 2 + rnd(5); g--;) for (let s = 2 + rnd(12); s--;) { const folder = `G${g}/S${s}`, hub = put(folder + '/Index.md', folder, HUB); tie(top, hub);
    for (let i = rnd(4) ? 1 + rnd(9) : 25 + rnd(90); i--;) { const n = put(`${folder}/n${i}/n${i}.md`, `${folder}/n${i}`, 'G' + g); tie(hub, n); if (!rnd(7)) n.degree += 200 + rnd(700); } }
  return buildIslands({ nodes: ns, links: ls }, true); };
const now = seed, towns = [M, ...[68, 215, 131, 53, 23, 5].map(k => city(k * 7919))], pulled = [], cross = [], deep = [], lean = [];
seed = now;                                                        // cac phep do sau van dung day so cu
for (const T of towns) for (const f of T.flowers.filter(f => f.rings.length)) {
  const at = LAP.map(a => stretch(f, rimOf(f) * Math.cos(a), rimOf(f) * Math.sin(a))), out = ([x, z]) => Math.hypot(x - f.x, z - f.z);
  pulled.push(tightest(f, 1) - Math.min(2, tightest(f, 0)));       // note da qua to so voi cho cua no thi luc hut khong duoc lam te hon
  deep.push(Math.min(...at.map(([x, z]) => Math.hypot(x, z))) / T.core); lean.push(out(at[0]) / out(at[120]));
  for (const g of T.flowers) if (g !== f && Math.hypot(g.x - f.x, g.z - f.z) < 3 * (f.r + g.r)) cross.push(Math.min(...at.map(([x, z]) => unbend(g, x, z))) - rimOf(g));
}
const round = Math.max(...M.flowers.flatMap(f => f.rings.flatMap(r => LAP.map(a => { const [x, z] = bend(f, r, a, 0); return Math.hypot(x - f.x - r.q * Math.cos(a), z - f.z - r.q * Math.sin(a)); }))));
const hole = shoot({ x: 0, y: 0, z: 0 }, 0), reach = LENS * M.core / ROOM * hole.scale;
const veil = Math.min(...times.map(ps => Math.min(...turns.map(az => Math.min(...ps.map(p => {
  const s = shoot(p, az); return (Math.hypot(s.x - hole.x, s.y - hole.y) - noteRadius(p.n) * s.scale) / reach; }))))));
/* Khung cao va hep: be ngang quyet dinh khoang cach, phan thua tren duoi phai chia deu */
const flat = { ...lens, tilt: 8 }, lowView = fitView(pts, flat), edge = { w: 0, h: 0, l: 0 };
for (const az of turns) for (const p of pts) { const q = shoot(p, az, lowView, 8); edge.w = Math.max(edge.w, Math.abs(q.x) / lens.aspect); edge.h = Math.max(edge.h, q.y); edge.l = Math.max(edge.l, -q.y); }
const slim = fitView(pts, { ...lens, aspect: 0.45 }), ys = turns.flatMap(az => pts.map(p => shoot(p, az, slim).y));
const spare = [lens.up - Math.max(...ys), Math.min(...ys) + lens.down];
const where = m => JSON.stringify([...m.targets].map(([n, p]) => [n.id, p.x.toFixed(4), p.y.toFixed(4), p.z.toFixed(4)]).sort());
const mixed = xs => xs.map(x => [rnd(1e6), x]).sort((p, q) => p[0] - q[0]).map(x => x[1]);
const bald = { nodes: plain.map(n => ({ ...n, group: 'X' })), links: links.filter(l => plain.some(n => n.id === l.source) && plain.some(n => n.id === l.target)) };
const B = buildIslands(bald);
const asks = Array.from({ length: 400 }, () => ({ x: rnd(1200), y: rnd(700), w: 30 + rnd(40), h: 7, rank: rnd(50) }));
const kept = [...pickLabels(asks)], over = (p, q) => Math.abs(p.x - q.x) <= p.w + q.w && Math.abs(p.y - q.y) <= p.h + q.h;
/* Ten dao, dua vao theo thu tu gan truoc: 60 lan, moi lan 9 ten dat bua trong mot vung hep */
const rows = Array.from({ length: 60 }, () => { const ts = Array.from({ length: 9 }, () => ({ x: rnd(500), y: rnd(60), w: 30 + rnd(50), h: 20 })), up = stackTitles(ts);
  const at = ts.map(t => ({ ...t, y: t.y + up.get(t) })); return { hit: at.some((a, i) => at.slice(i + 1).some(b => Math.abs(a.x - b.x) < a.w + b.w && Math.abs(a.y - b.y) < 20 - 1e-9)), first: up.get(ts[0]), low: Math.min(...up.values()), moved: [...up.values()].some(v => v > 0) }; });
console.log(JSON.stringify({
  titles: [rows.filter(r => r.hit).length, rows.filter(r => r.first !== 0 || r.low < 0).length, rows.filter(r => r.moved).length],
  low: [edge.w / lens.side, edge.h / lens.up, edge.l / lens.down],
  color: pure(plain, n => n.group),
  shelf: pure(plain.filter(n => n.group === 'A' && n !== lost), n => flower(n).key),
  lost: [M.islandOf.get(lost).group, flower(lost).hub !== b.hub],
  twice: flower(twice).hub === a[3].hub,
  spot: nodes.filter(n => { const p = M.targets.get(n); return !p || ![p.x, p.y, p.z].every(Number.isFinite); }).map(n => n.id),
  empty: M.islandOf.get(empty).group, alone: M.islandOf.get(alone).group,
  tag: M.islands.filter(I => I.nodes.includes(tag)).map(I => I.group),
  same: where(M) === where(buildIslands({ nodes: mixed(nodes), links: mixed(links) }, true)),
  slow: Math.min(...M.flowers.flatMap(f => f.rings.slice(1).map(r => r.speed * r.q / (f.rings[0].speed * f.rings[0].q)))),
  pulled: Math.min(...pulled), cross: Math.min(...cross), deep: Math.min(...deep), lean: lean.sort((x, y) => x - y)[lean.length >> 1], round,
  gap, veil, count: times[0].length, notes: nodes.filter(n => n.kind === 'note').length,
  frame: [wide / lens.side, high / lens.up, low / lens.down], spare,
  bald: B.islands[0].flowers.map(f => f.leaves.length).sort((x, y) => y - x),
  none: buildIslands({ nodes: [], links: [] }),
  crash: kept.filter(p => kept.some(q => q !== p && over(p, q))).length,
  wronged: asks.filter(p => !kept.includes(p) && !kept.some(q => over(p, q) && q.rank >= p.rank)).length, kept: kept.length,
}));
"""

node = shutil.which("node")
if node:
    mod = os.path.join(SCRATCH, "cluster-layout.mjs")
    shutil.copyfile(os.path.join(G3D, "src", "cluster-layout.js"), mod)
    js = JS % json.dumps(pathlib.Path(mod).resolve().as_uri())
    p = subprocess.run([node, "--input-type=module", "--eval", js],
                       capture_output=True, text=True, encoding="utf-8")
    try:
        o = json.loads(p.stdout)
    except ValueError:
        o = {}
    check("CL module chay duoc", p.returncode == 0 and bool(o), p.stderr[-600:])
    check("CL xoay goc nao thi note canh nhau tren man hinh cung cung mau", o.get("color", 0) >= 0.98, o.get("color"))
    check("CL trong mot dao, note canh nhau cung muc luc", o.get("shelf", 0) >= 0.85, o.get("shelf"))
    check("CL note nam o muc luc cua mau khac van ve dao mau minh", o.get("lost") == ["A", True], o.get("lost"))
    check("CL note theo muc luc cung thu muc, khong theo muc luc dong nhat", o.get("twice") is True)
    check("CL note le, muc luc rong va tag deu co cho",
          o.get("spot") == [] and o.get("empty") == "C" and o.get("alone") == "D" and o.get("tag") == ["B"], o)
    check("CL doi thu tu quet thi ban do khong doi", o.get("same") is True)
    check("CL note bay ca ngay cung khong cham note nao", o.get("gap", 0) >= 2 and o.get("count") == o.get("notes"), [o.get("gap"), o.get("count"), o.get("notes")])
    check("CL luc hut keo quy dao nhon ve phia ho den ma khong note nao cham note nao", o.get("lean", 0) > 1.15 and o.get("pulled", -9) > -0.1, [o.get("lean"), o.get("pulled")])
    check("CL quy dao bi keo nhon khong cham he ben canh, mui nhon dung ngoai dia cua ho den", o.get("cross", -1) >= 2 and o.get("deep", 0) >= 0.699, [o.get("cross"), o.get("deep")])
    check("CL tat luc hut thi moi quy dao tron deu nhu cu", o.get("round", 9) < 1e-6, o.get("round"))
    check("CL vong ngoai cua he nhieu lop luot nhanh khong kem vong trong", o.get("slow", 0) >= 1, o.get("slow"))
    check("CL nhin tu tren xuong 40 do, quy dao tron, thi ho den va vung be cong khong phu len note nao", o.get("veil", 0) >= 1, o.get("veil"))
    fr = o.get("frame") or [9]
    check("CL camera thu du moi note o moi goc xoay ma van vua khit", 0.97 <= max(fr) <= 1.0001, fr)
    lw = o.get("low") or [9]
    check("CL goc thap luc mo app cung thu du moi note o moi goc xoay", 0.97 <= max(lw) <= 1.0001, lw)
    check("CL ten dao khong de nhau, ten gan nhat dung yen, ten xa hon chi nang len", (o.get("titles") or [1])[:2] == [0, 0] and o["titles"][2] > 30, o.get("titles"))
    sp = o.get("spare") or [0, 9]
    check("CL khung cao hon ban do thi ban do nam giua, khong dinh len tren hay xuong duoi", min(sp) > 0.2 and abs(sp[0] - sp[1]) < 0.02, sp)
    check("CL vault khong co muc luc thi moi thu muc cap mot la mot bong",
          o.get("bald") == [31, 17, 12, 11] and o.get("none", 1) is None, o.get("bald"))
    check("CL nhan hien ra khong de nhau, nhan bi an la vi co nhan quan trong hon dung do",
          [o.get("crash"), o.get("wronged")] == [0, 0] and o.get("kept", 0) > 40, [o.get(k) for k in ("crash", "wronged", "kept")])
else:
    print("[SKIP] CL bo cuc dao mau — may khong co Node (app van chi can Python)")

print("\nTONG KET:", ("FAIL %d muc" % len(fails)) if fails else "ALL PASS")
sys.exit(1 if fails else 0)
