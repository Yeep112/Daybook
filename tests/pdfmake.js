// 測試用：自己排一份「論文」PDF（內容全部是編的）。不放真的論文進 repo；tests/paper.test.js 和 tests/e2e.js 都用這個。
// 字型用 PDF 內建的 Times（每個字都當 0.5 em 寬，排版和量寬度用同一個數字），所以不用帶字型檔。
"use strict";
const zlib = require("zlib");

const W = 612, H = 792, LEFT = 54, GAP = 18, COLW = (W - LEFT * 2 - GAP) / 2;

/** pages：[[{ x, y, size, text, bold }]] → Buffer。opt.deflate：內容壓起來；opt.encrypt：假裝上鎖；opt.objstm：字型放進物件串流。 */
function pdf(pages, opt) {
  opt = opt || {};
  const objs = [];
  const add = (body) => { objs.push(body); return objs.length; };
  const widths = "[" + new Array(95).fill(500).join(" ") + "]";
  const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 126 /Widths " + widths + " >>");
  const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 126 /Widths " + widths + " >>");
  const pagesId = add("");
  const kids = [];
  pages.forEach((lines) => {
    let s = "";
    lines.forEach((l) => {
      const t = l.text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
      const esc = (u) => u.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
      if (l.track) {                                               // 字距拉得很開的一塊（圖上的「A　　　B」）
        s += "BT /F1 " + l.size + " Tf " + l.track + " Tc 1 0 0 1 " + l.x.toFixed(2) + " " + l.y.toFixed(2) + " Tm (" + t + ") Tj 0 Tc ET\n";
        return;
      }
      if (l.spread) {                                              // 每個字母各放一次、字距很大再拉回來；只有「上一個字的最後一個字母＋下一個字的第一個字母」放在一起（有的期刊這樣排）
        // 字和字中間有兩種寫法：兩個字母放在同一塊；或是各放各的、中間不拉回來（每三個空格用一次這種）
        const parts = [];
        l.text.split(" ").forEach((w, i) => {
          const cs = w.split("").map((c) => ({ t: c, pull: true }));
          if (i && i % 3 === 2) parts[parts.length - 1].pull = false;
          else if (i) cs[0].t = parts.pop().t + cs[0].t;
          cs.forEach((c) => parts.push(c));
        });
        s += "BT /F1 1 Tf 0.24 Tc " + l.size + " 0 0 " + l.size + " " + l.x.toFixed(2) + " " + l.y.toFixed(2) + " Tm [" + parts.map((q) => "(" + esc(q.t) + ")" + (q.pull ? " 240" : "")).join(" ") + "] TJ 0 Tc ET\n";
        return;
      }
      s += "BT /" + (l.bold ? "F2" : "F1") + " " + l.size + " Tf 1 0 0 1 " + l.x.toFixed(2) + " " + l.y.toFixed(2) + " Tm (" + t + ") Tj ET\n";
    });
    let stream = Buffer.from(s, "latin1"), filter = "";
    if (opt.deflate) { stream = zlib.deflateSync(stream); filter = " /Filter /FlateDecode"; }
    const c = add({ dict: "<< /Length " + stream.length + filter + " >>", stream });
    kids.push(add("<< /Type /Page /Parent " + pagesId + " 0 R /MediaBox [0 0 " + W + " " + H + "] /Resources << /Font << /F1 " + f1 + " 0 R /F2 " + f2 + " 0 R >> >> /Contents " + c + " 0 R >>"));
  });
  objs[pagesId - 1] = "<< /Type /Pages /Count " + kids.length + " /Kids [" + kids.map((k) => k + " 0 R").join(" ") + "] >>";
  const cat = add("<< /Type /Catalog /Pages " + pagesId + " 0 R >>");
  const parts = [Buffer.from("%PDF-1.5\n%\xff\xff\xff\xff\n", "latin1")], offs = [];
  let pos = parts[0].length;
  const put = (b) => { parts.push(b); pos += b.length; };
  if (opt.objstm) {                                            // 兩個字型改放在物件串流裡（新的 PDF 都這樣）
    const a = objs[f1 - 1], b = objs[f2 - 1], head = f1 + " 0 " + f2 + " " + (a.length + 1) + " ", body = zlib.deflateSync(Buffer.from(head + a + " " + b, "latin1"));
    objs[f1 - 1] = objs[f2 - 1] = null;
    objs.push({ dict: "<< /Type /ObjStm /N 2 /First " + head.length + " /Length " + body.length + " /Filter /FlateDecode >>", stream: body });
  }
  objs.forEach((o, i) => {
    if (o === null) return;
    offs[i] = pos;
    if (typeof o === "string") put(Buffer.from((i + 1) + " 0 obj\n" + o + "\nendobj\n", "latin1"));
    else { put(Buffer.from((i + 1) + " 0 obj\n" + o.dict + "\nstream\n", "latin1")); put(o.stream); put(Buffer.from("\nendstream\nendobj\n", "latin1")); }
  });
  const xref = pos;
  let x = "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n";
  objs.forEach((o, i) => { x += o === null ? "0000000000 00000 f \n" : ("0000000000" + offs[i]).slice(-10) + " 00000 n \n"; });
  x += "trailer\n<< /Size " + (objs.length + 1) + " /Root " + cat + " 0 R" + (opt.encrypt ? " /Encrypt << /Filter /Standard /V 1 /R 2 /O (x) /U (x) /P -44 >>" : "") + " >>\nstartxref\n" + xref + "\n%%EOF\n";
  put(Buffer.from(x, "latin1"));
  return Buffer.concat(parts);
}

function wrap(text, n) {
  const out = [];
  let cur = "";
  text.split(/\s+/).forEach((w) => { if (cur && (cur + " " + w).length > n) { out.push(cur); cur = w; } else cur = cur ? cur + " " + w : w; });
  if (cur) out.push(cur);
  return out;
}

/** 一篇雙欄的論文：{ title, authors, abstract, body: [{ head } | { para } | { fig: n, cap }], refs, doi, label: "Abstract"（空的 = 像快報那樣不寫） } → 每一頁的行。 */
function paper(doc) {
  const pages = [[]];
  let page = pages[0], y = H - 70, col = 0, top;
  const headLine = (n) => doc.head ? { x: LEFT, y: H - 30, size: 8, text: doc.head + " " + (611 + n) } : null;      // 每一頁最上面的期刊那一行
  if (doc.head) page.push(headLine(1));
  if (doc.logo) { page.push({ x: LEFT, y, size: 14, text: doc.logo, bold: true }); y -= 26; }
  wrap(doc.title, 52).forEach((t) => { page.push({ x: LEFT + (W - LEFT * 2 - t.length * 8) / 2, y, size: 16, text: t, bold: true }); y -= 20; });
  y -= 4;
  page.push({ x: LEFT + (W - LEFT * 2 - doc.authors.length * 5) / 2, y, size: 10, text: doc.authors }); y -= doc.affil ? 13 : 22;
  (doc.affil || []).forEach((t) => { page.push({ x: LEFT + (W - LEFT * 2 - t.length * 4.5) / 2, y, size: 9, text: t }); y -= 11; });
  if (doc.dated) { page.push({ x: LEFT + (W - LEFT * 2 - doc.dated.length * 4.5) / 2, y, size: 9, text: doc.dated }); y -= 16; }
  if (doc.label) { page.push({ x: LEFT + 30, y, size: 9, text: doc.label, bold: true }); y -= 12; }
  if (doc.dates) {                                                               // 左邊一小欄收稿日期，摘要在右邊、字比內文大
    doc.dates.forEach((t, i) => page.push({ x: LEFT, y: y - i * 13, size: 8, text: t, bold: true }));
    wrap(doc.abstract, 62).forEach((t) => { page.push({ x: LEFT + 150, y, size: 11.5, text: t }); y -= 14; });
  } else wrap(doc.abstract, 98).forEach((t) => { page.push({ x: LEFT + 30, y, size: 9, text: t }); y -= 11; });
  if (doc.doi) { y -= 4; page.push({ x: LEFT + 30, y, size: 8, text: "DOI: " + doc.doi }); y -= 10; }
  y -= 16; top = y;
  const NC = doc.cols || 2, CW = (W - LEFT * 2 - GAP * (NC - 1)) / NC, wPara = Math.floor(48 * CW / COLW), wCap = Math.floor(54 * CW / COLW);      // cols：一頁幾欄（預設兩欄）
  const x0 = () => LEFT + col * (CW + GAP);
  const floor = () => (pages.length === 1 && col === 0 && doc.foot ? 70 + doc.foot.length * 10 : 60);          // 第一頁左欄下面留給註腳
  (doc.foot || []).forEach((t, i) => page.push({ x: LEFT, y: 60 + (doc.foot.length - 1 - i) * 10, size: 8, text: t }));
  function need(h) {
    if (y - h >= floor()) return;
    if (col < NC - 1) { col++; y = top - (doc.skew || 0); return; }                // skew：右欄的基線和左欄差一點（真的論文常常這樣）
    page = []; pages.push(page); col = 0; top = H - 70; y = top;
    page.push(headLine(pages.length) || { x: LEFT, y: H - 40, size: 8, text: "A. Tester et al., made-up test document" });
    page.push({ x: W / 2, y: 30, size: 8, text: String(pages.length) });
  }
  doc.body.concat(doc.refs ? (doc.noRefHead ? [] : [{ head: "REFERENCES" }]).concat(doc.refs.map((r, i) => ({ ref: "[" + (i + 1) + "] " + r }))) : []).concat(doc.after || []).forEach((b) => {
    if (b.labels) { need(b.labels.length * 12 + 6); b.labels.forEach((t, i) => { page.push({ x: x0() + 20 + i * 30, y, size: 8, text: t, bold: true }); y -= 12; }); return; }      // 圖上的字（座標軸、標籤）
    if (b.lines) { b.lines.forEach((t, i) => { need(12); page.push({ x: x0() + (i === 0 ? 10 : 0), y, size: 10, text: t }); y -= 12; }); return; }                                  // 自己指定怎麼折行的一段
    if (b.head) { need(40); y -= 6; page.push({ x: x0(), y, size: 10, text: b.head, bold: true }); y -= 16; return; }
    if (b.fig) {
      const cap = wrap((doc.capStyle === "bar" ? "Fig. " + b.fig + " | " : "FIG. " + b.fig + ". ") + b.cap, wCap);
      need(cap.length * 10 + 30); y -= 10;
      cap.forEach((t) => { page.push({ x: x0(), y, size: 9, text: t }); y -= 10; });
      y -= 12; return;
    }
    const lines = wrap(b.para || b.ref, wPara);
    lines.forEach((t, i) => { need(12); page.push({ x: x0() + (i === 0 && b.para ? 10 : 0), y, size: 10, text: t }); y -= 12; });
  });
  return pages;
}

// 編的內容（和使用者的研究無關，數字是亂寫的）
const SUBJ = ["The switching current", "The zero-bias conductance", "The differential resistance", "The contact transparency", "The subgap structure", "The interlayer coupling"];
const VERB = ["decreases monotonically with", "is only weakly affected by", "scales linearly with", "oscillates periodically with", "saturates at low values of"];
const OBJ = ["the bath temperature", "the back-gate voltage", "the perpendicular magnetic field", "the dc bias current", "the junction length"];
const TAIL = ["over the entire measured range", "in all three devices", "below the transition temperature", "for both field orientations", "within our experimental resolution"];
function filler(n, seed) {
  const out = [];
  let s = seed || 7;
  const pick = (a) => { s = (s * 1103515245 + 12345) % 2147483648; return a[s % a.length]; };
  for (let i = 0; i < n; i++) out.push(pick(SUBJ) + " " + pick(VERB) + " " + pick(OBJ) + " " + pick(TAIL) + ".");
  return out;
}
const KEY = {
  goal: "Here we report the fabrication and low-temperature characterization of five made-up junctions with lengths between 150 nm and 600 nm.",
  method: ["The stacks were assembled by a dry-transfer technique and annealed at 350 C for 3 hours.", "We measured the differential resistance with a lock-in amplifier using an excitation of 2 nA at 17 Hz."],
  result: ["We find that the critical current reaches 420 nA at 30 mK and vanishes above 1.8 K.", "We observe peaks in the differential resistance, from which we obtain a gap of 0.31 meV."],
  open: "However, the origin of the excess resistance above 1.2 K remains unclear.",
  concl: "In summary, we have demonstrated gate-tunable supercurrents in made-up bilayer junctions."
};
const ABSTRACT = ["We report transport measurements on made-up bilayer junctions with layered contacts.", "The junctions carry a supercurrent up to 1.8 K and show a clear subgap structure.", "Our results establish a simple platform for testing a paper reader."];
const CAPS = ["Device and basic characterization. The scale bar is 5 um and the transition is at 1.8 K.", "Current-voltage characteristics at 30 mK for several gate voltages.", "Subgap structure at temperatures from 30 mK to 1.5 K."];

/** 有小標的那一篇（heads：true）或像快報那樣沒有小標的（false）。回傳 { doc, sentences: 內文每一句 }。 */
function sample(heads) {
  const f = filler(44, heads ? 7 : 11), body = [], sentences = [];
  const P = (list) => { body.push({ para: list.join(" ") }); list.forEach((s) => sentences.push(s)); };
  if (heads) body.push({ head: "I. INTRODUCTION" });
  P(f.slice(0, 4)); P(f.slice(4, 7).concat([KEY.goal]));
  body.push({ fig: 1, cap: CAPS[0] });
  if (heads) body.push({ head: "II. METHODS" });
  P([KEY.method[0]].concat(f.slice(7, 11))); P([KEY.method[1]].concat(f.slice(11, 15)));
  if (heads) body.push({ head: "III. RESULTS" });
  P([KEY.result[0]].concat(f.slice(15, 20)));
  body.push({ fig: 2, cap: CAPS[1] });
  P([KEY.result[1]].concat(f.slice(20, 26)));
  body.push({ fig: 3, cap: CAPS[2] });
  P(f.slice(26, 31).concat([KEY.open])); P(f.slice(31, 38));
  if (heads) body.push({ head: "IV. CONCLUSION" });
  P([KEY.concl].concat(f.slice(38, 41)));
  const refs = [];
  for (let i = 1; i <= 12; i++) refs.push("A. Author and B. Writer, Made-up J. Phys. " + (10 + i) + ", " + (1000 + 37 * i) + " (20" + ("0" + i).slice(-2) + ").");
  return { doc: { title: "Gate-tunable supercurrent in made-up bilayer junctions (test document)", authors: "A. Tester, B. Sample, and C. Fake", label: heads ? "Abstract" : "", abstract: ABSTRACT.join(" "), doi: heads ? "10.5555/madeup.2036.001" : "", body, refs }, sentences };
}

/** 一頁編的操作步驟（記事本匯入用）：有折行的步驟、隔開的一段注意事項。 */
const SOP = ["1. Open the made-up cooling water valve and wait until the made-up gauge on the wall", "reads below five units.", "2. Load the sample and close the door.",
  "3. Pump down. Wait for the green light before you slowly raise the made-up current to the", "set point of twenty units.", "", "Note: never open the door while the made-up lamp is on."];
function sop() {
  const page = [{ x: 72, y: 730, size: 16, text: "Made-up evaporator SOP", bold: true }];
  let y = 696;
  SOP.forEach((t) => { if (!t) { y -= 20; return; } page.push({ x: 72, y, size: 11, text: t }); y -= 14; });
  return [page];
}

/**
 * 像快報的版面（v0.26.0，照一篇公開論文的「版面」編的，內容全部是編的）：沒有寫 Abstract、標題下面是好幾行單位和「(Dated: …)」、
 * 第一頁上半整頁寬下半兩欄而且左右欄基線差一點、左欄下面有註腳、圖上有座標軸的字、內文有折行後在行首的「Fig. 1(e). …」、
 * 沒有「References」小標、參考文獻裡有放資料的 DOI、後面接補充資料。
 */
const LETTER = {
  abstract: ["We report on a made-up tunable junction formed by a bilayer ribbon with layered contacts (test document).", "We characterize the made-up junction by measurements of the interference pattern and of its response to microwaves.",
    "Notably, we observe a strong anisotropy in the made-up supercurrent with respect to the orientation of the in-plane field.", "When the field is parallel to the current, the supercurrent is suppressed and shows revivals, whereas it remains almost unaffected in the perpendicular direction.",
    "We suggest that this anisotropy is caused by the made-up junction geometry."],
  bg: "In recent years, made-up junctions have been intensively investigated, but the influence of an in-plane field has not been systematically studied so far.",
  goal: "In this work, we report on a study of a made-up tunable junction with superconducting contacts.",
  terms: "The stack is etched by reactive ion etching (RIE) and described by the resistively and capacitively shunted junction (RCSJ) model.",
  inText: ["The extracted switching current is shown in the lower panel of the made-up", "Fig. 1(e). The made-up product ranges from 40 uV to 180 uV over the gate range."],
  result: "We observe that the first minimum of the made-up supercurrent appears at 150 mT for the parallel orientation.",
  guide: "In Fig. 1(c) we show a representative made-up curve as well as the differential resistance at 30 V.",
  open: "Our made-up experiment cannot discriminate between the possible causes of the interference.",
  concl: "In summary, we have presented a made-up tunable junction with layered contacts."
};
function letter() {
  const f = filler(40, 5), body = [], sentences = [];
  const P = (list) => { body.push({ para: list.join(" ") }); list.forEach((x) => sentences.push(x)); };
  P(f.slice(0, 3).concat([LETTER.bg])); P([LETTER.goal].concat(f.slice(3, 8))); P([LETTER.terms].concat(f.slice(8, 12)));
  body.push({ labels: ["BLG", "GHz", "-30 -20 -10 0 10 20 30 VBG (V)"] });
  body.push({ fig: 1, cap: "(a) Schematic of the made-up junction. (b) Image of the made-up device." });
  P([LETTER.guide].concat(f.slice(12, 16)));
  body.push({ lines: wrap(f.slice(16, 18).join(" "), 48).concat(LETTER.inText, wrap(f.slice(18, 20).join(" "), 48)) });
  P([LETTER.result].concat(f.slice(20, 25))); P(f.slice(25, 29).concat([LETTER.open])); P([LETTER.concl].concat(f.slice(29, 31)));
  const refs = [];
  for (let i = 1; i <= 14; i++) refs.push("A. Author and B. Writer, Made-up J. Phys. " + (10 + i) + ", " + (1000 + 37 * i) + " (20" + ("0" + i).slice(-2) + ").");
  refs.push("https://doi.org/10.5281/zenodo.99999999.");
  const after = [{ head: "S1. MADE-UP FABRICATION" }, { para: filler(8, 11).join(" ") }, { fig: "S1", cap: "Made-up reference structure with a made-up film." }, { head: "S2. MADE-UP SETUP" }, { para: filler(8, 13).join(" ") }];
  return { doc: { title: "Anisotropic made-up suppression and revivals in a made-up junction under in-plane fields (test document)", authors: "A. Tester,* B. Sample,* and C. Fake", skew: 5, noRefHead: true,
    affil: ["Made-up Institute of Physics, Made-up University, 52074 Madeuptown, Nowhere", "Made-up Research Center for Materials, 1-1 Made-up Street, Madeupcity 305-0044, Nowhere", "Made-up Institute for Quantum Tests, Forschungszentrum Madeup, 52425 Madeupdorf, Nowhere"],
    dated: "(Dated: March 12, 2036)", label: "", abstract: LETTER.abstract.concat(filler(6, 3)).join(" "), doi: "", foot: ["* These two authors contributed equally.", "tester@made-up.example"], body, refs, after }, sentences };
}

/** 像 Nature 系列的版面（v0.28.0，照公開論文的版面編的，內容是編的）：頁首「期刊 | Volume | 月 年 | 頁」、期刊的大字、作者有上標數字和 &、左邊一欄日期、摘要沒有標籤而且字比內文大、圖說「Fig. 1 | …」、內文行首的「Fig. 14 shows…」。 */
function nature() {
  const s = sample(false), d = s.doc;
  d.head = "Made-up Materials | Volume 23 | May 2036 | 612-618"; d.logo = "made-up materials"; d.capStyle = "bar";
  d.authors = "Ann Tester 1, Bo Sample 1,2 & Cy Fake 2";
  d.dates = ["Received: 5 April 2035", "Accepted: 8 January 2036", "Published online: 6 February 2036", "Check for updates"];
  d.abstract = ABSTRACT.concat(filler(5, 9)).join(" ");
  d.body.push({ lines: wrap(filler(2, 21).join(" "), 48).concat(["Fig. 14 shows the made-up temperature dependence of the curves and", "the made-up offset of the coil."]) });
  return s;
}

/** 一頁三欄的版面（v0.29.0，照公開論文的版面編的，內容是編的）：標題、作者、摘要整頁寬，下面三欄；頁尾「某某 et al., 期刊 卷, 頁 (年)」；圖說有分圖。 */
function three() {
  const s = sample(false), d = s.doc;
  d.cols = 3; d.head = "Tester et al., Made-up Science 368, 534-537 (2036) 1 May 2036";
  d.body.forEach((b) => { if (b.fig === 2) b.cap = "Area scaling of the made-up junctions vs. the made-up field. Shown are made-up data. (a) Variation of the area with the gate, same as in (a) of the made-up reference. (b and c) The increase saturates."; });
  return s;
}

/**
 * Science 式的版面（v0.30.0，照公開論文的版面編的，內容是編的），直接回傳每一頁的字：
 * 第一頁：標題兩行、作者、摘要只佔左邊兩欄寬，第三欄從頁首就是內文；左、中兩欄的內文在摘要下面；最下面一則跨中、右兩欄的圖說。
 * 第二頁：上半是圖（刻度的數字落在欄間、一塊拉得很開的「AB」），圖說排在圖的右邊（寬度不照欄走）、同一列夾著刻度；下半三欄內文。
 * 內文每個字母各放一次（spread），字和字中間的空格是字距留出來的。
 */
function science() {
  const f = filler(90, 23), CW3 = (W - LEFT * 2 - GAP * 2) / 3, X = [LEFT, LEFT + CW3 + GAP, LEFT + (CW3 + GAP) * 2], wB = Math.floor(CW3 / 4.5), pages = [[], []], sentences = [];
  const title = ["Evidence for a made-up edge current", "in made-up metal"], authors = "A. Tester, B. Sample, C. Fake";
  const caps = [
    "Fig. 1. Made-up maps of the test metal. Shown are made-up maps for two samples. (A) The first map. (B) The second map with arrows.",
    "Fig. 2. Area scaling and the made-up profile. (A) Variation of the made-up area in five samples. (B) The increase saturates above 6 mT. (C and D) Sketch of the made-up cylinder."
  ];
  const paras = [f.slice(0, 5).concat([KEY.goal]), f.slice(5, 11), [KEY.result[0]].concat(f.slice(11, 16)), f.slice(16, 22), [KEY.result[1]].concat(f.slice(22, 27)), f.slice(27, 33), [KEY.open].concat(f.slice(33, 38)), f.slice(38, 44), f.slice(44, 50), f.slice(50, 55).concat([KEY.concl])];
  paras.forEach((ps) => ps.forEach((x) => sentences.push(x)));
  const lines = [];
  paras.forEach((ps) => wrap(ps.join(" "), wB).forEach((t, i) => lines.push({ t, first: i === 0 })));
  let k = 0;
  const fill = (pg, x, yTop, yBot) => { for (let y = yTop; y >= yBot && k < lines.length; y -= 11, k++) pg.push({ x: x + (lines[k].first ? 9 : 0), y, size: 9, text: lines[k].t, spread: true }); };
  const p1 = pages[0], p2 = pages[1];
  p1.push({ x: LEFT, y: H - 60, size: 7, text: "RESEARCH", bold: true }, { x: LEFT, y: H - 84, size: 8, text: "MADE-UP PHYSICS", bold: true });
  p1.push({ x: LEFT, y: H - 108, size: 18, text: title[0], bold: true }, { x: LEFT, y: H - 129, size: 18, text: title[1], bold: true });
  p1.push({ x: LEFT, y: H - 150, size: 8, text: authors, bold: true });
  let ya = H - 170;
  wrap(ABSTRACT.join(" "), 78).forEach((t) => { p1.push({ x: LEFT, y: ya, size: 8, text: t }); ya -= 10.4; });
  // 讀的順序：左欄（摘要下面）→ 中欄 → 右欄（從頁首到圖說上面）→ 第二頁
  fill(p1, X[0], ya - 18, 70); fill(p1, X[1], ya - 18, 150); fill(p1, X[2], H - 62, 150);
  let yc = 126;
  wrap(caps[0], Math.floor((CW3 * 2 + GAP) / 4)).forEach((t, i) => { p1.push({ x: X[1], y: yc, size: 8, text: t, bold: i === 0 }); yc -= 10; });
  p1.push({ x: LEFT, y: 30, size: 7, text: "Tester et al., Made-up Science 368, 534-537 (2036) 1 May 2036 1 of 2" });
  // 第二頁的圖：刻度落在兩條欄間上，一塊拉開的「AB」
  for (let r = 0; r < 14; r++) {
    p2.push({ x: X[0] + 12, y: H - 70 - r * 21, size: 6, text: String(70 - r * 5) }, { x: X[1] - 13, y: H - 73 - r * 21, size: 6, text: (6.5 - r * 0.5).toFixed(1) }, { x: X[1] + 40, y: H - 76 - r * 21, size: 6, text: "S" + (r + 1) });
    if (r % 2) p2.push({ x: X[2] - 14, y: H - 79 - r * 21, size: 6, text: String(r) });
  }
  p2.push({ x: X[0] + 2, y: H - 66, size: 10, text: "AB", track: 150 });
  let y2 = H - 70;
  wrap(caps[1], 36).forEach((t, i) => { p2.push({ x: X[2] - 14 + 26, y: y2, size: 8, text: t, bold: i === 0 }); y2 -= 10.5; });
  fill(p2, X[0], 400, 70); fill(p2, X[1], 400, 70); fill(p2, X[2], 400, 70);
  p2.push({ x: LEFT, y: 30, size: 7, text: "Tester et al., Made-up Science 368, 534-537 (2036) 1 May 2036 2 of 2" });
  if (k < lines.length) throw new Error("science(): 內文放不完，少了 " + (lines.length - k) + " 行");
  return { pages, sentences, title: title.join(" "), authors, caps };
}

/** 補充資料的檔（v0.30.0，內容是編的）：最大的字是「Supporting Information」，下一行才是論文的標題；圖叫 Figure S1、S2。→ 每一頁的字 */
function supp(mainTitle) {
  const pg = [], f = filler(8, 31);
  let y = H - 80;
  pg.push({ x: 72, y, size: 18, text: "Supporting Information", bold: true }); y -= 30;
  pg.push({ x: 72, y, size: 12, text: mainTitle, bold: true }); y -= 22;
  pg.push({ x: 72, y, size: 10, text: "A. Tester, B. Sample, C. Fake" }); y -= 30;
  wrap(f.slice(0, 4).join(" "), 92).forEach((t) => { pg.push({ x: 72, y, size: 10, text: t }); y -= 12; });
  y -= 60;
  wrap("Figure S1. Made-up spectra of the test metal. a) Made-up image of the device. b) The made-up map of the same area.", 92).forEach((t) => { pg.push({ x: 72, y, size: 10, text: t }); y -= 12; });
  y -= 18;
  wrap(f.slice(4, 8).join(" ") + " The made-up spectra in Figure S1 confirm the quality of the test metal.", 92).forEach((t) => { pg.push({ x: 72, y, size: 10, text: t }); y -= 12; });
  y -= 60;
  wrap("Figure S2. Made-up curves measured at 1.8 K on the second device.", 92).forEach((t) => { pg.push({ x: 72, y, size: 10, text: t }); y -= 12; });
  return [pg];
}

module.exports = { pdf, paper, sample, sop, letter, nature, three, science, supp, LETTER, wrap, KEY, ABSTRACT, CAPS };
