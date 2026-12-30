import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { createPortal, useFrame } from '@react-three/fiber'
import { useAnimations, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { sampleRoadProfile, SHARED_ROAD_HALF_WIDTH } from '../../config/environments/biomes'
import { applyToonMaterials } from '../../utils/toonMaterial'
import { SleighGiftsInstanced } from './SleighGiftsInstanced'
import { soundEngine } from '../../utils/soundEngine'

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

// Automatic staggered lead-lag hurdle jump synced 1:1 with Blender `Sleigh_Jump`!
// - Railway Crossing: launches right before the gate (span 9.2m, peak ~2.9m) to clear the ~2.04m train.
// - Horizontal River Canal: launches right before the 8.60m river bank edge (span 13.6m, peak ~2.55m)
//   so the flying Reindeer & Sleigh soar effortlessly across the entire wide river in one majestic leap!
const CART_JUMP_TRIGGER_Z = 5.25
const CART_JUMP_SPAN_Z = 9.2
const CART_JUMP_PEAK_R = 2.88
const CART_JUMP_PEAK_S = 2.92
const CANAL_JUMP_TRIGGER_Z = 7.45
const CANAL_JUMP_SPAN_Z = 13.6
const CANAL_JUMP_PEAK_R = 2.68
const CANAL_JUMP_PEAK_S = 2.74
const CART_JUMP_SLEIGH_DELAY = 0.12
const CART_JUMP_ACTIVE_SPAN = 1.0 - CART_JUMP_SLEIGH_DELAY
const SLEIGH_JUMP_CLIP_DURATION = 1.5

function hurdleArc(t) {
  if (t <= 0 || t >= 1) return 0
  return Math.pow(Math.sin(Math.PI * t), 0.85)
}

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
  resetSeq = 0,
  timeScale = 1,
  cartSpeed = 6.0,
  liveTelemetryRef = null,
  laneState = null,
  enableLaneControl = false,
  antlerCastShadow = true,
  lanePhysicsRef = null,
  roadProfileRef = null,
  introDirectorRef = null,
  onDropAnchorReady = null,
  onSeatAnchorReady = null,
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
  const activeJumpClipRef = useRef(null)
  const activeIdleRef = useRef(false)
  const wasIntroOverrideRef = useRef(false)
  const lastHandledSeqRef = useRef(laneState ? laneState.seq : 0)
  const lastHandledResetSeqRef = useRef(resetSeq)
  const pendingResetRef = useRef(false)

  // Snap Reindeer & Sleigh immediately to parked Yuki Cafe (or initial position) BEFORE Frame 0 (zero center-lane flash!)
  useLayoutEffect(() => {
    const grp = groupRef.current
    if (!grp) return
    const introS = introDirectorRef?.current?.sleigh
    if (introS && introS.override) {
      grp.position.set(introS.x, introS.y, introS.z)
      grp.rotation.set(0, introS.yaw, 0)
    } else {
      grp.position.set(position[0] || 0, position[1] || 0, position[2] || 0)
    }
    grp.updateMatrixWorld(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [introDirectorRef])

  // Keep base `Sleigh_Drive` (or parked `Sleigh_Idle` on Menu!) running cleanly on mount
  useEffect(() => {
    const driveKey = actions[actionName] ? actionName : names[0]
    const driveAct = driveKey ? actions[driveKey] : null
    const idleAct = actions.Sleigh_Idle || null
    const startParked = Boolean(
      introDirectorRef?.current?.sleigh?.override &&
        introDirectorRef.current.sleigh.clip === 'Sleigh_Idle' &&
        idleAct,
    )

    if (startParked && idleAct) {
      idleAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play()
      activeIdleRef.current = true
    } else if (driveAct) {
      driveAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play()
      activeIdleRef.current = false
    }
    return () => {
      if (driveAct) driveAct.fadeOut(0.15)
      if (idleAct) idleAct.fadeOut(0.15)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions, actionName, names])

  useEffect(() => {
    if (resetSeq === lastHandledResetSeqRef.current) return
    lastHandledResetSeqRef.current = resetSeq
    pendingResetRef.current = true
  }, [resetSeq])

  // Sync play/pause & timeScale across active actions
  useEffect(() => {
    const driveKey = actions[actionName] ? actionName : names[0]
    const driveAct = driveKey ? actions[driveKey] : null
    if (driveAct) {
      driveAct.setEffectiveTimeScale(playing ? timeScale : 0)
    }
    const idleAct = actions.Sleigh_Idle || null
    if (idleAct && activeIdleRef.current) {
      idleAct.setEffectiveTimeScale(playing ? timeScale : 0)
    }
    const laneAct = activeLaneClipRef.current
    if (laneAct) {
      laneAct.setEffectiveTimeScale(playing ? timeScale * LANE_CLIP_SPEED : 0)
    }
    const jumpAct = activeJumpClipRef.current
    if (jumpAct) {
      const estDur = CART_JUMP_SPAN_Z / Math.max(2.5, cartSpeed)
      const clipDur = jumpAct.getClip().duration || SLEIGH_JUMP_CLIP_DURATION
      jumpAct.setEffectiveTimeScale(playing ? (timeScale * clipDur) / estDur : 0)
    }
  }, [actions, actionName, names, playing, timeScale, cartSpeed])

  // Trigger Blender `Sleigh_Lane_Up` / `Sleigh_Lane_Down` one-shot clips cleanly on valid lane changes!
  useEffect(() => {
    if (!enableLaneControl || !laneState) return
    if (laneState.seq === lastHandledSeqRef.current) return
    lastHandledSeqRef.current = laneState.seq

    if (laneState.dir === 0) return
    // Do not interrupt the heroic flying-reindeer jump pose with a lane drift clip while airborne!
    if (activeJumpClipRef.current) return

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

  useEffect(() => {
    if (!onSeatAnchorReady) return undefined
    onSeatAnchorReady(seatAnchor)
    return () => {
      onSeatAnchorReady(null)
    }
  }, [seatAnchor, onSeatAnchorReady])

  // Internal 60 FPS lateral spring, centrifugal G-force & automatic train-jump state (zero allocations per frame!)
  const physRef = useRef({
    x: position[0] || 0,
    velX: 0,
    accelX: 0,
    leanG: 0,
    leanVel: 0,
    yawSmooth: 0,
    pitchSmooth: 0,
    jumping: false,
    jumpDist: 0,
    jumpSpanZ: CART_JUMP_SPAN_Z,
    jumpPeakR: CART_JUMP_PEAK_R,
    jumpPeakS: CART_JUMP_PEAK_S,
    jumpY: 0,
    jumpVelY: 0,
    lastJumpedCrossingId: -1,
    lastJumpedCanalId: -1,
    jumpLandSeq: 0,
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
    if (pendingResetRef.current) {
      pendingResetRef.current = false
      p.x = baseX
      p.velX = 0
      p.accelX = 0
      p.leanG = 0
      p.leanVel = 0
      p.yawSmooth = 0
      p.pitchSmooth = 0
      p.jumping = false
      p.jumpDist = 0
      p.jumpY = 0
      p.jumpVelY = 0
    }
    const introS = introDirectorRef?.current?.sleigh
    const introOverride = Boolean(introS && introS.override)

    // Smoothly toggle between parked `Sleigh_Idle` and active `Sleigh_Drive` during Yuki Cafe Menu / Intro!
    const wantIdle = introOverride && introS.clip === 'Sleigh_Idle'
    if (wantIdle !== activeIdleRef.current) {
      const driveKey = actions[actionName] ? actionName : names[0]
      const driveAct = driveKey ? actions[driveKey] : null
      const idleAct = actions.Sleigh_Idle || null
      if (wantIdle && idleAct) {
        if (activeLaneClipRef.current) {
          activeLaneClipRef.current.fadeOut(0.1)
          activeLaneClipRef.current = null
        }
        if (activeJumpClipRef.current) {
          activeJumpClipRef.current.fadeOut(0.1)
          activeJumpClipRef.current = null
        }
        idleAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1)
        idleAct.setEffectiveTimeScale(playing ? timeScale : 0)
        idleAct.play()
        if (driveAct) {
          driveAct.crossFadeTo(idleAct, 0.16, false)
        }
        activeIdleRef.current = true
      } else if (!wantIdle && activeIdleRef.current) {
        if (driveAct) {
          const introRate = introOverride ? (introS.clipSpeed ?? 1) : 1
          driveAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1)
          driveAct.setEffectiveTimeScale(playing ? timeScale * introRate : 0)
          driveAct.play()
          if (idleAct) {
            idleAct.crossFadeTo(driveAct, 0.22, false)
          }
        } else if (idleAct) {
          idleAct.fadeOut(0.2)
        }
        activeIdleRef.current = false
      }
    }

    if (introOverride) {
      wasIntroOverrideRef.current = true
      pendingResetRef.current = false
      if (!wantIdle) {
        const driveKey = actions[actionName] ? actionName : names[0]
        const driveAct = driveKey ? actions[driveKey] : null
        if (driveAct) {
          driveAct.setEffectiveTimeScale(playing ? timeScale * (introS.clipSpeed ?? 1) : 0)
        }
      }

      p.x = introS.x
      p.velX = introS.velX || 0
      p.accelX = introS.accelX || 0
      p.leanG = introS.leanG || 0
      p.leanVel = 0
      p.yawSmooth = introS.yaw
      p.pitchSmooth = 0
      p.jumping = false
      p.jumpY = 0
      p.jumpVelY = 0

      grp.position.set(introS.x, introS.y, introS.z)
      grp.rotation.set(0, introS.yaw, 0)
      grp.updateMatrixWorld(true)

      if (lanePhysicsRef) {
        const out = lanePhysicsRef.current
        out.x = introS.x
        out.z = introS.z
        out.velX = introS.velX || 0
        out.accelX = introS.accelX || 0
        out.leanG = introS.leanG || 0
        out.driftSlip = introS.driftSlip || 0
        out.laneIndex = 0
        out.jumpY = 0
        out.jumpVelY = 0
      }
      return
    }

    if (wasIntroOverrideRef.current) {
      wasIntroOverrideRef.current = false
      const driveKey = actions[actionName] ? actionName : names[0]
      const driveAct = driveKey ? actions[driveKey] : null
      if (driveAct) {
        driveAct.setEffectiveTimeScale(playing ? timeScale : 0)
      }
    }

    if (playing) {
      const dt = Math.min(rawDelta, 0.05) * timeScale
      const liveSpeed = liveTelemetryRef?.current ? liveTelemetryRef.current.cartSpeed : cartSpeed

      // 1. Primary 2nd-order lane-change spring across 3.25m lanes (with smooth lateral speed cap
      //    so direct 2-lane sweeps `-1 <-> +1` glide in one athletic, weighted arc instead of snapping!)
      const speedBoost = Math.max(1.0, liveSpeed / 6.5)
      const effStiff = POS_STIFFNESS * speedBoost * speedBoost * 0.72 + POS_STIFFNESS * 0.28
      const effDamp = POS_DAMPING * Math.sqrt(effStiff / POS_STIFFNESS)
      const disp = targetX - p.x
      const accelX = effStiff * disp - effDamp * p.velX
      const maxLatVel = 10.6 * Math.sqrt(speedBoost * speedBoost * 0.72 + 0.28)
      p.velX = THREE.MathUtils.clamp(p.velX + accelX * dt, -maxLatVel, maxLatVel)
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
      const speedRef = Math.max(4.5, liveSpeed)
      const targetYaw = THREE.MathUtils.clamp(Math.atan2(p.velX, speedRef) * 0.18, -0.22, 0.22)
      p.yawSmooth += (targetYaw - p.yawSmooth) * Math.min(1, dt * 14.0)

      // 4. Automatic Flying-Reindeer Jump over CLOSED railway crossings AND wide horizontal River Canals!
      const speed = Math.max(1.5, liveSpeed)
      const driveKey = actions[actionName] ? actionName : names[0]
      const driveAct = driveKey ? actions[driveKey] : null

      const startFlyingLeap = (initialDist, spanZ, peakR, peakS) => {
        p.jumping = true
        p.jumpDist = Math.max(0, initialDist)
        p.jumpSpanZ = spanZ
        p.jumpPeakR = peakR
        p.jumpPeakS = peakS
        p.jumpY = 0
        p.jumpVelY = 0
        soundEngine.playSleighLeap()

        const jumpAct = actions.Sleigh_Jump || null
        if (jumpAct) {
          const prevLane = activeLaneClipRef.current
          if (prevLane) {
            prevLane.fadeOut(0.08)
            activeLaneClipRef.current = null
          }
          const estDur = spanZ / Math.max(2.5, speed)
          const clipDur = jumpAct.getClip().duration || SLEIGH_JUMP_CLIP_DURATION
          jumpAct.reset()
          jumpAct.setLoop(THREE.LoopOnce, 1)
          jumpAct.setEffectiveWeight(1)
          jumpAct.setEffectiveTimeScale((timeScale * clipDur) / estDur)
          jumpAct.play()
          if (driveAct) {
            driveAct.crossFadeTo(jumpAct, 0.06, false)
          }
          activeJumpClipRef.current = jumpAct
        }
      }

      if (enableLaneControl && !p.jumping && roadProfileRef?.current) {
        const crossings = roadProfileRef.current.crossings
        if (crossings) {
          for (let ci = 0; ci < crossings.length; ci += 1) {
            const c = crossings[ci]
            if (!c.closed || c.id === p.lastJumpedCrossingId) continue
            const dzAhead = c.z - baseZ
            if (dzAhead <= CART_JUMP_TRIGGER_Z && dzAhead > 0.25) {
              p.lastJumpedCrossingId = c.id
              startFlyingLeap(
                CART_JUMP_TRIGGER_Z - dzAhead,
                CART_JUMP_SPAN_Z,
                CART_JUMP_PEAK_R,
                CART_JUMP_PEAK_S,
              )
              break
            }
          }
        }

        const canals = roadProfileRef.current.canals
        if (!p.jumping && canals) {
          for (let ci = 0; ci < canals.length; ci += 1) {
            const cn = canals[ci]
            if (cn.id === p.lastJumpedCanalId) continue
            const dzAhead = cn.z - baseZ
            // Launch cleanly right as the reindeer hooves reach the approaching stone embankment!
            if (dzAhead <= CANAL_JUMP_TRIGGER_Z && dzAhead > -2.5) {
              p.lastJumpedCanalId = cn.id
              startFlyingLeap(
                CANAL_JUMP_TRIGGER_Z - dzAhead,
                CANAL_JUMP_SPAN_Z,
                CANAL_JUMP_PEAK_R,
                CANAL_JUMP_PEAK_S,
              )
              break
            }
          }
        }
      }

      if (p.jumping) {
        const prevY = p.jumpY
        p.jumpDist += speed * dt
        const u = Math.min(1, p.jumpDist / p.jumpSpanZ)
        // Average of Reindeer (front) & Sleigh (rear) staggered hurdle arcs — Blender `Sleigh_Jump`
        // adds exact `±(yR - yS)/2` relative offsets so Reindeer leap & land first, Sleigh trails naturally!
        const uR = Math.min(1, Math.max(0, u / CART_JUMP_ACTIVE_SPAN))
        const uS = Math.min(1, Math.max(0, (u - CART_JUMP_SLEIGH_DELAY) / CART_JUMP_ACTIVE_SPAN))
        const yR = p.jumpPeakR * hurdleArc(uR)
        const yS = p.jumpPeakS * hurdleArc(uS)
        p.jumpY = 0.5 * (yR + yS)
        p.jumpVelY = dt > 1e-5 ? (p.jumpY - prevY) / dt : 0

        // Keep `Sleigh_Jump` clip playback synced dynamically even if user drags Cart Speed mid-air!
        const jumpAct = activeJumpClipRef.current
        if (jumpAct) {
          const estDur = p.jumpSpanZ / Math.max(2.5, speed)
          const clipDur = jumpAct.getClip().duration || SLEIGH_JUMP_CLIP_DURATION
          if (jumpAct.time >= clipDur - 0.03) {
            jumpAct.setEffectiveTimeScale(0)
          } else {
            jumpAct.setEffectiveTimeScale((timeScale * clipDur) / estDur)
          }
        }

        if (u >= 1) {
          p.jumping = false
          p.jumpDist = 0
          p.jumpY = 0
          p.jumpVelY = 0
          p.jumpLandSeq += 1
          soundEngine.playSleighLand()

          if (jumpAct) {
            if (driveAct) {
              driveAct.reset()
              driveAct.setLoop(THREE.LoopRepeat, Infinity)
              driveAct.setEffectiveWeight(1)
              driveAct.setEffectiveTimeScale(timeScale)
              driveAct.play()
              jumpAct.crossFadeTo(driveAct, 0.14, false)
            } else {
              jumpAct.fadeOut(0.14)
            }
            activeJumpClipRef.current = null
          }
        }
      }

      // Smoothly kick back to Sleigh_Drive slightly before one-shot lane clip end so the loop stays seamless
      const laneAct = activeLaneClipRef.current
      if (laneAct && !p.jumping) {
        const clipDur = laneAct.getClip().duration
        if (laneAct.time >= clipDur - 0.14) {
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

    grp.position.set(p.x, baseY + roadY + p.jumpY, baseZ)
    grp.rotation.set(p.pitchSmooth, p.yawSmooth, 0)

    if (lanePhysicsRef) {
      const out = lanePhysicsRef.current
      out.x = p.x
      out.z = baseZ
      out.velX = p.velX
      out.accelX = p.accelX
      out.leanG = p.leanG
      out.driftSlip = p.jumping ? 0 : THREE.MathUtils.clamp(Math.abs(p.velX) / 6.5, 0, 1)
      out.laneIndex = targetLane
      out.jumpY = p.jumpY
      out.jumpVelY = p.jumpVelY
      out.jumpLandSeq = p.jumpLandSeq
    }
  })

  // Note: `groupRef.current.position` is driven imperatively by `useLayoutEffect` & `useFrame`
  // (never pass inline `position={position}` to JSX, otherwise React re-renders overwrite live position for 1 frame!).
  return (
    <group ref={groupRef} {...props}>
      <primitive object={clonedScene} />
      {sleighMotionRoot
        ? createPortal(
            <SleighGiftsInstanced
              playing={playing}
              timeScale={timeScale}
              lanePhysicsRef={lanePhysicsRef}
              introDirectorRef={introDirectorRef}
            />,
            sleighMotionRoot,
          )
        : null}
      {children && seatAnchor ? createPortal(children, seatAnchor) : null}
    </group>
  )
}

useGLTF.preload(ASSETS.models.reindeerSleigh, DRACO_DECODER_PATH)
