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
os.environ.pop("YEEP_RECEIVE_BY", None)                             # 收更新的紀錄：測試一律當成「資料夾」

from tests.helpers import rmtree  # noqa: E402

atexit.register(rmtree, _DATA)

# 收更新紀錄（yeep-core receivemark）只能讀寫暫存資料夾裡的：測試碰到真的開發資料夾就失敗（在雲端也抓得到）。
from daybook.yeep_core import receivemark as _RM  # noqa: E402
from daybook.yeep_core import testguard as _TG  # noqa: E402

_TG.guard_receivemark(_RM, hint="收更新的測試要在 tests.helpers.tmpdir() 做的資料夾裡跑")
