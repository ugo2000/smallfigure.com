# -*- coding: utf-8 -*-
# 对称装饰纹样 8 张：进阶抠图 + 右下角水印连通块清理 + 量化验收 + 深底拼图
import sys, os, glob
sys.path.insert(0, r"C:\Users\Administrator\.workbuddy\skills\character-art\scripts")
import advanced_cutout as AC
from PIL import Image
import numpy as np
from scipy import ndimage

KEYS = [
    "peacock", "butterfly", "lotus", "owl",
    "vase", "mandala", "fish", "scarab",
]
DIRS = {k: "motifs-" + k for k in KEYS}


def cleanup_watermark(path):
    """清底部角落带孤立水印笔画 + 全局微噪点，不切到主体或设计元素。"""
    im = Image.open(path).convert("RGBA")
    a = np.array(im)
    h, w = a.shape[:2]
    al = a[:, :, 3]
    lab, n = ndimage.label(al > 0, structure=np.ones((3, 3), dtype=int))
    removed = 0
    for idx in range(1, n + 1):
        ys, xs = np.where(lab == idx)
        sz = len(ys)
        if sz == 0:
            continue
        corner_band = (ys.min() > h * 0.90) and (xs.max() < w * 0.30 or xs.min() > w * 0.70)
        if (corner_band and sz < 600) or sz <= 6:
            a[ys, xs, 3] = 0
            removed += sz
    Image.fromarray(a).save(path)
    return removed, n


os.makedirs("processed", exist_ok=True)
CW, CH, COLS = 300, 300, 4
sheet = Image.new("RGB", (CW * COLS, CH * 2), (24, 34, 56))

for i, key in enumerate(KEYS):
    raws = sorted(glob.glob(os.path.join("generated-images", DIRS[key], "*.png")))
    if not raws:
        raise SystemExit("缺少原图目录: " + DIRS[key])
    out = "processed/motif-%s.png" % key
    AC.process(raws[0], out, tol=55, fill_pockets=False)
    removed, ncomp = cleanup_watermark(out)

    al = np.array(Image.open(out).convert("RGBA"))[:, :, 3]
    h, w = al.shape
    opaque = (al > 200).mean() * 100
    corners = [int(al[0, 0]), int(al[0, -1]), int(al[-1, 0]), int(al[-1, -1])]
    bbox = Image.fromarray((al > 10).astype("uint8") * 255).getbbox()
    wm_r = int((al[int(h * .88):, int(w * .68):] > 0).sum())
    wm_l = int((al[int(h * .88):, :int(w * .32)] > 0).sum())
    core = al[h // 2 - 120:h // 2 + 120, w // 2 - 120:w // 2 + 120]
    hole = (core == 0).mean() * 100
    flag = "  <<< 中心疑似误吃" if hole > 40 else ("  <<< 占比偏低" if opaque < 12 else "")
    print("  %-12s opaque=%5.1f%% bbox=%s corners=%s 右下残留=%d 左下残留=%d 中心透明=%4.1f%% 清块=%d%s" % (
        key, opaque, bbox, corners, wm_r, wm_l, hole, removed, flag))

    im = Image.open(out).convert("RGBA").resize((280, 280), Image.LANCZOS)
    bg = Image.new("RGBA", (CW, CH), (24, 34, 56, 255))
    bg.alpha_composite(im, ((CW - 280) // 2, (CH - 280) // 2))
    sheet.paste(bg.convert("RGB"), ((i % COLS) * CW, (i // COLS) * CH))

sheet.save("outputs/_motifs_final_sheet.png")
print("== 拼图 outputs/_motifs_final_sheet.png 已生成 ==")
