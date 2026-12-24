"""附檔（daybook/files.py）：只用自己編的檔、暫存資料夾；不打開任何真的程式。"""
import hashlib
import io
import json
import os
import time
import unittest
from unittest import mock
from urllib.parse import quote

from daybook import files, paths, slides
from daybook.store import Store
from tests.helpers import note, tmpdir
from tests.test_phone import PhoneCase
from tests.test_server import ServerCase

PDF = b"%PDF-1.4 made up for the test " * 50


def fid(data):
    return hashlib.sha256(data).hexdigest()[:32]


class FilesCase(unittest.TestCase):
    def setUp(self):
        self.home = tmpdir(self, "home")
        p = mock.patch.dict(os.environ, {"DAYBOOK_HOME": self.home})
        p.start()
        self.addCleanup(p.stop)
        self.dir = os.path.join(self.home, "data")
        os.makedirs(self.dir)

    def save(self, name="手冊.pdf", data=PDF, **kw):
        return files.save(self.dir, name, io.BytesIO(data), len(data), **kw)

    def old(self, one, days=3):
        t = time.time() - days * 86400
        os.utime(os.path.join(self.dir, "files", one), (t, t))


class SaveTest(FilesCase):
    def test_kept_under_its_own_name_and_only_once(self):
        a, b = self.save(), self.save("同一個檔換名字.pdf")
        self.assertEqual((a["id"], a["n"], a["s"], b["id"], b["n"]), (fid(PDF), "手冊.pdf", len(PDF), a["id"], "同一個檔換名字.pdf"))
        self.assertEqual(os.listdir(os.path.join(self.dir, "files")), [a["id"]])
        path = files.find(self.dir, a["id"])
        self.assertEqual(os.path.basename(path), "手冊.pdf")
        with open(path, "rb") as f:
            self.assertEqual(f.read(), PDF)

    def test_editing_the_file_later_is_never_overwritten(self):
        a = self.save("參數.csv", b"dose,1")
        with open(files.find(self.dir, a["id"]), "wb") as f:
            f.write(b"dose,2 edited in Excel")
        b = self.save("參數.csv", b"dose,1")
        self.assertNotEqual(a["id"], b["id"])
        with open(files.find(self.dir, a["id"]), "rb") as f:
            self.assertEqual(f.read(), b"dose,2 edited in Excel")

    def test_cut_off_halfway_leaves_nothing(self):
        with self.assertRaises(files.Bad):
            files.save(self.dir, "a.pdf", io.BytesIO(PDF[:100]), len(PDF))
        with self.assertRaises(files.Bad):
            self.save(want="0" * 32)                                   # 手機說的內容和收到的不一樣
        with self.assertRaises(files.Bad):
            self.save(want="../../evil")
        self.assertEqual(os.listdir(os.path.join(self.dir, "files")), [])

    def test_names_cannot_leave_the_folder(self):
        for name in ("..\\..\\evil.pdf", "../../evil.pdf", "C:\\x.pdf", "con.pdf", ".hidden", "結尾有點. ", "", "長" * 300 + ".pdf", "a\x00b.pdf"):
            data = name.encode("utf-8", "replace") + b"!"
            one = self.save(name, data)
            path = files.find(self.dir, one["id"])
            self.assertEqual(os.path.dirname(path), os.path.join(self.dir, "files", one["id"]), name)
            self.assertLessEqual(len(os.path.basename(path).encode("utf-8")), 255)
        self.assertEqual(files.disk_name("con.pdf"), "_con.pdf")
        for bad in ("..", "../x", "", None, "A" * 32):
            self.assertEqual(files.find(self.dir, bad), "")


class LinkTest(FilesCase):
    def test_only_the_place_is_remembered(self):
        src = os.path.join(self.home, "別的地方.pdf")
        with open(src, "wb") as f:
            f.write(PDF)
        a = files.link(self.dir, src)
        self.assertEqual(files.link(self.dir, src)["id"], a["id"])
        self.assertEqual(sorted(a), ["id", "n", "s"], "路徑不會跟著日誌走")
        self.assertFalse(os.path.exists(os.path.join(self.dir, "files")), "沒有複製")
        self.assertEqual(files.find(self.dir, a["id"]), src)
        with open(src, "ab") as f:
            f.write(b"more")                                           # 改過的照樣找得到，版本不一樣
        self.assertIn(a["id"], files.have(self.dir, [a["id"], "nothing0000"]))
        self.assertEqual(files.space(self.dir, {})["count"], 0)
        self.assertEqual(files.drop(self.dir, [a["id"]], {}), 0)
        self.assertTrue(os.path.exists(src), "使用者自己的原檔絕對不刪")
        os.remove(src)
        got = files.open_with(self.dir, a["id"], lambda p: self.fail("不該打開"))
        self.assertIn("重新放一次", got["say"])
        with self.assertRaises(files.Bad):
            files.link(self.dir, src)


class OpenTest(FilesCase):
    def test_programs_and_scripts_only_open_the_folder(self):
        opened = []
        for name in ("a.exe", "a.bat", "a.lnk", "a.html", "a.svg", "a.xlsm", "a.py", "沒有副檔名", "a.pdf.exe"):
            one = self.save(name, name.encode("utf-8"))
            r = files.open_with(self.dir, one["id"], lambda p: opened.append(p) or True)
            self.assertEqual(opened.pop(), os.path.join(self.dir, "files", one["id"]), name)
            self.assertIn("資料夾", r["say"])
        one = self.save()
        files.open_with(self.dir, one["id"], lambda p: opened.append(p) or True)
        files.open_with(self.dir, one["id"], lambda p: opened.append(p) or True, reveal=True)
        self.assertEqual(opened, [files.find(self.dir, one["id"]), os.path.join(self.dir, "files", one["id"])])
        self.assertIn("還沒到這台電腦", files.open_with(self.dir, "nothing0000", lambda p: True)["say"])


class SpaceTest(FilesCase):
    def test_nothing_is_deleted_unless_unused_old_and_asked(self):
        used, new, loose = self.save("用著.pdf", b"1")["id"], self.save("剛放.pdf", b"2")["id"], self.save("沒人用.pdf", b"333")["id"]
        self.old(used)
        self.old(loose)
        got = files.space(self.dir, {used: 1})
        self.assertEqual((got["count"], got["bytes"], [(x["id"], x["n"], x["bytes"]) for x in got["loose"]]), (3, 5, [(loose, "沒人用.pdf", 3)]))
        self.assertEqual(files.drop(self.dir, [used, new, loose, loose, "../..", None], {used: 1}), 1)
        self.assertEqual(sorted(os.listdir(os.path.join(self.dir, "files"))), sorted([used, new]))

    def test_moving_the_data_folder_takes_them_along(self):
        one = self.save()
        st = Store(self.dir, "pc-test").load()
        st.put([note(1, "有附檔", files=[{"id": one["id"], "n": "手冊.pdf", "s": len(PDF)}])])
        new = st.relocate(os.path.join(self.home, "new"))
        self.assertTrue(files.find(new.folder, one["id"]).startswith(new.folder))
        self.assertTrue(files.find(self.dir, one["id"]), "舊的不動")
        self.assertEqual(list(new.files_used()), [one["id"]])


class SlidesTest(FilesCase):
    def test_only_the_names_go_into_slides(self):
        st = Store(self.dir, "pc-test").load()
        st.put([note(1, "量測", files=[{"id": "ffffffff0001", "n": "曲線.csv", "s": 3}])])
        self.assertEqual(slides.said(st.notes()[0]), "量測\n附檔：曲線.csv")
        data, count = slides.build(st, "2036-01-01", "2036-01-31", "")
        self.assertEqual(count, 1)
        self.assertNotIn(b"files/", data)


class WindowApiTest(ServerCase):
    def setUp(self):
        super().setUp()
        self.started = []
        self.state.start_file = lambda p: self.started.append(p) or True
        self.chosen = []
        self.state.pick_file = lambda: self.chosen.pop(0)

    def send(self, data=PDF, name="手冊.pdf", **kw):
        code, text, _ = self.req("POST", "/api/file", raw=data, headers={"X-Daybook-Name": quote(name)}, **kw)
        return code, json.loads(text)

    def test_put_open_and_clean_up(self):
        code, one = self.send()
        self.assertEqual((code, one["id"], one["n"]), (200, fid(PDF), "手冊.pdf"))
        self.state.store.put([note(1, "看手冊", files=[one])])
        self.assertTrue(self.api("POST", "/api/file-open", {"id": one["id"]})[1]["ok"])
        self.assertEqual(self.started, [files.find(self.state.store.folder, one["id"])])
        old = time.time() - 3 * 86400
        os.utime(os.path.join(self.state.store.folder, "files", one["id"]), (old, old))
        self.assertEqual(self.api("GET", "/api/files")[1]["loose"], [])
        self.assertEqual(self.api("POST", "/api/files", {"ids": [one["id"]]})[1]["dropped"], 0)

    def test_backup_reads_and_puts_back(self):
        folder = self.state.store.folder
        one = self.send()[1]
        src = os.path.join(self.home, "大檔.pdf")
        with open(src, "wb") as f:
            f.write(b"linked")
        far = files.link(folder, src)
        self.assertEqual(self.api("GET", "/api/file?id=" + one["id"])[0], 404, "沒有附在任何一筆的不給")
        self.state.store.put([note(1, "附檔", files=[one, far])])
        self.assertEqual(self.api("GET", "/api/files")[1]["here"], {one["id"]: len(PDF)})
        self.assertEqual(self.req("GET", "/api/file?id=" + one["id"])[1], PDF.decode())
        self.assertEqual(self.req("GET", "/api/file?id=" + one["id"], key=False)[0], 403)
        self.assertEqual(self.req("GET", "/api/file?id=" + far["id"])[0], 404, "只記位置的不放進備份")
        # 換一台：代號照舊；後來改過的（內容和代號對不起來）也放得回去；已經有的不蓋掉
        put = lambda data: json.loads(self.req("POST", "/api/file", raw=data, headers={"X-Daybook-Name": "a.csv", "X-Daybook-Id": "e" * 32})[1])
        self.assertEqual((put(b"edited later")["id"], put(b"older")["same"]), ("e" * 32, False))
        with open(files.find(folder, "e" * 32), "rb") as f:
            self.assertEqual(f.read(), b"edited later")

    def test_needs_the_key_and_a_reasonable_file(self):
        self.assertEqual(self.send(key=False)[0], 403)
        self.assertEqual(self.send(data=b"")[0], 400)
        with mock.patch.object(files, "MAX_BYTES", 10):
            code, got = self.send()
        self.assertEqual(code, 413)
        self.assertIn("200 MB", got["say"])
        self.assertFalse(os.path.exists(os.path.join(self.state.store.folder, "files")))

    def test_links_go_to_the_normal_browser(self):
        opened = []
        self.state.open_link = lambda u: opened.append(u) or True
        good = "https://www.youtube.com/watch?v=abc&t=1#x"
        self.assertTrue(self.api("POST", "/api/open-link", {"url": good})[1]["ok"])
        for bad in ("file:///C:/x", "javascript:alert(1)", "https://", "calc.exe", "http://a b", 'https://a.b/"x', "https://a.b/\nx", None, 5, "https://a.b/" + "x" * 5000):
            self.assertEqual(self.api("POST", "/api/open-link", {"url": bad})[0], 400, repr(bad)[:40])
        self.assertEqual(self.api("POST", "/api/open-link", {"url": good}, key=False)[0], 403)
        self.assertEqual(opened, [good])

    def test_remember_the_place(self):
        src = os.path.join(self.home, "大檔.mp4")
        with open(src, "wb") as f:
            f.write(b"movie")
        self.chosen = [src, "", None, os.path.join(self.home, "不見了")]
        got = self.api("POST", "/api/file-link", {})[1]
        self.assertEqual((got["file"]["n"], got["file"]["s"]), ("大檔.mp4", 5))
        self.assertNotIn(self.home, json.dumps(got))
        self.assertEqual(self.api("POST", "/api/file-link", {})[1], {})
        self.assertIn("複製一份進來", self.api("POST", "/api/file-link", {})[1]["say"])
        self.assertIn("找不到", self.api("POST", "/api/file-link", {})[1]["say"])


class PhoneApiTest(PhoneCase):
    def setUp(self):
        super().setUp()
        self.on()
        self.token = self.pair()

    def raw(self, one, data, token="", name="手機拍的.pdf"):
        import http.client
        conn = http.client.HTTPConnection("127.0.0.1", self.p.port(), timeout=10)
        try:
            conn.request("POST", "/sync/file", body=data, headers={"Host": "127.0.0.1", "X-Daybook-Phone": token or self.token, "X-Daybook-Id": one, "X-Daybook-Name": quote(name)})
            r = conn.getresponse()
            return r.status, json.loads(r.read())
        finally:
            conn.close()

    def use(self, one, i=1):
        self.state.store.put([note(i, "附檔", files=[{"id": one, "n": "手機拍的.pdf", "s": 1}])])

    def test_both_ways(self):
        one = fid(PDF)
        self.use(one)
        self.assertEqual(self.api("/sync/files", {"ids": [one]}, self.token)[1], {"have": {}})
        code, got = self.raw(one, PDF)
        self.assertEqual((code, got["same"]), (200, True))
        self.assertEqual(self.api("/sync/files", {"ids": [one, "../x", 3]}, self.token)[1], {"have": {one: got["ver"]}})
        code, data = self.req("GET", "/sync/file?id=" + one, token=self.token)
        self.assertEqual((code, data), (200, PDF))

    def test_strangers_and_files_nobody_uses_get_nothing(self):
        one = files.save(self.state.store.folder, "私人的.pdf", io.BytesIO(PDF), len(PDF))["id"]
        self.assertEqual(self.req("GET", "/sync/file?id=" + one, token=self.token)[0], 404, "沒有附在任何一筆的不給")
        self.use(one)
        self.assertEqual(self.req("GET", "/sync/file?id=" + one)[0], 403)
        self.assertEqual(self.req("GET", "/sync/file?id=" + one, token="x" * 43)[0], 403)
        self.assertEqual(self.raw(one, PDF, token="x" * 43)[0], 403)
        self.assertEqual(self.raw("ffffffff0009", PDF)[1].get("skip"), 1, "沒有附在任何一筆的不收")
        self.assertEqual(self.api("/sync/files", {"ids": [one]}, "x" * 43)[0], 403)
        self.assertEqual(self.api("/sync/same", {"pics": {}}, "x" * 43)[0], 403)

    def test_wrong_content_is_refused(self):
        one = fid(PDF)
        self.use(one)
        self.assertEqual(self.raw(one, PDF + b"x")[0], 400)
        self.assertEqual(files.have(self.state.store.folder, [one]), {})

    def test_restored_from_a_backup_then_synced(self):
        """手機匯入備份檔：後來改過的檔，代號還是舊的，用真的雜湊核對；電腦上是另一版 → 說不一樣，兩邊都留。"""
        import http.client
        one, data = "d" * 32, b"edited later"
        self.use(one)
        def send(data, total):
            conn = http.client.HTTPConnection("127.0.0.1", self.p.port(), timeout=10)
            try:
                conn.request("POST", "/sync/file", body=data, headers={"Host": "127.0.0.1", "X-Daybook-Phone": self.token, "X-Daybook-Id": one, "X-Daybook-Sum": total, "X-Daybook-Name": "a.csv"})
                r = conn.getresponse()
                return r.status, json.loads(r.read())
            finally:
                conn.close()
        total = hashlib.sha256(data).hexdigest()
        self.assertEqual(send(b"broken", total)[0], 400)
        self.assertTrue(send(data, total)[1]["same"])
        self.assertFalse(send(b"another", hashlib.sha256(b"another").hexdigest())[1]["same"])
        ask = lambda h: self.api("/sync/same", {"files": {one: h, "ffffffff0009": h}}, self.token)[1]["same"]
        self.assertEqual((ask(total), ask("0" * 64)), ([one], []))

    def test_the_place_on_this_computer_is_never_sent(self):
        src = os.path.join(self.home, "私人路徑", "大檔.pdf")
        os.makedirs(os.path.dirname(src))
        with open(src, "wb") as f:
            f.write(PDF)
        one = files.link(self.state.store.folder, src)
        self.state.store.put([note(1, "附檔", files=[one])])
        sent = json.dumps([self.api("/sync/files", {"ids": [one["id"]]}, self.token), self.api("/sync/run", {"items": [], "rev": 0, "epoch": ""}, self.token)], ensure_ascii=False)
        self.assertIn(one["id"], sent)
        self.assertNotIn("私人路徑", sent)
        self.assertEqual(self.req("GET", "/sync/file?id=" + one["id"], token=self.token)[1], PDF)
        with mock.patch.object(files, "MAX_BYTES", 10):
            self.assertEqual(self.req("GET", "/sync/file?id=" + one["id"], token=self.token)[0], 413)

    def test_same_means_every_byte(self):
        jpg = b"\xff\xd8\xff\xe0 one"
        self.state.store.put_pic("pppppppp0001", jpg, jpg)
        ask = {"pppppppp0001": hashlib.sha256(jpg).hexdigest(), "pppppppp0002": hashlib.sha256(jpg).hexdigest(), "../x": "y"}
        self.assertEqual(self.api("/sync/same", {"pics": ask}, self.token)[1], {"same": ["pppppppp0001"]})
        self.assertEqual(self.api("/sync/same", {"pics": {"pppppppp0001": "0" * 64}}, self.token)[1], {"same": []})


class PrivacyTest(unittest.TestCase):
    def test_says_when_other_people_could_open_the_folder(self):
        def win(p, env=None):
            return paths.place(p, "win32", env or {}, "C:\\Users\\me")
        self.assertEqual(win("C:\\Users\\me\\AppData\\Local\\Daybook\\data"), "")
        self.assertEqual(win("c:\\users\\ME\\Documents\\日誌"), "")
        self.assertEqual(win("C:\\Users\\me2\\x"), "open")
        self.assertEqual(win("D:\\日誌"), "open")
        self.assertEqual(win("D:\\SynologyDrive\\日誌"), "sync")
        self.assertEqual(win("C:\\Users\\me\\OneDrive - Lab\\x"), "sync")
        self.assertEqual(win("E:\\cloud\\x", {"OneDrive": "E:\\Cloud"}), "sync")
        self.assertEqual(win("\\\\nas\\share\\x"), "net")
        self.assertEqual(paths.place("/Users/me/Dropbox/x", "darwin", {}, "/Users/me"), "sync")
        self.assertEqual(paths.place("/Users/me/Library/x", "darwin", {}, "/Users/me"), "")

    def test_links_stay_outside_the_data_folder(self):
        self.assertNotIn(os.path.normcase(paths.default_data_dir()), os.path.normcase(os.path.join(paths.home(), "links.json")))


if __name__ == "__main__":
    unittest.main()
