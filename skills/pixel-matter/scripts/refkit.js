/*
 * refkit：參考圖的命令列工具，給在 AI 對話框裡作畫時用。和編輯器網頁走同一套量測（reference.js）。
 *   node refkit.js measure 參考圖 [更多參考圖] --out 資料夾     量外形，出「左原圖、右座標格」的對照圖
 *   node refkit.js compare 參考圖 配方.json --out 資料夾 [--fit] 和成品疊合比對；--fit 先把寬高比拉回參考圖並寫回配方
 * 讀圖靠 Python 3＋Pillow（和 sprite_lint 相同），所以 PNG、JPG、WebP 都能吃。
 * 結束碼：0 完成且夠像、1 還不夠像要再修、2 參數或檔案有問題。
 */
"use strict";
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const PropGen = require("./propgen.js"), Reference = require("./reference.js");
const SHEET = 640, PAD = 36, GOOD = Reference.GOOD, SMALL = 256;

// #region 讀圖
const READER = "import sys;from PIL import Image,ImageOps;m=ImageOps.exif_transpose(Image.open(sys.argv[1])).convert('RGBA');m.thumbnail((int(sys.argv[2]),)*2);sys.stdout.buffer.write(m.width.to_bytes(4,'big')+m.height.to_bytes(4,'big')+m.tobytes())";
/** 用 Pillow 讀圖，長邊縮到 max 以內，回傳 { w, h, d }。 */
function readImage(file, max) {
  if (!fs.existsSync(file)) throw Error(`找不到檔案：${file}`);
  let why = "";
  for (const py of ["python3", "python", "py"]) {
    const r = spawnSync(py, ["-c", READER, file, String(max)], { maxBuffer: 1 << 26, windowsHide: true });
    if (r.status === 0 && r.stdout.length > 8) return { w: r.stdout.readUInt32BE(0), h: r.stdout.readUInt32BE(4), d: new Uint8ClampedArray(r.stdout.subarray(8)) };
    why = r.error ? why : String(r.stderr).trim().split("\n").pop();
  }
  throw Error(`讀不了 ${file}：${why || "這台沒有 Python 3"}（需要 Python 3＋Pillow）`);
}
/** 讀參考圖並量外形；box 換算成原圖座標，量不到時用整張圖。 */
function readRef(file) {
  const img = readImage(file, 1024), small = readImage(file, SMALL), shape = Reference.measure(small), k = img.w / small.w;
  return { img, shape, box: shape ? shape.box.map((v) => v * k) : [0, 0, img.w, img.h] };
}
// #endregion 讀圖

// #region 畫對照圖
const DIGITS = { 0: "75557", 1: "26227", 2: "71747", 3: "71717", 4: "55711", 5: "74717", 6: "74757", 7: "71111", 8: "75757", 9: "75717" };
/** 白底畫布。 */
const blank = (w, h) => ({ w, h, d: new Uint8ClampedArray(w * h * 4).fill(255) });
/** 把一個顏色依透明度疊到某格。 */
function blend(c, x, y, rgb, a) { if (x < 0 || y < 0 || x >= c.w || y >= c.h) return; const i = (y * c.w + x) * 4; for (let k = 0; k < 3; k++) c.d[i + k] = c.d[i + k] * (1 - a) + rgb[k] * a; }
/** 實心方塊。 */
function fill(c, x, y, w, h, rgb, a = 1) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) blend(c, x + i, y + j, rgb, a); }
/** 寫數字，(cx, cy) 是中心，一格 3 像素。 */
function number(c, text, cx, cy) {
  const z = 3, left = Math.round(cx - (text.length * 4 - 1) * z / 2), top = Math.round(cy - 5 * z / 2);
  [...text].forEach((ch, n) => [...DIGITS[ch]].forEach((bits, y) => { for (let x = 0; x < 3; x++) if (+bits & (4 >> x)) fill(c, left + (n * 4 + x) * z, top + y * z, z, z, [192, 0, 154]); }));
}
/** 取原圖 (x, y) 的顏色；smooth 時四格平均，否則取最近格。 */
function sample(img, x, y, smooth) {
  if (!smooth) { const X = Math.floor(x), Y = Math.floor(y); if (X < 0 || Y < 0 || X >= img.w || Y >= img.h) return null; const i = (Y * img.w + X) * 4; return [...img.d.subarray(i, i + 3), img.d[i + 3] / 255]; }
  const fx = x - 0.5, fy = y - 0.5, X = Math.floor(fx), Y = Math.floor(fy), out = [0, 0, 0, 0];
  for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const p = sample(img, X + i, Y + j, false), w = (i ? fx - X : 1 - fx + X) * (j ? fy - Y : 1 - fy + Y); if (!p) continue;
    for (let k = 0; k < 3; k++) out[k] += p[k] * p[3] * w; out[3] += p[3] * w;
  }
  return out[3] ? [out[0] / out[3], out[1] / out[3], out[2] / out[3], out[3]] : null;
}
/** 把圖貼進 left 起的方格：k 是放大倍率，(ox, oy) 是原圖原點在方格裡的位置。 */
function paste(c, left, img, k, ox, oy, smooth) {
  for (let y = 0; y < SHEET; y++) for (let x = 0; x < SHEET; x++) { const p = sample(img, (x + 0.5 - ox) / k, (y + 0.5 - oy) / k, smooth); if (p) blend(c, left + x, y, p, p[3]); }
}
/** 把圖畫進有 0–100 座標格的方格；box 是物件外接框。 */
function onGrid(c, left, img, box, smooth) {
  const S = SHEET - PAD * 2, k = S / Math.max(box[2] - box[0], box[3] - box[1]);
  paste(c, left, img, k, SHEET / 2 - ((box[0] + box[2]) / 2) * k, SHEET / 2 - ((box[1] + box[3]) / 2) * k, smooth);
  for (let v = 0; v <= 100; v += 10) {
    const p = Math.round(PAD + (v / 100) * S), a = v % 50 ? 0.45 : 0.9;
    fill(c, left + p, PAD, 1, S, [255, 0, 200], a); fill(c, left + PAD, p, S, 1, [255, 0, 200], a); number(c, String(v), left + p, PAD / 2); number(c, String(v), left + PAD / 2, p);
  }
}
/** 左原圖、右座標格。 */
function gridSheet(ref) { const c = blank(SHEET * 2, SHEET); paste(c, 0, ref.img, SHEET / Math.max(ref.img.w, ref.img.h), 0, 0, true); onGrid(c, SHEET, ref.img, ref.box, true); return c; }
/** 左參考圖、右成品，同一把尺。 */
function compareSheet(ref, recipe) { const c = blank(SHEET * 2, SHEET), im = PropGen.draw(recipe, 64); onGrid(c, 0, ref.img, ref.box, true); onGrid(c, SHEET, im, Reference.outcome(im).box, false); return c; }
// #endregion 畫對照圖

// #region 命令
const stem = (f) => path.basename(f).replace(/[.][^.]*$/, "");
/** 存一張圖並回報路徑。 */
function savePng(img, dir, name) { const f = path.join(dir, name); fs.writeFileSync(f, PropGen.encodePng(img)); console.log(`圖：${f}`); }
/** measure：量每張參考圖，印出作畫規則與數字。 */
function measure(files, dir) {
  if (!files.length) throw Error("要給至少一張參考圖。");
  const refs = files.map(readRef); refs.forEach((r, i) => savePng(gridSheet(r), dir, `${stem(files[i])}_grid.png`));
  console.log(`\n${Reference.guide(refs.map((r) => r.shape))}`); return 0;
}
/** compare：比對成品與參考圖，印出重疊率與差異。 */
function compare([file, json], dir, fit) {
  if (!json) throw Error("要給參考圖和配方。");
  const ref = readRef(file); let recipe = JSON.parse(fs.readFileSync(json, "utf8")); PropGen.draw(recipe, 32);
  const near = fit && ref.shape ? PropGen.fitRatio(recipe, ref.shape.size) : recipe;
  if (near !== recipe) { recipe = near; fs.writeFileSync(json, JSON.stringify(recipe, null, 1)); console.log("已把寬高比拉回參考圖，寫回配方。"); }
  savePng(compareSheet(ref, recipe), dir, `${stem(json)}_compare.png`);
  if (!ref.shape) { console.log("背景太花，量不到外形；打開比對圖用看的。"); return 0; }
  const out = Reference.outcome(PropGen.silhouette(recipe, 100)), v = Reference.overlap(ref.shape, out);
  console.log(`外形重疊 ${Math.round(v * 100)}%（目標 ${GOOD * 100}%）\n${Reference.fixTask(Reference.differences(ref.shape, out))}`); return v >= GOOD ? 0 : 1;
}
/** 命令列入口。 */
function cli(argv) {
  const take = (k) => { const i = argv.indexOf(k); return i < 0 ? null : argv.splice(i, 2)[1]; }, flag = (k) => { const i = argv.indexOf(k); return i >= 0 && !!argv.splice(i, 1); };
  try {
    const dir = take("--out") || ".", fit = flag("--fit"), [cmd, ...files] = argv, run = { measure: () => measure(files, dir), compare: () => compare(files, dir, fit) }[cmd];
    if (!run) throw Error("用法：node refkit.js measure 參考圖 --out 資料夾，或 node refkit.js compare 參考圖 配方.json --out 資料夾 [--fit]");
    fs.mkdirSync(dir, { recursive: true }); return run();
  } catch (e) { console.error(e.message); return 2; }
}
// #endregion 命令

module.exports = { readImage, readRef, gridSheet, compareSheet };
if (require.main === module) process.exitCode = cli(process.argv.slice(2));
