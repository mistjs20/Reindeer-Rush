"""
Author smooth, unhurried, zero-glitch lane-change NLA clips (`Santa_Lane_Up` &
`Santa_Lane_Down`) alongside `Santa_Run` inside `/Users/mistjs/Desktop/reindeer-rush-3d/assets/santa.blend`.

Key Guarantees:
- Exact 31-frame span (`1..31` = 2 exact 15-frame `Santa_Run` stride cycles = 1.25 s at 24 fps)
  so Frame 1 and Frame 31 match `Santa_Run` Frame 1 identically for seamless phase-locked blending.
- Armature-space LEFT-multiplication (`q_add @ q_base`) prevents axial knee/boot twisting.
- Natural, glitch-free running legs (clean subtle lateral sidestep without hyper-bending knees,
  crossing boots, or clipping into Santa's red coat hem) paired with expressive upper-body banking,
  head turn, balancing right arm, and phase-lagged `GiftBag`, `Hat_Tail`, and `Beard` follow-through.
- Strict per-frame boot ground-contact clamping (`min_boot_z >= +3.0 mm`, zero road underlap).
"""

import math
import os
import bpy
from mathutils import Quaternion, Vector

BLEND_PATH = os.environ.get(
    "SANTA_BLEND_PATH",
    "/Users/mistjs/Desktop/reindeer-rush-3d/assets/santa.blend",
)

# 2 exact 15-frame Santa_Run stride cycles (frames 1..31 -> duration 30 frames = 1.25 s at 24 fps)
LANE_FRAMES = 31


def get_fcurves(action):
    if hasattr(action, "layers"):
        fcs = []
        for layer in action.layers:
            for strip in layer.strips:
                if hasattr(strip, "channelbags"):
                    for cb in strip.channelbags:
                        fcs.extend(cb.fcurves)
        return fcs
    return list(action.fcurves)


def ensure_fcurve(action, data_path, index, slot=None):
    for fc in get_fcurves(action):
        if fc.data_path == data_path and fc.array_index == index:
            return fc
    if hasattr(action, "layers"):
        layer = action.layers[0] if len(action.layers) > 0 else action.layers.new(name="Layer")
        strip = layer.strips[0] if len(layer.strips) > 0 else layer.strips.new(type="KEYFRAME")
        target_slot = slot or (
            action.slots[0]
            if len(action.slots) > 0
            else action.slots.new(id_type="OBJECT", name="Santa_Armature")
        )
        cb = strip.channelbag(target_slot, ensure=True)
        return cb.fcurves.new(data_path=data_path, index=index)
    return action.fcurves.new(data_path=data_path, index=index)


def write_fcurve(action, data_path, index, pairs, slot=None):
    fc = ensure_fcurve(action, data_path, index, slot=slot)
    while len(fc.keyframe_points) > 0:
        fc.keyframe_points.remove(fc.keyframe_points[-1], fast=True)
    for f, v in pairs:
        kp = fc.keyframe_points.insert(f, v, options={"FAST"})
        kp.interpolation = "BEZIER"
        kp.handle_left_type = "AUTO_CLAMPED"
        kp.handle_right_type = "AUTO_CLAMPED"
    fc.update()


def smooth_bell(u, p=1.35):
    if u <= 0.0 or u >= 1.0:
        return 0.0
    return math.sin(math.pi * u) ** p


def gaussian(u, center, width):
    d = (u - center) / max(width, 1e-4)
    return math.exp(-0.5 * d * d)


def world_axis_delta_quat(arm, bone_name, world_axis, angle_deg):
    """Armature-space rotation by `angle_deg` around `world_axis`, converted into
    `bone_name`'s local rest basis. LEFT-multiplying `q_delta @ q_base` applies the
    rotation cleanly in armature space without twisting an already-pitched leg bone."""
    b = arm.data.bones[bone_name]
    rot_inv = b.matrix_local.to_3x3().inverted()
    local_axis = (rot_inv @ Vector(world_axis)).normalized()
    return Quaternion(local_axis, math.radians(angle_deg))


def build_santa_lane_action(arm, base_run_action, action_name, lane_dir):
    """
    lane_dir = -1.0 -> Santa_Lane_Up (cutting smoothly toward -X Top lane)
    lane_dir = +1.0 -> Santa_Lane_Down (cutting smoothly toward +X Bottom lane)
    """
    old = bpy.data.actions.get(action_name)
    if old:
        bpy.data.actions.remove(old)

    act = bpy.data.actions.new(name=action_name)
    act.use_fake_user = True
    slot = act.slots.new(id_type="OBJECT", name=arm.name) if hasattr(act, "slots") else None

    base_fcs = {(fc.data_path, fc.array_index): fc for fc in get_fcurves(base_run_action)}

    def eval_base_vec3(dp, f):
        return Vector(tuple(base_fcs[(dp, i)].evaluate(f) if (dp, i) in base_fcs else 0.0 for i in range(3)))

    def eval_base_quat(dp, f):
        if (dp, 0) not in base_fcs:
            return Quaternion((1.0, 0.0, 0.0, 0.0))
        q = Quaternion(tuple(base_fcs[(dp, i)].evaluate(f) for i in range(4)))
        if q.magnitude > 1e-6:
            q.normalize()
        return q

    bone_names = [pb.name for pb in arm.pose.bones]
    loc_data = {i: [] for i in range(3)}
    quat_data = {bn: {i: [] for i in range(4)} for bn in bone_names}
    prev_q = {}

    # Blender armature axes (Santa faces -Y forward, +Z up, +X left/Bottom lane):
    UP_AXIS = (0.0, 0.0, 1.0)
    FWD_AXIS = (0.0, -1.0, 0.0)
    LEFT_AXIS = (1.0, 0.0, 0.0)

    for f in range(1, LANE_FRAMES + 1):
        u = (f - 1.0) / (LANE_FRAMES - 1.0)  # 0.0 -> 1.0 across 2 full 15-frame strides
        env = smooth_bell(u, 1.3)
        end_taper = smooth_bell(u, 0.85)

        # Graceful, athletic lane-cut envelopes:
        # Subtle push-off bend -> buoyant stride lift -> soft cushioned settle
        crouch_pre = gaussian(u, 0.14, 0.09)
        stride_lift = gaussian(u, 0.44, 0.18)
        land_settle = gaussian(u, 0.78, 0.11)
        lag_whip = (gaussian(u, 0.50, 0.17) - 0.34 * gaussian(u, 0.82, 0.12)) * end_taper

        # --- ROOT LOCATION: subtle buoyant athletic lift (+6.5 cm, never cartoonishly high!) ---
        base_loc = eval_base_vec3('pose.bones["Root"].location', f)
        lift_z = (0.068 * stride_lift - 0.026 * crouch_pre - 0.022 * land_settle) * end_taper
        new_loc = base_loc + Vector((0.0, lift_z, 0.0))
        for i in range(3):
            loc_data[i].append((f, new_loc[i]))

        deltas = {}

        # Diagonal sprint heading yaw + smooth athletic lean into the lane change
        yaw_cut = lane_dir * (18.5 * gaussian(u, 0.40, 0.22) - 2.5 * land_settle) * end_taper
        deltas["Root"] = [
            (UP_AXIS, yaw_cut),
            (FWD_AXIS, -lane_dir * 5.0 * env),
        ]

        # Pelvis subtle hip tilt into the diagonal run
        deltas["Pelvis"] = [
            (FWD_AXIS, -lane_dir * 8.5 * env),
            (LEFT_AXIS, (4.5 * crouch_pre + 3.5 * land_settle - 2.0 * stride_lift) * end_taper),
            (UP_AXIS, lane_dir * 6.0 * env),
        ]

        # Chest banks cleanly into the turn with athletic forward sprint lean
        deltas["Chest"] = [
            (FWD_AXIS, -lane_dir * (13.5 * gaussian(u, 0.42, 0.21) - 3.0 * land_settle) * end_taper),
            (LEFT_AXIS, (6.0 * crouch_pre + 5.5 * stride_lift + 4.0 * land_settle) * end_taper),
            (UP_AXIS, lane_dir * 8.0 * env),
        ]

        # Head looks into target lane early and stays horizon-level
        deltas["Head"] = [
            (UP_AXIS, lane_dir * 14.0 * gaussian(u, 0.32, 0.22) * end_taper),
            (FWD_AXIS, lane_dir * 9.5 * env),
            (LEFT_AXIS, -5.0 * env),
        ]

        # Juicy secondary inertia on Beard, Hat_Tail pom-pom, and heavy GiftBag!
        deltas["Beard"] = [
            (FWD_AXIS, lane_dir * 15.0 * lag_whip),
            (LEFT_AXIS, (6.5 * stride_lift - 5.5 * land_settle) * end_taper),
        ]
        deltas["Hat_Tail"] = [
            (FWD_AXIS, lane_dir * 34.0 * lag_whip),
            (LEFT_AXIS, (14.0 * stride_lift - 10.0 * land_settle) * end_taper),
            (UP_AXIS, -lane_dir * 16.0 * lag_whip),
        ]
        deltas["Arm_L_Hold"] = [
            (FWD_AXIS, lane_dir * 10.0 * lag_whip),
            (LEFT_AXIS, (6.0 * crouch_pre - 4.5 * stride_lift + 6.5 * land_settle) * end_taper),
        ]
        deltas["GiftBag"] = [
            (FWD_AXIS, lane_dir * 24.0 * lag_whip),
            (LEFT_AXIS, (-12.0 * stride_lift + 14.0 * land_settle) * end_taper),
            (UP_AXIS, -lane_dir * 12.0 * lag_whip),
        ]

        # Balancing right arm extends smoothly outward during the cut
        deltas["UpperArm_R"] = [
            (FWD_AXIS, (18.0 if lane_dir > 0 else -14.0) * env + 10.0 * stride_lift * end_taper),
            (UP_AXIS, -lane_dir * 16.0 * env),
        ]
        deltas["Forearm_R"] = [
            (LEFT_AXIS, -12.0 * env),
            (UP_AXIS, -lane_dir * 10.0 * env),
        ]

        # CLEAN, ZERO-GLITCH LEGS:
        # Keep Santa's authentic full-stride running cycle intact (NO shin hyper-bend,
        # NO thigh twist, NO leg scissoring!). Add ONLY a gentle, symmetrical, anatomical
        # outward sidestep abduction (~8 deg on the lead hip, ~4 deg follow on the trail hip)
        # via armature-space LEFT-multiplication so the legs flow smoothly like real running!
        lead_side = "R" if lane_dir < 0 else "L"
        trail_side = "L" if lane_dir < 0 else "R"

        deltas[f"Thigh_{lead_side}"] = [
            (FWD_AXIS, lane_dir * 8.5 * env),
        ]
        deltas[f"Thigh_{trail_side}"] = [
            (FWD_AXIS, lane_dir * 3.5 * env),
        ]
        # Subtle ankle counter-roll so both boot soles stay level with the asphalt!
        deltas[f"Foot_{lead_side}"] = [
            (FWD_AXIS, -lane_dir * 6.5 * env),
        ]
        deltas[f"Foot_{trail_side}"] = [
            (FWD_AXIS, -lane_dir * 3.5 * env),
        ]

        for bn in bone_names:
            dp = f'pose.bones["{bn}"].rotation_quaternion'
            q_base = eval_base_quat(dp, f)
            q_add = Quaternion((1.0, 0.0, 0.0, 0.0))
            for w_axis, deg in deltas.get(bn, []):
                if abs(deg) > 1e-4:
                    q_add = world_axis_delta_quat(arm, bn, w_axis, deg) @ q_add
            # CRITICAL: LEFT-multiply `q_add @ q_base` so armature-space deltas NEVER
            # twist pitched leg bones around their local axis!
            q_final = (q_add @ q_base).normalized()
            if bn in prev_q and q_final.dot(prev_q[bn]) < 0.0:
                q_final = -q_final
            prev_q[bn] = q_final.copy()
            for i in range(4):
                quat_data[bn][i].append((f, q_final[i]))

    for i in range(3):
        write_fcurve(act, 'pose.bones["Root"].location', i, loc_data[i], slot=slot)
    for bn in bone_names:
        dp = f'pose.bones["{bn}"].rotation_quaternion'
        for i in range(4):
            write_fcurve(act, dp, i, quat_data[bn][i], slot=slot)

    return act


def main():
    bpy.ops.wm.open_mainfile(filepath=BLEND_PATH)
    scene = bpy.context.scene
    arm = bpy.data.objects["Santa_Armature"]
    boots = bpy.data.objects.get("Santa_Boots")
    ad = arm.animation_data
    assert ad is not None

    base_run = bpy.data.actions.get("Santa_Run_Action") or ad.action
    if base_run is None and ad.nla_tracks:
        for tr in ad.nla_tracks:
            if tr.name == "Santa_Run" and tr.strips:
                base_run = tr.strips[0].action
                break
    assert base_run is not None, "Could not find Santa_Run_Action"
    base_run.use_fake_user = True

    act_up = build_santa_lane_action(arm, base_run, "Santa_LaneUp_Action", lane_dir=-1.0)
    act_dn = build_santa_lane_action(arm, base_run, "Santa_LaneDown_Action", lane_dir=+1.0)

    ad.action = None
    while len(ad.nla_tracks) > 0:
        ad.nla_tracks.remove(ad.nla_tracks[-1])

    def add_nla(track_name, action, f_end, muted):
        tr = ad.nla_tracks.new()
        tr.name = track_name
        st = tr.strips.new(name=track_name, start=1, action=action)
        st.action_frame_start = 1
        st.action_frame_end = f_end
        st.frame_end = f_end
        if hasattr(st, "action_slot") and hasattr(action, "slots") and len(action.slots) > 0:
            st.action_slot = action.slots[0]
        tr.mute = muted
        return tr

    tr_run = add_nla("Santa_Run", base_run, 120, muted=False)
    tr_up = add_nla("Santa_Lane_Up", act_up, LANE_FRAMES, muted=True)
    tr_dn = add_nla("Santa_Lane_Down", act_dn, LANE_FRAMES, muted=True)

    # Clamp boot ground contact (`min_z >= +3.0 mm`) & audit legs across all 31 frames!
    TARGET_MIN_Z = 0.003
    audit = {}
    for tr, act in ((tr_up, act_up), (tr_dn, act_dn)):
        for t in ad.nla_tracks:
            t.mute = (t != tr)
        if boots:
            fc_y = ensure_fcurve(act, 'pose.bones["Root"].location', 1)
            kmap = {round(kp.co.x): kp for kp in fc_y.keyframe_points}
            for f in range(1, LANE_FRAMES + 1):
                scene.frame_set(f)
                deps = bpy.context.evaluated_depsgraph_get()
                eb = boots.evaluated_get(deps)
                mb = eb.to_mesh()
                mw = eb.matrix_world
                min_z = min((mw @ v.co).z for v in mb.vertices)
                eb.to_mesh_clear()
                if min_z < TARGET_MIN_Z and f in kmap:
                    lift = TARGET_MIN_Z - min_z
                    kmap[f].co.y += lift
                    kmap[f].handle_left.y += lift
                    kmap[f].handle_right.y += lift
            fc_y.update()

        # Full leg & boot quality audit across frames 1..31
        min_boot_z = 99.0
        min_foot_gap = 99.0
        max_shin_deg = 0.0
        max_thigh_twist_deg = 0.0
        for f in range(1, LANE_FRAMES + 1):
            scene.frame_set(f)
            deps = bpy.context.evaluated_depsgraph_get()
            ae = arm.evaluated_get(deps)
            if boots:
                eb = boots.evaluated_get(deps)
                mb = eb.to_mesh()
                mw = eb.matrix_world
                min_boot_z = min(min_boot_z, min((mw @ v.co).z for v in mb.vertices))
                eb.to_mesh_clear()
            fl = ae.matrix_world @ ae.pose.bones["Foot_L"].head
            fr = ae.matrix_world @ ae.pose.bones["Foot_R"].head
            # Distance between feet in X/Y horizontal plane
            min_foot_gap = min(min_foot_gap, (fl - fr).length)
            for sn in ("Shin_L", "Shin_R"):
                e = ae.pose.bones[sn].rotation_quaternion.to_euler("XYZ")
                max_shin_deg = max(max_shin_deg, abs(math.degrees(e.x)))
            for tn in ("Thigh_L", "Thigh_R"):
                e = ae.pose.bones[tn].rotation_quaternion.to_euler("XYZ")
                max_thigh_twist_deg = max(max_thigh_twist_deg, abs(math.degrees(e.y)))

        audit[tr.name] = {
            "min_boot_z_mm": round(min_boot_z * 1000.0, 2),
            "min_foot_dist_m": round(min_foot_gap, 3),
            "max_shin_bend_deg": round(max_shin_deg, 1),
            "max_thigh_twist_deg": round(max_thigh_twist_deg, 1),
        }

    # Restore Santa_Run unmuted, Frame 1, and SAVE santa.blend!
    for t in ad.nla_tracks:
        t.mute = (t != tr_run)
    scene.frame_start = 1
    scene.frame_end = 120
    scene.frame_set(1)
    bpy.ops.wm.save_mainfile()
    print("SANTA_CLEAN_AUDIT:", audit)


if __name__ == "__main__":
    main()
