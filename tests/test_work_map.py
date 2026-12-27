# -*- coding: utf-8 -*-
"""Test ban do Work Map tu cap nhat (W711) — chay CHINH module src/work.js bang Node.
Bao ve: ban do dang mo ma registry doi thi ve lai, khong can tat mo; ve lai giu cho cuon,
focus va bo loc; chua doi thi khong ve; loi giua chung thi giu noi dung cu; khong ai nhin
thi khong hoi server. Chi DOM, dong ho va fetch la gia."""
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
const els = new Map(); let active = null, ticks = [], docOn = { visibilitychange() {} }, calls = 0;
const mk = id => { const cls = new Set(); return { id, dataset: {}, scrollTop: 0, scrollLeft: 0, textContent: '', innerHTML: '',
  classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c),
    toggle: (c, on) => { on ? cls.add(c) : cls.delete(c); } },
  contains: () => false, querySelectorAll: () => [], focus() { active = this; } }; };
const $ = id => { if (!els.has(id)) els.set(id, mk(id)); return els.get(id); };

// #wm-graph: gan innerHTML thi mat cho cuon va moi node cu, nhu trinh duyet that.
const graph = $('wm-graph'); let html = '', nodes = [], draws = 0;
Object.defineProperty(graph, 'innerHTML', { get: () => html, set(v) {
  html = v; draws++; graph.scrollTop = 0;
  if (nodes.includes(active)) active = null;
  nodes = [...v.matchAll(/class="wm-node[^"]*" data-id="([^"]*)"/g)].map(m => { const n = mk(''); n.dataset.id = m[1]; return n; });
} });
graph.contains = n => nodes.includes(n);
graph.querySelectorAll = () => nodes;

// Server gia theo dung giao uoc ETag/304 cua /work (ben that: test_vault_switcher).
let items = [], ver = 1, down = false;
const item = (id, bucket) => ({ id, code: id, title: id, group: 'g', bucket });
const fetch = async (url, opt) => {
  calls++;
  if (down) return { ok: false, status: 500, headers: { get: () => null } };
  const tag = '"' + ver + '"';
  if ((opt.headers || {})['If-None-Match'] === tag) return { ok: false, status: 304, headers: { get: () => tag } };
  const counts = { ready: items.filter(i => i.bucket === 'ready').length };
  const body = JSON.stringify({ items, counts, groups: [{ id: 'g', title: 'g' }], gates: {}, host: 'h' });
  return { ok: true, status: 200, headers: { get: () => tag }, json: async () => JSON.parse(body) };
};
const doc = { hidden: false, get activeElement() { return active; }, getElementById: () => null,
  addEventListener: (k, f) => { docOn[k] = f; } };
const deps = {
  './state.js': { $, esc: x => String(x), icon: x => x, byId: new Map(), focusInto() {}, restoreFocus() {} },
  './i18n.js': { tr: (k, v) => k + (v && v.n !== undefined ? '=' + v.n : '') },
  './workspace.js': { wsOpen() {} },
};
const ctx = vm.createContext({ console, Map, Set, JSON, String, Error, document: doc, fetch,
  window: { addEventListener() {} }, requestAnimationFrame() {}, setTimeout() {}, setInterval: f => ticks.push(f) });
const mod = new vm.SourceTextModule(fs.readFileSync(process.argv[1], 'utf8'), { context: ctx });
(async () => {
  await mod.link(name => new vm.SyntheticModule(Object.keys(deps[name]), function () {
    for (const [k, v] of Object.entries(deps[name])) this.setExport(k, v);
  }, { context: ctx }));
  await mod.evaluate();
  const { initWorkMap, openWorkMap, closeWorkMap } = mod.namespace, out = {};
  const nhip = async () => { ticks.forEach(f => f()); for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };
  const ids = () => nodes.map(n => n.dataset.id).join();
  let section = false;
  initWorkMap(() => section);

  await nhip(); out.dongThiKhongHoi = calls;

  items = [item('W1', 'ready'), item('W2', 'waiting_gate')];
  await openWorkMap(); out.luocMo = ids();
  const d0 = draws; await nhip(); out.chuaDoi = [draws - d0, calls];

  graph.scrollTop = 300; active = nodes[1];
  items = [...items, item('W3', 'ready')]; ver++;
  await nhip(); out.tuVeLai = ids(); out.cuon = graph.scrollTop; out.focus = active && active.dataset.id;

  $('wm-ready').onclick();
  items = [...items, item('W4', 'ready')]; ver++;
  await nhip(); out.giuBoLoc = ids();

  down = true; await nhip(); out.loi = ids(); down = false;

  const c1 = calls; doc.hidden = true; await nhip(); out.tabAn = calls - c1;
  items = [...items, item('W5', 'ready')]; ver++;
  doc.hidden = false; docOn.visibilitychange(); for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
  out.hienLaiTab = ids();

  closeWorkMap(); section = true; ver++; items = [item('W9', 'ready')];
  const d1 = draws; await nhip(); out.section = [draws - d1, $('wm-mini').innerHTML];
  console.log(JSON.stringify(out));
})().catch(e => { console.error(e.stack); process.exitCode = 1; });
"""

node = shutil.which("node")
if node:
    p = subprocess.run([node, "--experimental-vm-modules", "--eval", JS, os.path.join(G3D, "src", "work.js")],
                       capture_output=True, text=True, encoding="utf-8")
    try:
        o = json.loads(p.stdout)
    except ValueError:
        o = {}
    check("WM module chay duoc", p.returncode == 0 and bool(o), p.stderr)
    check("WM ban do dang mo, registry doi -> tu hien viec moi",
          (o.get("luocMo"), o.get("tuVeLai")) == ("W1,W2", "W1,W2,W3"), (o.get("luocMo"), o.get("tuVeLai")))
    check("WM ve lai giu cho cuon va focus", (o.get("cuon"), o.get("focus")) == (300, "W2"),
          (o.get("cuon"), o.get("focus")))
    check("WM ve lai giu bo loc 'chi viec lam duoc'", o.get("giuBoLoc") == "W1,W3,W4", o.get("giuBoLoc"))
    check("WM chua doi thi khong ve lai", o.get("chuaDoi") == [0, 2], o.get("chuaDoi"))
    check("WM server loi thi giu noi dung dang xem", o.get("loi") == "W1,W3,W4", o.get("loi"))
    check("WM khong ai nhin (dong ban do, tab an) thi khong hoi server",
          (o.get("dongThiKhongHoi"), o.get("tabAn")) == (0, 0), (o.get("dongThiKhongHoi"), o.get("tabAn")))
    check("WM quay lai tab thi cap nhat ngay", o.get("hienLaiTab") == "W1,W3,W4,W5", o.get("hienLaiTab"))
    check("WM chi mo section: so tom tat cap nhat, khong ve ban do dang dong",
          (o.get("section") or [None, ""])[0] == 0 and "<b>1</b>" in o["section"][1], o.get("section"))
else:
    print("[SKIP] WM ban do tu cap nhat — may khong co Node (app van chi can Python)")

print("\nTONG KET:", ("FAIL %d muc" % len(fails)) if fails else "ALL PASS")
sys.exit(1 if fails else 0)
