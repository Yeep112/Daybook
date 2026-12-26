/*
 * Daybook — 上鎖的空間的加密（v0.37.0）。使用者 2026-12-26 兩次確認過要做（會涉及隱私）。
 *
 * 只做加密、解密；不碰畫面、不碰儲存。用瀏覽器自己的 Web Crypto（crypto.subtle），不用套件、不連網。node 也能跑（測試用）。
 *
 * 怎麼鎖：
 *   ‧ 一把隨機的鑰匙（256 位元，AES-GCM）加密每一筆；這把鑰匙從來不存成看得到的樣子。
 *   ‧ 解鎖密碼 → PBKDF2-SHA256（60 萬次、16 位元組的鹽）→ 另一把鑰匙，把上面那把包起來，存在「鑰匙那一筆」裡（record）。
 *   ‧ 救援碼（隨機 20 個字，約 100 位元）用同樣的方法再包一份：解鎖密碼忘了可以用它重設。兩個都沒了就救不回來。
 *   ‧ 每一筆加密時把它自己的 id 一起驗（AAD）：把甲那一筆的密文搬到乙的 id 底下會解不開。
 *
 * 解鎖密碼、救援碼、解開的鑰匙都只放在記憶體；這個檔不寫任何地方、不印任何東西。
 *
 *   V.ok()                                        這個瀏覽器能不能加密（要 https 或 127.0.0.1）
 *   V.weak(pass) → "" 或為什麼不行
 *   V.create(pass) → Promise<{ record, code, key }>            record：存起來的字；code：救援碼（只出現這一次）；key：解開的鑰匙
 *   V.open(record, pass) / V.openCode(record, code) → Promise<key>（不對 → reject，message 是 "wrong"）
 *   V.rewrap(record, { pass } 或 { code }, newPass) → Promise<{ record, key }>      換解鎖密碼（救援碼不變）
 *   V.seal(key, keyId, id, 物件) → Promise<字>      V.unseal(key, id, 字) → Promise<物件>      V.keyOf(字) → 用哪一把鑰匙鎖的
 */
(function (root, factory) {
  "use strict";
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DaybookVault = api;
})(typeof self !== "undefined" ? self : typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";
  var ITER = 600000, MIN = 12, REC = "dbk1:", BOX = "dbv1:", ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";          // 救援碼的字：沒有 I、O、0、1（抄的時候不會看錯）
  var AAD_KEY = "daybook-vault-key";

  function subtle() { return root.crypto && root.crypto.subtle; }
  function ok() { return !!(subtle() && root.crypto.getRandomValues && typeof root.TextEncoder === "function"); }
  function rand(n) { var b = new Uint8Array(n); root.crypto.getRandomValues(b); return b; }
  function utf8(s) { return new root.TextEncoder().encode(String(s)); }
  function text(b) { return new root.TextDecoder("utf-8", { fatal: true }).decode(b); }
  function b64(bytes) {
    var s = "", i;
    for (i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return root.btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function unb64(s) {
    s = String(s || "");
    if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("bad");
    var bin = root.atob(s.replace(/-/g, "+").replace(/_/g, "/")), out = new Uint8Array(bin.length), i;
    for (i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function wrong() { return new Error("wrong"); }

  /** 解鎖密碼夠不夠：太短的話，資料檔被拿走以後可以一個一個試出來。 */
  function weak(pass) {
    pass = String(pass || "");
    if (pass.length < MIN) return "至少要 " + MIN + " 個字（太短的話，資料檔被拿走以後試得出來）";
    if (/^(.)\1*$/.test(pass)) return "不能整串都是同一個字";
    if (/^\d+$/.test(pass)) return "不能只有數字（生日、電話太好猜）";
    return "";
  }
  function codeNorm(code) { return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/0/g, "O").replace(/1/g, "I").replace(/[IO]/g, ""); }
  function codeNew() {
    var b = rand(40), out = "", i = 0;
    while (out.length < 20) { if (i >= b.length) { b = rand(40); i = 0; } if (b[i] < 256 - (256 % ALPHA.length)) out += ALPHA[b[i] % ALPHA.length]; i++; }
    return out.replace(/(.{5})(?=.)/g, "$1-");
  }

  function kek(secret, salt, iter) {
    return subtle().importKey("raw", utf8(secret), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return subtle().deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: iter }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }
  function wrap(raw, secret, iter) {
    var salt = rand(16), iv = rand(12);
    return kek(secret, salt, iter).then(function (k) { return subtle().encrypt({ name: "AES-GCM", iv: iv, additionalData: utf8(AAD_KEY) }, k, raw); })
      .then(function (ct) { return { s: b64(salt), iv: b64(iv), w: b64(new Uint8Array(ct)) }; });
  }
  function unwrap(part, secret, iter) {
    var salt, iv, ct;
    try { salt = unb64(part.s); iv = unb64(part.iv); ct = unb64(part.w); } catch (e) { return Promise.reject(wrong()); }
    return kek(secret, salt, iter).then(function (k) { return subtle().decrypt({ name: "AES-GCM", iv: iv, additionalData: utf8(AAD_KEY) }, k, ct); })
      .then(function (raw) { return new Uint8Array(raw); }, function () { throw wrong(); });
  }
  function use(raw) { return subtle().importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]); }
  function wipe(b) { if (b && b.fill) b.fill(0); }

  function parse(record) {
    var s = String(record || ""), d;
    if (s.indexOf(REC) !== 0) return null;
    try { d = JSON.parse(s.slice(REC.length)); } catch (e) { return null; }
    if (!d || typeof d !== "object" || !d.p || !d.r || !(d.it >= 1000 && d.it <= 5e7)) return null;
    return d;
  }
  function isRecord(t) { return !!parse(t); }

  /** 第一次設定。iter 只給測試用（跑快一點）；平常一律 60 萬次。 */
  function create(pass, iter) {
    var raw = rand(32), code = codeNew(), it = iter || ITER;
    return Promise.all([wrap(raw, String(pass), it), wrap(raw, codeNorm(code), it), use(raw)]).then(function (got) {
      wipe(raw);
      return { record: REC + JSON.stringify({ it: it, p: got[0], r: got[1] }), code: code, key: got[2] };
    });
  }
  function rawOf(record, how) {
    var d = parse(record);
    if (!d) return Promise.reject(wrong());
    return how && how.code !== undefined ? unwrap(d.r, codeNorm(how.code), d.it) : unwrap(d.p, String((how && how.pass) || ""), d.it);
  }
  function open(record, pass) { return rawOf(record, { pass: pass }).then(function (raw) { return use(raw).then(function (k) { wipe(raw); return k; }); }); }
  function openCode(record, code) { return rawOf(record, { code: code }).then(function (raw) { return use(raw).then(function (k) { wipe(raw); return k; }); }); }
  /** 換解鎖密碼：鑰匙本身不變（每一筆不用重新加密），只是換一個新的包法；救援碼那一份原樣留著。 */
  function rewrap(record, how, newPass) {
    var d = parse(record);
    return rawOf(record, how).then(function (raw) {
      return Promise.all([wrap(raw, String(newPass), d.it), use(raw)]).then(function (got) {
        wipe(raw);
        return { record: REC + JSON.stringify({ it: d.it, p: got[0], r: d.r }), key: got[1] };
      });
    });
  }

  function seal(key, keyId, id, obj) {
    var iv = rand(12);
    return subtle().encrypt({ name: "AES-GCM", iv: iv, additionalData: utf8(id) }, key, utf8(JSON.stringify(obj))).then(function (ct) {
      return BOX + keyId + ":" + b64(iv) + ":" + b64(new Uint8Array(ct));
    });
  }
  function split(t) { var m = /^dbv1:([a-z0-9]{8,32}):([A-Za-z0-9_-]+):([A-Za-z0-9_-]+)$/.exec(String(t || "")); return m ? { keyId: m[1], iv: m[2], ct: m[3] } : null; }
  function keyOf(t) { var p = split(t); return p ? p.keyId : ""; }
  function unseal(key, id, t) {
    var p = split(t);
    if (!p) return Promise.reject(wrong());
    return subtle().decrypt({ name: "AES-GCM", iv: unb64(p.iv), additionalData: utf8(id) }, key, unb64(p.ct)).then(function (pt) { return JSON.parse(text(new Uint8Array(pt))); }, function () { throw wrong(); });
  }

  return { ok: ok, weak: weak, create: create, open: open, openCode: openCode, rewrap: rewrap, seal: seal, unseal: unseal, keyOf: keyOf, isRecord: isRecord, codeNorm: codeNorm, ITER: ITER, MIN: MIN };
});
