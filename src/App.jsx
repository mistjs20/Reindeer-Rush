import { useCallback, useEffect, useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { ModelShowcaseScene } from './scenes/ModelShowcaseScene'
import { ShowcaseHUD } from './components/ui/ShowcaseHUD'
import { ScoreHUD } from './components/ui/ScoreHUD'
import { FpsCounter } from './components/ui/FpsCounter'
import { pickRandomNextBiome } from './config/environments/biomes'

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
const DEFAULT_LIGHT_POS = [-14.0, 15.25, 17.25]
const DEFAULT_LIGHT_INTENSITY = 1.2

// Discrete 3-lane indices from camera perspective: -1 = Top (far/Yuki Mart), 0 = Center, +1 = Bottom (near)
const MIN_LANE = -1
const MAX_LANE = 1

function createDefaultLightState() {
  return {
    pos: [...DEFAULT_LIGHT_POS],
    intensity: DEFAULT_LIGHT_INTENSITY,
    ambientIntensity: 0.88,
    worldLight: 1.0,
    skyDarkness: 1.0,
    fogNear: 24,
    fogFar: 68,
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
    antlerShadow: false,
    sunShadow: false,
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

function App() {
  const [mode, setMode] = useState('chase')
  const [playing, setPlaying] = useState(true)
  const [timeScale, setTimeScale] = useState(1)
  const [cartSpeed, setCartSpeed] = useState(6.0)
  const [santaDistance, setSantaDistance] = useState(DEFAULT_SANTA_DISTANCE)
  const [fallingGifts, setFallingGifts] = useState(true)
  const [obstaclesEnabled, setObstaclesEnabled] = useState(true)
  const [showBuildings, setShowBuildings] = useState(true)
  const [showTrafficLights, setShowTrafficLights] = useState(true)
  const [bloomEnabled, setBloomEnabled] = useState(true)
  const [activeBiome, setActiveBiome] = useState('city')
  const lastMainBiomeRef = useRef('city')
  const [autoCycleBiomes, setAutoCycleBiomes] = useState(true)
  const [biomeCommand, setBiomeCommand] = useState({ type: 'immediate', biome: 'city', seq: 0 })
  const [cameraState, setCameraState] = useState(createDefaultCameraState)
  const [cameraPanelOpen, setCameraPanelOpen] = useState(false)
  const [laneCameraEnabled, setLaneCameraEnabled] = useState(true)
  const [lightState, setLightState] = useState(createDefaultLightState)

  // Automatic Reindeer + Cart lane state (driven by obstacle avoidance AI, NOT manual ArrowUp/ArrowDown!)
  const [cartLaneState, setCartLaneState] = useState({ index: 0, dir: 0, seq: 0 })

  // Player-controlled Santa lane, jump & fast-fall state (ArrowUp/Down or W/S, Space Single/Double Jump, Shift Fast-Fall)
  const [santaLaneState, setSantaLaneState] = useState({ index: 0, dir: 0, seq: 0 })
  const [santaJumpSeq, setSantaJumpSeq] = useState(0)
  const [santaFastFallSeq, setSantaFastFallSeq] = useState(0)
  const [santaJumpCount, setSantaJumpCount] = useState(0)
  const [santaOnBoat, setSantaOnBoat] = useState(false)
  const [trainWarning, setTrainWarning] = useState(false)
  const [riverWarning, setRiverWarning] = useState(false)
  const [laneThreats, setLaneThreats] = useState(0)
  const [giftScore, setGiftScore] = useState({ count: 0, seq: 0 })
  const [santaStats, setSantaStats] = useState({ dodged: 0, hits: 0, hitSeq: 0, hitFlash: false })
  const hitFlashTimerRef = useRef(null)

  const canControlSantaLane = playing && (mode === 'chase' || mode === 'santa')

  const triggerSantaJump = useCallback(() => {
    if (!canControlSantaLane) return
    setSantaJumpSeq((s) => s + 1)
  }, [canControlSantaLane])

  const triggerSantaFastFall = useCallback(() => {
    if (!canControlSantaLane) return
    setSantaFastFallSeq((s) => s + 1)
  }, [canControlSantaLane])

  const handleGiftCollected = useCallback((amount = 1) => {
    setGiftScore((prev) => ({
      count: prev.count + amount,
      seq: prev.seq + 1,
    }))
  }, [])

  const moveSantaLane = useCallback(
    (delta) => {
      if (!canControlSantaLane) return
      setSantaLaneState((prev) => {
        const nextIdx = prev.index + delta
        // Strict Top (-1) / Bottom (+1) road lane boundaries for Santa
        if (nextIdx < MIN_LANE || nextIdx > MAX_LANE) {
          return prev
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

  const handleSantaHit = useCallback(() => {
    setSantaStats((prev) => ({
      ...prev,
      hits: prev.hits + 1,
      hitSeq: prev.hitSeq + 1,
      hitFlash: true,
    }))
    if (hitFlashTimerRef.current) {
      window.clearTimeout(hitFlashTimerRef.current)
    }
    hitFlashTimerRef.current = window.setTimeout(() => {
      setSantaStats((prev) => ({ ...prev, hitFlash: false }))
    }, 850)
  }, [])

  const handleSantaDodged = useCallback(() => {
    setSantaStats((prev) => ({
      ...prev,
      dodged: prev.dodged + 1,
    }))
  }, [])

  useEffect(() => {
    return () => {
      if (hitFlashTimerRef.current) {
        window.clearTimeout(hitFlashTimerRef.current)
      }
    }
  }, [])

  // --- Commented out: Manual keyboard ArrowUp/ArrowDown lane shifting for Reindeer + Cart ---
  // The reindeer cart now shifts lanes AUTOMATICALLY to dodge oncoming road traffic;
  // keyboard ArrowUp / ArrowDown now controls the player's Santa character instead!
  /*
  const canSwitchCartLane = playing && (mode === 'chase' || mode === 'sleigh')
  const moveCartLane = useCallback(
    (delta) => {
      if (!canSwitchCartLane) return
      setCartLaneState((prev) => {
        const nextIdx = prev.index + delta
        if (nextIdx < MIN_LANE || nextIdx > MAX_LANE) return prev
        return { index: nextIdx, dir: delta, seq: prev.seq + 1 }
      })
    },
    [canSwitchCartLane],
  )
  */

  useEffect(() => {
    const handleKeyDown = (e) => {
      const isUpKey = e.key === 'ArrowUp' || e.code === 'KeyW'
      const isDownKey = e.key === 'ArrowDown' || e.code === 'KeyS'
      const isJumpKey = e.code === 'Space' || e.key === ' '
      const isFastFallKey = e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyC'
      const isPauseKey = e.code === 'KeyP'
      if (!isUpKey && !isDownKey && !isJumpKey && !isFastFallKey && !isPauseKey) return
      const tag = document.activeElement?.tagName
      if (tag === 'TEXTAREA' || (tag === 'INPUT' && document.activeElement.type === 'text')) {
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      e.preventDefault()
      if (e.repeat) return
      if (isPauseKey) {
        setPlaying((p) => !p)
      } else if (isJumpKey) {
        triggerSantaJump()
      } else if (isFastFallKey) {
        triggerSantaFastFall()
      } else {
        // ArrowUp / W moves Santa to Top lane (-X, index - 1); ArrowDown / S moves Santa to Bottom lane (+X, index + 1)
        moveSantaLane(isUpKey ? -1 : 1)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [moveSantaLane, triggerSantaJump, triggerSantaFastFall])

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
    setLaneCameraEnabled(true)
    setCameraState((prev) => ({
      ...prev,
      resetRevision: (prev.resetRevision || 0) + 1,
    }))
  }, [])

  const handleLightChange = useCallback((patch) => {
    setLightState((prev) => ({
      ...prev,
      ...patch,
      pos: patch.pos ? [...patch.pos] : prev.pos,
    }))
  }, [])

  const handleLightReset = useCallback(() => {
    setLightState(createDefaultLightState())
  }, [])

  return (
    <main className="app">
      <Canvas
        shadows={false}
        dpr={[1, 1.5]}
        camera={{ position: DEFAULT_POS, fov: DEFAULT_FOV, near: 0.1, far: 180 }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
        }}
      >
        <ModelShowcaseScene
          mode={mode}
          playing={playing}
          timeScale={timeScale}
          cartSpeed={cartSpeed}
          santaDistance={santaDistance}
          cartZ={DEFAULT_CART_Z}
          fallingGifts={fallingGifts}
          obstaclesEnabled={obstaclesEnabled}
          showBuildings={showBuildings}
          showTrafficLights={showTrafficLights}
          bloomEnabled={bloomEnabled}
          autoCycleBiomes={autoCycleBiomes}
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
          onSantaHit={handleSantaHit}
          onSantaDodged={handleSantaDodged}
          cameraState={cameraState}
          syncCameraUi={cameraPanelOpen}
          laneCameraEnabled={laneCameraEnabled}
          lightState={lightState}
          onCameraOrbitSync={handleCameraOrbitSync}
        />
      </Canvas>

      <ShowcaseHUD
        mode={mode}
        onModeChange={setMode}
        playing={playing}
        onTogglePlaying={() => setPlaying((p) => !p)}
        timeScale={timeScale}
        onTimeScaleChange={setTimeScale}
        cartSpeed={cartSpeed}
        onCartSpeedChange={setCartSpeed}
        santaDistance={santaDistance}
        cartZ={DEFAULT_CART_Z}
        onSantaDistanceChange={setSantaDistance}
        fallingGifts={fallingGifts}
        onToggleFallingGifts={() => setFallingGifts((v) => !v)}
        obstaclesEnabled={obstaclesEnabled}
        onToggleObstacles={() => setObstaclesEnabled((v) => !v)}
        showBuildings={showBuildings}
        onToggleBuildings={() => setShowBuildings((v) => !v)}
        showTrafficLights={showTrafficLights}
        onToggleTrafficLights={() => setShowTrafficLights((v) => !v)}
        bloomEnabled={bloomEnabled}
        onToggleBloom={() => setBloomEnabled((v) => !v)}
        activeBiome={activeBiome}
        autoCycleBiomes={autoCycleBiomes}
        onToggleAutoCycleBiomes={() => setAutoCycleBiomes((v) => !v)}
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
        cameraState={cameraState}
        cameraOpen={cameraPanelOpen}
        onToggleCameraOpen={() => setCameraPanelOpen((v) => !v)}
        laneCameraEnabled={laneCameraEnabled}
        onToggleLaneCamera={() => setLaneCameraEnabled((v) => !v)}
        onCameraChange={handleCameraUiChange}
        onCameraReset={handleCameraReset}
        lightState={lightState}
        onLightChange={handleLightChange}
        onLightReset={handleLightReset}
      />
      <ScoreHUD
        score={giftScore.count}
        scoreSeq={giftScore.seq}
        mode={mode}
        obstaclesEnabled={obstaclesEnabled}
        laneThreats={laneThreats}
        trainWarning={trainWarning}
        riverWarning={riverWarning}
        santaOnBoat={santaOnBoat}
        hitFlash={santaStats.hitFlash}
      />
      <FpsCounter />
    </main>
  )
}

export default App
