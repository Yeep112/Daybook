"""手機同步：使用者自己的手機經過自己的 Tailscale 連到這台電腦（預設關；在「設定 → 手機同步」打開才有）。

和電腦視窗用的伺服器（server.py）分開：另一個埠（48788）、另一組檢查、只給下面這幾樣。
  - 聽 127.0.0.1：真正讓手機連進來的是 `tailscale serve`（tailnet.py），只有同一個 Tailscale 帳號的裝置連得到。
  - 就算在同一個 Tailscale 裡，也要配對過才拿得到資料：電腦上按「產生配對碼」（8 位數、5 分鐘、用一次、錯 5 次作廢），
    手機輸入後拿到一把自己的鑰匙；電腦只存它的雜湊值（settings.json），隨時可以移除某一支。
  - Host 要是 *.ts.net（或這台電腦自己）；請求要帶自訂標頭，別的網頁加不了。
  - 不用配對就拿得到的只有畫面的檔案（和公開網站上那一份一樣，裡面沒有任何人的資料）。

  GET  /、畫面的檔案、sw.js                 手機加到主畫面、離線能開
  POST /sync/pair {code, name}              → {token}
  POST /sync/run  {epoch, rev, items, tal}  手機改過的送進來、把手機沒有的帶回去（tal：Tallomi 的行程，有連著才有）
  POST /sync/have {ids}                     → {missing}：電腦還沒有哪幾張照片
  GET／POST /sync/pic                       照片
  POST /sync/art  {epoch, rev, items, ids}  背景和頭像的清單 → {epoch, rev, items, have: {id: 大小}}：ids 裡電腦真的有原檔的
  GET／POST /sync/art-pic                   背景和頭像的照片（手機只拿今天要用的；在手機上放的送過來）
  POST /sync/same {pics: {id: sha256}, files: {id: sha256}}   → {same}：電腦上有一模一樣的（手機要拿掉自己那份之前問）
  POST /sync/files {ids}                    → {have: {id: 哪一版}}：附檔，電腦上有哪些
  GET／POST /sync/file                      附檔；只給還有日誌、記事在用的，電腦上的路徑不會送出去
"""
from __future__ import annotations

import base64
import hashlib
import os
import re
import secrets
import socket
import threading
import time
from urllib.parse import parse_qs, unquote, urlsplit

from . import album, autostart, files, paths, server, tailnet, tallomi
from .store import clean, made_apart, newer, spare, spare_id, tick_merge, ver, words

PORT = 48788
CODE_TTL, MAX_WRONG, MAX_DEVICES = 300, 5, 10
SYNC_PLACEHOLDER = "__DAYBOOK_SYNC__"
_LINK = re.compile(r"^https://login\.tailscale\.com/")


def local_port() -> int:
    try:
        return int(os.environ.get("DAYBOOK_PHONE_PORT") or PORT)
    except ValueError:
        return PORT


def _hash(token) -> str:
    return hashlib.sha256(str(token).encode("utf-8")).hexdigest()


def spares(store, items, base, now_ms) -> list:
    """手機送來的和電腦現在的「都從同一版改過、字不一樣」→ 沒被留下的那一版做成副本，字不會不見。
    base：手機上次看到電腦那邊是哪一版（id → "時間|誰改的"）；沒有 base（第一次配對）就照平常合併。"""
    out = []
    for raw in items:
        new = clean(raw)
        cur = store.map.get(new["id"]) if new else None
        seen = base.get(new["id"]) if new else None
        if not cur or ver(new) == ver(cur) or not (seen != ver(cur) if isinstance(seen, str) else made_apart(new, cur)):
            continue
        lost = cur if newer(new, cur) else new
        kept = new if lost is cur else cur
        if not words(lost) or words(lost) == words(kept) or store.map.get(spare_id(lost), {}).get("x"):      # 最後那個：處理過了（打勾合過、副本刪掉了），重送也不再做一次
            continue
        out += tick_merge(lost, kept, now_ms, store.device) or [spare(lost, now_ms, store.device)]      # 只差清單的打勾：兩邊勾的都算，不用多一份（v0.49.0）
    return out


class Phone:
    def __init__(self, state, net=tailnet, auto=autostart, clock=time.time):
        self.state, self.net, self.auto, self.clock = state, net, auto, clock
        self.srv = None
        self.problem = ""
        self.link = ""
        self._code = None                        # {"code", "until", "wrong"}
        self._last_try = 0.0
        self._lock = threading.RLock()

    # ------------------------------------------------------------ 設定
    @property
    def conf(self) -> dict:
        got = self.state.settings.get("phone")
        return got if isinstance(got, dict) else {}

    def _save(self, **changes):
        with self.state.lock:
            self.state.settings["phone"] = dict(self.conf, **changes)
            paths.save_settings(self.state.settings)

    @property
    def on(self) -> bool:
        return bool(self.conf.get("on"))

    def devices(self) -> list:
        return [d for d in self.conf.get("devices") or [] if isinstance(d, dict) and d.get("id") and d.get("hash")]

    # ------------------------------------------------------------ 開、關
    def start(self) -> bool:
        """開始聽（程式一打開、或剛按下「打開」）。埠被占用 → problem 有原因。"""
        with self._lock:
            if self.srv:
                return True
            try:
                self.srv = PhoneServer(("127.0.0.1", local_port()), PhoneHandler)
            except OSError:
                self.problem = f"手機同步用的埠（{local_port()}）被別的程式占用了，手機現在連不進來。重新開機通常就好了。"
                return False
            self.srv.phone = self
            self.srv.state = self.state
            threading.Thread(target=self.srv.serve_forever, args=(0.5,), name="daybook-phone", daemon=True).start()
            self.problem = ""
            return True

    def stop(self):
        with self._lock:
            srv, self.srv = self.srv, None
        if srv:
            srv.shutdown()
            srv.server_close()

    def port(self) -> int:
        return self.srv.server_address[1] if self.srv else local_port()

    def turn_on(self) -> dict:
        self.link = ""
        if not self.start():
            return self.info()
        got = self.net.turn_on(self.port())
        if got.get("error"):
            self.problem, self.link = got["error"], got.get("link", "")
            if not self.on:
                self.stop()
            return self.info()
        self.problem = ""
        self._save(on=True, url=got["url"])
        self.state.sync_autostart()
        return self.info()

    def turn_off(self) -> dict:
        """關掉：手機連不進來、不再自動在背景開。已經配對的留著（再打開不用重新配對）。"""
        port = self.port()
        self._save(on=False)
        self._code = None
        ok = self.net.turn_off(port)
        self.state.sync_autostart()
        self.stop()
        self.problem = "" if ok else "Daybook 已經不收手機的連線了，但 Tailscale 那邊的設定沒有拿掉（不影響安全）。"
        self.link = ""
        return self.info()

    # ------------------------------------------------------------ 配對
    def new_code(self) -> dict:
        with self._lock:
            self._code = {"code": f"{secrets.randbelow(10 ** 8):08d}", "until": self.clock() + CODE_TTL, "wrong": 0}
        return self.info()

    def pair(self, code, name):
        """(鑰匙, "") 或 (None, 白話原因)。"""
        with self._lock:
            now, c = self.clock(), self._code
            if now - self._last_try < 1:
                return None, "太快了，等一秒再試"
            self._last_try = now
            if not c or c["until"] < now:
                self._code = None
                return None, "沒有有效的配對碼。請在電腦的 Daybook「設定 → 手機同步」按「產生配對碼」。"
            digits = "".join(ch for ch in str(code or "")[:40] if ch in "0123456789")
            if not secrets.compare_digest(digits, c["code"]):
                c["wrong"] += 1
                if c["wrong"] >= MAX_WRONG:
                    self._code = None
                    return None, "錯太多次，這組配對碼作廢了。請在電腦上重新產生。"
                return None, f"配對碼不對（還能試 {MAX_WRONG - c['wrong']} 次）"
            self._code = None
            token = secrets.token_urlsafe(32)
            day = time.strftime("%Y-%m-%d", time.localtime(now))
            one = {"id": secrets.token_hex(4), "name": str(name or "").strip()[:30] or "手機", "hash": _hash(token), "since": day, "seen": int(now)}
            self._save(devices=(self.devices() + [one])[-MAX_DEVICES:])
            return token, ""

    def check(self, token):
        if not isinstance(token, str) or not 20 <= len(token) <= 200:
            return None
        h = _hash(token)
        return next((d for d in self.devices() if secrets.compare_digest(d["hash"], h)), None)

    def touch(self, dev):
        """記下這支上次同步的時間（一分鐘最多寫一次檔）。"""
        now = int(self.clock())
        if now - int(dev.get("seen") or 0) >= 60:
            self._save(devices=[dict(d, seen=now) if d["id"] == dev["id"] else d for d in self.devices()])

    def remove(self, did) -> dict:
        self._save(devices=[d for d in self.devices() if d["id"] != did])
        return self.info()

    def info(self) -> dict:
        c = self._code if self._code and self._code["until"] > self.clock() else None
        return {"on": self.on, "url": self.conf.get("url", "") if self.on else "", "problem": self.problem, "link": self.link,
                "code": c["code"] if c else "", "left": int(c["until"] - self.clock()) if c else 0, "auto": self.auto.supported(),
                "devices": [{k: d.get(k) for k in ("id", "name", "since", "seen")} for d in self.devices()]}

    def do(self, what, did="", opener=None) -> dict:
        """電腦視窗的「設定 → 手機同步」。"""
        if what == "on":
            return self.turn_on()
        if what == "off":
            return self.turn_off()
        if what == "code" and self.on:
            return self.new_code()
        if what == "remove":
            return self.remove(did)
        if what == "link" and _LINK.match(self.link):          # 使用者按「打開網頁」：只開 Tailscale 自己給的同意頁
            import webbrowser
            (opener or webbrowser.open)(self.link)
        return self.info()

    # ------------------------------------------------------------ 同步
    def sync(self, body) -> dict:
        st = self.state
        items = body.get("items")
        if not isinstance(items, list) or len(items) > server.MAX_ITEMS:
            raise ValueError("items")
        base = body.get("base") if isinstance(body.get("base"), dict) else {}
        with st.lock:
            changed = bool(st.store.refresh())                 # 別台電腦（同步資料夾）剛帶進來的，手機也一起拿到
            spare = spares(st.store, items, base, int(self.clock() * 1000))
            changed = bool(st.store.put(items + spare)) or changed
            rev = body.get("rev")
            same = body.get("epoch") == st.store.epoch and isinstance(rev, int) and 0 <= rev <= st.store.rev
            out = {"epoch": st.store.epoch, "rev": st.store.rev, "full": not same, "items": st.store.since(rev) if same else st.store.all(),
                   "art": st.album.epoch + "|" + str(st.album.rev)}                  # 背景和頭像有沒有變：沒變手機就不用再問一次
        if isinstance(body.get("tal"), str):                   # Tallomi 的行程（tallomi.py）：手機說它有的是哪一份，不一樣才給；沒有連著 → sig 是空的，手機就清掉
            tal = tallomi.read() or {"sig": ""}
            if tal["sig"] != body["tal"]:
                out["tal"] = tal
        if changed:
            st.changed()
        return out


class PhoneServer(server.Server):
    allow_reuse_address = os.name != "nt"                      # Windows 的這個選項會讓兩個程式同時聽同一個埠

    def server_bind(self):
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class PhoneHandler(server.Handler):
    blocked = ()                                               # 手機要 sw.js（離線打得開）

    @property
    def phone(self) -> Phone:
        return self.server.phone

    def _host_ok(self) -> bool:
        host = self.headers.get("Host", "").lower()
        host = re.sub(r":\d+$", "", host)
        return host.endswith(".ts.net") or host in ("127.0.0.1", "localhost")

    def _device(self):
        return self.phone.check(self.headers.get("X-Daybook-Phone", ""))

    def _index(self, query):
        try:
            with open(os.path.join(server.DOCS, "index.html"), encoding="utf-8") as f:
                html = f.read()
        except OSError:
            return self._send(500, "找不到 docs/index.html")
        return self._send(200, html.replace(SYNC_PLACEHOLDER, "1"), server.TYPES[".html"])

    def do_GET(self):  # noqa: N802
        if not self._host_ok():
            return self._send(403, "forbidden")
        url = urlsplit(self.path)
        path = unquote(url.path)
        if path in ("/", "/index.html"):
            return self._index({})
        if path == "/sync/pic":
            if not self._device():
                return self._json({"error": "pair"}, 403)
            q = parse_qs(url.query)
            return self._pic((q.get("id") or [""])[0], bool(q.get("s")))
        if path == "/sync/art-pic":
            if not self._device():
                return self._json({"error": "pair"}, 403)
            q = parse_qs(url.query)
            pid = (q.get("id") or [""])[0]
            return self._file("" if (self.st.album.book.get(pid) or {}).get("f") else self.st.album.path(pid, bool(q.get("s"))))      # 會動的不給
        if path == "/sync/file":
            if not self._device():
                return self._json({"error": "pair"}, 403)
            return self._give((parse_qs(url.query).get("id") or [""])[0])
        if path.startswith(("/sync/", "/api/")):
            return self._json({"error": "not found"}, 404)
        return self._static(path)

    do_HEAD = do_GET  # noqa: N815

    def _give(self, fid):
        """一個附檔 → 手機。邊讀邊送。"""
        store = self.st.store
        full = files.find(store.folder, fid) if fid in store.files_used() else ""
        try:
            f = open(full, "rb") if full else None
        except OSError:
            f = None
        if f is None:
            return self._json({"error": "none", "say": "電腦上找不到這個檔：可能搬走了，或還沒同步到這台電腦。"}, 404)
        return self._pour(f, full)

    def do_POST(self):  # noqa: N802
        if not self._host_ok():
            return self._send(403, "forbidden")
        path = urlsplit(self.path).path
        dev = self._device()
        if path != "/sync/pair" and not dev:
            return self._json({"error": "pair"}, 403)
        if path == "/sync/pair" and not self.headers.get("X-Daybook-Phone"):        # 別的網頁加不了自訂標頭
            return self._json({"error": "header"}, 403)
        if path == "/sync/file":
            fid, st = self.headers.get("X-Daybook-Id", ""), self.st
            if fid not in st.store.files_used():               # 那一筆剛在電腦上刪掉了：不用收
                return self._json({"error": "unused", "skip": 1}, 409)
            return self._raw(lambda *a: files.save(st.store.folder, *a, total=self.headers.get("X-Daybook-Sum") or None), fid)
        body = self._body(server.MAX_BODY if dev else 2000)
        if body is None:
            return None
        if path == "/sync/pair":
            token, why = self.phone.pair(body.get("code"), body.get("name"))
            return self._json({"token": token}) if token else self._json({"error": "code", "say": why}, 400)
        self.phone.touch(dev)
        store = self.st.store
        try:
            if path == "/sync/run":
                return self._json(self.phone.sync(body))
            if path == "/sync/art":
                al, rev = self.st.album, body.get("rev")
                al.put(album.shared(body.get("items")))
                same = body.get("epoch") == al.epoch and isinstance(rev, int) and 0 < rev <= al.rev
                ids = [i for i in (body.get("ids") if isinstance(body.get("ids"), list) else [])[:1000] if isinstance(i, str)]
                return self._json({"epoch": al.epoch, "rev": al.rev, "items": album.shared(al.items(rev if same else 0)), "have": al.sizes(ids)})
            if path == "/sync/art-pic":
                ok = self.st.album.put_pic(body.get("id"), base64.b64decode(body.get("full") or "", validate=True), base64.b64decode(body.get("thumb") or "", validate=True))
                return self._json({}) if ok else self._json({"error": "pic", "say": "這張照片電腦沒有收下。"}, 400)
            if path == "/sync/have":
                ids = [i for i in (body.get("ids") if isinstance(body.get("ids"), list) else [])[:20000] if isinstance(i, str)]
                return self._json({"missing": [i for i in ids if store.pic_path(i) and not os.path.exists(store.pic_path(i))]})
            if path == "/sync/files":
                ids = [i for i in (body.get("ids") if isinstance(body.get("ids"), list) else [])[:20000] if isinstance(i, str)]
                return self._json({"have": files.have(store.folder, ids)})
            if path == "/sync/same":
                got = body.get("pics") if isinstance(body.get("pics"), dict) else {}
                same = [i for i, h in list(got.items())[:500] if store.pic_path(i) and os.path.exists(store.pic_path(i)) and files.digest(store.pic_path(i)) == h]
                docs, used = body.get("files") if isinstance(body.get("files"), dict) else {}, store.files_used()
                for i, h in list(docs.items())[:100]:
                    p = files.find(store.folder, i) if i in used else ""
                    if p and files.digest(p) == h:
                        same.append(i)
                return self._json({"same": same})
            if path == "/sync/pic":
                ok = store.put_pic(body.get("id"), base64.b64decode(body.get("full") or "", validate=True), base64.b64decode(body.get("thumb") or "", validate=True))
                return self._json({}) if ok else self._json({"error": "pic"}, 400)
        except (ValueError, TypeError):
            return self._json({"error": "bad"}, 400)
        except OSError as e:
            return self._json({"error": "disk", "say": f"電腦寫不進資料夾：{e.strerror or e}"}, 500)
        return self._json({"error": "not found"}, 404)
