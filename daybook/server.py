"""電腦版的小伺服器：把 docs/ 的畫面和資料交給「這台電腦上 Daybook 自己的視窗」，別人連不到。

安全：
  ‧ 只聽 127.0.0.1（別台電腦、手機都連不進來）。
  ‧ 每次打開產生一組通行碼：開頁面要帶（網址的 k，之後存成 cookie），/api 每個請求都要帶（X-Daybook-Key 標頭）。
    別的網頁沒辦法加這個標頭（瀏覽器會擋跨站的自訂標頭），所以就算知道埠號也讀不到、改不了資料。
  ‧ 檢查 Host 一定是 127.0.0.1／localhost（擋 DNS rebinding）。
  ‧ 只給 docs/ 裡畫面用的幾種檔（html、js、css、png、manifest），不能用 ../ 讀別的檔；sw.js 不給（電腦版不留離線快取）。
  ‧ 這個程式自己不連任何網站。

API（都回 JSON）：
  POST /api/prefs              外觀這類偏好（settings.json 的 ui）
  GET／POST /api/pic           日誌的照片（JPEG；存在資料夾的 photos/）
  POST /api/file               放一個檔進來（內容直接是檔案，檔名在 X-Daybook-Name；匯入備份檔時代號在 X-Daybook-Id；files.py）
  GET  /api/file?id=           一個附檔的內容（匯出備份檔、使用者勾了「連附檔一起」才會拿；只記位置的不給）
  POST /api/open-link {url}    日誌裡的網址：交給平常用的瀏覽器（只認 http／https；使用者點了才會叫）
  POST /api/file-link          只記位置、不複製：跳出選檔案的視窗
  POST /api/file-open {id, how}  用這台電腦的程式打開（how = "folder" → 打開它所在的資料夾）
  GET／POST /api/files         附檔佔多少；刪掉沒有人用的
  GET／POST /api/background    以前（v0.50.0 以前）那一張背景：畫面第一次打開時搬進圖片庫就拿掉
  GET／POST /api/art {items}   背景和頭像的清單（album.py）
  GET／POST /api/art-pic       背景和頭像的照片
  GET  /api/items              全部項目、第幾版（rev）、這台的代號、info
  GET  /api/changes?rev=N      視窗回到前面時問一次：別的檔有沒有帶新的東西進來、Yeep Hub 有沒有要它去哪一頁
  POST /api/put {items}        存（合併後寫進自己的檔）
  GET／POST /api/phone {do}    手機同步的設定（開、關、配對碼、移除某一支；phone.py）
  POST /api/background-run {on}  關掉視窗後留在背景（提醒用）
  POST /api/open-in {app, sample}  請別的 Yeep 軟體打開這個樣品
  GET  /api/tallomi?sig=       使用者自己的 Tallomi 的行程（名稱、日期、時間；沒變就不重送）；沒有連著 → sig 是空的（tallomi.py）
  POST /api/tallomi {date｜name}  請 Tallomi 打開哪一天，或帶名字去「記一筆」（沒有金額）
  POST /api/pptx {from, to, tag, ids, week, look}   日誌做成 PowerPoint（ids：照這個順序放這幾筆；week：前面加一頁回顧；look：用自己的範本）
  POST /api/template {name, data}   簡報的範本（只存在這台電腦；沒有 data → 拿掉）
  GET／POST /api/photos       照片佔多少；刪掉沒有人用的
  POST /api/alive、/api/bye    視窗還在、視窗要關了（帶視窗的代號 w；主程式據此決定什麼時候結束）
  POST /api/open-folder、/api/pick-folder、/api/reset-folder   資料夾：打開、換、放回預設
  POST /api/raise              第二次點圖示：請已經開著的那一個把視窗叫出來

只用標準函式庫；Python 3.9 可以跑。
"""
from __future__ import annotations

import base64
import hmac
import json
import os
import re
import secrets
import socketserver
import subprocess
import sys
import threading
import time
from html import escape
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit
import webbrowser

from . import ROOT, __version__, files, hub, lock, magic, paths, slides, tallomi, template
from .album import Album
from .store import Store, write_once

DOCS = os.path.join(ROOT, "docs")
PLACEHOLDER = "__DAYBOOK_PC__"
UI_PLACEHOLDER = "__DAYBOOK_UI__"
UI_KEY = re.compile(r"^[a-z][a-z0-9-]{0,23}$")
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".png": "image/png", ".webmanifest": "application/manifest+json; charset=utf-8"}
BLOCKED = ("sw.js",)
MAX_BODY = 8 * 1024 * 1024
LINGER_BYTES = 256 * 1024 * 1024                # 被擋下來的請求，後面沒讀的內容最多讀掉這麼多再關（一個檔最多 200 MB）
MAX_TEMPLATE = template.MAX_BYTES * 4 // 3 + 4096         # base64
MAX_ITEMS = 20000
PICK_CODE = (
    "import sys, tkinter, tkinter.filedialog\n"
    "r = tkinter.Tk(); r.withdraw()\n"
    "try:\n    r.attributes('-topmost', True)\nexcept Exception:\n    pass\n"
    "p = tkinter.filedialog.askdirectory(title='選 Daybook 放資料的資料夾', mustexist=False, parent=r)\n"
    "open(sys.argv[1], 'w', encoding='utf-8').write(p or '')\n")
PICK_FILE_CODE = PICK_CODE.replace("askdirectory(title='選 Daybook 放資料的資料夾', mustexist=False, parent=r)", "askopenfilename(title='選一個檔案（只記位置，不複製）', parent=r)")


class State:
    """伺服器和主程式共用的狀態。"""

    def __init__(self, store: Store, settings: dict, key=None, pick=None, open_folder=None, pick_file=None, start_file=None, open_link=None):
        self.store = store
        self.settings = settings
        self.key = key or secrets.token_urlsafe(24)
        self.started = time.time()
        self.last_alive = 0.0
        self.bye = 0.0
        self.gone = {}                       # 剛說要關的視窗（只記最後一個）
        self.windows = {}                    # 開著的視窗：代號 → 最後一次回報的時間（兩個視窗時關掉一個不算全部關了）
        self.raise_window = False
        self.go = {}
        self.lock = threading.RLock()
        self.on_change = None                # 資料變了以後叫（寫 Yeep Hub 卡片的數字）
        self.on_focus = None                 # 視窗回到前面時叫，回傳 Yeep Hub 要它去哪（dict）
        self.album = Album()                 # 背景和頭像的照片（在程式自己的資料夾，不跟著資料夾換）
        self.phone = None                    # 手機同步（phone.Phone；app.py 接上）
        self.auto = None                     # 登入時自動啟動（autostart；app.py 接上）
        self.can_notify = False              # 右下角的小圖示放好了，跳得出通知
        self.pick = pick or pick_folder
        self.open_folder = open_folder or open_folder_window
        self.pick_file = pick_file or (lambda: pick_folder(code=PICK_FILE_CODE, ps=PICK_FILE_PS))
        self.open_link = open_link or webbrowser.open           # 日誌裡的網址：用平常的瀏覽器開（Daybook 的視窗連不出去）
        self.start_file = start_file or start_file_here         # 打開一個檔或資料夾

    def info(self) -> dict:
        folder = self.store.folder
        return {"version": __version__, "device": self.store.device, "dataDir": folder, "place": paths.place(folder), "lock": lock.status(), "hubTheme": hub.theme(),
                "phoneUrl": paths.phone_url(), "apps": hub.friends(),
                "template": str(self.settings.get("template") or "") if os.path.isfile(template.file_path()) else "",
                "background": bool(self.settings.get("background")), "stay": self.stay, "phoneOn": bool(self.phone and self.phone.on), "canStay": bool(self.auto and self.auto.supported()),
                "dataDirIsDefault": os.path.normcase(os.path.abspath(folder)) == os.path.normcase(os.path.abspath(paths.default_data_dir()))}

    def ui(self) -> dict:
        """外觀這類偏好。電腦版每次打開的埠不一樣，瀏覽器會當成新的網站、記不住，所以存在 settings.json。"""
        got = self.settings.get("ui")
        return {k: v for k, v in got.items() if isinstance(k, str) and UI_KEY.match(k) and isinstance(v, str)} if isinstance(got, dict) else {}

    def set_ui(self, key, value) -> bool:
        if not (isinstance(key, str) and UI_KEY.match(key) and isinstance(value, str) and len(value) <= {"decks": 20000, "draft": 80000, "looks": 4000, "look-was": 1000}.get(key, 100)):      # decks：簡報上次勾選的；draft：打到一半還沒存的字
            return False
        with self.lock:
            cur = self.ui()
            if key not in cur and len(cur) >= 80:                # 現在用到四十個左右
                return False
            cur[key] = value
            self.settings["ui"] = cur
            paths.save_settings(self.settings)
        return True

    @property
    def stay(self) -> bool:
        """關掉視窗以後要不要留在背景：開了手機同步，或使用者要提醒。"""
        return bool(self.settings.get("background")) or bool(self.phone and self.phone.on)

    def set_template(self, name, data):
        """選一份 PowerPoint 當簡報的範本；沒有內容 → 拿掉。看不懂的檔丟 template.Bad，原本的不動。"""
        if data:
            template.save(data)
            self.settings["template"] = os.path.basename(str(name or "").replace("\\", "/"))[:120] or "範本.pptx"
        else:
            template.remove()
            self.settings.pop("template", None)
        paths.save_settings(self.settings)

    def set_background(self, on):
        with self.lock:
            self.settings["background"] = bool(on)
            paths.save_settings(self.settings)
        self.sync_autostart()

    def sync_autostart(self):
        """要留在背景 → 登入 Windows 時自動打開（指令舊了就換新）；不用 → 拿掉。使用者在工作管理員關掉的是另一個記號，不會被打開。"""
        if self.auto is None or not self.auto.supported():
            return
        if not self.stay:
            self.auto.disable()
        elif self.auto.current() != self.auto.command():
            self.auto.enable()

    def changed(self):
        if self.on_change:
            try:
                self.on_change()
            except Exception:  # noqa: BLE001
                pass

    def move_data(self, folder) -> dict:
        """換資料夾。回傳 {"changed": True, "info"} 或 {"error": 白話原因}。"""
        folder = os.path.abspath(os.path.expanduser(str(folder)))
        root = os.path.normcase(os.path.abspath(ROOT))
        if os.path.normcase(folder) == root or os.path.normcase(folder).startswith(root + os.sep):
            return {"error": "不能放在 Daybook 程式的資料夾裡：更新程式時那裡面的東西會被換掉。請選別的資料夾。"}
        with self.lock:
            if os.path.normcase(folder) == os.path.normcase(os.path.abspath(self.store.folder)):
                return {"changed": False, "info": self.info()}
            try:
                os.makedirs(folder, exist_ok=True)
                probe = os.path.join(folder, ".daybook-write-test")
                with open(probe, "w", encoding="utf-8") as f:
                    f.write("ok")
                os.remove(probe)
                self.store = self.store.relocate(folder)
            except OSError as e:
                return {"error": f"這個資料夾不能寫入（{e.strerror or e}）。請選別的資料夾。"}
            if os.path.normcase(folder) == os.path.normcase(os.path.abspath(paths.default_data_dir())):
                self.settings.pop("data_dir", None)
            else:
                self.settings["data_dir"] = folder
            paths.save_settings(self.settings)
        self.changed()
        return {"changed": True, "info": self.info()}


def background_path() -> str:
    """使用者自己選的背景：放在程式自己的資料夾（不在同步資料夾裡，別台電腦不會跟著換）。"""
    return os.path.join(paths.home(), "background.jpg")


# 沒有 tkinter 的 Python（免安裝版）：用 Windows 自己的選資料夾視窗
PICK_PS = ("Add-Type -AssemblyName System.Windows.Forms;"
           "$d = New-Object System.Windows.Forms.FolderBrowserDialog;"
           "$d.Description = 'Daybook'; $d.ShowNewFolderButton = $true;"
           "$o = New-Object System.Windows.Forms.Form; $o.TopMost = $true;"
           "$p = ''; if ($d.ShowDialog($o) -eq 'OK') { $p = $d.SelectedPath };"
           "[IO.File]::WriteAllText($env:DAYBOOK_PICK, $p)")


PICK_FILE_PS = ("Add-Type -AssemblyName System.Windows.Forms;"
                "$d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = 'Daybook'; $d.DereferenceLinks = $true;"
                "$o = New-Object System.Windows.Forms.Form; $o.TopMost = $true;"
                "$p = ''; if ($d.ShowDialog($o) -eq 'OK') { $p = $d.FileName };"
                "[IO.File]::WriteAllText($env:DAYBOOK_PICK, $p)")


def pick_folder(timeout=900, code=PICK_CODE, ps=PICK_PS):
    """跳出選資料夾的視窗（另一個小程序跑，才不會卡住伺服器；沒有 tkinter 就用 Windows 自己的）。回傳路徑；取消 → ""；跳不出來 → None。
    結果寫在一個小檔裡再讀回來（用 pythonw 開的時候子程序沒有標準輸出可以用）。"""
    answer = os.path.join(paths.home(), "pick.tmp")
    try:
        os.makedirs(paths.home(), exist_ok=True)
        quiet = dict(stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, timeout=timeout,
                     creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        r = subprocess.run([sys.executable, "-c", code, answer], **quiet)
        if r.returncode != 0 and sys.platform.startswith("win"):
            r = subprocess.run(["powershell", "-NoProfile", "-STA", "-Command", ps], env=dict(os.environ, DAYBOOK_PICK=answer), **quiet)
        if r.returncode != 0:
            return None
        with open(answer, encoding="utf-8") as f:
            return f.read().strip()
    except (OSError, subprocess.SubprocessError):
        return None
    finally:
        try:
            os.remove(answer)
        except OSError:
            pass


def open_folder_window(path) -> bool:
    try:
        os.makedirs(path, exist_ok=True)
    except OSError:
        return False
    return start_file_here(path)


def start_file_here(path) -> bool:
    """用這台電腦平常的程式打開（只給 files.open_with 挑過的檔、和資料夾）。"""
    try:
        if sys.platform.startswith("win"):
            os.startfile(path)  # noqa: S606 — 打開使用者自己的資料夾
        elif sys.platform == "darwin":
            subprocess.Popen(["open", path])
        else:
            subprocess.Popen(["xdg-open", path])
        return True
    except Exception:  # noqa: BLE001
        return False


class Handler(BaseHTTPRequestHandler):
    server_version = "Daybook"
    sys_version = ""
    protocol_version = "HTTP/1.1"
    blocked = BLOCKED

    def log_message(self, *args):                       # 不印、不記：網址裡有通行碼
        pass

    @property
    def st(self) -> State:
        return self.server.state

    # -------------------------------------------------------- 回應
    def _send(self, code, body, ctype="text/plain; charset=utf-8", extra=None):
        if isinstance(body, str):
            body = body.encode("utf-8")
        if code >= 400:
            self.close_connection = True                 # 被擋下來的請求可能還有沒讀的內容：這條連線不要再用
        self.send_response(code)
        if code >= 400:
            self.send_header("Connection", "close")
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Frame-Options", "DENY")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)
        if code >= 400:
            self._linger()

    def _linger(self):
        """被擋下來的請求後面可能還有沒讀的內容（上傳到一半就被拒絕）：這時直接關掉，Windows 會把連線重設，
        對方連剛剛回的錯誤都收不到（變成「連線中止」，v0.34.0 在使用者電腦上收更新時偶爾就是這樣）。
        所以先說「我這邊講完了」，把剩下的讀掉（有上限、有時限）再關。"""
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except (ValueError, TypeError, AttributeError):
            n = 0
        if n <= 0 or self.command not in ("POST", "PUT"):
            return
        got = 0
        try:
            self.wfile.flush()
            self.connection.shutdown(1)                    # 1 = SHUT_WR：我這邊講完了（不另外 import socket：這個檔不需要多一種連線的能力）
            self.connection.settimeout(0.3)
            end = time.monotonic() + 3.0
            while got < LINGER_BYTES and time.monotonic() < end:
                part = self.connection.recv(65536)
                if not part:
                    break
                got += len(part)
        except OSError:
            pass
        self.server.drained = getattr(self.server, "drained", 0) + got          # 測試看：真的有把沒讀的讀掉

    def _json(self, data, code=200):
        self._send(code, json.dumps(data, ensure_ascii=False, separators=(",", ":")), "application/json; charset=utf-8")

    # -------------------------------------------------------- 檢查
    def _host_ok(self) -> bool:
        port = self.server.server_address[1]
        return self.headers.get("Host", "") in (f"127.0.0.1:{port}", f"localhost:{port}")

    def _same(self, given) -> bool:
        return isinstance(given, str) and hmac.compare_digest(given.encode("utf-8"), self.st.key.encode("utf-8"))

    def _key_ok(self) -> bool:
        return self._same(self.headers.get("X-Daybook-Key", ""))

    def _cookie_key(self) -> str:
        try:
            c = SimpleCookie(self.headers.get("Cookie", ""))
            return c["dk"].value if "dk" in c else ""
        except Exception:  # noqa: BLE001
            return ""

    # -------------------------------------------------------- GET
    def do_GET(self):  # noqa: N802
        if not self._host_ok():
            return self._send(403, "forbidden")
        url = urlsplit(self.path)
        path = unquote(url.path)
        if path.startswith("/api/"):
            return self._api_get(path, parse_qs(url.query))
        if path in ("/", "/index.html"):
            return self._index(parse_qs(url.query))
        return self._static(path)

    do_HEAD = do_GET  # noqa: N815

    def _index(self, query):
        given = (query.get("k") or [""])[0] or self._cookie_key()
        if not self._same(given):
            return self._send(403, "<!doctype html><meta charset=utf-8><title>Daybook</title>"
                                   "<p>請從 Daybook 的圖示打開。這一頁不能直接用網址開。</p>", "text/html; charset=utf-8")
        try:
            with open(os.path.join(DOCS, "index.html"), encoding="utf-8") as f:
                html = f.read()
        except OSError:
            return self._send(500, "找不到 docs/index.html：Daybook 的資料夾不完整，請重新下載或更新。")
        self._send(200, html.replace(PLACEHOLDER, self.st.key).replace(UI_PLACEHOLDER, escape(json.dumps(self.st.ui(), ensure_ascii=False), quote=True)), TYPES[".html"],
                   {"Set-Cookie": f"dk={self.st.key}; Path=/; HttpOnly; SameSite=Strict"})

    def _static(self, path):
        rel = path.lstrip("/")
        if "\x00" in rel or "\\" in rel or ":" in rel:
            return self._send(404, "not found")
        ext = os.path.splitext(rel)[1].lower()
        base = os.path.realpath(DOCS)
        full = os.path.realpath(os.path.join(base, rel))
        if ext not in TYPES or rel in self.blocked or not full.startswith(base + os.sep) or not os.path.isfile(full):
            return self._send(404, "not found")
        with open(full, "rb") as f:
            self._send(200, f.read(), TYPES[ext])

    def _api_get(self, path, query):
        if not self._key_ok():
            return self._json({"error": "key"}, 403)
        st = self.st
        if path == "/api/items":
            st.last_alive = time.time()
            with st.lock:
                return self._json({"items": st.store.all(), "rev": st.store.rev, "device": st.store.device, "info": st.info()})
        if path == "/api/changes":
            try:
                rev = int((query.get("rev") or ["0"])[0])
            except ValueError:
                rev = 0
            st.last_alive = time.time()
            with st.lock:
                if st.store.refresh():
                    st.changed()
                go = st.go
                st.go = {}
                if st.on_focus:
                    try:
                        go = st.on_focus() or go
                    except Exception:  # noqa: BLE001
                        pass
                return self._json({"items": st.store.since(rev), "rev": st.store.rev, "info": st.info(), "go": go or None})
        if path in ("/api/pic", "/api/background"):
            if path == "/api/pic":
                full = st.store.pic_path((query.get("id") or [""])[0], bool(query.get("s")))
            else:
                full = background_path()
            return self._file(full)
        if path == "/api/art":
            return self._json({"items": st.album.items(), "rev": st.album.rev})
        if path == "/api/art-pic":
            return self._file(st.album.path((query.get("id") or [""])[0], bool(query.get("s"))))
        if path == "/api/photos":
            return self._json(st.store.photos())
        if path == "/api/files":
            return self._json(files.space(st.store.folder, st.store.files_used()))
        if path == "/api/file":
            fid = (query.get("id") or [""])[0]
            full = files.find(st.store.folder, fid) if fid in st.store.files_used() and not files.is_link(st.store.folder, fid) else ""
            try:
                return self._pour(open(full, "rb"), full) if full else self._json({"error": "none"}, 404)
            except OSError:
                return self._json({"error": "none"}, 404)
        if path == "/api/magic":                               # Magic Tool 裡這個樣品的步驟（只讀這台電腦上的檔）
            return self._json({"steps": magic.steps((query.get("tag") or [""])[0])})
        if path == "/api/tallomi":                             # 使用者自己的 Tallomi 的行程：畫面開著時幾秒問一次，只看幾個小檔有沒有變
            return self._json(self._outer((query.get("sig") or [""])[0]))
        if path == "/api/phone":
            return self._json(st.phone.info() if st.phone else {})
        if path == "/api/ping":
            return self._json({"app": "daybook", "version": __version__})
        return self._json({"error": "not found"}, 404)

    def _outer(self, sig) -> dict:
        got = tallomi.read()
        if not got:
            return {"sig": ""}
        if sig != got["sig"]:                                  # 他剛在 Tallomi 打開：我們的也馬上放過去，不用等下一次改東西
            tallomi.write(self.st.store, bool(self.st.phone and self.st.phone.on))
        out = {"sig": got["sig"], "rev": self.st.store.rev, "go": tallomi.take() or None}
        return out if sig == got["sig"] else dict(got, **out)

    def _file(self, full):
        try:
            with open(full, "rb") as f:
                return self._send(200, f.read(), "image/jpeg")
        except OSError:
            return self._json({"error": "none"}, 404)

    def _pic(self, pid, small):
        return self._file(self.st.store.pic_path(pid, small))

    def _pour(self, f, full):
        """一個附檔的內容。邊讀邊送，不會整個放進記憶體。"""
        with f:
            size = os.fstat(f.fileno()).st_size
            if size > files.MAX_BYTES:
                return self._json({"error": "too large", "say": "這個檔超過 200 MB，只能在電腦上看。"}, 413)
            mark = files.ver(full)
            self.send_response(200)
            for k, v in (("Content-Type", "application/octet-stream"), ("Content-Length", str(size)), ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff"),
                         ("Content-Disposition", "attachment"), ("Cross-Origin-Resource-Policy", "same-origin"), ("X-Daybook-Ver", mark)):
                self.send_header(k, v)
            self.end_headers()
            while size > 0 and self.command != "HEAD":
                part = f.read(min(files.CHUNK, size))
                if not part:
                    self.close_connection = True                # 送到一半檔變短了：斷掉，收的人會當作沒拿完
                    break
                self.wfile.write(part)
                size -= len(part)

    def _raw(self, save, fid=""):
        """請求的內容就是一個檔（不是 JSON）：邊收邊存，不會整個放進記憶體。"""
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = 0
        if n > files.MAX_BYTES:
            return self._json({"error": "too large", "say": "檔案太大了，一個最多 200 MB。"}, 413)
        if n <= 0:
            return self._json({"error": "empty", "say": "這個檔是空的。"}, 400)
        try:
            return self._json(save(unquote(self.headers.get("X-Daybook-Name", ""))[:400], self.rfile, n, fid))
        except files.Bad as e:
            return self._json({"error": "file", "say": str(e)}, 400)
        except OSError as e:
            return self._json({"error": "disk", "say": f"存不進資料夾：{e.strerror or e}"}, 500)

    # -------------------------------------------------------- POST
    def _body(self, limit):
        """請求的 JSON（一定是 dict）；太大、看不懂 → 已經回了錯誤，回傳 None。"""
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = -1
        if n < 0 or n > limit:
            return self._json({"error": "too large"}, 413)
        raw = self.rfile.read(n) if n else b""
        try:
            body = json.loads(raw.decode("utf-8")) if raw.strip() else {}
        except (ValueError, UnicodeDecodeError):
            body = None
        if not isinstance(body, dict):
            return self._json({"error": "bad json"}, 400)
        return body

    def do_POST(self):  # noqa: N802
        if not self._host_ok():
            return self._send(403, "forbidden")
        if not self._key_ok():
            return self._json({"error": "key"}, 403)
        path = urlsplit(self.path).path
        if path == "/api/file":
            return self._raw(lambda *a: files.save(self.st.store.folder, *a, total=""), self.headers.get("X-Daybook-Id", ""))
        body = self._body(MAX_TEMPLATE if path == "/api/template" else MAX_BODY)
        if body is None:
            return None
        st = self.st
        if path == "/api/put":
            items = body.get("items")
            if not isinstance(items, list) or len(items) > MAX_ITEMS:
                return self._json({"error": "items"}, 400)
            try:
                with st.lock:
                    applied = st.store.put(items)
                    rev = st.store.rev
            except OSError as e:
                return self._json({"error": f"寫不進資料夾：{e.strerror or e}"}, 500)
            if applied:
                st.changed()
            return self._json({"rev": rev, "applied": len(applied)})
        if path == "/api/background-run":
            st.set_background(body.get("on"))
            return self._json({"info": st.info()})
        if path == "/api/open-in":                             # 用別的 Yeep 軟體打開這個樣品（只傳編號）
            return self._json({"ok": hub.open_in(body.get("app"), body.get("sample"))})
        if path == "/api/tallomi":                             # 請 Tallomi 打開哪一天、或帶名字去「記一筆」
            return self._json({"how": tallomi.ask(body.get("date"), body.get("name"))})
        if path == "/api/photos":                              # 刪掉沒有人用的（使用者選的那幾張）
            try:
                n = st.store.drop_photos(body.get("ids"))
            except OSError as e:
                return self._json({"error": f"刪不掉：{e.strerror or e}"}, 500)
            return self._json(dict(st.store.photos(), dropped=n))
        if path == "/api/files":                               # 刪掉沒有人用的（使用者選的那幾個）
            try:
                st.store.refresh()                             # 別台電腦剛寫的日誌可能正在用
                n = files.drop(st.store.folder, body.get("ids"), st.store.files_used())
            except OSError as e:
                return self._json({"error": f"刪不掉：{e.strerror or e}"}, 500)
            return self._json(dict(files.space(st.store.folder, st.store.files_used()), dropped=n))
        if path == "/api/file-open":
            return self._json(files.open_with(st.store.folder, body.get("id"), st.start_file, body.get("how") == "folder"))
        if path == "/api/open-link":
            url = body.get("url")
            if not (isinstance(url, str) and len(url) <= 4000 and re.match(r"https?://[^\s/\"'<>]+", url, re.I) and not re.search(r"[\x00-\x20\"<>]", url)):
                return self._json({"ok": False}, 400)
            try:
                return self._json({"ok": bool(st.open_link(url))})
            except Exception:  # noqa: BLE001 — 沒有預設瀏覽器
                return self._json({"ok": False})
        if path == "/api/file-link":
            chosen = st.pick_file()
            if chosen is None:
                return self._json({"say": "跳不出選檔案的視窗。請改用「複製一份進來」。"})
            try:
                return self._json({"file": files.link(st.store.folder, chosen)} if chosen else {})
            except files.Bad as e:
                return self._json({"say": str(e)})
            except OSError as e:
                return self._json({"say": f"讀不到這個檔：{e.strerror or e}"})
        if path == "/api/pptx":
            try:
                data, count = slides.build(st.store, body.get("from"), body.get("to"), body.get("tag"), body.get("ids"), bool(body.get("week")),
                                           steps=magic.steps(body.get("tag")) if body.get("steps") else None,
                                           look=template.current() if body.get("look") else None, use=st.ui().get("use", "lab"))
            except (OSError, ValueError) as e:
                return self._json({"error": f"簡報做不出來：{e}"}, 500)
            return self._send(200, data, slides.TYPE, {"X-Daybook-Notes": str(count)})
        if path == "/api/pptx-lit":                            # 一篇文獻三頁（v0.30.0）：字是畫面照筆記排好送來的；圖只能是那一篇自己附的截圖
            it = st.store.map.get(body.get("id")) if isinstance(body.get("id"), str) else None
            if not it or it.get("x") or it.get("t") != "page" or not re.match(r"^lit[0-9a-z]{16}$", it["id"]):
                return self._json({"error": "找不到這一篇"}, 404)
            shots = {}
            for f in it.get("files") or []:
                if os.path.splitext(f.get("n") or "")[1].lower() in (".jpg", ".jpeg", ".png") and not files.is_link(st.store.folder, f["id"]):
                    full = files.find(st.store.folder, f["id"])
                    if full:
                        shots[f["id"]] = full
            try:
                data = slides.build_pages(body.get("pages"), shots, it.get("title") or "", look=template.current() if body.get("look") else None)
            except (OSError, ValueError) as e:
                return self._json({"error": f"簡報做不出來：{e}"}, 500)
            return self._send(200, data, slides.TYPE)
        if path == "/api/template":                            # 簡報的範本：{name, data}；沒有 data → 不用了
            try:
                st.set_template(body.get("name"), base64.b64decode(body.get("data") or "", validate=True))
            except template.Bad as e:
                return self._json({"error": str(e)})       # 選到不能用的檔：不是程式出錯，把原因給人看
            except (ValueError, TypeError):
                return self._json({"error": "template"}, 400)
            except OSError as e:
                return self._json({"error": f"存不下來：{e.strerror or e}"}, 500)
            return self._json({"info": st.info()})
        if path == "/api/prefs":
            return self._json({}) if st.set_ui(body.get("k"), body.get("v")) else self._json({"error": "prefs"}, 400)
        if path in ("/api/art", "/api/art-pic"):
            try:
                if path == "/api/art":
                    st.album.put(body.get("items"))
                    return self._json({"rev": st.album.rev})
                ok = st.album.put_pic(body.get("id"), base64.b64decode(body.get("full") or "", validate=True), base64.b64decode(body.get("thumb") or "", validate=True))
            except (ValueError, TypeError):
                ok = False
            except OSError as e:
                return self._json({"error": f"照片存不下來：{e.strerror or e}"}, 500)
            return self._json({}) if ok else self._json({"error": "pic"}, 400)
        if path in ("/api/pic", "/api/background"):
            try:
                full = base64.b64decode(body.get("full") or "", validate=True)
                if path == "/api/pic":
                    ok = st.store.put_pic(body.get("id"), full, base64.b64decode(body.get("thumb") or "", validate=True))
                elif not full:                                 # 拿掉背景
                    ok = True
                    if os.path.exists(background_path()):
                        os.remove(background_path())
                else:
                    ok = full.startswith(b"\xff\xd8\xff")
                    if ok:
                        write_once(background_path(), full, replace=True)
            except (ValueError, TypeError):
                ok = False
            except OSError as e:
                return self._json({"error": f"寫不進資料夾：{e.strerror or e}"}, 500)
            return self._json({}) if ok else self._json({"error": "pic"}, 400)
        win = body.get("w")
        win = win[:24] if isinstance(win, str) and win else "w"
        if path == "/api/alive":
            with st.lock:
                if win in st.gone and time.time() - st.gone[win] < 3:      # 和「要關了」同時送出、晚一步才處理到的：不算還開著（不然關掉視窗後程式要等十分鐘才結束）
                    return self._json({"rev": st.store.rev})
                st.last_alive = time.time()
                if len(st.windows) < 50 or win in st.windows:
                    st.windows[win] = st.last_alive
            return self._json({"rev": st.store.rev, "art": st.album.rev})           # 手機剛同步進來的：畫面看到數字變大就來拿
        if path == "/api/phone":
            return self._json(st.phone.do(body.get("do"), body.get("id")) if st.phone else {})
        if path == "/api/bye":
            with st.lock:
                st.windows.pop(win, None)
                st.bye = time.time()
                st.gone = {win: st.bye}
            return self._json({})
        if path == "/api/raise":
            st.raise_window = True
            return self._json({})
        if path == "/api/open-folder":
            return self._json({"ok": bool(st.open_folder(st.store.folder))})
        if path == "/api/pick-folder":
            chosen = st.pick()
            if chosen is None:
                return self._json({"error": "跳不出選資料夾的視窗。請改用 python.org 或 Anaconda 的 Python 打開 Daybook 再試。"})
            if not chosen:
                return self._json({"changed": False, "info": st.info()})
            return self._json(st.move_data(chosen))
        if path == "/api/reset-folder":
            return self._json(st.move_data(paths.default_data_dir()))
        return self._json({"error": "not found"}, 404)


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def server_bind(self):
        """不要查「127.0.0.1 叫什麼名字」：內建的做法會去問 DNS，有的電腦（Mac、公司網路）一問就卡半分鐘，Daybook 會很久才打開。"""
        socketserver.TCPServer.server_bind(self)
        self.server_name = "127.0.0.1"
        self.server_port = self.server_address[1]

    def handle_error(self, request, client_address):     # 視窗關掉時連線斷掉是正常的：不印一大串
        pass


def serve(state: State, port=0, poll=0.5) -> ThreadingHTTPServer:
    """開始聽 127.0.0.1（port = 0：系統挑一個空的埠）。回傳伺服器；已經在背景跑了。"""
    srv = Server(("127.0.0.1", port), Handler)
    srv.state = state
    threading.Thread(target=srv.serve_forever, args=(poll,), name="daybook-server", daemon=True).start()
    return srv
