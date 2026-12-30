/**
 * Pure, zero-allocation-friendly Traffic Choreography Director & Exact-Trajectory
 * Multi-Lane Sleigh Corridor Planner for Reindeer Rush.
 *
 * Designed around two core endless-runner invariants:
 *  1. Traffic feels consistently lively, varied, and readable (side-by-side 2-car walls,
 *     diagonal slaloms, same-lane convoys, split gates, and fast solo cruisers) while
 *     ALWAYS guaranteeing a solvable corridor for Santa and never starving the vehicle pool.
 *  2. The Reindeer + Sleigh Auto-Dodge AI forward-simulates the EXACT 2nd-order lateral spring
 *     ODE of `ReindeerSleighModel.jsx` from live `(x, velX)` against EVERY nearby vehicle's
 *     true 3D visual envelope (including Blender drift width) across all 3 candidate lanes.
 *     This mathematically eliminates cross-over clipping on 2-vehicle side-by-side waves,
 *     prevents 1-frame side-blocking traps, and commits smoothly ONCE per wave!
 */

export const TRAFFIC_LANES = [-1, 0, 1]

// Sleigh longitudinal & lateral physical/visual safety envelopes relative to `cartZ`.
// Measured directly against `reindeer-sleigh.glb`:
//   Reindeer noses + antlers reach ~+3.55m, sleigh rear reaches ~-1.24m,
//   paired reindeer span +-0.75m straight and widen up to +-1.02m during `Sleigh_Lane` drift!
export const CART_FRONT_EXTENT = 3.55
export const CART_REAR_EXTENT = 1.6
export const CART_HALF_WIDTH = 0.78

const CART_VISUAL_FRONT = 3.74
const CART_VISUAL_REAR = 1.52
const CART_STRAIGHT_HALF_W = 0.88
const CART_DRIFT_HALF_W = 1.12
const VEH_LATERAL_PAD = 0.16
const COMMITTED_HYSTERESIS_PAD = 0.08 // keeps already-committed trajectory rock-steady against step phase jitter

// Must stay 1:1 synchronized with `ReindeerSleighModel.jsx` lateral spring physics!
const SLEIGH_POS_STIFFNESS = 76.0
const SLEIGH_POS_DAMPING = 14.8
const SLEIGH_MAX_LAT_VEL_BASE = 10.6

// Forward-trajectory rollout & trigger timings
const AI_HORIZON_SEC = 3.4
const SIM_DT = 0.025
const SIM_MAX_STEPS = 44 // up to 1.10s of curved spring rollout, then analytical settled check
const AI_TRIGGER_1LANE_SEC = 1.24
const AI_TRIGGER_2LANE_SEC = 2.08
const AI_URGENT_SEC = 0.96

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function pickWeighted(entries) {
  let total = 0
  for (let i = 0; i < entries.length; i += 1) {
    total += entries[i].weight
  }
  let r = Math.random() * total
  for (let i = 0; i < entries.length; i += 1) {
    r -= entries[i].weight
    if (r <= 0) return entries[i].key
  }
  return entries[entries.length - 1].key
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)]
}

/**
 * Pick a choreographed, guaranteed-solvable oncoming traffic wave tailored to the current
 * biome and live progression (`prog` in `[0, 1]` from `0m` -> `320m+`).
 *
 * Returns:
 *  - `pattern`: `'single' | 'doubleWall' | 'staggeredPair' | 'convoy' | 'splitGate'`
 *  - `spawns`: array of `{ lane, zOffset, matchWaveSpeed }`
 *  - `safe`: array of lanes guaranteed clear across this wave
 *  - `extraGapMult`: spacing multiplier (e.g. `1.32` when forcing a thrilling 2-lane sweep!)
 */
export function pickChoreographedWave({
  prevSafeLanes = TRAFFIC_LANES,
  lastPattern = null,
  distance = 0,
  isSlowBiome = false,
  nominalClosing = 10.5,
}) {
  const prog = clamp((distance || 0) / 320, 0, 1)

  // Distance-scaled pattern weights (lively right from 0m, denser multi-lane waves as speed climbs!)
  const rawWeights = isSlowBiome
    ? [
        { key: 'single', weight: 0.36 - 0.14 * prog },
        { key: 'doubleWall', weight: 0.24 + 0.1 * prog },
        { key: 'staggeredPair', weight: 0.18 + 0.06 * prog },
        { key: 'convoy', weight: 0.14 },
        { key: 'splitGate', weight: 0.08 + 0.04 * prog },
      ]
    : [
        { key: 'single', weight: 0.3 - 0.18 * prog },
        { key: 'doubleWall', weight: 0.28 + 0.12 * prog },
        { key: 'staggeredPair', weight: 0.18 + 0.06 * prog },
        { key: 'convoy', weight: 0.14 },
        { key: 'splitGate', weight: 0.1 + 0.04 * prog },
      ]

  // Soft variety dampener so identical formations don't spam back-to-back
  for (let i = 0; i < rawWeights.length; i += 1) {
    if (rawWeights[i].key === lastPattern) {
      rawWeights[i].weight *= 0.45
    }
  }

  const pattern = pickWeighted(rawWeights)

  // Candidate safe lanes categorized by how far Santa/Sleigh must shift from the previous safe corridor
  const oneStepSafe = TRAFFIC_LANES.filter((l) => prevSafeLanes.some((p) => Math.abs(p - l) <= 1))
  const twoStepSafe = TRAFFIC_LANES.filter((l) => !oneStepSafe.includes(l))

  // Prefer smooth 1-lane transitions (~84%), occasionally inviting a thrilling 2-lane sweep with extra room
  const allowTwoStep = twoStepSafe.length > 0 && Math.random() < 0.12 + 0.1 * prog
  const safePool = allowTwoStep ? twoStepSafe : oneStepSafe.length > 0 ? oneStepSafe : TRAFFIC_LANES
  const chosenSafe = pickRandom(safePool)
  const needsTwoStepSweep = !prevSafeLanes.some((p) => Math.abs(p - chosenSafe) <= 1)

  if (pattern === 'doubleWall') {
    const blocked = TRAFFIC_LANES.filter((l) => l !== chosenSafe)
    // Matched speed + tight +/-0.35m organic alignment keeps side-by-side cars cleanly paired
    // (never drifting out of sync into a messy accidental diagonal trap!)
    const jitter = (Math.random() - 0.5) * 0.7
    return {
      pattern,
      spawns: [
        { lane: blocked[0], zOffset: Math.max(0, jitter), matchWaveSpeed: true },
        { lane: blocked[1], zOffset: Math.max(0, -jitter), matchWaveSpeed: true },
      ],
      safe: [chosenSafe],
      extraGapMult: needsTwoStepSweep ? 1.32 : 1.1,
      tailExtentZ: 0.7,
    }
  }

  if (pattern === 'splitGate') {
    // Classic arcade center-thread (outer lanes -1 & +1 blocked) when Center is reachable,
    // otherwise outer sweep!
    const centerReachable = prevSafeLanes.some((p) => Math.abs(p - 0) <= 1)
    const safeLane = centerReachable && Math.random() < 0.7 ? 0 : chosenSafe
    const blocked = TRAFFIC_LANES.filter((l) => l !== safeLane)
    const twoStep = !prevSafeLanes.some((p) => Math.abs(p - safeLane) <= 1)
    return {
      pattern,
      spawns: [
        { lane: blocked[0], zOffset: 0, matchWaveSpeed: true },
        { lane: blocked[1], zOffset: 0.35, matchWaveSpeed: true },
      ],
      safe: [safeLane],
      extraGapMult: twoStep ? 1.32 : 1.08,
      tailExtentZ: 0.5,
    }
  }

  if (pattern === 'staggeredPair') {
    // Intentional rhythmic diagonal slalom: 2 cars in 2 different lanes separated by ~0.64s
    // at matched speed, leaving `chosenSafe` completely open!
    // CRITICAL FAIRNESS INVARIANT: When `chosenSafe` is an outer lane (-1 or +1), always place
    // the OUTER blocked lane FIRST (zOffset = 0) and Center lane (0) SECOND (zOffset = staggerZ).
    // That way Center never walls off an outer-lane sleigh into an inescapable corner pocket!
    const blocked = TRAFFIC_LANES.filter((l) => l !== chosenSafe)
    if (chosenSafe !== 0) {
      if (blocked[0] === 0) {
        const tmp = blocked[0]
        blocked[0] = blocked[1]
        blocked[1] = tmp
      }
    } else if (Math.random() < 0.5) {
      const tmp = blocked[0]
      blocked[0] = blocked[1]
      blocked[1] = tmp
    }
    const staggerZ = clamp(nominalClosing * (isSlowBiome ? 0.68 : 0.64), isSlowBiome ? 6.0 : 7.0, 9.8)
    return {
      pattern,
      spawns: [
        { lane: blocked[0], zOffset: 0, matchWaveSpeed: true },
        { lane: blocked[1], zOffset: staggerZ, matchWaveSpeed: true },
      ],
      safe: [chosenSafe],
      extraGapMult: needsTwoStepSweep ? 1.28 : 1.08,
      tailExtentZ: staggerZ,
    }
  }

  if (pattern === 'convoy') {
    // Two vehicles cruising in the SAME lane (~5.5-6.8m apart, matched speed) — creates rich
    // busy-boulevard density while keeping 2 full lanes open for comfortable play!
    const blockedChoices = TRAFFIC_LANES.filter((b) =>
      TRAFFIC_LANES.some((s) => s !== b && prevSafeLanes.some((p) => Math.abs(p - s) <= 1)),
    )
    const blockedLane = pickRandom(blockedChoices.length > 0 ? blockedChoices : TRAFFIC_LANES)
    const convoyGapZ = isSlowBiome ? 5.2 + Math.random() * 1.1 : 5.8 + Math.random() * 1.3
    return {
      pattern,
      spawns: [
        { lane: blockedLane, zOffset: 0, matchWaveSpeed: true },
        { lane: blockedLane, zOffset: convoyGapZ, matchWaveSpeed: true },
      ],
      safe: TRAFFIC_LANES.filter((l) => l !== blockedLane),
      extraGapMult: 0.98,
      tailExtentZ: convoyGapZ,
    }
  }

  // `single` fast solo cruiser (keeps rhythm lively without dead stretches!)
  const blockedChoices = TRAFFIC_LANES.filter((b) =>
    TRAFFIC_LANES.some((s) => s !== b && prevSafeLanes.some((p) => Math.abs(p - s) <= 1)),
  )
  const blockedLane = pickRandom(blockedChoices.length > 0 ? blockedChoices : TRAFFIC_LANES)
  return {
    pattern: 'single',
    spawns: [{ lane: blockedLane, zOffset: 0, matchWaveSpeed: false }],
    safe: TRAFFIC_LANES.filter((l) => l !== blockedLane),
    extraGapMult: 0.9,
    tailExtentZ: 0,
  }
}

/**
 * Compute distance until the next traffic wave spawns (in meters of closing travel).
 * Tight enough that the avenue always feels bustling and fun, while scaling safely with
 * chase speed so every wave remains 100% fair and readable!
 */
export function computeNextWaveGapZ({
  nominalClosing,
  distance = 0,
  isSlowBiome = false,
  tailExtentZ = 0,
  extraGapMult = 1.0,
}) {
  const prog = clamp((distance || 0) / 340, 0, 1)
  const targetSec = (isSlowBiome ? 1.48 : 1.36) - (isSlowBiome ? 0.22 : 0.28) * prog
  const minFloorZ = isSlowBiome ? 12.0 : 14.8
  const baseClearGap = Math.max(minFloorZ, nominalClosing * targetSec) * extraGapMult
  const organicJitter = Math.random() * (isSlowBiome ? 2.0 : 2.4)
  return tailExtentZ + baseClearGap + organicJitter
}

/**
 * Estimate Reindeer + Sleigh lateral crossing times matching `ReindeerSleighModel.jsx`.
 */
export function estimateSleighSwitchTimes(speed) {
  const speedBoost = Math.max(1.0, speed / 6.5)
  const scale = 1.0 / Math.sqrt(speedBoost * speedBoost * 0.72 + 0.28)
  return {
    t1: clamp(0.46 * scale, 0.24, 0.5),
    t2: clamp(0.84 * scale, 0.45, 0.88),
  }
}

/**
 * Pre-allocated reusable scratch storage for `planSleighSafeLane` (zero per-frame GC allocations!).
 */
export function createSleighPlannerScratch(maxVehicles = 48) {
  return {
    nearVehs: Array.from({ length: maxVehicles }, () => ({
      lane: 0,
      x: 0,
      z: 0,
      vClose: 0,
      halfLen: 0,
      halfW: 0,
    })),
    evalResults: [
      { firstHitT: AI_HORIZON_SEC, minSideGap: 10, settledT: 0 },
      { firstHitT: AI_HORIZON_SEC, minSideGap: 10, settledT: 0 },
      { firstHitT: AI_HORIZON_SEC, minSideGap: 10, settledT: 0 },
    ],
  }
}

/**
 * Forward-simulate the EXACT `ReindeerSleighModel.jsx` lateral spring ODE from live `(x0, vx0)`
 * toward `targetLane * laneWidth` and compute the exact `firstHitT` (seconds until ANY visual
 * overlap with ANY nearby vehicle, up to `AI_HORIZON_SEC`).
 *
 * Zero allocations — writes directly into `out`.
 */
function simulateTrajectoryToLane({
  nearVehs,
  nearCount,
  targetLane,
  x0,
  vx0,
  cartZ,
  laneWidth,
  effStiff,
  effDamp,
  maxLatVel,
  hysteresisSlack = 0,
  out,
}) {
  const targetX = targetLane * laneWidth
  const frontLimit = cartZ + CART_VISUAL_FRONT - hysteresisSlack
  const rearLimit = cartZ - CART_VISUAL_REAR + hysteresisSlack

  let x = x0
  let vx = vx0
  let t = 0
  let firstHitT = AI_HORIZON_SEC
  let minSideGap = 10.0

  // Phase 1: Step curved lateral motion (`0.025s` resolution) until settled in `targetLane`!
  for (let step = 0; step < SIM_MAX_STEPS; step += 1) {
    // Advance exact spring ODE matching `ReindeerSleighModel.jsx`
    const disp = targetX - x
    const accelX = effStiff * disp - effDamp * vx
    vx = clamp(vx + accelX * SIM_DT, -maxLatVel, maxLatVel)
    x += vx * SIM_DT
    t += SIM_DT

    // Turning widens the visual sleigh+reindeer footprint due to Blender `Sleigh_Lane` drift!
    const turnFrac = clamp((Math.abs(vx) - 0.6) / 3.2, 0, 1)
    const sleighHalfW =
      CART_STRAIGHT_HALF_W + (CART_DRIFT_HALF_W - CART_STRAIGHT_HALF_W) * turnFrac - hysteresisSlack

    for (let i = 0; i < nearCount; i += 1) {
      const v = nearVehs[i]
      const zNow = v.z - v.vClose * t
      if (zNow + v.halfLen > rearLimit && zNow - v.halfLen < frontLimit) {
        const dx = Math.abs(v.x - x)
        const minReq = v.halfW + sleighHalfW
        const gap = dx - minReq
        if (gap < minSideGap) minSideGap = gap
        if (gap < 0) {
          firstHitT = t
          out.firstHitT = firstHitT
          out.minSideGap = minSideGap
          out.settledT = t
          return
        }
      }
    }

    if (Math.abs(targetX - x) < 0.04 && Math.abs(vx) < 0.14) {
      x = targetX
      vx = 0
      break
    }
  }

  const settledT = t

  // Phase 2: Analytical exact clearance check in `targetLane` from `settledT` out to `AI_HORIZON_SEC`!
  for (let i = 0; i < nearCount; i += 1) {
    const v = nearVehs[i]
    const dx = Math.abs(v.x - targetX)
    if (dx >= v.halfW + CART_STRAIGHT_HALF_W) continue

    const tEnter = (v.z - v.halfLen - frontLimit) / v.vClose
    const tExit = (v.z + v.halfLen - rearLimit) / v.vClose
    if (tExit >= settledT && tEnter < firstHitT) {
      const hitT = tEnter < settledT ? settledT : tEnter
      if (hitT < firstHitT) {
        firstHitT = hitT
      }
    }
  }

  out.firstHitT = firstHitT
  out.minSideGap = minSideGap
  out.settledT = settledT
}

/**
 * Exact-Trajectory Predictive Multi-Lane Corridor Planner for Reindeer + Sleigh Auto-Dodge AI.
 *
 * Solves BOTH the "janky double-dodge" AND "reindeer crossing over/clipping side-by-side vehicles":
 *  - Evaluates all 3 candidate lanes (`-1, 0, +1`) via exact forward spring-physics simulation
 *    from live `(liveCartX, liveCartVelX)` against true 3D vehicle & sleigh visual envelopes.
 *  - Never launches a 2-lane sweep across Center lane unless the simulated path physically clears
 *    every vehicle in Center AND the destination lane with visual air-gap to spare.
 *  - Never panics into a worse lane because of a vehicle that is already exiting behind us.
 *  - Never ping-pongs between two equally blocked lanes (strict improvement margin required).
 */
export function planSleighSafeLane({
  pool,
  curLane,
  liveCartX,
  liveCartVelX = 0,
  cartZ,
  speed,
  laneWidth,
  cooldownRemaining,
  tieBreakerBias = 1,
  scratch,
}) {
  const { nearVehs, evalResults } = scratch

  // Exact lateral spring parameters from `ReindeerSleighModel.jsx`
  const speedBoost = Math.max(1.0, speed / 6.5)
  const boostFactor = speedBoost * speedBoost * 0.72 + 0.28
  const effStiff = SLEIGH_POS_STIFFNESS * boostFactor
  const effDamp = SLEIGH_POS_DAMPING * Math.sqrt(boostFactor)
  const maxLatVel = SLEIGH_MAX_LAT_VEL_BASE * Math.sqrt(boostFactor)

  const frontLimit = cartZ + CART_VISUAL_FRONT
  const rearLimit = cartZ - CART_VISUAL_REAR

  // Gather active oncoming vehicles relevant within `AI_HORIZON_SEC` (zero allocations!)
  let nearCount = 0
  for (let i = 0; i < pool.length; i += 1) {
    const o = pool[i]
    if (!o.active) continue

    const vClose = Math.max(0.8, speed + o.liveDriveSpeed)
    const hl = o.spec.visualHalfLen ?? o.spec.halfLen
    const tEnter = (o.z - hl - frontLimit) / vClose
    const tExit = (o.z + hl - rearLimit) / vClose

    if (tExit < -0.02 || tEnter > AI_HORIZON_SEC) continue

    if (nearCount < nearVehs.length) {
      const nv = nearVehs[nearCount]
      nearCount += 1
      nv.lane = o.lane
      nv.x = o.x
      nv.z = o.z
      nv.vClose = vClose
      nv.halfLen = hl
      nv.halfW = (o.spec.visualHalfWidth ?? o.spec.halfWidth) + VEH_LATERAL_PAD
    }
  }

  if (nearCount === 0) return null

  // Simulate all 3 candidate target lanes from live `(liveCartX, liveCartVelX)`!
  // Give the ALREADY-COMMITTED `curLane` a small hysteresis slack so once a lane passes our strict
  // visual-clearance gate, tiny frame-to-frame discretization shifts can never cause mid-glide flicker!
  for (let idx = 0; idx < 3; idx += 1) {
    const laneCand = idx - 1
    simulateTrajectoryToLane({
      nearVehs,
      nearCount,
      targetLane: laneCand,
      x0: liveCartX,
      vx0: liveCartVelX,
      cartZ,
      laneWidth,
      effStiff,
      effDamp,
      maxLatVel,
      hysteresisSlack: laneCand === curLane ? COMMITTED_HYSTERESIS_PAD : 0,
      out: evalResults[idx],
    })
  }

  const curRes = evalResults[curLane + 1]
  const stayHitT = curRes.firstHitT

  // Current lane is completely clear beyond the early 2-lane trigger window -> cruise calmly!
  if (stayHitT > AI_TRIGGER_2LANE_SEC) {
    return null
  }

  // Check if an adjacent 1-lane escape clearly solves the upcoming wave (so we can wait calmly
  // until `AI_TRIGGER_1LANE_SEC` instead of twitching 2 seconds early for simple 1-car waves!).
  let hasCleanAdjacent = false
  for (let idx = 0; idx < 3; idx += 1) {
    const cand = idx - 1
    if (Math.abs(cand - curLane) !== 1) continue
    const r = evalResults[idx]
    if (r.firstHitT > stayHitT + 0.55 && r.firstHitT >= AI_TRIGGER_1LANE_SEC + 0.65) {
      hasCleanAdjacent = true
      break
    }
  }

  if (stayHitT > AI_TRIGGER_1LANE_SEC && hasCleanAdjacent) {
    return null
  }

  // Mid-glide commitment lock: once committed to a lane glide, let the graceful arc settle
  // unless staying in our chosen destination now faces a real imminent collision!
  const distToCurLane = Math.abs(curLane * laneWidth - liveCartX)
  if (distToCurLane > 0.75 && stayHitT > 0.88) {
    return null
  }

  // Determine urgency (imminent impact OR a required 2-lane sweep before Center closes!)
  const needsUrgentTwoLane = !hasCleanAdjacent && stayHitT <= 1.62
  const urgent = stayHitT <= AI_URGENT_SEC || (needsUrgentTwoLane && cooldownRemaining <= 0.14)
  if (!urgent && cooldownRemaining > 0) {
    return null
  }

  // Pick the safest, cleanest lane that STRICTLY improves survival time over staying!
  const minImprovement = urgent ? 0.16 : 0.45
  let bestLane = null
  let bestScore = -1e9
  let bestSteps = 0

  for (let idx = 0; idx < 3; idx += 1) {
    const cand = idx - 1
    if (cand === curLane) continue

    const r = evalResults[idx]
    const steps = Math.abs(cand - curLane)
    const improvement = r.firstHitT - stayHitT

    // NEVER switch into a lane that collides sooner, equally soon, or only marginally later!
    // (Mathematically prevents ping-ponging between two lanes blocked by the same `doubleWall`!)
    if (improvement < minImprovement) continue

    // During non-urgent planning, require the trajectory to comfortably finish settling collision-free!
    if (!urgent && r.firstHitT < r.settledT + 0.35) continue

    let score = r.firstHitT * 10.0
    // Prefer wider physical side-clearance during transit
    score += Math.min(1.5, Math.max(0, r.minSideGap)) * 0.65
    // Prefer smoother 1-lane shift ONLY when both options clear the wave equally well
    if (steps === 1) score += 1.2
    // Strategic bonus for Center lane (keeps both outer lanes 1 hop away for upcoming waves!)
    if (cand === 0) score += 0.5
    // Gentle deterministic tie-breaker when outer lanes (-1 vs +1) tie from Center
    if (curLane === 0 && cand === tieBreakerBias) score += 0.18

    if (score > bestScore) {
      bestScore = score
      bestLane = cand
      bestSteps = steps
    }
  }

  if (bestLane === null) return null

  return {
    targetLane: bestLane,
    dir: bestLane > curLane ? 1 : -1,
    steps: bestSteps,
    cooldown: bestSteps === 2 ? 0.66 : 0.48,
  }
}
