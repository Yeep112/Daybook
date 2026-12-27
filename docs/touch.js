/* 手感：鍵盤、滑動、往下拉關掉、輕輕一震。做法從 Tallomi 搬過來（keyboardGuard、enableSwipe、swipeDownClose、pwHaptic），改成 Daybook 用的大小。
 * 這裡只管手指和畫面的位置，不碰資料；要做什麼由 app.js 傳進來。
 */
(function (root) {
  "use strict";
  var doc = root.document, html = doc.documentElement;
  var T = { scale: 1 };                                         // scale：設定裡的字級（畫面本來就放大多少）

  T.phone = function () { return !!(root.matchMedia && root.matchMedia("(max-width: 759px)").matches); };
  T.coarse = function () { return !!(root.matchMedia && root.matchMedia("(pointer: coarse)").matches); };
  T.still = function () { return !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches); };

  function typing(el) {
    if (!el) return false;
    if (el.tagName === "TEXTAREA") return true;
    return el.tagName === "INPUT" && /^(text|search|)$/.test((el.getAttribute("type") || "").toLowerCase());
  }
  T.typing = typing;

  // ------------------------------------------------------------ 手機鍵盤：打字時收起下面的選單、小視窗站到鍵盤上面
  T.keyboard = function () {
    var vv = root.visualViewport;
    if (!vv) return;
    function look() {
      var gap = Math.round(root.innerHeight - vv.height - vv.offsetTop);
      var open = T.coarse() && vv.scale < T.scale * 1.05 && root.innerHeight - vv.height > 90 && typing(doc.activeElement);
      html.classList.toggle("kb-open", open);
      if (open) {
        html.style.setProperty("--kb", Math.max(0, gap) + "px");
        html.style.setProperty("--vvh", Math.round(vv.height) + "px");
      }
    }
    vv.addEventListener("resize", look);
    vv.addEventListener("scroll", look);
    doc.addEventListener("focusout", function () { root.setTimeout(look, 60); });
    ["resize", "touchend", "scroll"].forEach(function (n) { root.addEventListener(n, function () { if (html.classList.contains("kb-open")) root.setTimeout(look, 120); }, { passive: true }); });      // 鍵盤收了、但那一格還留著游標：選單要回來
    doc.addEventListener("focusin", function (e) {
      var el = e.target;
      if (!typing(el) || !T.coarse()) return;
      root.setTimeout(function () {                             // 鍵盤出來以後，正在打的那一格如果被擋住就捲進來
        look();
        if (doc.activeElement !== el || !html.classList.contains("kb-open")) return;
        var r = el.getBoundingClientRect(), bottom = vv.offsetTop + vv.height;
        if (r.height < vv.height * .6 && (r.bottom > bottom - 12 || r.top < vv.offsetTop + 12)) el.scrollIntoView({ block: "center" });
      }, 350);
    });
  };

  // ------------------------------------------------------------ 不要停在一片空白：iPhone 收鍵盤時，頁面有時會多出一大段可以捲的空白
  /** 捲動停下來以後，內容整個在畫面上方外面（或只剩最上面一小截）→ 捲回看得到結尾的地方。手指還按著時不動。 */
  T.noVoid = function (main) {
    var vv = root.visualViewport, timer = 0, held = false;
    function check() {
      var last = main.lastElementChild;
      if (held || !last || root.scrollY <= 0) return;
      var top = vv ? vv.offsetTop : 0, tall = vv ? vv.height : root.innerHeight, end = last.getBoundingClientRect().bottom;
      if (end >= top + tall * .4) return;
      root.scrollTo({ top: Math.max(0, root.scrollY + end - (top + tall - 110)), behavior: T.still() ? "auto" : "smooth" });
    }
    function soon() { root.clearTimeout(timer); timer = root.setTimeout(check, 180); }
    root.addEventListener("scroll", soon, { passive: true });
    if (vv) vv.addEventListener("resize", soon);
    doc.addEventListener("touchstart", function () { held = true; }, { passive: true });
    ["touchend", "touchcancel"].forEach(function (n) { doc.addEventListener(n, function (e) { held = e.touches.length > 0; soon(); }, { passive: true }); });
  };

  // ------------------------------------------------------------ 往下捲時「＋」讓開，往上捲就回來
  T.scrollAway = function () {
    var last = root.scrollY, run = 0;
    root.addEventListener("scroll", function () {
      var y = root.scrollY, d = y - last;
      last = y;
      if (y < 80) { run = 0; html.classList.remove("fab-away"); return; }
      run = (run > 0) === (d > 0) ? run + d : d;
      if (run > 14) html.classList.add("fab-away"); else if (run < -10) html.classList.remove("fab-away");
    }, { passive: true });
  };

  // ------------------------------------------------------------ 一列往左／往右滑
  var AT = 92;                                                  // 滑超過這麼多，放開才算
  /** o.left／o.right：{ label, cls, run }。只有觸控；上下捲動還是瀏覽器自己的（touch-action: pan-y）。 */
  T.swipe = function (row, o) {
    var st = null, bg = null, justSwiped = 0;
    row.classList.add("swipeable");
    function finish(dx, act) {
      row.style.transition = "transform .18s ease-out";
      row.style.transform = "";
      root.setTimeout(function () { row.style.transition = ""; row.classList.remove("swiping"); if (bg) { bg.remove(); bg = null; } }, 200);
      if (act) { T.tick(); (dx < 0 ? o.left : o.right).run(); }
    }
    row.addEventListener("pointerdown", function (e) {
      if (e.pointerType !== "touch" || !e.isPrimary || e.clientX < 22 || e.clientX > root.innerWidth - 22) return;     // 螢幕兩邊留給系統的「上一頁」
      st = { x: e.clientX, y: e.clientY, id: e.pointerId, dx: 0, on: false };
    });
    row.addEventListener("pointermove", function (e) {
      if (!st || e.pointerId !== st.id) return;
      var dx = e.clientX - st.x, dy = e.clientY - st.y, side = dx < 0 ? o.left : o.right;
      if (!st.on) {
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { st = null; return; }
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        if (!side) { st = null; return; }
        st.on = true;
        row.classList.add("swiping");
        bg = doc.createElement("span");
        bg.setAttribute("aria-hidden", "true");
        row.appendChild(bg);
      }
      if (!side) { st.dx = 0; row.style.transform = ""; bg.style.width = "0"; return; }
      var a = Math.abs(dx), shown = a <= 150 ? a : 150 + (a - 150) * .25, armed = shown >= AT;
      if (armed && !st.armed) T.tick();
      st.armed = armed;
      st.dx = dx < 0 ? -shown : shown;
      row.style.transform = "translateX(" + st.dx + "px)";
      bg.className = "sw-bg " + side.cls + (dx < 0 ? " at-right" : " at-left") + (armed ? " armed" : "");
      bg.style.width = shown + "px";
      bg.textContent = armed ? "放開" + side.label : side.label;
    });
    function up(e) {
      if (!st || e.pointerId !== st.id) return;
      var s = st;
      st = null;
      if (!s.on) return;
      justSwiped = Date.now();
      finish(s.dx, e.type === "pointerup" && Math.abs(s.dx) >= AT);
    }
    row.addEventListener("pointerup", up);
    row.addEventListener("pointercancel", up);
    row.addEventListener("click", function (e) {                // 滑完放開不算「點了一下」
      if (justSwiped && Date.now() - justSwiped < 400) { e.stopPropagation(); e.preventDefault(); }
    }, true);
    return row;
  };

  /** 按住不放（觸控）。滑動、捲動就不算。 */
  T.hold = function (row, run) {
    var timer = 0, x = 0, y = 0;
    function stop() { root.clearTimeout(timer); timer = 0; }
    row.addEventListener("pointerdown", function (e) {
      stop();
      if (e.pointerType !== "touch" || !e.isPrimary) return;
      x = e.clientX; y = e.clientY;
      timer = root.setTimeout(function () { timer = 0; T.tick(); run(); }, 480);
    });
    row.addEventListener("pointermove", function (e) { if (timer && Math.abs(e.clientX - x) + Math.abs(e.clientY - y) > 10) stop(); });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (k) { row.addEventListener(k, stop); });
    row.addEventListener("contextmenu", function (e) { if (T.coarse()) e.preventDefault(); });     // Android 按住會跳選單
    return row;
  };

  /** 一塊地方左右滑（日期那一塊：前一天、後一天）。 */
  T.flick = function (el, prev, next) {
    var x = 0, y = 0, on = false;
    el.classList.add("flick");
    el.addEventListener("pointerdown", function (e) { on = e.pointerType === "touch" && e.isPrimary && e.clientX > 22 && e.clientX < root.innerWidth - 22; x = e.clientX; y = e.clientY; });
    el.addEventListener("pointercancel", function () { on = false; });
    el.addEventListener("pointerup", function (e) {
      var dx = e.clientX - x;
      if (!on || Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(e.clientY - y) * 1.5) return;
      on = false;
      T.tick();
      if (dx > 0) prev(); else next();
    });
  };

  // ------------------------------------------------------------ 手機的小視窗：往下拉就關掉
  T.pullClose = function (dlg, canClose, close) {
    var y0 = 0, x0 = 0, t0 = 0, dy = 0, mode = "";
    dlg.addEventListener("touchstart", function (e) {
      var t = e.target;
      mode = "";
      if (!T.phone() || e.touches.length !== 1 || !canClose() || dlg.scrollTop > 0) return;
      if (t.closest && t.closest("input, select, textarea, button, a, [role=button]")) return;
      y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = Date.now(); dy = 0; mode = "track";
    }, { passive: true });
    dlg.addEventListener("touchmove", function (e) {
      if (!mode) return;
      var d = e.touches[0].clientY - y0, dx = Math.abs(e.touches[0].clientX - x0);
      if (mode === "track") {
        if (d < -6 || (dx > 10 && dx > Math.abs(d))) { mode = ""; return; }
        if (d < 8) return;
        mode = "drag";
        dlg.style.transition = "none";
      }
      dy = Math.max(0, d);
      if (e.cancelable) e.preventDefault();
      dlg.style.transform = "translateY(" + dy + "px)";
    }, { passive: false });
    function end(e) {
      if (mode !== "drag") { mode = ""; return; }
      mode = "";
      dlg.style.transition = "transform .18s ease-out";
      if (e.type === "touchend" && (dy > 110 || (dy > 40 && Date.now() - t0 < 260))) {
        dlg.style.transform = "translateY(100%)";
        root.setTimeout(close, 150);
      } else dlg.style.transform = "";
    }
    dlg.addEventListener("touchend", end);
    dlg.addEventListener("touchcancel", end);
  };

  // ------------------------------------------------------------ 下面的選單：一顆果凍泡泡，跟著手指滑，放開就到那一頁（做法從 Tallomi 的 navLens 來）
  /** nav：那一排選單（手機才有作用）。回傳 { sync }：換頁以後叫一次，泡泡彈到現在這一頁。
   *  整排的觸控自己接（touchstart 就 preventDefault）：不然 iPhone 會把圖示當連結拖出來、按久一點跳出網頁預覽。
   *  用 touch 事件不用 pointer：手指滑出選單、滑到螢幕最下面，還是收得到放開。旁白、鍵盤、滑鼠照舊走連結。 */
  T.lens = function (nav, edge) {
    var el = doc.createElement("span"), raf = 0, last = 0, id = null, off = false, under = null, seen = false, wide = 0;
    var x = { at: 0, to: 0, v: 0 }, s = { at: 1, to: 1, v: 0 };     // 位置、大小：各一條彈簧
    el.className = "nav-lens";
    el.setAttribute("aria-hidden", "true");
    nav.insertBefore(el, nav.firstChild);
    // 選單的樣子（v0.49.0，<html data-bar>）：drop 水滴、spot 聚光、wave 波浪、float 浮起。後兩種外框跟著動，由 edge（crystal.js 的 bar）算
    var NS = "http://www.w3.org/2000/svg", art = doc.createElementNS(NS, "svg"), line = doc.createElementNS(NS, "path"), size = { w: 0, h: 0, r: 0 };
    art.setAttribute("class", "nav-edge");
    art.setAttribute("aria-hidden", "true");
    art.appendChild(line);
    nav.insertBefore(art, el);
    function kind() { return doc.documentElement.getAttribute("data-bar") || "drop"; }

    function links() { return [].filter.call(nav.querySelectorAll("a[data-nav]"), function (a) { return a.offsetWidth > 0; }); }
    function mid(a) { return a.offsetLeft + a.offsetWidth / 2; }
    function here() { var a = nav.querySelector('a[aria-current="page"]'); return a && a.offsetWidth ? a : null; }

    function paint() {
      var pull = Math.min(.34, Math.abs(x.v) / 2600);               // 動得快就拉長、變扁：體積差不多，像果凍
      var k = kind(), at = "translateX(" + (x.at - wide / 2).toFixed(2) + "px) ";
      if (k === "wave" || k === "float") line.setAttribute("d", edge(size.w, size.h, size.r, x.at, k));
      if (k === "wave") return;
      if (k === "spot") { el.style.transform = at + "skewX(" + Math.max(-16, Math.min(16, -x.v / 90)).toFixed(2) + "deg)"; return; }      // 光從上面打下來：走得快，下面跟不上
      el.style.transform = at + "scale(" + (s.at * (1 + pull)).toFixed(4) + "," + (s.at * (1 - pull * .55)).toFixed(4) + ")";
    }
    function spring(o, k, c, dt) { o.v += ((o.to - o.at) * k - o.v * c) * dt; o.at += o.v * dt; }
    function step(t) {
      var left = Math.min(.05, Math.max(.001, (t - last) / 1000)), live = id !== null;
      last = t; raf = 0;
      while (left > 0) {                                            // 固定的小步：60、120 Hz 的螢幕彈起來一樣
        var dt = Math.min(left, 1 / 240);
        spring(x, live ? 900 : 330, live ? 46 : 21, dt);            // 跟著手指：緊緊跟著；放開：衝過頭一點再彈回來
        spring(s, 420, 17, dt);
        left -= dt;
      }
      if (!live && Math.abs(x.to - x.at) < .2 && Math.abs(x.v) < 4 && Math.abs(s.to - s.at) < .002 && Math.abs(s.v) < .02) { x.at = x.to; x.v = 0; s.at = s.to; s.v = 0; paint(); return; }
      paint();
      raf = root.requestAnimationFrame(step);
    }
    function move(jump) {
      if (jump || T.still() || !seen) { x.at = x.to; s.at = s.to = 1; x.v = s.v = 0; seen = true; paint(); return; }
      if (!raf) { last = root.performance.now(); raf = root.requestAnimationFrame(step); }
    }
    function mark(a) {
      if (a === under) return;
      if (under) under.classList.remove("under");
      under = a;
      if (a) a.classList.add("under");
    }
    function sync(jump) {
      if (id !== null) return;
      var a = T.phone() ? here() : null;
      nav.classList.toggle("has-lens", !!a);
      if (!a) { seen = false; return; }
      wide = kind() === "float" ? 42 : Math.min(a.offsetWidth - 2, kind() === "spot" ? 72 : 84);
      el.style.width = wide + "px";
      size = { w: nav.clientWidth, h: nav.clientHeight, r: Math.min(nav.clientHeight / 2, parseFloat(root.getComputedStyle(nav).borderTopLeftRadius) || 0) };
      x.to = mid(a);
      s.to = 1;
      move(jump);
    }

    function follow(t) {
      var r = nav.getBoundingClientRect(), all = links(), px = t.clientX - r.left - nav.clientLeft, best = null, a = mid(all[0]), b = mid(all[all.length - 1]);
      all.forEach(function (l) { if (!best || Math.abs(mid(l) - px) < Math.abs(mid(best) - px)) best = l; });
      off = t.clientY < r.top - 80;                                 // 手指往上離開選單：不換頁
      if (off) { mark(null); x.to = mid(here() || best); s.to = 1; move(); return; }
      var rim = kind() === "drop" ? wide * .58 + 2 : a, pull = Math.max(0, a - px, px - b);
      x.to = Math.max(rim, Math.min(size.w - rim, px));      // 拉到底就停在邊邊，再拉只會被擠扁
      s.to = T.still() ? 1 : 1.16 - Math.min(.12, pull / 400);
      if (under && best !== under) T.tick();
      mark(best);
      move();
    }
    function mine(e) { for (var i = 0; i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === id) return e.changedTouches[i]; return null; }
    function done(open) {
      var a = under;
      id = null;
      mark(null);
      nav.classList.remove("live");
      if (open && a && !off) a.click();
      sync();
    }
    nav.addEventListener("touchstart", function (e) {
      if (!T.phone() || !links().length) return;
      if (e.cancelable) e.preventDefault();
      if (id !== null && e.touches.length > 1) return;              // 第二根手指不算
      var t = e.changedTouches[0];
      id = t.identifier; off = false;
      nav.classList.add("live", "has-lens");
      follow(t);
    }, { passive: false });
    nav.addEventListener("touchmove", function (e) { var t = mine(e); if (!t) return; if (e.cancelable) e.preventDefault(); follow(t); }, { passive: false });
    nav.addEventListener("touchend", function (e) { if (!mine(e)) return; if (e.cancelable) e.preventDefault(); done(true); }, { passive: false });
    nav.addEventListener("touchcancel", function () { if (id !== null) done(false); });
    doc.addEventListener("visibilitychange", function () { if (id !== null) done(false); });
    nav.addEventListener("contextmenu", function (e) { if (T.phone() && T.coarse()) e.preventDefault(); });
    if (root.ResizeObserver) new root.ResizeObserver(function () { sync(true); }).observe(nav); else root.addEventListener("resize", function () { sync(true); });
    return { sync: sync };
  };

  /** 頁面裡的連結（#標籤、月曆…）是按鈕，不是網頁：按住不要拖出來。順便讓 iPhone 的按下去（:active）有反應。 */
  T.press = function () {
    doc.addEventListener("dragstart", function (e) { var a = e.target && e.target.closest && e.target.closest('a[href^="#"]'); if (a) e.preventDefault(); });
    doc.addEventListener("touchstart", function () {}, { passive: true });
  };

  // ------------------------------------------------------------ 輕輕一震：Android 有 vibrate；iPhone 用系統開關被撥動時自己的那一下（iOS 17.4 起）
  var lb = null;
  T.tick = function () {
    try {
      if (!T.coarse()) return;
      if (root.navigator.vibrate) { root.navigator.vibrate(6); return; }
      if (!lb) {
        var inp = doc.createElement("input");
        inp.type = "checkbox";
        inp.setAttribute("switch", "");
        inp.tabIndex = -1;
        lb = doc.createElement("label");
        lb.className = "tick-lb";
        lb.setAttribute("aria-hidden", "true");
        lb.appendChild(inp);
        doc.body.appendChild(lb);
      }
      lb.click();
    } catch (e) { /* 沒有就算了 */ }
  };

  root.DaybookTouch = T;
})(typeof self !== "undefined" ? self : this);
