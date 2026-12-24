/* 附在日誌、記事的檔案（PDF、原圖、資料檔…），還有手機要留多少在自己身上。
 *
 *   電腦版   檔案存在電腦的資料夾（daybook/files.py），這裡只負責送過去、請電腦打開。不會自動刪。
 *   手機     自己放的先存在手機，同步時送到電腦；電腦上的只看得到檔名和大小，點開才下載。
 *            下載的檔案、日誌照片的原圖，十天沒打開就從手機拿掉（使用者 2026-12-24 同意）。拿掉以前一定當場問過電腦：
 *            電腦有同一張（照片比對雜湊）、有那個檔才拿；按了「留在手機」的不拿；沒有配對的手機一個都不拿。電腦的原檔不動。
 *
 * 手機另外開一個資料庫（daybook-files），不動原本的 daybook：退回舊版時原本的資料照樣打得開。
 *   data  代號 → 內容（ArrayBuffer）
 *   held  { id, kind: "file"|"pic", bytes, name, at 放進來, seen 上次打開, pin 留著, safe 電腦收到過, ver 電腦上哪一版, gone 原圖拿掉了 }
 */
(function (root) {
  "use strict";
  var C = root.DaybookCore, S = root.DaybookStore, P = root.DaybookPics;
  var DAY = 86400000;
  var F = { DAYS: 10, MAX: C.MAX.fbytes, held: {}, freed: 0, remote: null };          // remote：sync.js 接上（向電腦拿、問電腦）
  var db = null, waiting = {}, real = {}, since = 0;                                 // waiting：選好、還沒按「記下來」的 File；real：暫時的代號 → 真的

  function run(stores, mode, work) {
    return new Promise(function (resolve, reject) {
      if (!db) { reject(new Error("沒有儲存空間（無痕模式？）")); return; }
      var tx = db.transaction(stores, mode), out = work(tx);
      tx.oncomplete = function () { resolve(out && "result" in out ? out.result : out); };
      tx.onerror = tx.onabort = function () { reject(tx.error || new Error("空間不夠")); };
      if (mode === "readwrite" && tx.commit) try { tx.commit(); } catch (e) { /* 舊的瀏覽器自己會寫完 */ }
    });
  }
  function put(rec) { F.held[rec.id] = rec; return run(["held"], "readwrite", function (tx) { tx.objectStore("held").put(rec); }); }
  function drop(id) { delete F.held[id]; return run(["held", "data"], "readwrite", function (tx) { tx.objectStore("held").delete(id); tx.objectStore("data").delete(id); }); }

  F.init = function () {
    if (S.mode === "pc" || S.demo || !root.indexedDB) return Promise.resolve();
    return new Promise(function (resolve) {
      var req, timer = root.setTimeout(resolve, 4000);                              // 打不開也不能擋住畫面：檔案這一塊先不能用而已
      try { req = root.indexedDB.open("daybook-files", 1); } catch (e) { resolve(); return; }
      req.onupgradeneeded = function () { req.result.createObjectStore("data"); req.result.createObjectStore("held", { keyPath: "id" }); };
      req.onsuccess = function () { db = req.result; db.onversionchange = function () { db.close(); db = null; }; root.clearTimeout(timer); resolve(); };
      req.onerror = req.onblocked = function () { root.clearTimeout(timer); resolve(); };
    }).then(function () { return db ? run(["held"], "readonly", function (tx) { return tx.objectStore("held").getAll(); }) : []; }).then(function (rows) {
      (rows || []).forEach(function (r) { if (!F.held[r.id]) F.held[r.id] = r; });
      return S.meta("keep-since");
    }).then(function (v) {                                                          // 這版以前的照片沒記過什麼時候打開：從第一次用這版開始算十天
      since = v || Date.now();
      return v ? null : S.meta("keep-since", since);
    }).catch(function () { since = since || Date.now(); });
  };

  function hash(buf) {
    var sub = root.crypto && root.crypto.subtle;
    return sub ? sub.digest("SHA-256", buf).then(function (d) { return Array.prototype.map.call(new Uint8Array(d), function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }) : Promise.resolve("");
  }

  // ------------------------------------------------------------ 放進來
  /** 選好的檔：先記著，按「記下來」才真的存（取消就什麼都沒留下）。太大、空的 → 丟出原因。 */
  F.hold = function (file) {
    if (!file.size) throw new Error("「" + file.name + "」是空的，或是一個資料夾");
    if (file.size > F.MAX) throw new Error("「" + file.name + "」超過 200 MB" + (S.mode === "pc" ? "，請用「只記位置」" : "，請從電腦放"));
    var id = C.newId();
    waiting[id] = file;
    return { id: id, n: C.cleanName(file.name), s: file.size };
  };
  F.held_ = function (id) { return !!waiting[id]; };
  /** 已經存好的，把暫時的代號換成真的。 */
  F.real = function (list) { return (list || []).map(function (f) { return real[f.id] || f; }); };

  /** 真的存起來 → 換好代號的清單。 */
  F.keep = function (list) {
    return (list || []).reduce(function (before, f) {
      return before.then(function () {
        var file = waiting[f.id];
        if (!file || real[f.id]) return null;
        return store(file, f).then(function (got) { real[f.id] = { id: got.id, n: f.n, s: f.s }; delete waiting[f.id]; });
      });
    }, Promise.resolve()).then(function () { return F.real(list); });
  };

  function store(file, f) {
    if (S.demo) { F.held[f.id] = { id: f.id, kind: "file", blob: file }; return Promise.resolve(f); }
    if (S.mode === "pc") return S.pc.file(file, f.n);
    return P.buffer(file).then(function (buf) {
      return hash(buf).then(function (h) {
        var id = h ? h.slice(0, 32) : f.id, was = F.held[id], now = Date.now();
        var rec = { id: id, kind: "file", bytes: buf.byteLength, name: f.n, at: now, seen: now, pin: was && was.pin ? 1 : 0, safe: was && was.safe ? 1 : 0, ver: (was && was.ver) || "" };
        return run(["data", "held"], "readwrite", function (tx) { tx.objectStore("data").put(buf, id); tx.objectStore("held").put(rec); }).then(function () { F.held[id] = rec; return { id: id }; });
      });
    });
  }

  // ------------------------------------------------------------ 手機：看、下載、留著
  F.here = function (id) { var r = F.held[id]; return !!r && r.kind === "file"; };
  F.isNew = function (id) { var r = F.held[id], v = F.remote && F.remote.ver(id); return !!r && !!v && !!r.ver && r.ver !== v; };      // 電腦上的改過了

  function local(id) {
    var r = F.held[id];
    if (r && r.blob) return Promise.resolve(r.blob);
    return run(["data"], "readonly", function (tx) { return tx.objectStore("data").get(id); }).then(function (b) { return b ? new root.Blob([b]) : null; });
  }
  F.local = local;
  F.touch = function (id, kind) {                                                  // 打開了：十天重新算
    if (S.mode === "pc" || S.demo) return Promise.resolve();
    var r = F.held[id] || { id: id, kind: kind || "file", at: Date.now() }, n = {}, k;
    for (k in r) n[k] = r[k];
    n.seen = Date.now();
    if (kind === "pic") delete n.gone;
    return put(n).catch(function () {});
  };
  /** 打開：手機有（而且不是舊的）就用手機的，沒有就向電腦拿。pct(0～100)。 */
  F.get = function (f, pct) {
    if (F.here(f.id) && !F.isNew(f.id)) return local(f.id).then(function (b) { if (!b) { return drop(f.id).then(function () { return F.get(f, pct); }); } F.touch(f.id); return b; });
    if (!F.remote) return Promise.reject(new Error("這個檔在另一台裝置上。"));
    return F.remote.file(f, pct).then(null, function (e) {                          // 電腦上有新的、但現在連不上：先看手機這一份
      if (!F.here(f.id)) throw e;
      return local(f.id).then(function (b) { if (!b) throw e; return { blob: b, old: true }; });
    }).then(function (got) {
      if (got.old) { F.touch(f.id); return got.blob; }
      return P.buffer(got.blob).then(function (buf) {
        var now = Date.now(), was = F.held[f.id], rec = { id: f.id, kind: "file", bytes: buf.byteLength, name: f.n, at: now, seen: now, pin: was && was.pin ? 1 : 0, safe: 1, ver: got.ver };
        return run(["data", "held"], "readwrite", function (tx) { tx.objectStore("data").put(buf, f.id); tx.objectStore("held").put(rec); }).then(function () { F.held[f.id] = rec; }, function () { /* 手機滿了：這次還是看得到，只是沒留下來 */ });
      }).then(function () { return got.blob; });
    });
  };
  /** 手機的照片剛存進來、剛從電腦拿回原圖：從現在開始算十天（full = false：只有縮圖）。 */
  S.onPic = function (id, full) { if (db) put({ id: id, kind: "pic", at: Date.now(), gone: full ? 0 : 1 }).catch(function () {}); };
  F.pin = function (id, on) { var r = F.held[id], n = {}, k; for (k in r) n[k] = r[k]; n.pin = on ? 1 : 0; n.seen = Date.now(); return put(n); };
  F.sent = function (id, ver) { var r = F.held[id], n = {}, k; if (!r) return Promise.resolve(); for (k in r) n[k] = r[k]; n.safe = 1; n.ver = ver; n.seen = Date.now(); return put(n); };      // 電腦收到了：從現在開始算
  /** 從手機拿掉一個（使用者按的，或十天到了）。一定是電腦有的才會叫。 */
  F.off = function (id) { return drop(id); };

  // ------------------------------------------------------------ 備份檔裡的附檔（使用者每次自己勾才放，2026-12-24 兩次確認過範圍）
  F.PACK = 100 * 1048576;                                                          // 一個備份檔最多放這麼多：再大手機匯入時會當掉
  /** 這台裝置上放得進備份檔的：{ ids: [代號], bytes, out: [放不進去的 { f, why }] }。不會為了備份去電腦下載。 */
  F.packable = function () {
    var used = C.filesUsed(S.map), all = Object.keys(used), out = { ids: [], bytes: 0, out: [] };
    return (S.mode === "pc" ? S.pc.files().then(function (d) { return d.here || {}; }) : Promise.resolve().then(function () {
      var m = {}; all.forEach(function (id) { if (F.here(id)) m[id] = F.held[id].bytes || 0; }); return m;
    })).then(function (here) {
      all.sort(function (a, b) { return (here[a] || 0) - (here[b] || 0); }).forEach(function (id) {
        if (!(id in here)) out.out.push({ f: used[id], why: S.mode === "pc" ? "只記位置，或在別台裝置上" : "只在電腦上" });
        else if (out.bytes + here[id] > F.PACK) out.out.push({ f: used[id], why: "放不下了，備份檔最多放 100 MB" });
        else { out.ids.push(id); out.bytes += here[id]; }
      });
      return out;
    });
  };
  F.body = function (id) { return S.mode === "pc" ? S.pc.fileGet(id) : local(id); };
  /** 匯入：放回一個。這台已經有這個代號的 → 不動（可能後來改過）。 */
  F.restore = function (id, name, b64) {
    var s = root.atob(b64), a = new Uint8Array(s.length), i, now = Date.now(), rec;
    for (i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    if (!a.length) return Promise.reject(new Error("空的"));
    if (S.mode === "pc") return S.pc.file(new root.Blob([a]), name, id);
    if (F.here(id)) return Promise.resolve();
    rec = { id: id, kind: "file", bytes: a.length, name: name, at: now, seen: now, pin: 0, safe: 0, ver: "" };
    return run(["data", "held"], "readwrite", function (tx) { tx.objectStore("data").put(a.buffer, id); tx.objectStore("held").put(rec); }).then(function () { F.held[id] = rec; });
  };
  F.sum = function (blob) { return P.buffer(blob).then(hash); };

  // ------------------------------------------------------------ 十天沒打開的
  function last(r, at) { return Math.max((r && r.seen) || 0, (r && r.at) || 0, at || 0); }

  /** 超過 days 天沒打開、可以問電腦的：{ files: [代號], pics: [代號] }。 */
  F.stale = function (days, now) {
    var cut = (now || Date.now()) - days * DAY, used = C.filesUsed(S.map), pics = C.picsUsed(S.map), out = { files: [], pics: [] };
    for (var id in F.held) { var r = F.held[id]; if (r.kind === "file" && used[id] && r.safe && !r.pin && last(r) <= cut) out.files.push(id); }
    return S.picKeys().then(function (ids) {
      out.pics = ids.filter(function (p) { var r = F.held[p]; return pics[p] && !(r && r.gone) && last(r, since) <= cut; });
      return out;
    });
  };

  /** 清一次。電腦連不上、沒有配對 → 什麼都不拿。回傳拿掉多少位元組。 */
  F.clean = function (days, now) {
    if (S.mode === "pc" || S.demo || !db || !F.remote || !F.remote.paired()) return Promise.resolve(0);
    var sum = 0;
    return F.stale(days, now).then(function (old) {
      return (old.files.length ? F.remote.have(old.files) : Promise.resolve({})).then(function (have) {
        return each(old.files.filter(function (id) { return have[id]; }), function (id) { sum += F.held[id].bytes || 0; return drop(id); });
      }).then(function () { return groups(old.pics, 20, function (ids) {
        var sums = {}, size = {};
        return each(ids, function (id) {
          return S.picFull(id).then(function (buf) { if (!buf) { return put({ id: id, kind: "pic", at: last(F.held[id]), gone: 1 }); } size[id] = buf.byteLength; return hash(buf).then(function (h) { if (h) sums[id] = h; }); });
        }).then(function () { return Object.keys(sums).length ? F.remote.same(sums) : []; }).then(function (same) {
          return each(same.filter(function (id) { return sums[id]; }), function (id) {
            return S.dropFull(id).then(function () { sum += size[id]; return put({ id: id, kind: "pic", at: last(F.held[id]), gone: 1 }); });
          });
        });
      }); });
    }).then(function () { F.freed += sum; return sum; });
  };

  /** 沒有人用、放進來超過七天的（寫到一半沒存、或那一筆已經刪掉）。 */
  F.sweep = function () {
    var used = C.filesUsed(S.map), old = Date.now() - 7 * DAY, ids = Object.keys(F.held).filter(function (id) { var r = F.held[id]; return r.kind === "file" && !used[id] && last(r) < old; });
    return db ? each(ids, drop) : Promise.resolve();
  };

  /** 這支手機上：檔案幾個、多大。 */
  F.space = function () {
    var out = { files: 0, bytes: 0, pins: 0, unsent: 0 };
    for (var id in F.held) { var r = F.held[id]; if (r.kind === "file") { out.files++; out.bytes += r.bytes || 0; if (r.pin) out.pins++; if (!r.safe) out.unsent++; } }
    return out;
  };

  function each(list, fn) { return list.reduce(function (b, x) { return b.then(function () { return fn(x); }); }, Promise.resolve()); }
  function groups(list, n, fn) { var g = []; for (var i = 0; i < list.length; i += n) g.push(list.slice(i, i + n)); return each(g, fn); }
  F.each = each;

  // ------------------------------------------------------------ 這是什麼檔
  var MIME = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", heic: "image/heic", txt: "text/plain", md: "text/plain", csv: "text/csv", tsv: "text/plain", log: "text/plain",
               json: "application/json", zip: "application/zip", mp4: "video/mp4", mov: "video/quicktime", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav",
               xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation" };
  F.ext = function (name) { var m = /\.([a-z0-9]{1,8})$/i.exec(name || ""); return m ? m[1].toLowerCase() : ""; };
  F.mime = function (name) { return MIME[F.ext(name)] || "application/octet-stream"; };
  F.look = function (name) { var e = F.ext(name); return /^(jpg|jpeg|png|gif|webp|heic)$/.test(e) ? "pic" : /^(txt|md|csv|tsv|log|json)$/.test(e) ? "text" : ""; };

  root.DaybookFiles = F;
})(typeof self !== "undefined" ? self : this);
