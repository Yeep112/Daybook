"""把一段日期的日誌做成 PowerPoint（給組會用）。用 yeep-core 的 pptx（不用裝套件），全部在這台電腦上做。

有照片的日誌一筆一頁（左邊字、右邊照片，最多 4 張一頁）；沒有照片的同一天併在一頁。字太多會接到下一頁（標題寫「續」）。
"""
from __future__ import annotations

import datetime
import os
import re
import tempfile
import time
import unicodedata

from .yeep_core.pptx import Deck

TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
KINDS = {"exp": "實驗", "idea": "想法", "meet": "組會", "lit": "文獻"}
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


def _page(deck, title, sub, lines, pics, store):
    s = deck.slide(title)
    s.rect(0.6, 0.62, 0.05, 0.62, fill="D8455F")
    s.text(0.75, 0.5, 9.4, 0.8, [[(title, {"bold": True})]], size=26, color=INK, anchor="m")
    if sub:
        s.text(10.0, 0.5, 2.75, 0.8, [sub], size=14, color=SOFT, align="r", anchor="m")
    wide = 6.0 if pics else 12.0
    if any(lines):
        s.text(0.75, 1.6, wide, 5.4, lines, size=SIZE, color=INK, autofit=False)
    x, w = (7.05, 5.7) if any(lines) else (0.75, 11.85)
    n = len(pics)
    cols = 1 if n == 1 or (n == 2 and any(lines)) else 2
    rows = (n + cols - 1) // cols if n else 0
    for i, pid in enumerate(pics):
        cw, ch = (w - 0.2 * (cols - 1)) / cols, (5.4 - 0.2 * (rows - 1)) / rows
        s.image(store.pic_path(pid), x + (i % cols) * (cw + 0.2), 1.6 + (i // cols) * (ch + 0.2), cw, ch)


def _review(deck, store, first, last, today):
    """回顧那一頁：這段時間做完的、還沒做的、寫到哪些樣品。"""
    items = [it for it in store.all() if not it.get("x")]
    done = sorted((it for it in items if it["t"] == "todo" and it.get("done") and first <= it.get("doneOn", "") <= last), key=lambda it: (it["doneOn"], it["c"]))
    late = sorted((it for it in items if it["t"] == "todo" and not it.get("done") and it.get("date") and it["date"] < today and it["date"] <= last), key=lambda it: (it["date"], it["c"]))
    count, names = {}, {}
    for n in store.notes(first, last):
        found = TAG.findall(n.get("text", ""))
        for t in found:
            names.setdefault(t.lower(), t)
        for k in {t.lower() for t in found}:                  # 一筆裡寫好幾次算一次
            count[k] = count.get(k, 0) + 1

    def column(rows):
        lines = []
        for r in rows:
            lines += [("・" if k == 0 else "　") + x for k, x in enumerate(wrap(r, 42))]
        return lines if len(lines) <= 11 else lines[:10] + [f"…（一共 {len(rows)} 項）"]
    s = deck.slide("回顧")
    s.rect(0.6, 0.62, 0.05, 0.62, fill="D8455F")
    s.text(0.75, 0.5, 11.9, 0.8, [[(f"{day_name(first)} – {day_name(last)}", {"bold": True})]], size=26, color=INK, anchor="m")
    for x, title, rows, empty in ((0.75, f"完成 {len(done)} 項", [it["text"].split("\n")[0] for it in done], "這段時間沒有做完的待辦"),
                                  (6.95, f"還沒做 {len(late)} 項", [f"{day_name(it['date'])[:-3]} {it['text']}".split("\n")[0] for it in late], "沒有逾期的")):
        s.text(x, 1.55, 5.7, 0.45, [[(title, {"bold": True})]], size=18, color=INK)
        s.text(x, 2.05, 5.7, 4.1, column(rows) or [empty], size=16, color=INK if rows else SOFT, autofit=False)
    if count:
        top = sorted(count, key=lambda k: (-count[k], k))[:12]
        s.text(0.75, 6.35, 11.9, 0.7, ["寫到：" + "　".join(f"#{names[k]}（{count[k]}）" for k in top)], size=14, color=SOFT)


def build(store, first="", last="", tag="", ids=None, week=False, today=None):
    """(檔案內容, 用了幾筆日誌)。ids：只放這幾筆、照這個順序。week：前面加一頁回顧。沒有日誌 → 一頁寫「這段時間沒有日誌」。"""
    first, last = _date(first), _date(last)
    tag = tag[:30] if isinstance(tag, str) else ""
    if isinstance(ids, list):
        by = {n["id"]: n for n in store.notes()}
        notes = [by[i] for i in dict.fromkeys(x for x in ids if isinstance(x, str)) if i in by]
    else:
        notes = store.notes(first, last, tag)
    span = " – ".join(day_name(d) for d in dict.fromkeys(x for x in (first, last) if x))
    deck = Deck(title="日誌" + (f" #{tag}" if tag else ""), author="Daybook")
    if week and first and last:
        _review(deck, store, first, last, today or time.strftime("%Y-%m-%d"))
    pages = []                                                # [日期, 右上角, 字, 照片]
    merged = {}                                               # 沒有照片的：同一天併在一起（自己排過順序的，只併相鄰的）
    for n in notes:
        kind = KINDS.get(n.get("kind"), "")
        pics = [p for p in n.get("pics") or [] if os.path.isfile(store.pic_path(p))]
        if pics:
            pages.append([n["date"], n["time"] + (f"　{kind}" if kind else ""), wrap(n["text"], 46), pics])
            if isinstance(ids, list):
                merged = {}
            continue
        lines = wrap(f"{n['time']}　" + (f"〔{kind}〕" if kind else "") + n["text"], 96)
        if n["date"] in merged:
            merged[n["date"]][2] += [""] + lines
        else:
            if isinstance(ids, list):
                merged = {}
            merged[n["date"]] = [n["date"], "", lines, []]
            pages.append(merged[n["date"]])
    for date, sub, lines, pics in pages:
        k = 0
        while k == 0 or lines or pics:
            _page(deck, day_name(date) + ("（續）" if k else ""), sub or (f"#{tag}" if tag else ""), lines[:LINES], pics[:4], store)
            lines, pics, k = lines[LINES:], pics[4:], k + 1
    if not deck.slides:
        deck.slide("沒有日誌").text(0.75, 3, 11.8, 1.5, [f"{span} 這段時間沒有日誌" if span else "沒有日誌"], size=24, color=SOFT, align="c")
    fd, path = tempfile.mkstemp(prefix="daybook-", suffix=".pptx")
    os.close(fd)
    try:
        deck.save(path)
        with open(path, "rb") as f:
            return f.read(), len(notes)
    finally:
        os.remove(path)
