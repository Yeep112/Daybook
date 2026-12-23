/* 在照片上標註：箭頭、圈、筆、字。畫完存成新的一張，原圖不動。
 * 每一筆都記成照片上的座標（不是螢幕上的），所以存出來的和看到的一樣清楚。
 */
(function (root) {
  "use strict";
  var doc = root.document;
  var COLORS = [["#ff3b30", "紅"], ["#ffd60a", "黃"], ["#30d5c8", "青"], ["#ffffff", "白"], ["#111111", "黑"]];
  var TOOLS = [["arrow", "箭頭"], ["ring", "圈"], ["pen", "筆"], ["text", "字"]];

  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }

  /** 畫一筆。u：這張照片的「一格」有多大（粗細、字的大小跟著照片走）。 */
  function stroke(g, s, u) {
    var p = s.p, a = p[0], b = p[p.length - 1];
    function path(width, color) {
      g.lineWidth = width; g.strokeStyle = color; g.lineCap = g.lineJoin = "round";
      g.beginPath();
      if (s.tool === "ring") {
        g.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.max(1, Math.abs(b.x - a.x) / 2), Math.max(1, Math.abs(b.y - a.y) / 2), 0, 0, Math.PI * 2);
      } else if (s.tool === "arrow") {
        var t = Math.atan2(b.y - a.y, b.x - a.x), n = Math.min(u * 7, Math.hypot(b.x - a.x, b.y - a.y) * .5);
        g.moveTo(a.x, a.y); g.lineTo(b.x, b.y);
        g.moveTo(b.x - n * Math.cos(t - .5), b.y - n * Math.sin(t - .5)); g.lineTo(b.x, b.y);
        g.lineTo(b.x - n * Math.cos(t + .5), b.y - n * Math.sin(t + .5));
      } else {
        g.moveTo(a.x, a.y);
        p.forEach(function (q) { g.lineTo(q.x, q.y); });
        if (p.length === 1) g.lineTo(a.x + .1, a.y);
      }
      g.stroke();
    }
    var edge = s.color === "#111111" ? "rgba(255,255,255,.75)" : "rgba(0,0,0,.45)";       // 描一圈邊：亮的、暗的照片上都看得到
    if (s.tool === "text") {
      g.font = "600 " + Math.round(u * 13) + 'px "PingFang TC", "Microsoft JhengHei UI", "Noto Sans CJK TC", system-ui, sans-serif';
      g.textBaseline = "middle"; g.lineJoin = "round";
      g.lineWidth = u * 2; g.strokeStyle = edge; g.strokeText(s.text, a.x, a.y);
      g.fillStyle = s.color; g.fillText(s.text, a.x, a.y);
      return;
    }
    path(u * 2.4, edge);
    path(u * 1.4, s.color);
  }

  /** 打開標註。done(blob)：按了儲存（JPEG）。 */
  function open(blob, done) {
    var url = root.URL.createObjectURL(blob), img = new root.Image(), before = doc.activeElement;
    var tool = "arrow", color = COLORS[0][0], list = [], now = null, u = 1;
    var box = el("div", "draw"), stage = el("div", "draw-stage"), c = el("canvas"), bar = el("div", "draw-bar"), g = c.getContext("2d");
    box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "在照片上標註"); box.setAttribute("aria-modal", "true");

    function paint() {
      g.drawImage(img, 0, 0, c.width, c.height);
      list.concat(now ? [now] : []).forEach(function (s) { stroke(g, s, u); });
      undo.disabled = save.disabled = !list.length;
    }
    function at(e) { var r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) * c.width / r.width, y: (e.clientY - r.top) * c.height / r.height }; }
    function off() { root.URL.revokeObjectURL(url); doc.removeEventListener("keydown", key, true); box.remove(); if (before && before.focus && doc.contains(before)) before.focus(); }
    function key(e) {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); if (!field.hidden) { field.hidden = true; now = null; paint(); } else if (!list.length) off(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && field.hidden) { e.preventDefault(); list.pop(); paint(); }
    }
    function group(items, get, set, make) {
      var wrap = el("div", "draw-group"), all = [];
      items.forEach(function (it) {
        var b = make(it);
        b.type = "button";
        b.addEventListener("click", function () { set(it[0]); all.forEach(function (x) { x[1].setAttribute("aria-pressed", x[0] === get() ? "true" : "false"); }); });
        b.setAttribute("aria-pressed", it[0] === get() ? "true" : "false");
        all.push([it[0], b]);
        wrap.appendChild(b);
      });
      return wrap;
    }
    bar.appendChild(group(TOOLS, function () { return tool; }, function (v) { tool = v; }, function (t) { return el("button", "draw-tool", t[1]); }));
    bar.appendChild(group(COLORS, function () { return color; }, function (v) { color = v; }, function (t) {
      var b = el("button", "draw-color"); b.setAttribute("aria-label", t[1]); b.style.background = t[0]; return b;
    }));
    var acts = el("div", "draw-group"), undo = el("button", "draw-tool", "上一步"), cancel = el("button", "draw-tool", "取消"), save = el("button", "draw-tool main", "儲存");
    [undo, cancel, save].forEach(function (b) { b.type = "button"; acts.appendChild(b); });
    bar.appendChild(acts);
    var field = el("form", "draw-text"), input = el("input"), put = el("button", "draw-tool main", "放上去");
    input.type = "text"; input.maxLength = 60; input.placeholder = "要寫的字"; input.setAttribute("aria-label", "要寫的字"); input.setAttribute("enterkeyhint", "done");
    put.type = "submit"; field.hidden = true;
    field.appendChild(input); field.appendChild(put);
    field.addEventListener("submit", function (e) {
      e.preventDefault();
      if (now && input.value.trim()) { now.text = input.value.trim(); list.push(now); }
      now = null; field.hidden = true; input.value = ""; paint();
    });

    c.addEventListener("pointerdown", function (e) {
      if (!e.isPrimary) return;
      e.preventDefault();
      if (tool === "text") { now = { tool: tool, color: color, p: [at(e)], text: "…" }; field.hidden = false; paint(); input.focus(); return; }
      try { c.setPointerCapture(e.pointerId); } catch (x) { /* 沒有也能畫 */ }
      now = { tool: tool, color: color, p: [at(e)] };
      paint();
    });
    c.addEventListener("pointermove", function (e) {
      if (!now || now.tool === "text") return;
      if (now.tool === "pen") now.p.push(at(e)); else now.p[1] = at(e);
      paint();
    });
    function up() {
      if (!now || now.tool === "text") return;
      var a = now.p[0], b = now.p[now.p.length - 1];
      if (now.tool === "pen" || Math.hypot(b.x - a.x, b.y - a.y) > u * 3) list.push(now);      // 只點一下的箭頭、圈不算
      now = null; paint();
    }
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", function () { now = null; paint(); });
    undo.addEventListener("click", function () { list.pop(); paint(); });
    cancel.addEventListener("click", off);
    save.addEventListener("click", function () {
      now = null; paint();
      save.disabled = true;
      c.toBlob(function (b) { off(); if (b) done(b); }, "image/jpeg", .9);
    });
    img.onload = function () { c.width = img.naturalWidth; c.height = img.naturalHeight; u = Math.max(c.width, c.height) / 260; paint(); };
    stage.appendChild(c);
    box.appendChild(stage); box.appendChild(field); box.appendChild(bar);
    doc.addEventListener("keydown", key, true);
    doc.body.appendChild(box);
    cancel.focus();
    img.src = url;
  }

  root.DaybookDraw = { open: open };
})(typeof self !== "undefined" ? self : this);
