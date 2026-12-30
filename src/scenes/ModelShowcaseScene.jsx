import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import {
  CANAL_HALF_WIDTH,
  createRoadProfile,
  getDominantLocalLight,
  sampleRoadProfile,
} from '../config/environments/biomes'
import {
  createIntroDirectorState,
  evaluateIntroDirector,
  MENU_CAMERA_TARGET,
  resetIntroAudioFlags,
} from '../config/introCutscene'
import { computeProgressiveChaseSpeed } from '../store/gameStore'
import { syncGlobalToonLighting } from '../utils/toonMaterial'
import { soundEngine } from '../utils/soundEngine'
import { AuroraSky } from '../components/canvas/AuroraSky'
import { EnvironmentModel } from '../components/canvas/EnvironmentModel'
import { EnvironmentIllumination } from '../components/canvas/EnvironmentIllumination'
import { CanalBoatsSystem } from '../components/canvas/CanalBoatsSystem'
import { MetroTrainSystem } from '../components/canvas/MetroTrainSystem'
import { RailwayCrossingSystem } from '../components/canvas/RailwayCrossingSystem'
import { FallingGiftsSystem } from '../components/canvas/FallingGiftsSystem'
import { TrafficSystem } from '../components/canvas/TrafficSystem'
import { WinterSnowfall } from '../components/canvas/WinterSnowfall'
import { SantaModel } from '../components/canvas/SantaModel'
import { SantaCoffeeCup } from '../components/canvas/SantaCoffeeCup'
import { GrinchModel } from '../components/canvas/GrinchModel'
import { ReindeerSleighModel } from '../components/canvas/ReindeerSleighModel'

const DEG2RAD = Math.PI / 180
const RAD2DEG = 180 / Math.PI

const DEFAULT_CAMERA_POS = [6.29, 2.56, 5.6]
const DEFAULT_CAMERA_TARGET = [-0.5, 1.0, -0.1]
const DEFAULT_CAMERA_FOV = 50

const DEFAULT_DX = DEFAULT_CAMERA_POS[0] - DEFAULT_CAMERA_TARGET[0]
const DEFAULT_DY = DEFAULT_CAMERA_POS[1] - DEFAULT_CAMERA_TARGET[1]
const DEFAULT_DZ = DEFAULT_CAMERA_POS[2] - DEFAULT_CAMERA_TARGET[2]
const DEFAULT_DISTANCE = Math.hypot(DEFAULT_DX, DEFAULT_DY, DEFAULT_DZ)
const DEFAULT_YAW = Math.atan2(DEFAULT_DX, DEFAULT_DZ) * RAD2DEG
const DEFAULT_PITCH =
  Math.asin(Math.max(-0.999, Math.min(0.999, DEFAULT_DY / DEFAULT_DISTANCE))) * RAD2DEG

// Player-lane camera presets (spherical around target):
// - Top lane (-1):    -0.55m zoom, -5° yaw, panX = -1.40 -> pos [4.48, 2.47, 5.79]
//                     (cleanly INSIDE Shrine Torii pillars, fairy lights, TrafficLight STOP/ped box & StreetLamps!)
// - Middle lane (0):  Exact default camera settings (pos [6.29, 2.56, 5.60], target [-0.50, 1.00, -0.10])
// - Bottom lane (+1): +0.55m zoom, +5° yaw (pos [7.21, 2.66, 5.30], cleanly OUTSIDE all pillars!)
const LANE_CAMERA_PRESETS = {
  [-1]: {
    distance: Number((DEFAULT_DISTANCE - 0.55).toFixed(2)),
    yaw: Number((DEFAULT_YAW - 5.0).toFixed(1)),
    pitch: DEFAULT_PITCH,
    tx: -1.4,
    ty: DEFAULT_CAMERA_TARGET[1],
    tz: DEFAULT_CAMERA_TARGET[2],
    fov: DEFAULT_CAMERA_FOV,
  },
  0: {
    distance: DEFAULT_DISTANCE,
    yaw: DEFAULT_YAW,
    pitch: DEFAULT_PITCH,
    tx: DEFAULT_CAMERA_TARGET[0],
    ty: DEFAULT_CAMERA_TARGET[1],
    tz: DEFAULT_CAMERA_TARGET[2],
    fov: DEFAULT_CAMERA_FOV,
  },
  1: {
    distance: Number((DEFAULT_DISTANCE + 0.55).toFixed(2)),
    yaw: Number((DEFAULT_YAW + 5.0).toFixed(1)),
    pitch: DEFAULT_PITCH,
    tx: DEFAULT_CAMERA_TARGET[0],
    ty: DEFAULT_CAMERA_TARGET[1],
    tz: DEFAULT_CAMERA_TARGET[2],
    fov: DEFAULT_CAMERA_FOV,
  },
}

const CAMERA_CHANNELS = ['distance', 'yaw', 'pitch', 'tx', 'ty', 'tz', 'fov']

function wrapAngleDeg(deg) {
  let a = (((deg + 180) % 360) + 360) % 360 - 180
  if (a === -180) a = 180
  return a
}

function getLaneCameraPreset(laneIndex, viewportProfile = null) {
  const presets = viewportProfile?.lanePresets || LANE_CAMERA_PRESETS
  if (laneIndex <= -1) return presets[-1]
  if (laneIndex >= 1) return presets[1]
  return presets[0]
}

function readLiveCameraSpherical(camera, controls) {
  const tx = controls ? controls.target.x : DEFAULT_CAMERA_TARGET[0]
  const ty = controls ? controls.target.y : DEFAULT_CAMERA_TARGET[1]
  const tz = controls ? controls.target.z : DEFAULT_CAMERA_TARGET[2]
  const dx = camera.position.x - tx
  const dy = camera.position.y - ty
  const dz = camera.position.z - tz
  const distance = Math.max(0.5, Math.hypot(dx, dy, dz))
  const pitch = Math.asin(Math.max(-0.999, Math.min(0.999, dy / distance))) * RAD2DEG
  const yaw = Math.atan2(dx, dz) * RAD2DEG
  return {
    distance,
    yaw,
    pitch,
    tx,
    ty,
    tz,
    fov: camera.fov || DEFAULT_CAMERA_FOV,
  }
}

function sphericalToCartesian(pose) {
  const p = pose.pitch * DEG2RAD
  const y = pose.yaw * DEG2RAD
  const horiz = pose.distance * Math.cos(p)
  return [
    pose.tx + horiz * Math.sin(y),
    pose.ty + pose.distance * Math.sin(p),
    pose.tz + horiz * Math.cos(y),
  ]
}

function clampHermiteTangent(vel, delta, duration) {
  const m = vel * duration
  const absDelta = Math.abs(delta)
  if (absDelta < 1e-4) {
    return Math.max(-0.15, Math.min(0.15, m * 0.25))
  }
  const sameDir = m * delta >= 0
  // Same-direction clamp (<= 2.2 * |delta|) guarantees strictly monotonic ease with zero overshoot;
  // Reversal clamp (<= 0.35 * |delta|) gives silky inertial turn-around on rapid mid-flight reversals.
  const maxMag = absDelta * (sameDir ? 2.2 : 0.35)
  return Math.max(-maxMag, Math.min(maxMag, m))
}

function evalEaseChannel(p0, p1, m0, u, duration, useQuintic) {
  const delta = p1 - p0
  if (useQuintic) {
    // C² quintic smootherstep (zero velocity & acceleration at both endpoints)
    const u2 = u * u
    const u3 = u2 * u
    const s = u3 * (u * (6 * u - 15) + 10)
    const ds = 30 * u2 * (1 - u) * (1 - u)
    return {
      val: p0 + delta * s,
      vel: (delta * ds) / duration,
    }
  }
  // C¹ cubic Hermite preserving live momentum during interrupted mid-flight transitions
  const u2 = u * u
  const u3 = u2 * u
  const h00 = 2 * u3 - 3 * u2 + 1
  const h10 = u3 - 2 * u2 + u
  const h01 = -2 * u3 + 3 * u2
  const dh00 = 6 * u2 - 6 * u
  const dh10 = 3 * u2 - 4 * u + 1
  const dh01 = -6 * u2 + 6 * u
  return {
    val: h00 * p0 + h10 * m0 + h01 * p1,
    vel: (dh00 * p0 + dh10 * m0 + dh01 * p1) / duration,
  }
}

function zeroVelocities() {
  return { distance: 0, yaw: 0, pitch: 0, tx: 0, ty: 0, tz: 0, fov: 0 }
}

function CameraRig({
  cameraState,
  syncCameraUi = false,
  onOrbitSync,
  orbitEnabled = true,
  laneCameraEnabled = true,
  targetLaneIndex = 0,
  hitSeq = 0,
  roadProfileRef = null,
  santaPhysicsRef = null,
  introDirectorRef = null,
  liveTelemetryRef = null,
  viewportProfile = null,
  lowEndMode = false,
  initialTarget = DEFAULT_CAMERA_TARGET,
  cartZ = 0.6,
  playing = true,
  timeScale = 1,
  cartSpeed = 6.0,
}) {
  const getThree = useThree((s) => s.get)
  const controlsRef = useRef(null)
  const applyingFromRigRef = useRef(false)
  const pointerDownRef = useRef(false)
  const userDraggingRef = useRef(false)
  const lastAppliedUiRevRef = useRef(cameraState?.uiRevision ?? 0)
  const lastAppliedResetRevRef = useRef(cameraState?.resetRevision ?? 0)
  const lastTargetLaneRef = useRef(null)
  const lastLaneCamEnabledRef = useRef(laneCameraEnabled)
  const lastViewportKeyRef = useRef(
    viewportProfile ? `${viewportProfile.layoutMode}:${viewportProfile.aspect.toFixed(2)}` : 'desktop',
  )

  const initialPreset = getLaneCameraPreset(0, viewportProfile)
  const tweenRef = useRef({
    active: false,
    useQuintic: true,
    elapsed: 0,
    duration: 0.78,
    syncAccum: 0,
    start: { ...initialPreset },
    target: { ...initialPreset },
    tangent: zeroVelocities(),
    cur: { ...initialPreset },
    vel: zeroVelocities(),
  })

  // Smooth temporary framing lift/pull-back during railway crossings (prevents passing steam train
  // & near-side signal post from clipping the camera lens) and high Santa double jumps!
  const cineRef = useRef({
    dist: 0,
    pitch: 0,
    ty: 0,
    wasActive: false,
    posed: { ...initialPreset },
  })
  const shakeRef = useRef({
    timer: 0,
    lastHitSeq: hitSeq,
    wasActive: false,
  })
  const wasIntroCamRef = useRef(false)

  useEffect(() => {
    if (hitSeq <= shakeRef.current.lastHitSeq) {
      shakeRef.current.lastHitSeq = hitSeq
      return
    }
    shakeRef.current.lastHitSeq = hitSeq
    shakeRef.current.timer = 0.24
  }, [hitSeq])

  const applyPoseToCamera = useCallback(
    (pose) => {
      const { camera } = getThree()
      const controls = controlsRef.current
      const [px, py, pz] = sphericalToCartesian(pose)

      applyingFromRigRef.current = true
      camera.position.set(px, py, pz)
      if (Math.abs(camera.fov - pose.fov) > 1e-3) {
        camera.fov = pose.fov
        camera.updateProjectionMatrix()
      }
      if (controls) {
        // Temporarily disable damping during update so residual mouse-orbit momentum cannot fight the ease
        const prevDamping = controls.enableDamping
        controls.enableDamping = false
        controls.target.set(pose.tx, pose.ty, pose.tz)
        controls.update()
        controls.enableDamping = prevDamping
      } else {
        camera.lookAt(pose.tx, pose.ty, pose.tz)
      }
      applyingFromRigRef.current = false
      return [px, py, pz]
    },
    [getThree],
  )

  const beginEaseToPreset = useCallback(
    (preset, speedFactor = 1.0) => {
      const { camera } = getThree()
      const controls = controlsRef.current
      const tw = tweenRef.current

      const live =
        tw.active || cineRef.current.wasActive
          ? { ...tw.cur }
          : readLiveCameraSpherical(camera, controls)
      const liveVel = tw.active ? { ...tw.vel } : zeroVelocities()

      // Shortest angular arc for yaw so even 180° wraps ease smoothly
      const yawDelta = wrapAngleDeg(preset.yaw - live.yaw)
      const target = {
        ...preset,
        yaw: live.yaw + yawDelta,
      }

      const spanNorm = Math.max(
        Math.abs(target.distance - live.distance) / 1.0,
        Math.abs(yawDelta) / 10.0,
        Math.abs(target.pitch - live.pitch) / 10.0,
        Math.hypot(target.tx - live.tx, target.ty - live.ty, target.tz - live.tz) / 1.0,
        Math.abs(target.fov - live.fov) / 10.0,
      )

      const maxVel = Math.max(
        Math.abs(liveVel.distance),
        Math.abs(liveVel.yaw) / 10.0,
        Math.abs(liveVel.pitch) / 10.0,
        Math.abs(liveVel.tx),
        Math.abs(liveVel.ty),
        Math.abs(liveVel.tz),
        Math.abs(liveVel.fov) / 10.0,
      )

      // Already settled at the exact destination
      if (spanNorm < 1e-4 && maxVel < 1e-3) {
        tw.active = false
        tw.cur = { ...preset }
        tw.vel = zeroVelocities()
        const pos = applyPoseToCamera(preset)
        if (syncCameraUi && onOrbitSync) {
          onOrbitSync(pos, [preset.tx, preset.ty, preset.tz], preset.fov)
        }
        return
      }

      // Consistent crisp duration across 1-lane (~0.56s), 2-lane (~0.72s), and far Reset (~1.1s) transitions
      const baseDuration = Math.max(0.42, Math.min(1.12, 0.44 + 0.19 * spanNorm))
      const duration = Math.max(0.38, baseDuration / speedFactor)

      const useQuintic = !tw.active || maxVel < 1e-3
      const tangent = zeroVelocities()
      if (!useQuintic) {
        for (let i = 0; i < CAMERA_CHANNELS.length; i += 1) {
          const ch = CAMERA_CHANNELS[i]
          tangent[ch] = clampHermiteTangent(liveVel[ch], target[ch] - live[ch], duration)
        }
      }

      tw.active = true
      tw.useQuintic = useQuintic
      tw.elapsed = 0
      tw.duration = duration
      tw.syncAccum = 0
      tw.start = live
      tw.target = target
      tw.tangent = tangent
      tw.cur = { ...live }
      tw.vel = liveVel
    },
    [applyPoseToCamera, getThree, onOrbitSync, syncCameraUi],
  )

  // Immediately sync live camera sliders once when the user opens the Camera Adjust panel
  useEffect(() => {
    if (!syncCameraUi || !onOrbitSync) return
    const { camera } = getThree()
    const controls = controlsRef.current
    const p = camera.position
    const t = controls ? controls.target : { x: DEFAULT_CAMERA_TARGET[0], y: DEFAULT_CAMERA_TARGET[1], z: DEFAULT_CAMERA_TARGET[2] }
    onOrbitSync([p.x, p.y, p.z], [t.x, t.y, t.z], camera.fov)
  }, [syncCameraUi, getThree, onOrbitSync])

  // Keep camera far clip plane tightened on Low-End Mode so distant tiles cull cleanly in night fog
  useEffect(() => {
    const { camera } = getThree()
    const targetFar = lowEndMode ? 84 : 180
    if (Math.abs(camera.far - targetFar) > 0.5) {
      camera.far = targetFar
      camera.updateProjectionMatrix()
    }
  }, [lowEndMode, getThree])

  // Trigger smooth ease whenever the active lane or mobile/desktop viewport aspect changes!
  useEffect(() => {
    const vpKey = viewportProfile
      ? `${viewportProfile.layoutMode}:${viewportProfile.aspect.toFixed(2)}`
      : 'desktop'
    const viewportChanged = vpKey !== lastViewportKeyRef.current
    const laneChanged = targetLaneIndex !== lastTargetLaneRef.current
    const reEnabled = laneCameraEnabled && !lastLaneCamEnabledRef.current
    lastTargetLaneRef.current = targetLaneIndex
    lastLaneCamEnabledRef.current = laneCameraEnabled
    lastViewportKeyRef.current = vpKey

    if (!laneCameraEnabled && !viewportChanged) {
      tweenRef.current.active = false
      tweenRef.current.vel = zeroVelocities()
      return
    }
    if (!laneChanged && !reEnabled && !viewportChanged) return
    if (userDraggingRef.current) return

    // Skip overriding while Yuki Cafe Menu / Heist Intro camera owns the view
    if (introDirectorRef?.current?.camera?.active) return

    const targetPreset = getLaneCameraPreset(targetLaneIndex, viewportProfile)
    if (viewportChanged && !laneChanged) {
      // Snap cleanly on phone rotation / window resize so players never fight a sluggish camera drift
      tweenRef.current.active = false
      tweenRef.current.vel = zeroVelocities()
      tweenRef.current.cur = { ...targetPreset }
      const pos = applyPoseToCamera(targetPreset)
      if (syncCameraUi && onOrbitSync) {
        onOrbitSync(pos, [targetPreset.tx, targetPreset.ty, targetPreset.tz], targetPreset.fov)
      }
      return
    }

    const liveSpd = liveTelemetryRef?.current ? liveTelemetryRef.current.cartSpeed : cartSpeed
    const speedFactor = Math.max(0.95, Math.min(1.2, Math.sqrt(Math.max(1.0, liveSpd) / 6.2)))
    beginEaseToPreset(targetPreset, speedFactor)
  }, [
    targetLaneIndex,
    laneCameraEnabled,
    viewportProfile,
    cartSpeed,
    liveTelemetryRef,
    introDirectorRef,
    beginEaseToPreset,
    applyPoseToCamera,
    syncCameraUi,
    onOrbitSync,
  ])

  // Apply manual Camera Adjust UI slider edits directly without permanently disabling lane tracking
  useEffect(() => {
    if (!cameraState) return
    const uiRev = cameraState.uiRevision ?? 0
    if (uiRev === lastAppliedUiRevRef.current) return
    lastAppliedUiRevRef.current = uiRev

    const tw = tweenRef.current
    tw.active = false
    tw.vel = zeroVelocities()
    const cine = cineRef.current
    cine.dist = 0
    cine.pitch = 0
    cine.ty = 0
    cine.wasActive = false

    const { camera } = getThree()
    applyingFromRigRef.current = true
    const [px, py, pz] = cameraState.position
    const [tx, ty, tz] = cameraState.target
    camera.position.set(px, py, pz)
    if (camera.fov !== cameraState.fov) {
      camera.fov = cameraState.fov
      camera.updateProjectionMatrix()
    }
    if (controlsRef.current) {
      const prevDamping = controlsRef.current.enableDamping
      controlsRef.current.enableDamping = false
      controlsRef.current.target.set(tx, ty, tz)
      controlsRef.current.update()
      controlsRef.current.enableDamping = prevDamping
    } else {
      camera.lookAt(tx, ty, tz)
    }
    tw.cur = readLiveCameraSpherical(camera, controlsRef.current)
    applyingFromRigRef.current = false
  }, [getThree, cameraState])

  // Clicking Reset in Camera Adjust smoothly eases back to the live lane preset
  useEffect(() => {
    if (!cameraState) return
    const resetRev = cameraState.resetRevision ?? 0
    if (resetRev === lastAppliedResetRevRef.current) return
    lastAppliedResetRevRef.current = resetRev

    userDraggingRef.current = false
    pointerDownRef.current = false
    beginEaseToPreset(getLaneCameraPreset(targetLaneIndex, viewportProfile), 1.0)
  }, [cameraState, targetLaneIndex, viewportProfile, beginEaseToPreset])

  useFrame((_, rawDelta) => {
    const tw = tweenRef.current
    const cine = cineRef.current
    if (userDraggingRef.current) return

    // Subway-Surfers Yuki Cafe Establishing / Heist Intro Camera override (zero-pop handoff at t = 3.70s!)
    const introCam = introDirectorRef?.current?.camera
    if (introCam && introCam.active) {
      shakeRef.current.timer = 0
      shakeRef.current.wasActive = false
      const { camera } = getThree()
      const controls = controlsRef.current
      applyingFromRigRef.current = true
      camera.position.set(introCam.pos[0], introCam.pos[1], introCam.pos[2])
      if (Math.abs(camera.fov - introCam.fov) > 1e-3) {
        camera.fov = introCam.fov
        camera.updateProjectionMatrix()
      }
      if (controls) {
        const prevDamping = controls.enableDamping
        controls.enableDamping = false
        controls.target.set(introCam.target[0], introCam.target[1], introCam.target[2])
        controls.update()
        controls.enableDamping = prevDamping
      } else {
        camera.lookAt(introCam.target[0], introCam.target[1], introCam.target[2])
      }
      applyingFromRigRef.current = false
      wasIntroCamRef.current = true
      return
    }

    // Smooth single-frame sync right as Intro hands off to Play Camera (zero snap!)
    // Always ease cleanly to the active gameplay camera even if Dynamic Lane Camera is OFF!
    if (wasIntroCamRef.current) {
      wasIntroCamRef.current = false
      const { camera } = getThree()
      const controls = controlsRef.current
      tw.active = false
      tw.vel = zeroVelocities()
      tw.cur = readLiveCameraSpherical(camera, controls)
      cine.dist = 0
      cine.pitch = 0
      cine.ty = 0
      cine.wasActive = false
      beginEaseToPreset(
        getLaneCameraPreset(laneCameraEnabled ? targetLaneIndex : 0, viewportProfile),
        1.2,
      )
    }

    const dt = Math.min(rawDelta, 0.05) * (playing ? Math.max(0.6, Math.min(1.8, timeScale)) : 1.0)

    // 1. Evaluate temporary cinematic crossing & double-jump framing offset (always returns to exact 0!)
    //    Scaled gently on narrow portrait screens so cam.x stays cleanly inside the near-side tree corridor!
    let targetCineDist = 0
    let targetCinePitch = 0
    let targetCineTy = 0
    const cineScale = viewportProfile?.isPortrait ? 0.38 : viewportProfile?.isCompactLandscape ? 0.55 : 1.0

    if (laneCameraEnabled) {
      const crossings = roadProfileRef?.current?.crossings
      if (crossings) {
        for (let ci = 0; ci < crossings.length; ci += 1) {
          const c = crossings[ci]
          const relZ = c.z - cartZ
          if (relZ > -9.0 && relZ < 12.5) {
            // Subtle cinematic lift/pull-back so the sleek ~2.0m train & ~2.9m hurdle jump stay crisp & framed
            const rampIn = Math.max(0, Math.min(1, (12.5 - relZ) / 3.8))
            const rampOut = Math.max(0, Math.min(1, (relZ + 9.0) / 3.2))
            const env = rampIn * rampIn * (3 - 2 * rampIn) * (rampOut * rampOut * (3 - 2 * rampOut))
            if (c.closed) {
              targetCineDist = Math.max(targetCineDist, 2.05 * cineScale * env)
              targetCinePitch = Math.max(targetCinePitch, 8.2 * cineScale * env)
              targetCineTy = Math.max(targetCineTy, 0.48 * env)
            } else {
              targetCineDist = Math.max(targetCineDist, 0.75 * cineScale * env)
              targetCinePitch = Math.max(targetCinePitch, 3.0 * cineScale * env)
              targetCineTy = Math.max(targetCineTy, 0.12 * env)
            }
          }
        }
      }

      const canals = roadProfileRef?.current?.canals
      if (canals) {
        for (let ci = 0; ci < canals.length; ci += 1) {
          const cn = canals[ci]
          const relZ = cn.z - cartZ
          if (relZ > -11.0 && relZ < 14.0) {
            const rampIn = Math.max(0, Math.min(1, (14.0 - relZ) / 4.2))
            const rampOut = Math.max(0, Math.min(1, (relZ + 11.0) / 3.8))
            const env = rampIn * rampIn * (3 - 2 * rampIn) * (rampOut * rampOut * (3 - 2 * rampOut))
            targetCineDist = Math.max(targetCineDist, 1.75 * cineScale * env)
            targetCinePitch = Math.max(targetCinePitch, 6.5 * cineScale * env)
            targetCineTy = Math.max(targetCineTy, 0.3 * env)
          }
        }
      }

      const santaJumpY = santaPhysicsRef?.current?.jumpY || 0
      if (santaJumpY > 1.75) {
        const jNorm = Math.min(1, (santaJumpY - 1.75) / 2.0)
        targetCineDist = Math.max(targetCineDist, 0.85 * cineScale * jNorm)
        targetCinePitch = Math.max(targetCinePitch, 2.5 * cineScale * jNorm)
        targetCineTy = Math.max(targetCineTy, 0.5 * jNorm)
      }
    }

    const cineRate =
      targetCineDist > cine.dist || targetCineTy > cine.ty ? 6.5 : 3.6
    const cineStep = Math.min(1, Math.min(rawDelta, 0.05) * cineRate)
    cine.dist += (targetCineDist - cine.dist) * cineStep
    cine.pitch += (targetCinePitch - cine.pitch) * cineStep
    cine.ty += (targetCineTy - cine.ty) * cineStep
    if (
      targetCineDist === 0 &&
      targetCinePitch === 0 &&
      targetCineTy === 0 &&
      Math.abs(cine.dist) < 0.004 &&
      Math.abs(cine.pitch) < 0.02 &&
      Math.abs(cine.ty) < 0.004
    ) {
      cine.dist = 0
      cine.pitch = 0
      cine.ty = 0
    }
    const cineActive = cine.dist > 0 || cine.pitch > 0 || cine.ty > 0

    // 1b. Brief damped micro-shake on impact (always settles cleanly to exact 0!)
    const sh = shakeRef.current
    let shakeX = 0
    let shakeY = 0
    if (sh.timer > 0) {
      sh.timer = Math.max(0, sh.timer - Math.min(rawDelta, 0.05))
      const uSh = sh.timer / 0.24
      const amp = uSh * uSh * 0.14
      shakeX = Math.sin(uSh * 34.0) * amp
      shakeY = Math.cos(uSh * 46.0) * amp * 0.75
    }
    const shakeActive = sh.timer > 0

    // 2. Step primary lane-camera tween if active
    let finishedTween = false
    if (tw.active) {
      tw.elapsed += dt
      const u = Math.min(1, tw.elapsed / tw.duration)

      for (let i = 0; i < CAMERA_CHANNELS.length; i += 1) {
        const ch = CAMERA_CHANNELS[i]
        const res = evalEaseChannel(
          tw.start[ch],
          tw.target[ch],
          tw.tangent[ch],
          u,
          tw.duration,
          tw.useQuintic,
        )
        tw.cur[ch] = res.val
        tw.vel[ch] = res.vel
      }

      if (u >= 1) {
        tw.cur = { ...tw.target, yaw: wrapAngleDeg(tw.target.yaw) }
        tw.vel = zeroVelocities()
        tw.active = false
        finishedTween = true
      }
    }

    if (!tw.active && !finishedTween && !cineActive && !cine.wasActive && !shakeActive && !sh.wasActive) {
      return
    }

    cine.wasActive = cineActive
    sh.wasActive = shakeActive

    const posed = cine.posed
    posed.distance = tw.cur.distance + cine.dist
    posed.yaw = tw.cur.yaw
    posed.pitch = Math.min(72, tw.cur.pitch + cine.pitch)
    posed.tx = tw.cur.tx + shakeX
    posed.ty = tw.cur.ty + cine.ty + shakeY
    posed.tz = tw.cur.tz
    posed.fov = tw.cur.fov

    const pos = applyPoseToCamera(posed)

    // Sync Camera Adjust UI readout ONLY when the Camera folder is open!
    // Prevents 12Hz full root `<App />` React re-renders during gameplay!
    if (syncCameraUi && onOrbitSync) {
      if (finishedTween && !cineActive) {
        onOrbitSync(pos, [posed.tx, posed.ty, posed.tz], posed.fov)
        return
      }
      tw.syncAccum += rawDelta
      if (tw.syncAccum >= 0.08 || !cineActive) {
        tw.syncAccum = 0
        onOrbitSync(pos, [posed.tx, posed.ty, posed.tz], posed.fov)
      }
    }
  })

  // Simple focus clicks on the canvas do NOT interrupt or disable lane camera easing;
  // only an actual mouse drag or wheel zoom yields control while the gesture is active.
  const handleOrbitStart = useCallback(() => {
    if (applyingFromRigRef.current) return
    pointerDownRef.current = true
  }, [])

  const handleOrbitChange = useCallback(() => {
    if (applyingFromRigRef.current || !pointerDownRef.current) return
    userDraggingRef.current = true
    const tw = tweenRef.current
    tw.active = false
    tw.vel = zeroVelocities()
  }, [])

  const handleOrbitEnd = useCallback(() => {
    const wasDragging = userDraggingRef.current
    pointerDownRef.current = false
    userDraggingRef.current = false
    if (applyingFromRigRef.current || !wasDragging || !onOrbitSync || !controlsRef.current) return
    const { camera } = getThree()
    const p = camera.position
    const t = controlsRef.current.target
    tweenRef.current.cur = readLiveCameraSpherical(camera, controlsRef.current)
    cineRef.current.dist = 0
    cineRef.current.pitch = 0
    cineRef.current.ty = 0
    cineRef.current.wasActive = false
    onOrbitSync([p.x, p.y, p.z], [t.x, t.y, t.z], camera.fov)
  }, [getThree, onOrbitSync])

  // Ensure Frame-0 camera immediately faces Yuki Cafe on initial menu mount (zero snap!)
  useLayoutEffect(() => {
    const introCam = introDirectorRef?.current?.camera
    if (!introCam || !introCam.active) return
    const { camera } = getThree()
    const controls = controlsRef.current
    applyingFromRigRef.current = true
    camera.position.set(introCam.pos[0], introCam.pos[1], introCam.pos[2])
    if (Math.abs(camera.fov - introCam.fov) > 1e-3) {
      camera.fov = introCam.fov
      camera.updateProjectionMatrix()
    }
    if (controls) {
      const prevDamping = controls.enableDamping
      controls.enableDamping = false
      controls.target.set(introCam.target[0], introCam.target[1], introCam.target[2])
      controls.update()
      controls.enableDamping = prevDamping
    } else {
      camera.lookAt(introCam.target[0], introCam.target[1], introCam.target[2])
    }
    applyingFromRigRef.current = false
    wasIntroCamRef.current = true
  }, [getThree, introDirectorRef])

  const [fixedInitialTarget] = useState(() => [...initialTarget])

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enabled={orbitEnabled}
      target={fixedInitialTarget}
      minDistance={2.2}
      maxDistance={35}
      maxPolarAngle={Math.PI / 2 - 0.03}
      enableDamping
      dampingFactor={0.08}
      onStart={handleOrbitStart}
      onChange={handleOrbitChange}
      onEnd={handleOrbitEnd}
    />
  )
}

const GROUND_SHADOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`

const GROUND_SHADOW_FRAG = /* glsl */ `
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec2 d = ( vUv - 0.5 ) * 2.0;
  float r = length( d );
  float alpha = pow( clamp( 1.0 - r, 0.0, 1.0 ), 1.85 ) * uOpacity;
  if ( alpha < 0.004 ) discard;
  gl_FragColor = vec4( 0.02, 0.035, 0.085, alpha );
}
`

/**
 * Crisp, zero-artifact soft radial toon drop shadows pinned cleanly beneath
 * Reindeer, Sleigh, and Santa (replacing Drei's full-scene `<ContactShadows>`,
 * which otherwise stamped opaque silhouettes of transparent light cones, ground
 * pools, headlight beams, and snowfall onto the road as dark streaks/boxes!).
 * Follows flat roads & downhill Shrine slopes flush and softens smoothly on jump.
 */
function CharacterGroundShadows({
  mode = 'chase',
  roadProfileRef = null,
  lanePhysicsRef = null,
  santaPhysicsRef = null,
  introDirectorRef = null,
  cartZ = 0.6,
}) {
  const { geo, reindeerMat, sleighMat, santaMat, grinchMat } = useMemo(() => {
    const g = new THREE.PlaneGeometry(2, 2, 1, 1)
    g.rotateX(-Math.PI / 2)

    const makeMat = (baseOpacity) =>
      new THREE.ShaderMaterial({
        uniforms: { uOpacity: { value: baseOpacity } },
        vertexShader: GROUND_SHADOW_VERT,
        fragmentShader: GROUND_SHADOW_FRAG,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })

    return {
      geo: g,
      reindeerMat: makeMat(0.46),
      sleighMat: makeMat(0.5),
      santaMat: makeMat(0.48),
      grinchMat: makeMat(0.42),
    }
  }, [])

  useEffect(() => {
    return () => {
      geo.dispose()
      reindeerMat.dispose()
      sleighMat.dispose()
      santaMat.dispose()
      grinchMat.dispose()
    }
  }, [geo, reindeerMat, sleighMat, santaMat, grinchMat])

  const reindeerRef = useRef(null)
  const sleighRef = useRef(null)
  const santaRef = useRef(null)
  const grinchRef = useRef(null)
  const sampleRef = useRef({ y: 0, slope: 0, biomeId: 'city' })

  const showSleigh = mode === 'chase' || mode === 'sleigh'
  const showSanta = mode === 'chase' || mode === 'santa'

  useFrame(() => {
    const prof = roadProfileRef?.current
    const sm = sampleRef.current
    const canals = prof?.canals
    const introDir = introDirectorRef?.current
    const introActive = Boolean(introDir && introDir.mode !== 'inactive')

    const overCanal = (zPos) => {
      if (!canals || canals.length === 0) return false
      for (let i = 0; i < canals.length; i += 1) {
        if (Math.abs(zPos - canals[i].z) < CANAL_HALF_WIDTH - 0.14) {
          return true
        }
      }
      return false
    }

    if (showSleigh) {
      const lp = lanePhysicsRef?.current
      const cx = lp ? lp.x : 0
      const cz = lp && introActive ? lp.z : cartZ
      const jumpY = lp ? Math.max(0, lp.jumpY || 0) : 0
      const jumpFade = Math.max(0.14, 1.0 - jumpY * 0.24)
      const jumpShrink = Math.max(0.58, 1.0 - jumpY * 0.11)

      if (reindeerRef.current) {
        const rz = cz + 2.05
        const rSample = prof ? sampleRoadProfile(prof, rz, sm) : { y: 0, slope: 0 }
        const hideOverWater = overCanal(rz)
        reindeerRef.current.position.set(cx, rSample.y + 0.016, rz)
        reindeerRef.current.rotation.set(Math.atan(-rSample.slope), 0, 0)
        reindeerRef.current.scale.set(0.95 * jumpShrink, 1, 1.48 * jumpShrink)
        reindeerRef.current.material.uniforms.uOpacity.value = hideOverWater ? 0 : 0.44 * jumpFade
      }
      if (sleighRef.current) {
        const sz = cz - 0.45
        const sSample = prof ? sampleRoadProfile(prof, sz, sm) : { y: 0, slope: 0 }
        const hideOverWater = overCanal(sz)
        sleighRef.current.position.set(cx, sSample.y + 0.016, sz)
        sleighRef.current.rotation.set(Math.atan(-sSample.slope), 0, 0)
        sleighRef.current.scale.set(0.92 * jumpShrink, 1, 1.52 * jumpShrink)
        sleighRef.current.material.uniforms.uOpacity.value = hideOverWater ? 0 : 0.48 * jumpFade
      }
    }

    if (showSanta && santaRef.current) {
      const sp = santaPhysicsRef?.current
      const introSa = introActive ? introDir.santa : null
      const sx = introSa?.override ? introSa.x : mode === 'santa' ? (sp ? sp.x : 0) : sp ? sp.x : -0.05
      const sz = introSa?.override ? introSa.z : mode === 'santa' ? 0 : sp ? sp.z : cartZ - 5.5
      const baseFloorY = introSa?.override ? introSa.y : 0
      const supportY = sp && sp.onBoat ? sp.supportY || 0 : 0
      const sJumpRel = introSa?.override ? 0 : sp ? Math.max(0, (sp.jumpY || 0) - supportY) : 0
      const sFade = Math.max(0.12, 1.0 - sJumpRel * 0.22)
      const sShrink = Math.max(0.5, 1.0 - sJumpRel * 0.12)
      const hideOverWater = introSa?.override ? false : sp ? Boolean(sp.overWater) : overCanal(sz)
      const saSample = prof ? sampleRoadProfile(prof, sz, sm) : { y: 0, slope: 0 }
      santaRef.current.position.set(sx, saSample.y + baseFloorY + supportY + 0.018, sz)
      santaRef.current.rotation.set(sp?.onBoat || introSa?.override ? 0 : Math.atan(-saSample.slope), 0, 0)
      santaRef.current.scale.set(0.58 * sShrink, 1, 0.58 * sShrink)
      santaRef.current.material.uniforms.uOpacity.value = hideOverWater ? 0 : 0.48 * sFade
    }

    if (grinchRef.current) {
      const introG = introActive ? introDir.grinch : null
      const showGrinchShadow = Boolean(mode === 'chase' && introG && introG.override && !introG.mountedOnSeat)
      grinchRef.current.visible = showGrinchShadow
      if (showGrinchShadow) {
        const floorY = Math.abs(introG.x) > 4.85 ? 0.14 : 0.0
        const airH = Math.max(0, introG.y - floorY)
        const gFade = Math.max(0.12, 1.0 - airH * 0.65)
        const gShrink = Math.max(0.55, 1.0 - airH * 0.28)
        grinchRef.current.position.set(introG.x, floorY + 0.018, introG.z)
        grinchRef.current.rotation.set(0, 0, 0)
        grinchRef.current.scale.set(0.48 * gShrink, 1, 0.48 * gShrink)
        grinchRef.current.material.uniforms.uOpacity.value = 0.42 * gFade
      }
    }
  })

  return (
    <group name="Character_Ground_Shadows">
      {showSleigh && (
        <>
          <mesh ref={reindeerRef} geometry={geo} material={reindeerMat} renderOrder={1} />
          <mesh ref={sleighRef} geometry={geo} material={sleighMat} renderOrder={1} />
        </>
      )}
      {showSanta && <mesh ref={santaRef} geometry={geo} material={santaMat} renderOrder={1} />}
      <mesh
        ref={(el) => {
          grinchRef.current = el
          if (el && !el.userData.rrInit) {
            el.userData.rrInit = true
            el.visible = false
          }
        }}
        geometry={geo}
        material={grinchMat}
        renderOrder={1}
      />
    </group>
  )
}

function SharedLocalPointLight() {
  const lightRef = useRef(null)
  useFrame(() => {
    const lt = lightRef.current
    if (!lt) return
    const best = getDominantLocalLight()
    if (best) {
      lt.position.set(best.x, best.y, best.z)
      lt.color.setHex(best.color)
      lt.intensity = best.intensity
      lt.distance = best.distance
    } else if (lt.intensity !== 0) {
      lt.intensity = 0
    }
  })
  return <pointLight ref={lightRef} color="#ffaa3d" intensity={0} distance={20} decay={2} />
}

function ShadowMapToggleSync({ enabled, santaPhysicsRef = null, viewportProfile = null, lowEndMode = false }) {
  const getThree = useThree((s) => s.get)
  const prevRef = useRef(null)
  const metaRef = useRef({ santaPhysicsRef, viewportProfile, lowEndMode })
  useEffect(() => {
    metaRef.current = { santaPhysicsRef, viewportProfile, lowEndMode }
  }, [santaPhysicsRef, viewportProfile, lowEndMode])

  useEffect(() => {
    const { gl, scene } = getThree()
    const want = Boolean(enabled)
    gl.shadowMap.enabled = want
    gl.shadowMap.autoUpdate = want
    if (want) {
      gl.shadowMap.needsUpdate = true
    }
    // Only recompile toon shaders when the user explicitly flips Sun Shadow ON/OFF after mount!
    if (prevRef.current !== null && prevRef.current !== want) {
      scene.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return
        if (Array.isArray(obj.material)) {
          for (let i = 0; i < obj.material.length; i += 1) {
            if (obj.material[i]) obj.material[i].needsUpdate = true
          }
        } else {
          obj.material.needsUpdate = true
        }
      })
    }
    prevRef.current = want
  }, [enabled, getThree])

  useEffect(() => {
    if (!import.meta.env.DEV) return undefined
    const getter = () => {
      const { gl, camera } = getThree()
      const meta = metaRef.current
      const sp = meta.santaPhysicsRef?.current
      return {
        calls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        programs: gl.info.programs?.length || 0,
        geometries: gl.info.memory.geometries,
        textures: gl.info.memory.textures,
        dpr: gl.getPixelRatio(),
        shadowMapEnabled: gl.shadowMap.enabled,
        lowEndMode: Boolean(meta.lowEndMode),
        layoutMode: meta.viewportProfile?.layoutMode || 'desktop',
        cameraPos: [
          Number(camera.position.x.toFixed(2)),
          Number(camera.position.y.toFixed(2)),
          Number(camera.position.z.toFixed(2)),
        ],
        cameraFov: Number(camera.fov.toFixed(1)),
        cameraFar: Number(camera.far.toFixed(0)),
        santaLane: sp ? sp.laneIndex : 0,
        santaJumpCount: sp ? sp.jumpCount : 0,
        santaJumpY: sp ? Number(sp.jumpY.toFixed(2)) : 0,
      }
    }
    window.__RR_STATS__ = getter
    return () => {
      if (window.__RR_STATS__ === getter) delete window.__RR_STATS__
    }
  }, [getThree])

  return null
}

function SpatialAmbienceSync({ roadProfileRef, cartZ }) {
  useFrame(() => {
    const prof = roadProfileRef?.current
    if (!prof) return
    let riverProx = 0
    const canals = prof.canals
    if (canals && canals.length > 0) {
      for (let i = 0; i < canals.length; i += 1) {
        const dist = Math.abs(canals[i].z - (cartZ - 2.0))
        if (dist < 30) {
          const p = 1.0 - THREE.MathUtils.smoothstep(dist, 4, 30)
          if (p > riverProx) riverProx = p
        }
      }
    }
    soundEngine.updateSpatialAmbience({
      shrinePresence: prof.shrinePresence || 0,
      riverProximity: riverProx,
    })
  })
  return null
}

function setTelemetryFields(tel, distance, cartSpeed) {
  Object.assign(tel, { distance, cartSpeed })
}

/**
 * Zero-re-render run distance & smooth speed-ramp tracker!
 * Updates `liveTelemetryRef.current` (`distance`, `cartSpeed`), mutates the HUD distance DOM text
 * node directly (`0` React re-renders/sec during gameplay!), and refreshes music/ambience tempo
 * gently at 2.5 Hz instead of hammering React state 6–11 times every second!
 */
function RunDistanceTracker({
  active,
  playing,
  timeScale,
  resetSeq,
  liveTelemetryRef,
  distanceSpanRef,
}) {
  const accumRef = useRef(0)
  const lastIntRef = useRef(0)
  const audioSyncAccumRef = useRef(0)
  const lastResetRef = useRef(resetSeq)

  useEffect(() => {
    if (resetSeq === lastResetRef.current) return
    lastResetRef.current = resetSeq
    accumRef.current = 0
    lastIntRef.current = 0
    audioSyncAccumRef.current = 0
    const tel = liveTelemetryRef?.current
    if (tel) {
      setTelemetryFields(tel, 0, tel.baseSpeed)
    }
    if (distanceSpanRef?.current) {
      distanceSpanRef.current.textContent = '0m'
    }
  }, [resetSeq, liveTelemetryRef, distanceSpanRef])

  useFrame((_, rawDelta) => {
    const tel = liveTelemetryRef?.current
    if (!active || !playing || !tel) return
    const dt = Math.min(rawDelta, 0.05) * timeScale
    const liveSpeed = computeProgressiveChaseSpeed(accumRef.current, tel)

    accumRef.current += Math.max(0, liveSpeed) * dt
    const meters = Math.floor(accumRef.current)
    setTelemetryFields(tel, meters, liveSpeed)
    if (meters !== lastIntRef.current) {
      lastIntRef.current = meters
      if (distanceSpanRef?.current) {
        distanceSpanRef.current.textContent = `${meters}m`
      }
    }

    audioSyncAccumRef.current += dt
    if (audioSyncAccumRef.current >= 0.4) {
      audioSyncAccumRef.current = 0
      soundEngine.updateLiveSpeed(liveSpeed)
    }
  })

  return null
}

function AdaptiveResolutionScaler({ enabled, baseDpr, playing }) {
  const getThree = useThree((s) => s.get)
  const stateRef = useRef({
    frames: 0,
    elapsed: 0,
    currentScale: 1.0,
    lastBaseDpr: baseDpr,
  })

  // Reset adaptive multiplier cleanly whenever user changes DPR setting or disables Low-End/Mobile mode
  useEffect(() => {
    const st = stateRef.current
    st.frames = 0
    st.elapsed = 0
    st.currentScale = 1.0
    st.lastBaseDpr = baseDpr
    const { gl } = getThree()
    const target = Math.max(0.65, Math.min(window.devicePixelRatio || 1, baseDpr))
    if (Math.abs(gl.getPixelRatio() - target) > 0.02) {
      gl.setPixelRatio(target)
    }
  }, [enabled, baseDpr, getThree])

  useFrame((_, rawDelta) => {
    if (!enabled || !playing) return
    const st = stateRef.current
    if (st.currentScale <= 0.72) return
    // Ignore tab-switch spikes (> 0.25s)
    if (rawDelta > 0.25) return
    st.frames += 1
    st.elapsed += rawDelta
    if (st.elapsed < 2.6) return

    const avgFps = st.frames / st.elapsed
    st.frames = 0
    st.elapsed = 0

    if (avgFps < 28) {
      st.currentScale = Math.max(0.72, st.currentScale - 0.14)
      const { gl } = getThree()
      const nextDpr = Number(
        Math.max(0.65, Math.min(window.devicePixelRatio || 1, st.lastBaseDpr * st.currentScale)).toFixed(2),
      )
      gl.setPixelRatio(nextDpr)
    }
  })

  return null
}

function IntroDirector({
  introMode,
  resetSeq,
  playing,
  timeScale,
  cartSpeed,
  liveTelemetryRef,
  cartZ,
  santaZ,
  viewportProfile,
  introDirectorRef,
  onIntroComplete,
}) {
  const prevModeRef = useRef(null)
  const prevResetRef = useRef(resetSeq)
  const completedSentRef = useRef(false)
  const viewportProfileRef = useRef(viewportProfile)

  useEffect(() => {
    viewportProfileRef.current = viewportProfile
  }, [viewportProfile])

  const handleSoundEvent = useCallback((kind, arg) => {
    if (kind === 'tiptoe') soundEngine.playSneakTiptoe(arg)
    else if (kind === 'hop') soundEngine.playGrinchHop()
    else if (kind === 'peelOut') soundEngine.playSleighPeelOut()
    else if (kind === 'startled') soundEngine.playSantaStartled()
  }, [])

  // Immediately sync initial parked Yuki Cafe / intro state on mode transitions, viewport rotation, or replay resets!
  useEffect(() => {
    const st = introDirectorRef.current
    if (!st) return
    const resetChanged = resetSeq !== prevResetRef.current
    if ((introMode === 'intro' && (prevModeRef.current !== 'intro' || resetChanged)) || introMode === 'menu') {
      st.time = 0
      st.scrollAccum = 0
      st.completed = false
      completedSentRef.current = false
      resetIntroAudioFlags(st)
    }
    const targetSpd = liveTelemetryRef?.current ? liveTelemetryRef.current.baseSpeed : cartSpeed
    evaluateIntroDirector(st, introMode, 0, targetSpd, cartZ, santaZ, null, viewportProfile)
    prevModeRef.current = introMode
    prevResetRef.current = resetSeq
  }, [introMode, resetSeq, cartSpeed, liveTelemetryRef, cartZ, santaZ, viewportProfile, introDirectorRef])

  useEffect(() => {
    if (!import.meta.env.DEV) return undefined
    const getter = () => {
      const st = introDirectorRef.current
      if (!st) return null
      return {
        mode: st.mode,
        time: Number(st.time.toFixed(3)),
        roadSpeed: Number(st.roadSpeed.toFixed(2)),
        sleigh: { ...st.sleigh },
        grinch: { ...st.grinch },
        santa: { ...st.santa },
        camera: {
          active: st.camera.active,
          pos: st.camera.pos.map((v) => Number(v.toFixed(2))),
          target: st.camera.target.map((v) => Number(v.toFixed(2))),
          fov: Number(st.camera.fov.toFixed(1)),
        },
      }
    }
    window.__RR_INTRO__ = getter
    return () => {
      if (window.__RR_INTRO__ === getter) delete window.__RR_INTRO__
    }
  }, [introDirectorRef])

  useFrame((_, rawDelta) => {
    const st = introDirectorRef.current
    if (!st) return
    const dt = playing ? Math.min(rawDelta, 0.05) * timeScale : 0
    const targetSpd = liveTelemetryRef?.current ? liveTelemetryRef.current.baseSpeed : cartSpeed
    evaluateIntroDirector(st, introMode, dt, targetSpd, cartZ, santaZ, handleSoundEvent, viewportProfileRef.current)
    if (introMode === 'intro' && st.completed && !completedSentRef.current) {
      completedSentRef.current = true
      if (onIntroComplete) onIntroComplete()
    }
  })

  return null
}

/**
 * Mounted INSIDE the hero `<Suspense>` so it only activates once `city.glb`, `santa.glb`,
 * `grinch.glb`, `reindeer-sleigh.glb`, and `gift.glb` have all loaded & built their meshes.
 * Waits 3 rendered frames so WebGL shader compilation, animation posing & bloom buffers finish
 * cleanly behind the boot curtain — guaranteeing ZERO startup flicker or pop-in!
 */
function HeroSceneReadySignal({ onReady }) {
  const framesRef = useRef(0)
  const firedRef = useRef(false)

  useFrame(() => {
    if (firedRef.current) return
    framesRef.current += 1
    if (framesRef.current >= 8) {
      firedRef.current = true
      if (onReady) onReady()
    }
  })

  return null
}

/**
 * Preview scene showcasing all individual Draco GLB models (`santa.glb`,
 * `grinch.glb`, `reindeer-sleigh.glb`, `gift.glb`) plus modular multi-biome
 * streaming environments (`city`, `bamboo`, `river`, downhill `shrine`) with
 * our Blender-matched toon shader, GPU snowfall, aurora sky, and falling gifts.
 */
function DebugSceneInspector({ active, wireframe, debugStatsRef }) {
  const getThree = useThree((s) => s.get)
  const accumRef = useRef(0)

  // Disable automatic per-pass reset while Debug Inspector is mounted so multi-pass
  // post-processing (Bloom EffectComposer) reports TRUE cumulative frame draw calls & triangles!
  useEffect(() => {
    if (!active) return undefined
    const { gl } = getThree()
    const prevAutoReset = gl.info.autoReset
    gl.info.autoReset = false
    return () => {
      gl.info.autoReset = prevAutoReset
    }
  }, [active, getThree])

  useEffect(() => {
    if (!active) return undefined
    const { scene } = getThree()
    const touched = []
    scene.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (let i = 0; i < mats.length; i += 1) {
        const m = mats[i]
        if (!m || typeof m.wireframe !== 'boolean') continue
        if (m.name && m.name.startsWith('Mat_ToonOutline')) continue
        if (m.wireframe !== wireframe) {
          touched.push({ mat: m, prev: m.wireframe })
          m.wireframe = wireframe
        }
      }
    })
    return () => {
      for (let i = 0; i < touched.length; i += 1) {
        touched[i].mat.wireframe = touched[i].prev
      }
    }
  }, [active, wireframe, getThree])

  useFrame((state, rawDelta) => {
    if (!active) return
    accumRef.current += rawDelta
    if (accumRef.current >= 0.25 && debugStatsRef?.current) {
      accumRef.current = 0
      const out = debugStatsRef.current
      out.calls = state.gl.info.render.calls
      out.triangles = state.gl.info.render.triangles
      out.geometries = state.gl.info.memory.geometries
      out.textures = state.gl.info.memory.textures
    }
    state.gl.info.reset()
  })

  return null
}

export function ModelShowcaseScene({
  mode = 'chase',
  introMode = 'inactive',
  onIntroComplete = null,
  onSceneReady = null,
  sceneReady = false,
  playing = true,
  resetSeq = 0,
  santaInvincible = false,
  allowGiftPickup = true,
  trackDistance = false,
  liveTelemetryRef = null,
  distanceSpanRef = null,
  snowCount = 520,
  bloomMsaa = 2,
  lowEndMode = false,
  targetDpr = 1.5,
  viewportProfile = null,
  orbitEnabled = true,
  timeScale = 1,
  cartSpeed = 6.0,
  santaDistance = 5.5,
  cartZ = 0.6,
  fallingGifts = true,
  obstaclesEnabled = true,
  showBuildings = true,
  showTrafficLights = true,
  bloomEnabled = true,
  autoCycleBiomes = true,
  biomeCommand = null,
  onActiveBiomeChange = null,
  cartLaneState = null,
  santaLaneState = null,
  santaJumpSeq = 0,
  santaFastFallSeq = 0,
  santaHitSeq = 0,
  onCartAutoLaneChange = null,
  onSantaJumpCountChange = null,
  onSantaOnBoatChange = null,
  onTrainWarningChange = null,
  onRiverWarningChange = null,
  onLaneThreatsChange = null,
  onGiftCollected = null,
  onGiftMissed = null,
  onSantaHit = null,
  onSantaDodged = null,
  onCartCollisionDetected = null,
  debugMode = false,
  debugWireframe = false,
  debugStatsRef = null,
  cameraState = null,
  syncCameraUi = false,
  laneCameraEnabled = true,
  lightState = null,
  onCameraOrbitSync = null,
}) {
  const dropAnchorRef = useRef(null)
  const seatAnchorRef = useRef(null)
  const santaHandBoneRef = useRef(null)
  const [initialRoadProfile] = useState(createRoadProfile)
  const roadProfileRef = useRef(initialRoadProfile)
  const [initialIntroState] = useState(() => {
    const st = createIntroDirectorState()
    evaluateIntroDirector(
      st,
      introMode,
      0,
      cartSpeed,
      cartZ,
      Number((cartZ - santaDistance).toFixed(3)),
      null,
      viewportProfile,
    )
    return st
  })
  const introDirectorRef = useRef(initialIntroState)
  const lanePhysicsRef = useRef({
    x: 0,
    z: cartZ,
    velX: 0,
    accelX: 0,
    leanG: 0,
    driftSlip: 0,
    laneIndex: 0,
    jumpY: 0,
    jumpVelY: 0,
    jumpLandSeq: 0,
  })
  const santaPhysicsRef = useRef({
    x: -0.05,
    z: Number((cartZ - santaDistance).toFixed(3)),
    velX: 0,
    laneIndex: 0,
    jumpY: 0,
    jumpCount: 0,
    onBoat: false,
    onTrain: false,
    overWater: false,
    supportY: 0,
    invulnerable: false,
    jumpBurstSeq: 0,
    doubleJumpBurstSeq: 0,
  })
  const handleDropAnchorReady = useCallback((anchor) => {
    dropAnchorRef.current = anchor
  }, [])
  const handleSeatAnchorReady = useCallback((anchor) => {
    seatAnchorRef.current = anchor
  }, [])
  const handleSantaHandBoneReady = useCallback((bone) => {
    santaHandBoneRef.current = bone
  }, [])
  const showSleigh = mode === 'chase' || mode === 'separated' || mode === 'sleigh'
  const scrollStreet = mode === 'chase' || mode === 'sleigh' || mode === 'santa'
  const activeCartZ = mode === 'chase' ? cartZ : 0
  const activeSantaZ = Number((cartZ - santaDistance).toFixed(3))
  const lightPos = lightState?.pos || [-14.0, 15.25, 17.25]
  const lightIntensity = lightState?.intensity ?? 1.2
  const ambientIntensity = lightState?.ambientIntensity ?? 0.88
  const worldLight = lightState?.worldLight ?? 1.0
  const skyDarkness = lightState?.skyDarkness ?? 1.0
  const fogNear = lowEndMode ? Math.min(lightState?.fogNear ?? 24, 20) : (lightState?.fogNear ?? 24)
  const fogFar = lowEndMode ? Math.min(lightState?.fogFar ?? 68, 52) : (lightState?.fogFar ?? 68)
  const emissiveScale = lightState?.emissiveScale ?? 1.0
  const lampCones = lowEndMode ? 0.0 : (lightState?.lampCones ?? 1.0)
  const roadPools = lightState?.roadPools ?? 1.0
  const carBeams = lightState?.carBeams ?? 1.0
  const trainGlow = lightState?.trainGlow ?? 1.0
  const localBounce = lightState?.localBounce ?? 1.0
  const bloomIntensity = lightState?.bloomIntensity ?? 0.62
  const bloomRadius = lightState?.bloomRadius ?? 0.72
  const bloomThreshold = lightState?.bloomThreshold ?? 1.0
  const bloomSmoothing = lightState?.bloomSmoothing ?? 0.22
  const antlerShadow = lightState?.antlerShadow ?? false
  const sunShadow = lowEndMode ? false : (lightState?.sunShadow ?? false)
  const isMobileViewport = Boolean(viewportProfile?.isMobileLayout || viewportProfile?.isMobileDevice)
  const useFastBloom = isMobileViewport || lowEndMode || bloomMsaa === 0

  const [secondaryReady, setSecondaryReady] = useState(false)
  useEffect(() => {
    if (!sceneReady) return undefined
    const id = window.setTimeout(() => setSecondaryReady(true), 420)
    return () => window.clearTimeout(id)
  }, [sceneReady])

  // Sync live world-darkness, emissive gain, local bounce & car-beam uniforms directly on GPU
  useEffect(() => {
    syncGlobalToonLighting({
      worldLight,
      localBounce,
      emissiveScale,
      carBeams,
    })
  }, [worldLight, localBounce, emissiveScale, carBeams])

  // Compute live scaled midnight sky & fog hex color (`#0d142a` scaled smoothly by `skyDarkness`)
  const skyColor = useMemo(() => {
    const s = Math.max(0.05, Math.min(1.6, skyDarkness))
    const r = Math.min(255, Math.round(13 * s))
    const g = Math.min(255, Math.round(20 * s))
    const b = Math.min(255, Math.round(42 * s))
    return `rgb(${r}, ${g}, ${b})`
  }, [skyDarkness])

  return (
    <>
      {/* Frame-first Subway-Surfers Yuki Cafe Intro Director (evaluates BEFORE environment, actors & camera!) */}
      <IntroDirector
        introMode={mode === 'chase' ? introMode : 'inactive'}
        resetSeq={resetSeq}
        playing={playing}
        timeScale={timeScale}
        cartSpeed={cartSpeed}
        liveTelemetryRef={liveTelemetryRef}
        cartZ={activeCartZ}
        santaZ={activeSantaZ}
        viewportProfile={viewportProfile}
        introDirectorRef={introDirectorRef}
        onIntroComplete={onIntroComplete}
      />

      {/* Hysteresis-guarded adaptive resolution safeguard for low-end mobile GPUs */}
      <AdaptiveResolutionScaler
        enabled={lowEndMode || isMobileViewport}
        baseDpr={targetDpr}
        playing={playing && introMode === 'inactive'}
      />

      {/* Cozy midnight winter sky & atmospheric fog dynamically darkened by Sky Dark slider */}
      <color attach="background" args={[skyColor]} />
      <fog attach="fog" args={[skyColor, fogNear, Math.max(fogNear + 8, fogFar)]} />

      {/* Dreamy emerald & magenta Aurora Borealis glowing softly in the sky over the Torii Shrine */}
      <AuroraSky roadProfileRef={roadProfileRef} playing={playing} timeScale={timeScale} />

      {/* Dynamically enable WebGL shadow-map passes & 9-tap PCF shaders ONLY when Sun Shadow is ON */}
      <ShadowMapToggleSync
        enabled={sunShadow}
        santaPhysicsRef={santaPhysicsRef}
        viewportProfile={viewportProfile}
        lowEndMode={lowEndMode}
      />

      {/* Single consolidated local accent light (train / crossing signal / canal boats -> 1 light instead of 3!) */}
      <SharedLocalPointLight />

      {/* Nighttime highlight light (moonlight/streetlamp edge highlight without harsh sun cast shadows) */}
      <hemisphereLight args={['#94b8f2', '#263454', ambientIntensity]} />
      <directionalLight
        castShadow={sunShadow}
        position={lightPos}
        intensity={lightIntensity}
        color="#eef5ff"
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={1}
        shadow-camera-far={36}
        shadow-camera-left={-11.5}
        shadow-camera-right={11.5}
        shadow-camera-top={11.5}
        shadow-camera-bottom={-11.5}
        shadow-bias={-0.00025}
        shadow-normalBias={0.042}
        shadow-radius={1.8}
      />

      <WinterSnowfall
        playing={playing}
        cartSpeed={
          introMode === 'menu' ? 0.65 : scrollStreet ? cartSpeed : 1.2
        }
        liveTelemetryRef={liveTelemetryRef}
        useLiveSpeed={introMode !== 'menu' && scrollStreet}
        timeScale={timeScale}
        snowCount={snowCount}
        lowEndMode={lowEndMode}
      />

      <RunDistanceTracker
        active={trackDistance}
        playing={playing}
        timeScale={timeScale}
        resetSeq={resetSeq}
        liveTelemetryRef={liveTelemetryRef}
        distanceSpanRef={distanceSpanRef}
      />

      <SpatialAmbienceSync roadProfileRef={roadProfileRef} cartZ={activeCartZ} />

      {/* HERO SUSPENSE: City street + Santa + Grinch + Reindeer/Sleigh + Coffee Cup + Ground Shadows
          all appear together on the exact same warmed frame behind the boot curtain! */}
      <Suspense fallback={null}>
        <EnvironmentModel
          playing={playing}
          scrolling={scrollStreet}
          cartSpeed={cartSpeed}
          liveTelemetryRef={liveTelemetryRef}
          timeScale={timeScale}
          cartZ={activeCartZ}
          showBuildings={showBuildings}
          showTrafficLights={showTrafficLights}
          autoCycleBiomes={autoCycleBiomes}
          biomeCommand={biomeCommand}
          roadProfileRef={roadProfileRef}
          introDirectorRef={introDirectorRef}
          deferSecondaryBiomes={!secondaryReady}
          lowEndMode={lowEndMode}
          onActiveBiomeChange={onActiveBiomeChange}
        />

        {/* 2-draw-call GPU volumetric streetlamp cones & soft radial light-source pools across all 6 biomes */}
        <EnvironmentIllumination
          roadProfileRef={roadProfileRef}
          showBuildings={showBuildings}
          showTrafficLights={showTrafficLights}
          coneIntensity={lampCones}
          poolIntensity={roadPools}
        />

        {/* Clean per-character grounded toon shadows (mounted INSIDE hero Suspense so they never float in empty space!) */}
        <CharacterGroundShadows
          mode={mode}
          roadProfileRef={roadProfileRef}
          lanePhysicsRef={lanePhysicsRef}
          santaPhysicsRef={santaPhysicsRef}
          introDirectorRef={introDirectorRef}
          cartZ={activeCartZ}
        />

        {mode === 'chase' && (
          <group>
            {/* Reindeer + Sleigh: parked idle outside Yuki Cafe -> peels out into center-lane chase! */}
            <ReindeerSleighModel
              playing={playing}
              resetSeq={resetSeq}
              timeScale={timeScale}
              cartSpeed={cartSpeed}
              liveTelemetryRef={liveTelemetryRef}
              laneState={cartLaneState}
              enableLaneControl
              antlerCastShadow={antlerShadow}
              lanePhysicsRef={lanePhysicsRef}
              roadProfileRef={roadProfileRef}
              introDirectorRef={introDirectorRef}
              onDropAnchorReady={handleDropAnchorReady}
              onSeatAnchorReady={handleSeatAnchorReady}
              position={[0, 0, cartZ]}
            />

            {/* Persistent Grinch (ZERO unmount/remount!): sneaks behind Yuki Cafe -> vaults into sleigh -> rides! */}
            <GrinchModel
              playing={playing}
              timeScale={timeScale}
              lanePhysicsRef={lanePhysicsRef}
              seatAnchorRef={seatAnchorRef}
              introDirectorRef={introDirectorRef}
            />

            {/* Player-controlled Santa: sips steaming Yuki Cafe coffee -> startled chase launch -> playable sprint! */}
            <SantaModel
              playing={playing}
              resetSeq={resetSeq}
              invincible={santaInvincible}
              timeScale={timeScale}
              cartSpeed={cartSpeed}
              liveTelemetryRef={liveTelemetryRef}
              laneState={santaLaneState}
              enableLaneControl
              jumpSeq={santaJumpSeq}
              fastFallSeq={santaFastFallSeq}
              onJumpStateChange={onSantaJumpCountChange}
              onBoatStateChange={onSantaOnBoatChange}
              onSantaHit={onSantaHit}
              onHandBoneReady={handleSantaHandBoneReady}
              hitSeq={santaHitSeq}
              santaPhysicsRef={santaPhysicsRef}
              roadProfileRef={roadProfileRef}
              introDirectorRef={introDirectorRef}
              position={[-0.05, 0, activeSantaZ]}
            />

            {/* Cel-shaded steaming Yuki Cafe Coffee Cup held by Santa & dropped onto the snowy sidewalk! */}
            <SantaCoffeeCup
              handBoneRef={santaHandBoneRef}
              introDirectorRef={introDirectorRef}
            />
          </group>
        )}

        {mode === 'separated' && (
          <group>
            {/* Individual standalone lineup proving all 3 models are decoupled for intro & levels */}
            <SantaModel playing={playing} timeScale={timeScale} roadProfileRef={roadProfileRef} position={[-2.6, 0, 0]} />
            <GrinchModel
              playing={playing}
              timeScale={timeScale}
              position={[2.5, 0, 0]}
            />
            <ReindeerSleighModel
              playing={playing}
              timeScale={timeScale}
              antlerCastShadow={antlerShadow}
              roadProfileRef={roadProfileRef}
              onDropAnchorReady={handleDropAnchorReady}
              position={[0, 0, 0]}
            />
          </group>
        )}

        {mode === 'santa' && (
          <SantaModel
            playing={playing}
            timeScale={timeScale}
            cartSpeed={cartSpeed}
            laneState={santaLaneState}
            enableLaneControl
            jumpSeq={santaJumpSeq}
            fastFallSeq={santaFastFallSeq}
            onJumpStateChange={onSantaJumpCountChange}
            onBoatStateChange={onSantaOnBoatChange}
            onSantaHit={onSantaHit}
            hitSeq={santaHitSeq}
            santaPhysicsRef={santaPhysicsRef}
            roadProfileRef={roadProfileRef}
            position={[0, 0, 0]}
          />
        )}

        {mode === 'grinch' && (
          <GrinchModel
            playing={playing}
            timeScale={timeScale}
            position={[0, 0, 0]}
          />
        )}

        {mode === 'sleigh' && (
          <ReindeerSleighModel
            playing={playing}
            timeScale={timeScale}
            cartSpeed={cartSpeed}
            laneState={cartLaneState}
            enableLaneControl
            antlerCastShadow={antlerShadow}
            lanePhysicsRef={lanePhysicsRef}
            roadProfileRef={roadProfileRef}
            onDropAnchorReady={handleDropAnchorReady}
            position={[0, 0, 0]}
          />
        )}

        {/* Unlimited random-color collectible floating gifts + sleigh runner & Santa boot snow-cut spray */}
        <FallingGiftsSystem
          anchorRef={dropAnchorRef}
          lanePhysicsRef={mode === 'chase' || mode === 'sleigh' ? lanePhysicsRef : null}
          santaPhysicsRef={mode === 'chase' || mode === 'santa' ? santaPhysicsRef : null}
          roadProfileRef={roadProfileRef}
          introDirectorRef={introDirectorRef}
          liveTelemetryRef={liveTelemetryRef}
          cartSpeed={cartSpeed}
          playing={playing}
          resetSeq={resetSeq}
          allowPickup={allowGiftPickup}
          timeScale={timeScale}
          lowEndMode={lowEndMode}
          enabled={fallingGifts && showSleigh && introMode !== 'menu'}
          onGiftCollected={mode === 'chase' ? onGiftCollected : null}
          onGiftMissed={mode === 'chase' ? onGiftMissed : null}
        />

        <HeroSceneReadySignal onReady={onSceneReady} />
      </Suspense>

      {/* SECONDARY SYSTEMS SUSPENSE: Traffic vehicles, Metro train, Railway Crossing & Canal Boats
          stream cleanly right after hero reveal so cold-start NEVER stutters! */}
      {secondaryReady && (
        <Suspense fallback={null}>
          {/* Articulated 6-car Christmas Metro Train gliding overhead along straight & curved viaduct tracks */}
          <MetroTrainSystem
            roadProfileRef={roadProfileRef}
            playing={playing}
            scrolling={scrollStreet}
            cartSpeed={cartSpeed}
            liveTelemetryRef={liveTelemetryRef}
            timeScale={timeScale}
            visible={showBuildings}
            trainGlowIntensity={trainGlow}
          />

          {/* Ground-level Japanese winter Railway Crossing & passing 6-car Commuter Train at biome transitions */}
          <RailwayCrossingSystem
            roadProfileRef={roadProfileRef}
            santaPhysicsRef={mode === 'chase' ? santaPhysicsRef : null}
            cartZ={activeCartZ}
            playing={playing}
            resetSeq={resetSeq}
            cartSpeed={cartSpeed}
            liveTelemetryRef={liveTelemetryRef}
            timeScale={timeScale}
            enabled={mode === 'chase' || mode === 'sleigh'}
            trainGlowIntensity={trainGlow}
            onSantaHit={mode === 'chase' ? onSantaHit : null}
            onSantaDodged={mode === 'chase' ? onSantaDodged : null}
            onTrainWarningChange={mode === 'chase' ? onTrainWarningChange : null}
          />

          {/* Horizontal Winter Canal Crossing with drifting glowing Christmas Gift Boats & snow-capped Ice Floes */}
          <CanalBoatsSystem
            roadProfileRef={roadProfileRef}
            santaPhysicsRef={mode === 'chase' || mode === 'santa' ? santaPhysicsRef : null}
            cartZ={activeCartZ}
            playing={playing}
            timeScale={timeScale}
            glowIntensity={trainGlow}
            onRiverWarningChange={mode === 'chase' || mode === 'santa' ? onRiverWarningChange : null}
          />

          {/* Stylized Japanese oncoming traffic (Taxi, Kei Truck, Kei Van, Delivery Bike, Yatai Cart) + Cart Auto-Dodge AI */}
          <TrafficSystem
            enabled={obstaclesEnabled && (mode === 'chase' || mode === 'sleigh')}
            playing={playing}
            resetSeq={resetSeq}
            cartSpeed={cartSpeed}
            liveTelemetryRef={liveTelemetryRef}
            timeScale={timeScale}
            lowEndMode={lowEndMode}
            cartZ={activeCartZ}
            cartLaneIndex={cartLaneState ? cartLaneState.index : 0}
            cartPhysicsRef={lanePhysicsRef}
            santaPhysicsRef={mode === 'chase' ? santaPhysicsRef : null}
            roadProfileRef={roadProfileRef}
            onCartAutoLaneChange={onCartAutoLaneChange}
            onLaneThreatsChange={mode === 'chase' ? onLaneThreatsChange : null}
            onSantaHit={mode === 'chase' ? onSantaHit : null}
            onSantaDodged={mode === 'chase' ? onSantaDodged : null}
            onCartCollisionDetected={debugMode ? onCartCollisionDetected : null}
          />
        </Suspense>
      )}

      {debugMode && (
        <DebugSceneInspector
          active={debugMode}
          wireframe={debugWireframe}
          debugStatsRef={debugStatsRef}
        />
      )}

      <CameraRig
        cameraState={cameraState}
        syncCameraUi={syncCameraUi}
        orbitEnabled={orbitEnabled}
        onOrbitSync={onCameraOrbitSync}
        laneCameraEnabled={laneCameraEnabled}
        targetLaneIndex={
          mode === 'chase' || mode === 'santa'
            ? (santaLaneState ? santaLaneState.index : 0)
            : mode === 'sleigh'
              ? (cartLaneState ? cartLaneState.index : 0)
              : 0
        }
        hitSeq={mode === 'chase' ? santaHitSeq : 0}
        roadProfileRef={roadProfileRef}
        santaPhysicsRef={mode === 'chase' || mode === 'santa' ? santaPhysicsRef : null}
        introDirectorRef={introDirectorRef}
        liveTelemetryRef={liveTelemetryRef}
        viewportProfile={viewportProfile}
        lowEndMode={lowEndMode}
        initialTarget={
          introMode === 'menu'
            ? (viewportProfile?.menuTarget || MENU_CAMERA_TARGET)
            : (viewportProfile?.playTarget || DEFAULT_CAMERA_TARGET)
        }
        cartZ={activeCartZ}
        playing={playing}
        timeScale={timeScale}
        cartSpeed={cartSpeed}
      />

      {/* Selective Kawase Mipmap HDR Bloom targeting ONLY genuine light sources (> threshold luminance).
          Uses fast 3-level half-resolution mipmap chain on mobile / low-end / Medium presets (~75% less fillrate)! */}
      {bloomEnabled && (
        <EffectComposer
          key={`msaa-${useFastBloom ? 0 : bloomMsaa}-${useFastBloom ? 'fast' : 'full'}`}
          multisampling={useFastBloom ? 0 : bloomMsaa}
          frameBufferType={THREE.HalfFloatType}
        >
          <Bloom
            mipmapBlur
            levels={useFastBloom ? 3 : 5}
            resolutionScale={useFastBloom ? 0.5 : 1.0}
            luminanceThreshold={bloomThreshold}
            luminanceSmoothing={bloomSmoothing}
            intensity={bloomIntensity}
            radius={bloomRadius}
          />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </>
  )
}
