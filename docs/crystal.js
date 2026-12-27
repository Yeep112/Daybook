/* 頁首的晶體（v0.44.0）：每一頁用自己的資料長出一塊。全部在這台裝置上算；只給形狀（SVG 的路徑），不放任何字、不放圖片檔。
 *
 *  每一種：X.xxx(資料, w, h) → [{ d, c, o, s, w, f }]
 *    d 路徑　c 顏色（"g" 漸層、"m" 主色、"l" 逾期的紅、"n" 淡淡的格子、"p" 底色）　o 透明度　s 1＝畫線（不填滿）　w 線寬　k 第幾批長出來（動畫用）
 *  資料一樣就畫得一樣；筆數有上限，手機切頁不能變慢（tests/crystal.test.js）。
 */
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make(require("./scene.js")); else root.DaybookCrystal = make(root.DaybookScene);
})(typeof self !== "undefined" ? self : this, function (Z) {
  "use strict";
  var S3 = Math.sqrt(3);

  function r1(n) { return Math.round(n * 10) / 10; }
  function poly(p) { return "M" + p.map(function (a) { return r1(a[0]) + " " + r1(a[1]); }).join("L") + "Z"; }
  /** 六角形：尖的朝上。 */
  function hex(x, y, r) { var p = []; for (var i = 0; i < 6; i++) { var a = Math.PI / 180 * (60 * i - 90); p.push([x + r * Math.cos(a), y + r * Math.sin(a)]); } return poly(p); }
  function dot(x, y, r) { return "M" + r1(x - r) + " " + r1(y) + "a" + r1(r) + " " + r1(r) + " 0 1 0 " + r1(2 * r) + " 0a" + r1(r) + " " + r1(r) + " 0 1 0 " + r1(-2 * r) + " 0Z"; }
  /** 畫面裡的蜂巢格子，離 (cx, cy) 近的排前面。 */
  function sites(cx, cy, r, w, h) {
    var out = [], n = Math.ceil(Math.max(w, h) / r) + 2;
    for (var j = -n; j <= n; j++) for (var i = -n; i <= n; i++) {
      var x = cx + r * S3 * (i + (j & 1) / 2), y = cy + r * 1.5 * j;
      if (x > -r && x < w + r && y > -r && y < h + r) out.push([x, y, (x - cx) * (x - cx) + (y - cy) * (y - cy)]);
    }
    return out.sort(function (a, b) { return a[2] - b[2] || a[1] - b[1] || a[0] - b[0]; });
  }
  /** 同樣顏色、透明度的併成一條路徑：畫面上的節點才不會太多。 */
  function pack() {
    var by = {}, list = [];
    return {
      add: function (d, c, o, more) {
        more = more || {};
        var key = [c, o, more.s || 0, more.w || 0, more.k || 0].join();
        if (!by[key]) list.push(by[key] = { d: "", c: c, o: o, s: more.s || 0, w: more.w || 0, k: more.k || 0 });
        by[key].d += d;
      },
      done: function () { return list; }
    };
  }

  /** 待辦：蜂巢晶格。t = { late, open, done }（幾項）。中間先放逾期的，再來還沒做的（空心），外圈是最近做完的（實心）。 */
  function todos(t, w, h, up) {                                // up：手機的按鈕在下面排成一排，中心往上移一點才不會被蓋到
    var p = pack(), r = 13, l = sites(w * .79, h * (up ? .39 : .5), r, w, h), i = 0, k;
    var free = up ? l.filter(function (q) { return q[1] > r && q[1] < h * .6 && q[0] > w * .52; }) : l, cap = Math.min(free.length, 70);      // 只放在按鈕上面、字的右邊
    if (up) l = free.concat(l.filter(function (q) { return free.indexOf(q) < 0; }));
    for (k = 0; k < t.late && i < cap; k++, i++) p.add(hex(l[i][0], l[i][1], r * .86), "l", .9, { k: 0 });
    for (k = 0; k < t.open && i < cap; k++, i++) { p.add(hex(l[i][0], l[i][1], r * .8), "m", 1, { s: 1, w: 2.2, k: 1 }); p.add(hex(l[i][0], l[i][1], r * .8), "m", .1, { k: 1 }); }
    for (k = 0; k < t.done && i < cap; k++, i++) p.add(hex(l[i][0], l[i][1], r * .86), "g", k < 12 ? .92 : k < 30 ? .62 : .36, { k: 2 + Math.min(3, Math.floor(k / 12)) });
    for (; i < l.length; i++) p.add(hex(l[i][0], l[i][1], r * .86), "n", 1, { s: 1, w: 1 });
    return p.done();
  }

  /** 日誌：三個多月的晶格，一格一天，最右邊是這一週。days = [最舊 … 今天] 每天 0–4；first 是第一天星期幾（0＝星期一）。 */
  function year(days, first, w, h) {
    var p = pack(), r = Math.min(8.4, (h - 24) / 11), weeks = Math.ceil((days.length + first) / 7), x0 = w - 20 - (weeks - .5) * r * S3, y0 = h / 2 - 4.5 * r;
    days.forEach(function (n, i) {
      var c = Math.floor((i + first) / 7), row = (i + first) % 7, x = x0 + c * r * S3 + (row & 1) * r * S3 / 2, y = y0 + row * r * 1.5;
      if (n) p.add(hex(x, y, r * .86), "g", [0, .34, .56, .78, 1][n], { k: 1 + Math.floor(c / 7) }); else p.add(hex(x, y, r * .6), "n", 1);
      if (i === days.length - 1) p.add(hex(x, y, r * 1.12), "m", 1, { s: 1, w: 1.6, k: 5 });
    });
    return p.done();
  }

  /** 文獻：繞射圖。list = [{ id, s: 0–3 讀到哪, to: [有關聯的 id] }]，新的在裡面。一篇佔一個倒晶格點，越亮讀得越深。 */
  function spots(list, w, h) {
    var p = pack(), cx = w * .78, cy = h * .5, a = 17, l = sites(cx, cy, a, w, h), at = {};
    [1.9, 3.3, 4.9].forEach(function (k) { p.add(dot(cx, cy, a * k), "n", 1, { s: 1, w: 1 }); });
    l.forEach(function (q, i) { if (!i || i > list.length) p.add(dot(q[0], q[1], i ? 1.5 : 3.2), i ? "n" : "m", i ? 1 : .35); });
    list = list.slice(0, l.length - 1);
    list.forEach(function (x, i) { at[x.id] = l[i + 1]; });
    list.forEach(function (x) { (x.to || []).forEach(function (id) { if (at[id]) p.add("M" + r1(at[x.id][0]) + " " + r1(at[x.id][1]) + "L" + r1(at[id][0]) + " " + r1(at[id][1]), "m", .55, { s: 1, w: 1.4, k: 3 }); }); });
    list.forEach(function (x, i) {
      var q = at[x.id], s = Math.max(0, Math.min(3, x.s || 0)), k = 1 + Math.min(4, Math.floor(i / 6));
      if (s) p.add(dot(q[0], q[1], 5 + s * 3), "g", .14 + s * .04, { k: k });
      p.add(dot(q[0], q[1], 3 + s * 1.35), "g", [.42, .66, .85, 1][s], { k: k });
    });
    return p.done();
  }

  /** 樣品：二維材料疊起來。list = [{ n: 幾筆紀錄, open: 還沒做的 }]，最近動過的在最上面。 */
  function stack(list, w, h) {
    var p = pack(), l = list.slice(0, 7).reverse(), cx = w * .77, a = 76, b = 25, gap = 5, max = h - 2 * b - 18, t, sum = 0, y;
    if (!l.length) l = [{ n: 0 }];
    t = l.map(function (x) { var v = 5 + Math.min(13, Math.sqrt(x.n || 0) * 2.6); sum += v + gap; return v; });
    var z = Math.min(1, max / sum);
    y = h / 2 + sum * z / 2;
    l.forEach(function (x, i) {
      var d = t[i] * z, top = y - d, k = i, o = .38 + .62 * (i + 1) / l.length;
      p.add(poly([[cx - a, top], [cx, top + b], [cx, y + b], [cx - a, y]]), "p", 1, { k: k }); p.add(poly([[cx, top + b], [cx + a, top], [cx + a, y], [cx, y + b]]), "p", 1, { k: k }); p.add(poly([[cx, top - b], [cx + a, top], [cx, top + b], [cx - a, top]]), "p", 1, { k: k });
      p.add(poly([[cx - a, top], [cx, top + b], [cx, y + b], [cx - a, y]]), "g", r1(o * .72 * 10) / 10, { k: k });
      p.add(poly([[cx, top + b], [cx + a, top], [cx + a, y], [cx, y + b]]), "g", r1(o * 10) / 10, { k: k });
      p.add(poly([[cx, top - b], [cx + a, top], [cx, top + b], [cx - a, top]]), "g", r1(o * .34 * 100) / 100, { k: k });
      p.add(poly([[cx, top - b], [cx + a, top], [cx, top + b], [cx - a, top]]), "m", .45, { s: 1, w: .8, k: k });
      y = top - gap * z;
    });
    return p.done();
  }

  /** 記事本：水晶簇，一頁一根，越長寫越多。list = [{ n: 幾個字, pin }]，新的在中間。 */
  function cluster(list, w, h) {
    var p = pack(), l = list.slice(0, 13), cx = w * .78, base = h + 10, m = Math.max(1, l.length);
    if (!l.length) l = [{ n: 0 }, { n: 0 }, { n: 0 }];
    l = l.map(function (x, i) {                                // 中間、右、左、右、左…往外排
      var side = i ? (i & 1 ? 1 : -1) * Math.ceil(i / 2) : 0, step = Math.min(17, 104 / m);
      return { side: side, deg: side * step, len: (52 + Math.min(62, Math.log(1 + (x.n || 0)) * 9.5)) * (1 - Math.abs(side) * .055) * h / 150, wide: 15 - Math.min(6, Math.abs(side)), pin: x.pin };
    }).sort(function (a, b) { return Math.abs(b.side) - Math.abs(a.side) || a.side - b.side; });
    l.forEach(function (x, i) {
      var t = x.deg * Math.PI / 180, sin = Math.sin(t), cos = Math.cos(t), v = x.wide, tip = v * 1.25, c = x.pin ? "m" : "g", k = Math.min(5, i);
      function at(u, y) { return [cx + x.side * 5 + u * cos + y * sin, base - y * cos + u * sin]; }        // u 橫的、y 沿著晶體往外
      var L = x.len - tip, a = at(-v, 0), b = at(-v * .25, 0), d = at(v, 0), a2 = at(-v, L), b2 = at(-v * .25, L + tip * .22), d2 = at(v, L - tip * .1), top = at(v * .1, x.len);
      p.add(poly([a, d, d2, top, a2]), "p", 1, { k: k });
      p.add(poly([a, b, b2, a2]), c, .5, { k: k }); p.add(poly([b, d, d2, b2]), c, .92, { k: k });
      p.add(poly([a2, b2, top]), c, .28, { k: k }); p.add(poly([b2, d2, top]), c, .64, { k: k });
      p.add(poly([a, d, d2, top, a2]), "p", .8, { s: 1, w: 1, k: k });
    });
    return p.done();
  }

  /** 一週：七個波。days = [{ n: 還沒做, done }]（星期一到日），now 是今天第幾天（不在這週 → -1）。 */
  function wave(days, now, w, h, up) {                         // up：手機的按鈕排成兩排，波往上移才不會被蓋到
    var p = pack(), x0 = w * .5, step = (w - 26 - x0) / 6, base = h * (up ? .45 : .8), top = h * (up ? .36 : .62), big = Math.max(4, Math.max.apply(null, days.map(function (d) { return d.n + d.done; })));
    function line(f) {
      var d = "", x, i, y;
      for (x = x0 - step * .9; x <= w + 2; x += 6) {
        for (y = 0, i = 0; i < 7; i++) { var u = (x - x0 - i * step) / (step * .36); y += f(days[i]) / big * Math.exp(-u * u); }
        d += (d ? "L" : "M") + r1(x) + " " + r1(base - Math.min(1.04, y) * top);
      }
      return d;
    }
    for (var g = 0; g < 4; g++) p.add("M" + r1(x0 - step) + " " + r1(base - g * top / 3) + "H" + w, "n", 1, { s: 1, w: 1 });
    var all = line(function (d) { return d.n + d.done; }), did = line(function (d) { return d.done; });
    p.add(all + "L" + w + " " + r1(base) + "L" + r1(x0 - step * .9) + " " + r1(base) + "Z", "g", .2, { k: 1 });
    p.add(did + "L" + w + " " + r1(base) + "L" + r1(x0 - step * .9) + " " + r1(base) + "Z", "g", .75, { k: 2 });
    p.add(all, "m", 1, { s: 1, w: 2, k: 1 });
    days.forEach(function (d, i) { p.add(dot(x0 + i * step, base + 11, i === now ? 4.5 : 2.4), i === now ? "m" : "n", 1, { k: 3 }); });
    return p.done();
  }

  /** 每月固定：一圈是一個月。days 這個月幾天、now 今天幾號（別的月 → 0）、list = [{ day, done, late }]。 */
  function dial(days, now, list, w, h) {
    var p = pack(), cx = w * .78, cy = h * .5, R = Math.min(h * .38, 60);
    function pt(d, r) { var a = 2 * Math.PI * (d - 1) / days - Math.PI / 2; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }
    p.add(dot(cx, cy, R), "n", 1, { s: 1, w: 9 });
    if (now) {
      var e = pt(now, R), s = pt(1, R);
      if (now > 1) p.add("M" + r1(s[0]) + " " + r1(s[1]) + "A" + r1(R) + " " + r1(R) + " 0 " + ((now - 1) / days > .5 ? 1 : 0) + " 1 " + r1(e[0]) + " " + r1(e[1]), "g", .8, { s: 1, w: 9, k: 1 });
      p.add("M" + r1(cx) + " " + r1(cy) + "L" + pt(now, R - 12).map(r1).join(" "), "m", 1, { s: 1, w: 2.4, k: 2 }); p.add(dot(cx, cy, 4), "m", 1, { k: 2 });
    }
    for (var d = 1; d <= days; d++) p.add("M" + pt(d, R + 9).map(r1).join(" ") + "L" + pt(d, R + (d % 5 === 1 ? 14 : 11.5)).map(r1).join(" "), "n", 1, { s: 1, w: 1.4 });
    list.slice(0, 60).forEach(function (x) {
      var q = pt(Math.min(days, x.day), R);
      p.add(dot(q[0], q[1], 7.5), "p", 1, { k: 3 }); p.add(dot(q[0], q[1], 5.4), x.late ? "l" : "m", x.done ? .4 : 1, { k: 3 });
    });
    return p.done();
  }

  /** 經歷：一項一條，照時間排。list = [[從, 到]]，都是 0–1。 */
  function spans(list, w, h) {
    var p = pack(), l = list.slice(0, 9), x0 = w * .52, x1 = w - 22, gap = Math.min(15, (h - 36) / Math.max(1, l.length)), y = h / 2 - gap * (l.length - 1) / 2;
    for (var i = 0; i <= 6; i++) p.add("M" + r1(x0 + (x1 - x0) * i / 6) + " 14V" + (h - 14), "n", 1, { s: 1, w: 1 });
    l.forEach(function (s, n) { var a = x0 + (x1 - x0) * s[0], b = Math.max(a + 5, x0 + (x1 - x0) * s[1]); p.add("M" + r1(a) + " " + r1(y + n * gap) + "H" + r1(b), "g", r1((1 - n * .07) * 100) / 100, { s: 1, w: Math.min(8, gap * .58), k: Math.min(5, n) }); });
    return p.done();
  }

  /** 樣品自己的形狀：撕下來的薄片（邊都是 60 度的倍數），名字一樣就一樣；裡面一圈一圈是台階，紀錄越多越多層。 */
  function flake(name, n, w, h, where) {                       // where："mid" 放在正中間（樣品的封面）、"narrow" 手機的頁首（小一點、再靠右，才不會疊到字）；沒有就是電腦的頁首
    var mid = where === "mid", box = mid ? [.5, .36, .38] : where === "narrow" ? [.82, .135, .36] : [.79, .17, .42];
    var p = pack(), v = [0, 1, 2, 3].map(function (i) { return .55 + Z.hash(name + "/" + i) * .75; }), side = [v[0], v[1], v[2], v[3], v[0] + v[1] - v[3], v[1] + v[2] + v[3] - v[0] - v[1] + 0];
    side[4] = Math.max(.25, v[0] + v[1] - v[3]); side[3] = v[0] + v[1] - side[4]; side[5] = Math.max(.25, v[1] + v[2] - side[4]); side[2] = side[4] + side[5] - v[1];      // 六條邊接得起來
    var x = 0, y = 0, pts = [], turn = Z.hash(name + "/turn") * 60, i, cx, cy, big = 0;
    for (i = 0; i < 6; i++) { pts.push([x, y]); var a = Math.PI / 180 * (60 * i + turn); x += side[i] * Math.cos(a); y += side[i] * Math.sin(a); }
    cx = pts.reduce(function (s, q) { return s + q[0]; }, 0) / 6; cy = pts.reduce(function (s, q) { return s + q[1]; }, 0) / 6;
    pts = pts.map(function (q) { big = Math.max(big, Math.abs(q[1] - cy) / (h * box[2]), Math.abs(q[0] - cx) / (w * box[1])); return [q[0] - cx, q[1] - cy]; });
    var layers = Math.max(1, Math.min(6, 1 + Math.floor(Math.sqrt(n || 0)))), dx = (Z.hash(name + "/dx") - .5) * 26, dy = (Z.hash(name + "/dy") - .5) * 16;
    var x0 = w * box[0];
    if (!mid) sites(x0, h * .5, 9, w, h).forEach(function (q) { if (q[0] > w * .5) p.add(dot(q[0], q[1], 1), "n", 1); });
    for (i = 0; i < layers; i++) {
      var z = 1 - i / (layers + .6), at = pts.map(function (q) { return [x0 + q[0] / big * z + dx * (1 - z), h * .5 + q[1] / big * z + dy * (1 - z)]; });
      p.add(poly(at), "g", i ? .3 : .34, { k: i }); p.add(poly(at), "m", .7, { s: 1, w: 1, k: i });
    }
    return p.done();
  }

  /** 上鎖的空間：關起來的晶體。固定的圖案，和裡面有什麼完全無關（不看任何資料）。 */
  function lock(w, h) {
    var p = pack(), cx = w * .78, cy = h * .5;
    [70, 56, 43, 31].forEach(function (r, i) { p.add(hex(cx, cy, r), "g", [.1, .18, .3, .5][i], { k: i }); p.add(hex(cx, cy, r), "m", .5, { s: 1, w: 1, k: i }); });
    p.add(hex(cx, cy, 19), "g", 1, { k: 4 }); p.add(dot(cx, cy - 3, 4) + poly([[cx - 1.8, cy - 1], [cx + 1.8, cy - 1], [cx + 3, cy + 8], [cx - 3, cy + 8]]), "p", 1, { k: 5 });
    return p.done();
  }

  /** 設定：兩層格子轉一點角度。 */
  function twist(w, h) {
    var p = pack(), cx = w * .76, cy = h * .5, t = 6 * Math.PI / 180;
    sites(cx, cy, 12, w, h).forEach(function (q) {
      if (q[0] < w * .46) return;
      p.add(hex(q[0], q[1], 12), "m", .4, { s: 1, w: 1, k: 1 });
      var x = q[0] - cx, y = q[1] - cy;
      p.add(hex(cx + x * Math.cos(t) - y * Math.sin(t), cy + x * Math.sin(t) + y * Math.cos(t), 12), "g", .7, { s: 1, w: 1, k: 2 });
    });
    return p.done();
  }

  /** 立方體的三個面。(x, y) 是中心，r 是半徑。 */
  function faces(x, y, r) {
    var c = [x, y], v = [0, 1, 2, 3, 4, 5].map(function (i) { var a = Math.PI / 180 * (60 * i - 90); return [x + r * Math.cos(a), y + r * Math.sin(a)]; });
    return [[v[0], v[1], c, v[5]], [v[5], c, v[3], v[4]], [c, v[1], v[2], v[3]]].map(poly);
  }
  /** 讀到哪：一個立方體的三個面，掃過、讀懂、精讀各亮一面（24 × 24）。 */
  function cube(s) {
    var p = pack();
    faces(12, 12, 9.8).forEach(function (f, i) { if (i < s) p.add(f, "g", [.5, .75, 1][i], { k: i + 1 }); p.add(f, "m", i < s ? 1 : .45, { s: 1, w: 1.5 }); });
    return p.done();
  }

  /** 照著做的步驟：一步一格排成一片，做完的填滿、下一步那一格線粗一點。on = [做完沒有]，wide 最寬多少，pop 剛剛按的那一步，next 下一步是第幾格（沒給就是還沒做的第一格）。→ { list, w, h } */
  function chain(on, wide, pop, next) {
    on = on.slice(0, 200);
    var n = on.length, r = n > 90 ? 7 : n > 36 ? 9 : n > 10 ? 12 : 15, dx = r * S3, per = Math.max(3, Math.floor((wide - 4) / dx - .5)), rows = Math.ceil(n / per), p = pack();
    if (next === undefined) next = on.indexOf(false);
    on.forEach(function (did, i) {
      var row = Math.floor(i / per), c = hex(2 + dx * (i % per + .5 + (row & 1) / 2), 2 + r + row * r * 1.5, r * .88);
      if (did) p.add(c, "g", 1, { k: i === pop ? 1 : 0 });
      else if (i === next) { p.add(c, "m", .16); p.add(c, "m", 1, { s: 1, w: 2 }); }
      else p.add(c, "n", 1, { s: 1, w: 1.4 });
    });
    return { list: p.done(), w: Math.ceil(4 + dx * (Math.min(n, per) + (rows > 1 ? .5 : 0))), h: Math.ceil(4 + r * (2 + 1.5 * (rows - 1))) };
  }

  /** 一條時間線（一天、一個月、幾年都用它）。ticks = [0–1]；marks = [{ at, to }] 別的；me = { at, to, lead } 正在改的那一個（還沒選 → null）。 */
  function strip(ticks, marks, me, w, h, now) {
    var p = pack(), y = h / 2;
    function X(v) { return r1(12 + (w - 24) * Math.max(0, Math.min(1, v))); }
    p.add("M12 " + y + "H" + (w - 12), "n", 1, { s: 1, w: 3 });
    ticks.slice(0, 60).forEach(function (t) { p.add("M" + X(t) + " " + (y + 7) + "v5", "n", 1, { s: 1, w: 1.4 }); });
    if (now >= 0) p.add("M12 " + y + "H" + X(now), "m", .45, { s: 1, w: 3 });                       // 過去的那一段
    marks = marks.slice(0, 60);
    marks.forEach(function (m) { if (m.to > m.at) p.add("M" + X(m.at) + " " + y + "H" + X(m.to), "m", .38, { s: 1, w: 6 }); });
    if (me && me.to > me.at) p.add("M" + X(me.at) + " " + y + "H" + X(me.to), "g", 1, { s: 1, w: 11, k: 1 });      // 長的先畫，中間的那一件才看得到
    marks.forEach(function (m) { if (!(m.to > m.at)) { p.add(hex(X(m.at), y, 5.6), "p", 1); p.add(hex(X(m.at), y, 5.6), "m", .6, { s: 1, w: 1.7 }); } });
    if (now >= 0) { p.add("M" + X(now) + " " + (y - 15) + "v30", "m", 1, { s: 1, w: 2, k: 1 }); p.add(dot(X(now), y - 15, 3.4), "m", 1, { k: 1 }); }
    if (!me) return p.done();
    if (me.lead > 0) { p.add("M" + X(me.at - me.lead) + " " + y + "H" + X(me.at), "m", 1, { s: 1, w: 3, k: 1 }); p.add(dot(X(me.at - me.lead), y, 3.6), "m", 1, { k: 1 }); }
    if (!(me.to > me.at)) { p.add(hex(X(me.at), y, 12), "p", 1, { k: 1 }); p.add(hex(X(me.at), y, 10), "g", 1, { k: 2 }); }
    return p.done();
  }

  /** 空的那一頁：以後會長成什麼樣子（虛線）、第一顆種子（亮的）。kind 是哪一頁；n：日誌是今天星期幾（0＝星期一）、每月固定是今天幾號。 */
  function seed(kind, w, h, n) {
    var p = pack(), cx = w / 2, cy = h / 2, part = w / 1.56;                  // 別的形狀的中心在 78% 的地方
    function ghost(d, solid) { p.add(d, "n", 1, { s: 1, w: solid ? 1.2 : 1.6, k: solid ? 5 : 6 }); }
    if (kind === "monthly") return dial(31, 0, [{ day: n || 1 }], part, h);
    if (kind === "todos" || kind === "done") {
      sites(cx, cy, 14, w, h).slice(0, 19).forEach(function (q, i) { if (i < (kind === "done" ? 7 : 1)) p.add(hex(q[0], q[1], 12.3), "g", i ? .8 : 1, { k: 2 }); else ghost(hex(q[0], q[1], 11.6)); });
    } else if (kind === "journal") {
      for (var c = 0; c < 11; c++) for (var row = 0; row < 7; row++) {
        var x = cx + (c - 5.25 + (row & 1) / 2) * 8.6 * S3, y = cy + (row - 3) * 12.9, last = c === 10;
        if (last && row > n) continue;
        if (last && row === n) { p.add(hex(x, y, 7.6), "g", 1, { k: 2 }); p.add(hex(x, y, 10.6), "m", 1, { s: 1, w: 1.6, k: 3 }); } else ghost(hex(x, y, 5.6), true);
      }
    } else if (kind === "lit") {
      [-1, 0, 1].forEach(function (i) { faces(cx + i * 66, cy, 30).forEach(function (f, k) { if (i < 0 && !k) p.add(f, "g", 1, { k: 2 }); ghost(f); }); });
    } else if (kind === "samples") {
      var l = flake("seed", 9, w, h, "mid").filter(function (s) { return s.c === "m"; });
      l.forEach(function (s, i) { if (i === l.length - 1) p.add(s.d, "g", 1, { k: 2 }); else ghost(s.d); });
    } else {
      cluster([{ n: 900 }, { n: 300 }, { n: 200 }, { n: 60 }, { n: 60 }], part, h - 12).forEach(function (s) { if (s.s) ghost(s.d); });
      cluster([{ n: 0 }], part, h * .8).forEach(function (s) { p.add(s.d.replace(/([\d.-]+) ([\d.-]+)/g, function (_all, a, b) { return a + " " + r1(+b + h * .2 - 12); }), s.c, s.o, { s: s.s, w: s.w, k: 2 }); });
    }
    return p.done();
  }

  /** 記事卡片上面的小圖（140 × 46）：步驟是一串節點（今天做到一半的：做完的填滿、還沒做的空心）、表格是格子、其他是幾行字。 */
  /** 手機下面選單的外框（v0.49.0）：w、h 多大，r 圓角，x 現在在哪；"wave" 上緣跟著鼓起來，"float" 凹下去讓圓鈕浮著。→ 一條路徑（touch.js 每一格都叫它，只有算、不碰畫面）。 */
  function bar(w, h, r, x, kind) {
    var wave = kind === "wave", up = wave ? -11 : 23, half = wave ? 38 : 37, o = 0, a, b, d;
    r = Math.max(0, Math.min(r, h / 2, w / 2));
    if (!r) o = 4;                                                                  // 貼著螢幕邊的那一種：左右和下面的邊畫到螢幕外
    a = x - half; b = x + half;
    function p() { return [].map.call(arguments, function (n) { return r1(n); }).join(" "); }
    function arc(X, Y) { return "A" + p(r, r, 0, 0, 1, X, Y); }
    function top(X) { return X < r ? r - Math.sqrt(Math.max(0, r * r - (r - X) * (r - X))) : X > w - r ? r - Math.sqrt(Math.max(0, r * r - (X - w + r) * (X - w + r))) : 0; }      // 圓角上那一點有多高
    d = "M" + p(-o, h - r + o) + "V" + r1(r);
    if (wave && a < r) d += "C" + p(-o, r * .25, x - half * .8, up, x, up);          // 靠著角：圓角直接接到鼓起來的地方，不要多一個折
    else { a = Math.max(r * .45 - o, a); d += (r ? arc(Math.min(a, r), top(a)) : "") + (a > r ? "H" + r1(a) : "") + "C" + p(a + (x - a) * .5, top(a), x - (x - a) * .55, up, x, up); }
    if (wave && b > w - r) d += "C" + p(x + half * .8, up, w + o, r * .25, w + o, r);
    else { b = Math.min(w - r * .45 + o, b); d += "C" + p(x + (b - x) * .55, up, b - (b - x) * .5, top(b), b, top(b)) + (b < w - r ? "H" + r1(w - r + o) : "") + (r ? arc(w, r) : ""); }
    return d + "V" + r1(h - r + o) + (r ? arc(w - r, h) : "") + "H" + r1(r - o) + (r ? arc(0, h - r) : "") + "Z";
  }

  function mini(kind, n, done) {
    var p = pack(), i, j;
    if (kind === "sop") {
      var c = Math.max(2, Math.min(7, n)), f = done ? Math.max(1, Math.min(done < n ? c - 1 : c, Math.round(done / n * c))) : 0;
      p.add("M16 23H" + (16 + (c - 1) * 18), "m", .5, { s: 1, w: 1.6 });
      for (i = 0; i < c; i++) {
        if (!done || i < f) p.add(hex(16 + i * 18, 23, 7), "g", done ? 1 : r1((1 - i * .1) * 10) / 10);
        else { p.add(hex(16 + i * 18, 23, 7), "p", 1); p.add(hex(16 + i * 18, 23, 6.4), "m", .6, { s: 1, w: 1.6 }); }
      }
    } else if (kind === "par") {
      n = Math.max(2, Math.min(4, n));
      for (i = 0; i < n; i++) for (j = 0; j < 6; j++) p.add("M" + (9 + j * 20) + " " + (23 - n * 4.5 + i * 9.5) + "h17v6.500h-17Z", "g", i ? (j ? .3 : .55) : .95);
    } else for (i = 0; i < 3; i++) p.add("M10 " + (13 + i * 10) + "H" + [104, 122, 70][i], "g", [.9, .5, .3][i], { s: 1, w: 4 });
    return p.done();
  }

  return { todos: todos, year: year, spots: spots, stack: stack, cluster: cluster, wave: wave, dial: dial, spans: spans, flake: flake, lock: lock, twist: twist, cube: cube, mini: mini, bar: bar, chain: chain, strip: strip, seed: seed };
});
