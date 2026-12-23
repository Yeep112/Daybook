/* 示範：網址後面加 ?demo（只有網站／手機版有）。內容全部是編的，只在記憶體裡，關掉就沒有；不讀也不寫這台裝置上真的日誌。
 * 日期跟著今天走。照片是用程式畫的示意圖。 */
(function (root) {
  "use strict";
  var C = root.DaybookCore, P = root.DaybookPics, doc = root.document;

  function canvas(paint) {
    var c = doc.createElement("canvas");
    c.width = 960; c.height = 720;
    paint(c.getContext("2d"));
    return new Promise(function (ok) { c.toBlob(ok, "image/png"); }).then(P.shrink);
  }
  function poly(g, pts, color) { g.fillStyle = color; g.beginPath(); pts.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.closePath(); g.fill(); }

  function flake(g) {                                          // 光學顯微鏡看到的樣品（示意）
    g.fillStyle = "#6a5a8e"; g.fillRect(0, 0, 960, 720);
    poly(g, [[250, 180], [640, 130], [730, 400], [520, 590], [230, 480]], "#7fa6b8");
    poly(g, [[360, 250], [600, 230], [640, 380], [430, 450]], "#a9c46c");
    [[80, 330, 330, 34], [610, 300, 330, 34], [420, 40, 34, 220], [520, 430, 34, 270]].forEach(function (r) { g.fillStyle = "#e9c84a"; g.fillRect(r[0], r[1], r[2], r[3]); });
    g.fillStyle = "#fff"; g.fillRect(740, 650, 150, 8); g.font = "34px sans-serif"; g.fillText("10 µm", 765, 635);
  }
  function curve(g) {                                          // 電阻對溫度（示意）
    var x, t, y;
    g.fillStyle = "#fff"; g.fillRect(0, 0, 960, 720);
    g.strokeStyle = "#1c2a33"; g.lineWidth = 4; g.strokeRect(130, 60, 770, 540);
    g.strokeStyle = "#d8455f"; g.lineWidth = 6; g.beginPath();
    for (x = 0; x <= 770; x += 5) { t = x / 77; y = (0.55 + t * 0.035) / (1 + Math.exp(-(t - 3) * 9)); if (x) g.lineTo(130 + x, 580 - y * 480); else g.moveTo(130, 580 - y * 480); }
    g.stroke();
    g.fillStyle = "#1c2a33"; g.font = "32px sans-serif";
    ["0", "2", "4", "6", "8", "10"].forEach(function (s, i) { g.fillText(s, 120 + i * 154, 642); });
    g.fillText("T (K)", 480, 700); g.save(); g.translate(70, 380); g.rotate(-Math.PI / 2); g.fillText("R (kΩ)", 0, 0); g.restore();
  }

  /** 把示範的內容放進 S（store.js）。 */
  function load(S) {
    return Promise.all([canvas(flake), canvas(curve)]).then(function (pics) {
      var today = S.today(), monday = C.weekOf(today).from, k = 0, list = [];
      pics.forEach(S.holdPic);
      function ctx() { k++; return { now: Date.now() - 3600000 + k * 1000, dev: "demo", today: today }; }
      function day(n) { return C.addDays(today, n); }
      function todo(text, date, f) { var t = C.makeTodo({ text: text, date: date, rep: (f || {}).rep }, ctx()); list.push(f && f.done ? C.edit(t, { done: true, doneOn: f.done }, ctx()) : t); }
      function note(text, d, time, kind, f) { f = f || {}; list.push(C.makeNote({ text: text, date: d, time: time, kind: kind, pics: f.pics, caps: f.caps }, ctx())); }
      var cap0 = {}, cap1 = {};
      cap0[pics[0].id] = "鍍完電極：四個接點都接得上";
      cap1[pics[1].id] = "降溫曲線：3 K 附近電阻掉到零";
      todo("寄組會的投影片", day(-1));
      todo("量 #A012 的磁場掃描", today);
      todo("訂手套和無塵紙", today);
      todo("換液氮", day(1), { rep: "week" });
      todo("鍍 #B034 的電極", day(4));
      todo("#A012 的圖重畫", "");
      todo("#A012 打線", day(-2), { done: day(-2) });
      todo("整理上週的數據", today, { done: today });
      note("#A012 轉移完成，hBN 有一點小氣泡，避開就好。", day(-9), "16:20", "exp");
      note("#A012 蒸鍍 Cr 5 nm／Au 50 nm，lift-off 很乾淨。", day(-3), "14:10", "exp", { pics: [pics[0].id], caps: cap0 });
      note("組會：老師建議先量小電流，確認沒有加熱再往上加。", day(-1), "15:00", "meet");
      note("#A012 降到 1.5 K，3 K 附近電阻掉到零！", today, "10:40", "exp", { pics: [pics[1].id], caps: cap1 });
      note("想試試看把 #B034 的接點做寬一點，比較接觸電阻。", today, "13:15", "idea");
      list.push(C.makePage({ title: "降溫前檢查", text: "接地線接好\n確認液氦液位\n先用小電流測每一組接點", pin: true }, ctx()));
      note("#C007 氣泡太多，接點只通了一個。", day(-20), "11:30", "exp");
      list.push(C.closeWrite({}, "C007", "氣泡太多，沒有量。下一顆轉移時放慢。", ctx()));
      list.push(C.planWrite({}, C.addDays(monday, -7), { now: "#A012 蒸鍍完成", next: "#A012 降溫，看有沒有超導" }, ctx()));
      list.push(C.planWrite({}, monday, { now: "#A012 量到超導，Tc 大約 3 K", next: "量磁場掃描\n#B034 鍍電極" }, ctx()));
      S.map = {};
      C.merge(S.map, list, Date.now());
      S.demoMagic = function (tag) {
        return tag.toUpperCase() !== "A012" ? [] : [["Marker 1", "Cr 5 / Au 45", -8, "11:00"], ["RIE", "CHF3+O2 18 s，over-etch 3 nm", -4, "17:30"], ["Contact 1", "Cr 5 / Au 50", -3, "14:00"]]
          .map(function (m) { return { date: day(m[2]), time: m[3], what: m[0], text: m[1], who: "" }; });
      };
    });
  }

  root.DaybookDemo = { load: load };
})(typeof self !== "undefined" ? self : this);
