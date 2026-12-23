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
GIFTS_LAYOUT_OUT_PATH = os.path.join(PROJECT_DIR, "src", "config", "sleighGiftsLayout.json")
ENV_LAYOUT_OUT_PATH = os.path.join(PROJECT_DIR, "src", "config", "environmentLayout.json")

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
                # Blender's glTF exporter bakes each skinned eye object's rest location into its vertex
                # POSITION buffer, so compute the exact armature-space rest bbox from the eye object!
                eye_obj = bpy.data.objects.get("Grinch_Eye_L" if is_left else "Grinch_Eye_R")
                if eye_obj and eye_obj.type == "MESH" and eye_obj.data.vertices:
                    m_rest = eye_obj.matrix_basis
                    pts = [m_rest @ v.co for v in eye_obj.data.vertices]
                    bbox_min = [round(min(p[i] for p in pts), 5) for i in range(3)]
                    bbox_max = [round(max(p[i] for p in pts), 5) for i in range(3)]
                else:
                    loc_x = 0.034 if is_left else -0.034
                    bbox_min = [round(loc_x - 0.0305, 5), -0.118, 1.368]
                    bbox_max = [round(loc_x + 0.0305, 5), -0.073, 1.421]
                palette[mat.name] = {
                    "type": "grinch_eye",
                    "backfaceCull": bool(mat.use_backface_culling),
                    "centerX": 0.425 if is_left else 0.575,
                    "centerZ": 0.465,
                    "glintOffset": [-0.055, 0.05],
                    "glintRadius": 0.044,
                    "bboxMin": bbox_min,
                    "bboxMax": bbox_max,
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

        # 4. Flat / Emissive materials (outlines, ink lines, eye glints, glowing night lights)
        em = next((n for n in nodes if n.bl_idname == "ShaderNodeEmission"), None)
        if em and not em.inputs["Color"].is_linked:
            col = safe_rgb(em.inputs["Color"].default_value)
            strength = round(float(em.inputs["Strength"].default_value), 3)
            is_outline = mat.name in ("Mat_ToonOutline", "Mat_Toon_Outline") or mat.use_backface_culling
            is_glow = (not is_outline) and (strength > 1.05 or "Glow" in mat.name)
            palette[mat.name] = {
                "type": "outline" if is_outline else ("emissive" if is_glow else "flat"),
                "backfaceCull": bool(mat.use_backface_culling),
                "color": col,
                "strength": strength,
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


def collect_collection_objects(collection_name, extra_skip_collections=None):
    col = bpy.data.collections.get(collection_name)
    if not col:
        raise ValueError(f"Collection '{collection_name}' not found in {bpy.data.filepath}")
    skip = SKIP_COLLECTIONS | (set(extra_skip_collections) if extra_skip_collections else set())
    objs = []
    seen = set()

    def walk(c):
        if c.name in skip:
            return
        for o in c.objects:
            if o.name not in seen and o.type not in ("CAMERA", "LIGHT"):
                seen.add(o.name)
                objs.append(o)
        for ch in c.children:
            walk(ch)

    walk(col)
    return objs


def extract_sleigh_gifts_layout():
    """Extract every instanced gift inside the `Gifts` collection into a compact JSON manifest
    so Three.js can render all 60+ sleigh gifts using GPU `InstancedMesh` (only 5 draw calls!)
    instead of baking 60+ individual meshes & animation tracks into `reindeer-sleigh.glb`."""
    gifts_col = bpy.data.collections.get("Gifts")
    if not gifts_col:
        return None

    items = []
    for o in sorted(gifts_col.objects, key=lambda x: x.name):
        if o.type != "MESH" or not o.name.startswith("Gift_"):
            continue
        loc = list(o["rr_base_loc"]) if "rr_base_loc" in o else [round(v, 5) for v in o.location]
        rot = list(o["rr_base_rot"]) if "rr_base_rot" in o else [round(v, 5) for v in o.rotation_euler]
        size = list(o["rr_size"]) if "rr_size" in o else [round(0.20 * v, 5) for v in o.scale]
        box_mat = str(o["rr_box_mat"]) if "rr_box_mat" in o else (
            o.material_slots[0].material.name if len(o.material_slots) > 0 and o.material_slots[0].material else "Mat_Gift_Red"
        )
        rib_mat = str(o["rr_rib_mat"]) if "rr_rib_mat" in o else (
            o.material_slots[1].material.name if len(o.material_slots) > 1 and o.material_slots[1].material else "Mat_Gift_Yellow"
        )
        items.append({
            "name": o.name,
            "tier": int(o["rr_tier"]) if "rr_tier" in o else 1,
            "seed": int(o["rr_seed"]) if "rr_seed" in o else len(items) + 1,
            "hasBow": bool(o["rr_has_bow"]) if "rr_has_bow" in o else ("Bow" in (o.data.name if o.data else "")),
            "rotScale": round(float(o["rr_rot_scale"]), 4) if "rr_rot_scale" in o else 1.0,
            "locB": [round(float(v), 5) for v in loc],
            "rotB": [round(float(v), 5) for v in rot],
            "size": [round(float(v), 5) for v in size],
            "boxMat": box_mat,
            "ribMat": rib_mat,
        })

    scene = bpy.context.scene
    loop_duration = round((scene.frame_end - scene.frame_start + 1) / max(1, scene.render.fps), 4)
    return {
        "unitSize": 0.20,
        "loopDuration": loop_duration,
        "count": len(items),
        "gifts": items,
    }


def extract_and_deduplicate_environment_prefabs(objs):
    """For modular `environment.blend` scenes built with linked-data duplicates (`rr_prefab`),
    extract every instance transform into a compact JSON manifest and return ONLY ONE canonical
    zero-transform prefab object per unique prefab key so `environment.glb` stays ultra-lightweight
    and Three.js renders the entire endless street via GPU `THREE.InstancedMesh`."""
    root = bpy.data.objects.get("Environment_Root")
    tile_length = float(root["rr_tile_length"]) if (root and "rr_tile_length" in root) else 28.0
    road_half_width = float(root["rr_road_half_width"]) if (root and "rr_road_half_width" in root) else 3.75

    canonical_by_prefab = {}
    instances = []

    for o in sorted(objs, key=lambda x: x.name):
        if o.type != "MESH" or not o.data:
            continue
        prefab_key = str(o["rr_prefab"]) if "rr_prefab" in o else o.data.name
        node_name = f"Prefab_{prefab_key}" if not prefab_key.startswith("Prefab_") else prefab_key

        # Record exact world transform in Blender coordinates (Z-up)
        loc, rot_q, scl = o.matrix_world.decompose()
        rot_e = rot_q.to_euler("XYZ")
        instances.append({
            "name": o.name,
            "prefab": node_name,
            "locB": [round(float(v), 5) for v in loc],
            "rotB": [round(float(v), 5) for v in rot_e],
            "scaleB": [round(float(v), 5) for v in scl],
        })

        if node_name not in canonical_by_prefab:
            canonical_by_prefab[node_name] = o

    # Build clean canonical prefab list at origin (0,0,0), identity rot, unit scale
    canonical_objs = []
    for node_name, src_obj in sorted(canonical_by_prefab.items()):
        # Detach from parent and reset transform to origin in-memory (original .blend is never saved)
        src_obj.parent = None
        src_obj.name = node_name
        src_obj.location = (0.0, 0.0, 0.0)
        src_obj.rotation_euler = (0.0, 0.0, 0.0)
        src_obj.scale = (1.0, 1.0, 1.0)
        canonical_objs.append(src_obj)

    bpy.context.view_layer.update()

    layout = {
        "tileLength": round(tile_length, 4),
        "roadHalfWidth": round(road_half_width, 4),
        "prefabCount": len(canonical_objs),
        "instanceCount": len(instances),
        "instances": instances,
    }
    return canonical_objs, layout


def optimize_and_apply_modifiers(objs):
    """Apply MIRROR, kept SUBSURF, and SOLIDIFY in REST pose while preserving
    ARMATURE skinning and morph target shape keys (e.g. Grinch Paranoid)."""
    armatures = [o for o in objs if o.type == "ARMATURE"]
    for arm in armatures:
        arm.data.pose_position = "REST"
    bpy.context.view_layer.update()

    stats = {"meshes": 0, "total_tris": 0, "subsurf_dropped": [], "subsurf_kept": []}

    # Pre-pass: drop heavy SUBSURF & apply DATA_TRANSFER modifiers FIRST (while target body
    # meshes still have pure outward normals BEFORE SOLIDIFY adds flipped outline hulls!).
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

    # Apply DATA_TRANSFER modifiers while target meshes' SOLIDIFY modifiers are hidden
    solidify_restore = []
    for obj in objs:
        if obj.type != "MESH":
            continue
        for m in obj.modifiers:
            if m.type == "SOLIDIFY" and m.show_viewport:
                m.show_viewport = False
                solidify_restore.append(m)
    bpy.context.view_layer.update()

    for obj in objs:
        if obj.type != "MESH" or not obj.data:
            continue
        dt_mods = [m.name for m in obj.modifiers if m.type == "DATA_TRANSFER"]
        if not dt_mods:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        # Apply any kept SUBSURF before DATA_TRANSFER if present
        for m in list(obj.modifiers):
            if m.type in ("SUBSURF", "MIRROR", "DATA_TRANSFER"):
                bpy.ops.object.modifier_apply(modifier=m.name)

    for m in solidify_restore:
        m.show_viewport = True
    bpy.context.view_layer.update()

    for obj in objs:
        if obj.type != "MESH" or not obj.data:
            continue

        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj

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


def ensure_grinch_export_clean():
    """Ensure Grinch always exports with the Paranoid expression baked permanently
    (avoiding Draco morph-target issues) and outward-facing open-mouth/tongue normals."""
    import bmesh

    for name in ("Grinch_Head", "Grinch_Eyelids", "Grinch_Eyebrows", "Grinch_FaceLines"):
        obj = bpy.data.objects.get(name)
        if not obj or obj.type != "MESH" or not obj.data.shape_keys:
            continue
        for kb in obj.data.shape_keys.key_blocks:
            if kb.name != "Basis":
                kb.value = 1.0
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.shape_key_remove(all=True, apply_mix=True)

    mouth = bpy.data.objects.get("Grinch_OpenMouth")
    if mouth and mouth.type == "MESH":
        bm = bmesh.new()
        bm.from_mesh(mouth.data)
        flipped = 0
        for f in bm.faces:
            mname = mouth.data.materials[f.material_index].name if f.material_index < len(mouth.data.materials) else ""
            if mname in ("Mat_Grinch_MouthInterior", "Mat_Grinch_Tongue") and f.normal.y > 0.0:
                f.normal_flip()
                flipped += 1
        if flipped:
            bm.normal_update()
            bm.to_mesh(mouth.data)
            mouth.data.validate(verbose=False)
        bm.free()


def export_asset(
    blend_filename,
    collection_name,
    glb_filename,
    default_clip_name,
    palette,
    export_animations=True,
    extra_skip_collections=None,
    extract_gifts_layout=False,
    deduplicate_env_prefabs=False,
):
    blend_path = os.path.join(ASSETS_DIR, blend_filename)
    glb_path = os.path.join(MODELS_OUT_DIR, glb_filename)

    bpy.ops.wm.open_mainfile(filepath=blend_path)
    bpy.context.scene.frame_set(bpy.context.scene.frame_start)

    if blend_filename == "grinch.blend":
        ensure_grinch_export_clean()

    extract_materials_into(palette)
    gifts_layout = extract_sleigh_gifts_layout() if extract_gifts_layout else None
    convert_materials_for_gltf(palette)

    objs = collect_collection_objects(collection_name, extra_skip_collections=extra_skip_collections)
    env_layout = None
    if deduplicate_env_prefabs:
        objs, env_layout = extract_and_deduplicate_environment_prefabs(objs)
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
    elif anim_mode == "NLA_TRACKS":
        # Unmute all NLA tracks in memory so multi-clip assets export every authored clip cleanly
        # (original .blend files are never modified or saved by this exporter).
        for o in objs:
            if o.animation_data:
                for tr in o.animation_data.nla_tracks:
                    tr.mute = False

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
    if gifts_layout is not None:
        with open(GIFTS_LAYOUT_OUT_PATH, "w", encoding="utf-8") as f:
            json.dump(gifts_layout, f, indent=2)
            f.write("\n")
    if env_layout is not None:
        with open(ENV_LAYOUT_OUT_PATH, "w", encoding="utf-8") as f:
            json.dump(env_layout, f, indent=2)
            f.write("\n")

    res = {
        "source": blend_filename,
        "output": glb_filename,
        "size_kb": round(os.path.getsize(glb_path) / 1024, 1),
        "anim_mode": anim_mode if export_animations else "NONE",
        **stats,
    }
    if gifts_layout is not None:
        res["instanced_gifts_exported"] = gifts_layout["count"]
    if env_layout is not None:
        res["env_prefabs_exported"] = env_layout["prefabCount"]
        res["env_instances_per_tile"] = env_layout["instanceCount"]
        res["env_tile_length"] = env_layout["tileLength"]
    return res


def export_reusable_gift_prefab(glb_filename):
    """Export one ultra-lightweight modular Draco gift prefab (`gift.glb`) with TWO clean
    parts so Three.js `InstancedMesh` can render BOTH all 60+ sleigh gifts AND all falling gifts
    with zero duplicate geometry and uniform non-stretched bows:
      - `Gift_Box_Prefab` (0.20x0.20x0.20 centered at origin; slots: Mat_Gift_Box, Mat_Gift_Ribbon, Mat_ToonOutline)
      - `Gift_Bow_Prefab` (cartoon bow with base at origin; slots: Mat_Gift_Bow, Mat_ToonOutline)"""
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
    mat_bow = make_placeholder_mat("Mat_Gift_Bow", (0.88, 0.61, 0.115), False)
    mat_out_box = make_placeholder_mat("Mat_ToonOutline_Box", (0.0091, 0.007, 0.008), True)
    mat_out_bow = make_placeholder_mat("Mat_ToonOutline_Bow", (0.0091, 0.007, 0.008), True)

    s = 0.20
    pad = 0.0042

    # --- PART 1: Centered Unit Gift Box + 6-sided Wrap Ribbons + Outline ---
    box_mesh = bpy.data.meshes.new("Gift_Box_Prefab_Mesh")
    box_mesh.materials.append(mat_box)
    box_mesh.materials.append(mat_rib)
    box_mesh.materials.append(mat_out_box)

    bm = bmesh.new()
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    bmesh.ops.transform(bm, matrix=Matrix.Diagonal((s, s, s, 1.0)), verts=verts)
    edges = list({e for v in verts for e in v.link_edges})
    bev = bmesh.ops.bevel(
        bm, geom=edges, offset=0.009, offset_type="OFFSET", segments=1, profile=0.5, affect="EDGES", clamp_overlap=True
    )
    all_v = set(verts) | set(bev.get("verts", []))
    for f in bm.faces:
        if all(v in all_v for v in f.verts):
            f.material_index = 0
            f.smooth = False

    rw = s * 0.20
    for rx, ry, rz in ((rw, s + pad * 2, s + pad * 2), (s + pad * 2, rw, s + pad * 2)):
        rret = bmesh.ops.create_cube(bm, size=1.0)
        rverts = rret["verts"]
        bmesh.ops.transform(bm, matrix=Matrix.Diagonal((rx, ry, rz, 1.0)), verts=rverts)
        rvset = set(rverts)
        for f in bm.faces:
            if all(v in rvset for v in f.verts):
                f.material_index = 1
                f.smooth = False

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(box_mesh)
    bm.free()
    box_mesh.validate(verbose=False)

    box_obj = bpy.data.objects.new("Gift_Box_Prefab", box_mesh)
    bpy.context.scene.collection.objects.link(box_obj)
    mod_b = box_obj.modifiers.new(name="ToonOutline", type="SOLIDIFY")
    mod_b.thickness = -0.0042
    mod_b.offset = 1.0
    mod_b.use_even_offset = True
    mod_b.use_flip_normals = True
    mod_b.material_offset = 2

    # --- PART 2: Standalone Cartoon Bow (origin at base z=0) + Outline ---
    bow_mesh = bpy.data.meshes.new("Gift_Bow_Prefab_Mesh")
    bow_mesh.materials.append(mat_bow)
    bow_mesh.materials.append(mat_out_bow)

    bm2 = bmesh.new()
    scale_xy = 1.02
    kret = bmesh.ops.create_cube(bm2, size=1.0)
    kverts = kret["verts"]
    bmesh.ops.transform(
        bm2,
        matrix=Matrix.Translation((0.0, 0.0, 0.011 * scale_xy))
        @ Matrix.Diagonal((0.032 * scale_xy, 0.030 * scale_xy, 0.022 * scale_xy, 1.0)),
        verts=kverts,
    )
    for f in bm2.faces:
        f.material_index = 0
        f.smooth = False

    loop_len = 0.066 * scale_xy
    loop_h = 0.043 * scale_xy
    half_depth = 0.015 * scale_xy
    profile = [
        (0.008 * scale_xy, 0.005 * scale_xy),
        (0.036 * scale_xy, loop_h * 0.92),
        (loop_len * 0.92, loop_h * 1.00),
        (loop_len * 1.00, loop_h * 0.55),
        (loop_len * 0.72, 0.006 * scale_xy),
        (0.010 * scale_xy, 0.002 * scale_xy),
    ]
    n = len(profile)
    for sign in (-1.0, 1.0):
        fr = [bm2.verts.new((sign * r, -half_depth, zo)) for r, zo in profile]
        bk = [bm2.verts.new((sign * r, +half_depth, zo)) for r, zo in profile]
        for i in range(n):
            j = (i + 1) % n
            face = bm2.faces.new((fr[i], fr[j], bk[j], bk[i]) if sign > 0 else (bk[i], bk[j], fr[j], fr[i]))
            face.material_index = 0
            face.smooth = True
        ff = bm2.faces.new(fr if sign > 0 else list(reversed(fr)))
        fb = bm2.faces.new(list(reversed(bk)) if sign > 0 else bk)
        ff.material_index = fb.material_index = 0
        ff.smooth = fb.smooth = False

    bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces)
    bm2.to_mesh(bow_mesh)
    bm2.free()
    bow_mesh.validate(verbose=False)

    bow_obj = bpy.data.objects.new("Gift_Bow_Prefab", bow_mesh)
    bpy.context.scene.collection.objects.link(bow_obj)
    mod_w = bow_obj.modifiers.new(name="ToonOutline", type="SOLIDIFY")
    mod_w.thickness = -0.0038
    mod_w.offset = 1.0
    mod_w.use_even_offset = True
    mod_w.use_flip_normals = True
    mod_w.material_offset = 1

    total_tris = 0
    for o, mname in ((box_obj, mod_b.name), (bow_obj, mod_w.name)):
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=mname)
        o.data.validate(verbose=False)
        o.data.calc_loop_triangles()
        total_tris += len(o.data.loop_triangles)

    bpy.ops.object.select_all(action="DESELECT")
    box_obj.select_set(True)
    bow_obj.select_set(True)
    bpy.context.view_layer.objects.active = box_obj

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
        "source": "procedural_instanced_prefab",
        "output": glb_filename,
        "size_kb": round(os.path.getsize(glb_path) / 1024, 1),
        "meshes": 2,
        "total_tris": total_tris,
    }


def main():
    palette = {}
    report = {}

    exports = [
        ("santa.blend", "Santa_Character", "santa.glb", "Santa_Run", True, None, False, False),
        ("grinch.blend", "Character_Grinch", "grinch.glb", "Grinch_SleighRide", True, None, False, False),
        # Strip `Gifts` meshes from reindeer-sleigh.glb & export them as a tiny GPU-instanced layout JSON!
        ("reindeer-sleigh.blend", "Reindeer_And_Sleigh", "reindeer-sleigh.glb", "Sleigh_Drive", True, {"Gifts"}, True, False),
        # Deduplicate modular street prefabs into compact `environment.glb` + GPU-instanced `environmentLayout.json`!
        ("environment.blend", "Environment", "environment.glb", "Environment", False, None, False, True),
    ]

    for blend_file, col_name, glb_file, clip_name, has_anim, skip_cols, extract_gifts, dedup_env in exports:
        blend_path = os.path.join(ASSETS_DIR, blend_file)
        if not os.path.exists(blend_path):
            report[glb_file] = {"skipped": f"{blend_path} not found"}
            continue
        report[glb_file] = export_asset(
            blend_file,
            col_name,
            glb_file,
            clip_name,
            palette,
            export_animations=has_anim,
            extra_skip_collections=skip_cols,
            extract_gifts_layout=extract_gifts,
            deduplicate_env_prefabs=dedup_env,
        )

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
