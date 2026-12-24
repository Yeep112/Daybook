"""和 Yeep Hub 接起來的部分：卡片上的數字（不含內容）、打開時說一聲、帶著資料打開、跟著深淺色。"""
import json
import os
import unittest

from daybook import __version__, hub
from daybook.store import Store
from daybook.yeep_core import hubstatus, yeepmsg
from tests.helpers import note, tmpdir, todo


class HubCase(unittest.TestCase):
    def setUp(self):
        base = tmpdir(self, "hub")
        self._keep = {k: os.environ.get(k) for k in ("YEEPHUB_STATUS_DIR", "YEEP_MSG_DIR")}
        os.environ["YEEPHUB_STATUS_DIR"] = os.path.join(base, "status")
        os.environ["YEEP_MSG_DIR"] = os.path.join(base, "inbox")
        self.addCleanup(self._restore)
        self.store = Store(os.path.join(base, "data"), "pc-test").load()

    def _restore(self):
        for k, v in self._keep.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def status(self):
        return hubstatus.read("daybook")


class StatusTest(HubCase):
    def test_counts_for_today(self):
        s = {"today": 3, "late": 2, "done": 1, "someday": 4}
        self.assertEqual(hub.status_items(s, "2036-01-02"),
                         [("1/2 待辦", "還有 3 項", "info"), ("逾期", "2 項", "warn"), ("沒排日期", "4 項")])

    def test_all_done_and_nothing_planned(self):
        self.assertEqual(hub.status_items({"today": 0, "late": 0, "done": 5, "someday": 0}, "2036-12-23"),
                         [("12/23 待辦", "5 項都做完了", "good")])
        self.assertEqual(hub.status_items({"today": 0, "late": 0, "done": 0, "someday": 0}, "2036-12-23"), [("12/23 待辦", "沒有排")])

    def test_labels_fit_the_card(self):
        for today in ("2036-01-02", "2036-12-31"):
            for row in hub.status_items({"today": 999, "late": 999, "done": 0, "someday": 999}, today):
                self.assertLessEqual(len(row[0]), 12)
                self.assertLessEqual(len(row[1]), 24)

    def test_card_shows_numbers_never_the_text(self):
        self.store.put([todo(1, "很私人的待辦內容", date="2036-01-02"), todo(2, "逾期的私事", date="2035-12-30"),
                        note(1, "日誌裡的秘密 #A012"),
                        dict(todo(3, "秘密的定期定額", date="2036-01-01"), rep="month", fix={"day": 1, "mon": "2036-01", "amt": 987654, "auto": 1, "grp": "inv"}),
                        {"id": "aaaaaaaa9999", "t": "page", "u": 9, "by": "x", "title": "秘密的 SOP", "text": "1. 秘密步驟\n| 秘密 | 參數 |"}])
        path = hub.write_status(self.store, today="2036-01-02")
        with open(path, encoding="utf-8") as f:
            text = f.read()
        for secret in ("私人", "私事", "秘密", "A012", "987654", "987,654"):
            self.assertNotIn(secret, text)
        data = json.loads(text)
        self.assertEqual([(i["label"], i["value"]) for i in data["items"]], [("1/2 待辦", "還有 1 項"), ("逾期", "1 項")])
        self.assertEqual(data["running"], {"version": __version__, "pid": os.getpid()})
        self.assertNotIn("context", data)
        self.assertEqual(os.listdir(os.path.dirname(path)), ["daybook.json"])          # 沒留下暫存檔

    def test_closing_removes_the_running_mark(self):
        hub.write_status(self.store, today="2036-01-02")
        hub.write_status(self.store, today="2036-01-02", running=False)
        self.assertNotIn("running", self.status())

    def test_broken_status_folder_never_breaks_daybook(self):
        blocker = os.path.join(tmpdir(self), "file")
        with open(blocker, "w", encoding="utf-8") as f:
            f.write("x")
        os.environ["YEEPHUB_STATUS_DIR"] = os.path.join(blocker, "status")
        self.assertIsNone(hub.write_status(self.store, today="2036-01-02"))


class MessageTest(HubCase):
    def test_announce_says_which_message_format(self):
        hub.announce()
        self.assertEqual(yeepmsg.announced()["daybook"]["version"], __version__)
        self.assertEqual(yeepmsg.announced()["daybook"]["msg"], yeepmsg.FORMAT)

    def test_open_with_a_date_a_sample_or_a_view(self):
        yeepmsg.send("daybook", "open", "yeephub", {"date": "2036-01-02"})
        self.assertEqual(hub.take_open(), {"date": "2036-01-02"})
        self.assertEqual(hub.take_open(), {})                                # 拿過就沒了
        yeepmsg.send("daybook", "open", "magictool", {"sample": "A012"})
        self.assertEqual(hub.take_open(), {"tag": "A012"})
        yeepmsg.send("daybook", "open", "yeephub", {"view": "todos"})
        self.assertEqual(hub.take_open(), {"view": "todos"})

    def test_last_recognised_message_wins_and_others_are_ignored(self):
        yeepmsg.send("daybook", "open", "yeephub", {"date": "2036-01-02"})
        yeepmsg.send("daybook", "open", "yeephub", {"db": "A012_RT"})         # 不認得的 key
        yeepmsg.send("daybook", "note", "yeephub", text="hi")                 # 不是 open
        self.assertEqual(hub.take_open(), {"date": "2036-01-02"})

    def test_only_known_shapes_are_followed(self):
        for ctx in ({"date": "2036-1-2"}, {"date": "../../x"}, {"view": "settings"}, {"view": "../x"}, {"tag": ""}, {"tag": 5},
                    {"path": "C:\\x"}, None, "x", []):
            self.assertEqual(hub.pick_go(ctx), {}, ctx)
        self.assertEqual(hub.pick_go({"tag": "#" + "長" * 50}), {"tag": "長" * 30})
        self.assertEqual(hub.pick_go({"date": "2036-01-02", "tag": "x"}), {"date": "2036-01-02"})

    def test_accepts_matches_yeep_json(self):
        from tests.helpers import ROOT
        with open(os.path.join(ROOT, "yeep.json"), encoding="utf-8") as f:
            self.assertEqual(tuple(json.load(f)["accepts"]), hub.ACCEPTS)

    def test_follows_hub_theme_only_when_hub_shares_it(self):
        self.assertIsNone(hub.theme())
        yeepmsg.write_prefs("yeephub", theme="dark")
        self.assertEqual(hub.theme(), "dark")
        yeepmsg.clear_prefs()
        self.assertIsNone(hub.theme())


if __name__ == "__main__":
    unittest.main()
