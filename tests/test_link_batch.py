# -*- coding: utf-8 -*-
"""Test lop ve gop duong noi + hat (W05) — chay CHINH src/link-batch-math.js bang Node.
Bao ve: link ngoai thu muc dang loc khong duoc ve va khong co hat; doi du lieu giua chung
(link con la id chuoi) thi giu hinh cu thay vi vo khung; hat ban mot luot phai tat o dich;
node dung yen thi khong gui lai toa do."""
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
import { plan, writeEnds, writeDot, liveHops, hopProgress } from %s;
const n = (id, x) => ({ id, x, y: x / 3, z: 0.1 });
const a = n('a', 0), b = n('b', 10), c = n('c', 20);
const ab = { source: a, target: b }, bc = { source: b, target: c };
const st = {
  shown: l => l !== bc, width: () => 0.7, flowing: () => true,
  color: l => l === ab ? 'rgba(150,138,205,0.52)' : '#ffffff',
  particle: () => ({ color: '#04d9ff', width: 1.3 }),
};
const p = plan([ab, bc], st);
const from = new Float32Array(3), to = new Float32Array(3);
const first = writeEnds(p.lines, from, to), still = writeEnds(p.lines, from, to);
b.x = 11;
const moved = writeEnds(p.lines, from, to);
const pos = new Float32Array(3); writeDot(pos, 0, ab, 0.5);
const hop = { t0: 1000 };
let life = 0; while (liveHops([hop], 1000 + life).length) life += 10;
console.log(JSON.stringify({
  lines: p.lines.map(x => [x.link === ab, x.rgb, x.a]),
  dots: p.dots.map(d => [d.link === ab, d.offset]),
  half: plan([ab, { source: 'b', target: 'c' }], st),
  unplaced: plan([{ source: a, target: { id: 'moi' } }], st),
  first, still, moved, toX: to[0], midX: pos[0], start: hopProgress(hop, 1000), life,
}));
"""

node = shutil.which("node")
if node:
    mod = os.path.join(SCRATCH, "link-batch-math.mjs")
    shutil.copyfile(os.path.join(G3D, "src", "link-batch-math.js"), mod)
    js = JS % json.dumps(pathlib.Path(mod).resolve().as_uri())
    p = subprocess.run([node, "--input-type=module", "--eval", js],
                       capture_output=True, text=True, encoding="utf-8")
    try:
        o = json.loads(p.stdout)
    except ValueError:
        o = {}
    check("LB module chay duoc", p.returncode == 0 and bool(o), p.stderr)
    check("LB chi ve link dang hien, tach dung mau va do mo",
          o.get("lines") == [[True, "rgb(150,138,205)", 0.52]], o.get("lines"))
    check("LB link an khong co hat, hat cua mot link cach deu nhau",
          o.get("dots") == [[True, 0], [True, 0.5]], o.get("dots"))
    check("LB link con la id chuoi -> giu hinh cu", "half" in o and o["half"] is None, o.get("half"))
    check("LB node moi chua co toa do -> giu hinh cu",
          "unplaced" in o and o["unplaced"] is None, o.get("unplaced"))
    check("LB node dung yen thi khong gui lai toa do, node doi thi gui",
          [o.get("first"), o.get("still"), o.get("moved"), o.get("toX")] == [True, False, True, 11],
          [o.get(k) for k in ("first", "still", "moved", "toX")])
    check("LB hat nam dung giua duong noi o nua duong", o.get("midX") == 5.5, o.get("midX"))
    check("LB hat ban mot luot xuat phat o nguon va tat sau khi toi dich (~4,4 giay)",
          o.get("start") == 0 and 4300 < o.get("life", 0) < 4500, [o.get("start"), o.get("life")])
else:
    print("[SKIP] LB lop ve gop — may khong co Node (app van chi can Python)")

print("\nTONG KET:", ("FAIL %d muc" % len(fails)) if fails else "ALL PASS")
sys.exit(1 if fails else 0)
