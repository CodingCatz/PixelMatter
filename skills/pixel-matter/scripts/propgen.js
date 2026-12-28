/*
 * propgen：把「配方」（零件形狀＋材質＋紋理的 JSON）畫成像素物件，任何物件都能組。
 * 瀏覽器（preview.html）與 Node 共用同一份；配方格式見下方 GUIDE，或跑 node propgen.js --guide。
 *
 * Node 用法：node propgen.js 配方.json [--dots 48] [--zoom 8] [--out 資料夾] [--steps]
 *           node propgen.js --guide    印出配方格式說明
 *   輸出 <名稱>.png（1 像素點＝1 像素）與 <名稱>_x<zoom>.png；--steps 另存 6 步。配方可以是單一物件或陣列，.json 或 .js 皆可。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) { module.exports = api; if (require.main === module) api.cli(process.argv.slice(2)); }
  else root.PropGen = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // #region 像素圖
  const OUTLINE = [20, 16, 24, 255];
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  /** 建一張透明像素圖。 */
  const makeImg = (w, h) => ({ w, h, d: new Uint8ClampedArray(w * h * 4) });
  /** 寫某格顏色（超界忽略）。 */
  function setPx(img, x, y, c) {
    if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
    img.d.set(c, (y * img.w + x) * 4);
  }
  // #endregion 像素圖

  // #region 色彩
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
    const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return Math.round((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255); };
    return [f(0), f(8), f(4), 255];
  }
  /** 十六進位色轉 RGB。 */
  const hex2rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  /**
   * 物理材質 → 明暗（理由見 SKILL.md「由物理材質決定明暗」）：
   * dark [最暗倍率, 暗倍率]、light [亮補量, 最亮補量]、q 五階各佔多少受光面積；
   * spark 有高光點；bounce 映出環境色；metal 沒有漫射，陰影不因淺色變淡，高光帶本色。
   */
  const KINDS = {
    ceramic: { label: "陶瓷、釉面", dark: [0.46, 0.7], light: [0.32, 0.65], q: [0.15, 0.4, 0.75, 0.93], spark: 1, bounce: 1 },
    plastic: { label: "塑膠、烤漆", dark: [0.42, 0.68], light: [0.3, 0.6], q: [0.15, 0.4, 0.77, 0.94], spark: 1, bounce: 1 },
    metal: { label: "金屬", dark: [0.34, 0.62], light: [0.42, 0.78], q: [0.2, 0.45, 0.68, 0.88], spark: 1, metal: 1 },
    glass: { label: "玻璃", dark: [0.55, 0.78], light: [0.4, 0.75], q: [0.08, 0.26, 0.8, 0.93], spark: 1, bounce: 1 },
    gem: { label: "寶石、冰", dark: [0.4, 0.68], light: [0.4, 0.75], q: [0.18, 0.42, 0.72, 0.9], spark: 1, bounce: 1 },
    liquid: { label: "液體", dark: [0.5, 0.74], light: [0.3, 0.62], q: [0.12, 0.34, 0.78, 0.94], spark: 1, bounce: 1 },
    wood: { label: "木頭", dark: [0.45, 0.7], light: [0.2, 0.38], q: [0.15, 0.4, 0.75, 0.96] },
    stone: { label: "石頭、磚土", dark: [0.46, 0.7], light: [0.18, 0.34], q: [0.18, 0.44, 0.76, 0.97] },
    cloth: { label: "布料", dark: [0.54, 0.77], light: [0.16, 0.3], q: [0.14, 0.4, 0.74, 0.97] },
    leather: { label: "皮革、橡膠", dark: [0.44, 0.7], light: [0.26, 0.5], q: [0.16, 0.42, 0.78, 0.95] },
    paper: { label: "紙、羽毛", dark: [0.6, 0.8], light: [0.18, 0.34], q: [0.12, 0.36, 0.74, 0.97] },
    fur: { label: "毛髮", dark: [0.5, 0.74], light: [0.24, 0.44], q: [0.15, 0.4, 0.76, 0.96] },
    leaf: { label: "葉子、植物", dark: [0.5, 0.75], light: [0.26, 0.48], q: [0.15, 0.4, 0.75, 0.94] },
    flesh: { label: "皮膚、食物、蠟", dark: [0.58, 0.79], light: [0.26, 0.5], q: [0.13, 0.37, 0.76, 0.94] },
    glow: { label: "發光體", dark: [0.72, 0.88], light: [0.45, 0.82], q: [0.12, 0.34, 0.58, 0.82], glow: 1 },
    matte: { label: "其他：霧面", dark: [0.5, 0.74], light: [0.2, 0.36], q: [0.15, 0.4, 0.74, 2] },
    soft: { label: "其他：一般", dark: [0.45, 0.7], light: [0.3, 0.6], q: [0.15, 0.4, 0.75, 0.94] },
    shiny: { label: "其他：光滑", dark: [0.42, 0.68], light: [0.32, 0.65], q: [0.15, 0.4, 0.75, 0.93], spark: 1, bounce: 1 },
  };
  /** 一個材質用哪一種 KINDS；kind 優先，finish 是它的別名，認不得就當一般。 */
  const kindOf = (mat) => [mat.kind, mat.finish].find((k) => Object.hasOwn(KINDS, k)) || "soft";
  /** 陰影保留幾成深度：越淺的表面把越多光彈回自己的暗部，陰影就越淡；金屬與發光體不適用。 */
  function shadowKept(rgb, f) {
    if (f.metal || f.glow) return 1;
    const y = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255, t = Math.min(1, Math.max(0, (y - 0.5) / 0.32));
    return 1 - 0.6 * t * t * (3 - 2 * t);
  }
  /**
   * 材質球的細調參數：面板、檢查與 AI 說明都讀這一份。倍率類 1＝照模板；沒寫的參數就用模板的預設。
   * type：range 滑桿、pick 選項、color 顏色；need 是要先開哪個參數才有作用。
   */
  const PARAMS = {
    depth: { group: "陰影", label: "深淺", type: "range", min: 0, max: 2, step: 0.1, def: 1, note: "陰影深淺倍率" },
    shadow: { group: "陰影", label: "範圍", type: "range", min: 0, max: 2, step: 0.1, def: 1, note: "陰影面積倍率" },
    sat: { group: "陰影", label: "飽和", type: "range", min: 0, max: 2, step: 0.1, def: 1, note: "陰影飽和倍率" },
    tintAmt: { group: "陰影", label: "染色", type: "range", min: 0, max: 1, step: 0.05, def: 0, note: "陰影染色強度，顏色用 tint" },
    tint: { group: "陰影", label: "染成", type: "color", def: "#3f4fa8", need: "tintAmt", note: "陰影染成什麼色" },
    light: { group: "亮部", label: "亮度", type: "range", min: 0, max: 2, step: 0.1, def: 1, note: "亮部亮度倍率" },
    lit: { group: "亮部", label: "範圍", type: "range", min: 0, max: 2, step: 0.1, def: 1, note: "亮部面積倍率" },
    litTintAmt: { group: "亮部", label: "染色", type: "range", min: 0, max: 1, step: 0.05, def: 0, note: "亮部染色強度，顏色用 litTint" },
    litTint: { group: "亮部", label: "染成", type: "color", def: "#ffd98a", need: "litTintAmt", note: "亮部染成什麼色" },
    spark: { group: "高光與反射", label: "高光點", type: "pick", options: [[0, "無"], [1, "小點"], [2, "大塊"], [3, "星芒"]], def: 0, note: "高光點" },
    sparkTint: { group: "高光與反射", label: "高光帶色", type: "range", min: 0, max: 1, step: 0.05, def: 0, need: "spark", note: "高光帶多少本色，0 是白" },
    band: { group: "高光與反射", label: "反射帶", type: "range", min: 0, max: 2, step: 0.5, def: 0, note: "金屬那種亮部夾暗、暗部夾亮的條帶寬度" },
    bounce: { group: "高光與反射", label: "反射光", type: "range", min: 0, max: 3, step: 0.5, def: 0, note: "暗側邊緣映出環境色的長度" },
    bounceColor: { group: "高光與反射", label: "反射色", type: "color", def: "", need: "bounce", note: "反射光的顏色，省略自動配" },
    texture: { group: "表面紋理", label: "紋理", type: "pick", options: [["", "無"], ["grain", "橫木紋"], ["vgrain", "直木紋"], ["speckle", "短點"], ["dots", "斑點"], ["weave", "織紋"], ["brick", "磚縫"], ["scales", "鱗片"], ["hatch", "斜紋"], ["stripe", "直條"], ["check", "方格"]], def: "", note: "長在表面的紋理" },
    texAmt: { group: "表面紋理", label: "多寡", type: "range", min: 0.05, max: 1, step: 0.05, def: 0.3, need: "texture", note: "紋理多寡；織紋以後的規則圖案 1 是完整、越小越斑駁" },
    texSize: { group: "表面紋理", label: "大小", type: "range", min: 1, max: 4, step: 1, def: 1, need: "texture", note: "紋理大小" },
    texTone: { group: "表面紋理", label: "明暗", type: "pick", options: [[-2, "很暗"], [-1, "暗一階"], [1, "亮一階"], [2, "很亮"]], def: -1, need: "texture", note: "紋理比底色暗或亮幾階" },
    steps: { group: "像素畫法", label: "色階數", type: "range", min: 1, max: 5, step: 1, def: 5, note: "用幾階色，1 是平塗" },
    dither: { group: "像素畫法", label: "網點過渡", type: "range", min: 0, max: 1, step: 0.25, def: 0, note: "明暗交界用網點混合" },
    edge: { group: "像素畫法", label: "外框", type: "pick", options: [["auto", "跟整張"], ["black", "全黑"], ["lit", "受光側暗色"], ["self", "全部暗色"]], def: "auto", note: "這個材質邊緣的外框" },
  };
  /** 規則圖案：照格子座標決定哪些格要上色，k 是大小。 */
  const PATTERNS = {
    weave: (x, y, k) => { const r = Math.floor(y / k); return mod(r, 2) === 0 && mod(Math.floor(x / k) + r, 4) < 2; },
    brick: (x, y, k) => { const h = 2 * k + 2, w = 4 * k + 3, r = Math.floor(y / h); return mod(y, h) === 0 || mod(x + (mod(r, 2) ? Math.floor(w / 2) : 0), w) === 0; },
    scales: (x, y, k) => { const w = 2 * k + 3, h = k + 2, r = Math.floor(y / h), d = Math.abs(mod(x + (mod(r, 2) ? (w + 1) >> 1 : 0), w + 1) - (w + 1) / 2) / ((w + 1) / 2); return mod(y, h) === h - 1 - Math.round(d ** 2 * (h - 1)); },
    hatch: (x, y, k) => mod(x + y, 2 * k + 2) < Math.ceil(k / 2),
    stripe: (x, y, k) => mod(x, 3 * k + 1) < k,
    check: (x, y, k) => mod(Math.floor(x / (k + 1)) + Math.floor(y / (k + 1)), 2) === 0,
  };
  const mod = (a, b) => ((a % b) + b) % b, HEX = /^#[0-9a-f]{6}$/i;
  /** 某種模板的預設參數。 */
  function defaults(kind, texture) {
    const f = KINDS[kind], d = Object.fromEntries(Object.entries(PARAMS).map(([k, p]) => [k, p.def]));
    return { ...d, spark: f.spark ? 1 : 0, sparkTint: f.metal ? 0.5 : 0, bounce: f.bounce ? 1 : 0, edge: f.glow ? "self" : "auto", texAmt: Object.hasOwn(PATTERNS, texture) ? 1 : 0.3 };
  }
  /** 一個材質完整的參數：模板預設加上它自己的細調；超出範圍的收回來，看不懂的當沒寫。 */
  function settings(mat) {
    const m = typeof mat === "string" ? { color: mat } : mat, pickOf = (p, v) => p.options.find(([o]) => String(o) === String(v))?.[0], out = defaults(kindOf(m), m.texture);
    for (const [k, p] of Object.entries(PARAMS)) {
      const v = m[k]; if (v === undefined || v === null) continue;
      if (p.type === "range") { if (Number.isFinite(+v) && v !== "") out[k] = Math.min(p.max, Math.max(p.min, +v)); } else if (p.type === "color") { if (HEX.test(v)) out[k] = v; } else out[k] = pickOf(p, v) ?? out[k];
    }
    return out;
  }
  /** 染色：換掉色相與飽和、保留原本的亮度，再按強度混回去。 */
  function dye(c, hex, amount) {
    if (!amount) return c; const [h, s] = rgb2hsl(hex2rgb(hex)), t = hsl2rgb(h, s, rgb2hsl(c)[2]); return [0, 1, 2].map((i) => Math.round(c[i] + (t[i] - c[i]) * amount)).concat(255);
  }
  /** 只用幾階色時，五階各併到哪一階。 */
  const MERGE = { 1: [2, 2, 2, 2, 2], 2: [1, 1, 2, 2, 2], 3: [1, 1, 2, 3, 3], 4: [1, 1, 2, 3, 4], 5: [0, 1, 2, 3, 4] };
  /** 一顆材質球的五階色＋接縫色＋環境色＋高光點；同色相，暗部提高飽和（灰色材質不加飽和）。shade 是整張的陰影濃淡，1 為標準。 */
  function makeRamp(mat, shade = 1) {
    const m = typeof mat === "string" ? { color: mat } : mat, f = KINDS[kindOf(m)], o = settings(m), rgb = hex2rgb(m.color);
    const [h, s, l] = rgb2hsl(rgb), kept = shadowKept(rgb, f) * Math.min(1.5, Math.max(0.2, num(shade, 1))) * o.depth;
    // 近白、近灰的材質 HSL 飽和度會虛高，直接壓暗會變橄欖黃，改用實際彩度決定暗部飽和
    const c = s * (1 - Math.abs(2 * l - 1)), up = Math.min(1, c / 0.3), sd = Math.min(s, c * 1.5 + 0.03);
    const dk = (k, ds, keep = kept) => hsl2rgb(h, (sd + ds * up) * o.sat, l * Math.max(0.12, 1 - (1 - k) * keep)), lt = (k, ds) => hsl2rgb(h, s - ds * up, l + (1 - l) * Math.min(1, k * o.light));
    const five = [dye(dk(f.dark[0], 0.14), o.tint, o.tintAmt), dye(dk(f.dark[1], 0.07), o.tint, o.tintAmt * 0.7), hsl2rgb(h, s, l), dye(lt(f.light[0], 0.04), o.litTint, o.litTintAmt * 0.7), dye(lt(f.light[1], 0.1), o.litTint, o.litTintAmt)];
    const auto = () => (m.bounce > 0 || up > 0.35) && hsl2rgb(h + 200, Math.max(0.3, s * 0.55), Math.min(0.62, Math.max(0.3, l * 0.9)));
    return {
      tones: MERGE[Math.round(o.steps)].map((i) => five[i]), seam: dye(dk(f.dark[0], 0.14, Math.max(kept, 0.7)), o.tint, o.tintAmt),
      line: hsl2rgb(h, sd + 0.1 * up, Math.min(l * 0.36, 0.2)), acc: o.bounce > 0 && (o.bounceColor ? [...hex2rgb(o.bounceColor), 255] : auto()),
      spk: hsl2rgb(h, up * (0.2 + 0.8 * o.sparkTint), 0.97 - 0.1 * o.sparkTint), q: quota(f.q, o), o, glow: !!f.glow,
    };
  }
  /** 五階各佔多少受光面積：陰影往上長，亮部往下長。 */
  function quota(q, o) {
    const a = o.shadow, b = o.lit, up = (v) => (b === 1 ? v : 1 - (1 - v) * b); return [q[0] * a, q[1] * a, up(q[2]), up(q[3])];
  }
  /** 一個顏色的五階色（暗到亮），手修時挑色用。 */
  const tones = (color) => makeRamp(color).tones.map((c) => "#" + c.slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join(""));
  // #endregion 色彩

  // #region 形狀
  /** 多邊形 SDF（負值在內）。 */
  function sdPoly(p, x, y) {
    let d = Infinity, inside = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [ax, ay] = p[i], [bx, by] = p[j], ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay;
      const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1)));
      d = Math.min(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
      if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
    return (inside ? -1 : 1) * Math.sqrt(d);
  }
  /** 折線距離（未減線寬）；半徑可沿線從 r0 漸變到 r1。 */
  function sdLine(p, x, y, r0, r1) {
    let best = Infinity; const n = p.length - 1;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = p[i], [bx, by] = p[i + 1], ex = bx - ax, ey = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
      best = Math.min(best, Math.hypot(x - ax - ex * t, y - ay - ey * t) - (r0 + (r1 - r0) * ((i + t) / n)));
    }
    return best;
  }
  /** 把控制點變成平滑曲線（Catmull-Rom）。 */
  function smooth(p, closed) {
    const n = p.length, out = [], at = (i) => (closed ? p[(i + n) % n] : p[Math.max(0, Math.min(n - 1, i))]);
    for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < 8; k++) {
      const t = k / 8, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
      out.push([0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t)));
    }
    if (!closed) out.push(p[n - 1]);
    return out;
  }
  const num = (v, d) => (Number.isFinite(+v) && v !== null && v !== "" ? +v : d);
  /** 把一個零件編成 {sdf, 外框範圍, 立體感}；座標 0–100，y 向下。 */
  function compilePart(p) {
    const [cx, cy] = p.at || [50, 50], [w, h] = p.size || [40, 40], hw = Math.max(0.5, w / 2), hh = Math.max(0.5, h / 2);
    let f, box, path = null, form = p.form;
    if (["poly", "blob", "line"].includes(p.shape) && !(Array.isArray(p.pts) && p.pts.length >= (p.shape === "line" ? 2 : 3))) throw new Error(`零件「${p.name || p.shape}」缺 pts 座標`);
    if (p.shape === "ellipse") {
      f = (x, y) => { const k = Math.hypot((x - cx) / hw, (y - cy) / hh); return (k - 1) * Math.min(hw, hh); };
      box = [cx - hw, cy - hh, cx + hw, cy + hh]; form = form || "ball";
    } else if (p.shape === "box") {
      const r = Math.min(num(p.r, 0), hw, hh), tp = num(p.taper, 0);  // taper：頂邊比底邊窄多少（負值＝上寬下窄）
      f = (x, y) => {
        const v = Math.max(0, Math.min(1, (y - cy + hh) / (2 * hh))), half = Math.max(0.5, hw - (tp > 0 ? tp * (1 - v) : -tp * v) / 2);
        const qx = Math.abs(x - cx) - half + r, qy = Math.abs(y - cy) - hh + r;
        return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
      };
      box = [cx - hw, cy - hh, cx + hw, cy + hh]; form = form || "flat";
    } else if (p.shape === "ring") {
      const t = num(p.width, 6) / 2;
      f = (x, y) => Math.abs((Math.hypot((x - cx) / hw, (y - cy) / hh) - 1) * Math.min(hw, hh) + t) - t;
      box = [cx - hw, cy - hh, cx + hw, cy + hh]; form = form || "puff";
    } else if (p.shape === "poly" || p.shape === "blob") {
      const pts = p.shape === "blob" ? smooth(p.pts, true) : p.pts;
      f = (x, y) => sdPoly(pts, x, y);
      box = [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))];
      form = form || (p.shape === "blob" ? "puff" : "flat");
    } else if (p.shape === "line") {
      const pts = p.curve ? smooth(p.pts, false) : p.pts, r0 = num(p.width, 6) / 2, r1 = num(p.width2, r0 * 2) / 2, R = Math.max(r0, r1);
      f = (x, y) => sdLine(pts, x, y, r0, r1); path = { pts, width: R * 2 };
      box = [Math.min(...pts.map((q) => q[0])) - R, Math.min(...pts.map((q) => q[1])) - R, Math.max(...pts.map((q) => q[0])) + R, Math.max(...pts.map((q) => q[1])) + R];
      form = form || "puff";
    } else throw new Error(`不認得的形狀：${p.shape}（可用 ellipse box ring poly blob line）`);
    const a = (num(p.rot, 0) * Math.PI) / 180;
    if (a) {
      path = null; const g = f, mx = (box[0] + box[2]) / 2, my = (box[1] + box[3]) / 2, c = Math.cos(a), s = Math.sin(a), b = box;
      f = (x, y) => g(mx + (x - mx) * c + (y - my) * s, my - (x - mx) * s + (y - my) * c);
      const cs = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map(([x, y]) => [mx + (x - mx) * c - (y - my) * s, my + (x - mx) * s + (y - my) * c]);
      box = [Math.min(...cs.map((q) => q[0])), Math.min(...cs.map((q) => q[1])), Math.max(...cs.map((q) => q[0])), Math.max(...cs.map((q) => q[1]))];
    }
    return { ...p, f, box, form, path };
  }
  /** 展開鏡射（mirror：對 x=50 左右各一份）並編譯全部零件。 */
  function compile(recipe) {
    if (!recipe || !Array.isArray(recipe.parts) || !recipe.parts.length) throw new Error("配方沒有 parts");
    const mats = recipe.materials || {}, out = [];
    recipe.parts.forEach((p, i) => {
      if (p.hide) return;
      if (p.op !== "cut" && !mats[p.mat]) throw new Error(`零件「${p.name || i + 1}」的材質「${p.mat}」沒有定義`);
      const c = compilePart(p); c.id = p.name || `#${i}`; c.src = i; out.push(c);
      if (p.mirror) out.push({ ...c, f: (x, y) => c.f(100 - x, y), path: c.path && { ...c.path, pts: c.path.pts.map(([x, y]) => [100 - x, y]) }, box: [100 - c.box[2], c.box[1], 100 - c.box[0], c.box[3]] });
    });
    return out;
  }
  // #endregion 形狀

  // #region 取樣與受光
  const LIGHT = [-0.55, -0.6, 0.58];
  /** 某零件在 (x,y) 的受光值；flat 回 null 表示固定色階。 */
  function lightAt(p, x, y) {
    if (p.form === "flat") return null;
    const [x0, y0, x1, y1] = p.box, u = ((x - x0) / (x1 - x0 || 1)) * 2 - 1, v = ((y - y0) / (y1 - y0 || 1)) * 2 - 1;
    let n;
    if (p.form === "cyl") n = [u, -0.12, Math.sqrt(Math.max(0, 1 - u * u))];
    else if (p.form === "cylh") n = [-0.12, v, Math.sqrt(Math.max(0, 1 - v * v))];
    else if (p.form === "ball") n = [u, v, Math.sqrt(Math.max(0, 1 - Math.min(1, u * u + v * v)))];
    else {  // puff：用離邊距離鼓起來，任何形狀都有體積
      const e = 0.6, gx = p.f(x + e, y) - p.f(x - e, y), gy = p.f(x, y + e) - p.f(x, y - e), g = Math.hypot(gx, gy) || 1;
      const R = num(p.puff, Math.min(x1 - x0, y1 - y0) * 0.42), k = Math.max(0, 1 + Math.min(0, p.f(x, y)) / R);
      n = [(gx / g) * k, (gy / g) * k, Math.sqrt(Math.max(0, 1 - k * k)) + 0.001];
    }
    return (n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) / Math.hypot(...n);
  }
  /** 單條輪廓線的鋸齒數（段長忽長忽短）。 */
  function jags(p) {
    const r = []; let s = 0, bad = 0;
    for (let i = 1; i <= p.length; i++) if (i === p.length || p[i] !== p[s]) { r.push([i - s, p[s]]); s = i; }
    for (let k = 1; k < r.length - 1; k++) {
      const [a, va] = r[k - 1], [b, vb] = r[k], [c, vc] = r[k + 1];
      if (vb - va === vc - vb && Math.abs(vb - va) === 1 && Math.min(a, c) >= 2 && ((a > b && c > b) || (a < b && c < b))) bad++;
    }
    return bad;
  }
  /** 遮罩四個方向的鋸齒總數與實際長寬。 */
  function maskStats(m, w, h) {
    const on = (x, y) => m[y * w + x] >= 0;
    const scan = (cnt, len, hit) => { const o = []; for (let a = 0; a < cnt; a++) for (let b = 0; b < len; b++) if (hit(a, b)) { o.push(b); break; } return o; };
    const l = [scan(w, h, on), scan(w, h, (x, y) => on(x, h - 1 - y)), scan(h, w, (y, x) => on(x, y)), scan(h, w, (y, x) => on(w - 1 - x, y))];
    return { jag: l.reduce((a, p) => a + jags(p), 0), size: `${l[0].length}x${l[2].length}` };
  }
  /** 全部實體零件的外接框 [左, 上, 右, 下]。 */
  function bounds(parts) {
    const solid = parts.filter((p) => p.op !== "cut" && !p.on); if (!solid.length) throw new Error("至少要留一個看得見的實體零件");
    return [0, 1, 2, 3].map((i) => Math[i < 2 ? "min" : "max"](...solid.map((p) => p.box[i])));
  }
  /** 座標與格子的對應：中心、一格多大、內容幾格寬高。 */
  function frameOf(parts, n) {
    const b = bounds(parts), s = Math.max(b[2] - b[0], b[3] - b[1]) / (n - 2);
    return { cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, s, iw: Math.max(1, Math.round((b[2] - b[0]) / s)), ih: Math.max(1, Math.round((b[3] - b[1]) / s)) };
  }
  /** 沿用固定座標框時，零件超出去幾格就在四邊補幾格。 */
  function padFor(parts, F) {
    const b = bounds(parts), out = Math.max(F.cx - (F.iw * F.s) / 2 - b[0], b[2] - F.cx - (F.iw * F.s) / 2, F.cy - (F.ih * F.s) / 2 - b[1], b[3] - F.cy - (F.ih * F.s) / 2);
    return Math.max(0, Math.min(64, Math.ceil(out / F.s - 0.5)));
  }
  /** 不到 1.6 格寬的線改用逐格走線，斜線才不會斷成點；pts 是格子座標，回傳經過的格 [x, y]。 */
  function walk(pts) {
    const out = [], put = (x, y) => { const q = out[out.length - 1]; if (!q || q[0] !== x || q[1] !== y) out.push([x, y]); };
    for (let k = 1; k < pts.length; k++) {
      const [a, b] = [pts[k - 1], pts[k]], m = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))));
      for (let i = 0; i <= m; i++) put(Math.round(a[0] + ((b[0] - a[0]) * i) / m), Math.round(a[1] + ((b[1] - a[1]) * i) / m));
    }
    for (let i = 1; i < out.length - 1; i++) if (Math.abs(out[i - 1][0] - out[i + 1][0]) === 1 && Math.abs(out[i - 1][1] - out[i + 1][1]) === 1) out.splice(i--, 1);  // 轉角只留一格
    return out;
  }
  /** 把零件疊到格子上：owner＝最上層實體零件，paint＝最上層貼色零件。frame 有給就固定座標對應，拖拉時其他零件才不會跟著縮放。 */
  function rasterize(parts, n, frame) {
    const F = frame || frameOf(parts, n), pad = frame ? padFor(parts, F) : 0, s = F.s;
    const w = F.iw + 4 + pad * 2, h = F.ih + 4 + pad * 2, X = (x) => F.cx + (x - (w - 1) / 2) * s, Y = (y) => F.cy + (y - (h - 1) / 2) * s;
    const col = (x) => (x - F.cx) / s + (w - 1) / 2, row = (y) => (y - F.cy) / s + (h - 1) / 2;
    const field = parts.map((p) => {
      const a = new Float32Array(w * h); if (p.path && p.path.width / s < 1.6) { a.fill(Infinity); for (const [x, y] of walk(p.path.pts.map(([u, v]) => [col(u), row(v)]))) if (x >= 0 && y >= 0 && x < w && y < h) a[y * w + x] = -Infinity; return a; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = p.f(X(x), Y(y)); return a;
    });
    const build = (cut) => {
      const owner = new Int16Array(w * h).fill(-1), paint = new Int16Array(w * h).fill(-1);
      parts.forEach((p, k) => { for (let i = 0; i < w * h; i++) {
        if (field[k][i] >= cut * s) continue;
        if (p.op === "cut") { if (!p.on || (owner[i] >= 0 && parts[owner[i]].id === p.on)) owner[i] = paint[i] = -1; }
        else if (p.on) { if (owner[i] >= 0 && (p.on === "*" || parts[owner[i]].id === p.on)) paint[i] = k; }
        else { owner[i] = k; paint[i] = -1; }
      } });
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!x || !y || x === w - 1 || y === h - 1) owner[y * w + x] = paint[y * w + x] = -1;
      return { owner, paint };
    };
    let best = null;  // 邊界在半格內微調，尺寸不變時選鋸齒最少的一版
    for (const cut of F.cut === undefined ? [0, 0.12, -0.12, 0.25, -0.25, 0.38, -0.38] : [F.cut]) {
      const r = build(cut), st = maskStats(r.owner, w, h);
      if (!best || (st.size === best.size && st.jag < best.jag)) best = { ...r, ...st, cut };
      if (!best.jag) break;
    }
    return { ...best, w, h, X, Y, s, pad, frame: { ...F, cut: undefined } };
  }
  // #endregion 取樣與受光

  // #region 繪製
  const hash = (x, y, z) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647) ^ 0x5bd1e995; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  /** 每格的基本色階 0–4：曲面照該零件受光分位數切，平面用 tone 加受光邊。 */
  function toneMap(parts, ramps, R) {
    const { owner, w, h, X, Y } = R, light = new Float32Array(w * h), tone = new Int8Array(w * h).fill(2), by = new Map();
    for (let i = 0; i < w * h; i++) if (owner[i] >= 0) { if (!by.has(owner[i])) by.set(owner[i], []); by.get(owner[i]).push(i); }
    for (const [k, cells] of by) {
      const p = parts[k], rp = ramps[p.mat], add = num(p.tone, 0);
      if (p.form === "flat") {
        const own = (i) => owner[i] === k;
        for (const i of cells) { let t = 2 + add; if (p.edge !== false && cells.length > 12) { if (!own(i - w)) t += 1; else if (!own(i + 1)) t -= 1; } tone[i] = Math.max(0, Math.min(4, t)); }
        continue;
      }
      for (const i of cells) light[i] = rp.glow ? -p.f(X(i % w), Y((i / w) | 0)) : lightAt(p, X(i % w), Y((i / w) | 0));
      const sorted = cells.map((i) => light[i]).sort((a, b) => a - b), at = (v) => (v > 1 ? Infinity : sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(v * sorted.length)))]);
      const cutAt = (d) => { const q = rp.q.map((v) => at(v > 1 ? v : v + d)); return (v) => (v < q[0] ? 0 : v < q[1] ? 1 : v > q[3] ? 4 : v > q[2] ? 3 : 2); };
      const lv = cutAt(0), w2 = rp.o.dither * 0.08, [hi, lo] = w2 ? [cutAt(-w2), cutAt(w2)] : [lv, lv];  // 網點：交界兩側的格子一格亮一格暗
      const bw = rp.o.band * 0.06, inBand = (v, q) => v >= at(q - bw / 2) && v < at(q + bw / 2), band = bw ? (v) => (inBand(v, 0.28) ? 2 : inBand(v, 0.74) ? -2 : 0) : () => 0;
      for (const i of cells) { const t = (((i % w) + ((i / w) | 0)) % 2 ? hi(light[i]) : lo(light[i])) + band(light[i]); tone[i] = Math.max(0, Math.min(4, t + add)); }
    }
    // 色塊邊界的單格凸點併回周圍，明暗交界才乾淨
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x; if (owner[i] < 0 || parts[owner[i]].form === "flat" || ramps[parts[owner[i]].mat].o.dither) continue;
      const nb = N4.map(([dx, dy]) => i + dy * w + dx).filter((j) => owner[j] === owner[i]);
      if (nb.length === 4 && nb.filter((j) => tone[j] === tone[i]).length <= 1) { const c = nb.map((j) => tone[j]).sort(); tone[i] = c[1] === c[2] ? c[1] : tone[i]; }
    }
    return { tone, light };
  }
  /** 四角面在 (x,y) 的紋理走向：橫紋沿較平的那對邊、直紋沿另一對，兩邊之間漸變，才會跟著透視。其他形狀回 null（正橫正直）。 */
  function slopeOn(p, upright, x, y) {
    if (p?.shape !== "poly" || p.pts.length !== 4 || num(p.rot, 0)) return null;
    const q = p.pts, edge = (i) => { const a = q[i], b = q[(i + 1) % 4], d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...d) || 1, k = (upright ? d[1] : d[0]) < 0 ? -1 / l : 1 / l; return { u: [d[0] * k, d[1] * k], far: Math.abs((x - a[0]) * d[1] - (y - a[1]) * d[0]) / l }; };
    const e = [0, 1, 2, 3].map(edge), flat = (i) => Math.abs(e[i].u[1]) + Math.abs(e[i + 2].u[1]), i = (flat(0) <= flat(1)) === !upright ? 0 : 1, [a, b] = [e[i], e[i + 2]], t = a.far / (a.far + b.far || 1);
    return [0, 1].map((k) => a.u[k] * (1 - t) + b.u[k] * t);
  }
  /** 四角面的格子座標轉成貼著那一面的 [橫, 直] 格數，磚縫、方格才會跟著透視；四個角不成形時回 null。 */
  function planeOf(p, s) {
    if (p?.shape !== "poly" || p.pts.length !== 4 || num(p.rot, 0)) return null;
    const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]), rise = (a, b) => Math.abs(b[1] - a[1]) / (len(a, b) || 1); let q = p.pts;
    if (rise(q[0], q[1]) + rise(q[2], q[3]) > rise(q[1], q[2]) + rise(q[3], q[0])) q = [q[1], q[2], q[3], q[0]];  // 讓 q0→q1 是較平的那對邊
    if (q[0][0] > q[1][0]) q = [q[1], q[0], q[3], q[2]]; if (q[0][1] + q[1][1] > q[2][1] + q[3][1]) q = [q[3], q[2], q[1], q[0]];
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3, dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, den = dx1 * dy2 - dx2 * dy1; if (Math.abs(den) < 1e-6) return null;
    const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den, a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
    const U = (len(q[0], q[1]) + len(q[2], q[3])) / 2 / s, V = (len(q[1], q[2]) + len(q[3], q[0])) / 2 / s;
    return (x, y) => { const A = a - g * x, B = b - h * x, D = d - g * y, E = e - h * y, X = x - x0, Y = y - y0, k = A * E - B * D || 1e-9; return [((X * E - B * Y) / k) * U, ((A * Y - X * D) / k) * V]; };
  }
  /** 規則圖案佔哪些格。 */
  function patternCells(tx, parts, R, hit, den) {
    const { owner, paint, w, h, pad } = R, on = PATTERNS[tx.type], k = Math.max(1, Math.round(num(tx.size, 1))), seed = num(tx.seed, 1), planes = new Map(), out = [];
    for (let i = 0; i < w * h; i++) {
      if (!hit(i)) continue; const x = i % w, y = (i / w) | 0, o = paint[i] >= 0 ? paint[i] : owner[i]; if (!planes.has(o)) planes.set(o, planeOf(parts[o], R.s));
      const f = planes.get(o), [u, v] = f ? f(R.X(x), R.Y(y)).map(Math.floor) : [x - pad, y - pad]; if (on(u, v, k) && (den >= 1 || hash(x - pad, y - pad, seed) < den)) out.push(i);
    }
    return out;
  }
  /** 在指定零件或材質上長紋理；回傳 [格, 色階增減或材質] 清單。 */
  function textureCells(tx, parts, R, busy) {
    const { owner, paint, w, h, pad } = R, W = w - pad * 2, H = h - pad * 2, out = [], seed = num(tx.seed, 1), den = Math.max(0, Math.min(1, num(tx.density, 0.3)));
    const hit = (i) => { const o = owner[i]; if (o < 0 || busy[i]) return false; const q = paint[i] >= 0 ? parts[paint[i]].id : null; return tx.of ? parts[q ? paint[i] : o].mat === tx.of : tx.on === "*" || (q ? q === tx.on : parts[o].id === tx.on); };
    if (Object.hasOwn(PATTERNS, tx.type)) return patternCells(tx, parts, R, hit, tx.density === undefined ? 1 : den);
    const used = new Uint8Array(w * h);
    const free = (cells) => cells.every((i) => hit(i) && !used[i] && N4.every(([dx, dy]) => !used[i + dy * w + dx] || cells.includes(i + dy * w + dx)));
    const big = Math.max(0, Math.round(num(tx.size, 1)) - 1), kinds = { grain: () => [2 + Math.round(W / 24) + big * 2, 1], vgrain: () => [1, 2 + Math.round(H / 24) + big * 2], speckle: () => [2 + big, 1], dots: () => [2 + big, 2 + big] };
    const kind = kinds[tx.type]; if (!kind) throw new Error(`不認得的紋理：${tx.type}（可用 grain vgrain speckle dots ${Object.keys(PATTERNS).join(" ")}）`);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      if (hash(x - pad, y - pad, seed) > den * 0.35) continue;
      const [a, b] = kind(), run = tx.type !== "dots" && (a > 2 || b > 2), len = Math.max(1, run ? Math.max(a, b) - Math.floor(hash(y - pad, x - pad, seed + 7) * 2) : 0), cells = [];
      const dir = run ? slopeOn(parts[paint[y * w + x] >= 0 ? paint[y * w + x] : owner[y * w + x]], b > 2, R.X(x), R.Y(y)) : null, m = dir && Math.max(Math.abs(dir[0]), Math.abs(dir[1]));
      if (dir) for (let k = 0; k < len; k++) cells.push((y + Math.round((dir[1] / m) * k)) * w + x + Math.round((dir[0] / m) * k));
      else for (let j = 0; j < (run && b > 2 ? len : b); j++) for (let k = 0; k < (run && a > 2 ? len : a); k++) cells.push((y + j) * w + x + k);
      if (cells.every((i) => i < w * h) && free(cells)) { cells.forEach((i) => (used[i] = 1)); out.push(...cells); }
    }
    return out;
  }
  /** 備好一份配方的全部資料；render(s) 畫出第 s 步（1–6）。 */
  function trace(recipe, n, opt = {}) {
    const parts = compile(recipe), ramps = {}, R = rasterize(parts, Math.max(8, Math.round(n)), opt.frame);
    for (const k in recipe.materials) ramps[k] = makeRamp(recipe.materials[k], recipe.shade);
    const { owner, paint, w, h } = R, { tone, light } = toneMap(parts, ramps, R), B = recipe.flow === "B", selout = opt.selout ?? recipe.selout ?? B;
    const matAt = (i) => ramps[parts[paint[i] >= 0 ? paint[i] : owner[i]].mat];
    const seam = new Uint8Array(w * h);  // 上層零件壓在下層上的接縫，畫在下層那一格
    for (let i = w; i < w * (h - 1); i++) if (owner[i] >= 0) for (const [dx, dy] of N4) {
      const j = i + dy * w + dx, a = owner[i], b = owner[j];
      if (b > a && parts[b].seam !== false && parts[b].id !== parts[a].id) seam[i] = 1;
      if (paint[j] > paint[i] && parts[paint[j]].line) seam[i] = 1;
    }
    const own = Object.keys(ramps).flatMap((k, i) => { const o = ramps[k].o; return o.texture ? [{ type: o.texture, of: k, density: o.texAmt, size: o.texSize, tone: o.texTone, seed: i + 11 }] : []; });
    const tex = own.concat(recipe.textures || []).map((t) => ({ t, cells: textureCells(t, parts, R, seam) }));
    const late = (i) => paint[i] >= 0 && parts[paint[i]].late;
    const render = (s) => {
      const img = makeImg(w, h);
      for (let i = 0; i < w * h; i++) {
        const x = i % w, y = (i / w) | 0;
        if (owner[i] < 0) {
          const nb = N4.map(([dx, dy]) => [x + dx, y + dy]).filter(([a, b]) => a >= 0 && b >= 0 && a < w && b < h && owner[b * w + a] >= 0);
          if (!nb.length) continue;
          const inner = matAt(nb[0][1] * w + nb[0][0]), lit = nb.every(([a, b]) => a > x || b > y);
          setPx(img, x, y, s >= 6 && (inner.o.edge === "self" || (lit && (inner.o.edge === "lit" || (selout && inner.o.edge === "auto")))) ? inner.line : OUTLINE); continue;
        }
        const hide = s < 6 && late(i), m = hide ? ramps[parts[owner[i]].mat] : matAt(i), t = Math.max(0, Math.min(4, tone[i] + (paint[i] >= 0 && !hide ? num(parts[paint[i]].tone, 0) : 0)));
        if (B && s === 1) { if (seam[i]) setPx(img, x, y, OUTLINE); continue; }
        let v = 2;
        if (s >= 3) v = Math.min(s >= 4 || B ? 4 : 3, t); else if (s === 2 && !B) v = Math.min(2, Math.max(1, t));
        const line = seam[i] && s >= 2;
        setPx(img, x, y, line ? (B && s < 4 ? OUTLINE : m.seam) : m.tones[v]);
      }
      if (s >= (B ? 5 : 4)) for (const { t, cells } of tex) for (const i of cells) {
        const c = t.mat ? ramps[t.mat].tones[2] : matAt(i).tones[Math.max(0, Math.min(4, tone[i] + num(t.tone, -1)))];
        if (!t.mat || ramps[t.mat]) setPx(img, i % w, (i / w) | 0, c);
      }
      if (s >= 5) accents(img); if (s >= 6) sparks(img);
      return img;
    };
    /** 環境色：反光材質最暗處貼外框的一小段，放另一族色相。 */
    const accents = (img) => eachBig((k, cells, rp) => {
      if (!rp.acc || parts[k].accent === false || parts[k].form === "flat") return;
      const rim = cells.filter((i) => tone[i] <= 1 && !seam[i] && paint[i] < 0 && (owner[i + 1] < 0 || owner[i + w] < 0));
      if (rim.length < 5) return;
      rim.sort((a, b) => ((a / w) | 0) - (a % w) - ((b / w) | 0) + (b % w));
      const a = Math.floor(rim.length * 0.3); rim.slice(a, a + Math.max(2, Math.round((n / 12) * rp.o.bounce))).forEach((i) => setPx(img, i % w, (i / w) | 0, rp.acc));
    });
    /** 高光點：最亮處放小點、大塊或星芒。 */
    const sparks = (img) => eachBig((k, cells, rp) => {
      if (!rp.o.spark || parts[k].spark === false || parts[k].form === "flat") return;
      const c = cells.filter((i) => tone[i] === 4 && !seam[i] && !late(i)); if (c.length < 3) return;
      const b = c.reduce((p, i) => (light[i] > light[p] ? i : p), c[0]);
      const at = { 1: n >= 32 ? [0, 1] : [0], 2: [0, 1, w, w + 1], 3: [0, 1, -1, w, -w, ...(n >= 48 ? [2, -2, w * 2, -w * 2] : [])] }[rp.o.spark];
      at.forEach((d) => { if (owner[b + d] === k) setPx(img, (b + d) % w, ((b + d) / w) | 0, rp.spk); });
    });
    const groups = new Map(); for (let i = 0; i < w * h; i++) if (owner[i] >= 0) { if (!groups.has(owner[i])) groups.set(owner[i], []); groups.get(owner[i]).push(i); }
    const eachBig = (fn) => groups.forEach((cells, k) => { if (cells.length >= 20) fn(k, cells, ramps[parts[k].mat]); });
    return { ...R, parts, seam, render, topAt: (i) => (paint[i] >= 0 ? parts[paint[i]].src : owner[i] >= 0 ? parts[owner[i]].src : -1) };
  }
  /** 畫出 6 步；回傳 6 張同尺寸像素圖。 */
  function steps(recipe, n, opt) { const { render } = trace(recipe, n, opt); return [1, 2, 3, 4, 5, 6].map(render); }
  const SHAPES = { ellipse: "圓形", box: "方形", ring: "圓環", poly: "多邊形", blob: "曲面", line: "線條" };
  /** 零件顯示名稱；沒取名就用形狀加順序。 */
  const partName = (p, i) => p.name || `${SHAPES[p.shape] || "零件"} ${i + 1}`;
  /** 拆成一個零件一層（被蓋住的部分也補畫），最上面一層是外框與接縫；全部疊起來等於完成圖。 */
  function partLayers(recipe, n, opt = {}) {
    const all = trace(recipe, n, opt), done = all.render(6), frame = { ...all.frame, cut: all.cut }, size = all.w * all.h, out = [], put = (img, i, src) => img.d.set(src.d.subarray(i * 4, i * 4 + 4), i * 4);
    recipe.parts.forEach((p, k) => {
      const parts = recipe.parts.slice(0, k + 1); if (p.hide || p.op === "cut" || !parts.some((q) => !q.hide && !q.on && q.op !== "cut")) return;
      const t = trace({ ...recipe, parts }, n, { ...opt, frame }), own = t.render(6), img = makeImg(all.w, all.h); let any = false;
      for (let i = 0; i < size; i++) if (t.topAt(i) === k && done.d[i * 4 + 3]) { put(img, i, all.topAt(i) === k && !all.seam[i] ? done : own); any = true; }
      if (any) out.push({ name: partName(p, k), img });
    });
    const lines = makeImg(all.w, all.h);
    for (let i = 0; i < size; i++) if (done.d[i * 4 + 3]) { const top = out.findLast((l) => l.img.d[i * 4 + 3]); if (!top || [0, 1, 2].some((c) => top.img.d[i * 4 + c] !== done.d[i * 4 + c])) put(lines, i, done); }
    return [...out, { name: "外框與接縫", img: lines }];
  }
  /** 只要剪影：不含外框，量外形用。 */
  function silhouette(recipe, n) { const { owner, w, h } = rasterize(compile(recipe), n), img = makeImg(w, h); owner.forEach((o, i) => { if (o >= 0) img.d[i * 4 + 3] = 255; }); return img; }
  /** 只要完成圖。 */
  const draw = (recipe, n, opt) => trace(recipe, n, opt).render(6);
  // #endregion 繪製

  // #region 比例校正
  /** 以 (50,50) 為中心縮放整份配方；mirror 的左右對稱不受影響。 */
  function scale(recipe, sx, sy) {
    const r = JSON.parse(JSON.stringify(recipe)), r1 = (v) => Math.round(v * 10) / 10, pt = ([x, y]) => [r1(50 + (x - 50) * sx), r1(50 + (y - 50) * sy)];
    r.parts.forEach((p) => { if (p.at) p.at = pt(p.at); if (p.size && !p.rot) p.size = [r1(p.size[0] * sx), r1(p.size[1] * sy)]; if (p.pts) p.pts = p.pts.map(pt); });
    return r;
  }
  /** 讓成品的寬高比等於指定的 [寬, 高]；差不到 2% 不動，差超過一倍多半是整個畫錯，也不硬拉。 */
  function fitRatio(recipe, [w, h]) {
    const im = rasterize(compile(recipe), 100), k = (w / h) / ((im.w - 4) / (im.h - 4)); if (Math.abs(k - 1) < 0.02 || k > 2 || k < 0.5) return recipe;
    return k < 1 ? scale(recipe, k, 1) : scale(recipe, 1, 1 / k);
  }
  // #endregion 比例校正

  // #region 變體
  /** 依種子產生變體：整組材質一起轉色相、零件大小微調；同種子同結果。 */
  function vary(recipe, seed, amount = 1) {
    const r = JSON.parse(JSON.stringify(recipe)); if (!seed) return r;
    const rnd = (k) => hash(seed, k, 91) * 2 - 1, turn = rnd(1) * 180 * amount, keep = new Set(r.keep || []);
    Object.keys(r.materials).forEach((k, i) => {
      const o = r.materials[k], hex = typeof o === "string" ? o : o.color, [h, s, l] = rgb2hsl(hex2rgb(hex)); if (s < 0.12 || keep.has(k)) return;
      const c = "#" + hsl2rgb(h + turn + rnd(i + 5) * 14, s, l + rnd(i + 20) * 0.05).slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("");
      if (typeof o === "string") r.materials[k] = c; else o.color = c;
    });
    (r.textures || []).forEach((t, i) => { t.seed = seed + i; });
    return scale(r, 1 + rnd(3) * 0.14 * amount, 1 + rnd(4) * 0.14 * amount);
  }
  // #endregion 變體

  /** 細調參數寫成給 AI 看的說明。 */
  function paramGuide() {
    const range = (p) => (p.type === "range" ? `${p.min}–${p.max}` : p.type === "color" ? "#rrggbb" : p.options.filter(([v]) => v !== "").map(([v, t]) => `${v} ${t}`).join("／"));
    return Object.entries(PARAMS).map(([k, p]) => `${k} ${p.note}（${range(p)}）`).join("；");
  }

  // #region 配方格式說明（給人看，也直接餵給 AI；唯一來源）
  const GUIDE = `你要用 JSON 配方畫一個像素風遊戲素材。程式會把零件疊起來、自動打光（光從左上）、加 1 格黑外框，再縮到 24–64 格。
座標 0–100，x 向右、y 向下，兩軸同一把尺：長邊撐滿 0–100，短邊照真實比例縮短並置中（細長的街燈寬可能只有 30，不要拉寬去填滿）；後面的零件疊在前面的上面。

最外層：
- name：短名；它和材質名、零件名都用使用者說話的語言。flow："A" 圓潤、有機、食物、器物、生物；"B" 方正家具、箱子、機器。
- selout：true 時受光側外框改成材質暗色（水晶、發光物、植物適合），省略則 A 用全黑外框。
- materials：{ 材質名: { "color": "#rrggbb", "kind": 物理材質 } }，用 3–6 個。先判斷那個部位在真實世界是什麼做的，再選 kind，不要看亮不亮來挑：
  ${Object.entries(KINDS).filter(([, v]) => !v.label.startsWith("其他")).map(([k, v]) => `${k} ${v.label}`).join("｜")}。都不像才用 matte 霧面、soft 一般、shiny 光滑。
  color 只給材質本身的顏色（不含陰影與反光的中間色）；參考照片裡白瓷的陰影是灰的，材質色仍要給白。陰影深淺、高光、反光由 kind 和顏色算，不要自己列亮色暗色。
  細調：kind 是快速模板，每個材質還能加下面的參數，省略就照模板；使用者有要求、或那個表面和模板明顯不同（鏽鐵、磚牆、絲絨、龍鱗、岩漿）才加，一個材質通常加 1–4 個。整片重複的表面用 texture，不要用一堆小零件排。倍率類 1＝照模板。
  ${paramGuide()}。
- shade：整張的陰影濃淡，省略為 1；使用者要求更淡給 0.6、更濃給 1.3。
- keep：做變體時不換色的材質名陣列。
- parts：零件陣列，每個都給中文短 name（瓶身、把手），使用者會看著名字逐一調整。textures：紋理陣列，可省略。

零件欄位：
- name：給別的零件用 on 指到時才需要。mat：材質名。
- shape 與尺寸：
  ellipse：at:[中心x,y], size:[寬,高]
  box：at, size, r 圓角, taper 頂邊比底邊窄多少（負值＝上寬下窄）
  ring：at, size 外徑, width 粗細（把手、輪子、戒指）
  poly：pts:[[x,y],…] 直邊多邊形
  blob：pts 控制點，自動變平滑封閉曲線（有機外形、布、火焰）
  line：pts 折線, width 起點粗細, width2 終點粗細, curve:true 變曲線（柄、尾巴、樹枝、繩子）
- rot：旋轉角度。mirror:true：對 x=50 左右各畫一份。
- form 立體感：ball 球、cyl 直立圓柱、cylh 橫放圓柱、puff 邊緣鼓起、flat 平面。預設 ellipse=ball，box 與 poly=flat，其餘=puff。
- tone：-2 到 2，整塊變暗或變亮；水晶、刀刃、方塊的各個切面用 flat 加不同 tone 做出來，並加 edge:false。
- on:"零件名"：貼在那個零件表面，跟著它的明暗、不會超出它，tone 在那之上再加減（標籤、花紋、眼睛、液體、條紋）；要貼的零件必須先畫。line:true 會加描邊。late:true 留到最後一步才出現（高光、小裝飾）。
- seam:false：和下層之間不畫接縫線（同一塊材質拼起來時用）。
- op:"cut"：挖洞，可加 on 只挖某零件。

紋理：{ "type": "grain 橫木紋｜vgrain 直紋｜speckle 小短點｜dots 2×2 點", "on": "零件名", "density": 0–1, "tone": -1 或 1, "mat": 可改用某材質 }。貼在四個角點的 poly 上時，木紋會自動順著那一面的邊傾斜。

要點：
1. 先用 3–8 個大零件把剪影做對，遮住內部也要認得出是什麼；特徵可以誇張。
2. 最小的細節寬高至少 4，重要特徵（眼睛、把手、刀刃）至少 8，不然縮小後會消失。
3. 相鄰零件要重疊幾格，不要留縫，也不要浮空；鑰匙齒、把手、樹枝這類突出的零件，根部要伸進主體裡。修改配方時，沒被點名的零件座標照抄；主體變窄或換位置，接在上面的零件要跟著移。相鄰材質的明度要拉開。
4. 總零件 6–20 個，不要堆小碎片。

視角與透視：
- 動手前先決定視角：正面、俯視斜角（看得到頂面）、或兩點透視（看得到兩個側面加頂面），整個物件用同一個視角。
- 立體方塊不要用 box 代替：看得到的每一面各畫一個 poly，四個角點照透視位置放，相鄰的面共用同樣的角點。受光：頂面 tone 1、正面 tone 0、側面 tone -1 或 -2，都加 edge:false。
- 往遠處的平行邊要漸漸靠攏，近的一端比較長；離得越遠的零件越小、畫得越早。
- 圓柱、杯口、桌面圓盤的頂面是壓扁的 ellipse，底邊也要有同樣弧度；俯角越大橢圓越圓。
- 斜面上的門、鎖、花紋、木板縫用跟著那個面傾斜的 poly 或 line，不要放水平垂直的 box。`;
  // #endregion 配方格式說明

  // #region Node 命令列
  /** 把像素圖存成 PNG（只在 Node 用）。 */
  function encodePng(img, zoom = 1) {
    const zlib = require("zlib"), W = img.w * zoom, H = img.h * zoom, raw = Buffer.alloc((W * 4 + 1) * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (((y / zoom) | 0) * img.w + ((x / zoom) | 0)) * 4, o = y * (W * 4 + 1) + 1 + x * 4; for (let c = 0; c < 4; c++) raw[o + c] = img.d[i + c]; }
    const crc = (b) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
    const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4); return o; };
    const hd = Buffer.alloc(13); hd.writeUInt32BE(W, 0); hd.writeUInt32BE(H, 4); hd[8] = 8; hd[9] = 6;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", hd), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  }
  /** 命令列入口。 */
  function cli(argv) {
    const fs = require("fs"), path = require("path"), opt = (k, d) => { const i = argv.indexOf(k); return i < 0 ? d : argv[i + 1]; };
    if (argv[0] === "--guide") { console.log(GUIDE); return; }
    if (!argv[0] || argv[0].startsWith("--")) { console.error("用法：node propgen.js 配方.json [--dots 48] [--zoom 8] [--out 資料夾] [--steps]"); process.exit(2); }
    const list = [].concat((argv[0].endsWith(".js") ? require(path.resolve(argv[0])) : JSON.parse(fs.readFileSync(argv[0], "utf8")))), n = +opt("--dots", 48), z = +opt("--zoom", 8), out = opt("--out", "."); fs.mkdirSync(out, { recursive: true });
    let bad = 0;
    list.forEach((r, i) => {
      const name = String(r.name || `prop${i + 1}`).replace(/[^\p{L}\p{N}_-]+/gu, "_");
      try {
        const s = steps(r, n); fs.writeFileSync(path.join(out, `${name}.png`), encodePng(s[5])); fs.writeFileSync(path.join(out, `${name}_x${z}.png`), encodePng(s[5], z));
        if (argv.includes("--steps")) s.forEach((im, k) => fs.writeFileSync(path.join(out, `${name}_step${k + 1}.png`), encodePng(im, z)));
        console.log(`${name}：${s[5].w - 2}×${s[5].h - 2} 格`);
      } catch (e) { bad++; console.error(`${name}：${e.message}`); }
    });
    process.exit(bad ? 1 : 0);
  }
  // #endregion Node 命令列

  return { steps, draw, trace, partLayers, partName, smooth, SHAPES, silhouette, vary, fitRatio, tones, KINDS, PARAMS, kindOf, settings, defaults, encodePng, cli, GUIDE };
});
