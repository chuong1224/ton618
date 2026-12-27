# -*- coding: utf-8 -*-
"""Tìm note theo nội dung — nhóm "Nội dung" của ô Ctrl+P (`/search`).

Xếp hạng kiểu BM25 nhiều trường, thay cách đếm số lần xuất hiện của v1.21.0:
  - Từ hiếm nặng hơn từ phổ biến. Một từ lặp 500 lần không hơn mấy so với lặp 10 lần,
    nên note dài hàng triệu ký tự không còn đứng đầu mọi câu tìm.
  - Khớp ở tên, tên gọi khác (aliases), tóm tắt, đề mục nặng hơn khớp trong thân.
  - Hai từ gõ liền nhau mà trong note cũng liền nhau thì cộng điểm: tiếng Việt viết
    rời từng tiếng, "bạch sơn" khác hẳn "bạch" một chỗ và "sơn" một chỗ.
Note thiếu một phần nhỏ câu tìm vẫn ra, kèm `missing` = những từ nó không có.

Chỉ mục nằm trong RAM, không ghi gì vào vault. Note nào đổi thì đọc lại đúng note đó.
"""
import math
import os
import re
import sys
import threading
import time
import unicodedata
from collections import Counter

import build_graph_data

# Năm trường:  tên note · tên gọi khác · tóm tắt + tag · đề mục · toàn văn.
# Nhân đôi hay chia đôi từng số thì kết quả gần như không đổi: đừng chỉnh theo một câu lẻ.
WEIGHT = (24, 18, 6, 4, 1)
LENGTH = (.3, .3, .5, .6, .75)   # mức phạt trường dài hơn trung bình (0 = không phạt)
SATURATE = 6     # điểm của một từ chững lại quanh mức này (k1 của BM25)
ENOUGH = .5      # note phải khớp ít nhất nửa câu tìm, tính theo độ hiếm của từ
PHRASE = 2       # điểm cộng cho note có trọn câu tìm liền nhau, không trừ vì note dài
LONG = 5         # từ dài cỡ này khớp cả từ bắt đầu bằng nó: graph → graph3d, skill → skills
MAX_AGE = 3.0    # giây; gõ liên tục thì chỉ quét thư mục một lần
SNIPPET = 150

_CJK = "\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff"
_WORD = re.compile("[%s]|[^\\W_%s]+" % (_CJK, _CJK))   # chữ Hán, chữ Nhật: mỗi ký tự là một từ
_HEADING = re.compile(r"(?m)^#{1,6}[ \t]+(.+)$")
_MARKUP = re.compile(r"^[\s#>|*-]+|\[\[(?:[^\]|]*\|)?|\]\]|\*\*|`|<!--.*?-->")


class _Table(dict):
    """Bảng đổi 1:1 từng ký tự: thường hoá, bỏ dấu, đ→d; thứ không phải chữ/số thành
    khoảng trắng, xuống dòng giữ nguyên."""
    def __missing__(self, code):
        low = chr(code).lower()[0]
        base = [c for c in unicodedata.normalize("NFD", low) if not unicodedata.combining(c)]
        ch = base[0] if len(base) == 1 else low      # chữ Hàn tách ra nhiều phần thì giữ nguyên
        ch = "d" if ch == "đ" else ch
        self[code] = ch if ch.isalnum() or ch == "\n" else " "
        return self[code]


_TABLE = _Table()


def flat(text):
    return text.translate(_TABLE)


def _spaced(text):
    """Bản để dò: giữ số dòng, mọi từ có đúng một khoảng trắng ở hai bên. Nhờ thế
    " bach son " khớp cả "Bạch-Sơn", "**bạch** sơn" lẫn "bạch, sơn"."""
    return "\n".join(" %s " % " ".join(x.split() if x.isascii() else _WORD.findall(x))
                     for x in flat(text).split("\n"))


def _read(path):
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        return unicodedata.normalize("NFC", f.read())


class _Note:
    __slots__ = ("sig", "rel", "summary", "start", "fields", "counts", "sizes")

    def __init__(self, rel, text, sig):
        meta = build_graph_data._parse_frontmatter(text)
        stem, title = os.path.splitext(os.path.basename(rel))[0], meta["title"] or ""
        end = text.find("\n---", 3) if text.startswith("---") else -1
        front = _spaced(text[:end]) + "\n" if end >= 0 else ""
        self.sig, self.rel, self.summary = sig, rel, meta["summary"] or ""
        self.start = len(front)                      # thân note bắt đầu sau frontmatter
        self.fields = tuple(_spaced("\n".join(part)) for part in (
            [stem] if flat(title) == flat(stem) else [stem, title], meta["aliases"],
            [self.summary] + meta["tags"], _HEADING.findall(text))
        ) + (front + _spaced(text[end + 1:]),)
        self.counts = tuple({sys.intern(w): n for w, n in Counter(f.split()).items()}
                            for f in self.fields)
        self.sizes = tuple(sum(c.values()) for c in self.counts)


_index = {"vault": None, "at": 0.0, "notes": {}, "view": ((), ())}
_lock = threading.Lock()


def _refresh(vault):
    """(các note, độ dài trung bình từng trường). Cùng luật loại trừ với bộ quét graph:
    không bao giờ tìm thấy note mà graph không có."""
    with _lock:
        if _index["vault"] == vault and time.monotonic() - _index["at"] < MAX_AGE:
            return _index["view"]
        old = _index["notes"] if _index["vault"] == vault else {}
        notes = {}
        for root, dirs, names in os.walk(vault):
            dirs[:] = [d for d in dirs
                       if not d.startswith(".") and d not in build_graph_data.EXCLUDED_DIRS]
            for name in names:
                if not name.lower().endswith(".md"):
                    continue
                path = os.path.join(root, name)
                rel = os.path.relpath(path, vault).replace("\\", "/")
                try:
                    st = os.stat(path)
                    sig = (st.st_mtime_ns, st.st_size)
                    note = old.get(rel)
                    if note is None or note.sig != sig:
                        note = _Note(rel, _read(path), sig)
                    notes[rel] = note
                except OSError:                      # đang bị khoá thì dùng tạm bản đã đọc
                    if rel in old:
                        notes[rel] = old[rel]
        view = tuple(notes.values())
        # Trung bình tính trên những note CÓ trường đó: vault ít note khai aliases không bị trừ oan
        sizes = [[n.sizes[f] for n in view if n.sizes[f]] or [1] for f in range(5)]
        mean = tuple(sum(s) / len(s) for s in sizes)
        _index.update(vault=vault, at=time.monotonic(), notes=notes, view=(view, mean))
        return _index["view"]


def _rarity(n, total):
    """Điểm hiếm của thứ có mặt trong n note trên tổng số note (idf)."""
    return math.log(1 + (total - n + .5) / (n + .5))


def _hits(among, count):
    """{thứ tự note: [số lần ở từng trường]}, bỏ note không có lần nào."""
    out = {}
    for i in among:
        c = [count(i, f) for f in range(5)]
        if any(c):
            out[i] = c
    return out


def _find_word(notes, word, typing):
    """(kết quả của `_hits`, chuỗi dò). Từ gõ dở, từ dài (skill → skills) hoặc từ không
    note nào có thì nới ra mọi từ bắt đầu bằng nó; vẫn không có thì từ chứa nó."""
    every = range(len(notes))
    if not typing and len(word) < LONG:
        hits = _hits(every, lambda i, f: notes[i].counts[f].get(word, 0))
        if hits:
            return hits, " %s " % word
    for probe in (" " + word, word)[:2 if len(word) > 2 else 1]:
        hits = _hits(every, lambda i, f: notes[i].fields[f].count(probe))
        if hits:
            return hits, probe
    return {}, None


def _find_pair(notes, found, a, b, last):
    """Như `_find_word`, cho hai từ đứng liền nhau."""
    both = found[a][0].keys() & found[b][0].keys()
    for probe in (" %s %s " % (a, b), " %s %s" % (a, b))[:2 if last else 1]:
        hits = _hits(both, lambda i, f: notes[i].fields[f].count(probe))
        if hits:
            return hits, probe
    return {}, None


def _snippet(vault, note, probes):
    """Khoảng 150 ký tự của dòng gom được nhiều từ của câu tìm nhất trong thân note."""
    body, best, first, full = note.fields[-1], 0, -1, sum(w for _, w in probes)
    for probe, _ in sorted(probes, key=lambda p: -p[1]):
        at = body.find(probe, note.start)
        for _ in range(20):
            if at < 0 or best > .99 * full:
                break
            end = body.find("\n", at + 1)
            lo = max(body.rfind("\n", note.start, at) + 1, note.start, at - 40)
            hi = min(at + 110, end if end >= 0 else len(body))
            near = [(body.find(p, lo, hi), w) for p, w in probes]
            got = sum(w for p, w in near if p >= 0)
            if got > best:
                best, first = got, min(p for p, _ in near if p >= 0)
            at = body.find(probe, at + 1)
    if first < 0:                                    # chỉ khớp ở tên, tên gọi khác, tóm tắt
        return note.summary[:SNIPPET]
    begin = body.rfind("\n", 0, first) + 1
    try:
        line = _read(os.path.join(vault, note.rel)).split("\n")[body.count("\n", 0, begin)]
        word = list(_WORD.finditer(flat(line)))[len(body[begin:first + 1].split())]
    except (OSError, IndexError):                    # file vừa đổi sau lúc lập chỉ mục
        return note.summary[:SNIPPET]
    if note.summary and _spaced(line) in note.fields[0].split("\n"):
        return note.summary[:SNIPPET]                # dòng tiêu đề chỉ lặp lại tên note
    lo = max(0, min(word.start() - 24, len(line) - SNIPPET))
    while 0 < lo < word.start() and not line[lo - 1].isspace():
        lo += 1
    return ("…" if lo else "") + _MARKUP.sub("", line[lo:lo + SNIPPET]).strip()


def search_notes(vault, q, limit=20):
    """[{path, score, missing, snippet}] từ hợp nhất tới ít hợp. Câu rỗng chỉ làm mới chỉ
    mục: UI gọi lúc mở ô tìm để lần gõ đầu không phải chờ đọc cả vault."""
    notes, mean = _refresh(vault)
    q = unicodedata.normalize("NFC", q or "")
    typed = [(m.group(), q[m.start():m.end()]) for m in _WORD.finditer(flat(q))]
    words = [w for w, _ in typed]
    # Từ cuối mới có 1–2 chữ cái thì gần như chắc là đang gõ dở
    half = words[-1] if words and words[-1].isalpha() and len(words[-1]) < 3 else None
    found = {w: _find_word(notes, w, w == half) for w in words}
    rare = {w: _rarity(len(hits), len(notes)) for w, (hits, _) in found.items()}
    whole = sum(rare.values())
    covered = {i: sum(rare[w] for w in found if i in found[w][0])
               for i in set().union(*(hits for hits, _ in found.values()))}
    enough = [i for i in covered if covered[i] >= ENOUGH * whole]

    score, probes = Counter(), []
    pairs = list(dict.fromkeys(zip(words, words[1:])))
    for hits, probe in [*found.values(),
                        *(_find_pair(notes, found, a, b, (a, b) == pairs[-1]) for a, b in pairs)]:
        weight = _rarity(len(hits), len(notes))
        if hits:
            probes.append((probe, weight))
        for i, count in hits.items():
            tf = sum(WEIGHT[f] * n / (1 - LENGTH[f] + LENGTH[f] * notes[i].sizes[f] / mean[f])
                     for f, n in enumerate(count))
            score[i] += weight * tf * (SATURATE + 1) / (tf + SATURATE)
    if pairs:
        line = " " + " ".join(words)
        exact = [i for i in enough if any(line in f for f in notes[i].fields)]
        for i in exact:
            score[i] += PHRASE * _rarity(len(exact), len(notes))

    best = sorted(enough, key=lambda i: (-score[i], notes[i].rel))[:max(1, limit)]
    raw = dict(reversed(typed))                      # từ phẳng → chữ người dùng gõ
    # Chỉ báo thiếu những từ đáng kể: thiếu "là", "của" thì không cần nói
    return [{"path": notes[i].rel, "score": round(score[i], 2),
             "missing": [raw[w] for w in found
                         if i not in found[w][0] and rare[w] >= .1 * whole],
             "snippet": _snippet(vault, notes[i], probes)} for i in best]
