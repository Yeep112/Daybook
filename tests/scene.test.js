/* 「水晶」的花紋和配色（docs/scene.js）。node --test tests/scene.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const Z = require("../docs/scene.js");

test("從圖片來的顏色：每個色相、濃淡、深淺色，字都看得清楚", () => {
  const over = (fg, bg, k) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(fg.slice(i, i + 2), 16) * k + parseInt(bg.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, "0")).join("");
  for (const dark of [false, true]) for (const s of [0, 15, 40, 100]) for (let h = 0; h < 360; h += 3) {
    const c = Z.colors(h, s, dark), ink = dark ? "#e7edf0" : "#1c2a33", ink2 = dark ? "#a3b1ba" : "#51616b", at = [h, s, dark].join();
    assert.ok(Z.contrast(c["--margin"], c["--sheet"]) >= 4.5, "重點色 " + at);
    assert.ok(Z.contrast(c["--margin"], c["--margin-wash"]) >= 3.9, "重點色的底 " + at);
    assert.ok(Z.contrast("#ffffff", c["--h1"]) >= 5.4 && Z.contrast("#ffffff", c["--h2"]) >= 3, "最上面那塊的白字 " + at);
    for (const g of ["--g1", "--g2", "--g3", "--paper"]) {                     // 玻璃：--pane 疊在光上面
      const pane = dark ? over("#121820", c[g], .66) : over("#ffffff", c[g], .8);
      assert.ok(Z.contrast(ink, pane) >= 7 && Z.contrast(ink2, pane) >= 4.5, "玻璃上的字 " + g + " " + at + " " + pane);
    }
  }
});

test("抓得到圖裡最搶眼的顏色；灰的圖就是灰的", () => {
  const px = (...cs) => { const out = []; for (const [n, r, g, b] of cs) for (let i = 0; i < n; i++) out.push(r, g, b, 255); return out; };
  const near = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  assert.ok(near(Z.hue(px([500, 30, 120, 70], [300, 255, 255, 255])).h, 147) <= 10);
  assert.ok(near(Z.hue(px([700, 20, 20, 24], [200, 200, 40, 60])).h, 352) <= 10);          // 大片黑、一點紅：紅的
  assert.ok(near(Z.hue(px([400, 250, 10, 10])).h, 0) <= 10);
  assert.equal(Z.hue(px([400, 128, 128, 128])).s, 0);
  assert.ok(Z.hue([]).s === 0);
});

test("花紋：同一天一樣、不同天不一樣；角度 2–5 度；原子距離對", () => {
  assert.equal(Z.angle("2036-03-12"), Z.angle("2036-03-12"));
  const all = [];
  for (let d = 1; d <= 28; d++) all.push(Z.angle("2036-02-" + String(d).padStart(2, "0")));
  assert.ok(Math.min(...all) >= 2 && Math.max(...all) <= 5 && new Set(all).size > 12, all.join());
  const p = Z.lattice(5, 17, 40, 30, 120, 80);
  assert.ok(p.length > 200 && p.every((v, i) => v > -1.1 && v < (i % 2 ? 81.1 : 121.1)));
  let ok = 0, n = 0;
  for (let i = 0; i < p.length; i += 2) {
    if (p[i] < 12 || p[i] > 108 || p[i + 1] < 12 || p[i + 1] > 68) continue;
    n++;
    let c = 0;
    for (let j = 0; j < p.length; j += 2) if (i !== j && Math.abs(Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1]) - 5) < .01) c++;
    if (c === 3) ok++;                                        // 石墨烯：每個原子三個鄰居
  }
  assert.ok(n > 50 && ok === n, ok + "/" + n);
});

// ---------------------------------------------------------------- 頁首的晶體（docs/crystal.js，v0.44.0）
const X = require("../docs/crystal.js"), W = 420, H = 150;
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const ALL = {
  todos: (n) => X.todos({ late: n, open: n * 3, done: n * 9 }, W, H),
  year: (n) => X.year(many(98, (i) => (i * n) % 5), 0, W, H),
  spots: (n) => X.spots(many(n * 5, (i) => ({ id: "p" + i, s: i % 4, to: i ? ["p" + (i - 1), "不在的"] : [] })), W, H),
  stack: (n) => X.stack(many(n, (i) => ({ n: i * 40 })), W, H),
  cluster: (n) => X.cluster(many(n, (i) => ({ n: i * i * 90, pin: i === 1 })), W, H),
  wave: (n) => X.wave(many(7, (i) => ({ n: (i * n) % 9, done: i })), 3, W, H),
  dial: (n) => X.dial(28 + (n % 4), n % 29, many(n, (i) => ({ day: 1 + (i * 7) % 31, done: i % 2, late: i % 3 === 0 })), W, H),
  spans: (n) => X.spans(many(n, (i) => [i / (n + 1), 1]), W, H),
  flake: (n) => X.flake("樣品" + n, n * 3, W, H), lock: () => X.lock(W, H), twist: () => X.twist(W, H), cube: (n) => X.cube(n % 4), mini: (n) => X.mini(["sop", "par", ""][n % 3], n)
};

test("頁首的晶體：沒有資料、很多資料都畫得出來，數字都是好的、很輕、每次一樣", () => {
  for (const [name, make] of Object.entries(ALL)) for (const n of [0, 1, 2, 3, 7, 25, 400]) {
    const l = make(n), all = l.map((x) => x.d).join("");
    assert.ok(l.length && all, name + " " + n);
    assert.ok(!/NaN|Infinity|undefined/.test(all), name + " " + n + "：" + all.slice(0, 200));
    assert.ok(l.length <= 90 && all.length < 26000, name + " " + n + " 太重：" + l.length + " 條、" + all.length + " 字");
    l.forEach((x) => { assert.ok("gmlnp".includes(x.c) && x.c.length === 1, name); assert.ok(x.o > 0 && x.o <= 1, name + " " + x.o); assert.ok(x.k >= 0 && x.k <= 6, name); });
    assert.deepEqual(make(n), l, name);
  }
});

test("頁首的晶體：資料變了形狀才跟著變；上鎖的空間那一塊什麼資料都不看", () => {
  const has = (l, c, s) => l.some((x) => x.c === c && !!x.s === !!s);
  assert.ok(has(X.todos({ late: 1, open: 0, done: 0 }, W, H), "l") && !has(X.todos({ late: 0, open: 2, done: 2 }, W, H), "l"), "沒有逾期就沒有紅的");
  assert.notDeepEqual(X.todos({ late: 0, open: 2, done: 2 }, W, H), X.todos({ late: 0, open: 1, done: 3 }, W, H));
  assert.notDeepEqual(X.flake("a012", 4, W, H), X.flake("b034", 4, W, H));
  const inside = (l) => (l.map((x) => x.d).join("").match(/-?\d+(\.\d+)?/g) || []).length;
  assert.ok(inside(X.flake("a012", 25, W, H)) > inside(X.flake("a012", 0, W, H)), "寫得越多台階越多");
  assert.equal(X.lock.length, 2, "只有寬和高：不能把筆數、名稱傳進去");
  assert.equal(X.cube(0).filter((x) => x.c === "g").length, 0);
  assert.equal(X.cube(3).filter((x) => x.c === "g").length, 3);
});

test("薄片的六條邊接得起來，不會尖出去", () => {
  for (let i = 0; i < 400; i++) {
    const at = X.flake("t" + i, 0, W, H).find((x) => x.c === "m").d.match(/-?\d+(\.\d+)?/g).map(Number), p = [];
    for (let k = 0; k < at.length; k += 2) p.push([at[k], at[k + 1]]);
    assert.equal(p.length, 6);
    p.forEach((q, k) => {
      const a = p[(k + 5) % 6], b = p[(k + 1) % 6], cross = (q[0] - a[0]) * (b[1] - q[1]) - (q[1] - a[1]) * (b[0] - q[0]);
      assert.ok(cross > 0, "t" + i + " 第 " + k + " 個角凹進去");
      assert.ok(q[0] > W * .5 && q[0] < W && q[1] > 0 && q[1] < H, "t" + i + " 跑出畫面 " + q);
    });
  }
});
