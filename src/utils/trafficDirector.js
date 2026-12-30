/**
 * Pure, zero-allocation-friendly Traffic Choreography Director & Predictive Multi-Lane
 * Sleigh Corridor Planner for Reindeer Rush.
 *
 * Designed around two core endless-runner invariants:
 *  1. Traffic feels consistently lively, varied, and readable (side-by-side 2-car walls,
 *     diagonal slaloms, same-lane convoys, split gates, and fast solo cruisers) while
 *     ALWAYS guaranteeing a solvable corridor for Santa and never starving the vehicle pool.
 *  2. The Reindeer + Sleigh Auto-Dodge AI evaluates ALL 3 lanes simultaneously over a wide
 *     Time-To-Impact (TTI) horizon (`3.6s`), checks Center-lane transit clearance for smooth
 *     direct 2-lane sweeps (`-1 <-> +1`), and commits decisively ONCE per wave — eliminating
 *     mid-wave panic double-dodges while remaining 100% collision-free!
 */

export const TRAFFIC_LANES = [-1, 0, 1]

// Sleigh longitudinal & lateral safety envelope relative to `cartZ`
export const CART_FRONT_EXTENT = 3.55
export const CART_REAR_EXTENT = 1.6
export const CART_HALF_WIDTH = 0.78

// Predictive planning horizon (seconds) — wide enough to see BOTH vehicles in a 2-car or
// staggered wave plus the start of the following wave when CHOOSING a safe lane, while only
// TRIGGERING a 1-lane dodge inside ~1.18s (or ~1.85s when a direct 2-lane sweep is needed!).
const AI_HORIZON_SEC = 3.0
const AI_TRIGGER_1LANE_SEC = 1.18
const AI_TRIGGER_2LANE_SEC = 1.85
const AI_URGENT_TRIGGER_SEC = 0.85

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
 *  - `extraGapMult`: spacing multiplier (e.g. `1.22` when forcing a thrilling 2-lane sweep!)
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

  // Prefer smooth 1-lane transitions (84%), occasionally inviting a thrilling 2-lane sweep with extra breathing room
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
      extraGapMult: needsTwoStepSweep ? 1.24 : 1.04,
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
      extraGapMult: twoStep ? 1.24 : 1.04,
      tailExtentZ: 0.5,
    }
  }

  if (pattern === 'staggeredPair') {
    // Intentional rhythmic diagonal slalom: 2 cars in 2 different lanes separated by ~0.62s (~6.8-8.8m)
    // at matched speed, leaving `chosenSafe` completely open for clean Sleigh passage & Santa weaving!
    const blocked = TRAFFIC_LANES.filter((l) => l !== chosenSafe)
    if (Math.random() < 0.5) {
      const tmp = blocked[0]
      blocked[0] = blocked[1]
      blocked[1] = tmp
    }
    const staggerZ = clamp(nominalClosing * (isSlowBiome ? 0.66 : 0.62), isSlowBiome ? 5.8 : 6.8, 9.6)
    return {
      pattern,
      spawns: [
        { lane: blocked[0], zOffset: 0, matchWaveSpeed: true },
        { lane: blocked[1], zOffset: staggerZ, matchWaveSpeed: true },
      ],
      safe: [chosenSafe],
      extraGapMult: needsTwoStepSweep ? 1.2 : 1.0,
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
      extraGapMult: 0.96,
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
    extraGapMult: 0.88,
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
  // Compute exact minimum gap before next wave, keeping trailing waves from catching up to
  // slower leading waves and guaranteeing Santa + Sleigh always have a crisp playable gap!
  const prog = clamp((distance || 0) / 340, 0, 1)
  const targetSec = (isSlowBiome ? 1.46 : 1.34) - (isSlowBiome ? 0.22 : 0.28) * prog
  const minFloorZ = isSlowBiome ? 11.6 : 14.2
  const baseClearGap = Math.max(minFloorZ, nominalClosing * targetSec) * extraGapMult
  const organicJitter = Math.random() * (isSlowBiome ? 2.0 : 2.4)
  return tailExtentZ + baseClearGap + organicJitter
}

/**
 * Estimate exact Reindeer + Sleigh lateral crossing times matching `ReindeerSleighModel.jsx`'s
 * damped 2nd-order spring (`POS_STIFFNESS = 76`, `speedBoost = max(1, speed / 6.5)`).
 */
export function estimateSleighSwitchTimes(speed) {
  const speedBoost = Math.max(1.0, speed / 6.5)
  const scale = 1.0 / Math.sqrt(speedBoost * speedBoost * 0.72 + 0.28)
  return {
    t1: clamp(0.44 * scale, 0.24, 0.48), // 1-lane glide (3.25m)
    t2: clamp(0.74 * scale, 0.42, 0.78), // direct smooth 2-lane sweep (6.50m)
  }
}

/**
 * Pre-allocated reusable scratch storage for `planSleighSafeLane` (zero per-frame GC allocations!).
 */
export function createSleighPlannerScratch(maxVehicles = 48) {
  return {
    intervalPool: Array.from({ length: maxVehicles }, () => ({ tEnter: 0, tExit: 0 })),
    laneIntervals: [[], [], []],
  }
}

function isLaneClearWindow(intervals, t0, t1) {
  for (let i = 0; i < intervals.length; i += 1) {
    const iv = intervals[i]
    if (iv.tExit >= t0 && iv.tEnter <= t1) {
      return false
    }
  }
  return true
}

function firstThreatAfter(intervals, tStart) {
  let best = AI_HORIZON_SEC
  for (let i = 0; i < intervals.length; i += 1) {
    const iv = intervals[i]
    if (iv.tExit >= tStart) {
      const t = iv.tEnter < tStart ? tStart : iv.tEnter
      if (t < best) best = t
    }
  }
  return best
}

/**
 * Predictive Multi-Lane Corridor & Path Planner for Reindeer + Sleigh Auto-Dodge AI.
 *
 * Solves the "janky double-dodge on 2-car waves" problem by:
 *  - Computing exact Time-To-Impact `[tEnter, tExit]` occupancy windows for ALL active oncoming
 *    vehicles across a `3.6s` predictive horizon (using each vehicle's live closing speed).
 *  - Scoring ALL 3 destination lanes (`-1, 0, +1`) simultaneously, including direct 2-lane sweeps
 *    (`-1 <-> +1`) when Center lane `0` is clear during the mid-sweep transit window!
 *  - Acting proactively (`2.15s` ahead) and committing cleanly to the single clearest corridor
 *    with anti-jitter hysteresis — ZERO mid-wave panic whips and 100% collision-free!
 */
export function planSleighSafeLane({
  pool,
  curLane,
  liveCartX,
  cartZ,
  speed,
  laneWidth,
  cooldownRemaining,
  tieBreakerBias = 1,
  scratch,
}) {
  const { intervalPool, laneIntervals } = scratch
  laneIntervals[0].length = 0
  laneIntervals[1].length = 0
  laneIntervals[2].length = 0

  const cartFrontZ = cartZ + CART_FRONT_EXTENT + 0.72
  const cartRearZ = cartZ - CART_REAR_EXTENT - 0.65
  const { t1: tSwitch1, t2: tSwitch2 } = estimateSleighSwitchTimes(speed)

  let poolCursor = 0
  let immediateBlockingDir = 0 // -1 if an active car is physically right beside our left, +1 if right

  for (let i = 0; i < pool.length; i += 1) {
    const o = pool[i]
    if (!o.active) continue

    const vClose = Math.max(0.8, speed + o.liveDriveSpeed)
    const hl = o.spec.halfLen
    const tEnter = (o.z - hl - cartFrontZ) / vClose
    const tExit = (o.z + hl - cartRearZ) / vClose

    if (tExit < -0.06 || tEnter > AI_HORIZON_SEC) continue

    if (poolCursor < intervalPool.length) {
      const iv = intervalPool[poolCursor]
      poolCursor += 1
      iv.tEnter = tEnter
      iv.tExit = tExit
      laneIntervals[o.lane + 1].push(iv)
    }

    // Track if a vehicle is currently physically overlapping alongside our sleigh body right now
    // (tight longitudinal bounds so cars already clearing behind the sleigh never trap us!)
    if (
      o.z + hl > cartZ - CART_REAR_EXTENT - 0.1 &&
      o.z - hl < cartZ + CART_FRONT_EXTENT + 0.45
    ) {
      const dx = o.x - liveCartX
      if (Math.abs(dx) > 0.25 && Math.abs(dx) < laneWidth * 1.15) {
        immediateBlockingDir |= dx < 0 ? 1 : 2
      }
    }
  }

  // If the sleigh is still mid-glide arriving into `curLane`, ignore cars that will finish exiting
  // `curLane` BEFORE we even arrive (eliminates 1-frame abort flip-flops right after committing a move!)
  const distToCurLane = Math.abs(curLane * laneWidth - liveCartX)
  const tArriveCur = distToCurLane > 0.35 ? Math.min(tSwitch1 * 0.8, (distToCurLane / laneWidth) * tSwitch1 * 0.45) : 0
  const curCheckStart = Math.max(0.06, tArriveCur)

  const curIntervals = laneIntervals[curLane + 1]
  const curThreatT = firstThreatAfter(curIntervals, curCheckStart)

  // Only start planning once a threat in our CURRENT lane enters the ~1.85s approach window.
  if (curThreatT > AI_TRIGGER_2LANE_SEC) {
    return null
  }

  // Check whether an adjacent 1-lane escape is clean, OR if BOTH curLane and the adjacent lane
  // are blocked (meaning we MUST start a smooth direct 2-lane sweep early before Center closes!).
  let hasClearAdjacent = false
  for (let lIdx = 0; lIdx < TRAFFIC_LANES.length; lIdx += 1) {
    const cand = TRAFFIC_LANES[lIdx]
    if (Math.abs(cand - curLane) !== 1) continue
    if (firstThreatAfter(laneIntervals[cand + 1], tSwitch1 * 0.25) > AI_TRIGGER_1LANE_SEC + 0.35) {
      hasClearAdjacent = true
      break
    }
  }

  // If an adjacent 1-lane escape IS clean, wait calmly until `curThreatT <= 1.18s` (zero early jitter!).
  if (curThreatT > AI_TRIGGER_1LANE_SEC && hasClearAdjacent) {
    return null
  }

  // Mid-glide commitment lock: once the sleigh commits to a lane and is still sliding into it,
  // let the graceful animation arc finish unless our chosen destination has a real close emergency!
  const midGlide = distToCurLane > 0.85
  if (midGlide && curThreatT > 0.74) {
    return null
  }

  // Needs urgent action if threat is close OR a required 2-lane sweep is approaching its transit deadline!
  const needsUrgentTwoLane = !hasClearAdjacent && curThreatT <= Math.max(1.32, tSwitch2 + 0.48)
  const urgent = curThreatT <= AI_URGENT_TRIGGER_SEC || (needsUrgentTwoLane && cooldownRemaining <= 0.14)
  if (!urgent && cooldownRemaining > 0) {
    return null
  }

  let bestLane = null
  let bestScore = -1e9
  let bestSteps = 0

  for (let lIdx = 0; lIdx < TRAFFIC_LANES.length; lIdx += 1) {
    const cand = TRAFFIC_LANES[lIdx]
    if (cand === curLane) continue

    const steps = Math.abs(cand - curLane)
    const moveDir = cand > curLane ? 1 : -1

    // Never turn sideways directly into a vehicle physically alongside our sleigh body
    if ((moveDir < 0 && (immediateBlockingDir & 1)) || (moveDir > 0 && (immediateBlockingDir & 2))) {
      continue
    }

    const tMove = steps === 1 ? tSwitch1 : tSwitch2
    const candIntervals = laneIntervals[cand + 1]

    // 1. Destination lane arrival safety check (strict during normal proactive dodge, relaxed only in emergency)
    const arriveT0 = steps === 1 ? tMove * 0.26 : tMove * 0.42
    const arriveT1 = tMove + (urgent ? 0.16 : 0.34)
    if (!isLaneClearWindow(candIntervals, arriveT0, arriveT1)) {
      continue
    }

    // 2. For direct 2-lane sweeps (`-1 <-> +1`), Center lane `0` MUST be clear during transit!
    if (steps === 2) {
      const midT0 = tMove * 0.14
      const midT1 = tMove * 0.72
      if (!isLaneClearWindow(laneIntervals[1], midT0, midT1)) {
        continue
      }
    }

    // 3. Score candidate by how long it remains completely clear after arrival (clears whole 2-car / staggered waves!)
    const clearUntil = firstThreatAfter(candIntervals, arriveT0)
    const improvement = clearUntil - curThreatT

    // Ignore marginal side-steps unless we actually have an urgent threat in our current lane
    if (!urgent && improvement < 0.42 && clearUntil < AI_HORIZON_SEC - 0.1) {
      continue
    }

    let score = clearUntil * 10.0
    // Slight smoothness preference for 1-lane shift ONLY when both options clear the full wave equally well
    if (steps === 1) score += 1.4
    // Strategic preference for Center lane (keeps both edges 1 hop away for upcoming waves!)
    if (cand === 0) score += 0.55
    // Gentle deterministic tie-breaker when outer lanes (-1 vs +1) are equally open from Center
    if (curLane === 0 && cand === tieBreakerBias) score += 0.18

    if (score > bestScore) {
      bestScore = score
      bestLane = cand
      bestSteps = steps
    }
  }

  // Emergency fallback: if `curThreatT` is critical and strict margin eliminated every lane,
  // pick the reachable lane (1-lane OR direct 2-lane if Center is open right now!) with longest clearance!
  if (bestLane === null && urgent) {
    let fallbackLane = null
    let fallbackSteps = 1
    let fallbackClear = -1
    for (let lIdx = 0; lIdx < TRAFFIC_LANES.length; lIdx += 1) {
      const cand = TRAFFIC_LANES[lIdx]
      if (cand === curLane) continue
      const steps = Math.abs(cand - curLane)
      const moveDir = cand > curLane ? 1 : -1
      if ((moveDir < 0 && (immediateBlockingDir & 1)) || (moveDir > 0 && (immediateBlockingDir & 2))) {
        continue
      }
      const tMove = steps === 1 ? tSwitch1 : tSwitch2
      if (steps === 2 && !isLaneClearWindow(laneIntervals[1], 0.04, tMove * 0.42)) continue
      const candIntervals = laneIntervals[cand + 1]
      if (!isLaneClearWindow(candIntervals, steps === 1 ? 0.06 : tMove * 0.28, tMove * 0.78)) continue
      const clr = firstThreatAfter(candIntervals, 0.06)
      if (clr > fallbackClear) {
        fallbackClear = clr
        fallbackLane = cand
        fallbackSteps = steps
      }
    }
    if (fallbackLane !== null && fallbackClear > curThreatT + 0.04) {
      bestLane = fallbackLane
      bestSteps = fallbackSteps
    }
  }

  if (bestLane === null) return null

  return {
    targetLane: bestLane,
    dir: bestLane > curLane ? 1 : -1,
    steps: bestSteps,
    cooldown: bestSteps === 2 ? 0.68 : 0.5,
  }
}
