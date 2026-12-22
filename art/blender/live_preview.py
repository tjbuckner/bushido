"""
Load a built character into an open Blender (e.g. via the Blender MCP) and stand it on a rest pose,
so a live session shows exactly what the game will load. Re-running replaces the previous load.

    exec(open(r'<repo>/art/blender/live_preview.py').read()); show('musashi-0')

Parts are authored in bone-local game space; this places them using src/sim/skeleton.ts proportions.
Game (x, y, z) maps to Blender (-x, -z, y), the same as lib.to_blender.
"""
import os

import bpy
from mathutils import Vector

LIMB = dict(torso=0.55, upperArm=0.28, foreArm=0.27, thigh=0.43, shin=0.43, shoulder=0.19, hip=0.11)


def g(x, y, z):
    return Vector((-x, -z, y))


def show(model='musashi-0', repo=r'C:\Users\teeja\Desktop\bushido', offset_x=0.0, stance=0.03, arms=0.3):
    name = 'preview ' + model
    old = bpy.data.collections.get(name)
    if old:
        for o in list(old.objects):
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.collections.remove(old)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.import_scene.gltf(filepath=os.path.join(repo, 'public', 'models', model + '.glb'))
    objs = list(bpy.context.selected_objects)
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    for o in objs:
        for c in o.users_collection:
            c.objects.unlink(o)
        col.objects.link(o)
    by = {o.name.split('.')[0]: o for o in objs}
    # Use the atlas PNG beside the .glb, as the game does (project.py paints into that file).
    png = os.path.join(repo, 'public', 'models', model + '.png')
    if os.path.exists(png):
        atlas = bpy.data.images.load(png, check_existing=False)
        for o in objs:
            for slot in o.material_slots:
                if slot.material and slot.material.node_tree:
                    for n in slot.material.node_tree.nodes:
                        if n.type == 'TEX_IMAGE':
                            n.image = atlas
                            n.interpolation = 'Closest'

    def put(bone, origin, d=(0, 1, 0)):
        o = by.get(bone)
        if not o:
            return
        o.parent = None
        o.rotation_mode = 'QUATERNION'
        o.location = g(*origin) + Vector((offset_x, 0, 0))
        o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(g(*d).normalized())

    hips = Vector((0, 0.92, 0))
    neck = hips + Vector((0, LIMB['torso'], 0))
    put('pelvis', hips)
    put('wakizashi', hips)
    put('torso', hips)
    put('head', neck + Vector((0, 0.17, 0)))
    put('root', Vector((0, 0, 0)))
    hand_r = None
    for side, s in (('R', 1), ('L', -1)):
        sh = neck + Vector((s * LIMB['shoulder'], -0.07, 0))
        d = Vector((s * arms, -0.95, 0)).normalized()
        el = sh + d * LIMB['upperArm']
        put('upperArm' + side, sh, d)
        put('foreArm' + side, el, d)
        if side == 'R':
            hand_r = el + d * LIMB['foreArm']
        hp = hips + Vector((s * LIMB['hip'], -0.04, 0))
        dl = Vector((s * stance, -1, 0)).normalized()
        kn = hp + dl * LIMB['thigh']
        put('thigh' + side, hp, dl)
        put('shin' + side, kn, dl)
        put('foot' + side, kn + dl * LIMB['shin'])
    put('weapon', hand_r, (0, 0.5, 0.87))
    return col
