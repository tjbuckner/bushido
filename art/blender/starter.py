"""
Write a starter .blend for hand-editing a character model (see art/blender/custom.py for the workflow):
  blender --background --factory-startup --python art/blender/starter.py -- musashi-0 [--force]
  npm run blend -- musashi-0
Writes art/blender/custom/<model>.blend. Refuses to overwrite one that exists (your work) unless --force.
"""
import glob
import os
import sys

import bpy

sys.path.append(os.path.dirname(__file__))
import characters  # noqa: E402
import custom  # noqa: E402
import lib  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
force = '--force' in args
models = [a for a in args if not a.startswith('--')] or ['musashi-0']


def starter(model):
    out = custom.custom_path(model)
    if os.path.exists(out) and not force:
        print(f'STARTER {model}: {os.path.relpath(out, custom.ROOT)} exists (your work?); pass --force to overwrite')
        return
    cid, ci = model.rsplit('-', 1)
    fn, costumes = characters.BUILDERS[cid]
    costume = costumes[int(ci)]
    lib.reset_scene()
    atlas = lib.Atlas(f'{model}_atlas', (1, 1, 1))
    parts, _skin = fn(atlas, costume)
    # The builder's raw atlas goes to a temp file; the material shows the game's finished atlas instead.
    img = atlas.save(os.path.join(bpy.app.tempdir or os.environ.get('TEMP', '.'), f'{model}-starter.png'))
    mat = lib.make_material(model, img)
    objs = [p.build(mat) for p in parts]
    game_png = os.path.join(custom.ROOT, 'public', 'models', model + '.png')
    if os.path.exists(game_png):
        tex = bpy.data.images.load(game_png, check_existing=False)
        tex.name = model + '.png'
        for n in mat.node_tree.nodes:
            if n.type == 'TEX_IMAGE':
                n.image = tex
                n.interpolation = 'Closest'
    custom.pose_objects(objs)

    scene = bpy.context.scene
    ref_col = bpy.data.collections.new('builder (reference)')
    scene.collection.children.link(ref_col)
    for o in objs:
        for c in list(o.users_collection):
            c.objects.unlink(o)
        ref_col.objects.link(o)
    scene.collection.children.link(bpy.data.collections.new(custom.CUSTOM_COLLECTION))

    # The PS1 turnaround (reference/, not in git), if it's on this machine: front and side boards.
    # Only the path is saved, never the image.
    fronts = sorted(glob.glob(os.path.join(custom.ROOT, 'reference', cid, 'ps1-*-front.png')))
    if fronts:
        refs = bpy.data.collections.new('turnaround')
        scene.collection.children.link(refs)
        for view, rot, loc in (('front', (1.5708, 0, 0), (0, 1.2, 0.92)), ('side', (1.5708, 0, 1.5708), (-1.2, 0, 0.92))):
            path = fronts[0].replace('-front.png', f'-{view}.png')
            if not os.path.exists(path):
                continue
            e = bpy.data.objects.new(f'ref {view}', None)
            e.empty_display_type = 'IMAGE'
            e.data = bpy.data.images.load(path, check_existing=False)
            e.empty_display_size = 1.95
            e.empty_image_offset = (-0.5, -0.5)
            e.rotation_euler = rot
            e.location = loc
            e.color[3] = 0.5
            e.use_empty_image_alpha = True
            e.hide_select = True
            refs.objects.link(e)

    for screen in bpy.data.screens:   # Material Preview: texture x vertex colours, as in the game
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                for sp in area.spaces:
                    if sp.type == 'VIEW_3D':
                        sp.shading.type = 'MATERIAL'
    os.makedirs(custom.CUSTOM_DIR, exist_ok=True)
    bpy.ops.file.make_paths_relative()
    bpy.ops.wm.save_as_mainfile(filepath=out, relative_remap=True, compress=True)
    print(f'STARTER {model}: wrote {os.path.relpath(out, custom.ROOT)} ({len(objs)} parts)')


for m in models:
    starter(m)
