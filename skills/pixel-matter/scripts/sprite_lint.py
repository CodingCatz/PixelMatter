"""sprite_lint：像素物件（單一 sprite）的自檢，抓雜點、外框肥角、鋸齒、外框過亮，並報色數與色階。

用法：
  python3 sprite_lint.py <sprite.png> [--out 標註圖.png] [--json 結果.json] [--tol 0]

輸入可以是原始像素 PNG（建議，透明底或單色底），也可以是整數倍放大圖（會自動還原）。
標註圖顏色：紅＝雜點、黃＝外框肥角、青＝鋸齒、洋紅＝外框比內側亮。
結束碼：0 在參考範圍內、1 有項目超出參考範圍（給批次檢查用）。只依賴 numpy 與 Pillow。
"""
import argparse
import colorsys
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

import pixgrid as pg  # noqa: E402

# 參考範圍與門檻：適用長邊 24–63 格的物件，明顯偏髒的才報錯。
BASELINE = {
    "size": (24, 63), "colors": (8, 26), "colors_median": 15,
    "noise_density": {"median": 0.011, "warn": 0.024, "fail": 0.045},  # 雜點 ÷ 物件外框面積
    "fat_corners": {"warn": 1, "fail": 4},                             # 外框 2×2 疊點
    "jaggies": {"max_ref": 6, "fail": 7},                              # 多在曲線收尾
    "ramp_hue_delta_median": 7,
}

# region 單項檢查

def luminance(rgb):
    """感知亮度（0–255）。"""
    return rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114


def find_orphans(lab, fg, lum):
    """八鄰都跟自己不同色的前景像素。比四周都亮的視為刻意高光（不算問題），其餘算雜點。"""
    H, W = lab.shape
    noise, sparkle = [], []
    for y in range(H):
        for x in range(W):
            if not fg[y, x]:
                continue
            nb = [(y + dy, x + dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1)
                  if (dy or dx) and 0 <= y + dy < H and 0 <= x + dx < W and fg[y + dy, x + dx]]
            if len(nb) < 5 or any(lab[p] == lab[y, x] for p in nb):
                continue
            (sparkle if all(lum[y, x] > lum[p] for p in nb) else noise).append((x, y))
    return noise, sparkle


def outline_mask(lab, fg, edge):
    """外框線遮罩：剪影邊上最常見的那個色，且離背景 2 格內（避免把內部深色塊當外框）。"""
    line = lab == np.bincount(lab[edge]).argmax()
    near = ~fg
    for _ in range(2):
        p = np.pad(near, 1)
        near = near | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    return line & fg & near


def find_fat_corners(line):
    """外框線上 2×2 全是外框色的位置（1px 線該轉角時變成一團、或整圈畫成 2px）。"""
    sq = line[:-1, :-1] & line[1:, :-1] & line[:-1, 1:] & line[1:, 1:]
    return [(int(x), int(y)) for y, x in zip(*np.nonzero(sq))]


def _profile_jaggies(prof):
    """單條剪影輪廓（每欄最上緣 y 之類）的鋸齒：單調斜段裡，段長忽長忽短（例 3-1-3）的位置索引。"""
    runs, start = [], 0
    for i in range(1, len(prof) + 1):
        if i == len(prof) or prof[i] != prof[start]:
            runs.append((start, i - start, prof[start])); start = i
    bad = []
    for k in range(1, len(runs) - 1):
        (_, la, va), (sb, lb, vb), (_, lc, vc) = runs[k - 1], runs[k], runs[k + 1]
        monotone = (vb - va) * (vc - vb) > 0 and abs(vb - va) == 1 and abs(vc - vb) == 1
        if monotone and ((la > lb < lc) or (la < lb > lc)) and max(la, lc) - lb != 0 and min(la, lc) >= 2:
            bad.append(sb)
    return bad


def find_jaggies(fg):
    """掃四個方向的剪影輪廓，回傳鋸齒像素座標。"""
    pts = []
    H, W = fg.shape
    cols = [x for x in range(W) if fg[:, x].any()]
    rows = [y for y in range(H) if fg[y].any()]
    top = [int(np.argmax(fg[:, x])) for x in cols]
    bot = [int(H - 1 - np.argmax(fg[::-1, x])) for x in cols]
    lef = [int(np.argmax(fg[y])) for y in rows]
    rig = [int(W - 1 - np.argmax(fg[y, ::-1])) for y in rows]
    pts += [(cols[i], top[i]) for i in _profile_jaggies(top)]
    pts += [(cols[i], bot[i]) for i in _profile_jaggies(bot)]
    pts += [(lef[i], rows[i]) for i in _profile_jaggies(lef)]
    pts += [(rig[i], rows[i]) for i in _profile_jaggies(rig)]
    return sorted(set(pts))


def find_bright_outline(edge, fg, lum):
    """外框像素比它內側相鄰像素還亮（selout 該是「變淡但仍較暗」）；玻璃類刻意亮邊會被列出，自行判斷。"""
    H, W = fg.shape
    out = []
    for y, x in zip(*np.nonzero(edge)):
        inn = [lum[y + dy, x + dx] for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1))
               if 0 <= y + dy < H and 0 <= x + dx < W and fg[y + dy, x + dx] and not edge[y + dy, x + dx]]
        if inn and lum[y, x] > max(inn) + 8:
            out.append((int(x), int(y)))
    return out


def ramp_stats(pal, lab, fg):
    """主材質色階：最暗到最亮的色相差，以及暗部/中間調的飽和度。"""
    ids, ws = np.unique(lab[fg], return_counts=True)
    hs = []
    for c, w in zip(ids, ws):
        h, l, s = colorsys.rgb_to_hls(*(pal[c][:3] / 255.0))
        if s > 0.15 and 0.12 < l < 0.92:
            hs.append((h * 360, l, s, int(w)))
    if len(hs) < 3:
        return None
    dom = max(hs, key=lambda t: t[3])[0]
    fam = sorted([t for t in hs if min(abs(t[0] - dom), 360 - abs(t[0] - dom)) < 45], key=lambda t: t[1])
    if len(fam) < 3:
        return None
    d = ((fam[-1][0] - fam[0][0] + 180) % 360) - 180
    return {"steps": len(fam), "hue_delta": int(round(d)), "sat_dark": round(fam[0][2], 2),
            "sat_mid": round(fam[len(fam) // 2][2], 2)}

# endregion 單項檢查

# region 主流程

def lint(path, tol):
    """跑全部檢查；回傳 (結果 dict, 原始像素圖, 標記清單)。"""
    rgba = pg.load_rgba(path)
    s, ox, oy, _ = pg.detect_grid(rgba)
    nat = pg.to_native(rgba, s, ox, oy)
    pal, lab, cnt = pg.quantize(nat, tol)
    fg = pg.foreground_mask(nat, pal, lab, cnt)
    lum = luminance(nat[..., :3].astype(float))
    edge = pg.edge_mask(fg)
    noise, sparkle = find_orphans(lab, fg, lum)
    fat = find_fat_corners(outline_mask(lab, fg, edge))
    jag = find_jaggies(fg)
    bright = find_bright_outline(edge, fg, lum)
    ys, xs = np.nonzero(fg)
    w, h = (int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)) if len(xs) else (0, 0)
    ncol = len(np.unique(lab[fg]))
    r = {"file": path, "scale": s, "size": [w, h], "colors": int(ncol),
         "noise": noise, "sparkle": len(sparkle), "fat_corners": fat, "jaggies": jag,
         "bright_outline": bright, "ramp": ramp_stats(pal, lab, fg)}
    marks = [(p, (255, 0, 0)) for p in noise] + [(p, (255, 220, 0)) for p in fat] + \
            [(p, (0, 230, 230)) for p in jag] + [(p, (255, 0, 255)) for p in bright]
    return r, nat, marks


def _grade(value, warn, fail):
    """依門檻給符號：✓ 正常、! 注意、✗ 超出參考範圍。"""
    return "✗" if value >= fail else ("!" if value >= warn else "✓")


def _sample(pts):
    """列前 8 個座標當例子。"""
    return "" if not pts else f"  例 {pts[:8]}" + ("" if len(pts) <= 8 else f" …共 {len(pts)} 處")


def report(r):
    """印人看的結果；回傳是否有超出參考範圍的項目。"""
    B = BASELINE
    area = max(1, r["size"][0] * r["size"][1])
    nd = len(r["noise"]) / area
    lines = [
        (_grade(nd, B["noise_density"]["warn"], B["noise_density"]["fail"]),
         f"雜點 {len(r['noise'])} 個，密度 {nd:.1%}（參考值 {B['noise_density']['median']:.1%}、超過 {B['noise_density']['fail']:.1%} 算過髒）", r["noise"]),
        (_grade(len(r["fat_corners"]), B["fat_corners"]["warn"], B["fat_corners"]["fail"]),
         f"外框肥角 {len(r['fat_corners'])} 處（參考最多 1 處）", r["fat_corners"]),
        (_grade(len(r["jaggies"]), B["jaggies"]["max_ref"] + 1, B["jaggies"]["fail"]) if len(r["jaggies"]) < B["jaggies"]["fail"] else "✗",
         f"鋸齒 {len(r['jaggies'])} 處（參考 0–{B['jaggies']['max_ref']}，多在曲線收尾）", r["jaggies"]),
    ]
    print(f"尺寸 {r['size'][0]}x{r['size'][1]}（放大倍率 x{r['scale']}），色數 {r['colors']}"
          f"（參考範圍 {B['colors'][0]}–{B['colors'][1]} 色，常見 {B['colors_median']}）")
    bad = False
    for mark, text, pts in lines:
        bad |= mark == "✗"
        print(f"{mark} {text}{_sample(pts) if mark != '✓' else ''}")
    print(f"· 外框比內側亮 {len(r['bright_outline'])} 處（家具頂邊受光、玻璃亮邊屬正常，只供檢查）")
    print(f"· 刻意高光孤點 {r['sparkle']} 個（最後一步點綴用）")
    if r["colors"] > B["colors"][1] + 6:
        print(f"! 色數 {r['colors']} 遠高於參考上限 {B['colors'][1]}：檢查只差一點點的近色能否合併")
    rp = r["ramp"]
    if rp:
        print(f"· 主材質色階 {rp['steps']} 階，色相差 {rp['hue_delta']}°（參考值 {B['ramp_hue_delta_median']}°），"
              f"暗部飽和 {rp['sat_dark']} / 中間調 {rp['sat_mid']}")
    return bad


def save_marked(nat, marks, out, k=8):
    """輸出 k 倍放大、標上問題點的檢查圖。"""
    big = Image.fromarray(nat).convert("RGBA").resize((nat.shape[1] * k, nat.shape[0] * k), Image.NEAREST)
    px = big.load()
    for (x, y), c in marks:
        for i in range(k):
            for e in (0, k - 1):
                px[x * k + i, y * k + e] = c + (255,)
                px[x * k + e, y * k + i] = c + (255,)
    big.save(out)


def main():
    """命令列入口。"""
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("image")
    ap.add_argument("--out", default=None, help="標註圖輸出路徑（預設 <檔名>_lint.png）")
    ap.add_argument("--json", default=None, help="結果 JSON 輸出路徑")
    ap.add_argument("--tol", type=int, default=0, help="近色合併容差；乾淨 PNG 用 0，JPEG 用 14")
    a = ap.parse_args()
    r, nat, marks = lint(a.image, a.tol)
    bad = report(r)
    out = a.out or os.path.splitext(a.image)[0] + "_lint.png"
    save_marked(nat, marks, out)
    print(f"標註圖：{out}")
    if a.json:
        with open(a.json, "w", encoding="utf-8") as f:
            json.dump(r, f, ensure_ascii=False, indent=1, default=int)
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()

# endregion 主流程
