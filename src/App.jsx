import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { ModelShowcaseScene } from './scenes/ModelShowcaseScene'
import { DebugGui } from './components/ui/DebugGui'
import { ScoreHUD } from './components/ui/ScoreHUD'
import { FpsCounter } from './components/ui/FpsCounter'
import { AudioMuteCard } from './components/ui/AudioMuteCard'
import { MainMenu } from './components/ui/MainMenu'
import { HowToPlayModal } from './components/ui/HowToPlayModal'
import { OptionsModal } from './components/ui/OptionsModal'
import { PauseModal } from './components/ui/PauseModal'
import { GameOverModal } from './components/ui/GameOverModal'
import { pickRandomNextBiome } from './config/environments/biomes'
import { INITIAL_HARDWARE, useViewportProfile } from './utils/deviceProfile'
import {
  COZY_LANTERN_LIGHTING,
  computeProgressiveChaseSpeed,
  DIFFICULTY_PRESETS,
  getLowerGraphicsPreset,
  SNOW_DENSITY_COUNTS,
  useGameStore,
} from './store/gameStore'
import { soundEngine } from './utils/soundEngine'

const SWIPE_THRESHOLD_PX = 24
const TAP_MAX_TRAVEL_PX = 22
const TAP_MAX_DURATION_MS = 360

function isInteractiveTouchTarget(target) {
  if (!target || typeof target.closest !== 'function') return false
  return Boolean(
    target.closest(
      'button, a, input, select, textarea, label, .toon-modal, .lil-gui, .debug-gui-host, .game-hud-top-left, .game-hud-top-right, .intro-skip-bar',
    ),
  )
}

const DEG2RAD = Math.PI / 180
const RAD2DEG = 180 / Math.PI

function sphericalToPosition({ distance, yaw, pitch, target }) {
  const p = pitch * DEG2RAD
  const y = yaw * DEG2RAD
  const horiz = distance * Math.cos(p)
  return [
    Number((target[0] + horiz * Math.sin(y)).toFixed(2)),
    Number((target[1] + distance * Math.sin(p)).toFixed(2)),
    Number((target[2] + horiz * Math.cos(y)).toFixed(2)),
  ]
}

function positionToSpherical(position, target) {
  const dx = position[0] - target[0]
  const dy = position[1] - target[1]
  const dz = position[2] - target[2]
  const distance = Math.max(0.5, Math.hypot(dx, dy, dz))
  const pitch = Math.asin(Math.max(-0.999, Math.min(0.999, dy / distance))) * RAD2DEG
  const yaw = Math.atan2(dx, dz) * RAD2DEG
  return {
    distance: Number(distance.toFixed(2)),
    yaw: Number(yaw.toFixed(1)),
    pitch: Number(pitch.toFixed(1)),
  }
}

const DEFAULT_POS = [6.29, 2.56, 5.6]
const DEFAULT_TARGET = [-0.5, 1.0, -0.1]
const DEFAULT_FOV = 50
const DEFAULT_CART_Z = 0.6
const DEFAULT_SANTA_DISTANCE = 5.5
// Discrete 3-lane indices from camera perspective: -1 = Top (far/Yuki Mart), 0 = Center, +1 = Bottom (near)
const MIN_LANE = -1
const MAX_LANE = 1

const BIOME_LABELS = {
  city: 'Yuki City',
  metro: 'Metro Line',
  bamboo: 'Bamboo Grove',
  river: 'Winter Bridge',
  canal: 'Winter Canal',
  park: 'Snowy Park',
  shrine: 'Torii Shrine',
  crossing: 'Rail Crossing',
}

function createDefaultLightState() {
  return {
    ...COZY_LANTERN_LIGHTING,
    pos: [...COZY_LANTERN_LIGHTING.pos],
  }
}

function createDefaultCameraState() {
  const sph = positionToSpherical(DEFAULT_POS, DEFAULT_TARGET)
  return {
    distance: sph.distance,
    yaw: sph.yaw,
    pitch: sph.pitch,
    fov: DEFAULT_FOV,
    target: [...DEFAULT_TARGET],
    position: [...DEFAULT_POS],
    uiRevision: 0,
    resetRevision: 0,
  }
}

function getImpactWord(reason) {
  if (reason?.type === 'water') return 'SPLASH!'
  if (reason?.type === 'train') return 'CLANG!'
  return 'BONK!'
}

function App() {
  // Persistent game settings & high-score records (Zustand + localStorage)
  const settings = useGameStore((s) => s.settings)
  const records = useGameStore((s) => s.records)
  const updateSettings = useGameStore((s) => s.updateSettings)
  const applyGraphicsPreset = useGameStore((s) => s.applyGraphicsPreset)
  const applyAutoGraphicsPreset = useGameStore((s) => s.applyAutoGraphicsPreset)
  const completeAutoBenchmark = useGameStore((s) => s.completeAutoBenchmark)
  const resetSettings = useGameStore((s) => s.resetSettings)
  const recordRunResult = useGameStore((s) => s.recordRunResult)

  // Responsive mobile/tablet/desktop viewport & hardware profile
  const viewportProfile = useViewportProfile()
  const isTouchUi = viewportProfile.isTouch || viewportProfile.isMobileLayout
  const lowEndMode = Boolean(settings.lowEndMode)

  // Core game phase state machine: 'menu' | 'intro' | 'playing' | 'paused' | 'crashing' | 'gameover'
  const [gamePhase, setGamePhase] = useState('menu')
  const [sceneReady, setSceneReady] = useState(false)
  const [audioUnlocked, setAudioUnlocked] = useState(() => soundEngine.isUnlocked())
  const [activeModal, setActiveModal] = useState(null) // null | 'howtoplay' | 'options'
  const [debugModeOpen, setDebugModeOpen] = useState(false)
  const [runId, setRunId] = useState(0)

  // Active run telemetry: live distance & speed live in `liveTelemetryRef` (0 React re-renders/sec!)
  // `runDistance` is snapshotted ONLY on Pause or Game Over for modal display!
  const [runDistance, setRunDistance] = useState(0)
  const distanceSpanRef = useRef(null)
  const initDiff = DIFFICULTY_PRESETS[settings.difficulty] || DIFFICULTY_PRESETS.classic
  const liveTelemetryRef = useRef({
    distance: 0,
    cartSpeed: initDiff.baseSpeed,
    baseSpeed: initDiff.baseSpeed,
    maxSpeed: initDiff.maxSpeed,
    rampMeters: initDiff.rampMeters,
    overdrivePer200m: initDiff.overdrivePer200m,
    overdriveCap: initDiff.overdriveCap,
  })
  const [giftScore, setGiftScore] = useState({ count: 0, seq: 0, combo: 0, maxCombo: 0 })
  const [crashReason, setCrashReason] = useState(null)
  const [runResultFlags, setRunResultFlags] = useState({
    isNewBestScore: false,
    isNewBestDistance: false,
  })
  const [canQuickRestart, setCanQuickRestart] = useState(false)

  // Debug Mode sandbox overrides (only used when debugModeOpen === true)
  const [mode, setMode] = useState('chase')
  const [debugPlaying, setDebugPlaying] = useState(true)
  const [debugTimeScale, setDebugTimeScale] = useState(1)
  const [debugCartSpeed, setDebugCartSpeed] = useState(6.0)
  const [debugAutoSpeedRamp, setDebugAutoSpeedRamp] = useState(false)
  const [debugWireframe, setDebugWireframe] = useState(false)
  const [santaDistance, setSantaDistance] = useState(DEFAULT_SANTA_DISTANCE)
  const [fallingGifts, setFallingGifts] = useState(true)
  const [debugObstacles, setDebugObstacles] = useState(true)
  const debugStatsRef = useRef({
    calls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
    cartCollisions: 0,
  })
  const [activeBiome, setActiveBiome] = useState(settings.startingBiome || 'city')
  const lastMainBiomeRef = useRef(settings.startingBiome || 'city')
  const [biomeCommand, setBiomeCommand] = useState({
    type: 'immediate',
    biome: settings.startingBiome || 'city',
    seq: 0,
  })
  const [cameraState, setCameraState] = useState(createDefaultCameraState)
  const [cameraPanelOpen, setCameraPanelOpen] = useState(false)
  const [devLightState, setDevLightState] = useState(createDefaultLightState)

  // Automatic Reindeer + Cart lane state (driven by obstacle avoidance AI)
  const [cartLaneState, setCartLaneState] = useState({ index: 0, dir: 0, seq: 0 })

  // Player-controlled Santa lane, jump & fast-fall state
  const [santaLaneState, setSantaLaneState] = useState({ index: 0, dir: 0, seq: 0 })
  const [santaJumpSeq, setSantaJumpSeq] = useState(0)
  const [santaFastFallSeq, setSantaFastFallSeq] = useState(0)
  const [santaJumpCount, setSantaJumpCount] = useState(0)
  const [santaOnBoat, setSantaOnBoat] = useState(false)
  const [trainWarning, setTrainWarning] = useState(false)
  const [riverWarning, setRiverWarning] = useState(false)
  const [laneThreats, setLaneThreats] = useState(0)
  const [santaStats, setSantaStats] = useState({ dodged: 0, hits: 0, hitSeq: 0, hitFlash: false })

  const hitFlashTimerRef = useRef(null)
  const crashTimeoutRef = useRef(null)
  const quickRestartTimerRef = useRef(null)
  const prevJumpCountRef = useRef(0)
  const prevOnBoatRef = useRef(false)
  const prevTrainWarnRef = useRef(false)
  const activeTouchesRef = useRef(new Map())

  // Keep refs synchronized for async crash callback without stale closures
  const liveRunRef = useRef({
    score: 0,
    distance: 0,
    maxCombo: 0,
    gamePhase: 'menu',
    debugModeOpen: false,
  })
  useEffect(() => {
    liveRunRef.current.score = giftScore.count
    liveRunRef.current.distance = runDistance
    liveRunRef.current.maxCombo = giftScore.maxCombo
    liveRunRef.current.gamePhase = gamePhase
    liveRunRef.current.debugModeOpen = debugModeOpen
  }, [giftScore.count, runDistance, giftScore.maxCombo, gamePhase, debugModeOpen])

  // Unlock Web Audio seamlessly on the first user gesture, warm-decode audio samples after hero reveal,
  // wire crisp UI button hover SFX, and expose DEV audio telemetry!
  useEffect(() => {
    const handleFirstGesture = () => {
      soundEngine.unlock()
    }
    const handlePointerOver = (e) => {
      if (e.pointerType !== 'mouse') return
      const btn = e.target?.closest?.('.toon-btn, .options-tab, .toon-close-btn')
      if (!btn || btn.disabled) return
      if (e.relatedTarget && btn.contains(e.relatedTarget)) return
      soundEngine.playHover()
    }
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true })
    window.addEventListener('keydown', handleFirstGesture, { passive: true })
    window.addEventListener('touchstart', handleFirstGesture, { passive: true })
    document.addEventListener('pointerover', handlePointerOver, { passive: true })

    const unsubscribeUnlock = soundEngine.subscribeUnlock(() => {
      setAudioUnlocked(true)
    })

    // Defer audio prefetch 450ms so initial 3D GLB + WebGL shader compile get 100% network/CPU priority
    const prefetchTimer = window.setTimeout(() => {
      soundEngine.prefetch()
    }, 450)

    let devAudioTimer = null
    if (import.meta.env.DEV) {
      window.__RR_AUDIO__ = () => soundEngine.getDebugStatus()
      const publishAudioTelemetry = () => {
        document.documentElement.dataset.rrAudio = JSON.stringify(soundEngine.getDebugStatus())
      }
      publishAudioTelemetry()
      devAudioTimer = window.setInterval(publishAudioTelemetry, 350)
    }

    return () => {
      unsubscribeUnlock()
      window.clearTimeout(prefetchTimer)
      if (devAudioTimer !== null) window.clearInterval(devAudioTimer)
      window.removeEventListener('pointerdown', handleFirstGesture)
      window.removeEventListener('keydown', handleFirstGesture)
      window.removeEventListener('touchstart', handleFirstGesture)
      document.removeEventListener('pointerover', handlePointerOver)
      if (import.meta.env.DEV) {
        delete window.__RR_AUDIO__
        delete document.documentElement.dataset.rrAudio
      }
    }
  }, [])

  // Keep sound engine synced to persistent Audio settings
  useEffect(() => {
    soundEngine.configure({
      audioEnabled: settings.audioEnabled !== false,
      masterVolume: settings.masterVolume,
      musicVolume: settings.musicVolume,
      sfxVolume: settings.sfxVolume,
      ambienceVolume: settings.ambienceVolume,
      musicEnabled: true,
      ambienceEnabled: true,
      sfxEnabled: Boolean(settings.sfxEnabled),
      carHornsEnabled: settings.carHornsEnabled !== false,
      trainsEnabled: settings.trainsEnabled !== false,
    })
  }, [
    settings.audioEnabled,
    settings.masterVolume,
    settings.musicVolume,
    settings.sfxVolume,
    settings.ambienceVolume,
    settings.sfxEnabled,
    settings.carHornsEnabled,
    settings.trainsEnabled,
  ])

  // Play jump, double-jump, boat-touchdown & crossing-bell chimes cleanly on state edges
  useEffect(() => {
    if (gamePhase === 'playing' && !debugModeOpen && santaJumpCount > prevJumpCountRef.current) {
      soundEngine.playJump(santaJumpCount >= 2)
    }
    prevJumpCountRef.current = santaJumpCount
  }, [santaJumpCount, gamePhase, debugModeOpen])

  useEffect(() => {
    if (gamePhase === 'playing' && !debugModeOpen && santaOnBoat && !prevOnBoatRef.current) {
      soundEngine.playBoatLand()
    }
    prevOnBoatRef.current = santaOnBoat
  }, [santaOnBoat, gamePhase, debugModeOpen])

  useEffect(() => {
    if (gamePhase === 'playing' && !debugModeOpen && trainWarning && !prevTrainWarnRef.current) {
      soundEngine.playCrossingDing()
    }
    prevTrainWarnRef.current = trainWarning
  }, [trainWarning, gamePhase, debugModeOpen])

  // First-time-only automatic graphics tier calibration:
  // Always launches on Ultra by default. After the 3D scene finishes loading & warming up, measures
  // real visible frame rate for 2s. If average FPS < 30, steps down one tier (Ultra -> High -> Medium
  // -> Low), saves immediately, and re-tests until >= 30 FPS or Low is reached. Once settled (or if
  // the user manually selects any preset in Options), locks & persists so future launches load the
  // saved preset directly without ever re-running automatic downgrade.
  useEffect(() => {
    if (!sceneReady || settings.autoBenchmarkDone) return undefined

    const WARMUP_MS = 1400
    const SAMPLE_MS = 2000
    const MIN_TARGET_FPS = 30
    const MAX_VALID_FRAME_MS = 500

    let rafId = 0
    let cancelled = false
    let lastTs = 0
    let warmupElapsed = 0
    let sampleElapsed = 0
    let sampleFrames = 0

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        lastTs = 0
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    const tick = (now) => {
      if (cancelled) return

      if (document.visibilityState !== 'visible') {
        lastTs = 0
        rafId = window.requestAnimationFrame(tick)
        return
      }

      if (lastTs === 0) {
        lastTs = now
        rafId = window.requestAnimationFrame(tick)
        return
      }

      const dt = now - lastTs
      lastTs = now

      // Ignore OS sleep/tab-switch spikes so background pauses never trigger a false downgrade
      if (dt <= 0 || dt > MAX_VALID_FRAME_MS) {
        rafId = window.requestAnimationFrame(tick)
        return
      }

      if (warmupElapsed < WARMUP_MS) {
        warmupElapsed += dt
        rafId = window.requestAnimationFrame(tick)
        return
      }

      sampleElapsed += dt
      sampleFrames += 1

      if (sampleElapsed >= SAMPLE_MS) {
        // Re-check store in case user manually picked a preset right before this tick
        if (useGameStore.getState().settings.autoBenchmarkDone) return

        const avgFps = (sampleFrames * 1000) / sampleElapsed
        if (avgFps < MIN_TARGET_FPS) {
          const nextPreset = getLowerGraphicsPreset(settings.graphicsPreset)
          if (nextPreset) {
            applyAutoGraphicsPreset(nextPreset, nextPreset === 'low')
          } else {
            completeAutoBenchmark()
          }
        } else {
          completeAutoBenchmark()
        }
        return
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      cancelled = true
      window.cancelAnimationFrame(rafId)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [
    sceneReady,
    settings.autoBenchmarkDone,
    settings.graphicsPreset,
    applyAutoGraphicsPreset,
    completeAutoBenchmark,
  ])

  // Cleanup all timers on unmount
  useEffect(() => {
    return () => {
      if (hitFlashTimerRef.current) window.clearTimeout(hitFlashTimerRef.current)
      if (crashTimeoutRef.current) window.clearTimeout(crashTimeoutRef.current)
      if (quickRestartTimerRef.current) window.clearTimeout(quickRestartTimerRef.current)
    }
  }, [])

  // Effective live scene parameters derived from Game Mode vs Debug Mode
  const isGamePlaying = !debugModeOpen && gamePhase === 'playing'
  const isMenuAttract = !debugModeOpen && gamePhase === 'menu'
  const isIntroCutscene = !debugModeOpen && gamePhase === 'intro'
  const isCrashing = !debugModeOpen && gamePhase === 'crashing'

  // Subway-Surfers parked Yuki Cafe scene & seamless heist intro when starting in Yuki City!
  const introSceneMode =
    !debugModeOpen && activeBiome === 'city'
      ? gamePhase === 'menu'
        ? 'menu'
        : gamePhase === 'intro'
          ? 'intro'
          : 'inactive'
      : 'inactive'

  const effectivePlaying = debugModeOpen
    ? debugPlaying
    : gamePhase === 'playing' || gamePhase === 'menu' || gamePhase === 'intro' || gamePhase === 'crashing'

  const effectiveTimeScale = debugModeOpen
    ? debugTimeScale
    : isCrashing
      ? 0.24
      : 1.0

  // Base speed prop stays CONSTANT during active gameplay (live ramp runs inside `liveTelemetryRef` with 0 re-renders!)
  const effectiveCartSpeed = useMemo(() => {
    if (debugModeOpen) {
      if (debugAutoSpeedRamp) {
        const diff = DIFFICULTY_PRESETS[settings.difficulty] || DIFFICULTY_PRESETS.classic
        return diff.baseSpeed
      }
      return debugCartSpeed
    }
    if (gamePhase === 'menu') return 5.4
    const diff = DIFFICULTY_PRESETS[settings.difficulty] || DIFFICULTY_PRESETS.classic
    return diff.baseSpeed
  }, [debugModeOpen, debugAutoSpeedRamp, debugCartSpeed, gamePhase, settings.difficulty])

  // Sync difficulty / Debug Mode speed bounds into `liveTelemetryRef` without triggering per-meter re-renders
  useEffect(() => {
    const tel = liveTelemetryRef.current
    if (debugModeOpen && !debugAutoSpeedRamp) {
      tel.baseSpeed = debugCartSpeed
      tel.maxSpeed = debugCartSpeed
      tel.rampMeters = 1
      tel.overdrivePer200m = 0
      tel.overdriveCap = 0
      tel.cartSpeed = debugCartSpeed
    } else if (!debugModeOpen && gamePhase === 'menu') {
      tel.baseSpeed = 5.4
      tel.maxSpeed = 5.4
      tel.rampMeters = 1
      tel.overdrivePer200m = 0
      tel.overdriveCap = 0
      tel.cartSpeed = 5.4
    } else {
      const diff = DIFFICULTY_PRESETS[settings.difficulty] || DIFFICULTY_PRESETS.classic
      tel.baseSpeed = diff.baseSpeed
      tel.maxSpeed = diff.maxSpeed
      tel.rampMeters = diff.rampMeters
      tel.overdrivePer200m = diff.overdrivePer200m
      tel.overdriveCap = diff.overdriveCap
      tel.cartSpeed = computeProgressiveChaseSpeed(tel.distance, diff)
    }
  }, [debugModeOpen, debugAutoSpeedRamp, debugCartSpeed, gamePhase, settings.difficulty])

  // Drive live BGM state (Menu Waltz vs Chase Anthem vs Paused Muffle) & biome ambience beds!
  useEffect(() => {
    soundEngine.setGameAudioState({
      gamePhase,
      activeBiome,
      cartSpeed: effectiveCartSpeed,
      snowDensity: settings.snowDensity,
      debugModeOpen,
    })
  }, [gamePhase, activeBiome, effectiveCartSpeed, settings.snowDensity, debugModeOpen])

  const effectiveMode = debugModeOpen ? mode : 'chase'
  const effectiveObstacles = debugModeOpen ? debugObstacles : gamePhase === 'playing' || isCrashing
  const effectiveAutoCycle = debugModeOpen
    ? settings.autoCycleBiomes
    : gamePhase === 'playing' && settings.autoCycleBiomes

  // Live graphics lighting profile: locked to Cozy Lantern in Game Mode, manually tunable in Debug Mode
  const effectiveLightState = useMemo(() => {
    if (debugModeOpen) return devLightState
    return createDefaultLightState()
  }, [debugModeOpen, devLightState])

  const effectiveBloomEnabled = debugModeOpen ? settings.bloomEnabled : !lowEndMode
  const snowCount = debugModeOpen
    ? (SNOW_DENSITY_COUNTS[settings.snowDensity] ?? SNOW_DENSITY_COUNTS.blizzard)
    : lowEndMode
      ? SNOW_DENSITY_COUNTS.light
      : SNOW_DENSITY_COUNTS.blizzard
  const effectiveTargetDpr = useMemo(() => {
    const nativeCap = viewportProfile.nativeDpr || 1
    const mobileCap =
      viewportProfile.isMobileDevice && settings.graphicsPreset !== 'custom' && settings.graphicsPreset !== 'ultra'
        ? 1.15
        : nativeCap
    const lowEndCap = lowEndMode ? 0.85 : mobileCap
    return Number(Math.max(0.65, Math.min(settings.dpr, nativeCap, lowEndCap)).toFixed(2))
  }, [settings.dpr, settings.graphicsPreset, viewportProfile.nativeDpr, viewportProfile.isMobileDevice, lowEndMode])

  const canvasDpr = useMemo(
    () => [Math.min(0.75, effectiveTargetDpr), effectiveTargetDpr],
    [effectiveTargetDpr],
  )

  const canControlSantaLane = debugModeOpen
    ? debugPlaying && (mode === 'chase' || mode === 'santa')
    : isGamePlaying && !activeModal

  // Start or restart a clean gameplay run!
  // Always begins from Yuki Cafe (Santa sipping coffee -> Grinch steals sleigh -> chase!) when
  // `startingBiome === 'city'`; press SPACE / click SKIP INTRO anytime for instant chase!
  const startNewRun = useCallback(
    (playIntro = true) => {
      if (crashTimeoutRef.current) {
        window.clearTimeout(crashTimeoutRef.current)
        crashTimeoutRef.current = null
      }
      if (quickRestartTimerRef.current) {
        window.clearTimeout(quickRestartTimerRef.current)
        quickRestartTimerRef.current = null
      }

      const startBiome = settings.startingBiome || 'city'
      const useCityIntro = Boolean(playIntro && startBiome === 'city')
      const needsWorldReset = liveRunRef.current.gamePhase !== 'menu' || !useCityIntro

      soundEngine.unlock()
      if (!useCityIntro) {
        soundEngine.playStartFanfare()
      }

      setDebugModeOpen(false)
      setDebugWireframe(false)
      setMode('chase')
      setActiveModal(null)
      setCrashReason(null)
      setCanQuickRestart(false)
      setRunResultFlags({ isNewBestScore: false, isNewBestDistance: false })
      setRunDistance(0)
      liveTelemetryRef.current.distance = 0
      liveTelemetryRef.current.cartSpeed = liveTelemetryRef.current.baseSpeed
      if (distanceSpanRef.current) distanceSpanRef.current.textContent = '0m'
      setGiftScore({ count: 0, seq: 0, combo: 0, maxCombo: 0 })
      setSantaStats((prev) => ({ dodged: 0, hits: 0, hitSeq: prev.hitSeq, hitFlash: false }))
      setSantaLaneState((prev) => ({ index: 0, dir: 0, seq: prev.seq + 1 }))
      setCartLaneState((prev) => ({ index: 0, dir: 0, seq: prev.seq + 1 }))
      setSantaJumpCount(0)
      setSantaOnBoat(false)
      setTrainWarning(false)
      setRiverWarning(false)
      setLaneThreats(0)
      setActiveBiome(startBiome)
      lastMainBiomeRef.current = startBiome
      setBiomeCommand((prev) => ({
        type: 'immediate',
        biome: startBiome,
        seq: prev.seq + 1,
      }))
      if (!useCityIntro) {
        setCameraState((prev) => ({
          ...prev,
          resetRevision: (prev.resetRevision || 0) + 1,
        }))
      }
      if (needsWorldReset) {
        setRunId((id) => id + 1)
      }
      setGamePhase(useCityIntro ? 'intro' : 'playing')
    },
    [settings.startingBiome],
  )

  const handlePlayFromMenu = useCallback(() => {
    startNewRun(true)
  }, [startNewRun])

  const handleReplayRun = useCallback(() => {
    startNewRun(true)
  }, [startNewRun])

  const handleIntroComplete = useCallback(() => {
    setGamePhase((prev) => (prev === 'intro' ? 'playing' : prev))
  }, [])

  const handleSkipIntro = useCallback(() => {
    soundEngine.playStartFanfare()
    setCameraState((prev) => ({
      ...prev,
      resetRevision: (prev.resetRevision || 0) + 1,
    }))
    setRunId((id) => id + 1)
    setGamePhase('playing')
  }, [])

  const returnToMainMenu = useCallback(() => {
    if (crashTimeoutRef.current) {
      window.clearTimeout(crashTimeoutRef.current)
      crashTimeoutRef.current = null
    }
    if (quickRestartTimerRef.current) {
      window.clearTimeout(quickRestartTimerRef.current)
      quickRestartTimerRef.current = null
    }

    const startBiome = settings.startingBiome || 'city'
    setDebugModeOpen(false)
    setDebugWireframe(false)
    setDebugAutoSpeedRamp(false)
    setMode('chase')
    setActiveModal(null)
    setCrashReason(null)
    setCanQuickRestart(false)
    setTrainWarning(false)
    setRiverWarning(false)
    setLaneThreats(0)
    setSantaStats((prev) => (prev.hitFlash ? { ...prev, hitFlash: false } : prev))
    setSantaLaneState((prev) => ({ index: 0, dir: 0, seq: prev.seq + 1 }))
    setCartLaneState((prev) => ({ index: 0, dir: 0, seq: prev.seq + 1 }))
    setActiveBiome(startBiome)
    lastMainBiomeRef.current = startBiome
    setBiomeCommand((prev) => ({
      type: 'immediate',
      biome: startBiome,
      seq: prev.seq + 1,
    }))
    setCameraState((prev) => ({
      ...prev,
      resetRevision: (prev.resetRevision || 0) + 1,
    }))
    setRunId((id) => id + 1)
    setGamePhase('menu')
  }, [settings.startingBiome])

  const openDebugMode = useCallback(() => {
    setActiveModal(null)
    setDebugPlaying(true)
    setDebugWireframe(false)
    setSantaStats((prev) => ({ dodged: 0, hits: 0, hitSeq: prev.hitSeq, hitFlash: false }))
    debugStatsRef.current.cartCollisions = 0
    liveTelemetryRef.current.distance = 0
    setDebugModeOpen(true)
  }, [])

  const handleResetDebugRun = useCallback(() => {
    liveTelemetryRef.current.distance = 0
    liveTelemetryRef.current.cartSpeed = liveTelemetryRef.current.baseSpeed
    if (distanceSpanRef.current) distanceSpanRef.current.textContent = '0m'
    setGiftScore({ count: 0, seq: 0, combo: 0, maxCombo: 0 })
    setSantaStats((prev) => ({ dodged: 0, hits: 0, hitSeq: prev.hitSeq, hitFlash: false }))
    debugStatsRef.current.cartCollisions = 0
    setSantaLaneState((prev) => ({ index: 0, dir: 0, seq: prev.seq + 1 }))
    setCartLaneState((prev) => ({ index: 0, dir: 0, seq: prev.seq + 1 }))
    setTrainWarning(false)
    setRiverWarning(false)
    setLaneThreats(0)
    setRunId((id) => id + 1)
  }, [])

  const handleResetDebugCounters = useCallback(() => {
    setSantaStats((prev) => ({ dodged: 0, hits: 0, hitSeq: prev.hitSeq, hitFlash: false }))
    debugStatsRef.current.cartCollisions = 0
  }, [])

  const handleCartCollisionDetected = useCallback(() => {
    debugStatsRef.current.cartCollisions += 1
  }, [])

  const triggerSantaJump = useCallback(() => {
    if (!canControlSantaLane) return
    setSantaJumpSeq((s) => s + 1)
  }, [canControlSantaLane])

  const triggerSantaFastFall = useCallback(() => {
    if (!canControlSantaLane) return
    if (santaJumpCount > 0 && !debugModeOpen) {
      soundEngine.playFastFall()
    }
    setSantaFastFallSeq((s) => s + 1)
  }, [canControlSantaLane, santaJumpCount, debugModeOpen])

  const handleGiftCollected = useCallback((amount = 1) => {
    setGiftScore((prev) => {
      const nextCombo = prev.combo + 1
      if (!liveRunRef.current.debugModeOpen && liveRunRef.current.gamePhase === 'playing') {
        soundEngine.playGiftCollect(nextCombo)
      }
      return {
        count: prev.count + amount,
        seq: prev.seq + 1,
        combo: nextCombo,
        maxCombo: Math.max(prev.maxCombo, nextCombo),
      }
    })
  }, [])

  const handleGiftMissed = useCallback(() => {
    setGiftScore((prev) => (prev.combo === 0 ? prev : { ...prev, combo: 0 }))
  }, [])

  const moveSantaLane = useCallback(
    (delta) => {
      if (!canControlSantaLane) return
      setSantaLaneState((prev) => {
        const nextIdx = prev.index + delta
        if (nextIdx < MIN_LANE || nextIdx > MAX_LANE) {
          return prev
        }
        if (!liveRunRef.current.debugModeOpen) {
          soundEngine.playLaneSwitch(delta)
        }
        return {
          index: nextIdx,
          dir: delta,
          seq: prev.seq + 1,
        }
      })
    },
    [canControlSantaLane],
  )

  const handleCartAutoLaneChange = useCallback((nextLaneIndex, dir) => {
    setCartLaneState((prev) => {
      const clamped = Math.max(MIN_LANE, Math.min(MAX_LANE, nextLaneIndex))
      if (clamped === prev.index) return prev
      return {
        index: clamped,
        dir: dir || (clamped > prev.index ? 1 : -1),
        seq: prev.seq + 1,
      }
    })
  }, [])

  // Santa collision handler: non-fatal blink & keep running in Debug Mode, dramatic Game Over in Game Mode!
  const handleSantaHit = useCallback(
    (reason = null) => {
      const state = liveRunRef.current

      if (state.debugModeOpen) {
        setSantaStats((prev) => ({
          ...prev,
          hits: prev.hits + 1,
          hitSeq: prev.hitSeq + 1,
          hitFlash: true,
        }))
        if (hitFlashTimerRef.current) window.clearTimeout(hitFlashTimerRef.current)
        hitFlashTimerRef.current = window.setTimeout(() => {
          setSantaStats((prev) => ({ ...prev, hitFlash: false }))
        }, 850)
        return
      }

      if (state.gamePhase !== 'playing') return

      const normalizedReason = reason || { type: 'vehicle', label: 'Oncoming Obstacle' }
      setCrashReason(normalizedReason)
      setSantaStats((prev) => ({
        ...prev,
        hits: prev.hits + 1,
        hitSeq: prev.hitSeq + 1,
        hitFlash: true,
      }))
      setGamePhase('crashing')
      soundEngine.playCrash(normalizedReason.type)

      const liveDist = liveTelemetryRef.current.distance
      setRunDistance(liveDist)
      const saved = recordRunResult({
        score: state.score,
        distance: liveDist,
        maxCombo: state.maxCombo,
      })
      setRunResultFlags({
        isNewBestScore: saved.isNewBestScore,
        isNewBestDistance: saved.isNewBestDistance,
      })

      if (crashTimeoutRef.current) window.clearTimeout(crashTimeoutRef.current)
      crashTimeoutRef.current = window.setTimeout(() => {
        setSantaStats((prev) => ({ ...prev, hitFlash: false }))
        setGamePhase('gameover')
        setCanQuickRestart(false)
        if (saved.isNewBestScore) {
          soundEngine.playNewBestFanfare()
        }
        quickRestartTimerRef.current = window.setTimeout(() => {
          setCanQuickRestart(true)
        }, 420)
      }, 620)
    },
    [recordRunResult],
  )

  const handleSantaDodged = useCallback(() => {
    setSantaStats((prev) => ({
      ...prev,
      dodged: prev.dodged + 1,
    }))
  }, [])

  const handleToggleMute = useCallback(() => {
    const nextAudioEnabled = settings.audioEnabled === false
    updateSettings({ audioEnabled: nextAudioEnabled })
    soundEngine.configure({ audioEnabled: nextAudioEnabled })
    if (nextAudioEnabled) {
      soundEngine.unlock()
      soundEngine.playClick()
    }
  }, [settings.audioEnabled, updateSettings])

  // Smart click handler for the always-visible top Audio Card:
  // If audio is enabled in settings but still awaiting Chrome's first-gesture autoplay unlock,
  // clicking unlocks & starts music immediately instead of muting it!
  const handleGlobalAudioClick = useCallback(() => {
    if (settings.audioEnabled !== false && !audioUnlocked) {
      soundEngine.unlock()
      soundEngine.playClick()
      return
    }
    handleToggleMute()
  }, [settings.audioEnabled, audioUnlocked, handleToggleMute])

  // Global keyboard handler across Menu, Playing, Paused, Game Over & Debug Mode
  useEffect(() => {
    const handleKeyDown = (e) => {
      const activeEl = document.activeElement
      const tag = activeEl?.tagName
      if (
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (tag === 'INPUT' && (activeEl.type === 'text' || activeEl.type === 'number'))
      ) {
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return

      const isUpKey = e.key === 'ArrowUp' || e.code === 'KeyW'
      const isDownKey = e.key === 'ArrowDown' || e.code === 'KeyS'
      const isJumpKey = e.code === 'Space' || e.key === ' '
      const isFastFallKey = e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyC'
      const isPauseKey = e.code === 'KeyP' || e.key === 'Escape'
      const isEnterKey = e.key === 'Enter'

      // Debug Mode sandbox controls
      if (debugModeOpen) {
        if (!isUpKey && !isDownKey && !isJumpKey && !isFastFallKey && !isPauseKey) return
        e.preventDefault()
        if (e.repeat) return
        if (e.code === 'KeyP') {
          setDebugPlaying((p) => !p)
        } else if (isJumpKey) {
          triggerSantaJump()
        } else if (isFastFallKey) {
          triggerSantaFastFall()
        } else if (isUpKey || isDownKey) {
          moveSantaLane(isUpKey ? -1 : 1)
        }
        return
      }

      // Close open modal on Escape
      if (activeModal && e.key === 'Escape') {
        e.preventDefault()
        soundEngine.playClick()
        setActiveModal(null)
        return
      }
      if (activeModal) return

      if (gamePhase === 'menu') {
        if (isEnterKey && !e.repeat) {
          e.preventDefault()
          handlePlayFromMenu()
        }
        return
      }

      if (gamePhase === 'intro') {
        if ((isJumpKey || isEnterKey || e.key === 'Escape') && !e.repeat) {
          e.preventDefault()
          handleSkipIntro()
        }
        return
      }

      if (gamePhase === 'paused') {
        if (isPauseKey && !e.repeat) {
          e.preventDefault()
          soundEngine.playClick()
          setGamePhase('playing')
        }
        return
      }

      if (gamePhase === 'gameover') {
        if (canQuickRestart && (isEnterKey || isJumpKey) && !e.repeat) {
          e.preventDefault()
          handleReplayRun()
        } else if (e.key === 'Escape' && !e.repeat) {
          e.preventDefault()
          soundEngine.playClick()
          returnToMainMenu()
        }
        return
      }

      if (gamePhase !== 'playing') return

      if (!isUpKey && !isDownKey && !isJumpKey && !isFastFallKey && !isPauseKey) return
      e.preventDefault()
      if (e.repeat) return

      if (isPauseKey) {
        soundEngine.playClick()
        setRunDistance(liveTelemetryRef.current.distance)
        setGamePhase('paused')
      } else if (isJumpKey) {
        triggerSantaJump()
      } else if (isFastFallKey) {
        triggerSantaFastFall()
      } else {
        moveSantaLane(isUpKey ? -1 : 1)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    debugModeOpen,
    activeModal,
    gamePhase,
    canQuickRestart,
    moveSantaLane,
    triggerSantaJump,
    triggerSantaFastFall,
    handlePlayFromMenu,
    handleReplayRun,
    handleSkipIntro,
    returnToMainMenu,
  ])

  // Clear any in-flight touch gesture records whenever gameplay pauses/exits
  useEffect(() => {
    if (!isGamePlaying || activeModal) {
      activeTouchesRef.current.clear()
    }
  }, [isGamePlaying, activeModal])

  // Pro-grade multi-touch arcade controls during active play:
  //   - Swipe UP (`dy <= -24px`) fires INSTANTLY on touchmove -> move up / right-of-travel lane (`-1`)!
  //   - Swipe DOWN (`dy >= +24px`) fires INSTANTLY on touchmove -> move down lane (`+1`)!
  //   - Tap -> Single Jump immediately; 2nd Tap mid-air -> Double Jump (`×2` jump)!
  //   - Ignores taps on Pause, Mute, Modals & Skip buttons!
  const handleTouchStart = useCallback(
    (e) => {
      if (!isGamePlaying || activeModal || e.changedTouches.length === 0) return
      const now = performance.now()
      const map = activeTouchesRef.current
      for (let i = 0; i < e.changedTouches.length; i += 1) {
        const t = e.changedTouches[i]
        if (isInteractiveTouchTarget(t.target)) continue
        map.set(t.identifier, {
          startX: t.clientX,
          startY: t.clientY,
          startTime: now,
          swiped: false,
          maxMove: 0,
        })
      }
    },
    [isGamePlaying, activeModal],
  )

  const handleTouchMove = useCallback(
    (e) => {
      if (!isGamePlaying || activeModal || e.changedTouches.length === 0) return
      const map = activeTouchesRef.current
      for (let i = 0; i < e.changedTouches.length; i += 1) {
        const t = e.changedTouches[i]
        const rec = map.get(t.identifier)
        if (!rec || rec.swiped) continue
        const dx = t.clientX - rec.startX
        const dy = t.clientY - rec.startY
        const absX = Math.abs(dx)
        const absY = Math.abs(dy)
        const dist = Math.hypot(dx, dy)
        if (dist > rec.maxMove) rec.maxMove = dist
        if (absY >= SWIPE_THRESHOLD_PX && absY >= absX * 0.72) {
          rec.swiped = true
          moveSantaLane(dy < 0 ? -1 : 1)
        }
      }
    },
    [isGamePlaying, activeModal, moveSantaLane],
  )

  const handleTouchEnd = useCallback(
    (e) => {
      if (e.changedTouches.length === 0) return
      const now = performance.now()
      const map = activeTouchesRef.current
      for (let i = 0; i < e.changedTouches.length; i += 1) {
        const t = e.changedTouches[i]
        const rec = map.get(t.identifier)
        map.delete(t.identifier)
        if (!rec || rec.swiped || !isGamePlaying || activeModal) continue

        const dx = t.clientX - rec.startX
        const dy = t.clientY - rec.startY
        const absX = Math.abs(dx)
        const absY = Math.abs(dy)
        const dist = Math.hypot(dx, dy)
        const elapsed = now - rec.startTime

        if (absY >= SWIPE_THRESHOLD_PX && absY >= absX * 0.72) {
          // Ultra-fast 1-frame flick fallback
          moveSantaLane(dy < 0 ? -1 : 1)
        } else if (rec.maxMove < TAP_MAX_TRAVEL_PX && dist < TAP_MAX_TRAVEL_PX && elapsed < TAP_MAX_DURATION_MS) {
          triggerSantaJump()
        }
      }
    },
    [isGamePlaying, activeModal, moveSantaLane, triggerSantaJump],
  )

  const handleTouchCancel = useCallback((e) => {
    const map = activeTouchesRef.current
    for (let i = 0; i < e.changedTouches.length; i += 1) {
      map.delete(e.changedTouches[i].identifier)
    }
  }, [])

  const handleCameraUiChange = useCallback((patch) => {
    setCameraState((prev) => {
      const next = {
        ...prev,
        ...patch,
        target: patch.target ? [...patch.target] : prev.target,
        uiRevision: prev.uiRevision + 1,
      }
      next.position = sphericalToPosition(next)
      return next
    })
  }, [])

  const handleCameraOrbitSync = useCallback((posArr, targetArr, fovVal) => {
    setCameraState((prev) => {
      const sph = positionToSpherical(posArr, targetArr)
      return {
        ...prev,
        distance: sph.distance,
        yaw: sph.yaw,
        pitch: sph.pitch,
        fov: Math.round(fovVal),
        target: targetArr.map((v) => Number(v.toFixed(2))),
        position: posArr.map((v) => Number(v.toFixed(2))),
      }
    })
  }, [])

  const handleActiveBiomeChange = useCallback((biomeId) => {
    setActiveBiome(biomeId)
    if (biomeId !== 'crossing' && biomeId !== 'canal') {
      lastMainBiomeRef.current = biomeId
    }
  }, [])

  const handleSelectBiome = useCallback((biomeId) => {
    setActiveBiome(biomeId)
    if (biomeId !== 'crossing' && biomeId !== 'canal') {
      lastMainBiomeRef.current = biomeId
    }
    setBiomeCommand((prev) => ({
      type: 'immediate',
      biome: biomeId,
      seq: prev.seq + 1,
    }))
  }, [])

  const handleStreamNextBiome = useCallback(() => {
    setBiomeCommand((prev) => {
      const baseBiome =
        activeBiome === 'crossing' || activeBiome === 'canal'
          ? lastMainBiomeRef.current
          : activeBiome
      const nextId = pickRandomNextBiome(baseBiome)
      return {
        type: 'stream',
        biome: nextId,
        forceClosedCrossing: false,
        seq: prev.seq + 1,
      }
    })
  }, [activeBiome])

  const handleStreamClosedTrain = useCallback(() => {
    setBiomeCommand((prev) => {
      const baseBiome =
        activeBiome === 'crossing' || activeBiome === 'canal'
          ? lastMainBiomeRef.current
          : activeBiome
      const nextId = pickRandomNextBiome(baseBiome)
      return {
        type: 'stream',
        biome: nextId,
        forceClosedCrossing: true,
        seq: prev.seq + 1,
      }
    })
  }, [activeBiome])

  const handleStreamCanal = useCallback(() => {
    setBiomeCommand((prev) => ({
      type: 'streamCanal',
      biome: 'canal',
      seq: prev.seq + 1,
    }))
  }, [])

  const handleCameraReset = useCallback(() => {
    updateSettings({ laneCameraEnabled: true })
    setCameraState((prev) => ({
      ...prev,
      resetRevision: (prev.resetRevision || 0) + 1,
    }))
  }, [updateSettings])

  const handleLightChange = useCallback((patch) => {
    setDevLightState((prev) => ({
      ...prev,
      ...patch,
      pos: patch.pos ? [...patch.pos] : prev.pos,
    }))
  }, [])

  const handleLightReset = useCallback(() => {
    setDevLightState(createDefaultLightState())
  }, [])

  // When user picks a new Starting Biome in Options while on Main Menu, live-preview it behind the menu!
  const handleOptionsUpdate = useCallback(
    (patch) => {
      updateSettings(patch)
      if (patch.startingBiome && gamePhase === 'menu' && !debugModeOpen) {
        handleSelectBiome(patch.startingBiome)
      }
    },
    [updateSettings, gamePhase, debugModeOpen, handleSelectBiome],
  )

  const handleSceneReady = useCallback(() => {
    setSceneReady(true)
  }, [])

  // Initial Canvas camera matches active viewport (Desktop vs Mobile Portrait/Landscape) on Frame 0!
  // Tight far clip (92m vs fogFar=70m & AuroraSky=66m) lets GPU hardware-cull distant hidden geometry!
  const [initialCanvasCam] = useState(() => {
    const farClip = settings.lowEndMode ? 76 : 92
    return (settings.startingBiome || 'city') === 'city'
      ? { position: [...viewportProfile.menuPos], fov: viewportProfile.menuFov, near: 0.1, far: farClip }
      : { position: [...viewportProfile.playPos], fov: viewportProfile.playFov, near: 0.1, far: farClip }
  })

  // Stable WebGL context flags tailored once at boot:
  // `antialias: false` avoids allocating a redundant second full-res MSAA backbuffer because
  // `<EffectComposer>` performs its own offscreen MSAA resolve (`bloomMsaa`) on Medium/High/Ultra!
  const [canvasGlConfig] = useState(() => ({
    antialias: false,
    stencil: false,
    depth: true,
    powerPreference: INITIAL_HARDWARE.hardwareTier === 'low' ? 'default' : 'high-performance',
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1.0,
  }))

  const isMuted = settings.audioEnabled === false

  return (
    <main
      className={`app${viewportProfile.isPortrait ? ' app-portrait' : ''}${viewportProfile.isCompactLandscape ? ' app-compact-landscape' : ''}${isTouchUi ? ' app-touch' : ''}`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
    >
      <Canvas
        shadows={false}
        dpr={canvasDpr}
        camera={initialCanvasCam}
        gl={canvasGlConfig}
      >
        <ModelShowcaseScene
          mode={effectiveMode}
          introMode={introSceneMode}
          onIntroComplete={handleIntroComplete}
          onSceneReady={handleSceneReady}
          sceneReady={sceneReady}
          playing={effectivePlaying}
          resetSeq={runId}
          santaInvincible={isMenuAttract || isIntroCutscene}
          allowGiftPickup={debugModeOpen || gamePhase === 'playing'}
          trackDistance={debugModeOpen ? mode === 'chase' : gamePhase === 'playing'}
          liveTelemetryRef={liveTelemetryRef}
          distanceSpanRef={distanceSpanRef}
          snowCount={snowCount}
          bloomMsaa={settings.bloomMsaa}
          lowEndMode={lowEndMode}
          targetDpr={effectiveTargetDpr}
          viewportProfile={viewportProfile}
          timeScale={effectiveTimeScale}
          cartSpeed={effectiveCartSpeed}
          santaDistance={santaDistance}
          cartZ={DEFAULT_CART_Z}
          fallingGifts={debugModeOpen ? fallingGifts : true}
          obstaclesEnabled={effectiveObstacles}
          showBuildings={debugModeOpen ? settings.showBuildings : true}
          showTrafficLights={debugModeOpen ? settings.showTrafficLights : true}
          bloomEnabled={effectiveBloomEnabled}
          autoCycleBiomes={effectiveAutoCycle}
          biomeCommand={biomeCommand}
          onActiveBiomeChange={handleActiveBiomeChange}
          cartLaneState={cartLaneState}
          santaLaneState={santaLaneState}
          santaJumpSeq={santaJumpSeq}
          santaFastFallSeq={santaFastFallSeq}
          santaHitSeq={santaStats.hitSeq}
          onCartAutoLaneChange={handleCartAutoLaneChange}
          onSantaJumpCountChange={setSantaJumpCount}
          onSantaOnBoatChange={setSantaOnBoat}
          onTrainWarningChange={setTrainWarning}
          onRiverWarningChange={setRiverWarning}
          onLaneThreatsChange={setLaneThreats}
          onGiftCollected={handleGiftCollected}
          onGiftMissed={handleGiftMissed}
          onSantaHit={handleSantaHit}
          onSantaDodged={handleSantaDodged}
          onCartCollisionDetected={handleCartCollisionDetected}
          debugMode={debugModeOpen}
          debugWireframe={debugWireframe}
          debugStatsRef={debugStatsRef}
          cameraState={cameraState}
          syncCameraUi={debugModeOpen && cameraPanelOpen}
          laneCameraEnabled={settings.laneCameraEnabled}
          lightState={effectiveLightState}
          onCameraOrbitSync={handleCameraOrbitSync}
        />
      </Canvas>

      {/* lil-gui Debug Inspector (non-fatal Santa hits: blinks & keeps running!) */}
      {debugModeOpen && (
        <>
          <DebugGui
            mode={mode}
            onModeChange={setMode}
            playing={debugPlaying}
            onSetPlaying={setDebugPlaying}
            timeScale={debugTimeScale}
            onTimeScaleChange={setDebugTimeScale}
            cartSpeed={debugCartSpeed}
            onCartSpeedChange={setDebugCartSpeed}
            autoSpeedRamp={debugAutoSpeedRamp}
            onToggleAutoSpeedRamp={setDebugAutoSpeedRamp}
            difficulty={settings.difficulty}
            onDifficultyChange={(difficulty) => updateSettings({ difficulty })}
            santaDistance={santaDistance}
            cartZ={DEFAULT_CART_Z}
            onSantaDistanceChange={setSantaDistance}
            fallingGifts={fallingGifts}
            onSetFallingGifts={setFallingGifts}
            obstaclesEnabled={debugObstacles}
            onSetObstacles={setDebugObstacles}
            showBuildings={settings.showBuildings}
            onSetBuildings={(showBuildings) => updateSettings({ showBuildings })}
            showTrafficLights={settings.showTrafficLights}
            onSetTrafficLights={(showTrafficLights) => updateSettings({ showTrafficLights })}
            showLaneAlerts={settings.showLaneAlerts}
            onSetLaneAlerts={(showLaneAlerts) => updateSettings({ showLaneAlerts })}
            showFps={settings.showFps}
            onSetShowFps={(showFps) => updateSettings({ showFps })}
            bloomEnabled={settings.bloomEnabled}
            onSetBloom={(bloomEnabled) => updateSettings({ bloomEnabled })}
            lowEndMode={lowEndMode}
            onSetLowEndMode={(nextLow) => updateSettings({ lowEndMode: nextLow })}
            snowDensity={settings.snowDensity}
            onSnowDensityChange={(snowDensity) => updateSettings({ snowDensity })}
            isMuted={isMuted}
            onToggleMute={handleToggleMute}
            activeBiome={activeBiome}
            autoCycleBiomes={settings.autoCycleBiomes}
            onSetAutoCycleBiomes={(autoCycleBiomes) => updateSettings({ autoCycleBiomes })}
            onSelectBiome={handleSelectBiome}
            onStreamNextBiome={handleStreamNextBiome}
            onStreamClosedTrain={handleStreamClosedTrain}
            onStreamCanal={handleStreamCanal}
            santaLaneIndex={santaLaneState.index}
            cartLaneIndex={cartLaneState.index}
            santaJumpCount={santaJumpCount}
            santaOnBoat={santaOnBoat}
            trainWarning={trainWarning}
            riverWarning={riverWarning}
            santaStats={santaStats}
            onMoveSantaLaneUp={() => moveSantaLane(-1)}
            onMoveSantaLaneDown={() => moveSantaLane(1)}
            onSantaJump={triggerSantaJump}
            onSantaFastFall={triggerSantaFastFall}
            onSimulateSantaHit={() => handleSantaHit({ type: 'debug', label: 'Debug Hit Test' })}
            onResetDebugRun={handleResetDebugRun}
            onResetDebugCounters={handleResetDebugCounters}
            cameraState={cameraState}
            onCameraFolderToggle={setCameraPanelOpen}
            laneCameraEnabled={settings.laneCameraEnabled}
            onSetLaneCamera={(laneCameraEnabled) => updateSettings({ laneCameraEnabled })}
            onCameraChange={handleCameraUiChange}
            onCameraReset={handleCameraReset}
            lightState={devLightState}
            onLightChange={handleLightChange}
            onLightReset={handleLightReset}
            wireframe={debugWireframe}
            onSetWireframe={setDebugWireframe}
            liveTelemetryRef={liveTelemetryRef}
            debugStatsRef={debugStatsRef}
            onExitDebug={returnToMainMenu}
          />
          <button
            type="button"
            className="toon-btn toon-btn-red toon-btn-sm debug-exit-btn"
            onClick={() => {
              soundEngine.playClick()
              returnToMainMenu()
            }}
          >
            ← Back to Menu
          </button>
        </>
      )}

      {/* Live Cel-Shaded Gameplay HUD (during active play, crash beat, or Debug Mode chase preview) */}
      {(debugModeOpen || gamePhase === 'playing' || gamePhase === 'crashing') && (
        <ScoreHUD
          score={giftScore.count}
          scoreSeq={giftScore.seq}
          distance={runDistance}
          distanceSpanRef={distanceSpanRef}
          combo={giftScore.combo}
          bestScore={records.bestScore}
          activeBiome={activeBiome}
          mode={effectiveMode}
          isGameMode={!debugModeOpen}
          obstaclesEnabled={effectiveObstacles}
          showLaneAlerts={settings.showLaneAlerts}
          showControlHints={settings.showControlHints}
          showFps={settings.showFps}
          isTouchUi={isTouchUi}
          isMuted={isMuted}
          laneThreats={laneThreats}
          trainWarning={trainWarning}
          riverWarning={riverWarning}
          santaOnBoat={santaOnBoat}
          hitFlash={santaStats.hitFlash}
          onPause={() => {
            setRunDistance(liveTelemetryRef.current.distance)
            setGamePhase('paused')
          }}
          onToggleMute={handleToggleMute}
        />
      )}

      {/* Comic Cel-Shaded Impact Burst right when Santa collides before Game Over modal pops in */}
      {isCrashing && (
        <div className="impact-burst-overlay" role="status" aria-live="assertive">
          <div className="impact-comic-word">{getImpactWord(crashReason)}</div>
        </div>
      )}

      {/* Opening Heist Cutscene Skip Pill */}
      {isIntroCutscene && (
        <div className="intro-skip-bar">
          <button
            type="button"
            className="toon-btn toon-btn-navy toon-btn-sm intro-skip-pill"
            onClick={handleSkipIntro}
          >
            <span>SKIP INTRO</span>
            <span className="intro-skip-key">{isTouchUi ? 'TAP' : 'SPACE'}</span>
            <span>▸</span>
          </button>
        </div>
      )}

      {/* Main Title Menu on Site Start (reveals cleanly once 3D Yuki Cafe scene is 100% loaded & warmed!) */}
      {sceneReady && !debugModeOpen && gamePhase === 'menu' && !activeModal && (
        <MainMenu
          settings={settings}
          records={records}
          isTouchUi={isTouchUi}
          onPlay={handlePlayFromMenu}
          onOpenHowToPlay={() => setActiveModal('howtoplay')}
          onOpenOptions={() => setActiveModal('options')}
          onOpenDebug={openDebugMode}
          onToggleMute={handleToggleMute}
        />
      )}

      {/* Pause Menu */}
      {!debugModeOpen && gamePhase === 'paused' && !activeModal && (
        <PauseModal
          score={giftScore.count}
          distance={runDistance}
          dodged={santaStats.dodged}
          biomeLabel={BIOME_LABELS[activeBiome] || 'Winter Road'}
          onResume={() => setGamePhase('playing')}
          onRestart={handleReplayRun}
          onOpenHowToPlay={() => setActiveModal('howtoplay')}
          onOpenOptions={() => setActiveModal('options')}
          onQuitToMenu={returnToMainMenu}
        />
      )}

      {/* Game Over Summary Screen */}
      {!debugModeOpen && gamePhase === 'gameover' && !activeModal && (
        <GameOverModal
          crashReason={crashReason}
          score={giftScore.count}
          distance={runDistance}
          dodged={santaStats.dodged}
          maxCombo={giftScore.maxCombo}
          records={records}
          isNewBestScore={runResultFlags.isNewBestScore}
          isNewBestDistance={runResultFlags.isNewBestDistance}
          canQuickRestart={canQuickRestart}
          isTouchUi={isTouchUi}
          onPlayAgain={handleReplayRun}
          onOpenOptions={() => setActiveModal('options')}
          onMainMenu={returnToMainMenu}
        />
      )}

      {/* Shared Modals: How to Play & Options (accessible from Main Menu, Pause & Game Over!) */}
      {!debugModeOpen && activeModal === 'howtoplay' && (
        <HowToPlayModal
          isTouchUi={isTouchUi}
          onClose={() => setActiveModal(null)}
          onPlayNow={gamePhase === 'menu' ? handlePlayFromMenu : null}
        />
      )}

      {!debugModeOpen && activeModal === 'options' && (
        <OptionsModal
          settings={settings}
          onUpdateSettings={handleOptionsUpdate}
          onApplyGraphicsPreset={applyGraphicsPreset}
          onResetSettings={resetSettings}
          onClose={() => setActiveModal(null)}
        />
      )}

      {sceneReady && (
        <div className="global-top-right-bar">
          <AudioMuteCard
            isMuted={isMuted}
            audioUnlocked={audioUnlocked}
            onClick={handleGlobalAudioClick}
          />
          <FpsCounter visible={settings.showFps} />
        </div>
      )}

      {/* Festive Cel-Shaded Boot Curtain — fades away smoothly once all hero GLBs & shaders are warmed! */}
      <div
        className={`boot-loading-curtain${sceneReady ? ' boot-loading-curtain-hidden' : ''}`}
        aria-hidden={sceneReady}
      >
        <div className="boot-loading-card">
          <div className="boot-loading-spinner" />
          <div className="boot-loading-title">REINDEER RUSH</div>
          <div className="boot-loading-sub">Brewing hot coffee at Yuki Café…</div>
        </div>
      </div>
    </main>
  )
}

export default App
