"""把一段日期的日誌做成 PowerPoint（給組會用）。用 yeep-core 的 pptx（不用裝套件），全部在這台電腦上做。

有照片的日誌一筆一頁（左邊字、右邊照片，最多 4 張一頁）；沒有照片的同一天併在一頁。字太多會接到下一頁（標題寫「續」）。
"""
from __future__ import annotations

import datetime
import os
import re
import tempfile
import unicodedata

from .yeep_core.pptx import Deck

TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
KINDS = {"exp": "實驗", "idea": "想法", "meet": "組會", "lit": "文獻"}
INK, SOFT = "1C2A33", "51616B"
SIZE = 18
LINES = 13                                                # 一頁放幾行（18 pt）
_YMD = re.compile(r"^\d{4}-\d{2}-\d{2}$")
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


def build(store, first="", last="", tag=""):
    """(檔案內容, 用了幾筆日誌)。沒有日誌 → 一頁寫「這段時間沒有日誌」。"""
    first, last = _date(first), _date(last)
    tag = tag[:30] if isinstance(tag, str) else ""
    notes = store.notes(first, last, tag)
    span = " – ".join(day_name(d) for d in dict.fromkeys(x for x in (first, last) if x))
    deck = Deck(title="日誌" + (f" #{tag}" if tag else ""), author="Daybook")
    plain = {}                                                # 沒有照片的：同一天併在一起
    pages = []
    for n in notes:
        kind = KINDS.get(n.get("kind"), "")
        pics = [p for p in n.get("pics") or [] if os.path.isfile(store.pic_path(p))]
        if not pics:
            if n["date"] not in plain:
                plain[n["date"]] = []
                pages.append((n["date"], None, None))
            plain[n["date"]] += wrap(f"{n['time']}　" + (f"〔{kind}〕" if kind else "") + n["text"], 96) + [""]
        else:
            pages.append((n["date"], n["time"] + (f"　{kind}" if kind else ""), (wrap(n["text"], 46), pics)))
    for date, sub, body in pages:
        if body is None:
            lines, pics = plain[date][:-1], []
        else:
            lines, pics = body
        k = 0
        while k == 0 or lines or pics:
            _page(deck, day_name(date) + ("（續）" if k else ""), sub or (f"#{tag}" if tag else ""), lines[:LINES], pics[:4], store)
            lines, pics, k = lines[LINES:], pics[4:], k + 1
    if not pages:
        deck.slide("沒有日誌").text(0.75, 3, 11.8, 1.5, [f"{span} 這段時間沒有日誌" if span else "沒有日誌"], size=24, color=SOFT, align="c")
    fd, path = tempfile.mkstemp(prefix="daybook-", suffix=".pptx")
    os.close(fd)
    try:
        deck.save(path)
        with open(path, "rb") as f:
            return f.read(), len(notes)
    finally:
        os.remove(path)
