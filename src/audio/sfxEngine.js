/**
 * Juicy Action, Character Foley, Vehicle Horn, Sleigh, Train & Collision SFX Engine.
 *
 * Every sound is rate-limited / pitch-jittered so gameplay feels lively, punchy,
 * and expressive without ever clashing or clipping.
 */

export class SfxEngine {
  constructor(bus) {
    this.bus = bus
    this.lastHornAt = 0
    this.lastPassByAt = 0
    this.lastTrainHornAt = 0
  }

  ready() {
    if (!this.bus.unlocked || !this.bus.ctx) return false
    if (this.bus.config.audioEnabled === false || !this.bus.config.sfxEnabled || this.bus.config.masterVolume <= 0.004) {
      return false
    }
    return true
  }

  channelReady(flagKey) {
    if (!this.bus.unlocked || !this.bus.ctx) return false
    if (this.bus.config.audioEnabled === false || this.bus.config.masterVolume <= 0.004) return false
    return Boolean(this.bus.config[flagKey])
  }

  connectOutput(node, pan = 0, reverbAmount = 0) {
    const panner = Math.abs(pan) > 0.02 ? this.bus.createPanner(pan) : null
    if (panner) {
      node.connect(panner)
      panner.connect(this.bus.sfxBus)
    } else {
      node.connect(this.bus.sfxBus)
    }
    if (reverbAmount > 0 && this.bus.reverbSend) {
      const rev = this.bus.ctx.createGain()
      rev.gain.value = reverbAmount
      node.connect(rev)
      rev.connect(this.bus.reverbSend)
    }
  }

  // --- UI Feedback ---

  playClick() {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(640, now)
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.05)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.14, now + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06)
    osc.connect(g)
    this.connectOutput(g, 0, 0.08)
    osc.start(now)
    osc.stop(now + 0.075)
  }

  playToggle(isOn) {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(isOn ? 500 : 520, now)
    osc.frequency.exponentialRampToValueAtTime(isOn ? 840 : 340, now + 0.065)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.13, now + 0.005)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075)
    osc.connect(g)
    this.connectOutput(g, 0, 0.05)
    osc.start(now)
    osc.stop(now + 0.09)
  }

  playStartFanfare() {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    const notes = [523.25, 659.25, 783.99, 1046.5] // C5-E5-G5-C6 joyful sleigh bells!
    for (let i = 0; i < notes.length; i += 1) {
      const t = now + i * 0.058
      const dur = i === 3 ? 0.34 : 0.14
      const osc = ctx.createOscillator()
      const hi = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(notes[i], t)
      hi.type = 'sine'
      hi.frequency.setValueAtTime(notes[i] * 2, t)

      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(0.16, t + 0.006)
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur)

      const hiG = ctx.createGain()
      hiG.gain.value = 0.3
      osc.connect(g)
      hi.connect(hiG)
      hiG.connect(g)
      this.connectOutput(g, 0, 0.3)

      osc.start(t)
      hi.start(t)
      osc.stop(t + dur + 0.02)
      hi.stop(t + dur + 0.02)
    }
    this.playSleighBellBurst(now + 0.04, 0.12)
  }

  // --- Santa Movement & Action Foley ---

  /**
   * Crisp tactile footstep synced to Santa's run stride (`snow` | `boat` | `shrine` | `bridge`)
   */
  playFootstep(surface = 'snow') {
    if (!this.ready() || !this.bus.pinkNoise) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    const jitter = 0.92 + Math.random() * 0.16

    if (surface === 'boat' || surface === 'bridge') {
      // Warm hollow wooden plank footstep
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime((surface === 'boat' ? 165 : 195) * jitter, now)
      osc.frequency.exponentialRampToValueAtTime(82 * jitter, now + 0.055)
      g.gain.setValueAtTime(0.0001, now)
      g.gain.linearRampToValueAtTime(0.11, now + 0.003)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06)
      osc.connect(g)
      this.connectOutput(g, 0, 0.08)
      osc.start(now)
      osc.stop(now + 0.07)
      return
    }

    // Crisp crunchy snow boot step (or firmer stone tap on Torii Shrine steps)
    const src = ctx.createBufferSource()
    src.buffer = this.bus.pinkNoise
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime((surface === 'shrine' ? 1150 : 1950) * jitter, now)
    bp.Q.value = surface === 'shrine' ? 2.4 : 1.4

    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(surface === 'shrine' ? 0.07 : 0.062, now + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.052)

    src.connect(bp)
    bp.connect(g)
    this.connectOutput(g, (Math.random() - 0.5) * 0.16, 0.04)
    src.start(now, Math.random() * 1.5, 0.065)
  }

  playLaneSwitch(dir = 0) {
    if (!this.ready() || !this.bus.pinkNoise) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    const pan = dir < 0 ? -0.28 : dir > 0 ? 0.28 : 0

    // Crisp snowy boot-cut swoosh
    const src = ctx.createBufferSource()
    src.buffer = this.bus.pinkNoise
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(900, now)
    bp.frequency.exponentialRampToValueAtTime(2400, now + 0.075)
    bp.Q.value = 1.6

    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.11, now + 0.014)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.095)

    src.connect(bp)
    bp.connect(g)
    this.connectOutput(g, pan, 0.06)
    src.start(now, Math.random() * 1.5, 0.11)

    // Light melodic agile zip
    const osc = ctx.createOscillator()
    const og = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(dir < 0 ? 310 : 350, now)
    osc.frequency.exponentialRampToValueAtTime(dir < 0 ? 500 : 440, now + 0.07)
    og.gain.setValueAtTime(0.0001, now)
    og.gain.linearRampToValueAtTime(0.075, now + 0.008)
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.08)
    osc.connect(og)
    this.connectOutput(og, pan, 0.05)
    osc.start(now)
    osc.stop(now + 0.095)
  }

  playJump(isDouble = false) {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime

    if (isDouble) {
      // Sparkling heroic Double-Jump boost (magic sleigh shimmer + upward leap!)
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(420, now)
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.16)
      g.gain.setValueAtTime(0.0001, now)
      g.gain.linearRampToValueAtTime(0.18, now + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.19)
      osc.connect(g)
      this.connectOutput(g, 0, 0.22)
      osc.start(now)
      osc.stop(now + 0.21)

      // Twinkling double-jump sparkle chime
      const sp = ctx.createOscillator()
      const sg = ctx.createGain()
      sp.type = 'sine'
      sp.frequency.setValueAtTime(1046.5, now + 0.03)
      sp.frequency.exponentialRampToValueAtTime(1568, now + 0.16)
      sg.gain.setValueAtTime(0.0001, now + 0.03)
      sg.gain.linearRampToValueAtTime(0.11, now + 0.045)
      sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.22)
      sp.connect(sg)
      this.connectOutput(sg, 0, 0.35)
      sp.start(now + 0.03)
      sp.stop(now + 0.24)
      this.playSleighBellBurst(now + 0.02, 0.075)
    } else {
      // Crisp arcade single jump + snowy takeoff puff
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(255, now)
      osc.frequency.exponentialRampToValueAtTime(600, now + 0.13)
      g.gain.setValueAtTime(0.0001, now)
      g.gain.linearRampToValueAtTime(0.17, now + 0.008)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16)
      osc.connect(g)
      this.connectOutput(g, 0, 0.14)
      osc.start(now)
      osc.stop(now + 0.18)

      this.playFootstep('snow')
    }
  }

  playFastFall() {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(520, now)
    osc.frequency.exponentialRampToValueAtTime(165, now + 0.11)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.1, now + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12)
    osc.connect(g)
    this.connectOutput(g, 0, 0.06)
    osc.start(now)
    osc.stop(now + 0.13)
  }

  playLand(onBoat = false) {
    if (!this.ready()) return
    if (onBoat) {
      this.playBoatLand()
      return
    }
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    // Soft snowy landing thump + crunch
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(128, now)
    osc.frequency.exponentialRampToValueAtTime(54, now + 0.08)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.12, now + 0.005)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09)
    osc.connect(g)
    this.connectOutput(g, 0, 0.05)
    osc.start(now)
    osc.stop(now + 0.1)
    this.playFootstep('snow')
  }

  playBoatLand() {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime

    // Resonant hollow wooden boat deck thump
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(195, now)
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.11)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.2, now + 0.005)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13)
    osc.connect(g)
    this.connectOutput(g, 0, 0.18)
    osc.start(now)
    osc.stop(now + 0.15)

    // Sparkling water ripple splash around hull
    if (this.bus.pinkNoise) {
      const src = ctx.createBufferSource()
      src.buffer = this.bus.pinkNoise
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(1900, now)
      bp.frequency.exponentialRampToValueAtTime(700, now + 0.16)
      bp.Q.value = 1.2
      const ng = ctx.createGain()
      ng.gain.setValueAtTime(0.0001, now)
      ng.gain.linearRampToValueAtTime(0.11, now + 0.01)
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.17)
      src.connect(bp)
      bp.connect(ng)
      this.connectOutput(ng, 0, 0.16)
      src.start(now, Math.random() * 1.5, 0.19)
    }
  }

  // --- Reindeer & Sleigh Foley ---

  playSleighBellBurst(atTime = null, vol = 0.1) {
    if (!this.bus.unlocked || !this.bus.ctx || !this.bus.whiteNoise) return
    const ctx = this.bus.ctx
    const t = atTime ?? ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = this.bus.whiteNoise
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(6400, t)
    bp.Q.value = 2.8
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(vol, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.19)
    src.connect(bp)
    bp.connect(g)
    this.connectOutput(g, 0, 0.25)
    src.start(t, Math.random() * 1.5, 0.22)
  }

  playSleighLeap() {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    // Magical reindeer sleigh takeoff shimmer + bells!
    this.playSleighBellBurst(now, 0.13)
    this.playSleighBellBurst(now + 0.11, 0.09)
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(587.33, now)
    osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.28)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.09, now + 0.03)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.32)
    osc.connect(g)
    this.connectOutput(g, 0, 0.35)
    osc.start(now)
    osc.stop(now + 0.35)
  }

  playSleighLand() {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(105, now)
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.11)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.14, now + 0.006)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13)
    osc.connect(g)
    this.connectOutput(g, 0, 0.08)
    osc.start(now)
    osc.stop(now + 0.15)
    this.playSleighBellBurst(now + 0.01, 0.08)
  }

  // --- Collectible Gifts & Combo Fanfare ---

  playGiftCollect(combo = 1) {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    const semitones = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24]
    const step = semitones[Math.min(Math.max(0, combo - 1), semitones.length - 1)]
    const base = 783.99 * Math.pow(2, step / 12) // G5 upward Christmas pentatonic!

    const notes = [
      { f: base, d: 0.15, delay: 0, vol: 0.16 },
      { f: base * 1.5, d: 0.21, delay: 0.035, vol: 0.12 },
    ]
    if (combo > 0 && combo % 5 === 0) {
      // Celebratory 5-gift streak magic shimmer!
      notes.push({ f: base * 2.0, d: 0.28, delay: 0.075, vol: 0.13 })
      this.playSleighBellBurst(now + 0.04, 0.09)
    }

    for (let i = 0; i < notes.length; i += 1) {
      const n = notes[i]
      const t = now + n.delay
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = i === 0 ? 'sine' : 'triangle'
      osc.frequency.setValueAtTime(n.f, t)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(n.vol, t + 0.005)
      g.gain.exponentialRampToValueAtTime(0.0001, t + n.d)
      osc.connect(g)
      this.connectOutput(g, 0, 0.28)
      osc.start(t)
      osc.stop(t + n.d + 0.02)
    }
  }

  // --- Oncoming Traffic Horns, Vendor Clappers & Doppler Pass-Bys ---

  /**
   * Authentic biome-appropriate Japanese vehicle horns:
   *  - `taxi`:     Classic cheerful city dual-tone `beep-beep!` (F#4 + A#4)
   *  - `keiTruck` / `keiVan`: Deeper sturdy horn `honk!` (E4 + G#4)
   *  - `bike`:     Nimble delivery scooter `meep-meep!` (F5 + A5)
   *  - `cart`:     Authentic Japanese Yatai wooden Hyoshigi clapper (`clack-clack!`) + tiny vendor bell
   */
  playVehicleHorn(vehicleKey = 'taxi', pan = 0, bypassCooldown = false) {
    if (!bypassCooldown && !this.channelReady('carHornsEnabled')) return
    if (bypassCooldown && (!this.bus.unlocked || !this.bus.ctx || this.bus.config.audioEnabled === false)) return
    const nowMs = performance.now()
    if (!bypassCooldown && nowMs - this.lastHornAt < 2400) return
    this.lastHornAt = nowMs

    const ctx = this.bus.ctx
    const now = ctx.currentTime + 0.01

    if (vehicleKey === 'cart') {
      // Authentic Japanese Yatai street-vendor wooden clapper (`clack-clack!`) + tiny brass bell
      const strikes = [0, 0.13]
      for (let i = 0; i < strikes.length; i += 1) {
        const t = now + strikes[i]
        const osc = ctx.createOscillator()
        const g = ctx.createGain()
        osc.type = 'triangle'
        osc.frequency.setValueAtTime(1180 + i * 70, t)
        osc.frequency.exponentialRampToValueAtTime(760, t + 0.045)
        g.gain.setValueAtTime(0.0001, t)
        g.gain.linearRampToValueAtTime(0.15, t + 0.003)
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055)
        osc.connect(g)
        this.connectOutput(g, pan, 0.18)
        osc.start(t)
        osc.stop(t + 0.07)
      }
      // Little vendor bell ring
      const bell = ctx.createOscillator()
      const bg = ctx.createGain()
      bell.type = 'sine'
      bell.frequency.setValueAtTime(2480, now + 0.24)
      bg.gain.setValueAtTime(0.0001, now + 0.24)
      bg.gain.linearRampToValueAtTime(0.07, now + 0.245)
      bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.45)
      bell.connect(bg)
      this.connectOutput(bg, pan, 0.26)
      bell.start(now + 0.24)
      bell.stop(now + 0.48)
      return
    }

    let freqs = [466, 587] // City Taxi cheerful dual-tone
    let pulses = [
      { delay: 0, dur: 0.11 },
      { delay: 0.16, dur: 0.16 },
    ]
    let cutoff = 1650
    let vol = 0.095

    if (vehicleKey === 'keiTruck' || vehicleKey === 'keiVan') {
      freqs = [330, 415] // Deeper Kei Truck / Van horn
      pulses = [{ delay: 0, dur: 0.26 }]
      cutoff = 1280
      vol = 0.11
    } else if (vehicleKey === 'bike') {
      freqs = [698, 880] // Snappy Delivery Motorbike `meep-meep!`
      pulses = [
        { delay: 0, dur: 0.08 },
        { delay: 0.12, dur: 0.09 },
      ]
      cutoff = 2100
      vol = 0.082
    }

    for (let pIdx = 0; pIdx < pulses.length; pIdx += 1) {
      const p = pulses[pIdx]
      const t = now + p.delay
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(cutoff, t)

      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(vol, t + 0.012)
      g.gain.setValueAtTime(vol * 0.92, t + Math.max(0.02, p.dur - 0.03))
      g.gain.exponentialRampToValueAtTime(0.0001, t + p.dur)

      lp.connect(g)
      this.connectOutput(g, pan, 0.16)

      for (let fIdx = 0; fIdx < freqs.length; fIdx += 1) {
        const osc = ctx.createOscillator()
        osc.type = 'sawtooth'
        // Subtle natural approaching-to-passing Doppler drop (-3.5%)
        osc.frequency.setValueAtTime(freqs[fIdx] * 1.02, t)
        osc.frequency.linearRampToValueAtTime(freqs[fIdx] * 0.985, t + p.dur)
        osc.connect(lp)
        osc.start(t)
        osc.stop(t + p.dur + 0.02)
      }
    }
  }

  /**
   * Stereo Doppler wind & engine whoosh as an oncoming vehicle zips past Santa!
   */
  playVehiclePassBy(vehicleKey = 'taxi', pan = 0) {
    if (!this.ready() || !this.bus.pinkNoise) return
    const nowMs = performance.now()
    if (nowMs - this.lastPassByAt < 380) return
    this.lastPassByAt = nowMs

    const ctx = this.bus.ctx
    const now = ctx.currentTime
    const isBike = vehicleKey === 'bike'
    const isCart = vehicleKey === 'cart'

    const src = ctx.createBufferSource()
    src.buffer = isCart ? this.bus.pinkNoise : this.bus.brownNoise
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(isBike ? 1150 : isCart ? 780 : 520, now)
    bp.frequency.exponentialRampToValueAtTime(isBike ? 460 : isCart ? 340 : 180, now + 0.24)
    bp.Q.value = 1.2

    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(isCart ? 0.06 : 0.12, now + 0.055)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.26)

    src.connect(bp)
    bp.connect(g)
    this.connectOutput(g, pan, 0.08)
    src.start(now, Math.random() * 1.5, 0.28)
  }

  /**
   * Warm two-tone Japanese commuter train air horn (Eb4 + G4) when approaching a crossing!
   */
  playTrainHorn(pan = 0, isOverhead = false, bypassCooldown = false) {
    if (!bypassCooldown && !this.channelReady('trainsEnabled')) return
    if (bypassCooldown && (!this.bus.unlocked || !this.bus.ctx || this.bus.config.audioEnabled === false)) return
    const nowMs = performance.now()
    if (!bypassCooldown && nowMs - this.lastTrainHornAt < 4500) return
    this.lastTrainHornAt = nowMs

    const ctx = this.bus.ctx
    const now = ctx.currentTime + 0.01
    const dur = isOverhead ? 0.42 : 0.58
    const vol = isOverhead ? 0.065 : 0.115

    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(1050, now)

    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(vol, now + 0.045)
    g.gain.setValueAtTime(vol * 0.92, now + dur - 0.14)
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur)

    lp.connect(g)
    this.connectOutput(g, pan, 0.34)

    const tones = [311.13, 392.0] // Eb4 + G4 classic commuter air horn chord!
    for (let i = 0; i < tones.length; i += 1) {
      const osc = ctx.createOscillator()
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(tones[i] * 1.015, now)
      osc.frequency.linearRampToValueAtTime(tones[i] * 0.975, now + dur)
      osc.connect(lp)
      osc.start(now)
      osc.stop(now + dur + 0.03)
    }
  }

  playCrossingDing() {
    if (!this.channelReady('trainsEnabled')) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    const strikes = [0, 0.24]
    for (let i = 0; i < strikes.length; i += 1) {
      const t = now + strikes[i]
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(988, t)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(0.12, t + 0.004)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22)
      osc.connect(g)
      this.connectOutput(g, 0, 0.18)
      osc.start(t)
      osc.stop(t + 0.25)
    }
  }

  // --- Collisions & Game Over Cadence ---

  playCrash(type = 'vehicle') {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime

    if (type === 'water') {
      // Big juicy icy river splash + bubbly plunge!
      if (this.bus.pinkNoise) {
        const src = ctx.createBufferSource()
        src.buffer = this.bus.pinkNoise
        const lp = ctx.createBiquadFilter()
        lp.type = 'lowpass'
        lp.frequency.setValueAtTime(2200, now)
        lp.frequency.exponentialRampToValueAtTime(360, now + 0.42)
        const g = ctx.createGain()
        g.gain.setValueAtTime(0.0001, now)
        g.gain.linearRampToValueAtTime(0.32, now + 0.015)
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.45)
        src.connect(lp)
        lp.connect(g)
        this.connectOutput(g, 0, 0.24)
        src.start(now, 0, 0.48)
      }
      const plunge = ctx.createOscillator()
      const pg = ctx.createGain()
      plunge.type = 'sine'
      plunge.frequency.setValueAtTime(360, now)
      plunge.frequency.exponentialRampToValueAtTime(88, now + 0.3)
      pg.gain.setValueAtTime(0.0001, now)
      pg.gain.linearRampToValueAtTime(0.24, now + 0.01)
      pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.34)
      plunge.connect(pg)
      this.connectOutput(pg, 0, 0.18)
      plunge.start(now)
      plunge.stop(now + 0.36)
    } else if (type === 'train') {
      // Booming train horn + metallic CLANG!
      this.playTrainHorn(0, false, true)
      const clang = ctx.createOscillator()
      const cg = ctx.createGain()
      clang.type = 'triangle'
      clang.frequency.setValueAtTime(420, now)
      clang.frequency.exponentialRampToValueAtTime(95, now + 0.25)
      cg.gain.setValueAtTime(0.0001, now)
      cg.gain.linearRampToValueAtTime(0.26, now + 0.005)
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.28)
      clang.connect(cg)
      this.connectOutput(cg, 0, 0.22)
      clang.start(now)
      clang.stop(now + 0.3)
    } else {
      // Punchy cartoon BONK + brief startled horn + jingle scatter!
      const bonk = ctx.createOscillator()
      const bg = ctx.createGain()
      bonk.type = 'triangle'
      bonk.frequency.setValueAtTime(260, now)
      bonk.frequency.exponentialRampToValueAtTime(66, now + 0.22)
      bg.gain.setValueAtTime(0.0001, now)
      bg.gain.linearRampToValueAtTime(0.3, now + 0.005)
      bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.25)
      bonk.connect(bg)
      this.connectOutput(bg, 0, 0.14)
      bonk.start(now)
      bonk.stop(now + 0.27)

      if (this.bus.brownNoise) {
        const src = ctx.createBufferSource()
        src.buffer = this.bus.brownNoise
        const bp = ctx.createBiquadFilter()
        bp.type = 'bandpass'
        bp.frequency.setValueAtTime(620, now)
        const ng = ctx.createGain()
        ng.gain.setValueAtTime(0.0001, now)
        ng.gain.linearRampToValueAtTime(0.22, now + 0.006)
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.16)
        src.connect(bp)
        bp.connect(ng)
        this.connectOutput(ng, 0, 0.1)
        src.start(now, 0, 0.18)
      }
      this.playSleighBellBurst(now + 0.05, 0.12)
    }

    // Playful descending holiday game-over cadence
    const cadence = [
      { delay: 0.24, f: 440, fEnd: 425, dur: 0.17 },
      { delay: 0.4, f: 392, fEnd: 378, dur: 0.17 },
      { delay: 0.56, f: 349.23, fEnd: 261.63, dur: 0.38 },
    ]
    for (let i = 0; i < cadence.length; i += 1) {
      const c = cadence[i]
      const t = now + c.delay
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(c.f, t)
      osc.frequency.exponentialRampToValueAtTime(c.fEnd, t + c.dur)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(0.14, t + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, t + c.dur)
      osc.connect(g)
      this.connectOutput(g, 0, 0.25)
      osc.start(t)
      osc.stop(t + c.dur + 0.03)
    }
  }

  playNewBestFanfare() {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    const notes = [587.33, 739.99, 880, 1174.66, 1479.98]
    for (let i = 0; i < notes.length; i += 1) {
      const t = now + i * 0.065
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(notes[i], t)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(0.13, t + 0.005)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32)
      osc.connect(g)
      this.connectOutput(g, 0, 0.35)
      osc.start(t)
      osc.stop(t + 0.35)
    }
  }

  // --- Opening Heist Cutscene SFX (Subway-Surfers Yuki Cafe Intro) ---

  /**
   * Playful cartoon pizzicato tiptoe pluck as the Grinch creeps behind Yuki Cafe!
   */
  playSneakTiptoe(stepIdx = 0) {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    // Mischievous minor chromatic pizzicato motif (C4 -> Eb4 -> F#4 -> G4)
    const freqs = [261.63, 311.13, 369.99, 392.0]
    const f = freqs[stepIdx % freqs.length]
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(f * 1.04, now)
    osc.frequency.exponentialRampToValueAtTime(f, now + 0.045)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.15, now + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.095)
    osc.connect(g)
    this.connectOutput(g, 0.25 - stepIdx * 0.1, 0.14)
    osc.start(now)
    osc.stop(now + 0.11)
    this.playFootstep('snow')
  }

  /**
   * Springy comic cartoon vault ("boing!") + cheeky sleigh-seat thud when Grinch hops in!
   */
  playGrinchHop() {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(210, now)
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.16)
    osc.frequency.exponentialRampToValueAtTime(490, now + 0.24)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.19, now + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.26)
    osc.connect(g)
    this.connectOutput(g, 0.05, 0.2)
    osc.start(now)
    osc.stop(now + 0.28)

    // Cheeky landing thud into the wooden sleigh seat
    const thud = ctx.createOscillator()
    const tg = ctx.createGain()
    thud.type = 'sine'
    thud.frequency.setValueAtTime(165, now + 0.34)
    thud.frequency.exponentialRampToValueAtTime(72, now + 0.44)
    tg.gain.setValueAtTime(0.0001, now + 0.34)
    tg.gain.linearRampToValueAtTime(0.16, now + 0.35)
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.46)
    thud.connect(tg)
    this.connectOutput(tg, 0, 0.12)
    thud.start(now + 0.34)
    thud.stop(now + 0.48)
  }

  /**
   * Bright accelerating sleigh bells + snow-runner peel-out swoosh when Grinch bolts!
   */
  playSleighPeelOut() {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime
    this.playSleighBellBurst(now, 0.16)
    this.playSleighBellBurst(now + 0.14, 0.14)
    this.playSleighBellBurst(now + 0.28, 0.11)

    if (this.bus.pinkNoise) {
      const src = ctx.createBufferSource()
      src.buffer = this.bus.pinkNoise
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(650, now)
      bp.frequency.exponentialRampToValueAtTime(2400, now + 0.38)
      bp.Q.value = 1.4
      const ng = ctx.createGain()
      ng.gain.setValueAtTime(0.0001, now)
      ng.gain.linearRampToValueAtTime(0.15, now + 0.04)
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.42)
      src.connect(bp)
      bp.connect(ng)
      this.connectOutput(ng, -0.15, 0.14)
      src.start(now, Math.random() * 1.2, 0.45)
    }
  }

  /**
   * Comic holiday double-take exclamation chime + ceramic Yuki Cafe mug clink!
   */
  playSantaStartled() {
    if (!this.ready()) return
    const ctx = this.bus.ctx
    const now = ctx.currentTime

    // Comic surprised upward slide ("Huh?!")
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(392, now)
    osc.frequency.exponentialRampToValueAtTime(784, now + 0.11)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.17, now + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.17)
    osc.connect(g)
    this.connectOutput(g, 0.22, 0.18)
    osc.start(now)
    osc.stop(now + 0.19)

    // Tiny ceramic coffee cup clink on the snow sidewalk ~0.38s later!
    const clink = ctx.createOscillator()
    const cg = ctx.createGain()
    clink.type = 'sine'
    clink.frequency.setValueAtTime(1780, now + 0.38)
    clink.frequency.exponentialRampToValueAtTime(1420, now + 0.46)
    cg.gain.setValueAtTime(0.0001, now + 0.38)
    cg.gain.linearRampToValueAtTime(0.09, now + 0.385)
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.48)
    clink.connect(cg)
    this.connectOutput(cg, 0.28, 0.15)
    clink.start(now + 0.38)
    clink.stop(now + 0.5)
  }
}
