/**
 * Procedural Christmas Holiday Arcade Soundtrack Engine (`Reindeer Rush` Original Theme).
 *
 * Uses sample-accurate Web Audio lookahead scheduling (`25ms` tick, `120ms` horizon)
 * for rock-solid musical timing at 144 FPS with ZERO audio dropouts:
 *
 *  - `menu` mode:  Cozy snow-globe Celesta & Glockenspiel holiday waltz-groove over
 *                  warm acoustic bass & gentle winter chords.
 *  - `chase` mode: Upbeat 16-bar Nintendo/arcade holiday chase anthem in F Major
 *                  (8-bar playful A-hook + 8-bar soaring festive B-bridge) featuring
 *                  sparkling celesta lead, brassy counter-melody, walking pizzicato bass,
 *                  authentic off-beat sleigh-bell shaker, crisp snow-brush percussion,
 *                  and biome-reactive accents (Japanese Koto sparkle in Shrine, airy flute
 *                  notes in Bamboo Grove!).
 *  - Dynamic tempo: gently scales up with Santa's live chase speed for arcade excitement!
 */

function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

// 16-bar F-Major Holiday Chase Chord Progression (1 chord per bar, 8 eighth-notes per bar)
// Section A (bars 0..7): Classic joyful sleigh-ride bounce
// Section B (bars 8..15): Bright holiday lift & festive turnaround
const CHORDS = [
  // Section A
  { root: 53, bassWalk: [53, 57, 60, 57], notes: [65, 69, 72, 76] }, // Fmaj7
  { root: 50, bassWalk: [50, 53, 57, 53], notes: [62, 65, 69, 72] }, // Dm7
  { root: 55, bassWalk: [55, 58, 62, 58], notes: [67, 70, 74, 77] }, // Gm7
  { root: 48, bassWalk: [48, 52, 55, 58], notes: [64, 67, 70, 74] }, // C9
  { root: 57, bassWalk: [57, 60, 64, 60], notes: [64, 67, 72, 76] }, // Am7
  { root: 50, bassWalk: [50, 53, 57, 60], notes: [62, 65, 69, 72] }, // Dm7
  { root: 58, bassWalk: [58, 62, 65, 62], notes: [65, 69, 70, 74] }, // Bbmaj7
  { root: 48, bassWalk: [48, 55, 52, 55], notes: [64, 67, 70, 72] }, // C7
  // Section B
  { root: 58, bassWalk: [58, 62, 65, 62], notes: [65, 69, 70, 74] }, // Bbmaj7
  { root: 48, bassWalk: [48, 52, 55, 58], notes: [64, 67, 70, 74] }, // C9
  { root: 57, bassWalk: [57, 60, 64, 60], notes: [64, 67, 72, 76] }, // Am7
  { root: 50, bassWalk: [50, 53, 57, 53], notes: [62, 65, 69, 72] }, // Dm7
  { root: 55, bassWalk: [55, 58, 62, 65], notes: [67, 70, 74, 77] }, // Gm7
  { root: 48, bassWalk: [48, 52, 55, 58], notes: [64, 67, 70, 74] }, // C9
  { root: 53, bassWalk: [53, 57, 60, 62], notes: [65, 69, 72, 74] }, // F6
  { root: 48, bassWalk: [48, 55, 58, 52], notes: [64, 67, 70, 76] }, // C13 turnaround
]

// 16 bars × 8 eighth-notes = 128 steps — Catchy Original Festive Sleigh-Chase Melody (MIDI notes, null = rest)
const CHASE_MELODY = [
  // Bar 0 (Fmaj7): Bright leaping holiday motif!
  77, null, 81, 84, 81, null, 79, 77,
  // Bar 1 (Dm7): Playful answer
  74, null, 77, 81, 77, null, 76, 74,
  // Bar 2 (Gm7): Twinkling sleigh bells run
  79, null, 82, 86, 84, 82, 81, 79,
  // Bar 3 (C9): Cheeky turnaround
  76, 79, 82, null, 81, null, 79, null,
  // Bar 4 (Am7): Sparkling climb
  81, null, 84, 88, 84, null, 81, 79,
  // Bar 5 (Dm7): Bouncy step-down
  77, null, 81, 84, 81, null, 77, 74,
  // Bar 6 (Bbmaj7): Festive glide
  74, 77, 82, null, 81, 79, 77, 74,
  // Bar 7 (C7): Anticipation lift
  79, null, 81, 79, 76, null, 72, null,

  // Section B — Bar 8 (Bbmaj7): Soaring snowfall chorus!
  86, null, 84, 82, 81, null, 77, null,
  // Bar 9 (C9): Glowing lantern echo
  84, null, 82, 81, 79, null, 76, null,
  // Bar 10 (Am7): Starry glockenspiel crest
  88, null, 84, 81, 79, null, 81, 84,
  // Bar 11 (Dm7): Warm resolve
  81, null, 77, null, 74, null, 77, 81,
  // Bar 12 (Gm7): Sleigh-sprint run up
  82, null, 84, 86, 89, null, 86, 82,
  // Bar 13 (C9): Joyful peak
  84, null, 86, 84, 82, 81, 79, 76,
  // Bar 14 (F6): Home holiday sparkle!
  77, null, 81, 84, 89, null, 84, 81,
  // Bar 15 (C13): Crisp upbeat pickup back to Bar 0!
  79, null, 82, null, 84, null, 79, null,
]

// Gentle cozy Music-Box melody for the Main Menu (first 8 bars, softer & slower)
const MENU_MELODY = [
  // Bar 0 (Fmaj7)
  81, null, null, 84, 77, null, 79, null,
  // Bar 1 (Dm7)
  81, null, null, 77, 74, null, null, null,
  // Bar 2 (Gm7)
  79, null, 82, null, 81, null, 79, null,
  // Bar 3 (C9)
  76, null, null, 79, 72, null, null, null,
  // Bar 4 (Am7)
  84, null, 81, null, 79, null, 76, null,
  // Bar 5 (Dm7)
  77, null, 81, null, 74, null, null, null,
  // Bar 6 (Bbmaj7)
  82, null, 81, null, 79, null, 77, null,
  // Bar 7 (C7)
  79, null, null, 76, 72, null, null, null,
]

// Japanese Yo-scale pentatonic sparkle notes (F, G, Bb, C, D) for Shrine & Bamboo coloring
const SHRINE_KOTO_NOTES = [77, 79, 82, 84, 86, 89]

export class MusicEngine {
  constructor(bus) {
    this.bus = bus
    this.mode = 'stopped' // 'stopped' | 'menu' | 'chase'
    this.activeBiome = 'city'
    this.speedFactor = 1.0

    this.timerId = null
    this.nextStepTime = 0
    this.stepIndex = 0
  }

  setMode(nextMode) {
    if (nextMode === this.mode) return
    this.mode = nextMode
    if (nextMode === 'stopped') {
      this.stop()
      return
    }
    this.startLoop()
  }

  setBiome(biomeId) {
    this.activeBiome = biomeId || 'city'
  }

  setSpeedFactor(cartSpeed) {
    // Smooth subtle BPM boost from 1.0x (6 m/s) up to 1.14x (12+ m/s)
    const norm = Math.max(0, Math.min(1, (cartSpeed - 5.5) / 7.5))
    this.speedFactor = 1.0 + norm * 0.14
  }

  startLoop() {
    if (!this.bus.unlocked || !this.bus.ctx) return
    if (this.mode === 'stopped') return
    if (this.timerId !== null) return

    this.stepIndex = 0
    this.nextStepTime = this.bus.ctx.currentTime + 0.06
    this.timerId = window.setInterval(() => this.schedulerTick(), 28)
  }

  stop() {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId)
      this.timerId = null
    }
  }

  schedulerTick() {
    const ctx = this.bus.ctx
    if (!ctx || !this.bus.unlocked || this.mode === 'stopped') return
    if (this.bus.config.audioEnabled === false || !this.bus.config.musicEnabled || this.bus.config.masterVolume <= 0.004) {
      // Keep cursor synced without scheduling idle oscillators while muted
      this.nextStepTime = ctx.currentTime + 0.08
      return
    }

    const baseBpm = this.mode === 'menu' ? 104 : 136 * this.speedFactor
    const eighthSec = 60 / baseBpm / 2
    const horizon = ctx.currentTime + 0.14

    // Prevent catch-up flood after browser tab backgrounding
    if (this.nextStepTime < ctx.currentTime - 0.3) {
      this.nextStepTime = ctx.currentTime + 0.05
    }

    while (this.nextStepTime < horizon) {
      this.scheduleStep(this.stepIndex, this.nextStepTime, eighthSec)
      this.nextStepTime += eighthSec
      this.stepIndex = (this.stepIndex + 1) % 128
    }
  }

  scheduleStep(step, t, eighthSec) {
    const isMenu = this.mode === 'menu'
    const bar = isMenu ? Math.floor((step % 64) / 8) : Math.floor(step / 8)
    const sub = step % 8 // 0..7 eighth-note inside bar
    const chord = CHORDS[bar]

    // 1. Lead Melody (Sparkling Celesta / Glockenspiel)
    const melNote = isMenu ? MENU_MELODY[step % 64] : CHASE_MELODY[step]
    if (melNote !== null && melNote !== undefined) {
      this.playCelestaNote(midiToHz(melNote), t, isMenu ? eighthSec * 2.4 : eighthSec * 1.45, isMenu ? 0.16 : 0.21)
      if (!isMenu && (sub === 0 || sub === 4)) {
        // Warm festive marimba/brass reinforcement on main downbeats
        this.playWarmLeadHarmony(midiToHz(melNote - 12), t, eighthSec * 1.15, 0.085)
      }
    }

    // 2. Warm Winter Chord Pad (on bar downbeat `sub === 0`, plus bouncy upbeat stab in chase!)
    if (sub === 0) {
      this.playWarmChord(chord.notes, t, eighthSec * (isMenu ? 7.6 : 4.2), isMenu ? 0.052 : 0.058)
    } else if (!isMenu && (sub === 2 || sub === 6)) {
      // Crisp upbeat holiday accompaniment comping ("oom-pah" sleigh bounce!)
      this.playChordStab(chord.notes, t, eighthSec * 0.65, 0.055)
    }

    // 3. Acoustic Walking Pizzicato Bass (on every quarter note: sub 0, 2, 4, 6)
    if (sub % 2 === 0) {
      const walkIdx = sub / 2
      const bassMidi = isMenu && walkIdx !== 0 && walkIdx !== 2 ? null : chord.bassWalk[walkIdx]
      if (bassMidi !== null) {
        this.playPizzicatoBass(midiToHz(bassMidi - 12), t, eighthSec * 1.5, isMenu ? 0.16 : 0.23)
      }
    }

    // 4. Festive Percussion & Sleigh-Bell Jingle Groove!
    if (!isMenu) {
      // Soft snow-drum kick on beats 1 & 3 (`sub === 0 || sub === 4`)
      if (sub === 0 || sub === 4) {
        this.playSoftKick(t, 0.22)
      }
      // Crisp brushed snare & bright metallic sleigh-bell jingle on beats 2 & 4 (`sub === 2 || sub === 6`)
      if (sub === 2 || sub === 6) {
        this.playBrushSnare(t, 0.085)
        this.playMusicSleighBell(t, 0.09, true)
      } else if (sub % 2 === 1) {
        // Light rhythmic offbeat jingle shimmer
        this.playMusicSleighBell(t, 0.042, false)
      }
    } else if (sub === 0 || sub === 4) {
      // Subtle gentle snow-globe bell pulse on Main Menu
      this.playMusicSleighBell(t, 0.032, false)
    }

    // 5. Biome-Reactive Musical Color (magical subtle touches in Shrine & Bamboo!)
    if (!isMenu && this.activeBiome === 'shrine' && (sub === 0 || sub === 3 || sub === 6)) {
      const kotoMidi = SHRINE_KOTO_NOTES[(bar * 3 + sub) % SHRINE_KOTO_NOTES.length]
      this.playKotoPluck(midiToHz(kotoMidi), t, 0.42, 0.075)
    } else if (!isMenu && this.activeBiome === 'bamboo' && sub === 4 && bar % 2 === 0) {
      const fluteMidi = SHRINE_KOTO_NOTES[(bar + 2) % SHRINE_KOTO_NOTES.length]
      this.playBambooFluteNote(midiToHz(fluteMidi), t, eighthSec * 2.8, 0.06)
    }
  }

  playCelestaNote(freq, t, dur, vol) {
    const ctx = this.bus.ctx
    const osc = ctx.createOscillator()
    const overtone = ctx.createOscillator()
    const amp = ctx.createGain()

    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, t)

    // Classic celesta / glockenspiel 2x + 3x crystalline shimmer
    overtone.type = 'triangle'
    overtone.frequency.setValueAtTime(freq * 2.0, t)

    const ovGain = ctx.createGain()
    ovGain.gain.setValueAtTime(0.24, t)
    ovGain.gain.exponentialRampToValueAtTime(0.01, t + Math.min(dur, 0.14))

    amp.gain.setValueAtTime(0.0001, t)
    amp.gain.linearRampToValueAtTime(vol, t + 0.008)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur)

    osc.connect(amp)
    overtone.connect(ovGain)
    ovGain.connect(amp)
    amp.connect(this.bus.musicBus)
    // Gentle snowy reverb send on the bells
    const revTap = ctx.createGain()
    revTap.gain.value = 0.28
    amp.connect(revTap)
    revTap.connect(this.bus.reverbSend)

    osc.start(t)
    overtone.start(t)
    osc.stop(t + dur + 0.03)
    overtone.stop(t + dur + 0.03)
  }

  playWarmLeadHarmony(freq, t, dur, vol) {
    const ctx = this.bus.ctx
    const osc = ctx.createOscillator()
    const lp = ctx.createBiquadFilter()
    const amp = ctx.createGain()

    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, t)
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(1600, t)

    amp.gain.setValueAtTime(0.0001, t)
    amp.gain.linearRampToValueAtTime(vol, t + 0.012)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur)

    osc.connect(lp)
    lp.connect(amp)
    amp.connect(this.bus.musicBus)

    osc.start(t)
    osc.stop(t + dur + 0.03)
  }

  playWarmChord(midiNotes, t, dur, vol) {
    const ctx = this.bus.ctx
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(1350, t)

    const amp = ctx.createGain()
    amp.gain.setValueAtTime(0.0001, t)
    amp.gain.linearRampToValueAtTime(vol, t + 0.05)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur)

    lp.connect(amp)
    amp.connect(this.bus.musicBus)

    for (let i = 0; i < midiNotes.length; i += 1) {
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(midiToHz(midiNotes[i]), t)
      osc.connect(lp)
      osc.start(t)
      osc.stop(t + dur + 0.04)
    }
  }

  playChordStab(midiNotes, t, dur, vol) {
    const ctx = this.bus.ctx
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(2100, t)

    const amp = ctx.createGain()
    amp.gain.setValueAtTime(0.0001, t)
    amp.gain.linearRampToValueAtTime(vol, t + 0.007)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur)

    lp.connect(amp)
    amp.connect(this.bus.musicBus)

    for (let i = 0; i < Math.min(3, midiNotes.length); i += 1) {
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(midiToHz(midiNotes[i]), t)
      osc.connect(lp)
      osc.start(t)
      osc.stop(t + dur + 0.03)
    }
  }

  playPizzicatoBass(freq, t, dur, vol) {
    const ctx = this.bus.ctx
    const osc = ctx.createOscillator()
    const lp = ctx.createBiquadFilter()
    const amp = ctx.createGain()

    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, t)
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(620, t)
    lp.frequency.exponentialRampToValueAtTime(190, t + Math.min(dur, 0.22))

    amp.gain.setValueAtTime(0.0001, t)
    amp.gain.linearRampToValueAtTime(vol, t + 0.006)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur)

    osc.connect(lp)
    lp.connect(amp)
    amp.connect(this.bus.musicBus)

    osc.start(t)
    osc.stop(t + dur + 0.03)
  }

  playSoftKick(t, vol) {
    const ctx = this.bus.ctx
    const osc = ctx.createOscillator()
    const amp = ctx.createGain()

    osc.type = 'sine'
    osc.frequency.setValueAtTime(132, t)
    osc.frequency.exponentialRampToValueAtTime(46, t + 0.11)

    amp.gain.setValueAtTime(0.0001, t)
    amp.gain.linearRampToValueAtTime(vol, t + 0.004)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.13)

    osc.connect(amp)
    amp.connect(this.bus.musicBus)
    osc.start(t)
    osc.stop(t + 0.15)
  }

  playBrushSnare(t, vol) {
    const ctx = this.bus.ctx
    if (!this.bus.pinkNoise) return
    const src = ctx.createBufferSource()
    src.buffer = this.bus.pinkNoise
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(2400, t)
    bp.Q.value = 1.1

    const amp = ctx.createGain()
    amp.gain.setValueAtTime(0.0001, t)
    amp.gain.linearRampToValueAtTime(vol, t + 0.004)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.095)

    src.connect(bp)
    bp.connect(amp)
    amp.connect(this.bus.musicBus)
    src.start(t, Math.random() * 1.8, 0.11)
  }

  playMusicSleighBell(t, vol, accent = false) {
    const ctx = this.bus.ctx
    if (!this.bus.whiteNoise) return
    const src = ctx.createBufferSource()
    src.buffer = this.bus.whiteNoise
    const hp = ctx.createBiquadFilter()
    hp.type = 'bandpass'
    hp.frequency.setValueAtTime(accent ? 6800 : 7800, t)
    hp.Q.value = 3.2

    const amp = ctx.createGain()
    const dur = accent ? 0.11 : 0.065
    amp.gain.setValueAtTime(0.0001, t)
    amp.gain.linearRampToValueAtTime(vol, t + 0.004)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur)

    src.connect(hp)
    hp.connect(amp)
    amp.connect(this.bus.musicBus)
    src.start(t, Math.random() * 1.8, dur + 0.02)

    if (accent) {
      // Metallic jingle bell harmonic pair
      const b1 = ctx.createOscillator()
      const bAmp = ctx.createGain()
      b1.type = 'sine'
      b1.frequency.setValueAtTime(3520, t)
      bAmp.gain.setValueAtTime(0.0001, t)
      bAmp.gain.linearRampToValueAtTime(vol * 0.28, t + 0.003)
      bAmp.gain.exponentialRampToValueAtTime(0.0001, t + 0.085)
      b1.connect(bAmp)
      bAmp.connect(this.bus.musicBus)
      b1.start(t)
      b1.stop(t + 0.1)
    }
  }

  playKotoPluck(freq, t, dur, vol) {
    const ctx = this.bus.ctx
    const osc = ctx.createOscillator()
    const bp = ctx.createBiquadFilter()
    const amp = ctx.createGain()

    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(freq, t)
    bp.type = 'lowpass'
    bp.frequency.setValueAtTime(3200, t)
    bp.frequency.exponentialRampToValueAtTime(600, t + dur)

    amp.gain.setValueAtTime(0.0001, t)
    amp.gain.linearRampToValueAtTime(vol, t + 0.004)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur)

    osc.connect(bp)
    bp.connect(amp)
    amp.connect(this.bus.musicBus)
    amp.connect(this.bus.reverbSend)

    osc.start(t)
    osc.stop(t + dur + 0.04)
  }

  playBambooFluteNote(freq, t, dur, vol) {
    const ctx = this.bus.ctx
    const osc = ctx.createOscillator()
    const amp = ctx.createGain()

    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq * 0.985, t)
    osc.frequency.linearRampToValueAtTime(freq, t + 0.08)

    amp.gain.setValueAtTime(0.0001, t)
    amp.gain.linearRampToValueAtTime(vol, t + 0.07)
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur)

    osc.connect(amp)
    amp.connect(this.bus.musicBus)
    amp.connect(this.bus.reverbSend)

    osc.start(t)
    osc.stop(t + dur + 0.04)
  }
}
