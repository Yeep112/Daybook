# 開發紀錄

新的寫在最上面。每一筆：版本、日期、改了什麼、改哪些檔案、為什麼、還沒做完的、狀態。

## 進行中

（開始做之前在這裡寫一行：哪個對話、做什麼、佔了哪個版本號（`claim/<版本>` 分支）、會改哪些檔案。推 pending 之後搬到下面。）

- （目前沒有）

---

## 之後要做的（使用者還沒說「開始」的不要直接做）

- **v0.2.0：手機和電腦自動同步。** v0.1.0 只能用備份檔互傳（已經在 README 和設定頁講明）。做法要守 `CLAUDE.md` 隱私第 6 條：
  只能是使用者自己的裝置直接互連（手機連得到電腦時，例如 Tailscale，像 Tallomi），不經過任何伺服器。
  資料格式已經準備好了（每項有 `u`／`by`，合併不怕順序、不怕重複）：電腦版加一個「手機可以連的位址＋配對碼」，手機把自己改過的送過去、拿回電腦有的。
  手機版的網站是 https、電腦在區域網路是 http，瀏覽器會擋（mixed content）：要先想好（Tailscale 的 https 憑證、或電腦版自己也能送頁面給手機）。**先和使用者討論再做。**
- **加進 Yeep Hub 的清單**：要等 v0.1.0 發佈到 main 之後（Yeep Hub 的雲端測試會讀 GitHub 上 main 的 `yeep.json`）。見下面 v0.1.0 的「還沒做完的」。
- 提醒（到時間跳通知）：手機的網站 App 要通知得靠推播伺服器，和「不連任何地方」衝突；電腦版可以在開著的時候提醒。先問使用者要不要。
- 附圖片（顯微鏡照片、量測圖）：資料檔會變大，同步資料夾和備份檔都要重新設計；Magic Tool 的研究日誌已經有照片，先確認兩邊怎麼分工。
- 和 Magic Tool 的研究日誌互通（同一個 `#樣品編號`）：現在只做到「別的軟體帶 `sample` 打開 Daybook → 篩出那個標籤」。

## v0.1.0（2026-12-23）— 第一版：今天／待辦／日誌／記事本；電腦版＋手機版；接上 Yeep Hub｜狀態：已推 pending

使用者 2026-12-23：「開始製作一個記事本 實驗日誌的軟體 讓我可以紀錄每日代辦事項或是代辦事項等等 別且要融入 yeephub」。問了三件事：

- 名字 **Daybook**；手機 **要有完整畫面**；repo **「公開 但個人資料不要外流 每個使用者都是獨立的軟體」**。
- 之後又說：「記住 所有改動都要寫進 repo 等等 比照其他軟體」→ `CLAUDE.md`、`AGENTS.md`、這份紀錄、`發佈與更新.md` 都照其他軟體的樣子放。

### 做了什麼（為什麼這樣做）

- **一份畫面兩邊用**（`docs/`）：手機從網站（GitHub Pages）加到主畫面，資料在那支手機的 IndexedDB，service worker 讓它離線能開；
  電腦版 `python -m daybook` 在 127.0.0.1 開一個小伺服器，用 Edge／Chrome 的 App 視窗當自己的視窗，資料在電腦的資料夾。
  不用任何套件、不用打包（使用者要「輕量」，而且別人下載 ZIP 就要能用）。
- **資料**：三種項目（`todo`／`note`／`page`），每項有 `id`、`u`（最後改的時間）、`by`（哪台裝置）、刪除留記號 `x`。合併＝同一個 id 留 `u` 大的。
  電腦版每台裝置只往自己的 `daybook-<代號>.jsonl` 後面加，畫面看到的是資料夾裡所有檔合起來：
  這樣放在 Synology Drive 給兩台電腦用也不會互相蓋掉、不會有衝突的副本。畫面（`core.js`）和電腦版（`store.py`）各寫一次同樣的規則，`tests/fixtures/parity.json` 兩邊都要過。
- **隱私**（使用者明講）：頁面有 CSP、整個 `docs/` 沒有外面的網址、不用 `innerHTML`；伺服器只聽 127.0.0.1＋每次打開換通行碼＋檢查 Host＋白名單檔案；
  Yeep Hub 卡片只給數字；資料不在程式資料夾；關掉瀏覽器的翻譯（翻譯會把畫面上的字送出去）；通行碼不留在網址上。
- **Yeep Hub**：`yeep.json`、即時數據（`daybook/hub.py`）、打開時 `announce`、收 `open` 訊息（`date`／`sample`／`tag`／`view`）、跟著 Yeep Hub 的深淺色、
  收更新兩種收法（`tools/receive.py` 照 Yeep Hub 那份改的，用 `receivemark`）、`tools/prepush.py`。
- **工作列**：照 Tallomi `app/taskbar.py` 的做法（AppUserModelID `Yeep112.Daybook`）：捷徑和視窗蓋同一個身分，釘選後是同一格。
  已經開著時再點圖示：把開著的視窗叫到前面（`taskbar.focus_window`），不開第二個程式。開了兩個視窗時，每個視窗有自己的代號，關掉一個程式不會結束。

### 做的過程中發現、修掉的

- 新增待辦按 Enter 以後輸入框沒清空（存的時候畫面馬上重畫，草稿還沒清）→ 先清草稿再存。`tests/e2e.js`「新增完輸入框清空」。
- 匯出的檔名有中文時，有的瀏覽器會變成 `download` → 檔名改成 `daybook-backup-日期.json`。
- 伺服器擋掉的請求（沒通行碼的 POST）沒把內容讀完，同一條連線下一個請求會壞掉 → 擋掉時關連線。
- 網址裡有 `%00` 會讓伺服器出錯 → 直接 404。
- 手機的日誌頁，日期「12/23」在左邊那一欄放不下 → 手機字小一級。
- **雲端第一次跑抓到的**：Mac 上打開要等 36 秒：Python 內建的 HTTPServer 一開始會去問 DNS「127.0.0.1 叫什麼名字」（`socket.getfqdn`）→ `server.Server.server_bind` 不問了
  （`test_starting_never_asks_dns_for_a_name`）。真的在使用者的電腦（公司網路、VPN）上也可能卡，不只是測試的問題。
- 雲端的 Linux 換成 Ubuntu 26.04 之後 Playwright 1.49 的 WebKit 裝不起來 → 畫面那一台固定 `ubuntu-24.04`（之後要升 Playwright 再一起換）。
- Mac 的瀏覽器路徑在 Windows 上會被接成反斜線（只影響測試）→ 用 `posixpath`。
- 雲端的 Playwright 1.49 的 `waitForFunction` 會在頁面裡用 `eval`，被這一頁的 CSP 擋掉（我本機的 1.63 不會）→ `tests/e2e.js` 自己寫 `until()` 一直問到好。
  **CSP 不放寬、測試也不繞過 CSP**（`bypassCSP` 不要開：開了就測不到「連不到別的地方」）。之後本機用 `npm install playwright@1.49.1` 那一版跑，和雲端一樣。
- 雲端的 WebKit 第一次跑：功能全過；沒過的三類都是測試的寫法，不是畫面的問題——
  （1）Playwright 在 WebKit 截圖時往頁面塞一段樣式，被 CSP 擋、印一行錯誤（`caret: "initial"` 也一樣）→ 只有「正在截圖的那一下」這一行不算錯，其他時候照算；
  （2）手機模式（`isMobile`）中途改視窗寬度，WebKit 的版面寬度會亂掉（同一頁在一開始就是那個寬度時沒問題）→ 手機改成每種寬度各開一次
  （`phoneWidths`：320、360、430，順便放很長、不能斷的字）；視窗拉寬拉窄只在電腦模式測（多測 759／760、1159／1160 兩個換版面的邊界）；
  （3）Playwright 關頁面時不一定會讓頁面「說再見」→ 先離開那一頁再關。
- 雲端 Windows「真的開一次視窗」第一次就全過：Edge 的 App 視窗開得起來、畫面有回報、視窗的工作列身分是 `Yeep112.Daybook`、關掉後程式自己結束。

### 18:00 補上：示範用的假資料（為了 Yeep Hub 的卡片截圖）

- 使用者 17:59 問「放進 yeep hub 了嗎」→ 開始做 Yeep Hub 那邊（`Yeep112/YeepHub` v0.43.0，見那邊的 worklog）。Yeep Hub 的 `tools/capture_shots.py` 要幫每個軟體用假資料拍一張圖，
  所以這裡加 `daybook/demo.py`＋`python -m daybook --demo-data 資料夾`：全部是編的、日期跟著今天、只肯寫進還沒有 Daybook 資料的資料夾（不會混進真的日誌）。
  `tests/test_demo.py`（6 項）。假資料的格式跟著這個 repo 走，Yeep Hub 那邊只管「叫它寫、開起來、拍」。
- 我之前跟使用者說「要等 Daybook 發佈到 main 才能加進 Yeep Hub 的清單」是錯的：Yeep Hub 的比對（`tools/make_yeep_json.py --github`）對 main 上還沒有 `yeep.json` 的軟體只提醒、不算錯。

### 檔案

- 畫面：`docs/index.html`、`style.css`、`core.js`（邏輯）、`store.js`（存哪）、`app.js`（畫面）、`sw.js`、`version.js`、`manifest.webmanifest`、`icons/`
- 電腦版：`daybook/__init__.py`、`paths.py`、`store.py`、`server.py`、`window.py`、`taskbar.py`、`shortcut.py`、`hub.py`、`demo.py`、`app.py`、`__main__.py`；
  `daybook/yeep_core/`（從 yeep-core 1.14.0 複製：hubstatus、yeepmsg、receivemark、prepush、testguard、vendor、ghauth）
- 啟動：`Daybook.pyw`、`開啟 Daybook.bat`、`Daybook.command`、`安裝捷徑.bat`、`收更新.bat`、`收更新.command`
- 工具：`tools/receive.py`、`prepush.py`、`window_check.py`（真的開一次視窗）、`make_icons.py`（重做圖示才用）
- 測試：`tests/core.test.js`（15）、`tests/test_*.py`（139）、`tests/e2e.js`（瀏覽器走一遍：Chromium 184 項，雲端再加 WebKit）、`tests/fixtures/parity.json`
- 其他：`yeep.json`、`release.json`、`README.md`、`CLAUDE.md`、`AGENTS.md`、`發佈與更新.md`、`LICENSE`（MIT）、`.github/`（測試、清 claim 分支）

### 測試

- 本機（Linux、Python 3.13）：電腦版 139 項（其中 5 項只在 Windows／雲端跑）、畫面邏輯 15 項、自我檢查 12 項、瀏覽器（Chromium）走一遍 184 項、真的開一次視窗（虛擬螢幕）全過。
- 雲端（commit `4a80982`，第 5 次才全過；前 4 次沒過的原因都寫在上面「做的過程中發現、修掉的」）：
  Windows Python 3.9：140 項過（1 項略過：3.9 沒有標準函式庫清單）；Windows 3.12：140 項全過（真的建捷徑、讀回工作列身分）；Mac：140 項過；
  Linux：140 項＋畫面邏輯 15 項＋瀏覽器走一遍 347 項（Chromium＋WebKit）。
  Windows「真的開一次視窗」9 項全過：Edge 的 App 視窗、畫面 3 秒內回報、視窗標題「12/23｜Daybook」、工作列身分 `Yeep112.Daybook`、關掉後程式結束、暫存刪掉（截圖在那次 run 的 artifact `screenshots-Windows`）。
- 收更新預演：把 GitHub 的 repo 整份抄到暫存當「假的 GitHub」，照使用者第一次的做法（資料夾在 `pending` 分支）跑 `tools/receive.py`：
  讀到真的雲端結果「全部通過」、本機測試過、發佈到（假的）main、清掉 pending、留下收更新紀錄。真的 GitHub 上的 main 沒動。
- WebKit（≈ iPhone 的 Safari）和真的 Windows 視窗只有雲端測得到；沒在真的 iPhone 上點過。

### 還沒做完的

- **Yeep Hub 那邊**：做在 `Yeep112/YeepHub` v0.43.0（清單 `docs/apps.json`、圖示、假資料截圖、`tools/capture_shots.py` 的 `daybook()`、`docs/交接.md`）。
  收的順序：**先收 Daybook、再收 Yeep Hub**（反過來的話 Yeep Hub 網站上會先出現一張下載到空資料夾的卡片）。
  卡片那張圖這次是在 Claude 的 Linux 上拍的（字型不是 Windows 的）；Daybook 發佈後在 Yeep Hub 那邊用 `[shots]` 重拍一次。
- **GitHub Pages 要使用者開一次**（Settings → Pages → main `/docs`）：`發佈與更新.md` 有步驟。沒開之前手機版的網址打不開。
- 手機和電腦自動同步（上面「之後要做的」）。
- 沒在真的 iPhone 上點過（雲端只有 WebKit）；使用者第一次用的時候請他看：加到主畫面、飛航模式打開、鍵盤跳出來時下方選單有沒有擋到輸入框。
