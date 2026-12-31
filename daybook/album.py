"""背景和頭像的照片（v0.51.0）：電腦這一邊只負責收著。今天放哪一張由畫面算（docs/album.js）。

放在程式自己的資料夾 `paths.home()/art`（不是會同步的資料夾：不會跟著 Synology 出去，也不進備份檔）：
  list.json          清單：代號、位置、當背景還是頭像、怎麼換。不記檔名。
  <代號>.jpg、<代號>-s.jpg   照片和縮圖
程式不會自己刪照片；只有使用者在圖片庫按了刪除（清單上留一個記號 x），才把那兩個檔拿掉。
配對過的手機（v0.52.0，使用者 2026-12-28 22:35、23:33 兩次同意）從 phone.py 的 `/sync/art` 拿：原檔在這裡，手機只留今天要用的。
clean／newer 和 docs/album.js 一樣（tests/fixtures/album.json 兩邊的測試都讀）。
"""
from __future__ import annotations

import json
import math
import os
import re
import secrets
import threading

from . import paths

PAGES = ("day", "todos", "journal", "lit", "samples", "book", "week", "settings")
MAX = 300                                                      # 最多幾張（刪掉的記號不算）
MAX_FULL = 4 * 1024 * 1024                                     # 長邊 2048 的 JPEG 大約 300–900 KB
MAX_THUMB = 600 * 1024
_ID = re.compile(r"[a-z0-9]{3,32}")
_YMD = re.compile(r"\d{4}-\d\d-\d\d", re.ASCII)
_HEX = re.compile(r"#[0-9a-f]{6}")
_FILE = re.compile(r"[0-9a-f]{22}")


def _num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _int(v, lo, hi, default):
    return max(lo, min(hi, math.floor(v + 0.5))) if _num(v) else default


def _id(v) -> str:
    return v if isinstance(v, str) and _ID.fullmatch(v) else ""


def _one(v) -> bool:
    return _num(v) and v == 1


def _place(v) -> list:
    if not isinstance(v, list) or len(v) != 3:
        return [50, 32, 100]
    return [_int(v[0], 0, 100, 50), _int(v[1], 0, 100, 32), _int(v[2], 100, 400, 100)]


def _pages(raw, none=False) -> dict:
    out = {}
    if isinstance(raw, dict):
        for p in PAGES:
            v = raw.get(p)
            if _id(v) or (none and v == "-"):
                out[p] = v
    return out


def clean(raw):
    """看不懂的回 None。k：p 照片、s 怎麼換、d 今天自己換的。"""
    if not isinstance(raw, dict) or not _id(raw.get("id")) or not _num(raw.get("u")) or raw["u"] < 0 or not isinstance(raw.get("by"), str):
        return None
    k = raw.get("k")
    o = {"id": raw["id"], "k": k, "u": math.floor(raw["u"]), "by": raw["by"][:32]}
    if k == "p":
        if _one(raw.get("x")):
            o["x"] = 1
            return o
        o.update(c=_int(raw.get("c"), 0, 9 * 10 ** 15, o["u"]), bg=int(_one(raw.get("bg"))), av=int(_one(raw.get("av"))),
                 pos=_place(raw.get("pos")), cut=_place(raw.get("cut")))
        m = raw.get("m")
        if isinstance(m, dict):
            t = m.get("t")
            o["m"] = {"d": _int(m.get("d"), 0, 255, 0), "b": _int(m.get("b"), 0, 255, 255), "t": t if isinstance(t, str) and _HEX.fullmatch(t) else "#808080",
                      "h": _int(m.get("h"), 0, 359, 0), "s": _int(m.get("s"), 0, 100, 0)}
        if film(raw.get("f")):                                 # 會動的（v0.53.0）：[幾格, 一格幾毫秒]，只當頭像
            o["f"], o["bg"] = [int(v) for v in raw["f"]], 0
            if isinstance(raw.get("h"), str) and _FILE.fullmatch(raw["h"]):      # 那個檔的指紋（v0.55.0）：再放一次認得出來；會動的不給手機，所以也不會傳出去
                o["h"] = raw["h"]
        return o
    if k == "s" and o["id"] == "set":
        o.update(how=raw["how"] if raw.get("how") in ("page", "one") else "day", one=_id(raw.get("one")), avone=_id(raw.get("avone")), pages=_pages(raw.get("pages"), True))
        return o
    if k == "d" and o["id"] == "today":
        if not isinstance(raw.get("day"), str) or not _YMD.fullmatch(raw["day"]):
            return None
        o.update(day=raw["day"], bg=_pages(raw.get("bg")), av=_pages(raw.get("av")))
        return o
    return None


def film(f) -> bool:
    return isinstance(f, list) and len(f) == 2 and all(_num(v) and v == math.floor(v) for v in f) and 8 <= f[0] <= 96 and f[0] % 8 == 0 and 40 <= f[1] <= 2000


def shared(items) -> list:
    """給手機、從手機收的：會動的頭像不算，使用者只同意了照片（docs/隱私.md）。"""
    return [o for o in items if not (isinstance(o, dict) and o.get("f"))] if isinstance(items, list) else []


def newer(a, b) -> bool:
    return b is None or a["u"] > b["u"] or (a["u"] == b["u"] and a["by"] > b["by"])


class Album:
    def __init__(self, folder=""):
        self.folder = folder or os.path.join(paths.home(), "art")
        self.lock = threading.RLock()
        self.rev = 0                                           # 有變就加一：開著的視窗看到變大就來拿
        self.epoch = secrets.token_hex(6)                      # 這次打開的代號：手機看到不一樣就整份重拿
        self.seq = {}                                          # 哪一項是第幾次改的
        self.book = {}
        try:
            with open(self._list, encoding="utf-8") as f:
                self._take(json.load(f))
        except (OSError, ValueError):
            pass                                               # 還沒放過、或寫到一半壞掉：照片檔都還在

    @property
    def _list(self) -> str:
        return os.path.join(self.folder, "list.json")

    def _take(self, items) -> list:
        got = []
        for raw in items if isinstance(items, list) else []:
            o = clean(raw)
            if not o or not newer(o, self.book.get(o["id"])):
                continue
            if o["k"] == "p" and o["id"] not in self.book and not o.get("x") and sum(1 for v in self.book.values() if v["k"] == "p" and not v.get("x")) >= MAX:
                continue
            self.book[o["id"]] = o
            got.append(o)
        return got

    def items(self, since=0) -> list:
        """全部，或 since 之後變過的。"""
        with self.lock:
            return [o for i, o in self.book.items() if not since or self.seq.get(i, 0) > since]

    def sizes(self, ids) -> dict:
        """這幾張裡，這台電腦真的有原檔的 → { 代號: 幾個位元組 }。手機要拿掉自己那份之前靠這個確認。"""
        out = {}
        for i in ids:
            full = self.path(i)
            if full:
                try:
                    out[i] = os.path.getsize(full)
                except OSError:
                    pass
        return out

    def put(self, items) -> int:
        """收下清單；→ 收了幾項。「刪掉」的把檔案也拿掉。寫不進去會丟 OSError。"""
        with self.lock:
            got = self._take(items)
            if not got:
                return 0
            os.makedirs(self.folder, exist_ok=True)
            part = self._list + ".part"
            with open(part, "w", encoding="utf-8", newline="\n") as f:
                json.dump(list(self.book.values()), f, ensure_ascii=False)
            os.replace(part, self._list)
            for o in got:
                if o.get("x"):
                    for small in (False, True):
                        try:
                            os.remove(self._file(o["id"], small))
                        except OSError:
                            pass
            self.rev += 1
            for o in got:
                self.seq[o["id"]] = self.rev
            return len(got)

    def _file(self, pid, small) -> str:
        return os.path.join(self.folder, pid + ("-s.jpg" if small else ".jpg"))

    def path(self, pid, small=False) -> str:
        """那張照片的檔；沒有、或已經刪掉的回空字串。"""
        with self.lock:
            o = self.book.get(pid) if _id(pid) else None
            if o is None or o["k"] != "p" or o.get("x"):
                return ""
            full = self._file(pid, small)
            return full if os.path.isfile(full) else ""

    def put_pic(self, pid, full, thumb) -> bool:
        """只收 JPEG；同一個代號已經有了就不動（內容不會變）。"""
        if not _id(pid) or not full.startswith(b"\xff\xd8\xff") or not thumb.startswith(b"\xff\xd8\xff") or len(full) > MAX_FULL or len(thumb) > MAX_THUMB:
            return False
        with self.lock:
            if (self.book.get(pid) or {}).get("x"):
                return True                                    # 剛剛在另一台刪掉的：不用再放回來
            os.makedirs(self.folder, exist_ok=True)
            for small, data in ((True, thumb), (False, full)):
                to = self._file(pid, small)
                if os.path.isfile(to):
                    continue
                with open(to + ".part", "wb") as f:
                    f.write(data)
                os.replace(to + ".part", to)
            return True
