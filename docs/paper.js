/* Daybook 文獻：把論文 PDF 的字讀出來，認出標題、摘要、小標、圖說，再挑出「可能是重點」的句子給人勾（v0.22.0）。
 * 全部在這台裝置上用規則做：不連網、不用 AI、不用套件。這是「挑句子」，不是理解；勾哪幾句由人決定。
 * 讀不了的：掃描的（沒有字）、上鎖的 PDF。表格和公式會變成零碎的字。
 *
 *   read(bytes, inflate)        → { card } 或 { encrypted: true } 或 { scanned: true }（node 測試用，inflate 是同步的）
 *   readFile(file)              → Promise 同上（瀏覽器；解壓縮用 DecompressionStream）
 *   card：{ title, doi, arxiv, pages, twoCol, abstract, outline: [{ level, name, p }], topics: [{ text, p }], figs: [{ num, p, text, first, parts: [{ k, text }], said }], tables,
 *           goal, method, result, concl, open, numbers: [{ text, p, nums }] }      p = 第幾頁
 *   改規則以前先加「不該變」的例子（tests/paper.test.js）；使用者的論文不能拿來當例子，自己編。
 */
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make(root);
  else root.DaybookPaper = make(root);
})(typeof self !== "undefined" ? self : this, function (root) {
  "use strict";

  var DELIM = {};
  "\x00\t\n\f\r ()<>[]{}/%".split("").forEach(function (c) { DELIM[c.charCodeAt(0)] = 1; });
  var NUM = /[+-]?(?:\d+\.?\d*|\.\d+)/y, REF = /[\x00\t\n\f\r ]+(\d+)[\x00\t\n\f\r ]+R(?![A-Za-z0-9])/y, WORD = /[^\x00\t\n\f\r ()<>\[\]{}\/%]+/y;

  function skipWs(s, i) {
    for (;;) {
      var c = s.charCodeAt(i);
      if (c === 37) { while (i < s.length && s.charCodeAt(i) !== 10 && s.charCodeAt(i) !== 13) i++; }
      else if (c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32) i++;
      else return i;
    }
  }

  function litString(s, i) {
    var out = "", depth = 1, n = s.length;
    i++;
    while (i < n) {
      var c = s[i];
      if (c === "\\") {
        var e = s[i + 1];
        if (e === "n") out += "\n"; else if (e === "r") out += "\r"; else if (e === "t") out += "\t"; else if (e === "b") out += "\b"; else if (e === "f") out += "\f";
        else if (e >= "0" && e <= "7") {
          var j = i + 1, v = 0, k = 0;
          while (k < 3 && s[j] >= "0" && s[j] <= "7") { v = v * 8 + (s.charCodeAt(j) - 48); j++; k++; }
          out += String.fromCharCode(v & 255); i = j; continue;
        } else if (e === "\r") { i += s[i + 2] === "\n" ? 3 : 2; continue; } else if (e === "\n") { i += 2; continue; }
        else out += e;
        i += 2; continue;
      }
      if (c === "(") depth++;
      else if (c === ")") { depth--; if (!depth) return [{ s: out }, i + 1]; }
      out += c; i++;
    }
    return [{ s: out }, n];
  }

  function parseValue(s, i, depth, noRef) {
    i = skipWs(s, i);
    var c = s[i], m, r;
    if (c === undefined) return [null, s.length];
    if (depth > 60) throw new Error("too deep");
    if (c === "/") {
      var j = i + 1;
      while (j < s.length && !DELIM[s.charCodeAt(j)]) j++;
      var nm = s.slice(i + 1, j);
      if (nm.indexOf("#") >= 0) nm = nm.replace(/#([0-9a-fA-F]{2})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); });
      return [{ n: nm }, j];
    }
    if (c === "(") return litString(s, i);
    if (c === "<") {
      if (s[i + 1] === "<") {
        var d = {};
        i += 2;
        for (;;) {
          i = skipWs(s, i);
          if (i >= s.length) break;
          if (s[i] === ">" && s[i + 1] === ">") { i += 2; break; }
          r = parseValue(s, i, depth + 1, noRef);
          if (r[1] <= i) { i++; continue; }
          i = r[1];
          if (!r[0] || r[0].n === undefined) continue;
          var key = r[0].n;
          r = parseValue(s, i, depth + 1, noRef);
          d[key] = r[0]; i = Math.max(r[1], i);
        }
        return [{ d: d }, i];
      }
      var e = s.indexOf(">", i);
      if (e < 0) e = s.length;
      var hex = s.slice(i + 1, e).replace(/[^0-9a-fA-F]/g, ""), out = "";
      if (hex.length % 2) hex += "0";
      for (var k = 0; k < hex.length; k += 2) out += String.fromCharCode(parseInt(hex.substr(k, 2), 16));
      return [{ s: out }, e + 1];
    }
    if (c === "[") {
      var arr = [];
      i++;
      for (;;) {
        i = skipWs(s, i);
        if (i >= s.length) break;
        if (s[i] === "]") { i++; break; }
        r = parseValue(s, i, depth + 1, noRef);
        if (r[1] <= i) { i++; continue; }
        arr.push(r[0]); i = r[1];
      }
      return [arr, i];
    }
    NUM.lastIndex = i; m = NUM.exec(s);
    if (m) {
      var end = NUM.lastIndex;
      if (!noRef && /^\d+$/.test(m[0])) { REF.lastIndex = end; var rm = REF.exec(s); if (rm) return [{ ref: +m[0] }, REF.lastIndex]; }
      if (end >= s.length || DELIM[s.charCodeAt(end)]) return [parseFloat(m[0]), end];
    }
    WORD.lastIndex = i; m = WORD.exec(s);
    if (!m) return [{ op: c }, i + 1];
    if (m[0] === "true") return [true, WORD.lastIndex];
    if (m[0] === "false") return [false, WORD.lastIndex];
    if (m[0] === "null") return [null, WORD.lastIndex];
    return [{ op: m[0] }, WORD.lastIndex];
  }

  function toBytes(str) { var b = new Uint8Array(str.length); for (var i = 0; i < str.length; i++) b[i] = str.charCodeAt(i) & 255; return b; }
  function toStr(b) { var out = "", n = b.length; for (var i = 0; i < n; i += 8192) out += String.fromCharCode.apply(null, b.subarray(i, Math.min(n, i + 8192))); return out; }

  function PDF(bytes, inflate) {
    this.s = toStr(bytes); this.inflate = inflate; this.objs = {}; this.problems = []; this.encrypted = false; this.cache = {};
    this.scan();
    if (inflate && !this.encrypted) this.expand();
  }
  PDF.prototype.res = function (v) { var n = 0; while (v && v.ref !== undefined && n++ < 20) v = this.objs[v.ref]; return v; };
  PDF.prototype.scan = function () {
    var s = this.s, re = /(\d+)[ \t\r\n]+(\d+)[ \t\r\n]+obj(?![a-z])/g, m, pos = 0, self = this;
    for (;;) {
      re.lastIndex = pos; m = re.exec(s);
      if (!m) break;
      var r;
      try { r = parseValue(s, re.lastIndex, 0); } catch (e) { pos = re.lastIndex; continue; }
      var val = r[0], i = skipWs(s, r[1]);
      if (val && val.d && s.substr(i, 6) === "stream") {
        i += 6; if (s[i] === "\r") i++; if (s[i] === "\n") i++;
        val.start = i;
        var len = val.d.Length, end = -1;
        if (typeof len === "number" && /^[\r\n ]*endstream/.test(s.substr(i + len, 14))) end = i + len;
        if (end < 0) { end = s.indexOf("endstream", i); if (end < 0) end = s.length; val.guess = end; }
        else val.end = end;
        i = end + 9;
      }
      this.objs[+m[1]] = val; pos = Math.max(i, re.lastIndex);
    }
    var tr = /trailer[\x00\t\n\f\r ]*<</g;
    while ((m = tr.exec(s))) { try { var t = parseValue(s, m.index + 7, 0)[0]; if (t && t.d && t.d.Encrypt) this.encrypted = true; } catch (e) { /* 壞掉的就算了 */ } }
    Object.keys(this.objs).forEach(function (k) { var o = self.objs[k]; if (o && o.d && o.d.Type && o.d.Type.n === "XRef" && o.d.Encrypt) self.encrypted = true; });
  };
  /** 壓在「物件串流」裡的物件拿出來（新一點的 PDF 大部分的物件都在這裡面）。 */
  PDF.prototype.expand = function () {
    var self = this;
    Object.keys(this.objs).forEach(function (k) {
      var o = self.objs[k];
      if (!(o && o.d && o.d.Type && o.d.Type.n === "ObjStm" && o.start !== undefined)) return;
      var data = self.data(o);
      if (data === null) return;
      var first = self.res(o.d.First) || 0, n = self.res(o.d.N) || 0, head = data.slice(0, first).trim().split(/\s+/);
      for (var j = 0; j + 1 < head.length && j < n * 2; j += 2) {
        var num = +head[j];
        if (self.objs[num] !== undefined) continue;
        try { self.objs[num] = parseValue(data, first + (+head[j + 1]), 0)[0]; } catch (e) { /* 跳過 */ }
      }
    });
  };
  /** 一個 stream 解開以後的內容（字串，一個字一個 byte）；解不開 → null。 */
  PDF.prototype.raw = function (o) {
    var end = o.end;
    if (end === undefined) {
      var len = this.res(o.d.Length);
      if (typeof len === "number" && o.start + len <= this.s.length) end = o.start + len;
      else { end = o.guess; if (this.s[end - 1] === "\n") end--; if (this.s[end - 1] === "\r") end--; }
    }
    return this.s.slice(o.start, end);
  };
  PDF.prototype.filters = function (o) { var f = this.res(o.d.Filter); return !f ? [] : f.n !== undefined ? [f.n] : f.map(function (x) { return x && x.n; }); };
  /** 瀏覽器：要用到的串流先一個一個解開（圖片、字型檔不解）。only："ObjStm" → 只解物件串流。 */
  PDF.prototype.fill = function (inflateAsync, only) {
    var self = this, skip = {}, todo = [];
    Object.keys(this.objs).forEach(function (k) { var d = self.objs[k] && self.objs[k].d; if (d) ["FontFile2", "FontFile3"].forEach(function (n) { if (d[n] && d[n].ref !== undefined) skip[d[n].ref] = 1; }); });
    Object.keys(this.objs).forEach(function (k) {
      var o = self.objs[k], d = o && o.d;
      if (!d || o.start === undefined || o.pre !== undefined || o.text !== undefined || skip[k]) return;
      var type = d.Type && d.Type.n, subt = d.Subtype && d.Subtype.n, fs = self.filters(o);
      if (fs[0] !== "FlateDecode" && fs[0] !== "Fl") return;
      if (only ? type !== only : (type === "ObjStm" || type === "XRef" || type === "Metadata" || type === "EmbeddedFile" || subt === "Image")) return;
      todo.push(o);
    });
    return todo.reduce(function (before, o) {
      return before.then(function () {
        var raw = self.raw(o);
        if (raw.length > 12e6) return null;
        return inflateAsync(toBytes(raw)).then(function (out) { o.pre = toStr(out); }, function () { self.problems.push("inflate"); });
      });
    }, Promise.resolve());
  };
  PDF.prototype.data = function (o) {
    if (!o || o.start === undefined) return null;
    if (o.text !== undefined) return o.text;
    var raw = this.raw(o), fs = this.filters(o);
    try {
      for (var i = 0; i < fs.length; i++) {
        if ((fs[i] === "FlateDecode" || fs[i] === "Fl") && i === 0 && o.pre !== undefined) raw = o.pre;
        else if (fs[i] === "FlateDecode" || fs[i] === "Fl") raw = toStr(this.inflate(toBytes(raw)));
        else if (fs[i] === "ASCII85Decode" || fs[i] === "A85") raw = a85(raw);
        else if (fs[i] === "ASCIIHexDecode") raw = parseValue("<" + raw.replace(/>[\s\S]*$/, "") + ">", 0, 0)[0].s;
        else { this.problems.push("filter " + fs[i]); raw = null; break; }
      }
    } catch (e) { this.problems.push("inflate"); raw = null; }
    o.text = raw;
    return raw;
  };
  function a85(s) {
    var out = "", grp = [], i, c;
    s = s.replace(/\s/g, "").replace(/^<~/, "").replace(/~>[\s\S]*$/, "");
    for (i = 0; i < s.length; i++) {
      c = s.charCodeAt(i);
      if (c === 122 && !grp.length) { out += "\0\0\0\0"; continue; }
      grp.push(c - 33);
      if (grp.length === 5) { var v = ((((grp[0] * 85 + grp[1]) * 85 + grp[2]) * 85 + grp[3]) * 85 + grp[4]); out += String.fromCharCode((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); grp = []; }
    }
    if (grp.length > 1) { var n = grp.length; while (grp.length < 5) grp.push(84); var w = ((((grp[0] * 85 + grp[1]) * 85 + grp[2]) * 85 + grp[3]) * 85 + grp[4]); out += String.fromCharCode((w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255).slice(0, n - 1); }
    return out;
  }
  PDF.prototype.pageList = function () {
    var out = [], self = this, cat = null, seen = {};
    Object.keys(this.objs).forEach(function (k) { var o = self.objs[k]; if (o && o.d && o.d.Type && o.d.Type.n === "Catalog" && o.d.Pages) cat = o; });
    function walk(node, inh, depth) {
      if (node && node.ref !== undefined) { if (seen[node.ref]) return; seen[node.ref] = 1; }
      node = self.res(node);
      if (!node || !node.d || depth > 60) return;
      var d = node.d, cur = { Resources: d.Resources || inh.Resources, MediaBox: d.MediaBox || inh.MediaBox, Rotate: d.Rotate !== undefined ? d.Rotate : inh.Rotate };
      var kids = self.res(d.Kids);
      if (kids && kids.length !== undefined && !(d.Type && d.Type.n === "Page")) kids.forEach(function (k) { walk(k, cur, depth + 1); });
      else out.push({ d: d, Resources: cur.Resources, MediaBox: cur.MediaBox, Rotate: cur.Rotate });
    }
    if (cat) walk(cat.d.Pages, {}, 0);
    if (!out.length) Object.keys(this.objs).map(Number).sort(function (a, b) { return a - b; }).forEach(function (k) { var o = self.objs[k]; if (o && o.d && o.d.Type && o.d.Type.n === "Page") out.push({ d: o.d, Resources: o.d.Resources, MediaBox: o.d.MediaBox }); });
    return out;
  };

  // ------------------------------------------------------------------ 字型：這個碼是哪個字、多寬
  var GLYPH = (function () {
    var g = {}, i, ascii = "space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at".split(" ");
    for (i = 0; i < ascii.length; i++) g[ascii[i]] = String.fromCharCode(32 + i);
    "bracketleft backslash bracketright asciicircum underscore grave".split(" ").forEach(function (n, k) { g[n] = String.fromCharCode(91 + k); });
    "braceleft bar braceright asciitilde".split(" ").forEach(function (n, k) { g[n] = String.fromCharCode(123 + k); });
    for (i = 0; i < 26; i++) { g[String.fromCharCode(65 + i)] = String.fromCharCode(65 + i); g[String.fromCharCode(97 + i)] = String.fromCharCode(97 + i); }
    var more = "quoteright 2019 quoteleft 2018 quotedblleft 201C quotedblright 201D quotedblbase 201E quotesinglbase 201A endash 2013 emdash 2014 bullet 2022 ellipsis 2026 dagger 2020 daggerdbl 2021 minus 2212 multiply D7 divide F7 plusminus B1 minusplus 2213 degree B0 mu 3BC periodcentered B7 dotaccent 2D9 section A7 paragraph B6 copyright A9 registered AE trademark 2122 germandbls DF ae E6 oe 153 oslash F8 AE C6 OE 152 Oslash D8 dotlessi 131 dotlessj 237 acute B4 dieresis A8 circumflex 2C6 tilde 2DC macron AF breve 2D8 caron 2C7 ring 2DA cedilla B8 hungarumlaut 2DD ogonek 2DB lessequal 2264 greaterequal 2265 notequal 2260 approxequal 2248 similar 223C similarequal 2243 equivalence 2261 proportional 221D infinity 221E partialdiff 2202 nabla 2207 gradient 2207 integral 222B summation 2211 product 220F radical 221A element 2208 arrowright 2192 arrowleft 2190 arrowup 2191 arrowdown 2193 arrowboth 2194 arrowdblright 21D2 arrowdblleft 21D0 arrowdblboth 21D4 mapsto 21A6 prime 2032 asteriskmath 2217 angbracketleft 27E8 angbracketright 27E9 angleleft 27E8 angleright 27E9 bardbl 2016 lessmuch 226A greatermuch 226B circlemultiply 2297 circleplus 2295 circledot 2299 universal 2200 existential 2203 logicalnot AC logicaland 2227 logicalor 2228 emptyset 2205 union 222A intersection 2229 propersubset 2282 propersuperset 2283 reflexsubset 2286 reflexsuperset 2287 perpendicular 22A5 star 22C6 openbullet 25E6 exclamdown A1 questiondown BF guillemotleft AB guillemotright BB guilsinglleft 2039 guilsinglright 203A sterling A3 yen A5 Euro 20AC cent A2 currency A4 brokenbar A6 ordfeminine AA ordmasculine BA onesuperior B9 twosuperior B2 threesuperior B3 onequarter BC onehalf BD threequarters BE fraction 2044 florin 192 perthousand 2030 lozenge 25CA Lslash 141 lslash 142 Scaron 160 scaron 161 Zcaron 17D zcaron 17E Ydieresis 178 thorn FE Thorn DE eth F0 Eth D0 nbspace A0 sfthyphen AD aleph 2135 Rfractur 211C Ifractur 2111 weierstrass 2118 triangle 25B3 angle 2220 therefore 2234 dotmath 22C5 congruent 2245 notelement 2209 suchthat 220B alpha 3B1 beta 3B2 gamma 3B3 delta 3B4 epsilon 3B5 zeta 3B6 eta 3B7 theta 3B8 iota 3B9 kappa 3BA lambda 3BB nu 3BD xi 3BE omicron 3BF pi 3C0 rho 3C1 sigma 3C3 tau 3C4 upsilon 3C5 phi 3C6 chi 3C7 psi 3C8 omega 3C9 epsilon1 3B5 theta1 3D1 pi1 3D6 omega1 3D6 rho1 3F1 sigma1 3C2 phi1 3D5 Alpha 391 Beta 392 Gamma 393 Delta 394 Epsilon 395 Zeta 396 Eta 397 Theta 398 Iota 399 Kappa 39A Lambda 39B Mu 39C Nu 39D Xi 39E Omicron 39F Pi 3A0 Rho 3A1 Sigma 3A3 Tau 3A4 Upsilon 3A5 Phi 3A6 Chi 3A7 Psi 3A8 Omega 3A9".split(" ");
    for (i = 0; i + 1 < more.length; i += 2) g[more[i]] = String.fromCharCode(parseInt(more[i + 1], 16));
    g.fi = "fi"; g.fl = "fl"; g.ff = "ff"; g.ffi = "ffi"; g.ffl = "ffl"; g.suppress = ""; g[".notdef"] = "";
    var acc = { acute: "\u0301", grave: "\u0300", circumflex: "\u0302", dieresis: "\u0308", tilde: "\u0303", ring: "\u030a", cedilla: "\u0327", caron: "\u030c", macron: "\u0304", breve: "\u0306" };
    "AEIOUYCNSZaeiouycnsz".split("").forEach(function (b) { Object.keys(acc).forEach(function (a) { if (!g[b + a]) g[b + a] = (b + acc[a]).normalize("NFC"); }); });
    return g;
  })();
  function glyph(name) {
    if (GLYPH[name] !== undefined) return GLYPH[name];
    var m = /^uni([0-9A-Fa-f]{4})/.exec(name) || /^u([0-9A-Fa-f]{4,6})$/.exec(name);
    if (m) return String.fromCodePoint(parseInt(m[1], 16));
    var base = name.replace(/\.[a-z0-9]+$/i, "").replace(/(small|oldstyle|inferior|superior)$/, "");
    if (base !== name && base) return glyph(base);
    m = /^[a-zA-Z](\d+)$/.exec(name);                                     // g23、c45：沒有意義的名字
    return m ? null : null;
  }
  var WIN = "\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u008D\u017D\u008F\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u009D\u017E\u0178";
  var MAC = "\u00C4\u00C5\u00C7\u00C9\u00D1\u00D6\u00DC\u00E1\u00E0\u00E2\u00E4\u00E3\u00E5\u00E7\u00E9\u00E8\u00EA\u00EB\u00ED\u00EC\u00EE\u00EF\u00F1\u00F3\u00F2\u00F4\u00F6\u00F5\u00FA\u00F9\u00FB\u00FC\u2020\u00B0\u00A2\u00A3\u00A7\u2022\u00B6\u00DF\u00AE\u00A9\u2122\u00B4\u00A8\u2260\u00C6\u00D8\u221E\u00B1\u2264\u2265\u00A5\u00B5\u2202\u2211\u220F\u03C0\u222B\u00AA\u00BA\u03A9\u00E6\u00F8\u00BF\u00A1\u00AC\u221A\u0192\u2248\u2206\u00AB\u00BB\u2026\u00A0\u00C0\u00C3\u00D5\u0152\u0153\u2013\u2014\u201C\u201D\u2018\u2019\u00F7\u25CA\u00FF\u0178\u2044\u20AC\u2039\u203A\uFB01\uFB02\u2021\u00B7\u201A\u201E\u2030\u00C2\u00CA\u00C1\u00CB\u00C8\u00CD\u00CE\u00CF\u00CC\u00D3\u00D4\uF8FF\u00D2\u00DA\u00DB\u00D9\u0131\u02C6\u02DC\u00AF\u02D8\u02D9\u02DA\u00B8\u02DD\u02DB\u02C7";
  var STD = { 39: "\u2019", 96: "\u2018", 161: "\u00A1", 162: "\u00A2", 163: "\u00A3", 164: "\u2044", 165: "\u00A5", 166: "\u0192", 167: "\u00A7", 168: "\u00A4", 169: "'", 170: "\u201C", 171: "\u00AB", 172: "\u2039", 173: "\u203A", 174: "fi", 175: "fl", 177: "\u2013", 178: "\u2020", 179: "\u2021", 180: "\u00B7", 182: "\u00B6", 183: "\u2022", 184: "\u201A", 185: "\u201E", 186: "\u201D", 187: "\u00BB", 188: "\u2026", 189: "\u2030", 191: "\u00BF", 208: "\u2014", 225: "\u00C6", 241: "\u00E6", 245: "\u0131", 248: "\u0142", 249: "\u00F8", 250: "\u0153", 251: "\u00DF" };
  function baseEnc(name) {
    var t = [], i;
    for (i = 0; i < 256; i++) t[i] = i >= 32 && i < 127 ? String.fromCharCode(i) : i >= 160 ? String.fromCharCode(i) : "";
    if (name === "MacRomanEncoding") for (i = 128; i < 256; i++) t[i] = MAC[i - 128] || "";
    else if (name === "StandardEncoding" || name === "std") { for (i = 128; i < 256; i++) t[i] = ""; Object.keys(STD).forEach(function (k) { t[+k] = STD[k]; }); }
    else for (i = 128; i < 160; i++) t[i] = WIN[i - 128];
    return t;
  }
  function utf16(hex) {
    var o = "", i;
    hex = hex.replace(/\s/g, "");
    if (hex.length <= 2) return String.fromCharCode(parseInt(hex || "0", 16));
    for (i = 0; i + 3 < hex.length; i += 4) o += String.fromCharCode(parseInt(hex.substr(i, 4), 16));
    return o;
  }
  function parseCMap(str) {
    var map = {}, two = false, m, mm, re;
    re = /begincodespacerange([\s\S]*?)endcodespacerange/g;
    while ((m = re.exec(str))) { mm = /<([0-9a-fA-F]+)>/.exec(m[1]); if (mm && mm[1].length > 2) two = true; }
    re = /beginbfchar([\s\S]*?)endbfchar/g;
    while ((m = re.exec(str))) { var p = /<([0-9a-fA-F\s]+)>\s*<([0-9a-fA-F\s]*)>/g; while ((mm = p.exec(m[1]))) map[parseInt(mm[1].replace(/\s/g, ""), 16)] = utf16(mm[2]); }
    re = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((m = re.exec(str))) {
      var q = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F\s]*)>|\[([^\]]*)\])/g;
      while ((mm = q.exec(m[1]))) {
        var a = parseInt(mm[1], 16), b = parseInt(mm[2], 16), k;
        if (b - a > 70000) continue;
        if (mm[4] !== undefined) { var items = mm[4].match(/<[0-9a-fA-F\s]*>/g) || []; for (k = 0; k < items.length && a + k <= b; k++) map[a + k] = utf16(items[k].slice(1, -1)); }
        else { var base = utf16(mm[3]), head = base.slice(0, -1), last = base.charCodeAt(base.length - 1); for (k = 0; a + k <= b; k++) map[a + k] = head + String.fromCharCode(last + k); }
      }
    }
    return { map: map, two: two };
  }
  function Font(pdf, fo) {
    var d = (fo && fo.d) || {}, self = this, sub = d.Subtype && d.Subtype.n, i, w;
    this.name = ((pdf.res(d.BaseFont) || {}).n || "").replace(/^[A-Z]{6}\+/, "");
    this.two = false; this.map = null; this.enc = null; this.widths = {}; this.dw = 0.5; this.unknown = 0;
    var fd = pdf.res(d.FontDescriptor);
    if (sub === "Type0") {
      this.two = true;
      var desc = pdf.res((pdf.res(d.DescendantFonts) || [])[0]);
      if (desc && desc.d) {
        fd = pdf.res(desc.d.FontDescriptor);
        var dwv = pdf.res(desc.d.DW); this.dw = (typeof dwv === "number" ? dwv : 1000) / 1000;
        var W = pdf.res(desc.d.W) || [];
        for (i = 0; i < W.length;) {
          var c0 = pdf.res(W[i]), nx = pdf.res(W[i + 1]);
          if (nx && nx.length !== undefined) { for (w = 0; w < nx.length; w++) this.widths[c0 + w] = pdf.res(nx[w]) / 1000; i += 2; }
          else { var wv = pdf.res(W[i + 2]) / 1000; if (nx - c0 < 70000) for (w = c0; w <= nx; w++) this.widths[w] = wv; i += 3; }
        }
      }
    } else {
      var fc = pdf.res(d.FirstChar) || 0, ws = pdf.res(d.Widths) || [], scale = 0.001;
      if (sub === "Type3") { var fm = pdf.res(d.FontMatrix); scale = fm && fm.length ? Math.abs(pdf.res(fm[0])) : 0.001; }
      for (i = 0; i < ws.length; i++) { w = pdf.res(ws[i]); if (typeof w === "number") this.widths[fc + i] = w * scale; }
    }
    var flags = fd && fd.d ? pdf.res(fd.d.Flags) || 0 : 0, fw = fd && fd.d ? pdf.res(fd.d.FontWeight) || 0 : 0;
    var stem = fd && fd.d ? pdf.res(fd.d.StemV) || 0 : 0;
    this.bold = /Bold|Bd(?![a-z])|CMBX|CMSSBX|SFBX|SFSX|Black|Heavy|Semibold|Demi|Medi|-B$|\.B$|TB$/i.test(this.name) || fw >= 600 || !!(flags & 262144) || stem >= 125;
    this.italic = /Ital|Obli|-It$|CMTI|CMSL|SFTI|RegularItalic|-I$/i.test(this.name);
    var tu = pdf.res(d.ToUnicode);
    if (tu && tu.start !== undefined) { var cm = parseCMap(pdf.data(tu) || ""); this.map = cm.map; if (cm.two && sub === "Type0") this.two = true; if (sub !== "Type0") this.two = false; }
    if (sub !== "Type0") {
      var enc = pdf.res(d.Encoding), table = null;
      if (enc && enc.n) table = baseEnc(enc.n);
      else if (enc && enc.d) {
        var be = pdf.res(enc.d.BaseEncoding);
        table = baseEnc(be && be.n ? be.n : (flags & 4) ? "none" : "std");
        var diff = pdf.res(enc.d.Differences) || [], code = 0;
        diff.forEach(function (x) { x = pdf.res(x); if (typeof x === "number") code = x; else if (x && x.n !== undefined) { var g = glyph(x.n); if (g !== null) table[code] = g; else if (!self.map) table[code] = "\uFFFD"; code++; } });
      }
      if (!table && fd && fd.d && fd.d.FontFile && !this.map) {                 // Type 1 字型自己帶的編碼（TeX 的數學字）
        var ff = pdf.res(fd.d.FontFile), src = pdf.data(ff), l1 = ff && pdf.res(ff.d.Length1);
        if (src) {
          table = []; for (i = 0; i < 256; i++) table[i] = "";
          var head = src.slice(0, typeof l1 === "number" ? l1 : 6000), re = /dup\s+(\d+)\s*\/([^\s\/]+)\s+put/g, mm, got = 0;
          while ((mm = re.exec(head))) { var gg = glyph(mm[2]); table[+mm[1]] = gg === null ? "\uFFFD" : gg; got++; }
          if (!got) table = /StandardEncoding\s+def/.test(head) ? baseEnc("std") : null;
        }
      }
      this.enc = table || baseEnc(/Symbol|ZapfDingbats/.test(this.name) ? "none" : "std");
      if (/^Symbol/.test(this.name) && !this.map && !table) this.symbol = true;
    }
  }
  Font.prototype.each = function (raw, fn) {
    var i, code, ch, n = raw.length, step = this.two ? 2 : 1;
    for (i = 0; i + step <= n; i += step) {
      code = step === 2 ? (raw.charCodeAt(i) << 8) | raw.charCodeAt(i + 1) : raw.charCodeAt(i);
      ch = this.map && this.map[code] !== undefined ? this.map[code] : this.enc ? this.enc[code] : undefined;
      if (ch === undefined) { ch = "\uFFFD"; }
      var w = this.widths[code];
      fn(ch, w === undefined ? this.dw : w, step === 1 && code === 32);
    }
  };

  // ------------------------------------------------------------------ 一頁的內容：每一段字在哪裡
  function mul(m, n) { return [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]]; }
  function num(v) { return typeof v === "number" ? v : 0; }
  function runContent(pdf, str, resources, ctm0, out, depth, limit) {
    var res = pdf.res(resources), rd = (res && res.d) || {}, fontDict = pdf.res(rd.Font), xo = pdf.res(rd.XObject);
    var gs = { ctm: ctm0, font: null, size: 0, tc: 0, tw: 0, th: 1, tl: 0, rise: 0 }, stack = [], ops = [], i = 0, n = str.length, tm = [1, 0, 0, 1, 0, 0], tlm = tm, r, t0 = Date.now();
    function font(name) {
      var ref = fontDict && fontDict.d ? fontDict.d[name] : null, key = ref && ref.ref !== undefined ? "f" + ref.ref : null;
      if (key && pdf.cache[key]) return pdf.cache[key];
      var f = new Font(pdf, pdf.res(ref));
      if (key) pdf.cache[key] = f;
      return f;
    }
    function show(raw) {
      if (!gs.font || raw === undefined) return;
      var M = mul(tm, gs.ctm), sx = Math.sqrt(M[0] * M[0] + M[1] * M[1]), sy = Math.sqrt(M[2] * M[2] + M[3] * M[3]), text = "", adv = 0;
      gs.font.each(raw, function (ch, w, sp) { text += ch; adv += (w * gs.size + gs.tc + (sp ? gs.tw : 0)) * gs.th; });
      if (text) out.push({ x: M[4] + gs.rise * M[2], y: M[5] + gs.rise * M[3], x1: M[4] + adv * M[0], y1: M[5] + adv * M[1], size: Math.abs(gs.size) * sy, text: text, sp: gs.tc > 0.18 * Math.abs(gs.size), wide: text.length > 1 && text.length <= 4 && gs.tc > 0.18 * Math.abs(gs.size), bold: gs.font.bold, it: gs.font.italic, rot: Math.abs(M[1]) > Math.abs(M[0]) * 0.3, f: gs.font.name });
      tm = mul([1, 0, 0, 1, adv, 0], tm);
    }
    while (i < n) {
      i = skipWs(str, i);
      if (i >= n) break;
      try { r = parseValue(str, i, 0, true); } catch (e) { break; }
      if (r[1] <= i) { i++; continue; }
      i = r[1];
      var v = r[0];
      if (!v || v.op === undefined) { ops.push(v); if (ops.length > 400) ops.shift(); continue; }
      var a = ops, o = v.op;
      ops = [];
      if (o === "Tj") show(a[0] && a[0].s);
      else if (o === "TJ") { (a[0] || []).forEach(function (x) { if (typeof x === "number") tm = mul([1, 0, 0, 1, -x / 1000 * gs.size * gs.th, 0], tm); else if (x && x.s !== undefined) show(x.s); }); }
      else if (o === "Td") { tlm = mul([1, 0, 0, 1, num(a[0]), num(a[1])], tlm); tm = tlm; }
      else if (o === "TD") { gs.tl = -num(a[1]); tlm = mul([1, 0, 0, 1, num(a[0]), num(a[1])], tlm); tm = tlm; }
      else if (o === "Tm") { tm = tlm = [num(a[0]), num(a[1]), num(a[2]), num(a[3]), num(a[4]), num(a[5])]; }
      else if (o === "T*") { tlm = mul([1, 0, 0, 1, 0, -gs.tl], tlm); tm = tlm; }
      else if (o === "'") { tlm = mul([1, 0, 0, 1, 0, -gs.tl], tlm); tm = tlm; show(a[0] && a[0].s); }
      else if (o === "\"") { gs.tw = num(a[0]); gs.tc = num(a[1]); tlm = mul([1, 0, 0, 1, 0, -gs.tl], tlm); tm = tlm; show(a[2] && a[2].s); }
      else if (o === "Tf") { gs.font = a[0] && a[0].n !== undefined ? font(a[0].n) : gs.font; gs.size = num(a[1]); }
      else if (o === "BT") { tm = tlm = [1, 0, 0, 1, 0, 0]; }
      else if (o === "TL") gs.tl = num(a[0]);
      else if (o === "Tc") gs.tc = num(a[0]);
      else if (o === "Tw") gs.tw = num(a[0]);
      else if (o === "Tz") gs.th = num(a[0]) / 100;
      else if (o === "Ts") gs.rise = num(a[0]);
      else if (o === "q") stack.push({ ctm: gs.ctm, font: gs.font, size: gs.size, tc: gs.tc, tw: gs.tw, th: gs.th, tl: gs.tl, rise: gs.rise });
      else if (o === "Q") { if (stack.length) gs = stack.pop(); }
      else if (o === "cm") gs.ctm = mul([num(a[0]), num(a[1]), num(a[2]), num(a[3]), num(a[4]), num(a[5])], gs.ctm);
      else if (o === "Do" && depth < 4 && a[0] && a[0].n !== undefined && xo && xo.d) {
        var x = pdf.res(xo.d[a[0].n]);
        if (x && x.d && x.d.Subtype && x.d.Subtype.n === "Form") {
          var body = pdf.data(x), mx = pdf.res(x.d.Matrix);
          if (body) runContent(pdf, body, x.d.Resources || resources, mx && mx.length === 6 ? mul(mx.map(function (q) { return num(pdf.res(q)); }), gs.ctm) : gs.ctm, out, depth + 1, limit);
        }
      } else if (o === "BI") { var e = /[\x00\t\n\f\r ]EI(?=[\x00\t\n\f\r ]|$)/g; e.lastIndex = i; var mm = e.exec(str); i = mm ? e.lastIndex : n; }
      if (out.length > limit || Date.now() - t0 > 8000) break;
    }
  }

  function pagesOf(pdf) {
    var out = { encrypted: pdf.encrypted, pages: [], problems: pdf.problems };
    if (pdf.encrypted) return out;
    pdf.pageList().forEach(function (pg) {
      var box = (pdf.res(pg.MediaBox) || [0, 0, 612, 792]).map(function (v) { return num(pdf.res(v)); }), chunks = [];
      var c = pdf.res(pg.d.Contents), parts = !c ? [] : c.length !== undefined ? c : [pg.d.Contents], str = "";
      parts.forEach(function (p) { var t = pdf.data(pdf.res(p)); if (t) str += t + "\n"; });
      try { runContent(pdf, str, pg.Resources, [1, 0, 0, 1, -box[0], -box[1]], chunks, 0, 60000); } catch (e) { pdf.problems.push("content " + e.message); }
      out.pages.push({ w: box[2] - box[0], h: box[3] - box[1], chunks: chunks });
    });
    return out;
  }

  function tidy(t) {
    return t.replace(/\uFB01/g, "fi").replace(/\uFB02/g, "fl").replace(/\uFB00/g, "ff").replace(/\uFB03/g, "ffi").replace(/\uFB04/g, "ffl")
      .replace(/[\u00A0\u2002-\u200A]/g, " ").replace(/\u00AD/g, "").replace(/[\u25E6\u2218]\s?C\b/g, "\u00B0C").replace(/\u2206/g, "\u0394").replace(/[\u0000-\u0008\u000B-\u001F]/g, "");
  }
  var SUP = { "0": "\u2070", "1": "\u00B9", "2": "\u00B2", "3": "\u00B3", "4": "\u2074", "5": "\u2075", "6": "\u2076", "7": "\u2077", "8": "\u2078", "9": "\u2079", "-": "\u207B", "\u2212": "\u207B", "+": "\u207A" };
  function median(a) { if (!a.length) return 0; var b = a.slice().sort(function (x, y) { return x - y; }); return b[b.length >> 1]; }

  /** 一列裡的字接起來：隔得夠開才加空白；上標的引用編號拿掉、次方換成上標字。 */
  function joinRow(items, size, baseY) {
    var text = "", prev = null, prevSp = false, lead = "", leadOpen = true, allBold = true, chars = 0, boldChars = 0;
    items.sort(function (a, b) { return a.x - b.x; });
    // 有的排版每個字母各放一次、字距設得很大再一個一個拉回來，只有「前一個字的最後一個字母＋下一個字的第一個字母」放在一起、留著那個字距當空格：
    // 這一列大多是單一個字母的小塊時，兩三個字母一塊的中間補空格，不然整行的字會黏在一起（v0.30.0）
    var ones = 0, wides = 0;
    items.forEach(function (c) { if (c.text.length === 1) ones++; if (c.wide) wides++; });
    var spread = wides > 0 && ones >= items.length * 0.6;
    // 同一種排法的另一個樣子：字和字中間「沒有拉回來」（下一塊剛好接在上一塊的尾巴，平常是往回疊一點）也是空格（v0.32.0）
    var back = [], usual = null;
    items.forEach(function (c, k) { if (k && c.sp && items[k - 1].sp && items[k - 1].text.length === 1 && c.x - items[k - 1].x1 < 0) back.push(c.x - items[k - 1].x1); });
    if (back.length >= 4) usual = median(back);
    items.forEach(function (c) {
      var t = tidy(spread && c.wide ? c.text.split("").join(" ") : c.text), gap = prev === null ? 0 : c.x - prev;
      if (!t) return;
      var sup = c.size < size * 0.82 && c.y > baseY + size * 0.18;
      if (sup && /^[\d,\u2013\u2212\-+\s\[\]]+$/.test(t)) {
        var before = /(\S*)\s*$/.exec(text)[1];
        if (/^[\u2212\-+]?\d+$/.test(t.trim()) && (/\d$/.test(before) || /^[A-Za-z\u00B5\u03BC\u03A9]{1,3}$/.test(before.replace(/^.*[\s\/(]/, "")))) t = t.trim().split("").map(function (d) { return SUP[d] || d; }).join("");
        else { prev = Math.max(prev === null ? c.x1 : prev, c.x1); return; }                     // 引用編號
      }
      if (text && usual !== null && c.sp && prevSp && gap <= 0.15 * size && gap - usual > 0.6 * -usual && !/\s$/.test(text) && !/^\s/.test(t)) text += " ";
      if (text && gap > 0.15 * Math.min(size, c.size || size) && !/\s$/.test(text) && !/^\s/.test(t)) text += " ";
      text += t;
      prev = prev === null ? c.x1 : Math.max(prev, c.x1);
      prevSp = !!c.sp;
      var n = t.replace(/\s/g, "").length;
      chars += n; if (c.bold) boldChars += n; else allBold = false;
      if (leadOpen) { if (c.bold) lead = text; else leadOpen = false; }
    });
    text = text.replace(/\s+/g, " ").trim();
    return { text: text, bold: chars > 0 && boldChars >= chars * 0.9, lead: allBold ? "" : lead.replace(/\s+/g, " ").trim() };
  }

  function pageLines(page, pno, force) {
    var W = page.w, cs = page.chunks.filter(function (c) { return !c.rot && c.size > 2 && c.text.replace(/[\s\uFFFD]/g, "") !== "" && c.x1 > -20 && c.x < W + 20 && c.y > -20 && c.y < page.h + 20; });
    // 圖上的分圖標籤有時是一塊字拉得很開（「A　　　　B」一塊、寬三百多點）：照寬度算會跨過欄間，把整頁的順序切斷。只留開頭那一小段的位置（v0.30.0）
    cs = cs.map(function (c) {
      var n = c.text.replace(/\s/g, "").length;
      if (n > 6 || c.x1 - c.x <= Math.max(3, n) * c.size * 2.5) return c;
      var d = {}, k; for (k in c) d[k] = c[k];
      d.x1 = c.x + n * c.size * 0.6;
      return d;
    });
    cs.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var rows = [], i, j;
    cs.forEach(function (c) {
      var best = null, bd = 1e9;
      for (j = rows.length - 1; j >= 0 && j >= rows.length - 12; j--) {
        var r = rows[j], dy = Math.abs(r.y - c.y);
        if (dy <= 0.45 * Math.max(r.size, c.size) && dy < bd) { best = r; bd = dy; }
      }
      if (!best) { rows.push({ y: c.y, size: c.size, items: [c] }); return; }
      best.items.push(c);
      if (c.size > best.size * 1.05 && c.text.trim().length > 1) { best.size = c.size; best.y = c.y; }
    });
    rows.forEach(function (r) {                                              // 這一列主要的字級和基線
      var by = {}, bestK = null;
      r.items.forEach(function (c) { var k = Math.round(c.size * 4) / 4; by[k] = (by[k] || 0) + c.text.length; });
      Object.keys(by).forEach(function (k) { if (bestK === null || by[k] > by[bestK]) bestK = k; });
      r.size = +bestK;
      r.y = median(r.items.filter(function (c) { return Math.abs(c.size - r.size) < 0.3; }).map(function (c) { return c.y; }));
      r.items.sort(function (a, b) { return a.x - b.x; });
    });
    rows.sort(function (a, b) { return b.y - a.y; });
    // 欄和欄中間的空白在哪
    var bin = 2, nb = Math.ceil(W / bin) + 2, cov = new Uint16Array(nb), gx = null, forced = force ? [].concat(force) : [], bothN = forced.map(function () { return 0; });
    rows.forEach(function (r) {
      var mark = new Uint8Array(nb), prevEnd = null;
      r.items.forEach(function (c) {
        var a = Math.max(0, Math.floor(c.x / bin)), b = Math.min(nb - 1, Math.floor(c.x1 / bin));
        if (prevEnd !== null && c.x - prevEnd < 1.0 * r.size && c.x > prevEnd) a = Math.max(0, Math.floor(prevEnd / bin));
        for (var k = a; k <= b; k++) mark[k] = 1;
        prevEnd = prevEnd === null ? c.x1 : Math.max(prevEnd, c.x1);
      });
      for (var k = 0; k < nb; k++) cov[k] += mark[k];
      forced.forEach(function (fx, fi) {                                     // 這一列有沒有跨過別頁的欄間；沒跨過而且兩邊都有字 = 分欄的一列
        var fb = Math.min(nb - 1, Math.floor(fx / bin));
        if (mark[fb] || mark[Math.max(0, fb - 1)] || mark[Math.min(nb - 1, fb + 1)]) return;
        if (r.items.some(function (c) { return c.x1 < fx; }) && r.items.some(function (c) { return c.x > fx; })) bothN[fi]++;
      });
    });
    var L = 0, R = nb - 1, need = Math.max(3, rows.length * 0.08), gxs = [];
    while (L < nb && cov[L] < need) L++;
    while (R > L && cov[R] < need) R--;
    /** 在文字寬度的 from～to 之間找最長的一段空白（每一行都沒有字的地方）→ 中間的 x；沒有 → null */
    function gutter(from, to, thr) {
      var run = 0, bestRun = 0, bestEnd = -1, span = R - L;
      for (var q = L + Math.round(span * from); q <= L + Math.round(span * to); q++) { if (cov[q] <= thr) { run++; if (run > bestRun) { bestRun = run; bestEnd = q; } } else run = 0; }
      return bestRun >= 3 ? (bestEnd - bestRun / 2 + 0.5) * bin : null;
    }
    function band(from, to) { var span = R - L; return median(Array.prototype.slice.call(cov, L + Math.round(span * from), L + Math.round(span * to))); }
    if (R - L > 60) {
      var mL = band(0.08, 0.36), mR = band(0.64, 0.92);
      if (Math.min(mL, mR) >= 6) gx = gutter(0.36, 0.64, 0.45 * Math.min(mL, mR));
      var rel = gx === null ? 0.5 : (gx / bin - L) / (R - L);
      if (gx === null || rel < 0.43 || rel > 0.57) {                         // 中間沒有欄間，或找到的偏一邊（其實是三欄裡的其中一條）：看是不是一頁三欄（v0.29.0）
        var was = gx;
        gx = null;
        var lo = Math.min(band(0.05, 0.28), band(0.40, 0.60), band(0.72, 0.95));
        if (lo >= 6) { var g1 = gutter(0.27, 0.42, 0.45 * lo), g2 = gutter(0.58, 0.73, 0.45 * lo); if (g1 !== null && g2 !== null) gxs = [g1, g2]; }
        if (!gxs.length) gx = was;
      }
    }
    // 字很少的一頁（最後一頁、參考文獻）自己看不出有兩欄：別頁的欄在這裡也分得開，就照別頁的分
    // 第一頁常常上半是整頁寬（標題、單位、摘要）、下半才分兩欄：整頁看不出欄間，但有夠多列是「兩邊都有字、中間空著」，也照別頁的分
    // 三欄也一樣（v0.30.0）：圖佔了大半頁、刻度的數字剛好落在欄間的那一頁，自己看不出三欄
    if (gx === null && !gxs.length && forced.length && rows.length && forced.every(function (fx, fi) { return cov[Math.min(nb - 1, Math.floor(fx / bin))] <= rows.length * 0.2 || bothN[fi] >= 8; })) { if (forced.length === 1) gx = forced[0]; else gxs = forced.slice(); }
    if (gx !== null) gxs = [gx];
    function group(list) {
      var rs = [];
      list.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
      list.forEach(function (c) {
        var best = null, bd = 1e9;
        for (var q = rs.length - 1; q >= 0 && q >= rs.length - 10; q--) {
          var r = rs[q], dy = Math.abs(r.y - c.y);
          if (dy <= 0.45 * Math.max(r.size, c.size) && dy < bd) { best = r; bd = dy; }
        }
        if (!best) { rs.push({ y: c.y, size: c.size, items: [c] }); return; }
        best.items.push(c);
        if (c.size > best.size * 1.05 && c.text.trim().length > 1) { best.size = c.size; best.y = c.y; }
      });
      rs.forEach(fit);
      return rs;
    }
    function fit(r) {
      var by = {}, bestK = null;
      r.items.forEach(function (c) { var k = Math.round(c.size * 4) / 4; by[k] = (by[k] || 0) + c.text.replace(/\s/g, "").length; });
      Object.keys(by).forEach(function (k) { if (bestK === null || by[k] > by[bestK]) bestK = k; });
      r.size = +bestK;
      r.y = median(r.items.filter(function (c) { return Math.abs(c.size - r.size) < 0.3; }).map(function (c) { return c.y; }));
      r.x0 = Math.min.apply(null, r.items.map(function (c) { return c.x; })); r.x1 = Math.max.apply(null, r.items.map(function (c) { return c.x1; }));
    }
    var out = [], all = [], names = gxs.length === 1 ? ["L", "R"] : gxs.length ? ["L", "M", "R"] : [], pend = names.map(function () { return []; });
    function piece(r, col) {
      var j2 = joinRow(r.items, r.size, r.y);
      if (!j2.text) return null;
      return { p: pno, col: col, x: r.x0, x1: r.x1, y: r.y, size: r.size, text: j2.text, bold: j2.bold, lead: j2.lead, h: page.h, w: W };
    }
    function flush() { pend.forEach(function (l) { out = out.concat(l); }); pend = names.map(function () { return []; }); }
    // 三欄的版面，圖說常排在圖的旁邊、寬度不照欄走，中間還夾著圖上的刻度數字：先把每一則圖說整段拿出來（v0.30.0）。
    // 認「Fig. 2. 大寫開頭」而且是粗體或字級和內文不一樣的才算；往下接「左邊對齊、字級一樣、行距正常」的行；拿出來的排在這一頁最後。
    var caps = [];
    if (gxs.length > 1) {
      var bySz = {}, bodySz = 0;
      cs.forEach(function (c) { var k = Math.round(c.size * 4) / 4; bySz[k] = (bySz[k] || 0) + c.text.length; });
      Object.keys(bySz).forEach(function (k) { if (bySz[k] > (bySz[bodySz] || 0)) bodySz = +k; });
      var taken = [];
      var runFrom = function (items, q, sz) {                                // 從第 q 塊往右接：隔得不遠的算同一行
        var run = [items[q]], end = items[q].x1;
        for (var t = q + 1; t < items.length; t++) { if (items[t].x - end > 2.2 * sz) break; run.push(items[t]); end = Math.max(end, items[t].x1); }
        return run;
      };
      rows.forEach(function (r, ri) {
        r.items.forEach(function (c, q) {
          if (taken.indexOf(c) >= 0 || !/^(?:Fig(?:ure)?\.?|FIG\.)/.test(c.text.trim())) return;
          if (q && c.x - r.items[q - 1].x1 < 1.2 * c.size) return;
          if (!(c.bold || Math.abs(c.size - bodySz) >= 0.4)) return;
          var run = runFrom(r.items, q, c.size), txt = joinRow(run.slice(), c.size, c.y).text;
          if (!/^(?:Fig(?:ure)?\.?|FIG\.)\s*S?\d{1,3}\s*[.:|]\s+[A-Z(]/.test(txt)) return;
          var got = [run], lastY = c.y, lead = 0, x0 = c.x, sz = c.size;
          for (var k = ri + 1; k < rows.length; k++) {
            var nr = rows[k], dy = lastY - nr.y;
            if (dy > (lead ? 1.4 * lead : 1.9 * sz)) break;
            var st = -1;
            for (var t = 0; t < nr.items.length; t++) { var it = nr.items[t]; if (Math.abs(it.x - x0) <= 2 && Math.abs(it.size - sz) < 0.45 && taken.indexOf(it) < 0 && (!t || it.x - nr.items[t - 1].x1 > 0.5 * sz)) { st = t; break; } }
            if (st < 0) continue;
            var nrun = runFrom(nr.items, st, sz);
            if (/^(?:Fig(?:ure)?\.?|FIG\.)\s*S?\d{1,3}\s*[.:|]\s+[A-Z(]/.test(joinRow(nrun.slice(), sz, nr.items[st].y).text)) break;
            dy = lastY - nr.items[st].y;
            if (dy < 0.5 * sz) continue;
            if (!lead) lead = dy;
            got.push(nrun); lastY = nr.items[st].y;
          }
          if (got.length < 2) return;
          var list = [], name = "C" + caps.length;
          got.forEach(function (g) {
            g.forEach(function (it) { taken.push(it); });
            var row = { items: g, size: sz, y: g[0].y };
            fit(row); row.size = sz;
            var pc = piece(row, name);
            if (pc) list.push(pc);
          });
          caps.push(list);
        });
      });
      if (taken.length) cs = cs.filter(function (c) { return taken.indexOf(c) < 0; });
    }
    if (!gxs.length) group(cs).forEach(function (r) { r.col = "F"; all.push(r); });
    else {
      var buckets = names.map(function () { return []; }), Xc = [];
      cs.forEach(function (c) {
        if (gxs.some(function (g) { return c.x < g - 3 && c.x1 > g + 3; })) { Xc.push(c); return; }          // 跨過欄間的：整頁寬
        var mid = (c.x + c.x1) / 2, k = 0;
        while (k < gxs.length && mid > gxs[k]) k++;
        buckets[k].push(c);
      });
      var rx = group(Xc), cols = buckets.map(group);
      rx.forEach(function (x) { x.col = "F"; });
      var tri = gxs.length > 1;
      // 三欄的頁面常有「只佔兩欄寬」的一行（標題、摘要、跨兩欄的圖說），旁邊那一欄是別的字：基線和字級都一樣才算同一行（v0.30.0）
      function hitX(r) {
        for (var q = 0; q < rx.length; q++) {
          var dy = Math.abs(rx[q].y - r.y);
          if (tri ? dy <= 0.1 * r.size && Math.abs(rx[q].size - r.size) < 0.3 : dy <= 0.3 * Math.max(rx[q].size, r.size)) return rx[q];
        }
        return null;
      }
      cols[0].forEach(function (a) { var hit = hitX(a); if (hit) { hit.items = hit.items.concat(a.items); a.gone = true; } });
      // 同一行、隔著欄間幾乎連著的（整頁寬的一行被切成一個字一塊）：接成整頁寬的一行，往右一欄一欄接下去
      for (var k = 0; k + 1 < cols.length; k++) cols[k].forEach(function (a) {
        if (a.gone) return;
        var ax1 = Math.max.apply(null, a.items.map(function (c) { return c.x1; }));
        cols[k + 1].forEach(function (b) {
          if (a.gone || b.gone) return;
          if (Math.abs(a.y - b.y) <= 0.25 * a.size && Math.abs(a.size - b.size) < 0.6 && b.x0 - ax1 < 0.9 * a.size && b.x0 - ax1 > -a.size) { b.items = a.items.concat(b.items); b.col = "F"; a.gone = true; }
        });
      });
      cols.forEach(function (list, k) {
        list.forEach(function (r) {
          if (r.gone) return;
          var hit = k ? hitX(r) : null;
          if (hit) { hit.items = hit.items.concat(r.items); r.gone = true; return; }
          if (!r.col) r.col = names[k];
        });
      });
      all = rx.slice();
      cols.forEach(function (list) { all = all.concat(list.filter(function (r) { return !r.gone; })); });
      all.forEach(function (r) { if (r.col === "F") fit(r); });
    }
    all.sort(function (a, b) { return b.y - a.y; });
    function colOf(x) { var k = 0; while (k < gxs.length && x > gxs[k]) k++; return k; }
    all.forEach(function (r) {
      var pc = piece(r, r.col);
      if (!pc) return;
      if (r.col !== "F") { pend[names.indexOf(r.col)].push(pc); return; }
      if (!gxs.length) { out.push(pc); return; }
      // 跨欄的一行佔了第 k0～k1 欄：這幾欄在它上面的字先排好、它接在後面，下面的字再接下去；沒被它佔到的欄照自己的順序往下讀。
      // 整頁寬（兩欄的版面一定是）＝ 以前的「先把兩欄排完再放這一行」；三欄裡只佔兩欄寬的，旁邊那一欄不會被切成兩段（v0.30.0）
      var k0 = colOf(r.x0 + 3), k1 = Math.max(k0, colOf(r.x1 - 3)), merged = [];
      for (var k = k0; k <= k1; k++) { merged = merged.concat(pend[k]); pend[k] = []; }
      pend[k0] = merged.concat([pc]);
    });
    flush();
    caps.sort(function (a, b) { function no(l) { var m = /(S?)(\d{1,3})/.exec(l[0].text) || []; return (m[1] ? 1000 : 0) + (+m[2] || 0); } return no(a) - no(b); });
    caps.forEach(function (list) { out = out.concat(list); });
    return { lines: out, gx: gxs.length === 1 ? gxs[0] : null, n: gxs.length, gxs: gxs };
  }

  function layout(doc) {
    var lines = [], side = "", cols = 0;
    var first = doc.pages.map(function (pg, i) { return pageLines(pg, i + 1); }), usual = median(first.filter(function (r) { return r.gx !== null; }).map(function (r) { return r.gx; }));
    var three = first.filter(function (r) { return r.n > 1; }), usual3 = three.length ? [median(three.map(function (r) { return r.gxs[0]; })), median(three.map(function (r) { return r.gxs[1]; }))] : null;
    doc.pages.forEach(function (pg, i) {
      var r = first[i], same = Math.abs(pg.w - doc.pages[0].w) < 2;
      if (r.gx === null && r.n < 2 && same && (usual3 && three.length >= first.length * 0.4 ? true : false)) r = pageLines(pg, i + 1, usual3);
      if (r.gx === null && r.n < 2 && usual && same) r = pageLines(pg, i + 1, usual);
      if (r.gx !== null || r.n > 1) cols++;
      lines = lines.concat(r.lines);
      if (i < 2) pg.chunks.forEach(function (c) { if (c.rot) side += c.text; });
    });
    // 每頁都一樣的頁首、頁尾、頁碼
    var seen = {};
    lines.forEach(function (l) { l.edge = l.y > l.h * 0.925 || l.y < l.h * 0.075; if (l.edge) { var k = l.text.replace(/\d+/g, "#"); seen[k] = (seen[k] || 0) + 1; } });
    var np = doc.pages.length, edges = [];
    lines.forEach(function (l) { if (l.edge && l.p <= 2 && edges.indexOf(l.text) < 0 && edges.length < 12) edges.push(l.text); });
    // 頁面下方的註腳（∗ † 開頭、單獨一行的信箱）和「(Dated: …)」不是內文：不要接進句子裡
    lines = lines.filter(function (l) { return !((l.y < l.h * 0.33 && l.text.length < 140 && (/^[\u2217*\u2020\u2021\u00a7\u00b6]\s?\S?/.test(l.text) || /^\S+@\S+\.[A-Za-z]{2,}$/.test(l.text))) || /^\(Dated:.{3,40}\)$/.test(l.text)); });
    lines = lines.filter(function (l) { return !(l.edge && (/^[\d\s\-\u2013|]+$/.test(l.text) || /^(page\s+)?\d+(\s*(of|\/)\s*\d+)?$/i.test(l.text) || seen[l.text.replace(/\d+/g, "#")] >= Math.max(2, np * 0.4))); });
    return { lines: lines, side: side, twoCol: cols >= Math.max(1, np * 0.4), pages: np, edges: edges };
  }

  // ------------------------------------------------------------------ 架構卡
  var SECTION = /^((?:\d{1,2}(?:\.\d{1,2})*|[IVX]{1,4}|[A-Z])[.)]?\s+)?(abstract|introduction|background|related works?|preliminaries|methods?|methodology|materials and methods|experimental(?: section| details| methods| setup| results)?|experiments?|results?(?: and discussions?)?|discussions?|conclusions?(?: and outlook)?|concluding remarks|summary(?: and outlook)?|outlook|limitations|acknowledge?ments?|references|bibliography|appendix|supplementary (?:information|material)|data availability|code availability|author contributions?|competing interests|funding)\b[\s:.]*$/i;
  var NUMBERED = /^(\d{1,2}(?:\.\d{1,2}){0,3}|[IVX]{1,4}|[A-Z])[.)]?\s+\S/;
  var CAPTION = /^(?:fig(?:ure)?s?\.?|extended data fig(?:ure)?\.?|supplementary fig(?:ure)?\.?|scheme)\s*(S?\d{1,3}|[IVX]{1,4})\s*[.:|\u2014\u2013-]?\s*(?=\S)/i;
  var INTEXT = /^(?:fig(?:ure)?s?\.?)\s*S?\d{1,3}\s?\([a-z]\)(?:\s*[.,;]|\s*-\s*\(|\s+(?:and|or|of|in|we|shows?|is|are|reveals?)\b)/i;      // 「Fig. 1(e). The…」「Fig. 3(c), reveals」：折行後剛好在行首的內文
  var INTEXT2 = /^(?:[Ff]ig(?:ure)?s?\.?|FIGS?\.?)\s*S?\d{1,3}[a-z]?(?:\s?[,\u2013-]\s?[a-z\d]+)*\s+[a-z]/;      // 「Fig. 14 shows…」「Figs. 1–6 and…」：編號後面直接接小寫的字
  function isCap(t) { return CAPTION.test(t) && !INTEXT.test(t) && !INTEXT2.test(t); }
  var TABLE = /^table\s+(S?\d{1,3}|[IVX]{1,5})\s*[.:|\u2014\u2013-]?\s*(?=\S)/i;
  var ABBR = /(?:\b(?:Fig|Figs|Eq|Eqs|Ref|Refs|Sec|Secs|Tab|No|Nos|vs|cf|ca|approx|Dr|Prof|Mr|Ms|St|et al|i\.e|e\.g|resp|viz|Phys|Rev|Lett|Nat|Sci|Appl|Chem|Soc|Proc|Natl|Acad|Mater|Commun|Vol|pp|al)|\b[A-Z])\.$/;

  function splitSentences(text) {
    var out = [], start = 0, re = /[.?!]["'\u201D\u2019)\]]*\s+(?=[A-Z\u0391-\u03A9"'\u201C\u2018(\[\d])/g, m;
    while ((m = re.exec(text))) {
      var end = m.index + 1, head = text.slice(start, end);
      if (ABBR.test(head) && !/\d\s?[A-Z]\.$/.test(head) || /\d\.$/.test(head) && /^\s*\d/.test(text.slice(end))) continue;
      if (head.trim().length < 25) continue;
      out.push(text.slice(start, m.index + m[0].length).trim());
      start = m.index + m[0].length;
    }
    var rest = text.slice(start).trim();
    if (rest) out.push(rest);
    return out;
  }

  var FACETS = {
    goal: /\b(?:here,? we|in this (?:work|letter|paper|article|study|report|contribution|communication),? we|we (?:report|present|propose|introduce|demonstrate|investigate|study|address|describe|develop|explore|examine|aim)\b|the (?:aim|goal|purpose|objective) of (?:this|our|the present|the current)|(?:this|the present|the current) (?:study|work|paper) (?:aims|aimed|was designed|sought|seeks)|we hypothesi[sz]ed?|this (?:paper|work|letter|article|study) (?:presents|reports|proposes|introduces|describes|investigates|studies|explores|examines|addresses))/i,
    method: /\b(?:we (?:use|used|employ|employed|measure|measured|fabricate|fabricated|perform|performed|apply|applied|adopt|adopted|train|trained|collect|collected|implement|implemented|simulate|simulated|calculate|calculated|compute|computed|prepare|prepared|grow|grew|deposit|deposited|anneal|annealed|construct|constructed|evaluate|evaluated|fit|fitted|model|modeled|modelled)\b|(?:was|were) (?:measured|fabricated|grown|prepared|performed|obtained|carried out|trained|collected|annealed|deposited|etched|patterned|transferred|exfoliated|recorded|acquired|synthesi[sz]ed|characteri[sz]ed|calculated|computed|estimated|determined|conducted|implemented|sampled|annotated)\b|\b(?:was|were) (?:then |first |subsequently |also )?[a-z]+ed (?:by|using|with|via|in a|in an|at|on a|onto|from|through)\b|\b(?:samples?|devices?|measurements?|experiments?|simulations?|calculations?|datasets?|data) (?:was|were|are|is) )/i,
    result: /\b(?:we (?:find|found|observe|observed|show|showed|obtain|obtained|achieve|achieved|see|identify|identified|confirm|confirmed|discover|discovered|demonstrate that|note that)\b|(?:our|these|the) (?:results?|findings?|data|measurements?|experiments?|analysis|observations?) (?:show|shows|suggest|suggests|indicate|indicates|demonstrate|demonstrates|reveal|reveals|confirm|confirms|imply|implies|establish)\b|\b(?:outperforms?|significantly|reveals?|exhibits?|is consistent with|are consistent with|in (?:good |excellent )?agreement with|(?:increases?|decreases?|improves?|reduces?|enhances?|suppresse?s?) (?:by|with|to|from|the)))/i,
    concl: /\b(?:in (?:summary|conclusion)|to (?:summari[sz]e|conclude)|we (?:conclude|have (?:shown|demonstrated|presented|reported|introduced|proposed|studied|investigated))|taken together|overall,)/i,
    open: /\b(?:however|limitations?|remains? (?:unclear|open|elusive|unknown|to be|an open|a challenge|challenging)|future (?:work|studies|research|experiments)|further (?:study|studies|work|investigation|experiments)|not (?:yet |fully |well )?(?:understood|clear|known|established)|beyond the scope|cannot (?:rule out|exclude)|we leave)\b/i
  };
  var UNIT = /(?:^|[\s(~\u2248<>=\u2264\u2265\u00B1])([+\-\u2212]?\d+(?:[.,]\d+)?(?:\s?[\u00D7x]\s?10[\u207B\u2070\u00B9\u00B2\u00B3\u2074-\u2079]+)?)\s?(m?K|mT|T|[m\u00B5\u03BC]?eV|[n\u00B5\u03BCm]m|\u00C5|[GMk]?Hz|[kM]?\u03A9|[m\u00B5\u03BCn]?V|[m\u00B5\u03BCnp]?A|%|cm[\u207B\u2070\u00B9\u00B2\u00B3\u2074-\u2079]+|\u00B0C|[m\u00B5\u03BCnp]?s|[kmM]?W|[nm]?F|GPa|mbar|Torr|K\/min|V\/nm)(?![A-Za-z])/g;

  /**
   * 圖說 → { title, parts }（v0.30.0）。title：第一句（分圖以前的那一段裡的第一句）。
   * parts：[{ k: "a" | "A and B" | ""（分圖以前、標題後面的說明）, text }]，照圖說的順序。
   * 分圖的記號只認排在句子開頭的「(a)」「(A and B)」「a,」「a–c,」，而且要從 a 開始、一個比一個後面：內文裡的「same as (a)」不會被當成新的一格。
   */
  function capSplit(t) {
    var re = /(^|[.;:]\s*)(\(([A-Za-z])(?:\s?(?:[-\u2013,&]|and|to)\s?\(?[A-Za-z]\)?)*\)[,.:]?|([A-Za-z])(?:\s?(?:[-\u2013,]|and)\s?[A-Za-z])*[,)])\s+(?=\S)/g, m, marks = [], last = 0;
    while ((m = re.exec(t))) {
      var raw = m[2], lab = raw.replace(/^\(|[,.:]$/g, "").replace(/\)$/, "").replace(/[()]/g, ""), letters = lab.replace(/and|to/g, "").match(/[A-Za-z]/g) || [];
      var c0 = letters[0].toLowerCase().charCodeAt(0), c1 = letters[letters.length - 1].toLowerCase().charCodeAt(0);
      if (!marks.length ? c0 !== 97 : c0 <= last) continue;
      // 粗體的標題後面直接接「a,」、中間沒有空格（「…JJ.a, Optical」）也算；但「i.e., 」「e.g., 」這種縮寫不算
      if (m[1] && !/\s/.test(m[1]) && (/^\(|\)$/.test(raw) ? false : /(?:^|[.\s(])[A-Za-z]$/.test(t.slice(Math.max(0, m.index - 2), m.index)))) continue;
      if (c1 < c0 || c1 - 97 > 25) continue;
      marks.push({ at: m.index + m[1].length, end: re.lastIndex, k: lab.replace(/\s+/g, " ").trim(), strong: /^\(|\)$/.test(raw) });
      last = c1;
    }
    if (marks.length === 1 && !marks[0].strong && marks[0].k.length < 2) marks = [];      // 沒有括號的「a,」只出現一次：多半不是分圖（「a–d,」這種一次講好幾張的算）
    var head = (marks.length ? t.slice(0, marks[0].at) : t).trim(), ss = splitSentences(head), title = head.length < 16 ? splitSentences(marks.length > 1 ? t.slice(0, marks[1].at) : t)[0] || "" : ss.length > 1 && ss[0].length >= 20 ? ss[0] : head;
    if (title.length > 320) title = splitSentences(t)[0] || "";
    var parts = [], lead = head.length >= 16 && head.indexOf(title) === 0 ? head.slice(title.length).trim() : "";
    if (marks.length) {
      if (lead) parts.push({ k: "", text: lead });
      marks.forEach(function (mk, i) { var x = t.slice(mk.end, i + 1 < marks.length ? marks[i + 1].at : t.length).trim(); if (x) parts.push({ k: mk.k, text: x }); });
    }
    return { title: title, parts: parts.slice(0, 16) };
  }
  function card(lay, debug) {
    // 圖說那一行前面黏著圖上的標籤（「AB70 Fig. 2. …」）：拿掉標籤，圖說才認得出來（只在這裡拿掉，lay.lines 不動）
    var PRE = /^(?:[A-Z0-9]{1,6}\s+){1,3}(?=(?:Fig(?:ure)?\.|FIG\.)\s*S?\d{1,3}\s*[.|:]\s)/;
    var lines = lay.lines.map(function (l) { var pm = PRE.exec(l.text); if (!pm) return l; var c2 = {}, k2; for (k2 in l) c2[k2] = l[k2]; c2.text = l.text.slice(pm[0].length); return c2; }), i, bySize = {}, body = 0, bestN = 0;
    lines.forEach(function (l) { var k = Math.round(l.size * 2) / 2; bySize[k] = (bySize[k] || 0) + l.text.length; });
    Object.keys(bySize).forEach(function (k) { if (bySize[k] > bestN) { bestN = bySize[k]; body = +k; } });
    // 每一頁每一欄的左邊界、右邊界、行距
    var geo = {};
    lines.forEach(function (l) { var k = l.p + l.col; (geo[k] = geo[k] || { xs: [], x1s: [] }); if (Math.abs(l.size - body) < 0.8) { geo[k].xs.push(Math.round(l.x)); geo[k].x1s.push(l.x1); } });
    Object.keys(geo).forEach(function (k) {
      var g = geo[k], cnt = {}, best = null;
      g.xs.forEach(function (x) { cnt[x] = (cnt[x] || 0) + 1; });
      Object.keys(cnt).forEach(function (x) { if (best === null || cnt[x] > cnt[best] || (cnt[x] === cnt[best] && +x < +best)) best = x; });
      g.left = best === null ? 0 : +best; g.right = g.x1s.length ? g.x1s.slice().sort(function (a, b) { return a - b; })[Math.floor(g.x1s.length * 0.9)] : 1e9;
    });
    var dys = [];
    for (i = 1; i < lines.length; i++) { var a = lines[i - 1], b = lines[i]; if (a.p === b.p && a.col === b.col && Math.abs(a.size - body) < 0.8 && Math.abs(b.size - body) < 0.8 && a.y - b.y > 0) dys.push(a.y - b.y); }
    var lead = median(dys) || body * 1.2;
    var vocab = {};
    lines.forEach(function (l) { (l.text.match(/[A-Za-z]+-[A-Za-z]+(?=[\s.,;:)]|$)/g) || []).forEach(function (w) { vocab[w.toLowerCase()] = 1; }); });
    // 行 → 段
    var blocks = [], cur = null;
    function close() { if (cur) { blocks.push(cur); cur = null; } }
    lines.forEach(function (l, idx) {
      var p = idx ? lines[idx - 1] : null, g = geo[l.p + l.col] || { left: 0, right: 1e9 }, brk = !cur;
      if (!brk) {
        var sameCol = p.p === l.p && p.col === l.col, dy = p.y - l.y, pg = geo[p.p + p.col] || { right: 1e9 };
        var indent = l.x - g.left > 0.6 * l.size && l.x - g.left < 4.5 * l.size;
        var pShort = p.x1 < pg.right - 1.5 * p.size;
        var capOn = cur.kindHint && sameCol && Math.abs(l.size - cur.size) <= 2.5;      // 圖說的第一行常是粗體的標題、或黏著圖上的標籤：字級、粗細不一樣也還是同一段圖說
        if (Math.abs(l.size - cur.size) > 0.6 && !capOn) brk = true;
        else if (l.bold !== cur.bold && (l.bold || cur.bold) && (l.text.length < 90 || cur.text.length < 90) && !capOn) brk = true;
        else if (sameCol && (dy > 1.45 * Math.max(lead, l.size * 1.05) || dy < -2)) brk = true;
        else if (indent && Math.abs(l.size - body) < 0.8) brk = true;
        else if (pShort && Math.abs(l.size - body) < 0.8 && /[.!?:]["'\u201D)]?$/.test(p.text)) brk = true;
        else if (!sameCol && cur.kindHint) brk = true;
        else if (isCap(l.text) || TABLE.test(l.text)) brk = true;
      }
      if (brk) { close(); cur = { p: l.p, size: l.size, bold: l.bold, text: "", lines: 0, lead: l.lead, col: l.col, y: l.y, x: l.x, x1: l.x1, w: l.w, h: l.h, yb: l.y, kindHint: isCap(l.text) || TABLE.test(l.text) }; }
      if (cur.text && /[A-Za-z\u00C0-\u024F]-$/.test(cur.text) && /^[a-z]/.test(l.text)) {
        var w1 = /([A-Za-z]+)-$/.exec(cur.text), w2 = /^[a-z]+/.exec(l.text);
        cur.text = (w1 && w2 && vocab[(w1[1] + "-" + w2[0]).toLowerCase()] ? cur.text : cur.text.slice(0, -1)) + l.text;
      }
      else cur.text += (cur.text ? " " : "") + l.text;
      cur.lines++; cur.x1 = Math.max(cur.x1, l.x1); cur.endP = l.p;
      if (l.p === cur.p) { cur.yb = Math.min(cur.yb, l.y); cur.x = Math.min(cur.x, l.x); }
    });
    close();
    blocks.forEach(function (b) { if (b.p === 1 && /Check for updates|(?:Received|Accepted|Published(?: online)?|Revised):/.test(b.text)) b.text = b.text.replace(/\s*(?:Check for updates|(?:Received|Accepted|Published(?: online)?|Revised):\s*\d{1,2}\s+[A-Z][a-z]+\s+(?:19|20)\d{2})\s*/g, " ").trim(); });      // 出版社放在第一頁的小按鈕，會夾在摘要中間
    // 每一段是什麼
    var title = null, refsAt = -1, firstHeading = -1;
    blocks.forEach(function (b, k) {
      var t = b.text, m;
      b.kind = "body";
      if (isCap(t) && (m = CAPTION.exec(t))) { b.kind = "fig"; b.num = (/^extended data/i.test(t) ? "E" : /^supplementary/i.test(t) && !/^S/i.test(m[1]) ? "S" : "") + m[1]; return; }      // Extended Data Fig. 2 和 Fig. 2 是兩張
      if ((m = TABLE.exec(t))) { b.kind = "table"; b.num = m[1]; return; }
      var caps = t.length >= 4 && t === t.toUpperCase() && /[A-Z]{3}/.test(t);
      var short = t.length <= 110 && b.lines <= 3;
      if (short && SECTION.test(t)) { b.kind = "head"; return; }
      var words3 = (t.match(/[A-Za-z\u00C0-\u024F]{3,}/g) || []).length, solid = t.replace(/\s/g, ""), letters = (solid.match(/[A-Za-z\u00C0-\u024F]/g) || []).length;
      if (/^(?:received|accepted|published|revised|check for updates)\b/i.test(t) || (!SECTION.test(t) && /^(?:[A-Z0-9.\u2032']{1,4}\s*){1,6}$/.test(t))) { b.kind = "small"; return; }
      if (short && words3 >= 2 && letters >= solid.length * 0.6 && !/[.,;]$/.test(t) && /[A-Za-z]{3}/.test(t) && (b.size >= body + 0.9 || b.bold || caps) && (NUMBERED.test(t) || b.size >= body + 0.9 || (b.bold && t.length <= 70) || (caps && t.length <= 60)) && !/^(?:\(|\[|\d+$)/.test(t) && !/@|https?:|\buniversity\b|\binstitute\b|\bdepartment\b/i.test(t) && !/(?:\b[A-Z]\.\s*){1,3}[A-Z][a-z]+\S*\s*(?:,|&|\band\b)/.test(t)) { b.kind = "head"; return; }
      if (b.size < body - 0.7) b.kind = "small";
      else if (b.size > body + 0.9) b.kind = "big";
    });
    var p1 = blocks.filter(function (b) { return b.p === 1 && b.y > b.w * 0 && /[A-Za-z]{4}/.test(b.text) && b.text.length > 8; });
    var big = p1.slice().sort(function (a, b) { return b.size - a.size || b.y - a.y; })[0];
    if (big && big.size >= body * 1.25) {
      title = big.text; big.kind = "title";
      // 標題被切成兩段（第二行有下標，字級算起來差一點）：前後一樣大的那一段接回來
      var bi = blocks.indexOf(big), prev = blocks[bi - 1], next = blocks[bi + 1];
      if (prev && prev.p === 1 && prev.kind !== "fig" && Math.abs(prev.size - big.size) <= 1.2 && prev.size >= body * 1.25 && prev.text.length < 160) { title = prev.text + " " + title; prev.kind = "title"; }
      if (next && next.p === 1 && next.kind !== "fig" && Math.abs(next.size - big.size) <= 1.2 && next.size >= body * 1.25 && next.text.length < 160) { title = title + " " + next.text; next.kind = "title"; }
    }
    else {
      var top1 = blocks.filter(function (b) { return b.p === 1 && (b.kind === "head" || b.kind === "big") && b.text.split(/\s+/).length >= 4 && !SECTION.test(b.text) && b.y > b.w * 0.6; })[0];
      if (top1) { title = top1.text; top1.kind = "title"; }
    }
    // 第一頁排在標題前面的短小標（期刊的欄目：「RESEARCH」「MESOSCOPIC PHYSICS」）不是論文的架構（v0.30.0）
    var tAt = -1;
    blocks.forEach(function (b, bi) { if (tAt < 0 && b.kind === "title") tAt = bi; });
    blocks.forEach(function (b, bi) { if (bi < tAt && b.p === 1 && b.kind === "head" && b.text.length <= 40 && !SECTION.test(b.text)) b.kind = "small"; });
    // 作者：標題下面那一段，看起來像一串人名的（照字面猜的：上標的數字、符號拿掉）
    var authors = "", ti = -1;
    blocks.forEach(function (b, bi) { if (ti < 0 && b.kind === "title") ti = bi; });
    var gotA = [];
    for (var ai = ti + 1; ti >= 0 && ai < blocks.length && ai <= ti + 5 && blocks[ai].p === 1; ai++) {
      var rawA = blocks[ai].text.replace(/[^\sA-Za-z\u00C0-\u024F.,;&'\u2019-]/g, " ").replace(/\b(?:Received|Accepted|Published|Revised|online|Check for updates|January|February|March|April|May|June|July|August|September|October|November|December)\b/g, " ").replace(/\s+/g, " ").replace(/\s+,/g, ",");      // 上標的數字、∗ †、ORCID 的小圖示、旁邊那一欄的收稿日期都拿掉
      var partsA = rawA.split(/\s*(?:,|;|&|\band\b)\s*/).map(function (x) { return x.trim(); }).filter(Boolean);
      var namesA = partsA.filter(function (x) { return /^[A-Z\u00C0-\u024F][A-Za-z\u00C0-\u024F.'\u2019-]*(?:\s+[A-Za-z\u00C0-\u024F.'\u2019-]+){1,3}$/.test(x) && /[a-z\u00DF-\u024F]{2}/.test(x) && !/\b[A-Z]{3,}\b/.test(x) && !/universit|institut|department|laborator|cent(?:er|re)\b|school|college|abstract|information/i.test(x); });      // 人名要有小寫；全大寫的詞（I. INTRODUCTION）不是
      if (namesA.length && namesA.length >= partsA.length * 0.6 && rawA.length < 900) { gotA = gotA.concat(namesA); blocks[ai].who = true; }
      // 作者常分成兩三段（換行、最後一位前面有 &、中間夾著別的小字）：標題後面這幾段裡像人名的都接起來
    }
    authors = gotA.join(", ");
    // 補充資料的檔：最大的字是「Supporting Information」，真的標題是後面那一行
    if (title && /^(?:supporting|supplementa(?:ry|l)) (?:information|materials?)\b/i.test(title)) {
      for (var si = 0; si < blocks.length && blocks[si].p <= 2; si++) { var sb = blocks[si]; if (sb.kind !== "title" && !sb.who && sb.text.split(/\s+/).length >= 4 && sb.text.length < 300 && !/^for\b|DOI|^(?:supporting|supplementa)/i.test(sb.text)) { title = sb.text + " (Supporting Information)"; break; } }
    }
    blocks.forEach(function (b) { if (b.kind === "head" && /^(research( article)?|article|letter|review|open access|original (article|research|paper)|research open access|short communication)$/i.test(b.text.replace(/\s+/g, " ").trim())) b.kind = "small"; });
    // 小標題的層級
    var heads = blocks.filter(function (b) { return b.kind === "head"; });
    heads.forEach(function (h) {
      var m = /^(\d{1,2}(?:\.\d{1,2})*)/.exec(h.text);
      h.level = m ? m[1].split(".").length : (h.size >= body + 0.9 || /^[IVX]{1,4}[.)]?\s/.test(h.text) || SECTION.test(h.text)) ? 1 : 2;
      h.name = h.text.replace(/^((?:\d{1,2}(?:\.\d{1,2})*|[IVX]{1,4}|[A-Z])[.)]?\s+)/, "").replace(/[\s:.]+$/, "");
    });
    // 摘要
    var abstract = "", absFrom = -1, k;
    for (k = 0; k < blocks.length && blocks[k].p <= 3; k++) {
      var bt = blocks[k].text, inner = /(?:^|[\s.])Abstract\s*[.:\u2014\u2013-]\s*(?=[A-Z])/.exec(bt);
      if (inner && inner.index > 0 && bt.length - inner.index > 300) { abstract = bt.slice(inner.index + inner[0].length); blocks[k].abs = true; absFrom = k; break; }
      if (blocks[k].who) continue;
      if (blocks[k].kind === "head" && /^abstract/i.test(blocks[k].name || "")) {
        var parts = [];
        for (i = k + 1; i < blocks.length && blocks[i].kind !== "head" && parts.join(" ").length < 3500; i++) if (blocks[i].kind === "body" || blocks[i].kind === "small") { if (blocks[i].text.length > 80) parts.push(blocks[i].text); blocks[i].abs = true; }
        abstract = parts.join(" "); absFrom = k; break;
      }
      if (/^abstract\s*[.:\u2014\u2013-]?\s*\S/i.test(bt) && bt.length > 200) { abstract = bt.replace(/^abstract\s*[.:\u2014\u2013-]?\s*/i, ""); blocks[k].abs = true; absFrom = k; break; }
    }
    if (!abstract) {                                                         // 沒有寫「Abstract」：第一頁、正文開始前最長的一段
      var firstBodyHead = -1;
      for (k = 0; k < blocks.length; k++) if (blocks[k].kind === "head" && !/^abstract/i.test(blocks[k].name)) { firstBodyHead = k; break; }
      var cand = blocks.filter(function (b, idx) { return b.p === 1 && !b.who && (b.kind === "big" ? b.text.length >= 300 : firstBodyHead < 0 || idx < firstBodyHead || blocks[firstBodyHead].p > 1 || true) && (b.kind === "body" || b.kind === "small" || b.kind === "big") && b.text.length >= (b.col === "F" && lay.twoCol ? 150 : 300) && !/@/.test(b.text.slice(0, 200)) && (b.text.match(/universit|institut|department|laborator|forschungszentrum|research cent(?:er|re)|\b\d{5}\b|\b\d{3}-\d{4}\b/gi) || []).length < 2; });
      var says = function (b) { return /\b(we|here|this (work|paper|letter|study|article))\b/i.test(b.text); };
      var wide = cand.filter(function (b) { return b.col === "F"; });
      var bigA = cand.filter(function (b) { return b.kind === "big" && says(b); })[0];                 // 字比內文大的那一段（Nature 這一類）最像摘要
      var pick = bigA || wide.filter(says)[0] || wide[0] || cand.filter(function (b) { return b.bold; })[0] || cand.filter(says)[0] || cand[0];
      if (pick) { abstract = pick.text; pick.abs = true; pick.guess = true; }
    }
    // 參考文獻從哪裡開始
    for (k = 0; k < blocks.length; k++) if (blocks[k].kind === "head" && /^(references|bibliography)/i.test(blocks[k].name || "")) refsAt = k;
    if (refsAt < 0) for (k = Math.floor(blocks.length * 0.2); k < blocks.length; k++) if (/^\[1\]\s|^1\.\s+[A-Z][a-z]+,? [A-Z]\./.test(blocks[k].text)) { refsAt = k; break; }      // 從前面兩成以後找：後面接著很長的補充資料時，參考文獻不在後半
    // 一段話被圖說、註腳、頁首切成兩半（前半沒有句點、後半小寫開頭）：接回去
    for (k = 0; k < blocks.length; k++) {
      var b1 = blocks[k];
      if (b1.kind !== "body" || b1.abs || b1.gone || /[.!?:]["'\u201D)\]]*$/.test(b1.text)) continue;
      for (i = k + 1; i < blocks.length && i <= k + 80; i++) {                // 中間只跳過圖說、表說、小字（圖上的刻度一頁可以有幾十個），遇到別的就停
        var b2 = blocks[i];
        if (b2.kind === "small" || b2.kind === "fig" || b2.kind === "table" || b2.gone) continue;
        if (b2.kind === "body" && !b2.abs && /^[a-z(\d]/.test(b2.text) && Math.abs(b2.size - b1.size) < 0.6) {
          var w1 = /([A-Za-z]+)-$/.exec(b1.text), w2 = /^[a-z]+/.exec(b2.text);
          b1.text = /[A-Za-z]-$/.test(b1.text) && w2 ? (w1 && vocab[(w1[1] + "-" + w2[0]).toLowerCase()] ? b1.text : b1.text.slice(0, -1)) + b2.text : b1.text + " " + b2.text;
          b2.gone = true; k--;
        }
        break;
      }
    }
    blocks = blocks.filter(function (b) { return !b.gone; });
    for (refsAt = -1, k = 0; k < blocks.length; k++) if (blocks[k].kind === "head" && /^(references|bibliography)/i.test(blocks[k].name || "")) refsAt = k;
    if (refsAt < 0) for (k = Math.floor(blocks.length * 0.2); k < blocks.length; k++) if (/^\[1\]\s|^1\.\s+[A-Z][a-z]+,? [A-Z]\./.test(blocks[k].text)) { refsAt = k; break; }      // 從前面兩成以後找：後面接著很長的補充資料時，參考文獻不在後半
    // 句子
    var section = "", sents = [], paras = 0, figs = [], tables = [];
    /**
     * 這張圖大概在那一頁的哪裡（v0.35.0，「從 PDF 框圖」先框的範圍；是猜的，人可以再拖）：圖說上面、到上一段內文或上一個圖說為止，寬度是圖說那一欄（圖說跨欄就整頁寬）。
     * → { x, y, w, h }：佔那一頁的比例（0～1，原點在左上）。圖裡的字（座標軸、標籤）不算內文：只認和內文一樣大、而且夠長的段落。
     */
    function figAt(b) {
      var pw = b.w || 612, ph = b.h || 792, g = geo[b.p + b.col] || {}, left = isFinite(g.left) ? Math.min(g.left, b.x) : b.x, right = isFinite(g.right) && g.right < 1e8 ? Math.max(g.right, b.x1) : b.x1;
      var wide = b.x1 - b.x > 0.62 * pw || !b.col || b.col === "F";
      if (wide) { left = pw; right = 0; lines.forEach(function (l) { if (l.p === b.p && !l.edge && Math.abs(l.size - body) < 0.8) { left = Math.min(left, l.x); right = Math.max(right, l.x1); } }); if (right - left < 0.3 * pw) { left = 0.06 * pw; right = 0.94 * pw; } }
      var bottom = b.y + b.size * 1.15, top = ph * 0.955;
      // 上面最近的「別的東西」：別的圖說、小標、標題（照整段看）…
      blocks.forEach(function (o) {
        if (o === b || o.p !== b.p || o.yb <= bottom) return;
        if (!(o.kindHint || o.abs || o.kind === "head" || o.kind === "title" || o.kind === "big")) return;
        var ox = Math.min(o.x1, right) - Math.max(o.x, left);
        if (ox < 0.25 * Math.min(o.x1 - o.x, right - left)) return;
        top = Math.min(top, o.yb - o.size * 0.45);
      });
      // …和內文的行（一行一行看：一段可以從左欄接到右欄，不能照整段算）。內文的行＝字和內文一樣大、從那一欄的左邊開始、夠寬；段落最後比較短的那一行跟著上一行算。
      var above = lines.filter(function (l) { return l.p === b.p && !l.edge && l.y > bottom && Math.abs(l.size - body) < 0.8 && Math.min(l.x1, right) - Math.max(l.x, left) > 0.25 * (l.x1 - l.x); }).sort(function (m, n) { return n.y - m.y; });
      var prevText = {};
      above.forEach(function (l) {
        var lg = geo[l.p + l.col] || {}, cl = isFinite(lg.left) ? lg.left : l.x, cw = isFinite(lg.right) && lg.right < 1e8 ? lg.right - cl : right - left;
        var starts = l.x - cl < 4.5 * l.size && l.x - cl > -2, pv = prevText[l.col];
        var isText = starts && (l.x1 - l.x > 0.45 * cw || (pv && pv.y - l.y < 1.7 * Math.max(l.lead || 0, l.size * 1.1)));
        if (isText) { prevText[l.col] = l; top = Math.min(top, l.y - l.size * 0.45); }
      });
      if (top - bottom < 0.06 * ph) {                          // 上面緊接著字、或圖說就在頁面最上面：圖多半在圖說下面，先框下面那一塊
        var under = b.yb - b.size * 0.6, floor = Math.max(ph * 0.05, under - 0.36 * ph);
        if (under - floor > 0.1 * ph) { top = under; bottom = floor; } else top = Math.min(ph * 0.955, bottom + 0.3 * ph);
      }
      var pad = 4;
      var x = Math.max(0, left - pad) / pw, y = Math.max(0, ph - top) / ph, w = Math.min(pw, right + pad) / pw - x, hh = (ph - bottom) / ph - y;
      return { x: +x.toFixed(4), y: +y.toFixed(4), w: +Math.max(0.05, w).toFixed(4), h: +Math.max(0.03, hh).toFixed(4) };
    }
    blocks.forEach(function (b, idx) {
      if (b.kind === "head") { section = b.name; return; }
      if (b.kind === "fig") { var capT = b.text.replace(CAPTION, "").trim(), capS = capSplit(capT); figs.push({ num: b.num, p: b.p, text: capT, first: capS.title, parts: capS.parts, at: figAt(b) }); return; }
      if (b.kind === "table") { tables.push({ num: b.num, p: b.p, text: b.text.replace(TABLE, "").trim() }); return; }
      if (refsAt >= 0 && idx > refsAt && !/^(appendix|supplementary)/i.test(section)) return;
      if (!(b.kind === "body" || b.abs)) return;
      if (b.text.length < 60) return;
      var ss = splitSentences(b.text);
      paras++;
      ss.forEach(function (s, j) { sents.push({ text: s, p: b.p, sec: b.abs ? "Abstract" : section, para: paras, first: j === 0, last: j === ss.length - 1, abs: !!b.abs, pos: idx / blocks.length, plen: b.text.length }); });
    });
    // 每一句像哪一種
    var good = function (s) { return s.text.length >= 40 && s.text.length <= 700 && /^[A-Z\u201C"(]/.test(s.text) && /[.?!]["'\u201D)]?$/.test(s.text) && (s.text.match(/\uFFFD/g) || []).length === 0 && (s.text.match(/[A-Za-z]{2,}/g) || []).length >= 6; };
    sents.forEach(function (s) {
      s.ok = good(s); s.facets = [];
      Object.keys(FACETS).forEach(function (f) { if (FACETS[f].test(s.text)) s.facets.push(f); });
      UNIT.lastIndex = 0; s.nums = [];
      var m; while ((m = UNIT.exec(s.text))) s.nums.push(m[1] + " " + m[2]);
      var concl = /conclusion|summary|outlook|concluding/i.test(s.sec), intro = /introduction/i.test(s.sec) || (!s.sec && s.pos < 0.2);
      s.guide = /^(?:in|as shown in|as depicted in)?\s*figs?(?:ure)?\.?\s*S?\d|\bwe show (?:a|the|an)\b[^.]{0,80}\bfig|\b(?:is|are) (?:shown|presented|depicted|plotted|summarized|illustrated) in\b|^(?:see|for (?:more )?details)\b|\bsupplement(?:al|ary) material\b/i.test(s.text);
      s.seen = /\bwe (?:observe|find|found|demonstrate|report|suggest|conclude|attribute)\b|\bnotably\b|\bstrikingly\b|\bin (?:stark )?contrast\b|\bresults? in\b|\bis (?:strongly |most strongly |fully )?(?:suppressed|enhanced|reduced)\b/i.test(s.text);
      if (!s.abs && s.pos < 0.3 && /\b(?:crucial|important|essential|key|of importance) (?:for|to)\b|\bha(?:s|ve) not been\b|\bso far\b|\bin recent years\b|\badvantages?\b|\bpromising\b|\battractive candidate\b|\bremains? (?:unclear|elusive|unexplored)\b|\bintensively (?:investigated|studied)\b/i.test(s.text)) s.facets.push("bg");
      s.hard = /\bcannot\b|beyond the scope|remains? (?:unclear|open|elusive)|not (?:yet |fully )?(?:understood|clear|realistic)|\bcaution\b|limitations?|further (?:research|stud(?:y|ies)|work)\b|\b(?:is|are) required\b/i.test(s.text);
      if (s.hard && s.facets.indexOf("open") < 0 && /\bcannot\b|beyond the scope|\bcaution\b/i.test(s.text)) s.facets.push("open");
      var how = s.facets.indexOf("method") >= 0 ? (/\btechnique\b|\bwere (?:conducted|performed|measured|fabricated|assembled|carried out)\b|refrigerator|cryostat|lithography|\bdeposit|\block-in\b/i.test(s.text) ? 1.5 : 0) + (/\b(?:possible|possibly|may|might|could)\b/i.test(s.text) ? -1.5 : 0) : 0;      // 方法：真的在講怎麼做的加分，在猜原因的扣分
      s.score = how + (s.guide ? -2.5 : 0) + (s.seen ? 1.5 : 0) + (s.hard ? 1.5 : 0) + (s.abs ? 1.5 : 0) + (concl ? 1.5 : 0) + (s.facets.length ? 2 : 0) + (s.facets.indexOf("goal") >= 0 && (intro || s.abs) ? 1.5 : 0) + (s.nums.length ? 1 : 0) + (s.first ? 0.5 : 0) + (s.facets.indexOf("concl") >= 0 ? 1.5 : 0);
    });
    /**
     * 算不算結論（v0.35.0）：要在摘要、結論那一節、文章最後三成，或是用「In summary」這種話開頭；
     * 「To compare…, we have introduced…」這種「為了…我們…」的句子是在講怎麼做（怎麼比、怎麼擬合），不是結論。
     */
    function isConcl(s) {
      if (s.guide || /^to (?!summari[sz]e\b|conclude\b)[a-z]+\b[^.]{0,200}?,\s*we\b/i.test(s.text)) return false;
      return s.abs || /conclusion|summary|concluding|outlook/i.test(s.sec) || s.pos >= 0.7 || /^(?:in (?:summary|conclusion)|to (?:summari[sz]e|conclude)|taken together|overall,)/i.test(s.text);
    }
    function top(f, n, where) {
      var pool = sents.filter(function (s) { return s.ok && s.facets.indexOf(f) >= 0 && (!where || where(s)); }).sort(function (a, b) { return b.score - a.score || a.pos - b.pos; }), out = [], used = {};
      pool.forEach(function (s) { if (out.length < n && !used[s.para]) { out.push(s); used[s.para] = 1; } });
      return out.sort(function (a, b) { return a.pos - b.pos; });
    }
    var jname = ((/^(.{3,60}?)\s*\|\s*Volume/m.exec((lay.edges || []).join("\n")) || [])[1] || "").trim().toLowerCase();      // 期刊的名字（第一頁的大字、頁首）不是小標
    var outline = heads.filter(function (h) { return !h.who && !(jname && h.name.toLowerCase() === jname) && !/^(abstract|acknowledge?ments?|references|bibliography|author contributions?|competing interests|funding|data availability|code availability|online content|additional information|reporting summary|peer review)/i.test(h.name); }).map(function (h) { return { level: h.level, name: h.name, p: h.p }; });
    var topics = [];
    var mainHeads = blocks.filter(function (b, idx) { return b.kind === "head" && (refsAt < 0 || idx < refsAt) && !/^(abstract|acknowledge?ments?|references|bibliography|author contributions?|competing interests|funding|data availability|code availability)/i.test(b.name || ""); }).length;
    if (outline.length < 3 || mainHeads < 2) { var seenP = {}; sents.forEach(function (s) { if (s.first && s.ok && !s.abs && s.plen >= 250 && !seenP[s.para]) { seenP[s.para] = 1; topics.push({ text: s.text, p: s.p }); } }); }
    var page1 = lines.filter(function (l) { return l.p === 1; }).map(function (l) { return l.text; }).join("\n"), doi = /\b(10\.\d{4,9}\/[^\s"<>]+[^\s"<>.,;)])/.exec(page1), arx = /arXiv:\s?(\d{4}\.\d{4,5}(?:v\d+)?)/i.exec(lay.side + "\n" + page1);
    if (doi && /^10\.(?:5281\/zenodo|6084\/m9\.figshare|5061\/dryad|17605\/osf)/i.test(doi[1])) doi = null;      // 放資料的地方的編號，不是這一篇的
    var journal = "", jm, edgeText = (lay.edges || []).join("\n");
    if ((jm = /^(.{3,60}?)\s*\|\s*Volume\s+(\d+)\s*\|[^|\n]*?((?:19|20)\d{2})\s*\|\s*(\d+)\s*[\u2013-]/m.exec(edgeText))) journal = jm[1].trim() + " " + jm[2] + ", " + jm[4];                       // 「期刊 | Volume 23 | May 2024 | 612–618」
    else if ((jm = /\bet al\.,\s*(.{3,60}?)\s+(\d+),\s*([A-Za-z]?\d+)\s*(?:[\u2013-]\s*\d+)?\s*\(((?:19|20)\d{2})\)/.exec(edgeText))) journal = jm[1].trim() + " " + jm[2] + ", " + jm[3];              // 「某某 et al., 期刊 368, 534–537 (2020)」
    else if ((jm = /^([A-Z][A-Za-z .&:]{3,50}?)\s+(\d+),\s*([A-Za-z]?\d+)\s*\(((?:19|20)\d{2})\)\s*$/m.exec(edgeText + "\n" + page1))) journal = jm[1].trim() + " " + jm[2] + ", " + jm[3];              // 「期刊 104, 075405 (2021)」
    var yr = jm ? jm[jm.length - 1].length === 4 && /^(?:19|20)/.test(jm[jm.length - 1]) ? jm[jm.length - 1] : jm[3] : "";
    function yearOf(re) { var m9 = re.exec(page1); return m9 ? m9[1] : ""; }
    yr = yr || yearOf(/published(?: online)?[^\n]{0,40}\b((?:19|20)\d{2})\b/i) || yearOf(/(?:\u00a9|\(c\))[^\n]{0,60}\b((?:19|20)\d{2})\b/i) || (arx ? "20" + arx[1].slice(0, 2) : "") || yearOf(/(?:accepted|received|dated)[^\n]{0,40}\b((?:19|20)\d{2})\b/i);      // 年份：arXiv 編號的前兩碼，或第一頁寫的出版、收稿那一行
    // 同一個編號只留一個圖說（字多的那個）；內文哪幾句在講這張圖
    var figBy = {};
    figs = figs.filter(function (f) { var was = figBy[f.num]; if (!was) { figBy[f.num] = f; return true; } if (f.text.length > was.text.length) { was.text = f.text; was.first = f.first; was.parts = f.parts; was.p = f.p; } return false; });
    figs.forEach(function (f) {
      var re = new RegExp("\\bFigs?(?:ure)?s?\\.?\\s*(?:\\d+\\s*(?:\\([a-z]\\))?\\s*(?:,|and|-|\\u2013)\\s*)*" + f.num + "(?![0-9])", "i");
      f.said = sents.filter(function (s) { return s.ok && !s.abs && re.test(s.text); }).sort(function (a, b) { return (b.seen ? 1 : 0) - (a.seen ? 1 : 0) || b.score - a.score; }).slice(0, 3).sort(function (a, b) { return a.pos - b.pos; }).map(function (s) { return { text: s.text, p: s.p }; });
    });
    // 名詞：論文自己寫的「全名 (縮寫)」
    var terms = [], termBy = {};
    sents.forEach(function (s) {
      if (/acknowledg|author contrib|data avail|funding/i.test(s.sec || "")) return;
      var re2 = /\(([A-Za-z][A-Za-z0-9]{1,7})\)/g, m2;
      while ((m2 = re2.exec(s.text))) {
        var ab = m2[1], key = ab.toLowerCase(), words = s.text.slice(0, m2.index).trim().split(/\s+/).slice(-8), letters2 = key.replace(/[^a-z]/g, "");
        if (termBy[key] || !/[A-Z]/.test(ab) || letters2.length < 2 || terms.length >= 20) continue;
        for (var n2 = 1; n2 <= words.length; n2++) {
          var tail = words.slice(-n2), flat = tail.join(" ").toLowerCase().replace(/[^a-z ]/g, ""), at = 0, okT = flat.charAt(0) === letters2.charAt(0);
          for (var q2 = 0; okT && q2 < letters2.length; q2++) { at = flat.indexOf(letters2.charAt(q2), q2 ? at : 0); if (at < 0) okT = false; else at++; }
          if (okT && n2 <= letters2.length + 2 && tail.join(" ").length >= ab.length + 3) { termBy[key] = 1; terms.push({ abbr: ab, full: tail.join(" ").replace(/^[^A-Za-z]+|[,;:]+$/g, ""), p: s.p }); break; }
        }
      }
    });
    return {
      title: title, authors: authors, year: yr, journal: journal, doi: doi ? doi[1] : "", arxiv: arx ? arx[1] : "", pages: lay.pages, twoCol: lay.twoCol, body: body, abstract: abstract, outline: outline, topics: topics, figs: figs, tables: tables, terms: terms, bg: top("bg", 3),
      paras: blocks.filter(function (b) { return b.kind === "body" || b.kind === "fig" || b.abs; }).map(function (b) { return { p: b.p, text: b.text }; }),
      goal: top("goal", 3, function (s) { return s.pos < 0.35 || s.abs; }), method: top("method", 5, function (s) { return s.facets.indexOf("open") < 0; }),
      result: top("result", 6, function (s) { return !s.guide && s.facets.indexOf("open") < 0 && !/^(future|further)\b/i.test(s.text); }),
      concl: (function () { var c = top("concl", 3, isConcl); if (c.length) return c; return sents.filter(function (s) { return s.ok && /conclusion|summary|concluding/i.test(s.sec); }).slice(0, 3); })(), open: top("open", 4, function (s) { return !s.abs; }),
      numbers: sents.filter(function (s) { return s.ok && s.nums.length && !s.guide; }).sort(function (a, b) { return b.nums.length - a.nums.length || b.score - a.score; }).slice(0, 8).sort(function (a, b) { return a.pos - b.pos; }),
      stats: { sents: sents.length, ok: sents.filter(function (s) { return s.ok; }).length, blocks: blocks.length, heads: heads.length, refsAt: refsAt >= 0, chars: lines.reduce(function (n, l) { return n + l.text.length; }, 0) },
      sents: debug ? sents : undefined, blocks: debug ? blocks : undefined
    };
  }

  /**
   * 整份的字，照閱讀順序（記事本匯入用）：同一段折行的接回一行，新的一項（1.、(2)、・、Step 3）另起一行，段落之間空一行。
   * 只接行、不刪字：頁首頁尾以外的字一個都不少。
   */
  var ITEM = /^(?:\(?\d{1,3}[.)、:：]|\(?[a-zA-Z][.)]\s|[\u2022\u25cf\u25cb\u25a0\u25aa\u2013\u2014*\-]\s|[\u2460-\u2473]|(?:step|步驟)\s*\d|第\s*[\d一二三四五六七八九十]+\s*[步點項]|[一二三四五六七八九十]{1,3}[、.])/i;
  function plain(lay) {
    var lines = lay.lines, out = [], gaps = [], right = {}, i;
    for (i = 1; i < lines.length; i++) if (lines[i].p === lines[i - 1].p && lines[i].col === lines[i - 1].col && lines[i - 1].y - lines[i].y > 0) gaps.push(lines[i - 1].y - lines[i].y);
    var lead = median(gaps) || 14;
    lines.forEach(function (l) { var k = l.p + l.col; right[k] = Math.max(right[k] || 0, l.x1 || 0); });
    lines.forEach(function (l, n) {
      var t = l.text.replace(/\s+/g, " ").trim(), a = n ? lines[n - 1] : null;
      if (!t) return;
      if (!a || !out.length) { out.push(t); return; }
      var same = a.p === l.p && a.col === l.col, gap = same ? a.y - l.y : 0, prev = out[out.length - 1];
      var full = (a.x1 || 0) >= (right[a.p + a.col] || 0) - Math.max(24, a.size * 3);                 // 上一行寫到右邊了：是折行
      var cont = same && gap > 0 && gap < lead * 1.45 && full && Math.abs(a.size - l.size) < 0.8 && !ITEM.test(t) && prev !== "" && !/[.!?。！？：:]$/.test(prev);
      if (!same && prev !== "" && full && !ITEM.test(t) && !/[.!?。！？：:]$/.test(prev) && Math.abs(a.size - l.size) < 0.8) cont = true;      // 一段跨到下一欄、下一頁
      if (cont) { out[out.length - 1] = prev + (/[\u2e80-\u9fff\uff00-\uffef]$/.test(prev) && /^[\u2e80-\u9fff\uff00-\uffef]/.test(t) ? "" : " ") + t; return; }
      if (same && gap > lead * 1.8 && prev !== "") out.push("");
      out.push(t);
    });
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  function finish(pdf, debug) {
    var doc = pagesOf(pdf);
    if (doc.encrypted) return { encrypted: true };
    var lay = layout(doc), c = card(lay, debug);
    if (c.stats.chars < 150 * Math.max(1, c.pages)) return { scanned: true, pages: c.pages, text: plain(lay) };          // 字很少：當論文讀不了，但記事本匯入還是拿得到那幾行字
    var paras = c.paras;                                                     // 每一段的字和頁碼：「看原文」用，不放在架構卡裡
    delete c.paras;
    return { card: c, text: plain(lay), paras: paras, problems: doc.problems };
  }
  function read(bytes, inflate, debug) { return finish(new PDF(bytes, inflate), debug); }
  function browserInflate(bytes) {
    var rd = new root.Response(bytes).body.pipeThrough(new root.DecompressionStream("deflate")).getReader(), got = [], size = 0;
    function all() { var out = new Uint8Array(size), p = 0; got.forEach(function (c) { out.set(c, p); p += c.length; }); return out; }
    function next() {
      return rd.read().then(function (r) {
        if (r.done) return all();
        size += r.value.length;
        if (size > 60e6) { rd.cancel(); return all(); }
        got.push(r.value);
        return next();
      }, function (e) { if (size) return all(); throw e; });          // 壓縮資料後面多了幾個字會報錯：已經解出來的照用
    }
    return next();
  }
  function readBytes(bytes, inflateAsync) {
    var pdf = new PDF(bytes, null);
    if (pdf.encrypted) return Promise.resolve({ encrypted: true });
    return pdf.fill(inflateAsync, "ObjStm").then(function () { pdf.expand(); return pdf.fill(inflateAsync); }).then(function () { return finish(pdf); });
  }
  var MAX = 60e6;
  function readFile(file) {
    if (!root.DecompressionStream) return Promise.reject(new Error("這個瀏覽器太舊，讀不了 PDF 的字"));
    if (file.size > MAX) return Promise.reject(new Error("這個 PDF 太大了（超過 " + Math.round(MAX / 1e6) + " MB），先不讀裡面的字"));
    return file.arrayBuffer().then(function (buf) { return readBytes(new Uint8Array(buf), browserInflate); });
  }

  return { read: read, readBytes: readBytes, readFile: readFile, splitSentences: splitSentences, capSplit: capSplit, MAX: MAX };
});
