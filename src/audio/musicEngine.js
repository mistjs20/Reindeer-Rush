/**
 * Sample-Based Holiday Soundtrack Engine (`Reindeer Rush`).
 *
 * Streams & seamlessly loops the two mastered stereo tracks via `SampleBank`:
 *  - `menu` mode:  `music_menu_loop.m4a`  ("The First Midnight Frost" — cozy holiday waltz)
 *  - `chase` mode: `music_chase_loop.m4a` ("Silver Bell Pursuit" — upbeat holiday arcade chase)
 *
 * Features smooth crossfades between Menu/Game Over and Chase, automatic start as soon as
 * buffers finish decoding after audio unlock, and subtle speed-reactive playback rate boost
 * (`1.00x -> 1.13x`) as the chase accelerates!
 */

const TRACK_KEYS = {
  menu: 'music_menu_loop',
  chase: 'music_chase_loop',
}

const CROSSFADE_SEC = 0.72

export class MusicEngine {
  constructor(bus, samples) {
    this.bus = bus
    this.samples = samples
    this.mode = 'menu' // 'menu' | 'chase' | 'stopped'
    this.activeBiome = 'city'
    this.speedFactor = 1.0
    this.started = false

    // Active looping channel: { mode, src, gain }
    this.activeTrack = null
    this.fadingTracks = new Set()

    this.samples.onBufferReady((key) => {
      if (!this.started || !this.bus.unlocked || this.mode === 'stopped') return
      if (key === TRACK_KEYS[this.mode]) {
        if (!this.activeTrack || this.activeTrack.mode !== this.mode) {
          this.switchToMode(this.mode)
        }
      }
    })
  }

  setMode(nextMode) {
    if (this.mode === nextMode) return
    this.mode = nextMode
    if (nextMode === 'stopped') {
      this.stop()
      return
    }
    if (this.started && this.bus.unlocked) {
      this.switchToMode(nextMode)
    }
  }

  setBiome(biomeId) {
    this.activeBiome = biomeId || 'city'
  }

  setSpeedFactor(cartSpeed) {
    // Smooth subtle tempo boost from 1.0x (6 m/s) up to 1.13x (12+ m/s) during gameplay chase
    const clamped = Math.max(5.0, Math.min(13.0, Number(cartSpeed) || 6.0))
    this.speedFactor = 1.0 + ((clamped - 6.0) / 6.0) * 0.13
    if (this.activeTrack && this.activeTrack.mode === 'chase' && this.bus.ctx) {
      const now = this.bus.ctx.currentTime
      this.activeTrack.src.playbackRate.setTargetAtTime(this.speedFactor, now, 0.25)
    }
  }

  startLoop() {
    this.started = true
    if (this.mode === 'stopped' || !this.bus.unlocked) return
    if (this.activeTrack && this.activeTrack.mode === this.mode) return
    this.switchToMode(this.mode)
  }

  stop() {
    this.started = false
    if (this.activeTrack) {
      this.fadeOutTrack(this.activeTrack, 0.25)
      this.activeTrack = null
    }
  }

  switchToMode(targetMode) {
    const ctx = this.bus.ctx
    if (!ctx || !this.bus.unlocked) return

    const key = TRACK_KEYS[targetMode]
    if (!key) return

    const buf = this.samples.get(key)
    if (!buf) {
      // Buffer still downloading/decoding: `onBufferReady` will seamlessly fade it in when ready!
      if (this.activeTrack && this.activeTrack.mode !== targetMode) {
        this.fadeOutTrack(this.activeTrack, CROSSFADE_SEC * 0.8)
        this.activeTrack = null
      }
      return
    }

    if (this.activeTrack && this.activeTrack.mode === targetMode) {
      return
    }

    const prev = this.activeTrack
    const now = ctx.currentTime

    const src = ctx.createBufferSource()
    src.buffer = buf
    src.loop = true
    // Slight trim avoids any AAC priming click at exact sample 0 / end boundary
    src.loopStart = 0.02
    src.loopEnd = Math.max(1.0, buf.duration - 0.04)
    src.playbackRate.value = targetMode === 'chase' ? this.speedFactor : 1.0

    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(1.0, now + CROSSFADE_SEC)

    src.connect(gain)
    gain.connect(this.bus.musicBus)
    src.start(now, 0.02)

    this.activeTrack = { mode: targetMode, src, gain }

    if (prev) {
      this.fadeOutTrack(prev, CROSSFADE_SEC)
    }
  }

  fadeOutTrack(track, fadeSec = CROSSFADE_SEC) {
    const ctx = this.bus.ctx
    if (!ctx || !track) return
    this.fadingTracks.add(track)
    const now = ctx.currentTime
    try {
      track.gain.gain.cancelScheduledValues(now)
      track.gain.gain.setValueAtTime(Math.max(0.0001, track.gain.gain.value), now)
      track.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec)
      track.src.stop(now + fadeSec + 0.06)
    } catch {
      // Source may already be stopped
    }
    window.setTimeout(
      () => {
        try {
          track.src.disconnect()
          track.gain.disconnect()
        } catch {
          // Already disconnected
        }
        this.fadingTracks.delete(track)
      },
      Math.ceil((fadeSec + 0.14) * 1000),
    )
  }
}
