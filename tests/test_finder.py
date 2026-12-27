# -*- coding: utf-8 -*-
"""Test Finder (giai doan 2 Vault Cockpit) — xep hang note theo noi dung (/search,
note_search.py): khong dau, note dai khong lan at note dung chu de, thieu tu van ra
va noi ro thieu gi, chi muc theo kip note vua doi, doan trich dung cho; loi vao file
dinh kem trong Ctrl+P. Scratch trong %TEMP%."""
import io, os, shutil, sys
sys.dont_write_bytecode = True   # khong sinh __pycache__ trong vault
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # console cp1252 khong in duoc tieng Viet
except Exception:
    pass

from _scratch import SCRATCH, G3D, VAULT
sys.path.insert(0, G3D)

import note_search as NS

fails = []
def check(name, cond, info=""):
    print(("PASS " if cond else "FAIL ") + name + (("  ->  " + repr(info)) if not cond else ""))
    if not cond:
        fails.append(name)

def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)

# ---- flat: khong dau, thuong hoa, giu 1:1 do dai de cat doan trich dung cho ----
check("F flat bo dau + lower", NS.flat("Hoài Niệm") == "hoai niem", NS.flat("Hoài Niệm"))
check("F flat d/D thanh d", NS.flat("Đường Đèo đá") == "duong deo da", NS.flat("Đường Đèo đá"))
for s in ["Ngoại Trang Tết 2026", "server Nhàn Rỗi — đẹp", "İstanbul ﬁ 한국 🪐"]:
    check("F flat giu do dai %r" % s, len(NS.flat(s)) == len(s), (len(s), len(NS.flat(s))))

# ---- vault gia trong scratch: 40 note ngan + mot note khong lo nhac moi thu ----
TV = os.path.join(SCRATCH, "finder_vault")
shutil.rmtree(TV, ignore_errors=True)
note = lambda rel, text: write(os.path.join(TV, *rel.split("/")), text)
for i in range(40):
    note("Vặt/Ghi chú %02d.md" % i, "# Ghi chú %02d\nTrước giờ ngủ tắt máy. Khởi hành sớm, "
         "động viên con. Khi nóng thì bật cái quạt.\n" % i)
note("Nhật Ký Dài.md", "# Nhật Ký Dài\n" + "\n".join(
    "dòng%d ngoại trang mèo server nhàn rỗi bạch sơn lễ hội" % i for i in range(60))
    + "\n" + " ".join("chữ%d" % i for i in range(20000))
    + "\nnhớ bật quạt trước khi khởi động máy in\n")
note("Ghi Chú Mèo.md", "---\nsummary: Chuyện nuôi mèo\n---\n# Ghi Chú Mèo\nCon mèo ở nhà.\n"
     "Hôm nay cho mèo mặc ngoại trang mới, rất đẹp.\n")
note("Sub/Server Log.md", "# Server Log\nCụm server Nhàn Rỗi mở ngày mai.\n")
note("Ngoại Trang Tết.md", "# Ngoại Trang Tết\nDanh sách trang phục.\n")
note(".secret/hidden.md", "bimatkhongdocduoc ngoại trang\n")
note("node_modules/junk.md", "ngoại trang rác vendor\n")

NS.MAX_AGE = 0                      # moi lan goi deu quet lai, khoi cho 3 giay
find = lambda q, **kw: NS.search_notes(TV, q, **kw)
paths = lambda q, **kw: [r["path"] for r in find(q, **kw)]

# Loi that truoc W714: xep theo SO LAN xuat hien nen note dai nhat dung dau moi cau tim
check("F note dai nhac 60 lan khong dung tren note dung chu de",
      paths("ngoai trang")[0] == "Ngoại Trang Tết.md" and paths("NHÀN RỖI")[0] == "Sub/Server Log.md",
      (paths("ngoai trang")[:2], paths("NHÀN RỖI")[:2]))
# ...nhung cau nguyen van chi co trong note dai thi van phai ra, du 40 note ngan co du tung tu
check("F cau nguyen van trong note dai van len dau",
      paths("bật quạt trước khi khởi động")[0] == "Nhật Ký Dài.md", paths("bật quạt trước khi khởi động")[:3])

# Thieu mot phan nho cau tim: van ra, kem tu bi thieu dung nhu nguoi dung go
row = next((r for r in find("cụm nhàn rỗi mở Cổng") if r["path"] == "Sub/Server Log.md"), None)
check("F thieu mot tu van ra va noi ro tu nao", row is not None and row["missing"] == ["Cổng"], row)
check("F chi khop phan nho cau tim thi khong ra",
      "Ghi Chú Mèo.md" not in paths("mèo cụm mai nhàn rỗi"), paths("mèo cụm mai nhàn rỗi"))
check("F tu hiem khong co o dau ca thi khong tra bua", paths("ngày zxqvkwyj") == [], paths("ngày zxqvkwyj"))

# Hai tu lien nhau trong cau tim phai lien nhau trong note (bo qua dau cau, dinh dang)
note("A Bạch Sơn.md", "# Chuyến đi\nDự lễ-hội mùa đông rồi lên **Bạch** Sơn.\n")
note("B Tường Nhà.md", "# Sửa nhà\nSơn trắng, bạch kim. Hội trường, lễ tân. Sơn hội, bạch lễ, sơn hội.\n")
os.rename(os.path.join(TV, "A Bạch Sơn.md"), os.path.join(TV, "Zz.md"))   # ten note khong goi y gi
check("F tu lien nhau hon tu nam rai rac", paths("bạch sơn lễ hội")[0] == "Zz.md", paths("bạch sơn lễ hội")[:3])

# Go do ("t" cua "trang" khong duoc hieu la chu cai t), tu ghep, chu Han
note("Bảng Chữ.md", "# Bảng Chữ\nHọc ngoại ngữ: chữ t, t, t.\n")
check("F dang go do tu cuoi", paths("ngoại tra")[0] == paths("ngoại t")[0] == "Ngoại Trang Tết.md",
      (paths("ngoại tra")[:2], paths("ngoại t")[:2]))
note("Đồ Thị.md", "# Đồ Thị\nVẽ bằng Graph3D.\n")
note("Biểu.md", "# Biểu\nMột graph nhỏ.\n")
check("F tu dai khop ca tu bat dau bang no", {"Đồ Thị.md", "Biểu.md"} <= set(paths("graph")), paths("graph"))
note("Tàng Kiếm.md", "# Tàng Kiếm\n藏剑山庄 mở cửa.\n")
note("Bảo Kiếm.md", "# Bảo Kiếm\n剑 và 藏 đứng riêng, 剑 剑 藏.\n")
check("F chu Han tim theo cum", paths("藏剑")[0] == "Tàng Kiếm.md", paths("藏剑"))

# Doan trich: dong gom nhieu tu nhat, khong phai dong dau tien co tu hiem nhat ("nhà")
row = find("nhà ngoại trang mèo")[0]
check("F doan trich lay dong hop nhat", row["path"] == "Ghi Chú Mèo.md"
      and row["snippet"] == "Hôm nay cho mèo mặc ngoại trang mới, rất đẹp.", row)
note("Kế Hoạch.md", '---\naliases: ["PDP"]\nsummary: "Kế hoạch phát triển bản thân"\n---\n# Kế Hoạch\nMục tiêu năm.\n')
note("Họp.md", "# Họp\nNhắc PDP, xem lại PDP, chốt PDP.\n")
row = find("pdp")[0]
check("F khop ten goi khac: len dau, doan trich la tom tat",
      row["path"] == "Kế Hoạch.md" and row["snippet"] == "Kế hoạch phát triển bản thân", row)

# Chi muc theo kip note vua doi, va chi doc lai dung note do
doc, goc = [], NS._read
NS._read = lambda p: (doc.append(os.path.basename(p)), goc(p))[1]
find("")
note("Sub/Server Log.md", "# Server Log\nCụm server chuyển sang giờ vàng.\n")
os.remove(os.path.join(TV, "Biểu.md"))
find("")
NS._read = goc
check("F mot note doi thi chi doc lai note do", doc == ["Server Log.md"], doc)
check("F thay noi dung moi, het noi dung cu, note xoa thi mat",
      paths("giờ vàng")[0] == "Sub/Server Log.md" and "Sub/Server Log.md" not in paths("nhàn rỗi")
      and "Biểu.md" not in paths("graph"), (paths("giờ vàng"), paths("nhàn rỗi"), paths("graph")))

# Cung luat loai tru voi scanner; cau rong; limit
check("F loai dot-folder va node_modules", paths("bimatkhongdocduoc") == []
      and "node_modules/junk.md" not in paths("ngoại trang rác vendor"), paths("ngoại trang rác vendor"))
check("F cau tim rong tra rong", find("") == [] and find("  — ") == [])
check("F limit=1 tra 1 ket qua", len(paths("ngoai trang", limit=1)) == 1)

# W173: attachment co mat trong Ctrl+P va moi loi vao deu dung mot dialog.
def read_app(rel):
    with io.open(os.path.join(G3D, rel), encoding="utf-8") as f:
        return f.read()

finder = read_app("src/finder.js")
reader = read_app("src/reader.js")
graph = read_app("src/graph.js")
main = read_app("src/main.js")
index = read_app("index.html")
try:
    actions = read_app("src/file-actions.js")
except OSError:
    actions = ""

check("F W173 module file-actions ton tai + POST open/reveal",
      all(tok in actions for tok in ("export function openFileActions", "method: 'POST'",
                                     "action=open", "action=reveal", "assetUrl")))
# W701: o tim trong cot phai da bo, Ctrl+P la loi tim DUY NHAT -> phai tim tren S.all
# (file dang an khoi graph van tim ra), khong phai S.data.
check("F W173/W701 Ctrl+P tim attachment tren S.all va mo dialog",
      all(tok in finder for tok in ("function qsFileRow", "data-file", "openFileActions(",
                                    "S.all.nodes.filter(n => n.kind === 'file')")))
check("F W173 Reader link file mo dialog chung",
      "data-file" in reader and "openFileActions(" in reader)
check("F W173 click node file tren graph mo dialog",
      "n.kind === 'file'" in graph and "openFileActions(n)" in graph)
check("F W173 main khoi tao + debug hook file action",
      "initFileActions()" in main and "openFileActions" in main)
ids = ("file-act", "file-act-box", "file-act-title", "file-act-path", "file-act-open",
       "file-act-reveal", "file-act-preview", "file-act-status", "file-act-close")
check("F W173 dialog DOM du %d id" % len(ids),
      all(('id=\"%s\"' % x) in index for x in ids),
      [x for x in ids if ('id=\"%s\"' % x) not in index])

# W174: Office/archive phai download cung tab, khong de lai cua so app den; chi cac
# dinh dang browser render duoc moi mo tab preview.
check("F W174 tach previewable va download-only",
      all(tok in actions for tok in ("PREVIEW_EXTS", "tr('file.preview')",
                                     "tr('file.download')", ".download =",
                                     "removeAttribute('target')", "target = '_blank'")))
preview_markup = '<a id="file-act-preview" data-i18n="file.preview">'
check("F W174 markup khong hardcode target blank",
      preview_markup in index and
      '<a id="file-act-preview" target="_blank"' not in index)

print("\nTONG KET:", ("FAIL %d muc" % len(fails)) if fails else "ALL PASS")
sys.exit(1 if fails else 0)
