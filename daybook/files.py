"""附在日誌、記事的檔案（PDF、原圖、資料檔…）。原檔只放在電腦；手機要看才下載（docs/files.js、phone.py）。

    資料夾/files/<代號>/<檔名>      代號是內容的 SHA-256 前 32 碼：同一個檔放兩次也只存一份
    程式自己的資料夾/links.json     「只記位置」的：代號 → 原檔在這台電腦的哪裡。不複製、不進同步資料夾、不送給手機（手機只拿得到檔案本身）

存進來之後使用者可能用別的程式改過（Excel 按儲存）：代號不變，拿到的就是改過的那一份；
同一個代號底下的內容已經不一樣時，再放一次原來的檔會用新的代號，不會蓋掉改過的。

電腦上的原檔**不自動刪**。沒有人用的只列出來，使用者按了才刪；「只記位置」的原檔永遠不刪。
依賴：只有標準函式庫；Python 3.9 可以跑。
"""
from __future__ import annotations

import hashlib
import os
import re
import secrets
import shutil
import threading
import time

from . import paths

FOLDER = "files"
MAX_BYTES = 200 * 1024 * 1024                   # 複製進來、傳到手機的上限；更大的用「只記位置」
CHUNK = 1024 * 1024
_ID = re.compile(r"^[a-z0-9]{8,32}$")
_RESERVED = re.compile(r"^(con|prn|aux|nul|com\d|lpt\d)(\.|$)", re.I)
# 直接用這台電腦的程式打開的；其他的（程式、指令檔、有巨集的 Office、網頁…）只打開它所在的資料夾，由使用者自己決定
OPEN = frozenset("pdf jpg jpeg png gif webp bmp tif tiff heic txt md csv tsv log json xlsx xls docx doc pptx ppt odt ods odp rtf epub "
                 "mp4 mov m4v avi mkv webm mp3 m4a wav flac zip 7z gds gdsii dxf dwg opj opju".split())
_lock = threading.RLock()


class Bad(Exception):
    """給人看的原因。"""


def disk_name(name) -> str:
    """檔名 → 每種系統都存得下來的檔名。"""
    from .store import file_name
    n = file_name(name).rstrip(". ") or "file"
    if n.startswith("."):
        n = "_" + n
    if _RESERVED.match(n):
        n = "_" + n
    while len(n.encode("utf-8")) > 200:             # Linux、Mac 一個檔名最多 255 bytes
        stem, ext = os.path.splitext(n)
        n = stem[:-1] + ext if len(stem) > 1 else n[:60]
    return n


def _dir(folder, fid) -> str:
    return os.path.join(str(folder), FOLDER, fid) if isinstance(fid, str) and _ID.match(fid) else ""


def _links() -> dict:
    got = paths.read_json(os.path.join(paths.home(), "links.json"), {})
    return got if isinstance(got, dict) else {}


def find(folder, fid) -> str:
    """這台電腦上的那個檔；沒有 → ""。"""
    d = _dir(folder, fid)
    if not d:
        return ""
    try:
        for e in sorted(os.scandir(d), key=lambda e: e.name):
            if e.is_file() and not e.name.startswith((".", "~$")):      # ~$：Office 開著時的暫存
                return e.path
    except OSError:
        pass
    p = _links().get(fid)
    return p if isinstance(p, str) and os.path.isfile(p) else ""


def ver(path) -> str:
    """這一份的記號（大小-時間）：改過就不一樣。"""
    st = os.stat(path)
    return f"{st.st_size}-{st.st_mtime_ns // 1000000}"


def have(folder, ids) -> dict:
    out = {}
    for fid in ids:
        p = find(folder, fid)
        try:
            if p and os.path.getsize(p):                    # 空的（同步資料夾還沒傳完）不算有
                out[fid] = ver(p)
        except OSError:
            pass
    return out


def digest(path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for part in iter(lambda: f.read(CHUNK), b""):
            h.update(part)
    return h.hexdigest()


def save(folder, name, stream, size, want="", total=None) -> dict:
    """從 stream 讀 size 個位元組存起來。回傳 {id, n, s, ver}。
    want：已經取好的代號（手機放的、備份檔裡的）。電腦上這個代號已經有不一樣的內容 → 留電腦的（same = False）。
    total：內容該有的 SHA-256，對不起來 → Bad；None → 32 碼的代號就是雜湊的前 32 碼，拿它比；"" → 不比（備份檔：後來改過的檔，代號還是舊的）。"""
    from .store import file_name
    if want and not _ID.match(want):
        raise Bad("檔案的代號不對")
    base = os.path.join(str(folder), FOLDER)
    os.makedirs(base, exist_ok=True)
    tmp = os.path.join(base, ".in-" + secrets.token_hex(6))
    h, left = hashlib.sha256(), size
    try:
        with open(tmp, "wb") as f:
            while left > 0:
                part = stream.read(min(CHUNK, left))
                if not part:
                    raise Bad("檔案沒有收完整，再試一次")
                h.update(part)
                f.write(part)
                left -= len(part)
        full = h.hexdigest()
        if (total and full != total) or (total is None and len(want) == 32 and full[:32] != want):
            raise Bad("檔案沒有收完整，再試一次")
        fid = want or full[:32]
        with _lock:
            now = find(folder, fid)
            if now and digest(now) != full:
                if want:                                    # 手機的那一份：電腦上已經有（而且改過）→ 留電腦的
                    return {"id": fid, "n": file_name(name), "s": size, "ver": ver(now), "same": False}
                fid, now = secrets.token_hex(16), ""
            if not now:
                d = _dir(folder, fid)
                os.makedirs(d, exist_ok=True)
                now = os.path.join(d, disk_name(name))
                os.replace(tmp, now)
        return {"id": fid, "n": file_name(name), "s": size, "ver": ver(now), "same": True}
    finally:
        try:
            os.remove(tmp)
        except OSError:
            pass


def link(folder, path) -> dict:
    """只記位置：不複製。檔案還是在使用者原本的地方。"""
    from .store import file_name
    if not os.path.isfile(path):
        raise Bad("找不到這個檔")
    size = os.path.getsize(path)
    if not size:
        raise Bad("這個檔是空的")
    with _lock:
        links = _links()
        same = os.path.normcase(os.path.abspath(path))
        fid = next((k for k, p in links.items() if isinstance(p, str) and os.path.normcase(p) == same), "")
        if not fid:
            fid = secrets.token_hex(16)                     # 會一直改的檔，用內容當代號沒有意義
            links[fid] = os.path.abspath(path)
            paths.write_json(os.path.join(paths.home(), "links.json"), links)
    return {"id": fid, "n": file_name(os.path.basename(path)), "s": size}


def is_link(folder, fid) -> bool:
    d = _dir(folder, fid)
    return bool(d) and not os.path.isdir(d) and fid in _links()


def open_with(folder, fid, start, reveal=False) -> dict:
    """打開（或打開它所在的資料夾）。start(路徑) 真的去開。回傳 {ok, say}。"""
    p = find(folder, fid)
    if not p:
        gone = fid in _links()
        return {"ok": False, "say": "原來的檔搬走或改名了，請重新放一次。" if gone else "這個檔還沒到這台電腦：可能還在手機上，或同步資料夾還沒傳完。"}
    ext = os.path.splitext(p)[1].lower().lstrip(".")
    if reveal or ext not in OPEN:
        ok = bool(start(os.path.dirname(p)))
        return {"ok": ok, "say": "" if reveal else "這種檔不直接打開，已經幫你打開它所在的資料夾。"} if ok else {"ok": False, "say": "打不開資料夾"}
    return {"ok": True, "say": ""} if start(p) else {"ok": False, "say": "這台電腦沒有程式可以開這種檔。"}


def space(folder, used, now=None) -> dict:
    """佔多少、哪些沒有人用（放進來一天內的不算：可能還沒按「記下來」、或日誌還在同步的路上）。"""
    now = time.time() if now is None else now
    out = {"count": 0, "bytes": 0, "loose": [], "here": {}}       # here：還在用、存在資料夾裡的（備份時放得進去的）
    try:
        dirs = [e for e in os.scandir(os.path.join(str(folder), FOLDER)) if e.is_dir() and _ID.match(e.name)]
    except OSError:
        dirs = []
    for d in dirs:
        size, last, name = 0, d.stat().st_mtime, ""
        for e in os.scandir(d.path):
            if e.is_file():
                st = e.stat()
                size += st.st_size
                last = max(last, st.st_mtime if not name else 0)
                name = name or e.name
        if not name:
            continue
        out["count"] += 1
        out["bytes"] += size
        if d.name in used:
            out["here"][d.name] = os.path.getsize(find(folder, d.name) or d.path)
        if d.name not in used and now - d.stat().st_mtime > 86400:
            out["loose"].append({"id": d.name, "n": name, "bytes": size, "day": time.strftime("%Y-%m-%d", time.localtime(last))})
    out["loose"].sort(key=lambda x: (x["day"], x["id"]), reverse=True)
    return out


def drop(folder, ids, used) -> int:
    """刪掉沒有人用的（使用者按了才會叫）。還有人用的、剛放的、只記位置的一律不刪。"""
    ok = {x["id"] for x in space(folder, used)["loose"]}
    n = 0
    for fid in ids if isinstance(ids, list) else []:
        if isinstance(fid, str) and fid in ok:
            shutil.rmtree(_dir(folder, fid))
            ok.discard(fid)
            n += 1
    return n


def copy_all(src, dst):
    """換資料夾時一起帶過去（舊的不動）。"""
    try:
        dirs = [e for e in os.scandir(os.path.join(str(src), FOLDER)) if e.is_dir() and _ID.match(e.name)]
    except OSError:
        return
    for d in dirs:
        to = _dir(dst, d.name)
        if os.path.isdir(to):
            continue
        tmp = os.path.join(str(dst), FOLDER, ".in-" + secrets.token_hex(6))
        shutil.copytree(d.path, tmp)
        os.replace(tmp, to)
