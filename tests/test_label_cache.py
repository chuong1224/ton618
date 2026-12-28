# -*- coding: utf-8 -*-
"""Test bo giu anh chu (W727) — chay CHINH src/label-cache.js bang Node.
Bao ve hai chieu nguoc nhau: thu vien huy node khi loc thu muc thi anh chu phai CON (mat la hinh dung ~1 giay
moi lan bo loc); note doi ten hoac bi xoa thi anh chu phai duoc huy THAT (khong thi bo nho card phinh dan)."""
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
import { labelCache } from %s;
class Tex { constructor() { this.freed = 0; } dispose() { this.freed++; } }
const made = [], make = () => { const t = new Tex(); made.push(t); return t; };
const c = labelCache();
const a = c.take('A', 'thuong', make), hub = c.take('A', 'sao', make), b = c.take('B', 'thuong', make);
a.dispose(); b.dispose();                                     // thu vien huy node cu
const kept = [a.freed, b.freed, c.take('A', 'thuong', make) === a, c.take('B', 'thuong', make) === b, hub !== a, made.length];
c.sweep(new Set(['A', 'C']));                                 // note B doi ten thanh C
const swept = [a.freed, hub.freed, b.freed];
b.dispose();                                                  // nhan cu ve them mot khung roi thu vien moi go
const late = b.freed;
const again = c.take('B', 'thuong', make);
console.log(JSON.stringify({ kept, swept, late, fresh: again !== b && made.length === 4 }));
"""

node = shutil.which("node")
if node:
    mod = os.path.join(SCRATCH, "label-cache.mjs")
    shutil.copyfile(os.path.join(G3D, "src", "label-cache.js"), mod)
    js = JS % json.dumps(pathlib.Path(mod).resolve().as_uri())
    p = subprocess.run([node, "--input-type=module", "--eval", js],
                       capture_output=True, text=True, encoding="utf-8")
    try:
        o = json.loads(p.stdout)
    except ValueError:
        o = {}
    check("LC module chay duoc", p.returncode == 0 and bool(o), p.stderr)
    check("LC thu vien huy node thi anh chu van con, dung lai khong ve anh moi",
          o.get("kept") == [0, 0, True, True, True, 3], o.get("kept"))
    check("LC ten khong con thi huy that, ten con dung thi giu ca hai kieu chu", o.get("swept") == [0, 0, 1], o.get("swept"))
    check("LC sau khi don, thu vien go nhan cu thi card duoc don not", o.get("late") == 2, o.get("late"))
    check("LC ten quay lai thi co anh moi, khong dung anh da huy", o.get("fresh") is True, o.get("fresh"))
else:
    print("[SKIP] LC bo giu anh chu — may khong co Node (app van chi can Python)")

print("\nTONG KET:", ("FAIL %d muc" % len(fails)) if fails else "ALL PASS")
sys.exit(1 if fails else 0)
