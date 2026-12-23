import { useState } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { ModelShowcaseScene } from './scenes/ModelShowcaseScene'
import { ShowcaseHUD } from './components/ui/ShowcaseHUD'
import { FpsCounter } from './components/ui/FpsCounter'

function App() {
  const [mode, setMode] = useState('chase')
  const [playing, setPlaying] = useState(true)
  const [timeScale, setTimeScale] = useState(1)
  const [cartSpeed, setCartSpeed] = useState(6.0)
  const [fallingGifts, setFallingGifts] = useState(true)
  const [showBuildings, setShowBuildings] = useState(true)
  const [showTrafficLights, setShowTrafficLights] = useState(true)

  return (
    <main className="app">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [7.2, 3.0, 4.4], fov: 38, near: 0.1, far: 140 }}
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
          fallingGifts={fallingGifts}
          showBuildings={showBuildings}
          showTrafficLights={showTrafficLights}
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
        fallingGifts={fallingGifts}
        onToggleFallingGifts={() => setFallingGifts((v) => !v)}
        showBuildings={showBuildings}
        onToggleBuildings={() => setShowBuildings((v) => !v)}
        showTrafficLights={showTrafficLights}
        onToggleTrafficLights={() => setShowTrafficLights((v) => !v)}
      />
      <FpsCounter />
    </main>
  )
}

export default App
