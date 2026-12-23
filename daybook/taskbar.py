"""Windows 工作列的身分：讓 Daybook 的視窗是自己一格、用自己的圖示，不是「Edge 的一個視窗」。

做法和 Tallomi 的 app/taskbar.py 一樣（那邊在使用者電腦上用了很久）：Windows 用 AppUserModelID 把視窗分組，所以
  1. Daybook 的程式自己設 ID（set_process_id）
  2. Edge 的 app 視窗出現後，把同一個 ID、圖示、「再開一次要跑什麼」蓋在那個視窗上（tag_window）
  3. Daybook 的捷徑（桌面、開始功能表、工作列釘選的）也蓋同一個 ID（stamp_shortcut；daybook/shortcut.py 建捷徑時叫）
視窗和捷徑就會是工作列上同一格；釘選後按它會開 Daybook，不是開 Edge。
全部是盡力而為：任何一步失敗都只是記下來，Daybook 照常用。只用標準函式庫（ctypes）；不是 Windows 時什麼都不做。
"""
from __future__ import annotations

import ctypes
import os
import struct
import sys
import threading
import time
import uuid

from . import APP_ID, NAME, ROOT

FMTID_APPUSERMODEL = "9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"
PID_RELAUNCH_COMMAND, PID_RELAUNCH_ICON, PID_RELAUNCH_NAME, PID_ID = 2, 3, 4, 5
IID_IPROPERTYSTORE = "886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"
VT_LPWSTR = 31
GPS_READWRITE = 2
BROWSER_CLASS = "Chrome_WidgetWin_1"                   # Edge、Chrome 的最上層視窗
IS_WIN = sys.platform.startswith("win")


# ------------------------------------------------------------------------------------------ 純邏輯（測試得到）
def is_app_window(cls, title) -> bool:
    """Edge／Chrome 的 app 視窗標題只有網頁的標題（Daybook 的都以「Daybook」結尾）；一般瀏覽器視窗後面會多瀏覽器的名字。"""
    t = (title or "").strip()
    if cls != BROWSER_CLASS or not t.endswith(NAME):
        return False
    return not any(w in t for w in ("Edge", "Chrome", "Chromium"))


def pythonw(exe=None) -> str:
    exe = exe or sys.executable
    cand = os.path.join(os.path.dirname(exe), "pythonw.exe")
    return cand if os.path.isfile(cand) else exe


def icon_path(root=ROOT) -> str:
    return os.path.join(root, "assets", "daybook.ico")


def window_properties(root=ROOT, exe=None) -> dict:
    """蓋在視窗上的東西：ID，和從工作列那一格再開一次時要跑的指令、圖示、名字。"""
    props = {PID_ID: APP_ID}
    script = os.path.join(root, "Daybook.pyw")
    if os.path.isfile(script):
        props[PID_RELAUNCH_COMMAND] = f'"{pythonw(exe)}" "{script}"'
        props[PID_RELAUNCH_NAME] = NAME
        if os.path.isfile(icon_path(root)):
            props[PID_RELAUNCH_ICON] = f"{icon_path(root)},0"
    return props


class Tagger:
    """等 Daybook 的 app 視窗出現，把工作列身分蓋上去；幾秒後再蓋一次（瀏覽器開視窗時會設自己的 ID）。"""

    def __init__(self, backend, props, icon=None, sleep=time.sleep, clock=time.monotonic):
        self.b, self.props, self.icon = backend, props, icon
        self.sleep, self.clock = sleep, clock
        self.done = {}                                   # hwnd → 蓋了幾次
        self.first = {}                                  # hwnd → 第一次蓋的時間

    def step(self) -> int:
        n = 0
        for hwnd, cls, title in self.b.windows():
            if not is_app_window(cls, title) or self.done.get(hwnd, 0) >= 2:
                continue
            if self.done.get(hwnd) == 1 and self.clock() - self.first[hwnd] < 3:
                continue
            try:
                self.b.stamp(hwnd, self.props)
                if self.icon and not self.done.get(hwnd):
                    self.b.set_icon(hwnd, self.icon)
                self.first.setdefault(hwnd, self.clock())
                self.done[hwnd] = self.done.get(hwnd, 0) + 1
                n += 1
            except Exception:  # noqa: BLE001 — 蓋不上去就算了，不再試這個視窗
                self.done[hwnd] = 2
        return n

    def run(self, seconds=45, interval=0.5) -> dict:
        end = self.clock() + seconds
        while self.clock() < end:
            self.step()
            self.sleep(interval)
        return dict(self.done)


# ------------------------------------------------------------------------------------------ Windows 的管線
class GUID(ctypes.Structure):
    _fields_ = [("Data1", ctypes.c_uint32), ("Data2", ctypes.c_uint16), ("Data3", ctypes.c_uint16), ("Data4", ctypes.c_ubyte * 8)]


class PROPERTYKEY(ctypes.Structure):
    _fields_ = [("fmtid", GUID), ("pid", ctypes.c_uint32)]


class PROPVARIANT(ctypes.Structure):
    _fields_ = [("vt", ctypes.c_ushort), ("r1", ctypes.c_ushort), ("r2", ctypes.c_ushort), ("r3", ctypes.c_ushort),
                ("ptr", ctypes.c_void_p), ("pad", ctypes.c_void_p)]


def read_wstr(ptr) -> str:
    units = []
    while True:
        u = ctypes.c_uint16.from_address(ptr + 2 * len(units)).value
        if u == 0:
            break
        units.append(u)
    return struct.pack(f"<{len(units)}H", *units).decode("utf-16-le", "replace")


def guid(text) -> GUID:
    return GUID.from_buffer_copy(uuid.UUID(text).bytes_le)


def _key(pid) -> PROPERTYKEY:
    return PROPERTYKEY(guid(FMTID_APPUSERMODEL), pid)


_FUNC = getattr(ctypes, "WINFUNCTYPE", ctypes.CFUNCTYPE)      # Windows 是 stdcall（別的系統只是為了讓測試能 import）


def _vcall(ptr, index, argtypes, *args):
    """叫 COM 物件的第 index 個方法。"""
    table = ctypes.cast(ctypes.cast(ptr, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
    fn = _FUNC(ctypes.c_long, ctypes.c_void_p, *argtypes)(table[index])
    hr = fn(ptr, *args)
    if hr < 0:
        raise OSError(f"COM call {index} failed (0x{hr & 0xFFFFFFFF:08X})")
    return hr


class com:
    """用 Windows 的殼層功能（讀寫捷徑、視窗的屬性）之前要先在這條執行緒上開 COM；用完關掉。
    別人已經用另一種方式開過（RPC_E_CHANGED_MODE）也沒關係，照樣能用。"""

    def __enter__(self):
        self.opened = False
        try:
            self.opened = ctypes.windll.ole32.CoInitializeEx(None, 2) in (0, 1)      # COINIT_APARTMENTTHREADED；S_OK、S_FALSE 都要配一次關
        except Exception:  # noqa: BLE001
            pass
        return self

    def __exit__(self, *exc):
        if self.opened:
            try:
                ctypes.windll.ole32.CoUninitialize()
            except Exception:  # noqa: BLE001
                pass
        return False


class PropStore:
    """包一個 IPropertyStore（方法順序：QueryInterface、AddRef、Release、GetCount、GetAt、GetValue、SetValue、Commit）。"""

    def __init__(self, ptr, ole32=None):
        self.ptr = ptr
        self.ole32 = ole32 or ctypes.windll.ole32

    def set_string(self, pid, text):
        raw = text.encode("utf-16-le") + b"\0\0"
        self.ole32.CoTaskMemAlloc.restype = ctypes.c_void_p
        self.ole32.CoTaskMemAlloc.argtypes = [ctypes.c_size_t]
        mem = self.ole32.CoTaskMemAlloc(len(raw))
        if not mem:
            raise MemoryError("CoTaskMemAlloc")
        ctypes.memmove(mem, raw, len(raw))
        pv = PROPVARIANT(VT_LPWSTR, 0, 0, 0, mem, None)
        key = _key(pid)
        try:
            _vcall(self.ptr, 6, (ctypes.POINTER(PROPERTYKEY), ctypes.POINTER(PROPVARIANT)), ctypes.byref(key), ctypes.byref(pv))
        finally:
            self.ole32.PropVariantClear(ctypes.byref(pv))

    def get_string(self, pid) -> str:
        pv = PROPVARIANT()
        key = _key(pid)
        _vcall(self.ptr, 5, (ctypes.POINTER(PROPERTYKEY), ctypes.POINTER(PROPVARIANT)), ctypes.byref(key), ctypes.byref(pv))
        try:
            return read_wstr(pv.ptr) if pv.vt == VT_LPWSTR and pv.ptr else ""
        finally:
            self.ole32.PropVariantClear(ctypes.byref(pv))

    def commit(self):
        _vcall(self.ptr, 7, ())

    def release(self):
        try:
            table = ctypes.cast(ctypes.cast(self.ptr, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
            _FUNC(ctypes.c_ulong, ctypes.c_void_p)(table[2])(self.ptr)
        except Exception:  # noqa: BLE001
            pass


class WinBackend:
    """真的去問 Windows（只在 Windows 用）。"""

    def __init__(self):
        from ctypes import wintypes
        self.w = wintypes
        self.u32, self.s32 = ctypes.windll.user32, ctypes.windll.shell32
        self.u32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
        self.u32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
        self.u32.IsWindowVisible.argtypes = [wintypes.HWND]
        self.u32.IsIconic.argtypes = [wintypes.HWND]
        self.u32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
        self.u32.SetForegroundWindow.argtypes = [wintypes.HWND]
        self.u32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        self.u32.SendMessageW.restype = ctypes.c_ssize_t
        self.u32.LoadImageW.argtypes = [wintypes.HINSTANCE, wintypes.LPCWSTR, wintypes.UINT, ctypes.c_int, ctypes.c_int, wintypes.UINT]
        self.u32.LoadImageW.restype = ctypes.c_void_p
        self.s32.SHGetPropertyStoreForWindow.argtypes = [wintypes.HWND, ctypes.POINTER(GUID), ctypes.POINTER(ctypes.c_void_p)]
        self.s32.SHGetPropertyStoreFromParsingName.argtypes = [wintypes.LPCWSTR, ctypes.c_void_p, ctypes.c_int, ctypes.POINTER(GUID),
                                                               ctypes.POINTER(ctypes.c_void_p)]

    def windows(self) -> list:
        out = []
        w = self.w
        cb_t = ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)

        def cb(hwnd, _l):
            if self.u32.IsWindowVisible(hwnd):
                cls, title = ctypes.create_unicode_buffer(256), ctypes.create_unicode_buffer(512)
                self.u32.GetClassNameW(hwnd, cls, 256)
                self.u32.GetWindowTextW(hwnd, title, 512)
                out.append((hwnd, cls.value, title.value))
            return True
        self.u32.EnumWindows(cb_t(cb), 0)
        return out

    def stamp(self, hwnd, props):
        ppv = ctypes.c_void_p()
        iid = guid(IID_IPROPERTYSTORE)
        hr = self.s32.SHGetPropertyStoreForWindow(hwnd, ctypes.byref(iid), ctypes.byref(ppv))
        if hr != 0 or not ppv.value:
            raise OSError(f"SHGetPropertyStoreForWindow failed (0x{hr & 0xFFFFFFFF:08X})")
        store = PropStore(ppv.value)
        try:
            for pid, text in props.items():
                store.set_string(pid, text)
        finally:
            store.release()

    def set_icon(self, hwnd, path):
        """標題列、Alt-Tab 的圖示（工作列那一格的圖示跟捷徑走）。"""
        if not os.path.isfile(path):
            return
        for kind, metric in ((0, 49), (1, 11)):                      # ICON_SMALL / SM_CXSMICON、ICON_BIG / SM_CXICON
            size = self.u32.GetSystemMetrics(metric)
            icon = self.u32.LoadImageW(None, path, 1, size, size, 0x10)       # IMAGE_ICON、LR_LOADFROMFILE
            if icon:
                self.u32.SendMessageW(hwnd, 0x80, kind, icon)                # WM_SETICON

    def raise_window(self, hwnd):
        if self.u32.IsIconic(hwnd):
            self.u32.ShowWindow(hwnd, 9)                                      # SW_RESTORE
        self.u32.SetForegroundWindow(hwnd)

    def shortcut_store(self, path) -> PropStore:
        ppv = ctypes.c_void_p()
        iid = guid(IID_IPROPERTYSTORE)
        hr = self.s32.SHGetPropertyStoreFromParsingName(path, None, GPS_READWRITE, ctypes.byref(iid), ctypes.byref(ppv))
        if hr != 0 or not ppv.value:
            raise OSError(f"SHGetPropertyStoreFromParsingName failed (0x{hr & 0xFFFFFFFF:08X})")
        return PropStore(ppv.value)


def stamp_shortcut(path, backend=None) -> bool:
    """給一個捷徑 Daybook 的 ID（本來就有就不動）。True = 改了。"""
    with com():
        backend = backend or WinBackend()
        store = backend.shortcut_store(path)
        try:
            if store.get_string(PID_ID) == APP_ID:
                return False
            store.set_string(PID_ID, APP_ID)
            store.commit()
            return True
        finally:
            store.release()


def shortcut_identity(path, backend=None) -> str:
    """這個捷徑現在的工作列身分（沒有 → ""）。"""
    with com():
        store = (backend or WinBackend()).shortcut_store(path)
        try:
            return store.get_string(PID_ID)
        finally:
            store.release()


def window_identity(hwnd, backend=None) -> str:
    """這個視窗現在的工作列身分（沒有、讀不到 → ""）。"""
    with com():
        backend = backend or WinBackend()
        ppv = ctypes.c_void_p()
        iid = guid(IID_IPROPERTYSTORE)
        hr = backend.s32.SHGetPropertyStoreForWindow(hwnd, ctypes.byref(iid), ctypes.byref(ppv))
        if hr != 0 or not ppv.value:
            return ""
        store = PropStore(ppv.value)
        try:
            return store.get_string(PID_ID)
        finally:
            store.release()


# ------------------------------------------------------------------------------------------ 給外面叫的
def set_process_id() -> bool:
    """開任何視窗之前：這個程式屬於 Daybook 那一格。"""
    if not IS_WIN:
        return False
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(ctypes.c_wchar_p(APP_ID))
        return True
    except Exception:  # noqa: BLE001
        return False


def focus_window(backend=None) -> bool:
    """把已經開著的 Daybook 視窗叫到最前面（縮小的先還原）。找到而且叫了 → True。
    要由「使用者剛點開的那個程式」來叫：Windows 只讓剛被使用者啟動的程式把視窗搶到前面。"""
    if backend is None:
        if not IS_WIN:
            return False
        try:
            backend = WinBackend()
        except Exception:  # noqa: BLE001
            return False
    try:
        for hwnd, cls, title in backend.windows():
            if is_app_window(cls, title):
                backend.raise_window(hwnd)
                return True
    except Exception:  # noqa: BLE001
        pass
    return False


def tag_window(seconds=45) -> bool:
    """剛開了 Edge 的 app 視窗之後：在背景找到它，蓋上 Daybook 的工作列身分。"""
    if not IS_WIN:
        return False

    def work():
        try:
            with com():
                Tagger(WinBackend(), window_properties(), icon=icon_path()).run(seconds)
        except Exception:  # noqa: BLE001
            pass
    threading.Thread(target=work, name="daybook-taskbar", daemon=True).start()
    return True
