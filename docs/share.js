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

  var api = { page: page, esc: esc };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DaybookShare = api;
})(typeof self !== "undefined" ? self : this);
