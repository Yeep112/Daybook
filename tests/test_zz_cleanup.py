"""最後跑：測試留下的暫存資料夾都要刪掉（固定規則：測試用的暫存資料用完就刪）。

只算這一輪測試留下的；以前中斷的測試留下、超過一小時沒動的，這裡順便刪掉（不然之後每次收更新都被它擋）。
"""
import glob
import os
import tempfile
import time
import unittest

from tests.helpers import rmtree

OLD_S = 3600


class CleanupTest(unittest.TestCase):
    def test_no_leftovers(self):
        mine = os.environ.get("DAYBOOK_TESTDATA", "")
        start = float(os.environ.get("DAYBOOK_TEST_START") or time.time())
        left = []
        for pat in ("daybook-test-*", "daybook-selftest-*", "daybook-testdata-*"):
            for p in glob.glob(os.path.join(tempfile.gettempdir(), pat)):
                if mine and os.path.abspath(p) == os.path.abspath(mine):
                    continue
                try:
                    mtime = os.path.getmtime(p)
                except OSError:
                    continue
                if mtime < start - 5:
                    if time.time() - mtime > OLD_S:
                        rmtree(p)
                    continue
                left.append(p)
        self.assertEqual(left, [], "測試留下了暫存資料夾")

    def test_tests_did_not_write_into_the_repo(self):
        from tests.helpers import ROOT
        for name in ("data", "backup", "settings.json", "run.json"):
            self.assertFalse(os.path.exists(os.path.join(ROOT, name)), name)


if __name__ == "__main__":
    unittest.main()
