/* 背景和頭像的照片（v0.51.0）：放很多張，每天自己換。規則照使用者在 Tallomi 用慣的那一套。
 * - 每天換：每一頁各抽一張，整天不變；同一天各頁不重複（照片比頁數多的時候）；同一頁不會連兩天一樣；背景和頭像不會是同一張。
 *   抽哪一張只看日期、哪一頁、有哪些照片，不用記、不用連網，電腦和手機算出來一樣。
 * - 自己換的可以只換今天，明天照常；也可以固定。
 * - 照片只在自己的裝置上；清單只有代號和位置，不記檔名。不進日誌的資料、備份檔、Yeep Hub 卡片。
 * 上半是規則（node 也能跑，album.py 有同樣的 clean／merge），下半是照片放在哪裡。
 */
(function (root) {
  "use strict";
  var A = {}, ID = /^[a-z0-9]{3,32}$/, YMD = /^\d{4}-\d\d-\d\d$/;
  A.PAGES = ["day", "todos", "journal", "lit", "samples", "book", "week", "settings"];
  A.MAX = 300;                                                 // 最多幾張
  A.MID = [50, 32, 100];                                       // 位置：左右 %、上下 %（人像的臉多半在上面三分之一）、放大 %

  // ------------------------------------------------------------ 清單的格式（album.py 一樣；tests/fixtures/album.json 兩邊都讀）
  function int(v, lo, hi, def) { return typeof v === "number" && isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : def; }
  function place(v) { return Array.isArray(v) && v.length === 3 ? [int(v[0], 0, 100, 50), int(v[1], 0, 100, 32), int(v[2], 100, 400, 100)] : A.MID.slice(); }
  function pages(raw, none) {
    var out = {};
    if (raw && typeof raw === "object") A.PAGES.forEach(function (p) { var v = raw[p]; if (typeof v === "string" && (ID.test(v) || (none && v === "-"))) out[p] = v; });
    return out;
  }
  /** 看不懂的回 null。k：p 照片、s 怎麼換、d 今天自己換的。 */
  A.clean = function (raw) {
    if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !ID.test(raw.id)) return null;
    if (typeof raw.u !== "number" || !isFinite(raw.u) || raw.u < 0 || typeof raw.by !== "string") return null;
    var o = { id: raw.id, k: raw.k, u: Math.floor(raw.u), by: raw.by.slice(0, 32) };
    if (raw.k === "p") {
      if (raw.x === 1) { o.x = 1; return o; }
      o.c = int(raw.c, 0, 9e15, o.u);
      o.bg = raw.bg === 1 ? 1 : 0; o.av = raw.av === 1 ? 1 : 0;
      o.pos = place(raw.pos); o.cut = place(raw.cut);
      var m = raw.m;
      if (m && typeof m === "object") o.m = { d: int(m.d, 0, 255, 0), b: int(m.b, 0, 255, 255), t: /^#[0-9a-f]{6}$/.test(m.t) ? m.t : "#808080", h: int(m.h, 0, 359, 0), s: int(m.s, 0, 100, 0) };
      if (A.film(raw.f)) { o.f = [raw.f[0], raw.f[1]]; o.bg = 0; if (typeof raw.h === "string" && /^[0-9a-f]{22}$/.test(raw.h)) o.h = raw.h; }      // 會動的（v0.53.0）：[幾格, 一格幾毫秒]，只當頭像
      return o;
    }
    if (raw.k === "s" && raw.id === "set") {
      o.how = raw.how === "page" || raw.how === "one" ? raw.how : "day";
      o.one = typeof raw.one === "string" && ID.test(raw.one) ? raw.one : "";
      o.avone = typeof raw.avone === "string" && ID.test(raw.avone) ? raw.avone : "";
      o.pages = pages(raw.pages, true);
      return o;
    }
    if (raw.k === "d" && raw.id === "today") {
      if (typeof raw.day !== "string" || !YMD.test(raw.day)) return null;
      o.day = raw.day; o.bg = pages(raw.bg); o.av = pages(raw.av);
      return o;
    }
    return null;
  };
  A.film = function (f) { return Array.isArray(f) && f.length === 2 && f[0] === Math.floor(f[0]) && f[1] === Math.floor(f[1]) && f[0] >= 8 && f[0] <= 96 && f[0] % 8 === 0 && f[1] >= 40 && f[1] <= 2000; };
  A.newer = function (a, b) { return !b || a.u > b.u || (a.u === b.u && a.by > b.by); };
  /** 把 list 併進 book（id → 那一項），→ 真的換掉的那幾項。 */
  A.merge = function (book, list) {
    var out = [];
    (list || []).forEach(function (raw) { var o = A.clean(raw); if (o && A.newer(o, book[o.id])) { book[o.id] = o; out.push(o); } });
    return out;
  };
  A.photos = function (book) {                                 // 先放的在前：兩台排出來要一樣，抽籤才會一樣
    return Object.keys(book).map(function (k) { return book[k]; }).filter(function (o) { return o.k === "p" && !o.x; }).sort(function (a, b) { return a.c - b.c || (a.id < b.id ? -1 : 1); });
  };

  // ------------------------------------------------------------ 今天這一頁放哪一張
  function hash(s) { var x = 2166136261; for (var i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; }
  function shuffled(n, seed) {
    var p = [], x = hash(seed) || 1, i, j, t;
    for (i = 0; i < n; i++) p.push(i);
    for (i = n - 1; i > 0; i--) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0; j = x % (i + 1); t = p[i]; p[i] = p[j]; p[j] = t; }
    return p;
  }
  function dayNo(ymd) { return Math.round(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 864e5); }
  function step(n, seed, ymd) {                                // 今天往前挪幾格：n 天輪過每一格一次，而且不會和昨天一樣
    var d = dayNo(ymd), round = Math.floor(d / n), p, last;
    if (n === 2) return (d + hash(seed)) % 2;
    p = shuffled(n, round + "|" + seed); last = shuffled(n, (round - 1) + "|" + seed)[n - 1];
    if (p[0] === last) { p[0] = p[1]; p[1] = last; }
    return p[d % n];
  }
  /** 先把照片洗好牌、一頁發一張，每天整副往前挪：同一天各頁不重複，同一頁不會連兩天一樣。 */
  A.draw = function (ids, page, kind, ymd) {
    var n = ids.length, all = ids.join(","), at = A.PAGES.indexOf(page);
    if (n < 2) return ids[0] || "";
    return ids[shuffled(n, kind + "|" + all)[(Math.max(0, at) + step(n, kind + "|all", ymd)) % n]];
  };
  function set(book) { return book.set || { how: "day", one: "", avone: "", pages: {} }; }
  function today(book, kind, page, ymd) { var t = book.today; return t && t.day === ymd ? t[kind][page] || "" : ""; }
  A.pool = function (book, kind) { return A.photos(book).filter(function (o) { return o[kind]; }).map(function (o) { return o.id; }); };
  function has(book, id) { var o = book[id]; return !!o && o.k === "p" && !o.x; }
  /** 照「怎麼換」從 ids 裡挑。 */
  function deal(s, ids, page, kind, ymd) {
    var one = kind === "bg" ? s.one : s.avone;
    if (!ids.length) return "";
    if (s.how === "one") return ids.indexOf(one) >= 0 ? one : ids[0];
    if (s.how === "page") return ids[(Math.max(0, A.PAGES.indexOf(page)) + (kind === "bg" ? 0 : 1)) % ids.length];
    return A.draw(ids, page, kind, ymd);
  }
  /** 今天這一頁的背景（""：沒有）。ok(id)：這台現在拿得到的；先照全部的抽（每台算出來才一樣），抽到的拿不到才從拿得到的裡面換一張。 */
  A.bg = function (book, page, ymd, ok) {
    var s = set(book), own = s.pages[page], pick = today(book, "bg", page, ymd), ids = A.pool(book, "bg"), got;
    if (has(book, pick) && (!ok || ok(pick))) return pick;
    if (own === "-") return "";
    if (has(book, own) && (!ok || ok(own))) return own;
    got = deal(s, ids, page, "bg", ymd);
    return !got || !ok || ok(got) ? got : deal(s, ids.filter(ok), page, "bg", ymd);
  };
  A.av = function (book, page, ymd, ok) {
    var s = set(book), pick = today(book, "av", page, ymd), ids = A.pool(book, "av"), bg = A.bg(book, page, ymd, ok);
    function from(l) {
      var got = deal(s, l, page, "av", ymd);
      return got && got === bg && l.length > 1 && s.how !== "one" ? l[(l.indexOf(got) + 1) % l.length] : got;      // 頭像和背景不要是同一張
    }
    if (has(book, pick) && (!ok || ok(pick))) return pick;
    var got = from(ids);
    return !got || !ok || ok(got) ? got : from(ids.filter(ok));
  };
  /** 手機今天要用的：每一頁的背景（大的）、頭像（小的就夠：最大也才 68 點）。 */
  A.want = function (book, ymd) {
    var full = [], small = [];
    A.PAGES.forEach(function (p) {
      var b = A.bg(book, p, ymd), a = A.av(book, p, ymd);
      if (b && full.indexOf(b) < 0) full.push(b);
      if (a && small.indexOf(a) < 0) small.push(a);
    });
    return { full: full, small: small };
  };

  // ------------------------------------------------------------ 看得到照片、字也要清楚
  function lin(v) { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }
  function lum(c) { return .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2]); }
  A.rgb = function (hex) { return [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); }); };
  function ratio(a, b) { a = lum(a); b = lum(b); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); }
  /** 卡片至少要多實（0–1），這幾種字疊在照片最暗（深色模式：最亮）的地方才還有 4.5 的對比。m 沒有量過就當最糟的。 */
  A.cover = function (m, card, inks, dark) {
    var v = m ? (dark ? m.b : m.d) : dark ? 255 : 0, a, bg, i, ok;
    for (a = .4; a < 1; a += .02) {
      bg = card.map(function (c) { return c * a + v * (1 - a); });
      ok = true;
      for (i = 0; i < inks.length && ok; i++) ok = ratio(inks[i], bg) >= 4.5;
      if (ok) return Math.round(a * 100) / 100;
    }
    return 1;
  };
  /** 照片上直接放白字：要蓋多黑（0–1）。need：小字 4.5、很大的字 3。 */
  A.shade = function (m, need) {
    var v = m ? m.b : 255, a;
    for (a = .2; a < .9; a += .02) if (ratio([255, 255, 255], [10, 14, 24].map(function (c) { return c * a + v * (1 - a); })) >= (need || 4.5)) break;
    return Math.round(a * 100) / 100;
  };
  /** 直的畫面放橫的照片：鋪滿會裁掉四成以上、又放大到糊掉（使用者 2026-12-29 的手機）→ 改成整張放在最上面。iw, ih 照片；sw, sh 畫面。 */
  A.whole = function (iw, ih, sw, sh) { return sh > sw && iw > 0 && ih > 0 && (sw / sh) / (iw / ih) < .6; };
  /** 狀態列（時鐘、電量）後面的顏色：照片上緣的顏色，調到黑字、白字都還看得到（iPhone 用哪一種字不是我們決定的）。淺色只會調亮、深色只會調暗。 */
  A.edge = function (c, dark) {
    var to = dark ? 0 : 255, t = 0, v = c;
    while (t < 1 && (dark ? lum(v) > .18 : lum(v) < .18)) { t += .04; v = c.map(function (x) { return Math.round(x + (to - x) * t); }); }
    return "#" + v.map(function (x) { return ("0" + Math.max(0, Math.min(255, Math.round(x))).toString(16)).slice(-2); }).join("");
  };
  /** 「看起來像什麼」：9×8 的小圖（RGBA）→ 22 個字（64 格左右誰比較亮＋平均顏色）。同一張照片縮過、重存過還是差不多。只在比對時算，不存、不傳。 */
  A.looks = function (px) {
    function l(x, y) { var i = (y * 9 + x) * 4; return .299 * px[i] + .587 * px[i + 1] + .114 * px[i + 2]; }
    function hex(v) { return ("0" + v.toString(16)).slice(-2); }
    var out = "", avg = [0, 0, 0], x, y, b, i;
    for (y = 0; y < 8; y++) { for (b = 0, x = 0; x < 8; x++) b = b << 1 | (l(x, y) > l(x + 1, y) + 2 ? 1 : 0); out += hex(b); }      // 差不到 2 的當一樣亮：天空、白牆才不會因為重存過就跳來跳去
    for (i = 0; i < 288; i++) if (i % 4 < 3) avg[i % 4] += px[i] / 72;
    return out + avg.map(function (v) { return hex(Math.round(v)); }).join("");
  };
  /** 兩張是不是同一張：64 格最多差 3 格，平均顏色每一色最多差 10（和 Tallomi 一樣）。 */
  A.alike = function (a, b) {
    var n = 0, i, x;
    if (!a || !b || a.length !== 22 || b.length !== 22) return false;
    for (i = 16; i < 22; i += 2) if (Math.abs(parseInt(a.substr(i, 2), 16) - parseInt(b.substr(i, 2), 16)) > 10) return false;
    for (i = 0; i < 16; i += 2) for (x = parseInt(a.substr(i, 2), 16) ^ parseInt(b.substr(i, 2), 16); x; x >>= 1) n += x & 1;
    return n <= 3;
  };
  /** 幾乎一片同色（影片從全黑開始）：看不出是哪一支，不能拿來認。 */
  A.plain = function (a) { var n = 0, i, x; for (i = 0; i < 16; i += 2) for (x = parseInt(a.substr(i, 2), 16); x; x >>= 1) n += x & 1; return !(n > 5); };
  /** 48×48 的小圖（RGBA）→ { d 最暗, b 最亮, t 上緣的顏色 }（各去掉 3% 極端的點）。 */
  A.measure = function (px, w) {
    var g = [], top = [0, 0, 0], n = 0, i, k;
    for (i = 0; i + 3 < px.length; i += 4) {
      g.push(.299 * px[i] + .587 * px[i + 1] + .114 * px[i + 2]);
      if (i / 4 < w * 3) { for (k = 0; k < 3; k++) top[k] += px[i + k]; n++; }
    }
    g.sort(function (a, b) { return a - b; });
    return { d: Math.round(g[Math.floor(g.length * .03)]), b: Math.round(g[Math.ceil(g.length * .97) - 1]), t: "#" + top.map(function (v) { return ("0" + Math.round(v / n).toString(16)).slice(-2); }).join("") };
  };

  if (typeof module !== "undefined" && module.exports) { module.exports = A; return; }

  // ------------------------------------------------------------ 照片放在哪裡
  // 電腦：那台電腦的 Daybook 資料夾裡的 art（album.py；不在會同步的資料夾）。手機：自己的一個資料庫（不動 daybook 的版本號，退回舊版才打得開）。示範：只在記憶體。
  var S = root.DaybookStore, P = root.DaybookPics, C = root.DaybookCore, db = null, opening = null, mine = {}, urls = {}, order = [], KEEP = 60;
  A.book = {}; A.ready = false;
  A.here = {};                                                 // 手機：id → 1 只有縮圖、2 大的也有
  A.pull = null;                                               // 向電腦拿一張（sync.js 接上；只放記憶體）
  A.linked = function () { return false; };                    // 現在連得到電腦嗎（公開網站上、沒配對的永遠是 false）
  A.moved = function () {};                                    // 這台改了東西

  function open() {
    if (db || !root.indexedDB) return Promise.resolve(db);
    return (opening = opening || new Promise(function (resolve) {
      var req, t = root.setTimeout(function () { opening = null; resolve(null); }, 4000);
      try { req = root.indexedDB.open("daybook-art", 1); } catch (e) { resolve(null); return; }
      req.onupgradeneeded = function () { req.result.createObjectStore("pics", { keyPath: "id" }); };
      req.onsuccess = function () { root.clearTimeout(t); db = req.result; db.onversionchange = function () { db.close(); db = null; opening = null; }; resolve(db); };
      req.onerror = req.onblocked = function () { root.clearTimeout(t); opening = null; resolve(null); };
    }));
  }
  function tx(mode, work) {
    return open().then(function (d) {
      if (!d) throw new Error("這個瀏覽器沒有地方放照片");
      return new Promise(function (resolve, reject) {
        var t = d.transaction(["pics"], mode), out = work(t.objectStore("pics"));
        t.oncomplete = function () { resolve(out && out.result); };
        t.onerror = t.onabort = function () { reject(t.error || new Error("照片存不進來：空間可能不夠")); };
      });
    });
  }
  function pc() { return S.mode === "pc" && !S.demo; }

  A.load = function () {
    if (S.demo) { A.ready = true; return Promise.resolve(); }
    if (pc()) return S.call("/api/art").then(function (r) { var n = A.merge(A.book, r.items).length; S.artSeen = r.rev; A.ready = true; return n > 0; });
    return S.meta("art").then(function (list) { A.merge(A.book, list || []); return tx("readonly", function (o) { return o.getAll ? o.getAll() : null; }); }).then(function (all) {
      A.here = {};
      (all || []).forEach(function (r) { A.here[r.id] = r.full ? 2 : 1; });
      A.ready = true;
    });
  };
  function keepList() { return S.demo || pc() ? Promise.resolve() : S.meta("art", Object.keys(A.book).map(function (k) { return A.book[k]; })); }
  /** 從電腦（或另一個視窗）來的清單 → 有沒有變。 */
  A.take = function (list) {
    var got = A.merge(A.book, list);
    if (!got.length) return Promise.resolve(false);
    return each(got.filter(function (o) { return o.x; }), function (o) { return A.forget(o.id, true); }).then(keepList).then(function () { return true; });
  };
  /** 這台自己改的：給要改的欄位，時間和誰改的由這裡寫。 */
  A.edit = function (id, k, f) {
    var was = A.book[id] || { id: id, k: k }, o = {}, x;
    for (x in was) o[x] = was[x];
    for (x in f) o[x] = f[x];
    o.u = Math.max(Date.now(), (was.u || 0) + 1); o.by = S.device || "x";
    o = A.clean(o);
    if (!o) return Promise.resolve();
    A.book[id] = o;
    return (pc() ? S.call("/api/art", { items: [o] }).then(function (r) { S.artSeen = r.rev; }) : keepList()).then(function () { A.moved(); });
  };
  /** 只換今天：昨天的不用留。 */
  A.pickToday = function (kind, page, id) {
    var ymd = S.today(), t = A.book.today, f = { day: ymd, bg: {}, av: {} };
    if (t && t.day === ymd) { f.bg = pages(t.bg); f.av = pages(t.av); }
    if (id) f[kind][page] = id; else delete f[kind][page];
    return A.edit("today", "d", f);
  };
  A.choose = function (f) { var s = set(A.book); return A.edit("set", "s", { how: f.how || s.how, one: f.one === undefined ? s.one : f.one, avone: f.avone === undefined ? s.avone : f.avone, pages: f.pages || s.pages }); };
  A.set = function () { return set(A.book); };

  function each(list, fn) { return list.reduce(function (p, x) { return p.then(function () { return fn(x); }); }, Promise.resolve()); }
  A.each = each;

  /** 存一張（手機、電腦都一樣）：先放照片再記清單，中間斷掉也只是多一個檔，不會有一格是空的。 */
  A.store = function (pic) {
    if (S.demo) { mine[pic.id] = pic; return Promise.resolve(); }
    if (pc()) return Promise.all([P.base64(pic.full), P.base64(pic.thumb)]).then(function (b) { return S.call("/api/art-pic", { id: pic.id, full: b[0], thumb: b[1] }); });
    return Promise.all([pic.full ? P.buffer(pic.full) : null, P.buffer(pic.thumb)]).then(function (b) {
      return tx("readwrite", function (o) { o.put({ id: pic.id, full: b[0], thumb: b[1] }); }).then(function () { A.here[pic.id] = b[0] ? 2 : 1; });
    });
  };
  A.add = function (file, as) {
    if (A.photos(A.book).length >= A.MAX) return Promise.reject(new Error("最多放 " + A.MAX + " 張"));
    return P.art(file).then(function (pic) { return A.put(pic, as); });
  };
  /** 做好的照片（或會動的頭像：pic.f）→ 存起來、記進清單。 */
  A.put = function (pic, as) {
    if (A.photos(A.book).length >= A.MAX) return Promise.reject(new Error("最多放 " + A.MAX + " 張"));
    pic.id = C.newId();
    return A.store(pic).then(function () { return A.edit(pic.id, "p", { c: Date.now(), bg: as === "av" ? 0 : 1, av: as === "bg" ? 0 : 1, m: pic.m, f: pic.f, h: pic.h }); }).then(function () { return pic.id; });
  };
  /** 覆蓋：剛放好的 now 換到 old 的位置，用途、位置、固定在哪一頁、今天選的都照舊，old 刪掉。 */
  A.swap = function (old, now) {
    var o = A.book[old], s = set(A.book), t = A.book.today;
    if (old === now || !has(A.book, old) || !has(A.book, now)) return Promise.resolve();
    function to(map) { var out = {}, x; for (x in map) out[x] = map[x] === old ? now : map[x]; return out; }
    return A.edit(now, "p", { c: o.c, bg: o.bg, av: o.av, pos: o.pos, cut: o.cut }).then(function () {
      if (s.one === old || s.avone === old || Object.keys(s.pages).some(function (p) { return s.pages[p] === old; })) return A.choose({ one: s.one === old ? now : s.one, avone: s.avone === old ? now : s.avone, pages: to(s.pages) });
    }).then(function () { if (t) return A.edit("today", "d", { bg: to(t.bg), av: to(t.av) }); }).then(function () { return A.remove(old); });
  };
  function row(id) { return tx("readonly", function (o) { return o.get(id); }).catch(function () { return null; }); }
  /** → 照片（Blob）或 null。大的不在手機上就向電腦拿；拿不到回 null。 */
  A.blob = function (id, small) {
    if (S.demo) return Promise.resolve(mine[id] ? (small ? mine[id].thumb : mine[id].full) : null);
    if (!has(A.book, id)) return Promise.resolve(null);        // 剛刪掉的：不用再去問
    if (pc()) return S.blob("/api/art-pic?" + (small ? "s=1&" : "") + "id=" + id).catch(function () { return null; });
    return row(id).then(function (r) {
      var b = r && (small ? r.thumb : r.full);
      if (b) return new root.Blob([b], { type: "image/jpeg" });
      return A.pull && A.linked() ? A.pull(id, small).catch(function () { return null; }) : null;
    });
  };
  /** 網址不要了：晚五秒才收。馬上收的話，畫面上剛要讀它的那一格會讀不到（刪掉、覆蓋一張照片的那一瞬間；v0.58.0）。 */
  function letGo(u) { if (u) root.setTimeout(function () { root.URL.revokeObjectURL(u); }, 5000); }
  /** → 可以放進 <img> 的網址；同一張只做一次，太多時把最久沒用的放掉。 */
  A.url = function (id, small) {
    var key = id + (small ? "|s" : "");
    if (!urls[key]) urls[key] = A.blob(id, small).then(function (b) { if (!b) { delete urls[key]; return ""; } order.push(key); return root.URL.createObjectURL(b); });
    else if (order.indexOf(key) >= 0) { order.splice(order.indexOf(key), 1); order.push(key); }
    while (order.length > KEEP) { var old = order.shift(), p = urls[old]; delete urls[old]; if (p) p.then(letGo); }
    return urls[key];
  };
  /** 這台現在顯示得出來嗎。電腦：清單上有的都在。 */
  A.can = function (id, small) { return S.demo ? !!mine[id] : pc() || A.linked() || (A.here[id] || 0) >= (small ? 1 : 2); };
  /** 只從這台拿掉（old：連縮圖也拿掉）。 */
  A.forget = function (id, all) {
    [id, id + "|s"].forEach(function (k) { if (urls[k] && (all || k === id)) { urls[k].then(letGo); delete urls[k]; order = order.filter(function (x) { return x !== k; }); } });
    if (S.demo) { delete mine[id]; return Promise.resolve(); }
    if (pc()) return Promise.resolve();                        // 電腦的檔由 album.py 在收到「刪掉」時拿掉
    if (all) return tx("readwrite", function (o) { o.delete(id); }).then(function () { delete A.here[id]; }, function () {});
    return row(id).then(function (r) { if (!r || !r.full) return; return tx("readwrite", function (o) { o.put({ id: id, full: null, thumb: r.thumb }); }).then(function () { A.here[id] = 1; }); });
  };
  /** 手機：和電腦對一次。照使用者同意的範圍（docs/隱私.md）：手機上放的送一份過去；只拿今天要用的；今天的都拿齊了，才把用不到、而且電腦確定有的從手機拿掉。
   *  io：{ list(body)、up(id, full, thumb)、down(id, small) }（sync.js 給）；mem：{ epoch, rev, sent: { id: 時間|誰改的 } }，存在這支手機。→ 有沒有變。 */
  function mark(o) { return o.u + "|" + o.by; }
  /** 不用問電腦就知道有事要做：這支手機改過、換了一天、上次沒拿齊。 */
  function mineToTell(mem) { return Object.keys(A.book).map(function (k) { return A.book[k]; }).filter(function (o) { return !o.f && mem.sent[o.id] !== mark(o); }); }      // 會動的頭像（o.f）不共用：使用者只同意了照片（docs/隱私.md）
  A.due = function (mem) { return mem.day !== S.today() || mineToTell(mem).length > 0; };
  A.sync = function (io, mem) {
    var changed = false, w, late = [];
    function raw(id) { return row(id).then(function (r) { return r && r.full ? r : null; }); }
    function send(id) {
      mem.up = mem.up || {};
      if (mem.up[id] === S.today()) return null;               // 一張一天最多送一次：電腦沒收（滿了）也不會一直重送
      mem.up[id] = S.today();
      return raw(id).then(function (r) { return r ? io.up(id, new root.Blob([r.full], { type: "image/jpeg" }), new root.Blob([r.thumb], { type: "image/jpeg" })) : null; }).then(null, function (e) { delete mem.up[id]; throw e; });
    }
    function mine2(id) { return A.here[id] === 2 && has(A.book, id) && !A.book[id].f; }
    var list = mineToTell(mem);
    // 先送照片再送清單：中間斷掉，電腦也不會有一格是空的
    return each(list.filter(function (o) { return o.k === "p" && !o.x && !mem.sent[o.id] && A.here[o.id] === 2; }), function (o) { return send(o.id); }).then(function () {
      return io.list({ epoch: mem.epoch || "", rev: mem.rev || 0, items: list, ids: Object.keys(A.here).filter(mine2) });
    }).then(function (r) {
      list.forEach(function (o) { mem.sent[o.id] = mark(o); });
      mem.epoch = r.epoch; mem.rev = r.rev;
      return A.take(r.items).then(function (c) {
        changed = c;
        (r.items || []).forEach(function (o) { var got = A.book[o.id]; if (got) mem.sent[o.id] = got.u === o.u && got.by === o.by ? mark(got) : ""; });
        // 電腦那邊沒有原檔的（換了電腦、資料夾被清掉）：再送一次
        return each(Object.keys(A.here).filter(function (id) { return mine2(id) && !(r.have || {})[id]; }), send).then(function () { return r.have || {}; });
      });
    }).then(function (have) {
      w = A.want(A.book, S.today());
      function lack(id) { return !A.here[id] || (w.full.indexOf(id) >= 0 && A.here[id] !== 2); }
      return each(w.full.concat(w.small.filter(function (id) { return w.full.indexOf(id) < 0; })), function (id) {
        if (!lack(id)) return null;
        var big = w.full.indexOf(id) >= 0;
        return Promise.all([io.down(id, true), big ? io.down(id, false) : null]).then(function (b) {
          if (!b[0] || (big && !b[1])) { late.push(id); return null; }
          changed = true;
          return A.store({ id: id, thumb: b[0], full: b[1] });
        });
      }).then(function () {
        if (late.length) return null;                          // 還沒拿齊：昨天的先留著
        return each(Object.keys(A.here), function (id) {
          var big = w.full.indexOf(id) >= 0, any = big || w.small.indexOf(id) >= 0;
          if (A.book[id] && A.book[id].f) return null;         // 會動的只有這一份，不拿掉
          if (big || (any && A.here[id] === 1)) return null;
          if (A.here[id] === 1) return A.forget(id, true);     // 只有縮圖：原檔本來就在電腦上
          return raw(id).then(function (r) { return r && have[id] === r.full.byteLength ? A.forget(id, !any) : null; });      // 電腦上的一樣大才拿掉；問不到、不一樣就留著
        });
      });
    }).then(function () { mem.day = late.length ? "" : S.today(); return changed; });
  };
  /** 使用者按了刪除（問過了）。 */
  A.remove = function (id) { return A.edit(id, "p", { x: 1 }).then(function () { return A.forget(id, true); }); };

  root.DaybookAlbum = A;
})(typeof self !== "undefined" ? self : this);
