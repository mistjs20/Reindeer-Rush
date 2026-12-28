import { ASSETS } from '../assets'
import cityLayout from './cityLayout.json'
import bambooLayout from './bambooLayout.json'
import riverLayout from './riverLayout.json'
import shrineLayout from './shrineLayout.json'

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
    maxRunTiles: 3,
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
    maxRunTiles: 3,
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
    maxRunTiles: 3,
  },
]

export const BIOME_MAP = Object.fromEntries(BIOMES.map((b) => [b.id, b]))
export const BIOME_IDS = BIOMES.map((b) => b.id)

export const SHARED_TILE_LENGTH = 28.0
export const SHARED_ROAD_HALF_WIDTH = 4.875
export const TILE_SLOT_COUNT = 6

/**
 * Create a mutable zero-allocation road surface elevation profile shared across
 * `EnvironmentModel`, `ReindeerSleighModel`, `SantaModel`, `ObstacleSystem`,
 * and `FallingGiftsSystem` so every entity smoothly rides flat roads AND the
 * downhill Shrine staircase with exact continuity.
 */
export function createRoadProfile() {
  return {
    activeBiome: 'city',
    shrinePresence: 0,
    cartSlope: 0,
    segments: Array.from({ length: TILE_SLOT_COUNT }, (_, idx) => ({
      biomeId: 'city',
      zBack: (idx - 2.5) * SHARED_TILE_LENGTH,
      zFront: (idx - 1.5) * SHARED_TILE_LENGTH,
      yBack: 0,
      yFront: 0,
      slope: 0,
    })),
  }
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

export function pickRandomNextBiome(currentBiomeId) {
  const choices = BIOME_IDS.filter((id) => id !== currentBiomeId)
  if (choices.length === 0) return currentBiomeId
  return choices[Math.floor(Math.random() * choices.length)]
}
