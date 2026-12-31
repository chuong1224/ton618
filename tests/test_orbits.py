# -*- coding: utf-8 -*-
"""Test camera bam note (W742) — chay CHINH src/orbits.js bang Node, cac module quanh no la gia.
Bao ve: may ve cham thi camera khong tut lai sau note dang bay, va o 60 khung/giay cam giac nhu cu (16% moi khung).
Ban truoc keo 16% moi KHUNG: 60 khung/giay tre 1,3 don vi, 10 khung/giay tre 12."""
import json, os, shutil, subprocess, sys
sys.dont_write_bytecode = True
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

from _scratch import G3D

fails = []
def check(name, cond, info=""):
    print(("PASS " if cond else "FAIL ") + name + (("  ->  " + repr(info)) if not cond else ""))
    if not cond:
        fails.append(name)

JS = r"""
const fs = require('fs'), vm = require('vm');
const none = () => {}, n = { id: 'a', kind: 'note', x: 0, y: 0, z: 0 };
const target = { x: 0, y: 0, z: 0 }, position = { x: 0, y: 0, z: 100 };
const S = { data: { links: [] }, orbitOn: true, hoverNode: null, islands: { flowers: [], flowerOf: new Map(), targets: new Map() },
  Graph: { controls: () => ({ target }), camera: () => ({ position }) } };
const deps = {
  './state.js': { S, $: () => ({ classList: { contains: () => false } }), byId: new Map([['a', n]]), idOf: x => x },
  './cluster-layout.js': { bend: none },
  './dust.js': { dustRefresh: none, paintDust: none, dustOff: none },
  './pull.js': { pull: { force: 1 }, stepPull: () => false, fallRefresh: none, paintFall: none, fallOff: none },
};
const ctx = vm.createContext({ console, Map, Math, performance: { now: () => 0 } });
const mod = new vm.SourceTextModule(fs.readFileSync(process.argv[1], 'utf8'), { context: ctx });
(async () => {
  await mod.link(name => new vm.SyntheticModule(Object.keys(deps[name]), function () {
    for (const [k, v] of Object.entries(deps[name])) this.setExport(k, v);
  }, { context: ctx }));
  await mod.evaluate();
  const { updateOrbits, ride } = mod.namespace;
  ride(n);
  let now = 1000;
  const bay = (ms, v) => { for (let t = 0; t < 4000; t += ms) { now += ms; n.x += v * ms / 1000; updateOrbits(now); } return n.x - target.x; };
  bay(1000 / 60, 0);
  const tre = { hz60: bay(1000 / 60, 15), hz20: bay(50, 15), hz10: bay(100, 15) };
  bay(1000 / 60, 0);
  const xa = position.z - target.z;
  n.x = target.x + 100; const truoc = target.x; now += 1000 / 60; updateOrbits(now);
  console.log(JSON.stringify({ ...tre, motKhung: target.x - truoc, lechCam: position.x - target.x, xa }));
})().catch(e => { console.error(e.stack); process.exitCode = 1; });
"""

node = shutil.which("node")
if node:
    p = subprocess.run([node, "--experimental-vm-modules", "--eval", JS, os.path.join(G3D, "src", "orbits.js")],
                       capture_output=True, text=True, encoding="utf-8")
    try:
        o = json.loads(p.stdout)
    except ValueError:
        o = {}
    check("OB module chay duoc", p.returncode == 0 and bool(o), p.stderr[-400:])
    check("OB may ve cham 20 va 10 khung/giay: camera khong tre hon luc 60 khung/giay",
          bool(o) and 0 < o["hz60"] < 1.5 and max(o["hz20"], o["hz10"]) <= o["hz60"] * 1.05, o)
    check("OB o 60 khung/giay moi khung keo 16% quang con lai, nhu truoc", bool(o) and abs(o["motKhung"] - 16) < 0.05, o)
    check("OB camera va diem ngam doi cung nhau, goc nhin giu nguyen", bool(o) and abs(o["lechCam"]) < 1e-6 and abs(o["xa"] - 100) < 1e-6, o)
else:
    print("[SKIP] OB camera bam note — may khong co Node (app van chi can Python)")

print("\nTONG KET:", ("FAIL %d muc" % len(fails)) if fails else "ALL PASS")
sys.exit(1 if fails else 0)
