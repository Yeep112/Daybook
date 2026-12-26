/*
 * Daybook — 把 PDF 的一頁畫出來（v0.35.0，「從 PDF 框圖」用）。
 *
 * 用的是 vendor/pdfjs/ 裡的 pdf.js（Mozilla，Apache-2.0；版本和每個檔的指紋在 vendor/pdfjs/_vendor.json，測試會比對）。
 * 這個檔要按了「從 PDF 框圖」才載入（app.js 的 pdfDraw），平常打開 Daybook 不會載它。
 *
 * 只給它這一個 PDF 的內容（data），不給網址：它不會去別的地方拿東西；頁面的 CSP（connect-src 'self'）本來也連不出去。
 * PDF 裡的程式不會被執行（只畫頁面，不開 pdf.js 的表單、指令功能；isEvalSupported 關著，CSP 也擋 eval）。
 * 沒有放它的字型檔和 WebAssembly 解碼器（不放寬 CSP）：少數沒有內嵌字型的字會換成系統的字型、JPEG 2000 的圖可能是空的。
 *
 *   DaybookPdfDraw.open(Uint8Array) → Promise<{ pages, draw(第幾頁, 寬幾個點) → Promise<canvas>, close() }>
 */
import * as pdfjs from "./vendor/pdfjs/pdf.min.mjs";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;

const MAX_EDGE = 3200;          // 一頁最多畫這麼大（手機的記憶體）

function open(bytes) {
  const data = new Uint8Array(bytes);          // 複製一份：pdf.js 會把它交給背景的 worker，原本那一份會變空
  return pdfjs.getDocument({
    data: data, isEvalSupported: false, useWasm: false, useSystemFonts: false, enableXfa: false,
    disableAutoFetch: true, disableStream: true, disableRange: true, stopAtErrors: false, verbosity: 0
  }).promise.then(function (doc) {
    return {
      pages: doc.numPages,
      draw: function (no, width) {
        return doc.getPage(no).then(function (page) {
          const base = page.getViewport({ scale: 1 }), scale = Math.min(width / base.width, MAX_EDGE / Math.max(base.width, base.height)), view = page.getViewport({ scale: scale });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(view.width)); canvas.height = Math.max(1, Math.round(view.height));
          const g = canvas.getContext("2d");
          g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height);
          return page.render({ canvasContext: g, viewport: view, canvas: canvas }).promise.then(function () { page.cleanup(); return canvas; });
        });
      },
      close: function () { try { return doc.destroy(); } catch (e) { return Promise.resolve(); } }
    };
  });
}

window.DaybookPdfDraw = { open: open, version: pdfjs.version };
