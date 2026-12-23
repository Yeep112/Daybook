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
  P.background = function (file) { return load(file).then(function (img) { return draw(img, P.FULL, .8); }); };

  root.DaybookPics = P;
})(typeof self !== "undefined" ? self : this);
