/* Daybook 核心邏輯：資料格式、合併、待辦、日誌、搜尋、匯出匯入。
 *
 * 不碰畫面、不碰儲存、不連網：瀏覽器（window.DaybookCore）和 node（require，給 tests/core.test.js）都能用。
 * 電腦版的 daybook/store.py 有同一套「誰比較新」的規則（newer），兩邊要一致（tests/test_store.py 會比）。
 *
 * 一個項目（item）：
 *   共用   id（小寫英數 8～32 字）、t（todo 待辦／note 日誌／page 記事本／event 行程）、u（最後改的時間，毫秒）、
 *          by（哪台裝置改的）、c（建立時間）、x（1 = 已刪除，只留這幾個欄位）
 *   todo   text、date（YYYY-MM-DD，"" = 沒排日期）、done、doneOn（哪一天做完）、rep（""／day／week／month）、
 *          src（從哪一項重複來的）、tags
 *          fix（每月固定，只有 rep = month 才有）= { day 每月幾號（31 = 月底）, mon 這一筆是哪個月的（YYYY-MM）,
 *          amt 金額（可以沒有）, auto 1 = 自動扣款, grp pay 繳費／inv 投資（可以沒有）}
 *   note   date、time（HH:MM）、kind（log／exp／idea／meet／lit）、text、tags
 *   page   title、text、pin、tags
 *   event  行程（v0.36.0）：text（一行，最多 120 字）、date、at（HH:MM，可以沒有）。和 Tallomi 互相顯示的只有這種（daybook/tallomi.py）；沒有標籤、不能放照片和檔案
 * 合併：同一個 id 留 u 比較大的；u 一樣比 by（字串大的贏）。刪除也是一筆（x = 1），所以刪掉的不會被舊資料救回來。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DaybookCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var FORMAT = 15;                                                      // 2：照片（pics）、日誌範本（tpl）；3：待辦的提醒時間（at）；4：記事的照片、從哪一版改來的（b）；5：照片說明（caps）、同時改的另一版是誰的（of）；6：每月固定（fix）。舊的檔照讀；7：附的檔案（files）；8：文獻的那一頁可以放 30 個檔（補充資料、截圖多），其他照舊 12 個；9：行程（event）；10：待辦釘在哪一天的最上面（top）；11：每週重複可以選好幾天（wd）、每兩週（ev）；12：行程提早幾分鐘提醒（rem）；13：行程可以重複（rep、wd、ev、till、skip）、到幾點（end）；14：在「今天」倒數的行程（cd）；15：待辦也能倒數
  var TYPES = ["todo", "note", "page", "event"];
  var KINDS = [
    { id: "log", name: "一般" },
    { id: "exp", name: "實驗" },
    { id: "idea", name: "想法" },
    { id: "meet", name: "組會" },
    { id: "lit", name: "文獻" }
  ];
  var REPS = [
    { id: "", name: "不重複" },
    { id: "day", name: "每天" },
    { id: "week", name: "每週" },
    { id: "month", name: "每月" }
  ];
  var WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
  var MAX = { todo: 500, text: 20000, title: 120, tags: 20, by: 40, pics: 12, cap: 200, files: 12, litFiles: 30, fname: 120, fbytes: 200 * 1048576, skip: 120 };
  var DAY_MS = 86400000;

  // ---------------------------------------------------------------- 日期（一律用「YYYY-MM-DD」字串，不跨時區）
  function pad(n) { return (n < 10 ? "0" : "") + n; }

  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }

  function hm(d) { return pad(d.getHours()) + ":" + pad(d.getMinutes()); }

  function parseYmd(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3], 12, 0, 0, 0);          // 中午：加減天數時不會被日光節約時間推到前一天
    return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d : null;
  }

  function isYmd(s) { return parseYmd(s) !== null; }

  function isHm(s) { return typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s); }

  function addDays(s, n) {
    var d = parseYmd(s);
    d.setDate(d.getDate() + n);
    return ymd(d);
  }

  function diffDays(a, b) {                                             // b 比 a 晚幾天
    return Math.round((parseYmd(b).getTime() - parseYmd(a).getTime()) / DAY_MS);
  }

  function addMonths(s, n) {                                            // 31 號加一個月 → 那個月的最後一天
    var d = parseYmd(s), day = d.getDate();
    var t = new Date(d.getFullYear(), d.getMonth() + n, 1, 12);
    var last = new Date(t.getFullYear(), t.getMonth() + 1, 0, 12).getDate();
    t.setDate(Math.min(day, last));
    return ymd(t);
  }

  /** 行程提早幾分鐘提醒：沒選過的是 10 分鐘；-1＝不提醒。 */
  var LEADS = [0, 10, 60, -1], LEAD = 10;
  function leadOf(it) { return it.t !== "event" || !it.at ? -1 : LEADS.indexOf(it.rem) >= 0 ? it.rem : LEAD; }
  /** 這個行程現在該不該提醒：該 → 還有幾分鐘開始（0 以下＝開始了），不該 → null。開始超過 30 分鐘就不說了。now 是 Date（半夜的行程，提醒可能落在前一天）。 */
  function eventDue(it, now) {
    var lead = leadOf(it), d, left;
    if (lead < 0 || it.x) return null;
    d = parseYmd(it.date); d.setHours(+it.at.slice(0, 2), +it.at.slice(3), 0, 0);
    left = Math.ceil((d.getTime() - now.getTime()) / 60000);
    return left <= lead && left > -30 ? left : null;
  }

  function diffMin(a, b) { return (+b.slice(0, 2) * 60 + +b.slice(3)) - (+a.slice(0, 2) * 60 + +a.slice(3)); }      // "09:30" → "10:00" 是 30

  function weekday(s) { return WEEKDAYS[parseYmd(s).getDay()]; }

  function fmtShort(s) { var d = parseYmd(s); return (d.getMonth() + 1) + "/" + d.getDate(); }

  function fmtLong(s) {
    var d = parseYmd(s);
    return d.getFullYear() + " 年 " + (d.getMonth() + 1) + " 月 " + d.getDate() + " 日　星期" + WEEKDAYS[d.getDay()];
  }

  /** 相對今天的說法：今天、明天、昨天、後天，其他寫 12/25（三）；不同年多寫年份。 */
  function fmtRel(s, today) {
    var n = diffDays(today, s);
    if (n === 0) return "今天";
    if (n === 1) return "明天";
    if (n === -1) return "昨天";
    if (n === 2) return "後天";
    var d = parseYmd(s), t = parseYmd(today);
    var base = fmtShort(s) + "（" + WEEKDAYS[d.getDay()] + "）";
    return d.getFullYear() === t.getFullYear() ? base : d.getFullYear() + "/" + base;
  }

  // ---------------------------------------------------------------- 小工具
  function str(v, max) { return typeof v === "string" ? v.slice(0, max) : ""; }

  function newId(rand) {
    var r = rand || Math.random, s = "";
    while (s.length < 16) s += Math.floor(r() * 36).toString(36);
    return s;
  }

  /** 從一段字算出固定的 id（重複的待辦「下一次」用：兩台裝置各自打勾會算出同一個 id，合併後只有一項）。 */
  function derivedId(text) {
    var out = "";
    for (var k = 0; k < 2; k++) {
      var h = k ? 0x811c9dc5 : 0x01000193;
      for (var i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i) + k * 31;
        h = Math.imul(h, 16777619) >>> 0;
      }
      out += ("0000000" + h.toString(36)).slice(-8);
    }
    return out;
  }

  var URL_RE = /https?:\/\/[^\s<>"'「」『』，。、；（）]+/gi;
  function noUrls(s) { return s.replace(URL_RE, function (u) { return u.replace(/[^\n]/g, " "); }); }      // 網址裡的 # 不是標籤（長度不變，位置才對得上）

  /** 網址 → { site, video, short }（只看網址本身，不連線）。 */
  function linkInfo(url) {
    var m = /^https?:\/\/([^\/?#]+)([^?#]*)/i.exec(url), host = m ? m[1].toLowerCase().replace(/^(www|m)\./, "") : "", path = m ? m[2].replace(/\/$/, "") : "";
    var known = [[/(^|\.)youtube\.com$|^youtu\.be$/, "YouTube", 1], [/(^|\.)vimeo\.com$/, "Vimeo", 1], [/(^|\.)bilibili\.com$|^b23\.tv$/, "Bilibili", 1], [/(^|\.)tiktok\.com$/, "TikTok", 1], [/(^|\.)instagram\.com$/, "Instagram", /\/(reel|tv)\//.test(path) ? 1 : 0], [/(^|\.)facebook\.com$|^fb\.watch$/, "Facebook", /watch|video|reel/.test(host + path) ? 1 : 0]];
    for (var i = 0; i < known.length; i++) if (known[i][0].test(host)) return { site: known[i][1], video: !!known[i][2], short: known[i][1] };
    try { path = decodeURIComponent(path); } catch (e) { /* 照原樣 */ }
    var s = host + path;
    return { site: host, video: /\.(mp4|mov|webm)$/i.test(path), short: s.length > 36 ? s.slice(0, 34) + "…" : s };
  }

  /** 全部的連結：[{ url, say, site, video, it }]，新的在前。say 是同一行其他的字（沒有就是空的）。 */
  function links(items) {
    var out = [];
    items.forEach(function (it) {
      if (it.x || it.of) return;
      String(it.text || "").split("\n").forEach(function (line) {
        (line.match(URL_RE) || []).forEach(function (u) {
          var i = linkInfo(u);
          out.push({ url: u, say: plain(line.replace(URL_RE, " ")).replace(/^\s*\d{1,3}[.)、]\s+/, "").replace(/\s+/g, " ").replace(/[\s：:，,\-–]+$/, "").trim(), site: i.site, video: i.video, short: i.short, it: it });
        });
      });
    });
    return out.sort(function (a, b) { return b.it.u - a.it.u; });
  }

  var TAG_RE = /#([^\s#，。、,.;；：:!?！？()（）\[\]{}<>"'「」『』\\\/]{1,30})/g;

  /** 「量 #A012 的 #降溫」→ ["A012", "降溫"]；同一個標籤（不分大小寫）只留第一次的寫法。 */
  function tagsOf(text) {
    var out = [], seen = {}, m, bare = noUrls(String(text || ""));
    TAG_RE.lastIndex = 0;
    while ((m = TAG_RE.exec(bare)) && out.length < MAX.tags) {
      var key = m[1].toLowerCase();
      if (!seen[key]) { seen[key] = 1; out.push(m[1]); }
    }
    return out;
  }

  /** 游標前面的字正在打標籤嗎：「量 #A0」→ "A0"、「量 #」→ ""，不是就 null（網址裡的 # 不算）。 */
  var TYPING_RE = /#([^\s#，。、,.;；：:!?！？()（）\[\]{}<>"'「」『』\\\/]{0,30})$/;
  function tagTyping(before) {
    var s = String(before || ""), m = TYPING_RE.exec(s);
    return m && !/:\/\/\S*$/.test(s.slice(0, m.index)) ? m[1] : null;
  }
  /** 打到一半的像哪些用過的（tags：allTags 的結果）：開頭一樣的在前，中間有的在後。少打的 0、橫線不算不一樣（#A12 → #A012），才不會變成另一個樣品。 */
  function tagNear(tags, typed, max) {
    function plain(t) { return t.toLowerCase().replace(/[-_]/g, "").replace(/(^|\D)0+(?=\d)/g, "$1"); }
    var k = String(typed || "").toLowerCase(), p = plain(k), a = [], b = [], whole = tags.some(function (t) { return t.tag.toLowerCase() === k; });      // 已經是用過的：只給更長的
    tags.forEach(function (t) {
      var l = t.tag.toLowerCase();
      if (l === k) return;
      if (l.indexOf(k) === 0 || (p && !whole && plain(l).indexOf(p) === 0)) a.push(t.tag); else if (!whole && l.indexOf(k) > 0) b.push(t.tag);
    });
    return a.concat(b).slice(0, max || 6);
  }

  /** 把一段字切成「一般的字」和「標籤」：[{ text }, { text: "#A012", tag: "A012" }]（畫面把標籤做成可以點的）。 */
  function tagSplit(text) {
    var s = String(text || ""), out = [], last = 0, m;
    TAG_RE.lastIndex = 0;
    function plainPart(t) {                                             // 網址另外切成一段（{ text, url }），畫面做成連結
      var at = 0, u;
      URL_RE.lastIndex = 0;
      while ((u = URL_RE.exec(t))) {
        if (u.index > at) out.push({ text: t.slice(at, u.index) });
        out.push({ text: u[0], url: u[0] });
        at = u.index + u[0].length;
      }
      if (at < t.length) out.push({ text: t.slice(at) });
    }
    var bare = noUrls(s);
    while ((m = TAG_RE.exec(bare))) {
      if (m.index > last) plainPart(s.slice(last, m.index));
      out.push({ text: m[0], tag: m[1] });
      last = m.index + m[0].length;
    }
    if (last < s.length) plainPart(s.slice(last));
    return out;
  }

  function kindName(id) {
    for (var i = 0; i < KINDS.length; i++) if (KINDS[i].id === id) return KINDS[i].name;
    return KINDS[0].name;
  }

  function repName(id) {
    for (var i = 0; i < REPS.length; i++) if (REPS[i].id === id) return REPS[i].name;
    return "";
  }

  /** 星期幾：1＝星期一 … 7＝星期日。 */
  function dow(d) { return parseYmd(d).getDay() || 7; }
  /** 每週哪幾天（"135"＝一、三、五）→ 排好、不重複；和那一天的星期幾一樣就不用記（＝普通的每週）。 */
  function cleanWd(raw, date) {
    if (typeof raw !== "string" || !/^[1-7]{1,20}$/.test(raw)) return "";
    var s = "1234567".split("").filter(function (c) { return raw.indexOf(c) >= 0; }).join("");
    return s === String(dow(date)) ? "" : s;
  }
  function okRep(v) { return v === "day" || v === "week" || v === "month"; }
  function weekly(o, raw) {                                            // 每週的那兩個欄位：待辦、行程一樣
    var wd = cleanWd(raw.wd, o.date);
    if (wd) o.wd = wd;
    if (raw.ev === 2) o.ev = 2;
  }
  /** 重複的說法：「每天」「每週」「每週一、三、五」「每兩週三」。每月的由畫面自己寫（要看幾號）。 */
  function repText(it) {
    if (it.rep !== "week") return repName(it.rep);
    var d = it.wd || (it.ev === 2 ? String(dow(it.date)) : ""), name = function (c) { return WEEKDAYS[+c % 7]; };
    return (it.ev === 2 ? "每兩週" : "每週") + (d.length > 2 && "1234567".indexOf(d) >= 0 ? name(d[0]) + "到" + name(d[d.length - 1]) : d.split("").map(name).join("、"));
  }

  // ---------------------------------------------------------------- 檢查、整理一個項目
  function okId(v) { return typeof v === "string" && /^[a-z0-9]{8,32}$/.test(v); }

  function okTime(v) { return typeof v === "number" && isFinite(v) && v > 0; }

  function cleanPics(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (p) { if (okId(p) && out.indexOf(p) < 0 && out.length < MAX.pics) out.push(p); });
    return out;
  }

  /** 附的檔案：[{ id, n 檔名, s 大小 }]。這裡只有名字；檔案本身在電腦的資料夾（daybook/files.py）、手機的儲存空間（files.js）。 */
  function cleanName(v) {
    var t = str(v, 400).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\\/:*?"<>|]/g, "_").trim(), dot = t.lastIndexOf("."), ext = dot > 0 && t.length - dot <= 12 ? t.slice(dot) : "";
    return (t.length > MAX.fname ? t.slice(0, MAX.fname - ext.length) + ext : t) || "檔案";      // 太長的留住副檔名
  }
  /** 一筆最多幾個檔：文獻的那一頁 30 個（主文、補充資料的 PDF 加每張圖的截圖），其他 12 個。store.py 的 max_files 要一樣。 */
  function maxFiles(id) { return /^lit[0-9a-z]{16}$/.test(id || "") ? MAX.litFiles : MAX.files; }
  function cleanFiles(list, id) {
    var out = [], seen = {}, top = maxFiles(id);
    (Array.isArray(list) ? list : []).forEach(function (f) {
      if (!f || typeof f !== "object" || !okId(f.id) || seen[f.id] || out.length >= top) return;
      seen[f.id] = 1;
      out.push({ id: f.id, n: cleanName(f.n), s: isInt(f.s, 1, 1e13) ? f.s : 0 });
    });
    return out;
  }

  /** 照片說明：照片代號 → 一句話。只留這一筆真的有的照片；都沒有 → undefined。 */
  function cleanCaps(raw, pics) {
    var out = {}, any = false;
    if (raw && typeof raw === "object") pics.forEach(function (p) {
      var t = Object.prototype.hasOwnProperty.call(raw, p) ? str(raw[p], MAX.cap).replace(/\s+/g, " ").trim() : "";
      if (t) { out[p] = t; any = true; }
    });
    return any ? out : undefined;
  }

  /** 每月固定的那幾個欄位；不完整 → undefined。 */
  function cleanFix(f) {
    if (!f || typeof f !== "object" || !isInt(f.day, 1, 31) || typeof f.mon !== "string" || !isYmd(f.mon + "-01")) return undefined;
    var o = { day: f.day, mon: f.mon };
    if (isInt(f.amt, 1, 1e9)) o.amt = f.amt;
    if (f.auto) o.auto = 1;
    if (f.grp === "pay" || f.grp === "inv") o.grp = f.grp;
    return o;
  }
  /** 行程不去的那幾天：在範圍裡的、排好、不重複；太多就留最近的。 */
  function cleanSkip(list, from, till) {
    return (Array.isArray(list) ? list : []).filter(function (d, i, a) { return isYmd(d) && d >= from && (!till || d <= till) && a.indexOf(d) === i; }).sort().slice(-MAX.skip);
  }
  function isInt(v, lo, hi) { return typeof v === "number" && Math.floor(v) === v && v >= lo && v <= hi; }

  function verOf(it) { return it.u + "|" + it.by; }

  /** 來路不明的資料（匯入的檔、別台裝置的紀錄）→ 整理好的項目；看不懂的回 null。 */
  function clean(raw) {
    if (!raw || typeof raw !== "object" || !okId(raw.id) || TYPES.indexOf(raw.t) < 0 || !okTime(raw.u)) return null;
    var o = { id: raw.id, t: raw.t, u: Math.floor(raw.u), by: str(raw.by, MAX.by), c: okTime(raw.c) ? Math.floor(raw.c) : Math.floor(raw.u) };
    if (typeof raw.b === "string" && raw.b.length <= 60 && /^\d+\|/.test(raw.b)) o.b = raw.b;      // 從哪一版改來的（時間|誰）：看得出兩台是不是同時改
    if (raw.x) { o.x = 1; return o; }
    if (okId(raw.of) && raw.of !== raw.id) o.of = raw.of;                                          // 這是「同時改的另一版」：原來那一項的 id
    var caps;
    if (o.t === "todo") {
      o.text = str(raw.text, MAX.todo).trim();
      if (!o.text) return null;
      o.date = isYmd(raw.date) ? raw.date : "";
      o.done = !!raw.done;
      o.doneOn = o.done ? (isYmd(raw.doneOn) ? raw.doneOn : (o.date || ymd(new Date(o.u)))) : "";
      o.rep = o.date && okRep(raw.rep) ? raw.rep : "";
      if (o.rep === "week") weekly(o, raw);
      if (okId(raw.src)) o.src = raw.src;
      if (o.date && isHm(raw.at)) o.at = raw.at;
      if (o.date && isYmd(raw.top)) o.top = raw.top;                                               // 釘在哪一天的最上面（「最重要的」）：過了那天自然就不算，不用清
      if (o.date && raw.cd === 1) o.cd = 1;                                                        // 在「今天」倒數還有幾天（v0.50.0）：沒排日期就沒得倒數
      var fix = o.rep === "month" ? cleanFix(raw.fix) : undefined;
      if (fix) o.fix = fix;
      o.tags = tagsOf(o.text);
    } else if (o.t === "note") {
      o.text = str(raw.text, MAX.text).trim();
      var pics = cleanPics(raw.pics);
      var files = cleanFiles(raw.files, o.id);
      if (!o.text && !pics.length && !files.length) return null;
      if (pics.length) o.pics = pics;
      if (files.length) o.files = files;
      caps = cleanCaps(raw.caps, pics);
      if (caps) o.caps = caps;
      o.date = isYmd(raw.date) ? raw.date : ymd(new Date(o.c));
      o.time = isHm(raw.time) ? raw.time : hm(new Date(o.c));
      o.kind = kindName(raw.kind) === KINDS[0].name ? "log" : raw.kind;
      o.tags = tagsOf(o.text);
    } else if (o.t === "event") {
      o.text = str(raw.text, MAX.todo).replace(/\s+/g, " ").trim().slice(0, MAX.title).trim();
      if (!o.text || !isYmd(raw.date)) return null;
      o.date = raw.date;
      if (isHm(raw.at)) o.at = raw.at;
      if (o.at && isHm(raw.end) && raw.end > o.at) o.end = raw.end;                                 // 到幾點（v0.46.0）：同一天、比開始晚才算
      if (o.at && LEADS.indexOf(raw.rem) >= 0 && raw.rem !== LEAD) o.rem = raw.rem;                 // 提早幾分鐘提醒：10 是預設，不用記；-1＝不提醒
      if (raw.cd === 1) o.cd = 1;                                                                  // 在「今天」倒數還有幾天（v0.49.0）
      if (okRep(raw.rep)) {                                                                        // 會重複的（v0.46.0）：date 是第一次，哪幾天有由 eventOn 算
        o.rep = raw.rep;
        if (o.rep === "week") weekly(o, raw);
        if (isYmd(raw.till) && raw.till >= o.date) o.till = raw.till;                               // 最後到哪天（含）
        var skip = cleanSkip(raw.skip, o.date, o.till);
        if (skip.length) o.skip = skip;                                                            // 不去的那幾天
      }
      o.tags = [];
    } else {
      o.title = str(raw.title, MAX.title).trim();
      o.text = str(raw.text, MAX.text);
      var shots = cleanPics(raw.pics);
      var docs = cleanFiles(raw.files, o.id);
      if (!o.title && !o.text.trim() && !shots.length && !docs.length) return null;
      o.pin = !!raw.pin;
      if (shots.length) o.pics = shots;
      if (docs.length) o.files = docs;
      caps = cleanCaps(raw.caps, shots);
      if (caps) o.caps = caps;
      if (raw.tpl) o.tpl = true;
      o.tags = tagsOf(o.title + " " + o.text);
    }
    return o;
  }

  // ---------------------------------------------------------------- 合併
  /** a 該不該取代 b（b 可以是 undefined）。 */
  function newer(a, b) {
    if (!b) return true;
    if (a.u !== b.u) return a.u > b.u;
    return String(a.by) > String(b.by);
  }

  /** 同一版、可是欄位比較多：我們這一份是舊版程式收下來的，看不懂的欄位（例如行程的重複）被拿掉了 → 換成完整的那一份。 */
  function fuller(a, b) {
    function n(x) { return Object.keys(x).length + (x.files ? x.files.length : 0); }
    return a.u === b.u && a.by === b.by && n(a) > n(b);
  }

  /** 把 incoming 併進 map（id → 項目，含已刪除的）。回傳真的換上去的項目。時鐘快了一天以上的時間拉回現在；
   *  pulled 給一個陣列的話，被拉回來的項目會放進去（呼叫的人把它們存起來，下次就不用再拉一次）。 */
  function merge(map, incoming, now, pulled) {
    var applied = [];
    var limit = (now || Date.now()) + DAY_MS;
    for (var i = 0; i < (incoming || []).length; i++) {
      var it = clean(incoming[i]);
      if (!it) continue;
      var late = it.u > limit;
      if (late) it.u = limit - DAY_MS;
      if (newer(it, map[it.id]) || fuller(it, map[it.id])) {
        map[it.id] = it;
        applied.push(it);
        if (late && pulled) pulled.push(it);
      }
    }
    return applied;
  }

  // ---------------------------------------------------------------- 新增、修改、刪除（都只回傳「要存的項目」，不直接改 map）
  // ctx = { now: 毫秒, dev: 裝置 id, today: "YYYY-MM-DD" }
  function stamp(next, prev, ctx) {
    next.u = prev ? Math.max(ctx.now, prev.u + 1) : ctx.now;         // 時鐘被調回去也一定比上一版新
    next.by = ctx.dev;
    if (prev) next.b = verOf(prev);
    return next;
  }

  function makeTodo(f, ctx) {
    var date = isYmd(f.date) ? f.date : "";
    return clean(stamp({ id: f.id || newId(), t: "todo", c: ctx.now, text: f.text, date: date, done: false,
                         rep: f.rep || "", wd: f.wd, ev: f.ev, src: f.src, at: f.at, cd: f.cd, fix: f.fix || (f.rep === "month" && date ? fixOf(date) : undefined) }, null, ctx));
  }

  function makeNote(f, ctx) {
    var d = new Date(ctx.now);
    return clean(stamp({ id: newId(), t: "note", c: ctx.now, text: f.text, pics: f.pics, files: f.files, caps: f.caps, kind: f.kind || "log",
                         date: isYmd(f.date) ? f.date : ctx.today, time: isHm(f.time) ? f.time : hm(d) }, null, ctx));
  }

  function makePage(f, ctx) {
    return clean(stamp({ id: newId(), t: "page", c: ctx.now, title: f.title || "", text: f.text || "", pin: !!f.pin, tpl: !!f.tpl, pics: f.pics, files: f.files, caps: f.caps }, null, ctx));
  }

  function makeEvent(f, ctx) {
    return clean(stamp({ id: f.id || newId(), t: "event", c: ctx.now, text: f.text, date: f.date, at: f.at, end: f.end, rem: f.rem, cd: f.cd, rep: f.rep, wd: f.wd, ev: f.ev, till: f.till, skip: f.skip }, null, ctx));
  }

  /** 改幾個欄位 → 新的一版（內容變成空的 → null，呼叫的人決定要不要刪）。 */
  function edit(item, patch, ctx) {
    var next = {};
    for (var k in item) next[k] = item[k];
    for (var p in patch) next[p] = patch[p];
    if (next.t === "todo" && !next.done) next.doneOn = "";
    if (next.t === "todo" && next.rep === "month" && next.date && !next.fix && item.rep !== "month") next.fix = fixOf(next.date);
    return clean(stamp(next, item, ctx));
  }

  function remove(item, ctx) {
    return stamp({ id: item.id, t: item.t, c: item.c, x: 1 }, item, ctx);
  }

  /**
   * 搬到別天（拖曳、往右滑、一次改好幾項）→ 要存的項目。每週重複的只搬這一次：這一項不再重複，下一次照原本那個星期幾另外排好
   * （以前直接改日期，會把以後每一週都搬走）。每天、每月固定的照舊只改日期（每月幾號記在 fix，不受影響）。date 空的＝沒排日期，重複的不能這樣搬。
   */
  function moveTodo(map, id, date, ctx) {
    var it = map[id], out;
    if (!it || it.x || it.t !== "todo" || it.done || it.date === date || (!date && it.rep)) return [];
    if (it.rep !== "week") return [edit(it, { date: date }, ctx)];
    if (!it.wd && weekday(it.date) === weekday(date)) return [edit(it, { date: date }, ctx)];      // 還是同一個星期幾：整串往後
    out = [edit(it, { date: date, rep: "" }, ctx)];
    makeNext(map, it, ctx, out);
    return out;
  }

  /** 下一次：{ date, fix }。每月固定的照每月幾號，其他的照星期幾。 */
  function nextOf(it, today) {
    var nf = it.rep === "month" ? nextFix(it, today) : null;
    return { date: nf ? monthDay(nf.mon, nf.day) : nextDate(it.date, it.rep, today, it), fix: nf || undefined };
  }
  /** 把下一次排出來放進 out。已經有了（別台裝置先做）就不再產生；被拿掉過的重新放回來。 */
  function makeNext(map, it, ctx, out) {
    var n = nextOf(it, ctx.today), nid = derivedId(it.id + ":" + n.date), prev = map[nid], nt;
    if (prev && !prev.x) return;
    nt = makeTodo({ id: nid, text: it.text, date: n.date, rep: it.rep, wd: it.wd, ev: it.ev, src: it.id, at: it.at, cd: it.cd, fix: n.fix }, ctx);
    if (prev && nt.u <= prev.u) nt.u = prev.u + 1;
    nt.c = nt.u;
    out.push(nt);
  }

  /** 這次跳過（v0.43.0）：不算做完，直接排到下一次。 */
  function skipTodo(map, id, ctx) {
    var it = map[id], n;
    if (!it || it.x || it.t !== "todo" || it.done || !it.rep || !it.date) return [];
    n = nextOf(it, ctx.today);
    return [edit(it, { date: n.date, fix: n.fix, top: "" }, ctx)];
  }

  /** 照現在的設定，from～to 之間還會出現哪幾天（這一項自己的那天不算；每天的不列）。只拿來顯示，不會先排出來。 */
  function comingDates(it, from, to) {
    var out = [], d = it.date, k = 0, x = it, n;
    if (it.done || !d || (it.rep !== "week" && it.rep !== "month")) return out;
    while (k++ < 400) {
      n = nextOf(x, d); d = n.date;
      if (d > to) break;
      if (d >= from) out.push(d);
      x = { date: d, rep: it.rep, wd: it.wd || (it.rep === "week" ? String(dow(it.date)) : ""), ev: it.ev, fix: n.fix };
    }
    return out;
  }

  // ---------------------------------------------------------------- 會重複的行程（v0.46.0）
  // 待辦要打勾，所以做完一次才排下一次；行程不用打勾，只存一項，哪幾天有由下面算（和 daybook/store.py 的 event_on 一樣，兩邊讀 parity.json 的 occurs）。
  /** 這個行程那天有沒有。date 那天一定算（第一次），之後照每天、每週哪幾天、每兩週、每月同一號；過了 till、skip 的那幾天不算。 */
  function eventOn(it, d) {
    if (it.skip && it.skip.indexOf(d) >= 0) return false;
    if (d === it.date) return true;
    if (!it.rep || d < it.date || (it.till && d > it.till)) return false;
    if (it.rep === "day") return true;
    if (it.rep === "month") return monthDay(d.slice(0, 7), +it.date.slice(8)) === d;
    return (it.wd || String(dow(it.date))).indexOf(String(dow(d))) >= 0 && (it.ev !== 2 || (diffDays(weekOf(it.date).from, weekOf(d).from) / 7) % 2 === 0);
  }
  /** from～to 之間有哪幾天；max：最多給幾個。 */
  function eventDays(it, from, to, max) {
    var out = [], d = from > it.date ? from : it.date, end = it.till && it.till < to ? it.till : to, k = 0;
    if (!it.rep) return it.date >= from && it.date <= to && eventOn(it, it.date) ? [it.date] : [];
    for (; d <= end && k < 1200 && out.length < (max || 1200); k++, d = addDays(d, 1)) if (eventOn(it, d)) out.push(d);
    return out;
  }
  /** day 那天起（含）最近的一次；之後沒有了 → 最後那一次。 */
  function eventNext(it, day) {
    var next = it.rep ? eventDays(it, day, addDays(day > it.date ? day : it.date, 800), 1)[0] : it.date, d, k;
    if (next) return next;
    for (d = it.till && it.till < day ? it.till : day, k = 0; d > it.date && k < 800; k++, d = addDays(d, -1)) if (eventOn(it, d)) return d;
    return it.date;
  }
  /** 在「今天」倒數的行程、待辦（v0.49.0；待辦 v0.50.0，還沒做完的才算）：還沒到的（今天也算），最近的三個。→ [{ it, date, left 還有幾天, part 從加進來那天走了多少（0–1） }]。會重複的倒數最近的那一次。 */
  function countdowns(items, today) {
    var ids = {}, list = items.filter(function (x) { return x.cd && (x.t === "event" || (x.t === "todo" && !x.done)); });
    list.forEach(function (x) { ids[x.id] = 1; });
    return list.filter(function (x) { return !(x.t === "todo" && ids[x.src]); }).map(function (x) {      // 每週重複的只搬了這一次：下一次也已經排好了，只倒數這一次
      var d = x.t === "todo" ? x.date : eventNext(x, today), made = ymd(new Date(x.c)), last = x.rep ? addDays(d, -({ day: 1, week: 7 }[x.rep] || 31)) : made, from = last > made ? last : made, all = diffDays(from, d), left = diffDays(today, d);
      return { it: x, date: d, left: left, part: all > 0 ? Math.max(0, Math.min(1, (all - left) / all)) : 1 };
    }).filter(function (r) { return r.left >= 0; }).sort(function (a, b) { return a.left - b.left || ((a.it.at || "") < (b.it.at || "") ? -1 : 1); }).slice(0, 3);
  }
  function firstTime(it, day) {                                        // day 之前還有沒有：沒有 → 改這一次以後就是改整串
    for (var d = addDays(day, -1), k = 0; d >= it.date && k < 1200; k++, d = addDays(d, -1)) if (eventOn(it, d)) return false;
    return true;
  }
  var SERIES = ["rep", "wd", "ev", "till", "skip"];
  /**
   * 改行程 → 要存的項目；名稱變成空的 → null。day：按的是哪一次。patch.date：這一次改到哪天（"on" 就是以後從哪天開始）。
   * how "one"：只有這一次，從整串拿出來變成自己的一個；"on"：這次和以後，之前的照舊。不重複的、之前沒有別次的，直接改。
   * 新的那一項代號由哪一串、哪一天算：兩台各自改同一次，也只會有一個。
   */
  function changeEvent(map, id, day, how, patch, ctx) {
    var it = map[id], one = how === "one", f = {}, prev, nt;
    if (!it || it.x || it.t !== "event") return [];
    if (!it.rep || (!one && firstTime(it, day))) { nt = edit(it, patch, ctx); return nt ? [nt] : null; }
    ["text", "at", "end", "rem", "cd"].concat(one ? [] : SERIES).forEach(function (k) { f[k] = it[k]; });
    f.date = day;
    for (var k in patch) if (!one || SERIES.indexOf(k) < 0) f[k] = patch[k];
    f.id = derivedId(it.id + ":" + day);
    nt = makeEvent(f, ctx); prev = map[f.id];
    if (!nt) return null;
    if (prev) { if (nt.u <= prev.u) nt.u = prev.u + 1; nt.b = verOf(prev); }
    return [edit(it, one ? { skip: (it.skip || []).concat(day) } : { till: addDays(day, -1) }, ctx), nt];
  }
  /** 不去了 → 要存的項目："one" 這次不去、"on" 這次和以後都不要（之前的留著）。一次都不剩就整個拿掉。 */
  function dropEvent(map, id, day, how, ctx) {
    var it = map[id], next;
    if (!it || it.x || it.t !== "event") return [];
    if (!it.rep || (how !== "one" && firstTime(it, day))) return [remove(it, ctx)];
    next = edit(it, how === "one" ? { skip: (it.skip || []).concat(day) } : { till: addDays(day, -1) }, ctx);
    return [next.till && !eventDays(next, next.date, next.till, 1).length ? remove(it, ctx) : next];
  }
  /** 現在該提醒的行程：[{ it, date 哪一次, left 還有幾分鐘 }]。半夜的提醒會落在前一天，所以昨天、今天、明天都看。 */
  function eventsDue(items, now) {
    var out = [], today = ymd(now), days = [addDays(today, -1), today, addDays(today, 1)];
    items.forEach(function (it) {
      if (it.t === "event" && it.at) days.forEach(function (d) {
        var left = eventOn(it, d) ? eventDue({ t: "event", date: d, at: it.at, rem: it.rem }, now) : null;
        if (left !== null) out.push({ it: it, date: d, left: left });
      });
    });
    return out;
  }

  /** 排一週（v0.42.0）：七天各自還沒做的、做完幾項、行程；更早沒做的；沒排日期的。more：Tallomi 的行程。 */
  function weekPlan(items, date, today, more) {
    var w = weekOf(date), out = { from: w.from, to: w.to, days: [], late: [], someday: [] }, at = {}, i;
    for (i = 0; i < 7; i++) { var d = addDays(w.from, i); out.days.push(at[d] = { date: d, open: [], soon: [], done: 0, events: dayEvents(items, more, d) }); }
    items.forEach(function (it) {
      if (it.t !== "todo") return;
      if (it.done) { if (at[it.doneOn]) at[it.doneOn].done++; }
      else if (!it.date) out.someday.push(it);
      else if (at[it.date]) at[it.date].open.push(it);
      else if (it.date < today && it.date < w.from) out.late.push(it);
      if (!it.done && it.rep) comingDates(it, w.from > today ? w.from : addDays(today, 1), w.to).forEach(function (d) { at[d].soon.push(it); });
    });
    out.days.forEach(function (d) { d.open.sort(byAt); d.soon.sort(byAt); });
    out.late.sort(byDateThenCreated); out.someday.sort(byCreated);
    return out;
  }

  /** 重複的待辦下一次是哪天：一定在今天之後（逾期好幾天才打勾，不會一次冒出好幾項）。 */
  function nextDate(date, rep, today, o) {
    var d = date, k = 0, days, base;
    if (rep === "week" && o && (o.wd || o.ev === 2)) {          // 好幾天、每兩週：一天一天往後找。每兩週從這一次的那個星期算起
      days = o.wd || String(dow(date)); base = weekOf(date).from;
      do {
        d = addDays(d, 1); k += 1;
      } while ((d <= today || days.indexOf(String(dow(d))) < 0 || (o.ev === 2 && (diffDays(base, weekOf(d).from) / 7) % 2)) && k < 9000);
      return d;
    }
    do {
      k += 1;
      d = rep === "day" ? addDays(date, k) : rep === "week" ? addDays(date, 7 * k) : addMonths(date, k);
    } while (d <= today && k < 4000);
    return d;
  }

  /** 打勾／取消打勾。重複的：打勾時產生下一次；取消時，剛產生、還沒動過的下一次一起拿掉。 */
  function toggleTodo(map, id, ctx) {
    var it = map[id];
    if (!it || it.x || it.t !== "todo") return [];
    var out = [];
    if (!it.done) {
      out.push(edit(it, { done: true, doneOn: ctx.today }, ctx));
      if (it.rep && it.date) makeNext(map, it, ctx, out);
    } else {
      out.push(edit(it, { done: false, doneOn: "" }, ctx));
      for (var k in map) {
        var m = map[k];
        if (!m.x && m.t === "todo" && m.src === it.id && !m.done && m.u === m.c) out.push(remove(m, ctx));
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- 每月固定（繳費、投資扣款…）
  function fixOf(date) { return { day: +date.slice(8), mon: date.slice(0, 7) }; }
  function shiftMonth(mon, n) { return addMonths(mon + "-01", n).slice(0, 7); }

  /** 那個月的第幾天；沒有那一天就是月底（31 號的二月是 28／29，三月又回到 31）。 */
  function monthDay(mon, day) {
    var last = new Date(+mon.slice(0, 4), +mon.slice(5), 0, 12).getDate();
    return mon + "-" + pad(Math.min(day, last));
  }

  /** 下一次的 fix。帳單和投資一個月都不跳（漏了兩個月就是兩筆要處理）；其他的（例如洗冷氣濾網）晚做就從下個月開始。 */
  function nextFix(it, today) {
    var f = it.fix || fixOf(it.date), n = {}, k;
    for (k in f) n[k] = f[k];
    n.mon = shiftMonth(f.mon, 1);
    if (!f.grp) while (monthDay(n.mon, n.day) <= today) n.mon = shiftMonth(n.mon, 1);
    return n;
  }

  /** 名字看起來是繳費還是投資（只是先幫忙選好，使用者可以改）。 */
  function guessGrp(text) {
    var s = String(text || "");
    return /定期定額|定額|基金|股票|存股|投資|ETF|債券|儲蓄|存錢/i.test(s) ? "inv" : /費|房租|租金|貸|信用卡|卡費|保險|保單|稅|帳單|訂閱|會員|繳/.test(s) ? "pay" : "";
  }

  /** 自動扣款的：日子過了就當作扣好了，排出下個月。回傳要存的項目（兩台各自算，id 一樣，只會有一筆）。 */
  function settleAuto(items, map, ctx) {
    var out = [], tmp = {}, k;
    items.forEach(function (it) {
      if (it.t !== "todo" || it.done || !it.fix || !it.fix.auto || !it.date || it.date >= ctx.today) return;
      for (k in map) tmp[k] = map[k];
      for (var cur = it, n = 0; cur && cur.date < ctx.today && n < 36; n++) {
        var got = toggleTodo(tmp, cur.id, ctx), next = null;
        got.forEach(function (g) { if (g.id === cur.id) { g.doneOn = cur.date; } else next = g; tmp[g.id] = g; });
        out = out.concat(got.filter(function (g) { return g.id === cur.id; }));
        if (!next || next.date >= ctx.today) { if (next) out.push(next); break; }
        cur = next;
      }
    });
    return out;
  }

  /** 某個月的固定項目：[{ it, mon, date, state }]，照日子排。state：late 過了還沒好／open／done／plan（還沒到那個月，先看得到）。 */
  function monthly(items, mon, today) {
    var out = [], sum = { pay: 0, inv: 0, other: 0, left: 0, n: 0, open: 0 };
    items.forEach(function (it) {
      if (it.t !== "todo" || it.rep !== "month" || !it.date || it.of) return;
      var f = it.fix || fixOf(it.date), here = f.mon === mon;
      if (here) out.push({ it: it, mon: mon, date: it.date, state: it.done ? "done" : it.date < today ? "late" : "open" });
      else if (!it.done && f.mon < mon) {
        if (mon === today.slice(0, 7) && it.date < today) out.push({ it: it, mon: f.mon, date: it.date, state: "late" });        // 上個月的還沒處理：這個月也看得到
        out.push({ it: it, mon: mon, date: monthDay(mon, f.day), state: "plan" });
      }
    });
    out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : byCreated(a.it, b.it); });
    out.forEach(function (r) {
      var f = r.it.fix || {}, a = f.amt || 0;
      sum.n++;
      if (r.state !== "done") { sum.open++; sum.left += a; }
      if (r.mon === mon) sum[f.grp || "other"] += a;
    });
    return { rows: out, sum: sum };
  }

  function fmtAmt(n) { return String(n).replace(/\B(?=(\d{3})+$)/g, ","); }
  /** 「12,000 元」「１２０００」→ 12000；看不懂 → 0。 */
  function readAmt(s) {
    var t = String(s || "").replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 65248); }).replace(/[,，\s元$]|NT/gi, "");
    return /^\d{1,9}$/.test(t) ? +t : 0;
  }

  // ---------------------------------------------------------------- 記事裡的步驟、表格（存的就是一般的字：「1. …」「| … | … |」，貼到哪裡都看得懂）
  var STEP = /^\s*(\d{1,3})[.)、]\s+(\S.*)$/, CELLS = /^\s*\|(.*)\|\s*$/, HEAD = /^#{1,3}\s+(\S.*)$/;
  function cells(line) { return CELLS.exec(line)[1].split("|").map(function (c) { return c.trim(); }); }

  // 可以勾的清單（v0.49.0）：「[ ] 護照」「[x] 護照」（Markdown 的「- [ ] 」、「☐」也認）。勾了就是改那一行的字，所以留著、會同步、舊版也看得到。
  var CHECK = /^\s{0,3}(?:[-*•]\s+)?(?:\[([ xX✓]?)\]|([☐☑]))\s+(\S.*)$/;
  function ticked(m) { return m[2] ? m[2] === "☑" : /[xX✓]/.test(m[1] || ""); }
  /** 第 line 行勾起來（on）或拿掉。那一行已經不是清單、字和 was 不一樣（別台改過）→ null。 */
  function setCheck(text, line, on, was) {
    var L = String(text || "").split("\n"), m = CHECK.exec(L[line] || "");
    if (!m || (was !== undefined && m[3].trim() !== was)) return null;
    L[line] = L[line].replace(m[2] ? /[☐☑]/ : /\[[ xX✓]?\]/, m[2] ? (on ? "☑" : "☐") : on ? "[x]" : "[ ]");
    return L.join("\n");
  }
  /** 改清單的一項：t 是新的字（只換第一行，縮排的補充留著），t 是空的就整項拿掉（連補充）。那一行不是原本那句就回 null。 */
  function fixCheck(text, line, t, was) {
    var L = String(text || "").split("\n"), m = CHECK.exec(L[line] || ""), end = line + 1;
    if (!m || m[3].trim() !== was) return null;
    t = String(t || "").replace(/\s+/g, " ").trim();
    if (t) L[line] = L[line].slice(0, L[line].length - m[3].length) + t;
    else {
      while (end < L.length && /^\s{2,}\S/.test(L[end]) && !CHECK.test(L[end])) end++;
      L.splice(line, end - line);
    }
    return L.join("\n");
  }
  /** 清單最後加一項：block 是 blocks() 給的那一段；沒有 block → 加在整頁最後。 */
  function addCheck(text, block, t) {
    t = "[ ] " + String(t || "").replace(/\s+/g, " ").trim();
    if (!block) return putLines(text, 1e9, 1e9, t);
    var L = String(text || "").split("\n");
    L.splice(block.to + 1, 0, t);
    return L.join("\n");
  }
  /** 整串都拿掉勾（同一份清單下次再用）。 */
  function clearChecks(text, block) {
    return String(text || "").split("\n").map(function (x, i) { return i >= block.from && i <= block.to && CHECK.test(x) ? x.replace(/\[[ xX✓]?\]/, "[ ]").replace(/^(\s{0,3}(?:[-*•]\s+)?)☑/, "$1☐") : x; }).join("\n");
  }

  /** 一頁的字 → 一段一段：{ k: "h"|"p"|"steps"|"checks"|"table", from, to（第幾行，含）, text／items／head＋rows }。checks 的 items：[{ t, on, line }]。 */
  function blocks(text) {
    var L = String(text || "").split("\n"), out = [], i = 0, m, b;
    while (i < L.length) {
      if (!L[i].trim()) { i++; continue; }
      b = { from: i, to: i };
      if ((m = HEAD.exec(L[i]))) { b.k = "h"; b.text = m[1].trim(); }
      else if (CHECK.test(L[i])) {
        b.k = "checks"; b.items = [];
        for (; i < L.length && L[i].trim(); i++) {
          if ((m = CHECK.exec(L[i]))) b.items.push({ t: m[3].trim(), on: ticked(m), line: i });
          else if (/^\s{2,}\S/.test(L[i])) b.items[b.items.length - 1].t += "\n" + L[i].trim();
          else break;
        }
        b.to = --i;
      } else if (STEP.test(L[i])) {
        b.k = "steps"; b.items = [];
        for (; i < L.length && L[i].trim(); i++) {
          if ((m = STEP.exec(L[i]))) b.items.push(m[2].trim());
          else if (/^\s{2,}\S/.test(L[i])) b.items[b.items.length - 1] += "\n" + L[i].trim();
          else break;
        }
        b.to = --i;
      } else if (CELLS.test(L[i])) {
        b.k = "table"; b.rows = [];
        for (; i < L.length && CELLS.test(L[i]); i++) if (!/^[\s|:-]+$/.test(L[i])) b.rows.push(cells(L[i]));
        b.to = --i;
        b.head = b.rows.shift() || [""];
        b.rows = b.rows.map(function (r) { r = r.slice(0, b.head.length); while (r.length < b.head.length) r.push(""); return r; });
      } else {
        b.k = "p";
        for (; i < L.length && L[i].trim() && !STEP.test(L[i]) && !CHECK.test(L[i]) && !CELLS.test(L[i]) && !HEAD.test(L[i]); i++);
        b.to = --i;
        b.text = L.slice(b.from, b.to + 1).join("\n");
      }
      out.push(b);
      i++;
    }
    return out;
  }

  /**
   * 一步裡寫的時間（v0.46.0，點一下就倒數）：「烤 180 °C 90 s」→ [90]，「泡 1 小時 30 分鐘」→ [5400]；最多三個。
   * 只認數字後面接小時、分鐘、秒的。「每 5 分鐘攪拌」「第 3 分鐘」「3 點 30 分」「5 °C/min」不是要倒數的，不認；「5–10 分鐘」用比較早的。
   */
  var SPAN = /(\d+(?:\.\d+)?|[一二兩三四五六七八九十]+|半)\s*(個半|個)?\s*(?:[-–~～到至]\s*\d+(?:\.\d+)?\s*)?(小時|鐘頭|分鐘|分(?=\s*(?:\d|半|後|內|$|[，。、；,;.）)\s]))|秒鐘?|(?:[Hh]ours?|[Hh]rs?|h|[Mm]inutes?|[Mm]ins?|[Ss]econds?|[Ss]ecs?|s)(?![A-Za-z0-9⁻^\/]))(半)?/g;
  function cnNum(t) {                                                  // 「二十五」→ 25；「三四」（分鐘）→ 3
    var D = "一二三四五六七八九", v = t.replace(/兩/g, "二"), k = v.indexOf("十");
    if (k < 0) return D.indexOf(v.charAt(0)) + 1;
    return (k ? D.indexOf(v.charAt(k - 1)) + 1 : 1) * 10 + (D.indexOf(v.charAt(k + 1) || "　") + 1);
  }
  function stepTimes(text) {
    var s = String(text || ""), out = [], end = -1, last = 0, m, before, unit, n;
    SPAN.lastIndex = 0;
    while ((m = SPAN.exec(s))) {
      before = s.slice(0, m.index);
      unit = /^(?:小|鐘|h)/i.test(m[3]) ? 3600 : /^(?:分|m)/i.test(m[3]) ? 60 : 1;
      if (/[每隔第]\s*$/.test(before) || /[A-Za-z0-9_#.\/／]$/.test(before) || /[\d一二兩三四五六七八九十]\s*[點時:：]\s*$/.test(before)) { end = -1; continue; }
      n = Math.round((m[1] === "半" ? .5 : /\d/.test(m[1]) ? +m[1] : cnNum(m[1])) * unit + (m[2] === "個半" || m[4] ? unit / 2 : 0));
      if (end >= 0 && unit < last && /^\s*[又零]?\s*$/.test(s.slice(end, m.index))) out[out.length - 1] += n;               // 1 小時 30 分鐘、1 min 30 s
      else out.push(n);
      end = m.index + m[0].length; last = unit;
    }
    return out.filter(function (x, i) { return x >= 5 && x <= 86400 && out.indexOf(x) === i; }).slice(0, 3);
  }
  /** 秒 → 「1:30」「1:05:00」。 */
  function clock(secs) {
    var s = Math.max(0, Math.round(secs)), hh = Math.floor(s / 3600), mm = Math.floor(s / 60) % 60;
    return (hh ? hh + ":" + pad(mm) : mm) + ":" + pad(s % 60);
  }

  function tableText(head, rows) {
    function line(r) { return "| " + r.map(function (c) { return String(c || "").replace(/\|/g, "／").replace(/\s+/g, " ").trim(); }).join(" | ") + " |"; }
    return [line(head)].concat(rows.map(line)).join("\n");
  }

  /** 看表格時排序、篩選（不改原本寫的）：o = { by 第幾欄（-1 = 照原本的）, down, q } → 原本是第幾列的清單。
   *  兩邊都是數字開頭的照數字比（1.2e3、−5、1,200 V 都認得），不然照字比；空的永遠放最後。 */
  function orderRows(rows, o) {
    var words = String(o.q || "").toLowerCase().split(/\s+/).filter(Boolean), out = [];
    rows.forEach(function (r, i) { var hay = r.join("\u0001").toLowerCase(); if (words.every(function (w) { return hay.indexOf(w) >= 0; })) out.push(i); });
    if (!(o.by >= 0)) return out;
    function val(i) { return String(rows[i][o.by] || "").trim(); }
    return out.sort(function (a, b) {
      var x = val(a), y = val(b), p = numOf(x), q = numOf(y), d;
      if (!x || !y) return x ? -1 : y ? 1 : a - b;
      d = p !== null && q !== null ? p - q : p !== null ? -1 : q !== null ? 1 : x.localeCompare(y, "zh-Hant", { numeric: true });
      return (o.down ? -d : d) || a - b;
    });
  }
  function numOf(s) {
    var m = /^[~≈約<>≤≥±]?\s*([-−–+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|[-−–+]?\.\d+)(?:e([-−+]?\d+)|\s*[×x]\s*10\^?([-−+]?\d+))?/i.exec(s);
    if (!m || /^\d{4}[-\/]\d/.test(s)) return null;           // 日期照字比就對了
    return parseFloat(m[1].replace(/,/g, "").replace(/[−–]/, "-")) * Math.pow(10, +(m[2] || m[3] || "0").replace("−", "-"));
  }

  /** 把 from～to 那幾行換成 piece（from 超過最後一行就加在最後；前後留一行空白）。 */
  function putLines(text, from, to, piece) {
    var L = String(text || "").replace(/\s+$/, "").split("\n");
    if (L.length === 1 && !L[0]) return piece;
    if (from >= L.length) return L.join("\n") + "\n\n" + piece;
    L.splice(from, to - from + 1, piece);
    return L.join("\n");
  }

  /** 游標在的那一段（或選起來的幾行）每行變成一個步驟（as = "check" → 可以勾的一項，v0.49.0）；已經是了就變回一般的字。回傳 { text, from, to }（字的位置）。 */
  function toSteps(text, a, b, as) {
    var s = String(text || ""), L = s.split("\n"), pos = 0, first = -1, last = -1, i;
    for (i = 0; i < L.length; i++) {
      if (pos <= b && pos + L[i].length >= a) { if (first < 0) first = i; last = i; }
      pos += L[i].length + 1;
    }
    if (a === b) {
      if (!L[first].trim()) { L[first] = as ? "[ ] " : "1. "; pos = L.slice(0, first + 1).join("\n").length; return { text: L.join("\n"), from: pos, to: pos }; }
      while (first > 0 && L[first - 1].trim() && !HEAD.test(L[first - 1])) first--;
      while (last < L.length - 1 && L[last + 1].trim()) last++;
    }
    var part = L.slice(first, last + 1), on = part.filter(function (x) { return x.trim(); }).every(function (x) { return (as ? CHECK : STEP).test(x) || /^\s{2,}\S/.test(x); }), n = 0;
    part = part.filter(function (x) { return x.trim(); }).map(function (x) {
      var m = CHECK.exec(x);
      x = m ? m[3].trim() : x.replace(on ? /^\s*\d{1,3}[.)、]\s+/ : /^\s*(?:\d{1,3}[.)、]\s+|[-•*・☐□]\s*)/, "").trim();
      if (on) return x;
      n++;
      return (as ? m && ticked(m) ? "[x] " : "[ ] " : n + ". ") + x;
    });
    L.splice.apply(L, [first, last - first + 1].concat(part));
    var from = L.slice(0, first).join("\n").length + (first ? 1 : 0);
    return { text: L.join("\n"), from: from, to: from + part.join("\n").length };
  }

  /** 從 Excel、網頁貼上的表格（用 Tab 分欄）→ 表格；不是表格 → ""。 */
  function fromTabs(s) {
    var L = String(s || "").replace(/\r/g, "").replace(/\n+$/, "").split("\n");
    if (L.length < 2 || !L.every(function (x) { return x.indexOf("\t") >= 0; })) return "";
    var r = L.map(function (x) { return x.split("\t"); });
    return tableText(r[0], r.slice(1));
  }

  /** 這一頁算哪一類：有步驟 sop、有表格 par、都有就兩類都算；都沒有是一般的記事。 */
  function pageKinds(p) {
    var l = blocks(p.text), o = { sop: 0, par: 0, list: 0, did: 0 };
    l.forEach(function (b) { if (b.k === "steps") o.sop += b.items.length; if (b.k === "table") o.par += b.rows.length; if (b.k === "checks") { o.list += b.items.length; o.did += b.items.filter(function (x) { return x.on; }).length; } });
    return o;
  }

  /** 給清單看的一小段：不要露出「|」和「#」。 */
  function plain(text) {
    return String(text || "").split("\n").filter(function (x) { return !/^[\s|:-]+$/.test(x); }).map(function (x) {
      var m = CHECK.exec(x);
      return CELLS.test(x) ? cells(x).filter(Boolean).join("　") : m ? (ticked(m) ? "✓ " : "") + m[3] : x.replace(/^#{1,3}\s+/, "");
    }).join("\n");
  }

  /** 表格的一列 → 「名字：欄 值、欄 值」（記進日誌用）。 */
  function rowText(head, row) {
    var rest = head.slice(1).map(function (h, i) { return row[i + 1] ? (h ? h + " " : "") + row[i + 1] : ""; }).filter(Boolean).join("、");
    return row[0] ? row[0] + (rest ? "：" + rest : "") : rest;
  }

  // ---------------------------------------------------------------- 查詢
  function live(map) {
    var out = [];
    for (var k in map) if (!map[k].x && !isVault(k)) out.push(map[k]);          // 上鎖的空間（v0.37.0）不在這裡：清單、搜尋、匯出的畫面都拿不到，只有 vaultParts 拿得到（而且是密文）
    return out;
  }

  // ---------------------------------------------------------------- 上鎖的空間（v0.37.0）：存成一般的一頁，字是加密過的（docs/vault.js）
  // 鑰匙那一筆 id 是 vlk 開頭、每一筆是 vlt 開頭。舊版看到的是一頁標題寫著「請更新」的字；新版的 live() 不給。
  var VAULT_TITLE = "上鎖的內容（請更新 Daybook 再看，不要在這裡改）";
  function isVault(id) { return /^vl[tk][0-9a-z]{16}$/.test(id || ""); }
  function isVaultKey(id) { return /^vlk[0-9a-z]{16}$/.test(id || ""); }
  function vaultNewId() { return "vlt" + derivedId("vlt:" + newId()); }
  function makeVaultKey(record, ctx) { return clean(stamp({ id: "vlk" + derivedId("vlk:" + newId()), t: "page", c: ctx.now, title: VAULT_TITLE, text: record }, null, ctx)); }
  function makeVaultItem(id, sealed, ctx) { return clean(stamp({ id: id, t: "page", c: ctx.now, title: VAULT_TITLE, text: sealed }, null, ctx)); }
  /** 上鎖的東西（還沒刪的）：{ keys: [鑰匙那幾筆，舊的在前], items: [每一筆，新的在前] }。字都是密文。 */
  function vaultParts(map) {
    var keys = [], items = [];
    for (var k in map) if (isVault(k) && !map[k].x && map[k].t === "page") (isVaultKey(k) ? keys : items).push(map[k]);
    keys.sort(function (a, b) { return a.c - b.c || (a.id < b.id ? -1 : 1); });
    items.sort(function (a, b) { return b.c - a.c || (a.id < b.id ? -1 : 1); });
    return { keys: keys, items: items };
  }

  function byCreated(a, b) { return a.c - b.c || (a.id < b.id ? -1 : 1); }

  /** 同一天的：有時間的照時間排在前面，沒時間的照加進去的先後（v0.42.0）。 */
  function byAt(a, b) { return a.at && b.at && a.at !== b.at ? (a.at < b.at ? -1 : 1) : !a.at !== !b.at ? (a.at ? -1 : 1) : byCreated(a, b); }
  function byDateThenCreated(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : byAt(a, b); }
  /** 這一天「最重要的」還沒做的有哪些。 */
  function topOf(t, day) { return t.late.concat(t.open).filter(function (x) { return x.top === day; }).sort(byAt); }

  /** 某一天那一頁的待辦：late（之前沒做完的，只有看「今天」時才有）、open、done（那天做完的）。 */
  function dayTodos(items, day, today) {
    var late = [], open = [], done = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.t !== "todo") continue;
      if (it.done) { if (it.doneOn === day) done.push(it); continue; }
      if (it.date === day) open.push(it);
      else if (day === today && it.date && it.date < today) late.push(it);
    }
    late.sort(byDateThenCreated);
    open.sort(byAt);
    done.sort(function (a, b) { return a.u - b.u; });
    return { late: late, open: open, done: done };
  }

  /** 「待辦」那一頁：逾期／今天／明天／之後／沒排日期／做完的（最近的在前）。 */
  function todoBuckets(items, today) {
    var b = { late: [], today: [], tomorrow: [], later: [], someday: [], done: [] };
    var tomorrow = addDays(today, 1);
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.t !== "todo") continue;
      if (it.done) b.done.push(it);
      else if (!it.date) b.someday.push(it);
      else if (it.date < today) b.late.push(it);
      else if (it.date === today) b.today.push(it);
      else if (it.date === tomorrow) b.tomorrow.push(it);
      else b.later.push(it);
    }
    b.late.sort(byDateThenCreated);
    b.today.sort(byAt);
    b.tomorrow.sort(byAt);
    b.later.sort(byDateThenCreated);
    b.someday.sort(byCreated);
    b.done.sort(function (a, c) { return a.doneOn < c.doneOn ? 1 : a.doneOn > c.doneOn ? -1 : c.u - a.u; });
    return b;
  }

  function dayNotes(items, day) {
    var out = [];
    for (var i = 0; i < items.length; i++) if (items[i].t === "note" && items[i].date === day) out.push(items[i]);
    out.sort(function (a, b) { return a.time < b.time ? -1 : a.time > b.time ? 1 : byCreated(a, b); });
    return out;
  }

  function textOf(it) {
    var s = (it.title || "") + " " + (it.text || "");
    for (var k in it.caps || {}) s += " " + it.caps[k];
    (it.files || []).forEach(function (f) { s += " " + f.n; });
    return s.toLowerCase();
  }

  /** 找字：空白分開的每個字都要有（不分大小寫）。 */
  function matches(it, q) {
    var words = wordsOf(q);
    if (!words.length) return true;
    var hay = textOf(it);
    for (var i = 0; i < words.length; i++) if (hay.indexOf(words[i]) < 0) return false;
    return true;
  }

  function wordsOf(q) { return String(q || "").toLowerCase().split(/\s+/).filter(Boolean); }
  /** 要找的字標起來（v0.46.0）：→ [{ t, on }]，接起來和原來的字一模一樣。 */
  function marks(text, q) {
    var words = wordsOf(q), low = String(text).toLowerCase(), out = [], at = 0, i, k, best, len;
    if (low.length !== String(text).length) return [{ t: String(text), on: false }];      // 少數字轉小寫長度會變：不標，免得切錯
    while (words.length) {
      best = -1; len = 0;
      for (i = 0; i < words.length; i++) { k = low.indexOf(words[i], at); if (k >= 0 && (best < 0 || k < best || (k === best && words[i].length > len))) { best = k; len = words[i].length; } }
      if (best < 0) break;
      if (best > at) out.push({ t: text.slice(at, best), on: false });
      out.push({ t: text.slice(best, best + len), on: true });
      at = best + len;
    }
    if (at < text.length || !out.length) out.push({ t: text.slice(at), on: false });
    return out;
  }
  /** 清單上只看得到第一行：要找的字不在那裡的話，把有它的那一小段拿出來；都看得到 → ""。shown 是那一行，room 是放得下幾個中文字（英文、數字算半個多一點）。 */
  function foundIn(it, q, shown, room) {
    var line = String(shown || ""), see, miss, s, i, w = 0;
    for (i = 0; i < line.length && w <= (room || 26); i++) w += line.charCodeAt(i) > 0x2e80 ? 1 : .56;
    see = line.slice(0, i < line.length ? i - 1 : i).toLowerCase();
    miss = wordsOf(q).filter(function (x) { return see.indexOf(x) < 0; })[0];
    if (!miss) return "";
    s = [plain(it.text || "")].concat(Object.keys(it.caps || {}).map(function (k) { return it.caps[k]; }), (it.files || []).map(function (f) { return f.n; })).join("　").replace(/\s+/g, " ").trim();
    i = s.toLowerCase().indexOf(miss);
    if (i < 0) return "";
    return (i > 14 ? "…" : "") + s.slice(i > 14 ? i - 12 : 0, i + 50) + (s.length > i + 50 ? "…" : "");
  }

  function hasTag(it, tag) {
    if (!tag) return true;
    var t = String(tag).toLowerCase();
    return (it.tags || []).some(function (x) { return x.toLowerCase() === t; });
  }

  /** 「日誌」那一頁：一天一組（新的在上面），每組裡照時間排；順便算那天做完幾項待辦。f = { q, kind, tag } */
  function journalDays(items, f) {
    f = f || {};
    var days = {}, order = [];
    function slot(d) {
      if (!days[d]) { days[d] = { date: d, notes: [], done: 0 }; order.push(d); }
      return days[d];
    }
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.t === "note") {
        if (f.kind && it.kind !== f.kind) continue;
        if (!hasTag(it, f.tag) || !matches(it, f.q)) continue;
        slot(it.date).notes.push(it);
      }
    }
    var filtered = !!(f.kind || f.tag || (f.q && String(f.q).trim()));
    if (!filtered) {
      for (var j = 0; j < items.length; j++) {
        var td = items[j];
        if (td.t === "todo" && td.done && td.doneOn) slot(td.doneOn).done += 1;
      }
    }
    order.sort().reverse();
    return order.map(function (d) {
      days[d].notes.sort(function (a, b) { return a.time < b.time ? -1 : a.time > b.time ? 1 : byCreated(a, b); });
      return days[d];
    });
  }

  /** 日誌的照片牆（v0.46.0）：照月份、新的在前 [{ mon, pics: [{ id, from 哪一筆, date, cap }] }]。f 和 journalDays 一樣（種類、標籤、找的字）。 */
  function photoWall(items, f) {
    var out = [], cur = null;
    journalDays(items, f).forEach(function (d) {
      d.notes.slice().reverse().forEach(function (n) {
        (n.pics || []).forEach(function (p) {
          if (!cur || cur.mon !== d.date.slice(0, 7)) out.push(cur = { mon: d.date.slice(0, 7), pics: [] });
          cur.pics.push({ id: p, from: n.id, date: d.date, cap: (n.caps || {})[p] || "" });
        });
      });
    });
    return out;
  }

  function pages(items, q) {
    var out = items.filter(function (it) { return it.t === "page" && !isClose(it.id) && !isLit(it.id) && !isCv(it.id) && matches(it, q); });
    out.sort(function (a, b) { return (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || b.u - a.u; });
    return out;
  }

  /** 全部找：待辦、日誌、記事本都找，新的在前。 */
  function search(items, q) {
    if (!String(q || "").trim()) return [];
    return items.filter(function (it) { return matches(it, q); }).sort(function (a, b) { return b.u - a.u; });
  }

  /** 同一個標籤有好幾種寫法（#A012、#a012）：{ 寫法: 次數 } → 用最多的；一樣多就大寫的。 */
  function topName(forms) {
    return Object.keys(forms).sort(function (a, b) { return forms[b] - forms[a] || (a < b ? -1 : 1); })[0];
  }

  /** 一個標籤有哪些寫法：[{ tag, n }]（n = 幾項這樣寫），用最多的在前。 */
  function tagForms(items, tag) {
    var key = String(tag).toLowerCase(), forms = {};
    items.forEach(function (it) {
      var here = {};
      tagSplit((it.title || "") + "\n" + (it.text || "")).forEach(function (p) { if (p.tag && p.tag.toLowerCase() === key) here[p.tag] = 1; });
      for (var f in here) forms[f] = (forms[f] || 0) + 1;
    });
    return Object.keys(forms).map(function (f) { return { tag: f, n: forms[f] }; }).sort(function (a, b) { return b.n - a.n || (a.tag < b.tag ? -1 : 1); });
  }

  /** 把這個標籤的每一種寫法都改成 to。回傳改過的項目。 */
  function unifyTag(items, to, ctx) {
    var key = String(to).toLowerCase(), out = [];
    function swap(s) { return tagSplit(s).map(function (p) { return p.tag && p.tag.toLowerCase() === key ? "#" + to : p.text; }).join(""); }
    items.forEach(function (it) {
      var text = swap(it.text), title = it.t === "page" ? swap(it.title) : undefined, next;
      if (text === it.text && (it.t !== "page" || title === it.title)) return;
      next = edit(it, it.t === "page" ? { text: text, title: title } : { text: text }, ctx);
      if (next) out.push(next);
    });
    return out;
  }

  /** 用過的標籤：[{ tag, n }]，用最多的在前；同一個標籤顯示最常用的寫法。 */
  function allTags(items) {
    var count = {}, forms = {};
    items.forEach(function (it) {
      (it.tags || []).forEach(function (t) {
        var k = t.toLowerCase();
        count[k] = (count[k] || 0) + 1;
        forms[k] = forms[k] || {};
        forms[k][t] = (forms[k][t] || 0) + 1;
      });
    });
    return Object.keys(count).map(function (k) { return { tag: topName(forms[k]), n: count[k] }; })
      .sort(function (a, b) { return b.n - a.n || (a.tag < b.tag ? -1 : 1); });
  }

  /** 今天的數字（頁首、Yeep Hub 卡片用）：today 今天排的還沒做、late 逾期、done 今天做完、someday 沒排日期。 */
  function stats(items, today) {
    var s = { today: 0, late: 0, done: 0, someday: 0 };
    items.forEach(function (it) {
      if (it.t !== "todo") return;
      if (it.done) { if (it.doneOn === today) s.done += 1; }
      else if (!it.date) s.someday += 1;
      else if (it.date < today) s.late += 1;
      else if (it.date === today) s.today += 1;
    });
    return s;
  }

  /** 這一天的行程：自己打的，加上 Tallomi 那邊的（more：[{ id, name, date, to, time, end }]，只有名稱、日期、時間）。
   *  回傳 [{ text, date, to, at, end, it 自己的那一項／from "tallomi" }]：整天的在前，再照時間。 */
  function dayEvents(items, more, day) {
    var out = [];
    items.forEach(function (it) { if (it.t === "event" && eventOn(it, day)) out.push({ text: it.text, date: day, to: "", at: it.at || "", end: it.end || "", it: it }); });
    (more || []).forEach(function (x) {
      if (x.date > day || (x.to || x.date) < day) return;
      var first = x.date === day;
      out.push({ text: x.name, date: x.date, to: x.to || "", at: first ? x.time || "" : "", end: first ? x.end || "" : "", from: "tallomi" });
    });
    return out.sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : a.text < b.text ? -1 : a.text > b.text ? 1 : 0; });
  }

  /** 接下來幾天的行程（電腦右邊那一欄；v0.46.0）：[{ day, at, text, it }]，今天已經過了的不列，最多 max 個。 */
  function upcoming(items, more, today, now, days, max) {
    var out = [], n;
    function put(e) { if (out.length < max && !(n === 0 && e.at && (e.end || e.at) < now)) out.push({ day: addDays(today, n), at: e.at, text: e.text, it: e.it }); }
    for (n = 0; n < days && out.length < max; n++) dayEvents(items, more, addDays(today, n)).forEach(put);
    return out;
  }
  /** from 那天起七天的行程（每週回顧；v0.46.0）：[{ day, e }]。跨好幾天的只列一次。 */
  function weekEvents(items, more, from) {
    var out = [], n = 0, d = from;
    function put(e) { if (n === 0 || e.date === d) out.push({ day: d, e: e }); }
    for (; n < 7; n++, d = addDays(d, 1)) dayEvents(items, more, d).forEach(put);
    return out;
  }

  /** 那一天有寫時間的（v0.45.0）：還沒做的待辦（會重複到那天的也算）、行程、Tallomi 的。[{ at, end, text, t }]，照時間。skip 是正在改的那一個。 */
  function dayTimes(items, more, day, skip) {
    var out = [];
    items.forEach(function (it) {
      if (it.t !== "todo" || it.done || !it.at || !it.date || it.id === skip || it.date > day) return;
      if (it.date === day || it.rep === "day" || comingDates(it, day, day).length) out.push({ at: it.at, end: "", text: it.text, t: "todo" });
    });
    dayEvents(items, more, day).forEach(function (e) { if (e.at && !(e.it && e.it.id === skip)) out.push({ at: e.at, end: e.end || "", text: e.text, t: "event" }); });
    return out.sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : a.text < b.text ? -1 : a.text > b.text ? 1 : 0; });
  }
  /** 這個時間和誰靠得太近（30 分鐘以內，或時間疊在一起）：最近的那一個 { text, gap 差幾分鐘, inside 在它的時間裡, over 它在這段時間裡 }；沒有 → null。end：到幾點（可以沒有）。 */
  function clash(list, at, end) {
    var best = null;
    list.forEach(function (x) {
      var gap = Math.abs(diffMin(x.at, at)), inside = !!x.end && x.at < at && at < x.end, over = !inside && !!end && x.at > at && x.at < end, on = inside || over;
      if (x.end === at || x.at === end) return;                        // 一個結束、下一個剛好開始：不算
      var was = !!best && (best.inside || !!best.over);
      if ((gap < 30 || on) && (!best || (on && !was) || (on === was && gap < best.gap))) { best = { text: x.text, gap: gap, inside: inside }; if (over) best.over = true; }
    });
    return best;
  }
  /** 幾點幾分往後幾分鐘（同一天，最晚 23:59）。 */
  function addMin(at, n) { var t = Math.max(0, Math.min(1439, +at.slice(0, 2) * 60 + +at.slice(3) + n)); return pad(Math.floor(t / 60)) + ":" + pad(t % 60); }

  /** 那條時間線下面的一句話要的（v0.46.0）。list 是 dayTimes；now 是現在幾點，不是今天就給空的。
   *  → { on 正在進行的, next 下一件, mins 還有幾分鐘, gap 最長的空檔 { from, to }（一小時以上才算） }。 */
  function glance(list, now) {
    var out = { on: null, next: null, mins: 0, gap: null }, busy = "", best = 59;
    list.forEach(function (x) {
      if (now && x.at > now && !out.next) { out.next = x; out.mins = diffMin(now, x.at); }
      if (now && x.at <= now && x.end > now) out.on = x;
      if (busy && x.at > busy && diffMin(busy, x.at) > best) { best = diffMin(busy, x.at); out.gap = { from: busy, to: x.at }; }
      if ((x.end || x.at) > busy) busy = x.end || x.at;
    });
    return out;
  }
  /** 幾分鐘 → 「20 分鐘」「1 小時」「1 小時 20 分」。 */
  function minsSay(n) { return n < 60 ? n + " 分鐘" : Math.floor(n / 60) + " 小時" + (n % 60 ? " " + n % 60 + " 分" : ""); }

  /** Tallomi 的行程，再檢查一次（從電腦來的、手機存著的）：看不懂的丟掉。 */
  function cleanOuter(raw) {
    var seen = {};
    return (Array.isArray(raw) ? raw : []).slice(0, 3000).map(function (x) {
      if (!x || typeof x !== "object" || typeof x.id !== "string" || !x.id || seen[x.id] || !isYmd(x.date)) return null;
      var name = str(x.name, MAX.todo).replace(/\s+/g, " ").trim().slice(0, MAX.title);
      if (!name) return null;
      seen[x.id] = 1;
      return { id: x.id.slice(0, 60), name: name, date: x.date, to: isYmd(x.to) && x.to > x.date ? x.to : "", time: isHm(x.time) ? x.time : "", end: isHm(x.end) ? x.end : "" };
    }).filter(Boolean);
  }

  /** 月曆上的記號：{ "2026-12-23": { open, done, notes, events } }，只給那個月。more：Tallomi 的行程。 */
  function monthMarks(items, year, month, more) {
    var prefix = year + "-" + pad(month) + "-", out = {};
    function slot(d) { return out[d] || (out[d] = { open: 0, done: 0, notes: 0, events: 0 }); }
    (more || []).forEach(function (x) {
      var d = x.date < prefix + "01" ? prefix + "01" : x.date, end = x.to || x.date;
      for (var k = 0; k < 31 && d <= end && d.indexOf(prefix) === 0; k++) { slot(d).events += 1; d = addDays(d, 1); }
    });
    items.forEach(function (it) {
      if (it.t === "note" && it.date.indexOf(prefix) === 0) slot(it.date).notes += 1;
      else if (it.t === "event") eventDays(it, prefix + "01", monthDay(prefix.slice(0, 7), 31)).forEach(function (d) { slot(d).events += 1; });
      else if (it.t === "todo") {
        if (it.done) { if (it.doneOn.indexOf(prefix) === 0) slot(it.doneOn).done += 1; }
        else if (it.date && it.date.indexOf(prefix) === 0) slot(it.date).open += 1;
      }
    });
    return out;
  }

  /** 月曆的格子：一列七天（星期日開頭），不是這個月的是 null。 */
  function monthGrid(year, month) {
    var first = new Date(year, month - 1, 1, 12), n = new Date(year, month, 0, 12).getDate();
    var cells = [];
    for (var i = 0; i < first.getDay(); i++) cells.push(null);
    for (var d = 1; d <= n; d++) cells.push(year + "-" + pad(month) + "-" + pad(d));
    while (cells.length % 7) cells.push(null);
    return cells;
  }

  // ---------------------------------------------------------------- 匯出、匯入
  function exportData(map, meta) {
    var items = [];
    for (var k in map) items.push(map[k]);
    items.sort(function (a, b) { return a.c - b.c || (a.id < b.id ? -1 : 1); });
    return { app: "daybook", format: FORMAT, exported: (meta && meta.when) || "", device: (meta && meta.device) || "", items: items };
  }

  function isJpeg(v) { return typeof v === "string" && v.length < 6e6 && v.slice(0, 4) === "/9j/" && /^[A-Za-z0-9+\/]+=*$/.test(v); }

  /** 還有日誌在用的照片。 */
  function picsUsed(map) {
    var out = {};
    for (var k in map) if (!map[k].x && map[k].pics) map[k].pics.forEach(function (p) { out[p] = 1; });
    return out;
  }
  /** 還有日誌、記事在用的檔案：id → { id, n, s }。 */
  function filesUsed(map) {
    var out = {};
    for (var k in map) if (!map[k].x && map[k].files) map[k].files.forEach(function (f) { out[f.id] = f; });
    return out;
  }
  /** 全部的附檔，一個檔一列（最近動過的在前）：[{ f, it 最近附它的那一筆, n 一共附在幾筆 }]。q：檔名、那一筆的字。 */
  function fileList(items, q) {
    var by = {}, out = [], words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
    items.forEach(function (it) {
      (it.files || []).forEach(function (f) {
        var x = by[f.id];
        if (!x) { x = by[f.id] = { f: f, it: it, n: 0, hay: "" }; out.push(x); }
        x.n++; x.hay += (" " + f.n + " " + (it.title || "") + " " + it.text).toLowerCase();
        if (newer(it, x.it)) { x.f = f; x.it = it; }
      });
    });
    return out.filter(function (x) { return words.every(function (w) { return x.hay.indexOf(w) >= 0; }); })
      .sort(function (a, b) { return b.it.u - a.it.u || (a.f.n < b.f.n ? -1 : 1); });
  }
  /** 印出來、傳給別人時：檔案不放進去，只寫有附哪些。 */
  function withFiles(it) { return it.text + (it.files ? (it.text ? "\n" : "") + "附檔：" + it.files.map(function (f) { return f.n; }).join("、") : ""); }

  /** 備份檔的文字 → 整理好的項目。不是 Daybook 的檔 → 丟出說得清楚的錯誤。 */
  function parseImport(text) {
    var data;
    try { data = JSON.parse(text); } catch (e) { throw new Error("這個檔打不開：不是 Daybook 的備份檔（內容不是 JSON）"); }
    if (!data || data.app !== "daybook" || !Array.isArray(data.items)) throw new Error("這不是 Daybook 的備份檔");
    if (data.format > FORMAT) throw new Error("這個備份檔是比較新的 Daybook 做的，請先更新這台裝置上的 Daybook 再匯入");
    var items = [];
    data.items.forEach(function (raw) { var it = clean(raw); if (it) items.push(it); });
    var pics = {};
    for (var id in data.pics || {}) {                                   // 照片：JPEG 的 base64（"/9j/" 開頭），其他一律不收
      var p = data.pics[id];
      if (okId(id) && p && isJpeg(p.full) && isJpeg(p.thumb)) pics[id] = { full: p.full, thumb: p.thumb };
    }
    var used = {}, files = {};                                          // 附檔：只收真的有附在哪一筆的；內容是 base64，放回去時才解開
    items.forEach(function (it) { (it.files || []).forEach(function (f) { used[f.id] = f; }); });
    for (var fid in data.files || {}) if (Object.prototype.hasOwnProperty.call(used, fid) && typeof data.files[fid] === "string" && data.files[fid]) files[fid] = { n: used[fid].n, data: data.files[fid] };
    return { items: items, pics: pics, files: files, skipped: data.items.length - items.length, device: str(data.device, MAX.by) };
  }

  /** 匯出成 Markdown：一天一段（待辦、日誌），最後是記事本。f = { from, to }（可以不給）。 */
  function toMarkdown(items, f) {
    f = f || {};
    var days = {};
    function slot(d) { return days[d] || (days[d] = { todos: [], notes: [] }); }
    var someday = [];
    items.forEach(function (it) {
      if (it.t === "todo") {
        var d = it.done ? it.doneOn : it.date;
        if (!d) someday.push(it); else slot(d).todos.push(it);
      } else if (it.t === "note") slot(it.date).notes.push(it);
    });
    var out = ["# Daybook", ""];
    Object.keys(days).sort().forEach(function (d) {
      if ((f.from && d < f.from) || (f.to && d > f.to)) return;
      out.push("## " + d + "　星期" + weekday(d), "");
      days[d].todos.sort(byCreated).forEach(function (t) { out.push("- [" + (t.done ? "x" : " ") + "] " + t.text); });
      if (days[d].todos.length && days[d].notes.length) out.push("");
      days[d].notes.sort(function (a, b) { return a.time < b.time ? -1 : a.time > b.time ? 1 : byCreated(a, b); })
        .forEach(function (n) {
          var lines = withFiles(n).split("\n");
          out.push("- " + n.time + "　" + (n.kind !== "log" ? "〔" + kindName(n.kind) + "〕" : "") + lines[0] + (n.pics ? "（照片 " + n.pics.length + " 張）" : ""));
          lines.slice(1).forEach(function (l) { out.push("  " + l); });
        });
      out.push("");
    });
    if (someday.length) {
      out.push("## 沒排日期的待辦", "");
      someday.sort(byCreated).forEach(function (t) { out.push("- [ ] " + t.text); });
      out.push("");
    }
    var pgs = pages(items, "").concat(items.filter(function (it) { return isClose(it.id); }));
    if (pgs.length) {
      out.push("# 記事本", "");
      pgs.forEach(function (p) { out.push("## " + (p.title || "（沒有標題）"), "", withFiles(p) + (p.pics ? "\n（照片 " + p.pics.length + " 張）" : ""), ""); });
    }
    return out.join("\n");
  }

  // ------------------------------------------------------------ 一個標籤（樣品）的時間軸、每週回顧
  function noteOrder(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.time < b.time ? -1 : a.time > b.time ? 1 : byCreated(a, b); }

  /** more：Magic Tool 的步驟（{ t: "magic", date, time… }），排進同一條時間軸；沒有日期的放 undated。
   *  有這個標籤的全部東西：days（新的在前，一天裡照時間）、someday（沒排日期的待辦）、pages、pics（新的在前：{ id, from }）。 */
  function tagLine(items, tag, more) {
    var out = { name: tag, days: [], someday: [], pages: [], weeks: [], pics: [], files: [], undated: [], notes: 0, todos: 0, open: 0, closed: null }, slots = {}, key = String(tag).toLowerCase(), forms = {}, mine = closeId(tag);
    function put(date, it) { (slots[date] = slots[date] || []).push(it); }
    items.forEach(function (it) {
      if (it.id === mine) { out.closed = closeRead(it); return; }
      if (!hasTag(it, tag)) return;
      if (it.t === "note") { out.notes++; put(it.date, it); }
      else if (it.t === "page") (planWeek(it.id) ? out.weeks : out.pages).push(it);
      else { out.todos++; if (!it.done) out.open++; var d = it.done ? it.doneOn : it.date; if (d) put(d, it); else out.someday.push(it); }
      (it.tags || []).forEach(function (x) { if (x.toLowerCase() === key) forms[x] = (forms[x] || 0) + 1; });
    });
    out.name = topName(forms) || tag;
    (more || []).forEach(function (m) { if (isYmd(m.date)) put(m.date, m); else out.undated.push(m); });
    out.days = Object.keys(slots).sort().reverse().map(function (d) {
      return { date: d, items: slots[d].sort(function (a, b) { return (a.t === "todo" ? 0 : 1) - (b.t === "todo" ? 0 : 1) || (a.t === "todo" ? byCreated(a, b) : a.time < b.time ? -1 : a.time > b.time ? 1 : byCreated(a, b)); }) };
    });
    out.days.forEach(function (d) { d.items.forEach(function (it) { (it.pics || []).forEach(function (p) { out.pics.push({ id: p, from: it.id }); }); }); });
    out.weeks.sort(function (a, b) { return a.id < b.id ? 1 : -1; });
    out.pages.concat(out.weeks).forEach(function (it) { (it.pics || []).forEach(function (p) { out.pics.push({ id: p, from: it.id }); }); });
    out.files = fileList(items.filter(function (it) { return it.files && it.id !== mine && hasTag(it, tag); }));
    return out;
  }

  /** 樣品總覽：每個標籤最後一次動它是哪天、還有幾項沒做、幾筆、幾張、最近寫的一句、最近的照片。最近動過的在前。 */
  // ---- 樣品結案：一頁記事，id 由編號算（兩台裝置各自結案也只有一頁）。標題「#A012」，內容第一行「結案 日期」，後面是結論。舊版看到的是一頁普通的記事。
  var CLOSED = /^結案 (\d{4}-\d{2}-\d{2})\s*$/;
  // ---------------------------------------------------------------- 文獻（v0.22.0）
  // 一篇論文 = 一頁固定編號的記事（和樣品結案一樣，不是新的資料格式；舊版看到的是普通的一頁）。內容是一般的字：
  // 最上面幾行「作者：…」，下面每一格是一個小標「# 方法」。同一篇（同一個 DOI，沒有就比標題）編號一樣，所以加第二次會發現已經有了。
  var LIT = [{ id: "gist", head: "一句話結論", pass: 1 }, { id: "read", head: "要不要細讀", pass: 1 }, { id: "bg", head: "背景", pass: 1 }, { id: "terms", head: "名詞", pass: 1 }, { id: "outline", head: "架構", pass: 1 }, { id: "figs", head: "圖", pass: 1 },
    { id: "sample", head: "對象", pass: 2 }, { id: "cond", head: "條件", pass: 2 }, { id: "method", head: "方法", pass: 2 }, { id: "nums", head: "關鍵數字", pass: 2 },
    { id: "doubt", head: "存疑", pass: 3 }, { id: "mine", head: "和我的關係", pass: 3 }];
  var LIT_META = [["title", "標題"], ["authors", "作者"], ["journal", "期刊"], ["year", "年份"], ["doi", "DOI"], ["arxiv", "arXiv"], ["status", "讀到"], ["cat", "類別"]];      // 類別排最後：舊版不認得的那一行只會被它放到下面，不會連別行一起帶走
  var LIT_STATUS = ["", "掃過", "讀懂", "精讀"];
  var LIT_LINE = /^(標題|作者|期刊|年份|DOI|arXiv|讀到|類別)[：:]\s*(.*)$/;
  /** 挑句子的種類：[代號, 畫面上的字, 填進哪一格, 「自動整理」最多拿幾句]。同一句只出現一次：排前面的先拿。 */
  var LIT_FACETS = [["goal", "目標", "gist", 1], ["concl", "結論", "gist", 2], ["bg", "背景", "bg", 2], ["open", "存疑", "doubt", 2], ["method", "方法", "method", 2], ["result", "結果", "nums", 2], ["numbers", "數字", "nums", 3]];
  /** 整理方式：[代號, 畫面上的字]。recent、title 不分組。 */
  var LIT_COLS = ["gist", "method", "nums", "doubt", "mine"];                     // 統整預設排哪幾格
  var LIT_BY = [["recent", "最近改過"], ["added", "加入時間"], ["cat", "類別"], ["year", "年份"], ["status", "讀到哪"], ["title", "標題"]];
  function isLit(id) { return /^lit[0-9a-z]{16}$/.test(id || ""); }
  /** 「實驗、石墨烯」→ ["實驗", "石墨烯"]：一篇可以有好幾個類別（最多 6 個、每個 24 個字）。 */
  function litCats(v) {
    var out = [], seen = {};
    String(v || "").split(/[、,，;；\n]/).forEach(function (x) {
      x = x.replace(/\s+/g, " ").replace(/^#/, "").trim().slice(0, 24);
      if (x && !seen[x.toLowerCase()] && out.length < 6) { seen[x.toLowerCase()] = 1; out.push(x); }
    });
    return out;
  }
  function litKey(f) {
    var doi = String((f && f.doi) || "").trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
    if (doi) return "doi:" + doi;
    var ax = String((f && f.arxiv) || "").trim().toLowerCase().replace(/^arxiv:\s*/, "").replace(/v\d+$/, "");
    if (ax) return "arxiv:" + ax;
    return "t:" + String((f && f.title) || "").toLowerCase().replace(/[^a-z0-9\u00c0-\uffff]/g, "").slice(0, 100);
  }
  function litId(f) { return "lit" + derivedId("lit:" + litKey(f)); }
  /** 那一頁 → { title, authors, journal, year, doi, arxiv, status: 0～3, fields: { gist: "…" }, more: [{ head, text }], top: 小標以前的字 }。 */
  function litRead(it) {
    var out = { title: (it && it.title) || "", authors: "", journal: "", year: "", doi: "", arxiv: "", status: 0, cat: "", fields: {}, more: [], top: "" };
    var lines = String((it && it.text) || "").split("\n"), i = 0, m, cur = null, buf = [], k, j;
    for (; i < lines.length; i++) {
      m = LIT_LINE.exec(lines[i]);
      if (!m) {
        // v0.22.0 不認得「類別」：它改過的那一頁，這一行會被隔一個空行放到下面。接回來。
        for (j = i; j < lines.length && !lines[j].trim(); j++) { /* 跳過空行 */ }
        if (j > i && j < lines.length && /^類別[：:]/.test(lines[j])) { i = j - 1; continue; }
        break;
      }
      for (k = 0; k < LIT_META.length; k++) if (LIT_META[k][1] === m[1]) out[LIT_META[k][0]] = m[2].trim();
    }
    out.status = Math.max(0, LIT_STATUS.indexOf(String(out.status)));
    out.cat = litCats(out.cat).join("、");
    function flush() {
      var text = buf.join("\n").replace(/^\n+|\s+$/g, "");
      if (cur === null) out.top = text;
      else {
        var f = null;
        for (k = 0; k < LIT.length; k++) if (LIT[k].head === cur) f = LIT[k];
        if (f && out.fields[f.id] === undefined) out.fields[f.id] = text; else out.more.push({ head: cur, text: text });
      }
      buf = [];
    }
    for (; i < lines.length; i++) {
      m = /^#\s+(.+?)\s*$/.exec(lines[i]);
      if (m) { flush(); cur = m[1]; } else buf.push(lines[i]);
    }
    flush();
    return out;
  }
  /** 反過來：寫成那一頁的字。空的格子不寫。 */
  function litWrite(f) {
    var out = [], k, v;
    for (k = 0; k < LIT_META.length; k++) {
      v = LIT_META[k][0] === "status" ? LIT_STATUS[f.status] || "" : LIT_META[k][0] === "cat" ? litCats(f.cat).join("、") : String(f[LIT_META[k][0]] || "").replace(/\s+/g, " ").trim();
      if (LIT_META[k][0] === "title" && v.length <= MAX.title) v = "";              // 標題放得進標題那一格就不用再寫一次
      if (v) out.push(LIT_META[k][1] + "：" + v);
    }
    if (f.top && String(f.top).trim()) out.push("", String(f.top).trim());
    LIT.forEach(function (x) { var t = String((f.fields || {})[x.id] || "").replace(/\s+$/, ""); if (t.trim()) out.push("", "# " + x.head, t); });
    (f.more || []).forEach(function (x) { if (String(x.text || "").trim()) out.push("", "# " + x.head, String(x.text).replace(/\s+$/, "")); });
    return out.join("\n");
  }
  function makeLit(f, ctx) {
    return clean(stamp({ id: litId(f), t: "page", c: ctx.now, title: str(f.title || "", MAX.title), text: litWrite(f), files: f.files }, null, ctx));
  }
  function lits(items, q, status) {
    var out = items.filter(function (it) { return it.t === "page" && isLit(it.id) && matches(it, q) && (status === undefined || status === null || litRead(it).status === status); });
    out.sort(function (a, b) { return b.u - a.u; });
    return out;
  }
  /** 用過的類別：[{ name, n }]，篇數多的在前。 */
  function litKnown(items) {
    var map = {}, out = [];
    items.forEach(function (it) {
      if (!it || it.x || it.t !== "page" || !isLit(it.id)) return;
      litCats(litRead(it).cat).forEach(function (c) { var k = c.toLowerCase(); if (!map[k]) out.push(map[k] = { name: c, n: 0 }); map[k].n++; });
    });
    out.sort(function (a, b) { return b.n - a.n || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); });
    return out;
  }
  /**
   * 照整理方式排：[{ key, name, items }]。recent、title 只有一組（name 是空的）。
   * 類別：一篇有兩個類別就兩邊都出現；沒有的排最後。rev：整個倒過來。
   */
  function litArrange(list, by, rev) {
    var rows = list.map(function (it) { return { it: it, d: litRead(it) }; }), groups = [], map = {};
    function byU(a, b) { return b.it.u - a.it.u; }
    function put(key, name, order, r) { if (!map[key]) groups.push(map[key] = { key: key, name: name, order: order, rows: [] }); map[key].rows.push(r); }
    if (by === "title") {
      rows.sort(function (a, b) { var x = String(a.d.title).toLowerCase(), y = String(b.d.title).toLowerCase(); return x < y ? -1 : x > y ? 1 : byU(a, b); });
      groups = [{ key: "", name: "", rows: rows }];
    } else if (by === "added") {
      rows.sort(function (a, b) { return (b.it.c || 0) - (a.it.c || 0) || byU(a, b); });
      rows.forEach(function (r) { var dt = new Date(r.it.c || r.it.u), k = dt.getFullYear() * 100 + dt.getMonth() + 1; put(String(k), dt.getFullYear() + " 年 " + (dt.getMonth() + 1) + " 月加入", -k, r); });
    } else if (by === "cat") {
      rows.sort(byU);
      rows.forEach(function (r) { var cs = litCats(r.d.cat); if (!cs.length) put("", "還沒分類", 1, r); else cs.forEach(function (c) { put("c:" + c.toLowerCase(), c, 0, r); }); });
      groups.sort(function (a, b) { return a.order - b.order || b.rows.length - a.rows.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); });
    } else if (by === "year") {
      rows.sort(byU);
      rows.forEach(function (r) { var y = (/\d{4}/.exec(r.d.year) || [""])[0]; put(y, y ? y + " 年" : "沒有年份", y ? -Number(y) : 1, r); });
      groups.sort(function (a, b) { return a.order - b.order; });
    } else if (by === "status") {
      rows.sort(byU);
      rows.forEach(function (r) { put(String(r.d.status), LIT_STATUS[r.d.status] || "還沒讀", r.d.status, r); });
      groups.sort(function (a, b) { return a.order - b.order; });
    } else { rows.sort(byU); groups = [{ key: "", name: "", rows: rows }]; }
    if (rev) { groups.reverse(); groups.forEach(function (g) { g.rows.reverse(); }); }
    return groups.map(function (g) { return { key: g.key, name: g.name, items: g.rows.map(function (r) { return r.it; }) }; });
  }
  /** 這一篇的字裡出現了哪些已經用過的類別（還沒放的）：最多 3 個。英文、數字的類別要是完整的一個詞。 */
  function litSuggest(d, known, extra) {
    var text = (String(d.title || "") + "\n" + String(extra || "")).toLowerCase(), have = {}, out = [];
    litCats(d.cat).forEach(function (c) { have[c.toLowerCase()] = 1; });
    (known || []).forEach(function (k) {
      var n = String(k.name || k).toLowerCase(), at;
      if (n.length < 2 || have[n] || out.length >= 3) return;
      for (at = text.indexOf(n); at >= 0; at = text.indexOf(n, at + 1)) {
        if (/^[\x00-\x7f]+$/.test(n) && (/[a-z0-9]/.test(text.charAt(at - 1)) || /[a-z0-9]/.test(text.charAt(at + n.length)))) continue;
        out.push(k.name || k); return;
      }
    });
    return out;
  }
  /** 照字面猜這一篇是哪一型："review"、"exp"、"theory"，看不出來 → ""。只是建議，由人按了才放進類別。 */
  function litKind(title, body) {
    var t = String(title || "").toLowerCase(), b = (t + "\n" + String(body || "")).toLowerCase();
    function n(re) { var m = b.match(re); return m ? m.length : 0; }
    if (/\b(review|survey|perspective|roadmap|colloquium|progress report)\b|綜述|回顧|評論/.test(t) || /\b(this|the present|in this) (review|survey|perspective)\b|\bwe review\b/.test(b)) return "review";
    var e = n(/\bwe (measure|observe|fabricate|grow|report (the |an? )?(observation|measurement))|\bmeasurements? (of|on|were|was|show|reveal)|\b(devices?|samples?|films?|crystals?) (were|was) (fabricated|grown|prepared|exfoliated)|\bexperiment(al|ally|s)?\b|實驗|量測/g);
    var h = n(/\bfirst[- ]principles|\bdensity[- ]functional|\bdft\b|\bab initio\b|\bwe (calculate|compute|derive|simulate|propose a (theory|model))|\btheor(y|etical|etically)\b|\bnumerical(ly)? (simulat|calculat|solv)|\bmonte carlo\b|\btight[- ]binding\b|\bmean[- ]field\b|理論|計算/g);
    return e && e >= 3 * h ? "exp" : h && h >= 3 * e ? "theory" : "";      // 兩邊都像就不猜
  }
  /** 架構卡 → 可以填進筆記的東西：{ outline, figs（各一段字）, cand: [{ facet, to, text, p, auto }] }。auto：「自動整理」會拿的那幾句（每一種前幾句）。 */
  function litCard(c) {
    function line(text, page) { return "- " + String(text).replace(/\s+/g, " ").trim() + " 〔p." + page + "〕"; }
    function cutTo(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
    // 架構：主文沒有小標時用每段的第一句；有小標的接在後面（例如只有補充資料有小標）
    var outline = (c.topics || []).slice(0, (c.outline || []).length ? 16 : 12).map(function (x) { return line(cutTo(x.text, 160), x.p); }).concat((c.outline || []).slice(0, 40).map(function (x) { return (x.level > 1 ? "  " : "") + line(x.name, x.p); }));
    // 圖：圖說，下面縮排「文：」是內文講到這張圖的句子
    // 再下面縮排「圖說：」（標題後面的說明）、「分圖 a：」（每一張分圖在畫什麼，v0.30.0）：都是照圖說抄的
    var figs = (c.figs || []).slice(0, 30).map(function (x) { return [line("Fig. " + x.num + "：" + cutTo(x.first || x.text, 200), x.p)].concat((x.parts || []).slice(0, 12).map(function (q) { return "  " + (q.k ? "分圖 " + String(q.k).replace(/[：:\s]+/g, " ").trim().slice(0, 14) : "圖說") + "：" + cutTo(String(q.text).replace(/\s+/g, " ").trim(), 280); })).concat((x.said || []).slice(0, 2).map(function (s) { return "  文：" + cutTo(String(s.text).replace(/\s+/g, " ").trim(), 320) + " 〔p." + s.p + "〕"; })).join("\n"); });
    var terms = (c.terms || []).slice(0, 20).map(function (x) { return line(x.abbr + "：" + x.full, x.p); });
    var cand = [], seen = {};
    LIT_FACETS.forEach(function (fc) {
      var mine = [];
      (c[fc[0]] || []).forEach(function (s) {
        var t = String(s.text || "").replace(/\s+/g, " ").trim();
        if (!t || seen[t]) return;
        seen[t] = 1;
        mine.push({ facet: fc[0], to: fc[2], text: t, p: s.p, auto: false, score: typeof s.score === "number" ? s.score : 0 });
      });
      // 「自動整理」拿分數最高的前幾句（分數一樣的，前面的先）；畫面上還是照原文的順序
      mine.map(function (x, i) { return { x: x, i: i }; }).sort(function (a, b) { return b.x.score - a.x.score || a.i - b.i; }).slice(0, fc[3]).forEach(function (r) { r.x.auto = true; });
      mine.forEach(function (x) { delete x.score; cand.push(x); });
    });
    return { outline: outline.join("\n"), figs: figs.join("\n"), terms: terms.join("\n"), cand: cand };
  }
  /**
   * 把架構卡挑的填進那一篇（d 是 litRead 的結果，直接改）。o：{ outline, figs（要不要放）, picks（cand 裡要放的）, auto（是不是「自動整理」）}。
   * 已經有的句子不重複放；原本寫的字不動（架構、圖說是整格換掉，其他是接在後面）。自動的每句標「自動」：看得出來不是人挑的。回傳放了幾句。
   */
  function litFill(d, card, o) {
    var n = 0;
    if (o.outline && card.outline && !(o.auto && String(d.fields.outline || "").trim())) d.fields.outline = card.outline;
    if (o.figs && card.figs && !(o.auto && String(d.fields.figs || "").trim())) d.fields.figs = card.figs;
    if (o.terms && card.terms && !String(d.fields.terms || "").trim()) d.fields.terms = card.terms;          // 名詞：已經寫了就不動
    (o.picks || []).forEach(function (x) {
      var old = d.fields[x.to] || "";
      if (old.indexOf(x.text) >= 0) return;
      var l = "- " + x.text + " 〔p." + x.p + (o.auto ? "・自動" : "") + "〕";
      d.fields[x.to] = old ? old.replace(/\s+$/, "") + "\n" + l : l;
      n++;
    });
    return n;
  }
  /** 一組文獻的統整：一段可以貼到別處的字。names：每一格在畫面上叫什麼（{ gist: "一句話結論" }）。 */
  function litDigest(list, name, names, keys) {
    var out = ["# " + name + "（" + list.length + "）"];
    list.forEach(function (it) {
      var d = litRead(it), who = String(d.authors || "").split(/,| and /)[0].trim(), more = /,| and /.test(d.authors || "");
      out.push("", "## " + (d.title || "（沒有標題）"), [who ? who + (more ? " 等" : "") : "", d.journal, d.year, LIT_STATUS[d.status] || "還沒讀"].filter(Boolean).join("・"));
      (keys || LIT_COLS).forEach(function (k) {
        var t = String(d.fields[k] || "").trim(), head = (names && names[k]) || k;
        if (t) out.push(head + "：" + (t.indexOf("\n") < 0 ? t.replace(/^- /, "") : "\n" + t));
      });
    });
    return out.join("\n");
  }
  // ---- 補充資料附在主文那一篇底下（v0.30.0）：還是一般的字，圖編成 S1、S2，出處寫「〔補充 p.N〕」 ----
  var SUPP_TAIL = /\s*[(（]\s*(?:supporting|supplementa(?:ry|l))\s+(?:information|materials?|data)\s*[)）]\s*$/i, SUPP_HEAD = /^(?:supporting|supplementa(?:ry|l))\s+(?:information|materials?|data)(?:\s+(?:for|to|of))?\s*[:：\u2014\u2013-]?\s*/i;
  /** 標題 → { supp: 看起來是不是補充資料, main: 拿掉「(Supporting Information)」「Supplementary Information for」以後的標題 } */
  function litSuppTitle(t) {
    t = String(t || "").trim();
    var main = t.replace(SUPP_TAIL, "").replace(SUPP_HEAD, "").trim();
    return { supp: main !== t, main: main };
  }
  /** 架構卡看起來是不是補充資料：標題寫了，或是圖全部是 S 開頭的編號（兩張以上）。 */
  function litIsSupp(card) {
    var figs = (card && card.figs) || [];
    return litSuppTitle(card && card.title).supp || (figs.length >= 2 && figs.every(function (x) { return /^S/i.test(String(x.num)); }));
  }
  /** 已經在文獻裡的那一篇（d 是 litRead）看起來是不是補充資料：標題寫了，或「圖」那一格的圖全部是 S 開頭的編號（兩張以上）。 */
  function litLooksSupp(d) {
    if (litSuppTitle(d && d.title).supp) return true;
    var nos = litFigs(((d && d.fields) || {}).figs || "").map(function (x) { return figNo(x.head); }).filter(Boolean);
    return nos.length >= 2 && nos.every(function (n) { return /^S/.test(n); });
  }
  /** 這份補充資料（f：{ title, doi, arxiv }）的主文是哪一篇：DOI 或 arXiv 編號一樣，或標題一樣（拿掉補充資料那幾個字、不分大小寫和標點）。skip：不要找到自己。找不到 → null。 */
  function litMain(items, f, skip) {
    function key(t) { return litSuppTitle(t).main.toLowerCase().replace(/[^a-z0-9\u00c0-\uffff]/g, ""); }
    var want = key(f && f.title), doi = String((f && f.doi) || "").trim().toLowerCase(), ax = String((f && f.arxiv) || "").trim().toLowerCase().replace(/v\d+$/, ""), hit = null;
    (items || []).forEach(function (it) {
      if (hit || !it || it.x || !isLit(it.id) || it.id === skip) return;
      var d = litRead(it);
      if (litSuppTitle(d.title).supp) return;                                // 別的補充資料不算主文
      if ((doi && String(d.doi || "").trim().toLowerCase() === doi) || (ax && String(d.arxiv || "").trim().toLowerCase().replace(/v\d+$/, "") === ax) || (want.length >= 12 && key(d.title) === want)) hit = it;
    });
    return hit;
  }
  /** 一張圖那一行開頭的編號：「- Fig. S3：…」→ "S3"；不是圖 → ""。 */
  function figNo(head) { var m = /^\s*(?:-\s+)?Fig\.\s*([A-Za-z]?\d{1,3})\s*[：:]/.exec(String(head || "")); return m ? m[1].toUpperCase() : ""; }
  function suppNo(n) { n = String(n || "").toUpperCase(); return /^S/.test(n) ? n : "S" + n.replace(/^[A-Z]/, ""); }
  /**
   * 把補充資料的圖放進主文那一篇（d 是主文的 litRead，直接改）。figs：[{ head, note, file, said, parts }]（litFigs 的樣子）。
   * 編號沒有 S 的補上 S；出處的「〔p.N〕」改成「〔補充 p.N〕」（那是補充資料那個檔的頁碼）。主文已經有同一個編號的不重複放，原本寫的字不動。→ 放了幾張。
   */
  function litAddSupp(d, figs) {
    var have = {}, old = String(d.fields.figs || "").replace(/\s+$/, ""), add = [];
    litFigs(old).forEach(function (x) { var n = figNo(x.head); if (n) have[n] = 1; });
    function mark(l) { return String(l).replace(/〔p\.(\d+)((?:・自動)?)〕\s*$/, "〔補充 p.$1$2〕"); }
    (figs || []).forEach(function (x) {
      var n = figNo(x.head);
      if (!n) return;
      var s = suppNo(n);
      if (have[s]) return;
      have[s] = 1;
      add.push({ head: mark(String(x.head).replace(/^(\s*(?:-\s+)?Fig\.\s*)[A-Za-z]?\d{1,3}/, "$1" + s)), note: x.note || "", file: x.file || "", parts: x.parts || [], said: (x.said || []).map(mark) });
    });
    if (add.length) d.fields.figs = (old ? old + "\n" : "") + litFigsWrite(add);
    return add.length;
  }
  /** 架構卡（paper.js 讀補充資料那個檔的結果）→ litAddSupp 要的樣子。 */
  function litSuppFigs(card) { return litFigs(litCard({ figs: (card && card.figs) || [] }).figs); }
  /**
   * 已經放成獨立一篇的補充資料併進主文（dm、ds 是兩篇的 litRead，直接改 dm）：圖照 litAddSupp；其他格子有寫字的，接在主文同一格後面、前面加一行「（補充資料）」。
   * 一個字都不少。→ { figs: 放了幾張, kept: 接過去幾格 }
   */
  function litSuppMerge(dm, ds) {
    var out = { figs: litAddSupp(dm, litFigs(ds.fields.figs || "")), kept: 0 }, moved = {};
    litFigs(dm.fields.figs || "").forEach(function (x) { var n = figNo(x.head); if (n) moved[n] = 1; });
    var left = litFigs(ds.fields.figs || "").filter(function (x) { var n = figNo(x.head); return !n; });          // 「圖」那一格裡不是圖的行：照樣留著
    LIT.forEach(function (f) {
      var t = f.id === "figs" ? litFigsWrite(left) : String(ds.fields[f.id] || "").replace(/\s+$/, "");
      if (!t.trim()) return;
      var old = String(dm.fields[f.id] || "").replace(/\s+$/, "");
      dm.fields[f.id] = (old ? old + "\n" : "") + "（補充資料）\n" + t;
      out.kept++;
    });
    return out;
  }
  /**
   * 一篇文獻 → 三頁簡報要放的字（v0.30.0）：[{ title, sub, lines, pics }]。只是把筆記裡的字換一種排法，不另外產生句子。
   * 第一頁：這篇在講什麼（一句話結論、背景、名詞）；第二頁：圖和數字（有放截圖的前兩張圖、關鍵數字、方法）；第三頁：和我的關係（我的想法、存疑、和別篇的關係）。
   * names：每一格在畫面上叫什麼（words.js 的 lit.plain）；links：["支持：標題"]。出處寫成「(p.3)」「(補充p.3)」，「・自動」拿掉。
   */
  function litSlides(d, names, links) {
    names = names || {};
    function rows(k, n) {
      return String(d.fields[k] || "").split("\n").filter(function (l) { return l.trim(); }).slice(0, n).map(function (l) { var x = litLine(l); return "・" + x.text + pg(x); });
    }
    function pg(x) { return x.p ? " (" + (x.supp ? "補充" : "") + "p." + x.p + ")" : ""; }          // 半形括號、中間不留空格：簡報折行時頁碼不會被切成兩行
    function part(k, n, out) { var r = rows(k, n); if (r.length) { if (out.length) out.push(""); out.push("【" + (names[k] || k) + "】"); r.forEach(function (x) { out.push(x); }); } }
    var who = litWho(d), yr = (/\d{4}/.exec(d.year || "") || [""])[0], sub = [who, yr].filter(Boolean).join(", "), title = String(d.title || "（沒有標題）");
    var a = [], b = [], c = [], pics = [];
    rows("gist", 4).forEach(function (x) { a.push(x); });
    part("bg", 3, a); part("terms", 5, a);
    var figs = litFigs(d.fields.figs || "").filter(function (x) { return figNo(x.head); }), shown = figs.filter(function (x) { return x.file; }).slice(0, 2);
    (shown.length ? shown : figs.slice(0, 2)).forEach(function (x) {
      var cap = litLine(x.head);
      b.push("・" + cap.text + pg(cap));
      if (x.note) b.push("　→ " + x.note);
      if (x.file) pics.push(x.file);
    });
    part("nums", 6, b); part("method", 2, b);
    rows("mine", 6).forEach(function (x) { c.push(x); });
    part("doubt", 4, c);
    if (links && links.length) { if (c.length) c.push(""); c.push("【和別篇的關係】"); links.slice(0, 5).forEach(function (l) { c.push("・" + l); }); }
    var empty = "（筆記裡這幾格還沒有寫）";
    return [{ title: title, sub: [sub, d.journal].filter(Boolean).join("・"), lines: a.length ? a : [empty], pics: [] },
      { title: (names.figs || "圖") + "、" + (names.nums || "關鍵數字"), sub: sub, lines: b.length ? b : [empty], pics: pics },
      { title: names.mine || "和我的關係", sub: sub, lines: c.length ? c : [empty], pics: [] }];
  }
  // ---- 三頁整理可以自己改（v0.31.0）：改過的記在那一篇裡「# 三頁整理」小標下面，還是一般的字（舊版看到的是一個不認得的小標，原樣留著） ----
  var DECK_HEAD = "三頁整理", DECK_ESC = /^ *(?:#|圖檔[：:])/, DECK_UN = /^ +(?:#|圖檔[：:])/, DECK_PICS = /^圖檔[：:]\s*(（不放）|[0-9a-z]{6,40}(?:\s+[0-9a-z]{6,40})*)\s*$/;
  /** 改過的三頁：[{ title, lines, pics? }]；沒有改過 → null。pics（v0.33.0）：這一格選的圖（截圖的代號，可以是空的＝不放）；沒有這個欄位＝照預設（舊版記的）。 */
  function litDeckRead(d) {
    var sec = null, out = [], cur = null;
    (d.more || []).forEach(function (x) { if (!sec && x.head === DECK_HEAD) sec = x; });
    if (!sec) return null;
    String(sec.text || "").split("\n").forEach(function (l) {
      var m = /^##\s?(.*)$/.exec(l);
      if (m) { out.push(cur = { title: m[1].trim(), lines: [] }); return; }
      if (cur && !cur.lines.length && cur.pics === undefined && (m = DECK_PICS.exec(l))) { cur.pics = m[1] === "（不放）" ? [] : m[1].split(/\s+/); return; }
      if (cur) cur.lines.push(DECK_UN.test(l) ? l.slice(1) : l);
    });
    out.forEach(function (pg) { while (pg.lines.length && !pg.lines[pg.lines.length - 1].trim()) pg.lines.pop(); });
    return out.length ? out : null;
  }
  /** 記下改過的三頁（直接改 d）；pages 是空的 → 拿掉（回到照筆記排）。「#」開頭的行前面加一個空格，才不會被當成小標；讀的時候拿掉，一個字都不少。 */
  function litDeckWrite(d, pages) {
    d.more = (d.more || []).filter(function (x) { return x.head !== DECK_HEAD; });
    if (!pages || !pages.length) return d;
    var text = pages.map(function (pg) {
      var lines = (pg.lines || []).map(function (l) { l = String(l).replace(/\r/g, ""); return DECK_ESC.test(l) ? " " + l : l; });
      while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
      var pics = Array.isArray(pg.pics) ? ["圖檔：" + (pg.pics.length ? pg.pics.join(" ") : "（不放）")] : [];          // 「## 標題」下面第一行；舊版（v0.32.0 以前）會把它當成一般的一行
      return ["## " + String(pg.title || "").replace(/\s+/g, " ").trim()].concat(pics, lines).join("\n");
    }).join("\n");
    d.more.push({ head: DECK_HEAD, text: text });
    return d;
  }
  /** 這一篇有截圖的圖：[{ no: "2"、"S1", file: 截圖的代號, text: 圖說 }]，照「圖」那一格的順序。三頁整理選圖用。 */
  function litShots(d) {
    return litFigs(((d && d.fields) || {}).figs || "").filter(function (x) { return x.file && figNo(x.head); }).map(function (x) { return { no: figNo(x.head), file: x.file, text: litLine(x.head).text }; });
  }
  /** 兩份三頁是不是一樣（比標題、每一行、選的圖；後面的空行不算）。 */
  function litDeckSame(a, b) {
    function norm(ps) { return JSON.stringify((ps || []).map(function (pg) { var l = (pg.lines || []).map(String); while (l.length && !l[l.length - 1].trim()) l.pop(); return [String(pg.title || "").replace(/\s+/g, " ").trim(), l, (pg.pics || []).join(" ")]; })); }
    return norm(a) === norm(b);
  }
  /** 三頁裡的一行是什麼：{ k: "gap"（空行）| "head"（【小標】）| "item"（・一句）| "note"（→ 我的話）| "text", t: 字, p: 後面的頁碼（"3"、"補充 3"，沒有就 ""） }。存成網頁檔、PDF 用。 */
  function deckLine(l) {
    l = String(l || "");
    if (!l.trim()) return { k: "gap", t: "", p: "" };
    var m = /^【(.+)】\s*$/.exec(l.trim());
    if (m) return { k: "head", t: m[1], p: "" };
    var pm = /\s*[(（](補充)?\s?p\.(\d+)[)）]\s*$/.exec(l), p = pm ? (pm[1] ? "補充 " : "") + pm[2] : "", body = pm ? l.slice(0, pm.index) : l;
    if ((m = /^[\s\u3000]*\u2192\s?(.*)$/.exec(body))) return { k: "note", t: m[1], p: p };
    if ((m = /^\s*[\u30fb\u2022\-]\s?(.*)$/.exec(body))) return { k: "item", t: m[1], p: p };
    return { k: "text", t: body.trim(), p: p };
  }
  /** 拿掉標「自動」的句子（自動整理放的，人沒有另外勾過）：直接改 d，回傳拿掉幾句。 */
  function litDropAuto(d) {
    var n = 0;
    LIT.forEach(function (f) {
      var t = d.fields[f.id];
      if (!t) return;
      var keep = String(t).split("\n").filter(function (l) { if (/・自動〕\s*$/.test(l)) { n++; return false; } return true; });
      d.fields[f.id] = keep.join("\n").replace(/^\n+|\s+$/g, "");
    });
    return n;
  }
  /**
   * 「圖」那一格 → 一張圖一項：[{ head: 那一行原本的字, note: 我的一句話, file: 截圖的檔案代號, said: 內文講到它的句子, parts: [{ k: "a"（""＝標題後面的說明）, text }] }]。
   * 還是一般的字：圖說那一行下面縮排的「我：…」「圖檔：…」。別的行原樣當成一項，一個字都不少。
   */
  function litFigs(text) {
    var out = [], cur = null, m;
    String(text || "").split("\n").forEach(function (l) {
      if (!l.trim()) return;
      if (cur && (m = /^\s+我[：:]\s?(.*)$/.exec(l)) && !cur.note) { cur.note = m[1]; return; }
      if (cur && (m = /^\s+文[：:]\s?(.+)$/.exec(l))) { cur.said.push(m[1].replace(/\s+$/, "")); return; }
      if (cur && (m = /^\s+圖檔[：:]\s*([0-9a-z]{6,40})\s*$/i.exec(l)) && !cur.file) { cur.file = m[1]; return; }
      if (cur && (m = /^\s+(?:分圖\s*([^：:]{1,14}?)|圖說)\s*[：:]\s?(.+)$/.exec(l))) { cur.parts.push({ k: (m[1] || "").trim(), text: m[2].replace(/\s+$/, "") }); return; }
      out.push(cur = { head: l.replace(/\s+$/, ""), note: "", file: "", said: [], parts: [] });
    });
    return out;
  }
  function litFigsWrite(items) {
    var out = [];
    items.forEach(function (x) {
      if (!String(x.head || "").trim()) return;
      out.push(x.head);
      (x.parts || []).forEach(function (q) { if (String(q.text || "").trim()) out.push("  " + (q.k ? "分圖 " + q.k : "圖說") + "：" + String(q.text).replace(/\s+/g, " ").trim()); });
      (x.said || []).forEach(function (t) { if (String(t).trim()) out.push("  文：" + String(t).replace(/\s+/g, " ").trim()); });
      if (String(x.note || "").trim()) out.push("  我：" + String(x.note).replace(/\s+/g, " ").trim());
      if (x.file) out.push("  圖檔：" + x.file);
    });
    return out.join("\n");
  }
  function litWho(d) {
    var list = String(d.authors || "").split(/\s*(?:,|;| and )\s*/).filter(Boolean), last = list.length ? list[0].trim().split(/\s+/).pop() : "";
    return last + (last && list.length > 1 ? " et al." : "");
  }
  /** 每一句可以拿去引用的字：[{ field, text, p, cite }]。cite：「句子（Tester et al., 2036, p.3）」。架構、圖、要不要細讀不算。 */
  function litQuotes(d) {
    var out = [], who = litWho(d), yr = (/\d{4}/.exec(d.year || "") || [""])[0];
    LIT.forEach(function (f) {
      if (f.id === "outline" || f.id === "figs" || f.id === "read") return;
      String(d.fields[f.id] || "").split("\n").forEach(function (l) {
        var m = /\s*〔(?:補充 )?p\.(\d+)(?:・自動)?〕\s*$/.exec(l), body = (m ? l.slice(0, m.index) : l).replace(/^\s*-\s+/, "").trim();
        if (!body) return;
        var src = [who, yr, m ? "p." + m[1] : ""].filter(Boolean).join(", ");
        out.push({ field: f.id, text: body, p: m ? Number(m[1]) : 0, cite: body + (src ? "（" + src + "）" : "") });
      });
    });
    return out;
  }
  /** 一組文獻 → BibTeX。作者、期刊是照字面讀進來的：存出去以前請人看一次。 */
  function litBib(list) {
    var used = {};
    function val(s) { return String(s || "").replace(/[{}\\]/g, "").replace(/\s+/g, " ").trim(); }
    return list.map(function (it) {
      var d = litRead(it), who = litWho(d).replace(/ et al\.$/, ""), yr = (/\d{4}/.exec(d.year || "") || [""])[0];
      var word = (/[A-Za-z]{4,}/.exec(d.title || "") || ["paper"])[0], key = (who + yr + word).replace(/[^A-Za-z0-9]/g, "").toLowerCase() || "paper", k = key, n = 1;
      while (used[k]) k = key + String.fromCharCode(96 + ++n);
      used[k] = 1;
      var authors = String(d.authors || "").split(/\s*(?:,|;| and )\s*/).filter(Boolean).join(" and ");
      var jm = /^(.*?)\s+(\d+)\s*,\s*(\S+)\s*$/.exec(d.journal || ""), rows = [["title", d.title], ["author", authors], ["journal", jm ? jm[1] : d.journal], ["volume", jm ? jm[2] : ""], ["pages", jm ? jm[3] : ""], ["year", yr], ["doi", d.doi]];
      if (d.arxiv) rows.push(["eprint", d.arxiv], ["archivePrefix", "arXiv"]);
      return "@" + (d.journal || !d.arxiv ? "article" : "misc") + "{" + k + ",\n" + rows.filter(function (r) { return val(r[1]); }).map(function (r) { return "  " + r[0] + " = {" + val(r[1]) + "}"; }).join(",\n") + "\n}";
    }).join("\n\n") + "\n";
  }
  /** 兩篇之間的關係：一般的字，放在「# 關聯」那個小標下面（「- 支持：標題 〔lit…〕」）。只寫在標的那一篇；另一篇那邊用 litBack 找。 */
  var LIT_REL = ["支持", "矛盾", "延伸"];
  var REL_LINE = /^-\s*(支持|矛盾|延伸)[：:]\s*(.*?)\s*〔(lit[0-9a-z]{16})〕\s*$/;
  function litLinks(d) {
    var out = [];
    (d.more || []).forEach(function (x) { if (x.head === "關聯") String(x.text || "").split("\n").forEach(function (l) { var m = REL_LINE.exec(l); if (m) out.push({ rel: m[1], title: m[2], id: m[3] }); }); });
    return out;
  }
  /** 換成這一組關係（直接改 d）；「關聯」底下別的字原樣留著。同一篇只留一種關係。 */
  function litLinkSet(d, links) {
    var seen = {}, lines = [], other = [], at = -1;
    links.forEach(function (x) { if (!isLit(x.id) || LIT_REL.indexOf(x.rel) < 0 || seen[x.id]) return; seen[x.id] = 1; lines.push("- " + x.rel + "：" + String(x.title || "").replace(/[\n〔〕]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) + " 〔" + x.id + "〕"); });
    d.more = (d.more || []).filter(function (x, i) { if (x.head !== "關聯") return true; if (at < 0) at = i; String(x.text || "").split("\n").forEach(function (l) { if (l.trim() && !REL_LINE.test(l)) other.push(l); }); return false; });
    var text = lines.concat(other).join("\n");
    if (text) d.more.splice(at < 0 ? d.more.length : Math.min(at, d.more.length), 0, { head: "關聯", text: text });
    return d;
  }
  /** 哪幾篇把這一篇標了關係：[{ it, rel }]。 */
  function litBack(items, id) {
    var out = [];
    items.forEach(function (it) {
      if (!it || it.x || it.t !== "page" || !isLit(it.id) || it.id === id || String(it.text || "").indexOf(id) < 0) return;
      litLinks(litRead(it)).forEach(function (l) { if (l.id === id) out.push({ it: it, rel: l.rel }); });
    });
    return out;
  }
  /** 統整成表格：第一列是欄名，之後一篇一列。keys：要哪幾格。 */
  function litTable(list, names, keys) {
    var rows = [["標題", "作者", "年份", "讀到哪", "類別"].concat((keys || LIT_COLS).map(function (k) { return (names && names[k]) || k; }))];
    list.forEach(function (it) {
      var d = litRead(it);
      rows.push([d.title || "", d.authors || "", d.year || "", LIT_STATUS[d.status] || "還沒讀", d.cat || ""].concat((keys || LIT_COLS).map(function (k) { return String(d.fields[k] || "").trim(); })));
    });
    return rows;
  }
  function litMd(rows) {
    function cell(s) { return String(s).replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " / ").trim(); }
    return rows.map(function (r, i) { return "| " + r.map(cell).join(" | ") + " |" + (i ? "" : "\n|" + r.map(function () { return " --- |"; }).join("")); }).join("\n");
  }
  /** Excel 打得開的 CSV（前面有 BOM，中文才不會變亂碼）。=、+、@、-（後面不是空白）開頭的前面加 '：不會被當成公式；「- 」開頭的是一般的項目，不動。 */
  function litCsv(rows) {
    return "\ufeff" + rows.map(function (r) { return r.map(function (s) { s = String(s); if (/^(?:[=+@]|-(?!\s))/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? "\"" + s.replace(/"/g, "\"\"") + "\"" : s; }).join(","); }).join("\r\n") + "\r\n";
  }
  /**
   * 類別改名（to 是別的已經有的類別 = 併過去；to 空的 = 拿掉）：回傳 [{ before, after }]，只有真的有變的那幾篇。
   */
  function litRecat(items, from, to, ctx) {
    var out = [], f = String(from || "").toLowerCase();
    to = litCats(to)[0] || "";
    items.forEach(function (it) {
      if (!it || it.x || it.t !== "page" || !isLit(it.id)) return;
      var d = litRead(it), cs = litCats(d.cat);
      if (!cs.some(function (c) { return c.toLowerCase() === f; })) return;
      d.cat = litCats(cs.map(function (c) { return c.toLowerCase() === f ? to : c; }).join("、")).join("、");
      var next = edit(it, { text: litWrite(d) }, ctx);
      if (next && next.text !== it.text) out.push({ before: it, after: next });
    });
    return out;
  }
  /** 一行筆記 → { text, p, auto, supp }：後面的「〔p.3〕」「〔p.3・自動〕」「〔補充 p.3〕」（補充資料那個檔的第 3 頁）拆出來（沒有就 p = 0）。閱讀畫面用它標出處。 */
  function litLine(l) {
    var m = /\s*〔(補充 )?p\.(\d+)(・自動)?〕\s*$/.exec(String(l || ""));
    return { text: (m ? l.slice(0, m.index) : String(l || "")).replace(/^\s*-\s+/, "").trim(), p: m ? Number(m[2]) : 0, auto: !!(m && m[3]), supp: !!(m && m[1]) };
  }
  /** 一句話裡「數字加單位」的地方（重點整理用粗體標出來，方便掃過去）：→ [{ t, q }]，接起來和原本一字不差。只標，不換算、不改字。 */
  var QTY = /[-−±~≈<>≤≥]?\d+(?:[.,]\d+)*(?:\s?[-–~～±]\s?\d+(?:\.\d+)?)?(?:\s?[×x]\s?10\s?\^?[-−]?\d+)?\s?(?:cm(?:\^?[-−]\d|[⁻¹²³]+)|[nμµ]?m²|[mnpfkcMGTuμµ]?(?:eV|Hz|Pa|Ω|V|A|K|T|W|F|m|s)|Å|°C|°|%|％|mTorr|Torr|mbar|sccm|min|h)(?![A-Za-z0-9])/g;
  function quantities(text) {
    var s = String(text || ""), out = [], last = 0, m, before, single;
    QTY.lastIndex = 0;
    while ((m = QTY.exec(s))) {
      before = s.slice(0, m.index); single = /\d\s?[AKTVWFms]$/.test(m[0]);
      if (/[A-Za-z0-9_#.\/]$/.test(before) || /(?:fig|figs|figure|table|ref|eq|圖|表|第)\.?\s*$/i.test(before) || (single && /^(?:19|20)\d\d\s/.test(m[0]))) continue;      // 編號、圖號、年份後面接名字縮寫的不算
      if (m.index > last) out.push({ t: s.slice(last, m.index), q: false });
      out.push({ t: m[0], q: true }); last = m.index + m[0].length;
    }
    if (last < s.length || !out.length) out.push({ t: s.slice(last), q: false });
    return out;
  }
  /**
   * 在 PDF 的段落裡找這一句的原文：→ { p, before, hit, after }（那一段，hit 是這一句）；找不到 → null。
   * 先找一模一樣的，再找開頭 60 個字一樣的（筆記可能被截短、或後面改過）。page：先找那一頁。
   */
  function litSource(paras, text, page) {
    function norm(t) { return String(t || "").replace(/\s+/g, " ").trim(); }
    var want = norm(text).replace(/…$/, ""), list = (paras || []).filter(function (x) { return !page || x.p === page; }).concat((paras || []).filter(function (x) { return page && x.p !== page; })), i, at, t;
    if (want.length < 12) return null;
    for (var pass = 0; pass < 2; pass++) {
      var key = pass ? want.slice(0, 60) : want;
      for (i = 0; i < list.length; i++) {
        t = norm(list[i].text); at = t.indexOf(key);
        if (at < 0) continue;
        var end = at + key.length;
        if (pass || /…$/.test(norm(text))) { var stop = t.slice(end).search(/[.!?](?:\s|$)/); end = stop < 0 ? t.length : end + stop + 1; }
        return { p: list[i].p, src: list[i].src || "", before: t.slice(Math.max(0, at - 700), at), hit: t.slice(at, end), after: t.slice(end, end + 700) };
      }
    }
    return null;
  }
  function litPlain(s) {
    return String(s || "").replace(/\\(['"`^~=.]|[uvHcdbtk])\s*\{?([A-Za-z])\}?/g, "$2").replace(/\\&/g, "&").replace(/\\[a-zA-Z]+\s*/g, "").replace(/[{}]/g, "").replace(/~/g, " ").replace(/--+/g, "\u2013").replace(/\s+/g, " ").trim();
  }
  function litNames(list) {
    return list.map(function (a) { var p = a.split(","); return (p.length > 1 ? p.slice(1).join(" ").trim() + " " + p[0].trim() : a).replace(/\s+/g, " ").trim(); }).filter(Boolean).join(", ");
  }
  /** 貼上的 BibTeX、RIS 或引用文字 → [{ title, authors, journal, year, doi, arxiv, guess }]（guess：用字面猜的，請人看一下）。 */
  function citeParse(text) {
    text = String(text || "").replace(/\r\n?/g, "\n");
    var out = [], m, re;
    if (/@[A-Za-z]+\s*\{/.test(text)) {
      re = /@([A-Za-z]+)\s*\{/g;
      while ((m = re.exec(text))) {
        if (/^(comment|string|preamble)$/i.test(m[1])) continue;
        var i = re.lastIndex, depth = 1, j = i;
        while (j < text.length && depth) { if (text[j] === "{") depth++; else if (text[j] === "}") depth--; j++; }
        var body = text.slice(i, j - 1), f = {}, fr = /([A-Za-z_]+)\s*=\s*/g, fm;
        while ((fm = fr.exec(body))) {
          var p = fr.lastIndex, v = "", d = 0;
          if (body[p] === "{") { for (d = 1, p++; p < body.length && d; p++) { if (body[p] === "{") d++; else if (body[p] === "}") d--; if (d) v += body[p]; } }
          else if (body[p] === "\"") { for (p++; p < body.length && body[p] !== "\""; p++) v += body[p]; p++; }
          else { while (p < body.length && body[p] !== "," && body[p] !== "\n") v += body[p++]; }
          f[fm[1].toLowerCase()] = v; fr.lastIndex = p;
        }
        var jn = litPlain(f.journal || f.journaltitle || f.booktitle || f.publisher || "");
        if (jn && f.volume) jn += " " + litPlain(f.volume) + (f.pages ? ", " + litPlain(f.pages) : "");
        var one = { title: litPlain(f.title), authors: litNames(litPlain(f.author || "").split(/\s+and\s+/)), journal: jn, year: (/\d{4}/.exec(f.year || f.date || "") || [""])[0],
          doi: litPlain(f.doi || "").replace(/^https?:\/\/(dx\.)?doi\.org\//, ""), arxiv: /arxiv/i.test(f.archiveprefix || f.eprinttype || f.journal || "") ? litPlain(f.eprint || "") : "" };
        if (one.title) out.push(one);
        re.lastIndex = j;
      }
      return out;
    }
    if (/^TY\s{1,2}-\s/m.test(text)) {
      var cur = null, vol = "", sp = "";
      text.split("\n").forEach(function (line) {
        var r = /^([A-Z][A-Z0-9])\s{1,2}-\s?(.*)$/.exec(line);
        if (!r) return;
        var t = r[1], val = r[2].trim();
        if (t === "TY") { cur = { title: "", authors: [], journal: "", year: "", doi: "", arxiv: "" }; vol = sp = ""; return; }
        if (!cur) return;
        if (t === "ER") { if (cur.journal && vol) cur.journal += " " + vol + (sp ? ", " + sp : ""); cur.authors = litNames(cur.authors); if (cur.title) out.push(cur); cur = null; return; }
        if ((t === "TI" || t === "T1") && !cur.title) cur.title = val;
        else if (t === "AU" || t === "A1") cur.authors.push(val);
        else if ((t === "JO" || t === "JF" || t === "T2" || t === "JA") && !cur.journal) cur.journal = val;
        else if (t === "PY" || t === "Y1" || t === "DA") cur.year = cur.year || (/\d{4}/.exec(val) || [""])[0];
        else if (t === "VL") vol = val; else if (t === "SP") sp = val;
        else if (t === "DO") cur.doi = val.replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
      });
      if (cur && cur.title) { cur.authors = litNames(cur.authors); out.push(cur); }
      return out;
    }
    text.split(/\n\s*\n|\n(?=\s*(?:\[\d+\]|\d+\.)\s)/).forEach(function (para) {
      var s = para.replace(/\s+/g, " ").replace(/^\s*(?:\[\d+\]|\d+\.)\s*/, "").trim();
      if (s.length < 8) return;
      var doi = /\b(10\.\d{4,9}\/[^\s"<>]+[^\s"<>.,;)])/.exec(s), ax = /arXiv:\s?(\d{4}\.\d{4,5})/i.exec(s), years = s.match(/\b(?:19|20)\d{2}\b/g), q = /[\u201C"]([^\u201D"]{12,})[\u201D"]/.exec(s);
      var rest = s.replace(doi ? doi[0] : "\u0000", "").replace(/https?:\/\/\S+/g, "").trim(), title = "", authors = "", journal = "";
      if (q) { title = q[1].replace(/[.,]$/, ""); authors = rest.slice(0, q.index).replace(/[,\s]+$/, ""); journal = rest.slice(q.index + q[0].length).replace(/^[,.\s]+/, ""); }
      else {
        var segs = [], hold = "";
        rest.split(/\.\s+(?=[A-Z\u201C"(])/).forEach(function (x) { hold = hold ? hold + ". " + x : x; if (!/(?:^|[\s,.])[A-Z]$/.test(x) && !/\bet al$/.test(x)) { segs.push(hold); hold = ""; } });
        if (hold) segs.push(hold);
        if (segs.length >= 3) { authors = segs[0]; title = segs[1]; journal = segs.slice(2).join(". "); }
        else title = rest;
      }
      out.push({ title: title.replace(/\.$/, "").slice(0, 300), authors: authors, journal: journal.replace(/\.$/, ""), year: years ? years[years.length - 1] : "", doi: doi ? doi[1] : "", arxiv: ax ? ax[1] : "", guess: true });
    });
    return out;
  }

  // ---------------------------------------------------------------- 經歷（v0.25.0）：一段時間做了什麼，之後整理成履歷
  // 一項 = 一頁固定開頭編號的記事（cv…），內容是一般的字：「期間：」「類別：」「單位：」幾行，下面是說明。不是新的資料格式。
  var CV_LINE = /^(期間|類別|單位)[：:]\s*(.*)$/;
  function isCv(id) { return /^cv[0-9a-z]{16}$/.test(id || ""); }
  /**
   * 期間的字 → { from: "YYYY-MM", to: "YYYY-MM" 或 ""（到現在）, ok }。認得：
   * 「115-1」「115上」「115 上學期」（學年度的學期：上 = 8 月到隔年 1 月，下 = 隔年 2 月到 7 月）、「115/8～12」「115/8～116/1」「2026/8-2026/12」「2026.08～至今」「115」「2026」。
   * 三位數以下的年當成民國。認不出來 → ok: false（照打的字顯示，排在最後）。
   */
  function cvSpan(text) {
    var s = String(text || "").replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 65248); }).replace(/\s+/g, ""), m;
    function yr(y) { y = Number(y); return y < 200 ? y + 1911 : y; }
    function ym(y, mo) { mo = Math.min(12, Math.max(1, Number(mo) || 1)); return yr(y) + "-" + (mo < 10 ? "0" : "") + mo; }
    if ((m = /^(\d{2,4})(?:學年度?)?(?:-([12])|第?([一二上下12])學?期?)$/.exec(s))) {
      var second = m[2] === "2" || /[二下2]/.test(m[3] || ""), y = yr(m[1]);
      return second ? { from: (y + 1) + "-02", to: (y + 1) + "-07", ok: true } : { from: y + "-08", to: (y + 1) + "-01", ok: true };
    }
    if ((m = /^(\d{2,4})[\/.年-](\d{1,2})月?(?:[~～〜\-–—至到]+(?:(\d{2,4})[\/.年-])?(\d{1,2})?月?(至今|現在|迄今)?)?$/.exec(s))) {
      if (m[5] || (/[~～〜\-–—至到]$/.test(s))) return { from: ym(m[1], m[2]), to: "", ok: true };
      return { from: ym(m[1], m[2]), to: m[4] ? ym(m[3] || m[1], m[4]) : ym(m[1], m[2]), ok: true };
    }
    if ((m = /^(\d{2,4})年?(?:[~～〜\-–—至到]+(\d{2,4})?年?(至今|現在|迄今)?)?$/.exec(s))) {
      if (m[3] || (/[~～〜\-–—至到]$/.test(s))) return { from: yr(m[1]) + "-01", to: "", ok: true };
      return { from: yr(m[1]) + "-01", to: yr(m[2] || m[1]) + "-12", ok: true };
    }
    return { from: "", to: "", ok: false };
  }
  /** 一行字 → { span, title }：「115-1 課程助教」前面那一段像期間就拆開。 */
  function cvParse(line) {
    var s = String(line || "").trim(), m = /^(\S+(?:\s*[~～〜–—至到]\s*\S+)?)\s+(.+)$/.exec(s);
    if (m && cvSpan(m[1]).ok) return { span: m[1].replace(/\s+/g, ""), title: m[2].trim() };
    return { span: "", title: s };
  }
  function cvRead(it) {
    var out = { title: (it && it.title) || "", span: "", cat: "", org: "", text: "" }, lines = String((it && it.text) || "").split("\n"), i = 0, m;
    for (; i < lines.length; i++) { m = CV_LINE.exec(lines[i]); if (!m) break; out[m[1] === "期間" ? "span" : m[1] === "類別" ? "cat" : "org"] = m[2].trim(); }
    out.text = lines.slice(i).join("\n").replace(/^\n+|\s+$/g, "");
    return out;
  }
  function cvWrite(f) {
    var out = [];
    [["期間", f.span], ["類別", f.cat], ["單位", f.org]].forEach(function (r) { var v = String(r[1] || "").replace(/\s+/g, " ").trim(); if (v) out.push(r[0] + "：" + v); });
    var t = String(f.text || "").replace(/^\n+|\s+$/g, "");
    if (t) out.push("", t);
    return out.join("\n");
  }
  function makeCv(f, ctx) {
    return clean(stamp({ id: "cv" + derivedId("cv:" + newId()), t: "page", c: ctx.now, title: str(f.title || "", MAX.title), text: cvWrite(f) }, null, ctx));
  }
  function cvs(items) { return items.filter(function (it) { return it && !it.x && it.t === "page" && isCv(it.id); }); }
  /**
   * 排成履歷：by "cat" → 一類一段（照 cats 的順序，沒列到的類別接在後面，沒分類的最後），段裡新的在前；"time" → 不分段，新的在前。
   * 還在做的（沒有結束）排最前面；期間認不出來的排最後。→ [{ name, items: [{ it, d, span }] }]
   */
  function cvArrange(list, by, cats) {
    var rows = list.map(function (it) { var d = cvRead(it); return { it: it, d: d, span: cvSpan(d.span) }; });
    function key(r) { return !r.span.ok ? "0" : (r.span.to || "9999-99") + r.span.from; }
    rows.sort(function (a, b) { var x = key(a), y = key(b); return x < y ? 1 : x > y ? -1 : b.it.u - a.it.u; });
    if (by !== "cat") return rows.length ? [{ name: "", items: rows }] : [];
    var groups = [], map = {};
    (cats || []).forEach(function (c) { groups.push(map[c] = { name: c, items: [] }); });
    var none = { name: "其他", items: [] };
    rows.forEach(function (r) { var c = r.d.cat; if (!c) { none.items.push(r); return; } if (!map[c]) groups.push(map[c] = { name: c, items: [] }); map[c].items.push(r); });
    if (none.items.length) { if (map["其他"]) map["其他"].items = map["其他"].items.concat(none.items); else groups.push(none); }
    return groups.filter(function (g) { return g.items.length; });
  }
  /** 履歷的字（Markdown）：一類一段，每一項「期間　做了什麼｜單位」，說明縮在下面。 */
  function cvText(list, cats, heading) {
    var out = heading ? ["# " + heading] : [];
    cvArrange(list, "cat", cats).forEach(function (g) {
      out.push("", "## " + g.name);
      g.items.forEach(function (r) {
        out.push("- **" + (r.d.span || "（沒寫期間）") + "**　" + (r.d.title || "") + (r.d.org ? "｜" + r.d.org : ""));
        String(r.d.text || "").split("\n").forEach(function (l) { l = l.replace(/^\s*[-・•]\s*/, "").trim(); if (l) out.push("  - " + l); });
      });
    });
    return out.join("\n").replace(/^\n+/, "");
  }

  function closeId(tag) { return "done" + derivedId("done:" + String(tag).toLowerCase()); }
  function isClose(id) { return /^done[0-9a-z]{16}$/.test(id || ""); }
  /** 那一頁 → { date, text }；沒有結案 → null。 */
  function closeRead(it) {
    if (!it || it.x || !isClose(it.id)) return null;
    var lines = String(it.text || "").split("\n"), m = CLOSED.exec(lines[0]);
    return { date: m && isYmd(m[1]) ? m[1] : ymd(new Date(it.c)), text: (m ? lines.slice(1) : lines).join("\n").trim() };
  }
  /** 結案或改結論；沒有變 → null。 */
  function closeWrite(map, tag, text, ctx) {
    var id = closeId(tag), cur = map[id], was = closeRead(cur), say = String(text || "").trim();
    if (was && was.text === say) return null;
    var one = { id: id, t: "page", c: was ? cur.c : ctx.now, title: was ? cur.title : "#" + tag, text: "結案 " + (was ? was.date : ctx.today) + (say ? "\n" + say : "") };
    if (was) ["pin", "pics", "files", "caps"].forEach(function (k) { if (cur[k]) one[k] = cur[k]; });
    return clean(stamp(one, cur || null, ctx));
  }

  /** 結案時還沒做的待辦：{ mine（只寫這個編號的）, shared（也寫到別的編號的：結案時不動它） }。 */
  function closeTodos(items, tag) {
    var open = items.filter(function (it) { return it.t === "todo" && !it.done && hasTag(it, tag); });
    function only(it) { return (it.tags || []).every(function (t) { return t.toLowerCase() === String(tag).toLowerCase(); }); }
    return { mine: open.filter(only), shared: open.filter(function (it) { return !only(it); }) };
  }
  /** how：done 完成、del 刪掉。每週重複的也到此為止，不再排下一次。 */
  function endTodos(list, how, ctx) {
    return list.map(function (it) { return how === "del" ? remove(it, ctx) : edit(it, { done: true, doneOn: ctx.today, rep: "" }, ctx); });
  }

  /** 樣品總覽怎麼排：recent 最近動過、name 照編號（A2 在 A10 前面）、open 還沒做的多。 */
  function sortSamples(list, how) {
    function name(a, b) { return a.tag.localeCompare(b.tag, "en", { numeric: true, sensitivity: "base" }); }
    var out = list.slice();
    if (how === "name") out.sort(name);
    if (how === "open") out.sort(function (a, b) { return b.late - a.late || b.open - a.open || (a.last < b.last ? 1 : a.last > b.last ? -1 : name(a, b)); });
    return out;
  }

  function samples(items, today) {
    var by = {};
    allTags(items).forEach(function (t) { by[t.tag.toLowerCase()] = { tag: t.tag, last: "", open: 0, late: 0, notes: 0, pics: 0, pic: "", text: "", at: "", closed: null }; });
    var ends = {};
    items.forEach(function (it) { if (isClose(it.id)) ends[it.id] = it; });
    Object.keys(by).forEach(function (k) { by[k].closed = closeRead(ends[closeId(k)]); });
    items.forEach(function (it) {
      if (isClose(it.id)) return;
      var day = it.t === "note" ? it.date : it.t === "page" ? ymd(new Date(it.u)) : it.done ? it.doneOn : ymd(new Date(it.c)), seen = {};
      if (day > today) day = today;                            // 先寫好以後的：不算「之後動過」
      (it.tags || []).forEach(function (t) {
        var k = t.toLowerCase(), s = by[k], at;
        if (!s || seen[k]) return;
        seen[k] = 1;
        if (day > s.last) s.last = day;
        if (it.t === "todo" && !it.done) { s.open++; if (it.date && it.date < today) s.late++; }
        if (it.t === "note") {
          s.notes++;
          at = it.date + " " + it.time;
          if (at >= s.at && it.text) { s.at = at; s.text = it.text.split("\n")[0]; }
        }
        if (it.pics) { s.pics += it.pics.length; if (!s.pic || day >= s.last) s.pic = it.pics[it.pics.length - 1]; }
      });
    });
    var bare = Object.keys(by).filter(function (k) { return !by[k].last; });                 // 只在結案那一句裡提到、自己什麼都沒有的：用那一頁的日子（v0.45.1 以前 last 是空的，整頁樣品打不開）
    if (bare.length) items.forEach(function (it) {
      if (isClose(it.id)) (it.tags || []).forEach(function (t) { var k = t.toLowerCase(), day = ymd(new Date(it.u)); if (bare.indexOf(k) >= 0 && day > by[k].last) by[k].last = day; });
    });
    return Object.keys(by).map(function (k) { delete by[k].at; return by[k]; }).sort(function (a, b) { return a.last < b.last ? 1 : a.last > b.last ? -1 : a.tag < b.tag ? -1 : 1; });
  }

  /** 照 ids 排 list；ids 裡沒有的（後來才寫的）排在它前一筆的後面。 */
  function reorder(list, ids) {
    var by = {}, out = [], prev = {};
    list.forEach(function (n, i) { by[n.id] = n; prev[n.id] = i ? list[i - 1].id : ""; });
    ids.forEach(function (id) { if (by[id] && out.indexOf(by[id]) < 0) out.push(by[id]); });
    list.forEach(function (n) { if (out.indexOf(n) < 0) out.splice(prev[n.id] ? out.indexOf(by[prev[n.id]]) + 1 : 0, 0, n); });
    return out;
  }

  /** 那一天所在的那一週：星期一到星期日。 */
  function weekOf(date) {
    var from = addDays(date, -((parseYmd(date).getDay() + 6) % 7));
    return { from: from, to: addDays(from, 6) };
  }

  /** 那一週七天各做了多少（「今天」頁的七根小柱子）：[{ date, done, open, notes }]。逾期的算在今天。 */
  function weekDays(items, day, today) {
    var from = weekOf(day).from, out = [], at = {};
    for (var i = 0; i < 7; i++) { out.push({ date: addDays(from, i), done: 0, open: 0, notes: 0 }); at[out[i].date] = out[i]; }
    items.forEach(function (it) {
      if (it.t === "note") { if (at[it.date]) at[it.date].notes++; return; }
      if (it.t !== "todo") return;
      if (it.done) { if (at[it.doneOn]) at[it.doneOn].done++; return; }
      var d = it.date && it.date < today ? today : it.date;
      if (at[d]) at[d].open++;
    });
    return out;
  }

  // 每週回顧自己寫的那兩段：存成記事本裡的一頁，id 用日期算（兩台裝置同一週是同一頁）
  var PLAN_A = "這週重點", PLAN_B = "下週計畫";
  function planId(from) { return "week" + from.replace(/-/g, ""); }
  /** 記事的 id 是不是某一週的回顧 → 那一週的星期一；不是 → ""。 */
  function planWeek(id) {
    var m = /^week(\d{4})(\d{2})(\d{2})$/.exec(id || ""), d = m ? m[1] + "-" + m[2] + "-" + m[3] : "";
    return isYmd(d) ? d : "";
  }
  function planRead(it) {
    var a = [], b = [], to = a;
    String(it && !it.x && it.text || "").split("\n").forEach(function (l) {
      if (l.trim() === PLAN_A && to === a && !a.join("").trim()) a = to = [];
      else if (l.trim() === PLAN_B && to === a) to = b;
      else to.push(l);
    });
    return { now: a.join("\n").trim(), next: b.join("\n").trim() };
  }
  /** 存那一週的兩段；都清空 → 拿掉那一頁。沒有變 → null。 */
  function planWrite(map, from, f, ctx) {
    var id = planId(from), cur = map[id], was = planRead(cur), now = String(f.now || "").trim(), next = String(f.next || "").trim();
    if (was.now === now && was.next === next) return null;
    if (!now && !next) return cur && !cur.x ? remove(cur, ctx) : null;
    var one = { id: id, t: "page", c: cur ? cur.c : ctx.now, title: "每週回顧 " + from, text: PLAN_A + "\n" + now + "\n\n" + PLAN_B + "\n" + next };
    if (cur && !cur.x) ["pin", "pics", "files", "caps", "title"].forEach(function (k) { if (cur[k]) one[k] = cur[k]; });
    return clean(stamp(one, cur || null, ctx));
  }

  // ------------------------------------------------------------ 兩台同時改過：留下的另一版和原來的比
  var SPARE = "（同時改的另一版）";
  function dropMark(s) { s = String(s || ""); return s.slice(-SPARE.length) === SPARE ? s.slice(0, -SPARE.length) : s; }
  /** 還沒處理的：[{ copy, now }]（原來那一項還在的才算）。 */
  function twins(map) {
    var out = [];
    for (var k in map) { var it = map[k], o = it.of && !it.x ? map[it.of] : null; if (o && !o.x && o.t === it.t) out.push({ copy: it, now: o }); }
    return out.sort(function (a, b) { return a.copy.c - b.copy.c || (a.copy.id < b.copy.id ? -1 : 1); });
  }
  /** 一行一行比：[{ k: "same"｜"a"｜"b", text }]。 */
  function diffLines(a, b) {
    var x = String(a).split("\n"), y = String(b).split("\n"), n = x.length, m = y.length, i, j, out = [], L = [];
    if (n * m > 400000) return x.map(function (t) { return { k: "a", text: t }; }).concat(y.map(function (t) { return { k: "b", text: t }; }));
    for (i = n; i >= 0; i--) { L[i] = []; for (j = m; j >= 0; j--) L[i][j] = i === n || j === m ? 0 : x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]); }
    for (i = j = 0; i < n || j < m;) {
      if (i < n && j < m && x[i] === y[j]) { out.push({ k: "same", text: x[i] }); i++; j++; }
      else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) out.push({ k: "a", text: x[i++] });
      else out.push({ k: "b", text: y[j++] });
    }
    return out;
  }
  /** 合在一起的草稿：一樣的留一次，不一樣的兩邊都留。待辦只有一行 → 用「／」接。 */
  function mergeText(t, a, b) {
    if (a === b) return a;
    return t === "todo" ? a + " ／ " + b : diffLines(a, b).map(function (d) { return d.text; }).join("\n");
  }
  /** 選好了 → 要存的兩項（原來的、副本）。how："now" 留現在的、"copy" 換成另一版、"both" 兩個都留、"merge" 用 text。 */
  function settle(copy, now, how, text, ctx) {
    var caps = {}, k;
    if (how === "now") return [remove(copy, ctx)];
    if (how === "both") return [edit(copy, copy.t === "page" ? { of: "", title: dropMark(copy.title) } : { of: "", text: dropMark(copy.text) }, ctx)].filter(Boolean);
    var patch = {}, next;
    if (how === "copy") {
      for (k in copy) if (["id", "t", "u", "by", "c", "b", "of", "x", "tags"].indexOf(k) < 0) patch[k] = copy[k];
      ["pics", "files", "caps", "at", "tpl"].forEach(function (f) { if (!(f in patch)) patch[f] = undefined; });
      patch[copy.t === "page" ? "title" : "text"] = dropMark(copy.t === "page" ? copy.title : copy.text);
    } else {
      patch.text = text;
      if ((now.pics || copy.pics)) patch.pics = cleanPics((now.pics || []).concat(copy.pics || []));
      if ((now.files || copy.files)) patch.files = cleanFiles((now.files || []).concat(copy.files || []), now.id);
      [copy.caps, now.caps].forEach(function (c) { for (k in c || {}) caps[k] = c[k]; });
      patch.caps = caps;
    }
    next = edit(now, patch, ctx);
    return next ? [next, remove(copy, ctx)] : [];
  }

  /** 每週回顧：done（這週做完的）、notes、tags（這週寫到的標籤和次數）、pics（幾張）、plan（自己寫的兩段：now、next）、late（到今天還沒做的）、next（下週排了的）。 */
  function week(items, date, today) {
    var w = weekOf(date), out = { from: w.from, to: w.to, done: [], notes: [], late: [], next: [], tags: [], pics: 0, plan: { now: "", next: "" }, before: "" }, count = {}, after = addDays(w.to, 7), id = planId(w.from), prevId = planId(addDays(w.from, -7)), names = {};
    allTags(items).forEach(function (t) { names[t.tag.toLowerCase()] = t.tag; });
    items.forEach(function (it) {
      if (it.t === "todo") {
        if (it.done) { if (it.doneOn >= w.from && it.doneOn <= w.to) out.done.push(it); }
        else if (it.date && it.date < today && it.date <= w.to) out.late.push(it);
        else if (it.date > w.to && it.date <= after) out.next.push(it);
      } else if (it.t === "note" && it.date >= w.from && it.date <= w.to) {
        out.notes.push(it);
        out.pics += (it.pics || []).length;
        (it.tags || []).forEach(function (t) { var k = t.toLowerCase(); count[k] = count[k] || { tag: names[k], n: 0 }; count[k].n++; });
      } else if (it.id === id) out.plan = planRead(it);
      else if (it.id === prevId) out.before = planRead(it).next;       // 上週寫的「下週計畫」
    });
    out.done.sort(function (a, b) { return a.doneOn < b.doneOn ? -1 : a.doneOn > b.doneOn ? 1 : byCreated(a, b); });
    out.late.sort(byDateThenCreated); out.next.sort(byDateThenCreated); out.notes.sort(noteOrder);
    out.tags = Object.keys(count).map(function (k) { return count[k]; }).sort(function (a, b) { return b.n - a.n || (a.tag < b.tag ? -1 : 1); });
    return out;
  }

  // ------------------------------------------------------------ 日誌範本
  // 內建的；使用者自己的是記事本裡標成「日誌範本」的頁面，標題一樣的蓋掉內建的
  // 內建的範本、種類的名字跟著用途換（words.js；setWords）
  var TEMPLATES = [];
  function setWords(w) {
    KINDS.forEach(function (k) { if (w.kinds[k.id]) k.name = w.kinds[k.id]; });
    TEMPLATES = w.tpl;
  }

  function templates(items) {
    var mine = items.filter(function (p) { return p.t === "page" && p.tpl && p.text.trim(); })
      .map(function (p) { return { id: p.id, title: p.title || p.text.trim().split("\n")[0], text: p.text }; })
      .sort(function (a, b) { return a.title < b.title ? -1 : a.title > b.title ? 1 : 0; });
    return TEMPLATES.filter(function (t) { return !mine.some(function (m) { return m.title === t.title; }); }).concat(mine);
  }

  /** 把範本接在已經打的字後面。回傳 { text, at }：at 是第一個要填的地方（# 或「：」後面）。 */
  function useTemplate(before, tpl) {
    var head = String(before || "").replace(/\s+$/, ""), text = head ? head + "\n" + tpl : tpl, from = text.length - tpl.length;
    var m = /(#|：)(?=\n|$)/.exec(tpl);
    return { text: text, at: m ? from + m.index + 1 : text.length };
  }

  /** 該不該提醒備份：上次匯出（沒有就從第一筆算）到今天超過 every 天，而且之後有改過東西。 */
  function backupDue(map, last, today, every) {
    if (!every) return 0;
    var n = 0, first = 0, latest = 0;
    for (var k in map) { var it = map[k]; if (it.x) continue; n++; if (!first || it.c < first) first = it.c; if (it.u > latest) latest = it.u; }
    if (n < 5) return 0;
    var from = isYmd(last) ? last : ymd(new Date(first)), days = diffDays(from, today);
    return days >= every && ymd(new Date(latest)) >= from ? days : 0;
  }

  // ------------------------------------------------------------ 其他
  /** 請 iPhone 內建的「捷徑」跑使用者自己做的那一個（v0.47.0）。只有下面兩種叫得到它，給的東西各自先檢查過：不管傳什麼進來，出去的只有秒數，或日期和幾點開始（tests/fixtures/exits.json）。 */
  function runShortcut(name, text) { return "shortcuts://run-shortcut?name=" + encodeURIComponent(name) + "&input=text&text=" + encodeURIComponent(text); }
  /** 開「時鐘」的計時器：只給幾秒（步驟的字、哪一頁都不給）。計時器最長 23:59:59。 */
  var RING_NAME = "Daybook";
  function ringUrl(secs) { return runShortcut(RING_NAME, String(Math.min(86399, Math.max(1, Math.round(+secs) || 1)))); }
  /** 放進「行事曆」（v0.48.0；使用者 2026-12-27 兩次確認過）：只給那一次的日期和幾點開始。行程叫什麼、到幾點、怎麼重複都不給；那邊的名稱固定是 CAL_NAME，由使用者打在自己的捷徑裡。沒有時間 → ""。 */
  var CAL_NAME = "Daybook 行程";
  function calUrl(day, at) { return typeof day === "string" && typeof at === "string" && isYmd(day) && isHm(at) ? runShortcut(CAL_NAME, day + " " + at + ":00") : ""; }

  /** 手機版是在哪裡打開的：app 主畫面上的、inapp App 裡面的瀏覽器（沒有「加入主畫面」）、ios／android 一般瀏覽器、other 電腦。 */
  function openedIn(ua, standalone, touches) {
    if (standalone) return "app";
    ua = String(ua || "");
    var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touches > 1), android = /Android/.test(ua);
    if (!ios && !android) return "other";
    if (/GSA\/|FBAN|FBAV|Instagram|Line\/|MicroMessenger|Barcelona|Twitter|Snapchat|Discord|Slack/i.test(ua)) return "inapp";
    if (ios && !/Safari\//.test(ua)) return "inapp";
    if (android && /; ?wv\)/.test(ua)) return "inapp";
    return ios ? "ios" : "android";
  }

  /** 找東西的框裡打的字是不是日期：「12/25」「2026-12-25」「明天」。看不懂回傳 ""。
   *  near：沒寫哪一年就是今年；剛過完年時，前後兩個月內的算去年（明年）的（一月打「12/31」是上個月那天，不是年底）。 */
  function readDate(text, today, near) {
    var s = String(text || "").trim(), m, y, d, o;
    var words = { "今天": 0, "明天": 1, "後天": 2, "昨天": -1, "前天": -2 };
    if (Object.prototype.hasOwnProperty.call(words, s)) return addDays(today, words[s]);
    m = /^(?:(\d{4})[\/\-.])?(\d{1,2})[\/\-.](\d{1,2})$/.exec(s);
    if (!m) return "";
    y = m[1] || today.slice(0, 4);
    d = y + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2);
    if (near && !m[1] && isYmd(d)) {
      o = (+y + (d > today ? -1 : 1)) + d.slice(4);
      if (isYmd(o) && Math.abs(diffDays(today, o)) <= 60 && Math.abs(diffDays(today, d)) > 180) d = o;
    }
    return isYmd(d) ? d : "";
  }

  /** 「10:00-12:00」「2 點到 4 點」後面那一半（v0.46.0）。 */
  var UNTIL = /^\s*(?:[-–—~～]|到|至)\s*(早上|上午|中午|下午|傍晚|晚上)?\s*(?:(\d{1,2})[:：](\d{2})(?!\d)|(\d{1,2}|十[一二]?|[一二兩三四五六七八九])\s?點(半|\s?(\d{1,2})\s?分(?!鐘))?)/;
  /** 開始是 from（分鐘）→ { at: "12:00", rest 後面的字 }；不像時間 → null。沒寫上下午、比開始早的，當成下午。 */
  function until(tail, from, sure) {
    var m = UNTIL.exec(tail), h, mi, rest;
    if (!m) return null;
    h = m[2] !== undefined ? +m[2] : CN[m[4]] || +m[4]; mi = m[3] !== undefined ? +m[3] : m[5] === "半" ? 30 : +(m[6] || 0);
    if (/下午|傍晚|晚上/.test(m[1] || "") && h < 12) h += 12;
    else if (m[1] === "中午" && h < 3) h += 12;
    else if (!m[1] && h < 12 && h * 60 + mi <= from && (h + 12) * 60 + mi > from) h += 12;
    rest = tail.slice(m[0].length);
    if (!isHm(pad(h) + ":" + pad(mi)) || /^\s*(?:的|多|左右|前|後|之間|到|[-–—~～])/.test(rest)) return null;
    if (m[4] !== undefined && !sure && !/^[\s，,、：:]/.test(rest)) return null;      // 「2-3 點建議」不是時間
    return { at: pad(h) + ":" + pad(mi), rest: rest.replace(/^\s+/, "") };
  }
  /** 待辦沒有「到幾點」：寫在字後面，不要不見。 */
  function endText(got) { return got.text + (got.end ? "（到 " + got.end + "）" : ""); }

  /** 最前面講的是哪一天（v0.46.0 起多認「3 天後」「兩週後」「下下週一」「下個月 5 號」「月底」「明年 1/5」「3/20（四）」「週五前」）。
   *  → { date, rest 後面的字, before「週五前」的那幾個字 }；沒講 → null；講了但不是真的日子 → { bad: true }。 */
  function readDay(s, today) {
    var m, n, y, date, say, rest;
    function over(k) { say = s.slice(0, k).trim(); rest = s.slice(k); }
    if ((m = /^(今天|明天|後天|大後天|今晚|明晚|今早|明早)/.exec(s))) {
      date = addDays(today, { "今": 0, "明": 1, "後": 2, "大": 3 }[m[1].charAt(0)]); over(m[0].length);
      if (/[晚早]$/.test(m[1])) return { date: date, rest: m[1].slice(1) + "上" + rest.replace(/^上/, "").replace(/^\s+/, "") };      // 「明晚看電影」→ 明天，「晚上看電影」
    } else if ((m = /^(\d{1,3}|[一二兩三四五六七八九十]{1,3})\s?(天|日|個?(?:週|周|星期|禮拜)|個月)(?:以|之)?後/.exec(s))) {
      n = /\d/.test(m[1]) ? +m[1] : cnNum(m[1]);
      if (!n) return null;
      return { date: /月/.test(m[2]) ? addMonths(today, n) : addDays(today, /^[天日]$/.test(m[2]) ? n : n * 7), rest: s.slice(m[0].length).replace(/^\s+/, "") };
    } else if ((m = /^(這|下下|下)?(?:個)?(?:週|周|星期|禮拜)([一二三四五六日天])/.exec(s))) {
      if (/^\s?(?:到|至|[-–—~～、])\s?(?:週|周|星期|禮拜)?[一二三四五六日天]/.test(s.slice(m[0].length))) return null;      // 「週一到週五」是好幾天：說不準，不猜
      date = addDays(weekOf(today).from, "一二三四五六日".indexOf(m[2] === "天" ? "日" : m[2]) + (m[1] === "下" ? 7 : m[1] === "下下" ? 14 : 0)); over(m[0].length);
      if (!m[1] && date < today) date = addDays(date, 7);
    } else if ((m = /^(?:(\d{4})\s?[\/\-.年]\s?|(今年|明年)\s?)(\d{1,2})\s?[\/\-.月]\s?(\d{1,2})(?!\d)\s?[日號]?/.exec(s))) {
      date = readDate((m[1] || +today.slice(0, 4) + (m[2] === "明年" ? 1 : 0)) + "/" + m[3] + "/" + m[4], today); over(m[0].length);
      if (!date) return { bad: true };
    } else if ((m = /^(\d{1,2})\/(\d{1,2})(?=\s|[（(]|(?:以|之)?前)|^(\d{1,2})\s?月\s?(\d{1,2})\s?[日號]/.exec(s))) {
      date = readDate((m[1] || m[3]) + "/" + (m[2] || m[4]), today); over(m[0].length);
      if (!date) return { bad: true };
      if (date < today) { y = readDate((+today.slice(0, 4) + 1) + date.slice(4), today); if (diffDays(date, today) > 60 && y) date = y; }
    } else if ((m = /^(這個|本|下個|下)?月(?:底|\s?(\d{1,2})\s?[日號])/.exec(s)) && (m[1] || !m[2])) {      // 沒說哪個月的「5 號」不猜：可能是 5 號電池、3 號樣品
      n = shiftMonth(today.slice(0, 7), /^下/.test(m[1] || "") ? 1 : 0); date = monthDay(n, m[2] ? +m[2] : 31); over(m[0].length);
      if (m[2] && (+m[2] < 1 || +m[2] > 31 || +date.slice(8) !== +m[2])) return { bad: true };
      if (date < today) return null;
    } else return null;
    rest = rest.replace(/^\s?[（(]\s?(?:週|周|星期|禮拜)?\s?[一二三四五六日天]\s?[)）]/, "");      // 「3/20（四）」：從別的地方貼來的常這樣寫
    if (/^\s?[、,，和跟及與到至~～\-–—]\s?(?:今天|明天|後天|大後天|(?:這|下)?(?:週|周|星期|禮拜)[一二三四五六日天]|\d{1,2}[\/月]\d{1,2})/.test(rest)) return null;      // 「明天、後天 出差」「3/20 - 3/22」是好幾天：不猜
    if ((m = /^\s?((?:以|之)?前)(?![面後往天一幾半進輩提途])/.exec(rest))) return { date: date, rest: rest.slice(m[0].length).replace(/^\s+/, ""), before: say + "前" };
    return { date: date, rest: rest.replace(/^\s+/, "") };
  }
  /** 「30 分鐘後」「一個半小時後」→ 幾秒（整段都是時間才算），不是 → 0。 */
  function spanOf(t) {
    var at = 0, sum = 0, m, one;
    for (SPAN.lastIndex = 0; (m = SPAN.exec(t + "後")) && m.index === at; ) { one = stepTimes(m[0] + "後")[0]; if (!one) return 0; sum += one; at = m.index + m[0].length; while (t.charAt(at) === " ") at++; SPAN.lastIndex = at; }
    return at >= t.length ? sum : 0;
  }

  var CN = { "一": 1, "二": 2, "兩": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10, "十一": 11, "十二": 12 };
  var PLAINDAY = /^每?(?:個)?(?:平日|工作日|上班日)\s*(?=(?:早上|上午|中午|下午|傍晚|晚上)?\s?(?:\d{1,2}[:：]\d{2}|(?:\d{1,2}|[一二兩三四五六七八九十]{1,2})\s?點))/;
  /** 待辦裡直接打時間：「明天下午3點半 剪頭髮」「下週五 交報告」「12/25 聚餐」「每天 吃藥」。
   *  只看最前面，而且後面還有字才算；「明天的…」「今天天氣」這種是內容，不動。看不懂回傳 null。
   *  now：現在幾點（「30 分鐘後 關火」才算得出來；沒給就不認）。
   *  回傳 { text, date, at, rep }；date 是 "" 表示沒寫日期；「10:00-12:00 上課」多一個 end。 */
  function readTodo(text, today, now) {
    var s = String(text || "").trim(), date = "", at = "", rep = "", fix = null, wd = "", end = "", before = "", soon = false, raw, ev, m, n, h, mi, u, day;
    if (/^每(?:個)?(?:週|周|星期|禮拜)(?:末|天氣|[一二兩三四五六]+[次個天])|^每個?月(?:的)?第/.test(s)) return null;      // 「每週三天」「每週一二次」是幾次、「每週末」是哪天說不準、「每個月第一個週一」不會排：不猜
    m = /^(每(?:個)?|(?:每(?:兩|二|2)(?:個)?|每?隔(?:一)?(?:個)?)\s*)(?:週|周|星期|禮拜)((?:(?:週|周|星期|禮拜)?[一二三四五六日天](?:[到至~～\-–](?:週|周|星期|禮拜)?[一二三四五六日天])?[、,，和\/]?)*)\s*/.exec(s);
    if (m && (m[2] || /[兩二2隔]/.test(m[1]))) {                // 「每週一 開會」「每週一三五」「每週一到週五」「每週一、週三」「每兩週三」「隔週 補液氮」：從最近的那一天開始
      if (/^的/.test(s.slice(m[0].length))) return null;
      rep = "week"; ev = /[兩二2隔]/.test(m[1]) ? 2 : undefined;
      m[2].replace(/週|周|星期|禮拜/g, "").replace(/天/g, "日").replace(/([一二三四五六日])(?:[到至~～\-–]([一二三四五六日]))?/g, function (all, a, b) {
        var i = "一二三四五六日".indexOf(a), j = b ? "一二三四五六日".indexOf(b) : i;
        for (; i <= j; i++) wd += i + 1;
        return "";
      });
      date = today;
      while (wd && wd.indexOf(String(dow(date))) < 0) date = addDays(date, 1);
      wd = cleanWd(wd, date);
      s = s.slice(m[0].length);
    } else if ((m = PLAINDAY.exec(s))) {                         // 「平日 9:00 上班」：後面有寫時間才算
      rep = "week"; date = today;
      while (dow(date) > 5) date = addDays(date, 1);
      wd = cleanWd("12345", date);
      s = s.slice(m[0].length);
    } else if ((m = /^每個?月(?:的)?(\d{1,2})[號日]\s*|^每個?月底\s*/.exec(s))) {      // 「每月5號 繳房租」：過了就從下個月開始
      n = m[1] === undefined ? 31 : +m[1];
      if (n < 1 || n > 31) return null;
      rep = "month"; h = today.slice(0, 7); date = monthDay(h, n);
      if (date < today) { h = shiftMonth(h, 1); date = monthDay(h, n); }
      fix = { day: n, mon: h, grp: guessGrp(s) };
      s = s.slice(m[0].length);
    } else if ((m = /^每(天|日|週|周|個?月)\s*/.exec(s)) && !/^[的一二三四五六日天都次]/.test(s.slice(m[0].length))) { rep = /天|日/.test(m[1]) ? "day" : /月/.test(m[1]) ? "month" : "week"; date = today; s = s.slice(m[0].length); }
    if (!rep && now && (m = /^(\S[^後]{1,13}?)(?:以|之)?後\s*/.exec(s)) && (n = spanOf(m[1].trim())) >= 60) {      // 「30 分鐘後 關火」
      n = +now.slice(0, 2) * 60 + +now.slice(3) + Math.ceil(n / 60);
      date = addDays(today, Math.floor(n / 1440)); n %= 1440;
      at = pad(Math.floor(n / 60)) + ":" + pad(n % 60); soon = true;
      s = s.slice(m[0].length);
    } else if (!rep && (day = readDay(s, today))) {
      if (day.bad) return null;
      date = day.date; before = day.before || ""; s = day.rest;
    }
    raw = s;
    s = s.replace(/^((?:早上|上午|中午|下午|傍晚|晚上)?\s*)(\d{1,2})(\s?[-–—~～到至]\s?\d{1,2}\s?點)/, "$1$2點$3")      // 「下午 2-4 點 開會」
      .replace(/^(\d{1,2})(?:[:：](\d{2}))?\s?([ap])\.?m\.?(?![a-z])(?:(\s?[-–—~～到至]\s?)(\d{1,2})(?:[:：](\d{2}))?\s?([ap])\.?m\.?(?![a-z]))?/i, function (all, h1, m1, a1, mid, h2, m2, a2) {      // 「3pm」「9:30 am-11am」
        function t(hh, mm, ap) { return pad(+hh % 12 + (/p/i.test(ap) ? 12 : 0)) + ":" + (mm || "00"); }
        return t(h1, m1, a1) + (mid ? mid + t(h2, m2, a2) : "");
      });
    m = at ? null : /^(早上|上午|中午|下午|傍晚|晚上)?\s*(?:(\d{1,2})[:：](\d{2})(?!\d)|(\d{1,2}|十[一二]?|[一二兩三四五六七八九])(\s?)點(半|\s?(\d{1,2})\s?分(?!鐘))?)/.exec(s);
    if (m) {
      var tail = s.slice(m[0].length), rest = tail.replace(/^\s+/, ""), sure = !!(m[1] || date);          // 前面有「下午」「明天」就一定是時間
      h = m[2] !== undefined ? +m[2] : CN[m[4]] || +m[4];
      mi = m[3] !== undefined ? +m[3] : m[6] === "半" ? 30 : +(m[7] || 0);
      if (m[1] === "晚上" && h === 12) h = 99;                 // 半夜 12 點算哪一天說不準：不猜
      else if (/下午|傍晚|晚上/.test(m[1] || "") && h < 12) h += 12;
      else if (m[1] === "中午" && h < 3) h += 12;
      else if (!m[1] && m[4] !== undefined && h >= 1 && h <= 6) h += 12;      // 「3 點」多半是下午；加進去時會說排在幾點
      n = ("0" + h).slice(-2) + ":" + ("0" + mi).slice(-2);
      u = isHm(n) ? until(tail, h * 60 + mi, sure || (s === raw && m[4] !== undefined)) : null;      // 「5點到6點開會」兩邊都寫了「點」：一定是時間
      // 「4 點量測」「四點探針」不是時間；「3 點水」這種中間有空格、後面又黏著字的，沒有「下午」就不猜
      if (!u && m[4] !== undefined && !sure && ((m[5] && /^\S/.test(tail)) || /^(量測|測量|探針|接觸|接法|彎曲|式|法)/.test(rest))) n = "";
      if (/^[、,，和跟及與\/]\s?(?:早上|上午|中午|下午|傍晚|晚上)?\s?\d{1,2}[:：]\d{2}/.test(rest)) n = "";      // 「8:00、20:00 吃藥」是兩次：只有一個時間的格子，不拆，字留著
      if (isHm(n) && (u || !/^(的|多|左右|前|後|到|[-–—~～])/.test(rest))) {
        at = n; date = date || today; s = u ? u.rest : rest;
        if (u && u.at > n) end = u.at; else if (u && s) s += "（到 " + u.at + "）";      // 過了半夜才結束的：寫在字後面
      }
    }
    if (!at) s = raw;                                          // 沒認出時間：打的字一個都不動
    s = s.replace(/^[\s，,：:、]+/, "");
    if ((!date && !at && !rep) || !s || /^的/.test(s)) return null;
    if (/^今(天\S|晚|早)/.test(String(text).trim()) && !at) return null;             // 「今天天氣…」：本來就會排在今天，不用拿掉字
    if (before) s += "（" + before + "）";
    var o = { text: s, date: date, at: at, rep: rep };
    if (end) o.end = end;
    if (soon) o.soon = true;                                   // 從現在算的：在哪一天的格子裡打都一樣
    if (wd) o.wd = wd;
    if (ev) o.ev = ev;
    if (fix) {
      if ((m = /\s*([\d,]{1,11})\s*元$/.exec(s)) && s.length > m[0].length) { fix.amt = readAmt(m[1]); o.text = s.slice(0, -m[0].length); }
      o.fix = fix;
    }
    return o;
  }

  /**
   * 一次倒出來的好幾件（v0.41.0「一次記好幾件」）：一行一件 → [{ line 原本那一行, text, date, at, rep, fix, note }]。
   * 先看最前面（readTodo），看不出來再看最後面（「看牙醫 週二 16:00」，要用空格隔開）；「每週一三五 7:00 健身」是一項（v0.43.0 起，以前拆成三項）。
   * 比 readTodo 敢猜，因為記下來之前每一行都會先給人看；一行一定至少有一項，字不會不見。note：很長的一行，比較像日誌。
   */
  function readDump(text, today, now) {
    var out = [];
    function when(s) { var got = readTodo(s, today, now); return got ? [got] : null; }
    String(text || "").split(/\r?\n/).forEach(function (line) {
      var s = line.replace(/^[\s\u3000]*(?:[-*•・‧▪☐□○◦]+|\[[ xX]?\]|\d{1,2}[.)、](?!\d))[\s\u3000]*/, "").trim(), got, w, k, head;
      if (!s || out.length >= 60) return;
      got = when(s);
      if (!got) {
        w = s.split(/[\s\u3000]+/);
        for (k = 1; k < w.length && !got; k++) {               // 時間寫在後面：從最長的尾巴試起
          got = when(w.slice(k).join(" ") + " ※");
          if (got && got.every(function (g) { return g.text === "※" || g.text.slice(0, 2) === "※（"; })) { head = w.slice(0, k).join(" "); got.forEach(function (g) { g.text = head + g.text.slice(1); }); }      // 「交報告 週五前」→「交報告（週五前）」
          else got = null;
        }
      }
      (got || [{ text: s, date: "", at: "", rep: "" }]).forEach(function (g) {
        out.push({ line: s, text: g.text, date: g.date, at: g.at, end: g.end, rep: g.rep, wd: g.wd, ev: g.ev, fix: g.fix, note: !got && s.length > 120 });
      });
    });
    return out;
  }

  /** 行程打的字：「明天 10:00 看牙醫」。沒寫哪一天的（「14:00 組會」）用選好的那一天，不是今天。pick = { date, at }。 */
  function readEvent(text, today, pick, now) {
    var x = heard(text, today, now), got = x.got;
    if (!got) return { text: text, date: x.date || pick.date, at: pick.at, end: pick.end };
    return { text: got.text, date: x.loose ? pick.date : x.date || pick.date, at: got.at || pick.at, end: got.at ? got.end : pick.end };
  }
  /** 字裡講了哪一天、幾點：→ { got（readTodo 的結果或 null）, date, at }，沒講的是空的。只寫時間的（「15:00 組會」）不算講了哪一天。
   *  loose：「每天」「每週 上課」這種沒說從哪天開始的——待辦從今天，行程從選好的那一天。 */
  function heard(text, today, now) {
    var got = readTodo(text, today, now), said = /^\s*今[天晚日早]/.test(text) || (!!got && !!got.soon), next;
    if (!got) return { got: null, date: said ? today : "", at: "" };
    next = got.date === today && !said ? readTodo(text, addDays(today, 1), now) : null;      // 換一天看：跟著變的就是沒寫
    next = !!next && next.date === addDays(today, 1);
    return { got: got, date: next && !got.rep ? "" : got.date || "", at: got.at || "", end: got.end || "", loose: next && !!got.rep };
  }
  /** 在哪一天的格子裡打的待辦（day 可以是空的）：只寫時間的放在那一天，不是今天。看不懂 → null（照打的字）。 */
  function readTodoOn(text, today, day, now) {
    var x = heard(text, today, now), out = {}, k;
    if (!x.got) return null;
    for (k in x.got) out[k] = x.got[k];
    out.date = x.date || day || (x.at ? today : "");
    out.text = endText(out);
    delete out.end; delete out.soon;
    return out;
  }

  // ---------------------------------------------------------------- 一次填好幾天（v0.56.0）
  /** 從哪天到哪天、每天一次的行程，要填哪些欄位。不加新的欄位：就是「每天」或「每週一到五」加上「到哪天為止」，舊版看得懂、之後可以只改其中一天。
   *  work：只有平日（頭尾是六、日就往裡面縮；整段都是六、日就不縮）。只剩一天 → 不重複。 */
  function spanRep(from, to, work) {
    var a = from, b = isYmd(to) && to > from ? to : from;
    if (work) {
      while (a < b && dow(a) > 5) a = addDays(a, 1);
      while (b > a && dow(b) > 5) b = addDays(b, -1);
      if (dow(a) > 5) { a = from; b = isYmd(to) && to > from ? to : from; work = false; }
    }
    return a === b ? { date: a, rep: "", wd: "", till: "" } : { date: a, rep: work ? "week" : "day", wd: work ? "12345" : "", till: b };
  }
  var SPAN_DAY = "(?:大後天|今天|明天|後天|(?:這|下下|下)?(?:週|周|星期|禮拜)[一二三四五六日天]|\\d{1,2}\\s?[\\/月]\\s?\\d{1,2}(?!\\d)\\s?[日號]?)";
  /** 「3/20-3/22 出差」「下週一到五 9-12 實驗」「明天到後天 開會」：最前面寫了好幾天 → { date, to, rest }，不是 → null。只給行程用（畫面上馬上看得到選了哪幾天）；待辦照舊不猜（readTodo）。 */
  function readSpan(text, today) {
    var s = String(text || "").trim(), m = new RegExp("^(" + SPAN_DAY + ")\\s?(?:到|至|[-–—~～])\\s?(" + SPAN_DAY + "|[一二三四五六日天](?=\\s)|\\d{1,2}(?=\\s|[日號]))[日號]?(?![\\/\\-.:：點])\\s*(?=\\S)").exec(s), a, b, w;
    if (!m) return null;
    a = (readDay(m[1] + " x", today) || {}).date;
    if (!a) return null;
    if ((w = /^(?:週|周|星期|禮拜)?([一二三四五六日天])$/.exec(m[2]))) { b = addDays(weekOf(a).from, "一二三四五六日".indexOf(w[1] === "天" ? "日" : w[1])); if (b <= a) b = addDays(b, 7); }      // 「下週一到週五」：和頭一天同一個星期
    else if (/^\d{1,2}$/.test(m[2])) b = a.slice(0, 8) + pad(+m[2]);
    else b = (readDay(m[2] + " x", today) || {}).date;
    if (!isYmd(b) || b <= a || diffDays(a, b) > 62) return null;
    return { date: a, to: b, rest: s.slice(m[0].length) };
  }
  /** 「排一整週」的一行（v0.56.0）：把那一格的日子當成今天來認，時間寫在前面、後面都可以。光寫「9-12 上班」也算時間：這裡本來就在寫行程，而且右邊馬上看得到認成幾點（「3-5 人聚餐」這種後面是數量的、「7-11 領包裹」這家店不算）。
   *  → { text, date, at, end, rep, wd, ev }；空的 → null。 */
  function weekLine(line, day) {
    var s = String(line || "").replace(/\s+/g, " ").trim(), m = /^(\d{1,2})\s?[-–—~～到至]\s?(\d{1,2})(?=\s?[^\d\s\/.:：月日號點分])(?!\s?[人個位天樓次份元塊杯瓶年歲週])/.exec(s), got, run;
    if (!s) return null;
    if (m && +m[1] < +m[2] && +m[2] <= 24 && !/^7\s?-\s?11/.test(s)) s = pad(m[1]) + ":00-" + (+m[2] === 24 ? "23:59" : pad(m[2]) + ":00") + " " + s.slice(m[0].length).trim();
    run = readSpan(s, day);
    if (run) { got = weekLine(run.rest, run.date); if (got) { run = spanRep(run.date, run.to, false); got.date = run.date; got.rep = run.rep; got.wd = run.wd; got.till = run.till; got.ev = undefined; } return got; }
    got = readDump(s, day, "")[0];
    if (!got) return null;
    return { text: got.text, date: got.date || day, at: got.at || "", end: got.end || "", rep: got.rep || "", wd: got.wd || "", ev: got.ev === 2 ? 2 : undefined };
  }
  /** 「照上週」：from 那一週的前七天自己寫的行程 → { 這一週的哪天: ["14:00-15:00 組會"] }。會重複的不算（這一週本來就有）；這一週已經有一樣的也不算。 */
  function weekBefore(items, from) {
    var out = {}, have = {};
    items.forEach(function (it) { if (it.t === "event" && !it.rep) have[it.date + "|" + it.at + "|" + it.text] = 1; });
    items.filter(function (it) { return it.t === "event" && !it.rep && it.date >= addDays(from, -7) && it.date < from && !it.of; })
      .sort(function (a, b) { return (a.date + (a.at || "")) < (b.date + (b.at || "")) ? -1 : 1; })
      .forEach(function (it) {
        var d = addDays(it.date, 7);
        if (!have[d + "|" + it.at + "|" + it.text]) (out[d] = out[d] || []).push((it.at ? it.at + (it.end ? "-" + it.end : "") + " " : "") + it.text);
      });
    return out;
  }

  /** 以前的今天：一年前、半年前、一個月前、一週前，找到第一個有寫日誌的。回傳 { say, date, note } 或 null。 */
  function lookBack(items, today) {
    var by = {}, list = [], y;
    items.forEach(function (it) { if (it.t === "note" && it.date < today && !it.of) (by[it.date] = by[it.date] || []).push(it); });
    for (y = 1; y <= 10; y++) list.push([addMonths(today, -12 * y), (y === 1 ? "去年" : y === 2 ? "前年" : y + " 年前") + "的今天"]);
    list.push([addMonths(today, -6), "半年前的今天"], [addMonths(today, -1), "一個月前的今天"], [addDays(today, -7), "上週的今天"]);
    for (y = 0; y < list.length; y++) {
      var l = by[list[y][0]];
      if (l) return { say: list[y][1], date: list[y][0], note: l.slice().sort(function (a, b) { return (b.pics ? 1 : 0) - (a.pics ? 1 : 0) || b.text.length - a.text.length; })[0] };
    }
    return null;
  }

  /** 這個月有寫日誌的天數（只說寫了幾天；不算「連續幾天」，斷了一天才不會覺得前功盡棄）。 */
  function daysWritten(items, today) {
    var on = {};
    items.forEach(function (it) { if (it.t === "note" && it.date.slice(0, 7) === today.slice(0, 7) && it.date <= today) on[it.date] = 1; });
    return Object.keys(on).length;
  }

  return {
    nextFix: nextFix, monthDay: monthDay, shiftMonth: shiftMonth, monthly: monthly, settleAuto: settleAuto, guessGrp: guessGrp, fmtAmt: fmtAmt, readAmt: readAmt,
    links: links, linkInfo: linkInfo, URL_RE: URL_RE, blocks: blocks, setCheck: setCheck, addCheck: addCheck, fixCheck: fixCheck, clearChecks: clearChecks, tableText: tableText, putLines: putLines, toSteps: toSteps, fromTabs: fromTabs, pageKinds: pageKinds, plain: plain, rowText: rowText,
    setWords: setWords, readTodo: readTodo, endText: endText, addMin: addMin, heard: heard, readTodoOn: readTodoOn, lookBack: lookBack, daysWritten: daysWritten,
    tagForms: tagForms, unifyTag: unifyTag, planId: planId, planWeek: planWeek, planRead: planRead, planWrite: planWrite, twins: twins, diffLines: diffLines, mergeText: mergeText,
    LIT: LIT, LIT_STATUS: LIT_STATUS, LIT_FACETS: LIT_FACETS, LIT_BY: LIT_BY, litCats: litCats, litKnown: litKnown, litArrange: litArrange, litSuggest: litSuggest, litKind: litKind, litCard: litCard, litFill: litFill, litDigest: litDigest, litTable: litTable, litMd: litMd, litCsv: litCsv, litRecat: litRecat, LIT_COLS: LIT_COLS, isCv: isCv, cvSpan: cvSpan, cvParse: cvParse, cvRead: cvRead, cvWrite: cvWrite, makeCv: makeCv, cvs: cvs, cvArrange: cvArrange, cvText: cvText, litDropAuto: litDropAuto, litLine: litLine, quantities: quantities, stepTimes: stepTimes, clock: clock, litSource: litSource, litFigs: litFigs, litFigsWrite: litFigsWrite, litQuotes: litQuotes, litBib: litBib, LIT_REL: LIT_REL, litLinks: litLinks, litLinkSet: litLinkSet, litBack: litBack, isLit: isLit, litId: litId, litRead: litRead, litWrite: litWrite, makeLit: makeLit, lits: lits, citeParse: citeParse,
    closeId: closeId, isClose: isClose, closeRead: closeRead, closeWrite: closeWrite, closeTodos: closeTodos, endTodos: endTodos, sortSamples: sortSamples, samples: samples, weekDays: weekDays, reorder: reorder, settle: settle, dropMark: dropMark, tagLine: tagLine, weekOf: weekOf, week: week, verOf: verOf, noteOrder: noteOrder,
    spanRep: spanRep, readSpan: readSpan, weekLine: weekLine, weekBefore: weekBefore, openedIn: openedIn, ringUrl: ringUrl, RING_NAME: RING_NAME, calUrl: calUrl, CAL_NAME: CAL_NAME, readDate: readDate, templates: templates, useTemplate: useTemplate, backupDue: backupDue, picsUsed: picsUsed, filesUsed: filesUsed, fileList: fileList, withFiles: withFiles, cleanName: cleanName, orderRows: orderRows,
    FORMAT: FORMAT, KINDS: KINDS, REPS: REPS, WEEKDAYS: WEEKDAYS, MAX: MAX, maxFiles: maxFiles,
    litSlides: litSlides, litDeckRead: litDeckRead, litDeckWrite: litDeckWrite, litDeckSame: litDeckSame, figNo: figNo, VAULT_TITLE: VAULT_TITLE, isVault: isVault, isVaultKey: isVaultKey, vaultNewId: vaultNewId, makeVaultKey: makeVaultKey, makeVaultItem: makeVaultItem, vaultParts: vaultParts, litShots: litShots, deckLine: deckLine, DECK_HEAD: DECK_HEAD, litSuppTitle: litSuppTitle, litIsSupp: litIsSupp, litLooksSupp: litLooksSupp, litMain: litMain, litAddSupp: litAddSupp, litSuppFigs: litSuppFigs, litSuppMerge: litSuppMerge,
    ymd: ymd, hm: hm, parseYmd: parseYmd, isYmd: isYmd, isHm: isHm, addDays: addDays, diffDays: diffDays, diffMin: diffMin, leadOf: leadOf, eventDue: eventDue, addMonths: addMonths,
    weekday: weekday, fmtShort: fmtShort, fmtLong: fmtLong, fmtRel: fmtRel,
    newId: newId, derivedId: derivedId, tagsOf: tagsOf, tagTyping: tagTyping, tagNear: tagNear, tagSplit: tagSplit, kindName: kindName, repName: repName,
    clean: clean, newer: newer, merge: merge,
    makeEvent: makeEvent, eventOn: eventOn, eventDays: eventDays, eventNext: eventNext, countdowns: countdowns, changeEvent: changeEvent, dropEvent: dropEvent, eventsDue: eventsDue, weekEvents: weekEvents, readEvent: readEvent, readDump: readDump, moveTodo: moveTodo, skipTodo: skipTodo, comingDates: comingDates, repText: repText, weekPlan: weekPlan, topOf: topOf, dayEvents: dayEvents, upcoming: upcoming, dayTimes: dayTimes, clash: clash, glance: glance, minsSay: minsSay, cleanOuter: cleanOuter, makeTodo: makeTodo, makeNote: makeNote, makePage: makePage, edit: edit, remove: remove, nextDate: nextDate, toggleTodo: toggleTodo,
    live: live, dayTodos: dayTodos, todoBuckets: todoBuckets, dayNotes: dayNotes, matches: matches, hasTag: hasTag,
    journalDays: journalDays, photoWall: photoWall, pages: pages, search: search, marks: marks, foundIn: foundIn, allTags: allTags, stats: stats, monthMarks: monthMarks, monthGrid: monthGrid,
    exportData: exportData, parseImport: parseImport, toMarkdown: toMarkdown
  };
});
