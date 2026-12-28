"""背景和頭像的照片（daybook/album.py）：清單的格式和 docs/album.js 一樣、放在哪裡、誰拿得到。"""
import base64
import json
import os
import unittest
from unittest import mock

from daybook import album, hub, paths
from tests.helpers import tmpdir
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
        self.assertEqual(self.a.missing(["pic001", "pic002", "../x"]), ["pic002"])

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
