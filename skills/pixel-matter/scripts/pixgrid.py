"""pixgrid：像素圖的共用底層（放大倍率偵測、還原原始像素、合併近色、連通區塊）。

sprite_lint.py 靠這支；只依賴 numpy 與 Pillow。
網路上的像素圖多半是「整數倍放大＋JPEG 壓縮」，所以這裡先找出格子，再取每格中心的中位數色，
把 JPEG 雜訊壓掉，還原成 1 格＝1 像素的原圖。
"""
from collections import deque

import numpy as np
from PIL import Image

# region 讀圖與還原原始像素

def load_rgba(path):
    """讀圖成 uint8 RGBA 陣列（無 alpha 的圖補 255）。"""
    return np.array(Image.open(path).convert("RGBA"))


def detect_grid(rgb, min_scale=1, max_scale=64):
    """偵測整數放大倍率與格子起點；回傳 (scale, offset_x, offset_y, confidence)。

    做法：取相鄰欄的色差總量當「邊緣強度」，找一組 (倍率, 起點) 讓邊緣最集中在格線上。
    confidence 是「落在格線上的邊緣佔比」減掉亂數基準，> 0.3 才算可信。
    """
    a = rgb[..., :3].astype(np.int16)
    col = np.abs(np.diff(a, axis=1)).sum(2).sum(0).astype(float)
    row = np.abs(np.diff(a, axis=0)).sum(2).sum(1).astype(float)
    if col.sum() == 0:
        return 1, 0, 0, 0.0
    best = (-1.0, 1, 0)
    for s in range(max(2, min_scale), max_scale + 1):
        for off in range(s):
            v = col[off::s].sum() / col.sum() - 1.0 / s
            if v > best[0]:
                best = (v, s, off)
    conf, s, ox = best
    if conf < 0.3:
        return 1, 0, 0, round(float(conf), 3)
    oy = max(range(s), key=lambda o: row[o::s].sum())
    return int(s), int((ox + 1) % s), int((oy + 1) % s), round(float(conf), 3)


def to_native(rgba, scale, ox, oy):
    """依格子取每格中心 3×3 中位數色，還原成原始解析度（scale=1 時原樣回傳）。"""
    if scale <= 1:
        return rgba.copy()
    H, W = rgba.shape[:2]
    ys = np.arange(oy + scale // 2, H, scale)
    xs = np.arange(ox + scale // 2, W, scale)
    out = np.zeros((len(ys), len(xs), 4), np.uint8)
    r = 1 if scale >= 3 else 0
    for i, y in enumerate(ys):
        band = rgba[max(0, y - r):y + r + 1]
        for j, x in enumerate(xs):
            out[i, j] = np.median(band[:, max(0, x - r):x + r + 1].reshape(-1, 4), 0)
    return out

# endregion 讀圖與還原原始像素

# region 近色合併與背景

def quantize(native, tol=14):
    """把差距 ≤ tol（各通道最大差）的顏色併成同一色；回傳 (palette[N,4], labels[H,W], counts[N])。

    JPEG 來源用 14 左右；乾淨 PNG 用 0 就是精確色數。
    """
    flat = native.reshape(-1, 4).astype(int)
    pal, cnt = [], []
    lab = np.zeros(len(flat), int)
    cache = {}
    for k, c in enumerate(flat):
        key = tuple(c)
        if key in cache:
            lab[k] = cache[key]; cnt[cache[key]] += 1; continue
        for pi, p in enumerate(pal):
            if np.abs(p - c).max() <= tol:
                break
        else:
            pal.append(c.copy()); cnt.append(0); pi = len(pal) - 1
        cache[key] = pi; lab[k] = pi; cnt[pi] += 1
    return np.array(pal), lab.reshape(native.shape[:2]), np.array(cnt)


def foreground_mask(native, pal, lab, cnt):
    """前景遮罩：有透明就用 alpha，否則把「圖框四邊最常見的色」當背景（物件塞滿畫面時，最多的色不一定是背景）。"""
    if (native[..., 3] < 128).any():
        return native[..., 3] >= 128
    border = np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])
    return lab != int(np.bincount(border).argmax())

# endregion 近色合併與背景

# region 連通區塊與幾何

def components(mask, gap=1):
    """回傳前景連通區塊的外框清單 [(y0, x0, y1, x1)]；gap 允許相隔幾格仍算同一塊。"""
    H, W = mask.shape
    seen = np.zeros_like(mask, bool)
    boxes = []
    for sy, sx in zip(*np.nonzero(mask)):
        if seen[sy, sx]:
            continue
        q = deque([(sy, sx)]); seen[sy, sx] = True
        y0 = y1 = sy; x0 = x1 = sx; n = 0
        while q:
            y, x = q.popleft(); n += 1
            y0, y1, x0, x1 = min(y0, y), max(y1, y), min(x0, x), max(x1, x)
            for dy in range(-gap, gap + 1):
                for dx in range(-gap, gap + 1):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < H and 0 <= nx < W and mask[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True; q.append((ny, nx))
        boxes.append((int(y0), int(x0), int(y1) + 1, int(x1) + 1, n))
    return boxes


def reading_order(boxes):
    """把區塊排成閱讀順序：先依列分組（中心高差 < 半個中位高度），列內由左到右。"""
    if not boxes:
        return []
    mh = float(np.median([b[2] - b[0] for b in boxes]))
    cy = lambda b: (b[0] + b[2]) / 2
    srt = sorted(boxes, key=cy)
    rows, cur = [], [srt[0]]
    for b in srt[1:]:
        if abs(cy(b) - cy(cur[-1])) < mh / 2:
            cur.append(b)
        else:
            rows.append(cur); cur = [b]
    rows.append(cur)
    return [b for r in rows for b in sorted(r, key=lambda q: q[1])]


def edge_mask(mask):
    """前景中貼著背景（4 鄰）的那圈像素＝剪影外框位置。"""
    p = np.pad(mask, 1)
    inner = p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
    return mask & ~inner

# endregion 連通區塊與幾何
