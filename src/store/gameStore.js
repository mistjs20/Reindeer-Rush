import { create } from 'zustand'

const STORAGE_KEY = 'reindeer_rush_save_v1'

export const DIFFICULTY_PRESETS = {
  chill: {
    id: 'chill',
    label: 'Chill',
    tagline: 'Cozy pace · Enjoy the snow',
    baseSpeed: 5.6,
    maxSpeed: 9.2,
    rampMeters: 1050,
    overdrivePer200m: 0.2,
    overdriveCap: 0.9,
  },
  classic: {
    id: 'classic',
    label: 'Classic',
    tagline: 'Balanced arcade holiday chase',
    baseSpeed: 6.4,
    maxSpeed: 11.4,
    rampMeters: 900,
    overdrivePer200m: 0.24,
    overdriveCap: 1.2,
  },
  turbo: {
    id: 'turbo',
    label: 'Turbo',
    tagline: 'Blistering sleigh sprint!',
    baseSpeed: 7.8,
    maxSpeed: 13.8,
    rampMeters: 760,
    overdrivePer200m: 0.3,
    overdriveCap: 1.4,
  },
}

/**
 * Compute progressive chase speed from live run distance:
 * - Relaxed opening cruise that builds gradually over a longer chase (`ramp^1.15` across ~900m)
 * - Smooth endless overdrive past `rampMeters` so deep high-score runs keep escalating cleanly!
 */
export function computeProgressiveChaseSpeed(distance, diffOrTel) {
  const base = diffOrTel?.baseSpeed ?? 6.4
  const max = diffOrTel?.maxSpeed ?? 11.4
  const rampMeters = Math.max(1, diffOrTel?.rampMeters ?? 900)
  const d = Math.max(0, distance || 0)
  const linearRamp = Math.min(1, d / rampMeters)
  const curvedRamp = Math.pow(linearRamp, 1.15)
  let spd = base + (max - base) * curvedRamp
  if (d > rampMeters && max > base) {
    const extraPer200 = diffOrTel?.overdrivePer200m ?? 0.24
    const cap = diffOrTel?.overdriveCap ?? 1.2
    const extra = Math.min(cap, ((d - rampMeters) / 200) * extraPer200)
    spd += extra
  }
  return spd
}

/**
 * Single master winter-night lighting & bloom configuration ("Cozy Lantern").
 * Tweak any value below directly to dial in the exact look across the entire game!
 */
export const COZY_LANTERN_LIGHTING = {
  pos: [-14.0, 15.25, 17.25],
  intensity: 1.1,
  worldLight: 0.66,
  skyDarkness: 0.6,
  ambientIntensity: 0.68,
  fogNear: 24,
  fogFar: 70,
  emissiveScale: 1.24,
  lampCones: 1.4,
  roadPools: 1.25,
  carBeams: 1.25,
  trainGlow: 1.25,
  localBounce: 1.3,
  bloomIntensity: 0.76,
  bloomRadius: 0.86,
  bloomThreshold: 0.96,
  bloomSmoothing: 0.36,
  sunShadow: false,
  antlerShadow: false,
}

export const GRAPHICS_PRESETS = {
  low: {
    id: 'low',
    label: 'Low',
    dpr: 0.8,
    bloomMsaa: 0,
    lowEndMode: true,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    dpr: 1.0,
    bloomMsaa: 0,
    lowEndMode: false,
  },
  high: {
    id: 'high',
    label: 'High',
    dpr: 1.5,
    bloomMsaa: 2,
    lowEndMode: false,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    dpr: 2.0,
    bloomMsaa: 2,
    lowEndMode: false,
  },
}

export const PRESET_STEP_ORDER = ['ultra', 'high', 'medium', 'low']

export function getLowerGraphicsPreset(presetId) {
  const idx = PRESET_STEP_ORDER.indexOf(presetId)
  if (idx === -1) return 'high'
  return idx < PRESET_STEP_ORDER.length - 1 ? PRESET_STEP_ORDER[idx + 1] : null
}

export const SNOW_DENSITY_COUNTS = {
  off: 0,
  light: 120,
  normal: 520,
  blizzard: 820,
}

function buildAutoDefaultSettings() {
  // Always launch on Ultra by default; first-time FPS benchmark steps down if < 30 FPS and saves.
  const basePreset = GRAPHICS_PRESETS.ultra

  return {
    // Graphics (Cozy Lantern lighting, HDR Bloom ON & Blizzard snowfall locked as crisp defaults)
    graphicsPreset: basePreset.id,
    dpr: basePreset.dpr,
    bloomEnabled: !basePreset.lowEndMode,
    bloomMsaa: basePreset.bloomMsaa,
    snowDensity: 'blizzard',
    lowEndMode: Boolean(basePreset.lowEndMode),
    autoBenchmarkDone: false,
    showBuildings: true,
    showTrafficLights: true,
    showFps: true,

    // Gameplay (always starts in Yuki City with endless biome rotation & full arcade HUD)
    difficulty: 'classic',
    startingBiome: 'city',
    autoCycleBiomes: true,
    laneCameraEnabled: true,
    showLaneAlerts: true,
    showControlHints: true,

    // Audio (clean 4-switch control: Master On/Off, SFX, Car Horns, Trains)
    audioEnabled: true,
    sfxEnabled: true,
    carHornsEnabled: true,
    trainsEnabled: true,
    masterVolume: 0.72,
    musicVolume: 0.55,
    sfxVolume: 0.85,
    ambienceVolume: 0.72,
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
    const saved = parsed.settings || {}
    const presetKey = GRAPHICS_PRESETS[saved.graphicsPreset]
      ? saved.graphicsPreset
      : saved.lowEndMode
        ? 'low'
        : DEFAULT_SETTINGS.graphicsPreset
    const presetObj = GRAPHICS_PRESETS[presetKey] || GRAPHICS_PRESETS.ultra
    const lowEnd = typeof saved.lowEndMode === 'boolean' ? saved.lowEndMode : Boolean(presetObj.lowEndMode)
    // Preserve user's saved preset on subsequent launches; only keep benchmarking if a first-time
    // benchmark explicitly saved `autoBenchmarkDone: false` mid-step-down.
    const autoBenchmarkDone =
      typeof saved.autoBenchmarkDone === 'boolean' ? saved.autoBenchmarkDone : true
    const audioEnabled =
      typeof saved.audioEnabled === 'boolean'
        ? saved.audioEnabled
        : saved.musicEnabled === false && saved.sfxEnabled === false && saved.ambienceEnabled === false
          ? false
          : true

    return {
      settings: {
        ...DEFAULT_SETTINGS,
        graphicsPreset: presetObj.id,
        dpr: lowEnd ? Math.min(presetObj.dpr, 0.85) : presetObj.dpr,
        bloomMsaa: presetObj.bloomMsaa,
        lowEndMode: lowEnd,
        autoBenchmarkDone,
        showFps: typeof saved.showFps === 'boolean' ? saved.showFps : DEFAULT_SETTINGS.showFps,
        audioEnabled,
        sfxEnabled: typeof saved.sfxEnabled === 'boolean' ? saved.sfxEnabled : true,
        carHornsEnabled:
          typeof saved.carHornsEnabled === 'boolean'
            ? saved.carHornsEnabled
            : typeof saved.alertsEnabled === 'boolean'
              ? saved.alertsEnabled
              : true,
        trainsEnabled:
          typeof saved.trainsEnabled === 'boolean'
            ? saved.trainsEnabled
            : typeof saved.alertsEnabled === 'boolean'
              ? saved.alertsEnabled
              : true,
        // Always enforce locked Cozy Lantern / HDR Bloom / Blizzard / Yuki City defaults!
        bloomEnabled: !lowEnd,
        snowDensity: 'blizzard',
        showBuildings: true,
        showTrafficLights: true,
        startingBiome: 'city',
        difficulty: 'classic',
        autoCycleBiomes: true,
        laneCameraEnabled: true,
        showLaneAlerts: true,
        showControlHints: true,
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

    // Any manual graphics adjustment overrides first-time auto-downgrade permanently
    const gfxKeys = ['graphicsPreset', 'dpr', 'bloomMsaa', 'lowEndMode']
    if (gfxKeys.some((k) => k in patch)) {
      next.autoBenchmarkDone = true
    }

    persistData(next, get().records)
    set({ settings: next })
  },

  // Manual user preset selection in Options: permanently overrides & disables first-time auto-downgrade
  applyGraphicsPreset: (presetId) => {
    const preset = GRAPHICS_PRESETS[presetId]
    if (!preset) return
    const next = {
      ...get().settings,
      graphicsPreset: preset.id,
      dpr: preset.dpr,
      bloomEnabled: !preset.lowEndMode,
      bloomMsaa: preset.bloomMsaa,
      lowEndMode: Boolean(preset.lowEndMode),
      autoBenchmarkDone: true,
      snowDensity: 'blizzard',
      showBuildings: true,
      showTrafficLights: true,
    }
    persistData(next, get().records)
    set({ settings: next })
  },

  // First-time-only automatic FPS step-down: saves stepped-down preset and continues until >= 30 FPS or 'low'
  applyAutoGraphicsPreset: (presetId, markDone = false) => {
    const preset = GRAPHICS_PRESETS[presetId]
    if (!preset) return
    const next = {
      ...get().settings,
      graphicsPreset: preset.id,
      dpr: preset.dpr,
      bloomEnabled: !preset.lowEndMode,
      bloomMsaa: preset.bloomMsaa,
      lowEndMode: Boolean(preset.lowEndMode),
      autoBenchmarkDone: Boolean(markDone),
      snowDensity: 'blizzard',
      showBuildings: true,
      showTrafficLights: true,
    }
    persistData(next, get().records)
    set({ settings: next })
  },

  // Lock in & persist the current preset once first-time FPS check passes (>= 30 FPS) or reaches 'low'
  completeAutoBenchmark: () => {
    const prev = get().settings
    if (prev.autoBenchmarkDone) return
    const next = { ...prev, autoBenchmarkDone: true }
    persistData(next, get().records)
    set({ settings: next })
  },

  resetSettings: () => {
    const next = { ...DEFAULT_SETTINGS, autoBenchmarkDone: true }
    persistData(next, get().records)
    set({ settings: next })
  },

  recordRunResult: ({ score = 0, distance = 0, maxCombo = 0 }) => {
    const prev = get().records
    const cleanScore = Math.max(0, Math.floor(score))
    const cleanDist = Math.max(0, Math.floor(distance))
    const cleanCombo = Math.max(0, Math.floor(maxCombo))

    const isNewBestScore = cleanScore > prev.bestScore && cleanScore > 0
    const isNewBestDistance = cleanDist > prev.bestDistance && cleanDist > 0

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
