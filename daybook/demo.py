"""示範用的假資料：全部是編的，不是任何人的內容。給截圖用（Yeep Hub 卡片和網站上那張圖、說明文件）。

    python -m daybook --demo-data 資料夾      寫成 資料夾/daybook-demo.jsonl（日期跟著今天；之後照平常打開就看得到）

只肯寫進「還沒有 Daybook 資料」的資料夾：不會把假資料混進真的日誌裡。只用標準函式庫。
"""
from __future__ import annotations

import datetime
import glob
import json
import os
import time

from .store import FORMAT, PREFIX, SUFFIX, clean

DEVICE = "demo"


def _day(today, delta):
    return (today + datetime.timedelta(days=delta)).isoformat()


def items(today=None, now_ms=None) -> list:
    """today：datetime.date（預設今天）。回傳整理好的項目（和畫面存的格式一樣）。"""
    today = today or datetime.date.today()
    now = int(now_ms if now_ms is not None else time.time() * 1000)
    t, seq = _day(today, 0), [0]

    def base(kind):
        seq[0] += 1
        u = now - (200 - seq[0]) * 60000                      # 每項差一分鐘，照這裡的順序排
        return {"id": f"demo{seq[0]:08d}", "t": kind, "u": u, "c": u, "by": DEVICE}

    def todo(text, date, done=False, rep="", done_on=""):
        return dict(base("todo"), text=text, date=date, done=done, doneOn=(done_on or date or t) if done else "", rep=rep)

    def note(text, hm, kind="log", date=None):
        return dict(base("note"), text=text, date=date or t, time=hm, kind=kind)

    def page(title, text, pin=False):
        return dict(base("page"), title=title, text=text, pin=pin)

    raw = [
        todo("寄出組會的投影片", _day(today, -1)),
        todo("量 #A012 的降溫曲線", t),
        todo("訂手套和無塵紙", t),
        todo("整理上週的數據", t, done=True),
        todo("預約下週的儀器時段", t, done=True),
        todo("換液氮", _day(today, 1), rep="week"),
        todo("讀完那篇 review", _day(today, 4)),
        todo("整理樣品盒", ""),
        note("降溫到 4 K 花了兩個半小時，比上次快。", "09:10", "exp"),
        note("#A012 的接點看起來乾淨，四點量測的雜訊小很多。", "11:40", "exp"),
        note("下次可以先量小電流，確認沒問題再往上加。", "15:20", "idea"),
        note("組會：下週輪到報進度，先把圖整理成同一種格式。", "16:00", "meet", _day(today, -1)),
        note("讀了一篇講量測接地的文章，值得照著檢查一次線路。", "20:30", "lit", _day(today, -2)),
        page("儀器注意事項", "換樣品前先升到室溫。\n關機前確認液位。\n#注意事項", pin=True),
        page("採買清單", "手套（M）\n無塵紙\n鑷子"),
    ]
    out = []
    for it in raw:
        ok = clean(it)
        if ok is not None:
            ok.pop("tags", None)                              # 標籤由畫面從文字算
            out.append(ok)
    return out


def write(folder, today=None, now_ms=None) -> str:
    """寫 folder/daybook-demo.jsonl，回傳路徑。資料夾裡已經有別的 Daybook 資料 → ValueError（不混進真的資料）。"""
    folder = str(folder)
    path = os.path.join(folder, f"{PREFIX}{DEVICE}{SUFFIX}")
    others = [p for p in glob.glob(os.path.join(glob.escape(folder), PREFIX + "*" + SUFFIX)) if os.path.abspath(p) != os.path.abspath(path)]
    if others:
        raise ValueError("這個資料夾裡已經有 Daybook 的資料，不把假資料放進去。請換一個空的資料夾。")
    os.makedirs(folder, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps({"daybook": FORMAT, "device": DEVICE}, ensure_ascii=False) + "\n")
        for it in items(today, now_ms):
            f.write(json.dumps(it, ensure_ascii=False, separators=(",", ":")) + "\n")
    return path
