/* 背景和頭像的畫面（v0.51.0）：今天這一頁放哪一張由 album.js 算，這裡只管畫、換、調位置。app.js 把會用到的小工具交進來（k）。 */
(function (root) {
  "use strict";
  var A = root.DaybookAlbum, M = root.DaybookMoving, S = root.DaybookStore, P = root.DaybookPics, C = root.DaybookCore, doc = root.document;

  root.DaybookAlbumView = function (k) {
    var h = k.h, add = k.add, icon = k.icon, V = {}, bad = {}, soft = {}, faces = {}, shown = { bg: "", av: "", page: "" }, pin = null, busy = "", more = false;
    var PLACE = [["page", "整頁"], ["soft", "整頁糊掉，標題清楚"], ["head", "只在標題"]], HOW = [["day", "每天換"], ["page", "每一頁固定一張"], ["one", "都用同一張"]];
    var SIZE = [["s", "小", 40], ["", "中", 52], ["l", "大", 68], ["0", "不要", 0]];
    var reduced = root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // ---------------------------------------------------------- 現在是哪一頁、放哪一張
    var SAME = { tag: "samples", cv: "book", vault: "book", plan: "week", monthly: "todos" };
    function pageOf() { var v = k.state.view; v = SAME[v] || v; return A.PAGES.indexOf(v) >= 0 ? v : "day"; }
    function pageName(p) { return { day: "今天", todos: "待辦", journal: "日誌", lit: k.words().lit.name, samples: k.words().unit, book: "記事本", week: "每週回顧、排一週", settings: "設定" }[p]; }
    function okBig(id) { return !bad[id] && A.can(id); }
    function okSmall(id) { return !bad[id] && A.can(id, true); }
    V.on = function () { return S.getPref("bg", "") !== "0" && (S.getPref("bg", "") === "1" || V.shared()) && A.ready && A.pool(A.book, "bg").length > 0; };
    V.place = function () { var v = S.getPref("pic-place", ""); return PLACE.some(function (x) { return x[0] === v; }) ? v : "page"; };
    function bgNow() { return V.on() ? (pin && pin.bg) || A.bg(A.book, pageOf(), S.today(), okBig) : ""; }
    function size() { var v = S.getPref("pic-av", ""), s = 52; SIZE.forEach(function (x) { if (x[0] === v) s = x[2]; }); return s; }
    function avNow() { return A.ready && size() ? (pin && pin.av) || A.av(A.book, pageOf(), S.today(), okSmall) : ""; }
    function fit(img, pos) { var at = pos[0] + "% " + pos[1] + "%"; img.style.objectPosition = at; img.style.transformOrigin = at; img.style.transform = pos[2] > 100 ? "scale(" + pos[2] / 100 + ")" : ""; }
    function posOf(id, what) { return (A.book[id] && A.book[id][what]) || A.MID; }

    /** 「跟著圖片」的顏色：看今天「今天」那一頁的背景（整天、每一頁都同一套，不會一換頁就換顏色）；沒有背景就看頭像。 */
    V.hue = function () {
      if (!A.ready) return null;
      var id = V.on() ? A.bg(A.book, "day", S.today()) || A.pool(A.book, "bg")[0] : A.av(A.book, "day", S.today()), m = id && A.book[id] && A.book[id].m;
      return m ? { h: m.h, s: m.s } : null;
    };
    V.ready = function () { return A.ready; };
    V.has = function () { return A.ready && A.photos(A.book).length > 0; };
    /** 狀態列的顏色：照片上緣的顏色（照片在最上面的時候）。 */
    V.top = function () {
      var id = shown.bg, m = id && A.book[id] && A.book[id].m, dark = doc.documentElement.getAttribute("data-theme") === "dark";
      if (!m || !V.on() || (V.place() === "head" && !doc.querySelector(".sheet-head.pic"))) return "";
      if (V.place() !== "head") return A.edge(edge.id === id && edge.c ? edge.c : A.rgb(m.t), dark);
      var a = A.shade(m), c = A.rgb(m.t);
      return doc.querySelector(".sheet-head.pic") && root.innerWidth < 760 && !k.isGem() ? "#" + c.map(function (v, i) { return ("0" + Math.round(v * (1 - a) + [10, 14, 24][i] * a).toString(16)).slice(-2); }).join("") : A.edge(c, dark);
    };
    var edge = { id: "", c: null };
    /** 畫面上看到的那張照片最上面是什麼顏色（裁過、移過、放大過以後的）。 */
    function edgeOf(img, box) {
      var iw = img.naturalWidth, ih = img.naturalHeight, w = box.clientWidth, hh = box.clientHeight, c = doc.createElement("canvas"), g, px, s, z, x, y, out = [0, 0, 0], i;
      if (!iw || !w || !hh) return null;
      s = Math.max(w / iw, hh / ih); z = (/scale\(([\d.]+)\)/.exec(img.style.transform) || [0, 1])[1];
      x = (parseFloat(img.style.objectPosition) || 0) / 100; y = (parseFloat(String(img.style.objectPosition).split(" ")[1]) || 0) / 100;
      var vw = w / s / z, vh = hh / s / z;                     // 看得到的那一塊，換成照片自己的大小
      c.width = 16; c.height = 1; g = c.getContext("2d");
      try { g.drawImage(img, (iw - vw) * x, (ih - vh) * y, vw, Math.max(1, vh * .04), 0, 0, 16, 1); px = g.getImageData(0, 0, 16, 1).data; } catch (e) { return null; }
      for (i = 0; i < px.length; i++) if (i % 4 < 3) out[i % 4] += px[i] / 16;
      return out.map(Math.round);
    }

    // ---------------------------------------------------------- 畫
    function broke(id) { if (!id || bad[id]) return; bad[id] = 1; root.setTimeout(function () { V.paint(); }, 0); }      // 這台拿不到：先跳過，換下一張；連上了再試
    V.again = function () { bad = {}; V.paint(); };
    /** 另一台改了、或今天的照片剛下載好。正在打字、開著小視窗時只換底下的照片，頁面不重畫。 */
    V.synced = function () { bad = {}; if (k.busy()) { V.page(null); return; } k.applyTheme(); k.render(true); };
    function blurred(id) { return soft[id] || (soft[id] = A.blob(id, true).then(function (b) { return b ? P.mood(b).then(function (m) { return m.soft; }) : ""; }, function () { return ""; })); }

    /** 整頁的底：新的那張讀好、解開了才換過去，不會先白一下。 */
    function paintBg(id) {
      var $bg = doc.getElementById("bg"), el = doc.documentElement, where = V.place(), all = !!id && where !== "head", key = all ? id + "|" + where + "|" + posOf(id, "pos").join() : "";
      $bg.hidden = !all;
      el.classList.toggle("has-bg", all);
      if (all) el.setAttribute("data-pic", where); else el.removeAttribute("data-pic");
      glass(all ? id : "");
      if ($bg.getAttribute("data-key") === key) return;
      $bg.setAttribute("data-key", key);
      if (!all) { $bg.textContent = ""; return; }
      (where === "soft" ? blurred(id) : A.url(id)).then(function (url) {
        if ($bg.getAttribute("data-key") !== key) return;
        if (!url) { $bg.setAttribute("data-key", ""); broke(id); return; }
        var img = h("img", { alt: "", src: url });
        fit(img, posOf(id, "pos"));
        function put() {
          if ($bg.getAttribute("data-key") !== key) return;
          var old = [].slice.call($bg.children), pic = h("div", { class: "bg-pic" }, img);
          if (old.length && !reduced) pic.classList.add("come");
          $bg.appendChild(pic);
          fitBg(pic, id, where);
          k.barColour();
          root.setTimeout(function () { old.forEach(function (x) { x.remove(); }); }, old.length && !reduced ? 320 : 0);
        }
        img.addEventListener("error", function () { $bg.setAttribute("data-key", ""); broke(id); });
        if (img.decode) img.decode().then(put, function () { if (img.complete && img.naturalWidth) put(); else { $bg.setAttribute("data-key", ""); broke(id); } }); else img.addEventListener("load", put);
      });
    }

    /** 橫的照片在直的畫面：整張放在最上面，下面用同一張模糊的補滿（和 Tallomi 一樣，不硬裁、不放大到糊掉）。畫面轉向、改大小時再算一次。 */
    function wide(img, box) { return S.getPref("pic-fit", "") !== "cover" && A.whole(img.naturalWidth, img.naturalHeight, box.clientWidth, box.clientHeight); }
    function fitBg(pic, id, where) {
      var img = pic.querySelector("img:not(.fill)"), on = where !== "soft" && wide(img, pic), pos = posOf(id, "pos");
      pic.classList.toggle("whole", on);
      fit(img, on ? [pos[0], pos[1], 100] : pos);
      if (on && !pic.querySelector(".fill")) blurred(id).then(function (u) { if (u && !pic.querySelector(".fill")) pic.insertBefore(h("img", { class: "fill", alt: "", src: u }), img); });
      edge = { id: id, c: edgeOf(img, img) };
    }
    root.addEventListener("resize", function () {
      var pic = doc.querySelector("#bg > .bg-pic:last-child");
      if (!pic || !shown.bg || !V.on() || V.place() === "head") return;
      fitBg(pic, shown.bg, V.place());
      k.barColour();
    });

    /** 卡片要多實：量過這張照片最暗（深色模式最亮）的地方，算到字都還看得清楚；自己拉過就照拉的。 */
    function glass(id) {
      var el = doc.documentElement;
      ["--pane", "--see", "--shade"].forEach(function (x) { el.style.removeProperty(x); });
      if (!id) return;
      var css = root.getComputedStyle(el), dark = el.getAttribute("data-theme") === "dark", card = rgbOf(css.getPropertyValue("--sheet")) || (dark ? [24, 32, 38] : [255, 255, 255]);
      var inks = ["--ink", "--ink-2", "--ink-3", "--margin-ink", "--late"].map(function (n) { return rgbOf(css.getPropertyValue(n)); }).filter(Boolean);
      var auto = A.cover(A.book[id] && A.book[id].m, card, inks, dark), own = +S.getPref("pic-see", ""), a = own >= 30 ? Math.min(100, own) / 100 : auto;
      V.auto = Math.round(auto * 100);
      el.style.setProperty("--see", "rgba(" + card.join(", ") + ", " + a + ")");
      if (k.isGem()) el.style.setProperty("--pane", "rgba(" + card.join(", ") + ", " + a + ")");
      el.style.setProperty("--shade", String(A.shade(A.book[id] && A.book[id].m)));
    }
    V.tint = function () { if (shown.bg && V.place() !== "head") glass(shown.bg); };
    function rgbOf(v) { v = String(v || "").trim(); if (/^#[0-9a-f]{3}$/i.test(v)) v = "#" + v[1] + v[1] + v[2] + v[2] + v[3] + v[3]; return /^#[0-9a-f]{6}$/i.test(v) ? A.rgb(v.toLowerCase()) : null; }

    /** 標題那一塊：放清楚的照片（「整頁」時「今天」最上面直接透出後面那張），旁邊放圓的頭像。view 是剛畫好的那一頁。 */
    V.page = function (view) {
      var head = view && view.querySelector(".sheet-head"), inner = !!k.state.pageId || !!k.state.litId || k.state.view === "vault", id = bgNow(), av = avNow(), where = V.place();
      paintBg(id);
      shown = { bg: id, av: av, page: pageOf() };
      if (head && id && !inner && (where !== "page" || head.classList.contains("hero"))) {
        head.classList.add("pic");
        head.style.setProperty("--shade", String(A.shade(A.book[id] && A.book[id].m, where === "page" ? 3 : 4.5)));      // 「整頁」：直接放在照片上的只有很大的日期，其他的字都有自己的底
        var art = head.querySelector(".hero-art") || head.insertBefore(h("div", { class: "hero-art" }), head.firstChild);
        art.textContent = "";
        art.removeAttribute("title");
        if (where !== "page") {
          var img = h("img", { class: "hero-pic", alt: "" });
          fit(img, posOf(id, "pos"));
          art.appendChild(img);
          A.url(id).then(function (url) { if (url) img.src = url; else broke(id); });
        } else head.classList.add("thru");
      }
      if (head && av && !inner) avatar(head, av);
      if (head && !inner && (id || av) && !head.querySelector(".peek-btn")) {
        var eye = h("button", { class: "icon-btn peek-btn", type: "button", "aria-label": "欣賞背景", title: "把畫面收起來，只看照片", onclick: function () { V.peek("bg"); } }, icon("picture"));
        head.classList.add("has-peek");
        head.appendChild(eye);
      }
      ahead();
    };
    // ---------------------------------------------------------- 會動的頭像（moving.js 做的格子圖，一排八格）
    function isFilm(id) { return !!(A.book[id] && A.book[id].f); }
    V.still = function () { return reduced || S.getPref("pic-still", "") === "1"; };
    var seen = root.IntersectionObserver ? new root.IntersectionObserver(function (l) { l.forEach(function (e) { e.target.classList.toggle("film-stop", !e.isIntersecting); }); }) : null;
    /** 先放第一格；格子圖解開了才疊上去開始動。捲到看不到、整個視窗藏起來就停（CSS）。 */
    function film(id, none) {
      var f = A.book[id].f, one = h("img", { alt: "" }), box = h("span", { class: "film", "data-film": id }, one);
      A.url(id, true).then(function (u) { if (u) one.src = u; else if (none) none(); });
      if (V.still()) return box;
      A.url(id).then(function (u) {
        if (!u) return;
        var strip = h("img", { alt: "", src: u });
        function go() {
          box.style.setProperty("--rows", String(f[0] / 8));
          box.style.setProperty("--line", f[1] * 8 + "ms");
          box.style.setProperty("--all", f[0] * f[1] + "ms");
          add(box, h("span", { class: "reel" }, strip));
          if (seen) seen.observe(box);
        }
        if (strip.decode) strip.decode().then(go, function () { /* 解不開：留著第一格 */ }); else strip.addEventListener("load", go);
      });
      return box;
    }
    /** 頭像：同一張就用同一個，重畫、換頁時不會先空一下。 */
    function avatar(head, id) {
      var s = size(), img = faces[id], main = head.querySelector(".head-main"), m = A.book[id] && A.book[id].m;
      function none() { delete faces[id]; broke(id); }
      if (!main) return;
      if (!img && isFilm(id)) img = faces[id] = film(id, none);
      else if (!img) { img = faces[id] = h("img", { alt: "" }); A.url(id, true).then(function (url) { if (url) img.src = url; else none(); }); }
      if (!isFilm(id)) fit(img, posOf(id, "cut"));
      var b = h("button", { class: "av", type: "button", "data-keep": "av", "aria-label": "頭像：看大圖、換一張", title: "看大圖、換一張", onclick: function () { V.peek("av"); } }, img);
      if (m) b.style.background = m.t;
      head.classList.add("has-av");
      head.style.setProperty("--av", s + "px");
      main.insertBefore(b, main.firstChild);
    }
    V.paint = function () {                                    // 只換照片，頁面不重畫
      var view = doc.querySelector("#main > .sheet, #main > section"), head = view && view.querySelector(".sheet-head");
      if (!view) return;
      if (!head || shown.bg !== bgNow() || shown.av !== avNow()) { k.render(true); return; }
      V.page(null);
    };

    /** 今天其他頁要用的先讀好，換頁就不用等。畫面先、照片後。 */
    var aheadT = 0;
    function ahead() {
      root.clearTimeout(aheadT);
      if (!V.on() && !avNow()) return;
      aheadT = root.setTimeout(function () {
        var w = A.want(A.book, S.today());
        A.each(w.small.filter(okSmall), function (id) { return A.url(id, true); }).then(function () { return V.on() ? A.each(w.full.filter(okBig).slice(0, 8), function (id) { return V.place() === "soft" ? Promise.all([blurred(id), A.url(id)]) : A.url(id); }) : null; }).catch(function () {});
      }, 1200);
    }

    // ---------------------------------------------------------- 欣賞照片：把畫面藏起來，左右滑換一張
    V.peek = function (first) {
      if (doc.querySelector(".art-peek")) return;
      var page = pageOf(), at = { bg: bgNow() || A.pool(A.book, "bg")[0] || "", av: avNow() }, kind = first === "av" && at.av ? "av" : at.bg ? "bg" : "av", from = null, slid = 0, seq = 0;
      if (!at.bg && !at.av) return;
      var big = h("img", { alt: "", class: "whole" }), face = h("button", { class: "av big", type: "button", "aria-label": "看頭像整張" }), stage = h("div", { class: "film-show" }), faceOf = "", say = h("p", { class: "say", role: "status" }), bar = h("div", { class: "bar" });
      var lay = h("div", { class: "art-peek", role: "dialog", "aria-modal": "true", "aria-label": "欣賞照片", tabindex: "-1" }, h("img", { alt: "", class: "fill" }), big, stage, face, h("div", { class: "foot" }, say, bar)), fill = lay.firstChild, was = { bg: at.bg, av: at.av }, quiet = 0;
      /** 幾秒沒動，字和按鈕就淡掉，只剩照片；滑一下、動滑鼠、按鍵盤再出來。 */
      function wake() {
        root.clearTimeout(quiet);
        lay.classList.remove("peek-quiet");
        quiet = root.setTimeout(function () { if (!lay.querySelector(".foot :focus-visible")) lay.classList.add("peek-quiet"); }, 4000);
      }
      /** 橫的照片在直的畫面：看整張，後面用模糊的補滿。 */
      function frameIt(id) {
        var on = kind === "bg" && !isFilm(id) && big.naturalWidth && wide(big, lay);
        big.classList.toggle("all", kind === "av" || on);
        fit(big, big.classList.contains("all") ? A.MID : posOf(id, "pos"));
        fill.hidden = !on;
        if (on) blurred(id).then(function (u) { if (u && at[kind] === id) fill.src = u; });
      }
      big.addEventListener("load", function () { frameIt(at[kind]); big.classList.add("ready"); });      // 知道多大、排好了才露出來，不會先閃一下裁過的
      function list(w) { return A.pool(A.book, w).filter(okSmall); }
      function draw() {
        var mine = ++seq, id = at[kind], ids = list(kind);
        wake();
        if (isFilm(id)) fill.hidden = true;
        stage.textContent = ""; stage.hidden = !isFilm(id); big.hidden = isFilm(id);
        if (isFilm(id)) add(stage, film(id)); else A.url(id, true).then(function (u) { if (mine === seq && u && !big.getAttribute("src")) big.src = u; });
        if (!isFilm(id)) A.url(id).then(function (u) {
          if (mine !== seq) return;
          if (u) { big.src = u; return; }
          A.url(id, true).then(function (s) { if (mine === seq && !s) { bad[id] = 1; if (list(kind).length) next(1); else say.textContent = "這張在電腦上。連得到電腦時才看得到"; } });      // 只有縮圖：先看小的
        });
        face.hidden = !at.av || kind === "av";
        if (at.av && faceOf !== at.av) {
          faceOf = at.av; face.textContent = "";
          if (isFilm(at.av)) add(face, film(at.av));
          else { var pic = h("img", { alt: "" }); add(face, pic); fit(pic, posOf(at.av, "cut")); A.url(at.av, true).then(function (u) { if (u) pic.src = u; }); }
        }
        say.textContent = (kind === "bg" ? "背景" : "頭像") + "　第 " + (ids.indexOf(id) + 1) + " 張，共 " + ids.length + " 張" + (slid ? "" : "。左右滑換一張，點一下回去");
        bar.textContent = "";
        function b(text, fn, cls) { add(bar, h("button", { class: "btn small" + (cls ? " " + cls : ""), type: "button", text: text, onclick: function (e) { e.stopPropagation(); fn(); } })); }
        if (at.bg && at.av) b(kind === "bg" ? "看頭像" : "看背景", function () { kind = kind === "bg" ? "av" : "bg"; big.removeAttribute("src"); big.classList.remove("ready"); draw(); });
        if (ids.length > 1) { b("上一張", function () { next(-1); }); b("下一張", function () { next(1); }); }
        if (id !== was[kind]) b("今天這一頁用它", function () { keep("today"); }, "primary");      // 換到別張才問要不要用
        if (kind === "bg" && ids.length > 1) b("這一頁固定用它", function () { keep("page"); });
        b(isFilm(id) ? "換用途、刪除" : "調位置", function () { shut(); V.photo(at[kind]); });
        b("回去", shut);
      }
      function next(d) {
        var ids = list(kind), i = ids.indexOf(at[kind]), n = ids.length, j;
        if (n < 2) { say.textContent = "只有一張。到設定再放幾張，就會每天換"; return; }
        slid = 1;
        for (j = 0; j < n; j++) { i = (i + d + n) % n; if (n < 3 || ids[i] !== at[kind === "bg" ? "av" : "bg"]) break; }      // 背景和頭像不會是同一張
        at[kind] = ids[i];
        draw();
      }
      function keep(how) {
        var id = at[kind], s = A.set(), p = {}, x;
        var go = how === "today" ? A.pickToday(kind, page, id) : (function () { for (x in s.pages) p[x] = s.pages[x]; p[page] = id; return A.choose({ pages: p }); })();
        shut();
        if (kind === "bg" && S.getPref("bg", "") !== "1") S.setPref("bg", "1");
        go.then(function () { k.applyTheme(); k.render(true); k.toast(how === "today" ? "「" + pageName(page) + "」今天用這一張，明天照常換" : "「" + pageName(page) + "」之後都用這一張。要改回來：設定 → 背景和頭像"); }, function () { k.toast("沒有存成功，再試一次"); });
      }
      function shut() { root.clearTimeout(quiet); doc.removeEventListener("keydown", key, true); lay.remove(); doc.documentElement.classList.remove("peeking"); if (back && doc.contains(back)) back.focus(); }
      function key(e) {
        wake();
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); next(e.key === "ArrowLeft" ? -1 : 1); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); }
        else if (e.key !== "Tab" && e.key !== "Enter" && e.key !== " ") e.stopPropagation();      // 後面那一頁的快捷鍵先不要動
      }
      var back = doc.activeElement;
      face.addEventListener("click", function (e) { e.stopPropagation(); kind = "av"; big.removeAttribute("src"); big.classList.remove("ready"); draw(); });
      lay.addEventListener("pointerdown", function (e) { from = e.target.closest("button") ? null : [e.clientX, e.clientY]; });
      lay.addEventListener("click", function (e) {
        if (e.target.closest("button")) return;
        var dx = from ? e.clientX - from[0] : 0, dy = from ? e.clientY - from[1] : 0;
        from = null;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { next(dx < 0 ? 1 : -1); return; }
        if (Date.now() - slidAt > 400) shut();
      });
      var slidAt = 0;
      lay.addEventListener("pointermove", function (e) { if (e.pointerType === "mouse") wake(); });
      lay.addEventListener("pointercancel", function () { from = null; });
      lay.addEventListener("touchend", function (e) {          // 手指滑過去時不會有 click
        var t = e.changedTouches[0], dx = from ? t.clientX - from[0] : 0, dy = from ? t.clientY - from[1] : 0;
        if (from && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { from = null; slidAt = Date.now(); next(dx < 0 ? 1 : -1); }
      });
      doc.addEventListener("keydown", key, true);
      doc.documentElement.classList.add("peeking");
      doc.body.appendChild(lay);
      draw();
      lay.focus();
    };

    // ---------------------------------------------------------- 一張照片：當什麼、放哪裡
    /** 一格可以拖的預覽。shape：w/h；round：頭像。 */
    function frame(id, pos, shape, round, name, done) {        // id 也可以是現成的 <img>、<video>（還沒存的）
      var img = id.nodeType ? id : h("img", { alt: "", draggable: "false" }), box = h("div", { class: "frame" + (round ? " round" : ""), role: "img", "aria-label": name + "：拖照片調位置" }, img), from = null;
      box.style.aspectRatio = String(shape);
      function paint() { fit(img, pos); }
      if (id.nodeType) paint();
      else A.url(id).then(function (u) { if (u) { img.src = u; paint(); } else A.url(id, true).then(function (s) { img.src = s; paint(); }); });
      box.addEventListener("pointerdown", function (e) { if (e.button) return; from = [e.clientX, e.clientY, pos[0], pos[1]]; try { box.setPointerCapture(e.pointerId); } catch (x) { /* 舊的瀏覽器 */ } e.preventDefault(); });
      box.addEventListener("pointermove", function (e) {
        var iw = img.naturalWidth || img.videoWidth, ih = img.naturalHeight || img.videoHeight;
        if (!from || !iw) return;
        var w = box.clientWidth, hh = box.clientHeight, s = Math.max(w / iw, hh / ih) * pos[2] / 100, ox = iw * s - w, oy = ih * s - hh;
        pos[0] = Math.max(0, Math.min(100, from[2] - (ox > 1 ? (e.clientX - from[0]) / ox * 100 : 0)));
        pos[1] = Math.max(0, Math.min(100, from[3] - (oy > 1 ? (e.clientY - from[1]) / oy * 100 : 0)));
        done();
      });
      ["pointerup", "pointercancel"].forEach(function (x) { box.addEventListener(x, function () { from = null; }); });
      return { el: h("figure", null, box, h("figcaption", { text: name })), paint: paint };
    }
    V.photo = function (id) {
      var it = A.book[id];
      if (!it || it.x) return;
      k.openDialog(it.f ? "這個會動的頭像" : "這張照片", function (dlg, api) {
        var f = { bg: it.bg, av: it.av, pos: it.pos.slice(), cut: it.cut.slice() }, body = h("div");
        function zoom(p, frames, name) { return zoomer(p, frames, name, api); }
        function chip(key, text) {
          var b = h("button", { class: "chip", type: "button", "data-as": key, "aria-pressed": f[key] ? "true" : "false", text: text, onclick: function () { f[key] = f[key] ? 0 : 1; api.dirty(); b.setAttribute("aria-pressed", f[key] ? "true" : "false"); paint(); } });
          return b;
        }
        function paint() {
          body.textContent = "";
          if (f.bg) {
            var both = [], redo = function () { api.dirty(); both.forEach(function (x) { x.paint(); }); };
            both.push(frame(id, f.pos, 9 / 18, false, "手機", redo), frame(id, f.pos, 16 / 10, false, "電腦", redo));
            add(body, [h("label", { class: "lab", text: "當背景時的位置（拖照片）" }), h("div", { class: "frames" }, both[0].el, both[1].el), zoom(f.pos, both, "背景放大"),
              S.getPref("pic-fit", "") !== "cover" ? h("p", { class: "hint", text: "橫的照片在手機上會看得到整張，放在最上面；這裡調的位置給鋪滿的時候用。" }) : null]);
          }
          if (it.f) {
            add(body, [h("div", { class: "frames" }, h("figure", null, h("div", { class: "frame round" }, film(id)))), h("p", { class: "hint", text: src[id] ? "現在用的是中間、最前面十秒。" : "要換別的一段：再放一次那個檔，選「覆蓋原本的」。" }),
              src[id] ? h("div", { class: "row-line" }, h("button", { class: "btn", type: "button", text: "換一段、調位置", onclick: function () { k.closeDialog(); again(id); } })) : null]);
          } else if (f.av) {
            var one = [], r2 = function () { api.dirty(); one[0].paint(); };
            one.push(frame(id, f.cut, 1, true, "頭像", r2));
            add(body, [h("label", { class: "lab", text: "當頭像時的位置（拖照片）" }), h("div", { class: "frames" }, one[0].el), zoom(f.cut, one, "頭像放大")]);
          }
          if (!f.bg && !f.av) add(body, h("p", { class: "say", text: "兩個都沒選：這張先收著，不會輪到。" }));
        }
        add(dlg, [h("label", { class: "lab", text: "拿來當" }), h("div", { class: "chips" }, it.f ? null : chip("bg", "背景"), chip("av", "頭像")), body]);
        paint();
        var s = A.set();
        add(dlg, h("div", { class: "acts" },
          h("button", { class: "btn primary", type: "button", text: "儲存", onclick: function () {
            k.closeDialog();
            A.edit(id, "p", { bg: f.bg, av: f.av, pos: f.pos, cut: f.cut }).then(function () { k.applyTheme(); k.render(true); }, function () { k.toast("沒有存成功，再試一次"); });
          } }),
          h("button", { class: "btn", type: "button", text: "取消", onclick: k.closeDialog }),
          s.how === "one" ? h("button", { class: "btn", type: "button", text: "都用這一張", onclick: function () { k.closeDialog(); A.choose(f.bg ? { one: id } : { avone: id }).then(function () { k.applyTheme(); k.render(true); }); } }) : null,
          h("span", { class: "grow" }),
          h("button", { class: "btn danger", type: "button", text: "刪除", onclick: function () {
            k.confirmBox(it.f ? "刪掉這個會動的頭像？" : "刪掉這張照片？", V.shared() && !it.f ? "電腦和手機上的都會刪掉，沒有復原。你自己相簿裡的那一張不受影響。" : "這台裝置上的會刪掉，沒有復原。你自己相簿裡的那一張不受影響。", "刪除", function () {
              delete faces[id]; delete soft[id];
              A.remove(id).then(function () {
                if (!A.pool(A.book, "bg").length) S.setPref("bg", "");
                if (!V.has() && S.getPref("tone", "") === "pic") S.setPref("tone", "");
                k.applyTheme(); k.render(true); k.toast("已刪除"); }, function () { k.toast("沒有刪成功，再試一次"); });
            });
          } })));
      });
    };
    function zoomer(p, frames, name, api) {
      var r = h("input", { type: "range", min: "100", max: "300", value: String(p[2]), "aria-label": name });
      r.addEventListener("input", function () { p[2] = +r.value; api.dirty(); frames.forEach(function (x) { x.paint(); }); });
      return h("label", { class: "fade" }, "原大", r, "放大");
    }
    /** 影片、動圖：選從第幾秒開始、放哪個位置，做成會動的頭像。關掉小視窗就不做了。→ 新的代號（沒做就是空的） */
    function trim(file, kind, name, mark) {
      return new Promise(function (done) {
        var url = root.URL.createObjectURL(file), from = 0, pos = A.MID.slice(), el = null, long = 0, over = false, dlg = null, gone = 0;
        function end(ok) { if (over) return; over = true; root.clearInterval(gone); if (el && el.pause) { el.pause(); el.removeAttribute("src"); el.load(); } root.URL.revokeObjectURL(url); done(ok); }
        function sec(ms) { return (Math.round(ms / 100) / 10).toFixed(1); }
        function show(api, box, acts) {
          var many = [], len = Math.min(M.MAX, long), say = h("p", { class: "hint", role: "status" });
          pos[1] = 50;
          many.push(frame(el, pos, 1, true, "拖一拖調位置", function () { api.dirty(); many[0].paint(); }));
          box.textContent = "";
          add(box, [h("div", { class: "frames" }, many[0].el), zoomer(pos, many, "頭像放大", api)]);
          function tell() { say.textContent = long > M.MAX && el.long ? "用第 " + sec(from) + " 到 " + sec(from + len) + " 秒" : long > M.MAX ? "只用前 10 秒" : "整段 " + sec(long) + " 秒"; }
          if (el.long && long > M.MAX) {
            var r = h("input", { type: "range", min: "0", max: String(Math.floor(long - M.MAX)), step: "100", value: "0", "aria-label": "從第幾秒開始" });
            r.addEventListener("input", function () { from = +r.value; api.dirty(); el.currentTime = from / 1000; tell(); });
            add(box, h("label", { class: "fade" }, "開頭", r, "後面"));
          }
          if (el.long) { el.addEventListener("timeupdate", function () { if (!el.paused && (el.currentTime * 1000 > from + len || el.currentTime * 1000 < from - 300)) el.currentTime = from / 1000; }); if (!V.still()) { var p = el.play(); if (p && p.catch) p.catch(function () { /* 不給自動播放：看第一格也選得了 */ }); } }
          tell();
          add(box, [say, h("p", { class: "hint", text: "聲音和拍攝地點不會存。會動的頭像只留在這台裝置。" })]);
          var ok = h("button", { class: "btn primary", type: "button", text: "做成頭像", onclick: function () {
            api.dirty(); ok.disabled = true;
            [].slice.call(box.querySelectorAll("input")).forEach(function (x) { x.disabled = true; });
            box.classList.add("making");
            if (el.pause) el.pause();
            M.make(kind.gif || el, { from: from, dur: len, pos: pos, stop: function () { return over; }, step: function (i, n) { say.textContent = "正在做 " + i + "／" + n; } }).then(function (pic) {
              if (over) return;
              pic.h = mark;
              return A.put(pic, "av").then(function (id) { end(id); k.closeDialog(); });
            }).catch(function (e) { if (over) return; say.textContent = (e && e.message) || "這一個做不了"; ok.disabled = false; box.classList.remove("making"); [].slice.call(box.querySelectorAll("input")).forEach(function (x) { x.disabled = false; }); });
          } });
          acts.insertBefore(ok, acts.firstChild);
        }
        dlg = k.openDialog(name, function (d, api) {
          var box = h("div", { class: "trim" }, h("p", { class: "say", role: "status", text: "正在打開…" })), acts = h("div", { class: "acts" }, h("button", { class: "btn", type: "button", "data-first": true, text: "取消", onclick: k.closeDialog }));
          add(d, [box, acts]);
          (kind.gif ? Promise.resolve(h("img", { alt: "", src: url, draggable: "false" })) : M.open(url)).then(function (x) { if (over) return; el = x; long = kind.gif ? kind.gif.dur : x.long; show(api, box, acts); }, function (e) { box.firstChild.textContent = (e && e.message) || "這一個打不開"; });
        });
        gone = root.setInterval(function () { if (!doc.contains(dlg)) end(""); }, 250);      // 關掉了（取消、點外面、往回滑）
      });
    }

    V.shared = function () { return k.shared(); };             // 和電腦（配對過的手機）共用

    // ---------------------------------------------------------- 設定
    var src = {};                                              // 剛放的影片、動圖：這次打開期間記得那個檔，才能換一段（只在記憶體，不存）
    function pickFiles() {
      var input = h("input", { type: "file", accept: "image/*,video/*", multiple: true, hidden: true, "aria-label": "選照片、影片", "data-pick": "all" });
      input.addEventListener("change", function () { var l = [].slice.call(input.files || []); input.value = ""; V.take(l); });
      return input;
    }
    function tellBusy(text) { busy = text; var el = doc.querySelector(".album-busy"); if (el) el.textContent = text; }
    /** 只有一個地方放（v0.54.0）：照片當背景，影片、動圖當頭像，不用先選。影片先用中間、最前面十秒；做好以後可以換一段。 */
    V.take = function (files) {
      if (!files.length) return Promise.resolve();
      if (busy) { k.toast("上一批還沒放好，等一下再放"); return Promise.resolve(); }
      var n = 0, bg = 0, av = 0, wrong = 0, why = "", last = "", none = !V.has(), again_ = [], over = 0, skip = 0, looks = [];
      function at() { return "正在放第 " + Math.min(n + 1, files.length) + " 個，共 " + files.length + " 個"; }
      /** 圖片庫裡的（和這一批前面剛放的）有沒有一樣的。→ 代號或空的 */
      function known(film, mark, look) {
        var hit = looks.filter(function (x) { return x.film === film && ((mark && x.mark === mark) || (A.alike(x.look, look) && !(film && A.plain(look)))); })[0];
        return hit && A.book[hit.id] && !A.book[hit.id].x ? hit.id : "";
      }
      function put(pic, film, file) {
        return A.put(pic, film ? "av" : "bg").then(function (id) {
          if (film) { av++; last = id; src[id] = file; } else bg++;
          looks.push({ id: id, film: film, mark: pic.h || "", look: pic.look });
          return id;
        });
      }
      function photo(file) {
        return P.art(file).then(function (pic) {
          return P.looks(pic.thumb).then(function (l) {
            var old = known(false, "", l);
            pic.look = l;
            if (!old) return put(pic, false, file);
            again_.push({ old: old, name: file.name, go: function () { return put(pic, false, file); } });
          });
        });
      }
      function moving(file, kind) {
        return M.mark(file).then(function (mark) {
          var old = known(true, mark, "");
          function go() { return film1(file, kind, null).then(function (pic) { pic.h = mark; return P.looks(pic.thumb).then(function (l) { pic.look = l; return put(pic, true, file); }); }); }
          if (old) { again_.push({ old: old, name: file.name, go: go }); return; }
          return film1(file, kind, function (look) { return known(true, "", look); }).then(function (pic) {      // 以前放的沒有記指紋：打開以後先看第一格像不像
            if (pic.same) { again_.push({ old: pic.same, name: file.name, go: go }); return; }
            pic.h = mark;
            return P.looks(pic.thumb).then(function (l) { pic.look = l; return put(pic, true, file); });
          });
        });
      }
      function bad(e) { wrong++; why = (e && e.message) || "這個檔不能用"; }
      busy = A.photos(A.book).length ? "先看看有沒有放過" : at();
      k.render(true);
      return Promise.all(A.photos(A.book).map(lookOf)).then(function (l) {
        looks = l;
      }).then(function () {
        return A.each(files, function (f) { tellBusy(at()); return M.look(f).then(function (kind) { return kind ? moving(f, kind) : photo(f); }).then(null, bad).then(function () { n++; }); });
      }).then(function () {
        if (!again_.length) return;
        tellBusy("有放過的，等你選");
        if (bg || av) k.render(true);
        return askAgain(again_).then(function (how) {
          if (!how) { skip = again_.length; return; }
          return A.each(again_, function (x) {
            tellBusy((how === "over" ? "正在覆蓋第 " : "正在加第 ") + (again_.indexOf(x) + 1) + " 個，共 " + again_.length + " 個");
            return x.go().then(function (id) { if (how === "over" && A.book[x.old] && !A.book[x.old].x) { over++; delete src[x.old]; delete faces[x.old]; return A.swap(x.old, id); } }).then(null, bad);
          });
        });
      }).then(function () {
        busy = "";
        if (bg) S.setPref("bg", "1");
        if (none && (bg || av) && S.getPref("tone", "") === "") S.setPref("tone", "pic");
        k.applyTheme(); k.render(true);
        var say = [bg ? bg + " 張當背景" : "", av ? av + " 個當頭像" : ""].filter(Boolean).join("、");
        if (over) say = over === bg + av ? "覆蓋了 " + over + " 個" : say + "，放好了（其中 " + over + " 個是覆蓋）"; else say = say ? say + "，放好了" : "";
        if (skip) say += (say ? "；" : "") + "略過 " + skip + " 個放過的";
        if (av && !size()) say += "。頭像現在設成「不要」，到下面的「頭像大小」打開才看得到"; else if (av && V.still()) say += "。現在設成不要動，只看得到第一格";
        if (wrong) say += (say ? "；" : "") + wrong + " 個不行：" + why;
        k.toast(say, av === 1 ? "換一段" : "", function () { again(last); }, wrong || av ? 9000 : 4000);
      });
    };
    /** 圖片庫裡這一張看起來像什麼（這次打開期間記得，不存）。拿不到小圖就只比指紋。一次最多讀六張。 */
    var looked = {}, reading = 0, queue = [];
    function lookOf(o) {
      function out(l) { if (l) looked[o.id] = l; return { id: o.id, film: !!o.f, mark: o.h || "", look: l }; }
      if (looked[o.id]) return Promise.resolve(out(looked[o.id]));
      return new Promise(function (ok) { if (reading < 6) { reading++; ok(); } else queue.push(ok); }).then(function () {
        return A.blob(o.id, true).then(function (b) { return b ? P.looks(b) : ""; });
      }).then(null, function () { return ""; }).then(function (l) {
        if (queue.length) queue.shift()(); else reading--;
        return out(l);
      });
    }
    /** 放過的又放一次：這一批一起問一次（v0.55.0，照 Tallomi）。→ "over" 覆蓋、"add" 再加一份、"" 略過（關掉也是） */
    function askAgain(list) {
      return new Promise(function (done) {
        var how = "", dlg, wait, one = list.length === 1, film = one && isFilm(list[0].old), what = film ? "這個會動的頭像" : one ? "這張" : "這 " + list.length + " 個";
        function b(text, v, cls) { return h("button", { class: "btn" + (cls || ""), type: "button", text: text, onclick: function () { how = v; k.closeDialog(); } }); }
        dlg = k.openDialog(what + "已經放過了", function (d) {
          add(d, [h("div", { class: "again" }, list.slice(0, 12).map(function (x) {
            var img = h("img", { alt: "" });
            A.url(x.old, true).then(function (u) { if (u) img.src = u; });
            return h("figure", null, img, h("figcaption", { text: x.name || "" }));
          })), list.length > 12 ? h("p", { class: "hint", text: "還有 " + (list.length - 12) + " 個" }) : null,
            h("p", { class: "say", text: "要再放一次嗎？" }),
            h("p", { class: "hint", text: "「覆蓋原本的」：新的換到原本的位置，用途、位置、固定在哪一頁都照舊，舊的刪掉。" }),
            h("div", { class: "acts" }, b("覆蓋原本的", "over", " primary"), b("再加一份", "add"), h("button", { class: "btn", type: "button", "data-first": true, text: "略過", onclick: k.closeDialog }))]);
        });
        wait = root.setInterval(function () { if (!doc.contains(dlg)) { root.clearInterval(wait); done(how); } }, 120);      // 按了、點外面、往回滑都一樣
      });
    }
    /** 影片、動圖 → 做好的格子圖。same(look)：先給它看第一格，回代號就不做了（→ { same }） */
    function film1(file, kind, same) {
      var url = "", el = null, n0 = busy;
      function done() { if (el) { el.pause(); el.removeAttribute("src"); el.load(); el.remove(); } if (url) root.URL.revokeObjectURL(url); }
      function make(from, long) {
        var o = { from: 0, dur: Math.min(M.MAX, long), pos: [50, 50, 100], step: function (i, n) { tellBusy(n0 + "：影片正在做 " + i + "／" + n); } };
        return (same ? M.still(from, o).then(P.looks).then(same) : Promise.resolve("")).then(function (id) { return id ? { same: id } : M.make(from, o); });
      }
      tellBusy(n0 + "：正在打開" + (kind.gif ? "動圖" : "影片"));
      if (!kind.gif) url = root.URL.createObjectURL(file);
      return (kind.gif ? make(kind.gif, kind.gif.dur) : M.open(url).then(function (v) {
        el = v; v.className = "film-work";                     // 有的瀏覽器不在頁面裡就不解圖：放在角落、看不到
        doc.body.appendChild(v);
        return make(v, v.long);
      })).then(function (pic) { done(); return pic; }, function (e) { done(); throw e; });
    }
    /** 換一段、調位置：同一個檔重新選，做好了換掉原本那一個（固定在哪一頁都照舊）。 */
    function again(id) {
      var file = src[id];
      if (!file || !A.book[id] || A.book[id].x) { k.toast("要換一段：再放一次那個檔，選「覆蓋原本的」"); return; }
      M.look(file).then(function (kind) { return trim(file, kind, "換一段、調位置", A.book[id].h); }).then(function (now) {
        if (!now) return;
        src[now] = file; delete src[id]; delete faces[id];
        return A.swap(id, now).then(function () { k.applyTheme(); k.render(true); k.toast("換好了"); });
      }).catch(function (e) { k.toast((e && e.message) || "這個檔打不開了，再放一次"); });
    }
    function space(empty) {
      var input = pickFiles(), pc = S.mode === "pc" || !(root.matchMedia && root.matchMedia("(pointer: coarse)").matches);
      return [h("button", { class: "gather" + (empty ? " first" : ""), type: "button", "data-keep": "album-add", "aria-disabled": busy ? "true" : null, onclick: function () { if (!busy) input.click(); } },
        h("span", { class: "gather-pic" }, icon("photo")), h("span", { class: "gather-text" }, h("b", { text: "加照片、影片" }), h("span", { class: "album-busy", role: "status", text: busy || "可以一次選很多個" + (pc ? "，也可以拖進來" : "") }))), input];
    }
    var eye = null;
    function thumb(id, fn, on) {
      var it = A.book[id], img = h("img", { alt: "", "data-art": id }), b = h("button", { class: "cell", type: "button", "data-cell": id, "aria-pressed": on === undefined ? null : on ? "true" : "false", "aria-label": "照片" + (it.bg ? "，背景" : "") + (it.av ? "，頭像" : "") + (!it.bg && !it.av ? "，先收著" : "") + (it.f ? "，會動" : ""), onclick: fn }, img,
        h("span", { class: "as", text: ((it.bg ? "背景" : "") + (it.bg && it.av ? "・" : "") + (it.av ? "頭像" : "") || "收著") + (it.f ? "・會動" : "") }));
      if (it.m) b.style.background = it.m.t;
      if (!eye && root.IntersectionObserver) eye = new root.IntersectionObserver(function (l) { l.forEach(function (e) { if (e.isIntersecting) { eye.unobserve(e.target); load(e.target); } }); }, { rootMargin: "200px" });
      if (eye) eye.observe(img); else load(img);
      return b;
    }
    function load(img) { A.url(img.getAttribute("data-art"), true).then(function (u) { if (u) img.src = u; else if (img.parentNode) img.parentNode.classList.add("gone"); }); }
    function grid(ids, fn, cur) { return h("div", { class: "album" }, ids.map(function (id) { return thumb(id, function () { fn(id); }, cur === undefined ? undefined : cur === id); })); }

    /** 每一頁各自選。 */
    function perPage() {
      var s = A.set(), rows = h("div", { class: "per", hidden: !more });
      var fold = k.tap(h("div", { class: "row fold tap plain", "aria-expanded": more ? "true" : "false", "data-keep": "per-page" }, h("div", { class: "body" }, "每一頁各自選背景", icon(more ? "up" : "down"))), function () { more = !more; k.render(true); });
      A.PAGES.forEach(function (p) {
        var own = s.pages[p], now = A.bg(A.book, p, S.today(), okBig), img = h("img", { alt: "" });
        if (now) A.url(now, true).then(function (u) { if (u) img.src = u; });
        add(rows, k.tap(h("div", { class: "row tap plain", "data-per": p }, h("div", { class: "body" }, h("span", { class: "mini-pic" }, now ? img : null), h("span", { class: "grow", text: pageName(p) }), h("span", { class: "how", text: own === "-" ? "不放" : own && A.book[own] && !A.book[own].x ? "固定這張" : "跟著換" }), icon("right"))), function () { choosePage(p); }));
      });
      return [fold, rows];
    }
    function choosePage(p) {
      k.openDialog("「" + pageName(p) + "」的背景", function (dlg) {
        var s = A.set(), own = s.pages[p] || "";
        function set(v) { var o = {}, x; for (x in s.pages) o[x] = s.pages[x]; if (v) o[p] = v; else delete o[p]; k.closeDialog(); A.choose({ pages: o }).then(function () { k.applyTheme(); k.render(true); }); }
        add(dlg, [h("div", { class: "chips" }, h("button", { class: "chip", type: "button", "data-first": true, "aria-pressed": own ? "false" : "true", text: "跟著換", onclick: function () { set(""); } }), h("button", { class: "chip", type: "button", "aria-pressed": own === "-" ? "true" : "false", text: "這一頁不放", onclick: function () { set("-"); } })),
          h("label", { class: "lab", text: "或固定用一張" }), grid(A.pool(A.book, "bg"), set, own),
          h("div", { class: "acts" }, h("button", { class: "btn", type: "button", text: "關閉", onclick: k.closeDialog }))]);
      });
    }
    var all = false;
    V.row = function () {
      var ids = A.photos(A.book).map(function (o) { return o.id; }), nb = A.pool(A.book, "bg").length, na = A.pool(A.book, "av").length, s = A.set(), on = V.on(), box = h("div", { class: "set", id: "album" }, h("h2", { text: "背景和頭像" }));
      add(box, h("p", { text: ids.length ? "背景 " + nb + " 張、頭像 " + na + " 個。點一下可以調位置、刪掉；照片想當頭像，也在那裡換。" : "放自己的照片和影片就好，會自己分：照片鋪在每一頁後面，影片和動圖變成標題旁邊會動的頭像。放好幾個就每天自己換，同一天每一頁都不一樣。" }));
      add(box, space(!ids.length));
      if (ids.length) add(box, h("div", { class: "row-line" }, h("button", { class: "btn", type: "button", "data-peek": "1", text: "欣賞照片", onclick: function () { V.peek("bg"); } })));
      box.addEventListener("dragover", function (e) { if (e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], "Files") >= 0) { e.preventDefault(); box.classList.add("over"); } });
      box.addEventListener("dragleave", function (e) { if (!box.contains(e.relatedTarget)) box.classList.remove("over"); });
      box.addEventListener("drop", function (e) { var l = e.dataTransfer ? [].slice.call(e.dataTransfer.files || []) : []; box.classList.remove("over"); if (!l.length) return; e.preventDefault(); e.stopPropagation(); V.take(l); });
      if (ids.length) {
        add(box, grid(all ? ids : ids.slice(0, 12), V.photo));
        if (ids.length > 12) add(box, k.tap(h("div", { class: "row fold tap plain", "aria-expanded": all ? "true" : "false", "data-keep": "album-all" }, h("div", { class: "body" }, all ? "收起來" : "看全部 " + ids.length + " 張", icon(all ? "up" : "down"))), function () { all = !all; k.render(true); }));
        add(box, k.pickRow("怎麼換", HOW, s.how, function (v) { var f = { how: v }; if (v === "one") { f.one = s.one || shown.bg || ""; f.avone = s.avone || shown.av || ""; } A.choose(f).then(function () { k.applyTheme(); k.render(true); }); }));
        if (s.how === "one") add(box, h("p", { class: "hint", text: "要換成別張：點那張照片，按「都用這一張」。" }));
      }
      if (nb) {
        add(box, k.pickRow("背景", [["1", "顯示"], ["0", "先不要"]], on ? "1" : "0", function (v) { S.setPref("bg", v); if (v === "0" && S.getPref("tone", "") === "pic" && !na) S.setPref("tone", ""); k.applyTheme(); }));
        if (on) {
          add(box, k.pickRow("背景放在", PLACE, V.place(), function (v) { S.setPref("pic-place", v); k.applyTheme(); }));
          if (V.place() !== "soft" && root.innerHeight > root.innerWidth) add(box, k.pickRow("橫的照片", [["", "看得到整張"], ["cover", "鋪滿（會裁掉兩邊）"]], S.getPref("pic-fit", ""), function (v) { S.setPref("pic-fit", v); doc.getElementById("bg").removeAttribute("data-key"); k.applyTheme(); }));
          if (V.place() !== "head") {
            var own = +S.getPref("pic-see", ""), r = h("input", { type: "range", min: "30", max: "100", value: String(own >= 30 ? own : V.auto || 80), "aria-label": "卡片透明度", "data-keep": "pic-see" }), auto = h("button", { class: "chip", type: "button", "aria-pressed": own >= 30 ? "false" : "true", text: "自動", onclick: function () { S.setPref("pic-see", ""); k.render(true); } }), warn = h("p", { class: "hint", text: own >= 30 && own < (V.auto || 0) ? "比自動的更透：照片亮暗差很多的地方，小字可能看不清楚。" : "自動：照每張照片的亮暗算，字一定看得清楚。" });
            r.addEventListener("input", function () { S.setPref("pic-see", r.value); auto.setAttribute("aria-pressed", "false"); glass(shown.bg); });
            r.addEventListener("change", function () { k.render(true); });
            add(box, h("div", { class: "pick-row" }, h("span", { class: "lab", text: "卡片" }), h("div", { class: "row-line" }, auto, h("label", { class: "fade" }, "看得到照片", r, "字清楚")), warn));
          }
          add(box, perPage());
        }
      }
      if (na) add(box, k.pickRow("頭像大小", SIZE.map(function (x) { return [x[0], x[1]]; }), S.getPref("pic-av", ""), function (v) { S.setPref("pic-av", v); }));
      if (na && !reduced && A.pool(A.book, "av").some(isFilm)) add(box, k.pickRow("會動的頭像", [["", "動"], ["1", "停在第一格"]], S.getPref("pic-still", ""), function (v) { S.setPref("pic-still", v); faces = {}; k.render(true); }));
      add(box, h("p", { class: "hint", text: V.where() }));
      return box;
    };
    V.where = function () { return where() + (V.shared() && A.photos(A.book).some(function (o) { return o.f; }) ? "會動的頭像不共用，只在這台。" : ""); };
    function where() {
      if (V.shared()) return (S.mode === "pc" ? "照片存在這台電腦的 Daybook 資料夾；配對過的手機每天只拿今天要用的那幾張" : "和電腦共用：原圖在電腦，這支手機每天只下載今天要用的（現在有 " + Object.keys(A.here).length + " 張）。沒網路也看得到今天的") + "，只走你自己的 Tailscale，不進備份檔。拍攝地點已經拿掉。請放你有權使用的照片。";
      return "照片只存在" + (S.mode === "pc" ? "這台電腦的 Daybook 資料夾" : "這台裝置") + "，不進備份檔。拍攝地點已經拿掉。請放你有權使用的照片。" + (S.mode !== "pc" && !S.demo ? "想和電腦共用，要先連到電腦：電腦的 Daybook 設定 → 手機同步。" : "");
    }

    /** 以前那一張背景（v0.50.0 以前）搬進圖片庫；搬好了才把原本那個檔拿掉。 */
    function move() {
      if (S.demo || S.getPref("pic-moved", "") === "1" || S.getPref("bg", "") !== "1" || A.photos(A.book).length) return Promise.resolve();
      return S.background().then(function (b) {
        if (!b) { S.setPref("pic-moved", "1"); return null; }
        return A.add(b, "bg").then(function () { if (!S.getPref("pic-place", "")) S.setPref("pic-place", "soft"); S.setPref("pic-moved", "1"); return S.setBackground(null); });
      }).catch(function () { /* 下次打開再搬 */ });
    }
    V.reload = function () { A.load().then(function (c) { if (c) V.synced(); }, function () { /* 下次再看 */ }); };
    V.start = function () { return A.load().then(move).catch(function () { A.ready = true; }).then(function () { if (V.has()) { k.applyTheme(); k.render(true); } }); };
    root.addEventListener("online", function () { if (Object.keys(bad).length) V.again(); });
    return V;
  };
})(typeof self !== "undefined" ? self : this);
