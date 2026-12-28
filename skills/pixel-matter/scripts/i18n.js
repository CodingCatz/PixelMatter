/*
 * i18n：介面語言。程式裡一律寫繁體中文原文，這裡監看頁面，把文字換成目前語言；翻譯表在 lang-*.js，以原文為鍵。
 * 要多一種語言：照 lang-en.js 做一份，在 preview.html 與打包清單各加一行。
 * 句子裡會變的部分寫 {0}、{1}，代進去的字會再查一次表，所以材質名、錯誤訊息也會一起翻。
 */
"use strict";
const I18n = (() => {
  const SOURCE = "zh-Hant-TW", STORE = "pixel-matter-lang", CJK = /[㐀-鿿]/, ATTRS = ["title", "aria-label", "placeholder", "label"];
  const tables = new Map([[SOURCE, { name: "繁體中文", words: {}, rules: [] }]]);
  /** 每個文字節點與元素的原文和上次換上的譯文；換語言時靠原文重翻。 */
  const seen = new WeakMap(), samples = [];
  let lang = SOURCE;

  // #region 查表
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  /** 把帶 {0} 的句子變成比對規則；固定字越多的越先比。 */
  function compile(words) {
    return Object.entries(words).filter(([k]) => k.includes("{0}")).sort(([a], [b]) => b.replace(/\{\d\}/g, "").length - a.replace(/\{\d\}/g, "").length)
      .map(([k, to]) => ({ re: new RegExp(`^${k.split(/\{\d\}/).map(escape).join("([^]+?)")}$`), to }));
  }
  /** 登記一種語言。 */
  function add(code, name, words) { tables.set(code, { name, words, rules: compile(words) }); }
  /** 翻一句；查不到就原樣送回（使用者自己取的名字就是這樣留下來的）。 */
  function tr(text) {
    const { words, rules } = tables.get(lang); if (lang === SOURCE || !CJK.test(text)) return text;
    if (Object.hasOwn(words, text)) return words[text];
    if (text.includes("　")) return text.split("　").map(tr).join("　");
    const mark = text.match(/^([✓!✗] )([^]+)$/); if (mark) return mark[1] + tr(mark[2]);
    for (const { re, to } of rules) { const m = text.match(re); if (m) return to.replace(/\{(\d)\}/g, (_, i) => tr(m[+i + 1])); }
    return text;
  }
  // #endregion 查表

  // #region 換頁面文字
  /** 換一段文字；get 與 set 讀寫它的位置，key 用來分辨同一元素的不同屬性。 */
  function swap(node, key, now, set) {
    const all = seen.get(node) || {}, old = all[key], src = old && now === old.out ? old.src : now, trimmed = src.trim(); if (!trimmed || (!old && !CJK.test(src))) return;
    const out = src.replace(trimmed, () => tr(trimmed)); all[key] = { src, out }; seen.set(node, all); if (out !== now) set(out);
  }
  /** 換一個節點，連同底下所有節點。 */
  function apply(node) {
    if (node.nodeType === 3) { if (!/^(SCRIPT|STYLE|TEXTAREA)$/.test(node.parentNode?.nodeName)) swap(node, "text", node.data, (v) => { node.data = v; }); return; }
    if (node.nodeType !== 1) return;
    for (const a of ATTRS) if (node.hasAttribute(a)) swap(node, a, node.getAttribute(a), (v) => node.setAttribute(a, v));
    node.childNodes.forEach(apply);
  }
  const root = () => document.documentElement;
  /** 開始監看：之後畫面上新增或改掉的文字，都在瀏覽器顯示前換好。 */
  function watch() {
    root().lang = lang; apply(root());
    new MutationObserver((list) => { for (const m of list) if (m.type === "childList") m.addedNodes.forEach(apply); else apply(m.target); })
      .observe(root(), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  // #endregion 換頁面文字

  // #region 範例資料
  /** 翻一份資料裡的所有字串；純中文鍵（材質名）也翻，程式用的英文鍵不動。 */
  const deep = (v) => typeof v === "string" ? tr(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [tr(k), deep(x)])) : v;
  /** 登記一份內建清單，內容原地換成目前語言。 */
  function localize(list) { samples.push({ list, src: structuredClone(list) }); list.splice(0, list.length, ...list.map(deep)); }
  // #endregion 範例資料

  // #region 選語言
  /** 瀏覽器偏好的語言裡，第一個我們有的；都沒有就用英文。 */
  function guess() {
    for (const v of navigator.languages || [navigator.language || ""]) {
      if (/^zh/i.test(v)) return /hans|cn|sg|my/i.test(v) ? "zh-Hans" : SOURCE; const hit = [...tables.keys()].find((k) => k === v.slice(0, 2).toLowerCase()); if (hit) return hit;
    }
    return "en";
  }
  /** 換語言並記住；回傳函式把舊的內建配方對到新的。 */
  function use(code) {
    lang = code; try { localStorage.setItem(STORE, code); } catch { /* 記不住就算了 */ }
    const moved = new Map(); for (const s of samples) { const next = s.src.map(deep); s.list.forEach((v, i) => moved.set(v, next[i])); s.list.splice(0, s.list.length, ...next); }
    root().lang = code; apply(root()); return (v) => moved.get(v) || v;
  }
  /** 開頁：決定語言、翻內建清單、開始監看。 */
  function start(...lists) {
    let saved = null; try { saved = localStorage.getItem(STORE); } catch { /* 讀不到就用瀏覽器的 */ }
    lang = tables.has(saved) ? saved : guess(); lists.forEach(localize); watch();
  }
  // #endregion 選語言

  return { add, tr, use, start, list: () => [...tables].map(([code, t]) => [code, t.name]), get lang() { return lang; }, get name() { return tables.get(lang).name; } };
})();
const tr = I18n.tr;
if (typeof module === "object" && module.exports) module.exports = I18n;
