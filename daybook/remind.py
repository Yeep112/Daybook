"""待辦的提醒：到了時間、還沒做 → 說一次。說過的記在 reminded.json（程式重開不會再說一次）；只看今天的。"""
from __future__ import annotations

import os
import time

from . import paths


class Reminder:
    def __init__(self, path=None):
        self.path = path or os.path.join(paths.home(), "reminded.json")
        got = paths.read_json(self.path, {})
        self.told = got if isinstance(got, dict) else {}

    def check(self, store, now) -> list:
        """現在該說的那幾行（通常是空的）。改了時間會再說一次。"""
        t = time.localtime(now)
        today, hm = time.strftime("%Y-%m-%d", t), time.strftime("%H:%M", t)
        new = [it for it in store.due(today, hm) if self.told.get(it["id"]) != f"{today} {it['at']}"]
        if not new:
            return []
        self.told = {k: v for k, v in self.told.items() if isinstance(v, str) and v.startswith(today)}
        for it in new:
            self.told[it["id"]] = f"{today} {it['at']}"
        try:
            paths.write_json(self.path, self.told)
        except OSError:
            pass
        if len(new) > 3:                                      # 電腦剛打開、一次好幾項：併成一則
            return [f"有 {len(new)} 項待辦到時間了：" + "、".join(it["text"].split("\n")[0][:20] for it in new)]
        return [f"{it['at']}　{it['text']}" for it in new]
