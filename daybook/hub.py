"""和 Yeep Hub 接起來的三件事（格式見 Yeep112/YeepHub 的 docs/integration.md）。Yeep Hub 沒裝也沒關係：這些只是寫／讀幾個小檔。

  write_status(store)   卡片上的即時數據：今天幾項沒做、逾期幾項（只有數字，不寫待辦的內容：卡片可能在別人看得到的螢幕上）
                        順便寫「開著的是哪一版」（收更新換了檔、視窗還開著舊的時，Yeep Hub 會提醒關掉再打開）
  announce()            打開時說一聲「我認得第幾版的訊息格式」
  take_open()           Yeep Hub（或別的軟體）帶著資料打開 Daybook：只認 date（哪一天）、sample／tag（哪個標籤）、view（哪一頁）
  theme()               Yeep Hub 開了「其他軟體跟著 Yeep Hub 的深色／淺色」時的設定（Daybook 的外觀選「跟著系統」時才跟）

全部包在 try 裡：這些壞了不能讓 Daybook 打不開。
"""
from __future__ import annotations

import json
import os
import re
import time

from . import HUB_ID, __version__
from .yeep_core import hubstatus, yeepmsg

_YMD = re.compile(r"^\d{4}-\d{2}-\d{2}$")
VIEWS = ("todos", "journal", "book")
ACCEPTS = ("date", "sample", "tag", "view")


def status_items(stats: dict, today: str) -> list:
    """stats = Store.stats()；today = "YYYY-MM-DD"。"""
    label = f"{int(today[5:7])}/{int(today[8:10])} 待辦"
    if stats["today"]:
        rows = [(label, f"還有 {stats['today']} 項", "info")]
    elif stats["done"]:
        rows = [(label, f"{stats['done']} 項都做完了", "good")]
    else:
        rows = [(label, "沒有排")]
    if stats["late"]:
        rows.append(("逾期", f"{stats['late']} 項", "warn"))
    if stats["someday"]:
        rows.append(("沒排日期", f"{stats['someday']} 項"))
    return rows


def write_status(store, today=None, running=True):
    try:
        today = today or time.strftime("%Y-%m-%d")
        data = hubstatus.build(status_items(store.stats(today), today))
        if running:
            data["running"] = {"version": __version__, "pid": os.getpid()}
        folder = hubstatus.status_dir()
        os.makedirs(folder, exist_ok=True)
        path = os.path.join(folder, f"{HUB_ID}.json")
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        os.replace(tmp, path)
        return path
    except Exception:  # noqa: BLE001 — 給卡片看的，壞了不能影響 Daybook
        return None


def announce():
    try:
        return yeepmsg.announce(HUB_ID, __version__)
    except Exception:  # noqa: BLE001
        return None


def pick_go(context) -> dict:
    """訊息帶的 context → 畫面要去哪（只留認得的、格式對的）。"""
    ctx = context if isinstance(context, dict) else {}
    date = ctx.get("date")
    if isinstance(date, str) and _YMD.match(date):
        return {"date": date}
    tag = ctx.get("tag") or ctx.get("sample")
    if isinstance(tag, str) and tag.strip():
        return {"tag": tag.strip().lstrip("#")[:30]}
    if ctx.get("view") in VIEWS:
        return {"view": ctx["view"]}
    return {}


def take_open() -> dict:
    """拿走收件匣裡「帶著資料打開」的訊息，回傳最後一個認得的去處（沒有 → {}）。"""
    try:
        go = {}
        for msg in yeepmsg.take(HUB_ID, kinds=("open",)):
            go = pick_go(msg.get("context")) or go
        return go
    except Exception:  # noqa: BLE001
        return {}


FRIENDS = {"magictool": "Magic Tool", "lowtempanalysis": "LowTempAnalysis"}
_SAMPLE = re.compile(r"^[A-Za-z0-9_.-]{1,30}$")


def friends() -> list:
    """這台電腦上打開過、收得到樣品編號的軟體：[{"id", "name"}]。"""
    try:
        seen = yeepmsg.announced()
        return [{"id": i, "name": n} for i, n in FRIENDS.items() if i in seen]
    except Exception:  # noqa: BLE001
        return []


def open_in(app_id, sample) -> bool:
    """請那個軟體打開這個樣品（只傳編號；它打開或切回前面時才會去開）。"""
    if app_id not in FRIENDS or not isinstance(sample, str) or not _SAMPLE.match(sample):
        return False
    try:
        return bool(yeepmsg.send(app_id, "open", HUB_ID, {"sample": sample}))
    except Exception:  # noqa: BLE001
        return False


def theme():
    """"light"／"dark"；Yeep Hub 沒開共用外觀 → None。"""
    try:
        return yeepmsg.read_prefs().get("theme")
    except Exception:  # noqa: BLE001
        return None
