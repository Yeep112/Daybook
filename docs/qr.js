/* 自己畫的 QR code（不連網、不用套件）：文字 → 一格一格的黑白表。
 * 只做這個程式用得到的：位元組模式、容錯 M、版本 1–6（最多 106 個位元組，夠放一個網址）。
 * 照 ISO/IEC 18004；tests/core.test.js 用真的解碼器驗過的表（tests/fixtures/qr.json）鎖住結果。
 */
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make(); else root.DaybookQR = make();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  // 版本 → [區塊數, 每區塊的資料, 每區塊的容錯]（容錯 M；版本 1–6 每個區塊都一樣大）
  var SIZE = [null, [1, 16, 10], [1, 28, 16], [1, 44, 26], [2, 32, 18], [2, 43, 24], [4, 27, 16]];
  var EXP = [], LOG = [], i, x = 1;
  for (i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  function mul(a, b) { return a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0; }

  function utf8(text) {
    return unescape(encodeURIComponent(text)).split("").map(function (c) { return c.charCodeAt(0); });
  }

  function remainder(data, n) {
    var gen = [1], i, j;
    for (i = 0; i < n; i++) {
      var next = gen.concat(0);
      for (j = 0; j < gen.length; j++) next[j + 1] ^= mul(gen[j], EXP[i]);
      gen = next;
    }
    var rem = data.concat(new Array(n + 1).join("0").split("").map(Number));
    for (i = 0; i < data.length; i++) {
      var k = rem[i];
      if (k) for (j = 0; j < gen.length; j++) rem[i + j] ^= mul(gen[j], k);
    }
    return rem.slice(data.length);
  }

  function codewords(bytes, s) {
    var total = s[0] * s[1], bits = [], out = [], i, j;
    function put(v, n) { for (var b = n - 1; b >= 0; b--) bits.push((v >> b) & 1); }
    put(4, 4); put(bytes.length, 8);
    bytes.forEach(function (b) { put(b, 8); });
    put(0, Math.min(4, total * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    for (i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(""), 2));
    for (i = 0; out.length < total; i++) out.push(i % 2 ? 0x11 : 0xec);
    var blocks = [], ecc = [], all = [];
    for (i = 0; i < s[0]; i++) { blocks.push(out.slice(i * s[1], (i + 1) * s[1])); ecc.push(remainder(blocks[i], s[2])); }
    for (j = 0; j < s[1]; j++) for (i = 0; i < s[0]; i++) all.push(blocks[i][j]);
    for (j = 0; j < s[2]; j++) for (i = 0; i < s[0]; i++) all.push(ecc[i][j]);
    return all;
  }

  var MASK = [
    function (r, c) { return (r + c) % 2 === 0; }, function (r) { return r % 2 === 0; },
    function (r, c) { return c % 3 === 0; }, function (r, c) { return (r + c) % 3 === 0; },
    function (r, c) { return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; }, function (r, c) { return (r * c) % 2 + (r * c) % 3 === 0; },
    function (r, c) { return ((r * c) % 2 + (r * c) % 3) % 2 === 0; }, function (r, c) { return ((r + c) % 2 + (r * c) % 3) % 2 === 0; }
  ];

  function build(ver, data, mask) {
    var n = ver * 4 + 17, m = [], used = [], r, c, i;
    for (r = 0; r < n; r++) { m.push([]); used.push([]); for (c = 0; c < n; c++) { m[r].push(0); used[r].push(0); } }
    function set(r, c, v) { if (r >= 0 && c >= 0 && r < n && c < n) { m[r][c] = v ? 1 : 0; used[r][c] = 1; } }
    function finder(y, x) {
      for (var a = -1; a <= 7; a++) for (var b = -1; b <= 7; b++) {
        var d = Math.max(Math.abs(a - 3), Math.abs(b - 3));
        set(y + a, x + b, d !== 2 && d !== 4);
      }
    }
    for (i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
    if (ver > 1) for (r = -2; r <= 2; r++) for (c = -2; c <= 2; c++) set(n - 7 + r, n - 7 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
    var fmt = mask, rem = fmt;                                   // 容錯 M 的代號是 00
    for (i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    var f = ((fmt << 10) | rem) ^ 0x5412;
    function bit(k) { return (f >> k) & 1; }
    for (i = 0; i < 6; i++) set(i, 8, bit(i));
    set(7, 8, bit(6)); set(8, 8, bit(7)); set(8, 7, bit(8));
    for (i = 9; i < 15; i++) set(8, 14 - i, bit(i));
    for (i = 0; i < 8; i++) set(8, n - 1 - i, bit(i));
    for (i = 8; i < 15; i++) set(n - 15 + i, 8, bit(i));
    set(n - 8, 8, 1);
    var k = 0;
    for (var right = n - 1; right > 0; right -= 2) {
      if (right === 6) right = 5;
      for (var v = 0; v < n; v++) for (var j = 0; j < 2; j++) {
        c = right - j;
        r = ((right + 1) & 2) === 0 ? n - 1 - v : v;
        if (used[r][c]) continue;
        var on = k < data.length * 8 ? (data[k >> 3] >> (7 - (k & 7))) & 1 : 0;
        k++;
        m[r][c] = on ^ (MASK[mask](r, c) ? 1 : 0);
      }
    }
    return m;
  }

  function penalty(m) {
    var n = m.length, p = 0, dark = 0, r, c;
    function line(get) {
      var run = 1, s = "" + get(0);
      for (var i = 1; i < n; i++) {
        s += get(i);
        if (get(i) === get(i - 1)) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1;
      }
      for (var k = 0; k + 11 <= n; k++) { var t = s.substr(k, 11); if (t === "10111010000" || t === "00001011101") p += 40; }
    }
    for (r = 0; r < n; r++) {
      line(function (i) { return m[r][i]; });
      line(function (i) { return m[i][r]; });
      for (c = 0; c < n; c++) {
        dark += m[r][c];
        if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) p += 3;
      }
    }
    return p + 10 * Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n));
  }

  /** 文字 → 二維陣列（1 是黑的）；太長回傳 null。 */
  function matrix(text) {
    var bytes = utf8(text), ver = 1;
    while (ver < SIZE.length && bytes.length > SIZE[ver][0] * SIZE[ver][1] - 2) ver++;
    if (ver >= SIZE.length) return null;
    var data = codewords(bytes, SIZE[ver]), best = null, low = Infinity;
    for (var k = 0; k < 8; k++) {
      var m = build(ver, data, k), p = penalty(m);
      if (p < low) { low = p; best = m; }
    }
    return best;
  }

  /** 二維陣列 → SVG path 的 d（四周留 4 格白邊；viewBox 是 0 0 size size）。 */
  function path(m) {
    var d = "";
    m.forEach(function (row, r) { row.forEach(function (v, c) { if (v) d += "M" + (c + 4) + " " + (r + 4) + "h1v1h-1z"; }); });
    return { d: d, size: m.length + 8 };
  }

  return { matrix: matrix, path: path };
});
