/* Daybook 自動整理：從別的記事本貼上、匯入的字 → 認出步驟、表格、小標（每一行都可以手動改）。
 * 全部在這台裝置上用規則認，不連網、不用 AI。結果就是一般的字（「1. …」「| … |」「# …」），和自己打的一樣。
 *
 *   read(text, opt)   → { title, lines }；一行 = { k: 種類, t: 字, cells: 表格的格子, gap: 前面空一行, sure: 有記號（false = 用字面猜的） }
 *                       k："s" 步驟、"c" 上一步的補充、"r" 表格的一列、"h" 小標題、"p" 一般的字、"x" 不要
 *   write(lines)      → 整理好的字
 *   count(lines)      → { s, r, h, guess }
 *   change(lines, i, k, all)   把第 i 行（all：連同一段一樣的）改成 k
 *   fromHtml(root)    網頁、Word、Notion 複製來的內容（DOMParser 讀好的 body）→ 字
 *   fromFile(name, text)       .txt .md .csv .tsv .enex .html → [{ title, text }]（一個檔可能有好幾頁）
 *   readDocx(name, buf)        Word 的 .docx → Promise [{ title, text }]
 *   move(lines, i, to)         換順序（步驟連同底下的補充一起搬）
 */
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make(require("./core.js"));
  else root.DaybookTidy = make(root.DaybookCore);
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  var CN = "一二三四五六七八九十";
  var NUM = /^(?:step\s*|步驟\s*|第\s*)?[（(]?\s*(\d{1,2})\s*(?:[)）.．、:：]|步\s*[.．、:：]?)(\s*)(.*)$/i;
  var STEPWORD = /^(?:step|步驟)\s*[（(]?\s*(\d{1,2}|[一二三四五六七八九十]{1,3})\s*[)）]?\s*[.．、:：\-–—]?\s+(\S.*)$|^(?:step|步驟)\s*(\d{1,2}|[一二三四五六七八九十]{1,3})\s*[.．、:：]?\s*$/i;
  var CNSTEP = /^第\s*([一二三四五六七八九十]{1,3})\s*步\s*[.．、:：]?\s*(.*)$/;
  var CNLIST = /^[（(]?([一二三四五六七八九十]{1,3})\s*[)）、.．]\s*(\S.*)$/;
  var CIRCLE = /^([\u2460-\u2473\u2776-\u277f])\s*(.*)$/;
  var DEEP = /^(\d{1,2})(?:[.\-]\d{1,2})+[.)、]?\s+(\S.*)$/;
  var LETTER = /^[（(]?[a-zA-Z][.)）]\s+(\S.*)$/;
  var BULLET = /^(?:[-–—*•‧・●○◦▪■□☐☑✓✔➤►▶→⇒]|\[[ xX]?\])\s*(?:\[[ xX]?\]\s*)?(\S.*)$/;
  var TICK = /^(?:[-*•]\s*)?(?:\[([ xX✓]?)\]|([☐☑✅]))\s+(\S.*)$/;
  var PIPE = /^\s*\|(.*)\|\s*$/, RULE = /^[\s|:\-=_*＿─]+$/;
  var MARK = /^#{1,6}\s+(\S.*?)\s*#*$/, BOX = /^[【〔\[<＜《]\s*([^】〕\]>＞》]{1,40})\s*[】〕\]>＞》]\s*[:：]?$/, BOLD = /^\*\*(.{1,60}?)\*\*\s*[:：]?$/;
  var PAIR = /^([^\s:：=＝|][^:：=＝|]{0,23}?)\s*[:：=＝]\s*(\S.{0,59})$/;
  var STEPS_HEAD = /步驟|流程|程序|作法|做法|操作|製程|procedure|process|steps?\b|recipe|method|directions?|instructions?|protocol/i;
  var ONLY_STEPS = /^(?:.{0,8}(?:步驟|流程|程序|作法|做法)|steps?|procedures?|methods?|directions?|instructions?|protocol|how to)$/i;      // 標題就是「作法」：底下一行一步
  var LIST_HEAD = /材料|食材|用具|工具|設備|器材|藥品|注意|備註|參考|清單|ingredients?|materials?|equipment|tools?\b|notes?\b|caution|warning|reference|chemicals?/i;
  // 動作開頭、或帶著「多久、幾度、幾轉」的行，多半是步驟
  var ACT = new RegExp("^(?:先|再|接著|然後|最後|之後|開始|用|把|將|以)?\\s*(?:" + [
    "旋塗|塗佈|塗|烤|烘|泡|浸|洗|清洗|沖|吹乾|吹|擦|曝光|曝|顯影|蝕刻|鍍|蒸鍍|濺鍍|沉積|剝離|轉移|對準|裝上|裝|放入|放進|放|拿出|拿|取出|取|夾|貼|撕|切|抽真空|抽|破真空|破|通入|通|打開|開|關閉|關|按|點|選|輸入|設定|設|調|等|靜置|升溫|降溫|加熱|冷卻|加入|加|倒|混合|混|攪拌|攪|拌|量測|量|測|檢查|確認|記錄|記下|存檔|重複|移|推|拉|轉|鎖|鬆|接上|接|拔|插|送|傳|換|煮|炒|煎|炸|蒸|燉|滷|醃|揉|撒|淋|盛|預熱|切碎|切片",
    "spin|coat|bake|soft ?bake|hard ?bake|dip|soak|rinse|clean|sonicate|blow|dry|expose|develop|etch|evaporate|sputter|deposit|lift[- ]?off|transfer|align|load|unload|mount|place|put|take|remove|insert|pump|vent|purge|flow|open|close|turn|press|click|select|set|adjust|wait|heat|cool|ramp|add|pour|mix|stir|measure|check|record|save|repeat|move|connect|disconnect|start|stop|run|preheat|chop|slice|cook|boil|simmer|fry|roast|combine|whisk|fold|serve|cut|wash|fill|apply|attach"
  ].join("|") + ")(?![a-z])", "i");
  var AMOUNT = /\d\s*(?:s|sec|secs|seconds?|min|mins|minutes?|hr|hrs|hours?|rpm|°c|℃|度|秒|分鐘|分|小時|轉|sccm|mtorr|torr|pa|w|kw|kv|na|µa|ua|ml|cc|g|mg|nm|µm|um|匙|杯|克)(?![a-z])/i;

  function half(s) { return s.replace(/[０-９．（）]/g, function (c) { return c === "．" ? "." : c === "（" ? "(" : c === "）" ? ")" : String.fromCharCode(c.charCodeAt(0) - 65248); }); }
  function tidyText(s) { return s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1").replace(/`([^`]+)`/g, "$1").replace(/\\([.\-*_#()\[\]])/g, "$1").replace(/\s+/g, " ").trim(); }
  function split(s) { return s.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map(tidyText); }
  function looksLikeStep(t) { return t.length <= 160 && (ACT.test(t) || (AMOUNT.test(t) && t.length <= 60 && !PAIR.test(t))); }

  /** 一行有沒有記號 → { m: 哪一種記號, t: 後面的字 }；沒有 → null。 */
  function marker(s) {
    if (s.length > 1000) return null;
    var m, h = half(s.slice(0, 12)) + s.slice(12);
    if ((m = CNSTEP.exec(h))) return { m: "n", t: m[2], n: CN.indexOf(m[1]) + 1 };
    if ((m = STEPWORD.exec(h))) return { m: "n", t: m[2] || "", n: +(m[1] || m[3]) || 0 };
    if ((m = CIRCLE.exec(h))) return { m: "n", t: m[2] };
    if ((m = DEEP.exec(h))) return { m: "d", t: m[2], n: +m[1] };
    if ((m = NUM.exec(h)) && (m[2] || !/^\d/.test(m[3]))) return { m: "n", t: m[3], n: +m[1] };      // 3.5 nm、12:30 不是編號
    if ((m = CNLIST.exec(h))) return { m: "z", t: m[2] };
    if ((m = LETTER.exec(h))) return { m: "a", t: m[1] };
    if ((m = TICK.exec(s))) return { m: "v", t: (m[2] === "☑" || m[2] === "✅" || /[xX✓]/.test(m[1] || "") ? "[x] " : "[ ] ") + m[3] };      // 可以勾的（v0.49.0）：勾過沒有留著，不變成步驟
    if ((m = BULLET.exec(s)) && s.slice(0, 2) !== "**" && !/^[-–—]\d/.test(s)) return { m: "b", t: m[1] };
    return null;
  }

  function read(text, opt) {
    opt = opt || {};
    var raw = String(text || "").replace(/\r\n?/g, "\n").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\u00a0/g, " ").split("\n"), L = [], gap = false, i, j, m, x, lead = 0;
    // 一行裡用箭頭串起來的：A → B → C
    raw.forEach(function (s) {
      var parts = s.length > 1000 ? [] : s.split(/\s*(?:→|⇒|➔|➜|=>|->)\s*/).filter(Boolean);
      if (parts.length >= 3 && !PIPE.test(s)) parts.forEach(function (p) { L.push({ s: p, arrow: true }); }); else L.push({ s: s });
    });
    var out = [];
    L.forEach(function (row) {
      var s = row.s, body = s.trim(), k;
      if (!body) { gap = true; return; }
      if (body.length > 1000) { out.push({ k: "p", t: body, gap: gap && out.length > 0, sure: true, pad: 0 }); gap = false; return; }
      var o = { k: "p", t: tidyText(body), gap: gap && out.length > 0, sure: true, pad: /^\s*/.exec(s.replace(/\t/g, "    "))[0].length, i: out.length };
      if (RULE.test(body)) { if (body.indexOf("|") >= 0) return; if (body.length >= 3) { gap = true; return; } }
      gap = false;
      if (PIPE.test(s)) { o.k = "r"; o.cells = split(s); }
      else if ((k = MARK.exec(body)) || (k = BOX.exec(body)) || (k = BOLD.exec(body))) { o.k = "h"; o.t = tidyText(k[1]).replace(/[:：]$/, ""); }
      else if (row.arrow) { o.m = "n"; k = marker(body); o.t = tidyText(k ? k.t : body); }
      else if ((k = marker(body)) && !(k.m === "d" && k.n !== lead)) { o.m = k.m; o.t = tidyText(k.t); if (k.m === "n") { lead = k.n; o.one = k.n === 1 && o.gap; } }      // 「3.5 nm …」：前面有第 3 步才算 3.5
      else {
        x = s.trim().split(/\t+| {3,}/).map(tidyText).filter(Boolean);
        if (x.length >= 2 && x.length <= 12) { o.col = x; }
        if ((m = PAIR.exec(o.t)) && !/^https?$/i.test(m[1]) && !/\d$/.test(m[1] + (/^\d\d/.test(m[2]) ? "" : "x"))) o.pair = [m[1].trim(), m[2].trim()];
      }
      out.push(o);
    });
    // 只有號碼、字在下一行（「Step 1」換行「Spin coat」）
    for (i = 0; i < out.length - 1; i++) if (out[i].m && !out[i].t) {
      if (!out[i + 1].m && out[i + 1].k === "p") { out[i].t = out[i + 1].t; out.splice(i + 1, 1); } else { out.splice(i, 1); i--; }
    }
    out = out.filter(function (o) { return o.t || o.cells; });
    // 「一、二、」底下還有別的項目 → 它是小標，不然就是步驟
    for (i = 0; i < out.length; i++) if (out[i].m === "z") {
      for (j = i + 1; j < out.length && !out[j].m && out[j].k === "p"; j++);
      if ((out[i + 1] && out[i + 1].m && out[i + 1].m !== "z") || out.some(function (o, n) { return o.m === "z" && out[n + 1] && out[n + 1].m && out[n + 1].m !== "z"; })) { out[i].k = "h"; out[i].m = ""; out[i].zh = true; } else out[i].m = "n";
    }
    // 沒有記號的一段：欄位對齊的是表格、「名字：值」連著兩行以上是表格
    function run(from, test) { var n = from; while (n < out.length && (n === from || !out[n].gap) && test(out[n])) n++; return n; }
    for (i = 0; i < out.length; i++) {
      if (out[i].k !== "p" || out[i].m) continue;
      if (out[i].col) {
        j = run(i, function (o) { return o.k === "p" && !o.m && o.col && o.col.length === out[i].col.length; });
        if (j - i >= 2) { for (; i < j; i++) { out[i].k = "r"; out[i].cells = out[i].col; } i--; continue; }
      }
      if (out[i].pair && !(out[i - 1] && out[i - 1].m && out[i].pad >= 2)) {
        j = run(i, function (o) { return o.k === "p" && !o.m && o.pair; });
        if (j - i >= 2) { for (; i < j; i++) { out[i].k = "r"; out[i].cells = out[i].pair; out[i].kv = true; } i--; }
      }
    }
    // 後面接著項目、自己結尾是冒號的短行 → 小標；前後都空一行、後面是一串項目的短行也是
    for (i = 0; i < out.length - 1; i++) {
      var o = out[i], n = out[i + 1];
      if (o.k !== "p" || o.m || o.pair || !/[a-z\u3400-\u9fff]/i.test(o.t) || o.t.indexOf("|") >= 0 || o.t.length > 40) continue;
      if (/[:：]$/.test(o.t) || (STEPS_HEAD.test(o.t) && o.t.length <= 16) || (LIST_HEAD.test(o.t) && o.t.length <= 16) || ((n.m || n.k === "r") && !/[。.!?！？,，]$/.test(o.t) && o.t.length <= 24 && (o.gap || i === 0) && !(out[i - 1] && out[i - 1].m && o.pad >= 2))) {
        if (n.m || n.k === "r" || n.k === "p") { o.k = "h"; o.t = o.t.replace(/\s*[:：]$/, ""); }
      }
    }
    // 一段一段決定（小標之間）：有編號的是步驟；項目符號看標題和動作；沒記號的看動作
    var title = "", from = 0;
    function section(a, b) {                                     // 沒有編號的：空一行就是另一段，分開看（材料底下空一行接著的步驟）；每行都空一行的當成同一段
      var head = a > 0 && out[a - 1].k === "h" ? out[a - 1].t : "", cut = [a], q;
      if (!out.slice(a, b).some(function (z) { return z.m === "n"; })) {
        for (q = a + 1; q < b; q++) if (out[q].gap && (q - cut[cut.length - 1] > 1 || (out[q + 1] && q + 1 < b && !out[q + 1].gap))) cut.push(q);
      }
      cut.forEach(function (c, i) { para(c, i + 1 < cut.length ? cut[i + 1] : b, i === 0 || ONLY_STEPS.test(head) ? head : ""); });
    }
    function para(a, b, head) {
      var num = false, items = [], bare = [], base = -1, q, y;
      for (q = a; q < b; q++) { if (out[q].m === "n") num = true; if (out[q].m === "b" || out[q].m === "a" || out[q].m === "d") items.push(out[q]); if (out[q].k === "p" && !out[q].m) bare.push(out[q]); }
      var acts = items.filter(function (z) { return looksLikeStep(z.t); }).length, listSteps = !num && items.length > 0 && !LIST_HEAD.test(head) && (STEPS_HEAD.test(head) || (items.length >= 2 && acts * 2 >= items.length));
      var bareActs = bare.filter(function (z) { return looksLikeStep(z.t); }).length;
      if (a === 0 && bare.length > 2 && bare[0] === out[0] && !looksLikeStep(bare[0].t) && bare[0].t.length <= 40 && bareActs) bare.shift();        // 沒有空行的標題
      var bareSteps = !num && !items.length && !LIST_HEAD.test(head) && bare.length >= 2 && (ONLY_STEPS.test(head) ? bare.every(function (z) { return z.t.length <= 60 && !/[。！？]$/.test(z.t); }) : STEPS_HEAD.test(head) ? bareActs * 3 >= bare.length : bareActs * 5 >= bare.length * 3);
      for (q = a; q < b; q++) {
        y = out[q];
        if (y.k !== "p") { base = -1; continue; }
        if (y.m === "v") { base = -1; continue; }
        if (y.m === "n") {
          if (base >= 0 && y.pad >= base + 2) y.k = "c"; else { y.k = "s"; if (base < 0 || y.pad < base) base = y.pad; }
        } else if (y.m) {
          if (num) y.k = base >= 0 ? "c" : "p"; else if (listSteps) { if (base >= 0 && y.pad >= base + 2) y.k = "c"; else { y.k = "s"; y.sure = STEPS_HEAD.test(head); base = base < 0 ? y.pad : Math.min(base, y.pad); } }
          if (y.k === "p") y.t = "・" + y.t;
          if (y.k === "c") y.t = "・" + y.t;
        } else if (base >= 0 && (y.pad >= base + 2) && !y.gap) y.k = "c";
        else if (bareSteps && y.t.length <= 160 && bare.indexOf(y) >= 0) { y.k = "s"; y.sure = false; base = y.pad; }
      }
    }
    for (i = 0; i <= out.length; i++) if (i === out.length || out[i].k === "h") { section(from, i); from = i + 1; }
    // 第一行是標題
    var alone = out[0] && !(out[0].zh && out.some(function (z, n) { return n && z.zh; }));       // 「一、」「二、」裡的第一個不是整頁的標題
    if (!opt.keepTitle && out.length > 1 && alone && (out[0].k === "h" || (out[0].k === "p" && !out[0].m && (out[1].gap || out[1].k !== "p"))) && out[0].t.length <= 60) { title = out.shift().t; if (out[0]) out[0].gap = false; }
    return { title: title, lines: out.map(function (z) { var r = { k: z.k, t: z.t, gap: !!z.gap, sure: z.sure !== false }; if (z.cells) r.cells = z.cells; if (z.kv) r.kv = true; if (z.one) r.one = true; return r; }) };
  }

  function cellsOf(l) {
    if (l.cells) return l.cells;
    var t = l.t.replace(/^・/, ""), m = PAIR.exec(t), x = t.split(/\t+| {2,}|　+/).filter(Boolean);
    return m ? [m[1].trim(), m[2].trim()] : x.length > 1 ? x : [t];
  }

  function write(lines) {
    var out = [], prev = "", n = 0, L = lines.filter(function (l) { return l.k !== "x"; }), i, j, rows, head, wide;
    for (i = 0; i < L.length; i++) {
      var l = L[i], k = l.k === "c" ? (prev === "s" ? "s" : "p") : l.k;
      if (out.length && (k !== prev || k === "h" || (k === "p" && l.gap))) out.push("");
      if (k !== "s") n = 0;
      else if (l.k === "s" && prev === "s" && (l.one || n >= 999)) { out.push(""); n = 0; }        // 空一行又從 1 開始：另外一串
      if (k === "s") out.push(l.k === "c" ? "   " + l.t : ++n + ". " + l.t);
      else if (k === "h") out.push("# " + l.t);
      else if (k === "r") {
        for (j = i; j < L.length && L[j].k === "r" && (j === i || !(L[j].gap && !!L[j].kv !== !!L[j - 1].kv)); j++);
        rows = L.slice(i, j).map(cellsOf);
        head = L[i].kv || rows.length === 1 || (!L[i].cells && rows[0].length === 2 && PAIR.test(L[i].t)) ? ["項目", "數值"] : rows.shift();
        wide = rows.reduce(function (a, r) { return Math.max(a, r.length); }, head.length);
        head = head.slice(); while (head.length < wide) head.push("");
        out.push(C.tableText(head, rows.map(function (r) { r = r.slice(); while (r.length < wide) r.push(""); return r; })));
        i = j - 1;
      } else out.push(l.t);
      prev = k;
    }
    return out.join("\n");
  }

  /** 每一行的步驟編號（不是步驟 → 0），和 write 出來的一樣。 */
  function numbers(lines) {
    var n = 0, prev = "";
    return lines.map(function (l) {
      if (l.k === "x" || l.k === "c") return 0;
      if (l.k !== "s" || (prev === "s" && (l.one || n >= 999))) n = 0;
      prev = l.k;
      return l.k === "s" ? ++n : 0;
    });
  }

  function count(lines) {
    var o = { s: 0, r: 0, h: 0, guess: 0 };
    lines.forEach(function (l) { if (o[l.k] !== undefined) o[l.k]++; if (!l.sure && l.k === "s") o.guess++; });
    return o;
  }

  /** 和第 i 行同一段、種類一樣的還有哪些行（不含自己）。 */
  function mates(lines, i) {
    var k = lines[i].k, out = [], j;
    for (j = i - 1; j >= 0 && lines[j].k === k; j--) out.unshift(j);
    for (j = i + 1; j < lines.length && lines[j].k === k; j++) out.push(j);
    return out;
  }
  function change(lines, list, k) {
    return lines.map(function (l, i) {
      if (list.indexOf(i) < 0 || l.k === k) return l;
      var r = {}, key; for (key in l) r[key] = l[key];
      if (r.cells && k !== "r") { r.t = r.cells.filter(Boolean).join(r.kv ? "：" : "　"); delete r.cells; delete r.kv; }
      if (k === "s" || k === "h") r.t = r.t.replace(/^・\s*/, "");
      r.k = k; r.sure = true;
      return r;
    });
  }

  /** 第 i 行連同底下的補充，有幾行（搬的時候一起走）。 */
  function span(lines, i) { var n = 1; if (lines[i].k === "s") while (lines[i + n] && lines[i + n].k === "c") n++; return n; }
  /** 把第 i 行（連同補充）搬到原本第 to 行的前面。空行、「另一串從 1 開始」跟著位置，不跟著那一行。 */
  function move(lines, i, to) {
    var n = span(lines, i);
    if (to >= i && to <= i + n) return lines;
    var out = lines.slice(), part = out.splice(i, n), at = to > i ? to - n : to, flags = lines.map(function (l) { return [l.gap, l.one]; });
    out.splice.apply(out, [at, 0].concat(part));
    return out.map(function (l, j) {
      var r = {}, k; for (k in l) r[k] = l[k];
      r.gap = flags[j][0]; delete r.one;
      if (flags[j][1] && r.k === "s") r.one = true;
      return r;
    });
  }

  // ------------------------------------------------------------------------------------------ 從哪裡來
  var BLOCK = /^(p|div|section|article|header|footer|blockquote|pre|address|figure|dl|dt|dd|center|en-note|details|summary)$/;
  function fromHtml(body) {
    var out = [""];
    function nl() { if (out[out.length - 1].trim()) out.push(""); else out[out.length - 1] = ""; }
    function blank() { nl(); if (out.length > 1 && out[out.length - 2].trim()) out.push(""); }
    function inline(node) { return String(node.textContent || "").replace(/\s+/g, " ").trim(); }
    function walk(node, depth) {
      var kids = node.childNodes, i, c, tag, n = 0;
      for (i = 0; i < kids.length; i++) {
        c = kids[i];
        if (c.nodeType === 3) { out[out.length - 1] += c.nodeValue.replace(/[ \t\r\n]+/g, " "); continue; }
        if (c.nodeType !== 1) continue;
        tag = c.nodeName.toLowerCase();
        if (/^(script|style|head|title|meta|link|template|noscript|svg)$/.test(tag)) continue;
        if (tag === "br") out.push("");
        else if (/^h[1-6]$/.test(tag)) { blank(); if (inline(c)) out[out.length - 1] = "# " + inline(c); out.push(""); }
        else if (tag === "table") {
          blank();
          [].forEach.call(c.querySelectorAll("tr"), function (tr) {
            var cells = [].filter.call(tr.children, function (x) { return /^t[dh]$/i.test(x.nodeName); }).map(function (x) { return inline(x).replace(/\|/g, "／"); });
            if (cells.some(Boolean)) { out[out.length - 1] = cells.length > 1 ? "| " + cells.join(" | ") + " |" : cells[0]; out.push(""); }
          });
          out.push("");
        }
        else if (tag === "ol" || tag === "ul") { nl(); if (!depth) blank(); walk(c, depth + 1); nl(); if (!depth) out.push(""); }
        else if (tag === "li") {
          nl(); n++;
          out[out.length - 1] = new Array(depth || 1).join("   ") + (node.nodeName.toLowerCase() === "ol" ? n + ". " : "- ");
          walk(c, depth);
          nl();
        }
        else if (BLOCK.test(tag)) { if (node.nodeName.toLowerCase() !== "li" || i > 0) nl(); walk(c, depth); nl(); if (tag === "p" && !depth) out.push(""); }
        else if (tag === "en-todo") out[out.length - 1] += "- ";
        else walk(c, depth);
      }
    }
    walk(body, 0);
    return out.map(function (s) { return s.replace(/\s+$/, ""); }).join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "");
  }
  function hasShape(html) { return /<(ol|ul|table|h[1-6])[\s>]/i.test(html || ""); }

  // Word 檔（.docx）是一個 zip，裡面的 word/document.xml 是字。只讀字、清單、標題、表格；圖片、巨集、連到外面的東西都不碰
  /** 從 zip 拿出幾個檔的字 → Promise {名字: 字}。大小寫在檔案裡的不能信，解開時自己數，超過 max 就不讀。 */
  function unzip(buf, names, max) {
    var root = typeof self !== "undefined" ? self : globalThis, v = new DataView(buf), end = -1, i, n, at, todo = [], bad = function (m) { return Promise.reject(new Error(m)); };
    max = max || 40 * 1048576;
    for (i = buf.byteLength - 22; i >= 0 && i >= buf.byteLength - 65558; i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) return bad("不是 zip");
    try {
      n = v.getUint16(end + 10, true); at = v.getUint32(end + 16, true);
      for (i = 0; i < n && v.getUint32(at, true) === 0x02014b50; i++) {
        var ln = v.getUint16(at + 28, true), name = new root.TextDecoder().decode(new Uint8Array(buf, at + 46, ln));
        if (names.indexOf(name) >= 0) {
          var local = v.getUint32(at + 42, true), from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
          if (v.getUint16(at + 8, true) & 1) return bad("有密碼");
          todo.push({ name: name, how: v.getUint16(at + 10, true), data: new Uint8Array(buf, from, v.getUint32(at + 20, true)) });
        }
        at += 46 + ln + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
      }
    } catch (e) { return bad("檔案壞了"); }
    if (todo.some(function (x) { return x.how !== 0 && x.how !== 8; })) return bad("看不懂的壓縮");
    if (todo.some(function (x) { return x.how === 8; }) && !root.DecompressionStream) return bad("這個瀏覽器太舊");
    return Promise.all(todo.map(function (x) {
      if (!x.how) return [x.name, new root.TextDecoder().decode(x.data)];
      var rd = new root.Response(x.data).body.pipeThrough(new root.DecompressionStream("deflate-raw")).getReader(), got = [], size = 0;
      function next() {
        return rd.read().then(function (r) {
          if (r.done) { var all = new Uint8Array(size), p = 0; got.forEach(function (c) { all.set(c, p); p += c.length; }); return [x.name, new root.TextDecoder().decode(all)]; }
          size += r.value.length;
          if (size > max) { rd.cancel(); throw new Error("太大了"); }
          got.push(r.value);
          return next();
        });
      }
      return next();
    })).then(function (l) { var o = {}; l.forEach(function (x) { o[x[0]] = x[1]; }); return o; });
  }
  var DOCX = ["word/document.xml", "word/numbering.xml", "word/styles.xml"];
  function fromDocx(files, parse) {
    function kids(el, name) { return [].filter.call(el ? el.childNodes : [], function (n) { return n.nodeType === 1 && n.localName === name; }); }
    function kid(el, name) { return kids(el, name)[0] || null; }
    function val(el) { if (!el) return ""; var a = [].filter.call(el.attributes, function (x) { return x.localName === "val"; })[0]; return a ? a.value : ""; }
    function attr(el, name) { var a = [].filter.call(el.attributes, function (x) { return x.localName === name; })[0]; return a ? a.value : ""; }
    var doc = parse(files[DOCX[0]] || "", "text/xml").documentElement, body = doc && kid(doc, "body"), out = [], fmt = {}, abs = {}, styles = {}, count = {};
    if (!body) return "";
    if (files[DOCX[1]]) {
      var nums = parse(files[DOCX[1]], "text/xml").documentElement;
      kids(nums, "abstractNum").forEach(function (a) { var l = abs[attr(a, "abstractNumId")] = {}; kids(a, "lvl").forEach(function (x) { l[attr(x, "ilvl")] = val(kid(x, "numFmt")); }); });
      kids(nums, "num").forEach(function (x) { fmt[attr(x, "numId")] = abs[val(kid(x, "abstractNumId"))] || {}; });
    }
    if (files[DOCX[2]]) kids(parse(files[DOCX[2]], "text/xml").documentElement, "style").forEach(function (s) { styles[attr(s, "styleId")] = { name: val(kid(s, "name")).toLowerCase(), num: kid(kid(s, "pPr"), "numPr") }; });
    function words(el) {
      var t = "";
      [].forEach.call(el.childNodes, function (n) {
        if (n.nodeType !== 1) return;
        var k = n.localName;
        if (k === "t") t += n.textContent; else if (k === "tab") t += "\t"; else if (k === "br" || k === "cr") t += "\n"; else if (k === "noBreakHyphen") t += "-";
        else if (!/^(del|moveFrom|instrText|delText|pPr|rPr|drawing|pict|object|txbxContent|Fallback)$/.test(k)) t += words(n);      // 刪掉的（追蹤修訂）、圖、功能變數的代碼不算
      });
      return t;
    }
    function para(p) {
      var pr = kid(p, "pPr"), st = styles[val(kid(pr, "pStyle"))] || {}, num = kid(pr, "numPr") || st.num, t = words(p).replace(/[ \t]+$/g, ""), id, lv, kind;
      if (!t.trim()) { if (out.length && out[out.length - 1]) out.push(""); return; }
      if (/^(heading \d|title|標題)/.test(st.name || "")) { out.push("", "# " + t.replace(/\s+/g, " ").trim(), ""); return; }
      id = num ? val(kid(num, "numId")) : ""; lv = num ? +val(kid(num, "ilvl")) || 0 : 0;
      if (id && id !== "0") {
        kind = (fmt[id] || {})[lv] || "bullet";
        var pad = new Array(lv + 1).join("   "), c = count[id] = (count[id] || []).slice(0, lv + 1);
        c[lv] = (c[lv] || 0) + 1;
        t = t.split("\n").map(function (x, i) { return i ? pad + "   " + x.trim() : x.trim(); }).join("\n");
        out.push(pad + (kind === "bullet" || kind === "none" ? "- " : c[lv] + ". ") + t);
      } else out.push.apply(out, t.split("\n"));
    }
    function walk(el) {
      [].forEach.call(el.childNodes, function (n) {
        if (n.nodeType !== 1) return;
        if (n.localName === "p") para(n);
        else if (n.localName === "tbl") {
          out.push("");
          kids(n, "tr").forEach(function (tr) {
            var cells = kids(tr, "tc").map(function (tc) { return words(tc).replace(/\s+/g, " ").replace(/\|/g, "／").trim(); });
            if (cells.some(Boolean)) out.push(cells.length > 1 ? "| " + cells.join(" | ") + " |" : cells[0]);
          });
          out.push("");
        } else if (/^(sdt|sdtContent|ins|moveTo|customXml|smartTag)$/.test(n.localName)) walk(n);
      });
    }
    walk(body);
    return out.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "");
  }
  /** 一個 .docx（ArrayBuffer）→ Promise [{ title, text }]。 */
  function readDocx(name, buf, parse) {
    return unzip(buf, DOCX).then(function (f) { var t = fromDocx(f, parse); return t ? [{ title: String(name).replace(/\.docx$/i, ""), text: t, own: true }] : []; });
  }

  function csv(text, sep) {
    var rows = [[]], cur = "", q = false, i, c;
    for (i = 0; i < text.length; i++) {
      c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"' && !cur) q = true;
      else if (c === sep) { rows[rows.length - 1].push(cur); cur = ""; }
      else if (c === "\n") { rows[rows.length - 1].push(cur); cur = ""; rows.push([]); }
      else if (c !== "\r") cur += c;
    }
    rows[rows.length - 1].push(cur);
    return rows.filter(function (r) { return r.some(function (x) { return x.trim(); }); });
  }
  function fromFile(name, text, parse) {
    var ext = (/\.([a-z0-9]+)$/i.exec(name) || ["", ""])[1].toLowerCase(), base = String(name).replace(/\.[a-z0-9]+$/i, "").replace(/\s+[0-9a-f]{32}$/i, ""), r;      // Notion 匯出的檔名後面有一長串編號
    text = String(text || "").replace(/^\ufeff/, "");
    if (ext === "csv" || ext === "tsv") { r = csv(text, ext === "tsv" ? "\t" : ","); return r.length ? [{ title: base, text: C.tableText(r[0], r.slice(1)) }] : []; }
    if (ext === "enex") {
      return [].map.call(parse(text, "text/xml").querySelectorAll("note"), function (n) {
        var t = n.querySelector("title"), c = n.querySelector("content"), html = c ? c.textContent.replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>/gi, "").replace(/<(en-todo|en-media)([^>]*)\/>/gi, "<$1$2></$1>") : "";
        return { title: t ? t.textContent.trim() : base, text: fromHtml(parse(html, "text/html").body) };
      }).filter(function (p) { return p.text; });
    }
    if (ext === "html" || ext === "htm") { r = parse(text, "text/html"); return [{ title: (r.title || base).trim(), text: fromHtml(r.body) }]; }
    return text.trim() ? [{ title: base, text: text, own: true }] : [];
  }

  return { read: read, write: write, count: count, numbers: numbers, mates: mates, change: change, fromHtml: fromHtml, hasShape: hasShape, fromFile: fromFile, readDocx: readDocx, unzip: unzip, csv: csv, move: move, span: span };
});
