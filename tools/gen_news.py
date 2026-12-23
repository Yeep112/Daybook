"""換版本時跑：把 release.json 的版本和更新說明寫進 docs/version.js（「這版有哪些新功能」）和 docs/sw.js 的 VERSION。

  python tools/gen_news.py

不要手改 docs/version.js；沒同步的話 tests/test_repo.py 會擋。
"""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KEEP = 5                                                 # 畫面上只看最近幾版


def version_js(release: dict) -> str:
    news = [{k: v[k] for k in ("version", "date", "notes")} for v in [release] + release.get("history", [])][:KEEP]
    return ("/* 這個檔由 tools/gen_news.py 從 release.json 產生，不要手改。畫面「設定 → 關於」用它。 */\n"
            f'self.DAYBOOK_VERSION = "{release["version"]}";\n'
            f"self.DAYBOOK_NEWS = {json.dumps(news, ensure_ascii=False, indent=1)};\n")


def main() -> int:
    release = json.loads((ROOT / "release.json").read_text(encoding="utf-8"))
    with open(ROOT / "docs" / "version.js", "w", encoding="utf-8", newline="\n") as f:
        f.write(version_js(release))
    sw = (ROOT / "docs" / "sw.js").read_text(encoding="utf-8")
    with open(ROOT / "docs" / "sw.js", "w", encoding="utf-8", newline="\n") as f:
        f.write(re.sub(r'var VERSION = "[^"]+"', f'var VERSION = "{release["version"]}"', sw))
    print("Daybook v" + release["version"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
