"""
Last step of `npm run models` for one model: turn its atlas into a PS1-style texture and write a
paint-over guide.

  blender --background --factory-startup --python art/blender/finish.py -- <model> [colours]

1. Hand-painted override: if art/textures/<model>.png exists it becomes the texture as-is (paint
   over a copy of the generated PNG, using the guide to see where each part lands).
2. Otherwise the generated atlas is reduced to `colours` per 128 px quadrant (default 16), like PS1
   4-bit textures, where each sub-texture had its own 16-colour palette (CLUT). 0 skips this.
3. logs/uv/<model>-guide.png: the texture at 4x with every part's UV wireframe in its own colour,
   plus <model>-guide.txt naming the colours.
"""
import os
import shutil
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
args = sys.argv[sys.argv.index('--') + 1:]
model = args[0]
colours = int(args[1]) if len(args) > 1 else 16
atlas_path = os.path.join(REPO, 'public', 'models', model + '.png')
override = os.path.join(REPO, 'art', 'textures', model + '.png')
# Costumes that share a head with another model copy that model's finished face corner (top-left
# quarter): e.g. musashi-1 (no headband) would otherwise get the target's headband painted on.
FACE_FROM = {'musashi-1': 'musashi-0'}


def load(path):
    im = bpy.data.images.load(path, check_existing=False)
    w, h = im.size
    return im, np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)


def save(im, px, path):
    im.pixels[:] = px.ravel()
    im.filepath_raw = path
    im.file_format = 'PNG'
    im.save()


def kmeans(rgb, k, iters=12, seed=1):
    """Palette of k colours for an (n, 3) array; returns the quantised array."""
    uniq = np.unique(np.round(rgb * 255).astype(np.int32), axis=0)
    if len(uniq) <= k:
        return rgb
    rng = np.random.default_rng(seed)
    # k-means++ style start: spread the seeds over the colours actually present
    cent = [rgb[rng.integers(len(rgb))]]
    for _ in range(k - 1):
        d = np.min(((rgb[:, None, :] - np.array(cent)[None]) ** 2).sum(-1), axis=1)
        cent.append(rgb[rng.choice(len(rgb), p=d / d.sum())] if d.sum() > 0 else rgb[rng.integers(len(rgb))])
    cent = np.array(cent)
    for _ in range(iters):
        lab = np.argmin(((rgb[:, None, :] - cent[None]) ** 2).sum(-1), axis=1)
        for j in range(k):
            m = lab == j
            if m.any():
                cent[j] = rgb[m].mean(0)
    lab = np.argmin(((rgb[:, None, :] - cent[None]) ** 2).sum(-1), axis=1)
    return cent[lab]


if os.path.exists(override):
    shutil.copyfile(override, atlas_path)
    print(f'TEXTURE {model}: hand-painted override {override}')
im, px = load(atlas_path)
h, w = px.shape[:2]
src = FACE_FROM.get(model)
if src and not os.path.exists(override):
    sim, spx = load(os.path.join(REPO, 'public', 'models', src + '.png'))
    if spx.shape == px.shape:
        px[h // 2:, :w // 2] = spx[h // 2:, :w // 2]          # numpy rows run bottom-up: top-left quarter
        print(f'TEXTURE {model}: face corner from {src}')
    bpy.data.images.remove(sim)
if not os.path.exists(override) and colours > 0:
    q = h // 2
    for y0 in (0, q):
        for x0 in (0, q):
            block = px[y0:y0 + q, x0:x0 + q, :3].reshape(-1, 3)
            px[y0:y0 + q, x0:x0 + q, :3] = kmeans(block, colours).reshape(q, q, 3)
    save(im, px, atlas_path)
    print(f'TEXTURE {model}: {colours} colours per quadrant')

# Paint-over guide: every part's UV wireframe on the texture, scaled up so the lines stay thin.
glb = os.path.join(REPO, 'public', 'models', model + '.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
SCALE = 4
gw, gh = w * SCALE, h * SCALE
guide = np.repeat(np.repeat(px[:, :, :3], SCALE, 0), SCALE, 1) * 0.75 + 0.06
HUES = [(1, .2, .2), (.2, 1, .2), (.3, .5, 1), (1, 1, .2), (1, .3, 1), (.2, 1, 1), (1, .6, .1), (.7, .4, 1),
        (.6, 1, .5), (1, .5, .6), (.5, .8, 1), (1, .85, .5), (.8, .8, .8), (.4, .9, .7), (.9, .6, .3)]
legend = []
meshes = sorted((o for o in bpy.context.scene.objects if o.type == 'MESH' and o.data.uv_layers), key=lambda o: o.name)
for i, ob in enumerate(meshes):
    if ob.name.startswith('weapon'):
        continue
    col = np.array(HUES[i % len(HUES)])
    legend.append(f'{ob.name}: rgb{tuple(round(c, 2) for c in col)}')
    me, uv = ob.data, ob.data.uv_layers.active.data
    for poly in me.polygons:
        pts = [uv[li].uv for li in poly.loop_indices]
        for a, b in zip(pts, pts[1:] + pts[:1]):
            n = int(max(abs(b.x - a.x) * gw, abs(b.y - a.y) * gh)) + 2
            t = np.linspace(0, 1, n)
            xs = np.clip(((a.x + (b.x - a.x) * t) * gw).astype(int), 0, gw - 1)
            ys = np.clip(((a.y + (b.y - a.y) * t) * gh).astype(int), 0, gh - 1)
            guide[ys, xs] = col
os.makedirs(os.path.join(REPO, 'logs', 'uv'), exist_ok=True)
out = os.path.join(REPO, 'logs', 'uv', model + '-guide.png')
gim = bpy.data.images.new('guide', gw, gh)
save(gim, np.dstack([np.clip(guide, 0, 1), np.ones((gh, gw))]).astype(np.float32), out)
open(out[:-4] + '.txt', 'w').write('\n'.join(legend) + '\n')
print(f'GUIDE {model}: {out}')
