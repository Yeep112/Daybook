/* 「水晶」的花紋和配色（docs/scene.js）。node --test tests/scene.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const Z = require("../docs/scene.js");

test("從圖片來的顏色：每個色相、濃淡、深淺色，字都看得清楚", () => {
  const over = (fg, bg, k) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(fg.slice(i, i + 2), 16) * k + parseInt(bg.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, "0")).join("");
  for (const dark of [false, true]) for (const s of [0, 15, 40, 100]) for (let h = 0; h < 360; h += 3) {
    const c = Z.colors(h, s, dark), ink = dark ? "#e7edf0" : "#1c2a33", ink2 = dark ? "#adbbc4" : "#46555f", ink3 = dark ? "#8d9ca6" : "#5f6d78", at = [h, s, dark].join();      // 和 style.css 的一樣（下面那個測試比）
    assert.ok(Z.contrast(c["--margin"], c["--sheet"]) >= 4.5, "重點色 " + at);
    assert.ok(Z.contrast(c["--margin"], c["--margin-wash"]) >= 3.9, "重點色的底 " + at);
    for (const g of ["--sheet", "--paper", "--wash", "--margin-wash"]) assert.ok(Z.contrast(c["--margin-ink"], c[g]) >= 4.4, "重點色的字 " + g + " " + at);
    for (const g of ["--sheet", "--paper"]) assert.ok(Z.contrast(ink3, c[g]) >= 4.7, "最淡的小字 " + g + " " + at);
    assert.ok(Z.contrast("#ffffff", c["--h1"]) >= 5.4 && Z.contrast("#ffffff", c["--h2"]) >= 3, "最上面那塊的白字 " + at);
    for (const g of ["--g1", "--g2", "--g3", "--paper"]) {                     // 玻璃：--pane 疊在光上面
      const pane = dark ? over("#121820", c[g], .66) : over("#ffffff", c[g], .8);
      assert.ok(Z.contrast(ink, pane) >= 7 && Z.contrast(ink2, pane) >= 6 && Z.contrast(ink3, pane) >= 4.5, "玻璃上的字 " + g + " " + at + " " + pane);
    }
  }
});

test("上面量的淡字顏色就是樣式表裡的那一個", () => {
  const css = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "docs", "style.css"), "utf8");
  for (const x of ["--ink-2: #46555f", "--ink-3: #5f6d78", "--ink-2: #adbbc4", "--ink-3: #8d9ca6"]) assert.ok(css.includes(x), x);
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
  flake: (n) => X.flake("樣品" + n, n * 3, W, H), lock: () => X.lock(W, H), twist: () => X.twist(W, H), cube: (n) => X.cube(n % 4),
  cover: (n) => X.flake("樣品" + n, n * 3, 210, 150, "mid"), narrow: (n) => X.flake("樣品" + n, n * 3, W, H, "narrow"),
  chain: (n) => X.chain(many(n || 1, (i) => i < n / 3), 300, n % 3).list,
  strip: (n) => X.strip([0, .5, 1], many(n, (i) => ({ at: i / n, to: i % 3 ? 0 : (i + .5) / n })), n % 2 ? { at: .4, lead: n / 100 } : { at: .2, to: .6 }, W, 38),
  seed: (n) => X.seed(["todos", "done", "journal", "lit", "samples", "book", "monthly"][n % 7], 240, 124, n % 7), mini: (n) => X.mini(["sop", "par", ""][n % 3], n), doing: (n) => X.mini("sop", n + 2, n)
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

test("手機的待辦頁首：蜂巢只放在按鈕上面、字的右邊，再多也一樣（v0.45.0）", () => {
  for (const t of [{ late: 1, open: 7, done: 5 }, { late: 0, open: 1, done: 0 }, { late: 9, open: 90, done: 200 }]) {
    const l = X.todos(t, W, H, true).filter((x) => x.c !== "n"), at = l.map((x) => x.d).join("").match(/-?\d+(\.\d+)?/g).map(Number);
    assert.ok(l.length);
    at.forEach((v, i) => assert.ok(i % 2 ? v >= 0 && v <= H * .69 : v >= W * .48 && v <= W + 13, (i % 2 ? "y " : "x ") + v));
  }
});

test("樣品的封面和點進去的頁首是同一塊薄片（v0.45.0）", () => {
  const nums = (l) => l.find((x) => x.c === "m").d.match(/-?\d+(\.\d+)?/g).map(Number);
  const shape = (l) => {                                       // 只看樣子：平移、放大縮小都不算（長寬可以各自縮放）
    const a = nums(l), xs = a.filter((_, i) => !(i % 2)), ys = a.filter((_, i) => i % 2), f = (v) => { const lo = Math.min(...v), hi = Math.max(...v); return v.map((n) => (n - lo) / (hi - lo)); };
    return f(xs).concat(f(ys));
  };
  for (const name of ["a012", "b034", "c007", "雙層石墨烯", "x"]) for (const where of ["mid", "narrow"]) {
    const head = shape(X.flake(name, 6, W, H)), cover = shape(X.flake(name, 6, where === "mid" ? 210 : W, H, where));
    head.forEach((v, i) => assert.ok(Math.abs(v - cover[i]) < .02, name + " " + where + " 第 " + i + " 個點 " + v + " " + cover[i]));
    assert.equal(X.flake(name, 6, W, H).filter((x) => x.c === "m").length, X.flake(name, 6, 210, H, "mid").filter((x) => x.c === "m").length, "台階一樣多");
  }
  for (let i = 0; i < 200; i++) {                              // 封面整塊都看得到；手機的頁首不會跑到字那邊
    const a = nums(X.flake("t" + i, 9, 210, 150, "mid")), b = nums(X.flake("t" + i, 9, W, H, "narrow"));
    for (let k = 0; k < a.length; k += 2) assert.ok(a[k] > 4 && a[k] < 206 && a[k + 1] > 4 && a[k + 1] < 146, "t" + i);
    for (let k = 0; k < b.length; k += 2) assert.ok(b[k] > W * .64 && b[k] < W && b[k + 1] > 0 && b[k + 1] < H, "t" + i);
  }
});

test("照著做的步驟：做幾步亮幾格、下一步只有一格、排不下就換排（v0.45.0）", () => {
  const cells = (l, c, s) => l.filter((x) => x.c === c && !!x.s === s).reduce((n, x) => n + (x.d.match(/Z/g) || []).length, 0);
  for (const [n, done, wide] of [[1, 0, 300], [3, 1, 300], [7, 7, 300], [26, 9, 300], [60, 59, 300], [200, 3, 560], [500, 0, 300]]) {
    const g = X.chain(many(n, (i) => i < done), wide), all = Math.min(200, n);
    assert.equal(cells(g.list, "g", false), done, n + " 步做完 " + done);
    assert.equal(cells(g.list, "m", true), done < all ? 1 : 0, "下一步");
    assert.equal(cells(g.list, "n", true), Math.max(0, all - done - 1), "還沒做的");
    const at = g.list.map((x) => x.d).join("").match(/-?\d+(\.\d+)?/g).map(Number);
    at.forEach((v, i) => assert.ok(v >= 0 && v <= (i % 2 ? g.h : g.w) + .01, n + " 步：" + v + " 超出 " + g.w + "×" + g.h));
    assert.ok(g.w <= wide + 1, n + " 步太寬：" + g.w);
  }
  const mid = X.chain([true, false, true, false], 300, 2).list;
  assert.equal(cells(mid, "g", false), 2, "跳著做也照實");
  assert.equal(mid.filter((x) => x.k === 1).length, 1, "剛按的那一格自己一條，才能跳一下");
});

test("時間線、空的那一頁：全部在框裡；沒有選就沒有大的那一個（v0.45.0）", () => {
  assert.ok(!X.strip([0, 1], [{ at: .5 }], null, W, 38).some((x) => x.c === "g"));
  assert.ok(X.strip([0, 1], [{ at: .5 }], { at: 1.4, lead: .2 }, W, 38).map((x) => x.d).join("").match(/M(-?\d+(\.\d+)?)/g).every((x) => +x.slice(1) >= 0 && +x.slice(1) <= W));
  for (const k of ["todos", "journal", "lit", "samples", "book", "monthly"]) for (let n = 0; n < 7; n++) {
    const l = X.seed(k, 240, 124, n), live = l.filter((x) => x.c === "g" || (x.c === "m" && !x.s));
    assert.ok(live.length >= 1, k + " 有一顆亮的");
    assert.ok(l.some((x) => x.c === "n"), k + " 有以後的樣子");
    l.map((x) => x.d).join("").replace(/M(-?[\d.]+) (-?[\d.]+)/g, (_a, x, y) => { assert.ok(+x > -10 && +x < 250 && +y > -10 && +y < 134, k + " " + n + "：" + x + "," + y); return ""; });
  }
  const left = (n) => X.seed("journal", 240, 124, n).filter((x) => x.k === 5).reduce((s, x) => s + (x.d.match(/Z/g) || []).length, 0);
  assert.deepEqual([left(0), left(6)], [70, 76], "日誌：還沒到的那幾天不畫");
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

test("時間線：一件事剛好在另一件的時間裡，也看得到（v0.46.0）", () => {
  const l = X.strip([0, .5, 1], [{ at: .5, to: 0 }], { at: .4, to: .6 }, 400, 60, -1);
  const bar = l.findIndex((p) => p.c === "g" && p.w === 11), dot = l.findIndex((p) => p.c === "p");
  assert.ok(bar >= 0 && dot > bar, "長的要先畫，短的才不會被蓋住");
});

test("選單的外框：每一格都算得出來、路徑不會跑掉，最高（最低）的那一點就在那一格（v0.49.0）", () => {
  for (const [w, h, r] of [[366, 58, 25], [292, 58, 29], [390, 58, 0], [390, 92, 0], [300, 58, 999]]) for (const kind of ["wave", "float"]) for (let i = 0; i <= 40; i++) {
    const x = w * (i / 40), d = X.bar(w, h, r, x, kind), nums = d.match(/-?[\d.]+/g).map(Number);
    assert.ok(/^M[-\d. ACHV]+Z$/.test(d) && nums.every(Number.isFinite), d);
    assert.ok(nums.every((n) => n >= -45 && n <= w + 45), kind + " " + w + " " + x + " " + d);
    assert.ok(d.includes((Math.round(x * 10) / 10) + " " + (kind === "wave" ? -11 : 23) + "C"), kind + " " + x + " " + d);
  }
});
