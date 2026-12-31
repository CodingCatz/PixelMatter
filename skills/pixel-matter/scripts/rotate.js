/*
 * rotate：已經成像素的圖怎麼轉、怎麼翻，線條才不會斷、不會糊。編輯器與命令列共用。
 *   node rotate.js 圖.png --deg 30 [--out 資料夾] [--zoom 8]     可一次多個角度：--deg 0,45,90；--flip x 或 y 先翻再轉
 * 做法是 RotSprite 那一類：先用認得斜邊的放大法（EPX）放大 8 倍，轉完再取回原本的格子；只搬原圖的格子，不會出現新顏色。
 * 一格寬的深色外框另外處理：先拿掉，轉完沿新的邊補回同一圈的顏色，線寬才會維持一格。
 * 還有配方的素材改配方比較好（零件先轉再點格，光也不會跟著轉）；這支給手修過的圖和沒有配方的圖用。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) { module.exports = factory(); if (require.main === module) process.exitCode = module.exports.cli(process.argv.slice(2)); } else root.Rotate = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]], LIMIT = 512, REACH = 3;

  // #region 讀格子
  /** 每格一個整數當顏色，透明是 0。 */
  function keys(img) { const o = new Int32Array(img.w * img.h); for (let i = 0; i < o.length; i++) { const d = img.d, k = i * 4; if (d[k + 3]) o[i] = (d[k] << 24) | (d[k + 1] << 16) | (d[k + 2] << 8) | d[k + 3]; } return o; }
  const lum = (k) => (k >>> 24) * 0.299 + ((k >> 16) & 255) * 0.587 + ((k >> 8) & 255) * 0.114;
  /** 有東西的範圍 [左, 上, 右, 下]，右下不含；整張透明回 null。 */
  function extent(img) {
    let a = img.w, b = img.h, c = 0, d = 0;
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.d[(y * img.w + x) * 4 + 3]) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x + 1); d = Math.max(d, y + 1); }
    return c ? [a, b, c, d] : null;
  }
  /** 找出一格寬的深色外框：貼著透明、而且旁邊有內部的格子。四分之三以上明顯比內部暗才算有外框，否則回 null。 */
  function outline(key, w, h) {
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : key[y * w + x]), edge = new Uint8Array(w * h), rim = new Uint8Array(w * h); let dark = 0, all = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y) && N4.some(([a, b]) => !at(x + a, y + b))) edge[y * w + x] = 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!edge[y * w + x]) continue;
      const inner = N8.filter(([a, b]) => at(x + a, y + b) && !edge[(y + b) * w + x + a]).map(([a, b]) => lum(at(x + a, y + b))); if (!inner.length) continue;
      rim[y * w + x] = 1; all++; if (lum(at(x, y)) < (inner.reduce((s, v) => s + v, 0) / inner.length) * 0.75) dark++;
    }
    return all && dark / all >= 0.75 ? { edge, rim } : null;
  }
  // #endregion 讀格子

  // #region 對照表：新圖每一格該拿原圖哪一格
  /** 放大一倍（EPX）：斜邊的角補成斜的；g.p 存原圖格號，比的是顏色。 */
  function enlarge(g, key) {
    const { w, h, p } = g, W = w * 2, o = new Int32Array(W * h * 2), at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : p[y * w + x]), hue = (i) => (i < 0 ? 0 : key[i]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const e = at(x, y), up = at(x, y - 1), left = at(x - 1, y), right = at(x + 1, y), down = at(x, y + 1), U = hue(up), L = hue(left), R = hue(right), D = hue(down), ok = U !== D && L !== R, i = y * 2 * W + x * 2;
      o[i] = ok && L === U ? left : e; o[i + 1] = ok && U === R ? right : e; o[i + W] = ok && L === D ? left : e; o[i + W + 1] = ok && D === R ? right : e;
    }
    return { w: W, h: h * 2, p: o };
  }
  /** 旋轉的對照表 { w, h, src }，src 是原圖格號、-1 是空的。繞內容中心順時針轉，畫布不夠大就四邊等量補格，不裁掉內容。 */
  function turnMap(img, deg) {
    const box = extent(img), { w, h } = img, d = ((deg % 360) + 360) % 360, same = Int32Array.from({ length: w * h }, (_, i) => i); if (!box || !d) return { w, h, src: same };
    const right = d % 90 === 0, fix = (v) => (right ? Math.round(v) : v), c = fix(Math.cos((d * Math.PI) / 180)), s = fix(Math.sin((d * Math.PI) / 180));
    const odd = (box[0] + box[2] + box[1] + box[3]) % 2, cx = (box[0] + box[2] + odd) / 2, cy = (box[1] + box[3]) / 2;  // 中心對到格子，轉 90 度才會格對格
    const xs = [], ys = []; for (const x of [box[0], box[2]]) for (const y of [box[1], box[3]]) { xs.push(cx + (x - cx) * c - (y - cy) * s); ys.push(cy + (x - cx) * s + (y - cy) * c); }
    const pad = (at, n) => Math.max(0, Math.min((LIMIT - n) >> 1, Math.ceil(Math.max(-Math.min(...at), Math.max(...at) - n) - 1e-6))), px = pad(xs, w), py = pad(ys, h), W = w + px * 2, H = h + py * 2;
    const back = (x, y) => { const X = x + 0.5 - px - cx, Y = y + 0.5 - py - cy; return [cx + X * c + Y * s, cy - X * s + Y * c]; };
    const key = keys(img), line = right ? null : outline(key, w, h), src = new Int32Array(W * H).fill(-1); if (line) line.rim.forEach((v, i) => { if (v) key[i] = 0; });
    let big = { w, h, p: same }; if (!right) for (let i = 0; i < 3; i++) big = enlarge(big, key);
    const k = big.w / w;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [u, v] = back(x, y).map((n) => Math.floor(n * k)); if (u < 0 || v < 0 || u >= big.w || v >= big.h) continue;
      const i = big.p[v * big.w + u]; if (!line?.rim[i]) src[y * W + x] = i;
    }
    return { w: W, h: H, src: line ? redraw(src, W, H, w, h, key, line, back) : src };
  }
  /** 沿著轉好的內部補一圈外框，每格拿原本外框上最近的那格；一格寬的細桿中間漏掉的洞，再拿最近的內部格補上。 */
  function redraw(src, W, H, w, h, key, line, back) {
    const out = src.slice(), get = (map, x, y) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : map[y * W + x]), solid = (i) => i >= 0 && key[i] !== 0, body = (i) => solid(i) && !line.edge[i], full = (i) => i >= 0 && (key[i] !== 0 || line.rim[i] === 1);
    /** 原圖上離 (u, v) 最近、符合條件的格號；找不到回 -1。 */
    const nearest = (u, v, ok) => {
      let best = -1, near = Infinity;
      for (let b = Math.floor(v) - REACH; b <= v + REACH; b++) for (let a = Math.floor(u) - REACH; a <= u + REACH; a++) { const d = (a + 0.5 - u) ** 2 + (b + 0.5 - v) ** 2; if (d < near && a >= 0 && b >= 0 && a < w && b < h && ok(b * w + a)) { near = d; best = b * w + a; } }
      return best;
    };
    const each = (fn) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!full(out[y * W + x])) fn(x, y, y * W + x); };
    each((x, y, i) => { if (N4.some(([a, b]) => body(get(src, x + a, y + b)))) out[i] = nearest(...back(x, y), (k) => line.rim[k] === 1); });
    each((x, y, i) => {
      const [u, v] = back(x, y).map(Math.floor), raw = u < 0 || v < 0 || u >= w || v >= h ? -1 : v * w + u, side = N4.map(([a, b]) => full(get(out, x + a, y + b))); if (!full(raw) || !((side[0] && side[1]) || (side[2] && side[3]))) return;
      out[i] = side.every(Boolean) ? nearest(...back(x, y), body) : raw;  // 還露在外面的缺口補原本那格，亮色才不會跑到外框外
    });
    return out;
  }
  /** 翻轉的對照表：對內容中線左右翻（x）或上下翻（y），位置不動。 */
  function flipMap(img, axis) {
    const { w, h } = img, b = extent(img) || [0, 0, w, h], src = new Int32Array(w * h).fill(-1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const X = axis === "x" ? b[0] + b[2] - 1 - x : x, Y = axis === "y" ? b[1] + b[3] - 1 - y : y; if (X >= 0 && Y >= 0 && X < w && Y < h) src[y * w + x] = Y * w + X; }
    return { w, h, src };
  }
  /** 照對照表搬格子；同一張表可以套在同尺寸的每一層。 */
  function apply(img, map) { const d = new Uint8ClampedArray(map.w * map.h * 4); map.src.forEach((s, i) => { if (s >= 0) d.set(img.d.subarray(s * 4, s * 4 + 4), i * 4); }); return { w: map.w, h: map.h, d }; }
  const turn = (img, deg) => apply(img, turnMap(img, deg)), flip = (img, axis) => apply(img, flipMap(img, axis));
  // #endregion 對照表：新圖每一格該拿原圖哪一格

  // #region 命令列
  /** 整數倍放大過的圖還原成一格一像素。 */
  function native(img) {
    const key = keys(img), gcd = (a, b) => (b ? gcd(b, a % b) : a); let z = gcd(img.w, img.h);
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) { const i = y * img.w + x; if (x && key[i] !== key[i - 1]) z = gcd(z, x); if (y && key[i] !== key[i - img.w]) z = gcd(z, y); }
    if (z < 2) return img;
    const w = img.w / z, h = img.h / z; return apply(img, { w, h, src: Int32Array.from({ length: w * h }, (_, i) => Math.floor(i / w) * z * img.w + (i % w) * z) });
  }
  /** 讀命令列參數，不合用法就丟錯。 */
  function options(argv) {
    const take = (k) => { const i = argv.indexOf(k); return i < 0 ? null : argv.splice(i, 2)[1] || ""; };
    const deg = (take("--deg") ?? "0").split(",").map((v) => (v.trim() ? +v : NaN)), axis = take("--flip"), dir = take("--out") || ".", zoom = Math.round(+(take("--zoom") ?? 8)), file = argv[0];
    if (!file || deg.some((v) => !Number.isFinite(v)) || ![null, "x", "y"].includes(axis) || !(zoom >= 1)) throw Error("用法：node rotate.js 圖.png --deg 30（或 0,45,90） [--flip x|y] [--out 資料夾] [--zoom 8]");
    return { deg, axis, dir, zoom, file };
  }
  /** 命令列入口；結束碼 0 完成、2 參數或檔案有問題。 */
  function cli(argv) {
    const fs = require("fs"), path = require("path");
    try {
      const { deg, axis, dir, zoom, file } = options(argv), { encodePng } = require("./propgen.js"); let img = native(require("./refkit.js").readImage(file, 8192));
      if (Math.max(img.w, img.h) > LIMIT) throw Error(`這張圖有 ${img.w}×${img.h} 格，不像一格一像素的圖；先轉成真正的像素再旋轉（上限 ${LIMIT} 格）。`);
      if (axis) img = flip(img, axis);
      fs.mkdirSync(dir, { recursive: true });
      for (const v of deg) {
        const o = turn(img, v), base = path.join(dir, `${path.parse(file).name}${axis ? `_flip${axis}` : ""}_${v}deg`);
        fs.writeFileSync(`${base}.png`, encodePng(o)); fs.writeFileSync(`${base}_x${zoom}.png`, encodePng(o, zoom)); console.log(`${v} 度：${o.w}×${o.h} 格　${base}.png、${base}_x${zoom}.png`);
      }
      return 0;
    } catch (e) { console.error(e.message); return 2; }
  }
  // #endregion 命令列

  return { turnMap, flipMap, apply, turn, flip, extent, native, cli };
});
