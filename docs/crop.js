/*
 * Daybook — 在一張圖（或 PDF 的一頁）上框一個範圍（v0.35.0）。
 *
 * 只做「框」：畫面上放那張圖、上面一個可以拖的框（四個角、整個框），回報框佔整張圖的比例。
 * 裁出來的圖由叫它的人自己存成新的一張（原圖、原 PDF 不動）。不連網、不用套件。
 *
 *   var c = DaybookCrop.mount(holder, pic, { x, y, w, h }, onChange)   pic：<canvas> 或 <img>；框是 0～1 的比例，原點在左上
 *   c.get() → { x, y, w, h }      c.set(box)      c.swap(pic)（換一張圖，框不動）
 *   DaybookCrop.cut(pic, box, maxEdge) → <canvas>（把框裡的那一塊畫出來；maxEdge：最長邊最多幾個點）
 *   DaybookCrop.tight(canvas, box) → box（把框往裡縮到有東西的地方；整塊是白的就原樣）
 */
(function (root) {
  "use strict";
  var doc = root.document, MIN = 0.03;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function fix(b) {
    var w = clamp(b.w, MIN, 1), hh = clamp(b.h, MIN, 1);
    return { x: clamp(b.x, 0, 1 - w), y: clamp(b.y, 0, 1 - hh), w: w, h: hh };
  }

  function mount(holder, pic, box0, onChange) {
    var wrap = doc.createElement("div"), frame = doc.createElement("div"), box = fix(box0 || { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }), names = { nw: "左上角", ne: "右上角", sw: "左下角", se: "右下角" };
    wrap.className = "crop";
    frame.className = "crop-box";
    frame.setAttribute("data-crop-box", "1");
    pic.classList.add("crop-pic");
    wrap.appendChild(pic);
    wrap.appendChild(frame);
    function paint() {
      frame.style.left = box.x * 100 + "%"; frame.style.top = box.y * 100 + "%";
      frame.style.width = box.w * 100 + "%"; frame.style.height = box.h * 100 + "%";
    }
    function changed() { paint(); if (onChange) onChange(box); }
    /** 拖：which = "move" 或哪一個角。照按下去時的框和手指移了多少算，不會越拖越歪。 */
    function drag(e, which) {
      if (e.button) return;
      e.preventDefault(); e.stopPropagation();
      var r = wrap.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, b0 = { x: box.x, y: box.y, w: box.w, h: box.h }, el = e.currentTarget, id = e.pointerId;
      try { el.setPointerCapture(id); } catch (x) { /* 舊的瀏覽器：照樣跟著 window 的事件 */ }
      function move(ev) {
        if (ev.pointerId !== id || !r.width || !r.height) return;
        var dx = (ev.clientX - x0) / r.width, dy = (ev.clientY - y0) / r.height, x1 = b0.x + b0.w, y1 = b0.y + b0.h;
        if (which === "move") box = fix({ x: b0.x + dx, y: b0.y + dy, w: b0.w, h: b0.h });
        else {
          var L = b0.x, T = b0.y, R = x1, B = y1;
          if (which.indexOf("w") >= 0) L = clamp(b0.x + dx, 0, R - MIN); else R = clamp(x1 + dx, L + MIN, 1);
          if (which.indexOf("n") >= 0) T = clamp(b0.y + dy, 0, B - MIN); else B = clamp(y1 + dy, T + MIN, 1);
          box = { x: L, y: T, w: R - L, h: B - T };
        }
        changed();
      }
      function up(ev) {
        if (ev.pointerId !== id) return;
        root.removeEventListener("pointermove", move); root.removeEventListener("pointerup", up); root.removeEventListener("pointercancel", up);
      }
      root.addEventListener("pointermove", move); root.addEventListener("pointerup", up); root.addEventListener("pointercancel", up);
    }
    frame.addEventListener("pointerdown", function (e) { if (e.target === frame) drag(e, "move"); });
    Object.keys(names).forEach(function (k) {
      var b = doc.createElement("button");
      b.type = "button"; b.className = "crop-h crop-" + k; b.setAttribute("data-crop-h", k);
      b.setAttribute("aria-label", "框的" + names[k] + "：拖著調整，或用方向鍵");
      b.addEventListener("pointerdown", function (e) { drag(e, k); });
      b.addEventListener("keydown", function (e) {          // 鍵盤、旁白：方向鍵一次移 1%
        var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (!d) return;
        e.preventDefault();
        var L = box.x, T = box.y, R = box.x + box.w, B = box.y + box.h, s = e.shiftKey ? 0.05 : 0.01;
        if (k.indexOf("w") >= 0) L = clamp(L + d[0] * s, 0, R - MIN); else R = clamp(R + d[0] * s, L + MIN, 1);
        if (k.indexOf("n") >= 0) T = clamp(T + d[1] * s, 0, B - MIN); else B = clamp(B + d[1] * s, T + MIN, 1);
        box = { x: L, y: T, w: R - L, h: B - T };
        changed();
      });
      frame.appendChild(b);
    });
    // 滑鼠在框外面拖：重新拉一個框（手指在框外面是捲動，不搶）
    wrap.addEventListener("pointerdown", function (e) {
      if (e.pointerType !== "mouse" || e.button || (e.target !== wrap && e.target !== pic)) return;
      var r = wrap.getBoundingClientRect();
      if (!r.width || !r.height) return;
      box = fix({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, w: MIN, h: MIN });
      changed();
      drag({ button: 0, preventDefault: function () { e.preventDefault(); }, stopPropagation: function () {}, clientX: e.clientX, clientY: e.clientY, currentTarget: wrap, pointerId: e.pointerId }, "se");
    });
    holder.appendChild(wrap);
    paint();
    return {
      el: wrap,
      get: function () { return { x: box.x, y: box.y, w: box.w, h: box.h }; },
      set: function (b) { box = fix(b); paint(); },
      swap: function (next) { next.classList.add("crop-pic"); wrap.replaceChild(next, pic); pic = next; }
    };
  }

  /** 把框裡的那一塊畫成一張新的圖（原圖不動）。 */
  function cut(pic, box, maxEdge) {
    var W = pic.naturalWidth || pic.width, H = pic.naturalHeight || pic.height, b = fix(box);
    var sx = Math.round(b.x * W), sy = Math.round(b.y * H), sw = Math.max(1, Math.round(b.w * W)), sh = Math.max(1, Math.round(b.h * H));
    var k = maxEdge && Math.max(sw, sh) > maxEdge ? maxEdge / Math.max(sw, sh) : 1, c = doc.createElement("canvas");
    c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
    var g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(pic, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c;
  }

  /** 框裡四周是白的就往裡縮（留一點邊）。讀不了點（太舊的瀏覽器）、整塊都是白的 → 原樣。 */
  function tight(canvas, box) {
    var b = fix(box), W = canvas.width, H = canvas.height, x0 = Math.floor(b.x * W), y0 = Math.floor(b.y * H), w = Math.max(1, Math.floor(b.w * W)), hh = Math.max(1, Math.floor(b.h * H)), data;
    try { data = canvas.getContext("2d").getImageData(x0, y0, w, hh).data; } catch (e) { return b; }
    var L = w, R = -1, T = hh, B = -1, x, y, i, step = Math.max(1, Math.floor(Math.min(w, hh) / 400));
    for (y = 0; y < hh; y += step) for (x = 0; x < w; x += step) {
      i = (y * w + x) * 4;
      if (data[i] < 236 || data[i + 1] < 236 || data[i + 2] < 236) { if (x < L) L = x; if (x > R) R = x; if (y < T) T = y; if (y > B) B = y; }
    }
    if (R < 0 || (R - L) < 0.15 * w || (B - T) < 0.15 * hh) return b;          // 沒有東西、或只有一點點（多半是雜點）：不縮
    var pad = Math.round(0.012 * Math.max(W, H));
    L = Math.max(0, L - pad); T = Math.max(0, T - pad); R = Math.min(w - 1, R + pad); B = Math.min(hh - 1, B + pad);
    return fix({ x: (x0 + L) / W, y: (y0 + T) / H, w: (R - L + 1) / W, h: (B - T + 1) / H });
  }

  root.DaybookCrop = { mount: mount, cut: cut, tight: tight, fix: fix };
})(typeof self !== "undefined" ? self : this);
