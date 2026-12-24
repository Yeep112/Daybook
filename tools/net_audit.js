/* 隱私檢查：真的開一次 Daybook，把「整個瀏覽器程式」和 Python 連過的每一個地方錄下來，看使用者打的字有沒有跑出去。
 *
 *   node tools/net_audit.js            （要 playwright 套件；用這台電腦的 Edge／Chrome，和平常開視窗一樣的參數）
 *
 * tests/e2e.js 看的是「頁面」發出的請求；瀏覽器自己的功能（雲端拼字、寫作建議、翻譯）不算頁面的請求，那裡看不到，所以另外錄（--log-net-log，Everything）。
 * 用編的暗號 CANARY…當待辦、日誌、檔名、檔案內容；資料夾、設定全部是暫存的，跑完就刪，不碰使用者的東西。
 * 沒過：暗號出現在往外的請求裡、瀏覽器或 Python 連到這台電腦以外的任何地方。瀏覽器自己想連但被擋下來的（daybook/window.py）只列出來。
 */
"use strict";
const fs = require("fs"), os = require("os"), path = require("path");
const { spawn, execFileSync } = require("child_process");
const { chromium } = require("playwright");
const ROOT = path.dirname(__dirname), PY = process.env.E2E_PYTHON || (process.platform === "win32" ? "python" : "python3");
const MARK = "CANARY7731";
const LOCAL = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

const HOOK = `
import sys
log = open(sys.argv[1], 'a', buffering=1, encoding='utf-8')
def hook(ev, a):
    if ev == 'socket.connect': log.write('connect %r\\n' % (a[1],))
    elif ev in ('socket.getaddrinfo', 'socket.sendto'): log.write('%s %r\\n' % (ev, a[:2] if ev.endswith('info') else a[1]))
sys.addaudithook(hook)
sys.path.insert(0, sys.argv[2]); sys.argv = ['daybook', '--no-window']
import runpy; runpy.run_module('daybook', run_name='__main__')
`;

const py = (code) => execFileSync(PY, ["-c", "import sys,json;sys.path.insert(0," + JSON.stringify(ROOT) + ");from daybook import window;" + code], { encoding: "utf8" }).trim();

/** 往外的連線裡有沒有暗號、連過哪些主機。 */
function read(file) {
  let text = fs.readFileSync(file, "utf8"), log;
  try { log = JSON.parse(text); } catch (e) { log = JSON.parse(text.trim().replace(/,$/, "") + "]}"); }
  const by = new Map(), bad = new Set();
  for (const e of log.events) { if (!by.has(e.source.id)) by.set(e.source.id, []); by.get(e.source.id).push(e); }
  for (const events of by.values()) {
    const s = JSON.stringify(events), names = new Set();
    for (const m of s.matchAll(/"(?:url|host|host_and_port|group_id|address)":"([^"]+)"/g)) {
      const h = m[1].replace(/^[a-z]+\/|^\w+:\/\//i, "").replace(/[\/?#<].*$/, "").trim();
      if (/^[\w.\-\[\]:]+$/.test(h) && /[.:]/.test(h)) names.add(h);
    }
    const out = [...names].filter((h) => !LOCAL.test(h));
    const seen = s.includes(MARK) || [...s.matchAll(/"bytes":"([A-Za-z0-9+/=]+)"/g)].some((m) => Buffer.from(m[1], "base64").includes(MARK));
    if (seen && out.length) out.forEach((h) => bad.add(h));
  }
  // 真的連出去的（TCP／UDP 接上別人的位址）；只有「想連」沒連成的不算漏，但列出來看瀏覽器想做什麼
  const kind = Object.fromEntries(Object.entries(log.constants.logEventTypes).map(([k, v]) => [v, k])), went = new Set(), wanted = new Set(), names = new Set();
  for (const e of log.events) {
    const p = e.params || {}, t = kind[e.type] || "";
    // UDP 只「接上」不會送出任何封包（瀏覽器這樣看有沒有 IPv6 的路）：同一條真的送過位元組才算
    const sent = /^UDP/.test(t) ? by.get(e.source.id).some((x) => kind[x.type] === "UDP_BYTES_SENT") : true;
    if (/^(TCP_CONNECT|UDP_CONNECT)/.test(t) && sent) for (const a of [p.address, ...(p.address_list || [])].filter(Boolean)) if (!LOCAL.test(a)) went.add(t.slice(0, 3) + " " + a);
    if (/^DNS_TRANSACTION/.test(t) && (p.hostname || p.query_name)) names.add(p.hostname || p.query_name);
    if (typeof p.url === "string" && /^https?:/.test(p.url) && !LOCAL.test(new URL(p.url).host)) wanted.add(p.url.replace(/[?#].*$/, "").slice(0, 110));
  }
  return { bad: [...bad], went: [...went].sort(), wanted: [...wanted].sort(), names: [...names].sort() };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "daybook-audit-")), home = path.join(tmp, "home"), hook = path.join(tmp, "hook.py"), pylog = path.join(tmp, "py.log"), net = path.join(tmp, "net.json");
  let proc = null, ctx = null, failed = [];
  try {
    fs.mkdirSync(home); fs.writeFileSync(hook, HOOK); fs.writeFileSync(pylog, "");
    const exe = process.env.E2E_CHROME || py("print(window.find_browser() or '')"), flags = JSON.parse(py("print(json.dumps(window.FLAGS))"));
    if (!exe) throw new Error("這台電腦沒有 Edge／Chrome");
    proc = spawn(PY, [hook, pylog, ROOT], { env: Object.assign({}, process.env, { DAYBOOK_HOME: home, YEEPHUB_STATUS_DIR: path.join(tmp, "status"), YEEP_MSG_DIR: path.join(tmp, "msg"), DAYBOOK_RUN_VALUE: "DaybookAudit", PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" }) });
    let out = "";
    proc.stdout.on("data", (d) => { out += d; }); proc.stderr.on("data", (d) => { out += d; });
    for (let i = 0; i < 240 && !/k=/.test(out); i++) await new Promise((r) => setTimeout(r, 250));
    const url = (out.match(/http:\/\/127\S+/) || [])[0];
    if (!url) throw new Error("Daybook 沒有起來：" + out);
    ctx = await chromium.launchPersistentContext(path.join(tmp, "profile"), { executablePath: exe, headless: true, ignoreDefaultArgs: true,
      args: ["--headless=new", "--remote-debugging-pipe", ...(process.platform === "linux" ? ["--no-sandbox"] : []), "--user-data-dir=" + path.join(tmp, "profile"), "--log-net-log=" + net, "--net-log-capture-mode=Everything", ...flags, "about:blank"] });
    const page = ctx.pages()[0] || await ctx.newPage(), pageHosts = new Set();
    ctx.on("request", (r) => { const u = new URL(r.url()); if (/^http/.test(u.protocol)) pageHosts.add(u.host); });
    await page.goto(url);
    await page.waitForSelector("html[data-ready]");
    await page.evaluate(() => { const S = DaybookStore; S.setPref("use", "lab"); S.setPref("started", "1"); dispatchEvent(new Event("hashchange")); });
    const long = " I would like to sugest that we meassure the sampel again becuase the resistence was to high yesterday and ";      // 故意拼錯、寫到一半：最容易觸發拼字和寫作建議
    await page.click('[data-keep="day-todo"]');
    await page.keyboard.type(MARK + long, { delay: 15 });
    await page.keyboard.press("Enter");
    await page.click(".composer textarea");
    await page.keyboard.type(MARK + long + "https://www.youtube.com/watch?v=abc ", { delay: 15 });
    await page.setInputFiles(".composer input[data-files]", [{ name: MARK + ".pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF " + MARK) }]);
    await page.waitForTimeout(8000);                              // 寫作建議是停下來一下才送
    await page.click('button:has-text("記下來")');
    await page.waitForSelector(".row.note .file");
    for (const h of ["#/todos", "#/journal", "#/samples", "#/book/new", "#/settings", "#/monthly"]) { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(700); }
    await page.waitForTimeout(15000);
    await ctx.close(); ctx = null;
    await new Promise((r) => setTimeout(r, 1500));
    const got = read(net), others = fs.readFileSync(pylog, "utf8").split("\n").filter((l) => l && !/127\.0\.0\.1|localhost/.test(l)), web = [...pageHosts].filter((h) => !LOCAL.test(h));
    const check = (name, ok, note) => { console.log((ok ? "  ✓ " : "  ✗ ") + name + (ok ? "" : "：" + note)); if (!ok) failed.push(name); };
    console.log("瀏覽器：" + exe);
    check("頁面只連這台電腦自己", !web.length, web.join("、"));
    check("打的字、檔名、檔案內容沒有出現在任何往外的連線裡", !got.bad.length, got.bad.join("、"));
    check("瀏覽器整個程式沒有連到這台電腦以外的任何地方", !got.went.length, got.went.slice(0, 12).join("、") + (got.names.length ? "（查了這些網址：" + got.names.slice(0, 12).join("、") + "）" : ""));
    check("Daybook 的程式（Python）沒有連到別的地方", !others.length, others.slice(0, 5).join("；"));
    console.log("  瀏覽器自己想連、被擋下來的：" + (got.wanted.length ? "" : "沒有"));
    got.wanted.forEach((u) => console.log("    " + u));
  } finally {
    if (ctx) await ctx.close().catch(() => {});
    if (proc) { proc.kill(); await new Promise((r) => setTimeout(r, 800)); }
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 }); } catch (e) { console.log("  （暫存資料夾刪不乾淨：" + tmp + "）"); }
  }
  console.log(failed.length ? "✗ 隱私檢查：" + failed.length + " 項沒過" : "✓ 隱私檢查：全部通過");
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
