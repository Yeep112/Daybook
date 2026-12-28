"use strict";
/* 會動的頭像：切幾格、裁哪一塊、GIF 解得對不對。GIF 是這裡現做的，不放檔案進來。 */
const test = require("node:test"), assert = require("node:assert");
const M = require("../docs/moving.js"), { gif } = require("./gifmake.js");
const RED = [255, 0, 0], BLUE = [0, 0, 255], GREEN = [0, 255, 0], WHITE = [255, 255, 255], PAL = [RED, BLUE, GREEN, WHITE];

test("切幾格：一定是 8 的倍數，最多 96 格、一秒最多 12 格左右", () => {
  for (const d of [0, 100, 700, 1000, 2345, 5000, 9999, 10000, 60000]) {
    const p = M.plan(d);
    assert.equal(p.n % 8, 0); assert.ok(p.n >= 8 && p.n <= 96, d + ":" + p.n); assert.ok(p.ms >= 40);
    if (d >= 1000) assert.ok(Math.abs(p.n * p.ms - Math.min(d, 10000)) <= p.n, "總長要一樣：" + d);
  }
  assert.deepEqual(M.plan(10000), { n: 96, ms: 104 });
});
test("裁的那一塊和畫面上看到的一樣", () => {
  assert.deepEqual(M.crop(1920, 1080, [50, 50, 100]), [420, 0, 1080]);
  assert.deepEqual(M.crop(1080, 1920, [50, 0, 100]), [0, 0, 1080]);
  assert.deepEqual(M.crop(1000, 1000, [100, 0, 200]), [500, 0, 500]);
});
test("GIF：每一張的顏色、時間、透明疊上去、還原成前一張", () => {
  const all = (i) => new Array(16).fill(i), dot = new Array(4).fill(1);
  const g = M.gif(gif(4, 4, PAL, [
    { px: all(0), ms: 200 }, { px: dot, x: 1, y: 1, w: 2, h: 2, ms: 300, drop: 3 },
    { px: [2, 3, 3, 2], x: 0, y: 0, w: 2, h: 2, ms: 0, clear: 3 }, { px: all(3), ms: 100, drop: 2 }, { px: [1], x: 0, y: 0, w: 1, h: 1, ms: 100 }]));
  assert.deepEqual([g.w, g.h, g.dur, g.frames.map((f) => f.at)], [4, 4, 800, [0, 200, 500, 600, 700]]);
  const seen = [];
  M.play(g, 1e9, (px) => seen.push([0, 1, 5, 15].map((i) => px[i * 4 + 3] ? PAL.findIndex((c) => c.every((v, k) => v === px[i * 4 + k])) : -1)));
  assert.deepEqual(seen, [[0, 0, 0, 0], [0, 0, 1, 0], [2, 0, 2, 0], [3, 3, 3, 3], [1, -1, -1, -1]]);
  let n = 0; M.play(g, 500, () => n++); assert.equal(n, 2, "只到這個時間為止");
});
test("GIF：隔行存的、真的壓縮過的（碼會變長）", () => {
  const w = 40, h = 40, px = Array.from({ length: w * h }, (_, i) => (i * 7 + (i >> 5)) % 4);
  for (const lace of [false, true]) {
    const g = M.gif(gif(w, h, PAL, [{ px, ms: 100, lace }, { px: px.slice().reverse(), ms: 100, lace }])), got = [];
    M.play(g, 1e9, (p) => got.push(Array.from({ length: w * h }, (_, i) => PAL.findIndex((c) => c.every((v, k) => v === p[i * 4 + k])))));
    assert.deepEqual(got[0], px); assert.deepEqual(got[1], px.slice().reverse());
  }
});
test("壞掉的、不是 GIF 的：說打不開，不會卡住", () => {
  assert.throws(() => M.gif(Buffer.from("這不是動圖這不是動圖")));
  const ok = gif(8, 8, PAL, [{ px: new Array(64).fill(1), ms: 100 }, { px: new Array(64).fill(2), ms: 100 }]);
  for (let cut = 1; cut < ok.length; cut += 3) { try { const g = M.gif(ok.slice(0, cut)); M.play(g, 1e9, () => {}); } catch (e) { assert.match(e.message, /不是 GIF|打不開/); } }
  for (let i = 13; i < ok.length; i += 2) { const b = Uint8Array.from(ok); b[i] ^= 0x5a; try { const g = M.gif(b); if (g.w * g.h < 1e6) M.play(g, 1e9, () => {}); } catch (e) { assert.match(e.message, /不是 GIF|打不開/); } }
});
