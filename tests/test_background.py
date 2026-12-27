"""留在背景、右下角的小圖示、待辦提醒、簡報、請別的軟體打開樣品。"""
import http.client
import io
import json
import os
import struct
import sys
import time
import unittest
import xml.dom.minidom
import zipfile
from io import BytesIO
from unittest import mock

from daybook import app, autostart, files, paths, remind, slides, tray
from daybook.store import Store
from daybook.yeep_core import yeepmsg
from tests.helpers import note, tmpdir, todo
from tests.test_app import AppCase
from tests.test_phone import PhoneCase
from tests.test_server import ServerCase


def jpeg(w=800, h=500):
    """只有大小是真的（pptx 只讀大小）。"""
    return b"\xff\xd8\xff\xc0" + struct.pack(">HBHHB", 11, 8, h, w, 1) + b"\x01\x11\x00\xff\xd9"


class ReminderTest(unittest.TestCase):
    def setUp(self):
        d = tmpdir(self, "remind")
        self.path = os.path.join(d, "reminded.json")
        self.store = Store(os.path.join(d, "data"), "pc").load()

    def at(self, hm, day="2036-03-12"):
        return time.mktime(time.strptime(f"{day} {hm}", "%Y-%m-%d %H:%M"))

    def test_tells_once_when_the_time_comes(self):
        self.store.put([todo(1, "換液氮", date="2036-03-12", at="14:30"), todo(2, "沒設時間", date="2036-03-12"),
                        todo(3, "明天的", date="2036-03-13", at="08:00"), todo(4, "做完了", date="2036-03-12", at="09:00", done=True, doneOn="2036-03-12")])
        r = remind.Reminder(self.path)
        self.assertEqual(r.check(self.store, self.at("14:29")), [])
        self.assertEqual(r.check(self.store, self.at("14:30")), ["14:30　換液氮"])
        self.assertEqual(r.check(self.store, self.at("14:31")), [])
        self.assertEqual(remind.Reminder(self.path).check(self.store, self.at("15:00")), [])       # 程式重開也不會再說
        self.store.put([todo(1, "換液氮", u=2000, date="2036-03-12", at="16:00")])                    # 改了時間會再說
        self.assertEqual(r.check(self.store, self.at("16:05")), ["16:00　換液氮"])
        self.assertEqual(r.check(self.store, self.at("08:00", "2036-03-13")), ["08:00　明天的"])

    def event(self, n, text, **kw):
        return dict({"id": f"evevevev{n:04d}", "t": "event", "u": 1000 + n, "by": "m-1", "c": 1, "text": text, "date": "2036-03-12", "at": "14:00"}, **kw)

    def test_events_are_told_ahead(self):
        self.store.put([self.event(1, "組會"), self.event(2, "校外教學", at="16:00", rem=60), self.event(3, "不用說的", at="14:00", rem=-1), self.event(4, "整天的", at="")])
        r = remind.Reminder(self.path)
        self.assertEqual(r.check(self.store, self.at("13:49")), [])
        self.assertEqual(r.check(self.store, self.at("13:50")), ["14:00　組會（還有 10 分鐘）"])
        self.assertEqual(r.check(self.store, self.at("13:55")), [])
        self.assertEqual(remind.Reminder(self.path).check(self.store, self.at("13:58")), [])       # 程式重開也不會再說
        self.assertEqual(r.check(self.store, self.at("15:00")), ["16:00　校外教學（還有 1 小時）"])
        self.store.put([self.event(2, "校外教學", u=9000, at="16:00", rem=0)])                       # 改成準時：到時候再說一次
        self.assertEqual(r.check(self.store, self.at("15:30")), [])
        self.assertEqual(r.check(self.store, self.at("16:00")), ["16:00　校外教學（開始了）"])

    def test_a_meeting_after_midnight_is_told_once_the_evening_before(self):
        self.store.put([self.event(1, "跨國會議", date="2036-03-13", at="00:30", rem=60)])
        r = remind.Reminder(self.path)
        self.assertEqual(r.check(self.store, self.at("23:30")), ["00:30　跨國會議（還有 1 小時）"])
        self.store.put([todo(9, "半夜的待辦", date="2036-03-13", at="00:05")])
        self.assertEqual(r.check(self.store, self.at("00:06", "2036-03-13")), ["00:05　半夜的待辦"])      # 過了十二點，清舊紀錄時不能忘記已經說過的
        self.assertEqual(r.check(self.store, self.at("00:20", "2036-03-13")), [])

    def test_a_weekly_event_is_told_every_week_except_the_skipped_one(self):
        self.store.put([self.event(1, "小組討論", rep="week", skip=["2036-03-26"], till="2036-04-09")])
        r = remind.Reminder(self.path)
        told = [d for d in ("2036-03-05", "2036-03-12", "2036-03-13", "2036-03-19", "2036-03-26", "2036-04-02", "2036-04-09", "2036-04-16") if r.check(self.store, self.at("13:52", d)) == ["14:00　小組討論（還有 8 分鐘）"]]
        self.assertEqual(told, ["2036-03-12", "2036-03-19", "2036-04-02", "2036-04-09"])
        self.assertEqual(r.check(self.store, self.at("13:55", "2036-04-09")), [], "同一次只說一次")

    def test_computer_opened_late_still_tells_but_not_long_after(self):
        self.store.put([self.event(1, "組會"), self.event(2, "早上的", at="09:00")])
        self.assertEqual(remind.Reminder(self.path).check(self.store, self.at("14:05")), ["14:00　組會（開始了）"])

    def test_a_step_countdown_is_told_once_even_with_the_window_closed(self):
        r, end = remind.Reminder(self.path), int(self.at("14:00") * 1000)
        ui = {"count0": f"pagepage0001|90|{end}|2|烤 180 °C 90 s", "count1": "", "count2": "壞掉的|x", "look": "gem"}
        self.assertEqual(r.counts(ui, end / 1000 - 1), [])
        self.assertEqual(r.counts(ui, end / 1000 + .4), ["時間到：烤 180 °C 90 s"])
        self.assertEqual(r.counts(ui, end / 1000 + 1), [])
        self.assertEqual(r.counts(dict(ui, count0=f"pagepage0001|90|{end + 60000}|2|烤 180 °C 90 s"), end / 1000 + 61), ["時間到：烤 180 °C 90 s"], "加了一分鐘：到了再說一次")
        self.assertEqual(remind.Reminder(self.path).counts(ui, end / 1000 + 610), ["時間到（10 分鐘前）：烤 180 °C 90 s"], "電腦剛睡醒")
        self.assertEqual(remind.Reminder(self.path).counts(ui, end / 1000 + 7200), [], "早就過了的不說")
        self.assertEqual(r.counts(dict(ui, count0=""), end / 1000 + 90), [], "停掉了")

    def test_many_at_once_become_one(self):
        self.store.put([todo(i, f"第{i}項", date="2036-03-12", at="09:00") for i in range(5)])
        got = remind.Reminder(self.path).check(self.store, self.at("12:00"))
        self.assertEqual(len(got), 1)
        self.assertIn("有 5 項", got[0])

    def test_broken_record_is_ignored(self):
        with open(self.path, "w", encoding="utf-8") as f:
            f.write("[1")
        self.assertEqual(remind.Reminder(self.path).told, {})

    def test_time_needs_a_date(self):
        self.store.put([todo(1, "沒日期", at="09:00"), todo(2, "時間不對", date="2036-03-12", at="25:00")])
        self.assertTrue(all("at" not in it for it in self.store.all()))


class SlidesTest(unittest.TestCase):
    def setUp(self):
        self.store = Store(tmpdir(self, "slides"), "pc").load()

    def build(self, *a):
        data, n = slides.build(self.store, *a)
        z = zipfile.ZipFile(BytesIO(data))
        for name in z.namelist():
            if name.endswith((".xml", ".rels")):
                xml.dom.minidom.parseString(z.read(name))
        pages = sorted((x for x in z.namelist() if x.startswith("ppt/slides/slide")), key=lambda x: int(x[16:-4]))
        return n, [z.read(p).decode("utf-8") for p in pages], [x for x in z.namelist() if "media" in x]

    def test_photo_notes_get_their_own_page(self):
        for i in range(6):
            self.store.put_pic(f"photo{i:05d}", jpeg(), jpeg(80, 50))
        self.store.put([note(1, "早上的字", date="2036-03-12", time="09:00"), note(2, "下午的 <字> & \x0b符號", date="2036-03-12", time="13:00"),
                        note(3, "有照片", date="2036-03-12", time="10:00", pics=[f"photo{i:05d}" for i in range(6)]),
                        note(4, "範圍外", date="2036-04-01")])
        n, pages, media = self.build("2036-03-01", "2036-03-31", "")
        self.assertEqual((n, len(pages), len(media)), (3, 3, 6))                 # 沒照片的兩筆一頁、六張照片兩頁
        self.assertIn("早上的字", pages[0])
        self.assertIn("&lt;字&gt; &amp; 符號", pages[0])
        self.assertIn("3/12（三）（續）", pages[2])
        self.assertFalse(any("範圍外" in p for p in pages))

    def test_long_text_continues_on_the_next_page(self):
        self.store.put([note(1, "\n".join(f"第 {i} 行" for i in range(40)), date="2036-03-12")])
        _, pages, _ = self.build("", "", "")
        self.assertEqual(len(pages), 4)
        self.assertIn("第 39 行", pages[-1])

    def test_tag_and_nothing(self):
        self.store.put([note(1, "#A012 的", date="2036-03-12"), note(2, "#A0123 不是", date="2036-03-12"), note(3, "尾巴 #a012", date="2036-03-13")])
        self.assertEqual(self.build("", "", "A012")[0], 2)
        n, pages, _ = self.build("2030-01-01", "2030-01-02", "")
        self.assertEqual((n, len(pages)), (0, 1))
        self.assertIn("沒有日誌", pages[0])

    def test_chosen_order(self):
        for i, (d, t) in enumerate((("2036-03-12", "甲"), ("2036-03-12", "乙"), ("2036-03-13", "丙")), 1):
            self.store.put([note(i, t, date=d)])
        ids = [note(i)["id"] for i in (3, 1, 2)]
        n, pages, _ = self.build("", "", "", ids + ids + ["nothere01", 5])
        self.assertEqual((n, len(pages)), (3, 2))
        self.assertIn("丙", pages[0])
        self.assertLess(pages[1].index("甲"), pages[1].index("乙"))
        self.assertEqual(self.build("", "", "", [ids[1], ids[0], ids[2]])[1][2].count("乙"), 1)       # 中間隔了別天的：不併回去
        self.assertEqual(self.build("2036-03-12", "2036-03-13", "", [])[0], 0)

    def test_process_steps_page(self):
        self.store.put([note(1, "#A012 量測", date="2036-03-12")])
        steps = [{"date": "", "time": "", "what": "舊資料", "text": "", "who": ""}] + [{"date": f"2036-03-{i:02d}", "time": "10:00", "what": "RIE", "text": f"第{i}步 <CHF3>", "who": "王" if i == 2 else ""} for i in range(1, 16)]
        n, data = 0, None
        data, n = slides.build(self.store, "2036-03-01", "2036-03-31", "A012", steps=steps)
        with zipfile.ZipFile(BytesIO(data)) as z:
            pages = [z.read(f"ppt/slides/slide{i}.xml").decode("utf-8") for i in range(1, 4)]
        self.assertEqual(n, 1)
        for want in ("#A012 製程步驟", "日期不明　舊資料", "3/1　RIE　第1步 &lt;CHF3&gt;", "（王）"):
            self.assertIn(want, pages[0])
        self.assertIn("製程步驟（續）", pages[1])
        self.assertIn("3/15", pages[1])
        self.assertIn("量測", pages[2])

    def test_plan_and_captions(self):
        jpg = b"\xff\xd8\xff\xe0" + b"\0" * 9 + b"\xff\xc0\x00\x11\x08\x00\x20\x00\x30\x03" + b"\0" * 60 + b"\xff\xd9"
        self.store.put_pic("abcdefgh01", jpg, jpg)
        self.store.put([note(1, "接點", date="2036-03-12", pics=["abcdefgh01"], caps={"abcdefgh01": "左邊的接點很乾淨 & 沒有殘膠"}),
                        {"id": "week20360310", "t": "page", "u": 5, "c": 5, "by": "pc", "title": "每週回顧", "text": "這週重點\n量到超導\n\n下週計畫\n" + "\n".join(f"第{i}件" for i in range(20))}])
        n, pages, _ = self.build("2036-03-10", "2036-03-16", "", None, True, "2036-03-14")
        self.assertEqual((n, len(pages)), (1, 4))                                   # 重點、重點（續）、回顧、日誌
        self.assertIn("量到超導", pages[0])
        self.assertIn("第19件", pages[1])
        self.assertIn("左邊的接點很乾淨 &amp; 沒有殘膠", pages[3])
        self.assertNotIn("量到超導", "".join(self.build("2036-03-10", "2036-03-16", "")[1]))        # 不是每週回顧就不放

    def test_week_page_comes_first(self):
        self.store.put([note(1, "量 #A012 和 #a012", date="2036-03-12"), todo(1, "做完的", date="2036-03-11", done=True, doneOn="2036-03-12"),
                        todo(2, "拖著的\n第二行", date="2036-03-10"), todo(3, "之後的", date="2036-03-20")] + [todo(10 + i, f"第{i}項", date="2036-03-11", done=True, doneOn="2036-03-11") for i in range(20)])
        n, pages, _ = self.build("2036-03-10", "2036-03-16", "", None, True, "2036-03-14")
        self.assertEqual((n, len(pages)), (1, 2))
        for want in ("完成 21 項", "還沒做 1 項", "3/10 拖著的", "#A012（1）", "一共 21 項", "3/10（一） – 3/16（日）"):
            self.assertIn(want, pages[0])
        self.assertNotIn("之後的", pages[0])
        self.assertEqual(len(self.build("2030-01-01", "2030-01-07", "", [], True, "2036-03-14")[1]), 1)      # 沒有日誌也有回顧頁

    def test_odd_input(self):
        self.store.put([note(1, "字", date="2036-03-12")])
        self.assertEqual(self.build(None, 5, ["x"])[0], 1)

    def test_wrap_keeps_everything(self):
        text = "量 #A012 abcdefghijkl 中文字很多要換行 " + "x" * 100 + "，結尾。"
        lines = slides.wrap(text, 20)
        self.assertEqual("".join(lines).replace(" ", ""), text.replace(" ", ""))
        self.assertTrue(all(sum(2 if ord(c) > 255 else 1 for c in x) <= 20 for x in lines), lines)


class LitDeckTest(unittest.TestCase):
    """一篇文獻三頁（v0.30.0）：字照抄、只折行；圖只放找得到的 JPEG／PNG。內容全部是編的。"""

    def pages(self, data):
        z = zipfile.ZipFile(BytesIO(data))
        for name in z.namelist():
            if name.endswith((".xml", ".rels")):
                xml.dom.minidom.parseString(z.read(name))
        names = sorted((x for x in z.namelist() if x.startswith("ppt/slides/slide")), key=lambda x: int(x[16:-4]))
        return [z.read(n).decode("utf-8") for n in names], [x for x in z.namelist() if "media" in x]

    def test_three_pages_keep_the_words(self):
        box = tmpdir(self, "deck")
        shot, bad = os.path.join(box, "fig-1.jpg"), os.path.join(box, "not.jpg")
        with open(shot, "wb") as f:
            f.write(jpeg())
        with open(bad, "wb") as f:
            f.write(b"not an image")
        pages = [{"title": "Made-up junctions <b>", "sub": "Tester et al., 2036", "lines": ["・編的結論 & 一句 〔p.1〕", "", "【為什麼要做】", "・編的背景 〔p.2〕"], "pics": []},
                 {"title": "圖在說什麼、重要的數字", "sub": "x", "lines": ["・Fig. 1：Made-up maps 〔p.2〕", "　→ 我的話"], "pics": ["aaaaaaaa", "bbbbbbbb", "nothere1", 5]},
                 {"title": "和我的實驗有什麼關係", "lines": ["・第 %d 行編的字" % i for i in range(30)]}]
        got, media = self.pages(slides.build_pages(pages, {"aaaaaaaa": shot, "bbbbbbbb": bad}, "編的標題"))
        self.assertEqual((len(got), len(media)), (3, 1))                      # 不是圖的、找不到的不放，字照樣有
        for want in ("Made-up junctions &lt;b&gt;", "編的結論 &amp; 一句 〔p.1〕", "【為什麼要做】"):
            self.assertIn(want, got[0])
        self.assertIn("我的話", got[1])
        self.assertIn("第 0 行編的字", got[2])
        self.assertIn("行放不下，在筆記裡", got[2])                           # 放不下要老實說，不能默默少掉
        self.assertNotIn("第 29 行編的字", got[2])

    def test_odd_input(self):
        for bad in (None, [], "x", [5]):
            with self.assertRaises(ValueError):
                slides.build_pages(bad)
        got, _ = self.pages(slides.build_pages([{"title": 5, "lines": "x", "pics": "y"}] * 9, None, None))
        self.assertEqual(len(got), slides.PAGES_MAX)


class ApiTest(ServerCase):
    def test_pptx_for_one_paper_only_uses_its_own_screenshots(self):
        st = self.state.store
        mine = files.save(st.folder, "fig-1.jpg", io.BytesIO(jpeg()), len(jpeg()))
        other = files.save(st.folder, "別篇的圖.jpg", io.BytesIO(jpeg(640, 480)), len(jpeg(640, 480)))
        lit = "lit0123456789abcdef"
        st.put([{"id": lit, "t": "page", "u": 1000, "c": 900, "by": "pc", "title": "編的標題", "text": "字", "files": [{"id": mine["id"], "n": "fig-1.jpg", "s": mine["s"]}]},
                {"id": "aaaaaaaa0f77", "t": "page", "u": 1000, "c": 900, "by": "pc", "title": "別的記事", "text": "字", "files": [{"id": other["id"], "n": "別篇的圖.jpg", "s": other["s"]}]}])
        body = {"id": lit, "pages": [{"title": "編的", "lines": ["・編的一行"], "pics": [mine["id"], other["id"]]}]}
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(conn.close)
        conn.request("POST", "/api/pptx-lit", json.dumps(body), {"X-Daybook-Key": self.state.key})
        r = conn.getresponse()
        data = r.read()
        self.assertEqual((r.status, r.getheader("Content-Type")), (200, slides.TYPE))
        z = zipfile.ZipFile(BytesIO(data))
        self.assertEqual(len([x for x in z.namelist() if "media" in x]), 1)   # 別篇的檔就算給了代號也不放
        self.assertEqual(self.api("POST", "/api/pptx-lit", body, key=False)[0], 403)
        self.assertEqual(self.api("POST", "/api/pptx-lit", {"id": "aaaaaaaa0f77", "pages": body["pages"]})[0], 404)      # 不是文獻的那一頁
        self.assertEqual(self.api("POST", "/api/pptx-lit", {"id": lit, "pages": []})[0], 500)

    def test_pptx(self):
        self.state.store.put([note(1, "字", date="2036-03-12")])
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(conn.close)
        conn.request("POST", "/api/pptx", json.dumps({"from": "2036-03-12", "to": "2036-03-12"}), {"X-Daybook-Key": self.state.key})
        r = conn.getresponse()
        body = r.read()
        self.assertEqual((r.status, r.getheader("Content-Type"), r.getheader("X-Daybook-Notes")), (200, slides.TYPE, "1"))
        self.assertEqual(body[:2], b"PK")
        self.assertEqual(self.api("POST", "/api/pptx", {}, key=False)[0], 403)

    def test_open_a_sample_in_another_app(self):
        box = tmpdir(self, "msg")
        with mock.patch.dict(os.environ, {"YEEP_MSG_DIR": box}):
            self.assertEqual(self.state.info()["apps"], [])
            yeepmsg.announce("magictool", "0.98.0")
            self.assertEqual(self.state.info()["apps"], [{"id": "magictool", "name": "Magic Tool"}])
            self.assertEqual(self.api("POST", "/api/open-in", {"app": "magictool", "sample": "A012"}), (200, {"ok": True}))
            got = yeepmsg.take("magictool")
            self.assertEqual([(m["kind"], m["from"], m["context"]) for m in got], [("open", "daybook", {"sample": "A012"})])
            for bad in ({"app": "tallomi", "sample": "A012"}, {"app": "magictool", "sample": "../x"}, {"app": "magictool", "sample": "有中文"}, {"app": "magictool"}, {}):
                self.assertEqual(self.api("POST", "/api/open-in", bad)[1], {"ok": False}, bad)

    def test_stay_in_background_switch(self):
        self.assertFalse(self.state.stay)
        self.assertTrue(self.api("POST", "/api/background-run", {"on": True})[1]["info"]["stay"])
        self.assertTrue(paths.load_settings()["background"])
        self.assertFalse(self.api("POST", "/api/background-run", {"on": False})[1]["info"]["stay"])


class ConflictTest(PhoneCase):
    """兩邊都從同一版改過：沒被留下的那一版留成副本。"""

    def setUp(self):
        super().setUp()
        self.on()
        self.token = self.pair()
        self.state.store.put([note(1, "原本的", u=1000)])
        self.id = note(1)["id"]

    def sync(self, items, base):
        code, got = self.api("/sync/run", {"epoch": "", "rev": 0, "items": items, "base": base}, self.token)
        self.assertEqual(code, 200)
        return sorted(i["text"] for i in got["items"] if not i.get("x"))

    def test_phone_wins_and_the_computers_words_stay(self):
        self.state.store.put([note(1, "電腦改的", u=2000)])
        items = [note(1, "手機改的", u=3000, by="m-1")]
        want = ["手機改的", "電腦改的（同時改的另一版）"]
        self.assertEqual(self.sync(items, {self.id: "1000|pc-test"}), want)
        self.assertEqual(self.sync(items, {self.id: "1000|pc-test"}), want)          # 斷線重送：不會多一份

    def test_computer_wins_and_the_phones_words_stay(self):
        self.state.store.put([note(1, "電腦改的", u=9000)])
        self.assertEqual(self.sync([note(1, "手機改的", u=3000, by="m-1")], {self.id: "1000|pc-test"}), ["手機改的（同時改的另一版）", "電腦改的"])

    def test_a_list_ticked_on_both_sides(self):
        page = lambda text, u, by: {"id": "aaaaaaaa9101", "t": "page", "u": u, "c": 1000, "by": by, "title": "打包", "text": text}
        self.state.store.put([page("[ ] 護照\n[ ] 充電線", 1000, "pc-test")])
        self.state.store.put([page("[x] 護照\n[ ] 充電線", 2000, "pc-test")])
        items, base, want = [page("[ ] 護照\n[x] 充電線", 3000, "m-1")], {"aaaaaaaa9101": "1000|pc-test"}, ["[x] 護照\n[x] 充電線", "原本的"]
        self.assertEqual(self.sync(items, base), want, "兩邊勾的都算，沒有多一頁")
        self.assertEqual(self.sync(items, base), want, "斷線重送也一樣")
        now = self.state.store.map["aaaaaaaa9101"]
        self.state.store.put([dict(now, text="[ ] 護照\n[x] 充電線", u=now["u"] + 5, b=f"{now['u']}|{now['by']}")])
        self.assertEqual(self.sync([], {}), ["[ ] 護照\n[x] 充電線", "原本的"])

    def test_no_copy_when_only_one_side_changed(self):
        self.assertEqual(self.sync([note(1, "手機改的", u=3000, by="m-1")], {self.id: "1000|pc-test"}), ["手機改的"])

    def test_no_copy_when_the_words_are_the_same_or_first_pairing(self):
        self.state.store.put([note(1, "原本的", u=2000, kind="exp")])
        self.assertEqual(self.sync([note(1, "原本的", u=3000, by="m-1", kind="idea")], {self.id: "1000|pc-test"}), ["原本的"])
        self.assertEqual(self.sync([note(1, "別的字", u=4000, by="m-1")], {}), ["別的字"])
        self.assertEqual(self.sync([note(1, "再改", u=5000, by="m-1")], {self.id: 5}), ["再改"])

    def test_deleted_on_one_side_edited_on_the_other(self):
        self.state.store.put([note(1, "電腦又改了", u=2000)])
        self.assertEqual(self.sync([{"id": self.id, "t": "note", "u": 3000, "c": 1000, "by": "m-1", "x": 1}], {self.id: "1000|pc-test"}), ["電腦又改了（同時改的另一版）"])


class FakeTray:
    made = []

    def __init__(self, callback, icon_path=None):
        self.callback, self.notes, self.stopped = callback, [], False
        FakeTray.made.append(self)

    @staticmethod
    def supported():
        return True

    def start(self):
        return True

    def notify(self, title, text):
        self.notes.append(text)

    def stop(self):
        self.stopped = True


class TrayTest(AppCase):
    def run_app(self, settings, script, background=True):
        """script：第幾圈做什麼。時間每問一次就過 5 秒（從 2036-03-12 10:00 開始）。"""
        FakeTray.made = []
        paths.save_settings(dict({"device": "pc-test"}, **settings))
        clock, ticks, opened = [time.mktime((2036, 3, 12, 10, 0, 0, 0, 0, -1))], [0], []

        def now():
            clock[0] += 5
            return clock[0]

        def sleep(_):
            ticks[0] += 1
            if ticks[0] in script:
                script[ticks[0]](FakeTray.made[0] if FakeTray.made else None)
            if ticks[0] > 400:
                raise KeyboardInterrupt
        real = time.localtime
        with mock.patch.object(app.time, "time", side_effect=now), mock.patch.object(app.time, "localtime", side_effect=lambda t=None: real(clock[0] if t is None else t)):
            app.start(background=background, opener=lambda *a: opened.append(a), sleep=sleep, tray=FakeTray, restart=lambda: None)
        return ticks[0], opened

    def test_icon_opens_a_window_and_quits(self):
        ticks, opened = self.run_app({"background": True}, {3: lambda t: t.callback("show"), 10: lambda t: t.callback("quit")})
        self.assertEqual((ticks, len(opened)), (10, 1))
        self.assertTrue(FakeTray.made[0].stopped)
        self.assertFalse(os.path.exists(app.run_path()))

    def test_reminder_shows_as_a_notification(self):
        store = Store(paths.data_dir({}), "pc-test").load()
        store.put([todo(1, "換液氮", date="2036-03-12", at="10:01")])
        self.run_app({"background": True}, {60: lambda t: t.callback("quit")})
        self.assertEqual(FakeTray.made[0].notes, ["10:01　換液氮"])

    def test_a_new_day_while_staying_open_backs_up_first_then_tidies(self):
        days, order, real = iter(["20360312"] + ["20360313"] * 9999), [], time.strftime
        with mock.patch.object(app.time, "strftime", side_effect=lambda f, *a: next(days) if f == "%Y%m%d" and not a else real(f, *a)), \
                mock.patch.object(app, "backup", side_effect=lambda *a, **k: order.append("backup")), mock.patch.object(Store, "tidy", side_effect=lambda: order.append("tidy")):
            self.run_app({"background": True}, {60: lambda t: t.callback("quit")})
        self.assertEqual(order, ["backup", "backup", "tidy"], "打開時備份一次；換日再備份、然後整理")

    def test_no_icon_when_it_does_not_stay(self):
        self.assertEqual(app.start(background=True, tray=FakeTray, opener=lambda *a: None), 0)
        FakeTray.made = []
        self.run_app({}, {}, background=False)                                # 視窗一直沒開起來 → 自己結束
        self.assertEqual(FakeTray.made, [])

    def test_menu(self):
        items = [i for i in tray.menu_items() if i[0]]
        self.assertEqual({i for i, _ in items}, set(tray.ACTIONS))

    @unittest.skipUnless(sys.platform.startswith("win"), "只在 Windows")
    def test_real_icon_starts_notifies_and_stops(self):
        t = tray.Tray(lambda a: None, icon_path=app.taskbar.icon_path())
        try:
            self.assertTrue(t.start(), t.error)
            self.assertTrue(t.notify("Daybook 測試", "測試"))
        finally:
            t.stop()
        self.assertFalse(t._thread.is_alive())


class SignInTest(PhoneCase):
    def test_follows_both_switches(self):
        self.state.set_background(True)
        self.assertTrue(self.auto.on)
        self.p.turn_on()
        self.state.set_background(False)
        self.assertTrue(self.auto.on)                                         # 手機同步還開著
        self.p.do("off")
        self.assertFalse(self.auto.on)

    def test_moved_program_folder_updates_the_command(self):
        self.state.set_background(True)
        with mock.patch.object(self.auto, "enable") as again:
            self.state.sync_autostart()
        again.assert_called_once()
        self.assertFalse(autostart.supported())                               # 測試不碰真的登錄檔


del AppCase, PhoneCase, ServerCase                                           # 不要在這裡再跑一次別人的測試
