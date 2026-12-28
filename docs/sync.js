/* 手機 ↔ 自己的電腦同步。只有「從自己電腦的 Daybook 打開的那一份」才有（頁面上 daybook-sync 是 1）；公開網站上這個檔什麼都不做。
 * 只連送這一頁的那台電腦（同一個網址，CSP 也只准這樣）。電腦沒開、沒有網路：照樣能用，連上再補。
 *
 * 記得「電腦那邊每一項是哪一版」（pc：id → 時間|誰改的），和自己的不一樣就送過去；所以中途斷掉、送兩次都不會怎樣。
 * 合併的規則和備份檔、同步資料夾一樣（core.js 的 merge：同一項留比較新的那一版）。
 */
(function (root) {
  "use strict";
  var S = root.DaybookStore, C = root.DaybookCore, P = root.DaybookPics, F = root.DaybookFiles, A = null;
  var meta = root.document && root.document.querySelector('meta[name="daybook-sync"]');
  var Y = { on: !!meta && meta.getAttribute("content") === "1", paired: false, busy: false, last: 0, problem: "", left: 0 };
  var artAt = "", mem = null, timer = 0, again = false, bad = "", tell = function () {};
  var CHUNK = 1500000;                                          // 一次最多送這麼多字

  function stamp(it) { return it.u + "|" + it.by; }

  /** 送一個檔、拿一個檔：內容不是 JSON，也比較久。 */
  function big(path, blob, head) {
    var ctl = root.AbortController ? new root.AbortController() : null, t = ctl ? root.setTimeout(function () { ctl.abort(); }, 900000) : 0;
    var opt = { method: blob ? "POST" : "GET", headers: head || {}, cache: "no-store" };
    opt.headers["X-Daybook-Phone"] = mem.token;
    if (blob) { opt.body = blob; opt.headers["Content-Type"] = "application/octet-stream"; }
    if (ctl) opt.signal = ctl.signal;
    return root.fetch(path, opt).then(function (r) { return { r: r, end: function () { root.clearTimeout(t); } }; }, function () { root.clearTimeout(t); throw away(); });
  }
  function away() { return fail("away", root.navigator.onLine === false ? "現在沒有網路。連上之後會自己同步。" : "連不到電腦：電腦沒開、在睡眠，或手機的 Tailscale 沒開。連上之後會自己同步。"); }

  function call(path, body, wait) {
    var ctl = root.AbortController ? new root.AbortController() : null, t = ctl ? root.setTimeout(function () { ctl.abort(); }, wait || 20000) : 0;
    var opt = { method: body ? "POST" : "GET", headers: { "X-Daybook-Phone": (mem && mem.token) || "pair" }, cache: "no-store" };
    if (ctl) opt.signal = ctl.signal;
    if (body) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
    return root.fetch(path, opt).then(function (r) { root.clearTimeout(t); return r; }, function () {
      root.clearTimeout(t);
      throw away();
    });
  }

  function fail(kind, say) { var e = new Error(say); e.kind = kind; return e; }

  function json(r) {
    return r.json().catch(function () { throw fail("away", "電腦有回應，但 Daybook 沒有在執行。請在電腦上打開一次 Daybook。"); }).then(function (d) {
      if (r.ok) return d;
      if (r.status === 403) throw fail("pair", "這支手機已經不在電腦的清單上了，要重新配對。");
      throw fail("say", d.say || "電腦沒有收下，稍後會再試。");
    });
  }

  function keep() { return S.meta("sync", mem); }

  function unsent() {
    var out = [];
    for (var id in S.map) if (mem.pc[id] !== stamp(S.map[id])) out.push(S.map[id]);
    return out;
  }

  /** 送一批、拿一批，直到兩邊一樣。 */
  function items(round) {
    var list = [], size = 0;
    unsent().some(function (it) { list.push(it); size += JSON.stringify(it).length; return size > CHUNK; });
    var sent = {}, base = {};                                   // base：上次看到電腦那邊是哪一版（兩邊都改過的，電腦會把沒留下的做成副本）
    list.forEach(function (it) { sent[it.id] = it; if (mem.pc[it.id]) base[it.id] = mem.pc[it.id]; });
    return call("sync/run", { epoch: mem.epoch, rev: mem.rev, items: list, base: base, tal: S.tal.sig }, 60000).then(json).then(function (got) {
      if (got.full) { mem.pc = {}; mem.pics = {}; }             // 電腦重開過、或換了資料夾：以它現在有的重新對一次
      list.forEach(function (it) { mem.pc[it.id] = stamp(it); });
      (got.items || []).forEach(function (raw) {                // 電腦那邊比較舊的（時鐘不一樣被拉回來）不算，免得一直重送
        var it = C.clean(raw);
        if (it && !(sent[it.id] && it.u < sent[it.id].u)) mem.pc[it.id] = stamp(it);
      });
      mem.epoch = got.epoch; mem.rev = got.rev;
      artAt = got.art || "";
      if (got.tal) { S.setTal(got.tal); S.meta("tal", S.tal.sig ? S.tal : null).catch(function () {}); }      // Tallomi 的行程：手機留著上次拿到的，離線也看得到
      return S.take(got.items).then(keep).then(function () { return round < 40 && unsent().length ? items(round + 1) : null; });
    });
  }

  function used() {                                             // 新的日誌先
    var out = [], seen = {};
    S.items().filter(function (it) { return it.pics; }).sort(function (a, b) { return (a.date || "") < (b.date || "") ? 1 : -1; })
      .forEach(function (it) { it.pics.forEach(function (p) { if (!seen[p]) { seen[p] = 1; out.push(p); } }); });
    return out;
  }

  function each(list, fn) { return list.reduce(function (before, x) { return before.then(function () { return fn(x); }); }, Promise.resolve()); }

  /** 最近十天寫的日誌、記事用到的照片：先把原圖也帶下來（沒網路也看得到）；更早的只帶縮圖。 */
  function recent() {
    var cut = Date.now() - F.DAYS * 86400000, out = {};
    S.items().forEach(function (it) { if (it.pics && it.u > cut) it.pics.forEach(function (p) { out[p] = 1; }); });
    return out;
  }

  function photos() {
    var fullToo = recent();
    var ask = used().filter(function (id) { return !mem.pics[id]; });
    if (!ask.length) return null;
    return call("sync/have", { ids: ask }).then(json).then(function (r) {
      var missing = {}, n = ask.length;
      (r.missing || []).forEach(function (id) { missing[id] = 1; });
      return each(ask, function (id) {
        Y.left = n--;
        tell();
        return S.hasPic(id).then(function (here) {
          if (missing[id] && here) {
            return Promise.all([S.pic(id, false, true), S.pic(id, true)]).then(function (b) { if (!b[0]) return null; return Promise.all([P.base64(b[0]), P.base64(b[1])])
              .then(function (b) { return call("sync/pic", { id: id, full: b[0], thumb: b[1] }, 90000); }).then(json).then(function () { mem.pics[id] = 1; }); });
          }
          if (missing[id]) return null;                         // 兩邊都還沒有（在第三台上）：下次再問
          if (here) { mem.pics[id] = 1; return null; }
          return Promise.all([call("sync/pic?s=1&id=" + id, null, 60000), fullToo[id] ? call("sync/pic?id=" + id, null, 90000) : null]).then(function (rs) {
            if (!rs[0].ok || (rs[1] && !rs[1].ok)) return null;
            return Promise.all([rs[0].blob(), rs[1] ? rs[1].blob() : null]).then(function (b) { return S.storePic({ id: id, thumb: b[0], full: b[1] }); }).then(function () { mem.pics[id] = 1; tell("photo"); });
          });
        });
      });
    }).then(function () { Y.left = 0; return keep(); }, function (e) { Y.left = 0; return keep().then(function () { throw e; }); });
  }

  /** 附檔：手機放的送過去；電腦上的只問「有沒有、哪一版」，不下載。 */
  function files() {
    var used = C.filesUsed(S.map), ids = Object.keys(used);
    bad = "";
    if (!ids.length) return null;
    return call("sync/files", { ids: ids }).then(json).then(function (r) {
      var was = JSON.stringify(mem.files || {}), have = mem.files = r.have || {}, send = ids.filter(function (id) { return !have[id] && F.here(id); });
      var ask = ids.filter(function (id) { return have[id] && F.here(id) && !F.held[id].safe && F.held[id].apart !== have[id]; });      // 兩邊都有、還沒對過（從備份檔放回來的）：內容一樣才算電腦收到了
      return F.each(ask, function (id) {
        return F.local(id).then(function (b) { return b ? F.sum(b) : ""; }).then(function (h) {
          var one = {};
          if (!h) return null;
          one[id] = h;
          return call("sync/same", { files: one }, 90000).then(json).then(function (r) { if ((r.same || []).indexOf(id) >= 0) return F.sent(id, have[id]); F.held[id].apart = have[id]; });
        });
      }).then(function () { return F.each(send, function (id) {
        Y.sending = used[id].n; tell();
        return F.local(id).then(function (b) {
          if (!b) return null;
          return F.sum(b).then(function (h) { return big("sync/file", b, { "X-Daybook-Id": id, "X-Daybook-Sum": h, "X-Daybook-Name": encodeURIComponent(used[id].n) }); }).then(function (got) {
            return got.r.json().catch(function () { return {}; }).then(function (d) {
              got.end();
              if (got.r.ok) { have[id] = d.ver; if (d.same) return F.sent(id, d.ver); F.held[id].apart = d.ver; return null; }
              if (d.skip) return null;
              if (got.r.status === 403) throw fail("pair", "這支手機已經不在電腦的清單上了，要重新配對。");
              bad = "「" + used[id].n + "」還沒送到電腦：" + (d.say || "稍後會再試。");      // 一個檔送不過去，不要擋住其他的
            });
          });
        });
      }); }).then(function () { if (JSON.stringify(have) !== was) tell("file"); });      // 「在電腦上」「手機有」跟著換
    }).then(function () { Y.sending = ""; return keep(); }, function (e) { Y.sending = ""; throw e; });
  }

  /** 背景和頭像的照片（album.js 的 sync：手機只拿今天要用的）。一張拿不到不擋其他的同步。 */
  function art() {
    if (!A || !A.ready) return null;
    mem.art = mem.art || { epoch: "", rev: 0, sent: {} };
    if (!artAt) return null;                                   // 電腦那邊還是舊版：沒有這個
    if (artAt === mem.art.epoch + "|" + mem.art.rev && !A.due(mem.art)) return null;      // 都一樣：不用再問
    return A.sync({
      list: function (body) { return call("sync/art", body, 60000).then(json); },
      up: function (id, full, thumb) { return Promise.all([P.base64(full), P.base64(thumb)]).then(function (b) { return call("sync/art-pic", { id: id, full: b[0], thumb: b[1] }, 90000); }).then(json); },
      down: down
    }, mem.art).then(function (c) { return keep().then(function () { if (c) tell("art"); }); });
  }
  function down(id, small) { return call("sync/art-pic?" + (small ? "s=1&" : "") + "id=" + id, null, 90000).then(function (r) { return r.ok ? r.blob() : null; }); }

  /** 十天沒打開的從手機拿掉；六小時看一次就夠。 */
  function tidy() {
    if (Date.now() - (mem.tidied || 0) < 21600000) return null;
    return F.clean(F.DAYS).then(function () { mem.tidied = Date.now(); return keep(); }, function () { /* 下次再清 */ });
  }

  F.remote = {
    paired: function () { return Y.on && Y.paired; },
    ver: function (id) { return (mem && mem.files && mem.files[id]) || ""; },
    have: function (ids) { return call("sync/files", { ids: ids }).then(json).then(function (r) { return r.have || {}; }); },
    same: function (pics) { return call("sync/same", { pics: pics }, 90000).then(json).then(function (r) { return r.same || []; }); },
    file: function (f, pct) {
      if (!Y.on || !Y.paired) return Promise.reject(new Error("這個檔在另一台裝置上。和電腦配對之後才拿得到。"));
      return big("sync/file?id=" + f.id).then(function (got) {
        var r = got.r;
        if (!r.ok) return r.json().catch(function () { return {}; }).then(function (d) { got.end(); throw new Error(d.say || "電腦沒有給這個檔，再試一次。"); });
        var all = +r.headers.get("Content-Length") || 0, ver = r.headers.get("X-Daybook-Ver") || "", done = 0, parts = [];
        function check(blob) {
          got.end();
          if (all && blob.size !== all) throw new Error("下載到一半斷掉了，再試一次。");
          mem.files = mem.files || {}; mem.files[f.id] = ver;
          return { blob: blob, ver: ver };
        }
        function cut() { got.end(); throw new Error("下載到一半斷掉了，再試一次。"); }
        if (!r.body || !r.body.getReader || !pct) return r.blob().then(check, cut);
        var rd = r.body.getReader();
        function more() { return rd.read().then(function (x) { if (x.done) return new root.Blob(parts); parts.push(x.value); done += x.value.length; if (all) pct(Math.min(100, Math.round(done / all * 100))); return more(); }); }
        return more().then(null, cut).then(check);
      });
    }
  };
  S.fetchFull = function (id) {
    if (!Y.on || !Y.paired) return Promise.resolve(null);
    return call("sync/pic?id=" + id, null, 90000).then(function (r) { return r.ok ? r.blob() : null; });
  };

  Y.now = function () {
    if (!Y.on || !Y.paired) return Promise.resolve(false);
    if (Y.busy) { again = true; return Promise.resolve(false); }
    root.clearTimeout(timer); timer = 0;
    Y.busy = true; tell();
    return items(0).then(photos).then(files).then(art).then(tidy).then(function () {
      Y.problem = bad; Y.last = mem.last = Date.now();
      return keep();
    }).then(function () { return true; }, function (e) {
      Y.problem = e && e.kind ? e.message : "同步到一半停下來了，稍後會再試。";
      if (e && e.kind === "pair") { Y.paired = false; mem = null; S.meta("sync", null).catch(function () {}); }
      return false;
    }).then(function (ok) {
      Y.busy = false; tell();
      if (ok && again) { again = false; Y.soon(); }
      again = false;
      return ok;
    });
  };

  /** 和 Tallomi 連著、畫面開著：只問有沒有新的行程、新的項目（照片、檔案照原本的一分鐘一次）。 */
  function peek() {
    if (!Y.on || !Y.paired || Y.busy || !S.tal.sig || root.document.visibilityState !== "visible") return;
    Y.busy = true;
    items(0).then(null, function () { /* 連不到：平常的同步會說 */ }).then(function () { Y.busy = false; if (again) { again = false; Y.soon(); } });
  }

  /** 剛改了東西：等一下（連續打字時不會每次都送）再同步。 */
  Y.soon = function () {
    if (!Y.on || !Y.paired) return;
    root.clearTimeout(timer);
    timer = root.setTimeout(Y.now, 1500);
  };

  Y.pair = function (code, name) {
    mem = null;
    return call("sync/pair", { code: code, name: name }).then(function (r) {
      return r.json().catch(function () { throw fail("away", "電腦上的 Daybook 沒有在執行。"); }).then(function (d) {
        if (!d.token) throw fail("say", d.say || "沒有配對成功，再試一次。");
        mem = { token: d.token, epoch: "", rev: 0, pc: {}, pics: {}, last: 0 };
        Y.paired = true; Y.problem = "";
        return keep();
      });
    }).then(function () { return Y.now(); });
  };

  Y.forget = function () { S.setTal(null); S.meta("tal", null).catch(function () {}); mem = null; Y.paired = false; Y.last = 0; Y.problem = ""; return S.meta("sync", null).then(function () { tell(); }); };

  /** 開始；fn 在狀態變了的時候叫（fn("photo") = 拿到新照片）。 */
  Y.start = function (fn) {
    if (!Y.on) return Promise.resolve();
    tell = fn || tell;
    A = root.DaybookAlbum;
    A.pull = down;
    A.linked = function () { return Y.paired && root.navigator.onLine !== false; };
    A.moved = function () { Y.soon(); };
    return S.meta("sync").then(function (got) {
      if (got && got.token) { mem = got; mem.pics = mem.pics || {}; Y.paired = true; Y.last = mem.last || 0; }
      if (mem && mem.fmt !== C.FORMAT) { mem.fmt = C.FORMAT; mem.epoch = ""; }      // 這支手機剛換成認得新種類的版本：以前略過的要重拿一次
      return mem ? S.meta("tal").then(function (t) { S.setTal(t); }, function () { /* 沒有就等同步 */ }) : null;
    }).then(function () {
      root.setInterval(peek, 15000);
      root.addEventListener("online", function () { Y.now(); });
      root.document.addEventListener("visibilitychange", function () { if (root.document.visibilityState === "visible") Y.now(); });
      root.setInterval(function () { if (root.document.visibilityState === "visible") Y.now(); }, 60000);
      return Y.now();
    }).catch(function () { /* 沒有儲存空間：畫面上面已經說了 */ });
  };

  root.DaybookSync = Y;
})(typeof self !== "undefined" ? self : this);
