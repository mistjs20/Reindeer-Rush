import { create } from 'zustand'
import { INITIAL_HARDWARE } from '../utils/deviceProfile'

const STORAGE_KEY = 'reindeer_rush_save_v1'

export const DIFFICULTY_PRESETS = {
  chill: {
    id: 'chill',
    label: 'Chill',
    tagline: 'Cozy pace · Enjoy the snow',
    baseSpeed: 5.6,
    maxSpeed: 9.8,
    rampMeters: 500,
    overdrivePer200m: 0.28,
    overdriveCap: 1.0,
  },
  classic: {
    id: 'classic',
    label: 'Classic',
    tagline: 'Balanced arcade holiday chase',
    baseSpeed: 6.6,
    maxSpeed: 12.6,
    rampMeters: 430,
    overdrivePer200m: 0.36,
    overdriveCap: 1.4,
  },
  turbo: {
    id: 'turbo',
    label: 'Turbo',
    tagline: 'Blistering sleigh sprint!',
    baseSpeed: 8.2,
    maxSpeed: 15.0,
    rampMeters: 370,
    overdrivePer200m: 0.42,
    overdriveCap: 1.6,
  },
}

/**
 * Compute progressive chase speed from live run distance:
 * - Brisk concave-out acceleration (`ramp^0.85`) so speed gains feel exciting right by 80-150m
 * - Gentle endless overdrive past `rampMeters` so deep high-score runs keep escalating cleanly!
 */
export function computeProgressiveChaseSpeed(distance, diffOrTel) {
  const base = diffOrTel?.baseSpeed ?? 6.6
  const max = diffOrTel?.maxSpeed ?? 12.6
  const rampMeters = Math.max(1, diffOrTel?.rampMeters ?? 430)
  const d = Math.max(0, distance || 0)
  const linearRamp = Math.min(1, d / rampMeters)
  const curvedRamp = Math.pow(linearRamp, 0.85)
  let spd = base + (max - base) * curvedRamp
  if (d > rampMeters && max > base) {
    const extraPer200 = diffOrTel?.overdrivePer200m ?? 0.35
    const cap = diffOrTel?.overdriveCap ?? 1.4
    const extra = Math.min(cap, ((d - rampMeters) / 200) * extraPer200)
    spd += extra
  }
  return spd
}

export const GRAPHICS_PRESETS = {
  low: {
    id: 'low',
    label: 'Low',
    dpr: 0.8,
    bloomEnabled: false,
    bloomIntensity: 0.4,
    bloomMsaa: 0,
    sunShadow: false,
    snowDensity: 'light',
    lowEndMode: true,
    showBuildings: true,
    showTrafficLights: true,
    atmosphere: 'default',
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    dpr: 1.0,
    bloomEnabled: true,
    bloomIntensity: 0.52,
    bloomMsaa: 0,
    sunShadow: false,
    snowDensity: 'normal',
    lowEndMode: false,
    showBuildings: true,
    showTrafficLights: true,
    atmosphere: 'default',
  },
  high: {
    id: 'high',
    label: 'High',
    dpr: 1.5,
    bloomEnabled: true,
    bloomIntensity: 0.62,
    bloomMsaa: 2,
    sunShadow: false,
    snowDensity: 'normal',
    lowEndMode: false,
    showBuildings: true,
    showTrafficLights: true,
    atmosphere: 'default',
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    dpr: 2.0,
    bloomEnabled: true,
    bloomIntensity: 0.78,
    bloomMsaa: 4,
    sunShadow: true,
    snowDensity: 'blizzard',
    lowEndMode: false,
    showBuildings: true,
    showTrafficLights: true,
    atmosphere: 'cinematic',
  },
}

export const ATMOSPHERE_PRESETS = {
  default: {
    id: 'default',
    label: 'Moonlit Snow',
    patch: {
      worldLight: 1.0,
      skyDarkness: 1.0,
      ambientIntensity: 0.88,
      fogNear: 24,
      fogFar: 68,
      intensity: 1.2,
      emissiveScale: 1.0,
      lampCones: 1.0,
      roadPools: 1.0,
      carBeams: 1.0,
      trainGlow: 1.0,
      localBounce: 1.0,
      bloomRadius: 0.72,
      bloomThreshold: 1.0,
      bloomSmoothing: 0.22,
    },
  },
  cinematic: {
    id: 'cinematic',
    label: 'Cozy Lantern',
    patch: {
      worldLight: 0.66,
      skyDarkness: 0.6,
      ambientIntensity: 0.68,
      fogNear: 24,
      fogFar: 70,
      intensity: 1.1,
      emissiveScale: 1.24,
      lampCones: 1.4,
      roadPools: 1.25,
      carBeams: 1.25,
      trainGlow: 1.25,
      localBounce: 1.3,
      bloomRadius: 0.76,
      bloomThreshold: 0.98,
      bloomSmoothing: 0.24,
    },
  },
  deepNight: {
    id: 'deepNight',
    label: 'Silent Night',
    patch: {
      worldLight: 0.48,
      skyDarkness: 0.36,
      ambientIntensity: 0.52,
      fogNear: 22,
      fogFar: 66,
      intensity: 0.95,
      emissiveScale: 1.38,
      lampCones: 1.35,
      roadPools: 1.4,
      carBeams: 1.35,
      trainGlow: 1.35,
      localBounce: 1.55,
      bloomRadius: 0.78,
      bloomThreshold: 0.95,
      bloomSmoothing: 0.26,
    },
  },
  neonGlow: {
    id: 'neonGlow',
    label: 'Festive Neon',
    patch: {
      worldLight: 0.4,
      skyDarkness: 0.26,
      ambientIntensity: 0.46,
      fogNear: 20,
      fogFar: 64,
      intensity: 0.88,
      emissiveScale: 1.62,
      lampCones: 1.52,
      roadPools: 1.6,
      carBeams: 1.52,
      trainGlow: 1.48,
      localBounce: 1.72,
      bloomRadius: 0.82,
      bloomThreshold: 0.88,
      bloomSmoothing: 0.3,
    },
  },
}

export const SNOW_DENSITY_COUNTS = {
  off: 0,
  light: 120,
  normal: 520,
  blizzard: 820,
}

export const STARTING_BIOME_OPTIONS = [
  { id: 'city', label: 'Yuki City' },
  { id: 'metro', label: 'Metro Line' },
  { id: 'bamboo', label: 'Bamboo Grove' },
  { id: 'river', label: 'Winter Bridge' },
  { id: 'park', label: 'Snowy Park' },
  { id: 'shrine', label: 'Torii Shrine' },
]

function buildAutoDefaultSettings() {
  const tier = INITIAL_HARDWARE.recommendedPreset
  const isMobile = INITIAL_HARDWARE.isMobileDevice
  const basePreset = GRAPHICS_PRESETS[tier] || GRAPHICS_PRESETS.high

  return {
    // Graphics (auto-tuned on first visit for low-end mobile / standard mobile / desktop!)
    graphicsPreset: basePreset.id,
    dpr: isMobile ? Math.min(basePreset.dpr, 1.0) : basePreset.dpr,
    // Skip heavy multi-pass HDR Bloom by default on mobile GPUs for locked 60 FPS (toggleable in Options!)
    bloomEnabled: isMobile ? false : basePreset.bloomEnabled,
    bloomIntensity: basePreset.bloomIntensity,
    bloomMsaa: isMobile ? 0 : basePreset.bloomMsaa,
    sunShadow: basePreset.sunShadow,
    snowDensity: isMobile && tier !== 'high' ? 'light' : basePreset.snowDensity,
    lowEndMode: tier === 'low',
    atmosphere: basePreset.atmosphere,
    worldBrightness: 1.0,
    showBuildings: basePreset.showBuildings,
    showTrafficLights: basePreset.showTrafficLights,
    showFps: true,

    // Gameplay
    difficulty: 'classic',
    startingBiome: 'city',
    autoCycleBiomes: true,
    laneCameraEnabled: true,
    showLaneAlerts: true,
    showControlHints: true,

    // Audio
    masterVolume: 0.72,
    musicVolume: 0.55,
    sfxVolume: 0.85,
    ambienceVolume: 0.72,
    musicEnabled: true,
    sfxEnabled: true,
    ambienceEnabled: true,
    alertsEnabled: true,
  }
}

export const DEFAULT_SETTINGS = buildAutoDefaultSettings()

const DEFAULT_RECORDS = {
  bestScore: 0,
  bestDistance: 0,
  bestCombo: 0,
  totalGifts: 0,
  totalRuns: 0,
}

function loadSavedData() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { settings: { ...DEFAULT_SETTINGS }, records: { ...DEFAULT_RECORDS } }
    const parsed = JSON.parse(raw)
    return {
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings || {}),
      },
      records: {
        ...DEFAULT_RECORDS,
        ...(parsed.records || {}),
      },
    }
  } catch {
    return { settings: { ...DEFAULT_SETTINGS }, records: { ...DEFAULT_RECORDS } }
  }
}

function persistData(settings, records) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ settings, records }))
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

const initial = typeof window !== 'undefined'
  ? loadSavedData()
  : { settings: { ...DEFAULT_SETTINGS }, records: { ...DEFAULT_RECORDS } }

export const useGameStore = create((set, get) => ({
  settings: initial.settings,
  records: initial.records,

  updateSettings: (patch) => {
    const prev = get().settings
    const next = { ...prev, ...patch }

    // If user manually tweaks a graphics knob without specifying a preset, mark preset as 'custom'
    const gfxKeys = ['dpr', 'bloomEnabled', 'bloomIntensity', 'bloomMsaa', 'sunShadow', 'snowDensity', 'lowEndMode', 'showBuildings', 'showTrafficLights']
    if (!('graphicsPreset' in patch) && gfxKeys.some((k) => k in patch)) {
      next.graphicsPreset = 'custom'
    }

    // Sync worldBrightness when switching atmosphere presets
    if ('atmosphere' in patch && !('worldBrightness' in patch)) {
      const atm = ATMOSPHERE_PRESETS[patch.atmosphere]
      if (atm) {
        next.worldBrightness = atm.patch.worldLight
      }
    }

    persistData(next, get().records)
    set({ settings: next })
  },

  applyGraphicsPreset: (presetId) => {
    const preset = GRAPHICS_PRESETS[presetId]
    if (!preset) return
    const atm = ATMOSPHERE_PRESETS[preset.atmosphere] || ATMOSPHERE_PRESETS.default
    const next = {
      ...get().settings,
      graphicsPreset: preset.id,
      dpr: preset.dpr,
      bloomEnabled: preset.bloomEnabled,
      bloomIntensity: preset.bloomIntensity,
      bloomMsaa: preset.bloomMsaa,
      sunShadow: preset.sunShadow,
      snowDensity: preset.snowDensity,
      lowEndMode: Boolean(preset.lowEndMode),
      showBuildings: preset.showBuildings,
      showTrafficLights: preset.showTrafficLights,
      atmosphere: preset.atmosphere,
      worldBrightness: atm.patch.worldLight,
    }
    persistData(next, get().records)
    set({ settings: next })
  },

  resetSettings: () => {
    const next = { ...DEFAULT_SETTINGS }
    persistData(next, get().records)
    set({ settings: next })
  },

  recordRunResult: ({ score, distance, maxCombo }) => {
    const prev = get().records
    const cleanScore = Math.max(0, Math.floor(score || 0))
    const cleanDist = Math.max(0, Math.floor(distance || 0))
    const cleanCombo = Math.max(0, Math.floor(maxCombo || 0))

    const isNewBestScore = cleanScore > 0 && cleanScore > prev.bestScore
    const isNewBestDistance = cleanDist > 0 && cleanDist > prev.bestDistance

    const next = {
      bestScore: Math.max(prev.bestScore, cleanScore),
      bestDistance: Math.max(prev.bestDistance, cleanDist),
      bestCombo: Math.max(prev.bestCombo, cleanCombo),
      totalGifts: prev.totalGifts + cleanScore,
      totalRuns: prev.totalRuns + 1,
    }
    persistData(get().settings, next)
    set({ records: next })
    return { isNewBestScore, isNewBestDistance, records: next }
  },
}))
