"""和 Tallomi 互相顯示行程（daybook/tallomi.py）：全部用編的資料、暫存資料夾；不碰真的 %LOCALAPPDATA%\\Yeep\\share。"""
import json
import os
import time
from unittest import mock

from daybook import app, hub, tallomi
from daybook.store import Store
from tests.helpers import note, tmpdir, todo
from tests.test_phone import PhoneCase
from tests.test_server import ServerCase

NOW = 2_000_000_000.0                                      # 2033-05-18
DAY = time.strftime("%Y-%m-%d", time.localtime(NOW))


def event(i, text="看牙醫", date=DAY, **kw):
    return dict({"id": f"e{i:011d}", "t": "event", "u": 1000, "c": 1000, "by": "pc-test", "text": text, "date": date, "tags": []}, **kw)


class Shared:
    """自己的交換資料夾。"""

    def share(self):
        self.box = tmpdir(self, "share")
        p = mock.patch.dict(os.environ, {"YEEP_SHARE_DIR": self.box})
        p.start()
        self.addCleanup(p.stop)

    def put(self, name, data):
        with open(os.path.join(self.box, name), "w", encoding="utf-8") as f:
            f.write(data if isinstance(data, str) else json.dumps(data, ensure_ascii=False))

    def get(self, name):
        with open(os.path.join(self.box, name), encoding="utf-8") as f:
            return json.load(f)

    def there(self, *items, **kw):
        """Tallomi 打開了同步：它的檔。"""
        self.put("tallomi-events.json", dict({"yeepshare": 1, "app": "tallomi", "at": 5, "phone": 443,
                                              "items": list(items) or [{"id": "7@" + DAY, "name": "聚餐", "date": DAY, "to": "", "time": "18:30", "end": "20:00"}]}, **kw))


class FilesTest(Shared, ServerCase):
    def setUp(self):
        super().setUp()
        self.share()

    def files(self):
        return sorted(os.listdir(self.box))

    def test_nothing_happens_when_he_did_not_turn_it_on(self):
        self.state.store.put([event(1)])
        self.assertFalse(tallomi.write(self.state.store, True, NOW))
        self.assertEqual(self.files(), [])
        self.assertEqual(self.api("GET", "/api/tallomi")[1], {"sig": ""})
        self.assertEqual(self.api("POST", "/api/tallomi", {"date": DAY})[1], {"how": ""})
        self.assertEqual(self.files(), [], "沒有連著：什麼檔都不留")

    def test_only_events_go_over_and_only_name_day_time(self):
        self.there()
        self.state.store.put([event(1, "看牙醫", at="10:00", end="11:30"), event(2, "很久以前", date="2030-01-01"), event(3, "很久以後", date="2036-01-01"), event(4, "刪掉的", x=1),
                              todo(1, "秘密待辦", date=DAY), note(1, "秘密日誌", date=DAY), dict(todo(2, "p"), t="page", title="秘密記事", text="內容"),
                              dict(todo(5, "p"), id="vlt0123456789abcdef", t="page", title="上鎖的內容（請更新 Daybook 再看，不要在這裡改）", text="dbv1:vlk0123456789abcdef:AAAA:BBBB"),
                              todo(3, "房租", date=DAY, rep="month", fix={"day": 18, "mon": DAY[:7], "amt": 12000, "grp": "pay"})])
        self.assertTrue(tallomi.write(self.state.store, True, NOW))
        with open(os.path.join(self.box, "daybook-events.json"), encoding="utf-8") as f:
            text = f.read()
        data = json.loads(text)
        self.assertEqual(data["items"], [{"id": "e00000000001", "name": "看牙醫", "date": DAY, "to": "", "time": "10:00", "end": "11:30"}], "到幾點：v0.48.0 起給（問過兩次）")
        for word in ("秘密", "房租", "12000", "刪掉", "pc-test", "上鎖", "dbv1", "vlt"):
            self.assertNotIn(word, text)
        known = json.loads(self.read_fixture())
        key = next(k for k in known if k.startswith("和 Tallomi"))
        self.assertEqual(sorted(data), known[key]["daybook-events.json"])
        self.assertEqual(sorted(data["items"][0]), known[key]["每一個行程"])
        self.assertEqual(data["phone"], 8444)

    def test_a_repeating_event_is_there_every_time_from_today_on(self):
        self.there()
        day = lambda n: time.strftime("%Y-%m-%d", time.localtime(NOW + n * 86400))
        self.state.store.put([event(1, "小組討論", date=day(-21), at="10:00", end="12:00", rep="week", skip=[day(7)], rem=60, cd=1), event(2, "結束了的課", date=day(-21), rep="week", till=day(-1)),
                              event(3, "以後才開始", date=day(9), rep="week", ev=2, till=day(30)), event(4, "只有一次", date=day(-3), at="08:00")])
        tallomi.write(self.state.store, False, NOW)
        items = self.get("daybook-events.json")["items"]
        mine = lambda name: [(x["date"], x["time"], x["end"]) for x in items if x["name"] == name]
        weeks = [(day(n), "10:00", "12:00") for n in range(0, tallomi.AHEAD + 1, 7) if n != 7]
        self.assertEqual(mine("小組討論"), weeks, "今天起每一次；以前的、不去的那一次沒有")
        self.assertEqual(len(weeks), 57)
        self.assertEqual((mine("結束了的課"), mine("只有一次")), ([], [(day(-3), "08:00", "")]))
        self.assertEqual(mine("以後才開始"), [(day(9), "", ""), (day(23), "", "")])
        ids = [x["id"] for x in items]
        self.assertEqual((len(set(ids)), ids[1]), (len(ids), "e00000000001@" + day(0)))
        self.assertTrue(all(tallomi._ID.match(i) for i in ids), "Tallomi 收得下的代號")
        self.assertTrue(all(sorted(x) == ["date", "end", "id", "name", "time", "to"] for x in items), "怎麼重複、不去的那幾天、提早多久提醒都不過去")
        with open(os.path.join(self.box, "daybook-events.json"), encoding="utf-8") as f:
            self.assertNotRegex(f.read(), r'"(rep|wd|ev|till|skip|rem|cd)"')
        tallomi.write(self.state.store, False, NOW + 86400)
        self.assertEqual([x["date"] for x in self.get("daybook-events.json")["items"] if x["name"] == "小組討論"][0], day(14), "過了的那一次就不在了")

    def test_very_many_are_cut_far_away_not_near(self):
        self.there()
        self.state.store.put([event(i, "每天的事" + "長" * 200, rep="day", at="09:00") for i in range(9)])
        tallomi.write(self.state.store, False, NOW)
        items = self.get("daybook-events.json")["items"]
        self.assertEqual((len(items), items[0]["date"]), (tallomi.MAX_ITEMS, DAY))
        self.assertLess(os.path.getsize(os.path.join(self.box, "daybook-events.json")), tallomi.MAX_BYTES, "太大的話 Tallomi 會整個不收")

    def read_fixture(self):
        with open(os.path.join(os.path.dirname(__file__), "fixtures", "exits.json"), encoding="utf-8") as f:
            return f.read()

    def test_written_only_when_something_changed(self):
        self.there()
        self.state.store.put([event(1)])
        self.assertTrue(tallomi.write(self.state.store, False, NOW))
        self.assertFalse(tallomi.write(self.state.store, False, NOW))
        self.state.store.put([event(1, "改了", u=2000)])
        self.assertTrue(tallomi.write(self.state.store, False, NOW))
        self.assertEqual(self.get("daybook-events.json")["items"][0]["name"], "改了")
        self.assertEqual(self.get("daybook-events.json")["phone"], 0)

    def test_turned_off_over_there_our_file_goes_too(self):
        self.there()
        self.state.store.put([event(1)])
        tallomi.write(self.state.store, False, NOW)
        os.remove(os.path.join(self.box, "tallomi-events.json"))
        tallomi.write(self.state.store, False, NOW)
        self.assertEqual(self.files(), [])

    def test_a_broken_or_strange_file_is_nothing(self):
        for bad in ("{", "[]", '{"app": "tallomi"}', json.dumps({"app": "other", "yeepshare": 1, "items": []}), json.dumps({"app": "tallomi", "yeepshare": 2, "items": []})):
            self.put("tallomi-events.json", bad)
            self.assertIsNone(tallomi.read(), bad)
        self.there({"id": "../x", "name": "a", "date": DAY}, {"id": "1", "name": "", "date": DAY}, {"id": "2", "name": "b", "date": "2033-02-30"}, 5,
                   {"id": "3", "name": " 好\n的 ", "date": DAY, "to": "2000-01-01", "time": "99:00", "amount": 500}, {"id": "3", "name": "重複", "date": DAY}, phone="443")
        got = tallomi.read()
        self.assertEqual(got["items"], [{"id": "3", "name": "好 的", "date": DAY, "to": "", "time": "", "end": ""}])
        self.assertEqual(got["phone"], 0)

    def test_the_window_gets_them_once_and_ours_go_over_right_away(self):
        self.state.store.put([event(1, date=time.strftime("%Y-%m-%d"))])
        self.there()
        code, got = self.api("GET", "/api/tallomi")[:2]
        self.assertEqual((code, [x["name"] for x in got["items"]], got["phone"]), (200, ["聚餐"], 443))
        self.assertEqual(len(self.get("daybook-events.json")["items"]), 1)
        again = self.api("GET", "/api/tallomi?sig=" + got["sig"])[1]
        self.assertEqual(again, {"sig": got["sig"], "rev": self.state.store.rev, "go": None})
        self.assertEqual(self.req("GET", "/api/tallomi", key=False)[0], 403)

    def test_what_tallomi_sent_is_in_nothing_we_keep(self):
        self.there()
        self.state.store.put([todo(1, "普通待辦", date=DAY)])
        self.api("GET", "/api/tallomi")
        self.assertNotIn("聚餐", json.dumps(self.api("GET", "/api/items")[1], ensure_ascii=False))
        self.assertNotIn("聚餐", json.dumps(self.api("GET", "/api/changes?rev=0")[1], ensure_ascii=False))
        with open(self.state.store.own_path, encoding="utf-8") as f:
            self.assertNotIn("聚餐", f.read())
        with open(hub.write_status(self.state.store, DAY), encoding="utf-8") as f:
            self.assertNotIn("聚餐", f.read())

    def test_asked_to_open_a_day(self):
        now = int(time.time() * 1000)
        self.put("to-daybook.json", {"at": now, "date": DAY})
        self.assertEqual(tallomi.take(), {}, "沒有連著：不理，也不留著")
        self.assertEqual(self.files(), [])
        self.there()
        for ask, want in (({"at": now, "date": DAY}, {"date": DAY}), ({"at": now - 700000, "date": DAY}, {}), ({"at": now, "date": "../../x"}, {}), ({"date": DAY}, {}), ("{", {})):
            self.put("to-daybook.json", ask)
            self.assertEqual(tallomi.take(), want, ask)
            self.assertNotIn("to-daybook.json", self.files())
        self.put("to-daybook.json", {"at": now, "date": DAY})
        self.assertEqual(self.api("GET", "/api/tallomi")[1]["go"], {"date": DAY})

    def test_asking_tallomi_takes_a_day_or_a_name_never_an_amount(self):
        self.there()
        self.assertEqual(self.api("POST", "/api/tallomi", {"name": "房租", "amount": 12000, "amt": 12000})[1], {"how": "left"})
        got = self.get("to-tallomi.json")
        self.assertEqual(({k: v for k, v in got.items() if k != "at"}, sorted(got)), ({"name": "房租"}, ["at", "name"]))
        self.assertEqual(self.api("POST", "/api/tallomi", {"date": DAY, "name": "x"})[1], {"how": "left"})
        self.assertEqual(self.get("to-tallomi.json")["date"], DAY)
        self.assertEqual(self.api("POST", "/api/tallomi", {"name": "  "})[1], {"how": ""})
        desk = os.path.join(self.box, "Desktop")
        os.makedirs(desk)
        lnk = os.path.join(desk, "Tallomi.lnk")
        with open(lnk, "w", encoding="utf-8") as f:
            f.write("x")
        started = []
        with mock.patch.dict(os.environ, {"USERPROFILE": self.box, "APPDATA": ""}):
            self.assertEqual(tallomi.shortcut(), "", "電腦上就算真的有 Tallomi 的捷徑，測試也看不到（v0.37.0 收更新時真的開了使用者的 Tallomi）")
            self.assertEqual(self.api("POST", "/api/tallomi", {"date": DAY})[1], {"how": "left"})
            os.environ.pop("DAYBOOK_TALLOMI_LNK")
            self.assertEqual(tallomi.ask(date=DAY, start=started.append), "open")
        self.assertEqual(started, [lnk])

    def test_the_program_writes_when_it_opens_and_when_something_changes(self):
        self.there()
        today = time.strftime("%Y-%m-%d")
        lines = []

        def talk(line):
            port, key = line.split("127.0.0.1:")[1].split("/?k=")
            lines.append(os.path.isfile(os.path.join(self.box, "daybook-events.json")))
            app.call(int(port), key, "/api/put", {"items": [event(1, "新的行程", today)]})
            lines.append(self.get("daybook-events.json")["items"][0]["name"])
        app.start(no_window=True, seconds=0.2, out=talk, sleep=lambda s: time.sleep(0.05))
        self.assertEqual(lines, [True, "新的行程"])


class PhoneTest(Shared, PhoneCase):
    def setUp(self):
        super().setUp()
        self.share()
        self.on()
        self.token = self.pair()

    def run_sync(self, items=(), **more):
        return self.api("/sync/run", dict({"epoch": "", "rev": 0, "items": list(items)}, **more), self.token)[1]

    def test_the_paired_phone_gets_them_when_it_asks(self):
        got = self.run_sync(tal="")
        self.assertEqual((got["full"], "tal" in got), (True, False))
        self.there()
        got = self.run_sync(tal="")
        self.assertEqual([x["name"] for x in got["tal"]["items"]], ["聚餐"])
        sig = got["tal"]["sig"]
        self.assertNotIn("tal", self.run_sync(tal=sig))
        self.assertNotIn("tal", self.run_sync(), "舊的手機沒有問：不給")
        os.remove(os.path.join(self.box, "tallomi-events.json"))
        self.assertEqual(self.run_sync(tal=sig)["tal"], {"sig": ""})

    def test_an_event_from_the_phone_reaches_tallomi(self):
        self.there()
        self.state.on_change = lambda: tallomi.write(self.state.store, True, NOW)
        self.run_sync([event(1, "手機打的", by="m-1")])
        self.assertEqual([x["name"] for x in self.get("daybook-events.json")["items"]], ["手機打的"])


class FolderTest(Shared, ServerCase):
    def test_tests_never_touch_the_real_folder(self):
        with mock.patch.dict(os.environ, {"YEEPHUB_STATUS_DIR": "/s"}):
            os.environ.pop("YEEP_SHARE_DIR", None)
            self.assertEqual(tallomi.folder(), os.path.join("/s", "_share"))

    def test_two_versions_of_an_event_changed_at_once(self):
        from daybook.store import spare
        one = Store(tmpdir(self, "x"), "pc-a").load()
        one.put([event(1, "長" * 120)])
        got = one.put([spare(one.map["e00000000001"], 5000, "pc-a")])
        self.assertTrue(got and got[0]["text"].endswith("（同時改的另一版）"), "名稱很長也放得下說明")
