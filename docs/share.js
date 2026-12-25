/* 存成一個網頁檔給別人看（教授、同學）：一個 .html，字和照片都在裡面，不用裝東西、不用帳號、不用網路。
 * 裡面沒有程式（那個檔自己的規則不准跑、也不准連任何地方），看的人只能看、改不到原本的。
 * page(資料) 是純函式，node 也能測。使用者打的字一律跳脫。 */
(function (root) {
  "use strict";
  function esc(s) {
    return String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  var CSS = "body{margin:0;background:#f4f7f6;color:#1c2a33;font:16px/1.7 -apple-system,'Segoe UI','Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif}" +
    "main{max-width:760px;margin:0 auto;padding:28px 20px 60px;background:#fff;min-height:100vh;box-sizing:border-box}" +
    "h1{font-size:26px;line-height:1.3;margin:0}h2{font-size:18px;margin:32px 0 8px;padding-top:14px;border-top:1px solid #dbe3e2}" +
    ".by{color:#51616b;font-size:14px;margin:6px 0 0}.n{margin:0 0 18px}.w{color:#51616b;font-size:13px}.t{white-space:pre-wrap;overflow-wrap:anywhere;margin:2px 0 0}" +
    "figure{margin:10px 0 0}img{display:block;max-width:100%;height:auto;border-radius:6px}figcaption{color:#51616b;font-size:14px;margin-top:4px}" +
    "ul{margin:4px 0 0;padding-left:22px}footer{margin-top:40px;color:#51616b;font-size:13px}" +
    "@media (prefers-color-scheme:dark){body{background:#12181b;color:#e6ecea}main{background:#1a2226}h2{border-color:#33414a}.by,.w,figcaption,footer{color:#a3b1b8}}" +
    "@media print{body,main{background:#fff;color:#000}.n,figure{break-inside:avoid}}";

  function list(title, rows) {
    return rows && rows.length ? "<h2>" + esc(title) + "</h2><ul>" + rows.map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("") + "</ul>" : "";
  }
  function para(title, text) { return text ? "<h2>" + esc(title) + "</h2><p class=\"t\">" + esc(text) + "</p>" : ""; }

  /** f：{ title, span, made, now, next, done[], late[], days: [{ name, notes: [{ when, text, pics: [{ data（base64 的 JPEG）, cap }] }] }] } */
  function page(f) {
    var body = "<h1>" + esc(f.title) + "</h1><p class=\"by\">" + esc(f.span) + "</p>" + para("這週重點", f.now) + para("下週計畫", f.next) + list("做完的", f.done) + list("還沒做的", f.late);
    (f.days || []).forEach(function (d) {
      body += "<h2>" + esc(d.name) + "</h2>";
      d.notes.forEach(function (n) {
        body += "<section class=\"n\"><span class=\"w\">" + esc(n.when) + "</span>" + (n.text ? "<p class=\"t\">" + esc(n.text) + "</p>" : "");
        (n.pics || []).forEach(function (p) {
          if (!/^[A-Za-z0-9+\/=]+$/.test(p.data)) return;
          body += "<figure><img alt=\"" + esc(p.cap || "照片") + "\" src=\"data:image/jpeg;base64," + p.data + "\">" + (p.cap ? "<figcaption>" + esc(p.cap) + "</figcaption>" : "") + "</figure>";
        });
        body += "</section>";
      });
    });
    return "<!doctype html>\n<html lang=\"zh-Hant\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\">" +
      "<title>" + esc(f.title) + "</title><style>" + CSS + "</style></head><body><main>" + body +
      "<footer>" + esc(f.made) + "</footer></main></body></html>\n";
  }

  function shell(title, body, made) {
    return "<!doctype html>\n<html lang=\"zh-Hant\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\">" +
      "<title>" + esc(title) + "</title><style>" + CSS + PCSS + "</style></head><body><main>" + body + "<footer>" + esc(made) + "</footer></main></body></html>\n";
  }
  var PCSS = ".pg{display:inline-block;margin-left:4px;padding:0 7px;border:1px solid #dbe3e2;border-radius:999px;color:#51616b;font-size:12px;white-space:nowrap}" +
    ".lead{font-size:18px;font-weight:600;list-style:none;padding-left:0}.mine{margin:8px 0 0;padding:8px 12px;border-radius:8px;background:#f1f5f4}.cap{font-weight:600;margin:10px 0 0}.said{color:#51616b;font-size:14px}" +
    "li{margin-bottom:6px;overflow-wrap:anywhere}@media (prefers-color-scheme:dark){.pg{border-color:#33414a;color:#a3b1b8}.mine{background:#232d32}.said{color:#a3b1b8}}@media print{.mine{background:#f1f5f4}}";
  /** 頁碼：3 → 「p.3」；「補充 3」（補充資料那個檔的第 3 頁）→ 「補充 p.3」 */
  function pgHtml(p) { var t = String(p), m = /^補充\s*(\d+)$/.exec(t); return " <span class=\"pg\">" + (m ? "補充 p." + esc(m[1]) : "p." + esc(t)) + "</span>"; }
  function lineHtml(l) { return "<li>" + esc(l.text) + (l.p ? pgHtml(l.p) : "") + "</li>"; }
  /**
   * 一篇文獻的重點整理：f = { title, by, made, sections: [{ name, lead, lines: [{ text, p }] }], figs: [{ cap, p, note, parts: [{ k, text }]（分圖說明）, said: [{ text, p }], data（base64 的 JPEG，可以沒有）}], figName, links: ["支持：標題"] }
   * 字一律 esc；沒有程式、沒有外面的網址。
   */
  function paper(f) {
    var body = "<h1>" + esc(f.title) + "</h1>" + (f.by ? "<p class=\"by\">" + esc(f.by) + "</p>" : "");
    (f.sections || []).forEach(function (s) { if (s.lines && s.lines.length) body += "<h2>" + esc(s.name) + "</h2><ul" + (s.lead ? " class=\"lead\"" : "") + ">" + s.lines.map(lineHtml).join("") + "</ul>"; });
    if (f.figs && f.figs.length) {
      body += "<h2>" + esc(f.figName || "圖") + "</h2>";
      f.figs.forEach(function (g) {
        body += "<section class=\"n\">" + (g.data && /^[A-Za-z0-9+\/=]+$/.test(g.data) ? "<figure><img alt=\"" + esc(g.cap) + "\" src=\"data:image/jpeg;base64," + g.data + "\"></figure>" : "") +
          "<p class=\"cap\">" + esc(g.cap) + (g.p ? pgHtml(g.p) : "") + "</p>" + (g.note ? "<p class=\"mine\">" + esc(g.note) + "</p>" : "") +
          (g.parts && g.parts.length ? "<ul class=\"said\">" + g.parts.map(function (q) { return "<li>" + (q.k ? "<b>" + esc(q.k) + "</b> " : "") + esc(q.text) + "</li>"; }).join("") + "</ul>" : "") +
          (g.said && g.said.length ? "<ul class=\"said\">" + g.said.map(lineHtml).join("") + "</ul>" : "") + "</section>";
      });
    }
    body += list("和別篇的關係", f.links);
    return shell(f.title, body, f.made);
  }

  var DCSS = ".slide{margin:18px 0 0;padding:16px 16px 18px;border:1px solid #dbe3e2;border-radius:14px}.slide h2{margin:0;padding:0;border:0;font-size:20px;line-height:1.35}" +
    ".slide .sub{margin:2px 0 8px;color:#51616b;font-size:13px}.slide h3{margin:14px 0 4px;font-size:15px;color:#51616b}.slide ul{margin:0;padding-left:20px}.slide p{margin:6px 0;overflow-wrap:anywhere}" +
    ".slide .note{margin:2px 0 8px 20px;padding:6px 10px;border-radius:8px;background:#f1f5f4;font-size:15px}.slide .no{float:right;margin-left:8px;color:#8a979e;font-size:12px}" +
    "@media (prefers-color-scheme:dark){.slide{border-color:#33414a}.slide .sub,.slide h3{color:#a3b1b8}.slide .note{background:#232d32}}" +
    "@media print{@page{size:80mm 142mm;margin:6mm}body{font-size:12pt;background:#fff}main{padding:0;max-width:none;min-height:0}h1{font-size:17pt}.slide{margin:0;padding:0;border:0;break-after:page}.slide:last-of-type{break-after:auto}.slide h2{font-size:15pt}.slide .note{background:#f1f5f4}footer{margin-top:12pt}}";
  /**
   * 一篇文獻的三頁整理（v0.31.0）：f = { title, by, made, pages: [{ title, sub, rows: [{ k: gap|head|item|note|text, t, p }], imgs: [base64 的 JPEG] }] }。
   * 手機直向照螢幕寬度排；列印是手機比例的頁面（80 × 142 mm，字 12 pt）、一格從新的一頁開始（在電腦「列印 → 存成 PDF」就是手機看的 PDF）。字一律 esc；沒有程式、沒有外面的網址。
   */
  function deck(f) {
    var body = "<h1>" + esc(f.title) + "</h1>" + (f.by ? "<p class=\"by\">" + esc(f.by) + "</p>" : ""), n = (f.pages || []).length;
    (f.pages || []).forEach(function (pg, i) {
      var open = false, out = "";
      function ul(on) { if (on !== open) { out += on ? "<ul>" : "</ul>"; open = on; } }
      (pg.rows || []).forEach(function (r) {
        var tail = r.p ? pgHtml(r.p) : "";
        if (r.k === "item") { ul(true); out += "<li>" + esc(r.t) + tail + "</li>"; return; }
        ul(false);
        if (r.k === "head") out += "<h3>" + esc(r.t) + "</h3>";
        else if (r.k === "note") out += "<p class=\"note\">" + esc(r.t) + tail + "</p>";
        else if (r.k === "text") out += "<p>" + esc(r.t) + tail + "</p>";
      });
      ul(false);
      (pg.imgs || []).forEach(function (data) { if (data && /^[A-Za-z0-9+\/=]+$/.test(data)) out += "<figure><img alt=\"" + esc(pg.title) + "\" src=\"data:image/jpeg;base64," + data + "\"></figure>"; });
      body += "<section class=\"slide\"><span class=\"no\">" + (i + 1) + "／" + n + "</span>" + (i === 0 && pg.title === f.title ? "" : "<h2>" + esc(pg.title) + "</h2>") + (pg.sub ? "<p class=\"sub\">" + esc(pg.sub) + "</p>" : "") + out + "</section>";
    });
    return shell(f.title, body, f.made).replace("</style>", DCSS + "</style>");
  }

  var api = { page: page, paper: paper, deck: deck, esc: esc };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DaybookShare = api;
})(typeof self !== "undefined" ? self : this);
