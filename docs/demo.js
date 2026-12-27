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

  function sea(g) {                                            // 海邊日落（示意）
    var k = g.createLinearGradient(0, 0, 0, 430);
    k.addColorStop(0, "#5b6fb8"); k.addColorStop(.6, "#f08a7a"); k.addColorStop(1, "#ffd08a");
    g.fillStyle = k; g.fillRect(0, 0, 960, 430);
    g.fillStyle = "#fff1c9"; g.beginPath(); g.arc(620, 400, 74, 0, 7); g.fill();
    g.fillStyle = "#3f5c94"; g.fillRect(0, 420, 960, 170);
    g.fillStyle = "#ffd9a0"; for (var i = 0; i < 9; i++) g.fillRect(620 - 86 + i * 6, 436 + i * 17, 172 - i * 12, 6);
    g.fillStyle = "#e8c9a0"; g.beginPath(); g.moveTo(0, 580); g.quadraticCurveTo(420, 520, 960, 610); g.lineTo(960, 720); g.lineTo(0, 720); g.fill();
  }
  function cake(g) {                                           // 草莓蛋糕（示意）
    g.fillStyle = "#fdeee6"; g.fillRect(0, 0, 960, 720);
    g.fillStyle = "#fff"; g.beginPath(); g.ellipse(480, 570, 350, 62, 0, 0, 7); g.fill();
    g.fillStyle = "#e9b577"; g.fillRect(240, 380, 480, 180); g.fillStyle = "#fff8ef"; g.fillRect(240, 452, 480, 28);
    g.beginPath(); g.moveTo(226, 390); g.lineTo(226, 330); g.quadraticCurveTo(480, 270, 734, 330); g.lineTo(734, 390);
    for (var i = 0; i < 8; i++) g.quadraticCurveTo(734 - i * 63.5 - 32, 390 + (i % 2 ? 64 : 34), 734 - (i + 1) * 63.5, 390); g.fill();
    for (i = 0; i < 5; i++) { g.fillStyle = "#d9354f"; g.beginPath(); g.moveTo(300 + i * 90, 236); g.quadraticCurveTo(350 + i * 90, 262, 300 + i * 90, 334); g.quadraticCurveTo(250 + i * 90, 262, 300 + i * 90, 236); g.fill(); g.fillStyle = "#4f9a57"; g.fillRect(280 + i * 90, 228, 40, 10); }
  }
  function bars(g) {                                           // 長條圖（示意）
    g.fillStyle = "#fff"; g.fillRect(0, 0, 960, 720);
    [3, 6, 11, 17, 14, 8, 5].forEach(function (n, i) { g.fillStyle = n === 17 ? "#d8455f" : "#9db4c9"; g.fillRect(120 + i * 108, 600 - n * 28, 74, n * 28); });
    g.fillStyle = "#1c2a33"; g.fillRect(100, 600, 790, 4); g.font = "28px sans-serif";
    ["7:30", "7:40", "7:50", "8:00", "8:10", "8:20", "8:30"].forEach(function (t, i) { g.fillText(t, 124 + i * 108, 644); });
  }
  function notes(g) {                                          // 便利貼（示意）
    g.fillStyle = "#e9e4da"; g.fillRect(0, 0, 960, 720);
    [["#ffe08a", 90, 120], ["#a8dcc0", 370, 200], ["#f5b3bf", 640, 110]].forEach(function (p) {
      g.fillStyle = p[0]; g.fillRect(p[1], p[2], 240, 240); g.fillStyle = "rgba(28,42,51,.55)";
      for (var i = 0; i < 4; i++) g.fillRect(p[1] + 28, p[2] + 52 + i * 42, i === 3 ? 100 : 184, 9);
    });
  }

  /** 把示範的內容放進 S（store.js）。 */
  function load(S) {
    var m = /[?&]demo=(\w+)/.exec((root.location || {}).search || ""), what = m && root.DaybookWords.has(m[1]) ? m[1] : "lab";
    S.setPref("use", what);
    return Promise.all((what === "life" ? [sea, cake] : what === "work" ? [bars, notes] : [flake, curve]).map(canvas)).then(function (pics) {
      var today = S.today(), monday = C.weekOf(today).from, k = 0, list = [];
      pics.forEach(S.holdPic);
      function ctx() { k++; return { now: Date.now() - 3600000 + k * 1000, dev: "demo", today: today }; }
      function day(n) { return C.addDays(today, n); }
      function todo(text, date, f) { var t = C.makeTodo({ text: text, date: date, rep: (f || {}).rep }, ctx()); if (f && f.top) t = C.edit(t, { top: today }, ctx()); list.push(f && f.done ? C.edit(t, { done: true, doneOn: f.done }, ctx()) : t); }
      function event(text, d, at, end, rep) { list.push(C.makeEvent({ text: text, date: d, at: at, end: end, rep: rep || "" }, ctx())); }
      function togo(text, d, due) { list.push(C[due ? "makeTodo" : "makeEvent"]({ text: text, date: d, cd: 1 }, { now: Date.now() - 12 * 86400000, dev: "demo", today: today })); }      // 倒數日：十二天前加的；due：截止日，記成待辦
      function note(text, d, time, kind, f) { f = f || {}; list.push(C.makeNote({ text: text, date: d, time: time, kind: kind, pics: f.pics, caps: f.caps, files: f.files }, ctx())); }
      function file(name, text) { var F = root.DaybookFiles, id = C.newId(), b = new root.Blob([text]); F.held[id] = { id: id, kind: "file", bytes: b.size, name: name, blob: b }; return { files: [{ id: id, n: name, s: b.size }] }; }
      if (what === "life") life(); else if (what === "work") work(); else lab();
      function closed(tag, text) { list.push(C.closeWrite({}, tag, text, ctx())); }
      function plan(from, now, next) { list.push(C.planWrite({}, from, { now: now, next: next }, ctx())); }
      function fixed(text, d, grp, amt, auto) {                  // 這個月過了的當作做完，下個月的排好
        var m = today.slice(0, 7), here = C.monthDay(m, d), late = here < today;
        [late ? [m, true] : null, [late ? C.shiftMonth(m, 1) : m, false]].forEach(function (x) {
          if (!x) return;
          var it = C.makeTodo({ text: text, date: C.monthDay(x[0], d), rep: "month", fix: { day: d, mon: x[0], amt: amt || undefined, grp: grp, auto: auto } }, ctx());
          list.push(x[1] ? C.edit(it, { done: true, doneOn: here }, ctx()) : it);
        });
      }
      function cap(i, text) { var o = {}; o[pics[i].id] = text; return o; }
      function life() {
        todo("繳電話費", day(-1));
        todo("買 #生日 蛋糕的蠟燭", today, { top: 1 });
        todo("運動 20 分鐘", today, { rep: "day" });
        todo("和小安吃晚餐", day(1));
        todo("訂 #旅行 的民宿", day(4));
        todo("想看的電影：海邊那一部", "");
        todo("洗床單", today, { done: today });
        todo("#旅行 買車票", day(-2), { done: day(-2) });
        event("看牙醫", today, "16:30"); event("和阿姨通電話", today, "20:00"); event("游泳課", C.addDays(monday, -19), "19:00", "20:30", "week");
        note("#旅行 決定去海邊兩天一夜！早上搭車，中午前到。", day(-8), "21:10", "log");
        note("第一次自己烤 #生日 蛋糕，邊邊有點焦，但是大家都吃完了。", day(-3), "19:40", "exp", { pics: [pics[1].id], caps: cap(1, "草莓放太多，擠不下") });
        note("和媽媽講了半小時電話，她把紅燒肉的做法寫給我了。", day(-1), "20:30", "meet", file("紅燒肉.txt", "五花肉切塊，冷水下鍋燙過\n冰糖炒到金黃色，下肉翻炒\n加醬油和水蓋過肉，小火一個小時\n"));
        note("#旅行 找到一個看得到日落的海邊，存起來。", today, "12:20", "idea", { pics: [pics[0].id], caps: cap(0, "就是這裡") });
        note("今天提早下班，走路回家，天空是粉紅色的。", today, "18:05", "log");
        note("#健身 辦了一個月的會員，只去了三次。", day(-20), "22:00", "log");
        togo("看日落的旅行", day(26));
        list.push(C.makePage({ title: "旅行打包", text: "[x] 車票\n[x] 充電線\n[ ] 薄外套\n[ ] 牙刷\n[ ] 相機" }, ctx()));
        list.push(C.makePage({ title: "出門前檢查", text: "1. 鑰匙、錢包、手機\n2. 關瓦斯\n3. 餵貓", pin: true }, ctx()));
        list.push(C.makePage({ title: "草莓蛋糕", text: "# 材料\n\n| 名稱 | 數量 | 備註 |\n| 雞蛋 | 4 顆 | 常溫 |\n| 麵粉 | 90 g | 過篩 |\n| 草莓 | 一盒 | 不要放太多 |\n\n# 做法\n1. 烤箱預熱 170 度\n2. 蛋白打到有小勾\n3. 拌進麵粉，動作輕一點\n4. 烤 25 分鐘" }, ctx()));
        fixed("房租", 5, "pay", 8000); fixed("電話費", 18, "pay", 499); fixed("定期定額", 16, "inv", 3000, 1);
        closed("健身", "下次先從散步開始就好。");
        plan(C.addDays(monday, -7), "#旅行 決定去海邊", "#旅行 訂車票\n做 #生日 蛋糕");
        plan(monday, "蛋糕大成功", "#旅行 收行李");
      }
      function work() {
        todo("回客戶的信", day(-1));
        todo("改 #報告 第二章", today, { top: 1 });
        todo("整理會議筆記", today);
        todo("每週進度會議", day(1), { rep: "week" });
        todo("交 #報告 初稿", day(4));
        todo("想學的試算表函數", "");
        todo("印講義", today, { done: today });
        todo("#報告 找五篇資料", day(-2), { done: day(-2) });
        event("面試新同事", today, "10:30", "11:30"); event("和客戶通電話", today, "16:00"); event("部門會議", C.addDays(monday, -19), "09:30", "10:30", "week");
        note("#報告 題目定了：早餐店怎麼把排隊時間變短。", day(-9), "16:20", "log");
        note("#報告 腦力激盪，先留三個想法。", day(-3), "14:10", "exp", { pics: [pics[1].id], caps: cap(1, "便利貼整理") });
        note("會議：先做簡單的版本，下週一給大家看。", day(-1), "15:00", "meet", file("會議紀錄.txt", "先做簡單的版本\n下週一給大家看\n問卷最多五題\n"));
        note("#報告 去店裡數了一個小時：八點整最多人。", today, "10:40", "exp", { pics: [pics[0].id], caps: cap(0, "排隊人數，每 10 分鐘數一次") });
        note("也許可以讓客人先在手機上點？", today, "13:15", "idea");
        note("#迎新 活動結束，來了 42 個人。", day(-20), "18:30", "log");
        togo("新版上線", day(18));
        list.push(C.makePage({ title: "上線前檢查", text: "[x] 文案看過\n[x] 手機版看過\n[ ] 備份\n[ ] 通知客服" }, ctx()));
        list.push(C.makePage({ title: "開會前準備", text: "1. 看上次的決定\n2. 寫下這週做了什麼\n3. 想好要大家幫忙的事", pin: true }, ctx()));
        fixed("交月報", 28, "", 0); fixed("軟體訂閱", 10, "pay", 330, 1);
        closed("迎新", "點心準備太少，下次多三成。");
        plan(C.addDays(monday, -7), "#報告 題目定案", "#報告 到店裡觀察");
        plan(monday, "找到最擠的時段", "寫完 #報告 初稿");
      }
      function lab() {
        var cap0 = {}, cap1 = {};
        cap0[pics[0].id] = "鍍完電極：四個接點都接得上";
        cap1[pics[1].id] = "降溫曲線：3 K 附近電阻掉到零";
        todo("寄組會的投影片", day(-1));
        todo("量 #A012 的磁場掃描", today, { top: 1 });
        todo("訂手套和無塵紙", today);
        todo("換液氮", day(1), { rep: "week" });
        todo("鍍 #B034 的電極", day(4));
        todo("#A012 的圖重畫", "");
        todo("#A012 打線", day(-2), { done: day(-2) });
        event("液氮送來", today, "11:00"); event("和老師討論", today, "16:00", "17:00"); event("小組討論", C.addDays(monday, -18), "10:00", "12:00", "week");
        todo("整理上週的數據", today, { done: today });
        note("#A012 轉移完成，hBN 有一點小氣泡，避開就好。", day(-9), "16:20", "exp");
        note("#A012 蒸鍍 Cr 5 nm／Au 50 nm，lift-off 很乾淨。", day(-3), "14:10", "exp", { pics: [pics[0].id], caps: cap0 });
        note("組會：老師建議先量小電流，確認沒有加熱再往上加。", day(-1), "15:00", "meet", file("量測順序.csv", "順序,電流 (nA),溫度 (K)\n1,10,1.5\n2,50,1.5\n3,100,1.5\n"));
        note("#A012 降到 1.5 K，3 K 附近電阻掉到零！", today, "10:40", "exp", { pics: [pics[1].id], caps: cap1 });
        note("想試試看把 #B034 的接點做寬一點，比較接觸電阻。", today, "13:15", "idea");
        list.push(C.makeLit({ title: "Gate-tunable supercurrent in made-up bilayer junctions（示範，內容是編的）", authors: "A. Tester, B. Sample", journal: "Made-up J. Phys. 12, 345", year: "2036", doi: "10.5555/madeup.2036.001", status: 1, cat: "超導、實驗",
          fields: { gist: "編的例子：雙層接面在 1.8 K 以下有超導電流 #A012", read: "要：做法和我們的很像", outline: "- INTRODUCTION 〔p.1〕\n- METHODS 〔p.1〕\n- RESULTS 〔p.2〕\n- CONCLUSION 〔p.2〕", nums: "- We find that the critical current reaches 420 nA at 30 mK. 〔p.2〕" } }, ctx()));
        list.push(C.makeLit({ title: "A made-up review of twisted layers（示範，內容是編的）", authors: "C. Reader", journal: "Made-up Rev. 3, 21", year: "2035", doi: "10.5555/madeup.2035.007", status: 3, cat: "回顧",
          fields: { gist: "編的例子：把轉角和能帶的關係整理成一張圖", read: "要：當入門的地圖", mine: "組會介紹背景時可以用圖 2" } }, ctx()));
        list.push(C.makeLit({ title: "Contact resistance of made-up edge contacts（示範，內容是編的）", authors: "D. Maker, E. Bench", journal: "Made-up Appl. Lett. 8, 77", year: "2036", doi: "10.5555/madeup.2036.014", status: 0, cat: "實驗、製程",
          fields: {} }, ctx()));
        list.push(C.makeCv({ title: "課程助教（示範，內容是編的）", span: "124-1", cat: "教學", org: "編的系", text: "帶實驗課\n改作業" }, ctx()));
        list.push(C.makeCv({ title: "專題研究（示範，內容是編的）", span: "124/2～", cat: "研究", org: "編的實驗室" }, ctx()));
        togo("研討會海報截止", day(33), true);
        list.push(C.makePage({ title: "研討會打包", text: "[x] 海報筒\n[ ] 名牌\n[ ] 轉接頭\n[ ] 薄外套" }, ctx()));
        list.push(C.makePage({ title: "降溫前檢查", text: "1. 接地線接好\n2. 確認液氦液位\n3. 先用小電流測每一組接點", pin: true }, ctx()));
        list.push(C.makePage({ title: "鍍膜機 X-1", text: "# 配方\n\n| 條件 | 電流 | 速率 | 備註 |\n| 薄（5 nm） | 20 A | 0.1 nm/s | 黏著層 |\n| 厚（50 nm） | 40 A | 0.3 nm/s | 中途停 5 分鐘 |\n\n# 步驟\n1. 開冷卻水\n2. 放樣品、關門\n3. 抽真空，等綠燈亮\n4. 慢慢加電流，看速率穩定\n5. 鍍完等 10 分鐘再破真空\n\n# 收尾\n1. 關冷卻水\n2. 寫使用紀錄" }, ctx()));
        fixed("交使用時數表", 5, "", 0); fixed("定期定額", 16, "inv", 3000, 1); fixed("電話費", 18, "pay", 499);
        note("#C007 氣泡太多，接點只通了一個。", day(-20), "11:30", "exp");
        list.push(C.closeWrite({}, "C007", "氣泡太多，沒有量。下一顆轉移時放慢。", ctx()));
        list.push(C.planWrite({}, C.addDays(monday, -7), { now: "#A012 蒸鍍完成", next: "#A012 降溫，看有沒有超導" }, ctx()));
        list.push(C.planWrite({}, monday, { now: "#A012 量到超導，Tc 大約 3 K", next: "量磁場掃描\n#B034 鍍電極" }, ctx()));
      }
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
