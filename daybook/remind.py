"""提醒：待辦到了時間、還沒做 → 說一次；行程照選的提早幾分鐘說一次（v0.45.0）。
說過的記在 reminded.json（程式重開不會再說一次）。全部在這台電腦上，不連網。"""
from __future__ import annotations

import os
import time

from . import paths


def ahead(left) -> str:
    """還有幾分鐘 → 「還有 10 分鐘」「還有 1 小時」「開始了」。"""
    return "開始了" if left <= 0 else "還有 1 小時" if left == 60 else f"還有 {left} 分鐘"


class Reminder:
    def __init__(self, path=None):
        self.path = path or os.path.join(paths.home(), "reminded.json")
        got = paths.read_json(self.path, {})
        self.told = got if isinstance(got, dict) else {}

    def check(self, store, now) -> list:
        """現在該說的那幾行（通常是空的）。改了時間、改了提早多久會再說一次。"""
        t = time.localtime(now)
        today, hm = time.strftime("%Y-%m-%d", t), time.strftime("%H:%M", t)
        new = [(f"{today} {it['at']}", it, f"{it['at']}　{it['text']}") for it in store.due(today, hm)]
        new += [(f"{it['date']} {it['at']} {it.get('rem', '')}", it, f"{it['at']}　{it['text']}（{ahead(left)}）") for left, it in store.coming(now)]
        new = [x for x in new if self.told.get(x[1]["id"]) != x[0]]
        if not new:
            return []
        self.told = {k: v for k, v in self.told.items() if isinstance(v, str) and v[:10] >= today}      # 半夜的行程前一天就說過：過了十二點不能再說一次
        self.told.update((it["id"], mark) for mark, it, _line in new)
        try:
            paths.write_json(self.path, self.told)
        except OSError:
            pass
        if len(new) > 3:                                      # 電腦剛打開、一次好幾項：併成一則
            what = "項待辦" if all(it["t"] == "todo" for _m, it, _l in new) else "項"
            return [f"有 {len(new)} {what}到時間了：" + "、".join(it["text"].split("\n")[0][:20] for _m, it, _l in new)]
        return [line for _m, _it, line in new]
