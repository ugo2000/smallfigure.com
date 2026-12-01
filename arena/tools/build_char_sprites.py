"""Build arena character sprites from smallfigure.com transparent portraits.

Source: assets/img/full/*.png (the site's own original character illustrations).
Output: public/assets/chars/<arena-id>.png + <arena-id>-thumb.png
The ground shadow baked into some portraits is removed via connected-component
analysis so the arena can draw its own dynamic shadow.
"""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'assets' / 'img' / 'full'
DST = Path(__file__).resolve().parents[1] / 'public' / 'assets' / 'chars'
DST.mkdir(parents=True, exist_ok=True)

# arena id -> (source portrait, does the portrait face right by default?)
MAP = {
    'longying': ('lil_sword_t', True),
    'tiesha':   ('lil2_warrior_t', True),
    'baihe':    ('lil2_poet_t', False),
    'zuixian':  ('lil2_drinker_t', True),
    'xiewei':   ('lil2_hunter_t', True),
    'shiseng':  ('lil2_monk_t', True),
}


def strip_ground_shadow(rgba):
    """Keep the figure, drop baked ground shadow, edge noise and watermark specks."""
    a = np.array(rgba.getchannel('A'))
    h = a.shape[0]
    mask = a > 18
    lab, n = ndimage.label(mask)
    if n < 2:
        return rgba
    sizes = ndimage.sum(mask, lab, range(1, n + 1))
    biggest = int(sizes.argmax()) + 1
    remove = np.zeros_like(mask)
    for k in range(1, n + 1):
        if k == biggest:
            continue
        ys, xs = np.where(lab == k)
        bw, bh = xs.max() - xs.min() + 1, ys.max() - ys.min() + 1
        is_shadow = ys.min() > h * 0.84 and bw > bh * 2.2 and sizes[k - 1] < sizes.max() * 0.12
        # specks and stray edge stroke fragments are not part of the figure
        if is_shadow or sizes[k - 1] < 500:
            remove[lab == k] = True
    arr = np.array(rgba)
    arr[remove] = [0, 0, 0, 0]
    arr[a <= 18] = [0, 0, 0, 0]  # kill near-transparent fringe / edge noise
    return Image.fromarray(arr, 'RGBA')


def build(arena_id, source, faces_right):
    im = Image.open(SRC / (source + '.png')).convert('RGBA')
    im = strip_ground_shadow(im)
    bb = im.getchannel('A').getbbox()
    if not bb:
        raise RuntimeError(f'empty alpha: {source}')
    pad = int(max(bb[2] - bb[0], bb[3] - bb[1]) * 0.035)
    box = (max(0, bb[0] - pad), max(0, bb[1] - pad), min(im.width, bb[2] + pad), min(im.height, bb[3] + pad))
    crop = im.crop(box)
    target_h = 620
    ratio = target_h / crop.height
    full = crop.resize((round(crop.width * ratio), target_h), Image.LANCZOS)
    full.save(DST / (arena_id + '.png'), optimize=True)
    thumb_h = 260
    tr = thumb_h / crop.height
    thumb = crop.resize((round(crop.width * tr), thumb_h), Image.LANCZOS)
    thumb.save(DST / (arena_id + '-thumb.png'), optimize=True)
    print(f'{arena_id:9s} <- {source:16s} bbox={box} sprite={full.size} faceRight={faces_right}')


if __name__ == '__main__':
    for cid, (src, fr) in MAP.items():
        build(cid, src, fr)
