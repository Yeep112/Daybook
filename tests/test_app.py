"""主程式：開伺服器、開視窗、視窗關了就結束；已經開著時不開第二個。視窗用假的（不真的開瀏覽器）。"""
import json
import os
import threading
import time
import unittest
from unittest import mock

from daybook import __version__, app, paths
from daybook.server import State
from daybook.store import Store
from daybook.yeep_core import hubstatus
from tests.helpers import tmpdir


class Fake:
    def __init__(self, started=0.0, last_alive=0.0, bye=0.0, windows=None):
        self.started, self.last_alive, self.bye, self.windows = started, last_alive, bye, windows or {}


class StopRuleTest(unittest.TestCase):
    def test_stops_after_bye_that_is_not_followed_by_alive(self):
        self.assertFalse(app.should_stop(Fake(last_alive=100, bye=101), 102))      # 剛說再見：先等一下（可能是重新整理）
        self.assertTrue(app.should_stop(Fake(last_alive=100, bye=101), 105))
        self.assertFalse(app.should_stop(Fake(last_alive=103, bye=101), 110))      # 之後又有消息：是重新整理，不關

    def test_closing_one_of_two_windows_keeps_the_program(self):
        self.assertFalse(app.should_stop(Fake(last_alive=100, bye=101, windows={"w2": 95}), 110))     # 另一個視窗還開著
        self.assertTrue(app.should_stop(Fake(last_alive=100, bye=101, windows={}), 110))              # 最後一個也關了
        self.assertTrue(app.should_stop(Fake(last_alive=100, bye=101, windows={"gone": 100 - 700}), 110))   # 很久沒消息的視窗不算開著

    def test_window_never_opened(self):
        self.assertFalse(app.should_stop(Fake(started=0), 60))
        self.assertTrue(app.should_stop(Fake(started=0), 121))

    def test_minimised_window_is_not_mistaken_for_closed(self):
        self.assertFalse(app.should_stop(Fake(last_alive=0.1), 300))                # 縮小時瀏覽器把計時器放慢
        self.assertTrue(app.should_stop(Fake(last_alive=0.1), 700))

    def test_browser_gone_and_quiet(self):
        self.assertFalse(app.should_stop(Fake(last_alive=0.1), 60, window_exited=True))   # Edge 把視窗交給原本開著的那個程序也會這樣
        self.assertTrue(app.should_stop(Fake(last_alive=0.1), 110, window_exited=True))


class AppCase(unittest.TestCase):
    def setUp(self):
        base = tmpdir(self, "app")
        self._keep = {k: os.environ.get(k) for k in ("DAYBOOK_HOME", "YEEPHUB_STATUS_DIR", "YEEP_MSG_DIR")}
        os.environ.update(DAYBOOK_HOME=os.path.join(base, "home"), YEEPHUB_STATUS_DIR=os.path.join(base, "status"),
                          YEEP_MSG_DIR=os.path.join(base, "inbox"))
        self.addCleanup(self._restore)
        for name in ("set_process_id", "tag_window", "focus_window"):
            p = mock.patch.object(app.taskbar, name, return_value=False)
            p.start()
            self.addCleanup(p.stop)

    def _restore(self):
        for k, v in self._keep.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def wait(self, cond, seconds=10):
        end = time.time() + seconds
        while time.time() < end:
            if cond():
                return True
            time.sleep(0.02)
        return False


class LifecycleTest(AppCase):
    def test_open_use_close(self):
        opened, result = [], []

        def opener(url, profile):
            opened.append((url, profile))
            return None
        with mock.patch.object(app, "BYE_GRACE", 0.15):
            t = threading.Thread(target=lambda: result.append(app.start(opener=opener, sleep=lambda s: time.sleep(0.02))), daemon=True)
            t.start()
            self.assertTrue(self.wait(lambda: opened and app.running_instance()))
            info = paths.read_json(app.run_path())
            url, profile = opened[0]
            self.assertEqual(url, f"http://127.0.0.1:{info['port']}/?k={info['key']}")
            self.assertEqual(profile, os.path.join(paths.home(), "window"))
            self.assertEqual(info["pid"], os.getpid())
            self.assertEqual(hubstatus.read("daybook")["running"]["version"], __version__)
            self.assertTrue(paths.load_settings()["device"])
            self.assertLessEqual(set(os.listdir(paths.home())), {"backup", "data", "run.json", "settings.json"})    # 沒有多放別的東西

            # 第二次點圖示：不開第二個，請開著的那個把視窗叫出來
            self.assertEqual(app.start(opener=lambda *a: self.fail("不該開第二個")), 0)
            self.assertTrue(self.wait(lambda: len(opened) == 2))
            self.assertEqual(opened[1], opened[0])

            # Windows 上叫得到開著的視窗時：只把它叫到前面，不再開一個
            with mock.patch.object(app.taskbar, "focus_window", return_value=True):
                self.assertEqual(app.start(opener=lambda *a: self.fail("不該開第二個")), 0)
            time.sleep(0.2)
            self.assertEqual(len(opened), 2)

            # 存一筆，然後關視窗
            item = {"id": "apptest00001", "t": "todo", "u": 5, "by": "x", "text": "關掉前寫的", "date": "2036-01-02", "done": False}
            self.assertEqual(app.call(info["port"], info["key"], "/api/put", {"items": [item]})["applied"], 1)
            app.call(info["port"], info["key"], "/api/alive", {"w": "w1"})
            app.call(info["port"], info["key"], "/api/alive", {"w": "w2"})
            app.call(info["port"], info["key"], "/api/bye", {"w": "w1"})           # 兩個視窗關掉一個：程式還在
            time.sleep(0.6)
            self.assertTrue(t.is_alive())
            self.assertTrue(app.running_instance())
            app.call(info["port"], info["key"], "/api/bye", {"w": "w2"})
            t.join(10)
        self.assertFalse(t.is_alive())
        self.assertEqual(result, [0])
        self.assertFalse(os.path.exists(app.run_path()))
        self.assertIsNone(app.running_instance())
        self.assertNotIn("running", hubstatus.read("daybook"))
        again = Store(paths.data_dir(paths.load_settings()), paths.load_settings()["device"]).load()
        self.assertEqual([i["text"] for i in again.all()], ["關掉前寫的"])

    def test_no_window_mode_prints_the_address_and_ends(self):
        out = []
        t0 = time.time()
        self.assertEqual(app.start(no_window=True, seconds=1, out=out.append, sleep=lambda s: time.sleep(0.05)), 0)
        self.assertLess(time.time() - t0, 8)
        self.assertRegex(out[0], r"^http://127\.0\.0\.1:\d+/\?k=[\w-]{20,}$")
        self.assertFalse(os.path.exists(app.run_path()))

    def test_leftover_run_file_from_a_crash_does_not_block_opening(self):
        paths.write_json(app.run_path(), {"pid": 1, "port": 9, "key": "old", "version": "0.0.1"})
        self.assertIsNone(app.running_instance())
        for junk in ("not json", "[]", '{"port": "x", "key": 1}'):
            os.makedirs(paths.home(), exist_ok=True)
            with open(app.run_path(), "w", encoding="utf-8") as f:
                f.write(junk)
            self.assertIsNone(app.running_instance(), junk)


class SelftestTest(AppCase):
    def test_selftest_passes_and_cleans_up(self):
        import glob
        import tempfile
        out = []
        before = dict(os.environ)
        self.assertEqual(app.selftest(out=out.append), 0, "\n".join(out))
        self.assertTrue(all(line.startswith("✓") for line in out[:-1]), out)
        self.assertGreaterEqual(len(out), 12)
        self.assertEqual(dict(os.environ), before)
        self.assertEqual(glob.glob(os.path.join(tempfile.gettempdir(), "daybook-selftest-*")), [])
        self.assertFalse(os.path.exists(paths.home()))                     # 沒碰到（這個測試的）資料夾

    def test_main_arguments(self):
        with mock.patch.object(app, "selftest", return_value=0) as st, mock.patch.object(app, "start", return_value=0) as go, \
                mock.patch.object(app.shortcut, "make_all", return_value=0) as sc:
            self.assertEqual(app.main(["--selftest"]), 0)
            self.assertEqual(app.main(["--shortcut"]), 0)
            self.assertEqual(app.main(["--no-window", "--seconds", "5"]), 0)
            self.assertEqual(app.main([]), 0)
        self.assertEqual((st.call_count, sc.call_count), (1, 1))
        self.assertEqual(go.call_args_list[0].kwargs, {"no_window": True, "seconds": 5, "background": False})
        self.assertEqual(go.call_args_list[1].kwargs, {"no_window": False, "seconds": 0, "background": False})


class PathsTest(AppCase):
    def test_device_id_is_stable_and_file_safe(self):
        settings = {}
        dev = paths.device_id(settings)
        self.assertRegex(dev, r"^[a-z0-9][a-z0-9-]{2,39}$")
        self.assertEqual(paths.device_id(settings), dev)
        self.assertRegex(paths.make_device_id("實驗室 PC_01!", "ab12"), r"^pc-01-ab12$")
        self.assertEqual(paths.make_device_id("", "ab12"), "pc-ab12")
        self.assertEqual(paths.device_id({"device": "../evil"}) == "../evil", False)

    def test_data_dir_default_and_chosen(self):
        self.assertEqual(paths.data_dir({}), os.path.join(paths.home(), "data"))
        self.assertEqual(paths.data_dir({"data_dir": "  "}), os.path.join(paths.home(), "data"))
        self.assertEqual(paths.data_dir({"data_dir": "D:\\Synology\\Daybook"}), "D:\\Synology\\Daybook")

    def test_settings_survive_a_broken_file(self):
        os.makedirs(paths.home(), exist_ok=True)
        with open(paths.settings_path(), "w", encoding="utf-8") as f:
            f.write("{broken")
        self.assertEqual(paths.load_settings(), {})
        paths.save_settings({"device": "pc-x1"})
        with open(paths.settings_path(), encoding="utf-8") as f:
            self.assertEqual(json.load(f), {"device": "pc-x1"})
        self.assertEqual(os.listdir(paths.home()), ["settings.json"])


if __name__ == "__main__":
    unittest.main()
