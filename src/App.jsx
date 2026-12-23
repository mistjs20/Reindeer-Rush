import { useCallback, useEffect, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { ModelShowcaseScene } from './scenes/ModelShowcaseScene'
import { ShowcaseHUD } from './components/ui/ShowcaseHUD'
import { FpsCounter } from './components/ui/FpsCounter'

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
  }
}

function App() {
  const [mode, setMode] = useState('chase')
  const [playing, setPlaying] = useState(true)
  const [timeScale, setTimeScale] = useState(1)
  const [cartSpeed, setCartSpeed] = useState(6.0)
  const [santaDistance, setSantaDistance] = useState(DEFAULT_SANTA_DISTANCE)
  const [fallingGifts, setFallingGifts] = useState(true)
  const [showBuildings, setShowBuildings] = useState(true)
  const [showTrafficLights, setShowTrafficLights] = useState(true)
  const [cameraState, setCameraState] = useState(createDefaultCameraState)
  const [lightState, setLightState] = useState(createDefaultLightState)

  // Discrete cart lane state & monotonic event trigger for Blender lane-change clips
  const [laneState, setLaneState] = useState({ index: 0, dir: 0, seq: 0 })
  const canSwitchLane = playing && (mode === 'chase' || mode === 'sleigh')

  const moveLane = useCallback(
    (delta) => {
      if (!canSwitchLane) return
      setLaneState((prev) => {
        const nextIdx = prev.index + delta
        // Strict top/bottom lane boundary: ignore ArrowUp at Top (-1) and ArrowDown at Bottom (+1)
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
    [canSwitchLane],
  )

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
      const tag = document.activeElement?.tagName
      if (tag === 'TEXTAREA' || (tag === 'INPUT' && document.activeElement.type === 'text')) {
        return
      }
      e.preventDefault()
      if (e.repeat) return
      // ArrowUp moves toward Top lane (-X, index - 1); ArrowDown moves toward Bottom lane (+X, index + 1)
      moveLane(e.key === 'ArrowUp' ? -1 : 1)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [moveLane])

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

  const handleCameraReset = useCallback(() => {
    setCameraState((prev) => ({
      ...createDefaultCameraState(),
      uiRevision: prev.uiRevision + 1,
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
        shadows
        dpr={[1, 2]}
        camera={{ position: DEFAULT_POS, fov: DEFAULT_FOV, near: 0.1, far: 140 }}
        gl={{
          antialias: true,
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
          showBuildings={showBuildings}
          showTrafficLights={showTrafficLights}
          laneState={laneState}
          cameraState={cameraState}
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
        showBuildings={showBuildings}
        onToggleBuildings={() => setShowBuildings((v) => !v)}
        showTrafficLights={showTrafficLights}
        onToggleTrafficLights={() => setShowTrafficLights((v) => !v)}
        laneIndex={laneState.index}
        onMoveLaneUp={() => moveLane(-1)}
        onMoveLaneDown={() => moveLane(1)}
        cameraState={cameraState}
        onCameraChange={handleCameraUiChange}
        onCameraReset={handleCameraReset}
        lightState={lightState}
        onLightChange={handleLightChange}
        onLightReset={handleLightReset}
      />
      <FpsCounter />
    </main>
  )
}

export default App
