import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { sampleMetroTrackAtZ } from '../../config/environments/biomes'
import { applyToonMaterials } from '../../utils/toonMaterial'

// Complete 6-Car Bidirectional Commuter Metro Configuration (Cars 1-6 + 5 Articulated Gangways)
const CAR_COUNT = 6
const GANGWAY_COUNT = CAR_COUNT - 1
const CAR_SPACING = 7.42 // Exact center-to-center arc-length coupling spacing matching `metro-train.blend`
const BOGIE_HALF_SPAN = 2.18 // Front/rear bogie half-span for crisp 30.7° viaduct curve tangency

const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
varying float vCamDist;
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vCamDist = length(mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
}
`

const BEAM_FRAG = /* glsl */ `
varying vec2 vUv;
varying float vCamDist;
void main() {
  // Warm golden commuter headlight beam (vUv.y = 1.0 at nose headlights -> 0.0 forward along rail bed)
  float beam = clamp(vUv.y, 0.0, 1.0);
  float edgeX = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float cone = smoothstep(0.0, 0.55, edgeX) * pow(beam, 1.6);
  float fogFade = 1.0 - smoothstep(24.0, 64.0, vCamDist);
  vec3 col = mix(vec3(0.97, 0.66, 0.24), vec3(1.0, 0.95, 0.76), smoothstep(0.45, 1.0, beam));
  gl_FragColor = vec4(col, cone * 0.52 * fogFade);
}
`

/**
 * Step `z` along the elevated Metro viaduct curve by exact arc-length `ds`
 * (signed: positive moves toward +Z, negative toward -Z) using 2-stage midpoint
 * integration so all 6 coupled carriages & 5 articulated gangways maintain exact
 * spacing around straight and 30.7° curved viaduct bends!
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
 * Articulated 6-Car Bidirectional Christmas Commuter Metro Train (`metro-train.glb`)
 * streaking overhead along the elevated Metro viaduct during the chase, smoothly
 * articulating all 6 carriages (`Lead`, `MidA`, `MidB`, `MidB`, `MidA`, `Lead`)
 * and all 5 ribbed accordion gangways around both `CurveEnter` and `CurveExit` bends!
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

  const consistModels = useMemo(() => {
    const srcLead = scene.getObjectByName('Metro_Car_Lead')
    const srcMidA = scene.getObjectByName('Metro_Car_MidA')
    const srcMidB = scene.getObjectByName('Metro_Car_MidB')
    const srcGangway = scene.getObjectByName('Metro_Gangway')
    if (!srcLead || !srcMidA || !srcMidB) return null

    const clonePart = (src) => {
      if (!src) return null
      const c = src.clone(true)
      c.position.set(0, 0, 0)
      c.rotation.set(0, 0, 0)
      c.scale.set(1, 1, 1)
      applyToonMaterials(c)
      return c
    }

    // Complete 6-Car Symmetrical Blueprint Consist:
    // Car 1 (Lead), Car 2 (MidA), Car 3 (MidB), Car 4 (MidB), Car 5 (MidA), Car 6 (Rear Lead)
    const cars = [
      clonePart(srcLead),
      clonePart(srcMidA),
      clonePart(srcMidB),
      clonePart(srcMidB),
      clonePart(srcMidA),
      clonePart(srcLead),
    ]
    const gangways = Array.from({ length: GANGWAY_COUNT }, () => clonePart(srcGangway))
    return { cars, gangways }
  }, [scene])

  const beamGeo = useMemo(() => {
    const g = new THREE.PlaneGeometry(2.75, 7.8, 1, 1)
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
        toneMapped: false,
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
  const carRefs = useRef(Array.from({ length: CAR_COUNT }, () => null))
  const gangwayRefs = useRef(Array.from({ length: GANGWAY_COUNT }, () => null))
  const frontBeamRef = useRef(null)
  const rearBeamRef = useRef(null)

  const stateRef = useRef({
    active: false,
    dir: -1, // -1: rushing overhead from +Z toward Santa; +1: overtaking from behind toward +Z
    leadZ: 0,
    trackSpeed: 21.0,
    cooldown: 0.45,
    nextDir: -1,
    carPos: Array.from({ length: CAR_COUNT }, () => ({ x: 0, y: 0, z: 0, vis: false })),
    sA: { x: -8.4, y: 4.8, z: 0, dxdz: 0, onTrack: false, tailT: 0 },
    sB: { x: -8.4, y: 4.8, z: 0, dxdz: 0, onTrack: false, tailT: 0 },
    sStep: { x: -8.4, y: 4.8, z: 0, dxdz: 0, onTrack: false, tailT: 0 },
  })

  useFrame((_, rawDelta) => {
    const root = rootRef.current
    if (!root || !consistModels) return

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

    // 1. Dispatch a passing 6-car Christmas Metro Train cleanly whenever Metro track is visible!
    if (!st.active) {
      root.visible = false
      if (playing) {
        st.cooldown -= dt
        if (st.cooldown <= 0) {
          const dir = st.nextDir
          st.nextDir = -dir
          st.dir = dir
          st.trackSpeed = dir < 0 ? 19.5 + Math.random() * 4.0 : 22.0 + Math.random() * 4.0
          const minZ = Math.max(prof.metroRunMinZ + 4.0, -78)
          const maxZ = Math.min(prof.metroRunMaxZ - 4.0, 82)
          if (maxZ - minZ < 28) {
            st.cooldown = 0.4
            return
          }
          st.leadZ = dir < 0 ? maxZ : minZ
          st.active = true
        }
      }
      return
    }

    // 2. Advance train lead cab along the viaduct (true track speed minus road scroll along -Z)
    if (dt > 0) {
      const dsTrack = st.dir * st.trackSpeed * dt
      st.leadZ = stepTrackZByArcLength(prof, st.leadZ, dsTrack, st.sStep) - worldScroll
    }

    // 3. Articulate all 6 cars independently along the exact straight / curved viaduct spline!
    //    Bidirectional symmetry: front half (`k = 0, 1, 2`) aligns with heading `rawYaw`;
    //    rear mirrored half (`k = 3, 4, 5`) rotates `rawYaw + Math.PI` so Car 6 is an exact trailing cab!
    const trailSign = -st.dir
    let cursorZ = st.leadZ
    let anyCarVisible = false

    for (let k = 0; k < CAR_COUNT; k += 1) {
      const carIdx = st.dir > 0 ? k : CAR_COUNT - 1 - k
      const carObj = carRefs.current[carIdx]
      const slotPos = st.carPos[k]
      if (!carObj) continue

      const zCenter = cursorZ
      const zFront = stepTrackZByArcLength(prof, zCenter, st.dir * BOGIE_HALF_SPAN, st.sStep)
      const zRear = stepTrackZByArcLength(prof, zCenter, -st.dir * BOGIE_HALF_SPAN, st.sStep)

      sampleMetroTrackAtZ(prof, zFront, st.sA)
      sampleMetroTrackAtZ(prof, zRear, st.sB)

      const cx = 0.5 * (st.sA.x + st.sB.x)
      const cy = 0.5 * (st.sA.y + st.sB.y)
      const cz = 0.5 * (st.sA.z + st.sB.z)

      const rawYaw = Math.atan2(st.sA.x - st.sB.x, st.sA.z - st.sB.z)
      const isRearHalf = k >= 3
      carObj.position.set(cx, cy, cz)
      carObj.rotation.set(0, rawYaw + (isRearHalf ? Math.PI : 0), 0)

      const inBounds =
        cz >= prof.metroRunMinZ - 8 &&
        cz <= prof.metroRunMaxZ + 8 &&
        st.sA.tailT <= 4.3 &&
        st.sB.tailT <= 4.3
      carObj.visible = inBounds
      slotPos.x = cx
      slotPos.y = cy
      slotPos.z = cz
      slotPos.vis = inBounds
      if (inBounds) anyCarVisible = true

      cursorZ = stepTrackZByArcLength(prof, zCenter, trailSign * CAR_SPACING, st.sStep)
    }

    // 4. Bridge all 5 ribbed accordion articulated gangways at the exact curved midpoint between adjacent cars!
    for (let g = 0; g < GANGWAY_COUNT; g += 1) {
      const gObj = gangwayRefs.current[g]
      if (!gObj) continue
      const p0 = st.carPos[g]
      const p1 = st.carPos[g + 1]
      const gVis = p0.vis && p1.vis
      gObj.visible = gVis
      if (!gVis) continue
      gObj.position.set(0.5 * (p0.x + p1.x), 0.5 * (p0.y + p1.y), 0.5 * (p0.z + p1.z))
      gObj.rotation.set(0, Math.atan2(p0.x - p1.x, p0.z - p1.z), 0)
    }

    // Activate warm golden volumetric headlight carpet ONLY on the currently leading cab!
    if (frontBeamRef.current) {
      frontBeamRef.current.visible = st.dir > 0
    }
    if (rearBeamRef.current) {
      rearBeamRef.current.visible = st.dir < 0
    }

    root.visible = anyCarVisible

    const pastEnd =
      (st.dir < 0 && cursorZ < prof.metroRunMinZ - 10) ||
      (st.dir > 0 && cursorZ > prof.metroRunMaxZ + 10) ||
      !anyCarVisible
    if (pastEnd && dt > 0) {
      st.active = false
      st.cooldown = 2.8 + Math.random() * 2.6
    }
  })

  if (!consistModels) return null

  return (
    <group ref={rootRef} name="Christmas_Metro_Train" visible={false}>
      {consistModels.cars.map((model, idx) => (
        <group
          key={`car-${idx}`}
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
              position={[0, 0.14, 7.65]}
            />
          )}
          {idx === CAR_COUNT - 1 && (
            <mesh
              ref={rearBeamRef}
              geometry={beamGeo}
              material={beamMat}
              position={[0, 0.14, 7.65]}
            />
          )}
        </group>
      ))}
      {consistModels.gangways.map(
        (gModel, gIdx) =>
          gModel && (
            <group
              key={`gangway-${gIdx}`}
              ref={(el) => {
                gangwayRefs.current[gIdx] = el
              }}
            >
              <primitive object={gModel} />
            </group>
          ),
      )}
    </group>
  )
}

useGLTF.preload(ASSETS.models.metroTrain, DRACO_DECODER_PATH)
