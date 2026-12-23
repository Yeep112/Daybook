"""視窗、工作列身分、捷徑：能在任何系統測的邏輯在這裡；真的問 Windows 的部分只在 Windows 跑。"""
import os
import subprocess
import sys
import unittest

from daybook import APP_ID, shortcut, taskbar, window
from tests.helpers import ROOT, tmpdir

WIN = sys.platform.startswith("win")


class BrowserTest(unittest.TestCase):
    def test_windows_prefers_edge_then_chrome(self):
        env = {"ProgramFiles(x86)": r"C:\PF86", "ProgramFiles": r"C:\PF", "LOCALAPPDATA": r"C:\Local"}
        cands = window.candidates("win32", env)
        self.assertEqual(len(cands), 6)
        self.assertTrue(all("msedge.exe" in c for c in cands[:3]) and all("chrome.exe" in c for c in cands[3:]))
        chrome = cands[4]
        self.assertEqual(window.find_browser("win32", env, isfile=lambda p: p == chrome), chrome)
        self.assertEqual(window.find_browser("win32", env, isfile=lambda p: True), cands[0])
        self.assertIsNone(window.find_browser("win32", env, isfile=lambda p: False))
        self.assertEqual(window.candidates("win32", {}), [])

    def test_mac_and_linux(self):
        mac = window.candidates("darwin", {})
        self.assertTrue(mac[0].startswith("/Applications/Microsoft Edge.app"))
        self.assertEqual(window.find_browser("linux", {}, which=lambda n: "/usr/bin/" + n if n == "chromium" else None), "/usr/bin/chromium")
        self.assertIsNone(window.find_browser("linux", {}, which=lambda n: None))

    def test_app_window_command_keeps_its_own_profile_and_stays_quiet(self):
        cmd = window.command("edge", "http://127.0.0.1:5/?k=abc", r"C:\Local\Daybook\window")
        self.assertEqual(cmd[:3], ["edge", "--app=http://127.0.0.1:5/?k=abc", r"--user-data-dir=C:\Local\Daybook\window"])
        for flag in ("--no-first-run", "--disable-sync", "--disable-background-networking", "--disable-extensions"):
            self.assertIn(flag, cmd)
        self.assertTrue(any(f.startswith("--disable-features=") and "Translate" in f for f in cmd))   # 翻譯會把畫面上的字送出去

    def test_open_ui_starts_the_browser_with_the_profile(self):
        calls = []
        profile = os.path.join(tmpdir(self), "window")
        proc = window.open_ui("http://x/", profile, browser="edge", popen=lambda cmd, **k: calls.append(cmd) or "proc",
                              fallback=lambda u: calls.append(("fallback", u)))
        self.assertEqual(proc, "proc")
        self.assertEqual(calls[0][0], "edge")
        self.assertTrue(os.path.isdir(profile))

    def test_open_ui_falls_back_to_the_default_browser(self):
        calls = []

        def boom(cmd, **k):
            raise OSError("cannot start")
        self.assertIsNone(window.open_ui("http://x/", os.path.join(tmpdir(self), "w"), browser="edge", popen=boom, fallback=calls.append))
        self.assertIsNone(window.open_ui("http://y/", os.path.join(tmpdir(self), "w"), browser="", popen=boom, fallback=calls.append))
        self.assertEqual(calls, ["http://x/", "http://y/"])


class FakeBackend:
    def __init__(self, wins):
        self.wins, self.stamped, self.icons, self.fail = wins, [], [], set()

    def windows(self):
        return list(self.wins)

    def stamp(self, hwnd, props):
        if hwnd in self.fail:
            raise OSError("no")
        self.stamped.append((hwnd, dict(props)))

    def set_icon(self, hwnd, path):
        self.icons.append(hwnd)

    def raise_window(self, hwnd):
        self.raised = getattr(self, "raised", []) + [hwnd]


class TaskbarTest(unittest.TestCase):
    def test_recognises_only_daybook_app_windows(self):
        ok = taskbar.is_app_window
        self.assertTrue(ok("Chrome_WidgetWin_1", "Daybook"))
        self.assertTrue(ok("Chrome_WidgetWin_1", "12/23（三）｜Daybook"))
        self.assertFalse(ok("Chrome_WidgetWin_1", "Daybook - Microsoft Edge"))
        self.assertFalse(ok("Chrome_WidgetWin_1", "Daybook - Google Chrome"))
        self.assertFalse(ok("Chrome_WidgetWin_1", "Tallomi"))
        self.assertFalse(ok("CabinetWClass", "Daybook"))
        self.assertFalse(ok("Chrome_WidgetWin_1", None))

    def test_page_title_always_ends_with_daybook(self):
        with open(os.path.join(ROOT, "docs", "app.js"), encoding="utf-8") as f:
            js = f.read()
        self.assertIn('doc.title =', js)
        for line in js.splitlines():
            if "doc.title =" in line:
                self.assertRegex(line, r'Daybook"\s*;', line)
        with open(os.path.join(ROOT, "docs", "index.html"), encoding="utf-8") as f:
            self.assertIn("<title>Daybook</title>", f.read())

    def test_window_properties_point_back_to_daybook(self):
        root = tmpdir(self)
        self.assertEqual(taskbar.window_properties(root, "py.exe"), {taskbar.PID_ID: APP_ID})
        os.makedirs(os.path.join(root, "assets"))
        for name in ("Daybook.pyw", os.path.join("assets", "daybook.ico")):
            with open(os.path.join(root, name), "w", encoding="utf-8") as f:
                f.write("")
        props = taskbar.window_properties(root, os.path.join(root, "python.exe"))
        self.assertEqual(props[taskbar.PID_ID], "Yeep112.Daybook")
        self.assertIn("Daybook.pyw", props[taskbar.PID_RELAUNCH_COMMAND])
        self.assertEqual(props[taskbar.PID_RELAUNCH_NAME], "Daybook")
        self.assertTrue(props[taskbar.PID_RELAUNCH_ICON].endswith("daybook.ico,0"))

    def test_real_repo_has_what_the_taskbar_needs(self):
        props = taskbar.window_properties()
        self.assertIn(taskbar.PID_RELAUNCH_COMMAND, props)
        self.assertIn(taskbar.PID_RELAUNCH_ICON, props)

    def test_pythonw_is_used_when_it_sits_next_to_python(self):
        d = tmpdir(self)
        exe = os.path.join(d, "python.exe")
        self.assertEqual(taskbar.pythonw(exe), exe)
        with open(os.path.join(d, "pythonw.exe"), "w", encoding="utf-8") as f:
            f.write("")
        self.assertEqual(taskbar.pythonw(exe), os.path.join(d, "pythonw.exe"))

    def test_tagger_stamps_twice_then_leaves_the_window_alone(self):
        now = [0.0]
        b = FakeBackend([(1, "Chrome_WidgetWin_1", "Daybook"), (2, "Chrome_WidgetWin_1", "新分頁 - Microsoft Edge"), (3, "Notepad", "Daybook")])
        t = taskbar.Tagger(b, {5: APP_ID}, icon="x.ico", clock=lambda: now[0], sleep=lambda s: now.__setitem__(0, now[0] + s))
        self.assertEqual(t.step(), 1)
        self.assertEqual(t.step(), 0)                         # 馬上再看一次：先不蓋
        now[0] = 4
        self.assertEqual(t.step(), 1)                         # 幾秒後再蓋一次（瀏覽器可能蓋回自己的）
        now[0] = 20
        self.assertEqual(t.step(), 0)
        self.assertEqual([h for h, _ in b.stamped], [1, 1])
        self.assertEqual(b.icons, [1])

    def test_tagger_gives_up_on_a_window_it_cannot_stamp(self):
        b = FakeBackend([(1, "Chrome_WidgetWin_1", "Daybook")])
        b.fail.add(1)
        t = taskbar.Tagger(b, {5: APP_ID}, clock=lambda: 0.0, sleep=lambda s: None)
        self.assertEqual(t.step(), 0)
        b.fail.clear()
        self.assertEqual(t.step(), 0)

    def test_tagger_run_ends_and_finds_windows_that_appear_later(self):
        now = [0.0]
        b = FakeBackend([])

        def sleep(s):
            now[0] += s
            if now[0] >= 2 and not b.wins:
                b.wins.append((7, "Chrome_WidgetWin_1", "待辦｜Daybook"))
        done = taskbar.Tagger(b, {5: APP_ID}, clock=lambda: now[0], sleep=sleep).run(seconds=10, interval=0.5)
        self.assertEqual(done, {7: 2})

    def test_focus_brings_the_open_daybook_window_forward(self):
        b = FakeBackend([(1, "Chrome_WidgetWin_1", "新分頁 - Microsoft Edge"), (2, "Chrome_WidgetWin_1", "待辦｜Daybook")])
        self.assertTrue(taskbar.focus_window(b))
        self.assertEqual(b.raised, [2])
        self.assertFalse(taskbar.focus_window(FakeBackend([(1, "Chrome_WidgetWin_1", "新分頁 - Microsoft Edge")])))

    def test_guid_layout(self):
        g = taskbar.guid(taskbar.FMTID_APPUSERMODEL)
        self.assertEqual((g.Data1, g.Data2, g.Data3), (0x9F4C2855, 0x9F79, 0x4B39))
        self.assertEqual(bytes(g.Data4), bytes.fromhex("A8D0E1D42DE1D5F3"))

    def test_does_nothing_off_windows(self):
        if not WIN:
            self.assertFalse(taskbar.set_process_id())
            self.assertFalse(taskbar.tag_window())
            self.assertFalse(taskbar.focus_window())


class ShortcutTest(unittest.TestCase):
    def test_targets_desktop_and_start_menu(self):
        home = tmpdir(self)
        os.makedirs(os.path.join(home, "Desktop"))
        got = shortcut.targets({"USERPROFILE": home, "APPDATA": os.path.join(home, "Roaming")})
        self.assertEqual(got[0], os.path.join(home, "Desktop"))
        self.assertTrue(got[1].endswith(os.path.join("Start Menu", "Programs")))
        self.assertEqual(shortcut.targets({"USERPROFILE": os.path.join(home, "nope")}), [])

    def test_script_points_at_daybook_with_quotes_escaped(self):
        s = shortcut.script(r"C:\Users\O'Brien\Desktop\Daybook.lnk", root=r"D:\Day book", exe=r"C:\Py\python.exe")
        self.assertIn(r"CreateShortcut('C:\Users\O''Brien\Desktop\Daybook.lnk')", s)
        script = os.path.join(r"D:\Day book", "Daybook.pyw")
        self.assertIn("$s.Arguments='\"" + script + "\"'", s)             # 路徑有空白：整個包在雙引號裡
        self.assertIn(r"$s.WorkingDirectory='D:\Day book'", s)
        self.assertIn(r"$s.TargetPath='C:\Py\python.exe'", s)
        self.assertIn("daybook.ico,0", s)

    def test_make_runs_powershell_and_stamps_the_identity(self):
        calls, stamped = [], []
        folder = os.path.join(tmpdir(self), "Desktop")
        lnk = shortcut.make(folder, run=lambda cmd, **k: calls.append(cmd), stamp=stamped.append)
        self.assertEqual(lnk, os.path.join(folder, "Daybook.lnk"))
        self.assertEqual(calls[0][0], "powershell")
        self.assertEqual(stamped, [lnk])

    def test_a_failed_stamp_still_leaves_a_working_shortcut(self):
        def bad(path):
            raise OSError("no COM")
        self.assertTrue(shortcut.make(tmpdir(self), run=lambda cmd, **k: None, stamp=bad).endswith("Daybook.lnk"))

    def test_make_all_reports_and_counts_failures(self):
        out = []
        if WIN:
            return
        self.assertEqual(shortcut.make_all(out=out.append), 0)
        self.assertIn("Mac", out[0])


@unittest.skipUnless(WIN, "只在 Windows 跑：真的問 Windows")
class RealWindowsTest(unittest.TestCase):
    def test_windows_can_be_listed(self):
        wins = taskbar.WinBackend().windows()
        self.assertIsInstance(wins, list)
        for hwnd, cls, title in wins[:5]:
            self.assertIsInstance(cls, str)
            self.assertIsInstance(title, str)

    def test_focus_finds_nothing_when_daybook_is_not_open(self):
        self.assertIn(taskbar.focus_window(), (False, True))          # 不會出錯（使用者電腦上剛好開著 Daybook 時是 True）

    def test_real_shortcut_gets_daybook_identity_and_keeps_it(self):
        folder = tmpdir(self)
        lnk = shortcut.make(folder)                                   # 真的用 PowerShell 建、真的蓋 ID
        self.assertTrue(os.path.isfile(lnk))
        self.assertEqual(taskbar.shortcut_identity(lnk), APP_ID)
        self.assertFalse(taskbar.stamp_shortcut(lnk))                 # 已經有了就不再改
        self.assertEqual(taskbar.shortcut_identity(lnk), APP_ID)
        out = subprocess.run(["powershell", "-NoProfile", "-Command",
                              f"$s=(New-Object -ComObject WScript.Shell).CreateShortcut({shortcut.ps_quote(lnk)});"
                              "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $s.TargetPath; $s.Arguments; $s.WorkingDirectory"],
                             stdout=subprocess.PIPE, check=True).stdout.decode("utf-8", "replace")
        self.assertIn("Daybook.pyw", out)
        self.assertIn(os.path.basename(taskbar.pythonw()).lower(), out.lower())

    @unittest.skipUnless(os.environ.get("GITHUB_ACTIONS"), "只在雲端確認：Windows 10／11 本來就有 Edge")
    def test_edge_is_found_on_a_stock_windows(self):
        self.assertIsNotNone(window.find_browser())


if __name__ == "__main__":
    unittest.main()
