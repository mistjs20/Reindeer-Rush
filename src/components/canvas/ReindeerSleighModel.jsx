import { useEffect, useMemo, useRef } from 'react'
import { createPortal, useFrame } from '@react-three/fiber'
import { useAnimations, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { sampleRoadProfile, SHARED_ROAD_HALF_WIDTH } from '../../config/environments/biomes'
import { applyToonMaterials } from '../../utils/toonMaterial'
import { SleighGiftsInstanced } from './SleighGiftsInstanced'

// Exact lane spacing matched to the 3-lane road (9.75m total -> 3.25m per lane)
const LANE_WIDTH = (SHARED_ROAD_HALF_WIDTH * 2) / 3

// Lateral lane-change spring (snappy ~0.52s crossing across 3.25m with smooth runner catch)
const POS_STIFFNESS = 76.0
const POS_DAMPING = 14.8

// Secondary centrifugal inertia spring (gives Grinch & 64 gifts realistic G-force lag + counter-whip!)
const LEAN_STIFFNESS = 54.0
const LEAN_DAMPING = 7.8

// Playback speed multiplier for the 1.25s Blender lane-change clips (~0.83s active turn + drift settle)
const LANE_CLIP_SPEED = 1.48

/**
 * Standalone animated Reindeer team + Sleigh + Gifts model (`reindeer-sleigh.glb`).
 * Supports multi-clip NLA crossfading (`Sleigh_Drive`, `Sleigh_Lane_Up`, `Sleigh_Lane_Down`)
 * paired with real 2nd-order lane-switching physics across the 3 road lanes (`-3.25 / 0 / +3.25`),
 * feeding live lateral velocity, acceleration, and centrifugal G-force via `lanePhysicsRef` to
 * `SleighGiftsInstanced`, `GrinchModel`, and `FallingGiftsSystem`.
 */
export function ReindeerSleighModel({
  actionName = 'Sleigh_Drive',
  playing = true,
  timeScale = 1,
  cartSpeed = 6.0,
  laneState = null,
  enableLaneControl = false,
  antlerCastShadow = true,
  lanePhysicsRef = null,
  roadProfileRef = null,
  onDropAnchorReady = null,
  position = [0, 0, 0],
  children,
  ...props
}) {
  const groupRef = useRef(null)
  const { scene, animations } = useGLTF(ASSETS.models.reindeerSleigh, DRACO_DECODER_PATH)

  const { clonedScene, sleighMotionRoot, seatAnchor, dropAnchor } = useMemo(() => {
    const clone = cloneSkinned(scene)
    applyToonMaterials(clone)
    return {
      clonedScene: clone,
      sleighMotionRoot: clone.getObjectByName('Sleigh_Motion_Root') || null,
      seatAnchor: clone.getObjectByName('Grinch_Seat_Anchor') || null,
      dropAnchor: clone.getObjectByName('Gift_Drop_Anchor') || null,
    }
  }, [scene])

  // Live toggle for whether reindeer antlers cast shadows onto the reindeer body/neck
  useEffect(() => {
    const root = groupRef.current
    if (!root) return
    root.traverse((obj) => {
      if (!obj.isMesh) return
      const isAntler =
        obj.name.startsWith('Reindeer_L_Antlers') || obj.name.startsWith('Reindeer_R_Antlers')
      const matName = !Array.isArray(obj.material) ? obj.material?.name || '' : ''
      if (isAntler && !matName.startsWith('Mat_ToonOutline')) {
        obj.castShadow = antlerCastShadow
      }
    })
  }, [clonedScene, antlerCastShadow])

  const { actions, names, mixer } = useAnimations(animations, groupRef)

  const activeLaneClipRef = useRef(null)
  const lastHandledSeqRef = useRef(laneState ? laneState.seq : 0)

  // Keep base `Sleigh_Drive` running cleanly on mount
  useEffect(() => {
    const driveKey = actions[actionName] ? actionName : names[0]
    const driveAct = driveKey ? actions[driveKey] : null
    if (!driveAct) return undefined

    driveAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play()
    return () => {
      driveAct.fadeOut(0.15)
    }
  }, [actions, actionName, names])

  // Sync play/pause & timeScale across active actions
  useEffect(() => {
    const driveKey = actions[actionName] ? actionName : names[0]
    const driveAct = driveKey ? actions[driveKey] : null
    if (driveAct) {
      driveAct.setEffectiveTimeScale(playing ? timeScale : 0)
    }
    const laneAct = activeLaneClipRef.current
    if (laneAct) {
      laneAct.setEffectiveTimeScale(playing ? timeScale * LANE_CLIP_SPEED : 0)
    }
  }, [actions, actionName, names, playing, timeScale])

  // Trigger Blender `Sleigh_Lane_Up` / `Sleigh_Lane_Down` one-shot clips cleanly on valid lane changes!
  useEffect(() => {
    if (!enableLaneControl || !laneState) return
    if (laneState.seq === lastHandledSeqRef.current) return
    lastHandledSeqRef.current = laneState.seq

    if (laneState.dir === 0) return

    const driveKey = actions[actionName] ? actionName : names[0]
    const driveAct = driveKey ? actions[driveKey] : null
    const laneClipKey = laneState.dir < 0 ? 'Sleigh_Lane_Up' : 'Sleigh_Lane_Down'
    const laneAct = actions[laneClipKey]
    if (!laneAct) return

    // Fade out any previously mid-flight lane clip cleanly (handles rapid Up->Down or Up->Up combos!)
    const prevLaneAct = activeLaneClipRef.current
    if (prevLaneAct && prevLaneAct !== laneAct) {
      prevLaneAct.fadeOut(0.1)
    }

    laneAct.reset()
    laneAct.setLoop(THREE.LoopOnce, 1)
    laneAct.setEffectiveTimeScale(playing ? timeScale * LANE_CLIP_SPEED : 0)
    laneAct.setEffectiveWeight(1)
    laneAct.play()

    if (driveAct) {
      // Crossfade smoothly from looping gallop into lane-change drift!
      driveAct.crossFadeTo(laneAct, 0.09, false)
    }
    activeLaneClipRef.current = laneAct
  }, [actions, actionName, names, enableLaneControl, laneState, playing, timeScale])

  // Seamlessly crossfade back to `Sleigh_Drive` right as the one-shot lane clip finishes
  useEffect(() => {
    if (!mixer) return undefined
    const handleFinished = (evt) => {
      if (evt.action !== activeLaneClipRef.current) return
      const driveKey = actions[actionName] ? actionName : names[0]
      const driveAct = driveKey ? actions[driveKey] : null
      if (driveAct) {
        driveAct.reset()
        driveAct.setLoop(THREE.LoopRepeat, Infinity)
        driveAct.setEffectiveWeight(1)
        driveAct.setEffectiveTimeScale(playing ? timeScale : 0)
        driveAct.play()
        evt.action.crossFadeTo(driveAct, 0.16, false)
      }
      activeLaneClipRef.current = null
    }
    mixer.addEventListener('finished', handleFinished)
    return () => {
      mixer.removeEventListener('finished', handleFinished)
    }
  }, [mixer, actions, actionName, names, playing, timeScale])

  useEffect(() => {
    if (!onDropAnchorReady) return undefined
    onDropAnchorReady(dropAnchor)
    return () => {
      onDropAnchorReady(null)
    }
  }, [dropAnchor, onDropAnchorReady])

  // Internal 60 FPS lateral spring & centrifugal G-force state (zero allocations per frame!)
  const physRef = useRef({
    x: position[0] || 0,
    velX: 0,
    accelX: 0,
    leanG: 0,
    leanVel: 0,
    yawSmooth: 0,
    pitchSmooth: 0,
    frontSample: { y: 0, slope: 0, biomeId: 'city' },
    rearSample: { y: 0, slope: 0, biomeId: 'city' },
  })

  useFrame((_, rawDelta) => {
    const grp = groupRef.current
    if (!grp) return

    const baseX = position[0] || 0
    const baseY = position[1] || 0
    const baseZ = position[2] || 0
    const targetLane = enableLaneControl && laneState ? laneState.index : 0
    const targetX = baseX + targetLane * LANE_WIDTH

    const p = physRef.current

    if (playing) {
      const dt = Math.min(rawDelta, 0.05) * timeScale

      // 1. Primary 2nd-order lane-change spring across 3.25m lanes
      //    Scales cleanly with `cartSpeed` so auto-dodge clears obstacles even at 14 m/s!
      const speedBoost = Math.max(1.0, cartSpeed / 6.5)
      const effStiff = POS_STIFFNESS * speedBoost * speedBoost * 0.72 + POS_STIFFNESS * 0.28
      const effDamp = POS_DAMPING * Math.sqrt(effStiff / POS_STIFFNESS)
      const disp = targetX - p.x
      const accelX = effStiff * disp - effDamp * p.velX
      p.velX += accelX * dt
      p.x += p.velX * dt
      p.accelX = accelX

      // Snap tiny residual oscillation once settled
      if (Math.abs(targetX - p.x) < 0.0015 && Math.abs(p.velX) < 0.003) {
        p.x = targetX
        p.velX = 0
        p.accelX = 0
      }

      // 2. Secondary centrifugal inertia spring (`leanG` in [-1.25, +1.25])
      //    Negative accelX (accelerating Up toward -X) produces POSITIVE outward centrifugal G (+X),
      //    then braking into the target lane reverses accelX -> negative counter-whip!
      const rawG = THREE.MathUtils.clamp(-p.accelX / 26.0, -1.25, 1.25)
      const leanAcc = LEAN_STIFFNESS * (rawG - p.leanG) - LEAN_DAMPING * p.leanVel
      p.leanVel += leanAcc * dt
      p.leanG += p.leanVel * dt
      if (Math.abs(rawG) < 0.002 && Math.abs(p.leanG) < 0.002 && Math.abs(p.leanVel) < 0.004) {
        p.leanG = 0
        p.leanVel = 0
      }

      // 3. Subtle root heading yaw tracking live diagonal path (complements Blender's sleigh drift yaw!)
      const speedRef = Math.max(4.5, cartSpeed)
      const targetYaw = THREE.MathUtils.clamp(Math.atan2(p.velX, speedRef) * 0.18, -0.22, 0.22)
      p.yawSmooth += (targetYaw - p.yawSmooth) * Math.min(1, dt * 14.0)

      // Smoothly kick back to Sleigh_Drive slightly before one-shot end so the loop stays seamless
      const laneAct = activeLaneClipRef.current
      if (laneAct) {
        const clipDur = laneAct.getClip().duration
        if (laneAct.time >= clipDur - 0.14) {
          const driveKey = actions[actionName] ? actionName : names[0]
          const driveAct = driveKey ? actions[driveKey] : null
          if (driveAct) {
            driveAct.reset()
            driveAct.setLoop(THREE.LoopRepeat, Infinity)
            driveAct.setEffectiveWeight(1)
            driveAct.setEffectiveTimeScale(timeScale)
            driveAct.play()
            laneAct.crossFadeTo(driveAct, 0.14, false)
          }
          activeLaneClipRef.current = null
        }
      }
    }

    // Sample continuous road elevation across the reindeer-to-sleigh wheelbase so the team
    // smoothly crests onto and rides flush down the 6° Shrine stone steps!
    let roadY = 0
    let targetPitchX = 0
    if (roadProfileRef?.current) {
      const fS = sampleRoadProfile(roadProfileRef.current, baseZ + 2.4, p.frontSample)
      const rS = sampleRoadProfile(roadProfileRef.current, baseZ - 1.4, p.rearSample)
      roadY = 0.5 * (fS.y + rS.y)
      // Positive X rotation tips +Z nose downward onto the downhill staircase
      targetPitchX = Math.atan2(rS.y - fS.y, 3.8)
    }
    const pitchStep = Math.min(1, Math.min(rawDelta, 0.05) * 10.0)
    p.pitchSmooth += (targetPitchX - p.pitchSmooth) * pitchStep

    grp.position.set(p.x, baseY + roadY, baseZ)
    grp.rotation.set(p.pitchSmooth, p.yawSmooth, 0)

    if (lanePhysicsRef) {
      const out = lanePhysicsRef.current
      out.x = p.x
      out.z = baseZ
      out.velX = p.velX
      out.accelX = p.accelX
      out.leanG = p.leanG
      out.driftSlip = THREE.MathUtils.clamp(Math.abs(p.velX) / 6.5, 0, 1)
      out.laneIndex = targetLane
    }
  })

  return (
    <group ref={groupRef} position={position} {...props}>
      <primitive object={clonedScene} />
      {sleighMotionRoot
        ? createPortal(
            <SleighGiftsInstanced
              playing={playing}
              timeScale={timeScale}
              lanePhysicsRef={lanePhysicsRef}
            />,
            sleighMotionRoot,
          )
        : null}
      {children && seatAnchor ? createPortal(children, seatAnchor) : null}
    </group>
  )
}

useGLTF.preload(ASSETS.models.reindeerSleigh, DRACO_DECODER_PATH)
