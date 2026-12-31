// 核心邏輯（docs/core.js）：node --test tests/core.test.js。全部是假資料，不碰檔案、不連網。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../docs/core.js");
const QR = require("../docs/qr.js");

const T0 = Date.UTC(2026, 11, 23, 3, 0, 0);          // 固定的時間（遠離「現在」也沒關係：日期都用字串）
const ctx = (over) => Object.assign({ now: T0, dev: "pc-a", today: "2026-12-23" }, over || {});
const put = (map, items) => { C.merge(map, items, T0 + 10 * 86400000); return map; };

test("日期：加減天、跨月跨年、月底", () => {
  assert.equal(C.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(C.addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(C.diffDays("2026-12-23", "2026-12-25"), 2);
  assert.equal(C.diffDays("2026-12-25", "2026-12-23"), -2);
  assert.equal(C.addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(C.addMonths("2026-01-31", 2), "2026-03-31");
  assert.equal(C.weekday("2026-12-23"), "三");
  assert.equal(C.isYmd("2026-02-30"), false);
  assert.equal(C.isYmd("2026-2-3"), false);
  assert.equal(C.fmtRel("2026-12-23", "2026-12-23"), "今天");
  assert.equal(C.fmtRel("2026-12-24", "2026-12-23"), "明天");
  assert.equal(C.fmtRel("2026-12-22", "2026-12-23"), "昨天");
  assert.equal(C.fmtRel("2026-12-30", "2026-12-23"), "12/30（三）");
  assert.equal(C.fmtRel("2027-01-05", "2026-12-23"), "2027/1/5（二）");
});

test("標籤：#A012、中文、重複的只留一個、標點不算", () => {
  assert.deepEqual(C.tagsOf("量 #A012 的 #降溫，再量一次 #a012。"), ["A012", "降溫"]);
  assert.deepEqual(C.tagsOf("沒有標籤 # 空的"), []);
  assert.deepEqual(C.tagsOf("#a(1) #b「x」"), ["a", "b"]);
  assert.deepEqual(C.tagSplit("量 #A012 的降溫"), [{ text: "量 " }, { text: "#A012", tag: "A012" }, { text: " 的降溫" }]);
  assert.deepEqual(C.tagSplit("沒有標籤"), [{ text: "沒有標籤" }]);
});

test("整理項目：看不懂的丟掉、欄位補好", () => {
  assert.equal(C.clean(null), null);
  assert.equal(C.clean({ id: "short", t: "todo", u: 1, text: "x" }), null);
  assert.equal(C.clean({ id: "abcdefgh12", t: "todo", u: 5, text: "   " }), null);
  assert.equal(C.clean({ id: "abcdefgh12", t: "other", u: 5, text: "x" }), null);
  const t = C.clean({ id: "abcdefgh12", t: "todo", u: 5.9, text: " 換液氮 #實驗室 ", date: "2026-13-40", rep: "day", done: 1, extra: "不要" });
  assert.deepEqual(t, { id: "abcdefgh12", t: "todo", u: 5, by: "", c: 5, text: "換液氮 #實驗室", date: "", done: true,
                        doneOn: C.ymd(new Date(5)), rep: "", tags: ["實驗室"] });
  const n = C.clean({ id: "abcdefgh13", t: "note", u: T0, c: T0, text: "RIE 18 s", kind: "不存在", date: "2026-12-23", time: "25:00" });
  assert.equal(n.kind, "log");
  assert.equal(n.time, C.hm(new Date(T0)));
  assert.equal(C.clean({ id: "abcdefgh14", t: "note", u: T0, text: "x", kind: "exp", date: "2026-12-23", time: "09:05" }).kind, "exp");
  const gone = C.clean({ id: "abcdefgh15", t: "page", u: 9, x: 1, title: "留著也沒用", text: "內容" });
  assert.deepEqual(gone, { id: "abcdefgh15", t: "page", u: 9, by: "", c: 9, x: 1 });
  assert.equal(C.clean({ id: "abcdefgh16", t: "page", u: 9, title: "", text: "  " }), null);
  assert.equal(C.clean({ id: "abcdefgh17", t: "todo", u: 9, text: "x".repeat(900) }).text.length, C.MAX.todo);
});

test("合併：新的贏、時間一樣比裝置、刪除不會被舊資料救回來", () => {
  const map = {};
  const a = C.makeTodo({ text: "訂 Cr 靶", date: "2026-12-23" }, ctx());
  assert.equal(C.merge(map, [a], T0).length, 1);
  assert.equal(C.merge(map, [a], T0).length, 0);                         // 同一版再來一次：沒有變
  const older = Object.assign({}, a, { text: "舊的", u: a.u - 1 });
  assert.equal(C.merge(map, [older], T0).length, 0);
  assert.equal(map[a.id].text, "訂 Cr 靶");
  const tieLose = Object.assign({}, a, { text: "同時改（輸）", by: "pc-0" });
  const tieWin = Object.assign({}, a, { text: "同時改（贏）", by: "pc-z" });
  C.merge(map, [tieLose], T0);
  assert.equal(map[a.id].text, "訂 Cr 靶");
  C.merge(map, [tieWin], T0);
  assert.equal(map[a.id].text, "同時改（贏）");
  const del = C.remove(map[a.id], ctx({ now: T0 + 5 }));
  C.merge(map, [del], T0 + 5);
  assert.equal(map[a.id].x, 1);
  assert.equal(map[a.id].text, undefined);                               // 刪掉的不留內容
  C.merge(map, [a, tieWin], T0 + 6);
  assert.equal(map[a.id].x, 1);
  assert.deepEqual(C.live(map), []);
});

test("合併：時鐘快太多的拉回現在，不會永遠蓋不掉", () => {
  const map = {};
  const a = C.makeTodo({ text: "x" }, ctx({ now: T0 + 400 * 86400000 }));
  C.merge(map, [a], T0);
  assert.equal(map[a.id].u, T0);
  const fix = C.edit(map[a.id], { text: "改得掉" }, ctx({ now: T0 + 1000 }));
  C.merge(map, [fix], T0 + 1000);
  assert.equal(map[a.id].text, "改得掉");
});

test("修改：時鐘被調回去也比上一版新", () => {
  const a = C.makeTodo({ text: "x" }, ctx());
  const b = C.edit(a, { text: "y" }, ctx({ now: T0 - 99999 }));
  assert.equal(b.u, a.u + 1);
  assert.equal(C.newer(b, a), true);
  assert.equal(C.edit(a, { text: "  " }, ctx()), null);
});

test("那一天的待辦：沒做完的帶到今天、做完的算在做完那天", () => {
  const map = {};
  const old = C.makeTodo({ text: "量 A012 降溫", date: "2026-12-21" }, ctx({ now: T0 - 3 }));
  const today = C.makeTodo({ text: "換液氮", date: "2026-12-23" }, ctx({ now: T0 - 2 }));
  const tomorrow = C.makeTodo({ text: "組會報告", date: "2026-12-24" }, ctx({ now: T0 - 1 }));
  const someday = C.makeTodo({ text: "整理 AFM 資料" }, ctx());
  put(map, [old, today, tomorrow, someday]);
  let d = C.dayTodos(C.live(map), "2026-12-23", "2026-12-23");
  assert.deepEqual(d.late.map((x) => x.text), ["量 A012 降溫"]);
  assert.deepEqual(d.open.map((x) => x.text), ["換液氮"]);
  d = C.dayTodos(C.live(map), "2026-12-24", "2026-12-23");               // 看明天那一頁：沒有「之前沒做完」
  assert.deepEqual([d.late.length, d.open.length], [0, 1]);
  d = C.dayTodos(C.live(map), "2026-12-21", "2026-12-23");               // 回頭看 12/21：那項還開著
  assert.deepEqual(d.open.map((x) => x.text), ["量 A012 降溫"]);
  put(map, C.toggleTodo(map, old.id, ctx({ now: T0 + 10 })));            // 今天才做完
  d = C.dayTodos(C.live(map), "2026-12-23", "2026-12-23");
  assert.deepEqual(d.done.map((x) => x.text), ["量 A012 降溫"]);
  assert.equal(C.dayTodos(C.live(map), "2026-12-21", "2026-12-23").open.length, 0);
  const s = C.stats(C.live(map), "2026-12-23");
  assert.deepEqual(s, { today: 1, late: 0, done: 1, someday: 1 });
  const b = C.todoBuckets(C.live(map), "2026-12-23");
  assert.deepEqual([b.late.length, b.today.length, b.tomorrow.length, b.later.length, b.someday.length, b.done.length], [0, 1, 1, 0, 1, 1]);
});

test("重複的待辦：打勾產生下一次、逾期才打勾不會冒出好幾項、取消打勾一起拿掉", () => {
  assert.equal(C.nextDate("2026-12-23", "day", "2026-12-23"), "2026-12-24");
  assert.equal(C.nextDate("2026-12-20", "day", "2026-12-23"), "2026-12-24");
  assert.equal(C.nextDate("2026-12-16", "week", "2026-12-23"), "2026-12-30");
  assert.equal(C.nextDate("2026-12-23", "week", "2026-12-23"), "2026-12-30");
  assert.equal(C.nextDate("2026-10-31", "month", "2026-12-23"), "2026-12-31");
  assert.equal(C.nextDate("2026-11-30", "month", "2026-12-23"), "2026-12-30");
  const map = {};
  const a = C.makeTodo({ text: "記 fridge 溫度", date: "2026-12-22", rep: "day" }, ctx({ now: T0 - 5 }));
  put(map, [a]);
  put(map, C.toggleTodo(map, a.id, ctx()));
  let open = C.live(map).filter((x) => !x.done);
  assert.equal(open.length, 1);
  assert.deepEqual([open[0].date, open[0].rep, open[0].src, open[0].text], ["2026-12-24", "day", a.id, "記 fridge 溫度"]);
  // 另一台裝置也打了同一個勾：算出同一個 id，合併後還是只有一項
  const other = {};
  put(other, [a]);
  const theirs = C.toggleTodo(other, a.id, ctx({ dev: "phone-b", now: T0 + 1 }));
  put(map, theirs);
  assert.equal(C.live(map).filter((x) => !x.done).length, 1);
  // 取消打勾：自動產生、還沒動過的下一次一起拿掉；再打一次勾會放回來
  put(map, C.toggleTodo(map, a.id, ctx({ now: T0 + 50 })));
  assert.deepEqual(C.live(map).map((x) => [x.text, x.done]), [["記 fridge 溫度", false]]);
  put(map, C.toggleTodo(map, a.id, ctx({ now: T0 + 60 })));
  open = C.live(map).filter((x) => !x.done);
  assert.equal(open.length, 1);
  assert.equal(open[0].date, "2026-12-24");
  // 下一次被改過（例如改了字）→ 取消打勾時留著
  put(map, [C.edit(open[0], { text: "記 fridge 溫度（下午）" }, ctx({ now: T0 + 70 }))]);
  put(map, C.toggleTodo(map, a.id, ctx({ now: T0 + 80 })));
  assert.equal(C.live(map).length, 2);
  // 沒有日期的不能重複
  assert.equal(C.makeTodo({ text: "x", rep: "day" }, ctx()).rep, "");
});

test("日誌：依日期分組（新的在上）、同一天照時間、篩種類和標籤、找字", () => {
  const map = {};
  put(map, [
    C.makeNote({ text: "A012 降到 4 K #A012", kind: "exp", date: "2026-12-22", time: "21:40" }, ctx({ now: T0 - 9 })),
    C.makeNote({ text: "RIE 18 s，蝕刻 45 nm #A012", kind: "exp", date: "2026-12-23", time: "14:32" }, ctx({ now: T0 - 8 })),
    C.makeNote({ text: "試試看把 top gate 改薄", kind: "idea", date: "2026-12-23", time: "09:10" }, ctx({ now: T0 - 7 })),
    C.makeTodo({ text: "訂 Cr 靶", date: "2026-12-20" }, ctx({ now: T0 - 6 }))
  ]);
  const todo = C.live(map).find((x) => x.t === "todo");
  put(map, C.toggleTodo(map, todo.id, ctx({ today: "2026-12-21" })));
  const items = C.live(map);
  let days = C.journalDays(items);
  assert.deepEqual(days.map((d) => [d.date, d.notes.length, d.done]), [["2026-12-23", 2, 0], ["2026-12-22", 1, 0], ["2026-12-21", 0, 1]]);
  assert.deepEqual(days[0].notes.map((n) => n.time), ["09:10", "14:32"]);
  days = C.journalDays(items, { kind: "exp" });
  assert.deepEqual(days.map((d) => d.notes.length), [1, 1]);
  days = C.journalDays(items, { tag: "a012" });
  assert.equal(days.length, 2);
  days = C.journalDays(items, { q: "top GATE" });
  assert.deepEqual(days.map((d) => d.notes[0].kind), ["idea"]);
  assert.deepEqual(C.dayNotes(items, "2026-12-23").map((n) => n.time), ["09:10", "14:32"]);
  assert.deepEqual(C.allTags(items)[0], { tag: "A012", n: 2 });
  assert.equal(C.search(items, "cr").length, 1);
  assert.equal(C.search(items, "  ").length, 0);
});

test("記事本：釘選的在前、最近改的在前、找標題和內容", () => {
  const map = {};
  const a = C.makePage({ title: "PPMS 注意事項", text: "換樣品前先升到 300 K" }, ctx({ now: T0 - 30 }));
  const b = C.makePage({ title: "購物清單", text: "酒精、無塵紙" }, ctx({ now: T0 - 20 }));
  const c = C.makePage({ title: "", text: "只有內容的一頁" }, ctx({ now: T0 - 10 }));
  put(map, [a, b, c]);
  assert.deepEqual(C.pages(C.live(map)).map((p) => p.title), ["", "購物清單", "PPMS 注意事項"]);
  put(map, [C.edit(a, { pin: true }, ctx())]);
  assert.equal(C.pages(C.live(map))[0].title, "PPMS 注意事項");
  assert.deepEqual(C.pages(C.live(map), "無塵紙").map((p) => p.title), ["購物清單"]);
  assert.equal(C.makePage({ title: " ", text: "" }, ctx()), null);
});

test("月曆：格子和記號", () => {
  const cells = C.monthGrid(2026, 12);
  assert.equal(cells.length % 7, 0);
  assert.equal(cells.indexOf("2026-12-01"), 2);                           // 2026/12/1 是星期二
  assert.equal(cells.filter(Boolean).length, 31);
  const map = {};
  put(map, [C.makeNote({ text: "a", date: "2026-12-23" }, ctx()), C.makeTodo({ text: "b", date: "2026-12-25" }, ctx()),
            C.makeNote({ text: "c", date: "2027-01-02" }, ctx())]);
  assert.deepEqual(C.monthMarks(C.live(map), 2026, 12), { "2026-12-23": { open: 0, done: 0, notes: 1, events: 0 }, "2026-12-25": { open: 1, done: 0, notes: 0, events: 0 } });
});

test("行程：自己打的和 Tallomi 的排在一起；整天的在前、跨天的每天都有；不算待辦、不算標籤", () => {
  const map = {}, more = C.cleanOuter([{ id: "7@a", name: "聚餐", date: "2036-03-12", time: "18:30", end: "20:00" }, { id: "8", name: "出國", date: "2036-02-28", to: "2036-03-13" },
    { id: "9", name: "聚餐", date: "2036-03-12", to: "x", time: "9:00", amount: 500 }, { id: "9", name: "重複", date: "2036-03-12" }, { id: "", name: "a", date: "2036-03-12" }, { id: "10", name: " ", date: "2036-03-12" }, null, 3]);
  assert.deepEqual(more[2], { id: "9", name: "聚餐", date: "2036-03-12", to: "", time: "", end: "" });
  assert.equal(more.length, 3);
  const e = C.makeEvent({ text: " 看牙醫 #A012 ", date: "2036-03-12", at: "10:00" }, ctx());
  put(map, [e, C.makeEvent({ text: "別天", date: "2036-03-14" }, ctx()), C.makeTodo({ text: "待辦", date: "2036-03-12" }, ctx())]);
  const items = C.live(map);
  assert.deepEqual(C.dayEvents(items, more, "2036-03-12").map((x) => [x.at, x.text, x.from || ""]), [["", "出國", "tallomi"], ["", "聚餐", "tallomi"], ["10:00", "看牙醫 #A012", ""], ["18:30", "聚餐", "tallomi"]]);
  const mk = C.monthMarks(items, 2036, 3, more);
  assert.equal(mk["2036-03-12"].events, 4);
  assert.equal(mk["2036-03-01"].events, 1);
  assert.equal(C.monthMarks(items, 2036, 2, more)["2036-02-29"].events, 1);
  assert.equal(C.monthMarks(items, 2036, 4, more)["2036-04-01"], undefined);
  assert.deepEqual([C.allTags(items), C.stats(items, "2036-03-12").today, C.dayTodos(items, "2036-03-12", "2036-03-12").open.length], [[], 1, 1]);
  const pick = { date: "2036-03-20", at: "08:00" }, say = (t) => { const g = C.readEvent(t, "2036-03-12", pick); return [g.text, g.date, g.at]; };      // 2036/3/12 是星期三
  assert.deepEqual(say("14:00 組會"), ["組會", "2036-03-20", "14:00"]);
  assert.deepEqual(say("明天 10:00 看牙醫"), ["看牙醫", "2036-03-13", "10:00"]);
  assert.deepEqual(say("今天 10:00 看牙醫"), ["看牙醫", "2036-03-12", "10:00"]);
  assert.deepEqual(say("今晚 看電影"), ["今晚 看電影", "2036-03-12", "08:00"]);
  assert.deepEqual(say("週三 組會"), ["組會", "2036-03-12", "08:00"]);
  assert.deepEqual(say("3/12 組會"), ["組會", "2036-03-12", "08:00"]);
  assert.deepEqual(say("看牙醫"), ["看牙醫", "2036-03-20", "08:00"]);
  assert.equal(C.makeEvent({ text: "沒日期" }, ctx()), null);
  assert.equal(C.edit(e, { at: "" }, ctx({ now: T0 + 9 })).at, undefined);
  assert.equal(C.search(items, "牙醫").length, 1);
  assert.ok(!C.toMarkdown(items).includes("聚餐"));
});

test("匯出再匯入：內容一樣、已刪除的也帶著；不是 Daybook 的檔說得清楚", () => {
  const map = {};
  const a = C.makeTodo({ text: "換液氮", date: "2026-12-23" }, ctx());
  const b = C.makeNote({ text: "第一行\n第二行", kind: "meet" }, ctx());
  const p = C.makePage({ title: "頁", text: "內容" }, ctx());
  put(map, [a, b, p]);
  put(map, [C.remove(p, ctx({ now: T0 + 3 }))]);
  const file = JSON.stringify(C.exportData(map, { when: "2026-12-23T11:00:00", device: "pc-a" }));
  const got = C.parseImport(file);
  assert.equal(got.items.length, 3);
  assert.equal(got.skipped, 0);
  assert.equal(got.device, "pc-a");
  const other = {};
  put(other, got.items);
  assert.deepEqual(other, map);
  assert.throws(() => C.parseImport("不是 json"), /不是 Daybook 的備份檔/);
  assert.throws(() => C.parseImport('{"app":"tallomi","items":[]}'), /不是 Daybook 的備份檔/);
  assert.throws(() => C.parseImport(JSON.stringify({ app: "daybook", format: 99, items: [] })), /比較新的 Daybook/);
  const partly = C.parseImport(JSON.stringify({ app: "daybook", format: 1, items: [a, { id: "bad" }, 7] }));
  assert.deepEqual([partly.items.length, partly.skipped], [1, 2]);
});

test("匯出 Markdown：一天一段、待辦打勾、日誌多行縮排、記事本在最後", () => {
  const map = {};
  put(map, [
    C.makeTodo({ text: "換液氮", date: "2026-12-23" }, ctx({ now: T0 - 5 })),
    C.makeNote({ text: "RIE 18 s\n蝕刻 45 nm", kind: "exp", date: "2026-12-23", time: "14:32" }, ctx({ now: T0 - 4 })),
    C.makeTodo({ text: "整理 AFM 資料" }, ctx({ now: T0 - 3 })),
    C.makePage({ title: "購物清單", text: "酒精" }, ctx({ now: T0 - 2 }))
  ]);
  const md = C.toMarkdown(C.live(map));
  assert.match(md, /## 2026-12-23　星期三\n\n- \[ \] 換液氮\n\n- 14:32　〔實驗〕RIE 18 s\n {2}蝕刻 45 nm\n/);
  assert.match(md, /## 沒排日期的待辦\n\n- \[ \] 整理 AFM 資料/);
  assert.match(md, /# 記事本\n\n## 購物清單\n\n酒精/);
  assert.equal(/2026-12-23/.test(C.toMarkdown(C.live(map), { from: "2026-12-24" })), false);
});

test("固定的 id：同樣的字算出同樣的、格式合法", () => {
  const id = C.derivedId("abcdefgh12:2026-12-24");
  assert.equal(id, C.derivedId("abcdefgh12:2026-12-24"));
  assert.notEqual(id, C.derivedId("abcdefgh12:2026-12-25"));
  assert.match(id, /^[a-z0-9]{16}$/);
  assert.match(C.newId(), /^[a-z0-9]{16}$/);
});

test("和電腦版對同一組資料有一樣的結果（tests/fixtures/parity.json，tests/test_store.py 也讀）", () => {
  const data = JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "fixtures", "parity.json"), "utf8"));
  for (const c of data.clean) {
    assert.deepStrictEqual(C.clean(c.raw), c.expect, c.name);
    if (c.expect) assert.deepStrictEqual(C.clean(c.expect), c.expect, c.name + "（整理過的再整理一次不會變）");
  }
  for (const m of data.merges) {
    const map = {}, pulled = [];
    let last = [];
    for (const step of m.steps) last = C.merge(map, step, m.now, pulled);
    const got = map["bbbbbbbb0001"];
    for (const k of Object.keys(m.win)) assert.strictEqual(got[k], m.win[k], m.name + "：" + k);
    if ("lastApplied" in m) assert.strictEqual(last.length, m.lastApplied, m.name);
    if ("pulled" in m) assert.strictEqual(pulled.length, m.pulled, m.name);
  }
});

test("時間的「3 點」中間有空格也認得；「4 點量測」這種不是時間（v0.45.0）", () => {
  const T = "2036-03-12", f = (x) => { const r = C.readTodo(x, T); return r && [r.text, r.date.slice(5), r.at]; };
  for (const [x, want] of [["明天下午 3 點 組會", ["組會", "03-13", "15:00"]], ["明天下午3點 組會", ["組會", "03-13", "15:00"]], ["明天下午 3 點組會", ["組會", "03-13", "15:00"]], ["下午 3 點半 開會", ["開會", "03-12", "15:30"]],
    ["晚上 8 點 練琴", ["練琴", "03-12", "20:00"]], ["明天 3 點 開會", ["開會", "03-13", "15:00"]], ["3 點 15 分 開會", ["開會", "03-12", "15:15"]], ["3點 開會", ["開會", "03-12", "15:00"]], ["3點開會", ["開會", "03-12", "15:00"]],
    ["明天 4 點量測 #A012", ["量測 #A012", "03-13", "16:00"]], ["每週一 下午 2 點 組會", ["組會", "03-17", "14:00"]], ["早上 9 點半 看牙醫", ["看牙醫", "03-12", "09:30"]]]) assert.deepEqual(f(x), want, x);
  for (const x of ["3 點水要換", "2 點的位置重畫", "4點量測 #A012", "4 點量測 #A012", "四點探針 借用", "兩點接觸 電阻太大", "3 點多 去拿包裹", "3 點半成品", "4點式彎曲", "第 3 點 要改", "晚上 12 點 睡覺"]) assert.equal(f(x), null, x);
  assert.deepEqual(C.readDump("看牙醫 下午 3 點\n量 #A012 四點量測", T).map((r) => [r.text, r.at]), [["看牙醫", "15:00"], ["量 #A012 四點量測", ""]]);
});

test("只寫時間的，放在正在看的那一天，不是今天（v0.45.0）", () => {
  const T = "2036-03-12", f = (x, day) => { const r = C.readTodoOn(x, T, day); return r && [r.text, r.date.slice(5), r.at]; };      // 2036/3/12 是星期三
  assert.deepEqual(f("15:00 組會", "2036-03-20"), ["組會", "03-20", "15:00"], "以前會跑到今天");
  assert.deepEqual(f("下午 3 點 組會", "2036-03-13"), ["組會", "03-13", "15:00"]);
  assert.deepEqual(f("今天 15:00 組會", "2036-03-20"), ["組會", "03-12", "15:00"], "有講今天就是今天");
  assert.deepEqual(f("今晚 8 點 看電影", "2036-03-20"), ["看電影", "03-12", "20:00"]);
  assert.deepEqual(f("明天 15:00 組會", "2036-03-20"), ["組會", "03-13", "15:00"]);
  assert.deepEqual(f("週三 15:00 組會", "2036-03-20"), ["組會", "03-12", "15:00"], "講了星期幾就照星期幾，今天剛好是也一樣");
  assert.deepEqual(f("15:00 組會", ""), ["組會", "03-12", "15:00"], "選了沒排日期：有時間就要有一天，用今天");
  assert.deepEqual(f("每天 8:00 吃藥", "2036-03-20"), ["吃藥", "03-12", "08:00"]);
  assert.equal(f("買牛奶", "2036-03-20"), null);
  assert.deepEqual(C.heard("15:00 組會", T).date, "");
  assert.deepEqual([C.heard("明天 組會", T).date, C.heard("明天 組會", T).at], ["2036-03-13", ""]);
});

test("那天還有什麼、和誰靠太近（v0.45.0）", () => {
  const ctx = { now: 1, by: "m-1", today: "2036-03-12" }, T = (f) => C.makeTodo(f, ctx), E = (f) => C.makeEvent(f, ctx);
  const items = [T({ text: "換液氮", date: "2036-03-12", at: "16:00" }), T({ text: "沒寫時間", date: "2036-03-12" }), T({ text: "別天的", date: "2036-03-13", at: "09:00" }),
    T({ text: "每天吃藥", date: "2036-03-10", at: "08:00", rep: "day" }), T({ text: "週三組會", date: "2036-03-05", at: "10:00", rep: "week" }), T({ text: "週四的", date: "2036-03-06", at: "10:00", rep: "week" }),
    E({ text: "看牙醫", date: "2036-03-12", at: "18:30" }), E({ text: "整天的", date: "2036-03-12" })];
  const outer = [{ id: "t1", name: "系上演講", date: "2036-03-12", to: "", time: "14:00", end: "15:30" }];
  const day = C.dayTimes(items, outer, "2036-03-12", "");
  assert.deepEqual(day.map((x) => x.at + " " + x.text), ["08:00 每天吃藥", "10:00 週三組會", "14:00 系上演講", "16:00 換液氮", "18:30 看牙醫"], "會重複到那天的也算，沒寫時間的不算");
  assert.ok(!C.dayTimes(items, outer, "2036-03-12", items[0].id).some((x) => x.text === "換液氮"), "正在改的那一個不算");
  assert.deepEqual(C.clash(day, "16:20"), { text: "換液氮", gap: 20, inside: false });
  assert.deepEqual(C.clash(day, "16:00"), { text: "換液氮", gap: 0, inside: false });
  assert.deepEqual(C.clash(day, "14:50"), { text: "系上演講", gap: 50, inside: true }, "正在人家的時間裡");
  assert.equal(C.clash(day, "15:30"), null, "剛好結束不算");
  assert.equal(C.clash(day, "12:00"), null);
  assert.equal(C.clash([], "12:00"), null);
  // 自己也有「到幾點」（v0.46.0）
  assert.deepEqual(C.clash(day, "13:00", "14:30"), { text: "系上演講", gap: 60, inside: false, over: true }, "排的這段時間裡有別的開始");
  assert.equal(C.clash(day, "13:00", "14:00"), null, "一個接一個：不算");
});

test("一句話裡的數字加單位：標得出來、一個字都不少（v0.45.0）", () => {
  const got = (s) => C.quantities(s).filter((x) => x.q).map((x) => x.t);
  assert.deepEqual(got("We find that the critical current reaches 420 nA at 30 mK."), ["420 nA", "30 mK"]);
  assert.deepEqual(got("厚度 2–5 nm，電場 0.5 V/nm，轉角 1.1°，載子 1×10^12 cm^-2"), ["2–5 nm", "0.5 V", "1.1°", "1×10^12 cm^-2"]);
  assert.deepEqual(got("在 1.8 K 以下變成超導，降了 35%，約 12,000 Ω，±9 T"), ["1.8 K", "35%", "12,000 Ω", "±9 T"]);
  for (const s of ["#A012 K 的照片", "Fig. 2 A shows", "圖 3 m", "2036 A. Tester", "C60 V", "a 2D material, 4 He, 3 Main results", "10.5555/madeup 3", "第 2 T 段", ""]) assert.deepEqual(got(s), [], s);
  const bits = ["420 nA", "圖 3", "≈5 K", "，", " ", "(30 mK)", "x", "2036", "1e5", "μ", "10 µm", "-", "–", "3.5", "%", "T", "約", "10 ×10 ^ 5 cm-2"];
  let seed = 7;
  for (let i = 0; i < 400; i++) { let s = ""; for (let k = 0; k < 9; k++) { seed = (seed * 1103515245 + 12345) % 2147483648; s += bits[seed % bits.length]; } assert.equal(C.quantities(s).map((x) => x.t).join(""), s); }
});

test("行程提早多久提醒：和電腦在背景跳通知用同一組例子（tests/fixtures/parity.json 的 remind）", () => {
  const list = require("./fixtures/parity.json").remind;
  assert.ok(list.length >= 12);
  for (const c of list) {
    const raw = { id: "aaaaaaaa9003", t: "event", u: 2000, by: "m-1", text: "組會", date: "2036-03-12", at: "at" in c.item ? c.item.at : "14:00" };
    if (c.item.rem !== null) raw.rem = c.item.rem;
    const [d, t] = c.now.split(" "), [y, mo, da] = d.split("-").map(Number), [h, mi, s] = t.split(":").map(Number);
    assert.strictEqual(C.eventDue(C.clean(raw), new Date(y, mo - 1, da, h, mi, s)), c.left, c.name);
  }
  const it = C.makeEvent({ text: "組會", date: "2036-03-12", at: "14:00" }, { now: 1, by: "m-1" });
  assert.equal(C.leadOf(it), 10, "沒選過：早 10 分鐘");
  assert.equal(C.leadOf(C.edit(it, { rem: -1 }, { now: 2, by: "m-1" })), -1);
  assert.equal(C.leadOf(C.edit(it, { at: "" }, { now: 2, by: "m-1" })), -1, "沒寫時間就沒有提醒");
  assert.equal(C.eventDue(C.makeTodo({ text: "待辦", date: "2036-03-12", at: "14:00" }, { now: 1, by: "m-1", today: "2036-03-12" }), new Date(2036, 2, 12, 14, 0)), null, "待辦照自己的規則");
});

test("會重複的行程：哪幾天有，和電腦版同一組例子（parity.json 的 occurs）", () => {
  const list = require("./fixtures/parity.json").occurs;
  assert.ok(list.length >= 9);
  for (const c of list) {
    assert.deepEqual(C.clean(c.item), c.item, c.name + "：例子本身是整理好的");
    assert.deepEqual(C.eventDays(c.item, c.from, c.to), c.days, c.name);
    for (let d = c.from; d <= c.to; d = C.addDays(d, 1)) assert.equal(C.eventOn(c.item, d), c.days.includes(d), c.name + " " + d);
  }
  const w = list[1].item;
  assert.deepEqual(C.eventDays(w, "2036-03-01", "2037-01-01", 2), ["2036-03-13", "2036-03-20"], "最多給幾個");
  assert.equal(C.eventNext(w, "2036-03-21"), "2036-03-27");
  assert.equal(C.eventNext(w, "2036-01-01"), "2036-03-13", "還沒開始 → 第一次");
  assert.equal(C.eventNext(C.edit(w, { till: "2036-03-28" }, { now: 9e3, dev: "d" }), "2036-06-01"), "2036-03-27", "結束了 → 最後一次");
});

test("會重複的行程：只改這一次、這次和以後、這次不去、以後都不要", () => {
  const ctx = { now: 5000, dev: "m-1", today: "2036-03-12" }, map = {}, put = (l) => l.forEach((x) => { map[x.id] = x; }), all = (from, to) => { const out = []; for (let d = from; d <= to; d = C.addDays(d, 1)) C.dayEvents(C.live(map), [], d).forEach((e) => out.push(d.slice(5) + " " + e.at + " " + e.text)); return out; };
  const it = C.makeEvent({ text: "小組討論", date: "2036-03-13", at: "10:00", rep: "week", rem: 60 }, ctx);
  put([it]);
  assert.deepEqual(all("2036-03-10", "2036-04-03"), ["03-13 10:00 小組討論", "03-20 10:00 小組討論", "03-27 10:00 小組討論", "04-03 10:00 小組討論"]);
  let made = C.changeEvent(map, it.id, "2036-03-20", "one", { date: "2036-03-21", at: "14:00", rep: "day" }, ctx);
  assert.equal(made.length, 2);
  assert.ok(made.every((x) => C.clean(x) && x.u >= 5000) && made[0].u > it.u);
  assert.equal(made[1].rep, undefined, "拿出來的那一次自己是一個，不會重複");
  assert.equal(made[1].rem, 60, "提早多久提醒跟著");
  put(made);
  assert.deepEqual(all("2036-03-10", "2036-04-03"), ["03-13 10:00 小組討論", "03-21 14:00 小組討論", "03-27 10:00 小組討論", "04-03 10:00 小組討論"]);
  assert.deepEqual(C.changeEvent({ [it.id]: it }, it.id, "2036-03-20", "one", { date: "2036-03-22" }, { ...ctx, dev: "pc-9" })[1].id, made[1].id, "兩台各自改同一次：同一個代號，不會變成兩個");
  made = C.changeEvent(map, it.id, "2036-03-27", "on", { text: "大組討論", at: "15:00" }, ctx); put(made);
  assert.deepEqual(all("2036-03-10", "2036-04-10"), ["03-13 10:00 小組討論", "03-21 14:00 小組討論", "03-27 15:00 大組討論", "04-03 15:00 大組討論", "04-10 15:00 大組討論"], "之前的照舊");
  const next = made[1];
  put(C.dropEvent(map, next.id, "2036-04-03", "one", ctx));
  assert.deepEqual(all("2036-03-27", "2036-04-10").length, 2, "這次不去");
  put(C.dropEvent(map, next.id, "2036-04-10", "on", ctx));
  assert.deepEqual(all("2036-03-24", "2036-06-30"), ["03-27 15:00 大組討論"], "以後都不要，之前的留著");
  put(C.dropEvent(map, next.id, "2036-03-27", "one", ctx));
  assert.equal(map[next.id].x, 1, "一次都不剩就整個拿掉");
  put(C.dropEvent(map, it.id, "2036-03-13", "on", ctx));
  assert.equal(map[it.id].x, 1, "從第一次起都不要＝整個拿掉");
  assert.equal(C.changeEvent({ [it.id]: it }, it.id, "2036-03-20", "one", { text: "  " }, ctx), null, "名稱不能是空的");
  assert.equal(C.changeEvent({ [it.id]: it }, it.id, "2036-03-13", "on", { at: "09:00" }, ctx).length, 1, "第一次就是這次：直接改");
  const one = C.makeEvent({ text: "看牙醫", date: "2036-03-13" }, ctx);
  assert.deepEqual(C.changeEvent({ [one.id]: one }, one.id, "2036-03-13", "one", { date: "2036-03-15" }, ctx).map((x) => [x.id, x.date]), [[one.id, "2036-03-15"]], "不重複的就是它自己");
});

test("會重複的行程到處都算得到：月曆、排一週、時間線、提醒；同一天的不會算兩次", () => {
  const ctx = { now: 5000, dev: "m-1", today: "2036-03-12" };
  const items = [C.makeEvent({ text: "小組討論", date: "2036-03-13", at: "10:00", rep: "week" }, ctx), C.makeEvent({ text: "半夜的", date: "2036-03-01", at: "00:20", rep: "day", rem: 60, till: "2036-03-31" }, ctx), C.makeTodo({ text: "換液氮", date: "2036-03-20", at: "14:30" }, ctx)];
  assert.equal(C.monthMarks(items, 2036, 3)["2036-03-27"].events, 2);
  assert.equal(C.monthMarks(items, 2036, 4)["2036-04-24"].events, 1);
  assert.equal(C.monthMarks(items, 2036, 2)["2036-02-28"], undefined);
  assert.deepEqual(C.weekPlan(items, "2036-03-20", "2036-03-12", []).days.map((d) => d.events.length), [1, 1, 1, 2, 1, 1, 1]);
  assert.deepEqual(C.dayTimes(items, [], "2036-03-20", "").map((x) => x.at), ["00:20", "10:00", "14:30"]);
  const due = (y, mo, d, h, mi) => C.eventsDue(items, new Date(y, mo - 1, d, h, mi)).map((x) => [x.it.text, x.date.slice(5), x.left]);
  assert.deepEqual(due(2036, 3, 20, 9, 52), [["小組討論", "03-20", 8]]);
  assert.deepEqual(due(2036, 3, 21, 9, 52), []);
  assert.deepEqual(due(2036, 3, 19, 23, 40), [["半夜的", "03-20", 40]], "明天的第一件，今天晚上就要說");
  assert.deepEqual(due(2036, 3, 31, 23, 40), [], "三月底結束了");
  assert.deepEqual(due(2036, 3, 20, 0, 30), [["半夜的", "03-20", -10]]);
  assert.equal(C.search(items, "小組").length, 1, "找到的是一個，不是每一週一個");
});

test("接下來的行程：今天過了的不列，會重複的每一次都算（v0.46.0）", () => {
  const ctx = { now: 5000, dev: "m-1", today: "2036-03-12" }, items = [C.makeEvent({ text: "小組討論", date: "2036-03-05", at: "10:00", rep: "week" }, ctx), C.makeEvent({ text: "游泳", date: "2036-03-12", at: "19:00", rep: "day" }, ctx), C.makeEvent({ text: "整天的", date: "2036-03-13" }, ctx)];
  const outer = [{ id: "t", name: "展覽", date: "2036-03-11", to: "2036-03-13", time: "", end: "" }, { id: "u", name: "演講", date: "2036-03-12", to: "", time: "09:00", end: "11:00" }];
  const show = (now, max) => C.upcoming(items, outer, "2036-03-12", now, 7, max).map((x) => x.day.slice(8) + x.at + x.text);
  assert.deepEqual(show("10:30", 5), ["12展覽", "1209:00演講", "1219:00游泳", "13展覽", "13整天的"], "10 點的已經過了；演講到 11 點還在");
  assert.deepEqual(show("20:00", 3), ["12展覽", "13展覽", "13整天的"]);
  assert.equal(C.upcoming(items, [], "2036-03-12", "00:00", 7, 99).filter((x) => x.text === "游泳").length, 7);
  assert.deepEqual(C.upcoming([], [], "2036-03-12", "00:00", 7, 6), []);
  const wk = (from) => C.weekEvents(items, outer, from).filter((x) => x.e.text !== "游泳").map((x) => x.day.slice(5) + x.e.text);
  assert.deepEqual(wk("2036-03-10"), ["03-11展覽", "03-12演講", "03-12小組討論", "03-13整天的"], "跨三天的展覽只列一次");
  assert.deepEqual(wk("2036-03-12").slice(0, 2), ["03-12展覽", "03-12演講"], "從中間開始看也看得到");
  assert.deepEqual(wk("2036-03-17"), ["03-19小組討論"]);
});

test("時間線下面那句話：下一件、還有多久、最長的空檔（v0.46.0）", () => {
  const L = (...a) => a.map(([at, end, text]) => ({ at, end: end || "", text: text || at, t: "event" })), list = L(["09:30"], ["10:00", "12:00", "演講"], ["11:00"], ["15:00"], ["15:30"]);
  let g = C.glance(list, "10:30");
  assert.deepEqual([g.on.text, g.next.at, g.mins], ["演講", "11:00", 30]);
  assert.deepEqual(g.gap, { from: "12:00", to: "15:00" }, "演講到 12 點，空檔從 12 點算，不是 11 點");
  g = C.glance(list, "16:00");
  assert.deepEqual([g.on, g.next], [null, null]);
  g = C.glance(list, "");
  assert.deepEqual([g.on, g.next, g.gap.from], [null, null, "12:00"], "不是今天：沒有「現在」");
  assert.equal(C.glance(L(["09:00"], ["09:40"]), "").gap, null, "不到一小時不算空檔");
  assert.deepEqual([C.minsSay(5), C.minsSay(60), C.minsSay(80), C.minsSay(125)], ["5 分鐘", "1 小時", "1 小時 20 分", "2 小時 5 分"]);
});

test("沒說從哪天開始的重複：待辦從今天，行程從選好的那一天", () => {
  const T = "2036-03-12";
  assert.equal(C.heard("每週 上課", T).loose, true);
  assert.equal(C.heard("每天 9:00 晨會", T).loose, true);
  assert.equal(C.heard("每週四 上課", T).loose, false);
  assert.equal(C.heard("每週三 上課", T).loose, false, "今天剛好是星期三，也是有說");
  assert.equal(C.heard("明天 上課", T).loose, false);
  assert.equal(C.readEvent("每天 9:00 晨會", T, { date: "2036-03-20", at: "" }).date, "2036-03-20");
  assert.equal(C.readEvent("每週四 9:00 晨會", T, { date: "2036-03-25", at: "" }).date, "2036-03-13");
});

test("照片牆：照月份、新的在前，種類、標籤、找的字照樣算（v0.46.0）", () => {
  const ctx = { now: 1, dev: "m-1", today: "2036-03-12" }, N = (text, date, time, pics, kind, caps) => C.makeNote({ text, date, time, pics, kind, caps }, ctx), id = (c) => c.repeat(16);
  const items = [N("沒有照片", "2036-03-12", "09:00"), N("早上 #A012", "2036-03-12", "09:00", [id("a"), id("b")], "exp", { [id("b")]: "光學影像" }), N("下午", "2036-03-12", "15:00", [id("c")]), N("上個月 #A012", "2036-02-20", "10:00", [id("d")]), C.makePage({ title: "記事的照片", text: "x", pics: [id("e")] }, ctx)];
  const wall = C.photoWall(items, {});
  assert.deepEqual(wall.map((m) => [m.mon, m.pics.map((p) => p.id[0]).join("")]), [["2036-03", "cab"], ["2036-02", "d"]]);
  assert.equal(wall[0].pics[2].cap, "光學影像");
  assert.equal(wall[0].pics[1].from, items[1].id);
  assert.deepEqual(C.photoWall(items, { tag: "a012" }).map((m) => m.pics.length), [2, 1]);
  assert.deepEqual(C.photoWall(items, { kind: "exp" }).map((m) => m.pics.length), [2]);
  assert.deepEqual(C.photoWall(items, { q: "光學" }).map((m) => m.pics.length), [2], "照片的說明也找得到");
  assert.deepEqual(C.photoWall(items, { q: "沒有照片" }), []);
});

test("QR code：和真的解碼器驗過的一樣（fixtures/qr.json 每一張都用 OpenCV 讀回來過）", () => {
  const list = require("./fixtures/qr.json");
  assert.equal(list.length, 8);
  for (const q of list) assert.deepEqual(QR.matrix(q.text).map((r) => r.join("")), q.rows, q.text);
  assert.equal(QR.matrix("w".repeat(107)), null);            // 太長：畫面就不畫
  assert.equal(QR.path(QR.matrix("A")).size, 29);            // 21 格＋四周各 4 格白邊
});

test("手機版在哪裡打開：App 裡面的瀏覽器、Safari、主畫面", () => {
  const ios = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ";
  const and = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36";
  assert.equal(C.openedIn(ios + "Version/18.1 Mobile/15E148 Safari/604.1", false, 5), "ios");
  assert.equal(C.openedIn(ios + "CriOS/140.0 Mobile/15E148 Safari/604.1", false, 5), "ios");       // iPhone 的 Chrome 也能加到主畫面
  assert.equal(C.openedIn(ios + "GSA/340.0 Mobile/15E148 Safari/604.1", false, 5), "inapp");
  assert.equal(C.openedIn(ios + "Mobile/15E148", false, 5), "inapp");                              // 沒有 Safari/ = 某個 App 裡面
  assert.equal(C.openedIn(ios + "Safari Line/14.0", false, 5), "inapp");
  assert.equal(C.openedIn(ios + "Mobile/15E148", true, 5), "app");                                 // 主畫面打開的也沒有 Safari/
  assert.equal(C.openedIn(and, false, 5), "android");
  assert.equal(C.openedIn(and.replace("Pixel 9)", "Pixel 9; wv)"), false, 5), "inapp");
  assert.equal(C.openedIn("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18 Safari/605", false, 0), "other");
  assert.equal(C.openedIn("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18 Safari/605", false, 5), "ios");   // iPad
});

test("找東西：看得懂日期", () => {
  const t = "2036-03-12";
  assert.equal(C.readDate("12/25", t), "2036-12-25");
  assert.equal(C.readDate(" 2037-1-5 ", t), "2037-01-05");
  assert.equal(C.readDate("明天", t), "2036-03-13");
  assert.equal(C.readDate("2/30", t), "");
  assert.equal(C.readDate("constructor", t), "");
  assert.equal(C.readDate("量測", t), "");
});

test("找東西打日期：沒寫哪一年就是今年；剛過完年打 12/31 是上個月那天", () => {
  assert.equal(C.readDate("12/31", "2037-01-02", true), "2036-12-31");
  assert.equal(C.readDate("1/5", "2036-12-30", true), "2037-01-05");
  assert.equal(C.readDate("3/15", "2036-03-12", true), "2036-03-15");
  assert.equal(C.readDate("12/25", "2036-03-12", true), "2036-12-25", "三月打 12/25：畫面上沒寫年份的都是今年，照今年");
  assert.equal(C.readDate("2036-12-31", "2037-12-30", true), "2036-12-31", "寫了哪一年就照寫的");
  assert.equal(C.readDate("2/29", "2037-01-02", true), "", "今年沒有這一天");
  assert.equal(C.readDate("12/31", "2037-01-02"), "2037-12-31", "待辦照舊：往後排");
});

test("找到的字標起來；第一行看不到的把那一段拿出來（v0.46.0）", () => {
  const show = (t, q) => C.marks(t, q).map((m) => (m.on ? "[" + m.t + "]" : m.t)).join("");
  assert.equal(show("量 lift-off 的 LIFT-off", "lift-off"), "量 [lift-off] 的 [LIFT-off]");
  assert.equal(show("接觸電阻", "電阻 接觸"), "[接觸][電阻]");
  assert.equal(show("aaa", "a aa"), "[aa][a]", "長的先");
  assert.equal(show("沒有", "找不到"), "沒有");
  assert.equal(show("", "x"), "");
  assert.equal(show("a.b*c", ".b*"), "a[.b*]c", "符號就是符號");
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, bits = ["量", "a", "B", "İ", " ", "電阻", "#A012", "\n", "😀"];
  for (let i = 0; i < 400; i++) { let s = "", q = ""; for (let k = 0; k < 14; k++) s += bits[Math.floor(rnd() * bits.length)]; for (let k = 0; k < 3; k++) q += bits[Math.floor(rnd() * bits.length)]; assert.equal(C.marks(s, q).map((m) => m.t).join(""), s, "字不能少：" + s); }
  const it = { title: "鍍膜機", text: "# 配方\n| 條件 | 電流 |\n| 薄 | 20 A |\n1. 開冷卻水\n2. 放樣品、關門", caps: {}, files: [{ n: "手冊.pdf" }] };
  assert.equal(C.foundIn(it, "鍍膜", "鍍膜機", 15), "");
  assert.match(C.foundIn(it, "冷卻水", "鍍膜機", 15), /冷卻水/);
  assert.match(C.foundIn(it, "鍍膜 手冊", "鍍膜機", 15), /手冊\.pdf$/);
  const long = "想試試看把 #B034 的接點做寬一點，比較接觸電阻。";
  assert.match(C.foundIn({ text: long }, "接觸", long, 15), /^….*接觸電阻。$/, "那一行太長、被切掉的也算看不到");
  assert.equal(C.foundIn({ text: long }, "接觸", long, 40), "");
});

test("範本：自己的蓋掉同名的內建；帶進來以後停在第一個要填的地方", () => {
  C.setWords(require("../docs/words.js").get("lab"));
  const mine = C.makePage({ title: "RIE", text: "氣體：\n時間：", tpl: true }, ctx());
  const plain = C.makePage({ title: "不是範本", text: "x" }, ctx());
  const list = C.templates([mine, plain]);
  assert.deepEqual(list.map((t) => t.title), ["蒸鍍", "降溫", "RIE"]);
  assert.equal(list[2].id, mine.id);
  const a = C.useTemplate("", "蒸鍍 #\n材料：");
  assert.equal(a.text.slice(0, a.at), "蒸鍍 #");
  const b = C.useTemplate("先寫的\n\n", "材料：\n厚度：");
  assert.equal(b.text, "先寫的\n材料：\n厚度：");
  assert.equal(b.text.slice(0, b.at), "先寫的\n材料：");
  assert.equal(C.edit(mine, { tpl: false }, ctx()).tpl, undefined);
});

test("備份提醒：太久、有改過、東西夠多才提醒", () => {
  const map = {}, day = (n) => T0 + n * 86400000;
  for (let i = 0; i < 6; i++) put(map, [C.makeNote({ text: "n" + i }, ctx({ now: day(i - 30) }))]);
  const today = C.ymd(new Date(T0));
  assert.equal(C.backupDue(map, "", today, 14), 30);
  assert.equal(C.backupDue(map, "", today, 0), 0);                          // 關掉
  assert.equal(C.backupDue(map, C.addDays(today, -3), today, 14), 0);       // 剛匯出過
  assert.equal(C.backupDue(map, C.addDays(today, -20), today, 14), 0);      // 匯出後沒有改過東西
  assert.equal(C.backupDue({}, "", today, 14), 0);
});

test("備份檔的照片：不是 JPEG 的不收；舊格式照讀", () => {
  const n = C.makeNote({ text: "", pics: ["abcdefgh01"] }, ctx());
  const make = (over) => JSON.stringify(Object.assign({ app: "daybook", format: 2, items: [n] }, over));
  const jpg = { full: "/9j/AAAA", thumb: "/9j/BBBB" };
  assert.deepEqual(Object.keys(C.parseImport(make({ pics: { abcdefgh01: jpg, "../bad": jpg, abcdefgh02: { full: "PHN2Zz4=", thumb: "/9j/" }, abcdefgh03: null } })).pics), ["abcdefgh01"]);
  assert.deepEqual(C.parseImport(make({ format: 1 })).pics, {});
  assert.deepEqual(C.picsUsed({ a: n, b: { x: 1 } }), { abcdefgh01: 1 });
  assert.match(C.toMarkdown([n]), /照片 1 張/);
});

test("樣品的時間軸：日誌、待辦、記事排在一起，大小寫不分", () => {
  const x = ctx(), n = C.makeNote({ text: "量 #a012", date: "2026-12-20", time: "10:00", pics: ["abcdefgh01"] }, x);
  const done = C.edit(C.makeTodo({ text: "蒸鍍 #A012", date: "2026-12-01" }, x), { done: true, doneOn: "2026-12-20" }, x);
  const L = C.tagLine([n, done, C.makeTodo({ text: "#A0123" }, x), C.makeTodo({ text: "沒日期 #A012" }, x), C.makePage({ title: "盒 #A012", text: "", pics: ["abcdefgh02"] }, x)], "A012");
  assert.deepEqual(L.days.map((d) => [d.date, d.items.map((i) => i.t)]), [["2026-12-20", ["todo", "note"]]]);      // 做完的排在做完那天
  assert.deepEqual([L.name, L.notes, L.todos, L.open, L.someday.length, L.pages.length], ["A012", 1, 2, 1, 1, 1]);
  assert.deepEqual(L.pics.map((p) => p.id), ["abcdefgh01", "abcdefgh02"]);
});

test("每週回顧：星期一到星期日", () => {
  assert.deepEqual(C.weekOf("2036-03-16"), { from: "2036-03-10", to: "2036-03-16" });          // 星期日算前面那一週
  assert.deepEqual(C.weekOf("2036-03-10"), { from: "2036-03-10", to: "2036-03-16" });
  assert.deepEqual(C.weekOf("2036-01-01").from, "2035-12-31");
  const x = ctx(), t = (date) => C.makeTodo({ text: date, date }, x);
  const w = C.week([t("2036-03-01"), t("2036-03-11"), t("2036-03-12"), t("2036-03-17"), t("2036-03-23"), t("2036-03-24")], "2036-03-12", "2036-03-12");
  assert.deepEqual([w.late.map((i) => i.date), w.next.map((i) => i.date)], [["2036-03-01", "2036-03-11"], ["2036-03-17", "2036-03-23"]]);
});

test("每一版記得是從哪一版改來的", () => {
  const a = C.makeTodo({ text: "a" }, ctx()), b = C.edit(a, { text: "b" }, ctx({ now: T0 + 5 }));
  assert.equal(a.b, undefined);
  assert.equal(b.b, C.verOf(a));
  assert.equal(C.clean(C.remove(b, ctx({ now: T0 + 9 }))).b, C.verOf(b));
});

test("同一個標籤有好幾種寫法：顯示最常用的，可以一次改成一樣", () => {
  const x = ctx(), n = (text) => C.makeNote({ text, date: "2026-12-20" }, x);
  const items = [n("#a012 量到"), n("#A012 降溫，#A012 再一次"), n("#A012"), n("#A0123 不是"), C.makePage({ title: "#a012 盒", text: "x" }, x)];
  assert.deepEqual(C.tagForms(items, "a012"), [{ tag: "A012", n: 2 }, { tag: "a012", n: 2 }]);
  assert.deepEqual(C.allTags(items)[0], { tag: "A012", n: 4 });
  assert.equal(C.tagLine(items, "a012").name, "A012");
  const out = C.unifyTag(items, "A012", ctx({ now: T0 + 5 }));
  assert.deepEqual(out.map((i) => i.title || i.text), ["#A012 量到", "#A012 盒"]);
  assert.equal(C.allTags([]).length, 0);
});

test("每週回顧自己寫的兩段：存成同一頁，清空就拿掉", () => {
  const map = {}, W = "2036-03-10", put = (f, c) => { const p = C.planWrite(map, W, f, ctx(c)); if (p) map[p.id] = p; return p; };
  assert.equal(put({ now: " ", next: "" }), null);
  const p = put({ now: "量到超導\n#A012 很好", next: "量 #B034" });
  assert.equal(p.id, "week20360310");
  assert.equal(C.planWeek(p.id), W);
  assert.equal(C.planWeek("week20361340"), "");
  assert.deepEqual(C.planRead(p), { now: "量到超導\n#A012 很好", next: "量 #B034" });
  assert.deepEqual(C.week([p], "2036-03-12", "2036-03-12").plan, C.planRead(p));
  assert.equal(put({ now: "量到超導\n#A012 很好", next: "量 #B034" }), null);                  // 沒變就不存
  assert.equal(put({ now: "下週計畫", next: "" }, { now: T0 + 1 }).b, C.verOf(p));
  assert.ok(put({ now: "", next: "" }, { now: T0 + 2 }).x);
  const again = put({ now: "", next: "只有計畫" }, { now: T0 + 3 });
  assert.deepEqual(C.planRead(again), { now: "", next: "只有計畫" });
  assert.equal(again.c, p.c);                                                                   // 拿掉又寫回來：還是同一頁
  assert.deepEqual(C.planRead({ text: "使用者把標題刪了" }), { now: "使用者把標題刪了", next: "" });
});

test("兩版比較：不一樣的行、合在一起、選哪一版", () => {
  assert.deepEqual(C.diffLines("a\nb\nc", "a\nx\nc\nd").filter((d) => d.k === "same").map((d) => d.text), ["a", "c"]);
  assert.deepEqual(C.mergeText("note", "a\nb", "a\nc"), "a\nb\nc");
  assert.equal(C.mergeText("todo", "甲", "乙"), "甲 ／ 乙");
  const x = ctx(), now = C.makeNote({ text: "a\nb", date: "2026-12-20", pics: ["abcdefgh01"], caps: { abcdefgh01: "左" } }, x);
  const copy = C.clean(Object.assign({}, C.makeNote({ text: "a\nc（同時改的另一版）", date: "2026-12-21", pics: ["abcdefgh02"], caps: { abcdefgh02: "右" } }, x), { of: now.id }));
  const map = { [now.id]: now, [copy.id]: copy };
  assert.deepEqual(C.twins(map).map((p) => [p.now.id, p.copy.id]), [[now.id, copy.id]]);
  const y = ctx({ now: T0 + 9 });
  assert.deepEqual(C.settle(copy, now, "now", "", y).map((i) => [i.id, i.x]), [[copy.id, 1]]);
  const took = C.settle(copy, now, "copy", "", y);
  assert.deepEqual([took[0].id, took[0].text, took[0].date, took[0].pics, took[0].caps, took[0].of, took[1].x], [now.id, "a\nc", "2026-12-21", ["abcdefgh02"], { abcdefgh02: "右" }, undefined, 1]);
  const both = C.settle(copy, now, "both", "", y);
  assert.deepEqual([both.length, both[0].text, both[0].of], [1, "a\nc", undefined]);
  const one = C.settle(copy, now, "merge", "a\nb\nc", y);
  assert.deepEqual([one[0].text, one[0].pics, one[0].caps], ["a\nb\nc", ["abcdefgh01", "abcdefgh02"], { abcdefgh01: "左", abcdefgh02: "右" }]);
  assert.deepEqual(C.settle(copy, now, "merge", " ", ctx()).length, 2);                         // 有照片：沒有字也可以
  map[now.id] = C.remove(now, y);
  assert.equal(C.twins(map).length, 0);
});

test("簡報的順序：後來才寫的插在原本的位置附近", () => {
  const l = ["a", "b", "c", "d"].map((id) => ({ id }));
  assert.deepEqual(C.reorder(l, ["d", "a", "x", "a"]).map((n) => n.id), ["d", "a", "b", "c"]);
  assert.deepEqual(C.reorder(l, ["c", "b"]).map((n) => n.id), ["a", "c", "d", "b"]);
});

test("照片說明：找得到、拿掉照片就跟著拿掉", () => {
  const n = C.makeNote({ text: "", date: "2026-12-20", pics: ["abcdefgh01"], caps: { abcdefgh01: " 接點\n乾淨 ", zzzzzzzz01: "x" } }, ctx());
  assert.deepEqual(n.caps, { abcdefgh01: "接點 乾淨" });
  assert.equal(C.search([n], "接點").length, 1);
  assert.equal(C.edit(n, { text: "a", pics: [] }, ctx()).caps, undefined);
});

test("存成網頁檔：字都跳脫、沒有程式、不能連外", () => {
  const H = require("../docs/share.js");
  const evil = '<img src=x onerror=alert(1)>"\'&';
  const html = H.page({ title: evil, span: evil, made: evil, now: evil, next: "", done: [evil], late: [], days: [{ name: evil, notes: [{ when: evil, text: evil, pics: [{ data: "QUJD", cap: evil }, { data: '"><script>', cap: "" }] }] }] });
  assert.ok(html.startsWith("<!doctype html>"));
  assert.equal((html.match(/<img /g) || []).length, 1);                       // 只有那一張真的照片
  assert.ok(!/<script|<img src=x|https?:\/\//.test(html));
  assert.ok(html.includes("default-src 'none'; img-src data:"));
  assert.ok(html.includes('src="data:image/jpeg;base64,QUJD"'));
  assert.ok(!html.includes("下週計畫") && html.includes("這週重點") && !html.includes("還沒做的"));
});

test("樣品總覽：最近動過的在前，數字和最近的一句都對", () => {
  const T = "2036-03-12", at = Date.parse("2036-03-01T10:00:00"), x = ctx({ now: at }), n = (text, date, time, pics) => C.makeNote({ text, date, time, pics }, x);
  const items = [n("#A012 舊的", "2036-01-05", "09:00", ["abcdefgh01"]), n("#a012 新的\n第二行 #A012", "2036-03-10", "09:00"), n("#A012 只有這筆有照片", "2036-03-10", "08:00", ["abcdefgh02"]),
    C.makeTodo({ text: "#A012 逾期", date: "2036-03-02" }, x), C.edit(C.makeTodo({ text: "#B034 做完", date: "2036-03-11" }, x), { done: true, doneOn: "2036-03-11" }, x), n("#C1 先寫好以後的", "2036-05-01", "09:00")];
  const s = C.samples(items, T);
  assert.deepEqual(s.map((i) => [i.tag, i.last]), [["C1", T], ["B034", "2036-03-11"], ["A012", "2036-03-10"]]);
  assert.deepEqual([s[2].open, s[2].late, s[2].notes, s[2].pics, s[2].pic, s[2].text], [1, 1, 3, 2, "abcdefgh02", "#a012 新的"]);
  assert.deepEqual(C.samples([], T), []);
});

test("每週回顧：看得到上週寫的計畫", () => {
  const map = {}, p = C.planWrite(map, "2036-03-03", { now: "a", next: "量磁場" }, ctx());
  assert.equal(C.week([p], "2036-03-12", "2036-03-12").before, "量磁場");
  assert.equal(C.week([p], "2036-03-05", "2036-03-12").before, "");
});

test("樣品頁：每週回顧裡提到的另外放，不混在記事本裡", () => {
  const map = {}, a = C.planWrite(map, "2036-03-03", { now: "#A012 a", next: "" }, ctx()), b = C.planWrite(map, "2036-03-10", { now: "#A012 b", next: "" }, ctx());
  const L = C.tagLine([a, b, C.makePage({ title: "盒 #A012", text: "" }, ctx())], "A012");
  assert.deepEqual([L.pages.length, L.weeks.map((w) => w.id)], [1, ["week20360310", "week20360303"]]);
});

test("樣品結案：一頁固定編號的記事，兩台各自結案也只有一頁；不算進動過、不出現在記事本", () => {
  const n = C.makeNote({ text: "#A012 量完", date: "2026-12-20", time: "09:00" }, ctx()), t = C.makeTodo({ text: "寄 #a012" }, ctx());
  const a = C.closeWrite({}, "A012", " 接觸電阻太大，見 #B034 ", ctx()), b = C.closeWrite({}, "a012", "", ctx());
  assert.equal(a.id, b.id);
  assert.ok(C.isClose(a.id) && !C.isClose(n.id) && !C.isClose("week20360310"));
  const read = C.closeRead(a), items = [n, t, a], s = C.samples(items, ctx().today), one = s.find((x) => x.tag === "A012");
  assert.equal(read.text, "接觸電阻太大，見 #B034");
  assert.deepEqual([one.closed.text, one.last >= "2026-12-20", one.open, one.notes], [read.text, true, 1, 1]);
  assert.equal(s.find((x) => x.tag === "B034").closed, null);
  assert.equal(s.find((x) => x.tag === "B034").last, C.ymd(new Date(a.u)));        // 只在別人的結論裡提到的：也要有日子（以前是空的，整頁樣品打不開）
  assert.deepEqual(C.pages(items, ""), []);
  const L = C.tagLine(items, "a012");
  assert.deepEqual([L.closed.text, L.pages.length], [read.text, 0]);
  assert.equal(C.tagLine(items, "B034").pages.length, 1);                         // 別的樣品的結論提到它：看得到
  assert.ok(C.toMarkdown(items).includes("接觸電阻太大"));
  const map = { [a.id]: a };
  assert.equal(C.closeWrite(map, "A012", read.text, ctx()), null);                // 沒有變
  const again = C.closeWrite(map, "A012", "改了", Object.assign({}, ctx(), { today: "2037-01-01" }));
  assert.deepEqual([C.closeRead(again).date, C.closeRead(again).text], [read.date, "改了"]);   // 改結論不改結案的日子
  assert.equal(C.closeRead(C.remove(a, ctx())), null);
});

test("樣品排序：照編號時 A2 在 A10 前面；還沒做的多的在前", () => {
  const list = [{ tag: "A10", open: 0, late: 0, last: "3" }, { tag: "a2", open: 5, late: 0, last: "2" }, { tag: "B1", open: 1, late: 1, last: "1" }];
  const f = (how) => C.sortSamples(list, how).map((x) => x.tag);
  assert.deepEqual([f("recent"), f("name"), f("open")], [["A10", "a2", "B1"], ["a2", "A10", "B1"], ["B1", "a2", "A10"]]);
});

test("這一週七天：逾期的算在今天，做完的算在做完那天", () => {
  const c = ctx(), mk = (text, date, more) => Object.assign(C.makeTodo({ text, date }, c), more || {}), w = C.weekOf(c.today);
  const d = C.weekDays([mk("a", c.today), mk("b", C.addDays(c.today, -9)), mk("c", c.today, { done: 1, doneOn: w.from }), C.makeNote({ text: "x", date: w.from }, c), mk("d", "")], c.today, c.today);
  assert.equal(d.length, 7);
  const at = (x) => d.find((y) => y.date === x);
  assert.deepEqual([at(w.from).done, at(w.from).notes, at(c.today).open], [1, 1, 2]);
});

test("結案時的待辦：只動只寫這個編號的；重複的不再排下一次；預設留著", () => {
  const c = ctx(), a = C.makeTodo({ text: "量 #A012", date: c.today, rep: "w" }, c), b = C.makeTodo({ text: "寄 #a012 和 #B034" }, c), d = C.makeTodo({ text: "別的" }, c), e = Object.assign(C.makeTodo({ text: "#A012 做過" }, c), { done: true, doneOn: c.today });
  const got = C.closeTodos([a, b, d, e], "A012");
  assert.deepEqual([got.mine.map((x) => x.id), got.shared.map((x) => x.id)], [[a.id], [b.id]]);
  const [x] = C.endTodos(got.mine, "done", c);
  assert.deepEqual([x.done, x.doneOn, !!x.rep, x.text], [true, c.today, false, a.text]);
  assert.equal(C.endTodos(got.mine, "del", c)[0].x, 1);
});

test("待辦裡直接打時間：看得懂常見的說法；是內容的就不動", () => {
  const t = "2036-03-12";                                                            // 星期三
  const f = (x) => { const r = C.readTodo(x, t); return r && [r.text, r.date.slice(5), r.at, r.rep]; };
  const yes = { "明天下午3點 剪頭髮": ["剪頭髮", "03-13", "15:00", ""], "明天買牛奶": ["買牛奶", "03-13", "", ""], "後天早上10點20分 看醫生": ["看醫生", "03-14", "10:20", ""], "明晚8點看電影": ["看電影", "03-13", "20:00", ""],
    "明晚看電影": ["晚上看電影", "03-13", "", ""], "週三 聚餐": ["聚餐", "03-12", "", ""], "星期一開會": ["開會", "03-17", "", ""], "下週五交報告": ["交報告", "03-21", "", ""], "3/20 聚餐": ["聚餐", "03-20", "", ""], "12月31日跨年": ["跨年", "12-31", "", ""],
    "15:30 開會": ["開會", "03-12", "15:30", ""], "5點到6點開會": ["開會", "03-12", "17:00", ""], "三點半 開會": ["開會", "03-12", "15:30", ""], "中午12點吃飯": ["吃飯", "03-12", "12:00", ""], "每天早上8點 吃藥": ["吃藥", "03-12", "08:00", "day"], "每週一開會": ["開會", "03-17", "", "week"], "每月 繳房租": ["繳房租", "03-12", "", "month"], "今天 買菜": ["買菜", "03-12", "", ""] };
  Object.keys(yes).forEach((k) => assert.deepEqual(f(k), yes[k], k));
  ["買牛奶", "明天", "明天的投影片", "今天天氣好", "今晚看電影", "每天的紀錄", "1/2匙糖", "3點多到家", "下午茶", "13/45 x", "晚上12點 睡", "量 #A012", ""].forEach((k) => assert.equal(f(k), null, k));
  assert.equal(C.readTodo("1/3 看牙醫", "2036-12-24").date, "2037-01-03");              // 年底寫一月 → 明年
});

test("以前的今天：先找去年；這個月寫了幾天不管有沒有斷", () => {
  const c = ctx(), n = (date, text) => C.makeNote({ text, date }, c), t = c.today, y = C.addMonths(t, -12);
  assert.equal(C.lookBack([n(t, "今天")], t), null);
  assert.equal(C.lookBack([n(C.addDays(t, -7), "a")], t).say, "上週的今天");
  const got = C.lookBack([n(C.addDays(t, -7), "a"), n(y, "短"), n(y, "比較長的一筆")], t);
  assert.deepEqual([got.say, got.date, got.note.text], ["去年的今天", y, "比較長的一筆"]);
  assert.equal(C.daysWritten([n(t.slice(0, 8) + "01", "a"), n(t.slice(0, 8) + "01", "b"), n(t, "c"), n(y, "d")], t), 2);
});

test("用途只換字：三套都齊全，換了資料一樣；猜得出記實驗的人", () => {
  const V = require("../docs/words.js"), c = ctx();
  const keys = Object.keys(V.get("life")).sort(), raw = C.makeNote({ text: "x", kind: "meet" }, c);
  V.USES.forEach(([u]) => {
    const w = V.get(u);
    assert.deepEqual(Object.keys(w).sort(), keys, u);
    assert.deepEqual(Object.keys(w.kinds).sort(), ["exp", "idea", "lit", "meet"], u);
    C.setWords(w);
    assert.equal(C.kindName("meet"), w.kinds.meet);
    assert.equal(C.clean(JSON.parse(JSON.stringify(raw))).kind, "meet");
    assert.equal(new Set(C.KINDS.map((k) => k.name)).size, 5, u);                        // 名字不能重複，clean 靠它分
    assert.ok(C.templates([]).length >= 2, u);
    const taught = C.readTodo(w.smart, c.today);                                       // 教人打的例子自己要看得懂：日期和時間都要（v0.45.0 以前中間有空格的時間認不出來）
    assert.deepEqual([taught.date, taught.at, /點|下午|明天/.test(taught.text)], [C.addDays(c.today, 1), "15:00", false], u + "：" + w.smart);
    if (u !== "lab") assert.ok(!/樣品|組會|文獻|量測|A012|蒸鍍/.test(JSON.stringify(w)), u);
  });
  C.setWords(V.get("lab"));
  assert.deepEqual([V.guess([]), V.guess([C.makeTodo({ text: "買牛奶 #旅行" }, c)]), V.guess([C.makeTodo({ text: "量 #A012" }, c)]), V.guess([raw])], ["life", "life", "lab", "lab"]);
});

test("每月固定：月底不會跑掉、帳單一個月都不跳、其他的晚做就從下個月開始", () => {
  const at = (today, n) => ({ now: 1e12 + n * 1000, dev: "d", today });
  const run = (grp, day, start, days) => {                                             // 每次在 days[i] 打勾，回傳下一次排在哪天
    const m = {}; let it = C.makeTodo({ text: "x", date: C.monthDay(start, day), rep: "month", fix: { day, mon: start, grp } }, at("2036-01-01", 0));
    return days.map((d, i) => { m[it.id] = it; const got = C.toggleTodo(m, it.id, at(d, i + 1)); got.forEach((g) => { m[g.id] = g; }); it = got[1]; return it.date; });
  };
  assert.deepEqual(run("pay", 31, "2036-01", ["2036-01-31", "2036-02-29", "2036-03-31"]), ["2036-02-29", "2036-03-31", "2036-04-30"]);
  assert.deepEqual(run("pay", 5, "2036-01", ["2036-04-10", "2036-04-10"]), ["2036-02-05", "2036-03-05"]);            // 漏了三個月就是三筆
  assert.deepEqual(run("", 5, "2036-01", ["2036-04-10"]), ["2036-05-05"]);
  const c = at("2036-01-31", 9), old = C.makeTodo({ text: "舊的每月", date: "2036-01-31", rep: "month" }, c);
  assert.deepEqual(old.fix, { day: 31, mon: "2036-01" });
  const moved = C.edit(old, { date: "2036-02-03" }, at("2036-02-03", 10)), m = { [old.id]: moved };                      // 改到別天做：下一次還是照原本的日子
  assert.equal(C.toggleTodo(m, old.id, at("2036-02-03", 11))[1].date, "2036-02-29");
  assert.deepEqual(C.edit(C.makeTodo({ text: "a", date: "2036-01-31" }, c), { rep: "month" }, c).fix, { day: 31, mon: "2036-01" });
  assert.equal(C.edit(old, { rep: "" }, c).fix, undefined);
});

test("自動扣款：日子過了自己排下個月；兩台各自算只會有一筆；今天的不動", () => {
  const c = (dev, n) => ({ now: 2e12 + n, dev, today: "2036-04-06" });
  const mk = (day) => C.makeTodo({ text: "定期定額", date: C.monthDay("2036-02", day), rep: "month", fix: { day, mon: "2036-02", amt: 3000, auto: 1, grp: "inv" } }, { now: 1e12, dev: "a", today: "2036-02-01" });
  const one = mk(6), m1 = { [one.id]: one }, a = C.settleAuto([one], m1, c("a", 1)), b = C.settleAuto([one], m1, c("b", 5));
  assert.deepEqual(a.map((x) => [x.date, x.done, x.doneOn]), [["2036-02-06", true, "2036-02-06"], ["2036-03-06", true, "2036-03-06"], ["2036-04-06", false, ""]]);
  assert.deepEqual(a.map((x) => x.id), b.map((x) => x.id));
  C.merge(m1, a, 3e12); C.merge(m1, b, 3e12);
  assert.equal(C.live(m1).length, 3);
  assert.deepEqual(C.settleAuto(C.live(m1), m1, c("a", 9)), []);
  assert.deepEqual(C.settleAuto([C.edit(one, { fix: { day: 6, mon: "2036-02", grp: "inv" } }, c("a", 9))], m1, c("a", 10)), []);      // 不是自動扣款的不動
});

test("每月固定那一頁：這個月、還沒到的月份、上個月沒處理的", () => {
  const c = ctx(), F = (text, date, fix, done) => { const it = C.makeTodo({ text, date, rep: "month", fix }, c); return done ? C.edit(it, { done: true, doneOn: date }, c) : it; };
  const items = [F("房租", "2036-03-05", { day: 5, mon: "2036-03", amt: 12000, grp: "pay" }, true), F("房租", "2036-04-05", { day: 5, mon: "2036-04", amt: 12000, grp: "pay" }),
    F("保險", "2036-02-20", { day: 20, mon: "2036-02", amt: 900, grp: "pay" }), F("定期定額", "2036-03-31", { day: 31, mon: "2036-03", amt: 3000, grp: "inv" })];
  const v = (mon) => { const r = C.monthly(items, mon, "2036-03-12"); return [r.rows.map((x) => x.it.text + x.date.slice(5) + x.state), r.sum]; };
  const now = v("2036-03");
  assert.deepEqual(now[0], ["保險02-20late", "房租03-05done", "保險03-20plan", "定期定額03-31open"]);
  assert.deepEqual([now[1].pay, now[1].inv, now[1].left, now[1].open], [12900, 3000, 4800, 3]);
  assert.deepEqual(v("2036-04")[0], ["房租04-05open", "保險04-20plan", "定期定額04-30plan"]);
  assert.deepEqual(v("2036-02")[0], ["保險02-20late"]);
  assert.deepEqual([C.readAmt("12,000 元"), C.readAmt("１２００"), C.readAmt("NT$ 50"), C.readAmt("12.5"), C.readAmt("abc"), C.fmtAmt(1234567)], [12000, 1200, 50, 0, 0, "1,234,567"]);
  assert.deepEqual(["房租", "信用卡", "0050 定期定額", "倒垃圾"].map(C.guessGrp), ["pay", "pay", "inv", ""]);
  const r = C.readTodo("每月31號 繳卡費 4,500 元", "2036-02-10");
  assert.deepEqual([r.text, r.date, r.fix], ["繳卡費", "2036-02-29", { day: 31, mon: "2036-02", grp: "pay", amt: 4500 }]);
});

test("記事：步驟、表格、小標看得懂；存的就是一般的字", () => {
  const text = "# 開機\n1. 開水\n   等 5 分鐘\n2) 開氣\n\n| 條件 | 電流 |\n|---|---|\n| 薄 | 20 A |\n| 厚 |\n\n1.5 倍也不是步驟";
  const b = C.blocks(text);
  assert.deepEqual(b.map((x) => x.k), ["h", "steps", "table", "p"]);
  assert.deepEqual(b[1].items, ["開水\n等 5 分鐘", "開氣"]);
  assert.deepEqual([b[2].head, b[2].rows], [["條件", "電流"], [["薄", "20 A"], ["厚", ""]]]);
  const changed = C.putLines(text, b[2].from, b[2].to, C.tableText(["條件", "a|b"], [["薄", "1\n2"]]));
  assert.deepEqual(C.blocks(changed)[2].rows, [["薄", "1 2"]]);
  assert.deepEqual(C.blocks(changed)[2].head, ["條件", "a／b"]);
  assert.equal(C.blocks(changed)[3].text, "1.5 倍也不是步驟");
  const s = C.toSteps("說明\n\n- 甲\n乙\n\n丙", 5, 5);
  assert.equal(s.text, "說明\n\n1. 甲\n2. 乙\n\n丙");
  assert.equal(s.text.slice(s.from, s.to), "1. 甲\n2. 乙");
  assert.equal(C.toSteps(s.text, s.from, s.to).text, "說明\n\n甲\n乙\n\n丙");
  assert.equal(C.toSteps("", 0, 0).text, "1. ");
  assert.equal(C.fromTabs("a\tb\n1\t2\n"), "| a | b |\n| 1 | 2 |");
  assert.equal(C.fromTabs("一般的\n字\t"), "");
  assert.deepEqual(C.pageKinds({ text }), { sop: 2, par: 2, list: 0, did: 0 });
  assert.equal(C.plain("# 開機\n| a | b |\n|--|--|"), "開機\na　b");
  assert.equal(C.rowText(["條件", "電流", "備註"], ["薄", "20 A", ""]), "薄：電流 20 A");
});

test("網址：可以點、認得影片、裡面的 # 不是標籤", () => {
  const u = "https://youtu.be/abc?x=1#t=30";
  assert.deepEqual(C.tagSplit("看 #A012 " + u + "，好"), [{ text: "看 " }, { text: "#A012", tag: "A012" }, { text: " " }, { text: u, url: u }, { text: "，好" }]);
  assert.deepEqual(C.tagsOf(u + " #好"), ["好"]);
  assert.deepEqual(["https://www.youtube.com/watch?v=1", "https://m.youtube.com/shorts/1", "https://notyoutube.com/a", "https://example.com/a.mp4"].map((x) => C.linkInfo(x).video), [true, true, false, true]);
  assert.deepEqual(C.tagSplit("javascript:alert(1) ftp://a").filter((x) => x.url), []);
  const c = ctx(), l = C.links([C.makeNote({ text: "對焦教學：" + u + "\n沒有網址" }, c), C.makePage({ title: "x", text: "1. https://example.com/a" }, c)]);
  assert.deepEqual(l.map((x) => x.say).sort(), ["", "對焦教學"]);
});

test("附檔：找得到檔名、匯出寫得出來、合在一起時兩邊的都留、結案和每週回顧不會弄丟", () => {
  const ctx = { now: 5000, dev: "a", today: "2036-03-12" }, f1 = { id: "ffffffff0001", n: "對位說明.pdf", s: 10 }, f2 = { id: "ffffffff0002", n: "raw.csv", s: 20 };
  const n = C.makeNote({ text: "", files: [f1], date: "2036-03-12" }, ctx);
  assert.deepStrictEqual(n.files, [f1]);
  assert.ok(C.matches(n, "對位"));
  assert.ok(C.toMarkdown([n]).includes("附檔：對位說明.pdf"));
  assert.strictEqual(C.withFiles({ text: "量測", files: [f1, f2] }), "量測\n附檔：對位說明.pdf、raw.csv");
  assert.strictEqual(C.edit(n, { files: [] }, ctx), null, "只有檔案的一筆，檔案拿掉就空了");
  const page = C.makePage({ title: "SOP", text: "一", files: [f1] }, ctx), copy = Object.assign({}, page, { id: "copycopy0001", of: page.id, text: "二", files: [f2] });
  assert.deepStrictEqual(C.settle(copy, page, "merge", "一二", ctx)[0].files, [f1, f2]);
  assert.deepStrictEqual(C.settle(copy, page, "copy", "", ctx)[0].files, [f2]);
  assert.strictEqual(C.settle(Object.assign({}, copy, { files: undefined }), page, "copy", "", ctx)[0].files, undefined);
  const closed = C.closeWrite({}, "A012", "好", ctx), map = { [closed.id]: C.clean(Object.assign({}, closed, { files: [f1] })) };
  assert.deepStrictEqual(C.closeWrite(map, "A012", "更好", ctx).files, [f1]);
  assert.deepStrictEqual(Object.keys(C.filesUsed({ a: page, b: C.remove(n, ctx) })), [f1.id]);
});

test("參數表：看的時候排序、篩選，原本第幾列記得住", () => {
  const rows = [["a", "120 uC", "2036-01-10"], ["b", "", "2036-01-02"], ["c", "9.5 uC", "2035-12-30"], ["d", "1.2e3", ""], ["e", "−5", "2036-01-02"], ["f", "1,100", "x"]];
  const by = (k, down, q) => C.orderRows(rows, { by: k, down: !!down, q: q || "" }).map((i) => rows[i][0]).join("");
  assert.strictEqual(by(-1), "abcdef");
  assert.strictEqual(by(1), "ecafdb", "照數字、空的最後");
  assert.strictEqual(by(1, true), "dfaceb", "反過來空的還是最後");
  assert.strictEqual(by(2), "cbeafd", "日期照先後，一樣的照原本的順序");
  assert.strictEqual(by(-1, false, "UC 9"), "c", "每個字都要有、不分大小寫");
  assert.deepStrictEqual(C.orderRows(rows, { by: 0, down: true, q: "2036" }), [4, 1, 0]);
  assert.strictEqual(C.orderRows([["5 × 10^3"], ["40"]], { by: 0 })[0], 1);
});

test("全部的附檔：一個檔一列、最近的在前、檔名和那一筆的字都找得到；樣品頁有自己的", () => {
  const f = (id, n) => ({ id: "ffffffff000" + id, n: n, s: 10 }), at = (now) => ({ now: now, dev: "a", today: "2036-03-12" });
  const a = C.makeNote({ text: "#A012 對位", files: [f(1, "舊名字.pdf"), f(2, "曲線.csv")], date: "2036-03-01" }, at(1000));
  const b = C.makePage({ title: "手冊", text: "", files: [f(1, "新名字.pdf")] }, at(3000)), c = C.makeNote({ text: "#B034", files: [f(3, "b.png")], date: "2036-03-02" }, at(2000));
  const names = (l) => l.map((x) => x.f.n);
  const all = C.fileList([a, b, c]);
  assert.deepStrictEqual(names(all), ["新名字.pdf", "b.png", "曲線.csv"]);
  assert.deepStrictEqual([all[0].n, all[0].it.id], [2, b.id]);
  assert.deepStrictEqual(names(C.fileList([a, b, c], "A012 曲線")), ["曲線.csv"]);
  assert.deepStrictEqual(names(C.fileList([a, b, c], "舊名字")), ["新名字.pdf"], "附過的舊名字也找得到");
  assert.deepStrictEqual(names(C.tagLine([a, b, c], "a012").files), ["曲線.csv", "舊名字.pdf"]);
  assert.deepStrictEqual(C.fileList([]), []);
});

test("備份檔裡的附檔：只收真的有附在哪一筆的，名字照那一筆的；沒有也照樣匯入", () => {
  const n = C.makeNote({ text: "有附檔", files: [{ id: "ffffffff0001", n: "a.pdf", s: 3 }, { id: "ffffffff0002", n: "b.csv", s: 3 }], date: "2036-03-12" }, { now: 5000, dev: "a", today: "2036-03-12" });
  const make = (files) => JSON.stringify(Object.assign(C.exportData({ [n.id]: n }, {}), files === undefined ? {} : { files }));
  assert.deepEqual(C.parseImport(make({ ffffffff0001: "QUJD", ffffffff0002: 5, ffffffff0009: "QUJD", constructor: "QUJD", "../x": "QUJD" })).files, { ffffffff0001: { n: "a.pdf", data: "QUJD" } });
  assert.deepEqual(C.parseImport(make()).files, {});
  assert.equal(C.parseImport(make()).items.length, 1);
});

// ---------------------------------------------------------------- 自動整理（docs/tidy.js）：樣本全部是編的
const T = require("../docs/tidy.js");
const tidy = (s, o) => { const r = T.read(s, o); return [r.title, T.write(r.lines)]; };

test("自動整理：各種編號、補充、材料、參數", () => {
  assert.deepEqual(tidy("示範製程\n\n材料：\n- 藥水甲\n- 藥水乙 1:3\n\n步驟\n1. 旋塗 4000 rpm 60 s\n2.烤 180 °C 3 min\n   (不要超過)\n3) 曝光\n   a. 載入檔案\n4、顯影 60 s\n\n功率：50 W\n流量：40 sccm\n\n做完登記"),
    ["示範製程", "# 材料\n\n・藥水甲\n・藥水乙 1:3\n\n# 步驟\n\n1. 旋塗 4000 rpm 60 s\n2. 烤 180 °C 3 min\n   (不要超過)\n3. 曝光\n   ・載入檔案\n4. 顯影 60 s\n\n| 項目 | 數值 |\n| 功率 | 50 W |\n| 流量 | 40 sccm |\n\n做完登記"]);
  for (const s of ["Step 1: A\nStep 2: B", "步驟一 A\n步驟二 B", "第一步：A\n第二步：B", "① A\n② B", "（1）A\n（2）B", "１．A\n２．B", "一、A\n二、B", "Step 1\nA\nStep 2\nB"]) assert.equal(tidy(s, { keepTitle: true })[1], "1. A\n2. B", s);
  assert.equal(tidy("清洗 → 塗佈 → 烤")[1], "1. 清洗\n2. 塗佈\n3. 烤");
  assert.equal(tidy("一、清洗\n1. 甲\n2. 乙\n二、塗佈\n1. 4000 rpm")[1], "# 清洗\n\n1. 甲\n2. 乙\n\n# 塗佈\n\n1. 4000 rpm");
  assert.equal(tidy("1. a\n1.1 b\n2. c")[1], "1. a\n   ・b\n2. c");
  const two = T.read("1. a\n2. b\n\n1. c\n2. d\n\n3. e").lines;                       // 空一行又從 1 開始是另外一串；接著數的不是
  assert.equal(T.write(two), "1. a\n2. b\n\n1. c\n2. d\n3. e");
  assert.deepEqual(T.numbers(two), [1, 2, 1, 2, 3]);
  assert.equal(C.blocks(T.write(T.read(Array.from({ length: 1500 }, () => "- 量測一次").join("\n")).lines)).every((b) => b.k === "steps"), true);
});

test("自動整理：沒有編號的看字面猜，會標出來；一般的清單、文章不亂動", () => {
  const r = T.read("示範機台\nVent the chamber\nLoad the sample\nPump down\nCool 10 min");
  assert.equal(r.title, "示範機台");
  assert.deepEqual(T.count(r.lines), { s: 4, r: 0, h: 0, guess: 4 });
  assert.deepEqual(tidy("番茄湯\n材料\n番茄 2 顆\n作法\n番茄切塊\n小火慢慢來")[1], "# 材料\n\n番茄 2 顆\n\n# 作法\n\n1. 番茄切塊\n2. 小火慢慢來");
  for (const s of ["甲片名\n乙片名\n丙片名\n丁片名", "今天討論了結果，想再量一次。\n另外這週要換冰箱，記得先問。", "3.5 nm 的膜\n12:30 進腔\n2036-01-02 開會"]) assert.deepEqual(tidy(s), ["", s]);
  assert.equal(tidy("買菜\n- 牛奶\n- 蛋")[1], "・牛奶\n・蛋");
});

test("自動整理：表格、手動改、再整理一次不會變", () => {
  assert.equal(tidy("Run\tT\n1\t1.5\n2\t3.0")[1], "| Run | T |\n| 1 | 1.5 |\n| 2 | 3.0 |");
  const r = T.read("甲\n乙\n丙", { keepTitle: true }), one = T.change(r.lines, [0], "s"), all = T.change(one, T.mates(r.lines, 0), "s");
  assert.equal(T.write(one), "1. 甲\n\n乙\n丙");
  assert.equal(T.write(all), "1. 甲\n2. 乙\n3. 丙");
  assert.equal(T.write(T.change(all, [1], "x")), "1. 甲\n2. 丙");
  assert.equal(T.write(T.change(all, [1], "c")), "1. 甲\n   乙\n2. 丙");
  const kv = T.read("功率：50 W\n時間：30 s", { keepTitle: true }).lines;
  assert.equal(T.write(T.change(kv, [0, 1], "p")), "功率：50 W\n時間：30 s");
  const text = tidy("流程\n1. 甲\n   乙\n\n功率：50 W\n時間：30 s\n\n其他")[1];
  assert.equal(tidy(text, { keepTitle: true })[1], text);
});

test("自動整理：一個字都不能少", () => {
  const mark = ["1. ", "2) ", "- ", "Step 3: ", "一、", "", "    ", "| ", "a) ", "1.1 ", "# ", "① "], word = ["spin 4000", "烤 3 min", "功率：50 W", "材料", "12:30", "abc | def", "x\ty\tz", "作法：", "甲 → 乙 → 丙", ""];
  let sd = 7; const rnd = (k) => { sd = (sd * 1103515245 + 12345) & 0x7fffffff; return sd % k; };
  for (let i = 0; i < 3000; i++) {
    const s = Array.from({ length: 1 + rnd(8) }, () => mark[rnd(mark.length)] + word[rnd(word.length)]).join("\n"), out = tidy(s).join("\n");
    for (const w of ["spin", "烤", "功率", "材料", "abc", "def", "作法", "丙"]) assert.equal(out.split(w).length, s.split(w).length, JSON.stringify([s, out, w]));
  }
});

test("匯入的檔案：CSV、文字檔、檔名", () => {
  assert.deepEqual(T.fromFile("量測 0123456789abcdef0123456789abcdef.csv", '\ufeffa,b\n"1,000","x ""y"""\n'), [{ title: "量測", text: '| a | b |\n| 1,000 | x "y" |' }]);
  assert.deepEqual(T.fromFile("記事.txt", "一行"), [{ title: "記事", text: "一行", own: true }]);
  assert.deepEqual(T.fromFile("空的.md", "  \n"), []);
});

test("換順序：步驟連同補充一起搬，兩串還是兩串", () => {
  const L = T.read("1. a\n   補\n2. b\n3. c\n\n1. x\n2. y", { keepTitle: true }).lines, w = (l) => T.write(l);
  assert.equal(w(T.move(L, 0, 3)), "1. b\n2. a\n   補\n3. c\n\n1. x\n2. y");
  assert.equal(w(T.move(L, 3, 0)), "1. c\n2. a\n   補\n3. b\n\n1. x\n2. y");
  assert.equal(w(T.move(L, 5, 0)), "1. y\n2. a\n   補\n3. b\n\n1. c\n2. x");                    // 空一行的地方跟著位置
  assert.equal(T.move(L, 0, 0), L);
  assert.equal(T.move(L, 0, 2), L);                                                          // 放回原地
  assert.equal(T.span(L, 0), 2);
  for (let i = 0; i < L.length; i++) for (let to = 0; to <= L.length; to++) assert.deepEqual(T.move(L, i, to).map((l) => l.t).sort(), L.map((l) => l.t).sort());
});

/** 自己做一個 zip（Word 檔就是 zip）。how：8 壓縮、0 不壓縮。 */
function zip(files, how) {
  const z = require("node:zlib"), parts = [], dir = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), raw = Buffer.from(text), d = how ? z.deflateRawSync(raw) : raw, h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(how, 8); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(how, 10); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 8); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, e]);
}
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
test("Word 檔解得開；壞的、太大的不會卡住", { skip: typeof DecompressionStream === "undefined" }, async () => {
  for (const how of [0, 8]) assert.deepEqual(await T.unzip(ab(zip({ "a.xml": "不要的", "word/document.xml": "內容".repeat(500) }, how)), ["word/document.xml"]), { "word/document.xml": "內容".repeat(500) });
  await assert.rejects(T.unzip(ab(Buffer.from("不是 zip")), ["a"]));
  await assert.rejects(T.unzip(ab(zip({ a: "x".repeat(500000) }, 8)), ["a"], 100000), /太大/);           // 解開才發現很大（zip 炸彈）
  const cut = zip({ a: "x".repeat(5000) }, 8); cut.writeUInt32LE(0x7fffffff, cut.length - 6);
  await assert.rejects(T.unzip(ab(cut), ["a"]));
});
require("./paper.test.js");                                 // 文獻（讀 PDF、引用資料）：收更新和雲端跑這個檔時一起跑

test("一次記好幾件：時間寫前面、後面都認得，「每週一三五」是一項，看不懂的字一個都不少", () => {
  const T = "2036-03-12";                                     // 星期三
  const f = (x) => C.readDump(x, T).map((r) => [r.text, r.date, r.at, r.rep]);
  assert.deepEqual(f("看牙醫 週二 16:00"), [["看牙醫", "2036-03-18", "16:00", ""]]);
  assert.deepEqual(f("週二 16:00 看牙醫"), f("看牙醫 週二 16:00"), "寫前面、寫後面一樣");
  assert.deepEqual(f("交 報告 給 老師 明天 下午3點"), [["交 報告 給 老師", "2036-03-13", "15:00", ""]]);
  assert.deepEqual(C.readDump("每週一三五 7:00 運動", T).map((r) => [r.text, r.date, r.at, r.rep, r.wd]), [["運動", "2036-03-12", "07:00", "week", "135"]]);
  assert.deepEqual(f("運動 每週一、三、五 7:00"), f("每週一三五 7:00 運動"));
  assert.deepEqual(f("買牛奶\n\n  - 訂機票\n2. 回信\n☐ 換電池"), [["買牛奶", "", "", ""], ["訂機票", "", "", ""], ["回信", "", "", ""], ["換電池", "", "", ""]]);
  const rent = C.readDump("每月5號 繳房租 12,000 元", T)[0];
  assert.deepEqual([rent.text, rent.rep, rent.fix.day, rent.fix.amt], ["繳房租", "month", 5, 12000]);
  // 不該猜的：照原本的字留著，沒有日期
  for (const x of ["每週三天運動", "每週三天 運動", "每週一二次 打掃", "2.5 mm 的螺絲要買", "3.14 是圓周率", "看完第 3 章", "比較 A 和 B"]) assert.deepEqual(f(x), [[x, "", "", ""]], x);
  // 亂數：每一行至少一項、原本的字都還在 line 裡；沒有日期的 text 就是那一行
  let seed = 7; const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const bits = ["明天", "週五", "每天", "每週一三", "7:00", "下午3點", "3/20", "買", "菜", "報告", "的", "每月底", "、", "10", "回信", "晚上"];
  for (let i = 0; i < 3000; i++) {
    const line = Array.from({ length: 1 + rnd(6) }, () => bits[rnd(bits.length)]).join(rnd(3) ? " " : ""), got = C.readDump(line, T);
    assert.ok(got.length >= 1, line);
    got.forEach((r) => { assert.equal(r.line, line.trim()); assert.ok(r.text.trim(), line); assert.ok(!r.text.includes("※"), line); if (!r.date) assert.equal(r.text, line.trim()); });
  }
  assert.equal(C.readDump("x".repeat(200), T)[0].note, true);
  assert.equal(C.readDump(Array(100).fill("一件").join("\n"), T).length, 60);
  assert.deepEqual(C.readDump("", T), []);
});

test("同一天照時間排、釘在最上面的、每週重複的只搬這一次", () => {
  const T = "2036-03-12", map = {};                            // 星期三
  let k = 0; const ctx = () => ({ now: 1000 + ++k, dev: "a", today: T });
  const put = (f) => { const it = C.makeTodo(f, ctx()); map[it.id] = it; return it; };
  const apply = (l) => l.forEach((x) => { map[x.id] = x; });
  const live = () => Object.values(map).filter((x) => !x.x);
  const late = put({ text: "晚", date: T, at: "16:00" }), none = put({ text: "沒時間", date: T }), early = put({ text: "早", date: T, at: "07:00" });
  const day = () => C.dayTodos(live(), T, T);
  assert.deepEqual(day().open.map((x) => x.text), ["早", "晚", "沒時間"]);
  assert.deepEqual(C.todoBuckets(live(), T).today.map((x) => x.text), ["早", "晚", "沒時間"]);
  apply([C.edit(none, { top: T }, ctx())]);
  assert.deepEqual(C.topOf(day(), T).map((x) => x.text), ["沒時間"]);
  assert.deepEqual(C.topOf(C.dayTodos(live(), "2036-03-13", "2036-03-13"), "2036-03-13"), []);      // 隔天自己就沒有了
  apply(C.moveTodo(map, none.id, "2036-03-14", ctx()));
  assert.equal(C.topOf(day(), T).length, 0);                    // 搬走了就不在今天的最上面

  const gym = put({ text: "運動", date: T, at: "07:00", rep: "week" });
  const made = C.moveTodo(map, gym.id, "2036-03-14", ctx()); apply(made);
  assert.deepEqual(made.map((x) => [x.date, x.rep, x.at]), [["2036-03-14", "", "07:00"], ["2036-03-19", "week", "07:00"]]);
  apply(C.toggleTodo(map, gym.id, ctx()));                      // 搬過的那次做完：不會再多生一次
  assert.deepEqual(live().filter((x) => x.text === "運動").map((x) => [x.date, x.done]), [["2036-03-14", true], ["2036-03-19", false]]);
  assert.deepEqual(C.moveTodo(map, late.id, T, ctx()), []);
  assert.equal(C.moveTodo(map, made[1].id, "", ctx()).length, 0);      // 重複的不能變成沒日期
  assert.equal(C.moveTodo(map, late.id, "", ctx())[0].at, undefined);
  const again = C.moveTodo({ [gym.id]: gym }, gym.id, "2036-03-13", { now: 9e3, dev: "b", today: T });
  assert.equal(again[1].id, made[1].id, "兩台各自搬，下一次是同一筆");
  const rent = put({ text: "房租", date: "2036-03-15", rep: "month", fix: { day: 15, mon: "2036-03", amt: 9000 } }), r = C.moveTodo(map, rent.id, "2036-03-14", ctx());
  assert.deepEqual([r.length, r[0].rep, r[0].fix.day, r[0].fix.amt], [1, "month", 15, 9000]);
  const w = C.weekPlan(live().concat([C.makeTodo({ text: "上週的", date: "2036-03-05" }, ctx()), C.makeTodo({ text: "哪天都行" }, ctx())]), T, T, []);
  assert.equal(w.from, "2036-03-10");
  assert.deepEqual(w.days.map((d) => d.open.length), [0, 0, 2, 0, 1, 1, 0]);
  assert.deepEqual([w.late.map((x) => x.text), w.someday.map((x) => x.text)], [["上週的"], ["哪天都行"]]);
});

test("每週好幾天、每兩週：下一次、搬這一次、跳過、預先看得到，看不懂的不猜", () => {
  const T = "2036-03-12";                                     // 星期三
  const say = (x) => { const r = C.readTodo(x, T); return r && [r.text, r.date.slice(5), r.at, C.repText(r)]; };
  assert.deepEqual(say("每週一三五 運動"), ["運動", "03-12", "", "每週一、三、五"]);      // v0.42.0 以前會變成每週一的「三五 運動」
  assert.deepEqual(say("每週一到五 7:00 起床"), ["起床", "03-12", "07:00", "每週一到五"]);
  assert.deepEqual(say("隔週五 補液氮"), ["補液氮", "03-14", "", "每兩週五"]);
  assert.deepEqual(say("每兩週一三 量測"), ["量測", "03-12", "", "每兩週一、三"]);
  assert.deepEqual(say("每週二 14:00 組會"), ["組會", "03-18", "14:00", "每週"]);
  for (const x of ["每週三天運動", "每週一二次 打掃", "每週末 洗車", "每週的報告", "每週一的會議紀錄", "隔壁的人", "每隔一天 澆花", "每週天氣報告"]) assert.equal(C.readTodo(x, T), null, x);

  let k = 0; const ctx = (today) => ({ now: 1000 + ++k, dev: "a", today: today || T });
  const run = (f, days) => {                                   // 一直做完，看排到哪幾天
    const map = {}, it = C.makeTodo(f, ctx()), out = []; map[it.id] = it;
    let cur = it;
    for (let i = 0; i < days; i++) { const l = C.toggleTodo(map, cur.id, ctx(cur.date)); l.forEach((x) => { map[x.id] = x; }); cur = l[1]; out.push(cur.date.slice(5)); }
    return out;
  };
  assert.deepEqual(run({ text: "運動", date: T, rep: "week", wd: "135" }, 4), ["03-14", "03-17", "03-19", "03-21"]);
  assert.deepEqual(run({ text: "液氮", date: T, rep: "week", ev: 2 }, 3), ["03-26", "04-09", "04-23"]);
  assert.deepEqual(run({ text: "量測", date: T, rep: "week", ev: 2, wd: "13" }, 4), ["03-24", "03-26", "04-07", "04-09"]);
  assert.deepEqual(run({ text: "一般", date: T, rep: "week" }, 2), ["03-19", "03-26"]);

  const gym = C.makeTodo({ text: "運動", date: T, rep: "week", wd: "135", at: "07:00" }, ctx()), map = { [gym.id]: gym };
  const moved = C.moveTodo(map, gym.id, "2036-03-13", ctx());
  assert.deepEqual(moved.map((x) => [x.date.slice(5), x.rep, x.wd]), [["03-13", "", undefined], ["03-14", "week", "135"]]);
  const skip = C.skipTodo(map, gym.id, ctx());
  assert.deepEqual([skip.length, skip[0].id === gym.id, skip[0].date, skip[0].done, skip[0].wd], [1, true, "2036-03-14", false, "135"]);
  const lateSkip = C.skipTodo(map, gym.id, ctx("2036-04-02"));  // 三週沒打開：跳到今天之後的下一次，不會補一堆
  assert.equal(lateSkip[0].date, "2036-04-04");
  const rent = C.makeTodo({ text: "房租", date: "2036-03-15", rep: "month", fix: { day: 15, mon: "2036-03", grp: "pay" } }, ctx());
  assert.deepEqual(C.skipTodo({ [rent.id]: rent }, rent.id, ctx()).map((x) => [x.date, x.fix.mon]), [["2036-04-15", "2036-04"]]);
  assert.deepEqual(C.skipTodo({ a: C.makeTodo({ text: "一次的", date: T }, ctx()) }, "a", ctx()), []);

  assert.deepEqual(C.comingDates(gym, "2036-03-10", "2036-03-23").map((d) => d.slice(5)), ["03-14", "03-17", "03-19", "03-21"]);
  assert.deepEqual(C.comingDates(C.makeTodo({ text: "每天", date: T, rep: "day" }, ctx()), T, "2036-03-20"), []);
  // 亂數：預先列的和真的一次一次做完排出來的一樣
  let seed = 5; const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let i = 0; i < 300; i++) {
    const f = { text: "x", date: C.addDays(T, rnd(9)), rep: "week", wd: Array.from({ length: rnd(5) }, () => 1 + rnd(7)).join(""), ev: rnd(2) ? 2 : undefined };
    const it = C.makeTodo(f, ctx()), want = run(f, 5), got = C.comingDates(it, it.date, C.addDays(it.date, 200)).slice(0, 5).map((d) => d.slice(5));
    assert.deepEqual(got, want, JSON.stringify(f));
  }
});

test("步驟裡寫的時間（點一下就倒數，v0.46.0）：認得的、不該認的", () => {
  const yes = { "烤 180 °C 90 s": [90], "旋塗 4000 rpm 60 s，烤 180 °C 5 分鐘": [60, 300], "泡丙酮 1 小時 30 分鐘": [5400], "抽真空 1 h 30 min": [5400], "等半小時": [1800], "靜置一個半小時": [5400],
    "超音波 1 分 30 秒": [90], "烤 1 分半": [90], "靜置 5–10 分鐘": [300], "泡二十五分鐘": [1500], "放三四分鐘": [180], "煮 5 分，關火": [300], "曝光 6.5 s": [7], "Bake 2 min at 120 C": [120], "Wait 10 Minutes": [600],
    "吹乾 10 秒鐘後翻面": [10], "蒸 15 分鐘後再燜 5 分鐘": [900, 300], "烤 60 s，再烤 60 s": [60], "降溫 12 hr": [43200] };
  Object.keys(yes).forEach((k) => assert.deepEqual(C.stepTimes(k), yes[k], k));
  ["每 5 分鐘攪拌一次", "每隔 30 秒看一次", "第 3 分鐘加水", "下午 3 點 30 分到", "3時30分 開會", "升溫 5 °C/min", "10 度/分鐘", "速率 0.1 nm/s", "流量 200 sccm", "電感 10 H", "電導 5 S", "脈衝 100 ms", "厚 90 nm", "溫度 4.2 K",
    "三分之一杯水", "切成 4 分之 1", "樣品 A5 min", "等 2 秒", "放 30 小時", "加 5 分量的糖", "", "開冷卻水", "13:30 開始"].forEach((k) => assert.deepEqual(C.stepTimes(k), [], k));
  assert.deepEqual([5, 90, 3600, 5405, 86400, -3].map(C.clock), ["0:05", "1:30", "1:00:00", "1:30:05", "24:00:00", "0:00"]);
});

test("交給 iPhone 計時器的網址：不管傳什麼進去，出去的只有數字（v0.47.0）", () => {
  assert.equal(C.ringUrl(90), "shortcuts://run-shortcut?name=Daybook&input=text&text=90");
  const secs = (x) => /^shortcuts:\/\/run-shortcut\?name=Daybook&input=text&text=(\d{1,5})$/.exec(C.ringUrl(x));
  [[89.6, 90], [0.2, 1], [0, 1], [-5, 1], ["45", 45], [1e9, 86399], [NaN, 1], [undefined, 1], [null, 1], ["烤 90 s", 1], ["90&text=樣品", 1], [{ text: "樣品" }, 1], [[7, 8], 1], [Infinity, 86399]]
    .forEach(([x, want]) => { const m = secs(x); assert.ok(m, String(x)); assert.equal(+m[1], want, String(x)); });
});

test("可以勾的清單：認得、勾一項只動那一行、別台改過就不動（v0.49.0）", () => {
  const T = "# 打包\n[ ] 護照\n- [x] 充電線\n  兩條\n☐ 眼罩\n\n一般的字 [ ] 不是\n1. 步驟\n\n[ ] 另一串", b = C.blocks(T);
  assert.deepEqual(b.map((x) => x.k), ["h", "checks", "p", "steps", "checks"]);
  assert.deepEqual(b[1].items, [{ t: "護照", on: false, line: 1 }, { t: "充電線\n兩條", on: true, line: 2 }, { t: "眼罩", on: false, line: 4 }]);
  assert.equal(C.setCheck(T, 1, true, "護照"), T.replace("[ ] 護照", "[x] 護照"));
  assert.equal(C.setCheck(T, 2, false, "充電線"), T.replace("- [x] 充電線", "- [ ] 充電線"));
  assert.equal(C.setCheck(T, 4, true), T.replace("☐ 眼罩", "☑ 眼罩"));
  assert.equal(C.setCheck(T, 1, true, "錢包"), null);
  [0, 3, 6, 7, 99].forEach((i) => assert.equal(C.setCheck(T, i, true), null, String(i)));
  assert.equal(C.setCheck("[ ] 看 [ ] 這個", 0, true), "[x] 看 [ ] 這個");
  assert.equal(C.addCheck(T, b[1], " 牙刷\n牙膏 "), T.replace("☐ 眼罩", "☐ 眼罩\n[ ] 牙刷 牙膏"));
  assert.equal(C.addCheck("", null, "牛奶"), "[ ] 牛奶");
  assert.equal(C.addCheck("寫一點字", null, "牛奶"), "寫一點字\n\n[ ] 牛奶");
  assert.equal(C.clearChecks("[x] a\n- [X] b [x]\n☑ c\n\n[x] d", { from: 0, to: 2 }), "[ ] a\n- [ ] b [x]\n☐ c\n\n[x] d");
  assert.deepEqual(C.pageKinds({ text: T }), { sop: 1, par: 0, list: 4, did: 1 });
  assert.equal(C.plain("[x] 充電線\n- [ ] 護照"), "✓ 充電線\n護照");
  // 不該當成清單的
  ["[1] 參考文獻", "[abc] 說明", "[ ]沒有空格", "[ ] ", "[x]", "看 [ ] 這裡", "[V] 電壓", "- 一般項目", "    [ ] 縮很多"].forEach((x) => assert.ok(!C.blocks(x).some((y) => y.k === "checks"), x));
});

test("步驟、清單、一般的字互相換：字不能少（v0.49.0）", () => {
  const go = (s, as) => C.toSteps(s, 0, s.length, as).text;
  assert.equal(go("護照\n充電線", "check"), "[ ] 護照\n[ ] 充電線");
  assert.equal(go("[ ] 護照\n[x] 充電線", "check"), "護照\n充電線");
  assert.equal(go("1. 護照\n- 充電線", "check"), "[ ] 護照\n[ ] 充電線");
  assert.equal(go("[ ] 護照\n[x] 充電線"), "1. 護照\n2. 充電線");
  assert.equal(go("[x] 護照\n充電線", "check"), "[x] 護照\n[ ] 充電線");
  assert.deepEqual(C.toSteps("", 0, 0, "check"), { text: "[ ] ", from: 4, to: 4 });
});

test("在「今天」倒數的行程：最近的三個，今天也算，過了就不見（v0.49.0）", () => {
  const at = (d) => new Date(2036, 2, d, 12).getTime(), ev = (i, date, more) => C.clean(Object.assign({ id: "aaaaaaaa00" + i, t: "event", u: at(1), c: at(2), by: "x", text: "事 " + i, date, cd: 1 }, more));
  const all = [ev(1, "2036-03-22"), ev(2, "2036-06-20"), ev(3, "2036-03-12", { at: "10:00" }), ev(4, "2036-03-11"), ev(5, "2036-03-13"), ev(6, "2036-03-14", { cd: 0 })], see = (l) => C.countdowns(l, "2036-03-12").map((r) => [r.it.text, r.date, r.left, +r.part.toFixed(2)]);
  assert.deepEqual(see(all), [["事 3", "2036-03-12", 0, 1], ["事 5", "2036-03-13", 1, .91], ["事 1", "2036-03-22", 10, .5]]);
  assert.deepEqual(see([ev(7, "2036-03-05", { rep: "week" })]), [["事 7", "2036-03-12", 0, 1]]);
  assert.deepEqual(see([ev(8, "2036-01-20", { rep: "month", c: at(1) })]), [["事 8", "2036-03-20", 8, .58]]);
  assert.deepEqual(see([ev(9, "2036-03-05", { rep: "week", till: "2036-03-11" })]), []);
  const one = C.changeEvent({ aaaaaaaa007: ev(7, "2036-03-05", { id: "aaaaaaaa007", rep: "week" }) }, "aaaaaaaa007", "2036-03-19", "one", { at: "09:00" }, { now: at(12), by: "x", today: "2036-03-12" });
  assert.equal(one[1].cd, 1, "只改一次，倒數照舊");
});

test("待辦也能倒數：和行程一起算最近的三個，做完、沒排日期、過了的不算；重複的下一次接著倒數（v0.50.0）", () => {
  const at = (d) => new Date(2036, 2, d, 12).getTime(), ctx = { now: at(12), by: "x", today: "2036-03-12" };
  const td = (i, date, more) => C.clean(Object.assign({ id: "bbbbbbbb00" + i, t: "todo", u: at(1), c: at(2), by: "x", text: "事 " + i, date, cd: 1 }, more)), see = (l) => C.countdowns(l, "2036-03-12").map((r) => [r.it.text, r.left, +r.part.toFixed(2)]);
  const ev = C.clean({ id: "aaaaaaaa001", t: "event", u: at(1), c: at(2), by: "x", text: "行程", date: "2036-03-17", cd: 1 });
  assert.deepEqual(see([td(1, "2036-03-22"), ev, td(2, "2036-03-12"), td(3, "2036-03-11"), td(4, "2036-03-13", { done: true }), td(5, ""), td(6, "2036-03-14", { cd: 0 })]), [["事 2", 0, 1], ["行程", 5, .67], ["事 1", 10, .5]]);
  // 每週重複的只搬這一次：下一次也已經排好了，只倒數搬走的這一次；做完了換下一次
  const it = td(7, "2036-03-13", { rep: "week" }), moved = C.moveTodo({ [it.id]: it }, it.id, "2036-03-15", ctx);
  assert.deepEqual(moved.map((x) => [x.date, x.cd]), [["2036-03-15", 1], ["2036-03-20", 1]]);
  assert.deepEqual(see(moved), [["事 7", 3, .77]]);
  assert.deepEqual(see([C.edit(moved[0], { done: true }, ctx), moved[1]]).map((x) => x.slice(0, 2)), [["事 7", 8]]);
  assert.equal(C.edit(td(8, "2036-03-22"), { date: "" }, ctx).cd, undefined, "日期拿掉就沒得倒數");
});

test("放進手機行事曆的網址：出去的只有日期和幾點開始，不像的就沒有網址（v0.48.0）", () => {
  const url = C.calUrl("2036-03-12", "09:30");
  assert.equal(url, "shortcuts://run-shortcut?name=Daybook%20%E8%A1%8C%E7%A8%8B&input=text&text=2036-03-12%2009%3A30%3A00");
  const q = new URL(url).searchParams;
  assert.deepEqual([...q.keys()], ["name", "input", "text"]);
  assert.deepEqual([q.get("name"), q.get("text")], [C.CAL_NAME, "2036-03-12 09:30:00"]);
  [["2036-03-12", ""], ["", "09:30"], ["2036-02-30", "09:30"], ["2036-03-12", "25:00"], ["2036-03-12 看牙醫", "09:30"], ["2036-03-12", "09:30 看牙醫"], ["2036-03-12&text=看牙醫", "09:30"], [null, undefined], [{ toString: () => "2036-03-12" }, "09:30"], [["2036-03-12"], "09:30"]]
    .forEach(([d, t]) => assert.equal(C.calUrl(d, t), "", String(d) + "｜" + t));
});

test("打「10:00-12:00 上課」：認得幾點到幾點，不像時間的不動（v0.46.0）", () => {
  const T = "2036-03-12", see = (s) => { const g = C.readTodo(s, T); return g && [g.text, g.date.slice(5), g.at, g.end || "", g.rep]; };
  const yes = { "10:00-12:00 上課": ["上課", "03-12", "10:00", "12:00", ""], "每週四 10:00-12:00 上課": ["上課", "03-13", "10:00", "12:00", "week"], "明天 14:00~15:30 開會": ["開會", "03-13", "14:00", "15:30", ""],
    "明天下午 2 點到 4 點 開會": ["開會", "03-13", "14:00", "16:00", ""], "週五 9:00 到 10:30 組會": ["組會", "03-14", "09:00", "10:30", ""], "3/20 13:00–17:00 量測": ["量測", "03-20", "13:00", "17:00", ""],
    "上午 9 點到 12 點 值班": ["值班", "03-12", "09:00", "12:00", ""], "10 點到 3 點 顧攤": ["顧攤", "03-12", "10:00", "15:00", ""], "3 點到 5 點 游泳": ["游泳", "03-12", "15:00", "17:00", ""], "下午 2-4 點 開會": ["開會", "03-12", "14:00", "16:00", ""],
    "明天早上 9 點到下午 5 點 出差": ["出差", "03-13", "09:00", "17:00", ""], "週三 2-4點半 開會": ["開會", "03-12", "14:00", "16:30", ""], "12-1 點 吃飯": ["吃飯", "03-12", "12:00", "13:00", ""],
    "明天 22:00-02:00 值班": ["值班（到 02:00）", "03-13", "22:00", "", ""], "明天 2-3 點左右 開會": ["2-3 點左右 開會", "03-13", "", "", ""] };
  Object.keys(yes).forEach((s) => assert.deepEqual(see(s), yes[s], s));
  ["2-3 點建議", "2-3 點建議 整理", "10:00 到學校", "9 點到 10 點之間 打電話", "10:00-", "10:00-12:00", "22:00-02:00", "3 到 5 個人 幫忙", "10:00-12:00的課", "1-2 月 出國"].forEach((s) => assert.equal(C.readTodo(s, T), null, s));
  // 待辦沒有「到幾點」的格子：寫在字後面，不會不見
  assert.deepEqual(C.readTodoOn("10:00-12:00 上課", T, "2036-03-20"), { text: "上課（到 12:00）", date: "2036-03-20", at: "10:00", rep: "" });
  const row = C.readDump("看牙醫 週二 16:00-17:00", T)[0];
  assert.deepEqual([row.text, row.date, row.at, row.end, C.endText(row)], ["看牙醫", "2036-03-18", "16:00", "17:00", "看牙醫（到 17:00）"]);
  assert.deepEqual(C.readEvent("13:00-15:00 量測", T, { date: "2036-03-20", at: "", end: "" }), { text: "量測", date: "2036-03-20", at: "13:00", end: "15:00" });
  assert.deepEqual([C.addMin("10:00", 90), C.addMin("23:30", 60), C.addMin("00:10", -20)], ["11:30", "23:59", "00:00"]);
});

test("行程到幾點：只改一次、搬一天都跟著；還沒結束的還在「接下來」（v0.46.0）", () => {
  const ctx = { now: 5000, dev: "m-1", today: "2036-03-12" }, it = C.makeEvent({ text: "量測", date: "2036-03-13", at: "13:00", end: "17:00", rep: "week" }, ctx), map = { [it.id]: it };
  const one = C.changeEvent(map, it.id, "2036-03-20", "one", { date: "2036-03-21" }, ctx), on = C.changeEvent(map, it.id, "2036-03-20", "on", { at: "14:00", end: "18:00" }, ctx);
  assert.deepEqual([one[1].date, one[1].at, one[1].end, one[1].rep], ["2036-03-21", "13:00", "17:00", undefined]);
  assert.deepEqual([on[1].at, on[1].end, on[1].rep, on[0].end, on[0].till], ["14:00", "18:00", "week", "17:00", "2036-03-19"]);
  assert.equal(C.edit(it, { at: "17:30" }, ctx).end, undefined, "開始改到結束後面：結束就不算");
  assert.deepEqual(C.upcoming([it], [], "2036-03-13", "15:00", 1, 5).map((x) => x.text), ["量測"]);
  assert.deepEqual(C.upcoming([it], [], "2036-03-13", "17:01", 1, 5), []);
  assert.deepEqual(C.glance(C.dayTimes([it], [], "2036-03-13", ""), "15:00").on.end, "17:00");
});

test("更多平常會打的說法：幾天後、下下週、月底、週五前、幾分鐘後、3pm；說不準的不猜（v0.46.0）", () => {
  const T = "2036-03-12", see = (s) => { const g = C.readTodo(s, T, "15:20"); return g && [g.text, g.date.slice(2), g.at + (g.end ? "-" + g.end : ""), g.rep + (g.wd || "")].join(" | "); };      // 星期三
  const yes = { "明早 9 點 開會": "開會 | 36-03-13 | 09:00 | ", "明早 交報告": "早上交報告 | 36-03-13 |  | ", "1 月 5 日 14:00 口試": "口試 | 37-01-05 | 14:00 | ", "下下週一 開會": "開會 | 36-03-24 |  | ",
    "下個月 5 號 交報告": "交報告 | 36-04-05 |  | ", "這個月 20 號 交報告": "交報告 | 36-03-20 |  | ", "月底 交報告": "交報告 | 36-03-31 |  | ", "下個月底 交報告": "交報告 | 36-04-30 |  | ",
    "明年 1/5 出國": "出國 | 37-01-05 |  | ", "2037/1/5 出國": "出國 | 37-01-05 |  | ", "2037-01-05 出國": "出國 | 37-01-05 |  | ", "2037年1月5日出國": "出國 | 37-01-05 |  | ",
    "三天後 換水": "換水 | 36-03-15 |  | ", "3 天後 換水": "換水 | 36-03-15 |  | ", "兩週後 回診": "回診 | 36-03-26 |  | ", "一個月後 回診": "回診 | 36-04-12 |  | ", "十天後 看結果": "看結果 | 36-03-22 |  | ",
    "30 分鐘後 關火": "關火 | 36-03-12 | 15:50 | ", "半小時後 關火": "關火 | 36-03-12 | 15:50 | ", "一個半小時後 關烤箱": "關烤箱 | 36-03-12 | 16:50 | ", "1 小時 30 分鐘後 拿出來": "拿出來 | 36-03-12 | 16:50 | ", "12 小時後 換藥": "換藥 | 36-03-13 | 03:20 | ",
    "每天 8:00、20:00 吃藥": "8:00、20:00 吃藥 | 36-03-12 |  | day", "每週一到週五 9:00 上班": "上班 | 36-03-12 | 09:00 | week12345", "每週一、週三 運動": "運動 | 36-03-12 |  | week13", "平日 9:00 上班": "上班 | 36-03-12 | 09:00 | week12345",
    "週五前 交報告": "交報告（週五前） | 36-03-14 |  | ", "週五前交報告": "交報告（週五前） | 36-03-14 |  | ", "3/20 前 交報告": "交報告（3/20前） | 36-03-20 |  | ", "月底以前 交報告": "交報告（月底前） | 36-03-31 |  | ", "週五前往台北": "前往台北 | 36-03-14 |  | ",
    "3/20（四） 交報告": "交報告 | 36-03-20 |  | ", "3/20(星期四)14:00-16:00 演講": "演講 | 36-03-20 | 14:00-16:00 | ", "9am 開會": "開會 | 36-03-12 | 09:00 | ", "明天 3pm-5pm 開會": "開會 | 36-03-13 | 15:00-17:00 | ", "明天 9 點前 交件": "9 點前 交件 | 36-03-13 |  | " };
  Object.keys(yes).forEach((s) => assert.equal(see(s), yes[s], s));
  ["週末 大掃除", "5 號電池 買", "3 號 樣品 照相", "這個月 5 號 交報告", "下個月 31 號 交報告", "以後 再說", "之後 再整理", "週一到週五 9:00 上班", "週二、週四 上課", "明天、後天 出差", "3/20 - 3/22 出差", "平日 比較便宜", "每個月第一個週一 開會",
    "三天的行程", "三天後的事", "30 分鐘 運動", "每 30 分鐘後 看一次", "2036 年的計畫", "2036/13/45 x", "這週很忙", "月底的報告", "今早很冷"].forEach((s) => assert.equal(C.readTodo(s, T, "15:20"), null, s));
  assert.equal(C.readTodo("30 分鐘後 關火", T), null, "不知道現在幾點就不猜");
  // 在別天的頁面打「30 分鐘後」：還是今天；「3 天後」從今天算
  assert.deepEqual(C.readTodoOn("30 分鐘後 關火", T, "2036-03-20", "15:20"), { text: "關火", date: T, at: "15:50", rep: "" });
  assert.equal(C.readTodoOn("3 天後 換水", T, "2036-03-20", "15:20").date, "2036-03-15");
  assert.deepEqual(C.readDump("關火 30 分鐘後\n交報告 週五前", T, "15:20").map((r) => [r.text, r.date.slice(5), r.at]), [["關火", "03-12", "15:50"], ["交報告（週五前）", "03-14", ""]]);
});

test("清單改一項、刪一項：勾過沒有、縮排的補充都留著；別台剛改過就不動（v0.52.0）", () => {
  const t = "打包\n[ ] 護照\n- [x] 充電線  \n  黑色的那條\n☐ 外套\n之後";
  assert.equal(C.fixCheck(t, 2, " 充電線 兩條 ", "充電線"), "打包\n[ ] 護照\n- [x] 充電線 兩條\n  黑色的那條\n☐ 外套\n之後");
  assert.equal(C.fixCheck(t, 2, "", "充電線"), "打包\n[ ] 護照\n☐ 外套\n之後", "補充跟著一起拿掉");
  assert.equal(C.fixCheck(t, 4, "[ ] 雨衣", "外套"), t.replace("外套", "[ ] 雨衣"));
  assert.equal(C.fixCheck(t, 1, "", "護照"), t.replace("[ ] 護照\n", ""));
  assert.deepEqual([C.fixCheck(t, 1, "x", "外套"), C.fixCheck(t, 0, "x", "打包"), C.fixCheck(t, 99, "x", "護照"), C.fixCheck("", 0, "", "")], [null, null, null, null]);
});

test("一次填好幾天：就是「每天」或「每週一到五」到哪天為止，沒有新的欄位（v0.56.0）", () => {
  const f = (a, b, w) => { const r = C.spanRep(a, b, w); return [r.date, r.rep, r.wd, r.till].join(" "); };
  assert.equal(f("2036-03-17", "2036-03-23", false), "2036-03-17 day  2036-03-23");
  assert.equal(f("2036-03-17", "2036-03-23", true), "2036-03-17 week 12345 2036-03-21");
  assert.equal(f("2036-03-15", "2036-03-18", true), "2036-03-17 week 12345 2036-03-18", "頭是六、日：往裡面縮");
  assert.equal(f("2036-03-14", "2036-03-16", true), "2036-03-14   ", "只剩一天平日：不重複");
  assert.equal(f("2036-03-15", "2036-03-16", true), "2036-03-15 day  2036-03-16", "整段都是六、日：就照選的");
  assert.equal(f("2036-03-17", "", false) + f("2036-03-17", "2036-03-10", true), "2036-03-17   2036-03-17   ");
  const ctx = { now: 1, dev: "d", today: "2036-03-12" }, r = C.spanRep("2036-03-14", "2036-03-18", true), it = C.makeEvent({ text: "量測", at: "14:00", end: "17:30", date: r.date, rep: r.rep, wd: r.wd, till: r.till }, ctx);
  assert.deepEqual(C.eventDays(it, "2036-03-01", "2036-04-30"), ["2036-03-14", "2036-03-17", "2036-03-18"]);
  assert.equal(it.till, "2036-03-18");
});

test("最前面寫了好幾天；說不準的不猜（v0.56.0）", () => {
  const T = "2036-03-12", f = (s) => { const r = C.readSpan(s, T); return r && [r.date.slice(2), r.to.slice(2), r.rest].join(" | "); };      // 星期三
  const yes = { "3/20-3/22 出差": "36-03-20 | 36-03-22 | 出差", "3/20 - 3/22 出差": "36-03-20 | 36-03-22 | 出差", "3/20～22 出差": "36-03-20 | 36-03-22 | 出差", "3月20日到3月22日 出差": "36-03-20 | 36-03-22 | 出差", "3月20日到22日出差": "36-03-20 | 36-03-22 | 出差",
    "下週一到五 9-12 實驗": "36-03-17 | 36-03-21 | 9-12 實驗", "下週一到週五 實驗": "36-03-17 | 36-03-21 | 實驗", "週五到週一 回老家": "36-03-14 | 36-03-17 | 回老家", "明天到後天 開會": "36-03-13 | 36-03-14 | 開會", "12/30-1/2 旅行": "36-12-30 | 37-01-02 | 旅行" };
  Object.keys(yes).forEach((s) => assert.equal(f(s), yes[s], s));
  ["", "3/20-3/22", "3/20 出差", "9-12 上課", "3-5 人聚餐", "3/22-3/20 出差", "週一到週五", "下週一到五點 開會", "3/20-3/22/2036 x", "一到五樓打掃", "每週一到五 9:00 上班", "3/1-12/30 計畫", "2/30-3/2 x", "明天的事"].forEach((s) => assert.equal(f(s), null, s));
  assert.equal(C.readTodo("3/20 - 3/22 出差", T), null, "待辦照舊不猜");
});

test("排一整週的一行：那一格的日子當成今天；照上週（v0.56.0）", () => {
  const D = "2036-03-12", f = (s) => { const r = C.weekLine(s, D); return r && [r.text, r.date.slice(5), r.at + (r.end ? "-" + r.end : ""), r.rep + (r.till ? "~" + r.till.slice(5) : "")].join(" | "); };
  const yes = { "14:00 組會": "組會 | 03-12 | 14:00 | ", "組會 14:00": "組會 | 03-12 | 14:00 | ", "下午3點到5點 實驗": "實驗 | 03-12 | 15:00-17:00 | ", "9-12 實驗": "實驗 | 03-12 | 09:00-12:00 | ", "9~12實驗": "實驗 | 03-12 | 09:00-12:00 | ", "10-24 值班": "值班 | 03-12 | 10:00-23:59 | ",
    "搬家": "搬家 | 03-12 |  | ", "3-5 人聚餐": "3-5 人聚餐 | 03-12 |  | ", "7-11 領包裹": "7-11 領包裹 | 03-12 |  | ", "7~11 上課": "上課 | 03-12 | 07:00-11:00 | ", "1-2 樓打掃": "1-2 樓打掃 | 03-12 |  | ", "PPMS 3K 量測": "PPMS 3K 量測 | 03-12 |  | ", "3-1 對決": "3-1 對決 | 03-12 |  | ",
    "明天 10:00 看牙醫": "看牙醫 | 03-13 | 10:00 | ", "每週三 19:00 羽球": "羽球 | 03-12 | 19:00 | week", "3/20-3/22 9-12 出差": "出差 | 03-20 | 09:00-12:00 | day~03-22" };
  Object.keys(yes).forEach((s) => assert.equal(f(s), yes[s], s));
  assert.equal(C.weekLine("  ", D), null);
  const ctx = { now: 1, dev: "d", today: D }, ev = (text, date, at, more) => C.makeEvent(Object.assign({ text, date, at }, more), ctx);
  const items = [ev("組會", "2036-03-10", "14:00", { end: "15:30" }), ev("搬家", "2036-03-10", ""), ev("羽球", "2036-03-11", "19:00", { rep: "week" }), ev("演講", "2036-03-12", "10:00"), ev("演講", "2036-03-19", "10:00"), ev("更早的", "2036-03-09", "10:00")];
  assert.deepEqual(C.weekBefore(items, "2036-03-17"), { "2036-03-17": ["搬家", "14:00-15:30 組會"] }, "會重複的、已經有的、更早的都不搬");
});

test("打「#」：看得出正在打標籤；像的先給，少打 0 和橫線也認得，已經打完整的不亂給", () => {
  assert.deepEqual(["量 #A0", "量 #", "量 #A0 ", "看 https://a.b/c#d", "#降", "沒有"].map((s) => C.tagTyping(s)), ["A0", "", null, null, "降", null]);
  const tags = ["A012", "A12b", "B034", "NbSe2-3", "降溫"].map((tag) => ({ tag, n: 1 })), near = (s) => C.tagNear(tags, s, 6);
  assert.deepEqual(near(""), ["A012", "A12b", "B034", "NbSe2-3", "降溫"]);
  assert.deepEqual(near("A12"), ["A012", "A12b"]);
  assert.deepEqual(near("a012"), []);                          // 就是用過的那個，不要勸他改成別的
  assert.deepEqual([near("b3"), near("NBSE23"), near("se2"), near("降"), near("沒用過")], [["B034"], ["NbSe2-3"], ["NbSe2-3"], ["降溫"], []]);
  assert.equal(C.tagNear(tags, "", 2).length, 2);
});
