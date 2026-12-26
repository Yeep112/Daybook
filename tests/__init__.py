"""測試一律不碰這台電腦真的 Daybook 資料、Yeep Hub 的即時數據和收件匣：先把資料夾都指到暫存，跑完刪掉。"""
import atexit
import os
import tempfile
import time

_DATA = tempfile.mkdtemp(prefix="daybook-testdata-")
os.environ["DAYBOOK_TESTDATA"] = _DATA
os.environ["DAYBOOK_TEST_START"] = str(time.time())                 # 這一輪幾點開始（清理測試只算這一輪留下的）
os.environ["DAYBOOK_HOME"] = os.path.join(_DATA, "home")            # 設定、資料、備份、視窗暫存
os.environ["YEEPHUB_STATUS_DIR"] = os.path.join(_DATA, "status")    # Yeep Hub 卡片的即時數據
os.environ["YEEP_MSG_DIR"] = os.path.join(_DATA, "inbox")           # 軟體之間的訊息
os.environ["YEEP_NO_GH_TOKEN"] = "1"                                # 測試不借用 GitHub 登入
os.environ["DAYBOOK_TEST_NO_NETWORK"] = "1"
os.environ["DAYBOOK_TAILSCALE"] = ""                                # 測試不碰真的 Tailscale（空的 = 沒裝）
os.environ["DAYBOOK_MAGIC"] = ""                                    # 也不讀真的 Magic Tool 日誌
os.environ["DAYBOOK_RUN_VALUE"] = "off"                             # 也不碰「登入時自動啟動」
os.environ["DAYBOOK_TALLOMI_LNK"] = ""                              # 也不去開真的 Tallomi（空的 = 沒有捷徑；v0.37.0 在使用者電腦上真的開了）
os.environ.pop("YEEP_RECEIVE_BY", None)                             # 收更新的紀錄：測試一律當成「資料夾」

from tests.helpers import rmtree  # noqa: E402

atexit.register(rmtree, _DATA)

# 收更新紀錄（yeep-core receivemark）只能讀寫暫存資料夾裡的：測試碰到真的開發資料夾就失敗（在雲端也抓得到）。
from daybook.yeep_core import receivemark as _RM  # noqa: E402
from daybook.yeep_core import testguard as _TG  # noqa: E402



def _no_real_programs(what):
    """測試不能打開使用者電腦上真的東西（資料夾、捷徑、瀏覽器）：要測就傳替身進去。丟 AssertionError 才不會被程式裡的 except OSError 吃掉。"""
    def stop(*args, **_kw):
        raise AssertionError(f"測試想用 {what} 打開真的東西（{str(args[:1])[:80]}）：請傳替身進去")
    return stop


import webbrowser  # noqa: E402

if hasattr(os, "startfile"):
    os.startfile = _no_real_programs("os.startfile")
webbrowser.open = _no_real_programs("webbrowser.open")

_TG.guard_receivemark(_RM, hint="收更新的測試要在 tests.helpers.tmpdir() 做的資料夾裡跑")


# 沒過的測試，最後再列一次名字（v0.38.0）：收更新的紀錄只留最後幾行，以前看不到是哪一個。
# 放在這裡、不改 tools/receive.py：收的時候跑的是新版的測試，下一次收就有用。只印名字和錯誤的種類，不印內容（訊息裡可能有路徑）。
def _name_the_failures():
    import atexit
    import sys
    import unittest
    bad = []

    def note(test, err):
        line = f"{test.id()}（{err[0].__name__}）"
        if line not in bad:
            bad.append(line)

    for name in ("addError", "addFailure"):
        def wrap(self, test, err, _old=getattr(unittest.TestResult, name)):
            note(test, err)
            return _old(self, test, err)
        setattr(unittest.TestResult, name, wrap)
    old_sub = unittest.TestResult.addSubTest

    def sub(self, test, subtest, err):
        if err is not None:
            note(test, err)
        return old_sub(self, test, subtest, err)
    unittest.TestResult.addSubTest = sub

    def tell():
        if bad:
            more = f"，還有 {len(bad) - 5} 個" if len(bad) > 5 else ""
            print("\n沒過的是：" + "、".join(bad[:5]) + more, file=sys.stderr, flush=True)
    atexit.register(tell)


_name_the_failures()
