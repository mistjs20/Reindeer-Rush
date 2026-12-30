import { useEffect, useRef } from 'react'
import GUI from 'lil-gui'
import { BIOMES } from '../../config/environments/biomes'
import { soundEngine } from '../../utils/soundEngine'

const SCENE_VIEW_OPTIONS = {
  'Chase (Mounted)': 'chase',
  'All 3 Separate': 'separated',
  Santa: 'santa',
  Grinch: 'grinch',
  'Reindeer + Cart': 'sleigh',
}

const BIOME_DROPDOWN_OPTIONS = Object.fromEntries(BIOMES.map((b) => [b.label, b.id]))

const SNOW_DENSITY_OPTIONS = {
  Off: 'off',
  Low: 'low',
  Medium: 'medium',
  High: 'high',
}

const DIFFICULTY_OPTIONS = {
  'Chill (5.6 → 9.8 m/s)': 'chill',
  'Classic (6.6 → 12.6 m/s)': 'classic',
  'Turbo (8.2 → 15.0 m/s)': 'turbo',
}

const LIGHT_PRESETS = {
  Default: {
    worldLight: 1.0,
    skyDarkness: 1.0,
    ambientIntensity: 0.88,
    fogNear: 24,
    fogFar: 68,
    intensity: 1.2,
    emissiveScale: 1.0,
    lampCones: 1.0,
    roadPools: 1.0,
    carBeams: 1.0,
    trainGlow: 1.0,
    localBounce: 1.0,
    bloomIntensity: 0.62,
    bloomRadius: 0.72,
    bloomThreshold: 1.0,
    bloomSmoothing: 0.22,
  },
  'Deep Night': {
    worldLight: 0.46,
    skyDarkness: 0.35,
    ambientIntensity: 0.52,
    fogNear: 22,
    fogFar: 66,
    intensity: 0.95,
    emissiveScale: 1.38,
    lampCones: 1.35,
    roadPools: 1.4,
    carBeams: 1.35,
    trainGlow: 1.35,
    localBounce: 1.55,
    bloomIntensity: 0.92,
    bloomRadius: 0.78,
    bloomThreshold: 0.95,
    bloomSmoothing: 0.26,
  },
  Cinematic: {
    worldLight: 0.64,
    skyDarkness: 0.58,
    ambientIntensity: 0.68,
    fogNear: 24,
    fogFar: 70,
    intensity: 1.1,
    emissiveScale: 1.24,
    lampCones: 1.45,
    roadPools: 1.25,
    carBeams: 1.25,
    trainGlow: 1.25,
    localBounce: 1.3,
    bloomIntensity: 0.82,
    bloomRadius: 0.76,
    bloomThreshold: 0.98,
    bloomSmoothing: 0.24,
  },
  'Neon Glow': {
    worldLight: 0.38,
    skyDarkness: 0.24,
    ambientIntensity: 0.44,
    fogNear: 20,
    fogFar: 64,
    intensity: 0.88,
    emissiveScale: 1.65,
    lampCones: 1.55,
    roadPools: 1.65,
    carBeams: 1.55,
    trainGlow: 1.5,
    localBounce: 1.75,
    bloomIntensity: 1.18,
    bloomRadius: 0.82,
    bloomThreshold: 0.88,
    bloomSmoothing: 0.3,
  },
}

const LANE_NAMES = {
  [-1]: 'Top (-1)',
  0: 'Center (0)',
  1: 'Bottom (+1)',
}

function flashButtonName(ctrl, tempLabel, originalLabel) {
  ctrl.name(tempLabel)
  window.setTimeout(() => {
    try {
      ctrl.name(originalLabel)
    } catch {
      // Ignore if GUI was destroyed before timeout elapsed
    }
  }, 1300)
}

function formatLightSummary(lightState, bloomEnabled) {
  if (!lightState) return ''
  return [
    `worldLight: ${(lightState.worldLight ?? 1).toFixed(2)}`,
    `skyDark: ${(lightState.skyDarkness ?? 1).toFixed(2)}`,
    `ambient: ${(lightState.ambientIntensity ?? 0.88).toFixed(2)}`,
    `fog: [${lightState.fogNear ?? 24}, ${lightState.fogFar ?? 68}]`,
    `emissive: ${(lightState.emissiveScale ?? 1).toFixed(2)}`,
    `cones: ${(lightState.lampCones ?? 1).toFixed(2)}`,
    `pools: ${(lightState.roadPools ?? 1).toFixed(2)}`,
    `carBeams: ${(lightState.carBeams ?? 1).toFixed(2)}`,
    `trainGlow: ${(lightState.trainGlow ?? 1).toFixed(2)}`,
    `bounce: ${(lightState.localBounce ?? 1).toFixed(2)}`,
    `bloom: ${bloomEnabled ? 'ON' : 'OFF'} (int ${(lightState.bloomIntensity ?? 0.62).toFixed(2)}, rad ${(lightState.bloomRadius ?? 0.72).toFixed(2)}, thr ${(lightState.bloomThreshold ?? 1.0).toFixed(2)}, sm ${(lightState.bloomSmoothing ?? 0.22).toFixed(2)})`,
    `keyPos: [${lightState.pos.map((v) => v.toFixed(2)).join(', ')}]`,
    `keyPower: ${lightState.intensity.toFixed(2)}`,
    `sunShadow: ${lightState.sunShadow}`,
    `antlerShadow: ${lightState.antlerShadow}`,
  ].join(' | ')
}

/**
 * Full-featured `lil-gui` Debug Mode inspector mounted cleanly in the top-left corner.
 * Replaces the legacy custom HTML overlay with collapsible folders for playback, telemetry,
 * Santa & Sleigh sandbox actions, biome/hazard streaming, scene visibility, camera rig,
 * lighting/atmosphere studio, and WebGL renderer diagnostics.
 */
export function DebugGui({
  mode,
  onModeChange,
  playing,
  onSetPlaying,
  timeScale,
  onTimeScaleChange,
  cartSpeed,
  onCartSpeedChange,
  autoSpeedRamp = false,
  onToggleAutoSpeedRamp,
  difficulty = 'classic',
  onDifficultyChange,
  santaDistance = 5.5,
  cartZ = 0.6,
  onSantaDistanceChange,
  fallingGifts,
  onSetFallingGifts,
  obstaclesEnabled = true,
  onSetObstacles,
  showBuildings,
  onSetBuildings,
  showTrafficLights,
  onSetTrafficLights,
  showLaneAlerts = true,
  onSetLaneAlerts,
  showFps = true,
  onSetShowFps,
  bloomEnabled = true,
  onSetBloom,
  lowEndMode = false,
  onSetLowEndMode,
  snowDensity = 'medium',
  onSnowDensityChange,
  isMuted = false,
  onToggleMute,
  activeBiome = 'city',
  autoCycleBiomes = true,
  onSetAutoCycleBiomes,
  onSelectBiome,
  onStreamNextBiome,
  onStreamClosedTrain,
  onStreamCanal,
  santaLaneIndex = 0,
  cartLaneIndex = 0,
  santaJumpCount = 0,
  santaOnBoat = false,
  trainWarning = false,
  riverWarning = false,
  santaStats = null,
  onMoveSantaLaneUp,
  onMoveSantaLaneDown,
  onSantaJump,
  onSantaFastFall,
  onSimulateSantaHit,
  onResetDebugRun,
  onResetDebugCounters,
  cameraState,
  onCameraFolderToggle,
  laneCameraEnabled = true,
  onSetLaneCamera,
  onCameraChange,
  onCameraReset,
  lightState,
  onLightChange,
  onLightReset,
  wireframe = false,
  onSetWireframe,
  liveTelemetryRef = null,
  debugStatsRef = null,
  onExitDebug,
}) {
  const hostRef = useRef(null)
  const syncingRef = useRef(false)
  const guiRef = useRef(null)
  const stateRef = useRef(null)
  const ctrlsRef = useRef({})
  const propsRef = useRef(null)

  useEffect(() => {
    propsRef.current = {
      mode,
      onModeChange,
      playing,
      onSetPlaying,
      timeScale,
      onTimeScaleChange,
      cartSpeed,
      onCartSpeedChange,
      autoSpeedRamp,
      onToggleAutoSpeedRamp,
      difficulty,
      onDifficultyChange,
      santaDistance,
      cartZ,
      onSantaDistanceChange,
      fallingGifts,
      onSetFallingGifts,
      obstaclesEnabled,
      onSetObstacles,
      showBuildings,
      onSetBuildings,
      showTrafficLights,
      onSetTrafficLights,
      showLaneAlerts,
      onSetLaneAlerts,
      showFps,
      onSetShowFps,
      bloomEnabled,
      onSetBloom,
      lowEndMode,
      onSetLowEndMode,
      snowDensity,
      onSnowDensityChange,
      isMuted,
      onToggleMute,
      activeBiome,
      autoCycleBiomes,
      onSetAutoCycleBiomes,
      onSelectBiome,
      onStreamNextBiome,
      onStreamClosedTrain,
      onStreamCanal,
      santaLaneIndex,
      cartLaneIndex,
      santaJumpCount,
      santaOnBoat,
      trainWarning,
      riverWarning,
      santaStats,
      onMoveSantaLaneUp,
      onMoveSantaLaneDown,
      onSantaJump,
      onSantaFastFall,
      onSimulateSantaHit,
      onResetDebugRun,
      onResetDebugCounters,
      cameraState,
      onCameraFolderToggle,
      laneCameraEnabled,
      onSetLaneCamera,
      onCameraChange,
      onCameraReset,
      lightState,
      onLightChange,
      onLightReset,
      wireframe,
      onSetWireframe,
      liveTelemetryRef,
      debugStatsRef,
      onExitDebug,
    }
  })

  // Construct the lil-gui instance once on mount and tear down cleanly on unmount
  useEffect(() => {
    const container = hostRef.current
    if (!container) return undefined

    const gui = new GUI({
      container,
      title: 'Debug Inspector (H)',
      width: 286,
    })
    guiRef.current = gui

    const p0 = propsRef.current || {
      mode,
      playing,
      timeScale,
      cartSpeed,
      autoSpeedRamp,
      difficulty,
      santaDistance,
      cartZ,
      fallingGifts,
      obstaclesEnabled,
      showBuildings,
      showTrafficLights,
      showLaneAlerts,
      showFps,
      bloomEnabled,
      lowEndMode,
      snowDensity,
      isMuted,
      activeBiome,
      autoCycleBiomes,
      santaLaneIndex,
      cartLaneIndex,
      santaJumpCount,
      santaOnBoat,
      trainWarning,
      riverWarning,
      santaStats,
      cameraState,
      laneCameraEnabled,
      lightState,
      wireframe,
    }

    const st = {
      // Top-level playback & sandbox
      playing: Boolean(p0.playing),
      mode: p0.mode || 'chase',
      timeScale: p0.timeScale ?? 1.0,
      cartSpeed: p0.cartSpeed ?? 6.0,
      autoSpeedRamp: Boolean(p0.autoSpeedRamp),
      difficulty: p0.difficulty || 'classic',

      // Live telemetry monitors (read-only)
      telBiome: p0.activeBiome || 'city',
      telSpeed: `${(p0.cartSpeed ?? 6.0).toFixed(2)} m/s`,
      telDistance: '0 m',
      telSantaLane: LANE_NAMES[p0.santaLaneIndex ?? 0] || 'Center (0)',
      telCartLane: LANE_NAMES[p0.cartLaneIndex ?? 0] || 'Center (0)',
      telSantaState: 'Running',
      telDodgedHits: `${p0.santaStats?.dodged ?? 0} / ${p0.santaStats?.hits ?? 0}`,
      telCartCollisions: 0,
      telHazard: 'Clear',

      // Santa & Sleigh sandbox
      santaDistance: p0.santaDistance ?? 5.5,
      copyDistance: () => {},
      santaUp: () => propsRef.current?.onMoveSantaLaneUp?.(),
      santaDown: () => propsRef.current?.onMoveSantaLaneDown?.(),
      santaJump: () => propsRef.current?.onSantaJump?.(),
      santaFastFall: () => propsRef.current?.onSantaFastFall?.(),
      simulateHit: () => propsRef.current?.onSimulateSantaHit?.(),
      resetRun: () => propsRef.current?.onResetDebugRun?.(),
      resetCounters: () => propsRef.current?.onResetDebugCounters?.(),

      // Biomes & set-pieces
      biome: p0.activeBiome || 'city',
      autoCycleBiomes: Boolean(p0.autoCycleBiomes),
      streamNext: () => propsRef.current?.onStreamNextBiome?.(),
      streamTrain: () => propsRef.current?.onStreamClosedTrain?.(),
      streamCanal: () => propsRef.current?.onStreamCanal?.(),

      // Scene & gameplay toggles
      obstacles: Boolean(p0.obstaclesEnabled),
      fallingGifts: Boolean(p0.fallingGifts),
      showBuildings: Boolean(p0.showBuildings),
      showTrafficLights: Boolean(p0.showTrafficLights),
      showLaneAlerts: Boolean(p0.showLaneAlerts),
      showFps: Boolean(p0.showFps),
      bloomEnabled: Boolean(p0.bloomEnabled),
      lowEndMode: Boolean(p0.lowEndMode),
      snowDensity: p0.snowDensity || 'medium',
      muted: Boolean(p0.isMuted),

      // Camera controls
      laneCameraEnabled: Boolean(p0.laneCameraEnabled),
      camDist: p0.cameraState?.distance ?? 8.5,
      camYaw: p0.cameraState?.yaw ?? 49,
      camPitch: p0.cameraState?.pitch ?? 10,
      camFov: p0.cameraState?.fov ?? 50,
      camPanX: p0.cameraState?.target?.[0] ?? -0.5,
      camPanY: p0.cameraState?.target?.[1] ?? 1.0,
      camPanZ: p0.cameraState?.target?.[2] ?? -0.1,
      copyCamera: () => {},
      resetCamera: () => propsRef.current?.onCameraReset?.(),

      // Lighting & Atmosphere
      lightPreset: 'Default',
      worldLight: p0.lightState?.worldLight ?? 1.0,
      skyDarkness: p0.lightState?.skyDarkness ?? 1.0,
      ambientIntensity: p0.lightState?.ambientIntensity ?? 0.88,
      fogNear: p0.lightState?.fogNear ?? 24,
      fogFar: p0.lightState?.fogFar ?? 68,
      emissiveScale: p0.lightState?.emissiveScale ?? 1.0,
      lampCones: p0.lightState?.lampCones ?? 1.0,
      roadPools: p0.lightState?.roadPools ?? 1.0,
      carBeams: p0.lightState?.carBeams ?? 1.0,
      trainGlow: p0.lightState?.trainGlow ?? 1.0,
      localBounce: p0.lightState?.localBounce ?? 1.0,
      bloomIntensity: p0.lightState?.bloomIntensity ?? 0.62,
      bloomRadius: p0.lightState?.bloomRadius ?? 0.72,
      bloomThreshold: p0.lightState?.bloomThreshold ?? 1.0,
      bloomSmoothing: p0.lightState?.bloomSmoothing ?? 0.22,
      sunShadow: Boolean(p0.lightState?.sunShadow),
      antlerShadow: Boolean(p0.lightState?.antlerShadow),
      keyPower: p0.lightState?.intensity ?? 1.2,
      keyX: p0.lightState?.pos?.[0] ?? -14,
      keyY: p0.lightState?.pos?.[1] ?? 8.25,
      keyZ: p0.lightState?.pos?.[2] ?? 20,
      copyLight: () => {},
      resetLight: () => {
        st.lightPreset = 'Default'
        ctrls.lightPreset?.updateDisplay()
        propsRef.current?.onLightReset?.()
      },

      // Renderer & Diagnostics
      wireframe: Boolean(p0.wireframe),
      drawCalls: 0,
      triangles: '0',
      geometries: 0,
      textures: 0,
      logSnapshot: () => {
        const cur = propsRef.current
        const tel = cur?.liveTelemetryRef?.current
        const dStats = cur?.debugStatsRef?.current
        // Intentional debug-only telemetry dump triggered explicitly by the developer
        console.log('[Reindeer Rush Debug Snapshot]', {
          mode: cur?.mode,
          biome: cur?.activeBiome,
          speed: tel?.cartSpeed,
          distance: tel?.distance,
          santaLane: cur?.santaLaneIndex,
          cartLane: cur?.cartLaneIndex,
          santaStats: cur?.santaStats,
          cartCollisions: dStats?.cartCollisions ?? 0,
          camera: cur?.cameraState,
          lighting: cur?.lightState,
          renderer: {
            calls: dStats?.calls ?? 0,
            triangles: dStats?.triangles ?? 0,
            geometries: dStats?.geometries ?? 0,
            textures: dStats?.textures ?? 0,
          },
          audio: soundEngine.getDebugStatus(),
        })
      },
      exitDebug: () => {
        soundEngine.playClick()
        propsRef.current?.onExitDebug?.()
      },
    }
    stateRef.current = st

    const ctrls = {}
    ctrlsRef.current = ctrls

    const guard = (fn) => (val) => {
      if (syncingRef.current) return
      fn(val)
    }

    // 1. Top-level quick sandbox controls
    ctrls.playing = gui
      .add(st, 'playing')
      .name('Playing (P)')
      .onChange(guard((v) => propsRef.current?.onSetPlaying?.(v)))
    ctrls.mode = gui
      .add(st, 'mode', SCENE_VIEW_OPTIONS)
      .name('Scene View')
      .onChange(guard((v) => propsRef.current?.onModeChange?.(v)))
    ctrls.timeScale = gui
      .add(st, 'timeScale', 0.1, 2.5, 0.05)
      .name('Anim Speed')
      .onChange(guard((v) => propsRef.current?.onTimeScaleChange?.(v)))
    ctrls.cartSpeed = gui
      .add(st, 'cartSpeed', 1.0, 18.0, 0.5)
      .name('Cart Speed (m/s)')
      .onChange(guard((v) => propsRef.current?.onCartSpeedChange?.(v)))
    ctrls.autoSpeedRamp = gui
      .add(st, 'autoSpeedRamp')
      .name('Auto Speed Ramp')
      .onChange(guard((v) => propsRef.current?.onToggleAutoSpeedRamp?.(v)))
    ctrls.difficulty = gui
      .add(st, 'difficulty', DIFFICULTY_OPTIONS)
      .name('Ramp Curve')
      .onChange(guard((v) => propsRef.current?.onDifficultyChange?.(v)))

    // 2. Live Telemetry Folder (open by default for instant debugging)
    const telFolder = gui.addFolder('Live Telemetry')
    ctrls.telBiome = telFolder.add(st, 'telBiome').name('Active Biome').disable()
    ctrls.telSpeed = telFolder.add(st, 'telSpeed').name('Live Speed').disable()
    ctrls.telDistance = telFolder.add(st, 'telDistance').name('Distance').disable()
    ctrls.telSantaLane = telFolder.add(st, 'telSantaLane').name('Santa Lane').disable()
    ctrls.telCartLane = telFolder.add(st, 'telCartLane').name('Cart AI Lane').disable()
    ctrls.telSantaState = telFolder.add(st, 'telSantaState').name('Santa Action').disable()
    ctrls.telDodgedHits = telFolder.add(st, 'telDodgedHits').name('Dodged / Hits').disable()
    ctrls.telCartCollisions = telFolder.add(st, 'telCartCollisions').name('Cart AI Hits').disable()
    ctrls.telHazard = telFolder.add(st, 'telHazard').name('Hazard Alert').disable()
    telFolder.add(st, 'resetCounters').name('Reset Hit/Dodge Counters')

    // 3. Biomes & Set-Pieces Folder
    const biomeFolder = gui.addFolder('Biomes & Set-Pieces')
    ctrls.biome = biomeFolder
      .add(st, 'biome', BIOME_DROPDOWN_OPTIONS)
      .name('Jump to Biome')
      .onChange(guard((v) => propsRef.current?.onSelectBiome?.(v)))
    ctrls.autoCycleBiomes = biomeFolder
      .add(st, 'autoCycleBiomes')
      .name('Auto-Cycle Biomes')
      .onChange(guard((v) => propsRef.current?.onSetAutoCycleBiomes?.(v)))
    biomeFolder.add(st, 'streamNext').name('Stream Next Biome →')
    biomeFolder.add(st, 'streamTrain').name('Stream Closed Train →')
    biomeFolder.add(st, 'streamCanal').name('Stream River Canal →')

    // 4. Santa & Sleigh Sandbox Folder
    const santaFolder = gui.addFolder('Santa & Sleigh Sandbox')
    ctrls.santaDistance = santaFolder
      .add(st, 'santaDistance', 1.8, 10.0, 0.05)
      .name('Santa–Cart Dist')
      .onChange(guard((v) => propsRef.current?.onSantaDistanceChange?.(v)))
    const copyDistCtrl = santaFolder.add(st, 'copyDistance').name('Copy Distance')
    st.copyDistance = () => {
      const cur = propsRef.current
      const d = cur?.santaDistance ?? st.santaDistance
      const cz = cur?.cartZ ?? 0.6
      const sz = Number((cz - d).toFixed(2))
      const summary = `santaDistance: ${d.toFixed(2)} | cartZ: ${cz.toFixed(2)} | santaZ: ${sz.toFixed(2)}`
      navigator.clipboard?.writeText(summary).catch(() => {})
      flashButtonName(copyDistCtrl, 'Copied ✓', 'Copy Distance')
    }
    santaFolder.add(st, 'santaUp').name('Santa ↑ Up Lane')
    santaFolder.add(st, 'santaDown').name('Santa ↓ Down Lane')
    santaFolder.add(st, 'santaJump').name('Santa Jump / ×2')
    santaFolder.add(st, 'santaFastFall').name('Santa Fast-Fall')
    santaFolder.add(st, 'simulateHit').name('Test Santa Hit Blink')
    santaFolder.add(st, 'resetRun').name('Reset Run & Traffic')
    santaFolder.close()

    // 5. Scene & Gameplay Toggles Folder
    const sceneFolder = gui.addFolder('Scene & Gameplay')
    ctrls.obstacles = sceneFolder
      .add(st, 'obstacles')
      .name('Traffic Enabled')
      .onChange(guard((v) => propsRef.current?.onSetObstacles?.(v)))
    ctrls.fallingGifts = sceneFolder
      .add(st, 'fallingGifts')
      .name('Falling Gifts')
      .onChange(guard((v) => propsRef.current?.onSetFallingGifts?.(v)))
    ctrls.showBuildings = sceneFolder
      .add(st, 'showBuildings')
      .name('Buildings')
      .onChange(guard((v) => propsRef.current?.onSetBuildings?.(v)))
    ctrls.showTrafficLights = sceneFolder
      .add(st, 'showTrafficLights')
      .name('Traffic Lights')
      .onChange(guard((v) => propsRef.current?.onSetTrafficLights?.(v)))
    ctrls.showLaneAlerts = sceneFolder
      .add(st, 'showLaneAlerts')
      .name('Lane Alert Badges')
      .onChange(guard((v) => propsRef.current?.onSetLaneAlerts?.(v)))
    ctrls.showFps = sceneFolder
      .add(st, 'showFps')
      .name('FPS Counter')
      .onChange(guard((v) => propsRef.current?.onSetShowFps?.(v)))
    ctrls.bloomEnabled = sceneFolder
      .add(st, 'bloomEnabled')
      .name('Bloom Filter')
      .onChange(guard((v) => propsRef.current?.onSetBloom?.(v)))
    ctrls.lowEndMode = sceneFolder
      .add(st, 'lowEndMode')
      .name('Low-End Mode')
      .onChange(guard((v) => propsRef.current?.onSetLowEndMode?.(v)))
    ctrls.snowDensity = sceneFolder
      .add(st, 'snowDensity', SNOW_DENSITY_OPTIONS)
      .name('Snow Density')
      .onChange(guard((v) => propsRef.current?.onSnowDensityChange?.(v)))
    ctrls.muted = sceneFolder
      .add(st, 'muted')
      .name('Mute Audio')
      .onChange(guard(() => propsRef.current?.onToggleMute?.()))
    sceneFolder.close()

    // 6. Camera Rig Folder
    const camFolder = gui.addFolder('Camera')
    const pushTarget = () => {
      propsRef.current?.onCameraChange?.({ target: [st.camPanX, st.camPanY, st.camPanZ] })
    }
    ctrls.laneCameraEnabled = camFolder
      .add(st, 'laneCameraEnabled')
      .name('Dynamic Lane Cam')
      .onChange(guard((v) => propsRef.current?.onSetLaneCamera?.(v)))
    ctrls.camDist = camFolder
      .add(st, 'camDist', 3.0, 30.0, 0.1)
      .name('Zoom (m)')
      .onChange(guard((distance) => propsRef.current?.onCameraChange?.({ distance })))
    ctrls.camYaw = camFolder
      .add(st, 'camYaw', -180, 180, 1)
      .name('Rotate (°)')
      .onChange(guard((yaw) => propsRef.current?.onCameraChange?.({ yaw })))
    ctrls.camPitch = camFolder
      .add(st, 'camPitch', 3, 78, 1)
      .name('Tilt (°)')
      .onChange(guard((pitch) => propsRef.current?.onCameraChange?.({ pitch })))
    ctrls.camFov = camFolder
      .add(st, 'camFov', 20, 70, 1)
      .name('FOV (°)')
      .onChange(guard((fov) => propsRef.current?.onCameraChange?.({ fov })))
    ctrls.camPanX = camFolder.add(st, 'camPanX', -6.0, 6.0, 0.05).name('Pan X').onChange(guard(pushTarget))
    ctrls.camPanY = camFolder.add(st, 'camPanY', 0.0, 5.0, 0.05).name('Pan Y').onChange(guard(pushTarget))
    ctrls.camPanZ = camFolder.add(st, 'camPanZ', -6.0, 6.0, 0.05).name('Pan Z').onChange(guard(pushTarget))
    const copyCamCtrl = camFolder.add(st, 'copyCamera').name('Copy Camera Pos')
    st.copyCamera = () => {
      const cs = propsRef.current?.cameraState
      if (!cs) return
      const summary = `pos: [${cs.position.map((v) => v.toFixed(2)).join(', ')}] | target: [${cs.target.map((v) => v.toFixed(2)).join(', ')}] | fov: ${cs.fov}`
      navigator.clipboard?.writeText(summary).catch(() => {})
      flashButtonName(copyCamCtrl, 'Copied ✓', 'Copy Camera Pos')
    }
    camFolder.add(st, 'resetCamera').name('Reset Camera')
    camFolder.close()
    camFolder.onOpenClose((folder) => {
      propsRef.current?.onCameraFolderToggle?.(!folder._closed)
    })

    // 7. Lighting & Atmosphere Folder
    const lightFolder = gui.addFolder('Lighting & Atmosphere')
    ctrls.lightPreset = lightFolder
      .add(st, 'lightPreset', Object.keys(LIGHT_PRESETS))
      .name('Preset')
      .onChange(
        guard((presetName) => {
          const patch = LIGHT_PRESETS[presetName]
          if (patch) propsRef.current?.onLightChange?.(patch)
        }),
      )

    const worldSub = lightFolder.addFolder('World & Fog')
    ctrls.worldLight = worldSub
      .add(st, 'worldLight', 0.15, 1.35, 0.02)
      .name('World Light')
      .onChange(guard((worldLight) => propsRef.current?.onLightChange?.({ worldLight })))
    ctrls.skyDarkness = worldSub
      .add(st, 'skyDarkness', 0.05, 1.4, 0.02)
      .name('Sky Darkness')
      .onChange(guard((skyDarkness) => propsRef.current?.onLightChange?.({ skyDarkness })))
    ctrls.ambientIntensity = worldSub
      .add(st, 'ambientIntensity', 0.0, 1.6, 0.02)
      .name('Ambient')
      .onChange(guard((ambientIntensity) => propsRef.current?.onLightChange?.({ ambientIntensity })))
    ctrls.fogNear = worldSub
      .add(st, 'fogNear', 8, 50, 1)
      .name('Fog Near (m)')
      .onChange(guard((fogNear) => propsRef.current?.onLightChange?.({ fogNear })))
    ctrls.fogFar = worldSub
      .add(st, 'fogFar', 38, 110, 1)
      .name('Fog Far (m)')
      .onChange(guard((fogFar) => propsRef.current?.onLightChange?.({ fogFar })))
    worldSub.close()

    const glowSub = lightFolder.addFolder('Glow & Light Sources')
    ctrls.emissiveScale = glowSub
      .add(st, 'emissiveScale', 0.2, 2.5, 0.05)
      .name('Emissives')
      .onChange(guard((emissiveScale) => propsRef.current?.onLightChange?.({ emissiveScale })))
    ctrls.lampCones = glowSub
      .add(st, 'lampCones', 0.0, 2.5, 0.05)
      .name('Lamp Cones')
      .onChange(guard((lampCones) => propsRef.current?.onLightChange?.({ lampCones })))
    ctrls.roadPools = glowSub
      .add(st, 'roadPools', 0.0, 2.5, 0.05)
      .name('Road Pools')
      .onChange(guard((roadPools) => propsRef.current?.onLightChange?.({ roadPools })))
    ctrls.carBeams = glowSub
      .add(st, 'carBeams', 0.0, 2.5, 0.05)
      .name('Car Beams')
      .onChange(guard((carBeams) => propsRef.current?.onLightChange?.({ carBeams })))
    ctrls.trainGlow = glowSub
      .add(st, 'trainGlow', 0.0, 2.5, 0.05)
      .name('Train Glow')
      .onChange(guard((trainGlow) => propsRef.current?.onLightChange?.({ trainGlow })))
    ctrls.localBounce = glowSub
      .add(st, 'localBounce', 0.0, 2.5, 0.05)
      .name('Local Bounce')
      .onChange(guard((localBounce) => propsRef.current?.onLightChange?.({ localBounce })))
    glowSub.close()

    const bloomSub = lightFolder.addFolder('Bloom Post-FX')
    ctrls.bloomIntensity = bloomSub
      .add(st, 'bloomIntensity', 0.0, 2.2, 0.04)
      .name('Intensity')
      .onChange(guard((bloomIntensity) => propsRef.current?.onLightChange?.({ bloomIntensity })))
    ctrls.bloomRadius = bloomSub
      .add(st, 'bloomRadius', 0.2, 1.0, 0.02)
      .name('Radius')
      .onChange(guard((bloomRadius) => propsRef.current?.onLightChange?.({ bloomRadius })))
    ctrls.bloomThreshold = bloomSub
      .add(st, 'bloomThreshold', 0.5, 1.6, 0.02)
      .name('Threshold')
      .onChange(guard((bloomThreshold) => propsRef.current?.onLightChange?.({ bloomThreshold })))
    ctrls.bloomSmoothing = bloomSub
      .add(st, 'bloomSmoothing', 0.0, 0.8, 0.02)
      .name('Smoothing')
      .onChange(guard((bloomSmoothing) => propsRef.current?.onLightChange?.({ bloomSmoothing })))
    bloomSub.close()

    const keySub = lightFolder.addFolder('Key Light & Shadows')
    const pushKeyPos = () => {
      propsRef.current?.onLightChange?.({ pos: [st.keyX, st.keyY, st.keyZ] })
    }
    ctrls.sunShadow = keySub
      .add(st, 'sunShadow')
      .name('Sun Shadow')
      .onChange(guard((sunShadow) => propsRef.current?.onLightChange?.({ sunShadow })))
    ctrls.antlerShadow = keySub
      .add(st, 'antlerShadow')
      .name('Antler Shadow')
      .onChange(guard((antlerShadow) => propsRef.current?.onLightChange?.({ antlerShadow })))
    ctrls.keyPower = keySub
      .add(st, 'keyPower', 0.0, 2.2, 0.02)
      .name('Key Power')
      .onChange(guard((intensity) => propsRef.current?.onLightChange?.({ intensity })))
    ctrls.keyX = keySub.add(st, 'keyX', -20, 20, 0.25).name('Key X').onChange(guard(pushKeyPos))
    ctrls.keyY = keySub.add(st, 'keyY', 1, 25, 0.25).name('Key Y').onChange(guard(pushKeyPos))
    ctrls.keyZ = keySub.add(st, 'keyZ', -20, 20, 0.25).name('Key Z').onChange(guard(pushKeyPos))
    keySub.close()

    const copyLightCtrl = lightFolder.add(st, 'copyLight').name('Copy Light Config')
    st.copyLight = () => {
      const cur = propsRef.current
      const summary = formatLightSummary(cur?.lightState, cur?.bloomEnabled)
      if (!summary) return
      navigator.clipboard?.writeText(summary).catch(() => {})
      flashButtonName(copyLightCtrl, 'Copied ✓', 'Copy Light Config')
    }
    lightFolder.add(st, 'resetLight').name('Reset Lighting')
    lightFolder.close()

    // 8. Renderer & Diagnostics Folder
    const diagFolder = gui.addFolder('Renderer & Diagnostics')
    ctrls.wireframe = diagFolder
      .add(st, 'wireframe')
      .name('Wireframe Scene')
      .onChange(guard((v) => propsRef.current?.onSetWireframe?.(v)))
    ctrls.drawCalls = diagFolder.add(st, 'drawCalls').name('Draw Calls').disable()
    ctrls.triangles = diagFolder.add(st, 'triangles').name('Triangles').disable()
    ctrls.geometries = diagFolder.add(st, 'geometries').name('Geometries').disable()
    ctrls.textures = diagFolder.add(st, 'textures').name('Textures').disable()
    diagFolder.add(st, 'logSnapshot').name('Log Snapshot to Console')
    diagFolder.close()

    gui.add(st, 'exitDebug').name('← Exit Debug Mode')

    // Keyboard shortcut: `H` toggles collapse/expand of the Debug Inspector cleanly
    const handleKey = (e) => {
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      if (e.code === 'KeyH') {
        e.preventDefault()
        if (gui._closed) gui.open()
        else gui.close()
      }
    }
    window.addEventListener('keydown', handleKey)

    // 4 Hz telemetry poll (reads refs directly with ZERO React re-renders!)
    const pollId = window.setInterval(() => {
      const cur = propsRef.current
      if (!cur) return
      const tel = cur.liveTelemetryRef?.current
      const dStats = cur.debugStatsRef?.current
      if (tel) {
        st.telSpeed = `${(tel.cartSpeed ?? 0).toFixed(2)} m/s`
        st.telDistance = `${Math.floor(tel.distance ?? 0)} m`
        ctrls.telSpeed?.updateDisplay()
        ctrls.telDistance?.updateDisplay()
      }
      if (dStats) {
        st.telCartCollisions = dStats.cartCollisions ?? 0
        st.drawCalls = dStats.calls ?? 0
        st.triangles = (dStats.triangles ?? 0).toLocaleString()
        st.geometries = dStats.geometries ?? 0
        st.textures = dStats.textures ?? 0
        ctrls.telCartCollisions?.updateDisplay()
        ctrls.drawCalls?.updateDisplay()
        ctrls.triangles?.updateDisplay()
        ctrls.geometries?.updateDisplay()
        ctrls.textures?.updateDisplay()
      }
    }, 250)

    return () => {
      window.clearInterval(pollId)
      window.removeEventListener('keydown', handleKey)
      propsRef.current?.onCameraFolderToggle?.(false)
      gui.destroy()
      guiRef.current = null
      stateRef.current = null
      ctrlsRef.current = {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep lil-gui controllers strictly synchronized when React props change externally
  useEffect(() => {
    const st = stateRef.current
    const ctrls = ctrlsRef.current
    if (!st || !ctrls) return

    syncingRef.current = true

    const setCtrl = (key, val) => {
      if (st[key] !== val) {
        st[key] = val
        ctrls[key]?.updateDisplay()
      }
    }

    setCtrl('playing', Boolean(playing))
    setCtrl('mode', mode)
    setCtrl('timeScale', timeScale)
    setCtrl('cartSpeed', cartSpeed)
    setCtrl('autoSpeedRamp', Boolean(autoSpeedRamp))
    setCtrl('difficulty', difficulty)

    // Disable fixed Cart Speed slider when Auto Speed Ramp is active so state is unmistakable
    if (ctrls.cartSpeed) {
      if (autoSpeedRamp) ctrls.cartSpeed.disable()
      else ctrls.cartSpeed.enable()
    }
    if (ctrls.difficulty) {
      if (autoSpeedRamp) ctrls.difficulty.enable()
      else ctrls.difficulty.disable()
    }

    const biomeObj = BIOMES.find((b) => b.id === activeBiome)
    setCtrl('telBiome', biomeObj ? biomeObj.label : activeBiome)
    setCtrl('telSantaLane', LANE_NAMES[santaLaneIndex] || 'Center (0)')
    setCtrl('telCartLane', LANE_NAMES[cartLaneIndex] || 'Center (0)')
    setCtrl(
      'telSantaState',
      santaOnBoat
        ? 'On Boat'
        : santaJumpCount >= 2
          ? 'Double Jump'
          : santaJumpCount === 1
            ? 'Jump 1'
            : santaStats?.hitFlash
              ? 'BLINK (HIT!)'
              : 'Running',
    )
    setCtrl(
      'telDodgedHits',
      `${santaStats?.dodged ?? 0} / ${santaStats?.hits ?? 0}${santaStats?.hitFlash ? ' (HIT!)' : ''}`,
    )
    setCtrl(
      'telHazard',
      trainWarning
        ? 'TRAIN! Space ×2'
        : riverWarning
          ? santaOnBoat
            ? 'ON BOAT → Jump!'
            : 'RIVER! Boat Hop'
          : 'Clear',
    )

    setCtrl('santaDistance', santaDistance)
    setCtrl('biome', activeBiome)
    setCtrl('autoCycleBiomes', Boolean(autoCycleBiomes))

    setCtrl('obstacles', Boolean(obstaclesEnabled))
    setCtrl('fallingGifts', Boolean(fallingGifts))
    setCtrl('showBuildings', Boolean(showBuildings))
    setCtrl('showTrafficLights', Boolean(showTrafficLights))
    setCtrl('showLaneAlerts', Boolean(showLaneAlerts))
    setCtrl('showFps', Boolean(showFps))
    setCtrl('bloomEnabled', Boolean(bloomEnabled))
    setCtrl('lowEndMode', Boolean(lowEndMode))
    setCtrl('snowDensity', snowDensity)
    setCtrl('muted', Boolean(isMuted))

    setCtrl('laneCameraEnabled', Boolean(laneCameraEnabled))
    if (cameraState) {
      setCtrl('camDist', cameraState.distance)
      setCtrl('camYaw', cameraState.yaw)
      setCtrl('camPitch', cameraState.pitch)
      setCtrl('camFov', cameraState.fov)
      setCtrl('camPanX', cameraState.target[0])
      setCtrl('camPanY', cameraState.target[1])
      setCtrl('camPanZ', cameraState.target[2])
    }

    if (lightState) {
      setCtrl('worldLight', lightState.worldLight ?? 1.0)
      setCtrl('skyDarkness', lightState.skyDarkness ?? 1.0)
      setCtrl('ambientIntensity', lightState.ambientIntensity ?? 0.88)
      setCtrl('fogNear', lightState.fogNear ?? 24)
      setCtrl('fogFar', lightState.fogFar ?? 68)
      setCtrl('emissiveScale', lightState.emissiveScale ?? 1.0)
      setCtrl('lampCones', lightState.lampCones ?? 1.0)
      setCtrl('roadPools', lightState.roadPools ?? 1.0)
      setCtrl('carBeams', lightState.carBeams ?? 1.0)
      setCtrl('trainGlow', lightState.trainGlow ?? 1.0)
      setCtrl('localBounce', lightState.localBounce ?? 1.0)
      setCtrl('bloomIntensity', lightState.bloomIntensity ?? 0.62)
      setCtrl('bloomRadius', lightState.bloomRadius ?? 0.72)
      setCtrl('bloomThreshold', lightState.bloomThreshold ?? 1.0)
      setCtrl('bloomSmoothing', lightState.bloomSmoothing ?? 0.22)
      setCtrl('sunShadow', Boolean(lightState.sunShadow))
      setCtrl('antlerShadow', Boolean(lightState.antlerShadow))
      setCtrl('keyPower', lightState.intensity)
      setCtrl('keyX', lightState.pos[0])
      setCtrl('keyY', lightState.pos[1])
      setCtrl('keyZ', lightState.pos[2])
    }

    setCtrl('wireframe', Boolean(wireframe))

    syncingRef.current = false
  }, [
    mode,
    playing,
    timeScale,
    cartSpeed,
    autoSpeedRamp,
    difficulty,
    santaDistance,
    fallingGifts,
    obstaclesEnabled,
    showBuildings,
    showTrafficLights,
    showLaneAlerts,
    showFps,
    bloomEnabled,
    lowEndMode,
    snowDensity,
    isMuted,
    activeBiome,
    autoCycleBiomes,
    santaLaneIndex,
    cartLaneIndex,
    santaJumpCount,
    santaOnBoat,
    trainWarning,
    riverWarning,
    santaStats,
    cameraState,
    laneCameraEnabled,
    lightState,
    wireframe,
  ])

  return <div ref={hostRef} className="debug-gui-host" aria-label="Debug Inspector" />
}
