"""
Build the modular, seamlessly-tileable Japanese snowy winter night street inside
`/Users/mistjs/Desktop/reindeer-rush-3d/assets/environment.blend`.

- ONLY modifies and saves `environment.blend` (never touches santa, grinch,
  reindeer-sleigh, or lookdev-scene `.blend` files).
- Every repeated prop & building uses TRUE Blender Linked-Data Duplicates
  (shared `bpy.types.Mesh` datablocks) so both Blender and Three.js export
  zero duplicate geometry and render with GPU `InstancedMesh`.
- Uses the exact `NG_ToonShader` node group + `Mat_ToonOutline` inverted-hull
  toon pipeline (with selective `Outline_Mask` vertex group so tiny text,
  fairy bulbs, and ground-blended snow edges never get chunky outlines).

Run via:
    /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/build-environment-blend.py
"""

import math
import os
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

ENV_BLEND_PATH = os.environ.get(
    "ENV_BLEND_PATH",
    "/Users/mistjs/Desktop/reindeer-rush-3d/assets/environment.blend",
)

TILE_LENGTH = 28.0
ROAD_HALF_W = 4.875  # 9.75m total (+30% wider than 7.5m) = 3 generous 3.25m lanes for sleigh lane-switching!
LANE_WIDTH = (ROAD_HALF_W * 2.0) / 3.0  # 3.25m per lane (dividers at X = +/-1.625)
SIDEWALK_SHIFT = ROAD_HALF_W - 3.75  # +1.125m outward shift for all sidewalk & roadside props
SIDEWALK_H = 0.14
SIDEWALK_OUTER_X = 18.0


# ---------------------------------------------------------------------------
# 1. Material Helpers (Exact NG_ToonShader + Mat_ToonOutline + Glowing Emissives)
# ---------------------------------------------------------------------------

def ensure_ng_toon_shader():
    ng = bpy.data.node_groups.get("NG_ToonShader")
    if ng is not None:
        return ng
    raise RuntimeError("NG_ToonShader node group not found in environment.blend")


def make_toon_mat(
    name,
    base_rgb,
    shadow_rgb,
    highlight_rgb=None,
    rim_rgb=None,
    rim_strength=0.18,
    spec_strength=0.0,
    spec_roughness=0.22,
    shadow_threshold=0.35,
):
    ng = ensure_ng_toon_shader()
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_backface_culling = False
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (300, 0)
    grp = nt.nodes.new("ShaderNodeGroup")
    grp.node_tree = ng
    grp.location = (0, 0)

    if highlight_rgb is None:
        highlight_rgb = tuple(min(1.0, c * 1.35 + 0.08) for c in base_rgb)
    if rim_rgb is None:
        rim_rgb = tuple(min(1.0, c * 1.25 + 0.12) for c in base_rgb)

    grp.inputs["Base Color"].default_value = (*base_rgb, 1.0)
    grp.inputs["Shadow Color"].default_value = (*shadow_rgb, 1.0)
    grp.inputs["Highlight Color"].default_value = (*highlight_rgb, 1.0)
    grp.inputs["Rim Color"].default_value = (*rim_rgb, 1.0)
    grp.inputs["Rim Strength"].default_value = rim_strength
    grp.inputs["Specular Strength"].default_value = spec_strength
    grp.inputs["Specular Roughness"].default_value = spec_roughness
    grp.inputs["Shadow Threshold"].default_value = shadow_threshold

    nt.links.new(grp.outputs[0], out.inputs["Surface"])
    return mat


def make_emission_mat(name, rgb, strength=1.0, backface_cull=False):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_backface_culling = backface_cull
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (240, 0)
    em = nt.nodes.new("ShaderNodeEmission")
    em.location = (0, 0)
    em.inputs["Color"].default_value = (*rgb, 1.0)
    em.inputs["Strength"].default_value = strength
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    return mat


def build_palette():
    m = {}
    # Ink outline (identical to santa.blend & reindeer-sleigh.blend)
    m["outline"] = make_emission_mat(
        "Mat_ToonOutline", (0.0091, 0.007, 0.008), strength=1.0, backface_cull=True
    )

    # Road, snow, sidewalks, lane markings
    m["asphalt"] = make_toon_mat(
        "Mat_Env_Asphalt",
        base_rgb=(0.036, 0.050, 0.080),
        shadow_rgb=(0.016, 0.023, 0.040),
        highlight_rgb=(0.14, 0.20, 0.30),
        rim_rgb=(0.12, 0.17, 0.26),
        rim_strength=0.14,
        spec_strength=0.22,
        spec_roughness=0.24,
        shadow_threshold=0.30,
    )
    m["snow"] = make_toon_mat(
        "Mat_Env_Snow",
        base_rgb=(0.76, 0.85, 0.96),
        shadow_rgb=(0.34, 0.46, 0.68),
        highlight_rgb=(0.95, 0.98, 1.0),
        rim_rgb=(0.92, 0.96, 1.0),
        rim_strength=0.22,
        spec_strength=0.06,
        spec_roughness=0.26,
        shadow_threshold=0.36,
    )
    m["slush"] = make_toon_mat(
        "Mat_Env_SnowSlush",
        base_rgb=(0.21, 0.29, 0.43),
        shadow_rgb=(0.09, 0.14, 0.24),
        rim_strength=0.08,
        spec_strength=0.14,
        spec_roughness=0.20,
        shadow_threshold=0.35,
    )
    m["stripe"] = make_toon_mat(
        "Mat_Env_RoadStripe",
        base_rgb=(0.74, 0.81, 0.90),
        shadow_rgb=(0.38, 0.46, 0.60),
        rim_strength=0.08,
        spec_strength=0.04,
        shadow_threshold=0.34,
    )
    m["tactile"] = make_toon_mat(
        "Mat_Env_TactileYellow",
        base_rgb=(0.76, 0.52, 0.11),
        shadow_rgb=(0.40, 0.25, 0.06),
        rim_strength=0.14,
        shadow_threshold=0.34,
    )
    m["curb"] = make_toon_mat(
        "Mat_Env_CurbStone",
        base_rgb=(0.24, 0.30, 0.41),
        shadow_rgb=(0.10, 0.14, 0.22),
        rim_strength=0.16,
        shadow_threshold=0.35,
    )

    # Street hardware & nature
    m["guardrail"] = make_toon_mat(
        "Mat_Env_Guardrail",
        base_rgb=(0.56, 0.66, 0.80),
        shadow_rgb=(0.22, 0.30, 0.44),
        highlight_rgb=(0.86, 0.92, 1.0),
        rim_strength=0.24,
        spec_strength=0.18,
        spec_roughness=0.20,
        shadow_threshold=0.35,
    )
    m["pole"] = make_toon_mat(
        "Mat_Env_ConcretePole",
        base_rgb=(0.24, 0.28, 0.37),
        shadow_rgb=(0.095, 0.125, 0.19),
        rim_strength=0.18,
        shadow_threshold=0.35,
    )
    m["dark_metal"] = make_toon_mat(
        "Mat_Env_DarkMetal",
        base_rgb=(0.085, 0.105, 0.145),
        shadow_rgb=(0.032, 0.042, 0.065),
        highlight_rgb=(0.28, 0.35, 0.46),
        rim_strength=0.22,
        spec_strength=0.18,
        spec_roughness=0.18,
        shadow_threshold=0.34,
    )
    m["cable"] = make_emission_mat("Mat_Env_PowerCable", (0.014, 0.018, 0.030), strength=1.0)
    m["pine"] = make_toon_mat(
        "Mat_Env_PineNeedles",
        base_rgb=(0.075, 0.20, 0.18),
        shadow_rgb=(0.025, 0.078, 0.092),
        rim_rgb=(0.18, 0.40, 0.36),
        rim_strength=0.20,
        shadow_threshold=0.36,
    )
    m["wood"] = make_toon_mat(
        "Mat_Env_WoodWarm",
        base_rgb=(0.30, 0.155, 0.075),
        shadow_rgb=(0.12, 0.060, 0.036),
        rim_strength=0.18,
        shadow_threshold=0.35,
    )

    # Buildings & accents
    m["wall_cream"] = make_toon_mat(
        "Mat_Env_WallCream",
        base_rgb=(0.56, 0.48, 0.40),
        shadow_rgb=(0.23, 0.22, 0.28),
        rim_rgb=(0.76, 0.72, 0.66),
        rim_strength=0.16,
        shadow_threshold=0.36,
    )
    m["wall_slate"] = make_toon_mat(
        "Mat_Env_WallSlate",
        base_rgb=(0.18, 0.24, 0.36),
        shadow_rgb=(0.075, 0.105, 0.18),
        rim_rgb=(0.36, 0.48, 0.66),
        rim_strength=0.20,
        shadow_threshold=0.35,
    )
    m["wall_brick"] = make_toon_mat(
        "Mat_Env_WallTerracotta",
        base_rgb=(0.44, 0.24, 0.20),
        shadow_rgb=(0.19, 0.10, 0.12),
        rim_strength=0.16,
        shadow_threshold=0.36,
    )
    m["stripe_cyan"] = make_toon_mat(
        "Mat_Env_StripeCyan",
        base_rgb=(0.11, 0.56, 0.80),
        shadow_rgb=(0.045, 0.26, 0.44),
        rim_strength=0.22,
        shadow_threshold=0.34,
    )
    m["stripe_orange"] = make_toon_mat(
        "Mat_Env_StripeOrange",
        base_rgb=(0.86, 0.34, 0.095),
        shadow_rgb=(0.44, 0.14, 0.048),
        rim_strength=0.22,
        shadow_threshold=0.34,
    )
    m["red_accent"] = make_toon_mat(
        "Mat_Env_RedAccent",
        base_rgb=(0.66, 0.095, 0.095),
        shadow_rgb=(0.28, 0.036, 0.052),
        rim_rgb=(0.88, 0.24, 0.22),
        rim_strength=0.22,
        spec_strength=0.12,
        spec_roughness=0.20,
        shadow_threshold=0.34,
    )
    m["bin_blue"] = make_toon_mat(
        "Mat_Env_BinBlue",
        base_rgb=(0.18, 0.38, 0.60),
        shadow_rgb=(0.072, 0.16, 0.30),
        rim_strength=0.20,
        shadow_threshold=0.35,
    )
    m["bin_teal"] = make_toon_mat(
        "Mat_Env_BinTeal",
        base_rgb=(0.28, 0.40, 0.48),
        shadow_rgb=(0.11, 0.18, 0.25),
        rim_strength=0.20,
        shadow_threshold=0.35,
    )
    m["vend_ice"] = make_toon_mat(
        "Mat_Env_VendingIce",
        base_rgb=(0.50, 0.66, 0.80),
        shadow_rgb=(0.19, 0.30, 0.44),
        rim_strength=0.24,
        spec_strength=0.14,
        shadow_threshold=0.35,
    )
    m["vend_pink"] = make_toon_mat(
        "Mat_Env_VendingPink",
        base_rgb=(0.64, 0.36, 0.48),
        shadow_rgb=(0.28, 0.14, 0.24),
        rim_strength=0.24,
        spec_strength=0.14,
        shadow_threshold=0.35,
    )
    m["vend_mint"] = make_toon_mat(
        "Mat_Env_VendingMint",
        base_rgb=(0.36, 0.68, 0.62),
        shadow_rgb=(0.14, 0.30, 0.30),
        rim_strength=0.24,
        spec_strength=0.14,
        shadow_threshold=0.35,
    )
    m["chalk"] = make_toon_mat(
        "Mat_Env_Chalkboard",
        base_rgb=(0.06, 0.08, 0.10),
        shadow_rgb=(0.025, 0.035, 0.05),
        rim_strength=0.08,
        shadow_threshold=0.35,
    )

    # Glowing night emissives & interior silhouette warmth
    m["glow_window"] = make_emission_mat("Mat_Env_GlowWarmWindow", (1.0, 0.72, 0.26), strength=1.55)
    m["glow_window_soft"] = make_emission_mat("Mat_Env_GlowSoftWindow", (0.98, 0.62, 0.24), strength=1.35)
    m["glow_window_shelf"] = make_emission_mat("Mat_Env_GlowWindowShelf", (0.76, 0.42, 0.14), strength=1.15)
    m["glow_fairy"] = make_emission_mat("Mat_Env_GlowFairy", (1.0, 0.86, 0.44), strength=2.2)
    m["glow_sign_cyan"] = make_emission_mat("Mat_Env_GlowSignCyan", (0.10, 0.58, 0.86), strength=1.45)
    m["glow_sign_white"] = make_emission_mat("Mat_Env_GlowSignWhite", (0.99, 0.995, 1.0), strength=1.75)
    m["glow_vend_cyan"] = make_emission_mat("Mat_Env_GlowVendCyan", (0.28, 0.90, 1.0), strength=1.7)
    m["glow_vend_pink"] = make_emission_mat("Mat_Env_GlowVendPink", (1.0, 0.54, 0.76), strength=1.65)
    m["glow_vend_mint"] = make_emission_mat("Mat_Env_GlowVendMint", (0.36, 0.95, 0.76), strength=1.65)
    m["glow_red"] = make_emission_mat("Mat_Env_GlowTrafficRed", (1.0, 0.12, 0.09), strength=2.4)
    m["glow_green"] = make_emission_mat("Mat_Env_GlowTrafficGreen", (0.14, 0.96, 0.48), strength=2.1)
    m["glow_lantern"] = make_emission_mat("Mat_Env_GlowLantern", (1.0, 0.34, 0.10), strength=2.0)
    m["glow_lamp"] = make_emission_mat("Mat_Env_GlowStreetLamp", (1.0, 0.84, 0.48), strength=2.2)

    # Soft anime light-spill decals on the snow
    m["spill_warm"] = make_toon_mat(
        "Mat_Env_SnowSpillWarm",
        base_rgb=(0.94, 0.78, 0.52),
        shadow_rgb=(0.68, 0.54, 0.38),
        rim_strength=0.05,
        shadow_threshold=0.35,
    )
    m["spill_cyan"] = make_toon_mat(
        "Mat_Env_SnowSpillCyan",
        base_rgb=(0.46, 0.88, 0.96),
        shadow_rgb=(0.28, 0.62, 0.78),
        rim_strength=0.05,
        shadow_threshold=0.35,
    )
    return m


# ---------------------------------------------------------------------------
# 2. BMesh Primitive Builders with Selective Outline_Mask Control
# ---------------------------------------------------------------------------

class MeshBuilder:
    def __init__(self, name, outline_mat=None):
        self.name = name
        self.bm = bmesh.new()
        self.materials = []
        self.mat_idx_map = {}
        self.outline_mat = outline_mat
        self.outline_layer = self.bm.verts.layers.float.new("outline_w")

    def _slot(self, mat):
        if mat.name not in self.mat_idx_map:
            self.mat_idx_map[mat.name] = len(self.materials)
            self.materials.append(mat)
        return self.mat_idx_map[mat.name]

    def _mark_outline(self, verts, outline_weight):
        for v in verts:
            if v.is_valid:
                v[self.outline_layer] = float(outline_weight)

    def add_box(self, center, size, mat, rot_xyz=(0, 0, 0), bevel=0.0, smooth=False, outline=1.0):
        slot = self._slot(mat)
        ret = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = ret["verts"]
        scale_m = Matrix.Diagonal((size[0], size[1], size[2], 1.0))
        rot_m = Euler(rot_xyz, "XYZ").to_matrix().to_4x4()
        trans_m = Matrix.Translation(center)
        bmesh.ops.transform(self.bm, matrix=trans_m @ rot_m @ scale_m, verts=verts)

        vset = set(verts)
        if bevel > 0.0:
            edges = list({e for v in verts for e in v.link_edges})
            bev = bmesh.ops.bevel(
                self.bm,
                geom=edges,
                offset=bevel,
                offset_type="OFFSET",
                segments=1,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
            vset |= set(bev.get("verts", []))
            vset = {v for v in vset if v.is_valid}

        self._mark_outline(vset, outline)
        for f in self.bm.faces:
            if all(v in vset for v in f.verts):
                f.material_index = slot
                f.smooth = smooth

    def add_cyl(
        self,
        center,
        r_bot,
        r_top,
        height,
        mat,
        segs=10,
        rot_xyz=(0, 0, 0),
        smooth=True,
        cap_ends=True,
        outline=1.0,
    ):
        slot = self._slot(mat)
        ret = bmesh.ops.create_cone(
            self.bm,
            cap_ends=cap_ends,
            cap_tris=False,
            segments=segs,
            radius1=r_bot,
            radius2=r_top,
            depth=height,
        )
        verts = ret["verts"]
        rot_m = Euler(rot_xyz, "XYZ").to_matrix().to_4x4()
        trans_m = Matrix.Translation(center)
        bmesh.ops.transform(self.bm, matrix=trans_m @ rot_m, verts=verts)
        vset = set(verts)
        self._mark_outline(vset, outline)
        for f in self.bm.faces:
            if all(v in vset for v in f.verts):
                f.material_index = slot
                f.smooth = smooth

    def add_sphere(self, center, radius_xyz, mat, segs=10, rings=6, smooth=True, outline=1.0):
        slot = self._slot(mat)
        ret = bmesh.ops.create_uvsphere(self.bm, u_segments=segs, v_segments=rings, radius=1.0)
        verts = ret["verts"]
        if isinstance(radius_xyz, (int, float)):
            sx = sy = sz = float(radius_xyz)
        else:
            sx, sy, sz = radius_xyz
        m = Matrix.Translation(center) @ Matrix.Diagonal((sx, sy, sz, 1.0))
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        vset = set(verts)
        self._mark_outline(vset, outline)
        for f in self.bm.faces:
            if all(v in vset for v in f.verts):
                f.material_index = slot
                f.smooth = smooth

    def add_tube(self, pts, radius, mat, sides=5, smooth=True, outline=0.0):
        """Swept polyline tube (for overhead power cables, curved lamp arms, fairy cords)."""
        slot = self._slot(mat)
        rings = []
        prev_n = None
        n_pts = len(pts)
        for i, p in enumerate(pts):
            p = Vector(p)
            if i == 0:
                tang = (Vector(pts[1]) - p).normalized()
            elif i == n_pts - 1:
                tang = (p - Vector(pts[-2])).normalized()
            else:
                tang = (Vector(pts[i + 1]) - Vector(pts[i - 1])).normalized()
            if prev_n is None:
                up = Vector((0, 0, 1)) if abs(tang.z) < 0.92 else Vector((1, 0, 0))
                norm = (up - tang * up.dot(tang)).normalized()
            else:
                norm = prev_n - tang * prev_n.dot(tang)
                norm = norm.normalized() if norm.length > 1e-6 else Vector((0, 0, 1))
            binorm = tang.cross(norm).normalized()
            prev_n = norm
            ring = []
            for s in range(sides):
                ang = (2.0 * math.pi * s) / sides
                co = p + (norm * math.cos(ang) + binorm * math.sin(ang)) * radius
                v = self.bm.verts.new(co)
                v[self.outline_layer] = float(outline)
                ring.append(v)
            rings.append(ring)

        for i in range(n_pts - 1):
            r0, r1 = rings[i], rings[i + 1]
            for s in range(sides):
                sn = (s + 1) % sides
                f = self.bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                f.material_index = slot
                f.smooth = smooth
        f0 = self.bm.faces.new(list(reversed(rings[0])))
        f0.material_index = slot
        f1 = self.bm.faces.new(rings[-1])
        f1.material_index = slot

    def add_quad_flat(self, cx, cy, z, w, d, mat):
        slot = self._slot(mat)
        hw, hd = w * 0.5, d * 0.5
        v0 = self.bm.verts.new((cx - hw, cy - hd, z))
        v1 = self.bm.verts.new((cx + hw, cy - hd, z))
        v2 = self.bm.verts.new((cx + hw, cy + hd, z))
        v3 = self.bm.verts.new((cx - hw, cy + hd, z))
        self._mark_outline((v0, v1, v2, v3), 0.0)
        f = self.bm.faces.new((v0, v1, v2, v3))
        f.material_index = slot
        f.smooth = False

    def add_puddle_flat(self, cx, cy, z, rx, ry, mat, segs=9, rot_z=0.0):
        """Organic rounded flat snow/slush puddle decal facing +Z (no boxy square edges!)."""
        slot = self._slot(mat)
        verts = []
        cos_r, sin_r = math.cos(rot_z), math.sin(rot_z)
        for i in range(segs):
            ang = (2.0 * math.pi * i) / segs
            wobble = 1.0 + 0.16 * math.sin(ang * 3.0 + cx) + 0.10 * math.cos(ang * 2.0 - cy)
            lx = math.cos(ang) * rx * wobble
            ly = math.sin(ang) * ry * wobble
            wx = cx + lx * cos_r - ly * sin_r
            wy = cy + lx * sin_r + ly * cos_r
            v = self.bm.verts.new((wx, wy, z))
            v[self.outline_layer] = 0.0
            verts.append(v)
        f = self.bm.faces.new(verts)
        f.material_index = slot
        f.smooth = False

    def add_block_text_on_x_face(self, text, x_face, y_center, z_center, char_w, char_h, depth, mat):
        """Ultra-crisp bold 5x5 sans-serif 3D letters strictly inside [0..5] with outline=0.0 so
        every letter stays razor-sharp white against the illuminated cyan sign panel!"""
        GLYPHS = {
            "Y": [(0,3,1,2),(4,3,1,2),(1,2,3,1),(2,0,1,3)],
            "U": [(0,0,1,5),(4,0,1,5),(0,0,5,1)],
            "K": [(0,0,1,5),(1,2,1,1),(2,3,1,1),(3,4,2,1),(2,1,1,1),(3,0,2,1)],
            "I": [(1,4,3,1),(2,0,1,5),(1,0,3,1)],
            "M": [(0,0,1,5),(4,0,1,5),(1,3,1,1),(2,2,1,1),(3,3,1,1)],
            "A": [(0,0,1,4),(4,0,1,4),(1,4,3,1),(1,2,3,1)],
            "R": [(0,0,1,5),(1,4,3,1),(3,3,1,1),(1,2,3,1),(3,0,1,2)],
            "T": [(0,4,5,1),(2,0,1,4)],
            "C": [(0,0,1,5),(1,4,4,1),(1,0,4,1)],
            "F": [(0,0,1,5),(1,4,4,1),(1,2,3,1)],
            "E": [(0,0,1,5),(1,4,4,1),(1,2,3,1),(1,0,4,1)],
            " ": [],
        }
        spacing = char_w * 1.26
        total_w = len(text) * spacing - (spacing - char_w)
        y_start = y_center - total_w * 0.5
        cell_y = char_w / 5.0
        cell_z = char_h / 5.0

        for ci, ch in enumerate(text):
            rects = GLYPHS.get(ch.upper(), [])
            cy0 = y_start + ci * spacing
            for gx, gz, gw, gh in rects:
                ry = cy0 + (gx + gw * 0.5) * cell_y
                rz = (z_center - char_h * 0.5) + (gz + gh * 0.5) * cell_z
                self.add_box(
                    (x_face + depth * 0.5, ry, rz),
                    (depth, gw * cell_y * 1.03, gh * cell_z * 1.03),
                    mat,
                    smooth=False,
                    outline=0.0,
                )

    def build_mesh(self, add_outline_slot=True):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.verts.ensure_lookup_table()
        outline_weights = [float(v[self.outline_layer]) for v in self.bm.verts]
        self.bm.verts.layers.float.remove(self.outline_layer)

        mesh = bpy.data.meshes.new(self.name + "_Mesh")
        self.bm.to_mesh(mesh)
        self.bm.free()

        for mat in self.materials:
            mesh.materials.append(mat)
        outline_offset = None
        if add_outline_slot and self.outline_mat is not None:
            outline_offset = len(mesh.materials)
            mesh.materials.append(self.outline_mat)
        mesh.validate(verbose=False)
        return mesh, outline_offset, outline_weights


def add_solidify_outline(obj, outline_slot_idx, outline_weights, thickness=-0.018):
    """Attach clean inverted-hull ToonOutline SOLIDIFY modifier using an `Outline_Mask` vertex
    group so tiny sign text, fairy bulbs, and blended snow bases stay razor-clean!"""
    if outline_slot_idx is None:
        return
    use_vgroup = any(w < 0.99 for w in outline_weights)
    if use_vgroup:
        vg = obj.vertex_groups.get("Outline_Mask") or obj.vertex_groups.new(name="Outline_Mask")
        for idx, w in enumerate(outline_weights):
            if w > 0.001:
                vg.add([idx], w, "REPLACE")

    mod = obj.modifiers.new(name="ToonOutline", type="SOLIDIFY")
    mod.thickness = thickness
    mod.offset = 1.0
    mod.use_even_offset = True
    mod.use_flip_normals = True
    mod.material_offset = outline_slot_idx
    mod.material_offset_rim = outline_slot_idx
    if use_vgroup:
        mod.vertex_group = "Outline_Mask"
        mod.thickness_vertex_group = 0.0


# ---------------------------------------------------------------------------
# 3. Modular Prefab Mesh Generators (Each Built ONCE, Instanced Everywhere!)
# ---------------------------------------------------------------------------

def build_road_tile_prefab(M):
    """Seamless 28.0m road & snowy sidewalk tile (Y in [-14, +14], Z=0 road surface)."""
    mb = MeshBuilder("Prefab_RoadTile", outline_mat=M["outline"])
    L = TILE_LENGTH

    # 1. Asphalt roadway (X in [-3.75, +3.75], Y in [-14, +14], top at Z = 0.0)
    mb.add_box((0.0, 0.0, -0.10), (ROAD_HALF_W * 2.0, L, 0.20), M["asphalt"], outline=0.0)

    # 2. Raised snowy sidewalks + deep snowy side verges on BOTH sides (-X far, +X near)
    sw_w = SIDEWALK_OUTER_X - ROAD_HALF_W
    for s in (-1.0, 1.0):
        mb.add_box(
            (s * (ROAD_HALF_W + 0.11), 0.0, SIDEWALK_H * 0.5 - 0.02),
            (0.22, L, SIDEWALK_H + 0.04),
            M["curb"],
            bevel=0.015,
            outline=0.0,
        )
        mb.add_box(
            (s * (ROAD_HALF_W + 0.20 + sw_w * 0.5), 0.0, SIDEWALK_H * 0.5 - 0.03),
            (sw_w, L, SIDEWALK_H + 0.06),
            M["snow"],
            outline=0.0,
        )
        # Organic flat snow patches along the curb gutters on the asphalt (like reference!)
        for gy, rx, ry, rot in (
            (-11.4, 0.42, 1.45, 0.08),
            (-6.1, 0.46, 1.35, -0.06),
            (5.3, 0.48, 1.50, 0.10),
            (11.3, 0.40, 1.30, -0.08),
        ):
            mb.add_puddle_flat(s * (ROAD_HALF_W - 0.26), gy, 0.006, rx, ry, M["snow"], segs=10, rot_z=rot)

    # 3. Road paint: continuous outer white edge lines
    for s in (-1.0, 1.0):
        mb.add_quad_flat(s * (ROAD_HALF_W - 0.28), 0.0, 0.004, 0.12, L, M["stripe"])

    # 4. 3-lane dashed white lane dividers (3.25m wide lanes, dividers at +/-1.625, exact 4.0m stride across 28.0m)
    lane_div_x = LANE_WIDTH * 0.5
    for lx in (-lane_div_x, lane_div_x):
        for i in range(7):
            cy = -12.0 + i * 4.0
            if -2.4 < cy < 3.0:
                continue
            mb.add_quad_flat(lx, cy, 0.004, 0.13, 2.0, M["stripe"])

    # 5. Zebra crosswalk right in front of Yuki Mart (Y in [-0.9, +1.7]) — 9 crisp bars spanning all 3 wider lanes!
    for ci in range(9):
        cx = -4.00 + ci * 1.00
        mb.add_quad_flat(cx, 0.40, 0.005, 0.56, 2.60, M["stripe"])

    # 6. White stop bars before & after the crosswalk
    mb.add_quad_flat(0.0, -2.05, 0.005, ROAD_HALF_W * 2.0 - 0.9, 0.24, M["stripe"])
    mb.add_quad_flat(0.0, 2.85, 0.005, ROAD_HALF_W * 2.0 - 0.9, 0.24, M["stripe"])

    # 7. Tactile yellow Japanese braille crossing pads on BOTH sidewalks
    dx = SIDEWALK_SHIFT
    mb.add_quad_flat(-4.35 - dx, 0.40, SIDEWALK_H + 0.004, 0.48, 2.30, M["tactile"])
    mb.add_quad_flat(-5.25 - dx, 0.40, SIDEWALK_H + 0.004, 1.35, 0.52, M["tactile"])
    mb.add_quad_flat(4.35 + dx, 0.40, SIDEWALK_H + 0.004, 0.48, 2.30, M["tactile"])

    # 8. Soft anime light-spill snow pools on the far sidewalk (warm storefront + cyan vending glow!)
    mb.add_puddle_flat(-5.20 - dx, -0.20, SIDEWALK_H + 0.002, 1.35, 2.95, M["spill_warm"], segs=12)
    mb.add_puddle_flat(-5.20 - dx, 5.20, SIDEWALK_H + 0.002, 1.25, 2.05, M["spill_cyan"], segs=12)
    mb.add_puddle_flat(-5.20 - dx, -10.80, SIDEWALK_H + 0.002, 1.20, 2.35, M["spill_warm"], segs=12)
    mb.add_puddle_flat(-5.30 - dx, 10.60, SIDEWALK_H + 0.002, 1.15, 2.15, M["spill_warm"], segs=12)

    # 9. Organic rounded winter snow/slush puddles (shifted cleanly with wider road & sidewalks!)
    for sx, sy, rx, ry, rot in (
        (-4.72 - dx, 5.30, 0.44, 0.34, 0.3),
        (-5.02 - dx, 4.35, 0.36, 0.28, -0.4),
        (-4.58 - dx, 6.25, 0.32, 0.24, 0.6),
        (-(ROAD_HALF_W - 0.90), 3.65, 0.62, 0.38, 0.2),
        (ROAD_HALF_W - 1.05, -3.75, 0.58, 0.34, -0.25),
        (-(ROAD_HALF_W - 1.00), -8.35, 0.60, 0.40, 0.15),
    ):
        z_h = SIDEWALK_H + 0.004 if abs(sx) > ROAD_HALF_W else 0.005
        mb.add_puddle_flat(sx, sy, z_h, rx, ry, M["slush"], segs=9, rot_z=rot)

    return mb.build_mesh(add_outline_slot=False)


def build_yuki_mart_prefab(M):
    """Hero Konbini (`YUKI MART`) centered at local origin (front wall at X = 0, facing +X, base Z = 0)."""
    mb = MeshBuilder("Prefab_Bldg_YukiMart", outline_mat=M["outline"])
    W_road = 6.20
    D_back = 4.20
    H_wall = 3.25

    # Main konbini shell
    mb.add_box((-D_back * 0.5, 0.0, H_wall * 0.5), (D_back, W_road, H_wall), M["wall_cream"], bevel=0.06)
    mb.add_box((-D_back * 0.5, 0.0, 0.18), (D_back + 0.06, W_road + 0.06, 0.36), M["wall_slate"], bevel=0.02)

    # Iconic konbini fascia canopy overhang
    canopy_x = -D_back * 0.5 + 0.17
    canopy_d = D_back + 0.34
    canopy_w = W_road + 0.24
    mb.add_box((canopy_x, 0.0, H_wall - 0.30), (canopy_d, canopy_w, 0.76), M["snow"], bevel=0.03)
    mb.add_box((canopy_x + 0.02, 0.0, H_wall - 0.16), (canopy_d + 0.04, canopy_w + 0.04, 0.19), M["stripe_cyan"], outline=0.0)
    mb.add_box((canopy_x + 0.02, 0.0, H_wall - 0.42), (canopy_d + 0.04, canopy_w + 0.04, 0.15), M["stripe_orange"], outline=0.0)

    # Illuminated "YUKI MART" central signboard on front fascia (+X)
    sign_x = 0.37
    mb.add_box((sign_x, 0.0, H_wall - 0.28), (0.10, 3.75, 0.68), M["glow_sign_white"], bevel=0.02, outline=0.8)
    mb.add_box((sign_x + 0.04, 0.0, H_wall - 0.28), (0.06, 3.55, 0.54), M["glow_sign_cyan"], outline=0.0)
    # Razor-sharp un-outlined pure white 3D "YUKI MART" lettering!
    mb.add_block_text_on_x_face(
        "YUKI MART",
        x_face=sign_x + 0.065,
        y_center=0.0,
        z_center=H_wall - 0.28,
        char_w=0.27,
        char_h=0.31,
        depth=0.036,
        mat=M["glow_sign_white"],
    )

    # Warm glowing storefront windows & twin sliding glass doors (+X face)
    mb.add_box((0.02, -2.02, 1.38), (0.08, 1.56, 1.66), M["glow_window"], outline=0.0)
    mb.add_box((0.02, 2.02, 1.38), (0.08, 1.56, 1.66), M["glow_window"], outline=0.0)
    mb.add_box((0.01, 0.0, 1.18), (0.08, 1.80, 2.18), M["glow_window_soft"], outline=0.0)

    # Cozy konbini interior shelf silhouettes & glass promo strips inside windows (adds warm anime depth!)
    for wy in (-2.02, 2.02):
        for sz in (0.90, 1.32):
            mb.add_box((0.062, wy, sz), (0.012, 1.44, 0.11), M["glow_window_shelf"], outline=0.0)
        # Cute small shop promo poster sticker on window glass
        mb.add_box((0.066, wy + (0.38 if wy < 0 else -0.38), 1.80), (0.012, 0.34, 0.42), M["stripe_orange"], outline=0.0)
    # Subtle glass mid-bar across sliding doors
    mb.add_box((0.055, 0.0, 1.15), (0.03, 1.78, 0.045), M["dark_metal"], outline=0.0)

    # Storefront dark metal window/door frames & mullions
    for fy in (-2.84, -1.20, -0.94, 0.0, 0.94, 1.20, 2.84):
        mb.add_box((0.05, fy, 1.26), (0.08, 0.08, 2.16), M["dark_metal"], outline=0.5)
    mb.add_box((0.06, 0.0, 2.30), (0.12, W_road - 0.25, 0.10), M["dark_metal"], outline=0.6)
    mb.add_box((0.06, -2.02, 0.54), (0.12, 1.68, 0.08), M["dark_metal"], outline=0.6)
    mb.add_box((0.06, 2.02, 0.54), (0.12, 1.68, 0.08), M["dark_metal"], outline=0.6)
    for dy in (-0.12, 0.12):
        mb.add_box((0.08, dy, 1.12), (0.05, 0.04, 0.34), M["guardrail"], outline=0.0)

    # Side glowing window on the +Y (vending-machine) side wall + exhaust vent box
    mb.add_box((-1.30, W_road * 0.5 + 0.02, 1.48), (1.35, 0.08, 1.12), M["glow_window"], outline=0.0)
    mb.add_box((-1.30, W_road * 0.5 + 0.062, 1.18), (1.26, 0.012, 0.12), M["glow_window_shelf"], outline=0.0)
    mb.add_box((-1.30, W_road * 0.5 + 0.05, 1.48), (1.42, 0.07, 0.07), M["dark_metal"], outline=0.4)
    mb.add_box((-1.30, W_road * 0.5 + 0.05, 0.92), (1.45, 0.10, 0.08), M["dark_metal"], outline=0.5)
    mb.add_box((-3.15, W_road * 0.5 + 0.12, 2.25), (0.56, 0.24, 0.44), M["pole"], bevel=0.02)

    # Thick cozy rounded snow blanket cap on the flat roof
    mb.add_box(
        (canopy_x, 0.0, H_wall + 0.22),
        (canopy_d + 0.10, canopy_w + 0.10, 0.36),
        M["snow"],
        bevel=0.12,
        smooth=True,
    )

    # Rooftop HVAC / AC unit + fan grille + snow dusting
    mb.add_box((-2.45, -1.25, H_wall + 0.62), (0.95, 1.15, 0.56), M["pole"], bevel=0.03)
    mb.add_cyl((-2.45, -1.25, H_wall + 0.91), 0.30, 0.30, 0.04, M["dark_metal"], segs=10, outline=0.0)
    mb.add_box((-2.45, -1.25, H_wall + 0.94), (0.85, 0.40, 0.10), M["snow"], bevel=0.03, smooth=True, outline=0.6)

    # Festive warm glowing fairy string lights + dark draped cord under front & +Y canopy eaves!
    front_pts = []
    for k in range(13):
        u = k / 12.0
        ly = -3.05 + u * 6.10
        sag = 0.11 * math.sin(u * math.pi * 4.0) ** 2
        pt = (0.35, ly, H_wall - 0.72 - sag)
        front_pts.append(pt)
        mb.add_sphere(pt, 0.052, M["glow_fairy"], segs=6, rings=4, outline=0.0)
    mb.add_tube(front_pts, radius=0.012, mat=M["cable"], sides=4, smooth=False, outline=0.0)

    side_pts = []
    for k in range(7):
        u = k / 6.0
        lx = 0.25 - u * 3.8
        sag = 0.10 * math.sin(u * math.pi * 2.0) ** 2
        pt = (lx, W_road * 0.5 + 0.13, H_wall - 0.72 - sag)
        side_pts.append(pt)
        mb.add_sphere(pt, 0.050, M["glow_fairy"], segs=6, rings=4, outline=0.0)
    mb.add_tube(side_pts, radius=0.012, mat=M["cable"], sides=4, smooth=False, outline=0.0)

    return mb.build_mesh(add_outline_slot=True)


def build_winter_cafe_prefab(M):
    """Cozy Japanese Bakery / Ramen Shop (`YUKI CAFE`) matching Yuki Mart's chunky stylized scale."""
    mb = MeshBuilder("Prefab_Bldg_WinterCafe", outline_mat=M["outline"])
    W_road = 5.20
    D_back = 3.90
    H_wall = 3.45

    mb.add_box((-D_back * 0.5, 0.0, H_wall * 0.5), (D_back, W_road, H_wall), M["wall_cream"], bevel=0.06)
    mb.add_box((-D_back * 0.5 + 0.03, 0.0, 0.45), (D_back + 0.06, W_road + 0.06, 0.90), M["wood"], bevel=0.02)

    # Warm glowing shop windows + interior shelf depth + timber entrance door
    mb.add_box((0.02, -1.25, 1.55), (0.08, 2.05, 1.48), M["glow_window"], outline=0.0)
    mb.add_box((0.062, -1.25, 1.24), (0.012, 1.92, 0.14), M["glow_window_shelf"], outline=0.0)
    mb.add_box((0.02, 1.42, 1.15), (0.08, 1.18, 2.15), M["glow_window_soft"], outline=0.0)
    for fy in (-2.30, -1.25, -0.20, 0.80, 2.04):
        mb.add_box((0.05, fy, 1.45), (0.08, 0.09, 1.95), M["wood"], outline=0.5)
    mb.add_box((0.06, -1.25, 0.82), (0.14, 2.22, 0.09), M["wood"], outline=0.6)
    mb.add_box((0.06, 0.0, 2.32), (0.14, W_road - 0.15, 0.11), M["wood"], outline=0.6)

    # Sloped striped red & cream fabric awning topped with snow
    n_stripes = 7
    sw = (W_road + 0.14) / n_stripes
    for i in range(n_stripes):
        sy = -(W_road + 0.14) * 0.5 + (i + 0.5) * sw
        mat_s = M["red_accent"] if i % 2 == 0 else M["snow"]
        mb.add_box((0.38, sy, 2.46), (0.86, sw * 0.99, 0.10), mat_s, rot_xyz=(0.0, 0.34, 0.0), outline=0.6)
    mb.add_box((0.26, 0.0, 2.62), (0.58, W_road + 0.12, 0.12), M["snow"], rot_xyz=(0.0, 0.34, 0.0), bevel=0.04, smooth=True)

    # Upper glowing wood-framed signboard ("YUKI CAFE") with un-outlined crisp letters
    mb.add_box((0.10, 0.0, 3.04), (0.14, 3.45, 0.58), M["wood"], bevel=0.02)
    mb.add_box((0.16, 0.0, 3.04), (0.06, 3.20, 0.44), M["glow_window_soft"], outline=0.0)
    mb.add_block_text_on_x_face(
        "YUKI CAFE",
        x_face=0.19,
        y_center=0.0,
        z_center=3.04,
        char_w=0.23,
        char_h=0.27,
        depth=0.036,
        mat=M["wood"],
    )

    # Glowing Japanese hanging red paper lantern (chochin)
    mb.add_box((0.28, 2.22, 2.26), (0.55, 0.06, 0.06), M["dark_metal"], outline=0.5)
    mb.add_sphere((0.50, 2.22, 1.96), (0.15, 0.15, 0.24), M["glow_lantern"], segs=8, rings=6, outline=0.6)
    mb.add_cyl((0.50, 2.22, 2.20), 0.08, 0.08, 0.06, M["dark_metal"], segs=8, outline=0.0)
    mb.add_cyl((0.50, 2.22, 1.72), 0.07, 0.07, 0.05, M["dark_metal"], segs=8, outline=0.0)

    # Thick snow roof cap + chimney vent
    mb.add_box((-D_back * 0.5, 0.0, H_wall + 0.20), (D_back + 0.24, W_road + 0.24, 0.36), M["snow"], bevel=0.12, smooth=True)
    mb.add_box((-1.8, 1.4, H_wall + 0.62), (0.52, 0.52, 0.56), M["wall_brick"], bevel=0.02)
    mb.add_box((-1.8, 1.4, H_wall + 0.92), (0.60, 0.60, 0.12), M["snow"], bevel=0.04, smooth=True)

    return mb.build_mesh(add_outline_slot=True)


def build_townhouse_prefab(M):
    """2-Story Cozy Japanese Winter Shop-House (`Mansion`) adding skyline rhythm along the endless street."""
    mb = MeshBuilder("Prefab_Bldg_Townhouse", outline_mat=M["outline"])
    W_road = 5.40
    D_back = 4.30
    H_total = 5.60

    mb.add_box((-D_back * 0.5, 0.0, 1.35), (D_back, W_road, 2.70), M["wall_brick"], bevel=0.05)
    mb.add_box((-D_back * 0.5, 0.0, 4.15), (D_back, W_road, 2.90), M["wall_slate"], bevel=0.06)

    # Snowy divider ledge between 1st & 2nd floors
    mb.add_box((-D_back * 0.5 + 0.26, 0.0, 2.74), (D_back + 0.56, W_road + 0.22, 0.20), M["snow"], bevel=0.06, smooth=True)

    # Ground-floor warm glowing shopfront windows & doorway
    mb.add_box((0.02, -0.95, 1.30), (0.08, 2.65, 1.65), M["glow_window"], outline=0.0)
    mb.add_box((0.062, -0.95, 0.96), (0.012, 2.50, 0.14), M["glow_window_shelf"], outline=0.0)
    mb.add_box((0.02, 1.55, 1.15), (0.08, 1.15, 2.10), M["glow_window_soft"], outline=0.0)
    for fy in (-2.30, -0.95, 0.40, 0.96, 2.14):
        mb.add_box((0.05, fy, 1.25), (0.08, 0.09, 2.12), M["dark_metal"], outline=0.5)

    # 2nd-floor cozy glowing apartment windows + snowy balcony rail
    for wy in (-1.35, 1.35):
        mb.add_box((0.02, wy, 4.22), (0.08, 1.36, 1.18), M["glow_window"], outline=0.0)
        mb.add_box((0.05, wy, 4.22), (0.08, 0.07, 1.22), M["dark_metal"], outline=0.0)
        mb.add_box((0.05, wy, 4.22), (0.08, 1.42, 0.07), M["dark_metal"], outline=0.0)
        mb.add_box((0.05, wy, 4.82), (0.14, 1.50, 0.10), M["snow"], bevel=0.03, smooth=True, outline=0.7)

    mb.add_box((0.46, 0.0, 3.68), (0.06, W_road - 0.5, 0.07), M["guardrail"], outline=0.6)
    mb.add_box((0.46, 0.0, 3.74), (0.08, W_road - 0.5, 0.06), M["snow"], bevel=0.02, smooth=True, outline=0.5)
    for py in (-2.2, -1.1, 0.0, 1.1, 2.2):
        mb.add_box((0.46, py, 3.22), (0.06, 0.06, 0.92), M["dark_metal"], outline=0.4)

    # Vertical glowing Japanese street signboard projecting from 2nd floor
    mb.add_box((0.36, -W_road * 0.5 + 0.18, 4.25), (0.58, 0.18, 1.90), M["dark_metal"], bevel=0.02)
    mb.add_box((0.36, -W_road * 0.5 + 0.18, 4.25), (0.48, 0.21, 1.72), M["glow_sign_cyan"], outline=0.0)
    for bz in (4.80, 4.45, 4.10, 3.75):
        mb.add_box((0.36, -W_road * 0.5 + 0.18, bz), (0.30, 0.24, 0.11), M["glow_sign_white"], outline=0.0)

    # Thick cozy snow cap on roof + rooftop AC box
    mb.add_box((-D_back * 0.5, 0.0, H_total + 0.22), (D_back + 0.30, W_road + 0.30, 0.42), M["snow"], bevel=0.14, smooth=True)
    mb.add_box((-2.2, 1.2, H_total + 0.65), (0.90, 0.90, 0.55), M["pole"], bevel=0.03)

    return mb.build_mesh(add_outline_slot=True)


def build_vending_machine_prefab(name, body_mat, glow_mat, M):
    """Glowing Japanese drink vending machine with colorful mini drink rows (facing +X, height ~2.12m)."""
    mb = MeshBuilder(name, outline_mat=M["outline"])
    W, D, H = 1.00, 0.68, 2.08

    mb.add_box((0.0, 0.0, H * 0.5), (D, W, H), body_mat, bevel=0.03)
    mb.add_box((0.0, 0.0, 0.08), (D - 0.06, W - 0.06, 0.16), M["dark_metal"], outline=0.5)
    # Bright illuminated display showcase
    mb.add_box((D * 0.5 + 0.01, 0.0, 1.44), (0.04, W - 0.16, 0.92), glow_mat, outline=0.0)
    # 3 shelf divider bars + cute colorful drink bottle rows inside display!
    drink_mats = [M["red_accent"], M["stripe_cyan"], M["stripe_orange"], M["glow_sign_white"], M["bin_blue"]]
    for r_i, sz in enumerate((1.16, 1.44, 1.72)):
        mb.add_box((D * 0.5 + 0.035, 0.0, sz), (0.025, W - 0.18, 0.035), M["dark_metal"], outline=0.0)
        for c_i in range(5):
            cy = -0.32 + c_i * 0.16
            dmat = drink_mats[(r_i * 2 + c_i) % len(drink_mats)]
            mb.add_box((D * 0.5 + 0.036, cy, sz + 0.095), (0.022, 0.085, 0.13), dmat, outline=0.0)
    # Recessed lower pickup flap & coin/button panel
    mb.add_box((D * 0.5 + 0.01, -0.06, 0.46), (0.05, 0.62, 0.32), M["dark_metal"], outline=0.4)
    mb.add_box((D * 0.5 + 0.02, -0.06, 0.54), (0.04, 0.56, 0.08), glow_mat, outline=0.0)
    mb.add_box((D * 0.5 + 0.02, 0.34, 0.84), (0.04, 0.16, 0.24), M["glow_sign_white"], outline=0.0)
    # Cozy snow pillow cap on top
    mb.add_box((0.0, 0.0, H + 0.09), (D + 0.08, W + 0.08, 0.16), M["snow"], bevel=0.06, smooth=True)

    return mb.build_mesh(add_outline_slot=True)


def build_snow_pine_prefab(name, M, with_fairy_lights=False):
    """Stylized 4-tier winter evergreen loaded with fluffy bright snow boughs (base Z=0, height ~3.6m)."""
    mb = MeshBuilder(name, outline_mat=M["outline"])
    mb.add_cyl((0.0, 0.0, 0.42), 0.19, 0.13, 0.84, M["wood"], segs=7)

    tiers = [
        (1.05, 1.12, 0.24, 1.16),
        (1.80, 0.92, 0.20, 1.06),
        (2.48, 0.72, 0.14, 0.96),
        (3.08, 0.48, 0.02, 0.86),
    ]
    for zc, r_bot, r_top, h in tiers:
        mb.add_cyl((0.0, 0.0, zc), r_bot, r_top, h, M["pine"], segs=8, smooth=False)
        mb.add_cyl(
            (0.0, 0.0, zc + h * 0.14),
            r_bot * 0.91,
            max(0.03, r_top * 0.96),
            h * 0.74,
            M["snow"],
            segs=8,
            smooth=True,
        )

    if with_fairy_lights:
        for i in range(14):
            t = i / 13.0
            ang = t * math.pi * 4.5
            z = 0.85 + t * 2.30
            r = (1.0 - t * 0.72) * 0.98
            mb.add_sphere(
                (math.cos(ang) * r, math.sin(ang) * r, z),
                0.060,
                M["glow_fairy"],
                segs=6,
                rings=4,
                outline=0.0,
            )

    return mb.build_mesh(add_outline_slot=True)


def build_utility_pole_prefab(M):
    """Japanese concrete utility pole (`Denchu`) with cross-arms, pole transformer, AND seamless
    14.0m periodic overhead black power cables spanning Y in [-7.0, +7.0]."""
    mb = MeshBuilder("Prefab_UtilityPole", outline_mat=M["outline"])
    H = 6.55

    mb.add_cyl((0.0, 0.0, H * 0.5), 0.145, 0.095, H, M["pole"], segs=8)
    mb.add_cyl((0.0, 0.0, H + 0.03), 0.105, 0.08, 0.08, M["dark_metal"], segs=8)

    for az, arm_w in ((6.15, 1.55), (5.55, 1.35)):
        mb.add_box((0.0, 0.0, az), (arm_w, 0.08, 0.08), M["dark_metal"], outline=0.6)
        mb.add_box((-arm_w * 0.24, 0.0, az - 0.18), (0.04, 0.04, 0.44), M["dark_metal"], rot_xyz=(0.0, 0.65, 0.0), outline=0.0)
        mb.add_box((arm_w * 0.24, 0.0, az - 0.18), (0.04, 0.04, 0.44), M["dark_metal"], rot_xyz=(0.0, -0.65, 0.0), outline=0.0)
        for ix in (-arm_w * 0.44, 0.0, arm_w * 0.44):
            mb.add_cyl((ix, 0.0, az + 0.09), 0.045, 0.035, 0.12, M["snow"], segs=6, outline=0.0)

    # Cylindrical grey pole transformer drum
    mb.add_cyl((-0.34, 0.0, 4.72), 0.22, 0.22, 0.72, M["pole"], segs=10)
    mb.add_cyl((-0.34, 0.0, 5.10), 0.24, 0.22, 0.08, M["snow"], segs=10)
    mb.add_box((-0.18, 0.0, 4.88), (0.28, 0.10, 0.06), M["dark_metal"], outline=0.0)
    mb.add_box((-0.18, 0.0, 4.52), (0.28, 0.10, 0.06), M["dark_metal"], outline=0.0)

    # Seamless 14.0m overhead power cables (outline=0.0 so wires stay crisp & thin!)
    wire_configs = [
        (-0.68, 6.26, 0.58),
        (0.00, 6.26, 0.52),
        (0.68, 6.26, 0.60),
        (-0.59, 5.66, 0.48),
        (0.59, 5.66, 0.50),
    ]
    for wx, wz, sag in wire_configs:
        for sign_y in (-1.0, 1.0):
            pts = []
            segs = 7
            for k in range(segs + 1):
                u = k / segs
                wy = sign_y * (u * 7.0)
                dz = -sag * (1.0 - (1.0 - u) ** 2)
                pts.append((wx, wy, wz + dz))
            mb.add_tube(pts, radius=0.018, mat=M["cable"], sides=4, smooth=False, outline=0.0)

    return mb.build_mesh(add_outline_slot=True)


def build_traffic_light_prefab(M):
    """Japanese corner traffic signal pole with cantilevered overhead 3-lamp arm (+X)
    AND lower pedestrian crossing signal box."""
    mb = MeshBuilder("Prefab_TrafficLight", outline_mat=M["outline"])
    H = 4.75

    mb.add_cyl((0.0, 0.0, H * 0.5), 0.095, 0.075, H, M["pole"], segs=8)
    mb.add_cyl((0.0, 0.0, 0.08), 0.14, 0.12, 0.16, M["dark_metal"], segs=8)

    arm_len = 2.85
    mb.add_box((arm_len * 0.5, 0.0, H - 0.12), (arm_len, 0.07, 0.07), M["pole"], outline=0.7)
    mb.add_box((0.68, 0.0, H - 0.44), (0.05, 0.05, 1.28), M["pole"], rot_xyz=(0.0, -1.02, 0.0), outline=0.0)

    sig_x = arm_len - 0.35
    sig_z = H - 0.34
    mb.add_box((sig_x, 0.0, sig_z), (1.16, 0.28, 0.38), M["dark_metal"], bevel=0.03)
    mb.add_box((sig_x, 0.0, sig_z + 0.21), (1.12, 0.26, 0.07), M["snow"], bevel=0.02, smooth=True, outline=0.6)
    lens_specs = [(-0.34, M["glow_red"]), (0.0, M["chalk"]), (0.34, M["chalk"])]
    for lx, lmat in lens_specs:
        for sy in (-1.0, 1.0):
            mb.add_cyl(
                (sig_x + lx, sy * 0.15, sig_z),
                0.105,
                0.105,
                0.04,
                lmat,
                segs=10,
                rot_xyz=(math.pi * 0.5, 0.0, 0.0),
                outline=0.0,
            )
            mb.add_box((sig_x + lx, sy * 0.21, sig_z + 0.09), (0.20, 0.12, 0.03), M["dark_metal"], outline=0.0)

    # Lower pedestrian crossing signal box (Z = 2.48m)
    pz = 2.48
    mb.add_box((0.18, 0.0, pz), (0.26, 0.30, 0.64), M["dark_metal"], bevel=0.02)
    mb.add_box((0.18, 0.0, pz + 0.34), (0.26, 0.30, 0.06), M["snow"], bevel=0.02, smooth=True, outline=0.6)
    mb.add_box((0.32, 0.0, pz + 0.13), (0.04, 0.20, 0.20), M["glow_red"], outline=0.0)
    mb.add_box((0.32, 0.0, pz - 0.14), (0.04, 0.20, 0.20), M["chalk"], outline=0.0)
    mb.add_box((0.18, -0.16, pz + 0.13), (0.18, 0.04, 0.20), M["glow_red"], outline=0.0)
    mb.add_box((0.18, -0.16, pz - 0.14), (0.18, 0.04, 0.20), M["glow_green"], outline=0.0)

    return mb.build_mesh(add_outline_slot=True)


def build_guardrail_prefab(M):
    """Modular Japanese white/silver W-beam street guardrail (length 3.60m along Y, height 0.78m)."""
    mb = MeshBuilder("Prefab_Guardrail", outline_mat=M["outline"])
    L = 3.60

    for py in (-1.45, 0.0, 1.45):
        mb.add_cyl((0.0, py, 0.39), 0.048, 0.045, 0.78, M["guardrail"], segs=7)
        mb.add_cyl((0.0, py, 0.03), 0.085, 0.075, 0.06, M["dark_metal"], segs=7, outline=0.0)

    mb.add_box((0.03, 0.0, 0.64), (0.07, L, 0.11), M["guardrail"], bevel=0.015)
    mb.add_box((0.01, 0.0, 0.56), (0.05, L, 0.07), M["pole"], outline=0.5)
    mb.add_box((0.03, 0.0, 0.48), (0.07, L, 0.11), M["guardrail"], bevel=0.015)
    mb.add_box((0.02, 0.0, 0.73), (0.10, L - 0.06, 0.07), M["snow"], bevel=0.025, smooth=True, outline=0.8)

    return mb.build_mesh(add_outline_slot=True)


def build_streetlamp_prefab(M):
    """Japanese curved-gooseneck winter night streetlamp (height 4.85m, arm extends +X)."""
    mb = MeshBuilder("Prefab_StreetLamp", outline_mat=M["outline"])
    H = 4.20

    mb.add_cyl((0.0, 0.0, 0.22), 0.12, 0.085, 0.44, M["dark_metal"], segs=8)
    mb.add_cyl((0.0, 0.0, H * 0.5), 0.072, 0.052, H, M["dark_metal"], segs=8)

    arm_pts = [
        (0.00, 0.0, 4.10),
        (0.22, 0.0, 4.56),
        (0.68, 0.0, 4.84),
        (1.22, 0.0, 4.88),
        (1.65, 0.0, 4.74),
    ]
    mb.add_tube(arm_pts, radius=0.042, mat=M["dark_metal"], sides=6, smooth=True, outline=0.8)

    mb.add_box((1.73, 0.0, 4.72), (0.50, 0.28, 0.11), M["dark_metal"], bevel=0.02)
    mb.add_box((1.73, 0.0, 4.80), (0.46, 0.26, 0.07), M["snow"], bevel=0.025, smooth=True, outline=0.6)
    mb.add_box((1.73, 0.0, 4.63), (0.38, 0.20, 0.08), M["glow_lamp"], bevel=0.02, outline=0.0)

    return mb.build_mesh(add_outline_slot=True)


def build_trash_bin_prefab(name, body_mat, M):
    mb = MeshBuilder(name, outline_mat=M["outline"])
    mb.add_box((0.0, 0.0, 0.34), (0.42, 0.46, 0.68), body_mat, bevel=0.025)
    mb.add_box((-0.02, 0.0, 0.76), (0.42, 0.46, 0.22), body_mat, bevel=0.03)
    mb.add_box((0.18, 0.0, 0.72), (0.06, 0.30, 0.14), M["dark_metal"], outline=0.0)
    mb.add_box((-0.02, 0.0, 0.90), (0.38, 0.42, 0.07), M["snow"], bevel=0.025, smooth=True, outline=0.7)
    return mb.build_mesh(add_outline_slot=True)


def build_aframe_sign_prefab(M):
    mb = MeshBuilder("Prefab_AFrameSign", outline_mat=M["outline"])
    for s in (-1.0, 1.0):
        mb.add_box((s * 0.15, 0.0, 0.45), (0.045, 0.52, 0.90), M["wood"], rot_xyz=(0.0, -s * 0.22, 0.0), bevel=0.01)
        mb.add_box((s * 0.175, 0.0, 0.48), (0.02, 0.42, 0.64), M["chalk"], rot_xyz=(0.0, -s * 0.22, 0.0), outline=0.0)
        for lz in (0.64, 0.52, 0.40):
            mb.add_box((s * 0.19, 0.0, lz), (0.012, 0.28, 0.035), M["snow"], rot_xyz=(0.0, -s * 0.22, 0.0), outline=0.0)
    mb.add_box((0.0, 0.0, 0.91), (0.12, 0.50, 0.06), M["snow"], bevel=0.02, smooth=True, outline=0.6)
    return mb.build_mesh(add_outline_slot=True)


def build_postbox_prefab(M):
    mb = MeshBuilder("Prefab_Postbox", outline_mat=M["outline"])
    mb.add_cyl((0.0, 0.0, 0.34), 0.11, 0.095, 0.68, M["dark_metal"], segs=8)
    mb.add_cyl((0.0, 0.0, 0.04), 0.18, 0.16, 0.08, M["dark_metal"], segs=8, outline=0.0)
    mb.add_box((0.0, 0.0, 0.98), (0.44, 0.48, 0.66), M["red_accent"], bevel=0.04)
    mb.add_box((0.23, -0.10, 1.14), (0.04, 0.16, 0.04), M["dark_metal"], outline=0.0)
    mb.add_box((0.23, 0.10, 1.14), (0.04, 0.16, 0.04), M["dark_metal"], outline=0.0)
    mb.add_box((0.23, 0.0, 0.94), (0.02, 0.20, 0.04), M["snow"], outline=0.0)
    mb.add_box((0.23, 0.0, 0.86), (0.02, 0.04, 0.14), M["snow"], outline=0.0)
    mb.add_box((0.0, 0.0, 1.35), (0.50, 0.54, 0.12), M["snow"], bevel=0.05, smooth=True)
    return mb.build_mesh(add_outline_slot=True)


def build_snow_drift_prefab(M):
    """Low organic snowdrift that melts softly into the snowy sidewalk without a heavy base border."""
    mb = MeshBuilder("Prefab_SnowDrift", outline_mat=M["outline"])
    mb.add_sphere((0.0, 0.0, 0.02), (0.85, 1.15, 0.24), M["snow"], segs=10, rings=6, smooth=True, outline=0.0)
    mb.add_sphere((0.28, 0.50, 0.01), (0.58, 0.72, 0.19), M["snow"], segs=8, rings=5, smooth=True, outline=0.0)
    mb.add_sphere((-0.24, -0.45, 0.01), (0.52, 0.66, 0.17), M["snow"], segs=8, rings=5, smooth=True, outline=0.0)
    return mb.build_mesh(add_outline_slot=False)


def build_low_snow_hedge_prefab(M):
    mb = MeshBuilder("Prefab_LowSnowHedge", outline_mat=M["outline"])
    mb.add_box((0.0, 0.0, 0.34), (0.68, 3.20, 0.68), M["pine"], bevel=0.14, smooth=True)
    mb.add_box((0.0, 0.0, 0.66), (0.72, 3.16, 0.18), M["snow"], bevel=0.08, smooth=True)
    return mb.build_mesh(add_outline_slot=True)


# ---------------------------------------------------------------------------
# 4. Assemble Seamless Endless Street Module with True Linked-Data Instances
# ---------------------------------------------------------------------------

def clear_collection_objects(col):
    for obj in list(col.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for ch in col.children:
        clear_collection_objects(ch)


def place_instance(
    name,
    prefab_key,
    prefab_mesh,
    outline_slot,
    outline_weights,
    outline_thickness,
    col,
    parent,
    loc,
    rot_deg=(0.0, 0.0, 0.0),
    scale=(1.0, 1.0, 1.0),
):
    obj = bpy.data.objects.new(name, prefab_mesh)
    col.objects.link(obj)
    obj.parent = parent
    obj.location = Vector(loc)
    obj.rotation_euler = Euler(tuple(math.radians(a) for a in rot_deg), "XYZ")
    obj.scale = Vector(scale)
    obj["rr_prefab"] = prefab_key
    if outline_slot is not None:
        add_solidify_outline(obj, outline_slot, outline_weights, thickness=outline_thickness)
    return obj


def setup_night_preview_world_and_lights():
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"

    world = scene.world or bpy.data.worlds.new("World")
    scene.world = world
    nt = world.node_tree
    bg = next((n for n in nt.nodes if n.type == "BACKGROUND"), None)
    if bg:
        bg.inputs["Color"].default_value = (0.018, 0.028, 0.068, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    key = bpy.data.objects.get("Light_Key_Toon")
    if key and key.type == "LIGHT":
        key.data.color = (0.86, 0.93, 1.0)
        key.data.energy = 2.6 if key.data.type == "SUN" else 650.0


def build_environment(open_file=True, save_file=True):
    if open_file:
        bpy.ops.wm.open_mainfile(filepath=ENV_BLEND_PATH)

    env_col = bpy.data.collections.get("Environment")
    if not env_col:
        env_col = bpy.data.collections.new("Environment")
        bpy.context.scene.collection.children.link(env_col)

    ground_col = bpy.data.collections.get("Ground_And_Road")
    if not ground_col:
        ground_col = bpy.data.collections.new("Ground_And_Road")
        env_col.children.link(ground_col)

    props_col = bpy.data.collections.get("Props_And_Obstacles")
    if not props_col:
        props_col = bpy.data.collections.new("Props_And_Obstacles")
        env_col.children.link(props_col)

    clear_collection_objects(env_col)
    for me in list(bpy.data.meshes):
        if me.users == 0:
            bpy.data.meshes.remove(me)

    root = bpy.data.objects.new("Environment_Root", None)
    env_col.objects.link(root)
    root.location = (0.0, 0.0, 0.0)
    root["rr_tile_length"] = TILE_LENGTH
    root["rr_road_half_width"] = ROAD_HALF_W

    M = build_palette()

    prefabs = {}
    prefabs["RoadTile"] = (*build_road_tile_prefab(M), 0.0)
    prefabs["Bldg_YukiMart"] = (*build_yuki_mart_prefab(M), -0.024)
    prefabs["Bldg_WinterCafe"] = (*build_winter_cafe_prefab(M), -0.024)
    prefabs["Bldg_Townhouse"] = (*build_townhouse_prefab(M), -0.026)
    prefabs["Vending_Cyan"] = (*build_vending_machine_prefab("Prefab_Vending_Cyan", M["vend_ice"], M["glow_vend_cyan"], M), -0.016)
    prefabs["Vending_Pink"] = (*build_vending_machine_prefab("Prefab_Vending_Pink", M["vend_pink"], M["glow_vend_pink"], M), -0.016)
    prefabs["Vending_Mint"] = (*build_vending_machine_prefab("Prefab_Vending_Mint", M["vend_mint"], M["glow_vend_mint"], M), -0.016)
    prefabs["SnowPine"] = (*build_snow_pine_prefab("Prefab_SnowPine", M, with_fairy_lights=False), -0.020)
    prefabs["SnowPine_Lit"] = (*build_snow_pine_prefab("Prefab_SnowPine_Lit", M, with_fairy_lights=True), -0.020)
    prefabs["UtilityPole"] = (*build_utility_pole_prefab(M), -0.014)
    prefabs["TrafficLight"] = (*build_traffic_light_prefab(M), -0.014)
    prefabs["Guardrail"] = (*build_guardrail_prefab(M), -0.012)
    prefabs["StreetLamp"] = (*build_streetlamp_prefab(M), -0.013)
    prefabs["TrashBin_Blue"] = (*build_trash_bin_prefab("Prefab_TrashBin_Blue", M["bin_blue"], M), -0.012)
    prefabs["TrashBin_Teal"] = (*build_trash_bin_prefab("Prefab_TrashBin_Teal", M["bin_teal"], M), -0.012)
    prefabs["AFrameSign"] = (*build_aframe_sign_prefab(M), -0.012)
    prefabs["Postbox"] = (*build_postbox_prefab(M), -0.014)
    prefabs["SnowDrift"] = (*build_snow_drift_prefab(M), 0.0)
    prefabs["LowSnowHedge"] = (*build_low_snow_hedge_prefab(M), -0.016)

    def spawn(name, key, col, loc, rot=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0)):
        mesh, out_slot, out_w, thick = prefabs[key]
        return place_instance(name, key, mesh, out_slot, out_w, thick, col, root, loc, rot, scale)

    sw_z = SIDEWALK_H
    dx = SIDEWALK_SHIFT  # +1.125m outward shift on both sides for the 30% wider road

    def sx_far(x):
        return x - dx

    def sx_near(x):
        return x + dx

    # 1. Seamless Road & Snow Sidewalk Base
    spawn("Env_RoadTile_01", "RoadTile", ground_col, (0.0, 0.0, 0.0))

    # 2. Far Side (-X) Hero Buildings
    spawn("Env_YukiMart_01", "Bldg_YukiMart", props_col, (sx_far(-6.25), -0.30, sw_z))
    spawn("Env_WinterCafe_01", "Bldg_WinterCafe", props_col, (sx_far(-6.25), -10.80, sw_z))
    spawn("Env_Townhouse_01", "Bldg_Townhouse", props_col, (sx_far(-6.45), 10.60, sw_z))

    # 3. Glowing Japanese Vending Machines (3-pack right beside Yuki Mart + extra down street!)
    spawn("Env_Vending_Cyan_01", "Vending_Cyan", props_col, (sx_far(-6.20), 4.20, sw_z))
    spawn("Env_Vending_Pink_01", "Vending_Pink", props_col, (sx_far(-6.20), 5.28, sw_z))
    spawn("Env_Vending_Mint_01", "Vending_Mint", props_col, (sx_far(-6.20), 6.36, sw_z))
    spawn("Env_Vending_Cyan_02", "Vending_Cyan", props_col, (sx_far(-6.20), -7.25, sw_z))

    # 4. Storefront Hero Details
    spawn("Env_TrashBin_Blue_01", "TrashBin_Blue", props_col, (sx_far(-6.00), 3.05, sw_z))
    spawn("Env_TrashBin_Teal_01", "TrashBin_Teal", props_col, (sx_far(-6.00), 3.55, sw_z))
    spawn("Env_TrashBin_Blue_02", "TrashBin_Blue", props_col, (sx_far(-6.00), -13.65, sw_z))
    spawn("Env_AFrameSign_01", "AFrameSign", props_col, (sx_far(-5.78), -1.20, sw_z), rot=(0, 0, -14))
    spawn("Env_AFrameSign_02", "AFrameSign", props_col, (sx_far(-5.78), -9.20, sw_z), rot=(0, 0, 12))
    spawn("Env_Postbox_01", "Postbox", props_col, (sx_far(-5.10), 7.65, sw_z), rot=(0, 0, -10))

    # 5. Japanese Concrete Utility Poles + Seamless 14.0m Periodic Overhead Power Lines
    spawn("Env_UtilityPole_01", "UtilityPole", props_col, (sx_far(-4.65), -6.80, sw_z))
    spawn("Env_UtilityPole_02", "UtilityPole", props_col, (sx_far(-4.65), 7.20, sw_z))

    # 6. Japanese Overhead Traffic Lights & Pedestrian Signals (placed cleanly clear of Yuki Mart sign!)
    spawn("Env_TrafficLight_Far", "TrafficLight", props_col, (sx_far(-4.12), -3.95, sw_z), rot=(0, 0, 0))
    spawn("Env_TrafficLight_Near", "TrafficLight", props_col, (sx_near(4.12), 3.35, sw_z), rot=(0, 0, 180))

    # 7. Warm Curved-Arm Streetlamps along BOTH sidewalks
    spawn("Env_StreetLamp_Far_01", "StreetLamp", props_col, (sx_far(-4.25), -13.20, sw_z), rot=(0, 0, 0))
    spawn("Env_StreetLamp_Near_01", "StreetLamp", props_col, (sx_near(4.25), -10.50, sw_z), rot=(0, 0, 180))
    spawn("Env_StreetLamp_Near_02", "StreetLamp", props_col, (sx_near(4.25), 11.40, sw_z), rot=(0, 0, 180))

    # 8. Modular W-Beam White Metal Guardrails along BOTH curbs (opening cleanly for the crosswalk)
    far_guard_ys = (-12.15, -8.45, -4.75, 4.75, 8.45, 12.15)
    for i, gy in enumerate(far_guard_ys, 1):
        spawn(f"Env_Guardrail_Far_{i:02d}", "Guardrail", props_col, (sx_far(-3.96), gy, sw_z), rot=(0, 0, 0))
    for i, gy in enumerate(far_guard_ys, 1):
        spawn(f"Env_Guardrail_Near_{i:02d}", "Guardrail", props_col, (sx_near(3.96), gy, sw_z), rot=(0, 0, 180))

    # 9. Snow-Covered Pine / Evergreen Clusters
    pine_placements = [
        ("Env_SnowPine_Lit_01", "SnowPine_Lit", (sx_far(-7.85), 6.85, sw_z), (0, 0, 18), (0.98, 0.98, 1.02)),
        ("Env_SnowPine_Lit_02", "SnowPine_Lit", (sx_far(-7.90), -5.20, sw_z), (0, 0, -25), (0.94, 0.94, 0.98)),
        ("Env_SnowPine_01", "SnowPine", (sx_far(-7.65), 5.10, sw_z), (0, 0, 42), (1.06, 1.06, 1.12)),
        ("Env_SnowPine_02", "SnowPine", (sx_far(-8.80), 3.65, sw_z), (0, 0, 105), (1.18, 1.18, 1.24)),
        ("Env_SnowPine_03", "SnowPine", (sx_far(-6.90), -4.75, sw_z), (0, 0, 15), (1.05, 1.05, 1.08)),
        ("Env_SnowPine_04", "SnowPine", (sx_far(-7.55), -6.20, sw_z), (0, 0, 72), (0.92, 0.92, 0.96)),
        ("Env_SnowPine_05", "SnowPine", (sx_far(-9.40), -7.80, sw_z), (0, 0, 130), (1.22, 1.22, 1.30)),
        ("Env_SnowPine_06", "SnowPine", (sx_far(-11.60), -2.10, sw_z), (0, 0, 22), (1.28, 1.28, 1.38)),
        ("Env_SnowPine_07", "SnowPine", (sx_far(-11.90), 2.20, sw_z), (0, 0, 88), (1.20, 1.20, 1.28)),
        ("Env_SnowPine_08", "SnowPine", (sx_far(-11.40), 8.20, sw_z), (0, 0, 155), (1.24, 1.24, 1.32)),
        ("Env_SnowPine_09", "SnowPine", (sx_far(-11.20), -12.60, sw_z), (0, 0, 60), (1.22, 1.22, 1.30)),
        ("Env_SnowPine_10", "SnowPine", (sx_far(-7.20), 13.70, sw_z), (0, 0, 112), (0.98, 0.98, 1.04)),
        # Distant trees behind the near-side camera (zero camera obstruction!)
        ("Env_SnowPine_NearBg_01", "SnowPine", (sx_near(12.40), -9.80, sw_z), (0, 0, 35), (1.15, 1.15, 1.22)),
        ("Env_SnowPine_NearBg_02", "SnowPine", (sx_near(12.80), -2.00, sw_z), (0, 0, 95), (1.08, 1.08, 1.14)),
        ("Env_SnowPine_NearBg_03", "SnowPine", (sx_near(12.30), 6.40, sw_z), (0, 0, 140), (1.18, 1.18, 1.24)),
        ("Env_SnowPine_NearBg_04", "SnowPine", (sx_near(12.70), 12.20, sw_z), (0, 0, 200), (1.10, 1.10, 1.16)),
    ]
    for pname, pkey, ploc, prot, pscl in pine_placements:
        spawn(pname, pkey, props_col, ploc, rot=prot, scale=pscl)

    # 10. Low Snow Hedges on Near Sidewalk Verge
    for i, hy in enumerate((-11.6, -6.2, 6.2, 11.6), 1):
        spawn(f"Env_LowHedge_Near_{i:02d}", "LowSnowHedge", props_col, (sx_near(6.55), hy, sw_z))

    # 11. Organic Low Snow Drifts melting into the snowy sidewalk
    drifts = [
        (sx_far(-5.70), 2.90, 0.90, 0.80, 0.85, 15),
        (sx_far(-5.55), -3.55, 1.00, 0.85, 0.85, -20),
        (sx_far(-4.75), -6.65, 0.78, 0.70, 0.75, 35),
        (sx_far(-5.45), 7.60, 0.95, 0.88, 0.85, 10),
        (sx_far(-5.60), -13.10, 0.90, 0.82, 0.82, -12),
        (sx_far(-5.65), 13.40, 0.92, 0.85, 0.84, 24),
        (sx_near(5.15), -3.40, 0.92, 0.82, 0.72, -18),
        (sx_near(5.20), 4.10, 0.95, 0.85, 0.76, 22),
        (sx_near(5.40), -9.20, 1.00, 0.92, 0.80, 40),
        (sx_near(5.35), 9.60, 0.96, 0.88, 0.78, -32),
    ]
    for i, (dx_pos, dy, sx, sy, sz, rz) in enumerate(drifts, 1):
        spawn(
            f"Env_SnowDrift_{i:02d}",
            "SnowDrift",
            props_col,
            (dx_pos, dy, sw_z - 0.02),
            rot=(0, 0, rz),
            scale=(sx, sy, sz),
        )

    setup_night_preview_world_and_lights()
    bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=False, do_recursive=True)
    if save_file:
        bpy.ops.wm.save_as_mainfile(filepath=ENV_BLEND_PATH)

    all_objs = list(ground_col.objects) + list(props_col.objects)
    unique_meshes = {o.data.name for o in all_objs if o.type == "MESH"}
    raw_tris = 0
    for mname in unique_meshes:
        me = bpy.data.meshes[mname]
        me.calc_loop_triangles()
        raw_tris += len(me.loop_triangles)

    print("===BUILD_ENV_SUMMARY===")
    print(f"Saved: {ENV_BLEND_PATH}")
    print(f"Tile Length: {TILE_LENGTH}m | Road Width: {ROAD_HALF_W * 2}m")
    print(f"Total Placed Objects in 1 Tile: {len(all_objs)}")
    print(f"Unique Shared Prefab Meshes: {len(unique_meshes)} (linked-data duplicates!)")
    print(f"Total Unique Prefab Base Tris (before outline): {raw_tris}")
    print(f"Total Materials: {len(bpy.data.materials)}")


if __name__ == "__main__":
    build_environment()
