"""背景和頭像的照片（daybook/album.py）：清單的格式和 docs/album.js 一樣、放在哪裡、誰拿得到。"""
import base64
import json
import os
import unittest
from unittest import mock

from daybook import album, hub, paths
from tests.helpers import tmpdir
from tests.test_phone import PhoneCase
from tests.test_server import ServerCase

JPG = b"\xff\xd8\xff\xe0" + b"made-up" * 20
HERE = os.path.dirname(os.path.abspath(__file__))


def photo(i, **more):
    return dict({"id": f"pic{i:03d}", "k": "p", "u": 10, "by": "m-1", "c": i, "bg": 1, "av": 0}, **more)


class TestAlbum(unittest.TestCase):
    def setUp(self):
        self.dir = os.path.join(tmpdir(self), "art")
        self.a = album.Album(self.dir)

    def test_the_format_matches_the_page(self):
        with open(os.path.join(HERE, "fixtures", "album.json"), encoding="utf-8") as f:
            for c in json.load(f)["clean"]:
                self.assertEqual(album.clean(c["raw"]), c["expect"], c["name"])

    def test_photos_and_the_list_survive_a_restart(self):
        self.assertTrue(self.a.put_pic("pic001", JPG + b"big", JPG))
        self.assertEqual(self.a.put([photo(1)]), 1)
        again = album.Album(self.dir)
        self.assertEqual([o["id"] for o in again.items()], ["pic001"])
        with open(again.path("pic001"), "rb") as f:
            self.assertEqual(f.read(), JPG + b"big")
        self.assertTrue(again.path("pic001", True).endswith("pic001-s.jpg"))
        self.assertEqual(sorted(os.listdir(self.dir)), ["list.json", "pic001-s.jpg", "pic001.jpg"])      # 沒有留下寫到一半的

    def test_the_newer_side_wins_and_delete_stays_deleted(self):
        self.a.put_pic("pic001", JPG, JPG)
        self.a.put([photo(1)])
        self.assertEqual(self.a.put([photo(1, u=9, bg=0)]), 0)
        self.assertEqual(self.a.put([photo(1, u=11, x=1)]), 1)
        self.assertEqual((self.a.path("pic001"), os.listdir(self.dir)), ("", ["list.json"]))
        self.assertEqual(self.a.put([photo(1, u=10, by="z")]), 0, "舊的那一版不能把刪掉的帶回來")
        self.assertTrue(self.a.put_pic("pic001", JPG, JPG))      # 另一台晚一步送來的：收下就好，不放回來
        self.assertEqual(os.listdir(self.dir), ["list.json"])
        self.assertEqual(self.a.sizes(["pic001", "pic002", "../x"]), {})

    def test_nothing_is_deleted_without_a_delete(self):
        """程式不會自己刪照片：沒在用的、清單上沒有的都留著。"""
        self.a.put_pic("pic001", JPG, JPG)
        self.a.put([photo(1), photo(2)])
        self.a.put([photo(1, u=11, bg=0, av=0), {"id": "set", "k": "s", "u": 5, "by": "x", "how": "one"}])
        self.assertTrue(os.path.isfile(os.path.join(self.dir, "pic001.jpg")))

    def test_only_small_enough_jpegs(self):
        for full, thumb in ((b"MZ" + JPG, JPG), (JPG, b"<html>"), (JPG + b"x" * album.MAX_FULL, JPG), (JPG, JPG + b"x" * album.MAX_THUMB)):
            self.assertFalse(self.a.put_pic("pic001", full, thumb))
        for bad in ("../../x", "a/b", "ab", "", None, "PIC001", "pic001.jpg"):
            self.assertFalse(self.a.put_pic(bad, JPG, JPG), bad)
            self.assertEqual(self.a.path(bad), "")
        self.assertFalse(os.path.exists(self.dir))

    def test_a_broken_list_does_not_stop_daybook(self):
        os.makedirs(self.dir)
        with open(os.path.join(self.dir, "list.json"), "w", encoding="utf-8") as f:
            f.write('[{"id": "pic0')
        self.assertEqual(album.Album(self.dir).items(), [])

    def test_not_more_than_the_limit(self):
        with mock.patch.object(album, "MAX", 3):
            self.a.put([photo(i) for i in range(5)])
            self.assertEqual(len(self.a.items()), 3)
            self.assertEqual(self.a.put([photo(0, u=99, x=1), photo(4)]), 2)


class TestServer(ServerCase):
    def test_the_window_can_keep_and_read_photos(self):
        b = base64.b64encode(JPG).decode()
        self.assertEqual(self.req("POST", "/api/art-pic", {"id": "pic001", "full": b, "thumb": b})[0], 200)
        self.assertEqual(self.req("POST", "/api/art", {"items": [photo(1)]})[0], 200)
        self.assertEqual(self.req("GET", "/api/art-pic?id=pic001")[0], 200)
        self.assertEqual(self.req("GET", "/api/art-pic?s=1&id=pic001")[0], 200)
        for path in ("/api/art-pic?id=nope", "/api/art-pic?id=../list.json", "/api/art-pic"):
            self.assertEqual(self.req("GET", path)[0], 404, path)
        for path in ("/api/art", "/api/art-pic?id=pic001"):
            self.assertEqual(self.req("GET", path, key=False)[0], 403, "沒有通行碼就拿不到 " + path)
        self.assertEqual(self.req("POST", "/api/art-pic", {"id": "pic002", "full": "aGk=", "thumb": "aGk="})[0], 400)

    def test_photos_stay_out_of_the_data_folder_the_backup_and_the_card(self):
        """放在程式自己的資料夾：不在會同步的資料夾、不進日誌的資料；Yeep Hub 卡片一個字都沒有。"""
        self.state.album.put_pic("pic001", JPG, JPG)
        self.state.album.put([photo(1)])
        self.assertEqual(os.path.normcase(self.state.album.folder), os.path.normcase(os.path.join(paths.home(), "art")))
        data = os.path.abspath(self.state.store.folder)
        self.assertFalse(os.path.abspath(self.state.album.folder).startswith(data + os.sep))
        for root, _dirs, files in os.walk(data):
            for name in files:
                with open(os.path.join(root, name), "rb") as f:
                    self.assertNotIn(b"pic001", f.read(), name)
        self.assertNotIn("pic001", json.dumps(hub.status_items(self.state.store.stats("2036-03-12"), "2036-03-12")))


class TestPhone(PhoneCase):
    """配對過的手機（v0.52.0）。真的開手機那一側的伺服器。"""

    def test_only_paired_phones_and_only_what_is_on_the_list(self):
        self.on()
        al = self.state.album
        al.put_pic("pic001", JPG + b"1", JPG)
        al.put([photo(1)])
        al.put_pic("pic009", JPG, JPG)                           # 有檔、清單上沒有
        for method, path, body in (("GET", "/sync/art-pic?id=pic001", None), ("POST", "/sync/art", {"items": []}), ("POST", "/sync/art-pic", {"id": "pic002"})):
            self.assertEqual(self.req(method, path, body)[0], 403, "沒配對：" + path)
        token = self.p.pair(self.p.new_code()["code"], "手機")[0]
        self.assertEqual(self.req("GET", "/sync/art-pic?id=pic001", token=token)[0], 200)
        for bad in ("pic009", "../list.json", "", "pic001.jpg"):
            self.assertEqual(self.req("GET", "/sync/art-pic?id=" + bad, token=token)[0], 404, bad)

        def ask(**body):
            code, got = self.req("POST", "/sync/art", dict({"epoch": "", "rev": 0, "items": [], "ids": []}, **body), token=token)[:2]
            self.assertEqual(code, 200)
            return got if isinstance(got, dict) else json.loads(got)
        got = ask(items=[photo(3)], ids=["pic001", "pic003", "pic009", "../x"])
        self.assertEqual((sorted(o["id"] for o in got["items"]), got["have"]), (["pic001", "pic003"], {"pic001": len(JPG) + 1}))
        self.assertEqual(ask(epoch=got["epoch"], rev=got["rev"])["items"], [], "沒變就不用再給")
        self.assertEqual(len(ask(epoch="other", rev=got["rev"])["items"]), 2, "電腦重開過：整份重拿")
        self.assertEqual(ask(items="x", ids="x")["have"], {})
        self.assertEqual(self.req("POST", "/sync/art-pic", {"id": "pic003", "full": "aGk=", "thumb": "aGk="}, token=token)[0], 400)
        # 會動的頭像（v0.53.0）：只同意共用照片，所以不給手機、手機送來也不收
        al.put_pic("film01", JPG, JPG)
        al.put([dict(photo(1), id="film01", f=[8, 100])])
        self.assertEqual(self.req("GET", "/sync/art-pic?id=film01", token=token)[0], 404)
        self.assertEqual(self.req("GET", "/sync/art-pic?id=film01&s=1", token=token)[0], 404)
        got = ask(items=[dict(photo(1), id="film02", f=[96, 104], u=99)])
        self.assertNotIn("film", json.dumps(got["items"]))
        self.assertNotIn("film02", al.book)
        for path in ("/api/art", "/api/art-pic?id=pic001"):
            self.assertEqual(self.req("GET", path, token=token)[0], 404, "手機那一側沒有 /api")
