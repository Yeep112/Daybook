# AGENTS.md

給所有 AI 程式助手（Claude、Codex、Copilot…）的規則和 `CLAUDE.md` 相同，請先讀 [CLAUDE.md](CLAUDE.md)，
再讀 [docs/worklog.md](docs/worklog.md)（先看「進行中」）。

重點：
- 只推 `pending` 分支，雲端測試全過才算完成；不推 main、不按 Merge、不用 `--force`。好幾個對話同時改時先推 `claim/<版本>` 佔版本號。
- 推 `pending` 之前跑 `python tools/prepush.py`；✗ 就不要推。
- 電腦版只用 Python 標準函式庫、Python 3.9 相容；畫面（`docs/`）只用瀏覽器本來就有的東西，不裝套件、不用打包工具。文字檔一律 UTF-8；介面訊息用繁體中文。
- **使用者的資料不能外流**：程式不連任何網站（畫面有 CSP 擋著、電腦版只聽 127.0.0.1）；Yeep Hub 卡片只給數字；repo 裡不放任何人的日誌、待辦、備份。
- 不放私人檔案（金鑰、帳本、token）；不向使用者要密碼。
- 每個功能都要離線能用（手機、電腦都一樣）；文字框點進去游標放在最後；展開／收起點整列都可以。
- 測試只能寫在暫存資料夾，用完刪掉（`tests/test_zz_cleanup.py` 會檢查）；測試不跟今天幾號綁死。
- 要花錢的東西先問使用者。
- 測試：`python -m unittest discover -s tests -t .`、`node --test tests/core.test.js tests/scene.test.js`、`python -m daybook --selftest`、畫面：`node tests/e2e.js`（要 Playwright）。
- **會涉及使用者隱私的改動**：先在對話寫「這樣做會涉及我的隱私」，再三確認（至少兩次）；沒有明確同意就略過不做；修改時用自己編的測試檔測、用完刪掉（詳見 CLAUDE.md 那一節）。

- 改到哪一塊，先讀 `docs/rules.md` 的那一節（v0.52.0 起完整的規則在那裡，`CLAUDE.md` 只放違反了會出事的和目錄）。
