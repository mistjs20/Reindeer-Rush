"""
Export all standalone Blender asset files (`assets/*.blend`) into Draco-compressed
GLB files under `public/game-assets/models/` and extract their exact toon material
definitions into `src/config/toonPalette.json`.

Original `.blend` files are NEVER modified or saved.

Usage:
    npm run export-models
  or:
    BLENDER_ASSETS_DIR="/path/to/reindeer-rush-3d/assets" npm run export-models
"""

import json
import os
import bpy

PROJECT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ASSETS_DIR = os.environ.get(
    "BLENDER_ASSETS_DIR",
    "/Users/mistjs/Desktop/reindeer-rush-3d/assets",
)
MODELS_OUT_DIR = os.path.join(PROJECT_DIR, "public", "game-assets", "models")
PALETTE_OUT_PATH = os.path.join(PROJECT_DIR, "src", "config", "toonPalette.json")

os.makedirs(MODELS_OUT_DIR, exist_ok=True)
os.makedirs(os.path.dirname(PALETTE_OUT_PATH), exist_ok=True)

SUBSURF_POLY_THRESHOLD = 600
SKIP_COLLECTIONS = {"_Preview_Lights_And_Cam", "Studio_Preview", "Studio_Lighting_And_Cameras"}


def safe_rgb(v):
    return [round(float(v[0]), 4), round(float(v[1]), 4), round(float(v[2]), 4)]


def extract_materials_into(palette):
    """Extract every toon / flat / procedural material in the currently open .blend."""
    for mat in bpy.data.materials:
        if mat.name.startswith("Mat_Turntable") or mat.name == "Mat_Studio_Floor":
            continue
        if not mat.node_tree:
            continue

        nodes = mat.node_tree.nodes

        # 1. Procedural special materials
        if mat.name in ("Mat_Grinch_Eye_L", "Mat_Grinch_Eye_R"):
            is_left = mat.name.endswith("_L")
            cr_iris = nodes.get("Color Ramp")
            cr_shade = nodes.get("Color Ramp.001")
            if cr_iris and cr_shade:
                palette[mat.name] = {
                    "type": "grinch_eye",
                    "backfaceCull": bool(mat.use_backface_culling),
                    "centerX": 0.425 if is_left else 0.575,
                    "centerZ": 0.465,
                    "glintOffset": [-0.055, 0.05],
                    "glintRadius": 0.044,
                    "bboxMin": [-0.0305, -0.0225, -0.0265],
                    "bboxMax": [0.0305, 0.0225, 0.0265],
                    "irisStops": [
                        {"pos": round(el.position, 4), "color": safe_rgb(el.color)}
                        for el in cr_iris.color_ramp.elements
                    ],
                    "shadeStops": [
                        {"pos": round(el.position, 4), "color": safe_rgb(el.color)}
                        for el in cr_shade.color_ramp.elements
                    ],
                    "fallbackColor": [0.956, 0.973, 0.982],
                }
            continue

        if mat.name == "Mat_Grinch_Head":
            cr_fur = nodes.get("Color Ramp")
            cr_face = nodes.get("Color Ramp.001")
            if cr_fur and cr_face:
                palette[mat.name] = {
                    "type": "grinch_head",
                    "backfaceCull": bool(mat.use_backface_culling),
                    "furStops": [
                        {"pos": round(el.position, 4), "color": safe_rgb(el.color)}
                        for el in cr_fur.color_ramp.elements
                    ],
                    "faceStops": [
                        {"pos": round(el.position, 4), "color": safe_rgb(el.color)}
                        for el in cr_face.color_ramp.elements
                    ],
                    "lipTint": [0.0116, 0.0242, 0.007],
                    "fallbackColor": [0.24, 0.5, 0.06],
                }
            continue

        if mat.name == "Mat_Reindeer_Coat":
            group = next((n for n in nodes if n.bl_idname == "ShaderNodeGroup"), None)
            if group:
                palette[mat.name] = {
                    "type": "reindeer_coat",
                    "backfaceCull": bool(mat.use_backface_culling),
                    "coat": {
                        "baseColor": [0.39, 0.205, 0.105],
                        "shadowColor": [0.195, 0.092, 0.046],
                        "highlightColor": [0.58, 0.35, 0.195],
                        "rimColor": [0.53, 0.31, 0.17],
                    },
                    "cream": {
                        "baseColor": [0.76, 0.56, 0.375],
                        "shadowColor": [0.48, 0.315, 0.19],
                        "highlightColor": [0.92, 0.77, 0.59],
                        "rimColor": [0.88, 0.72, 0.54],
                    },
                    "rimStrength": round(float(group.inputs["Rim Strength"].default_value), 4),
                    "specularStrength": round(float(group.inputs["Specular Strength"].default_value), 4),
                    "specularRoughness": round(float(group.inputs["Specular Roughness"].default_value), 4),
                    "shadowThreshold": round(float(group.inputs["Shadow Threshold"].default_value), 4),
                    "fallbackColor": [0.39, 0.205, 0.105],
                }
            continue

        # 2. NG_ToonShader materials (characters, sleigh, gifts, environment)
        group = next(
            (
                n
                for n in nodes
                if n.bl_idname == "ShaderNodeGroup"
                and n.node_tree
                and n.node_tree.name == "NG_ToonShader"
            ),
            None,
        )
        if group:
            base = safe_rgb(group.inputs["Base Color"].default_value)
            palette[mat.name] = {
                "type": "ng_toon",
                "backfaceCull": bool(mat.use_backface_culling),
                "baseColor": base,
                "shadowColor": safe_rgb(group.inputs["Shadow Color"].default_value),
                "highlightColor": safe_rgb(group.inputs["Highlight Color"].default_value),
                "rimColor": safe_rgb(group.inputs["Rim Color"].default_value),
                "rimStrength": round(float(group.inputs["Rim Strength"].default_value), 4),
                "specularStrength": round(float(group.inputs["Specular Strength"].default_value), 4),
                "specularRoughness": round(float(group.inputs["Specular Roughness"].default_value), 4),
                "shadowThreshold": round(float(group.inputs["Shadow Threshold"].default_value), 4),
                "fallbackColor": base,
            }
            continue

        # 3. Direct ColorRamp toon materials (Grinch body/bands/shoes/nose)
        cr = nodes.get("Color Ramp")
        if cr and cr.bl_idname == "ShaderNodeValToRGB":
            stops = [
                {"pos": round(el.position, 4), "color": safe_rgb(el.color)}
                for el in cr.color_ramp.elements
            ]
            mid_color = stops[len(stops) // 2]["color"]
            entry = {
                "type": "color_ramp",
                "backfaceCull": bool(mat.use_backface_culling),
                "stops": stops,
                "fallbackColor": mid_color,
            }
            cr_spec = nodes.get("Color Ramp.001")
            mix_spec = nodes.get("Mix")
            math_spec = nodes.get("Math")
            if cr_spec and mix_spec and math_spec:
                spec_stops = [round(el.position, 4) for el in cr_spec.color_ramp.elements]
                spec_color = safe_rgb(mix_spec.inputs[7].default_value)
                spec_strength = round(float(math_spec.inputs[1].default_value), 4)
                princ = next((n for n in nodes if n.bl_idname == "ShaderNodeBsdfPrincipled"), None)
                spec_rough = round(float(princ.inputs["Roughness"].default_value), 4) if princ else 0.24
                entry["specular"] = {
                    "min": spec_stops[0],
                    "max": spec_stops[-1],
                    "strength": spec_strength,
                    "roughness": spec_rough,
                    "color": spec_color,
                }
            palette[mat.name] = entry
            continue

        # 4. Flat emission materials (outlines, ink lines, eye glints)
        em = next((n for n in nodes if n.bl_idname == "ShaderNodeEmission"), None)
        if em and not em.inputs["Color"].is_linked:
            col = safe_rgb(em.inputs["Color"].default_value)
            is_outline = mat.name in ("Mat_ToonOutline", "Mat_Toon_Outline") or mat.use_backface_culling
            palette[mat.name] = {
                "type": "outline" if is_outline else "flat",
                "backfaceCull": bool(mat.use_backface_culling),
                "color": col,
                "fallbackColor": col,
            }


def convert_materials_for_gltf(palette):
    """Replace Blender-only toon node trees with clean Principled BSDF placeholders
    so exported GLBs keep exact material names, backface culling, and preview colors."""
    for mat in bpy.data.materials:
        entry = palette.get(mat.name)
        if not entry or not mat.node_tree:
            continue
        nt = mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        c = entry["fallbackColor"]
        bsdf.inputs["Base Color"].default_value = (c[0], c[1], c[2], 1.0)
        bsdf.inputs["Roughness"].default_value = 0.85
        bsdf.inputs["Metallic"].default_value = 0.0
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
        mat.use_backface_culling = bool(entry.get("backfaceCull", False))


def collect_collection_objects(collection_name):
    col = bpy.data.collections.get(collection_name)
    if not col:
        raise ValueError(f"Collection '{collection_name}' not found in {bpy.data.filepath}")
    objs = []
    seen = set()

    def walk(c):
        if c.name in SKIP_COLLECTIONS:
            return
        for o in c.objects:
            if o.name not in seen and o.type not in ("CAMERA", "LIGHT"):
                seen.add(o.name)
                objs.append(o)
        for ch in c.children:
            walk(ch)

    walk(col)
    return objs


def optimize_and_apply_modifiers(objs):
    """Apply MIRROR, kept SUBSURF, and SOLIDIFY in REST pose while preserving
    ARMATURE skinning and morph target shape keys (e.g. Grinch Paranoid)."""
    armatures = [o for o in objs if o.type == "ARMATURE"]
    for arm in armatures:
        arm.data.pose_position = "REST"
    bpy.context.view_layer.update()

    stats = {"meshes": 0, "total_tris": 0, "subsurf_dropped": [], "subsurf_kept": []}

    for obj in objs:
        if obj.type != "MESH" or not obj.data:
            continue

        non_arm_mods_pre = [m for m in obj.modifiers if m.type != "ARMATURE"]
        if obj.data.users > 1 and non_arm_mods_pre:
            obj.data = obj.data.copy()

        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj

        raw_polys = len(obj.data.polygons)

        arm_mods = [m.name for m in obj.modifiers if m.type == "ARMATURE"]
        for am_name in arm_mods:
            bpy.ops.object.modifier_move_to_index(modifier=am_name, index=len(obj.modifiers) - 1)

        for m in list(obj.modifiers):
            if m.type == "SUBSURF":
                if raw_polys >= SUBSURF_POLY_THRESHOLD:
                    obj.modifiers.remove(m)
                    stats["subsurf_dropped"].append(obj.name)
                else:
                    stats["subsurf_kept"].append(obj.name)

        non_arm_mods = [m for m in obj.modifiers if m.type != "ARMATURE"]

        if obj.data.shape_keys and non_arm_mods:
            sk = obj.data.shape_keys
            saved_keys = [(kb.name, float(kb.value)) for kb in sk.key_blocks]
            arm_mod_objs = [m for m in obj.modifiers if m.type == "ARMATURE"]
            for am in arm_mod_objs:
                am.show_viewport = False

            depsgraph = bpy.context.evaluated_depsgraph_get()
            sampled_coords = {}
            for kb_name, _ in saved_keys:
                for kb in sk.key_blocks:
                    if kb.name != "Basis":
                        kb.value = 1.0 if kb.name == kb_name else 0.0
                bpy.context.view_layer.update()
                eval_obj = obj.evaluated_get(depsgraph)
                eval_mesh = eval_obj.to_mesh()
                sampled_coords[kb_name] = [v.co.copy() for v in eval_mesh.vertices]
                eval_obj.to_mesh_clear()

            for kb in sk.key_blocks:
                if kb.name != "Basis":
                    kb.value = 0.0
            bpy.ops.object.shape_key_remove(all=True, apply_mix=False)

            for m in list(obj.modifiers):
                if m.type != "ARMATURE":
                    bpy.ops.object.modifier_apply(modifier=m.name)

            for am in arm_mod_objs:
                am.show_viewport = True

            vcount = len(obj.data.vertices)
            if all(len(c) == vcount for c in sampled_coords.values()):
                for kb_name, orig_val in saved_keys:
                    kb = obj.shape_key_add(name=kb_name, from_mix=False)
                    if kb_name != "Basis":
                        for i, co in enumerate(sampled_coords[kb_name]):
                            kb.data[i].co = co
                        kb.value = orig_val
        else:
            for m in list(obj.modifiers):
                if m.type != "ARMATURE":
                    bpy.ops.object.modifier_apply(modifier=m.name)

        obj.data.validate(verbose=False)
        obj.data.calc_loop_triangles()
        stats["meshes"] += 1
        stats["total_tris"] += len(obj.data.loop_triangles)

    for arm in armatures:
        arm.data.pose_position = "POSE"
    bpy.context.view_layer.update()
    return stats


def choose_animation_mode(objs, default_scene_clip):
    """If an armature has NLA tracks (multi-clip workflow), export all NLA tracks cleanly.
    Otherwise export the scene animation as a single clean clip."""
    has_nla = any(
        o.animation_data and len(o.animation_data.nla_tracks) > 0
        for o in objs
        if o.type == "ARMATURE"
    )
    if has_nla:
        return "NLA_TRACKS", default_scene_clip
    return "SCENE", default_scene_clip


def export_asset(blend_filename, collection_name, glb_filename, default_clip_name, palette, export_animations=True):
    blend_path = os.path.join(ASSETS_DIR, blend_filename)
    glb_path = os.path.join(MODELS_OUT_DIR, glb_filename)

    bpy.ops.wm.open_mainfile(filepath=blend_path)
    bpy.context.scene.frame_set(bpy.context.scene.frame_start)

    extract_materials_into(palette)
    convert_materials_for_gltf(palette)

    objs = collect_collection_objects(collection_name)
    stats = optimize_and_apply_modifiers(objs)

    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.hide_set(False)
        o.hide_viewport = False
        o.select_set(True)
    if objs:
        bpy.context.view_layer.objects.active = objs[0]

    anim_mode, clip_name = choose_animation_mode(objs, default_clip_name)
    if anim_mode == "SCENE":
        bpy.context.scene.name = clip_name

    kwargs = dict(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_animations=export_animations,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
        export_draco_color_quantization=10,
        export_draco_generic_quantization=12,
    )
    if export_animations:
        kwargs.update(
            export_animation_mode=anim_mode,
            export_anim_scene_split_object=False,
            export_bake_animation=True,
            export_optimize_animation_size=True,
            export_anim_slide_to_zero=True,
        )
        if anim_mode == "SCENE":
            kwargs["export_nla_strips_merged_animation_name"] = clip_name

    bpy.ops.export_scene.gltf(**kwargs)
    return {
        "source": blend_filename,
        "output": glb_filename,
        "size_kb": round(os.path.getsize(glb_path) / 1024, 1),
        "anim_mode": anim_mode if export_animations else "NONE",
        **stats,
    }


def export_reusable_gift_prefab(glb_filename):
    """Export one centered, ultra-lightweight Draco gift box prefab (`gift.glb`)
    built from the same beveled box + ribbons + cartoon bow + SOLIDIFY outline,
    with named slots (`Mat_Gift_Box`, `Mat_Gift_Ribbon`, `Mat_ToonOutline`) so
    Three.js can spawn unlimited random-color falling gifts with zero duplicate geometry."""
    import bmesh
    from mathutils import Matrix

    glb_path = os.path.join(MODELS_OUT_DIR, glb_filename)
    bpy.ops.wm.read_factory_settings(use_empty=True)

    def make_placeholder_mat(name, rgb, backface_cull=False):
        m = bpy.data.materials.new(name=name)
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.85
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
        m.use_backface_culling = backface_cull
        return m

    mat_box = make_placeholder_mat("Mat_Gift_Box", (0.62, 0.085, 0.075), False)
    mat_rib = make_placeholder_mat("Mat_Gift_Ribbon", (0.88, 0.61, 0.115), False)
    mat_out = make_placeholder_mat("Mat_ToonOutline", (0.0091, 0.007, 0.008), True)

    w, d, h = 0.22, 0.21, 0.22
    pad = 0.0045
    mesh = bpy.data.meshes.new("Gift_Prefab_Mesh")
    mesh.materials.append(mat_box)
    mesh.materials.append(mat_rib)
    mesh.materials.append(mat_out)

    bm = bmesh.new()
    # Centered around (0, 0, 0) so mid-air tumbling rotates around the center of mass!
    # Box body
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    bmesh.ops.transform(bm, matrix=Matrix.Diagonal((w, d, h, 1.0)), verts=verts)
    edges = list({e for v in verts for e in v.link_edges})
    bev = bmesh.ops.bevel(bm, geom=edges, offset=0.010, offset_type="OFFSET", segments=1, profile=0.5, affect="EDGES", clamp_overlap=True)
    all_v = set(verts) | set(bev.get("verts", []))
    for f in bm.faces:
        if all(v in all_v for v in f.verts):
            f.material_index = 0
            f.smooth = False

    # Cross ribbons (all 6 sides wrapped since falling gifts tumble upside-down too!)
    rw = min(w, d) * 0.195
    for rx, ry, rz in ((rw, d + pad * 2, h + pad * 2), (w + pad * 2, rw, h + pad * 2)):
        rret = bmesh.ops.create_cube(bm, size=1.0)
        rverts = rret["verts"]
        bmesh.ops.transform(bm, matrix=Matrix.Diagonal((rx, ry, rz, 1.0)), verts=rverts)
        rvset = set(rverts)
        for f in bm.faces:
            if all(v in rvset for v in f.verts):
                f.material_index = 1
                f.smooth = False

    # Cute cartoon bow on +Z top face
    top_z = h * 0.5 + pad
    scale_xy = 1.05
    # Center knot
    kret = bmesh.ops.create_cube(bm, size=1.0)
    kverts = kret["verts"]
    bmesh.ops.transform(
        bm,
        matrix=Matrix.Translation((0.0, 0.0, top_z + 0.011 * scale_xy))
        @ Matrix.Diagonal((0.032 * scale_xy, 0.030 * scale_xy, 0.022 * scale_xy, 1.0)),
        verts=kverts,
    )
    kvset = set(kverts)
    for f in bm.faces:
        if all(v in kvset for v in f.verts):
            f.material_index = 1
            f.smooth = False

    # 2 cartoon loops
    loop_len = 0.068 * scale_xy
    loop_h = 0.044 * scale_xy
    half_depth = 0.015 * scale_xy
    profile = [
        (0.008 * scale_xy, 0.005 * scale_xy),
        (0.038 * scale_xy, loop_h * 0.92),
        (loop_len * 0.92, loop_h * 1.00),
        (loop_len * 1.00, loop_h * 0.55),
        (loop_len * 0.72, 0.006 * scale_xy),
        (0.010 * scale_xy, 0.002 * scale_xy),
    ]
    n = len(profile)
    for sign in (-1.0, 1.0):
        fr = [bm.verts.new((sign * r, -half_depth, top_z + zo)) for r, zo in profile]
        bk = [bm.verts.new((sign * r, +half_depth, top_z + zo)) for r, zo in profile]
        for i in range(n):
            j = (i + 1) % n
            face = bm.faces.new((fr[i], fr[j], bk[j], bk[i]) if sign > 0 else (bk[i], bk[j], fr[j], fr[i]))
            face.material_index = 1
            face.smooth = True
        ff = bm.faces.new(fr if sign > 0 else list(reversed(fr)))
        fb = bm.faces.new(list(reversed(bk)) if sign > 0 else bk)
        ff.material_index = fb.material_index = 1
        ff.smooth = fb.smooth = False

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.validate(verbose=False)

    obj = bpy.data.objects.new("Gift_Prefab", mesh)
    bpy.context.scene.collection.objects.link(obj)
    mod = obj.modifiers.new(name="ToonOutline", type="SOLIDIFY")
    mod.thickness = -0.0042
    mod.offset = 1.0
    mod.use_even_offset = True
    mod.use_flip_normals = True
    mod.material_offset = 2

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.data.validate(verbose=False)
    obj.data.calc_loop_triangles()
    tris = len(obj.data.loop_triangles)

    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_animations=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
    )
    return {
        "source": "procedural_prefab",
        "output": glb_filename,
        "size_kb": round(os.path.getsize(glb_path) / 1024, 1),
        "meshes": 1,
        "total_tris": tris,
    }


def main():
    palette = {}
    report = {}

    exports = [
        ("santa.blend", "Santa_Character", "santa.glb", "Santa_Run", True),
        ("grinch.blend", "Character_Grinch", "grinch.glb", "Grinch_SleighRide", True),
        ("reindeer-sleigh.blend", "Reindeer_And_Sleigh", "reindeer-sleigh.glb", "Sleigh_Drive", True),
        ("environment.blend", "Environment", "environment.glb", "Environment", False),
    ]

    for blend_file, col_name, glb_file, clip_name, has_anim in exports:
        blend_path = os.path.join(ASSETS_DIR, blend_file)
        if not os.path.exists(blend_path):
            report[glb_file] = {"skipped": f"{blend_path} not found"}
            continue
        report[glb_file] = export_asset(blend_file, col_name, glb_file, clip_name, palette, export_animations=has_anim)

    report["gift.glb"] = export_reusable_gift_prefab("gift.glb")

    with open(PALETTE_OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(palette, f, indent=2, sort_keys=True)
        f.write("\n")

    report["palette_materials"] = len(palette)

    print("===EXPORT_REPORT_START===")
    print(json.dumps(report, indent=2))
    print("===EXPORT_REPORT_END===")


if __name__ == "__main__":
    main()
