import { Suspense, useCallback, useEffect, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import { ContactShadows, OrbitControls } from '@react-three/drei'
import { EnvironmentModel } from '../components/canvas/EnvironmentModel'
import { FallingGiftsSystem } from '../components/canvas/FallingGiftsSystem'
import { WinterSnowfall } from '../components/canvas/WinterSnowfall'
import { SantaModel } from '../components/canvas/SantaModel'
import { GrinchModel } from '../components/canvas/GrinchModel'
import { ReindeerSleighModel } from '../components/canvas/ReindeerSleighModel'

function CameraRig({ cameraState, onOrbitSync }) {
  const getThree = useThree((s) => s.get)
  const controlsRef = useRef(null)
  const applyingFromUiRef = useRef(false)
  const lastAppliedRevRef = useRef(0)

  // Apply UI slider/step updates directly to the Three.js camera & OrbitControls
  useEffect(() => {
    if (!cameraState || cameraState.uiRevision === lastAppliedRevRef.current) return
    lastAppliedRevRef.current = cameraState.uiRevision

    const { camera } = getThree()
    applyingFromUiRef.current = true
    const [px, py, pz] = cameraState.position
    const [tx, ty, tz] = cameraState.target
    camera.position.set(px, py, pz)
    if (camera.fov !== cameraState.fov) {
      camera.fov = cameraState.fov
      camera.updateProjectionMatrix()
    }
    if (controlsRef.current) {
      controlsRef.current.target.set(tx, ty, tz)
      controlsRef.current.update()
    } else {
      camera.lookAt(tx, ty, tz)
    }
    applyingFromUiRef.current = false
  }, [getThree, cameraState])

  const handleOrbitEnd = useCallback(() => {
    if (applyingFromUiRef.current || !onOrbitSync || !controlsRef.current) return
    const { camera } = getThree()
    const p = camera.position
    const t = controlsRef.current.target
    onOrbitSync([p.x, p.y, p.z], [t.x, t.y, t.z], camera.fov)
  }, [getThree, onOrbitSync])

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      target={[-0.5, 1.0, -0.1]}
      minDistance={2.2}
      maxDistance={35}
      maxPolarAngle={Math.PI / 2 - 0.03}
      enableDamping
      dampingFactor={0.08}
      onEnd={handleOrbitEnd}
    />
  )
}

/**
 * Preview scene showcasing all individual Draco GLB models (`santa.glb`,
 * `grinch.glb`, `reindeer-sleigh.glb`, `environment.glb`, `gift.glb`) with
 * our Blender-matched toon shader, endless Japanese winter night street,
 * GPU snowfall, and speed-reactive falling gifts system.
 */
export function ModelShowcaseScene({
  mode = 'chase',
  playing = true,
  timeScale = 1,
  cartSpeed = 6.0,
  santaDistance = 5.5,
  cartZ = 0.6,
  fallingGifts = true,
  showBuildings = true,
  showTrafficLights = true,
  laneState = null,
  cameraState = null,
  onCameraOrbitSync = null,
}) {
  const dropAnchorRef = useRef(null)
  const lanePhysicsRef = useRef({
    x: 0,
    z: cartZ,
    velX: 0,
    accelX: 0,
    leanG: 0,
    driftSlip: 0,
    laneIndex: 0,
  })
  const handleDropAnchorReady = useCallback((anchor) => {
    dropAnchorRef.current = anchor
  }, [])
  const showSleigh = mode === 'chase' || mode === 'separated' || mode === 'sleigh'
  const scrollStreet = mode === 'chase' || mode === 'sleigh' || mode === 'santa'

  return (
    <>
      {/* Cozy midnight winter sky & atmospheric fog matching the Yuki Mart reference */}
      <color attach="background" args={['#0d142a']} />
      <fog attach="fog" args={['#0d142a', 24, 68]} />

      {/* Crisp winter-night moonlight + twilight fill tuned for vibrant NG_ToonShader steps */}
      <hemisphereLight args={['#94b8f2', '#263454', 0.88]} />
      <directionalLight
        castShadow
        position={[4.5, 9.5, 7.5]}
        intensity={1.18}
        color="#eef5ff"
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={1}
        shadow-camera-far={42}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
        shadow-bias={-0.0004}
      />

      <ContactShadows
        position={[0, 0.003, 0]}
        opacity={0.34}
        scale={18}
        blur={2.2}
        far={4}
        color="#0a1024"
      />

      <WinterSnowfall playing={playing} cartSpeed={scrollStreet ? cartSpeed : 1.2} timeScale={timeScale} />

      <Suspense fallback={null}>
        <EnvironmentModel
          playing={playing}
          scrolling={scrollStreet}
          cartSpeed={cartSpeed}
          timeScale={timeScale}
          showBuildings={showBuildings}
          showTrafficLights={showTrafficLights}
        />

        {mode === 'chase' && (
          <group>
            {/* Reindeer + Sleigh driving forward (+Z) with ArrowUp/ArrowDown lane switching */}
            <ReindeerSleighModel
              playing={playing}
              timeScale={timeScale}
              cartSpeed={cartSpeed}
              laneState={laneState}
              enableLaneControl
              lanePhysicsRef={lanePhysicsRef}
              onDropAnchorReady={handleDropAnchorReady}
              position={[0, 0, cartZ]}
            >
              <GrinchModel
                playing={playing}
                timeScale={timeScale}
                lanePhysicsRef={lanePhysicsRef}
              />
            </ReindeerSleighModel>

            {/* Santa running right behind the stolen sleigh */}
            <SantaModel
              playing={playing}
              timeScale={timeScale}
              position={[-0.05, 0, Number((cartZ - santaDistance).toFixed(3))]}
            />
          </group>
        )}

        {mode === 'separated' && (
          <group>
            {/* Individual standalone lineup proving all 3 models are decoupled for intro & levels */}
            <SantaModel playing={playing} timeScale={timeScale} position={[-2.6, 0, 0]} />
            <GrinchModel
              playing={playing}
              timeScale={timeScale}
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
            position={[0, 0, 0]}
          />
        )}

        {mode === 'sleigh' && (
          <ReindeerSleighModel
            playing={playing}
            timeScale={timeScale}
            cartSpeed={cartSpeed}
            laneState={laneState}
            enableLaneControl
            lanePhysicsRef={lanePhysicsRef}
            onDropAnchorReady={handleDropAnchorReady}
            position={[0, 0, 0]}
          />
        )}

        {/* Unlimited random-color falling gifts + sleigh runner snow-drift spray */}
        <FallingGiftsSystem
          anchorRef={dropAnchorRef}
          lanePhysicsRef={mode === 'chase' || mode === 'sleigh' ? lanePhysicsRef : null}
          cartSpeed={cartSpeed}
          playing={playing}
          timeScale={timeScale}
          enabled={fallingGifts && showSleigh}
        />
      </Suspense>

      <CameraRig cameraState={cameraState} onOrbitSync={onCameraOrbitSync} />
    </>
  )
}
