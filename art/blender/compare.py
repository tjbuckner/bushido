"""
Side-by-side check against a target turnaround (see sheet.py for pose, cameras and alignment). Writes:
  <out.png>          [target | ours] for front, side and back, scaled to the same figure height
  <out>-overlay.png  silhouettes: red = only the target, blue = only ours, grey = both
  <out>.json         body width at each height (fraction of height), target vs ours
Run headless (see scripts/compare.ts):

  blender --background --factory-startup --python art/blender/compare.py -- <model> <refPrefix> <out.png>

<refPrefix> is e.g. reference/musashi/ps1-duelist, expecting -front/-side/-back.png beside it.
"""
import json
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sheet  # noqa: E402

model, ref_prefix, out_png = sys.argv[sys.argv.index('--') + 1:][:3]
out_png = os.path.abspath(out_png)
H = 720   # every view is scaled to this height


def profile(mask, cx, bins=100):
    """Width of the body run through the centre line at each height (top = 0), as a fraction of height."""
    ys = np.nonzero(mask.any(axis=1))[0]
    lo, hi = ys.min(), ys.max()
    h = hi - lo + 1
    out = []
    for b in range(bins):
        row = mask[hi - int((b + 0.5) / bins * h)]
        near = np.nonzero(row)[0]
        if not len(near):
            out.append(0.0)
            continue
        c = int(round(cx))
        if c < 0 or c >= len(row) or not row[c]:
            c = near[np.abs(near - cx).argmin()]
        l, r = c, c
        while l > 0 and row[l - 1]:
            l -= 1
        while r < len(row) - 1 and row[r + 1]:
            r += 1
        out.append(round((r - l + 1) / h, 4))
    return out


def place(mask, cx, width):
    """Crop to the figure's rows, scale to H and centre it in `width` columns."""
    ys = np.nonzero(mask.any(axis=1))[0]
    m = mask[ys.min():ys.max() + 1]
    s = H / m.shape[0]
    yi = (np.arange(H) / s).astype(int)
    xi = ((np.arange(width) - width / 2) / s + cx).astype(int)
    ok = (xi >= 0) & (xi < m.shape[1])
    out = np.zeros((H, width), dtype=bool)
    out[:, ok] = m[yi][:, xi[ok]]
    return out


def save(px, path):
    h, w = px.shape[:2]
    img = bpy.data.images.new(os.path.basename(path), w, h, alpha=False)
    img.pixels[:] = px.ravel()
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()


col, cam = sheet.setup(model)
tmp = os.path.join(os.path.dirname(out_png), '_view.png')
tiles, overlays, profiles = [], [], {}
for name in sheet.VIEWS:
    ours, mo = sheet.render(cam, name, tmp)
    ref_path = f'{ref_prefix}-{name}.png'
    if os.path.exists(ref_path):
        ref, mr = sheet.load_ref(ref_path)
        tiles.append(sheet.crop_scale(ref, mr, H))
        W = 600
        pr, po = place(mr, sheet.centre_x(mr), W), place(mo, sheet.centre_x(mo), W)
        ov = np.ones((H, W, 4), dtype=np.float32)
        ov[pr & po, :3] = 0.62
        ov[pr & ~po, :3] = (0.9, 0.25, 0.2)
        ov[po & ~pr, :3] = (0.2, 0.4, 0.95)
        overlays.append(ov)
        profiles[name] = dict(target=profile(mr, sheet.centre_x(mr)), ours=profile(mo, sheet.centre_x(mo)))
    tiles.append(sheet.crop_scale(ours, mo, H))

gap = np.ones((H, 24, 4), dtype=np.float32)
divider = np.concatenate([gap, gap * [0.6, 0.6, 0.6, 1], gap], axis=1)
row = []
for i, t in enumerate(tiles):
    row += [t, gap if i % 2 == 0 else divider]
pad = lambda a: np.concatenate([np.ones((40, a.shape[1], 4), np.float32), a, np.ones((40, a.shape[1], 4), np.float32)], axis=0)
save(pad(np.concatenate(row[:-1], axis=1)), out_png)
print('COMPARE', out_png)

if overlays:
    p = out_png.replace('.png', '-overlay.png')
    save(np.concatenate(sum([[o, gap] for o in overlays], [])[:-1], axis=1), p)
    print('OVERLAY', p)
    with open(out_png.replace('.png', '.json'), 'w') as fh:
        json.dump(profiles, fh)
