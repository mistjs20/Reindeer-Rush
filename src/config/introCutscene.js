import * as THREE from 'three'

/**
 * Subway-Surfers-style zero-cut opening heist choreography for Yuki Cafe (`city` biome).
 *
 * All transforms are computed into a single pre-allocated mutable `introState` object
 * inside one `useFrame` director pass — ZERO per-frame allocations, ZERO React re-renders,
 * and 100.00% frame-accurate synchronization between Environment scroll, Camera, Grinch,
 * Reindeer & Sleigh, Santa, and Santa's dropped Yuki Cafe coffee cup!
 */

export const INTRO_DURATION = 7.3

// Beat timeline (seconds):
// - 0.00..2.15: Grinch creeps slowly on tiptoes off the OPPOSITE (+X) curb into mid-road!
// - 2.15..3.05: Classic Chuck Jones mid-road FREEZE — peeks at Santa, flashes 4th-wall grin!
// - 3.05..4.35: Brisk mischievous tiptoe scurry across remaining lane to road-side of sleigh!
// - 4.35..4.95: Coiled crouch -> joyful tucked mid-air vault over sleigh rail into driver seat!
// - 4.95..7.30: Reindeer peel-out S-curve + Santa startled cup-drop & curved crosswalk sprint!
const T_PEEK_START = 2.15
const T_SCURRY_START = 3.05
const T_HOP_START = 4.35
const T_LAUNCH = 4.95
const T_SPEED_RAMP = 1.2 // Road reaches exact targetCartSpeed by t = 6.15s
const T_SLEIGH_MERGE_END = 7.12 // Sleigh finishes straightening into center lane 0.18s before handoff
const T_SANTA_SPRINT_START = 5.45 // Santa launches off curb right after startled cup-drop

// Exact parked hero coordinates on Yuki City Tile 0 (`scrollOffset = 0`):
// - Yuki Cafe doorway is at (-7.375, 0.14, -1.12), striped awning & window at (-7.375, 0.14, +0.30..+2.05)
// - Open guardrail gap on BOTH curbs spans z in [-2.90, +2.90] (zero railing obstacles!)
export const PARKED_SANTA_POS = [-5.78, 0.14, -1.78]
export const PARKED_SANTA_YAW = 1.12 // ~64 deg: 3/4 view toward camera & cafe plaza!

export const PARKED_SLEIGH_POS = [-3.05, 0.0, 2.35]
export const PARKED_SLEIGH_YAW = 0.0

// Grinch starts on the OPPOSITE (+X) snowy sidewalk curb right at the zebra crosswalk edge,
// completely clear of the near guardrail and across all 3 lanes from Santa!
export const PARKED_GRINCH_POS = [5.1, 0.14, 0.65]
export const PARKED_GRINCH_YAW = -1.32 // ~-76 deg: crisp 3/4 profile facing across crosswalk toward sleigh!

// Ground-space Bezier takeoff handle for Santa: points at +65.8 deg straight off the curb through
// the dead center of the open crosswalk gap (z in [-2.90, +2.90]) before sweeping into center lane!
const SANTA_LAUNCH_P1 = [-2.6, -0.35]
const SANTA_LAUNCH_YAW = Math.atan2(
  SANTA_LAUNCH_P1[0] - PARKED_SANTA_POS[0],
  SANTA_LAUNCH_P1[1] - PARKED_SANTA_POS[2],
)

// Exact relative seat offset of Grinch_Seat_Anchor inside ReindeerSleighModel
export const SLEIGH_SEAT_LOCAL_OFFSET = [-0.001, 0.174, 0.34]

// Main Menu Establishing Camera:
// Left ~32% leaves dark snowy street behind MainMenu cards; center showcases Reindeer,
// Parked Sleigh & Santa sipping coffee outside Yuki Cafe; right foreground frames Grinch
// scheming on the OPPOSITE snowy sidewalk curb across the 3-lane road!
export const MENU_CAMERA_POS = [8.5, 3.05, 9.6]
export const MENU_CAMERA_TARGET = [-1.6, 0.95, 2.4]
export const MENU_CAMERA_FOV = 50

// Subtle mid-crossing camera staging point so the viewer gets a front-row view of Grinch's
// Chuck Jones sneaky walk, mid-road freeze grin, and sleigh vault before sweeping to Play Camera!
const HEIST_CAMERA_POS = [6.35, 2.48, 7.65]
const HEIST_CAMERA_TARGET = [-0.95, 0.92, 1.75]

// Gameplay default chase camera (exact match to ModelShowcaseScene.jsx)
export const PLAY_CAMERA_POS = [6.29, 2.56, 5.6]
export const PLAY_CAMERA_TARGET = [-0.5, 1.0, -0.1]
export const PLAY_CAMERA_FOV = 50

// Two-stage cubic Bezier sneak path crossing ALL 3 lanes straight across the white zebra crosswalk
// from the opposite (+X) sidewalk curb right up to the road-facing (+X) side of the parked sleigh!
// Stage A (0.00..2.15s): Opposite curb (+5.10, +0.65) -> mid-road zebra crosswalk (+1.25, +1.35)
const SNEAK_A_P0 = [5.1, 0.14, 0.65]
const SNEAK_A_P1 = [3.85, 0.0, 0.86]
const SNEAK_A_P2 = [2.55, 0.0, 1.12]
const SNEAK_A_P3 = [1.25, 0.0, 1.35]

// Stage B (3.05..4.35s): Mid-road (+1.25, +1.35) -> road-side sleigh vault takeoff (-2.16, +2.40)
const SNEAK_B_P0 = [1.25, 0.0, 1.35]
const SNEAK_B_P1 = [0.1, 0.0, 1.66]
const SNEAK_B_P2 = [-1.05, 0.0, 2.08]
const SNEAK_B_P3 = [-2.16, 0.0, 2.4]

// Grinch_Sneak_Walk has 40 frames (1.667s at 24fps) covering 1.18m per 2-step cycle -> 0.708 m/s at 1.0x!
const GRINCH_WALK_BASE_SPEED = 1.18 / (40 / 24)

function smoothstep01(u) {
  const t = Math.max(0, Math.min(1, u))
  return t * t * (3 - 2 * t)
}

function smootherstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)))
  return t * t * t * (t * (t * 6 - 15) + 10)
}

// Exact analytical road-scroll integral S(t) = integral_0^t roadSpeed(tau) dtau
// (matches EnvironmentModel's scroll to floating-point precision so hooves & boots NEVER slip!)
function evalRoadScroll(t, targetSpeed) {
  if (t <= T_LAUNCH) return 0
  if (t <= T_LAUNCH + T_SPEED_RAMP) {
    const u = (t - T_LAUNCH) / T_SPEED_RAMP
    return targetSpeed * T_SPEED_RAMP * u * u * u * (1 - 0.5 * u)
  }
  return targetSpeed * (0.5 * T_SPEED_RAMP + (t - (T_LAUNCH + T_SPEED_RAMP)))
}

function evalRoadSpeed(t, targetSpeed) {
  if (t <= T_LAUNCH) return 0
  if (t >= T_LAUNCH + T_SPEED_RAMP) return targetSpeed
  return targetSpeed * smoothstep01((t - T_LAUNCH) / T_SPEED_RAMP)
}

function evalCubicBezier1D(p0, p1, p2, p3, t) {
  const u = 1 - t
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
}

function evalCubicBezierDeriv1D(p0, p1, p2, p3, t) {
  const u = 1 - t
  return 3 * u * u * (p1 - p0) + 6 * u * t * (p2 - p1) + 3 * t * t * (p3 - p2)
}

function evalCubicBezierSecondDeriv1D(p0, p1, p2, p3, t) {
  const u = 1 - t
  return 6 * u * (p2 - 2 * p1 + p0) + 6 * t * (p3 - 2 * p2 + p1)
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
      step4: false,
      step5: false,
      step6: false,
      step7: false,
      step8: false,
      step9: false,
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
      clipSpeed: 1,
      x: 0,
      y: 0,
      z: 0.6,
      yaw: 0,
      velX: 0,
      accelX: 0,
      leanG: 0,
      driftSlip: 0,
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
      bank: 0,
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
  f.step4 = false
  f.step5 = false
  f.step6 = false
  f.step7 = false
  f.step8 = false
  f.step9 = false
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
    st.sleigh.clipSpeed = 1
    st.sleigh.velX = 0
    st.sleigh.accelX = 0
    st.sleigh.leanG = 0
    st.sleigh.driftSlip = 0
    st.grinch.override = false
    st.grinch.mountedOnSeat = true
    st.grinch.clip = 'Grinch_SleighRide'
    st.grinch.clipSpeed = 1
    st.santa.override = false
    st.santa.clip = 'Santa_Run'
    st.santa.clipSpeed = 1
    st.santa.bank = 0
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
    st.sleigh.clipSpeed = 1
    st.sleigh.x = PARKED_SLEIGH_POS[0]
    st.sleigh.y = PARKED_SLEIGH_POS[1]
    st.sleigh.z = PARKED_SLEIGH_POS[2]
    st.sleigh.yaw = PARKED_SLEIGH_YAW
    st.sleigh.velX = 0
    st.sleigh.accelX = 0
    st.sleigh.leanG = 0
    st.sleigh.driftSlip = 0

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
    st.santa.bank = 0
    st.santa.coffeeCupMode = 'held'
    return
  }

  // --- ACTIVE HEIST INTRO TIMELINE (`t` in [0, INTRO_DURATION]) ---
  const prevScroll = st.scrollAccum
  st.time = Math.min(INTRO_DURATION, st.time + dt)
  const t = st.time

  // Fire exact beat-synced audio stings once per intro!
  // Beat 1 (6 slow deliberate tiptoe plucks) -> silent mid-road freeze suspense ->
  // Beat 3 (4 quicker playful scurry plucks) -> Vault Boing -> Sleigh Peel-Out -> Startled Santa!
  const af = st.audioFired
  if (onSoundEvent) {
    if (!af.step0 && t >= 0.14) {
      af.step0 = true
      onSoundEvent('tiptoe', 0)
    }
    if (!af.step1 && t >= 0.48) {
      af.step1 = true
      onSoundEvent('tiptoe', 1)
    }
    if (!af.step2 && t >= 0.82) {
      af.step2 = true
      onSoundEvent('tiptoe', 2)
    }
    if (!af.step3 && t >= 1.16) {
      af.step3 = true
      onSoundEvent('tiptoe', 3)
    }
    if (!af.step4 && t >= 1.50) {
      af.step4 = true
      onSoundEvent('tiptoe', 0)
    }
    if (!af.step5 && t >= 1.84) {
      af.step5 = true
      onSoundEvent('tiptoe', 1)
    }
    if (!af.step6 && t >= 3.16) {
      af.step6 = true
      onSoundEvent('tiptoe', 0)
    }
    if (!af.step7 && t >= 3.45) {
      af.step7 = true
      onSoundEvent('tiptoe', 1)
    }
    if (!af.step8 && t >= 3.74) {
      af.step8 = true
      onSoundEvent('tiptoe', 2)
    }
    if (!af.step9 && t >= 4.03) {
      af.step9 = true
      onSoundEvent('tiptoe', 3)
    }
    if (!af.hop && t >= T_HOP_START + 0.10) {
      af.hop = true
      onSoundEvent('hop', 0)
    }
    if (!af.peelOut && t >= T_LAUNCH) {
      af.peelOut = true
      onSoundEvent('peelOut', 0)
    }
    if (!af.startled && t >= T_LAUNCH + 0.06) {
      af.startled = true
      onSoundEvent('startled', 0)
    }
  }

  // 1. Exact ground-locked road scroll: stationary during Grinch's cross-road sneak & vault (0..4.95s),
  //    then brisk C¹ launch to full `targetCartSpeed` by t = 6.15s with ZERO framerate slip!
  const S = evalRoadScroll(t, targetCartSpeed)
  st.scrollAccum = S
  st.roadSpeed = dt > 1e-6 ? Math.max(0, (S - prevScroll) / dt) : evalRoadSpeed(t, targetCartSpeed)
  st.giftsEnabled = t >= T_LAUNCH + 0.90
  st.sleighShakeScale = smootherstep(T_LAUNCH - 0.04, T_LAUNCH + 0.52, t)

  // 2. Reindeer & Sleigh choreography: true ground-space S-curve merge!
  //    X is parameterized directly as a smooth function of ground Z (`sigma`), so `yaw = atan2(dX/dZ, 1)`
  //    is IDENTICALLY tangent to the sleigh's real ground velocity at every frame — ZERO crab-sliding!
  st.sleigh.override = true
  if (t < T_LAUNCH) {
    st.sleigh.clip = 'Sleigh_Idle'
    st.sleigh.clipSpeed = 1.0
    st.sleigh.x = PARKED_SLEIGH_POS[0]
    st.sleigh.y = PARKED_SLEIGH_POS[1]
    st.sleigh.z = PARKED_SLEIGH_POS[2]
    st.sleigh.yaw = 0
    st.sleigh.velX = 0
    st.sleigh.accelX = 0
    st.sleigh.leanG = 0
    st.sleigh.driftSlip = 0
  } else if (t < T_SLEIGH_MERGE_END) {
    const Ts = T_SLEIGH_MERGE_END - T_LAUNCH
    const u = Math.max(0, Math.min(1, (t - T_LAUNCH) / Ts))
    const S_slEnd = evalRoadScroll(T_SLEIGH_MERGE_END, targetCartSpeed)
    const Z0 = PARKED_SLEIGH_POS[2]
    const Z1 = targetCartZ + S_slEnd
    const dZ = Math.max(2.5, Z1 - Z0)
    const V = Math.max(1.5, targetCartSpeed)

    // Strictly-forward cubic Hermite in ground Z: Vz(0) = 0 (parked) -> Vz(1) = V (full chase speed!)
    const Zg = Z0 + (3 * u * u - 2 * u * u * u) * dZ + (u * u * u - u * u) * (V * Ts)
    const Vz = Math.max(0, (6 * u * (1 - u) * dZ + (3 * u * u - 2 * u) * (V * Ts)) / Ts)
    const Az = ((6 - 12 * u) * dZ + (6 * u - 2) * (V * Ts)) / (Ts * Ts)

    // Smooth S-curve X(sigma) as a pure function of forward ground progress `sigma` in [0, 1]
    const sig = Math.max(0, Math.min(1, (Zg - Z0) / dZ))
    const dX = 0.0 - PARKED_SLEIGH_POS[0]
    const X = PARKED_SLEIGH_POS[0] + dX * (3 * sig * sig - 2 * sig * sig * sig)
    const dXdZ = (dX / dZ) * 6 * sig * (1 - sig)
    const d2XdZ2 = (dX / (dZ * dZ)) * (6 - 12 * sig)

    const vx = dXdZ * Vz
    const ax = d2XdZ2 * Vz * Vz + dXdZ * Az
    const groundSpd = Math.hypot(vx, Vz)

    st.sleigh.clip = 'Sleigh_Drive'
    // Reindeer gallop accelerates smoothly from curb launch into full cruising stride
    st.sleigh.clipSpeed = THREE.MathUtils.clamp(0.58 + 0.42 * (groundSpd / V), 0.58, 1.05)
    st.sleigh.x = X
    st.sleigh.y = 0.0
    st.sleigh.z = Zg - S
    st.sleigh.yaw = Math.atan2(dXdZ, 1)
    st.sleigh.velX = vx
    st.sleigh.accelX = ax
    // Outward centrifugal G drives Grinch's authentic turn lean & gift stack sway during the merge!
    st.sleigh.leanG = THREE.MathUtils.clamp(-ax / 18.0, -0.78, 0.78)
    st.sleigh.driftSlip = THREE.MathUtils.clamp(Math.abs(vx) / 6.5, 0, 1)
  } else {
    // Final 0.18s composure lock straight down the center lane before gameplay handoff
    st.sleigh.clip = 'Sleigh_Drive'
    st.sleigh.clipSpeed = 1.0
    st.sleigh.x = 0.0
    st.sleigh.y = 0.0
    st.sleigh.z = targetCartZ
    st.sleigh.yaw = 0
    st.sleigh.velX = 0
    st.sleigh.accelX = 0
    st.sleigh.leanG = 0
    st.sleigh.driftSlip = 0
  }

  // 3. Grinch choreography:
  //    Beat 1: Deliberate Chuck Jones tiptoe creep off opposite (+X) curb into mid-road!
  //    Beat 2: Mid-road FREEZE — peeks at Santa & flashes wicked 4th-wall grin at camera!
  //    Beat 3: Brisk mischievous tiptoe scurry across top lane straight up to the sleigh!
  //    Beat 4: Coiled crouch -> tucked mid-air vault over road-side sleigh wall into seat!
  //    Beat 5: Locked 1:1 to `Grinch_Seat_Anchor` running his normal `Grinch_SleighRide` loop!
  st.grinch.override = true
  if (t < T_PEEK_START) {
    const durA = T_PEEK_START
    const uRaw = Math.max(0, Math.min(1, t / durA))
    // Smooth ease-in off curb -> steady creeping stride -> crisp stealth stop into mid-road freeze
    const uWalk = smoothstep01(uRaw)
    const duDt = (6 * uRaw * (1 - uRaw)) / durA
    const gx = evalCubicBezier1D(SNEAK_A_P0[0], SNEAK_A_P1[0], SNEAK_A_P2[0], SNEAK_A_P3[0], uWalk)
    const gz = evalCubicBezier1D(SNEAK_A_P0[2], SNEAK_A_P1[2], SNEAK_A_P2[2], SNEAK_A_P3[2], uWalk)
    const dgx = evalCubicBezierDeriv1D(SNEAK_A_P0[0], SNEAK_A_P1[0], SNEAK_A_P2[0], SNEAK_A_P3[0], uWalk)
    const dgz = evalCubicBezierDeriv1D(SNEAK_A_P0[2], SNEAK_A_P1[2], SNEAK_A_P2[2], SNEAK_A_P3[2], uWalk)
    const walkYaw = Math.atan2(dgx, dgz)
    // Step smoothly down off the 0.14m opposite sidewalk curb onto the snowy road (`x = 4.95 -> 4.55`)!
    const curbRemain = smootherstep(4.55, 4.95, gx)
    const gy = 0.14 * curbRemain
    // Exact stride-locked clip speed so planted tiptoes NEVER skate on the asphalt!
    const worldSpeed = Math.hypot(dgx, dgz) * duDt
    const strideRate = THREE.MathUtils.clamp(worldSpeed / GRINCH_WALK_BASE_SPEED, 1.45, 2.85)

    st.grinch.mountedOnSeat = false
    st.grinch.clip = 'Grinch_Sneak_Walk'
    st.grinch.clipSpeed = strideRate
    st.grinch.x = gx
    st.grinch.y = gy
    st.grinch.z = gz
    st.grinch.yaw = walkYaw
  } else if (t < T_SCURRY_START) {
    // Beat 2: Mid-road FREEZE (`Grinch_Sneak_Peek`) — balanced on one tiptoe right on the crosswalk,
    // peeking toward Santa then opening ~32 deg toward the camera so his wicked 4th-wall grin shines!
    const peekDur = T_SCURRY_START - T_PEEK_START
    const uPeek = Math.max(0, Math.min(1, (t - T_PEEK_START) / peekDur))
    const dgx = SNEAK_B_P1[0] - SNEAK_B_P0[0]
    const dgz = SNEAK_B_P1[2] - SNEAK_B_P0[2]
    const baseYaw = Math.atan2(dgx, dgz)
    const camOpen = smootherstep(0.38, 0.62, uPeek) * (1 - smootherstep(0.80, 0.98, uPeek))

    st.grinch.mountedOnSeat = false
    st.grinch.clip = 'Grinch_Sneak_Peek'
    st.grinch.clipSpeed = 1.0 / peekDur // Exact 24f (1.0s) clip completes right on cue!
    st.grinch.x = SNEAK_A_P3[0]
    st.grinch.y = 0.0
    st.grinch.z = SNEAK_A_P3[2]
    st.grinch.yaw = baseYaw + 0.56 * camOpen
  } else if (t < T_HOP_START) {
    // Beat 3: "Coast is clear!" — brisk playful tiptoe scurry across remaining lane right up to sleigh!
    const durB = T_HOP_START - T_SCURRY_START
    const uRaw = Math.max(0, Math.min(1, (t - T_SCURRY_START) / durB))
    const uWalk = smoothstep01(uRaw)
    const duDt = (6 * uRaw * (1 - uRaw)) / durB
    const gx = evalCubicBezier1D(SNEAK_B_P0[0], SNEAK_B_P1[0], SNEAK_B_P2[0], SNEAK_B_P3[0], uWalk)
    const gz = evalCubicBezier1D(SNEAK_B_P0[2], SNEAK_B_P1[2], SNEAK_B_P2[2], SNEAK_B_P3[2], uWalk)
    const dgx = evalCubicBezierDeriv1D(SNEAK_B_P0[0], SNEAK_B_P1[0], SNEAK_B_P2[0], SNEAK_B_P3[0], uWalk)
    const dgz = evalCubicBezierDeriv1D(SNEAK_B_P0[2], SNEAK_B_P1[2], SNEAK_B_P2[2], SNEAK_B_P3[2], uWalk)
    const walkYaw = Math.atan2(dgx, dgz)
    // Pivot eagerly toward the sleigh bench during the final 0.22s before leaping!
    const faceSeat = smootherstep(0.82, 1.0, uRaw)
    const yawToSeat = Math.atan2(
      PARKED_SLEIGH_POS[0] + SLEIGH_SEAT_LOCAL_OFFSET[0] - gx,
      PARKED_SLEIGH_POS[2] + SLEIGH_SEAT_LOCAL_OFFSET[2] - gz,
    )
    const worldSpeed = Math.hypot(dgx, dgz) * duDt
    const strideRate = THREE.MathUtils.clamp(worldSpeed / GRINCH_WALK_BASE_SPEED, 1.85, 3.65)

    st.grinch.mountedOnSeat = false
    st.grinch.clip = 'Grinch_Sneak_Walk'
    st.grinch.clipSpeed = strideRate
    st.grinch.x = gx
    st.grinch.y = 0.0
    st.grinch.z = gz
    st.grinch.yaw = lerpAngle(walkYaw, yawToSeat, faceSeat)
  } else if (t < T_LAUNCH) {
    // Beat 4: Coiled anticipation crouch -> high parabolic leap cleanly over the road-side sleigh wall!
    const hopSpan = T_LAUNCH - T_HOP_START
    const uHop = Math.max(0, Math.min(1, (t - T_HOP_START) / hopSpan))
    const uFlight = smootherstep(0.14, 0.94, uHop)
    const seatX = st.sleigh.x + SLEIGH_SEAT_LOCAL_OFFSET[0]
    const seatY = st.sleigh.y + SLEIGH_SEAT_LOCAL_OFFSET[1]
    const seatZ = st.sleigh.z + SLEIGH_SEAT_LOCAL_OFFSET[2]
    const arcY = 1.08 * Math.sin(Math.PI * uFlight)
    const yawStart = Math.atan2(seatX - SNEAK_B_P3[0], seatZ - SNEAK_B_P3[2])

    st.grinch.mountedOnSeat = false
    st.grinch.clip = 'Grinch_Hop_In'
    st.grinch.clipSpeed = 1.25 / hopSpan // Exact 1.25s Blender clip lands squarely on SleighRide F1!
    st.grinch.x = THREE.MathUtils.lerp(SNEAK_B_P3[0], seatX, uFlight)
    st.grinch.y = THREE.MathUtils.lerp(SNEAK_B_P3[1], seatY, uFlight) + arcY
    st.grinch.z = THREE.MathUtils.lerp(SNEAK_B_P3[2], seatZ, uFlight)
    st.grinch.yaw = lerpAngle(yawStart, 0.0, smootherstep(0.42, 0.96, uHop))
  } else {
    // Beat 5+: Seamlessly locked into live `Grinch_Seat_Anchor` running normal `Grinch_SleighRide`!
    st.grinch.mountedOnSeat = true
    st.grinch.clip = 'Grinch_SleighRide'
    st.grinch.clipSpeed = 1.0
  }

  // 4. Santa choreography: Sipping Coffee -> Startled Cup Drop -> Ground-Space Curved Sprint!
  //    Uses a true 2D ground-space cubic Bezier `(X(s), Z_ground(s))` starting along Santa's
  //    exact sidewalk facing (+65.8 deg) through the open crosswalk gap and banking smoothly onto
  //    `0 deg` in the center lane — Santa ALWAYS faces 100% along his real stride direction!
  st.santa.override = true
  if (t < T_LAUNCH) {
    // Still happily sipping coffee outside Yuki Cafe while Grinch sneaks past & vaults in!
    st.santa.clip = 'Santa_Coffee_Idle'
    st.santa.clipSpeed = 1.0
    st.santa.x = PARKED_SANTA_POS[0]
    st.santa.y = PARKED_SANTA_POS[1]
    st.santa.z = PARKED_SANTA_POS[2]
    st.santa.yaw = PARKED_SANTA_YAW
    st.santa.bank = 0
    st.santa.coffeeCupMode = 'held'
  } else if (t < T_SANTA_SPRINT_START) {
    // Punchy startled shock hop & fist shake! Boots stay 100% locked to the scrolling sidewalk!
    const uTurn = smootherstep(T_LAUNCH, T_SANTA_SPRINT_START, t)
    st.santa.clip = 'Santa_Startled_Chase'
    st.santa.clipSpeed = 1.85
    st.santa.x = PARKED_SANTA_POS[0]
    st.santa.y = PARKED_SANTA_POS[1]
    st.santa.z = PARKED_SANTA_POS[2] - S
    // Pivot seamlessly into the exact crosswalk sprint launch vector (+65.8 deg)
    st.santa.yaw = lerpAngle(PARKED_SANTA_YAW, SANTA_LAUNCH_YAW, uTurn)
    st.santa.bank = 0
    // Detach the Yuki Cafe mug right at the apex of Santa's startled hand fling!
    st.santa.coffeeCupMode = t < T_LAUNCH + 0.10 ? 'held' : 'dropped'
  } else {
    const Tsa = INTRO_DURATION - T_SANTA_SPRINT_START
    const u = Math.max(0, Math.min(1, (t - T_SANTA_SPRINT_START) / Tsa))
    // Explosive sprinter takeoff (s'(0) = 0.45) -> heroic catch-up -> exact chase speed (s'(1) = 1.0)
    const s = 0.45 * u + 1.1 * u * u - 0.55 * u * u * u
    const dsdt = (0.45 + 2.2 * u - 1.65 * u * u) / Tsa

    const S_end = evalRoadScroll(INTRO_DURATION, targetCartSpeed)
    const V = Math.max(1.5, targetCartSpeed)
    const P0x = PARKED_SANTA_POS[0]
    const P0z = PARKED_SANTA_POS[2]
    const P1x = SANTA_LAUNCH_P1[0]
    const P1z = SANTA_LAUNCH_P1[1]
    const P3x = -0.05
    const P3z = targetSantaZ + S_end
    const P2x = -0.05
    const P2z = Math.max(P1z + 0.6, P3z - (V * Tsa) / 3)

    const sx = evalCubicBezier1D(P0x, P1x, P2x, P3x, s)
    const szGround = evalCubicBezier1D(P0z, P1z, P2z, P3z, s)
    const dXds = evalCubicBezierDeriv1D(P0x, P1x, P2x, P3x, s)
    const dZds = evalCubicBezierDeriv1D(P0z, P1z, P2z, P3z, s)
    const d2Xds2 = evalCubicBezierSecondDeriv1D(P0x, P1x, P2x, P3x, s)
    const d2Zds2 = evalCubicBezierSecondDeriv1D(P0z, P1z, P2z, P3z, s)

    // Step smoothly down off the 0.14m curb right as Santa clears the open crosswalk curb edge!
    const curbStep = smootherstep(-5.15, -4.55, sx)
    const sy = PARKED_SANTA_POS[1] * (1 - curbStep)

    // Exact ground-path heading & subtle centripetal lean into his right-hand cornering arc!
    const pathYaw = Math.atan2(dXds, dZds)
    const speedSq = Math.max(1e-4, dXds * dXds + dZds * dZds)
    const yawRate = ((dZds * d2Xds2 - dXds * d2Zds2) / speedSq) * dsdt
    const bankEnv = smoothstep01(u / 0.12) * smoothstep01((1 - u) / 0.22)
    const cornerBank = THREE.MathUtils.clamp(-0.13 * yawRate, -0.12, 0.12) * bankEnv

    st.santa.clip = 'Santa_Run'
    st.santa.clipSpeed = 1.0
    st.santa.x = sx
    st.santa.y = sy
    st.santa.z = szGround - S
    st.santa.yaw = pathYaw
    st.santa.bank = cornerBank
    st.santa.coffeeCupMode = 'dropped'
  }

  // 5. Silky C² single-take camera sweep:
  //    Menu Opposite-Curb Shot -> gentle heist dolly-in tracking Grinch's sneaky crossing & mid-road grin
  //    -> seamless wide sweep straight into exact Play Camera at t = 7.30s!
  const uToHeist = smootherstep(0.15, T_HOP_START, t)
  const uToPlay = smootherstep(T_HOP_START - 0.15, INTRO_DURATION, t)

  const midPosX = THREE.MathUtils.lerp(MENU_CAMERA_POS[0], HEIST_CAMERA_POS[0], uToHeist)
  const midPosY = THREE.MathUtils.lerp(MENU_CAMERA_POS[1], HEIST_CAMERA_POS[1], uToHeist)
  const midPosZ = THREE.MathUtils.lerp(MENU_CAMERA_POS[2], HEIST_CAMERA_POS[2], uToHeist)
  const midTgtX = THREE.MathUtils.lerp(MENU_CAMERA_TARGET[0], HEIST_CAMERA_TARGET[0], uToHeist)
  const midTgtY = THREE.MathUtils.lerp(MENU_CAMERA_TARGET[1], HEIST_CAMERA_TARGET[1], uToHeist)
  const midTgtZ = THREE.MathUtils.lerp(MENU_CAMERA_TARGET[2], HEIST_CAMERA_TARGET[2], uToHeist)

  st.camera.active = true
  st.camera.pos[0] = THREE.MathUtils.lerp(midPosX, PLAY_CAMERA_POS[0], uToPlay)
  st.camera.pos[1] = THREE.MathUtils.lerp(midPosY, PLAY_CAMERA_POS[1], uToPlay)
  st.camera.pos[2] = THREE.MathUtils.lerp(midPosZ, PLAY_CAMERA_POS[2], uToPlay)
  st.camera.target[0] = THREE.MathUtils.lerp(midTgtX, PLAY_CAMERA_TARGET[0], uToPlay)
  st.camera.target[1] = THREE.MathUtils.lerp(midTgtY, PLAY_CAMERA_TARGET[1], uToPlay)
  st.camera.target[2] = THREE.MathUtils.lerp(midTgtZ, PLAY_CAMERA_TARGET[2], uToPlay)
  st.camera.fov = THREE.MathUtils.lerp(MENU_CAMERA_FOV, PLAY_CAMERA_FOV, uToPlay)

  if (t >= INTRO_DURATION) {
    st.completed = true
  }
}
