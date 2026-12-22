"""
Character models. Each builder makes the parts for one costume and returns them; build() bakes,
exports and returns the file paths. Coordinates are GAME space per bone (see lib.py), metres.

Bone frames (must match src/sim/skeleton.ts LIMB and src/render/puppet.ts):
  pelvis   origin hips, +y up            torso    origin hips, +y to the neck (0.55)
  head     origin head centre, +y up     upperArm origin shoulder, +y to elbow (0.28)
  foreArm  origin elbow, +y to wrist/hand (0.27; the fist sits past the end)
  thigh    origin hip joint, +y to knee (0.43)   shin  origin knee, +y to ankle (0.43)
  foot     origin ankle, y up, z forward  weapon   origin right hand, +y toward the tip
  root     model origin on the floor (props)
Arms and legs are built symmetric, so left/right only differ by name.
"""
import math
import os

import lib
from lib import Part, hexrgb, mix, shade

LIMB = dict(torso=0.55, upperArm=0.28, foreArm=0.27, thigh=0.43, shin=0.43)


def ring(t, rx, rz, color, cx=0.0, cz=0.0, drop=0.0):
    return dict(t=t, rx=rx, rz=rz, cx=cx, cz=cz, color=color, drop=drop)


# ---------------------------------------------------------------------------------------------
# Shared body pieces

def head_base(p, skin, face_on_front=True, jaw=1.0):
    """
    Head as a lofted ellipsoid with a chin, cheekbones and a brow ridge, a wedge nose and ears.
    Front-facing faces sample the painted face texture; the rest use the skin vertex colour.
    """
    secs = [
        ring(-0.135, 0.030, 0.030, skin, cz=0.045),
        ring(-0.120, 0.050 * jaw, 0.055, skin, cz=0.035),           # chin
        ring(-0.085, 0.074 * jaw, 0.082, skin, cz=0.018),           # jaw
        ring(-0.040, 0.086, 0.095, skin, cz=0.008),                 # cheeks
        ring(0.010, 0.092, 0.100, skin),                            # eyes
        ring(0.055, 0.094, 0.102, skin, cz=-0.004),                 # brow / temples
        ring(0.095, 0.082, 0.094, skin, cz=-0.010),
        ring(0.125, 0.052, 0.064, skin, cz=-0.012),
        ring(0.140, 0.015, 0.020, skin, cz=-0.012),
    ]
    rings = p.loft(secs, sides=12, cap_start=True, cap_end=True)
    # Faces pointing forward get face-texture UVs and a white vertex colour (the texture has the skin).
    if face_on_front:
        for f in p.bm.faces:
            c = sum((v.co for v in f.verts), lib.Vector((0, 0, 0))) / len(f.verts)
            # Blender coords back to game: x = -bx, z = -by, y = bz
            gx, gy, gz = -c.x, c.z, -c.y
            if gz > 0.035 and -0.13 < gy < 0.12:
                for loop in f.loops:
                    v = loop.vert.co
                    loop[p.uv].uv = lib.face_uv(-v.x, v.z)
                    loop[p.col] = (1, 1, 1, 1)
    p.cone((0, -0.005, 0.095), (0, -0.04, 0.125), 0.018, skin, sides=4)                   # nose
    for sx in (-1, 1):
        p.box((sx * 0.093, 0.0, 0.0), (0.02, 0.05, 0.035), shade(skin, 0.9))              # ears
    return rings


def paint_face(atlas, skin, brow, eye='#141110', mouth='#6a3a2a', stubble=None, scowl=0.0, closed=False):
    """Paint eyes, brows, mouth (and optional stubble) into the face region of the atlas."""
    px = lib.face_px
    dark = hexrgb(eye)
    if stubble:
        sc = hexrgb(stubble)
        for y in range(-120, -30, 6):
            for x in range(-80, 81, 6):
                if (x / 80) ** 2 + ((y + 75) / 55) ** 2 < 1:
                    u, v = px(x / 1000, y / 1000)
                    atlas.ellipse(u, v, 1.6, 1.6, sc, 0.35)
    for sx in (-1, 1):
        ex, ey = px(sx * 0.040, 0.012)
        if closed:
            atlas.ellipse(ex, ey, 4.5, 0.9, dark)
        else:
            atlas.ellipse(ex, ey, 4.2, 2.2, (0.93, 0.9, 0.84))                            # eye white
            atlas.ellipse(ex + sx * -0.6, ey, 2.0, 2.1, dark)                              # iris
        bx, by = px(sx * 0.042, 0.042)
        for k in range(-5, 6):
            atlas.ellipse(bx + k * 0.9, by + (k * sx) * scowl * 0.5, 1.6, 1.4, hexrgb(brow))  # brow
    mx, my = px(0, -0.068)
    atlas.ellipse(mx, my, 5.5, 1.0, hexrgb(mouth))
    for sx in (-1, 1):                                       # corners turned down: a frown, not a smile
        atlas.ellipse(mx + sx * 5.5, my - 1.2, 1.6, 1.0, hexrgb(mouth))
    nx, ny = px(0, -0.025)
    atlas.ellipse(nx, ny - 1, 3, 1.2, shade(skin, 0.7), 0.6)                               # nostril shade


PATTERN_UV = (0.0, 0.0, 0.5, 0.5)   # bottom-left quarter of the atlas


def paint_motif(atlas, base, motif):
    """Fabric with a scattered light motif (small paired leaves), staggered rows, 64x64 px."""
    atlas.fill(0, 0, 64, 64, base)
    for row in range(4):
        for col in range(4):
            x = 8 + col * 16 + (8 if row % 2 else 0)
            y = 8 + row * 16
            atlas.ellipse(x % 64 - 1.5, y, 2.4, 1.1, motif)
            atlas.ellipse(x % 64 + 1.5, y + 1.5, 2.4, 1.1, motif)
            atlas.ellipse(x % 64, y - 1, 1.0, 1.0, shade(motif, 0.8))


def arm_parts(name_suffix, sleeve, sleeve_inner, skin, wide=True, forearm_cloth=None, short=False, sleeve_uv=None):
    up = Part('upperArm' + name_suffix)
    rz = (0.07, 0.10, 0.14, 0.15) if wide else (0.06, 0.06, 0.055, 0.05)
    sc = (1.0, 1.0, 1.0) if sleeve_uv else sleeve
    # Shoulder dome first (buried in the torso, so the joint never shows a seam), then the sleeve.
    if wide:
        # Soft cloth: a rounded shoulder, fullness that grows toward the back (the sleeve bag hangs
        # behind the arm) and a hem slanted lower at the back, never a straight-sided bell.
        up.loft([ring(-0.07, 0.02, 0.02, sc), ring(-0.055, 0.055, 0.055, sc), ring(-0.03, 0.075, 0.078, sc),
                 ring(0.0, 0.086, 0.09, sc), ring(0.07, 0.092, 0.106, sc, cz=-0.006), ring(0.16, 0.097, 0.126, sc, cz=-0.016),
                 ring(0.30, 0.099, 0.142, sc, cz=-0.03, drop=0.018)], sides=12, uv_rect=sleeve_uv)
    else:
        up.loft([ring(-0.07, 0.02, 0.02, sc), ring(-0.05, 0.06, 0.06, sc), ring(-0.01, 0.08, 0.085, sc),
                 ring(0.06, 0.085, rz[1], sc), ring(0.20, 0.088, rz[2], sc, cz=-0.02), ring(0.30, 0.088, rz[3], sc, cz=-0.03)],
                sides=10, uv_rect=sleeve_uv)
    fo = Part('foreArm' + name_suffix)
    if wide and short:   # sleeve ends just below the elbow (tied back for fighting)
        fo.loft([ring(-0.02, 0.099, 0.142, sc, cz=-0.03, drop=0.018), ring(0.035, 0.094, 0.138, sc, cz=-0.032, drop=0.045),
                 ring(0.045, 0.084, 0.126, shade(sc, 0.62), cz=-0.03, drop=0.05)], sides=12, cap_end=False, uv_rect=sleeve_uv)
        fo.loft([ring(0.04, 0.07, 0.105, sleeve_inner, cz=-0.025, drop=0.045), ring(0.045, 0.035, 0.035, sleeve_inner)],
                sides=12, cap_start=False, cap_end=False)
    elif wide:   # the sleeve continues past the elbow and opens wide; the bare forearm comes out of it
        fo.loft([ring(-0.02, 0.085, 0.15, sleeve, cz=-0.03), ring(0.08, 0.08, 0.13, sleeve, cz=-0.02),
                 ring(0.10, 0.075, 0.12, shade(sleeve, 0.55), cz=-0.02)], sides=8, cap_end=False)
        fo.loft([ring(0.09, 0.06, 0.1, sleeve_inner), ring(0.1, 0.03, 0.03, sleeve_inner)], sides=8, cap_start=False, cap_end=False)
    arm_col = forearm_cloth or skin
    fo.loft([ring(0.06, 0.036, 0.034, arm_col), ring(0.24, 0.030, 0.030, arm_col)], sides=7)
    # The fist: big, as in every 90s fighter, so a grip reads at 240p.
    fo.loft([ring(0.235, 0.034, 0.030, skin), ring(0.26, 0.048, 0.042, skin), ring(0.31, 0.050, 0.044, skin),
             ring(0.34, 0.032, 0.030, skin)], sides=7)
    fo.cone((0.04, 0.27, 0.02), (0.045, 0.30, 0.055), 0.016, skin, sides=4)                # thumb
    return [up, fo]


def leg_parts(name_suffix, cloth, hem, pleats=True, skin=None, tabi='#ddd8cb', sole='#a8915f', strap='#3a2a20', wraps=None, cord='#d8d0bc', bare=False, uv_rect=None):
    def pleat(ri, k, s):
        base = s['color']
        return shade(base, 0.82) if pleats and k % 2 == 0 else base
    if bare:   # bare legs: thigh and calf shapes in skin, straw sandals, no socks
        th = Part('thigh' + name_suffix)
        th.loft([ring(-0.03, 0.08, 0.085, cloth), ring(0.15, 0.085, 0.09, cloth), ring(0.44, 0.06, 0.062, cloth)], sides=8)
        sh = Part('shin' + name_suffix)
        sh.loft([ring(-0.02, 0.058, 0.06, cloth), ring(0.12, 0.062, 0.07, cloth, cz=-0.01), ring(0.40, 0.04, 0.042, cloth),
                 ring(0.44, 0.042, 0.042, cloth)], sides=8)
        tabi = '#' + ''.join(f'{int(v * 255):02x}' for v in cloth)
    else:      # hakama legs, pleated
        th = Part('thigh' + name_suffix)
        tc = (1.0, 1.0, 1.0) if uv_rect else cloth
        th.loft([ring(-0.03, 0.12, 0.11, tc), ring(0.20, 0.135, 0.125, tc), ring(0.44, 0.15, 0.145, tc)],
                sides=10, color_fn=pleat, uv_rect=uv_rect)
        sh = Part('shin' + name_suffix)
    if bare:
        pass
    elif wraps:
        # Hakama bloused over the knee, then gaiters wrapped tight down to the ankle with cord ties.
        tc = (1.0, 1.0, 1.0) if uv_rect else cloth
        sh.loft([ring(-0.02, 0.155, 0.15, tc), ring(0.10, 0.15, 0.14, tc), ring(0.19, 0.12, 0.11, tc),
                 ring(0.22, 0.07, 0.068, shade(tc, 0.7))], sides=10, color_fn=pleat, cap_end=False, uv_rect=uv_rect)
        wr = hexrgb(wraps)
        secs = [ring(0.20 + 0.025 * i, 0.062 - 0.0022 * i, 0.06 - 0.002 * i, hexrgb(cord) if i in (2, 6) else wr) for i in range(10)]
        sh.loft(secs, sides=8)
    else:
        sh.loft([ring(-0.02, 0.155, 0.15, cloth), ring(0.22, 0.17, 0.15, cloth, cz=-0.01), ring(0.37, 0.185, 0.145, cloth, cz=-0.03),
             ring(0.40, 0.185, 0.145, hem, cz=-0.03)], sides=10, color_fn=pleat, cap_end=False)
        sh.loft([ring(0.395, 0.18, 0.14, shade(cloth, 0.55), cz=-0.03), ring(0.396, 0.04, 0.04, shade(cloth, 0.55))], sides=10, cap_start=False)   # inner hem
    ft = Part('foot' + name_suffix)
    # Feet a touch oversized and pushed forward so the toes show past the hakama hem (PS1 licence).
    ft.loft([dict(t=-0.06, rx=0.04, rz=0.05, cy=0.0, color=hexrgb(tabi)),           # heel/ankle up into the hem
             dict(t=-0.03, rx=0.042, rz=0.045, cy=-0.012, color=hexrgb(tabi)),
             dict(t=0.06, rx=0.052, rz=0.036, cy=-0.032, color=hexrgb(tabi)),
             dict(t=0.20, rx=0.050, rz=0.030, cy=-0.040, color=hexrgb(tabi)),
             dict(t=0.27, rx=0.036, rz=0.022, cy=-0.046, color=hexrgb(tabi))], sides=8, axis='z')
    ft.box((0, -0.066, 0.11), (0.115, 0.022, 0.36), hexrgb(sole))                        # zori sole
    for z in (0.17, 0.2):
        ft.box((0, -0.03, z), (0.105, 0.014, 0.016), hexrgb(strap))                       # thongs
    return [th, sh, ft]


def katana(p, wrap='#1f2433', wrap_light='#c9c0a8', guard='#2c2c30', steel='#c9ced6', collar='#b08d3c'):
    # Tsuka (handle): diamond wrap suggested by alternating bands.
    bands = []
    n = 9
    for i in range(n + 1):
        t = -0.27 + 0.27 * i / n
        bands.append(ring(t, 0.016, 0.02, hexrgb(wrap) if i % 2 else hexrgb(wrap_light)))
    p.loft(bands, sides=6)
    p.loft([ring(-0.285, 0.018, 0.022, hexrgb(guard)), ring(-0.265, 0.018, 0.022, hexrgb(guard))], sides=6)   # kashira
    p.loft([ring(0.020, 0.040, 0.048, hexrgb(guard)), ring(0.032, 0.040, 0.048, hexrgb(guard))], sides=10)    # tsuba
    p.loft([ring(0.032, 0.010, 0.020, hexrgb(collar)), ring(0.058, 0.009, 0.019, hexrgb(collar))], sides=6)   # habaki
    # Blade: thin diamond section with a gentle curve (sori) toward the spine, tapering to the tip.
    pts, radii = [], []
    for i in range(9):
        t = i / 8
        pts.append((0, 0.058 + 0.71 * t, -0.03 * t * t))
        radii.append(0.017 * (1 - 0.35 * t))
    p.tube(pts, radii, hexrgb(steel), sides=4, flat=0.38, up=(1, 0, 0))
    p.cone((0, 0.768, -0.03), (0, 0.82, -0.045), 0.011, hexrgb(steel), sides=4)               # kissaki


def scabbard(p, start, end, r, color, handle=None, handle_len=0.2):
    sx, sy, sz = start
    ex, ey, ez = end
    pts = [(sx + (ex - sx) * t, sy + (ey - sy) * t - 0.03 * math.sin(math.pi * t), sz + (ez - sz) * t) for t in (0, 0.33, 0.66, 1)]
    p.tube(pts, r, color, sides=6, flat=0.7)
    if handle:
        dx, dy, dz = sx - ex, sy - ey, sz - ez
        ln = math.sqrt(dx * dx + dy * dy + dz * dz)
        hx, hy, hz = sx + dx / ln * handle_len, sy + dy / ln * handle_len, sz + dz / ln * handle_len
        p.tube([(sx, sy, sz), (hx, hy, hz)], r * 0.9, handle, sides=6, flat=0.8)


# ---------------------------------------------------------------------------------------------
# Musashi

MUSASHI_COSTUMES = {
    # The Samurai trilogy look: cream crested kimono, headband, hakama tucked into gaiters.
    # Samurai II duelist: cream kimono with brown round crests on the sleeves, a brown sleeveless vest with a
    # white yoke dotted in brown and ochre lapels, ochre sash, striped hakama waistband over a blue hakama
    # tucked into gaiters, white headband, neat topknot.
    0: dict(name='Duelist', style='hakama', kimono='#ddd3bd', crest='#5a3a26', hakama='#5a7cb0', obi='#b08a4a',
            collar='#f0e8d4', hair='#15110e', band='#ece7da', wraps='#4f6d9c', vest='#6e4a33', yoke='#efe8d8',
            lapel='#b8924c', cord='#3a2a24', neat=True),
    # Bodyguard (Yojimbo / Sanjuro): faded grey kimono to below the knee, no hakama, bare shins, scruffy.
    1: dict(name='The Bodyguard', style='robe', kimono='#6f7178', crest='#d8d2c2', hakama='#6f7178', obi='#3a3833',
            collar='#2e2d2b', hair='#141210'),
    # Wild Farmer (Seven Samurai's would-be samurai): short ragged kimono, bare legs, sun-darkened skin.
    2: dict(name='The Wild Farmer', style='ragged', kimono='#a28b67', hakama='#a28b67', obi='#5a4630', collar='#7d6a50',
            hair='#120f0c', skin='#b58258', band='#8a7448'),
}


def musashi(atlas, c):
    style = c.get('style', 'hakama')
    skin = hexrgb(c.get('skin', '#c79a70'))
    kimono, hakama, obi = hexrgb(c['kimono']), hexrgb(c['hakama']), hexrgb(c['obi'])
    collar, hair = hexrgb(c['collar']), hexrgb(c['hair'])
    parts = []

    # Torso: kimono with a wide obi, a crossed collar, and the neck.
    t = Part('torso')
    t.loft([ring(-0.02, 0.17, 0.13, kimono), ring(0.03, 0.175, 0.135, obi), ring(0.13, 0.175, 0.135, obi),
            ring(0.14, 0.175, 0.133, kimono), ring(0.30, 0.205, 0.138, kimono), ring(0.42, 0.225, 0.132, kimono),
            ring(0.48, 0.205, 0.12, kimono), ring(0.53, 0.090, 0.075, kimono)], sides=12)
    if 'vest' in c:
        # Vest texture in the atlas's top-right quarter: brown body, white yoke across the shoulders with
        # brown dots. The loft maps its bottom section to the top rows of the rectangle (see lib.loft).
        vest, yoke = hexrgb(c['vest']), hexrgb(c['yoke'])
        atlas.fill(64, 64, 64, 64, vest)
        atlas.fill(64, 64, 64, 20, yoke)                     # wide white band across the shoulders
        for row in range(2):                                 # two staggered rows of brown dots (see duelist-28-BACK)
            for k in range(9):
                atlas.ellipse(66 + k * 7.5 + row * 3.7, 69 + row * 8, 3.0, 2.8, hexrgb(c['crest']))
        # The vest's open front faces +z = a quarter of the way round the loft (u = 0.25 of the rect):
        # cream kimono showing between ochre lapels, painted top to bottom. Plus the diagonal cord.
        fx = 64 + 16
        atlas.fill(fx - 2, 64, 4, 64, kimono)                # the loft is wide: ~5 px per face
        atlas.fill(fx - 4, 64, 2, 64, hexrgb(c['lapel']))
        atlas.fill(fx + 2, 64, 2, 64, hexrgb(c['lapel']))
        atlas.fill(fx - 1, 64, 2, 5, collar)                 # white under-collar at the neck
        for k in range(30):                                  # cord: shoulder to opposite hip
            atlas.ellipse(fx - 10 + k * 0.7, 66 + k * 1.9, 0.9, 0.9, hexrgb(c['cord']))
        W = (1.0, 1.0, 1.0)
        # Hangs to the hips. Sections are spaced so the yoke (top fifth of the texture) lands on the shoulders.
        t.loft([ring(-0.03, 0.2, 0.155, W), ring(0.12, 0.196, 0.152, W), ring(0.30, 0.228, 0.156, W), ring(0.40, 0.25, 0.15, W),
                ring(0.49, 0.226, 0.134, W)], sides=12, cap_start=False, cap_end=False, uv_rect=(0.5, 0.5, 1.0, 1.0))
        t.box((0.0, 0.1, 0.162), (0.07, 0.05, 0.022), shade(obi, 1.15), rot=(0, 0, 0.15))                      # sash bow
    if 'crest' in c and 'vest' not in c:
        crest = hexrgb(c['crest'])
        spots = ((0.11, 0.36, 1), (-0.11, 0.36, 1), (0.0, 0.38, -1), (0.12, 0.22, 1), (-0.13, 0.22, 1))
        if style == 'robe':
            spots = ((0.11, 0.38, 1), (-0.11, 0.38, 1), (0.0, 0.40, -1))     # formal: chest and back only, smaller
        for (x, y, z) in spots:
            zz = z * 0.136
            t.tube([(x, y, zz - z * 0.006), (x, y, zz + z * 0.006)], 0.032 if style != 'robe' else 0.024, crest, sides=8)  # kamon
    t.loft([ring(0.50, 0.055, 0.055, skin), ring(0.64, 0.050, 0.052, skin)], sides=8)                     # neck
    # Crossed collar (left over right): an inner white collar and the kimono's dark edge band.
    for side, col, off in [] if 'vest' in c else ((1, collar, 0.0), (-1, collar, 0.0), (1, shade(kimono, 0.6), 0.03), (-1, shade(kimono, 0.6), 0.03)):
        pts = [(side * (0.055 + off), 0.53, 0.06), (side * (0.02 + off * 0.5), 0.40, 0.125), (-side * (0.05 - off), 0.17, 0.135)]
        t.tube(pts, 0.022, col, sides=4, flat=0.35)
    if 'vest' not in c:
        t.box((0.07, 0.08, 0.13), (0.1, 0.05, 0.03), shade(obi, 1.4), rot=(0, 0, 0.3))       # obi knot fold
    parts.append(t)

    # Pelvis: the top of the hakama (pleated skirt) and two swords at the left hip.
    pattern = None
    if 'vest' in c:
        # Sleeve fabric: cream with scattered brown round crests (bottom-left quarter of the atlas).
        atlas.fill(0, 0, 64, 64, kimono)
        for (x, y) in ((8, 10), (28, 22), (48, 8), (14, 40), (38, 48), (56, 34), (24, 58)):
            atlas.ellipse(x, y, 4.2, 4.2, hexrgb(c['crest']))
            atlas.ellipse(x + 1, y + 1, 1.6, 1.6, kimono)    # the crest's inner ring
    if 'motif' in c:
        paint_motif(atlas, hakama, hexrgb(c['motif']))
        pattern = PATTERN_UV
    pv = Part('pelvis')
    if style == 'hakama' and 'vest' in c:
        stripes = [ring(0.075 - 0.018 * i, 0.172 + 0.002 * i, 0.132 + 0.002 * i, hexrgb('#eef0f2') if i % 2 else shade(hakama, 1.2)) for i in range(6)]
        pv.loft(stripes, sides=12, cap_start=False, cap_end=False)
    if style == 'hakama':
        hc = (1.0, 1.0, 1.0) if pattern else hakama
        pv.loft([ring(0.06, 0.168, 0.128, hc), ring(-0.02, 0.18, 0.135, hc), ring(-0.14, 0.20, 0.15, hc),
                 ring(-0.24, 0.21, 0.16, shade(hc, 0.85))], sides=12, cap_end=False, uv_rect=pattern,
                color_fn=lambda ri, k, s: shade(s['color'], 0.84) if k % 2 == 0 else s['color'])
    elif style == 'robe':
        # Kimono skirt to below the knee; the front panels overlap in a line down the front.
        pv.loft([ring(0.06, 0.172, 0.132, kimono), ring(-0.15, 0.19, 0.15, kimono), ring(-0.40, 0.2, 0.16, kimono),
                 ring(-0.52, 0.2, 0.16, shade(kimono, 0.7))], sides=12, cap_end=False)
        pv.tube([(0.04, 0.05, 0.135), (0.07, -0.25, 0.155), (0.09, -0.51, 0.162)], 0.012, shade(kimono, 0.55), sides=4, flat=0.4)
    else:
        # Ragged short kimono: hem at mid-thigh with hanging tatters.
        pv.loft([ring(0.06, 0.172, 0.132, kimono), ring(-0.12, 0.185, 0.145, kimono), ring(-0.26, 0.19, 0.15, shade(kimono, 0.8))],
                sides=12, cap_end=False)
        rnd_t = lib.seeded(3)
        for k in range(11):
            a = 2 * math.pi * k / 11
            x, z = 0.19 * math.cos(a), 0.15 * math.sin(a)
            pv.cone((x, -0.25, z), (x * 1.05, -0.25 - rnd_t.uniform(0.04, 0.11), z * 1.05), 0.035, shade(kimono, 0.8), sides=3)
    # Worn through the sash at the left hip: handles forward and a little up, tips dropping toward the back.
    scabbard(pv, (-0.17, 0.05, 0.15), (-0.21, -0.32, -0.5), 0.024, hexrgb('#141414'), handle=hexrgb('#1f2433'), handle_len=0.22)
    scabbard(pv, (-0.19, 0.03, 0.12), (-0.22, -0.17, -0.27), 0.02, hexrgb('#2b1d14'), handle=hexrgb('#1f2433'), handle_len=0.13)
    parts.append(pv)

    # Head, after Mifune: heavy low brows and a scowl, stubble, a strong jaw; thick untidy hair swept
    # back into a bound topknot (chasen) with loose strands, held by the headband.
    atlas.fill(0, 64, 64, 64, skin)                          # the face region starts as plain skin
    paint_face(atlas, skin, brow='#120e0b', stubble='#7a5a44', scowl=1.1)
    h = Part('head')
    head_base(h, skin, jaw=1.12)
    rnd = lib.seeded(7)
    # Hair volume: a full cap over the top, sides and back, sitting a little proud of the skull.
    h.loft([ring(-0.085, 0.074, 0.08, hair, cz=-0.055), ring(-0.03, 0.098, 0.1, hair, cz=-0.05),
            ring(0.04, 0.106, 0.11, hair, cz=-0.035), ring(0.095, 0.104, 0.11, hair, cz=-0.018),
            ring(0.14, 0.078, 0.086, hair, cz=-0.03), ring(0.17, 0.03, 0.035, hair, cz=-0.045)], sides=12, cap_start=False)
    # Swept-back clumps give the volume an untidy, hand-cut silhouette.
    for i in range(4 if c.get('neat') else 12):
        a = rnd.uniform(-1.9, 1.9) + 3.14159                 # top and back
        by = rnd.uniform(0.04, 0.15)
        bx, bz = math.sin(a) * 0.1, math.cos(a) * 0.1 - 0.02
        tip = (bx * 1.25, by + rnd.uniform(-0.02, 0.03), bz * 1.3 - rnd.uniform(0.03, 0.07))
        h.cone((bx * 0.9, by, bz * 0.9), tip, rnd.uniform(0.035, 0.05), shade(hair, rnd.uniform(0.85, 1.1)), sides=4,
               tip_color=shade(hair, 1.35))
    # The topknot: a thick bound tuft rising from the crown and falling back, tied with a pale cord.
    h.tube([(0, 0.15, -0.055), (0, 0.182, -0.09), (0, 0.192, -0.125), (0, 0.176, -0.16)], [0.04, 0.034, 0.028, 0.016], hair, sides=6)
    h.tube([(0, 0.158, -0.052), (0, 0.172, -0.06)], 0.046, hexrgb('#cfc4a8'), sides=6)          # cord binding
    # A few loose strands over the forehead and temples.
    for (x, y, z, dx, dy) in ((0.075, 0.07, 0.06, 0.015, -0.06), (-0.078, 0.068, 0.058, -0.015, -0.055)):   # at the temples, off the face
        h.cone((x, y, z), (x + dx, y + dy, z + 0.012), 0.012, shade(hair, 1.2), sides=3)
    if 'band' in c:                                          # hachimaki headband, knotted at the back with trailing ends
        band = hexrgb(c['band'])
        h.loft([ring(0.062, 0.11, 0.116, band, cz=-0.008), ring(0.096, 0.108, 0.114, band, cz=-0.012)], sides=12, cap_start=False, cap_end=False)   # on the forehead, above the brows
        h.box((0, 0.078, -0.126), (0.055, 0.045, 0.035), shade(band, 0.8))
        for sx in (-1, 1):
            h.tube([(sx * 0.01, 0.075, -0.13), (sx * 0.035, -0.02, -0.18), (sx * 0.055, -0.09, -0.2)], [0.013, 0.012, 0.01], band, sides=4, flat=0.4)
    for sx in (-1, 1):
        h.cone((sx * 0.09, 0.03, -0.005), (sx * 0.1, -0.035, 0.01), 0.02, hair, sides=4)                                    # sideburns
    parts.append(h)

    for s in ('L', 'R'):
        arm = arm_parts(s, kimono, shade(kimono, 0.45), skin, short='vest' in c, sleeve_uv=PATTERN_UV if 'vest' in c else None)
        parts += arm
        if style == 'hakama':
            parts += leg_parts(s, hakama, shade(hakama, 0.6), wraps=c.get('wraps'), tabi=c.get('wraps', '#ddd8cb'), sole='#c2a66a', strap='#8a6a3a', uv_rect=pattern)
        else:
            parts += leg_parts(s, skin, skin, bare=True, sole='#c2a66a', strap='#8a6a3a')

    w = Part('weapon')
    katana(w)
    parts.append(w)
    return parts, skin


# One costume per character for now; the Bodyguard (1) and Wild Farmer (2) are shelved, not deleted.
BUILDERS = {'musashi': (musashi, {0: MUSASHI_COSTUMES[0]})}


def build(cid, out_dir):
    fn, costumes = BUILDERS[cid]
    results = []
    for ci, costume in costumes.items():
        lib.reset_scene()
        atlas = lib.Atlas(f'{cid}_{ci}_atlas', (1, 1, 1))
        parts, skin = fn(atlas, costume)
        img = atlas.save(os.path.join(out_dir, f'{cid}-{ci}.png'))
        mat = lib.make_material(f'{cid}_{ci}', img)
        objs = [p.build(mat) for p in parts]
        lib.bake_ao(objs)
        path = os.path.join(out_dir, f'{cid}-{ci}.glb')
        lib.export_glb(path)
        tris = sum(len(o.data.polygons) for o in objs)
        print(f'{cid}-{ci}: {len(objs)} parts, {tris} faces')
        results.append((ci, path))
    return results
