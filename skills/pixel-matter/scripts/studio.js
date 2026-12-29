/*
 * studio：PixelMatter 的本機程式。開一個只給本機用的網頁伺服器，打字框背後叫這台電腦已登入的 Claude Code 或 Codex。
 *   node studio.js [--dir 成品資料夾] [--port 4870] [--no-open]
 * 登入與計費方式完全照使用者自己在 Claude Code／Codex 裡的設定，本程式不經手、不改動。
 * 成品存成檔案（預設 ~/PixelMatter）：<名字>.json 配方、<名字>.png 原尺寸、<名字>_x8.png 放大圖、手修/<名字>.pixel.json 手修稿。
 * 自己存的材質球在 材質球/<名字>.json（附球的預覽圖）。刪掉的移到「已刪除」資料夾，不會真的消失。只用 Node 內建模組。
 */
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http"), crypto = require("crypto"), { spawn, spawnSync, execFile } = require("child_process");
const PropGen = require("./propgen.js"), Layers = require("./layers.js");
const NAME = "pixel-matter-studio", WIN = process.platform === "win32", MAX_BODY = 40 << 20, TIMEOUT = 10 * 60 * 1000;

// #region 成品資料夾
/** 一個資料夾就是成品庫；配方用名字認、手修稿用 key 認。 */
function openShelf(root) {
  const KINDS = {
    recipe: { dir: root, ext: ".json", id: (v) => v.name, ok: (v) => Array.isArray(v?.parts), image: (v) => PropGen.draw(v, 48) },
    draft: { dir: path.join(root, "手修"), ext: ".pixel.json", id: (v) => v.key, ok: (v) => Array.isArray(v?.layers) && !!v.key, image: (v) => Layers.flatten(Layers.unpack(v)) },
    material: { dir: path.join(root, "材質球"), ext: ".json", id: (v) => v.name, ok: (v) => typeof v?.name === "string" && /^#[0-9a-f]{6}$/i.test(v.color), image: (v) => PropGen.draw({ materials: { m: v }, parts: [{ shape: "ellipse", at: [50, 50], size: [100, 100], mat: "m" }] }, 48) },
  };
  for (const k of Object.values(KINDS)) fs.mkdirSync(k.dir, { recursive: true });
  /** 檔名只留各系統都能用的字。 */
  const safe = (s) => String(s || "未命名").replace(/[^\p{L}\p{N} _-]+/gu, "_").trim().slice(0, 40) || "未命名";
  /** 畫不出來的配方不進成品庫，免得整頁打不開。 */
  const drawable = (r) => { try { PropGen.draw(r, 24); return true; } catch { return false; } };
  const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
  /** 這一類的全部檔案，新的在前。 */
  function scan(k) {
    return fs.readdirSync(k.dir).filter((f) => f.endsWith(k.ext) && (k.ext !== ".json" || !f.endsWith(".pixel.json"))).map((f) => ({ stem: f.slice(0, -k.ext.length), value: read(path.join(k.dir, f)), at: fs.statSync(path.join(k.dir, f)).mtimeMs }))
      .filter((x) => k.ok(x.value)).sort((a, b) => b.at - a.at);
  }
  const kind = (name) => { if (!Object.hasOwn(KINDS, name)) throw Error("不認得的種類"); return KINDS[name]; };
  const files = (k, stem) => [k.ext, ".png", "_x8.png"].map((e) => path.join(k.dir, stem + e));
  /** 存一件；同一件蓋回原檔，不同件撞檔名就加編號。 */
  function put(name, value) {
    const k = kind(name); if (!k.ok(value) || !k.id(value)) throw Error("內容不完整"); const img = k.image(value), old = scan(k).find((x) => k.id(x.value) === k.id(value)), base = safe(value.name); let stem = old?.stem || base;
    for (let n = 2; !old && files(k, stem).some((f) => fs.existsSync(f)); n++) stem = `${base} ${n}`;
    const [json, one, big] = files(k, stem), tmp = `${json}.tmp`; fs.writeFileSync(tmp, JSON.stringify(value)); fs.renameSync(tmp, json); fs.writeFileSync(one, PropGen.encodePng(img)); fs.writeFileSync(big, PropGen.encodePng(img, 8));
  }
  /** 移到「已刪除」。 */
  function drop(name, id) {
    const k = kind(name), x = scan(k).find((v) => k.id(v.value) === id), bin = path.join(root, "已刪除"); if (!x) return; fs.mkdirSync(bin, { recursive: true });
    for (const f of files(k, x.stem)) if (fs.existsSync(f)) fs.renameSync(f, path.join(bin, `${Date.now()} ${path.basename(f)}`));
  }
  return { root, put, drop, all: () => ({ recipes: scan(KINDS.recipe).filter((x) => drawable(x.value)).map((x) => ({ ...x.value, name: x.value.name || x.stem })), drafts: scan(KINDS.draft).map((x) => x.value), materials: scan(KINDS.material).map((x) => x.value) }) };
}
// #endregion 成品資料夾

// #region 叫本機的 AI
const SYSTEM = "You design pixel art as JSON part recipes. Reply with exactly one JSON object and nothing else. Do not use tools.";
/** 兩種 AI 的差別都在這張表：怎麼看登入、怎麼下指令、怎麼從輸出拿到文字。 */
const ENGINES = {
  claude: { brand: "Claude", title: "Claude Code", status: ["auth", "status"], signedIn: (r) => { try { return JSON.parse(r.out).loggedIn === true; } catch { return false; } },
    args: (_, strong) => ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence", "--effort", strong ? "high" : "medium", "--system-prompt", SYSTEM],
    input: (prompt, images) => JSON.stringify({ type: "user", message: { role: "user", content: [...images.map((data) => ({ type: "image", source: { type: "base64", media_type: mime(data), data } })), { type: "text", text: prompt }] } }) + "\n",
    read: (ev, st) => { if (ev.type === "stream_event" && ev.event?.delta?.type === "text_delta") st.text += ev.event.delta.text; if (ev.type === "result") { st.done = !ev.is_error; if (ev.is_error) st.why = String(ev.result || ev.subtype); else st.text = ev.result || st.text; } } },
  codex: { brand: "Codex", title: "Codex", status: ["login", "status"], signedIn: (r) => r.code === 0,
    args: (pics) => ["exec", ...pics.flatMap((f) => ["-i", f]), "--json", "--ephemeral", "--sandbox", "read-only", "--skip-git-repo-check", "--color", "never"],
    input: (prompt) => `${SYSTEM}\n\n${prompt}`,
    read: (ev, st) => { if (ev.type === "item.completed" && ev.item?.type === "agent_message") st.text = ev.item.text; if (ev.type === "turn.completed") st.done = true; if (ev.type === "error" || ev.type === "turn.failed") st.why = String(ev.message || ev.error?.message || "失敗"); } },
};
const mime = (b64) => (b64.startsWith("/9j/") ? "image/jpeg" : "image/png");
/** 給 AI 的環境：只拿掉「正在 Claude Code 裡」的記號，否則巢狀啟動會被擋；登入與金鑰設定原樣保留。 */
function cleanEnv() { const e = { ...process.env }; delete e.CLAUDECODE; return e; }
/** 找到執行檔的完整路徑；找不到回 null。 */
function locate(cmd) {
  const found = WIN ? String(spawnSync("where", [cmd], { windowsHide: true }).stdout || "").split(/\r?\n/).filter((f) => /[.](exe|cmd)$/i.test(f)) : (process.env.PATH || "").split(":").map((d) => path.join(d, cmd));
  return [...found, path.join(os.homedir(), ".local", "bin", WIN ? `${cmd}.exe` : cmd)].find((f) => fs.existsSync(f)) || null;
}
/** 啟動執行檔；Windows 的 .cmd 只能經 cmd.exe，參數都是本程式自己寫的，逐一加引號。 */
function launch(file, args, cwd) {
  const opt = { cwd, env: cleanEnv(), windowsHide: true }; return /[.]cmd$/i.test(file) ? spawn([file, ...args].map((a) => `"${a}"`).join(" "), { ...opt, shell: true }) : spawn(file, args, opt);
}
/** 連同子行程一起停掉。 */
function stop(child) { if (child.exitCode !== null) return; if (WIN) execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }, () => {}); else child.kill("SIGTERM"); }
/** 查這台有哪些 AI、登入了沒。 */
async function engines() {
  return Promise.all(Object.entries(ENGINES).map(async ([id, e]) => {
    const file = locate(id), base = { id, brand: e.brand, title: e.title, installed: !!file, ready: false }; if (!file) return base;
    const r = await new Promise((ok) => { const c = launch(file, e.status, os.tmpdir()); let out = ""; const t = setTimeout(() => stop(c), 20000); c.stdout.on("data", (d) => { out += d; }); c.on("error", () => ok({ code: -1, out })); c.on("close", (code) => { clearTimeout(t); ok({ code, out }); }); c.stdin.end(); });
    return { ...base, ready: e.signedIn(r) };
  }));
}
/** 把 AI 的錯誤文字歸類成頁面認得的代碼。 */
const reason = (t) => (/sign(ed)? ?in|log(ged)? ?in|auth|401/i.test(t) ? "signed_out" : /limit|quota|429/i.test(t) ? "rate_limited" : "ai_failed");
/** 問一次 AI：onText 收目前為止的全文，回傳最後全文；失敗丟 { code }。signal 中止就停掉子行程。 */
async function ask({ engine, prompt, images = [], strong }, onText, signal) {
  if (!Object.hasOwn(ENGINES, engine)) throw { code: "ai_failed", why: "不認得的 AI" };
  const e = ENGINES[engine], file = locate(engine); if (!file) throw { code: "signed_out", why: `找不到 ${engine}` };
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "pixel-matter-"));
  try {
    const pics = images.map((d, i) => { const f = path.join(work, `ref${i + 1}.${mime(d) === "image/png" ? "png" : "jpg"}`); fs.writeFileSync(f, Buffer.from(d, "base64")); return f; });
    return await new Promise((ok, no) => {
      const child = launch(file, e.args(pics, strong), work), st = { text: "", done: false, why: "" }; let rest = "", err = "", code = "";
      const halt = (c) => { code = c; stop(child); }, onAbort = () => halt("cancelled"), timer = setTimeout(() => halt("timeout"), TIMEOUT);
      const line = (s) => { let ev; try { ev = JSON.parse(s); } catch { return; } const before = st.text; e.read(ev, st); if (st.text !== before) onText(st.text); };
      child.stdout.setEncoding("utf8").on("data", (d) => { const all = (rest + d).split("\n"); rest = all.pop(); all.forEach(line); }); child.stderr.setEncoding("utf8").on("data", (d) => { err = (err + d).slice(-4000); });
      child.stdin.on("error", () => {}); child.on("error", (x) => { err += x.message; }); signal.addEventListener("abort", onAbort); if (signal.aborted) onAbort();
      child.on("close", () => { clearTimeout(timer); signal.removeEventListener("abort", onAbort); if (rest) line(rest); if (code) no({ code }); else if (st.done && st.text) ok(st.text); else { const why = st.why || err.trim() || "沒有回應"; no({ code: reason(why), why }); } });
      child.stdin.end(e.input(prompt, images));
    });
  } finally { fs.rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }, () => {}); }
}
// #endregion 叫本機的 AI

// #region 網頁伺服器
const PAGE = fs.readFileSync(path.join(__dirname, "preview.html"), "utf8"), SCRIPTS = new Set([...PAGE.matchAll(/<script src="([\w.-]+)">/g)].map((m) => m[1]).concat("local.js"));
/** 讀完整個 JSON 要求；太大就拒收。 */
async function body(req) { const parts = []; let n = 0; for await (const c of req) { n += c.length; if (n > MAX_BODY) throw Error("內容太大"); parts.push(c); } return JSON.parse(Buffer.concat(parts).toString("utf8")); }
/** 建伺服器。只認本機網址，資料與 AI 還要帶每次啟動重新產生的通行碼，別的網站叫不動。 */
function createServer(shelf) {
  const token = crypto.randomBytes(24).toString("hex"), page = PAGE.replace("<script>init();</script>", `<script src="local.js"></script>\n<script>Studio.start(${JSON.stringify(token)});</script>`);
  const send = (res, code, type, text) => { res.writeHead(code, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY" }); res.end(text); }, json = (res, v, code = 200) => send(res, code, "application/json", JSON.stringify(v));
  /** 問 AI，邊畫邊回報；頁面斷線就停。 */
  async function answer(req, res) {
    const want = await body(req), stopper = new AbortController(); res.on("close", () => stopper.abort()); res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" });
    const write = (v) => { if (!res.destroyed) res.write(JSON.stringify(v) + "\n"); };
    try { write({ done: await ask(want, (text) => write({ parts: (text.match(/"shape"/g) || []).length }), stopper.signal) }); } catch (e) { if (e.why) console.error(`[${want.engine}] ${e.why}`); write({ error: e.code || "ai_failed" }); if (!e.code) console.error(e); }
    res.end();
  }
  const API = { "GET /data": async (_, res) => json(res, { ...shelf.all(), root: shelf.root }), "GET /engines": async (_, res) => json(res, await engines()), "POST /ask": answer,
    "POST /put": async (req, res) => { const b = await body(req); shelf.put(b.kind, b.value); json(res, { ok: true }); }, "POST /drop": async (req, res) => { const b = await body(req); shelf.drop(b.kind, b.id); json(res, { ok: true }); } };
  const server = http.createServer(async (req, res) => {
    try {
      if (!/^(127[.]0[.]0[.]1|localhost):\d+$/.test(req.headers.host || "")) { send(res, 403, "text/plain", "只給本機用"); return; }
      const url = req.url.split("?")[0], key = `${req.method} ${url}`, file = url.slice(1);
      if (key === "GET /") send(res, 200, "text/html", page); else if (key === "GET /ping") send(res, 200, "text/plain", NAME); else if (req.method === "GET" && SCRIPTS.has(file)) send(res, 200, "text/javascript", fs.readFileSync(path.join(__dirname, file), "utf8"));
      else if (!Object.hasOwn(API, key)) send(res, 404, "text/plain", "沒有這一頁"); else if (req.headers["x-studio"] !== token) send(res, 403, "text/plain", "通行碼不對，重新整理頁面"); else await API[key](req, res);
    } catch (e) { console.error(e.message); if (!res.headersSent) json(res, { error: e.message }, 400); else res.end(); }
  });
  return server;
}
// #endregion 網頁伺服器

// #region 啟動
/** 用獨立視窗開頁面：Windows 用內建的 Edge，其他系統用預設瀏覽器。 */
function openPage(url) {
  const [cmd, args] = WIN ? ["cmd", ["/d", "/c", "start", "", "msedge", `--app=${url}`]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  const c = spawn(cmd, args, { stdio: "ignore", detached: !WIN, windowsHide: true }), fallback = () => console.log(`請用瀏覽器打開 ${url}`); c.on("error", fallback); c.on("exit", (n) => { if (n) fallback(); }); c.unref();
}
/** 命令列入口：埠被自己佔著就直接開那一個，被別人佔著就往後找。 */
function main(argv) {
  const opt = (k, d) => { const i = argv.indexOf(k); return i < 0 ? d : argv[i + 1]; }, show = argv.includes("--no-open") ? () => {} : openPage, first = +opt("--port", 4870), shelf = openShelf(path.resolve(opt("--dir", path.join(os.homedir(), "PixelMatter"))));
  const listen = (port) => {
    const url = `http://127.0.0.1:${port}/`, again = `網址打不開時連點這個檔重開：${path.join(__dirname, WIN ? "studio.cmd" : "studio.command")}`, server = createServer(shelf);
    server.on("error", async (e) => {
      if (e.code !== "EADDRINUSE" || port > first + 20) { console.error(e.message); process.exit(1); }
      const mine = await fetch(`${url}ping`, { signal: AbortSignal.timeout(1500) }).then((r) => r.text()).then((t) => t === NAME).catch(() => false); if (mine) { console.log(`已經開著了：${url}\n${again}`); show(url); } else listen(port + 1);
    });
    server.listen(port, "127.0.0.1", () => { console.log(`PixelMatter：${url}\n成品資料夾：${shelf.root}\n${again}\n關掉這個視窗就結束。`); show(url); });
  };
  listen(first);
}
// #endregion 啟動

module.exports = { openShelf, createServer, ask, reason };
if (require.main === module) main(process.argv.slice(2));
