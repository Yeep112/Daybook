/* 照片：縮小、轉成 JPEG，存之前先放在記憶體。全部在這台裝置上做，不上傳。
 * 重畫一次之後，原本照片裡的拍攝地點、手機型號這些資料也就不見了（只留畫面）。
 */
(function (root) {
  "use strict";
  var C = root.DaybookCore, doc = root.document;
  var P = { FULL: 1600, SMALL: 240 };                          // 長邊幾格：1600 看得清楚座標軸的字，一張約 200–400 KB

  function read(blob, how) {
    return new Promise(function (resolve, reject) {
      var r = new root.FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error || new Error("讀不出來")); };
      r[how](blob);
    });
  }
  P.buffer = function (blob) { return read(blob, "readAsArrayBuffer"); };
  P.base64 = function (blob) { return read(blob, "readAsDataURL").then(function (u) { return u.slice(u.indexOf(",") + 1); }); };
  P.fromBase64 = function (text) {
    var s = root.atob(text), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return new root.Blob([out], { type: "image/jpeg" });
  };

  function draw(img, side, quality) {
    var k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    var c = doc.createElement("canvas"), g;
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    g = c.getContext("2d");
    g.fillStyle = "#fff";                                      // 去背的 PNG（常見的量測圖）底下墊白色
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, c.width, c.height);
    return new Promise(function (resolve, reject) {
      c.toBlob(function (b) { c.width = c.height = 0; if (b) resolve(b); else reject(new Error("這張圖縮不了")); }, "image/jpeg", quality);
    });
  }

  function load(file) {
    return new Promise(function (resolve, reject) {
      var url = root.URL.createObjectURL(file), img = new root.Image();
      img.onload = function () { root.URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { root.URL.revokeObjectURL(url); reject(new Error("這個檔不是瀏覽器看得懂的圖片（TIFF 請先存成 PNG 或 JPG）")); };
      img.src = url;
    });
  }

  /** 一個圖檔 → { id, full, thumb }（都是 JPEG 的 Blob）。 */
  P.shrink = function (file) {
    return load(file).then(function (img) {
      return draw(img, P.FULL, .85).then(function (full) {
        return draw(img, P.SMALL, .75).then(function (thumb) { return { id: C.newId(), full: full, thumb: thumb }; });
      });
    });
  };
  /** 背景圖 → { hue（最搶眼的顏色）, soft（糊掉的小圖，當整頁的底；先縮到很小再放大，不用瀏覽器每次重算模糊） }。 */
  P.mood = function (blob) {
    return load(blob).then(function (img) {
      function to(src, side, w, h) {
        var k = side / Math.max(w, h), c = doc.createElement("canvas");
        c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
        var g = c.getContext("2d");
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
        g.drawImage(src, 0, 0, c.width, c.height);
        return c;
      }
      var a = to(img, 160, img.naturalWidth, img.naturalHeight), px = a.getContext("2d").getImageData(0, 0, a.width, a.height).data;
      var b = to(a, 40, a.width, a.height), c = to(b, 14, b.width, b.height), d = to(c, 60, c.width, c.height), e = to(d, 360, d.width, d.height);
      return { hue: root.DaybookScene.hue(px), soft: e.toDataURL("image/jpeg", .85) };
    });
  };
  P.background = function (file) { return load(file).then(function (img) { return draw(img, P.FULL, .8); }); };
  /** 背景、頭像的照片 → { full 長邊 2048, thumb 長邊 480, m 量到的（album.js 的 measure 加上最搶眼的顏色） }。重畫過，拍攝地點、手機型號就不在了。 */
  /** 照片（Blob）或畫好的 canvas → 看起來像什麼（album.js 的 looks）。 */
  P.looks = function (src) {
    function go(x) {
      var c = doc.createElement("canvas"), g;
      c.width = 9; c.height = 8; g = c.getContext("2d", { willReadFrequently: true });
      g.fillStyle = "#fff"; g.fillRect(0, 0, 9, 8); g.drawImage(x, 0, 0, 9, 8);
      return root.DaybookAlbum.looks(g.getImageData(0, 0, 9, 8).data);
    }
    return src.getContext ? Promise.resolve(go(src)) : load(src).then(go);
  };
  P.art = function (file) {
    return load(file).then(function (img) {
      var w = 48, c = doc.createElement("canvas"), g, m, u;
      c.width = c.height = w;
      g = c.getContext("2d");
      g.drawImage(img, 0, 0, w, w);
      var px = g.getImageData(0, 0, w, w).data;
      m = root.DaybookAlbum.measure(px, w); u = root.DaybookScene.hue(px);
      m.h = Math.round(u.h) % 360; m.s = Math.round(u.s);
      function big(q) { return draw(img, 2048, q).then(function (b) { return b.size > 3500000 && q > .5 ? big(q - .12) : b; }); }      // 很花的照片：畫質降一點，電腦一張最多收 4 MB
      return big(.82).then(function (full) { return draw(img, 480, .8).then(function (thumb) { return { full: full, thumb: thumb, m: m }; }); });
    });
  };

  root.DaybookPics = P;
})(typeof self !== "undefined" ? self : this);
