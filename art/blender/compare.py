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

# Heads up close: <out>-heads.png, [target | ours] per view, the top of each figure at 3x.
heads = []
for t in tiles:
    top = t[int(H * 0.83):]                               # arrays are bottom-up: the last rows are the top
    cols = np.nonzero((top[:, :, :3].min(axis=2) < 0.9).any(axis=0))[0]
    cx = int(cols.mean()) if len(cols) else t.shape[1] // 2
    hw = int(H * 0.085)
    crop = np.ones((top.shape[0], hw * 2, 4), dtype=np.float32)
    lo, hi = max(cx - hw, 0), min(cx + hw, t.shape[1])
    crop[:, lo - (cx - hw):hi - (cx - hw)] = top[:, lo:hi]
    heads += [np.repeat(np.repeat(crop, 3, 0), 3, 1), np.ones((top.shape[0] * 3, 12, 4), dtype=np.float32)]
p = out_png.replace('.png', '-heads.png')
save(np.concatenate(heads[:-1], axis=1), p)
print('HEADS', p)

# Head close-up of the silhouette overlays (top of each figure at 4x), and for the side view the
# front/back edge of target and ours per row, in cm (figure height taken as sheet.FIG_H metres).
if overlays:
    HEAD = 120
    hz = [np.repeat(np.repeat(o[-HEAD:, 150:450], 4, 0), 4, 1) for o in overlays]
    p = out_png.replace('.png', '-headov.png')
    save(np.concatenate(sum([[o, np.ones((HEAD * 4, 12, 4), np.float32)] for o in hz], [])[:-1], axis=1), p)
    print('HEADOV', p)
    si = list(sheet.VIEWS).index('side') if 'side' in sheet.VIEWS else None
    if si is not None and si < len(overlays):
        o = overlays[si]
        tgt = (np.abs(o[:, :, 0] - 0.9) < 0.01) | (np.abs(o[:, :, 0] - 0.62) < 0.01)
        our = (np.abs(o[:, :, 0] - 0.2) < 0.01) | (np.abs(o[:, :, 0] - 0.62) < 0.01)
        cm = getattr(sheet, 'FIG_H', 1.75) * 100 / H
        print('ROW side (cm from top): target back..front | ours back..front | dfront dback')
        for y in range(0, HEAD, 4):
            a, b = np.nonzero(tgt[H - 1 - y])[0], np.nonzero(our[H - 1 - y])[0]
            if len(a) and len(b):
                print(f'ROW {y * cm:5.1f}  {a.min() * cm:5.1f}..{a.max() * cm:5.1f} | {b.min() * cm:5.1f}..{b.max() * cm:5.1f} | {(b.max() - a.max()) * cm:+5.1f} {(a.min() - b.min()) * cm:+5.1f}')
