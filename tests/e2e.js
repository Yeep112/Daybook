/* 整個畫面真的用瀏覽器走一遍（雲端每次都跑；本機：node tests/e2e.js [截圖資料夾]）。
 *
 *  手機版（網站）：390 寬（觸控）和 1280 寬，各走一遍：新增／完成／修改／刪除復原／重複的待辦、日誌、記事本、搜尋、
 *                  匯出再匯入、重新整理後還在、沒有網路也打得開；任何寬度都不能有東西超出畫面；頁面不能連到別的地方。
 *  電腦版：真的開 python -m daybook（暫存資料夾），存的東西在資料夾的檔裡、別台電腦的檔會合進來、
 *          Yeep Hub 帶著日期打開、關掉頁面程式就結束。
 *
 *  「今天」固定在 2036-03-12（不跟真的今天綁死）。暫存資料夾跑完就刪。
 *  環境變數：E2E_BROWSERS=chromium,webkit（預設 chromium）、E2E_CHROME=瀏覽器執行檔（預設用 Playwright 自己的）、E2E_PYTHON。
 */
"use strict";
const { spawn, spawnSync } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const pw = require("playwright"), { gif } = require("./gifmake.js");

const ROOT = path.resolve(__dirname, "..");
const DOCS = path.join(ROOT, "docs");
const SHOTS = process.argv[2] ? path.resolve(process.argv[2]) : "";
const BROWSERS = (process.env.E2E_BROWSERS || "chromium").split(",").map((s) => s.trim()).filter(Boolean);
const PYTHON = process.env.E2E_PYTHON || (process.platform === "win32" ? "python" : "python3");
const NOW = new Date("2036-03-12T10:00:00+08:00");
const TODAY = "2036-03-12";
// 手機同步、行程那兩段用的是真的時鐘（電腦版那一段頁面的時鐘是固定的）：挑一個現在是中午的時區（都沒有日光節約），半夜跑也不會跑到一半換日（v0.45.0 在雲端剛好跨過台灣的十二點）
const NOON = ["Africa/Abidjan", "Africa/Lagos", "Africa/Johannesburg", "Asia/Riyadh", "Asia/Dubai", "Asia/Karachi", "Asia/Dhaka", "Asia/Bangkok", "Asia/Taipei", "Asia/Tokyo", "Australia/Brisbane", "Pacific/Guadalcanal", "Pacific/Tarawa",
  "Pacific/Pago_Pago", "Pacific/Honolulu", "Pacific/Gambier", "Pacific/Pitcairn", "America/Phoenix", "America/Costa_Rica", "America/Bogota", "America/Puerto_Rico", "America/Argentina/Buenos_Aires", "Atlantic/South_Georgia", "Atlantic/Cape_Verde"][(36 - new Date().getUTCHours()) % 24];
const PAGES = ["#/day", "#/todos", "#/journal", "#/book", "#/settings"];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
                ".png": "image/png", ".webmanifest": "application/manifest+json" };

let passed = 0;
const failed = [];
function ok(name, cond, extra) {
  if (cond) { passed++; return; }
  failed.push(name + (extra !== undefined ? "　→ " + JSON.stringify(extra) : ""));
  console.log("  ✗ " + name + (extra !== undefined ? "　→ " + JSON.stringify(extra) : ""));
}
function eq(name, got, want) { ok(name, JSON.stringify(got) === JSON.stringify(want), { got, want }); }

function staticServer() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(DOCS, p);
    if (!f.startsWith(DOCS + path.sep) || !fs.existsSync(f) || !TYPES[path.extname(f)]) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)], "Cache-Control": "no-cache" });
    res.end(fs.readFileSync(f));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function launch(kind) {
  const opt = {};
  if (kind === "chromium") {
    opt.args = ["--no-sandbox"];
    if (process.env.E2E_CHROME) opt.executablePath = process.env.E2E_CHROME;
  }
  return pw[kind].launch(opt);
}

let shooting = 0;                    // 正在截圖：Playwright 在 WebKit 截圖時會往頁面塞一段樣式，被這一頁的 CSP 擋掉、印一行錯誤（不是頁面自己的）

function watch(page, label, base, problems) {
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (shooting && /Refused to apply a stylesheet/.test(m.text())) return;      // 只有截圖的那一下不算；其他時候出現一樣算錯
    problems.push(label + " console: " + m.text());
  });
  page.on("pageerror", (e) => problems.push(label + " pageerror: " + e.message));
  page.on("crash", () => console.log("  ✗ " + label + " 分頁當掉：" + page.url()));
  page.on("request", (r) => { const u = r.url(); if (!u.startsWith(base) && !u.startsWith("data:") && !u.startsWith("blob:")) problems.push(label + " 連到別的地方：" + u); });
}

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(260);                             // 等淡入做完再拍
  shooting++;
  try {
    await page.screenshot({ path: path.join(SHOTS, name + ".png"), caret: "initial" });
    await new Promise((r) => setTimeout(r, 80));              // 那一行錯誤可能晚一點點才到
  } finally {
    shooting--;
  }
}

/** 這一頁有沒有東西超出畫面（左右）。選單的光點彈過去的那一下會衝出去一點：量到有東西就等動畫做完再量一次。 */
async function overflow(page) {
  const first = await over(page);
  if (!first.length) return first;
  await new Promise((r) => setTimeout(r, 700));
  return over(page);
}
async function over(page) {
  return page.evaluate(() => {
    const w = document.documentElement.clientWidth, out = [];
    if (document.documentElement.scrollWidth > w) out.push("頁面寬 " + document.documentElement.scrollWidth + " > " + w);
    document.querySelectorAll("#shell *, #layer *, #toast").forEach((el) => {
      if (el.closest("svg.cry") && el.tagName !== "svg") return;      // 頁首晶體的格子畫到外面，由外框切掉；外框自己還是會量
      if (el.closest(".film") && !el.classList.contains("film")) return;      // 會動的頭像：格子圖本來就比圓框大很多，外面那一圈會量
      const roll = el.closest(".table-wrap, .strip, .one"); if (roll && roll !== el && getComputedStyle(roll).overflowX === "auto") return;      // 放不下的表格、記事本的工具列、一排選項自己左右捲；外面那一框還是會量
      if (el.closest(".nav-edge")) return;                       // 選單的外框：貼著螢幕邊的那一種，左右的線故意畫到螢幕外
      if (el.classList.contains("moire")) return;              // 「今天」最上面的花紋故意比外框大，由外框切掉（整頁的寬度上面量過了）
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === "hidden") return;
      if (r.right > w + 1 || r.left < -1) out.push((el.className || el.tagName) + " " + Math.round(r.left) + "–" + Math.round(r.right));
    });
    return out.slice(0, 5);
  });
}

/** 等到頁面裡的 fn 回傳真的。（不用 Playwright 的 waitForFunction：舊版會在頁面裡用 eval，被這一頁的 CSP 擋掉。） */
async function until(page, fn, arg) {
  const end = Date.now() + 30000;
  for (;;) {
    if (await page.evaluate(fn, arg)) return;
    if (Date.now() > end) {                                       // 說出當下的畫面：偶爾才出現的失敗，只看條件猜不出來（內容都是編的）
      const now = await page.evaluate(() => { const t = document.getElementById("toast"), d = document.querySelector(".dialog h2"); return { hash: location.hash.slice(0, 40), toast: t && !t.hidden ? t.textContent : "", dialog: d ? d.textContent : "", vis: document.visibilityState, figs: [...document.querySelectorAll(".fig-cell")].map((c) => { const i = c.querySelector(".fig-img"); return (i.hidden ? "沒圖" : "有圖") + "/" + [...c.querySelectorAll(".say.small")].map((e) => e.textContent).join("|").slice(0, 40); }), held: document.querySelectorAll(".held").length }; }).catch((e) => String(e));
      throw new Error("等了 30 秒等不到：" + String(fn).replace(/\s+/g, " ").slice(0, 160) + "　當時：" + JSON.stringify(now));
    }
    await new Promise((r) => setTimeout(r, 40));
  }
}

/** 等動畫真的做完（還沒開始的也算還沒完）。只比「位置沒變」不行：慢的 WebKit 上動畫還沒開始，位置也不會變。 */
const settled = (page) => until(page, () => !document.getAnimations().some((a) => a.playState !== "finished" && a.playState !== "idle" && a.effect && a.effect.getComputedTiming().endTime !== Infinity));
const texts = (page, sel) => page.$$eval(sel, (els) => els.map((e) => e.textContent));
/** 等畫面好了。沒有好就說卡在哪一步（iPhone 的 Safari 才有的問題，本機看不到）。 */
/** fresh：真的第一次打開（不跳過新手步驟）。其他流程一律當成「記實驗、已經用過」的人。 */
async function ready(page, fresh) {
  try { await page.waitForSelector("html[data-ready]"); } catch (e) {
    const at = await Promise.race([page.evaluate(() => JSON.stringify({ state: document.readyState, stage: self.DaybookStore && DaybookStore.stage, main: (document.getElementById("main") || {}).childElementCount,
      scripts: ["DaybookCore", "DaybookStore", "DaybookSync", "DaybookTouch", "DaybookShare", "DaybookDemo"].filter((k) => !self[k]), sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller), url: location.href })), new Promise((r) => setTimeout(() => r("頁面沒有回應"), 5000))]);
    const timer = await Promise.race([page.evaluate(() => new Promise((r) => setTimeout(() => r("會動"), 200))), new Promise((r) => setTimeout(() => r("不會動"), 5000))]).catch(() => "?");      // 計時器都不動＝瀏覽器把整頁暫停了，不是程式卡住
    throw new Error("畫面沒有出來：" + at + " 計時器：" + timer);
  }
  if (!fresh) await page.evaluate(() => {
    const S = DaybookStore;
    if (S.demo || (S.getPref("started", "") && S.getPref("use", ""))) return;
    S.setPref("use", "lab"); S.setPref("started", "1"); dispatchEvent(new Event("hashchange"));
  });
}
async function goto(page, base, hash) {
  await page.evaluate((h) => new Promise((done) => {           // 等到那一頁真的畫好：網址先變、hashchange 後到，只看網址會早一步（v0.54.0 在 WebKit 上就是這樣沒過）
    if (location.hash === h) return done();
    addEventListener("hashchange", () => done(), { once: true });      // 程式自己的比這個早登記，輪到這裡時已經畫完了
    location.hash = h;
  }), hash);
  await until(page, (h) => location.hash === h, hash);
}
async function addTodo(page, text) {
  await page.fill('[data-keep="day-todo"]', text);
  await page.press('[data-keep="day-todo"]', "Enter");
  await until(page, (t) => [...document.querySelectorAll(".row.todo .text")].some((e) => e.textContent === t), text);
}
async function addNote(page, text, kind) {
  await page.fill('[data-keep="day-note"]', text);
  if (kind) await page.click('.composer .chip:has-text("' + kind + '")');
  await page.click('button:has-text("記下來")');
  await until(page, (t) => [...document.querySelectorAll(".row.note .text")].some((e) => e.textContent.includes(t)), text);
}
/** 文字完全一樣的那一列待辦（文字裡有標籤時是好幾段，所以用整段文字比）。 */
async function row(page, text) {
  const id = await page.evaluate((t) => {
    const el = [...document.querySelectorAll(".row.todo")].find((r) => r.querySelector(".text").textContent === t);
    return el ? el.getAttribute("data-id") : null;
  }, text);
  if (!id) throw new Error("畫面上沒有這項待辦：" + text);
  return '.row.todo[data-id="' + id + '"]';
}
async function toggle(page, text) {
  await page.click((await row(page, text)) + " .check");
  await until(page, () => !document.querySelector(".row.todo[data-busy]"));
}
const isDone = async (page, text) => page.$eval(await row(page, text), (el) => el.classList.contains("done"));

// ------------------------------------------------------------------------------------------------ 手機版（網站）
async function pwaFlow(kind, browser, base, size) {
  const label = kind + " " + size.name;
  console.log("手機版（網站）：" + label);
  const problems = [];
  const ctxOpt = { viewport: { width: size.w, height: size.h }, deviceScaleFactor: 2, hasTouch: size.touch, locale: "zh-TW",
                   timezoneId: "Asia/Taipei", acceptDownloads: true };
  if (kind !== "firefox") ctxOpt.isMobile = size.touch;
  const ctx = await browser.newContext(ctxOpt);
  const page = await ctx.newPage();
  watch(page, label, base, problems);
  await page.clock.install({ time: NOW });
  await page.goto(base);
  await ready(page);

  eq(label + "：標題是今天", await page.textContent(".date-num"), "3/12");
  ok(label + "：一開始是空的，有提示怎麼開始", (await texts(page, ".row.hint .empty")).length === 2);
  await shot(page, label.replace(" ", "-") + "-empty");

  // 待辦：新增、完成、收起來、取消完成
  await addTodo(page, "換液氮");
  await addTodo(page, "量 #A012 降溫到 4 K");
  await addTodo(page, "訂 Cr 靶");
  eq(label + "：照新增的順序排", await texts(page, ".row.todo .text"), ["換液氮", "量 #A012 降溫到 4 K", "訂 Cr 靶"]);
  eq(label + "：標籤認得出來", await texts(page, ".row.todo .tag"), ["#A012"]);
  eq(label + "：新增完輸入框清空", await page.inputValue('[data-keep="day-todo"]'), "");
  await page.fill('[data-keep="day-todo"]', "   ");
  await page.press('[data-keep="day-todo"]', "Enter");
  eq(label + "：空白的不會變成待辦", (await texts(page, ".row.todo .text")).length, 3);
  await page.fill('[data-keep="day-todo"]', "");

  await toggle(page, "訂 Cr 靶");
  ok(label + "：打勾就是做完", await isDone(page, "訂 Cr 靶"));
  eq(label + "：做完的排到「做完了」下面", await texts(page, ".row.todo .text"), ["換液氮", "量 #A012 降溫到 4 K", "訂 Cr 靶"]);
  eq(label + "：做完了幾項", (await page.textContent(".row.fold .body")).trim(), "做完了 1 項");

  // 展開／收起：整列都可以點（點最左邊的格子、點文字都算）
  const fold = page.locator(".row.fold");
  await fold.click({ position: { x: 8, y: 12 } });
  await until(page, () => document.querySelector(".row.fold").getAttribute("aria-expanded") === "false");
  eq(label + "：收起來以後看不到做完的", (await texts(page, ".row.todo .text")).length, 2);
  const box = await fold.boundingBox();
  await fold.click({ position: { x: box.width - 12, y: box.height / 2 } });
  await until(page, () => document.querySelector(".row.fold").getAttribute("aria-expanded") === "true");
  eq(label + "：點列的最右邊也能展開", (await texts(page, ".row.todo .text")).length, 3);
  await toggle(page, "訂 Cr 靶");
  ok(label + "：再點一次取消完成", !(await isDone(page, "訂 Cr 靶")));
  await toggle(page, "訂 Cr 靶");

  // 文字框點進去游標在最後（不是全選、不是點到的位置）
  await page.fill('[data-keep="day-todo"]', "已經打了一半的字");
  await page.locator(".date-num").click();
  await page.locator('[data-keep="day-todo"]').click({ position: { x: 6, y: 10 } });
  await page.waitForTimeout(60);
  eq(label + "：游標在文字最後", await page.$eval('[data-keep="day-todo"]', (el) => [el.selectionStart, el.selectionEnd, el.value.length]), [8, 8, 8]);
  await page.fill('[data-keep="day-todo"]', "");

  // 修改
  await page.click((await row(page, "換液氮")) + " .body");
  await page.waitForSelector(".dialog");
  eq(label + "：修改視窗打開時游標在最後", await page.$eval(".dialog textarea", (el) => [document.activeElement === el, el.selectionStart, el.value.length]), [true, 3, 3]);
  eq(label + "：修改視窗沒有超出畫面", await overflow(page), []);
  await shot(page, label.replace(" ", "-") + "-edit");
  await page.fill(".dialog textarea", "換液氮（兩桶）");
  await page.click('.dialog .chip:has-text("明天")');
  await page.click('.dialog .chip:has-text("每週")');
  await page.click('.dialog button:has-text("儲存")');
  await page.waitForSelector(".dialog", { state: "detached" });
  eq(label + "：改到明天就不在今天了", await texts(page, ".row.todo .text"), ["量 #A012 降溫到 4 K", "訂 Cr 靶"]);

  // 刪除 → 復原
  await page.click((await row(page, "量 #A012 降溫到 4 K")) + " .body");
  await page.click('.dialog button:has-text("刪除")');
  await page.waitForSelector("#toast:not([hidden])");
  eq(label + "：刪掉了", await texts(page, ".row.todo .text"), ["訂 Cr 靶"]);
  eq(label + "：提示沒有超出畫面", await overflow(page), []);
  await page.click('#toast button:has-text("復原")');
  await until(page, () => document.querySelectorAll(".row.todo").length === 2);
  eq(label + "：復原回來", await texts(page, ".row.todo .text"), ["量 #A012 降溫到 4 K", "訂 Cr 靶"]);

  // 日誌
  await addNote(page, "RIE 18 s，蝕刻 45 nm。#A012 的 contact 看起來乾淨。", "實驗");
  await addNote(page, "top gate 的 hBN 改薄一點試試", "想法");
  eq(label + "：日誌有時間", await texts(page, ".row.note .gut"), ["10:00", "10:00"]);
  eq(label + "：日誌有種類", await texts(page, ".row.note .kind"), ["實驗", "想法"]);
  eq(label + "：今天這頁沒有超出畫面", await overflow(page), []);
  await shot(page, label.replace(" ", "-") + "-day");

  // 明天：重複的待辦做完會排下一次
  await page.click('button[aria-label="後一天"]');
  await until(page, () => document.querySelector(".date-num").textContent === "3/13");
  eq(label + "：明天看得到改過去的那一項", await texts(page, ".row.todo .text"), ["換液氮（兩桶）"]);
  await toggle(page, "換液氮（兩桶）");
  await goto(page, base, "#/todos");
  await page.waitForSelector(".title");
  ok(label + "：每週的做完後排到下週", (await texts(page, ".row.todo")).some((t) => t.includes("換液氮（兩桶）") && t.includes("3/20")), await texts(page, ".row.todo"));

  // 待辦頁：分段、沒排日期的
  await page.fill('[data-keep="list-todo"]', "找時間整理樣品盒");
  await page.click('.chip[data-when="none"]');
  await page.press('[data-keep="list-todo"]', "Enter");
  await until(page, () => [...document.querySelectorAll(".row.todo .text")].some((e) => e.textContent === "找時間整理樣品盒"));
  eq(label + "：待辦頁的分段", await texts(page, ".row.label h2"), ["今天", "之後", "沒排日期"]);
  eq(label + "：待辦頁沒有超出畫面", await overflow(page), []);
  await shot(page, label.replace(" ", "-") + "-todos");

  // 日誌頁：搜尋、種類、標籤
  await goto(page, base, "#/journal");
  await page.waitForSelector('[data-keep="journal-q"]');
  eq(label + "：日誌頁一天一段", await texts(page, ".row.day-head .gut"), ["3/12"]);
  eq(label + "：日誌頁沒有超出畫面", await overflow(page), []);
  await shot(page, label.replace(" ", "-") + "-journal");
  await page.fill('[data-keep="journal-q"]', "hBN");
  await until(page, () => document.querySelectorAll(".row.note").length === 1);
  eq(label + "：搜尋找得到", (await texts(page, ".row.note .text"))[0].includes("hBN"), true);
  ok(label + "：搜尋時打字的框沒有被重畫（還在打字）", await page.$eval('[data-keep="journal-q"]', (el) => document.activeElement === el && el.value === "hBN"));
  await page.fill('[data-keep="journal-q"]', "");
  await until(page, () => document.querySelectorAll(".row.note").length === 2);
  await page.click('.chips .chip:text-is("實驗")');
  await until(page, () => document.querySelectorAll(".row.note").length === 1);
  await page.click('.chips .chip:text-is("全部")');
  await page.click('.chips .chip:text-is("#A012")');
  await until(page, () => document.querySelectorAll(".row.note").length === 1);
  ok(label + "：按標籤篩", (await texts(page, ".row.note .text"))[0].includes("contact"));
  await page.click('.chips .chip:text-is("#A012")');

  // 記事本：自動儲存
  await goto(page, base, "#/book/new");
  await page.waitForSelector(".page-title");
  await page.fill(".page-title", "PPMS 注意事項");
  await page.fill(".page-text", "換樣品前先升到 300 K。\n關機前確認 He level。");
  await until(page, () => /已儲存/.test(document.querySelector(".saved").textContent));
  eq(label + "：記事的編輯頁沒有超出畫面", await overflow(page), []);
  await shot(page, label.replace(" ", "-") + "-page");
  await goto(page, base, "#/book");
  await page.waitForSelector(".row.page");
  eq(label + "：記事本列出來", await texts(page, ".row.page .title-line"), ["PPMS 注意事項"]);
  eq(label + "：記事本沒有超出畫面", await overflow(page), []);

  // 設定：深色、匯出
  await goto(page, base, "#/settings");
  await page.waitForSelector(".set");
  await page.click('.chip:text-is("深色")');
  eq(label + "：深色", await page.getAttribute("html", "data-theme"), "dark");
  eq(label + "：設定頁沒有超出畫面", await overflow(page), []);
  await shot(page, label.replace(" ", "-") + "-settings-dark");
  await goto(page, base, "#/day");
  await page.waitForSelector(".date-num");
  await shot(page, label.replace(" ", "-") + "-day-dark");
  await goto(page, base, "#/settings");
  await page.click('.chip:text-is("跟著系統")');

  let backup = "";
  if (!size.touch) {                                              // 手機是跳出分享選單（瀏覽器的測試環境沒有），電腦是下載
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click('button:has-text("匯出備份檔")')]);
    backup = fs.readFileSync(await dl.path(), "utf8");
    const data = JSON.parse(backup);
    eq(label + "：備份檔是 Daybook 的格式", [data.app, data.format], ["daybook", 15]);
    ok(label + "：備份檔有全部的東西", data.items.length >= 7, data.items.length);
    ok(label + "：檔名有日期", dl.suggestedFilename() === "daybook-backup-" + TODAY + ".json", dl.suggestedFilename());
  }

  // 重新整理：都還在
  await page.reload();
  await ready(page);
  await goto(page, base, "#/day");
  await page.waitForSelector(".row.todo");
  eq(label + "：重新整理後待辦還在（今天做完的也列在今天）", await texts(page, ".row.todo .text"), ["量 #A012 降溫到 4 K", "訂 Cr 靶", "換液氮（兩桶）"]);
  eq(label + "：重新整理後日誌還在", (await texts(page, ".row.note")).length, 2);

  // 視窗拉寬拉窄：各種寬度都不能有東西超出畫面（手機的寬度不會變，另外在 phoneWidths 一種一種開）
  if (!size.touch) {
    for (const w of [320, 360, 414, 600, 759, 760, 1024, 1159, 1160, 1366, 1920]) {
      await page.setViewportSize({ width: w, height: 800 });
      for (const hash of PAGES) {
        await goto(page, base, hash);
        await page.waitForTimeout(30);
        eq(label + "：寬 " + w + " 的 " + hash + " 沒有超出畫面", await overflow(page), []);
      }
    }
    await page.setViewportSize({ width: size.w, height: size.h });
  }

  // 沒有網路：打得開、資料在、還能記
  if (kind === "chromium") {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await until(page, () => !!navigator.serviceWorker.controller);
    await ctx.setOffline(true);
    await page.reload();
    await ready(page);
    await goto(page, base, "#/day");
    await page.waitForSelector(".row.todo");
    eq(label + "：沒有網路也打得開、資料還在", await texts(page, ".row.todo .text"), ["量 #A012 降溫到 4 K", "訂 Cr 靶", "換液氮（兩桶）"]);
    await addTodo(page, "離線時記的");
    await page.reload();
    await ready(page);
    ok(label + "：離線時記的也存下來了", (await texts(page, ".row.todo .text")).includes("離線時記的"));
    await ctx.setOffline(false);
  }
  await ctx.close();

  // 另一台裝置匯入備份：合併，不會重複
  if (backup) {
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const p2 = await ctx2.newPage();
    watch(p2, label + " 匯入", base, problems);
    await p2.clock.install({ time: NOW });
    await p2.goto(base);
    await ready(p2);
    await addTodo(p2, "這台本來就有的");
    await goto(p2, base, "#/settings");
    await p2.waitForSelector(".set");
    for (let i = 0; i < 2; i++) {
      await p2.setInputFiles('input[aria-label="選備份檔"]', { name: "daybook-backup.json", mimeType: "application/json", buffer: Buffer.from(backup, "utf8") });
      await p2.waitForSelector("#toast:not([hidden])");
      const said = await p2.textContent("#toast");
      ok(label + "：匯入第 " + (i + 1) + " 次", i === 0 ? /新增或更新 \d+ 項/.test(said) : said.includes("都已經有了"), said);
      await p2.waitForTimeout(50);
    }
    await goto(p2, base, "#/day");
    await p2.waitForSelector(".row.todo");
    eq(label + "：匯入是合併（兩邊的都在，沒有重複）", (await texts(p2, ".row.todo .text")).sort(), ["這台本來就有的", "量 #A012 降溫到 4 K", "訂 Cr 靶", "換液氮（兩桶）"].sort());
    await ctx2.close();
  }
  eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
}

/** 不同寬度的手機各開一次（小的 iPhone SE 320、一般 Android 360、大的 430）：有很長的字、連在一起不能斷的字也不能超出畫面。 */
async function phoneWidths(kind, browser, base) {
  const long = "這是一項寫得很長很長的待辦，長到一行放不下要換行，後面還有一串不能斷的字 " + "A0123456789".repeat(8) + " #很長的標籤名稱超過十個字";
  for (const w of [320, 360, 430]) {
    const label = kind + " 手機寬 " + w;
    console.log("手機版（網站）：" + label);
    const problems = [];
    const ctx = await browser.newContext({ viewport: { width: w, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true,
                                           locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(base);
    await ready(page);
    await addTodo(page, long);
    await addTodo(page, "短的");
    await toggle(page, "短的");
    await addNote(page, long, "文獻");
    await goto(page, base, "#/book/new");
    await page.waitForSelector(".page-title");
    await page.fill(".page-title", long.slice(0, 100));
    await page.fill(".page-text", long + "\n" + long);
    await until(page, () => /已儲存/.test(document.querySelector(".saved").textContent));
    eq(label + "：記事的編輯頁沒有超出畫面", await overflow(page), []);
    for (const hash of PAGES) {
      await goto(page, base, hash);
      await page.waitForTimeout(30);
      eq(label + " 的 " + hash + " 沒有超出畫面", await overflow(page), []);
    }
    await goto(page, base, "#/day");
    await page.click((await row(page, long)) + " .body");
    await page.waitForSelector(".dialog");
    eq(label + "：修改視窗沒有超出畫面", await overflow(page), []);
    await shot(page, kind + "-手機寬" + w + "-長字");
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** 手機的手感：滑動、日期左右滑、＋、鍵盤、往下拉關掉、字級、加到主畫面的提醒。手指用合成的事件（兩種瀏覽器都能跑）。 */
async function drag(page, sel, dx, dy) {
  await page.evaluate(([s, dx, dy]) => {
    const el = document.querySelector(s), r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const send = (type, k) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "touch", isPrimary: true, pointerId: 7, clientX: x + dx * k, clientY: y + (dy || 0) * k }));
    send("pointerdown", 0);
    for (let k = 0.1; k < 1.01; k += 0.1) send("pointermove", k);
    send("pointerup", 1);
  }, [sel, dx, dy || 0]);
}

async function touchFlow(kind, browser, base) {
  const label = kind + " 手感";
  console.log("手機版（網站）：" + label);
  const problems = [];
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: "zh-TW", timezoneId: "Asia/Taipei" };
  const ctx = await browser.newContext(phone);
  await ctx.addInitScript(() => {                                  // 假的 visualViewport：測試裡沒有真的鍵盤
    const vv = new EventTarget();
    Object.assign(vv, { height: 0, offsetTop: 0, scale: 1 });
    window.__kb = (h) => { vv.height = innerHeight - h; vv.dispatchEvent(new Event("resize")); };
    vv.height = 844;
    Object.defineProperty(window, "visualViewport", { value: vv, configurable: true });
  });
  const page = await ctx.newPage();
  watch(page, label, base, problems);
  await page.clock.install({ time: NOW });
  await page.goto(base);
  await ready(page);
  await addTodo(page, "滑動用的");
  await addTodo(page, "留著的");

  await drag(page, await row(page, "滑動用的"), 60);
  await page.waitForTimeout(300);
  eq(label + "：滑一點點就放開，什麼都不會發生", (await texts(page, ".row.todo .text")).length, 2);
  await drag(page, await row(page, "滑動用的"), 130, 200);
  eq(label + "：上下捲動不算滑", (await texts(page, ".row.todo .text")).length, 2);
  await drag(page, await row(page, "滑動用的"), 130);
  await until(page, () => document.querySelectorAll(".row.todo").length === 1);
  ok(label + "：往右滑排到明天", (await page.textContent("#toast")).includes("已排到明天"));
  await page.click('#toast button:has-text("復原")');
  await until(page, () => document.querySelectorAll(".row.todo").length === 2);
  await drag(page, await row(page, "滑動用的"), -130);
  await until(page, () => document.querySelectorAll(".row.todo").length === 1);
  await page.click('#toast button:has-text("復原")');
  await until(page, () => document.querySelectorAll(".row.todo").length === 2);
  ok(label + "：往左滑刪除、可以復原", true);
  eq(label + "：滑完不會順便打開修改視窗", await page.locator(".dialog").count(), 0);

  await drag(page, ".sheet-head", -120);
  await until(page, () => document.querySelector(".date-num").textContent === "3/13");
  await drag(page, ".sheet-head", 120);
  await until(page, () => document.querySelector(".date-num").textContent === "3/12");
  ok(label + "：日期左右滑換一天", true);

  // 下面的選單：按住滑，果凍泡泡跟著手指，放開才換頁；iPhone 不會把圖示當連結拖出來
  const lens = () => page.evaluate(() => { const l = document.querySelector(".nav-lens"), r = l.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), w: r.width / l.offsetWidth, show: getComputedStyle(l).display !== "none" }; });
  const over = (n) => page.evaluate((n) => { const r = document.querySelector(`#nav a[data-nav="${n}"]`).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, n);
  const finger = (type, x, y) => page.evaluate(([type, x, y]) => {                     // 自己組觸控事件：WebKit 的測試環境不能 new Touch
    const e = new Event(type, { bubbles: true, cancelable: true }), t = { identifier: 5, clientX: x, clientY: y, target: document.getElementById("nav") };
    Object.defineProperty(e, "changedTouches", { value: [t] }); Object.defineProperty(e, "touches", { value: type === "touchend" ? [] : [t] });
    document.querySelector('#nav a[data-nav="day"] .nav-ico').dispatchEvent(e);
    return e.defaultPrevented;
  }, [type, x, y]);
  const rest = async (n) => { const to = await over(n); await until(page, (x) => { const l = document.querySelector(".nav-lens"), r = l.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - x) < 2 && Math.abs(r.width / l.offsetWidth - 1) < .02; }, to.x); };
  await rest("day");
  const from = await over("day"), book = await over("book"), todos = await over("todos");
  ok(label + "：按下去就接手，不讓系統拖連結、跳預覽", await finger("touchstart", from.x, from.y));
  await finger("touchmove", todos.x, todos.y);
  await until(page, (x) => { const r = document.querySelector(".nav-lens").getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - x) < 4; }, todos.x);
  ok(label + "：泡泡跟到手指下面、變大，還沒換頁", (await lens()).w > 1.05 && await page.evaluate(() => document.querySelector("#nav a.under").dataset.nav === "todos" && !/todos/.test(location.hash)));
  await finger("touchmove", book.x + 60, book.y);
  await until(page, (x) => { const r = document.querySelector(".nav-lens").getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - x) < 12; }, book.x);
  await page.waitForTimeout(400);
  ok(label + "：拉過頭就停在邊邊", Math.abs((await lens()).x - book.x) < 12);
  eq(label + "：滑選單時沒有東西超出畫面", await overflow(page), []);
  await finger("touchend", book.x, book.y);
  await until(page, () => location.hash === "#/book");
  await rest("book");
  ok(label + "：放開才換頁，泡泡停在那一頁", true);
  await finger("touchstart", todos.x, todos.y);
  await finger("touchmove", todos.x, todos.y - 200);
  await finger("touchend", todos.x, todos.y - 200);
  await rest("book");
  ok(label + "：手指往上移開就不換頁", await page.evaluate(() => location.hash === "#/book" && !document.querySelector("#nav.live, #nav .under")));
  await finger("touchstart", todos.x, todos.y);
  await finger("touchcancel", todos.x, todos.y);
  await rest("book");
  ok(label + "：電話打進來這類中斷，選單不會卡住", await page.evaluate(() => location.hash === "#/book" && !document.querySelector("#nav.live")));
  await page.tap('#nav a[data-nav="day"]');
  await until(page, () => location.hash === "#/day");
  await rest("day");
  ok(label + "：點一下照樣換頁", true);
  await goto(page, base, "#/settings");
  await until(page, () => getComputedStyle(document.querySelector(".nav-lens")).display === "none");
  await page.click('.chip[data-v="bubble"]');
  eq(label + "：按鈕質感換得了", await page.getAttribute("html", "data-gloss"), "bubble");
  ok(label + "：＋號的顏色還在", await page.evaluate(() => !/rgba\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(document.getElementById("fab")).backgroundColor)));
  await page.click('.chip[data-v="jelly"]');
  const [deep] = await Promise.all([page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--press").trim())]);
  eq(label + "：按下去會壓扁", deep, "scale(.93, .88)");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await finger("touchstart", todos.x, todos.y);
  eq(label + "：系統選了減少動態：泡泡直接到位，不彈", [(await lens()).x, (await lens()).w], [todos.x, 1]);
  await finger("touchend", todos.x, todos.y);
  await until(page, () => location.hash === "#/todos");
  await page.emulateMedia({ reducedMotion: null });

  // ＋：在哪一頁都能記；關掉再開，打到一半的字還在
  await goto(page, base, "#/journal");
  await page.waitForSelector(".title");
  await page.click("#fab");
  await page.waitForSelector(".dialog");
  await page.fill(".dialog textarea", "從加號記的");
  await page.keyboard.press("Escape");
  await page.click("#fab");
  eq(label + "：關掉再打開，打到一半的字還在", await page.inputValue(".dialog textarea"), "從加號記的");

  // 鍵盤打開
  await page.evaluate(() => window.__kb(320));
  await until(page, () => document.documentElement.classList.contains("kb-open"));
  const place = await page.evaluate(() => ({ nav: getComputedStyle(document.getElementById("nav")).display, bottom: Math.round(document.querySelector(".dialog").getBoundingClientRect().bottom),
                                             top: Math.round(document.querySelector(".dialog").getBoundingClientRect().top), h: innerHeight }));
  eq(label + "：打字時下面的選單讓開", place.nav, "none");
  await until(page, () => Math.round(document.querySelector(".dialog").getBoundingClientRect().bottom) <= innerHeight - 320 + 1);
  ok(label + "：小視窗站在鍵盤上面、上面也沒有被切掉", place.top >= 0, place);
  await shot(page, kind + "-手感-鍵盤");
  await page.click('.dialog .seg button:has-text("日誌")');
  await page.click('.dialog button:has-text("記下來")');
  await page.waitForSelector(".dialog", { state: "detached" });
  await page.evaluate(() => { document.activeElement.blur(); window.__kb(0); });
  await until(page, () => !document.documentElement.classList.contains("kb-open"));
  ok(label + "：用＋記的日誌出現在日誌頁", (await texts(page, ".row.note .text")).includes("從加號記的"));

  // 小視窗往下拉就關（改過字就不會）
  if (kind === "chromium") {
    const pull = () => page.evaluate(() => {
      const el = document.querySelector(".dialog h2"), r = el.getBoundingClientRect();
      const send = (type, y) => { const t = new Touch({ identifier: 1, target: el, clientX: 200, clientY: r.top + y }); el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === "touchend" ? [] : [t], changedTouches: [t] })); };
      send("touchstart", 0); for (let y = 10; y <= 180; y += 10) send("touchmove", y); send("touchend", 180);
    });
    await goto(page, base, "#/day");
    await page.click((await row(page, "留著的")) + " .body");
    await page.waitForSelector(".dialog");
    await page.fill(".dialog textarea", "改過的");
    await pull();
    await page.waitForTimeout(400);
    eq(label + "：改過字的視窗不會一拉就不見", await page.inputValue(".dialog textarea"), "改過的");
    await page.click('.dialog button:has-text("取消")');
    await page.click((await row(page, "留著的")) + " .body");
    await pull();
    await page.waitForSelector(".dialog", { state: "detached" });
    ok(label + "：小視窗往下拉就關掉", true);
  }

  // 外觀：每種風格、顏色、深淺、字級都不能有東西超出畫面
  await goto(page, base, "#/settings");
  await page.waitForSelector(".set");
  // 水晶（預設）
  eq(label + "：沒選過就是水晶", await page.getAttribute("html", "data-look"), "gem");
  for (const tone of ["sakura", "mint", "sky", "lavender", "honey", "red"]) {
    await page.click('.chip[data-v="' + tone + '"]');
    await goto(page, base, "#/day");
    await page.waitForSelector(".hero .moire");
    eq(label + "：水晶 " + tone + " 沒有超出畫面", await overflow(page), []);
    if (tone === "sky" || tone === "lavender") await shot(page, kind + "-水晶-" + tone);
    await goto(page, base, "#/settings");
    await page.waitForSelector(".set");
  }
  await page.click('.look-opt[data-v="cute"]');
  eq(label + "：可愛風", await page.getAttribute("html", "data-look"), "cute");
  for (const tone of ["櫻花", "薄荷", "天空", "薰衣草", "蜂蜜"]) {
    await page.click('.chip:text-is("' + tone + '")');
    await goto(page, base, "#/day");
    await page.waitForSelector(".date-num");
    eq(label + "：可愛風 " + tone + " 沒有超出畫面", await overflow(page), []);
    if (tone === "櫻花" || tone === "天空") await shot(page, kind + "-可愛風-" + tone);
    await goto(page, base, "#/settings");
    await page.waitForSelector(".set");
  }
  await shot(page, kind + "-可愛風-設定");
  await page.click('.chip:text-is("深色")');
  await page.click('.chip:text-is("櫻花")');
  await goto(page, base, "#/todos");
  await page.waitForSelector(".title");
  await shot(page, kind + "-可愛風-深色");
  await goto(page, base, "#/settings");
  await page.click('.chip:text-is("特大")');
  await until(page, () => /width=312/.test(document.querySelector('meta[name="viewport"]').content));
  for (const hash of PAGES) {
    await goto(page, base, hash);
    await page.waitForTimeout(40);
    eq(label + "：字級特大的 " + hash + " 沒有超出畫面", await overflow(page), []);
  }
  await goto(page, base, "#/day");
  await shot(page, kind + "-字級特大");
  await page.reload();
  await ready(page);
  ok(label + "：字級、風格下次打開還在", await page.evaluate(() => /width=312/.test(document.querySelector('meta[name="viewport"]').content) && document.documentElement.dataset.look === "cute"));
  eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
  await ctx.close();

  // 在別的 App 裡面打開、在 Safari 打開、一般瀏覽器
  const ios = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ";
  for (const [name, ua, want] of [["Google App", ios + "GSA/340.0 Mobile/15E148 Safari/604.1", "請改用 Safari 開"], ["Safari", ios + "Version/18.1 Mobile/15E148 Safari/604.1", "先加到主畫面再開始記"]]) {
    const c = await browser.newContext(Object.assign({}, phone, { userAgent: ua }));
    const p = await c.newPage();
    await p.goto(base);
    await ready(p);
    ok(label + "：在 " + name + " 打開", (await p.textContent("#tip")).includes(want), await p.textContent("#tip"));
    eq(label + "：" + name + " 的提醒沒有超出畫面", await overflow(p), []);
    await shot(p, kind + "-提醒-" + name.replace(" ", ""));
    await p.click("#tip .icon-btn");
    await p.reload();
    await ready(p);
    eq(label + "：" + name + " 關掉提醒就不再出現", await p.isVisible("#tip"), false);
    await c.close();
  }
}

/** v0.11.0「水晶」：今天頁的小工具、自己的圖片整套換色、樣品卡片、空的那一頁、示範也能換圖。 */
async function gemFlow(kind, browser, base) {
  const label = kind + " 水晶", ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block", locale: "zh-TW", timezoneId: "Asia/Taipei" });
  const page = await ctx.newPage(), problems = [];
  const picture = async (p, color, name) => ({ name, mimeType: "image/png", buffer: Buffer.from(await p.evaluate((c) => { const x = document.createElement("canvas"); x.width = 300; x.height = 500; const g = x.getContext("2d"); g.fillStyle = c; g.fillRect(0, 0, 300, 500); g.fillStyle = "#fff"; g.fillRect(120, 80, 60, 60); return x.toDataURL("image/png").split(",")[1]; }, color), "base64") });
  await page.clock.setFixedTime(NOW);
  watch(page, label, base, problems);
  console.log("手機版（網站）：" + label);
  await page.goto(base);
  await ready(page);
  await page.evaluate(() => { DaybookStore.setPref("started", ""); DaybookStore.setPref("skip-note", "1"); });
  await page.evaluate(() => { const S = DaybookStore; return S.save([DaybookCore.makeTodo({ text: "丙", date: "" }, S.ctx())]).then(() => 0); });
  await page.waitForSelector(".starter .look-opt");
  eq(label + "：第一次用可以選三種樣子", await texts(page, ".starter .look-opt"), ["水晶", "筆記本", "可愛風"]);
  await until(page, () => getComputedStyle(document.getElementById("fab")).pointerEvents === "none");
  ok(label + "：第一次用的三步在畫面上時，「＋」不擋著", true);
  await page.click('.starter .look-opt[data-v="book"]');
  eq(label + "：點了馬上換", [await page.getAttribute("html", "data-look"), await page.locator(".hero").count()], ["book", 0]);
  await page.click('.starter .look-opt[data-v="gem"]');
  await page.waitForSelector(".hero .moire");
  await shot(page, kind + "-水晶-第一次");
  await page.click('.starter button:has-text("開始用")');
  await page.waitForSelector(".deck");
  await goto(page, base, "#/samples");
  await page.click('.blank button:has-text("寫第一筆")');
  eq(label + "：空的樣品頁帶著 # 開始寫", await page.inputValue(".dialog textarea"), "#");
  await page.keyboard.type("A012 量到超導");
  await page.click('.dialog button:has-text("記下來")');
  await page.waitForSelector(".row.sample .cover.own .cry path");
  const outline = (sel) => page.evaluate((q) => {              // 台階的輪廓：不管放多大、放哪裡
    const a = document.querySelector(q + " .cs-m").getAttribute("d").match(/-?\d+(\.\d+)?/g).map(Number), f = (v) => { const lo = Math.min(...v), hi = Math.max(...v); return v.map((n) => (n - lo) / (hi - lo)); };
    return f(a.filter((_, i) => !(i % 2))).concat(f(a.filter((_, i) => i % 2)));
  }, sel);
  const cov = await outline(".row.sample .cover.own"), inBox = await page.evaluate(() => { const c = document.querySelector(".cover.own").getBoundingClientRect(), p = document.querySelector(".cover.own .cs-m").getBoundingClientRect(); return p.left >= c.left && p.right <= c.right && p.top >= c.top && p.bottom <= c.bottom; });
  await shot(page, kind + "-水晶-樣品封面");
  await page.click(".row.sample");
  await until(page, () => (document.querySelector(".sheet-head .title") || {}).textContent === "#A012" && !!document.querySelector(".head-art .cs-m"));      // 等換到那一頁：總覽的頁首也有圖
  const top_ = await outline(".head-art");
  ok(label + "：沒有照片的樣品，封面整塊看得到，和點進去的頁首是同一塊薄片", inBox && cov.length === top_.length && cov.every((v, i) => Math.abs(v - top_[i]) < .03), [inBox, cov, top_]);

  await goto(page, base, "#/day");
  await addTodo(page, "甲");
  await addTodo(page, "乙");
  await page.waitForSelector(".deck");
  eq(label + "：圓環", await page.textContent(".ring b"), "0/2");
  await page.click('.row.todo:has-text("甲") .check');
  await until(page, () => document.querySelector(".ring b").textContent === "1/2");
  eq(label + "：這一週七根，今天那根一半", await page.evaluate(() => [document.querySelectorAll(".bar").length, document.querySelector(".bar.now .fill").style.height, document.querySelectorAll(".bar .fill").length]), [7, "50%", 7]);
  await page.click(".gem >> nth=0");
  await page.waitForSelector(".dialog");
  ok(label + "：「加待辦」打開待辦", await page.evaluate(() => /待辦/.test(document.querySelector('.dialog .seg button[aria-pressed="true"]').textContent)));
  await page.keyboard.press("Escape");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click('.gem:has-text("拍照")')]);
  ok(label + "：「拍照」直接開相機或相簿", !!chooser);
  await page.keyboard.press("Escape");
  await page.waitForSelector(".dialog", { state: "detached" });
  eq(label + "：今天沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-水晶-今天");
  await page.click(".bar >> nth=0");
  await until(page, () => /#\/day\/2036-03-10/.test(location.hash));
  await until(page, () => (document.querySelector(".date-num") || {}).textContent === "3/10");      // 等畫面換了，不只是網址
  eq(label + "：點星期一就到那一天，圓鈕只有今天有", [await page.locator(".gems").count(), (await page.textContent(".date-num"))], [0, "3/10"]);

  // 自己的圖片：整套顏色跟著它
  const colour = () => page.evaluate(() => { const s = getComputedStyle(document.documentElement); return ["--margin", "--h1", "--g1"].map((k) => s.getPropertyValue(k).trim()); });
  const before = await colour();
  await goto(page, base, "#/settings");
  await page.setInputFiles('input[data-pick="all"]', [await picture(page, "#1f7a4d", "森林.png")]);
  await page.waitForSelector('.chip[data-v="pic"][aria-pressed="true"]');
  await until(page, () => document.documentElement.dataset.tone === "pic");
  const after = await colour();
  ok(label + "：綠的圖，整套變綠", after.every((c, i) => c !== before[i] && parseInt(c.slice(3, 5), 16) > parseInt(c.slice(1, 3), 16)), after);
  await shown(page, "#bg img");
  await goto(page, base, "#/day");
  await page.waitForSelector(".hero.thru");
  eq(label + "：有圖片時沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-水晶-圖片");
  await page.reload();
  await ready(page);
  eq(label + "：下次打開還是那套顏色", await colour(), after);
  await goto(page, base, "#/settings");
  await page.click('#album .pick-row:has-text("先不要") .chip:text-is("先不要")');
  await until(page, () => document.documentElement.dataset.tone === "red");
  eq(label + "：先不要背景，就回到原本的顏色", await colour(), before);

  // 示範裡也能換圖，關掉就沒有
  await page.goto(base + "?demo#/settings");
  await ready(page);
  await page.setInputFiles('input[data-pick="all"]', [await picture(page, "#204a9c", "海.png")]);
  await until(page, () => document.documentElement.dataset.tone === "pic");
  await page.goto(base + "#/day");
  await page.reload();
  await ready(page);
  eq(label + "：示範換的圖沒有動到自己的", await page.getAttribute("html", "data-tone"), "red");
  eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
  await ctx.close();
}

/** v0.3.0：照片、範本、多選、背景、備份提醒。 */
const PNG = (page, w, h) => page.evaluate(([w, h]) => {           // 測試用的圖：在頁面裡畫（漸層＋字），不放圖檔進 repo
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d"), k = g.createLinearGradient(0, 0, w, h);
  k.addColorStop(0, "#3b6ea8"); k.addColorStop(1, "#f2c36b"); g.fillStyle = k; g.fillRect(0, 0, w, h);
  g.fillStyle = "#fff"; g.font = (h / 5) + "px sans-serif"; g.fillText("20 µm", w * .1, h * .8);
  return c.toDataURL("image/png").split(",")[1];
}, [w, h]).then((b) => ({ name: "flake.png", mimeType: "image/png", buffer: Buffer.from(b, "base64") }));
const shown = (page, sel) => until(page, (s) => { const l = [...document.querySelectorAll(s)]; return l.length && l.every((i) => i.complete && i.naturalWidth); }, sel);

/** 上鎖的空間（v0.37.0）：設定、救援碼、加一筆、鎖回去、解鎖、複製、自動上鎖、用救援碼重設；存檔裡只有密文。全部是編的字。 */
async function vaultFlow(kind, browser, base) {
  for (const v of [{ name: "手機", w: 390, h: 844, touch: true }, { name: "電腦", w: 1280, h: 860, touch: false }]) {
    const label = kind + " " + v.name + " 上鎖的空間";
    console.log("網站：" + label);
    const problems = [];
    const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: v.touch ? 2 : 1, hasTouch: v.touch, isMobile: v.touch, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.addInitScript(() => { window.__clip = []; try { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t) => { window.__clip.push(t); return Promise.resolve(); } } }); } catch (e) { /* 這個瀏覽器不給換：複製那幾項會說 */ } });
    await page.goto(base);
    await ready(page);
    const tapOn = (sel) => v.touch ? page.tap(sel) : page.click(sel);
    const PASS = "made-up orange tractor 58", SECRET = "Zx9-made-up-PIN-4471", NAME = "made-up evaporator login", NOTE = "編的備註：星期三換靶";
    const stored = () => page.evaluate(() => JSON.stringify(Object.keys(DaybookStore.map).map((k) => DaybookStore.map[k])));
    const msg = () => page.locator("[data-vault-msg]").textContent();
    await goto(page, base, "#/book");
    await page.waitForSelector("[data-vault-open]");
    ok(label + "：記事本最上面有「上鎖的空間」", /放密碼、門禁碼/.test(await page.locator("[data-vault-open]").textContent()));
    await tapOn("[data-vault-open]");
    await page.waitForSelector("[data-vault-set]");
    // 設定：太短、兩次不一樣都不收
    await page.fill('[data-vault-in="p1"]', "short");
    await page.fill('[data-vault-in="p2"]', "short");
    await tapOn("[data-vault-set]");
    await page.waitForSelector("[data-vault-msg]");
    ok(label + "：解鎖密碼太短不收，說原因", /至少要 12 個字/.test(await msg()));
    await page.fill('[data-vault-in="p1"]', PASS);
    await page.fill('[data-vault-in="p2"]', PASS + "x");
    await tapOn("[data-vault-set]");
    await until(page, () => /兩次打的不一樣/.test((document.querySelector("[data-vault-msg]") || {}).textContent || ""));
    ok(label + "：打密碼的格子是遮起來的，而且不會讓瀏覽器問要不要記住", await page.evaluate(() => [].every.call(document.querySelectorAll('[data-vault-in="p1"], [data-vault-in="p2"]'), (e) => (e.type === "password" || e.classList.contains("secret")) && e.getAttribute("autocomplete") === "off" && !e.closest("form"))));
    await page.waitForTimeout(260);
    eq(label + "：設定的畫面沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-上鎖的空間-設定");
    await page.fill('[data-vault-in="p2"]', PASS);
    await tapOn("[data-vault-set]");
    await page.waitForSelector("[data-vault-code]", { timeout: 60000 });
    const code = await page.locator("[data-vault-code]").textContent();
    ok(label + "：設定好給一組救援碼，要勾「抄好了」才能進去", /^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/.test(code) && await page.locator("[data-vault-go]").isDisabled(), code.length + "");
    await page.locator("[data-vault-wrote]").check();
    await tapOn("[data-vault-go]");
    await page.waitForSelector("[data-vault-add]");
    // 加一筆
    await tapOn("[data-vault-add]");
    await page.fill('[data-vault-in="n"]', NAME);
    await page.fill('[data-vault-in="u"]', "made-up-user");
    await page.fill('[data-vault-in="p"]', SECRET);
    await page.fill('[data-vault-in="m"]', NOTE);
    ok(label + "：密碼那一格預設遮著，按「顯示」才看得到", await page.evaluate(() => { const e = document.querySelector('[data-vault-in="p"]'); return e.type === "password" || e.classList.contains("secret"); }));
    await tapOn('[data-vault-see="p"]');
    await until(page, () => { const e = document.querySelector('[data-vault-in="p"]'); return e.type === "text" && !e.classList.contains("secret"); });
    eq(label + "：按了顯示，打的字還在", await page.inputValue('[data-vault-in="p"]'), SECRET);
    await tapOn("[data-vault-save]");
    await page.waitForSelector("[data-vault-item]");
    const raw1 = await stored();
    ok(label + "：存起來的每一筆裡都沒有名稱、帳號、密碼、備註、解鎖密碼、救援碼（只有密文）", [NAME, "made-up-user", SECRET, NOTE, "星期三", PASS, code, code.replace(/-/g, "")].every((t) => !raw1.includes(t)) && /dbv1:vlk[0-9a-z]{16}:/.test(raw1) && /dbk1:/.test(raw1), raw1.slice(0, 200));
    ok(label + "：瀏覽器自己的儲存空間裡也沒有（偏好、localStorage）", await page.evaluate(([a, b]) => { let all = ""; try { for (let i = 0; i < localStorage.length; i++) all += localStorage.getItem(localStorage.key(i)); for (let i = 0; i < sessionStorage.length; i++) all += sessionStorage.getItem(sessionStorage.key(i)); } catch (e) { /* 沒有也算 */ } return !all.includes(a) && !all.includes(b); }, [SECRET, PASS]));
    eq(label + "：剛存的那一筆展開著：名稱、帳號看得到，密碼遮著", [await page.locator("[data-vault-item] .title-line").textContent(), await page.locator("[data-vault-pass]").textContent()], [NAME, "••••••••"]);
    ok(label + "：畫面上找不到那組密碼（還沒按顯示）", !(await page.evaluate(() => document.body.textContent)).includes(SECRET));
    await tapOn("[data-vault-show]");
    await until(page, (t) => document.querySelector("[data-vault-pass]").textContent === t, SECRET);
    await page.waitForTimeout(260);
    eq(label + "：解鎖後的畫面沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-上鎖的空間");
    // 複製：30 秒後清掉剪貼簿
    await tapOn("[data-vault-copy]");
    await until(page, () => /複製好了/.test(document.getElementById("toast").textContent));
    const canClip = await page.evaluate(() => window.__clip.length > 0);
    if (canClip) {
      ok(label + "：複製密碼：提示裡沒有那組密碼", !(await page.locator("#toast").textContent()).includes(SECRET) && (await page.evaluate(() => window.__clip.slice(-1)[0])) === SECRET);
      await page.evaluate(() => { document.hasFocus = () => true; });
      await page.clock.fastForward(31000);
      await until(page, () => window.__clip.slice(-1)[0] === "" && /剪貼簿清掉了/.test(document.getElementById("toast").textContent));
      ok(label + "：30 秒後把剪貼簿清掉", true);
    }
    // 在別的地方都找不到
    await goto(page, base, "#/book");
    await page.waitForSelector("[data-vault-open]");
    ok(label + "：離開那一頁：記事本只說有幾筆，清單裡沒有那一頁", /1 筆，要解鎖密碼才看得到/.test(await page.locator("[data-vault-open]").textContent()) && !(await page.evaluate(() => document.body.textContent)).includes("上鎖的內容（請更新"));
    eq(label + "：平常的清單、搜尋都拿不到", await page.evaluate((n) => [DaybookStore.items().filter((i) => DaybookCore.isVault(i.id)).length, DaybookCore.search(DaybookStore.items(), "dbv1").length, DaybookCore.search(DaybookStore.items(), n).length], NAME), [0, 0, 0]);
    // 回來：已經鎖回去了；直接用那一筆的網址也只會到鎖著的畫面
    const vid = await page.evaluate(() => DaybookCore.vaultParts(DaybookStore.map).items[0].id);
    await goto(page, base, "#/book/" + vid);
    await page.waitForSelector("[data-vault-unlock]");
    ok(label + "：離開就鎖回去；拿那一筆的網址來開也只看到解鎖的畫面", !(await page.evaluate(() => document.body.textContent)).includes(NAME) && await page.locator("textarea").count() === 0);
    await page.fill('[data-vault-in="pass"]', "wrong made-up phrase 00");
    await tapOn("[data-vault-unlock]");
    await until(page, () => /解鎖密碼不對/.test((document.querySelector("[data-vault-msg]") || {}).textContent || ""));
    ok(label + "：密碼不對：打不開，畫面上還是沒有內容", await page.locator("[data-vault-item]").count() === 0);
    await page.fill('[data-vault-in="pass"]', PASS);
    await page.press('[data-vault-in="pass"]', "Enter");
    await page.waitForSelector("[data-vault-item]", { timeout: 60000 });
    await tapOn("[data-vault-item]");
    await page.waitForSelector("[data-vault-show]");
    await tapOn("[data-vault-show]");
    await until(page, (t) => document.querySelector("[data-vault-pass]").textContent === t, SECRET);
    ok(label + "：對的密碼（按 Enter 也可以）：解得開，內容和存的一樣", (await page.evaluate(() => document.querySelector(".vault-more").textContent)).includes(NOTE));
    // 5 分鐘沒動：自己鎖回去
    await page.clock.fastForward(5 * 60 * 1000 + 2000);
    await page.waitForSelector("[data-vault-unlock]");
    ok(label + "：5 分鐘沒動自己鎖回去，畫面上沒有內容了", !(await page.evaluate(() => document.querySelector("#main, main, body").textContent)).includes(SECRET) && /鎖回去了/.test(await page.locator("#toast").textContent()));
    // 用救援碼重設解鎖密碼（打小寫、不打橫線）
    const NEW = "another made-up canoe 3141";
    await tapOn("[data-vault-forgot]");
    await page.fill('[data-vault-in="code"]', "AAAAA-AAAAA-AAAAA-AAAAA");
    await page.fill('[data-vault-in="p1"]', NEW);
    await page.fill('[data-vault-in="p2"]', NEW);
    await tapOn("[data-vault-reset]");
    await until(page, () => /救援碼不對/.test((document.querySelector("[data-vault-msg]") || {}).textContent || ""));
    await page.fill('[data-vault-in="code"]', code.toLowerCase().replace(/-/g, ""));
    await tapOn("[data-vault-reset]");
    await page.waitForSelector("[data-vault-item]", { timeout: 60000 });
    ok(label + "：用救援碼重設：進得去，原本那一筆還在", (await page.locator("[data-vault-item] .title-line").textContent()) === NAME);
    await tapOn("[data-vault-lock]");
    await page.waitForSelector("[data-vault-unlock]");
    await page.fill('[data-vault-in="pass"]', PASS);
    await tapOn("[data-vault-unlock]");
    await until(page, () => /解鎖密碼不對/.test((document.querySelector("[data-vault-msg]") || {}).textContent || ""));
    await page.fill('[data-vault-in="pass"]', NEW);
    await tapOn("[data-vault-unlock]");
    await page.waitForSelector("[data-vault-item]", { timeout: 60000 });
    ok(label + "：舊的解鎖密碼不能用了，新的可以", true);
    // 改一筆、刪一筆
    await tapOn("[data-vault-item]");
    await tapOn("[data-vault-edit]");
    await page.fill('[data-vault-in="n"]', NAME + " v2");
    await tapOn("[data-vault-save]");
    await until(page, (t) => (document.querySelector("[data-vault-item] .title-line") || {}).textContent === t, NAME + " v2");
    await tapOn("[data-vault-del]");
    await tapOn(".dialog .btn.danger");
    await until(page, () => !document.querySelector("[data-vault-item]") && DaybookCore.vaultParts(DaybookStore.map).items.length === 0);
    ok(label + "：可以改、可以刪", true);
    // ---- v0.39.0：打到一半切到別的 App：鎖回去，字先加密放在記憶體；解鎖以後接著打
    const hide = (on) => page.evaluate((on) => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => on ? "hidden" : "visible" }); Object.defineProperty(document, "hidden", { configurable: true, get: () => on }); document.dispatchEvent(new Event("visibilitychange")); }, on);
    const HALF = "made-up half typed name", HP = "Hq3-made-up-half-8820";
    await tapOn("[data-vault-add]");
    await page.fill('[data-vault-in="n"]', HALF);
    await page.fill('[data-vault-in="p"]', HP);
    const before = await stored();
    await hide(true);
    await page.waitForSelector("[data-vault-unlock]");
    await hide(false);
    ok(label + "：打到一半切出去：一樣會鎖，畫面上沒有那些字，只說有一筆打到一半", await page.locator("[data-vault-draft]").count() === 1 && !(await page.evaluate(() => document.body.textContent + [...document.querySelectorAll("input,textarea")].map((e) => e.value).join())).includes(HALF));
    ok(label + "：打到一半的字沒有存進檔案、偏好、瀏覽器的儲存空間", (await stored()) === before && await page.evaluate((t) => { let all = ""; for (const st of [localStorage, sessionStorage]) for (let i = 0; i < st.length; i++) all += st.getItem(st.key(i)); return !all.includes(t[0]) && !all.includes(t[1]); }, [HALF, HP]));
    await page.fill('[data-vault-in="pass"]', NEW);
    await tapOn("[data-vault-unlock]");
    await page.waitForSelector("[data-vault-save]", { timeout: 60000 });
    eq(label + "：解鎖以後接著打：字都在，密碼還是遮著", [await page.inputValue('[data-vault-in="n"]'), await page.inputValue('[data-vault-in="p"]'), await page.evaluate(() => { const e = document.querySelector('[data-vault-in="p"]'); return e.type === "password" || e.classList.contains("secret"); })], [HALF, HP, true]);
    await tapOn("[data-vault-save]");
    await page.waitForSelector("[data-vault-item]");
    ok(label + "：存起來以後就不再提打到一半的", !(await stored()).includes(HALF));
    // ---- v0.40.0：八筆以上才有「找名稱或帳號」；只找解開的，鎖回去就清掉
    eq(label + "：只有幾筆的時候沒有搜尋", await page.locator("[data-vault-q]").count(), 0);
    await page.evaluate(async () => {                       // 直接用同一把鑰匙加七筆（編的）
      const C = DaybookCore, S = DaybookStore, V = DaybookVault, kid = C.vaultParts(S.map).keys[0];
      const key = await V.open(kid.text, "another made-up canoe 3141"), made = [];
      for (let i = 1; i <= 7; i++) { const id = C.vaultNewId(); made.push(C.makeVaultItem(id, await V.seal(key, kid.id, id, { n: i === 4 ? "編的門禁 D4" : "made-up box " + i, u: i === 5 ? "Special-User" : "", p: "pp-" + i, m: "note" + i }), S.ctx())); }
      await S.save(made);
    });
    await page.waitForSelector("[data-vault-q]");
    const seen = () => page.evaluate(() => [...document.querySelectorAll("[data-vault-item]")].filter((e) => e.offsetParent).map((e) => e.querySelector(".title-line").textContent));
    eq(label + "：八筆以上有搜尋，一開始全部都在", (await seen()).length, 8);
    await page.fill("[data-vault-q]", "門禁");
    eq(label + "：找名稱（中文）", await seen(), ["編的門禁 D4"]);
    await page.fill("[data-vault-q]", "special");
    eq(label + "：找帳號，大小寫都可以", await seen(), ["made-up box 5"]);
    await page.fill("[data-vault-q]", "pp-3");
    ok(label + "：密碼、備註不會被搜尋到，而且說只找名稱和帳號", (await seen()).length === 0 && await page.locator("[data-vault-none]").isVisible());
    await page.waitForTimeout(260);
    eq(label + "：搜尋的畫面沒有超出畫面", await overflow(page), []);
    await page.fill("[data-vault-q]", "box");
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-上鎖的空間-搜尋");
    await hide(true); await page.waitForSelector("[data-vault-unlock]"); await hide(false);
    await page.fill('[data-vault-in="pass"]', NEW);
    await tapOn("[data-vault-unlock]");
    await page.waitForSelector("[data-vault-q]", { timeout: 60000 });
    eq(label + "：鎖回去以後，搜尋打的字也清掉了", await page.inputValue("[data-vault-q]"), "");
    await page.evaluate(() => { const C = DaybookCore, S = DaybookStore; return S.save(C.vaultParts(S.map).items.slice(0, 7).map((i) => C.remove(i, S.ctx()))); });
    await until(page, () => !document.querySelector("[data-vault-q]"));
    // 什麼都沒打就切出去：不用留
    await tapOn("[data-vault-add]");
    await hide(true);
    await page.waitForSelector("[data-vault-unlock]");
    await hide(false);
    eq(label + "：什麼都沒打就不會說有打到一半的", await page.locator("[data-vault-draft]").count(), 0);
    await page.fill('[data-vault-in="pass"]', NEW);
    await tapOn("[data-vault-unlock]");
    await page.waitForSelector("[data-vault-item]", { timeout: 60000 });
    // 切到別的地方（畫面藏起來）就鎖
    await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
    await page.waitForSelector("[data-vault-unlock]");
    ok(label + "：切到別的 App（畫面藏起來）就鎖回去", true);
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

async function photoFlow(kind, browser, base) {
  const label = kind + " 照片和範本";
  console.log("手機版（網站）：" + label);
  const problems = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: "zh-TW", timezoneId: "Asia/Taipei" });
  const page = await ctx.newPage();
  watch(page, label, base, problems);
  await page.clock.install({ time: NOW });
  await page.goto(base);
  await ready(page);
  const big = await PNG(page, 3200, 2000), tall = await PNG(page, 300, 900);

  // 照片：選兩張、拿掉一張、存、看大圖、重新整理還在
  await page.setInputFiles('.composer input[accept="image/*"]', [big, tall]);
  await until(page, () => document.querySelectorAll(".composer .held").length === 2);
  await page.click('.composer .held:nth-child(2) .drop');
  eq(label + "：可以拿掉一張", await page.locator(".composer .held").count(), 1);
  await page.fill('[data-keep="day-note"]', "#A012 的 flake");
  await page.setInputFiles('.composer input[accept="image/*"]', [tall]);
  await until(page, () => document.querySelectorAll(".composer .held").length === 2);
  await page.click('button:has-text("記下來")');
  await until(page, () => document.querySelectorAll(".row.note .thumb").length === 2);
  await shown(page, ".row.note .thumb img");
  eq(label + "：存完以後，寫的地方清空", [await page.inputValue('[data-keep="day-note"]'), await page.locator(".composer .held").count()], ["", 0]);
  const size = await page.evaluate(() => DaybookStore.pic(DaybookStore.items().find((i) => i.pics).pics[0]).then((b) => createImageBitmap(b).then((m) => [m.width, m.height, b.type, b.size < 900000])));
  eq(label + "：照片縮到長邊 1600、轉成 JPEG", size, [1600, 1000, "image/jpeg", true]);
  await page.click(".row.note .thumb");
  await page.waitForSelector(".viewer");
  await shown(page, ".viewer img");
  eq(label + "：看照片不會打開修改視窗", await page.locator(".dialog").count(), 1);
  await page.waitForTimeout(260);
  eq(label + "：看照片沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-看照片");
  await page.click('.viewer button[aria-label="下一張"]');
  await until(page, () => { const i = document.querySelector(".viewer img"); return i.complete && i.naturalHeight === 900; });
  ok(label + "：看下一張", true);
  await page.click('.viewer button:has-text("關閉")');

  // 只有照片、沒有字也可以記
  await page.setInputFiles('.composer input[accept="image/*"]', [tall]);
  await until(page, () => document.querySelectorAll(".composer .held").length === 1);
  await page.click('button:has-text("記下來")');
  await until(page, () => document.querySelectorAll(".row.note").length === 2);
  await page.setInputFiles('.composer input[accept="image/*"]', [{ name: "x.tif", mimeType: "image/tiff", buffer: Buffer.from("not an image") }]);
  await until(page, () => /TIFF/.test(document.getElementById("toast").textContent));
  ok(label + "：看不懂的圖會說原因", true);
  await page.reload();
  await ready(page);
  await shown(page, ".row.note .thumb img");
  eq(label + "：重新整理後照片還在", await page.locator(".row.note .thumb").count(), 3);

  // 範本
  await page.fill('[data-keep="day-note"]', "先寫一句");
  await page.click('.composer button[aria-label="日誌範本"]');
  await page.click('.tpl > button:has-text("RIE")');
  const ta = await page.$eval('[data-keep="day-note"]', (el) => [el.value.split("\n")[0], el.value.split("\n")[1], el.value.slice(0, el.selectionStart).split("\n").length, document.activeElement === el]);
  eq(label + "：範本接在寫的字後面，游標停在第一個要填的地方", ta, ["先寫一句", "RIE #", 2, true]);
  await page.waitForTimeout(500);
  eq(label + "：游標沒有被拉到最後", await page.$eval('[data-keep="day-note"]', (el) => el.value.slice(0, el.selectionStart).split("\n").length), 2);
  eq(label + "：種類自動換成實驗", await page.textContent('.composer .chip[aria-pressed="true"]'), "實驗");
  await shot(page, kind + "-範本");
  await page.click('button:has-text("記下來")');
  await until(page, () => document.querySelectorAll(".row.note").length === 3);
  await page.click('.composer button[aria-label="日誌範本"]');
  await page.click('.tpl:has-text("蒸鍍") button:has-text("修改")');
  await page.waitForSelector(".page-text");
  await page.fill(".page-text", "蒸鍍 #\n材料：\n角度：");
  await until(page, () => /已儲存/.test(document.querySelector(".saved").textContent));
  await goto(page, base, "#/day");
  await page.click('.composer button[aria-label="日誌範本"]');
  await page.waitForSelector(".tpl");
  eq(label + "：改過的蓋掉內建的，不會有兩個", await page.locator('.tpl:has-text("蒸鍍")').count(), 1);
  await page.click('.tpl > button:has-text("蒸鍍")');
  ok(label + "：用的是改過的", (await page.inputValue('[data-keep="day-note"]')).includes("角度："));
  await page.fill('[data-keep="day-note"]', "");

  // 多選：長按、改日期、復原、完成、刪除
  for (const t of ["甲", "乙", "丙"]) await addTodo(page, t);
  const press = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); document.querySelector(s).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch", isPrimary: true, pointerId: 3, clientX: r.left + 90, clientY: r.top + 20 })); }, sel);
  await press(await row(page, "甲"));
  await page.clock.runFor(600);
  await until(page, () => !document.getElementById("selbar").hidden);
  await page.click(await row(page, "丙"));
  eq(label + "：長按進入多選，再點一項", (await page.textContent("#selbar .n")), "選了 2 項");
  eq(label + "：多選時沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-多選");
  await page.click('#selbar button:has-text("改日期")');
  await page.click('.dialog .chip:has-text("明天")');
  await page.click('.dialog button:has-text("改日期")');
  await until(page, () => document.querySelectorAll(".row.todo").length === 1);
  await page.click('#toast button:has-text("復原")');
  await until(page, () => document.querySelectorAll(".row.todo").length === 3);
  ok(label + "：一次改日期、一次復原", true);
  await goto(page, base, "#/todos");
  await page.click('.head-tools button:has-text("選取")');
  await page.click(await row(page, "甲"));
  await page.click(await row(page, "乙"));
  await page.click('#selbar button:has-text("完成")');
  await until(page, () => document.querySelectorAll(".row.todo").length === 1);
  await page.click('#toast button:has-text("復原")');
  await until(page, () => document.querySelectorAll(".row.todo").length === 3);
  await page.click('.head-tools button:has-text("選取")');
  await page.click(await row(page, "甲"));
  await page.click('#selbar button:has-text("刪除")');
  await until(page, () => document.querySelectorAll(".row.todo").length === 2);
  eq(label + "：做完動作就離開多選", await page.isVisible("#selbar"), false);

  // 背景圖片
  await goto(page, base, "#/settings");
  await page.setInputFiles('input[data-pick="all"]', [big]);
  await page.waitForSelector('input[aria-label="卡片透明度"]');
  await shown(page, "#bg img");
  await page.$eval('input[aria-label="卡片透明度"]', (el) => { el.value = "60"; el.dispatchEvent(new Event("input")); el.dispatchEvent(new Event("change")); });
  await page.reload();
  await ready(page);
  await shown(page, "#bg img");
  ok(label + "：背景和卡片透明度下次還在", /, 0\.6\)$/.test(await page.evaluate(() => document.documentElement.style.getPropertyValue("--see"))));
  await goto(page, base, "#/day");
  eq(label + "：有背景時沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-背景");

  await page.setInputFiles('.composer input[data-files]', [{ name: "手冊.txt", mimeType: "text/plain", buffer: Buffer.from("自己編的手冊") }]);
  await addNote(page, "附了手冊");
  await page.waitForSelector('.row.note .file:has-text("手冊.txt")');

  // 備份提醒；備份檔帶著照片搬到另一台
  eq(label + "：剛開始用不提醒", await page.locator("#nav a.due").count(), 0);
  await page.clock.setFixedTime(new Date(NOW.getTime() + 20 * 86400000));
  await page.reload();
  await ready(page);
  eq(label + "：太久沒備份，設定上有紅點", await page.locator("#nav a.due").count(), 1);
  await goto(page, base, "#/settings");
  await page.waitForSelector(".due-say");
  await page.evaluate(() => document.getElementById("backup").scrollIntoView());
  await shot(page, kind + "-備份提醒");
  const backupText = (all) => page.evaluate((all) => DaybookFiles.packable().then((p) => DaybookStore.exportBlob(all ? p.ids : [])).then((b) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsText(b); })), all);
  ok(label + "：平常的備份沒有附檔的內容", !("files" in JSON.parse(await backupText(false))));
  await page.click('button:has-text("匯出備份檔")');
  await page.waitForSelector('.dialog .check-line');
  ok(label + "：預設不勾，寫得出多大", !(await page.isChecked('.dialog .check-line input')) && /1 個，1 KB/.test(await page.textContent('.dialog .check-line')));
  await page.click('.dialog .check-line');
  ok(label + "：勾了會說沒有加密", await page.isVisible('.dialog .due-say'));
  eq(label + "：匯出的小視窗沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-備份附檔");
  await page.click('.dialog button:has-text("取消")');
  const text = await backupText(true);
  const data = JSON.parse(text);
  eq(label + "：勾了才有附檔", Object.values(data.files).map((b) => Buffer.from(b, "base64").toString("utf8")), ["自己編的手冊"]);
  eq(label + "：備份檔裡有照片", [data.format, Object.keys(data.pics).length], [15, 3]);
  await ctx.close();
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "zh-TW", timezoneId: "Asia/Taipei", acceptDownloads: true });
  const p2 = await ctx2.newPage();
  watch(p2, label + " 匯入", base, problems);
  await p2.clock.install({ time: NOW });
  await p2.goto(base);
  await ready(p2);
  await goto(p2, base, "#/settings");
  await p2.setInputFiles('input[aria-label="選備份檔"]', { name: "b.json", mimeType: "application/json", buffer: Buffer.from(text, "utf8") });
  await p2.waitForSelector("#toast:not([hidden])");
  await goto(p2, base, "#/day");
  await shown(p2, ".row.note .thumb img");
  eq(label + "：匯入後照片都在", await p2.locator(".row.note .thumb").count(), 3);
  await p2.click('.row.note .file:has-text("手冊.txt")');
  await p2.waitForSelector(".file-view pre");
  eq(label + "：匯入後附檔打得開", await p2.textContent(".file-view pre"), "自己編的手冊");
  await p2.click('.dialog button:has-text("關閉")');
  await shot(p2, kind + "-照片-電腦");
  await goto(p2, base, "#/settings");
  await p2.setInputFiles('input[aria-label="選備份檔"]', { name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await p2.waitForSelector('.dialog:has-text("這不是 Daybook 的備份檔")');
  ok(label + "：匯入不對的檔會說原因", true);
  eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
  await ctx2.close();
}

/** v0.5.0：提醒、標註照片、列印。 */
async function drawFlow(kind, browser, base) {
  const label = kind + " 提醒和標註";
  console.log("手機版（網站）：" + label);
  const problems = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: "zh-TW", timezoneId: "Asia/Taipei" });
  const page = await ctx.newPage();
  watch(page, label, base, problems);
  await page.clock.install({ time: NOW });
  await page.goto(base);
  await ready(page);

  await addTodo(page, "換液氮");
  await page.click((await row(page, "換液氮")) + " .body");
  await page.fill('input[aria-label="提醒時間"]', "10:01");
  await page.waitForTimeout(260);
  eq(label + "：修改視窗沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-提醒時間");
  await page.click('.dialog button:has-text("儲存")');
  await page.waitForSelector(".dialog", { state: "detached" });
  ok(label + "：待辦上看得到提醒時間", (await page.textContent(await row(page, "換液氮"))).includes("10:01"));
  await page.clock.runFor(100000);
  await until(page, () => /提醒.*換液氮/.test(document.getElementById("toast").textContent) && !document.getElementById("toast").hidden);
  ok(label + "：到時間畫面上會說", true);
  await page.click('#toast button:has-text("知道了")');
  await page.clock.runFor(60000);
  eq(label + "：只說一次", await page.isVisible("#toast"), false);
  const says = (t) => page.evaluate((x) => { const e = document.getElementById("toast"); return !e.hidden && e.textContent.includes("提醒") && e.textContent.includes(x) ? e.textContent : ""; }, t);
  await page.reload();
  await ready(page);
  await page.clock.runFor(60000);
  eq(label + "：App 重開也不會再說一次", await says("換液氮"), "");
  await page.evaluate((d) => { const S = DaybookStore, C = DaybookCore; return S.save([C.makeEvent({ text: "組會", date: d, at: "10:20" }, S.ctx()), C.makeEvent({ text: "不用說的", date: d, at: "10:18", rem: -1 }, S.ctx())]).then(() => 0); }, TODAY);
  await page.clock.runFor(120000);
  eq(label + "：行程還沒到提早的時間就不說", await says("組會"), "");
  await page.clock.runFor(300000);
  await until(page, () => /提醒.*組會.*10:20，還有 (10|9) 分鐘/.test(document.getElementById("toast").textContent) && !document.getElementById("toast").hidden);
  ok(label + "：行程提早 10 分鐘說，不用提醒的不說", !(await page.textContent("#toast")).includes("不用說的"), await page.textContent("#toast"));
  await goto(page, base, "#/monthly");
  await page.click('#toast button:has-text("知道了")');
  eq(label + "：在別頁按「知道了」只收起來，不會被帶走", [await page.evaluate(() => location.hash), await page.isVisible("#toast")], ["#/monthly", false]);
  await goto(page, base, "#/day");
  await page.clock.runFor(660000);
  eq(label + "：開始的時候不會再說一次", await says("組會"), "");
  await page.evaluate(() => DaybookStore.save(DaybookStore.items().filter((x) => x.t === "event").map((x) => DaybookCore.remove(x, DaybookStore.ctx()))).then(() => 0));
  await page.click((await row(page, "換液氮")) + " .body");
  await page.click('.dialog .chip:has-text("沒排日期")');
  eq(label + "：沒有日期就不能設提醒", await page.isDisabled('input[aria-label="提醒時間"]'), true);
  await page.click('.dialog button:has-text("取消")');

  // 標註：箭頭、圈、字；存成新的一張，原圖還在
  await page.setInputFiles('.composer input[accept="image/*"]', [await PNG(page, 1200, 800)]);
  await until(page, () => document.querySelectorAll(".composer .held").length === 1);
  await addNote(page, "要標的 flake");
  await shown(page, ".row.note .thumb img");
  await page.click(".row.note .thumb");
  await shown(page, ".viewer img");
  await page.click('.viewer button:has-text("標註")');
  await until(page, () => { const c = document.querySelector(".draw canvas"); return c && c.width === 1200; });
  eq(label + "：還沒畫不能存", await page.isDisabled('.draw button:has-text("儲存")'), true);
  const stroke = (x1, y1, x2, y2) => page.evaluate((p) => {
    const c = document.querySelector(".draw canvas"), r = c.getBoundingClientRect();
    const send = (t, x, y) => c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: "touch", clientX: r.left + r.width * x, clientY: r.top + r.height * y }));
    send("pointerdown", p[0], p[1]); for (let k = 1; k <= 5; k++) send("pointermove", p[0] + (p[2] - p[0]) * k / 5, p[1] + (p[3] - p[1]) * k / 5); send("pointerup", p[2], p[3]);
  }, [x1, y1, x2, y2]);
  await stroke(.15, .2, .45, .45);
  await page.click('.draw button:has-text("圈")');
  await page.click('.draw button[aria-label="黃"]');
  await stroke(.42, .4, .68, .75);
  await page.click('.draw button:has-text("字")');
  await stroke(.62, .25, .62, .25);
  await page.fill(".draw-text input", "這一片");
  await page.click('.draw button:has-text("放上去")');
  await page.waitForTimeout(260);
  ok(label + "：標註的畫面沒有超出去", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".draw *")].every((e) => { const r = e.getBoundingClientRect(); return !r.width || (r.left >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1); })));
  await shot(page, kind + "-標註");
  await page.click('.draw button:has-text("儲存")');
  await until(page, () => document.querySelectorAll(".row.note .thumb").length === 2);
  const px = await page.evaluate(() => {
    const ids = DaybookStore.items().find((i) => i.pics).pics;
    return Promise.all(ids.map((id) => DaybookStore.pic(id).then((b) => createImageBitmap(b)).then((m) => { const c = document.createElement("canvas"); c.width = m.width; c.height = m.height; const g = c.getContext("2d"); g.drawImage(m, 0, 0); return [m.width, ...g.getImageData(180, 160, 1, 1).data.slice(0, 3)]; })));
  });
  ok(label + "：新的那張有箭頭，原圖沒有被改", px[0][0] === 1200 && px[1][0] === 1200 && px[1][1] > px[0][1] + 60 && px[1][3] < px[0][3], px);
  eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
  await ctx.close();
}

/** v0.46.0：打到一半的字，App 被關掉再打開還在（只留在這台裝置）；存了就沒有了。 */
/** 步驟裡寫的時間點一下就倒數（v0.46.0）。 */
async function countFlow(kind, browser, base) {
  for (const size of [{ name: "手機", w: 390, h: 844, touch: true }, { name: "窄手機", w: 320, h: 640, touch: true }, { name: "電腦", w: 1280, h: 860, touch: false }]) {
    const label = kind + " 步驟倒數（" + size.name + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, hasTouch: size.touch, isMobile: size.touch, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    await ctx.addInitScript(() => Object.defineProperty(navigator, "platform", { get: () => "Linux" }));      // 這裡測的是 iPhone 以外的（iPhone 旁邊多一顆鈴，見 bellFlow）
    let page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(base);
    await ready(page);
    const id = await page.evaluate(() => { const S = DaybookStore, C = DaybookCore, it = C.makePage({ title: "旋塗", text: "1. 丙酮泡 5 分鐘\n2. 旋塗 4000 rpm 60 s，再烤 90 s\n3. 每 10 秒看一次\n4. 看有沒有氣泡" }, S.ctx()); return S.save([it]).then(() => it.id); });
    const seen = (e) => e.map((x) => [...x.childNodes].filter((n) => !(n.classList && n.classList.contains("sr"))).map((n) => n.textContent).join(""));      // 看得到的字（不算只給朗讀的）
    const pills = () => page.$$eval(".timers > *", seen), chips = () => page.$$eval(".timer-chip", seen);
    const pass = async (secs) => { await page.clock.runFor(secs * 1000); };
    await goto(page, base, "#/book/" + id);
    await page.waitForSelector(".timer-chip");
    eq(label + "：寫了時間的步驟才有，「每 10 秒」不算", await chips(), ["5:00", "1:00", "1:30"]);
    await page.click(".timer-chip >> nth=1");
    await pass(30.3);
    eq(label + "：點了就開始數，步驟上也看得到", [await pills(), await chips()], [["0:30"], ["5:00", "0:30", "1:30"]]);
    eq(label + "：不是 iPhone 就沒有鈴", await page.locator(".timer-bell").count(), 0);
    eq(label + "：點時間不會把那一步打勾", await page.locator('.step-no[aria-checked="true"]').count(), 0);
    eq(label + "：數的時候沒有超出畫面", await overflow(page), []);
    await goto(page, base, "#/day");
    ok(label + "：換到別頁還在數，看得出是哪一步", /^0:\d\d旋塗 4000 rpm 60 s，再烤 90 s$/.test((await pills())[0]), await pills());
    if (size.touch) ok(label + "：不會蓋住「＋」", await page.evaluate(() => { const a = document.querySelector(".timers").getBoundingClientRect(), b = document.getElementById("fab").getBoundingClientRect(); return document.getElementById("fab").hidden || a.right <= b.left || a.bottom <= b.top; }));

    // App 被收掉再打開：接著數（記的是什麼時候到）
    await page.close();
    page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: new Date(NOW.getTime() + 50000) });
    await page.goto(base);
    await ready(page);
    await until(page, () => /0:(10|0\d)旋塗/.test((document.querySelector(".timers") || { textContent: "" }).textContent));
    ok(label + "：關掉再打開接著數", true);
    await page.click("button.timer");
    await page.waitForSelector(".timer-big");
    await settled(page);
    eq(label + "：倒數的視窗沒有超出畫面", await overflow(page), []);
    await pass(12);
    eq(label + "：開著視窗時到了，視窗和提示都說", [await page.textContent(".timer-big"), /時間到：旋塗/.test(await page.textContent("#toast"))], ["時間到", true]);
    await page.click('.dialog .btn:has-text("關起來")');
    ok(label + "：到了就說時間到，不會說兩次", /^時間到旋塗 .*再 1 分鐘知道了做完，下一步$/.test((await pills())[0]) && await page.evaluate(() => document.getElementById("toast").hidden), await pills());
    await settled(page);
    eq(label + "：時間到的時候沒有超出畫面", await overflow(page), []);
    ok(label + "：三顆按鈕都按得到", await page.evaluate(() => [...document.querySelectorAll(".timer.done .btn")].every((b) => { const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && b.contains(e); })));
    await shot(page, kind + "-倒數-" + size.name);
    await pass(65);
    ok(label + "：看得到過了多久", /時間到 \+1:\d\d/.test((await pills())[0]), await pills());
    eq(label + "：過了一陣子也沒有超出畫面", await overflow(page), []);
    await page.click('.timer.done .btn:has-text("再 1 分鐘")');
    await pass(1.2);
    ok(label + "：再 1 分鐘", /^0:59/.test((await pills())[0]), await pills());
    await page.click("button.timer");
    await page.click('.dialog .btn:has-text("停掉")');
    eq(label + "：停掉就沒有了，存的也清掉", [await page.locator(".timers > *").count(), await page.evaluate(() => DaybookStore.getPref("count0", ""))], [0, ""]);

    // 時間到 → 「做完，下一步」：在別頁按也會過去，那一步打勾，下一步看得到
    const ticked = () => page.$$eval(".step-no", (e) => e.map((x) => x.getAttribute("aria-checked") === "true" ? 1 : 0).join(""));
    await goto(page, base, "#/book/" + id);
    await page.click(".timer-chip >> nth=1");
    await goto(page, base, "#/day");
    await pass(61);
    await page.click(".timer.done [data-next]");
    await page.waitForSelector(".steps-list li.next");
    eq(label + "：做完就打勾、收起來，下一步是後面那一步", [await ticked(), await page.locator(".timers > *").count(), await page.evaluate(() => [...document.querySelectorAll(".steps-list li")].findIndex((x) => x.classList.contains("next"))), await page.evaluate(() => location.hash)], ["0100", 0, 2, "#/book/" + id]);
    ok(label + "：下一步在畫面裡", await page.evaluate(() => { const r = document.querySelector(".steps-list li.next").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
    await page.click(".timer-chip >> nth=0");
    await pass(301);
    eq(label + "：就在那一頁也有", await page.textContent(".timer.done [data-next]"), "做完，下一步");
    await page.click(".step-no >> nth=0");
    eq(label + "：自己打勾的話，到了的那一個跟著收起來", [await ticked(), await page.locator(".timers > *").count()], ["1100", 0]);
    const one = await page.evaluate(() => { const S = DaybookStore, C = DaybookCore, it = C.makePage({ title: "一步", text: "1. 等 10 秒" }, S.ctx()); return S.save([it]).then(() => it.id); });
    await goto(page, base, "#/book/" + one);
    await page.click(".timer-chip");
    await pass(11);
    eq(label + "：最後一步", await page.textContent(".timer.done [data-next]"), "做完了");
    await page.click(".timer.done [data-next]");
    await until(page, () => /全部做完了/.test((document.querySelector(".run-line") || { textContent: "" }).textContent));
    eq(label + "：全部做完", [await ticked(), await page.locator(".timers > *").count()], ["1", 0]);
    await page.click('.run .btn:has-text("從頭")');
    await page.click(".timer-chip");
    await page.evaluate((id) => { const S = DaybookStore, C = DaybookCore; return S.save([C.edit(S.map[id], { text: "1. 改成別的，等 20 秒" }, S.ctx())]); }, one);
    await pass(11);
    eq(label + "：那一步後來改過了，不能替人打勾", [await page.locator(".timer.done [data-next]").count(), await page.textContent(".timer.done .btn.primary")], [0, "知道了"]);
    await page.click(".timer.done .btn.primary");
    await goto(page, base, "#/book/" + id);
    for (const n of [0, 1, 2]) await page.click(".timer-chip >> nth=" + n);
    eq(label + "：可以同時數三個", (await pills()).length, 3);
    ok(label + "：下面讓出三個的高度", (await page.evaluate(() => parseInt(getComputedStyle(document.getElementById("main")).paddingBottom, 10))) > 120);
    eq(label + "：最後一步捲得到、沒被蓋住", await page.evaluate(() => { window.scrollTo(0, 99999); const a = [...document.querySelectorAll(".steps-list li")].pop().getBoundingClientRect(), b = document.querySelector(".timers").getBoundingClientRect(); return a.bottom <= b.top || a.right <= b.left || b.right <= a.left; }), true);
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** iPhone：倒數交給系統的計時器（v0.47.0）。真的「捷徑」只有手機上有：這裡看網址對不對、出去的只有幾秒、畫面說得清楚。 */
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
/** 背景和頭像的照片（v0.51.0）：放很多張、每天換、只換今天、每頁各自選、調位置、刪掉；照片裡的拍攝地點要拿掉。照片都是用畫布畫的。 */
async function albumFlow(kind, browser, base) {
  for (const [w, h, touch, look, theme] of [[390, 844, true, "gem", "light"], [320, 640, true, "cute", "dark"], [1280, 860, false, "book", "light"]]) {
    const label = kind + " 背景和頭像（" + w + "、" + look + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, colorScheme: theme, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(base);
    await ready(page);
    await page.evaluate((l) => { DaybookStore.setPref("look", l); DaybookStore.setPref("started", "1"); }, look);
    const drawn = await page.evaluate(() => Promise.all([["#f7b26a", "#1b2a44"], ["#bfe3f5", "#2b6b45"], ["#ffd9e4", "#6b3550"], ["#20304f", "#f4e7b2"], ["#c8b6ff", "#33236b"], ["#a8e6cf", "#145a5a"]].map((k, i) => new Promise((done) => {
      const c = document.createElement("canvas"), g = c.getContext("2d"); c.width = i % 2 ? 900 : 1500; c.height = i % 2 ? 1500 : 900;
      const s = g.createLinearGradient(0, 0, 0, c.height); s.addColorStop(0, k[0]); s.addColorStop(1, k[1]); g.fillStyle = s; g.fillRect(0, 0, c.width, c.height); g.fillStyle = k[1]; g.beginPath(); g.arc(c.width / 2, c.height * .3, 160, 0, 7); g.fill();
      c.toBlob((b) => { const f = new FileReader(); f.onload = () => done(f.result.split(",")[1]); f.readAsDataURL(b); }, "image/jpeg", .9);
    }))));
    const secret = Buffer.from("Exif\0\0GPS 25.0330 121.5654 MadeUpPhone 9"), file = (i) => {        // 假裝是手機拍的：塞一段拍攝地點、手機型號
      const j = Buffer.from(drawn[i], "base64"), head = Buffer.from([0xff, 0xe1, 0, secret.length + 2]);
      return { name: "IMG_私人_" + i + ".jpg", mimeType: "image/jpeg", buffer: Buffer.concat([j.subarray(0, 2), head, secret, j.subarray(2)]) };
    };
    const cells = () => page.locator("#album > .album .cell").count(), bg = () => page.evaluate(() => { const b = document.getElementById("bg"); return b.hidden ? "" : (b.getAttribute("data-key") || "").split("|")[0]; });
    const shownBg = (not) => until(page, (not) => { const l = document.querySelectorAll("#bg img"), i = l[l.length - 1]; return i && i.complete && i.naturalWidth > 0 && (document.getElementById("bg").getAttribute("data-key") || "").split("|")[0] !== not; }, not || "");
    const faceUp = () => until(page, () => { const i = document.querySelector(".head-main > .av img"); return i && i.complete && i.naturalWidth > 0; });
    const day = async (n) => { await page.clock.setFixedTime(new Date(NOW.getTime() + n * 86400000)); await page.reload(); await ready(page); await until(page, () => DaybookAlbum.ready); };

    await goto(page, base, "#/settings");
    eq(label + "：沒放照片就什麼都沒有", [await page.locator(".av").count(), await page.isVisible("#bg"), await cells()], [0, false, 0]);
    // 只有一個地方放（v0.54.0）：照片一律當背景；想當頭像的點那一張換
    eq(label + "：只有一個放照片的地方", [await page.locator("#album .gather").count(), await page.locator("#album input[type=file]").count(), await page.getAttribute("#album input[type=file]", "accept")], [1, 1, "image/*,video/*"]);
    const zone = await page.evaluate(() => { const a = document.querySelector("#album .gather").getBoundingClientRect(), b = document.getElementById("album").getBoundingClientRect(); return [a.height >= 76, a.width > b.width * .8]; });
    eq(label + "：整塊都能點", zone, [true, true]);
    await page.setInputFiles('[data-pick="all"]', [0, 1, 2, 3, 4, 5].map(file));
    await until(page, () => document.querySelectorAll("#album > .album .cell").length === 6 && !document.querySelector('.gather[aria-disabled]'));
    eq(label + "：照片都直接當背景", await page.evaluate(() => DaybookAlbum.photos(DaybookAlbum.book).map((o) => [o.bg, o.av])), new Array(6).fill([1, 0]));
    ok(label + "：說放好幾張", /6 張當背景，放好了/.test(await page.innerText("#toast")));
    for (const i of [4, 5]) {
      await page.click("#album > .album .cell >> nth=" + i);
      await page.click('.dialog [data-as="av"]'); await page.click('.dialog [data-as="bg"]');
      await page.click('.dialog .btn:text-is("儲存")');
      await until(page, (n) => !document.querySelector(".dialog") && DaybookAlbum.pool(DaybookAlbum.book, "av").length === n, i - 3);
    }
    await until(page, () => document.querySelector(".head-main > .av"));
    await shownBg(); await faceUp();
    eq(label + "：顏色跟著照片", await page.getAttribute("html", "data-tone"), "pic");
    const stored = await page.evaluate(() => new Promise((done, bad) => { const r = indexedDB.open("daybook-art", 1); r.onerror = bad; r.onsuccess = () => { const q = r.result.transaction(["pics"]).objectStore("pics").getAll(); q.onsuccess = () => { const t = new TextDecoder("latin1"); r.result.close(); done(q.result.map((x) => [t.decode(x.full), t.decode(x.thumb)].map((s) => [s.length, /Exif|GPS|MadeUp/.test(s)]))); }; }; }));
    ok(label + "：拍攝地點、手機型號拿掉了；縮圖比較小", stored.length === 6 && stored.every(([a, b]) => !a[1] && !b[1] && b[0] < a[0]), stored);
    ok(label + "：清單不記檔名", !/IMG|私人/.test(await page.evaluate(() => JSON.stringify(DaybookAlbum.book))));
    ok(label + "：不進日誌的資料和備份檔", !(await page.evaluate(() => DaybookStore.exportBlob([]).then((b) => b.text()).then((t) => Object.keys(DaybookAlbum.book).some((k) => k.length > 5 && t.includes(k))))));
    eq(label + "：設定頁沒有超出畫面", await overflow(page), []);
    await page.evaluate(() => document.getElementById("album").scrollIntoView());
    await shot(page, kind + "-圖片庫-" + w);

    // 每一頁各一張；三種放法、每一頁都不能超出畫面、標題和頭像不能疊在一起
    const seen = [];
    for (const where of ["page", "soft", "head"]) {
      await goto(page, base, "#/settings");
      await page.click('#album .pick-row:has-text("背景放在") .chip[data-v="' + where + '"]');
      for (const v of ["day", "todos", "journal", "samples", "book"]) {
        await goto(page, base, "#/" + v);
        await faceUp();
        if (where !== "head") await until(page, () => document.querySelector("#bg img"));
        else await until(page, () => { const i = document.querySelector(".pic .hero-pic"); return i && i.complete && i.naturalWidth > 0; });
        if (where === "page") seen.push(await bg());
        eq(label + "：" + where + " " + v + " 沒有超出畫面", await overflow(page), []);
        const hit = await page.evaluate(() => { const a = document.querySelector(".head-main > .av").getBoundingClientRect(); return [...document.querySelectorAll(".sheet-head :is(h1, p, a, button:not(.av):not(.head-art))")].filter((x) => { const r = document.createRange(); r.selectNodeContents(x); const b = r.getBoundingClientRect(); return b.width && b.left < a.right - 1 && b.right > a.left + 1 && b.top < a.bottom - 1 && b.bottom > a.top + 1; }).map((x) => x.textContent); });
        eq(label + "：" + where + " " + v + " 頭像沒有蓋到標題、按鈕", hit, []);
        if (v === "day" || (v === "todos" && where !== "page")) await shot(page, kind + "-背景-" + where + "-" + v + "-" + w);
      }
    }
    eq(label + "：相鄰的幾頁背景不一樣", new Set(seen.slice(0, 3)).size, 3);
    // 卡片上的字：照畫面上真的顏色算，最暗的照片也要有 4.5
    const poor = await page.evaluate(() => { const s = getComputedStyle(document.documentElement), n = (v) => v.match(/[\d.]+/g).map(Number); return s.getPropertyValue("--see") ? "" : "沒有算"; });
    eq(label + "：只在標題時，頁面照舊是實的", poor, "沒有算");
    await goto(page, base, "#/settings");
    await page.click('#album .pick-row:has-text("背景放在") .chip[data-v="page"]');

    // 欣賞照片：換一張、只換今天
    await goto(page, base, "#/day");
    await shownBg(); await faceUp();
    const first = await bg();
    await page.click(".head-main > .av");
    await page.waitForSelector(".art-peek");
    ok(label + "：點頭像看整張", /頭像.*共 2 張/.test(await page.textContent(".art-peek .say")), await page.textContent(".art-peek .say"));
    await page.click('.art-peek .btn:text-is("看背景")');
    await page.keyboard.press("ArrowRight");
    const next = await page.evaluate(() => document.querySelector(".art-peek .say").textContent);
    ok(label + "：左右鍵換一張", /背景　第 \d 張，共 4 張/.test(next), next);
    eq(label + "：看照片時沒有超出畫面", await overflow(page), []);
    await shot(page, kind + "-欣賞照片-" + w);
    await page.click('.art-peek .btn:text-is("今天這一頁用它")');
    await shownBg(first);
    const mine = await bg();
    ok(label + "：今天換成選的那張", mine && mine !== first, [first, mine]);
    await day(0);
    await goto(page, base, "#/day");
    await shownBg();
    eq(label + "：重開還是選的那張", await bg(), mine);
    await day(1);
    await goto(page, base, "#/day");
    await shownBg();
    eq(label + "：明天照常自己換", await bg(), await page.evaluate(() => DaybookAlbum.draw(DaybookAlbum.pool(DaybookAlbum.book, "bg"), "day", "bg", "2036-03-13")));
    ok(label + "：明天和今天不是同一張", (await bg()) !== first);
    await page.click(".head-main > .av"); await page.waitForSelector(".art-peek"); await page.keyboard.press("n"); await page.keyboard.press("Escape");
    eq(label + "：Esc 回來，後面那一頁沒有被按到", [await page.locator(".art-peek").count(), await page.locator(".dialog").count()], [0, 0]);

    // 每一頁各自選
    await goto(page, base, "#/settings");
    await page.click('[data-keep="per-page"]');
    await page.click('[data-per="book"]');
    await page.click('.dialog .chip:text-is("這一頁不放")');
    await until(page, () => /不放/.test(document.querySelector('[data-per="book"]').textContent));
    await page.click('[data-per="todos"]');
    const pick = await page.getAttribute(".dialog .cell >> nth=2", "data-cell");
    await page.click(".dialog .cell >> nth=2");
    await until(page, () => /固定這張/.test(document.querySelector('[data-per="todos"]').textContent));
    await goto(page, base, "#/book");
    eq(label + "：選了不放的那一頁沒有背景", await page.isVisible("#bg"), false);
    await goto(page, base, "#/todos");
    await shownBg();
    eq(label + "：固定的那一頁就是那張", await bg(), pick);

    // 調位置、換用途
    await goto(page, base, "#/settings");
    await page.click("#album > .album .cell >> nth=0");
    await page.waitForSelector(".dialog .frame img");
    await until(page, () => [...document.querySelectorAll(".dialog .frame img")].every((i) => i.complete && i.naturalWidth > 0));
    const box = await page.locator(".dialog .frame >> nth=0").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 4 }); await page.mouse.up();
    eq(label + "：調位置的小視窗沒有超出畫面", await overflow(page), []);
    await shot(page, kind + "-調位置-" + w);
    await page.click('.dialog [data-as="av"]');
    await page.waitForSelector(".dialog .frame.round");
    await page.click('.dialog .btn:text-is("儲存")');
    const one = await page.evaluate(() => { const o = DaybookAlbum.photos(DaybookAlbum.book)[0]; return [o.bg, o.av, o.pos[0] < 50]; });
    eq(label + "：往右拖就看到左邊一點，也當頭像", one, [1, 1, true]);

    // 整套外觀存成幾組（v0.52.0）
    const face = () => page.evaluate(() => { const e = document.documentElement; return [e.dataset.look, e.dataset.tone, !document.getElementById("bg").hidden, !!document.querySelector(".head-main > .av")]; });
    const home = await face();
    await page.click('#look-sets button:has-text("存成一組")');
    await page.fill('.dialog input[aria-label="這一組的名稱"]', "在家");
    eq(label + "：存外觀的小視窗沒有超出畫面", await overflow(page), []);
    await page.keyboard.press("Enter");
    await page.waitForSelector('#look-sets [data-set="在家"][aria-pressed="true"]');
    await page.click('#look-sets [data-set="素的（給別人看）"]');
    await until(page, () => document.getElementById("bg").hidden && !document.querySelector(".head-main > .av"));
    eq(label + "：素的：沒有背景、頭像，風格照舊", await face(), [look, "red", false, false]);
    ok(label + "：照片都還在，只是收起來", (await cells()) === 6);
    await page.click('.look-opt[data-v="' + (look === "gem" ? "book" : "gem") + '"]');
    await day(1);
    await goto(page, base, "#/settings");
    await page.click('#look-sets [data-set="在家"]');
    await until(page, () => !document.getElementById("bg").hidden && document.querySelector(".head-main > .av"));
    eq(label + "：重開以後點一下，整套換回來", await face(), home);
    await page.click('#toast button:has-text("換回來")');
    await until(page, () => document.getElementById("bg").hidden);
    ok(label + "：換錯可以換回來", true);
    await page.click('#look-sets [data-set="在家"]');
    await until(page, () => !document.getElementById("bg").hidden);
    await page.click('#look-sets button:has-text("改名、刪除")');
    await page.fill('.dialog input[aria-label="第 1 組的名稱"]', "客廳");
    await page.click('.dialog .btn:text-is("儲存")');
    await page.waitForSelector('#look-sets [data-set="客廳"][aria-pressed="true"]');
    await page.evaluate(() => document.getElementById("look-sets").scrollIntoView());
    await shot(page, kind + "-整套外觀-" + w);
    await page.click('#look-sets button:has-text("改名、刪除")'); await page.click('.dialog [aria-label="刪掉「客廳」"]'); await page.click('.dialog .btn:text-is("儲存")');
    await until(page, () => !document.querySelector('#look-sets [data-set="客廳"]'));

    // 刪掉：檔案真的沒有了；都刪掉就回到原本的樣子
    for (let n = 6; n > 0; n--) {
      await until(page, (n) => document.querySelectorAll("#album > .album .cell").length === n && !document.querySelector(".dialog"), n);
      await page.click("#album > .album .cell >> nth=0");
      await page.click('.dialog .btn:text-is("刪除")');
      await page.click('.dialog .btn.danger:text-is("刪除")');
    }
    await until(page, () => !document.querySelector("#album .cell") && document.getElementById("bg").hidden && !document.querySelector(".av"));
    const left = await page.evaluate(() => new Promise((done) => { const r = indexedDB.open("daybook-art", 1); r.onsuccess = () => { const q = r.result.transaction(["pics"]).objectStore("pics").count(); q.onsuccess = () => { r.result.close(); done(q.result); }; }; }));
    eq(label + "：刪掉的照片，裝置上也沒有了", left, 0);
    eq(label + "：沒有照片就不會留著「跟著照片」", await page.locator('.chip[data-v="pic"]').count(), 0);

    // 以前那一張背景：打開時搬進圖片庫
    await page.evaluate((b) => { DaybookStore.setPref("bg", "1"); DaybookStore.setPref("pic-place", ""); return DaybookStore.setBackground(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], { type: "image/jpeg" })); }, drawn[1]);
    await day(2);
    await until(page, () => DaybookAlbum.photos(DaybookAlbum.book).length === 1 && !document.getElementById("bg").hidden);
    eq(label + "：以前的背景搬過來了，原本那份拿掉", await page.evaluate(() => DaybookStore.background()), null);
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** v0.55.0：欣賞背景在每一頁都按得到、橫的照片看得到整張、狀態列跟著照片；「今天」自己選哪幾塊；設定頁的目錄。 */
async function dayFlow(kind, browser, base) {
  for (const [w, h, touch, look, theme] of [[402, 812, true, "gem", "light"], [320, 640, true, "gem", "dark"], [390, 844, true, "cute", "light"], [1280, 860, false, "book", "light"], [1280, 860, false, "gem", "light"]]) {
    const label = kind + " 今天自己排（" + w + "、" + look + "、" + theme + "）", problems = [], gem = look === "gem", tall = h > w;
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, colorScheme: theme, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.goto(base);
    await ready(page);
    await page.evaluate((l) => { DaybookStore.setPref("look", l); DaybookStore.setPref("started", "1"); DaybookStore.setPref("use", "lab"); }, look);
    await goto(page, base, "#/settings");

    // 橫的照片：左邊紅、右邊藍，最上面一條紫
    const pic = Buffer.from(await page.evaluate(() => new Promise((r) => { const c = document.createElement("canvas"); c.width = 1600; c.height = 900; const g = c.getContext("2d"); g.fillStyle = "#c04040"; g.fillRect(0, 0, 800, 900); g.fillStyle = "#4060c0"; g.fillRect(800, 0, 800, 900); g.fillStyle = "#9080a8"; g.fillRect(0, 0, 1600, 120); c.toBlob((b) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(b); }, "image/jpeg", .92); })), "base64");
    await page.setInputFiles('[data-pick="all"]', [{ name: "a.jpg", mimeType: "image/jpeg", buffer: pic }]);
    await until(page, () => document.querySelector("#bg .bg-pic img:not(.fill)") && !document.querySelector(".gather[aria-disabled]"));
    await until(page, (t) => document.querySelector("#bg .bg-pic").classList.contains("whole") === t && (!t || document.querySelector("#bg .fill")), tall);
    if (tall) {
      const r = await page.evaluate(() => { const i = document.querySelector("#bg .bg-pic img:not(.fill)"), b = i.getBoundingClientRect(); return { top: b.top, w: b.width, part: b.height / innerHeight, see: Math.min(1, (b.width / b.height) / (i.naturalWidth / i.naturalHeight)) }; });
      ok(label + "：橫的照片整張在最上面，左右最多裁一點", r.top === 0 && r.w === w && r.part >= .35 && r.part <= .61 && r.see > .7, r);
    }
    const near = await page.evaluate(() => { const v = getComputedStyle(document.documentElement).backgroundColor.match(/\d+/g).map(Number), m = document.querySelector('meta[name="theme-color"]').content; return [v, "#" + v.map((x) => ("0" + x.toString(16)).slice(-2)).join("") === m, getComputedStyle(document.body).backgroundColor]; });
    ok(label + "：狀態列後面是照片上緣的顏色，不是頁面的底色", near[1] && near[2] === "rgba(0, 0, 0, 0)" && near[0][2] > near[0][0] && near[0][0] > near[0][1], near);

    // 每一頁右上角都有「欣賞背景」，不會壓到別的
    for (const hash of ["#/day", "#/todos", "#/lit", "#/samples", "#/book", "#/settings"]) {
      await goto(page, base, hash);
      const bad = await page.evaluate(() => {
        const b = document.querySelector(".sheet-head > .peek-btn");
        if (!b) return "沒有按鈕";
        const a = b.getBoundingClientRect(), hit = (x) => { const g = document.createRange(); g.selectNodeContents(x); const r = x.matches("button, a") ? x.getBoundingClientRect() : g.getBoundingClientRect(); return r.width && a.left < r.right && a.right > r.left && a.top < r.bottom && a.bottom > r.top; };
        if (a.left < 0 || a.right > innerWidth || a.top < 0 || a.width < 36) return "跑到外面或太小 " + JSON.stringify(a);
        if (document.elementFromPoint((a.left + a.right) / 2, (a.top + a.bottom) / 2).closest("button") !== b) return "被別的蓋住，按不到";
        const over = [...document.querySelectorAll(".sheet-head button:not(.head-art), .sheet-head a, .sheet-head h1, .sheet-head .subtitle, .sheet-head .date-sub")].filter((x) => x !== b && !x.contains(b) && hit(x)).map((x) => x.className + x.textContent.slice(0, 8));
        return over.length ? "壓到 " + over : "";
      });
      eq(label + "：" + hash + " 的欣賞按鈕", bad, "");
    }
    await goto(page, base, "#/day");
    eq(label + "：今天沒有超出畫面", await overflow(page), []);
    if (gem && touch) ok(label + "：最上面沒有一大塊空的", await page.evaluate(() => document.querySelector(".sheet-head").offsetHeight <= 190));
    await page.waitForTimeout(350); await shot(page, kind + "-今天-照片-" + w + "-" + look);
    await page.click(".sheet-head > .peek-btn");
    await until(page, () => { const i = document.querySelector(".art-peek .whole"); return i && i.naturalWidth > 0 && getComputedStyle(i).visibility === "visible"; });
    eq(label + "：欣賞：頁面藏起來、看得到整張", await page.evaluate(() => [getComputedStyle(document.querySelector(".shell")).visibility, document.querySelector(".art-peek .whole").classList.contains("all")]), ["hidden", tall]);
    eq(label + "：只有一張、也沒換過，就不問要不要用", await page.locator('.art-peek .btn:has-text("用它")').count(), 0);
    await shot(page, kind + "-欣賞背景-" + w + "-" + look);
    await until(page, () => document.querySelector(".art-peek.peek-quiet") && +getComputedStyle(document.querySelector(".art-peek .foot")).opacity < .02);
    eq(label + "：過幾秒只剩照片，照片沒有動到", await page.evaluate(() => { const r = document.querySelector(".art-peek").getBoundingClientRect(); return [r.top, r.left, r.width === innerWidth, r.height === innerHeight]; }), [0, 0, true, true]);
    await page.mouse.click(w / 2, h / 2);
    await until(page, () => !document.querySelector(".art-peek"));
    ok(label + "：點一下就回來", await page.isVisible(".shell"));
    if (tall) {
      await page.setViewportSize({ width: h, height: w });
      await until(page, () => !document.querySelector("#bg .bg-pic").classList.contains("whole"));
      await page.setViewportSize({ width: w, height: h });
      await until(page, () => document.querySelector("#bg .bg-pic").classList.contains("whole"));
      ok(label + "：手機轉向會重新排", true);
      await goto(page, base, "#/settings");
      await page.click('#album .chip:has-text("鋪滿")');
      await until(page, () => { const p = document.querySelector("#bg .bg-pic:last-child"); return p && !p.classList.contains("whole"); });
      await page.click('#album .chip:text-is("看得到整張")');
      await until(page, () => { const p = document.querySelector("#bg .bg-pic:last-child"); return p && p.classList.contains("whole"); });
    }

    for (const how of ["head", "soft", "page"]) {
      await page.evaluate((v) => DaybookStore.setPref("pic-place", v), how);
      await goto(page, base, "#/todos"); await goto(page, base, "#/day");
      ok(label + "：背景放在「" + how + "」也有欣賞按鈕", await page.isVisible(".sheet-head > .peek-btn"));
    }

    // 設定頁的目錄
    await goto(page, base, "#/settings");
    const heads = await page.evaluate(() => [[...document.querySelectorAll(".set-index .chip")].length, [...document.querySelectorAll("#main .set > h2")].length]);
    ok(label + "：目錄每一塊都有", heads[0] === heads[1] && heads[0] >= 7, heads);
    await page.click('.set-index .chip:text-is("備份")');
    await until(page, () => { const t = document.getElementById("backup").getBoundingClientRect().top, end = scrollY + innerHeight >= document.documentElement.scrollHeight - 2; return (t >= 0 && t < 60) || (end && t > 0 && t < innerHeight); });
    ok(label + "：點「備份」就到備份", true);
    await page.evaluate(() => scrollTo(0, 0));
    eq(label + "：設定頁沒有超出畫面", await overflow(page), []);

    // 「今天」要看哪幾塊
    const parts = () => page.$$eval("#day-parts [data-part]", (l) => l.map((x) => (x.classList.contains("hide") ? "-" : "") + x.dataset.part));
    eq(label + "：列出這個樣子有的幾塊", await parts(), gem ? touch ? ["sum", "quick", "line", "todo", "note", "back"] : ["sum", "line", "todo", "note", "back"] : ["line", "todo", "note", "back"]);
    const order = () => page.evaluate(() => [...document.querySelectorAll("#main .deck .prog, #main .deck-quick, #main .rows .label h2, #main .rows .end")].filter((x) => x.offsetHeight).map((x) => x.matches(".prog") ? "圈" : x.matches(".deck-quick") ? "快捷" : x.matches(".end") ? "完" : x.textContent));
    await goto(page, base, "#/day");
    const first = await order();
    eq(label + "：預設和以前一樣", first, (gem ? touch ? ["圈", "快捷"] : ["圈"] : []).concat(["待辦", "日誌", "完"]));
    const y0 = await page.evaluate(() => document.querySelector('[data-keep="day-todo"]').getBoundingClientRect().top);
    await goto(page, base, "#/settings");
    if (gem) for (const id of touch ? ["sum", "quick"] : ["sum"]) await page.click('[data-part="' + id + '"] [data-go="on"]');
    await page.click('[data-part="note"] [data-go="up"]');
    ok(label + "：移了以後焦點還在同一塊", await page.evaluate(() => !!document.activeElement.closest('[data-part="note"]')));
    await page.evaluate(() => document.getElementById("day-parts").scrollIntoView());
    await page.waitForTimeout(150); await shot(page, kind + "-今天要看哪幾塊-" + w + "-" + look);
    await goto(page, base, "#/day");
    eq(label + "：收起來、換順序", await order(), ["日誌", "待辦", "完"]);
    if (gem && touch) { const y1 = await page.evaluate(() => document.querySelector("#main .rows").getBoundingClientRect().top); ok(label + "：第一塊往上移了很多", y0 - y1 > 150, [y0, y1]); }
    await page.reload(); await ready(page);
    eq(label + "：重開還在", await order(), ["日誌", "待辦", "完"]);
    await page.fill('[data-keep="day-todo"]', "自己編的一件事"); await page.press('[data-keep="day-todo"]', "Enter");
    await until(page, () => /自己編的一件事/.test(document.getElementById("main").textContent));
    // 寫到一半的日誌：收起來也要看得到；兩塊不能都收
    await page.fill('[data-keep="day-note"]', "寫到一半");
    await goto(page, base, "#/settings");
    await page.click('[data-part="note"] [data-go="on"]');
    await page.click('[data-part="todo"] [data-go="on"]');
    ok(label + "：待辦和日誌至少留一個", /至少留一個/.test(await page.innerText("#toast")) && (await parts()).includes("todo") && (await parts()).includes("-note"), await parts());
    await goto(page, base, "#/day");
    eq(label + "：寫到一半的日誌不會不見", await page.inputValue('[data-keep="day-note"]'), "寫到一半");
    await page.fill('[data-keep="day-note"]', "");
    await goto(page, base, "#/todos"); await goto(page, base, "#/day");
    eq(label + "：沒在寫就收起來", await order(), ["待辦", "完"]);
    await goto(page, base, "#/settings");
    await page.click('#day-parts .btn:text-is("排回原本的樣子")');
    await goto(page, base, "#/day");
    eq(label + "：排得回原本的樣子", await order(), first);
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** 放過的又放一次（v0.55.0，照 Tallomi）：認得出來、這一批問一次；覆蓋、再加一份、略過。 */
async function againFlow(kind, browser, base) {
  const PAL = [[230, 40, 40], [40, 90, 230], [40, 180, 70], [240, 200, 40]], anim = Buffer.from(gif(60, 60, PAL, [0, 1, 2].map((c) => ({ px: Array.from({ length: 3600 }, (_, i) => ((i % 60) >> 4) + c & 3), ms: 300 }))));
  for (const [w, h, touch] of [[390, 844, true], [1280, 860, false]]) {
    const label = kind + " 放過的又放一次（" + w + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.goto(base);
    await ready(page);
    await page.evaluate(() => { DaybookStore.setPref("look", "gem"); DaybookStore.setPref("started", "1"); });
    await goto(page, base, "#/settings");
    // 兩張不一樣的；第一張另外存一份小很多、畫質很差的（同一張照片從別的地方拿來）
    const draw = (seed, width, q) => page.evaluate(([seed, width, q]) => new Promise((r) => {
      const c = document.createElement("canvas"); c.width = width; c.height = width * 1.5; const g = c.getContext("2d"); g.scale(width / 100, width / 100);
      g.fillStyle = seed ? "#d8c090" : "#90b0d8"; g.fillRect(0, 0, 100, 150); g.fillStyle = seed ? "#304050" : "#a04030"; g.beginPath(); g.arc(seed ? 70 : 30, seed ? 40 : 90, 28, 0, 7); g.fill(); g.fillStyle = "#f8f0e0"; g.fillRect(seed ? 8 : 55, 100, 30, 40);
      c.toBlob((b) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(b); }, "image/jpeg", q);
    }), [seed, width, q]).then((b) => Buffer.from(b, "base64"));
    const A1 = { name: "海邊.jpg", mimeType: "image/jpeg", buffer: await draw(0, 1000, .92) }, A2 = { name: "海邊（別人傳的）.jpg", mimeType: "image/jpeg", buffer: await draw(0, 300, .5) }, B = { name: "山.jpg", mimeType: "image/jpeg", buffer: await draw(1, 1000, .92) }, G = { name: "貓.gif", mimeType: "image/gif", buffer: anim };
    const put = (l) => page.setInputFiles('[data-pick="all"]', l), idle = () => until(page, () => !document.querySelector(".gather[aria-disabled]") && !document.querySelector(".dialog")), book = () => page.evaluate(() => DaybookAlbum.photos(DaybookAlbum.book).map((o) => ({ id: o.id, c: o.c, f: !!o.f, pos: o.pos, bg: o.bg, av: o.av, h: o.h || "" })));
    const pressAsk = async (text) => { await page.waitForSelector(".dialog .again"); await page.click('.dialog .btn:text-is("' + text + '")'); await idle(); };
    await put([A1, B, G]);
    await idle();
    let was = await book();
    eq(label + "：三個都不一樣，不會問", was.map((o) => [o.f, o.bg, o.av]), [[false, 1, 0], [false, 1, 0], [true, 0, 1]]);
    ok(label + "：影片、動圖記得是哪個檔；照片不多記東西；都不記檔名", was[2].h.length === 22 && !was[0].h && !/海邊|山|貓/.test(await page.evaluate(() => JSON.stringify(DaybookAlbum.book))));

    // 同一批裡：一張新的、兩個放過的 → 只問一次，略過就什麼都不動
    await put([A2, G]);
    await page.waitForSelector(".dialog .again");
    await until(page, () => [...document.querySelectorAll(".again img")].every((i) => i.naturalWidth > 0));
    eq(label + "：畫質差、小很多的同一張也認得，一次問兩個", await page.evaluate(() => [document.querySelectorAll(".again figure").length, document.querySelector(".dialog h2").textContent]), [2, "這 2 個已經放過了"]);
    eq(label + "：小視窗沒有超出畫面", await overflow(page), []);
    await page.waitForTimeout(150); await shot(page, kind + "-放過了-" + w);
    await pressAsk("略過");
    eq(label + "：略過：一個都沒變", await book(), was);
    ok(label + "：說略過幾個", /略過 2 個放過的/.test(await page.innerText("#toast")), await page.innerText("#toast"));

    // 覆蓋：位置、用途、固定在哪一頁都照舊，舊的不在了
    await page.evaluate((id) => DaybookAlbum.edit(id, "p", { pos: [10, 20, 150] }).then(() => DaybookAlbum.choose({ pages: { todos: id } })).then(() => DaybookAlbum.pickToday("bg", "day", id)), was[0].id);
    await put([A2]);
    await pressAsk("覆蓋原本的");
    let now = await book();
    ok(label + "：覆蓋：張數一樣，換成新的，位置照舊", now.length === 3 && now[0].id !== was[0].id && now[0].c === was[0].c && now[0].pos.join() === "10,20,150" && now[0].bg === 1 && now[0].av === 0 && now[1].id === was[1].id, now);
    eq(label + "：覆蓋：固定的那一頁、今天選的也跟著換", await page.evaluate(() => [DaybookAlbum.set().pages.todos, DaybookAlbum.book.today.bg.day]), [now[0].id, now[0].id]);
    ok(label + "：覆蓋：舊的檔不在了、新的打得開", await page.evaluate(([a, b]) => Promise.all([DaybookAlbum.blob(a), DaybookAlbum.blob(b)]).then((x) => !x[0] && !!x[1]), [was[0].id, now[0].id]));
    ok(label + "：說覆蓋了", /覆蓋了 1 個/.test(await page.innerText("#toast")));
    await put([G]);
    await page.waitForSelector('.dialog h2:has-text("這個會動的頭像已經放過了")');
    await pressAsk("覆蓋原本的");
    now = await book();
    ok(label + "：動圖也能覆蓋", now.length === 3 && now[2].f && now[2].id !== was[2].id && now[2].h === was[2].h, now);

    // 以前放的動圖沒有記指紋：看第一格也認得
    await page.evaluate((id) => DaybookAlbum.edit(id, "p", { h: "" }), now[2].id);
    await put([G]);
    await pressAsk("略過");
    eq(label + "：沒有記指紋的舊動圖也認得", (await book()).length, 3);

    // 再加一份；同一批裡選了兩次一樣的也會問
    await put([B]);
    await pressAsk("再加一份");
    eq(label + "：再加一份", (await book()).length, 4);
    await page.evaluate(() => DaybookAlbum.each(DaybookAlbum.photos(DaybookAlbum.book).map((o) => o.id), (id) => DaybookAlbum.remove(id)));
    await put([A1, A2]);
    await pressAsk("略過");
    eq(label + "：刪掉以後可以再放；同一批裡重複的也問", (await book()).length, 1);
    // 關掉小視窗＝略過
    await put([A1]);
    await page.waitForSelector(".dialog .again");
    await page.keyboard.press("Escape");
    await idle();
    eq(label + "：關掉就是略過", (await book()).length, 1);
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** 會動的頭像（v0.53.0）：動圖、影片 → 一格一格的圖。位置對、真的在動、看不到就停、減少動態時不動；聲音和原檔不留。 */
async function filmFlow(kind, browser, base) {
  const PAL = [[230, 40, 40], [40, 90, 230], [40, 180, 70], [240, 200, 40]], anim = Buffer.from(gif(120, 80, PAL, [0, 1, 2, 3].map((c) => ({ px: new Array(9600).fill(c).map((v, i) => i % 120 < 20 ? (v + 1) % 4 : v), ms: 500 }))));
  const stillGif = Buffer.from(gif(60, 60, PAL, [{ px: new Array(3600).fill(2), ms: 100 }]));
  for (const [w, h, touch, look, theme] of [[390, 844, true, "gem", "light"], [320, 640, true, "cute", "dark"], [1280, 860, false, "book", "light"]]) {
    const label = kind + " 會動的頭像（" + w + "、" + look + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, colorScheme: theme, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.goto(base);
    await ready(page);
    await page.evaluate((l) => { DaybookStore.setPref("look", l); DaybookStore.setPref("started", "1"); }, look);
    await goto(page, base, "#/settings");
    // 存下來的格子圖：第 i 格中間是哪個顏色
    const cells = (id) => page.evaluate(([id, pal]) => DaybookAlbum.blob(id).then((b) => createImageBitmap(b)).then((m) => {
      const c = document.createElement("canvas"); c.width = m.width; c.height = m.height; const g = c.getContext("2d"); g.drawImage(m, 0, 0);
      const out = []; for (let y = 108; y < m.height; y += 216) for (let x = 108; x < m.width; x += 216) { const p = g.getImageData(x, y, 1, 1).data; out.push(pal.findIndex((q) => q.every((v, i) => Math.abs(v - p[i]) < 40))); }
      return { size: [m.width, m.height], out };
    }), [id, PAL]);
    const reel = (sel) => until(page, (sel) => { const i = document.querySelector(sel + " .film .reel img"); return i && i.complete && i.naturalWidth > 0; }, sel);

    // 一次放一張照片和一個動圖：不用選，照片當背景、動圖直接當頭像（v0.54.0）
    const jpg = Buffer.from(await page.evaluate(() => new Promise((r) => { const c = document.createElement("canvas"); c.width = 400; c.height = 700; const g = c.getContext("2d"); g.fillStyle = "#9fc4d8"; g.fillRect(0, 0, 400, 700); c.toBlob((b) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(b); }, "image/jpeg", .9); })), "base64");
    await page.setInputFiles('[data-pick="all"]', [{ name: "私人.gif", mimeType: "image/gif", buffer: anim }, { name: "私人.jpg", mimeType: "image/jpeg", buffer: jpg }]);
    await reel(".head-main > .av");
    await until(page, () => !document.querySelector(".gather[aria-disabled]"));
    ok(label + "：沒有跳出來問", await page.locator(".dialog").count() === 0);
    ok(label + "：說分成什麼", /1 張當背景、1 個當頭像，放好了/.test(await page.innerText("#toast")), await page.innerText("#toast"));
    eq(label + "：照片當背景、動圖當頭像", await page.evaluate(() => DaybookAlbum.photos(DaybookAlbum.book).map((o) => [o.bg, o.av, !!o.f])), [[0, 1, true], [1, 0, false]]);
    await page.waitForTimeout(150); await shot(page, kind + "-一個地方放-" + w);
    // 換一段、調位置：同一個檔不用再放一次；取消就照原本的
    await page.click('#toast button:text-is("換一段")');
    await page.waitForSelector(".dialog .trim .frame.round img");
    await until(page, () => document.querySelector(".trim .frame img").naturalWidth === 120);
    eq(label + "：小視窗沒有超出畫面", await overflow(page), []);
    ok(label + "：說整段多長、聲音不存", /整段 2\.0 秒/.test(await page.innerText(".trim")) && /聲音和拍攝地點不會存/.test(await page.innerText(".trim")));
    await page.waitForTimeout(150); await shot(page, kind + "-會動的頭像-選-" + w);
    const before = await page.evaluate(() => DaybookAlbum.pool(DaybookAlbum.book, "av"));
    await page.click('.dialog .btn:text-is("取消")');
    await page.waitForTimeout(400);
    eq(label + "：取消就照原本的", await page.evaluate(() => DaybookAlbum.pool(DaybookAlbum.book, "av")), before);
    await page.click('#album > .album .cell:has-text("會動")');
    await page.click('.dialog .btn:text-is("換一段、調位置")');
    await page.click('.dialog .btn:text-is("做成頭像")');
    await until(page, (was) => { const l = DaybookAlbum.pool(DaybookAlbum.book, "av"); return !document.querySelector(".dialog") && l.length === 1 && l[0] !== was; }, before[0]);
    await reel(".head-main > .av");
    const item = await page.evaluate(() => DaybookAlbum.photos(DaybookAlbum.book).filter((o) => o.f)[0]);
    eq(label + "：兩秒切成 24 格，只當頭像", [item.f, item.bg, item.av], [[24, 83], 0, 1]);
    const got = await cells(item.id);
    eq(label + "：每一格是那個時間的那一張（四張各六格）", [got.size, got.out], [[1728, 648], [0, 1, 2, 3].flatMap((c) => new Array(6).fill(c))]);
    ok(label + "：不記檔名", !(await page.evaluate(() => JSON.stringify(DaybookAlbum.book))).includes("私人"));
    // 真的在動：把動畫停在某個時間，看露出來的是不是那一格
    const at = await page.evaluate((list) => list.map((n) => {
      const film = document.querySelector(".head-main > .av .film"), i = film.querySelector(".reel img"), r = film.querySelector(".reel");
      [r, i].forEach((x) => x.getAnimations().forEach((a) => { a.pause(); a.currentTime = n * 83 + 20; }));
      const a = film.getBoundingClientRect(), b = i.getBoundingClientRect();
      return Math.round((a.top - b.top) / a.height) * 8 + Math.round((a.left - b.left) / a.width);
    }), [0, 1, 7, 8, 13, 23]);
    eq(label + "：第幾個時間就露出第幾格", at, [0, 1, 7, 8, 13, 23]);
    await page.evaluate(() => document.querySelectorAll(".head-main > .av .reel, .head-main > .av .reel img").forEach((x) => x.getAnimations().forEach((a) => a.play())));
    const box = await page.evaluate(() => { const a = document.querySelector(".head-main > .av").getBoundingClientRect(); return [Math.round(a.width), Math.round(a.height), getComputedStyle(document.querySelector(".head-main > .av")).overflow]; });
    eq(label + "：不會撐大", box, [52, 52, "hidden"]);
    eq(label + "：設定頁沒有超出畫面", await overflow(page), []);
    await page.evaluate(() => window.scrollTo(0, 2500));
    await until(page, () => { const f = document.querySelector(".head-main > .av .film"); return f.classList.contains("film-stop") && getComputedStyle(f.querySelector(".reel")).animationPlayState === "paused"; });
    ok(label + "：捲到看不到就停", true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await until(page, () => getComputedStyle(document.querySelector(".head-main > .av .film .reel")).animationPlayState === "running");
    await page.evaluate(() => { document.querySelector(".head-main > .av .film").dataset.same = "1"; });
    await goto(page, base, "#/todos");
    await reel(".head-main > .av");
    ok(label + "：換頁用同一個，不會先空一下", await page.evaluate(() => document.querySelector(".head-main > .av .film").dataset.same === "1"));

    // 欣賞：放大看也在動
    await page.click(".head-main > .av");
    await reel(".art-peek .film-show");
    eq(label + "：放大看沒有超出畫面", await page.evaluate(() => { const r = document.querySelector(".art-peek .film-show").getBoundingClientRect(), f = document.querySelector(".art-peek .bar").getBoundingClientRect(); return [r.left >= 0, r.right <= innerWidth, r.top >= 0, r.bottom <= f.top]; }), [true, true, true, true]);
    eq(label + "：放大看是整個圓", await page.evaluate(() => { const a = document.querySelector(".art-peek .film-show"), f = a.querySelector(".film"); return [f.offsetWidth === a.clientWidth, f.offsetHeight === a.clientHeight, a.clientWidth === a.clientHeight, a.clientWidth > 150]; }), [true, true, true, true]);
    await page.waitForTimeout(250);
    await shot(page, kind + "-會動的頭像-欣賞-" + w);
    await page.click('.art-peek .btn:text-is("回去")');

    // 停在第一格；裝置設了「減少動態效果」也一樣
    await goto(page, base, "#/settings");
    await page.click('.pick-row:has-text("會動的頭像") .chip:text-is("停在第一格")');
    await until(page, () => document.querySelector(".head-main > .av .film img") && !document.querySelector(".head-main > .av .reel"));
    await page.click('.pick-row:has-text("會動的頭像") .chip:text-is("動")');
    await reel(".head-main > .av");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload(); await ready(page);
    await until(page, () => { const i = document.querySelector(".head-main > .av .film > img"); return i && i.complete && i.naturalWidth > 0; });
    await page.waitForTimeout(300);
    eq(label + "：減少動態效果：只有第一格", await page.locator(".film .reel").count(), 0);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.reload(); await ready(page);
    await reel(".head-main > .av");

    // 不會動的 GIF 當一般照片；壞掉的說清楚
    await page.setInputFiles('[data-pick="all"]', [{ name: "a.gif", mimeType: "image/gif", buffer: stillGif }, { name: "b.mp4", mimeType: "video/mp4", buffer: Buffer.from("這不是影片") }]);
    await until(page, () => DaybookAlbum.photos(DaybookAlbum.book).length === 3 && !document.querySelector(".gather[aria-disabled]"));
    eq(label + "：只有一格的 GIF 就是照片，當背景", await page.evaluate(() => DaybookAlbum.photos(DaybookAlbum.book).filter((o) => !o.f).map((o) => [o.bg, o.av])), [[1, 0], [1, 0]]);
    ok(label + "：壞掉的影片說清楚，別的照樣放好", /1 張當背景，放好了；1 個不行：.*讀不了這段影片/.test(await page.innerText("#toast")), await page.innerText("#toast"));

    // 影片：這裡現錄一段（紅兩秒、藍兩秒……），有聲音那一軌也不會留下
    const canRecord = await page.evaluate(() => !!window.MediaRecorder && MediaRecorder.isTypeSupported("video/webm;codecs=vp8") && !!document.createElement("video").canPlayType('video/webm; codecs="vp8"'));
    if (kind === "chromium") ok(label + "：錄得了測試影片", canRecord);
    if (canRecord) {
      await page.evaluate((pal) => new Promise((done) => {
        const c = document.createElement("canvas"); c.width = 160; c.height = 90; const g = c.getContext("2d"), rec = new MediaRecorder(c.captureStream(20), { mimeType: "video/webm;codecs=vp8" }), parts = []; let i = 0;
        const draw = () => { g.fillStyle = "rgb(" + pal[Math.min(1, Math.floor(i / 10))].join() + ")"; g.fillRect(0, 0, 160, 90); i++; }; draw();
        rec.ondataavailable = (e) => parts.push(e.data);
        rec.onstop = () => { const dt = new DataTransfer(); dt.items.add(new File(parts, "IMG_私人.webm", { type: "video/webm" })); const el = document.querySelector('[data-pick="all"]'); el.files = dt.files; el.dispatchEvent(new Event("change")); done(); };
        rec.start(); const t = setInterval(() => { draw(); if (i >= 20) { clearInterval(t); setTimeout(() => rec.stop(), 60); } }, 80);
      }), PAL);
      await page.waitForSelector("video.film-work", { state: "attached", timeout: 30000 });
      ok(label + "：影片是靜音的，也看不到", await page.evaluate(() => { const v = document.querySelector("video.film-work"); return v.muted && getComputedStyle(v).opacity < .1; }));
      await until(page, () => DaybookAlbum.photos(DaybookAlbum.book).length === 4 && !document.querySelector(".gather[aria-disabled]"), null, 60000);
      ok(label + "：影片直接當頭像，沒有問", await page.locator(".dialog").count() === 0 && /1 個當頭像，放好了/.test(await page.innerText("#toast")));
      const clip = await page.evaluate(() => DaybookAlbum.photos(DaybookAlbum.book)[3]), c2 = await cells(clip.id), mid = c2.out.indexOf(1);
      ok(label + "：影片切成一格一格，先紅後藍", clip.f && c2.out.length === clip.f[0] && c2.out[0] === 0 && c2.out[clip.f[0] - 1] === 1 && c2.out.every((v, i) => v === (i < mid ? 0 : 1)) && Math.abs(mid / c2.out.length - .5) < .2, [clip.f, c2.out]);
      eq(label + "：影片沒有留著", await page.evaluate(() => [document.querySelectorAll("video").length]), [0]);
    }
    await page.evaluate(() => document.getElementById("album").scrollIntoView());
    await page.waitForTimeout(200);
    await shot(page, kind + "-會動的頭像-" + w);

    // 電腦：整塊可以拖檔案進來
    if (!touch) {
      const n = await page.evaluate(() => DaybookAlbum.photos(DaybookAlbum.book).length);
      const over = await page.evaluate(async (b) => {
        const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], "拖進來.jpg", { type: "image/jpeg" }));
        const el = document.querySelector("#album .gather"), fire = (t) => el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }));
        fire("dragover"); const on = document.getElementById("album").classList.contains("over"); fire("drop"); return on;
      }, jpg.toString("base64"));
      await page.click('.dialog .btn:text-is("再加一份")');      // 同一張放過了：會問（v0.55.0）
      await until(page, (n) => DaybookAlbum.photos(DaybookAlbum.book).length === n + 1 && !document.querySelector(".gather[aria-disabled]"), n);
      ok(label + "：拖進來的時候框會亮，放開就進來", over && !(await page.evaluate(() => document.getElementById("album").classList.contains("over"))));
    }

    // 點那一格：只問當不當頭像；刪得掉
    await page.click('#album > .album .cell:has-text("會動") >> nth=0');
    await reel(".dialog .frame.round");
    eq(label + "：不能當背景", await page.locator('.dialog [data-as="bg"]').count(), 0);
    await page.click('.dialog .btn:text-is("刪除")');
    await page.click('.dialog .btn.danger:text-is("刪除")');
    await until(page, (id) => !DaybookAlbum.photos(DaybookAlbum.book).some((o) => o.id === id), item.id);
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** 手機下面選單的四種樣子（v0.49.0）：換得了、停在對的那一格、滑過去放開照樣換頁、不擋「＋」、不超出畫面。 */
async function barFlow(kind, browser, base) {
  for (const [w, look, theme] of [[390, "gem", "light"], [320, "cute", "dark"], [390, "book", "light"]]) {
    const label = kind + " 選單的樣子（" + w + "、" + look + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: w, height: 700 }, hasTouch: true, isMobile: true, colorScheme: theme, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.goto(base);
    await ready(page);
    await page.evaluate((l) => { DaybookStore.setPref("look", l); DaybookStore.setPref("started", "1"); }, look);
    await goto(page, base, "#/settings");
    eq(label + "：預設是水滴", [await page.getAttribute("html", "data-bar"), await texts(page, '.pick-row .chip[data-v="drop"][aria-pressed="true"]')], ["drop", ["水滴"]]);
    const finger = (type, n) => page.evaluate(([type, n]) => {
      const r = document.querySelector(`#nav a[data-nav="${n}"]`).getBoundingClientRect(), e = new Event(type, { bubbles: true, cancelable: true }), t = { identifier: 5, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, target: document.getElementById("nav") };
      Object.defineProperty(e, "changedTouches", { value: [t] }); Object.defineProperty(e, "touches", { value: type === "touchend" ? [] : [t] });
      document.querySelector('#nav a[data-nav="day"] .nav-ico').dispatchEvent(e);
    }, [type, n]);
    // 現在指著哪裡：水滴、聚光、圓鈕看那一塊的中間；波浪看外框最高的那一點
    const at = (n) => page.evaluate((n) => {
      const b = document.documentElement.getAttribute("data-bar"), nav = document.getElementById("nav"), a = nav.querySelector(`a[data-nav="${n}"]`), mid = a.offsetLeft + a.offsetWidth / 2, d = nav.querySelector(".nav-edge path").getAttribute("d") || "";
      const top = b === "wave" || b === "float" ? +(new RegExp("(-?[\\d.]+) " + (b === "wave" ? "-11" : "23") + "C").exec(d) || [0, -99])[1] : mid, l = nav.querySelector(".nav-lens").getBoundingClientRect(), c = l.left + l.width / 2 - nav.getBoundingClientRect().left - nav.clientLeft;
      return Math.abs(top - mid) < 1.5 && (b === "wave" || Math.abs(c - mid) < 2);
    }, n);
    const rest = async (n) => { const end = Date.now() + 15000; while (!(await at(n))) { if (Date.now() > end) return false; await page.waitForTimeout(40); } return true; };
    for (const b of ["spot", "wave", "float", "drop"]) {
      await goto(page, base, "#/settings");
      await page.click('.pick-row .chip[data-v="' + b + '"]');
      eq(label + "：換成 " + b, await page.getAttribute("html", "data-bar"), b);
      await goto(page, base, "#/day");
      ok(label + "：" + b + " 停在「今天」", await rest("day"));
      await finger("touchstart", "day"); await finger("touchmove", "lit");
      await until(page, () => document.querySelector("#nav a.under") && document.querySelector("#nav a.under").dataset.nav === "lit");
      eq(label + "：" + b + " 滑的時候沒有超出畫面", await overflow(page), []);
      if (look === "gem") await shot(page, kind + "-選單-" + b);
      await finger("touchend", "lit");
      await until(page, () => location.hash === "#/lit");
      ok(label + "：" + b + " 放開換頁，停在「文獻」那一格", await rest("lit"));
      await goto(page, base, "#/book");
      ok(label + "：" + b + " 停在最右邊那一格", await rest("book"));
      const hit = await page.evaluate(() => { const f = document.getElementById("fab"), a = f.getBoundingClientRect(), b = document.querySelector(".nav-lens").getBoundingClientRect(); return f.hidden || document.documentElement.getAttribute("data-bar") === "wave" ? 0 : Math.max(0, a.bottom - b.top); });
      ok(label + "：" + b + " 沒有碰到「＋」", hit <= 0, hit);
      eq(label + "：" + b + " 沒有超出畫面", await overflow(page), []);
    }
    await page.setViewportSize({ width: 900, height: 700 });
    ok(label + "：寬的時候選單在左邊，沒有這些", await page.evaluate(() => getComputedStyle(document.querySelector(".nav-lens")).display === "none" && getComputedStyle(document.querySelector(".nav-edge")).display === "none"));
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** 可以勾的清單、倒數日（v0.49.0）。 */
async function listFlow(kind, browser, base) {
  for (const [w, h, touch, name] of [[390, 844, true, "手機"], [320, 640, true, "窄手機"], [1280, 860, false, "電腦"]]) {
    const label = kind + " 清單和倒數日（" + name + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(base);
    await ready(page);
    const text = () => page.evaluate(() => { const l = DaybookStore.items().filter((x) => x.t === "page"); return l.length ? l[l.length - 1].text : null; }), bar = () => page.textContent(".checks-bar .run-line span");

    // 打字：清單按鈕、Enter 自動接下一項
    await goto(page, base, "#/book/new");
    await page.fill(".page-title", "編的打包");
    await page.click('.starts .chip:text-is("清單")');
    await page.keyboard.type("護照");
    await page.keyboard.press("Enter");
    await page.keyboard.type("充電線");
    await page.keyboard.press("Enter");
    await page.keyboard.type("外套");
    eq(label + "：工具列滑到底看得到最後一個，「寫好了」一直都在", await page.evaluate(() => { const s = document.querySelector(".page-tools .strip"), l = s.lastElementChild, done = document.querySelector(".page-tools .primary"); s.scrollLeft = 9999; const a = l.getBoundingClientRect(), b = done.getBoundingClientRect(), ok = [a.right <= s.getBoundingClientRect().right + 1, a.right <= b.left + 1, b.right <= innerWidth]; s.scrollLeft = 0; return ok; }), [true, true, true]);
    eq(label + "：Enter 自動接下一項", await page.inputValue(".page-text"), "[ ] 護照\n[ ] 充電線\n[ ] 外套");
    await page.click('.page-tools .btn:has-text("寫好了")');
    await page.waitForSelector(".steps-list.checks");
    eq(label + "：看得到幾項、都還沒勾", [await bar(), await page.locator('.checks [role="checkbox"]').count()], ["勾了 0／3", 3]);
    await page.click('.checks [role="checkbox"] >> nth=1');
    await until(page, () => /勾了 1／3/.test(document.querySelector(".checks-bar").textContent));
    eq(label + "：勾了就是改那一行的字", await text(), "[ ] 護照\n[x] 充電線\n[ ] 外套");
    await page.fill('.line-input[aria-label="清單加一項"]', "牙刷");
    await page.keyboard.press("Enter");
    await until(page, () => /勾了 1／4/.test(document.querySelector(".checks-bar").textContent));
    eq(label + "：加一項，游標留著可以接著打", await page.evaluate(() => [document.activeElement.getAttribute("aria-label"), document.activeElement.value]), ["清單加一項", ""]);
    eq(label + "：沒有超出畫面", await overflow(page), []);
    await shot(page, kind + "-清單-" + name);
    await page.reload();
    await ready(page);
    ok(label + "：重開還在（不會隔天從頭）", /勾了 1／4/.test(await bar()), await bar());
    // 勾好的收成一列（v0.50.0）
    const rows = (under) => page.evaluate((u) => [...document.querySelectorAll(".checks" + (u ? ".under" : ":not(.under)") + " li")].map((x) => (x.className.indexOf("on") >= 0 ? "✓" : "") + x.textContent), under), fold = () => page.evaluate(() => { const b = document.querySelector(".tuck"); return b ? [b.textContent, b.getAttribute("aria-expanded")] : null; });
    eq(label + "：再打開時，勾好的收成一列、剩下的照原本的順序", [await rows(false), await rows(true), await fold()], [["護照", "外套", "牙刷"], [], ["勾好的 1 項", "false"]]);
    await page.click('.checks:not(.under) [role="checkbox"] >> nth=1');
    await until(page, () => /勾了 2／4/.test(document.querySelector(".checks-bar").textContent));
    eq(label + "：正在勾的留在原本的位置，清單不會跳", [await rows(false), await fold()], [["護照", "✓外套", "牙刷"], ["勾好的 1 項", "false"]]);
    await page.click(".tuck");
    await page.waitForSelector(".checks.under");
    eq(label + "：點一下看得到勾好的", [await rows(true), await fold(), await page.evaluate(() => document.activeElement.className)], [["✓充電線"], ["勾好的 1 項", "true"], "tuck"]);
    eq(label + "：展開時沒有超出畫面", await overflow(page), []);
    await shot(page, kind + "-清單收起-" + name);
    await page.click('.checks.under [role="checkbox"]');
    await until(page, () => /勾了 1／4/.test(document.querySelector(".checks-bar").textContent));
    eq(label + "：在裡面拿掉勾，就回到原本的位置", [await rows(false), await fold()], [["護照", "充電線", "✓外套", "牙刷"], ["把勾好的 1 項收起來", null]]);
    await page.click(".tuck");
    await until(page, () => /^勾好的 1 項/.test(document.querySelector(".tuck").textContent));
    eq(label + "：也可以自己收起來", [await rows(false), await rows(true), await fold()], [["護照", "充電線", "牙刷"], [], ["勾好的 1 項", "false"]]);
    eq(label + "：收起來不動到字", await text(), "[ ] 護照\n[ ] 充電線\n[x] 外套\n[ ] 牙刷");
    await page.click(".tuck"); await page.click('.checks.under [role="checkbox"]');
    await until(page, () => /勾了 0／4/.test(document.querySelector(".checks-bar").textContent));
    eq(label + "：都沒勾就沒有那一列", await fold(), null);
    await page.click('.checks [role="checkbox"] >> nth=1');
    await until(page, () => /勾了 1／4/.test(document.querySelector(".checks-bar").textContent));
    await page.click('.btn:has-text("全部不勾")');
    await until(page, () => /勾了 0／4/.test(document.querySelector(".checks-bar").textContent));
    await page.click('#toast button:has-text("復原")');
    await until(page, () => /勾了 1／4/.test(document.querySelector(".checks-bar").textContent));
    ok(label + "：全部不勾可以復原", true);
    // 看的時候就能改、刪一項（v0.52.0）
    await page.click('.checks li:has-text("外套") .pen');
    eq(label + "：按筆就在原地改，游標在最後", await page.evaluate(() => { const a = document.activeElement; return [a.value, a.selectionStart]; }), ["外套", 2]);
    eq(label + "：改的時候沒有超出畫面", await overflow(page), []);
    await page.keyboard.type("（薄的）");
    await page.keyboard.press("Enter");
    await until(page, () => /外套（薄的）/.test(document.querySelector(".checks").textContent) && !document.querySelector(".checks li.fix"));
    eq(label + "：只改那一句，勾過的還在", await text(), "[ ] 護照\n[x] 充電線\n[ ] 外套（薄的）\n[ ] 牙刷");
    await page.click('.checks li:has-text("護照") .pen'); await page.keyboard.type("亂打"); await page.keyboard.press("Escape");
    eq(label + "：Esc 不改", await text(), "[ ] 護照\n[x] 充電線\n[ ] 外套（薄的）\n[ ] 牙刷");
    await page.click('.checks li:has-text("外套") .pen'); await page.click('.checks li.fix [aria-label="刪掉這一項"]');
    await until(page, () => /／3/.test(document.querySelector(".checks-bar").textContent));
    await page.click('#toast button:has-text("復原")');
    await until(page, () => /／4/.test(document.querySelector(".checks-bar").textContent));
    await page.click('.checks li:has-text("外套") .pen'); await page.fill('[data-keep="check-fix"]', "外套"); await page.click(".checks li.fix .btn.primary");
    await until(page, () => !document.querySelector(".checks li.fix"));
    eq(label + "：刪掉可以復原，再改回來", await text(), "[ ] 護照\n[x] 充電線\n[ ] 外套\n[ ] 牙刷");
    // 別台剛改過：不能勾錯行
    const wrong = await page.evaluate(() => { const S = DaybookStore, p = S.items().find((x) => x.t === "page"); S.map[p.id] = Object.assign({}, p, { text: "[ ] 新的一項\n" + p.text, u: p.u + 1 }); document.querySelector('.checks [role="checkbox"]').click(); return S.map[p.id].text; });
    eq(label + "：別台剛改過就不動，免得勾錯", [wrong, await page.textContent("#toast")], ["[ ] 新的一項\n[ ] 護照\n[x] 充電線\n[ ] 外套\n[ ] 牙刷", "這一頁剛剛在別的地方改過，再按一次"]);
    await goto(page, base, "#/book");
    ok(label + "：記事本的清單上看得到勾了幾項", /勾了 1／[45]/.test(await page.textContent(".row.page")), await page.textContent(".row.page"));
    await page.click('.chips .chip[data-tab="list"]');
    eq(label + "：可以只看清單", await page.locator(".row.page").count(), 1);
    await goto(page, base, "#/book/new");
    await page.click('.starts .chip:text-is("' + (await page.evaluate(() => DaybookWords ? document.querySelectorAll(".starts .chip")[2].textContent : "")) + '")');
    await page.waitForSelector(".dialog");
    ok(label + "：「從這裡開始」的表格真的開一張表格", await page.locator(".dialog input").count() > 0);
    await page.keyboard.press("Escape");

    // 倒數日
    const add = (text, d, at) => page.evaluate(([text, d, at]) => { const S = DaybookStore, C = DaybookCore; return S.save([C.makeEvent({ text, date: C.addDays(S.today(), d), at, cd: 1 }, S.ctx())]).then(() => 0); }, [text, d, at]);
    await goto(page, base, "#/day");
    eq(label + "：沒有選倒數的就什麼都沒有", await page.locator(".togo").count(), 0);
    await page.evaluate(() => { document.activeElement && document.activeElement.blur(); });
    if (touch) await page.click("#fab, .gem >> nth=0"); else await page.keyboard.press("e");
    await page.waitForSelector(".dialog .seg");
    await page.click('.dialog .seg button:text-is("行程")');
    await page.fill(".dialog textarea", "6/20 編的研討會");
    await page.click('.dialog [data-togo]');
    eq(label + "：選了看得出來", await page.getAttribute(".dialog [data-togo]", "aria-pressed"), "true");
    await page.click('.dialog button:has-text("記下來")');
    await page.waitForSelector(".togo button");
    eq(label + "：今天最上面寫還有幾天", (await page.textContent(".togo button")).replace(/\s/g, ""), "100天編的研討會6/20（五）");
    await add("編的口試", 12, "14:00"); await add("編的出國", 0); await add("編的很遠的事", 300);
    await until(page, () => document.querySelectorAll(".togo button").length === 3 && /今天/.test(document.querySelector(".togo button").textContent));
    eq(label + "：最近的三個，今天那個寫今天", (await texts(page, ".togo button")).map((x) => x.replace(/\s/g, "")), ["今天編的出國", "12天編的口試", "100天編的研討會"]);
    eq(label + "：倒數沒有超出畫面", await overflow(page), []);
    ok(label + "：字沒有斷成直的", await page.evaluate(() => [...document.querySelectorAll(".togo b")].every((b) => b.getBoundingClientRect().height < 40)));
    await shot(page, kind + "-倒數日-" + name);
    await page.click(".togo button >> nth=1");
    await page.waitForSelector(".dialog [data-togo]");
    await page.click(".dialog [data-togo]");
    await page.click('.dialog .btn:has-text("儲存")');
    await until(page, () => /300/.test(document.querySelectorAll(".togo button")[2].textContent));
    ok(label + "：拿掉以後換下一個上來", true);
    // 待辦也能倒數（v0.50.0）
    const picked = () => page.evaluate(() => { const b = document.querySelector(".dialog [data-togo]"); return b && b.offsetParent ? b.getAttribute("aria-pressed") : null; });
    if (touch) await page.click("#fab, .gem >> nth=0"); else await page.keyboard.press("n");
    await page.waitForSelector(".dialog .seg");
    await page.click('.dialog .seg button:text-is("待辦")');
    await page.click('.dialog .chip:text-is("沒排日期")');
    eq(label + "：沒排日期就沒有倒數可以選", await picked(), null);
    await page.fill(".dialog textarea", "3/15 編的截止日");
    await page.click(".dialog [data-togo]");
    eq(label + "：記待辦時也可以選倒數", await picked(), "true");
    eq(label + "：記一筆的視窗沒有超出畫面", await overflow(page), []);
    await page.click('.dialog button:has-text("記下來")');
    await until(page, () => /編的截止日/.test(document.querySelector(".togo").textContent));
    eq(label + "：待辦和行程一起排，最近的三個", (await texts(page, ".togo button")).map((x) => x.replace(/\s/g, "")), ["今天編的出國", "3天編的截止日", "100天編的研討會"]);
    await shot(page, kind + "-待辦倒數-" + name);
    await page.click(".togo button >> nth=1");
    await page.waitForSelector(".dialog [data-togo]");
    eq(label + "：點了就是改那項待辦", [await page.inputValue(".dialog textarea"), await picked()], ["編的截止日", "true"]);
    await page.click('.dialog .btn:has-text("儲存")');
    const due = () => page.evaluate(() => DaybookStore.items().find((x) => x.text === "編的截止日"));
    eq(label + "：沒改到的存了還是照舊", [(await due()).cd, (await due()).date], [1, "2036-03-15"]);
    await page.evaluate(() => { const S = DaybookStore, it = S.items().find((x) => x.text === "編的截止日"); return S.save([DaybookCore.edit(it, { done: true }, S.ctx())]).then(() => 0); });
    await until(page, () => !/編的截止日/.test(document.querySelector(".togo").textContent) && document.querySelectorAll(".togo button").length === 3);
    ok(label + "：做完就不倒數了", true);
    await goto(page, base, "#/day/2036-03-13");
    eq(label + "：別的日子不出現", await page.locator(".togo").count(), 0);
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** 行程放進手機的行事曆（v0.48.0）：假裝是 iPhone，記下本來要打開的網址；出去的只能有日期和幾點開始。 */
async function calFlow(kind, browser, base) {
  for (const w of [390, 320]) {
    const label = kind + " 放進行事曆（" + w + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: w, height: 700 }, hasTouch: true, isMobile: true, userAgent: IPHONE, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    await ctx.addInitScript(() => {
      window.gone = [];
      window.addEventListener("click", (e) => { const a = e.target.closest && e.target.closest("a[href]"); if (a && !/^#/.test(a.getAttribute("href")) && !e.defaultPrevented) { window.gone.push(a.href); e.preventDefault(); } });
    });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(base);
    await ready(page);
    const make = (f) => page.evaluate((f) => { const S = DaybookStore, C = DaybookCore, it = C.makeEvent(Object.assign({ date: C.addDays(S.today(), 1) }, f), S.ctx()); return S.save([it]).then(() => it.id); }, f);
    const open = async (text, d) => { await goto(page, base, "#/day/" + d); await page.click('.row.event:has-text("' + text + '") .body'); await page.waitForSelector(".dialog"); await settled(page); };
    const gone = () => page.evaluate(() => window.gone), says = (t) => until(page, (x) => document.getElementById("toast").textContent.includes(x), t), note = () => page.textContent(".phone-cal .say");
    const RUN = /^shortcuts:\/\/run-shortcut\?name=Daybook%20%E8%A1%8C%E7%A8%8B&input=text&text=2036-\d\d-\d\d%20\d\d%3A\d\d%3A00$/, sent = (d, t) => "shortcuts://run-shortcut?name=Daybook%20%E8%A1%8C%E7%A8%8B&input=text&text=" + d + "%20" + t.replace(":", "%3A") + "%3A00";
    await make({ text: "編的看診", at: "10:00", end: "11:00" });
    await make({ text: "編的整天事" });
    await make({ text: "編的課", at: "14:00", rep: "week" });

    await open("編的整天事", "2036-03-13");
    eq(label + "：沒有寫時間的不給放", await page.isVisible(".phone-cal"), false);
    await page.keyboard.press("Escape");
    await open("編的看診", "2036-03-13");
    ok(label + "：說清楚過去的是什麼", /過去的只有日期和幾點開始，那邊的名稱是「Daybook 行程」/.test(await note()), await note());
    eq(label + "：沒有超出畫面", await overflow(page), []);
    if (w === 390) await shot(page, kind + "-放進行事曆");
    await page.click(".phone-cal a");
    await page.waitForSelector(".bell-steps");
    await settled(page);
    eq(label + "：第一次先說怎麼設定，還不會離開", [await gone(), await overflow(page)], [[], []]);
    await page.click(".bell-help summary");
    eq(label + "：設定裡的三個網址", await page.$$eval(".dialog a", (e) => e.map((x) => x.getAttribute("href"))), ["shortcuts://create-shortcut", sent("2036-03-13", "09:00"), "shortcuts://open-shortcut?name=Daybook%20%E8%A1%8C%E7%A8%8B"]);
    if (w === 390) await shot(page, kind + "-放進行事曆-設定");
    await page.click('.dialog .btn:has-text("有看到")');
    await says("以後按一下就會放進去");
    await page.waitForSelector(".phone-cal a");
    await page.click(".phone-cal a");
    eq(label + "：設定好回到那個行程，按一下就過去", await gone(), [sent("2036-03-13", "10:00")]);
    await until(page, () => /按過了/.test(document.querySelector(".phone-cal").textContent));
    await page.fill('.dialog input[aria-label="時間"]', "10:30");
    await page.click(".phone-cal a");
    await says("先按「儲存」");
    eq(label + "：改到一半不會放錯的時間", (await gone()).length, 1);
    await page.click('.dialog .btn:has-text("儲存")');
    await says("明天 10:00 的那一個要自己刪");
    await open("編的看診", "2036-03-13");
    ok(label + "：看得出行事曆裡的是改之前的", /改之前的 明天 10:00/.test(await note()), await note());
    eq(label + "：這一句沒有超出畫面", await overflow(page), []);
    await page.click(".phone-cal a");
    eq(label + "：再放一次是新的時間", (await gone())[1], sent("2036-03-13", "10:30"));
    await page.click('.dialog .btn:has-text("刪除")');
    await says("明天 10:30 的那一個要自己刪");

    // 會重複的：只放按的那一次；只改那一次以後還認得
    await open("編的課", "2036-03-20");
    ok(label + "：會重複的說只有這一次", /只有這一次的日期/.test(await note()), await note());
    await page.click(".phone-cal a");
    eq(label + "：放的是按的那一次", (await gone())[2], sent("2036-03-20", "14:00"));
    await page.fill('.dialog input[aria-label="時間"]', "15:00");
    await page.click('.dialog .btn:has-text("儲存")');
    await page.click('.dialog [data-which="one"]');
    await says("14:00 的那一個要自己刪");
    await open("編的課", "2036-03-20");
    ok(label + "：只改那一次，還記得放過舊的時間", /改之前的 .*14:00/.test(await note()), await note());
    await page.keyboard.press("Escape");
    await open("編的課", "2036-03-27");
    ok(label + "：別的那幾次沒有按過", /手機鎖住也會提醒/.test(await note()), await note());
    await page.click('.dialog .btn:has-text("取消")');
    ok(label + "：從頭到尾出去的只有日期和幾點開始", (await gone()).every((x) => RUN.test(x)), await gone());
    ok(label + "：記在這支手機的也沒有名稱", !/編的/.test(await page.evaluate(() => localStorage.getItem("daybook.incal"))));
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
  const other = await browser.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", locale: "zh-TW", timezoneId: "Asia/Taipei" });
  await other.addInitScript(() => Object.defineProperty(navigator, "platform", { value: "Linux armv8l", configurable: true }));
  const p = await other.newPage();
  await p.clock.install({ time: NOW });
  await p.goto(base);
  await ready(p);
  await p.evaluate(() => { const S = DaybookStore, C = DaybookCore; return S.save([C.makeEvent({ text: "編的看診", date: C.addDays(S.today(), 1), at: "10:00" }, S.ctx())]).then(() => 0); });
  await goto(p, base, "#/day/2036-03-13");
  await p.click(".row.event .body");
  await p.waitForSelector(".dialog");
  eq(kind + " 放進行事曆：不是 iPhone 就沒有這一顆", await p.isVisible(".phone-cal"), false);
  await other.close();
}

async function bellFlow(kind, browser, base) {
  for (const w of [390, 320]) {
    const label = kind + " 交給 iPhone 計時器（" + w + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: w, height: 700 }, hasTouch: true, isMobile: true, userAgent: IPHONE, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    await ctx.addInitScript(() => {                               // 不真的離開：記下本來要打開的網址；震幾下就是響幾次
      window.gone = []; window.buzz = 0;
      Object.defineProperty(navigator, "vibrate", { value: () => { window.buzz += 1; return true; }, configurable: true });
      window.addEventListener("click", (e) => { const a = e.target.closest && e.target.closest("a[href]"); if (a && !/^#/.test(a.getAttribute("href")) && !e.defaultPrevented) { window.gone.push(a.href); e.preventDefault(); } });
    });
    let page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(base);
    await ready(page);
    const id = await page.evaluate(() => { const S = DaybookStore, C = DaybookCore, it = C.makePage({ title: "編的樣品", text: "1. 旋塗 60 s\n2. 烤 90 s\n3. 吹乾" }, S.ctx()); return S.save([it]).then(() => it.id); });
    const gone = () => page.evaluate(() => window.gone), pass = (secs) => page.clock.runFor(secs * 1000), says = (t) => until(page, (x) => document.getElementById("toast").textContent.includes(x), t);
    const RUN = /^shortcuts:\/\/run-shortcut\?name=Daybook&input=text&text=(\d{1,5})$/;
    await goto(page, base, "#/book/" + id);
    await page.click(".timer-chip >> nth=0");
    await says("按倒數旁邊的鈴");
    await page.click(".timer-bell");
    await page.waitForSelector(".bell-steps");
    await settled(page);
    eq(label + "：第一次先說怎麼設定，還不會離開", [await gone(), await overflow(page)], [[], []]);
    await page.click(".bell-help summary");
    eq(label + "：設定裡的三個網址", await page.$$eval(".dialog a", (e) => e.map((x) => x.getAttribute("href"))), ["shortcuts://create-shortcut", "shortcuts://run-shortcut?name=Daybook&input=text&text=5", "shortcuts://open-shortcut?name=Daybook"]);
    if (w === 390) await shot(page, kind + "-鎖住也會響-設定");
    await page.click('.bell-steps a:has-text("試 5 秒")');
    await page.click('.dialog .btn:has-text("有響")');
    await says("以後按鈴就會交給 iPhone");
    await pass(20);
    await page.click(".timer-bell");
    let l = await gone(), left = RUN.exec(l[1] || "");
    ok(label + "：按鈴把剩幾秒交過去，沒有別的字", l.length === 2 && left && +left[1] > 25 && +left[1] <= 40, l);
    await until(page, () => !!document.querySelector(".timer-bell.on"));
    eq(label + "：交過去以後看得出來，也沒有超出畫面", [/\|b$/.test(await page.evaluate(() => DaybookStore.getPref("count0", ""))), await overflow(page)], [true, []]);
    await goto(page, base, "#/day");
    if (w === 390) await shot(page, kind + "-鎖住也會響");
    ok(label + "：不會蓋住「＋」", await page.evaluate(() => { const a = document.querySelector(".timers").getBoundingClientRect(), f = document.getElementById("fab"), b = f.getBoundingClientRect(); return f.hidden || a.right <= b.left || a.bottom <= b.top; }));
    await page.click(".timer-bell");
    await page.waitForSelector(".timer-big");
    eq(label + "：再按不會多開一個，說清楚那邊不會跟著變", [(await gone()).length, /已經交給 iPhone 的計時器/.test(await page.textContent(".dialog")), await overflow(page)], [2, true, []]);
    await page.click('.dialog .btn:has-text("關起來")');

    // App 被收掉再打開：還記得交過去了；那邊會一直響，這裡響一聲就好
    await page.close();
    page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: new Date(NOW.getTime() + 50000) });
    await page.goto(base);
    await ready(page);
    await page.waitForSelector(".timer-bell.on");
    await pass(25);
    eq(label + "：重開以後還記得，時間到只響一聲", [await page.locator(".timer.done").count(), await page.evaluate(() => window.buzz)], [1, 1]);
    await page.click('.timer.done .btn:has-text("再 1 分鐘")');
    eq(label + "：再 1 分鐘是新的，要再按一次鈴", [await page.locator(".timer-bell").count(), await page.locator(".timer-bell.on").count()], [1, 0]);
    await pass(75);
    ok(label + "：沒有交過去的照舊一直響", (await page.evaluate(() => window.buzz)) >= 4, await page.evaluate(() => window.buzz));
    await page.click('.timer.done .btn:has-text("再 1 分鐘")');
    await page.click("button.timer");
    await page.click('.dialog a:has-text("交給 iPhone 的計時器")');
    await page.waitForSelector(".dialog", { state: "detached" });
    ok(label + "：從倒數的視窗也可以交", RUN.test((await gone())[0] || ""), await gone());
    await page.click("button.timer");
    await page.click('.dialog .btn:has-text("加 1 分鐘")');
    await says("不會跟著加");
    await page.click('.dialog a:has-text("交給 iPhone 的計時器")');
    await page.waitForSelector(".dialog", { state: "detached" });
    await page.click("button.timer");
    await page.click('.dialog .btn:has-text("停掉")');
    await says("到「時鐘」停掉");
    ok(label + "：從頭到尾出去的都只有數字", (await gone()).every((x) => RUN.test(x)), await gone());
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** 手機往回滑、按「上一頁」（v0.46.1）：開著小視窗時先關掉它，頁面不動；改到一半的先說一聲。 */
async function backFlow(kind, browser, base) {
  const label = kind + " 上一頁", problems = [];
  console.log("手機版（網站）：" + label);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: "zh-TW", timezoneId: "Asia/Taipei" });
  const page = await ctx.newPage();
  watch(page, label, base, problems);
  await page.goto(base);
  await ready(page);
  const at = () => page.evaluate(() => [location.hash, document.querySelectorAll(".dialog").length]);
  const back = async (then) => { await page.evaluate(() => { window.moved = 0; addEventListener("hashchange", () => { window.moved += 1; }, { once: true }); history.back(); }); await until(page, () => window.moved > 0); if (then) await until(page, then); };
  await page.evaluate(() => { const S = DaybookStore, C = DaybookCore, d = S.today(); return S.save([C.makeTodo({ text: "一件事", date: d }, S.ctx()), C.makeNote({ text: "有照片的", date: d, time: "09:00" }, S.ctx())]); });
  await goto(page, base, "#/todos");
  await goto(page, base, "#/journal");
  await back(() => location.hash === "#/todos" && !!document.querySelector('.pair-tab.title[data-pair="todos"]'));
  ok(label + "：平常照舊回上一頁", true);
  await page.click('.row.todo .text:has-text("一件事")');
  await page.waitForSelector(".dialog textarea");
  await back(() => !document.querySelector(".dialog"));
  eq(label + "：開著小視窗：只關掉它，頁面不動", await at(), ["#/todos", 0]);
  await page.click('.row.todo .text:has-text("一件事")');
  await page.fill(".dialog textarea", "一件事，改到一半");
  await back(() => /再往回一次/.test(document.getElementById("toast").textContent));
  eq(label + "：改到一半的先說一聲，字還在", [await at(), await page.inputValue(".dialog textarea")], [["#/todos", 1], "一件事，改到一半"]);
  await back(() => !document.querySelector(".dialog"));
  eq(label + "：再一次才關", [await at(), await page.evaluate(() => DaybookStore.items().filter((x) => x.t === "todo")[0].text)], [["#/todos", 0], "一件事"]);
  await back(() => location.hash !== "#/todos");
  eq(label + "：關掉以後照舊可以回上一頁", (await at())[1], 0);

  // 新的一頁：存好以後網址換成自己的編號，往回也不能變回「新的一頁」
  await goto(page, base, "#/book");
  await goto(page, base, "#/book/new");
  await page.fill(".editor textarea", "剛寫的一頁");
  await until(page, () => /^#\/book\/(?!new)/.test(location.hash));
  const mine = await page.evaluate(() => location.hash);
  await page.keyboard.press("Control+k");
  await page.waitForSelector(".dialog.finder");
  await back(() => !document.querySelector(".dialog"));
  eq(label + "：新的一頁", [await at(), await page.inputValue(".editor textarea")], [[mine, 0], "剛寫的一頁"]);

  // 看照片：關掉照片就好；標註到一半不能不見
  await goto(page, base, "#/day");
  await page.setInputFiles('.composer input[accept="image/*"]', [await PNG(page, 300, 400)]);
  await page.waitForSelector(".composer img");
  await page.click('button:has-text("記下來")');
  await page.waitForSelector(".row.note .thumbs .thumb");
  await page.click(".row.note .thumbs .thumb");
  await page.waitForSelector(".dialog.viewer");
  await back(() => !document.querySelector(".dialog"));
  eq(label + "：看照片時往回是關掉照片", await at(), ["#/day", 0]);
  await page.click(".row.note .thumbs .thumb");
  await page.click('.dialog.viewer .btn:has-text("標註")');
  await page.waitForSelector(".draw");
  await back(() => /標註到一半/.test(document.getElementById("toast").textContent));
  eq(label + "：標註到一半還在", [await page.locator(".draw").count(), (await at())[0]], [1, "#/day"]);
  await page.reload();
  await ready(page);
  await goto(page, base, "#/todos");
  await back(() => location.hash === "#/day");
  ok(label + "：重新打開以後也照舊", true);
  eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
  await ctx.close();
}
async function halfFlow(kind, browser, base) {
  const label = kind + " 打到一半", problems = [];
  console.log("手機版（網站）：" + label);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: "zh-TW", timezoneId: "Asia/Taipei" });
  let page = await ctx.newPage();
  watch(page, label, base, problems);
  await page.goto(base);
  await ready(page);
  const says = (re) => until(page, (x) => { const t = document.getElementById("toast"); return !t.hidden && new RegExp(x).test(t.textContent); }, re);
  const held = () => page.evaluate(() => DaybookStore.getPref("draft", ""));
  const again = async () => { await page.close(); page = await ctx.newPage(); watch(page, label, base, problems); await page.goto(base); await ready(page); };      // 像 App 被收掉再打開
  await page.fill('[data-keep="day-note"]', "寫到一半的長日誌");
  await until(page, () => /寫到一半的長日誌/.test(DaybookStore.getPref("draft", "")));
  ok(label + "：還沒按記下來就不是一筆日誌", await page.evaluate(() => DaybookStore.items().length === 0));
  await again();
  await says("上次寫到一半的日誌還在");
  eq(label + "：重開以後字還在", await page.inputValue('[data-keep="day-note"]'), "寫到一半的長日誌");
  await page.click('button:has-text("記下來")');
  await until(page, () => DaybookStore.items().length === 1 && !DaybookStore.getPref("draft", ""));
  await again();
  eq(label + "：存了就不會再跑出來", [await page.inputValue('[data-keep="day-note"]'), /上次/.test(await page.textContent("#toast"))], ["", false]);

  // 改一筆日誌改到一半
  await page.click(".row.note .text");
  await page.fill(".dialog textarea", "寫到一半的長日誌，又補了一句");
  await page.keyboard.press("Escape");
  await says("改到一半的字先留著");
  eq(label + "：沒有按儲存，原本的沒有變", await page.evaluate(() => DaybookStore.items()[0].text), "寫到一半的長日誌");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await until(page, () => /又補了一句/.test(DaybookStore.getPref("draft", "")));
  await again();
  await says("上次改到一半的日誌還在");
  await page.click('#toast button:has-text("打開")');
  await page.waitForSelector(".dialog [data-half]");
  eq(label + "：接著改", await page.inputValue(".dialog textarea"), "寫到一半的長日誌，又補了一句");
  await page.click('.dialog .btn:has-text("取消")');
  await until(page, () => !DaybookStore.getPref("draft", ""));
  await page.click(".row.note .text");
  eq(label + "：按了取消就不要了", [await page.inputValue(".dialog textarea"), await page.locator(".dialog [data-half]").count()], ["寫到一半的長日誌", 0]);
  await page.fill(".dialog textarea", "改好了");
  await page.click(".dialog .btn.primary");
  await until(page, () => DaybookStore.items()[0].text === "改好了" && !DaybookStore.getPref("draft", ""));
  ok(label + "：改好存了，也不留", (await held()) === "");

  // 改到一半的各留各的；別的小視窗照舊先問（v0.46.1）
  await page.evaluate(() => { const S = DaybookStore, C = DaybookCore, d = S.today(); return S.save([C.makeNote({ text: "第二筆", date: d, time: "09:00" }, S.ctx()), C.makeTodo({ text: "一件事", date: d }, S.ctx())]); });
  for (const [was, now] of [["改好了", "改好了，加一句"], ["第二筆", "第二筆，也加一句"]]) {
    await page.click('.row.note .text:has-text("' + was + '")');
    await page.fill(".dialog textarea", now);
    await page.keyboard.press("Escape");
    await says("改到一半的字先留著");
  }
  await page.click('.row.todo .text:has-text("一件事")');
  await page.fill(".dialog textarea", "一件事，改了");
  await page.keyboard.press("Escape");
  await says("再按一次 Esc，這次改的就不要了");
  eq(label + "：改待辦按 Esc 還是先問一聲", await page.inputValue(".dialog textarea"), "一件事，改了");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".dialog", { state: "detached" });
  await page.click('.row.note .text:has-text("第二筆")');
  await page.waitForSelector(".dialog [data-half]");
  await page.click('.dialog .chip:has-text("實驗")');
  await page.keyboard.press("Escape");
  await says("打的字會留著，時間、照片這些改的就不要了");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".dialog", { state: "detached" });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await again();
  for (const now of ["改好了，加一句", "第二筆，也加一句"]) {
    await page.click('.row.note .text:has-text("' + now.slice(0, 3) + '")');
    await page.waitForSelector(".dialog [data-half]");
    eq(label + "：重開以後兩筆都接得上（" + now.slice(0, 3) + "）", await page.inputValue(".dialog textarea"), now);
    await page.click('.dialog .btn:has-text("取消")');
  }
  await until(page, () => !DaybookStore.getPref("draft", ""));
  await page.evaluate(() => { const S = DaybookStore, C = DaybookCore; return S.save(S.items().filter((x) => x.text !== "改好了").map((x) => C.remove(x, S.ctx()))); });

  // 「＋」記一筆、一次記好幾件
  await page.evaluate(() => document.getElementById("fab").click());      // 「今天」上面有大圓鈕時，右下角的「＋」是收著的
  await page.fill(".dialog textarea", "明天 10:00 打到一半");
  await page.keyboard.press("Escape");
  await until(page, () => /打到一半/.test(DaybookStore.getPref("draft", "")));
  await again();
  await says("上次打到一半的還在");
  await page.click('#toast button:has-text("打開")');
  eq(label + "：記一筆也接得上", await page.inputValue(".dialog textarea"), "明天 10:00 打到一半");
  await page.click(".dialog .btn.primary");
  await until(page, () => DaybookStore.items().length === 2 && !DaybookStore.getPref("draft", ""));
  await page.evaluate(() => DaybookStore.setPref("draft", '{"at":"2020-01-01","note":"很久以前"}'));
  await again();
  eq(label + "：放太久的不要", [await page.inputValue('[data-keep="day-note"]'), await held()], ["", ""]);
  await page.evaluate(() => DaybookStore.setPref("draft", '{"at":'));
  await again();
  eq(label + "：壞掉的也打得開", await page.inputValue('[data-keep="day-note"]'), "");
  const out = await page.evaluate(() => JSON.stringify(DaybookCore.exportData(DaybookStore.map, {})));
  ok(label + "：備份檔裡沒有草稿", !out.includes("draft"));
  eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
  await ctx.close();
}

/** v0.46.0：行程可以重複（只改這一次、這次和以後、這次不去）、今天的時間線、日誌只看照片。 */
async function weeklyFlow(kind, browser, base) {
  for (const size of [{ name: "手機", w: 390, h: 844, touch: true }, { name: "窄手機", w: 320, h: 640, touch: true }, { name: "電腦", w: 1280, h: 860, touch: false }]) {
    const label = kind + " 重複的行程（" + size.name + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, hasTouch: size.touch, isMobile: size.touch, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });                      // 2036-03-12 星期三 10:00
    await page.goto(base);
    await ready(page);
    const put = (list) => page.evaluate((l) => { const S = DaybookStore, C = DaybookCore; return S.save(l.map((x) => (x.event ? C.makeEvent : C.makeTodo)(x, S.ctx()))).then(() => 0); }, list);
    const on = (day) => page.evaluate((d) => DaybookCore.dayEvents(DaybookStore.items(), [], d).map((e) => e.at + " " + e.text), day);
    const say = (re) => until(page, (x) => new RegExp(x).test(document.getElementById("toast").textContent) && !document.getElementById("toast").hidden, re);
    const fits = async (what) => { await settled(page); eq(label + "：" + what + "沒有超出畫面", await overflow(page), []); };
    const open = async (day, text) => { await goto(page, base, "#/day/" + day); await page.click('.row.event:has-text("' + text + '") .text'); await page.waitForSelector(".dialog"); };
    const gone = () => page.waitForSelector(".dialog", { state: "detached" });
    await put([{ event: 1, text: "看牙醫", date: "2036-03-12", at: "16:30" }]);
    eq(label + "：只有一件寫了時間，不放時間線", await page.locator(".line-row").count(), 0);

    // 打字就看得懂「每週四」；格子跟著變
    await page.click(".ev-head .btn");
    await page.fill(".dialog textarea", "每週四 10:00 小組討論");
    eq(label + "：認得每週四", await page.$$eval('.dialog [data-rep][aria-pressed="true"], .dialog [data-wd][aria-pressed="true"]', (e) => e.map((x) => x.textContent)), ["每週", "四"]);
    eq(label + "：日期、時間也填好", await page.$$eval(".dialog .pick", (e) => e.slice(0, 2).map((x) => x.value)), ["2036-03-13", "10:00"]);
    ok(label + "：說接下來是哪幾天", /這次 3\/13（四），接下來 3\/20（四）、3\/27（四）、4\/3（四）…/.test(await page.textContent(".dialog [data-then]")), await page.textContent(".dialog [data-then]"));
    await page.click('.dialog [data-ev="2"]');
    ok(label + "：每兩週就跳一週", /接下來 3\/27（四）、4\/10（四）/.test(await page.textContent(".dialog [data-then]")));
    await page.click('.dialog [data-ev="1"]');
    await fits("加行程的視窗");
    const acts = () => page.evaluate(() => {                     // 內容要捲的時候，最下面那排按鈕也按得到；不用捲的時候不能蓋到內容
      document.querySelector(".dialog").scrollTop = 0;
      const d = document.querySelector(".dialog"), b = d.querySelector(".acts .btn.primary").getBoundingClientRect(), a = d.querySelector(".acts"), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      const last = [...d.children].filter((x) => x !== a && x.getClientRects().length).pop().getBoundingClientRect();
      return { top: d.scrollTop, hit: !!e && !!e.closest(".btn.primary"), rolls: d.scrollHeight > d.clientHeight + 1, covered: last.bottom > a.getBoundingClientRect().top + 1 };
    });
    let bar = await acts();
    ok(label + "：不用捲就按得到「記下來」", bar.hit && bar.top === 0 && (bar.rolls || !bar.covered), bar);
    await page.setViewportSize({ width: size.w, height: 400 });       // 手機開著鍵盤、橫放那樣矮
    bar = await acts();
    ok(label + "：很矮的時候也按得到", bar.hit && bar.rolls, bar);
    await page.setViewportSize({ width: size.w, height: size.h });
    await settled(page);
    await shot(page, kind + "-加重複的行程-" + size.name);
    await page.click('.dialog .btn.primary');
    await gone();
    await say("每週四 10:00　小組討論，第一次是明天");
    eq(label + "：之後每一週都有，只存一項", [await on("2036-03-13"), await on("2036-03-20"), await on("2036-03-19"), await page.evaluate(() => DaybookStore.items().length)], [["10:00 小組討論"], ["10:00 小組討論"], [], 2]);

    // 只改這一次
    await open("2036-03-20", "小組討論");
    eq(label + "：已經會重複的先收成一句話", [await page.textContent(".rep-brief"), await page.isVisible(".dialog .week-box")], ["每週四", false]);
    await page.fill('.dialog input[aria-label="時間"]', "14:00");
    await page.click('.dialog .btn.primary');
    await page.waitForSelector('.dialog [data-which="one"]');
    eq(label + "：存之前問是哪幾次", await texts(page, ".dialog [data-which]"), ["只有3/20（四）", "3/20（四）和以後"]);
    await fits("問哪幾次");
    await shot(page, kind + "-改哪幾次-" + size.name);
    await page.click('.dialog [data-which="one"]');
    await gone();
    eq(label + "：只有那一次改了", [await on("2036-03-13"), await on("2036-03-20"), await on("2036-03-27")], [["10:00 小組討論"], ["14:00 小組討論"], ["10:00 小組討論"]]);
    await page.click('#toast button:has-text("復原")');
    await until(page, () => DaybookCore.dayEvents(DaybookStore.items(), [], "2036-03-20").map((e) => e.at).join() === "10:00");
    ok(label + "：可以復原", (await on("2036-03-27")).length === 1);

    // 這次和以後；改了怎麼重複的就不用問
    await open("2036-03-27", "小組討論");
    await page.fill('.dialog input[aria-label="行程"]', "大組討論");
    await page.click('.dialog .btn.primary');
    await page.click('.dialog [data-which="on"]');
    await gone();
    eq(label + "：之前的照舊，以後的都改", [await on("2036-03-20"), await on("2036-03-27"), await on("2036-04-03")], [["10:00 小組討論"], ["10:00 大組討論"], ["10:00 大組討論"]]);
    await open("2036-04-03", "大組討論");
    await page.click(".rep-brief");
    await page.fill('.dialog input[aria-label="到哪天為止"]', "2036-04-02");
    await page.click('.dialog .btn.primary');
    ok(label + "：結束比這一次早，會說", await page.isVisible('.dialog [role="alert"]'));
    await page.fill('.dialog input[aria-label="到哪天為止"]', "2036-04-24");
    await fits("改怎麼重複");
    await page.click('.dialog .btn.primary');
    await gone();
    eq(label + "：到哪天為止", [await on("2036-04-24"), await on("2036-05-01")], [["10:00 大組討論"], []]);

    // 這次不去、以後都不要
    await open("2036-04-10", "大組討論");
    await page.click('.dialog .btn.danger');
    await page.click('.dialog [data-which="one"]');
    await gone();
    await say("4/10（四）不去了，其他次照舊");
    eq(label + "：這次不去", [await on("2036-04-10"), await on("2036-04-17")], [[], ["10:00 大組討論"]]);
    ok(label + "：那天的列也沒有了", !(await page.$('.row.event:has-text("大組討論")')));
    await open("2036-04-17", "大組討論");
    await page.click('.dialog .btn.danger');
    await page.click('.dialog [data-which="on"]');
    await gone();
    eq(label + "：以後都不要，之前的還在", [await on("2036-04-03"), await on("2036-04-17"), await on("2036-04-24")], [["10:00 大組討論"], [], []]);

    // 電腦右邊：接下來的行程（只在「今天」「待辦」）；排一週：拖的只有那一次
    if (!size.touch) {
      await goto(page, base, "#/day");
      const soon = await texts(page, ".soon button");
      eq(label + "：右邊列出接下來的行程", soon, ["今天16:30看牙醫", "明天10:00小組討論"]);
      await page.click(".soon button >> nth=1");
      await until(page, () => location.hash === "#/day/2036-03-13" && !!document.querySelector(".row.event.hit"));
      await goto(page, base, "#/lit");
      eq(label + "：文獻那一頁旁邊不露出行程", await page.locator(".soon").count(), 0);
      await goto(page, base, "#/plan/2036-03-17");
      const mid = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return [b.x + b.width / 2, b.y + Math.min(b.height / 2, 60)]; };
      const a = await mid('[data-day="2036-03-20"] .plan-event'), b = await mid('[data-day="2036-03-21"]');
      await page.mouse.move(a[0], a[1]); await page.mouse.down(); await page.mouse.move(a[0] + 20, a[1] + 8); await page.mouse.move(b[0], b[1], { steps: 6 }); await page.mouse.up();
      await say("行程搬到3/21（五），只搬這一次");
      eq(label + "：拖走的只有那一次", [await on("2036-03-13"), await on("2036-03-20"), await on("2036-03-21"), await on("2036-03-28")], [["10:00 小組討論"], [], ["10:00 小組討論"], []]);
    }

    // 到幾點：打「10:00-12:00」就認得；開始往後移，結束跟著移；只改這一次照樣帶著
    await goto(page, base, "#/day/2036-03-18");
    await page.click(".ev-head .btn");
    await page.fill(".dialog textarea", "13:00-15:00 編的量測");
    const picks = () => page.$$eval(".dialog .pick", (e) => e.slice(0, 3).map((x) => x.value));
    eq(label + "：打的字認得幾點到幾點", await picks(), ["2036-03-18", "13:00", "15:00"]);
    ok(label + "：那條線說得出這段時間", /13:00–15:00/.test(await page.textContent('.strip-box[data-strip="day"]')), await page.textContent('.strip-box[data-strip="day"]'));
    const set = async (n, v) => { await page.fill(".dialog .pick >> nth=" + n, v); await page.dispatchEvent(".dialog .pick >> nth=" + n, "change"); };
    await set(1, "14:00");
    eq(label + "：開始往後移，結束跟著移", await picks(), ["2036-03-18", "14:00", "16:00"]);
    await set(2, "13:30");
    eq(label + "：結束比開始早：說一聲、不收", [await picks(), /結束要比 14:00 晚/.test(await page.textContent("#toast"))], [["2036-03-18", "14:00", ""], true]);
    await set(2, "17:00");
    await fits("有到幾點的視窗");
    await page.click('.dialog .btn.primary');
    await gone();
    eq(label + "：存好了，那一列看得到到幾點", [await on("2036-03-18"), await page.evaluate(() => DaybookStore.items().find((x) => x.text === "編的量測").end), /到 17:00/.test(await page.textContent('.row.event:has-text("編的量測")'))], [["14:00 編的量測"], "17:00", true]);
    await page.click('.row.event:has-text("編的量測") .text');
    await page.waitForSelector(".dialog");
    await set(1, "");
    eq(label + "：不寫時間，到幾點也收起來", [await picks(), await page.isVisible(".until")], [["2036-03-18", "", ""], false]);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await gone();
    await page.evaluate(() => { const S = DaybookStore, it = S.items().find((x) => x.text === "編的量測"); return S.save([DaybookCore.remove(it, S.ctx())]).then(() => 0); });

    // 今天的時間線：下一件、現在的位置會往前走
    await put([{ text: "換液氮", date: "2036-03-12", at: "14:00" }, { text: "買牛奶", date: "2036-03-12" }]);
    await goto(page, base, "#/day");
    await page.waitForSelector(".line-row .cry");
    eq(label + "：說下一件是什麼、還有多久", await page.textContent(".line-row .say"), "下一件 14:00 換液氮，還有 4 小時");
    const nowAt = () => page.evaluate(() => { const p = [...document.querySelectorAll(".line-row .cry path")].find((x) => /v30$/.test(x.getAttribute("d"))); return p ? +p.getAttribute("d").slice(1).split(" ")[0] : -1; });
    const was = await nowAt();
    await page.clock.fastForward("01:30:00");
    await page.clock.runFor(31000);
    await until(page, () => /還有 2 小時 (29|30) 分/.test(document.querySelector(".line-row .say").textContent));
    ok(label + "：「現在」往前移了", was > 0 && (await nowAt()) > was + 20, [was, await nowAt()]);
    await fits("時間線");
    await shot(page, kind + "-時間線-" + size.name);
    await goto(page, base, "#/day/2036-03-21");
    eq(label + "：沒有兩件寫時間的日子不出現", await page.locator(".line-row").count(), 0);

    // 每週回顧：這週、下週的行程先收著，點了才看得到名稱
    await goto(page, base, "#/week");
    const wk = page.locator('.row.fold:has-text("這週的行程")');
    ok(label + "：回顧列得出行程，名稱先收著", /這週的行程 \d 個/.test(await wk.textContent()) && (await page.locator('.row.fold:has-text("下週的行程")').count()) === 1 && (await page.locator(".row.event").count()) === 0);
    await wk.click();
    await until(page, () => [...document.querySelectorAll(".row.event .text")].some((x) => x.textContent === "看牙醫"));
    eq(label + "：展開就照天列出來", (await page.locator(".row.event").count()), +/(\d) 個/.exec(await wk.textContent())[1]);
    await fits("每週回顧的行程");

    // 開著過了半夜：網址沒變，「今天」要自己換成新的一天；會重複的也會提醒
    await goto(page, base, "#/day");
    if (size.name === "手機") {                                    // 寫到一半剛好跨過十二點：還是記在前一天
      await page.clock.fastForward("12:29:00");                   // 23:59
      await page.fill('[data-keep="day-note"]', "睡前寫的");
      await page.clock.fastForward("00:02:00");
      await say("過了十二點。正在寫的還是記在 3/12");
      eq(label + "：寫到半夜，頁面和打的字都還在", [await page.textContent(".date-num"), await page.textContent(".date-sub .rel"), await page.inputValue('[data-keep="day-note"]')], ["3/12", "昨天", "睡前寫的"]);
      await page.click('button:has-text("記下來")');
      await until(page, () => DaybookStore.items().some((x) => x.text === "睡前寫的" && x.date === "2036-03-12"));
      await page.click('button:has-text("回到今天")');
      await until(page, () => document.querySelector(".date-num").textContent === "3/13");
      ok(label + "：記在前一天；按「回到今天」就是新的一天", true);
      await page.clock.fastForward("09:48:00");
    } else await page.clock.fastForward("22:20:00");
    await page.clock.runFor(31000);
    await say("提醒.*小組討論　10:00，還有 (9|10) 分鐘");
    eq(label + "：換日以後就是新的一天", [await page.textContent(".date-num"), await page.textContent(".date-sub .rel")], ["3/13", "今天"]);
    await page.click(".row.event .text");
    await page.waitForSelector(".dialog");
    ok(label + "：開著視窗時提示在最上面，不會蓋住按鈕", await page.evaluate(() => { const t = document.getElementById("toast"), a = document.querySelector(".dialog .acts").getBoundingClientRect(), r = t.getBoundingClientRect(); return t.hidden || r.bottom <= a.top || r.top >= a.bottom; }));
    await page.click('#toast button:has-text("知道了")');
    await page.click('.dialog .btn:has-text("取消")');
    await goto(page, base, "#/plan");
    eq(label + "：這一週", await page.textContent("h1"), "3/10 – 3/16");
    await page.clock.fastForward(96 * 3600000);
    await page.clock.runFor(31000);
    await until(page, () => document.querySelector("h1").textContent === "3/17 – 3/23");
    ok(label + "：過了星期日，「這一週」也換了", (await page.textContent(".date-sub .rel")) === "這一週");
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }

  // 只看照片（示範資料，照片是畫的）
  for (const size of [{ name: "手機", w: 390, h: 844, touch: true }, { name: "電腦", w: 1280, h: 860, touch: false }]) {
    const label = kind + " 只看照片（" + size.name + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, hasTouch: size.touch, isMobile: size.touch, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(base + "?demo=lab#/journal");
    await page.waitForSelector("[data-wall]");
    const all = await page.evaluate(() => DaybookStore.items().filter((x) => x.t === "note" && x.pics).reduce((n, x) => n + x.pics.length, 0));
    await page.click("[data-wall]");
    await page.waitForSelector(".wall .thumb img");
    eq(label + "：每一張都在，只有照片", [await page.locator(".wall .thumb").count(), await page.locator(".row.note").count()], [all, 0]);
    ok(label + "：上面說有幾張", (await page.textContent(".subtitle")).startsWith(all + " 張照片"));
    await shown(page, ".wall .thumb img");
    eq(label + "：沒有超出畫面", await overflow(page), []);
    await shot(page, kind + "-照片牆-" + size.name);
    await page.fill('[data-keep="journal-q"]', "沒有這種東西");
    await until(page, () => !document.querySelector(".wall") && /這樣找沒有照片/.test(document.getElementById("main").textContent));
    await page.fill('[data-keep="journal-q"]', "");
    await until(page, (n) => document.querySelectorAll(".wall .thumb").length === n, all);
    await page.click(".wall .thumb >> nth=" + (all - 1));
    await shown(page, ".viewer img.photo");
    const from = await page.textContent(".photo-from");
    ok(label + "：看照片時說是哪一筆的", /\d\d:\d\d　\S/.test(from), from);
    await settled(page);
    eq(label + "：看照片沒有超出畫面", await overflow(page), []);
    await page.click(".photo-from");
    await until(page, () => /^#\/day/.test(location.hash) && !document.querySelector(".dialog") && !!document.querySelector(".row.note.hit"));
    ok(label + "：按了就到那一筆，看得到、亮著", await page.evaluate(() => { const r = document.querySelector(".row.note.hit").getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }));
    // 找東西：第一行看不到要找的字，就把有它的那一段拿出來、標起來
    await page.evaluate(() => { const a = document.querySelector('[aria-label="找東西"], #find'); a.click(); });
    await page.fill(".finder input", "冷卻水");
    await page.waitForSelector(".find .snip mark");
    eq(label + "：找得到內文，看得出在哪一句", [await page.textContent(".find .t"), await page.textContent(".find .snip mark"), await page.textContent(".find .s")], ["鍍膜機 X-1", "冷卻水", "記事本"]);
    await page.fill(".finder input", "supercurrent");
    await until(page, () => document.querySelectorAll(".find button").length === 1 && document.querySelector(".find .s").textContent === "文獻");
    await settled(page);
    eq(label + "：找東西沒有超出畫面", await overflow(page), []);
    await page.keyboard.press("Escape");
    await goto(page, base, "#/journal");
    await page.click("[data-wall]");
    ok(label + "：再按一次回到平常的樣子", (await page.locator(".row.note").count()) > 0 && !(await page.$(".wall")));
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** v0.6.0：樣品頁、每週回顧、記事本照片。 */
/** 行程一次填好幾天、排一整週（v0.56.0）。 */
/** v0.57.0：打「#」跳出用過的標籤，點了就填好；Esc 只收這一排；上鎖的空間沒有。 */
async function hashFlow(kind, browser, base) {
  for (const size of [{ name: "手機", w: 390, h: 844, touch: true }, { name: "窄手機", w: 320, h: 640, touch: true }, { name: "電腦", w: 1280, h: 860, touch: false }]) {
    const label = kind + " 打 # 選標籤（" + size.name + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, hasTouch: size.touch, isMobile: size.touch, locale: "zh-TW", timezoneId: "Asia/Taipei", reducedMotion: "reduce" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(base);
    await ready(page);
    await page.evaluate(async () => { const S = DaybookStore, C = DaybookCore; await S.save(["#A012 編的一", "#A012 編的二", "#B034 編的三", "#編的標籤 編的四"].map((text, i) => C.makeNote({ text, date: "2036-03-1" + i, at: "09:00", kind: "exp" }, S.ctx()))); });
    const shown = () => page.evaluate(() => { const b = document.querySelector(".tag-help"); return b.hidden ? null : [...b.querySelectorAll("[data-tag]")].map((x) => x.getAttribute("data-tag")); });
    const where = (sel) => page.evaluate((q) => { const b = document.querySelector(".tag-help").getBoundingClientRect(), e = document.querySelector(q).getBoundingClientRect(); return { left: b.left >= 0, right: b.right <= innerWidth, top: b.top >= 0, bottom: b.bottom <= innerHeight, near: b.bottom > e.top - 60 && b.top < e.bottom + 60 }; }, sel);
    const fine = { left: true, right: true, top: true, bottom: true, near: true };

    // 新增待辦：打一半 → 點 → 填好，後面多一個空格
    await goto(page, base, "#/day");
    await page.click('[data-keep="day-todo"]');
    const box = await page.evaluate(() => { document.activeElement.id = "typing"; return "#typing"; });
    await page.keyboard.type("量 #");
    await until(page, () => !document.querySelector(".tag-help").hidden);
    eq(label + "：只打 # 就給用過的，常用的在前", (await shown())[0], "A012");
    await page.keyboard.type("a1");
    eq(label + "：打一半只剩像的（少打 0 也認得）", await shown(), ["A012"]);
    eq(label + "：在格子旁邊、在畫面裡", await where(box), fine);
    await shot(page, kind + "-" + size.w + "-打井字");
    await page.click('.tag-help [data-tag="A012"]');
    eq(label + "：填好了、游標還在格子裡、那一排收起來", await page.evaluate(() => [document.querySelector("#typing").value, document.activeElement.id, document.querySelector(".tag-help").hidden]), ["量 #A012 ", "typing", true]);
    await page.keyboard.type("的電阻");
    await page.keyboard.press("Enter");
    await until(page, () => DaybookStore.items().some((i) => i.t === "todo" && i.text === "量 #A012 的電阻" && i.tags[0] === "A012"));

    // 小視窗裡：Esc 只收這一排；電腦按 Tab 填第一個；打完整的不擋 Tab
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press("j");
    await page.waitForSelector(".dialog textarea");
    await page.click(".dialog textarea");
    await page.keyboard.type("今天 #b");
    await until(page, () => !document.querySelector(".tag-help").hidden);
    eq(label + "：小視窗裡也在格子旁邊", await where(".dialog textarea"), fine);
    await page.keyboard.press("Escape");
    eq(label + "：Esc 只收這一排，視窗和字還在", [await shown(), await page.inputValue(".dialog textarea")], [null, "今天 #b"]);
    await page.keyboard.type("0");
    await until(page, () => !document.querySelector(".tag-help").hidden);
    await page.keyboard.press("Tab");
    eq(label + "：Tab 填第一個", await page.inputValue(".dialog textarea"), "今天 #B034 ");
    await page.keyboard.type("#a012");
    eq(label + "：已經打完整的不再給別的", await shown(), null);
    await page.keyboard.type(" https://a.example/x#a");
    eq(label + "：網址裡的 # 不算", await shown(), null);
    // 字很多、游標在很下面：跟著游標，不蓋住正在打的那一行
    await page.fill(".dialog textarea", "編的一行\n".repeat(6));
    await page.keyboard.type("#編");
    await until(page, () => !document.querySelector(".tag-help").hidden);
    eq(label + "：很多行時跟著游標", await where(".dialog textarea"), fine);
    await shot(page, kind + "-" + size.w + "-打井字-多行");
    eq(label + "：沒有超出畫面", await overflow(page), []);
    eq(label + "：沒有錯誤", problems, []);
    await ctx.close();
  }
}

/** v0.57.0：捲動時上面寫著哪一段、可以跳；內容不從選單底下露出來；一排選項左右滑；日期不斷開；一個倒數用整條。 */
async function edgeFlow(kind, browser, base) {
  for (const size of [{ name: "手機", w: 390, h: 844, touch: true }, { name: "窄手機", w: 320, h: 640, touch: true }, { name: "電腦", w: 1280, h: 860, touch: false }]) {
    const label = kind + " 捲動和選項（" + size.name + "）", problems = [], phone = size.touch;
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, hasTouch: size.touch, isMobile: size.touch, locale: "zh-TW", timezoneId: "Asia/Taipei", reducedMotion: "reduce" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });                      // 2036-03-12 星期三 10:00
    await page.goto(base);
    await ready(page);
    await page.evaluate(async () => {
      const S = DaybookStore, C = DaybookCore, l = [];
      const todo = (text, date, more) => l.push(C.makeTodo(Object.assign({ text, date }, more), S.ctx()));
      for (let i = 0; i < 18; i++) { todo("編的今天第 " + i + " 項", "2036-03-12"); todo("編的明天第 " + i + " 項", "2036-03-13"); todo("編的以後第 " + i + " 項", "2036-04-" + String(i + 1).padStart(2, "0")); todo("編的沒排第 " + i + " 項", ""); }      // 夠長：字型比較矮的機器上，要看的那一列也捲得到最上面
      todo("編的海報截止日期", "2036-04-20", { cd: 1 });
      ["編號甲", "編號乙"].forEach((t) => l.push(C.makeNote({ text: "#" + t + " 編的一句", date: "2036-03-12", at: "09:00", kind: "exp" }, S.ctx())));
      l.push(C.makePage({ title: "每週回顧 2036-03-10", text: "1. 編的步驟一\n2. 編的步驟二" }, S.ctx()), C.makePage({ title: "編的清單", text: "[ ] 甲\n[x] 乙" }, S.ctx()), C.makePage({ title: "編的參數", text: "溫度：4 K\n電流：1 uA\n磁場：3 T" }, S.ctx()));
      await S.save(l);
    });
    const at = () => page.evaluate(() => { const w = document.querySelector(".where"); return w.classList.contains("on") ? w.querySelector("b").textContent : ""; });
    const until_ = (v) => until(page, (x) => { const w = document.querySelector(".where"); return (w.classList.contains("on") ? w.querySelector("b").textContent : "") === x; }, v);
    /** 捲到那一段的第八列在上面，等那一顆寫著那一段。用第幾列找：同一秒存的順序每次不一樣，用名字找可能剛好是那一段的第一列（標題還看得到，那一顆本來就不該出現）。 */
    const row = (want) => until(page, (x) => {
      const h = [...document.querySelectorAll(".row.label")].find((y) => y.querySelector("h2").textContent === x), w = document.querySelector(".where");
      let r = h, at;
      for (let i = 0; r && i < 8; i++) r = r.nextElementSibling;
      if (!r) return false;
      at = r.getBoundingClientRect().top;
      if (Math.abs(at - 60) > 2) { scrollTo(0, scrollY + at - 60); return false; }
      return w.classList.contains("on") && w.querySelector("b").textContent === x;
    }, want);

    for (const look of ["gem", "book", "cute"]) {
      await page.evaluate((v) => { DaybookStore.setPref("look", v); document.documentElement.setAttribute("data-look", v); }, look);
      await goto(page, base, "#/day");
      await goto(page, base, "#/todos");
      await page.evaluate(() => scrollTo(0, 0));
      await until_("");
      eq(label + "：" + look + " 在最上面時沒有那一顆", await at(), "");
      await row("明天");
      await row("之後");
      ok(label + "：" + look + " 寫著有幾項", /\d+ 項/.test(await page.textContent(".where")), await page.textContent(".where"));
      eq(label + "：" + look + " 那一顆在畫面裡、按得到", await page.evaluate(() => { const r = document.querySelector(".where").getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.top >= 0 && r.left >= 0 && r.right <= innerWidth && !!(e && e.closest(".where")); }), true);
      await settled(page);
      eq(label + "：" + look + " 沒有超出畫面", await overflow(page), []);
      await shot(page, kind + "-" + size.w + "-哪一段-" + look);
      if (phone && look !== "book") {                              // 選單底下那一條：捲到哪裡都一樣，看不到內容
        const strip = async () => {
          shooting++;                                              // 和 shot 一樣：WebKit 拍圖的那一下會印一行樣式的錯誤，不是頁面自己的
          try {
            const p = (await page.screenshot({ clip: { x: 20, y: size.h - 8, width: size.w - 40, height: 8 }, caret: "initial" })).toString("base64");
            await new Promise((r) => setTimeout(r, 80));
            return p;
          } finally { shooting--; }
        };
        const a = await strip();
        await page.evaluate(() => scrollBy(0, 37));
        await settled(page);
        ok(label + "：" + look + " 選單底下不露出內容", a === await strip());
      }
    }
    await page.evaluate(() => { DaybookStore.setPref("look", "gem"); document.documentElement.setAttribute("data-look", "gem"); });
    // 按一下跳到別段：標題就在最上面，看得到
    await row("明天");
    await page.click(".where");
    await page.waitForSelector(".dialog .jump");
    ok(label + "：列出每一段，現在這段有標", (await texts(page, ".jump b")).slice(0, 4).join() === "最上面,今天,明天,之後" && await page.textContent(".jump [aria-current] b") === "明天", (await texts(page, ".jump b")).join());
    await shot(page, kind + "-" + size.w + "-跳到哪一段");
    await page.click('.jump button:has(b:text-is("之後"))');
    await page.waitForSelector(".dialog", { state: "detached" });
    await until(page, () => { const h = [...document.querySelectorAll(".row.label h2")].find((x) => x.textContent === "之後").getBoundingClientRect(); return h.top >= 0 && h.top < 60; });
    await until_("");                                              // 標題自己看得到，不用那一顆
    await row("之後");
    await page.click(".where");
    await page.click('.jump button:has(b:text-is("最上面"))');
    await until(page, () => scrollY === 0);
    eq(label + "：電腦上下不蓋淡出，手機有", await page.evaluate(() => getComputedStyle(document.querySelector(".edge.bot")).display !== "none"), phone);
    eq(label + "：淡出那一層按得穿", await page.evaluate(() => [...document.querySelectorAll(".edge")].every((e) => getComputedStyle(e).pointerEvents === "none")), true);

    // 只有一個倒數：一整條，有日期
    await goto(page, base, "#/day");
    await page.waitForSelector(".togo.n1");
    const togo = await page.evaluate(() => { const b = document.querySelector(".togo button").getBoundingClientRect(), n = document.querySelector(".togo .nm"), o = document.querySelector(".togo").parentNode.getBoundingClientRect(); return { part: b.width / Math.min(460, o.width), high: b.height, cut: n.scrollWidth > n.clientWidth + 1, day: document.querySelector(".on-day").textContent }; });
    ok(label + "：一個倒數用整條，寫得完", togo.part > .75 && togo.high < 90 && !togo.cut && togo.day === "4/20（日）", JSON.stringify(togo));

    // 記事本：選項一排、還有的那邊淡出、選到的看得到；日期不斷開
    await goto(page, base, "#/book");
    await page.waitForSelector('.one[data-one="book"]');
    const line = () => page.evaluate(() => { const o = document.querySelector('.one[data-one="book"]'), on = o.querySelector('[aria-pressed="true"]').getBoundingClientRect(), r = o.getBoundingClientRect(); return { tops: new Set([...o.children].map((x) => Math.round(x.getBoundingClientRect().top))).size, more: o.getAttribute("data-more"), seen: on.left >= r.left - 1 && on.right <= Math.min(innerWidth, r.right) + 1, over: o.scrollWidth > o.clientWidth + 4 }; });
    let l = await line();
    ok(label + "：選項只有一排", !phone || l.tops === 1, JSON.stringify(l));
    eq(label + "：放不下的那邊淡出，放得下就不淡", l.more, l.over ? "right" : "");
    await page.click('[data-tab="link"]');
    await until(page, () => document.querySelector('[data-tab="link"]').getAttribute("aria-pressed") === "true");
    l = await line();
    ok(label + "：選了最後一個，畫面重畫以後還看得到它", l.seen, JSON.stringify(l));
    await page.click('[data-tab=""]');
    await until(page, () => document.querySelector('[data-tab=""]').getAttribute("aria-pressed") === "true");
    eq(label + "：標題的日期在同一行，字沒有變", await page.evaluate(() => { const t = [...document.querySelectorAll(".title-line")].find((x) => x.textContent === "每週回顧 2036-03-10"); return t ? t.querySelector(".nb").getClientRects().length : -1; }), 1);
    eq(label + "：記事本沒有超出畫面", await overflow(page), []);
    await shot(page, kind + "-" + size.w + "-一排選項");

    // 樣品：三個選一個
    await goto(page, base, "#/samples");
    await page.click('[data-sort="open"]');
    await until(page, () => document.querySelector('[data-sort="open"]').getAttribute("aria-pressed") === "true");
    eq(label + "：三格都寫得完", await page.evaluate(() => [...document.querySelectorAll("[data-sort]")].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent)), []);
    eq(label + "：樣品沒有超出畫面", await overflow(page), []);

    // 上一週、下一週一定在同一行；換週時按鈕不會跟著「這一週」跳開
    for (const hash of ["#/plan", "#/week"]) {
      await goto(page, base, hash);
      const arrows = () => page.evaluate(() => [...document.querySelectorAll(".sheet-head .duo .icon-btn")].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; }));
      await settled(page);
      const a = await arrows();
      await page.click('.sheet-head [aria-label="下一週"]');
      await page.waitForSelector('.sheet-head .btn:text-is("這一週")');
      await settled(page);
      const b = await arrows();
      ok(label + "：" + hash + " 左右兩顆在同一行，換週以後還在原位", a.length === 2 && a[0][1] === a[1][1] && (!phone || JSON.stringify(a) === JSON.stringify(b)), JSON.stringify([a, b]));
      eq(label + "：" + hash + " 沒有超出畫面", await overflow(page), []);
    }

    // 設定也看得到現在在哪一段
    await goto(page, base, "#/settings");
    await page.evaluate(() => { const h = [...document.querySelectorAll(".set > h2")].find((x) => x.textContent === "外觀"); scrollTo(0, scrollY + h.getBoundingClientRect().top + 160); });
    await until_("外觀");
    // 放了照片：淡出那一層是把同一張畫過去（不再讀一次網址，換照片時舊的可能剛收回去），選單底下一樣看不到內容
    if (phone) {
      const pic = Buffer.from(await page.evaluate(() => new Promise((r) => { const c = document.createElement("canvas"); c.width = 1600; c.height = 900; const g = c.getContext("2d"); g.fillStyle = "#c04040"; g.fillRect(0, 0, 800, 900); g.fillStyle = "#4060c0"; g.fillRect(800, 0, 800, 900); g.fillStyle = "#9080a8"; g.fillRect(0, 0, 1600, 120); c.toBlob((b) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(b); }, "image/jpeg", .92); })), "base64");
      await goto(page, base, "#/settings");
      await page.setInputFiles('[data-pick="all"]', [{ name: "a.jpg", mimeType: "image/jpeg", buffer: pic }]);
      await until(page, () => document.querySelectorAll(".edge.bot canvas").length === document.querySelectorAll("#bg > .bg-pic:last-child img").length && document.querySelectorAll(".edge.bot canvas").length > 0);
      eq(label + "：淡出那一層沒有自己去讀照片", await page.evaluate(() => document.querySelectorAll(".edge img").length), 0);
      eq(label + "：上下兩邊的照片和背景同一個位置", await page.evaluate(() => { const a = document.querySelector("#bg > .bg-pic:last-child img:not(.fill)").getBoundingClientRect(); return [...document.querySelectorAll(".edge canvas:not(.fill)")].filter((c) => { const b = c.getBoundingClientRect(); return Math.abs(a.top - b.top) > 1.5 || Math.abs(a.width - b.width) > 1.5 || Math.abs(a.height - b.height) > 1.5; }).length; }), 0);
      await goto(page, base, "#/todos");
      await row("明天");
      await settled(page);
      await shot(page, kind + "-" + size.w + "-哪一段-照片");
    }
    eq(label + "：沒有錯誤", problems, []);
    await ctx.close();
  }
}

async function spanFlow(kind, browser, base) {
  for (const size of [{ name: "手機", w: 390, h: 844, touch: true }, { name: "窄手機", w: 320, h: 640, touch: true }, { name: "電腦", w: 1280, h: 860, touch: false }]) {
    const label = kind + " 一次填好幾天（" + size.name + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, hasTouch: size.touch, isMobile: size.touch, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });                      // 2036-03-12 星期三 10:00
    await page.goto(base);
    await ready(page);
    const on = (day) => page.evaluate((d) => DaybookCore.dayEvents(DaybookStore.items(), [], d).map((e) => (e.at ? e.at + (e.end ? "-" + e.end : "") + " " : "") + e.text), day);
    const say = (re) => until(page, (x) => new RegExp(x).test(document.getElementById("toast").textContent) && !document.getElementById("toast").hidden, re);
    const fits = async (what) => { await settled(page); eq(label + "：" + what + "沒有超出畫面", await overflow(page), []); };
    const gone = () => page.waitForSelector(".dialog", { state: "detached" });
    const sd = (d) => '.dialog [data-sd="' + d + '"]', lit = () => page.locator(".dialog .sd-in").count();
    const wkl = (d) => '.dialog [data-wkl="' + d + '"]', whens = (d) => texts(page, '[data-wkl-day="' + d + '"] .wkl-when');
    await goto(page, base, "#/day");
    const add = async () => { await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.keyboard.press("e"); await page.waitForSelector(".dialog .sd"); };

    // 點頭尾兩天：那七天每天一次；一開始沒有「到幾點」的空格子
    await add();
    await page.fill(".dialog textarea", "編的量測");
    eq(label + "：打開是今天，一格一天", [await page.locator(".dialog [data-sd]").count(), await page.locator(sd("2036-03-12") + ".sd-a.sd-b").count(), await page.isVisible('.dialog input[aria-label="到幾點（可以不填）"]')], [35, 1, false]);
    await page.click(sd("2036-03-17"));
    ok(label + "：說還可以點最後一天", /再點後面的一天/.test(await page.textContent(".dialog .sd-say")));
    await page.click(sd("2036-03-23"));
    eq(label + "：那七天亮起來", [await lit(), /3\/17（一）到 3\/23（日） 7 天，每天一次/.test(await page.textContent(".dialog .sd-span"))], [7, true]);
    eq(label + "：重複那一塊收起來", await page.isVisible(".dialog [data-rep]"), false);
    await page.click('.dialog [data-work="1"]');
    eq(label + "：只有平日就是 5 天，六、日不亮", [/5 天/.test(await page.textContent(".dialog .sd-span")), await lit()], [true, 5]);
    await page.fill('.dialog input[aria-label="時間"]', "14:00");
    await page.dispatchEvent('.dialog input[aria-label="時間"]', "change");
    eq(label + "：選好時間，日子還在", await lit(), 5);
    await page.click(".dialog [data-end-add]");
    eq(label + "：按了才有到幾點，先放一小時後", await page.inputValue('.dialog input[aria-label="到幾點（可以不填）"]'), "15:00");
    await page.fill('.dialog input[aria-label="到幾點（可以不填）"]', "17:30");
    await page.dispatchEvent('.dialog input[aria-label="到幾點（可以不填）"]', "change");
    await fits("選好幾天的視窗");
    await shot(page, kind + "-選好幾天-" + size.name);
    await page.click(".dialog .btn.primary");
    await gone();
    await say("3/17 到 3/21 的平日 14:00–17:30　編的量測");
    eq(label + "：平日都有，六、日和之後沒有，只存一項", [await on("2036-03-16"), await on("2036-03-17"), await on("2036-03-21"), await on("2036-03-22"), await on("2036-03-24"), await page.evaluate(() => DaybookStore.items().filter((x) => x.t === "event").length)],
      [[], ["14:00-17:30 編的量測"], ["14:00-17:30 編的量測"], [], [], 1]);
    await page.click('#toast button:has-text("復原")');
    await until(page, () => !DaybookStore.items().some((x) => x.t === "event"));

    // 快捷：下一整週，沒寫時間＝整天；字裡寫了哪一天，就只有那一天；再點一次從頭選
    await add();
    await page.fill(".dialog textarea", "編的旅行");
    await page.click('.dialog .sd-quick .chip:has-text("下一整週")');
    eq(label + "：下一整週", [await lit(), await page.getAttribute('.dialog .sd-quick .chip:has-text("下一整週")', "aria-pressed")], [7, "true"]);
    await page.fill(".dialog textarea", "明天 10:00 編的看診");
    eq(label + "：字裡寫了明天，就只有明天", [await lit(), await page.locator(sd("2036-03-13") + ".sd-a.sd-b").count(), await page.isVisible(".dialog [data-rep] >> nth=0")], [0, 1, true]);
    await page.fill(".dialog textarea", "編的旅行");
    await page.click(sd("2036-03-28"));
    await page.click(sd("2036-03-30"));
    await page.click(sd("2036-03-26"));
    eq(label + "：第三下從頭選", [await lit(), await page.inputValue('.dialog input[aria-label="日期"]')], [0, "2036-03-26"]);
    await page.click(sd("2036-03-28"));
    await page.click(".dialog .btn.primary");
    await gone();
    eq(label + "：三天整天的", [await on("2036-03-25"), await on("2036-03-26"), await on("2036-03-28"), await on("2036-03-29")], [[], ["編的旅行"], ["編的旅行"], []]);

    // 直接打「3/31-4/2」也是好幾天；打完還是可以自己點別天
    await add();
    await page.fill(".dialog textarea", "3/31-4/2 9:00-18:00 編的研討會");
    eq(label + "：字裡寫了好幾天，小月曆跟著亮，時間也認到", [await lit(), await page.locator(sd("2036-03-31") + ".sd-a").count(), await page.locator(sd("2036-04-02") + ".sd-b").count(), await page.inputValue('.dialog input[aria-label="時間"]'), await page.inputValue('.dialog input[aria-label="到幾點（可以不填）"]')], [3, 1, 1, "09:00", "18:00"]);
    await page.click(".dialog .btn.primary");
    await gone();
    eq(label + "：名稱裡沒有留下日期", [await on("2036-03-30"), await on("2036-03-31"), await on("2036-04-02"), await on("2036-04-03")], [[], ["09:00-18:00 編的研討會"], ["09:00-18:00 編的研討會"], []]);
    await add();
    await page.fill(".dialog textarea", "3/31-4/2 編的研討會");
    await page.click(sd("2036-04-07"));
    eq(label + "：自己點的比字裡寫的優先", [await lit(), await page.inputValue('.dialog input[aria-label="日期"]')], [0, "2036-04-07"]);
    await page.click(".dialog .btn.primary");
    await gone();
    eq(label + "：放在點的那一天", [await on("2036-04-01"), await on("2036-04-07")], [["09:00-18:00 編的研討會"], ["編的研討會"]]);

    // 排一整週：剛才打的放在那一天；Enter 多一行；每天都有的寫一次；換週不會不見
    await add();
    await page.fill(".dialog textarea", "編的早會");
    await page.click('.dialog [data-week-open="quick"]');
    await page.waitForSelector(".dialog .wkl-day");
    eq(label + "：這一週剩下的日子，打好的字跟著過來", [await page.locator(".wkl-day").count(), await page.inputValue(wkl("2036-03-12"))], [5, "編的早會"]);
    await page.click('.dialog .chip:has-text("下一週")');
    eq(label + "：下一週有七天", await page.locator(".wkl-day").count(), 7);
    await page.fill(wkl("2036-03-17"), "14:00 編的組會");
    await page.press(wkl("2036-03-17"), "Enter");
    eq(label + "：Enter 在同一天多一行，游標在裡面", await page.evaluate(() => [document.activeElement.getAttribute("data-wkl"), [...document.querySelectorAll('[data-wkl="2036-03-17"]')].indexOf(document.activeElement)]), ["2036-03-17", 1]);
    await page.keyboard.type("晚上7點到9點 編的羽球");
    await page.fill(wkl("2036-03-18"), "9-12 編的實驗");
    await page.fill(wkl("2036-03-19"), "7-11 領包裹");
    await page.fill(wkl("each"), "8-9 編的晨會");
    eq(label + "：右邊寫認成幾點", [await whens("2036-03-17"), await whens("2036-03-18"), await whens("2036-03-19")], [["14:00", "19:00–21:00"], ["09:00–12:00"], ["整天"]]);
    ok(label + "：按鈕說有幾個", /6 個/.test(await page.textContent(".dialog [data-wkl-save]")), await page.textContent(".dialog [data-wkl-save]"));
    await page.click('.dialog button[aria-label="後一週"]');
    await page.click('.dialog button[aria-label="前一週"]');
    eq(label + "：換週再回來還在", await page.inputValue(wkl("2036-03-18")), "9-12 編的實驗");
    await fits("排一整週");
    await shot(page, kind + "-排一整週-" + size.name);
    // 不小心關掉，打的字還在
    await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
    await gone();
    await goto(page, base, "#/plan/2036-03-17");
    await page.click('[data-week-open="plan"]');
    await page.waitForSelector(".dialog .wkl-day");
    eq(label + "：關掉再打開還在", await page.inputValue(wkl("2036-03-18")), "9-12 編的實驗");
    await page.click(".dialog [data-wkl-save]");
    await gone();
    await say("放進 6 個行程");
    eq(label + "：都放進去了", [await on("2036-03-12"), await on("2036-03-17"), await on("2036-03-18"), await on("2036-03-19"), await on("2036-03-21"), await on("2036-03-22")],
      [["編的早會"], ["08:00-09:00 編的晨會", "14:00 編的組會", "19:00-21:00 編的羽球"], ["08:00-09:00 編的晨會", "09:00-12:00 編的實驗"], ["7-11 領包裹", "08:00-09:00 編的晨會"], ["08:00-09:00 編的晨會"], []]);
    eq(label + "：排一週那一頁沒有超出畫面", await overflow(page), []);

    // 照上週：不會重複的搬過來，會重複的不搬；復原以後字還在
    await page.evaluate(() => { location.hash = "#/plan/2036-03-24"; });
    await page.click('[data-week-open="plan"]');
    await page.waitForSelector(".dialog .wkl-day");
    await page.click("[data-wkl-last]");
    eq(label + "：照上週", [await page.$$eval(wkl("2036-03-24"), (e) => e.map((x) => x.value)), await page.inputValue(wkl("2036-03-25")), await page.inputValue(wkl("each"))], [["14:00 編的組會", "19:00-21:00 編的羽球"], "09:00-12:00 編的實驗", ""]);
    await page.click(".dialog [data-wkl-save]");
    await gone();
    eq(label + "：下一週也有了", await on("2036-03-25"), ["09:00-12:00 編的實驗"]);
    await page.click('#toast button:has-text("復原")');
    await until(page, () => DaybookCore.dayEvents(DaybookStore.items(), [], "2036-03-25").length === 0);
    await page.click('[data-week-open="plan"]');
    await page.waitForSelector(".dialog .wkl-day");
    eq(label + "：復原以後打的字還在", await page.inputValue(wkl("2036-03-25")), "09:00-12:00 編的實驗");
    await page.fill(wkl("2036-03-25"), "");
    await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
    await gone();

    // 修改：同一個小月曆，只選一天
    await goto(page, base, "#/day/2036-03-18");
    await page.click('.row.event:has-text("編的實驗") .text');
    await page.waitForSelector(".dialog .sd");
    eq(label + "：修改的時候有到幾點就看得到", await page.inputValue('.dialog input[aria-label="到幾點（可以不填）"]'), "12:00");
    await page.click(sd("2036-03-20"));
    await page.click(sd("2036-03-21"));
    eq(label + "：修改只選一天", await lit(), 0);
    if (!size.touch) {                                            // 鍵盤：方向鍵走，走出去就換月
      await page.focus(sd("2036-03-21"));
      await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
      eq(label + "：方向鍵選日子", await page.inputValue('.dialog input[aria-label="日期"]'), "2036-03-29");
    }
    await fits("修改行程");
    await page.click(".dialog .btn.primary");
    await gone();
    eq(label + "：搬過去了", [await on("2036-03-18"), (await on(size.touch ? "2036-03-21" : "2036-03-29")).filter((x) => /實驗/.test(x))], [["08:00-09:00 編的晨會"], ["09:00-12:00 編的實驗"]]);
    eq(label + "：沒有錯誤、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

async function sampleFlow(kind, browser, base) {
  const label = kind + " 樣品頁和回顧";
  console.log("手機版（網站）：" + label);
  const problems = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: "zh-TW", timezoneId: "Asia/Taipei" });
  const page = await ctx.newPage();
  watch(page, label, base, problems);
  await page.clock.install({ time: NOW });
  await page.goto(base);
  await ready(page);
  await page.evaluate(() => {                                     // 2036-03-12 是星期三：這週 3/10–3/16
    const S = DaybookStore, C = DaybookCore, x = S.ctx(), n = (text, date, kind) => C.makeNote({ text, date, kind, time: "09:30" }, x);
    const done = C.edit(C.makeTodo({ text: "蒸鍍 #A012", date: "2036-03-10" }, x), { done: true, doneOn: "2036-03-11" }, x);
    return S.save([n("降溫 #a012 到 4 K", "2036-03-11", "exp"), n("上個月量 #A012 的 RT", "2036-02-20", "exp"), n("別的樣品 #B034", "2036-03-12"), done,
      C.makeTodo({ text: "量 #A012 的 IV", date: "2036-03-09" }, x), C.makeTodo({ text: "寄 #A012 出去", date: "2036-03-18" }, x), C.makeTodo({ text: "#A012 的圖重畫" }, x),
      C.makePage({ title: "樣品清單", text: "#A012 在 3 號盒" }, x)]).then(() => 0);
  });
  // 在日誌裡點標籤 → 那個樣品的頁
  await goto(page, base, "#/day/2036-03-11");
  await page.click(".row.note .tag");
  await until(page, () => decodeURIComponent(location.hash).toLowerCase() === "#/tag/a012");
  await page.waitForSelector(".title");
  const sub = await page.textContent(".subtitle");
  ok(label + "：樣品頁有日誌、待辦、日期範圍", /2 筆日誌/.test(sub) && /4 項待辦（3 項還沒做）/.test(sub) && /2\/20 – 3\/18/.test(sub), sub);
  eq(label + "：時間軸新的在前", await texts(page, ".row.day-head .gut"), ["3/18", "3/11", "3/9", "2/20"]);
  ok(label + "：沒日期的待辦、記事也在", (await texts(page, ".row.label h2")).join().includes("沒排日期的待辦,記事本") && !(await page.textContent("#main")).includes("B034"));
  await page.click('button:has-text("寫一筆")');
  ok(label + "：寫一筆會先帶標籤", /^#a012 $/i.test(await page.inputValue(".dialog textarea")), await page.inputValue(".dialog textarea"));
  await page.keyboard.type("看起來乾淨");
  await page.setInputFiles('.dialog input[accept="image/*"]', [await PNG(page, 900, 600)]);
  await until(page, () => document.querySelectorAll(".dialog .held").length === 1);
  await page.click('.dialog button:has-text("記下來")');
  await page.waitForSelector(".dialog", { state: "detached" });
  await shown(page, ".thumbs.flat img");
  eq(label + "：樣品頁沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-樣品頁");

  // 結案：寫一句結論 → 收到總覽最下面；重新打開 → 復原
  await page.click('.head-tools button:text-is("結案")');
  await page.keyboard.type("量完了，Tc 大約 4 K");
  eq(label + "：結案的視窗沒有超出畫面", await overflow(page), []);
  await page.click('.dialog button:text-is("結案")');
  await page.waitForSelector(".row.closed");
  ok(label + "：樣品頁最上面有結論", (await page.textContent(".row.closed")).includes("2036") && (await page.textContent(".row.closed")).includes("Tc 大約 4 K"), await page.textContent(".row.closed"));
  await shot(page, kind + "-結案");
  await goto(page, base, "#/samples");
  await until(page, () => document.querySelectorAll(".row.sample").length === 1);
  await page.click(".row.fold");
  await until(page, () => document.querySelectorAll(".row.sample").length === 2);
  ok(label + "：總覽寫著結論和結案的日期", /Tc 大約 4 K/.test(await page.textContent(".row.sample:nth-last-child(2)")) && /3\/12 結案/.test(await page.textContent(".row.sample:nth-last-child(2)")), await page.textContent(".row.sample:nth-last-child(2)"));
  await page.click('[data-sort="name"]');
  await until(page, () => document.querySelector('[data-sort][aria-pressed="true"]').textContent === "照編號");
  eq(label + "：總覽沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-總覽結案");
  await page.click(".row.sample:nth-last-child(2)");
  await page.click('.row.closed button:text-is("重新打開")');
  await page.waitForSelector(".row.closed", { state: "detached" });
  await page.click('#toast button:text-is("復原")');
  await page.waitForSelector(".row.closed");
  await page.click('.row.closed button:text-is("重新打開")');
  await page.waitForSelector(".row.closed", { state: "detached" });
  ok(label + "：可以重新打開、復原", true);
  // 結案時把沒做完的一起完成；一次復原
  const undone = () => page.evaluate(() => DaybookStore.items().filter((i) => i.t === "todo" && !i.done && (i.tags || []).some((t) => t.toLowerCase() === "a012")).length);
  const had = await undone();
  await page.click('.head-tools button:text-is("結案")');
  eq(label + "：列出沒做完的，預設留著", [await page.locator(".left-todos li").count() > 0, await page.getAttribute('.left-todos [data-how="keep"]', "aria-pressed")], [true, "true"]);
  await page.click('.left-todos [data-how="done"]');
  eq(label + "：有待辦的結案視窗沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-結案待辦");
  await page.click('.dialog button:text-is("結案")');
  await page.waitForSelector(".row.closed");
  await until(page, () => /完成 \d+ 項/.test(document.getElementById("toast").textContent));
  ok(label + "：一起完成了", (await undone()) < had, [had, await undone()]);
  await page.click('#toast button:text-is("復原")');
  await page.waitForSelector(".row.closed", { state: "detached" });
  eq(label + "：一次復原（結案和待辦都回來）", await undone(), had);

  // 每週回顧
  await goto(page, base, "#/week");
  await page.waitForSelector(".nums");
  eq(label + "：這一週是星期一到星期日", await page.textContent(".title"), "3/10 – 3/16");
  eq(label + "：做完、日誌、照片、還沒做", await texts(page, ".nums b"), ["1", "3", "1", "1"]);
  ok(label + "：寫到哪些樣品", (await texts(page, "#main .chip")).join().startsWith("#A012　2") || (await texts(page, "#main .chip")).join().toLowerCase().startsWith("#a012　2"), await texts(page, "#main .chip"));
  eq(label + "：分段", await texts(page, ".row.label h2"), ["這週重點", "下週計畫", "寫到的樣品", "這週的照片", "還沒做的", "做完的", "下週排了的"]);
  eq(label + "：回顧頁沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-每週回顧");
  await page.click('button[aria-label="上一週"]');
  await until(page, () => document.querySelector(".title").textContent === "3/3 – 3/9");
  await page.click('button:text-is("這一週")');
  await until(page, () => document.querySelector(".title").textContent === "3/10 – 3/16");
  ok(label + "：上一週、回到這一週", true);

  // 記事本的照片：新的一頁一次選三張、拿掉一張、標註；重新整理還在
  await goto(page, base, "#/book/new");
  await page.waitForSelector(".page-title");
  await page.fill(".page-title", "儀器照片");
  const three = [await PNG(page, 900, 600), await PNG(page, 600, 900), await PNG(page, 500, 500)];
  // v0.40.0：照片故意存得慢，標題的自動儲存（0.6 秒）一定會在中間發生——以前會變成兩頁（一頁只有標題、一頁只有照片）
  await page.evaluate(() => { const S = DaybookStore, old = S.keepPics; window.__slow = () => { S.keepPics = old; }; S.keepPics = (ids) => new Promise((ok) => setTimeout(ok, 450)).then(() => old.call(S, ids)); });
  await page.setInputFiles('.head-tools input[accept="image/*"]', three);
  await until(page, () => { const p = DaybookStore.items().find((i) => i.title === "儀器照片"); return p && p.pics && p.pics.length === 3 && document.querySelectorAll(".editor .held").length === 3; });
  eq(label + "：沒有多出別的頁", await page.evaluate(() => DaybookStore.items().filter((i) => i.t === "page").length), 2);
  await page.click(".editor .held:nth-child(3) .drop");
  await until(page, () => DaybookStore.items().find((i) => i.title === "儀器照片").pics.length === 2);
  // 已經有的頁：打字的同時加照片，最後那一張也要記進去、字也不能少
  await page.fill(".page-title", "儀器照片");
  await page.fill(".page-text", "先打的字");
  await page.setInputFiles('.head-tools input[accept="image/*"]', [three[2]]);
  await until(page, () => { const l = DaybookStore.items().filter((i) => i.t === "page" && i.title === "儀器照片"); return l.length === 1 && l[0].pics.length === 3 && l[0].text === "先打的字"; });
  await page.waitForTimeout(900);
  eq(label + "：打字和加照片同時發生：還是同一頁，照片和字都在", await page.evaluate(() => DaybookStore.items().filter((i) => i.title === "儀器照片").map((i) => [i.pics.length, i.text])), [[3, "先打的字"]]);
  await page.evaluate(() => window.__slow());
  await page.click(".editor .held:nth-child(3) .drop");
  await until(page, () => DaybookStore.items().find((i) => i.title === "儀器照片").pics.length === 2);
  await page.fill(".page-text", "接頭在左邊");
  await until(page, () => /已儲存/.test(document.querySelector(".saved").textContent) && DaybookStore.items().find((i) => i.title === "儀器照片").text === "接頭在左邊");
  await shown(page, ".editor .thumb img");
  eq(label + "：有照片的記事沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-記事照片");
  await page.click(".editor .thumb");
  await page.waitForSelector(".viewer");
  ok(label + "：記事的照片也能標註", await page.isVisible('.viewer button:has-text("標註")'));
  await page.click('.viewer button:has-text("關閉")');
  await page.reload();
  await ready(page);
  await shown(page, ".editor .thumb img");
  eq(label + "：重新整理後照片和字都在", [await page.locator(".editor .thumb").count(), await page.inputValue(".page-text")], [2, "接頭在左邊"]);
  // 儲存空間打開了卻不回應（Safari 偶爾會）：會再試一次，不會停在空白
  const stuck = await ctx.newPage();
  await stuck.addInitScript(() => { const real = IDBFactory.prototype.open; let n = 0; IDBFactory.prototype.open = function (...a) { return ++n === 1 ? {} : real.apply(this, a); }; });
  await stuck.goto(base);
  await ready(stuck);
  ok(label + "：儲存空間第一次沒回應也打得開", await stuck.evaluate(() => DaybookStore.items().length > 0 && !DaybookStore.problem));
  await stuck.close();
  // 打開成功、第一次讀卻沒有回應（v0.10.0 的雲端 WebKit 真的卡過）：一樣換一個新的連線
  const mute = await ctx.newPage();
  await mute.addInitScript(() => { const real = IDBDatabase.prototype.transaction; let n = 0; IDBDatabase.prototype.transaction = function (...a) { return ++n === 1 ? { objectStore: () => ({ get: () => ({}) }) } : real.apply(this, a); }; });
  await mute.goto(base);
  await ready(mute);
  ok(label + "：儲存空間第一次讀沒回應也打得開", await mute.evaluate(() => DaybookStore.items().length > 0 && !DaybookStore.problem));
  await mute.close();

  // 記完馬上關掉（重新整理）：不能漏存
  await goto(page, base, "#/day");
  const lost = [];
  for (let i = 0; i < 15; i++) {
    await addTodo(page, "馬上關 " + i);
    await page.reload();
    await ready(page);
    if (!(await page.evaluate((t) => DaybookStore.items().some((x) => x.text === t), "馬上關 " + i))) lost.push(i);
  }
  eq(label + "：記完馬上關掉也不會漏存", lost, []);
  // 樣品總覽（v0.9.0）
  await goto(page, base, "#/journal");
  await page.click('#nav a[data-nav="samples"]');
  await page.waitForSelector(".row.sample");
  eq(label + "：樣品總覽", (await texts(page, ".row.sample .title-line")).slice(0, 2).sort(), ["#A012", "#B034"]);
  ok(label + "：總覽寫幾項還沒做、最近寫的一句", /項還沒做/.test(await page.textContent('.row.sample:has-text("#A012")')) && (await page.textContent('.row.sample:has-text("#A012")')).includes("看起來乾淨"));
  await shown(page, ".row.sample .thumb img");
  eq(label + "：樣品總覽沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-樣品總覽");
  await page.click('.row.sample:has-text("#B034") .title-line');
  await until(page, () => location.hash === "#/tag/B034");
  eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
  await ctx.close();
}

/** v0.41.0：一次記好幾件。手機和電腦的寬度都走一遍。 */
async function dumpFlow(kind, browser, base) {
  for (const size of [{ name: "手機", w: 390, h: 844, touch: true }, { name: "窄手機", w: 320, h: 640, touch: true }, { name: "電腦", w: 1280, h: 860, touch: false }]) {
    const label = kind + " 一次記好幾件（" + size.name + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, hasTouch: size.touch, isMobile: size.touch, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(base);
    await ready(page);
    const all = () => page.evaluate(() => DaybookStore.items().filter((x) => !x.x).map((x) => [x.t, x.text, x.date || "", x.at || "", x.rep || ""]).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
    const rows = () => page.$$eval(".dump-row", (els) => els.map((e) => [e.dataset.dumpRow, e.querySelector(".dump-text").textContent, e.querySelector(".dump-when").textContent]));
    await goto(page, base, "#/day");
    const before = await all();
    await page.click('[data-dump-open="day"]');
    await page.waitForSelector("[data-dump]");
    ok(label + "：沒打字時不能按記下來", await page.isDisabled("[data-dump-save]"));
    const lines = ["看牙醫 週五 16:00", "每週一三 7:00 運動", "買牛奶", "- 明天 回信", "這行不要"];
    await page.fill("[data-dump]", lines.join("\n"));
    await until(page, () => document.querySelectorAll(".dump-row").length === 5);
    eq(label + "：馬上看到每一件排在什麼時候", await rows(), [["todo", "看牙醫", "後天 16:00"], ["todo", "運動", "每週一、三 07:00"], ["todo", "買牛奶", "沒排日期"], ["todo", "回信", "明天"], ["todo", "這行不要", "沒排日期"]]);
    eq(label + "：還沒按之前什麼都沒存", await all(), before);
    await page.click('.dump-row:has-text("買牛奶") .chip');            // 待辦 → 日誌（沒有日期的不能當行程）
    eq(label + "：點左邊換成日誌", (await rows())[2], ["note", "買牛奶", "今天的日誌"]);
    await page.click('.dump-row:has-text("這行不要") .chip');
    await page.click('.dump-row:has-text("這行不要") .chip');
    ok(label + "：不記的那一件不算", /記下這 4 件/.test(await page.textContent("[data-dump-save]")), await page.textContent("[data-dump-save]"));
    await page.fill("[data-dump]", ["掃地"].concat(lines).join("\n"));   // 在最上面加一行：改過的種類還跟著原本那幾行
    eq(label + "：上面多一行，改過的不會跑掉", (await rows()).map((r) => r[0]), ["todo", "todo", "todo", "note", "todo", "no"]);
    eq(label + "：沒有超出畫面", await overflow(page), []);
    const tall = await page.$$eval(".dump-row", (els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    ok(label + "：一件一行，每一行一樣高", Math.max(...tall) - Math.min(...tall) <= 2 && Math.max(...tall) < 62, tall);
    const box = await page.evaluate(() => { const b = document.querySelector("[data-dump-save]"); b.scrollIntoView({ block: "nearest" }); const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1; });
    ok(label + "：「記下來」看得到、按得到", box);
    await shot(page, kind + "-一次記好幾件-" + size.name);
    await page.keyboard.press("Escape");                                // 不小心關掉：打的字還在
    await until(page, () => !document.querySelector("[data-dump]"));
    await page.click('[data-dump-open="day"]');
    eq(label + "：關掉再打開，打的字還在", await page.inputValue("[data-dump]"), ["掃地"].concat(lines).join("\n"));
    for (const [text, times] of [["買牛奶", 1], ["這行不要", 2]]) for (let i = 0; i < times; i++) await page.click('.dump-row:has-text("' + text + '") .chip');
    await page.click("[data-dump-save]");
    await until(page, () => DaybookStore.items().filter((x) => !x.x && x.text === "運動").length === 1);
    const want = before.concat([["note", "買牛奶", "2036-03-12", "", ""], ["todo", "看牙醫", "2036-03-14", "16:00", ""], ["todo", "運動", "2036-03-12", "07:00", "week"], ["todo", "回信", "2036-03-13", "", ""], ["todo", "掃地", "", "", ""]]);
    const sort = (l) => l.map((x) => JSON.stringify(x)).sort();
    eq(label + "：一次全部記下來，日期時間都對", sort(await all()), sort(want));
    await page.click('#toast button:has-text("復原")');
    await until(page, () => !DaybookStore.items().some((x) => !x.x && x.text === "運動"));
    eq(label + "：復原就全部拿掉", sort(await all()), sort(before));
    await page.click('[data-dump-open="day"]');
    eq(label + "：復原以後打的字還在", await page.inputValue("[data-dump]"), ["掃地"].concat(lines).join("\n"));
    await page.fill("[data-dump]", "");
    await page.keyboard.press("Escape");
    // 有日期的可以換成行程（不用先連著 Tallomi、也不用先打過行程）
    eq(label + "：沒打過行程的人，「今天」不多一塊", await page.locator(".ev-head").count(), 0);
    await page.click('[data-dump-open="day"]');
    await page.fill("[data-dump]", "週五 14:00 開會\n想到的事");
    await page.click('.dump-row:has-text("開會") .chip');
    await page.click('.dump-row:has-text("想到的事") .chip');
    eq(label + "：有日期的可以換成行程，沒日期的不行", (await rows()).map((r) => r[0]), ["event", "note"]);
    await page.click("[data-dump-save]");
    await until(page, () => DaybookStore.items().some((x) => x.t === "event" && x.text === "開會" && x.date === "2036-03-14" && x.at === "14:00"));
    // 「記一筆」的待辦那一格貼進好幾行：自動換成一次記好幾件，前面打的字不會不見
    await page.evaluate(() => { location.hash = "#/todos"; });
    await until(page, () => location.hash === "#/todos");
    await page.evaluate(() => { const b = document.querySelector("#fab, .fab, [data-act=quick]"); if (b) b.click(); });
    if (!(await page.$(".dialog textarea"))) await page.keyboard.press("n");
    await page.waitForSelector(".dialog textarea");
    await page.click('.dialog .seg button:has-text("待辦")');
    await page.fill(".dialog textarea", "先打的");
    await page.evaluate(() => { const t = document.querySelector(".dialog textarea"), d = new DataTransfer(); d.setData("text/plain", "甲\n乙 明天"); const e = new Event("paste", { bubbles: true, cancelable: true }); Object.defineProperty(e, "clipboardData", { value: d }); t.dispatchEvent(e); });
    await page.waitForSelector("[data-dump]");
    eq(label + "：貼進好幾行會分開", (await rows()).map((r) => r[1] + "/" + r[2]), ["先打的/沒排日期", "甲/沒排日期", "乙/明天"]);
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** v0.42.0：今天照時間排、最重要的三件、排一週（滑鼠拖、手指拖把手、點一下選）。 */
async function planFlow(kind, browser, base) {
  for (const size of [{ name: "手機", w: 390, h: 844, touch: true }, { name: "窄手機", w: 320, h: 640, touch: true }, { name: "平板", w: 820, h: 1100, touch: true }, { name: "電腦", w: 1280, h: 860, touch: false }]) {
    const label = kind + " 排一週（" + size.name + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, hasTouch: size.touch, isMobile: size.touch, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(base);
    await ready(page);
    await page.evaluate(() => {                                   // 2036-03-12 是星期三
      const S = DaybookStore, C = DaybookCore; let k = 0;
      const x = () => ({ now: S.ctx().now - 60000 + ++k, dev: S.ctx().dev, today: S.today() }), t = (text, date, at, rep) => C.makeTodo({ text, date, at, rep }, x());
      return S.save([t("寄出樣品", "2036-03-12", "16:00"), t("整理桌面", "2036-03-12"), t("換液氮", "2036-03-12", "07:30", "week"), t("交報告的初稿給老師看過再改一次", "2036-03-13"), t("訂手套", ""), t("上週沒做的", "2036-03-04"),
        C.makeEvent({ text: "編的聚餐", date: "2036-03-14", at: "18:30" }, x())]).then(() => 0);
    });
    const at = (text) => page.evaluate((t) => DaybookStore.items().filter((x) => x.text === t && !x.done).map((x) => [x.date, x.rep || ""]).sort(), text);
    // 今天：照時間、最重要的
    await goto(page, base, "#/day");
    const list = () => texts(page, ".row.todo:not(.done) .text");
    eq(label + "：今天照時間排，過期的在最前面", await list(), ["上週沒做的", "換液氮", "寄出樣品", "整理桌面"]);
    await page.click('.row.todo:has-text("整理桌面") .pin-top');
    await until(page, () => [...document.querySelectorAll(".row.label h2")].some((e) => e.textContent === "最重要的"));
    eq(label + "：釘住的跑到最上面", (await list())[0], "整理桌面");
    ok(label + "：釘子不是點開那一項", !(await page.$(".dialog")));
    await page.click('.row.todo:has-text("寄出樣品") .pin-top');
    await until(page, () => document.querySelectorAll(".pin-top.on").length === 2);
    await page.click('.row.todo:has-text("換液氮") .pin-top');
    await until(page, () => document.querySelectorAll(".pin-top.on").length === 3);
    await page.click('.row.todo:has-text("上週沒做的") .pin-top');
    await until(page, () => /最多三件/.test(document.getElementById("toast").textContent));
    eq(label + "：最多三件", await page.locator(".pin-top.on").count(), 3);
    eq(label + "：今天頁沒有超出畫面", await overflow(page), []);
    await shot(page, kind + "-最重要的-" + size.name);
    await page.click('.row.todo:has-text("換液氮") .pin-top');
    await until(page, () => document.querySelectorAll(".pin-top.on").length === 2);
    // 排一週
    await goto(page, base, "#/todos");
    await page.click("[data-plan-open]");
    await page.waitForSelector(".plan-board");
    const col = (d) => texts(page, '.plan-board [data-day="' + d + '"] .plan-card .text');
    eq(label + "：七天都在", await page.locator(".plan-board .plan-day").count(), 7);
    eq(label + "：今天那一格照時間排", await col("2036-03-12"), ["換液氮", "寄出樣品", "整理桌面"]);
    ok(label + "：行程、沒排日期、更早沒做的都看得到", /編的聚餐/.test(await page.textContent('[data-day="2036-03-14"]')) && /訂手套/.test(await page.textContent('.plan-tray[data-day=""]')) && /上週沒做的/.test(await page.textContent(".plan-tray:not([data-day])")));
    eq(label + "：排一週沒有超出畫面", await overflow(page), []);
    const tops = await page.$$eval(".plan-board .plan-day", (els) => els.filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().top)));
    ok(label + (size.w >= 1000 ? "：七天並排" : "：上下排，過去空白的兩天不列"), size.w >= 1000 ? tops.length === 7 && new Set(tops).size === 1 : new Set(tops).size === 5 && tops.length === 5, tops);
    ok(label + "：日期不會斷成兩行", await page.$$eval(".plan-day h2", (els) => els.filter((e) => e.offsetParent).every((e) => e.getBoundingClientRect().height < 40)));
    await shot(page, kind + "-排一週-" + size.name);
    // 真的拖：從一張卡片拖到一格。手指拖的是把手（事件自己送，走的是同一段程式）
    const drag = (text, day, how, what) => page.evaluate(async ({ text, day, touch, how, what }) => {
      const card = [...document.querySelectorAll(what || ".plan-card")].find((c) => c.querySelector(".text").textContent === text), to = document.querySelector('.plan [data-day="' + day + '"]');
      const from = touch ? card.querySelector(".grip") : card;
      from.scrollIntoView({ block: "center" });
      const mid = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + Math.min(r.height / 2, 30)]; };
      const send = (el, type, p) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, isPrimary: true, pointerType: touch ? "touch" : "mouse", button: 0, clientX: p[0], clientY: p[1] }));
      const a = mid(from);
      send(from, "pointerdown", a);
      send(document.body, "pointermove", [a[0] + 12, a[1] + 12]);
      const seen = { ghost: !!document.querySelector(".ghost") };
      for (let i = 0; i < 400; i++) {                               // 目標不在畫面上：停在邊緣等它自己捲過來
        const b = mid(to), y = Math.max(20, Math.min(innerHeight - 20, b[1]));
        send(document.body, "pointermove", [b[0], y]);
        if (to.classList.contains("over")) break;
        await new Promise((r) => setTimeout(r, 16));
      }
      seen.over = to.classList.contains("over");
      const b = mid(to);
      if (how === "esc") window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      else send(document.body, "pointerup", b);
      seen.left = document.querySelectorAll(".ghost, .lifted, .over").length;
      return seen;
    }, { text, day, touch: size.touch, how, what });
    eq(label + "：拖的時候看得到、放開後收乾淨", await drag("寄出樣品", "2036-03-14"), { ghost: true, over: true, left: 0 });
    await until(page, () => DaybookStore.items().some((x) => x.text === "寄出樣品" && x.date === "2036-03-14" && x.at === "16:00"));
    eq(label + "：拖過去就改日期，時間不變", await col("2036-03-14"), ["寄出樣品"]);
    await page.click('#toast button:has-text("復原")');
    await until(page, () => DaybookStore.items().some((x) => x.text === "寄出樣品" && x.date === "2036-03-12"));
    eq(label + "：可以復原", await at("寄出樣品"), [["2036-03-12", ""]]);
    await drag("寄出樣品", "2036-03-15", "esc");
    eq(label + "：拖到一半按 Esc 就不搬", await at("寄出樣品"), [["2036-03-12", ""]]);
    if (size.w >= 1000) {
      ok(label + "：過去的日子不能放", !(await drag("寄出樣品", "2036-03-10")).over);
      eq(label + "：放到過去等於沒搬", await at("寄出樣品"), [["2036-03-12", ""]]);
    }
    await drag("訂手套", "2036-03-13");
    await until(page, () => DaybookStore.items().some((x) => x.text === "訂手套" && x.date === "2036-03-13"));
    await drag("換液氮", "2036-03-13");
    await until(page, () => DaybookStore.items().filter((x) => x.text === "換液氮").length === 2);
    eq(label + "：每週重複的只搬這一次", await at("換液氮"), [["2036-03-13", ""], ["2036-03-19", "week"]]);
    ok(label + "：說只搬這一次", /只搬這一次/.test(await page.textContent("#toast")), await page.textContent("#toast"));
    ok(label + "：拖完不會跳出視窗", !(await page.$(".dialog")));
    // 點一下選哪一天
    await page.waitForTimeout(80);                                    // 放開後 60 毫秒內的點不算
    await page.click('.plan-card:has-text("上週沒做的") .plan-text');
    await page.waitForSelector(".place");
    eq(label + "：選哪一天的視窗沒有超出畫面", await overflow(page), []);
    await shot(page, kind + "-排到哪一天-" + size.name);
    await page.click('[data-place="2036-03-17"]');
    await until(page, () => DaybookStore.items().some((x) => x.text === "上週沒做的" && x.date === "2036-03-17"));
    await page.click('.plan-day.now .icon-btn');                       // 直接加到那一天
    await page.waitForSelector(".dialog textarea");
    await page.keyboard.press("Escape");
    await page.click('[data-day="2036-03-15"] header .icon-btn');
    await page.waitForSelector(".dialog textarea");
    await page.fill(".dialog textarea", "週六的事");
    await page.click('.dialog button:has-text("記下來")');
    await until(page, () => DaybookStore.items().some((x) => x.text === "週六的事" && x.date === "2036-03-15"));
    await page.click('button[aria-label="下一週"]');
    await until(page, () => !!document.querySelector('.plan-board [data-day="2036-03-17"]'));      // 等畫面換好，不是等網址
    eq(label + "：下一週看得到搬過去的和下一次的", [await col("2036-03-17"), await col("2036-03-19")], [["上週沒做的"], ["換液氮"]]);
    // v0.43.0：之後的重複先看得到、行程也能拖、每週哪幾天、這次跳過
    await page.click('button[aria-label="上一週"]');
    await until(page, () => !!document.querySelector('.plan-board [data-day="2036-03-12"]'));
    await drag("編的聚餐", "2036-03-13", "", ".plan-event");
    await until(page, () => DaybookStore.items().some((x) => x.t === "event" && x.date === "2036-03-13" && x.at === "18:30"));
    ok(label + "：行程可以拖，時間不變", /行程搬到/.test(await page.textContent("#toast")));
    ok(label + "：行程不能丟進沒排日期", !(await drag("編的聚餐", "", "", ".plan-event")).over);
    await page.waitForTimeout(80);
    await page.click('[data-day="2036-03-12"] .plan-card:has-text("整理桌面") .plan-text');
    await page.click('.dialog button:has-text("打開來改")');
    await page.waitForSelector(".dialog textarea");
    await page.click('.dialog .chip:has-text("每週")');
    await page.click('.dialog [data-wd="5"]');
    await page.click('.dialog [data-wd="7"]');
    eq(label + "：說清楚接下來是哪幾天", await page.textContent("[data-then]"), "這次 3/12（三），接下來 3/14（五）、3/16（日）、3/19（三）…");
    await page.click('.dialog [data-ev="2"]');
    eq(label + "：每兩週", await page.textContent("[data-then]"), "這次 3/12（三），接下來 3/14（五）、3/16（日）、3/26（三）…");
    await page.click('.dialog [data-ev="1"]');
    eq(label + "：選哪幾天的視窗沒有超出畫面", await overflow(page), []);
    await shot(page, kind + "-每週哪幾天-" + size.name);
    await page.click('.dialog button:has-text("儲存")');
    await until(page, () => document.querySelectorAll(".plan-soon").length === 2);
    eq(label + "：之後會出現的先看得到", await page.$$eval(".plan-soon", (els) => els.map((e) => e.closest("[data-day]").dataset.day + e.querySelector(".text").textContent)), ["2036-03-14整理桌面", "2036-03-16整理桌面"]);
    await shot(page, kind + "-排一週之後的-" + size.name);
    await page.click(".plan-soon");
    await page.waitForSelector(".dialog [data-skip]");
    eq(label + "：四顆按鈕的視窗沒有超出畫面", await overflow(page), []);
    await page.$eval(".dialog [data-skip]", (b) => b.scrollIntoView({ block: "center" }));
    await shot(page, kind + "-這次跳過-" + size.name);
    await page.click(".dialog [data-skip]");
    await until(page, () => DaybookStore.items().some((x) => x.text === "整理桌面" && x.date === "2036-03-14" && !x.done && x.wd === "357"));
    eq(label + "：這次跳過：不算做完，排到下一次", await at("整理桌面"), [["2036-03-14", "week"]]);
    await page.click('#toast button:has-text("復原")');
    await until(page, () => DaybookStore.items().some((x) => x.text === "整理桌面" && x.date === "2036-03-12"));
    await goto(page, base, "#/book");
    const names = await page.$$eval(".cv-entry .title-line", (els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    ok(label + "：記事本最上面兩列的名字不會斷成兩行", names.length >= 2 && names.every((n) => n < 34), names);
    await goto(page, base, "#/plan/2036-03-17");
    await page.waitForSelector(".plan-board");
    await page.click('[data-week-tab="week"]');
    await until(page, () => !document.querySelector(".plan-board") && !!document.querySelector('[data-week-tab="week"][aria-pressed="true"]'));
    eq(label + "：回顧那一頁右邊的月曆回來", await page.evaluate(() => document.documentElement.classList.contains("wide-view")), false);
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** v0.44.0：頁首的晶體。每一頁、每種風格、窄到寬都走一遍：有畫出來、按鈕不壓在一起、點得到說明、關得掉。 */
async function artFlow(kind, browser, base) {
  const PAGES = ["todos", "journal", "lit", "samples", "tag/A012", "book", "cv", "monthly", "plan", "week", "vault", "settings"];
  for (const size of [{ name: "窄手機", w: 320, h: 640 }, { name: "手機", w: 390, h: 844 }, { name: "平板", w: 820, h: 1100 }, { name: "電腦", w: 1280, h: 860 }]) {
    const label = kind + " 頁首的晶體（" + size.name + "）", problems = [];
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, hasTouch: size.w < 1000, isMobile: size.w < 1000, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(base + "?demo=lab");
    await page.waitForSelector(".sheet");
    for (const look of ["", "book", "cute"]) {
      await page.evaluate((l) => { DaybookStore.setPref("look", l); document.documentElement.setAttribute("data-look", l || "gem"); }, look);
      const bad = [], wide = [];
      for (const p of PAGES) {
        await page.evaluate((p) => { location.hash = "#/" + p; }, p);
        await until(page, (p) => location.hash === "#/" + p && !!document.querySelector(".head-art path") && document.querySelector(".head-art").dataset.seen !== "1", p);
        const r = await page.evaluate(() => {
          const art = document.querySelector(".head-art"), head = art.parentNode, box = head.getBoundingClientRect(), out = [];
          art.dataset.seen = "1";
          if ([...art.querySelectorAll("path")].some((x) => /NaN|undefined/.test(x.getAttribute("d")))) out.push("形狀壞掉");
          const b = [...head.querySelectorAll(".btn, .icon-btn, .seg, .title, .pair-tab, .subtitle, .date-sub")].filter((x) => x.offsetParent).map((x) => [x.textContent.slice(0, 8) || x.getAttribute("aria-label"), x.getBoundingClientRect()]);
          b.forEach(([n, q], i) => {
            if (q.right > box.right + 1 || q.bottom > box.bottom + 1 || q.left < box.left - 1) out.push(n + " 超出頁首");
            b.slice(i + 1).forEach(([m, z]) => { if (q.left < z.right - 2 && z.left < q.right - 2 && q.top < z.bottom - 3 && z.top < q.bottom - 3 && !n.includes(m) && !m.includes(n)) out.push(n + " 和 " + m + " 疊在一起"); });
          });
          return out;
        });
        if (r.length) bad.push(p + "：" + r.join("、"));
        const o = await overflow(page);
        if (o.length) wide.push(p + "：" + JSON.stringify(o).slice(0, 120));
      }
      eq(label + "：" + (look || "水晶") + "，每一頁都有、東西沒有疊在一起", bad, []);
      eq(label + "：" + (look || "水晶") + "，每一頁都沒有超出畫面", wide, []);
    }
    await page.evaluate(() => { DaybookStore.setPref("look", ""); document.documentElement.setAttribute("data-look", "gem"); location.hash = "#/journal"; });
    await until(page, () => document.querySelector(".pair-tab.title") && document.querySelector(".pair-tab.title").textContent === "日誌" && !!document.querySelector(".head-art"));
    await page.evaluate(() => { const a = document.querySelector(".head-art").getBoundingClientRect(); document.elementFromPoint(a.right - 20, a.top + 20).closest(".head-art").click(); });
    ok(label + "：點一下說它代表什麼", /一格一天/.test(await page.textContent("#toast")), await page.textContent("#toast"));
    await page.evaluate(() => { location.hash = "#/settings"; });
    await page.waitForSelector('.set .chip[data-v="0"]');
    await page.click('.set:has-text("頁首的晶體") .chip[data-v="0"]');
    await until(page, () => !document.querySelector(".head-art"));
    ok(label + "：設定可以關掉", !(await page.$(".has-art")));
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** v0.45.0：步驟長成一片、讀到哪的立方體、重點整理標數字、視窗裡的時間線、空白頁的種子、以前的新功能收起來。 */
async function growFlow(kind, browser, base) {
  for (const size of [{ name: "窄手機", w: 320, h: 640, look: "cute" }, { name: "手機", w: 390, h: 844, look: "gem" }, { name: "電腦", w: 1280, h: 860, look: "book" }]) {
    const label = kind + " 內容頁和視窗（" + size.name + "）", problems = [], phone = size.w < 1000;
    console.log("手機版（網站）：" + label);
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, hasTouch: phone, isMobile: phone, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(base + "?demo=lab");
    await page.waitForSelector(".sheet");
    await page.evaluate((l) => { DaybookStore.setPref("look", l); document.documentElement.setAttribute("data-look", l); document.getElementById("tip").hidden = true; }, size.look);
    const cells = () => page.evaluate(() => { const n = (q) => [...document.querySelectorAll(".run-art " + q)].reduce((s, x) => s + (x.getAttribute("d").match(/Z/g) || []).length, 0); return [n(".cf-g"), n(".cs-m"), n(".cs-n")]; });

    // 照著做的步驟：一步一格
    await goto(page, base, "#/book");
    await page.click('.row.page:has-text("鍍膜機")');
    await page.waitForSelector(".run-art path");
    const all = await page.locator(".steps-list li").count();
    eq(label + "：標題在頁首，一步一格、還沒開始", [await page.textContent(".sheet-head .read-title"), await cells()], ["鍍膜機 X-1", [0, 1, all - 1]]);
    await page.click(".step-no >> nth=0");
    await page.click(".steps-list li >> nth=2");
    eq(label + "：做了第 1、3 步就亮兩格，下一步是第 4 步（跳過的不回頭）", [await cells(), await page.evaluate(() => [...document.querySelectorAll(".steps-list li")].findIndex((x) => x.classList.contains("next"))), await page.textContent(".run-line span")], [[2, 1, all - 3], 3, "做到 2／" + all]);
    await settled(page);
    eq(label + "：步驟那一頁沒有超出畫面", await overflow(page), []);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const stuck = await page.evaluate(() => { const b = document.querySelector(".run").getBoundingClientRect(), o = document.querySelector(".steps-list").getBoundingClientRect(); return { top: Math.round(b.top), over: scrollY > 100, first: Math.round(o.top) }; });
    ok(label + "：往下捲，「做到哪」黏在最上面", !stuck.over || (stuck.top >= 0 && stuck.top < 40), stuck);
    await page.evaluate(() => scrollTo(0, 0));
    await shot(page, kind + "-步驟長成一片-" + size.name);
    await page.click(".read-head .back");
    await page.waitForSelector('.row.page:has-text("鍍膜機") .doing');
    eq(label + "：清單上看得到做到哪一步", await page.textContent('.row.page:has-text("鍍膜機") .doing'), "做到 2／" + all);
    await page.click('.row.page:has-text("鍍膜機")');
    await page.waitForSelector(".run-art path");
    eq(label + "：回來接著做", await cells(), [2, 1, all - 3]);
    for (let i = 0; i < all; i++) if (!(await page.evaluate((k) => document.querySelectorAll(".steps-list li")[k].classList.contains("on"), i))) await page.evaluate((k) => document.querySelectorAll(".step-no")[k].click(), i);
    eq(label + "：全部做完：每一格都亮、沒有下一步", [await cells(), await page.textContent(".run-line span")], [[all, 0, 0], "全部做完了"]);
    await page.click('.run-line button:has-text("從頭")');
    eq(label + "：從頭就全部暗掉", await cells(), [0, 1, all - 1]);

    // 文獻：立方體跟著讀到哪、重點整理標出數字
    await goto(page, base, "#/lit");
    await page.click('.row:has-text("Gate-tunable")');
    await page.waitForSelector(".lit-cube path");
    const cube = () => page.evaluate(() => [document.querySelector(".lit-cube").getAttribute("aria-label"), document.querySelectorAll(".lit-cube .cf-g").length]);
    const was = await cube();
    ok(label + "：頁首的立方體寫著讀到哪", /^讀到哪：掃過$/.test(was[0]) && was[1] === 1, was);
    const clear = await page.evaluate(() => { const c = document.querySelector(".lit-cube").getBoundingClientRect(), r = document.createRange(), out = []; r.selectNodeContents(document.querySelector(".title.paper")); for (const q of r.getClientRects()) if (q.right > c.left + 1 && q.left < c.right - 1 && q.bottom > c.top + 6 && q.top < c.bottom - 6) out.push([q.right, c.left]); return out; });
    eq(label + "：標題繞開立方體", clear, []);
    eq(label + "：空的格子只有一行高", await page.evaluate(() => [...document.querySelectorAll(".lit-field")].filter((x) => !x.value).every((x) => x.getBoundingClientRect().height < 60)), true);
    eq(label + "：文獻那一頁沒有超出畫面", await overflow(page), []);
    await page.click("[data-done]");
    await until(page, () => document.querySelectorAll(".lit-cube .cf-g").length === 2);
    eq(label + "：讀完一遍多亮一面", await cube(), ["讀到哪：讀懂", 2]);
    await page.click('[data-read-mode="read"]');
    await page.waitForSelector(".read-row.lead");
    ok(label + "：重點整理把數字加單位標出來", (await texts(page, ".qty")).join("|") === "1.8 K|420 nA|30 mK", await texts(page, ".qty"));
    eq(label + "：標了字也沒有變", await page.evaluate(() => document.querySelector(".read-row.lead li span").textContent.trim()), await page.evaluate(() => { const it = DaybookStore.items().find((x) => /^Gate-tunable/.test(x.title || "")); return DaybookCore.litLine(DaybookCore.litRead(it).fields.gist).text; }));
    eq(label + "：重點整理沒有超出畫面", await overflow(page), []);
    await shot(page, kind + "-重點整理-" + size.name);

    // 視窗裡的時間線：選了日子就跟著動
    const big = () => page.evaluate(() => { const p = document.querySelector(".strip-box .ck2"); return p ? Math.round(p.getBoundingClientRect().left + p.getBoundingClientRect().width / 2) : -1; });
    await goto(page, base, "#/monthly");
    await page.click('.sheet-head button:has-text("加一項")');
    await page.waitForSelector('.strip-box[data-strip="month"] .ck2');
    await page.selectOption('.dialog select[aria-label="每月幾號"]', "3");
    const a3 = await big();
    await page.selectOption('.dialog select[aria-label="每月幾號"]', "31");
    const a31 = await big(), span = await page.evaluate(() => { const b = document.querySelector(".strip-box").getBoundingClientRect(); return [b.left, b.right]; });
    ok(label + "：每月幾號選了，線上的位置跟著動", a3 > 0 && a31 - a3 > 180 && a31 < span[1] && a3 > span[0], [a3, a31, span]);
    await settled(page);
    eq(label + "：每月固定的視窗沒有超出畫面", await overflow(page), []);
    await page.click('.dialog button:has-text("取消")');
    await goto(page, base, "#/cv");
    ok(label + "：經歷每一項有自己的時間條", await page.evaluate(() => { const b = [...document.querySelectorAll(".cv-bar")], x = b.map((e) => Math.round(e.getBoundingClientRect().left)); return b.length === 2 && x[0] === x[1] && b.every((e) => e.getBoundingClientRect().width > 60); }), await page.locator(".cv-bar").count());
    await page.click("[data-cv-add]");
    await page.waitForSelector('.dialog [data-cv="span"]');
    eq(label + "：沒寫期間就沒有線", await page.isVisible('.strip-box[data-strip="years"]'), false);
    await page.fill('.dialog [data-cv="span"]', "124-1");
    await page.waitForSelector('.strip-box[data-strip="years"] svg');
    eq(label + "：寫了就看得到在哪幾年", await texts(page, '.strip-box[data-strip="years"] .strip-ax span'), ["2035", "2037"]);
    await page.fill('.dialog [data-cv="span"]', "某一段時間");
    eq(label + "：看不懂的不畫", await page.isVisible('.strip-box[data-strip="years"]'), false);
    eq(label + "：按鈕順序一樣：主要的在最前面", (await texts(page, ".dialog .acts button")).slice(0, 2), ["存起來", "取消"]);
    await page.click('.dialog button:has-text("取消")');

    // 記一筆：字裡打了時間，馬上看到那天還有什麼
    await goto(page, base, "#/todos");
    if (phone) await page.click("#fab"); else await page.keyboard.press("n");
    await page.click('.dialog .seg button:has-text("待辦")');
    await page.fill(".dialog textarea", "買手套");
    eq(label + "：沒打時間就沒有線", await page.isVisible('.strip-box[data-strip="day"]'), false);
    await page.fill(".dialog textarea", "明天下午 3 點 組會");
    ok(label + "：打了時間就看得到那天幾點、還有什麼", /^明天 15:00，/.test(await page.textContent('.strip-box[data-strip="day"] p')), await page.textContent('.strip-box[data-strip="day"] p'));
    await settled(page);
    eq(label + "：記一筆沒有超出畫面", await overflow(page), []);
    const chip = () => texts(page, '.dialog .row-line .chip[aria-pressed="true"]');
    eq(label + "：下面的日子跟著字變", [await chip(), await page.inputValue('.dialog input[type="date"]')], [["明天"], "2036-03-13"]);
    await page.click('.dialog .chip:has-text("今天")');
    ok(label + "：打完字再選別天，照後來選的", (await chip())[0] === "今天" && /^今天/.test(await page.textContent('.strip-box[data-strip="day"] p')), await chip());
    await page.click('.dialog button:has-text("記下來")');
    await page.waitForSelector(".dialog", { state: "detached" });
    eq(label + "：存的就是畫面上看到的", await page.evaluate(() => { const x = DaybookStore.items().filter((i) => i.t === "todo").sort((a, b) => b.u - a.u)[0]; return [x.text, x.date, x.at]; }), ["組會", "2036-03-12", "15:00"]);
    // 在別天的頁面只打時間：放在那一天
    await goto(page, base, "#/day/2036-03-20");
    await until(page, () => (document.querySelector(".date-num") || {}).textContent === "3/20");
    await page.fill('[data-keep="day-todo"]', "16:30 換液氮");
    await page.press('[data-keep="day-todo"]', "Enter");
    await until(page, () => DaybookStore.items().some((x) => x.text === "換液氮" && x.at === "16:30"));
    eq(label + "：在 3/20 那一頁打「16:30 換液氮」，就排在 3/20", await page.evaluate(() => DaybookStore.items().find((x) => x.text === "換液氮" && x.at === "16:30").date), "2036-03-20");

    // 新功能：只攤開最新的一版
    await goto(page, base, "#/settings");
    await page.click('button:has-text("這版有哪些新功能")');
    await page.waitForSelector(".news-old");
    eq(label + "：新功能只攤開最新的一版", await page.evaluate(() => [...document.querySelectorAll(".dialog .news")].map((x) => !x.hidden).filter(Boolean).length), 1);
    await page.click(".news-old >> nth=0");
    eq(label + "：點一下打開以前的", await page.evaluate(() => [...document.querySelectorAll(".dialog .news")].map((x) => !x.hidden).filter(Boolean).length), 2);
    eq(label + "：新功能的視窗沒有超出畫面", await overflow(page), []);
    await page.click('.dialog button:has-text("關閉")');

    // 空的每一頁：以後的樣子和第一顆種子
    await page.goto(base + "#/day");
    await page.reload();
    await ready(page);
    await page.evaluate((l) => { DaybookStore.setPref("use", "lab"); DaybookStore.setPref("started", "1"); DaybookStore.setPref("look", l); document.documentElement.setAttribute("data-look", l); }, size.look);
    const wrong = [];
    for (const p of ["todos", "journal", "lit", "samples", "book", "monthly"]) {
      await goto(page, base, "#/" + p);
      await page.waitForSelector(".blank .seed path");
      const o = await page.evaluate(() => { const b = document.querySelector(".blank"), t = b.querySelector("b").getBoundingClientRect(), all = [...b.querySelectorAll(".seed path")].map((x) => x.getBoundingClientRect()); return { live: !!b.querySelector(".seed :is(.cf-g, .cf-m)"), low: Math.max(...all.map((q) => q.bottom)) <= t.top + 2, wide: all.every((q) => q.left >= 0 && q.right <= innerWidth) }; });
      if (!o.live || !o.low || !o.wide || (await overflow(page)).length) wrong.push([p, o]);
      if (p === "journal") await shot(page, kind + "-空白頁的種子-" + size.name);
    }
    eq(label + "：空的每一頁都有第一顆種子，沒有壓到字、沒有超出", wrong, []);
    await page.evaluate(() => DaybookStore.setPref("art", "0"));
    await goto(page, base, "#/todos");
    await page.waitForSelector(".blank b");
    await goto(page, base, "#/journal");
    await until(page, () => /日誌/.test((document.querySelector(".blank b") || {}).textContent || ""));
    eq(label + "：關掉頁首的晶體，空白頁也不畫", await page.locator(".seed").count(), 0);
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** v0.7.0：標籤改成一樣、每週重點、照片說明、兩版比較。 */
async function pickFlow(kind, browser, base) {
  const label = kind + " 回顧重點和兩版比較";
  console.log("手機版（網站）：" + label);
  const problems = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: "zh-TW", timezoneId: "Asia/Taipei" });
  const page = await ctx.newPage();
  watch(page, label, base, problems);
  await page.clock.install({ time: NOW });
  await page.goto(base);
  await ready(page);
  const all = () => page.evaluate(() => DaybookStore.items().map((i) => [i.t, i.title || i.text]));
  await page.evaluate(() => {
    const S = DaybookStore, C = DaybookCore, x = S.ctx(), n = (text) => C.makeNote({ text, date: "2036-03-11", time: "09:30" }, x);
    return S.save([n("#a012 第一筆"), n("#A012 第二筆"), n("#A012 第三筆")]).then(() => 0);
  });
  // 標籤寫法
  await goto(page, base, "#/tag/a012");
  ok(label + "：有兩種寫法會說", (await page.textContent("#main")).includes("有 2 種寫法：#A012（2）、#a012（1）"));
  await page.click('button:has-text("全部改成 #A012")');
  await until(page, () => DaybookStore.items().every((i) => i.text.includes("#A012")) && !/種寫法/.test(document.getElementById("main").textContent));
  await page.click('#toast button:has-text("復原")');
  await until(page, () => DaybookStore.items().some((i) => i.text.includes("#a012")));
  ok(label + "：改標籤可以復原", true);

  // 每週重點：自動存、游標不亂跑、重新整理還在、記事本點下去回到那一週
  await goto(page, base, "#/week");
  await page.fill('[data-keep="plan-now"]', "#A012 量到超導");
  await page.fill('[data-keep="plan-next"]', "量磁場");
  await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft");
  await until(page, () => DaybookStore.items().some((i) => i.id === "week20360310" && /量磁場/.test(i.text)));
  await page.keyboard.type("好");
  await until(page, () => DaybookStore.items().some((i) => /量好磁場/.test(i.text)));
  ok(label + "：存的時候游標不會跑掉", (await page.inputValue('[data-keep="plan-next"]')) === "量好磁場");
  eq(label + "：每週重點沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-每週重點");
  await goto(page, base, "#/week/2036-03-17");                       // 下一週：帶入上週寫的
  eq(label + "：看得到上週說要做的", await page.textContent(".before"), "量好磁場");
  await page.click('button:has-text("帶進這週重點")');
  await until(page, () => DaybookStore.items().some((i) => i.id === "week20360317" && /量好磁場/.test(i.text)));
  eq(label + "：帶進來就不用再按", [await page.inputValue('[data-keep="plan-now"]'), await page.locator('button:has-text("帶進這週重點")').count()], ["量好磁場", 0]);
  await shot(page, kind + "-上週計畫");
  await goto(page, base, "#/week");
  await page.fill('[data-keep="plan-next"]', "量好磁場、寫摘要");
  await goto(page, base, "#/week/2036-03-03");                       // 還沒到自動儲存的時間就離開
  eq(label + "：別週是空的", await page.inputValue('[data-keep="plan-now"]'), "");
  await page.reload();
  await ready(page);
  await goto(page, base, "#/book");
  await page.click('.row.page:has-text("每週回顧 2036-03-10")');
  await until(page, () => { const e = document.querySelector('[data-keep="plan-next"]'); return e && e.value === "量好磁場、寫摘要"; });
  ok(label + "：離開前打的也存到了，從記事本點回那一週", true);

  // 照片說明
  await goto(page, base, "#/day");
  await page.setInputFiles('.composer input[accept="image/*"]', [await PNG(page, 900, 600), await PNG(page, 600, 900)]);
  await until(page, () => document.querySelectorAll(".composer .held").length === 2);
  await page.click('button:has-text("記下來")');
  await shown(page, ".row.note .thumb img");
  await page.click(".row.note .thumb");
  await page.waitForSelector(".viewer .cap");
  await page.fill(".viewer .cap", "左邊的接點");
  await page.click('.viewer button[aria-label="下一張"]');           // 沒等自動儲存就換張
  eq(label + "：換一張是空的說明", await page.inputValue(".viewer .cap"), "");
  await page.fill(".viewer .cap", "右邊的接點");
  eq(label + "：看照片沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-照片說明");
  await page.click('.viewer button:has-text("關閉")');
  await until(page, () => { const e = document.querySelector(".row.note .caps"); return e && e.textContent === "左邊的接點；右邊的接點"; });
  await page.click(".row.note .body", { position: { x: 260, y: 14 } });          // 照片右邊空的地方
  await page.fill(".dialog textarea", "接點看起來乾淨");
  await page.click('.dialog button:text-is("儲存")');
  await page.waitForSelector(".dialog", { state: "detached" });
  eq(label + "：改日誌的字，照片說明還在", await page.textContent(".row.note .caps"), "左邊的接點；右邊的接點");

  // 兩台同時改過
  const pair = (now, other) => page.evaluate(([now, other]) => {
    const S = DaybookStore, C = DaybookCore, x = S.ctx(), a = C.makeNote({ text: now, date: "2036-03-12", time: "08:00" }, x), b = C.makeNote({ text: other + "（同時改的另一版）", date: "2036-03-12", time: "08:00" }, x);
    b.of = a.id;
    return S.save([a, b]).then(() => a.id);
  }, [now, other]);
  const one = await pair("降溫\n到 4 K\n沒問題", "降溫\n到 1.5 K\n沒問題");
  await page.click(".row.twins");
  await page.waitForSelector(".sides");
  await page.waitForTimeout(260);
  eq(label + "：只標出不一樣的行", await texts(page, ".sides .diff"), ["到 4 K", "到 1.5 K"]);
  eq(label + "：兩版比較沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-兩版比較");
  await page.click('.dialog button:has-text("合在一起")');
  eq(label + "：合在一起先都放進來", await page.inputValue(".dialog textarea"), "降溫\n到 4 K\n到 1.5 K\n沒問題");
  await page.fill(".dialog textarea", "降溫\n到 1.5 K，中間停在 4 K\n沒問題");
  await page.click('.dialog button:has-text("存成一項")');
  await until(page, (id) => DaybookStore.map[id].text.includes("中間停在") && !DaybookCore.twins(DaybookStore.map).length, one);
  eq(label + "：合好就沒有提示了", await page.locator(".row.twins, .twin").count(), 0);
  await page.click('#toast button:has-text("復原")');
  await until(page, () => DaybookCore.twins(DaybookStore.map).length === 1);
  await page.click('.twin:has-text("比較兩版")');
  await page.click('.dialog button:has-text("換成另一版")');
  await until(page, (id) => DaybookStore.map[id].text === "降溫\n到 1.5 K\n沒問題", one);
  ok(label + "：可以復原，再換成另一版", !(await page.textContent("#main")).includes("同時改的另一版"));
  await pair("甲", "乙");
  await page.click(".row.twins");
  await page.click('.dialog button:has-text("兩個都留")');
  await until(page, () => !DaybookCore.twins(DaybookStore.map).length);
  ok(label + "：兩個都留", (await all()).filter((i) => i[1] === "甲" || i[1] === "乙").length === 2);
  eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
  await ctx.close();
}

/** v0.8.0：示範、第一次用的三步、存成網頁檔。 */
/** 每月固定（繳費、投資扣款）和記事本（步驟、參數表、連結）。資料全部是編的。 */
async function monthlyFlow(kind, browser, base) {
  const label = kind + " 每月固定、記事本";
  console.log("手機版（網站）：" + label);
  const problems = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: "zh-TW", timezoneId: "Asia/Taipei" });
  const page = await ctx.newPage();
  watch(page, label, base, problems);
  await page.clock.install({ time: NOW });                                              // 2036-03-12（三）
  await page.goto(base);
  await ready(page);

  await goto(page, base, "#/monthly");
  await page.click('.chips.common .chip:text-is("信用卡")');
  eq(label + "：信用卡自動選繳費", await page.textContent('.dialog .chip[aria-pressed="true"]'), "繳費");
  await page.selectOption('[aria-label="每月幾號"]', "31");
  await page.fill('[aria-label="金額"]', "abc");
  await page.click('.dialog .btn.primary');
  ok(label + "：金額不是數字會說", /只要數字/.test(await page.textContent(".dialog")));
  await page.fill('[aria-label="金額"]', "4500");
  eq(label + "：加一項的視窗沒有超出", await overflow(page), []);
  await shot(page, kind + "-每月固定-加");
  await page.click('.dialog .btn.primary');
  await until(page, () => !document.querySelector(".dialog"));
  const add = async (name, day, amt, opts) => {
    await page.click('.sheet-head button:text-is("加一項")');
    await page.fill('[aria-label="名字"]', name);
    await page.selectOption('[aria-label="每月幾號"]', day);
    await page.fill('[aria-label="金額"]', amt);
    for (const c of opts || []) await page.click('.dialog :is(.chip, .seg button):text-is("' + c + '")');
    await page.click('.dialog .btn.primary');
    await until(page, () => !document.querySelector(".dialog"));
  };
  await add("房租", "5", "12000", ["還沒"]);
  await add("網路費", "3", "599");                                                       // 過了、已經好了 → 從下個月
  await add("定期定額", "13", "3000", ["自動扣款"]);
  const rows = () => page.$$eval(".row.fixed", (l) => l.map((r) => r.querySelector(".text").textContent + "|" + r.querySelector(".meta").textContent.slice(0, 7) + "|" + r.querySelector(".amt").textContent));
  await until(page, () => document.querySelectorAll(".row.fixed").length === 3);
  eq(label + "：這個月的照日子排", (await rows()).map((x) => x.split("|")[0] + x.split("|")[2]), ["房租12,000", "定期定額3,000", "信用卡4,500"]);
  eq(label + "：加總分繳費和投資", await page.$$eval(".sums div", (l) => l.map((d) => d.textContent)), ["繳費16,500", "投資3,000", "還沒處理19,500"]);
  eq(label + "：每月固定沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-每月固定");
  await page.click('[aria-label="下個月"]');
  await until(page, () => document.querySelectorAll(".row.fixed").length === 4);
  ok(label + "：下個月看得到四項，31 號在四月是 30 號", (await rows()).some((x) => x.startsWith("信用卡|4/30")), await rows());
  const shape = await page.$$eval(".row.fixed", (l) => l.map((r) => [r.classList.contains("coming"), Math.round(r.querySelector(".text").getBoundingClientRect().left), Math.round(r.getBoundingClientRect().height)]));
  ok(label + "：還沒到的那幾列和別的一樣整齊", shape.some((x) => x[0]) && new Set(shape.map((x) => x[1])).size === 1 && shape.every((x) => x[2] < 90), shape);      // v0.42.0～v0.45.1 被「排一週」的樣式蓋到，字跑到圖示下面
  await page.click('[aria-label="上個月"]');
  await until(page, () => document.querySelectorAll(".row.fixed").length === 3);
  await toggle(page, "房租");
  await until(page, () => [...document.querySelectorAll(".row.fixed.done")].some((r) => r.textContent.includes("房租")));
  eq(label + "：繳完排好四月的", await page.evaluate(() => DaybookStore.items().filter((i) => i.text === "房租").map((i) => [i.date, i.done]).sort()), [["2036-03-05", true], ["2036-04-05", false]]);
  await goto(page, base, "#/day");
  ok(label + "：前一天說明天自動扣款", /明天自動扣款 3,000 元/.test(await page.textContent(".nudge")));
  await shot(page, kind + "-明天扣款");
  await page.clock.setFixedTime(new Date(new Date(NOW).getTime() + 40 * 86400000));                 // 40 天後打開：三月、四月的都當作扣好了
  await page.reload();
  await ready(page);
  await until(page, () => DaybookStore.items().filter((i) => i.text === "定期定額").length === 3);
  eq(label + "：自動扣款的自己往下排", await page.evaluate(() => DaybookStore.items().filter((i) => i.text === "定期定額").map((i) => [i.date, i.done]).sort()), [["2036-03-13", true], ["2036-04-13", true], ["2036-05-13", false]]);
  await page.clock.setFixedTime(new Date(NOW));
  await page.reload();
  await ready(page);

  // 記事本：貼一段字 → 變步驟 → 加參數表 → 照著做 → 記進日誌
  await goto(page, base, "#/book/new");
  await page.fill(".page-title", "鍍膜機 X-1");
  await page.fill(".page-text", "先看配方\n\n開冷卻水\n放樣品\n等綠燈亮\n\n教學 https://youtu.be/abcdEFG123#t=30");
  const caret = (word) => page.evaluate((w) => { const t = document.querySelector(".page-text"), k = t.value.indexOf(w); t.blur(); t.dispatchEvent(new Event("pointerdown")); t.focus(); t.setSelectionRange(k, k); }, word);
  await caret("放樣品");
  await page.waitForTimeout(460);                                                        // 確認這段時間內游標沒有被搬到最後
  await page.click('.page-tools button:has-text("步驟")');
  ok(label + "：游標那一段變成步驟", (await page.inputValue(".page-text")).includes("\n\n1. 開冷卻水\n2. 放樣品\n3. 等綠燈亮\n\n"));
  await page.evaluate(() => { const t = document.querySelector(".page-text"), k = t.value.indexOf("等綠燈亮") + 4; t.setSelectionRange(k, k); });
  await page.keyboard.press("Enter");
  await page.keyboard.type("關水");
  ok(label + "：步驟按 Enter 自動接下一號", (await page.inputValue(".page-text")).includes("3. 等綠燈亮\n4. 關水\n"));
  eq(label + "：寫的時候沒有超出畫面", await overflow(page), []);
  await caret("先看");
  await page.click('.page-tools button:has-text("參數表")');
  await page.waitForSelector(".dialog");
  const fill = async (v) => { for (let i = 0; i < v.length; i++) await page.fill(".dialog .box-input >> nth=" + i, v[i]); };
  await fill(["薄", "20 A", "5 nm", "黏著層"]);
  await page.click(".dialog .btn.primary");
  await page.waitForSelector(".table-wrap tbody tr");
  await page.click(".table-wrap tbody tr");
  await page.click('.dialog button:has-text("照這列再加一列")');
  await fill(["厚", "40 A", "50 nm", ""]);
  await page.click(".dialog .btn.primary");
  await until(page, () => document.querySelectorAll(".table-wrap tbody tr").length === 2);
  eq(label + "：看的時候沒有超出畫面", await overflow(page), []);
  await page.click(".steps-list li >> nth=0");
  await page.click(".steps-list .step-no >> nth=1");
  await until(page, () => /做到 2／4/.test(document.querySelector(".run").textContent));
  await shot(page, kind + "-照著做");
  await page.reload();
  await ready(page);
  await until(page, () => /做到 2／4/.test((document.querySelector(".run") || {}).textContent || ""));
  ok(label + "：關掉再開還記得做到哪一步", true);
  await page.click(".steps-list li >> nth=1");
  await until(page, () => /做到 1／4/.test(document.querySelector(".run").textContent));
  for (const i of [1, 2, 3]) await page.click(".steps-list li >> nth=" + i);
  await until(page, () => /全部做完了/.test(document.querySelector(".run").textContent));
  await page.click('.run button:has-text("記進日誌")');
  eq(label + "：做完帶進日誌（還沒存，可以補字）", [await page.inputValue(".dialog textarea"), await page.evaluate(() => DaybookStore.items().filter((i) => i.t === "note").length)], ["照「鍍膜機 X-1」做完 4 步。\n", 0]);
  await page.click('.dialog button:text-is("取消")');
  await page.evaluate(() => 0);
  await page.click(".table-wrap tbody tr >> nth=1");
  await page.click('.dialog button:text-is("記進日誌")');
  ok(label + "：參數表的一列帶進日誌", (await page.inputValue(".dialog textarea")).includes("鍍膜機 X-1　厚：設定 40 A、結果 50 nm"), await page.inputValue(".dialog textarea"));
  await page.click('.dialog button:text-is("取消")');
  await page.click('button:text-is("改欄位")');
  await page.click('.dialog [aria-label="拿掉這一欄"] >> nth=3');
  await page.click('.dialog button:text-is("加一欄")');
  await page.keyboard.type("壓力");
  await page.click(".dialog .btn.primary");
  await until(page, () => document.querySelectorAll(".table-wrap th").length === 4);
  await page.click('.table-wrap th button:has-text("設定")');
  const order = () => page.$$eval(".table-wrap tbody tr", (l) => l.map((r) => r.children[0].textContent).join());
  eq(label + "：參數表照數字排", [await order(), await page.getAttribute(".table-wrap th >> nth=1", "aria-sort")], ["薄,厚", "ascending"]);
  await page.click('.table-wrap th button:has-text("設定")');
  eq(label + "：再點一次反過來，寫的內容沒動", [await order(), await page.evaluate(() => DaybookCore.blocks(DaybookStore.items().find((i) => i.t === "page" && /\| 薄/.test(i.text)).text).find((b) => b.k === "table").rows[0][0])], ["厚,薄", "薄"]);
  await page.click(".table-wrap tbody tr >> nth=0");
  eq(label + "：排過順序，點到的還是那一列", await page.inputValue('.dialog input[aria-label="條件"]'), "厚");
  await page.click('.dialog button:has-text("記進日誌")');
  await page.waitForSelector('.dialog textarea');
  await page.fill('.dialog textarea', "");
  await page.click('.dialog button:has-text("取消")');
  await page.click('.table-wrap th button:has-text("設定")');
  eq(label + "：改欄位，其他的還在", await page.$$eval(".table-wrap tr", (l) => l.map((r) => [...r.children].map((c) => c.textContent).join(","))), ["條件,設定,結果,壓力", "薄,20 A,5 nm,", "厚,40 A,50 nm,"]);
  const link = page.locator(".read-p a.link");
  eq(label + "：影片網址可以點、另外開、不帶來源", [await link.textContent(), await link.getAttribute("href"), await link.getAttribute("target"), await link.getAttribute("rel")], ["YouTube 影片", "https://youtu.be/abcdEFG123#t=30", "_blank", "noopener noreferrer"]);
  await goto(page, base, "#/book");
  eq(label + "：清單看得到有幾步、幾列，沒有「|」", [/4 步/.test(await page.textContent(".row.page")), /\|/.test(await page.textContent(".row.page"))], [true, false]);
  await page.click('[data-tab="link"]');
  await page.fill('[data-keep="link-add"]', "對焦練習 https://example.com/a#b");
  await page.keyboard.press("Enter");
  await until(page, () => document.querySelectorAll("a.link-row").length === 2);
  eq(label + "：影片、連結", (await page.$$eval("a.link-row .title-line", (l) => l.map((x) => x.textContent))).sort(), ["對焦練習", "教學"]);
  eq(label + "：影片、連結沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-連結");
  eq(label + "：網址裡的 # 不會變成標籤", await page.evaluate(() => DaybookStore.items().reduce((a, i) => a.concat(i.tags || []), [])), []);
  eq(label + "：畫面沒有錯誤、沒有連到別的地方", problems, []);
  await ctx.close();
}

/** 自己做一個 zip（Word 檔就是 zip）。 */
function zip(files) {
  const z = require("zlib"), parts = [], dir = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), raw = Buffer.from(text), d = z.deflateRawSync(raw), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22), k = Object.keys(files).length;
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(k, 8); e.writeUInt16LE(k, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, e]);
}

/** 文獻：貼引用加入、重複的不會加第二次、分三遍填、放 PDF 讀出架構和重點（真的用瀏覽器解壓縮）；待辦和日誌在選單上是同一格。內容全部是編的。 */
/** 三頁整理某一格現在的字（一行一列時把每一行接起來）。 */
function deckText(page, i) {
  return page.evaluate((i) => { const ta = document.querySelector('[data-deck-text="' + i + '"]'); return ta ? ta.value : [].map.call(document.querySelectorAll('[data-deck-line^="' + i + '-"]'), (e) => e.value).join("\n"); }, i);
}
async function litFlow(kind, browser, base) {
  const M = require("./pdfmake.js");
  for (const v of [{ name: "手機", w: 390, h: 844, touch: true }, { name: "電腦", w: 1280, h: 860, touch: false }]) {
    const label = kind + " " + v.name + " 文獻";
    console.log(label);
    const problems = [];
    const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: v.touch ? 2 : 1, hasTouch: v.touch, isMobile: v.touch && kind !== "firefox", locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, label, base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(base);
    await ready(page);
    const lit = () => page.evaluate(() => DaybookStore.items().filter((i) => DaybookCore.isLit(i.id) && !i.x).map((i) => DaybookCore.litRead(i)));
    const tapOn = (sel) => v.touch ? page.tap(sel) : page.click(sel);

    // 選單：待辦和日誌同一格，頁面最上面切換；回來時是上次看的那一邊
    eq(label + "：選單有六格、有文獻", await page.locator("#nav a .nav-txt").allTextContents(), ["今天", "待辦・日誌", "文獻", "樣品", "記事本", "設定"]);
    await goto(page, base, "#/todos");
    await page.waitForSelector('.pair-tab[data-pair="todos"][aria-current="page"]');
    eq(label + "：待辦頁上面可以切到日誌", await page.locator(".pair-tab").allTextContents(), ["待辦", "日誌"]);
    await tapOn('.pair-tab[data-pair="journal"]');
    await page.waitForSelector('.pair-tab[data-pair="journal"][aria-current="page"]');          // 等日誌那一頁真的畫出來（網址先變，畫面晚一點）
    eq(label + "：在日誌時，選單亮的是同一格", await page.locator('#nav a[aria-current="page"]').getAttribute("data-nav"), "todos");
    await goto(page, base, "#/day");
    await until(page, () => document.querySelector('#nav a[aria-current="page"]').getAttribute("data-nav") === "day");
    eq(label + "：選單那一格回到上次看的日誌", await page.locator('#nav a[data-nav="todos"]').getAttribute("href"), "#/journal");
    await page.reload();
    await ready(page);
    await until(page, () => document.querySelector('#nav a[data-nav="todos"]').getAttribute("href") === "#/journal");          // 重新打開也記得
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-選單");

    // 空的 → 貼 BibTeX 加入
    await goto(page, base, "#/lit");
    await page.waitForSelector(".blank");
    ok(label + "：空的時候教人怎麼開始", await page.locator(".blank").count() === 1);
    await page.click(".blank .btn.primary");
    await page.fill("[data-lit-cite]", "@article{k1, title={Gate-tunable supercurrent in made-up bilayer junctions (test document)}, author={Tester, Ann and Sample, Bo}, journal={Made-up J. Phys.}, volume=12, pages={345}, year=2036, doi={10.5555/madeup.2036.001}}");
    ok(label + "：貼上就說認得哪一篇", /認得 1 篇/.test(await page.locator('.dialog .say.small[role="status"]').textContent()));
    await page.click('.dialog .btn.primary:has-text("加入")');
    await page.waitForSelector(".passes");
    eq(label + "：加入後打開那一篇", (await lit()).map((d) => [d.title, d.authors, d.year, d.doi, d.status]), [["Gate-tunable supercurrent in made-up bilayer junctions (test document)", "Ann Tester, Bo Sample", "2036", "10.5555/madeup.2036.001", 0]]);
    eq(label + "：第一遍只有第一遍的格子", await page.locator(".lit-field").evaluateAll((l) => l.map((e) => e.getAttribute("data-field"))), ["gist", "read", "bg", "terms", "outline", "figs"]);

    // 打字會自己存，游標不會跑掉；讀完這一遍 → 狀態、換下一遍
    await page.click('[data-field="gist"]');
    await page.keyboard.type("made-up junctions carry a supercurrent #A012");
    await until(page, () => /#A012/.test((DaybookStore.items().find((i) => DaybookCore.isLit(i.id)) || {}).text || ""));
    await page.evaluate(() => document.querySelector('[data-field="gist"]').setSelectionRange(0, 0));          // 存過一次以後回到最前面接著打
    await page.keyboard.type("Short: ");
    await page.locator('[data-field="gist"]').blur();
    await until(page, () => /Short: made-up/.test((DaybookStore.items().find((i) => DaybookCore.isLit(i.id)) || {}).text || ""));
    eq(label + "：存檔以後游標沒有被搬走", (await lit())[0].fields.gist, "Short: made-up junctions carry a supercurrent #A012");
    await page.click("[data-done]");
    await until(page, () => document.querySelector('.pass[aria-pressed="true"]').getAttribute("data-pass") === "2");
    eq(label + "：讀完第一遍 → 掃過，接著第二遍的格子", [(await lit())[0].status, await page.locator(".lit-field").evaluateAll((l) => l.map((e) => e.getAttribute("data-field")))], [1, ["sample", "cond", "method", "nums"]]);
    ok(label + "：別遍寫的看得到", await page.locator(".lit-other").count() === 1);

    // 放 PDF：在瀏覽器裡讀字 → 架構卡 → 勾兩句 → 填進筆記
    const buf = M.pdf(M.paper(M.sample(true).doc), { deflate: true, objstm: true });
    await page.setInputFiles(".rows [data-lit-pdf]", { name: "made-up-paper.pdf", mimeType: "application/pdf", buffer: buf });
    await page.waitForSelector(".card-dlg .cand");
    eq(label + "：架構卡有架構、圖、各種句子", [await page.locator(".card-dlg .outline").textContent().then((t) => t.split("\n").length), await page.locator('.card-dlg [data-facet="goal"]').count() > 0, await page.locator('.card-dlg [data-facet="result"]').count() > 0, await page.locator('.card-dlg [data-facet="open"]').count() > 0], [4, true, true, true]);
    await page.waitForTimeout(500);
    eq(label + "：架構卡沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-架構卡");
    await page.locator(".card-dlg .cand", { hasText: "We find that the critical current reaches 420 nA" }).locator("input").check();
    await page.locator(".card-dlg .cand", { hasText: "the origin of the excess resistance" }).locator("input").check();
    ok(label + "：數得出勾了幾句", /勾了 2 句/.test(await page.locator(".card-dlg .acts .say").textContent()));
    await page.click('.card-dlg .btn.primary:has-text("填進筆記")');
    await until(page, () => !document.querySelector(".card-dlg"));
    const d = (await lit())[0];
    eq(label + "：勾的句子進了對的格子，帶頁碼", [/^- We find that the critical current reaches 420 nA at 30 mK and vanishes above 1\.8 K\. 〔p\.\d〕$/.test(d.fields.nums), /^- However, the origin of the excess resistance above 1\.2 K remains unclear\. 〔p\.\d〕$/.test(d.fields.doubt), d.fields.outline.split("\n").length, d.fields.figs.split("\n").length, d.fields.gist], [true, true, 4, 3, "Short: made-up junctions carry a supercurrent #A012"]);
    ok(label + "：PDF 附在這一篇", await page.evaluate(() => (DaybookStore.items().find((i) => DaybookCore.isLit(i.id)).files || []).map((f) => f.n).join()) === "made-up-paper.pdf");
    await page.waitForTimeout(400);
    eq(label + "：論文那一頁沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-一篇");

    // 同一篇再加一次（這次用 DOI 的網址）：不會變兩篇
    await goto(page, base, "#/lit");
    await page.click('.head-tools .btn.primary');
    await page.fill("[data-lit-cite]", "A. Tester and B. Sample. Something else entirely. Made-up J. Phys. 12, 345 (2036). https://doi.org/10.5555/MADEUP.2036.001");
    await page.click('.dialog .btn.primary:has-text("加入")');
    await page.waitForSelector(".passes");
    ok(label + "：重複的會說已經有了", /已經有了/.test(await page.locator("#toast").textContent()));
    eq(label + "：還是只有一篇", (await lit()).length, 1);

    // 清單：狀態、找得到、樣品頁看得到；記事本不列
    await goto(page, base, "#/lit");
    await page.waitForSelector(".row.lit");
    eq(label + "：清單上有狀態和標籤", [await page.locator(".row.lit .kind").textContent(), await page.locator(".row.lit .tag").allTextContents()], ["掃過", ["#A012"]]);
    await page.fill('[data-keep="lit-q"]', "找不到的字");
    await until(page, () => !document.querySelector(".row.lit"));
    await page.fill('[data-keep="lit-q"]', "tester");
    await until(page, () => !!document.querySelector(".row.lit"));
    await page.waitForTimeout(400);
    eq(label + "：清單沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻");
    await goto(page, base, "#/book");
    await until(page, () => (document.querySelector("#main h1.title") || {}).textContent === "記事本");
    ok(label + "：記事本裡不列文獻", await page.locator(".row.page").count() === 0);
    await goto(page, base, "#/tag/A012");
    await until(page, () => /A012/.test((document.querySelector("#main h1.title") || {}).textContent || ""));
    ok(label + "：樣品頁看得到這一篇", await page.locator(".row.page", { hasText: "Gate-tunable supercurrent" }).count() === 1);
    await page.locator(".row.page", { hasText: "Gate-tunable supercurrent" }).click();
    await page.waitForSelector(".passes");
    ok(label + "：從樣品頁點進去是文獻那一頁", /^#\/(lit|book)\/lit/.test(await page.evaluate(() => location.hash)));

    // 讀不了的 PDF：照樣收下檔案，老實說原因
    await page.setInputFiles(".rows [data-lit-pdf]", { name: "locked.pdf", mimeType: "application/pdf", buffer: M.pdf(M.paper(M.sample(true).doc), { encrypt: true }) });
    await until(page, () => /上了鎖/.test(document.getElementById("toast").textContent));
    ok(label + "：上鎖的 PDF 也放得進來", await page.evaluate(() => (DaybookStore.items().find((i) => DaybookCore.isLit(i.id)).files || []).length) === 2);

    // ---- v0.23.0：類別、整理方式、統整、自動整理 ----
    const byTitle = (t) => page.evaluate((t) => { const it = DaybookStore.items().find((i) => DaybookCore.isLit(i.id) && !i.x && i.title.indexOf(t) >= 0); return it ? Object.assign(DaybookCore.litRead(it), { id: it.id, nfiles: (it.files || []).length }) : null; }, t);
    // 類別：打新的（一次兩個）→ 存起來
    await tapOn("[data-cat-add]");
    await page.fill("[data-cat-new]", "超導、實驗");
    await page.keyboard.press("Enter");
    await until(page, () => document.querySelectorAll('.dialog [data-cat][aria-pressed="true"]').length === 2);
    await page.click('.dialog .btn.primary:has-text("存起來")');
    await until(page, () => document.querySelectorAll('.lit-cats [data-cat]').length === 2);
    eq(label + "：類別存成一行字", (await byTitle("Gate-tunable")).cat, "超導、實驗");
    // 第二篇：標題裡有用過的類別 → 建議（按了才放）
    await goto(page, base, "#/lit");
    await page.click('.head-tools .btn.primary');
    await page.fill("[data-lit-cite]", "@article{k2, title={A made-up review of 超導 in twisted layers}, author={Reader, Cy}, journal={Made-up Rev.}, year=2035, doi={10.5555/madeup.2035.007}}");
    await page.click('.dialog .btn.primary:has-text("加入")');
    await page.waitForSelector('.lit-cats [data-suggest="超導"]');
    eq(label + "：建議的類別：字面上有的、猜的那一型，都還沒放進去", [await page.locator(".lit-cats [data-suggest]").evaluateAll((l) => l.map((e) => e.getAttribute("data-suggest"))), (await byTitle("made-up review")).cat], [["超導", "回顧"], ""]);
    await tapOn('.lit-cats [data-suggest="超導"]');
    await until(page, () => document.querySelectorAll('.lit-cats [data-cat]').length === 1);
    await page.waitForSelector('.lit-cats [data-suggest="回顧"]');
    eq(label + "：按了建議才放進類別", (await byTitle("made-up review")).cat, "超導");
    await page.evaluate(() => window.scrollTo(0, 0));
    await until(page, () => document.getElementById("toast").hidden);                    // 等「放進…」那句話收掉
    eq(label + "：有類別和建議的那一頁沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-類別");

    // 一次選兩個 PDF、自動整理：一個新的、一個本來就有
    const s2 = M.sample(false);
    s2.doc.title = "Another made-up test paper on contact resistance";
    const pdf1 = M.pdf(M.paper(M.sample(true).doc), { deflate: true }), pdf2 = M.pdf(M.paper(s2.doc), { deflate: true, objstm: true });
    await goto(page, base, "#/lit");
    await page.click('.head-tools .btn.primary');
    eq(label + "：選了 PDF 以後怎麼整理：預設自動，可以換成自己整理", await page.locator(".dialog [data-auto]").evaluateAll((l) => l.map((e) => e.textContent + e.getAttribute("aria-pressed"))), ["自動整理true", "我自己整理false"]);
    await page.waitForTimeout(300);
    eq(label + "：加入的小視窗沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-加入");
    await page.setInputFiles(".dialog [data-lit-pdf]", [{ name: "new-one.pdf", mimeType: "application/pdf", buffer: pdf2 }, { name: "same-again.pdf", mimeType: "application/pdf", buffer: pdf1 }]);
    await until(page, () => /加入 1 篇、1 篇本來就有/.test(document.getElementById("toast").textContent));
    ok(label + "：一次選好幾個：說加了幾篇、自動整理好了", /自動整理好了/.test(await page.locator("#toast").textContent()));
    const two = await byTitle("Another made-up");
    eq(label + "：新的那一篇自動填了架構、圖說和句子，每句標「自動」", [two.nfiles, two.fields.outline.split("\n").length > 2, two.fields.figs.split("\n").length, /We find that the critical current reaches 420 nA[^\n]*〔p\.\d・自動〕/.test(two.fields.nums), (two.fields.gist || "").split("\n").every((l) => /・自動〕$/.test(l))], [1, true, 3, true, true]);
    const one = await byTitle("Gate-tunable");
    eq(label + "：本來就有的那一篇：PDF 放進去，自己寫的和勾過的都還在、沒有重複", [one.nfiles, one.fields.gist.split("\n")[0], one.fields.nums.split("420 nA").length - 1, one.fields.outline.split("\n").length], [3, "Short: made-up junctions carry a supercurrent #A012", 1, 4]);

    // 一個 PDF、自動整理：直接填好，還是可以打開架構卡自己勾
    const s3 = M.sample(false);
    s3.doc.title = "Third made-up paper about gate dielectrics";
    await page.click('.head-tools .btn.primary');
    await page.setInputFiles(".dialog [data-lit-pdf]", { name: "third.pdf", mimeType: "application/pdf", buffer: M.pdf(M.paper(s3.doc), { deflate: true }) });
    await until(page, () => /自動整理好了/.test(document.getElementById("toast").textContent) && !!document.querySelector(".passes"));
    ok(label + "：一個 PDF 自動整理後打開那一篇", /Third made-up/.test(await page.locator("h1.title").textContent()) && /・自動〕/.test((await byTitle("Third made-up")).fields.nums || ""));
    // 自動整理可以復原；已經放進來的 PDF 可以直接再整理（不用再選一次檔）
    await page.click('#toast button:has-text("復原")');
    await until(page, () => { const it = DaybookStore.items().find((i) => i.title.indexOf("Third made-up") >= 0); return !/自動〕/.test(it.text); });
    eq(label + "：自動整理按復原：放進去的都拿掉，PDF 還在", [Object.keys((await byTitle("Third made-up")).fields), (await byTitle("Third made-up")).nfiles], [[], 1]);
    await page.waitForSelector("[data-again]");
    await tapOn("[data-again]");
    await page.waitForSelector(".card-dlg .cand");
    await page.click(".card-dlg [data-tick]");
    ok(label + "：架構卡的「幫我勾」勾了每一種的前幾句", /勾了 [4-9]|勾了 1\d/.test(await page.locator(".card-dlg .acts .say").textContent()));
    await page.waitForTimeout(300);
    eq(label + "：有「幫我勾」的架構卡沒有超出畫面", await overflow(page), []);
    await page.click('.card-dlg .btn:has-text("先不要")');
    await until(page, () => !document.querySelector(".card-dlg"));
    // 換成「我自己整理」：選了 PDF 是跳架構卡，不自己填
    await goto(page, base, "#/lit");
    await page.click('.head-tools .btn.primary');
    await page.click('.dialog [data-auto="0"]');
    await until(page, () => document.querySelector('.dialog [data-auto="0"]').getAttribute("aria-pressed") === "true");
    const s4 = M.sample(false);
    s4.doc.title = "Fourth made-up paper filled by hand";
    await page.setInputFiles(".dialog [data-lit-pdf]", { name: "fourth.pdf", mimeType: "application/pdf", buffer: M.pdf(M.paper(s4.doc), { deflate: true }) });
    await page.waitForSelector(".card-dlg .cand");
    eq(label + "：自己整理：跳架構卡，沒勾以前什麼都沒填", Object.keys((await byTitle("Fourth made-up")).fields), []);
    await page.click('.card-dlg .btn:has-text("先不要")');
    await until(page, () => !document.querySelector(".card-dlg"));

    // 清單：照類別整理 → 一類一組、可以收起來、可以統整
    await goto(page, base, "#/lit");
    await page.waitForSelector('[data-by="cat"]');
    await page.fill('[data-keep="lit-q"]', "");                                          // 前面找過字：清掉才是全部
    await until(page, () => document.querySelectorAll(".row.lit").length === 5);
    await tapOn('[data-by="cat"]');
    await page.waitForSelector(".lit-group");
    eq(label + "：照類別：一類一組，兩個類別的兩邊都有，沒分類的在最後", await page.locator(".lit-group").evaluateAll((l) => l.map((e) => e.querySelector(".g-name").textContent + " " + e.querySelector(".count").textContent)), ["超導 2 篇", "實驗 1 篇", "還沒分類 3 篇"]);
    eq(label + "：類別也寫在每一列上", await page.locator('.row.lit:has-text("Gate-tunable") .cat').first().evaluate((e) => Array.from(e.parentNode.querySelectorAll(".cat")).map((x) => x.textContent)), ["超導", "實驗"]);
    await page.waitForTimeout(400);
    eq(label + "：照類別的清單沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-照類別");
    const before = await page.locator(".row.lit").count();
    await tapOn('.lit-group[data-group="c:超導"] .g-name');
    await until(page, () => document.querySelector('.lit-group[data-group="c:超導"]').getAttribute("aria-expanded") === "false");
    eq(label + "：點整列收起來那一組", before - await page.locator(".row.lit").count(), 2);
    await tapOn('.lit-group[data-group="c:超導"] .g-name');
    await until(page, () => document.querySelector('.lit-group[data-group="c:超導"]').getAttribute("aria-expanded") === "true");
    await tapOn('[data-digest="c:超導"]');
    await page.waitForSelector(".digest-item");
    eq(label + "：統整：這一類每一篇寫的重點排在一起", [await page.locator(".digest-item").count(), await page.locator(".digest-item", { hasText: "Gate-tunable" }).locator(".dg .lit-label").first().textContent(), await page.locator(".digest-item", { hasText: "made-up review" }).locator(".say").textContent()], [2, "一句話結論", "這幾格還沒寫。"]);
    ok(label + "：統整的那一組還是展開的（按鈕不會順便收起來）", await page.evaluate(() => document.querySelector('.lit-group[data-group="c:超導"]').getAttribute("aria-expanded")) === "true");
    await page.waitForTimeout(300);
    eq(label + "：統整沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-統整");
    await page.click('.dialog .btn:has-text("關掉")');
    await until(page, () => !document.querySelector(".digest-item"));
    // 加入時間、年份；再按一次倒過來；重新打開還記得
    await tapOn('[data-by="added"]');
    await until(page, () => /月加入/.test((document.querySelector(".lit-group .g-name") || {}).textContent || ""));
    eq(label + "：照加入時間：一個月一組，每列寫哪天加入", [await page.locator(".lit-group .g-name").allTextContents(), /03\/12 加入/.test(await page.locator(".row.lit .meta").first().textContent())], [["2036 年 3 月加入"], true]);
    await tapOn('[data-by="year"]');
    await until(page, () => document.querySelectorAll(".lit-group").length === 3);
    eq(label + "：照年份：新的在前、沒有年份的最後", await page.locator(".lit-group .g-name").allTextContents(), ["2036 年", "2035 年", "沒有年份"]);
    await tapOn('[data-by="year"]');
    await until(page, () => /↑/.test(document.querySelector('[data-by="year"]').textContent));
    eq(label + "：再按一次倒過來排", await page.locator(".lit-group .g-name").allTextContents(), ["沒有年份", "2035 年", "2036 年"]);
    await tapOn('[data-by="title"]');
    await until(page, () => !document.querySelector(".lit-group"));
    eq(label + "：照標題排", (await page.locator(".row.lit .title-line").allTextContents()).map((t) => t[0]), ["A", "A", "F", "G", "T"]);
    await tapOn('[data-by="cat"]');
    await page.waitForSelector(".lit-group");
    await page.reload();
    await ready(page);
    await goto(page, base, "#/lit");
    await page.waitForSelector(".row.lit");
    ok(label + "：重新打開還記得上次的整理方式", await page.evaluate(() => document.querySelector('[data-by="cat"]').getAttribute("aria-pressed")) === "true");
    await page.fill('[data-keep="lit-q"]', "實驗");
    await until(page, () => document.querySelectorAll(".row.lit").length === 2);          // 「超導」和「實驗」兩組各列一次
    ok(label + "：找類別的名字找得到那一篇", await page.locator(".row.lit .title-line").first().textContent().then((t) => /Gate-tunable/.test(t)));

    // ---- v0.24.0：類別合併、改名、復原；統整選欄位、存成表格
    await page.fill('[data-keep="lit-q"]', "");
    await until(page, () => document.querySelectorAll(".lit-group").length === 3);
    eq(label + "：「讀到哪」那一排收進整理了：清單上面只有搜尋和整理", [await page.locator(".rows > .row .chips.strip").count(), await page.locator('[data-by="status"]').count()], [1, 1]);
    await tapOn("[data-recat]");
    await tapOn('[data-recat-name="實驗"]');
    await page.waitForSelector("[data-recat-to]");
    await tapOn('[data-merge="超導"]');
    await until(page, () => /會併過去/.test(document.querySelector('.dialog [role="status"]').textContent));
    await page.click('.dialog .btn.primary:has-text("存起來")');
    await until(page, () => document.querySelectorAll(".lit-group").length === 2);
    eq(label + "：類別併過去：那一篇只剩一個類別，組也併了", [(await byTitle("Gate-tunable")).cat, await page.locator(".lit-group .g-name").allTextContents()], ["超導", ["超導", "還沒分類"]]);
    await page.click('#toast button:has-text("復原")');
    await until(page, () => document.querySelectorAll(".lit-group").length === 3);
    eq(label + "：合併可以復原", (await byTitle("Gate-tunable")).cat, "超導、實驗");
    await tapOn("[data-recat]");
    await tapOn('[data-recat-name="超導"]');
    await page.fill("[data-recat-to]", "超導體");
    await page.keyboard.press("Enter");
    await until(page, () => !!document.querySelector('.lit-group[data-group="c:超導體"]'));
    eq(label + "：類別改名：兩篇一起改", [(await byTitle("Gate-tunable")).cat, (await byTitle("made-up review")).cat], ["超導體、實驗", "超導體"]);
    await until(page, () => document.getElementById("toast").hidden);
    await tapOn('[data-digest="c:超導體"]');
    await page.waitForSelector(".digest-item");
    eq(label + "：統整打開時從最上面看起", await page.evaluate(() => document.querySelector(".dialog").scrollTop), 0);
    const heads = () => page.locator(".digest-item", { hasText: "Gate-tunable" }).locator(".dg .lit-label").allTextContents();
    const had = await heads();
    await tapOn('.dialog [data-col="gist"]');
    await until(page, () => document.querySelector('.dialog [data-col="gist"]').getAttribute("aria-pressed") === "false");
    await tapOn('.dialog [data-col="outline"]');
    await until(page, () => document.querySelector('.dialog [data-col="outline"]').getAttribute("aria-pressed") === "true");
    eq(label + "：統整可以選要排哪幾格", [had[0], (await heads()).indexOf("一句話結論"), (await heads())[0]], ["一句話結論", -1, "架構"]);
    eq(label + "：選欄位的統整沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-統整選欄位");
    if (!v.touch) {
      const [dl] = await Promise.all([page.waitForEvent("download"), page.click(".dialog [data-csv]")]);
      const csv = require("fs").readFileSync(await dl.path(), "utf8");
      ok(label + "：存成表格：CSV 有欄名和兩篇", /^\ufeff標題,作者,年份,讀到哪,類別,架構,/.test(csv) && csv.indexOf("Gate-tunable") > 0 && csv.indexOf("made-up review") > 0);
    }
    await page.click('.dialog .btn:has-text("關掉")');
    await until(page, () => !document.querySelector(".digest-item"));

    // ---- v0.25.0：拿掉自動的句子、複製成引用、一張圖一格、兩篇的關係、BibTeX、經歷
    const gate = await byTitle("Gate-tunable"), review = await byTitle("made-up review");
    const textOf = (id) => page.evaluate((id) => DaybookStore.map[id].text, gate.id);
    await goto(page, base, "#/lit/" + gate.id);
    await page.waitForSelector("[data-drop-auto]");
    await tapOn("[data-drop-auto]");
    await page.click('.dialog button:has-text("拿掉")');
    await until(page, (id) => !/・自動〕/.test(DaybookStore.map[id].text), gate.id);
    eq(label + "：拿掉標「自動」的句子：自己寫的、自己勾的都還在", [(await byTitle("Gate-tunable")).fields.gist, /420 nA[^\n]*〔p\.\d〕/.test((await byTitle("Gate-tunable")).fields.nums)], ["Short: made-up junctions carry a supercurrent #A012", true]);
    await page.click('#toast button:has-text("復原")');
    await until(page, (id) => /・自動〕/.test(DaybookStore.map[id].text), gate.id);
    ok(label + "：拿掉以後可以復原", true);
    await tapOn("[data-quotes]");
    await page.waitForSelector("[data-quote]");
    ok(label + "：複製成引用：每句後面帶作者、年份、頁碼", /^Short: made-up junctions carry a supercurrent #A012（Tester et al\., 2036）$/.test(await page.locator('[data-quote="0"] .lit-text').textContent()) && await page.locator("[data-quote] .lit-text", { hasText: /2036, p\.\d）$/ }).count() > 0);
    await page.click('.dialog .btn:has-text("關掉")');
    await until(page, () => !document.querySelector("[data-quote]"));
    // 圖：一張一格，我的一句話、放截圖
    await tapOn('.pass[data-pass="1"]');
    await page.waitForSelector(".fig-cell");
    eq(label + "：三張圖三格", await page.locator(".fig-cell").count(), 3);
    await page.fill('[data-fig-note="0"]', "made-up note about the first figure");
    await page.locator('[data-fig-note="0"]').blur();
    await until(page, (id) => /\n {2}我：made-up note about the first figure/.test(DaybookStore.map[id].text), gate.id);
    const nf = (await byTitle("Gate-tunable")).nfiles;
    await page.setInputFiles('[data-fig-pic="1"]', { name: "shot.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
    await until(page, (id) => /\n {2}圖檔：[0-9a-z]+/.test(DaybookStore.map[id].text) && !!document.querySelector(".fig-img:not([hidden])"), gate.id);
    eq(label + "：截圖放進那一格，算這一篇的檔；另一格寫的字還在", [(await byTitle("Gate-tunable")).nfiles - nf, await page.inputValue('[data-fig-note="0"]')], [1, "made-up note about the first figure"]);
    await until(page, () => document.getElementById("toast").hidden);
    await page.evaluate(() => document.querySelector(".fig-cell").scrollIntoView({ block: "start" }));
    await page.waitForTimeout(300);
    eq(label + "：一張圖一格沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-圖");
    await tapOn("[data-fig-raw]");
    await page.waitForSelector('textarea[data-field="figs"]');
    ok(label + "：還是一般的字：可以改成一整格來編輯", /Fig\. 1：[^\n]*\n {2}我：made-up note about the first figure\n- Fig\. 2：[^\n]*\n {2}圖檔：/.test(await page.inputValue('textarea[data-field="figs"]')));
    await tapOn("[data-fig-cells]");
    await page.waitForSelector(".fig-cell");
    await tapOn('[data-fig-drop="1"]');
    await until(page, (id) => !/圖檔：/.test(DaybookStore.map[id].text), gate.id);
    eq(label + "：拿掉截圖：檔也拿掉", (await byTitle("Gate-tunable")).nfiles, nf);
    // ---- v0.35.0：從 PDF 框圖（畫 PDF 的程式按了才載入）、裁切、照順序貼
    const boxNow = () => page.evaluate(() => { const s = document.querySelector("[data-crop-box]").style; return [s.left, s.top, s.width, s.height].map(parseFloat); });
    const pdfsBefore = await page.evaluate((id) => (DaybookStore.map[id].files || []).filter((f) => /\.pdf$/.test(f.n)).length, gate.id);
    const figPage = await page.evaluate((id) => { const C = DaybookCore; return C.litLine(C.litFigs(C.litRead(DaybookStore.map[id]).fields.figs)[1].head).p; }, gate.id);
    eq(label + "：有 PDF 的那一篇，每張圖都有「從 PDF 框圖」；畫 PDF 的程式還沒載入", [await page.locator("[data-fig-pdf]").count(), await page.evaluate(() => !!window.DaybookPdfDraw)], [3, false]);
    await tapOn('[data-fig-pdf="1"]');
    await page.waitForSelector(".dialog[data-crop-ready]", { timeout: 90000 });
    const b0 = await boxNow();
    eq(label + "：從 PDF 框圖：打開的是圖說那一頁，程式是按了才載入的", [await page.locator(".dialog").getAttribute("data-crop-ready"), /^第 \d+／\d+ 頁$/.test(await page.locator("[data-crop-where]").textContent()), await page.evaluate(() => window.DaybookPdfDraw.version)], ["0-" + figPage, true, "6.5.438"]);
    ok(label + "：先框的範圍在圖說那一欄、沒有超出那一頁，而且說是猜的", b0[2] > 5 && b0[2] < 60 && b0[0] + b0[2] <= 100.5 && b0[1] + b0[3] <= 100.5 && /猜的/.test(await page.locator("[data-crop-say]").textContent()), JSON.stringify(b0));
    ok(label + "：那一頁真的畫出來了（不是空白的）", await page.evaluate(() => { const c = document.querySelector(".crop-pic"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let dark = 0; for (let i = 0; i < d.length; i += 4 * 97) if (d[i] < 128) dark++; return c.width > 600 && dark > 50; }));
    await page.waitForTimeout(260);
    eq(label + "：框圖的視窗沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-從PDF框圖");
    const se = await page.locator('[data-crop-h="se"]').boundingBox();
    await page.mouse.move(se.x + se.width / 2, se.y + se.height / 2);
    await page.mouse.down();
    await page.mouse.move(se.x + se.width / 2 - 30, se.y + se.height / 2 - 24, { steps: 4 });
    await page.mouse.up();
    const b1 = await boxNow();
    ok(label + "：拖右下角：框變小，左上角不動", b1[2] < b0[2] - 1 && b1[3] < b0[3] - 1 && Math.abs(b1[0] - b0[0]) < 0.01 && Math.abs(b1[1] - b0[1]) < 0.01, JSON.stringify([b0, b1]));
    await page.locator('[data-crop-h="nw"]').focus();
    await page.keyboard.press("ArrowRight");
    const b2 = await boxNow();
    ok(label + "：鍵盤也能調（方向鍵一次 1%）", Math.abs(b2[0] - b1[0] - 1) < 0.01 && Math.abs(b2[2] - b1[2] + 1) < 0.01, JSON.stringify([b1, b2]));
    if (figPage > 1) {
      await tapOn("[data-crop-prev]");
      await until(page, (want) => document.querySelector(".dialog").getAttribute("data-crop-ready") === want, "0-" + (figPage - 1));
      await tapOn("[data-crop-next]");
      await until(page, (want) => document.querySelector(".dialog").getAttribute("data-crop-ready") === want, "0-" + figPage);
      ok(label + "：可以換頁再回來", true);
    }
    // ---- v0.39.0：放大框附近再微調；看整頁時框的位置不變
    const full0 = await boxNow(), pw0 = await page.evaluate(() => document.querySelector(".crop-box").getBoundingClientRect().width);
    await tapOn("[data-crop-zoom]");
    await until(page, () => document.querySelector(".dialog").getAttribute("data-crop-zoomed") === "1");
    const z1 = await boxNow(), pw1 = await page.evaluate(() => document.querySelector(".crop-box").getBoundingClientRect().width);
    ok(label + "：放大這一塊：框在畫面上變大了，四邊還有地方可以拖", pw1 > pw0 * 1.25 && z1[0] > 1 && z1[1] > 1 && z1[0] + z1[2] < 99.5 && z1[1] + z1[3] < 99.5, JSON.stringify([pw0, pw1, z1]));
    await page.waitForTimeout(260);
    eq(label + "：放大的時候沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-從PDF框圖-放大");
    await tapOn("[data-crop-zoom]");
    await until(page, () => document.querySelector(".dialog").getAttribute("data-crop-zoomed") === "0");
    const full1 = await boxNow();
    ok(label + "：再按一次看整頁：框還在原來的地方", full0.every((q, k) => Math.abs(q - full1[k]) < 0.3), JSON.stringify([full0, full1]));
    await tapOn("[data-crop-zoom]");
    await until(page, () => document.querySelector(".dialog").getAttribute("data-crop-zoomed") === "1");
    await page.locator('[data-crop-h="se"]').focus();
    await page.keyboard.press("ArrowLeft");                    // 放大時微調一點，存出來的要照放大時的框
    await tapOn("[data-crop-use]");
    // 放好 → 不關，接著框下一張還沒有截圖的（Fig. 3），再來 Fig. 1；PDF 沒有重開
    await until(page, (id) => document.querySelector(".dialog") && document.querySelector(".dialog").getAttribute("data-crop-on") === "2" && /\n {2}圖檔：[0-9a-z]+/.test(DaybookStore.map[id].text), gate.id);
    ok(label + "：放好一張就接下一張沒有截圖的圖，標題和說明跟著換", /Fig\. 3/.test(await page.locator(".dialog h2").textContent()) && /放好了.*現在是 Fig\. 3/.test(await page.locator("[data-crop-say]").textContent()) && (await page.locator("[data-crop-stop]").textContent()) === "好了" && (await page.locator(".dialog").getAttribute("data-crop-zoomed")) === "0", await page.locator("[data-crop-say]").textContent());
    await tapOn("[data-crop-skip]");
    await until(page, () => document.querySelector(".dialog").getAttribute("data-crop-on") === "0");
    ok(label + "：可以跳過；跳過的不會再出現，最後一張就沒有「跳過」了", await page.locator("[data-crop-skip]").isHidden() && /Fig\. 1/.test(await page.locator(".dialog h2").textContent()));
    await tapOn("[data-crop-stop]");
    await until(page, (id) => !document.querySelector(".dialog") && !!document.querySelector('.fig-cell[data-fig="1"] .fig-img:not([hidden])'), gate.id);
    eq(label + "：按「好了」：只有放好的那一張有截圖", await page.evaluate((id) => DaybookCore.litFigs(DaybookCore.litRead(DaybookStore.map[id]).fields.figs).map((x) => !!x.file), gate.id), [false, true, false]);
    // 已經有截圖的那一張再框一次：只換這一張，放好就關
    const oldShot = await page.evaluate((id) => /圖檔：([0-9a-z]+)/.exec(DaybookStore.map[id].text)[1], gate.id);
    await until(page, () => document.getElementById("toast").hidden);
    await tapOn('[data-fig-pdf="1"]');
    await page.waitForSelector(".dialog[data-crop-ready]", { timeout: 90000 });
    ok(label + "：換掉已經有的截圖時沒有「跳過」", await page.locator("[data-crop-skip]").isHidden());
    await tapOn("[data-crop-use]");
    await until(page, ([id, old]) => !document.querySelector(".dialog") && (/圖檔：([0-9a-z]+)/.exec(DaybookStore.map[id].text) || [])[1] !== old && !!document.querySelector('.fig-cell[data-fig="1"] .fig-img:not([hidden])'), [gate.id, oldShot]);
    await until(page, () => { const i = document.querySelector('.fig-cell[data-fig="1"] .fig-img'); return i.complete && i.naturalWidth > 0; });
    const shot1 = await page.evaluate((id) => { const i = document.querySelector('.fig-cell[data-fig="1"] .fig-img'); return { w: i.naturalWidth, h: i.naturalHeight, file: /圖檔：([0-9a-z]+)/.exec(DaybookStore.map[id].text)[1], pdfs: (DaybookStore.map[id].files || []).filter((f) => /\.pdf$/.test(f.n)).length }; }, gate.id);
    ok(label + "：放進這張圖：存成那一格的截圖（新的一張圖），PDF 還在", shot1.w > 200 && shot1.h > 50 && shot1.pdfs === pdfsBefore && (await byTitle("Gate-tunable")).nfiles === nf + 1, JSON.stringify(shot1));
    await until(page, () => document.getElementById("toast").hidden);
    // 裁切：存成新的一張，原本那張換掉
    await tapOn('[data-fig-crop="1"]');
    await page.waitForSelector(".dialog [data-crop-box]");
    await page.locator('[data-crop-h="se"]').focus();
    for (let k = 0; k < 4; k++) await page.keyboard.press("Shift+ArrowLeft");
    await tapOn("[data-crop-use]");
    await until(page, ([id, old]) => !document.querySelector(".dialog") && (/圖檔：([0-9a-z]+)/.exec(DaybookStore.map[id].text) || [])[1] !== old && !!document.querySelector('.fig-cell[data-fig="1"] .fig-img:not([hidden])'), [gate.id, shot1.file]);
    await until(page, () => { const i = document.querySelector('.fig-cell[data-fig="1"] .fig-img'); return i.complete && i.naturalWidth > 0; });
    const shot2 = await page.evaluate(() => { const i = document.querySelector('.fig-cell[data-fig="1"] .fig-img'); return { w: i.naturalWidth, h: i.naturalHeight }; });
    ok(label + "：裁切：變窄了，是新的一張，檔的數目沒有變多", shot2.w < shot1.w * 0.9 && Math.abs(shot2.h - shot1.h * 0.9) < shot1.h * 0.08 && (await byTitle("Gate-tunable")).nfiles === nf + 1, JSON.stringify([shot1, shot2]));
    await until(page, () => document.getElementById("toast").hidden);
    // 照順序貼：只有電腦（不是觸控）有
    if (v.touch) eq(label + "：手機沒有「照順序貼」（用「一次放好幾張」和「從 PDF 框圖」）", await page.locator("[data-fig-seq]").count(), 0);
    else {
      const pasteImg = (type) => page.evaluate((type) => {
        const bin = atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        const e = new Event("paste", { bubbles: true, cancelable: true });
        Object.defineProperty(e, "clipboardData", { value: { files: type ? [new File([u], "clip.png", { type })] : [], getData: () => "只是字" } });
        document.activeElement.dispatchEvent(e);
      }, type);
      await tapOn("[data-fig-seq]");
      await page.waitForSelector("[data-seq-now] .seq-no");
      eq(label + "：照順序貼：從第一張還沒有截圖的開始", [await page.locator("[data-seq-now] .seq-no").textContent(), /還有 2 張/.test(await page.locator("[data-seq-left]").textContent())], ["現在貼：Fig. 1", true]);
      await pasteImg("");
      await until(page, () => /不是圖片/.test(document.querySelector("[data-seq-say]").textContent));
      await pasteImg("image/png");
      await until(page, () => /Fig\. 3/.test(document.querySelector("[data-seq-now]").textContent) && /放好了/.test(document.querySelector("[data-seq-say]").textContent));
      ok(label + "：貼一張就跳到下一張沒有截圖的（Fig. 2 已經有了，跳過）", /還有 1 張.*放了 1 張/.test(await page.locator("[data-seq-left]").textContent()));
      await tapOn("[data-seq-skip]");
      await until(page, () => !document.querySelector("[data-seq-now] .seq-no") && document.querySelector("[data-seq-skip]").disabled);
      await tapOn("[data-seq-done]");
      await until(page, () => !document.querySelector(".dialog") && document.querySelectorAll(".fig-img:not([hidden])").length === 2);
      eq(label + "：好了：兩張圖有截圖，第三張跳過了", await page.evaluate((id) => DaybookCore.litFigs(DaybookCore.litRead(DaybookStore.map[id]).fields.figs).map((x) => !!x.file), gate.id), [true, true, false]);
      await until(page, () => document.getElementById("toast").hidden);
      await tapOn('[data-fig-drop="0"]');
      await until(page, (id) => (DaybookStore.map[id].text.match(/圖檔：/g) || []).length === 1, gate.id);
    }
    await tapOn('[data-fig-drop="1"]');
    await until(page, (id) => !/圖檔：/.test(DaybookStore.map[id].text), gate.id);
    eq(label + "：都拿掉：回到原來的樣子", (await byTitle("Gate-tunable")).nfiles, nf);
    // 兩篇之間的關係：只寫在這一篇，另一篇也看得到
    await tapOn("[data-link-add]");
    await tapOn('.dialog [data-rel="矛盾"]');
    await page.fill("[data-link-q]", "review");
    await until(page, () => document.querySelectorAll(".dialog [data-pick]").length === 1);
    await tapOn(".dialog [data-pick]");
    await page.waitForSelector(".lit-link[data-link]");
    eq(label + "：標了關係：這一篇看得到，寫成一行字", [await page.locator(".lit-link[data-link] .rel").textContent(), /# 關聯\n- 矛盾：A made-up review of 超導 in twisted layers 〔lit[0-9a-z]{16}〕/.test(await textOf())], ["矛盾", true]);
    await goto(page, base, "#/lit/" + review.id);
    await page.waitForSelector(".lit-link[data-back]");
    eq(label + "：另一篇那邊也看得到，點了過去", [await page.locator(".lit-link[data-back] .rel").textContent(), /Gate-tunable/.test(await page.locator(".lit-link[data-back] .link-title").textContent())], ["矛盾", true]);
    await page.evaluate(() => document.querySelector(".lit-link").scrollIntoView({ block: "center" }));
    await page.waitForTimeout(300);
    eq(label + "：有關聯的那一頁沒有超出畫面", await overflow(page), []);
    await tapOn("[data-cat-add]");
    ok(label + "：類別的小視窗裡也有「改名、合併」", await page.locator(".dialog [data-recat]").count() === 1);
    await page.click('.dialog .btn:has-text("取消")');
    await goto(page, base, "#/lit");
    await page.waitForSelector("[data-bib-all]");
    if (!v.touch) {
      const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-bib-all]")]);
      const bib = require("fs").readFileSync(await dl.path(), "utf8");
      ok(label + "：存成 BibTeX：每篇一筆，作者用 and 接", (bib.match(/^@(article|misc)\{/gm) || []).length === 5 && /author = \{Ann Tester and Bo Sample\}/.test(bib) && /doi = \{10\.5555\/madeup\.2036\.001\}/.test(bib));
    }

    // 經歷：打一行就拆出期間；排成履歷的樣子；記事本不列
    await goto(page, base, "#/book");
    await tapOn("[data-cv-open]");
    await page.waitForSelector("[data-cv-quick]");
    await page.fill("[data-cv-quick]", "113-2 made-up course assistant");
    await page.keyboard.press("Enter");
    await page.waitForSelector('.dialog [data-cv="span"]');
    eq(label + "：經歷：打一行，前面的期間自己拆出來、說是哪一段時間", [await page.inputValue('.dialog [data-cv="span"]'), await page.inputValue('.dialog [data-cv="title"]'), await page.locator('.dialog [role="status"]').textContent()], ["113-2", "made-up course assistant", "2025 年 2 月 ～ 2025 年 7 月"]);
    await tapOn('.dialog [data-cv-cat="教學"]');
    await page.fill('.dialog [data-cv="org"]', "Made-up department");
    await page.fill('.dialog [data-cv="text"]', "ran the made-up lab sessions\ngraded made-up homework");
    await page.click('.dialog .btn.primary:has-text("存起來")');
    await page.waitForSelector(".row.cv");
    await tapOn("[data-cv-add]");
    await page.fill('.dialog [data-cv="span"]', "114/8～");
    await page.fill('.dialog [data-cv="title"]', "made-up project helper");
    await tapOn('.dialog [data-cv-cat="研究"]');
    await page.click('.dialog .btn.primary:has-text("存起來")');
    await until(page, () => document.querySelectorAll(".row.cv").length === 2);
    eq(label + "：排成履歷：一類一段（照履歷的順序），左邊期間、右邊做了什麼和單位，說明一點一點", [await page.locator(".row.label h2").allTextContents(), await page.locator(".row.cv .cv-span").allTextContents(), await page.locator(".row.cv .cv-org").allTextContents(), await page.locator(".cv-notes li").count()],
      [["研究", "教學"], ["114/8～", "113-2"], ["Made-up department"], 2]);
    await page.waitForTimeout(300);
    eq(label + "：經歷沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-經歷");
    await tapOn('[data-cv-by="time"]');
    await until(page, () => !document.querySelector(".row.label"));
    eq(label + "：照時間：還在做的排最前面", await page.locator(".row.cv .title-line").allTextContents(), ["made-up project helper", "made-up course assistant"]);
    await tapOn('.row.cv[data-id] .title-line >> nth=1');
    await page.waitForSelector('.dialog [data-cv="title"]');
    await page.fill('.dialog [data-cv="span"]', "sometime");
    ok(label + "：看不出期間會老實說", /看不出是哪一段時間/.test(await page.locator('.dialog [role="status"]').textContent()));
    await page.click('.dialog .btn:has-text("取消")');
    await goto(page, base, "#/book");
    await page.waitForSelector("[data-cv-open]");
    eq(label + "：記事本不列經歷的項目，只有一個入口寫幾項", [await page.locator(".row.page").count(), /2 項/.test(await page.locator("[data-cv-open]").textContent())], [0, true]);

    // ---- v0.26.0：像快報的版面自動整理 → 重點整理（白話的小標、圖和內文、名詞、每句有出處，點頁碼看原文）
    await goto(page, base, "#/lit");
    await page.click('.head-tools .btn.primary');
    await page.click('.dialog [data-auto="1"]');
    await until(page, () => document.querySelector('.dialog [data-auto="1"]').getAttribute("aria-pressed") === "true");
    await page.setInputFiles(".dialog [data-lit-pdf]", { name: "letter.pdf", mimeType: "application/pdf", buffer: M.pdf(M.paper(M.letter().doc), { deflate: true, objstm: true }) });
    await until(page, () => /自動整理好了/.test(document.getElementById("toast").textContent) && !!document.querySelector(".passes"));
    const lt = await byTitle("Anisotropic made-up");
    eq(label + "：快報的版面：名詞、背景、圖下面的內文都整理進去；DOI 沒有抓成放資料的", [/^- RIE：reactive ion etching 〔p\.\d〕\n- RCSJ：/.test(lt.fields.terms), /intensively investigated[^\n]*・自動〕/.test(lt.fields.bg), /^- Fig\. 1：\(a\) Schematic[^\n]*\n(?: {2}分圖 [^\n]*\n)* {2}文：/.test(lt.fields.figs), lt.doi, /150 mT/.test(lt.fields.nums), /BLG|GHz/.test(lt.fields.outline)], [true, true, true, "", true, false]);
    await until(page, () => document.getElementById("toast").hidden);
    await tapOn('[data-read-mode="read"]');
    await page.waitForSelector(".rows.read");
    eq(label + "：重點整理：小標是白話的，照讀的順序", await page.locator(".rows.read .row.label h2").allTextContents(), ["這篇在講什麼", "為什麼要做", "先認識幾個詞", "發現了什麼、重要的數字", "圖在說什麼", "還不確定的地方"]);
    ok(label + "：每一句後面有頁碼可以點；圖下面有內文怎麼說", await page.locator(".rows.read .src").count() >= 8 && await page.locator('[data-read-fig="0"] .said li').count() >= 1);
    await page.waitForTimeout(300);
    eq(label + "：重點整理沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-重點整理");
    await tapOn('[data-read="nums"] .src >> nth=0');
    await page.waitForSelector(".src-para mark");
    const want = (await byTitle("Anisotropic made-up")).fields.nums.split("\n")[0].replace(/^- /, "").replace(/ 〔p\.\d+(・自動)?〕$/, "");
    eq(label + "：點頁碼看原文：那一句標起來，前後是同一段", [await page.locator(".src-para mark").textContent(), (await page.locator(".src-para").textContent()).length > want.length + 40], [want, true]);
    await page.waitForTimeout(300);
    eq(label + "：原文的小視窗沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-原文");
    await page.click('.dialog .btn.primary:has-text("關掉")');
    await until(page, () => !document.querySelector(".src-para"));
    await tapOn('[data-read-mode="edit"]');
    await page.waitForSelector(".passes");
    ok(label + "：回去編輯：圖那一格也看得到內文怎麼說", await page.locator(".fig-cell .said .lit-text").count() >= 1);

    // ---- v0.27.0：作者從 PDF 讀；一次放好幾張截圖、互換；重點整理存成網頁檔
    eq(label + "：放 PDF 加入的那一篇，作者照字面讀出來了", (await byTitle("Anisotropic made-up")).authors, "A. Tester, B. Sample, C. Fake");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"), png2 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAD0lEQVR42mNk+M9QzwAEAAmGAYCF+yOnAAAAAElFTkSuQmCC", "base64");
    await page.setInputFiles("[data-fig-many]", [{ name: "one.png", mimeType: "image/png", buffer: png }, { name: "two.png", mimeType: "image/png", buffer: png2 }]);
    await until(page, () => document.querySelectorAll(".fig-img:not([hidden])").length === 2);
    const ids = async () => ((await byTitle("Anisotropic made-up")).fields.figs.match(/圖檔：[0-9a-z]+/g) || []);
    const was = await ids();
    eq(label + "：一次選兩張：照順序放進兩格", [was.length, (await byTitle("Anisotropic made-up")).nfiles], [2, 3]);
    await until(page, () => document.getElementById("toast").hidden);
    await tapOn('[data-fig-swap="0"]');
    await until(page, (a) => { const it = DaybookStore.items().find((i) => i.title.indexOf("Anisotropic made-up") >= 0); const m = it.text.match(/圖檔：[0-9a-z]+/g) || []; return m.length === 2 && m[0] === a[1] && m[1] === a[0]; }, was);
    ok(label + "：順序不對可以和下一張互換", true);
    await tapOn('[data-read-mode="read"]');
    await page.waitForSelector("[data-read-save]");
    ok(label + "：重點整理裡看得到放的圖", await page.locator(".rows.read .fig-img:not([hidden])").count() === 2);
    if (!v.touch) {
      const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-read-save]")]);
      const html = require("fs").readFileSync(await dl.path(), "utf8");
      ok(label + "：存成網頁檔：白話的小標、頁碼、圖都在，沒有程式和外面的網址", html.includes("<h2>先認識幾個詞</h2>") && /class="pg">p\.\d/.test(html) && (html.match(/<img /g) || []).length === 2 && !/<script|https?:/i.test(html) && html.includes("A. Tester, B. Sample, C. Fake"));
    }
    await tapOn('[data-read-mode="edit"]');
    await page.waitForSelector(".passes");

    // ---- v0.30.0：一頁三欄（Science 式）、分圖的說明、補充資料附在主文底下
    const sci = M.science();
    await until(page, () => document.getElementById("toast").hidden);
    await goto(page, base, "#/lit");
    await page.click('.head-tools .btn.primary');
    await page.click('.dialog [data-auto="1"]');
    await until(page, () => document.querySelector('.dialog [data-auto="1"]').getAttribute("aria-pressed") === "true");
    await page.setInputFiles(".dialog [data-lit-pdf]", { name: "three-columns.pdf", mimeType: "application/pdf", buffer: M.pdf(sci.pages, { deflate: true }) });
    await until(page, () => /自動整理好了/.test(document.getElementById("toast").textContent) && !!document.querySelector(".passes"));
    const sc = await byTitle("made-up edge current");
    eq(label + "：三欄的論文：標題、作者、期刊、年份讀對，兩張圖都在，分圖一格一格", [sc.title, sc.authors, sc.journal, sc.year, (sc.fields.figs.match(/^- Fig\. /gm) || []).length, /\n {2}圖說：Shown are made-up maps for two samples\.\n {2}分圖 A：The first map\.\n {2}分圖 B：/.test(sc.fields.figs), /分圖 C and D：Sketch of the made-up cylinder\./.test(sc.fields.figs)],
      [sci.title, sci.authors, "Made-up Science 368, 534", "2036", 2, true, true]);
    ok(label + "：三欄的句子沒有左右混、字沒有黏在一起", sc.fields.gist.includes(M.KEY.concl) && sc.fields.nums.includes(M.KEY.result[0]) && sc.fields.nums.includes(M.KEY.result[1]) && !/[a-z]{24,}/.test(sc.fields.gist + sc.fields.bg + sc.fields.nums));
    eq(label + "：分圖的說明預設收起來", [await page.locator('.fig-cell[data-fig="0"] details.fig-parts').count(), await page.locator('.fig-cell[data-fig="0"] details.fig-parts[open]').count(), await page.locator('.fig-cell[data-fig="0"] details.fig-parts summary').textContent()], [1, 0, "每張分圖在畫什麼（2）"]);
    await tapOn('.fig-cell[data-fig="0"] details.fig-parts summary');
    await until(page, () => !!document.querySelector('.fig-cell[data-fig="0"] details.fig-parts[open]'));
    eq(label + "：點那一列展開：說明和每一張分圖", await page.locator('.fig-cell[data-fig="0"] details.fig-parts li').allTextContents(), ["Shown are made-up maps for two samples.", "A The first map.", "B The second map with arrows."]);
    await page.waitForTimeout(300);
    eq(label + "：分圖展開沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-分圖");
    // ---- v0.31.0：三頁整理可以改、記下來；手機只有網頁檔，電腦（網站）多一顆手機看的 PDF；PowerPoint 只有電腦版
    await until(page, () => document.getElementById("toast").hidden);
    await tapOn('[data-read-mode="read"]');
    await page.waitForSelector("[data-read-deck]");
    await tapOn("[data-read-deck]");
    await page.waitForSelector("[data-deck-html]");
    eq(label + "：三頁整理：三格可以改；" + (v.touch ? "手機只給網頁檔" : "電腦多一顆手機看的 PDF") + "，PowerPoint 只有電腦版", [await page.locator(".deck-edit").count(), await page.locator("[data-deck-title] >> nth=0").inputValue(), await page.locator("[data-deck-pdf]").count(), await page.locator("[data-deck-save]").count()], [3, sci.title, v.touch ? 0 : 1, 0]);
    ok(label + "：第一格是筆記裡的字（照抄），一行一列", (await deckText(page, 0)).includes("・" + M.KEY.concl + " (p.") && await page.locator("[data-deck-text]").count() === 0 && await page.locator('[data-deck-line^="0-"]').count() >= 3);
    // v0.32.0：點一行，上移、下移、移到別格、刪掉、加一行
    const row0 = await deckText(page, 0), row1 = await deckText(page, 1), l0 = row0.split("\n"), l1 = row1.split("\n");
    ok(label + "：還沒點任何一行時，只有「加一行」能按", await page.locator('[data-deck-tools="0"] [data-deck-do]:not([disabled])').count() === 1);
    await tapOn('[data-deck-line="0-1"]');
    await until(page, () => document.querySelector('[data-deck-line="0-1"]').classList.contains("on") && !document.querySelector('[data-deck-tools="0"] [data-deck-do="up"]').disabled);
    await tapOn('[data-deck-tools="0"] [data-deck-do="up"]');
    await until(page, (want) => document.querySelector('[data-deck-line="0-0"]').value === want, l0[1]);
    eq(label + "：上移：兩行換過來，點的還是同一行", [(await deckText(page, 0)).split("\n").slice(0, 2), await page.evaluate(() => document.activeElement.getAttribute("data-deck-line")), await page.locator('[data-deck-tools="0"] [data-deck-do="up"]').isDisabled()], [[l0[1], l0[0]], "0-0", true]);
    await tapOn('[data-deck-tools="0"] [data-deck-do="down"]');
    await until(page, (want) => document.querySelector('[data-deck-line="0-0"]').value === want, l0[0]);
    eq(label + "：下移：回到原來的順序", await deckText(page, 0), row0);
    // v0.33.0：抓著左邊的把手拖——同一格裡換位置、拖到別格，再拖回來
    const mid = async (sel) => { const b = await page.locator(sel).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, top: b.y, bottom: b.y + b.height }; };
    // 先把目的地和要拖的那一行都捲進畫面，再當場量位置（先量再捲的話，位置是舊的：雲端的字比較高，會捲）
    let dragSaid = "";
    const dragTo = async (from, to, where) => {
      await page.locator(to).scrollIntoViewIfNeeded();
      await page.locator(from).scrollIntoViewIfNeeded();
      const a = await mid(from), t = await mid(to), y = where === "below" ? t.bottom + 4 : where === "above" ? t.top - 4 : t.top + 3, dir = y > a.y ? 1 : -1;
      dragSaid = JSON.stringify({ from, to, where, a, t, y, view: page.viewportSize() });
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(a.x, a.y + 8 * dir, { steps: 3 });
      await page.mouse.move(a.x, y, { steps: 8 });
      await page.mouse.move(a.x, y + dir);
      await page.mouse.up();
    };
    const settle = async (fn, arg) => { try { await until(page, fn, arg); } catch (e) { console.log("    拖曳沒有發生：" + dragSaid); } };
    ok(label + "：每一行左邊有把手", await page.locator('[data-deck-page="0"] .deck-row .grip').count() === l0.length);
    await dragTo('[data-deck-grip="0-0"]', '[data-deck-line="0-1"]', "below");
    await settle((want) => document.querySelector('[data-deck-line="0-0"]').value === want, l0[1]);
    eq(label + "：拖到下一行的下面：兩行換過來，一個字都沒少", (await deckText(page, 0)).split("\n"), [l0[1], l0[0]].concat(l0.slice(2)));
    await dragTo('[data-deck-grip="0-1"]', '[data-deck-line="0-0"]', "above");
    await settle((want) => document.querySelector('[data-deck-line="0-0"]').value === want, l0[0]);
    await dragTo('[data-deck-grip="0-' + (l0.length - 1) + '"]', '[data-deck-line="1-0"]', "top");
    await settle((n) => document.querySelectorAll('[data-deck-line^="1-"]').length === n, l1.length + 1);
    eq(label + "：拖到第 2 格的最上面：那一行搬過去", [(await deckText(page, 1)).split("\n")[0], await deckText(page, 0)], [l0[l0.length - 1], l0.slice(0, -1).join("\n")]);
    await tapOn('[data-deck-line="1-0"]');
    await tapOn('[data-deck-tools="1"] [data-deck-do="to"][data-deck-to="0"]');
    await until(page, (n) => document.querySelectorAll('[data-deck-line^="0-"]').length === n, l0.length);
    eq(label + "：搬回來：和一開始一樣", [await deckText(page, 0), await deckText(page, 1)], [row0, row1]);
    await tapOn('[data-deck-line="0-1"]');
    await until(page, () => document.querySelector('[data-deck-line="0-1"]').classList.contains("on"));
    await tapOn('[data-deck-tools="0"] [data-deck-do="to"][data-deck-to="1"]');
    await until(page, (n) => document.querySelectorAll('[data-deck-line^="1-"]').length === n, l1.length + 1);
    eq(label + "：移到第 2 格：接在那一格最後，原來那一格少一行，一個字都沒少", [await deckText(page, 1), await deckText(page, 0), await page.evaluate(() => document.activeElement.getAttribute("data-deck-line"))], [row1 + "\n" + l0[1], [l0[0]].concat(l0.slice(2)).join("\n"), "1-" + l1.length]);
    await tapOn('[data-deck-tools="1"] [data-deck-do="del"]');
    await until(page, (n) => document.querySelectorAll('[data-deck-line^="1-"]').length === n, l1.length);
    await tapOn('[data-deck-tools="1"] [data-deck-do="add"]');
    await until(page, (n) => document.querySelectorAll('[data-deck-line^="1-"]').length === n, l1.length + 1);
    await page.locator('[data-deck-line="1-' + l1.length + '"]').fill("自己加的一行");
    eq(label + "：刪掉再加一行：加在點的那一行下面", (await deckText(page, 1)).split("\n").slice(-1), ["自己加的一行"]);
    ok(label + "：長的句子整句看得到（那一行自己長高，沒有被切掉）", await page.evaluate(() => [].every.call(document.querySelectorAll("textarea.deck-line"), (e) => e.scrollHeight <= e.clientHeight + 3) && [].some.call(document.querySelectorAll("textarea.deck-line"), (e) => e.clientHeight > 60)));
    await page.waitForTimeout(300);
    eq(label + "：一行一列改的時候沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-三頁整理-一行一列");
    await tapOn("[data-deck-mode]");
    await page.waitForSelector('[data-deck-text="0"]');
    eq(label + "：改成整格文字：同一份字，可以整段貼", [await deckText(page, 1), await page.locator("[data-deck-line]").count(), await page.locator("[data-deck-mode]").textContent()], [row1 + "\n自己加的一行", 0, "改成一行一列"]);
    await page.waitForTimeout(300);
    eq(label + "：三頁整理的視窗沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-三頁整理");
    await page.locator('[data-deck-text="0"]').fill("我自己改的一句\n【小標】\n・第二句 (p.2)");
    await until(page, () => /你改過了/.test(document.querySelector("[data-deck-say]").textContent));
    await tapOn("[data-deck-keep]");
    await until(page, () => !document.querySelector(".dialog") && /記下來了/.test(document.getElementById("toast").textContent));
    eq(label + "：記下來：改過的在那一篇裡，筆記的字沒有動", await page.evaluate((t) => { const C = DaybookCore, it = DaybookStore.items().find((i) => C.isLit(i.id) && !i.x && i.title === t), d = C.litRead(it); return [C.litDeckRead(d)[0].lines, d.fields.figs.length > 50]; }, sci.title), [["我自己改的一句", "【小標】", "・第二句 (p.2)"], true]);
    eq(label + "：筆記沒有變", (await byTitle("made-up edge current")).fields.figs, sc.fields.figs);
    await until(page, () => document.getElementById("toast").hidden);
    await tapOn("[data-read-deck]");
    await page.waitForSelector("[data-deck-html]");
    eq(label + "：再打開，改過的還在（一行一列）", [await deckText(page, 0), await page.locator('[data-deck-line^="0-"]').count()], ["我自己改的一句\n【小標】\n・第二句 (p.2)", 3]);
    // ---- v0.34.0：加一格、刪一格（最多六格）；刪掉的那一格的字併到旁邊，一個字都不少
    const p0 = await deckText(page, 0), p1 = await deckText(page, 1), p2 = await deckText(page, 2);
    const pagesNow = () => page.locator("[data-deck-page]").count();
    eq(label + "：一開始三格，每一格可以刪，下面有「加一格」", [await pagesNow(), await page.locator("[data-deck-delpage]").count(), await page.locator("[data-deck-addpage]").isEnabled()], [3, 3, true]);
    await tapOn("[data-deck-addpage]");
    await until(page, () => document.querySelectorAll("[data-deck-page]").length === 4);
    eq(label + "：加一格：第 4 格是空的，游標在它的標題，原本三格沒有動", [await deckText(page, 3), await page.evaluate(() => document.activeElement.getAttribute("data-deck-title")), await deckText(page, 0), await deckText(page, 1), await deckText(page, 2)], ["", "3", p0, p1, p2]);
    await page.locator('[data-deck-title="3"]').fill("自己加的一格");
    await tapOn('[data-deck-line="0-2"]');
    await until(page, () => document.querySelector('[data-deck-line="0-2"]').classList.contains("on"));
    await tapOn('[data-deck-tools="0"] [data-deck-do="to"][data-deck-to="3"]');
    await until(page, () => document.querySelectorAll('[data-deck-line^="3-"]').length === 1);
    eq(label + "：一行可以移到新的那一格", [await deckText(page, 3), await deckText(page, 0)], [p0.split("\n")[2], p0.split("\n").slice(0, 2).join("\n")]);
    await page.waitForTimeout(260);
    eq(label + "：四格的時候沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-分頁整理-四格");
    await tapOn("[data-deck-addpage]");
    await until(page, () => document.querySelectorAll("[data-deck-page]").length === 5);
    await tapOn("[data-deck-addpage]");
    await until(page, () => document.querySelectorAll("[data-deck-page]").length === 6);
    eq(label + "：最多六格：「加一格」按不了，旁邊說為什麼", [await page.locator("[data-deck-addpage]").isDisabled(), /最多 6 格/.test(await page.locator(".deck-more .say").textContent())], [true, true]);
    eq(label + "：六格的時候沒有超出畫面", await overflow(page), []);
    await tapOn('[data-deck-delpage="5"]');
    await until(page, () => document.querySelectorAll("[data-deck-page]").length === 5);
    await tapOn('[data-deck-delpage="4"]');
    await until(page, () => document.querySelectorAll("[data-deck-page]").length === 4);
    // 刪第 3 格（中間的）：它的字接在第 2 格後面；刪第 1 格：它的字放到下一格的最前面
    await tapOn('[data-deck-delpage="2"]');
    await until(page, () => document.querySelectorAll("[data-deck-page]").length === 3);
    eq(label + "：刪掉中間一格：字併到上一格的最後，後面的格子往前排，一個字都沒少", [await deckText(page, 1), await deckText(page, 2), await page.locator('[data-deck-title="2"]').inputValue()], [p1 + "\n" + p2, p0.split("\n")[2], "自己加的一格"]);
    await tapOn('[data-deck-delpage="0"]');
    await until(page, () => document.querySelectorAll("[data-deck-page]").length === 2);
    eq(label + "：刪掉第 1 格：字放到下一格的最前面", await deckText(page, 0), p0.split("\n").slice(0, 2).join("\n") + "\n" + p1 + "\n" + p2);
    await tapOn('[data-deck-delpage="1"]');
    await until(page, () => document.querySelectorAll("[data-deck-page]").length === 1);
    eq(label + "：剩一格就不能再刪，所有的字都還在", [await page.locator("[data-deck-delpage]").count(), await deckText(page, 0)], [0, p0.split("\n").slice(0, 2).join("\n") + "\n" + p1 + "\n" + p2 + "\n" + p0.split("\n")[2]]);
    // 照筆記重排 → 回到三格；再做成四格記下來
    await tapOn("[data-deck-reset]");
    await until(page, () => document.querySelectorAll("[data-deck-page]").length === 3);
    await tapOn("[data-deck-addpage]");
    await until(page, () => document.querySelectorAll("[data-deck-page]").length === 4);
    await page.locator('[data-deck-title="3"]').fill("自己加的一格");
    await tapOn('[data-deck-tools="3"] [data-deck-do="add"]');
    await until(page, () => document.querySelectorAll('[data-deck-line^="3-"]').length === 1);
    await page.locator('[data-deck-line="3-0"]').fill("第四格的一句");
    await page.locator('[data-deck-line="0-0"]').fill("我自己改的一句\n【小標】\n・第二句 (p.2)");
    await tapOn("[data-deck-mode]");
    await tapOn("[data-deck-mode]");
    await tapOn("[data-deck-keep]");
    await until(page, () => !document.querySelector(".dialog") && /記下來了/.test(document.getElementById("toast").textContent));
    eq(label + "：四格記下來：第 4 格在那一篇裡", await page.evaluate((t) => { const C = DaybookCore, it = DaybookStore.items().find((i) => C.isLit(i.id) && !i.x && i.title === t), deck = C.litDeckRead(C.litRead(it)); return [deck.length, deck[3].title, deck[3].lines]; }, sci.title), [4, "自己加的一格", ["第四格的一句"]]);
    await until(page, () => document.getElementById("toast").hidden);
    await tapOn("[data-read-deck]");
    await page.waitForSelector("[data-deck-html]");
    eq(label + "：再打開還是四格", [await pagesNow(), await deckText(page, 3), await page.locator('[data-deck-title="3"]').inputValue()], [4, "第四格的一句", "自己加的一格"]);
    if (!v.touch) {
      const [dw] = await Promise.all([page.waitForEvent("download"), page.click("[data-deck-html]")]);
      const dh = require("fs").readFileSync(await dw.path(), "utf8");
      ok(label + "：存成網頁檔：四格、改過的字、小標和頁碼都在，沒有程式和外面的網址", (dh.match(/<section class="slide">/g) || []).length === 4 && dh.includes("<h2>自己加的一格</h2>") && dh.includes("<p>第四格的一句</p>") && dh.includes("<p>我自己改的一句</p>") && dh.includes("<h3>小標</h3>") && dh.includes('<li>第二句 <span class="pg">p.2</span></li>') && !/<script|https?:/i.test(dh));
      await until(page, () => !document.querySelector(".dialog"));
    } else {
      await page.click('.dialog button:text-is("取消")');
      await until(page, () => !document.querySelector(".dialog"));
    }
    await until(page, () => document.getElementById("toast").hidden);
    await tapOn("[data-read-deck]");
    await tapOn("[data-deck-reset]");
    await tapOn("[data-deck-keep]");
    await until(page, () => !document.querySelector(".dialog"));
    eq(label + "：照筆記重排再記下來：那一段拿掉了", await page.evaluate((t) => { const C = DaybookCore, it = DaybookStore.items().find((i) => C.isLit(i.id) && !i.x && i.title === t); return C.litDeckRead(C.litRead(it)); }, sci.title), null);
    await tapOn('[data-read-mode="edit"]');
    await page.waitForSelector(".passes");
    // 補充資料：主文已經在這裡 → 附在主文底下，不另開一篇
    const nLit = (await lit()).length;
    await until(page, () => document.getElementById("toast").hidden);
    await goto(page, base, "#/lit");
    await page.click('.head-tools .btn.primary');
    await page.setInputFiles(".dialog [data-lit-pdf]", { name: "supp.pdf", mimeType: "application/pdf", buffer: M.pdf(M.supp(sci.title), { deflate: true }) });
    await until(page, () => /的補充資料：PDF 放在這一篇底下，沒有另開一篇；加了 2 張圖的圖說/.test(document.getElementById("toast").textContent) && !!document.querySelector(".passes"));
    const withSupp = await byTitle("made-up edge current");
    eq(label + "：補充資料：沒有多一篇，PDF 在主文底下，圖編成 S1、S2、出處是補充資料的頁碼", [(await lit()).length, withSupp.nfiles, /\n- Fig\. S1：Made-up spectra of the test metal\. 〔補充 p\.1〕\n {2}分圖 a：Made-up image of the device\.\n {2}分圖 b：/.test(withSupp.fields.figs), /\n- Fig\. S2：Made-up curves[^\n]*〔補充 p\.1〕/.test(withSupp.fields.figs), withSupp.fields.figs.indexOf(sc.fields.figs)],
      [nLit, 2, true, true, 0]);
    eq(label + "：主文在畫面上是同一篇", await page.locator("h1.title.paper").textContent(), sci.title);
    await tapOn('[data-read-mode="read"]');
    await page.waitForSelector(".rows.read");
    ok(label + "：重點整理：補充資料的出處寫「補充 p.1」", (await page.locator(".rows.read .src").allTextContents()).filter((t) => t === "補充 p.1").length >= 2);
    await tapOn('.rows.read .row.fig >> nth=2 >> .src');
    await page.waitForSelector(".src-para mark");
    ok(label + "：點補充資料的頁碼：在補充資料那個檔裡找到原文，說是哪個檔", /Made-up spectra of the test metal/.test(await page.locator(".src-para mark").textContent()) && /supp\.pdf/.test(await page.locator(".dialog h2").textContent()));
    await page.click('.dialog .btn.primary:has-text("關掉")');
    await until(page, () => !document.querySelector(".src-para"));
    await tapOn('[data-read-mode="edit"]');
    await page.waitForSelector(".passes");
    await until(page, () => document.getElementById("toast").hidden);
    await goto(page, base, "#/lit");
    await page.click('.head-tools .btn.primary');
    await page.setInputFiles(".dialog [data-lit-pdf]", { name: "supp-again.pdf", mimeType: "application/pdf", buffer: M.pdf(M.supp(sci.title), { deflate: true }) });
    await until(page, () => /圖說本來就有了，沒有重複放/.test(document.getElementById("toast").textContent));
    eq(label + "：同一份補充資料再放一次：圖說不重複", (await byTitle("made-up edge current")).fields.figs, withSupp.fields.figs);
    // 已經放成獨立一篇的補充資料：按一下併到主文底下，可以復原
    await until(page, () => document.getElementById("toast").hidden);
    const oldId = await page.evaluate((t) => { const C = DaybookCore, S = DaybookStore, it = C.makeLit({ title: t + " (Supporting Information)", fields: { figs: "- Fig. S9：Old made-up figure 〔p.2〕\n  我：補充那篇寫的話", method: "- 補充的做法 〔p.3〕" } }, S.ctx()); return S.save([it]).then(() => it.id); }, sci.title);
    await goto(page, base, "#/lit/" + oldId);
    await page.waitForSelector("[data-supp-move]");
    await tapOn("[data-supp-move]");
    await page.click('.dialog .btn.danger:has-text("併過去")');
    await until(page, (id) => { const it = DaybookStore.items().find((i) => i.id === id); return (!it || it.x) && /併好了：1 張圖、1 格筆記/.test(document.getElementById("toast").textContent); }, oldId);
    const merged = await byTitle("made-up edge current");
    eq(label + "：併到主文底下：圖連我寫的話一起、別的格子接在後面、原本的一個字都不少", [/\n- Fig\. S9：Old made-up figure 〔補充 p\.2〕\n {2}我：補充那篇寫的話/.test(merged.fields.figs), merged.fields.figs.indexOf(withSupp.fields.figs), /（補充資料）\n- 補充的做法 〔p\.3〕$/.test(merged.fields.method), (await lit()).length], [true, 0, true, nLit]);
    await page.click("#toast button");
    await until(page, (id) => { const it = DaybookStore.items().find((i) => i.id === id); return !!it && !it.x; }, oldId);
    eq(label + "：併錯了可以復原：兩篇都回到原來的樣子", [(await byTitle("made-up edge current")).fields.figs, (await lit()).length], [withSupp.fields.figs, nLit + 1]);
    // v0.32.0：標題寫法不一樣、找不到主文 → 自己從清單選
    await until(page, () => document.getElementById("toast").hidden);
    const lostId = await page.evaluate(() => { const C = DaybookCore, S = DaybookStore, it = C.makeLit({ title: "Supplementary Information for a differently written made-up title", fields: { figs: "- Fig. S7：Lost made-up figure 〔p.4〕" } }, S.ctx()); return S.save([it]).then(() => it.id); });
    await goto(page, base, "#/lit/" + lostId);
    await page.waitForSelector("[data-supp-pick]");
    eq(label + "：找不到主文：說找不到，只給「選主文」", [await page.locator("[data-supp-move]").count(), await page.locator("[data-supp-pick]").textContent(), /還沒找到主文/.test(await page.locator(".supp-row .say").textContent())], [0, "選主文，併過去", true]);
    await tapOn("[data-supp-pick]");
    await page.waitForSelector("[data-pick-main]");
    ok(label + "：清單裡沒有自己那一篇", await page.locator('[data-pick-main="' + lostId + '"]').count() === 0 && await page.locator("[data-pick-main]").count() >= 2);
    await page.locator("[data-pick-q]").fill("edge current in made-up metal");
    await until(page, () => document.querySelectorAll("[data-pick-main]").length >= 1 && [].every.call(document.querySelectorAll("[data-pick-main] .link-title"), (e) => /edge current/.test(e.textContent)));
    await page.waitForTimeout(300);
    eq(label + "：選主文的視窗沒有超出畫面", await overflow(page), []);
    await shot(page, (v.touch ? "phone" : "desktop") + "-" + kind + "-文獻-選主文");
    await tapOn('[data-pick-main="' + withSupp.id + '"]');
    await page.waitForSelector('.dialog .btn.danger:has-text("併過去")');
    ok(label + "：選了還會再問一次，說是併到哪一篇", (await page.locator(".dialog .say").textContent()).includes(sci.title.slice(0, 30)));
    await page.click('.dialog .btn.danger:has-text("併過去")');
    await until(page, (id) => { const it = DaybookStore.items().find((i) => i.id === id); return (!it || it.x) && /併好了：1 張圖/.test(document.getElementById("toast").textContent); }, lostId);
    ok(label + "：自己選的主文：圖併過去了", /\n- Fig\. S7：Lost made-up figure 〔補充 p\.4〕/.test((await byTitle("made-up edge current")).fields.figs));
    eq(label + "：沒有連到別的地方", problems, []);
    await ctx.close();
  }
}

/** 從別的記事本貼上、匯入：自動認步驟，認錯的改得掉。內容全部是編的。 */
async function tidyFlow(kind, browser, base) {
  const label = kind + " 匯入、自動整理";
  console.log("手機版（網站）：" + label);
  const problems = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: "zh-TW", timezoneId: "Asia/Taipei" });
  const page = await ctx.newPage();
  watch(page, label, base, problems);
  await page.clock.install({ time: NOW });
  await page.goto(base);
  await ready(page);
  const paste = (sel, plain, html) => page.evaluate(([sel, plain, html]) => {                 // 自己組貼上的事件：測試環境不能碰真的剪貼簿
    const el = document.querySelector(sel), e = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(e, "clipboardData", { value: { getData: (t) => t === "text/html" ? html || "" : plain, files: [], items: [], types: [] } });
    if (el.dispatchEvent(e)) { el.setRangeText(plain, el.selectionStart, el.selectionEnd, "end"); el.dispatchEvent(new Event("input", { bubbles: true })); }
  }, [sel, plain, html]);
  const saved = () => page.evaluate(() => DaybookStore.items().filter((i) => i.t === "page" && !i.x).map((i) => [i.title, i.text]));
  const recipe = "示範製程\n\n材料\n- 藥水甲\n\n旋塗 4000 rpm 60 s\n烤 180 °C 3 min\n顯影 60 s\n\n功率：50 W\n流量：40 sccm";

  // 貼在新的一頁：馬上排好，按「調整」可以改
  await goto(page, base, "#/book/new");
  await page.click(".page-text");
  await paste(".page-text", recipe);
  const want = "# 材料\n\n・藥水甲\n\n1. 旋塗 4000 rpm 60 s\n2. 烤 180 °C 3 min\n3. 顯影 60 s\n\n| 項目 | 數值 |\n| 功率 | 50 W |\n| 流量 | 40 sccm |";
  eq(label + "：貼上就排好了", [await page.inputValue(".page-title"), await page.inputValue(".page-text")], ["示範製程", want]);
  await page.click('#toast button:has-text("調整")');
  await page.waitForSelector(".tidy-row");
  eq(label + "：用字面猜的有標出來", await page.locator(".tidy .guess").count(), 3);
  await page.waitForTimeout(700);                                                        // 等下面選單的泡泡停好
  eq(label + "：看一下的視窗沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-匯入-看一下");
  await page.locator(".tidy-row", { hasText: "旋塗" }).locator("select").selectOption("p");
  await page.click(".tidy-more button");
  eq(label + "：同一段一起改", await page.$$eval(".tidy-row", (l) => l.map((x) => x.dataset.k).join("")), "hppppprr".replace("ppppp", "pppp"));
  await page.click('.dialog .chip:has-text("自動認的")');
  await page.locator(".tidy-row", { hasText: "烤" }).locator("select").selectOption("c");
  await page.click('.dialog button:has-text("套用")');
  ok(label + "：改過的套用回那一頁", (await page.inputValue(".page-text")).includes("1. 旋塗 4000 rpm 60 s\n   烤 180 °C 3 min\n2. 顯影 60 s"));
  await page.click('.page-tools button:has-text("寫好了")');
  await page.waitForSelector(".read");
  eq(label + "：看的時候是可以打勾的步驟", await page.locator(".read .run-line, .read ol, .read .steps").count() > 0, true);
  ok(label + "：存好了，看的時候就是可以打勾的步驟", (await saved())[0][0] === "示範製程");

  // 一般的文章、片單照平常的貼，不亂動
  await goto(page, base, "#/book/new");
  await page.click(".page-text");
  await paste(".page-text", "甲片名\n乙片名\n丙片名\n丁片名");
  eq(label + "：一般的清單照原樣", await page.inputValue(".page-text"), "甲片名\n乙片名\n丙片名\n丁片名");
  await page.click('.page-tools button:has-text("自動整理")');
  await page.click('.dialog .chip:has-text("每行一步")');
  await page.click('.dialog button:has-text("套用")');
  eq(label + "：自己按「每行一步」就全部變步驟", await page.inputValue(".page-text"), "1. 甲片名\n2. 乙片名\n3. 丙片名\n4. 丁片名");

  // 匯入：網頁格式（Notion、Word、備忘錄複製來的）、檔案
  await goto(page, base, "#/book");
  await page.click('.head-tools button:has-text("匯入")');
  await page.waitForSelector(".tidy-in");
  await paste(".tidy-in", "示範 甲 乙 丙 欄 值 1 2", '<h2>示範</h2><ol><li>甲<ul><li>乙</li></ul></li><li><b>丙</b></li></ol><table><tr><th>欄</th><th>值</th></tr><tr><td>1</td><td>2</td></tr></table><img src="https://example.com/x.png" onerror="window.__bad=1"><script>window.__bad=1</scr' + 'ipt>');
  eq(label + "：網頁格式的清單、表格讀得出來", await page.inputValue(".tidy-in"), "# 示範\n\n1. 甲\n   - 乙\n2. 丙\n\n| 欄 | 值 |\n| 1 | 2 |");
  await page.click('.dialog button:has-text("下一步")');
  await page.waitForSelector(".tidy-row");
  eq(label + "：標題自動填好", await page.inputValue(".dialog .box-input"), "示範");
  await page.click('.dialog button:has-text("存成一頁")');
  await page.waitForSelector(".read");
  ok(label + "：貼來的網頁裡的程式和圖都沒有動", await page.evaluate(() => !window.__bad));
  await goto(page, base, "#/book");
  const before = (await saved()).length;
  await page.click('.head-tools button:has-text("匯入")');
  await page.setInputFiles('.dialog input[type="file"]', [
    { name: "機台.txt", mimeType: "text/plain", buffer: Buffer.from("1) 開機\n2) 等 5 分鐘\n3) 量測") },
    { name: "參數.csv", mimeType: "text/csv", buffer: Buffer.from("項目,值\n功率,50 W\n") },
    { name: "舊筆記.enex", mimeType: "application/xml", buffer: Buffer.from('<?xml version="1.0"?><en-export><note><title>第一則</title><content><![CDATA[<?xml version="1.0"?><!DOCTYPE en-note SYSTEM "x"><en-note><div>早安</div><div><en-todo checked="false"/>量測甲</div></en-note>]]></content></note><note><title>第二則</title><content><![CDATA[<en-note><ol><li>甲</li><li>乙</li></ol></en-note>]]></content></note></en-export>') }]);
  await until(page, () => /共 4 頁/.test(document.querySelector(".dialog").innerText));
  for (const w of [320, 390]) { await page.setViewportSize({ width: w, height: 700 }); await page.waitForTimeout(700); eq(label + "：好幾頁一起看，" + w + " 寬沒有超出畫面", await overflow(page), []); }
  ok(label + "：按鈕看得到，不用捲", await page.evaluate(() => { const r = [...document.querySelectorAll(".dialog .acts button")].pop().getBoundingClientRect(); return r.bottom <= innerHeight; }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('.dialog button:has-text("下一頁")');
  await shot(page, kind + "-匯入-好幾頁");
  await page.click('.dialog button:has-text("存成 4 頁")');
  await until(page, (n) => DaybookStore.items().filter((i) => i.t === "page" && !i.x).length === n, before + 4);
  const all = Object.fromEntries(await saved());
  eq(label + "：四頁都對", [all["機台"], all["參數"], all["第一則"], all["第二則"]], ["1. 開機\n2. 等 5 分鐘\n3. 量測", "| 項目 | 值 |\n| 功率 | 50 W |", "# 早安\n\n・量測甲", "1. 甲\n2. 乙"]);
  await page.click('#toast button:has-text("復原")');
  await until(page, (n) => DaybookStore.items().filter((i) => i.t === "page" && !i.x).length === n, before);
  ok(label + "：匯入可以整批復原", true);

  // Word 檔：清單、標題、表格、追蹤修訂；拖把手換順序
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', P = (t, pr) => `<w:p>${pr ? `<w:pPr>${pr}</w:pPr>` : ""}<w:r><w:t>${t}</w:t></w:r></w:p>`, N = (id, l) => `<w:numPr><w:ilvl w:val="${l || 0}"/><w:numId w:val="${id}"/></w:numPr>`;
  const docx = zip({
    "word/document.xml": `<?xml version="1.0"?><w:document ${W}><w:body>${P("示範 SOP", '<w:pStyle w:val="1"/>')}${P("開機", N(1))}${P("先看水", N(2, 1))}${P("抽真空", N(1))}<w:p><w:pPr>${N(1)}</w:pPr><w:r><w:t>等 </w:t></w:r><w:del><w:r><w:delText>5</w:delText></w:r></w:del><w:ins><w:r><w:t>10 分鐘</w:t></w:r></w:ins></w:p><w:tbl><w:tr><w:tc>${P("項目")}</w:tc><w:tc>${P("值")}</w:tc></w:tr><w:tr><w:tc>${P("功率")}</w:tc><w:tc>${P("50 W")}</w:tc></w:tr></w:tbl>${P("注意", '<w:pStyle w:val="1"/>')}${P("手套", N(2))}</w:body></w:document>`,
    "word/numbering.xml": `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`,
    "word/styles.xml": `<w:styles ${W}><w:style w:styleId="1"><w:name w:val="heading 1"/></w:style></w:styles>` });
  await page.click('.head-tools button:has-text("匯入")');
  await page.setInputFiles('.dialog input[type="file"]', [{ name: "示範.docx", mimeType: "application/octet-stream", buffer: docx }, { name: "壞的.docx", mimeType: "application/octet-stream", buffer: Buffer.from("PK 壞掉") }]);
  await page.waitForSelector(".tidy-row");
  eq(label + "：Word 檔讀得出標題、編號、補充、表格", await page.$$eval(".tidy-row", (l) => l.map((x) => x.dataset.k + ":" + x.querySelector(".tidy-text").innerText.replace(/\s+/g, " ").trim())),
    ["s:1. 開機", "c:・先看水", "s:2. 抽真空", "s:3. 等 10 分鐘", "r:項目 ｜ 值", "r:功率 ｜ 50 W", "h:注意", "p:・手套"]);
  ok(label + "：壞掉的檔有說是哪一個", /壞的\.docx/.test(await page.textContent("#toast")));
  const spot = (i) => page.evaluate((i) => { const r = document.querySelector(`.tidy-row[data-i="${i}"] .grip`).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, i);
  await settled(page);                                                                    // 小視窗還在滑上來的時候量到的位置會不對
  const [x0, y0] = await spot(0), [, y3] = await spot(3);
  await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x0, y0 + 30, { steps: 3 }); await page.mouse.move(x0, y3 + 12, { steps: 6 });
  await shot(page, kind + "-匯入-換順序");
  await page.mouse.up();
  const order = () => page.$$eval(".tidy-row .tidy-text", (l) => l.slice(0, 4).map((x) => x.innerText.replace(/\s+/g, " ").trim()));
  eq(label + "：拖把手換順序，補充跟著走、編號重排", await order(), ["1. 抽真空", "2. 等 10 分鐘", "3. 開機", "・先看水"]);
  await page.focus('.tidy-row[data-i="2"] .grip');
  await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowUp");
  eq(label + "：用鍵盤也可以", await order(), ["1. 開機", "・先看水", "2. 抽真空", "3. 等 10 分鐘"]);
  await page.keyboard.press("ArrowDown");
  await page.click('.dialog button:has-text("存成一頁")');
  await page.waitForSelector(".read");
  ok(label + "：存進去的是排好的順序", (await saved()).some((p) => p[0] === "示範 SOP" && p[1].startsWith("1. 抽真空\n2. 開機\n   ・先看水\n3. 等 10 分鐘\n\n| 項目 | 值 |")));

  // 編輯的工具列：一列，「寫好了」看得到
  await goto(page, base, "#/book/new");
  for (const w of [320, 390]) {
    await page.setViewportSize({ width: w, height: 844 }); await page.waitForTimeout(700);
    ok(label + "：" + w + " 寬工具列只有一列", await page.evaluate(() => { const r = document.querySelector(".page-tools").getBoundingClientRect(), b = document.querySelector(".page-tools .primary").getBoundingClientRect(); return r.height < 60 && b.right <= innerWidth && b.left > 0; }));
    eq(label + "：" + w + " 寬沒有超出畫面", (await overflow(page)).filter((x) => !/strip|小標|自動整理|參數表/.test(x)), []);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, kind + "-工具列");
  // 幾百頁：先畫 60 頁
  await page.evaluate(() => { const S = DaybookStore, C = DaybookCore, a = []; for (let i = 0; i < 150; i++) a.push(C.makePage({ title: "很多頁 " + i, text: "x" }, S.ctx())); return S.save(a); });
  await goto(page, base, "#/book");
  await until(page, () => document.querySelectorAll(".row.page").length === 60);
  await page.click('button:has-text("再看 60 頁")');
  await until(page, () => document.querySelectorAll(".row.page").length === 120);
  ok(label + "：很多頁時一次畫 60 頁", true);

  // 太長的一頁：分成幾頁，不能少字
  await goto(page, base, "#/book");
  await page.click('.head-tools button:has-text("匯入")');
  await page.evaluate(() => { document.querySelector(".tidy-in").value = Array.from({ length: 2600 }, (_, i) => (i % 40 ? "" : "\n") + (i % 40 + 1) + ". 第" + i + "步要做的事").join("\n"); });
  await page.click('.dialog button:has-text("下一步")');
  await page.click('.dialog button:has-text("存成一頁")');
  await until(page, () => DaybookStore.items().some((i) => i.t === "page" && /第2599步/.test(i.text)));
  ok(label + "：太長的分成幾頁，每一步都在", await page.evaluate(() => { const t = DaybookStore.items().filter((i) => i.t === "page" && !i.x).map((i) => i.text).join("\n"); return Array.from({ length: 2600 }, (_, i) => t.includes(". 第" + i + "步要")).every(Boolean); }));
  // PDF 也能匯入記事本：折行接回來、每一步一行（v0.24.0）
  const PM = require("./pdfmake.js");
  await goto(page, base, "#/book");
  await page.click('.head-tools button:has-text("匯入")');
  await page.setInputFiles('.dialog input[type="file"]', [{ name: "made-up-sop.pdf", mimeType: "application/pdf", buffer: PM.pdf(PM.sop(), { deflate: true }) }, { name: "locked.pdf", mimeType: "application/pdf", buffer: PM.pdf(PM.sop(), { encrypt: true }) }]);
  await page.waitForSelector(".tidy-row");
  eq(label + "：PDF 讀得出三個步驟，折行的接成一行", await page.$$eval(".tidy-row", (l) => l.filter((x) => x.dataset.k === "s").map((x) => { const t = x.querySelector(".tidy-text").innerText.replace(/\s+/g, " ").trim(); return t.slice(0, 14) + "…" + t.slice(-12); })),
    ["1. Open the ma… five units.", "2. Load the sa…se the door.", "3. Pump down. …wenty units."]);
  ok(label + "：上鎖的 PDF 有說是哪一個", /locked\.pdf/.test(await page.textContent("#toast")));
  await page.click('.dialog button:has-text("存成一頁")');
  await until(page, () => DaybookStore.items().some((i) => i.t === "page" && !i.x && /set point of twenty units\./.test(i.text) && /never open the door/.test(i.text)));
  ok(label + "：PDF 存成記事本的一頁，字都在", true);

  // 長的一頁：收鍵盤時下面多出一大片空白，不會停在空白的地方（iPhone 錄影 2026-12-25）
  const long = await page.evaluate(() => DaybookStore.items().find((i) => i.t === "page" && /第2599步/.test(i.text)).id);
  await goto(page, base, "#/book/" + long);
  await page.waitForSelector(".read");                                                    // 換頁時會捲回最上面：等換好再捲
  await page.waitForTimeout(300);
  await page.evaluate(() => { document.querySelector(".stage").style.paddingBottom = "2500px"; scrollTo(0, 1e7); });
  await until(page, () => { const r = document.getElementById("main").lastElementChild.getBoundingClientRect(); return r.bottom > innerHeight * .4 && r.bottom <= innerHeight; });
  ok(label + "：不會停在一片空白", true);
  await page.waitForTimeout(600);
  await page.evaluate(() => scrollTo(0, 3000));
  await page.waitForTimeout(100);
  const was = await page.evaluate(() => scrollY);
  await page.waitForTimeout(700);
  eq(label + "：平常捲動不會被拉走", await page.evaluate(() => scrollY), was);
  eq(label + "：畫面沒有錯誤、沒有連到別的地方", problems, []);
  await ctx.close();
}

async function newcomerFlow(kind, browser, base) {
  const label = kind + " 第一次用";
  console.log("手機版（網站）：" + label);
  const problems = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: "zh-TW", timezoneId: "Asia/Taipei", acceptDownloads: true });
  const page = await ctx.newPage();
  watch(page, label, base, problems);
  await page.clock.install({ time: NOW });
  await page.goto(base);
  await ready(page, true);
  // 一次只問一件事：記什麼 → 第一項待辦 → 寫一句 → 挑樣子
  const step = (n) => until(page, (k) => (document.querySelector(".starter") || { dataset: {} }).dataset.step === k, String(n));
  await step(0);
  eq(label + "：先問想記什麼", await texts(page, ".uses b"), ["每天的生活", "工作、上課", "實驗"]);
  ok(label + "：沒有研究背景也看得懂（主選單、第一步沒有「樣品」以外的行話）", !/組會|A012|降溫|逾期/.test((await page.textContent("#nav")) + (await page.textContent(".starter h2"))));
  eq(label + "：第一步沒有超出畫面", await overflow(page), []);
  eq(label + "：手機下面的選單只有五個", await page.$$eval("#nav a", (l) => l.filter((a) => a.offsetWidth).map((a) => a.textContent)), ["今天", "待辦・日誌", "閱讀", "主題", "記事本"]);
  await shot(page, kind + "-第一次用-1");
  await page.click('.uses [data-use="life"]');
  await step(1);
  ok(label + "：選完直接可以打字", await page.evaluate(() => document.activeElement.getAttribute("data-keep") === "start-todo"));
  await shot(page, kind + "-第一次用-2");
  await page.keyboard.type("明天下午3點 剪頭髮");
  await page.keyboard.press("Enter");
  await step(2);
  eq(label + "：看得懂「明天下午3點」", await page.evaluate(() => DaybookStore.items().map((i) => [i.text, i.date, i.at])), [["剪頭髮", "2036-03-13", "15:00"]]);
  await until(page, () => /明天 15:00/.test(document.getElementById("toast").textContent));
  eq(label + "：第三步沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-第一次用-3");
  await page.click('#toast button');
  await until(page, () => DaybookStore.items()[0].text === "明天下午3點 剪頭髮");
  eq(label + "：「照我打的字」就照原本的", await page.evaluate(() => { const i = DaybookStore.items()[0]; return [i.date, i.at || ""]; }), ["2036-03-12", ""]);
  await page.fill('[data-keep="start-note"]', "今天的湯很好喝");
  await page.click('.starter button:has-text("寫好了")');
  await step(3);
  await shot(page, kind + "-第一次用-4");
  await page.click('.starter button:has-text("開始用")');
  await until(page, () => !document.querySelector(".starter") && document.querySelector('[data-keep="day-todo"]'));
  await until(page, () => !document.querySelector(".burst"));
  eq(label + "：小紙片會自己拿掉、今天頁沒有超出畫面", await overflow(page), []);
  eq(label + "：還沒開始寫時不顯示種類", await page.locator(".composer .chip:visible").count(), 0);
  await page.focus('[data-keep="day-note"]');
  eq(label + "：開始寫才出現，用的是生活的說法", await texts(page, ".composer .chip"), ["一般", "動手做", "想法", "和朋友", "書和電影"]);
  await page.click('.gear-btn');
  await page.waitForSelector('.chip[data-v="lab"]');
  await page.click('.chip[data-v="lab"]');
  await until(page, () => document.getElementById("nav-unit").textContent === "樣品");
  ok(label + "：在設定換用途，選單跟著換", true);
  await page.click('.chip[data-v="life"]');
  await until(page, () => document.getElementById("nav-unit").textContent === "主題");

  // 好幾天沒打開：一鍵重排，不用一項一項改；去年的今天；今天全部做完
  await page.evaluate(() => {
    const S = DaybookStore, C = DaybookCore, x = () => S.ctx(), d = (n) => C.addDays(S.today(), n);
    S.setPref("last-day", d(-6));
    return S.save([C.makeTodo({ text: "繳水費", date: d(-4) }, x()), C.makeTodo({ text: "澆花", date: d(-2), rep: "day" }, x()), C.makeNote({ text: "去年這天下雨", date: "2035-03-12", time: "20:10" }, x())]).then(() => 0);
  });
  await goto(page, base, "#/day");
  await page.reload();
  await ready(page, true);
  await page.waitForSelector(".nudge");
  ok(label + "：好久不見", /好久不見！有 2 項過了日期/.test(await page.textContent(".nudge")), await page.textContent(".nudge"));
  ok(label + "：去年的今天", /去年的今天/.test(await page.textContent(".row.back")) && (await page.textContent("#main")).includes("去年這天下雨"));
  eq(label + "：回來那一頁沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-好久不見");
  await page.click('.nudge button:has-text("都改到今天")');
  await until(page, () => !document.querySelector(".row.todo .late"));
  ok(label + "：接著才教 #（一次只出現一句）", await page.locator(".nudge").count() === 1 && /#旅行/.test(await page.textContent(".nudge")));
  eq(label + "：全部排到今天，重複的還在重複", await page.evaluate(() => DaybookStore.items().filter((i) => i.t === "todo").map((i) => [i.text, i.date, i.rep || ""]).sort()), [["明天下午3點 剪頭髮", "2036-03-12", ""], ["澆花", "2036-03-12", "day"], ["繳水費", "2036-03-12", ""]].sort());
  for (const t of ["繳水費", "澆花", "明天下午3點 剪頭髮"]) await toggle(page, t);
  await until(page, () => /今天的都做完了/.test(document.getElementById("toast").textContent));
  ok(label + "：今天全部做完會說", true);

  // 示範：不碰真的資料
  await page.goto(base + "?demo");
  await ready(page);
  ok(label + "：示範說清楚是編的", (await page.textContent("#tip")).includes("內容都是編的") && !(await page.textContent("#main")).includes("今天的湯"));
  await shown(page, ".row.note .thumb img");
  eq(label + "：示範沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-示範");
  await page.click('#tip .chip:has-text("一個樣品的紀錄")');
  await until(page, () => document.querySelectorAll(".row.magic").length === 3);
  await shown(page, ".thumbs.flat img");
  await shot(page, kind + "-示範-樣品頁");
  await page.click('#tip .chip:has-text("每週回顧")');
  await until(page, () => /量到超導/.test((document.querySelector('[data-keep="plan-now"]') || {}).value || ""));
  await page.click('#tip .chip:has-text("今天")');
  await addTodo(page, "示範裡加的");
  await page.click('.row.todo:has-text("示範裡加的") .check');
  await page.evaluate(() => DaybookStore.setPref("look", "cute"));

  // 示範有三種：記生活、工作、實驗的人看到的都是自己會寫的東西
  for (const [use, word] of [["life", "旅行"], ["work", "報告"]]) {
    await page.goto(base + "?demo=" + use);
    await ready(page);
    await shown(page, ".row.note .thumb img");
    ok(label + "：示範（" + use + "）沒有實驗的字", (await page.textContent("#main")).includes("#" + word) && !/A012|樣品|組會|實驗/.test((await page.textContent("#main")) + (await page.textContent("#nav"))));
    eq(label + "：示範（" + use + "）沒有超出畫面", await overflow(page), []);
    await shot(page, kind + "-示範-" + use);
    await page.click('#tip .chip:has-text("的紀錄")');
    await until(page, (w) => (document.querySelector("#main h1") || {}).textContent === "#" + w, word);
    await shot(page, kind + "-示範-" + use + "-一頁");
  }
  await page.goto(base + "?demo");
  await ready(page);
  await page.evaluate(() => DaybookStore.setPref("look", "cute"));

  // 存成網頁檔（用示範的內容）
  await goto(page, base + "?demo", "#/tag/A012");
  await page.click('button:has-text("給別人看")');
  await page.waitForSelector(".order-row");
  await page.waitForTimeout(260);
  eq(label + "：給別人看沒有超出畫面", await overflow(page), []);
  await shot(page, kind + "-給別人看");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click('button:has-text("存成網頁檔")')]);
  ok(label + "：檔名", /^daybook-.*-A012\.html$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  const html = fs.readFileSync(await dl.path(), "utf8");
  if (SHOTS) fs.writeFileSync(path.join(SHOTS, kind + "-share.html"), html);
  const other = await ctx.newPage();
  await other.setContent(html);
  await until(other, () => { const l = [...document.images]; return l.length === 2 && l.every((i) => i.complete && i.naturalWidth); });
  ok(label + "：網頁檔打開看得到字、照片、說明", (await other.textContent("main")).includes("3 K 附近電阻掉到零") && (await other.textContent("main")).includes("四個接點都接得上") && !(await other.textContent("main")).includes("組會：老師"));
  eq(label + "：網頁檔沒有超出畫面", await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await shot(other, kind + "-網頁檔");
  await other.close();

  // 回到自己的：剛剛示範裡做的都不在
  await page.click('#tip button:has-text("開始用自己的")');
  await until(page, () => !location.search && document.documentElement.getAttribute("data-ready") && document.querySelector(".row.todo"));
  eq(label + "：示範沒有動到自己的資料", await page.evaluate(() => [DaybookStore.items().some((i) => i.text === "示範裡加的"), DaybookStore.items().some((i) => i.text === "今天的湯很好喝"), DaybookStore.getPref("look", ""), DaybookStore.getPref("use", "")]), [false, true, "", "life"]);
  eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
  await ctx.close();
}

/** 電腦：快捷鍵、找東西、捲到哪、更新後的新功能。 */
async function keysFlow(kind, browser, base) {
  const label = kind + " 快捷鍵";
  console.log("手機版（網站）：" + label);
  const problems = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 700 }, locale: "zh-TW", timezoneId: "Asia/Taipei" });
  const page = await ctx.newPage();
  watch(page, label, base, problems);
  await page.clock.install({ time: NOW });
  await page.goto(base);
  await ready(page);
  eq(label + "：第一次用不會跳「已更新」", await page.isVisible("#toast"), false);
  await page.keyboard.press("n");
  await page.waitForSelector(".dialog");
  await page.fill(".dialog textarea", "量 #B034 的 IV");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".dialog", { state: "detached" });
  eq(label + "：N 新增待辦", await texts(page, ".row.todo .text"), ["量 #B034 的 IV"]);
  // 「30 分鐘後」從現在算：在別天的頁面打也是今天（v0.46.0）
  await goto(page, base, "#/day/2036-03-20");
  await page.keyboard.press("n");
  await page.waitForSelector(".dialog");
  await page.fill(".dialog textarea", "30 分鐘後 關火");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".dialog", { state: "detached" });
  const soon = await page.evaluate(() => { const it = DaybookStore.items().find((x) => x.text === "關火"); return it && [it.date, it.at]; });
  ok(label + "：30 分鐘後，排在今天那個時間", !!soon && soon[0] === "2036-03-12" && /^10:3\d$/.test(soon[1]), soon);
  await page.evaluate(() => { const S = DaybookStore; return S.save([DaybookCore.remove(S.items().find((x) => x.text === "關火"), S.ctx())]).then(() => 0); });
  await goto(page, base, "#/day");
  await page.keyboard.press("ArrowRight");
  await until(page, () => document.querySelector(".date-num").textContent === "3/13");
  await page.keyboard.press("t");
  await until(page, () => document.querySelector(".date-num").textContent === "3/12");
  await page.keyboard.press("Control+k");
  await page.waitForSelector(".finder");
  await page.fill(".finder input", "b034");
  await shot(page, kind + "-找東西");
  ok(label + "：找樣品編號，第一個是那個樣品的全部紀錄", (await texts(page, ".find button .t"))[0] === "#B034 的全部紀錄", await texts(page, ".find button .t"));
  await page.fill(".finder input", "的 IV");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".dialog textarea");
  eq(label + "：找得到就打開那一項", await page.inputValue(".dialog textarea"), "量 #B034 的 IV");
  await page.fill(".dialog textarea", "量 #B034 的 IV 曲線");
  await page.keyboard.press("Control+Enter");
  await page.waitForSelector(".dialog", { state: "detached" });
  eq(label + "：小視窗裡 Ctrl Enter 就存了", await page.evaluate(() => DaybookStore.items()[0].text), "量 #B034 的 IV 曲線");
  await page.click(".row.todo .text");
  await page.fill(".dialog textarea", "改到一半");
  await page.keyboard.press("Escape");
  ok(label + "：改到一半按 Esc，先說一聲、不會直接不見", /再按一次 Esc/.test(await page.textContent("#toast")) && (await page.inputValue(".dialog textarea")) === "改到一半");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".dialog", { state: "detached" });
  eq(label + "：再按一次才關掉，照舊沒存", [await page.evaluate(() => DaybookStore.items()[0].text), await page.isVisible("#toast")], ["量 #B034 的 IV 曲線", false]);
  await page.click(".row.todo .text");
  await page.waitForSelector(".dialog textarea");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".dialog", { state: "detached" });
  ok(label + "：沒改的按一次就關", true);
  await page.evaluate(() => { const S = DaybookStore; return S.save([DaybookCore.edit(S.items()[0], { text: "量 #B034 的 IV" }, S.ctx())]).then(() => 0); });
  const visited = [];
  for (const k of "123456") { await page.keyboard.press(k); await page.waitForTimeout(60); visited.push(await page.evaluate(() => location.hash)); }
  eq(label + "：數字鍵照左邊選單由上往下", visited, ["#/day", "#/todos", "#/lit", "#/samples", "#/book", "#/settings"]);
  await page.keyboard.press("e");
  eq(label + "：E 新增行程", await page.textContent('.dialog .seg [aria-pressed="true"]'), "行程");
  await page.keyboard.press("Escape");
  await page.keyboard.press("t");
  await until(page, () => location.hash === "#/day" && !!document.querySelector(".date-num"));      // 網址先變、畫面晚一點點才換：等換好再按，不然換頁會把剛打開的視窗關掉
  await page.keyboard.press("n");
  await page.waitForSelector(".dialog");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await page.fill(".finder input", "12/25");
  await page.keyboard.press("Enter");
  await until(page, () => location.hash === "#/day/2036-12-25");
  ok(label + "：打日期就跳到那天", true);
  await page.click('[data-keep="day-todo"]');
  await page.keyboard.type("nt1");
  eq(label + "：正在打字時快捷鍵不會搶走", [await page.inputValue('[data-keep="day-todo"]'), await page.evaluate(() => location.hash)], ["nt1", "#/day/2036-12-25"]);

  // 自己把游標移到前面：不會被拉回最後
  await page.keyboard.press("Home");
  await page.waitForTimeout(500);
  eq(label + "：自己移動的游標不會被拉走", await page.$eval('[data-keep="day-todo"]', (el) => el.selectionStart), 0);
  await page.fill('[data-keep="day-todo"]', "");

  // 很多資料：重畫要快；切去別頁再回來還在原來的地方
  await page.evaluate(() => { const C = DaybookCore, S = DaybookStore, out = []; for (let i = 0; i < 3000; i++) out.push(C.makeNote({ text: "第 " + i + " 筆 #A" + (i % 20), kind: "exp", date: C.addDays("2036-03-12", -(i % 400)) }, S.ctx())); return S.save(out).then(() => 0); });
  await goto(page, base, "#/journal");
  await page.waitForSelector(".row.note");
  const began = Date.now();                                        // 頁面裡的時鐘是固定的，要在外面量
  await page.evaluate(() => { for (let i = 0; i < 10; i++) { dispatchEvent(new HashChangeEvent("hashchange")); document.body.offsetHeight; } });
  const ms = Math.round((Date.now() - began) / 10);
  console.log("  3000 筆日誌，日誌頁重畫 " + ms + " ms");
  ok(label + "：3000 筆日誌重畫不到 400 ms", ms < 400, ms);
  await page.evaluate(() => scrollTo(0, 900));
  await goto(page, base, "#/todos");
  await page.waitForSelector(".title");
  await goto(page, base, "#/journal");
  await until(page, () => Math.abs(scrollY - 900) < 3);
  ok(label + "：切去別頁再回來，還在原來的地方", true);

  // 從舊版更新上來
  await page.evaluate(() => localStorage.setItem("daybook.seen", "0.0.1"));
  await page.reload();
  await ready(page);
  await page.click('#toast button:has-text("看新功能")');
  ok(label + "：更新後看得到這版的新功能", (await page.textContent(".dialog")).includes("v" + (await page.evaluate(() => DAYBOOK_VERSION))));
  eq(label + "：新功能視窗沒有超出畫面", await overflow(page), []);
  await page.keyboard.press("Escape");
  await goto(page, base, "#/settings");
  await page.click('.look-opt[data-v="cute"]');
  await page.click('.chip:text-is("薰衣草")');
  await goto(page, base, "#/day");
  await shot(page, kind + "-可愛風-電腦");
  eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
  await ctx.close();
}

/** v0.58.0：滑鼠點得到的，只用鍵盤也做得到。每一頁找「游標是手、可是 Tab 停不到」的；手指滑的動作在小視窗裡都有按鈕。 */
async function handsFlow(kind, browser, base) {
  const label = kind + " 只用鍵盤";
  console.log("手機版（網站）：" + label);
  const problems = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "zh-TW", timezoneId: "Asia/Taipei" });
  const page = await ctx.newPage();
  watch(page, label, base, problems);
  await page.goto(base + "?demo");
  await page.waitForSelector(".row.todo");
  const mouseOnly = () => {
    const seen = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 3 && r.height > 3 && c.visibility !== "hidden" && c.pointerEvents !== "none"; };
    const hand = (e) => getComputedStyle(e).cursor === "pointer" && seen(e);
    const stops = (e) => e.tabIndex >= 0 && e.matches("a[href],button,input,select,textarea,summary,[tabindex]");
    const out = [];
    for (const e of document.querySelectorAll("body *")) {
      if (!hand(e) || e.disabled || (e.parentElement && hand(e.parentElement)) || (e.closest("svg") && e.tagName !== "svg")) continue;
      let a = e;
      while (a && !stops(a)) a = a.parentElement;
      if (a || (e.tagName === "LABEL" && e.control && e.control.tabIndex >= 0) || [...e.querySelectorAll("*")].some(stops)) continue;
      out.push(e.tagName + "." + String(e.className.baseVal === undefined ? e.className : e.className.baseVal) + "：" + (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 20));
    }
    return out;
  };
  for (const v of ["day", "todos", "journal", "book", "lit", "cv", "samples", "tag/A012", "week", "plan", "monthly", "vault", "settings"]) {
    await page.evaluate((h) => { location.hash = "#/" + h; }, v);
    await page.waitForTimeout(350);
    eq(label + "：「" + v + "」沒有只能用滑鼠點的", await page.evaluate(mouseOnly), []);
  }
  // 往左滑刪除、往右滑排到明天：電腦上 Tab 到那一項、按 Enter，小視窗裡有同樣的兩顆
  await page.evaluate(() => { location.hash = "#/todos"; });
  await page.waitForSelector(".row.todo .body[role=button]");
  await page.focus(".row.todo .body[role=button]");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".dialog");
  const btns = await texts(page, ".dialog button");
  ok(label + "：手指滑的「刪除」「明天」，小視窗裡都有按鈕", btns.includes("刪除") && btns.includes("明天"), btns);
  await page.keyboard.press("Escape");
  await page.waitForSelector(".dialog", { state: "detached" });
  await page.evaluate(() => { location.hash = "#/settings"; });
  await page.waitForSelector("#who-sees");
  await page.focus('#who-sees [role="button"]');
  await page.keyboard.press("Enter");
  ok(label + "：設定裡寫了怎麼全部刪掉", (await page.textContent("#who-sees .who")).includes("全部刪掉") && await page.isVisible("#who-sees .who"));
  eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems, []);
  await ctx.close();
}

// ------------------------------------------------------------------------------------------------ 電腦版
function py(code, env) {
  const r = spawnSync(PYTHON, ["-c", code], { cwd: ROOT, env, encoding: "utf8" });
  if (r.status !== 0) throw new Error("python: " + r.stderr);
  return r.stdout.trim();
}

async function pcFlow(browser) {
  console.log("電腦版：真的開 python -m daybook");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "daybook-test-e2e-"));
  const env = Object.assign({}, process.env, { DAYBOOK_HOME: path.join(tmp, "home"), YEEPHUB_STATUS_DIR: path.join(tmp, "status"), DAYBOOK_TALLOMI_LNK: "", DAYBOOK_MAGIC: path.join(tmp, "magic"),
                                               YEEP_MSG_DIR: path.join(tmp, "inbox"), PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" });
  const proc = spawn(PYTHON, ["-m", "daybook", "--no-window", "--seconds", "240"], { cwd: ROOT, env });
  let exited = null;
  proc.on("exit", (code) => { exited = code; });
  const problems = [];
  try {
    const url = await new Promise((resolve, reject) => {
      let buf = "";
      const timer = setTimeout(() => reject(new Error("python -m daybook 沒有印出網址")), 20000);
      proc.stdout.on("data", (d) => { buf += d; const m = buf.match(/http:\/\/127\.0\.0\.1:\d+\/\?k=\S+/); if (m) { clearTimeout(timer); resolve(m[0]); } });
      proc.stderr.on("data", (d) => { buf += d; });
      proc.on("exit", () => reject(new Error("python -m daybook 一開就結束了：" + buf)));
    });
    const base = url.split("?")[0];
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: "zh-TW", timezoneId: "Asia/Taipei" });
    const page = await ctx.newPage();
    watch(page, "電腦版", base, problems);
    await page.clock.install({ time: NOW });
    await page.goto(url);
    await ready(page);
    ok("電腦版：通行碼不留在網址上", !(await page.evaluate(() => location.href)).includes("k="), await page.evaluate(() => location.href));
    await addTodo(page, "量 RT #A012");
    await addNote(page, "Tc 大約 7.2 K", "實驗");
    await toggle(page, "量 RT #A012");

    const dataDir = path.join(tmp, "home", "data");
    const own = fs.readdirSync(dataDir).filter((n) => /^daybook-.+\.jsonl$/.test(n));
    eq("電腦版：資料夾裡只有這台自己的一個檔", own.length, 1);
    const text = fs.readFileSync(path.join(dataDir, own[0]), "utf8");
    ok("電腦版：寫的東西在資料夾的檔裡", text.includes("量 RT #A012") && text.includes("Tc 大約 7.2 K"));
    eq("電腦版：電腦版不留離線快取", await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length)), 0);

    const status = JSON.parse(fs.readFileSync(path.join(tmp, "status", "daybook.json"), "utf8"));
    ok("電腦版：Yeep Hub 卡片有數字", status.items.length >= 1 && !!status.running, status);
    ok("電腦版：卡片上沒有待辦的內容", !JSON.stringify(status).includes("A012"));

    await page.reload();
    await ready(page);
    eq("電腦版：重新整理後還在", await texts(page, ".row.todo .text"), ["量 RT #A012"]);
    // 做到哪一步、正在倒數的：關掉再開（換了埠）也接得上，因為存在 settings.json（v0.45.1 以前「做到哪一步」存不進去）
    const sop = await page.evaluate(() => { const S = DaybookStore, C = DaybookCore, it = C.makePage({ title: "旋塗", text: "1. 丙酮泡 5 分鐘\n2. 吹乾" }, S.ctx()); return S.save([it]).then(() => it.id); });
    await goto(page, base, "#/book/" + sop);
    await page.click(".step-no >> nth=1");
    await page.click(".timer-chip");
    const kept = () => { try { return JSON.parse(fs.readFileSync(path.join(tmp, "home", "settings.json"), "utf8")).ui || {}; } catch (e) { return {}; } };
    for (let i = 0; i < 60 && !(kept().run0 && kept().count0); i++) await new Promise((r) => setTimeout(r, 50));
    ok("電腦版：做到哪一步、倒數都存在這台電腦", (kept().run0 || "").startsWith(sop + "|") && /\|300\|/.test(kept().count0 || ""), kept());
    await page.reload();
    await ready(page);
    await page.waitForSelector("button.timer");
    eq("電腦版：再打開還記得做到哪一步", await page.locator('.step-no[aria-checked="true"]').count(), 1);
    await page.click("button.timer");
    await page.click('.dialog .btn:has-text("停掉")');
    await page.evaluate((id) => { const S = DaybookStore; return S.save([DaybookCore.remove(S.map[id], S.ctx())]).then(() => 0); }, sop);
    await goto(page, base, "#/day");
    // 打到一半的字：視窗關掉再開還在；清掉就不留
    const soon = async (yes) => { for (let i = 0; i < 100 && !yes(kept().draft || ""); i++) await page.clock.runFor(200).then(() => new Promise((r) => setTimeout(r, 30))); };
    await page.fill('[data-keep="day-note"]', "電腦上寫到一半");
    await soon((d) => d.includes("電腦上寫到一半"));
    await page.reload();
    await ready(page);
    eq("電腦版：打到一半的字，再打開還在", await page.inputValue('[data-keep="day-note"]'), "電腦上寫到一半");
    await page.fill('[data-keep="day-note"]', "");
    await soon((d) => d === "");
    eq("電腦版：清掉以後不留", kept().draft, "");

    const other = await browser.newContext();
    const stranger = await other.newPage();
    const res = await stranger.goto(base);
    eq("電腦版：沒有通行碼的頁面打不開", res.status(), 403);
    eq("電腦版：沒有通行碼讀不到資料", (await stranger.request.get(base + "api/items")).status(), 403);
    await other.close();

    // 別台電腦（同步資料夾帶過來的檔）
    const theirs = { id: "otherpc00001", t: "todo", u: NOW.getTime() - 5000, c: NOW.getTime() - 5000, by: "lab-pc", text: "量測電腦記的", date: TODAY, done: false };
    fs.writeFileSync(path.join(dataDir, "daybook-lab-pc.jsonl"), JSON.stringify({ daybook: 1, device: "lab-pc" }) + "\n" + JSON.stringify(theirs) + "\n");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await until(page, () => [...document.querySelectorAll(".row.todo .text")].some((e) => e.textContent === "量測電腦記的"));
    ok("電腦版：別台電腦的檔會合進來", true);
    eq("電腦版：沒有去改別台的檔", fs.readFileSync(path.join(dataDir, "daybook-lab-pc.jsonl"), "utf8").trim().split("\n").length, 2);

    // Yeep Hub 帶著日期打開
    py("from daybook.yeep_core import yeepmsg; print(yeepmsg.send('daybook', 'open', 'yeephub', {'date': '2036-03-20'}))", env);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await until(page, () => location.hash === "#/day/2036-03-20");
    eq("電腦版：Yeep Hub 帶著日期打開就到那一天", await page.textContent(".date-num"), "3/20");

    // 照片存在資料夾的 photos/，背景不在同步資料夾裡，外觀由程式記住（換了埠也在）
    await goto(page, base, "#/day");
    await page.waitForSelector(".composer");
    const pic = await PNG(page, 800, 500);
    await page.evaluate((b) => {                                 // Ctrl V 貼上截圖
      const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const d = new DataTransfer(); d.items.add(new File([u], "shot.png", { type: "image/png" }));
      document.querySelector('[data-keep="day-note"]').dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true }));
    }, pic.buffer.toString("base64"));
    await until(page, () => document.querySelectorAll(".composer .held").length === 1);
    await page.click('button:has-text("記下來")');
    await shown(page, ".row.note .thumb img");
    eq("電腦版：貼上的截圖存在 photos/", fs.readdirSync(path.join(dataDir, "photos")).map((n) => n.replace(/^[a-z0-9]+/, "")).sort(), ["-s.jpg", ".jpg"]);
    await goto(page, base, "#/settings");
    await page.setInputFiles('input[data-pick="all"]', [pic]);
    await page.waitForSelector("#album > .album .cell");
    await shown(page, "#bg img");
    const artDir = path.join(tmp, "home", "art"), artFiles = () => fs.readdirSync(artDir).map((n) => n.replace(/^[a-z0-9]{16}/, "*")).sort();
    eq("電腦版：背景存在程式自己的資料夾，不在資料夾裡", [artFiles(), fs.existsSync(path.join(dataDir, "art"))], [["*-s.jpg", "*.jpg", "list.json"], false]);
    await page.reload();
    await ready(page);
    await shown(page, "#bg img");
    ok("電腦版：下次打開背景還在", true);
    await page.click("#album > .album .cell");
    await page.click('.dialog .btn:text-is("刪除")');
    await page.click('.dialog .btn.danger:text-is("刪除")');
    await until(page, () => !document.querySelector("#album .cell"));
    eq("電腦版：刪除就真的刪掉檔案", artFiles(), ["list.json"]);
    await page.click('.look-opt[data-v="cute"]');
    await until(page, () => document.documentElement.dataset.look === "cute");
    await page.waitForTimeout(200);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await ready(page);
    eq("電腦版：外觀由程式記住，不靠瀏覽器", await page.getAttribute("html", "data-look"), "cute");
    eq("電腦版：「已更新」不會每次都跳", await page.isVisible("#toast"), false);
    await goto(page, base, "#/settings");
    await page.click('.look-opt[data-v="book"]');

    // 做成簡報（真的下載 .pptx）、列印
    await goto(page, base, "#/journal");
    await page.click('button:has-text("做成簡報、PDF")');
    await page.waitForSelector(".dialog");
    await page.waitForTimeout(260);
    eq("電腦版：匯出的視窗沒有超出畫面", await overflow(page), []);
    eq("電腦版：列出要放的日誌", await page.locator(".order-row").count(), 2);
    await page.click(".order-row:nth-child(2) .order-main");
    ok("電腦版：可以不放某一筆", (await page.textContent(".dialog")).includes("會放 1 筆"));
    ok("電腦版：不放的那一筆還看得到，可以選回來", (await page.locator(".order-row:nth-child(2)").boundingBox()).width > 300);
    await shot(page, "電腦版-簡報勾選");
    await page.click(".order-row:nth-child(2) .order-main");
    const before = await texts(page, ".order-main .t");
    await page.click('.order-row:nth-child(2) button[aria-label="往前移"]');
    eq("電腦版：可以換順序", await texts(page, ".order-main .t"), before.slice().reverse());
    await shot(page, "pc-export");
    const grip = await page.locator(".order-row:nth-child(1) .grip").boundingBox(), low = await page.locator(".order-row:nth-child(2)").boundingBox();
    await page.mouse.move(grip.x + 15, grip.y + 20);
    await page.mouse.down();
    await page.mouse.move(grip.x + 15, low.y + low.height - 4, { steps: 6 });
    await page.mouse.up();
    eq("電腦版：用拖的換順序", await texts(page, ".order-main .t"), before);
    await page.click('.order-row:nth-child(2) button[aria-label="往前移"]');
    await page.click('.dialog button:text-is("取消")');
    await page.reload();
    await ready(page);
    await goto(page, base, "#/journal");
    await page.click('button:has-text("做成簡報、PDF")');
    await page.waitForSelector(".order-row");
    eq("電腦版：重新打開還記得順序", await texts(page, ".order-main .t"), before.slice().reverse());
    await page.click('button:has-text("恢復成全部")');
    eq("電腦版：可以恢復", [await texts(page, ".order-main .t"), await page.isVisible('button:has-text("恢復成全部")')], [before, false]);
    const [ppt] = await Promise.all([page.waitForEvent("download"), page.click('button:has-text("存成 PowerPoint")')]);
    ok("電腦版：簡報的檔名有日期", ppt.suggestedFilename() === "daybook-2036-03-06-2036-03-12.pptx", ppt.suggestedFilename());
    const saved = await ppt.path();
    eq("電腦版：下載的是 PowerPoint", fs.readFileSync(saved).subarray(0, 2).toString(), "PK");
    if (SHOTS) fs.copyFileSync(saved, path.join(SHOTS, "export.pptx"));
    // 自己的範本：剛做好的那一份就是一份真的 .pptx
    await page.click('button:has-text("做成簡報、PDF")');
    await page.setInputFiles('.look-row input[type="file"]', { name: "壞掉.pptx", mimeType: "application/octet-stream", buffer: Buffer.from("不是") });
    await until(page, () => /打不開/.test(document.getElementById("toast").textContent));
    await page.setInputFiles('.look-row input[type="file"]', { name: "實驗室 (2036).pptx", mimeType: "application/octet-stream", buffer: fs.readFileSync(saved) });
    await until(page, () => /實驗室 \(2036\)\.pptx/.test(document.querySelector(".look-row").textContent));
    eq("電腦版：選了範本，視窗沒有超出畫面", await overflow(page), []);
    await shot(page, "電腦版-簡報範本");
    const [styled] = await Promise.all([page.waitForEvent("download"), page.click('button:has-text("存成 PowerPoint")')]);
    ok("電腦版：用範本做的是另一份檔", Buffer.compare(fs.readFileSync(await styled.path()), fs.readFileSync(saved)) !== 0 && fs.readFileSync(await styled.path()).includes("ppt/media/daybook-"));
    await page.click('button:has-text("做成簡報、PDF")');
    await page.click('.look-row button:text-is("不用了")');
    await until(page, () => /用自己的/.test(document.querySelector(".look-row").textContent));
    await page.click('.dialog button:text-is("取消")');
    await page.evaluate(() => { window.print = () => { window.__printed = document.getElementById("print").textContent + "|" + document.querySelectorAll("#print img").length; }; });
    await page.click('button:has-text("做成簡報、PDF")');
    await page.click('button:has-text("列印、存成 PDF")');
    await until(page, () => window.__printed);
    ok("電腦版：列印的內容有日誌和照片", /Tc 大約 7.2 K/.test(await page.evaluate(() => window.__printed)) && (await page.evaluate(() => window.__printed)).endsWith("|1"), await page.evaluate(() => window.__printed));
    if (SHOTS) { await page.pdf({ path: path.join(SHOTS, "export.pdf"), format: "A4" }); }
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    eq("電腦版：列印完收乾淨", await page.locator("#print").count(), 0);

    // 點標籤 → 請 Magic Tool 打開那個樣品
    py("from daybook.yeep_core import yeepmsg; print(yeepmsg.announce('magictool', '0.98.0'))", env);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await until(page, () => (DaybookStore.info.apps || []).length === 1);
    fs.mkdirSync(path.join(tmp, "magic"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "magic", "journal_cache.json"), JSON.stringify([
      { id: "e1", time: "2036-03-05 14:00", user: "me", samples: ["A012"], kind: "rie", raw: "RIE_18s OE_3nm", state: "ok" },
      { id: "e2", time: "2036-03-12 09:00", user: "me", samples: ["a012"], kind: "contact", n: 1, raw: "Cr 5 / Au 50", state: "ok" },
      { id: "e3", time: "", user: "me", samples: ["A012"], kind: "import", raw: "轉移 | Marker", state: "ok" }]));
    await goto(page, base, "#/tag/A012");
    await until(page, () => document.querySelectorAll(".row.magic").length === 3);
    eq("電腦版：樣品頁看得到 Magic Tool 的步驟", await texts(page, ".row.magic .text"), ["Magic Tool舊資料　轉移 | Marker", "Magic ToolContact 1　Cr 5 / Au 50", "Magic ToolRIE　RIE_18s OE_3nm"]);
    eq("電腦版：樣品頁沒有超出畫面", await overflow(page), []);
    await shot(page, "電腦版-樣品頁");
    await page.evaluate(() => DaybookStore.save([DaybookCore.makeNote({ text: "#A012 降溫", date: "2036-03-12" }, DaybookStore.ctx())]).then(() => 0));
    await page.click('button:has-text("做成簡報、PDF")');
    await until(page, () => { const e = document.querySelector(".check-line"); return e && !e.hidden && e.textContent.includes("3 步") && e.querySelector("input").checked; });
    eq("電腦版：製程步驟的選項沒有超出畫面", await overflow(page), []);
    await shot(page, "電腦版-製程步驟");
    const [steps] = await Promise.all([page.waitForEvent("download"), page.click('button:has-text("存成 PowerPoint")')]);
    const deck = spawnSync(PYTHON, ["-c", "import sys, zipfile; print('RIE_18s' in zipfile.ZipFile(sys.argv[1]).read('ppt/slides/slide1.xml').decode('utf-8'))", await steps.path()], { encoding: "utf8" });
    eq("電腦版：簡報第一頁是製程步驟", deck.stdout.trim(), "True");
    await page.click('button:has-text("在 Magic Tool 打開")');
    await until(page, () => /已傳給 Magic Tool/.test(document.getElementById("toast").textContent));
    eq("電腦版：Magic Tool 收到樣品編號", py("from daybook.yeep_core import yeepmsg; print([m['context'] for m in yeepmsg.take('magictool')])", env), "[{'sample': 'A012'}]");

    // 沒有人用的照片：列出來，自己決定刪不刪
    const stale = path.join(dataDir, "photos", "looseone01.jpg");
    fs.copyFileSync(path.join(dataDir, "photos", fs.readdirSync(path.join(dataDir, "photos")).find((n) => !n.includes("-s"))), stale);
    fs.copyFileSync(stale, stale.replace(".jpg", "-s.jpg"));
    for (const f of [stale, stale.replace(".jpg", "-s.jpg")]) fs.utimesSync(f, new Date(Date.now() - 3 * 86400000), new Date(Date.now() - 3 * 86400000));
    await goto(page, base, "#/settings");
    await page.click('#photo-space [role="button"]');
    await shown(page, "#photo-space .thumb img");
    eq("電腦版：照片空間沒有超出畫面", await overflow(page), []);
    await page.click('button:has-text("刪掉這 1 張")');
    await page.click('.dialog button:has-text("刪掉")');
    await until(page, () => /刪掉了 1 張/.test(document.getElementById("toast").textContent));
    ok("電腦版：只刪沒有人用的", !fs.existsSync(stale) && fs.readdirSync(path.join(dataDir, "photos")).length === 2);

    // 附檔：拖進來、記事自動存、打開（假的）、沒人用的才刪得掉
    await goto(page, base, "#/day");
    await page.click('.composer .icon-btn[aria-label^="附檔案"]');
    ok("電腦版：迴紋針給兩種放法", await page.isVisible('.composer button:has-text("複製一份進來")') && await page.isVisible('.composer button:has-text("只記位置")'));
    await page.evaluate(() => { const d = new DataTransfer(); d.items.add(new File(["%PDF-1.4 自己編的"], "拖進來的.pdf", { type: "application/pdf" })); document.querySelector(".composer textarea").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: d })); });
    await page.waitForSelector('.composer .file:has-text("拖進來的.pdf")');
    eq("電腦版：附檔的列沒有超出畫面", await overflow(page), []);
    await shot(page, "電腦版-附檔");
    await addNote(page, "有附檔的一筆");
    await page.waitForSelector('.row.note .file:has-text("拖進來的.pdf")');
    const box = path.join(dataDir, "files"), names = () => fs.readdirSync(box).flatMap((i) => fs.readdirSync(path.join(box, i)));
    eq("電腦版：檔案在資料夾裡，名字沒變", names(), ["拖進來的.pdf"]);
    await goto(page, base, "#/book/new");
    await page.fill(".page-title", "放手冊的一頁");
    await page.setInputFiles('.sheet-head input[data-files]', [{ name: "手冊.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF 手冊") }, { name: "同一份.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 自己編的") }]);
    await until(page, () => { const p = DaybookStore.items().find((i) => i.title === "放手冊的一頁"); return p && p.files && p.files.length === 2; });
    eq("電腦版：同一個檔只存一份", names().sort(), ["手冊.pdf", "拖進來的.pdf"].sort());
    await page.click('.editor button[aria-label="拿掉檔案：手冊.pdf"]');
    await until(page, () => DaybookStore.items().find((i) => i.title === "放手冊的一頁").files.length === 1);
    ok("電腦版：從記事拿掉，檔案還在（不自動刪）", names().length === 2);
    await page.evaluate(() => { const S = DaybookStore, C = DaybookCore, f = S.items().find((i) => i.files).files[0]; return S.save([C.makeNote({ text: "名字很長的", date: S.today(), files: [{ id: "longlong0001", n: "very_long_file_name_without_any_space_".repeat(3) + ".pdf", s: 5000000 }] }, S.ctx())]).then(() => 0); });
    await goto(page, base, "#/book");
    await page.click('[data-tab="file"]');
    await page.waitForSelector(".file-row");
    eq("電腦版：檔案分頁一個檔一列", await page.locator(".file-row").count(), 2);
    await page.setViewportSize({ width: 390, height: 844 });
    eq("電腦版：檔案分頁窄的時候也沒有超出畫面", await overflow(page), []);
    await page.setViewportSize({ width: 1280, height: 860 });
    await shot(page, "電腦版-檔案分頁");
    await page.fill('[data-keep="book-q"]', "拖進來");
    await until(page, () => document.querySelectorAll(".file-row").length === 1);
    await page.click(".file-row .side-btn");
    await until(page, () => /^#\/book\/./.test(location.hash) && document.querySelector(".read .file"));
    ok("電腦版：按原文到附它的那一頁，有附檔的頁先看", true);
    for (const i of fs.readdirSync(box)) fs.utimesSync(path.join(box, i), new Date(Date.now() - 3 * 86400000), new Date(Date.now() - 3 * 86400000));
    // 備份檔連附檔一起：不勾沒有、勾了有；檔不見了匯入放得回來，還在的不動
    eq("電腦版：打字的地方都關掉雲端拼字、寫作建議", await page.evaluate(async () => { const bad = []; for (const h of ["#/day", "#/todos", "#/journal", "#/book/new", "#/book"]) { location.hash = h; await new Promise((r) => setTimeout(r, 250)); document.querySelectorAll("textarea, input").forEach((t) => { if (t.spellcheck || ("writingSuggestions" in t && String(t.writingSuggestions) !== "false")) bad.push(h + " " + (t.getAttribute("aria-label") || t.className)); }); } return bad; }), []);
    await goto(page, base, "#/day");
    await page.route("**/api/open-link", (r) => r.fulfill({ json: { ok: true } }));      // 測試不要真的去開瀏覽器
    const asked = page.waitForRequest((r) => /\/api\/open-link$/.test(r.url()));
    await page.evaluate(() => { const a = document.createElement("a"); a.href = "https://example.com/x"; a.target = "_blank"; document.body.appendChild(a); a.click(); a.remove(); });
    eq("電腦版：外面的網址交給平常用的瀏覽器", JSON.parse((await asked).postData()).url, "https://example.com/x");
    const lockSays = async (r, lock) => { const got = await r.fetch(), d = await got.json(); if (d.info) d.info.lock = lock; await r.fulfill({ json: d }); };
    let lockNow = "broken";
    await page.route(/\/api\/(items|changes)/, (r) => lockSays(r, lockNow));
    await goto(page, base, "#/settings");
    await page.reload();
    await until(page, () => /防火牆現在沒有擋住/.test(document.body.innerText));
    ok("電腦版：防火牆沒有擋住時一打開就會說", true);
    await page.click('#who-sees [role="button"]');
    ok("電腦版：說沒有擋住要怎麼辦", /再雙擊一次/.test(await page.textContent("#lock-say")));
    lockNow = "on";
    await page.reload();
    await until(page, () => document.querySelector("#who-sees"));
    await page.click('#who-sees [role="button"]');
    ok("電腦版：鎖著時說連不出去", /防火牆擋著/.test(await page.textContent("#lock-say")));
    await page.unroute(/\/api\/(items|changes)/);
    ok("電腦版：說得出誰看得到資料", await page.isVisible("#who-sees .who"));
    eq("電腦版：誰看得到那一段沒有超出畫面", await overflow(page), []);
    await page.evaluate(() => document.getElementById("who-sees").scrollIntoView());
    await shot(page, "電腦版-誰看得到");
    const pack = async (all) => {
      await page.click('button:has-text("匯出備份檔")');
      await page.waitForSelector(".dialog .check-line");
      if (all) await page.click(".dialog .check-line");
      const [dl] = await Promise.all([page.waitForEvent("download"), page.click('.dialog button:text-is("匯出")')]);
      return fs.readFileSync(await dl.path(), "utf8");
    };
    ok("電腦版：不勾就沒有附檔", !("files" in JSON.parse(await pack(false))));
    await page.click('button:has-text("匯出備份檔")');
    await page.click(".dialog .check-line");
    ok("電腦版：放不進去的說得出是哪個", (await page.textContent(".left-out")).includes("very_long_file_name"));
    eq("電腦版：匯出的小視窗沒有超出畫面", await overflow(page), []);
    await shot(page, "電腦版-備份附檔");
    await page.click('.dialog button:has-text("取消")');
    const full = await pack(true);
    eq("電腦版：勾了，附檔在備份檔裡", Object.values(JSON.parse(full).files).map((b) => Buffer.from(b, "base64").toString("utf8")), ["%PDF-1.4 自己編的"]);
    const mine = fs.readdirSync(box).find((i) => fs.existsSync(path.join(box, i, "拖進來的.pdf")));
    fs.renameSync(path.join(box, mine), path.join(tmp, "moved"));
    await page.setInputFiles('input[aria-label="選備份檔"]', { name: "b.json", mimeType: "application/json", buffer: Buffer.from(full, "utf8") });
    await until(page, () => /匯入完成：附檔 1 個/.test(document.getElementById("toast").textContent));
    eq("電腦版：匯入把附檔放回來", fs.readFileSync(path.join(box, mine, fs.readdirSync(path.join(box, mine))[0]), "utf8"), "%PDF-1.4 自己編的");
    fs.rmSync(path.join(box, mine), { recursive: true }); fs.renameSync(path.join(tmp, "moved"), path.join(box, mine));
    await goto(page, base, "#/settings");
    await page.click('#file-space [role="button"]');
    await page.waitForSelector('#file-space .file:has-text("手冊.pdf")');
    eq("電腦版：檔案空間沒有超出畫面", await overflow(page), []);
    await page.evaluate(() => document.getElementById("file-space").scrollIntoView());
    await shot(page, "電腦版-檔案空間");
    await page.click('#file-space button:has-text("刪掉這 1 個")');
    await page.click('.dialog button:has-text("刪掉")');
    await until(page, () => /刪掉了 1 個/.test(document.getElementById("toast").textContent));
    eq("電腦版：只刪沒有人用的檔案", names(), ["拖進來的.pdf"]);

    // 設定頁：資料夾
    await goto(page, base, "#/settings");
    await page.waitForSelector(".set");
    ok("電腦版：設定頁寫出資料放在哪", (await page.textContent("#main")).includes(dataDir));
    eq("電腦版：設定頁沒有超出畫面", await overflow(page), []);
    const site = JSON.parse(fs.readFileSync(path.join(ROOT, "yeep.json"), "utf8")).actions.find((a) => a.label === "手機版").url;
    ok("電腦版：設定頁有手機版的網址", (await page.textContent("#main")).includes(site));
    const drawn = await page.evaluate((u) => document.querySelector("svg.qr path").getAttribute("d") === DaybookQR.path(DaybookQR.matrix(u)).d, site);
    ok("電腦版：QR code 是那個網址", drawn);
    await shot(page, "pc-settings");
    // ---- v0.37.0：上鎖的空間在電腦版：資料夾、設定檔、給 Yeep Hub 的檔裡都只有密文（內容是編的）
    {
      const VP = "made-up granite lantern 907", VS = "Qm7-made-up-door-2291", VN = "made-up cleanroom door";
      await goto(page, base, "#/vault");
      await page.waitForSelector("[data-vault-set]");
      await page.fill('[data-vault-in="p1"]', VP);
      await page.fill('[data-vault-in="p2"]', VP);
      await page.click("[data-vault-set]");
      await page.waitForSelector("[data-vault-code]", { timeout: 60000 });
      const vcode = await page.locator("[data-vault-code]").textContent();
      await page.locator("[data-vault-wrote]").check();
      await page.click("[data-vault-go]");
      await page.click("[data-vault-add]");
      await page.fill('[data-vault-in="n"]', VN);
      await page.fill('[data-vault-in="p"]', VS);
      await page.click("[data-vault-save]");
      await page.waitForSelector("[data-vault-item]");
      const everyFile = () => { const out = []; (function walk(d) { for (const n of fs.readdirSync(d)) { const f = path.join(d, n), st = fs.statSync(f); if (st.isDirectory()) walk(f); else if (st.size < 50e6) out.push(fs.readFileSync(f, "latin1") + "\n" + fs.readFileSync(f, "utf8")); } })(tmp); return out.join("\n"); };
      for (let i = 0; i < 100 && !/dbv1:vlk/.test(everyFile()); i++) await page.waitForTimeout(100);
      const disk = everyFile();
      ok("電腦版：上鎖的那一筆寫進資料夾了，而且整個資料夾（資料、設定、給 Yeep Hub 的檔）都找不到名稱、密碼、解鎖密碼、救援碼", /dbv1:vlk[0-9a-z]{16}:/.test(disk) && /dbk1:/.test(disk) && [VN, VS, VP, vcode, vcode.replace(/-/g, "")].every((t) => !disk.includes(t)), String(disk.length));
      await page.click("[data-vault-del]");                          // 剛存的那一筆是展開著的
      await page.click(".dialog .btn.danger");
      await until(page, () => DaybookCore.vaultParts(DaybookStore.map).items.length === 0);
      await goto(page, base, "#/book");
      await page.waitForSelector("[data-vault-open]");
      ok("電腦版：離開以後鎖回去，記事本的清單裡沒有上鎖的那幾頁", !(await page.evaluate(() => document.body.textContent)).includes("上鎖的內容（請更新"));
    }
    // ---- v0.35.0：電腦版也畫得出 PDF 的頁面（.mjs 和背景的 worker 都由自己的伺服器給；沒有連到別的地方）
    const drawn1 = await page.evaluate(async (b64) => {
      await new Promise((ok, no) => { const el = document.createElement("script"); el.type = "module"; el.src = "pdfdraw.mjs"; el.onload = ok; el.onerror = no; document.head.appendChild(el); });
      const bin = atob(b64), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const d = await window.DaybookPdfDraw.open(u), c = await d.draw(1, 700), px = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let dark = 0; for (let i = 0; i < px.length; i += 4 * 53) if (px[i] < 128) dark++;
      const out = [d.pages >= 2, c.width, dark > 50, u.length > 1000];          // 原本那一份內容沒有被拿走（畫的是複製的）
      await d.close();
      return out;
    }, (() => { const PD = require("./pdfmake.js"); return Buffer.from(PD.pdf(PD.paper(PD.sample(true).doc), { deflate: true })).toString("base64"); })());
    eq("電腦版：畫得出 PDF 的頁面（按了才載入的那個程式）", drawn1, [true, 700, true, true]);
    // ---- v0.34.0：一格最多四張圖；PowerPoint 只放前兩張（版面只排得下兩張），網頁檔全部放（內容是編的）
    const manyId = await page.evaluate(() => { const C = DaybookCore, S = DaybookStore, it = C.makeLit({ title: "Made-up maps with many figures", authors: "Ann Tester", year: "2036",
      fields: { gist: "編的結論", figs: "- Fig. 1：Made-up map one 〔p.2〕\n- Fig. 2：Made-up map two 〔p.3〕\n- Fig. 3：Made-up map three 〔p.4〕" } }, S.ctx()); return S.save([it]).then(() => it.id); });
    await goto(page, base, "#/lit/" + manyId);
    await page.waitForSelector("[data-fig-many-btn]");
    await page.route("**/api/put", async (r) => { await new Promise((ok) => setTimeout(ok, 700)); await r.continue(); });          // 故意寫得慢（v0.37.0 修的）：圖要等那一筆寫進電腦才拿得到
    await page.setInputFiles("[data-fig-many]", ["iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGM4oaFxQkODAUIBACEuBGGeECA5AAAAAElFTkSuQmCC", "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGPQWGCjscCGAUIBABwuBBHvXJsrAAAAAElFTkSuQmCC", "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGPQsDmhYXOCAUIBAB5eBLGu08xuAAAAAElFTkSuQmCC"].map((b, i) => ({ name: "map" + (i + 1) + ".png", mimeType: "image/png", buffer: Buffer.from(b, "base64") })));
    await until(page, () => document.querySelectorAll(".fig-img:not([hidden])").length === 3);
    await page.unroute("**/api/put");
    await until(page, () => document.getElementById("toast").hidden);
    await page.click('[data-read-mode="read"]');
    await page.waitForSelector("[data-read-deck]");
    await page.click("[data-read-deck]");
    await page.waitForSelector("[data-deck-save]");
    const picsOf = (i) => page.evaluate((i) => [].map.call(document.querySelectorAll('[data-deck-pics="' + i + '"] [data-deck-pic]'), (b) => b.textContent + ":" + b.getAttribute("aria-pressed")).join(","), i);
    eq("電腦版：三張截圖：一開始第 2 格放前兩張", [await picsOf(1), await page.locator('[data-deck-page="1"] .lab .say').textContent()], ["Fig. 1:true,Fig. 2:true,Fig. 3:false", "2 張截圖"]);
    await page.click('[data-deck-pics="1"] [data-deck-pic]:nth-of-type(3)');
    await until(page, () => /3 張截圖/.test(document.querySelector('[data-deck-page="1"] .lab .say').textContent));
    ok("電腦版：第三張也放得進去（以前最多兩張），旁邊說 PowerPoint 只放前 2 張", (await picsOf(1)) === "Fig. 1:true,Fig. 2:true,Fig. 3:true" && /PowerPoint 只放前 2 張/.test(await page.locator('[data-deck-pics="1"] .say').textContent()), await page.locator('[data-deck-pics="1"] .say').textContent());
    eq("電腦版：選了三張圖的時候沒有超出畫面", await overflow(page), []);
    const [manyPpt] = await Promise.all([page.waitForEvent("download"), page.click("[data-deck-save]")]);
    const manyIn = spawnSync(PYTHON, ["-c", "import sys, zipfile; x = zipfile.ZipFile(sys.argv[1]).read('ppt/slides/slide2.xml').decode('utf-8'); print(x.count('<p:pic>'))", await manyPpt.path()], { encoding: "utf8" });
    eq("電腦版：PowerPoint 那一頁放前兩張", manyIn.stdout.trim(), "2");
    await until(page, () => !document.querySelector(".dialog"));
    await until(page, () => document.getElementById("toast").hidden);
    await page.click("[data-read-deck]");
    await page.waitForSelector("[data-deck-html]");
    eq("電腦版：再打開，三張都還選著", await picsOf(1), "Fig. 1:true,Fig. 2:true,Fig. 3:true");
    const [manyWeb] = await Promise.all([page.waitForEvent("download"), page.click("[data-deck-html]")]);
    eq("電腦版：網頁檔三張都放", (fs.readFileSync(await manyWeb.path(), "utf8").match(/<img /g) || []).length, 3);
    await until(page, () => !document.querySelector(".dialog"));
    await until(page, () => document.getElementById("toast").hidden);
    // ---- v0.30.0：一篇文獻做成三頁簡報（只有電腦版做得了；內容是編的）
    const deckId = await page.evaluate(() => { const C = DaybookCore, S = DaybookStore, it = C.makeLit({ title: "Made-up junctions for the deck", authors: "Ann Tester, Bo Sample", year: "2036", journal: "Made-up J. Phys. 12, 345",
      fields: { gist: "編的結論", nums: "- 420 nA at 30 mK 〔p.2〕", figs: "- Fig. 1：Made-up maps 〔p.2〕", mine: "和我的實驗的關係" } }, S.ctx()); return S.save([it]).then(() => it.id); });
    await goto(page, base, "#/lit/" + deckId);
    await page.waitForSelector("[data-fig-many-btn]");
    await page.setInputFiles("[data-fig-many]", [{ name: "one.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") }]);
    await until(page, () => document.querySelectorAll(".fig-img:not([hidden])").length === 1);
    await until(page, () => document.getElementById("toast").hidden);
    await page.click('[data-read-mode="read"]');
    await page.waitForSelector("[data-read-deck]");
    await page.click("[data-read-deck]");
    await page.waitForSelector("[data-deck-save]");
    eq("電腦版：三頁整理先給人看、可以改：三格的標題", await page.locator("[data-deck-title]").evaluateAll((els) => els.map((e) => e.value)), ["Made-up junctions for the deck", "圖在說什麼、發現了什麼、重要的數字", "和我的實驗有什麼關係"]);
    eq("電腦版：第二格放的是筆記裡的字，有一張截圖", [await deckText(page, 1), await page.locator('[data-deck-page="1"] .lab .say').textContent(), await page.locator("[data-deck-reset]").isHidden()], ["・Fig. 1：Made-up maps (p.2)\n\n【發現了什麼、重要的數字】\n・420 nA at 30 mK (p.2)", "1 張截圖", true]);
    await page.waitForTimeout(260);
    eq("電腦版：三頁整理的視窗沒有超出畫面", await overflow(page), []);
    await shot(page, "pc-文獻-三頁整理");
    await page.click("[data-deck-mode]");
    await page.locator('[data-deck-text="2"]').fill("・和我的實驗的關係\n自己加的一行\n# 井字開頭的一行");
    await page.locator('[data-deck-title="2"]').fill("我改過的標題");
    // v0.33.0：每一格選圖——一開始在第 2 格，改放到第 1 格
    eq("電腦版：每一格下面可以選圖，一開始放在第 2 格", await page.evaluate(() => [0, 1, 2].map((i) => [].map.call(document.querySelectorAll('[data-deck-pics="' + i + '"] [data-deck-pic]'), (b) => b.textContent + ":" + b.getAttribute("aria-pressed")).join(","))), ["Fig. 1:false", "Fig. 1:true", "Fig. 1:false"]);
    await page.click('[data-deck-pics="1"] [data-deck-pic]');
    await page.click('[data-deck-pics="0"] [data-deck-pic]');
    await until(page, () => document.querySelector('[data-deck-pics="0"] [data-deck-pic]').getAttribute("aria-pressed") === "true" && document.querySelector('[data-deck-pics="1"] [data-deck-pic]').getAttribute("aria-pressed") === "false");
    eq("電腦版：改放到第 1 格：上面的張數跟著變", await page.evaluate(() => [0, 1, 2].map((i) => document.querySelector('[data-deck-page="' + i + '"] .lab .say').textContent)), ["1 張截圖", "", ""]);
    await until(page, () => !document.querySelector("[data-deck-reset]").hidden && /你改過了/.test(document.querySelector("[data-deck-say]").textContent));
    const [litDeck] = await Promise.all([page.waitForEvent("download"), page.click("[data-deck-save]")]);
    const dz = fs.readFileSync(await litDeck.path());
    ok("電腦版：存出來是三頁的 PowerPoint，截圖放進去了", litDeck.suggestedFilename() === "Made-up_junctions_for_the_deck.pptx" && dz.subarray(0, 2).toString() === "PK" && dz.includes("ppt/slides/slide3.xml") && !dz.includes("ppt/slides/slide4.xml") && dz.includes("ppt/media/"), litDeck.suggestedFilename());
    const inDeck = spawnSync(PYTHON, ["-c", "import sys, zipfile; x = zipfile.ZipFile(sys.argv[1]).read('ppt/slides/slide3.xml').decode('utf-8'); print('我改過的標題' in x and '自己加的一行' in x and '# 井字開頭的一行' in x)", await litDeck.path()], { encoding: "utf8" });
    eq("電腦版：PowerPoint 裡是改過的字", inDeck.stdout.trim(), "True");
    if (SHOTS) fs.copyFileSync(await litDeck.path(), path.join(SHOTS, "paper-deck.pptx"));
    await until(page, () => !document.querySelector(".dialog"));
    const keptDeck = () => page.evaluate((id) => { const C = DaybookCore, it = DaybookStore.items().find((i) => i.id === id), d = C.litRead(it); const deck = C.litDeckRead(d); return { deck: deck && deck.map((pg) => ({ title: pg.title, lines: pg.lines, pics: (pg.pics || []).length })), mine: d.fields.mine, nums: d.fields.nums }; }, deckId);
    eq("電腦版：改過的三格記在那一篇裡，筆記原本的字沒有動", await keptDeck(), { deck: [{ title: "Made-up junctions for the deck", lines: ["・編的結論"], pics: 1 }, { title: "圖在說什麼、發現了什麼、重要的數字", lines: ["・Fig. 1：Made-up maps (p.2)", "", "【發現了什麼、重要的數字】", "・420 nA at 30 mK (p.2)"], pics: 0 }, { title: "我改過的標題", lines: ["・和我的實驗的關係", "自己加的一行", "# 井字開頭的一行"], pics: 0 }], mine: "和我的實驗的關係", nums: "- 420 nA at 30 mK 〔p.2〕" });
    // 再打開：改過的還在；存成網頁檔、手機比例的 PDF
    await until(page, () => document.getElementById("toast").hidden);
    await page.click("[data-read-deck]");
    await page.waitForSelector("[data-deck-html]");
    eq("電腦版：再打開，改過的還在", [await page.locator('[data-deck-title="2"]').inputValue(), await deckText(page, 2), await page.locator('[data-deck-pics="0"] [data-deck-pic]').getAttribute("aria-pressed")], ["我改過的標題", "・和我的實驗的關係\n自己加的一行\n# 井字開頭的一行", "true"]);
    const [deckWeb] = await Promise.all([page.waitForEvent("download"), page.click("[data-deck-html]")]);
    const web = fs.readFileSync(await deckWeb.path(), "utf8");
    ok("電腦版：存成網頁檔：三格、改過的字、截圖都在，列印是手機比例，沒有程式和外面的網址", deckWeb.suggestedFilename() === "Made-up_junctions_for_the_deck-pages.html" && (web.match(/<section class="slide">/g) || []).length === 3 && web.includes("<h2>我改過的標題</h2>") && (web.match(/>Made-up junctions for the deck</g) || []).length === 2 && web.includes("自己加的一行") && web.includes('<span class="pg">p.2</span>') && (web.match(/<img /g) || []).length === 1 && web.indexOf("<img ") < web.indexOf("2／3") && /@page\{size:80mm 142mm/.test(web) && !/<script|https?:/i.test(web), deckWeb.suggestedFilename());
    if (SHOTS) fs.copyFileSync(await deckWeb.path(), path.join(SHOTS, "paper-deck.html"));
    await until(page, () => !document.querySelector(".dialog"));
    await until(page, () => document.getElementById("toast").hidden);
    await page.evaluate(() => { window.print = () => { const b = document.getElementById("print"); window.__deck = [b.className, b.querySelectorAll("section").length, b.querySelectorAll("img").length, b.querySelector("section:last-of-type h2").textContent, b.querySelectorAll(".pg").length]; b.remove(); }; });
    await page.click("[data-read-deck]");
    await page.click("[data-deck-pdf]");
    await until(page, () => !!window.__deck);
    eq("電腦版：存成手機看的 PDF：列印的是手機比例的頁面，一格一頁，圖和頁碼都在", await page.evaluate(() => window.__deck), ["print phone", 3, 1, "我改過的標題", 2]);
    // 照筆記重排、記下來 → 回到照筆記排的（不再記）
    await until(page, () => document.getElementById("toast").hidden);
    await page.click("[data-read-deck]");
    await page.click("[data-deck-reset]");
    await until(page, () => document.querySelector("[data-deck-reset]").hidden);
    await page.click("[data-deck-keep]");
    await until(page, () => !document.querySelector(".dialog"));
    eq("電腦版：照筆記重排再記下來：回到筆記的字，那一段拿掉了", (await keptDeck()).deck, null);
    await until(page, () => document.getElementById("toast").hidden);

    await goto(page, base, "#/day");
    await page.waitForSelector(".date-num");
    await shot(page, "pc-day");

    // 關掉視窗（頁面離開時會說再見）→ 程式自己結束
    const bye = [];                                                // 沒過的時候要看得出是「再見」沒送到，還是程式沒聽
    ctx.on("request", (r) => { if (/\/api\/(bye|alive)$/.test(r.url())) bye.push("送出 " + r.url().slice(-5)); });
    ctx.on("requestfinished", (r) => { if (/\/api\/(bye|alive)$/.test(r.url())) bye.push("送到 " + r.url().slice(-5)); });
    ctx.on("requestfailed", (r) => { if (/\/api\/(bye|alive)$/.test(r.url())) bye.push("沒送到 " + r.url().slice(-5)); });
    await page.goto("about:blank");
    await ctx.close();
    const t0 = Date.now();
    while (exited === null && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 100));
    ok("電腦版：關掉視窗，程式就結束", exited === 0, { exited, bye });
    ok("電腦版：結束後不留「正在執行」的記號", !fs.existsSync(path.join(tmp, "home", "run.json")));
    eq("電腦版：沒有錯誤訊息、沒有連到別的地方", problems, []);
  } finally {
    if (exited === null) proc.kill();
    await new Promise((r) => setTimeout(r, 200));
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** 手機 ↔ 電腦同步：一個瀏覽器當電腦的視窗、一個當手機，中間是真的 python -m daybook（Tailscale 是假的）。 */
async function syncFlow(kind, browser) {
  const label = kind + " 手機同步";
  console.log(label + "：真的開 python -m daybook");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "daybook-test-sync-"));
  const port = await new Promise((r) => { const s = http.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
  const fake = path.join(tmp, "tailscale");
  fs.writeFileSync(fake, "#!" + (spawnSync(PYTHON, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim()) + `
import json, os, sys
a = sys.argv[1:]; f = __file__ + ".on"
if a[:1] == ["status"]: print(json.dumps({"BackendState": "Running", "Self": {"DNSName": "my-pc.tail1234.ts.net."}}))
elif a[:2] == ["serve", "status"]: print(json.dumps({"Web": {"my-pc.tail1234.ts.net:8444": {"Handlers": {"/": {"Proxy": open(f).read()}}}}} if os.path.exists(f) else {}))
elif a[-1] == "off": os.remove(f)
else: open(f, "w").write(a[-1])
`, { mode: 0o755 });
  const env = Object.assign({}, process.env, { TZ: NOON, DAYBOOK_HOME: path.join(tmp, "home"), YEEPHUB_STATUS_DIR: path.join(tmp, "status"), YEEP_MSG_DIR: path.join(tmp, "inbox"), DAYBOOK_TALLOMI_LNK: "", DAYBOOK_MAGIC: "",
                                               PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8", DAYBOOK_TAILSCALE: fake, DAYBOOK_PHONE_PORT: String(port), DAYBOOK_RUN_VALUE: "off" });
  const run = () => new Promise((resolve, reject) => {
    const proc = spawn(PYTHON, ["-m", "daybook", "--no-window", "--seconds", "240"], { cwd: ROOT, env });
    let buf = "";
    proc.stdout.on("data", (d) => { buf += d; const m = buf.match(/http:\/\/127\.0\.0\.1:\d+\/\?k=\S+/); if (m) resolve({ proc, url: m[0] }); });
    proc.stderr.on("data", (d) => { buf += d; });
    proc.on("exit", () => reject(new Error("python -m daybook 一開就結束了：" + buf)));
  });
  const problems = [], phoneBase = "http://127.0.0.1:" + port + "/";
  let pc = await run(), ctx = null, mob = null;
  const has = (page, t) => until(page, (x) => [...document.querySelectorAll(".row.todo .text, .row.note .text")].some((e) => e.textContent.includes(x)), t);
  const focus = (page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const sync = (page) => page.evaluate(() => DaybookSync.now());
  try {
    ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-TW", timezoneId: NOON });
    const a = await ctx.newPage();
    watch(a, label + " 電腦", pc.url.split("?")[0], problems);
    await a.goto(pc.url);
    await ready(a);
    await addTodo(a, "電腦本來就有的");
    await goto(a, "", "#/settings");
    await a.click('button:has-text("打開手機同步")');
    await a.waitForSelector('button:has-text("產生配對碼")');
    ok(label + "：電腦給手機用的網址和 QR code", (await a.textContent("#pc-sync")).includes("https://my-pc.tail1234.ts.net:8444/") && await a.locator("#pc-sync svg.qr").count() === 1);
    await a.click('button:has-text("產生配對碼")');
    await a.waitForSelector(".big-code");
    const code = await a.textContent(".big-code");
    eq(label + "：電腦的設定頁沒有超出畫面", await overflow(a), []);
    await a.evaluate(() => document.getElementById("pc-sync").scrollIntoView());
    await shot(a, kind + "-同步-電腦設定");

    // 手機：先離線記一筆，再配對
    mob = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: "zh-TW", timezoneId: NOON });
    const b = await mob.newPage();
    watch(b, label + " 手機", phoneBase, problems);
    await b.goto(phoneBase);
    await ready(b);
    await addTodo(b, "手機本來就有的");
    await goto(b, "", "#/settings");
    await b.waitForSelector('input[aria-label="配對碼"]');
    await shot(b, kind + "-同步-手機配對");
    await b.fill('input[aria-label="配對碼"]', "0000");
    await b.click('#sync-box button:has-text("配對")');
    await until(b, () => /配對碼不對/.test(document.getElementById("sync-box").textContent));
    ok(label + "：打錯配對碼會說", true);
    problems.splice(0, problems.length, ...problems.filter((p) => !/40[03]/.test(p)));      // 瀏覽器自己印的「400」不算錯
    await b.waitForTimeout(1100);
    await b.fill('input[aria-label="配對碼"]', code);
    await b.fill('input[aria-label="這支手機的名字"]', "測試手機");
    await b.click('#sync-box button:has-text("配對")');
    await b.waitForSelector("#sync-say");
    await until(b, () => /上次同步：剛剛/.test(document.getElementById("sync-say").textContent));
    eq(label + "：手機的設定頁沒有超出畫面", await overflow(b), []);
    await shot(b, kind + "-同步-手機好了");
    await until(a, () => /測試手機/.test(document.getElementById("pc-sync").textContent));
    ok(label + "：電腦的清單自己出現這支手機", true);
    await goto(b, "", "#/day");
    await has(b, "電腦本來就有的");
    await goto(a, "", "#/day");
    await focus(a);
    await has(a, "手機本來就有的");
    ok(label + "：配對完兩邊都有對方的", true);

    // 手機改了 → 自己送過去（不用按）；電腦改了 → 手機打開就有
    await toggle(b, "電腦本來就有的");
    await b.setInputFiles('.composer input[accept="image/*"]', [await PNG(b, 1200, 800)]);
    await until(b, () => document.querySelectorAll(".composer .held").length === 1);
    await addNote(b, "手機拍的 flake");
    await until(b, () => !DaybookSync.busy && Object.keys(DaybookStore.map).length === 3 && DaybookSync.last > 0);
    await new Promise((r) => setTimeout(r, 2500));
    await until(b, () => !DaybookSync.busy);
    await focus(a);
    await has(a, "手機拍的 flake");
    await shown(a, ".row.note .thumb img");
    ok(label + "：手機打勾、照片都到電腦", await isDone(a, "電腦本來就有的"));
    await a.setInputFiles('.composer input[accept="image/*"]', [await PNG(a, 900, 900)]);
    await until(a, () => document.querySelectorAll(".composer .held").length === 1);
    await addNote(a, "電腦貼的圖");
    await until(a, () => document.querySelectorAll(".row.note .thumb").length === 2);
    await sync(b);
    await has(b, "電腦貼的圖");
    await until(b, () => { const l = [...document.querySelectorAll(".row.note .thumb img")]; return l.length === 2 && l.every((i) => i.complete && i.naturalWidth); });
    ok(label + "：電腦的照片到手機", true);

    // 正在打字、正在選字時同步進來：字不會不見
    await b.fill('[data-keep="day-note"]', "打到一半的");
    await addTodo(a, "這時候電腦又加一項");
    await b.focus('[data-keep="day-note"]');
    await b.evaluate(() => { window.__box = document.activeElement; document.activeElement.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })); });
    await sync(b);
    eq(label + "：正在選字時不重畫", await b.evaluate(() => document.contains(window.__box)), true);
    await b.evaluate(() => document.activeElement.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })));
    await has(b, "這時候電腦又加一項");
    eq(label + "：打到一半的字還在", await b.inputValue('[data-keep="day-note"]'), "打到一半的");
    await b.fill('[data-keep="day-note"]', "");

    // 記事本：打開著沒動，別台改了 → 換成新的；離開時不會用舊的蓋回去
    await goto(a, "", "#/book/new");
    await a.waitForSelector(".page-title");
    await a.fill(".page-title", "注意事項");
    await a.fill(".page-text", "第一版");
    await until(a, () => /已儲存/.test(document.querySelector(".saved").textContent));
    await sync(b);
    await goto(b, "", "#/book");
    await b.click(".row.page");
    await b.waitForSelector(".page-text");
    await a.fill(".page-text", "第二版");
    await a.waitForTimeout(900);
    await sync(b);
    await until(b, () => document.querySelector(".page-text").value === "第二版");
    await goto(b, "", "#/day");
    await b.waitForTimeout(1800);
    await sync(b);
    eq(label + "：沒有用舊的字蓋掉", await b.evaluate(() => DaybookStore.items().find((i) => i.t === "page").text), "第二版");

    // 兩邊都改過同一頁：沒留下的那一版變成副本
    await b.evaluate(() => { const S = DaybookStore, C = DaybookCore, p = S.items().find((i) => i.t === "page"); window.__soon = DaybookSync.soon; DaybookSync.soon = () => {}; return S.save([C.edit(p, { text: "手機上改的" }, S.ctx())]).then(() => 0); });
    await a.fill(".page-text", "電腦上改的");
    await a.waitForTimeout(900);
    await sync(b);
    await until(b, () => DaybookStore.items().filter((i) => i.t === "page").length === 2);
    eq(label + "：兩邊改的字都在", await b.evaluate(() => { DaybookSync.soon = window.__soon; return DaybookStore.items().filter((i) => i.t === "page").map((p) => p.text.slice(0, 5)).sort(); }), ["手機上改的", "電腦上改的"].sort());

    // 電腦關掉：手機照用；電腦再開 → 補上（電腦重開過，要整個重新對一次）
    await goto(a, "", "#/day");
    pc.proc.kill();
    await new Promise((r) => setTimeout(r, 600));
    await b.evaluate(() => navigator.serviceWorker.ready.then(() => 0));
    if (kind === "chromium") { await b.reload(); await ready(b); }
    await addTodo(b, "電腦關著時手機記的");
    await sync(b);
    await goto(b, "", "#/settings");
    ok(label + "：連不到電腦會說原因，資料照存", /連不到電腦/.test(await b.textContent("#sync-say")), await b.textContent("#sync-say"));
    await ctx.close();
    pc = await run();
    await sync(b);
    ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-TW", timezoneId: NOON });
    const c = await ctx.newPage();
    watch(c, label + " 電腦", pc.url.split("?")[0], problems);
    await c.goto(pc.url);
    await ready(c);
    await has(c, "電腦關著時手機記的");
    ok(label + "：電腦再打開就補上，不用重新配對", true);
    eq(label + "：兩邊的東西一模一樣", await b.evaluate(() => JSON.stringify(Object.keys(DaybookStore.map).sort().map((k) => DaybookStore.map[k]))),
       await c.evaluate(() => JSON.stringify(Object.keys(DaybookStore.map).sort().map((k) => DaybookStore.map[k]))));
    eq(label + "：都一樣了就不會一直重送", await b.evaluate(() => { let n = 0; const f = window.fetch; window.fetch = (...x) => { n++; return f(...x); }; return DaybookSync.now().then(() => { window.fetch = f; return n; }); }), 1);

    // 附檔：手機放的送到電腦、電腦放的手機要看才下載、十天沒打開只從手機拿掉
    const PDF = Buffer.from("%PDF-1.4 e2e 自己編的檔 " + "x".repeat(3000)), CSV = Buffer.from("dose,time\n120,30\n");
    const onDisk = () => { const d = path.join(tmp, "home", "data", "files"); return fs.existsSync(d) ? fs.readdirSync(d).flatMap((i) => fs.readdirSync(path.join(d, i))).sort() : []; };
    const DAYS = (n) => Date.now() + n * 86400000;
    await goto(b, "", "#/day");
    await b.setInputFiles('.composer input[data-files]', [{ name: "手機放的.pdf", mimeType: "application/pdf", buffer: PDF }]);
    await b.waitForSelector(".composer .file");
    ok(label + "：還沒按記下來，檔案還沒存", await b.evaluate(() => DaybookFiles.space().files) === 0);
    await b.click('button:has-text("記下來")');
    await b.waitForSelector('.row.note .file:has-text("手機放的.pdf")');
    eq(label + "：還沒送到電腦的一定留著", await b.evaluate((t) => DaybookFiles.stale(0, t).then((o) => [o.files.length, DaybookFiles.space().unsent]), DAYS(99)), [0, 1]);
    await sync(b);
    await until(b, () => !DaybookSync.busy && DaybookFiles.space().unsent === 0);
    eq(label + "：手機放的檔案到電腦了", onDisk(), ["手機放的.pdf"]);
    await c.setInputFiles('.composer input[data-files]', [{ name: "電腦放的.csv", mimeType: "text/csv", buffer: CSV }]);
    await addNote(c, "看附檔");
    await sync(b);
    await b.waitForSelector('.row.note .file:has-text("電腦放的.csv")');
    await until(b, () => /在電腦上/.test([...document.querySelectorAll(".row.note .file")].map((e) => e.textContent).join()));
    ok(label + "：電腦放的，手機只看得到檔名", await b.evaluate(() => DaybookFiles.space().files) === 1 && (await b.textContent('.row.note .file:has-text("電腦放的.csv")')).includes("在電腦上"));
    eq(label + "：有附檔的手機畫面沒有超出", await overflow(b), []);
    await shot(b, kind + "-附檔-手機");
    await b.click('.row.note .file:has-text("電腦放的.csv")');
    await b.click('.dialog button:has-text("下載來看")');
    await b.waitForSelector('.file-view pre');
    ok(label + "：點開才下載，看得到內容", (await b.textContent(".file-view pre")).includes("120,30"));
    eq(label + "：檔案小視窗沒有超出畫面", await overflow(b), []);
    await shot(b, kind + "-附檔-手機打開");
    await b.click('.dialog button:has-text("留在手機")');
    await b.waitForSelector('.dialog button:has-text("不用一直留著")');
    await b.click('.dialog button:has-text("關閉")');
    const kept = () => b.evaluate(() => Object.values(DaybookFiles.held).filter((r) => r.kind === "file").map((r) => r.name).sort());
    const fulls = () => b.evaluate(() => DaybookStore.picKeys().then((ids) => Promise.all(ids.map((i) => DaybookStore.picFull(i)))).then((l) => l.filter(Boolean).length));
    eq(label + "：九天還在", [await b.evaluate((t) => DaybookFiles.clean(10, t), DAYS(9)), (await kept()).length, await fulls()], [0, 2, 2]);
    const canHash = await b.evaluate(() => !!(crypto && crypto.subtle));      // 雲端的 WebKit 在 http 可能沒有：比不了雜湊就一張照片都不拿（真的手機是 https，一定有）
    // 電腦上少一張原圖：那一張手機不能拿掉
    const shotsDir = path.join(tmp, "home", "data", "photos"), one = fs.readdirSync(shotsDir).find((n) => !n.includes("-s")), saved = fs.readFileSync(path.join(shotsDir, one));
    fs.writeFileSync(path.join(shotsDir, one), Buffer.concat([saved, Buffer.from("x")]));
    ok(label + "：十一天沒打開的拿掉", await b.evaluate((t) => DaybookFiles.clean(10, t), DAYS(11)) > 0);
    eq(label + "：選了留在手機的還在；電腦的照片不是同一張就不拿", [await kept(), await fulls()], [["電腦放的.csv"], canHash ? 1 : 2]);
    fs.writeFileSync(path.join(shotsDir, one), saved);
    await b.evaluate((t) => DaybookFiles.clean(10, t), DAYS(11));
    eq(label + "：電腦的原圖對得上就拿掉", await fulls(), canHash ? 0 : 2);
    eq(label + "：電腦上的一個都沒少", [onDisk(), fs.readdirSync(shotsDir).length], [["手機放的.pdf", "電腦放的.csv"], 4]);
    await b.reload(); await ready(b);
    await until(b, () => { const l = [...document.querySelectorAll(".row.note .thumb img")]; return l.length === 2 && l.every((i) => i.complete && i.naturalWidth); });
    ok(label + "：拿掉原圖以後，縮圖還在", true);
    await b.click(".row.note .thumb >> nth=0");
    await until(b, () => { const i = document.querySelector(".viewer .photo"); return i && i.naturalWidth > 600 && !i.classList.contains("small"); });
    eq(label + "：點開就從電腦拿回原圖", await fulls(), canHash ? 1 : 2);
    await b.click('.dialog button:has-text("關閉")');
    // 電腦上改過 → 手機打開拿新的；電腦關著 → 說清楚，手機有的照樣看得到
    const disk = path.join(tmp, "home", "data", "files"), csv = fs.readdirSync(disk).map((i) => path.join(disk, i, "電腦放的.csv")).find((f) => fs.existsSync(f));
    fs.writeFileSync(csv, "dose,time\n999,30\n新的一列\n");
    await sync(b);
    await b.click('.row.note .file:has-text("電腦放的.csv")');
    await until(b, () => { const e = document.querySelector(".file-view pre"); return e && e.textContent.includes("999,30"); });
    ok(label + "：電腦上改過的，手機打開是新的", true);
    await b.click('.dialog button:has-text("關閉")');
    await b.evaluate(() => { window.__f = window.fetch; window.fetch = () => Promise.reject(new TypeError("away")); });
    await b.click('.row.note .file:has-text("電腦放的.csv")');
    await b.waitForSelector(".file-view pre");
    ok(label + "：電腦沒開，手機有的照樣打得開", (await b.textContent(".file-view pre")).includes("999,30"));
    await b.click('.dialog button:has-text("關閉")');
    await b.click('.row.note .file:has-text("手機放的.pdf")');
    await b.click('.dialog button:has-text("下載來看")');
    await until(b, () => /連不到電腦/.test(document.querySelector(".dialog .say").textContent));
    await b.click('.dialog button:has-text("關閉")');
    eq(label + "：電腦沒開時什麼都不拿掉", await b.evaluate((t) => DaybookFiles.clean(0, t).then(() => 1, () => 0).then(() => DaybookFiles.space().files), DAYS(99)), 1);
    await b.evaluate(() => { window.fetch = window.__f; });
    // 出門前一次存進手機：檔案和拿掉的照片原圖
    await b.evaluate((t) => { const F = DaybookFiles; return Promise.all(Object.values(F.held).filter((r) => r.pin).map((r) => F.pin(r.id, false))).then(() => F.clean(0, t)); }, DAYS(99));
    const PG = await b.evaluate(() => { const S = DaybookStore, C = DaybookCore, fs = S.items().filter((i) => i.files), p = C.makePage({ title: "進無塵室要看的", text: "#A012 帶著", files: fs.reduce((l, i) => l.concat(i.files), []), pics: S.items().filter((i) => i.pics).reduce((l, i) => l.concat(i.pics), []) }, S.ctx()); return S.save([p]).then(() => p.id); });
    await sync(b);
    await goto(b, "", "#/book/" + PG);
    await b.waitForSelector(".take-all button");
    ok(label + "：說清楚要下載幾個", (await b.textContent(".take-all button")).includes("（2 個檔案 3 KB" + (canHash ? "、2 張照片）" : "）")), await b.textContent(".take-all button"));
    eq(label + "：一次存進手機的鈕沒有超出畫面", await overflow(b), []);
    await shot(b, kind + "-附檔-一次存");
    await b.click(".take-all button");
    await until(b, () => !document.querySelector(".take-all") && /都在手機裡了/.test(document.getElementById("toast").textContent));
    eq(label + "：檔案、照片原圖都在手機了", [(await kept()).length, await fulls()], [2, 2]);
    await goto(b, "", "#/tag/A012");
    await b.waitForSelector(".file-row");
    eq(label + "：樣品頁列出附檔", (await texts(b, ".file-row .title-line")).sort(), ["手機放的.pdf", "電腦放的.csv"].sort());
    eq(label + "：樣品頁的附檔沒有超出畫面", await overflow(b), []);
    await shot(b, kind + "-附檔-樣品頁");
    await b.evaluate((id) => { const S = DaybookStore, C = DaybookCore; return S.save([C.remove(S.map[id], S.ctx())]).then(() => 0); }, PG);
    await sync(b);
    await goto(b, "", "#/settings");
    await b.waitForSelector("#phone-space");
    eq(label + "：手機設定的空間說明沒有超出畫面", await overflow(b), []);
    await b.evaluate(() => document.getElementById("phone-space").scrollIntoView());
    await shot(b, kind + "-附檔-手機設定");
    await sync(b);

    // 背景和頭像的照片：原圖在電腦，手機只拿今天要用的（v0.52.0）
    const artDir = path.join(tmp, "home", "art"), pcFiles = () => fs.existsSync(artDir) ? fs.readdirSync(artDir).filter((n) => /^[a-z0-9]+\.jpg$/.test(n)).map((n) => n.slice(0, -4)).sort() : [];
    const draw = (page, n, from, as) => page.evaluate(([n, from, as]) => { const A = DaybookAlbum; let p = Promise.resolve(); for (let i = 0; i < n; i++) p = p.then(() => new Promise((r) => { const c = document.createElement("canvas"), g = c.getContext("2d"); c.width = 700; c.height = 900; g.fillStyle = "hsl(" + (from + i) * 29 + " 60% 60%)"; g.fillRect(0, 0, 700, 900); g.fillStyle = "#223"; g.fillRect(200, 200 + i * 9, 300, 200); c.toBlob(r, "image/jpeg"); })).then((b) => A.add(b, as)); return p; }, [n, from, as]);
    const mine = () => b.evaluate(() => new Promise((done) => { const r = indexedDB.open("daybook-art", 1); r.onupgradeneeded = () => r.result.createObjectStore("pics", { keyPath: "id" }); r.onsuccess = () => { const q = r.result.transaction(["pics"]).objectStore("pics").getAll(); q.onsuccess = () => { r.result.close(); done({ full: q.result.filter((x) => x.full).map((x) => x.id).sort(), all: q.result.map((x) => x.id).sort() }); }; }; }));
    const want = (page) => page.evaluate(() => { const w = DaybookAlbum.want(DaybookAlbum.book, DaybookStore.today()); return { full: w.full.slice().sort(), all: [...new Set(w.full.concat(w.small))].sort() }; });
    const jump = (page, n) => page.evaluate((n) => { const t = DaybookCore.addDays(DaybookCore.ymd(new Date()), n); DaybookStore.today = () => t; }, n);
    await draw(c, 11, 0, "bg"); await draw(c, 3, 40, "av");
    eq(label + "：電腦放了 14 張", pcFiles().length, 14);
    await sync(b);
    const need = await want(c);
    eq(label + "：手機只有今天要用的：背景拿大的、頭像只拿縮圖", await mine(), need);
    ok(label + "：不是整個圖片庫都下載", need.full.length === 8 && need.all.length < 14, need);
    eq(label + "：電腦和手機同一頁是同一張", await b.evaluate(() => DaybookAlbum.PAGES.map((p) => DaybookAlbum.bg(DaybookAlbum.book, p, DaybookStore.today()))), await c.evaluate(() => DaybookAlbum.PAGES.map((p) => DaybookAlbum.bg(DaybookAlbum.book, p, DaybookStore.today()))));
    await goto(b, "", "#/day");
    await until(b, () => { const i = document.querySelector("#bg img"), a = document.querySelector(".head-main > .av img"); return i && i.naturalWidth && a && a.naturalWidth; });
    ok(label + "：手機上直接看得到，不用再設定", true);
    // 打開圖片庫：縮圖向電腦拿，不留在手機
    await goto(b, "", "#/settings");
    await b.evaluate(() => document.getElementById("album").scrollIntoView());
    await b.click('[data-keep="album-all"]');
    await until(b, () => { const l = [...document.querySelectorAll("#album > .album .cell img")], no = l.find((i) => !i.naturalWidth); if (no) no.scrollIntoView({ block: "center" }); return l.length === 14 && !no; });      // 圖片庫捲到哪裡才載到哪裡：還沒載的那張捲進來（以前直接捲到最後，慢的時候最上面那排還沒看到就捲過去了）
    eq(label + "：看過圖片庫，手機上還是只有今天的", await mine(), need);
    ok(label + "：說清楚照片在哪裡", /原圖在電腦.*只下載今天要用的/.test(await b.textContent("#album")));
    eq(label + "：圖片庫沒有超出畫面", await overflow(b), []);
    // 手機上放的送一份到電腦；開著的電腦視窗自己看到
    await draw(b, 1, 90, "bg");
    const added = await b.evaluate(() => DaybookAlbum.photos(DaybookAlbum.book).slice(-1)[0].id);
    await sync(b);
    ok(label + "：手機放的，電腦也有了", pcFiles().includes(added), [added, pcFiles().length]);
    await c.evaluate(() => DaybookStore.pc.alive());
    await until(c, (id) => !!DaybookAlbum.book[id], added);
    ok(label + "：開著的電腦視窗自己看到新的", true);
    // 明天：換成明天要用的，用不到的從手機拿掉；電腦一張都不會少
    await jump(b, 1);
    await sync(b);
    const next = await want(b);
    eq(label + "：隔天只留隔天要用的", await mine(), next);
    ok(label + "：真的換過一批", JSON.stringify(next.full) !== JSON.stringify(need.full));
    eq(label + "：電腦上的一張都沒少", pcFiles().length, 15);
    // 沒網路的那天：昨天的先留著，每一頁照樣有背景
    await b.evaluate(() => { window.__f = window.fetch; window.fetch = () => Promise.reject(new TypeError("away")); });
    await jump(b, 2);
    await sync(b);
    eq(label + "：沒網路時一張都不拿掉", await mine(), next);
    ok(label + "：沒網路時每一頁都從手機有的裡面挑", await b.evaluate((have) => DaybookAlbum.PAGES.every((p) => have.includes(DaybookAlbum.bg(DaybookAlbum.book, p, DaybookStore.today(), (id) => DaybookAlbum.here[id] === 2))), next.full));
    await b.evaluate(() => { window.fetch = window.__f; });
    // 電腦上的檔不見了（例如換電腦）：手機那份不能拿掉，而且會再送一次
    const lost = next.full[0];
    fs.rmSync(path.join(artDir, lost + ".jpg"));
    await jump(b, 3);
    await b.evaluate((id) => { const A = DaybookAlbum; return A.edit(id, "p", { bg: 0, av: 0 }); }, lost);
    await sync(b);
    ok(label + "：電腦沒有的那張，送回去以前不會從手機拿掉", (await mine()).full.includes(lost) || pcFiles().includes(lost));
    await sync(b);
    ok(label + "：電腦又有了", pcFiles().includes(lost));
    // 刪除：兩邊都刪
    await b.evaluate((id) => DaybookAlbum.remove(id), added);
    await sync(b);
    ok(label + "：手機刪的，電腦也刪掉", !pcFiles().includes(added));
    const onPhone = (await mine()).full[0];
    await c.evaluate(() => DaybookStore.pc.alive()); await until(c, (id) => !!DaybookAlbum.book[id], onPhone);
    await c.evaluate((id) => DaybookAlbum.remove(id), onPhone);
    await sync(b);
    ok(label + "：電腦刪的，手機也刪掉", !(await mine()).all.includes(onPhone) && !pcFiles().includes(onPhone));
    ok(label + "：照片不在會同步的資料夾、不在日誌的資料裡", !JSON.stringify(await b.evaluate(() => DaybookStore.items())).includes(lost) && !fs.existsSync(path.join(tmp, "home", "data", "art")));
    // 會動的頭像（v0.53.0）：使用者只同意共用照片，所以各留各的，清單和檔案都不過去
    const film = (page) => page.evaluate(() => new Promise((r) => { const c = document.createElement("canvas"); c.width = 1728; c.height = 216; c.getContext("2d").fillRect(0, 0, 1728, 216); c.toBlob(r, "image/jpeg", .5); }).then((f) => DaybookAlbum.put({ full: f, thumb: f, f: [8, 100], m: { d: 0, b: 9, t: "#000000", h: 0, s: 0 } }, "av")));
    const fb = await film(b), fc = await film(c), asked = [];
    b.on("request", (r) => { if (/\/sync\/art/.test(r.url())) asked.push(r.url() + (r.postData() || "")); });
    await b.evaluate((id) => DaybookAlbum.edit(id, "p", { pos: [1, 2, 100] }), lost);      // 有別的事要對，才真的會問一次
    await sync(b);
    ok(label + "：這一次真的有和電腦對過", asked.length > 0);
    ok(label + "：手機送出去的東西裡沒有會動的頭像", !asked.some((x) => x.includes(fb) || x.includes(fc)), asked);
    ok(label + "：手機的會動頭像沒有到電腦、電腦的也沒有到手機", !pcFiles().includes(fb) && pcFiles().includes(fc) && !(await mine()).all.includes(fc) && !(await b.evaluate((id) => !!DaybookAlbum.book[id], fc)));
    ok(label + "：手機上的那個還在", (await mine()).full.includes(fb));
    await jump(b, 9);
    await sync(b);
    ok(label + "：換一天也不會被當成用不到的拿掉", (await mine()).full.includes(fb));
    await b.evaluate((id) => DaybookAlbum.remove(id), fb); await c.evaluate((id) => DaybookAlbum.remove(id), fc);
    await sync(b);
    await b.reload();                                          // 重新整理就回到真的今天（以前先把 today 拿掉再重新整理，中間那一下頁面剛好要用就出錯）
    await ready(b);

    // 電腦上移除這支手機
    await goto(c, "", "#/settings");
    await c.click('button[aria-label="移除 測試手機"]');
    await c.click('.dialog button:has-text("移除")');
    await until(c, () => !/測試手機/.test(document.getElementById("pc-sync").textContent));
    await sync(b);
    await b.waitForSelector('input[aria-label="配對碼"]');
    ok(label + "：移除以後手機會說要重新配對，內容還在", /不在電腦的清單上/.test(await b.textContent("#sync-box")) && await b.evaluate(() => DaybookStore.items().length) > 4);
    await c.click('button:has-text("關掉手機同步")');
    await c.click('.dialog button:has-text("關掉")');
    await c.waitForSelector('button:has-text("打開手機同步")');
    ok(label + "：關掉以後 Tailscale 的設定也拿掉", !fs.existsSync(fake + ".on"));
    const real = problems.filter((p) => !/Failed to load resource|ERR_CONNECTION|Could not connect|due to access control|network connection was lost/.test(p));   // 電腦關著時瀏覽器自己印的
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", real, []);
  } finally {
    if (ctx) await ctx.close().catch(() => {});
    if (mob) await mob.close().catch(() => {});
    pc.proc.removeAllListeners("exit");
    pc.proc.kill();
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** 和使用者自己的 Tallomi 互相顯示行程（daybook/tallomi.py）：另一邊用編的小檔代替。真的今天（給過去的只有今天前後）。 */
async function talFlow(kind, browser) {
  const label = kind + " 行程";
  console.log(label + "：和 Tallomi 互相顯示");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "daybook-test-tal-")), box = path.join(tmp, "share"), theirs = path.join(box, "tallomi-events.json"), oursAt = path.join(box, "daybook-events.json");
  const port = await new Promise((r) => { const s = http.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
  const env = Object.assign({}, process.env, { TZ: NOON, DAYBOOK_HOME: path.join(tmp, "home"), YEEPHUB_STATUS_DIR: path.join(tmp, "status"), YEEP_MSG_DIR: path.join(tmp, "inbox"), DAYBOOK_TALLOMI_LNK: "", DAYBOOK_MAGIC: "", DAYBOOK_TAILSCALE: "", DAYBOOK_RUN_VALUE: "off",
    YEEP_SHARE_DIR: box, DAYBOOK_PHONE_PORT: String(port), PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" });
  fs.mkdirSync(path.join(tmp, "home"), { recursive: true }); fs.mkdirSync(box);
  const token = "t".repeat(40), hash = require("crypto").createHash("sha256").update(token).digest("hex");
  fs.writeFileSync(path.join(tmp, "home", "settings.json"), JSON.stringify({ device: "pc-tal", phone: { on: true, url: "https://my-pc.tail1234.ts.net:8444/", devices: [{ id: "aaaa0001", name: "測試手機", hash, since: "2026-01-01", seen: 1 }] } }));
  const proc = spawn(PYTHON, ["-m", "daybook", "--no-window", "--seconds", "240"], { cwd: ROOT, env }), problems = [];
  let ctx = null, mob = null;
  const day = (n) => { const d = new Date(Date.now() + n * 86400000); return new Intl.DateTimeFormat("en-CA", { timeZone: NOON, year: "numeric", month: "2-digit", day: "2-digit" }).format(d); };
  const today = day(0), tell = (items) => { fs.writeFileSync(theirs + ".t", JSON.stringify({ yeepshare: 1, app: "tallomi", at: Date.now(), phone: 443, items })); fs.renameSync(theirs + ".t", theirs); };
  const mine = () => (fs.existsSync(oursAt) ? JSON.parse(fs.readFileSync(oursAt, "utf8")).items.map((x) => [x.name, x.date, x.time]) : null);
  const soon = async (fn) => { const end = Date.now() + 20000; for (;;) { const got = fn(); if (got) return got; if (Date.now() > end) return got; await new Promise((r) => setTimeout(r, 60)); } };
  const evs = (page) => texts(page, ".row.event .text");
  try {
    const url = await new Promise((resolve, reject) => {
      let buf = "";
      proc.stdout.on("data", (d) => { buf += d; const m = buf.match(/http:\/\/127\.0\.0\.1:\d+\/\?k=\S+/); if (m) resolve(m[0]); });
      proc.stderr.on("data", (d) => { buf += d; });
      proc.on("exit", () => reject(new Error("python -m daybook 一開就結束了：" + buf)));
    });
    ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "zh-TW", timezoneId: NOON });
    const a = await ctx.newPage();
    watch(a, label + " 電腦", url.split("?")[0], problems);
    await a.goto(url);
    await ready(a);
    await addTodo(a, "換液氮");
    eq(label + "：沒有連著 → 畫面上沒有行程", await a.locator(".ev-head").count(), 0);
    await a.keyboard.press("Escape");
    await a.evaluate(() => document.activeElement && document.activeElement.blur());
    await a.keyboard.press("n");
    await a.waitForSelector(".dialog .seg");
    eq(label + "：沒有連著 → 一樣可以記行程（v0.46.0），不提 Tallomi", [await texts(a, ".dialog .seg button"), /Tallomi/.test(await a.textContent(".dialog"))], [["待辦", "日誌", "行程"], false]);
    await a.keyboard.press("Escape");
    ok(label + "：沒有連著 → 沒有寫任何檔", !fs.readdirSync(box).length, fs.readdirSync(box));

    // 他在 Tallomi 打開了
    tell([{ id: "7@" + today, name: "聚餐", date: today, to: "", time: "18:30", end: "20:00" }, { id: "8@x", name: "出差", date: day(1), to: day(3), time: "", end: "" }]);
    await a.evaluate(() => window.dispatchEvent(new Event("focus")));
    await until(a, () => document.querySelectorAll(".row.event").length === 1);
    eq(label + "：Tallomi 的行程出現在今天，寫著是 Tallomi 的", [await evs(a), await texts(a, ".row.event .kind"), await texts(a, ".row.event .gut")], [["聚餐"], ["Tallomi"], ["18:30"]]);
    ok(label + "：自己的檔也放過去了（還沒有行程）", JSON.stringify(await soon(mine)) === "[]");
    ok(label + "：月曆有記號", await a.locator(".cal-day .dot.event").count() >= 1);
    await a.click(".row.event .body");
    await a.waitForSelector(".dialog");
    ok(label + "：點下去說要在 Tallomi 改，沒有刪除", /要在 Tallomi 修改或刪除/.test(await a.textContent(".dialog")) && !(await a.locator('.dialog button:has-text("刪除")').count()));
    await a.click('.dialog button:has-text("到 Tallomi 修改")');
    const asked = await soon(() => fs.existsSync(path.join(box, "to-tallomi.json")) && JSON.parse(fs.readFileSync(path.join(box, "to-tallomi.json"), "utf8")));
    eq(label + "：請 Tallomi 打開那一天", asked && asked.date, today);
    await a.keyboard.press("Escape");

    // 在 Daybook 打一個
    await a.click('button:has-text("加行程")');
    await a.waitForSelector(".dialog .seg");
    eq(label + "：沒寫時間就沒有提醒可以選", await a.isVisible(".dialog .lead-row"), false);
    await a.fill(".dialog textarea", "19:00 看電影");
    ok(label + "：和別的行程撞在一起會說", /正好在「聚餐」的時間裡/.test(await a.textContent('.strip-box[data-strip="day"]')), await a.textContent('.strip-box[data-strip="day"]'));
    await a.fill(".dialog textarea", "18:10 看電影");
    ok(label + "：靠太近也會說", /和「聚餐」只差 20 分鐘/.test(await a.textContent('.strip-box[data-strip="day"]')));
    await a.fill(".dialog textarea", "明天 10:00-11:30 看牙醫");
    ok(label + "：到幾點會過去了（v0.48.0），不再說沒有", !/那邊只有幾點開始|只看得到最近的一次/.test(await a.textContent(".dialog")));
    eq(label + "：有時間就有提醒，預設早 10 分鐘", [await a.isVisible(".dialog .lead-row"), await texts(a, '.lead-row .chip[aria-pressed="true"]')], [true, ["早 10 分鐘"]]);
    eq(label + "：日期、時間的格子跟著字變", [await a.inputValue('.dialog input[aria-label="日期"]'), await a.inputValue('.dialog input[aria-label="時間"]')], [day(1), "10:00"]);
    ok(label + "：換一天，線上就是那一天的", /^\s*.*明天 10:00–11:30，那天沒有別的事/.test(await a.textContent('.strip-box[data-strip="day"]')), await a.textContent('.strip-box[data-strip="day"]'));
    await a.click('.lead-row .chip:has-text("早 1 小時")');
    ok(label + "：說得出是誰會提醒", /Daybook 開著的時候會說|會跳 Windows 通知/.test(await a.textContent(".lead-row")));
    eq(label + "：加行程的視窗沒有超出畫面", await overflow(a), []);
    await shot(a, kind + "-行程-記一筆");
    await a.click('.dialog button:has-text("記下來")');
    eq(label + "：Daybook 打的馬上放到給 Tallomi 的檔", await soon(() => { const m = mine(); return m && m.length ? m : null; }), [["看牙醫", day(1), "10:00"]]);
    eq(label + "：提早多久只留在 Daybook，給 Tallomi 的還是那幾格", [Object.keys(JSON.parse(fs.readFileSync(oursAt, "utf8")).items[0]).sort().join(), await a.evaluate(() => DaybookStore.items().find((x) => x.t === "event").rem)], ["date,end,id,name,time,to", 60]);
    ok(label + "：給 Tallomi 的檔沒有待辦", !fs.readFileSync(oursAt, "utf8").includes("換液氮"));
    eq(label + "：到幾點也過去（v0.48.0，問過兩次）", JSON.parse(fs.readFileSync(oursAt, "utf8")).items[0].end, "11:30");
    await goto(a, "", "#/day/" + day(1));
    await until(a, () => document.querySelectorAll(".row.event").length === 2);
    eq(label + "：明天有兩個：整天的在前", await evs(a), ["出差", "看牙醫"]);
    eq(label + "：電腦沒有超出畫面", await overflow(a), []);
    await shot(a, kind + "-行程-電腦");
    ok(label + "：行程那一列看得到會提早多久提醒", (await texts(a, ".row.event .rep")).join() === "早 1 小時", await texts(a, ".row.event .rep"));
    await a.click('.row.event:not(.outer) .body');
    eq(label + "：打開來是原本選的", await texts(a, '.lead-row .chip[aria-pressed="true"]'), ["早 1 小時"]);
    await a.fill('.dialog input[aria-label="行程"]', "看牙醫（改）");
    await a.fill('.dialog input[aria-label="時間"]', "11:15");
    await a.click('.dialog button:has-text("儲存")');
    eq(label + "：改了也跟著改", await soon(() => { const m = mine(); return m && m[0] && m[0][2] === "11:15" ? m : null; }), [["看牙醫（改）", day(1), "11:15"]]);

    // 會重複的：之後的每一次都過去（v0.48.0），怎麼重複不過去；拿掉就都不見
    const weekly = await a.evaluate((d) => { const S = DaybookStore, C = DaybookCore, it = C.makeEvent({ text: "編的課", date: d, at: "13:00", end: "15:00", rep: "week" }, S.ctx()); return S.save([it]).then(() => it.id); }, day(2));
    const course = () => (mine() || []).filter((x) => x[0] === "編的課").map((x) => x[1]);
    eq(label + "：每週的行程，之後每一次都在給 Tallomi 的檔裡", [(await soon(() => course().length && course())).slice(0, 3), course().length, /"(rep|wd|ev|till|skip|rem)"/.test(fs.readFileSync(oursAt, "utf8"))], [[day(2), day(9), day(16)], 57, false]);
    await a.evaluate((id) => { const S = DaybookStore; return S.save([DaybookCore.remove(S.map[id], S.ctx())]).then(() => 0); }, weekly);
    ok(label + "：刪掉就一次都不剩", await soon(() => !course().length));

    // Tallomi 那邊新加的：視窗開著、不用動，幾秒內就出現；也可以請 Daybook 打開某一天
    tell([{ id: "9@x", name: "新加的", date: day(1), to: "", time: "09:00", end: "" }]);
    await until(a, () => [...document.querySelectorAll(".row.event .text")].some((e) => e.textContent === "新加的"));
    eq(label + "：不用動，自己換成新的", await evs(a), ["新加的", "看牙醫（改）"]);
    fs.writeFileSync(path.join(box, "to-daybook.json"), JSON.stringify({ at: Date.now(), date: day(5) }));
    await until(a, (d) => location.hash === "#/day/" + d, day(5));
    ok(label + "：Tallomi 請它打開哪一天就到那一天", true);

    // 每月固定 → 記到 Tallomi：只帶名字
    await a.evaluate((t) => { const S = DaybookStore, C = DaybookCore; return S.save([C.makeTodo({ text: "房租", date: t, rep: "month", fix: { day: +t.slice(8), mon: t.slice(0, 7), amt: 12000, grp: "pay" } }, S.ctx())]).then(() => 0); }, today);
    await goto(a, "", "#/monthly");
    await a.click('button:has-text("記到 Tallomi")');
    const named = await soon(() => { const d = JSON.parse(fs.readFileSync(path.join(box, "to-tallomi.json"), "utf8")); return d.name ? d : null; });
    eq(label + "：記到 Tallomi 只帶名字，沒有金額", [named && named.name, JSON.stringify(named).includes("12000")], ["房租", false]);
    ok(label + "：沒有打開小視窗（按鈕和整列分得開）", !(await a.locator(".dialog").count()));
    await shot(a, kind + "-行程-每月固定");

    // 手機：同步拿到的留著，離線也看得到；從手機打的也過去
    const host = "https://my-pc.tail1234.ts.net:8444/", local = "http://127.0.0.1:" + port + "/";
    mob = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: "zh-TW", timezoneId: NOON, serviceWorkers: "block" });
    let away = false;
    await mob.route(host + "**", async (route) => {
      if (away && route.request().url().includes("/sync/")) return route.abort();
      const q = route.request(), r = await fetch(local + q.url().slice(host.length), { method: q.method(), headers: { "X-Daybook-Phone": q.headers()["x-daybook-phone"] || "", "Content-Type": "application/json" }, body: q.postData() || undefined });
      return route.fulfill({ status: r.status, headers: { "content-type": r.headers.get("content-type") || "" }, body: Buffer.from(await r.arrayBuffer()) });
    });
    const b = await mob.newPage();
    watch(b, label + " 手機", host, problems);
    await b.goto(host);
    await ready(b);
    await b.evaluate((t) => DaybookStore.meta("sync", { token: t, epoch: "", rev: 0, pc: {}, pics: {}, last: 0 }).then(() => 0), token);
    await b.goto(host + "#/day/" + day(1));
    await b.reload();
    await ready(b);
    await until(b, () => document.querySelectorAll(".row.event").length === 2);
    eq(label + "：手機也有兩邊的行程", await evs(b), ["新加的", "看牙醫（改）"]);
    eq(label + "：手機沒有超出畫面", await overflow(b), []);
    await shot(b, kind + "-行程-手機");
    await b.click('.row.event.outer .body');
    await b.waitForSelector(".dialog a");
    eq(label + "：手機到 Tallomi 是一條連結（同一台電腦）", await b.getAttribute(".dialog a", "href"), "https://my-pc.tail1234.ts.net/#/calendar/" + day(1));
    await shot(b, kind + "-行程-手機點開");
    await b.click('.dialog button:has-text("關閉")');
    await goto(b, "", "#/monthly");
    eq(label + "：手機的記到 Tallomi 只帶名字", decodeURIComponent(await b.getAttribute("a.to-tal", "href")), "https://my-pc.tail1234.ts.net/#/add?note=房租");
    await goto(b, "", "#/day/" + day(1));
    away = true;
    await b.reload();
    await ready(b);
    await until(b, () => document.querySelectorAll(".row.event").length === 2);
    ok(label + "：連不到電腦也看得到上次的", true);
    await b.click('button:has-text("加行程")');
    await b.fill(".dialog textarea", "14:00 組會");
    await b.click('.dialog button:has-text("記下來")');
    await until(b, () => document.querySelectorAll(".row.event").length === 3);
    away = false;
    await b.evaluate(() => DaybookSync.now().then(() => 0));
    ok(label + "：離線打的，連上之後過去", !!(await soon(() => (mine() || []).some((x) => x[0] === "組會" && x[2] === "14:00"))), mine());
    const file = await b.evaluate(() => JSON.stringify(DaybookCore.exportData(DaybookStore.map, {})));
    ok(label + "：備份檔有自己打的、沒有 Tallomi 的", file.includes("組會") && !file.includes("新加的"));

    // 他在 Tallomi 關掉了：這裡跟著沒有，自己打的還在
    await until(a, () => DaybookStore.items().some((x) => x.text === "組會"));      // 連著的時候電腦的視窗自己會知道手機送了新的
    fs.unlinkSync(theirs);
    await goto(a, "", "#/day/" + day(1));
    await until(a, () => [...document.querySelectorAll(".row.event .text")].every((e) => e.textContent !== "新加的"));
    await b.evaluate(() => DaybookSync.now().then(() => 0));
    await until(b, () => [...document.querySelectorAll(".row.event .text")].every((e) => e.textContent !== "新加的"));
    eq(label + "：關掉以後兩邊都只剩自己打的", [await evs(a), await b.evaluate(() => DaybookStore.meta("tal").then((t) => t || null))], [["看牙醫（改）", "組會"], null]);
    await addTodo(a, "再記一項");
    ok(label + "：關掉以後給 Tallomi 的檔也刪了", !!(await soon(() => !fs.existsSync(oursAt))));
    eq(label + "：沒有錯誤訊息、沒有連到別的地方", problems.filter((p) => !/Failed to load resource|ERR_FAILED|Could not connect|due to access control|network connection was lost/.test(p)), []);
  } finally {
    if (ctx) await ctx.close().catch(() => {});
    if (mob) await mob.close().catch(() => {});
    proc.removeAllListeners("exit");
    proc.kill();
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

(async () => {
  const server = await staticServer();
  const base = "http://127.0.0.1:" + server.address().port + "/";
  try {
    for (const kind of BROWSERS) {
      const browser = await launch(kind);
      try {
        if (process.env.E2E_ONLY === "sync") { await syncFlow(kind, browser); continue; }      // 開發中只跑這一段；交付前要全部
        if (process.env.E2E_ONLY === "tal") { await talFlow(kind, browser); continue; }
        if (process.env.E2E_ONLY === "pc") { if (kind === "chromium") await pcFlow(browser); continue; }
        if (process.env.E2E_ONLY === "touch") { for (let i = 0; i < (+process.env.E2E_TIMES || 1); i++) await touchFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "photo") { await photoFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "samples") { await sampleFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "vault") { await vaultFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "dump") { await dumpFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "keys") { await keysFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "half") { await halfFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "back") { await backFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "bell") { await bellFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "album") { await albumFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "day") { await dayFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "again") { await againFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "film") { await filmFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "bar") { await barFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "list") { await listFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "cal") { await calFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "hash") { await hashFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "edge") { await edgeFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "span") { await spanFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "weekly") { await weeklyFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "plan") { await planFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "art") { await artFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "draw") { await drawFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "grow") { await growFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "gem") { await gemFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "count") { await countFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "month") { await monthlyFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "tidy") { await tidyFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "lit") { await litFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "new") { await newcomerFlow(kind, browser, base); continue; }
        if (process.env.E2E_ONLY === "sample") { await sampleFlow(kind, browser, base); await pickFlow(kind, browser, base); continue; }
        await pwaFlow(kind, browser, base, { name: "手機", w: 390, h: 844, touch: true });
        await pwaFlow(kind, browser, base, { name: "電腦", w: 1280, h: 860, touch: false });
        await phoneWidths(kind, browser, base);
        await touchFlow(kind, browser, base);
        await keysFlow(kind, browser, base);
        await photoFlow(kind, browser, base);
        await vaultFlow(kind, browser, base);
        await dumpFlow(kind, browser, base);
        await planFlow(kind, browser, base);
        await weeklyFlow(kind, browser, base);
        await hashFlow(kind, browser, base);
        await edgeFlow(kind, browser, base);
        await spanFlow(kind, browser, base);
        await halfFlow(kind, browser, base);
        await backFlow(kind, browser, base);
        await bellFlow(kind, browser, base);
        await calFlow(kind, browser, base);
        await albumFlow(kind, browser, base);
        await filmFlow(kind, browser, base);
        await againFlow(kind, browser, base);
        await dayFlow(kind, browser, base);
        await barFlow(kind, browser, base);
        await listFlow(kind, browser, base);
        await countFlow(kind, browser, base);
        await artFlow(kind, browser, base);
        await growFlow(kind, browser, base);
        await drawFlow(kind, browser, base);
        await gemFlow(kind, browser, base);
        await sampleFlow(kind, browser, base);
        await monthlyFlow(kind, browser, base);
        await tidyFlow(kind, browser, base);
        await litFlow(kind, browser, base);
        await pickFlow(kind, browser, base);
        await handsFlow(kind, browser, base);
        await newcomerFlow(kind, browser, base);
        if (kind === "chromium") await pcFlow(browser);
        await syncFlow(kind, browser);
        await talFlow(kind, browser);
      } finally {
        await browser.close();
      }
    }
  } finally {
    server.close();
  }
  console.log("\n" + (failed.length ? "✗ " + failed.length + " 項沒過（通過 " + passed + " 項）：\n  " + failed.join("\n  ") : "✓ 畫面檢查 " + passed + " 項全部通過"));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
