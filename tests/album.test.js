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

test("橫的照片在直的畫面放整張；直的、方向一樣的照舊鋪滿（v0.55.0）", () => {
  const phone = [402, 812], pc = [1280, 860];
  assert.equal(A.whole(1920, 1080, ...phone), true); assert.equal(A.whole(1400, 1400, ...phone), true);
  assert.equal(A.whole(1200, 1800, ...phone), false); assert.equal(A.whole(1080, 1920, ...phone), false); assert.equal(A.whole(1536, 2048, ...phone), false);
  assert.equal(A.whole(1080, 1920, ...pc), false); assert.equal(A.whole(1920, 1080, ...pc), false); assert.equal(A.whole(0, 0, ...phone), false);
});
test("狀態列後面的顏色：淺色一定看得到黑字、深色一定看得到白字，而且兩種字都不會太差", () => {
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4)); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
  for (const c of [[0, 0, 0], [16, 20, 34], [120, 10, 10], [130, 118, 154], [255, 255, 255], [240, 200, 60], [10, 30, 200]]) {
    const light = A.edge(c, false), dark = A.edge(c, true);
    assert.match(light, /^#[0-9a-f]{6}$/); assert.match(dark, /^#[0-9a-f]{6}$/);
    assert.ok((lum(light) + .05) / .05 >= 4.5, "淺色＋黑字 " + c + " " + light);
    assert.ok(1.05 / (lum(dark) + .05) >= 4.5, "深色＋白字 " + c + " " + dark);
  }
  assert.equal(A.edge([200, 190, 210], false), "#c8bed2", "本來就看得清楚的不要動");
});
test("很大的字要蓋的黑比較少", () => { const m = { d: 10, b: 240 }; assert.ok(A.shade(m, 3) < A.shade(m)); assert.equal(A.shade(m), A.shade(m, 4.5)); });

test("同一張照片縮過、亮一點點還認得；不同的不會認錯", () => {
  const pic = (fn) => { const px = new Uint8ClampedArray(9 * 8 * 4); for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) { const c = fn(x, y); for (let i = 0; i < 3; i++) px[(y * 9 + x) * 4 + i] = c[i]; px[(y * 9 + x) * 4 + 3] = 255; } return A.looks(px); };
  const one = (x, y) => [(x * 53 + y * 31) % 200 + 20, (x * 17 + y * 71) % 180 + 30, 90], a = pic(one);
  assert.match(a, /^[0-9a-f]{22}$/);
  assert.ok(A.alike(a, a));
  assert.ok(A.alike(a, pic((x, y) => one(x, y).map((v) => v + 3))), "存過一次，亮一點點");
  assert.ok(!A.alike(a, pic((x, y) => one(8 - x, y))), "左右相反是另一張");
  assert.ok(!A.alike(a, pic((x, y) => { const c = one(x, y); return [c[0], c[1], 160]; })), "排得一樣、顏色不一樣");
  assert.ok(!A.plain(a)); assert.ok(A.plain(pic(() => [0, 0, 0])) && A.plain(""), "全黑的開頭認不出是哪一支");
  assert.ok(!A.alike(a, "") && !A.alike("", "") && !A.alike(undefined, a), "沒有就不算一樣");
});
