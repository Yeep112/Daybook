"""資料出口的清單：新增一個會把資料送出去的地方，沒有登記就不能發佈（使用者 2026-12-24：隱私要能滾動調整，不能只靠記得）。

清單在 tests/fixtures/exits.json。這個測試沒過時，不要只把名字補上去：先照 docs/隱私.md「多一個出口的時候」做。
"""
import ast
import glob
import json
import os
import re
import unittest

from daybook import hub

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NET = {"socket", "socketserver", "subprocess", "webbrowser", "ssl", "smtplib", "ftplib", "http.client", "urllib.request", "urllib.error", "asyncio", "multiprocessing"}


def read(*p):
    with open(os.path.join(ROOT, *p), encoding="utf-8") as f:
        return f.read()


class ExitsTest(unittest.TestCase):
    def setUp(self):
        self.known = json.loads(read("tests", "fixtures", "exits.json"))
        self.ask = "多了一個資料出口，還沒登記：先看 docs/隱私.md「多一個出口的時候」"

    def pick(self, start):
        return next(v for k, v in self.known.items() if k.startswith(start))

    def test_every_address_is_listed(self):
        for name, start, kind in (("server.py", "自己的視窗", "api"), ("phone.py", "配對過的手機", "sync")):
            found = sorted(set(re.findall(r'"(/%s/[a-z-]+)"' % kind, read("daybook", name))))
            self.assertEqual(found, sorted(self.pick(start)), self.ask)

    def test_every_module_that_can_reach_out_is_listed(self):
        found = {}
        for path in glob.glob(os.path.join(ROOT, "daybook", "*.py")):
            names = set()
            for node in ast.walk(ast.parse(read(path))):
                mods = [a.name for a in node.names] if isinstance(node, ast.Import) else [node.module or ""] if isinstance(node, ast.ImportFrom) and not node.level else []
                names.update(m for m in mods if m in NET)
            if names:
                found[os.path.basename(path)] = sorted(names)
        self.assertEqual(found, self.pick("Python"), self.ask)

    def test_every_place_the_page_sends_from_is_listed(self):
        send = re.compile(r"\bfetch\(|navigator\.share|window\.open|sendBeacon|XMLHttpRequest|WebSocket|EventSource|RTCPeer")
        found = {}
        for path in glob.glob(os.path.join(ROOT, "docs", "*.js")):
            n = sum(1 for line in read(path).splitlines() if send.search(line))
            if n:
                found[os.path.basename(path)] = n
        self.assertEqual(found, self.pick("畫面"), self.ask)

    def test_every_other_app_the_page_can_open_is_listed(self):
        """網址也能把東西交給別的 App（shortcuts://、mailto: 這類，v0.47.0 開始有）：每一個都要登記；請「捷徑」跑東西只有 runShortcut 一個地方，叫得到它的只有 ringUrl（秒數）和 calUrl（日期和幾點開始）。"""
        found, scheme = set(), re.compile(r"""["'`]((?!https?://)[a-z][a-z0-9+.-]*://[^"'`]*|(?:mailto|tel|sms|intent|webcal|facetime|geo|maps|line|tg|whatsapp):[^"'`]*)""")
        for ext in ("*.js", "*.mjs", "*.html"):
            for path in glob.glob(os.path.join(ROOT, "docs", ext)):
                found.update(scheme.findall(read(path)))
        self.assertEqual(sorted(found), sorted(self.pick("iPhone")), self.ask)
        core, app = read("docs", "core.js"), read("docs", "app.js")
        self.assertEqual((core.count("shortcuts://"), core.count("shortcuts://run-shortcut")), (1, 1))
        self.assertEqual(re.findall(r"function (\w+)\([^)]*\) \{[^\n]*runShortcut\(", core), ["ringUrl", "calUrl"], self.ask)
        self.assertEqual(core.count("runShortcut("), 3, "一個是它自己，兩個是上面那兩種")
        self.assertNotIn("runShortcut:", core, "不給別的檔用")
        self.assertNotIn("run-shortcut", app, "請「捷徑」跑東西只能經過 C.ringUrl、C.calUrl")

    def test_the_card_other_programs_read_has_nothing_new(self):
        class Fake:
            def stats(self, today):
                return {"today": 1, "late": 2, "done": 0, "someday": 3}
        with open(hub.write_status(Fake(), "2036-03-12"), encoding="utf-8") as f:
            data = json.load(f)
        self.assertLessEqual(set(data), set(self.pick("Yeep Hub")), self.ask)


if __name__ == "__main__":
    unittest.main()
