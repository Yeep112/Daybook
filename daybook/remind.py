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
        self.rang = {}                                        # 步驟倒數：說過的（只在記憶體）
        got = paths.read_json(self.path, {})
        self.told = got if isinstance(got, dict) else {}

    def counts(self, ui, now) -> list:
        """步驟倒數到了的（v0.46.0）：視窗縮小、關掉時由右下角說。ui：畫面存的偏好，count0～count2 ＝「哪一頁|幾秒|什麼時候到（毫秒）|第幾步|那一步」；停掉就是空的。"""
        out = []
        for k in ("count0", "count1", "count2"):
            p = str(ui.get(k) or "").split("|")
            if len(p) == 5 and p[2].isdigit() and self.rang.get(k) != p[2] and 0 <= now - int(p[2]) / 1000 < 1800:
                self.rang[k] = p[2]
                late = int(now - int(p[2]) / 1000) // 60          # 電腦睡著、剛重開：說過了多久
                out.append("時間到" + (f"（{late} 分鐘前）" if late else "") + "：" + (p[4] or "倒數"))
        return out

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
