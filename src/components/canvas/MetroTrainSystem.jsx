import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { sampleMetroTrackAtZ } from '../../config/environments/biomes'
import { applyToonMaterials } from '../../utils/toonMaterial'

const CAR_COUNT = 4
const CAR_SPACING = 7.45 // Center-to-center arc-length coupling spacing between articulated cars
const BOGIE_HALF_SPAN = 2.15 // Front/rear bogie half-span for accurate curve tangency

const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const BEAM_FRAG = /* glsl */ `
varying vec2 vUv;
void main() {
  // Brightest right at the nose headlights (vUv.y = 1.0), fading smoothly forward along the snowy rail bed (vUv.y = 0.0)
  float beam = clamp(vUv.y, 0.0, 1.0);
  float edgeX = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float cone = smoothstep(0.0, 0.55, edgeX) * pow(beam, 1.55);
  vec3 col = mix(vec3(0.28, 0.90, 1.0), vec3(1.0, 0.96, 0.80), smoothstep(0.55, 1.0, beam));
  gl_FragColor = vec4(col, cone * 0.56);
}
`

/**
 * Step `z` along the elevated Metro viaduct curve by exact arc-length `ds`
 * (signed: positive moves toward +Z, negative toward -Z) using 2-stage midpoint
 * integration so coupled train cars keep constant spacing even around 41.5° curves!
 */
function stepTrackZByArcLength(profile, startZ, ds, scratch) {
  sampleMetroTrackAtZ(profile, startZ, scratch)
  const speed0 = Math.hypot(1, scratch.dxdz)
  const midZ = startZ + (ds * 0.5) / speed0
  sampleMetroTrackAtZ(profile, midZ, scratch)
  const speedMid = Math.hypot(1, scratch.dxdz)
  return startZ + ds / speedMid
}

/**
 * Articulated 4-car Christmas Metro Train (`metro-train.glb`) that periodically
 * streaks overhead along the elevated Metro viaduct during the chase, smoothly
 * articulating car-by-car around both `CurveEnter` and `CurveExit` track bends!
 */
export function MetroTrainSystem({
  roadProfileRef = null,
  playing = true,
  scrolling = true,
  cartSpeed = 6.0,
  timeScale = 1.0,
  visible = true,
}) {
  const { scene } = useGLTF(ASSETS.models.metroTrain, DRACO_DECODER_PATH)

  const carModels = useMemo(() => {
    const srcLead = scene.getObjectByName('Metro_Car_Lead')
    const srcMid = scene.getObjectByName('Metro_Car_Mid')
    if (!srcLead || !srcMid) return null

    const cloneCar = (src) => {
      const c = src.clone(true)
      c.position.set(0, 0, 0)
      c.rotation.set(0, 0, 0)
      c.scale.set(1, 1, 1)
      applyToonMaterials(c)
      return c
    }

    // 4-car consist: [Front Lead (+Z nose), Mid, Mid, Rear Lead (flipped 180°)]
    return [cloneCar(srcLead), cloneCar(srcMid), cloneCar(srcMid), cloneCar(srcLead)]
  }, [scene])

  const beamGeo = useMemo(() => {
    const g = new THREE.PlaneGeometry(2.85, 7.6, 1, 1)
    g.rotateX(-Math.PI / 2)
    return g
  }, [])

  const beamMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BEAM_VERT,
        fragmentShader: BEAM_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    [],
  )

  useEffect(() => {
    return () => {
      beamGeo.dispose()
      beamMat.dispose()
    }
  }, [beamGeo, beamMat])

  const rootRef = useRef(null)
  const carRefs = useRef([null, null, null, null])
  const frontBeamRef = useRef(null)
  const rearBeamRef = useRef(null)

  const stateRef = useRef({
    active: false,
    dir: -1, // -1: rushing overhead from +Z toward Santa; +1: overtaking from behind toward +Z
    leadZ: 0,
    trackSpeed: 21.0,
    cooldown: 0.45, // Dispatches a train almost immediately once Metro comes into view!
    nextDir: -1,
    sA: { x: -8.4, y: 4.8, z: 0, dxdz: 0, onTrack: false, tailT: 0 },
    sB: { x: -8.4, y: 4.8, z: 0, dxdz: 0, onTrack: false, tailT: 0 },
    sStep: { x: -8.4, y: 4.8, z: 0, dxdz: 0, onTrack: false, tailT: 0 },
  })

  useFrame((_, rawDelta) => {
    const root = rootRef.current
    if (!root || !carModels) return

    const prof = roadProfileRef?.current
    const st = stateRef.current

    if (!visible || !prof || !prof.hasMetro) {
      root.visible = false
      st.active = false
      st.cooldown = 0.35
      return
    }

    const dt = playing ? Math.min(rawDelta, 0.05) * timeScale : 0
    const worldScroll = scrolling && playing ? Math.max(0, cartSpeed) * dt : 0

    // 1. Dispatch a passing Christmas Metro Train cleanly whenever Metro track is visible!
    if (!st.active) {
      root.visible = false
      if (playing) {
        st.cooldown -= dt
        if (st.cooldown <= 0) {
          const dir = st.nextDir
          st.nextDir = -dir
          st.dir = dir
          st.trackSpeed = dir < 0 ? 19.5 + Math.random() * 4.0 : 22.0 + Math.random() * 4.0
          // Start cleanly just inside the approaching viaduct horizon (or curved exit tail!)
          const minZ = Math.max(prof.metroRunMinZ, -52)
          const maxZ = Math.min(prof.metroRunMaxZ, 58)
          if (maxZ - minZ < 24) {
            st.cooldown = 0.4
            return
          }
          st.leadZ = dir < 0 ? maxZ - 2.0 : minZ + 2.0
          st.active = true
        }
      }
      return
    }

    // 2. Advance train nose along the viaduct (true track speed minus road scroll along -Z!)
    if (dt > 0) {
      const dsTrack = st.dir * st.trackSpeed * dt
      st.leadZ = stepTrackZByArcLength(prof, st.leadZ, dsTrack, st.sStep) - worldScroll
    }

    // 3. Articulate all 4 cars independently along the exact straight / curved viaduct spline!
    //    When `dir > 0` (+Z forward), Car 0 is front lead, cars trail behind toward -Z (`trailSign = -1`).
    //    When `dir < 0` (-Z oncoming), Car 3 is front lead (flipped 180°), cars trail behind toward +Z (`trailSign = +1`).
    const trailSign = -st.dir
    let cursorZ = st.leadZ
    let anyCarVisible = false

    for (let k = 0; k < CAR_COUNT; k += 1) {
      const carIdx = st.dir > 0 ? k : CAR_COUNT - 1 - k
      const carObj = carRefs.current[carIdx]
      if (!carObj) continue

      const zCenter = cursorZ
      const zFront = stepTrackZByArcLength(prof, zCenter, st.dir * BOGIE_HALF_SPAN, st.sStep)
      const zRear = stepTrackZByArcLength(prof, zCenter, -st.dir * BOGIE_HALF_SPAN, st.sStep)

      sampleMetroTrackAtZ(prof, zFront, st.sA)
      sampleMetroTrackAtZ(prof, zRear, st.sB)

      const cx = 0.5 * (st.sA.x + st.sB.x)
      const cy = 0.5 * (st.sA.y + st.sB.y)
      const cz = 0.5 * (st.sA.z + st.sB.z)

      // Exact heading tangent along the straight OR curved steel rails!
      const rawYaw = Math.atan2(st.sA.x - st.sB.x, st.sA.z - st.sB.z)
      // `Metro_Car_Lead` faces +Z locally; rear lead car (index 3) is rotated 180° when moving +Z
      // and faces forward cleanly when moving -Z!
      const isLeadModelFlipped = (carIdx === 0 && st.dir < 0) || (carIdx === 3 && st.dir > 0)
      carObj.position.set(cx, cy, cz)
      carObj.rotation.set(0, rawYaw + (isLeadModelFlipped ? Math.PI : 0), 0)

      const inBounds =
        cz >= prof.metroRunMinZ - 8 &&
        cz <= prof.metroRunMaxZ + 8 &&
        st.sA.tailT <= 1.38 &&
        st.sB.tailT <= 1.38
      carObj.visible = inBounds
      if (inBounds) anyCarVisible = true

      cursorZ = stepTrackZByArcLength(prof, zCenter, trailSign * CAR_SPACING, st.sStep)
    }

    // Activate volumetric cyan headlight carpet ONLY on the currently leading cab!
    if (frontBeamRef.current) {
      frontBeamRef.current.visible = st.dir > 0
    }
    if (rearBeamRef.current) {
      rearBeamRef.current.visible = st.dir < 0
    }

    root.visible = anyCarVisible

    // Once the entire 4-car consist exits the viaduct corridor (straight or curved out into fog!), schedule next pass
    const pastEnd =
      (st.dir < 0 && cursorZ < prof.metroRunMinZ - 10) ||
      (st.dir > 0 && cursorZ > prof.metroRunMaxZ + 10) ||
      !anyCarVisible
    if (pastEnd && dt > 0) {
      st.active = false
      st.cooldown = 2.8 + Math.random() * 2.6
    }
  })

  if (!carModels) return null

  return (
    <group ref={rootRef} name="Christmas_Metro_Train" visible={false}>
      {carModels.map((model, idx) => (
        <group
          key={idx}
          ref={(el) => {
            carRefs.current[idx] = el
          }}
        >
          <primitive object={model} />
          {idx === 0 && (
            <mesh
              ref={frontBeamRef}
              geometry={beamGeo}
              material={beamMat}
              position={[0, 0.12, 7.25]}
            />
          )}
          {idx === 3 && (
            <mesh
              ref={rearBeamRef}
              geometry={beamGeo}
              material={beamMat}
              position={[0, 0.12, 7.25]}
            />
          )}
        </group>
      ))}
    </group>
  )
}

useGLTF.preload(ASSETS.models.metroTrain, DRACO_DECODER_PATH)
