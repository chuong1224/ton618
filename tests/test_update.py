# -*- coding: utf-8 -*-
"""Test bao co ban moi tren repo (W69) — kiem TINH + kiem HANH VI, khong goi mang that.

Ba dieu tuyet doi khong duoc vo, moi dieu mot may gac:

  1. KHONG goi ra internet khi nguoi dung chua dong y. App hua "chay hoan toan local";
     day la cho dau tien no mo ket noi ra ngoai, nen consent la cua chan cung. Kiem 2
     thay _api bang mot ham NEM ra loi: chua consent ma refresh() van chay tron nghia
     la khong ai goi mang.
  2. KHONG tu cap nhat de len viec cua nguoi dung. pull chi duoc chay khi la clone that,
     co origin, khong detached, tree sach — va chi bang --ff-only.
  3. Semver KHONG duoc chep ra hang so thu hai; no phai derive tu badge index.html
     (contract 2i cua selfcheck gac badge chi xuat hien 1 lan).
"""
import io, json, os, re, shutil, subprocess, sys, tempfile
sys.dont_write_bytecode = True
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

from _scratch import G3D, SCRATCH

sys.path.insert(0, G3D)
import activity_paths                      # noqa: E402
import update_check as U                   # noqa: E402

SRC = os.path.join(G3D, "src")
fails = []


def check(name, cond, info=""):
    print(("PASS " if cond else "FAIL ") + name + (("  ->  " + repr(info)) if not cond else ""))
    if not cond:
        fails.append(name)


def read(p):
    with io.open(p, encoding="utf-8") as f:
        return f.read()


serve = read(os.path.join(G3D, "serve.py"))
main_js = read(os.path.join(SRC, "main.js"))
upd_js = read(os.path.join(SRC, "update.js"))
html = read(os.path.join(G3D, "index.html"))
i18n = read(os.path.join(SRC, "i18n.js"))
mod = read(os.path.join(G3D, "update_check.py"))

# --- 1: khai bao vao APP_PY/_VERSION_FILES do selfcheck 2j/2k gac tong quat (W426) ---

# --- 2: CHUA dong y => TUYET DOI khong goi mang ---
_tmp = os.path.join(SCRATCH, "update-state")
if os.path.isdir(_tmp):
    shutil.rmtree(_tmp)
os.makedirs(_tmp)
os.environ["LOCALAPPDATA"] = _tmp                 # state file ra thu muc tam


def _boom(*a, **k):
    raise AssertionError("da goi ra internet khi CHUA duoc dong y")


_real_api = U._api
U._api = _boom
try:
    U.save_state({})                              # khong co consent
    U.refresh(force=True)
    ok_no_net = True
except AssertionError:
    ok_no_net = False
check("2 chua dong y thi KHONG goi ra internet", ok_no_net)

# ...va da dong y thi moi goi (cung ham gia, lan nay ky vong CO goi)
U.save_state({"consent": True})
called = {"n": 0}


def _count(path):
    called["n"] += 1
    return None, "offline", 0                     # gia lam mat mang


U._api = _count
U.refresh(force=True)
check("2 da dong y thi co di hoi", called["n"] >= 1, called["n"])

# --- 3: loi mang KHONG duoc lam hong state cu ---
U.save_state({"consent": True, "behind": 3, "latest": "v9.9.9",
              "versions": [{"tag": "v9.9.9", "summary": "x"}]})
U._api = lambda p: (None, "offline", 0)
st = U.refresh(force=True)
check("3 mat mang van giu ket qua cu", st.get("behind") == 3 and st.get("latest") == "v9.9.9", st)
check("3 mat mang co ghi lai ly do", st.get("error") == "offline", st.get("error"))

# --- 4: rate limit => ton trong X-RateLimit-Reset, khong thu lai mu ---
U.save_state({"consent": True})
U._api = lambda p: (None, "rate_limit", 4102444800)      # reset o tuong lai xa
U.refresh(force=True)
st = U.load_state()
check("4 bi rate limit thi hen gio thu lai", float(st.get("retry_after") or 0) > 0, st.get("retry_after"))
hit = {"n": 0}


def _should_not_run(path):
    hit["n"] += 1
    return None, "offline", 0


U._api = _should_not_run
U.refresh()                                        # KHONG force: phai bi chan boi retry_after
check("4 chua toi gio hen thi khong goi lai", hit["n"] == 0, hit["n"])

# --- 4c (W623): Windows giu file state vai tram ms (Defender/indexer) -> os.replace ra
#     WinError 5. Do that 04/12/2026 trong selfcheck song song; ghi consent khong duoc
#     do loi tam thoi do (W536 da bo nuot loi ghi).
import threading as _th
U.save_state({"consent": True})
_holder = open(U.state_path(), "rb")              # CRT open: khong co FILE_SHARE_DELETE
_th.Timer(0.3, _holder.close).start()
try:
    U.save_state({"consent": False, "asked": True})
    _ok_locked = U.load_state().get("asked") is True
except OSError as _exc:
    _ok_locked = _exc
finally:
    _holder.close()
check("4c ghi state doi khoa tam cua Windows roi van ghi duoc", _ok_locked is True, _ok_locked)

# --- 4b (W622): origin khong doc duoc (repo private, API khong xac thuc tra 404)
#     => kiem kenh goc CANONICAL_REPO thay vi bao loi mai mai; fork public giu kenh rieng ---
_real_git = U._git


def _fake_api(readable):
    seen = []

    def api(path):
        seen.append(path)
        slug = path.split("/repos/", 1)[1].split("/tags", 1)[0].split("/compare", 1)[0]
        if slug not in readable:
            return None, "http_404", 0
        if "/compare/" in path:
            return {"commits": []}, None, 0
        return [{"name": "v99.0.0", "commit": {"sha": "s"}}], None, 0
    return api, seen


try:
    U._git = lambda *a, **k: "https://github.com/someone/private-copy.git"
    U.save_state({"consent": True})
    U._api, _seen = _fake_api({U.CANONICAL_REPO})
    st = U.refresh(force=True)
    check("4b origin 404 => roi ve kenh goc, khong bao loi",
          st.get("error") is None and st.get("repo") == U.CANONICAL_REPO
          and st.get("latest") == "v99.0.0", (st, _seen))

    U._git = lambda *a, **k: "https://github.com/another/fork.git"
    U.save_state({"consent": True})
    U._api, _seen = _fake_api({"another/fork", U.CANONICAL_REPO})
    st = U.refresh(force=True)
    check("4b fork doc duoc => giu kenh fork, khong hoi kenh goc",
          st.get("repo") == "another/fork"
          and not any(U.CANONICAL_REPO in p for p in _seen), (st, _seen))

    U._git = lambda *a, **k: "https://github.com/" + U.CANONICAL_REPO + ".git"
    U.save_state({"consent": True})
    U._api, _seen = _fake_api(set())
    st = U.refresh(force=True)
    check("4b chinh kenh goc 404 => bao loi, hoi dung mot lan",
          st.get("error") == "http_404" and len(_seen) == 1, (st, _seen))
finally:
    U._git = _real_git
U._api = _real_api

# --- 5: dem so ban thieu, bo qua tag khong phai semver ---
tags = [{"name": n, "commit": {"sha": n}} for n in
        ("v1.50.0", "v1.49.0", "v1.48.2", "nightly", "v1.9.0", "khong-phai-tag")]
check("5 dem dung so ban moi hon", len(U._newer_tags(tags, "v1.48.2")) == 2,
      [t for t, _ in U._newer_tags(tags, "v1.48.2")])
check("5 sap xep moi nhat truoc", U._newer_tags(tags, "v1.48.2")[0][0] == "v1.50.0")
check("5 bo qua tag khong phai semver", all(U.parse_semver(t) for t, _ in U._newer_tags(tags, "v1.0.0")))
check("5 so sanh theo SO chu khong theo chu cai",
      len(U._newer_tags([{"name": "v1.9.0", "commit": {"sha": "x"}}], "v1.10.0")) == 0)

# --- 6: semver derive tu badge, KHONG co hang so thu hai ---
check("6 app_version doc duoc tu index.html", bool(activity_paths.app_version(G3D)))
check("6 update_check.py KHONG chua hang so version",
      not re.search(r"=\s*[\"']v\d+\.\d+\.\d+[\"']", mod))

# --- 7: pull chi khi AN TOAN, va chi --ff-only ---
check("7 pull dung --ff-only (khong merge/rebase)", '"--ff-only"' in mod)
# Kiem DUNG cac lenh git duoc dung, khong san chuoi: ban dau kiem "reset" not in mod
# thi do ngay, vi chu do nam trong X-RateLimit-Reset — duong tinh gia cua chinh may gac.
_git_calls = re.findall(r'\[\s*"git"\s*,(.*?)\]', mod, re.S) + re.findall(r'_git\(\s*\[(.*?)\]', mod, re.S)
_danger = [g.strip() for g in _git_calls
           if re.search(r'"(reset|clean|checkout|push|fetch\s*--force)"|--hard|--force', g)]
check("7 khong lenh git nao pha huy (reset/clean/checkout/--hard)", not _danger, _danger)
check("7 co doc duoc lenh git de kiem (may gac khong rong)", len(_git_calls) >= 3, len(_git_calls))

# --- 7b: MOI lan spawn phai giau cua so console ---
# Server chay bang pythonw (khong console) nen spawn mot chuong trinh console ma thieu
# CREATE_NO_WINDOW la Windows cap cho no mot cua so moi -> nguoi dung thay khung den
# nhap nhay roi tat, cam giac "app nay co gi do khong on". Anh Chuong bao dung trieu
# chung do ngay 29/07: status() goi 5 lenh git moi request nen no loe may lan lien.
# Phai soi TUNG CHO GOI, khong duoc dem chuoi toan file: ban dau kiem
# mod.count("no_window_kwargs()") >= so_spawn thi go that mot cho van ALL PASS, vi
# chinh docstring cua _git co nhac ten ham do nen dem bu vao. Day la lan thu BA trong
# ngay mot may gac cua minh do sai — dung lan nao cung la "dem chuoi thay vi soi cau
# truc". Nay cat dung than lenh goi roi moi kiem.
_spans = []
for _m in re.finditer(r"subprocess\.(?:run|Popen)\(", mod):
    _tail = mod[_m.end():]
    _stop = _tail.find("\n    except")
    _spans.append(_tail[:_stop if _stop > 0 else 400])
check("7b co spawn tien trinh trong module (may gac khong rong)", len(_spans) >= 2, len(_spans))
_naked = [s.strip()[:60] for s in _spans if "no_window_kwargs()" not in s]
check("7b moi cho spawn deu truyen no_window_kwargs()", not _naked, _naked)
_tmp_prefix = "kb-test-update-"
# Thu muc tam do TemporaryDirectory so huu vong doi (W293) - khong khang dinh lai hanh vi
# cua stdlib (W426).
with tempfile.TemporaryDirectory(prefix=_tmp_prefix, dir=SCRATCH) as _precheck_tmp:
    ok, why = U.pull_precheck(_precheck_tmp)       # thu muc trong: khong phai repo
    check("7 thu muc khong phai repo thi tu choi", ok is False and why == "not_a_repo", (ok, why))

with tempfile.TemporaryDirectory(prefix=_tmp_prefix, dir=SCRATCH) as _pull_tmp:
    res = U.pull(_pull_tmp)
    # Ly do phai la not_a_repo (precheck chan): bo precheck thi `git pull` van chay
    # va hong voi pull_failed/git_failed - ok False ma chua he "tu choi truoc".
    check("7 pull() tu choi truoc khi chay git",
          res.get("ok") is False and res.get("reason") == "not_a_repo", res)

# --- 8: khong tu reload sau khi cap nhat (khong cuop tab dang doc) ---
check("8 update.js khong tu goi location.reload()", "location.reload()" not in upd_js)

# --- 8b: 2 cua ghi PHAI goi bang POST ---
# Ban dau consent goi bang GET: dai hoi an di, nguoi dung tuong da tra loi xong, ma
# server khong ghi nhan gi ca — lan sau mo lai van hoi. Khong may gac tinh nao bat
# duoc, chi bam that moi lo ra. Nay chot lai bang kiem.
def _call_stmt(js, route):
    """Cat tu cho goi `route` toi dau cham phay ket cau. KHONG dung [^)]* — doi so co
    the chua dau ngoac (toan tu ba ngoi), cat theo ) dau tien la cat cut mat method:
    POST roi bao do oan. Chinh may gac nay da tung do vi ly do do."""
    i = js.find("fetch('" + route)
    return js[i:js.find(";", i)] if i >= 0 else ""


for _route in ("/update-consent", "/update-pull"):
    _stmt = _call_stmt(upd_js, _route)
    check("8b goi %s bang POST" % _route, "method: 'POST'" in _stmt, _stmt[:120])

# --- 9: server co du 3 cua, va GET khong tu hoi mang ---
for p in ('path == "/update"', 'path == "/update-consent"', 'path == "/update-pull"'):
    check("9 serve.py co route %s" % p.split('"')[1], p in serve)
_upd = serve[serve.find('if path == "/update":'):]
_upd = _upd[:_upd.find("\n        if path ==", 1)]
_upd = "\n".join(l for l in _upd.splitlines() if not l.lstrip().startswith("#"))   # bo chu thich
_gate = re.search(r'\n(\s*)if qs\.get\("refresh"[^\n]*== "1":\n((?:\1\s+[^\n]*\n)+)', _upd)
check("9 GET /update chi hoi mang khi co ?refresh=1 (refresh() nam TRONG nhanh do)",
      bool(_gate) and "update_check.refresh(" in _gate.group(2)
      and _upd.count("update_check.refresh(") == 1, _upd[:400])

# --- 10: TTL khong duoc ha xuong duoi 1 ngay (quota 60 req/gio theo IP) ---
check("10 TTL >= 1 ngay", U.TTL >= 24 * 3600, U.TTL)

# --- 10b: PHAI co duong DOI Y luon co mat ---
# Ban v1.50.x hoi dong y dung mot lan roi khoa cung lua chon: bat roi khong tat duoc, lo
# bam Khong thi vinh vien khong bat lai. Badge KHONG thay duoc vai nay vi no chi hien khi
# dang thieu ban. Nen so version phai bam duoc, va panel phai co nut doi y.
check("10b so version bam duoc (id=app-ver)", 'id="app-ver"' in html)
check("10b app-ver mo panel update", "'app-ver'" in upd_js)
# Noi day: dong dinh nghia `function toggleConsent` khong duoc tinh (W426). Khoa dich
# upd.consent.on/off + upd.disabled do test_i18n #2 (VI==EN) + #4 (khoa tr() co that) gac.
check("10b panel co nut doi y consent (nut noi vao toggleConsent)",
      'id="upd-consent"' in html
      and re.search(r"\$\('upd-consent'\)\.onclick\s*=\s*toggleConsent\b", upd_js))

# --- 11: badge nam CUNG DONG voi so version (bai hoc W43/W65) ---
m = re.search(r'<div class="sub">(.*?)</div>', html, re.S)
check("11 badge update nam trong div.sub", bool(m) and 'id="update-badge"' in m.group(1))

# --- 12: khoa DONG upd.cant.<ly do> - test_i18n khong thay khoa ghep chuoi nen day la
# may gac duy nhat. Ly do rut tu CHINH update_check.py (khong chep tay danh sach).
parts = i18n.split("\n  en: {")
vi_b, en_b = parts[0], (parts[1] if len(parts) > 1 else "")
_reasons = sorted(set(re.findall(r'return False, "(\w+)"', mod))
                  | set(re.findall(r'"reason": "(\w+)"', mod)))
check("12 rut duoc ly do tu update_check.py (may gac khong rong)", len(_reasons) >= 4, _reasons)
_miss = [r for r in _reasons
         if ("'upd.cant.%s'" % r) not in vi_b or ("'upd.cant.%s'" % r) not in en_b]
check("12 moi ly do tu choi pull co khoa upd.cant.* o ca vi lan en", not _miss, _miss)

# --- 13: main.js that su noi module vao ---
check("13 main.js goi initUpdate()", "initUpdate();" in main_js)
check("13 main.js goi pollUpdate luc boot", "pollUpdate(true)" in main_js)
fx = re.search(r"window\.__fx\s*=\s*\{(.*?)\};", main_js, re.S)
check("13 openUpdate/pollUpdate co trong __fx (nghiem thu tab an)",
      bool(fx) and "openUpdate" in fx.group(1) and "pollUpdate" in fx.group(1))

# TON618: legacy origin remains on the verified canonical channel; forks stay independent.
_original_git = U._git
try:
    for origin in ("https://github.com/chuong1224/agents-knowledge-base.git",
                   "git@github.com:chuong1224/agents-knowledge-base.git"):
        U._git = lambda *a, **k: origin
        check("TON618 legacy channel alias " + origin, U.repo_slug() == U.CANONICAL_REPO)
    U._git = lambda *a, **k: "https://github.com/another/fork.git"
    check("TON618 preserves fork channel", U.repo_slug() == "another/fork")
finally:
    U._git = _original_git
check("TON618 preserves consent and state location for downgrade",
      U.state_path() == os.path.join(activity_paths.local_data_dir(), "update_check.json")
      and os.path.basename(activity_paths.local_data_dir()) == "claude-graph3d")

# W536: chay module UI that voi DOM va endpoint cach ly; Node khong la dependency app.
_ui_js = r"""
const nodes=new Map(), requests=[];
function $(id) { if(!nodes.has(id)) { let inner="",txt=""; nodes.set(id,{hidden:false,disabled:false,get innerHTML(){return inner},set innerHTML(v){inner=v;txt=v},get textContent(){return txt},set textContent(v){txt=v;inner=v},classList:{shown:false,add(){this.shown=true},remove(){this.shown=false},contains(){return this.shown}}}); } return nodes.get(id); }
globalThis.fixture={ $, tr:(k,p={})=>k+JSON.stringify(p) };
const good={asked:true,consent:true,error:null,checked_at:200,local:"v2.0.3",latest:"v2.0.4",versions:[{tag:"v2.0.4"}],behind:1,can_pull:false};
let data=good, mode="ok", out={};
function response(url,options){requests.push([url,options]); if(mode==="fail") return Promise.reject(Error("offline")); if(mode==="http") return Promise.resolve({ok:false}); return Promise.resolve({ok:true,json:async()=>data});}
globalThis.fetch=response;
const cases=[
 ["loi_khong_cache",{...good,error:"http_404",latest:"v1.56.1",versions:[],behind:0},"upd.unverified"],
 ["loi_co_cache",{...good,error:"offline",latest:"v9.0.0",versions:[{tag:"v9.0.0"}],behind:2},"upd.unverified"],
 ["chua_kiem",{...good,checked_at:0,latest:null,versions:[],behind:0},"upd.notchecked"],
 ["ban_moi_nhat",{...good,latest:"v2.0.3",versions:[],behind:0},"upd.uptodate"],
 ["co_ban_moi",good,"v2.0.4"],
 ["tat_consent",{...good,consent:false,error:"offline",latest:"v9.0.0",versions:[{tag:"v9.0.0"}]},"upd.disabled"],
 ["state_khong_ro",{...good,consent:false,error:"status_unavailable"},"upd.unverified"]
];
for(let i=0;i<cases.length;i++){
 nodes.clear(); requests.length=0; mode="ok"; const [name,state,expected]=cases[i]; data=state;
 const m=await import(`./update.js?case=${i}`); await m.pollUpdate(false); await m.openUpdate();
 const body=$("upd-body").innerHTML, sum=$("upd-sum").innerHTML;
 let ok=body.includes(expected)&&requests.length===(state.error==="status_unavailable"?2:1)&&requests.every(r=>r[0]==="/update");
 if(state.error||!state.checked_at||!state.consent) ok=ok&&!sum.includes("latest")&&!body.includes("v9.0.0");
 if(state.error) ok=ok&&$("update-badge").hidden;
 if(state.error==="status_unavailable") ok=ok&&$("upd-consent").disabled;
 out[name]=ok;
}
nodes.clear(); requests.length=0; mode="fail";
const m=await import("./update.js?recovery"); await m.openUpdate(); await m.toggleConsent();
out.mat_trang_thai_dau=$("upd-body").innerHTML.includes("upd.unverified")&&$("upd-consent").disabled&&$("upd-consent").textContent.includes("upd.consent.unavailable")&&$("upd-pull").disabled&&requests.every(r=>r[0]==="/update");
mode="ok"; data=good; await m.pollUpdate(false);
out.phuc_hoi_lan_dau=$("upd-body").innerHTML.includes("v2.0.4")&&!$("upd-consent").disabled&&!$("update-badge").hidden;
mode="fail"; await m.pollUpdate(false);
out.mat_sau_thanh_cong=$("upd-body").innerHTML.includes("upd.unverified")&&!$("upd-sum").innerHTML.includes("latest")&&$("update-badge").hidden&&$("upd-consent").disabled&&$("upd-consent").textContent.includes("upd.consent.unavailable");
mode="ok"; await m.pollUpdate(false);
out.phuc_hoi_sau_loi=$("upd-body").innerHTML.includes("v2.0.4")&&!$("update-badge").hidden;
mode="http"; await m.pollUpdate(false);
out.loi_http=$("upd-body").innerHTML.includes("upd.unverified")&&$("update-badge").hidden;
m.closeUpdate(); mode="ok"; requests.length=0; await m.openUpdate();
out.mo_lai_sau_loi=requests.length===1&&requests[0][0]==="/update"&&$("upd-body").innerHTML.includes("v2.0.4")&&!$("update-badge").hidden;
for(const during of [false,true]){
 nodes.clear(); requests.length=0; mode="ok"; data=good; globalThis.fetch=response;
 const race=await import(`./update.js?race=${during}`); await race.pollUpdate(false); await race.openUpdate();
 let finishRead,finishPost;
 globalThis.fetch=(url,options)=>{requests.push([url,options]);return new Promise(resolve=>{if(url.startsWith("/update-consent"))finishPost=resolve;else finishRead=resolve;});};
 let pendingRead,pendingPost;
 if(!during) pendingRead=race.pollUpdate(true);
 pendingPost=race.toggleConsent();
 if(during) pendingRead=race.pollUpdate(true);
 finishPost({ok:true,json:async()=>({...good,consent:false})}); await pendingPost;
 finishRead({ok:true,json:async()=>good}); await pendingRead;
 out[during?"poll_trong_consent":"poll_truoc_consent"]=$("upd-consent").textContent.includes("upd.consent.on")&&$("upd-body").innerHTML.includes("upd.disabled")&&$("update-badge").hidden;
}
nodes.clear(); requests.length=0; mode="ok"; data=good; globalThis.fetch=response;
const failure=await import("./update.js?post_failure"); await failure.pollUpdate(false); await failure.openUpdate();
globalThis.fetch=async(url,options)=>{requests.push([url,options]);return {ok:false,json:async()=>({error:"server_error"})};};
await failure.toggleConsent();
out.post_http_that_bai=!$("upd-consent").textContent.includes("upd.consent.on")&&$("upd-body").innerHTML.includes("upd.unverified")&&$("upd-consent").disabled&&$("update-badge").hidden;
failure.closeUpdate(); requests.length=0; mode="ok"; data=good; globalThis.fetch=response; await failure.openUpdate();
out.phuc_hoi_sau_post=requests.length===1&&requests[0][0]==="/update"&&$("upd-body").innerHTML.includes("v2.0.4")&&$("upd-consent").textContent.includes("upd.consent.off");
// Boot refresh may complete after a newer local read that had no result yet.
nodes.clear(); requests.length=0; let finishBoot, bootFresh=false;
globalThis.fetch=(url,options)=>{
 requests.push([url,options]);
 if(url.includes("refresh=1")) return new Promise(resolve=>{finishBoot=resolve;});
 return Promise.resolve({ok:true,json:async()=>bootFresh?good:({...good,checked_at:0,latest:null,behind:0,versions:[]})});
};
const boot=await import("./update.js?boot_refresh");
const bootWait=boot.pollUpdate(true); await boot.openUpdate();
bootFresh=true; finishBoot({ok:true,json:async()=>good}); await bootWait;
out.boot_tra_sau_local=$("upd-body").innerHTML.includes("v2.0.4")&&!$("update-badge").hidden;
// The local snapshot can also finish after the boot refresh: keep the newer result.
nodes.clear(); requests.length=0; let finishRefresh, finishLocal, inverseReads=0;
globalThis.fetch=(url,options)=>{requests.push([url,options]);
 if(url.includes("refresh=1"))return new Promise(resolve=>{finishRefresh=resolve;});
 if(++inverseReads===1)return new Promise(resolve=>{finishLocal=resolve;});
 return Promise.resolve({ok:true,json:async()=>good});
};
const inverse=await import("./update.js?boot_refresh_inverse");
const refreshWait=inverse.pollUpdate(true), localWait=inverse.openUpdate();
finishRefresh({ok:true,json:async()=>good}); await refreshWait;
finishLocal({ok:true,json:async()=>({...good,checked_at:0,latest:null,behind:0,versions:[]})}); await localWait;
out.local_cu_tra_sau_boot=$("upd-body").innerHTML.includes("v2.0.4")&&!$("update-badge").hidden;
// A failed boot refresh after a cached successful local read must revoke the claim.
for(const failKind of ["remote","http","network"]){
 nodes.clear(); requests.length=0; let finish, reject;
 const cached={...good,latest:"v2.0.3",versions:[],behind:0};
 globalThis.fetch=(url,options)=>{requests.push([url,options]);if(url.includes("refresh=1"))return new Promise((res,rej)=>{finish=res;reject=rej;});return Promise.resolve({ok:true,json:async()=>cached});};
 const pending=await import(`./update.js?boot_fail=${failKind}`);
 const wait=pending.pollUpdate(true);await pending.openUpdate();
 if(failKind==="remote")finish({ok:true,json:async()=>({...cached,error:"http_404"})});
 else if(failKind==="http")finish({ok:false});else reject(Error("offline"));
 await wait;
 out["boot_fail_"+failKind]=$("upd-body").innerHTML.includes("upd.unverified")&&!$("upd-sum").innerHTML.includes("latest")&&$("update-badge").hidden;
}
// Two windows can change consent while an earlier refresh response is in transit.
for (const change of ["off", "on", "asked"]) {
 nodes.clear(); requests.length=0; let finishRefresh;
 const before = change === "on" ? {...good,consent:false} : change === "asked" ? {...good,asked:false,consent:false} : good;
 const actual = change === "on" ? good : {...good,asked:true,consent:false};
 globalThis.fetch=(url,options)=>{requests.push([url,options]); if(url.includes("refresh=1")) return new Promise(resolve=>{finishRefresh=resolve;}); return Promise.resolve({ok:true,json:async()=>actual});};
 const api=await import(`./update.js?external=${change}`);
 const pending=api.pollUpdate(true); await api.openUpdate();
 finishRefresh({ok:true,json:async()=>before}); await pending;
 out["external_"+change] = actual.consent
  ? $("upd-consent").textContent.includes("upd.consent.off") && $("upd-body").innerHTML.includes("v2.0.4")
  : $("upd-consent").textContent.includes("upd.consent.on") && $("upd-body").innerHTML.includes("upd.disabled") && $("update-badge").hidden && !$("upd-ask").classList.contains("show");
}
// A local read can start during refresh and arrive after it; reconcile that order too.
nodes.clear(); requests.length=0; let finishRemote, finishOlderLocal, localCount=0;
const externalOff={...good,consent:false};
globalThis.fetch=(url,options)=>{requests.push([url,options]);
 if(url.includes("refresh=1"))return new Promise(resolve=>{finishRemote=resolve;});
 if(++localCount===1)return new Promise(resolve=>{finishOlderLocal=resolve;});
 return Promise.resolve({ok:true,json:async()=>externalOff});
};
const crossed=await import("./update.js?external_late_local");
const remoteWait=crossed.pollUpdate(true), localRead=crossed.openUpdate();
finishRemote({ok:true,json:async()=>good}); await remoteWait;
finishOlderLocal({ok:true,json:async()=>externalOff}); await localRead;
out.external_late_local=$("upd-consent").textContent.includes("upd.consent.on") && $("upd-body").innerHTML.includes("upd.disabled") && $("update-badge").hidden;
globalThis.document={addEventListener(){}};
for(const warn of [false,true]){
 nodes.clear(); requests.length=0;
 const pull=await import(`./update.js?pull=${warn}`); pull.initUpdate();
 globalThis.fetch=async(url,options)=>{requests.push([url,options]);return {ok:true,json:async()=>warn?{ok:true,warning:"state_unavailable"}:{ok:true}};};
 await $("upd-pull").onclick();
 out[warn?"pull_warning":"pull_success"] = requests.length===1 && requests[0][0]==="/update-pull" &&
   (warn?$("upd-note").textContent.includes("upd.pulled.warning"):$("upd-note").textContent.includes("upd.pulled{}"));
}
// Polls arriving while pull is in flight must not re-enable it or erase feedback.
for (const success of [true,false]) {
 nodes.clear(); requests.length=0; let finishPull; let pullCalls=0;
 let state={...good,can_pull:true};
 globalThis.fetch=(url,options)=>{requests.push([url,options]);
   if(url==="/update-pull") { pullCalls++; return pullCalls===1
      ? new Promise(resolve=>{finishPull=resolve})
      : Promise.resolve({ok:true,json:async()=>({ok:true})}); }
   return Promise.resolve({ok:true,json:async()=>state});
 };
 const api=await import(`./update.js?inflight=${success}`); api.initUpdate();
 await api.pollUpdate(false); await api.openUpdate();
 const pendingPull=$("upd-pull").onclick();
 await api.pollUpdate(false);
 api.closeUpdate(); await api.openUpdate();
 const held=$("upd-pull").disabled && $("upd-note").textContent.includes("upd.pulling");
 await $("upd-pull").onclick();
 out[success?"pull_during_poll_success":"pull_during_poll_failure"]=held&&pullCalls===1;
 finishPull({ok:true,json:async()=>success?{ok:true,warning:"state_unavailable"}:{ok:false,reason:"dirty"}});
 await pendingPull;
 await api.pollUpdate(false);
 out[success?"pull_done_poll":"pull_error_poll"] = success
   ? $("upd-pull").disabled && $("upd-note").textContent.includes("upd.pulled.warning")
   : !$("upd-pull").disabled && $("upd-note").textContent.includes("upd.cant.dirty");
 if(success) {
   state={...state,can_pull:false,pull_reason:"dirty"};
   await api.pollUpdate(false);
   out.pull_blocked_reason=$("upd-pull").disabled && $("upd-note").textContent.includes("upd.pulled.warning") && $("upd-note").textContent.includes("upd.cant.dirty");
   api.closeUpdate(); await api.openUpdate();
   out.pull_blocked_reopen=$("upd-pull").disabled && $("upd-note").textContent.includes("upd.pulled.warning") && $("upd-note").textContent.includes("upd.cant.dirty");
   state={...state,can_pull:true}; await api.pollUpdate(false);
   const ready=!$("upd-pull").disabled && $("upd-note").textContent.includes("upd.pulled.warning");
   await $("upd-pull").onclick();
   out.pull_reopen=ready && pullCalls===2 && $("upd-note").textContent.includes("upd.pulled{}");
 } else {
   await $("upd-pull").onclick();
   out.pull_retry=pullCalls===2 && $("upd-note").textContent.includes("upd.pulled{}");
 }
}
console.log(JSON.stringify(out));
"""
_node=shutil.which("node")
if _node:
    with tempfile.TemporaryDirectory(prefix="kb-test-update-ui-",dir=SCRATCH) as _ui_dir:
        shutil.copyfile(os.path.join(SRC,"update.js"),os.path.join(_ui_dir,"update.js"))
        for _name,_content in {
            "package.json": '{"type":"module"}',
            "state.js": "export const $=id=>globalThis.fixture.$(id); export const esc=x=>x; export const focusInto=()=>{}; export const restoreFocus=()=>{};",
            "i18n.js": "export const tr=(...a)=>globalThis.fixture.tr(...a);",
            "run.mjs": _ui_js,
        }.items():
            with open(os.path.join(_ui_dir,_name),"w",encoding="utf-8",newline="\n") as _f:
                _f.write(_content)
        _proc=subprocess.run([_node,os.path.join(_ui_dir,"run.mjs")],capture_output=True,text=True,encoding="utf-8",errors="replace")
        try:
            _out=json.loads(_proc.stdout.strip().splitlines()[-1])
        except (ValueError,IndexError):
            _out={}
        for _name in ("loi_khong_cache","loi_co_cache","chua_kiem","ban_moi_nhat","co_ban_moi","tat_consent","state_khong_ro",
                      "mat_trang_thai_dau","phuc_hoi_lan_dau","mat_sau_thanh_cong","phuc_hoi_sau_loi",
                      "loi_http","mo_lai_sau_loi","poll_truoc_consent","poll_trong_consent","post_http_that_bai","phuc_hoi_sau_post","boot_tra_sau_local","local_cu_tra_sau_boot","boot_fail_remote","boot_fail_http","boot_fail_network","external_off","external_on","external_asked","external_late_local","pull_warning","pull_success","pull_during_poll_success","pull_during_poll_failure","pull_done_poll","pull_error_poll","pull_retry","pull_reopen","pull_blocked_reason","pull_blocked_reopen"):
            check("W536 UI "+_name,_proc.returncode==0 and _out.get(_name) is True,{"result":_out,"stderr":_proc.stderr})
else:
    print("[SKIP] W536 UI updater — may khong co Node (app khong phu thuoc Node)")

# W536: hai process dung chung state that; mang gia cho den khi user doi consent/pull.
# Child chay cung chuong trinh qua -c de Windows spawn khong import lai bo test.
_concurrent_probe = r"""
import importlib.util, json, os, pathlib, subprocess, sys, time
from types import SimpleNamespace
mode, module_path, g3d, root = sys.argv[1:5]
sys.path.insert(0, g3d)
def load():
    spec=importlib.util.spec_from_file_location("update_probe",module_path)
    mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    mod.app_version=lambda here:"v1.0.0"
    mod.repo_slug=lambda here:"test/test"
    return mod
if mode=="worker":
    os.environ["LOCALAPPDATA"]=root
    u=load(); ready=pathlib.Path(root)/"ready"; release=pathlib.Path(root)/"release"
    def slow(slug):
        ready.write_text("ready",encoding="utf-8")
        end=time.monotonic()+8
        while not release.exists() and time.monotonic()<end: time.sleep(.01)
        if not release.exists(): raise RuntimeError("release timeout")
        return ([{"name":"v9.0.0","commit":{"sha":"x"}}],None,0)
    u._tags=slow; u._compare=lambda *a:({},None,0); u.refresh(force=True)
    raise SystemExit(0)
out={}
for case in ("off","off_on","pull"):
    case_dir=os.path.join(root,case); os.makedirs(case_dir,exist_ok=True)
    os.environ["LOCALAPPDATA"]=case_dir
    u=load(); u.save_state({"asked":True,"consent":True})
    args=[sys.executable,"-c",sys.argv[5],"worker",module_path,g3d,case_dir]
    child=subprocess.Popen(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    ready=pathlib.Path(case_dir)/"ready"; release=pathlib.Path(case_dir)/"release"
    end=time.monotonic()+6
    while not ready.exists() and child.poll() is None and time.monotonic()<end: time.sleep(.01)
    reached=ready.exists(); elapsed=99; result={}
    try:
        if reached:
            start=time.monotonic()
            if case=="pull":
                u.pull_precheck=lambda *a:(True,"ok")
                orig=u.subprocess.run
                try:
                    u.subprocess.run=lambda *a,**k:SimpleNamespace(returncode=0,stdout="ok",stderr="")
                    result=u.pull()
                finally: u.subprocess.run=orig
            else:
                u.set_consent(False)
                if case=="off_on":
                    u._tags=lambda slug:([],None,0)
                    u.set_consent(True)
            elapsed=time.monotonic()-start
    finally:
        release.write_text("release",encoding="utf-8")
        try: stdout,stderr=child.communicate(timeout=10)
        except subprocess.TimeoutExpired:
            child.kill(); stdout,stderr=child.communicate()
    st=u.load_state()
    success=reached and child.returncode==0 and elapsed<2
    if case=="off": success=success and st.get("consent") is False
    if case=="off_on": success=success and st.get("consent") is True and st.get("latest")=="v1.0.0"
    if case=="pull": success=success and result.get("ok") is True and st.get("checked_at")==0 and st.get("consent") is True
    out[case]={"ok":bool(success),"elapsed":round(elapsed,3),"state":st,"stderr":stderr.decode("utf-8","replace")}
print(json.dumps(out))
"""
with tempfile.TemporaryDirectory(prefix="kb-test-update-race-",dir=SCRATCH) as _race_dir:
    _race_proc=subprocess.run([sys.executable,"-c",_concurrent_probe,"parent",
                              os.path.join(G3D,"update_check.py"),G3D,_race_dir,_concurrent_probe],
                             capture_output=True,text=True,encoding="utf-8",errors="replace",timeout=60)
    try:
        _race_out=json.loads(_race_proc.stdout.strip().splitlines()[-1])
    except (ValueError,IndexError):
        _race_out={}
    for _case in ("off","off_on","pull"):
        check("W536 concurrent "+_case, _race_proc.returncode==0 and _race_out.get(_case,{}).get("ok") is True,
              {"result":_race_out.get(_case),"stderr":_race_proc.stderr})

# W536: state hong khong duoc gia vo la user chua chon hay ghi de len file cu.
_badstate_probe = r"""
import importlib.util,json,os,pathlib,sys
from unittest.mock import patch
module_path,serve_path,g3d,root=sys.argv[1:5];sys.path.insert(0,g3d)
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path); obj=importlib.util.module_from_spec(spec)
    sys.modules[name]=obj;spec.loader.exec_module(obj);return obj
u=load("update_check",module_path); sv=load("w536_serve_probe",serve_path)
u.local_data_dir=lambda:root
u._repo_probe=lambda *a:("test/test",False,"not_a_repo")
u.app_version=lambda *a:"v1.0.0"
p=pathlib.Path(u.state_path());out={}
def status_fails():
    try:u.status();return False
    except OSError:return True
def consent_fails():
    try:u.set_consent(False);return False
    except OSError:return True
def handler(path):
    h=sv.Handler.__new__(sv.Handler);h.path=path;h._host_ok=lambda:True;h._origin_ok=lambda:True;h.responses=[]
    h._send=lambda code,body,*a:h.responses.append((code,json.loads(body)));return h
for name,raw in (("invalid_json",b"{bad-json"),("not_object",b"[]")):
    p.write_bytes(raw)
    out[name]=status_fails() and consent_fails() and p.read_bytes()==raw
p.unlink();out["missing"]=(u.load_state()=={})
p.write_bytes(b"{}")
real_open=open
def deny(file,*args,**kwargs):
    if str(file)==str(p):raise PermissionError("simulated")
    return real_open(file,*args,**kwargs)
with patch("builtins.open",deny):
    out["read_denied"]=status_fails() and consent_fails()
out["denied_preserved"]=p.read_bytes()==b"{}"
raw=b"{bad json";p.write_bytes(raw)
for name,path,verb in (("get","/update","GET"),("refresh","/update?refresh=1","GET"),("post","/update-consent?value=off","POST")):
    h=handler(path);getattr(h,"do_"+verb)(); code,body=h.responses[0]
    out["http_"+name]=(code==500 if verb=="POST" else code==503 and body.get("error")=="status_unavailable") and p.read_bytes()==raw
print(json.dumps(out))
"""
with tempfile.TemporaryDirectory(prefix="kb-test-update-bad-state-",dir=SCRATCH) as _bad_dir:
    _bad_proc=subprocess.run([sys.executable,"-c",_badstate_probe,os.path.join(G3D,"update_check.py"),
                             os.path.join(G3D,"serve.py"),G3D,_bad_dir],capture_output=True,
                             text=True,encoding="utf-8",errors="replace",timeout=30)
    try:
        _bad_out=json.loads(_bad_proc.stdout.strip().splitlines()[-1])
    except (ValueError,IndexError):
        _bad_out={}
    for _case in ("invalid_json","not_object","missing","read_denied","denied_preserved",
                  "http_get","http_refresh","http_post"):
        check("W536 state "+_case,_bad_proc.returncode==0 and _bad_out.get(_case) is True,
              {"result":_bad_out,"stderr":_bad_proc.stderr})

print("\nTONG KET test_update: %s" % (("FAIL %d: %s" % (len(fails), ", ".join(fails))) if fails else "ALL PASS"))
sys.exit(1 if fails else 0)
