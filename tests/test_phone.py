"""手機同步（daybook/phone.py、tailnet.py、autostart.py）：全部在暫存資料夾、本機的埠，Tailscale 是假的。"""
import base64
import http.client
import json
import os
import subprocess
import sys
import unittest
from unittest import mock

from daybook import app, autostart, paths, phone, server, tailnet
from daybook.store import Store
from tests.helpers import todo, tmpdir

JPG = b"\xff\xd8\xff\xe0" + b"photo" * 20
HOST = "my-pc.tail1234.ts.net:8444"


class Net:
    """假的 Tailscale：記下被叫了什麼。"""

    def __init__(self):
        self.calls, self.answer = [], {"url": "https://my-pc.tail1234.ts.net:8444/"}

    def turn_on(self, port):
        self.calls.append(("on", port))
        return self.answer

    def turn_off(self, port):
        self.calls.append(("off", port))
        return True


class Auto:
    def __init__(self):
        self.on = False

    def enable(self):
        self.on = True

    def disable(self):
        self.on = False

    def supported(self):
        return True

    def current(self):
        return "old" if self.on else None

    def command(self):
        return "new"


class PhoneCase(unittest.TestCase):
    def setUp(self):
        self.home = tmpdir(self, "home")
        keep = {k: os.environ.get(k) for k in ("DAYBOOK_HOME", "DAYBOOK_PHONE_PORT")}
        self.addCleanup(lambda: [os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v) for k, v in keep.items()])
        os.environ.update(DAYBOOK_HOME=self.home, DAYBOOK_PHONE_PORT="0")          # 0：系統挑空的埠，不碰真的 48788
        self.now = 2_000_000_000.0
        self.settings = {"device": "pc-test"}
        self.state = server.State(Store(paths.data_dir(self.settings), "pc-test").load(), self.settings)
        self.net, self.auto = Net(), Auto()
        self.p = self.state.phone = phone.Phone(self.state, net=self.net, auto=self.auto, clock=lambda: self.now)
        self.addCleanup(self.p.stop)

    def on(self):
        self.p.turn_on()
        self.assertTrue(self.p.on, self.p.problem)

    def req(self, method, path, body=None, token=None, host=HOST, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.p.port(), timeout=10)
        hdr = {"Host": host}
        if token:
            hdr["X-Daybook-Phone"] = token
        hdr.update(headers or {})
        try:
            conn.request(method, path, body=None if body is None else json.dumps(body).encode("utf-8"), headers=hdr)
            r = conn.getresponse()
            return r.status, r.read()
        finally:
            conn.close()

    def api(self, path, body, token="pair", **kw):
        code, raw = self.req("POST", path, body, token, **kw)
        return code, json.loads(raw)

    def pair(self, name="我的手機"):
        code = self.p.new_code()["code"]
        self.now += 2
        status, got = self.api("/sync/pair", {"code": code[:4] + " " + code[4:], "name": name})
        self.assertEqual(status, 200, got)
        return got["token"]


class SwitchTest(PhoneCase):
    def test_off_by_default_and_nothing_listens(self):
        self.assertFalse(self.p.on)
        self.assertIsNone(self.p.srv)
        self.assertEqual(self.p.info()["devices"], [])
        self.assertEqual(self.p.do("code")["code"], "")                    # 沒開就不給配對碼

    def test_on_then_off(self):
        self.on()
        self.assertEqual(self.net.calls, [("on", self.p.port())])
        self.assertTrue(self.auto.on)
        self.assertEqual(paths.load_settings()["phone"]["url"], "https://my-pc.tail1234.ts.net:8444/")
        token, port = self.pair(), self.p.port()
        info = self.p.do("off")
        self.assertFalse(info["on"])
        self.assertFalse(self.auto.on)
        self.assertEqual(self.net.calls[-1], ("off", port))
        with self.assertRaises(OSError):
            http.client.HTTPConnection("127.0.0.1", port, timeout=2).connect()
        self.on()                                                          # 再打開：不用重新配對
        self.assertEqual(self.api("/sync/have", {"ids": []}, token)[0], 200)

    def test_failure_says_why_and_stays_off(self):
        self.net.answer = {"error": "要先同意", "link": "https://login.tailscale.com/f/serve?node=x"}
        info = self.p.do("on")
        self.assertEqual((info["on"], info["problem"], info["link"]), (False, "要先同意", "https://login.tailscale.com/f/serve?node=x"))
        self.assertIsNone(self.p.srv)
        opened = []
        self.p.do("link", opener=opened.append)
        self.assertEqual(opened, ["https://login.tailscale.com/f/serve?node=x"])
        self.p.link = "https://evil.example/"
        self.p.do("link", opener=opened.append)
        self.assertEqual(len(opened), 1)

    def test_port_taken_says_so(self):
        import socket
        s = socket.socket()
        self.addCleanup(s.close)
        s.bind(("127.0.0.1", 0))
        s.listen(1)
        with mock.patch.dict(os.environ, {"DAYBOOK_PHONE_PORT": str(s.getsockname()[1])}):
            self.assertFalse(self.p.start())
        self.assertIn("占用", self.p.problem)

    def test_moved_program_folder_updates_the_sign_in_command(self):
        self.on()
        with mock.patch.object(self.auto, "enable") as again:
            self.p.refresh_autostart()
        again.assert_called_once()


class PairTest(PhoneCase):
    def setUp(self):
        super().setUp()
        self.on()

    def test_pairing_gives_a_key_and_only_the_hash_is_kept(self):
        token = self.pair("實驗室 iPhone")
        saved = json.dumps(paths.load_settings(), ensure_ascii=False)
        self.assertNotIn(token, saved)
        self.assertIn("實驗室 iPhone", saved)
        info = self.p.info()
        self.assertEqual(info["devices"][0]["name"], "實驗室 iPhone")
        self.assertNotIn("hash", json.dumps(info))
        self.assertEqual(info["code"], "")                                 # 用過一次就作廢

    def test_code_expires_and_wrong_guesses_burn_it(self):
        code = self.p.new_code()["code"]
        wrong = "00000000" if code != "00000000" else "11111111"
        for i in range(phone.MAX_WRONG):
            self.now += 2
            status, got = self.api("/sync/pair", {"code": wrong})
            self.assertEqual(status, 400)
        self.assertIn("作廢", got["say"])
        self.now += 2
        self.assertEqual(self.api("/sync/pair", {"code": code})[0], 400)    # 對的也不行了
        code = self.p.new_code()["code"]
        self.now += phone.CODE_TTL + 1
        self.assertIn("沒有有效", self.api("/sync/pair", {"code": code})[1]["say"])

    def test_one_try_per_second(self):
        code = self.p.new_code()["code"]
        self.now += 2
        self.api("/sync/pair", {"code": "x"})
        self.assertIn("太快", self.api("/sync/pair", {"code": code})[1]["say"])

    def test_odd_codes_are_just_wrong(self):
        for bad in (None, 5, ["1"], "１２３４５６７８", "9" * 5000, {}):
            self.p.new_code()
            self.now += 2
            self.assertIn(self.api("/sync/pair", {"code": bad})[0], (400, 413), str(bad)[:20])

    def test_removed_phone_is_out(self):
        token = self.pair()
        self.p.do("remove", self.p.info()["devices"][0]["id"])
        self.assertEqual(self.api("/sync/run", {"items": []}, token), (403, {"error": "pair"}))

    def test_nothing_without_a_key(self):
        self.state.store.put([todo(1, "秘密")])
        for path, body in (("/sync/run", {"items": []}), ("/sync/have", {"ids": []}), ("/sync/pic", {})):
            for token in (None, "pair", "x" * 43):
                self.assertEqual(self.req("POST", path, body, token)[0], 403, path)
        self.assertEqual(self.req("GET", "/sync/pic?id=abcdefgh01")[0], 403)
        self.assertEqual(self.req("POST", "/sync/pair", {"code": "1"}, None)[0], 403)      # 別的網頁加不了自訂標頭

    def test_window_api_is_not_reachable_from_the_phone_side(self):
        token = self.pair()
        for path in ("/api/items", "/api/changes", "/api/phone", "/api/background"):
            self.assertEqual(self.req("GET", path, token=token, headers={"X-Daybook-Key": self.state.key})[0], 404, path)
        for path in ("/api/put", "/api/phone", "/api/prefs", "/api/pick-folder"):
            self.assertEqual(self.req("POST", path, {}, token, headers={"X-Daybook-Key": self.state.key})[0], 404, path)

    def test_other_host_names_are_refused(self):
        token = self.pair()
        for host in ("evil.example", "ts.net.evil.example", "evilts.net", "192.168.1.5:48788", ""):
            self.assertEqual(self.req("GET", "/", host=host)[0], 403, host)
            self.assertEqual(self.req("POST", "/sync/run", {"items": []}, token, host=host)[0], 403, host)

    def test_page_has_no_window_key_and_no_data(self):
        self.state.store.put([todo(1, "秘密")])
        code, raw = self.req("GET", "/")
        page = raw.decode("utf-8")
        self.assertEqual(code, 200)
        self.assertIn('name="daybook-sync" content="1"', page)
        self.assertIn("__DAYBOOK_PC__", page)
        self.assertNotIn(self.state.key, page)
        self.assertNotIn("秘密", page)
        self.assertEqual(self.req("GET", "/sw.js")[0], 200)                 # 手機要離線打得開
        for path in ("/worklog.md", "/../release.json", "/..%2fsettings.json"):
            self.assertEqual(self.req("GET", path)[0], 404, path)


class SyncTest(PhoneCase):
    def setUp(self):
        super().setUp()
        self.on()
        self.token = self.pair()

    def run_sync(self, items=(), epoch="", rev=0):
        code, got = self.api("/sync/run", {"epoch": epoch, "rev": rev, "items": list(items)}, self.token)
        self.assertEqual(code, 200, got)
        return got

    def test_both_ways(self):
        self.state.store.put([todo(1, "電腦記的", id="pcitem0001")])
        seen = []
        self.state.on_change = lambda: seen.append(1)
        got = self.run_sync([todo(1, "手機記的", id="phoneitem01", by="m-1")])
        self.assertTrue(got["full"])
        self.assertEqual({i["text"] for i in got["items"]}, {"電腦記的", "手機記的"})
        self.assertEqual(len(seen), 1)
        with open(self.state.store.own_path, encoding="utf-8") as f:
            self.assertIn("手機記的", f.read())
        again = self.run_sync([], got["epoch"], got["rev"])
        self.assertEqual((again["full"], again["items"]), (False, []))
        self.state.store.put([todo(1, "後來加的", id="pcitem0002")])
        self.assertEqual([i["text"] for i in self.run_sync([], got["epoch"], got["rev"])["items"]], ["後來加的"])

    def test_reopened_program_sends_everything_again(self):
        got = self.run_sync([todo(1, "甲", id="phoneitem01")])
        self.state.store = Store(self.state.store.folder, "pc-test").load()
        again = self.run_sync([], got["epoch"], got["rev"])
        self.assertTrue(again["full"])
        self.assertEqual(len(again["items"]), 1)

    def test_other_computers_files_reach_the_phone(self):
        got = self.run_sync()
        with open(os.path.join(self.state.store.folder, "daybook-lab.jsonl"), "w", encoding="utf-8") as f:
            f.write(json.dumps(todo(1, "量測電腦記的", id="labitem0001", by="lab")) + "\n")
        self.assertEqual([i["text"] for i in self.run_sync([], got["epoch"], got["rev"])["items"]], ["量測電腦記的"])

    def test_photos(self):
        b = base64.b64encode(JPG).decode("ascii")
        self.assertEqual(self.api("/sync/have", {"ids": ["photo00001", "../../x", 5]}, self.token)[1], {"missing": ["photo00001"]})
        self.assertEqual(self.api("/sync/pic", {"id": "photo00001", "full": b, "thumb": b}, self.token)[0], 200)
        self.assertEqual(self.api("/sync/have", {"ids": ["photo00001"]}, self.token)[1], {"missing": []})
        self.assertEqual(self.req("GET", "/sync/pic?id=photo00001", token=self.token), (200, JPG))
        self.assertEqual(self.api("/sync/pic", {"id": "photo00002", "full": "!!", "thumb": b}, self.token)[0], 400)

    def test_bad_bodies(self):
        for body in ({}, {"items": 5}, {"items": [1, None, {"id": "x"}], "rev": "a"}):
            self.assertIn(self.api("/sync/run", body, self.token)[0], (200, 400))
        self.assertEqual(self.state.store.all(), [])


FAKE = """import json, os, sys
state = os.path.join(os.path.dirname(os.path.abspath(__file__)), "state.json")
data = json.load(open(state)) if os.path.exists(state) else {"up": True, "web": {}, "log": []}
a = sys.argv[1:]
data["log"].append(a)
if a[:1] == ["status"]:
    print(json.dumps({"BackendState": "Running" if data["up"] else "Stopped", "Self": {"DNSName": "my-pc.tail1234.ts.net."}}))
elif a[:2] == ["serve", "status"]:
    print(json.dumps({"Web": {k: {"Handlers": {"/": {"Proxy": v}}} for k, v in data["web"].items()}}))
elif a[-1:] == ["off"]:
    data["web"].pop("my-pc.tail1234.ts.net:" + a[1].split("=")[1], None)
elif a[:2] == ["serve", "--bg"]:
    if data.get("ask"):
        print("Serve is not enabled on your tailnet.\\nTo enable, visit:\\n\\n         https://login.tailscale.com/f/serve?node=abc123\\n")
        sys.exit(1)
    data["web"]["my-pc.tail1234.ts.net:" + a[2].split("=")[1]] = a[3]
json.dump(data, open(state, "w"))
"""


class TailnetTest(unittest.TestCase):
    """真的叫一個假的 tailscale 指令。"""

    def setUp(self):
        self.dir = tmpdir(self, "ts")
        fake = os.path.join(self.dir, "fake.py")
        with open(fake, "w", encoding="utf-8") as f:
            f.write(FAKE)
        real = subprocess.run
        for target in (mock.patch.object(tailnet, "find", return_value=fake),
                       mock.patch.object(tailnet.subprocess, "run", side_effect=lambda cmd, **kw: real([sys.executable] + cmd, **kw))):
            target.start()
            self.addCleanup(target.stop)

    def state(self, **changes):
        path = os.path.join(self.dir, "state.json")
        data = {"up": True, "web": {}, "log": []}
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
        if changes:
            data.update(changes)
            with open(path, "w", encoding="utf-8") as f:
                json.dump(data, f)
        return data

    def test_only_its_own_port_is_touched(self):
        """Tallomi 用 8443、443：打開、關掉 Daybook 都不能動到。"""
        others = {"my-pc.tail1234.ts.net:8443": "http://127.0.0.1:48765", "my-pc.tail1234.ts.net:443": "http://127.0.0.1:48766"}
        self.state(web=dict(others))
        self.assertEqual(tailnet.turn_on(48788), {"url": "https://my-pc.tail1234.ts.net:8444/"})
        self.assertEqual(self.state()["web"], dict(others, **{"my-pc.tail1234.ts.net:8444": "http://127.0.0.1:48788"}))
        self.assertEqual(tailnet.turn_on(48788), {"url": "https://my-pc.tail1234.ts.net:8444/"})      # 再按一次沒關係
        self.assertTrue(tailnet.turn_off(48788))
        self.assertEqual(self.state()["web"], others)
        self.assertFalse(any("funnel" in a or "reset" in a for a in self.state()["log"]))              # 絕不對外公開、絕不整個清掉

    def test_port_used_by_something_else_is_left_alone(self):
        self.state(web={"my-pc.tail1234.ts.net:8444": "http://127.0.0.1:9999"})
        self.assertIn("8444", tailnet.turn_on(48788)["error"])
        self.assertTrue(tailnet.turn_off(48788))
        self.assertEqual(self.state()["web"], {"my-pc.tail1234.ts.net:8444": "http://127.0.0.1:9999"})

    def test_asks_to_agree_on_the_web_page_first(self):
        self.state(ask=True)
        self.assertEqual(tailnet.turn_on(48788)["link"], "https://login.tailscale.com/f/serve?node=abc123")

    def test_signed_out(self):
        self.state(up=False)
        self.assertIn("登入", tailnet.turn_on(48788)["error"])

    def test_waiting_forever_does_not_hang(self):
        with mock.patch.object(tailnet.subprocess, "run", side_effect=subprocess.TimeoutExpired("x", 1, output=b"visit https://login.tailscale.com/f/serve?node=q")):
            code, text = tailnet.run(["serve"])
        self.assertIsNone(code)
        self.assertIn("node=q", text)


class FindTest(unittest.TestCase):
    def test_tests_never_find_the_real_one(self):
        self.assertIsNone(tailnet.find())
        self.assertIn("沒有裝 Tailscale", tailnet.turn_on(1)["error"])
        self.assertFalse(autostart.supported())


class AutostartTest(unittest.TestCase):
    @unittest.skipUnless(sys.platform.startswith("win"), "只在 Windows")
    def test_real_registry_with_a_test_name(self):
        with mock.patch.dict(os.environ, {"DAYBOOK_RUN_VALUE": "Daybook-test"}):
            try:
                self.assertTrue(autostart.enable())
                self.assertEqual(autostart.current(), autostart.command())
            finally:
                self.assertTrue(autostart.disable())
            self.assertIsNone(autostart.current())
            self.assertTrue(autostart.disable())                           # 沒有的時候再拿一次也沒關係

    def test_command_starts_without_a_window(self):
        self.assertTrue(autostart.command("D:\\Daybook", sys.executable).endswith("--background"))
        self.assertIn("Daybook.pyw", autostart.command())


class BackgroundTest(PhoneCase):
    def fake_release(self, version):
        root = tmpdir(self, "prog")
        with open(os.path.join(root, "release.json"), "w", encoding="utf-8") as f:
            json.dump({"version": version}, f)
        return root

    def test_new_version_waits_and_skips_while_receiving(self):
        root = self.fake_release("9.9.9")
        n = app.NewVersion(root, running="1.0.0")
        self.assertFalse(n.ready(1000))
        self.assertFalse(n.ready(1000 + app.NEW_VERSION_WAIT - 1))
        self.assertTrue(n.ready(1000 + app.NEW_VERSION_WAIT))
        n = app.NewVersion(root, running="1.0.0")
        n.ready(1000)
        with mock.patch.object(app.receivemark, "busy", return_value={"state": "running"}):      # 收更新還在測：可能會換回去
            self.assertFalse(n.ready(5000))
        self.assertFalse(n.ready(5001))
        self.assertFalse(app.NewVersion(self.fake_release("1.0.0"), running="1.0.0").ready(9e9))

    def test_background_without_phone_sync_ends_at_once(self):
        opened = []
        self.assertEqual(app.start(background=True, opener=lambda *a: opened.append(a)), 0)
        self.assertEqual(opened, [])
        self.assertFalse(os.path.exists(app.run_path()))

    def test_background_stays_opens_a_window_when_asked_and_restarts_on_a_new_version(self):
        paths.save_settings({"device": "pc-test", "phone": {"on": True, "url": "https://x.ts.net:8444/", "devices": []}})
        opened, again, ticks = [], [], []

        def sleep(_):
            ticks.append(1)
            if len(ticks) == 2:
                info = paths.read_json(app.run_path())
                app.call(info["port"], info["key"], "/api/raise", {})
        fresh = mock.patch.object(app.NewVersion, "ready", side_effect=lambda now: len(ticks) > 5)
        clock = [1000.0]

        def tick():
            clock[0] += 30
            return clock[0]
        with fresh, mock.patch.object(app.time, "time", side_effect=tick), mock.patch.object(app.taskbar, "tag_window"), \
                mock.patch.object(app.taskbar, "set_process_id"):
            code = app.start(background=True, opener=lambda *a: opened.append(a), sleep=sleep, restart=lambda: again.append(1))
        self.assertEqual(code, 0)
        self.assertEqual(len(opened), 1)                                   # 只有被叫的時候才開視窗
        self.assertEqual(again, [1])
        self.assertFalse(os.path.exists(app.run_path()))


if __name__ == "__main__":
    unittest.main()
