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
  const lines = ["gist", "doubt", "method", "nums"].map((k) => d.fields[k] || "").join("\n").split("\n").filter((l) => l.startsWith("- "));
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
  assert.deepEqual(C.litCard({ outline: [], topics: [], figs: [] }), { outline: "", figs: "", cand: [] });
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
