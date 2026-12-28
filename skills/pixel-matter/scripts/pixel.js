/*
 * pixel：頁面共用的像素運算——讀寫格子、圖片縮成像素、合併色數、清雜點、外框、自檢。不碰畫面。
 * 由 preview.html 載入，app.js 與 editor.js 直接使用這裡的函式。
 */
"use strict";
const OUTLINE = [20, 16, 24, 255];
/** 自檢門檻，和 sprite_lint.py 相同。 */
const BASELINE = { colors: [8, 26], noise: { warn: 0.024, fail: 0.045 }, fat: { warn: 1, fail: 4 }, jag: { warn: 7, fail: 7 } };

// #region 像素圖資料結構
/** 建一張 w×h 透明像素圖；data 是 RGBA 陣列。 */
function makeImg(w, h) { return { w, h, d: new Uint8ClampedArray(w * h * 4) }; }
/** 讀某格顏色（超界回透明）。 */
function px(img, x, y) {
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) return [0, 0, 0, 0];
  const i = (y * img.w + x) * 4; return [img.d[i], img.d[i + 1], img.d[i + 2], img.d[i + 3]];
}
/** 寫某格顏色。 */
function setPx(img, x, y, c) {
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
  const i = (y * img.w + x) * 4; img.d[i] = c[0]; img.d[i + 1] = c[1]; img.d[i + 2] = c[2]; img.d[i + 3] = c[3];
}
/** 複製一張像素圖。 */
function cloneImg(img) { const o = makeImg(img.w, img.h); o.d.set(img.d); return o; }
const key = (c) => (c[0] << 16) | (c[1] << 8) | c[2];
const same = (a, b) => a[3] > 0 && b[3] > 0 && key(a) === key(b);
const lum = (c) => c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
// #endregion 像素圖資料結構

// #region 色彩：HSL 與色階
/** RGB(0–255) 轉 HSL(度, 0–1, 0–1)。 */
function rgb2hsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
/** HSL 轉 RGBA。 */
function hsl2rgb(h, s, l) {
  h = ((h % 360) + 360) % 360; s = Math.min(1, Math.max(0, s)); l = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255), 255];
}
// #endregion 色彩：HSL 與色階

// #region 轉換：上傳圖縮成像素
/** 把來源圖縮成長邊 n 格：每格取覆蓋像素的 alpha 加權平均，覆蓋過半才算前景。 */
function downscale(src, n, margin) {
  const { w, h, d, bbox } = src, [bx0, by0, bx1, by1] = bbox, bw = bx1 - bx0, bh = by1 - by0;
  const inner = n - margin * 2, sc = Math.max(bw, bh) / inner;
  const ow = Math.max(1, Math.round(bw / sc)), oh = Math.max(1, Math.round(bh / sc));
  const img = makeImg(n, n), ox = Math.floor((n - ow) / 2), oy = Math.floor((n - oh) / 2);
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const sx0 = bx0 + Math.floor(x * sc), sx1 = Math.max(sx0 + 1, bx0 + Math.floor((x + 1) * sc));
    const sy0 = by0 + Math.floor(y * sc), sy1 = Math.max(sy0 + 1, by0 + Math.floor((y + 1) * sc));
    let r = 0, g = 0, b = 0, a = 0, cnt = 0;
    for (let yy = sy0; yy < Math.min(h, sy1); yy++) for (let xx = sx0; xx < Math.min(w, sx1); xx++) {
      const i = (yy * w + xx) * 4, al = d[i + 3] / 255; r += d[i] * al; g += d[i + 1] * al; b += d[i + 2] * al; a += al; cnt++;
    }
    if (cnt && a / cnt > 0.5) setPx(img, ox + x, oy + y, [r / a, g / a, b / a, 255].map(Math.round));
  }
  return img;
}
/** 中位切割把前景色合併成 k 色。 */
function quantizeImg(img, k) {
  const cols = []; for (let i = 0; i < img.w * img.h; i++) if (img.d[i * 4 + 3]) cols.push([img.d[i * 4], img.d[i * 4 + 1], img.d[i * 4 + 2]]);
  if (!cols.length) return img;
  let boxes = [cols];
  while (boxes.length < k) {
    let bi = -1, br = -1, bc = 0;
    boxes.forEach((bx, i) => { if (bx.length < 2) return; for (let c = 0; c < 3; c++) {
      let lo = 255, hi = 0; for (const p of bx) { lo = Math.min(lo, p[c]); hi = Math.max(hi, p[c]); } const r = hi - lo; if (r > br) { br = r; bi = i; bc = c; } } });
    if (bi < 0 || br <= 0) break;
    const bx = boxes[bi].sort((p, q) => p[bc] - q[bc]), mid = bx.length >> 1;
    boxes.splice(bi, 1, bx.slice(0, mid), bx.slice(mid));
  }
  const pal = boxes.map((bx) => [0, 1, 2].map((c) => Math.round(bx.reduce((a, p) => a + p[c], 0) / bx.length)));
  const out = cloneImg(img);
  for (let i = 0; i < img.w * img.h; i++) {
    if (!img.d[i * 4 + 3]) continue;
    let best = 0, bd = 1e9;
    pal.forEach((p, j) => { const dd = (p[0] - img.d[i * 4]) ** 2 + (p[1] - img.d[i * 4 + 1]) ** 2 + (p[2] - img.d[i * 4 + 2]) ** 2; if (dd < bd) { bd = dd; best = j; } });
    out.d[i * 4] = pal[best][0]; out.d[i * 4 + 1] = pal[best][1]; out.d[i * 4 + 2] = pal[best][2];
  }
  return out;
}
/** 清雜點：八鄰都不同色、又不是高光的單點，改成鄰居裡最多的顏色。 */
function cleanNoise(img) {
  const out = cloneImg(img);
  for (const [x, y] of findOrphans(img).noise) {
    const tally = new Map();
    for (const [dx, dy] of N8) { const c = px(img, x + dx, y + dy); if (c[3]) tally.set(key(c), (tally.get(key(c)) || 0) + 1); }
    let bk = null, bn = 0; tally.forEach((v, kk) => { if (v > bn) { bn = v; bk = kk; } });
    if (bk !== null) setPx(out, x, y, [bk >> 16, (bk >> 8) & 255, bk & 255, 255]);
  }
  return out;
}
/** 在剪影外圍加 1px 黑外框。 */
function addOutline(img) {
  const out = cloneImg(img);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (px(img, x, y)[3]) continue;
    if (N4.some(([dx, dy]) => px(img, x + dx, y + dy)[3])) setPx(out, x, y, OUTLINE);
  }
  return out;
}
/** 外框換色（轉換模式）：受光側外框改成內側鄰色的暗色。 */
function recolorOutline(img) {
  const out = cloneImg(img), mid = (img.w - 1) / 2;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (!same(px(img, x, y), OUTLINE) || (x - mid) + (y - mid) >= 0) continue;
    const inn = N4.map(([dx, dy]) => px(img, x + dx, y + dy)).find((q) => q[3] && !same(q, OUTLINE));
    if (inn) { const [h, s, l] = rgb2hsl(inn); setPx(out, x, y, hsl2rgb(h, s ? s + 0.15 : 0, l * 0.4)); }
  }
  return out;
}
// #endregion 轉換：上傳圖縮成像素

// #region 自檢（與 sprite_lint.py 同規則）
/** 找孤立點：八鄰都不同色；比四周都亮算高光，其餘算雜點。 */
function findOrphans(img) {
  const noise = [], sparkle = [];
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const c = px(img, x, y); if (!c[3]) continue;
    const nb = N8.map(([dx, dy]) => px(img, x + dx, y + dy)).filter((q) => q[3]);
    if (nb.length < 5 || nb.some((q) => same(q, c))) continue;
    (nb.every((q) => lum(c) > lum(q)) ? sparkle : noise).push([x, y]);
  }
  return { noise, sparkle };
}
/** 單條輪廓的鋸齒：單調斜段裡段長忽長忽短（例 3-1-3）。 */
function profileJaggies(p) {
  const runs = []; let s = 0;
  for (let i = 1; i <= p.length; i++) if (i === p.length || p[i] !== p[s]) { runs.push([s, i - s, p[s]]); s = i; }
  const bad = [];
  for (let k = 1; k < runs.length - 1; k++) {
    const [, la, va] = runs[k - 1], [sb, lb, vb] = runs[k], [, lc, vc] = runs[k + 1];
    const mono = (vb - va) * (vc - vb) > 0 && Math.abs(vb - va) === 1 && Math.abs(vc - vb) === 1;
    if (mono && ((la > lb && lc > lb) || (la < lb && lc < lb)) && Math.min(la, lc) >= 2) bad.push(sb);
  }
  return bad;
}
/** 四個方向的輪廓線（每行或每列第一個實心格的位置），鋸齒檢查用。 */
function outlines(w, h, fg) {
  const scan = (count, len, hit) => Array.from({ length: count }, (_, a) => { for (let i = 0; i < len; i++) if (hit(a, i)) return i; return -1; }).filter((v) => v >= 0);
  return [scan(w, h, (x, y) => fg(x, y)), scan(w, h, (x, y) => fg(x, h - 1 - y)), scan(h, w, (y, x) => fg(x, y)), scan(h, w, (y, x) => fg(w - 1 - x, y))];
}
const countJags = (lines) => lines.reduce((a, p) => a + profileJaggies(p).length, 0);
/** 跑全部自檢，回傳數字與等級。 */
function lint(img) {
  const { w, h } = img, fg = (x, y) => px(img, x, y)[3] > 0;
  let x0 = w, y0 = h, x1 = -1, y1 = -1; const colors = new Set();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (fg(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); colors.add(key(px(img, x, y))); }
  if (x1 < 0) return null;
  const area = (x1 - x0 + 1) * (y1 - y0 + 1), { noise, sparkle } = findOrphans(img);
  const edge = (x, y) => fg(x, y) && N4.some(([dx, dy]) => !fg(x + dx, y + dy));
  const tally = new Map(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (edge(x, y)) { const kk = key(px(img, x, y)); tally.set(kk, (tally.get(kk) || 0) + 1); }
  let lineKey = null, ln = 0; tally.forEach((v, kk) => { if (v > ln) { ln = v; lineKey = kk; } });
  const nearBg = (x, y) => { for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (Math.abs(dx) + Math.abs(dy) <= 2 && !fg(x + dx, y + dy)) return true; return false; };
  const isLine = (x, y) => fg(x, y) && key(px(img, x, y)) === lineKey && nearBg(x, y);
  let fat = 0; for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) if (isLine(x, y) && isLine(x + 1, y) && isLine(x, y + 1) && isLine(x + 1, y + 1)) fat++;
  const jag = countJags(outlines(w, h, fg));
  const nd = noise.length / area, B = BASELINE;
  const grade = (v, wv, fv) => (v >= fv ? "bad" : v >= wv ? "warn" : "ok");
  return {
    size: [x1 - x0 + 1, y1 - y0 + 1], colors: colors.size, sparkle: sparkle.length,
    items: [
      [grade(nd, B.noise.warn, B.noise.fail), `雜點 ${noise.length}（${(nd * 100).toFixed(1)}%）`],
      [grade(fat, B.fat.warn, B.fat.fail), `外框肥角 ${fat}`],
      [grade(jag, B.jag.warn, B.jag.fail), `鋸齒 ${jag}`],
      [colors.size > B.colors[1] + 6 ? "warn" : "ok", `色數 ${colors.size}`],
    ],
  };
}
// #endregion 自檢（與 sprite_lint.py 同規則）
