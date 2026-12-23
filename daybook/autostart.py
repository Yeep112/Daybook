"""登入 Windows 後在背景打開 Daybook（只有開了手機同步才會設；關掉手機同步就拿掉）。

寫在使用者自己的 Run（HKEY_CURRENT_USER，不用系統管理員），和工作管理員「啟動應用程式」看到的是同一個；使用者在那裡關掉的話照他的。
測試設 DAYBOOK_RUN_VALUE（別的名字、用完刪掉）或 "off"（完全不碰）。
"""
from __future__ import annotations

import os
import sys

from . import ROOT, taskbar

RUN = r"Software\Microsoft\Windows\CurrentVersion\Run"


def value_name() -> str:
    return os.environ.get("DAYBOOK_RUN_VALUE", "Daybook")


def supported() -> bool:
    return sys.platform.startswith("win") and value_name() != "off"


def command(root=ROOT, exe=None) -> str:
    return f'"{taskbar.pythonw(exe)}" "{os.path.join(root, "Daybook.pyw")}" --background'


def current():
    """現在設的指令；沒設 → None。"""
    if not supported():
        return None
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN) as k:
            return winreg.QueryValueEx(k, value_name())[0]
    except OSError:
        return None


def enable() -> bool:
    if not supported():
        return False
    import winreg
    try:
        with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, RUN, 0, winreg.KEY_SET_VALUE) as k:
            winreg.SetValueEx(k, value_name(), 0, winreg.REG_SZ, command())
        return True
    except OSError:
        return False


def disable() -> bool:
    if not supported():
        return True
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN, 0, winreg.KEY_SET_VALUE) as k:
            winreg.DeleteValue(k, value_name())
    except FileNotFoundError:
        pass
    except OSError:
        return False
    return True
