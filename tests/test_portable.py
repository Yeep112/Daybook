"""Windows 免安裝版（tools/make_portable.py）。這裡用假的 Python zip；真的那一份在雲端的 Windows 上做、真的打開。"""
import hashlib
import importlib.util
import io
import os
import subprocess
import unittest
import zipfile
from unittest import mock

from daybook import server
from tests.helpers import ROOT, tmpdir

spec = importlib.util.spec_from_file_location("make_portable", os.path.join(ROOT, "tools", "make_portable.py"))
mp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mp)


def fake_python() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("pythonw.exe", b"MZ")
        z.writestr("python312._pth", "python312.zip\r\n.\r\n\r\n#import site\r\n")
    return buf.getvalue()


class PortableTest(unittest.TestCase):
    def setUp(self):
        self.out = tmpdir(self, "dist")
        self.zip = mp.build(fake_python(), self.out)

    def test_what_is_inside(self):
        with zipfile.ZipFile(self.zip) as z:
            names = z.namelist()
            self.assertTrue(all(n.startswith("Daybook/") for n in names))
            for want in ("Daybook/Daybook.bat", "Daybook/Daybook.pyw", "Daybook/python/pythonw.exe", "Daybook/daybook/app.py", "Daybook/daybook/yeep_core/pptx.py", "Daybook/docs/index.html",
                         "Daybook/docs/demo.js", "Daybook/assets/daybook.ico", "Daybook/release.json", "Daybook/yeep.json", "Daybook/LICENSE", "Daybook/請先看這裡.txt"):
                self.assertIn(want, names)
            self.assertEqual([n for n in names if "/tools/" in n], ["Daybook/tools/lock.py"])      # 只有設定防火牆要用的
            for bad in ("tests", ".git", "收更新", "worklog", "CLAUDE", "__pycache__", ".jsonl"):
                self.assertFalse([n for n in names if bad in n], bad)
            self.assertEqual(z.read("Daybook/python/python312._pth").split(), [b"python312.zip", b".", b"#import", b"site", b".."])
            with open(os.path.join(ROOT, "開啟 Daybook.bat"), "rb") as f:
                self.assertEqual(z.read("Daybook/Daybook.bat"), f.read())
            self.assertIn("v" + mp.version(), z.read("Daybook/請先看這裡.txt").decode("utf-8-sig"))
        self.assertEqual(os.listdir(self.out), [mp.NAME])

    def test_the_download_is_checked(self):
        self.assertTrue(mp.URL.startswith("https://www.python.org/ftp/python/" + mp.PYTHON + "/"))
        self.assertRegex(mp.SHA256, r"^[0-9a-f]{64}$")
        with self.assertRaises(ValueError):
            mp.checked(b"something else")
        self.assertEqual(mp.checked(b"x", hashlib.sha256(b"x").hexdigest()), b"x")

    def test_bats_use_the_python_that_comes_along_first(self):
        for name in ("開啟 Daybook.bat", "安裝捷徑.bat", "設定防火牆.bat"):
            with open(os.path.join(ROOT, name), "rb") as f:
                raw = f.read()
            text = raw.decode("ascii")
            self.assertLess(text.index(r"%~dp0python\python"), text.index("where py"))
            self.assertIn(b"\r\n", raw)

    def test_release_is_only_made_after_publishing(self):
        with open(os.path.join(ROOT, ".github", "workflows", "release.yml"), encoding="utf-8") as f:
            text = f.read()
        self.assertRegex(text, r"branches: \[main\]")
        self.assertIn("if: github.ref == 'refs/heads/main'", text)
        self.assertIn(mp.NAME, text)
        with open(os.path.join(ROOT, "README.md"), encoding="utf-8") as f:
            self.assertIn("releases/latest/download/" + mp.NAME, f.read())

    @unittest.skipUnless(os.name == "nt", "只有 Windows")
    def test_powershell_accepts_the_folder_picker(self):
        """只檢查語法，不跳視窗。"""
        code = "[ScriptBlock]::Create($env:DAYBOOK_PS) | Out-Null"
        subprocess.run(["powershell", "-NoProfile", "-Command", code], env=dict(os.environ, DAYBOOK_PS=server.PICK_PS), check=True)


class PickFolderTest(unittest.TestCase):
    """免安裝版的 Python 沒有 tkinter：改用 Windows 自己的視窗。"""

    def run_with(self, platform, codes):
        calls = []

        def run(cmd, **kw):
            calls.append(cmd[0])
            code = codes[len(calls) - 1]
            if code == 0:
                with open(kw["env"]["DAYBOOK_PICK"] if "env" in kw else cmd[-1], "w", encoding="utf-8") as f:
                    f.write("D:\\資料 夾")
            return mock.Mock(returncode=code)
        with mock.patch.object(server.subprocess, "run", run), mock.patch.object(server.sys, "platform", platform):
            return server.pick_folder(), calls

    def test_fallback(self):
        self.assertEqual(self.run_with("win32", [1, 0])[0], "D:\\資料 夾")
        self.assertEqual(self.run_with("win32", [1, 0])[1][1], "powershell")
        self.assertEqual(self.run_with("win32", [0])[0], "D:\\資料 夾")
        self.assertIsNone(self.run_with("win32", [1, 1])[0])
        self.assertEqual(self.run_with("darwin", [1]), (None, [mock.ANY]))


if __name__ == "__main__":
    unittest.main()
