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


SKIN = hexrgb('#c9935f')
JACKET = hexrgb('#3a3934')
SHIRT = hexrgb('#e6e1d4')
HAT = hexrgb('#ddd5bd')
BAND = hexrgb('#7d6c4e')
GLASS = hexrgb('#2a211c')
FRAME = hexrgb('#141110')
HAIR = hexrgb('#8d8a84')
MOUTH = hexrgb('#3a1010')


def build():
    lib.reset_scene()
    atlas = lib.Atlas('kurosawa_atlas', SKIN).save(os.path.join(OUT, 'kurosawa.png'))
    mat = lib.make_material('kurosawa', atlas)

    # Shoulders and chest: a dark jacket, broad (he was tall), open collar showing the shirt.
    b = lib.Part('bust')
    b.loft([ring(-0.34, 0.21, 0.12, JACKET), ring(-0.14, 0.235, 0.125, JACKET), ring(-0.05, 0.215, 0.11, JACKET),
            ring(-0.01, 0.13, 0.08, shade(JACKET, 0.85)), ring(0.01, 0.06, 0.05, shade(JACKET, 0.8))], sides=12)
    b.box((0, -0.07, 0.105), (0.085, 0.13, 0.02), SHIRT, rot=(0.12, 0, 0))                     # shirt in the open collar
    b.box((-0.045, -0.04, 0.1), (0.05, 0.1, 0.02), shade(SHIRT, 0.85), rot=(0.1, 0, 0.5))     # collar points
    b.box((0.045, -0.04, 0.1), (0.05, 0.1, 0.02), shade(SHIRT, 0.85), rot=(0.1, 0, -0.5))
    b.box((-0.1, -0.13, 0.102), (0.05, 0.2, 0.025), shade(JACKET, 1.25), rot=(0.1, 0, 0.35))  # lapels
    b.box((0.1, -0.13, 0.102), (0.05, 0.2, 0.025), shade(JACKET, 1.25), rot=(0.1, 0, -0.35))
    b.build(mat)

    # Head: a long face with a strong jaw, big tinted glasses, a white bucket hat.
    h = lib.Part('head')
    h.loft([ring(0.0, 0.05, 0.05, shade(SKIN, 0.85)), ring(0.065, 0.056, 0.056, SKIN),
            ring(0.095, 0.082, 0.084, SKIN, cz=0.006), ring(0.14, 0.092, 0.094, SKIN, cz=0.005),
            ring(0.2, 0.094, 0.097, SKIN), ring(0.25, 0.088, 0.092, SKIN), ring(0.29, 0.06, 0.068, SKIN)], sides=10)
    h.cone((0, 0.185, 0.09), (0, 0.16, 0.125), 0.017, shade(SKIN, 0.95), sides=5)              # nose
    h.box((0, 0.122, 0.09), (0.034, 0.03, 0.014), MOUTH)                                        # "ooh"
    h.box((0, 0.141, 0.093), (0.042, 0.007, 0.012), shade(SKIN, 0.7))                           # upper lip
    h.box((0, 0.104, 0.092), (0.04, 0.007, 0.012), shade(SKIN, 0.75))                           # lower lip
    for s in (-1, 1):
        h.box((s * 0.043, 0.2, 0.1), (0.066, 0.05, 0.012), GLASS)                              # lenses
        h.box((s * 0.043, 0.226, 0.103), (0.072, 0.012, 0.014), FRAME)                           # heavy top rims
        h.box((s * 0.093, 0.218, 0.05), (0.008, 0.008, 0.1), FRAME)                             # arms to the ears
        h.box((s * 0.096, 0.18, 0.0), (0.016, 0.048, 0.03), shade(SKIN, 0.9))                   # ears
        h.box((s * 0.088, 0.215, -0.02), (0.02, 0.04, 0.1), HAIR)                              # grey temples
        h.box((s * 0.04, 0.238, 0.097), (0.042, 0.008, 0.01), HAIR, rot=(0, 0, -s * 0.35))      # brows, raised inside (wince)
    h.box((0, 0.214, 0.106), (0.02, 0.008, 0.008), FRAME)                                       # bridge
    h.loft([ring(0.24, 0.104, 0.11, HAT), ring(0.26, 0.106, 0.112, BAND), ring(0.28, 0.104, 0.11, HAT),
            ring(0.33, 0.1, 0.106, HAT), ring(0.365, 0.088, 0.094, HAT), ring(0.375, 0.06, 0.066, shade(HAT, 0.95))], sides=12)  # deep crown
    h.loft([ring(0.25, 0.106, 0.112, shade(HAT, 0.9)), ring(0.215, 0.14, 0.148, HAT), ring(0.2, 0.15, 0.158, shade(HAT, 0.8))],
           sides=12, cap_start=False, cap_end=False)                                            # short brim, turned down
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
