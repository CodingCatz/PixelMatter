/*
 * parts：編輯器的「零件」檢視。一個零件一層，可選取、隱藏、排序、改材質，也能在成品上拖控制點改形狀。
 * 改的是配方本身，放開滑鼠才存成新版；拖拉時座標對應固定，其他零件不會跟著縮放。
 * 頁面共用的東西（$、el、btn、item、state、say、remember、adopt、rawCanvas、refs）由 app.js 提供。
 */
const Parts = (() => {
  "use strict";

  // #region 狀態與小工具
  const FORMS = { "": "自動", flat: "平面", ball: "球", cyl: "直立圓柱", cylh: "橫放圓柱", puff: "邊緣鼓起" };
  const TONES = [["2", "最亮"], ["1", "亮"], ["0", "一般"], ["-1", "暗"], ["-2", "最暗"]];
  const HIT = 11, MIN = 1;
  /** sel 選中的零件編號，pt 選中的控制點；view 是畫面對應，drag 是進行中的拖拉。 */
  const ui = { sel: -1, pt: -1, trace: null, view: null, drag: null, ghost: false, top: 0 };
  const r1 = (v) => Math.round(v * 10) / 10;
  const part = () => state.recipe.parts[ui.sel];
  const nameOf = (i) => PropGen.partName(state.recipe.parts[i], i);
  const byPoints = (p) => !!p.pts && ["poly", "blob", "line"].includes(p.shape);
  /** 旋轉向量（度）。 */
  const turn = ([x, y], deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };
  const frameBox = (p) => ({ at: p.at || [50, 50], size: p.size || [40, 40], rot: +p.rot || 0 });
  /** 方框類零件：框上相對位置（-1 到 1）換成配方座標。 */
  const onBox = (p, hx, hy) => { const { at, size, rot } = frameBox(p), v = turn([(hx * size[0]) / 2, (hy * size[1]) / 2], rot); return [at[0] + v[0], at[1] + v[1]]; };
  // #endregion 狀態與小工具

  // #region 改配方
  /** 沒取名的零件補上名字，重新命名與「貼在」才有對象；旋轉過的點狀零件把旋轉算進點裡。 */
  function tidy(recipe) {
    const r = structuredClone(recipe), used = new Set(r.parts.map((p) => p.name));
    r.parts.forEach((p, i) => {
      if (!p.name) { let n = PropGen.partName(p, i); while (used.has(n)) n += "'"; used.add(n); p.name = n; }
      if (!byPoints(p) || !p.rot) return;
      const q = p.shape === "line" && !p.curve ? p.pts : PropGen.smooth(p.pts, p.shape === "blob"), src = p.shape === "poly" ? p.pts : q, xs = src.map((v) => v[0]), ys = src.map((v) => v[1]), c = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      p.pts = p.pts.map(([x, y]) => { const v = turn([x - c[0], y - c[1]], p.rot); return [r1(c[0] + v[0]), r1(c[1] + v[1])]; }); delete p.rot;
    });
    return r;
  }
  /** 改一份副本、確認畫得出來才存成新版；fn 回 false 表示不改。 */
  function edit(fn) {
    if (ctl) { say(`${who()} 正在畫，等它畫完再改。`, true); return; }
    const r = tidy(state.recipe); if (fn(r, r.parts[ui.sel]) === false) return;
    store(r);
  }
  /** 存成新版並記一步復原。 */
  function store(r) {
    try { PropGen.draw(r, 32); } catch (e) { say(`${e.message}。`, true); render(); return; }
    r.selout = state.selout; remember(); state.target = "edit"; adopt(r);
  }
  /** 移動一個零件，貼在它上面的跟著走。 */
  function shift(r, i, dx, dy) {
    const own = r.parts[i], mv = ([x, y]) => [r1(x + dx), r1(y + dy)];
    r.parts.forEach((p) => { if (p !== own && !(own.name && p.on === own.name)) return; if (byPoints(p)) p.pts = p.pts.map(mv); else p.at = mv(p.at || [50, 50]); });
  }
  /** 拖方框的把手：對側固定，改大小與中心。 */
  function resize(p, [hx, hy], to) {
    const { size, rot } = frameBox(p), fix = onBox(p, -hx, -hy), v = turn([to[0] - fix[0], to[1] - fix[1]], -rot);
    const s = [hx ? Math.max(MIN, hx * v[0]) : size[0], hy ? Math.max(MIN, hy * v[1]) : size[1]], c = turn([(hx * s[0]) / 2, (hy * s[1]) / 2], rot);
    p.size = s.map(r1); p.at = [r1(fix[0] + c[0]), r1(fix[1] + c[1])];
  }
  /** 上下移一層：貼在它上面的一起走；貼上去的不能排到底材下面。 */
  function reorder(dir) {
    edit((r, p) => {
      const kids = r.parts.filter((q) => q === p || q.on === p.name), rest = r.parts.filter((q) => !kids.includes(q)), at = r.parts.slice(0, ui.sel).filter((q) => !kids.includes(q)).length + dir;
      if (at < 0 || at > rest.length) return false;
      rest.splice(at, 0, ...kids); const base = rest.findIndex((q) => q.name === p.on);
      if (p.on && base > rest.indexOf(p)) { say(`它貼在「${p.on}」上，不能排到下面。`, true); return false; }
      r.parts = rest; ui.sel = rest.indexOf(p); return true;
    });
  }
  /** 刪掉選中的點；沒選點就刪零件（貼在上面的與它的紋理一起刪）。 */
  function remove() {
    if (!part()) return;
    if (ui.pt >= 0 && byPoints(part())) {
      if (part().pts.length <= (part().shape === "line" ? 2 : 3)) { say("點不能再少了。要整個刪掉請用「刪除零件」。", true); return; }
      edit((r, p) => { p.pts.splice(ui.pt, 1); ui.pt = -1; }); return;
    }
    dropPart();
  }
  /** 刪掉整個零件。 */
  function dropPart() {
    edit((r, p) => { r.parts = r.parts.filter((q) => q !== p && q.on !== p.name); if (r.textures) r.textures = r.textures.filter((t) => t.on !== p.name); if (!r.parts.some((q) => !q.on && q.op !== "cut" && !q.hide)) { say("至少要留一個看得見的實體零件。", true); return false; } ui.sel = Math.min(ui.sel, r.parts.length - 1); ui.pt = -1; return true; });
  }
  const freeName = (r, base) => { let n = 2; while (r.parts.some((p) => p.name === `${base} ${n}`)) n++; return `${base} ${n}`; };
  /** 插在選中的零件上面並選它。 */
  function insert(r, p) { const at = ui.sel < 0 ? r.parts.length : ui.sel + 1; r.parts.splice(at, 0, p); ui.sel = at; ui.pt = -1; }
  /** 圓形、方形換成一圈可拖的控制點。 */
  function toPoints() {
    edit((r, p) => {
      const ring = p.shape === "ellipse" ? Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]) : null, { size } = frameBox(p), t = +p.taper || 0, in1 = (v) => 1 - Math.max(0, v) / size[0], c = Math.min((+p.r || 0) * 0.6, size[0] / 2, size[1] / 2), cx = (2 * c) / size[0], cy = (2 * c) / size[1], a = in1(t), b = in1(-t);
      const box = c ? [[-a + cx, -1], [a - cx, -1], [a, -1 + cy], [b, 1 - cy], [b - cx, 1], [-b + cx, 1], [-b, 1 - cy], [-a, -1 + cy]] : [[-a, -1], [a, -1], [b, 1], [-b, 1]];
      p.pts = (ring || box).map(([x, y]) => onBox(p, x, y).map(r1)); p.form = p.form || (ring ? "ball" : "flat"); p.shape = ring ? "blob" : "poly"; for (const k of ["at", "size", "rot", "r", "taper"]) delete p[k];
    });
  }
  // #endregion 改配方

  // #region 控制點
  /** 零件的外形線，配方座標。 */
  function outline(p) {
    if (byPoints(p)) return p.shape === "blob" ? PropGen.smooth(p.pts, true) : p.shape === "line" && p.curve ? PropGen.smooth(p.pts, false) : p.pts;
    if (p.shape === "box") { const { size } = frameBox(p), t = +p.taper || 0, a = 1 - Math.max(0, t) / size[0], b = 1 - Math.max(0, -t) / size[0]; return [[-a, -1], [a, -1], [b, 1], [-b, 1]].map(([x, y]) => onBox(p, x, y)); }
    return Array.from({ length: 48 }, (_, i) => onBox(p, Math.cos((i * Math.PI) / 24), Math.sin((i * Math.PI) / 24)));
  }
  /** 目前零件可以抓的點：pt 控制點、mid 兩點中間（拖了就加點）、box 方框把手、rot 旋轉。 */
  function handles(p) {
    if (byPoints(p)) {
      const n = p.pts.length, open = p.shape === "line", mids = p.pts.slice(0, open ? n - 1 : n).map((a, i) => { const b = p.pts[(i + 1) % n]; return { kind: "mid", i, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; });
      return [...p.pts.map((at, i) => ({ kind: "pt", i, at })), ...mids];
    }
    const far = turn([0, -frameBox(p).size[1] / 2 - (26 * dpr() * ui.trace.s) / ui.view.z], frameBox(p).rot), c = frameBox(p).at;
    return [...[[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]].map((h) => ({ kind: "box", h, at: onBox(p, ...h) })), { kind: "rot", at: [c[0] + far[0], c[1] + far[1]] }];
  }
  const dpr = () => window.devicePixelRatio || 1;
  /** 配方座標轉畫布像素。 */
  const toScreen = ([x, y]) => { const { z, ox, oy } = ui.view, { frame: F } = ui.trace; return [ox + ((x - F.cx) / F.s) * z, oy + ((y - F.cy) / F.s) * z]; };
  /** 指標位置轉配方座標。 */
  function toRecipe(e) { const b = $("ptCanvas").getBoundingClientRect(), { z, ox, oy } = ui.view, { frame: F } = ui.trace; return [F.cx + (((e.clientX - b.left) * dpr() - ox) / z) * F.s, F.cy + (((e.clientY - b.top) * dpr() - oy) / z) * F.s]; }
  /** 某個配方座標上最上層的零件編號；沒有是 -1。 */
  function partAt([x, y]) {
    const t = ui.trace, i = Math.round((x - t.frame.cx) / t.s + (t.w - 1) / 2), j = Math.round((y - t.frame.cy) / t.s + (t.h - 1) / 2);
    return i < 0 || j < 0 || i >= t.w || j >= t.h ? -1 : t.topAt(j * t.w + i);
  }
  const insideSel = (at) => ui.trace.parts.some((p) => p.src === ui.sel && p.f(...at) <= 0);
  // #endregion 控制點

  // #region 拖拉
  /** 按下：先看有沒有抓到點，再看按在哪個零件上。 */
  function down(e) {
    if (e.button || ui.drag) return; e.preventDefault(); document.activeElement?.blur?.();
    if (ctl) { say(`${who()} 正在畫，等它畫完再改。`, true); return; }
    const at = toRecipe(e), b = $("ptCanvas").getBoundingClientRect(), px = [(e.clientX - b.left) * dpr(), (e.clientY - b.top) * dpr()], reach = (e.pointerType === "touch" ? 2 : 1) * HIT * dpr();
    const near = part() ? handles(part()).map((h) => ({ h, d: Math.hypot(...toScreen(h.at).map((v, k) => v - px[k])) })).filter((x) => x.d <= reach).sort((x, y) => (x.h.kind === "mid") - (y.h.kind === "mid") || x.d - y.d)[0]?.h : null;
    const top = partAt(at), held = !near && ui.sel >= 0 && insideSel(at); if (!near && !held) { ui.sel = top; ui.pt = -1; }
    if (near) ui.pt = near.kind === "pt" ? near.i : -1;
    $("ptCanvas").setPointerCapture(e.pointerId); ui.drag = { from: at, px, top, near, moved: false, base: part() ? tidy(state.recipe) : null, recipe: null, frame: ui.trace.frame }; if (!near && !held) panel(); paint();
  }
  /** 拖著走：每次都從按下時的配方重算，不累積誤差。 */
  function move(e) {
    const d = ui.drag; if (!d) { hover(e); return; }
    const at = toRecipe(e), b = $("ptCanvas").getBoundingClientRect(); if (!d.base || (!d.moved && Math.hypot((e.clientX - b.left) * dpr() - d.px[0], (e.clientY - b.top) * dpr() - d.px[1]) < 3 * dpr())) return;
    d.moved = true; const r = structuredClone(d.base), p = r.parts[ui.sel], h = d.near, to = at.map(r1);
    if (!h) shift(r, ui.sel, at[0] - d.from[0], at[1] - d.from[1]);
    else if (h.kind === "pt") p.pts[h.i] = to;
    else if (h.kind === "mid") { p.pts.splice(h.i + 1, 0, to); ui.pt = h.i + 1; }
    else if (h.kind === "box") resize(p, h.h, at);
    else { const c = frameBox(p).at; p.rot = Math.round(((Math.atan2(at[1] - c[1], at[0] - c[0]) * 180) / Math.PI + 90) / 5) * 5; }
    d.recipe = r; if (!d.wait) d.wait = requestAnimationFrame(() => { d.wait = 0; if (ui.drag === d) refresh(d.recipe, d.frame); });
  }
  /** 放開：有動才存；沒動就是點選，改選最上面那個零件。 */
  function up() {
    const d = ui.drag; if (!d) return; ui.drag = null; cancelAnimationFrame(d.wait);
    if (d.moved && d.recipe) { store(d.recipe); return; }
    if (!d.near && ui.sel !== d.top) { ui.sel = d.top; ui.pt = -1; } panel(); paint();
  }
  /** 游標形狀提示能做什麼。 */
  function hover(e) {
    if (!ui.trace) return; const at = toRecipe(e), px = toScreen(at), near = part() && handles(part()).some((h) => Math.hypot(...toScreen(h.at).map((v, k) => v - px[k])) <= HIT * dpr());
    $("ptCanvas").style.cursor = near ? "crosshair" : partAt(at) >= 0 || insideSel(at) ? "move" : "default";
  }
  // #endregion 拖拉

  // #region 畫面
  /** 重算成品再畫；拖拉中畫不出來的瞬間就維持上一張。 */
  function refresh(recipe, frame) {
    try { ui.trace = PropGen.trace(recipe, dotsFor(state.scale), { selout: state.selout, frame }); ui.img = rawCanvas(ui.trace.render(6)); ui.shown = recipe; } catch { return; }
    paint();
  }
  /** 畫布：底紋、參考圖、成品、選中零件的外形線與控制點。 */
  function paint() {
    const c = $("ptCanvas"); if (!c || !ui.trace) return; const g = c.getContext("2d"), t = ui.trace, k = dpr(), W = Math.round(c.clientWidth * k), H = Math.round(c.clientHeight * k); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    if (!ui.drag) ui.view = { z: Math.max(1, Math.floor(Math.min((W - 60 * k) / (t.frame.iw + 4), (H - 110 * k) / (t.frame.ih + 4)))), ox: Math.round(W / 2), oy: Math.round(H / 2 + 14 * k) };
    const { z, ox, oy } = ui.view, x0 = ox - (t.w * z) / 2, y0 = oy - (t.h * z) / 2; g.imageSmoothingEnabled = false; g.fillStyle = "#5e5f63"; g.fillRect(0, 0, W, H); g.fillStyle = "#66676c";
    for (let y = Math.floor(-y0 / z) - 1; y0 + y * z < H; y++) for (let x = Math.floor(-x0 / z) - 1; x0 + x * z < W; x++) if ((x + y + t.pad * 2) & 1) g.fillRect(x0 + x * z, y0 + y * z, z, z);
    g.drawImage(ui.img, x0, y0, t.w * z, t.h * z); if (ui.ghost && refs[0]) ghost(g);
    const p = ui.shown.parts[ui.sel]; if (!p) return;
    const line = outline(p).map(toScreen); g.beginPath(); line.forEach((v, i) => g[i ? "lineTo" : "moveTo"](...v)); if (p.shape !== "line") g.closePath(); g.lineWidth = 3 * k; g.strokeStyle = "rgba(0,0,0,.55)"; g.stroke(); g.lineWidth = 1.5 * k; g.strokeStyle = "#ffffff"; g.stroke();
    for (const h of handles(p).reverse()) dot(g, toScreen(h.at), h, k);
  }
  /** 一個控制點：實心是點、空心小圓是加點、圓形是旋轉。 */
  function dot(g, [x, y], h, k) {
    const r = (h.kind === "mid" ? 3.5 : 5.5) * k; g.beginPath(); if (h.kind === "box") g.rect(x - r, y - r, r * 2, r * 2); else g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = h.kind === "pt" && h.i === ui.pt ? "#e2a54a" : h.kind === "mid" ? "rgba(27,29,34,.75)" : "#ffffff"; g.fill(); g.lineWidth = 1.5 * k; g.strokeStyle = h.kind === "mid" ? "#ffffff" : "#1b1d22"; g.stroke();
  }
  /** 參考圖半透明疊在成品上，照外接框對齊。 */
  function ghost(g) {
    const r = refs[0], b = refBox(r), { z, ox, oy } = ui.view, F = ui.trace.frame, k = Math.min((F.iw * z) / (b[2] - b[0]), (F.ih * z) / (b[3] - b[1]));
    g.save(); g.globalAlpha = 0.5; g.imageSmoothingEnabled = true; g.drawImage(r.canvas, ox - ((b[0] + b[2]) / 2) * k, oy - ((b[1] + b[3]) / 2) * k, r.canvas.width * k, r.canvas.height * k); g.restore();
  }
  /** 清單用的小圖：單獨畫這個零件。 */
  function mini(p) {
    const one = { ...p }; for (const k of ["on", "op", "hide", "mirror"]) delete one[k]; if (!state.recipe.materials[one.mat]) one.mat = Object.keys(state.recipe.materials)[0];
    try { const c = rawCanvas(PropGen.draw({ ...state.recipe, textures: [], parts: [one] }, 22)); c.className = "mini"; return c; } catch { return el("canvas", { className: "mini", width: 1, height: 1 }); }
  }
  /** 右欄：零件清單（上面的蓋住下面的）與選中零件的屬性。 */
  function panel() {
    const list = $("ptList"); if (!list) return; const all = state.recipe.parts; $("ptCount").textContent = `零件 ${all.length}`;
    list.replaceChildren(...all.map((p, i) => {
      const eye = btn("", () => { edit((r) => { if (r.parts[i].hide) delete r.parts[i].hide; else r.parts[i].hide = true; }); }, "顯示", !p.hide); eye.className = "ico"; eye.innerHTML = Editor.EYE; eye.setAttribute("aria-label", `顯示：${nameOf(i)}`);
      const b = btn("", () => { ui.sel = i; ui.pt = -1; panel(); paint(); }, p.on ? `貼在「${p.on}」上` : "", i === ui.sel); b.className = "lay"; b.append(mini(p), el("span", { textContent: nameOf(i) + (p.op === "cut" ? "（挖洞）" : "") }));
      return el("div", { className: "layrow" + (p.hide ? " off" : "") }, eye, b);
    }).reverse());
    list.scrollTop = ui.top; list.querySelector('[aria-pressed="true"].lay')?.scrollIntoView({ block: "nearest" });
    $("ptUp").disabled = ui.sel < 0 || ui.sel === all.length - 1; $("ptDown").disabled = ui.sel <= 0; $("ptMore").disabled = ui.sel < 0; props();
  }
  /** 屬性一列：下拉選單。 */
  const choose = (label, options, value, set) => { const s = el("select", { onchange: () => edit((r, p) => set(p, s.value, r)) }, ...options.map(([v, t]) => el("option", { value: v, textContent: t }))); s.value = value; s.setAttribute("aria-label", label); return [el("span", { textContent: label }), s]; };
  /** 屬性一列：滑桿。 */
  const slide = (label, key, value, max) => { const i = el("input", { type: "range", min: 1, max, step: 0.5, value, onchange: () => edit((r, p) => { p[key] = +i.value; }) }); i.setAttribute("aria-label", label); return [el("span", { textContent: label }), i]; };
  /** 選中零件的屬性。 */
  function props() {
    const p = part(), box = $("ptProps"); box.classList.toggle("hidden", !p); if (!p) return; const mats = state.recipe.materials, rows = [];
    const name = el("input", { className: "field", value: tr(nameOf(ui.sel)), maxLength: 24, onchange: () => rename(name.value.trim()), onkeydown: (e) => { if (e.key === "Enter" && !e.isComposing) name.blur(); } }); name.setAttribute("aria-label", "零件名稱"); rows.push(el("span", { textContent: "名稱" }), name);
    if (p.op !== "cut") {
      const [label, pick] = choose("材質", Object.keys(mats).map((k) => [k, k]), p.mat, (q, v) => { q.mat = v; }), m = mats[p.mat], hex = el("input", { type: "color", value: typeof m === "string" ? m : m.color, title: "改材質顏色，同材質的零件一起變", onchange: () => edit((r) => { if (typeof r.materials[p.mat] === "string") r.materials[p.mat] = hex.value; else r.materials[p.mat].color = hex.value; }) });
      hex.setAttribute("aria-label", "材質顏色"); rows.push(label, el("div", { className: "line" }, pick, hex), ...choose("明暗", TONES, String(Math.max(-2, Math.min(2, Math.round(+p.tone || 0)))), (q, v) => { if (+v) q.tone = +v; else delete q.tone; }), ...choose("立體感", Object.entries(FORMS), p.form || "", (q, v) => { if (v) q.form = v; else delete q.form; }));
    }
    const base = state.recipe.parts.slice(0, ui.sel).filter((q) => q.name && !q.on && q.op !== "cut").map((q) => [q.name, q.name]);
    if (base.length || p.on) rows.push(...choose(p.op === "cut" ? "只挖" : "貼在", [["", p.op === "cut" ? "全部" : "不貼，獨立一塊"], ...new Map([...base, ...(p.on ? [[p.on, p.on === "*" ? "全部" : p.on]] : [])])], p.on || "", (q, v) => { if (v) q.on = v; else delete q.on; }));
    if (p.shape === "line") rows.push(...slide("起點粗細", "width", p.width ?? 6, 40), ...slide("終點粗細", "width2", p.width2 ?? p.width ?? 6, 40)); if (p.shape === "ring") rows.push(...slide("粗細", "width", p.width ?? 6, 40)); if (p.shape === "box") rows.push(...slide("圓角", "r", p.r ?? 0, 40));
    box.replaceChildren(...rows);
  }
  /** 改名；「貼在」與紋理的指向一起改。 */
  function rename(v) {
    if (!v || v === part().name) { props(); return; } if (state.recipe.parts.some((p, i) => i !== ui.sel && p.name === v)) { say(`已經有「${v}」了，換個名字。`, true); props(); return; }
    edit((r, p) => { const old = p.name; p.name = v; r.parts.forEach((q) => { if (q.on === old) q.on = v; }); (r.textures || []).forEach((t) => { if (t.on === old) t.on = v; }); });
  }
  /** 加零件選單。 */
  const shapeItems = () => [["圓形", "拖邊框改大小", { shape: "ellipse", at: [50, 50], size: [24, 24] }], ["方形", "拖邊框改大小", { shape: "box", at: [50, 50], size: [24, 24] }], ["多邊形", "直邊，拖點改形狀", { shape: "poly", pts: [[38, 40], [62, 40], [62, 62], [38, 62]], form: "flat" }], ["曲面", "圓滑，拖點改形狀", { shape: "blob", pts: [[50, 36], [64, 50], [50, 64], [36, 50]] }], ["線條", "柄、繩子、樹枝", { shape: "line", pts: [[36, 50], [64, 50]], width: 7, curve: true }]]
    .map(([t, n, p]) => item(t, n, () => edit((r) => { insert(r, { name: freeName(r, tr(t)), ...structuredClone(p), mat: part()?.mat && r.materials[part().mat] ? part().mat : Object.keys(r.materials)[0] }); })));
  /** 選中零件的其他操作。 */
  function partItems() {
    const p = part(); if (!p) return []; const off = (b, no) => { b.disabled = no; return b; };
    return [item("複製零件", "", () => edit((r, q) => { insert(r, { ...structuredClone(q), name: freeName(r, q.name) }); shift(r, ui.sel, 5, 5); })), item(p.mirror ? "取消左右對稱" : "左右對稱", "另一邊自動多一份", () => edit((r, q) => { if (q.mirror) delete q.mirror; else q.mirror = true; })),
      off(item("換成控制點", byPoints(p) ? "已經是控制點了" : p.shape === "ring" ? "圓環不能換" : "變成可以任意拖的形狀", toPoints), byPoints(p) || p.shape === "ring"), off(item("刪除這個點", ui.pt < 0 ? "先點一個控制點" : "", remove), ui.pt < 0), item("刪除零件", "貼在它上面的一起刪", dropPart)];
  }
  /** 建立檢視（app.js 的 render 會叫）。 */
  function view(out) {
    if (ui.name !== state.recipe.name) Object.assign(ui, { name: state.recipe.name, sel: -1, pt: -1, top: 0 }); if (ui.sel >= state.recipe.parts.length) ui.sel = -1; if (!byPoints(part() || {}) || ui.pt >= part().pts.length) ui.pt = -1;
    const step = (t, list, redo, key) => { const b = btn(t, () => goBack(redo), key); b.disabled = !list.length; return b; }, icon = (id, text, title, on) => { const b = btn(text, on, title); b.id = id; b.setAttribute("aria-label", title); return b; };
    const add = icon("ptAdd", "＋", "加零件"), more = icon("ptMore", "⋯", "更多零件操作"); add.setAttribute("popovertarget", "popShape"); more.setAttribute("popovertarget", "popPart");
    const c = el("canvas", { id: "ptCanvas" }), bar = el("div", { id: "ptBar" }, step("復原", state.past, false, "Ctrl+Z"), step("重做", state.next, true, "Ctrl+Shift+Z")), list = el("div", { id: "ptList", className: "layers", onscroll: () => { ui.top = list.scrollTop; } });
    if (refs[0]) { const i = el("input", { type: "checkbox", checked: ui.ghost, onchange: () => { ui.ghost = i.checked; paint(); } }); bar.append(el("label", { className: "chk" }, i, "疊參考圖")); }
    out.append(el("div", { id: "ptMain" }, bar, c), el("div", { className: "side" }, el("div", { className: "line" }, el("h2", { id: "ptCount" }), add, icon("ptUp", "↑", "上移一層", () => reorder(1)), icon("ptDown", "↓", "下移一層", () => reorder(-1)), more), list, el("div", { id: "ptProps" })));
    Object.assign(c, { onpointerdown: down, onpointermove: move, onpointerup: up, onpointercancel: up }); ui.drag = null; panel(); refresh(state.recipe);
  }
  /** 快捷鍵；打字時不攔。 */
  function onKey(e) {
    if (state.mode !== "draw" || state.view !== "parts" || ui.drag || e.isComposing || $("recipeBox").open || e.target.closest?.("textarea, select, input:not([type=checkbox]):not([type=color]), [popover]")) return;
    const k = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey; if (cmd && (k === "z" || k === "y")) { e.preventDefault(); goBack(k === "y" || e.shiftKey); return; }
    if (cmd || e.altKey || !part()) return; if (k === "delete" || k === "backspace") { e.preventDefault(); remove(); return; }
    const d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k]; if (!d) return; e.preventDefault(); const s = d.map((v) => v * ui.trace.s);
    edit((r, p) => { if (ui.pt >= 0) p.pts[ui.pt] = p.pts[ui.pt].map((v, i) => r1(v + s[i])); else shift(r, ui.sel, ...s); });
  }
  // #endregion 畫面

  return { view, shapeItems, partItems, init: () => addEventListener("keydown", onKey), current: () => (part() ? nameOf(ui.sel) : ""), state: ui, toScreen, handles: () => handles(part()) };
})();
