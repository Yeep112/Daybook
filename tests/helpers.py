"""測試共用的小工具。暫存資料夾一律用 tmpdir(self)：測試結束就刪（固定規則：測試用的暫存資料用完就刪）。"""
import os
import shutil
import stat
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREFIX = "daybook-test-"


def _writable(func, path, _exc):
    try:
        os.chmod(path, stat.S_IWRITE)
        func(path)
    except OSError:
        pass


def rmtree(path):
    """刪資料夾；Windows 上 .git 裡唯讀的檔也刪得掉。"""
    shutil.rmtree(path, onerror=_writable)


def tmpdir(case, name=""):
    path = tempfile.mkdtemp(prefix=PREFIX + (name + "-" if name else ""))
    case.addCleanup(rmtree, path)
    return path


def todo(i, text="待辦", u=1000, by="pc-test", **kw):
    it = {"id": f"t{i:011d}", "t": "todo", "u": u, "c": u, "by": by, "text": text, "date": "", "done": False,
          "doneOn": "", "rep": "", "tags": []}
    it.update(kw)
    return it


def note(i, text="紀錄", u=1000, by="pc-test", **kw):
    it = {"id": f"n{i:011d}", "t": "note", "u": u, "c": u, "by": by, "text": text, "date": "2036-01-02", "time": "09:00",
          "kind": "log", "tags": []}
    it.update(kw)
    return it
