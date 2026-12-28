import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useAnimations, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { sampleRoadProfile, SHARED_ROAD_HALF_WIDTH } from '../../config/environments/biomes'
import { applyToonMaterials } from '../../utils/toonMaterial'

// Exact lane spacing matched to the 3-lane road (9.75m total -> 3.25m per lane)
const LANE_WIDTH = (SHARED_ROAD_HALF_WIDTH * 2) / 3

// Smooth, natural, weighty arcade lane-change spring (~0.60s graceful crossing across 3.25m!)
const SANTA_STIFFNESS = 52.0
const SANTA_DAMPING = 14.2

// Playback speed multiplier for the 1.25s (31-frame) Blender lane-change clips (~0.88s full weave
// aligned tightly with Santa's ~0.60s lateral lane crossing + brief follow-through settle)
const SANTA_LANE_CLIP_SPEED = 1.42

// Brief stumble & blink feedback duration after hitting an oncoming vehicle
const HIT_RECOIL_DURATION = 0.62

// Arcade Single-Jump + Mid-Air Double-Jump physics calibration:
// - Single Jump (Space x1): V1 = 9.40 m/s, G = -26.0 m/s² -> peak 1.70m (clears oncoming cars/bikes/carts, too low for 2.04m train!)
// - Double Jump (Space x2 mid-air): V2 = 10.35 m/s -> boosts +2.06m to 3.05–3.76m (cleanly clears 2.04m train!)
const JUMP_GRAVITY = -26.0
const JUMP_V1 = 9.4
const JUMP_V2 = 10.35
const COYOTE_TIME = 0.08
const JUMP_BUFFER_TIME = 0.11
const JUMP_CLIP_SPEED = 1.48
const DOUBLE_JUMP_CLIP_SPEED = 1.32

const LEG_BONE_RE = /^(Thigh|Shin|Foot)_(L|R)\./
const FULL_BODY_CLIPS = new Set(['Santa_Jump', 'Santa_DoubleJump'])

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
  timeScale = 1,
  cartSpeed = 6.0,
  laneState = null,
  enableLaneControl = false,
  jumpSeq = 0,
  onJumpStateChange = null,
  hitSeq = 0,
  santaPhysicsRef = null,
  roadProfileRef = null,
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
  const lastHandledSeqRef = useRef(laneState ? laneState.seq : 0)
  const lastHandledJumpSeqRef = useRef(jumpSeq)
  const lastHandledHitSeqRef = useRef(hitSeq)
  const hitTimerRef = useRef(0)
  const jumpBufferRef = useRef(0)

  // Keep continuous leg stride + base upper-body run active cleanly on mount
  useEffect(() => {
    const legsAct = actions.Santa_Run_Legs || null
    const runAct = upperRunKey ? actions[upperRunKey] : null

    if (legsAct) {
      legsAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play()
    }
    if (runAct) {
      runAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play()
    }

    return () => {
      if (legsAct) legsAct.fadeOut(0.15)
      if (runAct) runAct.fadeOut(0.15)
    }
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
  }, [actions, upperRunKey, playing, timeScale])

  // Queue Space / Jump input into the responsive arcade input buffer
  useEffect(() => {
    if (!enableLaneControl) return
    if (jumpSeq === lastHandledJumpSeqRef.current) return
    lastHandledJumpSeqRef.current = jumpSeq
    jumpBufferRef.current = JUMP_BUFFER_TIME
  }, [jumpSeq, enableLaneControl])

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

  // Trigger comic stumble & blink recoil whenever Santa hits an obstacle
  useEffect(() => {
    if (hitSeq === lastHandledHitSeqRef.current) return
    lastHandledHitSeqRef.current = hitSeq
    hitTimerRef.current = HIT_RECOIL_DURATION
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
    coyoteTimer: 0,
    jumpBurstSeq: 0,
    doubleJumpBurstSeq: 0,
    lastReportedJumpCount: 0,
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

    if (playing) {
      const dt = Math.min(rawDelta, 0.05) * timeScale

      // 1. Smooth, unhurried 2nd-order lane-change spring (~0.60s glide across 3.25m)
      const disp = targetX - p.x
      const accelX = SANTA_STIFFNESS * disp - SANTA_DAMPING * p.velX
      p.velX += accelX * dt
      p.x += p.velX * dt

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

      // 4. Arcade Single-Jump (`Space` x1 -> 2.00m peak) & Mid-Air Double-Jump (`Space` x2 -> 3.8-4.58m peak!)
      const legsAct = actions.Santa_Run_Legs || null
      const runAct = upperRunKey ? actions[upperRunKey] : null

      if (p.jumpCount === 0) {
        p.coyoteTimer = COYOTE_TIME
      } else if (p.coyoteTimer > 0) {
        p.coyoteTimer = Math.max(0, p.coyoteTimer - dt)
      }

      if (jumpBufferRef.current > 0) {
        jumpBufferRef.current = Math.max(0, jumpBufferRef.current - dt)

        if (p.jumpCount === 0) {
          // Single Jump from ground!
          jumpBufferRef.current = 0
          p.coyoteTimer = 0
          p.jumpCount = 1
          p.velY = JUMP_V1
          p.jumpBurstSeq += 1

          const jumpAct = actions.Santa_Jump || null
          if (jumpAct) {
            if (activeLaneClipRef.current) {
              activeLaneClipRef.current.fadeOut(0.08)
              activeLaneClipRef.current = null
            }
            if (legsAct) legsAct.fadeOut(0.08)
            if (runAct) runAct.fadeOut(0.08)
            jumpAct.reset()
            jumpAct.setLoop(THREE.LoopOnce, 1)
            jumpAct.setEffectiveWeight(1)
            jumpAct.setEffectiveTimeScale(timeScale * JUMP_CLIP_SPEED)
            jumpAct.fadeIn(0.08).play()
            activeJumpClipRef.current = jumpAct
          }
        } else if (p.jumpCount === 1) {
          // Mid-air Double Jump boost to soar cleanly over the 2.65m tall steam train!
          jumpBufferRef.current = 0
          p.jumpCount = 2
          p.velY = JUMP_V2
          p.doubleJumpBurstSeq += 1

          const djAct = actions.Santa_DoubleJump || actions.Santa_Jump || null
          if (djAct) {
            const prevJump = activeJumpClipRef.current
            djAct.reset()
            djAct.setLoop(THREE.LoopOnce, 1)
            djAct.setEffectiveWeight(1)
            djAct.setEffectiveTimeScale(timeScale * DOUBLE_JUMP_CLIP_SPEED)
            djAct.play()
            if (prevJump && prevJump !== djAct) {
              prevJump.crossFadeTo(djAct, 0.08, false)
            } else {
              djAct.fadeIn(0.07)
            }
            activeJumpClipRef.current = djAct
          }
        }
      }

      if (p.jumpCount > 0 || p.jumpY > 0) {
        p.velY += JUMP_GRAVITY * dt
        p.jumpY += p.velY * dt

        // Hold final airborne landing-prep pose gently if hang time exceeds clip duration
        const liveJumpAct = activeJumpClipRef.current
        if (liveJumpAct) {
          const clipDur = liveJumpAct.getClip().duration || 1.25
          if (liveJumpAct.time >= clipDur - 0.035) {
            liveJumpAct.setEffectiveTimeScale(0)
          }
        }

        if (p.jumpY <= 0) {
          p.jumpY = 0
          p.velY = 0
          p.jumpCount = 0
          p.jumpBurstSeq += 1

          const prevJump = activeJumpClipRef.current
          if (prevJump) {
            prevJump.fadeOut(0.12)
            activeJumpClipRef.current = null
          }
          if (legsAct) {
            legsAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1)
            legsAct.setEffectiveTimeScale(timeScale)
            legsAct.fadeIn(0.12).play()
          }
          if (runAct) {
            runAct.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1)
            runAct.setEffectiveTimeScale(timeScale)
            runAct.fadeIn(0.12).play()
          }
        }
      }

      if (onJumpStateChange && p.jumpCount !== p.lastReportedJumpCount) {
        p.lastReportedJumpCount = p.jumpCount
        onJumpStateChange(p.jumpCount)
      }

      // 5. Hit stumble timer
      if (hitTimerRef.current > 0) {
        hitTimerRef.current = Math.max(0, hitTimerRef.current - dt)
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
