/* 「水晶」外觀用的圖樣和顏色（v0.11.0）。全部在這台裝置上算，不放任何圖片檔。
 *
 *  moire(畫布, 種子)   兩層六角晶格轉一個小角度疊起來的摩爾紋（像轉角石墨烯）。種子一樣就一樣：每天一張、每個樣品一張
 *  hue(像素)           一張圖最搶眼的顏色 → { h, s }
 *  colors(h, s, 深色)  從那個顏色排出整套顏色；字和底的對比一定夠（tests/core.test.js 每個色相都量）
 */
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make(); else root.DaybookScene = make();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function hash(text) {
    var n = 2166136261;
    for (var i = 0; i < text.length; i++) { n ^= text.charCodeAt(i); n = Math.imul(n, 16777619); }
    n ^= n >>> 15; n = Math.imul(n, 2246822507); n ^= n >>> 13;
    return (n >>> 0) / 4294967296;                             // 0–1
  }

  /** 轉幾度：2.0–5.0。角度小，花紋就大（週期大約是 晶格 ÷ 角度）。 */
  function angle(seed) { return Math.round((2 + hash(seed + "/angle") * 3) * 10) / 10; }

  /** 一層六角晶格的原子 → [x, y, x, y, …]；中心在 (cx, cy)、轉 deg 度，只留落在 w × h 裡的。a 是相鄰兩個原子的距離。 */
  function lattice(a, deg, cx, cy, w, h) {
    var out = [], t = deg * Math.PI / 180, cos = Math.cos(t), sin = Math.sin(t), s3 = Math.sqrt(3);
    var r = Math.sqrt(Math.pow(Math.max(cx, w - cx), 2) + Math.pow(Math.max(cy, h - cy), 2)) + a, n = Math.ceil(r / (a * 1.5)) + 1;
    for (var j = -n; j <= n; j++) {
      var y = a * 1.5 * j, m = Math.ceil(r / (a * s3)) + 1, off = -Math.round(j / 2);
      for (var i = off - m; i <= off + m; i++) {
        var x = a * s3 * (i + j / 2);
        for (var k = 0; k < 2; k++) {                          // A 原子、它上面那個 B 原子
          var v = y + k * a, px = cx + x * cos - v * sin, py = cy + x * sin + v * cos;
          if (px > -1 && px < w + 1 && py > -1 && py < h + 1) out.push(px, py);
        }
      }
    }
    return out;
  }

  function moire(canvas, seed, w, h, zoom, size) {
    var g = canvas.getContext("2d"), k = zoom || 1.5, deg = angle(seed), a = size || 5;
    canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
    g.setTransform(k, 0, 0, k, 0, 0);
    g.fillStyle = "#fff"; g.globalAlpha = .92;
    var cx = w * (.55 + hash(seed + "/x") * .3), cy = h * (.25 + hash(seed + "/y") * .5), turn = hash(seed + "/turn") * 60, d = a * .3;
    [turn - deg / 2, turn + deg / 2].forEach(function (t) {
      var p = lattice(a, t, cx, cy, w, h);
      g.beginPath();
      for (var i = 0; i < p.length; i += 2) g.rect(p[i] - d / 2, p[i + 1] - d / 2, d, d);
      g.fill();
    });
    return canvas;
  }

  // ---------------------------------------------------------------- 顏色
  function rgb(h, s, l) {
    h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
    var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
    var v = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return v.map(function (n) { return Math.round((n + m) * 255); });
  }
  function hex(h, s, l) { return "#" + rgb(h, s, l).map(function (n) { return (n < 16 ? "0" : "") + n.toString(16); }).join(""); }
  function light(c) {
    var v = [1, 3, 5].map(function (i) { var n = parseInt(c.slice(i, i + 2), 16) / 255; return n <= .03928 ? n / 12.92 : Math.pow((n + .055) / 1.055, 2.4); });
    return .2126 * v[0] + .7152 * v[1] + .0722 * v[2];
  }
  function contrast(a, b) { var x = light(a), y = light(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }

  /** 一點一點變深（或變亮），到跟每個底的對比都夠為止。 */
  function until(h, s, l, step, pairs) {
    var c = hex(h, s, l);
    while (l > 2 && l < 98 && !pairs.every(function (p) { return contrast(c, p[0]) >= p[1]; })) { l += step; c = hex(h, s, l); }
    return c;
  }

  function colors(h, s, dark) {
    var k = Math.max(.15, Math.min(1, s / 60)), out = {}, sheet = dark ? hex(h, 18 * k, 12) : "#ffffff", wash = dark ? hex(h, 32 * k, 19) : hex(h, 75 * k, 95);
    out["--sheet"] = sheet;
    out["--paper"] = dark ? hex(h, 22 * k, 7) : hex(h, 45 * k, 97);
    out["--wash"] = dark ? hex(h, 18 * k, 17) : hex(h, 38 * k, 95);
    out["--rule"] = dark ? hex(h, 16 * k, 23) : hex(h, 28 * k, 89);
    out["--margin-wash"] = wash;
    out["--margin"] = until(h, 62 * k, dark ? 68 : 46, dark ? 1 : -1, [[sheet, 4.6], [wash, 4]]);
    out["--margin-ink"] = until(h, 62 * k, dark ? 68 : 46, dark ? 1 : -1, [[sheet, 4.6], [wash, 4.5], [out["--wash"], 4.5], [out["--paper"], 4.5]]);      // 字用的
    out["--g1"] = dark ? hex(h, 50 * k, 25) : hex(h, 95 * k, 89);
    out["--g2"] = dark ? hex(h + 38, 45 * k, 22) : hex(h + 38, 90 * k, 91);
    out["--g3"] = dark ? hex(h - 46, 45 * k, 21) : hex(h - 46, 85 * k, 91);
    out["--h1"] = until(h, 62 * k, 42, -1, [["#ffffff", 5.5]]);
    out["--h2"] = until(h + 18, 72 * k, 66, -1, [["#ffffff", 3]]);
    return out;
  }

  /** 像素（RGBA 一個接一個）→ 最搶眼的顏色。淡的、太黑太白的不太算；整張都灰 → 飽和度很低，整套顏色就是灰的。 */
  function hue(px) {
    var bins = [], sat = [], i, all = 0, best = 0;
    for (i = 0; i < 36; i++) { bins.push(0); sat.push(0); }
    for (i = 0; i + 3 < px.length; i += 4) {
      var r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255, hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2;
      all++;
      if (d < .06 || px[i + 3] < 128) continue;
      var h = hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4, s = d / (1 - Math.abs(2 * l - 1) + 1e-6), w = d * (1 - Math.abs(2 * l - 1) * .5), n = Math.floor(h * 6) % 36;
      bins[n] += w; sat[n] += w * Math.min(1, s);
    }
    function near(k) { return bins[(k + 35) % 36] + 2 * bins[k] + bins[(k + 1) % 36]; }
    for (i = 1; i < 36; i++) if (near(i) > near(best)) best = i;
    if (!bins[best] || !all) return { h: 210, s: 0 };
    var a = bins[(best + 35) % 36], c = bins[(best + 1) % 36], share = near(best) / all;
    return { h: Math.round((best * 10 + 5 + 10 * (c - a) / (a + bins[best] + c)) + 360) % 360, s: Math.round(Math.min(1, share * 12) * 100 * sat[best] / bins[best]) };
  }

  return { hash: hash, angle: angle, lattice: lattice, moire: moire, contrast: contrast, colors: colors, hue: hue };
});
