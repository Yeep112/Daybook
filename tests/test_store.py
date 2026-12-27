"""電腦版的資料：每台各寫各的檔、合起來看；和畫面（docs/core.js）對同一組資料有一樣的結果。"""
import datetime
import json
import os
import shutil
import time
import unittest

from daybook import store as S
from daybook.store import Store
from tests.helpers import ROOT, note, tmpdir, todo

NOW = 1_800_000_000          # 固定一個時間（2027 年），不跟今天綁死


def clock():
    return NOW


def lines(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(x) for x in f.read().splitlines() if x.strip()]


class ParityTest(unittest.TestCase):
    """tests/fixtures/parity.json：core.js（tests/core.test.js）和 store.py 都要過同一組。"""

    @classmethod
    def setUpClass(cls):
        with open(os.path.join(ROOT, "tests", "fixtures", "parity.json"), encoding="utf-8") as f:
            cls.data = json.load(f)

    def test_what_the_page_cleans_passes_through_unchanged(self):
        for case in self.data["clean"]:
            if case["expect"] is not None:
                self.assertEqual(S.clean(case["expect"]), case["expect"], case["name"])

    def test_event_reminders_follow_the_same_rule(self):
        self.assertGreaterEqual(len(self.data["remind"]), 12)
        for case in self.data["remind"]:
            raw = {"id": "aaaaaaaa9003", "t": "event", "u": 2000, "by": "m-1", "text": "組會", "date": "2036-03-12", "at": case["item"].get("at", "14:00")}
            if case["item"]["rem"] is not None:
                raw["rem"] = case["item"]["rem"]
            now = time.mktime(time.strptime(case["now"], "%Y-%m-%d %H:%M:%S"))
            self.assertEqual(S.event_due(S.clean(raw), now), case["left"], case["name"])

    def test_repeating_events_fall_on_the_same_days(self):
        self.assertGreaterEqual(len(self.data["occurs"]), 9)
        for case in self.data["occurs"]:
            self.assertEqual(S.clean(case["item"]), case["item"], case["name"])
            d, days = case["from"], []
            while d <= case["to"]:
                if S.event_on(case["item"], d):
                    days.append(d)
                d = (datetime.date.fromisoformat(d) + datetime.timedelta(days=1)).isoformat()
            self.assertEqual(days, case["days"], case["name"])
            self.assertEqual(S.event_dates(case["item"], case["from"], case["to"]), case["days"], case["name"])
        self.assertEqual(S.event_dates(self.data["occurs"][4]["item"], "2036-03-17", "2037-03-17"), [], "結束了就沒有下一次")

    def test_ticks_from_both_sides_are_put_together(self):
        page = {"id": "aaaaaaaa9101", "t": "page", "u": 2000, "c": 1000, "by": "pc", "title": "打包", "text": "# 帶\n[ ] 護照\n- [ ] 充電線\n[x] 眼罩"}
        lost = S.clean(dict(page, u=1900, by="m-1", text=page["text"].replace("[ ] 護照", "[x] 護照")))
        kept = S.clean(dict(page, text=page["text"].replace("- [ ] 充電線", "- [x] 充電線")))
        got = S.tick_merge(lost, kept, 5000, "pc")
        self.assertEqual(got[0]["text"], "# 帶\n[x] 護照\n- [x] 充電線\n[x] 眼罩")
        self.assertEqual((got[0]["id"], got[0]["b"], got[0]["u"]), (page["id"], S.ver(kept), 2001))
        self.assertEqual((got[1]["id"], got[1]["x"]), (S.spare_id(lost), 1), "記號：處理過了")
        self.assertEqual(len(S.tick_merge(S.clean(dict(page, u=1900, by="m-1")), kept, 5000, "pc")), 1, "沒有多勾的就不用新的一版")
        for text in (page["text"] + "\n[ ] 牙刷", page["text"].replace("護照", "錢包"), page["text"].replace("# 帶", "# 要帶")):
            self.assertEqual(S.tick_merge(S.clean(dict(lost, text=text)), kept, 5000, "pc"), [], "字也不一樣：照舊留兩份")
        self.assertEqual(S.tick_merge(S.clean(dict(lost, title="別的")), kept, 5000, "pc"), [])

    def test_event_lead_is_cleaned_the_same_way(self):
        got = [c for c in self.data["clean"] if isinstance(c["raw"], dict) and c["raw"].get("t") == "event" and "rem" in c["raw"]]
        self.assertGreaterEqual(len(got), 6)
        for case in got:
            self.assertEqual(S.clean(case["raw"]).get("rem"), case["expect"].get("rem"), case["name"])

    def test_file_names_are_cleaned_the_same_way(self):
        for case in self.data["clean"]:
            if case["name"].startswith("附檔") and case["raw"]["t"] != "todo":
                self.assertEqual(S.clean(case["raw"])["files"], case["expect"]["files"], case["name"])

    def test_rejects_the_same_things(self):
        for case in self.data["clean"]:
            if case["expect"] is None:
                self.assertIsNone(S.clean(case["raw"]), case["name"])

    def test_merge_picks_the_same_winner(self):
        for m in self.data["merges"]:
            target, pulled, last = {}, [], []
            for step in m["steps"]:
                last = S.merge(target, step, m["now"], pulled)
            got = target["bbbbbbbb0001"]
            for k, v in m["win"].items():
                self.assertEqual(got.get(k), v, f"{m['name']}：{k}")
            if "lastApplied" in m:
                self.assertEqual(len(last), m["lastApplied"], m["name"])
            if "pulled" in m:
                self.assertEqual(len(pulled), m["pulled"], m["name"])


class TwoComputersTest(unittest.TestCase):
    """兩台電腦共用一個同步資料夾：各自離線時同時改了同一項，沒留下的那一版要留成副本。"""

    def setUp(self):
        self.a_dir, self.b_dir = tmpdir(self, "a"), tmpdir(self, "b")
        self.now = 2_000_000_000.0
        self.a, self.b = self.open("a"), self.open("b")

    def open(self, who):
        return Store(self.a_dir if who == "a" else self.b_dir, "pc-" + who, clock=lambda: self.now).load()

    def carry(self):
        """同步軟體：把每台自己的檔抄到另一邊。"""
        for src, dst, name in ((self.a_dir, self.b_dir, "daybook-pc-a.jsonl"), (self.b_dir, self.a_dir, "daybook-pc-b.jsonl")):
            if os.path.exists(os.path.join(src, name)):
                shutil.copyfile(os.path.join(src, name), os.path.join(dst, name))

    def write(self, store, text, u, **kw):
        old = store.map.get(note(1)["id"])
        store.put([note(1, text, u=u, by=store.device, **dict({"b": f"{old['u']}|{old['by']}"} if old else {}, **kw))])

    def texts(self, store):
        return sorted(i["text"] for i in store.all() if not i.get("x"))

    def start(self):
        self.write(self.a, "原本", 1000)
        self.carry()
        self.b.refresh()

    def test_both_edited(self):
        self.start()
        self.write(self.a, "甲改", 2000)
        self.write(self.a, "甲再改", 2500)
        self.write(self.b, "乙改", 3000)
        self.carry()
        self.a.refresh()
        self.b.refresh()
        want = ["乙改", "甲再改（同時改的另一版）"]
        self.assertEqual(self.texts(self.a), want)
        self.assertEqual(self.texts(self.b), want)
        self.carry()                                                       # 兩台各做了一份：代號一樣，合起來還是一份
        self.a.refresh()
        self.b.refresh()
        self.assertEqual(self.texts(self.a), want)
        self.assertEqual(self.texts(self.open("a")), want)
        copy = next(i for i in self.a.all() if i["text"].startswith("甲"))
        self.now += 10
        self.a.put([{"id": copy["id"], "t": "note", "u": int(self.now * 1000) + 5, "c": 1, "by": "pc-a", "x": 1}])
        self.assertEqual(self.texts(self.open("a")), ["乙改"])                # 副本刪掉了就不會再冒出來

    def test_locked_entries_never_get_a_readable_spare_copy(self):
        """上鎖的空間（v0.37.0）：兩台同時改同一筆也不做「同時改的另一版」——副本換了 id 就解不開，還會變成記事本裡一頁看得到的亂碼。留比較新的那一版。"""
        vid, title = "vlt0123456789abcdef", "上鎖的內容（請更新 Daybook 再看，不要在這裡改）"
        def put(store, text, u, b=None):
            store.put([dict({"id": vid, "t": "page", "u": u, "c": 1, "by": store.device, "title": title, "text": text}, **({"b": b} if b else {}))])
        put(self.a, "dbv1:vlk0123456789abcdef:AAAA:BBBB", 1000)
        self.carry()
        self.b.refresh()
        put(self.a, "dbv1:vlk0123456789abcdef:CCCC:DDDD", 2000, "1000|pc-a")
        put(self.b, "dbv1:vlk0123456789abcdef:EEEE:FFFF", 3000, "1000|pc-a")
        self.carry()
        self.a.refresh()
        self.b.refresh()
        for store in (self.a, self.b, self.open("a")):
            pages = [i for i in store.all() if not i.get("x")]
            self.assertEqual([(i["id"], i["text"]) for i in pages], [(vid, "dbv1:vlk0123456789abcdef:EEEE:FFFF")])

    def test_a_list_ticked_on_both_is_put_together_without_a_copy(self):
        """可以勾的清單（v0.49.0）：兩台各勾一項 → 兩項都勾，不會多一頁；之後拿掉勾，也不會自己勾回來。"""
        lid = "aaaaaaaa9101"
        def put(store, text, u):
            old = store.map.get(lid)
            store.put([dict({"id": lid, "t": "page", "u": u, "c": 1, "by": store.device, "title": "打包", "text": text}, **({"b": f"{old['u']}|{old['by']}"} if old else {}))])
        def pages(store):
            return [i["text"] for i in store.all() if not i.get("x")]
        put(self.a, "[ ] 護照\n[ ] 充電線\n[ ] 眼罩", 1000)
        self.carry()
        self.b.refresh()
        put(self.a, "[x] 護照\n[ ] 充電線\n[ ] 眼罩", 2000)
        put(self.b, "[ ] 護照\n[x] 充電線\n[ ] 眼罩", 3000)
        for _ in range(3):
            self.carry()
            self.a.refresh()
            self.b.refresh()
        want = ["[x] 護照\n[x] 充電線\n[ ] 眼罩"]
        self.assertEqual((pages(self.a), pages(self.b), pages(self.open("a"))), (want, want, want))
        self.now += 10
        put(self.b, "[ ] 護照\n[x] 充電線\n[ ] 眼罩", int(self.now * 1000))
        for _ in range(2):
            self.carry()
            self.a.refresh()
            self.b.refresh()
        want = ["[ ] 護照\n[x] 充電線\n[ ] 眼罩"]
        self.assertEqual((pages(self.a), pages(self.b), pages(self.open("a")), pages(self.open("b"))), (want, want, want, want))

    def test_found_when_the_program_opens(self):
        self.start()
        self.write(self.a, "甲改", 2000)
        self.write(self.b, "乙改", 3000)
        self.carry()
        self.assertEqual(self.texts(self.open("a")), ["乙改", "甲改（同時改的另一版）"])

    def test_one_after_the_other_is_not_a_conflict(self):
        self.start()
        for i in range(4):
            self.write(self.a, f"甲{i}", 2000 + i * 100)
            self.carry()
            self.b.refresh()
            self.write(self.b, f"乙{i}", 2050 + i * 100)
            self.carry()
            self.a.refresh()
        self.assertEqual(self.texts(self.a), ["乙3"])
        self.assertEqual(self.texts(self.open("b")), ["乙3"])

    def test_written_by_an_old_version_is_left_alone(self):
        self.start()
        self.write(self.a, "甲改", 2000, b=None)
        self.write(self.b, "乙改", 3000, b=None)
        self.carry()
        self.a.refresh()
        self.assertEqual(self.texts(self.a), ["乙改"])

    def test_the_copy_knows_whose_it_is(self):
        self.start()
        self.write(self.a, "甲改", 2000)
        self.write(self.b, "乙改", 3000)
        self.carry()
        self.a.refresh()
        self.assertEqual([i.get("of") for i in self.a.all()].count(note(1)["id"]), 1)

    def test_both_wrote_the_same_week(self):
        def page(store, text, u, c, **kw):
            store.put([dict({"id": "week20360310", "t": "page", "u": u, "c": c, "by": store.device, "title": "每週回顧", "text": text}, **kw)])
        page(self.a, "這週重點\n甲", 1000, 1000)
        page(self.b, "這週重點\n乙", 2000, 2000)
        self.carry()
        self.a.refresh()
        self.b.refresh()
        for s in (self.a, self.b, self.open("a")):
            self.assertEqual(sorted(i["text"][-1] for i in s.all()), ["乙", "甲"])
        page(self.a, "這週重點\n丙", 5000, 2000, b="2000|pc-b")                 # 接著改同一頁：不是同時改
        self.carry()
        self.b.refresh()
        self.assertEqual(len(self.b.all()), 2)

    def test_both_added_the_same_paper(self):
        """兩台各自加同一篇文獻（編號是從 DOI 算的，所以一樣）：兩邊寫的都要留著（core.js 的 litId）。"""
        def page(store, text, u):
            store.put([{"id": "lit00aam92401tk7jpo", "t": "page", "u": u, "c": u, "by": store.device, "title": "Made-up paper", "text": text}])
        page(self.a, "DOI：10.5555/madeup.1\n\n# 一句話結論\n甲", 1000)
        page(self.b, "DOI：10.5555/madeup.1\n\n# 一句話結論\n乙", 2000)
        self.carry()
        self.a.refresh()
        self.b.refresh()
        for s in (self.a, self.b):
            self.assertEqual(sorted(i["text"][-1] for i in s.all()), ["乙", "甲"])

    def test_only_a_caption_differs(self):
        self.start()
        self.write(self.a, "原本", 2000, pics=["abcdefgh01"], caps={"abcdefgh01": "左"})
        self.write(self.b, "原本", 3000, pics=["abcdefgh01"], caps={"abcdefgh01": "右"})
        self.carry()
        self.a.refresh()
        self.assertEqual(len(self.texts(self.a)), 2)

    def test_only_a_tick_differs(self):
        self.start()
        self.write(self.a, "原本", 2000, kind="exp")
        self.write(self.b, "原本", 3000, kind="idea")
        self.carry()
        self.a.refresh()
        self.assertEqual(self.texts(self.a), ["原本"])


class PhotoSpaceTest(unittest.TestCase):
    def test_only_unused_and_old_ones_can_go(self):
        jpg, now = b"\xff\xd8\xff" + b"x" * 100, 2_000_000_000.0
        s = Store(tmpdir(self, "ph"), "pc", clock=lambda: now).load()
        self.assertEqual(s.photos(), {"count": 0, "bytes": 0, "loose": []})
        for pid, age in (("usedbynote", 9), ("usedbypage", 9), ("oldloose01", 9), ("newloose01", 0.1), ("hersphoto1", 9)):
            s.put_pic(pid, jpg, jpg)
            for small in (True, False):
                os.utime(s.pic_path(pid, small), (now - age * 86400,) * 2)
        s.put([note(1, "a", pics=["usedbynote"]), {"id": "page000001", "t": "page", "u": 5, "c": 5, "by": "pc", "title": "p", "text": "", "pics": ["usedbypage"]}])
        self.assertEqual((s.photos()["count"], s.photos()["bytes"]), (5, 5 * 206))
        self.assertEqual({x["id"] for x in s.photos()["loose"]}, {"oldloose01", "hersphoto1"})
        with open(os.path.join(s.folder, "daybook-other.jsonl"), "w", encoding="utf-8") as f:       # 按下刪除的時候，別台的日誌剛好同步進來
            f.write(json.dumps(note(2, "b", by="other", pics=["hersphoto1"])) + "\n")
        self.assertEqual(s.drop_photos(["oldloose01", "hersphoto1", "usedbynote", "newloose01", "../x", 5]), 1)
        self.assertFalse(os.path.exists(s.pic_path("oldloose01")))
        self.assertTrue(all(os.path.exists(s.pic_path(p)) for p in ("hersphoto1", "usedbynote", "usedbypage", "newloose01")))
        self.assertEqual(s.drop_photos("x"), 0)


class StoreTest(unittest.TestCase):
    def make(self, folder=None, device="pc-a"):
        return S.Store(folder or tmpdir(self), device, clock).load()

    def test_put_writes_own_file_and_reload_reads_it_back(self):
        st = self.make()
        applied = st.put([todo(1, "量 RT", u=10), note(1, "Tc = 7.2 K", u=11)])
        self.assertEqual(len(applied), 2)
        rows = lines(st.own_path)
        self.assertEqual(rows[0], {"daybook": 15, "device": "pc-a"})
        self.assertEqual([r["id"] for r in rows[1:]], [todo(1)["id"], note(1)["id"]])
        again = self.make(st.folder)
        self.assertEqual({i["id"]: i["text"] for i in again.all()}, {todo(1)["id"]: "量 RT", note(1)["id"]: "Tc = 7.2 K"})

    def test_chinese_is_stored_as_utf8_text(self):
        st = self.make()
        st.put([todo(1, "蝕刻 hBN／石墨烯")])
        with open(st.own_path, "rb") as f:
            self.assertIn("蝕刻 hBN／石墨烯".encode("utf-8"), f.read())

    def test_put_ignores_older_and_unreadable_items(self):
        st = self.make()
        st.put([todo(1, "新的", u=20)])
        self.assertEqual(st.put([todo(1, "舊的", u=10), {"id": "x"}, "bad", todo(2, "  ")]), [])
        self.assertEqual(len(lines(st.own_path)), 2)

    def test_each_device_writes_only_its_own_file(self):
        folder = tmpdir(self)
        a, b = self.make(folder, "pc-a"), self.make(folder, "pc-b")
        a.put([todo(1, "A 寫的", u=10, by="pc-a")])
        b.put([todo(2, "B 寫的", u=10, by="pc-b")])
        self.assertEqual(sorted(os.listdir(folder)), ["daybook-pc-a.jsonl", "daybook-pc-b.jsonl"])
        self.assertEqual([r["text"] for r in lines(a.own_path)[1:]], ["A 寫的"])
        self.assertEqual([r["text"] for r in lines(b.own_path)[1:]], ["B 寫的"])
        merged = self.make(folder, "pc-a")
        self.assertEqual(sorted(i["text"] for i in merged.all()), ["A 寫的", "B 寫的"])

    def test_two_devices_edit_the_same_item_offline_latest_wins_on_both(self):
        folder = tmpdir(self)
        a, b = self.make(folder, "pc-a"), self.make(folder, "pc-b")
        a.put([todo(1, "原本", u=10, by="pc-a")])
        b.refresh()
        a.put([todo(1, "A 改的", u=20, by="pc-a")])
        b.put([todo(1, "B 比較晚改", u=30, by="pc-b")])
        a.refresh()
        b.refresh()
        self.assertEqual(a.map[todo(1)["id"]]["text"], "B 比較晚改")
        self.assertEqual(b.map[todo(1)["id"]]["text"], "B 比較晚改")

    def test_refresh_returns_what_another_device_changed(self):
        folder = tmpdir(self)
        a, b = self.make(folder, "pc-a"), self.make(folder, "pc-b")
        self.assertEqual(a.refresh(), [])
        b.put([todo(5, "同步進來的", by="pc-b")])
        changed = a.refresh()
        self.assertEqual([c["text"] for c in changed], ["同步進來的"])
        self.assertEqual(a.refresh(), [])                           # 沒再變就不重讀
        self.assertFalse(os.path.exists(a.own_path))                # 只是讀到別人的，不會抄進自己的檔

    def test_deleted_item_stays_deleted_everywhere(self):
        folder = tmpdir(self)
        a, b = self.make(folder, "pc-a"), self.make(folder, "pc-b")
        a.put([todo(1, "要刪的", u=10)])
        b.refresh()
        b.put([{"id": todo(1)["id"], "t": "todo", "u": 20, "by": "pc-b", "x": 1}])
        a.refresh()
        self.assertEqual(a.map[todo(1)["id"]].get("x"), 1)
        self.assertEqual(a.stats("2036-01-02"), {"today": 0, "late": 0, "done": 0, "someday": 0})

    def test_broken_line_is_skipped_and_next_write_starts_on_a_new_line(self):
        st = self.make()
        st.put([todo(1, "好的")])
        with open(st.own_path, "a", encoding="utf-8", newline="\n") as f:
            f.write('{"id":"t00000000002","t":"todo","u":5,"te')           # 斷電：寫到一半
        again = self.make(st.folder)
        self.assertEqual([i["text"] for i in again.all()], ["好的"])
        again.put([todo(3, "之後寫的", u=30)])
        third = self.make(st.folder)
        self.assertEqual(sorted(i["text"] for i in third.all()), ["之後寫的", "好的"])

    def test_since_gives_only_what_changed_after_a_rev(self):
        st = self.make()
        st.put([todo(1, "一")])
        rev = st.rev
        st.put([todo(2, "二")])
        self.assertEqual([i["text"] for i in st.since(rev)], ["二"])
        self.assertEqual(st.since(st.rev), [])

    def test_long_file_is_compacted_on_load_without_losing_anything(self):
        st = self.make()
        for n in range(1, 700):
            st.put([todo(1, f"第 {n} 版", u=n)])
        st.put([note(1, "另一項", u=5)])
        self.assertGreater(len(lines(st.own_path)), 600)
        again = self.make(st.folder)
        self.assertEqual(len(lines(again.own_path)), 3)             # 檔頭 + 兩項
        self.assertEqual(again.map[todo(1)["id"]]["text"], "第 699 版")
        self.assertEqual(again.map[note(1)["id"]]["text"], "另一項")
        self.assertFalse(os.path.exists(again.own_path + ".tmp"))

    def test_a_program_left_open_for_days_tidies_its_own_file_too(self):
        st = self.make()
        st.put([note(1, "另一項", u=5)])
        self.assertFalse(st.tidy())
        for n in range(1, 700):
            st.put([todo(1, f"第 {n} 版", u=n)])
        rev, seen = st.rev, st.all()
        self.assertTrue(st.tidy())
        self.assertEqual(len(lines(st.own_path)), 3)                # 檔頭 + 兩項
        self.assertEqual((st.rev, st.all(), st.refresh()), (rev, seen, []), "畫面、手機看到的沒有變")
        self.assertFalse(st.tidy())
        st.put([todo(2, "整理以後寫的", u=9)])
        self.assertEqual(sorted(i["text"] for i in self.make(st.folder).all()), ["另一項", "整理以後寫的", "第 699 版"])

    def test_compaction_keeps_items_this_device_carried_over_from_others(self):
        st = self.make()
        st.put([todo(9, "從別台帶過來的", u=3, by="pc-old")])
        for n in range(1, 700):
            st.put([todo(1, f"第 {n} 版", u=n)])
        again = self.make(st.folder)
        self.assertEqual(again.map[todo(9)["id"]]["text"], "從別台帶過來的")

    def test_relocate_takes_everything_and_leaves_old_folder_alone(self):
        old = tmpdir(self)
        a, b = self.make(old, "pc-a"), self.make(old, "pc-b")
        a.put([todo(1, "A 的")])
        b.put([todo(2, "B 的", by="pc-b")])
        a.refresh()
        before = sorted(os.listdir(old))
        new = os.path.join(tmpdir(self), "Synology", "Daybook")
        moved = a.relocate(new)
        self.assertEqual(sorted(i["text"] for i in moved.all()), ["A 的", "B 的"])
        self.assertEqual(os.listdir(new), ["daybook-pc-a.jsonl"])
        self.assertEqual(sorted(os.listdir(old)), before)
        self.assertEqual(sorted(i["text"] for i in self.make(new, "pc-a").all()), ["A 的", "B 的"])

    def test_relocate_into_a_folder_that_already_has_data_merges(self):
        new = tmpdir(self)
        self.make(new, "pc-b").put([todo(2, "本來就在那邊", by="pc-b")])
        a = self.make()
        a.put([todo(1, "帶過去的")])
        moved = a.relocate(new)
        self.assertEqual(sorted(i["text"] for i in moved.all()), ["帶過去的", "本來就在那邊"])

    def test_item_from_a_clock_far_in_the_future_is_pulled_back_once(self):
        folder = tmpdir(self)
        future = (NOW + 5 * 86400) * 1000
        with open(os.path.join(folder, "daybook-pc-b.jsonl"), "w", encoding="utf-8") as f:
            f.write(json.dumps(todo(1, "時鐘快了五天", u=future, by="pc-b")) + "\n")
        a = self.make(folder)
        self.assertEqual(a.map[todo(1)["id"]]["u"], NOW * 1000)
        self.assertEqual(lines(a.own_path)[1]["u"], NOW * 1000)      # 拉回來的版本存起來，之後每次讀都一樣
        a.put([todo(1, "現在改的", u=NOW * 1000 + 1)])
        self.assertEqual(self.make(folder).map[todo(1)["id"]]["text"], "現在改的")

    def test_stats_counts_for_the_hub_card(self):
        st = self.make()
        st.put([todo(1, "今天", date="2036-01-02"), todo(2, "逾期", date="2036-01-01"), todo(3, "之後", date="2036-01-05"),
                todo(4, "沒排"), todo(5, "今天做完", date="2036-01-02", done=True, doneOn="2036-01-02"),
                todo(6, "昨天做完", date="2036-01-01", done=True, doneOn="2036-01-01"), note(1, "不算")])
        self.assertEqual(st.stats("2036-01-02"), {"today": 1, "late": 1, "done": 1, "someday": 1})

    def test_backup_once_a_day_and_keeps_the_latest_few(self):
        st = self.make()
        folder = os.path.join(tmpdir(self), "backup")
        self.assertEqual(S.backup(st, folder, today="20360101"), "")        # 還沒有資料
        st.put([todo(1, "x")])
        for day in range(1, 11):
            self.assertTrue(S.backup(st, folder, keep=3, today=f"203601{day:02d}"))
        self.assertEqual(S.backup(st, folder, keep=3, today="20360110"), "")  # 同一天不再抄
        self.assertEqual(sorted(os.listdir(folder)),
                         [f"daybook-pc-a-203601{d:02d}.jsonl" for d in (8, 9, 10)])

    def test_folder_name_with_brackets_still_finds_files(self):
        folder = os.path.join(tmpdir(self), "資料 [lab]")
        st = self.make(folder)
        st.put([todo(1, "x")])
        self.assertEqual(len(self.make(folder).all()), 1)


if __name__ == "__main__":
    unittest.main()
