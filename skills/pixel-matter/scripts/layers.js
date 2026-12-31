/*
 * layers：手修用的圖層模型。圖層數量不限；配方的 6 步只是起手的 6 層，之後可任意加、刪、排、合併。
 * 純資料運算，不碰畫面；瀏覽器（editor.js）與 Node（test.js）共用。
 * 圖層的 img 一律「先複製再改」，所以復原只要記住舊的 doc，不必整份拷貝。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./rotate.js")); else root.Layers = factory(root.Rotate);
})(typeof self !== "undefined" ? self : this, function (Rotate) {
  "use strict";

  // #region 像素圖
  const makeImg = (w, h) => ({ w, h, d: new Uint8ClampedArray(w * h * 4) });
  const clone = (img) => ({ w: img.w, h: img.h, d: img.d.slice() });
  const inside = (img, x, y) => x >= 0 && y >= 0 && x < img.w && y < img.h;
  const at = (img, x, y) => { const i = (y * img.w + x) * 4; return inside(img, x, y) ? [...img.d.subarray(i, i + 4)] : [0, 0, 0, 0]; };
  const sameColor = (a, b) => (!a[3] && !b[3]) || (a[3] === b[3] && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
  /** 把 src 蓋到 dst 上（不透明的格子才蓋），可位移。 */
  function blit(dst, src, ox = 0, oy = 0) {
    for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
      const i = (y * src.w + x) * 4; if (src.d[i + 3] && inside(dst, x + ox, y + oy)) dst.d.set(src.d.subarray(i, i + 4), ((y + oy) * dst.w + x + ox) * 4);
    }
    return dst;
  }
  // #endregion 像素圖

  // #region 建立文件
  let seq = 0;
  /** 建一層；base 是配方第幾步（自己加的圖層沒有 base）。 */
  const layer = (name, img, base) => ({ id: `${Date.now().toString(36)}${(seq++).toString(36)}`, name, img, base, visible: true, locked: false });
  /** 6 步圖拆成 6 層：每層只留和前一步不同的格子，疊到第 k 層剛好等於第 k 步。 */
  function split(steps, labels) {
    return steps.map((s, k) => {
      const img = clone(s);
      if (k) for (let i = 0; i < s.d.length; i += 4) if (sameColor(s.d.subarray(i, i + 4), steps[k - 1].d.subarray(i, i + 4))) img.d.fill(0, i, i + 4);
      return layer(labels[k], img, k + 1);
    });
  }
  /** 新文件：給一組圖層，最上面加一層空白「手修」並選它，直接畫不會動到底下。 */
  function create(name, layers) {
    const { w, h } = layers[0].img, top = layer("手修 1", makeImg(w, h));
    return { name, w, h, layers: [...layers, top], active: top.id };
  }
  // #endregion 建立文件

  // #region 圖層操作（都回傳新文件，不改原本的）
  const index = (doc, id = doc.active) => doc.layers.findIndex((l) => l.id === id);
  const active = (doc) => doc.layers[index(doc)];
  const withLayers = (doc, layers, act = doc.active) => ({ ...doc, layers, active: act });
  /** 改某一層的欄位。 */
  const patch = (doc, id, v) => withLayers(doc, doc.layers.map((l) => (l.id === id ? { ...l, ...v } : l)));
  /** 在目前圖層上方插入一層並選它。 */
  function insert(doc, l) { const a = doc.layers.slice(); a.splice(index(doc) + 1, 0, l); return withLayers(doc, a, l.id); }
  /** 加一層空白圖層。 */
  function add(doc) {
    const used = new Set(doc.layers.map((l) => l.name)); let n = 1; while (used.has(`手修 ${n}`)) n++;
    return insert(doc, layer(`手修 ${n}`, makeImg(doc.w, doc.h)));
  }
  /** 複製目前圖層。 */
  const duplicate = (doc) => insert(doc, layer(`${active(doc).name} 複本`, active(doc).img));
  /** 刪掉目前圖層；只剩一層時不動。 */
  function remove(doc) {
    if (doc.layers.length < 2) return doc;
    const i = index(doc), a = doc.layers.filter((_, k) => k !== i); return withLayers(doc, a, a[Math.max(0, i - 1)].id);
  }
  /** 目前圖層上移（+1）或下移（-1）。 */
  function move(doc, dir) {
    const i = index(doc), j = i + dir; if (j < 0 || j >= doc.layers.length) return doc;
    const a = doc.layers.slice(); [a[i], a[j]] = [a[j], a[i]]; return withLayers(doc, a);
  }
  /** 目前圖層併進下面一層。 */
  function mergeDown(doc) {
    const i = index(doc); if (i < 1) return doc;
    const low = doc.layers[i - 1], a = doc.layers.slice(); a.splice(i - 1, 2, { ...low, img: blit(clone(low.img), doc.layers[i].img) }); return withLayers(doc, a, low.id);
  }
  /** 整層平移；移出畫布的格子會消失。 */
  const shift = (doc, dx, dy) => patch(doc, doc.active, { img: blit(makeImg(doc.w, doc.h), active(doc).img, dx, dy) });
  /** 改畫布大小，內容水平置中、底部對齊（物件站的地面不動）。 */
  function resize(doc, w, h) {
    const ox = Math.trunc((w - doc.w) / 2), oy = h - doc.h;
    return { ...doc, w, h, layers: doc.layers.map((l) => ({ ...l, img: blit(makeImg(w, h), l.img, ox, oy) })) };
  }
  /** 轉過的文件記得原稿與角度：連續調角度永遠從原稿重轉，不會越轉越爛；畫過別的就從新的樣子算起。 */
  const turned = new WeakMap();
  const origin = (doc, whole) => { const t = turned.get(doc); return t && t.whole === whole ? t : { doc, deg: 0, whole }; };
  /** 目前轉了幾度（離原稿）。 */
  const angle = (doc, whole) => origin(doc, whole).deg;
  const subject = (doc, whole) => (whole ? flatten(doc) : active(doc).img);
  /** 照同一張對照表搬圖層；沒被選到的圖層只跟著補到新畫布大小。 */
  function remap(doc, map, whole) {
    const ox = (map.w - doc.w) / 2, oy = (map.h - doc.h) / 2, stay = (l) => (ox || oy ? { ...l, img: blit(makeImg(map.w, map.h), l.img, ox, oy) } : l);
    return { ...doc, w: map.w, h: map.h, layers: doc.layers.map((l) => (whole || l.id === doc.active ? { ...l, img: Rotate.apply(l.img, map) } : stay(l))) };
  }
  /** 轉到離原稿 deg 度；whole 是整份一起轉，否則只轉目前圖層。畫布不夠大會自動加大。 */
  function rotate(doc, deg, whole) {
    const from = origin(doc, whole).doc; if (!(deg % 360)) return from;
    const out = remap(from, Rotate.turnMap(subject(from, whole), deg), whole); turned.set(out, { doc: from, deg, whole }); return out;
  }
  /** 左右（x）或上下（y）翻轉。 */
  const flip = (doc, axis, whole) => remap(doc, Rotate.flipMap(subject(doc, whole), axis), whole);
  /** 換掉配方產生的基本圖層，自己加的圖層保留並疊在上面。 */
  function rebase(doc, base) {
    const { w, h } = base[0].img, own = resize(doc, w, h).layers.filter((l) => !l.base), layers = [...base, ...own];
    return { ...doc, w, h, layers, active: layers.some((l) => l.id === doc.active) ? doc.active : layers[layers.length - 1].id };
  }
  // #endregion 圖層操作（都回傳新文件，不改原本的）

  // #region 合成
  /** 疊出目前看到的樣子。 */
  const flatten = (doc) => doc.layers.reduce((o, l) => (l.visible ? blit(o, l.img) : o), makeImg(doc.w, doc.h));
  /** 每疊一層的樣子：有幾層就有幾步，隱藏與空白的層不算。 */
  function stages(doc) {
    const acc = makeImg(doc.w, doc.h);
    return doc.layers.filter((l) => l.visible && l.img.d.some((v) => v)).map((l) => ({ name: l.name, img: clone(blit(acc, l.img)) }));
  }
  // #endregion 合成

  // #region 畫筆
  /** 兩點之間的格子（含端點）。 */
  function lineCells(x0, y0, x1, y1) {
    const out = [], dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy;
    for (;;) { out.push([x0, y0]); if (x0 === x1 && y0 === y1) return out; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
  }
  /** 把格子擴成 size×size 筆刷；mirror 時對畫布中線左右各一份。 */
  function brush(cells, size, mirror, w) {
    const o = (size - 1) >> 1, out = [];
    for (const [x, y] of cells) for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) { const X = x + i - o, Y = y + j - o; out.push([X, Y]); if (mirror) out.push([w - 1 - X, Y]); }
    return out;
  }
  /** 直接在 img 上塗；c 為 null 是擦掉，mask 有給就只塗 mask 不透明的格子。 */
  function paint(img, cells, c, mask) {
    for (const [x, y] of cells) if (inside(img, x, y) && (!mask || at(mask, x, y)[3])) img.d.set(c || [0, 0, 0, 0], (y * img.w + x) * 4);
    return img;
  }
  /** 油漆桶範圍：照看到的畫面找同色格；all 是全圖同色，否則只找相連的。 */
  function region(view, x, y, all) {
    if (!inside(view, x, y)) return [];
    const c = at(view, x, y), hit = (a, b) => inside(view, a, b) && sameColor(at(view, a, b), c), out = [];
    if (all) { for (let b = 0; b < view.h; b++) for (let a = 0; a < view.w; a++) if (hit(a, b)) out.push([a, b]); return out; }
    const seen = new Uint8Array(view.w * view.h), q = [[x, y]]; seen[y * view.w + x] = 1;
    while (q.length) { const [a, b] = q.pop(); out.push([a, b]); for (const [i, j] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]]) if (hit(i, j) && !seen[j * view.w + i]) { seen[j * view.w + i] = 1; q.push([i, j]); } }
    return out;
  }
  /** 看到的畫面用了哪些顏色，暗到亮。 */
  function colors(view) {
    const m = new Map(); for (let i = 0; i < view.d.length; i += 4) if (view.d[i + 3]) m.set((view.d[i] << 16) | (view.d[i + 1] << 8) | view.d[i + 2], 1);
    const lum = (k) => (k >> 16) * 0.299 + ((k >> 8) & 255) * 0.587 + (k & 255) * 0.114;
    return [...m.keys()].sort((a, b) => lum(a) - lum(b)).map((k) => "#" + k.toString(16).padStart(6, "0"));
  }
  // #endregion 畫筆

  // #region 存檔格式
  /** 文件轉成可存的 JSON：每層是色表加 [色號, 連續格數…]，0 號是透明。 */
  function pack(doc) {
    return { format: "pixel-matter-layers", version: 1, ...doc, layers: doc.layers.map(({ img, ...l }) => {
      const pal = [], run = [];
      for (let i = 0; i < img.d.length; i += 4) {
        const k = img.d[i + 3] ? ((img.d[i] << 16) | (img.d[i + 1] << 8) | img.d[i + 2]) : -1; let n = 0;
        if (k >= 0) { n = pal.indexOf(k) + 1; if (!n) n = pal.push(k); }
        if (run.length && run[run.length - 2] === n) run[run.length - 1]++; else run.push(n, 1);
      }
      return { ...l, pal, run };
    }) };
  }
  /** 讀回 pack 的結果；格式不對就丟錯。 */
  function unpack(o) {
    const size = (v) => Number.isInteger(v) && v > 0 && v <= 512;
    if (!o || o.format !== "pixel-matter-layers" || !size(o.w) || !size(o.h) || !Array.isArray(o.layers) || !o.layers.length) throw new Error("這不是手修存檔");
    const { format, version, ...doc } = o;
    doc.layers = o.layers.map(({ pal, run, ...l }) => {
      const img = makeImg(o.w, o.h); let p = 0;
      for (let i = 0; i < run.length; i += 2) for (let n = 0; n < run[i + 1] && p < o.w * o.h; n++, p++) if (run[i]) { const k = pal[run[i] - 1]; img.d.set([k >> 16, (k >> 8) & 255, k & 255, 255], p * 4); }
      return { ...l, name: String(l.name), img };
    });
    if (index(doc) < 0) doc.active = doc.layers[doc.layers.length - 1].id;
    return doc;
  }
  // #endregion 存檔格式

  return { makeImg, clone, at, layer, split, create, active, index, patch, add, duplicate, remove, move, mergeDown, shift, resize, angle, rotate, flip, rebase, flatten, stages, lineCells, brush, paint, region, colors, pack, unpack };
});
