/* Daybook 核心邏輯：資料格式、合併、待辦、日誌、搜尋、匯出匯入。
 *
 * 不碰畫面、不碰儲存、不連網：瀏覽器（window.DaybookCore）和 node（require，給 tests/core.test.js）都能用。
 * 電腦版的 daybook/store.py 有同一套「誰比較新」的規則（newer），兩邊要一致（tests/test_store.py 會比）。
 *
 * 一個項目（item）：
 *   共用   id（小寫英數 8～32 字）、t（todo 待辦／note 日誌／page 記事本）、u（最後改的時間，毫秒）、
 *          by（哪台裝置改的）、c（建立時間）、x（1 = 已刪除，只留這幾個欄位）
 *   todo   text、date（YYYY-MM-DD，"" = 沒排日期）、done、doneOn（哪一天做完）、rep（""／day／week／month）、
 *          src（從哪一項重複來的）、tags
 *   note   date、time（HH:MM）、kind（log／exp／idea／meet／lit）、text、tags
 *   page   title、text、pin、tags
 * 合併：同一個 id 留 u 比較大的；u 一樣比 by（字串大的贏）。刪除也是一筆（x = 1），所以刪掉的不會被舊資料救回來。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DaybookCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var FORMAT = 4;                                                       // 2：照片（pics）、日誌範本（tpl）；3：待辦的提醒時間（at）；4：記事的照片、從哪一版改來的（b）。舊的檔照讀
  var TYPES = ["todo", "note", "page"];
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
  var MAX = { todo: 500, text: 20000, title: 120, tags: 20, by: 40, pics: 12 };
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

  var TAG_RE = /#([^\s#，。、,.;；：:!?！？()（）\[\]{}<>"'「」『』\\\/]{1,30})/g;

  /** 「量 #A012 的 #降溫」→ ["A012", "降溫"]；同一個標籤（不分大小寫）只留第一次的寫法。 */
  function tagsOf(text) {
    var out = [], seen = {}, m;
    TAG_RE.lastIndex = 0;
    while ((m = TAG_RE.exec(String(text || ""))) && out.length < MAX.tags) {
      var key = m[1].toLowerCase();
      if (!seen[key]) { seen[key] = 1; out.push(m[1]); }
    }
    return out;
  }

  /** 把一段字切成「一般的字」和「標籤」：[{ text }, { text: "#A012", tag: "A012" }]（畫面把標籤做成可以點的）。 */
  function tagSplit(text) {
    var s = String(text || ""), out = [], last = 0, m;
    TAG_RE.lastIndex = 0;
    while ((m = TAG_RE.exec(s))) {
      if (m.index > last) out.push({ text: s.slice(last, m.index) });
      out.push({ text: m[0], tag: m[1] });
      last = m.index + m[0].length;
    }
    if (last < s.length) out.push({ text: s.slice(last) });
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

  // ---------------------------------------------------------------- 檢查、整理一個項目
  function okId(v) { return typeof v === "string" && /^[a-z0-9]{8,32}$/.test(v); }

  function okTime(v) { return typeof v === "number" && isFinite(v) && v > 0; }

  function cleanPics(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (p) { if (okId(p) && out.indexOf(p) < 0 && out.length < MAX.pics) out.push(p); });
    return out;
  }

  function verOf(it) { return it.u + "|" + it.by; }

  /** 來路不明的資料（匯入的檔、別台裝置的紀錄）→ 整理好的項目；看不懂的回 null。 */
  function clean(raw) {
    if (!raw || typeof raw !== "object" || !okId(raw.id) || TYPES.indexOf(raw.t) < 0 || !okTime(raw.u)) return null;
    var o = { id: raw.id, t: raw.t, u: Math.floor(raw.u), by: str(raw.by, MAX.by), c: okTime(raw.c) ? Math.floor(raw.c) : Math.floor(raw.u) };
    if (typeof raw.b === "string" && raw.b.length <= 60 && /^\d+\|/.test(raw.b)) o.b = raw.b;      // 從哪一版改來的（時間|誰）：看得出兩台是不是同時改
    if (raw.x) { o.x = 1; return o; }
    if (o.t === "todo") {
      o.text = str(raw.text, MAX.todo).trim();
      if (!o.text) return null;
      o.date = isYmd(raw.date) ? raw.date : "";
      o.done = !!raw.done;
      o.doneOn = o.done ? (isYmd(raw.doneOn) ? raw.doneOn : (o.date || ymd(new Date(o.u)))) : "";
      o.rep = o.date && (raw.rep === "day" || raw.rep === "week" || raw.rep === "month") ? raw.rep : "";
      if (okId(raw.src)) o.src = raw.src;
      if (o.date && isHm(raw.at)) o.at = raw.at;
      o.tags = tagsOf(o.text);
    } else if (o.t === "note") {
      o.text = str(raw.text, MAX.text).trim();
      var pics = cleanPics(raw.pics);
      if (!o.text && !pics.length) return null;
      if (pics.length) o.pics = pics;
      o.date = isYmd(raw.date) ? raw.date : ymd(new Date(o.c));
      o.time = isHm(raw.time) ? raw.time : hm(new Date(o.c));
      o.kind = kindName(raw.kind) === KINDS[0].name ? "log" : raw.kind;
      o.tags = tagsOf(o.text);
    } else {
      o.title = str(raw.title, MAX.title).trim();
      o.text = str(raw.text, MAX.text);
      var shots = cleanPics(raw.pics);
      if (!o.title && !o.text.trim() && !shots.length) return null;
      o.pin = !!raw.pin;
      if (shots.length) o.pics = shots;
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
      if (newer(it, map[it.id])) {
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
                         rep: f.rep || "", src: f.src, at: f.at }, null, ctx));
  }

  function makeNote(f, ctx) {
    var d = new Date(ctx.now);
    return clean(stamp({ id: newId(), t: "note", c: ctx.now, text: f.text, pics: f.pics, kind: f.kind || "log",
                         date: isYmd(f.date) ? f.date : ctx.today, time: isHm(f.time) ? f.time : hm(d) }, null, ctx));
  }

  function makePage(f, ctx) {
    return clean(stamp({ id: newId(), t: "page", c: ctx.now, title: f.title || "", text: f.text || "", pin: !!f.pin, tpl: !!f.tpl, pics: f.pics }, null, ctx));
  }

  /** 改幾個欄位 → 新的一版（內容變成空的 → null，呼叫的人決定要不要刪）。 */
  function edit(item, patch, ctx) {
    var next = {};
    for (var k in item) next[k] = item[k];
    for (var p in patch) next[p] = patch[p];
    if (next.t === "todo" && !next.done) next.doneOn = "";
    return clean(stamp(next, item, ctx));
  }

  function remove(item, ctx) {
    return stamp({ id: item.id, t: item.t, c: item.c, x: 1 }, item, ctx);
  }

  /** 重複的待辦下一次是哪天：一定在今天之後（逾期好幾天才打勾，不會一次冒出好幾項）。 */
  function nextDate(date, rep, today) {
    var d = date, k = 0;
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
      if (it.rep && it.date) {
        var nd = nextDate(it.date, it.rep, ctx.today);
        var nid = derivedId(it.id + ":" + nd);
        var prev = map[nid];
        if (!prev || prev.x) {                                          // 已經有了（別台裝置先打勾）就不再產生；被拿掉過的重新放回來
          var nt = makeTodo({ id: nid, text: it.text, date: nd, rep: it.rep, src: it.id, at: it.at }, ctx);
          if (prev && nt.u <= prev.u) nt.u = prev.u + 1;
          nt.c = nt.u;
          out.push(nt);
        }
      }
    } else {
      out.push(edit(it, { done: false, doneOn: "" }, ctx));
      for (var k in map) {
        var m = map[k];
        if (!m.x && m.t === "todo" && m.src === it.id && !m.done && m.u === m.c) out.push(remove(m, ctx));
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- 查詢
  function live(map) {
    var out = [];
    for (var k in map) if (!map[k].x) out.push(map[k]);
    return out;
  }

  function byCreated(a, b) { return a.c - b.c || (a.id < b.id ? -1 : 1); }

  function byDateThenCreated(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : byCreated(a, b); }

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
    open.sort(byCreated);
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
    b.today.sort(byCreated);
    b.tomorrow.sort(byCreated);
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

  function textOf(it) { return ((it.title || "") + " " + (it.text || "")).toLowerCase(); }

  /** 找字：空白分開的每個字都要有（不分大小寫）。 */
  function matches(it, q) {
    var words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    var hay = textOf(it);
    for (var i = 0; i < words.length; i++) if (hay.indexOf(words[i]) < 0) return false;
    return true;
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

  function pages(items, q) {
    var out = items.filter(function (it) { return it.t === "page" && matches(it, q); });
    out.sort(function (a, b) { return (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || b.u - a.u; });
    return out;
  }

  /** 全部找：待辦、日誌、記事本都找，新的在前。 */
  function search(items, q) {
    if (!String(q || "").trim()) return [];
    return items.filter(function (it) { return matches(it, q); }).sort(function (a, b) { return b.u - a.u; });
  }

  /** 用過的標籤：[{ tag, n }]，用最多的在前。 */
  function allTags(items) {
    var count = {}, name = {};
    items.forEach(function (it) {
      (it.tags || []).forEach(function (t) {
        var k = t.toLowerCase();
        count[k] = (count[k] || 0) + 1;
        if (!name[k]) name[k] = t;
      });
    });
    return Object.keys(count).map(function (k) { return { tag: name[k], n: count[k] }; })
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

  /** 月曆上的記號：{ "2026-12-23": { open, done, notes } }，只給那個月。 */
  function monthMarks(items, year, month) {
    var prefix = year + "-" + pad(month) + "-", out = {};
    function slot(d) { return out[d] || (out[d] = { open: 0, done: 0, notes: 0 }); }
    items.forEach(function (it) {
      if (it.t === "note" && it.date.indexOf(prefix) === 0) slot(it.date).notes += 1;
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
    return { items: items, pics: pics, skipped: data.items.length - items.length, device: str(data.device, MAX.by) };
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
          var lines = n.text.split("\n");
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
    var pgs = pages(items, "");
    if (pgs.length) {
      out.push("# 記事本", "");
      pgs.forEach(function (p) { out.push("## " + (p.title || "（沒有標題）"), "", p.text + (p.pics ? "\n（照片 " + p.pics.length + " 張）" : ""), ""); });
    }
    return out.join("\n");
  }

  // ------------------------------------------------------------ 一個標籤（樣品）的時間軸、每週回顧
  function noteOrder(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.time < b.time ? -1 : a.time > b.time ? 1 : byCreated(a, b); }

  /** 有這個標籤的全部東西：days（新的在前，一天裡照時間）、someday（沒排日期的待辦）、pages、pics（新的在前：{ id, from }）。 */
  function tagLine(items, tag) {
    var out = { name: tag, days: [], someday: [], pages: [], pics: [], notes: 0, todos: 0, open: 0 }, slots = {}, key = String(tag).toLowerCase();
    function put(date, it) { (slots[date] = slots[date] || []).push(it); }
    items.forEach(function (it) {
      if (!hasTag(it, tag)) return;
      if (it.t === "note") { out.notes++; put(it.date, it); }
      else if (it.t === "page") out.pages.push(it);
      else { out.todos++; if (!it.done) out.open++; var d = it.done ? it.doneOn : it.date; if (d) put(d, it); else out.someday.push(it); }
      if (it.t === "note") (it.tags || []).forEach(function (x) { if (x.toLowerCase() === key) out.name = x; });
    });
    out.days = Object.keys(slots).sort().reverse().map(function (d) {
      return { date: d, items: slots[d].sort(function (a, b) { return (a.t === "note" ? 1 : 0) - (b.t === "note" ? 1 : 0) || (a.t === "note" ? noteOrder(a, b) : byCreated(a, b)); }) };
    });
    out.days.forEach(function (d) { d.items.forEach(function (it) { (it.pics || []).forEach(function (p) { out.pics.push({ id: p, from: it.id }); }); }); });
    out.pages.forEach(function (it) { (it.pics || []).forEach(function (p) { out.pics.push({ id: p, from: it.id }); }); });
    return out;
  }

  /** 那一天所在的那一週：星期一到星期日。 */
  function weekOf(date) {
    var from = addDays(date, -((parseYmd(date).getDay() + 6) % 7));
    return { from: from, to: addDays(from, 6) };
  }

  /** 每週回顧：done（這週做完的）、notes、tags（這週寫到的標籤和次數）、pics（幾張）、late（到今天還沒做的）、next（下週排了的）。 */
  function week(items, date, today) {
    var w = weekOf(date), out = { from: w.from, to: w.to, done: [], notes: [], late: [], next: [], tags: [], pics: 0 }, count = {}, after = addDays(w.to, 7);
    items.forEach(function (it) {
      if (it.t === "todo") {
        if (it.done) { if (it.doneOn >= w.from && it.doneOn <= w.to) out.done.push(it); }
        else if (it.date && it.date < today && it.date <= w.to) out.late.push(it);
        else if (it.date > w.to && it.date <= after) out.next.push(it);
      } else if (it.t === "note" && it.date >= w.from && it.date <= w.to) {
        out.notes.push(it);
        out.pics += (it.pics || []).length;
        (it.tags || []).forEach(function (t) { var k = t.toLowerCase(); count[k] = count[k] || { tag: t, n: 0 }; count[k].n++; });
      }
    });
    out.done.sort(function (a, b) { return a.doneOn < b.doneOn ? -1 : a.doneOn > b.doneOn ? 1 : byCreated(a, b); });
    out.late.sort(byDateThenCreated); out.next.sort(byDateThenCreated); out.notes.sort(noteOrder);
    out.tags = Object.keys(count).map(function (k) { return count[k]; }).sort(function (a, b) { return b.n - a.n || (a.tag < b.tag ? -1 : 1); });
    return out;
  }

  // ------------------------------------------------------------ 日誌範本
  // 內建三個；使用者自己的是記事本裡標成「日誌範本」的頁面，標題一樣的蓋掉內建的
  var TEMPLATES = [
    { title: "蒸鍍", kind: "exp", text: "蒸鍍 #\n材料：\n厚度：\n速率：\n底壓：\n備註：" },
    { title: "RIE", kind: "exp", text: "RIE #\n氣體、流量：\n壓力：\n功率：\n時間：\n結果：" },
    { title: "降溫", kind: "exp", text: "降溫 #\n機台：\n溫度（從 → 到）：\n接線：\n室溫電阻：\n備註：" }
  ];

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

  /** 找東西的框裡打的字是不是日期：「12/25」「2026-12-25」「明天」。看不懂回傳 ""。 */
  function readDate(text, today) {
    var s = String(text || "").trim(), m, y, d;
    var words = { "今天": 0, "明天": 1, "後天": 2, "昨天": -1, "前天": -2 };
    if (Object.prototype.hasOwnProperty.call(words, s)) return addDays(today, words[s]);
    m = /^(?:(\d{4})[\/\-.])?(\d{1,2})[\/\-.](\d{1,2})$/.exec(s);
    if (!m) return "";
    y = m[1] || today.slice(0, 4);
    d = y + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2);
    return isYmd(d) ? d : "";
  }

  return {
    tagLine: tagLine, weekOf: weekOf, week: week, verOf: verOf, noteOrder: noteOrder,
    openedIn: openedIn, readDate: readDate, templates: templates, useTemplate: useTemplate, backupDue: backupDue, picsUsed: picsUsed,
    FORMAT: FORMAT, KINDS: KINDS, REPS: REPS, WEEKDAYS: WEEKDAYS, MAX: MAX,
    ymd: ymd, hm: hm, parseYmd: parseYmd, isYmd: isYmd, isHm: isHm, addDays: addDays, diffDays: diffDays, diffMin: diffMin, addMonths: addMonths,
    weekday: weekday, fmtShort: fmtShort, fmtLong: fmtLong, fmtRel: fmtRel,
    newId: newId, derivedId: derivedId, tagsOf: tagsOf, tagSplit: tagSplit, kindName: kindName, repName: repName,
    clean: clean, newer: newer, merge: merge,
    makeTodo: makeTodo, makeNote: makeNote, makePage: makePage, edit: edit, remove: remove, nextDate: nextDate, toggleTodo: toggleTodo,
    live: live, dayTodos: dayTodos, todoBuckets: todoBuckets, dayNotes: dayNotes, matches: matches, hasTag: hasTag,
    journalDays: journalDays, pages: pages, search: search, allTags: allTags, stats: stats, monthMarks: monthMarks, monthGrid: monthGrid,
    exportData: exportData, parseImport: parseImport, toMarkdown: toMarkdown
  };
});
