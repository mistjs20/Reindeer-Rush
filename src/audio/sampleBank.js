import { getAssetUrl } from '../config/assets'

/**
 * Manifest of all 68 AAC-LC (`.m4a`) game audio files under `public/game-assets/audio/`.
 * Split into `TIER1` (critical Menu, UI, Cutscene, Core Gameplay & Chase music) and
 * `TIER2` (biome ambience, traffic, trains, surface variations) for fast cold-start
 * streaming with zero frame drops on desktop and mobile.
 */
export const AUDIO_FILES = {
  // Music (stereo seamless loops)
  music_menu_loop: 'audio/music_menu_loop.m4a',
  music_chase_loop: 'audio/music_chase_loop.m4a',

  // Ambience & Sleigh Beds (stereo seamless loops)
  amb_winter_wind_loop: 'audio/amb_winter_wind_loop.m4a',
  amb_city_hum_loop: 'audio/amb_city_hum_loop.m4a',
  amb_bamboo_rustle_loop: 'audio/amb_bamboo_rustle_loop.m4a',
  amb_river_water_loop: 'audio/amb_river_water_loop.m4a',
  amb_shrine_aurora_drone_loop: 'audio/amb_shrine_aurora_drone_loop.m4a',
  amb_ground_train_rumble_loop: 'audio/amb_ground_train_rumble_loop.m4a',
  amb_metro_train_loop: 'audio/amb_metro_train_loop.m4a',
  sfx_sleigh_bells_loop: 'audio/sfx_sleigh_bells_loop.m4a',

  // Ambience Spot One-Shots (mono)
  amb_bird_uguisu: 'audio/amb_bird_uguisu.m4a',
  amb_bird_chirp_01: 'audio/amb_bird_chirp_01.m4a',
  amb_bird_chirp_02: 'audio/amb_bird_chirp_02.m4a',
  amb_bird_chirp_03: 'audio/amb_bird_chirp_03.m4a',
  amb_bamboo_knock: 'audio/amb_bamboo_knock.m4a',
  amb_shrine_wind_chime_01: 'audio/amb_shrine_wind_chime_01.m4a',
  amb_shrine_wind_chime_02: 'audio/amb_shrine_wind_chime_02.m4a',
  amb_shrine_wind_chime_03: 'audio/amb_shrine_wind_chime_03.m4a',
  amb_crossing_bell: 'audio/amb_crossing_bell.m4a',
  amb_train_rail_clack: 'audio/amb_train_rail_clack.m4a',

  // Player / Gameplay SFX (mono)
  sfx_jump: 'audio/sfx_jump.m4a',
  sfx_double_jump: 'audio/sfx_double_jump.m4a',
  sfx_fast_fall: 'audio/sfx_fast_fall.m4a',
  sfx_land_ground: 'audio/sfx_land_ground.m4a',
  sfx_land_train_roof: 'audio/sfx_land_train_roof.m4a',
  sfx_land_boat: 'audio/sfx_land_boat.m4a',
  sfx_lane_switch: 'audio/sfx_lane_switch.m4a',
  sfx_footstep_snow_01: 'audio/sfx_footstep_snow_01.m4a',
  sfx_footstep_snow_02: 'audio/sfx_footstep_snow_02.m4a',
  sfx_footstep_snow_03: 'audio/sfx_footstep_snow_03.m4a',
  sfx_footstep_snow_04: 'audio/sfx_footstep_snow_04.m4a',
  sfx_footstep_stone_01: 'audio/sfx_footstep_stone_01.m4a',
  sfx_footstep_stone_02: 'audio/sfx_footstep_stone_02.m4a',
  sfx_footstep_stone_03: 'audio/sfx_footstep_stone_03.m4a',
  sfx_footstep_stone_04: 'audio/sfx_footstep_stone_04.m4a',
  sfx_footstep_wood_01: 'audio/sfx_footstep_wood_01.m4a',
  sfx_footstep_wood_02: 'audio/sfx_footstep_wood_02.m4a',
  sfx_footstep_wood_03: 'audio/sfx_footstep_wood_03.m4a',
  sfx_footstep_wood_04: 'audio/sfx_footstep_wood_04.m4a',
  sfx_gift_collect: 'audio/sfx_gift_collect.m4a',

  // Crash / Game Over SFX (mono)
  sfx_crash_vehicle: 'audio/sfx_crash_vehicle.m4a',
  sfx_crash_train: 'audio/sfx_crash_train.m4a',
  sfx_crash_water: 'audio/sfx_crash_water.m4a',
  sfx_new_best_fanfare: 'audio/sfx_new_best_fanfare.m4a',

  // Reindeer & Sleigh SFX (mono)
  sfx_sleigh_leap: 'audio/sfx_sleigh_leap.m4a',
  sfx_sleigh_land: 'audio/sfx_sleigh_land.m4a',

  // Traffic Horns & Pass-bys (mono)
  sfx_horn_taxi: 'audio/sfx_horn_taxi.m4a',
  sfx_horn_kei: 'audio/sfx_horn_kei.m4a',
  sfx_horn_bike: 'audio/sfx_horn_bike.m4a',
  sfx_horn_cart: 'audio/sfx_horn_cart.m4a',
  sfx_passby_car: 'audio/sfx_passby_car.m4a',
  sfx_passby_bike: 'audio/sfx_passby_bike.m4a',
  sfx_passby_cart: 'audio/sfx_passby_cart.m4a',

  // Trains (mono)
  sfx_train_horn_ground: 'audio/sfx_train_horn_ground.m4a',
  sfx_train_horn_metro: 'audio/sfx_train_horn_metro.m4a',
  sfx_crossing_warning_ding: 'audio/sfx_crossing_warning_ding.m4a',

  // Opening Cutscene SFX (mono)
  sfx_grinch_tiptoe_01: 'audio/sfx_grinch_tiptoe_01.m4a',
  sfx_grinch_tiptoe_02: 'audio/sfx_grinch_tiptoe_02.m4a',
  sfx_grinch_tiptoe_03: 'audio/sfx_grinch_tiptoe_03.m4a',
  sfx_grinch_hop: 'audio/sfx_grinch_hop.m4a',
  sfx_santa_startled: 'audio/sfx_santa_startled.m4a',
  sfx_sleigh_peel_out: 'audio/sfx_sleigh_peel_out.m4a',
  sfx_start_fanfare: 'audio/sfx_start_fanfare.m4a',
  sfx_mug_shatter: 'audio/sfx_mug_shatter.m4a',

  // UI SFX (mono)
  sfx_ui_click: 'audio/sfx_ui_click.m4a',
  sfx_ui_hover: 'audio/sfx_ui_hover.m4a',
  sfx_ui_toggle_on: 'audio/sfx_ui_toggle_on.m4a',
  sfx_ui_toggle_off: 'audio/sfx_ui_toggle_off.m4a',
}

// High-priority sounds needed immediately on Main Menu, Opening Cutscene & Opening City Chase
const TIER1_KEYS = [
  'sfx_ui_click',
  'sfx_ui_hover',
  'sfx_ui_toggle_on',
  'sfx_ui_toggle_off',
  'sfx_start_fanfare',
  'music_menu_loop',
  'amb_winter_wind_loop',
  'amb_city_hum_loop',
  'sfx_grinch_tiptoe_01',
  'sfx_grinch_tiptoe_02',
  'sfx_grinch_tiptoe_03',
  'sfx_grinch_hop',
  'sfx_santa_startled',
  'sfx_mug_shatter',
  'sfx_sleigh_peel_out',
  'music_chase_loop',
  'sfx_sleigh_bells_loop',
  'sfx_jump',
  'sfx_double_jump',
  'sfx_fast_fall',
  'sfx_land_ground',
  'sfx_lane_switch',
  'sfx_gift_collect',
  'sfx_crash_vehicle',
  'sfx_footstep_snow_01',
  'sfx_footstep_snow_02',
  'sfx_footstep_snow_03',
  'sfx_footstep_snow_04',
  'sfx_horn_taxi',
  'sfx_horn_kei',
  'sfx_passby_car',
]

const TIER1_SET = new Set(TIER1_KEYS)
const TIER2_KEYS = Object.keys(AUDIO_FILES).filter((k) => !TIER1_SET.has(k))

const MAX_CONCURRENT_FETCHES = 4

/**
 * Progressive, concurrency-limited Web Audio `AudioBuffer` loader & cache.
 * - Uses `getAssetUrl()` so local dev & Cloudflare R2 CDN work automatically.
 * - Deduplicates concurrent requests and notifies listeners (`onBufferReady`)
 *   the instant any loop or music buffer finishes decoding.
 */
export class SampleBank {
  constructor(bus) {
    this.bus = bus
    this.buffers = new Map()
    this.inFlight = new Map()
    this.failed = new Set()
    this.queue = []
    this.activeCount = 0
    this.preloadStarted = false
    this.listeners = new Set()
    this.lastVariantIndex = new Map()
  }

  onBufferReady(cb) {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  notifyReady(key, buffer) {
    for (const cb of this.listeners) {
      try {
        cb(key, buffer)
      } catch {
        // Ignore individual listener errors so other audio systems still receive buffers
      }
    }
  }

  /**
   * Kick off staged background loading of Tier 1 (immediate Menu/Cutscene/Core)
   * followed by Tier 2 (all secondary biomes, traffic, trains & surface variations).
   */
  preloadAll() {
    if (this.preloadStarted) return
    this.preloadStarted = true
    for (let i = 0; i < TIER1_KEYS.length; i += 1) {
      this.enqueue(TIER1_KEYS[i], false)
    }
    for (let i = 0; i < TIER2_KEYS.length; i += 1) {
      this.enqueue(TIER2_KEYS[i], false)
    }
    this.pumpQueue()
  }

  /**
   * Retrieve a decoded `AudioBuffer` synchronously if ready; otherwise trigger a
   * high-priority fetch so subsequent triggers play the real sample immediately.
   */
  get(key) {
    const buf = this.buffers.get(key)
    if (buf) return buf
    if (AUDIO_FILES[key] && !this.inFlight.has(key) && !this.failed.has(key)) {
      this.enqueue(key, true)
      this.pumpQueue()
    }
    return null
  }

  /**
   * Pick a random ready variation from `keys` without repeating the previous index twice in a row.
   */
  pickVariant(groupKey, keys) {
    const readyIndices = []
    for (let i = 0; i < keys.length; i += 1) {
      const buf = this.get(keys[i])
      if (buf) readyIndices.push(i)
    }
    if (readyIndices.length === 0) return null
    if (readyIndices.length === 1) {
      const onlyIdx = readyIndices[0]
      this.lastVariantIndex.set(groupKey, onlyIdx)
      return this.buffers.get(keys[onlyIdx])
    }
    const prevIdx = this.lastVariantIndex.get(groupKey)
    let chosenIdx = readyIndices[Math.floor(Math.random() * readyIndices.length)]
    if (chosenIdx === prevIdx) {
      const pos = readyIndices.indexOf(chosenIdx)
      chosenIdx = readyIndices[(pos + 1) % readyIndices.length]
    }
    this.lastVariantIndex.set(groupKey, chosenIdx)
    return this.buffers.get(keys[chosenIdx])
  }

  enqueue(key, highPriority = false) {
    if (!AUDIO_FILES[key] || this.buffers.has(key) || this.inFlight.has(key) || this.failed.has(key)) {
      return
    }
    const existingIdx = this.queue.indexOf(key)
    if (existingIdx !== -1) {
      if (highPriority && existingIdx > 0) {
        this.queue.splice(existingIdx, 1)
        this.queue.unshift(key)
      }
      return
    }
    if (highPriority) {
      this.queue.unshift(key)
    } else {
      this.queue.push(key)
    }
  }

  pumpQueue() {
    const ctx = this.bus.ensureContext()
    if (!ctx) return
    while (this.activeCount < MAX_CONCURRENT_FETCHES && this.queue.length > 0) {
      const key = this.queue.shift()
      if (!key || this.buffers.has(key) || this.inFlight.has(key) || this.failed.has(key)) {
        continue
      }
      this.loadKey(key, ctx)
    }
  }

  loadKey(key, ctx) {
    const relPath = AUDIO_FILES[key]
    if (!relPath) return
    const url = getAssetUrl(relPath)
    this.activeCount += 1

    const promise = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.arrayBuffer()
      })
      .then((arr) => ctx.decodeAudioData(arr))
      .then((decoded) => {
        this.buffers.set(key, decoded)
        this.inFlight.delete(key)
        this.activeCount = Math.max(0, this.activeCount - 1)
        this.notifyReady(key, decoded)
        this.pumpQueue()
        return decoded
      })
      .catch(() => {
        this.failed.add(key)
        this.inFlight.delete(key)
        this.activeCount = Math.max(0, this.activeCount - 1)
        this.pumpQueue()
        return null
      })

    this.inFlight.set(key, promise)
  }

  getStats() {
    return {
      total: Object.keys(AUDIO_FILES).length,
      loaded: this.buffers.size,
      inFlight: this.inFlight.size,
      queued: this.queue.length,
      failed: this.failed.size,
    }
  }
}
