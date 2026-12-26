"""假裝在「什麼都有」的電腦上，把全部的 Python 測試再跑一次（v0.40.0）：python -m tests.rich_pc

雲端的機器什麼都沒裝，抓不到「使用者的電腦上真的有那個東西」才會出的錯（v0.37.0：測試找到真的 Tallomi 捷徑、把它打開）。
這裡做一個假的使用者資料夾：桌面和開始功能表有捷徑、OneDrive、Magic Tool 的日誌、Yeep 的交換檔、已經有內容的 Daybook 資料，
讓程式以為這就是這台電腦。測試要一樣全過，而且跑完那裡面一個檔都不能多、不能少、不能變（測試不可以碰使用者真的東西）。
內容全部是編的；用完就刪。不開別的程式：直接在這裡跑。
"""
import hashlib
import json
import os
import sys
import tempfile
import unittest

from tests.helpers import rmtree

def _write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(data if isinstance(data, str) else json.dumps(data, ensure_ascii=False))


def build(home):
    """假的使用者資料夾 → 要換掉的環境變數。"""
    local, roam, drive = os.path.join(home, "AppData", "Local"), os.path.join(home, "AppData", "Roaming"), os.path.join(home, "OneDrive")
    menu = os.path.join(roam, "Microsoft", "Windows", "Start Menu", "Programs")
    for name in ("Tallomi", "Daybook", "Yeep Hub", "Magic Tool"):
        _write(os.path.join(home, "Desktop", name + ".lnk"), "made-up shortcut")
        _write(os.path.join(menu, name + ".lnk"), "made-up shortcut")
    _write(os.path.join(drive, "note.txt"), "made-up")
    day = "2036-03-12"
    shares = [os.path.join(local, "Yeep", "share"), os.path.join(home, ".local", "share", "Yeep", "share")]
    for share in shares:
        _write(os.path.join(share, "tallomi-events.json"), {"yeepshare": 1, "app": "tallomi", "at": 5, "phone": 443,
                                                            "items": [{"id": "1@" + day, "name": "編的聚餐", "date": day, "to": "", "time": "18:30", "end": ""}]})
    for base in (local, os.path.join(home, ".local", "share")):
        _write(os.path.join(base, "MagicTool", "journal", "made-up.jsonl"), "{}\n")
        _write(os.path.join(base, "Yeep", "status", "tallomi.json"), {"made": "up"})
        _write(os.path.join(base, "Daybook", "settings.json"), {"device": "made-up-pc"})
        _write(os.path.join(base, "Daybook", "data", "daybook-made-up-pc.jsonl"), json.dumps({"daybook": 1, "device": "made-up-pc"}) + "\n")
    return {"USERPROFILE": home, "HOME": home, "LOCALAPPDATA": local, "APPDATA": roam, "OneDrive": drive, "XDG_DATA_HOME": os.path.join(home, ".local", "share")}


# Windows 的 PowerShell 自己寫的啟動快取（建捷徑的測試會叫它；內容和使用者無關）。只放行這一個資料夾，其他多一個檔都算沒過。
WINDOWS_OWN = "AppData/Local/Microsoft/Windows/PowerShell/"


def look(home):
    out = {}
    for base, _dirs, names in os.walk(home):
        for n in names:
            p = os.path.join(base, n)
            rel = os.path.relpath(p, home).replace(os.sep, "/")
            if rel.startswith(WINDOWS_OWN):
                continue
            with open(p, "rb") as f:
                out[rel] = hashlib.sha256(f.read()).hexdigest()
    return out


def main(argv=None):
    home = tempfile.mkdtemp(prefix="daybook-richpc-")
    try:
        os.environ.update(build(home))
        for k in ("MAGIC_DATA", "YEEP_SHARE_DIR"):
            os.environ.pop(k, None)
        before = look(home)
        ran = unittest.main(module=None, argv=["rich_pc", "discover", "-s", "tests", "-t", "."] + list(argv or []), exit=False)
        after = look(home)
        moved = sorted(k for k in set(before) | set(after) if before.get(k) != after.get(k))
        if moved:
            print("✗ 測試動到了（假的）使用者資料夾裡的檔：" + "、".join(moved[:10]), file=sys.stderr)
        print("什麼都有的電腦：" + ("全部通過，使用者的東西一個都沒動" if ran.result.wasSuccessful() and not moved else "沒過"), file=sys.stderr)
        return 0 if ran.result.wasSuccessful() and not moved else 1
    finally:
        rmtree(home)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
