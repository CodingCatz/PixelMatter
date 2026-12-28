/*
 * balls：材質球面板。左邊是成品（點部位就選到它的材質），右邊調那一顆材質球；調好的可以存起來，套到別的素材。
 * 參數定義在 propgen.js 的 PARAMS，內建材質球在 materials.js；共用狀態與工具函式在 app.js。
 */
"use strict";
const Balls = (() => {
  const ui = { recipe: "", mat: "", hit: -1, top: 0, open: new Set(["陰影", "亮部", "高光與反射", "表面紋理"]), keep: false, manage: false, naming: false, frame: 0, trace: null };
  /** 自己存的材質球；和成品庫存在同一個地方。 */
  const own = { list: [], load() { try { this.list = JSON.parse(disk().getItem("pixel-matter-materials") || "[]").filter((b) => usable(b)); } catch { this.list = []; } },
    save() { try { disk().setItem("pixel-matter-materials", JSON.stringify(this.list)); } catch { say("瀏覽器存不下了，請刪掉一些成品或材質球。", true); } } };
  const usable = (b) => typeof b?.name === "string" && /^#[0-9a-f]{6}$/i.test(b.color);
  const full = (m) => (typeof m === "string" ? { color: m } : m), current = () => full(state.recipe.materials[ui.mat]);
  const strip = ({ name, ...rest }) => rest;
  const busy = () => { if (ctl) say(`${who()} 正在畫，等它畫完再改。`, true); return !!ctl; };

  // #region 球與按鈕
  /** 畫一顆材質球。 */
  const sphere = (m, n = 30) => PropGen.draw({ materials: { m: strip(full(m)) }, parts: [{ shape: "ellipse", at: [50, 50], size: [100, 100], mat: "m" }] }, n);
  /** 一顆可以點的球：圖加名字。 */
  function ballBtn(name, m, pick, on) { const b = btn("", pick, name, on), c = rawCanvas(sphere(m)); b.className = "ball"; b.append(c, el("span", { textContent: name })); return b; }
  // #endregion 球與按鈕

  // #region 改材質
  /** 改眼前這顆：fn 拿到可以直接改的材質物件與整份配方。 */
  function change(fn) { if (busy()) { render(); return; } tweak((r) => { const m = { ...full(r.materials[ui.mat]) }; fn(m, r); r.materials[ui.mat] = m; }); }
  /** 配方裡是不是另外替用這顆的零件加了明暗紋理（木紋之類）；它屬於舊質感，換球時要一起拿掉。 */
  const extra = (r) => (t) => !t.mat && r.parts.some((p) => p.name === t.on && p.mat === ui.mat);
  const bare = (r) => { if (r.textures) r.textures = r.textures.filter((t) => !extra(r)(t)); };
  /** 寫一個參數；和模板一樣就不留在配方裡。 */
  function put(m, key, v) {
    if (key === "texture") delete m.texAmt; if (v === PropGen.defaults(PropGen.kindOf(m), m.texture)[key]) delete m[key]; else m[key] = v;
  }
  /** 拖滑桿、挑色時只換畫面，放開才存。 */
  function live(fn) {
    const r = structuredClone(state.recipe), m = { ...full(r.materials[ui.mat]) }; fn(m); r.materials[ui.mat] = m; cancelAnimationFrame(ui.frame);
    ui.frame = requestAnimationFrame(() => { paint(r); document.querySelector('#blList [aria-pressed="true"] canvas')?.replaceWith(rawCanvas(sphere(m))); });
  }
  /** 套用一顆材質球：整份複製，之後各改各的。 */
  function apply(ball) { change((m, r) => { bare(r); const color = m.color; for (const k of Object.keys(m)) delete m[k]; Object.assign(m, strip(ball), ui.keep && { color }); }); say(`「${ui.mat}」換成材質球「${ball.name}」。`); }
  /** 換模板：保留顏色，細調歸零。 */
  function template(kind) { change((m) => { const { color } = m; for (const k of Object.keys(m)) delete m[k]; Object.assign(m, { color, kind }); }); }
  /** 把點到的零件拆出去，自己用一顆。 */
  function split() {
    const i = ui.hit, p = state.recipe.parts[i], used = state.recipe.materials, base = tr(PropGen.partName(p, i)).slice(0, 16); let name = base; for (let n = 2; Object.hasOwn(used, name); n++) name = `${base} ${n}`;
    if (busy()) return; const from = ui.mat; ui.mat = name; tweak((r) => { r.materials[name] = { ...full(r.materials[from]) }; r.parts[i].mat = name; }); say(`「${base}」現在有自己的材質球，改它不會動到別的零件。`);
  }
  /** 存成我的材質球；同名就更新。 */
  function keep(name) {
    const ball = { name, ...current() }, i = own.list.findIndex((b) => b.name === name); own.list = i < 0 ? [ball, ...own.list] : own.list.with(i, ball); own.save(); ui.naming = false; render(); say(i < 0 ? `已存成材質球「${name}」，在「換一顆」裡隨時可以套到別的素材。` : `已更新材質球「${name}」。`);
  }
  // #endregion 改材質

  // #region 右側面板
  /** 一列參數：名稱、控制項、目前的值（按一下回到模板值）。 */
  function row(key, p, m, now) {
    const base = PropGen.defaults(PropGen.kindOf(m), m.texture)[key], same = now[key] === base, show = (v) => (p.type === "range" ? String(+(+v).toFixed(2)) : "↺"); let c;
    const reset = btn(p.type === "range" ? show(now[key]) : same ? "" : "↺", () => change((o) => { delete o[key]; }), "回到模板的值"); reset.className = "val"; reset.disabled = same; reset.setAttribute("aria-label", `${tr(p.group)} ${tr(p.label)} – ${tr("回到模板的值")}`);
    if (p.type === "pick") { c = el("select", { onchange: () => change((o) => put(o, key, p.options[c.selectedIndex][0])) }, ...p.options.map(([, t]) => el("option", { textContent: t }))); c.selectedIndex = p.options.findIndex(([v]) => v === now[key]); }
    else if (p.type === "color") c = el("input", { type: "color", value: now[key] || "#8a9ac0", oninput: () => live((o) => put(o, key, c.value)), onchange: () => change((o) => put(o, key, c.value)) });
    else c = el("input", { type: "range", min: p.min, max: p.max, step: p.step, value: now[key], oninput: () => { reset.textContent = show(c.value); live((o) => put(o, key, +c.value)); }, onchange: () => change((o) => put(o, key, +c.value)) });
    c.dataset.key = key; c.title = p.note; c.setAttribute("aria-label", `${tr(p.group)} ${tr(p.label)}`); return [el("span", { textContent: p.label, title: p.note }), c, reset];
  }
  /** 可收折的一組；標題右邊列出改了幾項。 */
  function group(title, rows, count) {
    const d = el("details", { open: ui.open.has(title) }, el("summary", { textContent: title }, ...(count ? [el("small", { textContent: `改了 ${count} 項` })] : [])), el("div", { className: "knobs" }, ...rows));
    d.firstChild.onclick = () => { if (d.open) ui.open.delete(title); else ui.open.add(title); }; return d;
  }
  /** 中段：顏色、模板、各組參數、整張設定。 */
  function knobs() {
    const m = current(), now = PropGen.settings(m), color = el("input", { type: "color", value: m.color, oninput: () => live((o) => { o.color = color.value; }), onchange: () => change((o) => { o.color = color.value; }) }), kinds = Object.entries(PropGen.KINDS);
    const kind = el("select", { onchange: () => { template(kind.value); say("換了模板，細調從頭開始。要拿回來按「復原」。"); } }, ...kinds.map(([v, d]) => opt(v, d.label))); kind.value = PropGen.kindOf(m); color.setAttribute("aria-label", "材質顏色"); kind.setAttribute("aria-label", "模板"); color.dataset.key = "color"; kind.dataset.key = "kind";
    const names = [...new Set(Object.values(PropGen.PARAMS).map((p) => p.group))], base = PropGen.defaults(PropGen.kindOf(m), m.texture);
    const more = (state.recipe.textures || []).some(extra(state.recipe)) ? [el("span", { textContent: "另有" }), btn("清掉零件上的紋理", () => change((_, r) => bare(r)), "這份配方替零件另外加了木紋、斑點之類的紋理"), el("span")] : [];
    const groups = names.map((g) => { const list = Object.entries(PropGen.PARAMS).filter(([, p]) => p.group === g); return group(g, list.filter(([, p]) => !p.need || now[p.need]).flatMap(([k, p]) => row(k, p, m, now)).concat(g === "表面紋理" ? more : []), list.filter(([k]) => now[k] !== base[k]).length); });
    const s = state.recipe.shade ?? 1, list = [[0.6, "淡"], [1, "標準"], [1.3, "濃"]]; if (!list.some(([n]) => n === s)) list.push([s, `自訂 ${s}`]);
    const shade = el("select", { onchange: () => { if (!busy()) tweak((r) => { if (+shade.value === 1) delete r.shade; else r.shade = +shade.value; }); } }, ...list.map(([n, t]) => opt(n, t))); shade.value = s; shade.setAttribute("aria-label", "整張陰影濃淡"); shade.dataset.key = "shade";
    return [el("div", { className: "knobs" }, el("span", { textContent: "顏色" }), color, el("span"), el("span", { textContent: "模板" }), kind, el("span")), ...groups,
      group("整張設定", [el("span", { textContent: "陰影" }), shade, el("span"), el("span", { textContent: "外框" }), tick("受光側用材質暗色", state.selout, (v) => { state.selout = v; }), el("span")], 0)];
  }
  /** 底部：換一顆、存成我的；命名時換成輸入框。 */
  function foot() {
    if (!ui.naming) { const swap = btn("換一顆", null, "從我的材質球或內建材質球挑"); swap.className = "drop"; swap.setAttribute("popovertarget", "popBall"); const save = btn("存成我的", () => { ui.naming = true; render(); $("blName").select(); }); save.className = "main"; return [swap, save]; }
    const i = el("input", { id: "blName", className: "field", value: ui.mat.slice(0, 16), maxLength: 16, onkeydown: (e) => { if (e.key === "Enter" && !e.isComposing) ok(); if (e.key === "Escape") { ui.naming = false; render(); } } }), ok = () => { const v = i.value.trim(); if (v) keep(v); else i.focus(); }; i.setAttribute("aria-label", "材質球名稱");
    const yes = btn("存", ok); yes.className = "main"; return [i, yes];
  }
  /** 整個右側。 */
  function side() {
    const mats = Object.keys(state.recipe.materials), p = state.recipe.parts[ui.hit], shared = p && p.mat === ui.mat && state.recipe.parts.filter((q) => q.mat === ui.mat).length > 1;
    const list = el("div", { id: "blList", className: "balls" }, ...mats.map((k) => ballBtn(k, state.recipe.materials[k], () => { ui.mat = k; ui.hit = -1; ui.top = 0; ui.naming = false; render(); }, k === ui.mat)));
    const tune = el("div", { id: "blTune", onscroll: () => { ui.top = tune.scrollTop; } }, ...knobs()), only = shared && btn(`只改「${PropGen.partName(p, ui.hit)}」`, split, "這個零件拆出來，自己用一顆材質球"); if (only) only.id = "blSplit";
    return el("div", { className: "side", id: "blSide" }, el("h2", { textContent: "這張用到的材質球" }), list, ...(only ? [only] : []), tune, el("div", { id: "blFoot" }, ...foot()));
  }
  // #endregion 右側面板

  // #region 挑材質球的選單
  /** 我的材質球在整理時的一列：改名、刪除（按兩次）。 */
  function manageRow(ball) {
    const i = el("input", { className: "field", value: ball.name, maxLength: 16, onchange: () => { const v = i.value.trim(); if (!v || own.list.some((b) => b !== ball && b.name === v)) { i.value = ball.name; say(v ? `已經有「${v}」了，換個名字。` : "名字不能空白。", true); return; } own.list = own.list.map((b) => (b === ball ? { ...b, name: v } : b)); own.save(); refill(); } }); i.setAttribute("aria-label", `改名：${ball.name}`);
    const x = btn("刪除", () => { if (!x.dataset.sure) { x.dataset.sure = "1"; x.textContent = "確定刪？"; return; } own.list = own.list.filter((b) => b !== ball); own.save(); refill(); }); return el("div", { className: "ballrow" }, rawCanvas(sphere(ball)), i, x);
  }
  const refill = () => $("popBall").replaceChildren(...menu());
  /** 選單內容：我的在前、內建在後。 */
  function menu() {
    const pick = (b) => ballBtn(b.name, b, () => { $("popBall").hidePopover(); apply(b); }), stay = el("input", { type: "checkbox", checked: ui.keep, onchange: () => { ui.keep = stay.checked; } }); if (!own.list.length) ui.manage = false;
    const tidy = btn(ui.manage ? "完成" : "整理", () => { ui.manage = !ui.manage; refill(); }, "改名或刪除"); tidy.className = "small";
    return [el("label", { className: "chk" }, stay, "保留現在的顏色，只換質感"), el("div", { className: "line head" }, el("h2", { textContent: `我的材質球 ${own.list.length}` }), ...(own.list.length ? [tidy] : [])),
      own.list.length ? el("div", { className: ui.manage ? "" : "balls" }, ...own.list.map(ui.manage ? manageRow : pick)) : el("p", { className: "meta", textContent: "調好一顆後按「存成我的」，就會放在這裡。" }),
      el("h2", { textContent: `內建 ${PROP_MATERIALS.length}` }), el("div", { className: "balls" }, ...PROP_MATERIALS.map(pick))];
  }
  // #endregion 挑材質球的選單

  // #region 左側成品
  /** 畫成品；拖滑桿時傳進來的是還沒存的配方。 */
  function paint(r) {
    const c = $("blCanvas"), box = $("blMain"); if (!c) return; const t = PropGen.trace(r, dotsFor(state.scale), { selout: state.selout }), img = t.render(6), dpr = window.devicePixelRatio || 1;
    const z = Math.max(1, Math.floor(Math.min((box.clientWidth * dpr - 48) / img.w, (box.clientHeight - (innerWidth > 760 ? 110 : 20)) * dpr / img.h))); Object.assign(c, { width: img.w * z, height: img.h * z }); const g = c.getContext("2d"); g.imageSmoothingEnabled = false; g.drawImage(rawCanvas(img), 0, 0, c.width, c.height); pinToDevice(c); ui.trace = t;
  }
  /** 點成品：選到那個部位的材質。 */
  function hit(e) {
    const b = $("blCanvas").getBoundingClientRect(), t = ui.trace, x = Math.floor(((e.clientX - b.left) / b.width) * t.w), y = Math.floor(((e.clientY - b.top) / b.height) * t.h), i = x < 0 || y < 0 || x >= t.w || y >= t.h ? -1 : t.topAt(y * t.w + x); if (i < 0) return;
    if (ui.mat !== state.recipe.parts[i].mat) ui.top = 0; ui.hit = i; ui.mat = state.recipe.parts[i].mat; ui.naming = false; render(); say(`「${PropGen.partName(state.recipe.parts[i], i)}」用的是材質球「${ui.mat}」。`);
  }
  /** 建立檢視（app.js 的 render 會叫）；重建後把捲動位置和鍵盤焦點放回去。 */
  function view(out) {
    const mats = Object.keys(state.recipe.materials), key = ui.focus; if (ui.recipe !== state.recipe.name) Object.assign(ui, { recipe: state.recipe.name, mat: "", hit: -1, top: 0, naming: false }); if (!mats.includes(ui.mat)) ui.mat = mats[0]; if (ui.hit >= state.recipe.parts.length) ui.hit = -1;
    const step = (t, list, redo, title) => { const b = btn(t, () => goBack(redo), title); b.disabled = !list.length; return b; };
    out.append(el("div", { id: "blMain" }, el("div", { className: "line" }, step("復原", state.past, false, "Ctrl+Z"), step("重做", state.next, true, "Ctrl+Shift+Z")), el("canvas", { id: "blCanvas", className: "stage", onclick: hit }), el("p", { className: "meta", textContent: "點成品的部位，就會選到它的材質球" })), side());
    paint(state.recipe); $("blTune").scrollTop = ui.top; $("blList").querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" }); if (key) $("blSide").querySelector(`[data-key="${key}"]`)?.focus({ preventScroll: true });
  }
  /** Ctrl+Z 復原；打字時不攔。 */
  function onKey(e) {
    if (state.mode !== "draw" || state.view !== "mats" || e.isComposing || !(e.ctrlKey || e.metaKey) || $("recipeBox").open || e.target.closest?.("textarea, input:not([type]), [popover]")) return;
    const k = e.key.toLowerCase(); if (k === "z" || k === "y") { e.preventDefault(); goBack(k === "y" || e.shiftKey); }
  }
  // #endregion 左側成品

  /** 句子裡有沒有提到這個名字；英文要整個字相符，免得 nice 算成 ice。 */
  const says = (text, name) => { const t = text.toLowerCase(), n = name.toLowerCase(); return /^[ -~]+$/.test(n) ? ` ${t.replace(/[^a-z0-9]+/g, " ")} `.includes(` ${n.replace(/[^a-z0-9]+/g, " ").trim()} `) : t.includes(n); };
  /** 使用者的話裡點名的材質球，附上完整設定給 AI 照抄。 */
  function mention(text) {
    const used = new Set(), list = [...own.list, ...PROP_MATERIALS].filter((b) => says(text, b.name) && !used.has(b.name) && used.add(b.name)); return list.length ? `使用者點名的材質球，對應部位的材質照抄這些參數（有指定別的顏色才換 color）：\n${list.map((b) => `${b.name}：${JSON.stringify(strip(b))}`).join("\n")}\n\n` : "";
  }
  /** 啟動：讀進自己的材質球，記住焦點在哪個控制項。 */
  function init() { own.load(); addEventListener("keydown", onKey); addEventListener("focusin", (e) => { ui.focus = e.target.closest?.("#blSide") ? e.target.dataset.key : null; }); }
  return { view, menu, mention, init, own, state: ui };
})();
