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
  function todos(t, w, h) {
    var p = pack(), r = 13, l = sites(w * .79, h * .5, r, w, h), i = 0, cap = Math.min(l.length, 70), k;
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
  function wave(days, now, w, h) {
    var p = pack(), x0 = w * .5, step = (w - 26 - x0) / 6, base = h * .8, top = h * .62, big = Math.max(4, Math.max.apply(null, days.map(function (d) { return d.n + d.done; })));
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
  function flake(name, n, w, h) {
    var p = pack(), v = [0, 1, 2, 3].map(function (i) { return .55 + Z.hash(name + "/" + i) * .75; }), side = [v[0], v[1], v[2], v[3], v[0] + v[1] - v[3], v[1] + v[2] + v[3] - v[0] - v[1] + 0];
    side[4] = Math.max(.25, v[0] + v[1] - v[3]); side[3] = v[0] + v[1] - side[4]; side[5] = Math.max(.25, v[1] + v[2] - side[4]); side[2] = side[4] + side[5] - v[1];      // 六條邊接得起來
    var x = 0, y = 0, pts = [], turn = Z.hash(name + "/turn") * 60, i, cx, cy, big = 0;
    for (i = 0; i < 6; i++) { pts.push([x, y]); var a = Math.PI / 180 * (60 * i + turn); x += side[i] * Math.cos(a); y += side[i] * Math.sin(a); }
    cx = pts.reduce(function (s, q) { return s + q[0]; }, 0) / 6; cy = pts.reduce(function (s, q) { return s + q[1]; }, 0) / 6;
    pts = pts.map(function (q) { big = Math.max(big, Math.abs(q[1] - cy) / (h * .42), Math.abs(q[0] - cx) / (w * .17)); return [q[0] - cx, q[1] - cy]; });
    var layers = Math.max(1, Math.min(6, 1 + Math.floor(Math.sqrt(n || 0)))), dx = (Z.hash(name + "/dx") - .5) * 26, dy = (Z.hash(name + "/dy") - .5) * 16;
    sites(w * .79, h * .5, 9, w, h).forEach(function (q) { if (q[0] > w * .5) p.add(dot(q[0], q[1], 1), "n", 1); });
    for (i = 0; i < layers; i++) {
      var z = 1 - i / (layers + .6), at = pts.map(function (q) { return [w * .79 + q[0] / big * z + dx * (1 - z), h * .5 + q[1] / big * z + dy * (1 - z)]; });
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

  /** 讀到哪：一個立方體的三個面，掃過、讀懂、精讀各亮一面（24 × 24）。 */
  function cube(s) {
    var c = [12, 12], v = [[12, 2.2], [20.5, 7.1], [20.5, 16.9], [12, 21.8], [3.5, 16.9], [3.5, 7.1]], p = pack();
    [[v[0], v[1], c, v[5]], [v[5], c, v[3], v[4]], [c, v[1], v[2], v[3]]].forEach(function (f, i) { if (i < s) p.add(poly(f), "g", [.5, .75, 1][i]); p.add(poly(f), "m", i < s ? 1 : .45, { s: 1, w: 1.5 }); });
    return p.done();
  }

  /** 記事卡片上面的小圖（140 × 46）：步驟是一串節點、表格是格子、其他是幾行字。 */
  function mini(kind, n) {
    var p = pack(), i, j;
    if (kind === "sop") {
      n = Math.max(2, Math.min(7, n));
      p.add("M16 23H" + (16 + (n - 1) * 18), "m", .5, { s: 1, w: 1.6 });
      for (i = 0; i < n; i++) p.add(hex(16 + i * 18, 23, 7), "g", r1((1 - i * .1) * 10) / 10);
    } else if (kind === "par") {
      n = Math.max(2, Math.min(4, n));
      for (i = 0; i < n; i++) for (j = 0; j < 6; j++) p.add("M" + (9 + j * 20) + " " + (23 - n * 4.5 + i * 9.5) + "h17v6.500h-17Z", "g", i ? (j ? .3 : .55) : .95);
    } else for (i = 0; i < 3; i++) p.add("M10 " + (13 + i * 10) + "H" + [104, 122, 70][i], "g", [.9, .5, .3][i], { s: 1, w: 4 });
    return p.done();
  }

  return { todos: todos, year: year, spots: spots, stack: stack, cluster: cluster, wave: wave, dial: dial, spans: spans, flake: flake, lock: lock, twist: twist, cube: cube, mini: mini };
});
