"""
Hand-made parts: edit a character in Blender yourself and have the build use your parts.

    npm run blend -- musashi-0        writes art/blender/custom/musashi-0.blend (refuses to overwrite)

Open that file in Blender. It holds every builder part standing in an A-pose, textured with the game's
atlas, in a collection called "builder (reference)". To make a part your own:

  1. Duplicate it (Shift+D, right-click to drop it in place) and press M -> "custom" to move the copy
     into the "custom" collection. Hide the original if it's in the way.
  2. Edit the copy however you like (edit mode, sculpt, add loops...). Moving, rotating or scaling
     the object moves, turns or scales the part on its bone (the build takes the A-pose back out
     using the "rest" matrix stored on the object).
  3. Keep its name: "head", "torso", "upperArmR"... A part named after a bone REPLACES the builder's.
     A part named "<bone>+<anything>" (e.g. "head+hat") is ADDED to that bone instead. Brand-new
     meshes need the "rest" matrix of the bone they belong to: duplicate any part of that bone and
     delete its geometry to start from scratch, or run fix_rest() from the Python console.
  4. Save, then `npm run models -- musashi`. Only the "custom" collection is read; everything else
     keeps coming from art/blender/characters.py, so builder changes still flow into the other parts.

Vertex colours ("Col") and UVs ("UVMap") come along when you start from a duplicate. The texture is
the same atlas the game loads (public/models/<model>.png); paint it in paint.html.
"""
import os

import bpy
import bmesh
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CUSTOM_DIR = os.path.join(ROOT, 'art', 'blender', 'custom')
CUSTOM_COLLECTION = 'custom'
REST_KEY = 'rest'         # object custom property: the bone's A-pose matrix (16 floats, row major)

# Proportions from src/sim/skeleton.ts (LIMB), as in live_preview.py.
LIMB = dict(torso=0.55, upperArm=0.28, foreArm=0.27, thigh=0.43, shin=0.43, shoulder=0.19, hip=0.11)
C = Matrix(((-1, 0, 0), (0, 0, -1), (0, 1, 0)))   # game (x, y, z) -> Blender (-x, -z, y), as lib.to_blender


def _rot_y_to(d):
    """Game-space rotation taking the bone's +y to direction d. Bones that hang down turn about the
    forward axis (z), so 'forward' stays forward; others take the shortest turn."""
    d = Vector(d).normalized()
    y = Vector((0, 1, 0))
    if d.dot(y) < -0.999:
        return Matrix(((-1, 0, 0), (0, -1, 0), (0, 0, 1)))
    if d.z == 0:   # in the x-y plane (arms, legs): turn about z
        import math
        a = math.atan2(-d.x, d.y)
        return Matrix(((math.cos(a), -math.sin(a), 0), (math.sin(a), math.cos(a), 0), (0, 0, 1)))
    return y.rotation_difference(d).to_matrix()


def rest_pose(arms=0.55, stance=0.06):
    """bone -> 4x4 Blender-space matrix for an A-pose (arms out, feet a little apart)."""
    out = {}

    def put(bone, origin, d=(0, 1, 0)):
        R = C @ _rot_y_to(d) @ C.inverted()
        m = R.to_4x4()
        m.translation = C @ Vector(origin)
        out[bone] = m

    hips = Vector((0, 0.92, 0))
    neck = hips + Vector((0, LIMB['torso'], 0))
    put('pelvis', hips)
    put('wakizashi', hips)
    put('torso', hips)
    put('head', neck + Vector((0, 0.17, 0)))
    for side, s in (('R', 1), ('L', -1)):
        sh = neck + Vector((s * LIMB['shoulder'], -0.07, 0))
        d = Vector((s * arms, -1, 0)).normalized()
        el = sh + d * LIMB['upperArm']
        put('upperArm' + side, sh, d)
        put('foreArm' + side, el, d)
        if side == 'R':
            hand = el + d * LIMB['foreArm']
            put('weapon', hand, (0, -1, 0))   # hanging from the hand, blade down: easy to see from front and side
        hp = hips + Vector((s * LIMB['hip'], -0.04, 0))
        dl = Vector((s * stance, -1, 0)).normalized()
        kn = hp + dl * LIMB['thigh']
        put('thigh' + side, hp, dl)
        put('shin' + side, kn, dl)
        put('foot' + side, kn + dl * LIMB['shin'])
    return out


def _flat(m):
    return [m[r][c] for r in range(4) for c in range(4)]


def _unflat(v):
    return Matrix([v[r * 4:r * 4 + 4] for r in range(4)])


def pose_objects(objs):
    """Stand builder objects (bone-local meshes) on the A-pose and remember each one's rest matrix."""
    rest = rest_pose()
    for o in objs:
        m = rest.get(o.name)
        if m is None:
            continue
        o.matrix_world = m
        o[REST_KEY] = _flat(m)


def fix_rest():
    """Blender console helper: give every object in "custom" without a rest matrix the one of the bone
    its name starts with (so new meshes modelled in place work)."""
    rest = rest_pose()
    col = bpy.data.collections.get(CUSTOM_COLLECTION)
    for o in (col.all_objects if col else []):
        bone = o.name.split('+')[0].split('.')[0]
        if REST_KEY not in o and bone in rest:
            o[REST_KEY] = _flat(rest[bone])
            print('rest set for', o.name)


def custom_path(model):
    return os.path.join(CUSTOM_DIR, model + '.blend')


def apply_overrides(model, objs, material):
    """Swap in hand-made parts from art/blender/custom/<model>.blend's "custom" collection.
    objs: the builder's objects (named after bones). Returns the new object list."""
    path = custom_path(model)
    if not os.path.exists(path):
        return objs
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        dst.collections = [c for c in src.collections if c == CUSTOM_COLLECTION]
    if not dst.collections:
        print(f'CUSTOM {model}: no "{CUSTOM_COLLECTION}" collection, nothing to override')
        return objs
    by = {o.name: o for o in objs}
    # matrix_world is only evaluated for objects in the scene: link the collection while we read it.
    bpy.context.scene.collection.children.link(dst.collections[0])
    bpy.context.view_layer.update()
    custom = [o for o in dst.collections[0].all_objects if o.type == 'MESH']
    replaced, added = [], []
    for o in sorted(custom, key=lambda o: ('+' in o.name, o.name)):   # replacements before additions
        name = o.name.split('.')[0]                # "head.001" (a duplicate) counts as "head"
        bone, plus = (name.split('+', 1) + [None])[:2]
        target = by.get(bone)
        if target is None:
            print(f'CUSTOM {model}: "{o.name}" names no builder part (bones: {", ".join(sorted(by))}); skipped')
            continue
        if REST_KEY not in o:
            print(f'CUSTOM {model}: "{o.name}" has no rest matrix (run fix_rest() in Blender); skipped')
            continue
        to_local = _unflat(o[REST_KEY]).inverted() @ o.matrix_world
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.transform(bm, matrix=to_local, verts=bm.verts)
        if to_local.determinant() < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        if 'Col' not in bm.loops.layers.color:
            col = bm.loops.layers.color.new('Col')
            for f in bm.faces:
                for lp in f.loops:
                    lp[col] = (1, 1, 1, 1)
        if 'UVMap' not in bm.loops.layers.uv:
            bm.loops.layers.uv.new('UVMap')
        if plus is None:
            me = target.data
            bm.to_mesh(me)
            replaced.append(bone)
        else:
            old = bmesh.new()
            old.from_mesh(target.data)
            tmp = bpy.data.meshes.new('tmp')
            bm.to_mesh(tmp)
            old.from_mesh(tmp)                      # appends the new geometry
            old.to_mesh(target.data)
            old.free()
            bpy.data.meshes.remove(tmp)
            added.append(name)
        bm.free()
        me = target.data
        me.materials.clear()
        me.materials.append(material)
        for p in me.polygons:
            p.material_index = 0
        if 'Col' in me.color_attributes:
            me.color_attributes.active_color = me.color_attributes['Col']
            me.color_attributes.render_color_index = me.color_attributes.active_color_index
    for o in custom:
        bpy.data.objects.remove(o, do_unlink=True)
    for c in dst.collections:
        bpy.data.collections.remove(c)
    print(f'CUSTOM {model}: replaced {", ".join(replaced) or "nothing"}; added {", ".join(added) or "nothing"}')
    return objs
