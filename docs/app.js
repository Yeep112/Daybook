/* Daybook 的畫面。資料從 store.js 拿、規則在 core.js；這裡只管畫出來和處理點按。
 *
 * 頁面：#/day[/日期] 那一天（待辦＋日誌）、#/todos 待辦、#/journal 日誌、#/book[/id] 記事本、#/settings 設定。
 * 畫面每次整頁重畫（資料不大）；打到一半的字放在 draft，重畫後放回去。
 * 手感（鍵盤、滑動、往下拉關掉）在 touch.js；QR code 在 qr.js。
 * 規則：文字框點進去游標在最後；「展開／收起」點整列；中文輸入法選字時按 Enter 不算送出。
 */
(function (root) {
  "use strict";
  var C = root.DaybookCore, S = root.DaybookStore, T = root.DaybookTouch, Q = root.DaybookQR, doc = root.document;
  var $main, $side, $layer, $toast, $banner, $tip, $fab;
  var state = { view: "day", day: "", pageId: "", jq: "", jkind: "", jtag: "", jlimit: 60, bq: "", fold: {}, calMonth: "" };
  var draft = { todo: "", note: "", noteKind: "log", listTodo: "", listWhen: "today", listDate: "", quick: "todo", quickText: "" };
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
    day: ["M6 4h12v16H6z", "M10 4v16"],
    todos: ["M4 7l2 2 3-4", "M4 16l2 2 3-4", "M13 7h7", "M13 16h7"],
    journal: ["M7 4v16", "M11 7h9", "M11 12h9", "M11 17h6", "c7,7,1.6", "c7,12,1.6", "c7,17,1.6"],
    book: ["M5 5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0-2 2z", "M5 20a2 2 0 0 0 2 2h12v-4"],
    gear: ["M4 7h9", "M19 7h1", "M4 17h3", "M13 17h7", "c16,7,2.4", "c10,17,2.4"],
    plus: ["M12 5v14", "M5 12h14"],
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
    close: ["M6 6l12 12", "M18 6L6 18"]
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

  function composing(e) { return e.isComposing || e.keyCode === 229; }     // 中文輸入法還在選字

  function caretEnd(el) {
    try { var n = el.value.length; el.setSelectionRange(n, n); } catch (x) { /* 日期這類的框沒有游標 */ }
  }

  function grow(el) {
    el.style.height = "auto";
    el.style.height = Math.max(44, el.scrollHeight) + "px";
  }

  function go(hash) {
    if (root.location.hash === hash) render(false); else root.location.hash = hash;
  }

  function rich(text) {
    return C.tagSplit(text).map(function (seg) {
      if (!seg.tag) return seg.text;
      var el = h("span", { class: "tag", text: seg.text });
      el.addEventListener("click", function (e) {
        e.stopPropagation();
        state.jtag = seg.tag; state.jq = ""; state.jkind = "";
        go("#/journal");
      });
      return el;
    });
  }

  function save(items) { return S.save(items); }

  // ------------------------------------------------------------ 提示、小視窗
  var toastTimer = 0;
  function toast(msg, actionLabel, fn) {
    root.clearTimeout(toastTimer);
    $toast.textContent = "";
    add($toast, h("span", { text: msg }));
    if (actionLabel) add($toast, h("button", { type: "button", text: actionLabel, onclick: function () { hideToast(); fn(); } }));
    $toast.hidden = false;
    toastTimer = root.setTimeout(hideToast, actionLabel ? 7000 : 3500);
  }
  function hideToast() { $toast.hidden = true; }

  function closeDialog() {
    if (!$layer.firstChild) return;
    $layer.textContent = "";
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
    build(dlg, { dirty: function () { dirty = true; } });
    var scrim = h("div", { class: "scrim" }, dlg);
    scrim.addEventListener("mousedown", function (e) { if (e.target === scrim && !dirty) closeDialog(); });
    T.pullClose(dlg, function () { return !dirty; }, function () { if (doc.contains(dlg)) closeDialog(); });   // 改過了就不能一拉就丟掉
    $layer.appendChild(scrim);
    doc.body.style.overflow = "hidden";
    var first = dlg.querySelector("[data-first]") || dlg.querySelector("textarea, input, button");
    if (first) first.focus();
    return dlg;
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
    toast("已刪除" + what, "復原", function () { putBack(item); });
  }

  function putBack(item) {
    var back = C.edit(item, {}, S.ctx()), cur = S.map[item.id];
    if (back && cur && back.u <= cur.u) back.u = cur.u + 1;
    save([back]);
  }

  /** 往右滑：還沒到的排到明天；已經排在之後的改成今天。 */
  function moveTodo(it) {
    var today = S.today(), to = it.date > today ? today : C.addDays(today, 1);
    var next = C.edit(it, { date: to }, S.ctx());
    if (!next) return;
    save([next]);
    toast(to === today ? "已改到今天" : "已排到明天", "復原", function () { putBack(it); });
  }

  // ------------------------------------------------------------ 待辦
  function toggle(id, rowEl) {
    var changes = C.toggleTodo(S.map, id, S.ctx());
    if (!changes.length) return;
    T.tick();
    if (rowEl && !reduced) {                                  // 先讓勾畫出來，再重畫整頁
      if (rowEl.getAttribute("data-busy")) return;
      rowEl.setAttribute("data-busy", "1");
      rowEl.classList.toggle("done");
      root.setTimeout(function () { save(changes); }, 240);
    } else save(changes);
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
    if (it.rep) meta.push(h("span", { class: "rep" }, icon("repeat"), C.repName(it.rep)));
    var row;
    var body = tap(h("div", { class: "body", "aria-label": "修改待辦：" + it.text },
                     h("div", { class: "text" }, rich(it.text)), meta.length ? h("div", { class: "meta" }, meta) : null),
                   function () { openTodo(it.id); });
    row = h("div", { class: "row todo" + (it.done ? " done" : ""), "data-id": it.id }, checkBox(it, function () { return row; }), body);
    if (T.coarse()) {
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
    dateInput.addEventListener("change", function () {
      if (C.isYmd(dateInput.value) || dateInput.value === "") { set(dateInput.value); if (api) api.dirty(); paint(); }
    });
    paint();
    return wrap;
  }

  function openTodo(id) {
    var it = S.map[id];
    if (!it || it.x) return;
    var f = { text: it.text, date: it.date, rep: it.rep };
    openDialog("修改待辦", function (dlg, api) {
      var ta = h("textarea", { class: "box-input", rows: "2", "data-first": true, "aria-label": "待辦內容", value: f.text });
      ta.addEventListener("input", function () { f.text = ta.value; api.dirty(); });
      var repWrap = h("div", { class: "chips" });
      function paintRep() {
        repWrap.textContent = "";
        C.REPS.forEach(function (r) {
          add(repWrap, h("button", { class: "chip", type: "button", disabled: !f.date && r.id !== "", "aria-pressed": (f.date ? f.rep : "") === r.id ? "true" : "false",
                                     text: r.name, onclick: function () { f.rep = r.id; api.dirty(); paintRep(); } }));
        });
      }
      var err = h("p", { class: "say", hidden: true, text: "待辦不能是空的。要拿掉請按「刪除」。" });
      add(dlg, [ta, err,
        h("label", { class: "lab", text: "哪一天" }),
        whenChips(function () { return f.date; }, function (v) { f.date = v; if (!v) f.rep = ""; paintRep(); }, api),
        h("label", { class: "lab", text: "重複（做完以後自動排下一次）" }), repWrap,
        h("div", { class: "acts" },
          h("button", { class: "btn primary", type: "button", text: "儲存", onclick: function () {
            var next = C.edit(it, { text: f.text, date: f.date, rep: f.date ? f.rep : "" }, S.ctx());
            if (!next) { err.hidden = false; ta.focus(); return; }
            closeDialog();
            save([next]);
          } }),
          h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }),
          h("span", { class: "grow" }),
          h("button", { class: "btn danger", type: "button", text: "刪除", onclick: function () { closeDialog(); removeWithUndo(it, "這項待辦"); } }))]);
      paintRep();
    });
  }

  function addTodo(text, date) {
    var it = C.makeTodo({ text: text, date: date }, S.ctx());
    if (!it) return false;
    save([it]);
    return true;
  }

  // ------------------------------------------------------------ 日誌
  function noteRow(n) {
    var body = tap(h("div", { class: "body", "aria-label": "修改這筆日誌" },
                     h("div", { class: "text" }, n.kind !== "log" ? h("span", { class: "kind " + n.kind, text: C.kindName(n.kind) }) : null, rich(n.text))),
                   function () { openNote(n.id); });
    var row = h("div", { class: "row note", "data-id": n.id }, h("div", { class: "gut", text: n.time }), body);
    if (T.coarse()) T.swipe(row, { left: { label: "刪除", cls: "del", run: function () { removeWithUndo(n, "這筆日誌"); } }, right: null });
    return row;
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
    var f = { text: n.text, kind: n.kind, date: n.date, time: n.time };
    openDialog("修改日誌", function (dlg, api) {
      var ta = h("textarea", { class: "box-input", rows: "5", "data-first": true, "aria-label": "日誌內容", value: f.text });
      ta.addEventListener("input", function () { f.text = ta.value; api.dirty(); });
      var d = h("input", { class: "pick", type: "date", "aria-label": "日期", value: f.date });
      var t = h("input", { class: "pick", type: "time", "aria-label": "時間", value: f.time });
      d.addEventListener("change", function () { if (C.isYmd(d.value)) { f.date = d.value; api.dirty(); } });
      t.addEventListener("change", function () { if (C.isHm(t.value)) { f.time = t.value; api.dirty(); } });
      var err = h("p", { class: "say", hidden: true, text: "內容不能是空的。要拿掉請按「刪除」。" });
      add(dlg, [ta, err,
        h("label", { class: "lab", text: "種類" }), kindChips(function () { return f.kind; }, function (v) { f.kind = v; api.dirty(); }),
        h("label", { class: "lab", text: "時間" }), h("div", { class: "row-line" }, d, t),
        h("div", { class: "acts" },
          h("button", { class: "btn primary", type: "button", text: "儲存", onclick: function () {
            var next = C.edit(n, f, S.ctx());
            if (!next) { err.hidden = false; ta.focus(); return; }
            closeDialog();
            save([next]);
          } }),
          h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }),
          h("span", { class: "grow" }),
          h("button", { class: "btn danger", type: "button", text: "刪除", onclick: function () { closeDialog(); removeWithUndo(n, "這筆日誌"); } }))]);
    });
  }

  // ------------------------------------------------------------ 共用的列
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

  // ------------------------------------------------------------ 那一天
  function viewDay() {
    var today = S.today(), day = state.day, items = S.items();
    var t = C.dayTodos(items, day, today), notes = C.dayNotes(items, day), d = C.parseYmd(day);
    var rel = C.diffDays(today, day);
    var relText = rel === 0 ? "今天" : rel === 1 ? "明天" : rel === -1 ? "昨天" : rel > 0 ? rel + " 天後" : (-rel) + " 天前";

    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" },
        h("h1", { class: "date-num", "aria-label": C.fmtLong(day), text: (d.getMonth() + 1) + "/" + d.getDate() }),
        h("p", { class: "date-sub" }, h("span", { class: "rel", text: relText }), d.getFullYear() + " 年　星期" + C.weekday(day))),
      h("div", { class: "head-tools" },
        rel !== 0 ? h("button", { class: "btn small", type: "button", text: "回到今天", onclick: function () { go("#/day"); } }) : null,
        iconBtn("left", "前一天", function () { go("#/day/" + C.addDays(day, -1)); }),
        iconBtn("right", "後一天", function () { go("#/day/" + C.addDays(day, 1)); }),
        iconBtn("cal", "月曆", openCalendar, "only-narrow"),
        iconBtn("search", "找東西", openFind, "only-phone")));
    T.flick(head, function () { go("#/day/" + C.addDays(day, -1)); }, function () { go("#/day/" + C.addDays(day, 1)); });

    var rows = h("div", { class: "rows" });
    var left = t.open.length + t.late.length;
    add(rows, label("待辦", left ? left + " 項還沒做" : (t.done.length ? "都做完了" : "")));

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

    t.late.forEach(function (x) { add(rows, todoRow(x)); });
    t.open.forEach(function (x) { add(rows, todoRow(x)); });
    if (!left && !t.done.length) add(rows, hint("這一天還沒有待辦。在上面打一項，按 Enter 就記下來。"));
    if (t.done.length) {
      var key = "done:" + day, open = state.fold[key];
      if (open === undefined) open = t.done.length <= 4;
      add(rows, foldRow(key, open, "做完了 " + t.done.length + " 項"));
      if (open) t.done.forEach(function (x) { add(rows, todoRow(x)); });
    }

    add(rows, label("日誌", notes.length ? notes.length + " 筆" : ""));
    notes.forEach(function (n) { add(rows, noteRow(n)); });
    if (!notes.length) add(rows, hint("還沒寫。做了什麼、看到什麼，寫一句就好。用 #A012 這樣的標籤，之後找得到。"));

    var ta = h("textarea", { class: "area", rows: "1", "data-keep": "day-note", maxlength: String(C.MAX.text),
                             placeholder: "寫一筆日誌", "aria-label": "寫一筆日誌", value: draft.note });
    function submitNote() {
      var n = C.makeNote({ text: ta.value, kind: draft.noteKind, date: day }, S.ctx());
      if (!n) { ta.focus(); return; }
      draft.note = "";
      save([n]);
    }
    ta.addEventListener("input", function () { draft.note = ta.value; grow(ta); });
    ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !composing(e)) { e.preventDefault(); submitNote(); } });
    add(rows, h("div", { class: "row add composer" }, h("div", { class: "gut" }, icon("plus")),
                h("div", { class: "body" }, ta,
                  h("div", { class: "tools" }, kindChips(function () { return draft.noteKind; }, function (v) { draft.noteKind = v; }),
                    h("button", { class: "btn primary small", type: "button", text: "記下來", onclick: submitNote })))));
    add(rows, endRow());
    root.setTimeout(function () { if (doc.contains(ta)) grow(ta); }, 0);
    return h("section", { class: "sheet" }, head, rows);
  }

  // ------------------------------------------------------------ 待辦（全部）
  function viewTodos() {
    var today = S.today(), items = S.items(), b = C.todoBuckets(items, today), s = C.stats(items, today);
    var parts = [];
    if (s.today) parts.push("今天 " + s.today + " 項");
    if (s.late) parts.push("逾期 " + s.late + " 項");
    if (s.someday) parts.push("沒排日期 " + s.someday + " 項");
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, h("h1", { class: "title", text: "待辦" }),
        h("p", { class: "subtitle", text: parts.length ? parts.join("　") : "沒有還沒做的事" })));

    var rows = h("div", { class: "rows" });
    var input = h("input", { class: "line-input", type: "text", "data-keep": "list-todo", enterkeyhint: "done", maxlength: String(C.MAX.todo),
                             placeholder: "新增待辦", "aria-label": "新增待辦", value: draft.listTodo });
    var when = h("select", { class: "pick", "aria-label": "排在哪一天" },
      h("option", { value: "today", text: "今天" }), h("option", { value: "tomorrow", text: "明天" }),
      h("option", { value: "none", text: "沒排日期" }), h("option", { value: "pick", text: "選日期…" }));
    when.value = draft.listWhen;
    var date = h("input", { class: "pick", type: "date", "aria-label": "選日期", value: draft.listDate, hidden: draft.listWhen !== "pick" });
    when.addEventListener("change", function () { draft.listWhen = when.value; date.hidden = when.value !== "pick"; if (!date.hidden) date.focus(); });
    date.addEventListener("change", function () { draft.listDate = date.value; });
    function submit() {
      var d = when.value === "today" ? today : when.value === "tomorrow" ? C.addDays(today, 1) : when.value === "pick" ? date.value : "";
      if (when.value === "pick" && !C.isYmd(d)) { date.focus(); return; }
      var text = input.value;
      draft.listTodo = "";
      if (!addTodo(text, d)) { draft.listTodo = text; input.focus(); return; }
      input.value = "";
    }
    input.addEventListener("input", function () { draft.listTodo = input.value; });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); submit(); } });
    add(rows, h("div", { class: "row add" }, h("div", { class: "gut" }, icon("plus")),
                h("div", { class: "body" }, input, when, date, h("button", { class: "btn small", type: "button", text: "新增", onclick: submit }))));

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
      add(rows, hint(b.done.length ? "都做完了。" : "還沒有待辦。在上面打一項，選好哪一天，按 Enter。"));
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

  // ------------------------------------------------------------ 日誌（時間軸）
  function pageRow(p) {
    var first = p.title || p.text.trim().split("\n")[0] || "（空白）";
    var rest = p.title ? p.text.trim() : p.text.trim().split("\n").slice(1).join("\n").trim();
    var row = h("div", { class: "row page tap", "data-id": p.id },
      h("div", { class: "gut" }, p.pin ? icon("pin") : null),
      h("div", { class: "body" }, h("div", { class: "title-line", text: first }),
        rest ? h("div", { class: "excerpt", text: rest.slice(0, 200) }) : null,
        h("div", { class: "meta" }, h("span", { text: C.fmtRel(C.ymd(new Date(p.u)), S.today()) + "改的" }))));
    return tap(row, function () { go("#/book/" + p.id); });
  }

  function viewJournal() {
    var items = S.items(), today = S.today();
    var filtered = !!(state.jq.trim() || state.jkind || state.jtag);
    var days = C.journalDays(items, { q: state.jq, kind: state.jkind, tag: state.jtag });
    var total = 0;
    days.forEach(function (d) { total += d.notes.length; });
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, h("h1", { class: "title", text: "日誌" }),
        h("p", { class: "subtitle", text: filtered ? "找到 " + total + " 筆" : total ? "一共 " + total + " 筆" : "每天寫的都會排在這裡" })));

    var rows = h("div", { class: "rows" });
    var q = h("input", { class: "line-input", type: "search", "data-keep": "journal-q", placeholder: "找日誌、待辦、記事本", "aria-label": "搜尋", value: state.jq });
    var qTimer = 0;
    q.addEventListener("input", function () {
      state.jq = q.value; state.jlimit = 60;
      root.clearTimeout(qTimer);
      qTimer = root.setTimeout(function () { render(true); }, 180);
    });
    add(rows, h("div", { class: "row add" }, h("div", { class: "gut" }, icon("search")), h("div", { class: "body" }, q)));

    var chips = h("div", { class: "chips" });
    add(chips, h("button", { class: "chip", type: "button", "aria-pressed": state.jkind ? "false" : "true", text: "全部",
                             onclick: function () { state.jkind = ""; render(true); } }));
    C.KINDS.forEach(function (k) {
      add(chips, h("button", { class: "chip", type: "button", "aria-pressed": state.jkind === k.id ? "true" : "false", text: k.name,
                               onclick: function () { state.jkind = state.jkind === k.id ? "" : k.id; render(true); } }));
    });
    add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, chips)));

    var tags = C.allTags(items).slice(0, 12);
    if (state.jtag && !tags.some(function (t) { return t.tag.toLowerCase() === state.jtag.toLowerCase(); })) tags.unshift({ tag: state.jtag, n: 0 });
    if (tags.length) {
      var tchips = h("div", { class: "chips" });
      tags.forEach(function (t) {
        var on = state.jtag.toLowerCase() === t.tag.toLowerCase();
        add(tchips, h("button", { class: "chip", type: "button", "aria-pressed": on ? "true" : "false", text: "#" + t.tag,
                                  onclick: function () { state.jtag = on ? "" : t.tag; render(true); } }));
      });
      add(rows, h("div", { class: "row" }, h("div", { class: "gut" }), h("div", { class: "body" }, tchips)));
    }

    var thisYear = today.slice(0, 4);
    days.slice(0, state.jlimit).forEach(function (d) {
      var dd = C.parseYmd(d.date);
      var bits = [(d.date.slice(0, 4) !== thisYear ? d.date.slice(0, 4) + " 年　" : "") + "星期" + C.weekday(d.date)];
      if (d.date === today) bits.push("今天");
      if (d.done) bits.push("做完 " + d.done + " 項待辦");
      var dayRow = h("div", { class: "row day-head tap", "aria-label": "打開 " + C.fmtLong(d.date) },
        h("div", { class: "gut", text: (dd.getMonth() + 1) + "/" + dd.getDate() }),
        h("div", { class: "body" }, bits.map(function (b) { return h("span", { text: b }); })));
      add(rows, tap(dayRow, function () { go("#/day/" + d.date); }));
      d.notes.forEach(function (n) { add(rows, noteRow(n)); });
    });
    if (days.length > state.jlimit) {
      add(rows, tap(h("div", { class: "row fold tap" }, h("div", { class: "gut" }, icon("down")), h("div", { class: "body", text: "再顯示更早的" })),
                    function () { state.jlimit += 60; render(true); }));
    }
    if (!days.length) add(rows, hint(filtered ? "沒有符合的日誌。換個字，或把上面的篩選拿掉。" : "還沒有日誌。到「今天」寫第一筆。"));

    if (state.jq.trim()) {
      var others = C.search(items, state.jq).filter(function (it) { return it.t !== "note"; }).slice(0, 40);
      if (others.length) {
        add(rows, label("待辦和記事本裡也找到", others.length + " 項"));
        others.forEach(function (it) { add(rows, it.t === "todo" ? todoRow(it, { date: true, doneOn: true }) : pageRow(it)); });
      }
    }
    add(rows, endRow());
    return h("section", { class: "sheet" }, head, rows);
  }

  // ------------------------------------------------------------ 記事本
  function viewBook() {
    if (state.pageId) return viewPage();
    var list = C.pages(S.items(), state.bq);
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, h("h1", { class: "title", text: "記事本" }),
        h("p", { class: "subtitle", text: "不跟著日期走的筆記：注意事項、清單、想到的事" })),
      h("div", { class: "head-tools" }, h("button", { class: "btn primary", type: "button", text: "新的一頁", onclick: function () { go("#/book/new"); } })));
    var rows = h("div", { class: "rows" });
    var q = h("input", { class: "line-input", type: "search", "data-keep": "book-q", placeholder: "找標題或內容", "aria-label": "搜尋記事本", value: state.bq });
    var qTimer = 0;
    q.addEventListener("input", function () {
      state.bq = q.value;
      root.clearTimeout(qTimer);
      qTimer = root.setTimeout(function () { render(true); }, 180);
    });
    add(rows, h("div", { class: "row add" }, h("div", { class: "gut" }, icon("search")), h("div", { class: "body" }, q)));
    list.forEach(function (p) { add(rows, pageRow(p)); });
    if (!list.length) add(rows, hint(state.bq.trim() ? "沒有符合的頁面。" : "還沒有筆記。按「新的一頁」開始寫。"));
    add(rows, endRow());
    return h("section", { class: "sheet" }, head, rows);
  }

  function flushEditor() {
    if (!editor) return;
    root.clearTimeout(editor.timer);
    editor.timer = 0;
    var cur = editor.id ? S.map[editor.id] : null;
    if (cur && cur.x) return;
    if (cur) {
      if (cur.title === editor.title.trim() && cur.text === editor.text) return;
      var next = C.edit(cur, { title: editor.title, text: editor.text }, S.ctx());
      if (!next) { editor.say("空白的頁面不會存。要拿掉這一頁請按垃圾桶。"); return; }
      save([next]);
    } else {
      var made = C.makePage({ title: editor.title, text: editor.text }, S.ctx());
      if (!made) return;
      editor.id = made.id;
      state.pageId = made.id;
      save([made]);
      try { root.history.replaceState(null, "", "#/book/" + made.id); } catch (e) { /* 網址沒換也沒關係 */ }
      editor.onCreated();
    }
    editor.say("已儲存");
  }

  function viewPage() {
    var isNew = state.pageId === "new";
    var p = isNew ? null : S.map[state.pageId];
    if (!isNew && (!p || p.x || p.t !== "page")) { state.pageId = ""; return viewBook(); }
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
    var title = h("input", { class: "page-title", type: "text", maxlength: String(C.MAX.title), placeholder: "標題", "aria-label": "標題", value: p ? p.title : "" });
    var text = h("textarea", { class: "page-text", maxlength: String(C.MAX.text), placeholder: "寫在這裡，會自動儲存", "aria-label": "內容", value: p ? p.text : "" });
    editor = { id: p ? p.id : "", title: title.value, text: text.value, timer: 0,
               say: function (m) { saved.textContent = m; },
               onCreated: function () { pinBtn.hidden = delBtn.hidden = false; } };
    function changed() {
      editor.title = title.value; editor.text = text.value;
      saved.textContent = "還沒儲存…";
      root.clearTimeout(editor.timer);
      editor.timer = root.setTimeout(flushEditor, 600);
    }
    title.addEventListener("input", changed);
    text.addEventListener("input", function () { changed(); grow(text); });
    title.addEventListener("keydown", function (e) { if (e.key === "Enter" && !composing(e)) { e.preventDefault(); text.focus(); } });
    var head = h("header", { class: "sheet-head" },
      h("div", { class: "head-main" }, h("button", { class: "btn small", type: "button", onclick: function () { go("#/book"); } }, icon("left"), "記事本")),
      h("div", { class: "head-tools" }, saved, pinBtn, delBtn));
    root.setTimeout(function () { if (doc.contains(text)) { grow(text); if (isNew) title.focus(); } }, 0);
    return h("section", { class: "sheet" }, head, h("div", { class: "editor" }, title, text));
  }

  // ------------------------------------------------------------ 月曆
  function calendar(selected, onPick) {
    var today = S.today();
    var wrap = h("div", { class: "cal" });
    function paint() {
      var ym = state.calMonth || (selected || today).slice(0, 7);
      var y = +ym.slice(0, 4), m = +ym.slice(5, 7);
      var marks = C.monthMarks(S.items(), y, m);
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
          dots = h("span", { class: "dots" }, mk.open ? h("span", { class: "dot open" }) : null, mk.done ? h("span", { class: "dot done" }) : null,
                   mk.notes ? h("span", { class: "dot" }) : null);
        }
        var said = C.fmtLong(d) + (mk ? "：" + [mk.open ? mk.open + " 項待辦" : "", mk.done ? "做完 " + mk.done + " 項" : "", mk.notes ? mk.notes + " 筆日誌" : ""].filter(Boolean).join("、") : "");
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
    add($side, h("div", { class: "panel" }, h("h2", { text: "今天" }),
      h("div", { class: "nums" },
        h("div", null, h("b", { text: String(s.today) }), "還沒做"),
        h("div", { class: s.late ? "warn" : "" }, h("b", { text: String(s.late) }), "逾期"),
        h("div", null, h("b", { text: String(s.done) }), "做完"))));
    var tags = C.allTags(S.items()).slice(0, 16);
    if (tags.length) {
      var chips = h("div", { class: "chips" });
      tags.forEach(function (t) {
        add(chips, h("button", { class: "chip", type: "button", text: "#" + t.tag,
                                 onclick: function () { state.jtag = t.tag; state.jq = ""; state.jkind = ""; go("#/journal"); } }));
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
    el.setAttribute("data-tone", pick(TONES, S.getPref("tone", "")));
    var meta = doc.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", root.getComputedStyle(el).getPropertyValue("--top").trim() || "#ffffff");
  }

  // 名字給人看、代號寫在 style.css（data-look、data-tone）；第一個是預設
  var LOOKS = [["book", "筆記本"], ["cute", "可愛風"]];
  var TONES = [["red", "胭脂"], ["sakura", "櫻花"], ["mint", "薄荷"], ["sky", "天空"], ["lavender", "薰衣草"], ["honey", "蜂蜜"]];
  var SIZES = [["s", "小", .9], ["m", "標準", 1], ["l", "大", 1.12], ["xl", "特大", 1.25]];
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
    return h("div", { class: "pick-row" }, h("span", { class: "lab", text: title }), chips);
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
      (root.DAYBOOK_NEWS || []).slice(0, 5).forEach(function (v) {
        add(dlg, h("h3", { class: "news-v", text: "v" + v.version + "　" + v.date }));
        add(dlg, h("ul", { class: "news" }, v.notes.map(function (n) { return h("li", { text: n }); })));
      });
      add(dlg, h("div", { class: "acts" }, h("span", { class: "grow" }), h("button", { class: "btn", type: "button", "data-first": true, text: "關閉", onclick: closeDialog })));
    });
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
    $tip.textContent = "";
    $tip.hidden = true;
    if (at === "app" || at === "other" || S.getPref("tip-" + at, "")) return;
    var ios = !/Android/.test(root.navigator.userAgent), url = root.location.origin + root.location.pathname;
    var say = at === "inapp" ? ["請改用 " + (ios ? "Safari" : "Chrome") + " 開", "現在是在別的 App 裡面打開的，這裡沒有「加入主畫面」。按「複製網址」，到 " + (ios ? "Safari" : "Chrome") + " 貼上打開。"]
      : at === "ios" ? ["先加到主畫面再開始記", "按瀏覽器的「分享」（方框往上的箭頭），選「加入主畫面」，以後從那個圖示打開。在這裡記的不會自己搬到主畫面那一個。"]
      : ["加到主畫面", "像 App 一樣打開，沒有網路也能用。按瀏覽器右上角的選單，選「安裝應用程式」或「加到主畫面」。"];
    add($tip, h("div", { class: "tip-body" }, h("b", { text: say[0] }), h("p", { text: say[1] }),
      at === "inapp" ? h("button", { class: "btn small primary", type: "button", text: "複製網址", onclick: function () { copy(url, "已複製，到 " + (ios ? "Safari" : "Chrome") + " 貼上"); } }) : null,
      at === "android" && installer ? h("button", { class: "btn small primary", type: "button", text: "安裝", onclick: function () { var x = installer; installer = null; x.prompt(); renderTip(); } }) : null));
    add($tip, iconBtn("close", "不用再提醒", function () { S.setPref("tip-" + at, "1"); renderTip(); }));
    $tip.hidden = false;
  }

  // ------------------------------------------------------------ 「＋」快速記一筆：在哪一頁都能記
  function openQuick(kind) {
    if (kind) draft.quick = kind;
    var day = state.view === "day" ? state.day : S.today(), date = day, dayText = C.fmtRel(day, S.today());
    openDialog("記一筆", function (dlg, api) {
      var ta = h("textarea", { class: "box-input", rows: "2", "data-first": true, "aria-label": "內容", value: draft.quickText });
      var tabs = h("div", { class: "seg", role: "group", "aria-label": "記成什麼" }), more = h("div"), saveBtn;
      function paint() {
        var todo = draft.quick === "todo";
        tabs.textContent = ""; more.textContent = "";
        [["todo", "待辦"], ["note", "日誌"]].forEach(function (p) {
          add(tabs, h("button", { type: "button", "aria-pressed": draft.quick === p[0] ? "true" : "false", text: p[1], onclick: function () { draft.quick = p[0]; paint(); ta.focus(); } }));
        });
        ta.setAttribute("placeholder", todo ? "要做什麼" : "做了什麼、看到什麼");
        ta.setAttribute("maxlength", String(todo ? C.MAX.todo : C.MAX.text));
        ta.setAttribute("enterkeyhint", todo ? "done" : "enter");
        if (todo) add(more, [h("label", { class: "lab", text: "哪一天" }), whenChips(function () { return date; }, function (v) { date = v; }, null)]);
        else add(more, [h("label", { class: "lab", text: "種類（記在" + dayText + "）" }), kindChips(function () { return draft.noteKind; }, function (v) { draft.noteKind = v; })]);
      }
      function submit() {
        var text = ta.value, it = draft.quick === "todo" ? C.makeTodo({ text: text, date: date }, S.ctx()) : C.makeNote({ text: text, kind: draft.noteKind, date: day }, S.ctx());
        if (!it) { ta.focus(); return; }
        draft.quickText = "";
        closeDialog();
        save([it]);
        T.tick();
        toast(it.t === "todo" ? "已加到" + (it.date ? C.fmtRel(it.date, S.today()) : "沒排日期") + "的待辦" : "已記到" + dayText + "的日誌");
      }
      ta.addEventListener("input", function () { draft.quickText = ta.value; grow(ta); });      // 關掉再打開，打到一半的字還在
      ta.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !composing(e) && (draft.quick === "todo" ? !e.shiftKey : e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
      });
      saveBtn = h("button", { class: "btn primary", type: "button", text: "記下來", onclick: submit });
      add(dlg, [tabs, ta, more, h("div", { class: "acts" }, saveBtn, h("button", { class: "btn", type: "button", text: "取消", onclick: closeDialog }))]);
      paint();
    });
  }

  // ------------------------------------------------------------ 找東西（Ctrl K）：頁面、動作、日期、全部的內容
  function openFind() {
    openDialog("找東西", function (dlg) {
      var q = h("input", { class: "box-input", type: "search", "data-first": true, enterkeyhint: "go", autocomplete: "off",
                           placeholder: "內容、標籤，或日期（12/25、明天）", "aria-label": "找東西" });
      var list = h("div", { class: "find", role: "listbox", "aria-label": "結果" }), hits = [], at = 0;
      dlg.classList.add("finder");
      var fixed = [
        ["plus", "新的待辦", function () { openQuick("todo"); }], ["plus", "新的日誌", function () { openQuick("note"); }], ["plus", "新的一頁記事", function () { go("#/book/new"); }],
        ["day", "今天", function () { go("#/day"); }], ["todos", "待辦", function () { go("#/todos"); }], ["journal", "日誌", function () { go("#/journal"); }],
        ["book", "記事本", function () { go("#/book"); }], ["gear", "設定、備份", function () { go("#/settings"); }], ["gear", "這版有哪些新功能", openNews]];
      function results(text) {
        var s = text.trim(), today = S.today(), out = [], d = C.readDate(s, today);
        if (d) out.push(["cal", C.fmtLong(d), function () { go("#/day/" + d); }]);
        fixed.forEach(function (f) { if (!s || f[1].indexOf(s) >= 0) out.push(f); });
        if (s) {
          C.search(S.items(), s).slice(0, 30).forEach(function (it) {
            var line = (it.title || it.text).trim().split("\n")[0];
            if (it.t === "page") out.push(["book", line, function () { go("#/book/" + it.id); }, "記事本"]);
            else if (it.t === "note") out.push(["journal", line, function () { go("#/day/" + it.date); }, C.fmtRel(it.date, today)]);
            else out.push([it.done ? "check" : "todos", line, function () { openTodo(it.id); }, it.date ? C.fmtRel(it.date, today) : "沒排日期"]);
          });
        }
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
          add(list, h("button", { type: "button", role: "option", onclick: function () { closeDialog(); x[2](); } }, icon(x[0]), h("span", { class: "t", text: x[1] }), x[3] ? h("span", { class: "s", text: x[3] }) : null));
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
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key).toLowerCase() === "k") { e.preventDefault(); if (!$layer.firstChild) openFind(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || composing(e) || $layer.firstChild) return;
    var a = doc.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
    var k = String(e.key).toLowerCase(), pages = { "1": "#/day", "2": "#/todos", "3": "#/journal", "4": "#/book", "5": "#/settings", t: "#/day" };
    if (pages[k]) go(pages[k]);
    else if (k === "n") openQuick("todo");
    else if (k === "j") openQuick("note");
    else if (k === "/") openFind();
    else if (state.view === "day" && k === "arrowleft") go("#/day/" + C.addDays(state.day, -1));
    else if (state.view === "day" && k === "arrowright") go("#/day/" + C.addDays(state.day, 1));
    else return;
    e.preventDefault();
  }

  function giveFile(name, text, mime) {
    var blob = new root.Blob([text], { type: mime });
    var coarse = root.matchMedia && root.matchMedia("(pointer: coarse)").matches;
    try {
      if (coarse && root.File && root.navigator.canShare) {            // 手機：跳出分享（AirDrop、存到檔案…）
        var file = new root.File([blob], name, { type: mime });
        if (root.navigator.canShare({ files: [file] })) {
          root.navigator.share({ files: [file], title: name }).catch(function () {});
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
  }

  function importFile(file) {
    var reader = new root.FileReader();
    reader.onload = function () {
      S.importText(String(reader.result || "")).then(function (r) {
        toast(r.added ? "匯入完成：新增或更新 " + r.added + " 項" + (r.skipped ? "，" + r.skipped + " 項看不懂略過" : "") : "匯入完成：這個檔裡的內容這台裝置都已經有了");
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

  function viewSettings() {
    var head = h("header", { class: "sheet-head" }, h("div", { class: "head-main" }, h("h1", { class: "title", text: "設定" })));
    var box = h("div");

    function look(key) { return function (v) { S.setPref(key, v); applyTheme(); }; }
    add(box, h("div", { class: "set" }, h("h2", { text: "外觀" }),
      pickRow("深淺", [["auto", "跟著系統"], ["light", "淺色"], ["dark", "深色"]], S.getPref("theme", "auto"), look("theme")),
      pickRow("風格", LOOKS, pick(LOOKS, S.getPref("look", "")), look("look")),
      pickRow("顏色", TONES, pick(TONES, S.getPref("tone", "")), look("tone"), "tone"),
      T.coarse() ? pickRow("字級", SIZES, S.getPref("text", "m"), function (v) { S.setPref("text", v); applySize(); }) : null));

    if (S.mode === "pc") {
      var info = S.info || {};
      add(box, h("div", { class: "set" }, h("h2", { text: "資料放在這台電腦的哪裡" }),
        h("p", { text: "待辦、日誌、記事本都存在下面這個資料夾，不會上傳。把它換到 Synology Drive 這類同步資料夾，家裡和實驗室的電腦就會看到同一份。" }),
        h("p", { class: "path", text: info.dataDir || "" }),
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
      if (info.phoneUrl) {
        add(box, h("div", { class: "set" }, h("h2", { text: "手機版" }),
          h("div", { class: "qr-row" }, qr(info.phoneUrl), h("div", null,
            h("p", { text: "用手機的相機掃這個 QR code，在 Safari（iPhone）或 Chrome（Android）打開，再加到主畫面。" }),
            h("p", { class: "path", text: info.phoneUrl }),
            h("p", { text: "手機和這台電腦的資料是分開的，用下面的備份檔互傳。" }),
            h("button", { class: "btn", type: "button", text: "複製網址", onclick: function () { copy(info.phoneUrl, "已複製手機版的網址"); } })))));
      }
    } else {
      var standalone = where() === "app";
      var keep = h("p", { text: "" });
      S.persisted().then(function (ok) {
        if (ok === true) keep.textContent = "這個瀏覽器已經答應不會自己清掉這些資料。";
        else if (ok === false && !standalone) keep.textContent = "還沒加到主畫面時，瀏覽器太久沒開可能會自己清掉資料。重要的內容請定期匯出備份。";
      });
      add(box, h("div", { class: "set" }, h("h2", { text: "資料放在這台裝置" }),
        h("p", { text: "待辦、日誌、記事本都存在這台裝置的瀏覽器裡。沒有帳號，不會上傳到任何地方，別人的裝置看不到。" }), keep,
        standalone ? null : h("div", null,
          h("p", { text: "加到主畫面以後像 App 一樣打開，沒有網路也能用：" }),
          h("ol", null, h("li", { text: "iPhone：用 Safari 打開這一頁，按下面中間的「分享」，選「加入主畫面」。" }),
            h("li", { text: "Android：按瀏覽器右上角的選單，選「安裝應用程式」或「加到主畫面」。" })))));
    }

    var fileInput = h("input", { type: "file", accept: ".json,application/json", hidden: true, "aria-label": "選備份檔" });
    fileInput.addEventListener("change", function () { if (fileInput.files && fileInput.files[0]) importFile(fileInput.files[0]); fileInput.value = ""; });
    var day = S.today();
    add(box, h("div", { class: "set" }, h("h2", { text: "備份，和搬到另一台裝置" }),
      h("p", { text: "匯出的備份檔有全部的內容。在另一台裝置按「匯入備份檔」會合併進去：兩邊都有的留比較新的那一版，不會蓋掉另一邊多出來的。手機和電腦之間現在就是這樣互傳。" }),
      h("div", { class: "acts" },
        h("button", { class: "btn primary", type: "button", text: "匯出備份檔", onclick: function () { giveFile("daybook-backup-" + day + ".json", S.exportText(), "application/json"); } }),
        h("button", { class: "btn", type: "button", text: "匯入備份檔", onclick: function () { fileInput.click(); } }),
        h("button", { class: "btn", type: "button", text: "匯出成 Markdown", onclick: function () { giveFile("daybook-" + day + ".md", C.toMarkdown(S.items()), "text/markdown"); } }),
        fileInput)));

    var ver = (S.mode === "pc" && S.info && S.info.version) || root.DAYBOOK_VERSION || "";
    add(box, h("div", { class: "set" }, h("h2", { text: "關於" }),
      h("p", { text: "Daybook v" + ver + (S.mode === "pc" ? "（電腦版）" : "（手機／瀏覽器版）") }),
      h("p", { text: "這個程式不會連到任何伺服器：沒有帳號、沒有統計、沒有廣告。每個人的 Daybook 都是各自獨立的。" }),
      S.mode === "pc" ? h("p", { text: "更新：從 Yeep Hub 更新，或重新下載。手機版在有網路時會自己換成新版。" }) : null,
      h("div", { class: "acts" }, h("button", { class: "btn", type: "button", text: "這版有哪些新功能", onclick: openNews }))));
    if (!T.coarse()) {
      add(box, h("div", { class: "set" }, h("h2", { text: "鍵盤快捷鍵" }), h("dl", { class: "keys" },
        [["Ctrl K", "找東西、跳到某一天"], ["N", "新的待辦"], ["J", "新的日誌"], ["T", "回到今天"], ["← →", "前一天、後一天"], ["1 – 5", "切換頁面"], ["Ctrl ＋ －", "放大、縮小"]].map(function (k) {
          return h("div", null, h("dt", { text: k[0] }), h("dd", { text: k[1] }));
        }))));
    }
    return h("section", { class: "sheet" }, head, box);
  }

  // ------------------------------------------------------------ 畫出來
  function route() {
    var p = (root.location.hash || "").replace(/^#\/?/, "").split("/");
    var v = p[0] || "day";
    state.pageId = "";
    if (v === "todos" || v === "journal" || v === "settings") state.view = v;
    else if (v === "book") { state.view = "book"; state.pageId = p[1] && /^[a-z0-9]{3,32}$/.test(p[1]) ? p[1] : ""; }
    else { state.view = "day"; state.day = C.isYmd(p[1]) ? p[1] : S.today(); }
  }

  function renderNav() {
    var links = doc.querySelectorAll("#nav a[data-nav]");
    for (var i = 0; i < links.length; i++) {
      var on = links[i].getAttribute("data-nav") === state.view;
      if (on) links[i].setAttribute("aria-current", "page"); else links[i].removeAttribute("aria-current");
    }
    var names = { day: "", todos: "待辦", journal: "日誌", book: "記事本", settings: "設定" };
    doc.title = (state.view === "day" ? C.fmtShort(state.day) : names[state.view]) + "｜Daybook";
  }

  function renderBanner() {
    $banner.hidden = !S.problem;
    $banner.textContent = S.problem || "";
  }

  function render(keep) {
    var y = root.scrollY, key = null, act = doc.activeElement;
    if (keep && act && act.getAttribute) key = act.getAttribute("data-keep");
    var view = state.view === "todos" ? viewTodos() : state.view === "journal" ? viewJournal() : state.view === "book" ? viewBook()
      : state.view === "settings" ? viewSettings() : viewDay();
    if (!keep) view.classList.add("enter");
    $main.textContent = "";
    $main.appendChild(view);
    renderNav();
    renderBanner();
    $fab.hidden = state.view === "settings" || !!(state.view === "book" && state.pageId);
    renderSide();
    if (keep) {
      root.scrollTo(0, y);
      if (key) { var el = $main.querySelector('[data-keep="' + key + '"]'); if (el) { el.focus(); caretEnd(el); } }
    } else {
      root.scrollTo(0, state.view === "day" || state.pageId ? 0 : scrolls[state.view] || 0);
      doc.documentElement.classList.remove("fab-away");
    }
  }

  function onRoute() {
    if (!state.pageId) scrolls[state.view] = root.scrollY;
    flushEditor();
    editor = null;
    closeDialog();
    state.calMonth = "";
    route();
    render(false);
  }

  function onData(why) {
    if (state.view === "book" && state.pageId && editor && why === "save") { renderBanner(); renderSide(); return; }   // 正在打字：不重畫編輯的那一頁
    render(true);
  }

  function followHub() {                                       // Yeep Hub 帶著資料打開：哪一天、哪個標籤
    var g = S.go;
    S.go = null;
    applyTheme();                                              // Yeep Hub 的深淺色可能剛換
    if (!g) return;
    if (g.date && C.isYmd(g.date)) go("#/day/" + g.date);
    else if (g.tag) { state.jtag = String(g.tag).slice(0, 30); state.jq = ""; state.jkind = ""; go("#/journal"); }
    else if (g.view === "todos" || g.view === "journal" || g.view === "book") go("#/" + g.view);
  }

  function tick() {                                            // 過了午夜：「今天」那一頁跟著換
    var today = S.today();
    if (today === lastToday) return;
    var was = lastToday;
    lastToday = today;
    if (state.view === "day" && state.day === was) { go("#/day"); return; }
    render(true);
  }

  function start() {
    $main = doc.getElementById("main"); $side = doc.getElementById("side"); $layer = doc.getElementById("layer");
    $toast = doc.getElementById("toast"); $banner = doc.getElementById("banner"); $tip = doc.getElementById("tip"); $fab = doc.getElementById("fab");
    var icons = doc.querySelectorAll("[data-ico]");
    for (var i = 0; i < icons.length; i++) icons[i].appendChild(svg(icons[i].getAttribute("data-ico")));
    applyTheme();
    applySize();
    try { root.history.scrollRestoration = "manual"; } catch (e) { /* 舊的瀏覽器 */ }
    T.keyboard();
    T.scrollAway();
    $fab.addEventListener("click", function () { openQuick(); });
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
    doc.addEventListener("focusout", function (e) { if (e.target.removeAttribute) e.target.removeAttribute("data-moved"); });
    doc.addEventListener("keydown", function (e) {
      if (T.typing(e.target)) e.target.setAttribute("data-moved", "1");       // 已經開始打字或移動游標：不要再搬
      if (e.key === "Escape" && $layer.firstChild) closeDialog(); else keys(e);
    });
    root.addEventListener("hashchange", onRoute);
    root.addEventListener("resize", function () { renderSide(); });
    root.addEventListener("pagehide", function () { flushEditor(); if (S.mode === "pc") S.pc.bye(); });
    doc.addEventListener("visibilitychange", function () {
      if (doc.visibilityState === "hidden") { flushEditor(); return; }
      tick();
      if (S.mode === "pc") S.refresh().then(followHub);
    });
    root.addEventListener("focus", function () { if (S.mode === "pc") S.refresh().then(followHub); });

    S.init().then(function () {
      lastToday = S.today();
      applyTheme();
      S.onChange(onData);
      route();
      render(false);
      renderTip();
      newsToast();
      root.setInterval(tick, 30000);
      if (S.mode === "pc") {
        S.pc.alive();
        root.setInterval(function () { S.pc.alive(); }, 15000);
        S.refresh().then(followHub);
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
