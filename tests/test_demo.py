"""示範用的假資料（截圖用）：格式和真的一樣、日期跟著今天、不會混進真的資料。"""
import datetime
import json
import os
import unittest
from unittest import mock

from daybook import app, demo
from daybook.store import Store, clean
from tests.helpers import tmpdir, todo

DAY = datetime.date(2036, 3, 12)
NOW = 2_000_000_000_000


class DemoTest(unittest.TestCase):
    def test_items_are_in_the_real_format(self):
        items = demo.items(DAY, NOW)
        self.assertGreaterEqual(len(items), 12)
        self.assertEqual(len({i["id"] for i in items}), len(items))
        for it in items:
            again = clean(it)
            again.pop("tags", None)
            self.assertEqual(again, it)
            self.assertEqual(it["by"], "demo")
            self.assertLess(it["u"], NOW)
        self.assertEqual({i["t"] for i in items}, {"todo", "note", "page"})

    def test_dates_follow_today(self):
        st = Store(tmpdir(self), "pc-x", clock=lambda: NOW / 1000).load()
        st.put(demo.items(DAY, NOW))
        self.assertEqual(st.stats("2036-03-12"), {"today": 2, "late": 1, "done": 2, "someday": 1})
        notes = [i for i in demo.items(DAY, NOW) if i["t"] == "note"]
        self.assertEqual(sorted({n["date"] for n in notes}), ["2036-03-10", "2036-03-11", "2036-03-12"])
        other = demo.items(datetime.date(2037, 1, 1), NOW)
        self.assertIn("2036-12-31", {i.get("date") for i in other})          # 跨年也算得對

    def test_write_makes_a_file_the_app_reads(self):
        folder = os.path.join(tmpdir(self), "data")
        path = demo.write(folder, DAY, NOW)
        self.assertEqual(os.path.basename(path), "daybook-demo.jsonl")
        with open(path, encoding="utf-8") as f:
            self.assertEqual(json.loads(f.readline()), {"daybook": 11, "device": "demo"})
        st = Store(folder, "pc-x", clock=lambda: NOW / 1000).load()
        self.assertEqual(len(st.all()), len(demo.items(DAY, NOW)))
        self.assertEqual(os.listdir(folder), ["daybook-demo.jsonl"])          # 只是讀，不會另外寫檔
        demo.write(folder, DAY, NOW)                                          # 再寫一次（重拍）可以

    def test_never_mixes_into_real_data(self):
        folder = tmpdir(self)
        Store(folder, "pc-real").load().put([todo(1, "真的待辦")])
        with self.assertRaises(ValueError):
            demo.write(folder, DAY, NOW)
        self.assertEqual(os.listdir(folder), ["daybook-pc-real.jsonl"])

    def test_command_line(self):
        out = []
        folder = os.path.join(tmpdir(self), "d")
        with mock.patch("builtins.print", side_effect=lambda *a: out.append(" ".join(map(str, a)))):
            self.assertEqual(app.main(["--demo-data", folder]), 0)
            self.assertEqual(app.main(["--demo-data"]), 1)
            Store(folder, "pc-real").load().put([todo(1, "真的")])
            self.assertEqual(app.main(["--demo-data", folder]), 1)
        self.assertTrue(os.path.isfile(os.path.join(folder, "daybook-demo.jsonl")))
        self.assertIn("假資料寫好了", out[0])
        self.assertIn("✗", out[-1])

    def test_demo_text_is_generic(self):
        text = json.dumps(demo.items(DAY, NOW), ensure_ascii=False)
        for word in ("@", "http", "D:\\", "Users"):
            self.assertNotIn(word, text)


if __name__ == "__main__":
    unittest.main()
