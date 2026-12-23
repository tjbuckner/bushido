"""
Head fit against the target turnaround, at the target's own resolution:
  blender --background --factory-startup --python art/blender/headfit.py -- <model> <refPrefix> <out.png>
Writes <out.png>: per view (front, side) [target | ours | silhouettes (red only target, blue only ours)],
the head region at 5x. Prints, for the side view, the target's and our front/back edge per height in
metres in head space (y up from the head bone, z forward), so profile tables can be fitted directly;
and for the front view the half-width per height.
"""
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sheet  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
model, ref_prefix, out_png = args[:3]
BODY = len(args) > 3 and args[3] == 'body'     # whole figure, heights above the floor
out_png = os.path.abspath(out_png)
Z = 2 if BODY else 5

col, cam = sheet.setup(model)
head = next(o for o in bpy.data.objects if o.type == 'MESH' and o.name.split('.')[0].endswith('head'))
hpos = head.matrix_world.translation.copy()
tmp = os.path.join(os.path.dirname(out_png), '_hf.png')
panels = []
for name in ('front', 'side'):
    ours, mo = sheet.render(cam, name, tmp)
    mirror = sheet.VIEWS[name][1]
    ref, mr = sheet.load_ref(f'{ref_prefix}-{name}.png')
    to_ref, s = sheet.alignment(mo, mr)
    # Our render resampled into the target's pixel grid (nearest, via the inverse map).
    H, W = mr.shape
    ry, rx = np.mgrid[0:H, 0:W].astype(np.float64)
    ocx, rcx = sheet.centre_x(mo), sheet.centre_x(mr)
    o0, r0 = np.nonzero(mo.any(axis=1))[0].min(), np.nonzero(mr.any(axis=1))[0].min()
    ox = np.clip(np.round(ocx + (rx - rcx) / s).astype(int), 0, mo.shape[1] - 1)
    oy = np.clip(np.round(o0 + (ry - r0) / s).astype(int), 0, mo.shape[0] - 1)
    ours_r, mo_r = ours[oy, ox], mo[oy, ox]
    # Head bone in target pixels, and metres per target pixel.
    hx, hy = sheet.world_to_render(cam, mirror, hpos)
    hx, hy = to_ref(hx, hy)
    mpp = sheet.ORTHO / sheet.RES[1] / s
    top = np.nonzero(mr.any(axis=1))[0].max()
    y0, y1 = int(hy - 0.20 / mpp), min(top + 6, H)
    x0, x1 = int(hx - 0.22 / mpp), int(hx + 0.22 / mpp)
    if BODY:
        y0, x0, x1 = max(r0 - 4, 0), int(hx - 0.6 / mpp), int(hx + 0.6 / mpp)
    x0, x1 = max(x0, 0), min(x1, W)
    crop = lambda a: a[y0:y1, x0:x1]
    ov = np.ones((y1 - y0, x1 - x0, 4), np.float32)
    a, b = crop(mr), crop(mo_r)
    ov[a & b, :3] = 0.62
    ov[a & ~b, :3] = (0.9, 0.25, 0.2)
    ov[b & ~a, :3] = (0.2, 0.4, 0.95)
    ov[int(hy) - y0, :, :3] = (0.1, 0.7, 0.2)                 # head bone height
    big = lambda img: np.repeat(np.repeat(img, Z, 0), Z, 1)
    gap = np.ones(((y1 - y0) * Z, 10, 4), np.float32)
    panels += [big(crop(ref)), gap, big(crop(ours_r)), gap, big(ov), gap * 0.5 + 0.25]
    if name == 'front':
        # A column down through the (image-left) eye: b = band/white, k = hair/brow/eye dark, s = skin.
        cx = int(round(hx - 0.028 / mpp))
        code = lambda px: 'b' if px[:3].mean() > 0.66 else ('k' if px[:3].mean() < 0.22 else 's')
        rows = range(y1 - 1, y0, -1)
        print('EYECOL target ' + ''.join(code(ref[y, cx]) for y in rows))
        print('EYECOL ours   ' + ''.join(code(ours_r[y, cx]) for y in rows))
    if name == 'side' and os.environ.get('HF_MAP'):
        # ASCII map of the head (k hair/dark, s skin, b pale, . empty), one char per 2 px, front to the right.
        code = lambda px, m: '.' if not m else ('b' if px[:3].mean() > 0.66 else ('k' if px[:3].mean() < 0.2 else 's'))
        for y in range(y1 - 1, y0, -2):
            yy = f'{(y - hy) * mpp:+.3f}'
            print('MAP', yy, 'T', ''.join(code(ref[y, x], mr[y, x]) for x in range(x0, x1, 2)), ' O', ''.join(code(ours_r[y, x], mo_r[y, x]) for x in range(x0, x1, 2)))
        print('MAPX', f'{(x0 - hx) * mpp:+.3f}', 'step', f'{2 * mpp:.4f}')
    print(f'FIT {name}: metres/px {mpp:.4f}, head bone at ({hx:.1f}, {hy:.1f})')
    for y in range(y1 - 1, y0, -10 if BODY else -2):
        t, o = np.nonzero(mr[y, x0:x1])[0], np.nonzero(mo_r[y, x0:x1])[0]
        if not len(t) and not len(o):
            continue
        f = lambda v: f'{(v + x0 - hx) * mpp:+.3f}'
        tl, tr = (f(t.min()), f(t.max())) if len(t) else ('  -   ', '  -   ')
        ol, orr = (f(o.min()), f(o.max())) if len(o) else ('  -   ', '  -   ')
        print(f'FIT {name} y={((y - r0) if BODY else (y - hy)) * mpp:+.3f}  target {tl}..{tr}   ours {ol}..{orr}')

h = max(p.shape[0] for p in panels)
panels = [np.concatenate([p, np.ones((h - p.shape[0], p.shape[1], 4), np.float32)], axis=0) if p.shape[0] < h else p for p in panels]
img = np.concatenate(panels[:-1], axis=1)
im = bpy.data.images.new('hf', img.shape[1], img.shape[0], alpha=False)
im.pixels[:] = img.ravel()
im.filepath_raw = out_png
im.file_format = 'PNG'
im.save()
print('FIT', out_png)
