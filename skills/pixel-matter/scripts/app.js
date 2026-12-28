/*
 * app：PixelMatter 的介面。底部對話框（描述＋參考圖＋送出）、上方彈出選單、中間單一檢視。
 * 配方轉圖在 propgen.js，像素運算在 pixel.js，參考圖量測在 reference.js，材質球在 balls.js，零件編輯在 parts.js，手修在 editor.js。
 */
"use strict";
// #region 共用常數與狀態
/** 1 像素點對齊幾個螢幕像素；全部能整除 1920×1080。 */
const SCALES = [2, 3, 4, 5, 6, 8];
const SCREEN = [1920, 1080];
const LABELS_A = ["1 剪影", "2 結構", "3 體積", "4 材質", "5 環境色", "6 點睛"];
const LABELS_B = ["1 線稿", "2 平塗", "3 切面", "4 構件", "5 材質", "6 換框點綴"];
const VIEWS = { mats: ["材質球", "調每個部位的材質，邊調邊看"], one: ["單件放大", "有參考圖時並排比對"], parts: ["零件", "一個零件一層，拖點改形狀"], scene: ["1080p 畫面", "實際大小，看顆粒感"], scales: ["六種像素倍率", "同一物件並排比"], steps: ["6 步畫法", "從剪影到點睛"], vars: ["12 個變體", "換色相與比例，點一下採用"] };
const SIZES = [["固定螢幕大小", "px", [96, 128, 192, 256, 384], "像素"], ["固定格數", "dot", [16, 24, 32, 48, 64], "格"]];
const state = { mode: "draw", view: "mats", scale: 4, sizeMode: "px", objPx: 192, objDots: 32, fit: false, recipe: PROP_RECIPES[0], seed: 0, selout: false,
  k: 12, addOutline: true, clean: true, src: null, target: "new", auto: true, past: [], next: [], likeName: null };
const $ = (id) => document.getElementById(id);
/** 建一個元素；屬性直接指定，children 依序放進去。 */
function el(tag, props = {}, ...children) { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; }
/** 建一顆按鈕；on 有給就是切換鈕。 */
function btn(text, onclick, title, on) { const b = el("button", { type: "button", textContent: text, onclick, title: title || "" }); if (on !== undefined) b.setAttribute("aria-pressed", String(on)); return b; }
/** 在狀態列講一句話；bad 用警示色。 */
function say(text, bad) { ["msg", "edMsg"].forEach((id) => { $(id).textContent = text; $(id).className = bad ? "bad" : ""; }); }
// #endregion 共用常數與狀態

// #region 素材庫
/** 成品與手修稿存哪裡：本機程式（studio.js）存成檔案，其他情況存在瀏覽器。 */
const disk = () => window.Studio?.disk || localStorage;
/** 使用者自己的配方存在瀏覽器；讀不到就當沒有。 */
const mine = { list: [], load() { try { this.list = JSON.parse(disk().getItem("pixel-matter-recipes") || "[]"); } catch { this.list = []; } },
  save() { try { disk().setItem("pixel-matter-recipes", JSON.stringify(this.list)); } catch { say("瀏覽器存不下了，請到成品庫刪掉一些。", true); } } };
const library = () => [...mine.list, ...PROP_RECIPES];
/** 換成某個配方來看。 */
function useRecipe(r) { state.mode = "draw"; state.recipe = r; state.selout = r.selout ?? r.flow === "B"; render(); }
/** 存進成品庫（同名就原位更新）並切過去；畫不出來會丟錯，不會存進去。 */
function adopt(r) {
  PropGen.draw(r, 32); r.name = String(r.name || tr("未命名")).slice(0, 24);
  const i = mine.list.findIndex((x) => x.name === r.name); mine.list = i < 0 ? [r, ...mine.list] : mine.list.with(i, r); mine.save(); useRecipe(r);
}
/** 成品庫裡沒人用的名字：蘋果、蘋果 2、蘋果 3…… */
function freshName(name) { const base = String(name || tr("未命名")).slice(0, 20), used = new Set(library().map((r) => r.name)); let n = 1, v = base; while (used.has(v)) v = `${base} ${++n}`; return v; }
/** 改動目前素材前記下原樣，「回上一版」用。 */
function remember() { state.past.push(state.recipe); state.next = []; if (state.past.length > 60) state.past.shift(); }
/** 回到改動前的配方；redo 為真是往後一版。 */
function goBack(redo) {
  const [from, to] = redo === true ? [state.next, state.past] : [state.past, state.next], r = from.pop(); if (!r || ctl) return;
  to.push(state.recipe); if (PROP_RECIPES.includes(r)) useRecipe(r); else adopt(r); say(redo === true ? `已重做：${r.name}` : `已回到上一版：${r.name}`);
}
/** 目前種子批次的 12 個變體。 */
const variants = () => { const tag = ` ${tr("變體")} `, base = state.recipe.name.split(tag)[0]; return Array.from({ length: 12 }, (_, i) => Object.assign(PropGen.vary(state.recipe, state.seed + i + 1), { name: base + tag + (state.seed + i + 1) })); };
/** 配方排成好讀的 JSON：每個零件一行。 */
function formatRecipe(r) {
  const line = (v) => JSON.stringify(v), body = Object.entries(r).map(([k, v]) => {
    if (Array.isArray(v) && v.length && typeof v[0] === "object") return `  ${line(k)}: [\n${v.map((x) => "    " + line(x)).join(",\n")}\n  ]`;
    return `  ${line(k)}: ${line(v)}`;
  });
  return `{\n${body.join(",\n")}\n}`;
}
// #endregion 素材庫

// #region 參考圖
const REF_MAX = 4, SHEET = 640;
/** 參考圖只留在這個頁面的記憶體，不存檔；shape 是量到的外形，背景太花時是 null。 */
const refs = [];
/** 讀一個圖檔成 canvas，長邊縮到 max 以內。 */
async function readImage(file, max) {
  const bmp = await createImageBitmap(file), k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = el("canvas", { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close(); return c;
}
/** canvas 的像素資料。 */
const pixels = (c) => { const id = c.getContext("2d").getImageData(0, 0, c.width, c.height); return { w: c.width, h: c.height, d: id.data }; };
/** 加進參考圖並量外形；讀不了的檔講明。 */
async function addRefs(files) {
  let bad = 0;
  for (const f of files) {
    if (refs.length >= REF_MAX) { say(`參考圖最多 ${REF_MAX} 張，先移除一張。`, true); break; }
    try { const c = await readImage(f, 1024), shape = Reference.measure(pixels(await readImage(f, 256))); refs.push({ name: f.name || tr("貼上的圖"), canvas: c, shape: shape && { ...shape, k: c.width / Math.round(c.width * Math.min(1, 256 / Math.max(c.width, c.height))) } }); } catch { bad++; }
  }
  if (bad) say(`有 ${bad} 個檔案讀不出圖片，換 PNG 或 JPG 試試。`, true);
  if (refs.length && state.view === "mats") state.view = "one"; drawComposer(); if (state.view === "one") render();
}
/** 把圖畫進有 0–100 座標格的方格；box 是物件在原圖的外接框，g 已移到方格左上角。 */
function drawOnGrid(g, canvas, box, smooth) {
  const pad = 36, S = SHEET - pad * 2, side = Math.max(box[2] - box[0], box[3] - box[1]), k = S / side, X = pad + S / 2 - ((box[0] + box[2]) / 2) * k, Y = pad + S / 2 - ((box[1] + box[3]) / 2) * k;
  g.save(); g.beginPath(); g.rect(0, 0, SHEET, SHEET); g.clip(); g.fillStyle = "#ffffff"; g.fillRect(0, 0, SHEET, SHEET);
  g.imageSmoothingEnabled = smooth; g.drawImage(canvas, X, Y, canvas.width * k, canvas.height * k); g.font = "bold 15px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  for (let v = 0; v <= 100; v += 10) {
    const p = pad + (v / 100) * S; g.fillStyle = v % 50 ? "rgba(255,0,200,.45)" : "rgba(255,0,200,.9)"; g.fillRect(p - 0.5, pad, 1, S); g.fillRect(pad, p - 0.5, S, 1);
    g.fillStyle = "#c0009a"; g.fillText(String(v), p, pad / 2); g.fillText(String(v), pad / 2, p);
  }
  g.restore();
}
/** 原圖外接框換算到大圖尺寸；沒量到外形就用整張圖。 */
const refBox = (r) => (r.shape ? r.shape.box.map((v) => v * r.shape.k) : [0, 0, r.canvas.width, r.canvas.height]);
/** 給 AI 看的參考圖：左邊原樣，右邊加座標格。 */
function gridSheet(r) {
  const c = el("canvas", { width: SHEET * 2, height: SHEET }), g = c.getContext("2d"), b = refBox(r), k = SHEET / Math.max(r.canvas.width, r.canvas.height);
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(r.canvas, 0, 0, r.canvas.width * k, r.canvas.height * k); g.translate(SHEET, 0); drawOnGrid(g, r.canvas, b, true); return c;
}
/** 給 AI 看的比對圖：左參考圖、右成品，同一把座標尺。 */
function compareSheet(r, recipe) {
  const c = el("canvas", { width: SHEET * 2, height: SHEET }), g = c.getContext("2d"), im = PropGen.draw(recipe, 64);
  drawOnGrid(g, r.canvas, refBox(r), true); g.translate(SHEET, 0); drawOnGrid(g, rawCanvas(im), Reference.outcome(im).box, false); return c;
}
/** 成品和第一張參考圖的外形重疊率；量不到回 null。 */
const likeness = (recipe) => (refs[0]?.shape ? Reference.overlap(refs[0].shape, Reference.outcome(PropGen.silhouette(recipe, 100))) : null);
const toBlob = (c) => new Promise((ok) => c.toBlob(ok, "image/png"));
// #endregion 參考圖

// #region 請 Claude 畫
let ai = null, ctl = null, imgMax = 0;
/** 外形重疊到這個程度就不再自動修；最多自動修幾次。 */
const GOOD = Reference.GOOD, ROUNDS = 2;
const AI_ERR = { rate_limited: "用量到上限了，晚點再試。", refused: "這個需求 Claude 不畫，換個說法。", invalid_json: "回來的配方不完整，再送一次。", image_rejected: "參考圖送不出去，換一張試試。",
  images_unavailable: "這裡不能送圖給 Claude，請用＋選單的「複製指令」，再把圖一起貼過去。", not_granted: "沒有允許使用 Claude，可改用＋選單的「複製指令」。",
  signed_out: "這台電腦的 AI 還沒登入。開終端機執行 claude（或 codex）登入，再送一次。", timeout: "超過 10 分鐘沒有畫完，已停止。說得簡單一點再送一次。", offline: "本機程式沒有回應。看看啟動時的那個黑色視窗是不是關掉了。", ai_failed: "AI 執行失敗，細節在啟動時的那個黑色視窗。" };
/** 現在是誰在畫；本機版可能是 Codex。 */
const who = () => ai?.brand || "Claude";
/** 給 AI 的完整指令：格式說明＋參考圖規則＋範例＋需求；edit 時附上目前配方。 */
function buildPrompt(want, edit) {
  const eg = [PROP_RECIPES[1], PROP_RECIPES[6]].map((r) => JSON.stringify(r)).join("\n");
  return `${PropGen.GUIDE}\n\n${refs.length ? Reference.guide(refs.map((r) => r.shape)) + "\n\n" : ""}格式範例（只看格式，造型與視角不要照抄）：\n${eg}\n\n${Balls.mention(want)}${edit ? `目前的配方：\n${JSON.stringify(state.recipe)}\n\n${state.view === "parts" && Parts.current() ? `使用者正選著零件「${Parts.current()}」，說「這個」就是指它。\n` : ""}照這個要求修改，沒提到的地方保持原樣，name 不變：` : "照這個需求寫一份新配方："}${want}\n\n只輸出一個 JSON 物件，不要其他文字。`;
}
/** 給 AI 的修正指令：附比對圖與差異數字。 */
function fixPrompt(recipe, want) {
  const s = refs[0]?.shape, diff = s && Reference.differences(s, Reference.outcome(PropGen.silhouette(recipe, 100)));
  const task = refs.length ? Reference.fixTask(diff)
    : "附圖是這份配方畫出來的成品。找出不像、比例怪、浮空或糊成一團的地方，改到一眼認得出來。";
  return `${PropGen.GUIDE}\n\n目前的配方：\n${JSON.stringify(recipe)}\n\n需求：${want}\n\n${task}\nname 保持不變。只輸出一個 JSON 物件，不要其他文字。`;
}
/** 問 Claude 要一份配方，確認畫得出來，並把寬高比校正到量測值。 */
async function requestRecipe(prompt, images, note) {
  const opt = { signal: ctl.signal, cache: false, onText: ({ text }) => say(`${note}，已完成 ${(text.match(/"shape"/g) || []).length} 個零件。`) };
  if (images.length) opt.images = await Promise.all(images.slice(0, imgMax).map(toBlob)); if (refs.length) opt.modelTier = "complex";
  const r = await ai.json(prompt, opt); PropGen.draw(r, 32);
  return refs[0]?.shape && r.refUse !== "style" ? PropGen.fitRatio(r, refs[0].shape.size) : r;
}
/** 把成品和參考圖比對後再修；沒有變好就留原本的。 */
async function improve(recipe, want, note) {
  const next = await requestRecipe(fixPrompt(recipe, want), [refs.length ? compareSheet(refs[0], recipe) : toCanvas(PropGen.draw(recipe, 48), 10)], note), a = likeness(recipe), b = likeness(next);
  next.name = recipe.name; return a !== null && b < a ? recipe : next;
}
/** 跑一段需要 Claude 的工作：鎖住輸入、處理停止與錯誤。 */
async function withAI(job) {
  if (refs.length && !imgMax) { say(AI_ERR.images_unavailable, true); return; }
  ctl = new AbortController(); drawComposer();
  try { await job(); } catch (e) {
    if (e?.code === "cancelled") say("已停止。"); else say(e instanceof Error ? `配方有問題：${e.message}。再送一次，或換個說法。` : AI_ERR[e?.code] || "連線失敗，再試一次。", true);
  } finally { ctl = null; drawComposer(); }
}
const percent = (v) => (v === null ? "" : `，和參考圖外形重疊 ${Math.round(v * 100)}%`);
/** 照描述與參考圖畫；有參考圖時自動比對修正到夠像為止。 */
const generate = (want, edit) => withAI(async () => {
  say(refs.length ? `${who()} 正在看參考圖並設計零件，約一到三分鐘。` : `${who()} 正在設計零件，約半分鐘到兩分鐘。`);
  let r = await requestRecipe(buildPrompt(want, edit), refs.map(gridSheet), "正在寫配方"); remember(); r.name = edit ? state.recipe.name : freshName(r.name);
  state.likeName = refs.length && r.refUse !== "style" ? r.name : null; adopt(r); state.target = "edit"; $("want").value = ""; grow(); say(`畫好了：${r.name}${percent(likeness(r))}`);
  if (!refs.length || !state.auto || r.refUse === "style") return;
  try {
    for (let i = 1; i <= ROUNDS && (likeness(r) ?? 0) < GOOD; i++) {
      say(`比對參考圖，修第 ${i} 次${percent(likeness(r))}。`); const next = await improve(r, want, `比對參考圖，修第 ${i} 次`); if (next === r) break;
      r = next; adopt(r); if (likeness(r) === null) break;
    }
    say(`畫好了：${r.name}${percent(likeness(r))}`);
  } catch (e) { say(`畫好了：${r.name}${percent(likeness(r))}。自動修正沒跑完：${e?.code === "cancelled" ? "已停止。" : AI_ERR[e?.code] || "這次修正失敗，可以按「看成品再修一次」。"}`); }
});
/** 手動再修一次：讓 Claude 看成品。 */
const again = () => withAI(async () => {
  say(`${who()} 正在看成品修正，約半分鐘到兩分鐘。`); const old = state.recipe, r = await improve(old, old.name, "正在修正");
  if (r === old) { say("這次修正沒有比較像，保留原本的。"); return; } remember(); adopt(r); say(`修好了：${r.name}${percent(likeness(r))}`);
});
// #endregion 請 Claude 畫

// #region 底部對話框
const wantText = () => $("want").value.trim() || (refs.length ? tr("把參考圖裡的主要物件畫出來") : "");
/** 輸入框隨內容長高，最多 6 行。 */
function grow() { const t = $("want"); t.style.height = "auto"; t.style.height = `${Math.min(t.scrollHeight, 150)}px`; }
/** 重畫對話框：縮圖、對象、按鈕狀態。 */
function drawComposer() {
  const edit = state.target === "edit" && state.mode === "draw", busy = !!ctl;
  $("refList").replaceChildren(...refs.map((r) => {
    const x = btn("×", () => { refs.splice(refs.indexOf(r), 1); drawComposer(); if (state.view === "one") render(); }, "移除這張"); x.setAttribute("aria-label", `移除參考圖：${r.name}`);
    const im = el("canvas", { width: 128, height: 128, title: r.name }), k = 128 / Math.max(r.canvas.width, r.canvas.height); im.getContext("2d").drawImage(r.canvas, (128 - r.canvas.width * k) / 2, (128 - r.canvas.height * k) / 2, r.canvas.width * k, r.canvas.height * k);
    return el("div", { className: "ref" }, im, x, el("span", { textContent: r.shape ? "已量外形" : "背景太花", title: r.shape ? "已量到外形與比例，會照這個比例畫" : "量不到外形，改由 Claude 目測；換成單色背景或去背圖會更準" }));
  }));
  $("want").placeholder = edit ? `想怎麼改「${state.recipe.name}」？` : refs.length ? "可以直接送出，或補充要求，例如只參考配色" : "想要什麼像素素材？可以附參考圖";
  $("bTarget").firstChild.textContent = edit ? `改「${state.recipe.name}」` : "做新的"; $("send").classList.toggle("hidden", busy); $("stop").classList.toggle("hidden", !busy);
  $("send").title = ai ? "送出（Enter）" : "複製指令，貼給任何 AI"; $("back").classList.toggle("hidden", busy || !state.past.length || state.mode !== "draw"); $("again").classList.toggle("hidden", busy || !imgMax || state.mode !== "draw");
}
/** 沒連到 Claude 時的替代做法：複製整份指令。 */
async function copyPrompt() {
  const v = wantText(); if (!v) { say("先寫想要什麼。", true); $("want").focus(); return; }
  try { await navigator.clipboard.writeText(buildPrompt(v, state.target === "edit" && state.mode === "draw")); say(`已複製。貼給任何 AI${refs.length ? "，參考圖也要一起附上" : ""}，再把它回的 JSON 貼進成品庫底下的「編輯配方」。`); } catch { say("瀏覽器不給複製，請換個瀏覽器。", true); }
}
/** 送出。 */
function send() {
  if (ctl) return; if (!ai) { copyPrompt(); return; }
  const v = wantText(); if (!v) { say("先寫想要什麼，或按＋加參考圖。", true); $("want").focus(); return; }
  generate(v, state.target === "edit" && state.mode === "draw");
}
/** 綁定對話框：打字、送出、拖放、貼上。 */
function initComposer() {
  const t = $("want"), pics = (dt) => [...(dt?.files || [])].filter((f) => f.type.startsWith("image/")), box = document.body;
  t.oninput = grow; t.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); } };
  $("send").onclick = send; $("stop").onclick = () => ctl?.abort(); $("back").onclick = () => goBack(); $("again").onclick = again;
  const pickFile = (id, fn) => { $(id).onchange = (e) => { const f = [...e.target.files]; e.target.value = ""; if (f.length) fn(f); }; }; pickFile("refFile", addRefs); pickFile("convFile", ([f]) => openConvert(f));
  box.ondragover = (e) => { if (state.mode === "edit") return; e.preventDefault(); $("composer").classList.add("over"); }; box.ondragleave = (e) => { if (!e.relatedTarget) $("composer").classList.remove("over"); };
  box.ondrop = (e) => { $("composer").classList.remove("over"); if (state.mode === "edit" || !e.dataTransfer.files.length) return; e.preventDefault(); const f = pics(e.dataTransfer); if (f.length) addRefs(f); else say("這不是圖片檔。", true); };
  addEventListener("paste", (e) => { const f = pics(e.clipboardData); if (state.mode !== "edit" && f.length) { e.preventDefault(); addRefs(f); } });
  window.claude?.use?.("sample").then(async (s) => { if (!s) return; ai = s; imgMax = (await s.limits().catch(() => null))?.images?.maxCount || 0; drawComposer(); });
  window.claude?.use?.("downloads").then((d) => { dlApi = d; });
}
// #endregion 底部對話框

// #region 圖片直接轉像素
/** 讀進圖，找出物件外框，切到轉換結果。 */
async function openConvert(file) {
  let c; try { c = await readImage(file, 2048); } catch { say("這個檔案讀不出圖片，換 PNG 或 JPG 試試。", true); return; }
  const im = pixels(c); let alpha = false; for (let i = 3; i < im.d.length; i += 4) if (im.d[i] < 250) { alpha = true; break; }
  if (!alpha) { const bg = [...im.d.slice(0, 3)]; for (let i = 0; i < im.d.length; i += 4) if ([0, 1, 2].reduce((a, k) => a + Math.abs(im.d[i + k] - bg[k]), 0) < 30) im.d[i + 3] = 0; }
  let b = [im.w, im.h, 0, 0]; for (let i = 0; i < im.w * im.h; i++) if (im.d[i * 4 + 3] > 127) { const x = i % im.w, y = (i / im.w) | 0; b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x + 1), Math.max(b[3], y + 1)]; }
  if (b[2] <= b[0]) { say("這張圖找不到物件（可能整張同色），換一張。", true); return; }
  state.src = { name: file.name, ...im, bbox: b }; state.mode = "conv"; if (["steps", "vars", "parts", "mats"].includes(state.view)) state.view = "one"; render(); say("已轉成像素。色數與外框在上方「轉圖設定」調。");
}
/** 把上傳圖轉成長邊 n 格的像素圖。 */
function convert(n) {
  let img = quantizeImg(downscale(state.src, n, state.addOutline ? 1 : 0), state.k); if (state.clean) img = cleanNoise(img); if (state.addOutline) img = addOutline(img);
  return state.selout ? recolorOutline(img) : img;
}
// #endregion 圖片直接轉像素

// #region 畫圖到 canvas
/** 把像素圖原尺寸放進 canvas。 */
function rawCanvas(img) { const t = el("canvas", { width: img.w, height: img.h }); t.getContext("2d").putImageData(new ImageData(img.d, img.w, img.h), 0, 0); return t; }
/** 讓 canvas 的 1 格對到螢幕 1 個實體像素（抵銷系統縮放），zoom 才是真的整數倍。 */
function pinToDevice(c) { const r = window.devicePixelRatio || 1; c.style.width = c.width / r + "px"; c.style.height = c.height / r + "px"; return c; }
/** 把像素圖整數倍放大成 canvas。 */
function toCanvas(img, zoom) { const c = el("canvas", { width: img.w * zoom, height: img.h * zoom }), g = c.getContext("2d"); g.imageSmoothingEnabled = false; g.drawImage(rawCanvas(img), 0, 0, c.width, c.height); return pinToDevice(c); }
/** 自檢結果一行字；24–63 格以外不判定。 */
function lintText(img) {
  const r = lint(img); if (!r) return "畫布是空的"; const long = Math.max(...r.size), known = long >= 24 && long <= 63;
  return `${r.size[0]}×${r.size[1]} 格　${r.items.map(([g, t]) => (!known ? "" : g === "ok" ? "✓ " : g === "warn" ? "! " : "✗ ") + t).join("　")}`;
}
/** 一張結果卡：1 像素點＝zoom 個螢幕像素。 */
function card(title, img, zoom, note) { const big = toCanvas(img, zoom); big.className = "stage"; return el("div", { className: "card" }, el("h3", { textContent: title }), big, el("div", { className: "meta", textContent: note || lintText(img).split("　")[0] })); }
/** 把多張像素圖排成一張圖集（每格同尺寸、置底對齊）。 */
function sheet(imgs, cols) {
  const cw = Math.max(...imgs.map((i) => i.w)), ch = Math.max(...imgs.map((i) => i.h)), c = el("canvas", { width: cw * cols, height: ch * Math.ceil(imgs.length / cols) });
  imgs.forEach((im, i) => c.getContext("2d").drawImage(rawCanvas(im), (i % cols) * cw + ((cw - im.w) >> 1), ((i / cols) | 0) * ch + ch - im.h)); return c;
}
/** 某個像素點倍率下物件長邊是幾格：固定螢幕大小時用像素換算，固定格數時直接用。 */
const dotsFor = (k) => (state.sizeMode === "px" ? Math.max(12, Math.round(state.objPx / k)) : state.objDots);
/** 目前模式在 n 格下的完成圖。 */
function finalImg(n) { return state.mode === "edit" ? Editor.image() : state.mode === "draw" ? PropGen.draw(state.recipe, n, state) : convert(n); }
/** 模擬畫面的陣容：目前物件放中間，左右各兩個素材庫裡的東西當比例對照。 */
function lineup() { const o = library().filter((r) => r.name !== state.recipe.name); return [o[0], o[1], state.recipe, o[2], o[3]]; }
/** 畫 1920×1080 模擬畫面：先在邏輯解析度排好，再整張放大 k 倍，保證每個像素點都對齊 k×k 像素。 */
function sceneCanvas(k) {
  const W = SCREEN[0] / k, H = SCREEN[1] / k, n = state.mode === "edit" ? Math.max(Editor.doc.w, Editor.doc.h) - 4 : dotsFor(k), low = el("canvas", { width: W, height: H }), g = low.getContext("2d"), floor = Math.round(H * 0.68);
  g.fillStyle = "#6f8a93"; g.fillRect(0, 0, W, H); g.fillStyle = "#5d7780"; g.fillRect(0, floor - Math.round(H * 0.12), W, H);
  g.fillStyle = "#6b5a4c"; g.fillRect(0, floor, W, H - floor); g.fillStyle = "#82705f"; g.fillRect(0, floor, W, 1);
  const imgs = state.mode === "conv" ? [finalImg(n)] : lineup().map((r) => (r === state.recipe ? finalImg(n) : PropGen.draw(r, n))), slot = Math.round(n * 1.25);
  imgs.forEach((im, i) => {
    let bottom = 0; for (let j = 0; j < im.w * im.h; j++) if (im.d[j * 4 + 3]) bottom = (j / im.w) | 0;
    g.drawImage(rawCanvas(im), Math.round(W / 2 + slot * (i - (imgs.length - 1) / 2) - im.w / 2), Math.round(floor + H * 0.1) - bottom - 1);
  });
  const c = el("canvas", { width: SCREEN[0], height: SCREEN[1] }), G = c.getContext("2d"); G.imageSmoothingEnabled = false; G.drawImage(low, 0, 0, c.width, c.height); return c;
}
// #endregion 畫圖到 canvas

// #region 中間的檢視
const show = (id, on) => $(id).classList.toggle("hidden", !on);
/** 單件放大：整數倍塞滿檢視區；有參考圖時左右並排。 */
function viewOne(out) {
  const img = finalImg(dotsFor(state.scale)), r = state.mode === "draw" ? refs[0] : null, dpr = window.devicePixelRatio || 1, w = (out.clientWidth * dpr - 80) / (r ? 2 : 1) - 40, h = out.clientHeight * dpr - 150;
  const z = Math.max(1, Math.floor(Math.min(w / img.w, h / img.h))), row = el("div", { className: "row center" });
  if (r) {
    const b = refBox(r), k = Math.min((img.w * z) / (b[2] - b[0]), (img.h * z) / (b[3] - b[1])), c = el("canvas", { width: img.w * z, height: img.h * z, className: "stage" }), g = c.getContext("2d");
    g.drawImage(r.canvas, c.width / 2 - ((b[0] + b[2]) / 2) * k, c.height / 2 - ((b[1] + b[3]) / 2) * k, r.canvas.width * k, r.canvas.height * k);
    row.append(el("div", { className: "card" }, el("h3", { textContent: "參考圖" }), pinToDevice(c), el("div", { className: "meta", textContent: !r.shape ? "背景太花，量不到外形" : state.likeName === state.recipe.name ? `外形重疊 ${Math.round(likeness(state.recipe) * 100)}%` : "送出後照這張畫" })));
  }
  row.append(card(state.mode === "draw" ? state.recipe.name : state.src.name, img, z, lintText(img))); out.append(row);
}
/** 1080p 畫面：1:1 可捲動，或縮到視窗寬看構圖。 */
function viewScene(out) {
  const c = sceneCanvas(state.scale); c.id = "scene"; out.append(el("div", { className: state.fit ? "fit" : "" }, c)); if (state.fit) return;
  pinToDevice(c); out.scrollTop = (out.scrollHeight - out.clientHeight) * 0.75; out.scrollLeft = (out.scrollWidth - out.clientWidth) / 2;
}
/** 12 個變體，點一下採用。 */
function viewVars(out) {
  out.append(el("div", { className: "row" }, btn("換一批", () => { state.seed += 12; render(); })), el("div", { className: "row" }, ...variants().map((r) => thumb(r, 4, false, () => { remember(); adopt(r); state.view = "one"; render(); }))));
}
const DRAW = { mats: (out) => Balls.view(out), one: viewOne, parts: (out) => Parts.view(out), scene: viewScene, vars: viewVars,
  scales: (out) => out.append(el("div", { className: "row" }, ...SCALES.map((k) => card(`${k}×${k}`, finalImg(dotsFor(k)), k)))),
  steps: (out) => out.append(el("div", { className: "row" }, ...PropGen.steps(state.recipe, dotsFor(state.scale), state).map((s, i) => card((state.recipe.flow === "B" ? LABELS_B : LABELS_A)[i], s, state.scale)))) };
/** 依目前狀態重畫整頁。 */
function render() {
  const edit = state.mode === "edit"; swapLayout(edit); const draw = state.mode === "draw", tab = (id, view, text) => { show(id, draw); $(id).textContent = text; $(id).setAttribute("aria-pressed", String(state.view === view)); };
  tab("bMats", "mats", "材質球"); tab("bParts", "parts", "調零件"); show("bColor", state.mode === "conv");
  $("bDot").firstChild.textContent = `1 像素點＝${state.scale}×${state.scale}`;
  if (edit) { Editor.render(); return; }
  $("bView").firstChild.textContent = `檢視：${VIEWS[state.view][0]}`; const out = $("out"); out.className = state.view; out.replaceChildren(); DRAW[state.view](out); drawComposer(); Library.draw();
}
/** 可點的小圖：素材庫與變體共用。 */
function thumb(r, zoom, on, pick) {
  const b = btn("", pick, r.name, on); b.className = "thumb"; b.setAttribute("aria-label", r.name);
  try { b.append(toCanvas(PropGen.draw(r, 32), zoom)); } catch { b.textContent = r.name; } return b;
}
// #endregion 中間的檢視

// #region 左側成品庫
/** 左欄：我的成品、手修稿、範例。小圖畫過就記住，沒畫過的排隊慢慢畫，不卡畫面。 */
const Library = (() => {
  const cache = new WeakMap(), queue = []; let busy = 0, open = true;
  const narrow = () => innerWidth <= 760;
  /** 排隊畫小圖，每次最多佔 12 毫秒。 */
  function work() { const t = performance.now(); while (queue.length && performance.now() - t < 12) queue.shift()(); busy = queue.length ? requestAnimationFrame(work) : 0; }
  /** 一格：小圖加名字。key 是配方或稿件物件，make 畫出像素圖。 */
  function cell(key, name, on, make, pick) {
    const b = btn("", () => { if (ctl) { say(`${who()} 正在畫，等它畫完再切換。`, true); return; } if (narrow()) toggle(false); pick(); }, name, on), pic = el("span", { className: "pic" }); b.className = "work"; b.append(pic, el("span", { className: "name", textContent: name }));
    const put = () => { try { if (!cache.has(key)) cache.set(key, rawCanvas(make())); pic.replaceChildren(cache.get(key)); } catch { pic.textContent = "？"; } };
    if (cache.has(key)) put(); else { queue.push(put); busy = busy || requestAnimationFrame(work); } return b;
  }
  /** 一組；空的顯示提示。 */
  function group(id, title, cells, empty) { $(id).replaceChildren(el("summary", { textContent: `${title} ${cells.length}` }), cells.length ? el("div", { className: "works" }, ...cells) : el("p", { textContent: empty })); }
  const recipeCell = (r) => cell(r, r.name, state.mode === "draw" && r === state.recipe, () => PropGen.draw(r, 40), () => { state.target = mine.list.includes(r) ? "edit" : "new"; state.past = []; state.next = []; if (!["one", "parts", "mats"].includes(state.view)) state.view = "one"; useRecipe(r); say(""); });
  /** 依目前素材重畫。 */
  function draw() {
    queue.length = 0; const own = state.mode === "draw" && mine.list.includes(state.recipe);
    group("libMine", "我的成品", mine.list.map(recipeCell), "還沒有。在底下寫想要什麼，畫好會自動放進來。");
    group("libDraft", "手修稿", Editor.drafts().map((d) => cell(d, d.name, false, () => Layers.flatten(Layers.unpack(d)), () => Editor.openDraft(d.key))), "手修過的會放在這裡。");
    group("libEg", "範例", PROP_RECIPES.map(recipeCell), ""); for (const id of ["libName", "libDrop"]) $(id).disabled = !own; $("libCopy").disabled = $("libJson").disabled = state.mode !== "draw"; $("libDrop").textContent = "刪除"; delete $("libDrop").dataset.sure;
  }
  /** 開或收側欄；寬螢幕會記住。 */
  function toggle(on = !open) { open = on; $("lib").classList.toggle("hidden", !on); $("bLib").setAttribute("aria-pressed", String(on)); if (!narrow()) try { localStorage.setItem("pixel-matter-lib", on ? "1" : "0"); } catch { /* 記不住就算了 */ } }
  /** 改名：換成輸入框，Enter 或點別處生效。 */
  function rename() {
    const b = document.querySelector('#libMine .work[aria-pressed="true"]'), old = state.recipe; if (!b) return; const i = el("input", { className: "field", value: old.name, maxLength: 24 }); i.setAttribute("aria-label", "新名稱"); let done = false;
    const end = (ok) => { if (done) return; done = true; const v = i.value.trim(); if (!ok || !v || v === old.name) { draw(); return; } if (library().some((r) => r.name === v)) { say(`已經有「${v}」了，換個名字。`, true); draw(); return; } const r = { ...old, name: v }; mine.list = mine.list.map((x) => (x === old ? r : x)); mine.save(); if (state.likeName === old.name) state.likeName = v; useRecipe(r); };
    i.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) end(true); if (e.key === "Escape") end(false); }; i.onblur = () => end(true); b.replaceWith(i); i.focus(); i.select();
  }
  /** 刪除要按兩次。 */
  function drop() { const b = $("libDrop"); if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "確定刪？"; return; } const i = mine.list.indexOf(state.recipe); mine.list = mine.list.filter((r) => r !== state.recipe); mine.save(); state.past = []; state.next = []; useRecipe(mine.list[Math.min(i, mine.list.length - 1)] || PROP_RECIPES[0]); state.target = mine.list.length ? "edit" : "new"; drawComposer(); }
  /** 綁定。 */
  function init() {
    let saved = "1"; try { saved = localStorage.getItem("pixel-matter-lib") ?? "1"; } catch { /* 用預設 */ } toggle(!narrow() && saved === "1"); const guard = (fn) => () => { if (ctl) say(`${who()} 正在畫，等它畫完再改。`, true); else fn(); };
    $("bLib").onclick = () => toggle(); $("libName").onclick = guard(rename); $("libDrop").onclick = guard(drop); $("libCopy").onclick = guard(() => { const r = structuredClone(state.recipe); r.name = freshName(r.name); state.target = "edit"; adopt(r); });
    $("libNew").onclick = () => { if (narrow()) toggle(false); state.target = "new"; if (state.mode !== "draw") { state.mode = "draw"; render(); } drawComposer(); $("want").focus(); };
  }
  return { draw, init };
})();
// #endregion 左側成品庫

// #region 彈出選單
/** 選單裡的一個選項：標題加一行說明；選了就關。 */
function item(title, note, onclick, on) { const b = btn("", () => { b.closest("[popover]")?.hidePopover(); onclick(); }, "", on); b.className = "item"; b.append(el("b", { textContent: title })); if (note) b.append(el("small", { textContent: note })); return b; }
/** 勾選項；改了立刻重畫，選單不關。 */
function tick(text, on, set) { const i = el("input", { type: "checkbox", checked: on, onchange: () => { set(i.checked); render(); } }); return el("label", { className: "chk" }, i, text); }
/** 從選單改配方：改的是自己的成品就存檔，範例只改眼前這份。 */
function tweak(change) { const r = structuredClone(state.recipe); change(r); remember(); if (mine.list.includes(state.recipe)) adopt(r); else useRecipe(r); }
/** 下拉選單列。 */
function pickRow(text, options, value, set) { const s = el("select", { onchange: () => { set(s.value); render(); } }, ...options); s.value = value; return el("label", { className: "chk spread" }, text, s); }
const opt = (value, text) => el("option", { value, textContent: text });
/** 每個選單打開時才產生內容。 */
const MENUS = {
  popView: () => (state.mode === "edit" ? Editor.viewItems() : Object.entries(VIEWS).filter(([k]) => state.mode === "draw" || !["steps", "vars", "parts", "mats"].includes(k)).map(([k, [t, n]]) => item(t, n, () => { state.view = k; render(); }, state.view === k))).concat(tick("1080p 畫面縮到視窗寬", state.fit, (v) => { state.fit = v; })),
  popDot: () => [...SCALES.map((k) => item(`${k}×${k} 像素`, `遊戲畫布 ${SCREEN[0] / k}×${SCREEN[1] / k}`, () => { state.scale = k; render(); }, state.scale === k)),
    ...(state.mode === "edit" ? [] : [pickRow("物件大小", SIZES.map(([label, m, list, unit]) => el("optgroup", { label }, ...list.map((v) => opt(`${m}:${v}`, `${v} ${unit}`)))), state.sizeMode === "px" ? `px:${state.objPx}` : `dot:${state.objDots}`, (v) => { const [m, n] = v.split(":"); state.sizeMode = m; state[m === "px" ? "objPx" : "objDots"] = +n; })])],
  popColor: () => [pickRow("色數", Array.from({ length: 15 }, (_, i) => opt(i * 2 + 4, i * 2 + 4)), state.k, (v) => { state.k = +v; }), tick("加 1 格黑外框", state.addOutline, (v) => { state.addOutline = v; }), tick("清雜點", state.clean, (v) => { state.clean = v; }), tick("受光側外框換成材質暗色", state.selout, (v) => { state.selout = v; })],
  popSave: () => (state.mode === "edit" ? [item("物件 PNG", "1 格＝1 像素，透明底", () => save(rawCanvas(Editor.image()), `${Editor.doc.name}-${Editor.doc.w}x${Editor.doc.h}.png`)), item("逐層步驟圖", "照圖層順序排成一列", Editor.saveStages), item("專案檔", "含全部圖層，可再打開", Editor.saveFile)]
    : [item("物件 PNG", "1 格＝1 像素，透明底", () => save(rawCanvas(finalImg(dotsFor(state.scale))), `${state.mode === "draw" ? state.recipe.name : "sprite"}-${dotsFor(state.scale)}dot.png`)),
      ...(state.mode === "draw" ? [item("6 步圖", "六格排成一列", () => save(sheet(PropGen.steps(state.recipe, dotsFor(state.scale), state), 6), `${state.recipe.name}-steps.png`)), item("變體圖集", "12 個變體", () => save(sheet(variants().map((r) => PropGen.draw(r, dotsFor(state.scale))), 6), `${state.recipe.name}-variants.png`))] : [])])
    .concat(item("1080p 畫面", "1920×1080 整張", () => save(sceneCanvas(state.scale), `screen-1920x1080-${state.scale}x.png`))),
  popPlus: () => [item("加參考圖", "照圖的視角、比例、配色畫；也可拖進來或 Ctrl+V", () => $("refFile").click()), item("圖片直接轉成像素", "不經過 AI，逐格忠於原圖", () => $("convFile").click()), item("複製指令", "貼給別的 AI 用", copyPrompt), ...(window.Studio?.menu() || []), tick("有參考圖時，畫完自動比對修正", state.auto, (v) => { state.auto = v; })],
  popTarget: () => [item("做新的", "從頭設計一個素材", () => { state.target = "new"; drawComposer(); $("want").focus(); }, state.target === "new"), item(`改「${state.recipe.name}」`, "只改你說的地方，可回上一版", () => { state.target = "edit"; drawComposer(); $("want").focus(); }, state.target === "edit")],
  popDocs: () => Editor.docItems(), popLayer: () => Editor.layerItems(), popShape: () => Parts.shapeItems(), popPart: () => Parts.partItems(), popBall: () => Balls.menu(),
  popLang: () => I18n.list().map(([code, name]) => item(name, "", () => speak(code), code === I18n.lang)),
};
/** 換介面語言：正在看的如果是範例，換成同一個範例的新語言版。 */
function speak(code) {
  if (ctl) { say(`${who()} 正在畫，等它畫完再改。`, true); return; }
  const to = I18n.use(code); state.recipe = to(state.recipe); state.past = state.past.map(to); state.next = state.next.map(to); $("bLang").firstChild.textContent = I18n.name; render(); drawComposer();
}
/** 選單貼著按鈕開，超出視窗就往內推；下半部的按鈕往上開。 */
function place(pop) {
  const b = [...document.querySelectorAll(`[popovertarget="${pop.id}"]`)].find((x) => x.offsetParent), r = b?.getBoundingClientRect(); if (!r) return; const up = r.top > innerHeight / 2;
  pop.style.maxHeight = `${(up ? r.top : innerHeight - r.bottom) - 20}px`; pop.style.top = up ? "auto" : `${r.bottom + 6}px`; pop.style.bottom = up ? `${innerHeight - r.top + 6}px` : "auto"; pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - parseFloat(getComputedStyle(pop).width) - 8))}px`;
}
/** 綁定所有選單。 */
function initMenus() {
  document.querySelectorAll("[popover]").forEach((p) => {
    p.addEventListener("beforetoggle", (e) => { if (e.newState === "open") { if (MENUS[p.id]) p.replaceChildren(...MENUS[p.id]()); place(p); } }); p.addEventListener("toggle", (e) => { if (e.newState === "open") place(p); });
  });
  $("apply").onclick = () => { try { const t = $("json").value, r = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); PropGen.draw(r, 32); remember(); adopt(r); $("recipeBox").close(); say(`已套用：${state.recipe.name}`); } catch (e) { $("jsonErr").textContent = `配方有問題：${e.message}`; } };
  $("libJson").onclick = () => { $("json").value = formatRecipe(state.recipe); $("jsonErr").textContent = ""; $("recipeBox").showModal(); };
  $("jsonClose").onclick = () => $("recipeBox").close();
}
// #endregion 彈出選單

// #region 手修切換、下載、啟動
/** 進手修：把目前成品拆成圖層帶過去；再按一次回到產生。 */
function setMode(m) {
  const from = state.mode, n = dotsFor(state.scale); if (m === from) return;
  if (m !== "edit") { state.mode = m; say(""); render(); return; }
  const img = from === "conv" ? convert(n) : null; state.mode = "edit"; state.from = from; swapLayout(true);  // 先換版面，畫布才量得到大小
  if (img) Editor.openImage(state.src.name.replace(/[.][^.]*$/, ""), `conv:${state.src.name}:${[n, state.k, state.addOutline, state.clean, state.selout]}`, img); else Editor.openRecipe(state.recipe, n, state.selout);
}
/** 切換手修與產生兩種版面（含上方選單）。 */
function swapLayout(edit) { for (const id of ["shell", "bLib", "bColor", "bMats", "bParts"]) show(id, !edit); for (const id of ["editor", "bDocs"]) show(id, edit); $("bEdit").textContent = edit ? "完成手修" : "手修"; }
let dlApi = null;
/** 下載一個檔案：線上版走 Claude 的下載介面，本機版直接存檔。 */
function saveBlob(data, name) {
  if (window.claude?.use) { if (dlApi) dlApi.save({ filename: name, data }).catch(() => say("沒有存檔。")); else say("這裡不能下載，請用本機版。", true); return; }
  const a = el("a", { download: name, href: URL.createObjectURL(data) }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
/** 下載一張 canvas。 */
const save = (canvas, name) => canvas.toBlob((b) => saveBlob(b, name));
/** 併成單檔時帶進來的配方放進成品庫。同一份檔重開不再放一次；和手邊的同名但內容不同就加編號，不蓋掉使用者改過的。 */
function carry(recipes) {
  const stamp = JSON.stringify(recipes); let last = null; try { last = localStorage.getItem("pixel-matter-carried"); } catch { /* 記不住就每次放 */ }
  if (!recipes.length || last === stamp) return;
  const taken = new Set(library().map((r) => r.name)), named = recipes.map((r) => { let name = r.name, n = 2; while (taken.has(name)) name = `${r.name} ${n++}`; taken.add(name); return { ...r, name }; });
  mine.list = [...named, ...mine.list]; mine.save(); try { localStorage.setItem("pixel-matter-carried", stamp); } catch { /* 同上 */ }
}
/** 啟動；recipes 由 bundle.js 帶入，平常是空的。 */
function init(recipes = []) {
  I18n.start(PROP_RECIPES, PROP_MATERIALS); $("bLang").firstChild.textContent = I18n.name;
  mine.load(); carry(recipes); initMenus(); initComposer(); Editor.init(); Parts.init(); Balls.init(); for (const [id, v] of [["bMats", "mats"], ["bParts", "parts"]]) $(id).onclick = () => { state.view = state.view === v ? "one" : v; render(); }; $("bEdit").onclick = () => setMode(state.mode === "edit" ? state.from || "draw" : "edit");
  let t = 0; addEventListener("resize", () => { clearTimeout(t); t = setTimeout(render, 120); }); Library.init(); $("bLib").addEventListener("click", () => render()); useRecipe(library()[0]);
}
// #endregion 手修切換、下載、啟動
