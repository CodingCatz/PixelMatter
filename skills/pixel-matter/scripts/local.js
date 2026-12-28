/*
 * local：頁面在本機程式（studio.js）裡跑時才載入。把「存檔」接到成品資料夾，把「請 AI 畫」接到這台的 Claude Code 或 Codex。
 * 對 app.js 來說，介面和 claude.ai 上的 window.claude 一樣，所以其他檔不用分兩種寫法。
 */
const Studio = window.Studio = (() => {
  "use strict";
  const KINDS = { "pixel-matter-recipes": ["recipe", (v) => v.name], "pixel-matter-docs": ["draft", (v) => v.key], "pixel-matter-materials": ["material", (v) => v.name] }, saved = {};
  let token = "", engines = [], engine = null, queue = Promise.resolve(), root = "";
  /** 呼叫本機程式。 */
  const call = (url, data, opt = {}) => fetch(url, { method: data ? "POST" : "GET", headers: { "x-studio": token }, body: data && JSON.stringify(data), ...opt });
  const pref = { get() { try { return localStorage.getItem("pixel-matter-engine"); } catch { return null; } }, set(v) { try { localStorage.setItem("pixel-matter-engine", v); } catch { /* 記不住就算了 */ } } };

  // #region 存檔
  /** 一份清單變成 { id: 內容文字 }，用來比對哪幾件有變。 */
  const index = (list, id) => new Map(list.map((v) => [id(v), JSON.stringify(v)]));
  /** 排隊送出，照順序寫檔；失敗講明。 */
  function post(url, data) {
    queue = queue.then(async () => { const r = await call(url, data, { keepalive: JSON.stringify(data).length < 60000 }); if (!r.ok) throw Error((await r.json().catch(() => ({}))).error || `錯誤 ${r.status}`); }).catch((e) => say(`沒存成檔案：${e.message}。本機程式還開著嗎？`, true));
  }
  /** 和 localStorage 同樣的介面；寫入時只送有變的那幾件。 */
  const disk = {
    getItem: (k) => JSON.stringify(saved[k] || []),
    setItem(k, text) {
      const [kind, id] = KINDS[k], old = index(saved[k] || [], id), list = JSON.parse(text), now = index(list, id); saved[k] = list;
      for (const key of old.keys()) if (!now.has(key)) post("/drop", { kind, id: key }); for (const v of [...list].reverse()) if (old.get(id(v)) !== now.get(id(v))) post("/put", { kind, value: v });
    },
  };
  /** 回到視窗時，把別處（例如 AI 對話框）新放進資料夾的配方加進成品庫。 */
  async function refresh() {
    await queue; const data = await call("/data").then((r) => r.json()).catch(() => null), have = new Set(mine.list.map((r) => r.name)), fresh = (data?.recipes || []).filter((r) => !have.has(r.name)); if (!fresh.length || ctl) return;
    mine.list = [...fresh, ...mine.list]; saved["pixel-matter-recipes"] = [...fresh, ...saved["pixel-matter-recipes"]]; if (state.mode !== "edit") Library.draw(); say(`成品資料夾多了 ${fresh.length} 件，已加進成品庫。`);
  }
  // #endregion 存檔

  // #region 請本機 AI
  /** 圖轉 base64；太大的改存 JPEG。 */
  async function encode(blob) {
    if (blob.size > 1 << 20) { const m = await createImageBitmap(blob), c = el("canvas", { width: m.width, height: m.height }); c.getContext("2d").drawImage(m, 0, 0); blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.9)); }
    return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.readAsDataURL(blob); });
  }
  /** 送一次需求，邊畫邊回報零件數，回傳配方物件。 */
  async function json(prompt, { signal, images = [], modelTier, onText }) {
    let res; try { res = await call("/ask", { engine: engine.id, prompt, images: await Promise.all(images.map(encode)), strong: modelTier === "complex" }, { signal }); } catch { throw { code: signal.aborted ? "cancelled" : "offline" }; }
    if (!res.ok) throw { code: "offline" }; const reader = res.body.pipeThrough(new TextDecoderStream()).getReader(); let rest = "", out = null;
    try {
      for (;;) {
        const { value, done } = await reader.read(); if (done) break; const lines = (rest + value).split("\n"); rest = lines.pop();
        for (const m of lines.map((s) => JSON.parse(s))) { if (m.error) throw { code: m.error }; if (m.parts !== undefined) onText({ text: '"shape"'.repeat(m.parts) }); if (m.done) out = m.done; }
      }
    } catch (e) { throw e.code && typeof e.code === "string" ? e : { code: signal.aborted ? "cancelled" : "offline" }; }
    try { return JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)); } catch { throw { code: "invalid_json" }; }
  }
  const api = { json, limits: async () => ({ images: { maxCount: 4 } }), get brand() { return engine.brand; } };
  /** 換一個 AI 來畫。 */
  function use(e) { engine = e; pref.set(e.id); drawComposer(); say(`接下來由 ${e.title} 來畫，用你在這台登入的帳號額度。`); }
  /** ＋選單裡選 AI 的項目。 */
  const menu = () => engines.filter((e) => e.installed).map((e) => item(`用 ${e.title} 畫`, e.ready ? "用這台電腦登入的帳號額度" : `還沒登入：終端機執行 ${e.id}，登入後重新整理`, () => (e.ready ? use(e) : say(`${e.title} 還沒登入。`, true)), engine === e));
  /** 查這台的 AI；都沒有就講明，送出退回複製指令。 */
  async function detect() {
    engines = await call("/engines").then((r) => r.json()).catch(() => []); const ready = engines.filter((e) => e.ready); engine = ready.find((e) => e.id === pref.get()) || ready[0] || null;
    if (engine) say(`由 ${engine.title} 來畫。成品存在 ${root}`); else say("這台沒有已登入的 Claude Code 或 Codex。登入後重新整理；現在送出會改成複製指令。", true); return engine && api;
  }
  // #endregion 請本機 AI

  /** 讀進成品後啟動頁面。 */
  async function start(t) {
    token = t; const data = await call("/data").then((r) => r.json()); root = data.root; saved["pixel-matter-recipes"] = data.recipes; saved["pixel-matter-docs"] = data.drafts; saved["pixel-matter-materials"] = data.materials;
    const found = detect(), files = { save: async ({ filename, data: d }) => { const a = el("a", { download: filename, href: URL.createObjectURL(d) }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } };
    window.claude = { use: async (n) => ({ sample: found, downloads: files })[n] || null }; init(); addEventListener("focus", refresh);
  }
  return { start, disk, menu };
})();
