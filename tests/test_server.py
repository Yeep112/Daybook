"""電腦版的小伺服器：只給這台電腦上 Daybook 自己的視窗用；別的網頁、別的程式拿不到資料。"""
import base64
import http.client
import json
import os
import re
import time
import unittest
from unittest import mock

from daybook import ROOT, paths, server
from daybook.store import Store
from tests.helpers import tmpdir, todo


class ServerCase(unittest.TestCase):
    def setUp(self):
        self.home = tmpdir(self, "home")
        self._env = os.environ.get("DAYBOOK_HOME")
        os.environ["DAYBOOK_HOME"] = self.home
        self.addCleanup(self._restore_env)
        self.picked = []
        self.opened = []
        self.settings = {"device": "pc-test"}
        store = Store(paths.data_dir(self.settings), "pc-test").load()
        self.state = server.State(store, self.settings, pick=lambda: self.picked.pop(0), open_folder=lambda p: self.opened.append(p) or True)
        self.changes = []
        self.state.on_change = lambda: self.changes.append(1)
        self.srv = server.serve(self.state, poll=0.02)
        self.port = self.srv.server_address[1]
        self.addCleanup(self._stop)

    def _restore_env(self):
        if self._env is None:
            os.environ.pop("DAYBOOK_HOME", None)
        else:
            os.environ["DAYBOOK_HOME"] = self._env

    def _stop(self):
        self.srv.shutdown()
        self.srv.server_close()

    def req(self, method, path, body=None, key=True, headers=None, raw=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        hdr = {}
        if key:
            hdr["X-Daybook-Key"] = self.state.key if key is True else key
        data = raw
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            hdr["Content-Type"] = "application/json"
        hdr.update(headers or {})
        try:
            conn.request(method, path, body=data, headers=hdr)
            r = conn.getresponse()
            text = r.read().decode("utf-8", "replace")
            return r.status, text, dict((k.lower(), v) for k, v in r.getheaders())
        finally:
            conn.close()

    def api(self, method, path, body=None, **kw):
        code, text, _ = self.req(method, path, body, **kw)
        return code, json.loads(text)


class PageTest(ServerCase):
    def test_page_needs_the_key_and_gets_it_filled_in(self):
        code, html, hdr = self.req("GET", f"/?k={self.state.key}", key=False)
        self.assertEqual(code, 200)
        self.assertIn(f'content="{self.state.key}"', html)
        self.assertNotIn(server.PLACEHOLDER, html)
        self.assertIn("HttpOnly", hdr["set-cookie"])
        self.assertIn("SameSite=Strict", hdr["set-cookie"])
        self.assertEqual(hdr["cache-control"], "no-store")
        self.assertEqual(hdr["x-content-type-options"], "nosniff")
        self.assertEqual(hdr["x-frame-options"], "DENY")

    def test_page_without_or_with_wrong_key_is_refused(self):
        for path in ("/", "/index.html", "/?k=wrong", "/?k="):
            code, html, _ = self.req("GET", path, key=False)
            self.assertEqual(code, 403, path)
            self.assertNotIn(self.state.key, html)

    def test_reload_works_with_the_cookie(self):
        code, html, _ = self.req("GET", "/", key=False, headers={"Cookie": f"dk={self.state.key}"})
        self.assertEqual(code, 200)
        self.assertIn(self.state.key, html)
        self.assertEqual(self.req("GET", "/", key=False, headers={"Cookie": "dk=nope"})[0], 403)

    def test_shipped_index_has_the_placeholder_the_server_replaces(self):
        with open(os.path.join(ROOT, "docs", "index.html"), encoding="utf-8") as f:
            self.assertEqual(f.read().count(server.PLACEHOLDER), 1)

    def test_static_files_the_page_needs(self):
        for name, ctype in (("app.js", "text/javascript"), ("core.js", "text/javascript"), ("store.js", "text/javascript"),
                            ("version.js", "text/javascript"), ("style.css", "text/css"), ("icons/icon-192.png", "image/png"),
                            ("manifest.webmanifest", "application/manifest+json"), ("crop.js", "text/javascript"),
                            ("pdfdraw.mjs", "text/javascript"), ("vendor/pdfjs/pdf.min.mjs", "text/javascript"), ("vendor/pdfjs/pdf.worker.min.mjs", "text/javascript")):
            code, _, hdr = self.req("GET", "/" + name, key=False)
            self.assertEqual(code, 200, name)
            self.assertTrue(hdr["content-type"].startswith(ctype), name)

    def test_a_refused_upload_still_gets_its_answer(self):
        """被擋下來的請求後面還有一大段沒讀的內容時，對方還是要收得到那個錯誤，不能變成「連線中止」。
        （v0.34.0 在使用者的 Windows 上收更新時偶爾 WinError 10053：伺服器回了 403 就直接關掉，還沒讀的內容讓系統把連線重設。）"""
        body = b"x" * (3 * 1024 * 1024)
        for kw in ({"key": "wrong-key"}, {"headers": {"Host": "evil.example"}}):
            with self.subTest(**{k: str(v)[:20] for k, v in kw.items()}):
                before = getattr(self.srv, "drained", 0)
                code, _, hdr = self.req("POST", "/api/file", raw=body, **kw)
                self.assertEqual(code, 403)
                self.assertEqual(hdr.get("connection"), "close")
                end = time.time() + 5                           # 伺服器是先說「講完了」才把剩下的讀掉：等它讀完
                while getattr(self.srv, "drained", 0) - before <= len(body) // 2 and time.time() < end:
                    time.sleep(0.02)
                self.assertGreater(getattr(self.srv, "drained", 0) - before, len(body) // 2, "沒讀的內容要先讀掉再關（不然 Windows 會把連線重設）")

    def test_nothing_else_is_served(self):
        for path in ("/sw.js", "/worklog.md", "/../release.json", "/..%2frelease.json", "/%2e%2e/release.json",
                     "/icons/../../release.json", "/icons/..%5c..%5crelease.json", "/nope.js", "/icons", "/icons/",
                     "//etc/passwd", "/C:/Windows/win.ini", "/app.js%00.png"):
            code, text, _ = self.req("GET", path, key=False)
            self.assertEqual(code, 404, path)
            self.assertNotIn('"version"', text)

    def test_other_host_names_are_refused(self):
        for host in ("evil.example", f"evil.example:{self.port}", "127.0.0.1", f"127.0.0.1.evil.example:{self.port}"):
            self.assertEqual(self.req("GET", "/api/items", headers={"Host": host})[0], 403, host)
            self.assertEqual(self.req("POST", "/api/put", {"items": []}, headers={"Host": host})[0], 403, host)
            self.assertEqual(self.req("GET", f"/?k={self.state.key}", key=False, headers={"Host": host})[0], 403, host)
        self.assertEqual(self.req("GET", "/api/items", headers={"Host": f"localhost:{self.port}"})[0], 200)

    def test_head_gives_headers_without_body(self):
        code, text, hdr = self.req("HEAD", "/app.js", key=False)
        self.assertEqual((code, text), (200, ""))
        self.assertGreater(int(hdr["content-length"]), 1000)


class ApiTest(ServerCase):
    def test_every_api_call_needs_the_key(self):
        for path in ("/api/items", "/api/changes?rev=0", "/api/ping"):
            self.assertEqual(self.req("GET", path, key=False)[0], 403, path)
            self.assertEqual(self.req("GET", path, key="wrong")[0], 403, path)
            self.assertEqual(self.req("GET", path, key=False, headers={"Cookie": f"dk={self.state.key}"})[0], 403, path)   # cookie 不算：別的網頁也帶得出 cookie
        for path in ("/api/put", "/api/alive", "/api/bye", "/api/raise", "/api/open-folder", "/api/pick-folder", "/api/reset-folder"):
            self.assertEqual(self.req("POST", path, {"items": [todo(1)]}, key=False)[0], 403, path)
        self.assertEqual(self.state.store.all(), [])
        self.assertEqual((self.state.bye, self.state.raise_window, self.opened), (0.0, False, []))

    def test_put_then_read_back(self):
        code, res = self.api("POST", "/api/put", {"items": [todo(1, "量 RT #A012", u=10)]})
        self.assertEqual((code, res["applied"]), (200, 1))
        code, got = self.api("GET", "/api/items")
        self.assertEqual([i["text"] for i in got["items"]], ["量 RT #A012"])
        self.assertEqual(got["device"], "pc-test")
        self.assertEqual(got["rev"], res["rev"])
        self.assertEqual(got["info"]["dataDir"], self.state.store.folder)
        self.assertTrue(got["info"]["dataDirIsDefault"])
        self.assertEqual(len(self.changes), 1)

    def test_put_of_nothing_new_does_not_count_as_a_change(self):
        self.api("POST", "/api/put", {"items": [todo(1, u=10)]})
        code, res = self.api("POST", "/api/put", {"items": [todo(1, u=10)]})
        self.assertEqual((code, res["applied"]), (200, 0))
        self.assertEqual(len(self.changes), 1)

    def test_bad_requests(self):
        self.assertEqual(self.api("POST", "/api/put", {"items": "x"})[0], 400)
        self.assertEqual(self.api("POST", "/api/put", {})[0], 400)
        self.assertEqual(self.req("POST", "/api/put", raw=b"{not json", headers={"Content-Type": "application/json"})[0], 400)
        self.assertEqual(self.req("POST", "/api/put", raw=b"[1,2]")[0], 400)
        self.assertEqual(self.req("POST", "/api/put", raw=b"\xff\xfe")[0], 400)
        self.assertEqual(self.api("POST", "/api/nope", {})[0], 404)
        self.assertEqual(self.api("GET", "/api/nope")[0], 404)

    def test_too_large_body_is_refused_without_reading_it(self):
        code, _, _ = self.req("POST", "/api/put", headers={"Content-Length": str(server.MAX_BODY + 1)})
        self.assertEqual(code, 413)
        self.assertEqual(self.req("POST", "/api/put", headers={"Content-Length": "abc"})[0], 413)

    def test_changes_reports_other_devices_and_hub_requests(self):
        _, first = self.api("GET", "/api/items")
        other = Store(self.state.store.folder, "pc-b").load()
        other.put([todo(7, "別台寫的", by="pc-b")])
        self.state.on_focus = lambda: {"date": "2036-01-02"}
        code, res = self.api("GET", f"/api/changes?rev={first['rev']}")
        self.assertEqual([i["text"] for i in res["items"]], ["別台寫的"])
        self.assertEqual(res["go"], {"date": "2036-01-02"})
        self.assertGreater(res["rev"], first["rev"])
        self.state.on_focus = None
        code, res = self.api("GET", f"/api/changes?rev={res['rev']}")
        self.assertEqual((res["items"], res["go"]), ([], None))
        self.assertEqual(self.api("GET", "/api/changes?rev=abc")[0], 200)

    def test_startup_go_is_handed_over_once(self):
        self.state.go = {"tag": "A012"}
        self.assertEqual(self.api("GET", "/api/changes?rev=0")[1]["go"], {"tag": "A012"})
        self.assertIsNone(self.api("GET", "/api/changes?rev=0")[1]["go"])

    def test_alive_bye_raise(self):
        self.assertEqual(self.state.last_alive, 0.0)
        self.api("POST", "/api/alive", {"w": "wa"})
        self.api("POST", "/api/alive", {"w": "wb"})
        self.assertGreater(self.state.last_alive, 0)
        self.assertEqual(sorted(self.state.windows), ["wa", "wb"])
        self.api("POST", "/api/bye", {"w": "wa"})
        self.assertEqual(sorted(self.state.windows), ["wb"])                   # 另一個視窗還開著
        self.assertGreaterEqual(self.state.bye, self.state.last_alive)
        self.api("POST", "/api/bye", {"w": "wb"})
        self.assertEqual(self.state.windows, {})
        self.api("POST", "/api/alive", {"w": "wb"})                             # 和「要關了」同時送出、晚到的：不算還開著
        self.assertEqual(self.state.windows, {})
        self.assertGreaterEqual(self.state.bye, self.state.last_alive)
        self.api("POST", "/api/alive", {})                                      # 沒帶代號的（舊頁面）也算一個
        self.api("POST", "/api/bye", {"w": 5})
        self.assertEqual(self.state.windows, {})
        for i in range(80):                                                    # 亂送也不會越記越多
            self.api("POST", "/api/alive", {"w": f"x{i}"})
        self.assertLessEqual(len(self.state.windows), 50)
        self.api("POST", "/api/raise", {})
        self.assertTrue(self.state.raise_window)

    def test_starting_never_asks_dns_for_a_name(self):
        """內建的 HTTPServer 開始時會 socket.getfqdn（查 DNS）：雲端的 Mac 上卡了 36 秒。Daybook 不查。"""
        import socket
        with mock.patch.object(socket, "getfqdn", side_effect=AssertionError("不該查 DNS")):
            srv = server.serve(self.state, poll=0.02)
            try:
                self.assertEqual(srv.server_name, "127.0.0.1")
                self.assertEqual(srv.server_address[0], "127.0.0.1")
            finally:
                srv.shutdown()
                srv.server_close()

    def test_ping_says_who_it_is(self):
        code, res = self.api("GET", "/api/ping")
        self.assertEqual(res["app"], "daybook")

    def test_open_folder_opens_only_the_data_folder(self):
        code, res = self.api("POST", "/api/open-folder", {"path": "C:\\Windows"})
        self.assertTrue(res["ok"])
        self.assertEqual(self.opened, [self.state.store.folder])


class FolderTest(ServerCase):
    def test_pick_folder_moves_data_and_remembers(self):
        self.api("POST", "/api/put", {"items": [todo(1, "帶著走")]})
        new = os.path.join(tmpdir(self), "Synology", "Daybook")
        self.picked.append(new)
        code, res = self.api("POST", "/api/pick-folder", {})
        self.assertTrue(res["changed"])
        self.assertEqual(res["info"]["dataDir"], os.path.abspath(new))
        self.assertFalse(res["info"]["dataDirIsDefault"])
        self.assertEqual(paths.load_settings()["data_dir"], os.path.abspath(new))
        self.assertEqual([i["text"] for i in self.api("GET", "/api/items")[1]["items"]], ["帶著走"])
        self.assertEqual(os.listdir(new), ["daybook-pc-test.jsonl"])
        self.api("POST", "/api/put", {"items": [todo(2, "之後寫的")]})
        self.assertEqual(len(Store(new, "pc-test").load().all()), 2)

    def test_cancel_keeps_everything(self):
        self.picked.append("")
        code, res = self.api("POST", "/api/pick-folder", {})
        self.assertFalse(res["changed"])
        self.assertNotIn("data_dir", paths.load_settings())

    def test_no_folder_dialog_on_this_python_says_so(self):
        self.picked.append(None)
        code, res = self.api("POST", "/api/pick-folder", {})
        self.assertIn("python.org", res["error"])

    def test_refuses_the_program_folder(self):
        for bad in (ROOT, os.path.join(ROOT, "docs"), os.path.join(ROOT, "data")):
            self.picked.append(bad)
            code, res = self.api("POST", "/api/pick-folder", {})
            self.assertIn("程式的資料夾", res["error"], bad)
        self.assertFalse(os.path.exists(os.path.join(ROOT, "data")))
        self.assertTrue(self.api("GET", "/api/items")[1]["info"]["dataDirIsDefault"])

    def test_unwritable_folder_keeps_the_old_one(self):
        blocker = os.path.join(tmpdir(self), "a-file")
        with open(blocker, "w", encoding="utf-8") as f:
            f.write("x")
        self.picked.append(os.path.join(blocker, "sub"))             # 檔案底下不能建資料夾
        code, res = self.api("POST", "/api/pick-folder", {})
        self.assertIn("不能寫入", res["error"])
        self.assertTrue(self.api("GET", "/api/items")[1]["info"]["dataDirIsDefault"])

    def test_reset_goes_back_to_default(self):
        self.api("POST", "/api/put", {"items": [todo(1, "x")]})
        self.picked.append(tmpdir(self))
        self.api("POST", "/api/pick-folder", {})
        self.api("POST", "/api/put", {"items": [todo(2, "y")]})
        code, res = self.api("POST", "/api/reset-folder", {})
        self.assertTrue(res["changed"] and res["info"]["dataDirIsDefault"])
        self.assertNotIn("data_dir", paths.load_settings())
        self.assertEqual(len(self.api("GET", "/api/items")[1]["items"]), 2)
        self.assertFalse(self.api("POST", "/api/reset-folder", {})[1]["changed"])


class PickerTest(ServerCase):
    def test_picker_code_is_valid_python(self):
        compile(server.PICK_CODE, "<pick>", "exec")

    def test_picker_reads_the_answer_from_a_file_and_removes_it(self):
        import subprocess
        seen = []

        def fake(cmd, **kw):
            seen.append(cmd)
            with open(cmd[-1], "w", encoding="utf-8") as f:
                f.write("D:\\Synology\\Daybook 資料\n")
            return mock.Mock(returncode=0)
        with mock.patch.object(subprocess, "run", side_effect=fake):
            self.assertEqual(server.pick_folder(), "D:\\Synology\\Daybook 資料")
        self.assertEqual(seen[0][1:3], ["-c", server.PICK_CODE])
        self.assertFalse(os.path.exists(seen[0][-1]))

    def test_picker_returns_none_when_there_is_no_dialog(self):
        import subprocess
        with mock.patch.object(subprocess, "run", return_value=mock.Mock(returncode=1)):       # 沒有 tkinter
            self.assertIsNone(server.pick_folder())
        with mock.patch.object(subprocess, "run", side_effect=OSError("no")):
            self.assertIsNone(server.pick_folder())
        self.assertFalse(os.path.exists(os.path.join(paths.home(), "pick.tmp")))


JPG = b"\xff\xd8\xff\xe0" + b"photo" * 20


def b64(data):
    return base64.b64encode(data).decode("ascii")


class PhotoAndPrefsTest(ServerCase):
    """照片、背景圖片、外觀的偏好。"""

    def raw(self, path, key=True):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        try:
            conn.request("GET", path, headers={"X-Daybook-Key": self.state.key} if key else {})
            r = conn.getresponse()
            return r.status, r.read()
        finally:
            conn.close()

    def test_photo_round_trip(self):
        code, _ = self.api("POST", "/api/pic", {"id": "photo00001", "full": b64(JPG), "thumb": b64(JPG + b"s")})
        self.assertEqual(code, 200)
        self.assertEqual(self.raw("/api/pic?id=photo00001"), (200, JPG))
        self.assertEqual(self.raw("/api/pic?id=photo00001&s=1"), (200, JPG + b"s"))
        self.assertEqual(sorted(os.listdir(os.path.join(self.state.store.folder, "photos"))), ["photo00001-s.jpg", "photo00001.jpg"])
        self.api("POST", "/api/pic", {"id": "photo00001", "full": b64(JPG + b"other"), "thumb": b64(JPG)})
        self.assertEqual(self.raw("/api/pic?id=photo00001")[1], JPG)                       # 寫了就不改

    def test_photo_needs_the_key_and_a_real_jpeg(self):
        self.api("POST", "/api/pic", {"id": "photo00001", "full": b64(JPG), "thumb": b64(JPG)})
        self.assertEqual(self.raw("/api/pic?id=photo00001", key=False)[0], 403)
        for bad in ({"id": "../../evil", "full": b64(JPG), "thumb": b64(JPG)}, {"id": "photo00002", "full": b64(b"<svg>"), "thumb": b64(JPG)},
                    {"id": "photo00002", "full": "%%%", "thumb": ""}, {"id": "photo00002"}, {"id": 5, "full": b64(JPG), "thumb": b64(JPG)}):
            self.assertEqual(self.api("POST", "/api/pic", bad)[0], 400, bad)
        for q in ("id=../settings", "id=nothere0001", "", "id=" + "a" * 60):
            self.assertEqual(self.raw("/api/pic?" + q)[0], 404, q)
        self.assertEqual(sorted(os.listdir(os.path.join(self.state.store.folder, "photos"))), ["photo00001-s.jpg", "photo00001.jpg"])

    def test_photos_follow_when_the_folder_changes(self):
        self.api("POST", "/api/pic", {"id": "photo00001", "full": b64(JPG), "thumb": b64(JPG)})
        new = tmpdir(self, "other")
        self.assertTrue(self.state.move_data(new)["changed"])
        self.assertEqual(self.raw("/api/pic?id=photo00001"), (200, JPG))
        self.assertTrue(os.path.isfile(os.path.join(new, "photos", "photo00001.jpg")))

    def test_background_stays_out_of_the_shared_folder(self):
        self.assertEqual(self.raw("/api/background")[0], 404)
        self.assertEqual(self.api("POST", "/api/background", {"full": b64(JPG)})[0], 200)
        self.assertEqual(self.raw("/api/background"), (200, JPG))
        self.assertTrue(os.path.isfile(os.path.join(self.home, "background.jpg")))
        self.assertEqual(self.api("POST", "/api/background", {"full": b64(b"GIF89a")})[0], 400)
        self.assertEqual(self.api("POST", "/api/background", {"full": ""})[0], 200)
        self.assertEqual(self.raw("/api/background")[0], 404)

    def test_look_is_remembered_by_the_program(self):
        """每次打開的埠不一樣，瀏覽器記不住：v0.2.0 每次打開外觀都變回預設。"""
        self.assertEqual(self.api("POST", "/api/prefs", {"k": "look", "v": 'cute"><b>'})[0], 200)
        self.assertEqual(paths.load_settings()["ui"], {"look": 'cute"><b>'})
        code, page, _ = self.req("GET", "/?k=" + self.state.key)
        self.assertIn('name="daybook-ui" content="{&quot;look&quot;: &quot;cute\\&quot;&gt;&lt;b&gt;&quot;}"', page)
        self.assertNotIn("__DAYBOOK_UI__", page)
        for bad in ({"k": "Bad key", "v": "x"}, {"k": "look", "v": 5}, {"k": "look", "v": "x" * 101}, {}):
            self.assertEqual(self.api("POST", "/api/prefs", bad)[0], 400, bad)
        self.assertEqual(self.api("POST", "/api/prefs", {"k": "look", "v": "x"}, key=False)[0], 403)

    def test_half_typed_text_stays_on_this_computer_only(self):
        """打到一半的字（app.js 的 keepHalf）：跟偏好放在程式自己的資料夾，不進資料檔（那個可能會同步）。"""
        half = json.dumps({"at": "2036-03-12", "note": "寫到一半" * 5000}, ensure_ascii=False)
        self.assertEqual(self.api("POST", "/api/prefs", {"k": "draft", "v": half})[0], 200)
        self.assertEqual(self.state.ui()["draft"], half)
        self.assertEqual(self.api("POST", "/api/prefs", {"k": "draft", "v": "字" * 80001})[0], 400)
        for name in os.listdir(self.state.store.folder):
            path = os.path.join(self.state.store.folder, name)
            if os.path.isfile(path):
                with open(path, encoding="utf-8", errors="replace") as f:
                    self.assertNotIn("寫到一半", f.read(), name)
        self.assertEqual(self.api("POST", "/api/prefs", {"k": "draft", "v": ""})[0], 200)
        self.assertEqual(self.state.ui()["draft"], "")

    def test_every_preference_the_page_saves_is_accepted(self):
        """畫面會存的每一個名字，這裡都要收（v0.14.0～v0.45.1 的 run0～run2 有數字，一直被退回：電腦版關掉再開，做到哪一步就不見了）。"""
        with open(os.path.join(ROOT, "docs", "app.js"), encoding="utf-8") as f:
            names = re.findall(r'S\.setPref\("([a-z0-9-]+)"( \+ )?', f.read())
        keys = {k + ("0" if more else "") for k, more in names}
        self.assertTrue({"run0", "run1", "count0", "draft", "look"} <= keys, keys)
        for k in sorted(keys):
            self.assertEqual(self.api("POST", "/api/prefs", {"k": k, "v": "1"})[0], 200, k)


if __name__ == "__main__":
    unittest.main()
