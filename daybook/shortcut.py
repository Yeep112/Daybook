"""建立 Daybook 的捷徑（桌面＋開始功能表）：雙擊 安裝捷徑.bat 才會做，Daybook 不會自己在桌面放東西。只建捷徑，不裝任何套件。

捷徑帶著 Daybook 的工作列身分（AppUserModelID，daybook/taskbar.py），所以把它釘選到工作列以後，按它開的是 Daybook、
用的是 Daybook 的圖示，開著的視窗也和它是同一格。
不建捷徑也可以釘選：Daybook 開著時，在工作列它的圖示上按右鍵 → 釘選到工作列（視窗上也蓋了同一個身分）。
Mac：把 Daybook.command 拖到 Dock。
"""
from __future__ import annotations

import os
import subprocess
import sys

from . import NAME, ROOT, taskbar


def targets(env=None) -> list:
    env = os.environ if env is None else env
    out = []
    desk = os.path.join(env.get("USERPROFILE", os.path.expanduser("~")), "Desktop")
    if os.path.isdir(desk):
        out.append(desk)
    if env.get("APPDATA"):
        out.append(os.path.join(env["APPDATA"], "Microsoft", "Windows", "Start Menu", "Programs"))
    return out


def ps_quote(s) -> str:
    return "'" + str(s).replace("'", "''") + "'"


def script(lnk, root=ROOT, exe=None) -> str:
    target = os.path.join(root, "Daybook.pyw")
    icon = taskbar.icon_path(root)
    return (f"$s=(New-Object -ComObject WScript.Shell).CreateShortcut({ps_quote(lnk)});"
            f"$s.TargetPath={ps_quote(taskbar.pythonw(exe))};"
            f"$s.Arguments={ps_quote(chr(34) + target + chr(34))};"
            f"$s.WorkingDirectory={ps_quote(root)};"
            f"$s.IconLocation={ps_quote(icon + ',0')};"
            f"$s.Description={ps_quote('Daybook：每天的待辦、實驗日誌和記事本')};"
            "$s.Save()")


def make(folder, root=ROOT, exe=None, run=subprocess.run, stamp=None) -> str:
    """在 folder 建 Daybook.lnk，並蓋上工作列身分。回傳捷徑路徑。"""
    os.makedirs(folder, exist_ok=True)
    lnk = os.path.join(folder, NAME + ".lnk")
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script(lnk, root, exe)], check=True,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=flags)
    try:
        (stamp or taskbar.stamp_shortcut)(lnk)
    except Exception:  # noqa: BLE001 — 捷徑照樣能用，只是釘選後工作列可能多一格
        pass
    return lnk


def make_all(folders=None, out=print) -> int:
    if not sys.platform.startswith("win"):
        out("這個只在 Windows 用。Mac：把 Daybook.command 拖到 Dock。")
        return 0
    bad = 0
    for f in folders or targets():
        try:
            out("✓ 建好捷徑： " + make(f))
        except Exception as e:  # noqa: BLE001
            out(f"✗ 建不了捷徑： {f}（{e}）")
            bad += 1
    if not bad:
        out("\n要釘選到工作列：在桌面的「Daybook」捷徑上按右鍵 → 釘選到工作列（Windows 11 要先按「顯示其他選項」）；")
        out("或 Daybook 開著的時候，在工作列它的圖示上按右鍵 → 釘選到工作列。")
    return 1 if bad else 0
