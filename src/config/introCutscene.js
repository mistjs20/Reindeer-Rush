import * as THREE from 'three'

/**
 * Subway-Surfers-style zero-cut opening heist choreography for Yuki Cafe (`city` biome).
 *
 * All transforms are computed into a single pre-allocated mutable `introState` object
 * inside one `useFrame` director pass — ZERO per-frame allocations, ZERO React re-renders,
 * and 100.00% frame-accurate synchronization between Environment scroll, Camera, Grinch,
 * Reindeer & Sleigh, Santa, and Santa's dropped Yuki Cafe coffee cup!
 */

export const INTRO_DURATION = 3.7

// Exact parked hero coordinates on Yuki City Tile 0 (`scrollOffset = 0`):
// - Yuki Cafe doorway is at (-7.375, 0.14, -1.12), striped awning & window at (-7.375, 0.14, +0.30..+2.05)
// - Open guardrail gap spans z in [-2.90, +2.90] (zero railing obstacles!)
// - Glowing vending machines sit at (-7.325, 0.14, -4.20..-6.36)
export const PARKED_SANTA_POS = [-5.78, 0.14, -1.78]
export const PARKED_SANTA_YAW = 1.12 // ~64 deg: 3/4 view toward camera & cafe plaza!

export const PARKED_SLEIGH_POS = [-3.05, 0.0, 2.35]
export const PARKED_SLEIGH_YAW = 0.0

export const PARKED_GRINCH_POS = [-5.75, 0.14, -4.15]
export const PARKED_GRINCH_YAW = 0.56 // Peeking slyly beside the pastel vending machines toward the sleigh!

// Exact relative seat offset of Grinch_Seat_Anchor inside ReindeerSleighModel
export const SLEIGH_SEAT_LOCAL_OFFSET = [-0.001, 0.174, 0.34]

// Main Menu Establishing Camera:
// Left ~33% frames dark snowy street behind MainMenu cards; right ~67% showcases Reindeer noses,
// Parked Sleigh, unobstructed full-body Santa sipping steaming coffee by Yuki Cafe doorway,
// and sneaky Grinch peeking beside the glowing vending machines!
export const MENU_CAMERA_POS = [4.45, 2.34, 6.65]
export const MENU_CAMERA_TARGET = [-4.25, 1.08, 2.85]
export const MENU_CAMERA_FOV = 49

// Gameplay default chase camera (exact match to ModelShowcaseScene.jsx)
export const PLAY_CAMERA_POS = [6.29, 2.56, 5.6]
export const PLAY_CAMERA_TARGET = [-0.5, 1.0, -0.1]
export const PLAY_CAMERA_FOV = 50

// Cubic Bezier sneak path for Grinch: clears guardrail end (z = -2.90, x = -5.08) cleanly
// on the sidewalk side, sweeps smoothly onto the crosswalk well clear of Santa, and pulls up
// right beside the driver seat of the parked sleigh!
const SNEAK_P0 = [-5.75, 0.14, -4.15]
const SNEAK_P1 = [-5.42, 0.14, -2.75]
const SNEAK_P2 = [-3.95, 0.02, -0.3]
const SNEAK_P3 = [-3.88, 0.0, 2.22]

function smootherstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)))
  return t * t * t * (t * (t * 6 - 15) + 10)
}

function evalCubicBezier1D(p0, p1, p2, p3, t) {
  const u = 1 - t
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
}

function evalCubicBezierDeriv1D(p0, p1, p2, p3, t) {
  const u = 1 - t
  return 3 * u * u * (p1 - p0) + 6 * u * t * (p2 - p1) + 3 * t * t * (p3 - p2)
}

function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
  if (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}

export function createIntroDirectorState() {
  return {
    // 'inactive' | 'menu' | 'intro'
    mode: 'inactive',
    time: 0,
    idleClock: 0,
    roadSpeed: 0,
    scrollAccum: 0,
    giftsEnabled: true,
    sleighShakeScale: 1,
    completed: false,
    audioFired: {
      step0: false,
      step1: false,
      step2: false,
      step3: false,
      hop: false,
      peelOut: false,
      startled: false,
    },
    camera: {
      active: false,
      pos: [...MENU_CAMERA_POS],
      target: [...MENU_CAMERA_TARGET],
      fov: MENU_CAMERA_FOV,
    },
    sleigh: {
      override: false,
      clip: 'Sleigh_Drive',
      x: 0,
      y: 0,
      z: 0.6,
      yaw: 0,
    },
    grinch: {
      override: false,
      mountedOnSeat: true,
      clip: 'Grinch_SleighRide',
      clipSpeed: 1,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
    },
    santa: {
      override: false,
      clip: 'Santa_Run',
      clipSpeed: 1,
      x: -0.05,
      y: 0,
      z: -4.9,
      yaw: 0,
      coffeeCupMode: 'hidden', // 'held' | 'dropped' | 'hidden'
    },
  }
}

export function resetIntroAudioFlags(st) {
  const f = st.audioFired
  f.step0 = false
  f.step1 = false
  f.step2 = false
  f.step3 = false
  f.hop = false
  f.peelOut = false
  f.startled = false
}

/**
 * Evaluate exact parked Menu scene (`mode = 'menu'`) or active heist intro (`mode = 'intro'`).
 * Returns any sound event strings to trigger on this frame (zero allocations via caller callback!).
 */
export function evaluateIntroDirector(
  st,
  mode,
  dt,
  targetCartSpeed,
  targetCartZ,
  targetSantaZ,
  onSoundEvent,
) {
  st.mode = mode

  if (mode === 'inactive') {
    st.roadSpeed = targetCartSpeed
    st.giftsEnabled = true
    st.sleighShakeScale = 1
    st.camera.active = false
    st.sleigh.override = false
    st.sleigh.clip = 'Sleigh_Drive'
    st.grinch.override = false
    st.grinch.mountedOnSeat = true
    st.grinch.clip = 'Grinch_SleighRide'
    st.grinch.clipSpeed = 1
    st.santa.override = false
    st.santa.clip = 'Santa_Run'
    st.santa.clipSpeed = 1
    st.santa.coffeeCupMode = 'hidden'
    return
  }

  if (mode === 'menu') {
    st.time = 0
    st.scrollAccum = 0
    st.completed = false
    st.idleClock += dt
    st.roadSpeed = 0
    st.giftsEnabled = false
    st.sleighShakeScale = 0

    // Gentle living breathing drift on the establishing Yuki Cafe menu shot
    const drift1 = Math.sin(st.idleClock * 0.42)
    const drift2 = Math.cos(st.idleClock * 0.28)
    st.camera.active = true
    st.camera.pos[0] = MENU_CAMERA_POS[0] + drift1 * 0.08
    st.camera.pos[1] = MENU_CAMERA_POS[1] + drift2 * 0.04
    st.camera.pos[2] = MENU_CAMERA_POS[2] + drift2 * 0.07
    st.camera.target[0] = MENU_CAMERA_TARGET[0]
    st.camera.target[1] = MENU_CAMERA_TARGET[1]
    st.camera.target[2] = MENU_CAMERA_TARGET[2]
    st.camera.fov = MENU_CAMERA_FOV

    st.sleigh.override = true
    st.sleigh.clip = 'Sleigh_Idle'
    st.sleigh.x = PARKED_SLEIGH_POS[0]
    st.sleigh.y = PARKED_SLEIGH_POS[1]
    st.sleigh.z = PARKED_SLEIGH_POS[2]
    st.sleigh.yaw = PARKED_SLEIGH_YAW

    st.grinch.override = true
    st.grinch.mountedOnSeat = false
    st.grinch.clip = 'Grinch_Sneak_Idle'
    st.grinch.clipSpeed = 1.0
    st.grinch.x = PARKED_GRINCH_POS[0]
    st.grinch.y = PARKED_GRINCH_POS[1]
    st.grinch.z = PARKED_GRINCH_POS[2]
    st.grinch.yaw = PARKED_GRINCH_YAW

    st.santa.override = true
    st.santa.clip = 'Santa_Coffee_Idle'
    st.santa.clipSpeed = 1.0
    st.santa.x = PARKED_SANTA_POS[0]
    st.santa.y = PARKED_SANTA_POS[1]
    st.santa.z = PARKED_SANTA_POS[2]
    st.santa.yaw = PARKED_SANTA_YAW
    st.santa.coffeeCupMode = 'held'
    return
  }

  // --- ACTIVE HEIST INTRO TIMELINE (`t` in [0, INTRO_DURATION]) ---
  st.time = Math.min(INTRO_DURATION, st.time + dt)
  const t = st.time

  // Fire exact beat-synced audio stings once per intro!
  const af = st.audioFired
  if (onSoundEvent) {
    if (!af.step0 && t >= 0.08) {
      af.step0 = true
      onSoundEvent('tiptoe', 0)
    }
    if (!af.step1 && t >= 0.36) {
      af.step1 = true
      onSoundEvent('tiptoe', 1)
    }
    if (!af.step2 && t >= 0.64) {
      af.step2 = true
      onSoundEvent('tiptoe', 2)
    }
    if (!af.step3 && t >= 0.92) {
      af.step3 = true
      onSoundEvent('tiptoe', 3)
    }
    if (!af.hop && t >= 1.24) {
      af.hop = true
      onSoundEvent('hop', 0)
    }
    if (!af.peelOut && t >= 1.72) {
      af.peelOut = true
      onSoundEvent('peelOut', 0)
    }
    if (!af.startled && t >= 1.78) {
      af.startled = true
      onSoundEvent('startled', 0)
    }
  }

  // 1. Road scroll acceleration: stationary during heist (0..1.74s), then silky C² ramp 0 -> targetCartSpeed!
  const speedRamp = smootherstep(1.74, 3.55, t)
  st.roadSpeed = targetCartSpeed * speedRamp
  st.scrollAccum += st.roadSpeed * dt
  st.giftsEnabled = t >= 2.35
  st.sleighShakeScale = smootherstep(1.70, 2.25, t)

  // 2. Reindeer & Sleigh choreography: parked idle -> burst off curb into center lane `(0, 0, targetCartZ)`!
  st.sleigh.override = true
  if (t < 1.72) {
    st.sleigh.clip = 'Sleigh_Idle'
    st.sleigh.x = PARKED_SLEIGH_POS[0]
    st.sleigh.y = PARKED_SLEIGH_POS[1]
    st.sleigh.z = PARKED_SLEIGH_POS[2]
    st.sleigh.yaw = 0
  } else {
    st.sleigh.clip = 'Sleigh_Drive'
    const uMerge = smootherstep(1.72, 3.28, t)
    const uZ = smootherstep(1.72, 3.45, t)
    st.sleigh.x = THREE.MathUtils.lerp(PARKED_SLEIGH_POS[0], 0.0, uMerge)
    st.sleigh.y = 0.0
    st.sleigh.z = THREE.MathUtils.lerp(PARKED_SLEIGH_POS[2], targetCartZ, uZ)
    // Natural pull-out heading angle merging diagonally off the curb into center lane!
    const mergeBell = Math.sin(Math.PI * Math.min(1, (t - 1.72) / 1.56))
    st.sleigh.yaw = 0.22 * mergeBell * mergeBell
  }

  // 3. Grinch choreography: Sneak Walk -> Tucked Vault onto Sleigh Seat -> Locked Sleigh Ride!
  st.grinch.override = true
  if (t < 1.15) {
    // Beat 1: High-knee tip-toe creep along curb-clearing cubic Bezier right beside the sleigh!
    const uWalk = smootherstep(0.0, 1.15, t)
    const gx = evalCubicBezier1D(SNEAK_P0[0], SNEAK_P1[0], SNEAK_P2[0], SNEAK_P3[0], uWalk)
    const gy = evalCubicBezier1D(SNEAK_P0[1], SNEAK_P1[1], SNEAK_P2[1], SNEAK_P3[1], uWalk)
    const gz = evalCubicBezier1D(SNEAK_P0[2], SNEAK_P1[2], SNEAK_P2[2], SNEAK_P3[2], uWalk)
    const dgx = evalCubicBezierDeriv1D(SNEAK_P0[0], SNEAK_P1[0], SNEAK_P2[0], SNEAK_P3[0], uWalk)
    const dgz = evalCubicBezierDeriv1D(SNEAK_P0[2], SNEAK_P1[2], SNEAK_P2[2], SNEAK_P3[2], uWalk)
    const walkYaw = Math.atan2(dgx, dgz)
    // Turn eagerly toward the sleigh bench during final 0.18s before leaping
    const faceSeat = smootherstep(0.96, 1.15, t)
    const yawToSeat = Math.atan2(PARKED_SLEIGH_POS[0] - gx, PARKED_SLEIGH_POS[2] + 0.34 - gz)

    st.grinch.mountedOnSeat = false
    st.grinch.clip = 'Grinch_Sneak_Walk'
    st.grinch.clipSpeed = 1.65
    st.grinch.x = gx
    st.grinch.y = gy
    st.grinch.z = gz
    st.grinch.yaw = lerpAngle(walkYaw, yawToSeat, faceSeat)
  } else if (t < 1.72) {
    // Beat 2: Coiled crouch (1.15..1.26s) -> parabolic leap arc over sleigh wall into exact seat!
    const hopSpan = 1.72 - 1.15
    const uHop = Math.max(0, Math.min(1, (t - 1.15) / hopSpan))
    const uFlight = smootherstep(0.18, 0.96, uHop)
    const seatX = st.sleigh.x + SLEIGH_SEAT_LOCAL_OFFSET[0]
    const seatY = st.sleigh.y + SLEIGH_SEAT_LOCAL_OFFSET[1]
    const seatZ = st.sleigh.z + SLEIGH_SEAT_LOCAL_OFFSET[2]
    const arcY = 0.78 * Math.sin(Math.PI * uFlight)
    const yawStart = Math.atan2(seatX - SNEAK_P3[0], seatZ - SNEAK_P3[2])

    st.grinch.mountedOnSeat = false
    st.grinch.clip = 'Grinch_Hop_In'
    st.grinch.clipSpeed = 1.25 / hopSpan // Exact 1.25s Blender clip finishes squarely on SleighRide F1!
    st.grinch.x = THREE.MathUtils.lerp(SNEAK_P3[0], seatX, uFlight)
    st.grinch.y = THREE.MathUtils.lerp(SNEAK_P3[1], seatY, uFlight) + arcY
    st.grinch.z = THREE.MathUtils.lerp(SNEAK_P3[2], seatZ, uFlight)
    st.grinch.yaw = lerpAngle(yawStart, 0.0, smootherstep(0.45, 0.96, uHop))
  } else {
    // Beat 3+: Seamlessly locked into live `Grinch_Seat_Anchor` world transform (ZERO unmount!)
    st.grinch.mountedOnSeat = true
    st.grinch.clip = 'Grinch_SleighRide'
    st.grinch.clipSpeed = 1.0
  }

  // 4. Santa choreography: Sipping Coffee -> Comic Startled Shock & Cup Drop -> Open-Curb Sprint to Chase!
  st.santa.override = true
  if (t < 1.72) {
    // Still happily sipping coffee outside Yuki Cafe while Grinch sneaks past & vaults in!
    st.santa.clip = 'Santa_Coffee_Idle'
    st.santa.clipSpeed = 1.0
    st.santa.x = PARKED_SANTA_POS[0]
    st.santa.y = PARKED_SANTA_POS[1]
    st.santa.z = PARKED_SANTA_POS[2]
    st.santa.yaw = PARKED_SANTA_YAW
    st.santa.coffeeCupMode = 'held'
  } else if (t < 2.24) {
    // Punchy startled shock hop & fist shake! Boots stay anchored to scrolling Yuki Cafe sidewalk (ZERO moonwalking!)
    const uTurn = smootherstep(1.72, 2.2, t)
    st.santa.clip = 'Santa_Startled_Chase'
    st.santa.clipSpeed = 1.85
    st.santa.x = PARKED_SANTA_POS[0] + 0.22 * uTurn
    st.santa.y = PARKED_SANTA_POS[1]
    // Drifts cleanly backward with the accelerating sidewalk so boots never slide on the snow!
    st.santa.z = PARKED_SANTA_POS[2] - st.scrollAccum
    st.santa.yaw = lerpAngle(PARKED_SANTA_YAW, 0.64, uTurn)
    // Detach the Yuki Cafe mug right at the apex of Santa's startled hand fling!
    st.santa.coffeeCupMode = t < 1.82 ? 'held' : 'dropped'
  } else {
    // Full heroic sprint off the open crosswalk curb diagonally into exact center lane `(-0.05, 0, targetSantaZ)`!
    const uSprint = smootherstep(2.24, INTRO_DURATION, t)
    const startX = PARKED_SANTA_POS[0] + 0.22
    const sx = THREE.MathUtils.lerp(startX, -0.05, uSprint)
    // Step smoothly down off the 0.14m curb right as Santa crosses the open curb edge (`x = -5.05..-4.45`)!
    const curbStep = smootherstep(-5.05, -4.45, sx)
    const sy = PARKED_SANTA_POS[1] * (1 - curbStep)
    // Smooth Z convergence: continues gliding from Yuki Cafe sidewalk into exact 5.50m chase spacing
    const uZ = smootherstep(2.24, INTRO_DURATION, t)
    const zAtStart = PARKED_SANTA_POS[2] - st.scrollAccum * (1 - uZ)
    const sz = THREE.MathUtils.lerp(zAtStart, targetSantaZ, uZ)

    // Aim Santa naturally along his diagonal sprint off the curb, then straighten smoothly to 0!
    const sprintHeading = Math.atan2(-0.05 - startX, 5.2) * Math.sin(Math.PI * uSprint)
    st.santa.clip = 'Santa_Run'
    st.santa.clipSpeed = 1.12
    st.santa.x = sx
    st.santa.y = sy
    st.santa.z = sz
    st.santa.yaw = lerpAngle(0.64 * (1 - uSprint) + sprintHeading * 0.55, 0.0, smootherstep(0.74, 1.0, uSprint))
    st.santa.coffeeCupMode = 'dropped'
  }

  // 5. Silky C² single-take camera sweep: Menu Yuki Cafe shot -> subtle heist push -> exact Play Camera!
  //    Uses two smooth blended weights so camera lingers slightly on Grinch's vault before sweeping wide!
  const uCamPos = smootherstep(0.35, INTRO_DURATION, t)
  const uCamTarget = smootherstep(0.65, INTRO_DURATION, t)
  const heistPulse = Math.sin(Math.PI * smootherstep(0.25, 2.25, t))

  st.camera.active = true
  st.camera.pos[0] = THREE.MathUtils.lerp(MENU_CAMERA_POS[0], PLAY_CAMERA_POS[0], uCamPos) - 0.35 * heistPulse
  st.camera.pos[1] = THREE.MathUtils.lerp(MENU_CAMERA_POS[1], PLAY_CAMERA_POS[1], uCamPos) - 0.08 * heistPulse
  st.camera.pos[2] = THREE.MathUtils.lerp(MENU_CAMERA_POS[2], PLAY_CAMERA_POS[2], uCamPos) - 0.25 * heistPulse
  st.camera.target[0] = THREE.MathUtils.lerp(MENU_CAMERA_TARGET[0], PLAY_CAMERA_TARGET[0], uCamTarget)
  st.camera.target[1] = THREE.MathUtils.lerp(MENU_CAMERA_TARGET[1], PLAY_CAMERA_TARGET[1], uCamTarget)
  st.camera.target[2] = THREE.MathUtils.lerp(MENU_CAMERA_TARGET[2], PLAY_CAMERA_TARGET[2], uCamTarget)
  st.camera.fov = THREE.MathUtils.lerp(MENU_CAMERA_FOV, PLAY_CAMERA_FOV, uCamPos)

  if (t >= INTRO_DURATION) {
    st.completed = true
  }
}
