"""Daybook 在這台電腦上的位置：設定、資料、視窗的暫存。

  home()            程式自己的資料夾：Windows %LOCALAPPDATA%\\Daybook、Mac ~/Library/Application Support/Daybook、
                    其他 $XDG_DATA_HOME（或 ~/.local/share）/Daybook。環境變數 DAYBOOK_HOME 可以改（測試一定要設）。
  load_settings() / save_settings()   settings.json：{"device": 這台的代號, "data_dir": 使用者選的資料夾（沒有 = 預設）}
  data_dir(設定)    待辦、日誌、記事本放哪：使用者選的，或 home()/data
  device_id(設定)   這台電腦的代號（小寫英數和 -）；第一次用時產生，之後不變。資料檔名、「誰改的」都用它。

依賴：只有標準函式庫。
"""
from __future__ import annotations

import json
import os
import re
import secrets
import socket
import sys


def home() -> str:
    env = os.environ.get("DAYBOOK_HOME")
    if env:
        return env
    if sys.platform.startswith("win"):
        base = os.environ.get("LOCALAPPDATA") or os.path.join(os.path.expanduser("~"), "AppData", "Local")
    elif sys.platform == "darwin":
        base = os.path.join(os.path.expanduser("~"), "Library", "Application Support")
    else:
        base = os.environ.get("XDG_DATA_HOME") or os.path.join(os.path.expanduser("~"), ".local", "share")
    return os.path.join(base, "Daybook")


def write_json(path, data) -> None:
    """先寫暫存檔再換名：不會留下寫到一半的檔。"""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def settings_path() -> str:
    return os.path.join(home(), "settings.json")


def load_settings() -> dict:
    data = read_json(settings_path(), {})
    return data if isinstance(data, dict) else {}


def save_settings(data: dict) -> None:
    write_json(settings_path(), data)


def default_data_dir() -> str:
    return os.path.join(home(), "data")


def data_dir(settings=None) -> str:
    chosen = (settings or {}).get("data_dir")
    return chosen if isinstance(chosen, str) and chosen.strip() else default_data_dir()


_DEVICE = re.compile(r"^[a-z0-9][a-z0-9-]{2,39}$")


def make_device_id(host=None, rand=None) -> str:
    name = re.sub(r"[^a-z0-9]+", "-", (host if host is not None else socket.gethostname() or "pc").lower()).strip("-")[:16] or "pc"
    return f"{name}-{rand or secrets.token_hex(2)}"


def device_id(settings: dict) -> str:
    """設定裡有就用，沒有就產生一個放進去（呼叫的人負責存）。"""
    dev = settings.get("device")
    if not (isinstance(dev, str) and _DEVICE.match(dev)):
        dev = make_device_id()
        settings["device"] = dev
    return dev


def phone_url() -> str:
    """手機版的網址：yeep.json 的「手機版」那一個（只寫在那裡；畫面的檔案裡不放任何網址）。"""
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for a in (read_json(os.path.join(root, "yeep.json"), {}) or {}).get("actions", []):
        if a.get("label") == "手機版":
            return str(a.get("url") or "")
    return ""
