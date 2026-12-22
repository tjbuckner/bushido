"""
Model-sheet setup shared by compare.py (side-by-side check) and project.py (paint projection): the same
pose, cameras and alignment, so a projection lands exactly where the comparison says it should.

Views are orthographic from the front, the side and the back. The target's side view faces right
with the swords (left hip) in view, so we render his left side and mirror it.
"""
import math
import os

import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
RES = (900, 1200)
ORTHO = 2.1
AIM = Vector((0, 0, 0.95))
VIEWS = {'front': ((0, -5, 0.95), False), 'side': ((5, 0, 0.95), True), 'back': ((0, 5, 0.95), False)}
POSE = dict(stance=0.2, arms=0.6)     # roughly the target's A-pose


def setup(model):
    """Empty the scene, load and pose the model, add light and an orthographic camera."""
    ns = {}
    exec(open(os.path.join(HERE, 'live_preview.py')).read(), ns)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    col = ns['show'](model, repo=REPO, **POSE)
    for o in col.objects:
        if o.name.split('.')[0] == 'weapon':   # model sheets show the swords sheathed
            o.hide_render = True
            o.hide_viewport = True
    sc = bpy.context.scene
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT', 'BLENDER_WORKBENCH'):
        try:
            sc.render.engine = eng
            break
        except TypeError:
            pass
    sc.render.resolution_x, sc.render.resolution_y = RES
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    world = bpy.data.worlds.new('sheet')
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (1, 1, 1, 1)
    bg.inputs[1].default_value = 0.45
    sc.world = world
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.2
    sun.rotation_euler = (math.radians(50), 0, math.radians(-25))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = ORTHO
    sc.collection.objects.link(cam)
    sc.camera = cam
    bpy.context.view_layer.update()
    return col, cam


def aim(cam, name):
    pos, mirror = VIEWS[name]
    cam.location = Vector(pos)
    cam.rotation_euler = (AIM - cam.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.view_layer.update()
    return mirror


def pixels(img):
    w, h = img.size
    return np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)


def render(cam, name, tmp):
    """Render one view over white. Returns (rgba, mask), mirrored for the side view. Rows run bottom-up."""
    mirror = aim(cam, name)
    sc = bpy.context.scene
    sc.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    px = pixels(bpy.data.images.load(tmp, check_existing=False))
    os.remove(tmp)
    a = px[:, :, 3:4]
    px[:, :, :3] = px[:, :, :3] * a + (1 - a)
    px[:, :, 3] = 1
    if mirror:
        px = px[:, ::-1].copy()
    return px, px[:, :, :3].min(axis=2) < 0.97


def load_ref(path):
    px = pixels(bpy.data.images.load(os.path.abspath(path), check_existing=False))
    return px, px[:, :, :3].min(axis=2) < 0.9


def centre_x(mask):
    """Horizontal centre of the torso band (20-45% down the figure), so arms and swords don't skew it."""
    ys = np.nonzero(mask.any(axis=1))[0]
    lo, hi = ys.min(), ys.max()
    h = hi - lo
    band = mask[hi - int(h * 0.45):hi - int(h * 0.2)]
    xs = np.nonzero(band)[1]
    return xs.mean() if len(xs) else mask.shape[1] / 2


def alignment(ours_mask, ref_mask):
    """
    Map from our render's pixels to the target image's pixels: scale by figure height, match the bottom
    edge and the torso centre. Returns f(x, y) -> (rx, ry), all in bottom-up pixel coordinates.
    """
    oy = np.nonzero(ours_mask.any(axis=1))[0]
    ry = np.nonzero(ref_mask.any(axis=1))[0]
    s = (ry.max() - ry.min()) / (oy.max() - oy.min())
    ocx, rcx = centre_x(ours_mask), centre_x(ref_mask)
    o0, r0 = oy.min(), ry.min()
    return lambda x, y: (rcx + (x - ocx) * s, r0 + (y - o0) * s), s


def neck_row(mask):
    """Row (bottom-up) of the neck: the narrowest body row 8-24% down from the top of the figure."""
    ys = np.nonzero(mask.any(axis=1))[0]
    lo, hi = ys.min(), ys.max()
    h = hi - lo
    cx = int(round(centre_x(mask)))
    best, best_w = hi, 1e9
    for y in range(hi - int(h * 0.24), hi - int(h * 0.08)):
        row = mask[y]
        if not row[cx]:
            continue
        l = r = cx
        while l > 0 and row[l - 1]:
            l -= 1
        while r < len(row) - 1 and row[r + 1]:
            r += 1
        if r - l < best_w:
            best, best_w = y, r - l
    return best


def head_alignment(ours, ours_mask, ref, ref_mask, search=30):
    """
    Like alignment(), refined for the head: slide our rendered head (top 14% of the figure) over the
    target and keep the offset where they match best. Black hair, the white headband and skin line up
    even though the faces differ. Small errors in the body-height fit are largest up here.
    """
    to_ref, s = alignment(ours_mask, ref_mask)
    ys = np.nonzero(ours_mask.any(axis=1))[0]
    hi, h = ys.max(), ys.max() - ys.min()
    # Head only (top 14%: crown to chin); lower down the shoulders/collar would pull the fit.
    yy, xx = np.nonzero(ours_mask[hi - int(h * 0.14):hi + 1])
    yy = yy + hi - int(h * 0.14)
    pick = slice(None, None, max(1, len(yy) // 4000))
    yy, xx = yy[pick], xx[pick]
    lum = lambda px: px[..., 0] * 0.3 + px[..., 1] * 0.59 + px[..., 2] * 0.11
    ol = lum(ours[yy, xx, :3])
    rx, ry = to_ref(xx.astype(np.float64), yy.astype(np.float64))
    rl = lum(ref[:, :, :3])
    best, best_err = (0, 0), 1e9
    for dy in range(-search, search + 1):
        for dx in range(-search // 3, search // 3 + 1):
            ix, iy = np.round(rx + dx).astype(int), np.round(ry + dy).astype(int)
            ok = (ix >= 0) & (ix < rl.shape[1]) & (iy >= 0) & (iy < rl.shape[0])
            if ok.mean() < 0.9:
                continue
            err = np.abs(rl[iy[ok], ix[ok]] - ol[ok]).mean()
            if err < best_err:
                best, best_err = (dx, dy), err
    dx, dy = best
    print(f'HEAD offset dx={dx} dy={dy} (target px), error {best_err:.3f}')
    return lambda x, y: (lambda p: (p[0] + dx, p[1] + dy))(to_ref(x, y))


def world_to_render(cam, mirror, p):
    """World point -> (x, y) pixel of our render (bottom-up rows), mirrored like render()."""
    q = cam.matrix_world.inverted() @ p
    k = RES[1] / ORTHO                      # ortho_scale spans the larger (vertical) dimension
    x, y = RES[0] / 2 + q.x * k, RES[1] / 2 + q.y * k
    if mirror:
        x = RES[0] - 1 - x
    return x, y


def crop_scale(px, ink, height):
    ys, xs = np.nonzero(ink)
    px = px[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = px.shape[:2]
    nh, nw = height, max(1, round(w * height / h))
    yi = (np.arange(nh) * h / nh).astype(int)
    xi = (np.arange(nw) * w / nw).astype(int)
    return px[yi][:, xi]
