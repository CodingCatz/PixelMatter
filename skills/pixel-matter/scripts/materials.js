/*
 * materials：內建材質球。每一顆＝顏色＋模板（kind）＋細調參數，參數的意思見 propgen.js 的 PARAMS。
 * 套用是整份複製進配方，之後各改各的。瀏覽器與 Node 共用。
 */
(function (root, factory) {
  const list = factory();
  if (typeof module === "object" && module.exports) module.exports = list;
  else root.PROP_MATERIALS = list;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  return [
    // #region 金屬
    { name: "黃金", color: "#e0a02c", kind: "metal", light: 0.8, tint: "#8a3b1e", tintAmt: 0.45, band: 1, spark: 3, sparkTint: 0 },
    { name: "白銀", color: "#b4bccb", kind: "metal", tint: "#4a5a9a", tintAmt: 0.35, light: 0.75, band: 1, spark: 3, sparkTint: 0 },
    { name: "紅銅", color: "#c0693c", kind: "metal", light: 0.8, band: 1, bounce: 1.5, bounceColor: "#4f9c86" },
    { name: "黑鐵", color: "#5a5f6b", kind: "metal", light: 0.6, lit: 0.7, texture: "speckle", texAmt: 0.25 },
    { name: "鏽鐵", color: "#8c5a3e", kind: "metal", light: 0.4, spark: 0, texture: "dots", texAmt: 0.45, texTone: -1 },
    // #endregion 金屬
    // #region 石與土
    { name: "紅磚牆", color: "#b0573f", kind: "stone", depth: 0.7, texture: "brick", texSize: 2, texTone: -2 },
    { name: "石磚牆", color: "#8f949c", kind: "stone", texture: "brick", texSize: 3, texTone: -2, tint: "#46508a", tintAmt: 0.25 },
    { name: "粗岩", color: "#8a8378", kind: "stone", depth: 1.2, shadow: 1.2, texture: "speckle", texAmt: 0.5 },
    { name: "大理石", color: "#e4e2df", kind: "ceramic", tint: "#6b78b0", tintAmt: 0.4, texture: "grain", texAmt: 0.15 },
    { name: "岩漿", color: "#e8562a", kind: "glow", litTint: "#ffd84a", litTintAmt: 0.8, texture: "dots", texAmt: 0.4, texSize: 2, texTone: -2 },
    // #endregion 石與土
    // #region 木與植物
    { name: "橡木", color: "#a9713f", kind: "wood", texture: "grain", texAmt: 0.4 },
    { name: "烤漆深木", color: "#6e3f2a", kind: "wood", light: 1.6, spark: 2, texture: "grain", texAmt: 0.25 },
    { name: "竹編", color: "#cfa75a", kind: "wood", texture: "weave", texSize: 2 },
    { name: "苔蘚", color: "#6c9440", kind: "leaf", texture: "dots", texAmt: 0.6, texTone: 1, dither: 0.5, tint: "#1f5a5a", tintAmt: 0.4 },
    // #endregion 木與植物
    // #region 布與皮
    { name: "丹寧", color: "#4a6a9c", kind: "cloth", texture: "hatch", texTone: 1 },
    { name: "針織", color: "#d8735e", kind: "cloth", texture: "weave", texTone: -1 },
    { name: "絲絨", color: "#8a2a52", kind: "cloth", depth: 1.5, shadow: 1.4, light: 1.8, lit: 0.5, dither: 0.75 },
    { name: "絲綢", color: "#c9a2d8", kind: "cloth", light: 2, lit: 1.4, tint: "#5a48a8", tintAmt: 0.5, spark: 2 },
    { name: "格紋布", color: "#d9d2bf", kind: "cloth", texture: "check", texTone: -2 },
    { name: "舊皮革", color: "#8b5a35", kind: "leather", texture: "speckle", texAmt: 0.35, tint: "#4a1f2e", tintAmt: 0.4 },
    // #endregion 布與皮
    // #region 生物
    { name: "龍鱗", color: "#3f8f5c", kind: "leather", texture: "scales", texTone: -2, spark: 1, bounce: 1.5, bounceColor: "#8a5ac0" },
    { name: "魚鱗", color: "#e8854a", kind: "leather", texture: "scales", texTone: 1, spark: 2 },
    { name: "骨頭", color: "#e6dcc0", kind: "paper", tint: "#8a5a48", tintAmt: 0.4, texture: "speckle", texAmt: 0.15 },
    // #endregion 生物
    // #region 透明與發光
    { name: "紅寶石", color: "#c8264a", kind: "gem", spark: 3, bounce: 2.5, bounceColor: "#ff8a6a" },
    { name: "冰", color: "#8fd0ea", kind: "gem", tint: "#4a5ac8", tintAmt: 0.5, spark: 2, edge: "lit" },
    { name: "史萊姆", color: "#6cc05a", kind: "liquid", tint: "#1f7a78", tintAmt: 0.5, spark: 2, bounce: 3, bounceColor: "#c8f08a", edge: "self" },
    { name: "霓虹", color: "#e24ab8", kind: "glow", litTint: "#fff0ff", litTintAmt: 0.6, tint: "#6a3af0", tintAmt: 0.7 },
    // #endregion 透明與發光
    // #region 畫風
    { name: "平塗", color: "#5a9ad8", kind: "soft", steps: 1, spark: 0 },
    { name: "賽璐璐", color: "#e8a08a", kind: "soft", steps: 2, tint: "#7a4aa0", tintAmt: 0.35 },
    { name: "復古網點", color: "#7a9c4a", kind: "soft", steps: 4, dither: 1 },
    // #endregion 畫風
  ];
});
