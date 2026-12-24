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
