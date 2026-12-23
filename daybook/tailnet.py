"""用使用者自己的 Tailscale 讓「自己的手機」連到這台電腦上的 Daybook（只有開了手機同步才會用到）。

- 指令是 `tailscale serve`：只給同一個 Tailscale 帳號的裝置，**不是** `funnel`（那會對整個網路公開，這裡絕對不用）。
- 只管 PORT（8444）這一個埠：Tallomi 用 8443 和 443，互相不影響；關掉時也只關這一個。8444 已經給別的程式用就不動它、說清楚。
- Daybook 自己不連網：連線由 Tailscale 做，這裡只叫它的程式、讀它印出來的字。
- 測試一律設 DAYBOOK_TAILSCALE（替身的路徑；不存在 = 沒裝），不碰真的 Tailscale。
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys

PORT = 8444
LINK = re.compile(r"https://login\.tailscale\.com/[A-Za-z0-9/?=&_.%-]+")


def find(env=None):
    env = os.environ if env is None else env
    given = env.get("DAYBOOK_TAILSCALE")
    if given is not None:
        return given if given and os.path.exists(given) else None
    hit = shutil.which("tailscale")
    if hit:
        return hit
    if sys.platform.startswith("win"):
        places = [os.path.join(env.get(k) or "", "Tailscale", "tailscale.exe") for k in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA") if env.get(k)]
    else:
        places = ["/Applications/Tailscale.app/Contents/MacOS/Tailscale"]
    return next((p for p in places if os.path.isfile(p)), None)


def run(args, timeout=25):
    """(結束碼, 印出來的字)。逾時 → (None, 到目前為止印的)：Tailscale 等使用者去網頁按同意時會一直等。"""
    exe = find()
    if not exe:
        return None, ""
    try:
        p = subprocess.run([exe, *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, timeout=timeout,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return p.returncode, (p.stdout or b"").decode("utf-8", "replace")
    except subprocess.TimeoutExpired as e:
        return None, (e.stdout or b"").decode("utf-8", "replace")
    except OSError as e:
        return None, str(e)


def _json(args):
    code, text = run(args, timeout=10)
    try:
        data = json.loads(text[text.index("{"):]) if code == 0 and "{" in text else {}
    except ValueError:
        data = {}
    return data if isinstance(data, dict) else {}


def name() -> str:
    """這台電腦在 Tailscale 裡的名字（xxx.ts.net）；沒登入、沒開 → ""。"""
    st = _json(["status", "--json"])
    if st.get("BackendState") not in (None, "Running"):
        return ""
    return str((st.get("Self") or {}).get("DNSName") or "").rstrip(".").lower()


def served() -> list:
    """PORT 現在交給誰（["http://127.0.0.1:48788"]）；沒有 → []。"""
    st = _json(["serve", "status", "--json"])
    out = []
    for host, web in (st.get("Web") or {}).items():
        if str(host).endswith(f":{PORT}"):
            out += [str(h.get("Proxy") or h.get("Path") or "?") for h in ((web or {}).get("Handlers") or {}).values()]
    if not out and str(PORT) in (st.get("TCP") or {}):
        out.append("?")
    return out


def turn_on(local_port) -> dict:
    """{"url"} 或 {"error": 白話原因, "link": 要去按同意的網頁（可能沒有）}。"""
    if not find():
        return {"error": "這台電腦沒有裝 Tailscale。到 tailscale.com/download 安裝（免費），電腦和手機用同一個帳號登入，再按一次。"}
    host = name()
    if not host:
        return {"error": "Tailscale 沒有登入或沒有開。請打開它、登入，再按一次。"}
    target = f"http://127.0.0.1:{local_port}"
    now = served()
    if any(t.rstrip("/") != target for t in now):
        return {"error": f"這台電腦的 {PORT} 埠已經給別的程式用了，Daybook 沒有動它。"}
    if not now:
        code, text = run(["serve", "--bg", f"--https={PORT}", target])
        if code != 0:
            link = LINK.search(text)
            if link:
                return {"error": "Tailscale 要你先在網頁上同意一次。按「打開網頁」同意以後，再按一次「打開手機同步」。", "link": link.group(0)}
            return {"error": "Tailscale 沒有設定成功。請到 login.tailscale.com/admin/dns 確認 MagicDNS 和 HTTPS Certificates 都開著。"
                             + (f"（{' '.join(text.split())[:160]}）" if text.strip() else "")}
    return {"url": f"https://{host}:{PORT}/"}


def turn_off(local_port) -> bool:
    """只拿掉 Daybook 自己的那一個。"""
    if not find() or not any(t.rstrip("/") == f"http://127.0.0.1:{local_port}" for t in served()):
        return True
    return run(["serve", f"--https={PORT}", "off"], timeout=15)[0] == 0
