/*
 * reference：量參考圖的外形，並拿成品外形來比。比例不靠 AI 目測，由程式量好再告訴它。
 * 座標和配方相同：0–100，長邊撐滿、短邊置中，x 與 y 用同一把尺。
 * 純資料運算，瀏覽器（app.js）與 Node（refkit.js、test.js）共用；圖的格式是 { w, h, d: RGBA }。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(); else root.Reference = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const N = 100, median = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  /** 和背景差多少以內算背景、影子與打光的亮斑最多可以差多少、相隔兩格差多少算邊、輪廓斷幾格以內不會漏。 */
  const NEAR = 20, SHADE = 80, EDGE = 7, GAP = 3;

  // #region 找出物件
  /** 背景色模型：用四邊的像素擬合平滑漸層（棚拍照背景多半上暗下亮），回傳 (x, y) => 三個色版。 */
  function backdrop({ w, h, d }, rim) {
    const basis = (i) => { const x = (i % w) / w - 0.5, y = ((i / w) | 0) / h - 0.5; return [1, x, y, x * x, y * y]; };
    let use = rim, fit = null;
    for (let round = 0; round < 4; round++) {
      fit = [0, 1, 2].map((c) => solve(use.map((i) => [basis(i), d[i * 4 + c]])));
      const model = (i) => fit.map((k) => basis(i).reduce((s, v, n) => s + v * k[n], 0)), miss = rim.map((i) => gapTo(d, i, model(i))), cut = Math.max(12, median([...miss]) * 2.5);
      use = rim.filter((_, n) => miss[n] < cut);  // 物件碰到圖邊的部分不算背景
    }
    return { at: (i) => fit.map((k) => basis(i).reduce((s, v, n) => s + v * k[n], 0)), share: use.length / rim.length };
  }
  /** 一格顏色和指定顏色差最多的色版差多少。 */
  const gapTo = (d, i, rgb) => Math.max(...[0, 1, 2].map((c) => Math.abs(d[i * 4 + c] - rgb[c])));
  /** 最小平方法；加一點點阻尼，邊上全同色也解得出來。 */
  function solve(rows) {
    const n = rows[0][0].length, m = Array.from({ length: n }, (_, a) => Array.from({ length: n + 1 }, (_, b) => rows.reduce((s, [v, y]) => s + v[a] * (b < n ? v[b] : y), 0) + (a === b ? 1e-3 : 0)));
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (a !== b) { const k = m[b][a] / m[a][a]; for (let c = a; c <= n; c++) m[b][c] -= k * m[a][c]; }
    return m.map((r, a) => r[n] / r[a]);
  }
  /** 上下左右的鄰格。 */
  const around = (i, w, h) => { const x = i % w; return [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w].filter((j) => j >= 0 && j < w * h); };
  /** 顏色突然變化的地方。 */
  function edges({ w, h, d }) {
    const e = new Uint8Array(w * h), rgb = (i) => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; e[i] = Math.max(gapTo(d, i - 1, rgb(i + 1)), gapTo(d, i - w, rgb(i + w))) > EDGE ? 1 : 0; } return e;
  }
  /** 遮罩往外長 r 格。 */
  function spread(m, w, h, r) { for (let k = 0; k < r; k++) { const n = m.slice(); for (let i = 0; i < w * h; i++) if (!m[i] && around(i, w, h).some((j) => m[j])) n[i] = 1; m = n; } return m; }
  /** 被物件圍住的背景（把手的洞、椅背的空隙）：顏色像背景，而且四周幾乎都是明顯的邊。白瓷上剛好和背景同色的一塊沒有邊，不算洞。 */
  function holes(fg, far, edge, w, h) {
    const seen = new Uint8Array(w * h), ok = (i) => fg[i] && !edge[i] && far[i] < NEAR;
    for (let s = 0; s < w * h; s++) {
      if (seen[s] || !ok(s)) continue; const cells = [s]; let rim = 0, sharp = 0; seen[s] = 1;
      for (let n = 0; n < cells.length; n++) for (const j of around(cells[n], w, h)) if (ok(j)) { if (!seen[j]) { seen[j] = 1; cells.push(j); } } else { rim++; sharp += edge[j] || !fg[j]; }
      if (cells.length < w * h * 0.003 || sharp < rim * 0.85) continue;
      const m = new Uint8Array(w * h); cells.forEach((i) => { m[i] = 1; }); spread(m, w, h, 1).forEach((v, i) => { if (v && far[i] < NEAR * 1.5) fg[i] = 0; });
    }
  }
  /** 從四邊往內吃掉背景與柔和的影子，回傳前景遮罩；背景太花就回 null。 */
  function foreground(img) {
    const { w, h, d } = img, fg = new Uint8Array(w * h), rim = [];
    for (let i = 0; i < w * h; i++) fg[i] = d[i * 4 + 3] > 127 ? 1 : 0;
    if (fg.filter((v) => !v).length > w * h * 0.02) return clean(fg, w, h);
    for (let x = 0; x < w; x++) rim.push(x, (h - 1) * w + x); for (let y = 0; y < h; y++) rim.push(y * w, y * w + w - 1);
    const bg = backdrop(img, rim); if (bg.share < 0.6) return null;
    const far = Array.from(fg, (_, i) => gapTo(d, i, bg.at(i))), edge = edges(img), open = fg.map((_, i) => (!edge[i] && far[i] < SHADE ? 1 : 0));
    const wide = spread(open.map((v) => 1 - v), w, h, GAP), out = new Uint8Array(w * h), q = rim.filter((i) => !wide[i] && far[i] < NEAR);  // 只走夠寬的路，輪廓斷一小段也漏不進物件
    q.forEach((i) => { out[i] = 1; }); while (q.length) for (const j of around(q.pop(), w, h)) if (!wide[j] && !out[j]) { out[j] = 1; q.push(j); }
    const back = spread(out, w, h, GAP + 1); for (let i = 0; i < w * h; i++) if (back[i] && (open[i] || far[i] < NEAR)) fg[i] = 0;
    holes(fg, far, edge, w, h);
    return clean(fg, w, h);
  }
  /** 只留大塊（不到最大塊 5% 的丟掉）；前景過小或幾乎佔滿整張就當作沒量到。 */
  function clean(fg, w, h) {
    const id = new Int32Array(w * h), size = [0];
    for (let s = 0; s < w * h; s++) {
      if (!fg[s] || id[s]) continue;
      const k = size.length, q = [s]; size.push(0); id[s] = k;
      while (q.length) { const i = q.pop(), x = i % w; size[k]++; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && fg[j] && !id[j]) { id[j] = k; q.push(j); } }
    }
    const top = Math.max(...size); let n = 0;
    for (let i = 0; i < w * h; i++) { fg[i] = id[i] && size[id[i]] >= top * 0.05 ? 1 : 0; n += fg[i]; }
    return n > w * h * 0.01 && n < w * h * 0.95 ? fg : null;
  }
  // #endregion 找出物件

  // #region 換成 0–100 座標
  /** 遮罩的外接框 [x0, y0, x1, y1]（含頭不含尾）。 */
  function bounds(fg, w, h) {
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let i = 0; i < w * h; i++) if (fg[i]) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
    return [x0, y0, x1, y1];
  }
  /** 外形：100×100 的遮罩，長邊撐滿、短邊置中；box 是原圖的外接框，side 是原圖幾個像素等於 100。 */
  function shape(fg, w, h) {
    const box = bounds(fg, w, h), side = Math.max(box[2] - box[0], box[3] - box[1]), cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2, m = new Uint8Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const X = Math.floor(cx + ((x + 0.5) / N - 0.5) * side), Y = Math.floor(cy + ((y + 0.5) / N - 0.5) * side);
      if (X >= 0 && Y >= 0 && X < w && Y < h) m[y * N + x] = fg[Y * w + X];
    }
    return { mask: m, box, side, size: [box[2] - box[0], box[3] - box[1]].map((v) => Math.round((v / side) * 100)) };
  }
  /** 量一張參考圖；量不到外形回 null。 */
  function measure(img) { const fg = foreground(img); return fg && shape(fg, img.w, img.h); }
  /** 成品（透明底像素圖）的外形，和參考圖用同一把尺。 */
  function outcome(img) { const fg = new Uint8Array(img.w * img.h); for (let i = 0; i < fg.length; i++) fg[i] = img.d[i * 4 + 3] ? 1 : 0; return shape(fg, img.w, img.h); }
  // #endregion 換成 0–100 座標

  // #region 寫成文字給 AI
  /** 某一橫列有內容的區段。 */
  function runs(mask, y) { const out = []; for (let x = 0, s = -1; x <= N; x++) { const on = x < N && mask[y * N + x]; if (on && s < 0) s = x; if (!on && s >= 0) { if (x - s > 1) out.push([s, x]); s = -1; } } return out; }
  const row = (mask, y) => runs(mask, y).map(([a, b]) => `${a}–${b}`).join("、") || "空";
  const LINES = [1, ...Array.from({ length: 19 }, (_, i) => (i + 1) * 5), 98];
  /** 外形量測表。 */
  function describe(s) { return `外接框寬 ${s.size[0]}、高 ${s.size[1]}（置中，長邊 100）。各高度的左右邊界：\n${LINES.filter((y) => runs(s.mask, y).length).map((y) => `y=${y}: x ${row(s.mask, y)}`).join("\n")}`; }
  /** 兩個外形的重疊率（交集／聯集）。 */
  function overlap(a, b) { let i = 0, u = 0; for (let k = 0; k < N * N; k++) { i += a.mask[k] & b.mask[k]; u += a.mask[k] | b.mask[k]; } return u ? i / u : 0; }
  /** 列出成品和參考圖差最多的高度。 */
  function differences(ref, out) {
    const gap = (y) => { let n = 0; for (let x = 0; x < N; x++) n += ref.mask[y * N + x] ^ out.mask[y * N + x]; return n; };
    return LINES.filter((y) => gap(y) > 4).map((y) => `y=${y}: 參考圖 x ${row(ref.mask, y)}，成品 x ${row(out.mask, y)}`).join("\n");
  }
  /** 照參考圖作畫的規則與量測數字；shapes 每張一個，量不到的是 null。 */
  function guide(shapes) {
    const data = shapes.map((s, i) => `參考圖 ${i + 1}：${s ? describe(s) : "背景太花，程式量不到外形；自己看座標格估，座標格是整張圖，畫的時候只取主要物件並重新放大到長邊 100。"}`).join("\n\n");
    return `使用者附了參考圖。每張附圖左半是原圖，右半是同一張圖疊上 0–100 座標格（就是配方座標）。
- 照圖畫，不要畫成這類東西的通用正面款：視角、透視、寬高比、各部位的位置與大小都以圖為準，不誇張、不簡化成對稱。
- 先在 JSON 最前面寫 "view"：一句話講視角與看得到哪幾個面；再寫 "points"：主要角點與部位的座標（從右半的座標格讀），然後 parts 的座標必須用這些點。
- 剪影必須吻合下面的量測數字（程式量的，比目測準）。沒有內容的空隙要留空，例如桌腳之間、把手的洞。
- 顏色取圖上的實際顏色：各面顏色差明顯時，一面一個材質、取那一面的中間色、tone 用 0（此時材質數可到 8）。背景、影子、文字、浮水印不畫。
- 使用者的描述優先。描述說只參考配色或風格時，造型不用照圖，並在 JSON 寫 "refUse":"style"；否則寫 "refUse":"shape"。

${data}`;
  }
  /** 比對後的修正要求；diff 是 differences 的結果，可以沒有。 */
  const fixTask = (diff) => `附圖左半是參考圖，右半是這份配方畫出來的成品，兩邊用同一把 0–100 座標尺。逐一比對視角、各面的角點、部位位置與大小、空隙，把成品改到和參考圖一致。${diff ? `\n剪影差最多的高度：\n${diff}` : ""}`;
  // #endregion 寫成文字給 AI

  return { measure, outcome, describe, overlap, differences, guide, fixTask, GOOD: 0.9 };
});
