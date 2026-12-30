/**
 * Sample-Based Action, Character Foley, Vehicle Horn, Sleigh, Train, Cutscene & UI SFX Engine.
 *
 * Uses pre-decoded mono AAC-LC `AudioBuffer`s from `SampleBank` with:
 *  - Non-repeating multi-variation cycling (snow/stone/wood footsteps, Grinch tiptoes)
 *  - Musical combo pitch climb on gift pickups
 *  - Organic subtle pitch jitter so rapid repeats feel natural
 *  - Per-channel Options gating (`sfxEnabled`, `carHornsEnabled`, `trainsEnabled`)
 *  - Rate limiting & stereo panning so gameplay mixes stay punchy and never clip
 */

const FOOTSTEP_SNOW_KEYS = [
  'sfx_footstep_snow_01',
  'sfx_footstep_snow_02',
  'sfx_footstep_snow_03',
  'sfx_footstep_snow_04',
]
const FOOTSTEP_STONE_KEYS = [
  'sfx_footstep_stone_01',
  'sfx_footstep_stone_02',
  'sfx_footstep_stone_03',
  'sfx_footstep_stone_04',
]
const FOOTSTEP_WOOD_KEYS = [
  'sfx_footstep_wood_01',
  'sfx_footstep_wood_02',
  'sfx_footstep_wood_03',
  'sfx_footstep_wood_04',
]
const GRINCH_TIPTOE_KEYS = ['sfx_grinch_tiptoe_01', 'sfx_grinch_tiptoe_02', 'sfx_grinch_tiptoe_03']

export class SfxEngine {
  constructor(bus, samples) {
    this.bus = bus
    this.samples = samples
    this.lastHornAt = 0
    this.lastPassByAt = 0
    this.lastGroundTrainHornAt = 0
    this.lastMetroTrainHornAt = 0
    this.lastHoverAt = 0
  }

  ready() {
    if (!this.bus.unlocked || !this.bus.ctx) return false
    if (
      this.bus.config.audioEnabled === false ||
      !this.bus.config.sfxEnabled ||
      this.bus.config.masterVolume <= 0.004
    ) {
      return false
    }
    return true
  }

  channelReady(flagKey) {
    if (!this.bus.unlocked || !this.bus.ctx) return false
    if (this.bus.config.audioEnabled === false || this.bus.config.masterVolume <= 0.004) return false
    return Boolean(this.bus.config[flagKey])
  }

  playBuffer(buffer, { vol = 0.45, pan = 0, rate = 1.0, reverb = 0, maxDuration = 0 } = {}) {
    const ctx = this.bus.ctx
    if (!ctx || !buffer) return
    const now = ctx.currentTime

    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.playbackRate.value = Math.max(0.5, Math.min(2.0, rate))

    const gain = ctx.createGain()
    gain.gain.value = vol

    src.connect(gain)

    const panner = Math.abs(pan) > 0.02 ? this.bus.createPanner(pan) : null
    if (panner) {
      gain.connect(panner)
      panner.connect(this.bus.sfxBus)
    } else {
      gain.connect(this.bus.sfxBus)
    }

    if (reverb > 0 && this.bus.reverbSend) {
      const rev = ctx.createGain()
      rev.gain.value = reverb
      gain.connect(rev)
      rev.connect(this.bus.reverbSend)
    }

    if (maxDuration > 0 && buffer.duration > maxDuration) {
      gain.gain.setValueAtTime(vol, now + Math.max(0.02, maxDuration - 0.06))
      gain.gain.exponentialRampToValueAtTime(0.0001, now + maxDuration)
      src.start(now, 0, maxDuration + 0.02)
    } else {
      src.start(now)
    }
  }

  playKey(key, opts) {
    const buf = this.samples.get(key)
    if (!buf) return
    this.playBuffer(buf, opts)
  }

  // --- UI Feedback ---

  playClick() {
    if (!this.ready()) return
    this.playKey('sfx_ui_click', {
      vol: 0.34,
      rate: 0.98 + Math.random() * 0.04,
      reverb: 0.04,
    })
  }

  playHover() {
    if (!this.ready()) return
    const nowMs = performance.now()
    if (nowMs - this.lastHoverAt < 75) return
    this.lastHoverAt = nowMs
    this.playKey('sfx_ui_hover', {
      vol: 0.16,
      rate: 0.97 + Math.random() * 0.06,
    })
  }

  playToggle(isOn) {
    if (!this.ready()) return
    this.playKey(isOn ? 'sfx_ui_toggle_on' : 'sfx_ui_toggle_off', {
      vol: 0.32,
      reverb: 0.04,
    })
  }

  playStartFanfare() {
    if (!this.ready()) return
    this.playKey('sfx_start_fanfare', {
      vol: 0.44,
      reverb: 0.18,
    })
  }

  // --- Santa Movement & Action Foley ---

  playFootstep(surface = 'snow') {
    if (!this.ready()) return
    let buf = null
    let vol = 0.11
    if (surface === 'shrine') {
      buf = this.samples.pickVariant('footstep_stone', FOOTSTEP_STONE_KEYS)
      vol = 0.125
    } else if (surface === 'boat' || surface === 'bridge') {
      buf = this.samples.pickVariant('footstep_wood', FOOTSTEP_WOOD_KEYS)
      vol = 0.13
    } else {
      buf = this.samples.pickVariant('footstep_snow', FOOTSTEP_SNOW_KEYS)
      vol = 0.11
    }
    if (!buf) return
    this.playBuffer(buf, {
      vol,
      rate: 0.93 + Math.random() * 0.14,
      reverb: 0.04,
    })
  }

  playLaneSwitch(dir = 0) {
    if (!this.ready()) return
    this.playKey('sfx_lane_switch', {
      vol: 0.28,
      pan: Math.max(-0.55, Math.min(0.55, dir * 0.36)),
      rate: 0.96 + Math.random() * 0.08,
      maxDuration: 0.38,
    })
  }

  playJump(isDouble = false) {
    if (!this.ready()) return
    if (isDouble) {
      this.playKey('sfx_double_jump', {
        vol: 0.42,
        rate: 0.98 + Math.random() * 0.06,
        reverb: 0.16,
        maxDuration: 0.72,
      })
    } else {
      this.playKey('sfx_jump', {
        vol: 0.38,
        rate: 0.96 + Math.random() * 0.08,
        reverb: 0.1,
        maxDuration: 0.62,
      })
    }
  }

  playFastFall() {
    if (!this.ready()) return
    this.playKey('sfx_fast_fall', {
      vol: 0.34,
      rate: 1.05 + Math.random() * 0.08,
      maxDuration: 0.48,
    })
  }

  /**
   * Santa landing impact (`onTrainRoof = true` plays metallic roof thump; `false` plays snow landing).
   */
  playLand(onTrainRoof = false) {
    if (!this.ready()) return
    this.playKey(onTrainRoof ? 'sfx_land_train_roof' : 'sfx_land_ground', {
      vol: onTrainRoof ? 0.36 : 0.28,
      rate: 0.95 + Math.random() * 0.1,
      reverb: 0.06,
    })
  }

  playBoatLand() {
    if (!this.ready()) return
    this.playKey('sfx_land_boat', {
      vol: 0.42,
      rate: 0.96 + Math.random() * 0.08,
      reverb: 0.16,
    })
  }

  // --- Reindeer & Sleigh ---

  playSleighLeap() {
    if (!this.ready()) return
    this.playKey('sfx_sleigh_leap', {
      vol: 0.38,
      rate: 0.97 + Math.random() * 0.06,
      reverb: 0.18,
    })
  }

  playSleighLand() {
    if (!this.ready()) return
    this.playKey('sfx_sleigh_land', {
      vol: 0.36,
      rate: 0.96 + Math.random() * 0.08,
      reverb: 0.14,
    })
  }

  // --- Gift Collect ---

  playGiftCollect(combo = 1) {
    if (!this.ready()) return
    // Joyful musical semitone ascent as the player's gift streak climbs (0 -> +10 semitones)
    const step = Math.min(10, Math.max(0, combo - 1))
    const pitchRate = Math.pow(2, step / 12)
    this.playKey('sfx_gift_collect', {
      vol: 0.42,
      rate: pitchRate,
      reverb: 0.2,
    })
  }

  // --- Traffic Horns & Pass-bys ---

  playVehicleHorn(vehicleKey = 'taxi', pan = 0, bypassCooldown = false) {
    if (!bypassCooldown && !this.channelReady('carHornsEnabled')) return
    if (bypassCooldown && (!this.bus.unlocked || !this.bus.ctx || this.bus.config.audioEnabled === false)) return
    const nowMs = performance.now()
    if (!bypassCooldown && nowMs - this.lastHornAt < 2400) return
    this.lastHornAt = nowMs

    let key = 'sfx_horn_taxi'
    let vol = 0.48
    if (vehicleKey === 'keiTruck' || vehicleKey === 'keiVan') {
      key = 'sfx_horn_kei'
      vol = 0.48
    } else if (vehicleKey === 'bike') {
      key = 'sfx_horn_bike'
      vol = 0.42
    } else if (vehicleKey === 'cart') {
      key = 'sfx_horn_cart'
      vol = 0.44
    }

    this.playKey(key, {
      vol,
      pan,
      rate: 0.96 + Math.random() * 0.08,
      reverb: 0.14,
    })
  }

  playVehiclePassBy(vehicleKey = 'taxi', pan = 0) {
    if (!this.ready()) return
    const nowMs = performance.now()
    if (nowMs - this.lastPassByAt < 380) return
    this.lastPassByAt = nowMs

    let key = 'sfx_passby_car'
    let vol = 0.3
    if (vehicleKey === 'bike') {
      key = 'sfx_passby_bike'
      vol = 0.28
    } else if (vehicleKey === 'cart') {
      key = 'sfx_passby_cart'
      vol = 0.24
    }

    this.playKey(key, {
      vol,
      pan,
      rate: 0.95 + Math.random() * 0.1,
      reverb: 0.08,
      maxDuration: 1.15,
    })
  }

  // --- Trains & Crossing ---

  playTrainHorn(pan = 0, isOverhead = false, bypassCooldown = false) {
    if (!bypassCooldown && !this.channelReady('trainsEnabled')) return
    if (bypassCooldown && (!this.bus.unlocked || !this.bus.ctx || this.bus.config.audioEnabled === false)) return
    const nowMs = performance.now()
    if (!bypassCooldown) {
      if (isOverhead) {
        if (nowMs - this.lastMetroTrainHornAt < 3500) return
        this.lastMetroTrainHornAt = nowMs
      } else {
        if (nowMs - this.lastGroundTrainHornAt < 4500) return
        this.lastGroundTrainHornAt = nowMs
      }
    }

    this.playKey(isOverhead ? 'sfx_train_horn_metro' : 'sfx_train_horn_ground', {
      vol: isOverhead ? 0.48 : 0.56,
      pan,
      rate: 0.98 + Math.random() * 0.04,
      reverb: 0.24,
    })
  }

  playCrossingDing() {
    if (!this.channelReady('trainsEnabled')) return
    this.playKey('sfx_crossing_warning_ding', {
      vol: 0.42,
      reverb: 0.16,
    })
  }

  // --- Collisions & Game Over ---

  playCrash(type = 'vehicle') {
    if (!this.ready()) return
    if (type === 'water') {
      this.playKey('sfx_crash_water', { vol: 0.58, reverb: 0.2 })
    } else if (type === 'train') {
      this.playKey('sfx_crash_train', { vol: 0.68, reverb: 0.22 })
    } else {
      this.playKey('sfx_crash_vehicle', { vol: 0.62, reverb: 0.16 })
    }
  }

  playNewBestFanfare() {
    if (!this.ready()) return
    this.playKey('sfx_new_best_fanfare', {
      vol: 0.52,
      reverb: 0.24,
    })
  }

  // --- Opening Cutscene Foley ---

  playSneakTiptoe(stepIdx = 0) {
    if (!this.ready()) return
    const preferredKey = GRINCH_TIPTOE_KEYS[stepIdx % GRINCH_TIPTOE_KEYS.length]
    const buf = this.samples.get(preferredKey) || this.samples.pickVariant('grinch_tiptoe', GRINCH_TIPTOE_KEYS)
    if (!buf) return
    this.playBuffer(buf, {
      vol: 0.32,
      pan: 0.22,
      rate: 0.96 + (stepIdx % 2) * 0.08,
      reverb: 0.08,
      maxDuration: 0.45,
    })
  }

  playGrinchHop() {
    if (!this.ready()) return
    this.playKey('sfx_grinch_hop', {
      vol: 0.42,
      pan: -0.08,
      reverb: 0.14,
    })
  }

  playSleighPeelOut() {
    if (!this.ready()) return
    this.playKey('sfx_sleigh_peel_out', {
      vol: 0.48,
      pan: -0.1,
      reverb: 0.18,
    })
  }

  playMugShatter() {
    if (!this.ready()) return
    this.playKey('sfx_mug_shatter', {
      vol: 0.44,
      pan: -0.35,
      reverb: 0.16,
    })
  }
}
