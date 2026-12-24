"""防火牆鎖（daybook/lock.py、tools/lock.py）：這裡用假的；真的加規則、真的試連在雲端的 Windows（tools/lock_check.py）。"""
import importlib.util
import os
import unittest
from unittest import mock

from daybook import lock
from daybook.yeep_core import netlock
from tests.helpers import ROOT, tmpdir
from tests.test_portable import fake_python

spec = importlib.util.spec_from_file_location("daybook_tool_lock", os.path.join(ROOT, "tools", "lock.py"))
tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tool)


class LockTest(unittest.TestCase):
    def setUp(self):
        self.home = tmpdir(self, "lock")
        self.on = []
        self.said = []
        for p in (mock.patch.object(tool, "python_zip", fake_python), mock.patch.object(tool, "outside", lambda: "203.0.113.5"),
                  mock.patch.object(netlock, "probe", lambda home, ip, port=443: not self.on),
                  mock.patch.object(netlock, "status", lambda home, *a: "on" if self.on else "broken" if os.path.isfile(netlock.exe_path(home)) else "off")):
            p.start()
            self.addCleanup(p.stop)

    def setup_(self, add):
        return tool.setup(out=lambda *a: self.said.append(" ".join(a)), home=self.home, add=add)

    def test_setting_it_up(self):
        self.assertEqual(self.setup_(lambda app, home: self.on.append(app) or True), 0)
        self.assertEqual(self.on, ["Daybook"])
        self.assertTrue(os.path.isfile(netlock.exe_path(self.home)))
        self.assertIn("連不出去", self.said[-2])
        self.assertEqual(self.setup_(lambda *a: self.fail("已經有規則，不該再問一次")), 0)

    def test_saying_no_changes_nothing(self):
        self.assertEqual(self.setup_(lambda *a: None), 1)
        self.assertIn("沒有設定", self.said[-1])

    def test_never_claims_it_works_when_it_does_not(self):
        self.assertEqual(self.setup_(lambda *a: True), 1)                       # 說做好了，規則卻不在
        self.assertIn("沒有鎖住", self.said[-1])
        with mock.patch.object(netlock, "probe", lambda *a, **k: True):          # 規則在，卻還是連得出去
            self.assertEqual(self.setup_(lambda app, home: self.on.append(app) or True), 1)
        self.assertIn("還是連得出去", self.said[-1])

    def test_a_bad_download_is_refused(self):
        with mock.patch.object(tool, "python_zip", side_effect=ValueError("不一樣")):
            self.assertEqual(self.setup_(lambda *a: self.fail("不該加規則")), 1)
        self.assertEqual(os.listdir(self.home), [])

    def test_the_page_is_told_the_truth(self):
        with mock.patch.object(lock, "usable", lambda: False):
            self.assertEqual(lock.status(), "")
            self.assertFalse(lock.handover("Daybook.pyw", []))
        with mock.patch.object(lock, "usable", lambda: True), mock.patch.object(lock.paths, "home", lambda: self.home):
            self.on.append(1)
            self.addCleanup(lock._last.__setitem__, 1, None)
            lock._last[1] = None
            self.assertEqual(lock.status(), "broken")                           # 規則在，但現在不是用鎖住的那一份跑
            lock._last[1] = None
            with mock.patch.object(lock.sys, "executable", netlock.exe_path(self.home)):
                self.assertEqual(lock.status(), "on")

    def test_opening_daybook_goes_through_the_lock(self):
        with open(os.path.join(ROOT, "Daybook.pyw"), encoding="utf-8") as f:
            self.assertIn("lock.handover(__file__, sys.argv[1:])", f.read())


if __name__ == "__main__":
    unittest.main()
