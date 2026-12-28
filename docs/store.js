/* Daybook 儲存：畫面只跟這裡拿資料、存資料。
 *
 * 兩種模式（看頁面裡有沒有 <meta name="daybook-pc">，那是電腦版的程式送頁面時加的）：
 *   pc    電腦版：資料存在這台電腦的資料夾，透過同一台電腦上的 Daybook 程式（/api，只聽 127.0.0.1）
 *   pwa   手機、瀏覽器：資料存在這台裝置的瀏覽器裡（IndexedDB）。這個模式不會連到任何地方。
 * 兩種模式存的都是 core.js 的項目，匯出的備份檔可以互相匯入（合併，不會蓋掉）。
 */
(function (root) {
  "use strict";
  var C = root.DaybookCore, P = root.DaybookPics;
  var DB_NAME = "daybook", DB_VERSION = 2;                      // 2：多一格 pics（照片）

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
    _channel: null,
    _ui: null,               // 電腦版的偏好（外觀…）：程式存在 settings.json，送頁面時一起帶過來
    _held: {},               // 選好、還沒按「記下來」的照片
    tal: { sig: "", at: 0, phone: 0, items: [] }            // 使用者自己的 Tallomi 的行程（daybook/tallomi.py；sig 是空的 = 沒有連著）。只給畫面看：不是項目、不進備份檔
  };

  S.setTal = function (raw) {
    var on = !!(raw && raw.sig);
    if (!on && !S.tal.sig) return;
    S.tal = on ? { sig: String(raw.sig).slice(0, 80), at: +raw.at || 0, phone: +raw.phone || 0, items: C.cleanOuter(raw.items) } : { sig: "", at: 0, phone: 0, items: [] };
    changed("tal");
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

  /** 從電腦同步進來的：併進來、存好；畫面用 "sync" 分得出來不是自己剛打的。 */
  S.take = function (items) {
    var applied = C.merge(S.map, items || [], Date.now());
    if (!applied.length) return Promise.resolve(applied);
    changed("sync");
    return idbPut(applied).then(function () { return applied; });
  };
  S.meta = function () { return S._db ? idbMeta.apply(null, arguments) : Promise.reject(new Error("沒有儲存空間")); };
  S.hasPic = function (id) { return getPic(id).then(function (r) { return !!r; }); };
  S.storePic = function (pic) { return putPic(pic); };

  function persist(applied) { return S.demo ? Promise.resolve() : S.mode === "pc" ? pcPut(applied) : idbPut(applied); }

  // ------------------------------------------------------------ 偏好（外觀…）：只存在這台裝置，不進備份檔
  function readUi() {                                         // 電腦版每次的埠不一樣，瀏覽器記不住，所以由程式記
    var m = root.document && root.document.querySelector('meta[name="daybook-ui"]');
    try { S._ui = JSON.parse(m.getAttribute("content")); } catch (e) { S._ui = null; }
    if (!S._ui || typeof S._ui !== "object") S._ui = null;
  }
  readUi();

  // 示範（網址 ?demo，只有網站版）：全部只在記憶體，不碰這台裝置上真的資料和偏好
  (function () {
    var m = root.document && root.document.querySelector('meta[name="daybook-pc"]');
    S.demo = !!(m && m.getAttribute("content") === "__DAYBOOK_PC__" && /[?&]demo\b/.test((root.location || {}).search || ""));
  })();
  var demoUi = {};

  S.getPref = function (key, def) {
    if (S.demo) return Object.prototype.hasOwnProperty.call(demoUi, key) ? demoUi[key] : def;
    if (S._ui) return Object.prototype.hasOwnProperty.call(S._ui, key) ? S._ui[key] : def;
    try { var v = root.localStorage.getItem("daybook." + key); return v === null ? def : v; } catch (e) { return def; }
  };
  S.setPref = function (key, value) {
    if (S.demo) { demoUi[key] = String(value); return; }
    if (S._ui) { S._ui[key] = String(value); api("/api/prefs", { k: key, v: String(value) }).catch(function () {}); return; }
    try { root.localStorage.setItem("daybook." + key, String(value)); } catch (e) { /* 存不了就算了：下次用預設 */ }
  };

  // ------------------------------------------------------------ 手機、瀏覽器：IndexedDB
  /** iPhone 的 Safari 偶爾打開儲存空間卻一直不回應（畫面就停在空白）：等一下沒有回應就再開一次，誰先好用誰。 */
  function idbOpen() {
    return new Promise(function (resolve, reject) {
      var tries = 0, done = false, timer = 0;
      function end(fn) { return function (v) { if (done) { if (v && v.close) v.close(); return; } done = true; root.clearTimeout(timer); fn(v); }; }
      function again() {
        if (done) return;
        if (tries === 4) { end(reject)(new Error("儲存空間沒有回應，請把 Daybook 關掉再開一次")); return; }
        tries++;
        S.stage = "open " + tries;
        idbTry().then(end(resolve), end(reject));
        timer = root.setTimeout(again, 2500);
      }
      again();
    });
  }

  function idbTry() {
    return new Promise(function (resolve, reject) {
      if (!root.indexedDB) { reject(new Error("這個瀏覽器沒有儲存空間可以用")); return; }
      var req;
      try { req = root.indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains("items")) db.createObjectStore("items", { keyPath: "id" });
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
        if (!db.objectStoreNames.contains("pics")) db.createObjectStore("pics", { keyPath: "id" });
      };
      req.onsuccess = function () {                          // 打開了還要真的讀得到才算好：iPhone 的 Safari 偶爾打開成功、第一次讀卻永遠沒回應（v0.10.0）
        var db = req.result, one;
        db.onversionchange = function () { db.close(); };
        S.stage += " read";
        try { one = db.transaction(["meta"], "readonly").objectStore("meta").get("device"); } catch (e) { reject(e); return; }
        one.onsuccess = function () { resolve(db); };
        one.onerror = function () { reject(one.error || new Error("讀不到儲存空間")); };
      };
      req.onerror = function () { reject(req.error || new Error("打不開儲存空間")); };
      req.onblocked = function () { reject(new Error("另一個分頁正在用舊版的儲存空間，請把它關掉")); };
    });
  }

  /** 送出就 commit：畫面先顯示、硬碟慢幾毫秒，這時關掉頁面會漏存（v0.6.0 量過：60 次漏 10 次）。work 會等回應再送的（游標）要給 later。 */
  function idbRun(stores, mode, work, later) {
    return new Promise(function (resolve, reject) {
      var tx, out;
      try { tx = S._db.transaction(stores, mode); } catch (e) { reject(e); return; }
      tx.oncomplete = function () { resolve(out); };
      tx.onerror = tx.onabort = function () { reject(tx.error || new Error("寫入被中斷")); };
      out = work(tx);
      if (mode === "readwrite" && !later && tx.commit) try { tx.commit(); } catch (e) { /* 舊的瀏覽器自己會寫完，只是慢一點 */ }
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
      S.stage = "device";
      return idbMeta("device");
    }).then(function (dev) {
      if (typeof dev === "string" && /^[a-z0-9-]{3,40}$/.test(dev)) { S.device = dev; return null; }
      S.device = "m-" + C.newId().slice(0, 8);
      return idbMeta("device", S.device);
    }).then(function () { S.stage = "items"; return idbAll(); }).then(function (rows) {
      var pulled = [];
      S.stage = "";
      S.map = {};
      C.merge(S.map, rows, Date.now(), pulled);
      if (pulled.length) idbPut(pulled).catch(function () {});     // 時鐘快太多的：拉回來的版本存起來，下次讀到的就一樣
      sweepPics().catch(function () {});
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

  // ------------------------------------------------------------ 照片：{ id, full, thumb }，內容寫了就不改
  S.holdPic = function (pic) { S._held[pic.id] = pic; };

  /** 把選好的照片真的存起來（日誌存之前叫：先有照片、再有指到它的日誌）。 */
  S.keepPics = function (ids) {
    if (S.demo) return Promise.resolve();
    return ids.filter(function (id) { return S._held[id]; }).reduce(function (before, id) {
      return before.then(function () { return putPic(S._held[id]); }).then(function () { delete S._held[id]; });
    }, Promise.resolve());
  };

  function putPic(pic) {
    if (S.demo) { S.holdPic(pic); return Promise.resolve(); }
    if (S.mode === "pc") {
      return Promise.all([P.base64(pic.full), P.base64(pic.thumb)]).then(function (b) { return api("/api/pic", { id: pic.id, full: b[0], thumb: b[1] }); });
    }
    if (!S._db) return Promise.reject(new Error("沒有儲存空間（無痕模式？）"));
    return Promise.all([pic.full ? P.buffer(pic.full) : null, P.buffer(pic.thumb)]).then(function (b) {      // 沒有 full：從電腦來的舊照片，手機只留縮圖
      return idbRun(["pics"], "readwrite", function (tx) { tx.objectStore("pics").put({ id: pic.id, full: b[0], thumb: b[1], at: Date.now() }); }).then(function () { if (S.onPic) S.onPic(pic.id, !!b[0]); });
    });
  }

  function getPic(id) {                                       // 手機
    return new Promise(function (resolve, reject) {
      if (!S._db) { resolve(null); return; }
      var req = S._db.transaction(["pics"], "readonly").objectStore("pics").get(id);
      req.onsuccess = function () { resolve(req.result || null); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function blobFrom(path) {
    return root.fetch(path, { headers: { "X-Daybook-Key": S._key }, cache: "no-store" }).then(function (r) { return r.ok ? r.blob() : null; });
  }

  // 手機的原圖十天沒打開會拿掉、只留縮圖（files.js）：點開時再向電腦拿
  S.fetchFull = null;                                         // sync.js 接上
  S.picKeys = function () {
    return !S._db ? Promise.resolve([]) : new Promise(function (resolve, reject) {
      var req = S._db.transaction(["pics"], "readonly").objectStore("pics").getAllKeys();
      req.onsuccess = function () { resolve(req.result || []); };
      req.onerror = function () { reject(req.error); };
    });
  };
  S.picFull = function (id) { return getPic(id).then(function (r) { return (r && r.full) || null; }); };
  function swapFull(id, full) {                               // 換掉原圖那一格；縮圖一定留著
    return idbRun(["pics"], "readwrite", function (tx) {
      var st = tx.objectStore("pics"), req = st.get(id);
      req.onsuccess = function () { var r = req.result; if (r && r.thumb) { r.full = full; st.put(r); } };
    }, true);
  }
  S.dropFull = function (id) { return swapFull(id, null); };

  /** 照片（small：縮圖）→ Blob；這台裝置沒有（還沒同步到）→ null。here：只看這台裝置，不要去電腦拿。 */
  S.pic = function (id, small, here) {
    var held = S._held[id];
    if (held) return Promise.resolve(small ? held.thumb : held.full);
    if (S.mode === "pc") return blobFrom("/api/pic?id=" + id + (small ? "&s=1" : ""));
    return getPic(id).then(function (r) {
      var b = r && (small ? r.thumb : r.full);
      if (b || small || here || !r || !S.fetchFull) return b ? new root.Blob([b], { type: "image/jpeg" }) : null;
      return S.fetchFull(id).then(function (blob) {
        return blob ? P.buffer(blob).then(function (full) { return swapFull(id, full); }).then(function () { if (S.onPic) S.onPic(id, true); }).catch(function () { /* 手機滿了：這次還是看得到 */ }).then(function () { return blob; }) : null;
      });
    });
  };
  /** 印出來、存成檔案用：拿不到原圖就用縮圖。 */
  S.picAny = function (id) { return S.pic(id).catch(function () { return null; }).then(function (b) { return b || S.pic(id, true); }); };

  /** 沒有日誌在用、超過 7 天的照片清掉（刪掉日誌後還能復原一陣子）。只有手機做；電腦的資料夾可能還在同步，不自動刪。 */
  function sweepPics() {
    var used = C.picsUsed(S.map), old = Date.now() - 7 * 86400000;
    return idbRun(["pics"], "readwrite", function (tx) {
      var req = tx.objectStore("pics").openCursor();
      req.onsuccess = function () {
        var cur = req.result;
        if (!cur) return;
        if (!used[cur.key] && cur.value.at < old) cur.delete();
        cur.continue();
      };
    }, true);
  }

  // ------------------------------------------------------------ 背景圖片：只在這台裝置，不進備份檔
  var demoBg = null;
  S.background = function () {
    if (S.demo) return Promise.resolve(demoBg);                 // 示範：只放在記憶體，關掉就沒有
    if (S.mode === "pc") return blobFrom("/api/background");
    return S._db ? idbMeta("background").then(function (b) { return b ? new root.Blob([b], { type: "image/jpeg" }) : null; }) : Promise.resolve(null);
  };
  S.setBackground = function (blob) {
    if (S.demo) { demoBg = blob; return Promise.resolve(); }
    if (S.mode === "pc") return (blob ? P.base64(blob) : Promise.resolve("")).then(function (b) { return api("/api/background", { full: b }); });
    if (!S._db) return Promise.reject(new Error("沒有儲存空間（無痕模式？）"));
    return (blob ? P.buffer(blob) : Promise.resolve(null)).then(function (b) { return idbMeta("background", b); });
  };

  // ------------------------------------------------------------ 電腦版：同一台電腦上的 Daybook 程式
  function api(path, body) {
    var opt = { method: body === undefined ? "GET" : "POST", headers: { "X-Daybook-Key": S._key }, cache: "no-store" };
    if (body !== undefined) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); opt.keepalive = opt.body.length < 20000; }      // 關視窗的那一刻也送得完（瀏覽器規定 64 KB 以內）
    return root.fetch(path, opt).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  S.call = api; S.blob = blobFrom;                            // album.js 用同一條路（只連自己這台）

  function pcPut(items) {
    var sent = api("/api/put", { items: items }).then(function (res) { S._rev = res.rev; });
    var both = Promise.all([S._putting, sent.then(null, function () {})]);
    S._putting = both;
    both.then(function () { if (S._putting === both) S._putting = null; });
    return sent;
  }
  /** 等還沒寫進電腦的都寫完（v0.37.0）。電腦那邊只給「有哪一筆在用」的檔：剛放進去的圖，那一筆還沒寫到就去拿，會拿到「沒有」、畫面誤說「截圖在電腦上」。
   *  先讓一步再看：存檔是先重畫、後送出（S.save），重畫當下 _putting 還沒有這一次的。 */
  function putDone() { return Promise.resolve().then(function () { return S._putting; }); }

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

  /** 電腦版：Tallomi 的行程有沒有變（幾個小檔的時間，很輕）；手機剛同步進來的、Tallomi 要這裡打開的那一天，也順便知道。 */
  S.askTal = function () {
    if (S.mode !== "pc") return Promise.resolve(null);
    return api("/api/tallomi?sig=" + encodeURIComponent(S.tal.sig)).then(function (r) {
      if (r.sig !== S.tal.sig) S.setTal(r);
      return (r.sig && r.rev > S._rev ? S.refresh() : Promise.resolve(0)).then(function () { if (r.go) S.go = r.go; return r.go || null; });
    }, function () { return null; });
  };

  S.pc = {
    tallomi: function (want) { return api("/api/tallomi", want); },
    alive: function () {
      return api("/api/alive", { w: S._win }).then(function (r) { if (S.artSeen !== undefined && r.art !== undefined && r.art !== S.artSeen && S.onArt) S.onArt(); if (r.rev > S._rev) return S.refresh(); }).catch(function () {});     // 手機剛同步進來的
    },
    background: function (on) { return api("/api/background-run", { on: on }).then(function (r) { S.info = r.info; }); },
    openIn: function (app, sample) { return api("/api/open-in", { app: app, sample: sample }); },
    template: function (name, blob) { return (blob ? P.base64(blob) : Promise.resolve("")).then(function (b) { 
      return root.fetch("/api/template", { method: "POST", headers: { "X-Daybook-Key": S._key, "Content-Type": "application/json" }, body: JSON.stringify({ name: name || "", data: b }) });
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok || j.error) throw new Error(j.error || "這份不能當範本"); S.info = j.info; }); }); },
    pptx: function (f, lit) {                                    // lit：一篇文獻三頁（{ id, pages: [{ title, sub, lines, pics }], look }，v0.30.0），走另一個位址 /api/pptx-lit
      return root.fetch(lit ? "/api/pptx-lit" : "/api/pptx", { method: "POST", headers: { "X-Daybook-Key": S._key, "Content-Type": "application/json" }, body: JSON.stringify(f) }).then(function (r) {
        if (r.ok) return r.blob();
        return r.json().then(function (d) { throw new Error(d.error || "簡報做不出來"); });
      });
    },
    magic: function (tag) { return api("/api/magic?tag=" + encodeURIComponent(tag)).then(function (r) { return r.steps || []; }); },
    fileGet: function (id) { return putDone().then(function () { return blobFrom("/api/file?id=" + id); }); },
    file: function (blob, name, id) {                            // 放一個檔進來：直接送內容，不轉成文字（大檔才不會卡）
      return root.fetch("/api/file", { method: "POST", headers: { "X-Daybook-Key": S._key, "X-Daybook-Name": encodeURIComponent(name), "X-Daybook-Id": id || "", "Content-Type": "application/octet-stream" }, body: blob })
        .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.say || "存不進資料夾"); return d; }); });
    },
    openLink: function (url) { return api("/api/open-link", { url: url }); },
    fileLink: function () { return api("/api/file-link", {}); },
    fileOpen: function (id, how) { return api("/api/file-open", { id: id, how: how || "" }); },
    files: function () { return api("/api/files"); },
    dropFiles: function (ids) { return api("/api/files", { ids: ids }); },
    photos: function () { return api("/api/photos"); },
    dropPhotos: function (ids) { return api("/api/photos", { ids: ids }); },
    phone: function (what, id) { return what ? api("/api/phone", { do: what, id: id || "" }) : api("/api/phone"); },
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
  /** 備份檔（照片一起）。一張一張接上去，照片多的時候才不會一次佔掉太多記憶體。 */
  /** files：要一起放進去的附檔代號（使用者勾了才有；files.js 的 packable）。 */
  S.exportBlob = function (files) {
    var now = new Date();
    var text = JSON.stringify(C.exportData(S.map, { when: C.ymd(now) + "T" + C.hm(now) + ":00", device: S.device }));
    var parts = [text.slice(0, -1), ',"pics":{'], first = true;
    S.left = 0;                                               // 原圖不在這支手機上、沒放進備份的張數
    return Object.keys(C.picsUsed(S.map)).reduce(function (before, id) {
      return before.then(function () { return Promise.all([S.pic(id, false, true), S.pic(id, true)]); }).then(function (b) {
        if (!b[0] || !b[1]) { if (b[1]) S.left++; return null; }
        return Promise.all([P.base64(b[0]), P.base64(b[1])]).then(function (t) {
          parts.push(new root.Blob([(first ? "" : ",") + JSON.stringify(id) + ":" + JSON.stringify({ full: t[0], thumb: t[1] })]));
          first = false;
        });
      });
    }, Promise.resolve()).then(function () {
      if (!files || !files.length) return null;
      parts.push('},"files":{');
      first = true;
      return files.reduce(function (before, id) {
        return before.then(function () { return root.DaybookFiles.body(id); }).then(function (b) {
          if (!b) throw new Error("有一個附檔讀不出來，再試一次");
          return P.base64(b);
        }).then(function (t) { parts.push(new root.Blob([(first ? "" : ",") + JSON.stringify(id) + ':"' + t + '"'])); first = false; });
      }, Promise.resolve());
    }).then(function () {
      parts.push("}}");
      return new root.Blob(parts, { type: "application/json" });
    });
  };

  /** 匯入備份檔（合併：兩邊都有的留比較新的那一版）。回傳 { added, skipped }。 */
  S.importText = function (text) {
    var got;
    try { got = C.parseImport(text); } catch (e) { return Promise.reject(e); }
    return Object.keys(got.pics).reduce(function (before, id) {
      return before.then(function () { return S.pic(id, true); }).then(function (have) {
        if (have) return null;
        var p = got.pics[id];
        return putPic({ id: id, full: P.fromBase64(p.full), thumb: P.fromBase64(p.thumb) });
      });
    }, Promise.resolve()).then(function () {
      var bad = [], n = 0;                                    // 附檔放不進來（空間不夠、內容壞了）：日誌照樣匯入，最後說是哪幾個
      return Object.keys(got.files).reduce(function (before, id) {
        var f = got.files[id];
        return before.then(function () { return root.DaybookFiles.restore(id, f.n, f.data); }).then(function () { n++; delete got.files[id]; }, function () { bad.push(f.n); });
      }, Promise.resolve()).then(function () { return S.save(got.items); }).then(function (applied) { return { added: applied.length, skipped: got.skipped, total: got.items.length, files: n, bad: bad }; });
    });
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
    if (S.demo) { S.device = "demo"; return root.DaybookDemo.load(S); }
    return idbInit();
  };

  root.DaybookStore = S;
})(typeof self !== "undefined" ? self : this);
