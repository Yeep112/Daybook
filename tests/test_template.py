"""簡報用自己的範本（v0.10.0，daybook/template.py）。範本是測試自己做的，不是真的實驗室檔。"""
import io
import os
import unittest
import zipfile
from xml.etree import ElementTree as ET

from daybook import slides, store, template
from daybook.yeep_core.pptx import Deck
from tests.helpers import tmpdir

IN = 914400
SP = ('<p:sp><p:nvSpPr><p:cNvPr id="{n}" name="x"/><p:cNvSpPr/><p:nvPr><p:ph type="{kind}"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="{x}" y="{y}"/>'
      '<a:ext cx="{w}" cy="{h}"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:p><a:endParaRPr/></a:p></p:txBody></p:sp>')
SECTION = '<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://x"><p14:section name="SECRET"/></p14:sectionLst></p:ext></p:extLst>'


def rezip(data, change):
    """change(名字, 內容) → 新內容（None＝拿掉）。"""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as a, zipfile.ZipFile(out, "w") as b:
        for n in a.namelist():
            body = change(n, a.read(n))
            if body is not None:
                b.writestr(n, body)
    return out.getvalue()


NUM = SP.format(n=7, kind="sldNum", x=8 * IN, y=7 * IN, w=IN, h=int(.3 * IN)).replace('type="sldNum"', 'type="sldNum" sz="quarter" idx="12"')


def lab(d, titled=True, width=10, number=True):
    """一份假的實驗室範本：4:3、有標題框和內容框、裡面有一張舊投影片。"""
    deck = Deck(width=width, height=7.5, title="SECRET", author="SECRET")
    deck.slide("SECRET").text(1, 1, 5, 1, ["SECRET OLD"])
    path = os.path.join(d, "lab.pptx")
    deck.save(path)
    with open(path, "rb") as f:
        data = f.read()

    def change(name, body):
        if titled and name.endswith("slideLayout1.xml"):
            return body.replace(b"</p:spTree>", SP.format(n=5, kind="title", x=int(.5 * IN), y=int(.3 * IN), w=9 * IN, h=IN).encode() + (NUM.encode() if number else b"") + b"</p:spTree>")
        if titled and name.endswith("slideMaster1.xml"):
            return body.replace(b"</p:spTree>", SP.format(n=6, kind="body", x=int(.5 * IN), y=int(1.75 * IN), w=9 * IN, h=int(4.95 * IN)).encode() + b"</p:spTree>")
        if name == "ppt/presentation.xml":
            return body.replace(b"</p:presentation>", SECTION.encode() + b"</p:presentation>")
        return body
    return rezip(data, change)


def boxes(xml):
    root = ET.fromstring(xml)
    out = []
    for x in root.iter(template.A + "xfrm"):
        o, e = x.find(template.A + "off"), x.find(template.A + "ext")
        out.append([int(v) / IN for v in (o.get("x"), o.get("y"), e.get("cx"), e.get("cy"))])
    return out[1:]                                        # 第一個是整組的


class TemplateTest(unittest.TestCase):
    def setUp(self):
        self.d = tmpdir(self)
        self.st = store.Store(os.path.join(self.d, "data"), "pc-1")
        self.st.put([{"id": "n" * 12, "t": "note", "date": "2036-03-12", "time": "10:40", "kind": "exp", "text": "#A012 降到 1.5 K\n" + "很長的一段 " * 60, "c": 5, "u": 5, "by": "pc-1"}])

    def build(self, look):
        data, n = slides.build(self.st, "2036-03-06", "2036-03-12", "", week=True, today="2036-03-12", look=look,
                               steps=[{"date": "2036-03-01", "time": "", "what": "RIE", "text": "18 s", "who": ""}])
        self.assertEqual(n, 1)
        return zipfile.ZipFile(io.BytesIO(data))

    def check_package(self, z):
        """每一份都有種類、每個連結都連得到、XML 都讀得懂、寫到的 r:id 都有。"""
        names = z.namelist()
        self.assertEqual(len(names), len(set(names)))
        types = ET.fromstring(z.read("[Content_Types].xml"))
        over = {e.get("PartName").lstrip("/") for e in types.iter(template.CT + "Override")}
        ext = {e.get("Extension") for e in types.iter(template.CT + "Default")}
        self.assertEqual(over - set(names), set())
        for n in names:
            self.assertTrue(n == "[Content_Types].xml" or n in over or n.rsplit(".", 1)[-1] in ext, n)
        pk = template.Package.__new__(template.Package)
        pk.parts = {n: z.read(n) for n in names}
        for n in names:
            if not n.endswith(".xml") or n == "[Content_Types].xml":
                continue
            ids = {i for i, _k, _t, _e in pk.rels(n)}
            for _i, _k, t, outside in pk.rels(n):
                self.assertTrue(outside or t in names, (n, t))
            used = {v for e in ET.fromstring(z.read(n)).iter() for k, v in e.attrib.items() if k.startswith(template.R)}
            self.assertEqual(used - ids, set(), n)

    def test_uses_the_layout_and_leaves_old_slides_behind(self):
        z = self.build(lab(self.d))
        self.check_package(z)
        for n in z.namelist():
            self.assertNotIn(b"SECRET", z.read(n).replace(b'name="SECRET"', b"") if "theme" in n else z.read(n), n)
        slide = z.read("ppt/slides/slide1.xml").decode("utf-8")
        self.assertIn('<p:ph type="title"/>', slide)
        self.assertNotIn("D8455F", slide)                      # Daybook 自己的紅線不放
        for n in z.namelist():
            if n.startswith("ppt/slides/slide"):
                xml = z.read(n).decode("utf-8")
                self.assertNotIn("1C2A33", xml)                # 字用範本的文字色
                for x, y, w, h in boxes(xml):                  # 內容都在範本的內容區裡
                    self.assertTrue(x > .45 and y > 1.7 and x + w < 9.55 and y + h < 6.75, (n, x, y, w, h))

    def test_without_a_title_box(self):
        z = self.build(lab(self.d, titled=False))
        self.check_package(z)
        for n in z.namelist():
            if n.startswith("ppt/slides/slide"):
                for x, y, w, h in boxes(z.read(n)):
                    self.assertTrue(x >= 0 and y >= 0 and x + w <= 10.01 and y + h <= 7.51, (n, x, y, w, h))

    def test_page_numbers(self):
        mine = [n for n in self.build(lab(self.d)).namelist() if n.startswith("ppt/slides/slide")]
        z = self.build(lab(self.d))
        for i in range(1, len(mine) + 1):
            xml = z.read(f"ppt/slides/slide{i}.xml").decode("utf-8")
            self.assertIn('<p:ph type="sldNum" sz="quarter" idx="12"/>', xml)
            self.assertRegex(xml, rf'type="slidenum">.*<a:t>{i}</a:t></a:fld>')
        self.assertNotIn("slidenum", self.build(lab(self.d, number=False)).read("ppt/slides/slide1.xml").decode("utf-8"))      # 範本沒有頁碼的位置：不放
        plain = self.build(None)
        for i in range(1, len(mine) + 1):
            xml = plain.read(f"ppt/slides/slide{i}.xml").decode("utf-8")
            ET.fromstring(xml)
            self.assertEqual(xml.count('type="slidenum"'), 1)
            self.assertIn(f"<a:t>{i}</a:t></a:fld>", xml)

    def test_potx_becomes_a_normal_file(self):
        z = self.build(rezip(lab(self.d), lambda n, b: b.replace(b"presentation.main+xml", b"template.main+xml") if n == "[Content_Types].xml" else b))
        self.assertIn(b"presentation.main+xml", z.read("[Content_Types].xml"))

    def test_same_as_before_without_a_template(self):
        slide = self.build(None).read("ppt/slides/slide1.xml").decode("utf-8")
        self.assertIn("D8455F", slide)

    def test_refuses_what_it_cannot_use(self):
        good = lab(self.d)
        cases = {"打不開": b"hello", "密碼": b"\xd0\xcf\x11\xe0" + b"0" * 600, "巨集": rezip(good, lambda n, b: b.replace(b"officedocument.presentationml.presentation.main", b"ms-powerpoint.presentation.macroEnabled.main")),
                 "少了東西": rezip(good, lambda n, b: None if n.endswith("slideLayout1.xml") else b),
                 "格式看不懂": rezip(good, lambda n, b: b"<!DOCTYPE a>" + b if n == "ppt/presentation.xml" else b)}
        cases["不是 PowerPoint"] = rezip(good, lambda n, b: b.replace(b"presentationml.presentation.main", b"wordprocessingml.document.main") if n == "[Content_Types].xml" else b)
        for want, data in cases.items():
            with self.subTest(want), self.assertRaises(template.Bad) as e:
                template.TDeck(data)
            self.assertIn(want, str(e.exception))

    def test_a_bad_file_does_not_replace_the_good_one(self):
        self.addCleanup(template.remove)
        good = lab(self.d)
        template.save(good)
        with self.assertRaises(template.Bad):
            template.save(b"nope")
        self.assertEqual(template.current(), good)
        template.remove()
        template.remove()
        self.assertIsNone(template.current())


class CloseTest(unittest.TestCase):
    def test_id_is_treated_like_a_week_page(self):
        a, b = {"id": "done" + "a1" * 8, "c": 1}, {"id": "done" + "a1" * 8, "c": 2}
        self.assertTrue(store.made_apart(a, b))
        self.assertFalse(store.made_apart(dict(a, id="x" * 16), dict(b, id="x" * 16)))


if __name__ == "__main__":
    unittest.main()
