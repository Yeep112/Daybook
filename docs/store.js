/* Daybook 儲存：畫面只跟這裡拿資料、存資料。
 *
 * 兩種模式（看頁面裡有沒有 <meta name="daybook-pc">，那是電腦版的程式送頁面時加的）：
 *   pc    電腦版：資料存在這台電腦的資料夾，透過同一台電腦上的 Daybook 程式（/api，只聽 127.0.0.1）
 *   pwa   手機、瀏覽器：資料存在這台裝置的瀏覽器裡（IndexedDB）。這個模式不會連到任何地方。
 * 兩種模式存的都是 core.js 的項目，匯出的備份檔可以互相匯入（合併，不會蓋掉）。
 */
(function (root) {
  "use strict";
  var C = root.DaybookCore;
  var DB_NAME = "daybook", DB_VERSION = 1;

  var S = {
    mode: "pwa",
    device: "",
    map: {},                 // id → 項目（含已刪除的）
    info: {},                // 電腦版：版本、資料夾…
    problem: "",             // 存不進去時的白話原因（畫面上面那一條）
    _live: null,
    _listeners: [],
    _db: null,
    _key: "",
    _win: "w" + Math.random().toString(36).slice(2, 10),      // 這個視窗的代號：開了兩個視窗時，關掉一個不會讓程式以為全部關了
    _rev: 0,
    _channel: null
  };

  // ------------------------------------------------------------ 共用
  S.onChange = function (fn) { S._listeners.push(fn); };

  function changed(why) {
    S._live = null;
    S._listeners.forEach(function (fn) { try { fn(why); } catch (e) { /* 一個畫面壞了不能讓存檔跟著壞 */ } });
  }

  S.items = function () { return S._live || (S._live = C.live(S.map)); };

  S.today = function () { return C.ymd(new Date()); };

  S.ctx = function () { return { now: Date.now(), dev: S.device, today: S.today() }; };

  function setProblem(text) {
    if (S.problem === text) return;
    S.problem = text;
    changed("problem");
  }

  /** 存幾個項目（新增、修改、刪除都是這個）。畫面馬上更新，再寫進儲存。 */
  S.save = function (items) {
    var list = (items || []).filter(Boolean);
    if (!list.length) return Promise.resolve([]);
    var applied = C.merge(S.map, list, Date.now());
    if (!applied.length) return Promise.resolve([]);
    changed("save");
    return persist(applied).then(function () { setProblem(""); return applied; }, function (e) {
      setProblem(S.mode === "pc"
        ? "剛剛的修改還沒存進電腦：Daybook 的程式好像關掉了。請關掉這個視窗，重新打開 Daybook。"
        : "剛剛的修改存不進這台裝置（" + (e && e.message ? e.message : "儲存空間拒絕寫入") + "）。請先到「設定」匯出備份。");
      return applied;
    });
  };

  function persist(applied) { return S.mode === "pc" ? pcPut(applied) : idbPut(applied); }

  // ------------------------------------------------------------ 偏好（外觀…）：只存在這台裝置，不進備份檔
  S.getPref = function (key, def) {
    try { var v = root.localStorage.getItem("daybook." + key); return v === null ? def : v; } catch (e) { return def; }
  };
  S.setPref = function (key, value) {
    try { root.localStorage.setItem("daybook." + key, String(value)); } catch (e) { /* 存不了就算了：下次用預設 */ }
  };

  // ------------------------------------------------------------ 手機、瀏覽器：IndexedDB
  function idbOpen() {
    return new Promise(function (resolve, reject) {
      if (!root.indexedDB) { reject(new Error("這個瀏覽器沒有儲存空間可以用")); return; }
      var req;
      try { req = root.indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains("items")) db.createObjectStore("items", { keyPath: "id" });
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error("打不開儲存空間")); };
      req.onblocked = function () { reject(new Error("另一個分頁正在用舊版的儲存空間，請把它關掉")); };
    });
  }

  function idbRun(stores, mode, work) {
    return new Promise(function (resolve, reject) {
      var tx, out;
      try { tx = S._db.transaction(stores, mode); } catch (e) { reject(e); return; }
      tx.oncomplete = function () { resolve(out); };
      tx.onerror = tx.onabort = function () { reject(tx.error || new Error("寫入被中斷")); };
      out = work(tx);
    });
  }

  function idbAll() {
    return new Promise(function (resolve, reject) {
      var tx = S._db.transaction(["items"], "readonly"), req = tx.objectStore("items").getAll();
      req.onsuccess = function () { resolve(req.result || []); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function idbMeta(key, value) {
    if (arguments.length === 2) {
      return idbRun(["meta"], "readwrite", function (tx) { tx.objectStore("meta").put(value, key); });
    }
    return new Promise(function (resolve, reject) {
      var req = S._db.transaction(["meta"], "readonly").objectStore("meta").get(key);
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function idbPut(items) {
    if (!S._db) return Promise.reject(new Error("沒有儲存空間（無痕模式？）"));
    return idbRun(["items"], "readwrite", function (tx) {
      var st = tx.objectStore("items");
      items.forEach(function (it) { st.put(it); });
    }).then(function () {
      if (S._channel) { try { S._channel.postMessage("changed"); } catch (e) { /* 沒有別的分頁 */ } }
      askPersist();
    });
  }

  var asked = false;
  function askPersist() {                                    // 請瀏覽器不要自己清掉（加到主畫面的通常本來就不會清）
    if (asked || !root.navigator || !root.navigator.storage || !root.navigator.storage.persist) return;
    asked = true;
    try { root.navigator.storage.persist().catch(function () {}); } catch (e) { /* 不支援 */ }
  }

  S.persisted = function () {
    if (!root.navigator || !root.navigator.storage || !root.navigator.storage.persisted) return Promise.resolve(null);
    return root.navigator.storage.persisted().catch(function () { return null; });
  };

  function idbInit() {
    return idbOpen().then(function (db) {
      S._db = db;
      return idbMeta("device");
    }).then(function (dev) {
      if (typeof dev === "string" && /^[a-z0-9-]{3,40}$/.test(dev)) { S.device = dev; return null; }
      S.device = "m-" + C.newId().slice(0, 8);
      return idbMeta("device", S.device);
    }).then(idbAll).then(function (rows) {
      var pulled = [];
      S.map = {};
      C.merge(S.map, rows, Date.now(), pulled);
      if (pulled.length) idbPut(pulled).catch(function () {});     // 時鐘快太多的：拉回來的版本存起來，下次讀到的就一樣
      if (root.BroadcastChannel) {
        S._channel = new root.BroadcastChannel("daybook");
        S._channel.onmessage = function () {                 // 另一個分頁改了：重讀
          idbAll().then(function (again) { C.merge(S.map, again, Date.now()); changed("other-tab"); });
        };
      }
    }).catch(function (e) {
      S._db = null;
      S.device = "m-" + C.newId().slice(0, 8);
      S.problem = "這個瀏覽器現在不能存資料（" + (e && e.message ? e.message : "無痕模式？") + "）。寫的東西關掉就不見，請改用一般視窗，或加到主畫面再用。";
    });
  }

  // ------------------------------------------------------------ 電腦版：同一台電腦上的 Daybook 程式
  function api(path, body) {
    var opt = { method: body === undefined ? "GET" : "POST", headers: { "X-Daybook-Key": S._key }, cache: "no-store" };
    if (body !== undefined) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
    return root.fetch(path, opt).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  function pcPut(items) {
    return api("/api/put", { items: items }).then(function (res) { S._rev = res.rev; });
  }

  function pcInit() {
    return api("/api/items").then(function (res) {
      S.device = res.device;
      S.info = res.info || {};
      S._rev = res.rev;
      S.map = {};
      C.merge(S.map, res.items, Date.now());
    });
  }

  /** 電腦版：別台電腦透過同步資料夾帶進來的修改（視窗回到前面時問一次，不輪詢）。 */
  S.refresh = function () {
    if (S.mode !== "pc") return Promise.resolve(0);
    return api("/api/changes?rev=" + encodeURIComponent(S._rev)).then(function (res) {
      S._rev = res.rev;
      if (res.info) S.info = res.info;
      var n = C.merge(S.map, res.items || [], Date.now()).length;
      S.go = res.go || null;                                  // Yeep Hub 帶著資料打開（哪一天、哪個標籤）：畫面看完自己清掉
      if (n) changed("refresh");
      setProblem("");
      return n;
    }, function () {
      setProblem("連不到 Daybook 的程式：它好像關掉了。請關掉這個視窗，重新打開 Daybook。");
      return 0;
    });
  };

  S.pc = {
    alive: function () { return api("/api/alive", { w: S._win }).catch(function () {}); },
    bye: function () {
      try {
        root.fetch("/api/bye", { method: "POST", headers: { "X-Daybook-Key": S._key, "Content-Type": "application/json" }, keepalive: true,
                                 body: JSON.stringify({ w: S._win }) });
      } catch (e) { /* 視窗要關了 */ }
    },
    openFolder: function () { return api("/api/open-folder", {}); },
    pickFolder: function () { return api("/api/pick-folder", {}).then(function (res) { if (res.info) S.info = res.info; return res; }); },
    resetFolder: function () { return api("/api/reset-folder", {}).then(function (res) { if (res.info) S.info = res.info; return res; }); }
  };

  // ------------------------------------------------------------ 匯出、匯入
  S.exportText = function () {
    var now = new Date();
    return JSON.stringify(C.exportData(S.map, { when: C.ymd(now) + "T" + C.hm(now) + ":00", device: S.device }));
  };

  /** 匯入備份檔（合併：兩邊都有的留比較新的那一版）。回傳 { added, skipped }。 */
  S.importText = function (text) {
    var got = C.parseImport(text);
    return S.save(got.items).then(function (applied) { return { added: applied.length, skipped: got.skipped, total: got.items.length }; });
  };

  // ------------------------------------------------------------ 開始
  S.init = function () {
    var meta = root.document && root.document.querySelector('meta[name="daybook-pc"]');
    var key = meta ? meta.getAttribute("content") : "";
    if (key && key !== "__DAYBOOK_PC__") {
      S.mode = "pc";
      S._key = key;
      try {                                                   // 通行碼不留在網址上（重新整理靠 cookie）
        if (root.location.search && root.history && root.history.replaceState) root.history.replaceState(null, "", root.location.pathname + root.location.hash);
      } catch (e) { /* 不能改網址也沒關係 */ }
      return pcInit().catch(function () {
        S.problem = "連不到 Daybook 的程式。請關掉這個視窗，重新打開 Daybook。";
      });
    }
    S.mode = "pwa";
    return idbInit();
  };

  root.DaybookStore = S;
})(typeof self !== "undefined" ? self : this);
