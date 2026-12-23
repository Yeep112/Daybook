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
