"""
Live Blender (MCP or by hand): load a built model in the turnaround pose and stand the target
turnaround images behind it, scaled and aligned the way compare.py / headfit.py align them
(figure height matched, torso centred, feet on the floor). Then front (numpad 1) and side (numpad 3)
ortho views show the model in front of its target (planes 0.6 m behind it); X-ray (Alt+Z) overlays them.

    exec(open(r'<repo>/art/blender/live_refs.py').read()); refs('musashi-0')

Re-running replaces the previous model and reference images; nothing else in the scene is touched.
The reference images stay local (reference/ is git-ignored).
"""
import math
import os

import bpy
import numpy as np
from mathutils import Vector

REPO = r'C:\Users\teeja\Desktop\bushido'
POSE = dict(stance=0.2, arms=0.6)          # sheet.POSE: roughly the target's A-pose


def _mask(img):
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    return px[:, :, :3].min(axis=2) < 0.9    # rows bottom-up


def _centre_x(mask):
    ys = np.nonzero(mask.any(axis=1))[0]
    lo, hi = ys.min(), ys.max()
    band = mask[hi - int((hi - lo) * 0.45):hi - int((hi - lo) * 0.2)]
    return np.nonzero(band)[1].mean()


def refs(model='musashi-0', target='reference/musashi/ps1-duelist', repo=REPO):
    ns = {}
    exec(open(os.path.join(repo, 'art', 'blender', 'live_preview.py')).read(), ns)
    col = ns['show'](model, repo=repo, **POSE)
    bpy.context.view_layer.update()
    body = [o for o in col.objects if o.type == 'MESH' and o.name.split('.')[0] != 'weapon']
    for o in col.objects:
        if o.name.split('.')[0] == 'weapon':
            o.hide_viewport = True
    pts = [o.matrix_world @ Vector(c) for o in body for c in o.bound_box]
    bottom, top = min(p.z for p in pts), max(p.z for p in pts)
    torso = next(o for o in body if o.name.split('.')[0] == 'torso')
    tc = sum((torso.matrix_world @ Vector(c) for c in torso.bound_box), Vector()) / 8

    name = 'refs ' + model
    old = bpy.data.collections.get(name)
    if old:
        for o in list(old.objects):
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.collections.remove(old)
    rc = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(rc)
    for view in ('front', 'side', 'back'):
        path = os.path.join(repo, *f'{target}-{view}.png'.split('/'))
        if not os.path.exists(path):
            continue
        img = bpy.data.images.load(path, check_existing=True)
        m = _mask(img)
        rows = np.nonzero(m.any(axis=1))[0]
        mpp = (top - bottom) / (rows.max() - rows.min())        # metres per target pixel
        w, h = img.size
        cx = _centre_x(m)
        # A textured plane (not an image empty): it shows in renders and previews too.
        me = bpy.data.meshes.new(f'ref {view}')
        W, H = w * mpp, h * mpp
        me.from_pydata([(-W / 2, -H / 2, 0), (W / 2, -H / 2, 0), (W / 2, H / 2, 0), (-W / 2, H / 2, 0)], [], [(0, 1, 2, 3)])
        uv = me.uv_layers.new()
        for i, c in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
            uv.data[i].uv = c
        mat = bpy.data.materials.new(f'ref {view}')
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = img
        tex.interpolation = 'Closest'
        emit = nt.nodes.new('ShaderNodeEmission')
        nt.links.new(tex.outputs['Color'], emit.inputs['Color'])
        out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        nt.links.new(emit.outputs[0], out.inputs['Surface'])
        nt.nodes.remove(bsdf)
        me.materials.append(mat)
        e = bpy.data.objects.new(f'ref {view}', me)
        z = bottom + (h / 2 - rows.min()) * mpp
        off = (w / 2 - cx) * mpp
        if view == 'front':      # seen from -Y: image right = world +x
            e.rotation_euler = (math.radians(90), 0, 0)
            e.location = (tc.x + off, 0.6, z)
        elif view == 'back':     # seen from +Y: image right = world -x
            e.rotation_euler = (math.radians(90), 0, math.radians(180))
            e.location = (tc.x - off, -0.6, z)
        else:                    # seen from +X; the target faces image-right = his forward = world -y
            e.rotation_euler = (math.radians(90), 0, math.radians(-90))   # local x -> world -y
            e.location = (-0.6, tc.y - off, z)
        rc.objects.link(e)
        if view == 'back':     # in front of the model from the front view: shown only on request
            e.hide_set(True)
    print('REFS', model, 'height', round(top - bottom, 3), 'm; views:', [o.name for o in rc.objects])
    return rc
