# 開發紀錄

新的寫在最上面。每一筆：版本、日期、改了什麼、改哪些檔案、為什麼、還沒做完的、狀態。

## 進行中

（開始做之前在這裡寫一行：哪個對話、做什麼、佔了哪個版本號（`claim/<版本>` 分支）、會改哪些檔案。推 pending 之後搬到下面。）

- （目前沒有）

---

## 之後要做的（使用者還沒說「開始」的不要直接做）

- **Yeep Hub 卡片上的截圖**：現在是 v0.1.0 的畫面（Yeep Hub v0.44.0 用雲端 Windows 拍的）；Daybook 發佈後想換新畫面就在 Yeep Hub 那邊重拍。
- GitHub 右邊 About 的網址：Claude 改不了 repo 設定，要使用者自己點（About 旁的齒輪 → 勾 Use your GitHub Pages website）。
- 從 Tallomi 還沒搬的：密碼鎖（原因見 v0.2.0「沒有搬的」）。
- 手機在 Daybook 沒開著時也跳提醒：網站 App 要推播伺服器，和「不經過別人的伺服器」衝突。現在由電腦跳通知。
- Mac 的手機同步沒有「登入時自動在背景打開」（要自己先開一次 Daybook）。

## v0.33.0（2026-12-26）— 三頁整理每一格選圖、一行一列用拖的｜狀態：已推 pending

使用者 12-26 09:47 對 v0.32.0 的三項建議說「好 都做吧」。接在 pending 的 v0.32.0 後面（那時 main 是 v0.31.0）。
- **選圖**：`core.litShots`（這一篇有截圖的圖）；`app.js` `openLitDeck` 的 `picsRow`：每一格下面一排 chip，點了就放、再點拿掉，一格最多 2 張。`model[i].pics` 跟著 `litDeckWrite` 記成「## 標題」下面一行「圖檔：…」；
  `litDeckRead` 讀回 `pics`（沒有這一行就沒有這個欄位＝照預設）；`litDeckSame` 連選的圖一起比。記著的代號已經不在這一篇的附檔裡就不算。存 PowerPoint、網頁檔、PDF 都照每一格選的放。
- **用拖的**：每一行左邊一個把手（`deck-row` 裡的 `.grip`）；`drag` 跟記事本匯入那一套一樣，放開才改 `model`，可以拖到別格，靠近視窗上下邊自己捲。
- **第 2 項「三欄再多對幾篇」沒有做**：使用者這次傳的是兩個連結（一個 Nature 系列的文章頁、一個 arXiv 的網頁版），這裡拿不到 PDF 檔本身，讀 PDF 的程式沒辦法對；回覆裡請他把 PDF 傳上來。沒有為了這件事讓程式連網。
- **測試**：`tests/paper.test.js` 多 1 個（選圖的讀寫、舊的照讀、「圖檔：」開頭的內文）；`tests/e2e.js` `litFlow` 多拖曳三種（同格、跨格、拖回來），`pcFlow` 多選圖（改放到第 1 格、記得住、網頁檔裡圖在第 1 格）。
- **改的檔**：`docs/app.js`、`core.js`、`style.css`、`tests/paper.test.js`、`tests/e2e.js`、`release.json`、`docs/version.js`、`docs/sw.js`、`CLAUDE.md`、`docs/worklog.md`。
- **隱私**：沒有新的連線、沒有新的位址。
- **還沒做完的**：一格最多兩張圖；拖曳在真的手機上沒有實測（這裡用滑鼠事件測，雲端有 WebKit）；三欄的真論文還是只對過一篇。
- **沒有做的（因為涉及隱私、使用者還沒有同意）**：句子交給 AI 變成白話中文；DOI 連結；「記住我改過的判斷」。

## v0.32.0（2026-12-26）— 三頁整理一行一列、補充資料自己選主文、三欄剩下的黏字｜狀態：已推 pending

使用者 12-26 01:08 把 v0.31.0 的建議 1～3 貼回來「這些都可以做」。接在 pending 的 v0.31.0 後面。
- **一行一列**（`app.js` `openLitDeck`）：三格的字放在 `model`，預設一行一個會自己長高的文字框（`deck-line`）；點一行（`sel`）再按那一格下面的上移、下移、移到第 N 格、刪掉、加一行（`act`）。在一行裡按 Enter 會拆成兩行。
  「改成整格文字」（`data-deck-mode`）是原本的文字框，改的是同一份；存的格式（`litDeckWrite`）沒有變。
- **補充資料自己選主文**：`core.litLooksSupp`（標題寫了，或圖全部 S 開頭兩張以上）決定要不要出現那一列；`app.js` `openLitPickMain`（可以找標題、作者，最多列 40 篇）→ `litSuppMove(p, 選的那一篇)`，一樣先問一次、一樣可以復原。
  找到主文時也多一顆「不是這一篇，自己選」。放 PDF 時認出是補充資料但找不到主文，會在提示裡說可以自己選。
- **黏字**（`paper.js` `joinRow`、`show` 的 `sp`）：字母一個一個放的排法裡，「下一塊剛好接在上一塊尾巴、沒有往回疊」是空格。使用者給的那一篇從 1 句黏字變 0 句；另外四篇每一句都沒有變。
  **第 2 項「三欄再多對幾篇」這次沒有新的論文可以對**（使用者沒有再傳），只修了這一篇剩下的；之後有檔再對。
- **雲端第一次沒過、補了一個 commit**：每一行的高度原本等下一個畫面（`requestAnimationFrame`）才量，雲端的 Playwright 1.66.1 把時鐘停住時不會有下一個畫面（這裡的 1.49.1 會），「長的句子整句看得到」沒過。改成畫完當場量、視窗放上去以後再量一次。**之後新的畫面不要靠 `requestAnimationFrame` 才把東西排好**。
- **測試**：`tests/pdfmake.js` 的 `spread` 每三個空格用一次「不拉回來」的寫法（`science()` 要一字不差）；`tests/paper.test.js` 多 1 個；`tests/e2e.js` `litFlow` 多一行一列的每一種動作、長句子整句看得到、自己選主文，`pcFlow` 改成兩種改法都走。
- **改的檔**：`docs/app.js`、`core.js`、`paper.js`、`style.css`、`tests/pdfmake.js`、`tests/paper.test.js`、`tests/e2e.js`、`release.json`、`docs/version.js`、`docs/sw.js`、`CLAUDE.md`、`docs/worklog.md`。
- **隱私**：沒有新的連線、沒有新的位址。使用者的論文只在暫存裡跑，沒有進 repo。
- **還沒做完的**：一行一列不能用拖的（只有按鈕）；選主文的清單一次最多列 40 篇（要打字縮小）；三欄的真論文還是只對過一篇；真的 iPhone 沒有實測。
- **沒有做的（因為涉及隱私、使用者還沒有同意）**：句子交給 AI 變成白話中文；DOI 連結；「記住我改過的判斷」。

## v0.31.0（2026-12-26）— 三頁整理可以改，多存成網頁檔和手機比例的 PDF｜狀態：已推 pending

使用者 12-25 23:23「除了 ppt 以外可以也做 html 嗎，也要能讓我自行修改，以及手機上方便閱讀的 pdf，手機閱讀 ppt 會有跑版問題」；我提了做法，12-26 00:24「好 先這樣做」。接在 pending 的 v0.30.0 後面。
- **可以改**：`app.js` `openLitDeck` 重做：三格各一個標題和一個文字框（一行一句），一開始是 `core.litSlides` 排的；改過的由 `litDeckWrite` 記在那一篇「# 三頁整理」下面（`litDeckRead` 讀、`litDeckSame` 比），「照筆記重排」回到筆記的字，「記下來」只記不存檔。
  字數超過一頁的上限就不記（照樣可以存檔，畫面會說）。「其他幾遍寫的」那裡不列這個小標。圖不記在裡面：永遠是「圖」那一格前兩張有截圖的。
- **網頁檔**：`share.js` `deck()`（`core.deckLine` 先把每一行分成小標／一句／我的話／一般的字、拆出頁碼）；手機照螢幕寬度排；檔名「標題-3pages.html」。手機、電腦、電腦版都有。
- **手機看的 PDF**：`app.js` `deckPrint` 走列印（`#print.phone`，`style.css` 的 `@page phone`：80 × 142 mm、邊 6 mm、字 12 pt、一格從新的一頁開始）；網頁檔自己列印也是同一個尺寸。觸控的裝置不給這顆（手機沒有好用的列印）。
- **PowerPoint**：照舊只有電腦版，送的是改過的那一份；`store.js`、`server.py`、`slides.py` 沒有動，沒有新的位址。
- **測試**：`tests/paper.test.js` 多 2 個（讀寫不掉字、`#` 開頭的行、網頁檔沒有程式和外面的網址）；`tests/e2e.js` `litFlow`（手機、電腦：改、記下來、再打開、重排、存網頁檔）和 `pcFlow`（三種都真的存、PowerPoint 裡是改過的字、列印的是手機比例）。
- **改的檔**：`docs/core.js`、`app.js`、`share.js`、`style.css`、`tests/paper.test.js`、`tests/e2e.js`、`release.json`、`docs/version.js`、`docs/sw.js`、`README.md`、`CLAUDE.md`、`docs/隱私.md`、`docs/worklog.md`。
- **隱私**：沒有新的連線、沒有新的位址（`tests/fixtures/exits.json` 沒有動）。
- **還沒做完的**：PDF 不能直接下載，要在列印的視窗選「另存為 PDF」（不裝套件做不出內嵌中文字型的 PDF）；換順序是把行剪下貼上，沒有拖曳；存出去的網頁檔不能在檔案裡直接改；手機上沒有 PDF 這顆；真的 iPhone、真的 Edge 列印視窗沒有實測（只有雲端的 WebKit 和這裡的 Chromium）。
- **沒有做的（因為涉及隱私、使用者還沒有同意）**：句子交給 AI 變成白話中文；DOI 連結；「記住我改過的判斷」。

## v0.30.0（2026-12-25）— Science 版面補完、分圖的說明、補充資料附在主文底下、三頁簡報｜狀態：已推 pending

使用者 12-25 22:14「把還沒做 或沒做的補完」：v0.29.0 回報裡沒做完的四項全部做了。接在 pending 的 v0.29.0 後面。
- **Science 版面**（`docs/paper.js`）：
  - `pageLines`：三欄時 `hitX` 要基線、字級都一樣才接（標題、摘要只佔兩欄寬，旁邊那一欄是內文）；跨欄的一行只併它佔到的欄（`pend[k0]`），兩欄的版面結果和以前一樣；`layout` 的 `usual3`：圖佔大半、自己看不出三欄的頁照別頁分。
  - 三欄頁面的圖說先整段拿出來（`caps`），排在那一頁最後；拉得很開的一塊字只留開頭；`joinRow` 的 `spread`：每個字母各放一次的排法補空格（`show` 記 `wide`）。
  - `card`：第一頁排在標題前面的短小標（期刊的欄目）不算架構；一段話被圖說切開，中間跳過的小字從 8 段放寬到 80 段（圖上的刻度一頁有幾十個）。
  - 拿使用者給的那一篇對：標題完整、作者 6 位、四張圖都在、81 句裡還有 1 句有字黏在一起。另外四篇（兩欄、補充資料）欄位都沒變，句子只多不少（被圖切開的接回來了）。
- **分圖的說明**：`paper.js` `capSplit`（取代 `capTitle`）→ 每張圖的 `parts`；`core.js` `litCard` 寫成「圖說：」「分圖 a：」縮排的行，`litFigs`／`litFigsWrite` 讀寫 `parts`；`app.js` `figParts`（編輯、重點整理都有，預設收著）；`share.js` 存成網頁檔也放。
- **補充資料**：`core.js` `litSuppTitle`／`litIsSupp`／`litMain`／`litAddSupp`／`litSuppFigs`／`litSuppMerge`，`litLine` 多 `supp`（「〔補充 p.N〕」），`litSource` 回傳 `src`；
  `app.js` `litTake`（是補充資料而且主文在 → 附在主文）、`litSuppPut`／`litSuppDone`／`litSuppMove`（獨立的那一篇「併到主文底下」，可復原）、`litSrc`（每個 PDF 都讀）、`litKeepParas`、`srcChip` 的「補充 p.N」。
- **檔案上限**：文獻的那一頁 30 個（`core.maxFiles`、`store.max_files`），其他 12 個；`FORMAT` 7 → 8，`tests/fixtures/parity.json` 加三個例子。
  **要注意**：還沒更新的裝置改到有 12 個以上檔的文獻，會只留前 12 個的紀錄（檔案本身在電腦上不會刪，「沒有人用的檔」那裡看得到）。更新說明請使用者兩邊都更新。
- **三頁簡報**（只有電腦版）：`core.litSlides`（把筆記的字排成三頁，不另外產生句子）→ `store.js` `pptxLit` → `server.py` `/api/pptx-lit`（只認文獻的那一頁、圖只能是那一篇自己附的 JPEG／PNG、「只記位置」的不放）→ `slides.py` `build_pages`（放不下要說還有幾行）；`app.js` `openLitDeck`（先給人看每一頁放什麼、可以套範本）。
- **測試**：`tests/pdfmake.js` 多 `science()`、`supp()`，`pdf()` 認 `spread`、`track`；`tests/paper.test.js` 多 6 個；`tests/test_background.py` 多 `LitDeckTest` 和 `/api/pptx-lit`；`tests/e2e.js` 的 `litFlow`（三欄、分圖、補充資料三種走法）和 `pcFlow`（三頁簡報真的存檔）。
- **改的檔**：`docs/paper.js`、`core.js`、`app.js`、`share.js`、`store.js`、`style.css`、`daybook/slides.py`、`server.py`、`store.py`、`tests/` 上面那些、`tests/test_demo.py`、`tests/test_store.py`（格式的號碼）、`release.json`、`docs/version.js`、`docs/sw.js`、`README.md`、`CLAUDE.md`、`docs/隱私.md`、`docs/worklog.md`。
- **隱私**：沒有新的連線（`/api/pptx-lit` 是自己的視窗打給這台電腦上自己的 Daybook，和日誌做簡報同一條路）。使用者的論文只放暫存跑，沒有進 repo；例子都是照版面另外編的。
- **沒有做的（因為涉及隱私、使用者還沒有同意，照舊不動）**：把句子交給 AI 變成白話中文；DOI 做成可以點的連結；「記住我改過的判斷」。
- **還沒做完的**：Science 那一篇還有 1 句字黏在一起（跨行的地方）；三欄的版面只對過一篇真的論文；補充資料和主文「標題不一樣、也沒有 DOI」時找不到主文，要自己按「併到主文底下」也找不到（要先在「改資料」把標題改成一樣）；三頁簡報每頁放哪幾句是照固定的順序拿前幾句，不能自己挑。

## v0.29.0（2026-12-25）— 一頁三欄讀得了、圖說拿完整的標題｜狀態：已推 pending

使用者 12-25 21:48 把 v0.28.0 的建議 1～4 貼回來。**這版只做了第 1、4 項**；第 2 項（三頁簡報）、第 3 項（補充資料附在主文底下）沒有做，各要一整版。接在 pending 的 v0.28.0 後面。
- **三欄**（`docs/paper.js` `pageLines`）：欄間從一條變成一條或兩條（`gxs`）。中間找不到欄間、或找到的偏一邊（其實是三欄的其中一條）時，在 27～42%、58～73% 各找一條；欄叫 L／M／R，跨過任何一條欄間的算整頁寬；
  同一行隔著欄間幾乎連著的往右一欄一欄接成整頁寬。回傳多一個 `n`（幾條欄間），`layout` 的 `twoCol` 也算三欄的頁。兩欄的四種版面（`sample` 兩種、`letter`、`nature`）句子一句不差。
- **圖說**：`capTitle`（有分圖 a, b… 的拿分圖以前整段當標題）；圖說第一行是粗體或字級不一樣時不再被切成兩段（`capOn`）；圖說前面黏著圖上的標籤（「AB70 Fig. 2.」）先拿掉（`PRE`，只在 `card` 裡，`lay.lines` 不動）；標題被切成兩段時前後一樣大的接回來。
- **拿真的 Science 那一篇對的結果**：句子、作者、期刊、年份、摘要對；**標題只有後半、四張圖只認到兩張**（更新說明有寫）。
- **改的檔**：`docs/paper.js`、`tests/pdfmake.js`（`three()`、`paper()` 可以排三欄）、`tests/paper.test.js`（1 個新測試）、`release.json`、`docs/version.js`、`docs/sw.js`、`CLAUDE.md`、`docs/worklog.md`。
- **隱私**：沒有新的連線。論文只放暫存，沒有進 repo。
- **還沒做的**：三頁簡報；補充資料附在主文底下；Science 的標題和圖說；分圖的說明（a, b, c）收在圖說下面。

## v0.28.0（2026-12-25）— 拿四篇不同期刊的論文對版面：Nature 式的讀得準、期刊從頁首讀、補充資料的標題、作者太多只寫前三位｜狀態：已推 pending

使用者 12-25 21:24 傳了四篇公開論文（Nature Materials、Nature Physics、Science、Adv. Mater. 的補充資料），把 v0.27.0 的建議 1～4 貼回來。四篇只放在暫存裡跑，沒有進 repo；測試用照版面另外編的 `tests/pdfmake.js` `nature()`。接在 pending 的 v0.27.0 後面。
- **v0.27.0 跑四篇看到的（`docs/paper.js`）**：
  - Nature 兩篇：摘要是空的（期刊的大字被當成第一個小標，摘要的字比內文大被當成別種）→ 沒有標籤時字比內文大、在講「we／here」的那一段優先；作者少第一位和最後兩位（ORCID 小圖示、分成三段、夾著旁邊那欄的日期）→ 符號和日期清掉、標題後面幾段像人名的都接起來（人名要有小寫、不能有全大寫的詞）；
    小標混進「nature materials」「Accepted: …」、圖上的「ECT CAR」→ 濾掉；「Fig. 14 shows…」「Figs. 1–6 and…」被當成圖說（`INTEXT2`）；Extended Data Fig. 2 蓋掉 Fig. 2 → 編號加 E；「Check for updates」和日期夾在摘要裡 → 清掉。
  - 期刊：`layout` 留下頁首頁尾的字（`edges`），`card.journal` 認「期刊 | Volume 23 | May 2024 | 612–618」「某某 et al., 期刊 368, 534–537 (2020)」「期刊 104, 075405 (2021)」；年份優先用這一行的，再來是 Published、©、arXiv、Accepted／Received。
  - 補充資料：標題是「Supporting Information」時改用後面論文的名字；「Supplementary Figure 1」和「Figure S1」算同一張。
  - **Science（一頁三欄）沒有修**：只讀得出期刊、年份、摘要，句子左右混、標題和作者是空的。要把 `pageLines` 改成認好幾個欄間，這版沒有做。
- `app.js`：加入時帶期刊；`whoShort`（超過四位只寫前三位加「等 N 位」）。
- **這次沒有做**：一篇文獻變三頁簡報（第 4 項）。
- **改的檔**：`docs/paper.js`、`docs/app.js`、`tests/pdfmake.js`、`tests/paper.test.js`（1 個新測試）、`release.json`、`docs/version.js`、`docs/sw.js`、`CLAUDE.md`、`docs/worklog.md`。
- **隱私**：沒有新的連線。

## v0.27.0（2026-12-25）— 作者和年份從 PDF 讀、重點整理存成網頁檔、一次放好幾張截圖｜狀態：已推 pending

使用者 12-25 20:58 把 v0.26.0 的建議 1～4 貼回來（第 5 項「交給 AI 變成白話中文」沒有貼回來：會涉及隱私，沒有做）。v0.22.0～v0.25.0 使用者已經收了（main 是 v0.25.0）；這版接在 pending 的 v0.26.0 後面。
- **作者、年份**（`paper.js` `card.authors`、`year`）：標題後面那幾段裡像一串人名的（數字、∗ † 拿掉，六成以上要像人名、不能有大學／研究所這類字）；年份從 arXiv 編號前兩碼或第一頁「published／received…」那一行。
  `litTake` 只在新加的那一篇填；自動整理的那句話和架構卡上會說是照字面讀的。
- **重點整理存成網頁檔**（`share.js` `paper()`、`app.js` `saveRead`）：白話的小標、每句的頁碼、名詞、圖（有放截圖的，base64 的 JPEG）、圖下面的內文和自己的一句話、和別篇的關係。CSP 和原本的網頁檔一樣（沒有程式、沒有外面的網址）。
- **一次放好幾張截圖**（`figAddMany`、`figPut`）：照選的順序放進還沒有截圖的格子；`figSwap`「和下一張互換」。
- **第 3 項（多拿幾種期刊的版面來對）這版沒有做**：要使用者再給幾篇不同期刊的論文才能對版面。
- **改的檔**：`docs/paper.js`、`docs/share.js`、`docs/app.js`、`tests/paper.test.js`（1 個新測試）、`tests/e2e.js`（多 5 項）、`release.json`、`docs/version.js`、`docs/sw.js`、`README.md`、`CLAUDE.md`（第 43 條）、`docs/隱私.md`。
- **隱私**：沒有新的連線。網頁檔是使用者按了才存的。
- **沒驗證的**：作者只對過一篇真的論文和編的版面（作者很多、分兩行、有中文名字的還沒試）；真的 iPhone 存網頁檔是跳分享。

## v0.26.0（2026-12-25）— 文獻「重點整理」（白話小標、圖文、每句有出處、看原文）、名詞和背景；快報版面的 PDF 讀得準｜狀態：已推 pending

使用者 12-25 20:23 給了一篇公開的 arXiv 論文當範本要我試著整理；20:26「這六項都要，並且我希望圖文並茂，哪個地方指出（標記出原文或是引用自何處），附圖說明多少不是問題，主要要整理出重點、方便閱讀」；20:28「要儘量把使用者當作非該領域的讀者」。
那篇論文只放在暫存裡跑、沒有進 repo；測試用的是照它的「版面」另外編的 `tests/pdfmake.js` `letter()`。接在 pending 的 v0.25.0 後面。
- **拿真的論文跑 v0.25.0 看到的六個問題（都修了，`docs/paper.js`）**：
  1. 沒有寫 Abstract 時摘要抓成作者單位 → 候選排除像單位的段落（大學、研究所、郵遞區號），先拿有「we／this work」的整頁寬段落。
  2. 第一頁上半整頁寬、下半兩欄，整頁看不出欄間 → 左右欄一行一行交錯。`pageLines` 多看「兩邊都有字、中間空著」的列（`both`），夠多就照別頁的欄間分。註腳（∗ † 開頭、單獨的信箱）和「(Dated: …)」不接進句子（`layout`）。
  3. 圖上的字（座標軸、標籤）被當成小標 → 小標至少兩個三個字母以上的詞、字母要占六成。
  4. 內文折行後在行首的「Fig. 1(e). The…」被當成圖說 → `INTEXT`／`isCap`；同一個編號只留字多的那個。
  5. DOI 抓到文末放資料的（Zenodo）→ 只認第一頁的，放資料的地方的編號不算。
  6. 挑句子：帶路的句子（`guide`：「In Fig. 1(c) we show…」「is shown in」）不當結果、不當數字；觀察到的（`seen`）、真的限制（`hard`）、真的在講怎麼做的方法加分。`litCard` 的「自動」改成拿分數高的。
  另外：參考文獻的開頭改從前兩成以後找（後面接很長的補充資料時不在後半）；主文沒有小標、只有補充資料有時，架構 = 主文每段第一句＋補充資料的小標。
- **新的**：`paper.js` 多回傳 `terms`（「全名 (縮寫)」而且字母對得上）、`bg`（背景的句子）、每張圖的 `said`（內文講到它的句子）、`paras`（每一段的字和頁碼，在結果上、不在架構卡裡）。
  `core.js`：`LIT` 多 `bg`（背景）、`terms`（名詞）兩格（第一遍；舊版看到的是不認得的小標，會原樣留著）；`LIT_FACETS` 多「背景」；`litFill` 的 `terms`；`litFigs` 多 `said`（「  文：…」）；`litLine`、`litSource`。
  `app.js`：`viewPaperRead`（重點整理）、`srcChip`、`openLitSource`（看原文）、`litSrc`；架構卡多「名詞」那一勾；編輯時圖那一格也看得到內文怎麼說。`words.js`：`lit.plain`（白話的小標，三套）、兩格的名字。
- **改的檔**：`docs/paper.js`、`docs/core.js`、`docs/app.js`、`docs/words.js`、`docs/style.css`、`tests/pdfmake.js`（`letter()`、`paper()` 多幾種版面）、`tests/paper.test.js`（2 個新測試）、`tests/e2e.js`（多 14 項、4 張新截圖）、
  `release.json`、`docs/version.js`、`docs/sw.js`、`README.md`、`CLAUDE.md`（第 43 條）、`docs/隱私.md`。Python 沒有改。
- **做不到、有老實說的**：圖不能從 PDF 自動抓出來（那篇的圖是 96 塊小點陣圖加向量線拼的）；不用 AI 就不能把句子翻成中文、改寫成白話，只能把結構、名詞、出處排好。
- **隱私**：沒有新的連線。讀出來的段落只放記憶體。
- **舊版檢查新版**（和 main 比）：要問的沒有；只提 `docs/index.html`、`tests/e2e.js`。
- **沒驗證的**：只拿了一篇真的論文（PRL 式的 arXiv 版）對過；別家期刊的正式版面、真的 iPhone 還沒有。作者、期刊還不會從 PDF 讀出來。
- **還沒做的**：從 PDF 讀出作者；一篇變三頁簡報；重點整理存成網頁檔／PDF；經歷存成 Word。

## v0.25.0（2026-12-25）— 新的「經歷」（整理成履歷）；文獻：圖一張一格、關聯、引用、BibTeX、拿掉自動的句子｜狀態：已推 pending

使用者 12-25 18:59 把 v0.24.0 的建議 1～5 貼回來；19:04 另外要「一段時間做了什麼事情，以後方便整理成履歷…你思考一下履歷會怎麼排版，就怎麼做」（他舉的例子沒有寫進 repo，示範和測試用另外編的）。接在 pending 的 v0.24.0 後面。
- **經歷**（`#/cv`，入口在記事本最上面一列、找東西的清單、＋）：一項 = 一頁 `cv…` 的記事（`makeCv`、`cvRead`／`cvWrite`；不是新的資料格式，`store.py` `_WEEK` 多認 `cv…`）。
  `cvSpan` 認期間（「113-2」「113上學期」「113/8～12」「113/8～114/1」「2035/8-2035/12」「2035.08～至今」「113」；三位數以下的年當民國；學期：上 = 8 月到隔年 1 月、下 = 隔年 2 到 7 月），只拿來排順序；
  `cvParse` 把「期間 做了什麼」那一行拆開；`cvArrange`（履歷：一類一段，順序在 `words.js` `cv.cats`；或照時間）；`cvText`（Markdown）。畫面 `viewCv`、`openCvEdit`。
- **文獻**：`litDropAuto`（那一頁「拿掉標『自動』的 N 句」，先問一次、可以復原）；`litFigs`／`litFigsWrite`＋`figCells`（圖一張一格：圖說、我的一句話、截圖；截圖先縮成 JPEG 再當附檔存，可以貼上；「改成一整格字」可以回到原本的編輯）；
  `litQuotes`＋`openLitQuotes`（複製成引用）；`litBib`＋`giveBib`（清單最下面、統整裡）；`litLinks`／`litLinkSet`／`litBack`＋`openLitLink`（支持／矛盾／延伸，只寫在標的那一篇）；類別小視窗多「改名、合併」。
- **改的檔**：`docs/core.js`、`docs/app.js`、`docs/words.js`、`docs/style.css`、`docs/demo.js`、`daybook/store.py`、`tests/paper.test.js`（4 個新測試）、`tests/e2e.js`（多 37 項、4 張新截圖）、
  `release.json`、`docs/version.js`、`docs/sw.js`、`README.md`、`CLAUDE.md`（第 43 條、新的第 44 條）、`docs/隱私.md`。
- **隱私**：沒有新的連線、沒有多給任何地方資料。經歷和記事放在同一個地方；Yeep Hub 卡片、AI 連線照舊拿不到。
- **舊版檢查新版**（和 main 比）：要問的沒有；只提 `docs/index.html`、`tests/e2e.js`。
- **沒驗證的**：真的 iPhone（貼上截圖、存檔是跳分享）；兩台裝置同時改同一項經歷。BibTeX 的作者、期刊照字面讀，沒有拿真的參考文獻管理軟體匯入試過。
- **還沒做的**：一篇文獻變三頁簡報；經歷存成 Word／PDF 的履歷版面（現在是文字）；經歷和日誌、文獻互相連（例如那一學期的日誌）。

## v0.24.0（2026-12-25）— 類別改名合併、統整選欄位和表格、PDF 再整理、自動整理復原、記事本匯入 PDF、清單少一排｜狀態：已推 pending

使用者 12-25 18:29 把 v0.23.0 的建議 1～6 貼回來（第 7 項 DOI 連結沒有貼回來：會涉及隱私，沒有做）。接在 pending 的 v0.23.0 後面（v0.22.0、v0.23.0 都還沒收）。
- **類別改名、合併**：`core.js` `litRecat(items, from, to, ctx)` → `[{ before, after }]`（to 是已經有的 = 併過去、空的 = 拿掉）。畫面：照類別整理時清單最下面「改類別的名字、合併」（`openLitCats` → `openLitRecat`）。
  改完那句話上有「復原」（`litUndo`：只改回之後沒有再動過的那幾篇）。
- **清單少一排**：「全部／還沒讀／掃過…」那一排拿掉（`state.lst` 不再用），要看就用「整理 → 讀到哪」，每一組可以收起來。
- **統整**：可以選要排哪幾格（偏好 `litcols`，預設 `C.LIT_COLS`）；「複製成表格」（`litTable` → `litMd`）、「存成表格（CSV）」（`litCsv`，有 BOM；`=`、`+`、`@`、`-`（後面不是空白）開頭的前面加 `'`）。
- **已經放進來的 PDF 再整理**：那一頁「用這個 PDF 再整理」（`litAgain`：電腦版 `S.pc.fileGet`、手機 `F.get`，手機沒有就向電腦拿）→ 架構卡。
- **自動整理可以復原**：`litAutoFill` 多回傳 `pairs`；那句話上的按鈕從「看架構卡」換成「復原」（想自己勾：用上一條的按鈕）。一次選好幾個的是「復原自動整理」（論文還在，只拿掉放進去的字）。
- **記事本匯入 PDF**：`paper.js` 多回傳 `text`（`plain`：折行接回一行、新的一項另起一行、段落空一行；只接行、不刪字）；字很少被當成「掃描」的也回傳那幾行字。`openImport` 收 `.pdf`，讀完交給原本的 `openTidy`。
- **改的檔**：`docs/core.js`、`docs/paper.js`、`docs/app.js`、`docs/style.css`、`tests/pdfmake.js`（`sop()`：一頁編的步驟）、`tests/paper.test.js`（3 個新測試）、`tests/e2e.js`（文獻多 17 項、匯入多 3 項）、
  `release.json`、`docs/version.js`、`docs/sw.js`、`README.md`、`CLAUDE.md`（第 43 條）、`docs/隱私.md`。Python 沒有改。
- **隱私**：沒有新的連線。CSV 是使用者按了才存的檔。測試的 PDF、類別全部是編的。
- **舊版檢查新版**（和 main 比）：要問的沒有；只提 `docs/index.html`、`tests/e2e.js`。
- **沒驗證的**：真的 iPhone（存 CSV 是跳分享；用這個 PDF 再整理要向電腦拿檔）；真的說明書 PDF（多欄、表格多的版面）。雲端只在電腦寬度測「存成 CSV」。
- **還沒做的**：每張圖一格、兩篇之間標「支持／矛盾／延伸」、存成 BibTeX、一篇變三頁簡報、每句「複製成引用」。

## v0.23.0（2026-12-25）— 文獻的類別、整理方式、分類統整；PDF 自動整理或自己整理、一次選好幾個｜狀態：已推 pending

使用者 12-25 17:54「我會想匯入 pdf 讓軟體自動整理或是我可以手動整理」、17:56「並且根據不同的文獻類別進行分類統整，還有依照上傳時間、類別等不同整理方式」。接在 pending 的 v0.22.0 後面（v0.22.0 還沒收）。
- **類別**：最上面多一行「類別：甲、乙」（`core.js` `LIT_META` 最後一項、`litCats`；一篇最多 6 個）。**不是新的資料格式，`FORMAT` 沒有加**。
  v0.22.0 不認得這一行：它改過的那一頁會把「類別：…」隔一個空行放到下面，`litRead` 會接回來（只接「類別」這一行，別的字不動；`tests/paper.test.js` 有這個例子）。
  那一頁最上面一排：已經放的類別、建議（虛線、寫「猜」，按了才放）、「＋ 類別／改」（`openLitCat`：打新的或點用過的）。
  建議兩種：`litSuggest`（這一篇的字裡出現用過的類別；英文數字要是完整的一個詞）、`litKind`（照字面猜回顧／實驗／理論・計算，兩邊都像就不猜；名字在 `words.js` 的 `lit.types`，生活、工作那兩套只有「整理・回顧」）。
- **整理方式**（`C.LIT_BY`、`litArrange`）：最近改過、加入時間（照 `c`，一個月一組）、類別（兩個類別的兩邊都出現、沒分類的最後）、年份、讀到哪、標題。再按一次同一個倒過來。
  分組的標題點整列收起／展開（`state.fold`）；整理方式記在偏好 `litby`。只改看到的順序，不改資料。搜尋也找得到類別（那一行本來就在內容裡）。
- **統整**（每一組右邊的按鈕，`openLitDigest`、`litDigest`）：把那一組每一篇寫的一句話結論、方法、關鍵數字、存疑、和自己的關係排在一起，可以複製成文字。**照抄人寫的字，不另外產生句子**（不用 AI）。
- **PDF 自動整理／自己整理**（加入的小視窗裡選，偏好 `litauto`，預設自動）：
  自動（`litAutoFill`）：架構、圖說、每一種照字面挑的前幾句（`LIT_FACETS` 第四個數字：目標 1、結論 2、存疑 2、方法 2、結果 2、數字 3）直接放進筆記，每句「〔p.N・自動〕」；原本寫的不蓋、已經有的不重複；
  標題裡有用過的類別就放進那個類別。放完那句話上有「看架構卡」，還是可以自己勾。自己整理：和 v0.22.0 一樣跳架構卡，多一顆「幫我勾」。
  一次選好幾個 PDF（`litFromPdfs`，最多 30 個）：一個一個讀、不跳架構卡，最後說加了幾篇、幾篇本來就有、哪幾個讀不了字。
  架構卡挑句子、填進筆記的邏輯從 `app.js` 搬到 `core.js`（`litCard`、`litFill`），node 測得到。在論文那一頁「再選一次 PDF」照舊是跳架構卡。
- **改的檔**：`docs/core.js`、`docs/app.js`、`docs/words.js`、`docs/style.css`、`docs/demo.js`（示範多兩篇編的、放了類別）、`tests/paper.test.js`（5 個新測試）、`tests/e2e.js`（`litFlow` 多 52 項、8 張新截圖）、
  `release.json`、`docs/version.js`、`docs/sw.js`（`tools/gen_news.py` 產生）、`README.md`、`CLAUDE.md`（第 43 條）、`docs/隱私.md`。Python 沒有改。
- **隱私**：沒有新的連線、沒有多給任何地方資料（類別和筆記放在同一頁；Yeep Hub 卡片、AI 連線照舊拿不到）。測試的 PDF、論文、類別全部是編的。
- **舊版檢查新版**（和 main 比）：要問的沒有；只提 `docs/index.html`、`tests/e2e.js`（v0.22.0 帶來的，這版沒有動 `index.html`）。
- **測試**：Python 279（7 個略過）、node 72、畫面 635 項（Chromium，手機 390＋電腦 1280＋電腦版）、`tools/net_audit.js`、雲端五種。
- **沒驗證的**：真的 iPhone（一次選好幾個 PDF 的選檔畫面、三十個檔的速度）；真的期刊排版（v0.22.0 就沒驗證，這版照舊）。自動整理的準確度和 v0.22.0 的挑句子一樣：目標、結論、數字比較準，方法、結果約一半。
- **還沒做的**（使用者 12:40 貼回來的清單裡）：每張圖一格、欄位可以自己訂的比較表、兩篇之間標「支持／矛盾／延伸」、存成 Markdown／BibTeX、一篇變三頁簡報、每句「複製成引用」；已附的 PDF 直接重新挑重點。
  DOI 做成可以點的連結（會涉及隱私：要多允許一個外面的網址）：使用者還沒回，沒有做。

## v0.22.0（2026-12-25）— 文獻（一篇一頁、三遍閱讀、不用 AI 讀 PDF 的架構卡）、待辦和日誌合成一格｜狀態：已推 pending

使用者 12-25：要文獻筆記；「先不要通過 AI 試看看能不能做到」；16:21「日誌跟待辦放一起、文獻單獨一個介面，因為它會是主要功能，直接開始製作」。
- **試驗（做之前）**：不用套件、不連網的 PDF 讀字，拿 23 篇公開論文（資訊、生醫、地科；測完已刪，沒有進 repo）和 2 篇自己排的物理版面比：全部讀得出來，
  和 pdftotext 比字 97%、順序 90%，一篇約 0.1 秒；標準章節名約八成、對得上編號的圖說全中、摘要 19/23。句子挑得準不準：目標、結論、數字大多對，方法和結果約一半有用 → 所以做成「挑句子給人勾」，不叫摘要。
  **沒驗證的**：真的物理期刊排版（PRL、Nature 正式版）拿不到檔；手機上的速度；真的 iPhone。
- **資料**：一篇 = 一頁固定編號的記事（`core.js` `litId`：`lit` + DOI／arXiv／標題算出來的 16 碼；和樣品結案同一個做法，**不是新的資料格式，`FORMAT` 沒有加**）。
  內容是一般的字：最上面「作者：…」幾行，下面每一格一個小標（`C.LIT`、`litRead`、`litWrite`；不認得的小標、最上面多的字原樣留著）。`pages()` 不列它，`lits()` 列。
  `store.py` `_WEEK` 多認 `lit…`：兩台各自加同一篇會留成「同時改的另一版」，不會蓋掉。貼上的引用 `citeParse`（BibTeX、RIS、一段字）。
- **讀 PDF**：`docs/paper.js`（新檔，約 800 行）：掃物件 → 字型（ToUnicode、Differences、Type 1 自帶編碼）→ 每段字的位置 → 分欄、排順序 → 標題、摘要、小標、圖說、句子 → 照字面分成目標／方法／結果／結論／存疑／帶單位的數字。
  瀏覽器用 `DecompressionStream("deflate")` 先把要用的串流解開（圖片、字型檔不解）。上鎖的、掃描的讀不了，會說原因，檔案照樣附上去。
- **畫面**（`app.js`「文獻」那一段）：`viewLit` 清單（找、照狀態篩）、`viewPaper` 一篇（三遍切換、只出現那一遍的格子、打字自己存、其他幾遍寫的在下面）、`openLitAdd`、`litFromPdf`、`openCard` 架構卡、`openLitMeta`。
  網址 `#/lit`、`#/lit/<id>`（`#/book/<文獻的 id>` 會轉過來，所以樣品頁、找東西點進來都對）。用途的字在 `words.js` 的 `lit`（生活：閱讀；工作：資料）。
- **選單**：`index.html` 拿掉「日誌」那一格、「待辦」改成「待辦・日誌」（連到上次看的那一邊，偏好 `pair`），`pairTabs` 在兩頁最上面切換；多一格「文獻」。`#/todos`、`#/journal` 網址沒變。
- **隱私**：沒有多任何出口。PDF 的字只在這台裝置上讀；文獻的內容和記事一樣不給 Yeep Hub 卡片、不給 AI。DOI 只顯示成字，**沒有做成連到 doi.org 的連結**（那要在 `ALLOWED_URLS` 多一個外面的網址，要先問使用者）。
- 測試：`tests/paper.test.js`（8 組；`core.test.js` 最後 require 它，所以收更新和雲端不用改指令）、`tests/pdfmake.js`（自己排測試用的 PDF）、`tests/e2e.js` `litFlow`（`E2E_ONLY=lit`，手機和電腦）、`tests/test_store.py`。
- **還沒做（使用者貼回、同意過的，下一版）**：每張圖一格、比較表和欄位範本、兩篇之間標「支持／矛盾／延伸」、存成 Markdown 和 BibTeX、一篇變三頁簡報、每句「複製成引用」、架構卡句子換一句。
  「記住我改過的判斷」因為涉及隱私，沒有做（問過一次，使用者還沒回）。改了 DOI 以後編號不會跟著變（編號是加入那時候算的）。

## v0.21.0（2026-12-25）— 匯入 Word、步驟可以拖曳換順序｜狀態：已推 pending（接在還沒收的 v0.20.0 後面）

使用者 11:30 貼回清單 1、2、4 和 3，並要資深工程師角度的評估與介面建議。
1. Word 的 .docx：`tidy.js` `unzip`、`fromDocx`、`readDocx`；沒有加套件。
2. 換順序：`tidy.js` `move`、`span`；`openTidy` 的 `drag` 和鍵盤上下鍵。
3. 記住改過的判斷：**因為涉及隱私，沒有做**（貼回清單不算同意，已經另外問）。
4. 其他軟體接上舊版檢查新版：在各自的 repo，見 yeep-core 的開發紀錄。
- 評估時量到的（編的 3000 筆、CPU 慢 4 倍）：記事本 1000 頁切過去 0.57 秒 → 一次只畫 60 頁；其他頁 0.05～0.2 秒。
- v0.20.0 加了「自動整理」以後，手機的「寫好了」被擠到第二行 → `.strip` 一列、放不下左右滑。
- 測試：`tests/core.test.js`（換順序、解 zip）、`tests/e2e.js` `tidyFlow`；Word 檔是測試自己組的，沒有拿真的檔試過。

## v0.20.0（2026-12-25）— 從別的記事本貼上、匯入，自動認出步驟；修 iPhone 長頁面下面一大片空白｜狀態：已推 pending（接在還沒收的 v0.19.0 後面）

使用者 01:15：「從其他記事本那邊匯入 receipt 等等，增加一個可以自動辨識的功能，不用一個一個標步驟，還是可以手動調整」（當成 recipe：製程步驟、SOP）；01:17 傳 iPhone 錄影。
- `docs/tidy.js`：`read`（一行一行認）、`write`（變成一般的字）、`change`／`mates`（手動改、同一段一起改）、`fromHtml`、`fromFile`（txt、md、csv、tsv、html、enex）。
- `docs/app.js`：`openTidy`（看一下、改）、`openImport`（記事本右上「匯入」）、頁面裡貼上三行以上就自動認（toast「調整」）、「自動整理」按鈕；一頁放不下就 `parts` 分頁。
- 錄影：長的一頁捲到下面整個畫面空白、選單也不見。原因是鍵盤開著時頁面底下加了鍵盤的高度，iPhone 自己又加一次。拿掉重複的那一份，另外加 `T.noVoid`、選單在捲動和放手時再看一次鍵盤收了沒。
  **真的 iPhone 上還沒試過**，要請使用者再錄一次。`grow` 量高度時整頁變短、位置會跳，也順便補回來。
- 順便修：新的一頁還沒存就切到別頁，`flushEditor` 會把網址改回那一頁。
- 本機整套畫面測試有一次「關掉視窗，程式就結束」沒過：最後一次「還開著」和「要關了」同時送出、順序反過來，程式要等十分鐘才結束。`/api/alive` 對剛說要關的視窗不算數（`State.gone`）。
- 雲端的隱私檢查抓到一次：瀏覽器自己查了一次網址（DNS 不經過代理，不是每次都有；打的字沒有出現在裡面）。加 `--host-resolver-rules`，什麼名字都查不到；`net_audit.js` 沒過時會列出查了哪個網址。
- 沒做：照片裡的字（要文字辨識，會變很重）、Word 的 .docx（可以從 Word 複製貼上，格式會保留）、PDF。
- 測試：`tests/core.test.js`、`tests/e2e.js` 的 `tidyFlow`（`E2E_ONLY=tidy`）。內容全部是編的，錄影裡的內容沒有寫進 repo。

## v0.19.0（2026-12-25）— 收更新時由現在這一版檢查新版；防火牆鎖｜狀態：已推 pending

使用者 00:43 問「更新本身是 AI 寫的，怎麼防它偷偷往外傳」；00:48 選了「防火牆＋舊版檢查新版」，要問的時候直接跳視窗；00:50 要所有軟體和以後的新軟體都有，寫進 repo（共用程式在 yeep-core 1.15.0）。
- 舊版檢查新版：`tools/receive.py` `approve`（雲端測試通過之後、checkout 之前）→ `yeep_core/updategate.py`；要保護的列在 `tools/gate.json`。
  用 v0.2.0～v0.18.1 重跑過：21 版會問 7 次，都是真的多了連線或叫別的程式。**這一版自己是 v0.18.1 收的，還沒有這個檢查；下一版開始才有。**
- 防火牆鎖：`daybook/lock.py`、`tools/lock.py`、`設定防火牆.bat`、`Daybook.pyw` 換手；專用的 Python 放在資料位置（原本想放程式資料夾，搬動資料夾規則會失效）。
- 測試：`tests/test_lock.py`、`tests/test_receive.py`、`tests/e2e.js`；真的加規則和真的跳視窗在雲端 Windows（`tools/lock_check.py`）。資料都是編的。
- 擋不住的寫在 `docs/隱私.md`（叫別的程式代傳、DNS、系統管理員、會按螢幕的 AI）。
- 沒做：防火牆沒有替使用者設定（動到電腦的安全設定，要他自己按）。

## v0.18.1（2026-12-25）— 隱私再檢查一次：關掉瀏覽器的雲端拼字、寫作建議｜狀態：已推 pending（接在還沒收的 v0.18.0 後面）

使用者 23:44：「還沒使用是單純不知道我的隱私會不會外流，反覆檢查告訴我到底會不會安全」、23:46：「要怎麼做才能預防其他使用者或 AI 觀看我的資料」。
- 檢查了：畫面和 Python 所有會連線的地方、CSP、repo 全部歷史（沒有個人資料、金鑰、資料檔）、Yeep Hub 的 AI 連線（只有版本，沒有待辦數字）。全部用編的資料，沒有碰使用者的。
- **找到一個漏的**：瀏覽器自己的雲端拼字（Edge 的 Microsoft Editor、Chrome 的加強型拼字）和寫作建議會把打的字送出去，CSP 擋不到（不是頁面的請求）。要使用者的瀏覽器有開才會發生；現在整頁關掉。
- **真的 Edge 錄出來**：沒有帶到打的字，但它自己會連微軟（Bing 購物設定、自動填入、時間、實驗設定）。改成整個視窗連不出去（`window.py` 的 `--proxy-server`），網址改用平常的瀏覽器開（`/api/open-link`）。`spellcheck` 新的 Chromium 不會從 `<html>` 繼承，改成每一格設。
- 新的 `tools/net_audit.js`：真的開一次，錄下整個瀏覽器程式（net log，Everything）和 Python 的連線，用編的暗號找有沒有跑出去。雲端 Windows（Edge）、Linux（Chrome）每一版都跑，沒過不能發佈。
- 設定「誰看得到我的資料」（`whoSees`）、資料夾位置的提醒（`paths.place`）。
- 使用者 23:51：只靠規則和各個對話的確認，沒辦法完全相信。所以新寫 `docs/隱私.md`（擋得住的／擋不住的／照效果排的做法），`CLAUDE.md` 加「規則和詢問不算保障」。
- 23:53「隱私會是討論的重點，怎麼做可以滾動式調整」：加了資料出口清單（`tests/test_exits.py`、`tests/fixtures/exits.json`）和每週重查（`privacy-weekly.yml`）。
- 做不到的（要老實說）：電腦上的內容沒有加密，用同一個 Windows 帳號的人和程式讀得到；Edge 本身的診斷資料由 Windows 的設定決定。
- 還沒做：Daybook 自己的加密（要的話先和使用者討論；忘記密碼救不回來）。

## v0.18.0（2026-12-24）— 果凍選單、果凍按鈕、按鈕質感｜狀態：已推 pending

使用者 23:30 傳了 iPhone 錄影：「新增果凍按鈕等功能 像 Tallomi 那樣」。錄影裡按住下面的選單想滑，iPhone 卻把圖示當連結拖出來、跳出網頁預覽。
- 選單：`docs/touch.js` `T.lens`（參考 Tallomi `app.js` 的 `navLens*`、`navScrub`，改用 touch 事件、固定步長的彈簧；沒有搬「一組四個」「快滑換組」，Daybook 只有五個）。
- 按鈕：`--press`／`--spring`；`data-gloss` 四種（設定 → 外觀 → 按鈕質感，偏好 `gloss`，預設果凍）。順便：頁面裡的 `#…` 連結都不會被拖出來。
- 測試：`e2e.js` `touchFlow` 加一段（自己組觸控事件，WebKit 也跑得到）。
- 還沒做完：手感要在真的 iPhone 上滑過才準（彈簧的數字在 `T.lens` 的 `spring(...)`）。

## v0.17.0（2026-12-24）— 備份檔可以選擇連附檔一起｜狀態：已推 pending（接在還沒收的 v0.16.0 後面）

- **涉及隱私，照規則問過兩次**（22:03、22:04 使用者都明確回「同意」）。同意的範圍：匯出時可以勾「連附檔一起」，預設不勾、先顯示大小、提醒沒有加密；匯入時放回來、不存兩份、不蓋掉改過的；放不進去的列出名字。
  不會做的也講好了：每天自動的備份不放附檔、「只記位置」的不放、手機不會為了備份去電腦下載。
- 備份檔多一格 `files`（代號 → base64），沒勾就沒有這一格；`FORMAT` 沒變，舊版匯入會略過它。一份最多 100 MB（`F.PACK`；用編的 55 MB 匯出、匯入各不到一秒，在這邊的瀏覽器）。
- `docs/files.js` `packable`／`restore`、`store.js` `exportBlob(files)`／`importText`、`app.js` `askBackup`；`GET /api/file`、`X-Daybook-Id`。
- 順便補一個洞：手機從備份檔放回來的檔，如果電腦上同一個代號的內容不一樣，以前會當成「電腦有了」、十天後拿掉；現在要雜湊一樣才算（`X-Daybook-Sum`、`sync/same` 的 `files`）。
- 測試：`test_files.py` 2 個、`core.test.js` 1 組、`e2e.js` 照片那段和電腦版各加一段（`E2E_ONLY=photo`）。
- 還沒做完：沒有在真的 iPhone 上試過很大的備份檔。

## v0.16.0（2026-12-24）— 找得到附檔、出門前一次存進手機｜狀態：已推 pending（接在還沒收的 v0.15.0 後面）

使用者 21:46「好 繼續更新」（回上一版的建議清單）。
- 做了：記事本「檔案」分頁（`core.fileList`、`app.js` `fileRow`）、樣品頁列出附檔（`tagLine` 多 `files`）、手機「全部存進手機」（`takeAll`）、有附檔的記事打開先看。資料格式沒變。
- **因為涉及隱私，沒有做**：備份檔連附檔一起匯出（「繼續」不算同意，要在對話裡問過兩次）。
- 先不做：「只記位置」的檔搬走時自動找（等真的遇到）；在 Daybook 裡直接看 PDF（要放寬 CSP 或加很大的套件）。
- 測試：`core.test.js` 1 組、`e2e.js` 電腦版和手機同步各加一段。

## v0.15.0（2026-12-24）— 附檔案（手機要看才下載、10 天沒打開就拿掉）、參數表排序和篩選｜狀態：已推 pending（接在還沒收的 v0.14.0 後面）

使用者 20:56：「電腦版會再放一些照片跟 PDF 等等的檔案，不管是同步給手機還是電腦版自己使用，思考要怎麼做既不會佔用空間，如僅保留 10 天的下載檔，超過就會自動刪除」。
- **涉及隱私，照規則問過兩次**（21:18 選了項目、21:19 明確回「同意」），同意的範圍：① 附的檔案經過他自己的 Tailscale 到配對過的手機；② 手機下載的檔 10 天沒打開就從手機刪；③ 手機裡現有的日誌照片也一樣，要先確認電腦有同一張。
  **沒有選、所以沒做**：電腦和手機都會自動刪的「暫存」檔；和 Tallomi 的定期交易連動（Tallomi 自己會記帳，連動會記兩次。記帳的放 Tallomi，只提醒的放 Daybook）。
- **資料格式 7**：日誌、記事多 `files`（`[{id, n 檔名, s 大小}]`，`core.js` `cleanFiles`、`store.py` `_files`、`parity.json` 4 個例子）。檔案本身：`daybook/files.py`（電腦）、`docs/files.js`（手機；另一個 IndexedDB，退回舊版不受影響）。
- 接口：`/api/file`、`/api/file-link`、`/api/file-open`、`/api/files`；手機 `/sync/file`、`/sync/files`、`/sync/same`。大檔邊收邊存，不整個放進記憶體；一個最多 200 MB。
- 照片：手機新配對時，最近十天的照片照舊帶原圖下來（沒網路也看得到），更早的只帶縮圖，點開才拿。這版以前就在手機的照片，從第一次用這版開始算十天。
- 參數表：`core.orderRows`、`app.js` `sortable`。
- 順便修：檔案不小心拖進視窗，整個畫面會變成那個檔（現在會攔下來）。
- 測試：`tests/test_files.py`、`core.test.js` 2 組、`e2e.js`（電腦版一段、手機同步一段、參數表一段）。全部用自己編的檔，跑完就刪。
- 還沒做完：沒有在真的 iPhone 上試過（PDF 是跳出分享選單再選用什麼打開，不能在 Daybook 裡直接看：要放寬 CSP，不做）；備份檔裡沒有附檔。

## v0.14.0（2026-12-24）— 每月固定、記事本放步驟／參數表／影片連結｜狀態：已推 pending（接在 v0.13.1 後面）

使用者 20:28～20:33：「增加每個月固定的項目，例如投資或是日常繳費」「還有一些紀錄功能，例如儀器使用的 SOP，或是單純的記事」「以及紀錄參數」「也會紀錄一些影片網址（如 YouTube）」；
「記事的功能只能由我本人查看，其他使用者還有你都要用新的資料檔」「這個肯定要寫入 repo 裡」「要創建一個自己的測試檔，用完就可以刪除」。
- **隱私**：`CLAUDE.md`「隱私」第 2 條。使用者傳來的備忘錄截圖只拿來理解用法，內容沒有放進 repo、示範、測試（示範的「鍍膜機 X-1」「草莓蛋糕」是編的）。
- **資料格式 6**：待辦多 `fix`（`core.js` `cleanFix`、`store.py` `_fix`、`parity.json` 6 個例子）。記事本沒有新欄位。
- 修正：每月重複的 31 號過了二月會一直變成 28 號；晚了兩個月才打勾，中間那個月會被跳過。
- 修正：網址裡的 `#` 會被當成標籤（`noUrls`）。
- 修正：長的記事點中間那一段，游標會跳到最後（使用者的規則「點進去游標在最後」留著，只有記事本好幾段的那一頁例外）。
- 畫面：`viewMonthly`、`openFixed`、`viewRead`、`openRow`、`openCols`、`linkRows`、編輯頁的工具列；`nudge` 多「明天自動扣款」。示範也放了。
- 測試：`core.test.js` 5 組、`e2e.js` 的 `monthlyFlow`（`E2E_ONLY=month`）。
- 還沒做完：沒有在真的 iPhone 上試過從備忘錄貼上、游標的位置；PDF、簡報不放記事本；手機的網頁版不會跳通知（和以前一樣，要電腦版）。

## v0.13.1（2026-12-24，Yeep Hub 對話）— 會涉及使用者隱私的改動先問（只改規則）｜狀態：已推 pending

使用者 20:39 要求寫進每個 Yeep 軟體的 repo：「如果有任何對話需要更改任何東西 要涉及我的隱私的時候在那個對話提醒『這樣做會涉及我的隱私』再三跟我確認 除非我同意 不然就是忽略不做」。
- `CLAUDE.md`、`AGENTS.md` 多「會涉及使用者隱私的改動」。原稿在 Yeep Hub 的 `CLAUDE.md`，要改先改那裡，再用 Yeep Hub 的 `tools/privacy_rule.py <資料夾> --write` 放過來。程式沒有改。
- 使用者 20:48 補一條（同一節最後）：修改、優化時自己建測試檔把功能測過，用完刪掉。

## v0.13.0（2026-12-24）— 沒有研究背景的人也好上手、會想再打開｜狀態：已推 pending（接在還沒收的 v0.12.0 後面）

使用者 13:40：「接著用完全沒有研究背景的角度來操作軟體，看到什麼問題直接優化，並且介面等流暢度、按鈕排版等，除了吸睛外也要能留住使用者」。
做法：空白的手機和電腦從第一次打開走起，每一頁截圖。看到的問題 → 改法：

- 滿畫面「樣品、組會、文獻、#A012 降到 4 K」，會以為不是給自己用的 → `docs/words.js`（新）三種用途，只換字；舊版更新上來的人維持實驗那一套（`greet`）。
- 第一次打開要先選外觀、讀三步，能打字的地方在螢幕外 → `starter` 一次一件事：記什麼 → 第一項待辦（可以點例子）→ 寫一句 → 挑樣子；這時畫面上沒有別的。
- 不知道怎麼排時間 → `core.readTodo`：日期、時間、重複直接打。
- 幾天沒打開，滿滿紅色的逾期就不想用了 → `nudge`：一次改到今天／先不排日期。週初說上週做了什麼；寫了五筆還沒用過 # 才教一次。
- 沒有理由回來看 → `core.lookBack` 以前的今天、每天一個問題（`words.ask`）、全部做完的小紙片（`burst`）。**不做連續天數**：斷一天反而讓人放棄，改說「這個月寫了幾天」。
- 手機選單六個太擠、圖示像 → 五個，設定搬到「今天」右上角；今天是太陽、日誌是筆、主題是標籤。日期選單改成一排按鈕（以前「新增」會掉到第二行）；寫日誌平常一行；提示條不再擠成兩行；「今天」上面矮了，待辦早一點出現。
- 流暢度（CPU 慢 4 倍、2000 筆）：樣品那一頁 454 → 67～83 毫秒：花紋改成一張一張畫（`drawLater`）。其他頁 42～108 毫秒。
- 示範三種（`?demo=life|work|lab`，`?demo` 照舊是實驗）。
- 開發時踩到：`git stash` 夾著會卡住的指令，改動會留在 stash 裡；先確認 `git stash list` 是空的。
- 改的檔案：`docs/words.js`（新）、`app.js`、`core.js`、`demo.js`、`style.css`、`index.html`、`sw.js`、`daybook/slides.py`、`server.py`、測試、README、CLAUDE.md 第 31～33 條。
- 還沒做完：沒有真的讓不做研究的人用過（這是我自己扮的）；`python -m daybook --demo-data` 和 Yeep Hub 卡片的圖還是實驗那一套；真的 iPhone 沒試。Yeep Hub 的介紹和示範連結也還是實驗的說法。

## v0.12.0（2026-12-24）— 結案時處理沒做完的待辦、簡報頁碼｜狀態：已推 pending（和 v0.9.0～v0.11.0 一次收）

使用者 13:20「好 繼續」＝上一輪清單。

- **結案的待辦**：`core.closeTodos`（只寫這個編號的 `mine`、也寫到別的編號的 `shared`）、`core.endTodos`。預設「留著」；`shared` 一律不動；重複的（`rep`）到此為止。用 `saveMany`，結案和待辦一次復原。
- **頁碼**：`slides._number` 用 PowerPoint 的 `slidenum` 欄位。範本：`TDeck.num_ph` 找版面的 `sldNum`，沒有就不放（免得壓到 LOGO）。

## v0.11.0（2026-12-24）— 「水晶」外觀、樣品上選單、第一次用好上手｜狀態：已推 pending（和 v0.9.0～v0.10.0 一次收）

使用者 11:23 傳了一支主題桌布的廣告影片：「用數個專業工程師還有藝術總監的角度親自操作這個軟體，過程中有任何建議都直接進行修正，讓使用者眼前一亮並且容易上手」。
從影片拿的是做法，不是圖：一張圖定調、玻璃質感、大小方塊拼在一起、圖片放進元件裡。角色圖有著作權，不放也不畫。

實際走一遍（手機 390、電腦 1280，新使用者和示範各一次）看到的 → 改的：
- 沒有記憶點 → `data-look="gem"`（預設）。最上面 `scene.js` 的摩爾紋：兩層六角晶格轉 2–5 度，角度由日期決定；試過畫鍵（線），看起來像鱷魚皮，改成畫原子（點）。
- 背景圖只是墊在底下 → 「跟著圖片」：`P.mood` 抓最搶眼的色相，`Z.colors` 排整套（每個色相都量過對比）；整頁的底用糊掉的小圖（先縮再放大，不用瀏覽器算模糊），清楚的那張放在「今天」最上面。
- 看不到進度 → `deck()`：圓環、這一週七根（`core.weekDays`）、手機五顆大圓鈕；圓鈕在畫面上時「＋」收起來（`watchDeck`）。電腦上輸入框和搜尋都看得到，不放圓鈕。
- 「樣品」藏在日誌裡 → 上選單（六個），水晶用卡片（`cover`：最近的照片，沒有照片用編號算花紋）。日誌頁的「樣品總覽」按鈕拿掉。
- 示範的說明每頁佔四分之一 → 縮成兩行；示範也能換自己的圖（只在記憶體）。以前按了只會說失敗。
- 空的頁 → `blank()`：一張小圖、一句話、一顆按鈕。第一次用先選樣子（`looksRow()`，設定也用同一個）。
- **雲端 WebKit 分頁當掉**：第一次推上去，畫面測試在 WebKit 從「今天」切到「待辦」時整個分頁當掉（反覆跑 12 次當 11 次，v0.10.0 的程式 0 次）。
  一個一個拿掉（`:has()`、花紋畫布、選風格的小圖、IntersectionObserver、固定的光）都還是當；抓堆疊是 `WebCore::CoordinatedGraphicsLayer`——Linux 版 WebKit 專用的合成器，iPhone 用的是 Core Animation，不走這裡。
  同一份程式換 Playwright 1.66.1 的 WebKit：20 次 0 次當。所以把雲端固定成 1.66.1（實驗：`claude/probe-webkit`，51504031423、51505959623、51507666805、51509404920、51510334261、51511282821）。
  另外 `applyTheme`／`applyBackground` 改成有變才動 `<html>` 的變數、`--veil` 放在 `#bg` 自己身上：整頁不用重算（這個改動不是修好當機的原因）。
  舊 WebKit 偶爾「打開是空白」（v0.8.1、v0.10.0 兩次處理的那個）在這些實驗裡也出現過，新的 20 次沒有；`ready()` 失敗時多印計時器會不會動，再出現就看得出是不是瀏覽器把整頁暫停了。
- 查過：CPU 慢 4 倍、2,500 筆日誌、60 個樣品，切頁最多 125 毫秒。**沒查過**：真的 iPhone 的捲動和顏色。

## v0.10.0（2026-12-24）— 簡報用自己的範本、樣品結案、總覽排序｜狀態：已推 pending（和 v0.9.0、v0.9.1 一次收）

使用者 01:11「好 繼續更新」＝上一輪清單。清單裡的「樣品頁打開 LowTempAnalysis」早就有了（樣品頁的「在 … 打開」），列錯，不用做。

- **範本** `daybook/template.py`（新）：`TDeck` 和 yeep-core 的 `Deck` 用法一樣，存出來是範本的版面。選版面：只有標題的 → 標題＋內容 → 任何有標題的 → 第一個。標題放進範本的標題框；內容照比例縮到母片的內容框；
  Daybook 的兩個文字色換成範本的文字色（深色底也看得到）。舊投影片、備忘稿、章節、縮圖、檢視設定、作者不帶。`.potx` 會變成一般的 `.pptx`；有巨集、有密碼、舊 `.ppt` 說原因、不存。
  `slides.py` 的標題集中到 `_head`；`/api/template`、`settings.json` 的 `template`（檔名）、偏好 `deck-look`（這次要不要用）。
- **結案**：`core.closeId`／`closeRead`／`closeWrite`；`tagLine`、`samples` 多 `closed`；`pages` 不列、`toMarkdown` 照樣匯出。`store._WEEK` 也認得（兩台各自寫結論不會丟）。
- **排序**：`core.sortSamples`，偏好 `sample-sort`。照編號時不收「30 天以上沒動」那一列。
- `tests/test_repo.py` 的「電腦版不連網」檢查：`template.py` 多放行三個 PowerPoint 格式規定的 XML namespace 開頭（只有這個檔），同時多擋它 import 任何連網、開程式的模組。
- **Safari 偶爾一片空白**：v0.8.1 加了「打開儲存空間 2.5 秒沒回應就再試」和卡住時的診斷；這次雲端 WebKit 又卡一次，診斷寫 `stage: device`＝打開成功、第一次讀沒有回應。
  `idbTry` 改成讀到第一筆才算打開（一樣 2.5 秒、最多四次）。為什麼 WebKit 會這樣還不知道；再卡住就看錯誤裡的 `stage`。
- 查過：python-pptx 開得起來、LibreOffice 畫出來對（4:3 白底、16:9 黑底各一份，都是編的）。**沒查過**：真的 PowerPoint 打開會不會跳「需要修復」、真的實驗室範本。

## v0.9.1（2026-12-24）— 樣品頁：每週回顧收到最下面｜狀態：已推 pending（和 v0.9.0 一次收）

- `core.tagLine` 把每週回顧的頁（`planWeek(id)`）放 `weeks`，不混進 `pages`；`viewTag` 在時間軸後面用一列收著（`foldRow("tagWeeks")`）。以前每寫一週就多一頁擠在時間軸上面。
- 測試改穩：「第一次用：做完就不再出現」偶爾沒過，因為只等網址變成 `#/tag/A012`、樣品頁還沒畫就切走，`saw-tag` 沒記到。改成等樣品頁的標題出現（連跑 10 次都過）。程式沒有錯。

## v0.9.0（2026-12-24）— 樣品總覽、簡報多一頁製程步驟、帶入上週的計畫｜狀態：已推 pending（接在已發佈的 v0.8.1 後面）

使用者 00:16「繼續更新 我晚點收」。v0.8.1 在 00:18 發佈成功（v0.1.0 → v0.8.1 一次收），免安裝版的 Release 也自動做好了（`release.yml` 第一次真的跑，成功）。

- **收更新演練**：推之前可以這樣確認使用者按下去會過：把 repo `git clone --mirror` 到暫存、再從那份 clone 出 main，在裡面跑 `python tools/receive.py`
  （origin 是暫存的那份，發佈不會動到 GitHub；雲端測試結果照樣從 GitHub 讀）。跨很多版、或改到收更新、測試時做一次。
- **樣品總覽** `#/samples`（`viewSamples`、`core.samples`）：從標籤算，不用另外建清單；日期是「最後動過」（日誌的日期、做完那天、待辦建立那天、記事改的那天；寫在未來的算今天）。有待辦的不會被收進「30 天沒動」。
- **製程步驟頁**（`slides._steps`、`/api/pptx` 的 `steps`、`printNotes`）：伺服器自己讀 `magic.steps`，畫面只送要不要。同一個編號有兩個人用時預設不勾（不把別人的紀錄放進簡報）。存成網頁檔不放（規則 26）。
- **上週的計畫**：`core.week` 的 `before`。
- 雲端多一台 Windows Python 3.14（使用者電腦的 `py -3` 會用最新的那一個）。
- 還沒做完：手機看不到製程步驟（照規則 23）。

## v0.8.1（2026-12-23）— 儲存空間沒回應時自己再試｜狀態：已發佈（2026-12-24 00:18）

- v0.8.0 雲端的 WebKit 有一次重新整理後畫面一直沒出來（`data-ready` 等不到）；同一步在 v0.7.0 是過的，本機沒有 WebKit、重現不了。
  最可疑的是 `indexedDB.open` 不回應（以前的寫法會永遠等）。`idbOpen` 改成 2.5 秒沒回應就再開一次，最多四次，還是不行就說清楚。
- `tests/e2e.js` 的 `ready` 沒等到時會印出卡在哪一步（`S.stage`：open N／device／items、哪個檔沒載到）。以後雲端再遇到，看那一行就知道是不是這個原因。
- `sampleFlow` 多一項：故意讓第一次 `open` 不回應，畫面還是要出來。

## v0.8.0（2026-12-23）— 免安裝版、給別人看的網頁檔、示範、第一次用的三步｜狀態：已推 pending（接在還沒收的 v0.2.0～v0.7.0 後面）

使用者 22:57 問「怎麼說服其他用戶用我們的軟體，優點缺點」，22:59「放大優點改善缺點」。判斷：安裝太難是最大的缺點；最大的優點是「製程 → 量測 → 日誌 → 組會」接在一起，但要裝了、寫了才看得到。

- **免安裝版**：`tools/make_portable.py` 做 `Daybook-Windows.zip`＝python.org 官方的嵌入式 Python 3.12.10（比對 SHA-256）＋ Daybook 的檔。**故意不打包成自己的 .exe**：
  官方 python.exe 有簽章，自己做的沒有，反而容易被擋。`python312._pth` 加一行 `..`，裡面的 Python 才找得到 `daybook/`。兩個 bat 先找旁邊的 `python\`。
  測試（`test.yml` 的 Windows）每版都真的做一次、驗簽章（`tools/check_signature.ps1`）、當作電腦沒有 Python 解到有空白和中文的資料夾、真的跑 `Daybook.bat`。
  發佈到 main 以後 `.github/workflows/release.yml` 自動做、放到 GitHub Release（只有 main 會做；已經有這一版就不動）。
  嵌入式 Python 沒有 tkinter → 選資料夾改用 PowerShell 的視窗（`server.PICK_PS`）。
- **給別人看**：`docs/share.js`（純函式、全部跳脫）做一個 .html，照片用 data: 放在裡面；那個檔自己的 CSP 不准跑程式、不准連網。匯出視窗多一顆「存成網頁檔」，手機也有（手機的按鈕叫「給別人看」，沒有列印）。
  不放 Magic Tool 的步驟（裡面有別人的紀錄）。
- **示範** `?demo`（`docs/demo.js`、`S.demo`）：只有網站版；資料、偏好全部只在記憶體，不開 IndexedDB、不寫 localStorage。內容全部是編的，照片用 canvas 畫。電腦版（`daybook-pc` 有通行碼）不會進示範。
- **第一次用的三步**（`starter`）：看有沒有待辦、有沒有帶 # 的日誌、點過樣品頁；做完或按「不用了」記在偏好 `started`；已經有 12 項以上的不出現。
- README 重寫開頭：一句話、示範、下載、適合誰／不適合誰（講明不是正式紀錄本）、沒人維護怎麼辦；拿掉過期的「自動同步預計之後做」。
- 還沒做完：沒有在真的一般使用者電腦上看過 SmartScreen 的警告長什麼樣；沒有申請 SignPath／Microsoft Store（要使用者自己決定和申請）；英文介面先不做（等有人要用）。

## v0.7.0（2026-12-23）— 樣品頁看得到 Magic Tool 的步驟、每週重點、標籤寫法統一、簡報拖曳和記住、照片說明、兩版並排比較｜狀態：已推 pending（接在還沒收的 v0.2.0～v0.6.0 後面）

使用者 22:37「繼續」＝做上一輪清單的 3～8。「照 iPhone 上的狀況修」和「重拍 Yeep Hub 卡片」還是要等他收完（22:40 main 仍是 v0.1.0）。

- **Magic Tool 的步驟**（`daybook/magic.py`、`GET /api/magic?tag=`、`viewTag` 的 `askMagic`／`magicRow`）：只讀這台電腦的 `MagicTool/journal/journal_cache.json` 和 `journal_outbox.json`
  （Magic Tool 每一步都會記到那裡），套用修改、刪除後比對樣品編號。**不寫、不連網、不存進 Daybook 的資料、不會同步到手機**。日誌是全實驗室共用的：同一個編號有兩個人用時會寫是誰的。
  沒有改 Magic Tool。它日誌裡沒有的（v0.54 以前又沒有匯入的）這裡也看不到。測試用 `DAYBOOK_MAGIC` 指到暫存，空的＝沒裝。
- **每週重點**：存成記事本的一頁，id 是 `week` ＋ 那週星期一（`week20360310`），所以兩台裝置同一週是同一頁；內容是「這週重點／下週計畫」兩段（`core.planRead`／`planWrite`，`slides.read_plan` 要一樣）。
  從記事本點它會到那一週。兩台各自寫了同一週（沒有共同的上一版）也會留副本（`store.made_apart`，只看 `week…` 而且建立時間不同）。
- **標籤寫法**：`tagForms`／`unifyTag`；顯示名稱一律用最多的那種（`topName`，一樣多取大寫），Python 的回顧頁一樣。
- **簡報**：左邊的把手拖曳（`drag`，事件掛在 window：列搬動時 pointer capture 會掉）；動過的勾選和順序記在偏好 `decks`（最近八份、同一段日期＋標籤才算同一份；`set_ui` 只有這個 key 可以到 20000 字）；
  後來才寫的日誌插在原本位置附近（`core.reorder`）。
- **照片說明** `caps`（`FORMAT` 5）：照片代號 → 一句話，存在日誌／記事那一筆裡，拿掉照片就跟著拿掉。標註出來的新照片帶著原來的說明。
- **兩版比較**：副本多記一格 `of`（原來那一項的 id）；`openTwins`、`core.settle`。今天那一頁最上面會提醒還有幾項沒處理。v0.6.0 以前做的副本沒有 `of`，不會提醒（沒有人收過，不影響）。
- 還沒做完：沒有用使用者真的 Magic Tool 日誌試過（格式照 yeep-core `journal.py`）；手機看不到 Magic Tool 的步驟。

## v0.6.0（2026-12-23）— 樣品頁、每週回顧、簡報勾選排序、記事照片、照片空間、兩台電腦同時改留副本｜狀態：已推 pending（接在還沒收的 v0.2.0～v0.5.0 後面）

使用者 20:46 貼回八項。做了其中六項；「照 iPhone 上的狀況修」和「重拍 Yeep Hub 卡片」要等他收完（到 21:00 為止 GitHub 的 main 還是 v0.1.0，不是收失敗，是還沒收）。

- **樣品頁** `#/tag/<標籤>`（`viewTag`、`core.tagLine`）：日誌、待辦、記事、照片同一條時間軸；做完的待辦排在做完那天。在哪裡點標籤都到這一頁（以前是到日誌頁篩選），Yeep Hub／Magic Tool 帶 `sample`、`tag` 打開也是。
  日誌頁的篩選還在，多一顆「看 #… 的全部紀錄」。「在 Magic Tool 打開」搬到這一頁。
- **每週回顧** `#/week[/日期]`（`viewWeek`、`core.week`）：星期一到星期日（月曆還是星期日開頭）。「還沒做的」是到今天為止逾期的。簡報多一頁回顧（`slides._review`，由電腦自己從資料算）。
- **簡報勾選、排序**：匯出視窗列出每一筆，點一下不放、箭頭換順序；送 `ids` 給 `/api/pptx`。自己排過順序時，沒照片的只併「相鄰又同一天」的，不會把順序打亂。PDF 也照這個順序。
- **記事的照片**：`page.pics`（`FORMAT` 4）。一次選好幾張時一張一張照順序存（`savePics` 排隊），不會互相蓋掉、不會多出一頁。
- **照片空間**（電腦版設定）：`Store.photos／drop_photos`。刪之前先重讀別台的檔；有人在用的、存不到一天的一律不刪。使用者按了、確認了才刪（CLAUDE.md 第 19 條「不自動刪」沒變）。
- **兩台電腦（同步資料夾）同時改**：每次修改多記一格 `b`（從哪一版改來的：`時間|誰`）。讀檔時從每台裝置最後那一版往回找：兩邊有共同的祖先、又誰都不是誰的祖先 → 真的是分開改的 → 字不一樣就留副本（`Store._keep_both`）。
  看不出來的（舊版寫的、紀錄整理過而斷掉）不做：寧可少一份，也不要一直冒出來。副本的 id 用算的，兩台各做一次合起來還是一份；刪掉也不會再冒出來。手機↔電腦的 `phone.spares` 用同一個 `store.spare`。
- 檔案：`docs/core.js`、`app.js`、`store.js`、`sync.js`、`style.css`、`daybook/store.py`、`slides.py`、`phone.py`、`server.py`、測試（`e2e.js` 的 `sampleFlow`、`test_store.py` 的 `TwoComputersTest`）。
- **修好漏存**（v0.1.0 就有）：手機／網站版記完在幾毫秒內關掉頁面，IndexedDB 還沒寫完就被取消（實際量：60 次漏 10 次）。`idbRun` 送出後主動 `tx.commit()`，再量 180 次 0 漏；
  會等回應再送的（`sweepPics` 的游標）要給 `later`，不能提早 commit。電腦版的 `/api/put` 加 `keepalive`。`sampleFlow` 每版都會重複試 15 次。
- 樣式的 `.off` 是「藏起來」用的，別的地方不要拿來當「沒選」的意思（簡報勾選一開始就是這樣整列不見），用 `.skip`。
- 還沒做完：第一次用真的 Synology Drive 兩台電腦試（測試是用抄檔案模擬的）。

## v0.5.0（2026-12-23）— 提醒、右下角小圖示、做成簡報／PDF、照片標註、同時改的留副本、打開 Magic Tool 樣品｜狀態：已推 pending（接在還沒收的 v0.2.0～v0.4.0 後面）

使用者 20:12「繼續完善」：把上一則列的可改進項目接著做（真的用 iPhone 連過才知道的、Yeep Hub 卡片重拍除外）。

- **提醒**：待辦多一格 `at`（HH:MM，要有日期；`FORMAT` 3，舊的照讀；重複的待辦下一次帶著同樣的時間）。電腦：`daybook/remind.py` 每 20 秒看一次，說過的記在 `reminded.json`（重開不再說；改了時間會再說；
  一次超過三項併成一則）。畫面開著、程式沒有留在背景時由畫面自己說（`remindHere`，停 5 分鐘：一開始 7 秒就不見，人離開一下就錯過）。手機只有開著時會說，畫面上寫明白。
- **留在背景**：`State.stay` ＝ 手機同步開著，或 `settings.json` 的 `background`（設定 →「關掉視窗以後」）。登入自動啟動跟著 `stay`（`State.sync_autostart`，取代 v0.4.0 的 `Phone.refresh_autostart`）。
- **小圖示**：`daybook/tray.py` 從 Yeep Hub 的 `yeephub/tray.py` 改來（只有 Windows；只有留在背景時才放）。選單只把動作丟進清單，由 `app.py` 的迴圈做。「結束」會真的結束，手機同步要到下次打開才有。
- **簡報、PDF**：`daybook/slides.py` 用 yeep-core 的 `pptx`（這版多 vendor 一個模組）；有照片的一筆一頁、最多四張一頁；沒照片的同一天併一頁；字照寬度折行、13 行換頁（PowerPoint 的自動縮字要點進去才會動，不能靠它）。
  PDF 是瀏覽器的列印（`printNotes`、`@media print`），不用多一套程式。手機不放這顆按鈕。
- **標註**：`docs/draw.js`；座標記在照片上（不是螢幕上）；存成新的一張排在原圖後面，**原圖不動**（實驗照片不能被蓋掉）。
- **同時改過**：手機送東西時帶 `base`（上次看到電腦那邊是哪一版）；電腦發現兩邊都從同一版改過、字不一樣 → 沒被留下的那一版做成副本（`phone.spares`；id 用算的，斷線重送不會多一份）。只有手機↔電腦有；
  兩台電腦走同步資料夾的還是只留比較晚的（沒有 base 可以比）。
- **Magic Tool**：篩出 `#編號` 時多一顆「在 Magic Tool 打開」（`hub.open_in`，只傳編號；也認 LowTempAnalysis）。只有那個軟體在這台電腦打開過才出現（`yeepmsg.announced`）。Magic Tool 那邊本來就會收。
- 檔案：新的 `daybook/remind.py`、`slides.py`、`tray.py`、`docs/draw.js`、`tests/test_background.py`；改 `app.py`、`server.py`、`phone.py`、`store.py`、`hub.py`、`docs/`、測試、`daybook/yeep_core/`（多 `pptx`）。
- 沒在真的電腦上看過：小圖示和通知的樣子（雲端 Windows 有真的放圖示、跳通知，但沒有截圖）；簡報是用 LibreOffice 轉圖看的，沒用 PowerPoint 開過。

## v0.4.0（2026-12-23）— 手機和電腦自動同步（自己的 Tailscale）｜狀態：已推 pending（接在還沒收的 v0.2.0、v0.3.0 後面）

使用者 19:48 選的：**A（手機從自己電腦的 Tailscale 網址打開，像 Tallomi）＋開了同步的電腦在背景執行**。沒選的 B 是讓公開網站可以連 `*.ts.net`：要放寬 CSP，每個人的網站都跟著放寬。

### 怎麼運作
- 電腦：`daybook/phone.py` 另外開一個伺服器（127.0.0.1:**48788**），`tailscale serve --bg --https=8444` 把自己裝置的連線交給它（`daybook/tailnet.py`）。預設關，「設定 → 手機同步」打開才有。
- 手機：從 `https://<電腦>.ts.net:8444/` 加到主畫面。同一份 `docs/`，頁面上 `daybook-sync` 被換成 1，`docs/sync.js` 才會動；CSP 一樣只准連自己（就是那台電腦）。
  公開網站（GitHub Pages）和電腦視窗的版本完全沒有同步的連線。
- **和 Tallomi 不衝突**：Tallomi 用 8443（48765）和 443。`tailnet.py` 只碰 8444；8444 被別的程式用就不動它；關掉只關 8444；絕不用 `funnel`、`reset`（測試會擋）。
- 配對：8 位數、5 分鐘、用一次、錯 5 次作廢、一秒一次；鑰匙只在手機，電腦存雜湊（`settings.json` 的 `phone`）。手機那一側拿不到 `/api/…`，電腦視窗的通行碼在那邊也沒用。
- 同步：手機記得電腦上每一項的版本（`pc`：id → 時間|誰改的），不一樣就送；電腦回「第 rev 次以後變的」。電腦重開或換資料夾 `epoch` 會變 → 整個重新對一次。合併規則和同步資料夾一樣。
  照片：先問電腦缺哪幾張（`/sync/have`），一張一張送／拿，新的先。什麼時候同步：打開、切回來、改完 1.5 秒後、開著時每分鐘、網路恢復。
- 電腦的視窗：每 15 秒回報時順便看數字有沒有變大，有就重讀（手機剛同步進來的）。
- 背景：`Daybook.pyw --background`（`daybook/autostart.py` 寫 HKCU 的 Run；關掉同步就拿掉）。背景時換日照樣做每日備份；程式資料夾換成新版、沒有視窗開著、收更新沒在跑、過 60 秒 → 自己重開成新版（`NewVersion`、`relaunch`）。

### 順便修掉的
- 記事本的一頁開著沒動、別台改了同一頁：離開時 `flushEditor` 會把舊的字當成新的存回去 → 有打字（`editor.dirty`）才存；沒在打字就換成新的內容。
- 中文輸入法選字中，同步進來的不重畫（字會不見），選完再畫。

### 要注意、還沒做完
- 沒有在真的 Tailscale、真的 iPhone 上試過：Tailscale 是照 Tallomi 已經在用的指令和輸出寫的，測試用假的 `tailscale`。
- 別人的電腦（不是開發資料夾）開了手機同步，Yeep Hub 更新 Daybook 時會看到「還開著」（背景那一個）。先不改 Yeep Hub；要更新時在設定關掉手機同步，或登出再登入前更新。
- 兩邊同一時間改同一項：留比較晚改的那一版（和同步資料夾一樣），另一版不會留副本。
- 檔案：新的 `daybook/phone.py`、`tailnet.py`、`autostart.py`、`docs/sync.js`、`tests/test_phone.py`；改 `app.py`、`server.py`、`store.py`、`docs/app.js`、`store.js`、`index.html`、`sw.js`、`style.css`、`tests/e2e.js`（`syncFlow`；開發中只跑這段：`E2E_ONLY=sync`）。
- 環境變數（測試用）：`DAYBOOK_TAILSCALE`（替身；空的 = 沒裝）、`DAYBOOK_PHONE_PORT`、`DAYBOOK_RUN_VALUE`（`off` = 不碰登入啟動）。`tests/__init__.py` 都設好了。

## v0.3.0（2026-12-23）— 日誌照片、日誌範本、多選待辦、自己選背景、備份提醒；修電腦版外觀記不住｜狀態：已推 pending（接在還沒收的 v0.2.0 後面）

使用者 2026-12-23 19:17 貼回八項。這版做其中五項；手機和電腦同步要先討論，Magic Tool 那項在 Magic Tool 的 repo，卡片截圖要等 Yeep Hub v0.43.0 收完。

- **修掉的 bug**：電腦版每次打開的埠不一樣，瀏覽器當成新的網站，`localStorage` 是空的 → 外觀每次變回預設、v0.2.0 的「已更新」每次都跳。
  改成存在 `settings.json` 的 `ui`（`State.ui／set_ui`、`POST /api/prefs`），送頁面時放進 `<meta name="daybook-ui">`。**電腦版的偏好一律用 `S.getPref／setPref`，不要直接用 `localStorage`。**
- **照片**：`docs/pics.js` 在瀏覽器裡縮小（長邊 1600、縮圖 240、JPEG；重畫一次所以 EXIF 的拍攝地點也沒了）。日誌的 `pics` 是代號清單，內容另外存：
  手機 IndexedDB 的 `pics`（`DB_VERSION` 2）、電腦 `資料夾/photos/<代號>.jpg`、`-s.jpg`（寫了就不改，所以同步資料夾不會有衝突）。先存照片、再存日誌。
  手機：沒有日誌在用、超過 7 天的打開時清掉。**電腦不自動刪**：別台的日誌檔可能還沒同步到，看起來沒人用不代表真的沒人用。
  備份檔多一格 `pics`（base64）；`FORMAT` 1 → 2，舊的檔照讀，舊版的 Daybook 匯入新的備份檔會請使用者先更新。
- **日誌範本**：內建三個（`core.js` 的 `TEMPLATES`，欄位名是一般的，不放實驗室的東西），使用者自己的是記事本裡 `tpl` 的頁面（同名蓋掉內建的）；沒有新增資料種類，所以同步、備份都不用改。
- **多選**：手機長按（`T.hold`）或待辦頁「選取」；`saveMany` 讓一次改很多項可以一次復原（重複待辦產生的下一次也會一起收回）。
- **背景**：只在這台裝置（手機 IndexedDB 的 `meta`、電腦 `%LOCALAPPDATA%\Daybook\background.jpg`），不進同步資料夾和備份檔。
- **備份提醒**：`core.backupDue`；只有手機版（電腦版每天有自動備份）。分享選單按取消不算匯出過。
- 順便修：匯入不是 Daybook 的檔時，錯誤是同步丟出來的，畫面上沒有說明。照片多、準備太久時瀏覽器不給分享 → 請使用者再按一次「存起來」。
- 檔案：`docs/`（新的 `pics.js`；`app.js`、`core.js`、`store.js`、`touch.js`、`style.css`、`index.html`、`sw.js`）、`daybook/store.py`、`daybook/server.py`、測試、`tests/fixtures/parity.json`。
- 沒在真的 iPhone 上試過：長按、從相簿選 HEIC 照片（iPhone 的 Safari 會自己轉成 JPEG）、很多照片時的分享。

## v0.2.0（2026-12-23）— 手機手勢和鍵盤、可愛風和六種顏色、找東西、QR code、改用 Safari 的提醒｜狀態：已推 pending

使用者 2026-12-23 貼回四項（README 的手機版連結、內建瀏覽器的提醒、收更新印網址、設定頁 QR code），並說「然後去 tallomi 那邊借鑑 把能用好用的功能或是外觀 還有各種流暢度搬過來」。

### 四項
- README 最上面「手機版：點這裡開」。About 的網址 Claude 改不了（代理擋 repo 設定），請使用者自己點。
- `core.openedIn()` 認出 App 內建的瀏覽器（Google、LINE、FB、IG…，或 iPhone 上沒有 `Safari/` 的）→ 畫面最上面「請改用 Safari 開」＋「複製網址」；一般 Safari／Chrome 則寫怎麼加到主畫面。關掉就不再出現。
  iPhone 上 Safari 和主畫面 App 的資料是分開的，所以提醒寫「先加到主畫面再開始記」。
- `tools/receive.py` 發佈成功後印手機版網址（從 `yeep.json` 讀）。
- `docs/qr.js`：自己寫的 QR 產生器（位元組模式、容錯 M、版本 1–6）；8 種長度用 OpenCV 讀回來都對，結果鎖在 `tests/fixtures/qr.json`。

### 從 Tallomi 搬過來的（改成 Daybook 的大小，沒有整段複製）
- `docs/touch.js`：手機鍵盤（`keyboardGuard`）、一列左右滑（`enableSwipe`）、小視窗往下拉關掉（`swipeDownClose`）、輕輕一震（`pwHaptic`）、往下捲時「＋」讓開（`fab-away`）。
- 游標放在最後的「多看幾次」做法（iPhone 手指放開後才放游標）；加了「已經開始打字或移動游標就不再搬」。
- 「＋」快速記一筆、找東西（指令面板）、這版有哪些新功能（`tools/gen_news.py`）、字級（改 viewport）、切頁再回來還在原來捲到的地方。
- 外觀：可愛風（圓角、網點、螢光筆標題、浮在下面的選單），照動漫風的做法用 CSS 重畫；六種顏色。

### 沒有搬的（為什麼）
- 粉圓字型檔（1 MB 以上，每支手機都要下載）、背景圖片和角色、花瓣動畫：會變重。圖片之後可以做成「自己選一張，只存在這台裝置」。
- 長按多選：待辦一次改很多項的情況還不多。密碼鎖：資料沒有加密時只是擋畫面，會讓人以為比實際安全，先不做。
- 下拉更新、離線佇列、預先讀取、骨架畫面：Daybook 的資料就在這台裝置，沒有東西要等。

### 其他改動
- 「跟著系統」改成 `app.js` 一開始就換成 `data-theme="light／dark"`，深色的顏色在 `style.css` 只寫一次。
- 逾期、刪除改用新的 `--late`（永遠紅色），不跟著重點色變。
- 改到的檔案：`docs/`（`app.js`、`style.css`、`core.js`、`index.html`、`sw.js`、`version.js`、新的 `touch.js`、`qr.js`）、`daybook/paths.py`、`daybook/server.py`、`tools/receive.py`、新的 `tools/gen_news.py`、測試、README、CLAUDE.md。
- 還沒在真的 iPhone 上確認：鍵盤打開時小視窗的位置、iOS 的輕輕一震、字級。

## v0.1.0（2026-12-23）— 第一版：今天／待辦／日誌／記事本；電腦版＋手機版；接上 Yeep Hub｜狀態：已發佈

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
