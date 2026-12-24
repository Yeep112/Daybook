"""設定防火牆（雙擊 設定防火牆.bat）：讓 Daybook 真的連不出去。只要做一次。

1. 從 python.org 下載一份官方的 Python（約 11 MB，比對 SHA-256），放在 %LOCALAPPDATA%\\Daybook，只給 Daybook 用
   （免安裝版本來就帶著一份，直接用，不用下載）
2. 跳出 Windows 的「是否允許」，按「是」：加一條防火牆規則，擋掉那一份 Python 往外的連線
3. 真的試連一次 github.com，確認連不出去（只試著接上，不送任何東西）
已經設定好的再雙擊一次：會問要不要拿掉。不讀你的日誌、待辦、記事。別的軟體和你平常用的 Python 都不受影響。
"""
from __future__ import annotations

import os
import socket
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(Path(__file__).resolve().parent)]

from daybook import paths  # noqa: E402
from daybook.lock import APP  # noqa: E402
from daybook.yeep_core import netlock  # noqa: E402

TRY = ("github.com", 443)


def python_zip(root=ROOT) -> bytes:
    """一份嵌入式 Python（zip）：免安裝版用它帶著的那一份，不然從 python.org 下載。"""
    own = Path(root) / "python"
    if (own / "pythonw.exe").is_file():
        import io
        import zipfile
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as z:
            for f in own.rglob("*"):
                if f.is_file() and "__pycache__" not in f.parts:
                    z.write(f, f.relative_to(own).as_posix())
        return buf.getvalue()
    import make_portable
    return make_portable.fetch()


def outside():
    """平常的 Python 連不連得到外面（連不到就沒辦法比較）→ IP 或 None。"""
    try:
        with socket.create_connection(TRY, 8) as s:
            return s.getpeername()[0]
    except OSError:
        return None


def setup(out=print, home=None, add=None) -> int:
    home = home or paths.home()
    out("1/3 準備 Daybook 專用的 Python…")
    try:
        os.makedirs(home, exist_ok=True)
        if not os.path.isfile(netlock.exe_path(home)):
            netlock.install(python_zip(), home)
    except Exception as e:  # noqa: BLE001 — 下載失敗、比對不對：什麼都沒改
        out(f"✗ 沒有準備好（{type(e).__name__}: {e}）。要連網才能下載，等一下再試一次。")
        return 1
    if netlock.status(home) != "on":
        out("2/3 加防火牆規則：Windows 會問「是否允許」，按「是」…")
        got = (add or netlock.add)(APP, home)
        if got is None:
            out("✗ 你按了「否」，沒有設定。Daybook 照舊可以用；想設定時再雙擊一次。")
            return 1
    else:
        out("2/3 防火牆規則已經有了。")
    if netlock.status(home) != "on":
        out("✗ 規則沒有作用：Windows 防火牆可能關著，或由別的防毒軟體接管。Daybook 照舊可以用，但沒有鎖住。")
        return 1
    out("3/3 真的試連一次…")
    ip = outside()
    if ip is None:
        out("✓ 規則設定好了。現在沒有網路，沒辦法試連；有網路時再雙擊一次就會試。")
        return 0
    if netlock.probe(home, ip, TRY[1]) is not False:
        out("✗ 規則在，但 Daybook 那一份 Python 還是連得出去（可能是別的防火牆軟體接管）。把這段話貼給 Claude。")
        return 1
    out("\n✓ 好了：Daybook 連不出去，別的軟體不受影響。下次打開 Daybook 就會用這一份。")
    out("  手機同步走你自己的 Tailscale，照常可以用。設定 → 誰看得到我的資料，看得到現在有沒有鎖著。")
    return 0


def main() -> int:
    if not sys.platform.startswith("win"):
        print("這個只在 Windows 用。")
        return 0
    if netlock.status(paths.home()) == "on":
        print("Daybook 已經鎖住了，連不出去。")
        try:
            answer = input("要拿掉嗎？輸入 R 再按 Enter ＝ 拿掉；直接按 Enter ＝ 重新檢查一次：").strip().lower()
        except (EOFError, KeyboardInterrupt):
            answer = ""
        if answer == "r":
            netlock.remove(APP)
            print("規則還在（你按了「否」？）。" if netlock.status(paths.home()) == "on" else "✓ 拿掉了。Daybook 照常可以用，只是不再由防火牆擋著。")
            return 0
    return setup()


if __name__ == "__main__":
    sys.exit(main())
