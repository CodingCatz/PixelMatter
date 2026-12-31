/*
 * editor：編輯器的「手修」模式。畫布、工具、圖層面板、復原、存檔都在這；圖層運算本身在 layers.js。
 * 頁面共用的東西（$、el、btn、item、state、card、sheet、save、say、sceneCanvas、setMode）由 app.js 提供。
 */
const Editor = (() => {
  "use strict";

  // #region 狀態
  const TOOLS = [["pen", "鉛筆", "B", "M4 16l1-4 8-8 3 3-8 8zM11 6l3 3"], ["erase", "橡皮擦", "E", "M8 16l-4-4 8-8 5 5-7 7zM8 8l5 5M8 16h9"], ["fill", "油漆桶", "G", "M4 10l6-6 6 6-6 6zM7 3l3 3M17 13v3"], ["line", "直線", "L", "M4 16L16 4"], ["pick", "吸色", "I", "M4 16l1-3 6-6 2 2-6 6zM11 5l4 4M13 7l2-3 1 1-3 2"], ["move", "移動", "V", "M10 3v14M3 10h14M8 5l2-2 2 2M8 15l2 2 2-2M5 8l-2 2 2 2M15 8l2 2-2 2"]];
  const LOOKS = { canvas: ["畫布", "逐格修"], scene: ["1080p 畫面", "實際大小，看顆粒感"], stages: ["逐層步驟", "有幾層就有幾步"] };
  const STORE = "pixel-matter-docs", KEEP = 30, UNDO = 200;
  const ed = { doc: null, undo: [], redo: [], tool: "pen", color: "#e2a54a", size: 1, zoom: 12, grid: true, mirror: false, clip: false, through: true, all: false,
    view: "canvas", hover: null, stroke: null, pan: null, space: false };
  const rgba = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(255);
  // #endregion 狀態

  // #region 稿件存取
  /** 手修稿：瀏覽器版最多留 KEEP 份，本機程式存成檔案不限量；最近用的排前面。 */
  const drafts = { list: [],
    load() { try { this.list = JSON.parse(disk().getItem(STORE) || "[]"); } catch { this.list = []; } },
    write() { try { disk().setItem(STORE, JSON.stringify(this.list)); return true; } catch { return false; } },
    put(doc) { this.list = [Layers.pack(doc), ...this.list.filter((d) => d.key !== doc.key)].slice(0, window.Studio ? Infinity : KEEP); if (!this.write()) say("瀏覽器存不下了，請下載專案檔留底。", true); },
    drop(key) { this.list = this.list.filter((d) => d.key !== key); this.write(); } };
  let timer = 0;
  /** 停手半秒後存一次；換稿與離開頁面前也會存。 */
  function saveSoon() { clearTimeout(timer); timer = setTimeout(flush, 500); }
  /** 有還沒存的改動就立刻存。 */
  function flush() { if (!timer) return; clearTimeout(timer); timer = 0; if (ed.doc) drafts.put(ed.doc); }
  /** 換一份稿件來修。 */
  function load(doc) {
    flush(); Object.assign(ed, { doc, undo: [], redo: [], stroke: null }); drafts.put(doc); fitZoom(); render();
  }
  /** 已有同一份來源的稿就接著修，沒有就用 make 建新的。 */
  function resume(key, make) {
    if (ed.doc?.key === key) { render(); return; }
    const old = drafts.list.find((d) => d.key === key);
    load(old ? Layers.unpack(old) : { ...make(), key });
    say(old ? "接著上次的手修稿。" : "畫在最上面的「手修 1」，底下的圖層不會被動到。");
  }
  /** 從配方開稿：一個零件一層；「稿件」選單可改成 6 步 6 層。 */
  function openRecipe(recipe, dots, selout) {
    resume(`prop:${recipe.name}:${dots}`, () => ({ ...Layers.create(recipe.name, baseLayers(recipe, dots, selout, "part")), recipe: structuredClone(recipe), dots, selout, by: "part" }));
    if (JSON.stringify(recipe) !== JSON.stringify(ed.doc.recipe)) say("配方在上次手修後改過，要套用就到「稿件」選單按「從配方更新」。");
  }
  /** 從成品庫打開一份手修稿。 */
  function openDraft(key) { const d = drafts.list.find((x) => x.key === key); state.from = "draw"; state.mode = "edit"; swapLayout(true); if (d && ed.doc?.key !== key) load(Layers.unpack(d)); else render(); say(""); }
  /** 從單張圖開稿（轉換結果）。 */
  const openImage = (name, key, img) => resume(key, () => Layers.create(name, [Layers.layer("轉換結果", img, 1)]));
  /** 配方產生的基本圖層；by 是 part（按零件）或 step（按步驟）。 */
  const baseLayers = (recipe, dots, selout, by) => by === "part" ? PropGen.partLayers(recipe, dots, { selout }).map((l, i) => Layers.layer(l.name, l.img, i + 1)) : Layers.split(PropGen.steps(recipe, dots, { selout }), recipe.flow === "B" ? LABELS_B : LABELS_A);
  // #endregion 稿件存取

  // #region 復原
  /** 換成新文件並記一步復原。 */
  function commit(next) {
    if (next === ed.doc) return;
    ed.undo.push(ed.doc); if (ed.undo.length > UNDO) ed.undo.shift(); ed.redo = []; swap(next);
  }
  /** 復原（back）或重做。 */
  function travel(back) {
    const from = back ? ed.undo : ed.redo, to = back ? ed.redo : ed.undo; if (!from.length || ed.stroke) return;
    to.push(ed.doc); swap(from.pop());
  }
  /** 換文件、必要時重算縮放、排存檔、重畫。 */
  function swap(next) { const old = ed.doc; ed.doc = next; if (old.w !== next.w || old.h !== next.h) fitZoom(); saveSoon(); render(); }
  // #endregion 復原

  // #region 落筆
  /** 指標在畫布上的哪一格。 */
  function cellAt(e) { const r = $("edCanvas").getBoundingClientRect(); return [Math.floor(((e.clientX - r.left) / r.width) * ed.doc.w), Math.floor(((e.clientY - r.top) / r.height) * ed.doc.h)]; }
  /** 這一筆會改到哪些圖層；不能畫時講原因並回空陣列。 */
  function targets() {
    const cur = Layers.active(ed.doc);
    if (ed.tool === "erase" && ed.through) { const a = ed.doc.layers.filter((l) => l.visible && !l.locked); if (!a.length) say("看得到的圖層都鎖住了。", true); return a.map((l) => l.id); }
    if (cur.locked) { say(`「${cur.name}」鎖住了，先解鎖或換一層。`, true); return []; }
    if (!cur.visible) { say(`「${cur.name}」是隱藏的，先打開或換一層。`, true); return []; }
    return [cur.id];
  }
  /** 吸取看到的顏色。 */
  function pick([x, y]) {
    const c = Layers.at(Layers.flatten(ed.doc), x, y); if (!c[3]) return;
    ed.color = "#" + c.slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join(""); if (ed.tool === "pick") ed.tool = "pen"; redraw("color", ed.color);
  }
  /** 把一筆的格子畫上去；fromStart 為真時從落筆前重畫（直線用）。 */
  function lay(cells, fromStart) {
    const s = ed.stroke, src = fromStart ? s.from : ed.doc, c = ed.tool === "erase" ? null : rgba(ed.color), mask = ed.clip && ["pen", "line"].includes(ed.tool) ? s.view : null;
    ed.doc = { ...src, layers: src.layers.map((l) => (s.ids.includes(l.id) ? { ...l, img: Layers.paint(Layers.clone(l.img), cells, c, mask) } : l)) };
  }
  const widen = (cells) => Layers.brush(cells, ed.size, ed.mirror, ed.doc.w);
  /** 按下：平移、吸色，或開始一筆。 */
  function down(e) {
    const cell = cellAt(e); $("edCanvas").setPointerCapture(e.pointerId); e.preventDefault(); document.activeElement?.blur?.();
    if (e.button === 1 || ed.space) { const v = $("edView"); ed.pan = [e.clientX, e.clientY, v.scrollLeft, v.scrollTop]; return; }
    if (e.button === 2 || e.altKey || ed.tool === "pick") { pick(cell); return; }
    if (e.button || ed.stroke) return;
    const ids = targets(); if (!ids.length) return;
    say(""); ed.stroke = { from: ed.doc, ids, start: cell, last: cell, view: Layers.flatten(ed.doc) };
    if (ed.tool === "fill") lay(Layers.region(ed.stroke.view, ...cell, ed.all)); else if (ed.tool !== "move") lay(widen([cell]));
    paintCanvas();
  }
  /** 移動：接續這一筆。 */
  function drag(e) {
    if (ed.pan) { const v = $("edView"); v.scrollLeft = ed.pan[2] - e.clientX + ed.pan[0]; v.scrollTop = ed.pan[3] - e.clientY + ed.pan[1]; return; }
    const cell = cellAt(e), s = ed.stroke; ed.hover = cell;
    if (s && (cell[0] !== s.last[0] || cell[1] !== s.last[1])) {
      if (ed.tool === "move") ed.doc = Layers.shift(s.from, cell[0] - s.start[0], cell[1] - s.start[1]);
      else if (ed.tool === "line") lay(widen(Layers.lineCells(...s.start, ...cell)), true);
      else if (ed.tool !== "fill") lay(widen(Layers.lineCells(...s.last, ...cell)));
      s.last = cell;
    }
    paintCanvas();
  }
  /** 放開：真的有改到格子才記一步。 */
  function up() {
    ed.pan = null; const s = ed.stroke; if (!s) return; ed.stroke = null;
    const next = ed.doc, changed = next.layers.some((l, i) => { const o = s.from.layers[i].img; return l.img !== o && l.img.d.some((v, k) => v !== o.d[k]); });
    ed.doc = s.from; if (changed) commit(next); else paintCanvas();
  }
  // #endregion 落筆

  // #region 畫布顯示
  /** 選一個放得進視窗的最大整數倍率。 */
  function fitZoom() {
    const v = $("edView"), r = window.devicePixelRatio || 1, w = (v.clientWidth || 900) * r - 48, h = (v.clientHeight || 640) * r - 48;
    ed.zoom = Math.max(2, Math.min(40, Math.floor(Math.min(w / ed.doc.w, h / ed.doc.h))));
  }
  /** 重畫編輯畫布：底紋、內容、格線、對稱軸、筆刷游標。 */
  function paintCanvas() {
    const c = $("edCanvas"); if (!c) return;
    const { w, h } = ed.doc, z = ed.zoom, g = c.getContext("2d");
    if (c.width !== w * z || c.height !== h * z) { c.width = w * z; c.height = h * z; pinToDevice(c); }
    g.imageSmoothingEnabled = false; g.fillStyle = "#5e5f63"; g.fillRect(0, 0, c.width, c.height); g.fillStyle = "#66676c";
    for (let y = 0; y < h; y++) for (let x = y & 1; x < w; x += 2) g.fillRect(x * z, y * z, z, z);
    g.drawImage(rawCanvas(Layers.flatten(ed.doc)), 0, 0, c.width, c.height);
    if (ed.grid && z >= 6) { g.fillStyle = "rgba(0,0,0,.22)"; for (let x = 1; x < w; x++) g.fillRect(x * z, 0, 1, c.height); for (let y = 1; y < h; y++) g.fillRect(0, y * z, c.width, 1); }
    if (ed.mirror) { g.fillStyle = "rgba(226,165,74,.8)"; g.fillRect((w * z) / 2 - 1, 0, 2, c.height); }
    if (ed.hover && !["pick", "move"].includes(ed.tool)) {
      const s = ed.tool === "fill" ? 1 : ed.size, o = (s - 1) >> 1, X = (ed.hover[0] - o) * z, Y = (ed.hover[1] - o) * z;
      g.strokeStyle = "#000"; g.strokeRect(X - 0.5, Y - 0.5, s * z + 1, s * z + 1); g.strokeStyle = "#fff"; g.strokeRect(X + 0.5, Y + 0.5, s * z - 1, s * z - 1);
    }
    c.style.cursor = ed.space ? "grab" : ed.tool === "move" ? "move" : "crosshair";
  }
  /** 改縮放，指標下的那一格留在原位。 */
  function zoomBy(dir, e) {
    const v = $("edView"), c = $("edCanvas"), z = Math.max(1, Math.min(48, ed.zoom + dir * Math.max(1, Math.round(ed.zoom / 8)))); if (z === ed.zoom || !c) return;
    const b = v.getBoundingClientRect(), px = e ? e.clientX : b.left + b.width / 2, py = e ? e.clientY : b.top + b.height / 2, r0 = c.getBoundingClientRect(), fx = (px - r0.left) / r0.width, fy = (py - r0.top) / r0.height;
    ed.zoom = z; paintCanvas(); const r1 = c.getBoundingClientRect(); v.scrollLeft += r1.left + fx * r1.width - px; v.scrollTop += r1.top + fy * r1.height - py; renderBar();
  }
  // #endregion 畫布顯示

  // #region 面板
  const redraw = (k, v) => { ed[k] = v; renderTools(); renderBar(); paintCanvas(); };
  /** 左欄工具，以及右欄的顏色。 */
  function renderTools() {
    const swatch = (hex) => { const b = btn("", () => redraw("color", hex), hex, hex === ed.color); b.className = "sw"; b.style.background = hex; b.setAttribute("aria-label", hex); return b; };
    $("edTools").replaceChildren(...TOOLS.map(([k, name, key, path]) => { const b = btn("", () => redraw("tool", k), `${name}（${key}）`, ed.tool === k); b.innerHTML = `<svg viewBox="0 0 20 20"><path d="${path}"/></svg>`; b.append(name); return b; }));
    $("edColor").value = ed.color; $("edTones").replaceChildren(...PropGen.tones(ed.color).map(swatch)); $("edUsed").replaceChildren(...Layers.colors(Layers.flatten(ed.doc)).slice(0, 64).map(swatch));
  }
  /** 畫布上方：復原、目前工具的選項、縮放。 */
  function renderBar() {
    const step = (text, back, list, title) => { const b = btn(text, () => travel(back), title); b.disabled = !list.length; return b; }, bar = [step("復原", true, ed.undo, "Ctrl+Z"), step("重做", false, ed.redo, "Ctrl+Shift+Z")];
    const check = (k, text) => { const i = el("input", { type: "checkbox", checked: ed[k], onchange: () => redraw(k, i.checked) }); return el("label", { className: "chk" }, i, text); };
    if (ed.view === "canvas") {
      const own = { pen: ["clip", "只畫在物件上"], line: ["clip", "只畫在物件上"], erase: ["through", "擦穿所有圖層"], fill: ["all", "整張同色都換"] }[ed.tool];
      if (["pen", "erase", "line"].includes(ed.tool)) { const s = el("select", { title: "粗細（1–4）", onchange: () => redraw("size", +s.value) }, ...[1, 2, 3, 4].map((n) => el("option", { value: n, textContent: `粗細 ${n}` }))); s.value = ed.size; s.setAttribute("aria-label", "粗細"); bar.push(s, check("mirror", "左右對稱")); }
      if (own) bar.push(check(...own));
      bar.push(el("span", { className: "gap" }), btn("−", () => zoomBy(-1), "縮小（滾輪）"), el("span", { textContent: `${ed.zoom} 倍` }), btn("＋", () => zoomBy(1), "放大（滾輪）"), btn("置中", () => { fitZoom(); render(); }, "縮放到剛好"), btn("格線", () => redraw("grid", !ed.grid), "顯示格線", ed.grid));
    }
    $("edBar").replaceChildren(...bar);
  }
  const EYE = '<svg viewBox="0 0 16 16"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="2"/></svg>';
  const LOCK = '<svg viewBox="0 0 16 16"><rect x="3" y="7" width="10" height="6.5" rx="1"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>';
  /** 右欄圖層清單（上面的蓋住下面的），以及底下的尺寸與自檢。 */
  function renderLayers() {
    const doc = ed.doc, i = Layers.index(doc), list = $("edLayers"), top = list.scrollTop;
    const flag = (l, key, svg, text) => { const b = btn("", () => commit(Layers.patch(ed.doc, l.id, { [key]: !l[key] })), text, l[key]); b.className = "ico"; b.innerHTML = svg; b.setAttribute("aria-label", `${text}：${l.name}`); return b; };
    list.replaceChildren(...doc.layers.slice().reverse().map((l) => {
      const b = btn("", () => { ed.doc = { ...ed.doc, active: l.id }; saveSoon(); renderLayers(); }, l.name, l.id === doc.active); b.className = "lay";
      const t = rawCanvas(l.img); t.className = "mini"; b.append(t, el("span", { textContent: l.name }));
      return el("div", { className: "layrow" + (l.visible ? "" : " off") }, flag(l, "visible", EYE, "顯示"), b, flag(l, "locked", LOCK, "鎖定"));
    }));
    list.scrollTop = top; list.querySelector('.lay[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
    $("edCount").textContent = `圖層 ${doc.layers.length}`; $("edUp").disabled = i === doc.layers.length - 1; $("edDown").disabled = !i;
    $("edInfo").textContent = `${doc.w}×${doc.h} 格　${lintText(Layers.flatten(doc))}`; $("bDocs").firstChild.textContent = `稿件：${doc.name}`; $("bView").firstChild.textContent = `檢視：${LOOKS[ed.view][0]}`;
  }
  /** 檢視選單。 */
  const viewItems = () => Object.entries(LOOKS).map(([k, [t, n]]) => item(t, n, () => { ed.view = k; render(); }, ed.view === k));
  /** 旋轉與翻轉：whole 是整份，否則只動目前圖層。拖的時候即時看，放開才記一步復原。 */
  function turnItems(whole, off) {
    const label = whole ? "整份旋轉角度" : "旋轉角度", now = Layers.angle(ed.doc, whole), field = (type, more) => { const i = el("input", { type, min: -180, max: 180, disabled: !!off, ...more }); i.value = now; i.setAttribute("aria-label", label); return i; };
    const bar = field("range", { step: 1 }), box = field("number", { step: "any", className: "field num" }); let from = null; bar.id = whole ? "edSpinAll" : "edSpin"; box.id = `${bar.id}Num`;
    const show = (v) => { from = from || ed.doc; ed.doc = Layers.rotate(from, v, whole); render(); }, settle = () => { if (!from) return; const next = ed.doc; ed.doc = from; from = null; commit(next); };
    bar.oninput = () => { box.value = bar.value; show(+bar.value); }; bar.onchange = settle; box.onchange = () => { const v = Math.max(-180, Math.min(180, +box.value || 0)); box.value = bar.value = v; show(v); settle(); };
    const mirror = (t, axis) => { const b = item(t, "", () => commit(Layers.flip(ed.doc, axis, whole))); b.disabled = !!off; return b; };
    return [el("label", { className: "chk" }, whole ? "整份旋轉" : "旋轉", bar, box, "度"), mirror(whole ? "整份左右翻轉" : "左右翻轉", "x"), mirror(whole ? "整份上下翻轉" : "上下翻轉", "y")];
  }
  /** 圖層的其他操作。 */
  function layerItems() {
    const cur = Layers.active(ed.doc), i = Layers.index(ed.doc), act = (t, n, fn, off) => { const b = item(t, n, () => commit(fn(ed.doc))); b.disabled = !!off; return b; };
    const name = el("input", { className: "field", value: tr(cur.name), maxLength: 24, onchange: () => commit(Layers.patch(ed.doc, cur.id, { name: name.value.trim() || tr("圖層") })), onkeydown: (e) => { if (e.key === "Enter" && !e.isComposing) $("popLayer").hidePopover(); } }); name.setAttribute("aria-label", "圖層名稱"); name.id = "edLayName";
    return [name, act("複製這層", "", Layers.duplicate), act("向下合併", "併進下面一層", Layers.mergeDown, !i || cur.locked || ed.doc.layers[i - 1].locked), act("刪除這層", cur.locked ? "先解鎖才能刪" : "", Layers.remove, ed.doc.layers.length < 2 || cur.locked), el("hr"), ...turnItems(false, cur.locked)];
  }
  /** 稿件選單：切換、開檔、畫布大小、刪除。 */
  function docItems() {
    const num = (v, label) => { const i = el("input", { type: "number", className: "field num", min: 8, max: 256, value: v }); i.setAttribute("aria-label", label); return i; }, w = num(ed.doc.w, "畫布寬"), h = num(ed.doc.h, "畫布高"); w.id = "edW"; h.id = "edH";
    const resize = btn("套用", () => { const [a, b] = [w, h].map((i) => Math.max(8, Math.min(256, Math.round(+i.value) || 0))); $("popDocs").hidePopover(); if (a !== ed.doc.w || b !== ed.doc.h) commit(Layers.resize(ed.doc, a, b)); }); resize.id = "edResize";
    const drop = btn("刪除這份稿", () => { if (drop.dataset.sure) { $("popDocs").hidePopover(); dropDoc(); } else { drop.dataset.sure = "1"; drop.textContent = "再按一次刪除"; } }); drop.id = "edDrop";
    return [...[Layers.pack(ed.doc), ...drafts.list.filter((d) => d.key !== ed.doc.key)].map((d) => item(d.name, `${d.w}×${d.h} 格，${d.layers.length} 層`, () => { if (d.key !== ed.doc.key) { flush(); load(Layers.unpack(drafts.list.find((x) => x.key === d.key))); } }, d.key === ed.doc.key)), el("hr"),
      item("開空白稿", "", blank), item("開專案檔", "", () => $("edFile").click()), ...(ed.doc.recipe ? [item("從配方更新", "基本圖層換成目前配方，自己加的圖層留著", () => rebase()), item("按零件分層", "一個零件一層", () => rebase("part"), ed.doc.by === "part"), item("按步驟分層", "6 步 6 層", () => rebase("step"), ed.doc.by !== "part")] : []), el("label", { className: "chk" }, "畫布", w, "×", h, resize), el("hr"), ...turnItems(true), el("hr"), drop];
  }
  /** 中欄內容：畫布、1080p 畫面或逐層步驟。 */
  function renderView() {
    const v = $("edView"); v.className = ed.view;
    if (ed.view === "canvas") { if (!$("edCanvas")) { const c = el("canvas", { id: "edCanvas" }); bindCanvas(c); v.replaceChildren(c); } paintCanvas(); return; }
    if (ed.view === "stages") { const s = Layers.stages(ed.doc); v.replaceChildren(el("div", { className: "row" }, ...s.map((x, i) => card(`${i + 1}／${s.length} ${x.name.replace(/^[0-9]+ /, "")}`, x.img, state.scale)))); return; }
    const c = sceneCanvas(state.scale); v.replaceChildren(el("div", { className: state.fit ? "fit" : "" }, c)); if (state.fit) return;
    pinToDevice(c); v.scrollTop = (v.scrollHeight - v.clientHeight) * 0.75; v.scrollLeft = (v.scrollWidth - v.clientWidth) / 2;
  }
  /** 整個手修畫面重畫。 */
  function render() { if (!ed.doc || state.mode !== "edit") return; renderTools(); renderBar(); renderLayers(); renderView(); }
  // #endregion 面板

  // #region 綁定
  /** 綁定編輯畫布的指標事件。 */
  function bindCanvas(c) {
    c.onpointerdown = down; c.onpointermove = drag; c.onpointerup = up; c.onpointercancel = up; c.oncontextmenu = (e) => e.preventDefault();
    c.onpointerleave = () => { ed.hover = null; paintCanvas(); };
  }
  /** 快捷鍵；打字時不攔。 */
  function onKey(e) {
    if (state.mode !== "edit" || !ed.doc || e.target.closest?.("textarea, select, input:not([type=checkbox]):not([type=color])")) return;
    const k = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey;
    if (cmd && (k === "z" || k === "y")) { e.preventDefault(); travel(k === "z" && !e.shiftKey); return; }
    if (cmd || e.altKey || ed.view !== "canvas" || ed.stroke) return;
    if (k === " ") { if (e.target.closest?.("button, label")) return; e.preventDefault(); ed.space = true; paintCanvas(); return; }
    const t = TOOLS.find((x) => x[2].toLowerCase() === k); if (t) { redraw("tool", t[0]); return; }
    if (k >= "1" && k <= "4") { redraw("size", +k); return; }
    const d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
    if (d && ed.tool === "move") { e.preventDefault(); if (targets().length) commit(Layers.shift(ed.doc, ...d)); }
  }
  /** 讀進手修存檔。 */
  async function openFile(f) {
    try { const d = Layers.unpack(JSON.parse(await f.text())); load({ ...d, key: `file:${Date.now()}` }); say(`已開啟：${d.name}`); } catch { say("這個檔案不是手修存檔。", true); }
  }
  /** 刪掉目前這份稿，換到最近的另一份。 */
  function dropDoc() {
    clearTimeout(timer); timer = 0; const key = ed.doc.key; ed.doc = null; drafts.drop(key);
    if (drafts.list[0]) load(Layers.unpack(drafts.list[0])); else setMode("draw");
  }
  /** 開一份空白稿。 */
  const blank = () => load({ ...Layers.create(tr("空白稿"), [Layers.layer("底層", Layers.makeImg(36, 36))]), key: `blank:${Date.now()}` });
  /** 基本圖層換成最新配方；給 by 就順便換分層方式。 */
  function rebase(by = ed.doc.by) {
    const { recipe, dots, selout } = ed.doc, r = structuredClone(library().find((x) => x.name === recipe.name) || recipe);
    commit({ ...Layers.rebase(ed.doc, baseLayers(r, dots, selout, by)), recipe: r, by }); say("基本圖層已重新產生，自己加的圖層留著。不要的話按復原。");
  }
  const saveFile = () => saveBlob(new Blob([JSON.stringify(Layers.pack(ed.doc))], { type: "application/json" }), `${ed.doc.name}.pixel.json`);
  /** 下載逐層步驟圖。 */
  function saveStages() { const s = Layers.stages(ed.doc); if (s.length) save(sheet(s.map((x) => x.img), s.length), `${ed.doc.name}-steps.png`); }
  /** 綁定固定控制項，頁面載入時叫一次。 */
  function init() {
    drafts.load(); addEventListener("keydown", onKey); addEventListener("keyup", (e) => { if (e.key === " " && ed.space) { ed.space = false; paintCanvas(); } }); addEventListener("pagehide", flush);
    $("edView").addEventListener("wheel", (e) => { if (ed.view !== "canvas") return; e.preventDefault(); zoomBy(e.deltaY < 0 ? 1 : -1, e); }, { passive: false });
    $("edColor").onchange = (e) => redraw("color", e.target.value); $("edAdd").onclick = () => commit(Layers.add(ed.doc)); $("edUp").onclick = () => commit(Layers.move(ed.doc, 1)); $("edDown").onclick = () => commit(Layers.move(ed.doc, -1));
    $("edFile").onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) openFile(f); };
  }
  // #endregion 綁定

  return { init, render, EYE, openRecipe, openDraft, drafts: () => { flush(); return drafts.list; }, openImage, viewItems, layerItems, docItems, saveFile, saveStages, image: () => Layers.flatten(ed.doc), get doc() { return ed.doc; }, state: ed };
})();
