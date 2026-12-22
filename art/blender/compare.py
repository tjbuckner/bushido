"""
Side-by-side check against a target turnaround: renders a built model from the front, side and back
(orthographic, white background, like a model sheet), crops each view to the figure, scales it to the
target's height and writes [target | ours] pairs into one PNG. Run headless (see scripts/compare.ts):

  blender --background --factory-startup --python art/blender/compare.py -- <model> <refPrefix> <out.png>

<refPrefix> is e.g. reference/musashi/ps1-duelist, expecting -front/-side/-back.png beside it.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
model, ref_prefix, out_png = sys.argv[sys.argv.index('--') + 1:][:3]
H = 720   # every view is scaled to this height

exec(open(os.path.join(HERE, 'live_preview.py')).read())

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
col = show(model, repo=REPO, stance=0.22, arms=0.42)
for o in col.objects:
    if o.name.split('.')[0] == 'weapon':   # model sheets show the swords sheathed
        o.hide_render = True

sc = bpy.context.scene
for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT', 'BLENDER_WORKBENCH'):
    try:
        sc.render.engine = eng
        break
    except TypeError:
        pass
sc.render.resolution_x, sc.render.resolution_y = 900, 1200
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
cam.data.ortho_scale = 2.1
sc.collection.objects.link(cam)
sc.camera = cam

# Blender: the character faces -y. The target's side view faces right with the swords (left hip) in
# view, so we render his left side and mirror it.
VIEWS = {'front': ((0, -5, 0.95), False), 'side': ((5, 0, 0.95), True), 'back': ((0, 5, 0.95), False)}


def pixels(img):
    w, h = img.size
    return np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)


def crop_scale(px, ink):
    ys, xs = np.nonzero(ink)
    px = px[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = px.shape[:2]
    nh, nw = H, max(1, round(w * H / h))
    yi = (np.arange(nh) * h / nh).astype(int)
    xi = (np.arange(nw) * w / nw).astype(int)
    return px[yi][:, xi]


tiles = []
tmp = os.path.join(os.path.dirname(os.path.abspath(out_png)), '_view.png')
for name, (pos, mirror) in VIEWS.items():
    cam.location = Vector(pos)
    cam.rotation_euler = (Vector((0, 0, 0.95)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    ours = pixels(bpy.data.images.load(tmp, check_existing=False))
    a = ours[:, :, 3:4]
    ours[:, :, :3] = ours[:, :, :3] * a + (1 - a)                 # over white
    ours[:, :, 3] = 1
    if mirror:
        ours = ours[:, ::-1]
    ours = crop_scale(ours, a[:, :, 0] > 0.05)
    ref_path = os.path.abspath(f'{ref_prefix}-{name}.png')
    if os.path.exists(ref_path):
        ref = pixels(bpy.data.images.load(ref_path, check_existing=False))
        ref = crop_scale(ref, ref[:, :, :3].min(axis=2) < 0.9)
        tiles.append(ref)
    tiles.append(ours)
os.remove(tmp)

gap = np.ones((H, 24, 4), dtype=np.float32)
row = []
for i, t in enumerate(tiles):
    row += [t, gap if i % 2 == 0 else np.concatenate([gap, gap[:, :, :] * [0.6, 0.6, 0.6, 1], gap], axis=1)]
sheet = np.concatenate(row[:-1], axis=1)
pad = np.ones((40, sheet.shape[1], 4), dtype=np.float32)
sheet = np.concatenate([pad, sheet, pad], axis=0)
h, w = sheet.shape[:2]
img = bpy.data.images.new('sheet', w, h, alpha=False)
img.pixels[:] = sheet.ravel()
img.filepath_raw = os.path.abspath(out_png)
img.file_format = 'PNG'
img.save()
print('COMPARE', os.path.abspath(out_png))
