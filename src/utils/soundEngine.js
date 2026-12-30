/**
 * Unified Reindeer Rush Audio Facade (`soundEngine`).
 * Bridges `AudioBus`, `SampleBank`, `MusicEngine`, `AmbienceEngine`, and `SfxEngine`
 * into one clean API used across React UI & Three.js 3D systems.
 */

import { AudioBus } from '../audio/audioBus'
import { SampleBank } from '../audio/sampleBank'
import { MusicEngine } from '../audio/musicEngine'
import { AmbienceEngine } from '../audio/ambienceEngine'
import { SfxEngine } from '../audio/sfxEngine'

class ReindeerRushSoundEngine {
  constructor() {
    this.bus = new AudioBus()
    this.samples = new SampleBank(this.bus)
    this.music = new MusicEngine(this.bus, this.samples)
    this.ambience = new AmbienceEngine(this.bus, this.samples)
    this.sfx = new SfxEngine(this.bus, this.samples)

    // When the user makes their first click/keypress, unlock Web Audio, stream all 68 AAC samples,
    // and smoothly start BGM + biome ambience!
    this.bus.onUnlock(() => {
      this.samples.preloadAll()
      this.ambience.start()
      if (this.music.mode !== 'stopped') {
        this.music.startLoop()
      }
    })
  }

  unlock() {
    const running = this.bus.unlock()
    if (this.bus.ctx) {
      this.samples.preloadAll()
    }
    return running
  }

  /**
   * Quietly pre-fetch & decode Tier 1 & Tier 2 audio samples in the background (works even while
   * AudioContext is suspended!) and opportunistically unlock audio when the browser allows autoplay.
   */
  prefetch() {
    if (this.bus.ensureContext()) {
      this.samples.preloadAll()
      // Succeeds immediately on browsers/origins with autoplay permission; stays gracefully
      // suspended until the user's first click/tap/keypress under standard Chrome autoplay rules.
      this.bus.unlock()
    }
  }

  isUnlocked() {
    return Boolean(this.bus.unlocked)
  }

  subscribeUnlock(cb) {
    if (this.bus.unlocked) {
      cb()
      return () => {}
    }
    return this.bus.onUnlock(cb)
  }

  configure(patch) {
    this.bus.configure(patch)
  }

  setGameAudioState({ gamePhase, activeBiome, cartSpeed, snowDensity, debugModeOpen }) {
    const isPaused = !debugModeOpen && gamePhase === 'paused'
    const isGameOver = !debugModeOpen && (gamePhase === 'gameover' || gamePhase === 'crashing')
    const isMenu = !debugModeOpen && gamePhase === 'menu'
    const isIntro = !debugModeOpen && gamePhase === 'intro'
    const isPlaying = debugModeOpen || gamePhase === 'playing'

    this.music.setBiome(activeBiome)
    this.music.setSpeedFactor(cartSpeed)

    if (isMenu) {
      this.music.setMode('menu')
      this.bus.setMusicDuck(0.92, false)
    } else if (isIntro) {
      this.music.setMode('chase')
      this.bus.setMusicDuck(0.72, false)
    } else if (isPaused) {
      this.music.setMode('chase')
      this.bus.setMusicDuck(0.42, true)
    } else if (isGameOver) {
      this.music.setMode('menu')
      this.bus.setMusicDuck(0.48, true)
    } else {
      this.music.setMode('chase')
      this.bus.setMusicDuck(1.0, false)
    }

    this.ambience.setPaused(isPaused)
    this.ambience.updateWorldState({
      biome: activeBiome,
      snowDensity,
      cartSpeed: isMenu ? 0.4 : cartSpeed,
      sleighRunning: isPlaying && !isPaused,
      active: true,
    })
  }

  updateSpatialAmbience(patch) {
    this.ambience.updateWorldState(patch)
  }

  updateLiveSpeed(cartSpeed) {
    this.music.setSpeedFactor(cartSpeed)
    this.ambience.updateWorldState({ cartSpeed })
  }

  // --- UI & Gameplay SFX ---

  playClick() {
    this.unlock()
    this.sfx.playClick()
  }

  playHover() {
    this.sfx.playHover()
  }

  playToggle(isOn) {
    this.unlock()
    this.sfx.playToggle(isOn)
  }

  playStartFanfare() {
    this.unlock()
    this.sfx.playStartFanfare()
  }

  playFootstep(surface) {
    this.sfx.playFootstep(surface)
  }

  playLaneSwitch(dir = 0) {
    this.unlock()
    this.sfx.playLaneSwitch(dir)
  }

  playJump(isDouble = false) {
    this.unlock()
    this.sfx.playJump(isDouble)
  }

  playFastFall() {
    this.unlock()
    this.sfx.playFastFall()
  }

  playLand(onTrainRoof = false) {
    this.sfx.playLand(onTrainRoof)
  }

  playBoatLand() {
    this.sfx.playBoatLand()
  }

  playSleighLeap() {
    this.sfx.playSleighLeap()
  }

  playSleighLand() {
    this.sfx.playSleighLand()
  }

  playGiftCollect(combo = 1) {
    this.sfx.playGiftCollect(combo)
  }

  playVehicleHorn(vehicleKey, pan = 0, bypassCooldown = false) {
    if (bypassCooldown) this.unlock()
    this.sfx.playVehicleHorn(vehicleKey, pan, bypassCooldown)
  }

  playVehiclePassBy(vehicleKey, pan = 0) {
    this.sfx.playVehiclePassBy(vehicleKey, pan)
  }

  playTrainHorn(pan = 0, isOverhead = false, bypassCooldown = false) {
    if (bypassCooldown) this.unlock()
    this.sfx.playTrainHorn(pan, isOverhead, bypassCooldown)
  }

  playCrossingDing() {
    this.sfx.playCrossingDing()
  }

  playCrash(type = 'vehicle') {
    this.sfx.playCrash(type)
  }

  playNewBestFanfare() {
    this.sfx.playNewBestFanfare()
  }

  playSneakTiptoe(stepIdx = 0) {
    this.sfx.playSneakTiptoe(stepIdx)
  }

  playGrinchHop() {
    this.sfx.playGrinchHop()
  }

  playSleighPeelOut() {
    this.sfx.playSleighPeelOut()
  }

  playMugShatter() {
    this.sfx.playMugShatter()
  }

  // --- Audio Preview Helpers (for Options -> Audio test buttons!) ---

  previewForestBirds() {
    this.unlock()
    this.ambience.start()
    this.ambience.playUguisuBirdSong(-0.25, 1.35)
    window.setTimeout(() => {
      this.ambience.playForestBirdChirp(0.35, 1.25)
    }, 340)
  }

  getDebugStatus() {
    return {
      unlocked: this.bus.unlocked,
      ctxState: this.bus.ctx ? this.bus.ctx.state : 'uninitialized',
      musicMode: this.music.mode,
      activeMusicTrack: this.music.activeTrack ? this.music.activeTrack.mode : null,
      ambienceStarted: this.ambience.started,
      activeBeds: Object.keys(this.ambience.beds),
      biome: this.ambience.state.biome,
      sleighRunning: this.ambience.state.sleighRunning,
      groundTrainProx: Number(this.ambience.state.groundTrainProx.toFixed(2)),
      metroTrainProx: Number(this.ambience.state.metroTrainProx.toFixed(2)),
      riverProx: Number(this.ambience.state.riverProximity.toFixed(2)),
      samples: this.samples.getStats(),
      config: { ...this.bus.config },
    }
  }
}

export const soundEngine = new ReindeerRushSoundEngine()
