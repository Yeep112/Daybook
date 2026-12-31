/* Daybook 的畫面。資料從 store.js 拿、規則在 core.js；這裡只管畫出來和處理點按。
 *
 * 頁面：#/day[/日期] 那一天（待辦＋日誌）、#/todos 待辦、#/journal 日誌、#/book[/id] 記事本、#/settings 設定。
 * 畫面每次整頁重畫（資料不大）；打到一半的字放在 draft，重畫後放回去。
 * 手感（鍵盤、滑動、往下拉關掉）在 touch.js；QR code 在 qr.js。
 * 規則：文字框點進去游標在最後；「展開／收起」點整列；中文輸入法選字時按 Enter 不算送出。
 */
(function (root) {
  "use strict";
  var C = root.DaybookCore, S = root.DaybookStore, T = root.DaybookTouch, Q = root.DaybookQR, H = root.DaybookShare, V = root.DaybookWords, P = root.DaybookPics, Y = root.DaybookSync, F = root.DaybookFiles, D = root.DaybookDraw, Z = root.DaybookScene, X = root.DaybookCrystal, R = root.DaybookTidy, A = root.DaybookPaper, K = root.DaybookCrop, VA = root.DaybookVault, doc = root.document;
  var $main, $side, $layer, $toast, $banner, $tip, $fab, $selbar, $unit;
  var state = { view: "day", day: "", pageId: "", litId: "", lq: "", lst: null, lby: "", lrev: false, ln: 0, jq: "", jkind: "", jtag: "", tag: "", week: "", jlimit: 60, bq: "", sq: "", fold: {}, calMonth: "", tables: {} };      // tables：每張表格現在怎麼排、找什麼（只在這次打開）
  var draft = { todo: "", note: "", noteKind: "log", listTodo: "", listWhen: "today", listDate: "", quick: "todo", quickText: "", notePics: [], quickPics: [], noteFiles: [], quickFiles: [], dump: "", week: "", edits: {} };      // 打的字會留在這台裝置（keepHalf）；edits：改到一半的日誌 { 哪一筆: { v 改的是哪一版, text } }，最多三筆
  var composingNow = false, waiting = false;       // 中文輸入法選字中：這時候同步進來的先不重畫，選完再畫
  var sel = null;                       // 多選中：{ 待辦的 id: 1 }；null = 沒有在選
  var lastToday = "";
  var scrolls = {};                     // 每一頁捲到哪（切去別頁再回來，還在原來的地方）
  var installer = null;                 // Android 的「安裝」：瀏覽器準備好了才有
  var opener = null;
  var editor = null;                    // 記事本編輯中的那一頁：{ id, timer, title, text }
  var reduced = T.still();

  // ------------------------------------------------------------ 小工具
  function add(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(el, x); }); return; }
    el.appendChild(typeof c === "string" ? doc.createTextNode(c) : c);
  }

  function h(tag, props) {
    var el = doc.createElement(tag);
    if (tag === "textarea" || tag === "input") { el.setAttribute("spellcheck", "false"); el.setAttribute("writingsuggestions", "false"); }      // 雲端拼字會把打的字送出去；新的瀏覽器不會從 <html> 繼承，要每一格關
    if (props) {
      for (var k in props) {
        var v = props[k];
        if (v === undefined || v === null || v === false) continue;
        if (k === "class") el.className = v;
        else if (k === "text") el.textContent = v;
        else if (k === "value") el.value = v;
        else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? "" : v);
      }
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }

  var ICONS = {
    day: ["c12,12,4", "M12 3v2", "M12 19v2", "M3 12h2", "M19 12h2", "M5.6 5.6L7 7", "M17 17l1.4 1.4", "M5.6 18.4L7 17", "M17 7l1.4-1.4"],
    todos: ["M4 7l2 2 3-4", "M4 16l2 2 3-4", "M13 7h7", "M13 16h7"],
    journal: ["M4 20l1.2-4.4L16 4.8a1.6 1.6 0 0 1 2.3 0l.9.9a1.6 1.6 0 0 1 0 2.3L8.4 18.8z", "M14 7l3 3"],
    play: ["M8 5l11 7-11 7z"],
    link: ["M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.400 1.400", "M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.400-1.400"],
    monthly: ["M5 6h14v14H5z", "M5 10h14", "M9 4v4", "M15 4v4", "M9 15l2 2 4-4"],
    tag: ["M4 5v6.6l8.4 8.4 7.6-7.6L11.6 4H5a1 1 0 0 0-1 1z", "c8.4,8.4,1.3"],
    life: ["M4 11l8-7 8 7v9H4z", "M10 20v-5h4v5"],
    work: ["M4 8h16v11H4z", "M9 8V5h6v3", "M4 13h16"],
    book: ["M5 5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0-2 2z", "M5 20a2 2 0 0 0 2 2h12v-4"],
    lit: ["M12 7v13", "M12 7c-1.500-1.600-4-2.200-8-2v13c4-.2 6.500.4 8 2", "M12 7c1.500-1.600 4-2.200 8-2v13c-4-.2-6.500.4-8 2"],
    gear: ["M4 7h9", "M19 7h1", "M4 17h3", "M13 17h7", "c16,7,2.4", "c10,17,2.4"],
    plus: ["M12 5v14", "M5 12h14"],
    cv: ["M4 6h8", "M8 12h10", "M13 18h7"],
    lock: ["M7 11V8a5 5 0 0 1 10 0v3", "M5 11h14v10H5z", "M12 15v2"],
    left: ["M15 5l-7 7 7 7"],
    right: ["M9 5l7 7-7 7"],
    down: ["M5 9l7 7 7-7"],
    up: ["M5 15l7-7 7 7"],
    cal: ["M4 6h16v14H4z", "M4 10h16", "M8 3v4", "M16 3v4"],
    pin: ["M9 4h6l-1 6 3 3H7l3-3z", "M12 13v7"],
    trash: ["M5 7h14", "M9 7V4h6v3", "M7 7l1 13h8l1-13"],
    repeat: ["M4 12a8 8 0 0 1 14-5", "M18 3v4h-4", "M20 12a8 8 0 0 1-14 5", "M6 21v-4h4"],
    search: ["c11,11,6", "M16 16l4 4"],
    check: ["M4 12l5 5L20 6"],
    close: ["M6 6l12 12", "M18 6L6 18"],
    photo: ["M4 7h4l2-3h4l2 3h4v12H4z", "c12,13,3.4"],
    picture: ["M4 5h16v14H4z", "c9,10,1.6", "M4 17l5-4 3.500 2.500L16 12l4 4"],
    clip: ["M8 12.5l6.4-6.4a3 3 0 0 1 4.2 4.2l-8.4 8.4a5 5 0 0 1-7-7l8-8"],
    folder: ["M3 6h6l2 2h10v11H3z"],
    clock: ["c12,13,8", "M12 8.500V13l3 2", "M9 2.500h6"],
    bell: ["M6 16V11a6 6 0 0 1 12 0v5l2 2H4z", "M10 21h4"],
    sample: ["M12 3l8 4.5v9L12 21l-8-4.5v-9z", "M12 3v18", "M4 7.5l16 9", "M20 7.5l-16 9"],
    grip: ["M5 9h14", "M5 15h14"],
    form: ["M6 3h12v18H6z", "M9 8h6", "M9 12h6", "M9 16h3"]
  };
  var SVG = "http://www.w3.org/2000/svg";

  function svg(name) {
    var s = doc.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("fill", "none");
    s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", "1.8");
    s.setAttribute("stroke-linecap", "round");
    s.setAttribute("stroke-linejoin", "round");
    s.setAttribute("aria-hidden", "true");
    (ICONS[name] || []).forEach(function (d) {
      var el;
      if (d.charAt(0) === "c") {
        var p = d.slice(1).split(",");
        el = doc.createElementNS(SVG, "circle");
        el.setAttribute("cx", p[0]); el.setAttribute("cy", p[1]); el.setAttribute("r", p[2]);
      } else {
        el = doc.createElementNS(SVG, "path");
        el.setAttribute("d", d);
      }
      s.appendChild(el);
    });
    return s;
  }

  function icon(name) { return h("span", { class: "ico" }, svg(name)); }

  function iconBtn(name, label, fn, extra) {
    return h("button", { class: "icon-btn" + (extra ? " " + extra : ""), type: "button", "aria-label": label, title: label, onclick: fn }, icon(name));
  }

  /** 上一個、下一個：兩顆一定在一起，窄的畫面換行也不拆開。 */
  function duo(a, prev, b, next) { return h("span", { class: "duo" }, iconBtn("left", a, prev), iconBtn("right", b, next)); }

  /** 讓一塊不是按鈕的東西可以點、也可以用鍵盤按（Enter／空白）。 */
  function tap(el, fn) {
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    el.addEventListener("click", fn);
    el.addEventListener("keydown", function (e) {
      if (e.target !== el) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(e); }
    });
    return el;
  }

  /** 一列可以點的（待辦、日誌、行程、樣品…）。螢幕朗讀唸的是裡面的字，所以不另外取名字。
   *  裡面還有別的可以按的（連結、照片、檔案）時，外面這一層不能也是按鈕，不然裡面的唸不到、按不到：改放一顆鍵盤移到才看得見的「修改」。 */
  function tapRow(el, fn, name) {
    if (!el.querySelector("a, button, input")) return tap(el, fn);
    el.addEventListener("click", fn);
    el.classList.add("with-open");
    el.insertBefore(openBtn(name || "修改", fn), el.firstChild);
    return el;
  }
  function openBtn(name, fn) { return h("button", { class: "row-open", type: "button", "aria-label": name, onclick: function (e) { e.stopPropagation(); fn(e); } }, svg("journal")); }      // 裡面不放字：選取、複製那一列時不會多出來

  function onApple() { return /iP(hone|ad|od)/.test(root.navigator.userAgent || "") || (root.navigator.platform === "MacIntel" && root.navigator.maxTouchPoints > 1); }      // iPhone、iPad（iPad 會說自己是 Mac）
  function composing(e) { return e.isComposing || e.keyCode === 229; }     // 中文輸入法還在選字

  function caretEnd(el) {
    try { var n = el.value.length; el.setSelectionRange(n, n); } catch (x) { /* 日期這類的框沒有游標 */ }
  }

  function grow(el) {
    var y = root.scrollY;
    el.style.height = "auto";
    el.style.height = Math.max(44, el.scrollHeight) + "px";
    if (y && root.scrollY !== y) root.scrollTo(0, y);            // 長的一頁：量高度的那一瞬間整頁變短，位置會跳掉
  }

  function go(hash) {
    if (root.location.hash !== hash) { root.location.hash = hash; return; }
    if (!state.pageId && !state.litId) route();                // 網址一樣也要重新算是哪一天、哪一週：開著過了半夜，「#/day」已經是新的一天
    render(false);
  }

  function goTag(tag) { go("#/tag/" + encodeURIComponent(tag)); }

  /** 到那一筆：切到它那一天、捲到它、亮一下（記事就打開那一頁）。date：會重複的行程是哪一次。hit：畫好以後要捲到哪裡（選擇器）。 */
  var hit = "";
  function goItem(it, date) {
    if (it.t === "page") { go("#/book/" + it.id); return; }
    date = date || it.date; hit = '.row[data-id="' + it.id + '"]';
    go(date === S.today() ? "#/day" : "#/day/" + date);
  }
  function showHit() {
    var el = hit && $main.querySelector(hit);
    hit = "";
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.classList.add("hit");
    root.setTimeout(function () { el.classList.remove("hit"); }, 2600);
  }

  /** 網址 → 可以點的連結（另外開；不預先連過去，所以沒有標題和縮圖）。 */
  function linkEl(url) {
    var i = C.linkInfo(url), a = h("a", { class: "link" + (i.video ? " video" : ""), href: url, target: "_blank", rel: "noopener noreferrer", title: url }, icon(i.video ? "play" : "link"), i.short + (i.video ? " 影片" : ""));
    a.addEventListener("click", function (e) { e.stopPropagation(); });
    return a;
  }

  var marking = "";                                            // 正在找的字：日誌那一頁畫結果時標起來
  function marked(text, q) { return C.marks(text, q).map(function (m) { return m.on ? h("mark", { text: m.t }) : m.t; }); }
  function rich(text) {
    return C.tagSplit(text).map(function (seg) {
      if (seg.url) return linkEl(seg.url);
      if (!seg.tag) return marking ? marked(seg.text, marking) : seg.text;
      var el = h("span", { class: "tag", text: seg.text });
      el.addEventListener("click", function (e) {
        e.stopPropagation();
        goTag(seg.tag);
      });
      return el;
    });
  }

  function save(items) { return S.save(items); }

  // ------------------------------------------------------------ 提示、小視窗
  var toastTimer = 0;
  function toast(msg, actionLabel, fn, stay) {
    root.clearTimeout(toastTimer);
    $toast.textContent = "";
    add($toast, h("span", { text: msg }));
    if (actionLabel) add($toast, h("button", { type: "button", text: actionLabel, onclick: function () { hideToast(); fn(); } }));
    $toast.hidden = false;
    toastTimer = root.setTimeout(hideToast, stay || (actionLabel ? 7000 : 3500));
  }
  function hideToast() { $toast.hidden = true; }

  function closeDialog() {
    if (!$layer.firstChild) return;
    $layer.textContent = "";
    if (alarm) { alarm = false; hideToast(); }                 // 倒數到了：視窗關掉以後下面那一塊看得到，不用說兩次
    doc.documentElement.classList.remove("in-dialog");
    doc.body.style.overflow = "";
    if (opener && opener.focus && doc.contains(opener)) opener.focus();
    opener = null;
  }

  /** build(dlg, api)：api.dirty() 標記改過了（改過以後點外面不會關掉，免得不小心丟掉打的字）。 */
  function openDialog(title, build) {
    var keepOpener = doc.activeElement;
    closeDialog();
    opener = keepOpener;
    var dirty = false;
    var dlg = h("div", { class: "dialog", role: "dialog", "aria-modal": "true", "aria-label": title }, h("div", { class: "grab", "aria-hidden": "true" }), h("h2", { text: title }));
    kept = null;
    build(dlg, { dirty: function () { dirty = true; }, keeps: function (fn) { kept = fn; } });
    changed = function () { return dirty; }; escAt = 0;
    var scrim = h("div", { class: "scrim" }, dlg);
    scrim.addEventListener("mousedown", function (e) { if (e.target === scrim && !dirty) closeDialog(); });
    T.pullClose(dlg, function () { return !dirty; }, function () { if (doc.contains(dlg)) closeDialog(); });   // 改過了就不能一拉就丟掉
    $layer.appendChild(scrim);
    doc.documentElement.classList.add("in-dialog");            // 提示移到最上面：不要蓋住小視窗下面那排按鈕
    doc.body.style.overflow = "hidden";
    var first = dlg.querySelector("[data-first]") || dlg.querySelector("textarea, input, button");
    if (first) first.focus();
    return dlg;
  }

  /** 手機往回滑、按「上一頁」的時候開著小視窗（v0.46.1）：先關掉它，頁面不動（以前連頁面一起退，改到一半的也不見了）。
   *  走過的網址都在 history.state 做了記號：換到有記號的 ＝ 往回走的，不是按了別的頁。→ true：已經處理，不用換頁。 */
  var shown = "";                                              // 畫面上這一頁的網址
  function rename(hash) {                                      // 做記號；給 hash 就順便換網址（新的一頁存好以後有了自己的編號）
    try { if (hash) root.history.replaceState({ seen: 1 }, "", hash); else root.history.replaceState({ seen: 1 }, ""); } catch (e) { /* 網址沒換也沒關係 */ }
    shown = root.location.hash || "#/day";
  }
  function walkedBack() {
    if (!root.history.state || !root.history.state.seen) { rename(); return false; }
    var peek = doc.querySelector(".peek, .art-peek"), draw = doc.querySelector(".draw");
    if (!peek && !draw && !$layer.firstChild) return false;
    try { root.history.pushState({ seen: 1 }, "", shown); } catch (e) { return false; }
    if (peek) peek.click(); else if (draw) toast("照片標註到一半：按「儲存」或「取消」才會離開"); else escDialog("再往回一次");
    return true;
  }

  /** Esc：改到一半的先說一聲，再按一次才關掉（以前一按就不見了）。改日誌的那一個，字會自己留著（kept：""｜"some" 只留得住字｜"all" 改的都留得住，不用問）。 */
  var changed = null, kept = null, escAt = 0;
  function escDialog(again) {
    var keep = kept ? kept() : "";
    if (changed() && keep !== "all" && Date.now() - escAt > 5000) { escAt = Date.now(); toast("還沒存。" + (again || "再按一次 Esc") + (keep ? "就關掉：打的字會留著，時間、照片這些改的就不要了" : "，這次改的就不要了"), "", null, 5000); return; }
    closeDialog();
    if (keep) toast("還沒存。改到一半的字先留著，再點開那一筆就會接著。"); else if (escAt) hideToast();
  }

  function confirmBox(title, say, yesLabel, yes) {
    openDialog(title, function (dlg) {
      add(dlg, h("p", { class: "say", text: say }));
      add(dlg, h("div", { class: "acts" },
        h("button", { class: "btn danger", type: "button", text: yesLabel, onclick: function () { closeDialog(); yes(); } }),
        h("span", { class: "grow" }),
        h("button", { class: "btn", type: "button", "data-first": true, text: "取消", onclick: closeDialog })));
    });
  }

  /** 刪掉以後可以「復原」：把刪掉前的那一版放回來（時間要比刪除那一筆新）。 */
  function removeWithUndo(item, what) {
    save([C.remove(item, S.ctx())]);
    toast("已刪除" + what + (item.t === "todo" && item.rep && !item.done ? "，以後也不會再出現" : item.t === "event" && calLeft(item, item.date) ? "。" + calLeft(item, item.date) : ""), "復原", function () { putBack(item); });
  }

  function putBack(item) {
    var back = C.edit(item, {}, S.ctx()), cur = S.map[item.id];
    if (back && cur && back.u <= cur.u) back.u = cur.u + 1;
    if (back && cur) back.b = C.verOf(cur);
    save([back]);
  }

  /** 往右滑：還沒到的排到明天；已經排在之後的改成今天。 */
  function moveTodo(it) {
    var today = S.today(), to = it.date > today ? today : C.addDays(today, 1);
    moveTo(it, to, to === today ? "已改到今天" : "已排到明天");
  }

  /** 搬到哪一天（可以復原）。每週重複的只搬這一次，下一次照舊（core.moveTodo）。 */
  function moveTo(it, date, said) {
    if (!date && it.rep) { toast("會重複的要有日期。先打開它把「重複」拿掉。"); return false; }
    var made = C.moveTodo(S.map, it.id, date, S.ctx());
    if (!made.length) return false;
    saveMany(made, (said || (date ? "搬到" + C.fmtRel(date, S.today()) : "改成沒排日期")) + (made.length > 1 ? "，只搬這一次；下次還是" + C.fmtRel(made[1].date, S.today()) : ""));
    return true;
  }

  /** 重複的這次跳過：不算做完，排到下一次（可以復原）。 */
  function skipOnce(it) {
    var made = C.skipTodo(S.map, it.id, S.ctx());
    if (made.length) saveMany(made, "這次跳過，下次是" + C.fmtRel(made[0].date, S.today()));
  }

  /** 釘成「今天最重要」：一天最多三件還沒做的；明天自己就沒有了。 */
  var TOPS = 3;
  function toggleTop(it) {
    var today = S.today(), on = it.top === today;
    if (!on && C.topOf(C.dayTodos(S.items(), today, today), today).length >= TOPS) { toast("最重要的最多三件。先拿掉一件，或做完一件。"); return; }
    T.tick();
    save([C.edit(it, { top: on ? "" : today }, S.ctx())]);
  }

  /** 一次改好幾項，可以一次復原。 */
  function saveMany(changes, said) {
    var before = changes.map(function (c) { return S.map[c.id]; });
    save(changes);
    toast(said, "復原", function () {
      save(changes.map(function (c, i) {
        var was = before[i], cur = S.map[c.id], back;
        if (!was || was.x) return cur && !cur.x ? C.remove(cur, S.ctx()) : null;
        back = C.edit(was, {}, S.ctx());
        if (cur && back.u <= cur.u) back.u = cur.u + 1;
        if (cur) back.b = C.verOf(cur);
        return back;
      }));
    });
  }

  // ------------------------------------------------------------ 兩台裝置同時改過：兩版並排，選一版或合在一起
  function twinBtn(it) {
    var now = it.of ? S.map[it.of] : null;
    if (!now || now.x || now.t !== it.t) return null;
    return h("button", { class: "btn small twin", type: "button", text: "比較兩版", onclick: function (e) { e.stopPropagation(); openTwins(it.id); } });
  }

  function openTwins(id) {
    var copy = S.map[id], now = copy && !copy.x ? S.map[copy.of] : null;
    if (!now || now.x) return;
    var page = copy.t === "page", a = page ? now.title : "", b = page ? C.dropMark(copy.title) : "", at = page ? now.text : now.text, bt = page ? copy.text : C.dropMark(copy.text);
    function done(how, text, said) {
      var list = C.settle(copy, now, how, text, S.ctx());
      if (!list.length) { toast("內容不能是空的"); return; }
      closeDialog();
      if (S.map[id] !== copy || S.map[now.id] !== now) { toast("這一項剛剛又改過了，請再比較一次"); return; }
      saveMany(list, said);
    }
    function pane(name, it, title, side, other) {
      var lines = C.diffLines(at, bt).filter(function (d) { return d.k !== other; });
      return h("div", { class: "one-side" }, h("h3", { text: name }), h("p", { class: "say small", text: C.fmtRel(C.ymd(new Date(side === "a" ? it.u : it.c)), S.today()) + (it.pics ? "　" + it.pics.length + " 張照片" : "") + (it.files ? "　" + it.files.length + " 個檔案" : "") }),
        h("div", { class: "lines" }, page && title ? h("p", { class: a !== b ? "diff" : "", text: title }) : null, lines.map(function (d) { return h("p", { class: d.k === "same" ? "" : "diff", text: d.text || "\u00a0" }); }), capsRow(it)));
    }
    openDialog("這一項在兩台裝置同時改過", function (dlg, api) {
      dlg.classList.add("wide");
      var acts = h("div", { class: "acts" }), box = h("div");
      add(dlg, [h("p", { class: "say", text: "有底色的是兩版不一樣的地方。選了以後還可以復原。" }),
        h("div", { class: "sides" }, pane("現在這一版", now, a, "a", "b"), pane("另一版", copy, b, "b", "a")), box, acts]);
      function choose() {
        acts.textContent = box.textContent = "";
        add(acts, [h("button", { class: "btn", type: "button", "data-first": true, text: "留現在這一版", onclick: function () { done("now", "", "留下現在這一版"); } }),
          h("button", { class: "btn", type: "button", text: "換成另一版", onclick: function () { done("copy", "", "換成另一版了"); } }),
          h("button", { class: "btn primary", type: "button", text: "合在一起", onclick: merge }), h("span", { class: "grow" }),
          h("button", { class: "btn", type: "button", text: "兩個都留", onclick: function () { done("both", "", "兩個都留著"); } })]);
      }
      function merge() {
        acts.textContent = "";
        var ta = h("textarea", { class: "box-input", rows: "6", "aria-label": "合在一起的內容", value: C.mergeText(copy.t, at, bt) });
        ta.addEventListener("input", api.dirty);
        add(box, [h("label", { class: "lab", text: "兩版不一樣的都放進來了，改成你要的" }), ta]);
        add(acts, [h("button", { class: "btn primary", type: "button", text: "存成一項", onclick: function () { done("merge", ta.value, "合成一項了"); } }), h("button", { class: "btn", type: "button", text: "回去選", onclick: choose })]);
        grow(ta); ta.focus();
      }
      choose();
    });
  }

  // ------------------------------------------------------------ 多選待辦（長按一項，或待辦頁的「選取」）
  function pickMode(id) { sel = {}; if (id) sel[id] = 1; hideToast(); render(true); }
  function pickEnd() { if (sel) { sel = null; render(true); } }
  function picked() { return Object.keys(sel || {}).map(function (id) { return S.map[id]; }).filter(function (it) { return it && !it.x; }); }

  function renderSel() {
    $selbar.textContent = "";
    $selbar.hidden = !sel;
    doc.documentElement.classList.toggle("selecting", !!sel);
    if (!sel) return;
    var list = picked(), n = list.length, open = list.filter(function (it) { return !it.done; });
    function act(name, off, fn, extra) { return h("button", { class: "btn small" + (extra || ""), type: "button", disabled: off, text: name, onclick: fn }); }
    add($selbar, [h("span", { class: "n", text: n ? "選了 " + n + " 項" : "點要選的待辦" }),
      act("完成", !open.length, function () {
        var out = [];
        open.forEach(function (it) { out = out.concat(C.toggleTodo(S.map, it.id, S.ctx())); });
        sel = null; T.tick(); saveMany(out, "完成了 " + open.length + " 項");
      }),
      act("改日期", !n, function () { moveMany(list); }),
      act("刪除", !n, function () { sel = null; saveMany(list.map(function (it) { return C.remove(it, S.ctx()); }), "已刪除 " + n + " 項"); }, " danger"),
      iconBtn("close", "不選了", pickEnd)]);
  }

  function moveMany(list) {
    var date = S.today();
    openDialog("把 " + list.length + " 項改到哪一天", function (dlg) {
      add(dlg, [whenChips(function () { return date; }, function (v) { date = v; }, null),
        h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", "data-first": true, text: "改日期", onclick: function () {
          closeDialog();
          sel = null;
          var made = [], skip = 0;
          list.forEach(function (it) { if (!date && it.rep) skip++; else made = made.concat(it.done ? [C.edit(it, { date: date }, S.ctx())] : C.moveTodo(S.map, it.id, date, S.ctx())); });
          if (!made.length) { render(true); toast(skip ? "會重複的要有日期，沒有改。" : "本來就在那一天。"); return; }
          saveMany(made, "已把 " + list.length + " 項改到" + (date ? C.fmtRel(date, S.today()) : "沒排日期"));
        } }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
    });
  }

  // ------------------------------------------------------------ 待辦
  function toggle(id, rowEl) {
    var changes = C.toggleTodo(S.map, id, S.ctx());
    if (!changes.length) return;
    T.tick();
    var today = S.today(), was = C.dayTodos(S.items(), today, today), left = was.open.concat(was.late);
    if (left.length === 1 && left[0].id === id && was.done.length) root.setTimeout(function () { burst(); toast("今天的都做完了！"); }, reduced ? 0 : 260);
    if (rowEl && !reduced) {                                  // 先讓勾畫出來，再重畫整頁
      if (rowEl.getAttribute("data-busy")) return;
      rowEl.setAttribute("data-busy", "1");
      rowEl.classList.toggle("done");
      root.setTimeout(function () { save(changes); }, 240);
    } else save(changes);
  }

  /** 今天的全部做完：撒一把小紙片（只動 transform，一秒後拿掉；關掉動態效果的人看不到）。 */
  function burst() {
    if (reduced || doc.querySelector(".burst")) return;
    var box = h("div", { class: "burst", "aria-hidden": "true" });
    for (var i = 0; i < 26; i++) {
      var p = h("i"), a = (i / 26) * Math.PI * 2, far = 90 + (i * 37) % 110;
      p.style.setProperty("--x", Math.round(Math.cos(a) * far) + "px");
      p.style.setProperty("--y", Math.round(Math.sin(a) * far - 60) + "px");
      p.style.setProperty("--r", (i * 97) % 360 + "deg");
      p.className = "c" + i % 4;
      box.appendChild(p);
    }
    doc.body.appendChild(box);
    root.setTimeout(function () { box.remove(); }, 1100);
  }

  // ------------------------------------------------------------ 頁首的晶體（v0.44.0；形狀由 crystal.js 算，顏色跟著外觀）
  var cryN = 0;
  function crystal(list, w, hgt, cls) {
    var s = doc.createElementNS(SVG, "svg"), id = "cg" + (++cryN), g = doc.createElementNS(SVG, "linearGradient"), defs = doc.createElementNS(SVG, "defs");
    function set(el, o) { for (var k in o) el.setAttribute(k, o[k]); return el; }
    set(s, { viewBox: "0 0 " + w + " " + hgt, "aria-hidden": "true", "class": "cry" + (cls ? " " + cls : ""), preserveAspectRatio: cls ? "xMidYMid meet" : "xMaxYMid slice" });         // 封面、小圖：整塊都要看得到
    set(g, { id: id, gradientUnits: "userSpaceOnUse", x1: w > 200 ? w * .4 : 0, y1: 0, x2: w, y2: hgt });
    ["a", "b"].forEach(function (c, i) { g.appendChild(set(doc.createElementNS(SVG, "stop"), { offset: i, "class": "cg-" + c })); });
    defs.appendChild(g); s.appendChild(defs);
    list.forEach(function (x) {
      var p = set(doc.createElementNS(SVG, "path"), { d: x.d, opacity: x.o, "class": (x.s ? "cs-" : "cf-") + x.c + " ck" + x.k });
      if (x.s) p.setAttribute("stroke-width", x.w);
      if (x.c === "g" && cls !== "flat") p.style.setProperty(x.s ? "stroke" : "fill", "url(#" + id + ")");      // 要用 style：寫成屬性會被樣式表的顏色蓋掉
      s.appendChild(p);
    });
    return s;
  }
  /** 頁首放一塊晶體：make() 回傳形狀。點一下說它代表什麼；設定可以關掉。 */
  function dress(head, make, say) {
    if (S.getPref("art", "") === "0") return head;
    head.classList.add("has-art");
    head.insertBefore(h("button", { class: "head-art", type: "button", tabindex: "-1", "aria-label": say, title: say, onclick: function () { toast(say, "", null, 6000); } }, crystal(make(), 420, 150)), head.firstChild);
    return head;
  }
  /** 這一週每天幾項：還沒做的（含之後的重複）、做完的。 */
  function weekWave(w, today) {
    var now = -1, days = w.days.map(function (d, i) { if (d.date === today) now = i; return { n: d.open.length + d.soon.length + d.events.length, done: d.done }; });
    return X.wave(days, now, 420, 150, root.innerWidth < 760);
  }

  function checkBox(it, row) {
    var b = h("button", { class: "check", type: "button", role: "checkbox", "aria-checked": it.done ? "true" : "false",
                          "aria-label": (it.done ? "取消完成：" : "完成：") + it.text },
              h("span", { class: "box" }, svg("check")));
    b.addEventListener("click", function () { toggle(it.id, row()); });
    return b;
  }

  /** o.date：寫出排在哪天；o.doneOn：寫出哪天做完。逾期的一律寫延了幾天。 */
  function todoRow(it, o) {
    o = o || {};
    var today = S.today(), meta = [];
    if (!it.done && it.date && it.date < today) {
      meta.push(h("span", { class: "late", text: C.fmtShort(it.date) + "　延 " + C.diffDays(it.date, today) + " 天" }));
    } else if (o.date && it.date && !it.done) meta.push(h("span", { text: C.fmtRel(it.date, today) }));
    if (o.doneOn && it.done && it.doneOn) meta.push(h("span", { text: C.fmtRel(it.doneOn, today) + "做完" }));
    if (it.at && !it.done) meta.push(h("span", { class: "rep" }, icon("bell"), it.at));
    if (it.rep) meta.push(h("span", { class: "rep" }, icon("repeat"), it.rep === "month" ? dayName(it) : C.repText(it)));
    if (it.fix && it.fix.amt) meta.push(h("span", { text: C.fmtAmt(it.fix.amt) + " 元" }));
    if (it.fix && it.fix.auto) meta.push(h("span", { class: "kind lit", text: "自動扣款" }));
    var row;
    if (sel) {
      row = h("div", { class: "row todo pick-me" + (it.done ? " done" : "") + (sel[it.id] ? " picked" : ""), "data-id": it.id },
        h("span", { class: "check" }, h("span", { class: "dot-box" }, sel[it.id] ? svg("check") : null)),
        h("div", { class: "body" }, h("div", { class: "text", text: it.text }), meta.length ? h("div", { class: "meta" }, meta) : null));
      row.setAttribute("aria-pressed", sel[it.id] ? "true" : "false");
      return tap(row, function () { if (sel[it.id]) delete sel[it.id]; else sel[it.id] = 1; render(true); });
    }
    var body = tapRow(h("div", { class: "body" },
                     h("div", { class: "text" }, rich(it.text)), meta.length ? h("div", { class: "meta" }, meta) : null, twinBtn(it)),
                   function () { openTodo(it.id); });
    var topped = it.top === today;
    row = h("div", { class: "row todo" + (it.done ? " done" : "") + (it.id === fresh ? " fresh" : ""), "data-id": it.id }, checkBox(it, function () { return row; }), body,
      o.top && !it.done ? h("button", { class: "icon-btn pin-top" + (topped ? " on" : ""), type: "button", "data-top": it.id, "aria-pressed": topped ? "true" : "false", title: topped ? "不放最上面了" : "今天最重要", "aria-label": (topped ? "不放最上面了：" : "放到今天最重要：") + it.text,
        onclick: function (e) { e.stopPropagation(); toggleTop(it); } }, svg("pin")) : null);
    if (T.coarse()) {
      T.hold(row, function () { pickMode(it.id); });
      T.swipe(row, { left: { label: "刪除", cls: "del", run: function () { removeWithUndo(it, "這項待辦"); } },
                     right: it.done ? null : { label: it.date > today ? "今天" : "明天", cls: "move", run: function () { moveTodo(it); } } });
    }
    return row;
  }

  function whenChips(get, set, api) {
    var today = S.today();
    var wrap = h("div", { class: "row-line" });
    var dateInput = h("input", { class: "pick", type: "date", "aria-label": "選日期", value: get() || "" });
    function paint() {
      wrap.textContent = "";
      var cur = get();
      [["今天", today], ["明天", C.addDays(today, 1)], ["沒排日期", ""]].forEach(function (p) {
        add(wrap, h("button", { class: "chip", type: "button", "aria-pressed": cur === p[1] ? "true" : "false", text: p[0],
                                onclick: function () { set(p[1]); dateInput.value = p[1]; if (api) api.dirty(); paint(); } }));
      });
      add(wrap, dateInput);
    }
    wrap.show = function () { dateInput.value = get() || ""; paint(); };
    dateInput.addEventListener("change", function () {
      if (C.isYmd(dateInput.value) || dateInput.value === "") { set(dateInput.value); if (api) api.dirty(); paint(); }
    });
    paint();
    return wrap;
  }

  function openTodo(id) {
    var it = S.map[id];
    if (!it || it.x) return;
    if (it.rep === "month") { openFixed(it); return; }
    var f = { text: it.text, date: it.date, rep: it.rep, at: it.at || "", wd: it.wd || "", ev: it.ev === 2, cd: it.cd };
    openDialog("修改待辦", function (dlg, api) {
      var ta = h("textarea", { class: "box-input", rows: "2", "data-first": true, "aria-label": "待辦內容", value: f.text });
      ta.addEventListener("input", function () { f.text = ta.value; api.dirty(); });
      var rep = repBox(f, api.dirty);
      var err = h("p", { class: "say", hidden: true, text: "待辦不能是空的。要拿掉請按「刪除」。" });
      var at = remindRow(function () { return f.at; }, function (v) { f.at = v; api.dirty(); line.paint(); }, function () { return !!f.date; }), line = dayStrip(function () { return { id: it.id, date: f.date, at: f.at }; });
      var togo = togoChip(function () { return f.cd; }, function (v) { f.cd = v; api.dirty(); }, function () { return !!f.date && !it.done; });
      add(dlg, [ta, err,
        h("label", { class: "lab", text: "哪一天" }),
        whenChips(function () { return f.date; }, function (v) { f.date = v; if (!v) f.rep = ""; rep.paint(); at.paint(); line.paint(); togo.show(); }, api),
        at.el, line.el,
        h("label", { class: "lab", text: "重複（做完以後自動排下一次）" }), rep.el, togo,
        h("div", { class: "acts" },
          h("button", { class: "btn primary", type: "button", text: "儲存", onclick: function () {
            var next = C.edit(it, { text: f.text, date: f.date, rep: f.date ? f.rep : "", wd: f.wd, ev: f.ev ? 2 : undefined, at: f.date ? f.at : "", cd: f.cd }, S.ctx());
            if (!next) { err.hidden = false; ta.focus(); return; }
            closeDialog();
            save([next]);
          } }),
          h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }),
          h("span", { class: "grow" }),
          it.rep && !it.done ? h("button", { class: "btn", type: "button", "data-skip": "1", text: "這次跳過", onclick: function () { closeDialog(); skipOnce(S.map[id]); } }) : null,
          h("button", { class: "btn danger", type: "button", text: it.rep && !it.done ? "以後不用了" : "刪除", onclick: function () { closeDialog(); removeWithUndo(it, "這項待辦"); } }))]);
    });
  }

  /** 重複那一塊（待辦、行程共用）：不重複、每天、每週、每月；每週可以選好幾天、每兩週。f = { date, rep, wd, ev 是不是每兩週, till }；changed()：改過了。 */
  function repBox(f, changed) {
    var chips = h("div", { class: "chips", role: "group", "aria-label": "重複" }), week = h("div", { class: "week-box" });
    function dow(d) { return String(C.parseYmd(d).getDay() || 7); }
    function set(k, v) {
      f[k] = v; paint(); changed();
      var el = chips.querySelector('[aria-pressed="true"]');
      if (k === "rep" && el && doc.activeElement === doc.body) el.focus();                          // 重畫以後游標還在這裡（鍵盤）
    }
    function say(d) { return C.fmtShort(d) + "（" + C.weekday(d) + "）"; }
    function paint() {
      chips.textContent = ""; week.textContent = "";
      C.REPS.forEach(function (r) {
        add(chips, h("button", { class: "chip", type: "button", "data-rep": r.id || "no", disabled: !f.date && r.id !== "", "aria-pressed": (f.date ? f.rep : "") === r.id ? "true" : "false", text: r.name, onclick: function () { set("rep", r.id); } }));
      });
      if (!f.date || !f.rep || f.rep === "day") return;
      if (f.rep === "week") {
        var on = f.wd || dow(f.date);
        add(week, [h("div", { class: "days", role: "group", "aria-label": "每週哪幾天" }, "一二三四五六日".split("").map(function (name, i) {
          var c = String(i + 1), has = on.indexOf(c) >= 0, next = has ? on.replace(c, "") : on + c;
          return h("button", { class: "chip day", type: "button", "data-wd": c, "aria-label": "星期" + name, "aria-pressed": has ? "true" : "false", text: name, onclick: function () { if (next) set("wd", next.split("").sort().join("")); } });      // 至少留一天
        })), segBox("每週還是隔週", [["1", "每一週"], ["2", "每兩週"]], f.ev ? "2" : "1", function (v) { set("ev", v === "2"); }, "data-ev")]);
      }
      var then = C.eventDays({ date: f.date, rep: f.rep, wd: f.wd, ev: f.ev ? 2 : undefined, till: f.till }, C.addDays(f.date, 1), C.addDays(f.date, f.rep === "month" ? 100 : 70), 3);
      add(week, h("p", { class: "say small", "data-then": "1" }, "這次 ", h("span", { class: "nb", text: say(f.date) }), then.length ? "，接下來 " : "，之後就沒有了", then.map(function (d, i) { return h("span", { class: "nb", text: say(d) + (i < then.length - 1 ? "、" : then.length > 2 ? "…" : "") }); })));
    }
    paint();
    return { el: [chips, week], paint: paint };
  }
  /** 怎麼重複，一句話：「每天」「每週四」「每週一、三」「每兩週四」「每月 15 日」。 */
  function repSay(it) { return it.rep === "month" ? dayName(it) : it.rep === "week" && !it.wd && !it.ev ? "每週" + C.weekday(it.date) : C.repText(it); }

  /** 提醒時間那一列。手機的網站 App 沒有推播伺服器就跳不出通知，所以講明白是誰會提醒。 */
  function remindRow(get, set, dated) {
    var t = h("input", { class: "pick", type: "time", "aria-label": "提醒時間", value: get() }), who = remindSay();
    var off = h("button", { class: "btn small", type: "button", text: "不用提醒", onclick: function () { t.value = ""; set(""); paint(); } });
    function paint() {
      t.disabled = !dated();
      off.hidden = !get();
      who.paint(!dated() ? "先選好哪一天，才能設提醒。" : "", dated() && !!get());
    }
    t.addEventListener("change", function () { set(C.isHm(t.value) ? t.value : ""); paint(); });
    paint();
    return { el: h("div", null, h("label", { class: "lab", text: "提醒" }), h("div", { class: "row-line" }, t, off, who.keep), who.say), paint: paint };
  }

  /** 到時間是誰會說：電腦的通知、或畫面開著時自己說。on 才寫；need 是還缺什麼。 */
  function remindSay() {
    var say = h("p", { class: "say small" }), keep = h("div");
    function paint(need, on) {
      keep.textContent = "";
      say.textContent = need || (!on ? "" : S.mode !== "pc" ? (Y.paired ? "到時間由電腦跳通知；手機開著 Daybook 時也會說。" : "Daybook 開著的時候會說。要跳通知需要電腦版。")
        : S.info.stay ? "到時間會跳 Windows 通知。" : "Daybook 開著的時候會說。");
      if (S.mode === "pc" && on && !S.info.stay && S.info.canStay) {
        add(keep, h("button", { class: "btn small", type: "button", text: "關掉視窗也要提醒", onclick: function () {
          S.pc.background(true).then(function () { toast("好了：Daybook 會留在右下角，到時間跳通知"); paint(need, on); }).catch(function () { toast("沒有設定成功"); });
        } }));
      }
    }
    return { say: say, keep: keep, paint: paint };
  }

  /** 行程提早多久提醒（v0.45.0）。get() 是現在的行程樣子（沒寫時間就整列不出現）；set(分鐘)。 */
  var LEADS = [[0, "準時"], [10, "早 10 分鐘"], [60, "早 1 小時"], [-1, "不用提醒"]];
  function leadName(n) { return LEADS.filter(function (x) { return x[0] === n; })[0][1]; }
  function leadRow(get, set) {
    var chips = h("div", { class: "chips", role: "group", "aria-label": "提醒" }), who = remindSay(), el = h("div", { class: "lead-row" }, h("label", { class: "lab", text: "提醒" }), chips, h("div", { class: "row-line" }, who.keep), who.say);
    function paint() {
      var now = C.leadOf({ t: "event", at: get().at, rem: get().rem });
      el.hidden = !get().at;
      chips.textContent = "";
      LEADS.forEach(function (x) { add(chips, h("button", { class: "chip", type: "button", "data-lead": String(x[0]), "aria-pressed": now === x[0] ? "true" : "false", text: x[1], onclick: function () { set(x[0]); paint(); } })); });
      who.paint("", !!get().at && now >= 0);
    }
    paint();
    return { el: el, paint: paint };
  }

  var told = null;                                             // 說過的 { id: 哪一天幾點 }；手機記在這台裝置（一小時內開好幾次，不要每次都說）
  function toldOf() {
    if (!told) try { told = JSON.parse(S.getPref("told", "") || "{}") || {}; } catch (e) { told = {}; }
    return told;
  }
  function remindHere() {                                      // 畫面開著時自己說（電腦在背景跑的話，由右下角的通知說）
    if (S.mode === "pc" && S.info.stay) return;
    var today = S.today(), now = new Date(), hm = C.hm(now), list = [];
    function due(it, date, left, mark) { if (toldOf()[it.id] !== mark) list.push({ it: it, date: date, left: left, mark: mark }); }
    S.items().forEach(function (it) { if (it.t === "todo" && it.at && !it.done && it.date === today && it.at <= hm && C.diffMin(it.at, hm) < 60) due(it, today, null, today + it.at); });
    C.eventsDue(S.items(), now).forEach(function (x) { due(x.it, x.date, x.left, x.date + x.it.at + x.it.rem); });
    if (!list.length) return;
    list.forEach(function (x) { told[x.it.id] = x.mark; });
    if (S.mode !== "pc") {
      Object.keys(told).forEach(function (k) { if (String(told[k]).slice(0, 10) < today) delete told[k]; });
      S.setPref("told", JSON.stringify(told));
    }
    var one = list[0], say = one.it.text.slice(0, 60) + (one.left === null ? "" : "　" + one.it.at + (one.left > 0 ? "，還有 " + (one.left === 60 ? "1 小時" : one.left + " 分鐘") : "，開始了"));
    toast("提醒　" + (list.length > 1 ? "有 " + list.length + " 項到時間了：" : "") + say, "知道了", function () { if (state.view === "day" && !$layer.firstChild) goItem(one.it, one.date); }, 300000);           // 人可能不在螢幕前：留 5 分鐘。在別頁、小視窗裡按「知道了」只收起來：正在照步驟做、改到一半的不能被帶走（v0.46.1）
  }

  function hmNow() { return C.hm(new Date()); }                  // 「30 分鐘後 關火」要知道現在幾點
  function addTodo(text, date) {
    var got = C.readTodoOn(text, S.today(), date, hmNow()), it = C.makeTodo(got ? { text: got.text, date: got.date, at: got.at, rep: got.rep, wd: got.wd, ev: got.ev, fix: got.fix } : { text: text, date: date }, S.ctx());
    if (!it) return false;
    fresh = it.id;
    save([it]);
    if (got) sayWhen(it, text, date);
    return true;
  }
  var fresh = "";                                              // 剛加的那一項：畫出來時滑進來一次

  /** 看懂了「明天下午 3 點…」：說排在什麼時候，不對的話一按就照原本打的字。 */
  function sayWhen(it, text, date) {
    toast((it.rep ? (it.rep === "month" ? dayName(it) : C.repText(it)) + "　" : "") + (it.rep === "day" ? "" : C.fmtRel(it.date, S.today())) + (it.at ? " " + it.at : "") + "　" + it.text.slice(0, 24), "照我打的字", function () {
      var back = C.edit(S.map[it.id] || it, { text: text, date: date, at: "", rep: "" }, S.ctx());
      if (back) save([back]);
    });
  }

  // ------------------------------------------------------------ 照片
  var thumbs = {};                                             // 縮圖的網址（blob:），重畫時不用再讀一次

  function thumb(id, label, fn) {
    var img = h("img", { alt: label, width: "72", height: "72", decoding: "async" });
    var b = h("button", { class: "thumb", type: "button", "aria-label": label, onclick: function (e) { e.stopPropagation(); fn(); } }, img);
    if (thumbs[id]) img.src = thumbs[id];
    else S.pic(id, true).then(function (blob) {
      if (!blob) { b.classList.add("gone"); b.textContent = "照片還沒同步到"; return; }
      img.src = thumbs[id] || (thumbs[id] = root.URL.createObjectURL(blob));
    }).catch(function () { b.classList.add("gone"); b.textContent = "讀不出來"; });
    return b;
  }

  function capsRow(it) {                                       // 日誌、記事的照片下面：寫過的說明
    var said = (it.pics || []).map(function (p) { return (it.caps || {})[p]; }).filter(Boolean);
    return said.length ? h("p", { class: "caps" }, marking ? marked(said.join("；"), marking) : said.join("；")) : null;
  }

  function openPhotos(ids, at, noteId) {
    openDialog("照片", function (dlg) {
      var cap = h("input", { class: "box-input cap", type: "text", maxlength: String(C.MAX.cap), placeholder: "加一句說明（簡報、PDF 會印在照片下面）", "aria-label": "照片說明", enterkeyhint: "done" }), wait = 0;
      var whose = Array.isArray(noteId) ? h("button", { class: "photo-from", type: "button", onclick: function () { var o = owner(at); if (o) { closeDialog(); goItem(o); } } }) : null;      // 照片牆、樣品頁：這張是哪一筆的，按了就過去
      function owner(i) { var o = S.map[Array.isArray(noteId) ? noteId[i] : noteId]; return o && !o.x && (o.pics || []).indexOf(ids[i]) >= 0 ? o : null; }
      function keepCap() {                                     // 停一下、換張、離開輸入框、關掉時存
        root.clearTimeout(wait); wait = 0;
        var o = owner(at), id = ids[at], caps = {}, k;
        if (!o || cap.hidden || ((o.caps || {})[id] || "") === cap.value.replace(/\s+/g, " ").trim()) return;
        for (k in o.caps || {}) caps[k] = o.caps[k];
        caps[id] = cap.value;
        save([C.edit(o, { caps: caps }, S.ctx())]);
      }
      cap.addEventListener("input", function () { root.clearTimeout(wait); wait = root.setTimeout(keepCap, 500); });
      cap.addEventListener("blur", keepCap);
      cap.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); keepCap(); cap.blur(); } });
      var many = ids.length > 1, img = h("img", { class: "photo", alt: "" }), n = h("span", { class: "n" }), url = "", now = null;
      function show(i) {
        if (wait) keepCap();
        at = (i + ids.length) % ids.length;
        var id = ids[at], mine = owner(at);
        cap.hidden = !mine;
        if (whose) { whose.hidden = !mine; if (mine) whose.textContent = (mine.t === "page" ? "記事本　" + (mine.title || "沒有標題") : C.fmtRel(mine.date, S.today()) + " " + (mine.time || "") + "　" + cut(C.plain(mine.text).trim().split("\n")[0] || "（只有照片）", 40)); }
        cap.value = mine ? (mine.caps || {})[id] || "" : "";
        n.textContent = ids.length > 1 ? (at + 1) + " / " + ids.length : "";
        img.alt = "照片 " + (at + 1);
        img.classList.remove("small");
        S.pic(id, false, true).then(function (b) {              // 手機沒有原圖：先給看縮圖，同時向電腦拿
          if (b || S.mode === "pc" || S.demo) return b;
          return S.pic(id, true).then(function (t) {
            if (!t || id !== ids[at]) return null;
            if (url) root.URL.revokeObjectURL(url);
            now = null; img.src = url = root.URL.createObjectURL(t); img.classList.add("small");
            n.textContent = "正在從電腦拿原圖…";
            return S.pic(id).then(null, function () { return null; }).then(function (full) { if (!full && id === ids[at]) n.textContent = "這是縮圖。原圖在電腦上，連上電腦再點開就看得到"; return full || false; });
          });
        }).then(function (blob) {
          if (id !== ids[at] || blob === false) return;
          if (blob) { F.touch(id, "pic"); img.classList.remove("small"); if (!/ \/ /.test(n.textContent)) n.textContent = many ? (at + 1) + " / " + ids.length : ""; }
          if (url) root.URL.revokeObjectURL(url);
          now = blob; url = blob ? root.URL.createObjectURL(blob) : "";
          if (url) img.src = url; else { img.removeAttribute("src"); n.textContent = "照片還沒同步到這台裝置"; }
        }).catch(function () { n.textContent = "這張讀不出來"; });
      }
      dlg.classList.add("viewer");
      add(dlg, [img, whose, cap, h("div", { class: "acts" },
        many ? iconBtn("left", "上一張", function () { show(at - 1); }) : null, many ? iconBtn("right", "下一張", function () { show(at + 1); }) : null, n,
        h("span", { class: "grow" }),
        noteId ? h("button", { class: "btn", type: "button", text: "標註", onclick: function () { if (now) drawOn(Array.isArray(noteId) ? noteId[at] : noteId, ids[at], now); } }) : null,
        h("button", { class: "btn", type: "button", text: "存成檔案", onclick: function () { if (now) giveFile("daybook-photo-" + ids[at].slice(0, 6) + ".jpg", now, "image/jpeg"); } }),
        h("button", { class: "btn", type: "button", "data-first": true, text: "關閉", onclick: closeDialog }))]);
      if (many) {
        T.flick(img, function () { show(at - 1); }, function () { show(at + 1); });
        dlg.addEventListener("keydown", function (e) { if (e.target === cap) return; if (e.key === "ArrowLeft") show(at - 1); else if (e.key === "ArrowRight") show(at + 1); });
      }
      show(at);
    });
  }

  /** 在照片上標註：存成新的一張，排在原圖後面（原圖留著）。 */
  function drawOn(noteId, picId, blob) {
    var n = S.map[noteId];
    if (!n || n.x) return;
    if ((n.pics || []).length >= C.MAX.pics) { toast("這裡已經有 " + C.MAX.pics + " 張照片了，先拿掉一張再標註"); return; }
    D.open(blob, function (made) {
      P.shrink(made).then(function (pic) {
        var cur = S.map[noteId], pics;
        if (!cur || cur.x) return null;
        S.holdPic(pic);
        pics = (cur.pics || []).slice();
        pics.splice(pics.indexOf(picId) + 1, 0, pic.id);
        var caps = {}, k;
        for (k in cur.caps || {}) caps[k] = cur.caps[k];
        if (caps[picId]) caps[pic.id] = caps[picId];
        return saveNote(C.edit(cur, { pics: pics, caps: caps }, S.ctx())).then(function () { closeDialog(); toast("標註存成新的一張，原圖還在"); });
      }).catch(function () { toast("標註沒有存成功，再試一次"); });
    });
  }

  /** 寫日誌時的照片：strip 是已經選好的那一排，button 是相機鈕；ta 裡貼上圖片也收。 */
  function picBox(get, set, ta, savedId) {
    var strip = h("div", { class: "thumbs" });
    var input = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, "aria-label": "選照片" });
    function paint() {
      strip.textContent = "";
      strip.hidden = !get().length;
      get().forEach(function (id, i) {
        add(strip, h("span", { class: "held" }, thumb(id, "照片 " + (i + 1), function () { if (savedId && savedId()) openPhotos(get(), i, savedId()); else openPhotos2(id); }),
          h("button", { class: "drop", type: "button", "aria-label": "拿掉照片 " + (i + 1), onclick: function () { set(get().filter(function (x) { return x !== id; })); paint(); } }, svg("close"))));
      });
    }
    function openPhotos2(id) { S.pic(id).then(function (b) { if (b) giveView(b); }); }
    function take(files) {
      var list = [].slice.call(files), room = C.MAX.pics - get().length;
      if (!list.length) return;
      if (list.length > room) { toast("最多 " + C.MAX.pics + " 張照片"); list = list.slice(0, Math.max(0, room)); }
      list.reduce(function (before, f) {
        return before.then(function () { return P.shrink(f); }).then(function (pic) { S.holdPic(pic); set(get().concat(pic.id)); paint(); });
      }, Promise.resolve()).catch(function (e) { toast(e && e.message ? e.message : "這張圖讀不出來"); });
    }
    input.addEventListener("change", function () { take(input.files); input.value = ""; });
    ta.addEventListener("paste", function (e) {                // 電腦：截圖後直接 Ctrl V
      var files = [].slice.call((e.clipboardData && e.clipboardData.files) || []).filter(function (f) { return /^image\//.test(f.type); });
      if (files.length) { e.preventDefault(); take(files); }
    });
    paint();
    return { strip: strip, paint: paint, take: take, button: h("span", { class: "photo-btn" }, iconBtn("photo", "加照片", function () { input.click(); }), input) };
  }

  // ------------------------------------------------------------ 檔案（PDF、原圖、資料檔…）
  function sizeText(n) { return n ? mb(n) : ""; }
  function fileState(f) {                                      // 手機：這個檔現在在哪裡
    if (S.mode === "pc" || S.demo) return "";
    var r = F.held[f.id];
    if (F.held_(f.id)) return "";
    if (r && r.kind === "file") return F.isNew(f.id) ? "電腦上改過了" : r.pin ? "留在手機" : !Y.paired ? "" : r.safe ? "手機有" : r.apart ? "和電腦上的不一樣" : "還沒送到電腦";
    return F.remote && F.remote.ver(f.id) ? "在電腦上" : "在另一台裝置";
  }
  /** 一排檔案：電腦按了直接打開；手機跳出小視窗（下載、分享、留在手機）。 */
  function fileRows(files, drop) {
    if (!files || !files.length) return null;
    return h("div", { class: "files" }, files.map(function (f) {
      var where = fileState(f), main = h("button", { class: "file", type: "button", onclick: function (e) { e.stopPropagation(); openFile(f); } },
        icon("clip"), h("span", { class: "t", text: f.n }), h("span", { class: "s", text: [sizeText(f.s), where].filter(Boolean).join("　") }));
      main.addEventListener("keydown", function (e) { e.stopPropagation(); });
      return h("div", { class: "file-line" }, main,
        drop ? iconBtn("close", "拿掉檔案：" + f.n, function () { drop(f); })
          : S.mode === "pc" ? iconBtn("folder", "打開它所在的資料夾", function (e) { e.stopPropagation(); askOpen(f, "folder"); }) : null);
    }));
  }

  /** 附檔的一列：檔名、大小、在哪一筆；右邊「原文」到那一筆。 */
  function fileRow(x) {
    var it = x.it, from = it.t === "page" ? it.title || "沒有標題" : C.fmtRel(it.date, S.today()) + "的日誌", open = function () { openFile(x.f); };
    return h("div", { class: "row file-row", "data-file": x.f.id }, h("div", { class: "gut" }, icon("clip")),
      tapRow(h("div", { class: "body" }, h("div", { class: "title-line", text: x.f.n }),
        h("div", { class: "meta" }, [sizeText(x.f.s), fileState(x.f), from + (x.n > 1 ? "，和另外 " + (x.n - 1) + " 筆" : "")].filter(Boolean).map(function (t) { return h("span", { text: t }); }))), open),
      h("button", { class: "btn small side-btn", type: "button", text: "原文", "aria-label": "到附它的地方：" + from, onclick: function () { if (it.t === "page") go("#/book/" + it.id); else openNote(it.id); } }));
  }

  /** 手機：這一頁還沒在手機上的檔案、照片原圖，一次存進來（進無塵室、出門前）。都在了、沒有配對 → 不出現。 */
  var taking = false;
  function takeAll(files, pics) {
    if (S.mode === "pc" || S.demo || !Y.on || !Y.paired) return null;
    var need = [], sum = 0, docs = 0, seen = {};
    (files || []).forEach(function (f) { if (seen[f.id] || f.s > F.MAX || !F.remote.ver(f.id) || (F.here(f.id) && !F.isNew(f.id))) return; seen[f.id] = 1; sum += f.s; docs++; need.push(function () { return F.get(f).then(function () { if (!F.here(f.id)) throw new Error("手機的空間不夠了。"); }); }); });
    (pics || []).forEach(function (p) { var r = F.held[p]; if (seen[p] || !r || !r.gone) return; seen[p] = 1; need.push(function () { return S.pic(p); }); });
    if (!need.length) return null;
    var shots = need.length - docs, name = "全部存進手機（" + [docs ? docs + " 個檔案" + (sum ? " " + mb(sum) : "") : "", shots ? shots + " 張照片" : ""].filter(Boolean).join("、") + "）", btn = h("button", { class: "btn small", type: "button", disabled: taking, text: name, onclick: function () {
      if (taking) return;
      var k = 0;
      taking = true; btn.disabled = true;
      F.each(need, function (fn) { btn.textContent = "正在下載 " + (++k) + "／" + need.length + "…"; return fn(); }).then(function () {
        toast("都在手機裡了，沒有網路也看得到。" + F.DAYS + " 天沒打開會自動拿掉");
      }, function (e) { toast("下載到第 " + k + " 個停下來了：" + (e && e.message ? e.message : "再試一次")); }).then(function () { taking = false; if (!$layer.firstChild) render(true); });
    } });
    return h("div", { class: "row-line take-all" }, btn);
  }

  function askOpen(f, how) {
    S.pc.fileOpen(f.id, how).then(function (r) { if (r.say) toast(r.say); }).catch(function () { toast("沒有打開，再試一次"); });
  }

  function openFile(f) {
    if (F.held_(f.id)) { toast("按「記下來」之後就打得開"); return; }
    if (S.mode === "pc") { askOpen(f); return; }
    openDialog(f.n, function (dlg) {
      var view = h("div", { class: "file-view" }), say = h("p", { class: "say", "aria-live": "polite" }), acts = h("div", { class: "acts" }), blob = null, url = "";
      dlg.classList.add("filer");
      function paint() {
        var here = F.here(f.id), r = F.held[f.id] || {}, paired = Y.on && Y.paired;
        acts.textContent = "";
        if (blob) add(acts, h("button", { class: "btn primary", type: "button", "data-first": true, text: "打開、分享", onclick: function () { giveFile(f.n, blob, F.mime(f.n)); } }));
        else if (!here) add(acts, h("button", { class: "btn primary", type: "button", "data-first": true, text: "下載來看", onclick: get }));
        if (here && paired) {
          var pin = h("button", { class: "btn", type: "button", "aria-pressed": r.pin ? "true" : "false", text: r.pin ? "不用一直留著" : "留在手機", onclick: function () { F.pin(f.id, !r.pin).then(paint, function () { toast("沒有存成功，再試一次"); }); } });
          add(acts, pin);
          if (r.safe) add(acts, h("button", { class: "btn", type: "button", text: "從手機拿掉", onclick: function () { F.off(f.id).then(function () { closeDialog(); render(true); toast("從手機拿掉了，電腦上的還在"); }); } }));
        }
        add(acts, [h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "關閉", onclick: closeDialog })]);
        say.textContent = !here ? (blob ? "手機空間不夠，這次看得到，但沒有留下來。" : sizeText(f.s) + (paired ? "　在電腦上，點「下載來看」才會放進手機。" : "　在另一台裝置上。")) :
          sizeText(r.bytes) + (!paired ? "　只在這支手機上。" : !r.safe ? (r.apart ? "　和電腦上的那一份內容不一樣，兩邊的都會留著。" : "　還沒送到電腦，送到之前會一直留在手機。") : r.pin ? "　會一直留在這支手機。" : "　" + F.DAYS + " 天沒打開會自動從手機拿掉，電腦上的不會動。");
      }
      function show(b) {
        blob = b; paint();
        var kind = F.look(f.n);
        view.textContent = "";
        if (kind === "pic") {
          if (url) root.URL.revokeObjectURL(url);
          var img = h("img", { class: "photo", alt: f.n });
          img.onerror = function () { img.remove(); };
          img.src = url = root.URL.createObjectURL(b);
          add(view, img);
        } else if (kind === "text" && b.size < 400000) b.text().then(function (t) { add(view, h("pre", { text: t.slice(0, 100000) })); }).catch(function () {});
      }
      function get() {
        acts.textContent = ""; say.textContent = "正在下載…";
        F.get(f, function (p) { say.textContent = "正在下載… " + p + "%"; }).then(function (b) { if (doc.contains(dlg)) show(b); render(true); }, function (e) {
          paint(); say.textContent = e && e.message ? e.message : "沒有下載成功，再試一次。";
        });
      }
      add(dlg, [view, say, acts]);
      paint();
      if (F.here(f.id) || S.demo) get();
    });
  }

  var dropTo = null;                                           // 電腦：把檔案拖進視窗時，放到正在寫的那一個
  /** 寫日誌、記事時附檔案：list 是選好的那幾個，button 是迴紋針。pics：圖片交給照片那邊。 */
  function fileBox(get, set, ta, pics) {
    var list = h("div"), how = h("div", { class: "row-line file-how", hidden: true });
    var input = h("input", { type: "file", multiple: true, hidden: true, "data-files": "1", "aria-label": "選檔案" });
    function paint() {
      list.textContent = "";
      add(list, [fileRows(F.real(get()), function (f) { set(F.real(get()).filter(function (x) { return x.id !== f.id; })); paint(); }), how]);
    }
    function put(more) {
      var cur = F.real(get()), room = C.MAX.files - cur.length;
      if (more.length > room) toast("一筆最多 " + C.MAX.files + " 個檔案");
      more = more.slice(0, Math.max(0, room));
      if (more.length) { how.hidden = true; set(cur.concat(more)); paint(); }
    }
    function take(files) {
      var got = [];
      [].slice.call(files).forEach(function (f) { try { got.push(F.hold(f)); } catch (e) { toast(e.message); } });
      put(got);
    }
    input.addEventListener("change", function () { how.hidden = true; take(input.files); input.value = ""; });
    if (S.mode === "pc") add(how, [h("button", { class: "btn small", type: "button", text: "複製一份進來", onclick: function () { input.click(); } }),
      h("button", { class: "btn small", type: "button", text: "只記位置，不多佔空間", onclick: function () {
        toast("請在跳出來的視窗選檔案");
        S.pc.fileLink().then(function (r) { hideToast(); if (r.file) { how.hidden = true; put([r.file]); } else if (r.say) toast(r.say); }).catch(function () { toast("沒有選成功，再試一次"); });
      } }), h("span", { class: "say small", text: "只記位置的檔，搬走或改名就要重新放一次。" })]);
    function split(files) {                                    // 拖進來、貼上的：圖片當照片，其他當檔案
      var all = [].slice.call(files), shots = all.filter(function (f) { return /^image\/(jpeg|png|gif|webp|bmp)$/.test(f.type); });
      if (shots.length) pics.take(shots);
      if (shots.length < all.length) take(all.filter(function (f) { return shots.indexOf(f) < 0; }));
    }
    ta.addEventListener("paste", function (e) {
      var files = [].slice.call((e.clipboardData && e.clipboardData.files) || []).filter(function (f) { return !/^image\//.test(f.type); });
      if (files.length) { e.preventDefault(); take(files); }
    });
    dropTo = { ta: ta, run: split };
    paint();
    return { list: list, paint: paint, button: h("span", { class: "photo-btn" }, iconBtn("clip", "附檔案（PDF、資料檔）", function () { if (S.mode === "pc") how.hidden = !how.hidden; else input.click(); }), input) };
  }

  function giveView(blob) {                                    // 還沒存的照片：不關掉正在寫的小視窗，疊在上面看
    var url = root.URL.createObjectURL(blob), box;
    function off() { root.URL.revokeObjectURL(url); box.remove(); }
    box = h("button", { class: "peek", type: "button", "aria-label": "關掉照片", onclick: off }, h("img", { alt: "照片", src: url }));
    doc.body.appendChild(box);
    box.focus();
  }

  /** 照片先存好，再存指到它的日誌。照片還在存的時候連按兩下不會變成兩筆。 */
  var saving = false;
  function saveNote(n) {
    if (saving) return Promise.reject(new Error("還在存"));
    saving = true;
    return keepAndSave(n).then(function (r) { saving = false; return r; }, function (e) { saving = false; throw e; });
  }

  function keepAndSave(n) {
    return S.keepPics(n.pics || []).then(function () { return F.keep(n.files); }).then(function (files) {
      if (files.length) n = C.clean(Object.assign({}, n, { files: files }));      // 換成真的代號（同一個檔放兩次會併成一個）
      return save([n]);
    }, function (e) {
      toast("照片或檔案存不進去（" + (e && e.message ? e.message : "空間不夠") + "）。這筆先沒有存，拿掉再試一次。");
      throw e;
    });
  }

  // ------------------------------------------------------------ 日誌範本
  function openTemplates(use) {
    openDialog("日誌範本", function (dlg) {
      var list = h("div", { class: "find" });
      C.templates(S.items()).forEach(function (t) {
        add(list, h("div", { class: "tpl" },
          h("button", { type: "button", onclick: function () { closeDialog(); use(t); } }, icon("form"), h("span", { class: "t", text: t.title }),
            h("span", { class: "s", text: t.text.split("\n").length + " 行" })),
          h("button", { class: "btn small", type: "button", text: "修改", "aria-label": "修改範本：" + t.title, onclick: function () {
            closeDialog();
            if (t.id) { go("#/book/" + t.id); return; }
            var p = C.makePage({ title: t.title, text: t.text, tpl: true }, S.ctx());       // 內建的：先抄一份成自己的
            save([p]);
            go("#/book/" + p.id);
          } })));
      });
      add(dlg, [h("p", { class: "say", text: "點一個，欄位就會接在正在寫的日誌後面。" }), list,
        h("div", { class: "acts" }, h("button", { class: "btn", type: "button", text: "新的範本", onclick: function () { closeDialog(); go("#/book/newtpl"); } }),
          h("span", { class: "grow" }), h("button", { class: "btn", type: "button", "data-first": true, text: "關閉", onclick: closeDialog }))]);
    });
  }

  function caretAt(ta, at) {
    ta.focus();
    ta.setAttribute("data-moved", "1");                        // 停在第一個要填的地方，不要再搬到最後
    try { ta.setSelectionRange(at, at); } catch (e) { /* 沒有游標 */ }
  }

  // ------------------------------------------------------------ 日誌
  function noteRow(n) {
    var body = tapRow(h("div", { class: "body" },
                     h("div", { class: "text" }, n.kind !== "log" ? h("span", { class: "kind " + n.kind, text: C.kindName(n.kind) }) : null, rich(n.text)),
                     n.pics ? h("div", { class: "thumbs" }, n.pics.map(function (id, i) { return thumb(id, "照片 " + (i + 1), function () { openPhotos(n.pics, i, n.id); }); })) : null, capsRow(n), fileRows(n.files), twinBtn(n)),
                   function () { openNote(n.id); });
    var row = h("div", { class: "row note", "data-id": n.id, "data-kind": n.kind }, h("div", { class: "gut", text: n.time }), body);
    if (T.coarse()) T.swipe(row, { left: { label: "刪除", cls: "del", run: function () { removeWithUndo(n, "這筆日誌"); } }, right: null });
    return row;
  }

  // ------------------------------------------------------------ 行程（v0.36.0）：自己打的，和使用者自己的 Tallomi 那邊的（S.tal：只有名稱、日期、時間）
  function talOn() { return !!S.tal.sig; }
  /** 「今天」要不要多一塊行程：打過行程、或和 Tallomi 連著才有。要加行程的，「＋」那裡一直都有（v0.46.0；以前沒有連著 Tallomi 的人找不到地方打）。 */
  function hasEvents() { return talOn() || S.items().some(function (x) { return x.t === "event"; }); }

  /** 到 Tallomi：電腦是按鈕（請它打開），手機是連結（同一台電腦的另一個埠）。到不了就不放。want = { date } 或 { name }（沒有金額）。 */
  function talGo(want, text, cls) {
    if (!talOn()) return null;
    if (S.mode === "pc") return h("button", { class: cls, type: "button", text: text, onclick: function (e) {
      e.stopPropagation();
      S.pc.tallomi(want).then(function (r) { toast(r.how === "open" ? "Tallomi 會打開" : r.how ? "打開 Tallomi 就會看到" : "現在沒有連著 Tallomi"); }, function () { toast("沒有送出去，再試一次"); });
    } });
    var at = root.location;
    if (!S.tal.phone || !/\.ts\.net$/.test(at.hostname)) return null;
    return h("a", { class: cls, target: "_blank", rel: "noopener", text: text, onclick: function (e) { e.stopPropagation(); },
      href: at.protocol + "//" + at.hostname + (S.tal.phone === 443 ? "" : ":" + S.tal.phone) + "/#/" + (want.date ? "calendar/" + want.date : "add?note=" + encodeURIComponent(want.name)) });
  }

  function eventRow(e, day) {
    var it = e.it, meta = [];
    if (day) meta.push(h("span", { text: C.fmtRel(e.date, S.today()) }));
    if (e.to) meta.push(h("span", { text: C.fmtShort(e.date) + " 到 " + C.fmtShort(e.to) }));
    else if (e.end) meta.push(h("span", { text: "到 " + e.end }));
    if (it && it.rep) meta.push(h("span", { class: "rep" }, icon("repeat"), repSay(it)));
    if (!it) meta.push(h("span", { class: "kind", text: "Tallomi" }));
    else if (C.leadOf(it) >= 0) meta.push(h("span", { class: "rep" }, icon("bell"), leadName(C.leadOf(it))));
    var row = h("div", { class: "row note event" + (it ? "" : " outer"), "data-id": it ? it.id : undefined }, h("div", { class: "gut", text: e.at || "整天" }),
      tapRow(h("div", { class: "body" }, h("div", { class: "text", text: e.text }), meta.length ? h("div", { class: "meta" }, meta) : null, it ? twinBtn(it) : null),
        function () { if (it) openEvent(it.id, e.date); else openOuter(e); }));
    if (it && T.coarse()) T.swipe(row, { left: it.rep ? { label: "這次不去", cls: "del", run: function () { dropEvent(it.id, e.date, "one"); } } : { label: "刪除", cls: "del", run: function () { removeWithUndo(it, "這個行程"); } }, right: null });
    return row;
  }
  /** 倒數日（v0.49.0）：「今天」最上面，最近的三個；下面那條線是從加進來那天走了多少。 */
  function togoRow(items, today) {
    var l = C.countdowns(items, today);
    if (!l.length) return null;
    return h("div", { class: "row togo-row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "togo n" + l.length, role: "group", "aria-label": "倒數" }, l.map(function (r) {
      var way = h("i");
      way.style.width = Math.round(r.part * 100) + "%";
      return h("button", { type: "button", onclick: function () { if (r.it.t === "todo") openTodo(r.it.id); else openEvent(r.it.id, r.date); }, "aria-label": r.it.text + (r.left ? "，還有 " + r.left + " 天，" : "，就是今天，") + C.fmtRel(r.date, today) },
        h("b", null, r.left ? [String(r.left), h("small", { text: "天" })] : "今天"), h("span", { class: "nm", text: r.it.text }), l.length === 1 ? h("span", { class: "on-day", text: C.fmtShort(r.date) + "（" + C.weekday(r.date) + "）" }) : null, h("span", { class: "way", "aria-hidden": "true" }, way));
    }))));
  }
  /** 行程、待辦視窗裡的「在今天倒數」。get() → 1 或沒有；dated()：待辦要先有日期才有得倒數，沒有就整塊不出現（換日期時叫 .show()）。 */
  function togoChip(get, set, dated) {
    var b = h("button", { class: "chip", type: "button", "data-togo": "1", text: "在「今天」寫還有幾天", onclick: function () { set(get() ? undefined : 1); paint(); } });
    function paint() { b.setAttribute("aria-pressed", get() ? "true" : "false"); }
    paint();
    var el = h("div", null, h("label", { class: "lab", text: "倒數" }), h("div", { class: "chips" }, b));
    el.show = function () { el.hidden = !!dated && !dated(); };
    el.show();
    return el;
  }
  function ownEvent(it) { return { text: it.text, date: C.eventNext(it, S.today()), to: "", at: it.at || "", end: it.end || "", it: it }; }      // 會重複的：最近的那一次
  function hours(x) { return x.at ? x.at + (x.end ? "–" + x.end : "") : ""; }      // 「10:00–12:00」

  /** 會重複的行程拿掉幾次（可以復原）。how "one"：只有那一次；"on"：那一次和以後。 */
  function dropEvent(id, day, how) {
    var made = C.dropEvent(S.map, id, day, how, S.ctx()), name = C.fmtRel(day, S.today()), left = calLeft(S.map[id], day);
    if (made.length) saveMany(made, (made[0].x ? "這個行程拿掉了" : how === "one" ? name + "不去了，其他次照舊" : name + "起都不會有了，之前的還在") + (left ? "。" + left : ""));
  }

  /** 修改行程。day：按的是哪一次。會重複的：存、拿掉之前問一次是「只有這一次」還是「這次和以後」；改了怎麼重複的就一定是以後的。 */
  function openEvent(id, day) {
    var it = S.map[id];
    if (!it || it.x) return;
    if (!it.rep) day = it.date; else if (!day || !C.eventOn(it, day)) day = C.eventNext(it, S.today());
    var f = { text: it.text, date: day, at: it.at || "", end: it.end || "", rem: it.rem, cd: it.cd, rep: it.rep || "", wd: it.wd || "", ev: it.ev === 2, till: it.till || "" }, name = C.fmtRel(day, S.today());
    function how() { return [f.rep, f.wd, f.ev, f.till].join("|"); }
    function all() { return JSON.stringify(f); }
    var was = how(), before = all();
    openDialog("修改行程", function (dlg, api) {
      function paint() { rep.paint(); till.paint(); lead.paint(); line.paint(); }
      var lead = leadRow(function () { return f; }, function (n) { f.rem = n; api.dirty(); line.paint(); }), line = dayStrip(function () { return { id: it.id, date: f.date, at: f.at, end: f.end, lead: C.leadOf({ t: "event", at: f.at, rem: f.rem }) }; });
      var rep = repBox(f, function () { api.dirty(); till.paint(); }), till = tillRow(f, function () { api.dirty(); rep.paint(); }), acts = h("div", { class: "acts" });
      var cal = calRow(it, day, function () { return all() !== before; });
      var input = h("input", { class: "box-input", type: "text", maxlength: String(C.MAX.title), "data-first": true, "aria-label": "行程", value: f.text }), err = h("p", { class: "say", hidden: true, role: "alert" });
      input.addEventListener("input", function () { f.text = input.value; api.dirty(); });
      function wrong(say, el) { err.textContent = say; err.hidden = false; el.focus(); }
      function put(which) {
        var made = C.changeEvent(S.map, id, day, which, { text: f.text, date: f.date, at: f.at, end: f.end, rem: f.rem, cd: f.cd, rep: f.rep, wd: f.wd, ev: f.ev ? 2 : undefined, till: f.rep ? f.till : "", skip: f.rep ? it.skip : undefined }, S.ctx());
        if (!made) return;
        closeDialog();
        var left = calMoved(it, day, made, f.date);
        if (!it.rep) { save(made); if (left) toast(left); } else saveMany(made, (which === "one" ? "只改了" + name + "那一次" : name + "起照新的" + (made.length > 1 ? "，之前的沒有動" : "")) + (left ? "。" + left : ""));
      }
      function submit() {
        if (!f.text.trim()) { wrong("要有名稱。要拿掉請按「刪除」。", input); return; }
        if (f.rep && f.till && f.till < f.date) { wrong("「到哪天為止」比這一次還早。", till.el.querySelector("input")); return; }
        if (!it.rep) put("on"); else if (all() === before) closeDialog(); else if (how() !== was) put("on");
        else ask("這個行程" + repSay(it) + "都有，要改哪幾次？", put, "");
      }
      function ask(say, fn, look) {
        acts.textContent = "";
        add(acts, [h("p", { class: "say ask", role: "status", text: say }), h("button", { class: "btn" + look, type: "button", "data-which": "one", text: "只有" + name, onclick: function () { fn("one"); } }),
          h("button", { class: "btn" + look, type: "button", "data-which": "on", text: name + "和以後", onclick: function () { fn("on"); } }), h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "回去改", onclick: normal })]);
        acts.children[1].focus();
      }
      function normal() {
        acts.textContent = "";
        add(acts, [h("button", { class: "btn primary", type: "button", text: "儲存", onclick: submit }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }), h("span", { class: "grow" }),
          h("button", { class: "btn danger", type: "button", text: "刪除", onclick: function () {
            if (it.rep) ask("這個行程" + repSay(it) + "都有，要拿掉哪幾次？", function (which) { closeDialog(); dropEvent(id, day, which); }, " danger");
            else { closeDialog(); removeWithUndo(it, "這個行程"); }
          } })]);
      }
      input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); submit(); } });
      var full = h("div", null, rep.el, till.el), brief = !it.rep ? null : h("button", { class: "btn small rep-brief", type: "button", "aria-expanded": "false", "aria-label": "重複：" + repSay(it) + "，按一下改", onclick: function () { brief.remove(); full.hidden = false; full.querySelector('[aria-pressed="true"]').focus(); } },
        icon("repeat"), repSay(it) + (it.till ? "，到 " + C.fmtRel(it.till, S.today()) : ""), icon("down"));
      full.hidden = !!brief;                                   // 已經會重複的：先收成一句話，多半只是要改這一次的時間
      add(dlg, [input, err, h("label", { class: "lab", text: "什麼時候（時間可以不填）" }), dayTime(f, api, paint), line.el, h("label", { class: "lab", text: "重複" }), brief, full, lead.el, togoChip(function () { return f.cd; }, function (v) { f.cd = v; api.dirty(); }), cal.el, talSay("Tallomi 的月曆也會跟著改。"), acts]);
      normal();
    });
  }
  /** 會重複的行程：最後到哪天（可以不填）。 */
  function tillRow(f, changed) {
    var d = h("input", { class: "pick", type: "date", "aria-label": "到哪天為止", value: f.till || "" }), off = h("button", { class: "btn small", type: "button", text: "一直下去", onclick: function () { d.value = ""; put(""); } });
    var el = h("div", { class: "till-row" }, h("label", { class: "lab", text: "到哪天為止（可以不填）" }), h("div", { class: "row-line" }, d, off));
    function put(v) { f.till = v; paint(); changed(); }
    function paint() { el.hidden = !f.rep; off.hidden = !f.till; }
    d.addEventListener("change", function () { if (C.isYmd(d.value) || d.value === "") put(d.value); });
    paint();
    return { el: el, paint: paint };
  }
  // 放進手機的行事曆（v0.48.0，只有 iPhone、iPad）：手機鎖住也會提醒。經過使用者自己做的捷徑，給它的只有那一次的日期和幾點開始（C.calUrl）。
  // 網頁看不到那邊放成了沒有，只記得「按過」：偏好 incal（{ 哪一個@哪一天: 按的時候的日期和時間 }，只在這支手機；過了的就丟掉）。calok：捷徑做好了。
  function calKey(it, day) { return it.rep ? it.id + "@" + day : it.id; }
  function calMarks() { try { return JSON.parse(S.getPref("incal", "") || "{}") || {}; } catch (e) { return {}; } }
  function calMark(key, when) {
    var m = calMarks(), out = {}, today = S.today();
    Object.keys(m).forEach(function (k) { if (k !== key && String(m[k]) >= today) out[k] = m[k]; });
    if (when) out[key] = when;
    S.setPref("incal", JSON.stringify(out));
  }
  function calWhen(w) { return C.fmtRel(w.slice(0, 10), S.today()) + w.slice(10); }
  /** 刪掉、改了時間：那邊的不會跟著變，說一聲。 */
  function calLeft(it, day) { var w = calMarks()[calKey(it, day)]; return w && w >= S.today() ? "手機行事曆裡 " + calWhen(w) + " 的那一個要自己刪" : ""; }
  /** 換了日期或時間：會重複的只動這一次時變成另一項，記號跟著過去才看得出行事曆裡的是舊的。→ 要說的那一句；沒按過、時間沒變 → ""。 */
  function calMoved(it, day, made, date) {
    var had = calMarks()[calKey(it, day)], next = had && made.filter(function (x) { return !x.x && x.date === date; })[0];
    if (!next) return "";
    calMark(calKey(it, day), ""); calMark(calKey(next, date), had);
    return had === date + " " + next.at ? "" : calLeft(next, date);
  }
  function calRow(it, day, touched) {
    var el = h("div", { class: "phone-cal" });
    function paint() {
      var when = day + " " + it.at, had = calMarks()[calKey(it, day)];
      el.textContent = "";
      el.hidden = S.mode === "pc" || !onApple() || !it.at || when <= S.today() + " " + C.hm(new Date());
      if (el.hidden) return;
      var a = h("a", { class: "btn small", href: C.calUrl(day, it.at) }, icon("cal"), had === when ? "再放一次" : "放進手機的行事曆");
      a.addEventListener("click", function (e) {
        if (touched()) { e.preventDefault(); toast("先按「儲存」，再放進行事曆"); return; }
        if (S.getPref("calok", "") !== "1") { e.preventDefault(); openCalSetup(function () { openEvent(it.id, day); }); return; }
        calMark(calKey(it, day), when);
        root.setTimeout(paint, 0);
      });
      add(el, [a, h("p", { class: "say small" + (had && had !== when ? " near" : ""), text: !had ? "手機鎖住也會提醒。過去的只有" + (it.rep ? "這一次的" : "") + "日期和幾點開始，那邊的名稱是「" + C.CAL_NAME + "」。"
        : had === when ? "按過了。在這裡改時間、刪掉，行事曆裡的不會跟著變。" : "行事曆裡的是改之前的 " + calWhen(had) + "：去把它刪掉，再放一次。" })]);
    }
    paint();
    return { el: el, paint: paint };
  }
  function openCalSetup(back) {
    var soon = C.addDays(S.today(), 1);
    hideToast();
    openDialog("放進手機的行事曆", function (dlg) {
      function li(text, more) { return h("li", null, text, more || null); }
      add(dlg, [h("p", { class: "say", text: "網頁不能直接放進行事曆。在內建的「捷徑」做一個來放，做一次就好：" }),
        h("ol", { class: "bell-steps" }, li("先複製名稱，等一下要貼兩次。", h("button", { class: "btn small", type: "button", text: "複製「" + C.CAL_NAME + "」", onclick: function () { copy(C.CAL_NAME, "複製了，到「捷徑」裡貼上"); } })),
          li("打開「捷徑」，會是一個新的。", h("a", { class: "btn small", href: "shortcuts://create-shortcut", text: "打開捷徑" })),
          li("在最下面搜尋「行程」，選行事曆圖示、「加入新行程」那一個。"),
          li("標題那一格貼上名稱。開始和結束的時間都選「捷徑輸入」（在鍵盤上面那排；沒有的話，按住那一格）。"),
          li("點那一行的箭頭展開，在「提示」選要提早幾分鐘。"),
          li("點最上面的名稱，重新命名，一樣貼上；再按右上角完成。"),
          li("回到這裡試一次：會放一個明天 9:00 的。看到以後到「行事曆」把它刪掉。", h("a", { class: "btn small", href: C.calUrl(soon, "09:00"), text: "試一次" }))),
        h("details", { class: "bell-help" }, h("summary", { text: "行事曆裡沒有？" }), h("p", { class: "say small", text: "打開那個捷徑看三件事：名稱是「" + C.CAL_NAME + "」，中間一個空格；開始和結束都是藍色的「捷徑輸入」；手機的 設定 → 隱私權與安全性 → 行事曆 裡，「捷徑」可以用。" }),
          h("a", { class: "btn small", href: "shortcuts://open-shortcut?name=" + encodeURIComponent(C.CAL_NAME), text: "打開那個捷徑" })),
        h("p", { class: "say small", text: "過去的只有日期和幾點開始。行程叫什麼、到幾點、怎麼重複都不會過去。行事曆有和 iCloud、Google 同步的話，那邊也看得到這個時間有「" + C.CAL_NAME + "」。第一次會問能不能用行事曆，按允許。" }),
        h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "有看到，以後都這樣", onclick: function () { S.setPref("calok", "1"); closeDialog(); back(); toast("好了。以後按一下就會放進去"); } }), h("button", { class: "btn", type: "button", text: "關起來", onclick: closeDialog }))]);
    });
  }

  /** 連著 Tallomi 時說一句。 */
  function talSay(text) { return h("p", { class: "say small", hidden: !talOn(), text: text }); }
  /** 五個星期的小月曆（v0.56.0）：點一天；many 的話再點後面的一天，就是一直到那天（再點一次從頭選）。get() → { date, to }；set(date, to)。外面改了就叫 .show()。 */
  function spanDays(get, set, many) {
    var el = h("div", { class: "sd" }), today = S.today(), first = C.weekOf(get().date).from, half = false, was = "";
    function month(d) { return +d.slice(0, 4) + " 年 " + +d.slice(5, 7) + " 月"; }
    function mark() {                                          // 只換樣子不重畫：剛點的那一天，游標還在上面
      var x = get(), b = many && x.to > x.date ? x.to : x.date, run = b > x.date ? C.spanRep(x.date, b, x.work) : null, a = run ? run.date : x.date, z = run ? run.till || a : a, week = !!run && run.rep === "week";
      was = x.date + b;
      [].forEach.call(el.querySelectorAll("[data-sd]"), function (n) {
        var d = n.getAttribute("data-sd"), on = d >= a && d <= z && !(week && (C.parseYmd(d).getDay() || 7) > 5);      // 只有平日：六、日不亮
        n.setAttribute("aria-pressed", on ? "true" : "false");
        n.className = "cal-day sd-day" + (d === today ? " today" : "") + (d < today ? " sd-was" : "") + (on && z > a ? " sd-in" : "") + (d === a ? " sd-a" : "") + (d === z ? " sd-b" : "");
      });
    }
    function draw() {
      var last = C.addDays(first, 34), marks = {}, grid = h("div", { class: "cal-grid", role: "group", "aria-label": many ? "選日子：點第一天，再點最後一天" : "選日子" }), i, d;
      [first, C.addDays(first, 17), last].forEach(function (k) { var m = C.monthMarks(S.items(), +k.slice(0, 4), +k.slice(5, 7), S.tal.items), q; for (q in m) marks[q] = m[q]; });
      el.textContent = "";
      C.WEEKDAYS.slice(1).concat(C.WEEKDAYS[0]).forEach(function (w) { add(grid, h("div", { class: "cal-wd", "aria-hidden": "true", text: w })); });      // 這裡從星期一開始：選的多半是一整個星期
      for (i = 0; i < 35; i++) {
        d = C.addDays(first, i);
        add(grid, h("button", { type: "button", "data-sd": d, "aria-label": C.fmtLong(d) + (marks[d] && marks[d].events ? "，有 " + marks[d].events + " 個行程" : "") }, d.slice(8) === "01" || !i ? h("span", { class: "sd-md", text: C.fmtShort(d) }) : String(+d.slice(8)),
          marks[d] && marks[d].events ? h("span", { class: "dots" }, h("span", { class: "dot event" })) : null));
      }
      add(el, [h("div", { class: "cal-head" }, h("div", { class: "cal-title", "aria-live": "polite", text: first.slice(0, 7) === last.slice(0, 7) ? month(first) : month(first) + "～" + (first.slice(0, 4) === last.slice(0, 4) ? +last.slice(5, 7) + " 月" : month(last)) }),
        iconBtn("left", "往前四週", function () { move(-28); }), iconBtn("right", "往後四週", function () { move(28); })), grid]);
      mark();
    }
    function move(n) { first = C.addDays(first, n); draw(); }
    el.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-sd]"), d = b && b.getAttribute("data-sd"), x = get();
      if (!d) return;
      if (many && half && d > x.date) { half = false; was = x.date + d; set(x.date, d); } else { half = !!many; was = d + d; set(d, ""); }      // was：是這裡點的，等一下 .show() 不用重來
      mark();
      T.tick();
    });
    el.addEventListener("keydown", function (e) {
      var n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key], b = n && e.target.closest && e.target.closest("[data-sd]"), d;
      if (!b) return;
      e.preventDefault();
      d = C.addDays(b.getAttribute("data-sd"), n);
      if (d < first || d > C.addDays(first, 34)) move(n < 0 ? -28 : 28);
      b = el.querySelector('[data-sd="' + d + '"]');
      if (b) b.focus();
    });
    el.mark = mark;
    el.show = function () {
      var x = get(), b = many && x.to > x.date ? x.to : x.date;
      if (x.date + b === was) return;                          // 沒有變：第一天點好、等著點最後一天的，不要重來
      half = false;
      if (x.date < first || x.date > C.addDays(first, 34)) { first = C.weekOf(x.date).from; draw(); } else mark();
    };
    draw();
    return el;
  }

  /** 行程的日期、幾點到幾點。many（新的行程）：可以一直到哪一天（f.to，每天一次；f.work 只有平日，v0.56.0）。到幾點按了「＋ 到幾點」才有格子：iPhone 上空的時間格看起來像已經填了。開始往後移，結束跟著移。 */
  function dayTime(f, api, then, many) {
    var today = S.today(), next = C.addDays(C.weekOf(today).from, 7), date = f.date, last = f.to || "", at = f.at, end = f.end || "", open = !!end;      // 現在畫面上的
    var d = h("input", { class: "pick", type: "date", "aria-label": "日期", value: date }), t = h("input", { class: "pick", type: "time", "aria-label": "時間", value: at });
    var e = h("input", { class: "pick", type: "time", "aria-label": "到幾點（可以不填）", value: end }), to = h("span", { class: "until" }, "到", e);
    var more = h("button", { class: "btn small", type: "button", "data-end-add": "1", text: "＋ 到幾點", onclick: function () { open = true; put(at, at < "23:00" ? C.addMin(at, 60) : "23:59"); e.focus(); } });
    var quick = h("div", { class: "row-line sd-quick", role: "group", "aria-label": "哪幾天" }), say = h("div", { class: "sd-say" }), cal = spanDays(function () { return { date: date, to: last, work: f.work }; }, days, many);
    var list = many ? [["今天", today, ""], ["明天", C.addDays(today, 1), ""], ["下週一到五", next, C.addDays(next, 4)], ["下一整週", next, C.addDays(next, 6)]] : [["今天", today, ""], ["明天", C.addDays(today, 1), ""], ["下週同一天", C.addDays(date, 7), ""]];
    function hoursNow() { to.hidden = !at || !open; more.hidden = !at || open; }
    function put(v, w) { at = v; end = v && w > v ? w : ""; f.at = at; f.end = end; e.value = end; if (!at) open = false; hoursNow(); if (api) api.dirty(); if (then) { then("at"); then("end"); } }
    function days(a, b) { date = f.date = a; last = f.to = b; cal.show(); paint(); if (api) api.dirty(); if (then) then("date"); }
    function paint() {
      var n = last ? C.diffDays(date, last) + 1 : 1, free = 0, i;
      if (d.value !== date) d.value = date;
      quick.textContent = "";
      list.forEach(function (x) { add(quick, h("button", { class: "chip", type: "button", "aria-pressed": date === x[1] && (last || "") === x[2] ? "true" : "false", text: x[0], onclick: function () { days(x[1], x[2]); } })); });
      add(quick, d);
      say.textContent = "";
      if (!many) return;
      for (i = 0; i < n; i++) if ((C.parseYmd(C.addDays(date, i)).getDay() || 7) > 5) free++;
      if (!last) { add(say, h("p", { class: "say small", text: "再點後面的一天，就是一直到那天。" })); return; }
      add(say, h("p", { class: "sd-span", role: "status" }, h("b", { text: C.fmtShort(date) + "（" + C.weekday(date) + "）到 " + C.fmtShort(last) + "（" + C.weekday(last) + "）" }), " " + (f.work && free < n ? n - free : n) + " 天，每天一次"));
      if (free && free < n) add(say, segBox("六、日要不要", [["0", "每天"], ["1", "只有平日"]], f.work ? "1" : "0", function (v) { f.work = v === "1"; cal.mark(); paint(); if (then) then("date"); }, "data-work"));
      add(say, h("p", { class: "say small", text: "之後可以只改其中一天。" }));
    }
    d.addEventListener("change", function () { if (C.isYmd(d.value)) days(d.value, last > d.value ? last : ""); });
    t.addEventListener("change", function () { var v = C.isHm(t.value) ? t.value : ""; put(v, v && at && end ? C.addMin(v, C.diffMin(at, end)) : end); });
    e.addEventListener("change", function () { if (e.value && e.value <= at) toast("結束要比 " + at + " 晚"); put(at, C.isHm(e.value) ? e.value : ""); });
    var el = h("div", { class: "sd-when" }, quick, cal, say, h("div", { class: "row-line" }, h("span", { class: "sd-at", text: "幾點" }), t, more, to));
    el.show = function (x) {
      var moved = x.date !== date || (x.to || "") !== last;
      date = x.date; last = x.to || ""; at = x.at; end = x.end || "";
      if (end || !at) open = !!end;
      if (moved) { cal.show(); paint(); }
      if (t.value !== at) t.value = at;
      if (e.value !== end) e.value = end;
      hoursNow();
    };
    paint();
    hoursNow();
    return el;
  }

  /** 視窗裡的一條時間線（v0.45.0）：打到哪、線就跟著動。read() → null（不用顯示）或 { ax: 刻度的字, ticks, marks, me, say, near }；一天、一個月、幾年共用。 */
  function stripBox(kind, read) {
    var el = h("div", { class: "strip-box", "data-strip": kind });
    function paint() {
      var x = read();
      el.textContent = "";
      el.hidden = !x;
      if (!x) return;
      add(el, [crystal(X.strip(x.ticks, x.marks, x.me, x.w || 420, 38, x.now), x.w || 420, 38, isGem() ? "mid" : "flat"), h("div", { class: "strip-ax", "aria-hidden": "true" }, x.ax.map(function (t) { return h("span", { text: t }); })),
        x.say ? h("p", { class: "say small" + (x.near ? " near" : ""), role: x.near ? "status" : null, text: x.say }) : null]);
    }
    paint();
    return { el: el, paint: paint };
  }
  /** 那天還有什麼：有寫時間的都在線上，正在改的那一個是大的；和別的靠太近就說。get() → { id, date, at, lead 提早幾分鐘 }。 */
  function dayStrip(get) {
    function pos(t) { return (+t.slice(0, 2) * 60 + +t.slice(3)) / 1440; }
    return stripBox("day", function () {
      var f = get(), list = C.isYmd(f.date) ? C.dayTimes(S.items(), S.tal.items, f.date, f.id) : [], near = f.at ? C.clash(list, f.at, f.end) : null, day = C.isYmd(f.date) ? C.fmtRel(f.date, S.today()) : "";
      if (!day || (!f.at && !list.length)) return null;
      return { ax: ["0 時", "6", "12", "18", "24"], ticks: [0, .25, .5, .75, 1], marks: list.map(function (x) { return { at: pos(x.at), to: x.end ? pos(x.end) : 0 }; }), me: f.at ? { at: pos(f.at), to: f.end ? pos(f.end) : 0, lead: Math.max(0, f.lead || 0) / 1440 } : null, near: !!near,
        say: day + (f.at ? " " + hours(f) + "，" : "") + (near ? (near.inside ? "正好在「" + cut(near.text, 20) + "」的時間裡" : near.over ? "這段時間裡還有「" + cut(near.text, 20) + "」" : near.gap ? "和「" + cut(near.text, 20) + "」只差 " + near.gap + " 分鐘" : "和「" + cut(near.text, 20) + "」同一個時間")
          : (!f.at ? "" : f.date === S.today() ? "今天" : "那天") + (list.length ? "還有：" + list.slice(0, 3).map(function (x) { return x.at + " " + cut(x.text, 14); }).join("、") + (list.length > 3 ? "，和另外 " + (list.length - 3) + " 項" : "") : "沒有別的事排了時間")) };
    });
  }
  /** 「今天」（和每一天）最上面那條線（v0.46.0）：有寫時間的有兩件以上才出現。看得出中間空多久；今天多一條「現在」，大的那顆是下一件。 */
  var lineNow = null;                                          // 畫面上的那一條：tick 每 30 秒把「現在」往前移
  function dayLine(day) {
    lineNow = stripBox("today", function () {
      var list = C.dayTimes(S.items(), S.tal.items, day, ""), now = day === S.today() ? C.hm(new Date()) : "", g = C.glance(list, now), ticks = [], ax = [], lo, hi, t;
      if (list.length < 2) return null;
      function hour(x) { return +x.slice(0, 2) + +x.slice(3) / 60; }
      function pos(x) { return (hour(x) - lo) / (hi - lo); }
      lo = Math.floor(Math.min(9, hour(list[0].at), now ? hour(now) : 9) / 3) * 3;                    // 半夜通常是空的：只畫有東西的那一段，三小時一格
      hi = Math.min(24, Math.ceil((Math.max.apply(null, [18, now ? hour(now) : 0].concat(list.map(function (x) { return hour(x.end || x.at); }))) + .3) / 3) * 3);
      for (t = lo; t <= hi; t += 3) { ticks.push((t - lo) / (hi - lo)); ax.push(t + (t === lo ? " 時" : "")); }
      return { w: root.innerWidth < 760 ? 420 : 760, ax: ax, ticks: ticks, marks: list.filter(function (x) { return x !== g.next; }).map(function (x) { return { at: pos(x.at), to: x.end ? pos(x.end) : 0 }; }), me: g.next ? { at: pos(g.next.at), to: g.next.end ? pos(g.next.end) : 0 } : null, now: now ? pos(now) : -1,
        say: now ? (g.on ? "現在是「" + cut(g.on.text, 20) + "」，到 " + g.on.end + "。" : "") + (g.next ? "下一件 " + g.next.at + " " + cut(g.next.text, 24) + "，還有 " + C.minsSay(g.mins) : g.on ? "" : "排了時間的都過了")
          : list[0].at + " 到 " + list[list.length - 1].at + " 有 " + list.length + " 件" + (g.gap ? "，最長的空檔是 " + g.gap.from + " 到 " + g.gap.to : "") };
    });
    return lineNow.el.hidden ? null : h("div", { class: "row line-row" }, h("div", { class: "gut" }), h("div", { class: "body" }, lineNow.el));
  }
  /** 每月固定：這個月哪幾天已經有別的（正在改的是大的）。get() → { id, day }。 */
  function monthStrip(get) {
    return stripBox("month", function () {
      var f = get(), list = S.items().filter(function (x) { return x.t === "todo" && x.rep === "month" && !x.done && !x.of && x.date && x.id !== f.id; }).map(function (x) { return { day: x.fix ? x.fix.day : +x.date.slice(8), text: x.text }; }).sort(function (a, b) { return a.day - b.day; });
      var same = list.filter(function (x) { return x.day === f.day; }), show = same.length ? same : list;
      function name(d) { return d === 31 ? "月底" : d + " 日"; }
      return { ax: ["1 日", "10", "20", "月底"], ticks: [0, 9 / 30, 19 / 30, 1], marks: list.map(function (x) { return { at: (x.day - 1) / 30 }; }), me: { at: (f.day - 1) / 30 },
        say: !list.length ? "" : (same.length ? "同一天還有：" : "別的：") + show.slice(0, 3).map(function (x) { return (same.length ? "" : name(x.day) + " ") + cut(x.text, 12); }).join("、") + (show.length > 3 ? "，和另外 " + (show.length - 3) + " 項" : "") };
    });
  }
  /** 期間 → [從第幾個月, 到第幾個月]（還在做的到這個月）；看不懂 → null。 */
  function cvRange(span) {
    function at(m) { return +m.slice(0, 4) * 12 + +m.slice(5, 7); }
    var p = C.cvSpan(span);
    return p.ok ? [at(p.from), Math.max(at(p.from) + 1, (p.to ? at(p.to) : at(S.today())) + 1)] : null;
  }
  /** 經歷：這一項在哪一段（和別的一起看）。get() → { id, span }。 */
  function cvStrip(get) {
    return stripBox("years", function () {
      var f = get(), me = cvRange(f.span), list = C.cvs(S.items()).filter(function (x) { return x.id !== f.id; }).map(function (x) { return cvRange(C.cvRead(x).span); }).filter(Boolean), all = list.concat(me ? [me] : []);
      if (!me) return null;
      var lo = Math.min.apply(null, all.map(function (x) { return x[0]; })), hi = Math.max.apply(null, all.map(function (x) { return x[1]; }));
      lo = Math.floor((lo - 1) / 12) * 12 + 1; hi = Math.max(lo + 12, Math.ceil((hi - 1) / 12) * 12 + 1);         // 從一月到一月
      function pos(v) { return (v - lo) / (hi - lo); }
      var years = (hi - lo) / 12, ticks = [];
      for (var i = 0; i <= years; i++) ticks.push(i / years);
      return { ax: [String((lo - 1) / 12), String((hi - 1) / 12)], ticks: ticks, marks: list.map(function (x) { return { at: pos(x[0]), to: pos(x[1]) }; }), me: { at: pos(me[0]), to: pos(me[1]) }, say: "" };
    });
  }

  function openOuter(e) {
    openDialog(e.text, function (dlg) {
      add(dlg, [h("p", { text: C.fmtRel(e.date, S.today()) + (e.to ? " 到 " + C.fmtRel(e.to, S.today()) : "") + (e.at ? "　" + e.at + (e.end ? " 到 " + e.end : "") : e.to ? "" : "　整天") }),
        h("p", { class: "say", text: "這是在 Tallomi 打的行程，要在 Tallomi 修改或刪除。" + (S.mode === "pc" ? "" : "這支手機上次和電腦同步：" + (Y.last ? C.fmtRel(C.ymd(new Date(Y.last)), S.today()) + " " + C.hm(new Date(Y.last)) : "還沒有") + "。") }),
        h("div", { class: "acts" }, talGo({ date: e.date }, "到 Tallomi 修改", "btn primary"), h("button", { class: "btn", type: "button", "data-first": true, text: "關閉", onclick: closeDialog }))]);
    });
  }

  function kindChips(get, set) {
    var wrap = h("div", { class: "chips" });
    function paint() {
      wrap.textContent = "";
      C.KINDS.forEach(function (k) {
        add(wrap, h("button", { class: "chip", type: "button", "aria-pressed": get() === k.id ? "true" : "false", text: k.name,
                                onclick: function () { set(k.id); paint(); } }));
      });
    }
    paint();
    return wrap;
  }

  function openNote(id) {
    var n = S.map[id];
    if (!n || n.x) return;
    var old = draft.edits[id], was = old && old.v === C.verOf(n) ? old.text : null;      // 上次改到一半就被關掉的
    function drop() { delete draft.edits[id]; keepHalf(); }
    var f = { text: was === null ? n.text : was, kind: n.kind, date: n.date, time: n.time, pics: n.pics || [], files: n.files || [] };
    openDialog("修改日誌", function (dlg, api) {
      var ta = h("textarea", { class: "box-input", rows: "5", "data-first": true, "aria-label": "日誌內容", value: f.text });
      ta.addEventListener("input", function () {
        f.text = ta.value; api.dirty();
        delete draft.edits[id];
        if (f.text !== n.text) draft.edits[id] = { v: C.verOf(n), text: f.text };
        var ids = Object.keys(draft.edits);
        if (ids.length > 3) delete draft.edits[ids[0]];
      });
      if (was !== null) api.dirty();
      function rest() { return JSON.stringify([f.kind, f.date, f.time, f.pics, f.files]); }
      var rest0 = rest();
      api.keeps(function () { return !draft.edits[id] ? "" : rest() === rest0 ? "all" : "some"; });
      var d = h("input", { class: "pick", type: "date", "aria-label": "日期", value: f.date });
      var t = h("input", { class: "pick", type: "time", "aria-label": "時間", value: f.time });
      d.addEventListener("change", function () { if (C.isYmd(d.value)) { f.date = d.value; api.dirty(); } });
      t.addEventListener("change", function () { if (C.isHm(t.value)) { f.time = t.value; api.dirty(); } });
      var err = h("p", { class: "say", hidden: true, text: "內容不能是空的。要拿掉請按「刪除」。" });
      var pics = picBox(function () { return f.pics; }, function (v) { f.pics = v; api.dirty(); }, ta);
      var files = fileBox(function () { return f.files; }, function (v) { f.files = v; api.dirty(); }, ta, pics);
      add(dlg, [ta, was === null ? null : h("p", { class: "say small", "data-half": "1", text: "接著上次改到一半的。不要的話按「取消」。" }), pics.strip, files.list, err,
        h("label", { class: "lab", text: "種類" }), kindChips(function () { return f.kind; }, function (v) { f.kind = v; api.dirty(); }),
        h("label", { class: "lab", text: "時間" }), h("div", { class: "row-line" }, d, t),
        h("div", { class: "acts" },
          h("button", { class: "btn primary", type: "button", text: "儲存", onclick: function () {
            var next = C.edit(n, f, S.ctx());
            if (!next) { err.hidden = false; ta.focus(); return; }
            saveNote(next).then(function () { drop(); closeDialog(); }, function () {});
          } }),
          h("button", { class: "btn", type: "button", text: "取消", onclick: function () { drop(); closeDialog(); } }), pics.button, files.button,
          h("span", { class: "grow" }),
          h("button", { class: "btn danger", type: "button", text: "刪除", onclick: function () { drop(); closeDialog(); removeWithUndo(n, "這筆日誌"); } }))]);
    });
  }

  // ------------------------------------------------------------ 共用的列
  /** 頁首下面那幾段（「今天 2 項　逾期 1 項」）：放不下時從段和段的中間換行。 */
  function bitsLine(bits, none) { return h("p", { class: "subtitle" }, bits.length ? bits.map(function (b, i) { return [i ? "　" : "", h("span", { class: "nb", text: b })]; }) : none); }

  /** 日期、時間不從中間斷開（以前會變成「每週回顧 2026-12-」換行「28」）：包成一段不換行的，字一個都不變。 */
  var SOLID = /\d{4}[-\/]\d{1,2}[-\/]\d{1,2}|\d{1,2}:\d{2}(?:\s?[-–~]\s?\d{1,2}:\d{2})?/g;
  function solid(text) {
    var out = [], at = 0;
    text = String(text);
    text.replace(SOLID, function (m, i) { if (i > at) out.push(text.slice(at, i)); out.push(h("span", { class: "nb", text: m })); at = i + m.length; return m; });
    out.push(text.slice(at));
    return out;
  }

  /** 幾個只能選一個、都放得下的：一條軌道、選到的那格浮起來。實心的顏色留給「按了會做事」的按鈕，看得出來哪個是選項。
   *  list：[[值, 名字]]；attr：給測試和樣式認的 data-…（可以不給）。 */
  function segBox(name, list, cur, pick, attr) {
    return h("div", { class: "seg pick-seg", role: "group", "aria-label": name }, list.map(function (x) {
      var p = { type: "button", "aria-pressed": cur === x[0] ? "true" : "false", text: x[1], onclick: function () { pick(x[0]); } };
      if (attr) p[attr] = String(x[0]);
      return h("button", p);
    }));
  }

  /** 一排選項放不下就左右滑，不要疊成兩排（手機；電腦照舊往下排）。哪一邊還有，哪一邊就淡出。 */
  var rowAt = {};
  function oneRow(el, key) {
    el.classList.add("one");
    el.setAttribute("data-one", key);
    el.addEventListener("scroll", function () { rowAt[key] = el.scrollLeft; rowEnds(el); }, { passive: true });
    return el;
  }
  function rowEnds(el) {
    var l = el.scrollLeft > 4, r = el.scrollLeft + el.clientWidth < el.scrollWidth - 4, v = l && r ? "both" : l ? "left" : r ? "right" : "";
    if (el.getAttribute("data-more") !== v) el.setAttribute("data-more", v);
  }
  /** 畫好以後：回到剛剛滑到的地方，選到的那個一定看得到。 */
  function placeRows() {
    [].forEach.call($main.querySelectorAll(".one"), function (el) {
      var on = el.querySelector('[aria-pressed="true"]'), was = rowAt[el.getAttribute("data-one")] || 0;
      if (was) el.scrollLeft = was;
      if (on && el.scrollWidth > el.clientWidth) {
        var a = on.offsetLeft - 28, b = on.offsetLeft + on.offsetWidth + 28 - el.clientWidth;
        if (el.scrollLeft > a) el.scrollLeft = Math.max(0, a); else if (el.scrollLeft < b) el.scrollLeft = b;
      }
      rowEnds(el);
    });
  }

  function label(text, count, extra) {
    return h("div", { class: "row label" + (extra ? " " + extra : "") }, h("div", { class: "gut" }),
             h("div", { class: "body" }, h("h2", { text: text }), count ? h("span", { class: "count", text: count }) : null));
  }

  function hint(text) {
    return h("div", { class: "row hint" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("p", { class: "empty", text: text })));
  }

  /** 展開／收起：整列都可以點。 */
  function foldRow(key, open, text) {
    var row = h("div", { class: "row fold tap", "aria-expanded": open ? "true" : "false" },
                h("div", { class: "gut" }, icon(open ? "up" : "down")), h("div", { class: "body", text: text }));
    return tap(row, function () { state.fold[key] = !open; render(true); });
  }

  function endRow() { return h("div", { class: "row end" }, h("div", { class: "gut" }), h("div", { class: "body" })); }

  // ------------------------------------------------------------ 用途：畫面上用哪一套字（words.js）
  var W = V.get("life"), wordsFor = "";
  function use() { var u = S.getPref("use", ""); return V.has(u) ? u : V.guess(S.items()); }
  function useWords() {
    var u = use();
    if (u === wordsFor) return;
    wordsFor = u; W = V.get(u);
    C.setWords(W);
  }

  function gearBtn() {                                         // 手機：設定在「今天」的右上角（下面的選單留給每天會按的五個）
    return iconBtn("gear", backupDue() ? "設定（該備份了）" : "設定", function () { go("#/settings"); }, "gear-btn" + (backupDue() ? " due" : ""));
  }

  /** 第一次用：一次只問一件事——記什麼 → 第一項待辦 → 寫一句 → 挑樣子。隨時可以跳過；寫了不少就不再出現。 */
  function starter(items) {
    if (S.demo || S.getPref("started", "")) return null;
    if (items.length > 12) { S.setPref("started", "1"); return null; }
    function has(t) { return items.some(function (x) { return x.t === t; }); }
    var step = !S.getPref("use", "") ? 0 : !has("todo") ? 1 : !has("note") && !S.getPref("skip-note", "") ? 2 : 3, box = h("div", { class: "starter", role: "note", "data-step": String(step) });
    function end() { S.setPref("started", "1"); render(false); }
    function focus(key) { var el = $main.querySelector('[data-keep="' + key + '"]'); if (el) el.focus(); }
    add(box, h("div", { class: "steps", "aria-label": "第 " + (step + 1) + " 步，一共 4 步" }, [0, 1, 2, 3].map(function (i) { return h("i", { class: i <= step ? "on" : "" }); })));
    if (step === 0) {
      add(box, [h("h2", { text: "你想用它記什麼？" }), h("div", { class: "uses" }, V.USES.map(function (u) {
        return h("button", { type: "button", "data-use": u[0], onclick: function () { S.setPref("use", u[0]); render(true); focus("start-todo"); } }, h("span", { class: "blank-ico" }, svg(u[0] === "lab" ? "sample" : u[0])), h("b", { text: u[1] }), h("span", { text: u[2] }));
      })), h("p", { class: "say", text: "之後在「設定」隨時可以換。內容只存在這台裝置，不用帳號。" })]);
    } else if (step === 1) {
      var input = h("input", { class: "box-input", type: "text", "data-keep": "start-todo", enterkeyhint: "done", maxlength: String(C.MAX.todo), placeholder: W.todos[0], "aria-label": "第一項待辦" });
      var put = function (text) { if (!addTodo(text, S.today())) input.focus(); };
      input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); put(input.value); } });
      add(box, [h("h2", { text: "今天要做什麼？先記一件" }), h("div", { class: "start-line" }, input, h("button", { class: "btn primary", type: "button", text: "加進今天", onclick: function () { put(input.value); } })),
        h("div", { class: "chips" }, W.todos.map(function (t) { return h("button", { class: "chip", type: "button", text: t, onclick: function () { put(t); } }); })),
        h("p", { class: "say", text: "直接打「" + W.smart + "」，它會自己排好時間。" })]);
    } else if (step === 2) {
      var ta = h("textarea", { class: "box-input", rows: "2", "data-keep": "start-note", maxlength: String(C.MAX.text), placeholder: V.ask(use(), Math.round(C.parseYmd(S.today()) / 86400000)), "aria-label": "第一筆日誌", value: draft.note });
      ta.addEventListener("input", function () { draft.note = ta.value; grow(ta); });
      var newest = items.filter(function (x) { return x.t === "todo"; }).sort(function (a, b) { return b.c - a.c; })[0];
      add(box, [h("h2", { text: "記好了！" }), h("div", { class: "mini" }, todoRow(newest, { date: true })), h("p", { class: "say", text: "做完就點前面的圓圈。要不要也寫一句今天的事？" }), ta, h("div", { class: "acts" },
        h("button", { class: "btn primary", type: "button", text: "寫好了", onclick: function () {
          var n = C.makeNote({ text: ta.value, date: S.today() }, S.ctx());
          if (!n) { ta.focus(); return; }
          draft.note = "";
          saveNote(n).catch(function () { draft.note = n.text; render(true); });
        } }), h("button", { class: "btn", type: "button", text: "今天先不寫", onclick: function () { S.setPref("skip-note", "1"); render(true); } }))]);
    } else {
      add(box, [h("h2", { text: "最後，挑一個喜歡的樣子" }), looksRow(), h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "開始用", onclick: function () { end(); burst(); } }),
        h("button", { class: "btn", type: "button", text: "換顏色、放自己的圖片", onclick: function () { S.setPref("started", "1"); go("#/settings"); } }))]);
    }
    if (step < 3) add(box, h("div", { class: "quiet" }, S.mode === "pwa" && !Y.on ? h("button", { type: "button", text: "先看示範", onclick: function () { root.location.href = root.location.pathname + "?demo=" + (S.getPref("use", "") || "life"); } }) : null,
      h("button", { type: "button", text: "不用教我", onclick: end })));
    return box;
  }

  /** 今天頁的一句話（一次只出現一句，都可以關掉）：久沒來或過期的太多 → 一鍵收拾；週初 → 上週做了什麼；寫了幾筆還沒用過 # → 教一次。 */
  function nudge(items, t, today) {
    function card(key, val, title, say, acts) {
      if (S.getPref(key, "") === val) return null;
      return h("div", { class: "nudge", role: "note" }, h("div", { class: "nudge-tx" }, h("b", { text: title }), say ? h("p", { text: say }) : null, h("div", { class: "acts" }, acts)),
        iconBtn("close", "知道了", function () { S.setPref(key, val); render(true); }));
    }
    function btn(text, fn, main) { return h("button", { class: "btn small" + (main ? " primary" : ""), type: "button", text: text, onclick: fn }); }
    var late = t.late, w = C.weekOf(today).from, out = null;
    if (late.length >= 3 || (state.gap >= 3 && late.length)) {
      out = card("tidy", today, (state.gap >= 3 ? "好久不見！" : "") + "有 " + late.length + " 項過了日期", "不用補做，重新排一下就好。", [
        btn("都改到今天", function () { saveMany([].concat.apply([], late.map(function (it) { return C.moveTodo(S.map, it.id, today, S.ctx()); })), "已把 " + late.length + " 項改到今天"); }, true),
        btn("先不排日期", function () { saveMany([].concat.apply([], late.map(function (it) { return it.rep ? C.skipTodo(S.map, it.id, S.ctx()) : C.moveTodo(S.map, it.id, "", S.ctx()); })), "收到「沒排日期」了，想做再排" + (late.some(function (it) { return it.rep; }) ? "；會重複的排到下一次" : "")); }),
        btn("逐項看", function () { go("#/todos"); })]);
    }
    var due = items.filter(function (it) { return it.t === "todo" && !it.done && it.fix && it.fix.auto && it.date === C.addDays(today, 1); });
    if (!out && due.length) {
      var all = due.reduce(function (n, it) { return n + (it.fix.amt || 0); }, 0);
      out = card("auto-due", today, "明天自動扣款" + (all ? " " + C.fmtAmt(all) + " 元" : ""), due.map(function (it) { return it.text; }).join("、").slice(0, 60) + "。帳戶記得留錢。", [btn("看每月固定", function () { go("#/monthly"); })]);
    }
    if (!out && C.diffDays(w, today) <= 2) {
      var last = C.week(items, C.addDays(w, -7), today);
      if (last.done.length + last.notes.length >= 3) {
        out = card("wk", w, "上週" + (last.done.length ? "做完 " + last.done.length + " 項" : "") + (last.done.length && last.notes.length ? "，" : "") + (last.notes.length ? "寫了 " + last.notes.length + " 筆" : ""), "", [
          btn("回頭看看", function () { S.setPref("wk", w); go("#/week/" + last.from); }, true)]);
      }
    }
    if (!out && items.length >= 5 && !items.some(function (it) { return (it.tags || []).length; })) {
      out = card("tag-tip", "1", "東西開始變多了", "寫的時候打上 #" + W.tag + "，跟它有關的就會自動收在同一頁（下面的「" + W.unit + "」）。", [
        btn("試一次", function () { S.setPref("tag-tip", "1"); draft.quickText = "#"; openQuick("note"); }, true)]);
    }
    return out;
  }

  // ------------------------------------------------------------ 那一天
  function viewDay() {
    var today = S.today(), day = state.day, items = S.items();
    var t = C.dayTodos(items, day, today), notes = C.dayNotes(items, day), d = C.parseYmd(day);
    var rel = C.diffDays(today, day);
    var relText = rel === 0 ? "今天" : rel === 1 ? "明天" : rel === -1 ? "昨天" : rel > 0 ? rel + " 天後" : (-rel) + " 天前";

    var gem = isGem(), pic = gem && album.on();
    var head = h("header", { class: "sheet-head with-gear" + (gem ? " hero" : "") }, gem ? h("div", { class: "hero-art", title: pic ? null : "今天的摩爾紋：兩層晶格轉 " + Z.angle(day) + "°" }, pic ? null : scene(day, 800, 300, 2)) : null,
      h("div", { class: "head-main" },
        h("h1", { class: "date-num", "aria-label": C.fmtLong(day), text: (d.getMonth() + 1) + "/" + d.getDate() }),
        h("p", { class: "date-sub" }, h("span", { class: "rel", text: relText }), d.getFullYear() + " 年　星期" + C.weekday(day))),
      h("div", { class: "head-tools" },
        rel !== 0 ? h("button", { class: "btn small", type: "button", text: "回到今天", onclick: function () { go("#/day"); } }) : null,
        iconBtn("left", "前一天", function () { go("#/day/" + C.addDays(day, -1)); }),
        iconBtn("right", "後一天", function () { go("#/day/" + C.addDays(day, 1)); }),
        iconBtn("cal", "月曆", openCalendar, "only-narrow"),
        iconBtn("search", "找東西", openFind, "only-phone")), gearBtn());
    T.flick(head, function () { go("#/day/" + C.addDays(day, -1)); }, function () { go("#/day/" + C.addDays(day, 1)); });

    var rows = h("div", { class: "rows" }), top = rows, line = h("div"), todo = h("div"), note = h("div"), old = h("div");      // 每一塊先各自排好，最後照使用者排的順序接起來
    var left = t.open.length + t.late.length, pairs = rel === 0 ? C.twins(S.map) : [];
    if (pairs.length) add(rows, tap(h("div", { class: "row fold tap twins" }, h("div", { class: "gut" }, icon("repeat")),
      h("div", { class: "body", text: pairs.length + " 項在兩台裝置同時改過，點這裡選要留哪一版" })), function () { openTwins(pairs[0].copy.id); }));
    rows = line;
    if (rel === 0) add(rows, togoRow(items, today));
    add(rows, dayLine(day));
    rows = todo;
    var tops = rel === 0 ? C.topOf(t, today) : [], here = function (x) { return tops.indexOf(x) < 0; };
    if (tops.length) {
      add(rows, label("最重要的", ""));
      tops.forEach(function (x) { add(rows, todoRow(x, { top: true })); });
    }
    if (hasEvents()) {
      var evs = C.dayEvents(items, S.tal.items, day);
      add(rows, h("div", { class: "row label back ev-head" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("h2", { text: "行程" }), h("span", { class: "count", text: evs.length ? evs.length + " 個" : "這天沒有" }), h("span", { class: "grow" }),
        h("button", { class: "btn small", type: "button", text: "加行程", onclick: function () { openQuick("event"); } }))));
      evs.forEach(function (e) { add(rows, eventRow(e)); });
    }
    var todoHead = label("待辦", left ? left + " 項還沒做" : (t.done.length ? "都做完了" : ""), rel === 0 ? "with-btn" : "");
    if (rel === 0) add(todoHead.lastChild, [h("span", { class: "grow" }), h("button", { class: "btn small", type: "button", "data-dump-open": "day", text: "一次記好幾件", onclick: openDump })]);
    add(rows, todoHead);

    var input = h("input", { class: "line-input", type: "text", "data-keep": "day-todo", enterkeyhint: "done", maxlength: String(C.MAX.todo),
                             placeholder: rel === 0 ? "新增今天的待辦" : "新增" + relText + "的待辦", "aria-label": "新增待辦", value: draft.todo });
    function submitTodo() {
      var text = input.value;
      draft.todo = "";                                         // 存的時候畫面會馬上重畫：要先清掉，新的輸入框才是空的
      if (!addTodo(text, day)) { draft.todo = text; input.focus(); return; }
      input.value = "";
    }
    input.addEventListener("input", function () { draft.todo = input.value; });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); submitTodo(); } });
    add(rows, h("div", { class: "row add" }, h("div", { class: "gut" }, icon("plus")),
                h("div", { class: "body" }, input, h("button", { class: "btn small", type: "button", text: "新增", onclick: submitTodo }))));

    t.late.filter(here).forEach(function (x) { add(rows, todoRow(x, { top: rel === 0 })); });
    t.open.filter(here).forEach(function (x) { add(rows, todoRow(x, { top: rel === 0 })); });
    if (!left && !t.done.length) add(rows, hint(rel === 0 ? "今天還沒有要做的事。打「" + W.smart + "」，它會自己排好時間。" : "這一天還沒有待辦。"));
    if (t.done.length) {
      var key = "done:" + day, open = state.fold[key];
      if (open === undefined) open = t.done.length <= 4;
      add(rows, foldRow(key, open, "做完了 " + t.done.length + " 項"));
      if (open) t.done.forEach(function (x) { add(rows, todoRow(x)); });
    }

    rows = note;
    add(rows, label("日誌", notes.length ? notes.length + " 筆" : ""));
    notes.forEach(function (n) { add(rows, noteRow(n)); });
    if (!notes.length) add(rows, hint(W.noteHint));

    var ta = h("textarea", { class: "area", rows: "1", "data-keep": "day-note", maxlength: String(C.MAX.text),
                             placeholder: rel === 0 && !notes.length ? V.ask(use(), Math.round(C.parseYmd(today) / 86400000)) : "寫一筆日誌", "aria-label": "寫一筆日誌", value: draft.note });
    function submitNote() {
      var n = C.makeNote({ text: ta.value, pics: draft.notePics, files: draft.noteFiles, kind: draft.noteKind, date: day }, S.ctx());
      if (!n) { ta.focus(); return; }
      if (saving) return;
      var was = [draft.note, draft.notePics, draft.noteFiles];
      draft.note = ""; draft.notePics = []; draft.noteFiles = [];
      saveNote(n).catch(function () { draft.note = was[0]; draft.notePics = was[1]; draft.noteFiles = was[2]; render(true); });
    }
    var pics = picBox(function () { return draft.notePics; }, function (v) { draft.notePics = v; composer.classList.add("open"); }, ta);
    var files = fileBox(function () { return draft.noteFiles; }, function (v) { draft.noteFiles = v; composer.classList.add("open"); }, ta, pics);
    function template() {
      openTemplates(function (t) {
        var got = C.useTemplate(draft.note, t.text);
        draft.note = got.text;
        if (t.kind && draft.noteKind === "log") draft.noteKind = t.kind;
        render(true);
        var el = $main.querySelector('[data-keep="day-note"]');
        if (el) { grow(el); caretAt(el, got.at); el.scrollIntoView({ block: "center" }); }
      });
    }
    ta.addEventListener("input", function () { draft.note = ta.value; grow(ta); });
    ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !composing(e)) { e.preventDefault(); submitNote(); } });
    var composer = h("div", { class: "row add composer" + (draft.note || draft.notePics.length || draft.noteFiles.length ? " open" : "") }, h("div", { class: "gut" }, icon("plus")),
                h("div", { class: "body" }, ta, pics.strip, files.list,
                  h("div", { class: "tools" }, kindChips(function () { return draft.noteKind; }, function (v) { draft.noteKind = v; }),
                    h("button", { class: "btn primary small", type: "button", text: "記下來", onclick: submitNote }),
                    pics.button, files.button, iconBtn("form", "日誌範本", template))));
    ta.addEventListener("focus", function () { composer.classList.add("open"); });      // 種類：開始寫才出現；出現了就不再收，才不會按到一半不見
    add(rows, composer);
    var back = rel === 0 ? C.lookBack(items, today) : null;
    rows = old;
    if (back) {
      add(rows, h("div", { class: "row label back" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("h2", { text: back.say }),
        h("button", { class: "btn small", type: "button", text: "看那一天", onclick: function () { go("#/day/" + back.date); } }))));
      add(rows, noteRow(back.note));
    }
    root.setTimeout(function () { if (doc.contains(ta)) grow(ta); }, 0);
    var first = rel === 0 ? starter(items) : null;
    if (first) return h("section", { class: "sheet" }, head, first);        // 第一次打開：畫面上只有一件事要做
    var sheet = h("section", { class: "sheet" }, head), said = rel === 0 ? nudge(items, t, today) : null, bits = { line: line, todo: todo, note: note, back: old }, cur = null;
    function card() { if (!cur) { cur = h("div", { class: "rows" }); add(sheet, [said, cur]); said = null; if (top.firstChild) move(top, cur); } return cur; }
    function move(from, to) { while (from.firstChild) to.appendChild(from.firstChild); }
    dayParts().forEach(function (p) {
      if (!p.on && !(p.id === "note" && (draft.note.trim() || draft.notePics.length || draft.noteFiles.length))) return;      // 寫到一半的日誌不能看不到
      if (bits[p.id]) { if (bits[p.id].firstChild) move(bits[p.id], card()); return; }
      if (!gem) return;
      var tiles = deck(day, today, items, t, p.id);
      if (tiles) { add(sheet, tiles); if (cur) add(cur, endRow()); cur = null; }
    });
    if (cur || !sheet.querySelector(".rows")) add(card(), endRow());
    return sheet;
  }

  // ------------------------------------------------------------ 「今天」要看哪幾塊、照什麼順序（v0.55.0；只記在這台裝置）
  var PARTS = [["sum", "圓圈和這一週"], ["quick", "快捷按鈕"], ["line", "倒數、時間線"], ["todo", "待辦、行程"], ["note", "日誌"], ["back", "以前的今天"]];
  /** 記的樣子：「sum,-quick,todo」，前面有減號的不顯示。沒看過的（以後新加的）照原本的位置放、先顯示。 */
  function dayParts() {
    var out = [], seen = {}, saved = S.getPref("day-parts", "");
    (saved ? saved.split(",") : []).forEach(function (x) {
      var on = x.charAt(0) !== "-", id = on ? x : x.slice(1), p = PARTS.filter(function (q) { return q[0] === id; })[0];
      if (p && !seen[id]) { seen[id] = 1; out.push({ id: id, name: p[1], on: on }); }
    });
    PARTS.forEach(function (p, i) { if (!seen[p[0]]) out.splice(saved ? Math.min(i, out.length) : out.length, 0, { id: p[0], name: p[1], on: true }); });
    if (!out.some(function (p) { return p.on && (p.id === "todo" || p.id === "note"); })) out.forEach(function (p) { if (p.id === "todo") p.on = true; });      // 待辦和日誌至少留一個
    return out;
  }
  function saveParts(l) {
    var v = l.map(function (p) { return (p.on ? "" : "-") + p.id; }).join(",");
    S.setPref("day-parts", v === PARTS.map(function (p) { return p[0]; }).join(",") ? "" : v);
    render(true);
  }
  function partsBox() {
    var gem = isGem(), all = dayParts(), l = all.filter(function (p) { return p.id === "sum" ? gem : p.id === "quick" ? gem && T.phone() : true; }), box = h("div", { class: "set", id: "day-parts" }, h("h2", { text: "「今天」要看哪幾塊" }),
      h("p", { text: "不看的收起來，常用的往上移。只換畫面，寫過的東西都還在。" }));
    var ul = h("div", { class: "day-parts", role: "list" });
    l.forEach(function (p, i) {
      function shift(d) {
        var other = l[i + d], a = all.indexOf(p), b = all.indexOf(other);
        all[a] = other; all[b] = p;
        saveParts(all);
        var el = $main.querySelector('[data-part="' + p.id + '"] [data-go="' + (d < 0 ? "up" : "down") + '"]');
        if (el && el.disabled) el = $main.querySelector('[data-part="' + p.id + '"] [data-go="' + (d < 0 ? "down" : "up") + '"]');
        if (el) el.focus({ preventScroll: true });
      }
      var only = p.on && (p.id === "todo" || p.id === "note") && !all.some(function (q) { return q !== p && q.on && (q.id === "todo" || q.id === "note"); });
      add(ul, h("div", { class: "day-part" + (p.on ? "" : " hide"), role: "listitem", "data-part": p.id },
        h("button", { class: "chip", type: "button", "data-go": "on", "aria-pressed": p.on ? "true" : "false", "aria-label": p.name + (p.on ? "，顯示" : "，收起來"), text: p.on ? "顯示" : "收起來",
                      onclick: function () { if (only) { toast("待辦和日誌至少留一個"); return; } p.on = !p.on; saveParts(all); } }),
        h("span", { class: "nm", text: p.name }),
        h("button", { class: "icon-btn", type: "button", "data-go": "up", disabled: i === 0, "aria-label": "把「" + p.name + "」往上移", onclick: function () { shift(-1); } }, icon("up")),
        h("button", { class: "icon-btn", type: "button", "data-go": "down", disabled: i === l.length - 1, "aria-label": "把「" + p.name + "」往下移", onclick: function () { shift(1); } }, icon("down"))));
    });
    add(box, ul);
    if (S.getPref("day-parts", "")) add(box, h("div", { class: "row-line" }, h("button", { class: "btn", type: "button", text: "排回原本的樣子", onclick: function () { S.setPref("day-parts", ""); render(true); } })));
    return box;
  }

  /** 「水晶」今天頁上面的小工具：做完多少的圓環、這一週七天、四顆常用的鈕。 */
  function deck(day, today, items, t, part_) {                  // part_："sum" 圈和這一週、"quick" 快捷按鈕
    if (part_ === "quick") {
      return day !== today ? null : h("div", { class: "deck deck-quick" }, h("div", { class: "tile gems" }, gemBtn("todos", "加待辦", function () { openQuick("todo"); }, true), gemBtn("journal", "寫日誌", function () { openQuick("note"); }),
        gemBtn("photo", "拍照", function () { openQuick("note"); var f = $layer.querySelector('input[type="file"]'); if (f) f.click(); }), gemBtn("cal", "這一週", function () { go("#/plan"); }), gemBtn("search", "找東西", openFind)));
    }
    var done = t.done.length, left = t.open.length + t.late.length, all = done + left, part = all ? done / all : 0, R = 30, round = 2 * Math.PI * R;
    function ring() {
      var s = doc.createElementNS(SVG, "svg");
      s.setAttribute("viewBox", "0 0 72 72"); s.setAttribute("aria-hidden", "true");
      ["track", "arc"].forEach(function (c) {
        var o = doc.createElementNS(SVG, "circle");
        o.setAttribute("cx", "36"); o.setAttribute("cy", "36"); o.setAttribute("r", String(R)); o.setAttribute("class", c);
        if (c === "arc") { o.setAttribute("stroke-dasharray", round); o.setAttribute("stroke-dashoffset", round * (1 - ringWas)); root.setTimeout(function () { o.setAttribute("stroke-dashoffset", round * (1 - part)); ringWas = part; }, 30); }
        if (c === "track" || all) s.appendChild(o);
      });
      return s;
    }
    var say = !all ? (day === today ? "今天還沒排事" : "這天沒有待辦") : !left ? "都做完了" : "還有 " + left + " 項";
    var week = C.weekDays(items, day, today), bars = h("div", { class: "bars" });
    week.forEach(function (w, i) {
      var n = w.done + w.open, k = n ? Math.max(.12, w.done / n) : 0, fill = h("i", { class: "fill" });
      fill.style.height = Math.round(k * 100) + "%";
      add(bars, h("button", { class: "bar" + (w.date === day ? " on" : "") + (w.date === today ? " now" : "") + (n || w.notes ? "" : " none"), type: "button", onclick: function () { go(w.date === today ? "#/day" : "#/day/" + w.date); },
        "aria-label": C.fmtShort(w.date) + " 星期" + "一二三四五六日"[i] + (n ? "，做完 " + w.done + " 項、共 " + n + " 項" : "") + (w.notes ? "，" + w.notes + " 筆日誌" : "") },
        h("span", { class: "tube" }, fill, w.notes ? h("i", { class: "dot" }) : null), h("span", { class: "wd", text: "一二三四五六日"[i] })));
    });
    function gemBtn(ico, name, fn, main) { return h("button", { class: "gem" + (main ? " main" : ""), type: "button", onclick: fn }, h("span", { class: "orb" }, svg(ico)), h("span", { class: "nm", text: name })); }
    return h("div", { class: "deck" },
      h("div", { class: "tile prog" + (all && !left ? " full" : "") }, h("div", { class: "ring" }, ring(), h("b", { text: all ? done + "/" + all : "–" })), h("div", { class: "tx" }, h("b", { text: say }), t.late.length ? h("span", { class: "late", text: t.late.length + " 項逾期" }) : h("span", { text: all && !left ? "辛苦了" : done ? "做完 " + done + " 項" : all ? "做完點圓圈" : "加一項試試" }))),
      h("div", { class: "tile week" }, h("span", { class: "cap", text: "這一週做完多少" }), bars));
  }
  var ringWas = 0;

  // ------------------------------------------------------------ 待辦（全部）
  function viewTodos() {
    var today = S.today(), items = S.items(), b = C.todoBuckets(items, today), s = C.stats(items, today);
    var parts = [];
    if (s.today) parts.push("今天 " + s.today + " 項");
    if (s.late) parts.push("逾期 " + s.late + " 項");
    if (s.someday) parts.push("沒排日期 " + s.someday + " 項");
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, pairTabs("todos"),
        bitsLine(parts, "沒有還沒做的事")),
      h("div", { class: "head-tools" }, h("button", { class: "btn small", type: "button", onclick: function () { go("#/monthly"); } }, icon("monthly"), "每月固定"),
        h("button", { class: "btn small", type: "button", "data-plan-open": "1", onclick: function () { go("#/plan"); } }, icon("cal"), "排一週"),
        !items.some(function (x) { return x.t === "todo"; }) ? null : h("button", { class: "btn small", type: "button", "aria-pressed": sel ? "true" : "false", text: sel ? "不選了" : "選取", onclick: function () { if (sel) pickEnd(); else pickMode(); } })));

    dress(head, function () {
      var since = C.addDays(today, -30);
      return X.todos({ late: b.late.length, open: b.today.length + b.tomorrow.length + b.later.length + b.someday.length, done: b.done.filter(function (x) { return x.doneOn > since; }).length }, 420, 150, root.innerWidth < 760);
    }, "一格一項：空心是還沒做的，實心是這 30 天做完的，正中間紅的是過了日子的。");
    var rows = h("div", { class: "rows" });
    var input = h("input", { class: "line-input", type: "text", "data-keep": "list-todo", enterkeyhint: "done", maxlength: String(C.MAX.todo),
                             placeholder: "新增待辦", "aria-label": "新增待辦", value: draft.listTodo });
    var when = h("div", { class: "chips when-line", role: "group", "aria-label": "排在哪一天" }), date = h("input", { class: "pick", type: "date", "aria-label": "選日期", value: draft.listDate });
    function paintWhen() {
      when.textContent = "";
      [["today", "今天"], ["tomorrow", "明天"], ["none", "沒排日期"], ["pick", "選日期"]].forEach(function (p) {
        add(when, h("button", { class: "chip", type: "button", "data-when": p[0], "aria-pressed": draft.listWhen === p[0] ? "true" : "false", text: p[1], onclick: function () { draft.listWhen = p[0]; paintWhen(); if (p[0] === "pick") date.focus(); } }));
      });
      if (draft.listWhen === "pick") add(when, date);
    }
    paintWhen();
    date.addEventListener("change", function () { draft.listDate = date.value; });
    function submit() {
      var w = draft.listWhen, d = w === "today" ? today : w === "tomorrow" ? C.addDays(today, 1) : w === "pick" ? date.value : "";
      if (w === "pick" && !C.isYmd(d)) { date.focus(); return; }
      var text = input.value;
      draft.listTodo = "";
      if (!addTodo(text, d)) { draft.listTodo = text; input.focus(); return; }
      input.value = "";
    }
    input.addEventListener("input", function () { draft.listTodo = input.value; });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); submit(); } });
    add(rows, h("div", { class: "row add" }, h("div", { class: "gut" }, icon("plus")),
                h("div", { class: "body" }, input, h("button", { class: "btn small", type: "button", text: "新增", onclick: submit }), when)));

    function section(title, list, opt, extra) {
      if (!list.length) return;
      add(rows, label(title, list.length + " 項", extra));
      list.forEach(function (x) { add(rows, todoRow(x, opt)); });
    }
    section("逾期", b.late, {}, "late");
    section("今天", b.today, {});
    section("明天", b.tomorrow, {});
    section("之後", b.later, { date: true });
    section("沒排日期", b.someday, {});
    if (!b.late.length && !b.today.length && !b.tomorrow.length && !b.later.length && !b.someday.length) {
      add(rows, b.done.length ? blank("done", "都做完了", "想到什麼再加就好。") : blank("todos", "還沒有要做的事", "不急著做的也可以先丟進來，例如「" + W.someday + "」，選「沒排日期」就不會催你。", "加一項", function () { var el = $main.querySelector('[data-keep="list-todo"]'); el.focus(); }));
    }
    if (b.done.length) {
      var open = !!state.fold.todosDone, limit = state.fold.todosDoneLimit || 50;
      add(rows, foldRow("todosDone", open, "做完的 " + b.done.length + " 項"));
      if (open) {
        b.done.slice(0, limit).forEach(function (x) { add(rows, todoRow(x, { doneOn: true })); });
        if (b.done.length > limit) {
          add(rows, tap(h("div", { class: "row fold tap" }, h("div", { class: "gut" }, icon("down")), h("div", { class: "body", text: "再顯示 50 項" })),
                        function () { state.fold.todosDoneLimit = limit + 50; render(true); }));
        }
      }
    }
    add(rows, endRow());
    return h("section", { class: "sheet" }, head, rows);
  }

  // ------------------------------------------------------------ 每月固定：繳費、投資扣款…設一次，每個月自己出現
  var GROUPS = [["pay", "繳費"], ["inv", "投資"], ["", "其他"]];
  var COMMON = ["房租", "電費", "水費", "網路費", "電話費", "信用卡", "保險", "定期定額"];
  function dayName(it) { var d = it.fix ? it.fix.day : +it.date.slice(8); return "每月" + (d === 31 ? "底" : " " + d + " 日"); }
  function monName(m) { return (m.slice(0, 4) === S.today().slice(0, 4) ? "" : m.slice(0, 4) + " 年 ") + +m.slice(5) + " 月"; }

  function viewMonthly() {
    var today = S.today(), now = today.slice(0, 7), mon = state.mon || now, items = S.items(), m = C.monthly(items, mon, today), any = items.some(function (x) { return x.t === "todo" && x.rep === "month"; });
    function to(x) { go("#/monthly" + (x === now ? "" : "/" + x)); }
    var late = m.rows.filter(function (r) { return r.state === "late"; }).length;
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, h("h1", { class: "title", text: "每月固定" }), h("p", { class: "date-sub" }, h("span", { class: "rel", text: mon === now ? "這個月" : "" }), monName(mon),
        m.sum.n ? [h("span", { class: "nb", text: "　" + (m.sum.open ? "還有 " + m.sum.open + " 項" : "都好了") }), late ? h("span", { class: "nb", text: "，" + late + " 項過了日子" }) : null] : null)),
      any ? h("div", { class: "head-tools wrap" }, duo("上個月", function () { to(C.shiftMonth(mon, -1)); }, "下個月", function () { to(C.shiftMonth(mon, 1)); }),
        h("button", { class: "btn primary", type: "button", text: "加一項", onclick: function () { openFixed(null); } })) : null);
    if (any) dress(head, function () {
      return X.dial(+C.monthDay(mon, 31).slice(8), mon === now ? +today.slice(8) : 0, m.rows.map(function (x) { return { day: +x.date.slice(8), done: x.state !== "open" && x.state !== "late" && x.state !== "plan", late: x.state === "late" }; }), 420, 150);
    }, "一圈是一個月，一點是一項；淡的是好了，指針是今天。");
    var rows = h("div", { class: "rows" }), s = m.sum;
    if (!any) {
      add(rows, blank("monthly", "每個月都要做的，設一次就好", "房租、信用卡、定期定額…到了那天會出現在「今天」，下個月自己再排。金額只存在你的裝置。", "加一項", function () { openFixed(null); }));
      add(rows, h("div", { class: "chips common" }, COMMON.map(function (t) { return h("button", { class: "chip", type: "button", text: t, onclick: function () { openFixed(null, t); } }); })));
      return h("section", { class: "sheet" }, head, rows);
    }
    if (s.pay || s.inv || s.other) add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "sums" },
      [["繳費", s.pay], ["投資", s.inv], ["其他", s.other], ["還沒處理", s.left]].filter(function (x) { return x[1]; }).map(function (x) {
        return h("div", { class: x[0] === "還沒處理" ? "left" : "" }, h("span", { text: x[0] }), h("b", { text: C.fmtAmt(x[1]) }));
      })))));
    m.rows.forEach(function (r) { add(rows, fixedRow(r, today)); });
    if (!m.rows.length) add(rows, hint(mon < now ? "這個月沒有紀錄。" : "這個月沒有固定的項目。"));
    add(rows, endRow());
    return h("section", { class: "sheet" }, head, rows);
  }

  function fixedRow(r, today) {
    var it = r.it, f = it.fix || {}, meta = [], row;
    meta.push(h("span", { class: r.state === "late" ? "late" : "", text: C.fmtShort(r.date) + "（" + C.weekday(r.date) + "）" + (r.state === "late" ? "　過了 " + C.diffDays(r.date, today) + " 天" : r.state === "done" ? "　" + (f.auto ? "應該扣好了" : C.fmtShort(it.doneOn) + " 好了") : "") }));
    if (f.auto) meta.push(h("span", { class: "kind lit", text: "自動扣款" }));
    if (f.grp === "inv") meta.push(h("span", { class: "kind exp", text: "投資" }));
    if (it.at && r.state !== "done") meta.push(h("span", { class: "rep" }, icon("bell"), it.at));
    if (r.state !== "plan" && talOn()) meta.push(talGo({ name: C.plain(it.text).slice(0, 120) }, "記到 Tallomi", "btn small to-tal"));      // 只帶名字，金額在 Tallomi 打
    row = h("div", { class: "row todo fixed" + (r.state === "done" ? " done" : r.state === "plan" ? " coming" : ""), "data-id": it.id },
      r.state === "plan" ? h("div", { class: "gut" }, icon("repeat")) : checkBox(it, function () { return row; }),
      tapRow(h("div", { class: "body" }, h("div", { class: "text" }, rich(it.text)), h("div", { class: "meta" }, meta)), function () { openFixed(it); }),
      h("div", { class: "amt", text: f.amt ? C.fmtAmt(f.amt) : "" }));
    return row;
  }

  /** 加／改每月固定的一項。it = null 是新的；做完的那個月只能改名字和金額（日子已經過了）。 */
  function openFixed(it, name) {
    var today = S.today(), old = (it && (it.fix || { day: +it.date.slice(8), mon: it.date.slice(0, 7) })) || null, picked = !!it, dayPicked = !!it;
    var f = { text: it ? it.text : name || "", grp: old ? old.grp || "" : C.guessGrp(name), day: old ? old.day : +today.slice(8), amt: old && old.amt ? String(old.amt) : "", auto: !!(old && old.auto), at: it ? it.at || "" : "", cd: it ? it.cd : undefined, next: false };
    openDialog(it ? "每月固定" : "加一項每月固定", function (dlg, api) {
      var input = h("input", { class: "box-input", type: "text", maxlength: String(C.MAX.todo), "data-first": !name, placeholder: "例如：房租、信用卡、定期定額", "aria-label": "名字", value: f.text });
      var amt = h("input", { class: "box-input amt-in", type: "text", inputmode: "numeric", "data-first": !!name, placeholder: "可以不填", "aria-label": "金額", value: f.amt ? C.fmtAmt(+f.amt) : "" });
      var day = h("select", { class: "pick", "aria-label": "每月幾號" }), err = h("p", { class: "say", hidden: true }), grpBox = h("div", { class: "chips" }), autoBox = h("div"), fromBox = h("div");
      for (var d = 1; d <= 31; d++) add(day, h("option", { value: String(d), text: d === 31 ? "月底" : d + " 日" }));
      day.value = String(f.day);
      function chips(box, list, get, set) {
        box.textContent = "";
        list.forEach(function (x) { add(box, h("button", { class: "chip", type: "button", "aria-pressed": get() === x[0] ? "true" : "false", text: x[1], onclick: function () { set(x[0]); api.dirty(); paint(); } })); });
      }
      function two(box, name, list, get, set) { box.textContent = ""; add(box, segBox(name, list, get(), function (v) { set(v); api.dirty(); paint(); })); }
      var remind = remindRow(function () { return f.at; }, function (v) { f.at = v; api.dirty(); }, function () { return true; });
      function paint() {
        chips(grpBox, GROUPS, function () { return f.grp; }, function (v) { f.grp = v; picked = true; });
        two(autoBox, "怎麼處理", [[false, "我自己處理"], [true, "自動扣款"]], function () { return !!f.auto; }, function (v) { f.auto = v; });
        fromBox.textContent = "";
        if (it) return;
        var here = C.monthDay(today.slice(0, 7), f.day);
        if (here < today) {                                    // 這個月的日子已經過了：問一次，免得一加進來就是逾期
          var box = h("div");
          add(fromBox, [h("label", { class: "lab", text: "這個月的（" + C.fmtShort(here) + "）" }), box]);
          two(box, "這個月的", [[false, "已經好了"], [true, "還沒"]], function () { return f.owe; }, function (v) { f.owe = v; });
        }
      }
      f.owe = false;
      input.addEventListener("input", function () { f.text = input.value; api.dirty(); if (!picked) { var g = C.guessGrp(f.text); if (g !== f.grp) { f.grp = g; paint(); } } });
      amt.addEventListener("input", function () { f.amt = amt.value; api.dirty(); });
      amt.addEventListener("blur", function () { var n = C.readAmt(amt.value); if (n) amt.value = C.fmtAmt(n); });
      var line = monthStrip(function () { return { id: it ? it.id : "", day: f.day }; });
      day.addEventListener("change", function () { f.day = +day.value; api.dirty(); paint(); line.paint(); });
      function submit() {
        var n = C.readAmt(f.amt);
        if (!f.text.trim()) { err.textContent = "先寫是什麼，例如「房租」。"; err.hidden = false; input.focus(); return; }
        if (String(f.amt).trim() && !n) { err.textContent = "金額只要數字，例如 12000；不想記就空白。"; err.hidden = false; amt.focus(); return; }
        var mon = it ? old.mon : C.monthDay(today.slice(0, 7), f.day) < today && !f.owe ? C.shiftMonth(today.slice(0, 7), 1) : today.slice(0, 7);
        var fix = { day: f.day, mon: mon, amt: n || undefined, auto: f.auto ? 1 : undefined, grp: f.grp || undefined };
        var next = it ? C.edit(it, { text: f.text, at: f.at, cd: f.cd, fix: fix, date: it.done || f.day === old.day ? it.date : C.monthDay(mon, f.day) }, S.ctx())
          : C.makeTodo({ text: f.text, date: C.monthDay(mon, f.day), rep: "month", at: f.at, cd: f.cd, fix: fix }, S.ctx());
        if (!next) return;
        closeDialog();
        fresh = it ? "" : next.id;
        save([next]);
        if (!it) toast(dayName(next) + "　" + next.text.slice(0, 24) + "，下一次是 " + C.fmtRel(next.date, today));
      }
      input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); submit(); } });
      amt.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); submit(); } });
      add(dlg, [input, err, h("div", { class: "two" }, h("div", null, h("label", { class: "lab", text: "每月幾號" }), day), h("div", null, h("label", { class: "lab", text: "金額（元）" }), amt)), line.el,
        h("label", { class: "lab", text: "哪一種" }), grpBox, h("label", { class: "lab", text: "怎麼付" }), autoBox, h("p", { class: "say small", text: "自動扣款的：前一天提醒你帳戶留錢，過了那天就當作扣好了。" }), fromBox,
        it && it.done ? null : [remind.el, togoChip(function () { return f.cd; }, function (v) { f.cd = v; api.dirty(); })],
        it && !it.done ? h("p", { class: "say small", text: "改了以後，之後每個月都用新的；以前的紀錄不變。" }) : null,
        h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: it ? "儲存" : "加進去", onclick: submit }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }), h("span", { class: "grow" }),
          it && !it.done ? h("button", { class: "btn", type: "button", "data-skip": "1", text: "這次跳過", onclick: function () { closeDialog(); skipOnce(S.map[it.id]); } }) : null,
          it ? h("button", { class: "btn danger", type: "button", text: it.done ? "刪掉這筆紀錄" : "以後不用了", onclick: function () { closeDialog(); removeWithUndo(it, it.done ? "這筆紀錄" : "，以後每個月都不會再出現"); } }) : null)]);
      if (it && it.done) day.disabled = true;
      paint();
    });
  }

  /** 自動扣款的：日子過了就排下個月（打開、換日、別台同步進來時）。示範也照做，只在記憶體裡。 */
  function settle() {
    var list = C.settleAuto(S.items(), S.map, S.ctx());
    if (list.length) save(list);
  }

  // ------------------------------------------------------------ 日誌（時間軸）
  function pageRow(p, face) {
    var has = C.pageKinds(p), first = p.title || C.plain(p.text).trim().split("\n")[0] || "（空白）";
    var rest = p.title ? p.text.trim() : p.text.trim().split("\n").slice(1).join("\n").trim();
    var kind = has.sop || has.list ? "sop" : has.par ? "par" : "", all = Math.min(200, has.sop || 0), did = all ? unpackRun(readRun(p.id, all).on, all).filter(Boolean).length : 0;       // 今天做到第幾步
    var row = h("div", { class: "row page tap" + (face ? " card" : ""), "data-id": p.id }, face ? h("div", { class: "face" }, crystal(X.mini(kind, has.sop || has.list || has.par, has.sop ? did : has.list ? has.did : 0), 140, 46)) : null,
      h("div", { class: "gut" }, p.pin ? icon("pin") : null),
      h("div", { class: "body" }, h("div", { class: "title-line" }, solid(first)),
        rest ? h("div", { class: "excerpt", text: C.plain(rest).replace(/\n\s*\n/g, "\n").slice(0, 200) }) : null,
        h("div", { class: "meta" }, did && did < all ? h("span", { class: "doing", text: "做到 " + did + "／" + all }) : has.sop ? h("span", { text: has.sop + " 步" + (did ? "，今天做完了" : "") }) : null, has.list ? h("span", { class: has.did && has.did < has.list ? "doing" : "", text: has.did === has.list ? "清單都勾好了" : has.did ? "勾了 " + has.did + "／" + has.list : "清單 " + has.list + " 項" }) : null, has.par ? h("span", { text: W.par.name + " " + has.par + " 列" }) : null, p.tpl ? h("span", { class: "kind", text: "日誌範本" }) : null, p.pics ? h("span", { text: p.pics.length + " 張照片" }) : null, p.files ? h("span", { text: p.files.length + " 個檔案" }) : null, h("span", { text: C.fmtRel(C.ymd(new Date(p.u)), S.today()) + "改的" })), twinBtn(p)));
    return tap(row, function () { go("#/book/" + p.id); });
  }

  /** 照片牆的一塊：all（[{ id, from, date, cap }]）裡的第 a～b 張，一天的第一張標幾號。點開可以一路往後看完 all。 */
  function wallRow(all, a, b) {
    var ids = all.map(function (p) { return p.id; }), from = all.map(function (p) { return p.from; }), day = "";
    return h("div", { class: "row wall-row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "wall" }, all.slice(a, b).map(function (p, i) {
      var el = thumb(p.id, +p.date.slice(5, 7) + " 月 " + +p.date.slice(8) + " 日的照片" + (p.cap ? "：" + p.cap : ""), function () { openPhotos(ids, a + i, from); });
      if (p.date !== day) { day = p.date; add(el, h("span", { class: "when", "aria-hidden": "true", text: +day.slice(8) + " 日" })); }
      return el;
    }))));
  }

  function viewJournal() {
    marking = state.jq.trim();
    try { return journalPage(); } finally { marking = ""; }
  }
  function journalPage() {
    var items = S.items(), today = S.today();
    var filtered = !!(state.jq.trim() || state.jkind || state.jtag);
    var f = { q: state.jq, kind: state.jkind, tag: state.jtag }, days = C.journalDays(items, f), shots = items.some(function (x) { return x.t === "note" && x.pics; }), wall = shots && state.jpics ? C.photoWall(items, f) : null, pics = [];
    if (wall) wall.forEach(function (m) { pics = pics.concat(m.pics); });
    var total = 0;
    days.forEach(function (d) { total += d.notes.length; });
    var written = C.daysWritten(items, today), any = total || filtered || items.length;
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, pairTabs("journal"),
        h("p", { class: "subtitle", text: wall ? pics.length + " 張照片" + (filtered ? "符合" : "，點開可以看是哪一筆的") : filtered ? "找到 " + total + " 筆" : total ? "一共 " + total + " 筆" + (written ? "，這個月寫了 " + written + " 天" : "") : "每天寫的都會排在這裡" })),
      total ? h("div", { class: "head-tools" }, h("button", { class: "btn small", type: "button", text: "每週回顧", onclick: function () { go("#/week"); } }), exportBtn({ tag: state.jtag })) : null);

    dress(head, function () {
      var from = C.addDays(C.weekOf(today).from, -7 * 13), n = {}, days = [], d;
      items.forEach(function (x) { if (x.t === "note" && x.date >= from && x.date <= today) n[x.date] = (n[x.date] || 0) + 1 + Math.min(3, Math.floor(x.text.length / 200)) + ((x.pics || []).length ? 1 : 0); });
      for (d = from; d <= today; d = C.addDays(d, 1)) days.push(Math.min(4, n[d] || 0));
      return X.year(days, 0, 420, 150);
    }, "一格一天，最右邊是這一週，往左是前三個月；顏色越深，那天寫得越多。");
    var rows = h("div", { class: "rows" });
    var q = h("input", { class: "line-input", type: "search", "data-keep": "journal-q", placeholder: "找日誌、待辦、記事本", "aria-label": "搜尋", value: state.jq });
    var qTimer = 0;
    q.addEventListener("input", function () {
      state.jq = q.value; state.jlimit = 60;
      root.clearTimeout(qTimer);
      qTimer = root.setTimeout(function () { render(true); }, 180);
    });
    if (any) add(rows, h("div", { class: "row add" }, h("div", { class: "gut" }, icon("search")), h("div", { class: "body" }, q)));

    var chips = h("div", { class: "chips" });
    add(chips, h("button", { class: "chip", type: "button", "aria-pressed": state.jkind ? "false" : "true", text: "全部",
                             onclick: function () { state.jkind = ""; render(true); } }));
    C.KINDS.forEach(function (k) {
      add(chips, h("button", { class: "chip", type: "button", "aria-pressed": state.jkind === k.id ? "true" : "false", text: k.name,
                               onclick: function () { state.jkind = state.jkind === k.id ? "" : k.id; render(true); } }));
    });
    if (shots) add(chips, h("button", { class: "chip with-ico", type: "button", "data-wall": "1", "aria-pressed": wall ? "true" : "false", onclick: function () { state.jpics = !state.jpics; state.jwall = 60; render(true); } }, icon("photo"), "只看照片"));
    if (total > 1 || filtered) add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, oneRow(chips, "kind"))));

    var tags = C.allTags(items).slice(0, 12);
    if (state.jtag && !tags.some(function (t) { return t.tag.toLowerCase() === state.jtag.toLowerCase(); })) tags.unshift({ tag: state.jtag, n: 0 });
    if (state.jtag) add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" },
      h("button", { class: "btn small", type: "button", text: "看 #" + state.jtag + " 的全部紀錄", onclick: function () { goTag(state.jtag); } }))));
    if (tags.length) {
      var tchips = h("div", { class: "chips" });
      tags.forEach(function (t) {
        var on = state.jtag.toLowerCase() === t.tag.toLowerCase();
        add(tchips, h("button", { class: "chip", type: "button", "aria-pressed": on ? "true" : "false", text: "#" + t.tag,
                                  onclick: function () { state.jtag = on ? "" : t.tag; render(true); } }));
      });
      add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, oneRow(tchips, "tag"))));
    }

    var thisYear = today.slice(0, 4), room = state.jwall || 60, at = 0;
    if (wall) {
      wall.forEach(function (m) {
        if (at >= room) return;
        add(rows, [label((m.mon.slice(0, 4) !== thisYear ? m.mon.slice(0, 4) + " 年 " : "") + +m.mon.slice(5) + " 月", m.pics.length + " 張"), wallRow(pics, at, Math.min(room, at + m.pics.length))]);
        at += m.pics.length;
      });
      if (pics.length > room) add(rows, tap(h("div", { class: "row fold tap" }, h("div", { class: "gut" }, icon("down")), h("div", { class: "body", text: "再顯示更早的，還有 " + (pics.length - room) + " 張" })), function () { state.jwall = room + 60; render(true); }));
      if (!pics.length) add(rows, hint("這樣找沒有照片。換個字，或把上面的篩選拿掉。"));
      days = [];
    }
    days.slice(0, state.jlimit).forEach(function (d) {
      var dd = C.parseYmd(d.date);
      var bits = [(d.date.slice(0, 4) !== thisYear ? d.date.slice(0, 4) + " 年　" : "") + "星期" + C.weekday(d.date)];
      if (d.date === today) bits.push("今天");
      if (d.done) bits.push("做完 " + d.done + " 項待辦");
      var dayRow = h("div", { class: "row day-head tap" },
        h("div", { class: "gut", text: (dd.getMonth() + 1) + "/" + dd.getDate() }),
        h("div", { class: "body" }, bits.map(function (b) { return h("span", { text: b }); })));
      add(rows, tap(dayRow, function () { go("#/day/" + d.date); }));
      d.notes.forEach(function (n) { add(rows, noteRow(n)); });
    });
    if (days.length > state.jlimit) {
      add(rows, tap(h("div", { class: "row fold tap" }, h("div", { class: "gut" }, icon("down")), h("div", { class: "body", text: "再顯示更早的" })),
                    function () { state.jlimit += 60; render(true); }));
    }
    if (!days.length && !wall) add(rows, filtered ? hint("沒有符合的日誌。換個字，或把上面的篩選拿掉。")
      : blank("journal", "還沒寫過日誌", "一天一句就夠。過一陣子回來看，會很慶幸有寫。", "寫第一筆", function () { openQuick("note"); }));

    if (state.jq.trim()) {
      var others = C.search(items, state.jq).filter(function (it) { return it.t !== "note"; }).slice(0, 40);
      if (others.length) {
        add(rows, label("待辦和記事本裡也找到", others.length + " 項"));
        others.forEach(function (it) { add(rows, it.t === "todo" ? todoRow(it, { date: true, doneOn: true }) : it.t === "event" ? eventRow(ownEvent(it), true) : pageRow(it)); });
      }
    }
    add(rows, endRow());
    return h("section", { class: "sheet" }, head, rows);
  }

  // ------------------------------------------------------------ 一個標籤（樣品）：日誌、待辦、照片、記事排在同一條時間軸
  var magic = {};                                              // Magic Tool 的步驟（電腦版）：標籤 → { steps, at }
  function askMagic(tag) {
    var k = tag.toLowerCase(), was = magic[k];
    if (S.demo) return S.demoMagic ? S.demoMagic(tag) : [];     // 示範的內容還在畫（剛換成另一種用途）
    if (S.mode !== "pc" || (was && Date.now() - was.at < 15000)) return was ? was.steps : [];
    magic[k] = { steps: was ? was.steps : [], at: Date.now() };
    S.pc.magic(tag).then(function (steps) {
      var same = JSON.stringify(steps) === JSON.stringify(magic[k].steps);
      magic[k].steps = steps;
      if (!same && state.view === "tag" && state.tag.toLowerCase() === k) render(true);
    }).catch(function () {});
    return magic[k].steps;
  }

  function magicRow(m) {
    return h("div", { class: "row note magic" }, h("div", { class: "gut", text: m.time }), h("div", { class: "body" },
      h("div", { class: "text" }, h("span", { class: "kind", text: "Magic Tool" }), h("b", { text: m.what }), m.text ? "　" + m.text : ""),
      m.who ? h("div", { class: "meta" }, h("span", { text: m.who + " 的樣品" })) : null));
  }

  /** 樣品總覽：每個樣品一列，最近動過的在前；30 天沒動的收在下面。 */
  /** 空的那一頁：這一頁以後會長成的樣子（虛線）和第一顆種子（亮的）、一句話、一顆可以按的。kind 是 crystal.js 的 seed。 */
  function blank(kind, title, say, btn, fn) {
    var n = kind === "monthly" ? +S.today().slice(8) : (C.parseYmd(S.today()).getDay() + 6) % 7;
    return h("div", { class: "blank" }, S.getPref("art", "") === "0" ? null : h("div", { class: "seed" }, crystal(X.seed(kind, 240, 124, n), 240, 124, "mid")), h("b", { text: title }), h("p", { text: say }), btn ? h("button", { class: "btn primary", type: "button", text: btn, onclick: fn }) : null);
  }

  // 水晶外觀的摩爾紋：同一張不重畫
  var scenes = {}, sceneList = [];
  var laterList = [];
  function drawLater() {                                       // 一次畫一張，中間讓手指的動作先走（三十個主題一次畫完，慢的手機會頓半秒）
    var f = laterList.shift();
    if (f) f();
    if (laterList.length) root.setTimeout(drawLater, 0);
  }
  function scene(seed, w, ht, zoom, size, later) {
    var key = seed + "|" + w;
    if (scenes[key] && !doc.contains(scenes[key])) return scenes[key];
    var c = h("canvas", { class: "moire", "aria-hidden": "true" });
    function draw() { try { Z.moire(c, seed, w, ht, zoom, size); } catch (e) { /* 畫不出來就只有底色 */ } }
    if (later) { c.classList.add("wait"); laterList.push(function () { if (!doc.contains(c)) { if (scenes[key] === c) delete scenes[key]; return; } draw(); c.classList.remove("wait"); }); if (laterList.length === 1) root.setTimeout(drawLater, 30); }
    else draw();
    scenes[key] = c; sceneList.push(key);
    if (sceneList.length > 80) delete scenes[sceneList.shift()];
    return c;
  }
  /** 樣品自己的形狀（和點進去的頁首是同一塊）：名字決定輪廓，寫了幾筆決定幾層台階。 */
  function ownShape(s, w, hgt, cls) { return crystal(X.flake(s.tag.toLowerCase(), s.notes, w, hgt, "mid"), w, hgt, cls); }
  function cover(s) {                                          // 樣品卡片上面那一塊：最近的照片；沒有照片就用編號算出來的花紋
    var box = h("div", { class: "cover" });
    if (!s.pic) { box.classList.add("own"); add(box, ownShape(s, 210, 150, "flat")); return box; }
    var img = h("img", { alt: "", decoding: "async" });
    if (covers[s.pic]) img.src = covers[s.pic];
    else S.pic(s.pic, false, true).then(function (b) { return b || S.pic(s.pic, true); }).then(function (b) { if (b) img.src = covers[s.pic] || (covers[s.pic] = root.URL.createObjectURL(b)); else { img.remove(); box.classList.add("own"); add(box, ownShape(s, 210, 150, "flat")); } }).catch(function () {});
    add(box, img);
    return box;
  }
  var covers = {};

  function viewSamples() {
    var today = S.today(), all = C.samples(S.items(), today), q = state.sq.trim().toLowerCase(), list = all.filter(function (s) { return !q || (s.tag + " " + s.text).toLowerCase().indexOf(q) >= 0; });
    var how = S.getPref("sample-sort", "recent"), limit = C.addDays(today, -30), going = list.filter(function (s) { return !s.closed || q; }), ended = list.filter(function (s) { return going.indexOf(s) < 0; });
    var now = C.sortSamples(going, how).filter(function (s) { return how === "name" || s.last >= limit || s.open || q; }), old = going.filter(function (s) { return now.indexOf(s) < 0; });
    var head = h("header", { class: "sheet-head" }, h("div", { class: "head-main" }, h("h1", { class: "title", text: W.unit }), h("p", { class: "subtitle", text: all.length ? "一共 " + all.length + " 個" : "寫 #" + W.tag + "，跟它有關的都會收在同一頁" })));
    dress(head, function () { return X.stack(C.sortSamples(all, "recent").map(function (x) { return { n: x.notes + x.pics }; }), 420, 150); }, "一層一個" + W.unit + "，最近動過的在最上面；越厚，寫得越多。");
    var rows = h("div", { class: "rows cards" });
    if (all.length > 6) {
      var box = h("input", { class: "line-input", type: "search", "data-keep": "sample-q", placeholder: "找名字或最近寫的內容", "aria-label": "找" + W.unit, value: state.sq }), wait = 0;
      box.addEventListener("input", function () { state.sq = box.value; root.clearTimeout(wait); wait = root.setTimeout(function () { render(true); }, 180); });
      add(rows, h("div", { class: "row add" }, h("div", { class: "gut" }, icon("search")), h("div", { class: "body" }, box)));
    }
    if (all.length > 1) {
      add(rows, h("div", { class: "row by-row" }, h("div", { class: "gut" }), h("div", { class: "body" },
        segBox("怎麼排", [["recent", "最近動過"], ["name", W.sort], ["open", "還沒做的多"]], how, function (v) { S.setPref("sample-sort", v); render(true); }, "data-sort"))));
    }
    function one(s) {
      var meta = [], say = s.closed && s.closed.text ? s.closed.text.split("\n")[0] : s.text;
      if (s.closed) meta.push(h("span", { text: C.fmtShort(s.closed.date) + " " + W.close }));
      if (s.open) meta.push(h("span", { class: s.late ? "late" : "", text: s.open + " 項還沒做" }));
      if (s.notes) meta.push(h("span", { text: s.notes + " 筆日誌" }));
      if (s.pics) meta.push(h("span", { text: s.pics + " 張照片" }));
      return tapRow(h("div", { class: "row sample tap" + (s.closed ? " ended" : "") }, isGem() ? cover(s) : null, h("div", { class: "gut", text: C.fmtShort(s.last) }),
        h("div", { class: "body" }, h("div", { class: "what" }, h("div", { class: "title-line", text: "#" + s.tag }), say ? h("div", { class: "excerpt", text: say }) : null, h("div", { class: "meta" }, meta)),
          s.pic ? thumb(s.pic, "#" + s.tag + " 最近的照片", function () { goTag(s.tag); }) : isGem() ? null : h("span", { class: "thumb own" }, ownShape(s, 72, 72, "mid")))), function () { goTag(s.tag); });
    }
    now.forEach(function (s) { add(rows, one(s)); });
    if (old.length) {
      var open = !!state.fold.oldSamples;
      add(rows, foldRow("oldSamples", open, "30 天以上沒動、也沒有待辦的 " + old.length + " 個"));
      if (open) old.forEach(function (s) { add(rows, one(s)); });
    }
    if (ended.length) {
      var shut = !!state.fold.endedSamples;
      add(rows, foldRow("endedSamples", shut, W.ended + " " + ended.length + " 個"));
      if (shut) C.sortSamples(ended, how).forEach(function (s) { add(rows, one(s)); });
    }
    if (!list.length) add(rows, q ? hint("沒有符合的。") : blank("samples", "還沒有" + W.unit, "寫東西時打上 #" + W.tag + "，之後跟它有關的待辦、日誌、照片都會自動收在這裡，不用自己整理。", "寫第一筆", function () { if (!draft.quickText.trim()) draft.quickText = "#"; openQuick("note"); }));
    add(rows, endRow());
    return h("section", { class: "sheet" }, head, rows);
  }

  function viewTag() {
    var today = S.today(), tag = state.tag, made = askMagic(tag).map(function (m) { return { t: "magic", id: "", c: 0, date: m.date, time: m.time, what: m.what, text: m.text, who: m.who }; });
    var L = C.tagLine(S.items(), tag, made), forms = C.tagForms(S.items(), tag), n = L.days.length;
    var bits = [];
    if (L.notes) bits.push(L.notes + " 筆日誌");
    if (L.todos) bits.push(L.todos + " 項待辦" + (L.open ? "（" + L.open + " 項還沒做）" : ""));
    if (L.pics.length) bits.push(L.pics.length + " 張照片");
    if (L.files.length) bits.push(L.files.length + " 個檔案");
    if (made.length) bits.push("Magic Tool " + made.length + " 步");
    if (n) bits.push(C.fmtShort(L.days[n - 1].date) + (n > 1 ? " – " + C.fmtShort(L.days[0].date) : ""));
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, h("h1", { class: "title", text: "#" + L.name }), bitsLine(bits, "還沒有東西寫到這個標籤")),
      h("div", { class: "head-tools wrap" },
        h("button", { class: "btn small primary", type: "button", text: "寫一筆", onclick: function () {
          if (!draft.quickText.trim()) draft.quickText = "#" + L.name + " ";
          openQuick("note");
        } }),
        L.notes ? exportBtn({ tag: L.name, from: L.days.filter(function (d) { return d.items.some(function (x) { return x.t === "note"; }); }).pop().date }) : null,
        bits.length && !L.closed ? h("button", { class: "btn small", type: "button", text: W.close, onclick: function () { openClose(L.name, null); } }) : null,
        S.mode === "pc" && /^[A-Za-z0-9_.-]{1,30}$/.test(L.name) ? (S.info.apps || []).map(function (a) {
          return h("button", { class: "btn small", type: "button", text: "在 " + a.name + " 打開", onclick: function () {
            S.pc.openIn(a.id, L.name).then(function (r) { toast(r.ok ? "已傳給 " + a.name + "：打開或切到它，就會開 " + L.name : "傳不過去"); }).catch(function () { toast("傳不過去"); });
          } });
        }) : null));
    dress(head, function () { return X.flake(L.name.toLowerCase(), S.items().filter(function (x) { return x.t === "note" && C.hasTag(x, L.name); }).length, 420, 150, root.innerWidth < 760 ? "narrow" : ""); }, "#" + L.name + " 自己的形狀：名字決定的，每次都一樣；裡面的台階越多，寫得越多。");
    var rows = h("div", { class: "rows" });
    if (L.closed) {
      add(rows, h("div", { class: "row closed" }, h("div", { class: "gut" }, icon("check")), h("div", { class: "body" },
        h("div", { class: "title-line", text: C.fmtLong(L.closed.date) + " " + W.close }), L.closed.text ? h("div", { class: "text", text: L.closed.text }) : null,
        h("div", { class: "acts" }, h("button", { class: "btn small", type: "button", text: (L.closed.text ? "改" : "寫") + W.end, onclick: function () { openClose(L.name, L.closed); } }),
          h("button", { class: "btn small", type: "button", text: "重新打開", onclick: function () { var it = S.map[C.closeId(L.name)]; if (!it || it.x) return; save([C.remove(it, S.ctx())]); toast("#" + L.name + " 重新打開了", "復原", function () { putBack(it); }); } })))));
    }
    if (forms.length > 1) {
      add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" },
        h("p", { class: "say", text: "有 " + forms.length + " 種寫法：" + forms.map(function (f) { return "#" + f.tag + "（" + f.n + "）"; }).join("、") }),
        h("button", { class: "btn small", type: "button", text: "全部改成 #" + L.name, onclick: function () {
          var list = C.unifyTag(S.items(), L.name, S.ctx());
          if (list.length) saveMany(list, "改好 " + list.length + " 項");
        } }))));
    }
    if (L.pics.length) {
      var all = L.pics.map(function (p) { return p.id; }), open = !!state.fold.tagPics, some = open ? L.pics : L.pics.slice(0, 8);
      add(rows, label("照片", L.pics.length + " 張"));
      add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "thumbs flat" }, some.map(function (p, i) {
        return thumb(p.id, "照片 " + (i + 1), function () { openPhotos(all, i, L.pics.map(function (x) { return x.from; })); });
      })))));
      if (L.pics.length > 8) add(rows, foldRow("tagPics", open, open ? "只看最近 8 張" : "看全部 " + L.pics.length + " 張"));
    }
    if (L.files.length) {
      var fo = !!state.fold.tagFiles;
      add(rows, label("檔案", L.files.length + " 個"));
      (fo ? L.files : L.files.slice(0, 5)).forEach(function (x) { add(rows, fileRow(x)); });
      if (L.files.length > 5) add(rows, foldRow("tagFiles", fo, fo ? "只看最近 5 個" : "看全部 " + L.files.length + " 個"));
    }
    var pull = takeAll(L.files.map(function (x) { return x.f; }), L.pics.map(function (p) { return p.id; }));
    if (pull) add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, pull)));
    function one(it) { return it.t === "magic" ? magicRow(it) : it.t === "note" ? noteRow(it) : it.t === "page" ? pageRow(it) : it.t === "event" ? eventRow(ownEvent(it), true) : todoRow(it, {}); }
    if (L.someday.length) { add(rows, label("沒排日期的待辦", L.someday.length + " 項")); L.someday.forEach(function (it) { add(rows, one(it)); }); }
    if (L.pages.length) { add(rows, label("記事本", L.pages.length + " 頁")); L.pages.forEach(function (it) { add(rows, one(it)); }); }
    if (L.undated.length) { add(rows, label("Magic Tool，沒有日期的", L.undated.length + " 步")); L.undated.forEach(function (it) { add(rows, one(it)); }); }
    L.days.slice(0, state.jlimit).forEach(function (d) { add(rows, dayHead(d.date, today, [])); d.items.forEach(function (it) { add(rows, one(it)); }); });
    if (n > state.jlimit) {
      add(rows, tap(h("div", { class: "row fold tap" }, h("div", { class: "gut" }, icon("down")), h("div", { class: "body", text: "再顯示更早的" })), function () { state.jlimit += 60; render(true); }));
    }
    if (L.weeks.length) {                                      // 每週回顧裡提到的：收在最下面，不要擠掉時間軸
      var wk = !!state.fold.tagWeeks;
      add(rows, foldRow("tagWeeks", wk, "每週回顧裡也寫到，" + L.weeks.length + " 週"));
      if (wk) L.weeks.forEach(function (it) { add(rows, one(it)); });
    }
    if (!bits.length && !L.weeks.length) add(rows, hint("在日誌、待辦、記事本裡寫 #" + L.name + "，就會排到這裡。"));
    add(rows, endRow());
    return h("section", { class: "sheet" }, head, rows);
  }

  /** 樣品做完了：收到總覽最下面，可以留一句結論。日誌、照片都不動。 */
  function openClose(tag, was) {
    openDialog("#" + tag + (was ? " 的" + W.end : " " + W.close), function (dlg, dl) {
      var ta = h("textarea", { class: "box-input", rows: "4", maxlength: "2000", "data-first": true, "aria-label": W.end, placeholder: W.closeSay, value: was ? was.text : "" });
      ta.addEventListener("input", dl.dirty);
      if (!was) add(dlg, h("p", { class: "say", text: "寫一句" + W.end + "，以後翻到就知道（可以空白）。它會收到「" + W.unit + "」最下面，日誌和照片都還在，隨時可以重新打開。" }));
      add(dlg, ta);
      var todo = was ? { mine: [], shared: [] } : C.closeTodos(S.items(), tag), how = "keep";
      if (todo.mine.length) {
        var pickBox = h("div", { class: "left-todos" }), chips = h("div", { class: "chips" });
        add(pickBox, [h("b", { text: "還有 " + todo.mine.length + " 項沒做" }), h("ul", null, todo.mine.slice(0, 5).map(function (t) { return h("li", { text: t.text }); }), todo.mine.length > 5 ? h("li", { text: "…還有 " + (todo.mine.length - 5) + " 項" }) : null), chips]);
        [["keep", "留著"], ["done", "一起完成"], ["del", "刪掉"]].forEach(function (p) {
          add(chips, h("button", { class: "chip", type: "button", "data-how": p[0], "aria-pressed": how === p[0] ? "true" : "false", text: p[1], onclick: function () {
            how = p[0]; dl.dirty();
            [].forEach.call(chips.children, function (c) { c.setAttribute("aria-pressed", c.getAttribute("data-how") === how ? "true" : "false"); });
          } }));
        });
        if (todo.shared.length) add(pickBox, h("p", { text: "另外 " + todo.shared.length + " 項也寫到別的" + W.unit + "，會留著。" }));
        add(dlg, pickBox);
      }
      add(dlg, h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: was ? "存好" : W.close, onclick: function () {
        var it = C.closeWrite(S.map, tag, ta.value, S.ctx());
        closeDialog();
        if (it && how !== "keep") saveMany([it].concat(C.endTodos(todo.mine, how, S.ctx())), "#" + tag + " " + W.closed + "，" + (how === "del" ? "刪掉 " : "完成 ") + todo.mine.length + " 項");
        else if (it) save([it]).then(function () { toast(was ? W.end + "改好了" : "#" + tag + " " + W.closed); });
      } }), h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog })));
    });
  }

  function dayHead(date, today, more) {
    var dd = C.parseYmd(date), bits = [(date.slice(0, 4) !== today.slice(0, 4) ? date.slice(0, 4) + " 年　" : "") + "星期" + C.weekday(date)];
    if (date === today) bits.push("今天");
    return tap(h("div", { class: "row day-head tap" }, h("div", { class: "gut", text: (dd.getMonth() + 1) + "/" + dd.getDate() }),
      h("div", { class: "body" }, bits.concat(more || []).map(function (b) { return h("span", { text: b }); }))), function () { go("#/day/" + date); });
  }

  // ------------------------------------------------------------ 每週回顧（星期一到星期日）
  var plan = null;                                             // 正在寫的：{ from, now, next, dirty, timer }
  function flushPlan() {
    if (!plan) return;
    root.clearTimeout(plan.timer);
    if (!plan.dirty) return;
    plan.dirty = false;
    var one = C.planWrite(S.map, plan.from, plan, S.ctx());
    if (one) save([one]);
  }
  function writingPlan() { var k = doc.activeElement && doc.activeElement.getAttribute("data-keep"); return state.view === "week" && (k === "plan-now" || k === "plan-next"); }

  function planRow(key, title, hintText, w) {
    var ta = h("textarea", { class: "area", rows: "2", "data-keep": "plan-" + key, maxlength: "9000", placeholder: hintText, "aria-label": title, value: plan[key] });
    ta.addEventListener("input", function () {
      plan[key] = ta.value; plan.dirty = true; grow(ta);
      root.clearTimeout(plan.timer);
      plan.timer = root.setTimeout(flushPlan, 600);
    });
    root.setTimeout(function () { if (doc.contains(ta)) grow(ta); }, 0);
    return [label(title, ""), h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, ta))];
  }

  function weekTabs(on) {
    return h("div", { class: "seg week-seg", role: "group", "aria-label": "排一週或回顧" }, [["plan", "排一週"], ["week", "回顧"]].map(function (t) {
      return h("button", { type: "button", "data-week-tab": t[0], "aria-pressed": on === t[0] ? "true" : "false", text: t[1], onclick: function () { if (on !== t[0]) go("#/" + t[0] + (state.week === C.weekOf(S.today()).from ? "" : "/" + state.week)); } });
    }));
  }

  // ------------------------------------------------------------ 排一週（v0.42.0）：七天並排，拖過去就改日期；手機上下排，拖把手或點一下選哪一天
  function viewPlan() {
    var today = S.today(), w = C.weekPlan(S.items(), state.week, today, S.tal.items), now = C.weekOf(today).from === w.from, past = w.to < today;
    function to(d) { go("#/plan/" + d); }
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, h("h1", { class: "title", text: C.fmtShort(w.from) + " – " + C.fmtShort(w.to) }), h("p", { class: "date-sub" }, h("span", { class: "rel", text: now ? "這一週" : C.addDays(w.from, -7) === C.weekOf(today).from ? "下一週" : past ? "過去了" : "之後" }))),
      h("div", { class: "head-tools wrap" }, duo("上一週", function () { to(C.addDays(w.from, -7)); }, "下一週", function () { to(C.addDays(w.from, 7)); }),
        past ? null : h("button", { class: "btn small", type: "button", "data-week-open": "plan", text: "打行程", onclick: function () { openWeekLines(w.from < today ? today : w.from); } }),
        now ? null : h("button", { class: "btn small", type: "button", text: "這一週", onclick: function () { go("#/plan"); } })));
    head.lastChild.insertBefore(weekTabs("plan"), head.lastChild.firstChild);
    dress(head, function () { return weekWave(w, today); }, "七個波是這一週的七天：越高事情越多，實心的是做完的。");
    var board = h("div", { class: "plan-board" }), box = h("div", { class: "plan" });
    function card(it) {
      var meta = [], c;
      if (it.at) meta.push(h("span", { class: "at", text: it.at }));
      if (it.date && it.date < today) meta.push(h("span", { class: "late", text: w.days.some(function (d) { return d.date === it.date; }) ? "過了" : C.fmtShort(it.date) }));
      if (it.rep) meta.push(h("span", { class: "rep" }, icon("repeat")));
      var grip = h("span", { class: "grip", "aria-hidden": "true" }, svg("grip"));
      c = tap(h("div", { class: "plan-card", "data-id": it.id }, grip,
        h("div", { class: "plan-text" }, meta.length ? h("div", { class: "meta" }, meta) : null, h("div", { class: "text", text: it.text }))), function () { if (!planDragged) openPlace(it.id); });
      grip.addEventListener("pointerdown", function (e) { planDrag(e, c, it, box); });
      c.addEventListener("pointerdown", function (e) { if (e.pointerType !== "touch" && !grip.contains(e.target)) planDrag(e, c, it, box); });      // 滑鼠：抓哪裡都可以；手指只有把手（不然不能捲動）
      return c;
    }
    w.days.forEach(function (d, i) {
      var old = d.date < today, col = h("section", { class: "plan-day" + (d.date === today ? " now" : "") + (old ? " old" : "") + (old && !past && !d.open.length && !d.events.length ? " bare" : ""), "data-day": d.date, "aria-label": C.fmtLong(d.date) });
      add(col, h("header", {}, h("h2", null, h("button", { class: "in-head", type: "button", onclick: function () { go(d.date === today ? "#/day" : "#/day/" + d.date); } }, h("span", { class: "wd", text: "一二三四五六日"[i] }), " " + C.fmtShort(d.date))),
        old ? null : iconBtn("plus", "加一項到 " + C.fmtShort(d.date), function () { openQuick("todo", d.date); })));
      d.events.forEach(function (e) {                          // 自己打的行程也能拖；Tallomi 來的要回 Tallomi 改
        var grip = e.it && !past ? h("span", { class: "grip", "aria-hidden": "true" }, svg("grip")) : null;
        var el = tap(h("div", { class: "plan-event" + (e.it ? " mine" : " outer"), "data-id": e.it ? e.it.id : undefined }, grip, h("span", { class: "at", text: hours(e) || "整天" }), h("span", { class: "text", text: e.text }), e.it && e.it.rep ? h("span", { class: "rep", title: repSay(e.it) }, icon("repeat")) : null),
          function () { if (planDragged) return; if (e.it) openEvent(e.it.id, d.date); else openOuter(e); });
        if (grip) {
          grip.addEventListener("pointerdown", function (v) { planDrag(v, el, e.it, box, d.date); });
          el.addEventListener("pointerdown", function (v) { if (v.pointerType !== "touch" && !grip.contains(v.target)) planDrag(v, el, e.it, box, d.date); });
        }
        add(col, el);
      });
      d.open.forEach(function (it) { add(col, card(it)); });
      d.soon.forEach(function (it) {                           // 做完這次以後會排到這天的：先看得到，點了打開那一項
        add(col, tap(h("div", { class: "plan-soon", "data-soon": it.id }, icon("repeat"), it.at ? h("span", { class: "at", text: it.at }) : null, h("span", { class: "text", text: it.text })), function () { openTodo(it.id); }));
      });
      if (d.done) add(col, h("p", { class: "count", text: "做完 " + d.done + " 項" }));
      add(board, col);
    });
    function tray(key, title, list, day, say) {
      var open = state.fold["plan:" + key], el = h("section", { class: "plan-tray", "data-day": day }), body;
      if (open === undefined) open = list.length <= (T.coarse() ? 4 : 12);
      if (!list.length && !say) return null;
      add(el, h("h2", null, h("button", { class: "in-head fold-line", type: "button", "aria-expanded": open ? "true" : "false", onclick: function () { state.fold["plan:" + key] = !open; render(true); } }, icon(open ? "up" : "down"), title + (list.length ? "　" + list.length + " 項" : ""))));
      body = h("div", { class: "plan-tray-list" });
      if (open) list.slice(0, 80).forEach(function (it) { add(body, card(it)); });
      if (open && list.length > 80) add(body, h("p", { class: "say small", text: "只列前 80 項，其他的在「待辦」那一頁。" }));
      if (open && !list.length) add(body, h("p", { class: "say small", text: say }));
      add(el, body);
      return el;
    }
    add(box, [past ? null : tray("late", "更早沒做的", w.late, undefined, ""), past ? null : tray("some", "沒排日期", w.someday, "", "還沒決定哪一天做的會放在這裡。把上面的拖進來也可以。"), board]);
    return h("section", { class: "sheet sheet-plan" }, head,
      h("p", { class: "say small plan-say", text: past ? "這一週過去了，只能看。" : T.coarse() ? "點一下選哪一天，或按住左邊的把手拖過去。" : "拖到哪一天就排到哪一天，點一下也可以選。" }), box);
  }

  var planDragged = false;
  function planDrag(e, el, it, box, from) {                    // from：行程是從哪一天拖走的（會重複的只搬那一次）
    if (e.button || (e.target.closest && e.target.closest("a"))) return;
    var x0 = e.clientX, y0 = e.clientY, x = x0, y = y0, ghost = null, over = null, timer = 0, touch = e.pointerType === "touch", today = S.today();
    if (touch) e.preventDefault();
    function place() {
      ghost.style.transform = "translate(" + (x - x0) + "px," + (y - y0) + "px)";
      var hit = doc.elementFromPoint(x, y), day = hit && hit.closest ? hit.closest("[data-day]") : null;
      if (day && (!box.contains(day) || day.classList.contains("old") || (it.t === "event" && !day.getAttribute("data-day")))) day = null;
      if (day === over) return;
      if (over) over.classList.remove("over");
      over = day;
      if (over) { over.classList.add("over"); if (touch) T.tick(); }
    }
    function start() {
      var r = el.getBoundingClientRect();
      ghost = el.cloneNode(true);
      ghost.className += " ghost"; ghost.removeAttribute("data-id"); ghost.setAttribute("aria-hidden", "true");
      ghost.style.left = r.left + "px"; ghost.style.top = r.top + "px"; ghost.style.width = r.width + "px";
      doc.body.appendChild(ghost);
      el.classList.add("lifted");
      doc.documentElement.classList.add("plan-dragging");
      timer = root.setInterval(function () {                   // 靠近上下邊緣自己捲
        var step = y < 90 ? -12 : y > root.innerHeight - 110 ? 12 : 0;
        if (step) { root.scrollBy(0, step); place(); }
      }, 16);
    }
    function on(ev) {
      if (ev.pointerId !== e.pointerId) return;
      x = ev.clientX; y = ev.clientY;
      if (!ghost) { if (Math.abs(x - x0) + Math.abs(y - y0) < 6) return; start(); }
      ev.preventDefault();
      place();
    }
    function end(ev) {
      if (ev.type === "keydown" ? ev.key !== "Escape" : ev.pointerId !== e.pointerId) return;
      root.clearInterval(timer);
      root.removeEventListener("pointermove", on); root.removeEventListener("pointerup", end); root.removeEventListener("pointercancel", end); root.removeEventListener("keydown", end, true);
      doc.documentElement.classList.remove("plan-dragging");
      el.classList.remove("lifted");
      if (!ghost) return;
      ghost.remove();
      planDragged = true; root.setTimeout(function () { planDragged = false; }, 60);      // 放開那一下不算點
      if (over) over.classList.remove("over");
      if (ev.type !== "pointerup" || !over) return;
      var date = over.getAttribute("data-day"), cur = S.map[it.id];
      if (cur && !cur.x && (from || cur.date) !== date && (!date || date >= today)) {
        if (cur.t === "event") { var evs = C.changeEvent(S.map, cur.id, from, "one", { date: date }, S.ctx()), left = calMoved(cur, from, evs, date); saveMany(evs, "行程搬到" + C.fmtRel(date, today) + (cur.rep ? "，只搬這一次" : "") + (left ? "。" + left : "")); }
        else moveTo(cur, date);
      }
    }
    root.addEventListener("pointermove", on, { passive: false }); root.addEventListener("pointerup", end); root.addEventListener("pointercancel", end); root.addEventListener("keydown", end, true);
  }

  /** 點一下：一排七天直接選（手機、鍵盤不用拖）。 */
  function openPlace(id) {
    var it = S.map[id], today = S.today(), days = [], i, d;
    if (!it || it.x) return;
    for (i = 0; i < 7; i++) { d = C.addDays(state.week, i); if (d >= today) days.push(d); }
    for (i = 0; i < 7 && days.length < 9; i++) days.push(C.addDays(state.week, 7 + i));
    hideToast();                                               // 上一次的提示會蓋住要按的那幾天
    openDialog("排到哪一天", function (dlg) {
      function btn(text, date, first) {
        return h("button", { class: "chip", type: "button", "data-place": date, "data-first": first || undefined, "aria-pressed": it.date === date ? "true" : "false", disabled: !date && !!it.rep, text: text, onclick: function () { closeDialog(); if (it.date !== date) moveTo(S.map[id], date); } });
      }
      add(dlg, [h("p", { class: "say", text: it.text }),
        h("div", { class: "chips place" }, days.map(function (x, k) { return btn((x === today ? "今天" : x === C.addDays(today, 1) ? "明天" : "週" + C.weekday(x)) + " " + C.fmtShort(x), x, !k); }).concat([btn("沒排日期", "")])),
        it.rep === "week" ? h("p", { class: "say small", text: "每週重複的只搬這一次，以後還是" + repSay(it) + "。" }) : null,
        h("div", { class: "acts" }, h("button", { class: "btn", type: "button", text: "打開來改", onclick: function () { closeDialog(); openTodo(id); } }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
    });
  }

  function viewWeek() {
    var today = S.today(), w = C.week(S.items(), state.week, today), now = C.weekOf(today).from === w.from;
    function to(d) { go("#/week/" + d); }
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, h("h1", { class: "title", text: C.fmtShort(w.from) + " – " + C.fmtShort(w.to) }), h("p", { class: "date-sub" }, h("span", { class: "rel", text: now ? "這一週" : "" }), w.from.slice(0, 4) + " 年")),
      h("div", { class: "head-tools wrap" }, duo("上一週", function () { to(C.addDays(w.from, -7)); }, "下一週", function () { to(C.addDays(w.from, 7)); }),
        exportBtn({ from: w.from, to: w.to, week: true }, W.deck), now ? null : h("button", { class: "btn small", type: "button", text: "這一週", onclick: function () { go("#/week"); } })));
    head.lastChild.insertBefore(weekTabs("week"), head.lastChild.firstChild);
    dress(head, function () { return weekWave(C.weekPlan(S.items(), w.from, today, S.tal.items), today); }, "七個波是這一週的七天：越高事情越多，實心的是做完的。");
    var rows = h("div", { class: "rows" });
    if (w.done.length || w.notes.length || w.pics || w.late.length) add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "nums" },
      [[w.done.length, "做完"], [w.notes.length, "筆日誌"], [w.pics, "張照片"], [w.late.length, "還沒做"]].map(function (x, i) {
        return h("div", { class: i === 3 && x[0] ? "warn" : "" }, h("b", { text: String(x[0]) }), x[1]);
      })))));
    if (!plan || plan.from !== w.from || !plan.dirty) { flushPlan(); plan = { from: w.from, now: w.plan.now, next: w.plan.next, dirty: false, timer: 0 }; }
    if (w.before) {
      add(rows, label("上週說這週要做", ""));
      add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("p", { class: "before", text: w.before }),
        plan.now.indexOf(w.before) < 0 ? h("button", { class: "btn small", type: "button", text: "帶進這週重點", onclick: function () {
          plan.now = (plan.now.trim() ? plan.now.replace(/\s+$/, "") + "\n" : "") + w.before;
          plan.dirty = true;
          flushPlan();
          render(true);
          var ta = $main.querySelector('[data-keep="plan-now"]');
          if (ta) { grow(ta); ta.focus(); caretEnd(ta); }
        } }) : null)));
    }
    add(rows, planRow("now", "這週重點", W.week, w));
    add(rows, planRow("next", "下週計畫", W.next, w));
    if (w.tags.length) {
      add(rows, label("寫到的" + W.unit, ""));
      add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "chips" }, w.tags.slice(0, 24).map(function (t) {
        return h("button", { class: "chip", type: "button", text: "#" + t.tag + "　" + t.n, onclick: function () { goTag(t.tag); } });
      })))));
    }
    function part(title, list, opt, empty, extra) {
      if (!list.length && !empty) return;
      add(rows, label(title, list.length ? list.length + " 項" : "", extra));
      if (!list.length) add(rows, hint(empty));
      list.forEach(function (it) { add(rows, todoRow(it, opt)); });
    }
    if (w.pics) {                                              // 這週拍的：回想做了什麼，看圖最快
      var shots = [], all = !!state.fold.weekPics;
      w.notes.forEach(function (n) { (n.pics || []).forEach(function (p) { shots.push({ id: p, from: n.id, date: n.date, cap: (n.caps || {})[p] || "" }); }); });
      add(rows, [label("這週的照片", shots.length + " 張"), wallRow(shots, 0, all ? shots.length : 8)]);
      if (shots.length > 8) add(rows, foldRow("weekPics", all, all ? "只看前 8 張" : "看全部 " + shots.length + " 張"));
    }
    part("還沒做的", w.late, {}, "", "late");
    part("做完的", w.done, { doneOn: true }, "這週還沒有做完的待辦。");
    part("下週排了的", w.next, { date: true }, "");
    [["weekNext", "下週的行程", C.addDays(w.from, 7)], ["weekEvents", "這週的行程", w.from]].forEach(function (x) {      // 收著：這一頁可能拿給別人看，名稱要點了才出來
      var list = C.weekEvents(S.items(), S.tal.items, x[2]), open = !!state.fold[x[0]], day = "";
      if (!list.length) return;
      add(rows, foldRow(x[0], open, x[1] + " " + list.length + " 個"));
      if (open) list.forEach(function (y) { if (y.day !== day) { day = y.day; add(rows, dayHead(day, today)); } add(rows, eventRow(y.e)); });
    });
    if (w.notes.length) {
      var open = !!state.fold.weekNotes, day = "";
      add(rows, foldRow("weekNotes", open, "這週的日誌 " + w.notes.length + " 筆"));
      if (open) w.notes.forEach(function (x) { if (x.date !== day) { day = x.date; add(rows, dayHead(day, today)); } add(rows, noteRow(x)); });
    }
    add(rows, endRow());
    return h("section", { class: "sheet" }, head, rows);
  }

  // ------------------------------------------------------------ 匯出給組會：PowerPoint（電腦版）、PDF（瀏覽器的列印）
  function exportBtn(f, name) {
    return h("button", { class: "btn small", type: "button", text: T.coarse() ? "給別人看" : name || (S.mode === "pc" ? "做成簡報、PDF" : "存成 PDF"), onclick: function () { openExport(f); } });
  }

  function openExport(want) {
    var today = S.today(), f = { from: want.from || C.addDays(today, -6), to: want.to || today, tag: want.tag || "", week: !!want.week };
    var kept = readDecks(), was = null;                         // 上次同一段時間選好的
    var order = [], off = {}, key = "";                         // order：排好的 id；off：不放的
    openDialog(T.coarse() ? "給別人看" : "把日誌做成簡報、PDF", function (dlg) {
      var a = h("input", { class: "pick", type: "date", "aria-label": "從哪一天", value: f.from }), b = h("input", { class: "pick", type: "date", "aria-label": "到哪一天", value: f.to });
      var tag = h("select", { class: "pick", "aria-label": "哪個標籤" }, h("option", { value: "", text: "全部的日誌" }),
        C.allTags(S.items()).map(function (t) { return h("option", { value: t.tag, text: "只要 #" + t.tag }); }));
      tag.value = f.tag;
      if (!tag.value) f.tag = tag.value = "";
      var say = h("p", { class: "say" }), quick = h("div", { class: "chips" }), acts = h("div", { class: "acts" }), pickList = h("div", { class: "order", role: "list", "aria-label": "要放的日誌" });
      var again = h("button", { class: "btn small", type: "button", hidden: true, text: "恢復成全部、照時間排", onclick: function () { kept = kept.filter(function (d) { return d.k !== key; }); writeDecks(kept); key = ""; paint(); } });
      var steps = [], withSteps = h("input", { type: "checkbox" }), stepRow = h("label", { class: "check-line", hidden: true }, withSteps, h("span")), asked = "";
      function askSteps() {                                    // 這個樣品在 Magic Tool 做過的步驟：簡報、PDF 可以多一頁
        if (asked === f.tag) return;
        asked = f.tag; steps = []; stepRow.hidden = true;
        if (!f.tag || (S.mode !== "pc" && !S.demo)) return;
        (S.demo ? Promise.resolve(S.demoMagic(f.tag)) : S.pc.magic(f.tag)).then(function (got) {
          if (asked !== f.tag || !got.length) return;
          steps = got;
          withSteps.checked = !got.some(function (s) { return s.who; });      // 同一個編號有兩個人用：預設不放別人的
          stepRow.lastChild.textContent = "加一頁製程步驟（Magic Tool 的 " + got.length + " 步）";
          stepRow.hidden = false;
        }).catch(function () {});
      }
      var lookRow = h("div", { class: "look-row" }), lookFile = h("input", { type: "file", accept: ".pptx,.potx", hidden: true }), withLook = h("input", { type: "checkbox" });
      withLook.checked = S.getPref("deck-look", "1") === "1";
      withLook.addEventListener("change", function () { S.setPref("deck-look", withLook.checked ? "1" : "0"); });
      lookFile.addEventListener("change", function () {
        var one = lookFile.files[0];
        lookFile.value = "";
        if (!one) return;
        S.pc.template(one.name, one).then(function () { withLook.checked = true; S.setPref("deck-look", "1"); paintLook(); toast("之後的簡報會用這份範本"); }).catch(function (x) { toast(x && x.message ? x.message : "這份不能當範本"); });
      });
      function paintLook() {                                   // 只有電腦版做 PowerPoint
        lookRow.textContent = "";
        if (S.mode !== "pc") return;
        var name = S.info.template;
        add(lookRow, [name ? h("label", { class: "check-line" }, withLook, h("span", { class: "name", text: "用範本「" + name + "」" })) : null,
          h("button", { class: "btn small", type: "button", text: name ? "換一份" : "用自己的 PowerPoint 範本…", onclick: function () { lookFile.click(); } }),
          name ? h("button", { class: "btn small", type: "button", text: "不用了", onclick: function () { S.pc.template("", null).then(paintLook).catch(function () { toast("沒有拿掉"); }); } }) : null, lookFile]);
      }
      paintLook();
      function useSteps() { return !stepRow.hidden && withSteps.checked ? steps : []; }
      function list() { return order.filter(function (n) { return !off[n.id]; }); }
      function fresh() {                                       // 日期、標籤換了才重新排；只是勾選、移動不會被打亂
        var k = [f.from, f.to, f.tag].join("|");
        if (k === key) return;
        key = k; off = {};
        order = S.items().filter(function (n) { return n.t === "note" && n.date >= f.from && n.date <= f.to && (!f.tag || C.hasTag(n, f.tag)); }).sort(C.noteOrder);
        was = kept.filter(function (d) { return d.k === k; })[0] || null;
        if (was) { order = C.reorder(order, was.o); was.x.forEach(function (id) { off[id] = 1; }); }
      }
      function keep() {                                        // 真的動過才記；最近八份
        var plain = order.slice().sort(C.noteOrder).map(function (n) { return n.id; }).join(), ids = order.map(function (n) { return n.id; }), x = ids.filter(function (id) { return off[id]; });
        kept = kept.filter(function (d) { return d.k !== key; });
        if (x.length || ids.join() !== plain) kept.unshift({ k: key, o: ids, x: x });
        writeDecks(kept);
      }
      function drag(e, row) {                                  // 抓著左邊的把手上下拖；靠近邊緣會自己捲
        if (e.button) return;
        e.preventDefault();
        var y = e.clientY, timer = root.setInterval(function () { var r = pickList.getBoundingClientRect(); if (y < r.top + 28) pickList.scrollTop -= 8; else if (y > r.bottom - 28) pickList.scrollTop += 8; else return; place(); }, 16);
        row.classList.add("drag");
        function place() {
          var next = [].filter.call(pickList.children, function (el) { if (el === row) return false; var r = el.getBoundingClientRect(); return y < r.top + r.height / 2; })[0] || null;
          if (next !== row.nextSibling && next !== row) pickList.insertBefore(row, next);
        }
        function on(ev) { y = ev.clientY; ev.preventDefault(); place(); }
        function end() {
          root.clearInterval(timer);
          root.removeEventListener("pointermove", on); root.removeEventListener("pointerup", end); root.removeEventListener("pointercancel", end);
          order = C.reorder(order, [].map.call(pickList.children, function (el) { return el.getAttribute("data-id"); }));
          keep(); paint();
        }
        root.addEventListener("pointermove", on, { passive: false }); root.addEventListener("pointerup", end); root.addEventListener("pointercancel", end);
      }
      function move(i, d) { var x = order[i]; order[i] = order[i + d]; order[i + d] = x; keep(); paint(); var b = pickList.children[i + d].querySelector(d < 0 ? ".up" : ".dn"); if (b && !b.disabled) b.focus(); }
      function paintList() {
        var y = pickList.scrollTop;
        pickList.textContent = "";
        order.forEach(function (n, i) {
          var on = !off[n.id], first = n.text.split("\n")[0] || "（只有照片）";
          var row = h("div", { class: "order-row" + (on ? "" : " skip"), role: "listitem", "data-id": n.id });
          var grip = h("span", { class: "grip", "aria-hidden": "true", title: "拖曳換順序" }, svg("grip"));
          grip.addEventListener("pointerdown", function (e) { drag(e, row); });
          add(row, [grip,
            h("button", { class: "order-main", type: "button", role: "checkbox", "aria-checked": on ? "true" : "false", onclick: function () { if (on) off[n.id] = 1; else delete off[n.id]; keep(); paint(); } },
              h("span", { class: "dot-box" + (on ? " on" : "") }, on ? svg("check") : null), h("span", { class: "d", text: C.fmtShort(n.date) + " " + n.time }), h("span", { class: "t", text: first }),
              n.pics ? h("span", { class: "s", text: n.pics.length + " 張" }) : null),
            (function () { var b = iconBtn("up", "往前移", function () { move(i, -1); }, "up"); b.disabled = i === 0; return b; })(),
            (function () { var b = iconBtn("down", "往後移", function () { move(i, 1); }, "dn"); b.disabled = i === order.length - 1; return b; })()]);
          add(pickList, row);
        });
        pickList.hidden = !order.length;
        pickList.scrollTop = y;
      }
      function paint() {
        fresh();
        askSteps();
        paintList();
        a.value = f.from; b.value = f.to;
        quick.textContent = "";
        [["最近一週", 6], ["最近兩週", 13], ["最近一個月", 30]].forEach(function (q) {
          var from = C.addDays(today, -q[1]);
          add(quick, h("button", { class: "chip", type: "button", "aria-pressed": f.from === from && f.to === today ? "true" : "false", text: q[0], onclick: function () { f.from = from; f.to = today; paint(); } }));
        });
        var l = list(), pics = 0;
        l.forEach(function (n) { pics += (n.pics || []).length; });
        say.textContent = order.length ? "會放 " + l.length + " 筆" + (pics ? "、" + pics + " 張照片" : "") + (S.mode === "pc" ? "。" + (f.week ? "最前面加一頁回顧。" : "") + "有照片的一筆一頁，沒照片的同一天併在一頁。" : "。") : "這段時間沒有日誌。";
        again.hidden = !kept.some(function (d) { return d.k === key; });
        acts.querySelectorAll("[data-need]").forEach(function (x) { x.disabled = !l.length && !(f.week && x.getAttribute("data-need") === "ppt"); });
      }
      function day(el, k) { el.addEventListener("change", function () { if (C.isYmd(el.value)) { f[k] = el.value; if (f.from > f.to) f[k === "from" ? "to" : "from"] = el.value; } paint(); }); }
      day(a, "from"); day(b, "to");
      tag.addEventListener("change", function () { f.tag = tag.value; paint(); });
      add(acts, [S.mode === "pc" ? h("button", { class: "btn primary", type: "button", "data-need": "ppt", text: "存成 PowerPoint", onclick: function (e) {
          var btn = e.currentTarget;
          btn.disabled = true;
          S.pc.pptx({ from: f.from, to: f.to, tag: f.tag, week: f.week, steps: useSteps().length > 0, look: !!S.info.template && withLook.checked, ids: list().map(function (n) { return n.id; }) }).then(function (blob) { closeDialog(); giveFile("daybook-" + f.from + "-" + f.to + (/^[A-Za-z0-9_.-]+$/.test(f.tag) ? "-" + f.tag : "") + ".pptx", blob, blob.type); })
            .catch(function (x) { btn.disabled = false; toast(x && x.message ? x.message : "簡報做不出來"); });
        } }) : null,
        h("button", { class: "btn" + (T.coarse() ? " primary" : ""), type: "button", "data-need": true, text: "存成網頁檔", onclick: function () { var l = list(); closeDialog(); sharePage(l, f); } }),
        T.coarse() ? null : h("button", { class: "btn" + (S.mode === "pc" ? "" : " primary"), type: "button", "data-need": true, text: "列印、存成 PDF", onclick: function () { var l = list(), st = useSteps(); closeDialog(); printNotes(l, f, st); } }),
        h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog })]);
      add(dlg, [quick, h("label", { class: "lab", text: "日期" }), h("div", { class: "row-line" }, a, "到", b), h("label", { class: "lab", text: "內容（點一下不放；拖左邊的把手或按箭頭換順序）" }), tag, pickList, say, again, stepRow, lookRow,
        h("p", { class: "say small", text: "網頁檔：一個檔，字和照片都在裡面，對方用瀏覽器就能看、改不到你的。拿到檔的人都看得到，傳出去就收不回來。" }), acts]);
      paint();
    });
  }

  function readDecks() {
    try { var d = JSON.parse(S.getPref("decks", "[]")); return Array.isArray(d) ? d.filter(function (x) { return x && typeof x.k === "string" && Array.isArray(x.o) && Array.isArray(x.x); }) : []; } catch (e) { return []; }
  }
  function writeDecks(list) {
    var s;
    list = list.slice(0, 8);
    while ((s = JSON.stringify(list)).length > 19000) list.pop();
    S.setPref("decks", s);
  }

  /** 選好的日誌 → 一個 .html 檔（docs/share.js）。照片一張一張放進去。 */
  function sharePage(list, f) {
    toast("正在準備…");
    var days = [], w = f.week ? C.week(S.items(), f.from, S.today()) : null;
    list.reduce(function (before, n) {
      return before.then(function () {
        var one = { when: n.time + (n.kind !== "log" ? "　" + C.kindName(n.kind) : ""), text: C.withFiles(n), pics: [] }, name = C.fmtLong(n.date);
        if (!days.length || days[days.length - 1].name !== name) days.push({ name: name, notes: [] });
        days[days.length - 1].notes.push(one);
        return (n.pics || []).reduce(function (b, id) {
          return b.then(function () { return S.picAny(id); }).then(function (p) { return p ? P.base64(p) : ""; }).then(function (d) { if (d) one.pics.push({ data: d, cap: (n.caps || {})[id] || "" }); });
        }, Promise.resolve());
      });
    }, Promise.resolve()).then(function () {
      var html = H.page({ title: w ? "每週回顧" : f.tag ? "#" + f.tag : "日誌", span: C.fmtLong(f.from) + (f.from === f.to ? "" : " 到 " + C.fmtLong(f.to)), made: C.fmtLong(S.today()) + " 用 Daybook 存的。這是那時候的一份，之後的修改不會出現在這裡。",
        now: w ? w.plan.now : "", next: w ? w.plan.next : "", done: w ? w.done.map(function (t) { return t.text; }) : [], late: w ? w.late.map(function (t) { return C.fmtShort(t.date) + " " + t.text; }) : [], days: days });
      hideToast();
      giveFile("daybook-" + f.from + "-" + f.to + (/^[A-Za-z0-9_.-]+$/.test(f.tag) ? "-" + f.tag : "") + ".html", html, "text/html");
    }).catch(function () { toast("網頁檔做不出來，請再試一次"); });
  }

  function printNotes(list, f, steps) {
    var box = h("div", { class: "print", id: "print" }, h("h1", { text: "日誌" + (f.tag ? "　#" + f.tag : "") }), h("p", { text: C.fmtLong(f.from) + (f.from === f.to ? "" : " 到 " + C.fmtLong(f.to)) }));
    var day = "", urls = [], waits = [];
    if (steps && steps.length) add(box, [h("h2", { text: "製程步驟" }), h("div", { class: "print-note" }, steps.map(function (s) { return h("p", { text: (s.date ? C.fmtShort(s.date) : "日期不明") + "　" + s.what + (s.text ? "　" + s.text : "") + (s.who ? "（" + s.who + "）" : "") }); }))]);
    if (f.week) {
      var w = C.week(S.items(), f.from, S.today());
      function part(title, rows) { if (rows.length) add(box, [h("h2", { text: title }), h("div", { class: "print-note" }, rows.map(function (r) { return h("p", { text: r }); }))]); }
      part("這週重點", w.plan.now ? [w.plan.now] : []);
      part("下週計畫", w.plan.next ? [w.plan.next] : []);
      part("做完的", w.done.map(function (t) { return "・" + t.text; }));
      part("還沒做的", w.late.map(function (t) { return "・" + C.fmtShort(t.date) + " " + t.text; }));
    }
    list.forEach(function (n) {
      if (n.date !== day) { day = n.date; add(box, h("h2", { text: C.fmtLong(day) })); }
      var pics = h("div", { class: "print-pics" });
      (n.pics || []).forEach(function (id) {
        var slot = h("figure");
        pics.appendChild(slot);
        waits.push(S.picAny(id).then(function (b) {
          if (!b) return null;
          var u = root.URL.createObjectURL(b), img = h("img", { alt: "" }), said = (n.caps || {})[id];
          urls.push(u); slot.appendChild(img);
          if (said) add(slot, h("figcaption", { text: said }));
          return new Promise(function (ok) { img.onload = img.onerror = ok; img.src = u; });
        }).catch(function () {}));
      });
      add(box, h("div", { class: "print-note" }, h("span", { class: "when", text: n.time + (n.kind !== "log" ? "　" + C.kindName(n.kind) : "") }), h("p", { text: C.withFiles(n) }), pics));
    });
    function off() { root.removeEventListener("afterprint", off); box.remove(); urls.forEach(function (u) { root.URL.revokeObjectURL(u); }); }
    toast("正在準備…印表機選「另存為 PDF」就是 PDF");
    Promise.all(waits).then(function () {
      doc.body.appendChild(box);
      root.addEventListener("afterprint", off);
      root.setTimeout(function () { hideToast(); root.print(); }, 60);
    });
  }

  // ------------------------------------------------------------ 記事本
  function viewBook() {
    if (state.pageId) return viewPage();
    var all = C.pages(S.items(), ""), list = C.pages(S.items(), state.bq), kinds = {}, n = { sop: 0, par: 0, list: 0 }, links = C.links(S.items()), docs = C.fileList(S.items());
    all.forEach(function (p) { var k = kinds[p.id] = C.pageKinds(p); if (k.sop) n.sop++; if (k.par) n.par++; if (k.list) n.list++; });
    var tab = state.btab === "link" || (state.btab === "file" && docs.length) ? state.btab : n[state.btab] ? state.btab : "", any = all.length || links.length || docs.length;
    if (tab === "sop" || tab === "par" || tab === "list") list = list.filter(function (p) { return kinds[p.id][tab]; });
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, h("h1", { class: "title", text: "記事本" }),
        h("p", { class: "subtitle", text: "不跟著日期走的：步驟、參數、連結、想到的事" })),
      !any && !state.bq.trim() ? null : h("div", { class: "head-tools" }, h("button", { class: "btn", type: "button", text: "匯入", "aria-label": "從別的記事本匯入", onclick: openImport }), h("button", { class: "btn primary", type: "button", text: "新的一頁", onclick: function () { go("#/book/new"); } })));
    dress(head, function () { return X.cluster(all.slice().sort(function (a, b) { return b.u - a.u; }).map(function (p) { return { n: p.text.length, pin: p.pin }; }), 420, 150); }, "一根一頁，最近改過的在中間；越長，寫得越多。");
    var rows = h("div", { class: "rows cards pages" }), nCv = C.cvs(S.items()).length;
    add(rows, tap(h("div", { class: "row cv-entry tap", "data-cv-open": "1" }, h("div", { class: "gut" }, icon("cv")), h("div", { class: "body" }, h("span", { class: "title-line", text: W.cv.name }),
      h("span", { class: "say small", text: nCv ? nCv + " 項" : W.cv.say }))), function () { go("#/cv"); }));
    var nVault = C.vaultParts(S.map).items.length;
    add(rows, tap(h("div", { class: "row cv-entry tap", "data-vault-open": "1" }, h("div", { class: "gut" }, icon("lock")), h("div", { class: "body" }, h("span", { class: "title-line", text: "上鎖的空間" }),
      h("span", { class: "say small", text: nVault ? nVault + " 筆，要解鎖密碼才看得到" : "放密碼、門禁碼這類：加密以後才存" }))), function () { go("#/vault"); }));
    var q = h("input", { class: "line-input", type: "search", "data-keep": "book-q", placeholder: tab === "file" ? "找檔名，或那一筆寫的字" : "找標題或內容", "aria-label": "搜尋記事本", value: state.bq });
    var qTimer = 0;
    q.addEventListener("input", function () {
      state.bq = q.value;
      root.clearTimeout(qTimer);
      qTimer = root.setTimeout(function () { render(true); }, 180);
    });
    if (any || state.bq.trim()) add(rows, h("div", { class: "row add" }, h("div", { class: "gut" }, icon("search")), h("div", { class: "body" }, q)));
    if (any) {
      var tabs = [["", "全部"], n.sop ? ["sop", W.sop.name + " " + n.sop] : null, n.list ? ["list", "清單 " + n.list] : null, n.par ? ["par", W.par.name + " " + n.par] : null, ["link", "影片、連結" + (links.length ? " " + links.length : "")], docs.length ? ["file", "檔案 " + docs.length] : null].filter(Boolean);
      add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, oneRow(h("div", { class: "chips" }, tabs.map(function (t) {
        return h("button", { class: "chip", type: "button", "data-tab": t[0], "aria-pressed": tab === t[0] ? "true" : "false", text: t[1], onclick: function () { state.btab = t[0]; render(true); } });
      })), "book"))));
    }
    if (tab === "link") { linkRows(rows, links); add(rows, endRow()); return h("section", { class: "sheet" }, head, rows); }
    if (tab === "file") {
      docs = C.fileList(S.items(), state.bq);
      docs.slice(0, 200).forEach(function (x) { add(rows, fileRow(x)); });
      if (!docs.length) add(rows, hint("沒有符合的檔案。"));
      add(rows, endRow());
      return h("section", { class: "sheet" }, head, rows);
    }
    var most = state.bn || 60;                                 // 幾百頁一次全部畫出來，手機切過來會卡
    list.slice(0, most).forEach(function (p) { add(rows, pageRow(p, true)); });
    if (list.length > most) add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("button", { class: "btn small", type: "button", text: "再看 " + Math.min(60, list.length - most) + " 頁（還有 " + (list.length - most) + " 頁）", onclick: function () { state.bn = most + 60; render(); } }))));
    if (!list.length) add(rows, state.bq.trim() || any ? hint(state.bq.trim() ? "沒有符合的頁面。" : "還沒有筆記。") : blank("book", "還沒有筆記", "放會一直用到的東西：照著做的步驟、參數、影片網址、想到的點子。邊打邊存，不用按儲存。", "寫第一頁", function () { go("#/book/new"); }));
    add(rows, endRow());
    return h("section", { class: "sheet" }, head, rows);
  }

  // ------------------------------------------------------------ 從別的記事本匯入、自動整理（tidy.js 認，這裡給人看、給人改）
  var KINDS = [["s", "步驟"], ["c", "補充"], ["r", "表格"], ["h", "小標"], ["p", "文字"], ["x", "不要"]];
  function kindName(k) { return KINDS.filter(function (x) { return x[0] === k; })[0][1]; }
  function parseDoc(s, type) { return new root.DOMParser().parseFromString(String(s).replace(/\son[a-z]+\s*=/gi, " data-off="), type); }                 // 只拿來讀字：不會跑裡面的程式、不會抓圖
  /** 剪貼簿 → 字；有清單、表格、標題的網頁內容先照它的格式排好。 */
  function pasted(e) {
    var d = e.clipboardData, html = d ? d.getData("text/html") : "", t = d ? d.getData("text/plain") : "", got = "";
    if (R.hasShape(html)) try { got = R.fromHtml(parseDoc(html, "text/html").body); } catch (x) { got = ""; }
    return { text: got.replace(/\s/g, "").length >= t.replace(/\s/g, "").length * .8 ? got : t, plain: t };
  }
  function said(lines) {
    var n = R.count(lines), l = [n.s ? n.s + " 個步驟" : "", n.r ? n.r + " 列表格" : "", n.h ? n.h + " 個小標" : ""].filter(Boolean);
    return l.length ? "認出 " + l.join("、") : "";
  }

  /** 看認得對不對、每一行可以改。pages：[{ title, text }]；done([{ title, text }]) 收整理好的。 */
  function openTidy(pages, done, o) {
    o = o || {};
    hideToast();
    var at = 0, P = pages.map(function (p) { var got = R.read(p.text, { keepTitle: !!p.title && !p.own }); return { title: (!p.own && p.title) || got.title || p.title || "", lines: got.lines, first: got.lines, raw: p.text }; });
    openDialog(o.name || "看一下認得對不對", function (dlg, d) {
      d.dirty();
      var top = h("div"), list = h("div", { class: "tidy" }), yes = h("button", { class: "btn primary", type: "button", "data-first": true, onclick: function () {
        var out = P.map(function (p) { return { title: p.title, text: p.asIs ? p.raw.replace(/\s+$/, "") : R.write(p.lines) }; });
        closeDialog(); done(out);
      } });
      function drag(e, i) {                                    // 抓著把手上下拖；步驟底下的補充跟著走；靠近邊緣會自己捲
        if (e.button) return;
        e.preventDefault();
        var p = P[at], n = R.span(p.lines, i), group = [], y = e.clientY, to = i, j;
        for (j = i; j < i + n; j++) group.push(list.querySelector('[data-i="' + j + '"]'));
        group.forEach(function (el) { el.classList.add("drag"); });
        [].forEach.call(list.querySelectorAll(".tidy-more"), function (el) { el.remove(); });
        var timer = root.setInterval(function () { var r = list.getBoundingClientRect(); if (y < r.top + 28) list.scrollTop -= 8; else if (y > r.bottom - 28) list.scrollTop += 8; else return; place(); }, 16);
        function place() {
          var next = [].filter.call(list.children, function (el) { if (group.indexOf(el) >= 0 || el.getAttribute("data-k") === "c") return false; var r = el.getBoundingClientRect(); return y < r.top + r.height / 2; })[0] || null;
          to = next ? +next.getAttribute("data-i") : p.lines.length;
          if (next !== group[n - 1].nextSibling) group.forEach(function (el) { list.insertBefore(el, next); });
        }
        function on(ev) { y = ev.clientY; ev.preventDefault(); place(); }
        function end(ev) {
          root.clearInterval(timer);
          root.removeEventListener("pointermove", on); root.removeEventListener("pointerup", end); root.removeEventListener("pointercancel", end);
          var top0 = list.scrollTop;
          if (ev.type === "pointerup") p.lines = R.move(p.lines, i, to);
          paint(); list.scrollTop = top0;
        }
        root.addEventListener("pointermove", on, { passive: false }); root.addEventListener("pointerup", end); root.addEventListener("pointercancel", end);
      }
      function paint(hot) {
        var p = P[at], n = R.count(p.lines), nums = R.numbers(p.lines);
        top.textContent = ""; list.textContent = "";
        yes.textContent = o.yes || (P.length > 1 ? "存成 " + P.length + " 頁" : "存成一頁");
        if (P.length > 1) add(top, h("div", { class: "tidy-turn" }, h("button", { class: "btn small", type: "button", text: "上一頁", disabled: at === 0, onclick: function () { at--; paint(); } }), h("span", { text: "第 " + (at + 1) + " 頁，共 " + P.length + " 頁" }),
          h("button", { class: "btn small", type: "button", text: "下一頁", disabled: at === P.length - 1, onclick: function () { at++; paint(); } })));
        if (!o.noTitle) { var t = h("input", { class: "box-input", type: "text", maxlength: String(C.MAX.title), "aria-label": "標題", placeholder: "標題（可以不寫）", value: p.title }); t.addEventListener("input", function () { p.title = t.value; }); add(top, t); }
        add(top, h("p", { class: "say", text: p.asIs ? "照原本的字，不整理。" : (said(p.lines) || "沒有認出步驟或表格") + "。認錯的按左邊改，拖把手換順序。" + (n.guess ? "標「猜」的沒有編號，是從字面判斷的。" : "") }));
        function whole(name, on, fn) { return h("button", { class: "chip", type: "button", "aria-pressed": on ? "true" : "false", text: name, onclick: function () { fn(); paint(); } }); }
        var every = p.lines.length > 1 && p.lines.every(function (l) { return l.k === "s" || l.k === "x"; });
        add(top, h("div", { class: "chips" }, whole("自動認的", !p.asIs && p.lines === p.first, function () { p.asIs = false; p.lines = p.first; }),
          whole("每行一步", !p.asIs && every && p.lines !== p.first, function () { p.asIs = false; p.lines = R.change(p.first, p.first.map(function (l, i) { return i; }), "s"); }),
          whole("照原本的字", !!p.asIs, function () { p.asIs = true; })));
        if (p.asIs) { add(list, h("div", { class: "tidy-raw", text: p.raw })); return; }
        p.lines.slice(0, 500).forEach(function (l, i) {
          var pickKind = h("select", { class: "pick", "aria-label": "這一行是什麼：" + l.t.slice(0, 20) }, KINDS.map(function (k) { return h("option", { value: k[0], text: k[1] }); }));
          pickKind.value = l.k;
          pickKind.addEventListener("change", function () {
            var was = R.mates(p.lines, i), k = pickKind.value, y = list.scrollTop;
            p.lines = R.change(p.lines, [i], k);
            paint({ i: i, k: k, more: was }); list.scrollTop = y;
          });
          var row = h("div", { class: "tidy-row", "data-k": l.k, "data-i": String(i) }), grip = l.k === "c" ? h("span", { class: "grip none" }) : h("button", { class: "grip", type: "button", "aria-label": "換順序：" + l.t.slice(0, 20) + "（拖曳，或按上下鍵）", title: "拖曳換順序" }, svg("grip"));
          if (l.k !== "c") {
            grip.addEventListener("pointerdown", function (e) { drag(e, i); });
            grip.addEventListener("keydown", function (e) {
              if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
              e.preventDefault();
              var to = i + R.span(p.lines, i), j = i - 1;
              if (e.key === "ArrowUp") { while (j > 0 && p.lines[j].k === "c") j--; to = j; } else if (to < p.lines.length) to += R.span(p.lines, to);
              if (to < 0 || (e.key === "ArrowDown" && i + R.span(p.lines, i) >= p.lines.length)) return;
              var me = p.lines[i], y0 = list.scrollTop, n0 = e.key === "ArrowUp" ? to : to - R.span(p.lines, i);
              p.lines = R.move(p.lines, i, to); paint(); list.scrollTop = y0;
              var g = list.querySelector('[data-i="' + n0 + '"] .grip'); if (g && me) g.focus();
            });
          }
          add(list, add(row, [grip, pickKind, h("div", { class: "tidy-text" }, l.k === "s" ? h("b", { text: nums[i] + ". " }) : null, l.cells ? l.cells.join("　｜　") : l.t, l.k === "s" && !l.sure ? h("span", { class: "guess", text: "猜" }) : null)]) || row);
          if (hot && hot.i === i && hot.more.length) add(list, h("div", { class: "tidy-more" }, h("button", { class: "btn small", type: "button", text: "同一段另外 " + hot.more.length + " 行也改成「" + kindName(hot.k) + "」", onclick: function () { var y = list.scrollTop; p.lines = R.change(p.lines, hot.more, hot.k); paint(); list.scrollTop = y; } })));
        });
        if (p.lines.length > 500) add(list, h("p", { class: "say small", text: "後面還有 " + (p.lines.length - 500) + " 行，照自動認的放進去，存好以後可以再改。" }));
      }
      add(dlg, [top, list, h("div", { class: "acts" }, yes, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
      paint();
    });
  }

  /** 太長的一頁拆開（一頁有字數上限）：在空行的地方拆，不會少字。 */
  function parts(p) {
    var out = [], cur = "", max = C.MAX.text - 200;
    p.text.split("\n\n").forEach(function (b) {
      while (b.length > max) {                                  // 一大段：在換行的地方切，整段都沒有換行才硬切
        var cutAt = b.lastIndexOf("\n", max);
        if (cutAt < 1) cutAt = max;
        if (cur) { out.push(cur); cur = ""; }
        out.push(b.slice(0, cutAt)); b = b.slice(cutAt).replace(/^\n/, "");
      }
      if (cur && cur.length + b.length + 2 > max) { out.push(cur); cur = b; } else cur = cur ? cur + "\n\n" + b : b;
    });
    if (cur.trim()) out.push(cur);
    return out.map(function (t, i) { return { title: (p.title || "").slice(0, C.MAX.title - 8) + (out.length > 1 ? "（" + (i + 1) + "）" : ""), text: t }; });
  }
  function savePages(list) {
    var made = [];
    list.forEach(function (p) { parts(p).forEach(function (x) { var it = C.makePage(x, S.ctx()); if (it) made.push(it); }); });
    if (!made.length) { toast("沒有東西可以存"); return; }
    save(made);
    toast(made.length > 1 ? "匯入了 " + made.length + " 頁" : "存好了", "復原", function () { save(made.map(function (it) { return C.remove(S.map[it.id] || it, S.ctx()); })); go("#/book"); });
    go(made.length === 1 ? "#/book/" + made[0].id : "#/book");
  }

  function openImport() {
    openDialog("從別的記事本匯入", function (dlg) {
      var ta = h("textarea", { class: "box-input tidy-in", "data-first": true, "aria-label": "貼上內容", placeholder: "在別的 App 全選、複製，貼在這裡" });
      var input = h("input", { type: "file", multiple: true, accept: ".pdf,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.txt,.md,.markdown,.csv,.tsv,.html,.htm,.enex,text/plain,text/markdown,text/csv,text/html", hidden: true });
      ta.addEventListener("paste", function (e) {
        var got = pasted(e);
        if (!got.text || got.text === got.plain) return;
        e.preventDefault();
        ta.setRangeText(got.text, ta.selectionStart, ta.selectionEnd, "end");
      });
      input.addEventListener("change", function () {
        var files = [].slice.call(input.files), bad = [];
        Promise.all(files.map(function (f) {
          return new Promise(function (ok) {
            if (/\.pdf$/i.test(f.name) || f.type === "application/pdf") {          // PDF：在這台裝置上讀字（paper.js），掃描的、上鎖的讀不了
              A.readFile(f).then(function (r) { var t = String(r.text || "").trim(); if (!t) bad.push(f.name); ok(t ? [{ title: f.name.replace(/\.pdf$/i, ""), text: t }] : []); }, function () { bad.push(f.name); ok([]); });
              return;
            }
            if (f.size > 20 * 1048576) { bad.push(f.name); ok([]); return; }
            var r = new root.FileReader(), word = /\.docx$/i.test(f.name);
            r.onload = function () {
              if (word) { R.readDocx(f.name, r.result, parseDoc).then(function (got) { if (!got.length) bad.push(f.name); ok(got); }).catch(function () { bad.push(f.name); ok([]); }); return; }
              try { var got = R.fromFile(f.name, r.result, parseDoc); if (!got.length) bad.push(f.name); ok(got); } catch (e) { bad.push(f.name); ok([]); }
            };
            r.onerror = function () { bad.push(f.name); ok([]); };
            if (word) r.readAsArrayBuffer(f); else r.readAsText(f);
          });
        })).then(function (all) {
          var list = Array.prototype.concat.apply([], all);
          if (list.length) openTidy(list, savePages);
          if (bad.length) toast("讀不出內容：" + bad.slice(0, 3).join("、") + (bad.length > 3 ? "…" : ""));
        });
      });
      add(dlg, [h("p", { class: "say", text: "會自動認出步驟、表格和小標，下一步可以改。只在這台裝置上處理，不連網。" }), ta, input,
        h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "下一步", onclick: function () { if (!ta.value.trim()) { toast("先貼上內容，或選檔案"); ta.focus(); return; } openTidy([{ title: "", text: ta.value }], savePages); } }),
          h("button", { class: "btn", type: "button", text: "選檔案…", onclick: function () { input.click(); } }), h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog })),
        h("p", { class: "say small", text: "檔案可以選 PDF、Word（.docx）、txt、Markdown、CSV、網頁檔、Evernote 的 .enex，一次可以選好幾個。照片和掃描的 PDF 裡的字認不出來；PDF 裡的表格會變成一般的字。" })]);
    });
  }

  // ------------------------------------------------------------ 影片、連結：哪一頁、哪一筆日誌裡的都在這裡
  var LINK_PAGE = "影片、連結";
  function linkRows(rows, links) {
    var q = state.bq.trim().toLowerCase(), hits = links.filter(function (l) { return !q || (l.say + " " + l.url + " " + l.site).toLowerCase().indexOf(q) >= 0; });
    var input = h("input", { class: "line-input", type: "text", "data-keep": "link-add", enterkeyhint: "done", autocomplete: "off", placeholder: "貼上網址，前面可以寫標題", "aria-label": "加一個連結", value: draft.link || "" });
    function submit() {
      var t = input.value.trim(), got;
      if (!(t.match(C.URL_RE) || []).length) { if (t) toast("沒有看到網址（要有 http 開頭）"); input.focus(); return; }
      got = C.pages(S.items(), "").filter(function (p) { return p.title === LINK_PAGE; })[0];
      draft.link = ""; input.value = "";
      save([got ? C.edit(got, { text: got.text.replace(/\s+$/, "") + "\n" + t }, S.ctx()) : C.makePage({ title: LINK_PAGE, text: t }, S.ctx())]);
      toast("收好了");
    }
    input.addEventListener("input", function () { draft.link = input.value; });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); submit(); } });
    add(rows, h("div", { class: "row add" }, h("div", { class: "gut" }, icon("plus")), h("div", { class: "body" }, input, h("button", { class: "btn small", type: "button", text: "收起來", onclick: submit }))));
    hits.slice(0, 200).forEach(function (l) {
      var it = l.it, from = it.t === "page" ? it.title || "沒有標題" : C.fmtRel(it.date || C.ymd(new Date(it.u)), S.today()) + "的" + (it.t === "note" ? "日誌" : "待辦");
      var a = h("a", { class: "body link-row", href: l.url, target: "_blank", rel: "noopener noreferrer", title: l.url }, h("div", { class: "title-line" }, solid(l.say || l.short)), h("div", { class: "meta" }, h("span", { text: l.say ? l.short : l.site }), h("span", { text: from })));
      add(rows, h("div", { class: "row" }, h("div", { class: "gut" }, icon(l.video ? "play" : "link")), a,
        h("button", { class: "btn small side-btn", type: "button", text: "原文", "aria-label": "到原來寫的地方：" + from, onclick: function () { if (it.t === "page") go("#/book/" + it.id); else if (it.t === "note") openNote(it.id); else openTodo(it.id); } })));
    });
    if (!hits.length) add(rows, hint(q ? "沒有符合的連結。" : "還沒有連結。YouTube 按「分享 → 複製連結」，貼到上面就好；寫在日誌、記事裡的網址也會自動出現在這裡。"));
  }

  // ------------------------------------------------------------ 看一頁記事：標題、步驟（可以打勾）、表格（點一列）
  /** 有步驟、表格、小標、連結、附檔的頁，打開先「看」；一般的記事照舊打開就能寫。 */
  function structured(p) { return !p.tpl && (!!p.files || (p.text.match(C.URL_RE) || []).length > 0 || C.blocks(p.text).some(function (b) { return b.k !== "p"; })); }

  // 做到哪一步：只記在這台裝置（最近三頁），隔天自動從頭
  function readRun(id, n) {
    for (var i = 0; i < 3; i++) {
      var r = (S.getPref("run" + i, "") || "").split("|");
      if (r[0] === id) return r[1] === S.today() && +r[2] === n ? { slot: i, on: r[3] || "" } : { slot: i, on: "" };
    }
    return { slot: -1, on: "" };
  }
  function writeRun(id, n, on) {
    var cur = readRun(id, n), slot = cur.slot;
    if (slot < 0) { for (slot = 0; slot < 3 && S.getPref("run" + slot, ""); slot++); if (slot === 3) { slot = 0; S.setPref("run0", S.getPref("run1", "")); S.setPref("run1", S.getPref("run2", "")); slot = 2; } }
    S.setPref("run" + slot, id + "|" + S.today() + "|" + n + "|" + on);
  }
  function nextStep(on) { var i = on.indexOf(false, on.lastIndexOf(true) + 1); return i < 0 ? on.indexOf(false) : i; }      // 最後做完的那一步的後面（故意跳過的不回頭）；後面都做了 → 跳過的第一步；全部做完 → -1
  function stepsOf(bl) { return bl.reduce(function (all, b) { return b.k === "steps" ? all.concat(b.items) : all; }, []); }
  function packRun(list) { var s = ""; for (var i = 0; i < list.length; i += 5) { var v = 0; for (var k = 0; k < 5; k++) if (list[i + k]) v += 1 << k; s += v.toString(32); } return s; }
  function unpackRun(s, n) { var out = []; for (var i = 0; i < n; i++) out.push(!!(parseInt(s.charAt(Math.floor(i / 5)) || "0", 32) & (1 << i % 5))); return out; }

  /** 帶進今天的日誌：先放進「記一筆」讓人補字，不直接存。 */
  function toJournal(text) {
    draft.quickText = (draft.quickText.trim() ? draft.quickText.replace(/\s+$/, "") + "\n" : "") + text;
    if (draft.noteKind === "log") draft.noteKind = "exp";
    openQuick("note");
    var ta = $layer.querySelector("textarea");
    if (ta) { grow(ta); caretAt(ta, ta.value.length); }
  }

  /** 回上一層：每一頁都長一樣。 */
  function backBtn(name, fn) { return h("button", { class: "btn small back", type: "button", onclick: fn }, icon("left"), name); }

  /** 可以勾的清單（v0.49.0）：勾了就是改那一行的字，所以留著、會同步。按的時候才看現在的字：別台剛改過就不動，免得勾錯行。 */
  var justTicked = "";                                         // 剛剛勾的那一項（整頁會重畫，彈一下靠它認）
  // 勾好的收在下面一列（v0.50.0）：收的是「打開這一頁時就勾好的」。正在勾的留在原本的位置，不然一勾清單就往上跳，下一下會按到別項。離開這一頁（route）就重算。
  var tucked = { id: "", list: {}, open: {} };                 // list：第幾個清單 → { 那一項的字: 1 }
  function tuck(b, k) { var o = {}; b.items.forEach(function (x) { if (x.on) o[x.t.split("\n")[0]] = 1; }); return (tucked.list[k] = o); }
  var fixing = null;                                           // 正在改的那一項：[哪一頁|第幾個清單, 第幾行, 原本的字, 改到一半的字]
  function checkList(body, p, b, k) {
    var did = b.items.filter(function (x) { return x.on; }).length, n = b.items.length, key = p.id + "|" + k;
    if (tucked.id !== p.id) tucked = { id: p.id, list: {}, open: {} };
    var away = tucked.list[k] || tuck(b, k), under = b.items.filter(isAway).length, open = !!tucked.open[k];
    function isAway(x) { return x.on && !!away[x.t.split("\n")[0]]; }
    function put(text, said) {
      var cur = S.map[p.id], next = text !== null && cur && !cur.x && C.edit(cur, { text: text }, S.ctx());
      if (!next || text.length > C.MAX.text) { toast(next ? "這一頁放不下了" : "這一頁剛剛在別的地方改過，再按一次"); render(true); return false; }
      if (said) saveMany([next], said); else save([next]);
      return true;
    }
    if (n > 1) {
      var on = b.items.map(function (x) { return x.on; }), grid = X.chain(on, Math.min(560, root.innerWidth - 84), -1, -1), art = crystal(grid.list, grid.w, grid.h, isGem() ? "mid" : "flat");
      art.setAttribute("width", grid.w); art.setAttribute("height", grid.h);
      add(body, h("div", { class: "run checks-bar" }, h("div", { class: "run-art" }, art), h("div", { class: "run-line" }, h("span", { role: "status", text: did === n ? "都勾好了" : "勾了 " + did + "／" + n }),
        did ? h("button", { class: "btn small", type: "button", text: "全部不勾", onclick: function () { put(C.clearChecks((S.map[p.id] || p).text, b), "勾都拿掉了，可以再用一次"); } }) : null)));
    }
    /** 改字、刪掉（v0.52.0）。刪掉可以復原。 */
    function drop(x) { fixing = null; put(C.fixCheck((S.map[p.id] || p).text, x.line, "", x.t.split("\n")[0]), "已刪掉「" + x.t.split("\n")[0].slice(0, 16) + "」"); }
    function fixRow(x) {
      var name = x.t.split("\n")[0], inp = h("input", { class: "line-input", type: "text", enterkeyhint: "done", maxlength: "300", "data-keep": "check-fix", "aria-label": "改這一項", value: fixing[3] });
      function ok() {
        var t = inp.value.replace(/\s+/g, " ").trim();
        if (!t) { drop(x); return; }
        fixing = null;
        if (t === name) { render(true); return; }
        if (away[name]) { delete away[name]; away[t] = 1; }
        put(C.fixCheck((S.map[p.id] || p).text, x.line, t, name));
      }
      inp.addEventListener("input", function () { fixing[3] = inp.value; });
      inp.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !composing(e)) { e.preventDefault(); ok(); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fixing = null; render(true); }
      });
      return h("li", { class: "fix" }, inp, h("button", { class: "btn small primary", type: "button", text: "好", onclick: ok }), iconBtn("trash", "刪掉這一項", function () { drop(x); }));
    }
    function row(x, i) {
      if (fixing && fixing[0] === key && fixing[1] === x.line && fixing[2] === x.t.split("\n")[0]) return fixRow(x);
      var li = h("li", { class: (x.on ? "on" : "") + (justTicked === key + "|" + i ? " pop" : "") }), btn = h("button", { class: "step-no", type: "button", role: "checkbox", "data-keep": "check-" + k + "-" + i, "aria-checked": x.on ? "true" : "false", "aria-label": x.t.slice(0, 80) }, svg("check"));
      function flip() {
        T.tick();
        justTicked = x.on ? "" : key + "|" + i;
        delete away[x.t.split("\n")[0]];                       // 拿掉勾：回到原本的位置；再勾也留在那裡
        if (put(C.setCheck((S.map[p.id] || p).text, x.line, !x.on, x.t.split("\n")[0])) && !x.on && did + 1 === n && n > 1) burst();
        justTicked = "";
      }
      btn.addEventListener("click", function (e) { e.stopPropagation(); flip(); });
      li.addEventListener("click", flip);
      var pen = iconBtn("journal", "改或刪掉：" + x.t.split("\n")[0].slice(0, 40), function (e) {
        e.stopPropagation();
        fixing = [key, x.line, x.t.split("\n")[0], x.t.split("\n")[0]];
        render(true);
        var el = $main.querySelector('[data-keep="check-fix"]');
        if (el) { el.focus(); caretEnd(el); }
      }, "pen");
      add(li, [btn, h("div", null, rich(x.t)), pen]);
      if (T.coarse()) T.swipe(li, { left: { label: "刪除", cls: "del", run: function () { drop(x); } }, right: null });
      return li;
    }
    function rows(want) { return b.items.map(function (x, i) { return isAway(x) === want ? row(x, i) : null; }); }
    if (under < n) add(body, h("ul", { class: "steps-list checks" }, rows(false)));
    var input = h("input", { class: "line-input", type: "text", enterkeyhint: "done", maxlength: "300", "data-keep": "check-add-" + k, placeholder: "加一項", "aria-label": "清單加一項", value: draft.check && draft.check[0] === key ? draft.check[1] : "" });
    function more() {
      var t = input.value.trim(), cur = S.map[p.id], now = cur && C.blocks(cur.text).filter(function (y) { return y.k === "checks"; })[k];
      if (!t) { input.focus(); return; }
      draft.check = null;
      if (!now || !put(C.addCheck(cur.text, now, t))) draft.check = [key, t];
    }
    input.addEventListener("input", function () { draft.check = [key, input.value]; });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); more(); } });
    add(body, h("div", { class: "row-line check-add" }, input, h("button", { class: "btn small", type: "button", text: "加", onclick: more })));
    if (!did) return;
    add(body, h("button", { class: "tuck", type: "button", "data-keep": "check-tuck-" + k, "aria-expanded": under ? String(open) : null, onclick: function () {
      tucked.open[k] = !!under && !open;
      if (!under || open) tuck(b, k);                          // 收起來：剛剛勾的也一起
      render(true);
    } }, icon(under && open ? "up" : "down"), under ? "勾好的 " + under + " 項" : "把勾好的 " + did + " 項收起來"));
    if (under && open) add(body, h("ul", { class: "steps-list checks under" }, rows(true)));
  }

  function viewRead(p) {
    var bl = C.blocks(p.text), body = h("div", { class: "editor read" }), name = p.title || "這一頁";
    var n = Math.min(stepsOf(bl).length, 200), on = unpackRun(readRun(p.id, n).on, n), at = 0, items = [], pop = -1;
    var bar = h("div", { class: "run", role: "status" });
    function paintBar() {
      var k = on.filter(Boolean).length;
      bar.textContent = "";
      bar.hidden = !n;
      bar.classList.toggle("going", k > 0);
      if (!n) return;
      var next = nextStep(on), grid = X.chain(on, Math.min(560, root.innerWidth - 84), pop, next), art = crystal(grid.list, grid.w, grid.h, isGem() ? "mid" : "flat");
      art.setAttribute("width", grid.w); art.setAttribute("height", grid.h);
      items.forEach(function (li, i) { li.classList.toggle("next", k > 0 && i === next); });
      add(bar, [h("div", { class: "run-art" }, art), h("div", { class: "run-line" }, h("span", { text: k === 0 ? n + " 個步驟，做完一步點一下" : k === n ? "全部做完了" : "做到 " + k + "／" + n }),
        k ? h("button", { class: "btn small", type: "button", text: "從頭", onclick: function () { on = on.map(function () { return false; }); writeRun(p.id, n, ""); render(true); } }) : null,
        k ? h("button", { class: "btn small" + (k === n ? " primary" : ""), type: "button", text: "記進日誌", onclick: function () {
          toJournal("照「" + name + "」做" + (k === n ? "完 " + n + " 步" : "到第 " + k + " 步") + "。\n");
        } }) : null)]);
    }
    if (p.pics) add(body, h("div", { class: "thumbs" }, p.pics.map(function (id, i) { return thumb(id, "照片 " + (i + 1), function () { openPhotos(p.pics, i, p.id); }); })));
    add(body, [fileRows(p.files), takeAll(p.files, p.pics)]);
    add(body, bar);
    var tables = 0, lists = 0;
    bl.forEach(function (b) {
      if (b.k === "checks") { checkList(body, p, b, lists++); return; }
      if (b.k === "h") add(body, h("h2", { class: "read-h" }, rich(b.text)));
      else if (b.k === "p") add(body, h("p", { class: "read-p" }, rich(b.text)));
      else if (b.k === "steps") add(body, h("ol", { class: "steps-list" }, b.items.map(function (t, k) {
        var i = at++, li = h("li"), btn = h("button", { class: "step-no", type: "button", role: "checkbox", "aria-label": "第 " + (k + 1) + " 步：" + t.slice(0, 60) }, h("b", { text: String(k + 1) }), svg("check"));
        function paint() { li.className = on[i] ? "on" : ""; btn.setAttribute("aria-checked", on[i] ? "true" : "false"); }
        function flip() { if (i >= n) return; on[i] = !on[i]; pop = on[i] ? i : -1; T.tick(); writeRun(p.id, n, packRun(on)); paint(); paintBar(); stepTicked(p.id, i); if (on.every(Boolean)) burst(); }
        btn.addEventListener("click", function (e) { e.stopPropagation(); flip(); });
        li.addEventListener("click", flip);
        add(li, [btn, h("div", null, rich(t), countChips(p.id, i, t))]);
        paint();
        items[i] = li;
        return li;
      })));
      else {
        var which = tables++;
        sortable(body, p.id, which, b);
        add(body, h("div", { class: "row-line table-acts" }, h("button", { class: "btn small", type: "button", text: "加一列", onclick: function () { openRow(p.id, which, -1); } }),
          h("button", { class: "btn small", type: "button", text: "改欄位", onclick: function () { openCols(p.id, which); } }), b.rows.length ? h("span", { class: "say small", text: "點一列可以改，或記進日誌" }) : null));
      }
    });
    paintBar();
    var pin = iconBtn("pin", "釘選在最上面", function () { save([C.edit(S.map[p.id], { pin: !p.pin }, S.ctx())]); toast(p.pin ? "已取消釘選" : "已釘選在最上面"); });
    pin.setAttribute("aria-pressed", p.pin ? "true" : "false");
    var head = h("header", { class: "sheet-head read-head" },
      h("div", { class: "head-main" }, backBtn("記事本", function () { go("#/book"); })),
      h("div", { class: "head-tools" }, pin, h("button", { class: "btn primary", type: "button", text: "改內容", onclick: function () { state.pageEdit = p.id; render(false); } })),
      h("h1", { class: "read-title", text: p.title || "沒有標題" }));
    return h("section", { class: "sheet" }, head, body);
  }

  // ------------------------------------------------------------ 步驟倒數（v0.46.0）：步驟裡寫了時間（「烤 90 s」），點一下就開始數
  // 記的是「什麼時候到」，所以關掉再開、手機鎖住再回來都接得上；只在這台裝置（偏好 count0～count2）。
  // 手機鎖住、切到別的 App 時網頁是停住的，不會響：數的時候請螢幕不要自己關（wakeLock），iPhone 可以按鈴交給系統的計時器（bellOf）。電腦留在右下角的，由那邊說（remind.py）。
  var COUNTS = 3, counts = null, $counts = null, beatTimer = 0, rang = 0, alarm = false, sound = null, awake = null, askedAt = 0;
  function countsOf() {
    if (counts) return counts;
    counts = [];
    for (var i = 0; i < COUNTS; i++) {
      var r = (S.getPref("count" + i, "") || "").split("|");
      if ((r.length === 5 || r.length === 6) && +r[1] > 0 && Date.now() - +r[2] < 3600000) counts.push({ page: r[0], secs: +r[1], end: +r[2], step: +r[3], name: r[4], sys: r[5] === "b" });      // sys：交給 iPhone 的計時器了
    }
    return counts;
  }
  function keepCounts() {
    for (var i = 0; i < COUNTS; i++) {
      var c = counts[i], v = c ? [c.page, c.secs, c.end, c.step, c.name].concat(c.sys ? "b" : []).join("|") : "";
      if (S.getPref("count" + i, "") !== v) S.setPref("count" + i, v);
    }
  }
  function countChips(page, step, text) {
    var l = C.stepTimes(text);
    return l.length ? h("div", { class: "step-times" }, l.map(function (secs) {
      return h("button", { class: "chip timer-chip", type: "button", "data-count": page + "|" + step + "|" + secs, onclick: function (e) { e.stopPropagation(); startCount(page, step, secs, text); } }, icon("clock"), h("span", { class: "sr", text: "倒數 " }), h("b", { text: C.clock(secs) }));
    })) : null;
  }
  function startCount(page, step, secs, text) {
    var l = countsOf(), same = l.filter(function (c) { return c.page === page && c.step === step && c.secs === secs; })[0];
    if (same && same.end > Date.now()) { openCount(same); return; }
    if (same) l.splice(l.indexOf(same), 1);
    if (l.length >= COUNTS) { toast("一次最多三個倒數，先停掉一個"); return; }
    l.push({ page: page, secs: secs, end: Date.now() + secs * 1000, step: step, name: countName(text) });
    T.tick(); wakeSound(); keepCounts(); beat();
    if (S.mode !== "pc" && onApple() && !S.getPref("bell", "")) { S.setPref("bell", "0"); toast("要鎖住手機的話，按倒數旁邊的鈴，交給 iPhone 的計時器", "", null, 7000); }
  }
  function countName(text) { return text.replace(/[|\s]+/g, " ").trim().slice(0, 36); }
  /** 倒數的那一步，現在能不能打勾：→ { n, on, more 後面還有沒有 }；那一頁拿掉了、那一步改過了、已經打勾了 → null。 */
  function stepAt(c) {
    var p = S.map[c.page], all = p && !p.x ? stepsOf(C.blocks(p.text)) : [], n = Math.min(all.length, 200), on;
    if (c.step >= n || countName(all[c.step]) !== c.name) return null;
    on = unpackRun(readRun(c.page, n).on, n);
    return on[c.step] ? null : { n: n, on: on, more: on.some(function (x, i) { return !x && i !== c.step; }) };
  }
  /** 時間到了按「做完，下一步」：那一步打勾、不再響，捲到下一步（別頁的話先過去）。下一步有寫時間也不自己開始：東西通常還沒放好。 */
  function stepDone(c) {
    var s = stepAt(c);
    stopCount(c);
    if (!s) return;
    s.on[c.step] = true; writeRun(c.page, s.n, packRun(s.on)); T.tick();
    if (state.pageId === c.page) flushEditor();
    state.pageEdit = ""; hit = s.more ? ".steps-list li.next" : ".run";
    go("#/book/" + c.page);
    if (!s.more) burst();
  }
  /** 自己把那一步打勾了：時間已經到的那一個就收起來，不用再按「知道了」。 */
  function stepTicked(page, i) { countsOf().filter(function (c) { return c.done && c.page === page && c.step === i; }).forEach(stopCount); }
  function moreCount(c) {
    if (c.sys && !c.done) toast("iPhone 的計時器不會跟著加。要的話再按一次鈴", "", null, 6000);
    c.end = Math.max(c.end, Date.now()) + 60000; c.done = false; c.sys = false; wakeSound(); keepCounts(); beat();
  }
  function stopCount(c) { var l = countsOf(), i = l.indexOf(c); if (i >= 0) l.splice(i, 1); keepCounts(); beat(); }
  function wakeSound() {                                       // 聲音要在點下去的那一刻打開，之後才響得了
    try { var A_ = root.AudioContext || root.webkitAudioContext; if (!sound && A_) sound = new A_(); if (sound && sound.state !== "running") sound.resume(); } catch (e) { sound = null; }
  }
  function ring() {
    try { if (root.navigator.vibrate) root.navigator.vibrate([180, 90, 180]); } catch (e) { /* 不能震 */ }
    if (!sound) return;
    try {
      if (sound.state !== "running") sound.resume();
      [0, .22, .44].forEach(function (t) {
        var o = sound.createOscillator(), g = sound.createGain(), at = sound.currentTime + t;
        o.frequency.value = 880;
        g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(.28, at + .02); g.gain.exponentialRampToValueAtTime(.0001, at + .17);
        o.connect(g); g.connect(sound.destination); o.start(at); o.stop(at + .2);
      });
    } catch (e) { /* 沒有聲音就靠畫面 */ }
  }
  function holdScreen(want) {
    if (!want || doc.visibilityState !== "visible") { if (awake) { awake.release().catch(function () {}); awake = null; } return; }
    if (awake || !root.navigator.wakeLock || Date.now() - askedAt < 20000) return;
    askedAt = Date.now();
    root.navigator.wakeLock.request("screen").then(function (w) {
      if (!countsOf().length) { w.release(); return; }         // 等的時候已經停掉了
      awake = w;
      w.addEventListener("release", function () { if (awake === w) { awake = null; askedAt = 0; } });
    }, function () { /* 省電模式不給：照舊 */ });
  }
  function beat() {                                            // 有在數的時候才跑
    var l = countsOf(), now = Date.now(), next = 1000, loud = false;
    root.clearTimeout(beatTimer); beatTimer = 0;
    l.forEach(function (c) {
      var left = c.end - now;
      if (left > 0) { next = Math.min(next, left % 1000 + 20); return; }
      if (!c.done) { c.done = true; rang = 0; if ($layer.firstChild) { alarm = true; toast("時間到：" + c.name, "知道了", function () { alarm = false; stopCount(c); }, 60000); } }
      if (left > (c.sys ? -1500 : -120000)) loud = true;       // 響兩分鐘就不響了，畫面照舊留著。交給 iPhone 的那邊會一直響，這裡響一聲就好
    });
    if (loud && now - rang > 3800) { rang = now; ring(); }
    paintCounts(now);
    holdScreen(l.some(function (c) { return !c.sys && c.end > now - 120000; }));
    if (l.length) beatTimer = root.setTimeout(beat, next);
  }
  /** 旁邊的鈴（只有 iPhone、iPad 有，v0.47.0）：交給系統的計時器，鎖住手機也會響。網頁開不了「時鐘」，只能請內建的「捷徑」跑使用者自己做的那一個；
   *  出去的只有剩幾秒（C.ringUrl）。有沒有成功網頁看不到，所以第一次先設定、請人自己聽過（偏好 bell：""｜"0" 說過有鈴｜"1" 聽過會響）。 */
  function bellOf(c, wide) {
    var a = h("a", { class: wide ? "btn" : "icon-btn timer-bell" + (c.sys ? " on" : ""), href: C.ringUrl((c.end - Date.now()) / 1000), title: "鎖住手機也會響" }, wide ? (c.sys ? "再交一次" : "交給 iPhone 的計時器") : [icon("bell"), h("span", { class: "sr", text: c.sys ? "已經交給 iPhone 的計時器" : "交給 iPhone 的計時器，鎖住手機也會響" })]);
    a.addEventListener("click", function (e) {
      if (S.getPref("bell", "") !== "1") { e.preventDefault(); openBell(); return; }
      if (c.sys && !wide) { e.preventDefault(); openCount(c); return; }
      a.href = C.ringUrl((c.end - Date.now()) / 1000);         // 按下去的那一刻還剩幾秒
      c.sys = true; keepCounts();
      root.setTimeout(function () { if (wide) closeDialog(); beat(); }, 0);
    });
    return a;
  }
  function openBell() {
    hideToast();
    openDialog("鎖住手機也會響", function (dlg) {
      function li(text, more) { return h("li", null, text, more || null); }
      add(dlg, [h("p", { class: "say", text: "手機鎖住時網頁是停住的，響不了；iPhone 自己的計時器可以。在內建的「捷徑」做一個來開它，做一次就好：" }),
        h("ol", { class: "bell-steps" }, li("打開「捷徑」，會是一個新的。", h("a", { class: "btn small", href: "shortcuts://create-shortcut", text: "打開捷徑" })),
          li("在最下面搜尋「計時」，選時鐘圖示、「開始計時」開頭的那一個。"),
          li("點那一行的時間，在鍵盤上面那排選「捷徑輸入」（沒有的話，按住那一格）；後面的單位改成「秒」。"),
          li(["點最上面的名稱，重新命名成 ", h("b", { text: C.RING_NAME }), "（要一模一樣），再按右上角完成。"]),
          li("回到這裡試一次。", h("a", { class: "btn small", href: C.ringUrl(5), text: "試 5 秒" }))),
        h("details", { class: "bell-help" }, h("summary", { text: "沒有響？" }), h("p", { class: "say small", text: "打開那個捷徑看三件事：名稱是 " + C.RING_NAME + "，前後沒有空格；數字那一格是藍色的「捷徑輸入」；單位是「秒」。" }),
          h("a", { class: "btn small", href: "shortcuts://open-shortcut?name=" + C.RING_NAME, text: "打開那個捷徑" })),
        h("p", { class: "say small", text: "交過去的只有幾秒，步驟的字不會過去。第一次可能會問要不要打開「捷徑」，按「打開」；響完從左上角或主畫面回到 Daybook。" }),
        h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "有響，以後都這樣", onclick: function () { S.setPref("bell", "1"); closeDialog(); beat(); toast("好了。以後按鈴就會交給 iPhone 的計時器"); } }), h("button", { class: "btn", type: "button", text: "關起來", onclick: closeDialog }))]);
    });
  }

  function paintCounts(now) {
    var l = countsOf(), here = state.pageId, key = l.map(function (c) { c.can = c.done ? stepAt(c) : null; return c.page + c.step + "." + c.secs + (c.can ? c.can.more ? "!+" : "!=" : c.done ? "!" : (c.page === here ? "-" : "") + (c.sys ? "b" : "")); }).join(), bell = S.mode !== "pc" && onApple();
    if (!$counts) { if (!l.length) return; $counts = h("div", { class: "timers", role: "region", "aria-label": "倒數" }); doc.body.appendChild($counts); }
    $counts.hidden = !l.length;                                // 先露出來才量得到多高
    $counts.classList.toggle("right", $fab.hidden);            // 沒有「＋」的頁面靠右：左邊是步驟的字
    if ($counts.getAttribute("data-k") !== key) {
      $counts.setAttribute("data-k", key);
      $counts.textContent = "";
      $counts.classList.toggle("loud", l.some(function (c) { return c.done; }));
      l.forEach(function (c) {
        var pill = c.done ? null : h("button", { class: "timer", type: "button", onclick: function () { openCount(c); } }, h("i", { class: "timer-ring", "aria-hidden": "true" }), h("span", { class: "sr", text: "正在倒數 " }), h("b"),
          h("span", { class: c.page === here ? "sr" : "", text: c.name }));         // 就在那一頁：步驟上看得到是哪一步，不用再寫一次擋住字
        add($counts, c.done ? h("div", { class: "timer done", role: "alert" }, h("div", { class: "timer-say" }, h("b", { text: "時間到" }, h("i", { class: "late-by", "aria-hidden": "true" })), h("span", { text: c.name })),
            h("div", { class: "timer-acts" }, h("button", { class: "btn small", type: "button", text: "再 1 分鐘", onclick: function () { moreCount(c); } }), h("button", { class: "btn small" + (c.can ? "" : " primary"), type: "button", text: "知道了", onclick: function () { stopCount(c); } }),
              c.can ? h("button", { class: "btn small primary", type: "button", "data-next": "1", text: c.can.more ? "做完，下一步" : "做完了", onclick: function () { stepDone(c); } }) : null)) : bell ? h("div", { class: "timer-row" }, pill, bellOf(c)) : pill);
      });
      doc.documentElement.style.setProperty("--counts", l.length ? $counts.offsetHeight + 8 + "px" : "0px");      // 提示往上讓
    }
    function left(c) { return C.clock(Math.ceil((c.end - now) / 1000)); }
    l.forEach(function (c, i) {
      var el = $counts.children[i], over = Math.floor((now - c.end) / 1000);
      if (c.done) { el.querySelector(".late-by").textContent = over >= 3 ? " +" + C.clock(over) : ""; return; }      // 鎖住手機、離開一下再回來：看得到過了多久
      el.querySelector("b").textContent = left(c);
      el.querySelector(".timer-ring").style.setProperty("--p", String(Math.round(Math.min(1, (c.end - now) / 1000 / c.secs) * 360)));
    });
    [].forEach.call(doc.querySelectorAll("[data-count]"), function (el) {
      var k = el.getAttribute("data-count"), c = l.filter(function (x) { return x.page + "|" + x.step + "|" + x.secs === k; })[0], on = !!c && !c.done, t = on ? left(c) : C.clock(+k.split("|")[2]);
      if (el.lastChild.textContent !== t) el.lastChild.textContent = t;
      el.classList.toggle("on", on);
    });
    var big = $layer.querySelector(".timer-big");
    if (big) { var c0 = l[+big.getAttribute("data-i")]; big.textContent = !c0 || c0.done ? "時間到" : left(c0); }
  }
  function openCount(c) {
    var bell = S.mode !== "pc" && onApple();
    openDialog("倒數", function (dlg) {
      add(dlg, [h("p", { class: "timer-big", role: "timer", "data-i": String(countsOf().indexOf(c)) }), h("p", { class: "say", text: c.name }),
        h("p", { class: "say small", text: bell && c.sys ? "已經交給 iPhone 的計時器，鎖住也會響。這裡停掉、加時間，那邊不會跟著變，要到「時鐘」改。" : S.mode === "pc" ? (S.info.stay ? "視窗縮小或關掉，時間到了也會從右下角跳通知。" : "視窗要開著才會響。設定裡選「留在右下角」，關掉視窗也會跳通知。") : (awake ? "數的時候螢幕會一直亮著。" : "這支手機不讓網頁控制螢幕，會自己暗掉的話先點一下。") + "手機鎖住、切到別的 App，或調成靜音時不會響，回來會馬上說。" }),
        bell && !c.done ? h("div", { class: "row-line bell-line" }, bellOf(c, true), S.getPref("bell", "") === "1" ? h("button", { class: "btn small", type: "button", text: "設定步驟", onclick: openBell }) : null) : null,
        h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "加 1 分鐘", onclick: function () { var was = c.sys; moreCount(c); if (was) openCount(c); } }), h("button", { class: "btn", type: "button", text: "關起來", onclick: closeDialog }),
          state.pageId === c.page ? null : h("button", { class: "btn", type: "button", text: "到那一頁", onclick: function () { go("#/book/" + c.page); } }), h("span", { class: "grow" }),
          h("button", { class: "btn danger", type: "button", text: "停掉", onclick: function () { closeDialog(); stopCount(c); if (c.sys && !c.done) toast("iPhone 的計時器還在數，到「時鐘」停掉", "", null, 6000); } }))]);
    });
    paintCounts(Date.now());
  }

  /** 一張表格：點欄位名字排序（再點一次反過來、第三次照原本的）；五列以上可以打字找。只改看到的順序，寫的內容不動。 */
  function sortable(body, id, which, b) {
    var key = id + ":" + which, o = state.tables[key] || (state.tables[key] = { by: -1, down: false, q: "" }), many = b.rows.length >= 5;
    if (o.by >= b.head.length) o.by = -1;
    if (!many) o.q = "";
    var rows = h("tbody"), say = h("p", { class: "say small", role: "status" }), heads = b.head.map(function (c, k) {
      var btn = h("button", { type: "button", onclick: function () { if (o.by !== k) { o.by = k; o.down = false; } else if (!o.down) o.down = true; else o.by = -1; paint(); } }, h("span", { text: c || "第 " + (k + 1) + " 欄" }), icon("up"));
      return h("th", { scope: "col" }, b.rows.length > 1 ? btn : c);
    });
    function paint() {
      var l = C.orderRows(b.rows, o);
      rows.textContent = "";
      add(rows, l.map(function (i) {
        var r = b.rows[i];
        function edit() { openRow(id, which, i); }
        return h("tr", { onclick: edit }, r.map(function (c, k) { return h("td", k ? null : { class: "with-open" }, k ? null : openBtn("改這一列", edit), rich(c)); }));      // 整列都能點；不把 tr 變成按鈕，朗讀才知道這是表格
      }));
      heads.forEach(function (th, k) { th.className = o.by === k ? "by" + (o.down ? " down" : "") : ""; th.setAttribute("aria-sort", o.by === k ? (o.down ? "descending" : "ascending") : "none"); });
      say.textContent = !o.q.trim() ? "" : l.length ? "找到 " + l.length + " 列，一共 " + b.rows.length + " 列" : "沒有符合的，一共 " + b.rows.length + " 列";
      say.hidden = !say.textContent;
    }
    if (many) {
      var q = h("input", { class: "box-input table-find", type: "search", "data-keep": "tq-" + which, autocomplete: "off", placeholder: "找這張表", "aria-label": "找這張表", value: o.q });
      q.addEventListener("input", function () { o.q = q.value; paint(); });
      add(body, q);
    }
    add(body, [h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, heads)), rows)), say]);
    paint();
  }

  function tableOf(id, which) {
    var p = S.map[id], l = p && !p.x ? C.blocks(p.text).filter(function (b) { return b.k === "table"; }) : [];
    return l[which] || null;
  }
  function saveTable(id, which, head, rows) {
    var p = S.map[id], b = tableOf(id, which), next;
    if (!b) return;
    next = C.edit(p, { text: C.putLines(p.text, b.from, b.to, C.tableText(head, rows)) }, S.ctx());
    if (next) save([next]);
  }

  /** 表格的一列：一欄一格，手機上也好填。i = -1 是新的一列。 */
  function openRow(id, which, i, from) {
    var b = tableOf(id, which);
    if (!b) return;
    var r = (from || b.rows[i] || b.head.map(function () { return ""; })).slice(), title = S.map[id].title;
    openDialog(i < 0 ? "加一列" : r[0] || "這一列", function (dlg, api) {
      b.head.forEach(function (c, k) {
        var el = h("input", { class: "box-input", type: "text", "data-first": k === 0 && i < 0 ? true : null, "aria-label": c || "第 " + (k + 1) + " 欄", value: r[k] });
        el.addEventListener("input", function () { r[k] = el.value; api.dirty(); });
        el.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); done(); } });
        add(dlg, [h("label", { class: "lab", text: c || "第 " + (k + 1) + " 欄" }), el]);
      });
      function rowsNow() { return tableOf(id, which).rows.slice(); }
      function done() {
        if (!r.some(function (c) { return c.trim(); })) { closeDialog(); return; }
        var l = rowsNow();
        if (i < 0) l.push(r); else l[i] = r;
        closeDialog();
        saveTable(id, which, b.head, l);
      }
      add(dlg, h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: i < 0 ? "加進去" : "儲存", onclick: done }),
        i < 0 ? h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }) : h("button", { class: "btn", type: "button", text: "記進日誌", onclick: function () { closeDialog(); toJournal((title ? title + "　" : "") + C.rowText(b.head, r) + "\n"); } }),
        i < 0 ? null : h("button", { class: "btn", type: "button", text: "照這列再加一列", onclick: function () { openRow(id, which, -1, r); } }),
        h("span", { class: "grow" }),
        i < 0 ? null : h("button", { class: "btn danger", type: "button", text: "刪除", onclick: function () {
          var was = S.map[id], l = rowsNow();
          l.splice(i, 1);
          closeDialog();
          saveTable(id, which, b.head, l);
          toast("已刪除這一列", "復原", function () { putBack(was); });
        } })));
    });
  }

  function openCols(id, which) {
    var b = tableOf(id, which);
    if (!b) return;
    var cols = b.head.map(function (c, i) { return { name: c, from: i }; });
    openDialog("改欄位", function (dlg, api) {
      var list = h("div", { class: "cols" });
      function paint(focus) {
        list.textContent = "";
        cols.forEach(function (c, k) {
          var el = h("input", { class: "box-input", type: "text", "aria-label": "第 " + (k + 1) + " 欄的名字", value: c.name });
          el.addEventListener("input", function () { c.name = el.value; api.dirty(); });
          add(list, h("div", { class: "start-line" }, el, cols.length > 1 ? iconBtn("close", "拿掉這一欄", function () { cols.splice(k, 1); api.dirty(); paint(); }) : null));
          if (focus && k === cols.length - 1) el.focus();
        });
      }
      add(dlg, [list, h("div", { class: "row-line" }, h("button", { class: "btn small", type: "button", text: "加一欄", onclick: function () { if (cols.length < 12) cols.push({ name: "", from: -1 }); api.dirty(); paint(true); } })),
        h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "儲存", onclick: function () {
          var was = S.map[id], cur = tableOf(id, which), lost = cur.head.length > cols.filter(function (c) { return c.from >= 0; }).length;
          closeDialog();
          saveTable(id, which, cols.map(function (c) { return c.name; }), cur.rows.map(function (r) { return cols.map(function (c) { return c.from < 0 ? "" : r[c.from]; }); }));
          if (lost) toast("欄位改好了", "復原", function () { putBack(was); });
        } }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
      paint();
    });
  }

  function flushEditor() {
    if (!editor) return;
    root.clearTimeout(editor.timer);
    editor.timer = 0;
    if (!editor.dirty) return;                                 // 沒有打字就不存：不然會用舊的字蓋掉別台剛改的
    editor.dirty = false;
    var cur = editor.id ? S.map[editor.id] : null;
    if (cur && cur.x) return;
    if (cur) {
      if (cur.title === editor.title.trim() && cur.text === editor.text) return;
      var next = C.edit(cur, { title: editor.title, text: editor.text }, S.ctx());
      if (!next) { editor.say("空白的頁面不會存。要拿掉這一頁請按垃圾桶。"); return; }
      save([next]);
    } else {
      var made = C.makePage({ title: editor.title, text: editor.text, tpl: editor.tpl }, S.ctx());
      if (!made) return;
      editor.id = made.id;
      save([made]);
      if (/^#\/book\/new/.test(root.location.hash)) state.pageId = state.pageEdit = made.id;                 // 已經按去別頁了：只存，不把網址拉回來
      if (state.pageId === made.id) rename("#/book/" + made.id);
      editor.onCreated();
    }
    editor.say("已儲存");
  }

  function viewPage() {
    var asTpl = state.pageId === "newtpl", isNew = asTpl || state.pageId === "new";
    var p = isNew ? null : S.map[state.pageId];
    if (!isNew && (!p || p.x || p.t !== "page")) { state.pageId = ""; return viewBook(); }
    if (p && state.pageEdit !== p.id && structured(p)) { editor = null; return viewRead(p); }
    if (p) state.pageEdit = p.id;
    var saved = h("span", { class: "saved", "aria-live": "polite", text: isNew ? "" : "已儲存" });
    var pinBtn = iconBtn("pin", "釘選在最上面", function () {
      var cur = editor.id ? S.map[editor.id] : null;
      if (!cur) return;
      var next = C.edit(cur, { pin: !cur.pin }, S.ctx());
      pinBtn.setAttribute("aria-pressed", next.pin ? "true" : "false");
      save([next]);
      toast(next.pin ? "已釘選在最上面" : "已取消釘選");
    });
    pinBtn.setAttribute("aria-pressed", p && p.pin ? "true" : "false");
    var delBtn = iconBtn("trash", "刪除這一頁", function () {
      var cur = editor.id ? S.map[editor.id] : null;
      if (!cur) { editor = null; go("#/book"); return; }
      confirmBox("刪除這一頁？", "「" + (cur.title || "沒有標題") + "」會被刪掉。刪掉後畫面下方可以按「復原」。", "刪除", function () {
        editor = null;
        go("#/book");
        removeWithUndo(cur, "這一頁");
      });
    });
    pinBtn.hidden = delBtn.hidden = isNew;
    var tplBtn = iconBtn("form", "當作日誌範本", function () {
      editor.tpl = !editor.tpl;
      tplBtn.setAttribute("aria-pressed", editor.tpl ? "true" : "false");
      var cur = editor.id ? S.map[editor.id] : null;
      if (cur) save([C.edit(cur, { tpl: editor.tpl }, S.ctx())]);
      toast(editor.tpl ? "寫日誌時按「日誌範本」就找得到這一頁" : "不再是日誌範本");
    });
    tplBtn.setAttribute("aria-pressed", asTpl || (p && p.tpl) ? "true" : "false");
    var title = h("input", { class: "page-title", type: "text", maxlength: String(C.MAX.title), placeholder: "標題", "aria-label": "標題", value: p ? p.title : "" });
    var text = h("textarea", { class: "page-text", maxlength: String(C.MAX.text), placeholder: asTpl ? "一行一個欄位，例如：\n材料：\n厚度：" : "寫在這裡，會自動儲存", "aria-label": "內容", value: p ? p.text : "" });
    editor = { id: p ? p.id : "", pics: (p && p.pics) || [], files: (p && p.files) || [], picBusy: 0, tpl: asTpl || !!(p && p.tpl), title: title.value, text: text.value, timer: 0,
               say: function (m) { saved.textContent = m; },
               paintPics: function () {                          // 標註、別台改了照片：換成新的（自己正在存的時候不換）
                 var cur = editor.id ? S.map[editor.id] : null;
                 if (cur && !editor.picBusy) { editor.pics = cur.pics || []; editor.files = cur.files || []; }
                 pics.paint(); files.paint();
               }, onCreated: function () { pinBtn.hidden = delBtn.hidden = false; } };
    var here = editor, work = Promise.resolve();
    function savePics() {                                      // 一次選好幾張：照順序一張一張存，不會互相蓋掉
      here.picBusy++;
      var f0, v, w;
      work = work.then(function () { f0 = here.files; return F.keep(f0); }).then(function () {
        w = F.real(f0); here.files = F.real(here.files); v = here.pics;
        return S.keepPics(v);
      }).then(function () {
        // 等檔案、照片都存好了才看「現在是哪一版」（v0.40.0）：以前先組好再等，中間標題的自動儲存（flushEditor）會先存進去，
        // 新的一頁就變成兩頁、舊的一頁會因為比較舊而沒存到這張照片。從這裡到 save 之間不能再等任何東西。
        var cur = here.id ? S.map[here.id] : null;
        if (cur ? cur.x : !v.length && !w.length) return null;
        var next = cur ? C.edit(cur, { title: here.title, text: here.text, pics: v, files: w }, S.ctx()) : C.makePage({ title: here.title, text: here.text, tpl: here.tpl, pics: v, files: w }, S.ctx());
        if (!next) { toast("這一頁只有照片和檔案，不能全部拿掉。要拿掉整頁請按垃圾桶"); here.pics = cur ? cur.pics || [] : []; here.files = cur ? cur.files || [] : []; return null; }
        if (!cur) {
          here.id = next.id;
          if (editor === here) {
            state.pageId = state.pageEdit = next.id;
            rename("#/book/" + next.id);
            here.onCreated();
          }
        }
        here.dirty = false;
        return save([next]).then(function () { saved.textContent = "已儲存"; });
      }).catch(function (e) { toast("照片或檔案存不進去" + (e && e.message ? "：" + e.message : "，空間可能不夠")); here.files = here.files.filter(function (f) { return !F.held_(f.id); }); }).then(function () { here.picBusy--; if (editor === here) { pics.paint(); files.paint(); } });
    }
    var pics = picBox(function () { return here.pics; }, function (v) { here.pics = v; savePics(); }, text, function () { return here.id; });
    var files = fileBox(function () { return here.files; }, function (v) { here.files = v; savePics(); }, text, pics);
    function changed() {
      editor.title = title.value; editor.text = text.value; editor.dirty = true;
      saved.textContent = "還沒儲存…";
      root.clearTimeout(editor.timer);
      editor.timer = root.setTimeout(flushEditor, 600);
    }
    title.addEventListener("input", changed);
    text.addEventListener("input", function () { changed(); grow(text); paintStart(); });
    text.addEventListener("pointerdown", function () {         // 好幾段的一頁：點哪一段就留在哪一段（其他輸入框照舊放到最後）
      if (/\n\s*\n/.test(text.value.trim())) text.setAttribute("data-moved", "1");
    });
    function put(got) {                                        // 換掉整段字，游標留在剛改的地方
      text.value = got.text; grow(text); text.focus();
      try { text.setSelectionRange(got.from, got.to); } catch (e) { /* 沒有游標 */ }
      changed(); paintStart();
    }
    text.addEventListener("keydown", function (e) {            // 步驟按 Enter：自動接下一號；空的那一號再按一次就結束
      if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.metaKey || composing(e) || text.selectionStart !== text.selectionEnd) return;
      var at = text.selectionStart, s = text.value, a = s.lastIndexOf("\n", at - 1) + 1, m = /^(\s*)(\d{1,3})\.\s(.*)$/.exec(s.slice(a, at)), c = m ? null : /^(\s*(?:[-*•]\s+)?)\[[ xX✓]?\](\s)(.*)$/.exec(s.slice(a, at));
      m = m || c;
      if (!m) return;
      e.preventDefault();
      if (!m[3].trim()) { put({ text: s.slice(0, a) + "\n" + s.slice(at), from: a + 1, to: a + 1 }); return; }
      var ins = "\n" + m[1] + (c ? "[ ] " : (+m[2] + 1) + ". ");
      put({ text: s.slice(0, at) + ins + s.slice(at), from: at + ins.length, to: at + ins.length });
    });
    text.addEventListener("paste", function (e) {              // Excel、網頁的表格貼進來就是表格；好幾行的先自動認步驟、表格、小標
      var t = C.fromTabs(e.clipboardData && e.clipboardData.getData("text/plain"));
      if (!t) {
        var clip = pasted(e), got, tidy, a0 = text.selectionStart, s0 = text.value, whole = !s0.trim(), ttl = title.value;
        if (clip.text.trim().split("\n").length < 3) return;
        if (s0.slice(s0.lastIndexOf("\n", a0 - 1) + 1, a0).trim() && s0.slice(text.selectionEnd).split("\n")[0].trim()) return;      // 貼在一行字的中間：照平常的貼
        got = R.read(clip.text, { keepTitle: !whole || !!ttl.trim() });
        tidy = R.write(got.lines);
        if (!said(got.lines) || (tidy === clip.plain.trim() && !got.title)) return;
        e.preventDefault();
        if (s0.length + tidy.length > C.MAX.text) { openTidy([{ title: "", text: clip.text }], savePages); return; }       // 一頁放不下：分成幾頁，不能少字
        var before = s0.slice(0, a0).replace(/\n*$/, ""), after = s0.slice(text.selectionEnd).replace(/^\n+/, "");
        var place = function (body) { var p2 = (before ? before + "\n\n" : "") + body; return { text: p2 + (after ? "\n\n" + after : ""), from: p2.length, to: p2.length }; };
        if (got.title) title.value = got.title;
        put(place(tidy));
        toast(said(got.lines), "調整", function () {
          if (editor !== here) return;
          openTidy([{ title: "", text: clip.text }], function (l) { if (editor !== here) return; if (whole && !ttl.trim() && l[0].title) title.value = l[0].title; put(place(l[0].text)); }, { yes: "套用" });
        });
        return;
      }
      e.preventDefault();
      var a = text.selectionStart, s = text.value, pre = s.slice(0, a).replace(/\n*$/, ""), piece = (pre ? pre + "\n\n" : "") + t + "\n";
      put({ text: piece + "\n" + s.slice(text.selectionEnd).replace(/^\n+/, ""), from: piece.length, to: piece.length });
    });
    function toolBtn(ico, name, fn) {
      var b = h("button", { class: "btn small", type: "button", onclick: fn }, icon(ico), name);
      b.addEventListener("mousedown", function (e) { e.preventDefault(); });       // 游標留在字裡，才知道要改哪一段
      return b;
    }
    function look() { flushEditor(); state.pageEdit = ""; render(false); }
    var tools = h("div", { class: "page-tools" }, h("div", { class: "strip" },
      toolBtn("todos", "步驟", function () { put(C.toSteps(text.value, text.selectionStart, text.selectionEnd)); }),
      toolBtn("check", "清單", function () { put(C.toSteps(text.value, text.selectionStart, text.selectionEnd, "check")); }),
      toolBtn("form", W.par.name, function () {
        var s = text.value, line = s.slice(0, text.selectionEnd).split("\n").length - 1, L = s.split("\n");
        while (line < L.length && L[line].trim()) line++;                                    // 放在游標那一段的後面
        var t = L.slice(0, line).join("\n").replace(/\s+$/, ""), rest = L.slice(line).join("\n").replace(/^\s+/, ""), which = C.blocks(t).filter(function (b) { return b.k === "table"; }).length;
        if (!title.value.trim() && !s.trim()) title.value = W.par.name;
        put({ text: (t ? t + "\n\n" : "") + C.tableText(W.par.cols, []) + "\n" + (rest ? "\n" + rest : ""), from: 0, to: 0 });
        look();
        if (state.pageId) openRow(state.pageId, which, -1);
      }),
      toolBtn("book", "小標", function () {
        var s = text.value, a = s.lastIndexOf("\n", text.selectionStart - 1) + 1, on = /^#{1,3}\s/.test(s.slice(a)), at = text.selectionStart;
        put({ text: s.slice(0, a) + (on ? s.slice(a).replace(/^#{1,3}\s+/, "") : "# " + s.slice(a)), from: on ? Math.max(a, at - 2) : at + 2, to: on ? Math.max(a, at - 2) : at + 2 });
      }), toolBtn("todos", "自動整理", function () {                                                   // 已經寫好的一頁：認一次，看過再套用
        if (!text.value.trim()) { toast("先寫幾行，或把別的地方的內容貼進來"); return; }
        openTidy([{ title: title.value, text: text.value }], function (l) { if (editor !== here) return; if (!title.value.trim() && l[0].title) title.value = l[0].title; put({ text: l[0].text, from: l[0].text.length, to: l[0].text.length }); }, { yes: "套用", noTitle: true });
      })), h("button", { class: "btn small primary", type: "button", text: "寫好了", onclick: function () {
        flushEditor();
        var cur = editor && editor.id ? S.map[editor.id] : null;
        if (cur && structured(cur)) look(); else go("#/book");
      } }));
    var starts = h("div", { class: "chips starts" });
    function paintStart() {
      var empty = isNew && !asTpl && !text.value.trim();
      starts.hidden = !empty;
      if (!empty || starts.firstChild) return;
      add(starts, [h("span", { class: "say small", text: "從這裡開始：" }), h("button", { class: "chip", type: "button", text: W.sop.name, onclick: function () { put({ text: W.sop.text, from: W.sop.text.indexOf("1. ") + 3, to: W.sop.text.indexOf("1. ") + 3 }); } }),
        h("button", { class: "chip", type: "button", text: "清單", onclick: function () { put({ text: "[ ] ", from: 4, to: 4 }); } }),
        h("button", { class: "chip", type: "button", text: W.par.name, onclick: function () { tools.firstChild.children[2].click(); } }),
        h("button", { class: "chip", type: "button", text: "貼上別的記事本", onclick: function () { flushEditor(); openImport(); } })]);
    }
    paintStart();
    title.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); text.focus(); } });
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, backBtn("記事本", function () { go("#/book"); })),
      h("div", { class: "head-tools" }, saved, pics.button, files.button, tplBtn, pinBtn, delBtn));
    root.setTimeout(function () { if (doc.contains(text)) { grow(text); if (isNew) title.focus(); } }, 0);
    return h("section", { class: "sheet" }, h("h1", { class: "sr", text: asTpl || (p && p.tpl) ? "日誌範本" : "記事" }), head, h("div", { class: "editor" }, title, pics.strip, files.list, asTpl || (p && p.tpl) ? null : tools, starts, text));
  }

  // ------------------------------------------------------------ 月曆
  function calendar(selected, onPick) {
    var today = S.today();
    var wrap = h("div", { class: "cal" });
    function paint() {
      var ym = state.calMonth || (selected || today).slice(0, 7);
      var y = +ym.slice(0, 4), m = +ym.slice(5, 7);
      var marks = C.monthMarks(S.items(), y, m, S.tal.items);
      wrap.textContent = "";
      function shift(n) {
        var d = new Date(y, m - 1 + n, 1, 12);
        state.calMonth = d.getFullYear() + "-" + (d.getMonth() < 9 ? "0" : "") + (d.getMonth() + 1);
        paint();
      }
      add(wrap, h("div", { class: "cal-head" }, h("div", { class: "cal-title", text: y + " 年 " + m + " 月" }),
        iconBtn("left", "上個月", function () { shift(-1); }), iconBtn("right", "下個月", function () { shift(1); })));
      var grid = h("div", { class: "cal-grid" });
      C.WEEKDAYS.forEach(function (w) { add(grid, h("div", { class: "cal-wd", text: w })); });
      C.monthGrid(y, m).forEach(function (d) {
        if (!d) { add(grid, h("div")); return; }
        var mk = marks[d], dots = null;
        if (mk) {
          dots = h("span", { class: "dots" }, mk.events ? h("span", { class: "dot event" }) : null, mk.open ? h("span", { class: "dot open" }) : null, mk.done ? h("span", { class: "dot done" }) : null,
                   mk.notes ? h("span", { class: "dot" }) : null);
        }
        var said = C.fmtLong(d) + (mk ? "：" + [mk.events ? mk.events + " 個行程" : "", mk.open ? mk.open + " 項待辦" : "", mk.done ? "做完 " + mk.done + " 項" : "", mk.notes ? mk.notes + " 筆日誌" : ""].filter(Boolean).join("、") : "");
        add(grid, h("button", { class: "cal-day" + (d === today ? " today" : ""), type: "button", "aria-pressed": d === selected ? "true" : "false",
                                "aria-label": said, onclick: function () { onPick(d); } }, String(+d.slice(8)), dots));
      });
      add(wrap, grid);
    }
    paint();
    return wrap;
  }

  function openCalendar() {
    state.calMonth = state.day.slice(0, 7);
    openDialog("選一天", function (dlg) {
      add(dlg, calendar(state.day, function (d) { closeDialog(); go("#/day/" + d); }));
      add(dlg, h("div", { class: "acts" }, h("button", { class: "btn", type: "button", text: "今天", onclick: function () { closeDialog(); go("#/day"); } }),
        h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "關閉", onclick: closeDialog })));
    });
  }

  function renderSide() {
    $side.textContent = "";
    if (root.getComputedStyle($side).display === "none") return;
    var today = S.today(), s = C.stats(S.items(), today);
    var sel = state.view === "day" ? state.day : "";
    add($side, h("div", { class: "panel" }, calendar(sel, function (d) { go("#/day/" + d); })));
    if (!$main.querySelector(".prog")) add($side, h("div", { class: "panel" }, h("h2", { text: "今天" }),
      h("div", { class: "nums" },
        h("div", null, h("b", { text: String(s.today) }), "還沒做"),
        h("div", { class: s.late ? "warn" : "" }, h("b", { text: String(s.late) }), "逾期"),
        h("div", null, h("b", { text: String(s.done) }), "做完"))));
    // 只在「今天」「待辦」：拿文獻、日誌給別人看的時候，旁邊不要露出行程的名稱
    var next = (state.view === "day" || state.view === "todos") && hasEvents() ? C.upcoming(S.items(), S.tal.items, today, C.hm(new Date()), 7, 6) : [], was = "";
    if (next.length) add($side, h("div", { class: "panel soon" }, h("h2", { text: "接下來的行程" }), next.map(function (e) {
      var same = e.day === was;
      was = e.day;
      return h("button", { type: "button", onclick: function () { if (e.it) goItem(e.it, e.day); else go(e.day === today ? "#/day" : "#/day/" + e.day); } },
        h("span", { class: "d", text: same ? "" : C.diffDays(today, e.day) > 2 ? "週" + C.weekday(e.day) : C.fmtRel(e.day, today) }), h("span", { class: "at", text: e.at || "整天" }), h("span", { class: "t", text: e.text }));
    })));
    var tags = C.allTags(S.items()).slice(0, 16);
    if (tags.length) {
      var chips = h("div", { class: "chips" });
      tags.forEach(function (t) {
        add(chips, h("button", { class: "chip", type: "button", text: "#" + t.tag,
                                 onclick: function () { goTag(t.tag); } }));
      });
      add($side, h("div", { class: "panel" }, h("h2", { text: "標籤" }), chips));
    }
  }

  // ------------------------------------------------------------ 設定
  function applyTheme() {
    var el = doc.documentElement, t = S.getPref("theme", "auto");
    var hub = S.info && S.info.hubTheme;                       // 電腦版：Yeep Hub 開了「其他軟體跟著 Yeep Hub 的深淺色」
    if (t === "auto" && (hub === "light" || hub === "dark")) t = hub;
    if (t !== "light" && t !== "dark") t = root.matchMedia && root.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    el.setAttribute("data-theme", t);
    el.setAttribute("data-look", pick(LOOKS, S.getPref("look", "")));
    el.setAttribute("data-gloss", pick(GLOSS, S.getPref("gloss", "")));
    el.setAttribute("data-bar", pick(BARS, S.getPref("bar", "")));
    var tone = S.getPref("tone", ""), mine = null;
    if (tone === "pic") {                                      // 照片還沒讀到以前先用上次的，不會先閃一下別的顏色
      mine = album.hue();
      if (mine && S.getPref("pic-hue", "") !== JSON.stringify(mine)) S.setPref("pic-hue", JSON.stringify(mine));
      if (!mine && !album.ready()) try { mine = JSON.parse(S.getPref("pic-hue", "")); } catch (e) { /* 還沒算過 */ }
    }
    el.setAttribute("data-tone", mine ? "pic" : pick(TONES, tone));
    var set = mine && isFinite(mine.h) && isFinite(mine.s) ? Z.colors(+mine.h, +mine.s, t === "dark") : {};      // 跟著圖片：整套顏色從圖裡來
    Object.keys(Z.colors(0, 0, false)).forEach(function (k) {                    // 有變才動：動 <html> 的變數，整頁都要重算
      if ((set[k] || "") === el.style.getPropertyValue(k)) return;
      if (set[k]) el.style.setProperty(k, set[k]); else el.style.removeProperty(k);
    });
    album.tint();
    barColour();
  }

  // 整套外觀存成幾組（v0.52.0）：只記這台裝置的偏好，照片本身不在裡面。字級不算（那是看不看得清楚，不是樣子）。
  var LOOK_KEYS = ["theme", "look", "tone", "art", "gloss", "bar", "bg", "pic-place", "pic-fit", "pic-see", "pic-av"], LOOK_MAX = 8;
  var PLAIN = { n: "素的（給別人看）", p: { art: "0", bg: "0", "pic-av": "0" } };      // 內建：把照片、頭像、晶體收起來，其他照舊
  function lookNow() { var o = {}; LOOK_KEYS.forEach(function (x) { o[x] = S.getPref(x, ""); }); return o; }
  function lookSets() {
    var l = [];
    try { l = JSON.parse(S.getPref("looks", "[]")); } catch (e) { /* 壞掉就當沒有 */ }
    return (Array.isArray(l) ? l : []).filter(function (x) { return x && typeof x.n === "string" && x.n && x.p && typeof x.p === "object"; }).slice(0, LOOK_MAX);
  }
  function lookKeep(l) { S.setPref("looks", JSON.stringify(l)); }
  function lookSame(p) { return Object.keys(p).every(function (x) { return S.getPref(x, "") === String(p[x]); }); }
  function lookUse(p, said) {
    var was = lookNow();
    Object.keys(p).forEach(function (x) { if (LOOK_KEYS.indexOf(x) >= 0 && S.getPref(x, "") !== String(p[x])) S.setPref(x, String(p[x]).slice(0, 40)); });
    if (S.getPref("bg", "") === "0" && S.getPref("pic-av", "") === "0" && S.getPref("tone", "") === "pic") S.setPref("tone", "");      // 照片都收起來了：顏色也不跟著它
    S.setPref("look-was", JSON.stringify(was));
    applyTheme(); render(true);
    toast(said, "換回來", function () { lookUse(was, "換回來了"); });
  }
  function setsRow() {
    var l = lookSets(), was = null, chips = h("div", { class: "chips" });
    try { was = JSON.parse(S.getPref("look-was", "")); } catch (e) { /* 還沒換過 */ }
    l.concat([PLAIN]).forEach(function (x) {
      add(chips, h("button", { class: "chip", type: "button", "data-set": x.n, "aria-pressed": lookSame(x.p) ? "true" : "false", text: x.n, onclick: function () { if (!lookSame(x.p)) lookUse(x.p, "換成「" + x.n + "」"); } }));
    });
    if (was && typeof was === "object" && !lookSame(was) && !l.some(function (x) { return JSON.stringify(x.p) === JSON.stringify(was); })) add(chips, h("button", { class: "chip", type: "button", "data-set": "was", text: "剛才的樣子", onclick: function () { lookUse(was, "換回剛才的樣子"); } }));
    return h("div", { class: "pick-row", id: "look-sets" }, h("span", { class: "lab", text: "整套換（點一下全部換過去）" }), chips,
      h("div", { class: "row-line" }, h("button", { class: "btn small", type: "button", text: "把現在的樣子存成一組", onclick: function () { openLookSave(); } }), l.length ? h("button", { class: "btn small", type: "button", text: "改名、刪除", onclick: openLookSets }) : null));
  }
  function openLookSave() {
    openDialog("存成一組", function (dlg, api) {
      var l = lookSets(), inp = h("input", { class: "box-input", type: "text", maxlength: "12", placeholder: "例如：在家、實驗室", "aria-label": "這一組的名稱", "data-first": true }), say = h("p", { class: "say", role: "status" });
      inp.addEventListener("input", function () { api.dirty(); var t = inp.value.trim(); say.textContent = l.some(function (x) { return x.n === t; }) ? "已經有「" + t + "」，存了會換成現在的樣子。" : ""; });
      function ok() {
        var t = inp.value.replace(/\s+/g, " ").trim(), at = -1;
        if (!t) { inp.focus(); return; }
        if (t === PLAIN.n) t = "素的";
        l.forEach(function (x, i) { if (x.n === t) at = i; });
        if (at < 0 && l.length >= LOOK_MAX) { say.textContent = "最多 " + LOOK_MAX + " 組，先刪掉一組。"; return; }
        if (at < 0) l.push({ n: t, p: lookNow() }); else l[at].p = lookNow();
        lookKeep(l);
        closeDialog(); render(true); toast("存好了。之後點「" + t + "」就整套換過來");
      }
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); ok(); } });
      add(dlg, [h("p", { class: "say", text: "記的是風格、顏色、深淺、背景和頭像放不放這些設定，照片本身不在裡面。只存在這台裝置。" }), inp, say,
        h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "儲存", onclick: ok }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
    });
  }
  function openLookSets() {
    openDialog("改名、刪除", function (dlg, api) {
      var l = lookSets(), gone = {}, rows = l.map(function (x, i) {
        var inp = h("input", { class: "box-input", type: "text", maxlength: "12", value: x.n, "aria-label": "第 " + (i + 1) + " 組的名稱" }), row = h("div", { class: "row-line set-row" }, inp, iconBtn("trash", "刪掉「" + x.n + "」", function () { gone[i] = 1; row.remove(); api.dirty(); }));
        inp.addEventListener("input", api.dirty);
        return { el: row, inp: inp };
      });
      add(dlg, [rows.map(function (r) { return r.el; }), h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "儲存", onclick: function () {
        var used = {};
        lookKeep(l.filter(function (x, i) {
          var t = rows[i].inp.value.replace(/\s+/g, " ").trim() || x.n;
          if (gone[i]) return false;
          while (used[t]) t = t.slice(0, 10) + " 2";
          used[t] = 1; x.n = t;
          return true;
        }));
        closeDialog(); render(true);
      } }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
    });
  }

  // 名字給人看、代號寫在 style.css（data-look、data-tone）；第一個是預設
  var LOOKS = [["gem", "水晶"], ["book", "筆記本"], ["cute", "可愛風"]];
  var BARS = [["drop", "水滴"], ["spot", "聚光"], ["wave", "波浪"], ["float", "浮起"]];                         // 手機下面選單的樣子（v0.49.0）：手感一樣，只換樣子
  var GLOSS = [["jelly", "果凍"], ["bubble", "玻璃泡泡"], ["frost", "霧面玻璃"], ["flat", "平的"]];      // 按鈕質感：只換光影，字和底色不變
  var TONES = [["red", "胭脂"], ["sakura", "櫻花"], ["mint", "薄荷"], ["sky", "天空"], ["lavender", "薰衣草"], ["honey", "蜂蜜"]];
  var SIZES = [["s", "小", .9], ["m", "標準", 1], ["l", "大", 1.12], ["xl", "特大", 1.25]];
  function isGem() { return pick(LOOKS, S.getPref("look", "")) === "gem"; }
  function pick(list, v) { return list.some(function (x) { return x[0] === v; }) ? v : list[0][0]; }

  /** 手機的字級：整個畫面一起放大縮小（電腦用 Ctrl ＋／－）。再大也留 300 的寬度，不會有東西被擠出去。 */
  function applySize() {
    var meta = doc.querySelector('meta[name="viewport"]'), z = 1, w = 0;
    if (!meta || !T.coarse()) return;
    SIZES.forEach(function (x) { if (x[0] === S.getPref("text", "m")) z = x[2]; });
    var a = root.screen.width, b = root.screen.height, wide = root.matchMedia("(orientation: landscape)").matches;
    w = wide ? Math.max(a, b) : Math.min(a, b);
    z = Math.max(.5, Math.min(z, w / 300));
    T.scale = z;
    meta.setAttribute("content", (z === 1 ? "width=device-width, initial-scale=1" : "width=" + Math.round(w / z) + ", initial-scale=" + z.toFixed(4)) + ", viewport-fit=cover");
  }

  function pickRow(title, list, cur, set, extra) {
    var chips = h("div", { class: "chips" });
    list.forEach(function (p) {
      add(chips, h("button", { class: "chip" + (extra ? " " + extra : ""), "data-v": p[0], type: "button", "aria-pressed": cur === p[0] ? "true" : "false", text: p[1],
                               onclick: function () { set(p[0]); render(true); } }));
    });
    return h("div", { class: "pick-row" }, title ? h("span", { class: "lab", text: title }) : null, chips);
  }

  /** 三種風格各一張小小的樣子（用 CSS 畫的），點了整個畫面馬上換。設定和第一次用都用它。 */
  function looksRow() {
    var cur = pick(LOOKS, S.getPref("look", "")), box = h("div", { class: "looks" });
    LOOKS.forEach(function (p) {
      add(box, h("button", { class: "look-opt", type: "button", "data-v": p[0], "aria-pressed": cur === p[0] ? "true" : "false", onclick: function () { S.setPref("look", p[0]); applyTheme(); render(true); } },
        h("span", { class: "mini", "aria-hidden": "true" }, h("i", { class: "a" }), h("i", { class: "b" }), h("i", { class: "c" }), h("i", { class: "d" })), h("span", { class: "nm", text: p[1] })));
    });
    return box;
  }

  function qr(text) {
    var m = Q.matrix(text);
    if (!m) return null;
    var p = Q.path(m), s = doc.createElementNS(SVG, "svg"), bg = doc.createElementNS(SVG, "rect"), d = doc.createElementNS(SVG, "path");
    s.setAttribute("viewBox", "0 0 " + p.size + " " + p.size);
    s.setAttribute("class", "qr");
    s.setAttribute("role", "img");
    s.setAttribute("aria-label", "手機版網址的 QR code");
    s.setAttribute("shape-rendering", "crispEdges");
    bg.setAttribute("width", p.size); bg.setAttribute("height", p.size); bg.setAttribute("fill", "#fff");
    d.setAttribute("d", p.d); d.setAttribute("fill", "#000");
    s.appendChild(bg); s.appendChild(d);
    return s;
  }

  function copy(text, said) {
    function old() {                                           // 舊的瀏覽器、沒有 https 的頁面
      var ta = h("textarea", { class: "off", readonly: true, value: text }), done = false;
      doc.body.appendChild(ta);
      ta.select();
      try { done = doc.execCommand("copy"); } catch (e) { /* 不給複製 */ }
      ta.remove();
      toast(done ? said : "複製不了，請自己選起來複製：" + text);
    }
    if (root.navigator.clipboard && root.navigator.clipboard.writeText) root.navigator.clipboard.writeText(text).then(function () { toast(said); }, old);
    else old();
  }

  // ------------------------------------------------------------ 這版有哪些新功能（version.js，由 release.json 產生）
  function openNews() {
    openDialog("這版有哪些新功能", function (dlg) {
      (root.DAYBOOK_NEWS || []).slice(0, 6).forEach(function (v, i) {
        var list = h("ul", { class: "news", hidden: i > 0 }, v.notes.map(function (n) { return h("li", { text: n }); }));
        if (!i) { add(dlg, [h("h3", { class: "news-v", text: "v" + v.version + "　" + v.date }), list]); return; }
        var first = v.notes[0].split(/[：。；（]/)[0], arrow = icon("down"), row = tap(h("div", { class: "news-old tap", "aria-expanded": "false" }, h("b", { text: "v" + v.version }), h("span", { text: first.length < 5 ? v.notes[0] : first }), arrow), function () {
          list.hidden = !list.hidden; row.setAttribute("aria-expanded", list.hidden ? "false" : "true");
        });
        add(dlg, [row, list]);
      });
      add(dlg, h("div", { class: "acts" }, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", "data-first": true, text: "關閉", onclick: closeDialog })));
    });
  }

  /** 打開時：多久沒來了；從舊版更新、還沒選過用途的，照寫過的東西猜一次，不再問。 */
  function greet() {
    var today = S.today(), last = S.getPref("last-day", ""), seen = S.getPref("seen", ""), items = S.items();
    state.gap = C.isYmd(last) ? C.diffDays(last, today) : 0;
    if (!S.demo && last !== today) S.setPref("last-day", today);
    settle();
    if (!S.getPref("use", "") && items.length) { S.setPref("use", seen ? "lab" : V.guess(items)); S.setPref("started", "1"); }      // seen：以前的版本用過，那時候的字就是實驗那一套
  }

  // ------------------------------------------------------------ 打到一半的字（v0.46.0）：App 被手機收掉、視窗不小心關掉、換成新版，再打開還在
  // 只留在這台裝置（和偏好放在一起）：不同步、不進備份檔。照片和檔案還沒存，留不住。上鎖的空間打的字不經過這裡。
  var TYPED = ["note", "todo", "listTodo", "quickText", "dump", "week"], half = "", halfTimer = 0;
  function keepHalf() {
    var o = { at: S.today(), quick: draft.quick, noteKind: draft.noteKind }, any = Object.keys(draft.edits).length > 0;
    root.clearTimeout(halfTimer); halfTimer = 0;
    if (S.demo) return;
    TYPED.forEach(function (k) { if (String(draft[k] || "").trim()) { o[k] = draft[k]; any = true; } });
    if (any) o.edits = draft.edits;
    o = any ? JSON.stringify(o) : "";
    if (o !== half) { half = o; S.setPref("draft", o); }
  }
  function halfSoon() { if (!halfTimer) halfTimer = root.setTimeout(keepHalf, 1500); }
  /** 打開時放回去 → [是什麼, 打開它的動作]；沒有、放太久（兩週）→ null。 */
  function takeHalf() {
    var o = null, e, last = "";
    if (S.demo) return null;
    half = S.getPref("draft", "");
    try { o = half ? JSON.parse(half) : null; } catch (x) { /* 沒寫完整的不要 */ }
    if (!o || !C.isYmd(o.at) || Math.abs(C.diffDays(o.at, S.today())) > 14) { if (half) { half = ""; S.setPref("draft", ""); } return null; }
    TYPED.forEach(function (k) { if (typeof o[k] === "string") draft[k] = o[k].slice(0, C.MAX.text); });
    if (/^(todo|note|event)$/.test(o.quick)) draft.quick = o.quick;
    if (C.KINDS.some(function (k) { return k.id === o.noteKind; })) draft.noteKind = o.noteKind;
    e = o.edits && typeof o.edits === "object" ? o.edits : {};
    Object.keys(e).forEach(function (id) {
      var n = S.map[id], x = e[id];
      if (n && !n.x && n.t === "note" && x && typeof x.text === "string" && x.v === C.verOf(n)) { draft.edits[id] = { v: x.v, text: x.text.slice(0, C.MAX.text) }; last = id; }
    });
    if (last) return ["改到一半的日誌", function () { openNote(last); }];
    if (draft.note.trim()) return ["寫到一半的日誌", function () { go("#/day"); root.setTimeout(function () { var el = $main.querySelector('[data-keep="day-note"]'); if (el) { el.focus(); el.scrollIntoView({ block: "center" }); } }, 80); }];
    if (draft.quickText.trim()) return ["打到一半的", function () { openQuick(); }];
    if (draft.dump.trim()) return ["一次記好幾件打到一半的", openDump];
    if (draft.week.trim()) return ["排一整週打到一半的", function () { openWeekLines(); }];
    return (draft.todo + draft.listTodo).trim() ? ["打到一半的待辦", function () { go(draft.todo.trim() ? "#/day" : "#/todos"); }] : null;
  }

  function newsToast() {
    var ver = root.DAYBOOK_VERSION || "", seen = S.getPref("seen", "");
    if (seen === ver) return;
    S.setPref("seen", ver);
    if (seen || S.items().length) toast("已更新到 v" + ver, "看新功能", openNews);        // 第一次用的人不用看
  }

  // ------------------------------------------------------------ 手機：怎麼加到主畫面（在 App 內建的瀏覽器裡會提醒換 Safari）
  function where() {
    var alone = (root.matchMedia && root.matchMedia("(display-mode: standalone)").matches) || root.navigator.standalone === true;
    return C.openedIn(root.navigator.userAgent, alone, root.navigator.maxTouchPoints || 0);
  }

  function renderTip() {
    var at = S.mode === "pwa" ? where() : "other";
    if (at === "app" && Y.on && !Y.paired && state.view !== "settings") at = "pair";
    $tip.textContent = "";
    $tip.hidden = true;
    if (S.demo) {
      add($tip, h("div", { class: "tip-body" }, h("div", { class: "demo-top" }, h("b", { text: "示範：內容都是編的，隨便玩" }), h("button", { class: "btn small primary", type: "button", text: "開始用自己的", onclick: function () { root.location.href = root.location.pathname; } })),
        h("div", { class: "chips" }, [["一個" + W.unit + "的紀錄", function () { goTag(W.tag); }], ["每週回顧", function () { go("#/week"); }], ["今天", function () { go("#/day"); }]].map(function (x) {
          return h("button", { class: "chip", type: "button", text: x[0], onclick: x[1] });
        })), state.view !== "day" ? null : h("div", { class: "chips demo-use" }, h("span", { text: "換一種：" }), V.USES.map(function (u) {
          return h("button", { class: "chip", type: "button", "aria-pressed": use() === u[0] ? "true" : "false", text: u[1], onclick: function () { root.location.search = "?demo=" + u[0]; } });
        }))));
      $tip.hidden = false;
      return;
    }
    if (at === "app" || at === "other" || S.getPref("tip-" + at, "")) return;
    var ios = !/Android/.test(root.navigator.userAgent), url = root.location.origin + root.location.pathname;
    var say = at === "pair" ? ["還沒和電腦配對", "輸入電腦上的配對碼，兩邊就會自動變成同一份。"]
      : at === "inapp" ? ["請改用 " + (ios ? "Safari" : "Chrome") + " 開", "現在是在別的 App 裡面打開的，這裡沒有「加入主畫面」。按「複製網址」，到 " + (ios ? "Safari" : "Chrome") + " 貼上打開。"]
      : at === "ios" ? ["先加到主畫面再開始記", "按瀏覽器的「分享」（方框往上的箭頭），選「加入主畫面」，以後從那個圖示打開。在這裡記的不會自己搬到主畫面那一個。"]
      : ["加到主畫面", "像 App 一樣打開，沒有網路也能用。按瀏覽器右上角的選單，選「安裝應用程式」或「加到主畫面」。"];
    add($tip, h("div", { class: "tip-body" }, h("b", { text: say[0] }), h("p", { text: say[1] }),
      at === "inapp" ? h("button", { class: "btn small primary", type: "button", text: "複製網址", onclick: function () { copy(url, "已複製，到 " + (ios ? "Safari" : "Chrome") + " 貼上"); } }) : null,
      at === "pair" ? h("button", { class: "btn small primary", type: "button", text: "去配對", onclick: function () { go("#/settings"); } }) : null,
      at === "android" && installer ? h("button", { class: "btn small primary", type: "button", text: "安裝", onclick: function () { var x = installer; installer = null; x.prompt(); renderTip(); } }) : null));
    add($tip, iconBtn("close", "不用再提醒", function () { S.setPref("tip-" + at, "1"); renderTip(); }));
    $tip.hidden = false;
  }

  // ------------------------------------------------------------ 「＋」快速記一筆：在哪一頁都能記
  function openQuick(kind, on) {
    if (kind) draft.quick = kind;
    var day = on || (state.view === "day" && state.day) || S.today(), picks = { date: day, to: "", work: false, at: "", end: "", rep: "" }, said = { date: "", to: "", at: "", end: "", rep: "" }, over = { date: false, at: false, end: false, rep: false }, fixed = false, ev = { rem: undefined }, rp = {}, rep = null, again = null, togo = null, lead = null, line = null, when = null, dayText = C.fmtRel(day, S.today());
    openDialog("記一筆", function (dlg, api) {
      var ta = h("textarea", { class: "box-input", rows: "2", "data-first": true, "aria-label": "內容", value: draft.quickText });
      var pics = picBox(function () { return draft.quickPics; }, function (v) { draft.quickPics = v; }, ta), files = fileBox(function () { return draft.quickFiles; }, function (v) { draft.quickFiles = v; }, ta, pics), extra = h("span", { class: "extra" }, pics.button, files.button, iconBtn("form", "日誌範本", function () {
        openTemplates(function (t) {
          var got = C.useTemplate(draft.quickText, t.text);
          draft.quickText = got.text;
          if (t.kind && draft.noteKind === "log") draft.noteKind = t.kind;
          openQuick("note");
          var el = $layer.querySelector("textarea");
          if (el) { grow(el); caretAt(el, got.at); }
        });
      }));
      var tabs = h("div", { class: "seg", role: "group", "aria-label": "記成什麼" }), more = h("div"), saveBtn, done = false;
      var dumpBtn = h("button", { class: "btn small", type: "button", "data-dump-open": "quick", text: "一次記好幾件", onclick: function () { if (ta.value.trim()) { draft.dump = ta.value.trim() + (draft.dump ? "\n" + draft.dump : "") + "\n"; draft.quickText = ""; } openDump(); } });
      var weekBtn = h("button", { class: "btn small", type: "button", "data-week-open": "quick", text: "排一整週", onclick: function () { var x = goes(), t = ta.value.trim(); draft.quickText = ""; openWeekLines(x.date, t); } });
      function paint() {
        var todo = draft.quick === "todo", event = draft.quick === "event", one = todo || event;
        tabs.textContent = ""; more.textContent = "";
        dumpBtn.hidden = draft.quick !== "todo";
        weekBtn.hidden = !event;
        extra.hidden = one; pics.strip.hidden = one || !draft.quickPics.length; files.list.hidden = one;
        [["todo", "待辦"], ["note", "日誌"], ["event", "行程"]].forEach(function (p) {
          add(tabs, h("button", { type: "button", "aria-pressed": draft.quick === p[0] ? "true" : "false", text: p[1], onclick: function () { draft.quick = p[0]; paint(); ta.focus(); } }));
        });
        ta.setAttribute("placeholder", event ? "什麼行程？例如「明天 10:00 看牙醫」「每週二 19:00-21:00 上課」" : todo ? "要做什麼？例如「" + W.smart + "」" : "做了什麼？也可以打 #" + W.tag + " 分類");
        ta.setAttribute("maxlength", String(event ? C.MAX.title : todo ? C.MAX.todo : C.MAX.text));
        ta.setAttribute("enterkeyhint", one ? "done" : "enter");
        lead = null; togo = null; heard();
        if (event) { add(more, [h("label", { class: "lab", text: "什麼時候（時間可以不填）" }), (when = dayTime(picks, null, function (k) { over[k] = true; evPaint(); }, true)), (line = dayStrip(function () { var x = goes(); return { date: x.date, at: x.at, end: x.end, lead: C.leadOf({ t: "event", at: x.at, rem: ev.rem }) }; })).el,
          (again = h("div", null, h("label", { class: "lab", text: "重複" }), (rep = repBox(repNow(), function () { over.rep = true; picks.rep = repKey(rp); })).el)),
          (lead = leadRow(function () { return { at: goes().at, rem: ev.rem }; }, function (n) { ev.rem = n; line.paint(); })).el, togoChip(function () { return ev.cd; }, function (v) { ev.cd = v; }), talSay("Tallomi 的月曆也會有這個行程。金額請在 Tallomi 打。")]); return; }
        if (todo) add(more, [h("label", { class: "lab", text: "哪一天" }), (when = whenChips(function () { return goes().date; }, function (v) { picks.date = v; over.date = true; line.paint(); togo.show(); }, null)),
          (line = dayStrip(function () { var x = goes(); return x.at ? x : {}; })).el, (togo = togoChip(function () { return ev.cd; }, function (v) { ev.cd = v; }, function () { return !!goes().date; }))]);
        else add(more, [h("label", { class: "lab", text: "種類（記在" + dayText + "）" }), kindChips(function () { return draft.noteKind; }, function (v) { draft.noteKind = v; })]);
      }
      // 字裡寫的日期、時間和下面選的，後動的那一個算（v0.45.0）：畫面上看到的就是會存的。每週、每月這種照字。
      function heard() {
        var run = draft.quick === "event" ? C.readSpan(ta.value, S.today()) : null, got = draft.quick === "note" ? { got: null, date: "", at: "", end: "" } : C.heard(run ? run.rest : ta.value, S.today(), hmNow());
        fixed = !!got.got && !!(got.got.rep || got.got.fix);
        if (draft.quick === "event" ? got.loose : !got.got) got.date = "";      // 「每週 上課」沒說從哪天：行程用選好的那一天
        if (run) got.date = run.date;                            // 「3/20-3/22 出差」：好幾天（v0.56.0）
        got.rep = run ? "" : repKey(got.got);
        ["date", "at", "end", "rep"].forEach(function (k) { if (got[k] !== said[k]) { said[k] = got[k]; if (got[k]) { over[k] = false; if (k === "date") picks.to = ""; } } });
        if (said.to !== (run ? run.to : "")) { said.to = run ? run.to : ""; if (run) over.date = false; }
      }
      function goes() {
        function one(k) { return over[k] && !(fixed && draft.quick === "todo") ? picks[k] : said[k] || picks[k]; }
        if (draft.quick === "event") { var r = one("rep").split("|"), at = one("at"), end = one("end"); return { date: one("date"), to: over.date || !said.date ? picks.to : said.to, at: at, end: at && end > at ? end : "", rep: r[0], wd: r[1] || "", ev: r[2] === "2" }; }
        return { date: one("date") || (said.at && !over.date ? S.today() : ""), at: said.at };
      }
      function repKey(x) { return x && x.rep ? [x.rep, x.wd || "", x.ev ? 2 : ""].join("|") : ""; }
      function repNow() { var x = goes(); rp.date = x.date; rp.rep = x.rep; rp.wd = x.wd; rp.ev = x.ev; return rp; }
      function evPaint() {
        if (draft.quick === "note") return;
        heard();
        if (when) when.show(goes());
        if (draft.quick === "event") { repNow(); rep.paint(); again.hidden = !!goes().to; }      // 選了好幾天的，已經是每天一次了
        if (lead) lead.paint();
        if (line) line.paint();
        if (togo) togo.show();
      }
      function submit() {
        if (done) return;
        heard();
        var text = ta.value, isEv = draft.quick === "event", at = goes(), got = isEv || draft.quick === "todo" ? C.readTodo(text, S.today(), hmNow()) : null;
        var run = isEv && at.to ? C.spanRep(at.date, at.to, picks.work) : null, typed = isEv ? C.readSpan(text, S.today()) : null;
        var it = isEv ? C.makeEvent({ text: C.readEvent(typed ? typed.rest : text, S.today(), picks, hmNow()).text, date: run ? run.date : at.date, at: at.at, end: at.end, rem: ev.rem, cd: ev.cd, rep: run ? run.rep : at.rep, wd: run ? run.wd : at.wd, ev: !run && at.ev ? 2 : undefined, till: run ? run.till : "" }, S.ctx())
          : draft.quick === "todo" ? C.makeTodo(got && (at.date || !got.at) ? { text: C.endText(got), date: at.date, at: got.at, rep: got.rep, wd: got.wd, ev: got.ev, fix: got.fix, cd: ev.cd } : { text: text, date: at.date, cd: ev.cd }, S.ctx())
          : C.makeNote({ text: text, pics: draft.quickPics, files: draft.quickFiles, kind: draft.noteKind, date: day }, S.ctx());
        if (!it) { ta.focus(); return; }
        done = true;
        (it.t !== "note" ? save([it]) : saveNote(it)).then(function () {
          draft.quickText = "";
          if (it.t === "note") { draft.quickPics = []; draft.quickFiles = []; }
          closeDialog();
          T.tick();
          if (isEv && it.rep && it.till) toast(C.fmtShort(it.date) + " 到 " + C.fmtShort(it.till) + (it.rep === "week" ? " 的平日" : " 每天") + (it.at ? " " + hours(it) : "") + "　" + it.text.slice(0, 24), "復原", function () { save([C.remove(S.map[it.id], S.ctx())]); });
          else if (isEv && it.rep) toast(repSay(it) + (it.at ? " " + hours(it) : "") + "　" + it.text.slice(0, 24) + "，第一次是" + C.fmtRel(it.date, S.today()));
          else if (got) sayWhen(it, text, picks.date);
          else if (isEv) toast(C.fmtRel(it.date, S.today()) + (it.at ? " " + hours(it) : "") + "　" + it.text.slice(0, 24));
          else toast(it.t === "todo" ? "已加到" + (it.date ? C.fmtRel(it.date, S.today()) : "沒排日期") + "的待辦" : "已記到" + dayText + "的日誌");
        }, function () { done = false; });
      }
      ta.addEventListener("input", function () { draft.quickText = ta.value; grow(ta); evPaint(); });      // 關掉再打開，打到一半的字還在；時間也可以打在字裡
      ta.addEventListener("paste", function (e) {               // 待辦那一格貼進好幾行：改用「一次記好幾件」（以前會變成很長的一項）
        var t = e.clipboardData && e.clipboardData.getData ? String(e.clipboardData.getData("text/plain") || "") : "";
        if (draft.quick !== "todo" || t.trim().split(/\r?\n/).filter(function (l) { return l.trim(); }).length < 2) return;
        e.preventDefault();
        draft.dump = (ta.value.trim() ? ta.value.trim() + "\n" : "") + t.trim() + "\n"; draft.quickText = "";
        openDump();
      });
      ta.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !composing(e) && (draft.quick !== "note" ? !e.shiftKey : e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
      });
      saveBtn = h("button", { class: "btn primary", type: "button", text: "記下來", onclick: submit });
      add(dlg, [tabs, ta, pics.strip, files.list, more, h("div", { class: "acts" }, saveBtn, h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }), h("span", { class: "grow" }), dumpBtn, weekBtn, extra)]);
      paint();
    });
  }

  // ------------------------------------------------------------ 一次記好幾件（v0.41.0；使用者 2026-12-26 給的影片裡的「Clear your head」）
  /** 想到什麼全部倒出來，一行一件；下面馬上看到每一件會排在什麼時候，不對的點一下換，再一次全部記下來。只用規則認，不連網、不用 AI。 */
  function openDump() {
    var kinds = {}, today = S.today(), done = false;             // kinds：人改過的那幾件（照那一行的字和第幾項記，上面加一行也不會跑掉）
    openDialog("一次記好幾件", function (dlg) {
      var ta = h("textarea", { class: "box-input dump-in", rows: "5", "data-first": true, "data-dump": "1", maxlength: "6000", "aria-label": "一行一件", placeholder: "想到什麼就打什麼，一行一件，例如：\n看牙醫 週二 16:00\n每週一三五 7:00 運動\n買牛奶", value: draft.dump });
      var list = h("div", { class: "dump-list", "aria-live": "polite" }), say = h("p", { class: "say small", "data-dump-say": "1" }), saveBtn;
      var NAMES = { todo: "待辦", event: "行程", note: "日誌", no: "不記" };
      function rows() {
        var seen = {};
        return C.readDump(draft.dump, today, hmNow()).map(function (r) {
          var key = r.line + "|" + (seen[r.line] = (seen[r.line] || 0) + 1);
          r.key = key; r.kind = kinds[key] || (r.note ? "note" : "todo");
          if (r.kind === "event" && !r.date) r.kind = "todo";
          return r;
        });
      }
      function whenText(r) {
        if (r.kind === "note") return "今天的日誌";
        if (r.kind === "no") return "不會記";
        if (!r.date) return "沒排日期";
        var rep = r.rep === "month" && r.fix ? (r.fix.day === 31 ? "每月底" : "每月 " + r.fix.day + " 號") : r.rep === "week" ? (r.wd || r.ev ? C.repText(r) : "每週" + C.weekday(r.date)) : r.rep === "day" ? "每天" : "";
        return (rep || C.fmtRel(r.date, today)) + (r.at ? " " + hours(r) : "");
      }
      function paint() {
        var all = rows(), n = all.filter(function (r) { return r.kind !== "no"; }).length;
        list.textContent = "";
        all.forEach(function (r) {
          var order = ["todo"].concat(r.date ? ["event"] : [], ["note", "no"]);
          add(list, h("div", { class: "dump-row" + (r.kind === "no" ? " off-row" : ""), "data-dump-row": r.kind },
            h("button", { class: "chip", type: "button", "aria-label": "「" + r.text.slice(0, 30) + "」現在記成" + NAMES[r.kind] + "，按一下換", text: NAMES[r.kind], onclick: function () { kinds[r.key] = order[(order.indexOf(r.kind) + 1) % order.length]; paint(); } }),
            h("span", { class: "dump-text", text: r.kind === "note" ? r.line : r.text }), h("span", { class: "dump-when" + (r.date && r.kind !== "note" && r.kind !== "no" ? " dated" : ""), text: whenText(r) })));
        });
        say.textContent = !all.length ? "時間寫在前面或後面都可以。看不懂的就當成沒排日期的待辦，字不會少。" : "記錯種類的點左邊換；時間不對就改上面那一行。";
        saveBtn.disabled = !n;
        saveBtn.textContent = n ? "記下這 " + n + " 件" : "記下來";
      }
      function submit() {
        var ctx = S.ctx(), made;
        if (done) return;
        made = rows().map(function (r) {
          if (r.kind === "no") return null;
          if (r.kind === "note") return C.makeNote({ text: r.line, date: today }, ctx);
          if (r.kind === "event") return C.makeEvent({ text: r.text, date: r.date, at: r.at, end: r.end, rep: r.rep, wd: r.wd, ev: r.ev }, ctx);
          return C.makeTodo({ text: C.endText(r), date: r.date, at: r.at, rep: r.rep, wd: r.wd, ev: r.ev, fix: r.fix }, ctx);
        }).filter(Boolean);
        if (!made.length) return;
        done = true;
        save(made);
        var was = draft.dump;
        draft.dump = "";
        closeDialog();
        T.tick();
        toast("記了 " + made.length + " 件。沒排日期的在「待辦」那一頁。", "復原", function () {
          save(made.map(function (it) { return S.map[it.id] && !S.map[it.id].x ? C.remove(S.map[it.id], S.ctx()) : null; }).filter(Boolean));
          draft.dump = was;
          toast("拿掉了；打的字還在「一次記好幾件」裡。");
        });
      }
      saveBtn = h("button", { class: "btn primary", type: "button", "data-dump-save": "1", onclick: submit });
      ta.addEventListener("input", function () { draft.dump = ta.value; grow(ta); paint(); });      // 只重畫下面那一塊：注音打到一半不會斷
      ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e) && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } });
      add(dlg, [ta, say, list, h("div", { class: "acts" }, saveBtn, h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
      paint();
      root.setTimeout(function () { grow(ta); }, 0);
    });
  }

  // ------------------------------------------------------------ 排一整週的行程（v0.56.0；使用者 2026-12-31 在 Tallomi 說「需要填寫一整個禮拜的行程無法輕易做到」，「daybook 那邊也可以同步修改」）
  /** 七天各一格，一行一個行程，時間寫在前面、後面都可以；每天都有的寫一次。右邊馬上看得到認成幾點（C.weekLine：只用規則，不連網、不用 AI）。day：先看哪一週；text：剛才打的，放在那一天。 */
  function openWeekLines(day, text) {
    var today = S.today(), here = C.weekOf(today).from, w = null, done = false;
    try { w = draft.week ? JSON.parse(draft.week) : null; } catch (e) { /* 沒寫完整的不要 */ }
    if (!w || typeof w !== "object" || !w.d || typeof w.d !== "object") w = { d: {}, each: "", all: false };
    w.from = C.weekOf(C.isYmd(day) ? day : C.isYmd(w.from) ? w.from : today).from;
    if (w.from < here) w.from = here;
    if (text) (w.d[day >= today ? day : today] = w.d[day >= today ? day : today] || []).push(text);
    openDialog("排一整週的行程", function (dlg, api) {
      var name = h("div", { class: "cal-title", "aria-live": "polite" }), chips = h("div", { class: "chips", role: "group", "aria-label": "哪一週" }), box = h("div", { class: "wkl" }), saveBtn;
      function week() { var l = [], i, d; for (i = 0; i < 7; i++) { d = C.addDays(w.from, i); if (d >= today) l.push(d); } return l; }
      function typed() { return Object.keys(w.d).filter(function (d) { return d >= today; }).sort().reduce(function (all, d) { return all.concat(w.d[d].map(function (s) { return C.weekLine(s, d); }).filter(Boolean)); }, []); }
      function daily() { var l = week(), r = C.weekLine(w.each, l[0]), run = C.spanRep(l[0], l[l.length - 1], !w.all); return r ? { text: r.text, date: run.date, at: r.at, end: r.end, rep: run.rep, wd: run.wd, till: run.till } : null; }
      function count() {
        var n = typed().length + (daily() ? 1 : 0), any = w.each.trim() || Object.keys(w.d).some(function (d) { return w.d[d].some(function (s) { return s.trim(); }); });
        saveBtn.disabled = !n;
        saveBtn.textContent = n ? "放進行程（" + n + " 個）" : "放進行程";
        draft.week = any ? JSON.stringify(w) : "";
      }
      function when(r, d) { return !r ? "" : (r.till ? C.fmtShort(r.date) + "–" + C.fmtShort(r.till) + " " : (r.date !== d ? C.fmtShort(r.date) + " " : "") + (r.rep ? repSay(r) + " " : "")) + (r.at ? hours(r) : "整天"); }
      function lineRow(d, i) {
        var said = h("span", { class: "wkl-when" }), input = h("input", { class: "box-input", type: "text", enterkeyhint: "next", autocomplete: "off", maxlength: String(C.MAX.title), "data-wkl": d, "aria-label": C.fmtShort(d) + "（" + C.weekday(d) + "）的行程", value: w.d[d][i] });
        function paint() { said.textContent = when(C.weekLine(w.d[d][i], d), d); }
        input.addEventListener("input", function () { w.d[d][i] = input.value; api.dirty(); paint(); count(); });
        input.addEventListener("keydown", function (e) {
          if (e.key !== "Enter" || composing(e) || e.ctrlKey || e.metaKey) return;
          e.preventDefault();
          if (input.value.trim() && i === w.d[d].length - 1) w.d[d].push("");
          draw(d, i + 1);
        });
        paint();
        return h("div", { class: "wkl-line" }, input, said);
      }
      function draw(at, i) {
        var l = week(), each = h("input", { class: "box-input", type: "text", autocomplete: "off", maxlength: String(C.MAX.title), "data-wkl": "each", placeholder: "例如 9-18 上班", "aria-label": "每天都有的（可以不填）", value: w.each }), eachSay = h("span", { class: "wkl-when" }), to;
        function eachPaint() { var r = daily(); eachSay.textContent = r ? (r.at ? hours(r) : "整天") : ""; }
        name.textContent = C.fmtShort(w.from) + " – " + C.fmtShort(C.addDays(w.from, 6));
        chips.textContent = ""; box.textContent = "";
        [["這一週", here], ["下一週", C.addDays(here, 7)]].forEach(function (x) { add(chips, h("button", { class: "chip", type: "button", "aria-pressed": w.from === x[1] ? "true" : "false", text: x[0], onclick: function () { w.from = x[1]; draw(); } })); });
        add(chips, h("button", { class: "chip", type: "button", "data-wkl-last": "1", text: "照上週", onclick: function () {
          var b = C.weekBefore(S.items(), w.from), n = 0;
          Object.keys(b).forEach(function (d) { if (d < today) return; w.d[d] = (w.d[d] || []).filter(function (s) { return s.trim(); }); b[d].forEach(function (s) { if (w.d[d].indexOf(s) < 0) { w.d[d].push(s); n++; } }); });
          if (!n) { toast("上週沒有可以照搬的（會重複的本來就會有）"); return; }
          api.dirty(); draw();
        } }));
        each.addEventListener("input", function () { w.each = each.value; api.dirty(); eachPaint(); count(); });
        add(box, [h("label", { class: "lab", text: "每天都有的（可以不填）" }), h("div", { class: "wkl-line" }, each, eachSay),
          l.length > 1 ? h("div", { class: "chips", role: "group", "aria-label": "每天都有的是哪幾天" }, [[false, "平日"], [true, "七天"]].map(function (x) { return h("button", { class: "chip", type: "button", "aria-pressed": w.all === x[0] ? "true" : "false", text: x[1], onclick: function () { w.all = x[0]; api.dirty(); draw(); } }); })) : null]);
        eachPaint();
        l.forEach(function (d) {
          var have = C.dayEvents(S.items(), S.tal.items, d);
          if (!w.d[d] || !w.d[d].length) w.d[d] = [""];
          add(box, h("section", { class: "wkl-day" + (d === today ? " now" : ""), "data-wkl-day": d, "aria-label": C.fmtLong(d) }, h("h3", null, h("span", { text: "週" + C.weekday(d) }), h("small", { text: C.fmtShort(d) })),
            h("div", { class: "wkl-body" }, have.length ? h("p", { class: "say small wkl-have" }, have.slice(0, 4).map(function (x) { return h("span", { class: "nb", text: (x.at ? x.at + " " : "") + cut(x.text, 12) }); }), have.length > 4 ? "…" : "") : null, w.d[d].map(function (s, n) { return lineRow(d, n); }))));
        });
        count();
        to = at ? box.querySelectorAll('[data-wkl="' + at + '"]')[i] || nextInput(at) : null;
        if (to) to.focus();
      }
      function nextInput(d) { var l = week(), k = l.indexOf(d); return k >= 0 && l[k + 1] ? box.querySelector('[data-wkl="' + l[k + 1] + '"]') : saveBtn; }
      function submit() {
        var ctx = S.ctx(), one = daily(), made = (one ? [one] : []).concat(typed()).map(function (r) { return C.makeEvent(r, ctx); }).filter(Boolean), was = draft.week;
        if (done || !made.length) return;
        done = true;
        draft.week = "";
        save(made);
        closeDialog();
        T.tick();
        toast("放進 " + made.length + " 個行程", "復原", function () {
          save(made.map(function (it) { return S.map[it.id] && !S.map[it.id].x ? C.remove(S.map[it.id], S.ctx()) : null; }).filter(Boolean));
          draft.week = was;
          toast("拿掉了；打的字還在「排一整週」裡。");
        });
      }
      saveBtn = h("button", { class: "btn primary", type: "button", "data-wkl-save": "1", onclick: submit });
      add(dlg, [h("div", { class: "cal-head" }, name, iconBtn("left", "前一週", function () { if (w.from > here) { w.from = C.addDays(w.from, -7); draw(); } }), iconBtn("right", "後一週", function () { w.from = C.addDays(w.from, 7); draw(); })), chips,
        h("p", { class: "say small", text: "一行一個，時間寫在前面或後面都可以：「14:00 組會」「下午3點到5點 實驗」。沒寫時間就是整天。" }), box, h("div", { class: "acts" }, saveBtn, h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
      draw();
      root.setTimeout(function () { var e = box.querySelector('.wkl-day [data-wkl]'); if (e && !T.coarse()) e.focus(); }, 0);
    });
  }

  // ------------------------------------------------------------ 找東西（Ctrl K）：頁面、動作、日期、全部的內容
  /** 記事本的一頁其實有好幾種：[圖示, 叫什麼]。 */
  function pageKind(p) { return C.isLit(p.id) ? ["lit", W.lit.name] : C.isCv(p.id) ? ["cv", W.cv.name] : C.planWeek(p.id) ? ["cal", "每週回顧"] : C.isClose(p.id) ? [W.ico, W.unit] : ["book", "記事本"]; }
  function openFind() {
    openDialog("找東西", function (dlg) {
      var q = h("input", { class: "box-input", type: "search", "data-first": true, enterkeyhint: "go", autocomplete: "off",
                           placeholder: "內容、標籤，或日期（12/25、明天）", "aria-label": "找東西" });
      var list = h("div", { class: "find", role: "listbox", "aria-label": "結果" }), hits = [], at = 0;
      dlg.classList.add("finder");
      var fixed = [
        ["plus", "新的待辦", function () { openQuick("todo"); }], ["plus", "新的日誌", function () { openQuick("note"); }], ["plus", "新的行程", function () { openQuick("event"); }], ["plus", "排一整週的行程", function () { openWeekLines(); }], ["plus", "新的一頁記事", function () { go("#/book/new"); }],
        ["day", "今天", function () { go("#/day"); }], ["todos", "待辦", function () { go("#/todos"); }], ["monthly", "每月固定", function () { go("#/monthly"); }], ["journal", "日誌", function () { go("#/journal"); }],
        ["cal", "排一週", function () { go("#/plan"); }], ["journal", "每週回顧", function () { go("#/week"); }], [W.ico, W.unit, function () { go("#/samples"); }], ["lit", W.lit.name, function () { go("#/lit"); }], ["cv", W.cv.name, function () { go("#/cv"); }], ["book", "記事本", function () { go("#/book"); }], ["gear", "設定、備份", function () { go("#/settings"); }], ["gear", "這版有哪些新功能", openNews]];
      function results(text) {
        var s = text.trim(), today = S.today(), out = [], d = C.readDate(s, today, true);
        if (d) out.push(["cal", C.fmtLong(d), function () { go("#/day/" + d); }]);
        fixed.forEach(function (f) { if (!s || f[1].indexOf(s) >= 0) out.push(f); });
        if (s) {
          C.allTags(S.items()).filter(function (t) { return t.tag.toLowerCase().indexOf(s.replace(/^#/, "").toLowerCase()) >= 0; }).slice(0, 5)
            .forEach(function (t) { out.push(["journal", "#" + t.tag + " 的全部紀錄", function () { goTag(t.tag); }, t.n + " 項"]); });
          var first = function (it) { return (it.title || it.text).trim().split("\n")[0] || (it.files ? it.files[0].n : "（照片）"); }, got = C.search(S.items(), s), top = got.filter(function (it) { return C.matches({ text: first(it) }, s); });
          top.concat(got.filter(function (it) { return top.indexOf(it) < 0; })).slice(0, 30).forEach(function (it) {      // 名稱、第一行就有的排前面
            var line = first(it), n = out.length;
            if (it.t === "page") { var kind = pageKind(it); out.push([kind[0], line, function () { go("#/book/" + it.id); }, kind[1]]); }
            else if (it.t === "note") out.push(["journal", line, function () { goItem(it); }, C.fmtRel(it.date, today)]);
            else if (it.t === "event") out.push(["cal", line, function () { goItem(it, C.eventNext(it, today)); }, "行程　" + (it.rep ? repSay(it) : C.fmtRel(it.date, today))]);
            else out.push([it.done ? "check" : "todos", line, function () { openTodo(it.id); }, it.date ? C.fmtRel(it.date, today) : "沒排日期"]);
            if (out[n]) out[n][4] = C.foundIn(it, s, line, root.innerWidth < 760 ? 15 : 24);
          });
        }
        if (s) S.tal.items.filter(function (x) { return x.name.toLowerCase().indexOf(s.toLowerCase()) >= 0; }).slice(0, 5).forEach(function (x) { out.push(["cal", x.name, function () { go("#/day/" + x.date); }, "Tallomi　" + C.fmtRel(x.date, today)]); });
        return out;
      }
      function mark() {
        for (var i = 0; i < list.children.length; i++) list.children[i].setAttribute("aria-selected", i === at ? "true" : "false");
        if (list.children[at] && list.children[at].scrollIntoView) list.children[at].scrollIntoView({ block: "nearest" });
      }
      function paint() {
        hits = results(q.value); at = 0;
        list.textContent = "";
        hits.forEach(function (x) {
          add(list, h("button", { type: "button", role: "option", onclick: function () { closeDialog(); x[2](); } }, icon(x[0]), h("span", { class: "tt" }, h("span", { class: "t" }, marked(x[1], q.value)), x[4] ? h("span", { class: "snip" }, marked(x[4], q.value)) : null), x[3] ? h("span", { class: "s", text: x[3] }) : null));
        });
        if (!hits.length) add(list, h("p", { class: "empty", text: "找不到。換個字試試。" }));
        mark();
      }
      q.addEventListener("input", paint);
      q.addEventListener("keydown", function (e) {
        if (composing(e)) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (hits.length) at = (at + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length; mark(); }
        else if (e.key === "Enter" && hits[at]) { e.preventDefault(); var run = hits[at][2]; closeDialog(); run(); }
      });
      add(dlg, [q, list]);
      paint();
    });
  }

  function keys(e) {                                           // 電腦的快捷鍵；正在打字、有小視窗時不管
    if (!lastToday) return;                                    // 剛打開、內容還沒讀好：先不理（以前這時按方向鍵會出錯）
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key).toLowerCase() === "k") { e.preventDefault(); if (!$layer.firstChild) openFind(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || composing(e) || $layer.firstChild) return;
    var a = doc.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
    var k = String(e.key).toLowerCase(), menu = /^[1-9]$/.test(k) ? doc.querySelectorAll("#nav a[data-nav]")[k - 1] : null;      // 數字：左邊選單由上往下第幾個（文獻、樣品以前按不到）
    if (menu) go(menu.getAttribute("href"));
    else if (k === "t") go("#/day");
    else if (k === "n") openQuick("todo");
    else if (k === "j") openQuick("note");
    else if (k === "e") openQuick("event");
    else if (k === "/") openFind();
    else if (state.view === "day" && k === "arrowleft") go("#/day/" + C.addDays(state.day, -1));
    else if (state.view === "day" && k === "arrowright") go("#/day/" + C.addDays(state.day, 1));
    else return;
    e.preventDefault();
  }

  function giveFile(name, content, mime, done) {
    var blob = content instanceof root.Blob ? content : new root.Blob([content], { type: mime });
    done = done || function () {};
    var coarse = root.matchMedia && root.matchMedia("(pointer: coarse)").matches;
    try {
      if (coarse && root.File && root.navigator.canShare) {            // 手機：跳出分享（AirDrop、存到檔案…）
        var file = new root.File([blob], name, { type: mime });
        if (root.navigator.canShare({ files: [file] })) {
          root.navigator.share({ files: [file], title: name }).then(done, function (e) {
            if (e && e.name === "AbortError") return;          // 自己取消的
            toast("檔案準備好了", "存起來", function () { giveFile(name, blob, mime, done); });      // 照片多、準備太久時瀏覽器要再按一次才給分享
          });
          return;
        }
      }
    } catch (e) { /* 不能分享就改成下載 */ }
    var url = root.URL.createObjectURL(blob);
    var a = h("a", { href: url, download: name });
    doc.body.appendChild(a);
    a.click();
    a.remove();
    root.setTimeout(function () { root.URL.revokeObjectURL(url); }, 5000);
    toast("已匯出：" + name);
    done();
  }

  function exportBackup() {
    if (!Object.keys(C.filesUsed(S.map)).length) { makeBackup([]); return; }
    F.packable().then(askBackup, function () { askBackup({ ids: [], bytes: 0, out: [] }); });
  }

  /** 有附檔：問要不要一起放（每次都預設不要；放進去的打得開，備份檔沒有加密）。 */
  function askBackup(p) {
    openDialog("匯出備份檔", function (dlg) {
      var tick = h("input", { type: "checkbox" }), warn = h("p", { class: "due-say", hidden: true, text: "備份檔沒有加密：拿到這個檔的人，裡面的附檔也打得開。" });
      var out = p.out.length ? h("div", { class: "left-out", hidden: true }, h("p", { class: "say", text: "這 " + p.out.length + " 個不會放進去：" }), h("ul", null, p.out.slice(0, 100).map(function (x) { return h("li", null, h("b", { text: x.f.n }), "　" + x.why); }))) : null;
      tick.addEventListener("change", function () { warn.hidden = !tick.checked; if (out) out.hidden = !tick.checked; });
      add(dlg, [h("p", { class: "say", text: "待辦、日誌、記事本和照片都會放進去。附檔平常只放檔名。" }),
        p.ids.length ? h("label", { class: "check-line" }, tick, h("span", { text: "連附檔一起放進去（" + p.ids.length + " 個，" + mb(p.bytes) + "）" })) : h("p", { class: "say", text: "這台裝置上沒有可以一起放的附檔。" }), warn, out,
        h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", "data-first": true, text: "匯出", onclick: function () { var ids = tick.checked ? p.ids : []; closeDialog(); makeBackup(ids); } }),
          h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
    });
  }

  function makeBackup(ids) {
    var day = S.today();
    toast("正在準備備份檔…", "", null, 120000);
    S.exportBlob(ids).then(function (blob) {
      hideToast();
      if (S.left) toast(S.left + " 張舊照片的原圖在電腦上，沒有放進這份備份");
      giveFile("daybook-backup-" + day + ".json", blob, "application/json", function () { S.setPref("exported", day); render(true); });
    }).catch(function () { toast("備份檔做不出來，請再試一次"); });
  }

  function backupDue() {
    if (Y.paired && Y.last && C.diffDays(C.ymd(new Date(Y.last)), S.today()) < (+S.getPref("remind", "14") || 14)) return 0;      // 電腦上有一份了
    return S.mode === "pwa" ? C.backupDue(S.map, S.getPref("exported", ""), S.today(), +S.getPref("remind", "14")) : 0;
  }

  // ------------------------------------------------------------ 手機 ↔ 電腦同步
  function ago(ms) {
    var m = Math.floor((Date.now() - ms) / 60000), d = new Date(ms);
    return m < 1 ? "剛剛" : m < 60 ? m + " 分鐘前" : C.fmtRel(C.ymd(d), S.today()) + " " + C.hm(d);
  }

  function syncText() {
    if (Y.busy && Y.sending) return "正在把「" + Y.sending + "」送到電腦…";
    if (Y.busy) return Y.left ? "正在同步照片，還有 " + Y.left + " 張…" : "正在同步…";
    return (Y.last ? "上次同步：" + ago(Y.last) + "。" : "還沒同步過。") + (Y.problem ? Y.problem : "");
  }

  function paintSync() {
    var box = doc.getElementById("sync-box");
    if (!box) return;
    if (!!box.getAttribute("data-paired") !== Y.paired) { if (state.view === "settings") render(true); return; }
    var say = doc.getElementById("sync-say");
    if (say) say.textContent = syncText();
  }

  function phoneSyncBox() {                                    // 手機上看到的
    var box = h("div", { class: "set", id: "sync-box", "data-paired": Y.paired ? "1" : null }, h("h2", { text: "和電腦同步" }));
    if (Y.paired) {
      add(box, [h("p", { text: "打開 Daybook 的時候會自己同步，不用按。電腦沒開也能照常記，連上之後會補上。" }), h("p", { id: "sync-say", "aria-live": "polite", text: syncText() }),
        h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "現在同步", onclick: function () { Y.now(); } }),
          h("button", { class: "btn", type: "button", text: "不要同步了", onclick: function () {
            confirmBox("不要和電腦同步了？", "這支手機和電腦上的內容都會留著，只是之後各記各的。要再同步的話重新配對就好。", "不要同步了", function () { Y.forget().then(function () { render(true); }); });
          } }))]);
      return box;
    }
    var code = h("input", { class: "pick code", type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "9", placeholder: "8 位數字", "aria-label": "配對碼" });
    var name = h("input", { class: "pick", type: "text", maxlength: "30", placeholder: "手機名稱（選填）", "aria-label": "這支手機的名字" });
    var say = h("p", { class: "due-say", hidden: true }), go1 = h("button", { class: "btn primary", type: "button", text: "配對" });
    function pair() {
      go1.disabled = true; say.hidden = true;
      Y.pair(code.value, name.value).then(function () { toast("配對好了，已經和電腦同步"); renderTip(); render(true); }, function (e) {
        go1.disabled = false; say.hidden = false; say.textContent = e && e.message ? e.message : "沒有配對成功，再試一次。";
      });
    }
    go1.addEventListener("click", pair);
    code.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); pair(); } });
    add(box, [Y.problem ? h("p", { class: "due-say", text: Y.problem }) : null,
      h("p", { text: "在電腦的 Daybook 打開「設定 → 手機同步」，按「產生配對碼」，把 8 位數字打在這裡。只要做一次。" }),
      h("div", { class: "row-line" }, code, name, go1), say]);
    return box;
  }

  function pcSyncBox() {                                       // 電腦上看到的
    var box = h("div", { class: "set", id: "pc-sync" }, h("h2", { text: "手機同步" })), body = h("div"), clock = 0;
    function act(what, id) {
      return function (e) {
        var b = e && e.currentTarget;
        if (b) b.disabled = true;
        if (what === "on") body.appendChild(h("p", { text: "正在請 Tailscale 設定，最多等半分鐘…" }));
        S.pc.phone(what, id).then(function (p) { paint(p); if (what === "on" || what === "off") return S.refresh(); }).catch(function () { toast("沒有設定成功，再試一次"); if (b) b.disabled = false; });
      };
    }
    function paint(p) {
      root.clearTimeout(clock);
      body.textContent = "";
      var alone = doc.getElementById("phone-alone");
      if (alone) alone.hidden = p.on;                          // 兩個 QR code 放在一起會掃錯
      if (p.problem) add(body, h("p", { class: "due-say", text: p.problem }));
      if (p.link) add(body, h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "打開網頁", onclick: act("link") })));
      if (!p.on) {
        add(body, [h("p", { text: "手機和這台電腦的待辦、日誌、照片、記事本自動變成同一份。走你自己的 Tailscale（免費的私人連線），不經過任何人的伺服器。" }),
          h("p", { text: "打開以後，Daybook 會留在背景等手機" + (p.auto ? "，登入 Windows 時也會自己在背景打開" : "（這台電腦要自己先打開一次 Daybook）") + "。" }),
          h("div", { class: "acts" }, h("button", { class: "btn" + (p.link ? "" : " primary"), type: "button", text: "打開手機同步", onclick: act("on") }))]);
        return;
      }
      add(body, [h("div", { class: "qr-row" }, qr(p.url), h("div", null,
        h("ol", null, h("li", { text: "手機裝 Tailscale，用和這台電腦同一個帳號登入、打開。" }), h("li", { text: "用手機相機掃這個 QR code，在 Safari（iPhone）或 Chrome（Android）打開，加到主畫面。" }),
          h("li", { text: "從主畫面的圖示打開，到「設定 → 和電腦同步」輸入配對碼。" })),
        h("p", { class: "path", text: p.url }),
        p.code ? h("p", { class: "big-code", text: p.code.slice(0, 4) + " " + p.code.slice(4) }) : null,
        p.code ? h("p", { text: "5 分鐘內有效，只能用一次。" }) : null,
        h("div", { class: "acts" }, h("button", { class: "btn" + (p.code ? "" : " primary"), type: "button", text: p.code ? "換一組" : "產生配對碼", onclick: act("code") }),
          h("button", { class: "btn", type: "button", text: "複製網址", onclick: function () { copy(p.url, "已複製手機用的網址"); } }))))]);
      if (p.devices.length) {
        add(body, h("h3", { class: "news-v", text: "配對過的手機" }));
        p.devices.forEach(function (d) {
          add(body, h("div", { class: "phone-row" }, h("span", { class: "t" }, h("b", { text: d.name }), "　上次同步 " + ago(d.seen * 1000)),
            h("button", { class: "btn small danger", type: "button", text: "移除", "aria-label": "移除 " + d.name, onclick: function () {
              confirmBox("移除「" + d.name + "」？", "這支手機之後不能再同步。它裡面已經有的內容會留著。", "移除", function () { act("remove", d.id)(); });
            } })));
        });
      }
      add(body, h("div", { class: "acts gap" }, h("button", { class: "btn", type: "button", text: "關掉手機同步", onclick: function () {
        confirmBox("關掉手機同步？", "手機會連不進來，Daybook 也不再留在背景。兩邊的內容都會留著；再打開時不用重新配對。", "關掉", function () { act("off")(); });
      } })));
      if (p.code) clock = root.setTimeout(function poll() {    // 等手機輸入：配對好了畫面自己更新
        if (!doc.contains(body)) return;
        S.pc.phone().then(function (n) { if (n.code !== p.code || n.devices.length !== p.devices.length) paint(n); else clock = root.setTimeout(poll, 3000); }).catch(function () {});
      }, 3000);
    }
    add(box, body);
    S.pc.phone().then(function (p) { if (p && "on" in p) paint(p); else box.hidden = true; }).catch(function () { box.hidden = true; });
    return box;
  }

  // ------------------------------------------------------------ 背景和頭像的照片（album.js 算今天放哪一張、albumview.js 畫）
  var album = root.DaybookAlbumView({ h: h, add: add, icon: icon, tap: tap, toast: toast, openDialog: openDialog, closeDialog: closeDialog, confirmBox: confirmBox, pickRow: pickRow, state: state,
                                      isGem: isGem, words: function () { return W; }, shared: function () { return S.mode === "pc" ? !!(S.info && S.info.phoneOn) : Y.on && Y.paired; },
                                      busy: function () { return composingNow || !!$layer.firstChild || !!editor || !!litEdit || writingPlan(); }, applyTheme: applyTheme, barColour: barColour, render: function (keep) { if (!composingNow) render(keep); } });
  /** 手機狀態列的顏色：照片在最上面時跟著照片，不然是頁面的底色。 */
  function barColour() {
    var meta = doc.querySelector('meta[name="theme-color"]'), v = album.top() || root.getComputedStyle(doc.documentElement).getPropertyValue("--top").trim() || "#ffffff";
    if (meta && meta.getAttribute("content") !== v) meta.setAttribute("content", v);
    if (doc.documentElement.style.getPropertyValue("--pic-top") !== v) doc.documentElement.style.setProperty("--pic-top", v);      // iOS 26 不看 theme-color，看整頁最底下的顏色
  }

  function importFile(file) {
    var reader = new root.FileReader();
    reader.onload = function () {
      S.importText(String(reader.result || "")).then(function (r) {
        toast(r.added ? "匯入完成：新增或更新 " + r.added + " 項" + (r.skipped ? "，" + r.skipped + " 項看不懂略過" : "") + (r.files ? "，附檔 " + r.files + " 個" : "") : r.files ? "匯入完成：附檔 " + r.files + " 個都在，其他的這台裝置已經有了" : "匯入完成：這個檔裡的內容這台裝置都已經有了");
        if (r.bad.length) openDialog("有 " + r.bad.length + " 個附檔沒有放進來", function (dlg) {
          add(dlg, [h("p", { class: "say", text: "日誌和記事都匯入了，這幾個檔放不進來，可能是空間不夠。清出空間後再匯入一次就好。" }), h("div", { class: "left-out" }, h("ul", null, r.bad.map(function (n) { return h("li", null, h("b", { text: n })); }))),
            h("div", { class: "acts" }, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "知道了", onclick: closeDialog }))]);
        });
      }).catch(function (e) {
        openDialog("沒有匯入", function (dlg) {
          add(dlg, h("p", { class: "say", text: e && e.message ? e.message : "這個檔讀不出來。" }));
          add(dlg, h("div", { class: "acts" }, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "知道了", onclick: closeDialog })));
        });
      });
    };
    reader.onerror = function () { toast("這個檔讀不出來"); };
    reader.readAsText(file);
  }

  function mb(n) { return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB"; }

  function photoSpace() {                                      // 電腦：照片佔多少、哪些沒有人用
    var box = h("div", { class: "set", id: "photo-space" }, h("h2", { text: "照片" })), body = h("div");
    function paint(d) {
      body.textContent = "";
      var loose = d.loose || [], keep = {}, sum = 0;
      loose.forEach(function (x) { sum += x.bytes; });
      add(body, h("p", { text: d.count ? "一共 " + d.count + " 張，佔 " + mb(d.bytes) + "。" : "還沒有照片。" }));
      if (!loose.length) return;
      var open = false, list = h("div", { class: "thumbs" }), del = h("button", { class: "btn danger", type: "button" }), more = h("div", { hidden: true });
      function chosen() { return loose.filter(function (x) { return !keep[x.id]; }); }
      function name() { var c = chosen(); del.textContent = "刪掉這 " + c.length + " 張"; del.disabled = !c.length; }
      var fold = tap(h("div", { class: "row fold tap plain", "aria-expanded": "false" }, h("div", { class: "body", text: loose.length + " 張沒有日誌、記事在用，佔 " + mb(sum) + "。看看是哪些" })), function () {
        open = !open; more.hidden = !open; fold.setAttribute("aria-expanded", open ? "true" : "false");
        if (open && !list.firstChild) loose.slice(0, 200).forEach(function (x) {
          var t = thumb(x.id, x.day + " 的照片", function () { if (keep[x.id]) delete keep[x.id]; else keep[x.id] = 1; t.classList.toggle("kept", !!keep[x.id]); t.setAttribute("aria-pressed", keep[x.id] ? "false" : "true"); name(); });
          t.setAttribute("aria-pressed", "true");
          add(list, t);
        });
      });
      del.addEventListener("click", function () {
        var c = chosen();
        confirmBox("刪掉 " + c.length + " 張照片？", "刪了就拿不回來。如果有別台電腦的日誌還沒同步到這裡，先等它同步完再刪。", "刪掉", function () {
          S.pc.dropPhotos(c.map(function (x) { return x.id; })).then(function (r) { toast("刪掉了 " + r.dropped + " 張"); paint(r); }).catch(function () { toast("沒有刪成功"); });
        });
      });
      name();
      add(more, [h("p", { text: "多半是刪掉的日誌留下來的。點一下可以留著那一張。" }), list, h("div", { class: "acts gap" }, del)]);
      add(body, [fold, more]);
    }
    add(box, body);
    S.pc.photos().then(paint).catch(function () { box.hidden = true; });
    return box;
  }

  function fileSpace() {                                       // 電腦：附檔佔多少、哪些沒有人用
    var box = h("div", { class: "set", id: "file-space" }, h("h2", { text: "檔案" })), body = h("div");
    function paint(d) {
      body.textContent = "";
      var loose = d.loose || [], keep = {}, sum = 0;
      loose.forEach(function (x) { sum += x.bytes; });
      add(body, h("p", { text: (d.count ? "放進來 " + d.count + " 個，佔 " + mb(d.bytes) + "。" : "還沒有放檔案。寫日誌、記事時按迴紋針，或直接把檔案拖進來。") + "原檔放在這台電腦的資料夾，不會自動刪；手機要看才會下載，" + F.DAYS + " 天沒打開就從手機拿掉。" }));
      if (!loose.length) return;
      var del = h("button", { class: "btn danger", type: "button" }), more = h("div", { hidden: true }), open = false;
      function chosen() { return loose.filter(function (x) { return !keep[x.id]; }); }
      function name() { var c = chosen(); del.textContent = "刪掉這 " + c.length + " 個"; del.disabled = !c.length; }
      var fold = tap(h("div", { class: "row fold tap plain", "aria-expanded": "false" }, h("div", { class: "body", text: loose.length + " 個沒有日誌、記事在用，佔 " + mb(sum) + "。看看是哪些" })), function () { open = !open; more.hidden = !open; fold.setAttribute("aria-expanded", open ? "true" : "false"); });
      del.addEventListener("click", function () {
        var c = chosen();
        confirmBox("刪掉 " + c.length + " 個檔案？", "刪了就拿不回來。如果有別台電腦的日誌還沒同步到這裡，先等它同步完再刪。", "刪掉", function () {
          S.pc.dropFiles(c.map(function (x) { return x.id; })).then(function (r) { toast("刪掉了 " + r.dropped + " 個"); paint(r); }).catch(function () { toast("沒有刪成功"); });
        });
      });
      name();
      add(more, [h("p", { text: "多半是刪掉的日誌留下來的。點一下可以留著那一個。" }), h("div", { class: "files" }, loose.slice(0, 200).map(function (x) {
        var b = h("button", { class: "file", type: "button", "aria-pressed": "true", onclick: function () { if (keep[x.id]) delete keep[x.id]; else keep[x.id] = 1; b.classList.toggle("kept", !!keep[x.id]); b.setAttribute("aria-pressed", keep[x.id] ? "false" : "true"); name(); } }, icon("clip"), h("span", { class: "t", text: x.n }), h("span", { class: "s", text: mb(x.bytes) + "　" + x.day }));
        return b;
      })), h("div", { class: "acts gap" }, del)]);
      add(body, [fold, more]);
    }
    add(box, body);
    S.pc.files().then(paint).catch(function () { box.hidden = true; });
    return box;
  }

  function phoneSpace() {                                      // 手機：留了多少、現在就清
    var box = h("div", { class: "set", id: "phone-space" }, h("h2", { text: "檔案和照片佔的空間" })), s = F.space(), btn = h("button", { class: "btn", type: "button", text: "現在就清" });
    add(box, h("p", { text: s.files ? "這支手機放了 " + s.files + " 個檔案，佔 " + mb(s.bytes) + (s.pins ? "，其中 " + s.pins + " 個你選了留在手機" : "") + "。" : "這支手機沒有放檔案。" }));
    if (!Y.paired) { add(box, h("p", { text: "沒有和電腦配對：檔案和照片只在這支手機，一個都不會自動刪。備份檔裡有照片；檔案要在匯出時勾「連附檔一起」。" })); return box; }
    add(box, h("p", { text: F.DAYS + " 天沒打開的檔案和照片原圖會自動拿掉，照片留縮圖。拿掉以前會先確認電腦有同一份，電腦的不會動。" }));
    btn.addEventListener("click", function () {
      confirmBox("把看過的都從手機拿掉？", "電腦有原檔的檔案和照片原圖都會從手機拿掉，選了「留在手機」的不動。沒連上電腦的時候，照片只看得到縮圖。", "拿掉", function () {
        F.clean(0, Date.now() + 1000).then(function (n) { toast(n ? "清出 " + mb(n) : "沒有可以拿掉的"); render(true); }, function (e) { toast(e && e.message ? e.message : "沒有清成功，再試一次"); });
      });
    });
    add(box, h("div", { class: "acts" }, btn));
    return box;
  }

  var LOCK = {                                                 // 防火牆鎖（daybook/lock.py）；不是 Windows → 沒有這一行
    on: "Windows 防火牆擋著，連不出去。之後的更新想連也連不到。",
    off: "本來就不會連。想讓 Windows 直接擋住，到 Daybook 的資料夾雙擊「設定防火牆.bat」，只要做一次。",
    broken: "設定過防火牆，但現在沒有擋住。先關掉 Daybook 再重新打開；還是這樣的話，到 Daybook 的資料夾再雙擊一次「設定防火牆.bat」。"
  };
  var PLACE = {                                                // 資料夾放的地方，別人可能看得到（paths.place）
    sync: "這個資料夾會同步：看得到這個同步空間的人（一起用的人、管理的人），也打得開你的日誌。",
    net: "這是網路上的資料夾：有這個資料夾權限的人，也打得開你的日誌。",
    open: "這個位置不在你的 Windows 帳號資料夾裡：用這台電腦其他帳號的人可能打得開。放回預設位置就只有你的帳號看得到。"
  };

  /** 誰看得到我的資料：照這台裝置現在的設定寫，不寫做不到的保證。 */
  function whoSees() {
    var box = h("div", { class: "set", id: "who-sees" }, h("h2", { text: "誰看得到我的資料" })), info = S.info || {}, pc = S.mode === "pc", body = h("div", { hidden: true }), open = false;
    function say(b, t) { return h("li", null, h("b", { text: b }), "　" + t); }
    add(body, h("ul", { class: "who" },
      say("Daybook 的作者、別的使用者", "看不到。沒有帳號、沒有伺服器，內容不會傳給我們。"),
      say("Yeep Hub 和它的 AI 連線", pc ? "看不到內容。卡片上只有今天幾項待辦這種數字，AI 連這個數字都拿不到。" : "碰不到這支手機。"),
      say(pc ? "拿得到這台電腦的人" : "拿得到這支手機的人", pc ? "用你的 Windows 帳號就打得開，內容沒有加密。離開座位按 Windows 鍵＋L 鎖起來。" : "手機解鎖就看得到。手機密碼不要好猜，自動鎖定設短一點。"),
      LOCK[info.lock] ? h("li", { id: "lock-say" }, h("b", { text: "Daybook 自己往外連" }), "　" + LOCK[info.lock]) : null,
      say("AI 程式", pc ? "你讓它讀這台電腦的檔案、看你的螢幕，它就可能看得到。不要把上面那個資料夾連給它，用 AI 操作電腦時先關掉 Daybook。" : "你把畫面截圖、匯出的檔案傳給它，它才看得到。"),
      talOn() ? say("你自己的 Tallomi", "兩邊只互相看得到行程的名稱、日期和時間（幾點到幾點；會重複的，今天起 400 天內的每一次）；日誌、待辦、記事本不會過去，Tallomi 的金額也不會過來。要關掉：Tallomi 的設定 → 同步 → Daybook。") : null,
      say("匯出的備份檔、網頁檔、簡報", "沒有加密，拿到檔案的人就打得開。"),
      say("不想用了，全部刪掉", pc ? "先關掉手機同步，再刪上面那個資料夾裡的 daybook-….jsonl、photos、files，和 %LOCALAPPDATA%\\Daybook（備份、照片、設定；Mac 在 ~/Library/Application Support/Daybook）、程式資料夾。手機上的要另外刪。"
        : "要留的先匯出備份檔。從主畫面刪掉 Daybook 的圖示，再到瀏覽器的網站資料刪掉這個網址。電腦上的那一份要到電腦刪。")));
    var fold = tap(h("div", { class: "row fold tap plain", "aria-expanded": "false" }, h("div", { class: "body" }, "看是哪些人、怎麼預防", icon("down"))), function () { open = !open; body.hidden = !open; fold.setAttribute("aria-expanded", open ? "true" : "false"); });
    add(box, [fold, body]);
    return box;
  }

  function viewSettings() {
    var head = h("header", { class: "sheet-head" }, h("div", { class: "head-main" }, h("h1", { class: "title", text: "設定" })));
    dress(head, function () { return X.twist(420, 150); }, "兩層格子轉一點角度，就有新的花紋。");
    var box = h("div"), index = h("nav", { class: "set-index", "aria-label": "設定的目錄" });

    function look(key) { return function (v) { S.setPref(key, v); applyTheme(); }; }
    add(box, h("div", { class: "set" }, h("h2", { text: "你用它記什麼" }), h("p", { text: "只換畫面上用的字、例子和範本，寫過的東西不會變。" }),
      pickRow("", V.USES.map(function (u) { return [u[0], u[1]]; }), use(), function (v) { S.setPref("use", v); render(true); })));
    add(box, h("div", { class: "set" }, h("h2", { text: "外觀" }), setsRow(),
      pickRow("深淺", [["auto", "跟著系統"], ["light", "淺色"], ["dark", "深色"]], S.getPref("theme", "auto"), look("theme")),
      h("div", { class: "pick-row" }, h("span", { class: "lab", text: "風格" }), looksRow()),
      pickRow("顏色", (album.has() ? [["pic", "跟著照片"]] : []).concat(TONES), album.has() && S.getPref("tone", "") === "pic" ? "pic" : pick(TONES, S.getPref("tone", "")), look("tone"), "tone"),
      pickRow("頁首的晶體（照你自己的紀錄長出來，只在這台裝置上算）", [["", "有"], ["0", "沒有"]], S.getPref("art", ""), function (v) { S.setPref("art", v); render(true); }),
      pickRow("按鈕質感", GLOSS, pick(GLOSS, S.getPref("gloss", "")), look("gloss")),
      T.phone() ? pickRow("下面的選單", BARS, pick(BARS, S.getPref("bar", "")), look("bar")) : null,
      T.coarse() ? pickRow("字級", SIZES, S.getPref("text", "m"), function (v) { S.setPref("text", v); applySize(); }) : null));
    add(box, album.row());
    add(box, partsBox());

    if (S.mode === "pc") {
      var info = S.info || {};
      add(box, h("div", { class: "set" }, h("h2", { text: "資料放在這台電腦的哪裡" }),
        h("p", { text: "待辦、日誌、記事本都存在下面這個資料夾，不會上傳。把它換到 Synology Drive 這類同步資料夾，家裡和實驗室的電腦就會看到同一份。" }),
        h("p", { class: "path", text: info.dataDir || "" }),
        PLACE[info.place] ? h("p", { class: "due-say", text: PLACE[info.place] }) : null,
        h("div", { class: "acts" },
          h("button", { class: "btn", type: "button", text: "打開資料夾", onclick: function () { S.pc.openFolder().catch(function () { toast("打不開資料夾"); }); } }),
          h("button", { class: "btn", type: "button", text: "換資料夾…", onclick: function () {
            toast("請在跳出來的視窗選資料夾");
            S.pc.pickFolder().then(function (r) {
              if (r.changed) { toast("已換到新的資料夾，原本的資料都帶過去了"); S.refresh().then(function () { render(true); }); }
              else if (r.error) toast(r.error);
            }).catch(function () { toast("沒有換成功"); });
          } }),
          info.dataDirIsDefault ? null : h("button", { class: "btn", type: "button", text: "放回預設位置", onclick: function () {
            S.pc.resetFolder().then(function (r) { if (r.changed) { toast("已放回預設位置"); S.refresh().then(function () { render(true); }); } else if (r.error) toast(r.error); })
              .catch(function () { toast("沒有換成功"); });
          } }))));
      if (info.canStay) {
        add(box, h("div", { class: "set" }, h("h2", { text: "提醒" }),
          h("p", { text: "待辦可以設提醒時間（點那一項 → 提醒）。" + (info.stay ? "Daybook 會留在右下角的小圖示裡，到時間跳 Windows 通知。" : "現在只有視窗開著的時候會說。") }),
          pickRow("關掉視窗以後", [["0", "整個結束"], ["1", "留在右下角，到時間提醒"]], info.background ? "1" : "0", function (v) {
            S.pc.background(v === "1").then(function () { render(true); }).catch(function () { toast("沒有設定成功"); });
          }), info.background || !info.stay ? null : h("p", { text: "手機同步開著，所以現在一定會留在背景。" })));
      }
      add(box, pcSyncBox());
      if (info.phoneUrl) {
        add(box, h("div", { class: "set", id: "phone-alone" }, h("h2", { text: "手機單獨用（不同步）" }),
          h("div", { class: "qr-row" }, qr(info.phoneUrl), h("div", null,
            h("p", { text: "不想裝 Tailscale、或給別人用：用手機的相機掃這個 QR code，在 Safari（iPhone）或 Chrome（Android）打開，再加到主畫面。" }),
            h("p", { class: "path", text: info.phoneUrl }),
            h("p", { text: "這樣打開的手機版，資料和這台電腦是分開的，用下面的備份檔互傳。" }),
            h("button", { class: "btn", type: "button", text: "複製網址", onclick: function () { copy(info.phoneUrl, "已複製手機版的網址"); } })))));
      }
    } else {
      if (Y.on) { if (Y.paired) add(box, phoneSyncBox()); else box.insertBefore(phoneSyncBox(), box.firstChild); }
      var standalone = where() === "app";
      var keep = h("p", { text: "" });
      S.persisted().then(function (ok) {
        if (ok === true) keep.textContent = "這個瀏覽器已經答應不會自己清掉這些資料。";
        else if (ok === false && !standalone) keep.textContent = "還沒加到主畫面時，瀏覽器太久沒開可能會自己清掉資料。重要的內容請定期匯出備份。";
      });
      add(box, h("div", { class: "set" }, h("h2", { text: "資料放在這台裝置" }),
        h("p", { text: "待辦、日誌、記事本都存在這台裝置的瀏覽器裡。沒有帳號，" + (Y.on ? "只會和你自己那台電腦同步，不經過別人的伺服器。" : "不會上傳到任何地方，別人的裝置看不到。") }), keep,
        standalone ? null : h("div", null,
          h("p", { text: "加到主畫面以後像 App 一樣打開，沒有網路也能用：" }),
          h("ol", null, h("li", { text: "iPhone：用 Safari 打開這一頁，按下面中間的「分享」，選「加入主畫面」。" }),
            h("li", { text: "Android：按瀏覽器右上角的選單，選「安裝應用程式」或「加到主畫面」。" })))));
    }

    add(box, whoSees());
    if (S.mode === "pc") add(box, [photoSpace(), fileSpace()]); else if (!S.demo) add(box, phoneSpace());
    var fileInput = h("input", { type: "file", accept: ".json,application/json", hidden: true, "aria-label": "選備份檔" });
    fileInput.addEventListener("change", function () { if (fileInput.files && fileInput.files[0]) importFile(fileInput.files[0]); fileInput.value = ""; });
    var day = S.today();
    var last = S.getPref("exported", ""), due = backupDue();
    add(box, h("div", { class: "set", id: "backup" }, h("h2", { text: "備份，和搬到另一台裝置" }),
      due ? h("p", { class: "due-say", text: (last ? "已經 " : "開始用以來 ") + due + " 天沒有匯出備份了。資料只在這支手機裡，匯出一份比較安心。" })
        : last && S.mode === "pwa" ? h("p", { text: "上次匯出：" + C.fmtRel(last, day) }) : null,
      h("p", { text: "匯出的備份檔有全部的內容，照片也在裡面；附的檔案平常只有檔名，匯出時可以勾「連附檔一起」。在另一台裝置按「匯入備份檔」會合併進去：兩邊都有的留比較新的那一版，不會蓋掉另一邊多出來的。" }),
      h("div", { class: "acts" },
        h("button", { class: "btn primary", type: "button", text: "匯出備份檔", onclick: exportBackup }),
        h("button", { class: "btn", type: "button", text: "匯入備份檔", onclick: function () { fileInput.click(); } }),
        h("button", { class: "btn", type: "button", text: "匯出成 Markdown", onclick: function () { giveFile("daybook-" + day + ".md", C.toMarkdown(S.items()), "text/markdown"); } }),
        fileInput),
      S.mode === "pwa" ? pickRow("太久沒備份時提醒", [["14", "兩週"], ["30", "一個月"], ["0", "不用"]], S.getPref("remind", "14"), function (v) { S.setPref("remind", v); }) : null));

    var ver = (S.mode === "pc" && S.info && S.info.version) || root.DAYBOOK_VERSION || "";
    add(box, h("div", { class: "set" }, h("h2", { text: "關於" }),
      h("p", { text: "Daybook v" + ver + (S.mode === "pc" ? "（電腦版）" : "（手機／瀏覽器版）") }),
      h("p", { text: "這個程式不會連到任何人的伺服器：沒有帳號、沒有統計、沒有廣告。每個人的 Daybook 都是各自獨立的；手機同步只連你自己的電腦。" }),
      S.mode === "pc" ? h("p", { text: "更新：從 Yeep Hub 更新，或重新下載。手機版在有網路時會自己換成新版。" }) : null,
      h("div", { class: "acts" }, h("button", { class: "btn", type: "button", text: "這版有哪些新功能", onclick: openNews }))));
    if (!T.coarse()) {
      add(box, h("div", { class: "set" }, h("h2", { text: "鍵盤快捷鍵" }), h("dl", { class: "keys" },
        [["Ctrl K", "找東西、跳到某一天"], ["N", "新的待辦"], ["J", "新的日誌"], ["E", "新的行程"], ["T", "回到今天"], ["← →", "前一天、後一天"], ["1 – 6", "左邊選單，由上往下"], ["Ctrl Enter", "小視窗裡直接存檔"], ["Ctrl ＋ －", "放大、縮小"]].map(function (k) {
          return h("div", null, h("dt", { text: k[0] }), h("dd", { text: k[1] }));
        }))));
    }
    // 目錄（v0.55.0）：照實際有的區塊排，點了直接到
    var SHORT = { "你用它記什麼": "用途", "「今天」要看哪幾塊": "今天那一頁", "資料放在這台裝置": "資料放哪", "資料放在這台電腦的哪裡": "資料放哪", "手機單獨用（不同步）": "手機單獨用", "檔案和照片佔的空間": "空間", "誰看得到我的資料": "誰看得到", "備份，和搬到另一台裝置": "備份", "鍵盤快捷鍵": "快捷鍵" };
    [].forEach.call(box.children, function (el) {
      var t = el.querySelector("h2");
      if (!t) return;
      add(index, h("button", { class: "chip", type: "button", text: SHORT[t.textContent] || t.textContent, onclick: function () {
        t.setAttribute("tabindex", "-1");
        el.scrollIntoView({ block: "start", behavior: T.still() ? "auto" : "smooth" });
        t.focus({ preventScroll: true });
      } }));
    });
    box.insertBefore(index, box.firstChild);
    return h("section", { class: "sheet" }, head, box);
  }

  // ------------------------------------------------------------ 畫出來
  // ------------------------------------------------------------ 文獻（v0.22.0）：一篇一頁、分三遍讀；PDF 的字在這台裝置上讀（paper.js），挑句子給人勾
  var FACETS = C.LIT_FACETS;                                                     // 挑句子的種類（core.js：同一句只出現一次，排前面的先拿）
  var litPass = {}, litEdit = null, cardNext = null;                             // 每一篇現在看第幾遍（只在這次打開）；litEdit：正在打字的那一篇（存檔時不重畫，游標才不會跑掉）
  /** 作者很多時畫面上只寫前三位（完整的在「改資料」、BibTeX、存出去的檔裡）。 */
  function whoShort(a) { var l = String(a || "").split(/\s*,\s*/).filter(Boolean); return l.length > 4 ? l.slice(0, 3).join(", ") + " 等 " + l.length + " 位" : l.join(", "); }
  function litName(f) { return (W.lit.fields && W.lit.fields[f.id]) || f.head; }
  function cut(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

  /** 改一篇：先讀現在存的那一版再改（別台剛改的別格不會被蓋掉）。 */
  function litPut(id, change) {
    var cur = S.map[id];
    if (!cur || cur.x) return null;
    var d = C.litRead(cur);
    change(d);
    var next = C.edit(cur, { title: String(d.title || "").slice(0, C.MAX.title), text: C.litWrite(d) }, S.ctx());
    if (!next || (next.title === cur.title && next.text === cur.text)) return cur;
    save([next]);
    return next;
  }
  function litFlush() {
    if (!litEdit) return;
    root.clearTimeout(litEdit.timer);
    litEdit.timer = 0;
    if (!litEdit.dirty) return;
    litEdit.dirty = false;
    var vals = litEdit.vals;
    litPut(litEdit.id, function (d) { for (var k in vals) d.fields[k] = vals[k]; });
    litEdit.vals = {};
    if (litEdit.say) litEdit.say("已儲存");
  }

  function litBy() {
    var b = state.lby || S.getPref("litby", "recent");
    return C.LIT_BY.some(function (x) { return x[0] === b; }) ? b : "recent";
  }

  function litRow(p, by) {
    var d = C.litRead(p), gist = C.plain(d.fields.gist || "").trim().split("\n")[0];
    var who = d.authors ? cut(d.authors.split(/,| and /)[0].trim(), 24) + (/,| and /.test(d.authors) ? " 等" : "") : "";
    var row = h("div", { class: "row page lit tap", "data-id": p.id },
      h("div", { class: "gut" }, h("span", { class: "cube", title: C.LIT_STATUS[d.status] || "還沒讀" }, crystal(X.cube(d.status), 24, 24))),
      h("div", { class: "body" }, h("div", { class: "title-line" }, solid(d.title || "（沒有標題）")),
        gist ? h("div", { class: "excerpt", text: cut(gist, 160) }) : null,
        h("div", { class: "meta" }, h("span", { class: "kind", "data-status": String(d.status), text: C.LIT_STATUS[d.status] || "還沒讀" }),
          C.litCats(d.cat).map(function (c) { return h("span", { class: "cat", text: c }); }),
          [who, cut(d.journal, 40), d.year].filter(Boolean).map(function (t) { return h("span", { text: t }); }),
          by === "added" && p.c ? h("span", { text: C.ymd(new Date(p.c)).slice(5).replace("-", "/") + " 加入" }) : null,
          p.files ? h("span", { text: "PDF" }) : null, (p.tags || []).slice(0, 4).map(function (t) { return h("span", { class: "tag", text: "#" + t }); }))));
    return tap(row, function () { go("#/lit/" + p.id); });
  }

  /** 一組的標題：點整列收起／展開；右邊「統整」把這一組寫的重點排在一起。 */
  function litGroup(g, key, open) {
    var btn = h("button", { class: "btn small", type: "button", text: "統整", "data-digest": g.key, "aria-label": "統整「" + g.name + "」的 " + g.items.length + " " + W.lit.unit,
      onclick: function (e) { e.stopPropagation(); openLitDigest(g.name, g.items); } });
    var row = h("div", { class: "row fold tap lit-group", "aria-expanded": open ? "true" : "false", "data-group": g.key },
      h("div", { class: "gut" }, icon(open ? "up" : "down")),
      h("div", { class: "body" }, h("span", { class: "g-name", text: g.name }), h("span", { class: "count", text: g.items.length + " " + W.lit.unit }), h("span", { class: "grow" }), btn));
    return tap(row, function () { state.fold[key] = !open; render(true); });
  }

  function viewLit() {
    if (state.litId) return viewPaper();
    litEdit = null;
    var all = C.lits(S.items(), ""), counts = [0, 0, 0, 0];
    all.forEach(function (p) { counts[C.litRead(p).status]++; });
    var list = C.lits(S.items(), state.lq || ""), by = litBy(), groups = C.litArrange(list, by, !!state.lrev);
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, h("h1", { class: "title", text: W.lit.name }), h("p", { class: "subtitle", text: all.length ? "一共 " + all.length + " " + W.lit.unit + "・精讀 " + counts[3] : W.lit.say })),
      all.length ? h("div", { class: "head-tools" }, h("button", { class: "btn primary", type: "button", text: "加入", "aria-label": "加入一" + W.lit.unit, onclick: openLitAdd })) : null);
    dress(head, function () {
      return X.spots(all.slice().sort(function (a, b) { return b.u - a.u; }).map(function (p) { var d = C.litRead(p); return { id: p.id, s: d.status, to: C.litLinks(d).map(function (l) { return l.id; }) }; }), 420, 150);
    }, "一點一" + W.lit.unit + "，越亮讀得越深；連起來的是你標了關聯的。");
    var rows = h("div", { class: "rows" });
    if (!all.length) { add(rows, blank("lit", "還沒有" + W.lit.name, W.lit.blank, "加入第一" + W.lit.unit, openLitAdd)); add(rows, endRow()); return h("section", { class: "sheet" }, head, rows); }
    var q = h("input", { class: "line-input", type: "search", "data-keep": "lit-q", placeholder: "找標題、作者、類別、寫的字、#標籤", "aria-label": "搜尋" + W.lit.name, value: state.lq || "" }), qTimer = 0;
    q.addEventListener("input", function () { state.lq = q.value; root.clearTimeout(qTimer); qTimer = root.setTimeout(function () { render(true); }, 180); });
    add(rows, h("div", { class: "row add" }, h("div", { class: "gut" }, icon("search")), h("div", { class: "body" }, q)));
    // 整理方式：再按一次同一個就倒過來排
    add(rows, h("div", { class: "row lit-by" }, h("div", { class: "gut" }), h("div", { class: "body" }, oneRow(h("div", { class: "chips strip", role: "group", "aria-label": "整理方式" },
      h("span", { class: "by-label", text: "整理" }), C.LIT_BY.map(function (t) {
        var on = by === t[0];
        return h("button", { class: "chip", type: "button", "data-by": t[0], "aria-pressed": on ? "true" : "false", text: t[1] + (on ? (state.lrev ? " ↑" : " ↓") : ""), "aria-label": "照" + t[1] + "整理" + (on ? "（再按一次倒過來排）" : ""),
          onclick: function () { if (on) state.lrev = !state.lrev; else { state.lby = t[0]; state.lrev = false; S.setPref("litby", t[0]); } state.ln = 0; render(true); } });
      })), "lit"))));
    var most = state.ln || 60, left = most, hidden = 0;
    groups.forEach(function (g) {
      var key = "lit:" + by + ":" + g.key, open = !g.name || state.fold[key] !== false;
      if (left <= 0) { hidden += g.items.length; return; }
      if (g.name) add(rows, litGroup(g, key, open));
      if (!open) return;
      g.items.slice(0, left).forEach(function (p) { add(rows, litRow(p, by)); });
      hidden += Math.max(0, g.items.length - left);
      left -= g.items.length;
    });
    if (hidden > 0) add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("button", { class: "btn small", type: "button", text: "再看 " + Math.min(60, hidden) + " " + W.lit.unit, onclick: function () { state.ln = most + 60; render(true); } }))));
    if (!list.length) add(rows, hint("沒有符合的。"));
    add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "acts" },      // 放在最下面：上面留給清單
      by === "cat" && C.litKnown(S.items()).length ? h("button", { class: "btn small", type: "button", "data-recat": "1", text: "改類別的名字、合併", onclick: function () { openLitCats(); } }) : null,
      list.length ? h("button", { class: "btn small", type: "button", "data-bib-all": "1", text: "這 " + list.length + " " + W.lit.unit + "存成 BibTeX", onclick: function () { giveBib(state.lq ? "找到的" : "全部", list); } }) : null))));
    add(rows, endRow());
    return h("section", { class: "sheet" }, head, rows);
  }

  /** 改回去：只改回「之後沒有再動過」的那幾篇。 */
  function litUndo(pairs) {
    var back = [];
    pairs.forEach(function (x) { var cur = S.map[x.after.id]; if (cur && !cur.x && cur.text === x.after.text) { var n = C.edit(cur, { title: x.before.title, text: x.before.text }, S.ctx()); if (n) back.push(n); } });
    litEdit = null;
    if (back.length) save(back);
    render(true);
    toast(back.length === pairs.length ? "復原了" : back.length ? "復原了 " + back.length + " " + W.lit.unit + "；其他的後來又改過，沒有動" : "後來又改過了，沒有復原");
  }

  /** 統整：把一組每一篇寫的重點排在一起（照抄寫的字，不是另外產生的摘要）。可以選要哪幾格、複製成文字或表格、存成 CSV。 */
  function openLitDigest(name, list) {
    var opened = openDialog("統整：" + name, function (dlg) {
      dlg.classList.add("card-dlg");
      var names = {}, all = C.LIT.map(function (f) { return f.id; }), saved = S.getPref("litcols", "").split(",").filter(function (k) { return all.indexOf(k) >= 0; });
      var keys = saved.length ? saved : C.LIT_COLS.slice(), cols = h("div", { class: "chips", role: "group", "aria-label": "要排哪幾格" }), body = h("div", { class: "digest" });
      C.LIT.forEach(function (f) { names[f.id] = litName(f); });
      function order() { return all.filter(function (k) { return keys.indexOf(k) >= 0; }); }
      function draw() {
        cols.textContent = ""; body.textContent = "";
        C.LIT.forEach(function (f) {
          var on = keys.indexOf(f.id) >= 0;
          add(cols, h("button", { class: "chip", type: "button", "data-col": f.id, "aria-pressed": on ? "true" : "false", text: names[f.id], onclick: function () {
            if (on) { if (keys.length < 2) { toast("至少留一格"); return; } keys = keys.filter(function (k) { return k !== f.id; }); } else keys.push(f.id);
            S.setPref("litcols", order().join(","));
            draw();
          } }));
        });
        list.forEach(function (p) {
          var d = C.litRead(p), any = false;
          var box = h("div", { class: "digest-item tap", "data-id": p.id }, h("div", { class: "title-line", text: d.title || "（沒有標題）" }),
            h("div", { class: "meta" }, h("span", { class: "kind", "data-status": String(d.status), text: C.LIT_STATUS[d.status] || "還沒讀" }), [cut(d.journal, 40), d.year].filter(Boolean).map(function (t) { return h("span", { text: t }); })),
            order().map(function (k) {
              var t = String(d.fields[k] || "").trim();
              if (!t) return null;
              any = true;
              return h("div", { class: "dg" }, h("div", { class: "lit-label", text: names[k] }), h("div", { class: "lit-text", text: cut(t, 500) }));
            }));
          if (!any) add(box, h("p", { class: "say small", text: "這幾格還沒寫。" }));
          add(body, tap(box, function () { closeDialog(); go("#/lit/" + p.id); }));
        });
      }
      draw();
      add(dlg, [h("p", { class: "say small", text: "這一組 " + list.length + " " + W.lit.unit + "，把每一" + W.lit.unit + "你寫的字排在一起（照抄，不是另外寫的摘要）。要排哪幾格：" }), cols, body,
        h("div", { class: "acts" }, h("button", { class: "btn", type: "button", text: "關掉", onclick: closeDialog }), h("span", { class: "grow" }),
          h("button", { class: "btn", type: "button", "data-csv": "1", text: "存成表格（CSV）", onclick: function () { giveFile(W.lit.name + "-" + name.replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40) + ".csv", C.litCsv(C.litTable(list, names, order())), "text/csv", function () {}); } }),
          h("button", { class: "btn", type: "button", "data-bib": "1", text: "存成 BibTeX", onclick: function () { giveBib(name, list); } }),
          h("button", { class: "btn", type: "button", "data-md": "1", text: "複製成表格", onclick: function () { copy(C.litMd(C.litTable(list, names, order())), "複製好了（Markdown 表格）"); } }),
          h("button", { class: "btn primary", type: "button", "data-copy": "1", text: "複製成文字", onclick: function () { copy(C.litDigest(list, name, names, order()), "複製好了，可以貼到別的地方"); } }))]);
    });
    opened.scrollTop = 0;                                                          // 按鈕在最下面：打開時要從最上面看起
  }

  /** 類別改名、合併：改成另一個已經有的名字就是併過去。改完可以復原。 */
  function openLitCats() {
    openDialog("改類別的名字、合併", function (dlg) {
      var known = C.litKnown(S.items());
      add(dlg, h("p", { class: "say small", text: "點一個類別來改。改成另一個已經有的名字，兩類就併在一起。" }));
      known.forEach(function (k) {
        add(dlg, tap(h("div", { class: "digest-item tap", "data-recat-name": k.name }, h("span", { class: "title-line", text: k.name }), h("span", { class: "say small", text: "　" + k.n + " " + W.lit.unit })), function () { openLitRecat(k, known); }));
      });
      add(dlg, h("div", { class: "acts" }, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "關掉", onclick: closeDialog })));
    });
  }
  function openLitRecat(k, known) {
    openDialog("改「" + k.name + "」", function (dlg, api) {
      var input = h("input", { class: "box-input", type: "text", "data-first": true, "data-recat-to": "1", value: k.name, "aria-label": "新的名字" }), say = h("p", { class: "say small", role: "status" });
      var others = known.filter(function (x) { return x.name !== k.name; });
      function to() { return C.litCats(input.value)[0] || ""; }
      function read() {
        var t = to(), hit = others.filter(function (x) { return x.name.toLowerCase() === t.toLowerCase(); })[0];
        say.textContent = !t ? "空白 = 把這個類別從 " + k.n + " " + W.lit.unit + "拿掉。" : hit ? "「" + hit.name + "」已經有了：這 " + k.n + " " + W.lit.unit + "會併過去。" : t === k.name ? "" : k.n + " " + W.lit.unit + "會一起改。";
      }
      input.addEventListener("input", function () { api.dirty(); read(); });
      function done() {
        var t = to(), pairs = t === k.name ? [] : C.litRecat(S.items(), k.name, t, S.ctx());
        closeDialog();
        if (!pairs.length) return;
        litEdit = null;
        save(pairs.map(function (x) { return x.after; }));
        render(true);
        toast((t ? "「" + k.name + "」改成「" + t + "」" : "拿掉「" + k.name + "」") + "：" + pairs.length + " " + W.lit.unit, "復原", function () { litUndo(pairs); }, 9000);
      }
      input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); done(); } });
      read();
      add(dlg, [input, say, others.length ? h("div", { class: "chips" }, h("span", { class: "by-label", text: "併到" }), others.slice(0, 12).map(function (x) {
        return h("button", { class: "chip", type: "button", "data-merge": x.name, text: x.name, onclick: function () { input.value = x.name; api.dirty(); read(); } });
      })) : null,
        h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "存起來", onclick: done }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
    });
  }

  function litAddMany(list, files) {
    var made = [], dup = [];
    list.forEach(function (f) {
      if (!String(f.title || "").trim()) return;
      var id = C.litId(f), cur = S.map[id];
      if (cur && !cur.x) { dup.push(cur); return; }
      if (made.some(function (m) { return m.id === id; })) return;
      var it = C.makeLit({ title: f.title, authors: f.authors, journal: f.journal, year: f.year, doi: f.doi, arxiv: f.arxiv, status: 0, fields: f.fields || {}, files: files }, S.ctx());
      if (it) made.push(it);
    });
    var work = files && made.length === 1 ? keepAndSave(made[0]) : Promise.resolve(made.length ? save(made) : null);
    return work.then(function () { return { made: made, dup: dup }; });
  }

  function openLitAdd() {
    openDialog("加入" + W.lit.name, function (dlg, api) {
      var ta = h("textarea", { class: "box-input", rows: "5", "data-first": true, "data-lit-cite": "1", placeholder: "貼上 BibTeX、RIS，或一段引用的字（可以一次貼好幾" + W.lit.unit + "）", "aria-label": "引用資料" });
      var say = h("p", { class: "say small", role: "status" }), found = [];
      var pick = h("input", { type: "file", accept: ".pdf,application/pdf", multiple: true, hidden: true, "data-lit-pdf": "1", "aria-label": "選 PDF" });
      var auto = S.getPref("litauto", "1") !== "0", modeSay = h("p", { class: "say small" }), mode = h("div", { class: "chips", role: "group", "aria-label": "選了 PDF 以後怎麼整理" });
      function drawMode() {
        mode.textContent = "";
        [[true, "自動整理"], [false, "我自己整理"]].forEach(function (m) {
          add(mode, h("button", { class: "chip", type: "button", "data-auto": m[0] ? "1" : "0", "aria-pressed": auto === m[0] ? "true" : "false", text: m[1], onclick: function () { auto = m[0]; S.setPref("litauto", auto ? "1" : "0"); drawMode(); } }));
        });
        modeSay.textContent = auto ? "自動整理：把架構、圖說，還有每一種照字面挑的前幾句放進筆記。每句有頁碼、標「自動」，之後都可以改、可以刪。"
          : "我自己整理：跳出架構卡，由你勾要留的句子；什麼都不勾、全部自己寫也可以。";
      }
      var ok = h("button", { class: "btn primary", type: "button", text: "加入", disabled: true, onclick: function () {
        var list = found.length ? found : [{ title: ta.value.trim().split("\n")[0].slice(0, 300) }];
        litAddMany(list).then(function (r) {
          closeDialog();
          var one = r.made.length + r.dup.length === 1 ? (r.made[0] || r.dup[0]) : null;
          if (one) go("#/lit/" + one.id); else render(true);
          toast(r.dup.length ? (r.made.length ? "加入 " + r.made.length + " " + W.lit.unit + "；" : "") + (r.dup.length === 1 ? "「" + cut(r.dup[0].title, 24) + "」已經有了" : r.dup.length + " " + W.lit.unit + "已經有了，沒有重複加") : "加入了 " + r.made.length + " " + W.lit.unit);
        });
      } });
      function read() {
        found = C.citeParse(ta.value);
        ok.disabled = !ta.value.trim();
        say.textContent = !ta.value.trim() ? "" : !found.length ? "看不出來是哪一" + W.lit.unit + "：會用第一行當標題，加入後可以改。"
          : "認得 " + found.length + " " + W.lit.unit + "：" + cut(found[0].title, 48) + (found.length > 1 ? " 等" : "") + (found[0].guess ? "（照字面猜的，加入後可以改）" : "");
      }
      ta.addEventListener("input", function () { api.dirty(); read(); });
      pick.addEventListener("change", function () {
        var files = Array.prototype.slice.call(pick.files || []);
        pick.value = "";
        if (!files.length) return;
        closeDialog();
        if (files.length === 1) litFromPdf(files[0], null, { auto: auto }); else litFromPdfs(files, auto);
      });
      drawMode();
      add(dlg, [h("p", { class: "say", text: "兩種加法：貼引用資料，或選 PDF（可以一次選好幾個；在這台裝置上讀出標題、架構和可能是重點的句子，不連網、不用 AI）。" }), ta, say,
        h("div", { class: "lit-mode" }, h("div", { class: "lit-label", text: "選了 PDF 以後" }), mode, modeSay),
        h("div", { class: "acts" }, ok, h("button", { class: "btn", type: "button", text: "選 PDF", onclick: function () { pick.click(); } }), pick, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
    });
  }

  function isPdf(file) { return /\.pdf$/i.test(file.name) || file.type === "application/pdf"; }

  /** 讀一個 PDF（讀不了也照樣把檔案放進來）→ 放進那一篇（p；沒有就新的一篇）。不動畫面。→ { it, c: 架構卡或 null, why, held, dup }。 */
  function litTake(file, p) {
    return A.readFile(file).then(null, function (e) { return { fail: (e && e.message) || "讀不了這個 PDF 的字" }; }).then(function (r) {
      if (r.paras) lastParas = r.paras;
      var c = r.card || null, held = null, dup = false, supp = false, full = false, why = r.encrypted ? "這個 PDF 上了鎖，讀不了裡面的字" : r.scanned ? "這個 PDF 是掃描的，裡面沒有字可以讀" : r.fail || "";
      try { held = F.hold(file); } catch (e) { toast(e.message); }
      var cur = p ? S.map[p.id] : null, work;
      if (!cur) {
        var f = { title: (c && c.title) || file.name.replace(/\.pdf$/i, ""), authors: (c && c.authors) || "", journal: (c && c.journal) || "", year: (c && c.year) || "", doi: (c && c.doi) || "", arxiv: (c && c.arxiv) || "", status: 0, fields: {} };      // 作者、年份是照字面從 PDF 讀的
        var same = S.map[C.litId(f)], main = c && C.litIsSupp(c) ? C.litMain(S.items(), f) : null;
        if (main) { cur = main; supp = true; }                                // 補充資料：主文已經在這裡 → 附在那一篇底下，不另開一篇（v0.30.0）
        else if (same && !same.x) { cur = same; dup = true; }
        else work = litAddMany([f], held ? [held] : undefined).then(function (res) { return res.made[0] || res.dup[0]; });
      }
      if (cur) {
        full = !!held && F.real(cur.files || []).length >= C.maxFiles(cur.id);
        var next = held && !full ? C.edit(cur, { files: F.real(cur.files || []).concat([held]) }, S.ctx()) : null;
        work = next ? keepAndSave(next).then(function () { return next; }) : Promise.resolve(cur);
      }
      return work.then(function (it) { if (it) litKeepParas(it, r.paras); return { it: it, c: c, why: why, held: held, dup: dup, supp: supp, full: full }; }, function () { return { it: null }; });      // keepAndSave 自己說過原因了
    });
  }

  /** 自動整理：架構、圖說、每一種前幾句放進筆記（原本寫的不動）；標題裡有已經用過的類別就放進那個類別。→ { n, cats } */
  function litAutoFill(id, c) {
    var card = C.litCard(c), out = { n: 0, cats: [], pairs: [] }, before = S.map[id];
    var after = litPut(id, function (d) {
      out.n = C.litFill(d, card, { outline: true, figs: true, terms: true, picks: card.cand.filter(function (x) { return x.auto; }), auto: true });
      if (!C.litCats(d.cat).length) { out.cats = C.litSuggest(d, C.litKnown(S.items()), "").slice(0, 2); if (out.cats.length) d.cat = out.cats.join("、"); }
    });
    if (before && after && after !== before) out.pairs = [{ before: before, after: after }];
    return out;
  }
  function litAutoSay(did) {
    return "自動整理好了" + (did.n ? "：" + did.n + " 句" : "") + (did.cats.length ? "；類別放在「" + did.cats.join("、") + "」（標題裡有這個詞）" : "") + "。標「自動」的是照字面挑的，都可以改。" + (did.who ? "作者、期刊、年份也是照字面讀的，不對按「改資料」。" : "");
  }

  /** 選了一個 PDF：讀字 → 放進那一篇 → 自動整理，或打開架構卡讓人自己勾。 */
  function litFromPdf(file, p, opt) {
    if (!isPdf(file)) { toast("這裡只收 PDF"); return Promise.resolve(); }
    toast("正在讀 PDF 的字…", "", null, 120000);
    return litTake(file, p).then(function (r) {
      hideToast();
      var it = r.it, c = r.c;
      if (!it) return;
      litPass[it.id] = litPass[it.id] || 1;
      if (r.supp) return litSuppDone(it, [litSuppPut(it.id, c)], r.full ? 1 : 0);
      var did = c && opt && opt.auto ? litAutoFill(it.id, c) : null;
      if (did && !r.dup && (c.authors || c.year || c.journal)) did.who = true;
      function then() {
        if (!c) toast(r.why + (r.held ? "；檔案已經放進來了。" : "。"));
        else if (did) toast(litAutoSay(did) + (C.litIsSupp(c) ? "這看起來是補充資料，沒找到主文：這一" + W.lit.unit + "裡可以按「選主文，併過去」。" : ""), did.pairs.length ? "復原" : "", function () { litUndo(did.pairs); }, 9000);
        else { if (r.dup) toast("這一" + W.lit.unit + "已經有了，PDF 放進原來那一頁"); openCard(it.id, c); }
      }
      if (state.litId !== it.id || state.view !== "lit") { cardNext = { id: it.id, run: then }; go("#/lit/" + it.id); }
      else { litEdit = null; render(true); then(); }
    });
  }

  /** 補充資料的圖放進主文那一篇（圖編成 S1、S2，出處是補充資料的頁碼）→ { n, pairs, id } */
  function litSuppPut(id, c) {
    var out = { n: 0, pairs: [], id: id }, before = S.map[id];
    var after = litPut(id, function (d) { out.n = C.litAddSupp(d, C.litSuppFigs(c)); });
    if (before && after && after !== before) out.pairs = [{ before: before, after: after }];
    return out;
  }
  function litSuppDone(it, dids, full) {
    var n = 0, pairs = [];
    dids.forEach(function (x) { n += x.n; pairs = pairs.concat(x.pairs); });
    function then() {
      toast("這是「" + cut(it.title || "", 36) + "」的補充資料：" + (full ? "這一" + W.lit.unit + "已經放滿 " + C.maxFiles(it.id) + " 個檔，PDF 沒有放進來；" : "PDF 放在這一" + W.lit.unit + "底下，沒有另開一" + W.lit.unit + "；") +
        (n ? "加了 " + n + " 張圖的圖說（編號 S 開頭，出處是補充資料的頁碼）。" : "圖說本來就有了，沒有重複放。"), pairs.length ? "拿掉剛加的圖說" : "", function () { litUndo(pairs); }, 10000);
    }
    if (state.litId !== it.id || state.view !== "lit") { cardNext = { id: it.id, run: then }; go("#/lit/" + it.id); }
    else { litEdit = null; render(true); then(); }
  }
  /** 已經放成獨立一篇的補充資料，併到主文那一篇底下：圖、我寫的話、截圖、PDF 都過去；這一篇拿掉（可以復原）。 */
  function litSuppMove(p, picked) {
    litFlush();
    var cur = S.map[p.id], main = cur ? picked || C.litMain(S.items(), C.litRead(cur), cur.id) : null;
    if (!cur) return;
    if (!main || main.x || main.id === cur.id) { openLitPickMain(cur); return; }
    var files = F.real(main.files || []), more = F.real(cur.files || []).filter(function (f) { return !files.some(function (g) { return g.id === f.id; }); });
    if (files.length + more.length > C.maxFiles(main.id)) { toast("主文那一" + W.lit.unit + "放不下：一" + W.lit.unit + "最多 " + C.maxFiles(main.id) + " 個檔，併過去會有 " + (files.length + more.length) + " 個。先拿掉幾張截圖再試。", "", null, 8000); return; }
    confirmBox("併到主文底下？", "這一" + W.lit.unit + "的圖（編號改成 S 開頭）、你寫的字、截圖和 PDF 會放到「" + cut(main.title || "", 40) + "」底下，這一" + W.lit.unit + "拿掉。一個字都不會少；併完畫面下方可以按「復原」。", "併過去", function () {
      var dm = C.litRead(main), got = C.litSuppMerge(dm, C.litRead(cur));
      var next = C.edit(main, { text: C.litWrite(dm), files: files.concat(more) }, S.ctx());
      litEdit = null; delete litParas[main.id];
      saveMany([next, C.remove(cur, S.ctx())], "併好了：" + got.figs + " 張圖" + (got.kept ? "、" + got.kept + " 格筆記" : "") + (more.length ? "、" + more.length + " 個檔" : "") + "放到主文底下");
      go("#/lit/" + main.id);
    });
  }
  /** 找不到主文（標題寫法不一樣、沒有 DOI）：從文獻的清單自己選是哪一篇（v0.32.0）。選了還是會先問一次才併。 */
  function openLitPickMain(cur) {
    openDialog("主文是哪一" + W.lit.unit + "？", function (dlg) {
      dlg.classList.add("card-dlg");
      var q = h("input", { class: "box-input", type: "search", "data-first": true, "data-pick-q": "1", placeholder: "找標題、作者", "aria-label": "找主文" }), list = h("div", { class: "rows pick-main" });
      function paint() {
        var all = C.lits(S.items(), q.value.trim()).filter(function (it) { return it.id !== cur.id; });
        list.textContent = "";
        all.slice(0, 40).forEach(function (it) {
          var d = C.litRead(it);
          add(list, tap(h("div", { class: "row tap", "data-pick-main": it.id }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "link-title", text: d.title || "（沒有標題）" }), h("div", { class: "say small", text: [whoShort(d.authors), d.journal, d.year].filter(Boolean).join("・") }))), function () { closeDialog(); litSuppMove(cur, it); }));
        });
        if (!all.length) add(list, h("p", { class: "say small", text: q.value.trim() ? "找不到。換個字試試。" : "文獻裡還沒有別" + W.lit.unit + "：先把主文放進來。" }));
        else if (all.length > 40) add(list, h("p", { class: "say small", text: "還有 " + (all.length - 40) + " " + W.lit.unit + "：打幾個字縮小範圍。" }));
      }
      q.addEventListener("input", paint);
      add(dlg, [h("p", { class: "say small", text: "「" + cut(cur.title || "", 40) + "」要併到哪一" + W.lit.unit + "底下？選了以後會再問一次才併。" }), q, list, h("div", { class: "acts" }, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
      paint();
    });
  }

  /** 已經放進來的 PDF 再讀一次 → 架構卡（手機上沒有那個檔就先向電腦拿）。 */
  function litAgain(p, f) {
    toast("正在讀 PDF 的字…", "", null, 120000);
    var got = S.demo ? Promise.reject(new Error("示範裡沒有真的檔案")) : S.mode === "pc" ? S.pc.fileGet(f.id) : F.get(F.real([f])[0]);
    return Promise.resolve(got).then(function (blob) { if (!blob) throw new Error("這台裝置上沒有這個檔"); return A.readFile(blob); }).then(function (r) {
      hideToast();
      litKeepParas(S.map[p.id] || p, r.paras);
      if (r.card) { if (state.litId === p.id) openCard(p.id, r.card); }
      else toast(r.encrypted ? "這個 PDF 上了鎖，讀不了裡面的字。" : r.scanned ? "這個 PDF 是掃描的，裡面沒有字可以讀。" : "讀不了這個 PDF 的字。");
    }, function (e) { toast("拿不到這個檔：" + ((e && e.message) || "現在讀不了") + (S.mode === "pc" ? "" : "（要連得到你的電腦）")); });
  }

  /** 一次選好幾個 PDF：一個一個讀；不跳架構卡（自動整理就直接填，自己整理就只放進來）。 */
  function litFromPdfs(files, auto) {
    var skipped = files.length;
    files = files.filter(isPdf).slice(0, 30);
    skipped -= files.length;
    var i = 0, made = 0, dup = 0, sup = 0, bad = [], pairs = [];
    function done() {
      hideToast();
      litEdit = null;
      if (state.view === "lit" && !state.litId) render(true); else go("#/lit");
      toast((made ? "加入 " + made + " " + W.lit.unit : sup ? "沒有另開新的" : "沒有新的") + (dup ? "、" + dup + " " + W.lit.unit + "本來就有（PDF 放進原來那一頁）" : "") + (sup ? "、" + sup + " 份補充資料附在主文底下" : "") + (auto && made + dup > bad.length ? "，自動整理好了" : "") +
        (bad.length ? "；" + bad.length + " 個讀不了字（檔案還是放進來了）：" + cut(bad.join("、"), 60) : "") + (skipped ? "；" + skipped + " 個沒有收（一次最多 30 個 PDF）" : "") + "。", pairs.length ? "復原自動整理" : "", function () { litUndo(pairs); }, 9000);
    }
    function next() {
      if (i >= files.length) return done();
      var f = files[i++];
      toast("正在讀第 " + i + "／" + files.length + " 個 PDF…", "", null, 120000);
      return litTake(f, null).then(function (r) {
        if (!r.it) { bad.push(f.name); return; }
        if (r.supp) { sup++; pairs = pairs.concat(litSuppPut(r.it.id, r.c).pairs); return; }
        if (r.dup) dup++; else made++;
        if (!r.c) bad.push(f.name); else if (auto) pairs = pairs.concat(litAutoFill(r.it.id, r.c).pairs);
      }).then(next, next);
    }
    return next();
  }

  function openCard(id, c) {
    openDialog("架構卡", function (dlg, api) {
      dlg.classList.add("card-dlg");
      var card = C.litCard(c), picks = [], names = {};
      FACETS.forEach(function (fc) { names[fc[0]] = fc[1]; });
      var outline = card.outline ? card.outline.split("\n") : [];
      function keepBox(text, on) { var b = h("input", { type: "checkbox" }); b.checked = on; return { box: b, row: h("label", { class: "cand keep" }, b, h("span", { class: "t" }, h("b", { text: text }))) }; }
      var kOut = keepBox("架構：" + (c.outline.length ? c.outline.length + " 個小標" : outline.length ? "沒有小標，用每段的第一句" : "沒認出來"), outline.length > 0);
      var kFig = keepBox("圖：" + c.figs.length + " 張的圖說，和內文講到它的句子", !!card.figs);
      var kTerm = keepBox("名詞：論文自己解釋的 " + (c.terms || []).length + " 個縮寫", !!card.terms);
      var count = h("span", { class: "say small grow", role: "status" });
      function tally() { var n = picks.filter(function (x) { return x.box.checked; }).length; count.textContent = "勾了 " + n + " 句"; }
      add(dlg, h("p", { class: "say small", text: c.pages + " 頁・" + (c.twoCol ? "雙欄" : "單欄") + "。下面是照字面挑出來的句子，不是讀懂以後的摘要：請當成「先看哪裡」，勾要留的。" + (c.authors ? "作者讀到的是「" + cut(c.authors, 60) + "」（照字面猜的，不對按「改資料」）。" : "") }));
      if (c.abstract) add(dlg, h("details", { class: "abs" }, h("summary", { text: "摘要" }), h("p", { text: cut(c.abstract, 2400) })));
      add(dlg, [kOut.row, outline.length ? h("pre", { class: "outline", text: outline.slice(0, 10).join("\n") + (outline.length > 10 ? "\n…" : "") }) : null, kFig.row, card.terms ? kTerm.row : null]);
      card.cand.forEach(function (x) {
        var box = h("input", { type: "checkbox", "data-facet": x.facet });
        box.addEventListener("change", function () { api.dirty(); tally(); });
        picks.push({ box: box, x: x });
        add(dlg, h("label", { class: "cand" }, box, h("span", { class: "t" }, h("span", { class: "facet", "data-f": x.facet, text: names[x.facet] }), " " + x.text + " ", h("span", { class: "pg", text: "p." + x.p }))));
      });
      if (!picks.length) add(dlg, h("p", { class: "say", text: "沒有挑到像重點的句子（可能是版面比較特別）。架構和圖說還是可以留。" }));
      tally();
      add(dlg, h("div", { class: "acts" }, count,
        picks.length ? h("button", { class: "btn", type: "button", "data-tick": "1", text: "幫我勾", "aria-label": "幫我勾每一種的前幾句", onclick: function () { picks.forEach(function (x) { if (x.x.auto) x.box.checked = true; }); api.dirty(); tally(); } }) : null,
        h("button", { class: "btn", type: "button", text: "先不要", onclick: closeDialog }),
        h("button", { class: "btn primary", type: "button", text: "填進筆記", onclick: function () {
          var n = 0;
          litFlush();
          litPut(id, function (d) {
            n = C.litFill(d, card, { outline: kOut.box.checked, figs: kFig.box.checked, terms: kTerm.box.checked, picks: picks.filter(function (x) { return x.box.checked; }).map(function (x) { return x.x; }) });
          });
          closeDialog();
          litEdit = null;
          render(true);
          toast("填好了" + (n ? "：" + n + " 句" : "") + "。每一句後面有頁碼，可以再改。");
        } })));
    });
  }

  function giveBib(name, list) {
    giveFile(W.lit.name + "-" + String(name).replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40) + ".bib", C.litBib(list), "application/x-bibtex", function () {});
    toast("存成 BibTeX 了：作者、期刊是照字面讀的，用之前請看一次。");
  }

  /** 複製成引用：點一句就複製「句子（作者, 年份, 頁）」。 */
  function openLitQuotes(p) {
    var opened = openDialog("複製成引用", function (dlg) {
      dlg.classList.add("card-dlg");
      var d = C.litRead(S.map[p.id] || p), names = {};
      C.LIT.forEach(function (f) { names[f.id] = litName(f); });
      add(dlg, h("p", { class: "say small", text: "點一句就複製，後面會帶作者、年份和頁碼。作者和年份不對的話，先到「改資料」改。" }));
      C.litQuotes(d).forEach(function (q, i) {
        add(dlg, tap(h("div", { class: "digest-item tap", "data-quote": String(i) }, h("div", { class: "lit-label", text: names[q.field] }), h("div", { class: "lit-text", text: q.cite })), function () { copy(q.cite, "複製好了"); }));
      });
      add(dlg, h("div", { class: "acts" }, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "關掉", onclick: closeDialog })));
    });
    opened.scrollTop = 0;
  }

  /** 標一個關係：選哪一種、選哪一篇。只寫在這一篇；另一篇那邊會自己看得到。 */
  function openLitLink(p) {
    openDialog("和另一" + W.lit.unit + "的關係", function (dlg) {
      var rel = C.LIT_REL[0], q = "", rels = h("div", { class: "chips", role: "group", "aria-label": "哪一種關係" }), box = h("div", { class: "link-list" });
      var input = h("input", { class: "box-input", type: "search", "data-first": true, "data-link-q": "1", placeholder: "找另一" + W.lit.unit + "的標題、作者", "aria-label": "找另一" + W.lit.unit });
      var say = { "支持": "這一" + W.lit.unit + "支持那一" + W.lit.unit + "的結論", "矛盾": "兩" + W.lit.unit + "的結論對不起來", "延伸": "這一" + W.lit.unit + "接著那一" + W.lit.unit + "往下做" }, hint1 = h("p", { class: "say small" });
      function draw() {
        rels.textContent = ""; box.textContent = "";
        C.LIT_REL.forEach(function (r) { add(rels, h("button", { class: "chip", type: "button", "data-rel": r, "aria-pressed": rel === r ? "true" : "false", text: r, onclick: function () { rel = r; draw(); } })); });
        hint1.textContent = say[rel];
        var have = {}, cur = S.map[p.id];
        C.litLinks(C.litRead(cur)).forEach(function (l) { have[l.id] = l.rel; });
        var list = C.lits(S.items(), q).filter(function (x) { return x.id !== p.id; });
        list.slice(0, 30).forEach(function (x) {
          add(box, tap(h("div", { class: "digest-item tap", "data-pick": x.id }, h("span", { class: "title-line", text: x.title || "（沒有標題）" }), have[x.id] ? h("span", { class: "say small", text: "　已經標「" + have[x.id] + "」，點了換成「" + rel + "」" }) : null), function () {
            litPut(p.id, function (d) { C.litLinkSet(d, [{ rel: rel, title: x.title, id: x.id }].concat(C.litLinks(d).filter(function (y) { return y.id !== x.id; }))); });
            closeDialog(); litEdit = null; render(true);
            toast("標好了：" + rel + "「" + cut(x.title, 30) + "」");
          }));
        });
        if (!list.length) add(box, h("p", { class: "say small", text: q ? "沒有符合的。" : "還沒有別的" + W.lit.name + "可以選。" }));
        else if (list.length > 30) add(box, h("p", { class: "say small", text: "還有 " + (list.length - 30) + " " + W.lit.unit + "：打幾個字找。" }));
      }
      var timer = 0;
      input.addEventListener("input", function () { q = input.value; root.clearTimeout(timer); timer = root.setTimeout(draw, 150); });
      draw();
      add(dlg, [rels, hint1, input, box, h("div", { class: "acts" }, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
    });
  }

  // 圖：一張一格（圖說、我的一句話、一張截圖）。存的還是「圖」那一格的字（C.litFigs）。
  var figRaw = {}, figUrls = {};
  function figBlob(f) {
    if (S.demo) return Promise.resolve((F.held[f.id] || {}).blob || null);
    if (S.mode === "pc") return S.pc.fileGet(f.id);
    return F.here(f.id) ? F.local(f.id) : Promise.resolve(null);
  }
  /** 把一張圖放進第 i 格（i 是函式就當場算：第一格還沒有截圖的）。只存、不重畫。→ Promise<放進第幾格，-1 = 沒放> */
  function figPut(p, i, file) {
    if (!file || !/^image\//.test(file.type || "")) return Promise.resolve(-1);
    var cur = S.map[p.id];
    if (!cur || F.real(cur.files || []).length >= C.maxFiles(cur.id)) return Promise.reject(new Error("一" + W.lit.unit + "最多放 " + C.maxFiles(p.id) + " 個檔（PDF 和截圖一起算）"));
    return P.background(file).then(function (blob) {
      var at = typeof i === "function" ? i() : i;
      if (at < 0) return -1;
      return F.keep([F.hold(new root.File([blob], "fig-" + (at + 1) + ".jpg", { type: "image/jpeg" }))]).then(function (got) {
        var now = S.map[p.id], d = C.litRead(now), items = C.litFigs(d.fields.figs || "");
        if (!items[at] || !got[0]) return -1;
        var old = items[at].file;
        items[at].file = got[0].id;
        d.fields.figs = C.litFigsWrite(items);
        save([C.edit(now, { text: C.litWrite(d), files: F.real(now.files || []).filter(function (f) { return f.id !== old && f.id !== got[0].id; }).concat([got[0]]) }, S.ctx())]);
        return at;
      });
    });
  }
  function figAdd(p, i, file) {
    if (!file || !/^image\//.test(file.type || "")) { toast("這裡放圖片（截圖、照片）"); return; }
    litFlush();
    toast("正在放圖…", "", null, 60000);
    figPut(p, i, file).then(function () { hideToast(); litEdit = null; render(true); }, function (e) { litEdit = null; render(true); toast("圖片放不進來：" + ((e && e.message) || "空間不夠")); });
  }
  /** 一次選好幾張：照選的順序，放進還沒有截圖的那幾格。 */
  function figAddMany(p, files) {
    files = files.filter(function (f) { return /^image\//.test(f.type || ""); });
    if (!files.length) { toast("這裡放圖片（截圖、照片）"); return; }
    litFlush();
    var n = 0, left = files.slice();
    function free() { var its = C.litFigs(C.litRead(S.map[p.id]).fields.figs || ""); for (var k = 0; k < its.length; k++) if (!its[k].file) return k; return -1; }
    function next() {
      if (!left.length || free() < 0) return Promise.resolve();
      toast("正在放第 " + (n + 1) + " 張…", "", null, 60000);
      return figPut(p, free, left.shift()).then(function (at) { if (at >= 0) n++; return next(); });
    }
    next().then(null, function (e) { toast("圖片放不進來：" + ((e && e.message) || "空間不夠")); return "bad"; }).then(function (bad) {
      litEdit = null; render(true);
      if (bad !== "bad") toast("放了 " + n + " 張，照順序放進還沒有截圖的格子" + (left.length ? "；還有 " + left.length + " 張沒有格子可以放" : "") + "。順序不對可以按「和下一張互換」。", "", null, 6000);
    });
  }
  // ---- v0.35.0：從 PDF 框圖、裁切、照順序貼 ----
  /** 畫 PDF 的程式（pdfdraw.mjs＋vendor/pdfjs）：按了「從 PDF 框圖」才載入。太舊的瀏覽器、載不進來 → 說原因。 */
  var pdfDrawWait = null;
  function pdfDraw() {
    if (root.DaybookPdfDraw) return Promise.resolve(root.DaybookPdfDraw);
    if (!("noModule" in root.HTMLScriptElement.prototype)) return Promise.reject(new Error("這個瀏覽器太舊，畫不了 PDF 的頁面；請改用「放截圖」"));
    if (!pdfDrawWait) pdfDrawWait = new Promise(function (ok, no) {
      var el = doc.createElement("script"), done = false;
      function end(good) { if (done) return; done = true; if (good && root.DaybookPdfDraw) ok(root.DaybookPdfDraw); else { pdfDrawWait = null; el.remove(); no(new Error("畫 PDF 的程式載不進來（這台裝置可能太舊，或離線時還沒存到）；請改用「放截圖」")); } }
      el.type = "module"; el.src = "pdfdraw.mjs";
      el.onload = function () { end(true); }; el.onerror = function () { end(false); };
      root.setTimeout(function () { end(!!root.DaybookPdfDraw); }, 30000);
      doc.head.appendChild(el);
    });
    return pdfDrawWait;
  }
  function fileBlob(f) { return Promise.resolve(S.demo ? (F.held[f.id] || {}).blob || null : S.mode === "pc" ? S.pc.fileGet(f.id) : F.get(F.real([f])[0])); }
  function canvasFile(canvas, name) {
    return new Promise(function (ok, no) { canvas.toBlob(function (b) { b ? ok(new root.File([b], name, { type: "image/jpeg" })) : no(new Error("這張圖存不出來")); }, "image/jpeg", 0.92); });
  }
  /** 這一格的圖在哪個 PDF、哪一頁、大概哪裡：照編號和頁碼對（猜的）。cards：[{ figs }]（每個 PDF 讀出來的圖說，讀不了的是 null）。 */
  function figGuess(x, cards) {
    var no = C.figNo(x.head), line = C.litLine(x.head), best = null;
    cards.forEach(function (c, k) {
      ((c && c.figs) || []).forEach(function (g) {
        var n = String(g.num || "").toUpperCase(), score = (n === no ? 4 : "S" + n === no || n === no.replace(/^S/, "") ? 2 : 0) + (g.p === line.p ? 2 : 0) + (line.supp === (k > 0) ? 1 : 0);
        if (score >= 4 && g.at && (!best || score > best.score)) best = { score: score, k: k, p: g.p, at: g.at };
      });
    });
    return best;
  }
  /**
   * 從 PDF 框圖：打開那一頁、先照圖說的位置框出猜的範圍，人拖一拖、按確定，就存成第 i 張圖的截圖（新的一張圖；PDF 不動）。
   * 全部在這台裝置上做：PDF 是這一篇自己附的那個檔，畫頁面用 vendor/pdfjs，不連網。
   */
  function openFigFromPdf(p, i) {
    litFlush();
    var cur = S.map[p.id] || p, pdfs = (cur.files || []).filter(function (f) { return /\.pdf$/i.test(f.n || ""); }).slice(-3), x = C.litFigs(C.litRead(cur).fields.figs || "")[i];
    if (!x) return;
    if (!pdfs.length) { toast("這一" + W.lit.unit + "還沒有放 PDF：先在下面「PDF」那一區放進來，或用「放截圖」。", "", null, 6000); return; }
    // zoom：放大看的那一塊（佔那一頁的比例；null = 看整頁）。框一律換算回整頁的比例再用（pageBox）。
    // once：這一張本來就有截圖＝只是要換掉它，放好就關；不然放好接著框下一張還沒有截圖的（v0.38.0），PDF 不用重開。
    var docs = [], cards = [], crop = null, at = { k: 0, p: 1 }, busy = false, shut = false, shown = null, zoom = null, once = !!x.file, n = 0, passed = {};
    function closeAll() {
      if (shut) return;
      shut = true; docs.forEach(function (d) { if (d) d.close(); }); docs = []; closeDialog();
      if (n) { litEdit = null; render(true); toast("放了 " + n + " 張截圖。", "", null, 4000); }
    }
    function figsNow() { return C.litFigs(C.litRead(S.map[p.id]).fields.figs || ""); }
    /** 下一張還沒有截圖的（從這一張往後找，再從頭找）；沒有 → -1。 */
    function nextFig() { var its = figsNow(), k, j; for (k = 1; k <= its.length; k++) { j = (i + k) % its.length; if (!its[j].file && !passed[j] && j !== i) return j; } return -1; }
    function titleOf() { return "從 PDF 框圖・" + cut(x.head.replace(/^\s*-\s+/, ""), 28); }
    openDialog(titleOf(), function (dlg, api) {
      api.dirty();                                             // 只能用下面的按鈕關：關的時候要把打開的 PDF 收掉
      dlg.classList.add("card-dlg", "crop-dlg");
      var say = h("p", { class: "say small", "data-crop-say": "1", "aria-live": "polite", text: "正在打開 PDF…" }), holder = h("div", { class: "crop-holder" }), where = h("span", { class: "say small", "data-crop-where": "1" });
      var prev = h("button", { class: "btn small", type: "button", "data-crop-prev": "1", text: "上一頁", onclick: function () { go(at.k, at.p - 1); } });
      var next = h("button", { class: "btn small", type: "button", "data-crop-next": "1", text: "下一頁", onclick: function () { go(at.k, at.p + 1); } });
      var filesRow = pdfs.length > 1 ? h("div", { class: "acts crop-files" }, pdfs.map(function (f, k) { return h("button", { class: "chip", type: "button", "data-crop-file": String(k), "aria-pressed": "false", text: cut(f.n, 26), onclick: function () { go(k, 1); } }); })) : null;
      var use = h("button", { class: "btn primary", type: "button", "data-crop-use": "1", disabled: true, text: "放進這張圖", onclick: function () {
        if (busy || !crop || !docs[at.k]) return;
        busy = true; use.disabled = true;
        var box = pageBox();
        say.textContent = "正在存這張圖…";
        docs[at.k].draw(at.p, Math.min(3000, Math.max(1200, 1500 / box.w))).then(function (big) { return canvasFile(K.cut(big, box, 2400), "fig.jpg"); }).then(function (file) { return figPut(p, i, file); }).then(function (got) {
          busy = false;
          if (got < 0) { use.disabled = false; say.textContent = "放不進去：這張圖的那一格不見了（可能在別台改過）。"; return; }
          n++;
          move("放好了。");
        }).then(null, function (e) { busy = false; use.disabled = false; say.textContent = "存不出來：" + ((e && e.message) || "這一頁畫不出來") + "。可以改用「放截圖」。"; });
      } });
      var skip = h("button", { class: "btn", type: "button", "data-crop-skip": "1", hidden: true, text: "跳過這張", onclick: function () { if (busy) return; passed[i] = 1; move("跳過了。"); } });
      var stop = h("button", { class: "btn", type: "button", "data-first": true, "data-crop-stop": "1", text: "取消", onclick: closeAll });
      var big = h("button", { class: "btn small", type: "button", "data-crop-zoom": "1", disabled: true, text: "放大這一塊", onclick: function () { zoomTo(!zoom); } });
      function pageBox() { var b = crop.get(); return zoom ? { x: zoom.x + b.x * zoom.w, y: zoom.y + b.y * zoom.h, w: b.w * zoom.w, h: b.h * zoom.h } : b; }
      function mark() { big.textContent = zoom ? "看整頁" : "放大這一塊"; dlg.setAttribute("data-crop-zoomed", zoom ? "1" : "0"); }
      /** 放大框附近那一塊再微調（v0.38.0，手機上一整頁只有三百多點寬，角落對不準）；再按一次回到整頁，框的位置不變。 */
      function zoomTo(on) {
        if (busy || !crop || !docs[at.k]) return;
        var b = pageBox();
        if (!on) { zoom = null; crop.swap(shown); crop.set(b); mark(); say.textContent = "拖四個角或整個框調整，再按「放進這張圖」。"; return; }
        var mx = Math.max(0.04, b.w * 0.15), my = Math.max(0.03, b.h * 0.15), x0 = Math.max(0, b.x - mx), y0 = Math.max(0, b.y - my);
        var z = { x: x0, y: y0, w: Math.min(1, b.x + b.w + mx) - x0, h: Math.min(1, b.y + b.h + my) - y0 };
        busy = true; say.textContent = "正在放大…";
        docs[at.k].draw(at.p, Math.min(3000, Math.max(1100, 1300 / z.w))).then(function (full) {
          busy = false;
          if (shut) return;
          var part = K.cut(full, z, 1800);
          part.setAttribute("role", "img"); part.setAttribute("aria-label", "PDF 第 " + at.p + " 頁放大的一塊");
          zoom = z; crop.swap(part); crop.set({ x: (b.x - z.x) / z.w, y: (b.y - z.y) / z.h, w: b.w / z.w, h: b.h / z.h }); mark();
          say.textContent = "放大了：拖四個角微調，再按「放進這張圖」。要框更大的範圍，先按「看整頁」。";
        }, function (e) { busy = false; say.textContent = "放大不了：" + ((e && e.message) || "") + "。"; });
      }
      /** 這一張好了（或跳過）：換下一張還沒有截圖的；沒有了就關掉。 */
      function move(msg) {
        var j = once ? -1 : nextFig();
        if (j < 0) { closeAll(); return; }
        i = j; x = figsNow()[i];
        dlg.querySelector("h2").textContent = titleOf(); dlg.setAttribute("aria-label", titleOf());
        said = msg; goFig();
      }
      var said = "";
      function goFig() {
        var g = figGuess(x, cards), line = C.litLine(x.head), k0 = g && docs[g.k] ? g.k : -1;
        if (k0 < 0) for (var k = 0; k < pdfs.length; k++) if (docs[k]) { k0 = k; if (line.supp === (k > 0)) break; }
        if (k0 < 0) return false;
        skip.hidden = once || nextFig() < 0;
        stop.textContent = n ? "好了" : "取消";
        dlg.setAttribute("data-crop-fig", String(i));
        go(k0, g && g.k === k0 ? g.p : line.p || 1);
        return true;
      }
      function guessOn(k, pno) {          // 那一頁有沒有猜到圖：先找這一格的，再找那一頁的第一張
        var g = figGuess(x, cards), on = ((cards[k] && cards[k].figs) || []).filter(function (f) { return f.p === pno && f.at; })[0];
        return g && g.k === k && g.p === pno ? g.at : on ? on.at : null;
      }
      function go(k, pno) {
        if (busy || shut || !docs[k]) return;
        pno = Math.max(1, Math.min(docs[k].pages, pno));
        busy = true; at = { k: k, p: pno };
        say.textContent = "正在畫第 " + pno + " 頁…";
        docs[k].draw(pno, 1100).then(function (canvas) {
          busy = false;
          if (shut) return;
          var g = guessOn(k, pno), box = g ? K.tight(canvas, g) : { x: 0.1, y: 0.2, w: 0.8, h: 0.4 };
          zoom = null; mark(); big.disabled = false;
          if (crop) { crop.swap(canvas); crop.set(box); } else crop = K.mount(holder, canvas, box);
          shown = canvas;
          canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", "PDF 的第 " + pno + " 頁");
          where.textContent = "第 " + pno + "／" + docs[k].pages + " 頁";
          prev.disabled = pno <= 1; next.disabled = pno >= docs[k].pages; use.disabled = false;
          if (filesRow) [].forEach.call(filesRow.querySelectorAll("[data-crop-file]"), function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-crop-file") === String(k) ? "true" : "false"); });
          say.textContent = said + (said ? "現在是 Fig. " + (C.figNo(x.head) || i + 1) + "：" : "") + (g ? "框是照圖說的位置猜的，" : "這一頁沒有猜到圖在哪裡，") + "拖四個角或整個框調整，再按「放進這張圖」。";
          said = "";
          dlg.setAttribute("data-crop-ready", k + "-" + pno); dlg.setAttribute("data-crop-on", String(i));
        }, function (e) { busy = false; say.textContent = "這一頁畫不出來：" + ((e && e.message) || "") + "。可以改用「放截圖」。"; });
      }
      add(dlg, [say, filesRow, holder, h("div", { class: "acts crop-nav" }, prev, where, next, big),
        h("p", { class: "say small", text: "裁出來的是新的一張圖，原本的 PDF 不會動。全部在這台裝置上做，不連網。" }),
        h("div", { class: "acts" }, use, skip, h("span", { class: "grow" }), stop)]);
      // 載入：畫 PDF 的程式、每個 PDF 的內容（最多三個）、圖說的位置
      pdfDraw().then(function (draw) {
        return F.each(pdfs.map(function (f, k) { return k; }), function (k) {
          return fileBlob(pdfs[k]).then(function (b) {
            if (!b) return;
            return b.arrayBuffer().then(function (buf) {
              var bytes = new Uint8Array(buf);
              return Promise.all([draw.open(bytes).then(function (d) { docs[k] = d; }, function () { docs[k] = null; }),
                A.readBytes ? A.readFile(b).then(function (r) { cards[k] = r && r.card ? r.card : null; }, function () { cards[k] = null; }) : null]);
            });
          }, function () {});
        });
      }).then(function () {
        if (shut) { docs.forEach(function (d) { if (d) d.close(); }); return; }
        if (filesRow) [].forEach.call(filesRow.querySelectorAll("[data-crop-file]"), function (b, k) { if (!docs[k]) { b.disabled = true; b.title = "這個檔打不開（上鎖、壞掉，或還在電腦上沒下載）"; } });
        if (!goFig()) say.textContent = "現在拿不到這一" + W.lit.unit + "的 PDF（檔案在電腦上、還沒下載，或這個 PDF 打不開）。可以改用「放截圖」。";
      }, function (e) { say.textContent = (e && e.message) || "畫 PDF 的程式載不進來；請改用「放截圖」。"; });
    });
  }
  /** 裁切已經放進來的截圖：存成新的一張（原本那張不改；電腦上的檔不會刪）。 */
  function openFigCrop(p, i, file) {
    litFlush();
    figBlob(file).then(function (b) {
      if (!b) { toast("這張截圖在電腦上，先在下面 PDF 那一區點檔名下載。"); return; }
      var url = root.URL.createObjectURL(b), img = new root.Image();
      img.onerror = function () { root.URL.revokeObjectURL(url); toast("這張圖打不開"); };
      img.onload = function () {
        var crop = null, done = false;
        function shutIt() { root.URL.revokeObjectURL(url); closeDialog(); }
        openDialog("裁切截圖", function (dlg, api) {
          api.dirty();
          dlg.classList.add("card-dlg", "crop-dlg");
          var holder = h("div", { class: "crop-holder" });
          img.alt = "要裁切的截圖";
          crop = K.mount(holder, img, { x: 0.05, y: 0.05, w: 0.9, h: 0.9 });
          add(dlg, [h("p", { class: "say small", text: "拖四個角或整個框，留下要的那一塊。裁出來的是新的一張圖。" }), holder,
            h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", "data-crop-use": "1", text: "裁成這樣", onclick: function () {
              if (done) return;
              done = true;
              canvasFile(K.cut(img, crop.get(), 2400), "fig.jpg").then(function (f) { shutIt(); figAdd(p, i, f); }, function (e) { done = false; toast((e && e.message) || "裁不出來"); });
            } }), h("span", { class: "grow" }), h("button", { class: "btn", type: "button", "data-first": true, text: "取消", onclick: shutIt }))]);
        });
      };
      img.src = url;
    }, function () { toast("現在拿不到這張截圖。"); });
  }
  /**
   * 照順序貼（電腦）：開著這個視窗，截一張（Win+Shift+S、剪取工具…）貼一張（Ctrl+V），自動跳到下一張還沒有截圖的圖。
   * 只收貼進來的那一張圖：不讀剪貼簿、不讀截圖的資料夾。
   */
  function openFigPaste(p) {
    litFlush();
    var skip = {}, n = 0, busy = false, shut = false;
    function items() { return C.litFigs(C.litRead(S.map[p.id]).fields.figs || ""); }
    function nextAt() { var its = items(); for (var k = 0; k < its.length; k++) if (!its[k].file && !skip[k]) return k; return -1; }
    function onPaste(e) {
      var fs = e.clipboardData && e.clipboardData.files, f = fs && [].filter.call(fs, function (q) { return /^image\//.test(q.type || ""); })[0];
      if (!f) { if (!shut) say.textContent = "剛剛貼的不是圖片。先截圖（Win+Shift+S 或剪取工具），再回來按 Ctrl+V。"; return; }
      e.preventDefault();
      var at = nextAt();
      if (busy || at < 0) return;
      busy = true; say.textContent = "正在放進 Fig. " + (C.figNo(items()[at].head) || at + 1) + "…";
      figPut(p, at, f).then(function (got) { busy = false; if (got >= 0) n++; paint(got >= 0 ? "放好了。" : ""); }, function (e2) { busy = false; paint("放不進來：" + ((e2 && e2.message) || "空間不夠") + "。"); });
    }
    function end() { if (shut) return; shut = true; doc.removeEventListener("paste", onPaste, true); closeDialog(); litEdit = null; render(true); if (n) toast("放了 " + n + " 張截圖。順序不對可以按「和下一張互換」，邊邊多了可以按「裁切」。", "", null, 6000); }
    var say = h("p", { class: "say", "data-seq-say": "1", "aria-live": "polite" }), now = h("div", { class: "seq-now", "data-seq-now": "1" }), left = h("p", { class: "say small", "data-seq-left": "1" });
    var skipBtn = h("button", { class: "btn", type: "button", "data-seq-skip": "1", text: "跳過這張", onclick: function () { var at = nextAt(); if (at >= 0 && !busy) { skip[at] = 1; paint(""); } } });
    function paint(msg) {
      if (shut) return;
      var its = items(), at = nextAt(), todo = its.filter(function (q, k) { return !q.file && !skip[k]; }).length;
      now.textContent = "";
      if (at < 0) { say.textContent = (msg || "") + (n ? "每一張都有截圖了（或跳過了）。" : "這一" + W.lit.unit + "的圖都已經有截圖了。"); skipBtn.disabled = true; left.textContent = ""; return; }
      add(now, [h("div", { class: "seq-no", text: "現在貼：Fig. " + (C.figNo(its[at].head) || at + 1) }), h("div", { class: "lit-text", text: cut(C.litLine(its[at].head).text, 160) })]);
      say.textContent = (msg || "") + "截好圖以後回到這裡按 Ctrl+V。";
      left.textContent = "還有 " + todo + " 張沒有截圖" + (n ? "，這次放了 " + n + " 張" : "") + "。";
    }
    openDialog("照順序貼截圖", function (dlg, api) {
      api.dirty();
      dlg.classList.add("card-dlg");
      add(dlg, [h("p", { class: "say small", text: "用你平常的截圖工具（Win+Shift+S、剪取工具都可以）截一張，回來貼一張，會照圖的順序放進還沒有截圖的格子。只收你貼進來的圖，不會去讀剪貼簿和截圖的資料夾。" }),
        now, say, left, h("div", { class: "acts" }, skipBtn, h("span", { class: "grow" }), h("button", { class: "btn primary", type: "button", "data-first": true, "data-seq-done": "1", text: "好了", onclick: end }))]);
    });
    doc.addEventListener("paste", onPaste, true);
    paint("");
  }
  function figSwap(p, i) {
    litFlush();
    var now = S.map[p.id], d = C.litRead(now), its = C.litFigs(d.fields.figs || "");
    if (!its[i] || !its[i + 1]) return;
    var t = its[i].file; its[i].file = its[i + 1].file; its[i + 1].file = t;
    d.fields.figs = C.litFigsWrite(its);
    save([C.edit(now, { text: C.litWrite(d) }, S.ctx())]);
    litEdit = null; render(true);
  }
  function figCells(p, d, saved) {
    var items = C.litFigs(d.fields.figs || ""), wrap = h("div", { class: "row lit-row" }, h("div", { class: "gut" }), null), body = h("div", { class: "body" });
    function changed() {
      litEdit.vals.figs = C.litFigsWrite(items); litEdit.dirty = true; saved.textContent = "";
      root.clearTimeout(litEdit.timer);
      litEdit.timer = root.setTimeout(litFlush, 900);
    }
    var hasPdf = (p.files || []).some(function (f) { return /\.pdf$/i.test(f.n || ""); });
    var many = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, "data-fig-many": "1", "aria-label": "一次選好幾張截圖" });
    many.addEventListener("change", function () { var fs = [].slice.call(many.files || []); many.value = ""; if (fs.length) figAddMany(p, fs); });
    add(body, h("div", { class: "fig-head" }, h("span", { class: "lit-label", text: litName({ id: "figs", head: "圖" }) }), h("span", { class: "grow" }),
      h("button", { class: "btn small", type: "button", "data-fig-many-btn": "1", text: "一次放好幾張截圖", onclick: function () { many.click(); } }), many,
      T.coarse() ? null : h("button", { class: "btn small", type: "button", "data-fig-seq": "1", text: "照順序貼", "aria-label": "照順序貼截圖：截一張、貼一張，自動跳到下一張圖", onclick: function () { openFigPaste(p); } }),
      h("button", { class: "btn small", type: "button", "data-fig-raw": "1", text: "改成一整格字", "aria-label": "把圖說改成一整格字來編輯", onclick: function () { litFlush(); figRaw[p.id] = true; litEdit = null; render(true); } })));
    items.forEach(function (x, i) {
      var file = x.file ? (p.files || []).filter(function (f) { return f.id === x.file; })[0] : null;
      var note = h("input", { class: "box-input", type: "text", "data-fig-note": String(i), value: x.note, placeholder: "這張圖在說什麼？用自己的話一句", "aria-label": "這張圖我的一句話" });
      var pick = h("input", { type: "file", accept: "image/*", hidden: true, "data-fig-pic": String(i), "aria-label": "選這張圖的截圖" });
      var img = h("img", { class: "fig-img", alt: "截圖：" + cut(x.head, 40), hidden: true }), where = h("span", { class: "say small" });
      note.addEventListener("input", function () { x.note = note.value; changed(); });
      note.addEventListener("blur", litFlush);
      note.addEventListener("paste", function (e) { var fs = e.clipboardData && e.clipboardData.files; if (fs && fs[0] && /^image\//.test(fs[0].type)) { e.preventDefault(); figAdd(p, i, fs[0]); } });
      pick.addEventListener("change", function () { var f = pick.files[0]; pick.value = ""; if (f) figAdd(p, i, f); });
      if (file) {
        if (figUrls[file.id]) { img.src = figUrls[file.id]; img.hidden = false; }
        else figBlob(file).then(function (b) {
          if (b) { figUrls[file.id] = root.URL.createObjectURL(b); if (doc.contains(img)) { img.src = figUrls[file.id]; img.hidden = false; } }
          else where.textContent = "截圖在電腦上，下面 PDF 那一區點檔名可以下載。";
        }, function () { where.textContent = "現在拿不到這張截圖。"; });
      }
      add(body, h("div", { class: "fig-cell", "data-fig": String(i) }, h("div", { class: "lit-text", text: x.head.replace(/^\s*-\s+/, "") }),
        figParts(x),
        x.said.length ? h("div", { class: "said" }, x.said.map(function (t) { return h("div", { class: "lit-text", text: "內文：" + t }); })) : null, note, img, where,
        h("div", { class: "acts" }, hasPdf ? h("button", { class: "btn small", type: "button", "data-fig-pdf": String(i), text: "從 PDF 框圖", "aria-label": "打開 PDF 的那一頁，把這張圖框起來存成截圖", onclick: function () { openFigFromPdf(p, i); } }) : null,
          h("button", { class: "btn small", type: "button", text: file ? "換一張截圖" : "放截圖", onclick: function () { pick.click(); } }), pick,
          file ? h("button", { class: "btn small", type: "button", "data-fig-crop": String(i), text: "裁切", "aria-label": "裁切這張截圖（存成新的一張）", onclick: function () { openFigCrop(p, i, file); } }) : null,
          file ? h("button", { class: "btn small", type: "button", "data-fig-drop": String(i), text: "拿掉截圖", onclick: function () {
            litFlush();
            var now = S.map[p.id], dd = C.litRead(now), its = C.litFigs(dd.fields.figs || "");
            if (!its[i]) return;
            its[i].file = ""; dd.fields.figs = C.litFigsWrite(its);
            save([C.edit(now, { text: C.litWrite(dd), files: F.real(now.files || []).filter(function (f) { return f.id !== file.id; }) }, S.ctx())]);
            litEdit = null; render(true);
          } }) : h("span", { class: "say small", text: "也可以在上面那一格直接貼上截圖" }),
          (file || (items[i + 1] && items[i + 1].file)) && items[i + 1] ? h("button", { class: "btn small", type: "button", "data-fig-swap": String(i), text: "和下一張互換", "aria-label": "這一格和下一格的截圖互換", onclick: function () { figSwap(p, i); } }) : null)));
    });
    wrap.appendChild(body);
    return wrap;
  }

  // ------------------------------------------------------------ 重點整理（v0.26.0）：給不是這個領域的人看的閱讀畫面。圖文一起、每一句標出處，點頁碼看原文。
  var litMode = {}, litParas = {}, lastParas = null;
  /** 剛讀過的那個 PDF 的段落先留著（「看原文」不用再讀一次）；這一篇有好幾個 PDF（主文加補充資料）就不留，要看的時候每個都讀。 */
  function litKeepParas(it, paras) {
    if (paras && (it.files || []).filter(function (f) { return /\.pdf$/i.test(f.n || ""); }).length <= 1) litParas[it.id] = paras;
    else delete litParas[it.id];
  }
  function litSrc(p) {
    if (litParas[p.id]) return Promise.resolve(litParas[p.id]);
    var pdfs = (p.files || []).filter(function (f) { return /\.pdf$/i.test(f.n || ""); }).slice(-3), all = [];          // 主文加補充資料：最後放的三個都讀
    if (!pdfs.length) return Promise.resolve(null);
    return F.each(pdfs, function (f) {
      var got = S.demo ? Promise.resolve((F.held[f.id] || {}).blob || null) : S.mode === "pc" ? S.pc.fileGet(f.id) : F.get(F.real([f])[0]);
      return Promise.resolve(got).then(function (b) { return b ? A.readFile(b) : null; }).then(function (r) { ((r && r.paras) || []).forEach(function (x) { all.push({ p: x.p, text: x.text, src: pdfs.length > 1 ? f.n : "" }); }); }, function () {});
    }).then(function () { return (litParas[p.id] = all.length ? all : null); }, function () { return null; });
  }
  function openLitSource(p, text, page) {
    toast("正在找原文…", "", null, 60000);
    litSrc(S.map[p.id] || p).then(function (paras) {
      hideToast();
      var hit = paras ? C.litSource(paras, text, page) : null;
      if (!hit) { toast(!paras ? "這一" + W.lit.unit + "沒有放 PDF（或現在拿不到那個檔）：只知道在第 " + page + " 頁。" : "在 PDF 裡找不到一模一樣的句子（可能改過字）：請看第 " + page + " 頁。", "", null, 6000); return; }
      var opened = openDialog("原文・第 " + hit.p + " 頁" + (hit.src ? "（" + cut(hit.src, 30) + "）" : ""), function (dlg) {
        dlg.classList.add("card-dlg");
        add(dlg, [h("p", { class: "src-para" }, hit.before ? "…" + hit.before.slice(-500) : "", h("mark", { text: hit.hit }), hit.after ? hit.after.slice(0, 500) + "…" : ""),
          h("p", { class: "say small", text: "標起來的是這一句在論文裡原本的樣子，前後是同一段。字是從 PDF 讀出來的，公式、上下標可能跑掉；要引用請對一次原檔。" }),
          h("div", { class: "acts" }, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "複製這一句", onclick: function () { copy(hit.hit, "複製好了"); } }), h("button", { class: "btn primary", type: "button", text: "關掉", onclick: closeDialog }))]);
      });
      opened.scrollTop = 0;
    });
  }
  /** 一張圖的分圖說明（照圖說抄的）：預設收起來，點那一整列展開。沒有就不放。 */
  function figParts(x) {
    var ps = x.parts || [];
    if (!ps.length) return null;
    var n = ps.filter(function (q) { return q.k; }).length;
    return h("details", { class: "fig-parts" }, h("summary", { text: n ? "每張分圖在畫什麼（" + n + "）" : "圖說的說明" }),
      h("ul", { class: "read-list" }, ps.map(function (q) { return h("li", {}, q.k ? h("b", { text: q.k + " " }) : null, h("span", { text: q.text })); })));
  }
  function b64(blob) { return new Promise(function (ok) { var r = new root.FileReader(); r.onload = function () { ok(String(r.result).replace(/^data:[^,]*,/, "")); }; r.onerror = function () { ok(""); }; r.readAsDataURL(blob); }); }
  /**
   * 一篇文獻 → 分頁整理（v0.31.0 叫三頁整理；v0.34.0 起可以加格、刪格，一開始三格、最多六格）：先看、可以直接改字，再存成網頁檔（手機最好讀）、手機比例的 PDF（電腦列印）、PowerPoint（電腦版）。
   * 一開始的字是筆記裡的（照抄，只換排法）；你改過的記在那一篇裡「# 三頁整理」下面，下次打開還在。圖放在第 2 頁：「圖」那一格前兩張有截圖的。
   */
  function openLitDeck(p) {
    litFlush();
    var cur = S.map[p.id] || p, d = C.litRead(cur);
    var links = C.litLinks(d).map(function (l) { return l.rel + "：" + ((S.map[l.id] && !S.map[l.id].x && S.map[l.id].title) || l.title); });
    var fresh = C.litSlides(d, W.lit.plain || {}, links), saved = C.litDeckRead(d), fileName = (d.title || W.lit.name).replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60);
    var refit = null;
    var opened = openDialog("分頁整理", function (dlg, api) {
      dlg.classList.add("card-dlg");
      var withLook = h("input", { type: "checkbox" }), state0 = h("p", { class: "say small", role: "status", "data-deck-say": "1" });
      withLook.checked = !!S.info.template;
      // shots：這一篇有截圖的圖。每一格可以自己選最多兩張（v0.33.0）；沒選過就是預設（第 2 格放前兩張）。記著的代號已經不在的就不算。
      var shots = C.litShots(d).filter(function (x) { return (cur.files || []).some(function (f) { return f.id === x.file; }); }), PICS = 4, PPT_PICS = 2, MAXP = 6;          // 一格最多四張圖（PowerPoint 的版面只排得下前兩張）；最多六格（slides.PAGES_MAX）
      function okPics(list) { var out = []; (list || []).forEach(function (id) { if (out.length < PICS && out.indexOf(id) < 0 && shots.some(function (x) { return x.file === id; })) out.push(id); }); return out; }
      function copy(list) { return list.slice(0, MAXP).map(function (pg, i) { return { title: pg.title, lines: (pg.lines || []).slice(), pics: okPics(pg.pics ? pg.pics : fresh[i] ? fresh[i].pics : []) }; }); }
      // model：現在每一格的字（畫面上兩種改法都改它；格數可以加減）。rowsMode：一行一列（可以上下移、移到別格）或整格文字（一次貼一大段、大改）。sel：現在點的是哪一行。
      var model = copy(saved || fresh), rowsMode = true, sel = null, bodies = [], titles = [];
      function now() { return model.map(function (m, i) { return { title: m.title.replace(/\s+/g, " ").trim() || (fresh[i] ? fresh[i].title : "第 " + (i + 1) + " 格"), sub: (i ? fresh[1] : fresh[0]).sub, lines: m.lines.slice(), pics: m.pics.slice() }; }); }
      function say() {
        var same = C.litDeckSame(now(), fresh);
        state0.textContent = same ? "現在是照筆記排的（照抄，只換排法）。" + (rowsMode ? "抓著左邊的把手拖，或點一行再按下面的上移、下移、移到別格；字可以直接改。" : "可以直接改字、貼一大段。") : "你改過了。按「記下來」或存檔，改過的會記在這一" + W.lit.unit + "裡；按「照筆記重排」回到筆記的字。";
        reset.hidden = same;
      }
      function touched() { api.dirty(); say(); }
      function mark() {
        bodies.forEach(function (body, i) {
          var on = rowsMode && sel && sel.i === i, n = model[i].lines.length;
          [].forEach.call(body.querySelectorAll(".deck-line"), function (el, k) { el.classList.toggle("on", !!on && sel.k === k); });
          [].forEach.call(body.querySelectorAll("[data-deck-do]"), function (bt) {
            var what = bt.getAttribute("data-deck-do");
            bt.disabled = what === "add" ? false : !on || (what === "up" && sel.k === 0) || (what === "down" && sel.k >= n - 1);
          });
        });
      }
      function act(i, what, to) {
        var L = model[i].lines, k = sel && sel.i === i ? sel.k : -1;
        if (what === "add") { k = k < 0 ? L.length : k + 1; L.splice(k, 0, ""); sel = { i: i, k: k }; }
        else if (k < 0 || k >= L.length) return;
        else if (what === "up" && k > 0) { L.splice(k - 1, 0, L.splice(k, 1)[0]); sel = { i: i, k: k - 1 }; }
        else if (what === "down" && k < L.length - 1) { L.splice(k + 1, 0, L.splice(k, 1)[0]); sel = { i: i, k: k + 1 }; }
        else if (what === "to") { model[to].lines.push(L.splice(k, 1)[0]); sel = { i: to, k: model[to].lines.length - 1 }; }
        else if (what === "del") { L.splice(k, 1); sel = L.length ? { i: i, k: Math.min(k, L.length - 1) } : null; }
        else return;
        touched(); paint(true);
      }
      /** 抓著把手拖一行：可以拖到別格；靠近視窗上下邊會自己捲。放開才改 model。 */
      function drag(e, i, k) {
        if (e.button) return;
        e.preventDefault();
        var el = e.currentTarget.parentNode, y = e.clientY, moved = false;
        sel = { i: i, k: k }; mark();
        el.classList.add("drag");
        var timer = root.setInterval(function () { var r = dlg.getBoundingClientRect(); if (y < r.top + 36) dlg.scrollTop -= 9; else if (y > r.bottom - 36) dlg.scrollTop += 9; else return; place(); }, 16);
        function place() {
          var best = 0, gap = Infinity;
          bodies.forEach(function (b, j) { var r = b.getBoundingClientRect(), dist = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0; if (dist < gap) { gap = dist; best = j; } });
          var body = bodies[best], next = [].filter.call(body.querySelectorAll(".deck-row"), function (row) { if (row === el) return false; var r = row.getBoundingClientRect(); return y < r.top + r.height / 2; })[0] || body.querySelector(".deck-tools");
          if (next !== el.nextSibling || el.parentNode !== body) { body.insertBefore(el, next); moved = true; }
        }
        function on(ev) { y = ev.clientY; ev.preventDefault(); place(); }
        function end(ev) {
          root.clearInterval(timer);
          root.removeEventListener("pointermove", on); root.removeEventListener("pointerup", end); root.removeEventListener("pointercancel", end);
          var top0 = dlg.scrollTop, j = bodies.indexOf(el.parentNode), at = [].indexOf.call(el.parentNode.querySelectorAll(".deck-row"), el);
          if (ev.type === "pointerup" && moved && j >= 0 && (j !== i || at !== k)) {
            var line = model[i].lines.splice(k, 1)[0];
            model[j].lines.splice(at, 0, line);
            sel = { i: j, k: at };
            touched();
          }
          paint(); dlg.scrollTop = top0;
        }
        root.addEventListener("pointermove", on, { passive: false }); root.addEventListener("pointerup", end); root.addEventListener("pointercancel", end);
      }
      /** 這一格的圖：從有截圖的圖裡點，最多兩張。 */
      function picsRow(i) {
        if (!shots.length) return null;
        var m = model[i], full = m.pics.length >= PICS;
        return h("div", { class: "deck-pics", "data-deck-pics": String(i) }, h("span", { class: "say small", text: "這一格的圖" + (full ? "（最多 " + PICS + " 張，要換先點掉一張）" : m.pics.length > PPT_PICS ? "（PowerPoint 只放前 " + PPT_PICS + " 張，網頁檔和 PDF 全部放）" : "") + "："}),
          shots.map(function (x) {
            var on = m.pics.indexOf(x.file) >= 0;
            return h("button", { class: "chip" + (on ? " on" : ""), type: "button", "aria-pressed": on ? "true" : "false", "data-deck-pic": x.file, disabled: !on && full, text: "Fig. " + x.no, title: x.text,
              "aria-label": "Fig. " + x.no + (on ? "：已經放在這一格，點一下拿掉" : full ? "：這一格已經有 " + PICS + " 張" : "：放進這一格"),
              onclick: function () { var q = m.pics.indexOf(x.file); if (q >= 0) m.pics.splice(q, 1); else if (m.pics.length < PICS) m.pics.push(x.file); touched(); paint(); } });
          }));
      }
      function fit(el) { if (!el.scrollHeight) return; el.style.height = "auto"; el.style.height = el.scrollHeight + 2 + "px"; }
      function fitAll() { [].forEach.call(dlg.querySelectorAll("textarea.deck-line"), fit); }
      refit = fitAll;
      function paint(focus) {
        model.forEach(function (m, i) {
          var body = bodies[i], lab = dlg.querySelector('[data-deck-page="' + i + '"] .lab .say');
          if (lab) lab.textContent = m.pics.length ? m.pics.length + " 張截圖" : "";
          body.textContent = "";
          if (!rowsMode) {
            var ta = h("textarea", { class: "box-input", rows: "8", "data-deck-text": String(i), value: m.lines.join("\n"), "aria-label": "第 " + (i + 1) + " 格的內容（一行一句）" });
            ta.addEventListener("input", function () { m.lines = ta.value.replace(/\r/g, "").split("\n"); touched(); });
            add(body, [ta, picsRow(i)]);
            return;
          }
          m.lines.forEach(function (l, k) {
            // 一行一個會自己長高的文字框：長的句子整句看得到；在裡面按 Enter 就是拆成兩行
            var inp = h("textarea", { class: "box-input deck-line", rows: "1", "data-deck-line": i + "-" + k, value: l, placeholder: "（空行）", "aria-label": "第 " + (i + 1) + " 格第 " + (k + 1) + " 行" });
            inp.addEventListener("input", function () {
              var parts = inp.value.replace(/\r/g, "").split("\n");
              if (parts.length > 1) { [].splice.apply(m.lines, [k, 1].concat(parts)); sel = { i: i, k: k + parts.length - 1 }; touched(); paint(true); return; }
              m.lines[k] = inp.value; fit(inp); touched();
            });
            var grip = h("button", { class: "grip", type: "button", "data-deck-grip": i + "-" + k, title: "拖曳換順序", "aria-label": "第 " + (i + 1) + " 格第 " + (k + 1) + " 行：按住拖到要的位置（也可以點這一行，用下面的上移、下移）" }, svg("grip"));
            grip.addEventListener("pointerdown", function (e) { drag(e, i, k); });
            inp.addEventListener("focus", function () { sel = { i: i, k: k }; mark(); });
            add(body, h("div", { class: "deck-row" }, grip, inp));
          });
          function bt(what, text, label, to) { return h("button", { class: "btn small", type: "button", "data-deck-do": what, "data-deck-to": to === undefined ? "" : String(to), text: text, "aria-label": label, onclick: function () { act(i, what, to); } }); }
          add(body, h("div", { class: "acts deck-tools", "data-deck-tools": String(i) }, bt("up", "上移", "點到的那一行往上移"), bt("down", "下移", "點到的那一行往下移"),
            model.map(function (x, j) { return j === i ? null : bt("to", model.length > 3 ? "到第 " + (j + 1) + " 格" : "移到第 " + (j + 1) + " 格", "點到的那一行移到第 " + (j + 1) + " 格的最後", j); }),          // 格子多的時候字短一點，手機上才不會排成好幾列
            bt("del", "刪掉", "刪掉點到的那一行"), bt("add", "加一行", "在點到的那一行下面加一行（沒有點就加在最後）")));
          add(body, picsRow(i));
        });
        mark();
        fitAll();                                              // 當場量（不等下一個畫面：測試把時鐘停住時不會有下一個畫面）；視窗還沒放上去時量不到，打開以後再量一次
        if (focus && rowsMode && sel) { var el = dlg.querySelector('[data-deck-line="' + sel.i + "-" + sel.k + '"]'); if (el) el.focus(); }
      }
      /** 把現在的每一格記進那一篇（和筆記排的一樣就不記）；太長放不進去 → false（這次照樣可以存檔）。 */
      function keep() {
        var pages = now(), same = C.litDeckSame(pages, fresh), fits = true;
        litPut(cur.id, function (x) {
          var was = (x.more || []).slice();
          C.litDeckWrite(x, same ? null : pages);
          if (C.litWrite(x).length > C.MAX.text) { x.more = was; fits = false; }
        });
        if (fits) saved = same ? null : pages;
        litEdit = null;
        return fits;
      }
      var reset = h("button", { class: "btn small", type: "button", "data-deck-reset": "1", text: "照筆記重排", onclick: function () { model = copy(fresh); sel = null; api.dirty(); build(); say(); } });
      var pagesBox = h("div", { class: "deck-pages" }), addNote = h("span", { class: "say small" });
      var addPage = h("button", { class: "btn small", type: "button", "data-deck-addpage": "1", text: "加一格", "aria-label": "在最後加一格（最多 " + MAXP + " 格）", onclick: function () {
        if (model.length >= MAXP) return;
        model.push({ title: "", lines: [], pics: [] }); sel = null; touched(); build();
        titles[titles.length - 1].focus();
      } });
      /** 刪掉一格：裡面的字不丟，併到上一格的最後（第 1 格併到下一格的最前面）；圖也跟過去（放得下的）。 */
      function delPage(i) {
        if (model.length < 2) return;
        var gone = model[i], to = model[i ? i - 1 : 1];
        to.lines = i ? to.lines.concat(gone.lines) : gone.lines.concat(to.lines);
        to.pics = okPics(to.pics.concat(gone.pics));
        model.splice(i, 1); sel = null; touched(); build();
      }
      /** 格數變了：整排重畫（標題、內容、刪掉這一格）。 */
      function build() {
        pagesBox.textContent = ""; bodies = []; titles = [];
        model.forEach(function (m, i) {
          var title = h("input", { class: "box-input", type: "text", "data-deck-title": String(i), value: m.title, placeholder: "第 " + (i + 1) + " 格的標題", "aria-label": "第 " + (i + 1) + " 格的標題" }), body = h("div", { class: "deck-body" });
          title.addEventListener("input", function () { m.title = title.value; touched(); });
          titles.push(title); bodies.push(body);
          add(pagesBox, h("div", { class: "deck-edit", "data-deck-page": String(i) }, h("div", { class: "lab" }, h("span", { text: "第 " + (i + 1) + " 格" }), h("span", { class: "say small" }), h("span", { class: "grow" }),
            model.length > 1 ? h("button", { class: "btn small", type: "button", "data-deck-delpage": String(i), text: "刪掉這一格", "aria-label": "刪掉第 " + (i + 1) + " 格：裡面的字會併到" + (i ? "上一格" : "下一格") + "，不會不見", onclick: function () { delPage(i); } }) : null), title, body));
        });
        addPage.disabled = model.length >= MAXP;
        addNote.textContent = model.length >= MAXP ? "最多 " + MAXP + " 格" : model.length > 1 ? "刪掉一格時，裡面的字會併到上一格" : "";
        paint();
      }
      var mode = h("button", { class: "btn small", type: "button", "data-deck-mode": "1", text: "改成整格文字", "aria-label": "換一種改法：一行一列，或整格文字", onclick: function () { rowsMode = !rowsMode; sel = null; mode.textContent = rowsMode ? "改成整格文字" : "改成一行一列"; paint(); say(); } });
      add(dlg, [h("p", { class: "say small", text: "這一" + W.lit.unit + "的重點一開始排成三格（可以加格、刪格），句子後面是論文的頁碼。圖一開始放在第 2 格（前兩張有截圖的），每一格下面可以自己選。" }), state0, pagesBox, h("div", { class: "acts deck-more" }, addPage, addNote)]);
      build();
      if (!shots.length) add(dlg, h("p", { class: "say small", text: "這一" + W.lit.unit + "還沒有截圖：在「圖」那一格放截圖，這裡才能選圖。" }));
      function busy(btn, work) { btn.disabled = true; return work().then(function () { btn.disabled = false; }, function (x) { btn.disabled = false; toast(x && x.message ? x.message : "做不出來"); }); }
      function kept() { if (!keep()) toast("這一" + W.lit.unit + "的字太多了，改過的記不進去（這次照樣可以存檔）", "", null, 7000); }
      var canPpt = S.mode === "pc" && !S.demo, coarse = T.coarse();
      add(dlg, h("div", { class: "acts deck-acts" },
        h("button", { class: "btn" + (canPpt ? "" : " primary"), type: "button", "data-deck-html": "1", "data-first": true, text: "存成網頁檔", "aria-label": "存成一個網頁檔：手機上照螢幕排，最好讀", onclick: function (e) {
          var pages = now(); kept();
          busy(e.currentTarget, function () { return deckHtml(cur, d, pages, fileName).then(closeDialog); });
        } }),
        coarse ? null : h("button", { class: "btn", type: "button", "data-deck-pdf": "1", text: "存成手機看的 PDF", "aria-label": "列印成手機比例的頁面：印表機選「另存為 PDF」", onclick: function () { var pages = now(); kept(); closeDialog(); deckPrint(cur, pages); } }),
        canPpt ? h("button", { class: "btn primary", type: "button", "data-deck-save": "1", text: "存成 PowerPoint", onclick: function (e) {
          var pages = now(); kept();
          busy(e.currentTarget, function () {
            return S.pc.pptx({ id: cur.id, pages: pages, look: !!S.info.template && withLook.checked }, true).then(function (blob) { closeDialog(); giveFile(fileName + ".pptx", blob, blob.type, function () {}); });
          });
        } }) : null));
      add(dlg, [canPpt ? h("div", { class: "acts" }, S.info.template ? h("label", { class: "check" }, withLook, h("span", { text: "PowerPoint 套我的範本（" + cut(S.info.template, 24) + "）" })) : h("span", { class: "say small", text: "PowerPoint 還沒有放範本（日誌的「做成簡報、PDF」那裡可以放）" })) : null,
        h("p", { class: "say small", text: (coarse ? "手機上讀，網頁檔最舒服：照螢幕寬度排，不會跑版。PDF、PowerPoint 要在電腦上存。" : "手機上讀，網頁檔最舒服（照螢幕寬度排，不會跑版）；PDF 是手機比例的固定頁面，印表機選「另存為 PDF」。") + "存出去的檔沒有加密，給誰看由你決定；存出去以後要改，回來這裡改了再存一次。" }),
        h("div", { class: "acts deck-acts" }, reset, mode, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }),
          h("button", { class: "btn", type: "button", "data-deck-keep": "1", text: "記下來", "aria-label": "把改過的記在這一" + W.lit.unit + "裡，不存檔", onclick: function () { var ok = keep(); closeDialog(); render(true); toast(ok ? "記下來了" : "這一" + W.lit.unit + "的字太多了，改過的記不進去"); } }))]);
      say();
    });
    if (refit) refit();
    opened.scrollTop = 0;                                      // 一打開不要停在文字框上（手機會跳出鍵盤）：先放在存檔的按鈕，畫面留在最上面
  }
  /** 三頁要放的截圖：[[blob 或 null]]（每一頁一組）。只拿這一篇自己附的。 */
  function deckShots(cur, pages) {
    var out = pages.map(function () { return []; });
    return F.each(pages.map(function (pg, i) { return i; }), function (i) {          // F.each 只給項目、不給第幾個
      return F.each(pages[i].pics || [], function (id) {
        var file = (cur.files || []).filter(function (q) { return q.id === id; })[0];
        return file ? figBlob(file).then(function (b) { if (b) out[i].push(b); }, function () {}) : Promise.resolve();
      });
    }).then(function () { return out; });
  }
  function deckBy(d) { return [d.authors, d.journal, d.year, d.doi ? "DOI " + d.doi : "", d.arxiv ? "arXiv " + d.arxiv : ""].filter(Boolean).join("・"); }
  /** 三頁整理 → 一個網頁檔（手機、電腦都可以）：沒有程式、沒有外面的網址。 */
  function deckHtml(cur, d, pages, fileName) {
    toast("正在準備…", "", null, 60000);
    return deckShots(cur, pages).then(function (shots) {
      var f = { title: d.title || "（沒有標題）", by: deckBy(d), made: C.fmtLong(S.today()) + " 用 Daybook 整理的。句子是照字面從論文挑的或自己寫的，後面是論文的頁碼。", pages: [] };
      return F.each(pages.map(function (pg, i) { return i; }), function (i) {
        var pg = pages[i], one = { title: pg.title, sub: pg.sub, rows: pg.lines.map(C.deckLine), imgs: [] };
        f.pages.push(one);
        return F.each(shots[i], function (b) { return b64(b).then(function (data) { one.imgs.push(data); }); });
      }).then(function () { hideToast(); giveFile(fileName + "-pages.html", H.deck(f), "text/html", function () {}); });
    });
  }
  /** 三頁整理 → 列印（手機比例的頁面、一頁一格）：印表機選「另存為 PDF」就是手機看的 PDF。 */
  function deckPrint(cur, pages) {
    var box = h("div", { class: "print phone", id: "print" }), urls = [];
    toast("正在準備…印表機選「另存為 PDF」，存出來是手機比例的頁面");
    deckShots(cur, pages).then(function (shots) {
      var waits = [];
      pages.forEach(function (pg, i) {
        var sec = h("section", {}, h("h2", { text: pg.title }), pg.sub ? h("p", { class: "sub", text: pg.sub }) : null), ul = null;
        pg.lines.map(C.deckLine).forEach(function (r) {
          var tail = r.p ? h("span", { class: "pg", text: " " + (/^補充/.test(r.p) ? "補充 p." + r.p.replace(/^補充\s*/, "") : "p." + r.p) }) : null;
          if (r.k === "item") { if (!ul) { ul = h("ul"); sec.appendChild(ul); } add(ul, h("li", {}, h("span", { text: r.t }), tail)); return; }
          ul = null;
          if (r.k === "head") add(sec, h("h3", { text: r.t }));
          else if (r.k !== "gap") add(sec, h("p", { class: r.k === "note" ? "note" : "" }, h("span", { text: r.t }), tail));
        });
        shots[i].forEach(function (b) {
          var u = root.URL.createObjectURL(b), img = h("img", { alt: "" });
          urls.push(u); sec.appendChild(img);
          waits.push(new Promise(function (ok) { img.onload = img.onerror = ok; img.src = u; }));
        });
        box.appendChild(sec);
      });
      function off() { root.removeEventListener("afterprint", off); box.remove(); urls.forEach(function (u) { root.URL.revokeObjectURL(u); }); }
      return Promise.all(waits).then(function () {
        doc.body.appendChild(box);
        root.addEventListener("afterprint", off);
        root.setTimeout(function () { hideToast(); root.print(); }, 60);
      });
    });
  }
  /** 重點整理 → 一個網頁檔：圖（有放截圖的）、名詞、每句的頁碼都在；沒有程式、沒有外面的網址。 */
  function saveRead(p) {
    var cur = S.map[p.id] || p, d = C.litRead(cur), plain = W.lit.plain || {}, f = { title: d.title || "（沒有標題）", by: [d.authors, d.journal, d.year, d.doi ? "DOI " + d.doi : "", d.arxiv ? "arXiv " + d.arxiv : ""].filter(Boolean).join("・"),
      made: C.fmtLong(S.today()) + " 用 Daybook 整理的。句子是照字面從論文挑的或自己寫的，後面是論文的頁碼。", sections: [], figs: [], figName: plain.figs || "圖", links: [] };
    function pg(x) { return x.p ? (x.supp ? "補充 " : "") + x.p : 0; }
    function lines(t) { return String(t).split("\n").filter(function (l) { return l.trim(); }).map(function (l) { var x = C.litLine(l); return { text: x.text, p: pg(x) }; }); }
    ["gist", "bg", "terms", "sample", "cond", "method", "nums", "doubt", "mine"].forEach(function (k) { var t = String(d.fields[k] || "").trim(); if (t) f.sections.push({ name: plain[k] || k, lead: k === "gist", lines: lines(t) }); });
    C.litLinks(d).forEach(function (l) { f.links.push(l.rel + "：" + ((S.map[l.id] && !S.map[l.id].x && S.map[l.id].title) || l.title)); });
    var figs = C.litFigs(d.fields.figs || "");
    toast("正在準備…", "", null, 60000);
    F.each(figs, function (x) {
      var cap = C.litLine(x.head), g = { cap: cap.text, p: pg(cap), note: x.note, parts: (x.parts || []).map(function (q) { return { k: q.k, text: q.text }; }), said: x.said.map(function (s) { var y = C.litLine(s); return { text: y.text, p: pg(y) }; }), data: "" };
      f.figs.push(g);
      var file = x.file ? (cur.files || []).filter(function (q) { return q.id === x.file; })[0] : null;
      return file ? figBlob(file).then(function (b) { return b ? b64(b) : ""; }).then(function (data) { g.data = data; }, function () {}) : Promise.resolve();
    }).then(function () {
      hideToast();
      giveFile((d.title || W.lit.name).replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60) + ".html", H.paper(f), "text/html", function () {});
    });
  }
  function srcChip(p, text, page, supp) {
    return page ? h("button", { class: "src", type: "button", "data-src": String(page), text: (supp ? "補充 p." : "p.") + page, "aria-label": "看原文（第 " + page + " 頁）", onclick: function (e) { e.stopPropagation(); openLitSource(p, text, page); } }) : null;
  }
  function readLines(p, text) {
    return h("ul", { class: "read-list" }, String(text).split("\n").filter(function (l) { return l.trim(); }).map(function (l) { var x = C.litLine(l); return h("li", {}, h("span", null, C.quantities(x.text).map(function (y) { return y.q ? h("b", { class: "qty", text: y.t }) : doc.createTextNode(y.t); }), " "), srcChip(p, x.text, x.p, x.supp)); }));
  }
  function viewPaperRead(p, d) {
    var rows = h("div", { class: "rows read" }), plain = W.lit.plain || {}, any = false;
    ["gist", "bg", "terms", "sample", "cond", "method", "nums", "figs", "doubt", "mine"].forEach(function (k) {
      var t = String(d.fields[k] || "").trim();
      if (!t) return;
      any = true;
      add(rows, label(plain[k] || k));
      if (k !== "figs") { add(rows, h("div", { class: "row read-row" + (k === "gist" ? " lead" : ""), "data-read": k }, h("div", { class: "gut" }), h("div", { class: "body" }, readLines(p, t)))); return; }
      C.litFigs(t).forEach(function (x, i) {
        var cap = C.litLine(x.head), file = x.file ? (p.files || []).filter(function (f) { return f.id === x.file; })[0] : null, img = h("img", { class: "fig-img", alt: "截圖：" + cut(cap.text, 40), hidden: true });
        if (file) { if (figUrls[file.id]) { img.src = figUrls[file.id]; img.hidden = false; } else figBlob(file).then(function (b) { if (b) { figUrls[file.id] = root.URL.createObjectURL(b); if (doc.contains(img)) { img.src = figUrls[file.id]; img.hidden = false; } } }, function () {}); }
        add(rows, h("div", { class: "row read-row fig", "data-read-fig": String(i) }, h("div", { class: "gut" }), h("div", { class: "body" }, file ? img : null,
          h("div", { class: "fig-cap" }, h("span", { text: cap.text + " " }), srcChip(p, cap.text.replace(/^Fig\. \S+?：/, ""), cap.p, cap.supp)),
          x.note ? h("p", { class: "fig-note", text: x.note }) : null,
          figParts(x),
          x.said.length ? h("ul", { class: "read-list said" }, x.said.map(function (s) { var y = C.litLine(s); return h("li", {}, h("span", { text: y.text + " " }), srcChip(p, y.text, y.p, y.supp)); })) : null,
          file ? null : h("p", { class: "say small", text: "還沒有放這張圖的截圖（回去編輯，在這張圖那一格放）。" }))));
      });
    });
    var links = C.litLinks(d), back = C.litBack(S.items(), p.id);
    if (links.length || back.length) {
      add(rows, label("和別" + W.lit.unit + "的關係"));
      links.map(function (l) { return { rel: l.rel, id: l.id, title: (S.map[l.id] && !S.map[l.id].x && S.map[l.id].title) || l.title }; }).concat(back.map(function (b) { return { rel: b.rel, id: b.it.id, title: b.it.title }; })).forEach(function (l) {
        add(rows, tap(h("div", { class: "row lit-link tap" }, h("div", { class: "gut" }, h("span", { class: "rel", "data-rel": l.rel, text: l.rel })), h("div", { class: "body" }, h("span", { class: "link-title", text: l.title }))), function () { go("#/lit/" + l.id); }));
      });
    }
    if (any) add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "acts" },
      h("button", { class: "btn small", type: "button", "data-read-deck": "1", text: "分頁整理", "aria-label": "把這一" + W.lit.unit + "的重點排成幾格（一開始三格）：可以改，存成網頁檔、手機看的 PDF 或 PowerPoint", onclick: function () { openLitDeck(p); } }),
      h("button", { class: "btn small", type: "button", "data-read-save": "1", text: "存成網頁檔", "aria-label": "把重點整理存成一個網頁檔（可以印成 PDF、傳給別人）", onclick: function () { saveRead(p); } }),
      h("span", { class: "say small", text: "存出去的檔沒有加密，給誰看由你決定。" })))));
    if (!any) add(rows, hint("還沒有內容：按「回去編輯」，放 PDF 自動整理，或自己寫。"));
    else add(rows, hint("頁碼可以點：看那一句在論文裡原本的樣子。句子是照字面從論文挑的或你自己寫的，不是另外寫的摘要。"));
    add(rows, endRow());
    return rows;
  }

  /** 類別：打新的，或點用過的。一篇可以放好幾個。 */
  function openLitCat(p) {
    openDialog("類別", function (dlg, api) {
      var d = C.litRead(S.map[p.id] || p), on = C.litCats(d.cat), known = C.litKnown(S.items());
      function has(list, n) { return list.some(function (x) { return x.toLowerCase() === n.toLowerCase(); }); }
      var input = h("input", { class: "box-input", type: "text", "data-first": true, "data-cat-new": "1", placeholder: "打新的類別，按 Enter（可以用「、」一次打好幾個）", "aria-label": "新的類別" });
      var box = h("div", { class: "chips" });
      function draw() {
        var names = on.slice();
        known.forEach(function (k) { if (!has(names, k.name)) names.push(k.name); });
        box.textContent = "";
        names.forEach(function (n) {
          var is = has(on, n);
          add(box, h("button", { class: "chip", type: "button", "aria-pressed": is ? "true" : "false", "data-cat": n, text: n, onclick: function () {
            if (is) on = on.filter(function (x) { return x.toLowerCase() !== n.toLowerCase(); }); else if (on.length < 6) on.push(n); else { toast("一" + W.lit.unit + "最多 6 個類別"); return; }
            api.dirty(); draw();
          } }));
        });
        if (!names.length) add(box, h("span", { class: "say small", text: "還沒有類別：在上面打一個。" }));
      }
      function take() {
        C.litCats(input.value).forEach(function (n) { if (!has(on, n) && on.length < 6) on.push(n); });
        input.value = "";
        draw();
      }
      input.addEventListener("input", api.dirty);
      input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); take(); } });
      draw();
      add(dlg, [h("p", { class: "say small", text: "類別是你自己取的（例如照主題、照方法、照要用在哪裡）。清單可以照類別整理，每一類可以按「統整」。" }), input, box,
        h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "存起來", onclick: function () {
            take();
            litFlush();
            litPut(p.id, function (x) { x.cat = on.join("、"); });
            closeDialog(); litEdit = null; render(true);
          } }),
          h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }), h("span", { class: "grow" }), known.length ? h("button", { class: "btn", type: "button", "data-recat": "1", text: "改名、合併", "aria-label": "改類別的名字、合併", onclick: function () { closeDialog(); openLitCats(); } }) : null)]);
    });
  }

  function openLitMeta(p) {
    var d = C.litRead(p);
    openDialog("改資料", function (dlg, api) {
      var keys = [["title", "標題"], ["authors", "作者"], ["journal", "期刊、卷、頁"], ["year", "年份"], ["doi", "DOI"], ["arxiv", "arXiv 編號"]], ins = {};
      keys.forEach(function (k, i) {
        var el = h(k[0] === "title" ? "textarea" : "input", { class: "box-input", rows: k[0] === "title" ? "2" : undefined, type: k[0] === "title" ? undefined : "text", value: d[k[0]] || "", "aria-label": k[1], "data-first": i === 0 ? true : undefined, "data-meta": k[0] });
        el.addEventListener("input", api.dirty);
        ins[k[0]] = el;
        add(dlg, h("label", { class: "field" }, h("span", { class: "say small", text: k[1] }), el));
      });
      add(dlg, h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "存起來", onclick: function () {
          if (!ins.title.value.trim()) { toast("標題不能空白"); return; }
          litFlush();
          litPut(p.id, function (x) { keys.forEach(function (k) { x[k[0]] = ins[k[0]].value.replace(/\s+/g, " ").trim(); }); });
          closeDialog(); litEdit = null; render(true);
        } }), h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog })));
    });
  }

  var cubeUp = "";                                             // 剛讀完一遍的那一篇：立方體新亮的那一面跳一下
  function viewPaper() {
    var p = S.map[state.litId];
    if (!p || p.x || !C.isLit(p.id)) { state.litId = ""; return viewLit(); }
    var d = C.litRead(p), pass = litPass[p.id] || Math.min(3, d.status + 1);
    var saved = h("span", { class: "saved", "aria-live": "polite", text: "" });
    if (!litEdit || litEdit.id !== p.id) litEdit = { id: p.id, dirty: false, timer: 0, vals: {} };
    litEdit.say = function (t) { saved.textContent = t; };
    var head = h("header", { class: "sheet-head lit-head" },
      h("div", { class: "head-main" },
        h("span", { class: "lit-cube" + (cubeUp === p.id ? " up" + d.status : ""), role: "img", "aria-label": "讀到哪：" + (C.LIT_STATUS[d.status] || "還沒讀"), title: C.LIT_STATUS[d.status] || "還沒讀" }, crystal(X.cube(d.status), 24, 24, "mid")),
        backBtn(W.lit.name, function () { litFlush(); go("#/lit"); }),
        h("h1", { class: "title paper", text: d.title || "（沒有標題）" }),
        h("p", { class: "subtitle", "data-by": "1", text: [whoShort(d.authors), d.journal, d.year].filter(Boolean).join("・") || "還沒有作者、期刊：按「改資料」補上" }),
        d.doi || d.arxiv ? h("p", { class: "subtitle small ids", text: [d.doi ? "DOI " + d.doi : "", d.arxiv ? "arXiv " + d.arxiv : ""].filter(Boolean).join("　") }) : null),
      h("div", { class: "head-tools" }, saved,
        h("button", { class: "btn small" + (litMode[p.id] === "read" ? "" : " primary"), type: "button", "data-read-mode": litMode[p.id] === "read" ? "edit" : "read", text: litMode[p.id] === "read" ? "回去編輯" : "重點整理",
          onclick: function () { litFlush(); litMode[p.id] = litMode[p.id] === "read" ? "" : "read"; litEdit = null; render(true); root.scrollTo(0, 0); } }),
        h("button", { class: "btn small", type: "button", text: "改資料", onclick: function () { openLitMeta(p); } }),
        iconBtn("trash", "刪除這一" + W.lit.unit, function () {
          confirmBox("刪除這一" + W.lit.unit + "？", "「" + cut(d.title, 40) + "」和寫的筆記會被刪掉。刪掉後畫面下方可以按「復原」。", "刪除", function () { litEdit = null; removeWithUndo(p, "這一" + W.lit.unit); go("#/lit"); });
        })));
    if (litMode[p.id] === "read") return h("section", { class: "sheet" }, head, viewPaperRead(p, d));
    var rows = h("div", { class: "rows" });
    // 類別：已經放的（點了改）、照字面的建議（點了才放）、加新的
    var cats = C.litCats(d.cat), allText = C.LIT.map(function (f) { return d.fields[f.id] || ""; }).join("\n");
    var sug = C.litSuggest(d, C.litKnown(S.items()), allText).map(function (n) { return { name: n, why: "這一" + W.lit.unit + "的字裡有這個詞" }; });
    var kind = (W.lit.types || {})[C.litKind(d.title, allText)] || "";
    if (kind && !cats.concat(sug.map(function (x) { return x.name; })).some(function (x) { return x.toLowerCase() === kind.toLowerCase(); })) sug.push({ name: kind, why: "照字面猜的" });
    add(rows, h("div", { class: "row lit-cats" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "chips", role: "group", "aria-label": "類別" },
      h("span", { class: "by-label", text: "類別" }),
      cats.map(function (c) { return h("button", { class: "chip", type: "button", "aria-pressed": "true", "data-cat": c, text: c, "aria-label": "類別「" + c + "」：改類別", onclick: function () { litFlush(); openLitCat(p); } }); }),
      sug.map(function (x) {
        return h("button", { class: "chip guess", type: "button", "data-suggest": x.name, text: "＋ " + x.name + "（猜）", "aria-label": "放進類別「" + x.name + "」（" + x.why + "）", onclick: function () {
          if (cats.length >= 6) { toast("一" + W.lit.unit + "最多 6 個類別"); return; }
          litFlush();
          litPut(p.id, function (v) { v.cat = C.litCats(v.cat).concat([x.name]).join("、"); });
          litEdit = null; render(true);
          toast("放進「" + x.name + "」");
        } });
      }),
      h("button", { class: "chip", type: "button", "data-cat-add": "1", text: cats.length ? "改" : "＋ 類別", "aria-label": cats.length ? "改類別" : "加類別", onclick: function () { litFlush(); openLitCat(p); } })))));
    add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "passes", role: "group", "aria-label": "讀第幾遍" }, [1, 2, 3].map(function (n) {
      return h("button", { class: "pass", type: "button", "data-pass": String(n), "aria-pressed": pass === n ? "true" : "false", onclick: function () { litFlush(); litPass[p.id] = n; render(true); } },
        h("span", { class: "n", text: d.status >= n ? "✓" : String(n) }), h("span", { text: C.LIT_STATUS[n] }));
    })), h("p", { class: "say small", text: W.lit.pass[pass - 1] }))));
    C.LIT.filter(function (f) { return f.pass === pass; }).forEach(function (f) {
      if (f.id === "figs" && String(d.fields.figs || "").trim() && !figRaw[p.id]) { add(rows, figCells(p, d, saved)); return; }
      var ta = h("textarea", { class: "box-input lit-field", rows: d.fields[f.id] ? "2" : "1", "data-keep": "lit-" + f.id, "data-field": f.id, value: d.fields[f.id] || "", placeholder: (W.lit.ph && W.lit.ph[f.id]) || "", "aria-label": litName(f) });
      ta.addEventListener("input", function () {
        grow(ta);
        litEdit.vals[f.id] = ta.value; litEdit.dirty = true; saved.textContent = "";
        root.clearTimeout(litEdit.timer);
        litEdit.timer = root.setTimeout(litFlush, 900);
      });
      ta.addEventListener("blur", litFlush);
      root.setTimeout(function () { if (doc.contains(ta)) grow(ta); }, 0);
      add(rows, h("div", { class: "row lit-row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("label", { class: "field" }, h("span", { class: "lit-label", text: litName(f) }), ta),
        f.id === "figs" && figRaw[p.id] ? h("button", { class: "btn small", type: "button", "data-fig-cells": "1", text: "回到一張一格", onclick: function () { litFlush(); figRaw[p.id] = false; litEdit = null; render(true); } }) : null)));
    });
    add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "acts" },
      h("button", { class: "btn" + (d.status >= pass ? "" : " primary"), type: "button", "data-done": "1", "aria-pressed": d.status >= pass ? "true" : "false", text: d.status >= pass ? "✓ 這一遍讀完了" : "這一遍讀完了", onclick: function () {
        litFlush();
        var to = d.status >= pass ? pass - 1 : pass;
        litPut(p.id, function (x) { x.status = to; });
        if (to === pass && pass < 3) litPass[p.id] = pass + 1;
        litEdit = null; cubeUp = to === pass ? p.id : ""; render(true); cubeUp = "";
        toast(to === pass ? (pass < 3 ? "記下來了：" + C.LIT_STATUS[pass] + "。接著是第 " + (pass + 1) + " 遍，要不要讀看你。" : "記下來了：精讀") : "改回「" + (C.LIT_STATUS[to] || "還沒讀") + "」");
      } })))));
    // 這一篇是補充資料、主文也在這裡：可以併到主文底下（v0.30.0）
    var isSupp = C.litLooksSupp(d), mainOf = isSupp ? C.litMain(S.items(), d, p.id) : null;
    if (isSupp) add(rows, h("div", { class: "row supp-row" }, h("div", { class: "gut" }), h("div", { class: "body" },
      h("p", { class: "say small", text: mainOf ? "這是「" + cut(mainOf.title || "", 50) + "」的補充資料。併過去以後圖編成 S1、S2，找圖、找方法不用在兩" + W.lit.unit + "之間跳。" : "這看起來是補充資料，還沒找到主文（標題的寫法不一樣、也沒有一樣的 DOI）。主文在文獻裡的話，可以自己選。" }),
      h("div", { class: "acts" }, mainOf ? h("button", { class: "btn small", type: "button", "data-supp-move": "1", text: "併到主文底下", onclick: function () { litSuppMove(p); } }) : null,
        h("button", { class: "btn small", type: "button", "data-supp-pick": "1", text: mainOf ? "不是這一" + W.lit.unit + "，自己選" : "選主文，併過去", onclick: function () { litFlush(); openLitPickMain(S.map[p.id] || p); } })))));
    // 複製成引用、拿掉自動的句子
    var nAuto = (p.text.match(/・自動〕/g) || []).length, quotes = C.litQuotes(d);
    if (quotes.length || nAuto) add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "acts" },
      quotes.length ? h("button", { class: "btn small", type: "button", "data-quotes": "1", text: "複製成引用", onclick: function () { litFlush(); openLitQuotes(p); } }) : null,
      nAuto ? h("button", { class: "btn small", type: "button", "data-drop-auto": "1", text: "拿掉標「自動」的 " + nAuto + " 句", onclick: function () {
        litFlush();
        confirmBox("拿掉標「自動」的 " + nAuto + " 句？", "自動整理放進去、後面標「自動」的句子會全部拿掉（你改過字但還留著「自動」標記的也算）。你自己寫的和自己勾的不動。拿掉後畫面下方可以按「復原」。", "拿掉", function () {
          var before = S.map[p.id], after = litPut(p.id, function (x) { C.litDropAuto(x); });
          litEdit = null; render(true);
          if (after && after !== before) toast("拿掉了 " + nAuto + " 句", "復原", function () { litUndo([{ before: before, after: after }]); }, 9000);
        });
      } }) : null))));
    // 和別篇的關係：這一篇標的、別篇標過來的
    var links = C.litLinks(d), back = C.litBack(S.items(), p.id);
    add(rows, label("關聯"));
    links.forEach(function (l) {
      var to = S.map[l.id], alive = to && !to.x;
      add(rows, h("div", { class: "row lit-link" + (alive ? " tap" : ""), "data-link": l.id }, h("div", { class: "gut" }, h("span", { class: "rel", "data-rel": l.rel, text: l.rel })),
        h("div", { class: "body" }, alive ? tap(h("span", { class: "link-title", text: to.title || l.title }), function () { litFlush(); go("#/lit/" + l.id); }) : h("span", { class: "link-title gone", text: l.title + "（這一" + W.lit.unit + "已經不在）" }),
          iconBtn("close", "拿掉和「" + cut(l.title, 30) + "」的關係", function (e) { if (e) e.stopPropagation(); litFlush(); litPut(p.id, function (x) { C.litLinkSet(x, C.litLinks(x).filter(function (y) { return y.id !== l.id; })); }); litEdit = null; render(true); }))));
    });
    back.forEach(function (b) {
      add(rows, tap(h("div", { class: "row lit-link tap", "data-back": b.it.id }, h("div", { class: "gut" }, h("span", { class: "rel", "data-rel": b.rel, text: b.rel })),
        h("div", { class: "body" }, h("span", { class: "link-title", text: b.it.title || "（沒有標題）" }), h("span", { class: "say small", text: "　那一" + W.lit.unit + "標的" }))), function () { litFlush(); go("#/lit/" + b.it.id); }));
    });
    add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" },
      h("button", { class: "btn small", type: "button", "data-link-add": "1", text: "＋ 和另一" + W.lit.unit + "的關係", onclick: function () { litFlush(); openLitLink(p); } }))));
    // PDF、附檔
    var pick = h("input", { type: "file", accept: ".pdf,application/pdf", hidden: true, "data-lit-pdf": "1", "aria-label": "選 PDF" });
    pick.addEventListener("change", function () { var f = pick.files[0]; pick.value = ""; if (f) { litFlush(); litFromPdf(f, p, { auto: false }); } });
    var pdfs = (p.files || []).filter(function (f) { return /\.pdf$/i.test(f.n || ""); });
    add(rows, label("PDF"));
    add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" },
      fileRows(p.files, function (f) { var cur = S.map[p.id]; if (cur) { litFlush(); litEdit = null; save([C.edit(cur, { files: (cur.files || []).filter(function (x) { return x.id !== f.id; }) }, S.ctx())]); } }),
      h("div", { class: "acts" },
        pdfs.length ? h("button", { class: "btn small", type: "button", "data-again": "1", text: "用這個 PDF 再整理", "aria-label": "用已經放進來的 PDF 打開架構卡", onclick: function () { litFlush(); litAgain(p, pdfs[pdfs.length - 1]); } }) : null,
        h("button", { class: "btn small", type: "button", text: p.files ? "再放一個 PDF" : "放 PDF（挑出架構和重點）", onclick: function () { pick.click(); } }), pick),
      h("p", { class: "say small", text: "PDF 的字在這台裝置上讀，不連網、不用 AI。" + (S.mode === "pc" ? "" : "原檔會在同步時送到你的電腦。") }))));
    // 其他幾遍寫的、原本就有的別的小標
    var others = C.LIT.filter(function (f) { return f.pass !== pass && String(d.fields[f.id] || "").trim(); });
    var more = d.more.filter(function (x) { return x.head !== "關聯" && x.head !== C.DECK_HEAD; });          // 改過的三頁整理在「重點整理」裡開
    if (others.length || more.length || d.top) {
      add(rows, label("其他幾遍寫的"));
      others.forEach(function (f) {
        var row = h("div", { class: "row lit-other tap" }, h("div", { class: "gut" }, h("span", { class: "pass-n", text: String(f.pass) })), h("div", { class: "body" }, h("div", { class: "lit-label", text: litName(f) }), h("div", { class: "lit-text", text: cut(d.fields[f.id], 600) })));
        add(rows, tap(row, function () { litFlush(); litPass[p.id] = f.pass; render(true); }));
      });
      more.concat(d.top ? [{ head: "其他", text: d.top }] : []).forEach(function (x) {
        add(rows, h("div", { class: "row lit-other" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "lit-label", text: x.head }), h("div", { class: "lit-text", text: cut(x.text, 600) }))));
      });
    }
    add(rows, endRow());
    return h("section", { class: "sheet" }, head, rows);
  }

  // ------------------------------------------------------------ 經歷（v0.25.0）：一段時間做了什麼，排成履歷的樣子
  function cvBy() { return (state.cvby || S.getPref("cvby", "cat")) === "time" ? "time" : "cat"; }
  function cvCats() {
    var out = W.cv.cats.slice();
    C.cvs(S.items()).forEach(function (it) { var c = C.cvRead(it).cat; if (c && out.indexOf(c) < 0) out.push(c); });
    return out;
  }
  function cvWhen(span) {
    var s = C.cvSpan(span);
    function ym(v) { return v.slice(0, 4) + " 年 " + Number(v.slice(5)) + " 月"; }
    return !String(span || "").trim() ? "" : !s.ok ? "看不出是哪一段時間：會照你打的字顯示，排在最後。" : s.to === s.from ? ym(s.from) : ym(s.from) + " ～ " + (s.to ? ym(s.to) : "現在");
  }
  function openCvEdit(it, pre) {
    var d = it ? C.cvRead(it) : { title: pre.title || "", span: pre.span || "", cat: pre.cat || "", org: "", text: "" };
    openDialog(it ? "改這一項" : "加一項" + W.cv.name, function (dlg, api) {
      var span = h("input", { class: "box-input", type: "text", "data-cv": "span", "data-first": d.span ? undefined : true, value: d.span, placeholder: "例如：113-2、113/9～114/6、2035/8～", "aria-label": "期間" });
      var title = h("input", { class: "box-input", type: "text", "data-cv": "title", "data-first": d.span && !d.title ? true : undefined, value: d.title, placeholder: "做了什麼、擔任什麼", "aria-label": "做了什麼" });
      var org = h("input", { class: "box-input", type: "text", "data-cv": "org", value: d.org, placeholder: "單位、地點（可以不寫）", "aria-label": "單位" });
      var text = h("textarea", { class: "box-input", rows: "3", "data-cv": "text", value: d.text, placeholder: "做了哪些事、成果（一行一點，可以之後再補）", "aria-label": "說明" });
      var when = h("p", { class: "say small", role: "status", text: cvWhen(d.span) }), cat = d.cat, cats = h("div", { class: "chips", role: "group", "aria-label": "類別" });
      function drawCats() {
        cats.textContent = "";
        cvCats().forEach(function (c) { add(cats, h("button", { class: "chip", type: "button", "data-cv-cat": c, "aria-pressed": cat === c ? "true" : "false", text: c, onclick: function () { cat = cat === c ? "" : c; api.dirty(); drawCats(); } })); });
      }
      drawCats();
      [span, title, org, text].forEach(function (el) { el.addEventListener("input", api.dirty); });
      var line = cvStrip(function () { return { id: it ? it.id : "", span: span.value }; });
      span.addEventListener("input", function () { when.textContent = cvWhen(span.value); line.paint(); });
      function field(name, el, extra) { return h("label", { class: "field cv-field" }, h("span", { class: "say small", text: name }), el, extra || null); }
      add(dlg, [field("期間（學期、年月都可以，民國或西元）", span, when), line.el, field("做了什麼", title), h("div", { class: "cv-field" }, h("span", { class: "say small", text: "類別（履歷上放在哪一段）" }), cats), field("單位", org), field("說明", text),
        h("div", { class: "acts" }, h("button", { class: "btn primary", type: "button", text: "存起來", onclick: function () {
            if (!title.value.trim()) { toast("先寫做了什麼"); title.focus(); return; }
            var f = { title: title.value.replace(/\s+/g, " ").trim(), span: span.value.replace(/\s+/g, ""), cat: cat, org: org.value, text: text.value }, cur = it ? S.map[it.id] : null;
            var next = cur ? C.edit(cur, { title: f.title.slice(0, C.MAX.title), text: C.cvWrite(f) }, S.ctx()) : C.makeCv(f, S.ctx());
            if (next) save([next]);
            closeDialog(); render(true);
          } }),
          h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }), h("span", { class: "grow" }), it ? h("button", { class: "btn danger", type: "button", "data-cv-del": "1", text: "刪除", onclick: function () { closeDialog(); removeWithUndo(S.map[it.id] || it, "這一項"); render(true); } }) : null)]);
    });
  }
  // ------------------------------------------------------------ 上鎖的空間（v0.37.0；使用者 2026-12-26 兩次確認過）
  // 解開的鑰匙和內容只放在這幾個變數裡（記憶體）：不進 S、不進偏好、不進 localStorage；鎖回去就清掉。加密在 vault.js。
  var VAULT_IDLE = 5 * 60 * 1000, VAULT_CLIP = 30 * 1000;
  var vault = { keys: {}, open: {}, bad: 0, step: "", form: {}, show: {}, wide: {}, code: "", timer: 0, busy: false, msg: "", clipAt: 0, clipTimer: 0 };
  function vaultUnlocked() { for (var k in vault.keys) return true; return false; }
  /** 打到一半的那一筆（v0.38.0）：鎖回去之前先加密，只放在記憶體；解鎖以後接著打。關掉 Daybook 就沒了，不存檔。 */
  function vaultStash() {
    var f = vault.form, was = f.id && vault.open[f.id] ? vault.open[f.id].d || {} : {}, id = vault.keys[f.id && S.map[f.id] ? VA.keyOf(S.map[f.id].text) : ""] ? VA.keyOf(S.map[f.id].text) : Object.keys(vault.keys).sort()[0];
    if (vault.step !== "edit" || !id || !["n", "u", "p", "m"].some(function (k) { return String(f[k] || "") !== String(was[k] || ""); })) return;
    vault.draft = { k: id, t: VA.seal(vault.keys[id], id, "draft", { id: f.id || "", n: f.n || "", u: f.u || "", p: f.p || "", m: f.m || "" }) };
  }
  /** 解鎖以後：有打到一半的就接著打。 */
  function vaultResume() {
    var d = vault.draft;
    if (!d || !vault.keys[d.k]) return Promise.resolve();
    return d.t.then(function (t) { return VA.unseal(vault.keys[d.k], "draft", t); }).then(function (f) {
      vault.draft = null;
      if (f.id && (!S.map[f.id] || S.map[f.id].x)) f.id = "";          // 那一筆在別台刪掉了：當成新的一筆，字不丟
      vault.step = "edit"; vault.form = f; vault.show = {};
      toast("剛剛打到一半的還在，接著打。");
    }, function () { vault.draft = null; });
  }
  function vaultLock(quiet) {
    var was = vaultUnlocked() || vault.step || vault.code;
    vaultStash();
    root.clearTimeout(vault.timer);
    vault.keys = {}; vault.open = {}; vault.form = {}; vault.show = {}; vault.wide = {}; vault.code = ""; vault.step = ""; vault.msg = ""; vault.busy = false; vault.bad = 0; vault.q = "";
    if (was && !quiet && state.view === "vault") render(true);
  }
  function vaultTouch() {
    if (!vaultUnlocked()) return;
    root.clearTimeout(vault.timer);
    vault.timer = root.setTimeout(function () { vaultLock(); if (state.view === "vault") toast("5 分鐘沒有動，鎖回去了。"); }, VAULT_IDLE);
  }
  /** 打密碼的格子：iPhone、iPad 用系統的密碼格（不會被鍵盤學起來、不能用第三方鍵盤）；別的裝置用遮起來的文字格——
   *  不用 type=password，瀏覽器才不會問「要不要記住密碼」而把它存進瀏覽器（還可能同步到雲端）。 */
  function secretBox(attrs, shown) {
    var apple = onApple(), masks = root.CSS && root.CSS.supports && root.CSS.supports("-webkit-text-security", "disc");
    var el = h("input", attrs);
    el.setAttribute("autocomplete", "off"); el.setAttribute("autocorrect", "off"); el.setAttribute("autocapitalize", "off"); el.setAttribute("spellcheck", "false");
    if (shown) el.type = "text";
    else if (apple || !masks) el.type = "password";
    else { el.type = "text"; el.classList.add("secret"); }
    return el;
  }
  /** 複製密碼：不把字放進提示裡。30 秒後如果還在這個視窗就清掉剪貼簿；人已經切走（可能複製了別的東西）就不亂清，回來時問一聲。 */
  function vaultCopy(text, what) {
    function fail() { toast("複製不了：請按「顯示」以後自己選起來複製。"); }
    if (!(root.navigator.clipboard && root.navigator.clipboard.writeText)) { fail(); return; }
    root.navigator.clipboard.writeText(text).then(function () {
      toast(what + "複製好了，30 秒後會試著清掉剪貼簿。");
      vault.clipAt = Date.now();
      root.clearTimeout(vault.clipTimer);
      vault.clipTimer = root.setTimeout(vaultClipEnd, VAULT_CLIP);
    }, fail);
  }
  function vaultClipClear() {
    vault.clipAt = 0;
    root.navigator.clipboard.writeText("").then(function () { toast("剪貼簿清掉了。"); }, function () { toast("剪貼簿清不掉：請自己再複製別的東西把它蓋掉。", "", null, 8000); });
  }
  function vaultClipEnd() {
    if (!vault.clipAt) return;
    if (doc.hasFocus && doc.hasFocus() && !doc.hidden) vaultClipClear();
    // 不在這個視窗：先不動（你可能已經複製了別的東西），回來的時候再問
  }
  function vaultBack() {          // 回到這個視窗
    if (vault.clipAt && Date.now() - vault.clipAt >= VAULT_CLIP) { vault.clipAt = 0; toast("剛剛複製的密碼可能還在剪貼簿。", "清掉", vaultClipClear, 12000); }
  }
  function vaultDecryptAll() {
    var parts = C.vaultParts(S.map), jobs = [];
    parts.items.forEach(function (it) {
      var key = vault.keys[VA.keyOf(it.text)];
      if (!key) return;
      if (vault.open[it.id] && vault.open[it.id].u === it.u) return;
      jobs.push(VA.unseal(key, it.id, it.text).then(function (o) { vault.open[it.id] = { u: it.u, d: o && typeof o === "object" ? o : {} }; }, function () { vault.open[it.id] = { u: it.u, bad: true }; }));          // 打不開的也記著（才不會一直重試）
    });
    return Promise.all(jobs);
  }
  /** 用一組密碼（或救援碼）試每一把鑰匙：解得開的都打開。→ Promise<解開幾把> */
  function vaultTry(how) {
    var parts = C.vaultParts(S.map), n = 0;
    return F.each(parts.keys, function (k) {
      if (vault.keys[k.id]) return Promise.resolve();
      return (how.code !== undefined ? VA.openCode(k.text, how.code) : VA.open(k.text, how.pass)).then(function (key) { vault.keys[k.id] = key; n++; }, function () {});
    }).then(function () { return n ? vaultDecryptAll().then(function () { return n; }) : 0; });
  }
  function vaultSay(msg) { vault.msg = msg || ""; vault.busy = false; render(true); }
  function vaultField(key, label, attrs, secret) {
    var a = { class: "box-input", "data-keep": "vault-" + key, "data-vault-in": key, value: vault.form[key] || "", "aria-label": label };
    for (var k in attrs || {}) a[k] = attrs[k];
    var el = secret ? secretBox(a, !!vault.show[key]) : h(attrs && attrs.rows ? "textarea" : "input", a);
    if (!secret && !(attrs && attrs.rows)) el.type = "text";
    el.addEventListener("input", function () { vault.form[key] = el.value; vaultTouch(); });
    return h("label", { class: "vault-field" }, h("span", { class: "lab", text: label }), el);
  }
  function vaultEnter(el, run) { el.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.isComposing && e.target.tagName === "INPUT") { e.preventDefault(); run(); } }); return el; }
  function viewVault() {
    var parts = C.vaultParts(S.map), unlocked = vaultUnlocked(), rows = h("div", { class: "rows" });
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, backBtn("記事本", function () { go("#/book"); }), h("h1", { class: "title", text: "上鎖的空間" }),
        h("p", { class: "subtitle", text: unlocked ? "解鎖了。5 分鐘沒動、離開這一頁、" + (T.coarse() ? "切到別的 App" : "視窗縮到最小") + "都會鎖回去。" : parts.items.length ? "鎖著，裡面有 " + parts.items.length + " 筆。" : "放密碼、門禁碼這類：在這台裝置上加密以後才存。" })),
      unlocked ? h("div", { class: "head-tools" }, h("button", { class: "btn", type: "button", "data-vault-lock": "1", text: "上鎖", onclick: function () { vaultLock(); } }),
        vault.step ? null : h("button", { class: "btn primary", type: "button", "data-vault-add": "1", text: "加一筆", onclick: function () { vault.step = "edit"; vault.form = { id: "" }; vault.show = {}; vault.msg = ""; render(true); } })) : null);
    dress(head, function () { return X.lock(420, 150); }, "固定的圖案，和裡面放了什麼、有幾筆都沒有關係。");
    function body(kids) { add(rows, h("div", { class: "row vault-row" }, h("div", { class: "gut" }), h("div", { class: "body vault-body" }, kids))); }
    var msg = vault.msg ? h("p", { class: "say vault-msg", "data-vault-msg": "1", role: "status", text: vault.msg }) : null;
    function done() { add(rows, endRow()); return h("section", { class: "sheet", "data-vault": unlocked ? "open" : "locked" }, head, rows); }
    if (S.demo) { body([h("p", { class: "say", text: "示範裡不能用上鎖的空間（示範的東西不會存起來）。" })]); return done(); }
    if (!VA || !VA.ok()) { body([h("p", { class: "say", text: "這個瀏覽器不能加密（要用 https 打開，或瀏覽器太舊），所以這裡不能用。" })]); return done(); }
    function go2(btn, work) { if (vault.busy) return; vault.busy = true; vault.msg = ""; btn.disabled = true; btn.textContent = "請等一下…"; work().then(null, function (e) { vaultSay((e && e.message !== "wrong" && e.message) || "沒有成功，再試一次。"); }); }

    // ---- 剛設定好：救援碼只出現這一次
    if (vault.code) {
      var okBox = h("input", { type: "checkbox", "data-vault-wrote": "1" }), goOn = h("button", { class: "btn primary", type: "button", "data-vault-go": "1", disabled: true, text: "抄好了，進去", onclick: function () { vault.code = ""; vault.form = {}; vaultTouch(); render(true); } });
      okBox.addEventListener("change", function () { goOn.disabled = !okBox.checked; });
      body([h("p", { class: "say", text: "這是救援碼，只出現這一次。請抄在紙上、收在別的地方（不要存在這台裝置、不要拍照傳給別人）：" }),
        h("p", { class: "vault-code", "data-vault-code": "1", text: vault.code }),
        h("p", { class: "say small", text: "忘記解鎖密碼的時候，用它可以重設。解鎖密碼和救援碼都沒了，裡面的東西誰都救不回來（包括做這個軟體的人）。" }),
        h("label", { class: "vault-check" }, okBox, h("span", { text: "我抄好了" })), h("div", { class: "acts" }, goOn)]);
      return done();
    }
    // ---- 還沒有鑰匙：第一次設定
    if (!parts.keys.length) {
      var set = h("button", { class: "btn primary", type: "button", "data-vault-set": "1", text: "設定並上鎖", onclick: function () {
        var p1 = vault.form.p1 || "", p2 = vault.form.p2 || "", why = VA.weak(p1);
        if (why) return vaultSay("解鎖密碼" + why + "。");
        if (p1 !== p2) return vaultSay("兩次打的不一樣。");
        go2(set, function () {
          return VA.create(p1).then(function (made) {
            var rec = C.makeVaultKey(made.record, S.ctx());
            save([rec]);
            vault.keys[rec.id] = made.key; vault.code = made.code; vault.form = {}; vault.busy = false;
            render(true);
          });
        });
      } });
      body([h("p", { class: "say", text: "先設一組解鎖密碼。它不會存在任何地方，只拿來算出加密的鑰匙；每一筆連名稱一起加密以後才存檔、同步、進備份。" }),
        h("p", { class: "say small", text: "至少 12 個字，建議用幾個不相關的詞串起來。太短的話，資料檔被拿走以後試得出來。" }),
        vaultEnter(h("div", { class: "vault-form" }, vaultField("p1", "解鎖密碼", {}, true), vaultField("p2", "再打一次", {}, true)), function () { set.click(); }), msg,
        h("div", { class: "acts" }, set),
        h("p", { class: "say small", text: "擋得住的：沒有解鎖密碼的人和程式（包括 AI）讀到資料檔只看到亂碼。擋不住的：解鎖以後畫面上的字，看得到螢幕的程式都看得到；複製出去的那一段時間。銀行、信箱這類帳號，放手機內建的密碼 App 比較穩。" })]);
      return done();
    }
    // ---- 鎖著：解鎖，或用救援碼重設
    if (!unlocked) {
      if (vault.step === "code") {
        var reset = h("button", { class: "btn primary", type: "button", "data-vault-reset": "1", text: "重設解鎖密碼", onclick: function () {
          var code = vault.form.code || "", p1 = vault.form.p1 || "", p2 = vault.form.p2 || "", why = VA.weak(p1);
          if (!VA.codeNorm(code)) return vaultSay("請打救援碼。");
          if (why) return vaultSay("新的解鎖密碼" + why + "。");
          if (p1 !== p2) return vaultSay("兩次打的不一樣。");
          go2(reset, function () {
            var hit = 0;
            return F.each(C.vaultParts(S.map).keys, function (k) {
              return VA.rewrap(k.text, { code: code }, p1).then(function (r) { save([C.edit(S.map[k.id], { text: r.record }, S.ctx())]); vault.keys[k.id] = r.key; hit++; }, function () {});
            }).then(function () {
              if (!hit) return vaultSay("救援碼不對。");
              return vaultDecryptAll().then(function () { vault.step = ""; vault.form = {}; vault.busy = false; vaultTouch(); toast("解鎖密碼換好了。救援碼沒有變，那張紙繼續留著。", "", null, 7000); return vaultResume(); }).then(function () { render(true); });
            });
          });
        } });
        body([h("p", { class: "say", text: "用救援碼重設解鎖密碼。裡面的每一筆都還在。" }),
          vaultEnter(h("div", { class: "vault-form" }, vaultField("code", "救援碼（20 個字，橫線可以不打）", {}), vaultField("p1", "新的解鎖密碼", {}, true), vaultField("p2", "再打一次", {}, true)), function () { reset.click(); }), msg,
          h("div", { class: "acts" }, reset, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "回去", onclick: function () { vault.step = ""; vault.form = {}; vault.msg = ""; render(true); } }))]);
        return done();
      }
      var unlock = h("button", { class: "btn primary", type: "button", "data-vault-unlock": "1", text: "解鎖", onclick: function () {
        var pass = vault.form.pass || "";
        if (!pass) return vaultSay("請打解鎖密碼。");
        go2(unlock, function () {
          return vaultTry({ pass: pass }).then(function (n) {
            if (!n) return vaultSay("解鎖密碼不對。");
            vault.form = {}; vault.busy = false; vaultTouch();
            return vaultResume().then(function () { render(true); });
          });
        });
      } });
      body([vault.draft ? h("p", { class: "say small", "data-vault-draft": "1", text: "有一筆打到一半，解鎖以後接著打。" }) : null, vaultEnter(h("div", { class: "vault-form" }, vaultField("pass", "解鎖密碼", {}, true)), function () { unlock.click(); }), msg,
        h("div", { class: "acts" }, unlock, h("span", { class: "grow" }), h("button", { class: "btn small", type: "button", "data-vault-forgot": "1", text: "忘記了：用救援碼", onclick: function () { vault.step = "code"; vault.form = {}; vault.msg = ""; render(true); } }))]);
      return done();
    }
    // ---- 解鎖了
    if (vault.step === "edit") {
      var f = vault.form, cur = f.id ? S.map[f.id] : null;
      var keep = h("button", { class: "btn primary", type: "button", "data-vault-save": "1", text: "存起來", onclick: function () {
        var d = { n: String(f.n || "").trim().slice(0, 120), u: String(f.u || "").slice(0, 200), p: String(f.p || "").slice(0, 500), m: String(f.m || "").slice(0, 4000) };
        if (!d.n) return vaultSay("請打一個名稱（例如哪一台儀器、哪一扇門）。");
        var keyId = cur ? VA.keyOf(cur.text) : Object.keys(vault.keys).sort()[0], id = cur ? cur.id : C.vaultNewId();
        if (!vault.keys[keyId]) return vaultSay("這一筆是用另一組解鎖密碼鎖的，先用那一組解鎖。");
        go2(keep, function () {
          return VA.seal(vault.keys[keyId], keyId, id, d).then(function (sealed) {
            var it = cur ? C.edit(cur, { text: sealed }, S.ctx()) : C.makeVaultItem(id, sealed, S.ctx());
            save([it]);
            vault.open[id] = { u: it.u, d: d }; vault.step = ""; vault.form = {}; vault.show = {}; vault.busy = false; vault.wide[id] = true;
            vaultTouch(); render(true);
          });
        });
      } });
      var see = h("button", { class: "btn small", type: "button", "data-vault-see": "p", text: vault.show.p ? "遮起來" : "顯示", onclick: function () { vault.show.p = !vault.show.p; render(true); } });
      body([h("div", { class: "vault-form" }, vaultField("n", "名稱", { placeholder: "例如：三樓門禁、蒸鍍機" }), vaultField("u", "帳號（可以不填）", {}), h("div", { class: "vault-pass" }, vaultField("p", "密碼", {}, true), see), vaultField("m", "備註（可以不填）", { rows: "3" })), msg,
        h("div", { class: "acts" }, keep, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "取消", onclick: function () { vault.step = ""; vault.form = {}; vault.show = {}; vault.msg = ""; render(true); } }))]);
      return done();
    }
    if (vault.step === "pass") {
      var change = h("button", { class: "btn primary", type: "button", "data-vault-change": "1", text: "換成新的", onclick: function () {
        var old = vault.form.old || "", p1 = vault.form.p1 || "", p2 = vault.form.p2 || "", why = VA.weak(p1);
        if (why) return vaultSay("新的解鎖密碼" + why + "。");
        if (p1 !== p2) return vaultSay("兩次打的不一樣。");
        go2(change, function () {
          var hit = 0;
          return F.each(C.vaultParts(S.map).keys, function (k) {
            return VA.rewrap(k.text, { pass: old }, p1).then(function (r) { save([C.edit(S.map[k.id], { text: r.record }, S.ctx())]); vault.keys[k.id] = r.key; hit++; }, function () {});
          }).then(function () {
            if (!hit) return vaultSay("現在的解鎖密碼不對。");
            vault.step = ""; vault.form = {}; vault.busy = false; vaultTouch(); render(true); toast("解鎖密碼換好了。", "", null, 5000);
          });
        });
      } });
      body([h("p", { class: "say small", text: "換解鎖密碼只是換一把新的鎖頭。如果你懷疑舊的解鎖密碼和資料檔都被別人拿到了，換這個沒有用：要去把裡面那些帳號本身的密碼改掉。" }),
        vaultEnter(h("div", { class: "vault-form" }, vaultField("old", "現在的解鎖密碼", {}, true), vaultField("p1", "新的解鎖密碼", {}, true), vaultField("p2", "再打一次", {}, true)), function () { change.click(); }), msg,
        h("div", { class: "acts" }, change, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", text: "取消", onclick: function () { vault.step = ""; vault.form = {}; vault.msg = ""; render(true); } }))]);
      return done();
    }
    // 別台同步進來的新東西：鑰匙已經打開的就當場解開再畫一次
    var stale = parts.items.some(function (it) { return vault.keys[VA.keyOf(it.text)] && !(vault.open[it.id] && vault.open[it.id].u === it.u); });
    if (stale && !vault.dec) { vault.dec = true; vaultDecryptAll().then(function () { vault.dec = false; if (state.view === "vault") render(true); }, function () { vault.dec = false; }); }
    var mine = parts.items.filter(function (it) { var o = vault.open[it.id]; return o && o.u === it.u && !o.bad; });
    var other = parts.items.filter(function (it) { return !vault.keys[VA.keyOf(it.text)]; }).length;
    vault.bad = parts.items.filter(function (it) { var o = vault.open[it.id]; return o && o.u === it.u && o.bad; }).length;
    mine.sort(function (a, b) { var x = (vault.open[a.id].d.n || "").toLowerCase(), y = (vault.open[b.id].d.n || "").toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; });
    if (msg) body([msg]);
    if (!mine.length) add(rows, hint("還沒有東西。按右上的「加一筆」。"));
    // 找（v0.40.0）：八筆以上才有。只在已經解開的名稱、帳號裡找；打的字只放記憶體，鎖回去就清掉。只藏起來、不重畫（注音打到一半才不會斷）
    var found = [], none = h("p", { class: "say small", "data-vault-none": "1", hidden: true, text: "沒有找到。這裡只找名稱和帳號。" });
    function sift() {
      var q = String(vault.q || "").trim().toLowerCase(), n = 0;
      found.forEach(function (r) { var yes = !q || r.key.indexOf(q) >= 0; r.el.hidden = !yes; if (yes) n++; });
      none.hidden = !q || n > 0;
    }
    if (mine.length >= 8) {
      var find = h("input", { class: "line-input", type: "search", "data-keep": "vault-q", "data-vault-q": "1", placeholder: "找名稱或帳號", "aria-label": "在上鎖的空間裡找", value: vault.q || "", autocomplete: "off" });
      find.addEventListener("input", function () { vault.q = find.value; vaultTouch(); sift(); });
      body([find, none]);
    } else vault.q = "";
    mine.forEach(function (it) {
      var d = vault.open[it.id].d, wide = !!vault.wide[it.id], shown = !!vault.show[it.id];
      var top = tap(h("div", { class: "vault-top tap", "data-vault-item": it.id, role: "button", "aria-expanded": wide ? "true" : "false" }, h("span", { class: "title-line", text: d.n || "（沒有名稱）" }), d.u ? h("span", { class: "say small", text: "　" + d.u }) : null),
        function () { vault.wide[it.id] = !wide; if (wide) delete vault.show[it.id]; vaultTouch(); render(true); });
      var more = !wide ? null : h("div", { class: "vault-more" },
        d.u ? h("div", { class: "vault-line" }, h("span", { class: "lab", text: "帳號" }), h("span", { class: "vault-val", text: d.u }), h("button", { class: "btn small", type: "button", text: "複製", onclick: function () { vaultCopy(d.u, "帳號"); vaultTouch(); } })) : null,
        h("div", { class: "vault-line" }, h("span", { class: "lab", text: "密碼" }), h("span", { class: "vault-val" + (shown ? " mono" : ""), "data-vault-pass": it.id, text: shown ? d.p || "（沒有填）" : d.p ? "••••••••" : "（沒有填）" }),
          d.p ? h("button", { class: "btn small", type: "button", "data-vault-show": it.id, text: shown ? "遮起來" : "顯示", onclick: function () { vault.show[it.id] = !shown; vaultTouch(); render(true); } }) : null,
          d.p ? h("button", { class: "btn small", type: "button", "data-vault-copy": it.id, text: "複製", onclick: function () { vaultCopy(d.p, "密碼"); vaultTouch(); } }) : null),
        d.m ? h("div", { class: "vault-line" }, h("span", { class: "lab", text: "備註" }), h("span", { class: "vault-val pre", text: d.m })) : null,
        h("div", { class: "acts" }, h("button", { class: "btn small", type: "button", "data-vault-edit": it.id, text: "改", onclick: function () { vault.step = "edit"; vault.form = { id: it.id, n: d.n, u: d.u, p: d.p, m: d.m }; vault.show = {}; vault.msg = ""; render(true); } }),
          h("button", { class: "btn small danger", type: "button", "data-vault-del": it.id, text: "刪掉", onclick: function () {
            confirmBox("刪掉「" + cut(d.n || "這一筆", 30) + "」？", "刪掉以後這裡看不到了。已經同步、備份出去的舊檔裡還會有加密過的那一份。", "刪掉", function () { save([C.remove(S.map[it.id], S.ctx())]); delete vault.open[it.id]; render(true); });
          } })));
      var line = h("div", { class: "row vault-row" }, h("div", { class: "gut" }, icon("lock")), h("div", { class: "body vault-body" }, top, more));
      found.push({ el: line, key: ((d.n || "") + "\n" + (d.u || "")).toLowerCase() });
      add(rows, line);
    });
    sift();
    if (other > 0) body([h("p", { class: "say small", "data-vault-other": "1", text: "還有 " + other + " 筆是用另一組解鎖密碼鎖的（多半是另一台裝置上先設的）。" }),
      vaultEnter(h("div", { class: "vault-form" }, vaultField("pass", "另一組解鎖密碼", {}, true)), function () { more2.click(); }),
      h("div", { class: "acts" }, more2 = h("button", { class: "btn", type: "button", "data-vault-more": "1", text: "也解開", onclick: function () {
        var pass = vault.form.pass || "";
        go2(more2, function () { return vaultTry({ pass: pass }).then(function (n) { vault.form = {}; vault.busy = false; if (!n) return vaultSay("這一組不對。"); render(true); }); });
      } }))]);
    if (vault.bad) body([h("p", { class: "say small", text: "有 " + vault.bad + " 筆打不開（檔案壞了，或是在舊版的 Daybook 裡被改過）。" })]);
    body([h("div", { class: "acts" }, h("button", { class: "btn small", type: "button", "data-vault-pass-change": "1", text: "換解鎖密碼", onclick: function () { vault.step = "pass"; vault.form = {}; vault.msg = ""; render(true); } }))]);
    return done();
  }
  var more2 = null;

  function viewCv() {
    var list = C.cvs(S.items()), by = cvBy(), groups = C.cvArrange(list, by, cvCats());
    var ranges = list.map(function (x) { return cvRange(C.cvRead(x).span); }).filter(Boolean).sort(function (a, b) { return b[0] - a[0]; });
    var lo = Math.min.apply(null, ranges.map(function (x) { return x[0]; })), hi = Math.max.apply(null, ranges.map(function (x) { return x[1]; }).concat([lo + 1]));
    function where(m) { return Math.max(0, Math.min(1, (m - lo) / (hi - lo))); }
    function bar(span) {                                       // 每一項在全部的時間裡佔哪一段：上下對齊，看得出哪些重疊
      var x = ranges.length > 1 ? cvRange(span) : null, el = x ? h("span", { class: "cv-bar", "aria-hidden": "true" }, h("i")) : null;
      if (el) { el.firstChild.style.left = where(x[0]) * 100 + "%"; el.firstChild.style.width = (where(x[1]) - where(x[0])) * 100 + "%"; }
      return el;
    }
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, backBtn("記事本", function () { go("#/book"); }), h("h1", { class: "title", text: W.cv.name }), h("p", { class: "subtitle", text: list.length ? "一共 " + list.length + " 項：排成履歷的樣子" : W.cv.say })),
      h("div", { class: "head-tools" }, h("button", { class: "btn primary", type: "button", "data-cv-add": "1", text: "加一項", onclick: function () { openCvEdit(null, {}); } })));
    dress(head, function () {
      return X.spans(ranges.map(function (x) { return [where(x[0]), where(x[1])]; }), 420, 150);
    }, "一條一項，照時間從左排到右；沒寫期間的不在上面。");
    var rows = h("div", { class: "rows" });
    var quick = h("input", { class: "line-input", type: "text", "data-keep": "cv-quick", "data-cv-quick": "1", placeholder: "打一行就好，例如：" + W.cv.ex, "aria-label": "加一項" + W.cv.name });
    quick.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || e.isComposing || !quick.value.trim()) return;
      e.preventDefault();
      var got = C.cvParse(quick.value);
      quick.value = "";
      openCvEdit(null, got);
    });
    add(rows, h("div", { class: "row add" }, h("div", { class: "gut" }, icon("plus")), h("div", { class: "body" }, quick)));
    if (!list.length) { add(rows, hint("例如當過什麼、哪一段時間在哪裡做什麼、得過什麼。打一行，按 Enter：前面像期間的會自己拆出來。")); add(rows, endRow()); return h("section", { class: "sheet" }, head, rows); }
    add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "chips strip", role: "group", "aria-label": "排法" }, h("span", { class: "by-label", text: "排法" }),
      [["cat", "履歷（照類別）"], ["time", "照時間"]].map(function (t) {
        return h("button", { class: "chip", type: "button", "data-cv-by": t[0], "aria-pressed": by === t[0] ? "true" : "false", text: t[1], onclick: function () { state.cvby = t[0]; S.setPref("cvby", t[0]); render(true); } });
      })))));
    groups.forEach(function (g) {
      if (g.name) add(rows, label(g.name, String(g.items.length)));
      g.items.forEach(function (r) {
        var notes = String(r.d.text || "").split("\n").map(function (l) { return l.replace(/^\s*[-・•]\s*/, "").trim(); }).filter(Boolean);
        var row = h("div", { class: "row cv tap", "data-id": r.it.id }, h("div", { class: "gut" }),
          h("div", { class: "body" }, h("div", { class: "cv-line" }, h("span", { class: "cv-span" }, h("span", { text: r.d.span || "（沒寫期間）" }), bar(r.d.span)),
            h("span", { class: "cv-main" }, h("span", { class: "title-line", text: r.d.title || "（沒有寫）" }), r.d.org ? h("span", { class: "cv-org", text: r.d.org }) : null, by === "time" && r.d.cat ? h("span", { class: "cat", text: r.d.cat }) : null)),
            notes.length ? h("ul", { class: "cv-notes" }, notes.map(function (n) { return h("li", { text: n }); })) : null));
        add(rows, tap(row, function () { openCvEdit(r.it, {}); }));
      });
    });
    add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, h("div", { class: "acts" },
      h("button", { class: "btn small", type: "button", "data-cv-copy": "1", text: "複製成履歷的字", onclick: function () { copy(C.cvText(list, cvCats(), W.cv.name), "複製好了，可以貼到 Word 或履歷範本"); } }),
      h("button", { class: "btn small", type: "button", "data-cv-save": "1", text: "存成文字檔", onclick: function () { giveFile(W.cv.name + ".md", C.cvText(list, cvCats(), W.cv.name) + "\n", "text/markdown", function () {}); } })))));
    add(rows, endRow());
    return h("section", { class: "sheet" }, head, rows);
  }

  /** 待辦和日誌在選單上是同一格（v0.22.0，讓出位置給文獻）：頁面最上面切換。 */
  /** 「待辦　日誌」：大標題就是切換，現在這一頁的是實的。 */
  function pairTabs(on) {
    return h("div", { class: "pair", role: "group", "aria-label": "待辦或日誌" }, [["todos", "待辦"], ["journal", "日誌"]].map(function (t) {
      var me = on === t[0];
      return h(me ? "h1" : "a", { class: "pair-tab" + (me ? " title" : ""), href: me ? undefined : "#/" + t[0], "data-pair": t[0], "aria-current": me ? "page" : undefined, text: t[1] });
    }));
  }

  function route() {
    var p = (root.location.hash || "").replace(/^#\/?/, "").split("/");
    var v = p[0] || "day";
    state.pageId = ""; state.litId = "";
    if (p[1] !== tucked.id) { tucked.id = ""; fixing = null; }
    if ((v === "book" || v === "lit") && C.isLit(p[1])) { state.view = "lit"; state.litId = p[1]; state.pageEdit = ""; return; }
    if (v === "lit") { state.view = "lit"; state.pageEdit = ""; return; }
    if (v === "cv" || (v === "book" && C.isCv(p[1]))) { state.view = "cv"; state.pageEdit = ""; return; }
    if (v === "vault" || (v === "book" && C.isVault(p[1]))) { state.view = "vault"; state.pageEdit = ""; return; }          // 上鎖的那幾筆不能當一般的一頁打開（那樣會看到密文、還改得到）
    if (v !== "book" || p[1] !== state.pageEdit) state.pageEdit = "";
    if (v === "tag" && p[1]) {
      state.view = "tag"; state.jlimit = 60;
      try { state.tag = decodeURIComponent(p[1]).slice(0, 30); } catch (e) { state.tag = p[1].slice(0, 30); }
    } else if (v === "monthly") { state.view = "monthly"; state.mon = p[1] && C.isYmd(p[1] + "-01") ? p[1] : ""; }
    else if (v === "plan") { state.view = "plan"; state.week = C.weekOf(C.isYmd(p[1]) ? p[1] : S.today()).from; }
    else if (v === "week") { state.view = "week"; state.week = C.weekOf(C.isYmd(p[1]) ? p[1] : S.today()).from; }
    else if (v === "todos" || v === "journal" || v === "settings" || v === "samples") state.view = v;
    else if (v === "book") { state.view = "book"; state.pageId = p[1] && /^[a-z0-9]{3,32}$/.test(p[1]) ? p[1] : ""; if (C.planWeek(p[1])) { state.view = "week"; state.week = C.weekOf(C.planWeek(p[1])).from; state.pageId = ""; } else if (C.isClose(p[1]) && S.map[p[1]]) { state.view = "tag"; state.tag = C.tagsOf(S.map[p[1]].title)[0] || ""; state.jlimit = 60; state.pageId = ""; } }
    else { state.view = "day"; state.day = C.isYmd(p[1]) ? p[1] : S.today(); }
  }

  var lens = null;                                             // 手機下面選單的果凍泡泡（touch.js）
  function renderNav() {
    var links = doc.querySelectorAll("#nav a[data-nav]");
    for (var i = 0; i < links.length; i++) {
      var on = links[i].getAttribute("data-nav") === (state.view === "tag" ? "samples" : state.view === "cv" || state.view === "vault" ? "book" : state.view === "week" || state.view === "plan" || state.view === "journal" || state.view === "monthly" ? "todos" : state.view);
      if (on) links[i].setAttribute("aria-current", "page"); else links[i].removeAttribute("aria-current");
    }
    if (state.view === "todos" || state.view === "journal") {                 // 選單上「待辦・日誌」那一格：回到上次看的那一邊
      if (state.pair !== state.view) { state.pair = state.view; if (S.getPref("pair", "todos") !== state.view) S.setPref("pair", state.view); }      // 偏好存好要一下子：這次打開先記在 state
    }
    var pair = doc.querySelector('#nav a[data-nav="todos"]'), litTxt = doc.getElementById("nav-lit");
    if (pair) pair.setAttribute("href", "#/" + ((state.pair || S.getPref("pair", "todos")) === "journal" ? "journal" : "todos"));
    if (litTxt && litTxt.textContent !== W.lit.name) litTxt.textContent = W.lit.name;
    if (lens) lens.sync();
    var gear = doc.querySelector('#nav a[data-nav="settings"]'), due = backupDue();
    gear.classList.toggle("due", !!due);
    if ($unit.getAttribute("data-ico") !== W.ico || $unit.textContent !== W.unit) { $unit.textContent = W.unit; $unit.setAttribute("data-ico", W.ico); var ni = $unit.previousElementSibling; ni.textContent = ""; ni.appendChild(svg(W.ico)); }
    if (due) gear.setAttribute("aria-label", "設定（該備份了）"); else gear.removeAttribute("aria-label");
    var names = { day: "", todos: "待辦", journal: "日誌", book: "記事本", lit: W.lit.name, settings: "設定", tag: "#" + state.tag, week: "每週回顧", plan: "排一週", samples: W.unit, monthly: "每月固定" };
    doc.title = (state.view === "day" ? C.fmtShort(state.day) : names[state.view]) + "｜Daybook";
  }

  function renderBanner() {
    $banner.hidden = !S.problem;
    $banner.textContent = S.problem || "";
  }

  function render(keep) {
    var y = root.scrollY, key = null, act = doc.activeElement;
    if (keep && act && act.getAttribute) key = act.getAttribute("data-keep");
    useWords();
    var view = state.view === "todos" ? viewTodos() : state.view === "journal" ? viewJournal() : state.view === "lit" ? viewLit() : state.view === "cv" ? viewCv() : state.view === "vault" ? viewVault() : state.view === "book" ? viewBook()
      : state.view === "tag" ? viewTag() : state.view === "week" ? viewWeek() : state.view === "plan" ? viewPlan() : state.view === "monthly" ? viewMonthly() : state.view === "samples" ? viewSamples() : state.view === "settings" ? viewSettings() : viewDay();
    if (!keep) view.classList.add("enter");
    doc.documentElement.classList.toggle("wide-view", state.view === "plan");      // 排一週要七欄：右邊的月曆先讓開
    $main.textContent = "";
    $main.appendChild(view);
    album.page(view);
    barColour();
    fresh = "";
    renderNav();
    renderBanner();
    renderSel();
    if (Y.on || S.demo) renderTip();
    $fab.hidden = !!sel || state.view === "settings" || state.view === "vault" || !!(state.view === "book" && state.pageId) || !!(state.view === "lit" && state.litId);
    watchDeck();
    renderSide();
    if (counts && counts.length) paintCounts(Date.now());
    if (keep) {
      root.scrollTo(0, y);
      if (key) { var el = $main.querySelector('[data-keep="' + key + '"]'); if (el) { el.focus(); caretEnd(el); } }
    } else {
      root.scrollTo(0, state.view === "day" || state.pageId ? 0 : scrolls[state.view] || 0);
      showHit();
      doc.documentElement.classList.remove("fab-away");
    }
    headList = null;
    tagGone();
    placeRows();
    whereNow();
  }

  // ------------------------------------------------------------ 往下捲的時候：現在在哪一段、上下兩邊淡出（v0.57.0）
  var $where = null, headList = null, whereAt = "", whereWait = 0;
  function heads() {
    if (!headList || headList.some(function (x) { return !x.isConnected; })) headList = [].filter.call($main.querySelectorAll(".row.label, .day-head, .set > h2:first-child"), function (x) { return x.offsetParent && !(x.closest && x.closest(".editor")); });
    return headList;
  }
  function headName(el) {
    var t = el.querySelector("h2"), n = el.querySelector(".count"), g = el.querySelector(".gut"), b = el.querySelector(".body > span");
    if (el.tagName === "H2") return [el.textContent, ""];
    return t ? [t.textContent, n ? n.textContent : ""] : [g ? g.textContent : "", b ? b.textContent : ""];
  }
  /** 標題捲出畫面以後，上面留一顆小的寫著現在是哪一段；下一段的標題要上來時先讓開。 */
  function whereNow() {
    var y = root.scrollY, l, lo = 0, hi, mid, cur, next, on, name, key;
    doc.documentElement.classList.toggle("down", y > 6);
    if (!$where) return;
    l = y > 40 && !$main.querySelector(".run.going") ? heads() : [];
    hi = l.length;
    while (lo < hi) { mid = (lo + hi) >> 1; if (l[mid].getBoundingClientRect().bottom < 22) lo = mid + 1; else hi = mid; }
    cur = l[lo - 1]; next = l[lo];
    on = l.length > 1 && !!cur && !(next && next.getBoundingClientRect().top < 30);
    if (on) {
      name = headName(cur); key = name.join("|");
      if (key !== whereAt) { whereAt = key; $where.textContent = ""; add($where, [h("b", { text: name[0] }), name[1] ? h("span", { text: name[1] }) : null, icon("down")]); $where.setAttribute("aria-label", "現在在「" + name[0] + "」，按一下跳到別段"); }
    }
    if ($where.classList.contains("on") !== on) { $where.classList.toggle("on", on); doc.documentElement.classList.toggle("in-part", on); }
  }
  function whereSoon() { if (!whereWait) whereWait = root.requestAnimationFrame(function () { whereWait = 0; whereNow(); }); }
  function openParts() {
    var l = heads().slice(), now = whereAt;
    function to(y) { closeDialog(); root.scrollTo({ top: Math.max(0, y), behavior: T.still() ? "auto" : "smooth" }); }
    openDialog("跳到哪一段", function (dlg) {
      add(dlg, h("div", { class: "jump" }, h("button", { type: "button", onclick: function () { to(0); } }, icon("up"), h("b", { text: "最上面" })), l.map(function (el) {
        var n = headName(el), here = n.join("|") === now;
        return h("button", { type: "button", "aria-current": here ? "true" : null, onclick: function () { to(root.scrollY + el.getBoundingClientRect().top - 6); } }, icon(here ? "check" : "right"), h("b", { text: n[0] }), n[1] ? h("span", { text: n[1] }) : null);
      })));
    });
  }
  /** 手機：捲到選單、狀態列那裡的內容慢慢淡進背景，不從選單底下露出半行字。淡出的那一層就是同一張背景（照片也是）。 */
  function edges() {
    var $bg = doc.getElementById("bg"), wait = 0, l = ["top", "bot"].map(function (w) {
      var i = h("div", { class: "edge-in" });
      doc.body.insertBefore(h("div", { class: "edge " + w, "aria-hidden": "true" }, i), $fab);
      return i;
    });
    /** 照片用畫的，不是再放一個 <img>：那個網址可能剛收回去（換照片的時候），再讀一次會讀不到。同一張只畫一次，位置變了只改位置。 */
    function drawn(img, was) {
      var c = was && was._of === img.src ? was : doc.createElement("canvas"), k;
      if (c !== was) {
        k = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        c._of = img.src;
      }
      c.className = img.className;
      c.style.cssText = img.style.cssText;
      return c;
    }
    function copy() {
      wait = 0;
      var pic = !$bg.hidden && T.phone() && $bg.lastElementChild, imgs = pic ? [].slice.call(pic.querySelectorAll("img")) : [];
      imgs.forEach(function (x) { if (!x.complete) x.addEventListener("load", soon, { once: true }); });
      imgs = imgs.filter(function (x) { return x.complete && x.naturalWidth; });
      l.forEach(function (i) {
        var was = [].slice.call(i.querySelectorAll("canvas")), box = h("div", { class: "bg-pic" + (pic && pic.classList.contains("whole") ? " whole" : "") });
        imgs.forEach(function (x) { add(box, drawn(x, was.filter(function (c) { return c._of === x.src; })[0])); });
        i.textContent = "";
        if (imgs.length) i.appendChild(box);
      });
    }
    function soon() { if (!wait) wait = root.requestAnimationFrame(copy); }
    if (root.MutationObserver) new root.MutationObserver(soon).observe($bg, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "src", "hidden"] });
    root.addEventListener("resize", function () { soon(); headList = null; [].forEach.call($main.querySelectorAll(".one"), rowEnds); whereSoon(); });
    soon();
    var box = h("div", { class: "where-box" }, $where = h("button", { class: "where", type: "button", onclick: openParts }));
    $main.parentNode.insertBefore(box, $main.parentNode.firstChild);
    root.addEventListener("scroll", whereSoon, { passive: true });
  }

  // ------------------------------------------------------------ 打「#」：用過的標籤跳出來直接選（v0.57.0），不用打完，也不會少打一碼變成另一個樣品
  var tagGone = function () {};
  function tagHelp() {
    var box = h("div", { class: "tag-help", role: "group", "aria-label": "用過的標籤", hidden: true }), el = null, typed = "", tags = null, list = [], quick = false;
    var SAME = ["fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight", "textIndent", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth"];
    doc.body.appendChild(box);
    function ok(e) { return e && (e.tagName === "TEXTAREA" || (e.tagName === "INPUT" && e.type === "text")) && !e.readOnly && state.view !== "vault"; }
    function hide() { el = null; tags = null; if (!box.hidden) box.hidden = true; }
    /** 游標在畫面上哪裡：照著格子排一份看不見的字，量最後一個字。 */
    function caret(e) {
      var css = root.getComputedStyle(e), m = h("div", { class: "tag-ruler" }), end = h("span", { text: "#" }), r = e.getBoundingClientRect(), one = e.tagName === "INPUT", o;
      SAME.forEach(function (k) { m.style[k] = css[k]; });
      m.style.width = r.width + "px"; m.style.whiteSpace = one ? "pre" : "pre-wrap";
      add(m, [e.value.slice(0, e.selectionStart - typed.length - 1), end]);
      doc.body.appendChild(m);
      o = { x: r.left + end.offsetLeft - e.scrollLeft, y: one ? r.top : r.top + end.offsetTop - e.scrollTop, h: one ? r.height : end.offsetHeight };
      m.remove();
      return o;
    }
    function place() {
      var c = caret(el), v = root.visualViewport, top = v ? v.offsetTop : 0, w = doc.documentElement.clientWidth, y = c.y - box.offsetHeight - 6;      // 放上面：下面是輸入法選字的地方
      if (y < top + 6) y = c.y + c.h + 6;
      box.style.top = Math.round(y) + "px";
      box.style.left = Math.round(Math.max(8, Math.min(c.x - 8, w - box.offsetWidth - 8))) + "px";
    }
    function look(e) {
      if (composingNow) return;
      if (!ok(e) || doc.activeElement !== e || e.selectionStart !== e.selectionEnd) return hide();
      var t = C.tagTyping(e.value.slice(Math.max(0, e.selectionStart - 300), e.selectionStart));
      if (t === null) return hide();
      typed = t;
      tags = tags || C.allTags(S.items());
      list = C.tagNear(tags, typed, 6);
      if (!list.length) { if (!box.hidden) box.hidden = true; return; }
      el = e;
      quick = !!typed && !tags.some(function (x) { return x.tag.toLowerCase() === typed.toLowerCase(); });      // 已經打完整的：Tab 照舊換格子
      box.textContent = "";
      add(box, list.map(function (x, i) {
        return h("button", { class: "chip", type: "button", tabindex: "-1", "data-tag": x, onpointerdown: function (ev) { ev.preventDefault(); }, onmousedown: function (ev) { ev.preventDefault(); }, onclick: function () { take(x); } }, "#" + x, !i && quick && !T.coarse() ? h("kbd", { text: "Tab" }) : null);
      }));
      box.hidden = false;
      place();
    }
    function take(x) {
      var e = el, at, from, say;
      if (!e) return;
      at = e.selectionStart; from = at - typed.length; say = x + (/^\s/.test(e.value.slice(at)) ? "" : " ");
      hide();
      e.focus();
      e.setSelectionRange(from, at);
      if (!doc.execCommand || !doc.execCommand("insertText", false, say)) {      // 用瀏覽器自己的打字：Ctrl Z 還退得回去
        e.setRangeText(say, from, at, "end");
        e.dispatchEvent(new root.Event("input", { bubbles: true }));
      }
    }
    tagGone = function () { if (el && !el.isConnected) hide(); };
    doc.addEventListener("input", function (e) { look(e.target); });
    doc.addEventListener("compositionend", function (e) { root.setTimeout(function () { look(e.target); }, 0); });
    doc.addEventListener("click", function (e) { if (el && !box.contains(e.target)) look(e.target); });
    doc.addEventListener("keyup", function (e) { if (el && /^(Arrow|Home|End)/.test(e.key)) look(el); });
    doc.addEventListener("focusout", function (e) { if (e.target === el) hide(); });
    root.addEventListener("scroll", function () { if (el && !box.hidden) place(); }, { passive: true, capture: true });
    doc.addEventListener("keydown", function (e) {
      if (box.hidden || !el || composingNow || e.isComposing) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); hide(); }      // 只收這一排，不關掉整個視窗
      else if (e.key === "Tab" && !e.shiftKey && quick) { e.preventDefault(); e.stopPropagation(); take(list[0]); }
    }, true);
  }

  /** 「水晶」今天頁的大圓鈕（或第一次用的三步）還在畫面上：右下角的「＋」先收起來，不要蓋住東西。 */
  var deckEye = null;
  function watchDeck() {
    var el = $main.querySelector(".gems, .starter"), root_ = doc.documentElement;
    if (deckEye) deckEye.disconnect();
    deckEye = null;
    if (!el || !isGem() || !root.IntersectionObserver) { root_.classList.remove("on-deck"); return; }
    deckEye = new root.IntersectionObserver(function (l) { root_.classList.toggle("on-deck", l[l.length - 1].isIntersecting); });
    deckEye.observe(el);
  }

  function onRoute() {
    if (walkedBack()) return;
    shown = root.location.hash || "#/day";
    if (!state.pageId) scrolls[state.view] = root.scrollY;
    flushEditor();
    flushPlan();
    litFlush();
    litEdit = null;
    editor = null;
    sel = null;
    closeDialog();
    state.calMonth = "";
    route();
    if (state.view !== "vault") vaultLock(true);               // 離開那一頁就鎖回去
    render(false);
    if (cardNext) { var cn = cardNext; cardNext = null; if (state.litId === cn.id) cn.run(); }        // 架構卡要等換頁做完再開（換頁會關掉小視窗）
  }

  function onData(why) {
    if (why !== "save") settle(); else { keepHalf(); halfSoon(); }      // 存好了：打到一半的那一份跟著清掉（有的是存完才清空格子，過一下再看一次）
    if (why === "save" && Y.on) Y.soon();
    if (state.view === "book" && state.pageId && editor) {     // 正在寫的那一頁不重畫（字會不見）；沒在打字、而且別台改了這一頁才換成新的
      var cur = editor.id ? S.map[editor.id] : null;
      if (why === "save" || editor.dirty || !cur || (!cur.x && cur.title === editor.title.trim() && cur.text === editor.text)) { if (cur) editor.paintPics(); renderBanner(); renderSide(); return; }
    }
    if (state.view === "lit" && state.litId && litEdit && litEdit.id === state.litId && S.map[state.litId] && !S.map[state.litId].x && (why === "save" || litEdit.dirty)) { renderBanner(); renderSide(); return; }      // 正在寫的那一篇不重畫
    if (writingPlan() && (why === "save" || plan.dirty)) { renderBanner(); renderSide(); return; }      // 正在寫每週重點：不重畫，游標才不會跑掉
    if (composingNow && why !== "save") { waiting = true; return; }
    render(true);
  }

  function followHub() {                                       // Yeep Hub 帶著資料打開：哪一天、哪個標籤
    var g = S.go;
    S.go = null;
    applyTheme();                                              // Yeep Hub 的深淺色可能剛換
    if (!g) return;
    if ($layer.firstChild && changed()) { toast("這裡改到一半，先不換頁。存好再從 Yeep Hub 按一次"); return; }
    if (g.new === "todo") openQuick("todo");
    else if (g.date && C.isYmd(g.date)) go("#/day/" + g.date);
    else if (g.tag) goTag(String(g.tag).slice(0, 30));
    else if (g.view === "todos" || g.view === "journal" || g.view === "book") go("#/" + g.view);
  }

  function tick() {                                            // 過了午夜：「今天」那一頁跟著換
    remindHere();
    if (lineNow && doc.contains(lineNow.el)) lineNow.paint();
    var today = S.today();
    if (today === lastToday || composingNow) return;           // 注音打到一半：半分鐘後再換
    var was = lastToday, day = state.view === "day", writing = day && state.day === was && !!($layer.firstChild || (draft.note + draft.todo).trim() || draft.notePics.length || draft.noteFiles.length);
    state.gap = 0;
    S.setPref("last-day", today);
    lastToday = today;
    settle();
    if (day && state.day === was && !writing) { go("#/day"); return; }
    if (!day && !state.pageId && !state.litId) route();        // 「這一週」「這個月」也可能換了
    render(true);
    if (writing) toast("過了十二點。正在寫的還是記在 " + C.fmtShort(was) + "，寫完再按「回到今天」。", "", null, 9000);      // 寫到半夜的日誌是前一天的，不能自己跑到新的一天
  }

  function hasFiles(e) { return !!e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], "Files") >= 0; }

  function start() {
    $main = doc.getElementById("main"); $side = doc.getElementById("side"); $layer = doc.getElementById("layer");
    $toast = doc.getElementById("toast"); $banner = doc.getElementById("banner"); $tip = doc.getElementById("tip"); $fab = doc.getElementById("fab"); $selbar = doc.getElementById("selbar"); $unit = doc.getElementById("nav-unit");
    var icons = doc.querySelectorAll("[data-ico]");
    for (var i = 0; i < icons.length; i++) icons[i].appendChild(svg(icons[i].getAttribute("data-ico")));
    $tip.setAttribute("role", "region"); $tip.setAttribute("aria-label", "提示");
    applyTheme();
    applySize();
    try { root.history.scrollRestoration = "manual"; } catch (e) { /* 舊的瀏覽器 */ }
    T.keyboard();
    T.noVoid($main);
    T.scrollAway();
    edges();
    tagHelp();
    T.press();
    lens = T.lens(doc.getElementById("nav"), X.bar);
    $fab.addEventListener("click", function () { if (state.view === "monthly") { openFixed(null); return; } if (state.view === "lit") { openLitAdd(); return; } if (state.view === "cv") { openCvEdit(null, {}); return; } openQuick(); });
    doc.getElementById("find").addEventListener("click", openFind);
    doc.getElementById("nav").addEventListener("click", function (e) {       // 再點一次現在這一頁：捲回最上面
      var a = e.target.closest && e.target.closest("a[data-nav]");
      if (a && a.getAttribute("href") === root.location.hash) { e.preventDefault(); root.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" }); }
      else if (a) T.tick();
    });
    root.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); installer = e; renderTip(); });
    root.addEventListener("orientationchange", function () { root.setTimeout(applySize, 120); });
    if (root.matchMedia) {
      var mq = root.matchMedia("(prefers-color-scheme: dark)");
      if (mq.addEventListener) mq.addEventListener("change", applyTheme);
    }

    doc.addEventListener("focusin", function (e) {             // 文字框點進去：游標放在最後
      var el = e.target;
      if (!el || (el.tagName !== "TEXTAREA" && el.tagName !== "INPUT")) return;
      var type = (el.getAttribute("type") || "text").toLowerCase();
      if (el.tagName === "INPUT" && type !== "text" && type !== "search") return;
      var at = Date.now();                                     // iPhone 會在手指放開以後才放游標，所以多看幾次；自己選了一段字就不動
      [0, 40, 120, 250, 400].forEach(function (ms) {
        root.setTimeout(function () { if (doc.activeElement === el && Date.now() - at < 700 && el.selectionStart === el.selectionEnd && !el.getAttribute("data-moved")) caretEnd(el); }, ms);
      });
    });
    doc.addEventListener("compositionstart", function () { composingNow = true; });
    doc.addEventListener("compositionend", function () {
      composingNow = false;
      if (waiting) { waiting = false; root.setTimeout(function () { if (!composingNow) render(true); }, 60); }
    });
    doc.addEventListener("focusout", function (e) { if (e.target.removeAttribute) e.target.removeAttribute("data-moved"); });
    doc.addEventListener("keydown", function (e) {
      if (T.typing(e.target)) e.target.setAttribute("data-moved", "1");       // 已經開始打字或移動游標：不要再搬
      if (doc.querySelector(".draw")) return;
      var peek = doc.querySelector(".peek"), main = null;
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.defaultPrevented && !composing(e) && $layer.firstChild) main = $layer.querySelector(".dialog > .acts:last-child .btn.primary:not([disabled])");
      if (main) { e.preventDefault(); main.click(); }          // 每個小視窗：Ctrl Enter 就是按主要的那一顆
      else if (e.key === "Escape" && peek) peek.click();
      else if (e.key === "Escape" && $layer.firstChild) escDialog();
      else if (e.key === "Escape" && sel) pickEnd();
      else keys(e);
    });
    ["click", "auxclick"].forEach(function (k) {      // 電腦版的視窗連不出去（window.py）：外面的網址交給平常用的瀏覽器
      doc.addEventListener(k, function (e) {
        var a = e.target.closest && e.target.closest('a[href^="http"]');
        if (S.mode !== "pc" || !a || e.defaultPrevented || e.button === 2 || a.origin === root.location.origin) return;
        e.preventDefault();
        S.pc.openLink(a.href).then(function (r) { if (!r.ok) toast("打不開，請複製網址到瀏覽器"); }, function () { toast("打不開，請複製網址到瀏覽器"); });
      });
    });
    doc.addEventListener("dragover", function (e) { if (hasFiles(e)) e.preventDefault(); });      // 檔案拖進視窗：放到正在寫的那一筆；不攔的話整個畫面會變成那個檔
    doc.addEventListener("drop", function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (dropTo && doc.contains(dropTo.ta)) dropTo.run(e.dataTransfer.files); else toast("先點開要放的那一筆日誌或記事，再把檔案拖進來");
    });
    root.addEventListener("hashchange", onRoute);
    root.addEventListener("resize", function () { renderSide(); });
    doc.addEventListener("input", halfSoon, true);
    root.addEventListener("pagehide", function () { flushEditor(); flushPlan(); keepHalf(); if (S.mode === "pc") S.pc.bye(); });
    doc.addEventListener("visibilitychange", function () {
      if (doc.visibilityState === "hidden") { flushEditor(); flushPlan(); keepHalf(); vaultLock(); return; }          // 切到別的地方：上鎖的空間鎖回去
      vaultBack();
      tick();
      if (countsOf().length) beat();                           // 鎖住的時候時間到了：回來馬上說
      if (S.mode === "pc") S.refresh().then(followHub);
    });
    root.addEventListener("focus", function () { vaultBack(); if (S.mode === "pc") S.refresh().then(followHub); });
    doc.addEventListener("pointerdown", function () { if (state.view === "vault") vaultTouch(); if (!sound && counts && counts.length) wakeSound(); }, true);
    doc.addEventListener("keydown", function () { if (state.view === "vault") vaultTouch(); }, true);

    S.init().then(F.init).then(function () {
      lastToday = S.today();
      applyTheme();
      S.onChange(onData);
      greet();
      var left = takeHalf();
      rename();
      route();
      render(false);
      renderTip();
      album.start();
      counts = null;                                           // 剛才可能還沒讀到這台裝置存的
      if (countsOf().length) beat();
      if (left) toast("上次" + left[0] + "還在", "打開", left[1], 9000); else if (!S.demo) newsToast();
      if (S.mode === "pc" && S.info && S.info.lock === "broken") toast("防火牆現在沒有擋住 Daybook，看設定 → 誰看得到我的資料");
      Y.start(function (what) {
        if (what === "photo") { if (!composingNow && !$layer.firstChild && doc.querySelector(".thumb.gone")) render(true); return; }
        if (what === "art") { album.synced(); return; }
        if (what === "file") { if (!composingNow && !$layer.firstChild && !editor && doc.querySelector("#main .file, #main .file-row")) render(true); return; }
        paintSync();
        renderNav();
        renderTip();
      });
      root.setInterval(tick, 30000);
      if (S.mode === "pc") {
        S.onArt = album.reload;                                // 手機放了、改了照片
        S.pc.alive();
        root.setInterval(function () { S.pc.alive(); }, 15000);
        S.refresh().then(followHub);
        var turns = 0, askTal = function () {                  // 和 Tallomi 連著：幾秒問一次有沒有變；沒連著：半分鐘看一次他打開了沒
          if (doc.visibilityState !== "visible" || (!talOn() && turns++ % 8)) return;
          S.askTal().then(function (go) { if (go) followHub(); });
        };
        askTal();
        root.setInterval(askTal, 4000);
        root.addEventListener("focus", function () { turns = 0; askTal(); });
        if (root.navigator.serviceWorker && root.navigator.serviceWorker.getRegistrations) {     // 電腦版不留離線快取（程式就在這台電腦上）
          root.navigator.serviceWorker.getRegistrations().then(function (rs) { rs.forEach(function (r) { r.unregister(); }); }).catch(function () {});
        }
      } else if (root.navigator.serviceWorker && /^https?:$/.test(root.location.protocol)) {
        var had = !!root.navigator.serviceWorker.controller;
        root.navigator.serviceWorker.register("sw.js").catch(function () {});
        root.navigator.serviceWorker.addEventListener("controllerchange", function () {
          if (had) toast("Daybook 有新版", "換成新版", function () { root.location.reload(); });
          had = true;
        });
      }
      doc.documentElement.setAttribute("data-ready", "1");
    });
  }

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", start); else start();
})(typeof self !== "undefined" ? self : this);
