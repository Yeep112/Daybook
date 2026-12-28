"""規則檔（v0.52.0 拆成兩份）：CLAUDE.md 留「違反了會出事」的，完整的在 docs/rules.md。一條都不能少，也不能再長回去。"""
import re
import unittest

from tests.test_repo import read

LONG = 17000                                                   # CLAUDE.md 最多幾個字：每個對話開工都要整份讀


class RulesTest(unittest.TestCase):
    def setUp(self):
        self.main, self.full = read("CLAUDE.md"), read("docs/rules.md")

    def test_every_rule_is_there_exactly_once(self):
        got = [int(n) for n in re.findall(r"^(\d+)\. ", self.full, re.M)]
        self.assertEqual(sorted(got), list(range(7, max(got) + 1)), "編號不變、不重用；新的接著往下編")
        self.assertGreaterEqual(max(got), 58)
        self.assertEqual([int(n) for n in re.findall(r"^(\d)\. ", self.main, re.M)], [1, 2, 3, 4, 5, 6], "隱私六條整段留在 CLAUDE.md")

    def test_the_index_points_at_every_rule(self):
        rows = re.findall(r"^\| ([^|]+) \| ([\d、]+) \|$", self.main, re.M)
        heads = re.findall(r"^## (.+)$", self.full, re.M)
        self.assertEqual([r[0] for r in rows], heads, "目錄和 docs/rules.md 的節要一樣")
        for (name, nums), part in zip(rows, re.split(r"^## .+$", self.full, flags=re.M)[1:]):
            self.assertEqual([int(n) for n in nums.split("、")], [int(n) for n in re.findall(r"^(\d+)\. ", part, re.M)], name)

    def test_the_short_one_stays_short_and_keeps_what_matters(self):
        self.assertLessEqual(len(self.main), LONG, "新規則寫進 docs/rules.md；這裡只放違反了會出事的")
        for words in ("這樣做會涉及我的隱私", "再三確認", "不能加任何跳過的方法", "通過的不重跑", "只改規則，不單獨出一版", "記事只有本人能看", "絕不用 `funnel`", "docs/rules.md", "只能在記憶體", "原檔不自動刪"):
            self.assertIn(words, self.main)

    def test_the_numbers_in_brackets_exist(self):
        last = max(int(n) for n in re.findall(r"^(\d+)\. ", self.full, re.M))
        part = self.main[self.main.index("### 程式：違反了會出事的"):self.main.index("### 測試")]
        used = {int(n) for m in re.findall(r"（([\d、]+)）$", part, re.M) for n in m.split("、")}
        self.assertTrue(used and max(used) <= last)
        self.assertEqual(len(re.findall(r"^- .*（[\d、]+）$", part, re.M)), len(re.findall(r"^- ", part, re.M)), "每一條都要寫完整的在第幾條")


if __name__ == "__main__":
    unittest.main()
