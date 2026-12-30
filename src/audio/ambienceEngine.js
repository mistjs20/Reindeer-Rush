/**
 * Sample-Based Biome Ambience, Train Rumble, Sleigh Bells & Organic Spot-Sound Engine.
 *
 * Continuously crossfades 8 seamless stereo AAC loops (`SampleBank`):
 *  - `amb_winter_wind_loop`         (always active, scaled by snow density + organic wind gusts)
 *  - `amb_city_hum_loop`            (Yuki City & Metro warm night hum)
 *  - `amb_bamboo_rustle_loop`       (Bamboo Grove swaying leaves)
 *  - `amb_river_water_loop`         (River Bridge & Winter Canal flowing current)
 *  - `amb_shrine_aurora_drone_loop` (Shrine aurora sky shimmer)
 *  - `amb_ground_train_rumble_loop` (Railway Crossing passing train roar + live stereo pan)
 *  - `amb_metro_train_loop`         (Elevated Metro viaduct rumble + live stereo pan & Doppler rate)
 *  - `sfx_sleigh_bells_loop`        (Cozy festive sleigh-bell motion loop while sleigh is running!)
 *
 * Plus spatial organic spot one-shots (`amb_bird_uguisu`, `amb_bird_chirp_01..03`,
 * `amb_bamboo_knock`, `amb_shrine_wind_chime_01..03`, `amb_crossing_bell`, `amb_train_rail_clack`).
 */

const BIRD_CHIRP_KEYS = ['amb_bird_chirp_01', 'amb_bird_chirp_02', 'amb_bird_chirp_03']
const SHRINE_CHIME_KEYS = ['amb_shrine_wind_chime_01', 'amb_shrine_wind_chime_02', 'amb_shrine_wind_chime_03']

const BED_SPECS = [
  { id: 'wind', key: 'amb_winter_wind_loop', bus: 'ambience', pan: 0 },
  { id: 'city', key: 'amb_city_hum_loop', bus: 'ambience', pan: 0 },
  { id: 'bamboo', key: 'amb_bamboo_rustle_loop', bus: 'ambience', pan: 0 },
  { id: 'river', key: 'amb_river_water_loop', bus: 'ambience', pan: 0 },
  { id: 'aurora', key: 'amb_shrine_aurora_drone_loop', bus: 'ambience', pan: 0 },
  { id: 'groundTrain', key: 'amb_ground_train_rumble_loop', bus: 'ambience', pan: 0, dynamicPan: true },
  { id: 'metroTrain', key: 'amb_metro_train_loop', bus: 'ambience', pan: -0.45, dynamicPan: true },
  { id: 'sleighBells', key: 'sfx_sleigh_bells_loop', bus: 'sfx', pan: -0.06 },
]

const BED_KEY_TO_SPEC = Object.fromEntries(BED_SPECS.map((s) => [s.key, s]))

export class AmbienceEngine {
  constructor(bus, samples) {
    this.bus = bus
    this.samples = samples
    this.started = false
    this.paused = false
    this.tickTimer = null
    this.lastTickMs = 0

    this.state = {
      biome: 'city',
      snowDensity: 'blizzard',
      cartSpeed: 6.0,
      sleighRunning: false,
      active: true,
      groundTrainProx: 0,
      groundTrainPan: 0,
      groundTrainSpeed: 14,
      crossingBellProx: 0,
      metroTrainProx: 0,
      metroTrainPan: -0.5,
      metroTrainSpeed: 22,
      riverProximity: 0,
      shrinePresence: 0,
    }

    this.windPhase = 0
    this.birdTimer = 1.4
    this.bambooKnockTimer = 3.2
    this.chimeTimer = 1.8
    this.crossingBellTimer = 0.08
    this.groundClackTimer = 0.14
    this.metroClackTimer = 0.18

    // Active looping bed nodes keyed by `spec.id`
    this.beds = {}

    this.samples.onBufferReady((key, buffer) => {
      if (!this.started || !this.bus.unlocked) return
      const spec = BED_KEY_TO_SPEC[key]
      if (spec && !this.beds[spec.id]) {
        this.attachBed(spec, buffer)
        this.applyBedLevels()
      }
    })
  }

  attachBed(spec, buffer) {
    const ctx = this.bus.ctx
    if (!ctx || !buffer || this.beds[spec.id]) return

    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.loop = true
    // Trim 45ms from start/end to guarantee click-free AAC looping across every browser
    const trim = Math.min(0.045, buffer.duration * 0.05)
    src.loopStart = trim
    src.loopEnd = Math.max(trim + 0.5, buffer.duration - trim)

    const gain = ctx.createGain()
    gain.gain.value = 0.0001

    const panner = spec.dynamicPan || Math.abs(spec.pan) > 0.01 ? this.bus.createPanner(spec.pan) : null
    const destBus = spec.bus === 'sfx' ? this.bus.sfxBus : this.bus.ambienceBus

    src.connect(gain)
    if (panner) {
      gain.connect(panner)
      panner.connect(destBus)
    } else {
      gain.connect(destBus)
    }

    const offsetSpan = Math.max(0.1, src.loopEnd - src.loopStart - 0.5)
    const startOffset = src.loopStart + Math.random() * Math.min(4.0, offsetSpan)
    src.start(0, startOffset)

    this.beds[spec.id] = { src, gain: gain.gain, gainNode: gain, panner }
  }

  start() {
    if (this.started || !this.bus.unlocked || !this.bus.ctx) return
    this.started = true

    for (let i = 0; i < BED_SPECS.length; i += 1) {
      const spec = BED_SPECS[i]
      const buf = this.samples.get(spec.key)
      if (buf) {
        this.attachBed(spec, buf)
      }
    }

    this.lastTickMs = performance.now()
    this.applyBedLevels()
    this.tickTimer = window.setInterval(() => this.tick(), 50)
  }

  setPaused(isPaused) {
    this.paused = Boolean(isPaused)
    if (this.started) {
      this.applyBedLevels()
    }
  }

  updateWorldState(patch) {
    Object.assign(this.state, patch)
  }

  tick() {
    if (!this.started || !this.bus.ctx) return
    const nowMs = performance.now()
    const dt = Math.min(0.15, (nowMs - this.lastTickMs) / 1000)
    this.lastTickMs = nowMs

    this.windPhase += dt
    this.applyBedLevels()

    if (
      this.paused ||
      !this.state.active ||
      this.bus.config.audioEnabled === false ||
      !this.bus.config.ambienceEnabled ||
      this.bus.config.masterVolume <= 0.004
    ) {
      return
    }

    const st = this.state

    // 1. Forest Birds & Hollow Bamboo Knock (Bamboo Grove + cheerful winter birds in Snowy Park)
    if (st.biome === 'bamboo' || st.biome === 'park') {
      this.birdTimer -= dt
      if (this.birdTimer <= 0) {
        if (st.biome === 'bamboo') {
          if (Math.random() < 0.4) {
            this.playUguisuBirdSong((Math.random() - 0.5) * 1.4)
          } else {
            this.playForestBirdChirp((Math.random() - 0.5) * 1.5)
          }
          this.birdTimer = 2.0 + Math.random() * 2.8
        } else {
          this.playForestBirdChirp((Math.random() - 0.5) * 1.4, 0.72)
          this.birdTimer = 3.5 + Math.random() * 4.0
        }
      }

      if (st.biome === 'bamboo') {
        this.bambooKnockTimer -= dt
        if (this.bambooKnockTimer <= 0) {
          this.playBambooKnock((Math.random() - 0.5) * 1.1)
          this.bambooKnockTimer = 4.6 + Math.random() * 4.8
        }
      }
    }

    // 2. Torii Shrine Glass Wind Chimes (`Furin`)
    if (st.biome === 'shrine' || st.shrinePresence > 0.35) {
      this.chimeTimer -= dt
      if (this.chimeTimer <= 0) {
        this.playShrineWindChime((Math.random() - 0.5) * 1.2)
        this.chimeTimer = 2.8 + Math.random() * 3.6
      }
    }

    // 3. Rhythmic Japanese Fumikiri Crossing Bell (`kan-kan-kan!`) while gates are closed
    const trainsOn = this.bus.config.trainsEnabled !== false
    if (trainsOn && st.crossingBellProx > 0.05) {
      this.crossingBellTimer -= dt
      if (this.crossingBellTimer <= 0) {
        this.playCrossingBellStrike(st.crossingBellProx)
        this.crossingBellTimer = 0.44
      }
    } else {
      this.crossingBellTimer = Math.min(this.crossingBellTimer, 0.08)
    }

    // 4. Rhythmic Ground Passing Train Steel Rail-Joint Clatter (`ka-chunk!`)
    if (trainsOn && st.groundTrainProx > 0.08) {
      this.groundClackTimer -= dt
      if (this.groundClackTimer <= 0) {
        this.playTrainRailClack(st.groundTrainProx, st.groundTrainPan, false)
        const interval = Math.max(0.24, 3.8 / Math.max(6, st.groundTrainSpeed))
        this.groundClackTimer = interval
      }
    }

    // 5. Rhythmic Overhead Metro Train Track Clatter
    if (trainsOn && st.metroTrainProx > 0.08) {
      this.metroClackTimer -= dt
      if (this.metroClackTimer <= 0) {
        this.playTrainRailClack(st.metroTrainProx * 0.72, st.metroTrainPan, true)
        const interval = Math.max(0.22, 4.6 / Math.max(10, st.metroTrainSpeed))
        this.metroClackTimer = interval
      }
    }
  }

  applyBedLevels() {
    if (!this.bus.ctx) return
    const now = this.bus.ctx.currentTime
    const st = this.state
    const b = this.beds

    const activeMul =
      this.paused || !st.active || this.bus.config.audioEnabled === false || !this.bus.config.ambienceEnabled
        ? 0.0
        : 1.0
    const trainMul = this.bus.config.trainsEnabled !== false ? activeMul : 0.0
    const sleighMul =
      !this.paused &&
      st.active &&
      st.sleighRunning &&
      this.bus.config.audioEnabled !== false &&
      this.bus.config.sfxEnabled !== false
        ? 1.0
        : 0.0

    // Slow organic wind gust modulation
    const gust = 0.78 + 0.22 * Math.sin(this.windPhase * 0.65) + 0.1 * Math.sin(this.windPhase * 1.75)
    const snowGainMap = { off: 0.03, light: 0.08, normal: 0.13, blizzard: 0.18 }
    const windLevel = (snowGainMap[st.snowDensity] ?? 0.14) * gust
    if (b.wind) {
      b.wind.gain.setTargetAtTime(Math.max(0.0001, windLevel * activeMul), now, 0.16)
    }

    // City / Metro subtle warm urban hum
    if (b.city) {
      const cityLevel = st.biome === 'city' ? 0.12 : st.biome === 'metro' ? 0.14 : 0.015
      b.city.gain.setTargetAtTime(Math.max(0.0001, cityLevel * activeMul), now, 0.28)
    }

    // Bamboo grove swaying leaf rustle
    if (b.bamboo) {
      const bambooLevel = st.biome === 'bamboo' ? 0.19 * gust : 0.0
      b.bamboo.gain.setTargetAtTime(Math.max(0.0001, bambooLevel * activeMul), now, 0.24)
    }

    // Flowing River Bridge & Winter Canal water current
    if (b.river) {
      const waterBase = st.biome === 'river' ? 0.65 : st.biome === 'canal' ? 1.0 : 0.0
      const waterLevel = Math.max(waterBase, st.riverProximity)
      b.river.gain.setTargetAtTime(Math.max(0.0001, waterLevel * 0.22 * activeMul), now, 0.2)
    }

    // Torii Shrine aurora ethereal shimmer drone
    if (b.aurora) {
      const aur = Math.max(0, Math.min(1, st.shrinePresence))
      const shimmer = 0.85 + 0.15 * Math.sin(this.windPhase * 1.2)
      b.aurora.gain.setTargetAtTime(Math.max(0.0001, aur * 0.13 * shimmer * activeMul), now, 0.3)
    }

    // Ground Crossing passing commuter train rumble + spatial stereo pan
    if (b.groundTrain) {
      const gProx = Math.max(0, Math.min(1, st.groundTrainProx))
      b.groundTrain.gain.setTargetAtTime(Math.max(0.0001, gProx * 0.56 * trainMul), now, 0.07)
      if (b.groundTrain.panner) {
        b.groundTrain.panner.pan.setTargetAtTime(st.groundTrainPan, now, 0.05)
      }
    }

    // Overhead Elevated Metro train viaduct roar + subtle Doppler pitch shift
    if (b.metroTrain) {
      const mProx = Math.max(0, Math.min(1, st.metroTrainProx))
      b.metroTrain.gain.setTargetAtTime(Math.max(0.0001, mProx * 0.56 * trainMul), now, 0.08)
      const dopplerRate = 0.96 + mProx * 0.08
      b.metroTrain.src.playbackRate.setTargetAtTime(dopplerRate, now, 0.1)
      if (b.metroTrain.panner) {
        b.metroTrain.panner.pan.setTargetAtTime(st.metroTrainPan, now, 0.07)
      }
    }

    // Subtle festive sleigh-bells jingle bed while reindeer sleigh is actively racing!
    if (b.sleighBells) {
      const speedNorm = Math.max(0, Math.min(1, (st.cartSpeed - 4.0) / 8.0))
      const bellVol = (0.095 + speedNorm * 0.055) * sleighMul
      b.sleighBells.gain.setTargetAtTime(Math.max(0.0001, bellVol), now, 0.18)
      b.sleighBells.src.playbackRate.setTargetAtTime(0.95 + speedNorm * 0.16, now, 0.25)
    }
  }

  // --- Spatial Ambience Spot One-Shots ---

  playSpotBuffer(buffer, { vol = 0.24, pan = 0, rate = 1.0, reverb = 0.22 } = {}) {
    const ctx = this.bus.ctx
    if (!ctx || !buffer) return
    const now = ctx.currentTime + 0.005

    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.playbackRate.value = rate

    const gain = ctx.createGain()
    gain.gain.value = vol

    const panner = Math.abs(pan) > 0.02 ? this.bus.createPanner(pan) : null
    src.connect(gain)
    if (panner) {
      gain.connect(panner)
      panner.connect(this.bus.ambienceBus)
      if (reverb > 0 && this.bus.reverbSend) {
        const rev = ctx.createGain()
        rev.gain.value = reverb
        panner.connect(rev)
        rev.connect(this.bus.reverbSend)
      }
    } else {
      gain.connect(this.bus.ambienceBus)
      if (reverb > 0 && this.bus.reverbSend) {
        const rev = ctx.createGain()
        rev.gain.value = reverb
        gain.connect(rev)
        rev.connect(this.bus.reverbSend)
      }
    }
    src.start(now)
  }

  playUguisuBirdSong(pan = 0, volScale = 1.0) {
    const buf = this.samples.get('amb_bird_uguisu')
    if (!buf) return
    this.playSpotBuffer(buf, {
      vol: 0.24 * volScale,
      pan,
      rate: 0.97 + Math.random() * 0.06,
      reverb: 0.28,
    })
  }

  playForestBirdChirp(pan = 0, volScale = 1.0) {
    const buf = this.samples.pickVariant('bird_chirp', BIRD_CHIRP_KEYS)
    if (!buf) return
    this.playSpotBuffer(buf, {
      vol: 0.22 * volScale,
      pan,
      rate: 0.94 + Math.random() * 0.12,
      reverb: 0.24,
    })
  }

  playBambooKnock(pan = 0) {
    const buf = this.samples.get('amb_bamboo_knock')
    if (!buf) return
    this.playSpotBuffer(buf, {
      vol: 0.24,
      pan,
      rate: 0.95 + Math.random() * 0.1,
      reverb: 0.26,
    })
  }

  playShrineWindChime(pan = 0) {
    const buf = this.samples.pickVariant('shrine_chime', SHRINE_CHIME_KEYS)
    if (!buf) return
    this.playSpotBuffer(buf, {
      vol: 0.2,
      pan,
      rate: 0.96 + Math.random() * 0.08,
      reverb: 0.3,
    })
  }

  playCrossingBellStrike(proximity = 0.8) {
    const buf = this.samples.get('amb_crossing_bell')
    if (!buf) return
    const vol = Math.min(0.36, 0.32 * Math.max(0.18, proximity))
    this.playSpotBuffer(buf, {
      vol,
      pan: 0,
      rate: 1.0,
      reverb: 0.14,
    })
  }

  playTrainRailClack(proximity = 0.8, pan = 0, isOverhead = false) {
    const buf = this.samples.get('amb_train_rail_clack')
    if (!buf) return
    const vol = (isOverhead ? 0.22 : 0.34) * Math.max(0.12, proximity)
    this.playSpotBuffer(buf, {
      vol,
      pan,
      rate: (isOverhead ? 1.08 : 0.96) + Math.random() * 0.08,
      reverb: 0.1,
    })
  }
}
