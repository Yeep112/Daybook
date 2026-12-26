"use strict";
// 上鎖的空間的加密（docs/vault.js）。全部是編的字；次數調低只是讓測試跑得快（平常 60 萬次）。
const test = require("node:test"), assert = require("node:assert");
const V = require("../docs/vault.js"), C = require("../docs/core.js");
const IT = 2000, PASS = "made-up correct horse 42", ID = "vlt0123456789abcdef", KID = "vlk0123456789abcdef";
const wrong = (p) => assert.rejects(p, /wrong/);

test("解鎖密碼太短、只有數字、整串同一個字都不收，而且說原因", () => {
  assert.match(V.weak("short"), /至少要 12 個字/);
  assert.match(V.weak("123456789012345"), /只有數字/);
  assert.match(V.weak("aaaaaaaaaaaaaaa"), /同一個字/);
  assert.equal(V.weak(PASS), "");
  assert.equal(V.ITER, 600000);
});

test("設定 → 存起來的字裡沒有密碼、沒有鑰匙；對的密碼解得開，錯的解不開", async () => {
  const made = await V.create(PASS, IT);
  assert.ok(V.isRecord(made.record) && /^dbk1:\{/.test(made.record));
  assert.ok(!made.record.includes(PASS) && !made.record.includes(made.code) && !made.record.includes(made.code.replace(/-/g, "")));
  assert.match(made.code, /^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/);
  assert.equal(made.key.extractable, false, "解開的鑰匙拿不出來（只能拿來加解密）");
  const text = await V.seal(made.key, KID, ID, { n: "made-up fridge", u: "lab", p: "s3cret-PIN-7788", m: "備註" });
  assert.match(text, /^dbv1:vlk0123456789abcdef:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/);
  for (const plain of ["made-up fridge", "s3cret-PIN-7788", "備註", "lab"]) assert.ok(!text.includes(plain), "密文裡不能看得到：" + plain);
  assert.equal(V.keyOf(text), KID);
  const key = await V.open(made.record, PASS);
  assert.deepEqual(await V.unseal(key, ID, text), { n: "made-up fridge", u: "lab", p: "s3cret-PIN-7788", m: "備註" });
  await wrong(V.open(made.record, PASS + "x"));
  await wrong(V.open(made.record, ""));
  await wrong(V.open("dbk1:{}", PASS));
  await wrong(V.open("not a record", PASS));
});

test("同樣的字加密兩次不一樣；改一個字、搬到別的 id、用別把鑰匙都解不開", async () => {
  const a = await V.create(PASS, IT), b = await V.create(PASS, IT);
  const t1 = await V.seal(a.key, KID, ID, { p: "same" }), t2 = await V.seal(a.key, KID, ID, { p: "same" });
  assert.notEqual(t1, t2);
  assert.notEqual(a.record, b.record);
  await wrong(V.unseal(a.key, "vlt0000000000000000", t1));                    // 密文被搬到另一筆底下
  await wrong(V.unseal(b.key, ID, t1));                                        // 另一把鑰匙（同一個密碼、不同的鹽）
  const at = t1.length - 8, ch = t1[at], bad = t1.slice(0, at) + (ch === "A" ? "B" : "A") + t1.slice(at + 1);          // 改中間的一個字（最後一個字有幾個位元本來就沒用到，改了不一定算改）
  await wrong(V.unseal(a.key, ID, bad));
  await wrong(V.unseal(a.key, ID, "dbv1:x"));
});

test("救援碼：打小寫、沒有橫線也可以；用它重設解鎖密碼，舊密碼不能用了，原本的每一筆照樣解得開，救援碼還能再用", async () => {
  const made = await V.create(PASS, IT), text = await V.seal(made.key, KID, ID, { p: "keep me" });
  const typed = made.code.toLowerCase().replace(/-/g, " ");
  assert.deepEqual(await V.unseal(await V.openCode(made.record, typed), ID, text), { p: "keep me" });
  await wrong(V.openCode(made.record, "AAAAA-AAAAA-AAAAA-AAAAA"));
  const NEW = "another made-up phrase 77", next = await V.rewrap(made.record, { code: typed }, NEW);
  assert.ok(V.isRecord(next.record) && next.record !== made.record && !next.record.includes(NEW));
  await wrong(V.open(next.record, PASS));
  assert.deepEqual(await V.unseal(await V.open(next.record, NEW), ID, text), { p: "keep me" });
  assert.deepEqual(await V.unseal(await V.openCode(next.record, made.code), ID, text), { p: "keep me" });
  await wrong(V.rewrap(made.record, { pass: "not the pass" }, NEW));
  const again = await V.rewrap(next.record, { pass: NEW }, PASS);                // 知道現在的密碼也可以換
  assert.deepEqual(await V.unseal(await V.open(again.record, PASS), ID, text), { p: "keep me" });
});

test("存成一般的一頁（舊版看得到的是一頁打不開的字），但是新版的清單、搜尋、記事本都不會出現", async () => {
  const ctx = { now: Date.UTC(2036, 2, 12, 3), dev: "devtest01", today: "2036-03-12" };
  const made = await V.create(PASS, IT);
  const keyItem = C.makeVaultKey(made.record, ctx), kid = keyItem.id;
  const id = C.vaultNewId(), one = C.makeVaultItem(id, await V.seal(made.key, kid, id, { n: "made-up door code", p: "2468-1357" }), ctx);
  assert.ok(C.isVault(kid) && C.isVaultKey(kid) && C.isVault(one.id) && !C.isVaultKey(one.id) && !C.isVault("abcdefgh12345678"));
  assert.equal(one.t, "page");
  assert.equal(one.title, C.VAULT_TITLE);
  assert.deepEqual(one.tags || [], [], "密文不會被當成標籤");
  const page = C.makePage({ title: "made-up page", text: "2468 普通的一頁" }, ctx), map = {};
  C.merge(map, [keyItem, one, page], ctx.now);
  assert.deepEqual(C.live(map).map((i) => i.id), [page.id], "平常拿到的清單裡沒有上鎖的東西");
  assert.deepEqual(C.pages(C.live(map)).map((i) => i.id), [page.id]);
  assert.deepEqual(C.search(C.live(map), "2468").map((i) => i.id), [page.id]);
  const parts = C.vaultParts(map);
  assert.deepEqual([parts.keys.map((i) => i.id), parts.items.map((i) => i.id)], [[kid], [one.id]]);
  assert.ok(JSON.stringify(C.exportData(map, { when: "2036-03-12T03:00:00", device: "devtest01" })).includes(one.text), "備份裡有（加密過的那一份）");
  assert.ok(!JSON.stringify(C.exportData(map, { when: "2036-03-12T03:00:00", device: "devtest01" })).includes("2468-1357"));
  const gone = C.remove(one, { now: ctx.now + 1000, dev: "devtest01", today: "2036-03-12" });
  C.merge(map, [gone], ctx.now + 1000);
  assert.deepEqual(C.vaultParts(map).items, []);
});
