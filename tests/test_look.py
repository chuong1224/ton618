# -*- coding: utf-8 -*-
"""Test hinh anh giao dien (W716) — doc CHINH khoi :root cua src/style.css va cac cho goi mau, goi icon.
Bao ve ba thu trinh duyet KHONG bao loi khi hong: chu du tuong phan de doc; ten mau goi o dau cung co khai;
icon goi ten nao cung co hinh. Mau link trong Reader tung chi dat 4,1 lan suot tu v1.20 toi v2.6.1 ma khong ai thay."""
import glob, os, re, sys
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

def read(*parts):
    with open(os.path.join(G3D, *parts), encoding="utf-8") as f:
        return f.read()

css, page = read("src", "style.css"), read("index.html")
js = {os.path.basename(p): read("src", os.path.basename(p)) for p in glob.glob(os.path.join(G3D, "src", "*.js"))}
root = dict(re.findall(r"--([\w-]+):\s*([^;]+);", css[css.index(":root {"):css.index("}", css.index(":root {"))]))

def luminance(hex_):
    c = [int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

def contrast(a, b):
    a, b = sorted((luminance(root[a]), luminance(root[b])), reverse=True)
    return round((a + 0.05) / (b + 0.05), 2)

# --row la mat SANG nhat ma chu nam len (the viec, o so lieu, dong dang chon): dat o day la dat o moi khung toi hon
low = {n: contrast(n, "row") for n in ("text", "muted", "faint", "accent", "hot", "link", "green", "orange", "yellow")}
check("LK moi mau chu dat tuong phan 4,5 (WCAG AA) tren mat sang nhat", min(low.values()) >= 4.5, low)

declared = set(re.findall(r"--([\w-]+)\s*:", css)) | set(re.findall(r"setProperty\('--([\w-]+)'", "".join(js.values())))
called = {n: set(re.findall(r"var\(--([\w-]+)", s)) | set(re.findall(r"\bhue\('([\w-]+)'\)", s))
          for n, s in {"style.css": css, "index.html": page, **js}.items()}
lost = {n: sorted(v - declared) for n, v in called.items() if v - declared}
check("LK mau goi ten o dau cung co khai trong style.css", sum(map(len, called.values())) > 20 and not lost, lost)

drawn = set(re.findall(r'<symbol id="i-([\w-]+)"', page))
asked = {n: set(re.findall(r'href="#i-([\w-]+)"', s)) | set(re.findall(r"\bicon\('([\w-]+)'\)", s))
         for n, s in {"index.html": page, **js}.items()}
blank = {n: sorted(v - drawn) for n, v in asked.items() if v - drawn}
check("LK icon goi ten o dau cung co hinh trong index.html", sum(map(len, asked.values())) > 10 and not blank, blank)

print("\nTONG KET:", ("FAIL %d muc" % len(fails)) if fails else "ALL PASS")
sys.exit(1 if fails else 0)
