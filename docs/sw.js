/* Daybook 離線快取（只給手機／瀏覽器版；電腦版不用）。
 * 第一次打開時把畫面需要的檔案都存起來，之後沒有網路也打得開。資料不在這裡：資料在 IndexedDB（store.js）。
 * 版本號和 release.json、version.js 一樣（tests/test_repo.py 會檢查）；換版本 = 換一個快取、舊的刪掉。 */
"use strict";
var VERSION = "0.56.0";
var CACHE = "daybook-" + VERSION;
var FILES = [
  "./", "index.html", "style.css", "version.js", "core.js", "words.js", "pics.js", "store.js", "files.js", "sync.js", "draw.js", "crop.js", "vault.js", "tidy.js", "paper.js", "scene.js", "crystal.js", "touch.js", "qr.js", "share.js", "album.js", "moving.js", "albumview.js", "demo.js", "app.js", "manifest.webmanifest",
  "icons/favicon.png", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "pdfdraw.mjs"
];
// 畫 PDF 頁面的程式（v0.35.0，約 1.9 MB）：放在自己的快取、照它的版本編號，Daybook 換版本時不用重新下載；換了 pdf.js 的版本才換名字。
var VENDOR_CACHE = "daybook-vendor-pdfjs-6.5.438";
var VENDOR = ["vendor/pdfjs/pdf.min.mjs", "vendor/pdfjs/pdf.worker.min.mjs"];

self.addEventListener("install", function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    return cache.addAll(FILES.map(function (f) { return new Request(f, { cache: "reload" }); }));
  }).then(function () {
    return caches.open(VENDOR_CACHE).then(function (cache) {          // 已經有的就不再下載
      return Promise.all(VENDOR.map(function (f) { return cache.match(f).then(function (hit) { return hit || cache.add(new Request(f, { cache: "reload" })); }); }));
    });
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf("daybook-") === 0 && k !== CACHE && k !== VENDOR_CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin || new URL(req.url).pathname.indexOf("/sync/") >= 0) return;
  event.respondWith(caches.open(CACHE).then(function (cache) {
    var key = req.mode === "navigate" ? "index.html" : req;
    return cache.match(key, { ignoreSearch: true }).then(function (hit) {
      return hit || caches.open(VENDOR_CACHE).then(function (vc) { return vc.match(req, { ignoreSearch: true }); }).then(function (v) { return v || fetch(req); });          // 再找畫 PDF 的那一份；都沒有的（不該發生）才上網拿
    });
  }));
});
