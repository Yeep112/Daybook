"""和使用者自己的記帳軟體 Tallomi 互相顯示「行程」（v0.36.0；使用者 2026-12-26 13:12、13:14 兩次同意，範圍就是下面這些，多一樣都要再問）。
v0.48.0 多給兩樣（使用者 2026-12-27 11:52、12:23 兩次同意）：會重複的行程，今天起 400 天內的每一次；行程到幾點。

  過去、過來的只有   行程的名稱、日期、時間（幾點到幾點）。金額只在 Tallomi 打、只在 Tallomi 看；Daybook 的日誌、待辦、記事本、照片都不會過去
  只有誰有           Tallomi 是擁有者自己的那一份、而且他在 Tallomi 的「設定 → 同步 → Daybook」打開了（預設關）。別人的電腦沒有那個檔，這裡就什麼都不做、不顯示
  怎麼過去           兩邊各自在這台電腦寫一個小檔、讀對方的那個；不連網路。哪一邊打的就在哪一邊改，另一邊只能看
  不會進到           Daybook 的資料檔、備份、匯出、Yeep Hub 卡片、簡報（Tallomi 來的行程只給畫面看，和使用者配對過的手機）

    <Yeep>/share/tallomi-events.json   Tallomi 寫的（這裡只讀）：有這個檔 = 他打開了
    <Yeep>/share/daybook-events.json   這裡寫的：只有「行程」那一種項目
    <Yeep>/share/to-daybook.json       Tallomi 請 Daybook 打開哪一天（看一次就刪）
    <Yeep>/share/to-tallomi.json       請 Tallomi 打開哪一天，或帶一個名字去「記一筆」（沒有金額）

位置：Windows %LOCALAPPDATA%\\Yeep\\share；環境變數 YEEP_SHARE_DIR 改位置；有 YEEPHUB_STATUS_DIR（測試）→ 放在它裡面的 _share（測試不會碰到真的）。
讀寫壞了都吞掉：這個壞了不能讓 Daybook 打不開。依賴：只有標準函式庫；Python 3.9 可以跑。
"""
from __future__ import annotations

import json
import os
import re
import sys
import threading
import time

from .store import event_dates

FORMAT = 1
THEIRS, OURS, ASKED, ASK = "tallomi-events.json", "daybook-events.json", "to-daybook.json", "to-tallomi.json"
BACK, AHEAD = 30, 400                      # 今天前後幾天的才給
MAX_ITEMS, MAX_BYTES, MAX_NAME = 3000, 2000000, 120
PHONE_PORT = 8444                          # 手機開 Daybook 用的埠（tailnet.py）：Tallomi 在手機上「看這天的日誌」用
FRESH = 600000                             # 十分鐘以前的「請打開」不算
_ID = re.compile(r"^[A-Za-z0-9@:_-]{1,60}$")
_YMD = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_HM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
_lock = threading.Lock()
_wrote = {"sig": ""}
_held = {"sig": "", "data": None}


def folder() -> str:
    if os.environ.get("YEEP_SHARE_DIR"):
        return os.environ["YEEP_SHARE_DIR"]
    if os.environ.get("YEEPHUB_STATUS_DIR"):
        return os.path.join(os.environ["YEEPHUB_STATUS_DIR"], "_share")
    if os.name == "nt":
        return os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "Yeep", "share")
    if sys.platform == "darwin":
        return os.path.join(os.path.expanduser("~"), "Library", "Application Support", "Yeep", "share")
    return os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.join(os.path.expanduser("~"), ".local", "share"), "Yeep", "share")


def _path(name) -> str:
    return os.path.join(folder(), name)


def _name(v) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[\x00-\x1f\x7f]", " ", v if isinstance(v, str) else "")).strip()[:MAX_NAME].strip()


def _day(v) -> str:
    if not (isinstance(v, str) and _YMD.match(v)):
        return ""
    try:
        time.strptime(v, "%Y-%m-%d")
    except ValueError:
        return ""
    return v


def _hm(v) -> str:
    return v if isinstance(v, str) and _HM.match(v) else ""


def _put(name, data):
    os.makedirs(folder(), exist_ok=True)
    tmp = _path(name) + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(tmp, _path(name))


def _drop(name):
    try:
        os.remove(_path(name))
    except OSError:
        pass


def _clean(raw) -> list:
    """Tallomi 的檔，每一格再檢查一次（誰都可能寫壞它）。"""
    out, seen = [], set()
    for x in raw if isinstance(raw, list) else []:
        if not isinstance(x, dict) or len(out) >= MAX_ITEMS:
            continue
        i, d, n = x.get("id"), _day(x.get("date")), _name(x.get("name"))
        if not (isinstance(i, str) and _ID.match(i)) or i in seen or not d or not n:
            continue
        seen.add(i)
        to = _day(x.get("to"))
        out.append({"id": i, "name": n, "date": d, "to": to if to > d else "", "time": _hm(x.get("time")), "end": _hm(x.get("end"))})
    return sorted(out, key=lambda x: (x["date"], x["time"], x["id"]))


def read():
    """Tallomi 留的：{"sig", "at", "phone"（手機開 Tallomi 用的埠，0 = 沒有）, "items"}。沒有打開、檔案不對 → None。檔案沒變就不重讀。"""
    try:
        st = os.stat(_path(THEIRS))
        sig = f"{st.st_mtime_ns:x}-{st.st_size:x}"
        with _lock:
            if _held["sig"] == sig + folder():
                return _held["data"]
        if st.st_size > MAX_BYTES:
            return None
        with open(_path(THEIRS), encoding="utf-8") as f:
            d = json.load(f)
    except (OSError, ValueError):
        return None
    if not isinstance(d, dict) or d.get("app") != "tallomi" or d.get("yeepshare") != FORMAT:
        return None
    port, at = d.get("phone"), d.get("at")
    out = {"sig": sig, "at": at if isinstance(at, int) else 0, "phone": port if isinstance(port, int) and not isinstance(port, bool) and 0 < port < 65536 else 0, "items": _clean(d.get("items"))}
    with _lock:
        _held.update(sig=sig + folder(), data=out)
    return out


def linked() -> bool:
    return read() is not None


def ours(store, now=None) -> list:
    """給 Tallomi 的：只有「行程」那一種，一格一格寫出來（以後項目多了別的欄位，也不會自己跟過去）。
    會重複的（v0.48.0）：今天起的每一次各一列，代號是「哪一個@哪一天」；以前的那幾次、怎麼重複（每週、每兩週、到哪天為止、不去的那幾天）不給。"""
    now = time.time() if now is None else now
    lo, today, hi = (time.strftime("%Y-%m-%d", time.localtime(now + d * 86400)) for d in (-BACK, 0, AHEAD))
    out = []
    for it in list(store.map.values()):
        if it["t"] != "event" or it.get("x"):
            continue
        name, at, end = _name(it["text"]), _hm(it.get("at")), _hm(it.get("end"))
        for date in event_dates(it, today, hi) if it.get("rep") else [it["date"]] if lo <= it["date"] <= hi else []:
            out.append({"id": it["id"] + "@" + date if it.get("rep") else it["id"], "name": name, "date": date, "to": "", "time": at, "end": end if at else ""})
    return sorted(out, key=lambda x: (x["date"], x["time"], x["id"]))[:MAX_ITEMS]


def write(store, phone=False, now=None) -> bool:
    """寫我們的檔：Tallomi 那邊打開了、而且有變才寫；沒有打開（或關掉了）→ 不寫，留下來的也刪掉。"""
    try:
        if not linked():
            if os.path.exists(_path(OURS)):
                _drop(OURS)
            _wrote["sig"] = ""
            return False
        items = ours(store, now)
        sig = json.dumps([folder(), items, bool(phone)], ensure_ascii=False)
        if sig == _wrote["sig"] and os.path.isfile(_path(OURS)):
            return False
        _put(OURS, {"yeepshare": FORMAT, "app": "daybook", "at": int(time.time() * 1000), "phone": PHONE_PORT if phone else 0, "items": items})
        _wrote["sig"] = sig
        return True
    except Exception:  # noqa: BLE001 — 給另一個軟體看的，壞了不能影響 Daybook
        return False


def take() -> dict:
    """Tallomi 請我們打開哪一天：{"date"} 或 {}。看一次就刪，太久以前的不算。"""
    try:
        if not os.path.isfile(_path(ASKED)):
            return {}
        d = {}
        if os.path.getsize(_path(ASKED)) < 4000:
            with open(_path(ASKED), encoding="utf-8") as f:
                d = json.load(f)
    except (OSError, ValueError):
        d = {}
    _drop(ASKED)
    if not linked() or not isinstance(d, dict) or not isinstance(d.get("at"), int) or abs(time.time() * 1000 - d["at"]) > FRESH:
        return {}
    return {"date": _day(d.get("date"))} if _day(d.get("date")) else {}


def shortcut(env=None) -> str:
    """Tallomi 自己的捷徑（桌面、開始功能表）。沒有 → ""。"""
    env = os.environ if env is None else env
    if "DAYBOOK_TALLOMI_LNK" in env:                       # 測試用的替身（空的 = 沒有）：測試不能去開使用者真的 Tallomi
        return env["DAYBOOK_TALLOMI_LNK"]
    places = [os.path.join(env.get("USERPROFILE") or os.path.expanduser("~"), "Desktop")]
    if env.get("APPDATA"):
        places.append(os.path.join(env["APPDATA"], "Microsoft", "Windows", "Start Menu", "Programs"))
    return next((p for p in (os.path.join(x, "Tallomi.lnk") for x in places) if os.path.isfile(p)), "")


def ask(date="", name="", start=None) -> str:
    """請 Tallomi 打開哪一天，或帶名字去「記一筆」。"open"：Tallomi 會跳出來；"left"：它打開或回到前面時就會到；""：沒有連著、內容不對。"""
    want = {"date": _day(date)} if _day(date) else {"name": _name(name)} if _name(name) else {}
    if not want or not linked():
        return ""
    try:
        _put(ASK, dict(want, at=int(time.time() * 1000)))
    except OSError:
        return ""
    lnk, start = shortcut(), start or getattr(os, "startfile", None)
    if not lnk or not start:
        return "left"
    try:
        start(lnk)
        return "open"
    except OSError:
        return "left"
