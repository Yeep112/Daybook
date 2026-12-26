"""Daybook 電腦版的主程式：開小伺服器 → 開視窗 → 視窗關了就結束。
開了「手機同步」（phone.py）或「在背景提醒」的電腦才會留在背景（兩個都預設關）：登入 Windows 時以 --background 打開（沒有視窗），
右下角有小圖示（tray.py），可以從那裡打開、結束。

    python -m daybook                 打開 Daybook（雙擊 Daybook.pyw 一樣）
    python -m daybook --background    沒有視窗，留在背景（登入 Windows 時自動；沒有開手機同步、也沒有開提醒就直接結束）
    python -m daybook --shortcut      建立桌面和開始功能表的捷徑（安裝捷徑.bat）
    python -m daybook --selftest      自我檢查：在暫存資料夾裡開伺服器、存一筆、讀回來（雲端測試在真的 Windows／Mac 上跑）
    python -m daybook --demo-data 資料夾   把編的假資料寫進一個空的資料夾（截圖用；daybook/demo.py）
    python -m daybook --no-window     只開伺服器、把網址印出來（測試、除錯用；頁面關掉就結束；--seconds N：最多跑 N 秒）

已經開著的時候再點一次圖示：把開著的視窗叫到前面（叫不到就請開著的那一個再開一個視窗），自己結束：
程式永遠只有一個，不會兩邊同時寫同一個檔。
什麼時候結束：最後一個視窗說「要關了」而且沒有再回來；或視窗很久沒有消息（被強制關掉）。
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

from . import ROOT, __version__, autostart, hub, paths, shortcut, tallomi, taskbar, window
from .phone import Phone
from .server import State, serve
from .remind import Reminder
from .store import Store, backup
from .tray import Tray
from .yeep_core import receivemark

BYE_GRACE = 3            # 視窗說再見後幾秒內沒有再回來（重新整理會馬上回來）就結束
NEVER_OPENED = 120       # 視窗一直沒開起來
SILENT = 600             # 視窗 10 分鐘沒消息（縮小時瀏覽器會把計時器放慢到一分鐘一次，所以要留寬）
NEW_VERSION_WAIT = 60    # 在背景時，程式資料夾換成新版這麼久以後自己重開
SILENT_AFTER_EXIT = 100  # 視窗的程序已經結束，而且這麼久沒消息


def run_path() -> str:
    return os.path.join(paths.home(), "run.json")


def call(port, key, path, body=None, timeout=3):
    """叫這台電腦上的 Daybook 伺服器（只連 127.0.0.1）。"""
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=data,
                                 headers={"X-Daybook-Key": key, "Content-Type": "application/json"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))      # 不走代理：一定是直接連自己
    with opener.open(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def running_instance():
    """已經開著的 Daybook：回傳 run.json 的內容（port、key）；沒有開著 → None。"""
    info = paths.read_json(run_path())
    if not isinstance(info, dict) or not isinstance(info.get("port"), int) or not isinstance(info.get("key"), str):
        return None
    try:
        if call(info["port"], info["key"], "/api/ping").get("app") == "daybook":
            return info
    except (OSError, ValueError, urllib.error.URLError):
        pass
    return None


def should_stop(state, now, window_exited=False) -> bool:
    windows = getattr(state, "windows", None) or {}
    open_now = [t for t in list(windows.values()) if now - t < SILENT]       # 還有別的視窗開著（太久沒消息的不算）
    if state.bye and not open_now and state.bye >= state.last_alive and now - state.bye > BYE_GRACE:
        return True
    if not state.last_alive:
        return now - state.started > NEVER_OPENED
    quiet = now - state.last_alive
    return quiet > SILENT or (window_exited and quiet > SILENT_AFTER_EXIT)


def window_open(state, now) -> bool:
    return any(now - t < SILENT for t in list(state.windows.values()))


class NewVersion:
    """在背景跑的時候，程式資料夾被換成新版（收更新、Yeep Hub 更新）→ 該重開了。收更新還在測的時候不算（沒過會換回去）。"""

    def __init__(self, root=ROOT, running=__version__):
        self.root, self.running, self.since, self.seen = root, running, 0.0, ""

    def ready(self, now) -> bool:
        ver = str((paths.read_json(os.path.join(self.root, "release.json"), {}) or {}).get("version") or "")
        if not ver or ver == self.running or receivemark.busy(self.root):
            self.seen = ""
            return False
        if ver != self.seen:
            self.seen, self.since = ver, now
        return now - self.since >= NEW_VERSION_WAIT


def relaunch(root=ROOT, popen=subprocess.Popen):
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    return popen([taskbar.pythonw(), os.path.join(root, "Daybook.pyw"), "--background"], cwd=root, stdin=subprocess.DEVNULL,
                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=flags)


def start(no_window=False, seconds=0, out=print, opener=None, sleep=time.sleep, background=False, restart=relaunch, tray=Tray):
    os.makedirs(paths.home(), exist_ok=True)
    other = None if no_window else running_instance()
    if background:
        asked = paths.load_settings()
        if other or not (asked.get("background") or (asked.get("phone") or {}).get("on")):
            return 0                                          # 已經開著，或沒有要留在背景了
    if other:
        try:
            if not taskbar.focus_window():                    # Windows：直接把開著的視窗叫到前面；叫不到（或別的系統）就請它再開一個
                call(other["port"], other["key"], "/api/raise", {})
            return 0
        except (OSError, ValueError, urllib.error.URLError):
            pass                                              # 剛好關掉了：自己開
    settings = paths.load_settings()
    had_device = bool(settings.get("device"))
    device = paths.device_id(settings)
    if not had_device:
        paths.save_settings(settings)
    store = Store(paths.data_dir(settings), device).load()
    try:
        backup(store, os.path.join(paths.home(), "backup"))
    except OSError:
        pass
    state = State(store, settings)
    def told():                                               # 資料變了：Yeep Hub 卡片的數字、給 Tallomi 的行程（他在 Tallomi 打開了才有）
        hub.write_status(state.store, running=not background or window_open(state, time.time()))
        tallomi.write(state.store, state.phone.on)
    state.on_change = told
    state.on_focus = lambda: hub.take_open() or tallomi.take()
    state.phone = Phone(state)
    state.auto = autostart
    if state.phone.on:
        state.phone.start()
    if state.stay:
        state.sync_autostart()
    srv = serve(state)
    port = srv.server_address[1]
    url = f"http://127.0.0.1:{port}/?k={state.key}"
    mine = {"pid": os.getpid(), "port": port, "key": state.key, "version": __version__}
    paths.write_json(run_path(), mine)
    try:
        os.chmod(run_path(), 0o600)
    except OSError:
        pass
    hub.announce()
    hub.write_status(store, running=not background)
    state.go = hub.take_open() or tallomi.take()
    tallomi.write(store, state.phone.on)
    todo = []                                                 # 小圖示選了什麼：交給下面的迴圈做
    icon, remind = None, Reminder()
    proc, fresh, checked, again, day = None, NewVersion(), 0.0, False, time.strftime("%Y%m%d")
    try:
        if no_window:
            out(url)
            try:
                sys.stdout.flush()
            except Exception:  # noqa: BLE001
                pass
        elif not background:
            taskbar.set_process_id()
            proc = (opener or window.open_ui)(url, os.path.join(paths.home(), "window"))
            taskbar.tag_window()
        t0 = time.time()
        while True:
            sleep(0.5)
            now = time.time()
            if no_window:                                     # 測試、除錯：頁面說再見（而且沒有再回來）或時間到就結束
                if (seconds > 0 and now - t0 > seconds) or (state.bye and should_stop(state, now)):
                    break
                continue
            if state.stay and icon is None and tray.supported():
                icon = tray(todo.append, icon_path=taskbar.icon_path())
                state.can_notify = icon.start()
            elif icon is not None and not state.stay:
                icon.stop()
                icon, state.can_notify = None, False
            quit_now = False
            while todo:
                act = todo.pop(0)
                if act == "quit":
                    quit_now = True
                elif act == "new":
                    state.go = {"new": "todo"}
                if act in ("show", "new") and not (window_open(state, now) and taskbar.focus_window()):
                    state.raise_window = True
            if quit_now:
                break
            if state.raise_window:
                state.raise_window = False
                proc = (opener or window.open_ui)(url, os.path.join(paths.home(), "window"))
                state.bye, state.started = 0.0, now
                taskbar.tag_window()
            if now - checked > 20:                            # Tallomi 剛打開（關掉）同步、過了一天：沒變就不寫
                tallomi.write(state.store, state.phone.on)
            if icon is not None:                              # 步驟倒數要準：每次都看（只看記憶體裡的偏好）
                for line in remind.counts(state.ui(), now):
                    icon.notify("Daybook 倒數", line)
            if now - checked > 20:                            # 提醒：有小圖示就跳通知（視窗開著時畫面自己也會說）
                for line in remind.check(state.store, now):
                    if icon is not None:
                        icon.notify("Daybook 提醒", line)
            if state.stay:                                    # 留在背景；換了新版、又沒有視窗開著 → 自己重開
                if now - checked > 20:
                    checked = now
                    if time.strftime("%Y%m%d") != day:        # 一直開著、過了一天：每天的備份和卡片上的數字照做
                        day = time.strftime("%Y%m%d")
                        state.changed()
                        try:
                            backup(state.store, os.path.join(paths.home(), "backup"))
                            state.store.tidy()                # 備份抄好了再整理（備份裡改過的每一版都還在）
                        except OSError:
                            pass
                    if not window_open(state, now) and fresh.ready(now):
                        again = True
                        break
                continue
            if now - checked > 20:
                checked = now
            exited = proc is not None and proc.poll() is not None
            if should_stop(state, now, exited):
                break
    except KeyboardInterrupt:
        pass
    finally:
        if icon is not None:
            icon.stop()
        state.phone.stop()
        srv.shutdown()
        srv.server_close()
        if (paths.read_json(run_path()) or {}).get("pid") == os.getpid():
            try:
                os.remove(run_path())
            except OSError:
                pass
        hub.write_status(state.store, running=False)
    if again:
        restart()
    return 0


def selftest(out=print) -> int:
    """在暫存資料夾裡真的跑一次：伺服器、通行碼、存、讀、換資料夾、Yeep Hub 的數字。不碰你真的資料。回傳 0 = 全部通過。"""
    tmp = tempfile.mkdtemp(prefix="daybook-selftest-")
    keep = {k: os.environ.get(k) for k in ("DAYBOOK_HOME", "YEEPHUB_STATUS_DIR", "YEEP_MSG_DIR")}
    os.environ.update(DAYBOOK_HOME=os.path.join(tmp, "home"), YEEPHUB_STATUS_DIR=os.path.join(tmp, "status"),
                      YEEP_MSG_DIR=os.path.join(tmp, "msg"))
    srv = None
    problems = []

    def check(name, ok):
        out(("✓ " if ok else "✗ ") + name)
        if not ok:
            problems.append(name)
    try:
        settings = paths.load_settings()
        store = Store(paths.data_dir(settings), paths.device_id(settings)).load()
        state = State(store, settings, pick=lambda: os.path.join(tmp, "moved"), open_folder=lambda p: True)
        state.on_change = lambda: hub.write_status(state.store, today="2036-01-02")
        srv = serve(state)
        port = srv.server_address[1]
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

        def get(path, headers=None):
            req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", headers=headers or {})
            try:
                with opener.open(req, timeout=5) as r:
                    return r.status, r.read().decode("utf-8")
            except urllib.error.HTTPError as e:
                return e.code, e.read().decode("utf-8", "replace")
        code, html = get(f"/?k={state.key}")
        check("帶通行碼打得開頁面，頁面裡有這次的通行碼", code == 200 and state.key in html)
        check("沒帶通行碼打不開頁面", get("/")[0] == 403)
        check("畫面的檔案拿得到", all(get("/" + f)[0] == 200 for f in ("app.js", "core.js", "store.js", "style.css", "version.js")))
        check("不是畫面的檔案拿不到", get("/worklog.md")[0] == 404 and get("/../release.json")[0] == 404 and get("/sw.js")[0] == 404)
        check("沒帶通行碼讀不到資料", get("/api/items")[0] == 403)
        check("別的網域名稱連進來會被擋（DNS rebinding）", get("/api/items", {"Host": "evil.example", "X-Daybook-Key": state.key})[0] == 403)
        item = {"id": "selftest00000001", "t": "todo", "u": 1, "c": 1, "by": "x", "text": "自我檢查", "date": "2036-01-02", "done": False}
        put = call(port, state.key, "/api/put", {"items": [item]})
        check("存得進去", put.get("applied") == 1)
        got = call(port, state.key, "/api/items")
        check("讀得回來", any(i["id"] == item["id"] and i["text"] == "自我檢查" for i in got["items"]))
        with open(store.own_path, encoding="utf-8") as f:
            check("資料寫在這台自己的檔裡", "自我檢查" in f.read())
        status = paths.read_json(os.path.join(tmp, "status", "daybook.json")) or {}
        check("Yeep Hub 卡片的數字寫了，而且沒有待辦的內容", bool(status.get("items")) and "自我檢查" not in json.dumps(status, ensure_ascii=False))
        moved = call(port, state.key, "/api/pick-folder", {})
        again = call(port, state.key, "/api/items")
        check("換資料夾後資料跟著過去", moved.get("changed") is True and any(i["id"] == item["id"] for i in again["items"])
              and os.path.isdir(os.path.join(tmp, "moved")))
        check("視窗標題認得出來", taskbar.is_app_window("Chrome_WidgetWin_1", "12/23｜Daybook")
              and not taskbar.is_app_window("Chrome_WidgetWin_1", "Daybook - Microsoft Edge"))
    except Exception as e:  # noqa: BLE001
        check(f"自我檢查中途出錯：{type(e).__name__}: {e}", False)
    finally:
        if srv is not None:
            srv.shutdown()
            srv.server_close()
        for k, v in keep.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        shutil.rmtree(tmp, ignore_errors=True)
    out(f"\nDaybook v{__version__}：" + ("自我檢查全部通過" if not problems else f"{len(problems)} 項沒過"))
    return 1 if problems else 0


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if "--selftest" in argv:
        return selftest()
    if "--shortcut" in argv:
        return shortcut.make_all()
    if "--demo-data" in argv:
        from . import demo
        try:
            print("假資料寫好了：" + demo.write(argv[argv.index("--demo-data") + 1]))
            return 0
        except IndexError:
            print("用法：python -m daybook --demo-data 資料夾")
        except (ValueError, OSError) as e:
            print(f"✗ {e}")
        return 1
    seconds = 0
    if "--seconds" in argv:
        try:
            seconds = int(argv[argv.index("--seconds") + 1])
        except (IndexError, ValueError):
            seconds = 0
    return start(no_window="--no-window" in argv, seconds=seconds, background="--background" in argv)
