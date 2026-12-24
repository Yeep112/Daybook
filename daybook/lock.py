"""防火牆鎖：Daybook 用自己的一份 Python 跑，Windows 防火牆把那一份往外的連線整個擋掉（yeep_core/netlock.py）。

使用者雙擊「設定防火牆.bat」（tools/lock.py）才會設定；沒設定就照舊跑。Daybook 本來就不連網，這是讓「不連網」不用靠它自己守規矩：
之後的更新想偷偷連出去也連不到。規則放在 Windows，一般權限的程式拿不掉。這個檔只看、不改規則、不連網。
"""
from __future__ import annotations

import os
import sys
import time

from . import NAME, paths
from .yeep_core import netlock

APP = NAME
KEEP_S = 60                                                 # 畫面常常問：一分鐘看一次登錄檔就好
_last = [0.0, None]


def usable() -> bool:
    return sys.platform.startswith("win") and os.environ.get("DAYBOOK_LOCK") != "off"


def handover(script, argv) -> bool:
    """有鎖好的那一份 Python 而現在不是用它 → 用它重開，回傳 True（這一個自己結束）。"""
    return usable() and netlock.handover(script, argv, paths.home())


def status() -> str:
    """"on" 鎖著、"off" 沒設定、"broken" 設定過但現在沒有作用、"" 不是 Windows。"""
    if not usable():
        return ""
    if _last[1] is None or time.monotonic() - _last[0] > KEEP_S:
        _last[:] = [time.monotonic(), _look()]
    return _last[1]


def _look() -> str:
    got = netlock.status(paths.home())
    if got == "on" and netlock._norm(sys.executable) != netlock._norm(netlock.exe_path(paths.home())):
        return "broken"                                    # 規則在，但現在這個 Daybook 不是用鎖住的那一份跑
    return got
