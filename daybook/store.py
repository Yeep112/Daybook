"""電腦版的資料：待辦、日誌、記事本存在一個資料夾裡，每台裝置寫自己的那一個檔。

資料夾（使用者可以換到 Synology Drive 這類同步資料夾）：

    daybook-<這台的代號>.jsonl      這台電腦改過的項目，一行一個 JSON，只往後加
    daybook-<別台的代號>.jsonl      別台電腦寫的（同步資料夾帶過來的），這台只讀不寫
    files/<代號>/<檔名>              附在日誌、記事的檔案（files.py）；同一個檔只存一份。程式不會自己刪
    photos/<代號>.jpg、<代號>-s.jpg  日誌的照片和縮圖；代號是亂數、內容寫了就不改，所以兩台也不會撞在一起。程式不會自己刪照片

為什麼每台各寫各的：兩台電腦同時離線各自改，同步軟體只是把兩個不同的檔都帶到兩邊，不會有「衝突的副本」、不會互相蓋掉。
畫面看到的 = 全部檔案合起來：同一個 id 留最後改的那一版（u 大的；u 一樣比 by）。刪除也是一行（x = 1）。
這套「誰比較新」和 docs/core.js 的 newer() 一樣（tests/test_store.py 拿同一組資料兩邊比）。

  Store(folder, device).load()   讀全部檔案
  put(items)                     合併，換上去的那幾項加到自己的檔；回傳換上去的
  refresh()                      別的檔有沒有變（視窗回到前面時叫一次，不輪詢）；回傳變了的項目
  since(rev) / all()             給畫面：第 rev 次以後變的、全部
  relocate(new_folder)           換資料夾：把目前看到的全部帶過去（舊資料夾不動）
  backup(folder, keep)           每天第一次打開時把自己的檔抄一份（留最近幾份）
  stats(today)                   今天幾項沒做、逾期幾項…（給 Yeep Hub 卡片）

檔案壞了一行（斷電寫到一半）：那一行略過，其他照讀。依賴：只有標準函式庫；Python 3.9 可以跑。
"""
from __future__ import annotations

import calendar
import datetime
import glob
import hashlib
import json
import math
import os
import re
import secrets
import shutil
import threading
import time

from . import files

FORMAT = 15                                 # 2：照片（pics）、日誌範本（tpl）；3：待辦的提醒時間（at）；4：記事的照片、從哪一版改來的（b）；5：照片說明（caps）、另一版是誰的（of）；6：每月固定（fix）；7：附的檔案（files）；8：文獻的那一頁可以放 30 個檔，其他照舊 12 個；9：行程（event）。舊的檔照讀；10：待辦釘在哪一天的最上面（top）；11：每週重複可以選好幾天（wd）、每兩週（ev）；12：行程提早幾分鐘提醒（rem）；13：行程可以重複（rep、wd、ev、till、skip）、到幾點（end）；14：在「今天」倒數的行程（cd）；15：待辦也能倒數
PHOTOS = "photos"
MAX_PICS, MAX_PIC_BYTES = 12, 4 * 1024 * 1024
MAX_FILES, MAX_LIT_FILES, MAX_NAME = 12, 30, 120
PREFIX, SUFFIX = "daybook-", ".jsonl"
TYPES = ("todo", "note", "page", "event")
KINDS = ("log", "exp", "idea", "meet", "lit")
REPS = ("day", "week", "month")
LEADS, LEAD = (0, 10, 60, -1), 10          # 行程提早幾分鐘提醒（和 core.js 的一樣）
MAX_TODO, MAX_TEXT, MAX_TITLE, MAX_BY, MAX_TAGS, MAX_CAP, MAX_SKIP = 500, 20000, 120, 40, 20, 200, 120
DAY_MS = 86400000
_ID = re.compile(r"^[a-z0-9]{8,32}$")
_YMD = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_VER = re.compile(r"^\d+\|")
_WEEK = re.compile(r"^(week\d{8}|done[0-9a-z]{16}|lit[0-9a-z]{16}|cv[0-9a-z]{16})$")   # 每週回顧自己寫的那一頁、樣品的結案（core.js 的 closeId）、一篇文獻（litId）：id 是算出來的，兩台會各自建一頁
_HM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
_VAULT = re.compile(r"^vl[tk][0-9a-z]{16}$")                # 上鎖的空間（v0.37.0）：字是畫面加密過的，這邊只存、不看、不做副本


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and 0 < v < 1e16


def _s(v, n):
    return v[:n] if isinstance(v, str) else ""


def _ymd(v):
    if not (isinstance(v, str) and _YMD.match(v)):
        return ""
    try:
        time.strptime(v, "%Y-%m-%d")
    except ValueError:
        return ""
    return v


def _pics(raw) -> list:
    out = []
    for p in raw if isinstance(raw, list) else []:
        if isinstance(p, str) and _ID.match(p) and p not in out and len(out) < MAX_PICS:
            out.append(p)
    return out


_BAD_NAME = re.compile('[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\\\\/:*?"<>|]')


def file_name(v) -> str:
    """附檔的名字（和 core.js 的 cleanName 一樣）：不能有路徑、控制字元、會把副檔名倒過來顯示的字；太長的留住副檔名。"""
    t = _BAD_NAME.sub("_", _s(v, 400)).strip()
    dot = t.rfind(".")
    ext = t[dot:] if dot > 0 and len(t) - dot <= 12 else ""
    return (t[:MAX_NAME - len(ext)] + ext if len(t) > MAX_NAME else t) or "檔案"


_LIT = re.compile(r"^lit[0-9a-z]{16}$")


def max_files(item_id) -> int:
    """一筆最多幾個檔：文獻的那一頁 30 個，其他 12 個。和 core.js 的 maxFiles 一樣。"""
    return MAX_LIT_FILES if isinstance(item_id, str) and _LIT.match(item_id) else MAX_FILES


def _files(raw, item_id=None) -> list:
    out, seen, top = [], set(), max_files(item_id)
    for f in raw if isinstance(raw, list) else []:
        if not isinstance(f, dict) or not isinstance(f.get("id"), str) or not _ID.match(f["id"]) or f["id"] in seen or len(out) >= top:
            continue
        seen.add(f["id"])
        s = f.get("s")
        out.append({"id": f["id"], "n": file_name(f.get("n")), "s": int(s) if _num(s) and int(s) == s and 1 <= s <= 10 ** 13 else 0})
    return out


def _caps(raw, pics) -> dict:
    """照片說明：只留這一筆真的有的照片。"""
    out = {}
    for p in pics if isinstance(raw, dict) else []:
        t = re.sub(r"\s+", " ", _s(raw.get(p), MAX_CAP)).strip()
        if t:
            out[p] = t
    return out


def ver(it) -> str:
    """這一版的記號：時間|誰改的。"""
    return f"{it['u']}|{it['by']}"


def words(it) -> str:
    return "" if it.get("x") else "\n".join([str(it.get("title") or ""), str(it.get("text") or "")] + sorted((it.get("caps") or {}).values()) + [f["n"] for f in it.get("files") or []] + [str((it.get("fix") or {}).get("amt") or "")]).strip()


def made_apart(a, b) -> bool:
    """同一週的回顧（或同一個樣品的結案），兩台各自建了一頁（建立時間不一樣）：沒有共同的上一版，但真的是分開寫的。"""
    return bool(_WEEK.match(a["id"])) and a["c"] != b["c"]


def spare_id(lost) -> str:
    return hashlib.sha256(f"{lost['id']}:{lost['u']}:{lost['by']}".encode("utf-8")).hexdigest()[:16]


def spare(lost, now_ms, device) -> dict:
    """兩邊同時改過、沒被留下的那一版 → 副本。id 用算的：兩台電腦各自做也只會有一份。"""
    one = dict(lost, id=spare_id(lost), of=lost["id"], u=now_ms, by=device)
    for k in ("src", "b"):
        one.pop(k, None)
    if lost["t"] == "page":
        one["title"] = (lost.get("title") or "沒有標題")[:100] + "（同時改的另一版）"
    else:
        one["text"] = lost["text"][:{"note": 19000, "event": 100}.get(lost["t"], 480)] + "（同時改的另一版）"
    return one


_TICK = re.compile(r"^(\s{0,3}(?:[-*•]\s+)?)(?:\[([ xX✓]?)\]|([☐☑]))(\s+\S.*)$")      # 可以勾的一項：和 core.js 的 CHECK 一樣


def ticks_both(lost, kept) -> str:
    """兩邊同時改的同一頁，只差清單的打勾（v0.49.0）→ 合起來的字：任何一邊勾過的都算勾。差別的不只這個 → ""。"""
    if lost["t"] != "page" or kept["t"] != "page" or words(dict(lost, text="")) != words(dict(kept, text="")):
        return ""
    a, b = lost["text"].split("\n"), kept["text"].split("\n")
    if len(a) != len(b):
        return ""
    for i, (x, y) in enumerate(zip(a, b)):
        if x == y:
            continue
        m, n = _TICK.match(x), _TICK.match(y)
        if not m or not n or (m[1], m[4]) != (n[1], n[4]):
            return ""
        if (m[2] or "").strip() or m[3] == "☑":
            b[i] = x
    return "\n".join(b)


def tick_merge(lost, kept, now_ms, device) -> list:
    """→ 要存的：合起來的那一頁（沒有多勾就不用）＋一個「這一版處理過了」的記號（刪掉的副本，不會出現在畫面上；之後再拿掉勾才不會又被勾回來）。不是這種 → []。
    新的那一版的時間、是誰改的都用算的：兩台電腦各自合一次也是同一版，不然又會變成「從同一版分開改的」。"""
    text = ticks_both(lost, kept)
    if not text:
        return []
    done = {"id": spare_id(lost), "t": "page", "c": now_ms, "u": now_ms, "by": device, "x": 1}
    return ([dict(kept, text=text, u=kept["u"] + 1, by="ticks", b=ver(kept))] if text != kept["text"] else []) + [done]


def _fix(f):
    """每月固定的欄位（和 core.js 的 cleanFix 一樣）；不完整 → None。"""
    def whole(v, lo, hi):
        return _num(v) and int(v) == v and lo <= v <= hi
    if not isinstance(f, dict) or not whole(f.get("day"), 1, 31) or not isinstance(f.get("mon"), str) or not _ymd(f["mon"] + "-01"):
        return None
    out = {"day": int(f["day"]), "mon": f["mon"]}
    if whole(f.get("amt"), 1, 10 ** 9):
        out["amt"] = int(f["amt"])
    if f.get("auto"):
        out["auto"] = 1
    if f.get("grp") in ("pay", "inv"):
        out["grp"] = f["grp"]
    return out


def _wd(raw, date):
    """每週哪幾天（"135"＝一、三、五）→ 排好、不重複；和那一天的星期幾一樣就不用記。和 core.js 的 cleanWd 一樣。"""
    if not isinstance(raw, str) or not re.match(r"^[1-7]{1,20}\Z", raw):
        return ""
    s = "".join(c for c in "1234567" if c in raw)
    return "" if s == str(datetime.date.fromisoformat(date).isoweekday()) else s


def _weekly(out, raw):
    """每週的那兩個欄位（哪幾天、每兩週）：待辦、行程一樣。"""
    wd = _wd(raw.get("wd"), out["date"])
    if wd:
        out["wd"] = wd
    if type(raw.get("ev")) is int and raw["ev"] == 2:
        out["ev"] = 2


def event_on(it, day) -> bool:
    """這個行程那天有沒有（v0.46.0 起行程可以重複：date 是第一次、till 最後到哪天、skip 不去的那幾天）。和 core.js 的 eventOn 一樣（parity.json 的 occurs）。"""
    if day in it.get("skip", ()):
        return False
    if day == it["date"]:
        return True
    rep = it.get("rep")
    if not rep or day < it["date"] or day > it.get("till", "9999"):
        return False
    if rep == "day":
        return True
    first, d = datetime.date.fromisoformat(it["date"]), datetime.date.fromisoformat(day)
    if rep == "month":                                     # 31 號的，短的月份就是月底
        return d.day == min(first.day, calendar.monthrange(d.year, d.month)[1])
    if str(d.isoweekday()) not in (it.get("wd") or str(first.isoweekday())):
        return False
    weeks = ((d - datetime.timedelta(days=d.isoweekday())) - (first - datetime.timedelta(days=first.isoweekday()))).days // 7
    return it.get("ev") != 2 or weeks % 2 == 0


def event_dates(it, lo, hi) -> list:
    """會重複的行程，lo 到 hi（都含）之間有哪幾天。"""
    d, last, out = datetime.date.fromisoformat(max(lo, it["date"])), min(hi, it.get("till", "9999")), []
    while d.isoformat() <= last:
        if event_on(it, d.isoformat()):
            out.append(d.isoformat())
        d += datetime.timedelta(days=1)
    return out


def event_due(it, now):
    """這個行程現在該不該提醒：該 → 還有幾分鐘開始（0 以下＝開始了），不該 → None。開始超過 30 分鐘就不說了。和 core.js 的 eventDue 一樣。"""
    lead = it.get("rem", LEAD)
    if lead < 0 or not it.get("at"):
        return None
    start = datetime.datetime.strptime(it["date"] + " " + it["at"], "%Y-%m-%d %H:%M")
    left = math.ceil((start - datetime.datetime.fromtimestamp(now)).total_seconds() / 60)
    return left if -30 < left <= lead else None


def clean(raw):
    """檔案裡、畫面送來的一個項目 → 整理好的 dict；看不懂的回 None。畫面那邊（core.js 的 clean）會再整理一次。"""
    if not isinstance(raw, dict):
        return None
    iid, t, u = raw.get("id"), raw.get("t"), raw.get("u")
    if not (isinstance(iid, str) and _ID.match(iid)) or t not in TYPES or not _num(u):
        return None
    out = {"id": iid, "t": t, "u": int(u), "by": _s(raw.get("by"), MAX_BY), "c": int(raw["c"]) if _num(raw.get("c")) else int(u)}
    if isinstance(raw.get("b"), str) and len(raw["b"]) <= 60 and _VER.match(raw["b"]):
        out["b"] = raw["b"]                                # 從哪一版改來的（時間|誰）：看得出兩台是不是同時改
    if raw.get("x"):
        out["x"] = 1
        return out
    if isinstance(raw.get("of"), str) and _ID.match(raw["of"]) and raw["of"] != iid:
        out["of"] = raw["of"]                              # 這是「同時改的另一版」：原來那一項的 id
    tags = [x[:30] for x in raw.get("tags") or [] if isinstance(x, str)][:MAX_TAGS] if isinstance(raw.get("tags"), list) else []
    if t == "todo":
        text = _s(raw.get("text"), MAX_TODO).strip()
        if not text:
            return None
        date = _ymd(raw.get("date"))
        done = bool(raw.get("done"))
        out.update(text=text, date=date, done=done, doneOn=(_ymd(raw.get("doneOn")) or date) if done else "",
                   rep=raw.get("rep") if date and raw.get("rep") in REPS else "", tags=tags)
        if out["rep"] == "week":
            _weekly(out, raw)
        if isinstance(raw.get("src"), str) and _ID.match(raw["src"]):
            out["src"] = raw["src"]
        if date and isinstance(raw.get("at"), str) and _HM.match(raw["at"]):
            out["at"] = raw["at"]
        if date and _ymd(raw.get("top")):
            out["top"] = _ymd(raw["top"])                  # 釘在哪一天的最上面
        if date and type(raw.get("cd")) is int and raw["cd"] == 1:
            out["cd"] = 1                                  # 在「今天」倒數還有幾天（v0.50.0）：沒排日期就沒得倒數
        fix = _fix(raw.get("fix")) if out["rep"] == "month" else None
        if fix:
            out["fix"] = fix
    elif t == "note":
        text = _s(raw.get("text"), MAX_TEXT).strip()
        date = _ymd(raw.get("date"))
        hm = raw.get("time")
        pics = _pics(raw.get("pics"))
        files = _files(raw.get("files"), raw.get("id"))
        if not (text or pics or files) or not date or not (isinstance(hm, str) and _HM.match(hm)):
            return None
        out.update(text=text, date=date, time=hm, kind=raw.get("kind") if raw.get("kind") in KINDS else "log", tags=tags)
        if files:
            out["files"] = files
        if pics:
            out["pics"] = pics
            caps = _caps(raw.get("caps"), pics)
            if caps:
                out["caps"] = caps
    elif t == "event":                                     # 行程：一行字、哪一天、幾點（可以沒有）。和 Tallomi 互相顯示的只有這種（tallomi.py）
        text = re.sub(r"\s+", " ", _s(raw.get("text"), MAX_TODO)).strip()[:MAX_TITLE].strip()
        date = _ymd(raw.get("date"))
        if not text or not date:
            return None
        out.update(text=text, date=date, tags=[])
        if isinstance(raw.get("at"), str) and _HM.match(raw["at"]):
            out["at"] = raw["at"]
            if isinstance(raw.get("end"), str) and _HM.match(raw["end"]) and raw["end"] > raw["at"]:
                out["end"] = raw["end"]                    # 到幾點（v0.46.0）：同一天、比開始晚才算
            if type(raw.get("rem")) is int and raw["rem"] in LEADS and raw["rem"] != LEAD:
                out["rem"] = raw["rem"]                    # 提早幾分鐘提醒：10 是預設，不用記；-1＝不提醒
        if type(raw.get("cd")) is int and raw["cd"] == 1:
            out["cd"] = 1                                  # 在「今天」倒數還有幾天（v0.49.0）
        if isinstance(raw.get("rep"), str) and raw["rep"] in REPS:      # 會重複的：date 是第一次，哪幾天有由 event_on 算
            out["rep"] = raw["rep"]
            if out["rep"] == "week":
                _weekly(out, raw)
            till = _ymd(raw.get("till"))
            if till and till >= date:
                out["till"] = till
            skip = sorted({d for d in raw["skip"] if _ymd(d) and d >= date and d <= out.get("till", "9999")})[-MAX_SKIP:] if isinstance(raw.get("skip"), list) else []
            if skip:
                out["skip"] = skip
    else:
        title = _s(raw.get("title"), MAX_TITLE).strip()
        text = _s(raw.get("text"), MAX_TEXT)
        pics = _pics(raw.get("pics"))
        files = _files(raw.get("files"), raw.get("id"))
        if not title and not text.strip() and not pics and not files:
            return None
        out.update(title=title, text=text, pin=bool(raw.get("pin")), tags=tags)
        if files:
            out["files"] = files
        if pics:
            out["pics"] = pics
            caps = _caps(raw.get("caps"), pics)
            if caps:
                out["caps"] = caps
        if raw.get("tpl"):
            out["tpl"] = True
    return out


def newer(a, b) -> bool:
    """a 該不該取代 b（b 可以是 None）。和 core.js 的 newer 一樣。"""
    if b is None:
        return True
    if a["u"] != b["u"]:
        return a["u"] > b["u"]
    return str(a.get("by", "")) > str(b.get("by", ""))


def fuller(a, b) -> bool:
    """同一版、可是欄位比較多：另一份是舊版程式寫的，看不懂的欄位被拿掉了 → 留完整的那一份。和 core.js 的 fuller 一樣。"""
    return a["u"] == b["u"] and a.get("by") == b.get("by") and len(a) + len(a.get("files", ())) > len(b) + len(b.get("files", ()))


def merge(target: dict, incoming, now_ms=None, pulled=None) -> list:
    """併進 target（id → 項目）。回傳真的換上去的。時鐘快了一天以上的拉回現在（和 core.js 一樣）；
    pulled 給一個 list 的話，被拉回來的項目會放進去（呼叫的人把它們存起來，下次就不用再拉一次）。"""
    limit = (now_ms if now_ms is not None else int(time.time() * 1000)) + DAY_MS
    applied = []
    for raw in incoming or []:
        it = clean(raw)
        if it is None:
            continue
        late = it["u"] > limit
        if late:
            it["u"] = limit - DAY_MS
        if newer(it, target.get(it["id"])) or fuller(it, target[it["id"]]):
            target[it["id"]] = it
            applied.append(it)
            if late and pulled is not None:
                pulled.append(it)
    return applied


def read_lines(path) -> list:
    """一個紀錄檔 → [dict…]（第一行的檔頭、壞掉的行略過）。讀不到回空的。"""
    out = []
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    data = json.loads(line)
                except ValueError:
                    continue
                if isinstance(data, dict) and "id" in data:
                    out.append(data)
    except OSError:
        pass
    return out


def write_once(path, data: bytes, replace=False):
    """先寫暫存檔再換名：不會留下寫到一半的檔。已經有的就不動（replace=True 才換掉）。"""
    if os.path.exists(path) and not replace:
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, path)


def _sig(path):
    try:
        st = os.stat(path)
        return (st.st_mtime_ns, st.st_size)
    except OSError:
        return None


class Store:
    def __init__(self, folder, device, clock=time.time):
        self.folder = str(folder)
        self.device = str(device)
        self.clock = clock
        self.map = {}
        self.revs = {}
        self.rev = 0
        self.epoch = ""                      # 這一次讀進來的代號：換了（重開、換資料夾）手機就知道 rev 要重新算
        self._seen = {}
        self._from = {}                      # 每一版是從哪一版改來的：id → {記號: 上一版的記號}
        self._heads = {}                     # 每個檔（每台裝置）裡，每一項最後的樣子：路徑 → {id: 項目}
        self._own_lines = 0
        self._lock = threading.RLock()

    # ------------------------------------------------------------ 檔案
    @property
    def own_path(self) -> str:
        return os.path.join(self.folder, f"{PREFIX}{self.device}{SUFFIX}")

    def files(self) -> list:
        return sorted(glob.glob(os.path.join(glob.escape(self.folder), PREFIX + "*" + SUFFIX)))

    def _now_ms(self) -> int:
        return int(self.clock() * 1000)

    def _take(self, items, pulled=None) -> list:
        applied = merge(self.map, items, self._now_ms(), pulled)
        if applied:
            self.rev += 1
            for it in applied:
                self.revs[it["id"]] = self.rev
        return applied

    def load(self):
        with self._lock:
            os.makedirs(self.folder, exist_ok=True)
            self.map, self.revs, self.rev, self._seen = {}, {}, 0, {}
            self.epoch = secrets.token_hex(6)
            self._from, self._heads = {}, {}
            own, pulled = [], []
            for path in self.files():
                rows = read_lines(path)
                if path == self.own_path:
                    own = rows
                self._take(rows, pulled)
                self._learn(path, rows)
                self._seen[path] = _sig(path)
            self._own_lines = len(own)
            self._fix_pulled(pulled)
            self._compact_if_long(own)
            self._keep_both()
        return self

    # ------------------------------------------------------------ 兩台電腦同時改了同一項
    def _learn(self, path, rows) -> set:
        """記下這個檔裡每一版的來歷和最後那一版。回傳最後那一版變了的 id。"""
        heads, moved = self._heads.setdefault(path, {}), set()
        for raw in rows:
            it = clean(raw)
            if it is None:
                continue
            if it.get("b"):
                self._from.setdefault(it["id"], {})[ver(it)] = it["b"]
            if newer(it, heads.get(it["id"])):
                heads[it["id"]] = it
                moved.add(it["id"])
        return moved

    def _before(self, it) -> list:
        """這一版之前的每一版（照紀錄檔裡看得到的往回找）。"""
        links, out, at = self._from.get(it["id"], {}), [], it.get("b")
        while at and at not in out:
            out.append(at)
            at = links.get(at)
        return out

    def _keep_both(self, only=None) -> list:
        """每台裝置的檔裡最後那一版，如果和現在留下的是「從同一版分開改的」、字又不一樣 → 做成副本。回傳新做的。
        看不出來是不是同時改的（舊版寫的、紀錄整理過）就不做：寧可少一份副本，也不要一直冒出來。"""
        made = []
        for heads in list(self._heads.values()):
            for iid in (only if only is not None else list(heads)):
                if _VAULT.match(iid):
                    continue                                   # 上鎖的那幾筆不做「同時改的另一版」：副本換了 id 就解不開，還會變成一頁看得到的亂碼；留比較新的那一版
                lost, kept = heads.get(iid), self.map.get(iid)
                if lost is None or kept is None or ver(lost) == ver(kept) or not words(lost) or words(lost) == words(kept):
                    continue
                if spare_id(lost) in self.map:                 # 做過了（或使用者已經把副本刪掉）
                    continue
                before, after = self._before(lost), self._before(kept)
                if ver(lost) in after or ver(kept) in before or not (set(before) & set(after) or made_apart(lost, kept)):
                    continue
                made += self.put(tick_merge(lost, kept, self._now_ms(), self.device) or [spare(lost, self._now_ms(), self.device)])
        return made

    def _fix_pulled(self, pulled):
        """時間被拉回現在的項目（某台電腦的時鐘快太多）：把拉回後的版本寫進自己的檔，之後每次讀到的都一樣。"""
        still = [it for it in pulled if self.map.get(it["id"]) is it]
        if still:
            self._append(still)

    def refresh(self) -> list:
        """有沒有哪個檔變了（別台電腦同步進來的、或有人放了檔）；回傳因此變了的項目。"""
        with self._lock:
            changed, moved = [], set()                         # moved：別台改過的，就算這台的比較新也要看是不是同時改
            for path in self.files():
                sig = _sig(path)
                if sig != self._seen.get(path):
                    self._seen[path] = sig
                    pulled = []
                    rows = read_lines(path)
                    changed += self._take(rows, pulled)
                    moved |= self._learn(path, rows)
                    self._fix_pulled(pulled)
            if moved:
                changed += self._keep_both(moved)
            return changed

    def _append(self, items):
        os.makedirs(self.folder, exist_ok=True)
        path = self.own_path
        new = not os.path.exists(path)
        need_newline = False
        if not new:
            try:
                with open(path, "rb") as f:
                    f.seek(0, os.SEEK_END)
                    if f.tell():
                        f.seek(-1, os.SEEK_END)
                        need_newline = f.read(1) != b"\n"            # 上次寫到一半斷掉：先補換行，新的才不會黏在壞掉的那行後面
            except OSError:
                pass
        with open(path, "a", encoding="utf-8", newline="\n") as f:
            if new:
                f.write(json.dumps({"daybook": FORMAT, "device": self.device}, ensure_ascii=False) + "\n")
            elif need_newline:
                f.write("\n")
            for it in items:
                f.write(json.dumps(it, ensure_ascii=False, separators=(",", ":")) + "\n")
            f.flush()
            try:
                os.fsync(f.fileno())
            except OSError:
                pass
        self._learn(path, items)
        self._own_lines += len(items)
        self._seen[path] = _sig(path)

    def put(self, items) -> list:
        with self._lock:
            applied = self._take(items)
            if applied:
                self._append(applied)
            return applied

    def _compact_if_long(self, rows):
        """自己的檔裡同一個項目改了很多次就整理一下：每個項目只留最後一版；已經被別的檔裡更新的版本蓋過的不留。
        rows = 剛讀到的自己那個檔。打開時、留在背景時一天一次，而且行數真的多很多才做（平常只往後加，最安全）。"""
        latest = {}
        for raw in rows:
            it = clean(raw)
            if it is not None and newer(it, latest.get(it["id"])):
                latest[it["id"]] = it
        keep = [self.map[i] for i, it in latest.items() if i in self.map and not newer(self.map[i], it)]   # 比它新的在別的檔裡，不用留
        if len(rows) <= 2 * len(keep) + 200:
            return
        path, tmp = self.own_path, self.own_path + ".tmp"
        with open(tmp, "w", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps({"daybook": FORMAT, "device": self.device}, ensure_ascii=False) + "\n")
            for it in sorted(keep, key=lambda x: (x["u"], x["id"])):
                f.write(json.dumps(it, ensure_ascii=False, separators=(",", ":")) + "\n")
            f.flush()
            try:
                os.fsync(f.fileno())
            except OSError:
                pass
        os.replace(tmp, path)
        self._own_lines = len(keep)
        self._seen[path] = _sig(path)

    def tidy(self) -> bool:
        """電腦版會留在背景好幾天不關：每天看一次自己的檔要不要整理（以前只有打開時才整理）。回傳有沒有整理。"""
        with self._lock:
            before = self._own_lines
            if before > 2 * len(self._heads.get(self.own_path, {})) + 200:
                self.refresh()
                self._compact_if_long(read_lines(self.own_path))
            return self._own_lines != before

    # ------------------------------------------------------------ 給畫面
    def all(self) -> list:
        with self._lock:
            return list(self.map.values())

    def since(self, rev) -> list:
        with self._lock:
            return [self.map[i] for i, r in self.revs.items() if r > rev]

    def relocate(self, new_folder) -> "Store":
        """換資料夾：新的資料夾裡本來有的（別台的檔）照讀，這台目前看到的全部寫進去。舊資料夾不動。"""
        with self._lock:
            target = Store(new_folder, self.device, self.clock).load()
            target.put(self.all())
            for src in glob.glob(os.path.join(glob.escape(self.folder), PHOTOS, "*.jpg")):
                dst = os.path.join(target.folder, PHOTOS, os.path.basename(src))
                if not os.path.exists(dst):
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                    shutil.copyfile(src, dst)
            files.copy_all(self.folder, target.folder)
            return target

    def files_used(self) -> dict:
        """還有日誌、記事在用的檔案：id → {id, n, s}。"""
        with self._lock:
            return {f["id"]: f for it in self.map.values() if not it.get("x") for f in it.get("files") or []}

    # ------------------------------------------------------------ 照片
    def photos(self, now=None) -> dict:
        """照片佔多少、哪些沒有人用。剛存一天內的不算沒人用（日誌可能還在同步過來的路上）。"""
        now = self.clock() if now is None else now
        with self._lock:
            used = {p for it in self.map.values() if not it.get("x") for p in it.get("pics") or []}
        full, size, loose = {}, 0, []
        try:
            entries = list(os.scandir(os.path.join(self.folder, PHOTOS)))
        except OSError:
            entries = []
        for e in entries:
            m = re.match(r"^([a-z0-9]{8,32})(-s)?\.jpg$", e.name)
            if not m:
                continue
            try:
                st = e.stat()
            except OSError:
                continue
            size += st.st_size
            one = full.setdefault(m.group(1), [0, 0.0])
            one[0] += st.st_size
            one[1] = max(one[1], st.st_mtime)
        for pid, (n, t) in full.items():
            if pid not in used and now - t > 86400:
                loose.append({"id": pid, "bytes": n, "day": time.strftime("%Y-%m-%d", time.localtime(t))})
        loose.sort(key=lambda x: (x["day"], x["id"]), reverse=True)
        return {"count": len(full), "bytes": size, "loose": loose}

    def drop_photos(self, ids) -> int:
        """刪掉沒有人用的照片（使用者按了才會叫）。先重讀一次別台的檔，有人在用的、剛存的一律不刪。回傳刪了幾張。"""
        self.refresh()
        ok = {x["id"] for x in self.photos()["loose"]}
        n = 0
        for pid in ids if isinstance(ids, list) else []:
            if isinstance(pid, str) and pid in ok:
                for small in (True, False):
                    try:
                        os.remove(self.pic_path(pid, small))
                    except FileNotFoundError:
                        pass
                ok.discard(pid)
                n += 1
        return n

    def pic_path(self, pid, small=False) -> str:
        """照片的路徑；代號不對 → ""（不會跑出 photos 資料夾）。"""
        if not (isinstance(pid, str) and _ID.match(pid)):
            return ""
        return os.path.join(self.folder, PHOTOS, pid + ("-s" if small else "") + ".jpg")

    def put_pic(self, pid, full: bytes, thumb: bytes) -> bool:
        """存一張（已經有的不動）。不是 JPEG、太大、代號不對 → False。"""
        for small, data in ((False, full), (True, thumb)):
            path = self.pic_path(pid, small)
            if not path or not data.startswith(b"\xff\xd8\xff") or len(data) > MAX_PIC_BYTES:
                return False
        os.makedirs(os.path.join(self.folder, PHOTOS), exist_ok=True)
        for small, data in ((True, thumb), (False, full)):
            write_once(self.pic_path(pid, small), data)
        return True

    def due(self, today, hm) -> list:
        """今天到這個時間為止該提醒、還沒做的待辦（早的在前）。"""
        with self._lock:
            out = [it for it in self.map.values() if not it.get("x") and it["t"] == "todo" and not it.get("done")
                   and it.get("date") == today and it.get("at") and it["at"] <= hm]
        return sorted(out, key=lambda it: (it["at"], it["c"]))

    def coming(self, now) -> list:
        """現在該提醒的行程 [(還有幾分鐘, 行程)]（早的在前；會重複的，date 換成是哪一次）。now：time.time()。半夜的行程，提醒可能落在前一天，所以昨天、今天、明天都看。"""
        with self._lock:
            events = [it for it in self.map.values() if not it.get("x") and it["t"] == "event" and it.get("at")]
        today = datetime.date.fromtimestamp(now)
        days = [(today + datetime.timedelta(days=n)).isoformat() for n in (-1, 0, 1)]
        out = [(event_due(dict(it, date=d), now), dict(it, date=d)) for it in events for d in days if event_on(it, d)]
        return sorted((x for x in out if x[0] is not None), key=lambda x: (x[1]["date"], x[1]["at"], x[1]["c"]))

    def notes(self, first="", last="", tag="") -> list:
        """這段日期（含頭尾）的日誌，照時間排；tag：只要內容有 #tag 的（不分大小寫）。"""
        want = re.compile("#" + re.escape(tag) + r"(?![^\s#，。、,.;；：:!?！？()（）\[\]{}<>\"'「」『』\\/])", re.I) if tag else None
        with self._lock:
            out = [it for it in self.map.values() if not it.get("x") and it["t"] == "note" and (not first or it["date"] >= first)
                   and (not last or it["date"] <= last) and (not want or want.search(it.get("text", "")))]
        return sorted(out, key=lambda it: (it["date"], it["time"], it["c"]))

    def stats(self, today) -> dict:
        out = {"today": 0, "late": 0, "done": 0, "someday": 0}
        with self._lock:
            for it in self.map.values():
                if it.get("x") or it["t"] != "todo":
                    continue
                if it.get("done"):
                    out["done"] += it.get("doneOn") == today
                elif not it.get("date"):
                    out["someday"] += 1
                elif it["date"] < today and not (it.get("fix") or {}).get("auto"):          # 自動扣款的：打開時會自己排下個月，不算逾期
                    out["late"] += 1
                elif it["date"] == today:
                    out["today"] += 1
        return out


def backup(store: Store, folder, keep=7, today=None) -> str:
    """每天第一次：把這台自己的紀錄檔抄一份到 folder（程式自己的資料夾，不在同步資料夾裡）。回傳抄到哪（沒抄 → ""）。"""
    src = store.own_path
    if not os.path.isfile(src):
        return ""
    day = today or time.strftime("%Y%m%d")
    os.makedirs(folder, exist_ok=True)
    dst = os.path.join(folder, f"{PREFIX}{store.device}-{day}{SUFFIX}")
    if os.path.exists(dst):
        return ""
    shutil.copyfile(src, dst)
    old = sorted(glob.glob(os.path.join(glob.escape(str(folder)), f"{PREFIX}{store.device}-*{SUFFIX}")))
    for p in old[:-keep]:
        try:
            os.remove(p)
        except OSError:
            pass
    return dst
