/**
 * Core Web Audio multi-bus mixer, warm winter reverb impulse generator,
 * and pre-baked zero-allocation looping noise buffers (white / pink / brown).
 *
 * Bus topology:
 *   - musicGain    ──┬──▶ masterGain ──▶ DynamicsCompressor ──▶ ctx.destination
 *   - ambienceGain ──┤
 *   - sfxGain      ──┤
 *   - reverbSend ──▶ ConvolverNode (1.35s snowy-night hall IR) ──▶ reverbReturn ──▶ masterGain
 */

function createNoiseBuffer(ctx, type = 'white', durationSec = 3.0) {
  const sr = ctx.sampleRate
  const length = Math.max(1, Math.floor(sr * durationSec))
  const buffer = ctx.createBuffer(2, length, sr)

  for (let ch = 0; ch < 2; ch += 1) {
    const out = buffer.getChannelData(ch)
    if (type === 'white') {
      for (let i = 0; i < length; i += 1) {
        out[i] = Math.random() * 2 - 1
      }
    } else if (type === 'pink') {
      // Paul Kellet refined pink-noise filter (warm natural wind / rain / bamboo rustle)
      let b0 = 0
      let b1 = 0
      let b2 = 0
      let b3 = 0
      let b4 = 0
      let b5 = 0
      let b6 = 0
      for (let i = 0; i < length; i += 1) {
        const w = Math.random() * 2 - 1
        b0 = 0.99886 * b0 + w * 0.0555179
        b1 = 0.99332 * b1 + w * 0.0750759
        b2 = 0.969 * b2 + w * 0.153852
        b3 = 0.8665 * b3 + w * 0.3104856
        b4 = 0.55 * b4 + w * 0.5329522
        b5 = -0.7616 * b5 - w * 0.016898
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11
        b6 = w * 0.115926
      }
    } else {
      // Warm brownian rumble (trains, engines, deep wind, waterfall low-end)
      let last = 0
      for (let i = 0; i < length; i += 1) {
        const w = Math.random() * 2 - 1
        last = (last + 0.025 * w) / 1.025
        out[i] = Math.max(-1, Math.min(1, last * 3.4))
      }
    }

    // Smooth 40ms loop crossfade at ends so looping noise never clicks
    const fadeSamples = Math.min(Math.floor(sr * 0.04), Math.floor(length * 0.1))
    for (let i = 0; i < fadeSamples; i += 1) {
      const t = i / fadeSamples
      const endIdx = length - fadeSamples + i
      out[i] = out[i] * t + out[endIdx] * (1 - t)
    }
  }

  return buffer
}

function createWinterReverbIR(ctx, durationSec = 1.35) {
  const sr = ctx.sampleRate
  const length = Math.floor(sr * durationSec)
  const ir = ctx.createBuffer(2, length, sr)

  for (let ch = 0; ch < 2; ch += 1) {
    const data = ir.getChannelData(ch)
    let lp = 0
    for (let i = 0; i < length; i += 1) {
      const t = i / length
      // Soft exponential tail with snow-like high-frequency absorption
      const env = Math.pow(1 - t, 2.65)
      const w = Math.random() * 2 - 1
      lp = lp * 0.62 + w * 0.38
      data[i] = lp * env * 0.55
    }
  }
  return ir
}

export class AudioBus {
  constructor() {
    this.ctx = null
    this.initialized = false
    this.unlocked = false

    this.masterGain = null
    this.compressor = null
    this.musicBus = null
    this.musicFilter = null
    this.ambienceBus = null
    this.sfxBus = null
    this.reverbSend = null
    this.reverbReturn = null

    this.whiteNoise = null
    this.pinkNoise = null
    this.brownNoise = null

    this.config = {
      audioEnabled: true,
      masterVolume: 0.72,
      musicVolume: 0.55,
      sfxVolume: 0.85,
      ambienceVolume: 0.7,
      musicEnabled: true,
      sfxEnabled: true,
      ambienceEnabled: true,
      carHornsEnabled: true,
      trainsEnabled: true,
    }

    this.musicDuck = 1.0
    this.musicMuffled = false
    this.onUnlockCallbacks = []
  }

  onUnlock(cb) {
    this.onUnlockCallbacks.push(cb)
  }

  ensureContext() {
    if (typeof window === 'undefined') return null
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext
      if (!AudioCtx) return null
      try {
        this.ctx = new AudioCtx()
      } catch {
        return null
      }
    }

    if (!this.initialized && this.ctx) {
      const ctx = this.ctx
      this.compressor = ctx.createDynamicsCompressor()
      this.compressor.threshold.value = -10
      this.compressor.knee.value = 18
      this.compressor.ratio.value = 4.5
      this.compressor.attack.value = 0.005
      this.compressor.release.value = 0.16

      this.masterGain = ctx.createGain()
      this.masterGain.connect(this.compressor)
      this.compressor.connect(ctx.destination)

      // Music bus with live pause-muffle lowpass filter
      this.musicFilter = ctx.createBiquadFilter()
      this.musicFilter.type = 'lowpass'
      this.musicFilter.frequency.value = 18000
      this.musicFilter.Q.value = 0.7

      this.musicBus = ctx.createGain()
      this.musicBus.connect(this.musicFilter)
      this.musicFilter.connect(this.masterGain)

      // Ambience bus (biome wind, forest birds, rivers, trains)
      this.ambienceBus = ctx.createGain()
      this.ambienceBus.connect(this.masterGain)

      // Action / UI SFX bus
      this.sfxBus = ctx.createGain()
      this.sfxBus.connect(this.masterGain)

      // Shared warm snowy night convolution reverb send
      this.reverbSend = ctx.createGain()
      this.reverbSend.gain.value = 1.0
      const convolver = ctx.createConvolver()
      convolver.buffer = createWinterReverbIR(ctx, 1.35)
      this.reverbReturn = ctx.createGain()
      this.reverbReturn.gain.value = 0.24
      this.reverbSend.connect(convolver)
      convolver.connect(this.reverbReturn)
      this.reverbReturn.connect(this.masterGain)

      // Pre-bake looping noise buffers once (zero runtime GC!)
      this.whiteNoise = createNoiseBuffer(ctx, 'white', 3.0)
      this.pinkNoise = createNoiseBuffer(ctx, 'pink', 3.0)
      this.brownNoise = createNoiseBuffer(ctx, 'brown', 3.0)

      this.initialized = true
      this.applyGains(true)
    }

    return this.ctx
  }

  unlock() {
    const ctx = this.ensureContext()
    if (!ctx) return false

    const finishUnlock = () => {
      if (this.unlocked) return
      if (ctx.state === 'running') {
        this.unlocked = true
        this.applyGains(true)
        for (let i = 0; i < this.onUnlockCallbacks.length; i += 1) {
          this.onUnlockCallbacks[i]()
        }
      }
    }

    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(finishUnlock)
        .catch(() => {})
    } else {
      finishUnlock()
    }
    return ctx.state === 'running'
  }

  configure(patch) {
    Object.assign(this.config, patch)
    if (this.initialized) {
      this.applyGains(false)
    }
  }

  setMusicDuck(factor = 1.0, muffled = false) {
    this.musicDuck = Math.max(0.05, Math.min(1.2, factor))
    this.musicMuffled = Boolean(muffled)
    if (this.initialized) {
      this.applyGains(false)
    }
  }

  applyGains(immediate = false) {
    if (!this.initialized || !this.ctx) return
    const now = this.ctx.currentTime
    const tc = immediate ? 0.005 : 0.06
    const c = this.config

    const masterOn = c.audioEnabled !== false
    const mVol = masterOn ? Math.max(0, Math.min(1, c.masterVolume)) : 0
    const musVol = masterOn && c.musicEnabled ? Math.max(0, Math.min(1, c.musicVolume)) * this.musicDuck : 0
    // Keep SFX bus open if ANY of SFX, Car Horns, or Trains are enabled (individual triggers check their own flag!)
    const anySfxActive = c.sfxEnabled || c.carHornsEnabled || c.trainsEnabled
    const sfxVol = masterOn && anySfxActive ? Math.max(0, Math.min(1, c.sfxVolume)) : 0
    const ambVol = masterOn && c.ambienceEnabled ? Math.max(0, Math.min(1, c.ambienceVolume)) : 0

    this.masterGain.gain.setTargetAtTime(mVol, now, tc)
    this.musicBus.gain.setTargetAtTime(musVol * 0.56, now, tc)
    this.sfxBus.gain.setTargetAtTime(sfxVol * 0.92, now, tc)
    this.ambienceBus.gain.setTargetAtTime(ambVol * 0.85, now, tc)

    const targetCutoff = this.musicMuffled ? 720 : 18500
    this.musicFilter.frequency.setTargetAtTime(targetCutoff, now, 0.09)
  }

  createPanner(pan = 0) {
    const ctx = this.ctx
    if (!ctx) return null
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner()
      p.pan.value = Math.max(-1, Math.min(1, pan))
      return p
    }
    return null
  }
}
