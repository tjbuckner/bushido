"""
Helpers for building PS1-style characters in Blender from Python (run headless by build.py).

Conventions
-----------
* Every function takes coordinates in GAME space for one bone: x = right, y = along the bone
  (up for the torso/head/pelvis), z = forward, metres. `to_blender` converts once, so the rest of
  the code never thinks about Blender's Z-up axes or glTF's handedness.
* A character is a set of Part objects named exactly like the game's bones (torso, head, upperArmL,
  ..., weapon, root). Each part's geometry is authored in that bone's local space around the
  origin, so in the game it is simply parented to the bone.
* Colour lives in vertex colours (one per face corner). Detail that needs pixels (faces) lives in
  one small texture atlas per character; parts that don't use it point their UVs at a white texel.
"""
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

# Game (Babylon, left-handed, y up) -> Blender (right-handed, z up), accounting for the glTF
# exporter (+Y up) and Babylon's glTF loader (which flips handedness). Verified by the axes test.
AXES = {'flip_x': True}


def to_blender(x, y, z):
    return Vector((-x if AXES['flip_x'] else x, -z, y))


def hexrgb(h):
    h = h.lstrip('#')
    # Vertex colours are stored as sRGB bytes; the exporter writes them as linear floats, and the
    # game multiplies them in gamma space. Keep it simple: store the sRGB value directly.
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def shade(c, k):
    return tuple(max(0.0, min(1.0, v * k)) for v in c)


WHITE_UV = (0.97, 0.03)        # a texel in the atlas that is pure white


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


class Part:
    """Accumulates geometry for one bone, then becomes a Blender object."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new('Col')
        self.uv = self.bm.loops.layers.uv.new('UVMap')

    # -- primitives -------------------------------------------------------------------------
    def _face(self, verts, color, uvs=None, smooth=True):
        try:
            f = self.bm.faces.new(verts)
        except ValueError:
            return None
        f.smooth = smooth
        for i, loop in enumerate(f.loops):
            c = color(loop.vert) if callable(color) else color
            loop[self.col] = (c[0], c[1], c[2], 1.0)
            loop[self.uv].uv = uvs[i] if uvs else WHITE_UV
        return f

    def loft(self, sections, sides=8, cap_start=True, cap_end=True, color_fn=None, axis='y', origin=(0, 0, 0), uv_rect=None,
             uv_by_t=False):
        """
        A tube through elliptical cross-sections, the basic shape of PS1 limbs.
        sections: list of dicts {t, rx, rz, cx?, cz?, drop?, color} along `axis` ('y' or 'z').
        drop slants a 'y' section: its back (-z) edge sits `drop` further along t and its front edge `drop`
        less, so a sleeve hem hangs like cloth instead of ending in a flat ring.
        bulge pushes only the front (+z) of a section further forward: brow ridges, chins, a nose bridge.
        color_fn(ring_index, side_index, section) -> colour, for stripes such as hakama pleats.
        uv_rect wraps an atlas rectangle once around the tube: u starts at +x and runs toward +z (front at a quarter);
        the low-y edge of the rect lands on the LAST section, the high-y edge on the first. Rows are
        spread evenly per section, or by distance along the tube with uv_by_t (so painted shapes keep their
        proportions however the sections are spaced).
        """
        ox, oy, oz = origin
        rings = []
        for si, s in enumerate(sections):
            ring = []
            for k in range(sides):
                a = 2 * math.pi * k / sides
                u, w = s['rx'] * math.cos(a), s['rz'] * math.sin(a)
                if axis == 'y':
                    p = (ox + s.get('cx', 0) + u, oy + s['t'] - s.get('drop', 0) * math.sin(a),
                         oz + s.get('cz', 0) + w + s.get('bulge', 0) * max(0.0, math.sin(a)) ** 3)
                else:  # along z (feet)
                    p = (ox + s.get('cx', 0) + u, oy + s.get('cy', 0) + w, oz + s['t'])
                ring.append(self.bm.verts.new(to_blender(*p)))
            rings.append(ring)
        n = len(rings) - 1
        for si in range(n):
            for k in range(sides):
                a, b = rings[si][k], rings[si][(k + 1) % sides]
                c, d = rings[si + 1][(k + 1) % sides], rings[si + 1][k]
                col = color_fn(si, k, sections[si]) if color_fn else sections[si]['color']
                uvs = None
                if uv_rect:   # wrap the atlas rectangle once around the tube, top to bottom
                    u0, v0, u1, v1 = uv_rect
                    U = lambda kk: u0 + (u1 - u0) * kk / sides
                    t0, tn = sections[0]['t'], sections[-1]['t']
                    V = (lambda ss: v1 - (v1 - v0) * (sections[ss]['t'] - t0) / (tn - t0)) if uv_by_t else (lambda ss: v1 - (v1 - v0) * ss / n)
                    uvs = [(U(k), V(si)), (U(k + 1), V(si)), (U(k + 1), V(si + 1)), (U(k), V(si + 1))]
                self._face([a, b, c, d], col, uvs=uvs)
        # Caps of a textured tube sample its own texture (an edge row), never the plain white texel.
        cap_uv = None
        if uv_rect:
            u0, v0, u1, v1 = uv_rect
            cap_uv = lambda v: [((u0 + u1) / 2, v)] * sides
        if cap_start:
            self._face(list(reversed(rings[0])), sections[0]['color'], smooth=False,
                       uvs=cap_uv(uv_rect[3] - 0.004) if cap_uv else None)
        if cap_end:
            self._face(rings[-1], sections[-1]['color'], smooth=False, uvs=cap_uv(uv_rect[1] + 0.004) if cap_uv else None)
        return rings

    def tube(self, points, radii, color, sides=6, flat=1.0, up=(0, 1, 0)):
        """A tube along a polyline (game space). flat < 1 squashes the cross-section (blades, straps)."""
        pts = [Vector(p) for p in points]
        rings = []
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            ref = Vector(up) if abs(t.dot(Vector(up))) < 0.95 else Vector((1, 0, 0))
            n = t.cross(ref).normalized()
            b = t.cross(n).normalized()
            r = radii[i] if isinstance(radii, (list, tuple)) else radii
            ring = []
            for k in range(sides):
                a = 2 * math.pi * k / sides
                q = p + n * (r * math.cos(a)) + b * (r * flat * math.sin(a))
                ring.append(self.bm.verts.new(to_blender(q.x, q.y, q.z)))
            rings.append(ring)
        for i in range(len(rings) - 1):
            for k in range(sides):
                col = color[i] if isinstance(color, list) else color
                self._face([rings[i][k], rings[i][(k + 1) % sides], rings[i + 1][(k + 1) % sides], rings[i + 1][k]], col)
        c0 = color[0] if isinstance(color, list) else color
        c1 = color[-1] if isinstance(color, list) else color
        self._face(list(reversed(rings[0])), c0, smooth=False)
        self._face(rings[-1], c1, smooth=False)

    def box(self, center, size, color, rot=(0, 0, 0), smooth=False):
        cx, cy, cz = center
        sx, sy, sz = (s / 2 for s in size)
        m = Matrix.Rotation(rot[0], 3, 'X') @ Matrix.Rotation(rot[1], 3, 'Y') @ Matrix.Rotation(rot[2], 3, 'Z')
        corners = []
        for dx in (-sx, sx):
            for dy in (-sy, sy):
                for dz in (-sz, sz):
                    v = m @ Vector((dx, dy, dz))
                    corners.append(self.bm.verts.new(to_blender(cx + v.x, cy + v.y, cz + v.z)))
        idx = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        for f in idx:
            self._face([corners[i] for i in f], color, smooth=smooth)

    def cone(self, base, tip, r, color, sides=5, tip_color=None):
        b, t = Vector(base), Vector(tip)
        axis = (t - b).normalized()
        ref = Vector((0, 1, 0)) if abs(axis.y) < 0.9 else Vector((1, 0, 0))
        n = axis.cross(ref).normalized()
        m = axis.cross(n).normalized()
        ring = [self.bm.verts.new(to_blender(*(b + n * (r * math.cos(2 * math.pi * k / sides)) + m * (r * math.sin(2 * math.pi * k / sides)))))
                for k in range(sides)]
        apex = self.bm.verts.new(to_blender(*t))
        tc = tip_color or color
        for k in range(sides):
            self._face([ring[k], ring[(k + 1) % sides], apex], lambda v: tc if v is apex else color)
        self._face(list(reversed(ring)), color, smooth=False)

    # -- finish -----------------------------------------------------------------------------
    def build(self, material):
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-6)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        me.color_attributes.active_color = me.color_attributes['Col']   # the exporter writes the active one
        me.color_attributes.render_color_index = me.color_attributes.active_color_index
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(ob)
        me.materials.append(material)
        return ob


# ---------------------------------------------------------------------------------------------
# Texture atlas: 128x128. The top-left 64x64 is the face; a white block sits in the bottom-right.

class Atlas:
    """
    The character's texture. Painting uses a 128 x 128 unit grid (atlas regions, UV rects and all paint
    calls are written in those units); the image itself has PX texels per unit, so details such as
    lapels and crests are sharper without moving anything.
    """
    UNIT = 128
    PX = 2
    SIZE = UNIT * PX

    def __init__(self, name, skin):
        self.img = bpy.data.images.new(name, self.SIZE, self.SIZE, alpha=False)
        self.px = [1.0] * (self.SIZE * self.SIZE * 4)
        self.fill(0, 0, self.UNIT, self.UNIT, (0.5, 0.5, 0.5))
        self.fill(0, 64, 64, 64, skin)                       # face region
        self.fill(112, 0, 16, 16, (1, 1, 1))                  # white texel block (WHITE_UV)

    def fill(self, x, y, w, h, c):
        P = self.PX
        x0, y0, x1, y1 = round(x * P), round(y * P), round((x + w) * P), round((y + h) * P)
        for j in range(max(0, y0), min(self.SIZE, y1)):
            for i in range(max(0, x0), min(self.SIZE, x1)):
                o = (j * self.SIZE + i) * 4
                self.px[o:o + 4] = [c[0], c[1], c[2], 1.0]

    def ellipse(self, cx, cy, rx, ry, c, alpha=1.0):
        P = self.PX
        cx, cy, rx, ry = cx * P, cy * P, rx * P, ry * P
        for j in range(int(cy - ry) - 1, int(cy + ry) + 2):
            for i in range(int(cx - rx) - 1, int(cx + rx) + 2):
                if 0 <= i < self.SIZE and 0 <= j < self.SIZE and ((i + 0.5 - cx) / rx) ** 2 + ((j + 0.5 - cy) / ry) ** 2 <= 1:
                    o = (j * self.SIZE + i) * 4
                    for k in range(3):
                        self.px[o + k] = self.px[o + k] * (1 - alpha) + c[k] * alpha

    MOTTLE = 0.35   # global scale: cleaner, flatter PS1 cloth (the full amounts read as dirt)

    def mottle(self, x, y, w, h, amount=0.08, cell=1.0, seed=1):
        """
        Hand-painted PS1 cloth: every cell (in paint units) gets its own small brightness shift, so flat
        fills read as fabric at 240p instead of plastic. Deterministic per seed.
        """
        rnd = seeded(seed)
        amount *= self.MOTTLE
        P = self.PX
        cy = y
        while cy < y + h:
            cx = x
            while cx < x + w:
                k = 1 + rnd.uniform(-amount, amount)
                for j in range(max(0, round(cy * P)), min(self.SIZE, round((cy + cell) * P))):
                    for i in range(max(0, round(cx * P)), min(self.SIZE, round(min(cx + cell, x + w) * P))):
                        o = (j * self.SIZE + i) * 4
                        for c in range(3):
                            self.px[o + c] = min(1.0, self.px[o + c] * k)
                cx += cell
            cy += cell

    def save(self, png_path=None):
        self.img.pixels[:] = self.px
        if png_path:   # also written beside the .glb; the game loads this file directly
            self.img.filepath_raw = png_path
            self.img.file_format = 'PNG'
            self.img.save()
        self.img.pack()
        return self.img


# Face projection: head-local x in [-FX, FX], y in [-FY, FY] maps onto the 64x64 face region.
FX, FY = 0.11, 0.13


def face_uv(x, y):
    return (0.25 + (x / FX) * 0.25, 0.75 + (y / FY) * 0.25)


def face_px(x, y):
    """Head-local metres -> atlas paint units (for painting)."""
    u, v = face_uv(x, y)
    return u * Atlas.UNIT, v * Atlas.UNIT


def make_material(name, atlas_img):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = atlas_img
    tex.interpolation = 'Closest'
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    mul = nt.nodes.new('ShaderNodeMix')
    mul.data_type = 'RGBA'
    mul.blend_type = 'MULTIPLY'
    mul.inputs['Factor'].default_value = 1.0
    nt.links.new(tex.outputs['Color'], mul.inputs[6])
    nt.links.new(attr.outputs['Color'], mul.inputs[7])
    nt.links.new(mul.outputs[2], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 1.0
    return mat


def bake_ao(objects, strength=0.3, samples=128):   # enough samples that AO isn't blotchy
    """
    Bake ambient occlusion with Cycles into a temp colour attribute and darken 'Col' by it, the
    pre-lit look of PS1 models (creases, under the hair, inside sleeves get darker).
    """
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = samples
    scene.cycles.device = 'CPU'
    for ob in objects:
        me = ob.data
        if len(me.polygons) == 0:
            continue
        ao = me.color_attributes.new('AO', 'BYTE_COLOR', 'CORNER')
        me.color_attributes.active_color = ao
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
        col = me.color_attributes['Col']
        for i in range(len(col.data)):
            a = ao.data[i].color[0]
            k = 1 - strength * (1 - a)
            c = col.data[i].color
            col.data[i].color = (c[0] * k, c[1] * k, c[2] * k, 1.0)
        me.color_attributes.remove(ao)
        me.color_attributes.active_color = me.color_attributes['Col']


def export_glb(path):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', export_yup=True, export_apply=True,
        export_normals=True, export_materials='EXPORT', export_vertex_color='ACTIVE',
        export_all_vertex_colors=False, export_image_format='AUTO',
    )


def seeded(seed):
    return random.Random(seed)
