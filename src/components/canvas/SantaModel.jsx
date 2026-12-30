import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useAnimations, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import {
  CANAL_HALF_WIDTH,
  CANAL_WATER_Y,
  getCanalRuntime,
  getCrossingRuntime,
  sampleOverheadCeiling,
  sampleRoadProfile,
  SHARED_ROAD_HALF_WIDTH,
  TRAIN_ROOF_HALF_Z,
  TRAIN_SIDE_HIT_MAX_Y,
} from '../../config/environments/biomes'
import { applyToonMaterials } from '../../utils/toonMaterial'
import { soundEngine } from '../../utils/soundEngine'

// Exact lane spacing matched to the 3-lane road (9.75m total -> 3.25m per lane)
const LANE_WIDTH = (SHARED_ROAD_HALF_WIDTH * 2) / 3

// Frame-rate-independent, uniform-speed arcade lane glide (~0.24s per full lane — identical speed
// going Up, Down, early vs late run, double-tapping, or reversing mid-lane at any FPS!)
const LANE_GLIDE_DURATION = 0.24

// Brief stumble & blink feedback + post-hit invulnerability grace period so overlapping hazards never double-hit
const HIT_RECOIL_DURATION = 0.62
const HIT_IFRAMES_DURATION = 1.15

// Generous Arcade Single-Jump + Mid-Air Double-Jump physics calibration:
// - Single Jump (Space x1): V1 = 8.75 m/s, G = -21.5 m/s² -> 1.78m peak, longer hang time (~5.1–6.3m span)
//   for effortless car vaults & canal boat landings, while staying below the 2.16m commuter train roof!
// - Double Jump (Space x2 mid-air): V2 = 10.65 m/s -> soars to 3.68–4.45m (~7.5–10m+ span!), easily
//   clearing the entire train OR letting Santa land & run across the 2.16m train roof and jump right off!
const JUMP_GRAVITY = -21.5
const JUMP_V1 = 8.75
const JUMP_V2 = 10.65
const FAST_FALL_VY = -19.5
const COYOTE_TIME = 0.14
const JUMP_BUFFER_TIME = 0.18
const DOUBLE_JUMP_MIN_AIR_TIME = 0.06
const CANAL_SPLASH_Y = CANAL_WATER_Y + 0.22 // -0.73m relative to road bank
const CANAL_WATER_RESCUE_VY = 10.6
const JUMP_CLIP_SPEED = 1.28
const DOUBLE_JUMP_CLIP_SPEED = 1.16
const LAUNCH_CEILING_LOOKAHEAD_Z = 2.6

/**
 * Compute launch vertical velocity & gravity scale so a jump under an overhead 3D ceiling
 * caps cleanly at `ceilingY` while preserving the EXACT SAME total airborne duration and
 * horizontal jump distance (`0%` distance loss, smooth natural parabolic arc, zero flat hover!).
 */
function solveDistancePreservingJump(y0, v0, gAbs, ceilingY) {
  const hUncapped = y0 + (v0 * v0) / (2 * gAbs)
  const tUp = v0 / gAbs
  const tDown = Math.sqrt((2 * Math.max(0.05, hUncapped)) / gAbs)
  const tTotal = tUp + tDown

  if (ceilingY === Infinity || hUncapped <= ceilingY) {
    return { velY: v0, gravityScale: 1.0, airDuration: tTotal }
  }

  const peakY = Math.max(y0, ceilingY)
  const rise = Math.max(0, peakY - y0)
  const sumSqrt = Math.sqrt(2 * rise) + Math.sqrt(2 * Math.max(0.05, peakY))
  const gEff = (sumSqrt * sumSqrt) / (tTotal * tTotal)
  const gravityScale = THREE.MathUtils.clamp(gEff / gAbs, 0.12, 1.0)
  const velY = Math.sqrt(2 * (gAbs * gravityScale) * rise)
  return { velY, gravityScale, airDuration: tTotal }
}

function startSantaClip(action, isOneShot, rate) {
  action.reset()
  action.setLoop(isOneShot ? THREE.LoopOnce : THREE.LoopRepeat, isOneShot ? 1 : Infinity)
  Object.assign(action, { clampWhenFinished: isOneShot })
  action.setEffectiveWeight(1)
  action.setEffectiveTimeScale(rate)
  action.play()
}

/**
 * Standalone player-controlled animated Santa model (`santa.glb`).
 * Keeps full-body `Santa_Run` running at a rock-solid constant cadence across every
 * Up/Down lane shift (zero arm/leg speed-up or phase snapping!), paired with a crisp
 * frame-rate-independent smoothstep lane glide, diagonal steering yaw, subtle push-off
 * bank, single/double jump arcs, boat landings, and hit-stumble feedback.
 */
export function SantaModel({
  actionName = 'Santa_Run',
  playing = true,
  resetSeq = 0,
  invincible = false,
  timeScale = 1,
  cartSpeed = 6.0,
  liveTelemetryRef = null,
  laneState = null,
  enableLaneControl = false,
  jumpSeq = 0,
  fastFallSeq = 0,
  onJumpStateChange = null,
  onBoatStateChange = null,
  onSantaHit = null,
  onHandBoneReady = null,
  hitSeq = 0,
  santaPhysicsRef = null,
  roadProfileRef = null,
  introDirectorRef = null,
  position = [0, 0, 0],
  ...props
}) {
  const groupRef = useRef(null)
  const bodyTiltRef = useRef(null)
  const { scene, animations } = useGLTF(ASSETS.models.santa, DRACO_DECODER_PATH)

  const { clonedScene, handRBone } = useMemo(() => {
    const clone = cloneSkinned(scene)
    applyToonMaterials(clone)
    let handBone = null
    clone.traverse((obj) => {
      if (obj.isBone && obj.name === 'Hand_R') {
        handBone = obj
      }
    })
    return { clonedScene: clone, handRBone: handBone }
  }, [scene])

  useLayoutEffect(() => {
    if (!onHandBoneReady) return undefined
    onHandBoneReady(handRBone)
    return () => {
      onHandBoneReady(null)
    }
  }, [handRBone, onHandBoneReady])

  // Snap Santa immediately to parked Yuki Cafe (or initial position) BEFORE Frame 0 so he NEVER flashes at (0,0,0)!
  useLayoutEffect(() => {
    const grp = groupRef.current
    if (!grp) return
    const introSa = introDirectorRef?.current?.santa
    if (introSa && introSa.override) {
      grp.position.set(introSa.x, introSa.y, introSa.z)
      grp.rotation.set(0, introSa.yaw, 0)
    } else {
      grp.position.set(position[0] || 0, position[1] || 0, position[2] || 0)
    }
    grp.updateMatrixWorld(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [introDirectorRef])

  const { actions, names } = useAnimations(animations, groupRef)

  const runClipKey = actions[actionName] ? actionName : names[0]

  const activeJumpClipRef = useRef(null)
  const activeIntroClipRef = useRef(null)
  const lastHandledJumpSeqRef = useRef(jumpSeq)
  const lastHandledFastFallSeqRef = useRef(fastFallSeq)
  const lastHandledHitSeqRef = useRef(hitSeq)
  const lastHandledResetSeqRef = useRef(resetSeq)
  const pendingResetRef = useRef(false)
  const hitTimerRef = useRef(0)
  const invulnTimerRef = useRef(0)
  const jumpBufferRef = useRef(0)
  const jumpQueueRef = useRef(0)
  const fastFallQueuedRef = useRef(false)

  // Keep unified full-body `Santa_Run` (or parked `Santa_Coffee_Idle` on Menu!) active cleanly on mount
  useEffect(() => {
    const runAct = runClipKey ? actions[runClipKey] : null
    const idleAct = actions.Santa_Coffee_Idle || null
    const startCoffee = Boolean(
      introDirectorRef?.current?.santa?.override &&
        introDirectorRef.current.santa.clip === 'Santa_Coffee_Idle' &&
        idleAct,
    )

    if (startCoffee && idleAct) {
      idleAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play()
      activeIntroClipRef.current = idleAct
    } else if (runAct) {
      runAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play()
    }

    return () => {
      if (runAct) runAct.fadeOut(0.15)
      if (idleAct) idleAct.fadeOut(0.15)
      activeIntroClipRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions, runClipKey])

  // Sync play/pause & timeScale cleanly across `Santa_Run`, active jump, and intro clips
  useEffect(() => {
    const runAct = runClipKey ? actions[runClipKey] : null
    if (runAct) {
      runAct.setEffectiveTimeScale(playing ? timeScale : 0)
    }
    const jumpAct = activeJumpClipRef.current
    if (jumpAct) {
      const rate =
        jumpAct.getClip().name === 'Santa_DoubleJump' ? DOUBLE_JUMP_CLIP_SPEED : JUMP_CLIP_SPEED
      jumpAct.setEffectiveTimeScale(playing ? timeScale * rate : 0)
    }
    const introAct = activeIntroClipRef.current
    if (introAct) {
      const rate = introDirectorRef?.current?.santa?.clipSpeed ?? 1
      introAct.setEffectiveTimeScale(playing ? timeScale * rate : 0)
    }
  }, [actions, runClipKey, playing, timeScale, introDirectorRef])

  // Queue Space / Tap Jump input into the responsive arcade input buffer (supports rapid mobile double-tap!)
  useEffect(() => {
    if (!enableLaneControl) return
    if (jumpSeq === lastHandledJumpSeqRef.current) return
    const delta = Math.max(1, jumpSeq - lastHandledJumpSeqRef.current)
    lastHandledJumpSeqRef.current = jumpSeq
    jumpQueueRef.current = Math.min(2, jumpQueueRef.current + delta)
    jumpBufferRef.current = JUMP_BUFFER_TIME
  }, [jumpSeq, enableLaneControl])

  // Queue mid-air Fast-Fall / Dive-Drop (`Shift` / `C`) for crisp boat landings & rapid recoveries
  useEffect(() => {
    if (!enableLaneControl) return
    if (fastFallSeq === lastHandledFastFallSeqRef.current) return
    lastHandledFastFallSeqRef.current = fastFallSeq
    fastFallQueuedRef.current = true
  }, [fastFallSeq, enableLaneControl])

  // Flag a clean full physics & animation reset whenever a fresh run starts (`resetSeq`)
  useEffect(() => {
    if (resetSeq === lastHandledResetSeqRef.current) return
    lastHandledResetSeqRef.current = resetSeq
    pendingResetRef.current = true
    hitTimerRef.current = 0
    invulnTimerRef.current = 0
    jumpBufferRef.current = 0
    jumpQueueRef.current = 0
    fastFallQueuedRef.current = false

    if (activeJumpClipRef.current) {
      activeJumpClipRef.current.fadeOut(0.08)
      activeJumpClipRef.current = null
    }
    if (activeIntroClipRef.current) {
      activeIntroClipRef.current.fadeOut(0.08)
      activeIntroClipRef.current = null
    }
    const runAct = runClipKey ? actions[runClipKey] : null
    const coffeeAct = actions.Santa_Coffee_Idle || null
    const startWithCoffee = Boolean(
      introDirectorRef?.current?.santa?.override &&
        introDirectorRef.current.santa.clip === 'Santa_Coffee_Idle' &&
        coffeeAct,
    )

    if (startWithCoffee && coffeeAct) {
      if (runAct) runAct.fadeOut(0.05)
      startSantaClip(coffeeAct, false, playing ? timeScale : 0)
      activeIntroClipRef.current = coffeeAct
    } else if (runAct) {
      runAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1)
      runAct.setEffectiveTimeScale(playing ? timeScale : 0)
      runAct.play()
    }
  }, [resetSeq, actions, runClipKey, playing, timeScale, introDirectorRef])

  // Trigger comic stumble, blink recoil & post-hit invulnerability ONLY when hitSeq strictly increases!
  useEffect(() => {
    if (hitSeq <= lastHandledHitSeqRef.current) {
      lastHandledHitSeqRef.current = hitSeq
      return
    }
    lastHandledHitSeqRef.current = hitSeq
    hitTimerRef.current = HIT_RECOIL_DURATION
    invulnTimerRef.current = HIT_IFRAMES_DURATION
  }, [hitSeq])

  const physRef = useRef({
    x: position[0] || 0,
    velX: 0,
    gliding: false,
    glideFromX: position[0] || 0,
    glideToX: position[0] || 0,
    glideElapsed: 0,
    glideDuration: LANE_GLIDE_DURATION,
    accelSmooth: 0,
    yawSmooth: 0,
    bankSmooth: 0,
    slopePitchSmooth: 0,
    jumpY: 0,
    velY: 0,
    gravityScale: 1.0,
    remainingAirTime: 0,
    jumpCount: 0,
    airTime: 0,
    grounded: true,
    onBoat: false,
    onTrain: false,
    overWater: false,
    supportY: 0,
    activeBoatKey: null,
    waterSplashCooldown: 0,
    coyoteTimer: 0,
    jumpBurstSeq: 0,
    doubleJumpBurstSeq: 0,
    lastReportedJumpCount: 0,
    lastReportedOnBoat: false,
    stepTimer: 0.16,
    roadSample: { y: 0, slope: 0, biomeId: 'city' },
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
    const introSa = introDirectorRef?.current?.santa
    const introOverride = Boolean(introSa && introSa.override)

    // Handle Subway-Surfers Opening Cutscene clips (`Santa_Coffee_Idle` -> `Santa_Startled_Chase` -> `Santa_Run`)!
    const desiredIntroFullBody =
      introOverride && (introSa.clip === 'Santa_Coffee_Idle' || introSa.clip === 'Santa_Startled_Chase')
        ? introSa.clip
        : null
    const currentIntroName = activeIntroClipRef.current?.getClip()?.name || null

    if (desiredIntroFullBody !== currentIntroName) {
      const runAct = runClipKey ? actions[runClipKey] : null
      const prevIntroAct = activeIntroClipRef.current

      if (desiredIntroFullBody && actions[desiredIntroFullBody]) {
        const nextAct = actions[desiredIntroFullBody]
        const isOneShot = desiredIntroFullBody === 'Santa_Startled_Chase'
        const clipRate = introSa.clipSpeed ?? 1

        if (activeJumpClipRef.current) {
          activeJumpClipRef.current.fadeOut(0.08)
          activeJumpClipRef.current = null
        }

        startSantaClip(nextAct, isOneShot, playing ? timeScale * clipRate : 0)

        if (prevIntroAct && prevIntroAct !== nextAct) {
          prevIntroAct.crossFadeTo(nextAct, 0.1, false)
        } else {
          if (runAct) runAct.fadeOut(0.12)
          nextAct.fadeIn(0.12)
        }
        activeIntroClipRef.current = nextAct
      } else if (prevIntroAct) {
        // Crossfade seamlessly from `Santa_Startled_Chase` straight into constant-cadence `Santa_Run`!
        prevIntroAct.fadeOut(0.14)
        activeIntroClipRef.current = null
        const runRate = introOverride ? (introSa.clipSpeed ?? 1) : 1
        if (runAct) {
          runAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1)
          runAct.setEffectiveTimeScale(playing ? timeScale * runRate : 0)
          runAct.fadeIn(0.14).play()
        }
      }
    } else if (activeIntroClipRef.current) {
      const clipRate = introSa?.clipSpeed ?? 1
      activeIntroClipRef.current.setEffectiveTimeScale(playing ? timeScale * clipRate : 0)
    }

    if (introOverride) {
      pendingResetRef.current = false
      hitTimerRef.current = 0
      invulnTimerRef.current = 0
      p.x = introSa.x
      p.velX = 0
      p.gliding = false
      p.glideFromX = introSa.x
      p.glideToX = introSa.x
      p.glideElapsed = 0
      p.accelSmooth = 0
      p.yawSmooth = introSa.yaw
      p.bankSmooth = introSa.bank || 0
      p.slopePitchSmooth = 0
      p.jumpY = 0
      p.velY = 0
      p.gravityScale = 1.0
      p.remainingAirTime = 0
      p.jumpCount = 0
      p.airTime = 0
      p.grounded = true
      p.onBoat = false
      p.onTrain = false
      p.overWater = false
      p.supportY = 0

      grp.position.set(introSa.x, introSa.y, introSa.z)
      grp.rotation.set(0, introSa.yaw, 0)

      const tiltGrp = bodyTiltRef.current
      if (tiltGrp) {
        tiltGrp.rotation.set(0, 0, introSa.bank || 0)
        tiltGrp.visible = true
      }

      if (santaPhysicsRef) {
        const out = santaPhysicsRef.current
        out.x = introSa.x
        out.z = introSa.z
        out.velX = 0
        out.laneIndex = 0
        out.jumpY = 0
        out.jumpCount = 0
        out.onBoat = false
        out.onTrain = false
        out.overWater = false
        out.supportY = 0
        out.invulnerable = true
      }
      return
    }

    if (pendingResetRef.current) {
      pendingResetRef.current = false
      p.x = baseX
      p.velX = 0
      p.gliding = false
      p.glideFromX = baseX
      p.glideToX = baseX
      p.glideElapsed = 0
      p.accelSmooth = 0
      p.yawSmooth = 0
      p.bankSmooth = 0
      p.slopePitchSmooth = 0
      p.jumpY = 0
      p.velY = 0
      p.gravityScale = 1.0
      p.remainingAirTime = 0
      p.jumpCount = 0
      p.airTime = 0
      p.grounded = true
      p.onBoat = false
      p.onTrain = false
      p.overWater = false
      p.supportY = 0
      p.activeBoatKey = null
      p.waterSplashCooldown = 0
      p.coyoteTimer = 0
      if (onJumpStateChange && p.lastReportedJumpCount !== 0) {
        p.lastReportedJumpCount = 0
        onJumpStateChange(0)
      }
      if (onBoatStateChange && p.lastReportedOnBoat) {
        p.lastReportedOnBoat = false
        onBoatStateChange(false)
      }
    }

    if (playing) {
      const dt = Math.min(rawDelta, 0.05) * timeScale
      const liveSpeed = liveTelemetryRef?.current ? liveTelemetryRef.current.cartSpeed : cartSpeed

      // 1. Exact analytical, frame-rate-independent smoothstep lane glide:
      //    Identical snappy pace going Up, Down, early vs late run, double-tapping, or mid-lane reversals!
      let accelX = 0
      if (Math.abs(targetX - p.glideToX) > 1e-4) {
        p.glideFromX = p.x
        p.glideToX = targetX
        p.glideElapsed = 0
        const distRatio = Math.abs(targetX - p.x) / LANE_WIDTH
        p.glideDuration = THREE.MathUtils.clamp(
          LANE_GLIDE_DURATION * Math.pow(Math.max(0.05, distRatio), 0.82),
          0.08,
          0.42,
        )
        p.gliding = Math.abs(targetX - p.x) > 0.0015
      }

      if (p.gliding) {
        p.glideElapsed = Math.min(p.glideDuration, p.glideElapsed + dt)
        const T = p.glideDuration
        const u = T > 1e-5 ? p.glideElapsed / T : 1
        const span = p.glideToX - p.glideFromX
        const s = u * u * (3 - 2 * u)
        const ds = 6 * u * (1 - u)
        const d2s = 6 - 12 * u

        p.x = p.glideFromX + span * s
        p.velX = (span * ds) / T
        accelX = (span * d2s) / (T * T)

        if (u >= 1) {
          p.x = p.glideToX
          p.velX = 0
          accelX = 0
          p.gliding = false
        }
      } else {
        p.x = targetX
        p.velX = 0
      }

      // Speed-normalized jump time scale (`V*k`, `G*k²`) preserves exact 1.78m / ~3.68m peaks
      // while extending horizontal reach smoothly across cars, canal boats & crossing trains up to 16+ m/s!
      const jumpK = THREE.MathUtils.clamp(0.5 * (liveSpeed / 6.0) + 0.5, 0.78, 1.55)
      const effV1 = JUMP_V1 * jumpK
      const effV2 = JUMP_V2 * jumpK
      const effGravity = JUMP_GRAVITY * jumpK * jumpK
      const effGravityAbs = -effGravity
      const prof = roadProfileRef?.current || null
      // Continuous overhead ceiling lookup (cubic-smooth ramp ahead of capped biomes — zero allocations!)
      const liveCeilingY = prof ? sampleOverheadCeiling(prof, baseZ) : Infinity

      // 2. Real physics-driven diagonal steering + subtle acceleration-driven micro-bank!
      //    `Santa_Run` keeps its exact constant 1.0x stride & arm swing with ZERO speed-up or slowdown,
      //    while Santa cuts cleanly along his diagonal heading (~12 deg max) with a subtle ~3 deg push-off lean!
      const speedRef = Math.max(8.5, liveSpeed * 1.35)
      const targetYaw = THREE.MathUtils.clamp(Math.atan2(p.velX, speedRef) * 0.28, -0.21, 0.21)
      const accelClamped = THREE.MathUtils.clamp(accelX, -42.0, 42.0)
      p.accelSmooth += (accelClamped - p.accelSmooth) * Math.min(1, dt * 11.0)
      const targetBank = THREE.MathUtils.clamp(-p.accelSmooth * 0.0012, -0.052, 0.052)
      const lerpAmt = Math.min(1, dt * 15.0)
      p.yawSmooth += (targetYaw - p.yawSmooth) * lerpAmt
      p.bankSmooth += (targetBank - p.bankSmooth) * lerpAmt

      // 3. Arcade Single-Jump (`Space` x1 -> 1.70m peak, ~4.34m horizontal span) & Mid-Air Double-Jump (`Space` x2)
      //    PLUS Horizontal River Canal Two-Hop Boat-Landing Physics!
      //    Bank -> Space (Jump 1) -> Land on drifting glowing Gift Boat (resets jumpCount = 0 + buoyant dip & ripple!)
      //    -> Space (Jump 2) -> Far Snow Bank!
      const runAct = runClipKey ? actions[runClipKey] : null

      if (p.waterSplashCooldown > 0) {
        p.waterSplashCooldown = Math.max(0, p.waterSplashCooldown - dt)
      }

      // Evaluate current ground / drifting boat / passing train roof / open river water support beneath Santa!
      let activeCanal = null
      let activeCanalRuntime = null
      let matchedBoat = null
      let matchedTrain = null
      let overOpenWater = false
      let supportY = 0

      const canals = roadProfileRef?.current?.canals
      if (enableLaneControl && canals && canals.length > 0) {
        for (let ci = 0; ci < canals.length; ci += 1) {
          const cn = canals[ci]
          const dzFromCenter = baseZ - cn.z
          // Inside the 8.60m wide river channel (`-4.08 .. +4.08`, slight 0.22m bank forgiveness!)
          if (Math.abs(dzFromCenter) < CANAL_HALF_WIDTH - 0.22) {
            activeCanal = cn
            activeCanalRuntime = getCanalRuntime(cn.id)
            const boats = activeCanalRuntime?.liveBoats
            if (boats) {
              // Extra generous lateral landing tolerance while already standing or descending onto boat
              const padX = p.onBoat ? 0.28 : 0.22
              const padZ = p.onBoat ? 0.26 : 0.22
              for (let bi = 0; bi < boats.length; bi += 1) {
                const b = boats[bi]
                if (
                  Math.abs(p.x - b.x) <= b.halfX + padX &&
                  Math.abs(baseZ - b.z) <= b.halfZ + padZ
                ) {
                  matchedBoat = b
                  break
                }
              }
            }
            if (matchedBoat) {
              // Conform Santa's boots cleanly to the gentle 12° gabled Yakatabune roof slope!
              const roofSlopeDrop = Math.min(0.2, Math.abs(baseZ - matchedBoat.z) * 0.125)
              supportY = matchedBoat.localDeckY - roofSlopeDrop
            } else {
              overOpenWater = true
              supportY = CANAL_SPLASH_Y
            }
            break
          }
        }
      }

      // Check runnable passing Commuter Train roof (ONLY when already on roof OR airborne above side-impact lip!)
      const crossings = roadProfileRef?.current?.crossings
      if (enableLaneControl && !matchedBoat && !overOpenWater && crossings && crossings.length > 0) {
        for (let ci = 0; ci < crossings.length; ci += 1) {
          const c = crossings[ci]
          if (!c.closed) continue
          const cRt = getCrossingRuntime(c.id)
          if (!cRt || !cRt.active) continue
          const padZ = p.onTrain ? 0.18 : 0.12
          if (
            Math.abs(baseZ - c.z) <= TRAIN_ROOF_HALF_Z + padZ &&
            p.x >= cRt.minX &&
            p.x <= cRt.maxX
          ) {
            if (p.onTrain || (!p.grounded && p.jumpY >= TRAIN_SIDE_HIT_MAX_Y - 0.04)) {
              matchedTrain = cRt
              supportY = cRt.roofY
            }
            break
          }
        }
      }

      p.overWater = overOpenWater
      p.supportY = supportY

      const enterJumpAnim = (isDouble) => {
        const clipAct = isDouble
          ? actions.Santa_DoubleJump || actions.Santa_Jump || null
          : actions.Santa_Jump || null
        if (!clipAct) return
        if (isDouble) {
          const prevJump = activeJumpClipRef.current
          clipAct.reset()
          clipAct.setLoop(THREE.LoopOnce, 1)
          clipAct.setEffectiveWeight(1)
          clipAct.setEffectiveTimeScale(timeScale * DOUBLE_JUMP_CLIP_SPEED)
          clipAct.play()
          if (prevJump && prevJump !== clipAct) {
            prevJump.crossFadeTo(clipAct, 0.08, false)
          } else {
            clipAct.fadeIn(0.07)
          }
        } else {
          if (runAct) runAct.fadeOut(0.08)
          clipAct.reset()
          clipAct.setLoop(THREE.LoopOnce, 1)
          clipAct.setEffectiveWeight(1)
          clipAct.setEffectiveTimeScale(timeScale * JUMP_CLIP_SPEED)
          clipAct.fadeIn(0.08).play()
        }
        activeJumpClipRef.current = clipAct
      }

      const resumeRunAnim = () => {
        const prevJump = activeJumpClipRef.current
        if (prevJump) {
          prevJump.fadeOut(0.11)
          activeJumpClipRef.current = null
        }
        if (runAct) {
          runAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1)
          runAct.setEffectiveTimeScale(timeScale)
          runAct.fadeIn(0.11).play()
        }
      }

      // If Santa was running on a solid bank, boat, or train roof and stepped off into open air/water,
      // start falling cleanly while keeping a crisp COYOTE_TIME window for Space!
      if (p.grounded) {
        p.airTime = 0
        if (overOpenWater) {
          p.grounded = false
          p.onBoat = false
          p.onTrain = false
          p.activeBoatKey = null
          p.coyoteTimer = COYOTE_TIME
        } else if (matchedBoat) {
          p.jumpY = supportY
          p.velY = 0
          p.gravityScale = 1.0
          p.remainingAirTime = 0
          p.onBoat = true
          p.onTrain = false
          p.coyoteTimer = COYOTE_TIME
          const bKey = `${activeCanal.id}_${matchedBoat.id}`
          if (p.activeBoatKey !== bKey) {
            p.activeBoatKey = bKey
            if (matchedBoat.triggerHop) matchedBoat.triggerHop(p.x, baseZ)
          }
        } else if (matchedTrain) {
          p.jumpY = supportY
          p.velY = 0
          p.gravityScale = 1.0
          p.remainingAirTime = 0
          p.onBoat = false
          p.onTrain = true
          p.activeBoatKey = null
          p.coyoteTimer = COYOTE_TIME
        } else if (p.onTrain) {
          // Santa just ran off the far edge of the train roof -> smoothly drop back to the road with coyote jump!
          p.grounded = false
          p.onTrain = false
          p.velY = 0
          p.gravityScale = 1.0
          p.remainingAirTime = 0
          p.coyoteTimer = COYOTE_TIME
        } else {
          p.jumpY = 0
          p.velY = 0
          p.gravityScale = 1.0
          p.remainingAirTime = 0
          p.onBoat = false
          p.onTrain = false
          p.activeBoatKey = null
          p.coyoteTimer = COYOTE_TIME
        }
      } else {
        p.airTime += dt
        if (p.coyoteTimer > 0) {
          p.coyoteTimer = Math.max(0, p.coyoteTimer - dt)
        }
      }

      // Handle buffered Space / Tap jump input (supports instant single-tap jump, rapid mobile double-tap x2 jump,
      // drifting boat hops, train-roof leaps, and coyote-time forgiveness — even on 25-30 FPS low-end phones!)
      if (jumpBufferRef.current > 0 && jumpQueueRef.current > 0) {
        jumpBufferRef.current = Math.max(0, jumpBufferRef.current - dt)
        if (jumpBufferRef.current <= 0) {
          jumpQueueRef.current = 0
        }

        if (jumpQueueRef.current > 0 && (p.grounded || (p.jumpCount === 0 && p.coyoteTimer > 0))) {
          // Single Jump #1 (from road, glowing river boat, OR right off top of a passing commuter train roof!)
          jumpQueueRef.current = Math.max(0, jumpQueueRef.current - 1)
          jumpBufferRef.current = jumpQueueRef.current > 0 ? JUMP_BUFFER_TIME : 0
          fastFallQueuedRef.current = false
          p.coyoteTimer = 0
          p.grounded = false
          p.onBoat = false
          p.onTrain = false
          p.activeBoatKey = null
          p.jumpCount = 1
          p.airTime = 0
          const aheadCeiling = prof
            ? Math.min(liveCeilingY, sampleOverheadCeiling(prof, baseZ + LAUNCH_CEILING_LOOKAHEAD_Z))
            : Infinity
          const launch = solveDistancePreservingJump(p.jumpY, effV1, effGravityAbs, aheadCeiling)
          p.velY = launch.velY
          p.gravityScale = launch.gravityScale
          p.remainingAirTime = launch.airDuration
          p.jumpBurstSeq += 1
          enterJumpAnim(false)
        } else if (jumpQueueRef.current > 0 && p.jumpCount <= 1 && p.airTime >= DOUBLE_JUMP_MIN_AIR_TIME) {
          // Mid-air Double Jump boost (soars effortlessly over or onto the 2.16m commuter train roof,
          // while smoothly capping height under Shrine Torii gates, City signals & River lantern arches!)
          jumpQueueRef.current = 0
          jumpBufferRef.current = 0
          fastFallQueuedRef.current = false
          p.grounded = false
          p.onBoat = false
          p.onTrain = false
          p.activeBoatKey = null
          p.jumpCount = 2
          const aheadCeiling = prof
            ? Math.min(liveCeilingY, sampleOverheadCeiling(prof, baseZ + LAUNCH_CEILING_LOOKAHEAD_Z))
            : Infinity
          const launch = solveDistancePreservingJump(p.jumpY, effV2, effGravityAbs, aheadCeiling)
          p.velY = launch.velY
          p.gravityScale = launch.gravityScale
          p.remainingAirTime = launch.airDuration
          p.doubleJumpBurstSeq += 1
          enterJumpAnim(true)
        }
      }

      // Handle Mid-Air Fast-Fall (`Shift` / `C`) for razor-sharp boat landings & quick recovery after train vaults!
      if (fastFallQueuedRef.current) {
        fastFallQueuedRef.current = false
        if (!p.grounded) {
          p.gravityScale = 1.0
          p.remainingAirTime = 0
          p.velY = Math.min(p.velY, FAST_FALL_VY * jumpK)
        }
      }

      // Step vertical jump / gravity & detect landing onto Bank, Drifting Boat, or Open River Water!
      if (!p.grounded) {
        const prevJumpY = p.jumpY
        if (p.remainingAirTime > 0) {
          p.remainingAirTime = Math.max(0, p.remainingAirTime - dt)
        }
        p.velY += effGravity * p.gravityScale * dt
        p.jumpY += p.velY * dt

        // Continuous overhead 3D safety ceiling guard: guarantees ZERO overlap even when Santa jumps
        // in an uncapped zone (e.g. City center lane or Crossing) and enters a capped zone mid-air!
        if (liveCeilingY !== Infinity && p.jumpY > liveCeilingY) {
          const wasAscending = p.velY > 0
          p.jumpY = liveCeilingY
          if (wasAscending) {
            p.velY = 0
          }
          if (p.remainingAirTime > 0.08 && p.velY >= -0.25) {
            const gNeeded = (2 * Math.max(0.05, liveCeilingY)) / (p.remainingAirTime * p.remainingAirTime)
            p.gravityScale = THREE.MathUtils.clamp(gNeeded / effGravityAbs, 0.14, 1.0)
          }
        }

        // Hold final airborne landing-prep pose gently if hang time exceeds clip duration
        const liveJumpAct = activeJumpClipRef.current
        if (liveJumpAct) {
          const clipDur = liveJumpAct.getClip().duration || 1.25
          if (liveJumpAct.time >= clipDur - 0.035) {
            liveJumpAct.setEffectiveTimeScale(0)
          }
        }

        if (matchedBoat) {
          // Land solidly on top of the drifting Yakatabune gabled roof!
          // Accepts clean downward touchdowns from above AND forgiving eave-edge mantle catches!
          if (p.velY <= 0 && p.jumpY <= supportY + 0.08 && prevJumpY >= supportY - 0.52) {
            p.jumpY = supportY
            p.velY = 0
            p.gravityScale = 1.0
            p.remainingAirTime = 0
            p.jumpCount = 0
            p.grounded = true
            p.onBoat = true
            p.onTrain = false
            p.coyoteTimer = COYOTE_TIME
            p.jumpBurstSeq += 1
            const bKey = `${activeCanal.id}_${matchedBoat.id}`
            p.activeBoatKey = bKey
            if (matchedBoat.triggerHop) {
              matchedBoat.triggerHop(p.x, baseZ)
            }
            resumeRunAnim()
          }
        } else if (matchedTrain) {
          // Land solidly on top of the moving commuter train roof (resets jumpCount so Santa can run
          // right across the train roof OR launch another jump straight off the roof!)
          if (p.velY <= 0 && p.jumpY <= supportY + 0.1 && prevJumpY >= TRAIN_SIDE_HIT_MAX_Y - 0.04) {
            p.jumpY = supportY
            p.velY = 0
            p.gravityScale = 1.0
            p.remainingAirTime = 0
            p.jumpCount = 0
            p.grounded = true
            p.onBoat = false
            p.onTrain = true
            p.activeBoatKey = null
            p.coyoteTimer = COYOTE_TIME
            p.jumpBurstSeq += 1
            soundEngine.playLand(true)
            resumeRunAnim()
          }
        } else if (overOpenWater) {
          // Missed the boat / didn't jump: splash into the icy canal water & spring-recover cleanly!
          if (p.jumpY <= CANAL_SPLASH_Y) {
            p.jumpY = CANAL_SPLASH_Y + 0.04
            p.velY = CANAL_WATER_RESCUE_VY * jumpK
            p.gravityScale = 1.0
            p.remainingAirTime = 0
            p.jumpCount = 1
            p.grounded = false
            p.onBoat = false
            p.activeBoatKey = null
            p.jumpBurstSeq += 1
            if (activeCanalRuntime?.triggerSplash) {
              activeCanalRuntime.triggerSplash(p.x, baseZ)
            }
            if (!invincible && p.waterSplashCooldown <= 0 && invulnTimerRef.current <= 0) {
              p.waterSplashCooldown = 0.85
              if (onSantaHit) {
                onSantaHit({
                  type: 'water',
                  label: 'Icy Winter Canal',
                })
              }
            }
            enterJumpAnim(false)
          }
        } else if (p.jumpY <= 0) {
          // Solid road / far snow bank landing (includes forgiving bank-edge mantle!)
          p.jumpY = 0
          p.velY = 0
          p.gravityScale = 1.0
          p.remainingAirTime = 0
          p.jumpCount = 0
          p.grounded = true
          p.onBoat = false
          p.onTrain = false
          p.activeBoatKey = null
          p.coyoteTimer = COYOTE_TIME
          p.jumpBurstSeq += 1
          soundEngine.playLand(false)
          resumeRunAnim()
        }
      }

      if (onJumpStateChange && p.jumpCount !== p.lastReportedJumpCount) {
        p.lastReportedJumpCount = p.jumpCount
        onJumpStateChange(p.jumpCount)
      }
      if (onBoatStateChange && p.onBoat !== p.lastReportedOnBoat) {
        p.lastReportedOnBoat = p.onBoat
        onBoatStateChange(p.onBoat)
      }

      // 5. Rhythmic surface-aware running footsteps while grounded (snow / boat / train roof / shrine / bridge)
      if (p.grounded && enableLaneControl && !invincible && hitTimerRef.current <= 0) {
        p.stepTimer -= dt
        if (p.stepTimer <= 0) {
          const surface = p.onBoat
            ? 'boat'
            : p.onTrain
              ? 'bridge'
              : p.roadSample.biomeId === 'shrine'
                ? 'shrine'
                : p.roadSample.biomeId === 'river'
                  ? 'bridge'
                  : 'snow'
          soundEngine.playFootstep(surface)
          p.stepTimer = THREE.MathUtils.clamp(1.62 / Math.max(4.5, liveSpeed), 0.16, 0.34)
        }
      }

      // 6. Hit stumble & post-hit invulnerability timers
      if (hitTimerRef.current > 0) {
        hitTimerRef.current = Math.max(0, hitTimerRef.current - dt)
      }
      if (invulnTimerRef.current > 0) {
        invulnTimerRef.current = Math.max(0, invulnTimerRef.current - dt)
      }
    }

    const hitT = hitTimerRef.current / HIT_RECOIL_DURATION
    const hitPitch = hitT > 0 ? -Math.sin(hitT * Math.PI) * 0.34 : 0
    const hitBounceY = hitT > 0 ? Math.sin(hitT * Math.PI) * 0.12 : 0
    const hitPushZ = hitT > 0 ? -Math.sin(hitT * Math.PI) * 0.28 : 0

    let roadY = 0
    let targetSlopePitch = 0
    if (roadProfileRef?.current) {
      const rs = sampleRoadProfile(roadProfileRef.current, baseZ + hitPushZ, p.roadSample)
      roadY = rs.y
      // Slight natural forward downhill lean as Santa runs down the stone shrine steps
      targetSlopePitch = p.jumpCount > 0 ? 0 : Math.atan(-rs.slope) * 0.65
    }
    p.slopePitchSmooth += (targetSlopePitch - p.slopePitchSmooth) * Math.min(1, Math.min(rawDelta, 0.05) * 10.0)

    grp.position.set(p.x, baseY + roadY + p.jumpY + hitBounceY, baseZ + hitPushZ)
    grp.rotation.set(0, p.yawSmooth, 0)

    const tiltGrp = bodyTiltRef.current
    if (tiltGrp) {
      tiltGrp.rotation.set(p.slopePitchSmooth + hitPitch, 0, p.bankSmooth)
      const invulnT = invulnTimerRef.current
      tiltGrp.visible = invulnT <= 0 || Math.floor(invulnT * 14) % 2 === 0
    }

    if (santaPhysicsRef) {
      const out = santaPhysicsRef.current
      out.x = p.x
      out.z = baseZ
      out.velX = p.velX
      out.laneIndex = targetLane
      out.jumpY = p.jumpY
      out.jumpCount = p.jumpCount
      out.onBoat = p.onBoat
      out.onTrain = p.onTrain
      out.overWater = p.overWater
      out.supportY = p.supportY
      out.invulnerable = invincible || invulnTimerRef.current > 0
      out.jumpBurstSeq = p.jumpBurstSeq
      out.doubleJumpBurstSeq = p.doubleJumpBurstSeq
    }
  })

  // Note: `groupRef.current.position` is driven imperatively by `useLayoutEffect` & `useFrame`
  // (never pass inline `position={position}` to JSX, otherwise React re-renders overwrite live position for 1 frame!).
  return (
    <group ref={groupRef} {...props}>
      <group ref={bodyTiltRef}>
        <primitive object={clonedScene} />
      </group>
    </group>
  )
}

useGLTF.preload(ASSETS.models.santa, DRACO_DECODER_PATH)
