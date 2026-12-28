/**
 * Zero-dependency Web Audio procedural festive arcade sound synthesizer.
 * Produces crisp sleigh bells, gift chimes, snowy lane swooshes, bouncy jumps,
 * Japanese railway crossing dings, water splashes, and comic collision impacts
 * with zero external audio asset downloads.
 */

class SoundEngine {
  constructor() {
    this.ctx = null
    this.masterVolume = 0.7
    this.sfxEnabled = true
    this.alertsEnabled = true
  }

  configure({ masterVolume, sfxEnabled, alertsEnabled }) {
    if (typeof masterVolume === 'number') {
      this.masterVolume = Math.max(0, Math.min(1, masterVolume))
    }
    if (typeof sfxEnabled === 'boolean') {
      this.sfxEnabled = sfxEnabled
    }
    if (typeof alertsEnabled === 'boolean') {
      this.alertsEnabled = alertsEnabled
    }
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
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {})
    }
    return this.ctx
  }

  canPlay(isAlert = false) {
    if (this.masterVolume <= 0.005) return false
    if (isAlert) return this.sfxEnabled && this.alertsEnabled
    return this.sfxEnabled
  }

  tone({
    freq = 440,
    freqEnd = null,
    type = 'sine',
    duration = 0.12,
    delay = 0,
    gain = 0.16,
    attack = 0.006,
  }) {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime + delay
    const osc = ctx.createOscillator()
    const amp = ctx.createGain()

    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration)
    }

    const peak = Math.max(0.0001, gain * this.masterVolume)
    amp.gain.setValueAtTime(0.0001, now)
    amp.gain.linearRampToValueAtTime(peak, now + attack)
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration)

    osc.connect(amp)
    amp.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + duration + 0.02)
  }

  noise({ duration = 0.09, delay = 0, gain = 0.08, filterFreq = 1800, filterType = 'bandpass' }) {
    const ctx = this.ensureContext()
    if (!ctx) return
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration))
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < sampleCount; i += 1) {
      data[i] = Math.random() * 2 - 1
    }

    const src = ctx.createBufferSource()
    src.buffer = buffer

    const filter = ctx.createBiquadFilter()
    filter.type = filterType
    filter.frequency.setValueAtTime(filterFreq, ctx.currentTime + delay)

    const amp = ctx.createGain()
    const now = ctx.currentTime + delay
    const peak = Math.max(0.0001, gain * this.masterVolume)
    amp.gain.setValueAtTime(peak, now)
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration)

    src.connect(filter)
    filter.connect(amp)
    amp.connect(ctx.destination)
    src.start(now)
  }

  playClick() {
    if (!this.canPlay()) return
    this.tone({ freq: 620, freqEnd: 820, type: 'triangle', duration: 0.055, gain: 0.13 })
  }

  playToggle(isOn) {
    if (!this.canPlay()) return
    this.tone({
      freq: isOn ? 520 : 480,
      freqEnd: isOn ? 780 : 340,
      type: 'triangle',
      duration: 0.07,
      gain: 0.12,
    })
  }

  playStartFanfare() {
    if (!this.canPlay()) return
    const notes = [523.25, 659.25, 783.99, 1046.5]
    notes.forEach((n, idx) => {
      this.tone({
        freq: n,
        type: 'triangle',
        duration: idx === 3 ? 0.28 : 0.12,
        delay: idx * 0.06,
        gain: 0.15,
      })
      this.tone({
        freq: n * 2,
        type: 'sine',
        duration: idx === 3 ? 0.24 : 0.09,
        delay: idx * 0.06,
        gain: 0.05,
      })
    })
  }

  playLaneSwitch() {
    if (!this.canPlay()) return
    this.noise({ duration: 0.08, gain: 0.07, filterFreq: 1650, filterType: 'bandpass' })
    this.tone({ freq: 300, freqEnd: 460, type: 'sine', duration: 0.065, gain: 0.07 })
  }

  playJump(isDouble = false) {
    if (!this.canPlay()) return
    if (isDouble) {
      this.tone({ freq: 440, freqEnd: 920, type: 'triangle', duration: 0.16, gain: 0.16 })
      this.tone({ freq: 880, freqEnd: 1320, type: 'sine', duration: 0.14, delay: 0.03, gain: 0.09 })
    } else {
      this.tone({ freq: 270, freqEnd: 590, type: 'triangle', duration: 0.14, gain: 0.15 })
    }
  }

  playFastFall() {
    if (!this.canPlay()) return
    this.tone({ freq: 460, freqEnd: 180, type: 'sine', duration: 0.09, gain: 0.09 })
  }

  playBoatLand() {
    if (!this.canPlay()) return
    this.tone({ freq: 180, freqEnd: 110, type: 'triangle', duration: 0.09, gain: 0.16 })
    this.noise({ duration: 0.09, gain: 0.06, filterFreq: 2400, filterType: 'highpass' })
  }

  playGiftCollect(combo = 1) {
    if (!this.canPlay()) return
    // Festive glockenspiel chime rising up a Christmas major pentatonic scale with streak!
    const semitones = [0, 2, 4, 7, 9, 12, 14, 16, 19]
    const step = semitones[Math.min(Math.max(0, combo - 1), semitones.length - 1)]
    const base = 784 * Math.pow(2, step / 12)
    this.tone({ freq: base, type: 'sine', duration: 0.14, gain: 0.14 })
    this.tone({ freq: base * 1.5, type: 'triangle', duration: 0.18, delay: 0.035, gain: 0.1 })
  }

  playCrossingDing() {
    if (!this.canPlay(true)) return
    this.tone({ freq: 988, type: 'sine', duration: 0.2, gain: 0.11 })
    this.tone({ freq: 988 * 1.006, type: 'triangle', duration: 0.18, gain: 0.05 })
    this.tone({ freq: 988, type: 'sine', duration: 0.2, delay: 0.22, gain: 0.1 })
  }

  playCrash(type = 'vehicle') {
    if (!this.canPlay()) return
    if (type === 'water') {
      this.noise({ duration: 0.34, gain: 0.22, filterFreq: 950, filterType: 'lowpass' })
      this.tone({ freq: 340, freqEnd: 95, type: 'sine', duration: 0.28, gain: 0.2 })
    } else if (type === 'train') {
      // Deep train horn chord + heavy cartoon thud
      this.tone({ freq: 220, freqEnd: 175, type: 'sawtooth', duration: 0.35, gain: 0.14 })
      this.tone({ freq: 277, freqEnd: 220, type: 'sawtooth', duration: 0.35, gain: 0.12 })
      this.noise({ duration: 0.2, gain: 0.18, filterFreq: 520, filterType: 'lowpass' })
    } else {
      // Classic cartoon vehicle bonk + descending sleigh bells
      this.tone({ freq: 240, freqEnd: 72, type: 'triangle', duration: 0.22, gain: 0.25 })
      this.noise({ duration: 0.15, gain: 0.16, filterFreq: 680, filterType: 'bandpass' })
    }
    // Gentle comical descending game-over notes right after impact
    this.tone({ freq: 440, type: 'triangle', duration: 0.16, delay: 0.24, gain: 0.12 })
    this.tone({ freq: 392, type: 'triangle', duration: 0.16, delay: 0.38, gain: 0.12 })
    this.tone({ freq: 329.6, freqEnd: 261.6, type: 'triangle', duration: 0.34, delay: 0.52, gain: 0.13 })
  }
}

export const soundEngine = new SoundEngine()
