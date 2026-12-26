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

// ---- v0.23.0：類別、整理方式、統整、自動整理 ----
const mk = (f, at) => C.makeLit(Object.assign({ status: 0, fields: {} }, f), { now: at, dev: "devtest01", today: "2036-03-12" });

test("類別：一篇可以好幾個，寫成一般的一行字；舊版改過的那一頁接得回來", () => {
  assert.deepEqual(C.litCats("實驗、 made-up topic ,實驗;#回顧，，"), ["實驗", "made-up topic", "回顧"]);
  assert.equal(C.litCats("a、b、c、d、e、f、g、h").length, 6);
  const it = mk({ title: "Made-up paper one", authors: "A. Tester", year: "2036", cat: "實驗,超導" }, 1e12);
  assert.ok(/\n類別：實驗、超導(\n|$)/.test("\n" + it.text), it.text);
  const d = C.litRead(it);
  assert.equal(d.cat, "實驗、超導");
  assert.equal(C.litWrite(d), it.text);
  assert.equal(C.litRead(mk({ title: "No category" }, 1e12)).cat, "");
  // v0.22.0 不認得「類別」：它把那一行當成別的字，隔一個空行寫回去。新版要接回來，別的字不能少。
  const old = "作者：A. Tester\n讀到：掃過\n\n類別：實驗、超導\n\n# 一句話結論\n編的結論";
  const back = C.litRead({ title: "T", text: old });
  assert.deepEqual([back.cat, back.status, back.authors, back.top, back.fields.gist], ["實驗、超導", 1, "A. Tester", "", "編的結論"]);
  const kept = C.litRead({ title: "T", text: "作者：A\n\n自己寫在最上面的字\n類別：不是資料那一行\n\n# 一句話結論\nx" });
  assert.deepEqual([kept.cat, /自己寫在最上面的字\n類別：不是資料那一行/.test(kept.top)], ["", true]);
  // 找得到
  assert.equal(C.lits([it], "超導").length, 1);
  assert.deepEqual(C.litKnown([it, mk({ title: "Made-up paper two", cat: "超導" }, 1e12 + 1), C.remove(mk({ title: "gone", cat: "刪掉的" }, 1e12), ctx())]), [{ name: "超導", n: 2 }, { name: "實驗", n: 1 }]);
});

test("整理方式：最近改過、加入時間、類別、年份、讀到哪、標題；倒過來排", () => {
  const day = 864e5, t0 = new Date(2036, 0, 20, 12).getTime();
  const a = mk({ title: "Beta made-up", year: "2035", cat: "實驗、超導", status: 3 }, t0);
  const b = mk({ title: "alpha made-up", year: "2036", cat: "超導", status: 0 }, t0 + 40 * day);
  const c = mk({ title: "Gamma made-up", year: "", cat: "", status: 0 }, t0 + 41 * day);
  const list = [a, b, c], names = (by, rev) => C.litArrange(list, by, rev).map((g) => [g.name, g.items.map((i) => i.title[0])]);
  assert.deepEqual(names("recent"), [["", ["G", "a", "B"]]]);
  assert.deepEqual(names("title"), [["", ["a", "B", "G"]]]);
  assert.deepEqual(names("title", true), [["", ["G", "B", "a"]]]);
  assert.deepEqual(names("added"), [["2036 年 3 月加入", ["G"]], ["2036 年 2 月加入", ["a"]], ["2036 年 1 月加入", ["B"]]]);
  assert.deepEqual(names("added", true)[0], ["2036 年 1 月加入", ["B"]]);
  assert.deepEqual(names("cat"), [["超導", ["a", "B"]], ["實驗", ["B"]], ["還沒分類", ["G"]]]);          // 兩個類別的兩邊都出現；沒分類的排最後
  assert.deepEqual(names("year"), [["2036 年", ["a"]], ["2035 年", ["B"]], ["沒有年份", ["G"]]]);
  assert.deepEqual(names("status"), [["還沒讀", ["G", "a"]], ["精讀", ["B"]]]);
  assert.deepEqual(names("沒有這種"), names("recent"));
  assert.deepEqual(C.litArrange([], "cat"), []);
  assert.deepEqual(C.LIT_BY.map((x) => x[0]), ["recent", "added", "cat", "year", "status", "title"]);
  // 改過以後「加入時間」不變、「最近改過」跑到前面
  const a2 = C.edit(a, { text: a.text + "\n\n# 存疑\nx" }, { now: t0 + 90 * day, dev: "devtest01", today: "2036-04-19" });
  assert.equal(C.litArrange([a2, b, c], "recent")[0].items[0].id, a.id);
  assert.equal(C.litArrange([a2, b, c], "added")[2].items[0].id, a.id);
});

test("類別的建議：只看字面，由人按了才放；猜是哪一型", () => {
  const known = [{ name: "超導", n: 3 }, { name: "band", n: 2 }, { name: "moire", n: 1 }, { name: "x", n: 1 }];
  assert.deepEqual(C.litSuggest({ title: "Made-up moire bands and 超導", cat: "" }, known, ""), ["超導", "moire"]);          // bands 不是 band 這個詞
  assert.deepEqual(C.litSuggest({ title: "Made-up", cat: "超導" }, known, "the band of 超導"), ["band"]);                        // 已經放的不再建議
  assert.deepEqual(C.litSuggest({ title: "nothing here", cat: "" }, known, ""), []);
  assert.equal(C.litKind("A made-up review of twisted layers", ""), "review");
  assert.equal(C.litKind("Made-up junctions", "We measure the resistance. Devices were fabricated on made-up wafers."), "exp");
  assert.equal(C.litKind("Made-up bands", "Using first-principles DFT, we calculate the bands."), "theory");
  assert.equal(C.litKind("Made-up", "We measure it and we calculate it from theory."), "");                                       // 兩邊都像就不猜
  assert.equal(C.litKind("今天看的書", "很好看"), "");
  const V = require("../docs/words.js");
  V.USES.forEach(([u]) => assert.deepEqual(Object.keys(V.get(u).lit.types).sort(), ["exp", "review", "theory"], u));
});

test("自動整理：每一種前幾句、架構、圖說放進筆記，標「自動」；原本寫的不動、不重複放", () => {
  const s = M.sample(true), c = read(M.pdf(M.paper(s.doc), { deflate: true })).card, card = C.litCard(c);
  assert.equal(card.outline.split("\n").length, 4);
  assert.equal(card.figs.split("\n").length, 3);
  assert.equal(new Set(card.cand.map((x) => x.text)).size, card.cand.length);                    // 同一句只出現一次
  const auto = card.cand.filter((x) => x.auto);
  C.LIT_FACETS.forEach((f) => assert.ok(auto.filter((x) => x.facet === f[0]).length <= f[3], f[0]));
  assert.ok(auto.length >= 4 && auto.length < card.cand.length, auto.length + "/" + card.cand.length);
  const d = C.litRead(mk({ title: s.doc.title, fields: { outline: "我自己寫的架構", gist: "我自己寫的一句話" } }, 1e12));
  const n = C.litFill(d, card, { outline: true, figs: true, picks: auto, auto: true });
  assert.equal(n, auto.length);
  assert.equal(d.fields.outline, "我自己寫的架構");                                              // 自動的不蓋掉人寫的
  assert.equal(d.fields.figs, card.figs);
  assert.ok(d.fields.gist.startsWith("我自己寫的一句話\n- "), d.fields.gist);
  const lines = ["gist", "bg", "doubt", "method", "nums"].map((k) => d.fields[k] || "").join("\n").split("\n").filter((l) => l.startsWith("- "));
  assert.equal(lines.length, auto.length);
  lines.forEach((l) => assert.ok(/ 〔p\.\d+・自動〕$/.test(l), l));
  assert.equal(C.litFill(d, card, { outline: true, figs: true, picks: auto, auto: true }), 0);  // 再按一次不會多一份
  // 人自己勾的：不標自動，架構照勾的換掉
  const d2 = C.litRead(mk({ title: "x", fields: { outline: "舊的" } }, 1e12));
  assert.equal(C.litFill(d2, card, { outline: true, figs: false, picks: [card.cand[0]] }), 1);
  assert.deepEqual([d2.fields.outline, d2.fields.figs, / 〔p\.\d+〕$/.test(d2.fields[card.cand[0].to])], [card.outline, undefined, true]);
  // 寫回去再讀，一個字都不少
  const again = C.litRead({ title: s.doc.title, text: C.litWrite(d) });
  assert.deepEqual(again.fields, d.fields);
  assert.deepEqual(C.litCard({ outline: [], topics: [], figs: [] }), { outline: "", figs: "", terms: "", cand: [] });
});

test("統整：把一組每一篇寫的字排在一起，照抄不改", () => {
  const a = mk({ title: "Made-up paper one", authors: "Ann Tester, Bo Sample", journal: "Made-up J.", year: "2036", status: 2, fields: { gist: "編的結論一", nums: "- 420 nA 〔p.2〕\n- 1.8 K 〔p.2〕" } }, 1e12);
  const b = mk({ title: "Made-up paper two", fields: {} }, 1e12);
  const text = C.litDigest([a, b], "超導", { gist: "一句話結論", nums: "關鍵數字" });
  assert.equal(text, "# 超導（2）\n\n## Made-up paper one\nAnn Tester 等・Made-up J.・2036・讀懂\n一句話結論：編的結論一\n關鍵數字：\n- 420 nA 〔p.2〕\n- 1.8 K 〔p.2〕\n\n## Made-up paper two\n還沒讀");
});

// ---- v0.24.0：類別改名合併、統整成表格、PDF 匯入記事本 ----
test("類別改名、合併、拿掉：只動有那個類別的那幾篇，別的字不變", () => {
  const a = mk({ title: "Made-up A", cat: "實驗、超導", fields: { gist: "甲" } }, 1e12), b = mk({ title: "Made-up B", cat: "超導" }, 1e12), c = mk({ title: "Made-up C", cat: "製程" }, 1e12);
  const at = { now: 1e12 + 5000, dev: "devtest01", today: "2036-03-12" }, cats = (pairs) => pairs.map((x) => [x.before.title.slice(-1), C.litRead(x.after).cat]);
  assert.deepEqual(cats(C.litRecat([a, b, c], "超導", "超導體", at)), [["A", "實驗、超導體"], ["B", "超導體"]]);
  assert.deepEqual(cats(C.litRecat([a, b, c], "實驗", "超導", at)), [["A", "超導"]]);                     // 併過去：不會變成兩個一樣的
  assert.deepEqual(cats(C.litRecat([a, b, c], "超導", "", at)), [["A", "實驗"], ["B", ""]]);
  assert.deepEqual(C.litRecat([a, b, c], "沒有的", "x", at), []);
  assert.deepEqual(C.litRecat([a], "超導", "超導", at), []);
  const after = C.litRecat([a], "超導", "超導體", at)[0].after;
  assert.equal(C.litRead(after).fields.gist, "甲");
  assert.equal(after.text.replace("超導體", "超導"), a.text);
  assert.ok(after.u > a.u && after.c === a.c);
});

test("統整可以選欄位；表格：Markdown 和 Excel 打得開的 CSV", () => {
  const a = mk({ title: "Made-up, paper | one", authors: "Ann Tester", year: "2036", cat: "超導", status: 1, fields: { gist: "編的結論", read: "要", nums: "- 420 nA 〔p.2〕\n- 1.8 K 〔p.2〕", doubt: "=不是公式" } }, 1e12);
  const names = { gist: "一句話結論", read: "要不要細讀", nums: "關鍵數字", doubt: "存疑" };
  assert.equal(C.litDigest([a], "超導", names, ["read"]), "# 超導（1）\n\n## Made-up, paper | one\nAnn Tester・2036・掃過\n要不要細讀：要");
  const rows = C.litTable([a], names, ["gist", "nums", "doubt"]);
  assert.deepEqual(rows, [["標題", "作者", "年份", "讀到哪", "類別", "一句話結論", "關鍵數字", "存疑"], ["Made-up, paper | one", "Ann Tester", "2036", "掃過", "超導", "編的結論", "- 420 nA 〔p.2〕\n- 1.8 K 〔p.2〕", "=不是公式"]]);
  assert.equal(C.litMd(rows).split("\n").length, 3);
  assert.ok(C.litMd(rows).includes("Made-up, paper \\| one") && C.litMd(rows).includes("- 420 nA 〔p.2〕 / - 1.8 K 〔p.2〕"));
  const csv = C.litCsv(rows);
  assert.ok(csv.startsWith("\ufeff標題,作者,") && csv.endsWith("\r\n"));
  assert.ok(csv.includes('"Made-up, paper | one"') && csv.includes('"- 420 nA 〔p.2〕\n- 1.8 K 〔p.2〕"') && csv.includes(",'=不是公式"), csv);
  assert.equal(C.litTable([a], names).length, 2);
});

test("PDF 的字給記事本匯入：折行接回來、每一步一行、一個字都不少；字很少的也拿得到", () => {
  const R = require("../docs/tidy.js"), r = read(M.pdf(M.sop(), { deflate: true }));
  assert.deepEqual(r.text.split("\n"), ["Made-up evaporator SOP", "",
    "1. Open the made-up cooling water valve and wait until the made-up gauge on the wall reads below five units.", "2. Load the sample and close the door.",
    "3. Pump down. Wait for the green light before you slowly raise the made-up current to the set point of twenty units.", "", "Note: never open the door while the made-up lamp is on."]);
  const got = R.read(r.text, {});
  assert.deepEqual(got.lines.filter((l) => l.k === "s").map((l) => l.t.slice(0, 9)), ["Open the ", "Load the ", "Pump down"]);
  const small = read(M.pdf([[{ x: 72, y: 700, size: 11, text: "1. Only one made-up step" }]], {}));
  assert.deepEqual([small.scanned, small.text], [true, "1. Only one made-up step"]);
  const two = read(M.pdf(M.paper(M.sample(true).doc), { deflate: true }));                  // 論文也有：每一句都在
  M.sample(true).sentences.forEach((x) => assert.ok(norm(two.text).includes(norm(x)), x));
});

// ---- v0.25.0：拿掉自動的句子、一張圖一格、引用、BibTeX、關聯、經歷 ----
test("拿掉標「自動」的句子：只拿有標的，人寫的、人勾的不動", () => {
  const d = C.litRead(mk({ title: "Made-up", fields: { gist: "我寫的\n- auto one 〔p.1・自動〕", nums: "- 420 nA 〔p.2〕\n- auto two 〔p.3・自動〕", method: "- only auto 〔p.1・自動〕" } }, 1e12));
  assert.equal(C.litDropAuto(d), 3);
  assert.deepEqual([d.fields.gist, d.fields.nums, d.fields.method], ["我寫的", "- 420 nA 〔p.2〕", ""]);
  assert.equal(C.litDropAuto(d), 0);
});

test("圖一張一格：還是一般的字，讀寫不掉字；引用帶作者年份頁碼；BibTeX", () => {
  const text = "- Fig. 1：made-up caption 〔p.1〕\n  我：我的一句話\n  圖檔：abcdef123456\n自己加的一行\n- Fig. 2：another 〔p.2〕";
  const items = C.litFigs(text);
  assert.deepEqual(items, [{ head: "- Fig. 1：made-up caption 〔p.1〕", note: "我的一句話", file: "abcdef123456", said: [], parts: [] }, { head: "自己加的一行", note: "", file: "", said: [], parts: [] }, { head: "- Fig. 2：another 〔p.2〕", note: "", file: "", said: [], parts: [] }]);
  assert.equal(C.litFigsWrite(items), text);
  assert.equal(C.litFigsWrite(C.litFigs("- a\n- b")), "- a\n- b");
  items[2].note = "兩行\n變一行";
  assert.ok(C.litFigsWrite(items).endsWith("- Fig. 2：another 〔p.2〕\n  我：兩行 變一行"));
  const a = mk({ title: "Gate-tunable made-up junctions", authors: "Ann Tester, Bo Sample", journal: "Made-up J. Phys. 12, 345", year: "2036", doi: "10.5555/madeup.1", fields: { gist: "我的結論", nums: "- 420 nA at 30 mK 〔p.2・自動〕", read: "要", outline: "- X 〔p.1〕" } }, 1e12);
  assert.deepEqual(C.litQuotes(C.litRead(a)).map((q) => q.cite), ["我的結論（Tester et al., 2036）", "420 nA at 30 mK（Tester et al., 2036, p.2）"]);
  assert.deepEqual(C.litQuotes(C.litRead(mk({ title: "x", fields: { gist: "只有字" } }, 1e12))).map((q) => q.cite), ["只有字"]);
  const bib = C.litBib([a, a, mk({ title: "預印本 {made-up}", arxiv: "3601.00001", authors: "Cy Reader" }, 1e12)]);
  assert.ok(bib.includes("@article{tester2036gate,\n  title = {Gate-tunable made-up junctions},\n  author = {Ann Tester and Bo Sample},\n  journal = {Made-up J. Phys.},\n  volume = {12},\n  pages = {345},\n  year = {2036},\n  doi = {10.5555/madeup.1}\n}"), bib);
  assert.ok(bib.includes("@article{tester2036gateb,") && bib.includes("@misc{readermade,\n  title = {預印本 made-up},") && bib.includes("eprint = {3601.00001}"), bib);
});

test("兩篇之間的關係：一般的字，只寫在一邊，另一邊找得到；舊版看到的是一個不認得的小標", () => {
  const a = mk({ title: "Made-up A" }, 1e12), b = mk({ title: "Made-up B 〔怪〕" }, 1e12), d = C.litRead(a);
  d.more.push({ head: "自己的小標", text: "留著" });
  C.litLinkSet(d, [{ rel: "矛盾", title: b.title, id: b.id }, { rel: "支持", title: "重複的", id: b.id }, { rel: "亂寫", title: "x", id: a.id }, { rel: "支持", title: "不是文獻", id: "abc" }]);
  const text = C.litWrite(d), back = C.litRead({ title: a.title, text });
  assert.ok(text.endsWith("# 關聯\n- 矛盾：Made-up B 怪 〔" + b.id + "〕"), text);
  assert.deepEqual(C.litLinks(back), [{ rel: "矛盾", title: "Made-up B 怪", id: b.id }]);
  assert.deepEqual(back.more.map((x) => x.head), ["自己的小標", "關聯"]);
  const a2 = Object.assign({}, a, { text });
  assert.deepEqual(C.litBack([a2, b], b.id).map((x) => [x.it.id, x.rel]), [[a.id, "矛盾"]]);
  assert.deepEqual(C.litBack([a2, b], a.id), []);
  C.litLinkSet(back, []);
  assert.ok(!/關聯/.test(C.litWrite(back)) && /自己的小標\n留著/.test(C.litWrite(back)));
});

test("經歷：期間認得學期、年月、民國和西元；排成履歷；記事本不列", () => {
  const span = (t) => { const s = C.cvSpan(t); return s.ok ? s.from + "~" + s.to : "?"; };
  assert.deepEqual(["113-1", "113-2", "113上學期", "113 下", "113/8～12", "113/8～114/1", "2035/8-2035/12", "2035.08～至今", "113/9~", "113", "2034-2035", "１１３-２", "sometime", ""].map(span),
    ["2024-08~2025-01", "2025-02~2025-07", "2024-08~2025-01", "2025-02~2025-07", "2024-08~2024-12", "2024-08~2025-01", "2035-08~2035-12", "2035-08~", "2024-09~", "2024-01~2024-12", "2034-01~2035-12", "2025-02~2025-07", "?", "?"]);
  assert.deepEqual([C.cvParse("113-2 編的課程助教"), C.cvParse("113/8 ～ 12 編的專案 助理"), C.cvParse("沒有期間 的一行")], [{ span: "113-2", title: "編的課程助教" }, { span: "113/8～12", title: "編的專案 助理" }, { span: "", title: "沒有期間 的一行" }]);
  const at = (n) => ({ now: 1e12 + n, dev: "devtest01", today: "2036-03-12" });
  const a = C.makeCv({ title: "編的課程助教", span: "113-2", cat: "教學", org: "編的系", text: "帶實驗課\n- 改作業" }, at(1)), b = C.makeCv({ title: "編的專案助理", span: "114/8～", cat: "研究" }, at(2));
  const c = C.makeCv({ title: "編的獎", span: "sometime", cat: "" }, at(3)), e = C.makeCv({ title: "更早的助教", span: "112-1", cat: "教學" }, at(4));
  assert.ok(C.isCv(a.id) && a.id !== b.id && a.t === "page");
  assert.equal(a.text, "期間：113-2\n類別：教學\n單位：編的系\n\n帶實驗課\n- 改作業");
  assert.deepEqual(C.cvRead(a), { title: "編的課程助教", span: "113-2", cat: "教學", org: "編的系", text: "帶實驗課\n- 改作業" });
  assert.equal(C.cvWrite(C.cvRead(a)), a.text);
  const all = [a, b, c, e, C.remove(C.makeCv({ title: "刪掉的" }, at(5)), at(6)), mk({ title: "一篇文獻" }, 1e12)];
  assert.deepEqual([C.cvs(all).length, C.pages(all, "").length, C.lits(all, "").length], [4, 0, 1]);
  const shape = (by) => C.cvArrange(C.cvs(all), by, ["學歷", "研究", "教學"]).map((g) => [g.name, g.items.map((r) => r.d.title)]);
  assert.deepEqual(shape("cat"), [["研究", ["編的專案助理"]], ["教學", ["編的課程助教", "更早的助教"]], ["其他", ["編的獎"]]]);
  assert.deepEqual(shape("time"), [["", ["編的專案助理", "編的課程助教", "更早的助教", "編的獎"]]]);          // 還在做的最前面，看不出期間的最後
  assert.equal(C.cvText(C.cvs(all), ["研究", "教學"], "經歷"), "# 經歷\n\n## 研究\n- **114/8～**　編的專案助理\n\n## 教學\n- **113-2**　編的課程助教｜編的系\n  - 帶實驗課\n  - 改作業\n- **112-1**　更早的助教\n\n## 其他\n- **sometime**　編的獎");
  const V = require("../docs/words.js");
  V.USES.forEach(([u]) => assert.ok(V.get(u).cv.cats.length >= 5 && C.cvParse(V.get(u).cv.ex).span, u));
});

// ---- v0.26.0：像快報的版面（第一頁上半整頁寬、沒有寫 Abstract、註腳、圖上的字、內文的「Fig. 1(e).」、放資料的 DOI、後面接補充資料）----
test("快報的版面：摘要不是作者單位、第一頁兩欄的句子不交錯、圖上的字不當小標、內文提到圖的不當圖說、DOI 不抓放資料的", () => {
  const L = M.letter(), c = read(M.pdf(M.paper(L.doc), { deflate: true }), true).card, all = c.sents.map((x) => norm(x.text));
  assert.equal(c.title, L.doc.title);
  M.LETTER.abstract.forEach((x) => assert.ok(norm(c.abstract).includes(norm(x)), "摘要少了：" + x));
  assert.ok(!/University|Institute/.test(c.abstract), c.abstract.slice(0, 80));
  L.sentences.forEach((x) => assert.ok(all.includes(norm(x)), "這一句被切壞或和另一欄混在一起：" + x));          // 一句都不能壞
  assert.ok(!c.sents.some((x) => /contributed equally|made-up\.example|Dated:/.test(x.text)), "註腳、日期混進句子了");
  assert.ok(!c.outline.some((h) => /BLG|GHz|VBG/.test(h.name)) && c.outline.length === 2, JSON.stringify(c.outline));
  assert.ok(c.topics.length >= 6 && c.topics.every((t) => t.p <= 2), "主文沒有小標：要有每段的第一句");
  assert.deepEqual(c.figs.map((f) => [f.num, /^\(a\) Schematic/.test(f.text)]), [["1", true], ["S1", false]]);
  assert.equal(c.doi, "");
  assert.deepEqual(c.terms.map((t) => [t.abbr, t.full]), [["RIE", "reactive ion etching"], ["RCSJ", "resistively and capacitively shunted junction"]]);
  assert.ok(c.figs[0].said.some((x) => x.text === M.LETTER.guide));                                // 內文講到這張圖的句子
  const has = (k, t) => c[k].some((x) => x.text === t);
  assert.ok(has("bg", M.LETTER.bg) && has("goal", M.LETTER.goal) && has("open", M.LETTER.open) && has("concl", M.LETTER.concl) && has("result", M.LETTER.result));
  assert.ok(!has("result", M.LETTER.guide), "「In Fig. 1(c) we show…」是帶路的句子，不是結果");
  assert.ok(read(M.pdf(M.paper(L.doc), { deflate: true })).paras.some((x) => x.text.includes(M.LETTER.result)));
  // 原本那兩種版面不能變
  const s = M.sample(true), old = read(M.pdf(M.paper(s.doc), { deflate: true }));
  assert.deepEqual([old.card.doi, old.card.outline.length, old.card.figs.length, old.card.topics.length], ["10.5555/madeup.2036.001", 4, 3, 0]);
});

test("自動整理：拿分數高的句子、名詞放進「名詞」、圖下面放內文怎麼說；每句看得到出處", () => {
  const L = M.letter(), r = read(M.pdf(M.paper(L.doc), { deflate: true })), card = C.litCard(r.card);
  const auto = card.cand.filter((x) => x.auto).map((x) => x.text);
  assert.ok(auto.includes(M.LETTER.result) && auto.includes(M.LETTER.bg) && auto.includes(M.LETTER.open) && !auto.includes(M.LETTER.guide), JSON.stringify(auto));
  assert.ok(/^- RIE：reactive ion etching 〔p\.\d〕\n- RCSJ：resistively and capacitively shunted junction 〔p\.\d〕$/.test(card.terms), card.terms);
  assert.ok(card.outline.split("\n").length >= 8 && /MADE-UP FABRICATION 〔p\.\d〕/.test(card.outline));
  assert.ok(/^- Fig\. 1：\(a\) Schematic of the made-up junction\. 〔p\.\d〕\n {2}分圖 a：Schematic of the made-up junction\.\n(?: {2}分圖 [a-z]：.+\n)+ {2}文：/.test(card.figs), card.figs);
  const d = C.litRead(mk({ title: "x", fields: { terms: "我自己寫的名詞" } }, 1e12));
  C.litFill(d, card, { outline: true, figs: true, terms: true, picks: card.cand.filter((x) => x.auto), auto: true });
  assert.equal(d.fields.terms, "我自己寫的名詞");
  assert.ok(/・自動〕/.test(d.fields.bg) && /・自動〕/.test(d.fields.doubt));
  const figs = C.litFigs(d.fields.figs);
  assert.ok(figs[0].said.length >= 1 && / 〔p\.\d〕$/.test(figs[0].said[0]) && C.litFigsWrite(figs) === d.fields.figs);
  assert.deepEqual(C.litRead({ title: "x", text: C.litWrite(d) }).fields, d.fields);
  // 出處
  assert.deepEqual(C.litLine("- " + M.LETTER.result + " 〔p.2・自動〕"), { text: M.LETTER.result, p: 2, auto: true, supp: false });
  assert.deepEqual(C.litLine("自己寫的"), { text: "自己寫的", p: 0, auto: false, supp: false });
  const src = C.litSource(r.paras, M.LETTER.result, 1);
  assert.ok(src && src.hit === M.LETTER.result && src.p >= 1 && (src.before + src.after).length > 50, JSON.stringify(src));
  const cut = C.litSource(r.paras, M.LETTER.result.slice(0, 70) + "…", 9);
  assert.equal(cut && cut.hit, M.LETTER.result);                                                    // 被截短的、頁碼不對的也找得到整句
  assert.equal(C.litSource(r.paras, "這一句不在論文裡，是我自己寫的心得", 1), null);
  assert.deepEqual(C.LIT.filter((f) => f.pass === 1).map((f) => f.id), ["gist", "read", "bg", "terms", "outline", "figs"]);
  const V = require("../docs/words.js");
  V.USES.forEach(([u]) => assert.deepEqual(Object.keys(V.get(u).lit.plain).sort(), ["bg", "cond", "doubt", "figs", "gist", "method", "mine", "nums", "sample", "terms"], u));
});

// ---- v0.27.0：作者和年份從 PDF 讀、重點整理存成網頁檔 ----
test("作者從標題下面那一行讀（上標的數字、符號拿掉）；年份從 arXiv 編號；存成的網頁檔沒有程式、沒有外面的網址", () => {
  for (const d of [M.sample(true).doc, M.sample(false).doc, M.letter().doc]) assert.equal(read(M.pdf(M.paper(d), { deflate: true })).card.authors, "A. Tester, B. Sample, C. Fake");
  const odd = M.sample(true).doc;
  odd.authors = "Made-up University of Tests, Department of Nothing";
  assert.equal(read(M.pdf(M.paper(odd), { deflate: true })).card.authors, "");                      // 不像人名就不猜
  const H = require("../docs/share.js");
  const html = H.paper({ title: "A <b>made-up</b> paper", by: "A. Tester・2036", made: "made & saved", figName: "圖在說什麼", links: ["矛盾：Another <i>one</i>"],
    sections: [{ name: "這篇在講什麼", lead: true, lines: [{ text: "x < y & \"z\"", p: 3 }, { text: "自己寫的", p: 0 }] }, { name: "空的", lines: [] }],
    figs: [{ cap: "Fig. 1：cap", p: 2, note: "我的 <script>alert(1)</script>", said: [{ text: "said one", p: 4 }], data: "QUJD" }, { cap: "Fig. 2：no picture", p: 0, note: "", said: [], data: "not base64 <>" }] });
  assert.ok(html.includes("<h1>A &lt;b&gt;made-up&lt;/b&gt; paper</h1>") && html.includes("x &lt; y &amp; &quot;z&quot; <span class=\"pg\">p.3</span>") && html.includes("<li>自己寫的</li>"));
  assert.ok(html.includes("<h2>圖在說什麼</h2>") && html.includes("src=\"data:image/jpeg;base64,QUJD\"") && html.includes("<li>said one <span class=\"pg\">p.4</span></li>") && html.includes("矛盾：Another &lt;i&gt;one&lt;/i&gt;"));
  assert.ok(!/<script|https?:|javascript:|not base64/i.test(html) && !html.includes("<h2>空的</h2>") && (html.match(/<img /g) || []).length === 1);
  assert.ok(html.includes("default-src 'none'; img-src data:; style-src 'unsafe-inline'"));
});

// ---- v0.28.0：像 Nature 系列的版面 ----
test("Nature 式的版面：期刊和年份從頁首讀、作者接得起來、摘要不夾日期、期刊的大字和日期不當小標、內文的「Fig. 14 shows」不當圖說", () => {
  const N = M.nature(), c = read(M.pdf(M.paper(N.doc), { deflate: true }), true).card, all = c.sents.map((x) => norm(x.text));
  assert.deepEqual([c.journal, c.year, c.authors], ["Made-up Materials 23, 612", "2036", "Ann Tester, Bo Sample, Cy Fake"]);
  M.ABSTRACT.forEach((x) => assert.ok(norm(c.abstract).includes(norm(x)), "摘要少了：" + x));
  assert.ok(!/Received|Accepted|Published|Check for updates/.test(c.abstract), c.abstract.slice(0, 120));
  assert.ok(!c.outline.some((h) => /made-up materials|received|accepted|tester/i.test(h.name)), JSON.stringify(c.outline));
  assert.deepEqual(c.figs.map((f) => f.num), ["1", "2", "3"]);
  N.sentences.forEach((x) => assert.ok(all.includes(norm(x)), "這一句壞了：" + x));
  // 別的版面不能變
  assert.deepEqual([read(M.pdf(M.paper(M.letter().doc), { deflate: true })).card.journal, read(M.pdf(M.paper(M.sample(true).doc), { deflate: true })).card.outline.length], ["", 4]);
});

// ---- v0.29.0：一頁三欄；圖說有分圖的拿整段標題 ----
test("一頁三欄：三欄的句子不混、標題作者摘要（整頁寬）讀得到、頁尾的期刊認得；圖說拿第一句當標題、分圖的說明一格一格", () => {
  const T = M.three(), c = read(M.pdf(M.paper(T.doc), { deflate: true }), true).card, all = c.sents.map((x) => norm(x.text));
  T.sentences.forEach((x) => assert.ok(all.includes(norm(x)), "這一句和別欄混在一起了：" + x));
  assert.deepEqual([c.twoCol, c.title, c.authors, c.journal, c.year], [true, T.doc.title, "A. Tester, B. Sample, C. Fake", "Made-up Science 368, 534", "2036"]);
  M.ABSTRACT.forEach((x) => assert.ok(norm(c.abstract).includes(norm(x)), "摘要少了：" + x));
  assert.deepEqual(c.figs.map((f) => [f.num, f.first]), [["1", "Device and basic characterization."], ["2", "Area scaling of the made-up junctions vs. the made-up field."], ["3", "Subgap structure at temperatures from 30 mK to 1.5 K."]]);
  // 分圖的說明（v0.30.0）：照順序一格一格；內文裡的「same as in (a)」不算新的一格
  assert.deepEqual(c.figs[1].parts, [{ k: "", text: "Shown are made-up data." }, { k: "a", text: "Variation of the area with the gate, same as in (a) of the made-up reference." }, { k: "b and c", text: "The increase saturates." }]);
  assert.deepEqual(c.figs[0].parts, []);
  // 兩欄的幾種版面照舊
  for (const s of [M.sample(true), M.sample(false), M.letter(), M.nature()]) { const d = read(M.pdf(M.paper(s.doc), { deflate: true }), true).card, got = d.sents.map((x) => norm(x.text)); s.sentences.forEach((x) => assert.ok(got.includes(norm(x)), x)); assert.equal(d.twoCol, true); }
});

// ---- v0.30.0：Science 式的三欄（標題和摘要只佔兩欄寬、圖說在圖旁邊、字母一個一個放） ----
test("Science 式三欄：只佔兩欄寬的標題和摘要不會和第三欄混；圖佔大半的那一頁照別頁分欄；圖說整段拿出來、分圖一格一格；字和字不黏", () => {
  const S = M.science(), c = read(M.pdf(S.pages, { deflate: true }), true).card, all = c.sents.map((x) => x.text);
  S.sentences.forEach((x) => assert.ok(all.includes(x), "這一句不見了、混了或字黏在一起：" + x));          // 一字不差（空格也要對）
  assert.deepEqual([c.twoCol, c.title, c.authors, c.journal, c.year], [true, S.title, S.authors, "Made-up Science 368, 534", "2036"]);
  M.ABSTRACT.forEach((x) => assert.ok(c.abstract.includes(x), "摘要少了或混進第三欄的字：" + x));
  assert.ok(!/switching current|differential resistance/.test(c.abstract), "摘要混進內文了");
  assert.deepEqual(c.figs.map((f) => [f.num, f.p, f.first]), [["1", 1, "Made-up maps of the test metal."], ["2", 2, "Area scaling and the made-up profile."]]);
  assert.deepEqual(c.figs[0].parts, [{ k: "", text: "Shown are made-up maps for two samples." }, { k: "A", text: "The first map." }, { k: "B", text: "The second map with arrows." }]);
  assert.deepEqual(c.figs[1].parts.map((p) => p.k), ["A", "B", "C and D"]);
  assert.ok(!/\b\d{1,2}\b.*\bS\d/.test(c.figs[1].text), "圖說裡混進刻度的數字了：" + c.figs[1].text);
  // 分圖：三種寫法
  const A = require("../docs/paper.js");
  assert.ok(A.capSplit, "capSplit 要匯出來給測試用");
  assert.deepEqual(A.capSplit("Made-up response of the made-up junction.a, Optical image, i.e., a photo. b,c, Two made-up curves."), { title: "Made-up response of the made-up junction.", parts: [{ k: "a", text: "Optical image, i.e., a photo." }, { k: "b,c", text: "Two made-up curves." }] });
  assert.deepEqual(A.capSplit("a) Made-up image of the device. b) The made-up map. c-d) The spectra.").parts.map((p) => p.k), ["a", "b", "c-d"]);
  assert.deepEqual(A.capSplit("Made-up curves measured at a) 300 K and b) 1.8 K on the device."), { title: "Made-up curves measured at a) 300 K and b) 1.8 K on the device.", parts: [] });
  assert.deepEqual(A.capSplit("Made-up conductance at zero field. a\u2013d, Four made-up maps (a), (b), (c) and (d)."), { title: "Made-up conductance at zero field.", parts: [{ k: "a\u2013d", text: "Four made-up maps (a), (b), (c) and (d)." }] });
});

// ---- v0.30.0：分圖的說明、補充資料附在主文底下 ----
test("分圖的說明是「圖」那一格裡縮排的字：讀寫不掉字；舊的筆記照讀", () => {
  const text = "- Fig. 1：Made-up maps 〔p.2〕\n  圖說：Shown are made-up maps.\n  分圖 A：The first map.\n  分圖 C and D：Sketch of the cylinder.\n  文：As shown in Fig. 1 〔p.3〕\n  我：我的話\n  圖檔：abc123def\n- Fig. 2：Other 〔p.4〕";
  const items = C.litFigs(text);
  assert.deepEqual(items[0].parts, [{ k: "", text: "Shown are made-up maps." }, { k: "A", text: "The first map." }, { k: "C and D", text: "Sketch of the cylinder." }]);
  assert.deepEqual([items[0].note, items[0].file, items[0].said, items[1].parts], ["我的話", "abc123def", ["As shown in Fig. 1 〔p.3〕"], []]);
  assert.equal(C.litFigsWrite(items), text);
  const card = C.litCard({ figs: [{ num: "1", p: 2, first: "Made-up maps", parts: [{ k: "", text: "Shown are made-up maps." }, { k: "A", text: "The first map." }], said: [{ text: "As shown", p: 3 }] }] });
  assert.equal(card.figs, "- Fig. 1：Made-up maps 〔p.2〕\n  圖說：Shown are made-up maps.\n  分圖 A：The first map.\n  文：As shown 〔p.3〕");
});

test("補充資料：認得出來、找得到主文、圖編成 S 接在主文後面（出處寫補充的頁碼）、原本寫的不動、再放一次不重複", () => {
  assert.deepEqual(C.litSuppTitle("Made-up polar order in test transistors (Supporting Information)"), { supp: true, main: "Made-up polar order in test transistors" });
  assert.deepEqual(C.litSuppTitle("Supplementary Information for: Made-up polar order"), { supp: true, main: "Made-up polar order" });
  assert.deepEqual(C.litSuppTitle("Made-up polar order in test transistors"), { supp: false, main: "Made-up polar order in test transistors" });
  assert.ok(C.litIsSupp({ title: "x", figs: [{ num: "S1" }, { num: "S2" }] }) && !C.litIsSupp({ title: "x", figs: [{ num: "1" }, { num: "S1" }] }) && !C.litIsSupp({ title: "x", figs: [] }));
  const main = mk({ title: "Made-up Polar Order in Test Transistors", authors: "Ann Tester", doi: "10.5555/madeup.9", fields: { figs: "- Fig. 1：Main figure 〔p.2〕\n  我：我寫的", mine: "我的想法" } }, 1e12);
  const other = mk({ title: "Something else entirely made-up", fields: {} }, 1e12), suppPage = mk({ title: "Made-up polar order in test transistors (Supporting Information)", fields: { figs: "- Fig. S1：Old 〔p.3〕\n  我：補充那篇寫的\n  圖檔：abcdef1234\n自己加的一行", method: "- 補充的方法 〔p.2〕" } }, 1e12);
  const items = [other, suppPage, main];
  assert.equal(C.litMain(items, { title: "Made-up polar order in test transistors (Supporting Information)" }).id, main.id);
  assert.equal(C.litMain(items, { title: "沒有關係的標題 made-up", doi: "10.5555/MADEUP.9" }).id, main.id);
  assert.equal(C.litMain(items, { title: "Made-up polar order in test transistors (Supporting Information)" }, main.id), null);
  assert.equal(C.litMain(items, { title: "Short" }), null);
  // 從架構卡放進主文
  const d = C.litRead(main), card = { figs: [{ num: "S1", p: 3, first: "Made-up spectra", parts: [{ k: "a", text: "Made-up image." }], said: [{ text: "See Fig. S1.", p: 4 }] }, { num: "2", p: 5, first: "No S in the number" }] };
  assert.equal(C.litAddSupp(d, C.litSuppFigs(card)), 2);
  assert.equal(d.fields.figs, "- Fig. 1：Main figure 〔p.2〕\n  我：我寫的\n- Fig. S1：Made-up spectra 〔補充 p.3〕\n  分圖 a：Made-up image.\n  文：See Fig. S1. 〔補充 p.4〕\n- Fig. S2：No S in the number 〔補充 p.5〕");
  assert.equal(C.litAddSupp(d, C.litSuppFigs(card)), 0);
  assert.deepEqual(C.litLine("- Fig. S1：Made-up spectra 〔補充 p.3〕"), { text: "Fig. S1：Made-up spectra", p: 3, auto: false, supp: true });
  assert.deepEqual(C.litRead({ title: "x", text: C.litWrite(d) }).fields, d.fields);
  // 已經放成獨立一篇的併進來：圖連我寫的話、截圖一起；別的格子接在後面；不是圖的行也留著
  const d2 = C.litRead(main), got = C.litSuppMerge(d2, C.litRead(suppPage));
  assert.deepEqual(got, { figs: 1, kept: 2 });
  assert.equal(d2.fields.figs, "- Fig. 1：Main figure 〔p.2〕\n  我：我寫的\n- Fig. S1：Old 〔補充 p.3〕\n  我：補充那篇寫的\n  圖檔：abcdef1234\n（補充資料）\n自己加的一行");
  assert.equal(d2.fields.method, "（補充資料）\n- 補充的方法 〔補充 p.2〕".replace("〔補充 p.2〕", "〔p.2〕"));
  assert.equal(d2.fields.mine, "我的想法");
  // 一筆最多幾個檔
  assert.deepEqual([C.maxFiles(main.id), C.maxFiles("aaaaaaaa0f31"), C.maxFiles()], [30, 12, 12]);
});

test("三頁簡報：只把筆記裡的字換一種排法（不另外產生句子）；有截圖的圖先放；空的格子老實說", () => {
  const a = mk({ title: "Gate-tunable made-up junctions", authors: "Ann Tester, Bo Sample", journal: "Made-up J. Phys. 12, 345", year: "2036", fields: {
    gist: "我的結論\n- 編的一句 〔p.1・自動〕", bg: "- 編的背景 〔p.2〕", terms: "- RIE：reactive ion etching 〔p.3〕", nums: "- 420 nA at 30 mK 〔p.2〕", method: "- 編的方法 〔p.4〕",
    figs: "- Fig. 1：沒有截圖的 〔p.2〕\n- Fig. 2：有截圖的 〔p.3〕\n  分圖 a：不放進簡報\n  我：我的話\n  圖檔：abcdef1234\n- Fig. S1：補充的 〔補充 p.5〕\n  圖檔：abcdef5678\n自己加的一行",
    doubt: "- 編的疑點 〔p.6〕", mine: "和我的實驗的關係" } }, 1e12);
  const names = { gist: "這篇在講什麼", bg: "為什麼要做", terms: "先認識幾個詞", nums: "發現了什麼、重要的數字", figs: "圖在說什麼", method: "怎麼做的", doubt: "還不確定的地方", mine: "和我的實驗有什麼關係" };
  const pages = C.litSlides(C.litRead(a), names, ["支持：另一篇編的"]);
  assert.deepEqual(pages.map((p) => p.title), ["Gate-tunable made-up junctions", "圖在說什麼、發現了什麼、重要的數字", "和我的實驗有什麼關係"]);
  assert.equal(pages[0].sub, "Tester et al., 2036・Made-up J. Phys. 12, 345");
  assert.deepEqual(pages[0].lines, ["・我的結論", "・編的一句 (p.1)", "", "【為什麼要做】", "・編的背景 (p.2)", "", "【先認識幾個詞】", "・RIE：reactive ion etching (p.3)"]);
  assert.deepEqual(pages[1].lines, ["・Fig. 2：有截圖的 (p.3)", "　→ 我的話", "・Fig. S1：補充的 (補充p.5)", "", "【發現了什麼、重要的數字】", "・420 nA at 30 mK (p.2)", "", "【怎麼做的】", "・編的方法 (p.4)"]);
  assert.deepEqual(pages[1].pics, ["abcdef1234", "abcdef5678"]);
  assert.deepEqual(pages[2].lines, ["・和我的實驗的關係", "", "【還不確定的地方】", "・編的疑點 (p.6)", "", "【和別篇的關係】", "・支持：另一篇編的"]);
  // 每一行都找得到筆記裡原本的字
  const src = a.text + "\n支持：另一篇編的";
  pages.forEach((p) => p.lines.forEach((l) => { const t = l.replace(/^[・　→ ]+/, "").replace(/ \((?:補充)?p\.\d+\)$/, ""); assert.ok(!t || /^【.*】$/.test(l) || src.includes(t), "這一行不是筆記裡的字：" + l); }));
  const empty = C.litSlides(C.litRead(mk({ title: "x", fields: {} }, 1e12)), names, []);
  assert.deepEqual(empty.map((p) => p.lines), [["（筆記裡這幾格還沒有寫）"], ["（筆記裡這幾格還沒有寫）"], ["（筆記裡這幾格還沒有寫）"]]);
});

test("補充資料的 PDF：認得出是補充資料、用論文的標題、圖是 S 開頭、分圖一格一格", () => {
  const c = read(M.pdf(M.supp("Evidence for a made-up edge current in made-up metal"), { deflate: true })).card;
  assert.equal(c.title, "Evidence for a made-up edge current in made-up metal (Supporting Information)");
  assert.ok(C.litIsSupp(c));
  assert.deepEqual(c.figs.map((f) => [f.num, f.first, f.parts.map((p) => p.k)]), [["S1", "Made-up spectra of the test metal.", ["a", "b"]], ["S2", "Made-up curves measured at 1.8 K on the second device.", []]]);
  assert.ok(!C.litIsSupp(read(M.pdf(M.science().pages, { deflate: true })).card));
});

// ---- v0.31.0：三頁整理可以自己改，存成網頁檔
test("改過的三頁記在那一篇裡（一般的字）：讀寫不掉字、「#」開頭的行不會變成小標、別的小標原樣留著；和筆記排的一樣就不記", () => {
  const a = mk({ title: "Made-up junctions", fields: { gist: "編的結論", mine: "和我的關係" } }, 1e12), d = C.litRead(a);
  C.litLinkSet(d, [{ rel: "支持", title: "另一篇編的", id: "lit0123456789abcdef" }]);
  assert.equal(C.litDeckRead(d), null);
  const pages = [{ title: "  第一格  標題 ", lines: ["・編的一句 (p.3)", "", "# 井字開頭", " # 前面有空格", "## 兩個井字", "【小標】", "　→ 我的話", "", ""] }, { title: "", lines: [] }, { title: "第三格", lines: ["自己打的一行"] }];
  C.litDeckWrite(d, pages);
  const back = C.litRead({ title: a.title, text: C.litWrite(d) });
  assert.deepEqual(C.litDeckRead(back), [{ title: "第一格 標題", lines: ["・編的一句 (p.3)", "", "# 井字開頭", " # 前面有空格", "## 兩個井字", "【小標】", "　→ 我的話"] }, { title: "", lines: [] }, { title: "第三格", lines: ["自己打的一行"] }]);
  assert.ok(C.litDeckSame(C.litDeckRead(back), pages) && !C.litDeckSame(pages, pages.slice(0, 2)));
  assert.deepEqual([back.fields.gist, back.fields.mine, C.litLinks(back).length, back.more.map((x) => x.head)], ["編的結論", "和我的關係", 1, ["關聯", "三頁整理"]]);
  C.litDeckWrite(back, [{ title: "新的", lines: ["x"] }]);
  assert.equal(back.more.filter((x) => x.head === "三頁整理").length, 1);
  C.litDeckWrite(back, null);
  assert.deepEqual([C.litDeckRead(back), back.more.map((x) => x.head)], [null, ["關聯"]]);
  // 一行是什麼
  assert.deepEqual(["・一句 (p.3)", "　→ 我的話", "【小標】", "", "一般的字 (補充p.12)", "- 用減號的（p.4）"].map(C.deckLine),
    [{ k: "item", t: "一句", p: "3" }, { k: "note", t: "我的話", p: "" }, { k: "head", t: "小標", p: "" }, { k: "gap", t: "", p: "" }, { k: "text", t: "一般的字", p: "補充 12" }, { k: "item", t: "用減號的", p: "4" }]);
});

test("三頁整理存成網頁檔：三格都在、頁碼看得出來、列印是手機比例一頁一格；沒有程式、沒有外面的網址，字都跳脫過", () => {
  const H = require("../docs/share.js");
  const html = H.deck({ title: "Made-up <junctions>", by: "A. Tester・2036", made: "用 Daybook 整理的", pages: [
    { title: "第一格 & 標題", sub: "Tester et al., 2036", rows: ["・編的一句 <b> (p.3)", "", "【為什麼要做】", "・第二句 (補充p.5)", "自己打的 \"一行\""].map(C.deckLine), imgs: [] },
    { title: "圖", sub: "", rows: ["・Fig. 1：Made-up maps (p.2)", "　→ 我的話"].map(C.deckLine), imgs: ["QUJD", "不是 base64 <script>"] },
    { title: "和我的關係", sub: "", rows: [], imgs: [] }] });
  assert.equal((html.match(/<section class="slide">/g) || []).length, 3);
  assert.ok(html.includes("<h1>Made-up &lt;junctions&gt;</h1>") && html.includes("<h2>第一格 &amp; 標題</h2>") && html.includes("<li>編的一句 &lt;b&gt; <span class=\"pg\">p.3</span></li>") && html.includes("<h3>為什麼要做</h3>") && html.includes("<span class=\"pg\">補充 p.5</span>") && html.includes("<p class=\"note\">我的話</p>") && html.includes("自己打的 &quot;一行&quot;"), html);
  assert.equal((html.match(/<img /g) || []).length, 1);
  assert.ok(/@page\{size:80mm 142mm/.test(html) && /\.slide\{[^}]*break-after:page/.test(html) && html.includes("1／3"));
  assert.ok(!/<script|https?:|javascript:|onerror|onload/i.test(html) && html.includes("default-src 'none'"));
});

// ---- v0.32.0
test("已經在文獻裡的那一篇看起來是不是補充資料：標題寫了，或圖全部是 S 開頭；一般的論文不算", () => {
  const rd = (f) => C.litRead(mk(f, 1e12));
  assert.ok(C.litLooksSupp(rd({ title: "Supplementary Information for a made-up title", fields: {} })));
  assert.ok(C.litLooksSupp(rd({ title: "A made-up title", fields: { figs: "- Fig. S1：a 〔p.1〕\n  我：x\n- Fig. S2：b 〔p.2〕\n自己加的一行" } })));
  assert.ok(!C.litLooksSupp(rd({ title: "A made-up title", fields: { figs: "- Fig. 1：a 〔p.1〕\n- Fig. S1：b 〔補充 p.2〕" } })));
  assert.ok(!C.litLooksSupp(rd({ title: "A made-up title", fields: { figs: "- Fig. S1：only one 〔p.1〕" } })) && !C.litLooksSupp(rd({ title: "A made-up title", fields: {} })));
});

// ---- v0.33.0：三頁整理每一格選的圖也記著
test("每一格選的圖記在「## 標題」下面一行：讀寫不掉字、選了不放和沒選過分得出來、「圖檔：」開頭的內文不會被當成選圖；舊的（沒有這一行）照讀", () => {
  const d = C.litRead(mk({ title: "Made-up junctions", fields: { figs: "- Fig. 1：沒有截圖 〔p.1〕\n- Fig. 2：有 〔p.2〕\n  圖檔：abcdef1234\n- Fig. S1：補充的 〔補充 p.3〕\n  我：話\n  圖檔：abcdef5678\n自己加的一行" } }, 1e12));
  assert.deepEqual(C.litShots(d), [{ no: "2", file: "abcdef1234", text: "Fig. 2：有" }, { no: "S1", file: "abcdef5678", text: "Fig. S1：補充的" }]);
  const pages = [{ title: "一", lines: ["圖檔：abcdef9999", "・一句"], pics: ["abcdef5678"] }, { title: "二", lines: [" 圖檔：前面有空格", "# 井字"], pics: [] }, { title: "三", lines: ["沒有選過"] }];
  C.litDeckWrite(d, pages);
  assert.equal(d.more.filter((x) => x.head === "三頁整理")[0].text, "## 一\n圖檔：abcdef5678\n 圖檔：abcdef9999\n・一句\n## 二\n圖檔：（不放）\n  圖檔：前面有空格\n # 井字\n## 三\n沒有選過");
  const back = C.litDeckRead(C.litRead({ title: "x", text: C.litWrite(d) }));
  assert.deepEqual(back, [{ title: "一", lines: ["圖檔：abcdef9999", "・一句"], pics: ["abcdef5678"] }, { title: "二", lines: [" 圖檔：前面有空格", "# 井字"], pics: [] }, { title: "三", lines: ["沒有選過"] }]);
  assert.ok(C.litDeckSame(back, pages) && !C.litDeckSame(pages, [pages[0], Object.assign({}, pages[1], { pics: ["abcdef1234"] }), pages[2]]));
  // v0.32.0 記的（沒有圖檔那一行）照讀
  const old = { more: [{ head: "三頁整理", text: "## 一\n・一句\n## 二\n另一句" }], fields: {} };
  assert.deepEqual(C.litDeckRead(old), [{ title: "一", lines: ["・一句"] }, { title: "二", lines: ["另一句"] }]);
});

// ---- v0.35.0
test("結論：「為了比較…我們引入…」是在講怎麼做，不算結論；真的結論照舊挑得到", () => {
  const s = M.sample(true), at = s.doc.body.findIndex((b) => b.head === "IV. CONCLUSION");
  const HOW = "To compare the made-up data with the simple model, we have introduced a made-up broadening of 0.2 meV in the calculation.";
  const HOW2 = "To fit the made-up curves at low bias, we have used a single made-up parameter for all three devices.";
  s.doc.body.splice(at, 0, { para: [HOW, "The made-up fit follows the data over the entire measured range.", HOW2].join(" ") });
  const c = read(M.pdf(M.paper(s.doc), { deflate: true }), true).card, has = (list, t) => list.some((x) => norm(x.text) === norm(t));
  assert.ok(c.sents.some((x) => norm(x.text) === norm(HOW)), "那一句還是讀得到（只是不當結論）");
  assert.ok(has(c.concl, M.KEY.concl), "真的結論還在");
  assert.ok(!has(c.concl, HOW) && !has(c.concl, HOW2), "講怎麼比、怎麼擬合的句子不算結論：" + c.concl.map((x) => x.text.slice(0, 40)).join(" | "));
  // 不該變：原本的例子挑出來的結論和以前一樣
  const plain = read(M.pdf(M.paper(M.sample(true).doc), { deflate: true })).card;
  assert.ok(has(plain.concl, M.KEY.concl));
  const L = M.letter(), lc = read(M.pdf(M.paper(L.doc), { deflate: true, objstm: true })).card;
  assert.ok(has(lc.concl, M.LETTER.concl), "快報（沒有小標）的結論照舊");
});

test("每張圖大概在那一頁的哪裡：在圖說上面、同一欄，不會框到上面的內文（「從 PDF 框圖」先框的範圍）", () => {
  const s = M.sample(true), c = read(M.pdf(M.paper(s.doc), { deflate: true })).card;
  assert.equal(c.figs.length, 3);
  c.figs.forEach((f) => {
    const a = f.at;
    assert.ok(a && [a.x, a.y, a.w, a.h].every((v) => Number.isFinite(v) && v >= 0 && v <= 1), "比例要在 0～1：" + JSON.stringify(a));
    assert.ok(a.x + a.w <= 1.001 && a.y + a.h <= 1.001 && a.w >= 0.05 && a.h >= 0.03, JSON.stringify(a));
    assert.ok(a.w < 0.6, "雙欄的圖說只佔一欄，框也只佔一欄：" + JSON.stringify(a));
  });
  // 三欄、整頁寬的例子也都有範圍，不會壞
  const sci = M.science(), c3 = read(M.pdf(sci.pages, { deflate: true })).card;
  assert.ok(c3.figs.length >= 1 && c3.figs.every((f) => f.at && f.at.w > 0 && f.at.h > 0));
});
