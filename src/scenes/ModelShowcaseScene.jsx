import { Suspense, useCallback, useEffect, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import { ContactShadows, OrbitControls } from '@react-three/drei'
import { EnvironmentModel } from '../components/canvas/EnvironmentModel'
import { FallingGiftsSystem } from '../components/canvas/FallingGiftsSystem'
import { ObstacleSystem } from '../components/canvas/ObstacleSystem'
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
  obstaclesEnabled = true,
  showBuildings = true,
  showTrafficLights = true,
  cartLaneState = null,
  santaLaneState = null,
  santaHitSeq = 0,
  onCartAutoLaneChange = null,
  onSantaHit = null,
  onSantaDodged = null,
  cameraState = null,
  lightState = null,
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
  const santaPhysicsRef = useRef({
    x: -0.05,
    z: Number((cartZ - santaDistance).toFixed(3)),
    velX: 0,
    laneIndex: 0,
  })
  const handleDropAnchorReady = useCallback((anchor) => {
    dropAnchorRef.current = anchor
  }, [])
  const showSleigh = mode === 'chase' || mode === 'separated' || mode === 'sleigh'
  const scrollStreet = mode === 'chase' || mode === 'sleigh' || mode === 'santa'
  const lightPos = lightState?.pos || [-14.0, 15.25, 17.25]
  const lightIntensity = lightState?.intensity ?? 1.2
  const antlerShadow = lightState?.antlerShadow ?? false
  const sunShadow = lightState?.sunShadow ?? false

  return (
    <>
      {/* Cozy midnight winter sky & atmospheric fog matching the Yuki Mart reference */}
      <color attach="background" args={['#0d142a']} />
      <fog attach="fog" args={['#0d142a', 24, 68]} />

      {/* Nighttime highlight light (moonlight/streetlamp edge highlight without harsh sun cast shadows) */}
      <hemisphereLight args={['#94b8f2', '#263454', 0.88]} />
      <directionalLight
        castShadow={sunShadow}
        position={lightPos}
        intensity={lightIntensity}
        color="#eef5ff"
        shadow-mapSize={[4096, 4096]}
        shadow-camera-near={1}
        shadow-camera-far={36}
        shadow-camera-left={-11.5}
        shadow-camera-right={11.5}
        shadow-camera-top={11.5}
        shadow-camera-bottom={-11.5}
        shadow-bias={-0.00025}
        shadow-normalBias={0.042}
        shadow-radius={1.8}
      />

      {/* Soft grounded night contact shadow directly beneath hooves, runners & Santa (no sun streaks!) */}
      <ContactShadows
        position={[0, 0.004, 0]}
        opacity={0.46}
        scale={20}
        blur={1.9}
        far={3.2}
        color="#050916"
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
            {/* Reindeer + Sleigh driving forward (+Z) with automatic obstacle-avoidance lane AI */}
            <ReindeerSleighModel
              playing={playing}
              timeScale={timeScale}
              cartSpeed={cartSpeed}
              laneState={cartLaneState}
              enableLaneControl
              antlerCastShadow={antlerShadow}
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

            {/* Player-controlled Santa running right behind the sleigh (ArrowUp / ArrowDown) */}
            <SantaModel
              playing={playing}
              timeScale={timeScale}
              cartSpeed={cartSpeed}
              laneState={santaLaneState}
              enableLaneControl
              hitSeq={santaHitSeq}
              santaPhysicsRef={santaPhysicsRef}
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
              antlerCastShadow={antlerShadow}
              onDropAnchorReady={handleDropAnchorReady}
              position={[0, 0, 0]}
            />
          </group>
        )}

        {mode === 'santa' && (
          <SantaModel
            playing={playing}
            timeScale={timeScale}
            cartSpeed={cartSpeed}
            laneState={santaLaneState}
            enableLaneControl
            hitSeq={santaHitSeq}
            santaPhysicsRef={santaPhysicsRef}
            position={[0, 0, 0]}
          />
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
            laneState={cartLaneState}
            enableLaneControl
            antlerCastShadow={antlerShadow}
            lanePhysicsRef={lanePhysicsRef}
            onDropAnchorReady={handleDropAnchorReady}
            position={[0, 0, 0]}
          />
        )}

        {/* Random lane cube obstacles + collision-free Cart Auto-Dodge AI + Santa hit detection */}
        <ObstacleSystem
          enabled={obstaclesEnabled && (mode === 'chase' || mode === 'sleigh')}
          playing={playing}
          cartSpeed={cartSpeed}
          timeScale={timeScale}
          cartZ={mode === 'chase' ? cartZ : 0}
          cartLaneIndex={cartLaneState ? cartLaneState.index : 0}
          cartPhysicsRef={lanePhysicsRef}
          santaPhysicsRef={mode === 'chase' ? santaPhysicsRef : null}
          onCartAutoLaneChange={onCartAutoLaneChange}
          onSantaHit={mode === 'chase' ? onSantaHit : null}
          onSantaDodged={mode === 'chase' ? onSantaDodged : null}
        />

        {/* Unlimited random-color falling gifts + sleigh runner & Santa boot snow-cut spray */}
        <FallingGiftsSystem
          anchorRef={dropAnchorRef}
          lanePhysicsRef={mode === 'chase' || mode === 'sleigh' ? lanePhysicsRef : null}
          santaPhysicsRef={mode === 'chase' || mode === 'santa' ? santaPhysicsRef : null}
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
