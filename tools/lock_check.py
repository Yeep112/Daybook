"""（雲端的 Windows）真的設定一次防火牆、真的跳一次視窗，看有沒有用。會加、拿掉一條防火牆規則，所以只在雲端跑（要 CI=true）。

    python tools/lock_check.py

  1. 沒加規則時，Daybook 專用的 Python 連得出去（不然後面的「被擋」不算數）
  2. 照使用者的步驟設定（tools/lock.py）→ 那一份連不出去；平常的 Python 照樣連得出去
  3. 雙擊 Daybook.pyw：換成鎖住的那一份在跑、自己的視窗連得到它、設定頁說「鎖著」；自我檢查全部通過
  4. 拿掉規則 → 又連得出去、設定頁說沒有擋住
  5. 收更新要問的視窗：真的跳出來，按 Y 才算、按 N 和沒人理都不算（daybook/yeep_core/updategate.py）
資料夾是暫存的，跑完就刪。
"""
from __future__ import annotations

import ctypes
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path[:0] = [ROOT, os.path.join(ROOT, "tools")]

import lock as setup_tool  # noqa: E402  （tools/lock.py）
from daybook import taskbar  # noqa: E402
from daybook.yeep_core import netlock, updategate  # noqa: E402

BAD = []


def check(name, ok, note=""):
    print(("✓ " if ok else "✗ ") + name + (f"（{note}）" if note else ""), flush=True)
    if not ok:
        BAD.append(name)


def exe_of(pid) -> str:
    k = ctypes.windll.kernel32
    k.OpenProcess.restype = ctypes.c_void_p
    h = ctypes.c_void_p(k.OpenProcess(0x1000, False, pid))
    buf, n = ctypes.create_unicode_buffer(1024), ctypes.c_ulong(1024)
    k.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(n))
    k.CloseHandle(h)
    return buf.value


def ask(run, path):
    req = urllib.request.Request(f"http://127.0.0.1:{run['port']}{path}", headers={"X-Daybook-Key": run["key"]})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=10) as r:
        return json.loads(r.read().decode("utf-8"))


def open_like_the_user(home):
    """用平常的 Python 打開 Daybook.pyw（和捷徑、Yeep Hub 一樣）→ run.json 的內容。"""
    subprocess.Popen([taskbar.pythonw(), os.path.join(ROOT, "Daybook.pyw"), "--no-window", "--seconds", "60"], cwd=ROOT, stdin=subprocess.DEVNULL)
    end = time.time() + 40
    while time.time() < end:
        try:
            with open(os.path.join(home, "run.json"), encoding="utf-8") as f:
                run = json.load(f)
            ask(run, "/api/ping")
            return run
        except (OSError, ValueError):
            time.sleep(0.5)
    return None


def stop(run):
    if run:
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(run["pid"])], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(1.5)


def type_into(pid, text) -> bool:
    """在那個視窗裡打字（和人按鍵盤一樣：放進那個主控台的輸入）。另外開一個小程式做，不動到這裡自己的主控台。"""
    code = r'''
import ctypes, sys
from ctypes import wintypes as w
k = ctypes.WinDLL("kernel32", use_last_error=True)
class Key(ctypes.Structure):
    _fields_ = [("down", w.BOOL), ("rep", w.WORD), ("vk", w.WORD), ("scan", w.WORD), ("ch", w.WCHAR), ("state", w.DWORD)]
class Rec(ctypes.Structure):
    _fields_ = [("type", w.WORD), ("key", Key)]
k.FreeConsole()
if not k.AttachConsole(int(sys.argv[1])): sys.exit(3)
k.CreateFileW.restype = w.HANDLE
h = k.CreateFileW("CONIN$", 0xC0000000, 3, None, 3, 0, None)
n = w.DWORD()
for c in sys.argv[2] + "\r":
    for down in (1, 0):
        r = Rec(1, Key(down, 1, 0, 0, c, 0))
        if not k.WriteConsoleInputW(w.HANDLE(h), ctypes.byref(r), 1, ctypes.byref(n)): sys.exit(4)
'''
    return subprocess.run([sys.executable, "-c", code, str(pid), text], stdin=subprocess.DEVNULL).returncode == 0


def windows():
    """收更新在背景時跳出來的視窗。"""
    for typed, want in (("y", True), ("n", False)):
        typing = []

        def popen(cmd, **kw):
            p = subprocess.Popen(cmd, **kw)
            threading.Thread(target=lambda: (time.sleep(6), typing.append(type_into(p.pid, typed))), daemon=True).start()
            return p
        t0 = time.time()
        got = updategate.ask_window("Demo v9.9.9 有 1 個地方要你看過再決定：\n\n1. 會連到網路：demo.py 第 1 行", "Demo", wait=60, popen=popen)
        check(f"收更新的視窗按 {typed.upper()} → {'收' if want else '不收'}", got is want and typing == [True] and time.time() - t0 < 50, f"打字 {typing}")
    check("收更新的視窗沒人理 → 不收", updategate.ask_window("x", "Demo", wait=4) is False)


def main() -> int:
    if not sys.platform.startswith("win") or os.environ.get("CI") != "true":
        print("只在雲端的 Windows 跑（會動到防火牆規則）。")
        return 2
    tmp = tempfile.mkdtemp(prefix="daybook-lock-")
    home = os.path.join(tmp, "home")
    os.environ.update(DAYBOOK_HOME=home, YEEPHUB_STATUS_DIR=os.path.join(tmp, "status"), YEEP_MSG_DIR=os.path.join(tmp, "inbox"), DAYBOOK_TAILSCALE="",
                      DAYBOOK_RUN_VALUE="off", DAYBOOK_MAGIC="")
    setup_tool.APP = "Daybook cloud test"
    run = None
    try:
        subprocess.run([netlock._netsh(), "advfirewall", "set", "allprofiles", "state", "on"], stdout=subprocess.DEVNULL)      # 雲端的電腦可能關著
        ip = setup_tool.outside()
        check("雲端的電腦有網路", bool(ip))
        netlock.install(setup_tool.python_zip(), home)
        check("還沒加規則：連得出去", netlock.probe(home, ip) is True)
        check("還沒加規則：看得出沒有擋", netlock.status(home) == "broken")
        said = []
        check("照使用者的步驟設定成功", setup_tool.setup(out=lambda *a: (said.append(" ".join(map(str, a))), print("   ", *a))) == 0 and "連不出去" in "".join(said))
        check("鎖住的那一份連不出去", netlock.probe(home, ip) is False and netlock.probe(home, "1.1.1.1") is False)
        check("平常的 Python 照樣連得出去", bool(setup_tool.outside()))
        rules, on = netlock._registry()
        print("    防火牆開著：", on, "；規則：", [r for r in rules if "Daybook cloud test" in r])
        t0 = time.time()
        check("看得出鎖著", netlock.status(home) == "on", f"{(time.time() - t0) * 1000:.0f} ms")
        run = open_like_the_user(home)
        check("雙擊打得開", bool(run))
        if run:
            check("換成鎖住的那一份在跑", netlock._norm(exe_of(run["pid"])) == netlock._norm(netlock.exe_path(home)), exe_of(run["pid"]))
            check("設定頁說鎖著", ask(run, "/api/items").get("info", {}).get("lock") == "on")
        stop(run)
        run = None
        r = subprocess.run([netlock.exe_path(home), os.path.join(ROOT, "Daybook.pyw"), "--selftest"], stdin=subprocess.DEVNULL, timeout=120)
        check("鎖住的那一份：自我檢查全部通過", r.returncode == 0)
        netlock.remove(setup_tool.APP)
        check("拿掉規則：又連得出去", netlock.probe(home, ip) is True and netlock.status(home) == "broken")
        run = open_like_the_user(home)
        check("規則不見了，設定頁會說沒有擋住", bool(run) and ask(run, "/api/items").get("info", {}).get("lock") == "broken")
        windows()
    finally:
        stop(run)
        netlock.remove(setup_tool.APP)
        for _ in range(10):
            shutil.rmtree(tmp, ignore_errors=True)
            if not os.path.exists(tmp):
                break
            time.sleep(1)
    print(f"\n{'全部通過' if not BAD else str(len(BAD)) + ' 項沒過：' + '、'.join(BAD)}")
    return 1 if BAD else 0


if __name__ == "__main__":
    sys.exit(main())
