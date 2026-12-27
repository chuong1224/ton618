# -*- coding: utf-8 -*-
"""Test xep dao theo nhom mau (W09) — chay CHINH src/cluster-layout.js bang Node.
Bao ve: nhin tu goc camera mac dinh, xoay goc nao note khac mau cung khong lan vao nhau; note ve
dung dao mau va dung muc luc cua no; cung du lieu thi luon cung mot ban do; camera thu du moi note;
nhan ten note khong de nhau va khong nhan nao bi an oan.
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
import { buildIslands, fitView, pickLabels } from %s;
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
plain.forEach(n => link(a[0].own[0], n));                                    // mot note tro toi ca vault
const tag = add('#mix', '', '', 'tag'), bare = add('#bo-trong', '', '', 'tag');
b.own.slice(0, 5).forEach(n => link(tag, n)); c.own.slice(0, 3).forEach(n => link(tag, n));

const data = { nodes, links }, M = buildIslands(data);
const pts = [...M.targets].filter(([n]) => n.kind === 'note').map(([, p]) => p);
const lens = { tilt: 40, fov: 50, aspect: 1.9, side: 0.7, up: 0.84, down: 0.8 }, cam = fitView(pts, lens);
const rad = v => v * Math.PI / 180, dot = (p, q) => p.x * q.x + p.y * q.y + p.z * q.z;
const shoot = (p, az) => {                            // chieu phoi canh bang vector, khong muon cong thuc cua fitView
  const e = rad(lens.tilt), back = { x: Math.cos(e) * Math.sin(az), y: Math.sin(e), z: Math.cos(e) * Math.cos(az) };
  const right = { x: Math.cos(az), y: 0, z: -Math.sin(az) };
  const up = { x: -Math.sin(e) * Math.sin(az), y: Math.cos(e), z: -Math.sin(e) * Math.cos(az) };
  const v = { x: p.x, y: p.y - cam.look, z: p.z }, deep = cam.dist - dot(v, back), f = 1 / Math.tan(rad(lens.fov / 2));
  return { x: dot(v, right) * f / deep, y: dot(v, up) * f / deep };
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
const where = m => JSON.stringify([...m.targets].map(([n, p]) => [n.id, p.x.toFixed(4), p.y.toFixed(4), p.z.toFixed(4)]).sort());
const mixed = xs => xs.map(x => [rnd(1e6), x]).sort((p, q) => p[0] - q[0]).map(x => x[1]);
const bald = { nodes: plain.map(n => ({ ...n, group: 'X' })), links: links.filter(l => plain.some(n => n.id === l.source) && plain.some(n => n.id === l.target)) };
const B = buildIslands(bald);
const asks = Array.from({ length: 400 }, () => ({ x: rnd(1200), y: rnd(700), w: 30 + rnd(40), h: 7, rank: rnd(50) }));
const kept = [...pickLabels(asks)], over = (p, q) => Math.abs(p.x - q.x) <= p.w + q.w && Math.abs(p.y - q.y) <= p.h + q.h;
console.log(JSON.stringify({
  color: pure(plain, n => n.group),
  shelf: pure(plain.filter(n => n.group === 'A' && n !== lost), n => flower(n).key),
  lost: [M.islandOf.get(lost).group, flower(lost).hub !== b.hub],
  twice: flower(twice).hub === a[3].hub,
  spot: nodes.filter(n => { const p = M.targets.get(n); return !p || ![p.x, p.y, p.z].every(Number.isFinite); }).map(n => n.id),
  empty: M.islandOf.get(empty).group, alone: M.islandOf.get(alone).group,
  tag: M.islands.filter(I => I.nodes.includes(tag)).map(I => I.group),
  same: where(M) === where(buildIslands({ nodes: mixed(nodes), links: mixed(links) })),
  frame: [wide / lens.side, high / lens.up, low / lens.down],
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
    fr = o.get("frame") or [9]
    check("CL camera thu du moi note o moi goc xoay ma van vua khit", 0.97 <= max(fr) <= 1.0001, fr)
    check("CL vault khong co muc luc thi moi thu muc cap mot la mot bong",
          o.get("bald") == [31, 17, 12, 11] and o.get("none", 1) is None, o.get("bald"))
    check("CL nhan hien ra khong de nhau, nhan bi an la vi co nhan quan trong hon dung do",
          [o.get("crash"), o.get("wronged")] == [0, 0] and o.get("kept", 0) > 40, [o.get(k) for k in ("crash", "wronged", "kept")])
else:
    print("[SKIP] CL bo cuc dao mau — may khong co Node (app van chi can Python)")

print("\nTONG KET:", ("FAIL %d muc" % len(fails)) if fails else "ALL PASS")
sys.exit(1 if fails else 0)
