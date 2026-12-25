/* 用途（v0.13.0）：同一個 Daybook，記生活、工作、實驗的人看到的字和例子不一樣；資料格式完全一樣，隨時可以換。
 * 沒有研究背景的人看到「樣品」「組會」「#A012 降到 4 K」會以為這個軟體不是給他用的。 */
(function (root) {
  "use strict";
  var USES = [["life", "每天的生活", "要買的、要做的，還有日記"], ["work", "工作、上課", "專案、會議、報告"], ["lab", "實驗", "樣品、量測、組會"]];
  var ALL = {
    life: {
      cv: { name: "經歷", say: "一段時間做了什麼：之後整理成履歷", cats: ["學歷", "工作", "證照", "活動", "獲獎", "其他"], ex: "113/9～114/6 社團幹部" },
      lit: { name: "閱讀", unit: "篇", say: "讀過的文章、書：一句話重點、哪裡值得記", blank: "貼上文章的出處，或放一個 PDF：一篇一頁，分三遍讀。",
        plain: { gist: "這篇在講什麼", bg: "為什麼值得讀", terms: "先認識幾個詞", sample: "在講誰、講什麼", cond: "前提是什麼", method: "怎麼做的", nums: "重要的數字", figs: "圖在說什麼", doubt: "還不確定的地方", mine: "和我有什麼關係" },
        fields: { bg: "背景（為什麼值得讀）", terms: "名詞", gist: "一句話重點", read: "要不要細讀", outline: "架構", figs: "圖", sample: "在講誰、講什麼", cond: "前提", method: "怎麼做的", nums: "重要的數字", doubt: "存疑的地方", mine: "和我有什麼關係" },
        ph: { gist: "用自己的話，一句就好", read: "值得花時間嗎？為什麼", nums: "數字後面記頁碼，之後找得到", doubt: "哪裡沒有說服你", mine: "可以用在哪裡" },
        types: { review: "整理・回顧", exp: "", theory: "" }, pass: ["第一遍，5 分鐘：只看標題、摘要、圖和結論，決定要不要細讀。", "第二遍：看圖和作法，把數字記下來。", "第三遍：一段一段推敲。哪裡存疑？和自己有什麼關係？"] },
      unit: "主題", sort: "照名字", tag: "旅行", ico: "tag", close: "收起來", closed: "收起來了", ended: "已經收起來的", end: "心得",
      kinds: { exp: "動手做", idea: "想法", meet: "和朋友", lit: "書和電影" },
      todos: ["買牛奶", "運動 20 分鐘", "回訊息"], smart: "明天下午 3 點 剪頭髮", someday: "想看的電影",
      note: "例如「#旅行 訂好飯店了」", noteHint: "做了什麼、遇到什麼，寫一句就好。",
      closeSay: "例如：玩得很開心，下次住車站旁邊就好", week: "這週最想記得的一兩件事", next: "下週想做什麼", deck: "做成簡報",
      sop: { name: "步驟", title: "", text: "# 準備\n1. \n\n# 做法\n1. " }, par: { name: "表格", cols: ["名稱", "數量", "備註"] },
      ask: ["今天有什麼小事讓你開心？", "今天吃了什麼好吃的？", "今天和誰說了話？", "今天學到什麼？", "現在心情怎麼樣？為什麼？", "今天最想記得的一刻是？", "今天有什麼想謝謝的人或事？", "明天最期待什麼？", "今天做了什麼對自己好的事？", "有什麼一直想做還沒做的？"],
      tpl: [{ title: "今天三件好事", kind: "log", text: "1.\n2.\n3.\n謝謝：" }, { title: "吃過的店", kind: "log", text: "店名：\n點了什麼：\n會再去嗎：" }, { title: "看完一本書、一部片", kind: "lit", text: "名字：\n最喜歡的地方：\n想推薦給：" }]
    },
    work: {
      cv: { name: "經歷", say: "一段時間做了什麼：之後整理成履歷", cats: ["學歷", "工作", "專案", "證照", "獲獎", "其他"], ex: "113/9～114/6 專案負責人" },
      lit: { name: "資料", unit: "份", say: "讀過的報告、文章：一句話重點、哪裡值得記", blank: "貼上資料的出處，或放一個 PDF：一份一頁，分三遍讀。",
        plain: { gist: "這份在講什麼", bg: "為什麼重要", terms: "先認識幾個詞", sample: "在講誰、講什麼", cond: "前提是什麼", method: "怎麼做的", nums: "重要的數字", figs: "圖在說什麼", doubt: "還不確定的地方", mine: "和我有什麼關係" },
        fields: { bg: "背景（為什麼要看）", terms: "名詞", gist: "一句話重點", read: "要不要細讀", outline: "架構", figs: "圖", sample: "對象", cond: "前提、範圍", method: "怎麼做的", nums: "關鍵數字", doubt: "存疑的地方", mine: "和我的工作的關係" },
        ph: { gist: "用自己的話，一句就好", read: "值得花時間嗎？為什麼", nums: "數字後面記頁碼，之後找得到", doubt: "哪裡沒有說服你", mine: "可以用在哪個專案" },
        types: { review: "整理・回顧", exp: "", theory: "" }, pass: ["第一遍，5 分鐘：只看標題、摘要、圖和結論，決定要不要細讀。", "第二遍：看圖和作法，把數字記下來。", "第三遍：一段一段推敲。哪裡存疑？和手上的工作有什麼關係？"] },
      unit: "專案", sort: "照名字", tag: "報告", ico: "tag", close: "結案", closed: "結案了", ended: "已經結案的", end: "結論",
      kinds: { exp: "進度", idea: "想法", meet: "會議", lit: "資料" },
      todos: ["回信", "整理會議筆記", "準備報告"], smart: "明天下午 3 點 開會", someday: "想學的東西",
      note: "例如「#報告 第一版寄出去了」", noteHint: "做了什麼、決定了什麼，寫一句就好。",
      closeSay: "例如：準時交了，下次早一週開始找資料", week: "這週最重要的一兩件事", next: "下週要做什麼", deck: "做成簡報",
      sop: { name: "步驟", title: "", text: "# 準備\n1. \n\n# 步驟\n1. " }, par: { name: "表格", cols: ["項目", "內容", "備註"] },
      ask: ["今天完成了什麼？", "今天做了什麼決定？為什麼？", "今天卡在哪裡？", "有什麼要記得問人的？", "今天學到什麼？", "明天第一件事要做什麼？", "哪件事可以做得更簡單？"],
      tpl: [{ title: "會議", kind: "meet", text: "會議 #\n誰參加：\n決定：\n誰要做什麼：\n下次時間：" }, { title: "今天的進度", kind: "exp", text: "做完：\n卡住：\n明天：" }]
    },
    lab: {
      cv: { name: "經歷", say: "一段時間做了什麼：之後整理成履歷", cats: ["學歷", "研究", "教學", "工作", "發表", "獲獎", "服務", "其他"], ex: "113-2 課程助教" },
      lit: { name: "文獻", unit: "篇", say: "讀過的論文：一句話結論、方法、關鍵數字、和自己實驗的關係", blank: "貼上 BibTeX、RIS 或一段引用，或放論文的 PDF：一篇一頁，分三遍讀。",
        plain: { gist: "這篇在講什麼", bg: "為什麼要做", terms: "先認識幾個詞", sample: "看的是什麼", cond: "在什麼條件下", method: "怎麼做的", nums: "發現了什麼、重要的數字", figs: "圖在說什麼", doubt: "還不確定的地方", mine: "和我的實驗有什麼關係" },
        fields: { bg: "背景（為什麼要做）", terms: "名詞", gist: "一句話結論", read: "要不要細讀", outline: "架構", figs: "圖", sample: "樣品", cond: "條件（溫度、磁場…）", method: "方法", nums: "關鍵數字", doubt: "存疑的地方", mine: "和我的實驗的關係" },
        ph: { gist: "用自己的話，一句就好", read: "值得花時間嗎？為什麼", sample: "材料、結構、怎麼做的", nums: "數字後面記頁碼，之後找得到。打 #A012 就會出現在那個樣品的頁面", doubt: "哪裡沒有說服你、哪個對照沒做", mine: "可以用在哪個樣品、哪個量測" },
        types: { review: "回顧", exp: "實驗", theory: "理論・計算" }, pass: ["第一遍，5 分鐘：只看標題、摘要、圖和結論，決定要不要細讀。", "第二遍：看圖和方法，把樣品、條件、數字記下來。", "第三遍：一段一段推敲。哪裡存疑？和自己的實驗有什麼關係？"] },
      unit: "樣品", sort: "照編號", tag: "A012", ico: "sample", close: "結案", closed: "結案了", ended: "已經結案的", end: "結論",
      kinds: { exp: "實驗", idea: "想法", meet: "組會", lit: "文獻" },
      todos: ["量 #A012 的降溫曲線", "訂耗材", "寄組會投影片"], smart: "明天下午 3 點 組會", someday: "想試的做法",
      note: "例如「#A012 降到 4 K」", noteHint: "做了什麼、看到什麼，寫一句就好。",
      closeSay: "例如：接觸電阻太大，下一顆改用邊緣接觸", week: "組會想講的一兩句", next: "下週要做什麼", deck: "做成組會簡報",
      sop: { name: "儀器 SOP", title: "", text: "# 準備\n1. \n\n# 步驟\n1. \n\n# 收尾\n1. " }, par: { name: "參數表", cols: ["條件", "設定", "結果", "備註"] },
      ask: ["今天做了什麼？結果和想的一樣嗎？", "今天哪個參數值得記下來？", "今天卡在哪裡？", "下次會怎麼做？", "有什麼要問老師或學長姐的？", "今天看到什麼奇怪的現象？"],
      tpl: [{ title: "蒸鍍", kind: "exp", text: "蒸鍍 #\n材料：\n厚度：\n速率：\n底壓：\n備註：" }, { title: "RIE", kind: "exp", text: "RIE #\n氣體、流量：\n壓力：\n功率：\n時間：\n結果：" },
        { title: "降溫", kind: "exp", text: "降溫 #\n機台：\n溫度（從 → 到）：\n接線：\n室溫電阻：\n備註：" }]
    }
  };

  function has(use) { return Object.prototype.hasOwnProperty.call(ALL, use); }
  function get(use) { return ALL[has(use) ? use : "life"]; }

  /** 沒選過用途的人已經有資料：看寫過的東西像不像實驗（有實驗、組會、文獻，或 #A012 這種編號）。 */
  function guess(items) {
    return items.some(function (it) {
      return (it.t === "note" && (it.kind === "exp" || it.kind === "meet" || it.kind === "lit")) || (it.tags || []).some(function (t) { return /^[A-Za-z]{1,3}-?\d{2,}/.test(t); });
    }) ? "lab" : "life";
  }

  /** 今天的一個問題：同一天都一樣，每天換一個。 */
  function ask(use, dayNumber) { var l = get(use).ask; return l[((dayNumber % l.length) + l.length) % l.length]; }

  var api = { USES: USES, has: has, get: get, guess: guess, ask: ask };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DaybookWords = api;
})(typeof self !== "undefined" ? self : this);
