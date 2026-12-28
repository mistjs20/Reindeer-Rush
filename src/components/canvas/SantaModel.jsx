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

// Brief stumble & blink feedback duration after hitting an obstacle cube
const HIT_RECOIL_DURATION = 0.62

const LEG_BONE_RE = /^(Thigh|Shin|Foot)_(L|R)\./

function isLegTrack(trackName) {
  return LEG_BONE_RE.test(trackName)
}

/**
 * Splits `Santa_Run` into a continuous lower-body leg loop (`Santa_Run_Legs`, which
 * NEVER pauses, resets, or phase-snaps across lane changes) plus upper-body + root
 * clips (`Santa_Run_Upper`, `Santa_Lane_Up_Upper`, `Santa_Lane_Down_Upper`) that
 * crossfade expressively during lane shifts.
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

  // 2. Upper-body + Root + secondary physics clips (Root bounce, Pelvis, Chest, Head, Beard, Hat_Tail, GiftBag, Arms)
  for (let i = 0; i < sourceClips.length; i += 1) {
    const clip = sourceClips[i]
    const upperTracks = clip.tracks.filter((t) => !isLegTrack(t.name))
    out.push(new THREE.AnimationClip(`${clip.name}_Upper`, clip.duration, upperTracks))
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
  const lastHandledSeqRef = useRef(laneState ? laneState.seq : 0)
  const lastHandledHitSeqRef = useRef(hitSeq)
  const hitTimerRef = useRef(0)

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
  }, [actions, upperRunKey, playing, timeScale])

  // Trigger smooth Blender `Santa_Lane_Up_Upper` / `Santa_Lane_Down_Upper` clips on ArrowUp/ArrowDown
  // while `Santa_Run_Legs` continues running seamlessly underneath with ZERO leg phase snapping!
  useEffect(() => {
    if (!enableLaneControl || !laneState) return
    if (laneState.seq === lastHandledSeqRef.current) return
    lastHandledSeqRef.current = laneState.seq

    if (laneState.dir === 0) return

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

      // 3. Kick smoothly back into Santa_Run_Upper right before one-shot clip ends
      const laneAct = activeLaneClipRef.current
      if (laneAct) {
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

      // 4. Hit stumble timer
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
      targetSlopePitch = Math.atan(-rs.slope) * 0.65
    }
    p.slopePitchSmooth += (targetSlopePitch - p.slopePitchSmooth) * Math.min(1, Math.min(rawDelta, 0.05) * 10.0)

    grp.position.set(p.x, baseY + roadY + hitBounceY, baseZ + hitPushZ)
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
