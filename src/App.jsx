import { useState } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { ModelShowcaseScene } from './scenes/ModelShowcaseScene'
import { ShowcaseHUD } from './components/ui/ShowcaseHUD'

function App() {
  const [mode, setMode] = useState('chase')
  const [playing, setPlaying] = useState(true)
  const [timeScale, setTimeScale] = useState(1)
  const [cartSpeed, setCartSpeed] = useState(6.0)
  const [fallingGifts, setFallingGifts] = useState(true)
  const [grinchParanoid, setGrinchParanoid] = useState(1)

  return (
    <main className="app">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [7.2, 3.0, 4.4], fov: 38, near: 0.1, far: 100 }}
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
          grinchParanoid={grinchParanoid}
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
        grinchParanoid={grinchParanoid}
        onToggleGrinchParanoid={() => setGrinchParanoid((v) => (v > 0.5 ? 0 : 1))}
      />
    </main>
  )
}

export default App
