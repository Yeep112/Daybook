"""真的開一次 Daybook 的視窗，看整條路通不通（雲端的 Windows 每次都跑；自己的電腦也可以跑）。

    python tools/window_check.py [截圖資料夾]

在暫存資料夾裡照平常的方式打開（python -m daybook 做的事一模一樣，只是資料夾是暫存的，不碰你的資料）：
  1. 小伺服器起來、Edge／Chrome 的 App 視窗開起來
  2. 畫面真的載入、回報「我還開著」
  3. Windows：視窗被蓋上 Daybook 的工作列身分（釘選到工作列才會是同一格）
  4. 有 Pillow 的話截一張螢幕（雲端會上傳，看得到視窗長什麼樣）
  5. 關掉 → 程式自己結束、不留東西
結果一行一項；有沒過的回傳 1。暫存資料夾跑完就刪。只用標準函式庫（截圖才用 Pillow，沒有就略過）。
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from daybook import APP_ID, app, taskbar, window  # noqa: E402
from daybook import server as server_mod  # noqa: E402

WAIT_PAGE = 90
WAIT_TAG = 25


def kill_tree(proc):
    if proc is None or proc.poll() is not None:
        return
    try:
        if sys.platform.startswith("win"):
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            proc.terminate()
        proc.wait(timeout=10)
    except Exception:  # noqa: BLE001
        pass


def rmtree(path):
    for _ in range(20):                                   # 瀏覽器剛關，設定資料夾可能還被占著一下
        shutil.rmtree(path, ignore_errors=True)
        if not os.path.exists(path):
            return True
        time.sleep(0.5)
    return False


def main(argv=None, out=print) -> int:
    argv = sys.argv[1:] if argv is None else argv
    shots = os.path.abspath(argv[0]) if argv else ""
    problems = []

    def check(name, ok, note=""):
        out(("✓ " if ok else "✗ ") + name + (f"（{note}）" if note else ""))
        if not ok:
            problems.append(name)

    browser = window.find_browser()
    check("找得到 Edge 或 Chrome", bool(browser), browser or "沒有的話 Daybook 會改用預設瀏覽器開分頁")
    if not browser:
        return 1

    tmp = tempfile.mkdtemp(prefix="daybook-test-window-")
    keep = {k: os.environ.get(k) for k in ("DAYBOOK_HOME", "YEEPHUB_STATUS_DIR", "YEEP_MSG_DIR")}
    os.environ.update(DAYBOOK_HOME=os.path.join(tmp, "home"), YEEPHUB_STATUS_DIR=os.path.join(tmp, "status"),
                      YEEP_MSG_DIR=os.path.join(tmp, "inbox"))
    states, procs, result = [], [], []
    real_state, real_open = app.State, window.open_ui

    class Watched(server_mod.State):
        def __init__(self, *a, **k):
            super().__init__(*a, **k)
            states.append(self)

    def opener(url, profile):
        proc = real_open(url, profile, browser=browser)
        procs.append(proc)
        return proc

    app.State = Watched
    thread = threading.Thread(target=lambda: result.append(app.start(opener=opener)), daemon=True)
    try:
        thread.start()
        end = time.time() + 20
        while time.time() < end and not (states and procs):
            time.sleep(0.1)
        check("程式起來了、視窗的程序開了", bool(states and procs and procs[0] is not None))
        state = states[0] if states else None

        end = time.time() + WAIT_PAGE
        while state and time.time() < end and not state.last_alive:
            time.sleep(0.25)
        check("畫面載入了，而且有回報「我還開著」", bool(state and state.last_alive), f"等了 {WAIT_PAGE - max(0, end - time.time()):.0f} 秒")

        if sys.platform.startswith("win"):
            backend = taskbar.WinBackend()
            hwnd, title, ident = None, "", ""
            end = time.time() + WAIT_TAG
            while time.time() < end:
                for h, cls, t in backend.windows():
                    if taskbar.is_app_window(cls, t):
                        hwnd, title = h, t
                        break
                if hwnd:
                    ident = taskbar.window_identity(hwnd, backend)
                    if ident == APP_ID:
                        break
                time.sleep(0.5)
            check("找得到 Daybook 的視窗", bool(hwnd), title)
            check("視窗有 Daybook 的工作列身分", ident == APP_ID, ident or "沒有")

        if shots:
            try:
                from PIL import ImageGrab
                os.makedirs(shots, exist_ok=True)
                time.sleep(1.5)
                ImageGrab.grab().save(os.path.join(shots, "window.png"))
                out("✓ 截了一張螢幕：window.png")
            except Exception as e:  # noqa: BLE001 — 沒有 Pillow、沒有螢幕：只是沒有截圖
                out(f"（沒有截圖：{type(e).__name__}）")

        for p in procs:                                   # 關視窗（強制關的話頁面來不及說再見，所以下面替它說）
            kill_tree(p)
        time.sleep(0.5)
        if state:
            state.windows.clear()
            state.bye = time.time()
        thread.join(30)
        check("關掉以後程式自己結束", not thread.is_alive() and result == [0], str(result))
        check("不留「正在執行」的記號", not os.path.exists(app.run_path()))
    finally:
        app.State = real_state
        for p in procs:
            kill_tree(p)
        for k, v in keep.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        gone = rmtree(tmp)
    check("暫存資料夾刪掉了", gone)
    out("\n" + ("真的開視窗：全部通過" if not problems else f"真的開視窗：{len(problems)} 項沒過"))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
