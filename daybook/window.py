"""把 Daybook 的畫面放進一個自己的視窗。

用這台電腦本來就有的 Edge（Windows 10／11 一定有）或 Chrome 的「app 視窗」：沒有分頁、沒有網址列，看起來就是一個獨立的程式。
給它自己的設定資料夾（profile），所以和你平常上網的 Edge／Chrome 完全分開、互不影響。找不到就用預設瀏覽器開一個分頁，一樣能用。
視窗裡只會連到這台電腦上的 Daybook（127.0.0.1）。瀏覽器自己也會連微軟、Google（購物、自動填入、字典、時間…）：
把它的代理指到一個沒有人在聽的地方（--proxy-server=127.0.0.1:9；連 127.0.0.1 本來就不經過代理），整個視窗就連不出去，不用一項一項去關。
查網址（DNS）不經過代理，偶爾還是會問一次，所以也關掉（--host-resolver-rules：除了自己，什麼名字都查不到）。
所以日誌裡的網址由 /api/open-link 交給平常用的瀏覽器開。每一版用 tools/net_audit.js 錄連線確認。只用標準函式庫。
"""
from __future__ import annotations

import ntpath
import os
import posixpath
import shutil
import subprocess
import sys
import webbrowser

SIZE = (1180, 820)
FLAGS = ["--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-component-update",
         "--disable-sync", "--disable-extensions", "--proxy-server=http://127.0.0.1:9", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1", "--no-pings", "--disable-domain-reliability", "--disk-cache-size=1048576",
         "--disable-features=Translate,TranslateUI,msEdgeTranslate,AutofillServerCommunication"]       # 不問要不要翻譯（翻譯會把畫面上的字送出去）


def candidates(platform=None, env=None) -> list:
    platform = platform or sys.platform
    env = os.environ if env is None else env
    if platform.startswith("win"):
        roots = [env.get(k) for k in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")]
        rel = (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe")
        return [ntpath.join(root, r) for r in rel for root in roots if root]
    if platform == "darwin":
        apps = ["/Applications", posixpath.join(os.path.expanduser("~"), "Applications")]
        rel = ("Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "Google Chrome.app/Contents/MacOS/Google Chrome")
        return [posixpath.join(a, r) for r in rel for a in apps]
    return ["microsoft-edge", "google-chrome", "chromium", "chromium-browser"]


def find_browser(platform=None, env=None, isfile=os.path.isfile, which=shutil.which):
    for c in candidates(platform, env):
        if "/" in c or "\\" in c:                       # 完整路徑（不是只有名字）
            if isfile(c):
                return c
        else:
            found = which(c)
            if found:
                return found
    return None


def command(exe, url, profile, size=SIZE) -> list:
    return [exe, f"--app={url}", f"--user-data-dir={profile}", f"--window-size={size[0]},{size[1]}"] + FLAGS


def open_ui(url, profile, browser=None, popen=subprocess.Popen, fallback=webbrowser.open):
    """開視窗。回傳視窗的程序（用預設瀏覽器開的話是 None）。"""
    exe = browser if browser is not None else find_browser()
    if exe:
        try:
            os.makedirs(profile, exist_ok=True)
            return popen(command(exe, url, profile), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except Exception:  # noqa: BLE001 — 開不了 app 視窗就改用預設瀏覽器
            pass
    fallback(url)
    return None
