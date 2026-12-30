/**
 * Continuous Living Biome Soundscape, Train Rumble, River Water & Forest Wildlife Engine.
 *
 * Maintains persistent zero-allocation Web Audio looping beds (wind, city night hum,
 * bamboo leaf rustle, river/canal current, aurora shimmer, ground passing train, and
 * overhead metro train) updated smoothly via exponential ramps, PLUS organic procedural
 * spot-sounds:
 *  - Bamboo Grove: Japanese Bush Warbler (Uguisu) song, forest chickadee chirps,
 *                  and hollow wooden shishi-odoshi bamboo knocks!
 *  - Crossing:     Authentic repeating Japanese Fumikiri bell (`kan-kan!`) + rhythmic
 *                  steel rail-joint `ka-chunk` clatter synced to train speed!
 *  - Metro:        Elevated viaduct rolling rumble + electric traction inverter hum!
 *  - Shrine:       Delicate Japanese Furin wind chimes + ethereal Aurora harmonics!
 *  - Park / City:  Winter night breeze, soft park songbirds & distant cozy winter town!
 */

export class AmbienceEngine {
  constructor(bus) {
    this.bus = bus
    this.started = false
    this.paused = false

    // Persistent audio nodes (initialized once on first unlock)
    this.nodes = null

    // Live world state updated from 3D scene (~20Hz)
    this.state = {
      biome: 'city',
      snowDensity: 'normal',
      shrinePresence: 0,
      riverProximity: 0,
      groundTrainProx: 0,
      groundTrainPan: 0,
      groundTrainSpeed: 10,
      crossingBellProx: 0,
      metroTrainProx: 0,
      metroTrainPan: -0.45,
      metroTrainSpeed: 20,
      cartSpeed: 6.0,
      active: true,
    }

    // Periodic spot-sound timers
    this.tickTimer = null
    this.lastTickMs = 0
    this.birdTimer = 1.1
    this.bambooKnockTimer = 4.2
    this.chimeTimer = 2.6
    this.groundClackTimer = 0
    this.metroClackTimer = 0
    this.crossingBellTimer = 0
    this.windPhase = 0
  }

  start() {
    if (this.started || !this.bus.unlocked || !this.bus.ctx) return
    const ctx = this.bus.ctx
    const ambBus = this.bus.ambienceBus

    const makeLoopBed = (buffer, filterType, freq, q = 1.0, pan = 0) => {
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.loop = true

      const filter = ctx.createBiquadFilter()
      filter.type = filterType
      filter.frequency.value = freq
      filter.Q.value = q

      const gain = ctx.createGain()
      gain.gain.value = 0.0001

      const panner = this.bus.createPanner(pan)
      src.connect(filter)
      filter.connect(gain)
      if (panner) {
        gain.connect(panner)
        panner.connect(ambBus)
      } else {
        gain.connect(ambBus)
      }
      src.start(0, Math.random() * 1.5)
      return { src, filter, gainNode: gain, gain: gain.gain, panner }
    }

    // 1. Base Winter Night Wind (soft swirling pink noise)
    const windBed = makeLoopBed(this.bus.pinkNoise, 'bandpass', 520, 0.85, 0)

    // 2. Cozy Midnight City Ambient Hum (low muted warm traffic/town glow)
    const cityBed = makeLoopBed(this.bus.brownNoise, 'lowpass', 210, 0.7, 0)

    // 3. Bamboo Grove Leaf Whisper (high crisp swaying foliage rustle)
    const bambooBed = makeLoopBed(this.bus.pinkNoise, 'bandpass', 2350, 1.3, 0)

    // 4. River & Winter Canal Water Current (warm babble + crisp foam shimmer)
    const riverLow = makeLoopBed(this.bus.brownNoise, 'bandpass', 360, 0.9, 0)
    const riverHigh = makeLoopBed(this.bus.pinkNoise, 'bandpass', 1550, 1.1, 0)

    // 5. Ground Crossing Passing 6-Car Train Rumble (heavy steel rumble + resonant rail roar)
    const groundTrainLow = makeLoopBed(this.bus.brownNoise, 'lowpass', 230, 0.9, 0)
    const groundTrainMid = makeLoopBed(this.bus.pinkNoise, 'bandpass', 620, 1.8, 0)

    // 6. Overhead Elevated Metro Train (viaduct rumble + electric commuter traction motor hum!)
    const metroRumble = makeLoopBed(this.bus.brownNoise, 'bandpass', 195, 1.0, -0.45)
    const metroMotorOsc = ctx.createOscillator()
    metroMotorOsc.type = 'triangle'
    metroMotorOsc.frequency.value = 340
    const metroMotorFilter = ctx.createBiquadFilter()
    metroMotorFilter.type = 'bandpass'
    metroMotorFilter.frequency.value = 680
    metroMotorFilter.Q.value = 2.2
    const metroMotorGain = ctx.createGain()
    metroMotorGain.gain.value = 0.0001
    const metroMotorPan = this.bus.createPanner(-0.45)
    metroMotorOsc.connect(metroMotorFilter)
    metroMotorFilter.connect(metroMotorGain)
    if (metroMotorPan) {
      metroMotorGain.connect(metroMotorPan)
      metroMotorPan.connect(ambBus)
    } else {
      metroMotorGain.connect(ambBus)
    }
    metroMotorOsc.start()

    // 7. Ethereal Shrine Aurora Shimmer Drone (soft crystal fifth harmonic)
    const auroraOscA = ctx.createOscillator()
    const auroraOscB = ctx.createOscillator()
    auroraOscA.type = 'sine'
    auroraOscB.type = 'sine'
    auroraOscA.frequency.value = 523.25 // C5
    auroraOscB.frequency.value = 783.99 // G5
    const auroraGain = ctx.createGain()
    auroraGain.gain.value = 0.0001
    auroraOscA.connect(auroraGain)
    auroraOscB.connect(auroraGain)
    auroraGain.connect(ambBus)
    auroraGain.connect(this.bus.reverbSend)
    auroraOscA.start()
    auroraOscB.start()

    this.nodes = {
      windBed,
      cityBed,
      bambooBed,
      riverLow,
      riverHigh,
      groundTrainLow,
      groundTrainMid,
      metroRumble,
      metroMotorOsc,
      metroMotorGain,
      metroMotorPan,
      auroraOscA,
      auroraOscB,
      auroraGain,
    }

    this.started = true
    this.lastTickMs = performance.now()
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
    if (!this.started || !this.nodes || !this.bus.ctx) return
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

    // 1. Forest Birds & Hollow Bamboo Knock (Bamboo Grove + cheerful winter birds in Snowy Park!)
    if (st.biome === 'bamboo' || st.biome === 'park') {
      this.birdTimer -= dt
      if (this.birdTimer <= 0) {
        if (st.biome === 'bamboo') {
          if (Math.random() < 0.42) {
            this.playUguisuBirdSong((Math.random() - 0.5) * 1.4)
          } else {
            this.playForestBirdChirp((Math.random() - 0.5) * 1.5)
          }
          this.birdTimer = 1.6 + Math.random() * 2.4
        } else {
          // Snowy Park: occasional cheerful winter chickadee chirp
          this.playForestBirdChirp((Math.random() - 0.5) * 1.4, 0.72)
          this.birdTimer = 3.2 + Math.random() * 3.8
        }
      }

      if (st.biome === 'bamboo') {
        this.bambooKnockTimer -= dt
        if (this.bambooKnockTimer <= 0) {
          this.playBambooKnock((Math.random() - 0.5) * 1.1)
          this.bambooKnockTimer = 4.2 + Math.random() * 4.5
        }
      }
    }

    // 2. Torii Shrine Glass Wind Chimes (`Furin`)
    if (st.biome === 'shrine' || st.shrinePresence > 0.35) {
      this.chimeTimer -= dt
      if (this.chimeTimer <= 0) {
        this.playShrineWindChime((Math.random() - 0.5) * 1.2)
        this.chimeTimer = 2.4 + Math.random() * 3.4
      }
    }

    // 3. Rhythmic Japanese Fumikiri Crossing Bell (`kan-kan-kan-kan!`) while gates are closed!
    const trainsOn = this.bus.config.trainsEnabled !== false
    if (trainsOn && st.crossingBellProx > 0.05) {
      this.crossingBellTimer -= dt
      if (this.crossingBellTimer <= 0) {
        this.playCrossingBellStrike(st.crossingBellProx)
        this.crossingBellTimer = 0.42
      }
    } else {
      this.crossingBellTimer = Math.min(this.crossingBellTimer, 0.08)
    }

    // 4. Rhythmic Ground Passing Train Steel Rail-Joint Clatter (`ka-chunk ka-chunk!`)
    if (trainsOn && st.groundTrainProx > 0.08) {
      this.groundClackTimer -= dt
      if (this.groundClackTimer <= 0) {
        this.playTrainRailClack(st.groundTrainProx, st.groundTrainPan, false)
        const interval = Math.max(0.2, 3.6 / Math.max(6, st.groundTrainSpeed))
        this.groundClackTimer = interval
      }
    }

    // 5. Rhythmic Overhead Metro Train Track Clatter
    if (trainsOn && st.metroTrainProx > 0.08) {
      this.metroClackTimer -= dt
      if (this.metroClackTimer <= 0) {
        this.playTrainRailClack(st.metroTrainProx * 0.72, st.metroTrainPan, true)
        const interval = Math.max(0.18, 4.4 / Math.max(10, st.metroTrainSpeed))
        this.metroClackTimer = interval
      }
    }
  }

  applyBedLevels() {
    if (!this.nodes || !this.bus.ctx) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    const n = this.nodes
    const st = this.state

    const activeMul =
      this.paused || !st.active || this.bus.config.audioEnabled === false || !this.bus.config.ambienceEnabled
        ? 0.0
        : 1.0
    const trainMul = this.bus.config.trainsEnabled !== false ? activeMul : 0.0

    // Slow organic wind gust modulation
    const gust = 0.75 + 0.25 * Math.sin(this.windPhase * 0.7) + 0.12 * Math.sin(this.windPhase * 1.9)
    const snowGainMap = { off: 0.015, light: 0.042, normal: 0.072, blizzard: 0.145 }
    const baseWind = (snowGainMap[st.snowDensity] ?? 0.072) * gust
    n.windBed.filter.frequency.setTargetAtTime(420 + 260 * gust, now, 0.14)
    n.windBed.gain.setTargetAtTime(Math.max(0.0001, baseWind * activeMul), now, 0.12)

    // City / Metro subtle warm urban hum
    const cityLevel = st.biome === 'city' ? 0.055 : st.biome === 'metro' ? 0.068 : 0.008
    n.cityBed.gain.setTargetAtTime(Math.max(0.0001, cityLevel * activeMul), now, 0.25)

    // Bamboo grove foliage rustle
    const bambooLevel = st.biome === 'bamboo' ? 0.075 * gust : 0.0
    n.bambooBed.filter.frequency.setTargetAtTime(2100 + 750 * Math.sin(this.windPhase * 1.15), now, 0.16)
    n.bambooBed.gain.setTargetAtTime(Math.max(0.0001, bambooLevel * activeMul), now, 0.22)

    // Flowing River Bridge & Winter Canal water current
    const waterBase = st.biome === 'river' ? 0.65 : st.biome === 'canal' ? 1.0 : 0.0
    const waterLevel = Math.max(waterBase, st.riverProximity)
    n.riverLow.gain.setTargetAtTime(Math.max(0.0001, waterLevel * 0.115 * activeMul), now, 0.18)
    n.riverHigh.gain.setTargetAtTime(Math.max(0.0001, waterLevel * 0.062 * activeMul), now, 0.18)

    // Ground Crossing 6-Car Passing Commuter Train rumble + spatial stereo pan!
    const gProx = Math.max(0, Math.min(1, st.groundTrainProx))
    n.groundTrainLow.gain.setTargetAtTime(Math.max(0.0001, gProx * 0.34 * trainMul), now, 0.06)
    n.groundTrainMid.gain.setTargetAtTime(Math.max(0.0001, gProx * 0.14 * trainMul), now, 0.06)
    n.groundTrainMid.filter.frequency.setTargetAtTime(480 + gProx * 260, now, 0.08)
    if (n.groundTrainLow.panner) {
      n.groundTrainLow.panner.pan.setTargetAtTime(st.groundTrainPan, now, 0.05)
    }
    if (n.groundTrainMid.panner) {
      n.groundTrainMid.panner.pan.setTargetAtTime(st.groundTrainPan, now, 0.05)
    }

    // Overhead Elevated Metro Train viaduct roar + electric traction inverter hum!
    const mProx = Math.max(0, Math.min(1, st.metroTrainProx))
    n.metroRumble.gain.setTargetAtTime(Math.max(0.0001, mProx * 0.22 * trainMul), now, 0.08)
    n.metroMotorGain.gain.setTargetAtTime(Math.max(0.0001, mProx * 0.042 * trainMul), now, 0.08)
    // Gentle Doppler pitch shift as the elevated metro streaks past!
    const dopplerHz = 310 + mProx * 75 + Math.sin(this.windPhase * 2.2) * 8
    n.metroMotorOsc.frequency.setTargetAtTime(dopplerHz, now, 0.09)
    if (n.metroRumble.panner) {
      n.metroRumble.panner.pan.setTargetAtTime(st.metroTrainPan, now, 0.07)
    }
    if (n.metroMotorPan) {
      n.metroMotorPan.pan.setTargetAtTime(st.metroTrainPan, now, 0.07)
    }

    // Torii Shrine Aurora ethereal sky shimmer
    const aur = Math.max(0, Math.min(1, st.shrinePresence))
    const aurShimmer = 0.82 + 0.18 * Math.sin(this.windPhase * 1.4)
    n.auroraGain.gain.setTargetAtTime(Math.max(0.0001, aur * 0.022 * aurShimmer * activeMul), now, 0.3)
  }

  // --- Organic Procedural Spot-Sounds ---

  /**
   * Iconic Japanese Bush Warbler (`Uguisu` — "Hooo... hokekyo!") echoing in the Bamboo Grove!
   */
  playUguisuBirdSong(pan = 0, volScale = 1.0) {
    const ctx = this.bus.ctx
    if (!ctx) return
    const now = ctx.currentTime + 0.02
    const panner = this.bus.createPanner(pan)
    const out = ctx.createGain()
    out.gain.value = 0.085 * volScale
    if (panner) {
      out.connect(panner)
      panner.connect(this.bus.ambienceBus)
      panner.connect(this.bus.reverbSend)
    } else {
      out.connect(this.bus.ambienceBus)
      out.connect(this.bus.reverbSend)
    }

    // Part 1: Pure wistful rising whistle ("Hoooo...")
    const osc1 = ctx.createOscillator()
    const g1 = ctx.createGain()
    osc1.type = 'sine'
    osc1.frequency.setValueAtTime(1720, now)
    osc1.frequency.exponentialRampToValueAtTime(1880, now + 0.34)
    g1.gain.setValueAtTime(0.0001, now)
    g1.gain.linearRampToValueAtTime(0.7, now + 0.08)
    g1.gain.exponentialRampToValueAtTime(0.0001, now + 0.38)
    osc1.connect(g1)
    g1.connect(out)
    osc1.start(now)
    osc1.stop(now + 0.4)

    // Part 2: Bright melodic 3-note warble ("ho-ke-kyo!")
    const warble = [
      { delay: 0.44, f0: 2150, f1: 2880, dur: 0.085 },
      { delay: 0.54, f0: 2620, f1: 3480, dur: 0.095 },
      { delay: 0.65, f0: 3320, f1: 2450, dur: 0.14 },
    ]
    for (let i = 0; i < warble.length; i += 1) {
      const w = warble[i]
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(w.f0, now + w.delay)
      osc.frequency.exponentialRampToValueAtTime(w.f1, now + w.delay + w.dur)
      g.gain.setValueAtTime(0.0001, now + w.delay)
      g.gain.linearRampToValueAtTime(0.9, now + w.delay + 0.015)
      g.gain.exponentialRampToValueAtTime(0.0001, now + w.delay + w.dur)
      osc.connect(g)
      g.connect(out)
      osc.start(now + w.delay)
      osc.stop(now + w.delay + w.dur + 0.02)
    }
  }

  /**
   * Crisp winter woodland songbird chirps (Bamboo Grove & Snowy Park)
   */
  playForestBirdChirp(pan = 0, volScale = 1.0) {
    const ctx = this.bus.ctx
    if (!ctx) return
    const now = ctx.currentTime + 0.01
    const baseHz = 3100 + Math.random() * 1100
    const count = Math.random() < 0.55 ? 2 : 3

    const panner = this.bus.createPanner(pan)
    const out = ctx.createGain()
    out.gain.value = 0.07 * volScale
    if (panner) {
      out.connect(panner)
      panner.connect(this.bus.ambienceBus)
      panner.connect(this.bus.reverbSend)
    } else {
      out.connect(this.bus.ambienceBus)
    }

    for (let i = 0; i < count; i += 1) {
      const t = now + i * (0.095 + Math.random() * 0.03)
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(baseHz, t)
      osc.frequency.exponentialRampToValueAtTime(baseHz * (1.28 + Math.random() * 0.14), t + 0.045)
      osc.frequency.exponentialRampToValueAtTime(baseHz * 0.88, t + 0.08)

      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(0.85, t + 0.012)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.085)

      osc.connect(g)
      g.connect(out)
      osc.start(t)
      osc.stop(t + 0.1)
    }
  }

  /**
   * Hollow wooden bamboo garden knock (`shishi-odoshi`) in the Bamboo Grove
   */
  playBambooKnock(pan = 0) {
    const ctx = this.bus.ctx
    if (!ctx) return
    const now = ctx.currentTime + 0.01
    const panner = this.bus.createPanner(pan)
    const out = ctx.createGain()
    out.gain.value = 0.11
    if (panner) {
      out.connect(panner)
      panner.connect(this.bus.ambienceBus)
      panner.connect(this.bus.reverbSend)
    } else {
      out.connect(this.bus.ambienceBus)
    }

    const freqs = [395, 645]
    for (let i = 0; i < freqs.length; i += 1) {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freqs[i], now)
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.92, now + 0.16)
      g.gain.setValueAtTime(0.0001, now)
      g.gain.linearRampToValueAtTime(i === 0 ? 0.9 : 0.45, now + 0.004)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18)
      osc.connect(g)
      g.connect(out)
      osc.start(now)
      osc.stop(now + 0.2)
    }
  }

  /**
   * Delicate Japanese Shrine Glass Wind Chime (`Furin`)
   */
  playShrineWindChime(pan = 0) {
    const ctx = this.bus.ctx
    if (!ctx) return
    const now = ctx.currentTime + 0.01
    const notes = [2349, 2637, 3136, 3520]
    const f = notes[Math.floor(Math.random() * notes.length)]
    const panner = this.bus.createPanner(pan)
    const out = ctx.createGain()
    out.gain.value = 0.055
    if (panner) {
      out.connect(panner)
      panner.connect(this.bus.ambienceBus)
      panner.connect(this.bus.reverbSend)
    } else {
      out.connect(this.bus.ambienceBus)
    }

    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(f, now)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.85, now + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.65)
    osc.connect(g)
    g.connect(out)
    osc.start(now)
    osc.stop(now + 0.7)
  }

  /**
   * Authentic Japanese Fumikiri Railway Crossing Bell strike (`kan-kan!`)
   */
  playCrossingBellStrike(proximity = 0.8) {
    const ctx = this.bus.ctx
    if (!ctx) return
    const now = ctx.currentTime + 0.005
    const vol = Math.min(0.16, 0.14 * Math.max(0.15, proximity))
    const partials = [
      { f: 988, a: 1.0, d: 0.28 },
      { f: 1990, a: 0.38, d: 0.18 },
      { f: 2940, a: 0.18, d: 0.12 },
    ]
    for (let i = 0; i < partials.length; i += 1) {
      const p = partials[i]
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(p.f, now)
      g.gain.setValueAtTime(0.0001, now)
      g.gain.linearRampToValueAtTime(vol * p.a, now + 0.003)
      g.gain.exponentialRampToValueAtTime(0.0001, now + p.d)
      osc.connect(g)
      g.connect(this.bus.ambienceBus)
      osc.start(now)
      osc.stop(now + p.d + 0.02)
    }
  }

  /**
   * Rhythmic steel train bogie rail-joint `ka-chunk ... ka-chunk!` synced to passing trains!
   */
  playTrainRailClack(proximity = 0.8, pan = 0, isOverhead = false) {
    const ctx = this.bus.ctx
    if (!ctx || !this.bus.brownNoise) return
    const now = ctx.currentTime + 0.005
    const vol = (isOverhead ? 0.14 : 0.22) * Math.max(0.1, proximity)
    const panner = this.bus.createPanner(pan)
    const out = ctx.createGain()
    out.gain.value = vol
    if (panner) {
      out.connect(panner)
      panner.connect(this.bus.ambienceBus)
    } else {
      out.connect(this.bus.ambienceBus)
    }

    // Classic double-axle `ka-chunk` spaced 95ms apart!
    const hits = [0, 0.095]
    for (let i = 0; i < hits.length; i += 1) {
      const t = now + hits[i]
      const src = ctx.createBufferSource()
      src.buffer = this.bus.brownNoise
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(isOverhead ? 340 : 480, t)
      bp.Q.value = 1.6

      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(i === 0 ? 0.85 : 1.0, t + 0.006)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075)

      src.connect(bp)
      bp.connect(g)
      g.connect(out)
      src.start(t, Math.random() * 1.5, 0.09)
    }
  }
}
