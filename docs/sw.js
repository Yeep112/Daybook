/* Daybook 離線快取（只給手機／瀏覽器版；電腦版不用）。
 * 第一次打開時把畫面需要的檔案都存起來，之後沒有網路也打得開。資料不在這裡：資料在 IndexedDB（store.js）。
 * 版本號和 release.json、version.js 一樣（tests/test_repo.py 會檢查）；換版本 = 換一個快取、舊的刪掉。 */
"use strict";
var VERSION = "0.28.0";
var CACHE = "daybook-" + VERSION;
var FILES = [
  "./", "index.html", "style.css", "version.js", "core.js", "words.js", "pics.js", "store.js", "files.js", "sync.js", "draw.js", "tidy.js", "paper.js", "scene.js", "touch.js", "qr.js", "share.js", "demo.js", "app.js", "manifest.webmanifest",
  "icons/favicon.png", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    return cache.addAll(FILES.map(function (f) { return new Request(f, { cache: "reload" }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf("daybook-") === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin || new URL(req.url).pathname.indexOf("/sync/") >= 0) return;
  event.respondWith(caches.open(CACHE).then(function (cache) {
    var key = req.mode === "navigate" ? "index.html" : req;
    return cache.match(key, { ignoreSearch: true }).then(function (hit) {
      return hit || fetch(req);                       // 快取裡沒有的（不該發生）才上網拿
    });
  }));
});
