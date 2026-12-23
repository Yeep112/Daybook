"""Daybook：每天的待辦、實驗日誌和記事本。這個資料夾是「電腦版」的程式。

畫面在 docs/（同一份也放在網站上給手機用）；電腦版只是在這台電腦上開一個只有自己連得到的小伺服器
（127.0.0.1），把畫面放進自己的視窗，資料存在這台電腦的資料夾（daybook/store.py）。不連任何別的地方。

版本號只寫在 release.json（和 Yeep Hub、Magic Tool 一樣），這裡讀出來；docs/version.js、docs/sw.js 要一樣（測試會檢查）。
只用 Python 標準函式庫，Python 3.9 以上能跑。
"""
from __future__ import annotations

import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NAME = "Daybook"
HUB_ID = "daybook"                 # Yeep Hub 認這個 id（yeep.json、即時數據、收件匣都用它）
APP_ID = "Yeep112.Daybook"         # Windows 工作列的身分（視窗和捷徑一樣，釘選後才是同一格）：不要改


def _read_version():
    try:
        with open(os.path.join(ROOT, "release.json"), encoding="utf-8") as f:
            return str(json.load(f).get("version", "0"))
    except (OSError, ValueError):
        return "0"


__version__ = _read_version()
