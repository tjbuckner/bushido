"""
Project a target turnaround's painting onto a built model's texture atlas, the way PS1 artists painted
over projected reference. For every texel of the chosen parts: find its point on the posed model, ask
each view (front / side / back, set up exactly as compare.py) whether it sees that point head-on and
unoccluded, sample the target image there and blend the views by how squarely they face the surface.
Texels no view can see keep their procedural paint. Run headless (scripts/models.ts runs it after a
build when the character has a target):

  blender --background --factory-startup --python art/blender/project.py -- <model> <refPrefix>

Legs share one texture island per side, so they are projected from the left leg (the side view shows
his left). The face takes the front view only. Sleeves keep their hand-painted crests: the arms' pose
never lines up with the drawing well enough to project onto them.
"""
import json
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sheet  # noqa: E402

model, ref_prefix = sys.argv[sys.argv.index('--') + 1:][:2]
atlas_path = os.path.join(sheet.REPO, 'public', 'models', model + '.png')

# Part -> views it takes paint from, and an optional UV window (u0, v0, u1, v1) to restrict it to.
FACE = (0.0, 0.5, 0.5, 1.0)
# Only the face is projected now (2026-12-22): the cloth projections carried the painting's noise and
# baked lighting (the projected left leg was darker than the procedural right), so the builder's clean
# procedural cloth is kept everywhere else.
PARTS = {
    'head': (('front', 'side'), FACE, 0.05),   # wrapped face: front paints the front, the side view the profile
}
MIN_FACING = 0.35
EDGE = 3   # target pixels this close to the background are skipped (the blur mixes white into them)
# Texture islands (paint units, see characters.py): texels inside one that no view could see (inner
# legs, under the arms) are filled from their painted neighbours, never across islands.
ISLANDS = [(64, 64, 64, 64), (64, 16, 48, 16), (64, 48, 64, 16), (64, 32, 32, 16), (96, 32, 32, 16), (64, 0, 48, 16)]


def fill_unseen(rgb, procedural, done, rect, unit):
    """Unseen texels keep the procedural cloth, tinted so its average matches the painted texels'."""
    x, y, w, h = (round(v * unit) for v in rect)
    sub, proc, ok = rgb[y:y + h, x:x + w], procedural[y:y + h, x:x + w], done[y:y + h, x:x + w]
    if not ok.any() or ok.all():
        return
    tint = sub[ok].mean(axis=0) / np.maximum(proc[ok].mean(axis=0), 1e-3)
    sub[~ok] = np.clip(proc[~ok] * tint, 0, 1)


def face_cleanup(rgb, done, procedural, S, feather=10, band=6):
    """
    The projected face, tidied where it meets the rest of the head (pixel rows run bottom-up here):
    - The target's headband edge is painted into the face's top rows (a pale strip under our band):
      the top `band` texels of each column take the colour just below them (forehead, or sideburn hair).
    - The painting ends on the target's shaded jaw side, darker than the plain skin the rest of the head
      is vertex-coloured with, which showed as a dark band where the paint stops. The last texels
      toward the end of the wrap fade into that skin (hair texels, dark, are left alone).
    """
    h = S // 2
    sub, ok, proc = rgb[h:S, 0:h], done[h:S, 0:h], procedural[h:S, 0:h]
    if not ok.any():
        return
    skin = np.median(proc[~ok], axis=0) if (~ok).any() else sub[ok].mean(axis=0)
    lum = sub @ np.array([0.3, 0.59, 0.11])
    unit = S / 128
    for x in range(h):
        rows = np.nonzero(ok[:, x])[0]
        if not len(rows):
            continue
        top = rows.max()
        y = top - round(band * unit)
        if band and y >= 0 and ok[y, x]:
            sub[y + 1:top + 1, x] = sub[y, x]
    for y in range(sub.shape[0]):
        cols = np.nonzero(ok[y])[0]
        if not len(cols):
            continue
        end = cols.max()
        for x in range(max(0, end - round(feather * unit)), end + 1):
            if not ok[y, x] or lum[y, x] < 0.18:
                continue
            t = 1 - (end - x) / (feather * unit)
            t = 0.85 * t * t
            sub[y, x] = sub[y, x] * (1 - t) + skin * t


def masked_blur(img, mask, r):
    """Mean of img over the masked texels in a (2r+1)^2 box around each texel (integral images)."""
    def box(a):
        c = np.pad(a, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
        h, w = a.shape
        y0 = np.clip(np.arange(h) - r, 0, h); y1 = np.clip(np.arange(h) + r + 1, 0, h)
        x0 = np.clip(np.arange(w) - r, 0, w); x1 = np.clip(np.arange(w) + r + 1, 0, w)
        return c[y1][:, x1] - c[y0][:, x1] - c[y1][:, x0] + c[y0][:, x0]
    m = mask.astype(np.float64)
    return box(img * m) / np.maximum(box(m), 1e-6)


def delight(rgb, done, rect, unit, radius=10, strength=0.85, skip_dark=0.0):
    """
    Take the target's lighting out of projected paint: divide each texel by the island's heavily blurred
    brightness around it (so a side lit darker in the drawing comes out even), keeping detail finer than
    the blur (folds, crests, eyes). The game lights the model itself; baked light would darken it twice.
    """
    x, y, w, h = (round(v * unit) for v in rect)
    sub, ok = rgb[y:y + h, x:x + w], done[y:y + h, x:x + w]
    if ok.sum() < 16:
        return
    lum = sub @ np.array([0.3, 0.59, 0.11])
    if skip_dark:
        # Face: dark hair next to the skin would drag the blurred brightness down and blow the forehead
        # and temples out; hair is measured out of the blur and left as painted.
        ok = ok & (lum > skip_dark)
        if ok.sum() < 16:
            return
    low = masked_blur(lum, ok, max(1, round(radius * unit)))
    gain = np.clip((lum[ok].mean() / np.maximum(low, 1e-3)) ** strength, 0.6, 1.8)
    sub[ok] = np.clip(sub[ok] * gain[ok, None], 0, 1)


def line_mask(shape, lines):
    """Pixels within width/2 of any [x1, y1, x2, y2, width] segment (top-down coords) -> bottom-up mask."""
    h, w = shape
    yy, xx = np.mgrid[0:h, 0:w]
    yy = h - 1 - yy                       # our arrays run bottom-up
    out = np.zeros(shape, dtype=bool)
    for x1, y1, x2, y2, wd in lines:
        ax, ay, bx, by = x1, y1, x2, y2
        dx, dy = bx - ax, by - ay
        t = np.clip(((xx - ax) * dx + (yy - ay) * dy) / max(dx * dx + dy * dy, 1e-9), 0, 1)
        d2 = (xx - ax - t * dx) ** 2 + (yy - ay - t * dy) ** 2
        out |= d2 <= (wd / 2) ** 2
    return out


def box_blur(img, r=1):
    """Average each pixel with its neighbours, so a texel samples an area of the painting, not one pixel."""
    out = np.zeros_like(img)
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            out += np.roll(np.roll(img, dy, axis=0), dx, axis=1)
    return out / (2 * r + 1) ** 2


col, cam = sheet.setup(model)
# Optional per-model target data: regions of the drawing to ignore (e.g. sheathed swords we model in 3D).
target_json = os.path.join(sheet.HERE, 'targets', model + '.json')
target = json.load(open(target_json)) if os.path.exists(target_json) else {}
masks = target.get('mask', {})
FACE_BAND = target.get('band', 6)   # rows of the target's headband to paint over (0: no headband)
objs = {o.name.split('.')[0]: o for o in col.objects}
tmp = os.path.join(sheet.REPO, 'logs', '_project_view.png')
os.makedirs(os.path.dirname(tmp), exist_ok=True)

views = {}
for name in sheet.VIEWS:
    ref_path = f'{ref_prefix}-{name}.png'
    if not os.path.exists(ref_path):
        continue
    ours, mo = sheet.render(cam, name, tmp)
    ref, mr = sheet.load_ref(ref_path)
    to_ref, _ = sheet.alignment(mo, mr)
    to_ref_head = sheet.head_alignment(ours, mo, ref, mr)
    mirror = sheet.aim(cam, name)
    toward = (cam.location - sheet.AIM).normalized()
    fg = mr.copy()
    for dy in range(-EDGE, EDGE + 1):
        for dx in range(-EDGE, EDGE + 1):
            fg &= np.roll(np.roll(mr, dy, axis=0), dx, axis=1)
    if name in masks:
        fg &= ~line_mask(mr.shape, masks[name])
    views[name] = dict(inv=cam.matrix_world.inverted(), mirror=mirror, toward=toward, to_ref=to_ref, to_ref_head=to_ref_head,
                       ref=box_blur(ref[:, :, :3]), ref_bg=~fg)
if not views:
    print('PROJECT skipped: no target views at', ref_prefix)
    sys.exit(0)

img = bpy.data.images.load(atlas_path, check_existing=False)
S = img.size[0]
atlas = sheet.pixels(img).copy()
procedural = atlas[:, :, :3].copy()
acc = np.zeros((S, S, 3), dtype=np.float64)
wsum = np.zeros((S, S), dtype=np.float64)
# Face: per texel, the front view's paint and the side view's are kept apart. The wrapped face is
# mirrored and the drawing's profile never lines up exactly with its front, so blending the two puts
# the side view's eye beside the front one (a doubled eye). The side view only fills what the front
# view can't reach (cheek behind the eye, jaw corner, by the ear), unless the target says otherwise.
SIDE_FILL_ONLY = target.get('side_fill_only', False)
acc_side = np.zeros((S, S, 3), dtype=np.float64)
wsum_side = np.zeros((S, S), dtype=np.float64)
deps = bpy.context.evaluated_depsgraph_get()
scene = bpy.context.scene
k = sheet.RES[1] / sheet.ORTHO


def sample(v, p, head=False):
    q = v['inv'] @ p
    x, y = sheet.RES[0] / 2 + q.x * k, sheet.RES[1] / 2 + q.y * k
    if v['mirror']:
        x = sheet.RES[0] - 1 - x
    rx, ry = (v['to_ref_head'] if head else v['to_ref'])(x, y)
    ix, iy = int(round(rx)), int(round(ry))
    ref = v['ref']
    if not (0 <= iy < ref.shape[0] and 0 <= ix < ref.shape[1]) or v['ref_bg'][iy, ix]:
        return None
    return ref[iy, ix]


painted = 0
for part, spec in PARTS.items():
    allowed, window = spec[0], spec[1]
    if part == 'head' and 'head_views' in target:
        allowed = tuple(target['head_views'])   # e.g. front only, when the drawing's profile won't line up with its front
    min_facing = spec[2] if len(spec) > 2 else MIN_FACING
    if part == 'head':
        min_facing = target.get('head_min_facing', min_facing)   # front-only faces stop before the drawing smears
    o = objs.get(part)
    if not o:
        continue
    me = o.data
    uvl = me.uv_layers.active.data
    M = o.matrix_world
    R = M.to_3x3().normalized()
    me.calc_loop_triangles()
    for tri in me.loop_triangles:
        uv = [Vector(uvl[li].uv) for li in tri.loops]
        if window and not all(window[0] <= t.x <= window[2] and window[1] <= t.y <= window[3] for t in uv):
            continue
        a, b, c = (t * S for t in uv)
        area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)
        if abs(area) < 0.5:          # degenerate (caps and plain-colour faces share one texel)
            continue
        P = [M @ me.vertices[vi].co for vi in tri.vertices]
        # The wrapped face texture is mirrored: both halves of the head share texels. Paint it from his
        # left half only (the half the side view shows), so the two halves of the drawing never blur.
        if part == 'head' and sum(p.x for p in P) / 3 < -0.004:
            continue
        n = (R @ tri.normal).normalized()
        facing = {name: n.dot(v['toward']) for name, v in views.items() if name in allowed}
        facing = {name: f for name, f in facing.items() if f > min_facing}
        if SIDE_FILL_ONLY and part == 'head' and facing.get('front', 1) < 0.4:
            facing.pop('front', None)      # past ~66 deg the front view smears: leave those texels to the side view
        if not facing:
            continue
        x0, x1 = int(max(0, min(a.x, b.x, c.x) - 1)), int(min(S - 1, max(a.x, b.x, c.x) + 1))
        y0, y1 = int(max(0, min(a.y, b.y, c.y) - 1)), int(min(S - 1, max(a.y, b.y, c.y) + 1))
        for ty in range(y0, y1 + 1):
            for tx in range(x0, x1 + 1):
                px, py = tx + 0.5, ty + 0.5
                w0 = ((b.x - px) * (c.y - py) - (c.x - px) * (b.y - py)) / area
                w1 = ((c.x - px) * (a.y - py) - (a.x - px) * (c.y - py)) / area
                w2 = 1 - w0 - w1
                if min(w0, w1, w2) < -0.08:      # a little past the edge, so seams get paint too
                    continue
                p = P[0] * w0 + P[1] * w1 + P[2] * w2
                for name, f in facing.items():
                    v = views[name]
                    hit = scene.ray_cast(deps, p + v['toward'] * 0.004 + n * 0.002, v['toward'], distance=20)[0]
                    if hit:
                        continue
                    col_ = sample(v, p, head=part == 'head')
                    if col_ is None:
                        continue
                    w = f ** 6 if part == 'head' else f * f      # head: the squarest view wins
                    if SIDE_FILL_ONLY and part == 'head' and name == 'side':
                        acc_side[ty, tx] += col_ * w
                        wsum_side[ty, tx] += w
                        painted += 1
                        continue
                    acc[ty, tx] += col_ * w
                    wsum[ty, tx] += w
                    painted += 1

if SIDE_FILL_ONLY:
    fill = (wsum <= 0) & (wsum_side > 0)
    acc[fill], wsum[fill] = acc_side[fill], wsum_side[fill]
done = wsum > 0
if target.get('keep_hair'):
    # The builder painted the scalp (characters.ronin_scalp): its hair texels stay, so the hairline is the
    # fitted one, not wherever the drawing's forehead lands on our head.
    done &= ~((procedural @ np.array([0.3, 0.59, 0.11])) < 0.12)
atlas[done, :3] = (acc[done] / wsum[done, None]).astype(np.float32)
rgb = atlas[:, :, :3]
for i, rect in enumerate(ISLANDS):
    delight(rgb, done, rect, S / 128, radius=8 if i == 0 else 10, strength=0.6 if i == 0 else 0.85, skip_dark=0.2 if i == 0 else 0.0)   # [0] = face: keep some modelling
    fill_unseen(rgb, procedural, done, rect, S / 128)
face_cleanup(rgb, done, procedural, S, band=FACE_BAND)
atlas[:, :, :3] = rgb
img.pixels[:] = atlas.ravel()
img.filepath_raw = atlas_path
img.file_format = 'PNG'
img.save()
print(f'PROJECT {model}: {int(done.sum())} texels from {painted} samples -> {atlas_path}')
