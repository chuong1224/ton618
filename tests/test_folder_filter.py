# -*- coding: utf-8 -*-
"""Test loc thu muc cap mot (W03) — chay CHINH module src/folder-filter.js bang Node.
Bao ve: chon mot thu muc thi chi note/file cua no va tag no dang mang duoc hien;
note o goc vault la mot muc rieng; ten thu muc la tien to cua nhau khong duoc lan;
mo app khi lan truoc dang loc thi note duoc loc van hien ra (W716: man mo dau tung cho note bi an, ban do trong tron)."""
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
import { folderCounts, shownIds } from %s;
const note = (id, folder) => ({ id, kind: 'note', folder });
const nodes = [
  note('CLAUDE.md', '/'),
  note('Work/a.md', 'Work'), note('Work/x/b.md', 'Work/x'),
  note('Work Map/c.md', 'Work Map'),
  { id: 'Work/x/attachments/p.png', kind: 'file', folder: 'Work/x/attachments' },
  { id: 'Only Files/q.png', kind: 'file', folder: 'Only Files' },
  { id: '#chung', kind: 'tag', folder: '' }, { id: '#rieng', kind: 'tag', folder: '' },
];
const raw = [
  { source: 'Work/a.md', target: '#chung' }, { source: 'Work Map/c.md', target: '#chung' },
  { source: 'Work Map/c.md', target: '#rieng' }, { source: 'Work/a.md', target: 'Work Map/c.md' },
];
// d3 thay id chuoi trong link bang object sau lan nap dau — hai dang phai cho cung ket qua
const at = new Map(nodes.map(n => [n.id, n]));
const live = raw.map(l => ({ source: at.get(l.source), target: at.get(l.target) }));
const pick = (links, f) => { const s = shownIds({ nodes, links }, f); return s && [...s].sort(); };
console.log(JSON.stringify({
  counts: folderCounts(nodes),
  none: pick(raw, null),
  work: pick(raw, 'Work'), workLive: pick(live, 'Work'),
  root: pick(raw, '/'),
}));
"""

# Chay CHINH src/effects.js: note bi loc an thi thu vien khong dung hinh (__threeObj) cho no
MO_DAU = r"""
const fs = require('fs'), vm = require('vm');
let now = 0;
const hien = { id: 'hien', __threeObj: { scale: { x: 0.0001, setScalar(v) { this.x = v; } } } }, an = { id: 'an' };
const bong = { hub: null, x: 0, z: 0 }, nodes = [hien, an], none = () => {};
const S = { data: { nodes }, islands: { islands: [{ nodes }], flowerOf: new Map(nodes.map(n => [n, bong])),
  targets: new Map(nodes.map((n, i) => [n, { x: 20 * i, z: 0 }])),
  core: +process.argv[2], flowers: [{ x: 0, z: 0, sun: hien, all: nodes }] } };
const deps = {
  three: { Vector3: class {}, Color: class {} }, './look.js': { COLORS: {} },
  './state.js': { S, byId: new Map(), adjacency: new Map(), linkKey: none },
  './sprites.js': { HOT: 1, glowSprite: none, glowTexture: none, ringTexture: none, streakTexture: none },
  './graph.js': { applyNodeState: none, refreshLinkStyles: none, followFlyTo: none, linkAux: none, glowOp: none, nodeShown: n => n !== an, fitAll: none },
  './orbits.js': { updateOrbits: none }, './black-hole.js': { updateBlackHole: none, feed: none, glow: { power: 0 } },
  './islands.js': { updateIslands: none, pullBack: none }, './sky.js': { updateSky: none }, './link-batch.js': { emitParticle: none, reveal: { value: 1 } },
  './heat.js': { heatActive: none }, './activity.js': { agentColor: none },
};
const ctx = vm.createContext({ console, Map, Math, performance: { now: () => now }, matchMedia: () => ({ matches: false }), requestAnimationFrame: none, addEventListener: none, removeEventListener: none });
const mod = new vm.SourceTextModule(fs.readFileSync(process.argv[1], 'utf8'), { context: ctx });
(async () => {
  await mod.link(name => new vm.SyntheticModule(Object.keys(deps[name]), function () {
    for (const [k, v] of Object.entries(deps[name])) this.setExport(k, v);
  }, { context: ctx }));
  await mod.evaluate();
  const { startIntro, introWaiting, fxLoop } = mod.namespace;
  startIntro();
  for (now = 1; now < 6000; now += 50) fxLoop(now);
  console.log(JSON.stringify({ co: hien.__threeObj.scale.x, cho: introWaiting(), duongNoi: deps['./link-batch.js'].reveal.value, hoDen: deps['./black-hole.js'].glow.power }));
})().catch(e => { console.error(e.stack); process.exitCode = 1; });
"""

node = shutil.which("node")
if node:
    for ten, tam in (("co ho den", "380"), ("tat ho den", "0")):
        p = subprocess.run([node, "--experimental-vm-modules", "--eval", MO_DAU, os.path.join(G3D, "src", "effects.js"), tam],
                           capture_output=True, text=True, encoding="utf-8")
        check("FF mo app khi dang loc (%s): note duoc loc, duong noi va ho den hien du, man mo dau tu ket thuc" % ten,
              p.stdout.strip() == '{"co":1,"cho":false,"duongNoi":1,"hoDen":1}', p.stdout.strip() or p.stderr[-400:])
    mod = os.path.join(SCRATCH, "folder-filter.mjs")
    shutil.copyfile(os.path.join(G3D, "src", "folder-filter.js"), mod)
    js = JS % json.dumps(pathlib.Path(mod).resolve().as_uri())
    p = subprocess.run([node, "--input-type=module", "--eval", js],
                       capture_output=True, text=True, encoding="utf-8")
    try:
        o = json.loads(p.stdout)
    except ValueError:
        o = {}
    check("FF module chay duoc", p.returncode == 0 and bool(o), p.stderr)
    check("FF dem note theo thu muc cap mot, goc vault dung cuoi, bo thu muc chi co file",
          o.get("counts") == [["Work", 2], ["Work Map", 1], ["/", 1]], o.get("counts"))
    check("FF khong chon thu muc = khong loc", "none" in o and o["none"] is None, o.get("none"))
    want = sorted(["Work/a.md", "Work/x/b.md", "Work/x/attachments/p.png", "#chung"])
    check("FF chon Work: du note con + file + tag dang mang, khong lan 'Work Map'",
          sorted(o.get("work") or []) == want, o.get("work"))
    check("FF link dang object (sau khi graph nap) cho cung ket qua",
          sorted(o.get("workLive") or []) == want, o.get("workLive"))
    check("FF goc vault la mot muc rieng", o.get("root") == ["CLAUDE.md"], o.get("root"))
else:
    print("[SKIP] FF loc thu muc — may khong co Node (app van chi can Python)")

print("\nTONG KET:", ("FAIL %d muc" % len(fails)) if fails else "ALL PASS")
sys.exit(1 if fails else 0)
