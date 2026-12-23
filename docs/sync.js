/* 手機 ↔ 自己的電腦同步。只有「從自己電腦的 Daybook 打開的那一份」才有（頁面上 daybook-sync 是 1）；公開網站上這個檔什麼都不做。
 * 只連送這一頁的那台電腦（同一個網址，CSP 也只准這樣）。電腦沒開、沒有網路：照樣能用，連上再補。
 *
 * 記得「電腦那邊每一項是哪一版」（pc：id → 時間|誰改的），和自己的不一樣就送過去；所以中途斷掉、送兩次都不會怎樣。
 * 合併的規則和備份檔、同步資料夾一樣（core.js 的 merge：同一項留比較新的那一版）。
 */
(function (root) {
  "use strict";
  var S = root.DaybookStore, C = root.DaybookCore, P = root.DaybookPics;
  var meta = root.document && root.document.querySelector('meta[name="daybook-sync"]');
  var Y = { on: !!meta && meta.getAttribute("content") === "1", paired: false, busy: false, last: 0, problem: "", left: 0 };
  var mem = null, timer = 0, again = false, tell = function () {};
  var CHUNK = 1500000;                                          // 一次最多送這麼多字

  function stamp(it) { return it.u + "|" + it.by; }

  function call(path, body, wait) {
    var ctl = root.AbortController ? new root.AbortController() : null, t = ctl ? root.setTimeout(function () { ctl.abort(); }, wait || 20000) : 0;
    var opt = { method: body ? "POST" : "GET", headers: { "X-Daybook-Phone": (mem && mem.token) || "pair" }, cache: "no-store" };
    if (ctl) opt.signal = ctl.signal;
    if (body) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
    return root.fetch(path, opt).then(function (r) { root.clearTimeout(t); return r; }, function () {
      root.clearTimeout(t);
      throw fail("away", root.navigator.onLine === false ? "現在沒有網路。連上之後會自己同步。" : "連不到電腦：電腦沒開、在睡眠，或手機的 Tailscale 沒開。連上之後會自己同步。");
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
    return call("sync/run", { epoch: mem.epoch, rev: mem.rev, items: list, base: base }, 60000).then(json).then(function (got) {
      if (got.full) { mem.pc = {}; mem.pics = {}; }             // 電腦重開過、或換了資料夾：以它現在有的重新對一次
      list.forEach(function (it) { mem.pc[it.id] = stamp(it); });
      (got.items || []).forEach(function (raw) {                // 電腦那邊比較舊的（時鐘不一樣被拉回來）不算，免得一直重送
        var it = C.clean(raw);
        if (it && !(sent[it.id] && it.u < sent[it.id].u)) mem.pc[it.id] = stamp(it);
      });
      mem.epoch = got.epoch; mem.rev = got.rev;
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

  function photos() {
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
            return Promise.all([S.pic(id), S.pic(id, true)]).then(function (b) { return Promise.all([P.base64(b[0]), P.base64(b[1])]); })
              .then(function (b) { return call("sync/pic", { id: id, full: b[0], thumb: b[1] }, 90000); }).then(json).then(function () { mem.pics[id] = 1; });
          }
          if (missing[id]) return null;                         // 兩邊都還沒有（在第三台上）：下次再問
          if (here) { mem.pics[id] = 1; return null; }
          return Promise.all([call("sync/pic?s=1&id=" + id, null, 60000), call("sync/pic?id=" + id, null, 90000)]).then(function (rs) {
            if (!rs[0].ok || !rs[1].ok) return null;
            return Promise.all([rs[0].blob(), rs[1].blob()]).then(function (b) { return S.storePic({ id: id, thumb: b[0], full: b[1] }); }).then(function () { mem.pics[id] = 1; tell("photo"); });
          });
        });
      });
    }).then(function () { Y.left = 0; return keep(); }, function (e) { Y.left = 0; return keep().then(function () { throw e; }); });
  }

  Y.now = function () {
    if (!Y.on || !Y.paired) return Promise.resolve(false);
    if (Y.busy) { again = true; return Promise.resolve(false); }
    root.clearTimeout(timer); timer = 0;
    Y.busy = true; tell();
    return items(0).then(photos).then(function () {
      Y.problem = ""; Y.last = mem.last = Date.now();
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

  Y.forget = function () { mem = null; Y.paired = false; Y.last = 0; Y.problem = ""; return S.meta("sync", null).then(function () { tell(); }); };

  /** 開始；fn 在狀態變了的時候叫（fn("photo") = 拿到新照片）。 */
  Y.start = function (fn) {
    if (!Y.on) return Promise.resolve();
    tell = fn || tell;
    return S.meta("sync").then(function (got) {
      if (got && got.token) { mem = got; mem.pics = mem.pics || {}; Y.paired = true; Y.last = mem.last || 0; }
      root.addEventListener("online", function () { Y.now(); });
      root.document.addEventListener("visibilitychange", function () { if (root.document.visibilityState === "visible") Y.now(); });
      root.setInterval(function () { if (root.document.visibilityState === "visible") Y.now(); }, 60000);
      return Y.now();
    }).catch(function () { /* 沒有儲存空間：畫面上面已經說了 */ });
  };

  root.DaybookSync = Y;
})(typeof self !== "undefined" ? self : this);
