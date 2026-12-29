/* 會動的頭像（v0.53.0）：影片或動圖 → 一張格子圖（一排八格，照順序放），用 CSS 一格一格換。
 * - 最多 10 秒、96 格、每格 216 點。存下來的是 JPEG：聲音、拍攝地點、原本的影片都不留。
 * - 不裝套件：影片用瀏覽器自己會的（一格一格跳過去畫），動圖（GIF）這裡自己解。
 * 上半 node 也能跑（tests/moving.test.js），下半要瀏覽器。
 */
(function (root) {
  "use strict";
  var M = { COLS: 8, CELL: 216, MAX: 10000 };                  // 最長 10 秒（毫秒）

  /** 這一段（毫秒）要切幾格、一格多久：格數一定是 8 的倍數（最後一排不能有空的），一秒最多 12 格。→ { n, ms } */
  M.plan = function (dur) {
    dur = Math.max(320, Math.min(M.MAX, +dur || 0));
    var n = Math.max(1, Math.min(12, Math.round(dur / 1000 * 12 / M.COLS))) * M.COLS;
    return { n: n, ms: Math.max(40, Math.round(dur / n)) };
  };
  /** 畫面上看到的那一塊正方形（和 CSS 的 object-position＋放大算出來的一樣）→ [x, y, 邊長] */
  M.crop = function (w, h, pos) {
    var side = Math.min(w, h) / (pos[2] / 100);
    return [(w - side) * pos[0] / 100, (h - side) * pos[1] / 100, side];
  };
  M.isGif = function (b) { return b.length > 13 && b[0] === 71 && b[1] === 73 && b[2] === 70 && b[3] === 56; };

  // ------------------------------------------------------------ GIF
  /** 只看結構，不解圖。→ { w, h, dur（毫秒）, frames: [{ at, ms, x, y, w, h, pal, clear, drop, lace, data }] }；不是 GIF、壞掉的丟錯。 */
  M.gif = function (b) {
    if (!M.isGif(b)) throw new Error("不是 GIF");
    var w = b[6] | b[7] << 8, h = b[8] | b[9] << 8, p = 13, all = null, out = [], t = 0, ctl = { ms: 100, clear: -1, drop: 0 }, f, x;
    function table(bits) { var n = 3 * (2 << (bits & 7)), r = b.subarray(p, p + n); p += n; return r; }
    function skip() { while (p < b.length && b[p]) p += b[p] + 1; p++; }
    if (b[10] & 128) all = table(b[10]);
    while (p < b.length) {
      x = b[p++];
      if (x === 0x3b) break;
      if (x === 0x21) {
        if (b[p] === 0xf9 && b[p + 1] === 4) {
          var d = (b[p + 3] | b[p + 4] << 8) * 10;
          ctl = { ms: d < 20 ? 100 : d, clear: b[p + 2] & 1 ? b[p + 5] : -1, drop: b[p + 2] >> 2 & 7 };      // 寫 0 的瀏覽器都當 0.1 秒
        }
        p++; skip();
      } else if (x === 0x2c) {
        f = { at: t, ms: ctl.ms, clear: ctl.clear, drop: ctl.drop, x: b[p] | b[p + 1] << 8, y: b[p + 2] | b[p + 3] << 8, w: b[p + 4] | b[p + 5] << 8, h: b[p + 6] | b[p + 7] << 8, lace: !!(b[p + 8] & 64) };
        x = b[p + 8]; p += 9;
        f.pal = x & 128 ? table(x) : all;
        f.data = p++; skip();                              // 第一個字是碼從幾位開始，後面才是一塊一塊的
        if (p > b.length + 1) break;                           // 檔案到一半就沒了：前面的照用
        if (f.pal && f.w && f.h) { out.push(f); t += f.ms; }
        ctl = { ms: 100, clear: -1, drop: 0 };
      } else break;
    }
    if (!w || !h || w * h > 5e7 || !out.length) throw new Error("這個動圖打不開");
    return { w: w, h: h, dur: t, frames: out, bytes: b };
  };
  /** LZW → 每一點是第幾個顏色。 */
  M.lzw = function (b, p, size) {
    var min = b[p++], clear = 1 << min, end = clear + 1, next = end + 1, bits = min + 1, out = new Uint8Array(size), n = 0, buf = 0, have = 0, left = 0, was = -1, first = 0, code, c, k;
    var pre = new Uint16Array(4096), last = new Uint8Array(4096), stack = new Uint8Array(4097);
    if (min < 1 || min > 11) return out;
    for (c = 0; c < clear; c++) last[c] = c;
    while (n < size) {
      while (have < bits) {
        if (!left) { left = b[p++]; if (!left) return out; }   // 沒有下一塊了
        if (p >= b.length) return out;
        buf |= b[p++] << have; have += 8; left--;
      }
      code = buf & (1 << bits) - 1; buf >>>= bits; have -= bits;
      if (code === clear) { bits = min + 1; next = end + 1; was = -1; continue; }
      if (code === end || code > next || (was < 0 && code >= clear)) return out;
      c = code; k = 0;
      if (code === next) { stack[k++] = first; c = was; }
      while (c > end) { stack[k++] = last[c]; c = pre[c]; }
      first = stack[k++] = last[c];
      while (k && n < size) out[n++] = stack[--k];
      if (was >= 0 && next < 4096) { pre[next] = was; last[next] = first; next++; if (next === 1 << bits && bits < 12) bits++; }
      was = code;
    }
    return out;
  };
  /** 一張一張畫好（疊在前一張上面）交給 each(rgba, 第幾張)；到 until 毫秒為止。rgba 是同一塊記憶體，要留就自己抄走。 */
  M.play = function (g, until, each) {
    var px = new Uint8ClampedArray(g.w * g.h * 4), keep = null, i, f, at, x, y, row, s, d, c, pass, rows;
    for (i = 0; i < g.frames.length && g.frames[i].at < until; i++) {
      f = g.frames[i]; at = M.lzw(g.bytes, f.data, f.w * f.h);
      if (f.drop === 3) keep = px.slice();
      rows = [];
      if (f.lace) [[0, 8], [4, 8], [2, 4], [1, 2]].forEach(function (q) { for (pass = q[0]; pass < f.h; pass += q[1]) rows.push(pass); });
      for (y = 0; y < f.h; y++) {
        row = (f.lace ? rows[y] : y) + f.y;
        if (row >= g.h) continue;
        for (x = 0; x < f.w && x + f.x < g.w; x++) {
          c = at[y * f.w + x]; s = c * 3;
          if (c === f.clear || s + 2 >= f.pal.length) continue;
          d = (row * g.w + x + f.x) * 4;
          px[d] = f.pal[s]; px[d + 1] = f.pal[s + 1]; px[d + 2] = f.pal[s + 2]; px[d + 3] = 255;
        }
      }
      each(px, i);
      if (f.drop === 3 && keep) px.set(keep);
      else if (f.drop === 2) for (y = f.y; y < Math.min(g.h, f.y + f.h); y++) px.fill(0, (y * g.w + f.x) * 4, (y * g.w + Math.min(g.w, f.x + f.w)) * 4);
    }
  };

  if (typeof module !== "undefined" && module.exports) { module.exports = M; return; }

  // ------------------------------------------------------------ 要瀏覽器的
  var doc = root.document;
  function wait(ms) { return new Promise(function (ok) { root.setTimeout(ok, ms); }); }
  function jpeg(c, q) { return new Promise(function (ok, no) { c.toBlob(function (b) { if (b) ok(b); else no(new Error("這張圖存不起來")); }, "image/jpeg", q); }); }
  function board(w, h) { var c = doc.createElement("canvas"); c.width = w; c.height = h; var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = "high"; return { c: c, g: g }; }

  /** 是不是會動的：→ { kind: "gif", gif } ／ { kind: "video" } ／ null（一般的照片） */
  M.look = function (file) {
    if (/^video\//.test(file.type) || /\.(mp4|mov|m4v|webm)$/i.test(file.name || "")) return Promise.resolve({ kind: "video" });
    if (!/gif/i.test(file.type) && !/\.gif$/i.test(file.name || "")) return Promise.resolve(null);
    if (file.size > 60e6) return Promise.reject(new Error("這個動圖太大（超過 60 MB）"));
    return file.arrayBuffer().then(function (b) { var g = M.gif(new Uint8Array(b)); return g.frames.length > 1 ? { kind: "gif", gif: g } : null; });
  };
  /** 讀好影片：→ <video>（el.long 是幾毫秒）。讀不了的說清楚。 */
  M.open = function (url) {
    return new Promise(function (ok, no) {
      var v = doc.createElement("video"), done = false;
      function bad() { if (!done) { done = true; no(new Error("這台裝置讀不了這段影片。用手機放，或先存成 MP4（H.264）")); } }
      function good() { if (done || !v.videoWidth) return; done = true; v.long = v.duration * 1000; ok(v); }
      v.muted = true; v.playsInline = true; v.loop = true; v.preload = "auto";
      v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("disablepictureinpicture", "");
      v.addEventListener("error", bad);
      v.addEventListener("loadeddata", function () {
        if (isFinite(v.duration)) return good();
        v.addEventListener("durationchange", function () { if (isFinite(v.duration)) { v.currentTime = 0; good(); } });      // 剛錄好的 WebM 沒寫多長：跳到最後面瀏覽器就知道了
        v.currentTime = 1e7;
      });
      root.setTimeout(bad, 20000);
      v.src = url; v.load();
    });
  };
  function seek(v, sec) {
    return new Promise(function (ok, no) {
      var t = root.setTimeout(function () { end(new Error("這段影片讀到一半停住了，再試一次")); }, 6000);
      function end(e) { root.clearTimeout(t); v.removeEventListener("seeked", got); if (e) no(e); else ok(); }
      function got() {                                         // 有的瀏覽器「跳到了」的時候，那一格還沒畫出來
        if (!v.requestVideoFrameCallback) { root.setTimeout(end, 30); return; }
        var once = false, fin = function () { if (!once) { once = true; end(); } };
        v.requestVideoFrameCallback(fin); root.setTimeout(fin, 60);
      }
      v.addEventListener("seeked", got);
      v.currentTime = sec;
    });
  }
  /** 同一個檔再放一次要認得：大小＋開頭和結尾各 256 KB 的指紋（22 個字）。算不出來回空的。 */
  M.mark = function (file) {
    var K = 262144, sub = root.crypto && root.crypto.subtle;
    if (!sub) return Promise.resolve("");
    return Promise.all([file.slice(0, K).arrayBuffer(), file.slice(Math.max(0, file.size - K)).arrayBuffer()]).then(function (b) {
      var a = new Uint8Array(b[0]), z = new Uint8Array(b[1]), size = ("0000000000000000" + file.size).slice(-16), all = new Uint8Array(16 + a.length + z.length), i;
      for (i = 0; i < 16; i++) all[i] = size.charCodeAt(i);
      all.set(a, 16); all.set(z, 16 + a.length);
      return sub.digest("SHA-256", all);
    }).then(function (d) { return [].map.call(new Uint8Array(d), function (v) { return ("0" + v.toString(16)).slice(-2); }).join("").slice(0, 22); }).catch(function () { return ""; });
  };
  /** 第一格長什麼樣子（還沒做就先看一眼，和以前放過的比）。→ canvas */
  M.still = function (src, o) {
    var one = board(480, 480), video = !src.frames, w = video ? src.videoWidth : src.w, h = video ? src.videoHeight : src.h, r = M.crop(w, h, o.pos), full, id;
    if (video) return seek(src, (o.from + o.dur / M.plan(o.dur).n / 2) / 1000).then(function () { one.g.drawImage(src, r[0], r[1], r[2], r[2], 0, 0, 480, 480); return one.c; });
    full = board(w, h); id = full.g.createImageData(w, h);
    M.play(src, 1, function (px) { id.data.set(px); full.g.clearRect(0, 0, w, h); full.g.putImageData(id, 0, 0); });
    one.g.drawImage(full.c, r[0], r[1], r[2], r[2], 0, 0, 480, 480);
    return Promise.resolve(one.c);
  };
  /** 做成格子圖。src：<video> 或 M.gif 的結果；o：{ from（毫秒）, dur, pos, step(第幾格, 共幾格), stop() }
   *  → { full, thumb, m, f: [幾格, 一格幾毫秒] }（full 是格子圖、thumb 是第一格） */
  M.make = function (src, o) {
    var plan = M.plan(o.dur), n = plan.n, S = M.CELL, sheet = board(M.COLS * S, n / M.COLS * S), one = board(480, 480), video = !src.frames;
    var w = video ? src.videoWidth : src.w, h = video ? src.videoHeight : src.h, r = M.crop(w, h, o.pos), at = 0;
    function put(pic, i) {
      sheet.g.drawImage(pic, r[0], r[1], r[2], r[2], i % M.COLS * S, Math.floor(i / M.COLS) * S, S, S);
      if (!i) one.g.drawImage(pic, r[0], r[1], r[2], r[2], 0, 0, 480, 480);
    }
    function due(i) { return Math.min((o.from + (i + .5) * o.dur / n) / 1000, Math.max(0, src.long / 1000 - .03)); }      // 第 i 格是第幾秒
    function halt() { return !!(o.stop && o.stop()); }
    /** 用兩倍速放一遍，放到哪一格就抄哪一格（十秒的影片約五秒）。一格一格跳過去要慢很多：長的影片每跳一次都要從前面解起。 */
    function roll() {
      if (!src.requestVideoFrameCallback) return Promise.resolve();
      return new Promise(function (ok) {
        var last = Date.now(), t = root.setInterval(function () { if (halt() || Date.now() - last > 4000) end(); }, 200), fin = false;
        function end() { if (fin) return; fin = true; root.clearInterval(t); src.removeEventListener("ended", end); src.pause(); src.playbackRate = 1; ok(); }
        function frame(now, meta) {
          if (fin) return;
          last = Date.now();
          var was = at;
          while (at < n && meta.mediaTime + .02 >= due(at) && meta.mediaTime < due(at) + 1.5 * o.dur / n / 1000 + .1) { put(src, at); at++; }      // 太慢、跳過太多的不硬湊，等一下補
          if (at !== was && o.step) o.step(at, n);
          if (at >= n || meta.mediaTime > due(Math.min(at, n - 1)) + 1) end(); else src.requestVideoFrameCallback(frame);
        }
        src.loop = false; src.playbackRate = 2; src.addEventListener("ended", end);
        seek(src, o.from / 1000).then(function () { src.requestVideoFrameCallback(frame); return src.play(); }).catch(end);
      });
    }
    function clip() {
      if (halt()) return Promise.reject(new Error("stop"));
      if (at >= n) return Promise.resolve();
      return seek(src, due(at)).then(function () { put(src, at); at++; if (o.step) o.step(at, n); return clip(); });
    }
    function moving() {
      var full = board(w, h), id = full.g.createImageData(w, h);
      M.play(src, o.dur, function (px, k) {
        var f = src.frames[k], stop = f.at + f.ms;
        if ((at + .5) * o.dur / n >= stop) return;             // 這一張太短，沒有輪到
        id.data.set(px); full.g.clearRect(0, 0, w, h); full.g.putImageData(id, 0, 0);
        while (at < n && (at + .5) * o.dur / n < stop) { put(full.c, at); at++; }
      });
      while (at < n && at) { sheet.g.drawImage(sheet.c, (at - 1) % M.COLS * S, Math.floor((at - 1) / M.COLS) * S, S, S, at % M.COLS * S, Math.floor(at / M.COLS) * S, S, S); at++; }
      return Promise.resolve();
    }
    return (video ? roll().then(clip) : wait(30).then(moving)).then(function () {
      var tiny = board(48, 48), px, m, u;
      tiny.g.drawImage(one.c, 0, 0, 48, 48); px = tiny.g.getImageData(0, 0, 48, 48).data;
      m = root.DaybookAlbum.measure(px, 48); u = root.DaybookScene.hue(px); m.h = Math.round(u.h) % 360; m.s = Math.round(u.s);
      function big(q) { return jpeg(sheet.c, q).then(function (b) { return b.size > 3500000 && q > .4 ? big(q - .12) : b; }); }
      return big(.76).then(function (full) { return jpeg(one.c, .8).then(function (thumb) { return { full: full, thumb: thumb, m: m, f: [n, plan.ms] }; }); });
    });
  };

  root.DaybookMoving = M;
})(typeof self !== "undefined" ? self : this);
