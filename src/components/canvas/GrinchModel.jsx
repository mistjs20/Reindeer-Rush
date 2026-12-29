import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useAnimations, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { applyToonMaterials } from '../../utils/toonMaterial'

const DEG_TO_RAD = Math.PI / 180

function startGrinchAction(action, isOneShot, rate) {
  action.reset()
  action.setLoop(isOneShot ? THREE.LoopOnce : THREE.LoopRepeat, isOneShot ? 1 : Infinity)
  Object.assign(action, { clampWhenFinished: isOneShot })
  action.setEffectiveWeight(1)
  action.setEffectiveTimeScale(rate)
  action.play()
}

/**
 * Zero-allocation scratch objects for 60 FPS analytical 2-bone arm IK.
 */
function createIkScratch() {
  return {
    rootInv: new THREE.Matrix4(),
    rootQuat: new THREE.Quaternion(),
    rootQuatInv: new THREE.Quaternion(),
    tmpMat: new THREE.Matrix4(),
    tmpQuat: new THREE.Quaternion(),
    tmpQuat2: new THREE.Quaternion(),
    tmpEuler: new THREE.Euler(0, 0, 0, 'XYZ'),
    targetPosL: new THREE.Vector3(),
    targetPosR: new THREE.Vector3(),
    targetQuatL: new THREE.Quaternion(),
    targetQuatR: new THREE.Quaternion(),
    baseElbowL: new THREE.Vector3(),
    baseElbowR: new THREE.Vector3(),
    sPos: new THREE.Vector3(),
    ePos: new THREE.Vector3(),
    wPos: new THREE.Vector3(),
    toTarget: new THREE.Vector3(),
    dir: new THREE.Vector3(),
    pole: new THREE.Vector3(),
    poleVec: new THREE.Vector3(),
    bendDir: new THREE.Vector3(),
    eTarget: new THREE.Vector3(),
    curDir: new THREE.Vector3(),
    desDir: new THREE.Vector3(),
    parentQ: new THREE.Quaternion(),
    boneQ: new THREE.Quaternion(),
    deltaQ: new THREE.Quaternion(),
    newBoneQ: new THREE.Quaternion(),
    invQ: new THREE.Quaternion(),
  }
}

function getBoneInRootSpace(bone, rootInv, rootQuatInv, outPos, outQuat, tmpMat) {
  tmpMat.multiplyMatrices(rootInv, bone.matrixWorld)
  outPos.setFromMatrixPosition(tmpMat)
  if (outQuat) {
    bone.getWorldQuaternion(outQuat).premultiply(rootQuatInv)
  }
}

/**
 * Exact Law-of-Cosines 2-bone analytical arm IK (`UpperArm -> Forearm -> Hand`)
 * operating in Grinch root-local space so both hands stay locked flush onto
 * `Sleigh_Front_GrabBar` (`0.0 mm` slip/overlap) while the inside elbow flexes
 * naturally outward/downward and the outside arm pulls taut during lane drifts.
 */
function solveTwoBoneArmIK(
  clavicle,
  upperArm,
  forearm,
  hand,
  targetPos,
  targetQuat,
  baseElbowPos,
  sideSign,
  s,
) {
  getBoneInRootSpace(upperArm, s.rootInv, s.rootQuatInv, s.sPos, s.boneQ, s.tmpMat)
  getBoneInRootSpace(forearm, s.rootInv, s.rootQuatInv, s.ePos, null, s.tmpMat)
  getBoneInRootSpace(hand, s.rootInv, s.rootQuatInv, s.wPos, null, s.tmpMat)

  const l1 = s.sPos.distanceTo(s.ePos)
  const l2 = s.ePos.distanceTo(s.wPos)
  if (l1 < 1e-4 || l2 < 1e-4) return

  s.toTarget.subVectors(targetPos, s.sPos)
  const rawDist = s.toTarget.length()
  if (rawDist < 1e-4) return

  const minReach = Math.abs(l1 - l2) + 0.015
  const maxReach = (l1 + l2) * 0.994
  const d = THREE.MathUtils.clamp(rawDist, minReach, maxReach)

  const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA))

  s.dir.copy(s.toTarget).divideScalar(rawDist)

  // Anatomical elbow pole: flares outward away from ribs (+X for L, -X for R) and slightly downward
  // as the arm compresses during cornering lean so elbows flex like real bracing anatomy.
  const compression = THREE.MathUtils.clamp((maxReach - d) / 0.16, 0, 1)
  s.pole.set(
    baseElbowPos.x + sideSign * (0.09 + 0.09 * compression),
    baseElbowPos.y - 0.11 - 0.04 * compression,
    baseElbowPos.z - 0.06,
  )

  s.poleVec.subVectors(s.pole, s.sPos)
  s.poleVec.addScaledVector(s.dir, -s.poleVec.dot(s.dir))
  if (s.poleVec.lengthSq() < 1e-6) {
    s.bendDir.set(sideSign, -0.5, -0.2).normalize()
  } else {
    s.bendDir.copy(s.poleVec).normalize()
  }

  // Exact target elbow location in Grinch root-local space
  s.eTarget
    .copy(s.sPos)
    .addScaledVector(s.dir, l1 * cosA)
    .addScaledVector(s.bendDir, l1 * sinA)

  // 1. Aim UpperArm cleanly onto S -> E_target using minimal shortest-arc rotation
  s.curDir.subVectors(s.ePos, s.sPos).normalize()
  s.desDir.subVectors(s.eTarget, s.sPos).normalize()
  s.deltaQ.setFromUnitVectors(s.curDir, s.desDir)
  s.newBoneQ.copy(s.deltaQ).multiply(s.boneQ)

  clavicle.getWorldQuaternion(s.parentQ).premultiply(s.rootQuatInv)
  s.invQ.copy(s.parentQ).invert()
  upperArm.quaternion.copy(s.invQ).multiply(s.newBoneQ).normalize()
  upperArm.updateMatrixWorld(true)

  // 2. Aim Forearm cleanly onto E_new -> TargetPos (Hand locked directly on the grab bar!)
  getBoneInRootSpace(forearm, s.rootInv, s.rootQuatInv, s.ePos, s.boneQ, s.tmpMat)
  getBoneInRootSpace(hand, s.rootInv, s.rootQuatInv, s.wPos, null, s.tmpMat)

  s.curDir.subVectors(s.wPos, s.ePos).normalize()
  s.desDir.subVectors(targetPos, s.ePos).normalize()
  s.deltaQ.setFromUnitVectors(s.curDir, s.desDir)
  s.newBoneQ.copy(s.deltaQ).multiply(s.boneQ)

  upperArm.getWorldQuaternion(s.parentQ).premultiply(s.rootQuatInv)
  s.invQ.copy(s.parentQ).invert()
  forearm.quaternion.copy(s.invQ).multiply(s.newBoneQ).normalize()
  forearm.updateMatrixWorld(true)

  // 3. Lock Hand orientation flush onto the bar grip so fingers stay wrapped cleanly around the tube
  forearm.getWorldQuaternion(s.parentQ).premultiply(s.rootQuatInv)
  s.invQ.copy(s.parentQ).invert()
  hand.quaternion.copy(s.invQ).multiply(targetQuat).normalize()
  hand.updateMatrixWorld(true)
}

/**
 * Standalone animated Grinch model (`grinch.glb`) with a sculpted grouchy
 * mischievous Dr. Seuss facial rig (`Brow_L/R`, `Eyelid_Top/Bot_L/R`,
 * `Smile_L/R`, `Smile_Lower`, `Eye_L/R`) playing a seamless 5s endless loop of
 * widening crooked grins, asymmetric brow cocks, sly glances, and natural eye blinks.
 * Centered at origin with feet on `y = 0`, facing `+Z`.
 *
 * When mounted inside `<ReindeerSleighModel>` with `lanePhysicsRef`, keeps
 * Grinch's pelvis planted on the wooden bench, applies organic spinal/chest/
 * shoulder/head centrifugal lean paired with real-time 2-bone analytical arm IK
 * so both hands stay locked cleanly onto `Sleigh_Front_GrabBar`, and adds a
 * subtle reactive cheeky grin boost whenever he swerves between lanes.
 */
export function GrinchModel({
  actionName = 'Grinch_SleighRide',
  playing = true,
  timeScale = 1,
  lanePhysicsRef = null,
  seatAnchorRef = null,
  introDirectorRef = null,
  ...props
}) {
  const groupRef = useRef(null)
  const rigRef = useRef(null)
  const scratchRef = useRef(null)
  const seatDecompRef = useRef(null)
  const activeClipNameRef = useRef(null)
  const lastAppliedActionTimeRef = useRef(-1)
  const { scene, animations } = useGLTF(ASSETS.models.grinch, DRACO_DECODER_PATH)

  const clonedScene = useMemo(() => {
    const clone = cloneSkinned(scene)
    applyToonMaterials(clone)
    return clone
  }, [scene])

  const { actions, names } = useAnimations(animations, groupRef)

  // Cache bone references imperatively from the live mounted scene graph
  useEffect(() => {
    const root = groupRef.current
    if (!root) return undefined

    const byName = {}
    root.traverse((obj) => {
      if (obj.isBone && obj.name) {
        byName[obj.name] = obj
      }
    })

    if (
      byName.Pelvis &&
      byName.Spine &&
      byName.Chest &&
      byName.Neck &&
      byName.Head &&
      byName.Clavicle_L &&
      byName.UpperArm_L &&
      byName.Forearm_L &&
      byName.Hand_L &&
      byName.Clavicle_R &&
      byName.UpperArm_R &&
      byName.Forearm_R &&
      byName.Hand_R
    ) {
      rigRef.current = byName
    } else {
      rigRef.current = null
    }

    return () => {
      rigRef.current = null
    }
  }, [clonedScene])

  // Snap Grinch immediately to parked Yuki Cafe peeking nook before Frame 0 so he NEVER flashes at origin!
  useLayoutEffect(() => {
    const root = groupRef.current
    const introG = introDirectorRef?.current?.grinch
    if (!root || !introG || !introG.override || introG.mountedOnSeat) return
    root.position.set(introG.x, introG.y, introG.z)
    root.rotation.set(0, introG.yaw, 0)
    root.scale.set(1, 1, 1)
    root.updateMatrixWorld(true)
  }, [introDirectorRef])

  // Start default clip cleanly on mount
  useEffect(() => {
    const initClip =
      introDirectorRef?.current?.grinch?.override
        ? introDirectorRef.current.grinch.clip
        : actionName
    const key = actions[initClip] ? initClip : actions[actionName] ? actionName : names[0]
    const act = key ? actions[key] : null
    if (!act) return undefined

    startGrinchAction(act, key === 'Grinch_Hop_In', playing ? timeScale : 0)
    activeClipNameRef.current = key
    lastAppliedActionTimeRef.current = -1

    return () => {
      act.fadeOut(0.12)
      activeClipNameRef.current = null
      lastAppliedActionTimeRef.current = -1
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions, names])

  // Sync play/pause & timeScale immediately (before useAnimations' mixer.update runs on the next frame!)
  // so pausing or entering Game Over freezes the active clip cleanly on its last posed frame.
  useEffect(() => {
    const activeKey = activeClipNameRef.current
    const act = activeKey ? actions[activeKey] : null
    if (!act) return
    const introG = introDirectorRef?.current?.grinch
    const clipSpeed = introG && introG.override ? (introG.clipSpeed ?? 1) : 1
    act.setEffectiveTimeScale(playing ? timeScale * clipSpeed : 0)
  }, [actions, playing, timeScale, introDirectorRef])

  useFrame((_, rawDelta) => {
    const root = groupRef.current
    if (!root) return

    const introG = introDirectorRef?.current?.grinch
    const introOverride = Boolean(introG && introG.override)
    const mountedOnSeat = !introOverride || introG.mountedOnSeat

    // 1. Multi-clip NLA crossfading (`Grinch_Sneak_Idle` / `Grinch_Sneak_Walk` / `Grinch_Hop_In` / `Grinch_SleighRide`)
    const desiredClip = introOverride ? introG.clip : actionName
    const clipSpeed = introOverride ? (introG.clipSpeed ?? 1) : 1
    const resolvedKey = actions[desiredClip] ? desiredClip : actions[actionName] ? actionName : names[0]
    if (resolvedKey && resolvedKey !== activeClipNameRef.current) {
      const prevAct = activeClipNameRef.current ? actions[activeClipNameRef.current] : null
      const nextAct = actions[resolvedKey]
      if (nextAct) {
        const isOneShot = resolvedKey === 'Grinch_Hop_In'
        const fadeDur =
          activeClipNameRef.current === 'Grinch_Hop_In' && resolvedKey === 'Grinch_SleighRide'
            ? 0.08
            : 0.14
        startGrinchAction(nextAct, isOneShot, playing ? timeScale * clipSpeed : 0)
        if (prevAct && prevAct !== nextAct) {
          prevAct.crossFadeTo(nextAct, fadeDur, false)
        }
        activeClipNameRef.current = resolvedKey
        lastAppliedActionTimeRef.current = -1
      }
    } else if (activeClipNameRef.current && actions[activeClipNameRef.current]) {
      actions[activeClipNameRef.current].setEffectiveTimeScale(playing ? timeScale * clipSpeed : 0)
    }

    // 2. Seamless persistent transform: World Sneak/Vault OR Locked 1:1 to `Grinch_Seat_Anchor`!
    if (introOverride && !mountedOnSeat) {
      root.position.set(introG.x, introG.y, introG.z)
      root.rotation.set(0, introG.yaw, 0)
      root.scale.set(1, 1, 1)
      return
    }

    const seatAnchor = seatAnchorRef?.current
    if (seatAnchor) {
      if (!seatDecompRef.current) {
        seatDecompRef.current = {
          pos: new THREE.Vector3(),
          quat: new THREE.Quaternion(),
          scale: new THREE.Vector3(),
        }
      }
      const sd = seatDecompRef.current
      seatAnchor.updateWorldMatrix(true, false)
      seatAnchor.matrixWorld.decompose(sd.pos, sd.quat, sd.scale)
      root.position.copy(sd.pos)
      root.quaternion.copy(sd.quat)
      root.scale.copy(sd.scale)
    }

    // CRITICAL PAUSE / GAME-OVER GUARD:
    // The spinal centrifugal lean & 2-bone arm IK below multiply additive rotations onto the
    // mixer's freshly evaluated pose (`rig.Spine.quaternion.multiply(...)`). When paused, on
    // Game Over (`playing === false`), or whenever `activeAction.time` did not advance, Three.js's
    // AnimationMixer skips rewriting the bone quaternions — re-applying additive multipliers would
    // accumulate every frame and spin Grinch uncontrollably!
    const activeAct = activeClipNameRef.current ? actions[activeClipNameRef.current] : null
    if (
      !playing ||
      timeScale <= 0 ||
      rawDelta <= 1e-6 ||
      !activeAct ||
      activeAct.time === lastAppliedActionTimeRef.current
    ) {
      return
    }
    lastAppliedActionTimeRef.current = activeAct.time

    const rig = rigRef.current
    const phys = lanePhysicsRef?.current
    if (!rig || !phys) return

    // `leanG` in [-1.25, +1.25] (positive = centrifugal force toward +X during ArrowUp turn)
    const g = THREE.MathUtils.clamp(phys.leanG, -1.25, 1.25)
    const velNorm = THREE.MathUtils.clamp(phys.velX / 7.0, -1.0, 1.0)
    if (Math.abs(g) < 0.001 && Math.abs(velNorm) < 0.001) return

    if (!scratchRef.current) {
      scratchRef.current = createIkScratch()
    }
    const s = scratchRef.current

    // 1. Update world matrices on the freshly evaluated `Grinch_SleighRide` animation pose
    //    and snapshot the exact grab-bar hand targets in Grinch root-local space!
    root.updateMatrixWorld(true)
    s.rootInv.copy(root.matrixWorld).invert()
    root.getWorldQuaternion(s.rootQuat)
    s.rootQuatInv.copy(s.rootQuat).invert()

    getBoneInRootSpace(rig.Hand_L, s.rootInv, s.rootQuatInv, s.targetPosL, s.targetQuatL, s.tmpMat)
    getBoneInRootSpace(rig.Hand_R, s.rootInv, s.rootQuatInv, s.targetPosR, s.targetQuatR, s.tmpMat)
    getBoneInRootSpace(rig.Forearm_L, s.rootInv, s.rootQuatInv, s.baseElbowL, null, s.tmpMat)
    getBoneInRootSpace(rig.Forearm_R, s.rootInv, s.rootQuatInv, s.baseElbowR, null, s.tmpMat)

    const absG = Math.abs(g)

    // 2. Apply realistic biomechanical centrifugal lean to Spine, Chest, Clavicles, Neck & Head
    //    (Pelvis stays solidly seated on the wooden bench — zero whole-body bar slip!)
    //    Local Z = -theta tilts upper body laterally toward +X; local X = +theta braces forward.
    s.tmpEuler.set(absG * 4.5 * DEG_TO_RAD, velNorm * 4.0 * DEG_TO_RAD, -g * 9.0 * DEG_TO_RAD, 'XYZ')
    s.tmpQuat.setFromEuler(s.tmpEuler)
    rig.Spine.quaternion.multiply(s.tmpQuat).normalize()

    s.tmpEuler.set(absG * 3.5 * DEG_TO_RAD, velNorm * 5.5 * DEG_TO_RAD, -g * 7.0 * DEG_TO_RAD, 'XYZ')
    s.tmpQuat.setFromEuler(s.tmpEuler)
    rig.Chest.quaternion.multiply(s.tmpQuat).normalize()

    // Anatomical shoulder protraction on the stretched outer arm + compression shrug on inner arm:
    // Clavicle_L local -Z protracts forward (+Z); Clavicle_R local +Z protracts forward (+Z).
    const protractL = (g < 0 ? -g * 13.0 : -g * 5.0) * DEG_TO_RAD
    const protractR = (g > 0 ? g * 13.0 : g * 5.0) * DEG_TO_RAD
    s.tmpEuler.set(0, 0, -protractL, 'XYZ')
    s.tmpQuat.setFromEuler(s.tmpEuler)
    rig.Clavicle_L.quaternion.multiply(s.tmpQuat).normalize()

    s.tmpEuler.set(0, 0, protractR, 'XYZ')
    s.tmpQuat.setFromEuler(s.tmpEuler)
    rig.Clavicle_R.quaternion.multiply(s.tmpQuat).normalize()

    // Neck & Head counter-stabilize toward horizon while glancing slyly into the turn
    s.tmpEuler.set(0, velNorm * 6.0 * DEG_TO_RAD, g * 5.0 * DEG_TO_RAD, 'XYZ')
    s.tmpQuat.setFromEuler(s.tmpEuler)
    rig.Neck.quaternion.multiply(s.tmpQuat).normalize()

    s.tmpEuler.set(absG * 2.0 * DEG_TO_RAD, velNorm * 11.0 * DEG_TO_RAD, g * 4.0 * DEG_TO_RAD, 'XYZ')
    s.tmpQuat.setFromEuler(s.tmpEuler)
    rig.Head.quaternion.multiply(s.tmpQuat).normalize()

    // Subtle reactive cheeky smirk & brow boost whenever Grinch swerves away from traffic!
    const dodgeBoost = Math.min(1, absG * 0.85)
    if (dodgeBoost > 0.02) {
      if (rig.Smile_L) {
        s.tmpEuler.set(0, 0, dodgeBoost * 4.5 * DEG_TO_RAD, 'XYZ')
        s.tmpQuat.setFromEuler(s.tmpEuler)
        rig.Smile_L.quaternion.multiply(s.tmpQuat).normalize()
      }
      if (rig.Smile_R) {
        s.tmpEuler.set(0, 0, -dodgeBoost * 3.5 * DEG_TO_RAD, 'XYZ')
        s.tmpQuat.setFromEuler(s.tmpEuler)
        rig.Smile_R.quaternion.multiply(s.tmpQuat).normalize()
      }
      if (rig.Brow_L) {
        s.tmpEuler.set(0, 0, dodgeBoost * 3.5 * DEG_TO_RAD, 'XYZ')
        s.tmpQuat.setFromEuler(s.tmpEuler)
        rig.Brow_L.quaternion.multiply(s.tmpQuat).normalize()
      }
    }

    // Propagate updated spinal/shoulder transforms before solving arm IK
    rig.Pelvis.updateMatrixWorld(true)

    // 3. Solve exact 2-bone analytical IK for both arms so hands stay 100% locked onto
    //    `Sleigh_Front_GrabBar` while the inside elbow flexes and outside arm pulls taut!
    solveTwoBoneArmIK(
      rig.Clavicle_L,
      rig.UpperArm_L,
      rig.Forearm_L,
      rig.Hand_L,
      s.targetPosL,
      s.targetQuatL,
      s.baseElbowL,
      1,
      s,
    )
    solveTwoBoneArmIK(
      rig.Clavicle_R,
      rig.UpperArm_R,
      rig.Forearm_R,
      rig.Hand_R,
      s.targetPosR,
      s.targetQuatR,
      s.baseElbowR,
      -1,
      s,
    )
  })

  return (
    <group ref={groupRef} {...props}>
      <primitive object={clonedScene} />
    </group>
  )
}

useGLTF.preload(ASSETS.models.grinch, DRACO_DECODER_PATH)
