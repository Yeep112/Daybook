// 文獻（docs/paper.js 讀 PDF、docs/core.js 的 lit*）：node --test tests/paper.test.js（tests/core.test.js 最後也會帶著跑）。
// PDF 是 tests/pdfmake.js 自己排的，內容全部是編的；不放真的論文、不連網。
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), zlib = require("zlib");
const A = require("../docs/paper.js"), C = require("../docs/core.js"), M = require("./pdfmake.js");

const inflate = (b) => new Uint8Array(zlib.inflateSync(Buffer.from(b)));
const inflateLater = (b) => new Promise((ok, no) => { try { ok(inflate(b)); } catch (e) { no(e); } });
const read = (buf, debug) => A.read(new Uint8Array(buf), inflate, debug);
const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
const ctx = () => ({ now: Date.UTC(2036, 2, 12, 3), dev: "devtest01", today: "2036-03-12" });

test("有小標的雙欄論文：標題、摘要、架構、圖說、DOI 都認得，句子一句不少", () => {
  const s = M.sample(true), r = read(M.pdf(M.paper(s.doc), { deflate: true }), true), c = r.card;
  assert.ok(c, JSON.stringify(r).slice(0, 200));
  assert.equal(c.title, s.doc.title);
  assert.equal(c.doi, "10.5555/madeup.2036.001");
  assert.equal(c.twoCol, true);
  assert.ok(c.pages >= 2);
  M.ABSTRACT.forEach((x) => assert.ok(norm(c.abstract).includes(norm(x)), "摘要少了：" + x));
  assert.deepEqual(c.outline.map((h) => h.name), ["INTRODUCTION", "METHODS", "RESULTS", "CONCLUSION"]);
  assert.deepEqual(c.figs.map((f) => f.num), ["1", "2", "3"]);
  c.figs.forEach((f, i) => { assert.equal(norm(f.text), norm(M.CAPS[i])); assert.ok(f.p >= 1 && f.p <= c.pages); });
  const got = new Set(c.sents.map((x) => norm(x.text)));
  const miss = s.sentences.filter((x) => !got.has(norm(x)));
  assert.deepEqual(miss, [], "內文的句子要一字不差（欄的順序、換行接回來）");
  assert.ok(!c.sents.some((x) => /Made-up J\. Phys/.test(x.text)), "參考文獻不算內文");
  assert.ok(!c.sents.some((x) => /made-up test document$/.test(x.text)), "頁首不算內文");
});

test("挑句子：目標、方法、結果、結論、存疑各自挑得到，帶單位的數字有抓出來，每句有頁碼", () => {
  const c = read(M.pdf(M.paper(M.sample(true).doc)), true).card, has = (list, text) => list.some((x) => norm(x.text) === norm(text));
  assert.ok(has(c.goal, M.KEY.goal));
  assert.ok(has(c.method, M.KEY.method[0]) && has(c.method, M.KEY.method[1]));
  assert.ok(has(c.result, M.KEY.result[0]) && has(c.result, M.KEY.result[1]));
  assert.ok(has(c.concl, M.KEY.concl));
  assert.ok(has(c.open, M.KEY.open));
  assert.ok(!has(c.result, M.KEY.open), "「還不清楚」的句子不算結果");
  const n = c.numbers.find((x) => norm(x.text) === norm(M.KEY.result[0]));
  assert.deepEqual(n.nums, ["420 nA", "30 mK", "1.8 K"]);
  ["goal", "method", "result", "concl", "open", "numbers"].forEach((k) => c[k].forEach((x) => assert.ok(Number.isInteger(x.p) && x.p >= 1 && x.p <= c.pages, k)));
  assert.ok(c.goal.length <= 3 && c.method.length <= 5 && c.result.length <= 6, "不會一次丟一大堆");
});

test("像快報那樣沒有小標：架構改用每段第一句；摘要沒有寫 Abstract 也認得", () => {
  const s = M.sample(false), c = read(M.pdf(M.paper(s.doc), { deflate: true, objstm: true }), true).card;
  assert.equal(c.title, s.doc.title);
  assert.deepEqual(c.outline, []);
  assert.ok(c.topics.length >= 5 && c.topics.every((t) => t.p >= 1));
  M.ABSTRACT.forEach((x) => assert.ok(norm(c.abstract).includes(norm(x))));
  const got = new Set(c.sents.map((x) => norm(x.text)));
  assert.deepEqual(s.sentences.filter((x) => !got.has(norm(x))), []);
});

test("瀏覽器那條路（先解壓縮再讀）和 node 的結果一樣", async () => {
  for (const opt of [{}, { deflate: true }, { deflate: true, objstm: true }]) {
    const buf = M.pdf(M.paper(M.sample(true).doc), opt), a = await A.readBytes(new Uint8Array(buf), inflateLater);
    assert.deepEqual(JSON.parse(JSON.stringify(a.card)), JSON.parse(JSON.stringify(read(buf).card)), JSON.stringify(opt));
  }
});

test("讀不了的要老實說，壞掉的檔不能讓程式當掉", async () => {
  assert.deepEqual(read(M.pdf(M.paper(M.sample(true).doc), { encrypt: true })), { encrypted: true });
  assert.deepEqual(await A.readBytes(new Uint8Array(M.pdf(M.paper(M.sample(true).doc), { encrypt: true })), inflateLater), { encrypted: true });
  assert.equal(read(M.pdf([[], []])).scanned, true, "沒有字（掃描的）");
  const good = M.pdf(M.paper(M.sample(true).doc), { deflate: true });
  for (const bad of [Buffer.from("這不是 PDF"), Buffer.alloc(0), good.subarray(0, 900), good.subarray(0, good.length >> 1), Buffer.concat([good.subarray(0, 3000), Buffer.alloc(500, 0x28), good.subarray(3000)])]) {
    const r = read(bad);
    assert.ok(r.scanned || r.card || r.encrypted);
    const a = await A.readBytes(new Uint8Array(bad), inflateLater);
    assert.ok(a.scanned || a.card || a.encrypted);
  }
});

test("切句子：單位後面的句點要切，縮寫、小數點不切", () => {
  assert.deepEqual(A.splitSentences("The current vanishes above 1.8 K. The gap oscillates with the field in all devices."), ["The current vanishes above 1.8 K.", "The gap oscillates with the field in all devices."]);
  assert.equal(A.splitSentences("As shown in Fig. 2 and Ref. 14, the value of 0.31 meV agrees with Tester et al. within the error.").length, 1);
  assert.equal(A.splitSentences("We thank A. Nobody and B. Someone for discussions about this made-up work.").length, 1);
});

test("文獻是一頁固定編號的記事：同一篇編號一樣，記事本不列，讀寫不掉字", () => {
  const c = ctx(), f = { title: "Gate-tunable supercurrent in made-up junctions", authors: "A. Tester, B. Sample", journal: "Made-up J. Phys. 12, 345", year: "2036", doi: "10.5555/Madeup.1", status: 1, fields: { gist: "一句話 #A012", nums: "- 420 nA 〔p.2〕" } };
  const it = C.makeLit(f, c);
  assert.ok(C.isLit(it.id) && it.t === "page" && it.title === f.title);
  assert.equal(C.litId({ doi: "https://doi.org/10.5555/MADEUP.1", title: "別的標題" }), it.id, "同一個 DOI");
  assert.notEqual(C.litId({ title: f.title }), it.id);
  assert.equal(C.litId({ title: "Gate-Tunable  Supercurrent in made-up junctions." }), C.litId({ title: f.title }), "沒有 DOI 就比標題，大小寫、標點不算");
  assert.equal(C.litId({ arxiv: "arXiv:2601.01234v2" }), C.litId({ arxiv: "2601.01234" }));
  assert.deepEqual(it.tags, ["A012"]);
  assert.deepEqual(C.pages([it], ""), []);
  assert.equal(C.lits([it], "", null).length, 1);
  assert.equal(C.lits([it], "", 1).length, 1);
  assert.equal(C.lits([it], "", 2).length, 0);
  assert.equal(C.lits([it], "tester", null).length, 1);
  const d = C.litRead(it);
  assert.deepEqual([d.authors, d.journal, d.year, d.doi, d.status, d.fields.gist, d.fields.nums], [f.authors, f.journal, f.year, f.doi, 1, f.fields.gist, f.fields.nums]);
  assert.equal(C.litWrite(d), it.text);
  // 舊版、別的地方改過的字：不認得的小標、最上面多的字都要留著
  const odd = Object.assign({}, it, { text: "作者：X\n自己加的一行\n\n# 方法\n第一行\n\n第三行\n# 我自己的小標\n留著\n# 方法\n第二個方法也留著" }), o = C.litRead(odd);
  assert.equal(o.top, "自己加的一行");
  assert.equal(o.fields.method, "第一行\n\n第三行");
  assert.deepEqual(o.more, [{ head: "我自己的小標", text: "留著" }, { head: "方法", text: "第二個方法也留著" }]);
  const back = C.litRead(Object.assign({}, it, { text: C.litWrite(o) }));
  assert.deepEqual([back.top, back.fields.method, back.more], [o.top, o.fields.method, o.more]);
  // 很長的標題：標題那一格放不下，整個標題另外記一行
  const long = "L".repeat(C.MAX.title + 40), big = C.makeLit({ title: long, fields: {} }, c);
  assert.equal(big.title.length, C.MAX.title);
  assert.equal(C.litRead(big).title, long);
});

test("貼上的引用：BibTeX、RIS、一段字", () => {
  const bib = C.citeParse("@article{k1,\n  title = {Gate-tunable {S}upercurrent in made-up junctions},\n  author = {Tester, Ann and Sample, Bo},\n  journal={Made-up J. Phys.}, volume=12, pages={345--350}, year=2036,\n  doi={https://doi.org/10.5555/abc.5678}\n}\n@comment{x}\n@misc{k2, title=\"Second one\", author=\"C. Fake\", eprint={2601.01234}, archivePrefix={arXiv}, year={2036}}");
  assert.deepEqual(bib, [{ title: "Gate-tunable Supercurrent in made-up junctions", authors: "Ann Tester, Bo Sample", journal: "Made-up J. Phys. 12, 345\u2013350", year: "2036", doi: "10.5555/abc.5678", arxiv: "" },
    { title: "Second one", authors: "C. Fake", journal: "", year: "2036", doi: "", arxiv: "2601.01234" }]);
  const ris = C.citeParse("TY  - JOUR\r\nTI  - A RIS paper\r\nAU  - Tester, Ann\r\nAU  - Sample, Bo\r\nJO  - Made-up Lett.\r\nVL  - 3\r\nSP  - 77\r\nPY  - 2035/03/01\r\nDO  - 10.5555/ris.1\r\nER  - \r\n");
  assert.deepEqual(ris, [{ title: "A RIS paper", authors: "Ann Tester, Bo Sample", journal: "Made-up Lett. 3, 77", year: "2035", doi: "10.5555/ris.1", arxiv: "" }]);
  const txt = C.citeParse("A. Tester, B. Sample, and C. Fake. Gate-tunable supercurrent in made-up junctions. Made-up J. Phys. 12, 345 (2036). https://doi.org/10.5555/abc.5678\n\nA. Author and B. Writer, Made-up J. Phys. 10, 1037 (2001).");
  assert.equal(txt.length, 2);
  assert.deepEqual([txt[0].title, txt[0].authors, txt[0].year, txt[0].doi, txt[0].guess], ["Gate-tunable supercurrent in made-up junctions", "A. Tester, B. Sample, and C. Fake", "2036", "10.5555/abc.5678", true]);
  assert.equal(txt[1].year, "2001");
  assert.ok(txt[1].title.length > 10, "看不出標題就整段當標題，讓人自己改");
  assert.deepEqual(C.citeParse("   \n"), []);
  assert.equal(C.litId(bib[0]), C.litId(txt[0]), "同一篇用不同方式加，編號一樣");
});
