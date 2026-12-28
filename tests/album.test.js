/* 背景和頭像（docs/album.js）：每天換哪一張、清單的格式、卡片要多實。node --test tests/album.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const A = require("../docs/album.js");
const photo = (i, more) => Object.assign({ id: "pic" + String(i).padStart(3, "0"), k: "p", u: 1, by: "x", c: 100 + i, bg: 1, av: 1 }, more);
const book = (n, more, extra) => { const b = {}; A.merge(b, Array.from({ length: n }, (_, i) => photo(i, more && more(i))).concat(extra || [])); return b; };
const day = (i) => new Date(Date.UTC(2036, 0, 1 + i)).toISOString().slice(0, 10);

test("清單的格式：和電腦那邊（album.py）讀同一份例子", () => {
  for (const c of JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "album.json"), "utf8")).clean) assert.deepEqual(A.clean(c.raw), c.expect, c.name);
});

test("每天換：同一天各頁不重複、同一頁不會連兩天一樣、每一張都會輪到", () => {
  for (const n of [8, 9, 13, 30]) {
    const b = book(n), seen = {};
    for (let d = 0; d < 120; d++) {
      const now = A.PAGES.map((p) => A.bg(b, p, day(d)));
      assert.equal(new Set(now).size, A.PAGES.length, n + " 張，" + day(d));
      if (d) A.PAGES.forEach((p, i) => assert.notEqual(now[i], A.bg(b, p, day(d - 1)), p + " " + day(d)));
      (seen.day = seen.day || {})[now[0]] = 1;
    }
    assert.equal(Object.keys(seen.day).length, n, "「今天」那一頁每一張都輪到過");
  }
  for (const n of [2, 3, 5]) { const b = book(n); for (let d = 1; d < 60; d++) { assert.notEqual(A.bg(b, "day", day(d)), A.bg(b, "day", day(d - 1)), n + " 張 " + day(d)); assert.ok(new Set(A.PAGES.map((p) => A.bg(b, p, day(d)))).size >= Math.min(n, 2)); } }
});

test("頭像和背景不會是同一張；電腦和手機各自算都一樣，和放進清單的順序無關", () => {
  for (const n of [2, 3, 7, 12]) for (let d = 0; d < 40; d++) for (const p of A.PAGES) assert.notEqual(A.av(book(n), p, day(d)), A.bg(book(n), p, day(d)), [n, p, day(d)].join());
  const a = book(9), b = {}; A.merge(b, Object.values(a).reverse());
  for (let d = 0; d < 30; d++) for (const p of A.PAGES) assert.deepEqual([A.bg(a, p, day(d)), A.av(a, p, day(d))], [A.bg(b, p, day(d)), A.av(b, p, day(d))]);
});

test("自己換的只有今天；固定的、不放的照選的；刪掉的不會再出現", () => {
  const b = book(6, null, [{ id: "today", k: "d", u: 2, by: "x", day: day(3), bg: { day: "pic004" }, av: { day: "pic004" } }, { id: "set", k: "s", u: 2, by: "x", how: "day", pages: { lit: "pic001", book: "-" } }]);
  assert.equal(A.bg(b, "day", day(3)), "pic004"); assert.equal(A.av(b, "day", day(3)), "pic004", "自己選的照選的");
  assert.equal(A.bg(b, "day", day(4)), A.bg(book(6), "day", day(4)), "明天照常");
  assert.deepEqual([A.bg(b, "lit", day(9)), A.bg(b, "book", day(9))], ["pic001", ""]);
  A.merge(b, [{ id: "pic001", k: "p", u: 5, by: "x", x: 1 }, { id: "pic004", k: "p", u: 5, by: "x", x: 1 }]);
  assert.equal(A.photos(b).length, 4);
  for (let d = 0; d < 30; d++) for (const p of A.PAGES) assert.ok(!/00[14]/.test(A.bg(b, p, day(d)) + A.av(b, p, day(d))));
  assert.equal(A.merge(b, [photo(1, { u: 4 })]).length, 0, "舊的那一版不能把刪掉的帶回來");
});

test("只當背景、只當頭像、先收著；都用同一張；沒有照片就什麼都沒有", () => {
  const b = book(6, (i) => ({ bg: i < 3 ? 1 : 0, av: i === 4 || i === 5 ? 1 : 0 }));
  for (let d = 0; d < 20; d++) for (const p of A.PAGES) { assert.ok(/00[012]/.test(A.bg(b, p, day(d)))); assert.ok(/00[45]/.test(A.av(b, p, day(d)))); }
  A.merge(b, [{ id: "set", k: "s", u: 2, by: "x", how: "one", one: "pic002", avone: "pic005" }]);
  for (const p of A.PAGES) assert.deepEqual([A.bg(b, p, day(1)), A.av(b, p, day(1))], ["pic002", "pic005"]);
  A.merge(b, [{ id: "set", k: "s", u: 3, by: "x", how: "page" }]);
  assert.equal(A.bg(b, "todos", day(1)), A.bg(b, "todos", day(2)));
  assert.deepEqual([A.bg({}, "day", day(1)), A.av({}, "day", day(1)), A.want({}, day(1))], ["", "", { full: [], small: [] }]);
});

test("手機今天要用的：每頁的背景、頭像；沒連上電腦時照樣是那幾張，缺的才換別張", () => {
  const b = book(20), w = A.want(b, day(7)), kept = new Set(w.full.concat(w.small)), ok = (id) => kept.has(id);
  assert.equal(w.full.length, 8);
  for (const p of A.PAGES) { assert.ok(w.full.includes(A.bg(b, p, day(7)))); assert.ok(w.small.includes(A.av(b, p, day(7)))); }
  for (const p of A.PAGES) assert.deepEqual([A.bg(b, p, day(7), ok), A.av(b, p, day(7), ok)], [A.bg(b, p, day(7)), A.av(b, p, day(7))], "連不到電腦也一樣");
  for (const p of A.PAGES) assert.ok(kept.has(A.bg(b, p, day(8), ok)), "隔天還沒下載：用手機上有的");
});

test("卡片多實：最暗、最亮的照片上，每一種字的對比都還有 4.5；照片本來就淡的可以再透一點", () => {
  const lin = (v) => ((v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), lum = (c) => .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2]), con = (a, b) => { a = lum(a); b = lum(b); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); };
  const light = ["#1c2a33", "#36444d", "#46555f", "#c4344e", "#b3261e"].map(A.rgb), dark = ["#e7edf0", "#c6d1d8", "#adbbc4", "#ec6f88", "#f07d93"].map(A.rgb);
  for (const [card, inks, isDark] of [[[255, 255, 255], light, false], [[24, 32, 38], dark, true]]) for (let v = 0; v <= 255; v += 5) {
    const a = A.cover({ d: v, b: v }, card, inks, isDark), bg = card.map((c) => c * a + v * (1 - a));
    for (const ink of inks) assert.ok(con(ink, bg) >= 4.45, [v, a, ink].join());
    const s = A.shade({ b: v }); assert.ok(con([255, 255, 255], [10, 14, 24].map((c) => c * s + v * (1 - s))) >= 4.45, "照片上的白字 " + v);
  }
  assert.ok(A.cover({ d: 200, b: 255 }, [255, 255, 255], light, false) < A.cover({ d: 0, b: 255 }, [255, 255, 255], light, false));
  assert.equal(A.cover(null, [255, 255, 255], light, false), A.cover({ d: 0, b: 255 }, [255, 255, 255], light, false), "沒量過就當最糟的");
});

test("量照片：最暗、最亮去掉一點點極端的，上緣的顏色", () => {
  const w = 48, px = new Uint8ClampedArray(w * w * 4);
  for (let i = 0; i < w * w; i++) { const y = Math.floor(i / w), v = y < 3 ? [200, 100, 50] : y < 24 ? [30, 30, 30] : [220, 220, 220]; px.set([...v, 255], i * 4); }
  px.set([0, 0, 0, 255], 4 * (w * 30)); px.set([255, 255, 255, 255], 4 * (w * 31));
  assert.deepEqual(A.measure(px, w), { d: 30, b: 220, t: "#c86432" });
});
