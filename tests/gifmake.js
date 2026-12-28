"use strict";
/* 做一個測試用的 GIF（自己編的顏色塊），真的用 LZW 壓。frames: [{ px, x, y, w, h, ms, clear, drop, lace }] */
function lzw(px, min) {
  const clear = 1 << min, end = clear + 1, out = []; let bits = min + 1, next = end + 1, dict = new Map(), buf = 0, have = 0;
  const put = (c) => { buf |= c << have; have += bits; while (have >= 8) { out.push(buf & 255); buf >>>= 8; have -= 8; } };
  put(clear);
  let was = px[0];
  for (let i = 1; i < px.length; i++) {
    const key = was * 256 + px[i];
    if (dict.has(key)) { was = dict.get(key); continue; }
    put(was);
    if (next < 4096) { dict.set(key, next++); if (next - 1 === 1 << bits && bits < 12) bits++; } else { put(clear); dict = new Map(); bits = min + 1; next = end + 1; }
    was = px[i];
  }
  put(was); put(end); if (have) out.push(buf & 255);
  return out;
}
exports.gif = (w, h, pal, frames) => {
  const b16 = (v) => [v & 255, v >> 8], deep = Math.max(1, Math.ceil(Math.log2(pal.length))), min = Math.max(2, deep), b = [...Buffer.from("GIF89a"), ...b16(w), ...b16(h), 0x80 | (deep - 1), 0, 0];
  for (let i = 0; i < 1 << deep; i++) b.push(...(pal[i] || [0, 0, 0]));
  b.push(0x21, 0xff, 11, ...Buffer.from("NETSCAPE2.0"), 3, 1, 0, 0, 0);
  for (const f of frames) {
    const fw = f.w || w, fh = f.h || h, has = f.clear !== undefined; let px = f.px;
    if (f.lace) { const rows = []; for (const [s, d] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = s; y < fh; y += d) rows.push(y); px = rows.flatMap((y) => f.px.slice(y * fw, y * fw + fw)); }
    b.push(0x21, 0xf9, 4, (f.drop || 0) << 2 | (has ? 1 : 0), ...b16(f.ms / 10), has ? f.clear : 0, 0, 0x2c, ...b16(f.x || 0), ...b16(f.y || 0), ...b16(fw), ...b16(fh), f.lace ? 64 : 0, min);
    const d = lzw(px, min);
    for (let i = 0; i < d.length; i += 255) { const s = d.slice(i, i + 255); b.push(s.length, ...s); }
    b.push(0);
  }
  b.push(0x3b);
  return Uint8Array.from(b);
};
