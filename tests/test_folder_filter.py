# -*- coding: utf-8 -*-
"""Test loc thu muc cap mot (W03) — chay CHINH module src/folder-filter.js bang Node.
Bao ve: chon mot thu muc thi chi note/file cua no va tag no dang mang duoc hien;
note o goc vault la mot muc rieng; ten thu muc la tien to cua nhau khong duoc lan."""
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

node = shutil.which("node")
if node:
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
