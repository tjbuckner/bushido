"""
Render a built model in every pose from logs/poses/joints.json (written by scripts/poses.ts) and
measure arm clipping. Run via `npm run poses [-- model [poseFilter]]`.

Each part is placed exactly like src/render/puppet.ts `aim()`: origin at the joint, +y along the
bone, +z as close to a hint as possible. Game (x, y, z) -> Blender (-x, -z, y), as lib.to_blender.

Clipping: the fraction of each arm's vertices that lie inside the torso/pelvis body pieces (nearest surface
point's normal faces away from the vertex), and the deepest one in cm. Printed per pose as CLIP.
Sheet: logs/poses/<model>.png, one row per pose: front, the in-game side (his right), 3/4 front.
"""
import json
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
args = sys.argv[sys.argv.index('--') + 1:]
model = args[0]
only = args[1] if len(args) > 1 else ''
G = Matrix(((-1, 0, 0), (0, 0, -1), (0, 1, 0)))     # game -> Blender


def gv(p):
    return G @ Vector((p['x'], p['y'], p['z'])) if isinstance(p, dict) else G @ Vector(p)


def aim_matrix(frm, to, hint=(0, 0, 1)):
    """puppet.ts aim(): columns x, y, z of the bone's rotation, in game space -> Blender matrix."""
    f, t = Vector((frm['x'], frm['y'], frm['z'])), Vector((to['x'], to['y'], to['z']))
    y = (t - f).normalized()
    h = Vector(hint)
    z = h - y * h.dot(y)
    if z.length_squared < 1e-6:
        z = Vector((1, 0, 0)) - y * y.x
    z.normalize()
    x = y.cross(z)
    R = Matrix((x, y, z)).transposed()                 # columns
    M = (G @ R @ G.inverted()).to_4x4()
    M.translation = G @ f
    return M


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(REPO, 'public', 'models', model + '.glb'))
parts = {o.name.split('.')[0]: o for o in bpy.context.scene.objects if o.type == 'MESH'}
for o in parts.values():
    o.parent = None
png = os.path.join(REPO, 'public', 'models', model + '.png')
atlas = bpy.data.images.load(png)
for o in parts.values():
    for s in o.material_slots:
        if s.material and s.material.node_tree:
            for n in s.material.node_tree.nodes:
                if n.type == 'TEX_IMAGE':
                    n.image, n.interpolation = atlas, 'Closest'

scene = bpy.context.scene
for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
    try:
        scene.render.engine = eng
        break
    except TypeError:
        pass
W, H = (300, 400) if not only else (480, 640)
scene.render.resolution_x, scene.render.resolution_y = W, H
scene.render.film_transparent = True
world = bpy.data.worlds.new('w')
scene.world = world
world.use_nodes = True
next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND').inputs[1].default_value = 0.5
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 3.0
sun.rotation_euler = (0.9, 0.2, -0.6)
scene.collection.objects.link(sun)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 2.3
scene.collection.objects.link(cam)
scene.camera = cam
VIEWS = [('front', Vector((0, -6, 1.05))), ('side', Vector((-6, 0, 1.05))), ('3/4', Vector((-4.2, -4.2, 1.05)))]


def render():
    path = os.path.join(REPO, 'logs', 'poses', '_tmp.png')
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(path, check_existing=False)
    px = np.array(im.pixels[:], dtype=np.float32).reshape(H, W, 4)
    bpy.data.images.remove(im)
    rgb = px[:, :, :3] * px[:, :, 3:] + (1 - px[:, :, 3:]) * 0.93
    return rgb[::-1]                              # top-down


def place(j):
    up = {'x': j['hips']['x'], 'y': j['hips']['y'] + 1, 'z': j['hips']['z']}
    hd = j['head']
    head_to = {k: hd[k] + (hd[k] - j['neck'][k]) for k in 'xyz'}
    hand_dir = {k: j['handR'][k] + j['dir'][k] for k in 'xyz'}
    spec = {
        'pelvis': (j['hips'], up), 'torso': (j['hips'], j['neck']), 'head': (hd, head_to),
        'upperArmR': (j['shoulderR'], j['elbowR']), 'foreArmR': (j['elbowR'], j['handR']),
        'upperArmL': (j['shoulderL'], j['elbowL']), 'foreArmL': (j['elbowL'], j['handL']),
        'thighR': (j['hipR'], j['kneeR']), 'shinR': (j['kneeR'], j['footR']),
        'thighL': (j['hipL'], j['kneeL']), 'shinL': (j['kneeL'], j['footL']),
    }
    hints = {'torso': j.get('chest'), 'pelvis': j.get('pelvisFwd')}
    for name, (a, b) in spec.items():
        if name in parts:
            h = hints.get(name)
            parts[name].matrix_world = aim_matrix(a, b, (h['x'], h['y'], h['z']) if h else (0, 0, 1))
    if 'wakizashi' in parts and 'pelvis' in parts:
        parts['wakizashi'].matrix_world = parts['pelvis'].matrix_world.copy()
    if 'weapon' in parts:
        parts['weapon'].matrix_world = aim_matrix(j['handR'], hand_dir, (1, 0, 0))
    for s in 'LR':
        if 'foot' + s in parts:
            M = Matrix.Identity(4)
            M.translation = gv(j['foot' + s])
            parts['foot' + s].matrix_world = M


BODY_MIN = 0.12   # a piece counts as body if it is at least this thick in every direction (m)


def body_pieces(o):
    """
    The polygons of the body itself: pieces of the mesh at least BODY_MIN thick in every direction.
    Accessories (scabbards, hakama ties, crests, collar strips, the sash knot) are part of the torso and
    pelvis meshes, but an arm passing beside a scabbard isn't in the body; with them in, the nearest
    surface was often an accessory's far side and points 30 cm out counted as inside. Pieces are found by
    welded position (the export splits vertices wherever colours or UVs change).
    """
    key = [tuple(round(c, 4) for c in v.co) for v in o.data.vertices]
    parent = list(range(len(key)))
    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    first = {}
    for i, k in enumerate(key):
        j = first.setdefault(k, i)
        if j != i:
            parent[find(i)] = find(j)
    for poly in o.data.polygons:
        vs = list(poly.vertices)
        for v in vs[1:]:
            parent[find(v)] = find(vs[0])
    lo, hi = {}, {}
    for i, v in enumerate(o.data.vertices):
        r = find(i)
        a, b = lo.get(r), hi.get(r)
        lo[r] = Vector(v.co) if a is None else Vector((min(a.x, v.co.x), min(a.y, v.co.y), min(a.z, v.co.z)))
        hi[r] = Vector(v.co) if b is None else Vector((max(b.x, v.co.x), max(b.y, v.co.y), max(b.z, v.co.z)))
    keep = {r for r in lo if min(hi[r] - lo[r]) >= BODY_MIN}
    return [p for p in o.data.polygons if find(p.vertices[0]) in keep]


def body_tree():
    verts, polys = [], []
    for name in ('torso', 'pelvis'):
        o = parts[name]
        off = len(verts)
        verts += [o.matrix_world @ v.co for v in o.data.vertices]
        polys += [[off + i for i in p.vertices] for p in body_pieces(o)]
    return BVHTree.FromPolygons(verts, polys)


def clipping(tree, arm):
    inside, deepest, n = 0, 0.0, 0
    for name in ('upperArm' + arm, 'foreArm' + arm):
        o = parts[name]
        for v in o.data.vertices:
            if name.startswith('upperArm') and v.co.z < 0.1:   # the sleeve root belongs inside the vest
                continue
            p = o.matrix_world @ v.co
            loc, nor, _, dist = tree.find_nearest(p)
            n += 1
            if loc is not None and (p - loc).dot(nor) < 0:
                inside += 1
                deepest = max(deepest, dist)
    return inside / max(n, 1), deepest


def render_pose():
    tiles = []
    for _, pos in VIEWS:
        cam.location = pos
        cam.rotation_euler = (Vector((0, 0, 1.05)) - pos).to_track_quat('-Z', 'Y').to_euler()
        tiles.append(render())
    return np.concatenate(tiles, axis=1)


poses = json.load(open(os.path.join(REPO, 'logs', 'poses', 'joints.json')))
rows = []
scores = []
results = []
for name, j in poses.items():
    if only and only not in name:
        continue
    place(j)
    bpy.context.view_layer.update()
    tree = body_tree()
    (fr, dr), (fl, dl) = clipping(tree, 'R'), clipping(tree, 'L')
    scores.append((fr + fl) / 2)
    results.append((max(fr, fl), name))
    if len(poses) > 40:                       # --all: numbers for every frame, render only the worst later
        continue
    print(f'CLIP {name:24s} R {fr*100:4.0f}% {dr*100:4.1f}cm   L {fl*100:4.0f}% {dl*100:4.1f}cm')
    rows.append(render_pose())


if len(poses) > 40:
    moves = {}
    for score, name in results:
        key = name.rsplit('-', 1)[0]
        moves[key] = max(moves.get(key, 0), score)
    for key, score in moves.items():
        print(f'CLIP worst frame of {key:20s} {score * 100:4.0f}%')
    worst = sorted(results, reverse=True)[:8]
    for score, name in worst:
        print(f'CLIP worst {name:24s} {score * 100:4.0f}%')
        place(poses[name])
        bpy.context.view_layer.update()
        rows.append(render_pose())
print(f'CLIP average {np.mean(scores) * 100:.1f}% of arm vertices inside the body')
sheet = np.concatenate(rows, axis=0)
cols = 4 if len(rows) > 8 else 1                 # long lists wrap into columns of rows
if cols > 1:
    per = -(-len(rows) // cols)
    rows += [np.full_like(rows[0], 0.93)] * (per * cols - len(rows))
    sheet = np.concatenate([np.concatenate(rows[c * per:(c + 1) * per], axis=0) for c in range(cols)], axis=1)
h, w = sheet.shape[:2]
out = bpy.data.images.new('sheet', w, h)
out.pixels[:] = np.dstack([sheet[::-1], np.ones((h, w))]).astype(np.float32).ravel()
path = os.path.join(REPO, 'logs', 'poses', model + (('-' + only) if only else '') + '.png')
out.filepath_raw, out.file_format = path, 'PNG'
out.save()
print(f'SHEET {path}')
