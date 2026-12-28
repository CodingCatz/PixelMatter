/*
 * bundle：把 PixelMatter 併成一個 HTML 檔，可先放進幾份配方，連點就能編輯，不必安裝任何東西。
 *   node bundle.js [配方.json …] [--out PixelMatter.html]
 * 配方檔可以是單一物件或陣列；沒有名字的用檔名。畫不出來會講明並停下（結束碼 1）。
 */
"use strict";
const fs = require("fs"), path = require("path"), PropGen = require("./propgen.js");
const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8"), safe = (s) => s.replace(/<\/(script)/gi, "<\\/$1");

/** 併檔：每個 script 標籤換成檔案內容；recipes 會在開頁時放進成品庫。 */
function bundle(recipes = []) {
  recipes.forEach((r) => PropGen.draw(r, 32));
  const page = read("preview.html").replace(/<script src="([\w.-]+)"><\/script>/g, (_, f) => `<script>\n${safe(read(f))}</script>`);
  return page.replace("<script>init();</script>", () => `<script>init(${JSON.stringify(recipes).replace(/</g, "\\u003c")});</script>`);
}
/** 讀一個配方檔，補上缺的名字。 */
function load(file) {
  const list = [].concat(JSON.parse(fs.readFileSync(file, "utf8"))), base = path.basename(file, ".json");
  return list.map((r, i) => ({ ...r, name: String(r.name || (i ? `${base} ${i + 1}` : base)).slice(0, 24) }));
}
/** 命令列入口。 */
function main(argv) {
  const at = argv.indexOf("--out"), out = path.resolve(at < 0 ? "PixelMatter.html" : argv[at + 1]), files = argv.filter((_, i) => at < 0 || (i !== at && i !== at + 1));
  const page = bundle(files.flatMap(load)); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, page); console.log(out);
}

module.exports = { bundle, load };
if (require.main === module) try { main(process.argv.slice(2)); } catch (e) { console.error(`併不出來：${e.message}`); process.exit(1); }
