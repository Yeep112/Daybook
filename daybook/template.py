"""簡報用自己的 PowerPoint 範本（v0.10.0）。只在這台電腦上做，不連網；範本放在 paths.home()（不進同步資料夾、不進 repo）。

  save(名字, 內容)／remove()／current()   選一份 .pptx／.potx 當範本；看得懂才存
  TDeck(範本內容)                         和 yeep_core.pptx 的 Deck 一樣用，存出來的是範本的版面

範本裡只留版面（母片、版面配置、佈景主題和它們用到的圖）：原本的投影片、備忘稿、縮圖、作者都不帶過去。
標題放進範本的標題框（位置、字型、顏色都是範本的）；內容照比例放進範本的內容區；字的顏色用範本的文字色，深色底也看得到。
XML 只讀不重寫（ElementTree 重寫會弄壞 PowerPoint 的 mc:Ignorable），要改的地方用字串改。
"""
from __future__ import annotations

import io
import os
import posixpath
import re
import time
import zipfile
from xml.etree import ElementTree as ET

from . import paths
from .yeep_core import pptx
from .yeep_core.pptx import EMU, Deck, Slide, _esc

MAX_BYTES = 60 * 1024 * 1024                              # 範本檔
MAX_OPEN = 300 * 1024 * 1024                              # 解開以後
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
P = "{http://schemas.openxmlformats.org/presentationml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
CT = "{http://schemas.openxmlformats.org/package/2006/content-types}"
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
CT_MAIN = "application/vnd.openxmlformats-officedocument.presentationml."
SRC = (0.7, 1.5, 12.05, 5.55)                             # slides.py 放內容的範圍（英吋：左、上、寬、高）
INK, SOFT = "1C2A33", "51616B"                            # slides.py 的兩個文字色
SOFT_XML = '<a:schemeClr val="tx1"><a:lumMod val="75000"/><a:lumOff val="25000"/></a:schemeClr>'


class Bad(ValueError):
    """這個檔不能當範本（訊息直接給使用者看）。"""


def file_path() -> str:
    return os.path.join(paths.home(), "template.pptx")


def current():
    """現在的範本內容；沒有 → None。"""
    try:
        with open(file_path(), "rb") as f:
            return f.read()
    except OSError:
        return None


def save(data):
    TDeck(data)                                           # 看不懂就丟 Bad，不存
    os.makedirs(paths.home(), exist_ok=True)
    tmp = file_path() + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, file_path())


def remove():
    try:
        os.remove(file_path())
    except FileNotFoundError:
        pass


def _rels_name(part):
    return posixpath.join(posixpath.dirname(part), "_rels", posixpath.basename(part) + ".rels")


class Package:
    """範本檔：讀得到每一份、每一份連到哪裡。"""

    def __init__(self, data):
        if len(data) > MAX_BYTES:
            raise Bad("範本太大（最多 60 MB）")
        if data[:4] == b"\xd0\xcf\x11\xe0":
            raise Bad("這是舊的 .ppt 或有密碼的檔。請在 PowerPoint 另存成 .pptx（不要加密碼）再選")
        try:
            z = zipfile.ZipFile(io.BytesIO(data))
            if sum(i.file_size for i in z.infolist()) > MAX_OPEN:
                raise Bad("範本解開以後太大")
            self.parts = {i.filename: z.read(i) for i in z.infolist() if not i.is_dir()}
        except (zipfile.BadZipFile, OSError, RuntimeError, NotImplementedError, EOFError, ValueError) as e:
            if isinstance(e, Bad):
                raise
            raise Bad("這個檔打不開，不是 PowerPoint（.pptx、.potx）") from None
        types = self.xml("[Content_Types].xml")
        self.defaults = {e.get("Extension", "").lower(): e.get("ContentType", "") for e in types.iter(CT + "Default")}
        self.over = {e.get("PartName", "").lstrip("/"): e.get("ContentType", "") for e in types.iter(CT + "Override")}
        main = [t for _i, k, t, _m in self.rels("") if k == REL + "officeDocument"]
        self.main = main[0] if main else ""
        kind = self.over.get(self.main, "")
        if "macroEnabled" in kind:
            raise Bad("有巨集的檔（.pptm、.potm）不能當範本，請另存成 .pptx")
        if kind not in (CT_MAIN + "presentation.main+xml", CT_MAIN + "template.main+xml"):
            raise Bad("這個檔不是 PowerPoint（.pptx、.potx）")

    def xml(self, part):
        raw = self.parts.get(part)
        if raw is None or b"<!DOCTYPE" in raw or b"<!ENTITY" in raw:
            raise Bad("範本裡少了東西，或格式看不懂")
        try:
            return ET.fromstring(raw)
        except ET.ParseError:
            raise Bad("範本裡有一段看不懂") from None

    def rels(self, part):
        """[(id, 種類, 目標（外面的網址照舊）, 是不是外面的)]"""
        name = _rels_name(part) if part else "_rels/.rels"
        if name not in self.parts:
            return []
        out = []
        for e in self.xml(name):
            tgt, ext = e.get("Target", ""), e.get("TargetMode") == "External"
            if not ext:
                tgt = posixpath.normpath(posixpath.join("/" + posixpath.dirname(part), tgt)).lstrip("/")
            out.append((e.get("Id", ""), e.get("Type", ""), tgt, ext))
        return out


def _box(sp):
    x = sp.find(f"{P}spPr/{A}xfrm")
    off, ext = (x.find(A + "off"), x.find(A + "ext")) if x is not None else (None, None)
    if off is None or ext is None:
        return None
    try:
        box = [int(v) / EMU for v in (off.get("x"), off.get("y"), ext.get("cx"), ext.get("cy"))]
    except (TypeError, ValueError):
        return None
    return box if box[2] > 0 and box[3] > 0 else None


def _holders(root):
    """{"title"／"body": 位置或 None}（只看標題和內容框）。"""
    out = {}
    for sp in root.iter(P + "sp"):
        ph = sp.find(f"{P}nvSpPr/{P}nvPr/{P}ph")
        if ph is None:
            continue
        kind = ph.get("type", "obj")
        kind = "title" if kind in ("title", "ctrTitle") else "body" if kind in ("body", "obj") else ""
        if kind and kind not in out:
            out[kind] = _box(sp)
    return out


class TSlide(Slide):
    """座標照 slides.py 原本的（13.333 × 7.5），放的時候換成範本的內容區。"""

    def __init__(self, deck, title=""):
        super().__init__(deck, title)
        self.has_head = False

    def head(self, title, sub=""):
        d = self.deck
        run = lambda t, size="": f'<a:r><a:rPr lang="zh-TW" altLang="en-US" dirty="0"{size}/><a:t>{_esc(t)}</a:t></a:r>'  # noqa: E731
        paras = f'<a:p>{run(title)}{run("　" + sub, chr(32) + "sz=" + chr(34) + "1400" + chr(34)) if sub else ""}</a:p>'
        self.has_head = True
        if d.title_ph:
            i = self._nid()
            self.shapes.append(f'<p:sp><p:nvSpPr><p:cNvPr id="{i}" name="Title {i}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>'
                               f'<p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr><a:normAutofit/></a:bodyPr><a:lstStyle/>{paras}</p:txBody></p:sp>')
            return
        x, y, w, _h = d.body                              # 範本沒有標題框：放在內容區上面
        super().text(x, max(0.1, y - 0.9 * d.k), w, 0.8 * d.k, [[(title + ("　" + sub if sub else ""), {"bold": True})]], size=26 * d.k, color=INK, anchor="m")

    def number(self):
        """範本有頁碼框才放（位置、字型都是範本的）；範本沒有放頁碼的地方就不放，免得壓到 LOGO。"""
        idx = self.deck.num_ph
        if idx is None:
            return
        i, n = self._nid(), self.deck.slides.index(self) + 1
        self.shapes.append(f'<p:sp><p:nvSpPr><p:cNvPr id="{i}" name="Slide Number {i}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="{idx}"/></p:nvPr></p:nvSpPr>'
                           f'<p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:fld id="{{5C1D0A52-7B0E-4E0B-9B7E-6D61796B0001}}" type="slidenum"><a:rPr lang="en-US"/><a:t>{n}</a:t></a:fld><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>')

    def _to(self, x, y, w, h):
        d = self.deck
        return d.body[0] + (x - SRC[0]) * d.k, d.body[1] + (y - SRC[1]) * d.k, w * d.k, h * d.k

    def text(self, x, y, w, h, paras, size=14, **kw):
        paras = [paras] if isinstance(paras, str) else [
            [(t, dict(o or {}, size=o["size"] * self.deck.k) if (o or {}).get("size") else o) for t, o in p] if isinstance(p, (list, tuple)) else p for p in paras]
        super().text(*self._to(x, y, w, h), paras, size=max(8, round(size * self.deck.k, 1)), **kw)

    def rect(self, x, y, w, h, **kw):
        super().rect(*self._to(x, y, w, h), **kw)

    def image(self, path, x, y, w, h, **kw):
        return super().image(path, *self._to(x, y, w, h), **kw)

    def xml(self):
        out = super().xml()
        for old, new in ((f'<a:srgbClr val="{INK}"/>', '<a:schemeClr val="tx1"/>'), (f'<a:srgbClr val="{SOFT}"/>', SOFT_XML),
                         (f'<a:latin typeface="{pptx.LATIN}"/>', '<a:latin typeface="+mn-lt"/>'), (f'<a:ea typeface="{pptx.EA}"/>', '<a:ea typeface="+mn-ea"/>'),
                         (f'<a:cs typeface="{pptx.LATIN}"/>', '<a:cs typeface="+mn-cs"/>')):
            out = out.replace(old, new)
        return out


class TDeck(Deck):
    def __init__(self, data, title="", author="Daybook"):
        pk = self.pk = Package(data)
        pres = pk.xml(pk.main)
        size = pres.find(P + "sldSz")
        try:
            w, h = int(size.get("cx")) / EMU, int(size.get("cy")) / EMU
        except (AttributeError, TypeError, ValueError):
            raise Bad("範本裡少了投影片大小") from None
        if not (1 <= w <= 60 and 1 <= h <= 60):
            raise Bad("範本的投影片大小不對")
        super().__init__(width=w, height=h, title=title, author=author)
        self.layout, self.title_ph, title_box, body = self._pick(pres)
        self.num_ph = self._num(pk.xml(self.layout))
        if body is None:
            body = [w * 0.055, h * 0.21, w * 0.89, h * 0.72]
        if title_box and body[1] < title_box[1] + title_box[3] < h * 0.6:   # 標題框比較低：內容從它下面開始
            low = title_box[1] + title_box[3]
            body = [body[0], low, body[2], body[1] + body[3] - low]
        x, y = min(max(0, body[0]), w * 0.5), min(max(0, body[1]), h * 0.6)
        body = [x, y, min(body[2], w - x), min(body[3], h - y)]
        if body[2] < w * 0.4 or body[3] < h * 0.3:        # 內容框太小（例如只是一行副標）：不照它
            body = [w * 0.055, max(y, h * 0.21) if y < h * 0.4 else h * 0.21, w * 0.89, h * 0.68]
        self.k = min(body[2] / SRC[2], body[3] / SRC[3])
        self.body = body

    @staticmethod
    def _num(layout):
        for ph in layout.iter(P + "ph"):
            if ph.get("type") == "sldNum" and re.fullmatch(r"\d{1,10}", ph.get("idx", "")):
                return int(ph.get("idx"))
        return None

    def _pick(self, pres):
        """選版面：只有標題的 → 標題＋內容 → 任何有標題的 → 第一個。回傳 (版面, 有沒有標題框, 標題位置, 內容位置)。"""
        pk, found = self.pk, []
        to = {i: t for i, _k, t, _e in pk.rels(pk.main)}
        for mid in pres.iter(P + "sldMasterId"):
            master = to.get(mid.get(R + "id"), "")
            root = pk.xml(master)
            base, lay = _holders(root), {i: t for i, _k, t, _e in pk.rels(master)}
            for lid in root.iter(P + "sldLayoutId"):
                part = lay.get(lid.get(R + "id"), "")
                one = pk.xml(part)
                has = _holders(one)
                kind = one.get("type", "")
                rank = 3 if "title" not in has else 0 if kind == "titleOnly" else 1 if kind == "obj" else 2 if kind not in ("title", "secHead") else 2.5
                found.append((rank, len(found), part, "title" in has, has.get("title") or base.get("title"), base.get("body")))
        if not found:
            raise Bad("範本裡沒有投影片版面")
        _r, _n, part, titled, box, body = min(found, key=lambda f: f[:2])
        return part, titled, box if titled else None, body

    def slide(self, title=""):
        s = TSlide(self, title)
        self.slides.append(s)
        return s

    # -------------------------------------------------------- 存檔
    def _kept(self):
        """從簡報走得到、又不是投影片的每一份。"""
        pk, seen, todo = self.pk, [], [self.pk.main]
        while todo:
            part = todo.pop()
            if part in seen or part not in pk.parts:
                continue
            seen.append(part)
            todo += [t for _i, k, t, ext in pk.rels(part) if not ext and not self._drop(k, part)]
        return seen

    def _drop(self, kind, part):
        k = kind.rsplit("/", 1)[-1]                       # 母片自己的 tags 要留（XML 裡有寫到它）；簡報那一份的跟著 custDataLst 一起拿掉
        return k in ("slide", "notesSlide", "viewProps", "commentAuthors", "authors") or part == self.pk.main and k in ("customXml", "tags")

    def _rel_xml(self, items):
        return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                + "".join(f'<Relationship Id="{_esc(i)}" Type="{_esc(k)}" Target="{_esc(t)}"{" TargetMode=" + chr(34) + "External" + chr(34) if ext else ""}/>' for i, k, t, ext in items)
                + "</Relationships>")

    def _main_xml(self):
        s = self.pk.parts[self.pk.main].decode("utf-8-sig")
        s = re.sub(r"<p:sldIdLst\s*/>|<p:sldIdLst\b.*?</p:sldIdLst>|<p:custShowLst\b.*?</p:custShowLst>|<p:custDataLst\b.*?</p:custDataLst>", "", s, flags=re.S)
        s = re.sub(r'<p:ext\b[^>]*uri="\{521415D9-36F7-43E2-AB2F-B90AF26B5E84\}"[^>]*>.*?</p:ext>', "", s, flags=re.S)       # 章節：裡面是舊投影片的編號
        s = re.sub(r"<p:extLst>\s*</p:extLst>", "", s)
        ids = "".join(f'<p:sldId id="{256 + i}" r:id="rIdDaybook{i + 1}"/>' for i in range(len(self.slides)))
        out, n = re.subn(r"<p:sldSz\b", f"<p:sldIdLst>{ids}</p:sldIdLst><p:sldSz", s, count=1)
        if n != 1 or "xmlns:r=" not in s:
            raise Bad("範本的格式看不懂")
        return out

    def save(self, path):
        pk, keep = self.pk, self._kept()
        now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        over = {p: pk.over[p] for p in keep if p in pk.over}
        over[pk.main] = CT_MAIN + "presentation.main+xml"
        folder = posixpath.dirname(pk.main)
        put = {}
        first = f"/{folder}/slides/slide1.xml"
        for part in keep:
            put[part] = pk.parts[part]
            links = []
            for i, k, t, ext in pk.rels(part):
                if part != pk.main and k == REL + "slide":
                    links.append((i, k, first, False))    # 母片上連到某一頁的按鈕：那一頁已經不在了，改連第一頁
                elif not self._drop(k, part) and (ext or t in pk.parts):
                    links.append((i, k, t if ext else "/" + t, ext))
            if part == pk.main:
                links += [(f"rIdDaybook{n + 1}", REL + "slide", f"/{folder}/slides/slide{n + 1}.xml", False) for n in range(len(self.slides))]
            if links:
                put[_rels_name(part)] = self._rel_xml(links)
        put[pk.main] = self._main_xml()
        for n, s in enumerate(self.slides, 1):
            name = f"{folder}/slides/slide{n}.xml"
            put[name] = s.xml()
            over[name] = CT_MAIN + "slide+xml"
            put[_rels_name(name)] = self._rel_xml([("rId1", REL + "slideLayout", "/" + self.layout, False)]
                                                  + [(rid, REL + "image", f"/{folder}/media/daybook-{posixpath.basename(t)}", False) for rid, t in s.rels])
        put["docProps/core.xml"] = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
            'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
            f'<dc:title>{_esc(self.title)}</dc:title><dc:creator>{_esc(self.author)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">{now}</dcterms:created></cp:coreProperties>')
        over["docProps/core.xml"] = "application/vnd.openxmlformats-package.core-properties+xml"
        put["_rels/.rels"] = self._rel_xml([("rId1", REL + "officeDocument", pk.main, False),
                                            ("rId2", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml", False)])
        ext = dict(pk.defaults, rels="application/vnd.openxmlformats-package.relationships+xml", xml="application/xml", png="image/png", jpeg="image/jpeg")
        types = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                 + "".join(f'<Default Extension="{_esc(k)}" ContentType="{_esc(v)}"/>' for k, v in sorted(ext.items()) if k and v)
                 + "".join(f'<Override PartName="/{_esc(k)}" ContentType="{_esc(v)}"/>' for k, v in sorted(over.items())) + "</Types>")
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("[Content_Types].xml", types)
            for name, body in put.items():
                z.writestr(name, body)
            for name, src in self.media:
                z.write(src, f"{folder}/media/daybook-{name}")
        return path
