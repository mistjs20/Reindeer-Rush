import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useAnimations, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import {
  CANAL_HALF_WIDTH,
  CANAL_WATER_Y,
  getCanalRuntime,
  sampleRoadProfile,
  SHARED_ROAD_HALF_WIDTH,
} from '../../config/environments/biomes'
import { applyToonMaterials } from '../../utils/toonMaterial'
import { soundEngine } from '../../utils/soundEngine'

// Exact lane spacing matched to the 3-lane road (9.75m total -> 3.25m per lane)
const LANE_WIDTH = (SHARED_ROAD_HALF_WIDTH * 2) / 3

// Snappy, responsive arcade lane-change spring (~0.40s agile weave at 6 m/s, scaling cleanly with cartSpeed!)
const SANTA_STIFFNESS = 84.0
const SANTA_DAMPING = 17.6

// Playback speed multiplier for the 1.25s (31-frame) Blender lane-change clips (~0.77s weave aligned with Santa's cut)
const SANTA_LANE_CLIP_SPEED = 1.62

// Brief stumble & blink feedback + post-hit invulnerability grace period so overlapping hazards never double-hit
const HIT_RECOIL_DURATION = 0.62
const HIT_IFRAMES_DURATION = 1.15

// Arcade Single-Jump + Mid-Air Double-Jump physics calibration:
// - Single Jump (Space x1): V1 = 9.40 m/s, G = -26.0 m/s² -> exact 1.70m peak (clears cars/bikes/carts, below 2.04m train)
// - Double Jump (Space x2 mid-air): V2 = 10.35 m/s -> boosts to 3.05–3.76m (cleanly clears 2.04m train!)
// - Speed-normalized scaling (`V*k`, `G*k²`) preserves exact 1.70m peak while keeping horizontal boat-hop distance consistent!
const JUMP_GRAVITY = -26.0
const JUMP_V1 = 9.4
const JUMP_V2 = 10.35
const FAST_FALL_VY = -18.5
const COYOTE_TIME = 0.13
const JUMP_BUFFER_TIME = 0.14
const CANAL_SPLASH_Y = CANAL_WATER_Y + 0.22 // -0.73m relative to road bank
const CANAL_WATER_RESCUE_VY = 10.6
const JUMP_CLIP_SPEED = 1.48
const DOUBLE_JUMP_CLIP_SPEED = 1.32

const LEG_BONE_RE = /^(Thigh|Shin|Foot)_(L|R)\./
const FULL_BODY_CLIPS = new Set([
  'Santa_Jump',
  'Santa_DoubleJump',
  'Santa_Coffee_Idle',
  'Santa_Startled_Chase',
])

function startSantaClip(action, isOneShot, rate) {
  action.reset()
  action.setLoop(isOneShot ? THREE.LoopOnce : THREE.LoopRepeat, isOneShot ? 1 : Infinity)
  Object.assign(action, { clampWhenFinished: isOneShot })
  action.setEffectiveWeight(1)
  action.setEffectiveTimeScale(rate)
  action.play()
}

function isLegTrack(trackName) {
  return LEG_BONE_RE.test(trackName)
}

/**
 * Splits `Santa_Run` & lane-shift clips into a continuous lower-body leg loop
 * (`Santa_Run_Legs`, which NEVER pauses, resets, or phase-snaps across lane changes)
 * plus upper-body clips (`Santa_Run_Upper`, `Santa_Lane_Up_Upper`, `Santa_Lane_Down_Upper`),
 * while preserving `Santa_Jump` & `Santa_DoubleJump` as FULL-BODY clips so Santa's legs
 * leap & tuck heroically in mid-air instead of running on air!
 */
function buildSplitSantaClips(sourceClips, baseRunName) {
  if (!sourceClips || sourceClips.length === 0) return []
  const runClip = sourceClips.find((c) => c.name === baseRunName) || sourceClips[0]
  if (!runClip) return sourceClips

  const out = []

  // 1. Unbroken continuous leg-stride clip (keeps legs 100% glitch-free across any lane-change timing!)
  const legTracks = runClip.tracks.filter((t) => isLegTrack(t.name))
  if (legTracks.length > 0) {
    out.push(new THREE.AnimationClip('Santa_Run_Legs', runClip.duration, legTracks))
  }

  // 2. Full-body Jump clips + Upper-body Run/Lane clips
  for (let i = 0; i < sourceClips.length; i += 1) {
    const clip = sourceClips[i]
    if (FULL_BODY_CLIPS.has(clip.name)) {
      out.push(clip)
    } else {
      const upperTracks = clip.tracks.filter((t) => !isLegTrack(t.name))
      out.push(new THREE.AnimationClip(`${clip.name}_Upper`, clip.duration, upperTracks))
    }
  }

  return out
}

/**
 * Standalone player-controlled animated Santa model (`santa.glb`).
 * Runs an unbroken continuous lower-body leg loop paired with smooth upper-body
 * NLA lane-change crossfading (`Santa_Lane_Up`, `Santa_Lane_Down`), a graceful
 * 2nd-order lane-change spring across the 3 road lanes (`-3.25 / 0 / +3.25`),
 * diagonal sprint cut yaw, and comic obstacle hit-stumble feedback.
 */
export function SantaModel({
  actionName = 'Santa_Run',
  playing = true,
  resetSeq = 0,
  invincible = false,
  timeScale = 1,
  cartSpeed = 6.0,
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

  const clonedScene = useMemo(() => {
    const clone = cloneSkinned(scene)
    applyToonMaterials(clone)
    return clone
  }, [scene])

  useEffect(() => {
    if (!onHandBoneReady) return undefined
    let handBone = null
    clonedScene.traverse((obj) => {
      if (obj.isBone && obj.name === 'Hand_R') {
        handBone = obj
      }
    })
    onHandBoneReady(handBone)
    return () => {
      onHandBoneReady(null)
    }
  }, [clonedScene, onHandBoneReady])

  const splitClips = useMemo(
    () => buildSplitSantaClips(animations, actionName),
    [animations, actionName],
  )

  const { actions, names, mixer } = useAnimations(splitClips, groupRef)

  const upperRunKey = actions[`${actionName}_Upper`]
    ? `${actionName}_Upper`
    : names.find((n) => n.endsWith('_Upper')) || names[0]

  const activeLaneClipRef = useRef(null)
  const activeJumpClipRef = useRef(null)
  const activeIntroClipRef = useRef(null)
  const lastHandledSeqRef = useRef(laneState ? laneState.seq : 0)
  const lastHandledJumpSeqRef = useRef(jumpSeq)
  const lastHandledFastFallSeqRef = useRef(fastFallSeq)
  const lastHandledHitSeqRef = useRef(hitSeq)
  const lastHandledResetSeqRef = useRef(resetSeq)
  const pendingResetRef = useRef(false)
  const hitTimerRef = useRef(0)
  const invulnTimerRef = useRef(0)
  const jumpBufferRef = useRef(0)
  const fastFallQueuedRef = useRef(false)

  // Keep continuous leg stride + base upper-body run (or parked `Santa_Coffee_Idle` on Menu!) active cleanly on mount
  useEffect(() => {
    const legsAct = actions.Santa_Run_Legs || null
    const runAct = upperRunKey ? actions[upperRunKey] : null
    const idleAct = actions.Santa_Coffee_Idle || null
    const startCoffee = Boolean(
      introDirectorRef?.current?.santa?.override &&
        introDirectorRef.current.santa.clip === 'Santa_Coffee_Idle' &&
        idleAct,
    )

    if (startCoffee && idleAct) {
      idleAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play()
      activeIntroClipRef.current = idleAct
    } else {
      if (legsAct) {
        legsAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play()
      }
      if (runAct) {
        runAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play()
      }
    }

    return () => {
      if (legsAct) legsAct.fadeOut(0.15)
      if (runAct) runAct.fadeOut(0.15)
      if (idleAct) idleAct.fadeOut(0.15)
      activeIntroClipRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions, upperRunKey])

  // Sync play/pause & timeScale across leg loop, base upper run, and any active lane-change clip
  useEffect(() => {
    const legsAct = actions.Santa_Run_Legs || null
    if (legsAct) {
      legsAct.setEffectiveTimeScale(playing ? timeScale : 0)
    }
    const runAct = upperRunKey ? actions[upperRunKey] : null
    if (runAct) {
      runAct.setEffectiveTimeScale(playing ? timeScale : 0)
    }
    const laneAct = activeLaneClipRef.current
    if (laneAct) {
      laneAct.setEffectiveTimeScale(playing ? timeScale * SANTA_LANE_CLIP_SPEED : 0)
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
  }, [actions, upperRunKey, playing, timeScale, introDirectorRef])

  // Queue Space / Jump input into the responsive arcade input buffer
  useEffect(() => {
    if (!enableLaneControl) return
    if (jumpSeq === lastHandledJumpSeqRef.current) return
    lastHandledJumpSeqRef.current = jumpSeq
    jumpBufferRef.current = JUMP_BUFFER_TIME
  }, [jumpSeq, enableLaneControl])

  // Queue mid-air Fast-Fall / Dive-Drop (`Shift` / `C`) for crisp boat landings & rapid recoveries
  useEffect(() => {
    if (!enableLaneControl) return
    if (fastFallSeq === lastHandledFastFallSeqRef.current) return
    lastHandledFastFallSeqRef.current = fastFallSeq
    fastFallQueuedRef.current = true
  }, [fastFallSeq, enableLaneControl])

  // Trigger smooth Blender `Santa_Lane_Up_Upper` / `Santa_Lane_Down_Upper` clips on ArrowUp/ArrowDown
  // while `Santa_Run_Legs` continues running seamlessly underneath with ZERO leg phase snapping!
  useEffect(() => {
    if (!enableLaneControl || !laneState) return
    if (laneState.seq === lastHandledSeqRef.current) return
    lastHandledSeqRef.current = laneState.seq

    if (laneState.dir === 0) return
    // While airborne, lateral air-steering works smoothly via physics without interrupting Jump/DoubleJump clips!
    if (activeJumpClipRef.current) return

    const runAct = upperRunKey ? actions[upperRunKey] : null
    const laneClipKey = laneState.dir < 0 ? 'Santa_Lane_Up_Upper' : 'Santa_Lane_Down_Upper'
    const laneAct = actions[laneClipKey]
    if (!laneAct) return

    const prevLaneAct = activeLaneClipRef.current
    if (prevLaneAct && prevLaneAct !== laneAct) {
      prevLaneAct.fadeOut(0.14)
    }

    laneAct.reset()
    laneAct.setLoop(THREE.LoopOnce, 1)
    laneAct.setEffectiveTimeScale(playing ? timeScale * SANTA_LANE_CLIP_SPEED : 0)
    laneAct.setEffectiveWeight(1)
    laneAct.play()

    if (runAct) {
      runAct.crossFadeTo(laneAct, 0.14, false)
    }
    activeLaneClipRef.current = laneAct
  }, [actions, upperRunKey, enableLaneControl, laneState, playing, timeScale])

  // Smoothly crossfade upper body back to `Santa_Run_Upper` once the lane-change clip completes
  useEffect(() => {
    if (!mixer) return undefined
    const handleFinished = (evt) => {
      if (evt.action !== activeLaneClipRef.current) return
      const runAct = upperRunKey ? actions[upperRunKey] : null
      if (runAct) {
        runAct.reset()
        runAct.setLoop(THREE.LoopRepeat, Infinity)
        runAct.setEffectiveWeight(1)
        runAct.setEffectiveTimeScale(playing ? timeScale : 0)
        runAct.play()
        evt.action.crossFadeTo(runAct, 0.18, false)
      }
      activeLaneClipRef.current = null
    }
    mixer.addEventListener('finished', handleFinished)
    return () => {
      mixer.removeEventListener('finished', handleFinished)
    }
  }, [mixer, actions, upperRunKey, playing, timeScale])

  // Flag a clean full physics & animation reset whenever a fresh run starts (`resetSeq`)
  useEffect(() => {
    if (resetSeq === lastHandledResetSeqRef.current) return
    lastHandledResetSeqRef.current = resetSeq
    pendingResetRef.current = true
    hitTimerRef.current = 0
    invulnTimerRef.current = 0
    jumpBufferRef.current = 0
    fastFallQueuedRef.current = false

    if (activeJumpClipRef.current) {
      activeJumpClipRef.current.fadeOut(0.08)
      activeJumpClipRef.current = null
    }
    if (activeLaneClipRef.current) {
      activeLaneClipRef.current.fadeOut(0.08)
      activeLaneClipRef.current = null
    }
    if (activeIntroClipRef.current) {
      activeIntroClipRef.current.fadeOut(0.08)
      activeIntroClipRef.current = null
    }
    const legsAct = actions.Santa_Run_Legs || null
    const runAct = upperRunKey ? actions[upperRunKey] : null
    const coffeeAct = actions.Santa_Coffee_Idle || null
    const startWithCoffee = Boolean(
      introDirectorRef?.current?.santa?.override &&
        introDirectorRef.current.santa.clip === 'Santa_Coffee_Idle' &&
        coffeeAct,
    )

    if (startWithCoffee && coffeeAct) {
      if (legsAct) legsAct.fadeOut(0.05)
      if (runAct) runAct.fadeOut(0.05)
      startSantaClip(coffeeAct, false, playing ? timeScale : 0)
      activeIntroClipRef.current = coffeeAct
    } else {
      if (legsAct) {
        legsAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1)
        legsAct.setEffectiveTimeScale(playing ? timeScale : 0)
        legsAct.play()
      }
      if (runAct) {
        runAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1)
        runAct.setEffectiveTimeScale(playing ? timeScale : 0)
        runAct.play()
      }
    }
  }, [resetSeq, actions, upperRunKey, playing, timeScale, introDirectorRef])

  // Trigger comic stumble, blink recoil & post-hit invulnerability frames whenever Santa hits an obstacle
  useEffect(() => {
    if (hitSeq === lastHandledHitSeqRef.current) return
    lastHandledHitSeqRef.current = hitSeq
    hitTimerRef.current = HIT_RECOIL_DURATION
    invulnTimerRef.current = HIT_IFRAMES_DURATION
  }, [hitSeq])

  const physRef = useRef({
    x: position[0] || 0,
    velX: 0,
    accelSmooth: 0,
    yawSmooth: 0,
    bankSmooth: 0,
    slopePitchSmooth: 0,
    jumpY: 0,
    velY: 0,
    jumpCount: 0,
    grounded: true,
    onBoat: false,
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
      const legsAct = actions.Santa_Run_Legs || null
      const runAct = upperRunKey ? actions[upperRunKey] : null
      const prevIntroAct = activeIntroClipRef.current

      if (desiredIntroFullBody && actions[desiredIntroFullBody]) {
        const nextAct = actions[desiredIntroFullBody]
        const isOneShot = desiredIntroFullBody === 'Santa_Startled_Chase'
        const clipRate = introSa.clipSpeed ?? 1

        if (activeLaneClipRef.current) {
          activeLaneClipRef.current.fadeOut(0.08)
          activeLaneClipRef.current = null
        }
        if (activeJumpClipRef.current) {
          activeJumpClipRef.current.fadeOut(0.08)
          activeJumpClipRef.current = null
        }

        startSantaClip(nextAct, isOneShot, playing ? timeScale * clipRate : 0)

        if (prevIntroAct && prevIntroAct !== nextAct) {
          prevIntroAct.crossFadeTo(nextAct, 0.1, false)
        } else {
          if (legsAct) legsAct.fadeOut(0.12)
          if (runAct) runAct.fadeOut(0.12)
          nextAct.fadeIn(0.12)
        }
        activeIntroClipRef.current = nextAct
      } else if (prevIntroAct) {
        // Crossfade seamlessly from `Santa_Startled_Chase` straight into running chase (`Santa_Run`)!
        prevIntroAct.fadeOut(0.14)
        activeIntroClipRef.current = null
        const runRate = introOverride ? (introSa.clipSpeed ?? 1) : 1
        if (legsAct) {
          legsAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1)
          legsAct.setEffectiveTimeScale(playing ? timeScale * runRate : 0)
          legsAct.fadeIn(0.14).play()
        }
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
      p.x = introSa.x
      p.velX = 0
      p.accelSmooth = 0
      p.yawSmooth = introSa.yaw
      p.bankSmooth = 0
      p.slopePitchSmooth = 0
      p.jumpY = 0
      p.velY = 0
      p.jumpCount = 0
      p.grounded = true
      p.onBoat = false
      p.overWater = false
      p.supportY = 0

      grp.position.set(introSa.x, introSa.y, introSa.z)
      grp.rotation.set(0, introSa.yaw, 0)

      const tiltGrp = bodyTiltRef.current
      if (tiltGrp) {
        tiltGrp.rotation.set(0, 0, 0)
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
      p.accelSmooth = 0
      p.yawSmooth = 0
      p.bankSmooth = 0
      p.slopePitchSmooth = 0
      p.jumpY = 0
      p.velY = 0
      p.jumpCount = 0
      p.grounded = true
      p.onBoat = false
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

      // 1. Snappy, speed-scaled 2nd-order lane-change spring (~0.40s weave at 6 m/s, crisp even at 14 m/s!)
      const speedBoost = Math.max(1.0, cartSpeed / 6.0)
      const effStiff = SANTA_STIFFNESS * (0.65 * speedBoost * speedBoost + 0.35)
      const effDamp = SANTA_DAMPING * Math.sqrt(effStiff / SANTA_STIFFNESS)
      const disp = targetX - p.x
      const accelX = effStiff * disp - effDamp * p.velX
      p.velX += accelX * dt
      p.x += p.velX * dt

      // Speed-normalized jump time scale (`V*k`, `G*k²`) keeps peak height exact (1.70m / ~3.5m)
      // while preventing high-speed overshooting or low-speed undershooting on canal boats!
      const jumpK = THREE.MathUtils.clamp(0.62 * (cartSpeed / 6.0) + 0.38, 0.78, 1.55)
      const effV1 = JUMP_V1 * jumpK
      const effV2 = JUMP_V2 * jumpK
      const effGravity = JUMP_GRAVITY * jumpK * jumpK

      if (Math.abs(targetX - p.x) < 0.0015 && Math.abs(p.velX) < 0.003) {
        p.x = targetX
        p.velX = 0
      }

      // 2. Real physics-driven diagonal steering + VERY subtle acceleration-driven micro-bank!
      //    - Heading follows Santa's actual diagonal velocity vector (~10 deg max, crisp & athletic).
      //    - Lateral body lean follows filtered lateral ACCELERATION (F = m*a), NOT constant velocity:
      //      brief ~2.2 deg push-off lean into the turn -> nearly upright mid-glide -> micro braking catch!
      const speedRef = Math.max(6.5, cartSpeed * 1.15)
      const targetYaw = THREE.MathUtils.clamp(Math.atan2(p.velX, speedRef) * 0.28, -0.18, 0.18)
      const accelClamped = THREE.MathUtils.clamp(accelX, -42.0, 42.0)
      p.accelSmooth += (accelClamped - p.accelSmooth) * Math.min(1, dt * 8.5)
      const targetBank = THREE.MathUtils.clamp(-p.accelSmooth * 0.0011, -0.042, 0.042)
      const lerpAmt = Math.min(1, dt * 11.0)
      p.yawSmooth += (targetYaw - p.yawSmooth) * lerpAmt
      p.bankSmooth += (targetBank - p.bankSmooth) * lerpAmt

      // 3. Kick smoothly back into Santa_Run_Upper right before one-shot lane clip ends
      const laneAct = activeLaneClipRef.current
      if (laneAct && p.jumpCount === 0) {
        const clipDur = laneAct.getClip().duration
        if (laneAct.time >= clipDur - 0.16) {
          const runAct = upperRunKey ? actions[upperRunKey] : null
          if (runAct) {
            runAct.reset()
            runAct.setLoop(THREE.LoopRepeat, Infinity)
            runAct.setEffectiveWeight(1)
            runAct.setEffectiveTimeScale(timeScale)
            runAct.play()
            laneAct.crossFadeTo(runAct, 0.16, false)
          }
          activeLaneClipRef.current = null
        }
      }

      // 4. Arcade Single-Jump (`Space` x1 -> 1.70m peak, ~4.34m horizontal span) & Mid-Air Double-Jump (`Space` x2)
      //    PLUS Horizontal River Canal Two-Hop Boat-Landing Physics!
      //    Bank -> Space (Jump 1) -> Land on drifting glowing Gift Boat (resets jumpCount = 0 + buoyant dip & ripple!)
      //    -> Space (Jump 2) -> Far Snow Bank!
      const legsAct = actions.Santa_Run_Legs || null
      const runAct = upperRunKey ? actions[upperRunKey] : null

      if (p.waterSplashCooldown > 0) {
        p.waterSplashCooldown = Math.max(0, p.waterSplashCooldown - dt)
      }

      // Evaluate current ground / drifting boat / open river water support beneath Santa!
      let activeCanal = null
      let activeCanalRuntime = null
      let matchedBoat = null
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
              // Extra generous lateral landing tolerance (+0.18m) while already standing or descending onto boat
              const padX = p.onBoat ? 0.24 : 0.16
              const padZ = p.onBoat ? 0.22 : 0.14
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
              supportY = matchedBoat.localDeckY
            } else {
              overOpenWater = true
              supportY = CANAL_SPLASH_Y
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
          if (activeLaneClipRef.current) {
            activeLaneClipRef.current.fadeOut(0.08)
            activeLaneClipRef.current = null
          }
          if (legsAct) legsAct.fadeOut(0.08)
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
        if (legsAct) {
          legsAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1)
          legsAct.setEffectiveTimeScale(timeScale)
          legsAct.fadeIn(0.11).play()
        }
        if (runAct) {
          runAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1)
          runAct.setEffectiveTimeScale(timeScale)
          runAct.fadeIn(0.11).play()
        }
      }

      // If Santa was running on a solid bank or boat and stepped off onto open water,
      // start falling cleanly while keeping a crisp COYOTE_TIME window for Space!
      if (p.grounded) {
        if (overOpenWater) {
          p.grounded = false
          p.onBoat = false
          p.activeBoatKey = null
          p.coyoteTimer = COYOTE_TIME
        } else if (matchedBoat) {
          p.jumpY = supportY
          p.velY = 0
          p.onBoat = true
          p.coyoteTimer = COYOTE_TIME
          const bKey = `${activeCanal.id}_${matchedBoat.id}`
          if (p.activeBoatKey !== bKey) {
            p.activeBoatKey = bKey
            if (matchedBoat.triggerHop) matchedBoat.triggerHop(p.x, baseZ)
          }
        } else {
          p.jumpY = 0
          p.velY = 0
          p.onBoat = false
          p.activeBoatKey = null
          p.coyoteTimer = COYOTE_TIME
        }
      } else if (p.coyoteTimer > 0) {
        p.coyoteTimer = Math.max(0, p.coyoteTimer - dt)
      }

      // Handle buffered Space jump input (works from ground, from a drifting boat, during coyote time, or mid-air 2x jump!)
      if (jumpBufferRef.current > 0) {
        jumpBufferRef.current = Math.max(0, jumpBufferRef.current - dt)

        if (p.grounded || (p.jumpCount === 0 && p.coyoteTimer > 0)) {
          // Single Jump #1 (from bank OR fresh Hop #2 right off a glowing river boat!)
          jumpBufferRef.current = 0
          fastFallQueuedRef.current = false
          p.coyoteTimer = 0
          p.grounded = false
          p.onBoat = false
          p.activeBoatKey = null
          p.jumpCount = 1
          p.velY = effV1
          p.jumpBurstSeq += 1
          enterJumpAnim(false)
        } else if (p.jumpCount <= 1) {
          // Mid-air Double Jump boost (clears the 2.04m commuter train or rescues a tight river jump!)
          jumpBufferRef.current = 0
          fastFallQueuedRef.current = false
          p.grounded = false
          p.onBoat = false
          p.activeBoatKey = null
          p.jumpCount = 2
          p.velY = effV2
          p.doubleJumpBurstSeq += 1
          enterJumpAnim(true)
        }
      }

      // Handle Mid-Air Fast-Fall (`Shift` / `C`) for razor-sharp boat landings & quick recovery after train vaults!
      if (fastFallQueuedRef.current) {
        fastFallQueuedRef.current = false
        if (!p.grounded) {
          p.velY = Math.min(p.velY, FAST_FALL_VY * jumpK)
        }
      }

      // Step vertical jump / gravity & detect landing onto Bank, Drifting Boat, or Open River Water!
      if (!p.grounded) {
        const prevJumpY = p.jumpY
        p.velY += effGravity * dt
        p.jumpY += p.velY * dt

        // Hold final airborne landing-prep pose gently if hang time exceeds clip duration
        const liveJumpAct = activeJumpClipRef.current
        if (liveJumpAct) {
          const clipDur = liveJumpAct.getClip().duration || 1.25
          if (liveJumpAct.time >= clipDur - 0.035) {
            liveJumpAct.setEffectiveTimeScale(0)
          }
        }

        if (matchedBoat) {
          // Land solidly on top of the drifting glowing Gift Boat deck!
          // Accepts clean downward touchdowns from above AND forgiving side-mantle catches (`prevJumpY >= supportY - 0.42`)
          if (p.velY <= 0 && p.jumpY <= supportY + 0.06 && prevJumpY >= supportY - 0.45) {
            p.jumpY = supportY
            p.velY = 0
            p.jumpCount = 0
            p.grounded = true
            p.onBoat = true
            p.coyoteTimer = COYOTE_TIME
            p.jumpBurstSeq += 1
            const bKey = `${activeCanal.id}_${matchedBoat.id}`
            p.activeBoatKey = bKey
            if (matchedBoat.triggerHop) {
              matchedBoat.triggerHop(p.x, baseZ)
            }
            resumeRunAnim()
          }
        } else if (overOpenWater) {
          // Missed the boat / didn't jump: splash into the icy canal water & spring-recover cleanly!
          if (p.jumpY <= CANAL_SPLASH_Y) {
            p.jumpY = CANAL_SPLASH_Y + 0.04
            p.velY = CANAL_WATER_RESCUE_VY * jumpK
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
          p.jumpCount = 0
          p.grounded = true
          p.onBoat = false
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

      // 5. Rhythmic surface-aware running footsteps while grounded (snow / boat deck / stone shrine / bridge)
      if (p.grounded && enableLaneControl && !invincible && hitTimerRef.current <= 0) {
        p.stepTimer -= dt
        if (p.stepTimer <= 0) {
          const surface = p.onBoat
            ? 'boat'
            : p.roadSample.biomeId === 'shrine'
              ? 'shrine'
              : p.roadSample.biomeId === 'river'
                ? 'bridge'
                : 'snow'
          soundEngine.playFootstep(surface)
          p.stepTimer = THREE.MathUtils.clamp(1.62 / Math.max(4.5, cartSpeed), 0.16, 0.34)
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
      tiltGrp.visible = hitT <= 0 || Math.floor(hitT * 10) % 2 === 0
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
      out.overWater = p.overWater
      out.supportY = p.supportY
      out.invulnerable = invincible || invulnTimerRef.current > 0
      out.jumpBurstSeq = p.jumpBurstSeq
      out.doubleJumpBurstSeq = p.doubleJumpBurstSeq
    }
  })

  return (
    <group ref={groupRef} position={position} {...props}>
      <group ref={bodyTiltRef}>
        <primitive object={clonedScene} />
      </group>
    </group>
  )
}

useGLTF.preload(ASSETS.models.santa, DRACO_DECODER_PATH)
