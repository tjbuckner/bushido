"""
Cameo bust: an affectionate caricature of director Akira Kurosawa (tinted glasses, white bucket hat,
grey temples, dark jacket over an open-collar shirt) who pops in at the screen corner wincing "ooh"
at a groin hit. Presentation only. Parts (game space, see lib.py):
  bust  origin at the base of the neck, y up, z toward the viewer
  head  origin at the base of the neck (tilts back on the flinch)
  hand  origin at the wrist, y along the fingers, palm toward -z (rises to cover the mouth)
  blender --background --factory-startup --python art/blender/cameo.py
"""
import os
import sys

sys.path.append(os.path.dirname(__file__))
import lib  # noqa: E402
from lib import hexrgb, shade  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'models')


def ring(t, rx, rz, color, cx=0.0, cz=0.0):
    return dict(t=t, rx=rx, rz=rz, cx=cx, cz=cz, color=color, drop=0.0, bulge=0.0)


SKIN = hexrgb('#d2a272')
JACKET = hexrgb('#3a3934')
SHIRT = hexrgb('#e6e1d4')
HAT = hexrgb('#ddd5bd')
BAND = hexrgb('#7d6c4e')
GLASS = hexrgb('#2a211c')
FRAME = hexrgb('#141110')
HAIR = hexrgb('#8d8a84')
MOUTH = hexrgb('#3a1010')
HAIR_DARK = hexrgb('#2e2a26')


FACE_Y = 0.14    # head-local height of the painted face's centre


def project_face(part, faces):
    """Forward-facing faces of the head show the painted face (planar, from the front); the rest stay skin."""
    import math
    for f in faces:
        f.normal_update()
        if -f.normal.y < 0.4:          # game +z (forward) is Blender -y
            continue
        for loop in f.loops:
            v = loop.vert.co
            loop[part.uv].uv = lib.face_uv(-v.x, v.z - FACE_Y)
            loop[part.col] = (1, 1, 1, 1)


def paint_face(atlas):
    """Kurosawa's face, painted in head-local metres (y relative to FACE_Y): the glasses, nose and hat
    are geometry; this is the skin around them. Flat PS1 shapes, a few tones."""
    def at(x, y):
        return lib.face_px(x, y)
    def blob(x, y, rx, ry, c, a=1.0):
        px, py = at(x, y)
        sx, sy = rx / lib.FX * 32, ry / lib.FY * 32
        atlas.ellipse(px, py, sx, sy, c, a)
    def line(x0, y0, x1, y1, w, c, a=1.0, n=10):
        for k in range(n + 1):
            t = k / n
            blob(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, w, w, c, a)
    dark, mid, light = shade(SKIN, 0.72), shade(SKIN, 0.86), tuple(min(1, c * 1.1) for c in SKIN)
    for s in (-1, 1):
        blob(s * 0.078, -0.03, 0.022, 0.07, mid, 0.8)                       # jaw shadow down the sides
        blob(s * 0.052, 0.0, 0.024, 0.014, light, 0.9)                      # cheekbones
        blob(s * 0.052, -0.035, 0.018, 0.02, mid, 0.7)                      # hollows under them
        line(s * 0.022, -0.02, s * 0.038, -0.068, 0.0032, dark, 0.85)        # smile folds, nose to mouth
        line(s * 0.012, 0.056, s * 0.062, 0.064 + 0.006, 0.006, HAIR_DARK)   # heavy brows, raised inside (wince)
    blob(0, -0.058, 0.025, 0.016, shade(SKIN, 0.62))                        # full lips...
    blob(0, -0.058, 0.014, 0.012, MOUTH)                                    # ...round an "ooh"
    blob(0, -0.083, 0.02, 0.006, mid, 0.8)                                  # shadow under the lower lip
    blob(0, -0.12, 0.05, 0.012, mid, 0.6)                                   # under the chin


def build():
    lib.reset_scene()
    atlas = lib.Atlas('kurosawa_atlas', SKIN)
    paint_face(atlas)
    img = atlas.save(os.path.join(OUT, 'kurosawa.png'))
    mat = lib.make_material('kurosawa', img)

    # Shoulders and chest: a dark jacket, broad (he was tall), open collar showing the shirt.
    b = lib.Part('bust')
    b.loft([ring(-0.34, 0.21, 0.12, JACKET), ring(-0.14, 0.235, 0.125, JACKET), ring(-0.05, 0.215, 0.11, JACKET),
            ring(-0.01, 0.13, 0.08, shade(JACKET, 0.85)), ring(0.01, 0.06, 0.05, shade(JACKET, 0.8))], sides=12)
    b.loft([ring(-0.02, 0.072, 0.068, SHIRT, cz=-0.01), ring(0.03, 0.066, 0.064, SHIRT, cz=-0.016)],
           sides=10, cap_start=False, cap_end=False)                                           # shirt collar band, behind the neck
    b.box((0, -0.06, 0.108), (0.07, 0.1, 0.02), SHIRT, rot=(0.3, 0, 0))                      # shirt front in the open neck
    b.box((0, -0.025, 0.098), (0.034, 0.05, 0.012), shade(SKIN, 0.9), rot=(0.3, 0, 0))          # a little bare throat
    for s_ in (-1, 1):
        b.box((s_ * 0.06, -0.055, 0.118), (0.055, 0.11, 0.012), SHIRT, rot=(0.35, 0, -s_ * 0.5))   # big pointed shirt collar, spread over the jacket
        b.box((s_ * 0.11, -0.13, 0.1), (0.06, 0.2, 0.025), shade(JACKET, 1.3), rot=(0.12, 0, s_ * 0.3))   # jacket lapels
    b.build(mat)

    # Head (from the owner's reference photos): big, wide and square-jawed on a thick short neck,
    # tall dark glasses, broad nose, grey at the temples, a deep bucket hat low on the forehead.
    h = lib.Part('head')
    h.loft([ring(-0.03, 0.058, 0.058, shade(SKIN, 0.85), cz=-0.01), ring(0.06, 0.06, 0.06, shade(SKIN, 0.9), cz=-0.01)], sides=10)   # neck
    n0 = len(h.bm.faces)
    h.loft([ring(0.03, 0.058, 0.04, SKIN, cz=0.04), ring(0.05, 0.078, 0.064, SKIN, cz=0.024), ring(0.085, 0.09, 0.084, SKIN, cz=0.01),
            ring(0.13, 0.094, 0.092, SKIN, cz=0.004), ring(0.18, 0.089, 0.094, SKIN), ring(0.22, 0.083, 0.092, SKIN),
            ring(0.26, 0.068, 0.08, SKIN), ring(0.285, 0.04, 0.05, SKIN)], sides=12)
    project_face(h, list(h.bm.faces)[n0:])
    h.tube([(0, 0.16, 0.093), (0, 0.13, 0.11), (0, 0.118, 0.117)], [0.013, 0.018, 0.021], shade(SKIN, 0.96), sides=6)   # broad nose
    h.box((0, 0.112, 0.104), (0.046, 0.014, 0.022), shade(SKIN, 0.9))                           # nostrils / base of the nose
    for s in (-1, 1):
        h.box((s * 0.042, 0.163, 0.099), (0.062, 0.05, 0.012), GLASS, rot=(0, 0, s * 0.06))    # tall dark lenses
        h.box((s * 0.042, 0.19, 0.101), (0.068, 0.011, 0.014), FRAME)                           # heavy top rims
        h.box((s * 0.089, 0.183, 0.05), (0.008, 0.008, 0.1), FRAME)                             # arms to the ears
        h.box((s * 0.097, 0.145, 0.005), (0.016, 0.05, 0.034), shade(SKIN, 0.9))                  # ears
        h.box((s * 0.088, 0.178, -0.03), (0.014, 0.03, 0.07), HAIR)                             # grey temples
    h.box((0, 0.172, 0.104), (0.02, 0.008, 0.008), FRAME)                                       # bridge
    # Soft bucket hat: a domed crown with rows of stitching, and a wide brim drooping steeply all round.
    stitch = shade(HAT, 0.88)
    h.loft([ring(0.2, 0.101, 0.107, HAT), ring(0.225, 0.104, 0.11, stitch), ring(0.235, 0.104, 0.11, HAT), ring(0.26, 0.104, 0.11, stitch),
            ring(0.27, 0.103, 0.109, HAT), ring(0.31, 0.097, 0.103, HAT), ring(0.335, 0.083, 0.089, HAT), ring(0.35, 0.058, 0.063, HAT),
            ring(0.356, 0.02, 0.022, shade(HAT, 0.95))], sides=14)
    h.loft([ring(0.212, 0.103, 0.109, shade(HAT, 0.8)), ring(0.19, 0.128, 0.134, stitch), ring(0.168, 0.15, 0.157, HAT),
            ring(0.158, 0.157, 0.164, shade(HAT, 0.82))], sides=14, cap_start=False, cap_end=False)
    h.build(mat)

    # Hand: comes up to cover the mouth. Palm faces -z (toward the face when raised in front of it).
    p = lib.Part('hand')
    p.loft([ring(-0.16, 0.045, 0.045, JACKET), ring(-0.03, 0.04, 0.04, JACKET), ring(-0.02, 0.03, 0.03, SHIRT),
            ring(0.0, 0.03, 0.03, SHIRT)], sides=8)                                              # sleeve and cuff
    p.box((0, 0.045, 0), (0.075, 0.08, 0.026), SKIN)                                             # palm
    for k in range(4):
        p.box((-0.028 + k * 0.019, 0.105 - abs(k - 1.5) * 0.008, 0.003), (0.017, 0.05, 0.02), SKIN if k % 2 else shade(SKIN, 0.92))
    p.box((0.045, 0.04, -0.01), (0.018, 0.045, 0.018), SKIN, rot=(0, 0, -0.6))                   # thumb
    p.build(mat)

    lib.export_glb(os.path.join(OUT, 'kurosawa.glb'))


build()


def render_views():
    """Close-ups for likeness checks: logs/cameo/{front,three,side}.png (the hand is hidden)."""
    import bpy, math
    out = os.path.join(ROOT, 'logs', 'cameo')
    os.makedirs(out, exist_ok=True)
    sc = bpy.context.scene
    for ob in sc.objects:
        if ob.name.startswith('hand'):
            ob.hide_render = True
    # EEVEE, so the painted face (texture x vertex colour, as in game) shows; a key light and a grey world.
    engines = [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
    sc.render.engine = next(e for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE') if e in engines)
    world = bpy.data.worlds.new('w'); world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (0.55, 0.55, 0.55, 1); bg.inputs[1].default_value = 0.8
    sc.world = world
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(50), 0, math.radians(-25))
    sc.collection.objects.link(sun)
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x = sc.render.resolution_y = 512
    sc.render.film_transparent = True
    cam_data = bpy.data.cameras.new('cam')
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = 0.62
    cam = bpy.data.objects.new('cam', cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    target = lib.to_blender(0, 0.17, 0)
    for name, ang in (('front', 0), ('three', 35), ('side', 90)):
        a = math.radians(ang)
        # Game space: the face looks along +z; orbit toward +x (his left as we see him on the right).
        pos = lib.to_blender(1.5 * math.sin(a), 0.2, 1.5 * math.cos(a))
        cam.location = pos
        d = target - pos
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(out, f'{name}.png')
        bpy.ops.render.render(write_still=True)


if '--render' in sys.argv:
    render_views()
