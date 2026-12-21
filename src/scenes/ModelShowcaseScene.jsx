import { Suspense, useCallback, useRef } from 'react'
import { ContactShadows, OrbitControls } from '@react-three/drei'
import { EnvironmentModel } from '../components/canvas/EnvironmentModel'
import { FallingGiftsSystem } from '../components/canvas/FallingGiftsSystem'
import { SantaModel } from '../components/canvas/SantaModel'
import { GrinchModel } from '../components/canvas/GrinchModel'
import { ReindeerSleighModel } from '../components/canvas/ReindeerSleighModel'

/**
 * Preview scene showcasing all individual Draco GLB models (`santa.glb`,
 * `grinch.glb`, `reindeer-sleigh.glb`, `environment.glb`, `gift.glb`) with
 * our Blender-matched toon shader and speed-reactive falling gifts system.
 */
export function ModelShowcaseScene({
  mode = 'chase',
  playing = true,
  timeScale = 1,
  cartSpeed = 6.0,
  fallingGifts = true,
  grinchParanoid = 1,
}) {
  const dropAnchorRef = useRef(null)
  const handleDropAnchorReady = useCallback((anchor) => {
    dropAnchorRef.current = anchor
  }, [])
  const showSleigh = mode === 'chase' || mode === 'separated' || mode === 'sleigh'

  return (
    <>
      <color attach="background" args={['#9eaab9']} />
      <fog attach="fog" args={['#9eaab9', 18, 48]} />

      {/* Lighting matched to Blender's Light_Key_Toon / Light_Fill_Toon */}
      <hemisphereLight args={['#dce8ff', '#6d7b8c', 0.85]} />
      <directionalLight
        castShadow
        position={[4.5, 9.5, 7.5]}
        intensity={1.15}
        color="#fffbf2"
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={1}
        shadow-camera-far={34}
        shadow-camera-left={-9}
        shadow-camera-right={9}
        shadow-camera-top={9}
        shadow-camera-bottom={-9}
        shadow-bias={-0.0004}
      />

      <ContactShadows
        position={[0, 0.002, 0]}
        opacity={0.28}
        scale={18}
        blur={2.2}
        far={4}
        color="#3b4758"
      />

      <Suspense fallback={null}>
        <EnvironmentModel />

        {mode === 'chase' && (
          <group>
            {/* Reindeer + Sleigh driving forward (+Z) with Grinch snapped onto Grinch_Seat_Anchor */}
            <ReindeerSleighModel
              playing={playing}
              timeScale={timeScale}
              onDropAnchorReady={handleDropAnchorReady}
              position={[0, 0, 0.6]}
            >
              <GrinchModel playing={playing} timeScale={timeScale} paranoid={grinchParanoid} />
            </ReindeerSleighModel>

            {/* Santa running right behind the stolen sleigh */}
            <SantaModel playing={playing} timeScale={timeScale} position={[-0.05, 0, -2.55]} />
          </group>
        )}

        {mode === 'separated' && (
          <group>
            {/* Individual standalone lineup proving all 3 models are decoupled for intro & levels */}
            <SantaModel playing={playing} timeScale={timeScale} position={[-2.6, 0, 0]} />
            <GrinchModel
              playing={playing}
              timeScale={timeScale}
              paranoid={grinchParanoid}
              position={[2.5, 0, 0]}
            />
            <ReindeerSleighModel
              playing={playing}
              timeScale={timeScale}
              onDropAnchorReady={handleDropAnchorReady}
              position={[0, 0, 0]}
            />
          </group>
        )}

        {mode === 'santa' && (
          <SantaModel playing={playing} timeScale={timeScale} position={[0, 0, 0]} />
        )}

        {mode === 'grinch' && (
          <GrinchModel
            playing={playing}
            timeScale={timeScale}
            paranoid={grinchParanoid}
            position={[0, 0, 0]}
          />
        )}

        {mode === 'sleigh' && (
          <ReindeerSleighModel
            playing={playing}
            timeScale={timeScale}
            onDropAnchorReady={handleDropAnchorReady}
            position={[0, 0, 0]}
          />
        )}

        {/* Unlimited random-color falling gifts spilling from the hidden rear blind spot */}
        <FallingGiftsSystem
          anchorRef={dropAnchorRef}
          cartSpeed={cartSpeed}
          playing={playing}
          timeScale={timeScale}
          enabled={fallingGifts && showSleigh}
        />
      </Suspense>

      <OrbitControls
        makeDefault
        target={[0, 1.0, -0.3]}
        minDistance={2.2}
        maxDistance={20}
        maxPolarAngle={Math.PI / 2 - 0.03}
        enableDamping
        dampingFactor={0.08}
      />
    </>
  )
}
