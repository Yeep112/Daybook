"""把一段日期的日誌做成 PowerPoint（給組會用）。用 yeep-core 的 pptx（不用裝套件），全部在這台電腦上做。

有照片的日誌一筆一頁（左邊字、右邊照片，最多 4 張一頁）；沒有照片的同一天併在一頁。字太多會接到下一頁（標題寫「續」）。
"""
from __future__ import annotations

import datetime
import os
import re
import struct
import tempfile
import time
import unicodedata

from . import template
from .yeep_core.pptx import Deck, image_size

TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
# 種類的名字跟著用途換；和 docs/words.js 的 kinds 一樣（tests/test_slides.py 會比）
KINDS = {"life": {"exp": "動手做", "idea": "想法", "meet": "和朋友", "lit": "書和電影"}, "work": {"exp": "進度", "idea": "想法", "meet": "會議", "lit": "資料"},
         "lab": {"exp": "實驗", "idea": "想法", "meet": "組會", "lit": "文獻"}}
INK, SOFT = "1C2A33", "51616B"
SIZE = 18
LINES = 13                                                # 一頁放幾行（18 pt）
_YMD = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TAG = re.compile(r"#([^\s#，。、,.;；：:!?！？()（）\[\]{}<>\"'「」『』\\/]{1,30})")
_BAD = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff\ud800-\udfff]")      # XML 不能有的字


def _date(v) -> str:
    return v if isinstance(v, str) and _YMD.match(v) else ""


def wrap(text, width) -> list:
    """照寬度折行（全形算 2、半形算 1），盡量不切斷英文字。"""
    out = []
    for para in _BAD.sub("", text).replace("\r", "").replace("\t", "  ").split("\n"):
        line, w = "", 0
        for part in re.findall(r"[!-~]+| +|.", para):
            size = sum(2 if unicodedata.east_asian_width(c) in "WFA" else 1 for c in part)
            if w + size > width and line:
                out.append(line.rstrip())
                line, w = "", 0
                part = part.lstrip()
                size = len(part) if part.isascii() else size
            while size > width:                               # 很長、不能斷的字
                out.append(part[:width])
                part = part[width:]
                size = len(part)
            line, w = line + part, w + size
        out.append(line.rstrip())
    return out


def day_name(date) -> str:
    d = datetime.date(int(date[:4]), int(date[5:7]), int(date[8:]))
    return f"{d.month}/{d.day}（{'一二三四五六日'[d.weekday()]}）"


def _head(s, title, sub=""):
    """一頁的標題。用自己的範本時放進範本的標題框（template.TSlide.head）。"""
    if hasattr(s, "head"):
        return s.head(title, sub)
    s.rect(0.6, 0.62, 0.05, 0.62, fill="D8455F")
    s.text(0.75, 0.5, 9.4 if sub else 11.9, 0.8, [[(title, {"bold": True})]], size=26, color=INK, anchor="m")
    if sub:
        s.text(10.0, 0.5, 2.75, 0.8, [sub], size=14, color=SOFT, align="r", anchor="m")


def _number(s):
    """頁碼：PowerPoint 的頁碼欄位，換順序、加頁會自己更新。用自己的範本時放在範本的頁碼位置（template.TSlide.number）。"""
    if hasattr(s, "number"):
        return s.number()
    s.text(11.95, 7.0, 0.85, 0.4, ["#"], size=14, color=SOFT, align="r", anchor="m")
    a, b = s.shapes[-1].rsplit("<a:r>", 1)
    run, rest = b.split("</a:r>", 1)
    s.shapes[-1] = a + '<a:fld id="{5C1D0A52-7B0E-4E0B-9B7E-6D61796B0001}" type="slidenum">' + run.replace("<a:t>#</a:t>", f"<a:t>{s.deck.slides.index(s) + 1}</a:t>") + "</a:fld>" + rest


def _page(deck, title, sub, lines, pics, store, caps=None):
    s = deck.slide(title)
    _head(s, title, sub)
    wide = 6.0 if pics else 12.0
    if any(lines):
        s.text(0.75, 1.6, wide, 5.4, lines, size=SIZE, color=INK, autofit=False)
    x, w = (7.05, 5.7) if any(lines) else (0.75, 11.85)
    n = len(pics)
    cols = 1 if n == 1 or (n == 2 and any(lines)) else 2
    rows = (n + cols - 1) // cols if n else 0
    said = [_BAD.sub("", (caps or {}).get(p, "")) for p in pics]
    foot = 0.55 if any(said) else 0                       # 有照片說明：圖矮一點，下面留兩行字
    for i, pid in enumerate(pics):
        cw, ch = (w - 0.2 * (cols - 1)) / cols, (5.4 - 0.2 * (rows - 1)) / rows
        s.image(store.pic_path(pid), x + (i % cols) * (cw + 0.2), 1.6 + (i // cols) * (ch + 0.2), cw, ch - foot)
        if said[i]:
            two = wrap(said[i], int(cw * 14))
            s.text(x + (i % cols) * (cw + 0.2), 1.6 + (i // cols) * (ch + 0.2) + ch - foot, cw, foot, two[:1] + [two[1] + ("…" if len(two) > 2 else "")] if len(two) > 1 else two,
                   size=12, color=SOFT, align="c", autofit=False)


class _Shots:
    """讓 _page 把附檔裡的截圖當照片放（代號 → 這台電腦上的圖檔）。"""

    def __init__(self, paths):
        self.paths = dict(paths or {})

    def pic_path(self, pid, small=False):
        return self.paths.get(pid, "")


PAGES_MAX, PAGE_LINES_MAX, LINE_MAX = 6, 40, 600


def build_pages(pages, shots=None, name="", look=None):
    """照給的字排一份簡報（v0.30.0：一篇文獻三頁）。→ 檔案內容。

    pages：[{"title", "sub", "lines": [字], "pics": [附檔代號]}]；shots：代號 → 圖檔（只放找得到、而且是 JPEG／PNG 的）。
    字照抄，只折行：不另外產生句子。一頁放不下，最後一行老實說還有幾行在筆記裡。look：自己的範本（檔案內容）。
    """
    if not isinstance(pages, list) or not pages:
        raise ValueError("沒有內容")
    title = _BAD.sub("", name if isinstance(name, str) else "")[:120] or "文獻"
    deck = template.TDeck(look, title=title) if look else Deck(title=title, author="Daybook")
    store = _Shots(shots)
    for pg in pages[:PAGES_MAX]:
        if not isinstance(pg, dict):
            continue
        head = _BAD.sub("", str(pg.get("title") or ""))[:160] or title
        sub = _BAD.sub("", str(pg.get("sub") or ""))[:80]
        pics = []
        for pid in pg.get("pics") if isinstance(pg.get("pics"), list) else []:
            path = store.pic_path(pid) if isinstance(pid, str) else ""
            if not path or pid in pics or len(pics) >= 2:
                continue
            try:
                image_size(path)
            except (OSError, ValueError, struct.error, IndexError):
                continue                                      # 不是 JPEG／PNG、讀不了：不放，字照樣有
            pics.append(pid)
        lines = []
        for t in (pg.get("lines") if isinstance(pg.get("lines"), list) else [])[:PAGE_LINES_MAX]:
            lines += wrap(str(t)[:LINE_MAX], 46 if pics else 96) if isinstance(t, str) else []
        if len(lines) > LINES:
            lines = lines[:LINES - 1] + [f"…（還有 {len(lines) - LINES + 1} 行放不下，在筆記裡）"]
        _page(deck, head, sub, lines, pics, store)
    if not deck.slides:
        raise ValueError("沒有內容")
    for s in deck.slides:
        _number(s)
    fd, path = tempfile.mkstemp(prefix="daybook-", suffix=".pptx")
    os.close(fd)
    try:
        deck.save(path)
        with open(path, "rb") as f:
            return f.read()
    finally:
        os.remove(path)


PLAN_A, PLAN_B = "這週重點", "下週計畫"


def said(n) -> str:
    """一筆日誌的字；附的檔案只寫名字（檔案不放進簡報）。"""
    names = "、".join(f["n"] for f in n.get("files") or [])
    return n["text"] + (("\n" if n["text"] else "") + "附檔：" + names if names else "")


def read_plan(text) -> tuple:
    """每週回顧自己寫的兩段（和 core.js 的 planRead 一樣）。"""
    a, b, second = [], [], False
    for line in text.split("\n"):
        if line.strip() == PLAN_A and not second and not "".join(a).strip():
            a = []
        elif line.strip() == PLAN_B and not second:
            second = True
        else:
            (b if second else a).append(line)
    return "\n".join(a).strip(), "\n".join(b).strip()


def _plan(deck, store, first):
    """自己寫的「這週重點、下週計畫」一頁，左右各一欄；太長的接到下一頁。"""
    page = store.map.get("week" + first.replace("-", ""))
    if not page or page.get("x") or page["t"] != "page":
        return
    left, right = (wrap(x, 46) if x else [] for x in read_plan(page["text"]))
    k = 0
    while left or right:
        s = deck.slide(PLAN_A)
        _head(s, "這週重點、下週計畫" + ("（續）" if k else ""))
        for x, name, lines in ((0.75, PLAN_A, left), (6.95, PLAN_B, right)):
            if lines:
                s.text(x, 1.55, 5.7, 0.45, [[(name, {"bold": True})]], size=18, color=INK)
                s.text(x, 2.05, 5.7, 4.9, lines[:LINES - 1], size=SIZE, color=INK, autofit=False)
        left, right, k = left[LINES - 1:], right[LINES - 1:], k + 1


def _review(deck, store, first, last, today):
    """回顧那一頁：這段時間做完的、還沒做的、寫到哪些樣品。"""
    items = [it for it in store.all() if not it.get("x")]
    done = sorted((it for it in items if it["t"] == "todo" and it.get("done") and first <= it.get("doneOn", "") <= last), key=lambda it: (it["doneOn"], it["c"]))
    late = sorted((it for it in items if it["t"] == "todo" and not it.get("done") and it.get("date") and it["date"] < today and it["date"] <= last), key=lambda it: (it["date"], it["c"]))
    count, forms = {}, {}
    for it in items:                                          # 同一個標籤有好幾種寫法：用最多的那一種（和畫面一樣）
        for t in {t.lower(): t for t in reversed(TAG.findall(str(it.get("title") or "") + " " + it["text"]))}.values():
            here = forms.setdefault(t.lower(), {})
            here[t] = here.get(t, 0) + 1
    names = {k: min(f, key=lambda t: (-f[t], t)) for k, f in forms.items()}
    for n in store.notes(first, last):
        found = TAG.findall(n.get("text", ""))
        for k in {t.lower() for t in found}:                  # 一筆裡寫好幾次算一次
            count[k] = count.get(k, 0) + 1

    def column(rows):
        lines = []
        for r in rows:
            lines += [("・" if k == 0 else "　") + x for k, x in enumerate(wrap(r, 42))]
        return lines if len(lines) <= 11 else lines[:10] + [f"…（一共 {len(rows)} 項）"]
    s = deck.slide("回顧")
    _head(s, f"{day_name(first)} – {day_name(last)}")
    for x, title, rows, empty in ((0.75, f"完成 {len(done)} 項", [it["text"].split("\n")[0] for it in done], "這段時間沒有做完的待辦"),
                                  (6.95, f"還沒做 {len(late)} 項", [f"{day_name(it['date'])[:-3]} {it['text']}".split("\n")[0] for it in late], "沒有逾期的")):
        s.text(x, 1.55, 5.7, 0.45, [[(title, {"bold": True})]], size=18, color=INK)
        s.text(x, 2.05, 5.7, 4.1, column(rows) or [empty], size=16, color=INK if rows else SOFT, autofit=False)
    if count:
        top = sorted(count, key=lambda k: (-count[k], k))[:12]
        s.text(0.75, 6.35, 11.9, 0.7, ["寫到：" + "　".join(f"#{names[k]}（{count[k]}）" for k in top)], size=14, color=SOFT)


def _steps(deck, steps, tag):
    """Magic Tool 裡這個樣品做過的步驟（magic.steps 的樣子），一行一步；太多接到下一頁。"""
    lines = []
    for s in steps:
        when = f"{int(s['date'][5:7])}/{int(s['date'][8:])}" if s["date"] else "日期不明"
        lines += wrap(f"{when}　{s['what']}" + (f"　{s['text']}" if s["text"] else "") + (f"（{s['who']}）" if s["who"] else ""), 96)
    k = 0
    while lines:
        p = deck.slide("製程步驟")
        _head(p, f"#{tag} 製程步驟" + ("（續）" if k else ""))
        p.text(0.75, 1.6, 12.0, 5.4, lines[:LINES], size=SIZE, color=INK, autofit=False)
        lines, k = lines[LINES:], k + 1


def build(store, first="", last="", tag="", ids=None, week=False, today=None, steps=None, look=None, use="lab"):
    """(檔案內容, 用了幾筆日誌)。ids：只放這幾筆、照這個順序。week：前面加自己寫的重點（有寫的話）和一頁回顧。steps：前面加一頁製程步驟。look：自己的範本（檔案內容）。use：用途（種類叫什麼）。沒有日誌 → 一頁寫「這段時間沒有日誌」。"""
    first, last = _date(first), _date(last)
    tag = tag[:30] if isinstance(tag, str) else ""
    if isinstance(ids, list):
        by = {n["id"]: n for n in store.notes()}
        notes = [by[i] for i in dict.fromkeys(x for x in ids if isinstance(x, str)) if i in by]
    else:
        notes = store.notes(first, last, tag)
    span = " – ".join(day_name(d) for d in dict.fromkeys(x for x in (first, last) if x))
    name = "日誌" + (f" #{tag}" if tag else "")
    deck = template.TDeck(look, title=name) if look else Deck(title=name, author="Daybook")
    if week and first and last:
        _plan(deck, store, first)
        _review(deck, store, first, last, today or time.strftime("%Y-%m-%d"))
    if steps:
        _steps(deck, steps, tag)
    pages = []                                                # [日期, 右上角, 字, 照片, 照片說明]
    merged = {}                                               # 沒有照片的：同一天併在一起（自己排過順序的，只併相鄰的）
    for n in notes:
        kind = KINDS.get(use, KINDS["lab"]).get(n.get("kind"), "")
        pics = [p for p in n.get("pics") or [] if os.path.isfile(store.pic_path(p))]
        if pics:
            pages.append([n["date"], n["time"] + (f"　{kind}" if kind else ""), wrap(said(n), 46), pics, n.get("caps")])
            if isinstance(ids, list):
                merged = {}
            continue
        lines = wrap(f"{n['time']}　" + (f"〔{kind}〕" if kind else "") + said(n), 96)
        if n["date"] in merged:
            merged[n["date"]][2] += [""] + lines
        else:
            if isinstance(ids, list):
                merged = {}
            merged[n["date"]] = [n["date"], "", lines, [], None]
            pages.append(merged[n["date"]])
    for date, sub, lines, pics, caps in pages:
        k = 0
        while k == 0 or lines or pics:
            _page(deck, day_name(date) + ("（續）" if k else ""), sub or (f"#{tag}" if tag else ""), lines[:LINES], pics[:4], store, caps)
            lines, pics, k = lines[LINES:], pics[4:], k + 1
    if not deck.slides:
        deck.slide("沒有日誌").text(0.75, 3, 11.8, 1.5, [f"{span} 這段時間沒有日誌" if span else "沒有日誌"], size=24, color=SOFT, align="c")
    for s in deck.slides:
        _number(s)
    fd, path = tempfile.mkstemp(prefix="daybook-", suffix=".pptx")
    os.close(fd)
    try:
        deck.save(path)
        with open(path, "rb") as f:
            return f.read(), len(notes)
    finally:
        os.remove(path)
