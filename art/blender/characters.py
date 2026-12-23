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

import custom
import lib
from lib import Part, hexrgb, mix, shade

LIMB = dict(torso=0.55, upperArm=0.28, foreArm=0.27, thigh=0.43, shin=0.43)


def ring(t, rx, rz, color, cx=0.0, cz=0.0, drop=0.0, bulge=0.0):
    return dict(t=t, rx=rx, rz=rz, cx=cx, cz=cz, color=color, drop=drop, bulge=bulge)


# ---------------------------------------------------------------------------------------------
# Shared body pieces

WRAP = 0.62 * math.pi    # wrapped face texture: covers this far round from the nose on each side


def face_wrap_uv(gx, gy, gz):
    """Wrapped, mirrored face UV (PS1 style): u runs from the nose (0) round to behind the ear (1),
    the same for both sides, so one painted half-face covers front and profile."""
    u = min(1.0, abs(math.atan2(gx, gz)) / WRAP)
    return (u * 0.5, 0.75 + (gy / lib.FY) * 0.25)


def head_base(p, skin, face_on_front=True, jaw=1.0, wrap=False, hair=None, hairline=0.055, unit=1.0, profile=None, scalp=None):
    """
    Head as a lofted ellipsoid with a chin, cheekbones and a brow ridge, a wedge nose and ears.
    Front-facing faces sample the painted face texture; the rest use the skin vertex colour.
    wrap: the face texture wraps round the front and both sides, mirrored (for projected paint).
    profile: replaces the default profile table P (same columns). scalp: (fn, final) for a head whose
    hair is the skull itself (no hair shell): faces outside the wrapped texture take the colour
    fn(y, z) gives (final metres, None = skin); final = (lift, scale) maps builder to final metres.
    """
    # The silhouette is drawn as profiles, then lofted: in side view a head reads by its centre line
    # (brow, nose, lips, chin), so that line is set explicitly, column by column, rather than left to
    # ellipses. 16 sides: k=4 is the centre front, k=3/5 the eye/cheek columns, k=2/6 the face edge.
    #   y        width  centre  eyes/cheeks  face edge  back      (z forward, metres, head origin)
    # Final metres, fitted to the PS1 target's side and front silhouettes (art/blender/headfit.py);
    # unit undoes the costume's head_scale, applied to the whole head afterwards.
    P = [
        (-0.100, 0.026, 0.036, 0.033, 0.022, 0.000),   # under the jaw, meeting the throat
        (-0.096, 0.036, 0.086, 0.078, 0.058, -0.022),   # chin underside: a hard edge, so the chin reads
        (-0.088, 0.046, 0.091, 0.082, 0.064, -0.046),   # chin: square, a little proud of the lips
        (-0.080, 0.055, 0.082, 0.079, 0.066, -0.072),   # crease under the lip
        (-0.070, 0.060, 0.091, 0.084, 0.068, -0.080),   # lower lip
        (-0.062, 0.062, 0.089, 0.084, 0.069, -0.086),   # mouth line
        (-0.052, 0.063, 0.095, 0.087, 0.070, -0.090),   # upper lip
        (-0.041, 0.065, 0.094, 0.090, 0.072, -0.094),   # under the nose: cut back sharply
        (-0.030, 0.068, 0.117, 0.094, 0.074, -0.097),   # nose tip, cheekbones
        (-0.012, 0.069, 0.110, 0.095, 0.075, -0.099),   # nose bridge: straight from root to tip
        (0.008, 0.070, 0.101, 0.090, 0.076, -0.100),    # eyes (set back), nose root
        (0.026, 0.070, 0.107, 0.101, 0.078, -0.101),    # brow ridge, just under the headband
        (0.052, 0.068, 0.099, 0.095, 0.075, -0.101),    # forehead
        (0.064, 0.067, 0.097, 0.093, 0.073, -0.102),    # the headband's lower edge (hair above it)
        (0.085, 0.062, 0.086, 0.082, 0.065, -0.099),
        (0.110, 0.048, 0.062, 0.058, 0.046, -0.090),
        (0.128, 0.020, 0.020, 0.018, 0.014, -0.040),
    ]
    P = [tuple(v * unit for v in row) for row in (profile or P)]
    SIDES = 16
    secs = []
    for i, (y, w, zc, zs, ze, zb) in enumerate(P):
        rx = w * (jaw if y < -0.06 * unit else 1.0)
        zf = ze / 0.7071                                 # the ellipse that puts the 45 deg columns at ze
        secs.append(ring(y, rx, (zf - zb) / 2, skin, cz=(zf + zb) / 2))
    rings = p.loft(secs, sides=SIDES, cap_start=True, cap_end=True)
    for i, (y, w, zc, zs, ze, zb) in enumerate(P):
        rg = rings[i]
        rg[4].co.y = -zc                                 # game z forward = -y in Blender
        for k in (3, 5):
            rg[k].co.y = -zs
            rg[k].co.x *= 0.85                           # pull the eye columns in a little: a narrower face plane
    # Faces pointing forward get face-texture UVs and a white vertex colour (the texture has the skin).
    if face_on_front:
        for f in p.bm.faces:
            c = sum((v.co for v in f.verts), lib.Vector((0, 0, 0))) / len(f.verts)
            # Blender coords back to game: x = -bx, z = -by, y = bz
            gx, gy, gz = -c.x, c.z, -c.y
            # Only faces turned toward the camera: a planar front texture smears on the head's sides,
            # so those stay plain skin, as on PS1 heads.
            f.normal_update()
            if hair is not None and gy > hairline:
                # Above the headband line the scalp is hair, not painted forehead (the projected
                # painting had a higher band in it, which showed above ours).
                for loop in f.loops:
                    loop[p.col] = (*hair[:3], 1) if len(hair) >= 3 else hair
                continue
            if wrap:
                if -0.13 < gy < 0.12 and f.normal.z > -0.45 and all(abs(math.atan2(-v.co.x, -v.co.y)) < WRAP for v in f.verts):
                    for loop in f.loops:
                        v = loop.vert.co
                        loop[p.uv].uv = face_wrap_uv(-v.x, v.z, -v.y)
                        loop[p.col] = (1, 1, 1, 1)
                elif scalp:
                    # Per vertex, so the hair edge on the back of the head is a Gouraud blend, not face steps.
                    fn, (lift, scale) = scalp
                    for loop in f.loops:
                        v = loop.vert.co
                        col = fn((v.z + lift) * scale, -v.y * scale, -v.x * scale)
                        if col is not None:
                            loop[p.col] = (*col[:3], 1)
            elif gz > 0.035 and -0.13 < gy < 0.12 and -f.normal.y > 0.55:
                for loop in f.loops:
                    v = loop.vert.co
                    loop[p.uv].uv = lib.face_uv(-v.x, v.z)
                    loop[p.col] = (1, 1, 1, 1)
    for sx in (-1, 1):
        # Ears: a small rounded shell (lofted), not a slab; lobe at the bottom, rim wider at the top.
        ec = shade(skin, 0.8 if scalp else 0.9)            # painted-hair heads: a touch darker, so the ear reads on the cheek
        u = unit
        # Placed over the ear in the projected painting (headfit side view), and as tall as it.
        p.loft([ring(-0.024 * u, 0.004 * u, 0.005 * u, ec, cx=sx * 0.066 * u, cz=0.002 * u), ring(-0.017 * u, 0.007 * u, 0.010 * u, ec, cx=sx * 0.068 * u, cz=0.001 * u),
                ring(0.000 * u, 0.009 * u, 0.015 * u, ec, cx=sx * 0.070 * u, cz=-0.001 * u), ring(0.022 * u, 0.009 * u, 0.016 * u, ec, cx=sx * 0.070 * u, cz=-0.003 * u),
                ring(0.034 * u, 0.005 * u, 0.009 * u, ec, cx=sx * 0.068 * u, cz=-0.004 * u)], sides=6)
    return rings


# Yojimbo's head (2026-12-23), fitted to the ronin turnaround's side and front (art/blender/headfit.py,
# HF_MAP=1): shallower at the back (the old skull plus hair shell stuck out 2 cm behind the target), a
# taller round crown, the nose higher and the mouth and chin set back and up. The hair is the skull itself:
# no shell, so the hairline is painted (texture on the wrapped sides, vertex colour behind and on top) and
# follows the target's curve exactly instead of being wherever a shell came out of the skull.
#   y (final metres minus head_lift)  width  centre  eyes/cheeks  face edge  back
RONIN_HEAD = [
    (-0.094, 0.026, 0.034, 0.031, 0.022, 0.000),    # under the jaw, meeting the throat
    (-0.089, 0.036, 0.072, 0.066, 0.052, -0.024),   # chin underside
    (-0.081, 0.046, 0.079, 0.073, 0.058, -0.044),   # chin
    (-0.072, 0.055, 0.078, 0.074, 0.062, -0.058),   # crease under the lip
    (-0.063, 0.060, 0.083, 0.078, 0.065, -0.064),   # lower lip
    (-0.054, 0.062, 0.084, 0.080, 0.067, -0.068),   # mouth line
    (-0.044, 0.063, 0.089, 0.084, 0.069, -0.071),   # upper lip
    (-0.033, 0.065, 0.092, 0.088, 0.071, -0.074),   # under the nose: cut back
    (-0.020, 0.068, 0.110, 0.093, 0.074, -0.077),   # nose tip, cheekbones
    (-0.006, 0.069, 0.106, 0.094, 0.075, -0.080),   # nose bridge
    (0.010, 0.070, 0.099, 0.090, 0.076, -0.083),    # eyes (set back), nose root
    (0.026, 0.070, 0.104, 0.099, 0.078, -0.084),    # brow ridge
    (0.050, 0.068, 0.101, 0.095, 0.075, -0.085),    # forehead
    (0.068, 0.067, 0.099, 0.093, 0.073, -0.084),
    (0.090, 0.063, 0.093, 0.087, 0.068, -0.081),    # hair from here up, front and back
    (0.110, 0.055, 0.082, 0.076, 0.059, -0.075),
    (0.125, 0.048, 0.066, 0.061, 0.047, -0.065),
    (0.136, 0.034, 0.040, 0.037, 0.028, -0.050),
    (0.142, 0.014, 0.012, 0.010, 0.008, -0.026),    # crown
]


def _lerp_table(x, pts):
    if x <= pts[0][0]:
        return pts[0][1]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return pts[-1][1]


def ronin_scalp(hair, skin):
    """Colour of the ronin's head at final head-space (y, z): hair, stubble or None (skin). From the
    target's side view: the hair comes forward to the temple, sweeps down to a sideburn in front of the
    ear, wraps round behind the ear and stops at the nape; stubble along the jaw."""
    front = [(0.000, 0.015), (0.012, 0.017), (0.036, 0.024), (0.050, 0.031), (0.062, 0.040), (0.080, 0.050), (0.100, 0.055), (0.30, 0.055)]
    nape = [(-0.085, -0.050), (-0.055, -0.036), (-0.030, -0.010), (-0.018, 0.000)]   # behind the ear the hair reaches lower
    noise = lambda y, z: (math.sin(y * 9123.1 + z * 3141.7) * 43758.5) % 1.0

    def fn(y, z, x):
        # Front hairline: straight across the brow, its corners rounding down into the temples.
        th = math.degrees(math.atan2(abs(x), max(z, 1e-6))) if z > 0 else 90.0
        k = min(1.0, max(0.0, (th - 22) / 30))
        top = 0.101 - 0.026 * k * k * (3 - 2 * k) + 0.002 * math.sin(th * 0.4)
        ear = ((z + 0.004) / 0.0135) ** 2 + ((y - 0.029) / 0.033) ** 2 < 1      # skin just round the ear
        low = _lerp_table(z, nape) if z < -0.018 else 0.000
        if y > top or (y > low and z < _lerp_table(y, front) and not ear):
            return hair
        if -0.075 < y < 0.000 - (z - 0.010) * 0.5 and z > 0.010:      # stubble along the jaw from the sideburn
            return mix(skin, hair, 0.22 + 0.2 * noise(y, z))
        return None
    return fn


def paint_wrap_scalp(atlas, profile, unit, final, fn):
    """Paint the scalp rule into the wrapped face texture: each texel's point on the skull (the profile's
    ellipses, between rows) is coloured by fn; skin texels are left as they are. The front projection
    then paints over what the target's front view covers."""
    lift, scale = final
    P = [tuple(v * unit for v in row) for row in profile]
    S = atlas.SIZE
    for j in range(S // 2, S):
        gy = ((j + 0.5) / S - 0.75) / 0.25 * lib.FY
        if not P[0][0] <= gy <= P[-1][0]:
            continue
        k = next(i for i in range(len(P) - 1) if P[i + 1][0] >= gy)
        t = (gy - P[k][0]) / (P[k + 1][0] - P[k][0])
        w, ze, zb = (P[k][c] + (P[k + 1][c] - P[k][c]) * t for c in (1, 4, 5))
        zf = ze / 0.7071
        cz, b = (zf + zb) / 2, (zf - zb) / 2
        for i in range(S // 2):
            th = (i + 0.5) / S / 0.5 * WRAP
            s, co = math.sin(th), math.cos(th)
            A = (s / w) ** 2 + (co / b) ** 2
            B = -2 * co * cz / b ** 2
            C = (cz / b) ** 2 - 1
            r = (-B + math.sqrt(max(0.0, B * B - 4 * A * C))) / (2 * A)
            col = fn((gy + lift) * scale, r * co * scale, r * s * scale)
            if col is not None:
                o = (j * S + i) * 4
                atlas.px[o:o + 3] = list(col[:3])


def paint_face(atlas, skin, brow, eye='#141110', mouth='#6a3a2a', stubble=None, scowl=0.0, closed=False):
    """Paint eyes, brows, mouth (and optional stubble) into the face region of the atlas."""
    px = lib.face_px
    dark = hexrgb(eye)
    shadow = shade(skin, 0.78)
    # Painted-in modelling, as PS1 faces did: socket shade under the brows, hollows under the
    # cheekbones, a darker jaw line and a lit nose ridge.
    for sx in (-1, 1):
        cx, cy = px(sx * 0.04, 0.02)
        atlas.ellipse(cx, cy, 6.0, 3.2, shadow, 0.55)                                      # eye socket
        hx, hy = px(sx * 0.062, -0.045)
        atlas.ellipse(hx, hy, 3.0, 6.0, shadow, 0.45)                                      # cheek hollow
        jx, jy = px(sx * 0.06, -0.095)
        atlas.ellipse(jx, jy, 4.0, 3.0, shadow, 0.35)                                      # jaw
    rx_, ry_ = px(0, -0.005)
    atlas.ellipse(rx_, ry_, 1.3, 5.0, shade(skin, 1.1), 0.6)                               # nose ridge
    if stubble:
        sc = hexrgb(stubble)
        for y in range(-120, -30, 6):
            for x in range(-80, 81, 6):
                if (x / 80) ** 2 + ((y + 75) / 55) ** 2 < 1:
                    u, v = px(x / 1000, y / 1000)
                    atlas.ellipse(u, v, 1.6, 1.6, sc, 0.16)
    for sx in (-1, 1):
        ex, ey = px(sx * 0.040, 0.012)
        if closed:
            atlas.ellipse(ex, ey, 4.5, 0.9, dark)
        else:
            atlas.ellipse(ex, ey, 3.6, 1.3, (0.9, 0.86, 0.78))                             # narrow eye white: a hard stare
            atlas.ellipse(ex + sx * -0.5, ey, 1.4, 1.3, dark)                              # iris
            atlas.ellipse(ex, ey + 1.1, 3.8, 0.5, dark, 0.8)                               # upper lid line
        bx, by = px(sx * 0.042, 0.04)
        for k in range(-5, 6):
            atlas.ellipse(bx + k * 0.9, by + (k * sx) * scowl * 0.5, 1.6, 1.8, hexrgb(brow))  # heavy brow
    mx, my = px(0, -0.068)
    atlas.ellipse(mx, my, 5.0, 0.7, hexrgb(mouth))
    for sx in (-1, 1):                                       # corners turned down: a frown, not a smile
        atlas.ellipse(mx + sx * 5.5, my - 1.2, 1.6, 1.0, hexrgb(mouth))
    nx, ny = px(0, -0.025)
    atlas.ellipse(nx, ny - 1, 3, 1.2, shade(skin, 0.7), 0.6)                               # nostril shade


PATTERN_UV = (0.0, 0.0, 0.5, 0.5)   # bottom-left quarter of the atlas
CUFF_UV = (112 / 128, 16 / 128, 1.0, 32 / 128)   # lower sleeve, own island so it can take projected paint


def paint_leaf(atlas, cx, cy, ang, length, width, col):
    """A pointed leaf at any angle: a chain of discs along its midrib, widest a third of the way up."""
    dx, dy = math.cos(ang), math.sin(ang)
    n = 14
    for i in range(n + 1):
        t = i / n
        w = width * (1 - abs(t - 0.38) / 0.62) ** 0.8
        x, y = cx + dx * (t - 0.5) * length, cy + dy * (t - 0.5) * length * 2   # v units are half as tall
        if w > 0.15:
            atlas.ellipse(x % 64, y % 64, w, w * 2, col)


def paint_motif(atlas, base, motif):
    """Fabric with a scattered light leaf print (sprays of three leaves at varied angles), 64x64 units,
    tiling in both directions. Seeded, so every build paints the same cloth."""
    atlas.fill(0, 0, 64, 64, base)
    rnd = lib.seeded(21)
    for row in range(3):
        for col in range(3):
            x = 10 + col * 21 + (10 if row % 2 else 0) + rnd.uniform(-3, 3)
            y = 10 + row * 21 + rnd.uniform(-3, 3)
            a0 = rnd.uniform(0, 2 * math.pi)
            for k in range(3):
                a = a0 + (k - 1) * 0.75
                lx, ly = x + math.cos(a) * 3.2, y + math.sin(a) * 6.4
                paint_leaf(atlas, lx, ly, a, rnd.uniform(6.5, 8.5), 1.6, motif if k != 1 else shade(motif, 0.88))


def arm_parts(name_suffix, sleeve, sleeve_inner, skin, wide=True, forearm_cloth=None, short=False, sleeve_uv=None, cuff_uv=None, long=False, slim=1.0):
    up = Part('upperArm' + name_suffix)
    rz = (0.07, 0.10, 0.14, 0.15) if wide else (0.06, 0.06, 0.055, 0.05)
    sc = (1.0, 1.0, 1.0) if sleeve_uv else sleeve
    # Shoulder dome first (buried in the torso, so the joint never shows a seam), then the sleeve.
    if wide:
        # Soft cloth: a rounded shoulder, fullness that grows toward the back (the sleeve bag hangs
        # behind the arm) and a hem slanted lower at the back, never a straight-sided bell.
        # Narrow where it leaves the vest's shoulder, widening to the hem: a trapezoid, not a puff.
        # Full from the top: in the turnaround the sleeve leaves the vest's wing at its whole width (wider
        # across, x, so the top of the arm starts right under the wing; the inner side hides in the body).
        # slim < 1 narrows the sleeve across (x) and shallows its bag (z), so it clips the body less in guards.
        sx_, sz_ = 1 - (1 - slim) * 1.0, 1 - (1 - slim) * 1.5
        up.loft([ring(-0.07, 0.04, 0.035, sc), ring(-0.05, 0.072 * sx_, 0.060 * sz_, sc), ring(-0.02, 0.084 * sx_, 0.072 * sz_, sc),
                 ring(0.06, 0.086 * sx_, 0.084 * sz_, sc, cz=-0.006), ring(0.30, 0.088 * sx_, 0.106 * sz_, sc, cz=-0.016, drop=0.012)],
                sides=8, uv_rect=sleeve_uv, uv_by_t=True)
    else:
        up.loft([ring(-0.07, 0.02, 0.02, sc), ring(-0.05, 0.06, 0.06, sc), ring(-0.01, 0.08, 0.085, sc),
                 ring(0.06, 0.085, rz[1], sc), ring(0.20, 0.088, rz[2], sc, cz=-0.02), ring(0.30, 0.088, rz[3], sc, cz=-0.03)],
                sides=10, uv_rect=sleeve_uv)
    fo = Part('foreArm' + name_suffix)
    if wide and short:   # three-quarter sleeve: ends a hand's width past the elbow, opening wide
        cc = (1.0, 1.0, 1.0) if cuff_uv else sleeve
        # Slimmer than the mockup's A-pose bell: in a guard the arms come together in front of the
        # chest, and a wide opening would cut through the vest and show its inside as a disc.
        fo.loft([ring(-0.02, 0.082, 0.106, cc, cz=-0.016, drop=0.012), ring(0.14, 0.086, 0.112, cc, cz=-0.02, drop=0.026),
                 ring(0.152, 0.079, 0.103, shade(cc, 0.62), cz=-0.019, drop=0.03)], sides=8, cap_end=False,
                uv_rect=cuff_uv, uv_by_t=bool(cuff_uv))
        fo.loft([ring(0.147, 0.064, 0.084, sleeve_inner, cz=-0.017, drop=0.028), ring(0.154, 0.034, 0.034, sleeve_inner)],
                sides=8, cap_start=False, cap_end=False)
    elif wide and long:   # a full kimono sleeve down to the wrist, its bag hanging deep behind the forearm
        cc = (1.0, 1.0, 1.0) if cuff_uv else sleeve
        X, Z = 1 - (1 - slim) * 1.0, 1 - (1 - slim) * 1.5
        fo.loft([ring(-0.02, 0.085 * X, 0.15 * Z, cc, cz=-0.03 * Z), ring(0.10, 0.088 * X, 0.16 * Z, cc, cz=-0.04 * Z),
                 ring(0.17, 0.088 * X, 0.165 * Z, cc, cz=-0.045 * Z), ring(0.18, 0.082 * X, 0.155 * Z, shade(cc, 0.55), cz=-0.045 * Z)], sides=8, cap_end=False,
                uv_rect=cuff_uv, uv_by_t=bool(cuff_uv))
        fo.loft([ring(0.175, 0.066 * X, 0.13 * Z, sleeve_inner, cz=-0.04 * Z), ring(0.18, 0.03, 0.03, sleeve_inner)], sides=8, cap_start=False, cap_end=False)
    elif wide:   # the sleeve continues past the elbow and opens wide; the bare forearm comes out of it
        fo.loft([ring(-0.02, 0.085, 0.15, sleeve, cz=-0.03), ring(0.08, 0.08, 0.13, sleeve, cz=-0.02),
                 ring(0.10, 0.075, 0.12, shade(sleeve, 0.55), cz=-0.02)], sides=8, cap_end=False)
        fo.loft([ring(0.09, 0.06, 0.1, sleeve_inner), ring(0.1, 0.03, 0.03, sleeve_inner)], sides=8, cap_start=False, cap_end=False)
    if wide:
        # Elbow cap: a rounded wad of sleeve centred on the joint. The upper sleeve and the cuff are
        # rigid tubes; with the arm bent their ends part on the outside of the elbow and read as two
        # cylinders. The cap fills that gap at any bend and hides inside them when the arm is straight.
        ec = shade(sleeve, 0.9)
        fo.loft([ring(-0.09, 0.02, 0.025, ec, cz=-0.012), ring(-0.06, 0.066, 0.085, ec, cz=-0.014),
                 ring(0.0, 0.08, 0.103, ec, cz=-0.016), ring(0.06, 0.066, 0.085, ec, cz=-0.014),
                 ring(0.09, 0.02, 0.025, ec, cz=-0.012)], sides=8)
    arm_col = forearm_cloth or skin
    fo.loft([ring(0.06, 0.036, 0.034, arm_col), ring(0.225, 0.029, 0.029, arm_col)], sides=7)
    # The fist, big as in every 90s fighter so a grip reads at 240p, and closed round the handle: the
    # puppet rolls a gripping forearm so the handle runs along local +z (toward the blade) through the
    # hand point (0, 0.27, 0). Back of the hand from the wrist, then a roll of four curled fingers
    # round the handle (grooves between them), and the thumb closing on the guard side.
    knuckle = shade(skin, 0.7)
    fo.loft([ring(0.21, 0.029, 0.03, skin), ring(0.245, 0.033, 0.047, skin), ring(0.262, 0.034, 0.05, skin)], sides=8)
    zs, cols = [], []
    for k in range(4):                       # each finger 0.022 wide, a 0.004 groove after it
        z0 = -0.05 + k * 0.026
        zs += [z0, z0 + 0.022]
        cols += [skin, knuckle if k < 3 else skin]
    secs = []
    for i, z in enumerate(zs):
        end = i in (0, len(zs) - 1)
        sec = ring(z, 0.031 if end else 0.036, 0.028 if end else 0.033, cols[i])
        sec['cy'] = 0.274
        secs.append(sec)
    fo.loft(secs, sides=8, axis='z')
    fo.tube([(0.0, 0.245, 0.05), (0.0, 0.275, 0.06), (0.0, 0.3, 0.052)], [0.015, 0.014, 0.012], skin, sides=5)   # thumb
    return [up, fo]


def leg_parts(name_suffix, cloth, hem, pleats=True, skin=None, tabi='#ddd8cb', sole='#a8915f', strap='#3a2a20', wraps=None, cord='#d8d0bc', bare=False, uv_rect=None, wrap_uv=None, shin_uv=None, thigh_cloth=None, thigh_uv=None):
    def pleat(ri, k, s):
        base = s['color']
        return shade(base, 0.82) if pleats and k % 2 == 0 else base
    if bare:   # bare legs: thigh and calf shapes in skin, straw sandals, no socks
        th = Part('thigh' + name_suffix)
        # Under a robe the thigh wears the robe's cloth: a static skirt can't follow a wide stance, so a
        # thigh poking through reads as the robe's panel, not bare skin through the fabric.
        tcol = (1.0, 1.0, 1.0) if thigh_uv else (thigh_cloth or cloth)
        if thigh_cloth:
            # Robe: the skirt below the hips is a panel on each thigh (like the hakama's legs), so it moves
            # with the leg and the leg never pokes through; wide enough that the two panels overlap.
            th.loft([ring(-0.05, 0.118, 0.122, tcol), ring(0.12, 0.124, 0.13, tcol), ring(0.30, 0.122, 0.13, tcol, cz=0.005),
                     ring(0.38, 0.118, 0.126, shade(tcol, 0.72), cz=0.008)], sides=10, cap_end=False, uv_rect=thigh_uv, uv_by_t=bool(thigh_uv))
        else:
            th.loft([ring(-0.03, 0.08, 0.085, tcol), ring(0.15, 0.085, 0.09, tcol), ring(0.44, 0.06, 0.062, tcol)], sides=8,
                    uv_rect=thigh_uv, uv_by_t=bool(thigh_uv))
        th_end = (0.06, 0.062)
        sh = Part('shin' + name_suffix)
        sh.loft([ring(-0.02, 0.058, 0.06, cloth), ring(0.12, 0.062, 0.07, cloth, cz=-0.01), ring(0.40, 0.04, 0.042, cloth),
                 ring(0.44, 0.042, 0.042, cloth)], sides=8)
        tabi = '#' + ''.join(f'{int(v * 255):02x}' for v in cloth)
    else:      # hakama legs, pleated
        th = Part('thigh' + name_suffix)
        tc = (1.0, 1.0, 1.0) if uv_rect else cloth
        # Front-to-back the hakama balloons much deeper than it is wide (the target is ~0.4 m deep at
        # the knee, side view); seen from the front it stays fairly narrow.
        th_end = (0.152, 0.19)
        if wraps:
            th.loft([ring(-0.03, 0.125, 0.125, tc), ring(0.14, 0.14, 0.152, tc), ring(0.30, 0.15, 0.18, tc), ring(0.44, 0.155, 0.196, tc)],
                    sides=10, color_fn=pleat, uv_rect=uv_rect)
        else:   # straight hakama (no gaiters): the thigh ends exactly as wide and deep as the shin starts, no step at the knee
            th_end = (0.155, 0.15)
            # The end (and its cap) shaded as a fold: with the knee bent the cap tilts toward the camera and,
            # lit flat with no pleat shading, read as a pale band across the knee.
            th.loft([ring(-0.03, 0.125, 0.125, tc), ring(0.14, 0.14, 0.142, tc), ring(0.30, 0.15, 0.148, tc), ring(0.40, 0.153, 0.15, tc),
                     ring(0.46, 0.155, 0.15, shade(tc, 0.62))], sides=10, color_fn=pleat, uv_rect=uv_rect)
        sh = Part('shin' + name_suffix)
    if bare:
        pass
    elif wraps:
        # Hakama ballooning over the knee and sagging into a rounded blouse, gathered tight a third of
        # the way down the shin; below it, slim wrapped gaiters to the ankle.
        tc = (1.0, 1.0, 1.0) if uv_rect else cloth
        # The blouse hangs toward the back of the leg (target side view), not centred on the shin.
        sh.loft([ring(-0.02, 0.152, 0.196, tc, cz=-0.01), ring(0.035, 0.152, 0.194, tc, cz=-0.022), ring(0.06, 0.142, 0.176, tc, cz=-0.032, drop=0.01),
                 ring(0.085, 0.12, 0.14, tc, cz=-0.03, drop=0.012), ring(0.10, 0.088, 0.084, shade(tc, 0.72), cz=-0.012, drop=0.006),
                 ring(0.11, 0.068, 0.066, shade(tc, 0.6))], sides=10, color_fn=pleat, cap_end=False, uv_rect=shin_uv or uv_rect)
        wr = hexrgb(wraps)
        if wrap_uv:   # banded wrap painted in the atlas
            # The bands are painted (uv by height), so the geometry only needs the taper and the ankle step.
            secs = [ring(0.10 + 0.028 * i, 0.068 - 0.0015 * i - (0.006 if i == 11 else 0), 0.066 - 0.0014 * i - (0.006 if i == 11 else 0), (1.0, 1.0, 1.0)) for i in (0, 4, 8, 10, 11)]
        else:
            secs = [ring(0.20 + 0.025 * i, 0.06 - 0.0021 * i, 0.058 - 0.0019 * i, shade(wr, 0.85) if i % 3 == 1 else wr) for i in range(10)]
        sh.loft(secs, sides=8, uv_rect=wrap_uv, uv_by_t=bool(wrap_uv))
    else:
        sc = (1.0, 1.0, 1.0) if shin_uv else cloth            # with an island, the texture carries the colour (pleats stay vertex shade)
        # The top starts inside the thigh, a little narrower and shaded: its rim (and cap) caught the sky light
        # as a pale arc across a bent knee when it sat flush with the thigh's end.
        sh.loft([ring(-0.06, 0.138, 0.133, shade(sc, 0.6)), ring(0.03, 0.156, 0.15, sc), ring(0.22, 0.17, 0.15, sc, cz=-0.01), ring(0.37, 0.185, 0.145, sc, cz=-0.03),
             ring(0.40, 0.185, 0.145, shade(sc, 0.6) if shin_uv else hem, cz=-0.03)], sides=10, color_fn=pleat, cap_end=False, uv_rect=shin_uv)
        sh.loft([ring(0.395, 0.18, 0.14, shade(cloth, 0.55), cz=-0.03), ring(0.396, 0.04, 0.04, shade(cloth, 0.55))], sides=10, cap_start=False)   # inner hem
    ft = Part('foot' + name_suffix)
    # Feet a touch oversized and pushed forward so the toes show past the hakama hem (PS1 licence).
    ft.loft([dict(t=-0.06, rx=0.04, rz=0.05, cy=0.0, color=hexrgb(tabi)),           # heel/ankle up into the hem
             dict(t=-0.03, rx=0.042, rz=0.045, cy=-0.012, color=hexrgb(tabi)),
             dict(t=0.06, rx=0.052, rz=0.036, cy=-0.032, color=hexrgb(tabi)),
             dict(t=0.16, rx=0.050, rz=0.030, cy=-0.040, color=hexrgb(tabi)),
             dict(t=0.22, rx=0.036, rz=0.022, cy=-0.046, color=hexrgb(tabi))], sides=8, axis='z')
    ft.box((0, -0.064, 0.085), (0.125, 0.034, 0.3), hexrgb(sole))                        # zori sole
    # Hanao (thongs): bands that wrap over the instep, a little proud of the foot so they show on
    # top (they used to sit inside it). Sizes follow the foot loft at that point.
    st = hexrgb(strap)
    for z, rx, rz, cy in ((0.045, 0.0495, 0.0385, -0.027), (0.135, 0.0505, 0.0315, -0.038)):
        ft.loft([dict(t=z - 0.016, rx=rx + 0.008, rz=rz + 0.008, cy=cy, color=st),
                 dict(t=z + 0.016, rx=rx + 0.008, rz=rz + 0.008, cy=cy, color=st)], sides=8, axis='z')
    ft.box((0, cy + rz + 0.004, 0.17), (0.012, 0.01, 0.07), st)                             # toe post up the middle
    # Knee cap: like the elbow cap, a rounded bulge centred on the joint that fills the gap the
    # rigid thigh and shin open on the front of a bent knee, and hides inside them when straight.
    k = th_end
    kc = shade(cloth, 0.62 if not bare else 0.92)
    if not bare and not wraps:   # straight hakama: the cap stays inside the wide shin tube, in the cloth's colour
        k, kc = (0.14, 0.13), shade(cloth, 0.78)   # the painted hakama reads darker than its base colour
    sh.loft([ring(-0.10, k[0] * 0.3, k[1] * 0.3, kc, cz=0.004), ring(-0.06, k[0] * 0.84, k[1] * 0.84, kc, cz=0.005),
             ring(0.0, k[0] * 0.95, k[1] * 0.95, kc, cz=0.006), ring(0.06, k[0] * 0.84, k[1] * 0.84, kc, cz=0.005),
             ring(0.10, k[0] * 0.3, k[1] * 0.3, kc, cz=0.004)], sides=10 if not bare else 8)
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


def scabbard(p, start, end, r, color, handle=None, handle_len=0.2, hilt_part=None):
    """A sheathed sword through the sash. hilt_part: put the hilt (tsuba, wrap, pommel) on another Part."""
    sx, sy, sz = start
    ex, ey, ez = end
    pts = [(sx + (ex - sx) * t, sy + (ey - sy) * t - 0.03 * math.sin(math.pi * t), sz + (ez - sz) * t) for t in (0, 0.33, 0.66, 1)]
    p.tube(pts, r, color, sides=6, flat=0.7)
    if not handle:   # an empty scabbard (its sword is the one in the hand; it slides in here when sheathed): horn mouth collar
        p.tube([(sx, sy, sz), (sx + (pts[1][0] - sx) * 0.08, sy + (pts[1][1] - sy) * 0.08, sz + (pts[1][2] - sz) * 0.08)], r * 1.12, hexrgb('#3b3328'), sides=6)
    p = hilt_part or p
    if handle:
        dx, dy, dz = sx - ex, sy - ey, sz - ez
        ln = math.sqrt(dx * dx + dy * dy + dz * dz)
        ux, uy, uz = dx / ln, dy / ln, dz / ln
        at = lambda d: (sx + ux * d, sy + uy * d, sz + uz * d)
        p.tube([at(0.0), at(0.012)], r * 2.1, hexrgb('#3b3328'), sides=8)                 # tsuba (round guard)
        # Handle wrap: dark cord over pale ray skin reads as bands at 240p.
        n = 6
        for k in range(n):
            a, b = 0.012 + (handle_len - 0.012) * k / n, 0.012 + (handle_len - 0.012) * (k + 1) / n
            p.tube([at(a), at(b)], r * 0.92, handle if k % 2 == 0 else hexrgb('#d9d2c0'), sides=6, flat=0.8)
        p.tube([at(handle_len - 0.005), at(handle_len + 0.008)], r * 0.95, hexrgb('#3b3328'), sides=6)   # pommel cap


def kamon(p, at, normal, r, light, dark):
    """A family crest standing just proud of the cloth: a white disc, a dark ring inside it and a white
    centre, which reads as Sanjuro's ring-round-a-flower at 240p. `normal` points out of the cloth."""
    x, y, z = at
    nx, ny, nz = normal
    for rr, col, off in ((r, light, 0.004), (r * 0.72, dark, 0.006), (r * 0.5, light, 0.008)):
        p.tube([(x, y, z), (x + nx * off, y + ny * off, z + nz * off)], rr, col, sides=10)


# ---------------------------------------------------------------------------------------------
# Musashi

MUSASHI_COSTUMES = {
    # The Samurai trilogy look: cream crested kimono, headband, hakama tucked into gaiters.
    # Samurai II duelist: cream kimono with brown round crests on the sleeves, a brown sleeveless vest with a
    # white yoke dotted in brown and ochre lapels, ochre sash, striped hakama waistband over a blue hakama
    # tucked into gaiters, white headband, neat topknot.
    0: dict(name='Duelist', style='hakama', kimono='#dccdae', crest='#5a3a26', hakama='#38455f', obi='#b08a4a',
            collar='#f0e8d4', hair='#15110e', band='#ece7da', wraps='#3b4a6b', tabi='#2a2a33', vest='#6b3f22', yoke='#efe8d8',
            lapel='#b4893e', cord='#3a2a24', neat=True, skin='#b07e42', head_scale=0.86, head_lift=0.018, painted=True),
    # Wild youth (Samurai I: Takezo before he becomes Musashi): a dark brown robe with a pale leaf print,
    # black obi, bare shins, untidy hair, no headband. Same head as the duelist (the face projection fits).
    3: dict(name='Wild Youth', style='robe', kimono='#4e4237', motif='#a99c86', hakama='#4e4237', obi='#161514',
            collar='#3a3129', hair='#141110', skin='#b07e42', head_scale=0.86, head_lift=0.018, painted=True, print=True),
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
    paint = bool(c.get('paintable'))                            # flat colours in texture islands, so paint.html can paint every garment
    kt = (1.0, 1.0, 1.0) if c.get('print') or paint else kimono   # printed robe: the texture carries the colour (the obi stays dark)
    ob = (1.0, 1.0, 1.0) if paint else obi
    if paint:
        # Torso island (top-right quarter, TORSO_UV): u runs round the body (0.25 front, 0.75 back), v is linear in
        # height from the loft top (0.59, y 64) to its bottom (-0.02, y 128). The obi band is painted in.
        TY = lambda tt: 64 + (0.59 - tt) / 0.61 * 64
        atlas.fill(64, 64, 64, 64, kimono)
        atlas.fill(64, TY(0.135), 64, TY(0.0) - TY(0.135), obi)
        atlas.fill(64, TY(0.135), 64, 0.6, shade(obi, 1.35))     # a pale edge on the obi's top fold
    top = [ring(0.42, 0.205, 0.114, kt), ring(0.48, 0.195, 0.102, kt, cz=-0.01), ring(0.53, 0.090, 0.075, kt, cz=-0.02)] if 'vest' in c else [
        # No vest wings to make the shoulders: a broad, square shoulder line out to the sleeves, then in to the collar.
        ring(0.42, 0.215, 0.12, kt), ring(0.50, 0.228, 0.112, kt, cz=-0.01), ring(0.56, 0.205, 0.10, kt, cz=-0.016),
        ring(0.59, 0.12, 0.086, kt, cz=-0.02)]
    t.loft([ring(-0.02, 0.17, 0.13, kt), ring(0.03, 0.175, 0.135, ob), ring(0.13, 0.175, 0.135, ob),
            ring(0.14, 0.175, 0.133, kt), ring(0.30, 0.200, 0.128, kt)] + top, sides=12,
           uv_rect=PATTERN_UV if c.get('print') else ((0.5, 0.5, 1.0, 1.0) if paint else None), uv_by_t=bool(c.get('print') or paint))   # inside the vest
    if 'vest' in c:
        # Vest texture in the atlas's top-right quarter (see lib.loft for how a rect wraps a loft).
        # Layout follows concept-duelist-front/side/back. The rect is u: 64 + 64 * f (f = 0 at +x, 0.25 front,
        # 0.75 back) and v: Y(t), linear in height (uv_by_t). Near the front one unit is ~2.4 cm across and
        # ~0.9 cm down, so round things are painted as tall ellipses (ASPECT).
        vest, yoke, lapel, crest = hexrgb(c['vest']), hexrgb(c['yoke']), hexrgb(c['lapel']), hexrgb(c['crest'])
        V_LO, V_HI = -0.07, 0.645
        Y = lambda tt: 64 + (V_HI - tt) / (V_HI - V_LO) * 64
        ASPECT = 2.4
        atlas.fill(64, 64, 64, 64, vest)
        # Shoulder patches: cream squares dotted brown, two at the front beside the lapels, two on the back.
        def patch(x0, x1, cols):
            atlas.fill(x0, Y(0.6), x1 - x0, Y(0.37) - Y(0.6), yoke)    # from the shoulder shelf down (target: high on the vest)
            w = (x1 - x0) / cols
            for row, yy in enumerate((Y(0.495), Y(0.415))):   # both rows below the shelf (0.525 up faces the sky)
                for k in range(cols - row % 2):
                    atlas.ellipse(x0 + w * (k + 0.5 + 0.5 * (row % 2)), yy, 0.85, 0.85 * ASPECT, crest)
        patch(66.5, 74.6, 3)
        patch(85.4, 93.5, 3)
        patch(98.5, 108.5, 4)
        patch(115.5, 125.5, 4)
        # The open front at u = 0.25 (x = 80): cream kimono between wide ochre lapels that run from the
        # shoulders to the sash, narrowing toward the waist. A white under-collar edges them down to the V.
        FX = 80
        steps = 48
        for i in range(steps):
            tt = V_HI - (V_HI - 0.0) * i / steps
            y0, y1 = Y(tt), Y(tt - (V_HI - 0.0) / steps) + 0.05
            k = (V_HI - tt) / (V_HI - 0.12)
            hw = 3.0 - 2.2 * min(k, 1.0)                     # half-width of the kimono gap: a deep V
            lw = 1.5                                         # lapel width
            atlas.fill(FX - hw, y0, 2 * hw, y1 - y0, kimono)
            atlas.fill(FX - hw - lw, y0, lw, y1 - y0, lapel)
            atlas.fill(FX + hw, y0, lw, y1 - y0, lapel)
            atlas.fill(FX - hw - lw - 0.4, y0, 0.4, y1 - y0, shade(lapel, 0.7))       # outer edge shadow
            atlas.fill(FX + hw + lw, y0, 0.4, y1 - y0, shade(lapel, 0.7))
            if tt > 0.3:                                     # crossed under-collar (left over right) down to the V
                v = (tt - 0.3) / (V_HI - 0.3)
                atlas.fill(FX - hw, y0, 0.7, y1 - y0, collar)
                atlas.fill(FX + hw - 0.7, y0, 0.7, y1 - y0, collar)
                atlas.fill(FX - hw + (2 * hw) * (1 - v) * 0.5, y0, 0.5, y1 - y0, shade(kimono, 0.8))   # crossing fold
        atlas.mottle(64, 64, 64, 64, 0.08, seed=5)
        W = (1.0, 1.0, 1.0)
        # Hangs below the sash; the hem is cut lower at the back (drop).
        # The top is a kataginu: stiff wings standing out over the shoulders as a flat shelf (the target's
        # front view: +-0.29 m at the shoulder line, rising steeply to the collar), set back in profile.
        # The sleeves come out from under the wing tips.
        vr = t.loft([ring(V_LO, 0.208, 0.162, W, drop=0.06), ring(0.0, 0.2, 0.155, W), ring(0.12, 0.196, 0.152, W),
                     ring(0.30, 0.215, 0.146, W), ring(0.40, 0.222, 0.138, W), ring(0.47, 0.228, 0.127, W, cz=-0.010),
                     ring(0.525, 0.262, 0.122, W, cz=-0.024), ring(0.560, 0.290, 0.112, W, cz=-0.032),
                     ring(0.576, 0.280, 0.104, W, cz=-0.034), ring(0.598, 0.180, 0.094, W, cz=-0.034),
                     ring(V_HI, 0.096, 0.080, W, cz=-0.028)],
                    sides=12, cap_start=False, cap_end=False, uv_rect=(0.5, 0.5, 1.0, 1.0), uv_by_t=True)
        for rg in vr[-4:-1]:                                 # wing tips flare up a little: the kataginu point
            for v in rg:
                gx = abs(v.co.x)
                if gx > 0.2:
                    v.co.z += (gx - 0.2) * 0.2              # blender z = game y
        # Vest collar: an ochre band standing round the back of the neck, sinking into the lapels at the front.
        # Collar: the ochre vest collar stands up round the neck to just under the jaw, dipping at the
        # front into the lapels; inside it the white kimono collar crosses at the throat.
        t.loft([ring(0.612, 0.086, 0.088, lapel, cz=-0.022, drop=0.05), ring(0.672, 0.070, 0.072, lapel, cz=-0.026, drop=0.05)],
               sides=10, cap_start=False, cap_end=False)
        t.loft([ring(0.612, 0.074, 0.076, collar, cz=-0.020, drop=0.035), ring(0.655, 0.062, 0.064, collar, cz=-0.024, drop=0.035)],
               sides=10, cap_start=False, cap_end=False)
        # The sash: a thick wrap of blue and grey cloth over the vest (atlas rect x 64-112, y 16-32), knotted
        # at the front just to the wearer's left, ends hanging over the hakama.
        sash_b, sash_g = hexrgb(c.get('sash', '#4d6a96')), hexrgb(c.get('sash2', '#c9cdcf'))
        for i in range(96):
            x = 64 + i * 0.5
            slope = 1.2 * ((i / 96 * 3) % 1)                 # wraps spiral slightly round the waist
            bands = ((16, 19.2, sash_g), (19.2, 23.6, sash_b), (23.6, 26.8, sash_g), (26.8, 31, sash_b), (31, 32, sash_g))
            for (a, b, col) in bands:
                a2, b2 = (a + slope if a > 16 else a), (b + slope if b < 32 else b)
                atlas.fill(x, a2, 0.5, b2 - a2, col)
                if a > 16:
                    atlas.fill(x, a2, 0.5, 0.5, shade(col, 0.72))
        atlas.mottle(64, 16, 48, 16, 0.06, seed=7)
        SASH = (64 / 128, 16 / 128, 112 / 128, 32 / 128)
        t.loft([ring(-0.05, 0.205, 0.16, W), ring(-0.036, 0.218, 0.172, W), ring(0.15, 0.214, 0.17, W), ring(0.164, 0.2, 0.156, W)],
               sides=12, cap_start=False, cap_end=False, uv_rect=SASH, uv_by_t=True)
        if not c.get('painted'):   # with projected paint the knot is in the texture; geometry would double it
            t.box((-0.045, 0.05, 0.178), (0.12, 0.095, 0.05), sash_g, rot=(0, 0, 0.2))                               # knot
            t.box((-0.045, 0.05, 0.2), (0.04, 0.1, 0.012), sash_b, rot=(0, 0, 0.2))                              # band over it
            t.tube([(-0.06, 0.03, 0.19), (-0.075, -0.06, 0.196), (-0.085, -0.15, 0.19)], [0.028, 0.026, 0.024], sash_g, sides=4, flat=0.35)
            t.tube([(-0.025, 0.03, 0.194), (-0.012, -0.05, 0.2), (-0.002, -0.12, 0.194)], [0.026, 0.024, 0.022], sash_b, sides=4, flat=0.35)
    if 'crest' in c and 'vest' not in c:
        crest = hexrgb(c['crest'])
        spots = ((0.11, 0.36, 1), (-0.11, 0.36, 1), (0.0, 0.38, -1), (0.12, 0.22, 1), (-0.13, 0.22, 1))
        if style == 'robe' or c.get('crests') == 'five':
            spots = ((0.11, 0.38, 1), (-0.11, 0.38, 1), (0.0, 0.40, -1))     # formal: chest and back only, smaller
        for (x, y, z) in spots:
            zz = z * 0.136
            if c.get('crests') == 'five':
                kamon(t, (x, y, zz), (0, 0, z), 0.026, crest, kimono)
            else:
                t.tube([(x, y, zz - z * 0.006), (x, y, zz + z * 0.006)], 0.032 if style != 'robe' else 0.024, crest, sides=8)  # kamon
    # Neck: thick, a fighter's; its back continues the flat back of the head (head origin is 0.17 above
    # the torso top, so 0.64 here is 8 cm under the head centre).
    t.loft([ring(0.50, 0.070, 0.078, skin, cz=-0.022), ring(0.60, 0.058, 0.060, skin, cz=-0.020),
            ring(0.67, 0.050, 0.052, skin, cz=-0.030)], sides=8)                # top tucked inside the jaw and hair
    if 'vest' not in c:   # the robe's collar band standing round the neck, lower at the front (hides most of the neck)
        cb = shade(kimono, 0.62)
        t.loft([ring(0.575, 0.092, 0.092, cb, cz=-0.022, drop=0.06), ring(0.64, 0.074, 0.076, cb, cz=-0.026, drop=0.06)],
               sides=10, cap_start=False, cap_end=False)
    # Crossed collar (left over right): an inner white collar and the kimono's dark edge band.
    for side, col, off in [] if 'vest' in c else ((1, collar, 0.0), (-1, collar, 0.0), (1, shade(kimono, 0.6), 0.03), (-1, shade(kimono, 0.6), 0.03)):
        if c.get('v_collar'):
            # A V at the throat: the pale under-collar shows only above the crossing; the kimono's edge on
            # one side carries on down across the chest to the sash (left over right).
            if col is collar or side < 0:
                pts = [(side * (0.06 + off), 0.55, 0.07), (side * (0.032 + off * 0.6), 0.44, 0.122), (side * off * 0.3, 0.33, 0.136)]
            else:
                pts = [(side * (0.06 + off), 0.55, 0.07), (side * (0.032 + off * 0.6), 0.44, 0.122), (side * off * 0.3, 0.33, 0.136), (-0.07, 0.17, 0.137)]
        else:
            pts = [(side * (0.055 + off), 0.53, 0.06), (side * (0.02 + off * 0.5), 0.40, 0.125), (-side * (0.05 - off), 0.17, 0.135)]
        t.tube(pts, 0.022, col, sides=4, flat=0.35)
    if 'vest' not in c:
        t.box((0.07, 0.08, 0.13), (0.1, 0.05, 0.03), shade(obi, 1.4), rot=(0, 0, 0.3))       # obi knot fold
    parts.append(t)

    # Pelvis: the top of the hakama (pleated skirt) and two swords at the left hip.
    pattern = None
    if 'vest' in c:
        # Sleeve fabric (bottom-left quarter, PATTERN_UV): cream with family crests (a ring round three dots)
        # in pairs down the outer front and outer back of each sleeve. Both arms share one mesh, so the
        # columns sit symmetric about the front (f = 0.25) and back (f = 0.75). The upper arm maps
        # t -0.07..0.30 onto y 64..0 (uv_by_t); one unit is ~1.2 cm across and ~0.58 cm down.
        atlas.fill(0, 0, 64, 64, kimono)
        cr = hexrgb(c['crest'])
        SY = lambda tt: 64 * (0.30 - tt) / 0.37
        for f in (0.1, 0.4, 0.6, 0.9):
            for tt in (0.07, 0.215):
                x, y, rx, ry = 64 * f, SY(tt), 4.1, 8.2
                atlas.ellipse(x, y, rx, ry, cr)
                atlas.ellipse(x, y, rx * 0.76, ry * 0.76, kimono)
                for (dx, dy) in ((0, 0.4), (-0.35, -0.2), (0.35, -0.2)):
                    atlas.ellipse(x + dx * rx, y + dy * ry, rx * 0.27, ry * 0.27, cr)
    gaiter_uv = thigh_uv = shin_uv = None
    if paint:
        # Paintable islands, flat colour (the same layout as Musashi's duelist): sleeves bottom-left quarter,
        # long sleeve below the elbow x 112-128 y 16-32, hakama: pelvis x 64-128 y 48-64, thigh x 64-96 y 32-48,
        # shin x 96-128 y 32-48 (both legs share theirs).
        atlas.fill(0, 0, 64, 64, kimono)
        atlas.fill(112, 16, 16, 16, kimono)
        atlas.fill(64, 32, 64, 32, hakama)
        pattern = (64 / 128, 48 / 128, 1.0, 64 / 128)
        thigh_uv, shin_uv = (64 / 128, 32 / 128, 96 / 128, 48 / 128), (96 / 128, 32 / 128, 1.0, 48 / 128)
    if 'vest' in c:
        atlas.mottle(0, 0, 64, 64, 0.07, seed=3)
        atlas.fill(112, 16, 16, 16, kimono)                  # cuff island (CUFF_UV)
        atlas.mottle(112, 16, 16, 16, 0.07, seed=4)
        # Hakama cloth (bottom-right, x 64-128 y 32-64): mottled blue; pleat shading comes from vertex colours.
        atlas.fill(64, 32, 64, 32, hakama)
        atlas.mottle(64, 32, 64, 32, 0.13, seed=11)
        # Separate islands so each piece can take its own projected paint (see project.py):
        # pelvis x 64-128 y 48-64, thigh x 64-96 y 32-48, shin x 96-128 y 32-48 (both legs share theirs).
        pattern = (64 / 128, 48 / 128, 1.0, 64 / 128)
        thigh_uv, shin_uv = (64 / 128, 32 / 128, 96 / 128, 48 / 128), (96 / 128, 32 / 128, 1.0, 48 / 128)
        # Gaiters (x 64-112 y 0-16): cloth strips wound diagonally, light and dark bands.
        wr = hexrgb(c.get('wraps', c['hakama']))
        for i in range(96):
            x = 64 + i * 0.5
            for j in range(32):
                yy = j * 0.5
                band = int((yy + i * 0.5 * 0.12) / 2.7) % 2
                atlas.fill(x, yy, 0.5, 0.5, shade(wr, 1.12) if band else shade(wr, 0.86))
        atlas.mottle(64, 0, 48, 16, 0.08, seed=13)
        gaiter_uv = (64 / 128, 0.0, 112 / 128, 16 / 128)
    if 'motif' in c:
        paint_motif(atlas, kimono if c.get('print') else hakama, hexrgb(c['motif']))
        pattern = PATTERN_UV
    pv = Part('pelvis')
    if style == 'hakama':
        hc = (1.0, 1.0, 1.0) if pattern else hakama
        pv.loft([ring(0.06, 0.168, 0.128, hc), ring(-0.02, 0.185, 0.138, hc), ring(-0.11, 0.21, 0.155, hc),
                 ring(-0.17, 0.215, 0.16, shade(hc, 0.85))], sides=12, cap_end=False, uv_rect=pattern,
                color_fn=lambda ri, k, s: shade(s['color'], 0.84) if k % 2 == 0 else s['color'])
        if c.get('ties'):   # the hakama's front ties: knotted at the waist, two ends hanging down the front
            tc = hexrgb(c['ties'])
            pv.box((0.0, 0.035, 0.14), (0.07, 0.035, 0.03), tc)
            for sx in (-1, 1):
                pv.tube([(sx * 0.018, 0.03, 0.142), (sx * 0.026, -0.08, 0.15), (sx * 0.03, -0.2, 0.158)], [0.011, 0.011, 0.01], tc, sides=4, flat=0.4)
    elif style == 'robe':
        # Kimono skirt to below the knee; the front panels overlap in a line down the front.
        kc = (1.0, 1.0, 1.0) if c.get('print') else kimono
        # Only the hips: below them the robe is a panel on each thigh (leg_parts thigh_cloth), so it follows the legs.
        pv.loft([ring(0.06, 0.172, 0.132, kc), ring(-0.10, 0.195, 0.15, kc), ring(-0.25, 0.212, 0.165, shade(kc, 0.85))],
                sides=12, cap_end=False, uv_rect=PATTERN_UV if c.get('print') else None, uv_by_t=bool(c.get('print')))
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
    # No hilt on the katana's scabbard: the katana itself is the one in the hand (and slides in here when
    # sheathed); a baked hilt read as a second sword at the hip.
    scabbard(pv, (-0.17, 0.05, 0.15), (-0.21, -0.4, -0.44), 0.024, hexrgb('#141414'))
    # The wakizashi's hilt is its own part (authored in pelvis space, the game puts it on the pelvis
    # bone) so it can leave the empty scabbard once it has been thrown (Ruleset.throws).
    wk = Part('wakizashi')
    scabbard(pv, (-0.19, 0.03, 0.12), (-0.22, -0.22, -0.24), 0.02, hexrgb('#2b1d14'), handle=hexrgb('#1f2433'), handle_len=0.13, hilt_part=wk)
    parts.append(pv)
    parts.append(wk)

    # Head, after Mifune: heavy low brows and a scowl, stubble, a strong jaw; thick untidy hair swept
    # back into a bound topknot (chasen) with loose strands, held by the headband.
    atlas.fill(0, 64, 64, 64, skin)                          # the face region starts as plain skin
    if not c.get('plain_face'):   # plain_face: the projected face fades into plain skin (no painted fallback features)
        paint_face(atlas, skin, brow='#120e0b', stubble='#7a5a44', scowl=1.1)
    h = Part('head')
    U = 1.0 / c.get('head_scale', 1.0)                      # head numbers below are final metres
    ronin = c.get('ronin_head')
    if ronin:   # hair painted on a skull fitted to the target (RONIN_HEAD): no shell, a true hairline
        final = (c.get('head_lift', 0.0) * U, c.get('head_scale', 1.0))
        scalp = ronin_scalp(hair, skin)
        paint_wrap_scalp(atlas, RONIN_HEAD, U, final, scalp)
        head_base(h, skin, jaw=1.0, wrap=True, unit=U, profile=RONIN_HEAD, scalp=(scalp, final))
    else:
        head_base(h, skin, jaw=1.0, wrap=bool(c.get('painted')), hair=hair if 'band' in c else None, unit=U, hairline=0.070 * U)
    # A section given by its front and back edge (final metres), so silhouettes can be typed in.
    R = lambda y, rx, front, back, col, **kw: ring(y * U, rx * U, (front - back) / 2 * U, col, cz=(front + back) / 2 * U, **{k: v * U for k, v in kw.items()})
    rnd = lib.seeded(7)
    # Hair: a cap hugging the skull (the mockup's is close-cropped at the sides), fuller at the back,
    # with the hairline behind the brow so the face reads in profile.
    # Behind the ears at the sides (the profile shows cheek, ear and sideburn), a low crown on top.
    # Flat at the back and on top, as on the target: the back of the head drops straight into the neck.
    # By the ear the shell's front edge sits well inside the skull (hidden), so its surface comes out
    # of the head right behind the ear, as on the target, not a few centimetres further back.
    if not ronin:
      h.loft([R(-0.050, 0.054, -0.040, -0.097, shade(hair, 0.9)), R(-0.030, 0.068, 0.010, -0.099, hair),
            R(-0.010, 0.072, 0.020, -0.100, hair), R(0.010, 0.074, 0.022, -0.101, hair),
            R(0.036, 0.074, 0.026, -0.102, hair),                                    # right behind the ear
            R(0.045, 0.072, 0.074, -0.103, hair), R(0.080, 0.067, 0.082, -0.104, hair),
            R(0.105, 0.060, 0.098, -0.103, hair), R(0.122, 0.050, 0.075, -0.101, hair),
            R(0.133, 0.036, 0.050, -0.095, hair)], sides=12, cap_start=False)
    if not c.get('neat'):                                    # swept-back clumps: an untidy, hand-cut silhouette
        for i in range(12):
            a = rnd.uniform(-1.9, 1.9) + 3.14159             # top and back
            by = rnd.uniform(0.04, 0.15)
            bx, bz = math.sin(a) * 0.1, math.cos(a) * 0.1 - 0.02
            tip = (bx * 1.25, by + rnd.uniform(-0.02, 0.03), bz * 1.3 - rnd.uniform(0.03, 0.07))
            h.cone((bx * 0.9, by, bz * 0.9), tip, rnd.uniform(0.035, 0.05), shade(hair, rnd.uniform(0.85, 1.1)), sides=4,
                   tip_color=shade(hair, 1.35))
    # The topknot: a round bun on the crown, leaning back, tied at its base with a pale cord.
    # Smaller than it was and set back on the crown, as in the films and the PS1 target.
    if ronin:   # the target's bun sits on the back of the crown and leans back, tied at its base
        h.tube([(0, 0.128 * U, -0.040 * U), (0, 0.138 * U, -0.054 * U), (0, 0.148 * U, -0.068 * U), (0, 0.154 * U, -0.086 * U),
                (0, 0.149 * U, -0.104 * U), (0, 0.139 * U, -0.112 * U)],
               [0.015 * U, 0.017 * U, 0.023 * U, 0.028 * U, 0.022 * U, 0.009 * U], hair, sides=8)
        h.tube([(0, 0.137 * U, -0.052 * U), (0, 0.142 * U, -0.059 * U)], 0.019 * U, hexrgb('#cfc4a8'), sides=6)      # cord binding
    else:
        h.tube([(0, 0.126 * U, -0.040 * U), (0, 0.136 * U, -0.045 * U), (0, 0.146 * U, -0.055 * U), (0, 0.152 * U, -0.070 * U), (0, 0.149 * U, -0.086 * U)],
               [0.022 * U, 0.031 * U, 0.034 * U, 0.029 * U, 0.014 * U], hair, sides=7)
        h.tube([(0, 0.128 * U, -0.041 * U), (0, 0.134 * U, -0.043 * U)], 0.021 * U, hexrgb('#cfc4a8'), sides=6)          # cord binding
    if c.get('sprigs'):
        # Sanjuro's untidy hair: loose sprigs sticking out over the ears and at the temples, and the end
        # of the topknot splayed into a short brush. Thin cones, so they read in silhouette.
        for (bx, by, bz, tx, ty, tz) in ((0.064, 0.035, -0.010, 0.094, 0.048, -0.012), (0.066, 0.055, -0.030, 0.095, 0.075, -0.040),
                                          (0.060, 0.020, 0.010, 0.088, 0.010, 0.012), (0.050, 0.090, -0.060, 0.072, 0.112, -0.080)):
            for sx in (-1, 1):
                h.cone((sx * bx * U, by * U, bz * U), (sx * tx * U, ty * U, tz * U), 0.009 * U, hair, sides=3, tip_color=shade(hair, 1.3))
        brush = ((0, 0.150, -0.100), ((0.0, 0.166, -0.120), (0.014, 0.156, -0.124), (-0.014, 0.156, -0.124))) if ronin else \
                ((0, 0.149, -0.086), ((0.0, 0.163, -0.098), (0.010, 0.158, -0.100), (-0.010, 0.158, -0.100)))
        for (tx, ty, tz) in brush[1]:
            h.cone(tuple(v * U for v in brush[0]), (tx * U, ty * U, tz * U), 0.006 * U, hair, sides=3, tip_color=shade(hair, 1.3))
    if 'band' in c:                                          # hachimaki: low across the brow, knotted behind
        band = hexrgb(c['band'])
        # Hugging the head, sloping down to the knot at the back. The tails are not modelled: the game
        # animates them as cloth (see src/render/ribbons.ts), anchored at the knot.
        # A rolled cloth band: low on the forehead just above the brows, rising toward the back (drop > 0
        # puts the front lower), and closing onto the head top and bottom so no gap or inside shows.
        # Sloping down from the brow to a low knot at the back, as on the target (drop < 0).
        h.loft([R(0.048, 0.067, 0.103, -0.107, shade(band, 0.8), drop=-0.018),
                R(0.055, 0.073, 0.109, -0.112, band, drop=-0.018),
                R(0.074, 0.074, 0.109, -0.112, band, drop=-0.018),
                R(0.082, 0.068, 0.101, -0.106, shade(band, 0.85), drop=-0.018)], sides=12, cap_start=False, cap_end=False)
        # The knot at the back of the band: a wrapped centre and two short bow loops; the game hangs the
        # animated tails from it (CharacterLook.ribbons anchor).
        k = shade(band, 0.88)
        h.box((0, 0.048 * U, -0.114 * U), (0.026 * U, 0.024 * U, 0.018 * U), k)
        for sx in (-1, 1):
            h.tube([(sx * 0.008 * U, 0.048 * U, -0.116 * U), (sx * 0.024 * U, 0.057 * U, -0.120 * U), (sx * 0.031 * U, 0.051 * U, -0.116 * U)],
                   [0.010 * U, 0.011 * U, 0.007 * U], band, sides=5, flat=0.6)
    # (No modelled sideburns: the face painting has them; a box on top made a second pair.)
    for v in h.bm.verts:
        v.co.z += c.get('head_lift', 0.0) * U                # the face sits higher on the neck (blender z = game y)
        v.co *= c.get('head_scale', 1.0)                     # heroic proportions: a smaller head
    parts.append(h)

    for s in ('L', 'R'):
        arm = arm_parts(s, kimono, shade(kimono, 0.45), skin, short='vest' in c, sleeve_uv=PATTERN_UV if ('vest' in c or c.get('print') or paint) else None,
                         cuff_uv=CUFF_UV if ('vest' in c or paint) else None, long=bool(c.get('long_sleeves')), slim=c.get('sleeve_slim', 1.0))
        if c.get('crests') == 'five':   # one crest on the back of each sleeve
            sz_ = 1 - (1 - c.get('sleeve_slim', 1.0)) * 1.5           # follows the sleeve's depth (arm_parts slim)
            kamon(arm[0], (0.0, 0.14, -(0.092 * sz_ + 0.010)), (0, 0, -1), 0.024, hexrgb(c['crest']), kimono)
        parts += arm
        if style == 'hakama':
            parts += leg_parts(s, hakama, shade(hakama, 0.6), wraps=c.get('wraps'), tabi=c.get('tabi', c.get('wraps', '#ddd8cb')), sole='#b8893e', strap='#a87a34', uv_rect=thigh_uv or pattern, shin_uv=shin_uv, wrap_uv=gaiter_uv)
        else:
            parts += leg_parts(s, skin, skin, bare=True, sole='#c2a66a', strap='#8a6a3a',
                               thigh_cloth=kimono if style == 'robe' else None, thigh_uv=PATTERN_UV if style == 'robe' and c.get('print') else None)

    w = Part('weapon')
    katana(w)
    parts.append(w)
    return parts, skin


# ---------------------------------------------------------------------------------------------
# Yojimbo (homage to Kurosawa's nameless ronin, Sanjuro). Target: reference/yojimbo/ps1-ronin-* (Gemini).
# Flat, readable colour (no cloth projection; only the face is projected): a dark kimono with five white
# crests (chest pair, mid-back, back of each sleeve) over faded pale hakama with the ties hanging, bare
# feet in straw zori, messy hair with loose sprigs and a splayed topknot, stubble, no headband.
# Built with Musashi's pieces: the long straight hakama is his hakama style without gaiters.

YOJIMBO_COSTUMES = {
    0: dict(name='Ronin', neat=True, long_sleeves=True, v_collar=True, style='hakama', kimono='#2b2d33', crest='#e4dfd2', crests='five', hakama='#8e948a', obi='#1c1d22',
            ties='#26272d', collar='#9d9480', hair='#141110', tabi='#a87b56', skin='#a87b56', sprigs=True, plain_face=True, paintable=True, sleeve_slim=0.9,
            head_scale=0.86, head_lift=0.018, painted=True, ronin_head=True),
    # Player 2 in a mirror match: the same man in dark navy.
    1: dict(name='Ronin (navy)', neat=True, long_sleeves=True, v_collar=True, style='hakama', kimono='#262c3e', crest='#e4dfd2', crests='five', hakama='#8e948a', obi='#1c1d22',
            ties='#26272d', collar='#9d9480', hair='#141110', tabi='#a87b56', skin='#a87b56', sprigs=True, plain_face=True, paintable=True, sleeve_slim=0.9,
            head_scale=0.86, head_lift=0.018, painted=True, ronin_head=True),
}


def yojimbo(atlas, c):
    return musashi(atlas, c)


# ---------------------------------------------------------------------------------------------
# Ninja (homage to Fūma Kotarō, the Fūma clan's leader: historical caricature). Built from the shared
# pieces, flat readable colour, no projection: a hood and mask with only an eye slit (so no face
# texture to fit), a fitted jacket with tight sleeves and arm guards, a dark red sash (the one colour
# the film look keeps), trousers bound into gaiters, split-toe tabi, an empty scabbard across the back
# and a kunai at the hip (the 'wakizashi' part: thrown first, Ruleset.throws).

NINJA_COSTUMES = {
    0: dict(name='Shadow', jacket='#262830', trousers='#262830', hood='#1b1c22', obi='#7a1a1c', gaiters='#34363e', guard='#3c3a3a',
            tabi='#18181c', skin='#9c7656', eye='#0e0c0b'),
    # Player 2 in a mirror match: ash grey with an indigo sash.
    1: dict(name='Ash', jacket='#5d5f64', trousers='#5d5f64', hood='#46484e', obi='#2c3a66', gaiters='#6c6e73', guard='#3c3a3a',
            tabi='#2a2a2e', skin='#9c7656', eye='#0e0c0b'),
}


def ninjato(p, wrap='#1a1a1e', wrap_light='#6e6a62', guard='#222226', steel='#c9ced6'):
    """Straight short sword: a cord-wrapped handle, a big square tsuba, a straight blade with a chisel tip."""
    bands = []
    for i in range(8):
        t = -0.24 + 0.24 * i / 7
        bands.append(ring(t, 0.016, 0.02, hexrgb(wrap) if i % 2 else hexrgb(wrap_light)))
    p.loft(bands, sides=6)
    p.loft([ring(-0.255, 0.019, 0.023, hexrgb(guard)), ring(-0.238, 0.019, 0.023, hexrgb(guard))], sides=6)   # kashira
    p.box((0, 0.026, 0), (0.085, 0.014, 0.085), hexrgb(guard))                                          # square tsuba
    p.loft([ring(0.033, 0.010, 0.019, hexrgb('#8a7a5a')), ring(0.052, 0.009, 0.018, hexrgb('#8a7a5a'))], sides=6)   # habaki
    p.tube([(0, 0.052, 0), (0, 0.052 + NINJATO_BLADE * 0.5, 0), (0, 0.052 + NINJATO_BLADE, 0)], [0.017, 0.016, 0.014], hexrgb(steel), sides=4, flat=0.38, up=(1, 0, 0))
    p.cone((0, 0.052 + NINJATO_BLADE, 0), (0, 0.052 + NINJATO_BLADE + 0.045, -0.008), 0.012, hexrgb(steel), sides=4)   # chisel tip


NINJATO_BLADE = 0.52


def ninja(atlas, c):
    skin, hood = hexrgb(c['skin']), hexrgb(c['hood'])
    jacket, trousers, obi = hexrgb(c['jacket']), hexrgb(c['trousers']), hexrgb(c['obi'])
    gaiters, guard = hexrgb(c['gaiters']), hexrgb(c['guard'])
    parts = []

    # Torso: a fitted jacket (narrower than the samurai's kimono), the sash, a crossed collar, the back scabbard.
    t = Part('torso')
    t.loft([ring(-0.02, 0.165, 0.125, jacket), ring(0.03, 0.17, 0.13, obi), ring(0.12, 0.17, 0.13, obi),
            ring(0.13, 0.17, 0.128, jacket), ring(0.30, 0.19, 0.122, jacket), ring(0.42, 0.2, 0.115, jacket),
            ring(0.50, 0.205, 0.105, jacket, cz=-0.01), ring(0.56, 0.185, 0.095, jacket, cz=-0.016), ring(0.59, 0.11, 0.08, jacket, cz=-0.02)], sides=12)
    t.box((0.06, 0.075, 0.128), (0.09, 0.045, 0.03), shade(obi, 1.3), rot=(0, 0, 0.3))                 # sash knot
    t.tube([(0.07, 0.08, 0.135), (0.085, -0.02, 0.14), (0.09, -0.11, 0.135)], [0.022, 0.02, 0.018], obi, sides=4, flat=0.35)   # sash end
    for side, col, off in ((1, shade(jacket, 0.62), 0.0), (-1, shade(jacket, 0.62), 0.0)):
        t.tube([(side * 0.055, 0.53, 0.06), (side * 0.02, 0.40, 0.118), (-side * 0.05, 0.17, 0.128)], 0.02, col, sides=4, flat=0.35)
    # The hood's cloth runs down into the collar: the neck is hood, not skin.
    t.loft([ring(0.50, 0.072, 0.08, hood, cz=-0.022), ring(0.60, 0.062, 0.064, hood, cz=-0.02),
            ring(0.67, 0.054, 0.056, hood, cz=-0.03)], sides=8)
    # Ninjatō scabbard across the back, mouth over the right shoulder (the sword is the one in the hand), and its strap.
    scabbard(t, (0.13, 0.66, -0.15), (-0.17, 0.08, -0.16), 0.024, hexrgb('#141414'))
    t.tube([(0.16, 0.5, 0.07), (0.02, 0.33, 0.128), (-0.15, 0.16, 0.12)], 0.012, hexrgb('#3a2c22'), sides=4, flat=0.4)   # strap over the chest
    parts.append(t)

    # Pelvis: the top of the trousers (slim, not a hakama skirt) and the kunai at the left hip.
    pv = Part('pelvis')
    pv.loft([ring(0.06, 0.165, 0.125, trousers), ring(-0.03, 0.172, 0.13, trousers), ring(-0.12, 0.18, 0.135, shade(trousers, 0.88))],
            sides=12, cap_end=False, color_fn=lambda ri, k, s: shade(s['color'], 0.86) if k % 2 == 0 else s['color'])
    wk = Part('wakizashi')
    scabbard(pv, (-0.17, 0.03, 0.10), (-0.19, -0.13, 0.0), 0.016, hexrgb('#2b1d14'), handle=hexrgb('#1a1a1e'), handle_len=0.09, hilt_part=wk)
    wk.tube([(-0.17 + 0.0, 0.03 + 0.105, 0.10 + 0.064), (-0.17, 0.03 + 0.125, 0.10 + 0.076)], 0.016, hexrgb('#5a5a60'), sides=6)   # kunai ring
    parts.append(pv)
    parts.append(wk)

    # Head: the skull in hood cloth; the face texture is cloth too, except an eye slit with the eyes in it.
    atlas.fill(0, 64, 64, 64, hood)
    px = lib.face_px
    (x0, y0), (x1, y1) = px(-0.11, -0.002), px(0.11, 0.034)
    atlas.fill(min(x0, x1), min(y0, y1), abs(x1 - x0), abs(y1 - y0), skin)
    (x0, y0), (x1, y1) = px(-0.11, -0.002), px(0.11, 0.003)
    atlas.fill(min(x0, x1), min(y0, y1), abs(x1 - x0), abs(y1 - y0), shade(skin, 0.7))                 # mask edge shadow
    eye = hexrgb(c['eye'])
    for sx in (-1, 1):
        ex, ey = px(sx * 0.038, 0.014)
        atlas.ellipse(ex, ey, 3.8, 1.3, (0.92, 0.88, 0.8))                                            # a narrow, hard stare
        atlas.ellipse(ex + sx * -0.6, ey, 1.4, 1.3, eye)
        atlas.ellipse(ex, ey + 1.1, 4.0, 0.6, eye, 0.85)                                              # upper lid
        bx, by = px(sx * 0.04, 0.029)
        for k in range(-5, 6):
            atlas.ellipse(bx + k * 0.9, by + k * sx * 0.45, 1.5, 1.4, (0.08, 0.06, 0.05))           # brows, slanted in: a scowl
    h = Part('head')
    U = 1.0 / 0.86
    head_base(h, hood, jaw=1.0, unit=U)
    R = lambda y, rx, front, back, col, **kw: ring(y * U, rx * U, (front - back) / 2 * U, col, cz=(front + back) / 2 * U, **{k: v * U for k, v in kw.items()})
    # The hood: a shell over the skull a little proud of it, open at the face, with a knot and short tails at the back.
    # Its front sits inside the face lower down (hidden there), so at the sides it frames the face, and comes
    # forward smoothly over the forehead down to the eye slit (no step at the temples).
    h.loft([R(-0.070, 0.072, 0.03, -0.105, shade(hood, 0.9)), R(-0.030, 0.078, 0.062, -0.108, hood),
            R(0.010, 0.080, 0.072, -0.110, hood), R(0.030, 0.080, 0.088, -0.110, hood), R(0.045, 0.078, 0.104, -0.110, hood),
            R(0.080, 0.071, 0.098, -0.108, hood), R(0.105, 0.062, 0.092, -0.104, hood),
            R(0.125, 0.048, 0.07, -0.098, hood), R(0.138, 0.030, 0.04, -0.085, shade(hood, 1.1))], sides=12, cap_start=False)
    h.box((0, 0.06 * U, -0.118 * U), (0.034 * U, 0.03 * U, 0.024 * U), shade(hood, 0.85))             # knot
    for sx in (-1, 1):
        h.tube([(sx * 0.01 * U, 0.055 * U, -0.124 * U), (sx * 0.03 * U, 0.0, -0.15 * U), (sx * 0.04 * U, -0.06 * U, -0.16 * U)],
               [0.014 * U, 0.013 * U, 0.008 * U], hood, sides=4, flat=0.5)
    for v in h.bm.verts:
        v.co.z += 0.018 * U
        v.co *= 0.86
    parts.append(h)

    for s in ('L', 'R'):
        arm = arm_parts(s, jacket, shade(jacket, 0.5), skin, wide=False, forearm_cloth=guard)
        parts += arm
        legs = leg_parts(s, trousers, shade(trousers, 0.6), wraps=c['gaiters'], tabi=c['tabi'], sole='#a8915f', strap='#26262a')
        # Slim the ballooning hakama legs into fitted trousers bound at the shin.
        for part, k in zip(legs[:2], (0.74, 0.8)):
            for v in part.bm.verts:
                v.co.x *= k
                v.co.y *= k
        parts += legs

    w = Part('weapon')
    ninjato(w)
    parts.append(w)
    return parts, skin


# One costume per character for now; the Bodyguard (1) and Wild Farmer (2) are shelved, not deleted.
BUILDERS = {'musashi': (musashi, {0: MUSASHI_COSTUMES[0], 1: MUSASHI_COSTUMES[3]}),   # 1: player 2 in mirror matches
            'yojimbo': (yojimbo, YOJIMBO_COSTUMES),
            'ninja': (ninja, NINJA_COSTUMES)}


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
        objs = custom.apply_overrides(f'{cid}-{ci}', objs, mat)   # hand-made parts (art/blender/custom.py)
        # A projected painting already has its shading painted in: only a hint of AO on top.
        lib.bake_ao(objs, strength=0.1 if costume.get('painted') else 0.3)
        path = os.path.join(out_dir, f'{cid}-{ci}.glb')
        lib.export_glb(path)
        tris = sum(len(o.data.polygons) for o in objs)
        print(f'{cid}-{ci}: {len(objs)} parts, {tris} faces')
        results.append((ci, path))
    return results
