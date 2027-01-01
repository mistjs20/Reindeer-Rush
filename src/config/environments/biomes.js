import { ASSETS } from '../assets'
import cityLayout from './cityLayout.json'
import bambooLayout from './bambooLayout.json'
import riverLayout from './riverLayout.json'
import canalLayout from './canalLayout.json'
import parkLayout from './parkLayout.json'
import shrineLayout from './shrineLayout.json'
import metroLayout from './metroLayout.json'
import crossingLayout from './crossingLayout.json'

/**
 * Central registry of all modular environment biomes.
 * Adding a new biome in the future only requires exporting `env-<name>.blend`
 * via `npm run export-models` and registering it here.
 */
export const BIOMES = [
  {
    id: 'city',
    label: 'City',
    modelUrl: ASSETS.environments.city,
    layout: cityLayout,
    slope: cityLayout.slope || 0.0,
    tileLength: cityLayout.tileLength || 28.0,
    roadHalfWidth: cityLayout.roadHalfWidth || 4.875,
    hasAurora: false,
    minRunTiles: 2,
    maxRunTiles: 2,
  },
  {
    id: 'metro',
    label: 'Metro',
    modelUrl: ASSETS.environments.metro,
    layout: metroLayout,
    slope: metroLayout.slope || 0.0,
    tileLength: metroLayout.tileLength || 28.0,
    roadHalfWidth: metroLayout.roadHalfWidth || 4.875,
    hasAurora: false,
    minRunTiles: 3,
    maxRunTiles: 3,
  },
  {
    id: 'bamboo',
    label: 'Bamboo',
    modelUrl: ASSETS.environments.bamboo,
    layout: bambooLayout,
    slope: bambooLayout.slope || 0.0,
    tileLength: bambooLayout.tileLength || 28.0,
    roadHalfWidth: bambooLayout.roadHalfWidth || 4.875,
    hasAurora: false,
    minRunTiles: 2,
    maxRunTiles: 2,
  },
  {
    id: 'river',
    label: 'River',
    modelUrl: ASSETS.environments.river,
    layout: riverLayout,
    slope: riverLayout.slope || 0.0,
    tileLength: riverLayout.tileLength || 28.0,
    roadHalfWidth: riverLayout.roadHalfWidth || 4.875,
    hasAurora: false,
    minRunTiles: 2,
    maxRunTiles: 2,
  },
  {
    id: 'canal',
    label: 'Canal',
    modelUrl: ASSETS.environments.canal,
    layout: canalLayout,
    slope: canalLayout.slope || 0.0,
    tileLength: canalLayout.tileLength || 28.0,
    roadHalfWidth: canalLayout.roadHalfWidth || 4.875,
    hasAurora: false,
    minRunTiles: 1,
    maxRunTiles: 1,
  },
  {
    id: 'park',
    label: 'Park',
    modelUrl: ASSETS.environments.park,
    layout: parkLayout,
    slope: parkLayout.slope || 0.0,
    tileLength: parkLayout.tileLength || 28.0,
    roadHalfWidth: parkLayout.roadHalfWidth || 4.875,
    hasAurora: false,
    minRunTiles: 2,
    maxRunTiles: 2,
  },
  {
    id: 'shrine',
    label: 'Shrine',
    modelUrl: ASSETS.environments.shrine,
    layout: shrineLayout,
    slope: shrineLayout.slope ?? -0.105,
    tileLength: shrineLayout.tileLength || 28.0,
    roadHalfWidth: shrineLayout.roadHalfWidth || 4.875,
    hasAurora: true,
    minRunTiles: 2,
    maxRunTiles: 2,
  },
]

export const CROSSING_BIOME = {
  id: 'crossing',
  label: 'Crossing',
  modelUrl: ASSETS.environments.crossing,
  layout: crossingLayout,
  slope: 0.0,
  tileLength: crossingLayout.tileLength || 28.0,
  roadHalfWidth: crossingLayout.roadHalfWidth || 4.875,
  hasAurora: false,
  minRunTiles: 1,
  maxRunTiles: 1,
  isTransition: true,
}

export const ALL_BIOMES = [...BIOMES, CROSSING_BIOME]
export const BIOME_MAP = Object.fromEntries(ALL_BIOMES.map((b) => [b.id, b]))
export const BIOME_IDS = BIOMES.map((b) => b.id)

export const SHARED_TILE_LENGTH = 28.0
export const SHARED_ROAD_HALF_WIDTH = 4.875
export const TILE_SLOT_COUNT = 6

// Exact Horizontal River Canal Crossing constants (mirrored in `scripts/build-canal-crossing-blend.py`!)
export const CANAL_HALF_WIDTH = 4.3 // 8.60m wide river gap (Z in [canalZ - 4.3, canalZ + 4.3])
export const CANAL_WATER_Y = -1.08 // Deep stone masonry canal so our 16m Yakatabune sits majestically
export const CANAL_BOAT_DECK_Y = 0.5 // Gabled snow-dusted Yakatabune roof crown landing height (-1.08 + 1.58)
export const CANAL_BOAT_HALF_X = 7.45 // Huge 14.90m landing span covering ALL 3 road lanes (-4.875..+4.875)
export const CANAL_BOAT_HALF_Z = 1.68 // Generous 3.36m roof landing width across the 8.60m river

// Ground Commuter Train roof-running & side-impact envelopes (scaled 0.72x in `RailwayCrossingSystem.jsx`)
// - Train body width across road (Z) = [-0.88, +0.88], body crown ~2.12m, HVAC top 2.27m
// - Single Jump peaks at 1.78m (< 1.90m side-impact wall -> Double Jump required to mount/clear!)
// - Double Jump clears >= 3.68m and lets Santa land & run on the 2.16m roof OR jump right off it!
export const TRAIN_ROOF_Y = 2.16
export const TRAIN_ROOF_HALF_Z = 1.04
export const TRAIN_SIDE_HALF_Z = 0.78
export const TRAIN_SIDE_HIT_MAX_Y = 1.9

// Exact Overhead 3D Structure Jump Ceiling Clearances (measured from all 8 biome GLBs & Santa jump peak):
// - Santa's jump/double-jump peak crown (coat + +0.131m root lift + -44 deg floating Hat_Tail pom-pom) = 2.14m;
//   reserving 2.20m guarantees crisp daylight below every overhead structure with ZERO mesh overlap!
// - Shrine:   Torii gates every 7.0m across all 3 lanes; lowest center fairy bulb = 3.90m (-0.08m slope lead = 3.82m) -> 1.62m cap
// - City:     Overhanging Traffic Lights (|X|>=2.02m, 4.28m bottom) & Street Lamps (4.45m bottom) -> 2.08m cap across all 3 lanes (zero mid-air lane-shift pop!)
// - River:    Lantern arches every 14.0m across all 3 lanes; lowest red Chochin lantern = 5.22m (-0.37m bloom/perspective buffer) -> 2.65m cap
// - Bamboo, Metro, Park, Canal, Crossing: verified 100% open sky across all 3 lanes (|X| <= 4.20m)!
export const SANTA_JUMP_HEAD_CLEARANCE = 2.2
export const SHRINE_MAX_JUMP_Y = 1.62
export const CITY_MAX_JUMP_Y = 2.08
export const RIVER_MAX_JUMP_Y = 2.65

const CEILING_OPEN_SKY = 5.5
const CEILING_ENTRY_BLEND_Z = 3.4
const CEILING_EXIT_HOLD_Z = 0.65

// Exact elevated Metro viaduct constants (mirrored identically in `scripts/build-metro-blend.py`!)
export const METRO_TRACK_BASE_X = -8.4
export const METRO_TRACK_RAIL_Y = 4.8
export const METRO_CURVE_T0 = 0.22
export const METRO_CURVE_T1 = 1.35
export const METRO_CURVE_SWEEP_X = -12.5
export const METRO_CURVE_TAIL_T = 4.4

/**
 * Exact delayed C1-continuous track sweep profile mirrored identically from Blender:
 * - t <= T0:       0 (stays straight over Metro shops, exact C1 join)
 * - T0 < t <= T1:  smooth cubic bend reaching graceful 30.7° angle
 * - t > T1:        clean straight tangent tail extending ~135m deep beyond full fog
 */
export function metroCurveSweepF(t) {
  if (t <= METRO_CURVE_T0) return 0
  const u = (t - METRO_CURVE_T0) / (METRO_CURVE_T1 - METRO_CURVE_T0)
  if (u <= 1) return u * u * (1.5 - 0.5 * u)
  return 1.0 + 1.5 * (u - 1.0)
}

export function metroCurveSweepDf(t) {
  if (t <= METRO_CURVE_T0) return 0
  const span = METRO_CURVE_T1 - METRO_CURVE_T0
  const u = (t - METRO_CURVE_T0) / span
  if (u <= 1) return (3.0 * u - 1.5 * u * u) / span
  return 1.5 / span
}

/**
 * Create a mutable zero-allocation road surface elevation + elevated metro-track
 * profile shared across `EnvironmentModel`, `MetroTrainSystem`, `ReindeerSleighModel`,
 * `SantaModel`, `TrafficSystem`, and `FallingGiftsSystem`.
 */
export function createRoadProfile() {
  return {
    activeBiome: 'city',
    shrinePresence: 0,
    cartSlope: 0,
    hasMetro: false,
    metroBatchesReady: false,
    metroLingerOnly: false,
    metroRunMinZ: 0,
    metroRunMaxZ: 0,
    metroDeckY: METRO_TRACK_RAIL_Y,
    metroRuns: [],
    lingeringMetroExit: null,
    scrollOffset: 0,
    anchorY: 0,
    slotsVersion: 0,
    visibleSlotMask: (1 << TILE_SLOT_COUNT) - 1,
    crossings: [],
    canals: [],
    trainWarning: false,
    segments: Array.from({ length: TILE_SLOT_COUNT }, (_, idx) => ({
      biomeId: 'city',
      metroMode: 'none', // 'none' | 'straight' | 'curveEnter' | 'curveExit'
      metroRunId: 0,
      zBack: (idx - 2.5) * SHARED_TILE_LENGTH,
      zFront: (idx - 1.5) * SHARED_TILE_LENGTH,
      yBack: 0,
      yFront: 0,
      slope: 0,
    })),
  }
}

// Live canal boat & splash runtime registry keyed by canal tile id
// (written by CanalBoatsSystem, read at 60fps by SantaModel without mutating React props)
const CANAL_RUNTIME_MAP = new Map()

export function setCanalRuntime(canalId, runtime) {
  CANAL_RUNTIME_MAP.set(canalId, runtime)
}

export function getCanalRuntime(canalId) {
  return CANAL_RUNTIME_MAP.get(canalId) || null
}

export function pruneCanalRuntimes(liveIds) {
  for (const key of CANAL_RUNTIME_MAP.keys()) {
    if (!liveIds.has(key)) CANAL_RUNTIME_MAP.delete(key)
  }
}

// Live railway crossing train-cleared registry keyed by crossing tile id
// (written by RailwayCrossingSystem, read at 60fps by TrafficSystem without mutating React props)
const CROSSING_PASSED_SET = new Set()

export function setCrossingTrainPassed(crossingId, passed) {
  if (passed) {
    CROSSING_PASSED_SET.add(crossingId)
  } else {
    CROSSING_PASSED_SET.delete(crossingId)
  }
}

export function isCrossingTrainPassed(crossingId) {
  return CROSSING_PASSED_SET.has(crossingId)
}

export function pruneCrossingTrainPassed(liveIds) {
  for (const key of CROSSING_PASSED_SET) {
    if (!liveIds.has(key)) CROSSING_PASSED_SET.delete(key)
  }
}

// Live ground-crossing train bounding-span registry keyed by crossing tile id
// (written by RailwayCrossingSystem, read at 60fps by SantaModel for runnable train-roof landing!)
const CROSSING_RUNTIME_MAP = new Map()

export function setCrossingRuntime(crossingId, runtime) {
  CROSSING_RUNTIME_MAP.set(crossingId, runtime)
}

export function getCrossingRuntime(crossingId) {
  return CROSSING_RUNTIME_MAP.get(crossingId) || null
}

export function pruneCrossingRuntimes(liveIds) {
  for (const key of CROSSING_RUNTIME_MAP.keys()) {
    if (!liveIds.has(key)) CROSSING_RUNTIME_MAP.delete(key)
  }
}

// Single-PointLight shared bus (consolidates crossing train, flashing signal & canal glow
// from 3 separate GPU point lights down to 1 -> cuts fragment shader point-light loops by 67%!)
const LOCAL_LIGHT_SLOTS = {
  crossingTrain: { x: 0, y: 0, z: 0, color: 0xffaa3d, intensity: 0, distance: 18 },
  crossingSignal: { x: 0, y: 0, z: 0, color: 0xff281c, intensity: 0, distance: 13 },
  canal: { x: 0, y: 0, z: 0, color: 0xffae44, intensity: 0, distance: 20 },
}

export function setLocalLightSlot(name, x, y, z, color, intensity, distance) {
  const s = LOCAL_LIGHT_SLOTS[name]
  if (!s) return
  s.x = x
  s.y = y
  s.z = z
  s.color = color
  s.intensity = intensity
  s.distance = distance
}

export function getDominantLocalLight() {
  let best = null
  let bestInt = 0.02
  const a = LOCAL_LIGHT_SLOTS.crossingTrain
  if (a.intensity > bestInt) {
    best = a
    bestInt = a.intensity
  }
  const b = LOCAL_LIGHT_SLOTS.crossingSignal
  if (b.intensity > bestInt) {
    best = b
    bestInt = b.intensity
  }
  const c = LOCAL_LIGHT_SLOTS.canal
  if (c.intensity > bestInt) {
    best = c
  }
  return best
}

/**
 * Evaluate exact continuous road height `y` and downhill grade `slope` (dy/dz)
 * at any world coordinate `z`, writing into `out` with zero allocations.
 */
export function sampleRoadProfile(profile, z, out) {
  if (!profile || !profile.segments || profile.segments.length === 0) {
    out.y = 0
    out.slope = 0
    out.biomeId = 'city'
    return out
  }

  const segs = profile.segments
  const first = segs[0]
  if (z <= first.zBack) {
    out.y = first.yBack + (z - first.zBack) * first.slope
    out.slope = first.slope
    out.biomeId = first.biomeId
    return out
  }

  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i]
    if (z <= seg.zFront || i === segs.length - 1) {
      out.y = seg.yBack + (z - seg.zBack) * seg.slope
      out.slope = seg.slope
      out.biomeId = seg.biomeId
      return out
    }
  }

  const last = segs[segs.length - 1]
  out.y = last.yFront + (z - last.zFront) * last.slope
  out.slope = last.slope
  out.biomeId = last.biomeId
  return out
}

function getBiomeCeilingCap(biomeId) {
  if (biomeId === 'shrine') return SHRINE_MAX_JUMP_Y
  if (biomeId === 'city') return CITY_MAX_JUMP_Y
  if (biomeId === 'river') return RIVER_MAX_JUMP_Y
  return Infinity
}

/**
 * Evaluate exact safe maximum jump height `jumpY` above local road surface at `z`
 * across all active biome tiles with zero allocations (`O(6)` loop).
 * Smoothly ramps down `CEILING_ENTRY_BLEND_Z` meters ahead of capped biomes (Shrine Torii gates,
 * City overhanging Traffic Lights & Street Lamps, River Lantern Arches) so Santa NEVER overlaps
 * any overhead 3D geometry during single jumps, double jumps, biome transitions, or mid-air lane shifts!
 */
export function sampleOverheadCeiling(profile, z) {
  if (!profile || !profile.segments || profile.segments.length === 0) {
    return Infinity
  }

  let minCap = Infinity
  const segs = profile.segments
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i]
    const segCap = getBiomeCeilingCap(seg.biomeId)
    if (segCap === Infinity) continue

    if (z >= seg.zBack && z <= seg.zFront + CEILING_EXIT_HOLD_Z) {
      if (segCap < minCap) minCap = segCap
    } else if (z >= seg.zBack - CEILING_ENTRY_BLEND_Z && z < seg.zBack) {
      const u = (z - (seg.zBack - CEILING_ENTRY_BLEND_Z)) / CEILING_ENTRY_BLEND_Z
      const s = u * u * (3 - 2 * u)
      const blended = CEILING_OPEN_SKY + (segCap - CEILING_OPEN_SKY) * s
      if (blended < minCap) minCap = blended
    }
  }

  return minCap
}

/**
 * Evaluate exact 3D position `(x, y, z)` and lateral derivative `dxdz` along a single
 * contiguous elevated Metro viaduct run (handling `straight`, `curveEnter`, `curveExit`,
 * and retiring `lingeringMetroExit` tails with exact C1 continuity!).
 *
 * Strictly sets `out.onTrack = true` ONLY where rendered viaduct rails actually exist so
 * a Metro train can NEVER span across non-Metro biomes or extend into open sky past a bridge end.
 */
export function sampleMetroTrackAtZ(profile, z, out, runId = null) {
  out.x = METRO_TRACK_BASE_X
  out.y = profile ? profile.metroDeckY : METRO_TRACK_RAIL_Y
  out.z = z
  out.dxdz = 0
  out.onTrack = false
  out.tailT = 0

  if (!profile || !profile.hasMetro || !profile.segments) return out

  const segs = profile.segments
  const runs = profile.metroRuns
  let selectedRun = null

  if (runs && runs.length > 0) {
    if (runId !== null && runId !== undefined) {
      for (let i = 0; i < runs.length; i += 1) {
        if (runs[i].runId === runId) {
          selectedRun = runs[i]
          break
        }
      }
      if (!selectedRun) return out
    } else {
      // No specific run requested: prefer a run whose Z span covers `z`, else nearest run to `z`
      let bestDist = Infinity
      for (let i = 0; i < runs.length; i += 1) {
        const r = runs[i]
        if (z >= r.minZ && z <= r.maxZ) {
          selectedRun = r
          break
        }
        const d = z < r.minZ ? r.minZ - z : z - r.maxZ
        if (d < bestDist) {
          bestDist = d
          selectedRun = r
        }
      }
    }
  }

  // Handle retiring `lingeringMetroExit` run (1-tile curveExit past slot 0)
  if (selectedRun?.lingerOnly) {
    const linger = profile.lingeringMetroExit
    if (linger && z >= linger.zBack) {
      const t = (z - linger.zBack) / SHARED_TILE_LENGTH
      out.x = METRO_TRACK_BASE_X + METRO_CURVE_SWEEP_X * metroCurveSweepF(t)
      out.y = linger.yBack + METRO_TRACK_RAIL_Y
      out.dxdz = (METRO_CURVE_SWEEP_X * metroCurveSweepDf(t)) / SHARED_TILE_LENGTH
      out.tailT = Math.max(0, t)
      out.onTrack = t <= METRO_CURVE_TAIL_T
    }
    return out
  }

  let firstMetroIdx = selectedRun ? selectedRun.firstIdx : -1
  let lastMetroIdx = selectedRun ? selectedRun.lastIdx : -1

  // Fallback for profiles without `metroRuns` populated: scan ONLY the first contiguous Metro block
  if (firstMetroIdx === -1) {
    for (let i = 0; i < segs.length; i += 1) {
      if (segs[i].biomeId === 'metro') {
        if (firstMetroIdx === -1) firstMetroIdx = i
        lastMetroIdx = i
      } else if (firstMetroIdx !== -1) {
        break
      }
    }
  }

  if (firstMetroIdx === -1) {
    const linger = profile.lingeringMetroExit
    if (linger && z >= linger.zBack) {
      const t = (z - linger.zBack) / SHARED_TILE_LENGTH
      out.x = METRO_TRACK_BASE_X + METRO_CURVE_SWEEP_X * metroCurveSweepF(t)
      out.y = linger.yBack + METRO_TRACK_RAIL_Y
      out.dxdz = (METRO_CURVE_SWEEP_X * metroCurveSweepDf(t)) / SHARED_TILE_LENGTH
      out.tailT = Math.max(0, t)
      out.onTrack = t <= METRO_CURVE_TAIL_T
    }
    return out
  }

  const firstSeg = segs[firstMetroIdx]
  const lastSeg = segs[lastMetroIdx]

  // Entry curve (`curveEnter` starts at `firstSeg.zFront` and extends backward into -Z up to `TAIL_T`)
  if (firstSeg.metroMode === 'curveEnter' && z <= firstSeg.zFront) {
    const t = (firstSeg.zFront - z) / SHARED_TILE_LENGTH
    out.x = METRO_TRACK_BASE_X + METRO_CURVE_SWEEP_X * metroCurveSweepF(t)
    out.y = firstSeg.yBack + METRO_TRACK_RAIL_Y
    out.dxdz = -(METRO_CURVE_SWEEP_X * metroCurveSweepDf(t)) / SHARED_TILE_LENGTH
    out.tailT = Math.max(0, t)
    out.onTrack = t >= -0.02 && t <= METRO_CURVE_TAIL_T
    return out
  }

  // Exit curve (`curveExit` starts at `lastSeg.zBack` and extends forward into +Z up to `TAIL_T`)
  if (lastSeg.metroMode === 'curveExit' && z >= lastSeg.zBack) {
    const t = (z - lastSeg.zBack) / SHARED_TILE_LENGTH
    out.x = METRO_TRACK_BASE_X + METRO_CURVE_SWEEP_X * metroCurveSweepF(t)
    out.y = lastSeg.yBack + METRO_TRACK_RAIL_Y
    out.dxdz = (METRO_CURVE_SWEEP_X * metroCurveSweepDf(t)) / SHARED_TILE_LENGTH
    out.tailT = Math.max(0, t)
    out.onTrack = t >= -0.02 && t <= METRO_CURVE_TAIL_T
    return out
  }

  // Straight section strictly inside `[firstSeg.zBack, lastSeg.zFront]` — ZERO overhang in thin air!
  out.x = METRO_TRACK_BASE_X
  out.y = firstSeg.yBack + METRO_TRACK_RAIL_Y
  out.dxdz = 0
  out.tailT = 0
  out.onTrack = z >= firstSeg.zBack && z <= lastSeg.zFront
  return out
}

export function pickRandomNextBiome(currentBiomeId) {
  const choices = BIOME_IDS.filter((id) => id !== currentBiomeId)
  if (choices.length === 0) return currentBiomeId
  return choices[Math.floor(Math.random() * choices.length)]
}

/**
 * Fisher-Yates shuffle-bag deck guaranteeing EVERY playable biome (`city`, `metro`, `bamboo`,
 * `river`, `canal`, `park`, `shrine`) is visited ONCE in a fresh randomized permutation before
 * any biome repeats! Prevents RNG droughts where Park, Shrine, Bamboo, or Canal rarely appear.
 */
export function createShuffledBiomeBag(excludeBiomeId = null) {
  const bag = BIOME_IDS.filter((id) => id !== excludeBiomeId)
  for (let i = bag.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = bag[i]
    bag[i] = bag[j]
    bag[j] = tmp
  }
  return bag
}

/**
 * Draw the next fair biome from `bag` (mutating `bag` in place and auto-refilling with a fresh
 * Fisher-Yates shuffle when exhausted). If a biome hasn't finished lazy GLB decoding yet, scans
 * forward for the next loaded biome while leaving the unloaded one IN the bag so it still gets
 * played immediately once decoded — zero silent fallback bias toward `city`!
 */
export function drawNextBiomeFromBag(bag, currentBiomeId, loadedSet = null, forbidBiomeId = null) {
  const isEligible = (id) =>
    id !== currentBiomeId &&
    id !== forbidBiomeId &&
    (!loadedSet || loadedSet.has(id))

  for (let i = 0; i < bag.length; i += 1) {
    if (isEligible(bag[i])) {
      return bag.splice(i, 1)[0]
    }
  }

  // Bag had no eligible loaded items left -> refill with all biomes NOT already waiting in bag
  const fresh = createShuffledBiomeBag(null)
  const existing = new Set(bag)
  for (let i = 0; i < fresh.length; i += 1) {
    if (!existing.has(fresh[i])) {
      bag.push(fresh[i])
    }
  }

  for (let i = 0; i < bag.length; i += 1) {
    if (isEligible(bag[i])) {
      return bag.splice(i, 1)[0]
    }
  }

  // Final cold-start fallback if literally only `city` is decoded on Frame 1
  if (loadedSet) {
    for (const id of loadedSet) {
      if (id !== 'crossing' && id !== currentBiomeId && id !== forbidBiomeId) {
        return id
      }
    }
  }
  return currentBiomeId === 'city' ? pickRandomNextBiome('city') : 'city'
}
