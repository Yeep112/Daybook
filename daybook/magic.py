"""Magic Tool 裡這個樣品做過哪些步驟（蝕刻、蒸鍍、量測…）：只讀、不寫，也不連網。

Magic Tool 每新增一步就會在這台電腦的「研究日誌」記一筆（MagicTool 的資料夾裡 journal/journal_cache.json，
還沒送出去的在 journal_outbox.json）。格式是 yeep-core 的 journal：修改、刪除都是新增一筆指向舊的（supersedes）。

  steps(樣品)  → [{"date", "time", "what", "text", "who"}…]，照時間排。沒裝 Magic Tool、沒有紀錄、檔案壞了 → []

日誌是全實驗室共用的，編號可能不同人都有：有兩個人以上用同一個編號時，who 寫是誰的樣品。依賴：只有標準函式庫。
"""
from __future__ import annotations

import json
import os
import re
import sys
import threading

KINDS = {"design": "設計", "transfer": "轉移", "cover": "Cover hBN", "cleaning": "清潔", "marker": "Marker", "contact": "Contact",
         "top_gate": "Top gate", "litho_group": "微影 / Lift-off", "lithography": "微影（顯影後）", "plasma": "Plasma 清潔", "rie": "RIE", "icp": "ICP",
         "ion_mill": "離子研磨", "deposit": "鍍膜", "liftoff": "Lift-off", "afm": "AFM", "raman": "Raman", "inspection": "OM 檢查", "bonding": "打線", "measurement": "量測", "analysis": "分析",
         "status": "狀態", "result": "結果", "new_sample": "新樣品", "import": "舊資料", "etch_result": "蝕刻結果",
         "idea": "想法", "meeting": "組會", "literature": "文獻", "other": "其他"}
ROUNDS = ("marker", "contact", "top_gate")
MAX_BYTES = 40 * 1024 * 1024
_WHEN = re.compile(r"^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?")
_lock = threading.Lock()
_held = {}                                                 # 路徑 → (修改時間、大小, 內容)：沒變就不重讀


def folder() -> str:
    """Magic Tool 放日誌的資料夾（和它自己算的一樣）。DAYBOOK_MAGIC：測試用；空的 = 當作沒裝。"""
    if "DAYBOOK_MAGIC" in os.environ:
        return os.environ["DAYBOOK_MAGIC"]
    base = os.environ.get("MAGIC_DATA")
    if not base:
        if os.environ.get("LOCALAPPDATA"):
            base = os.path.join(os.environ["LOCALAPPDATA"], "MagicTool")
        elif sys.platform == "darwin":
            base = os.path.join(os.path.expanduser("~"), "Library", "Application Support", "MagicTool")
        else:
            base = os.path.join(os.path.expanduser("~"), ".magictool")
    return os.path.join(base, "journal")


def _read(path) -> list:
    try:
        st = os.stat(path)
        sig = (st.st_mtime_ns, st.st_size)
        with _lock:
            if path in _held and _held[path][0] == sig:
                return _held[path][1]
        if st.st_size > MAX_BYTES:
            return []
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):                          # 剛好寫到一半：下次再讀
        return []
    rows = [e for e in data if isinstance(e, dict) and isinstance(e.get("id"), str)] if isinstance(data, list) else []
    with _lock:
        _held[path] = (sig, rows)
    return rows


def _key(v) -> str:
    return re.sub(r"\s+", "", str(v)).lower()


def _s(v) -> str:
    return v.strip() if isinstance(v, str) else ""


def _line(e) -> tuple:
    kind = _s(e.get("kind"))
    what = KINDS.get(kind, kind or "其他")
    if kind in ROUNDS and e.get("n"):
        what += f" {e['n']}"
    text = _s(e.get("raw")) or _s(e.get("note"))
    got = e.get("result")
    if kind == "result" and isinstance(got, dict):
        bits = [f"R {got['r_ohm']} Ω" if got.get("r_ohm") not in (None, "") else "", "超導" if got.get("sc_contact") else "",
                f"Tc {got['tc_k']} K" if got.get("tc_k") not in (None, "") else ""]
        text = "、".join(b for b in bits if b) or text
    if e.get("state") == "draft":
        what += "（草稿）"
    return what, text[:600]


def steps(sample) -> list:
    want = _key(sample) if isinstance(sample, str) else ""
    where = folder()
    if not want or not where:
        return []
    rows = {}
    for name in ("journal_outbox.json", "journal_cache.json"):
        for e in _read(os.path.join(where, name)):
            rows[e["id"]] = e
    replaced = {e.get("supersedes") for e in rows.values() if isinstance(e.get("supersedes"), str)}
    mine = [e for e in rows.values() if e["id"] not in replaced and e.get("state") != "deleted"
            and isinstance(e.get("samples"), list) and any(_key(x) == want for x in e["samples"])]
    many = len({_s(e.get("user")) for e in mine}) > 1
    out = []
    for e in sorted(mine, key=lambda e: (_s(e.get("time")), e["id"])):
        m = _WHEN.match(_s(e.get("time")))
        what, text = _line(e)
        out.append({"date": m.group(1) if m else "", "time": (m.group(2) or "") if m else "", "what": what, "text": text, "who": _s(e.get("user")) if many else ""})
    return out
