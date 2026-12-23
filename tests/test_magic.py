"""讀 Magic Tool 的研究日誌（只讀）。資料全部是編的。"""
import json
import os
import unittest
from unittest import mock

from daybook import magic
from tests.helpers import tmpdir


def entry(i, samples, kind="rie", **kw):
    return dict({"id": f"e{i}", "time": f"2036-03-{i:02d} 10:00", "user": "me", "samples": samples, "kind": kind, "raw": f"第{i}步", "supersedes": "", "state": "ok"}, **kw)


class MagicTest(unittest.TestCase):
    def setUp(self):
        self.dir = tmpdir(self, "magic")
        p = mock.patch.dict(os.environ, {"DAYBOOK_MAGIC": self.dir})
        p.start()
        self.addCleanup(p.stop)

    def write(self, rows, name="journal_cache.json"):
        with open(os.path.join(self.dir, name), "w", encoding="utf-8") as f:
            json.dump(rows, f, ensure_ascii=False)

    def test_steps_of_one_sample(self):
        self.write([entry(3, ["A012"], "marker", n=2), entry(1, ["a 012", "B034"]), entry(2, ["A0123"]), entry(4, ["A012"], "import", time="", raw="", note="舊的")])
        self.write([entry(5, ["A012"], "result", result={"r_ohm": 1700, "sc_contact": True, "tc_k": 7.2}), entry(3, ["A012"], "marker", n=2)], "journal_outbox.json")
        got = magic.steps("a012")
        self.assertEqual([(s["date"], s["time"], s["what"], s["text"]) for s in got],
                         [("", "", "舊資料", "舊的"), ("2036-03-01", "10:00", "RIE", "第1步"), ("2036-03-03", "10:00", "Marker 2", "第3步"), ("2036-03-05", "10:00", "結果", "R 1700 Ω、超導、Tc 7.2 K")])
        self.assertEqual({s["who"] for s in got}, {""})

    def test_edits_and_deletes(self):
        self.write([entry(1, ["A"]), entry(2, ["A"], raw="改過", supersedes="e1"), entry(3, ["A"]), entry(4, ["A"], supersedes="e3", state="deleted")])
        self.assertEqual([s["text"] for s in magic.steps("A")], ["改過"])

    def test_same_number_from_two_people(self):
        self.write([entry(1, ["150"]), entry(2, ["150"], user="other")])
        self.assertEqual([s["who"] for s in magic.steps("150")], ["me", "other"])

    def test_missing_or_broken(self):
        self.assertEqual(magic.steps("A"), [])
        for bad in ("{", '{"a": 1}', '[1, null, {"id": 5}, {"id": "x", "samples": "A"}, {"id": "y", "samples": ["A"], "kind": 5, "time": 3, "raw": null}]'):
            with open(os.path.join(self.dir, "journal_cache.json"), "w", encoding="utf-8") as f:
                f.write(bad)
            self.assertLessEqual(len(magic.steps("A")), 1)
        for odd in ("", None, 5, "  "):
            self.assertEqual(magic.steps(odd), [])
        with mock.patch.dict(os.environ, {"DAYBOOK_MAGIC": ""}):
            self.assertEqual(magic.steps("A"), [])

    def test_never_writes(self):
        self.write([entry(1, ["A"])])
        before = os.stat(os.path.join(self.dir, "journal_cache.json")).st_mtime_ns
        magic.steps("A")
        self.assertEqual((os.listdir(self.dir), os.stat(os.path.join(self.dir, "journal_cache.json")).st_mtime_ns), (["journal_cache.json"], before))


if __name__ == "__main__":
    unittest.main()
