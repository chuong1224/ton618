# -*- coding: utf-8 -*-
"""Duong dan dung chung cho mot lan chay bo test .graph3d (G1.1).

SCRATCH nam trong %TEMP% — test KHONG duoc ghi file rac vao vault.
G3D/VAULT suy tu vi tri file nay -> chay dung tren moi may, khong hardcode.
Moi selfcheck co run-id rieng de private/public chay dong thoi khong giam len .lnk,
log hay vault fixture cua nhau; process con ke thua run-id qua environment.
"""
import os, re, shutil, tempfile, time, uuid

# W624: chi process TAO run-id moi la chu cua SCRATCH. Process con (bo test duoi
# selfcheck, selfcheck gia long trong test_selfcheck) ke thua run-id qua env thi KHONG
# duoc xoa — xoa la giat mat thu muc cha dang dung.
OWNER = not os.environ.get("GRAPH3D_TEST_RUN_ID")
# W623: chi PID thi chua du — Windows dung lai PID, va thu muc SCRATCH khong bi don,
# nen mot lan chay moi co the roi vao thu muc cu con file rac (do 04/12/2026: 135/417
# thu muc con msedge.exe gia -> browser_exe do chap chon). Them phan ngau nhien.
RUN_ID = os.environ.get("GRAPH3D_TEST_RUN_ID") or "%d-%s" % (os.getpid(), uuid.uuid4().hex[:8])
os.environ.setdefault("GRAPH3D_TEST_RUN_ID", RUN_ID)
BASE = os.path.join(tempfile.gettempdir(), "graph3d-selfcheck")
SCRATCH = os.path.join(BASE, RUN_ID)
os.makedirs(SCRATCH, exist_ok=True)

# Ten thu muc selfcheck tu sinh: PID tran (truoc W623) hoac PID-8hex. Ten khac (run-id
# dat tay qua env) KHONG bao gio bi prune — khong phai do may sinh thi khong dong toi.
RUN_ID_RE = re.compile(r"^\d+(-[0-9a-f]{8})?$")
PRUNE_AGE = 24 * 3600   # selfcheck chay < 2 phut; 24h la xa moi lan chay con song


def own_scratch(p):
    """Cau dao W47: chi nhan SCRATCH cua CHINH lan chay (hoac thu muc con), va chi khi
    process nay la chu run-id. Tu choi cwd, goc %TEMP%, goc graph3d-selfcheck, anh em."""
    if not OWNER or not p:
        return False
    try:
        cand = os.path.normcase(os.path.realpath(p))
        mine = os.path.normcase(os.path.realpath(SCRATCH))
        base = os.path.normcase(os.path.realpath(BASE))
        tmp = os.path.normcase(os.path.realpath(tempfile.gettempdir()))
    except OSError:
        return False
    if os.path.dirname(mine) != base or os.path.dirname(base) != tmp:
        return False
    return cand == mine or cand.startswith(mine + os.sep)


def cleanup_own():
    """Xoa SCRATCH cua chinh lan chay. Selfcheck goi khi ALL PASS; do thi giu de soi."""
    if not own_scratch(SCRATCH):
        return False
    shutil.rmtree(SCRATCH, ignore_errors=True)
    return not os.path.isdir(SCRATCH)


def prune_old():
    """Xoa thu muc run-id cu hon PRUNE_AGE trong BASE (lan chay do/bi ngat/test chay le).
    Chi chu run-id moi prune; bo qua ten sai dang, link/junction va SCRATCH cua minh."""
    if not OWNER:
        return []
    out = []
    try:
        names = os.listdir(BASE)
    except OSError:
        return out
    now = time.time()
    for name in names:
        p = os.path.join(BASE, name)
        if (not RUN_ID_RE.match(name) or name == RUN_ID or not os.path.isdir(p)
                or os.path.islink(p) or getattr(os.path, "isjunction", lambda _p: False)(p)):
            continue
        try:
            if now - os.path.getmtime(p) < PRUNE_AGE:
                continue
        except OSError:
            continue
        shutil.rmtree(p, ignore_errors=True)
        if not os.path.isdir(p):
            out.append(name)
    return out

G3D = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VAULT = os.path.dirname(G3D)

# Journal event per-may (v1.25.0) mac dinh nam TRONG vault (.graph3d/activity-<HOST>.jsonl)
# — moi test kich hoat flush heat se keo theo ghi journal, nen phai tro ve SCRATCH
# truoc khi test import log_activity/serve. Test nao can dir rieng thi tu set env
# TRUOC khi import _scratch (setdefault khong de len).
os.environ.setdefault("GRAPH3D_JOURNAL_DIR", SCRATCH)

# Heat reconciliation opens a lock even with no pending events (W354).
# Isolate it before importing serve/log_activity, including standalone tests.
os.environ.setdefault("GRAPH3D_HEAT_DIR", SCRATCH)
