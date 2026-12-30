/**
 * Unified Reindeer Rush Audio Facade (`soundEngine`).
 * Bridges `AudioBus`, `MusicEngine`, `AmbienceEngine`, and `SfxEngine` into one
 * clean zero-dependency API used across React UI & Three.js 3D systems.
 */

import { AudioBus } from '../audio/audioBus'
import { MusicEngine } from '../audio/musicEngine'
import { AmbienceEngine } from '../audio/ambienceEngine'
import { SfxEngine } from '../audio/sfxEngine'

class ReindeerRushSoundEngine {
  constructor() {
    this.bus = new AudioBus()
    this.music = new MusicEngine(this.bus)
    this.ambience = new AmbienceEngine(this.bus)
    this.sfx = new SfxEngine(this.bus)

    // When the user makes their first click/keypress, smoothly start BGM + biome ambience!
    this.bus.onUnlock(() => {
      this.ambience.start()
      if (this.music.mode !== 'stopped') {
        this.music.startLoop()
      }
    })
  }

  unlock() {
    return this.bus.unlock()
  }

  configure(patch) {
    this.bus.configure(patch)
  }

  setGameAudioState({ gamePhase, activeBiome, cartSpeed, snowDensity, debugModeOpen }) {
    const isPaused = !debugModeOpen && gamePhase === 'paused'
    const isGameOver = !debugModeOpen && (gamePhase === 'gameover' || gamePhase === 'crashing')
    const isMenu = !debugModeOpen && gamePhase === 'menu'
    const isIntro = !debugModeOpen && gamePhase === 'intro'

    this.music.setBiome(activeBiome)
    this.music.setSpeedFactor(cartSpeed)

    if (isMenu) {
      this.music.setMode('menu')
      this.bus.setMusicDuck(0.88, false)
    } else if (isIntro) {
      this.music.setMode('chase')
      this.bus.setMusicDuck(0.74, false)
    } else if (isPaused) {
      this.music.setMode('chase')
      this.bus.setMusicDuck(0.42, true)
    } else if (isGameOver) {
      this.music.setMode('menu')
      this.bus.setMusicDuck(0.45, true)
    } else {
      this.music.setMode('chase')
      this.bus.setMusicDuck(1.0, false)
    }

    this.ambience.setPaused(isPaused)
    this.ambience.updateWorldState({
      biome: activeBiome,
      snowDensity,
      cartSpeed: isMenu ? 0.4 : cartSpeed,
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

  playLand(onBoat = false) {
    this.sfx.playLand(onBoat)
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

  playSantaStartled() {
    this.sfx.playSantaStartled()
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
      ambienceStarted: this.ambience.started,
      biome: this.ambience.state.biome,
      groundTrainProx: Number(this.ambience.state.groundTrainProx.toFixed(2)),
      metroTrainProx: Number(this.ambience.state.metroTrainProx.toFixed(2)),
      riverProx: Number(this.ambience.state.riverProximity.toFixed(2)),
      config: { ...this.bus.config },
    }
  }
}

export const soundEngine = new ReindeerRushSoundEngine()
