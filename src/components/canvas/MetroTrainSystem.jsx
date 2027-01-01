import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { sampleMetroTrackAtZ } from '../../config/environments/biomes'
import { applyToonMaterials } from '../../utils/toonMaterial'
import { soundEngine } from '../../utils/soundEngine'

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
uniform float uIntensity;
varying vec2 vUv;
varying float vCamDist;
void main() {
  // Warm golden commuter headlight beam (vUv.y = 1.0 at nose headlights -> 0.0 forward along rail bed)
  float beam = clamp(vUv.y, 0.0, 1.0);
  float edgeX = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float cone = smoothstep(0.0, 0.55, edgeX) * pow(beam, 1.55);
  float fogFade = 1.0 - smoothstep(24.0, 64.0, vCamDist);
  vec3 col = mix(vec3(0.98, 0.65, 0.22), vec3(1.45, 1.32, 0.96), smoothstep(0.42, 1.0, beam));
  gl_FragColor = vec4(col, cone * 0.58 * fogFade * clamp(uIntensity, 0.0, 2.5));
}
`

const WINDOW_SPILL_FRAG = /* glsl */ `
uniform float uIntensity;
varying vec2 vUv;
varying float vCamDist;
void main() {
  // Warm golden passenger-window glow spilling softly onto the elevated viaduct snow & rails
  float ex = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float ez = 1.0 - abs(vUv.y * 2.0 - 1.0);
  float glow = pow(clamp(ex, 0.0, 1.0), 1.45) * smoothstep(0.0, 0.24, ez);
  float fogFade = 1.0 - smoothstep(24.0, 64.0, vCamDist);
  vec3 col = vec3(1.18, 0.80, 0.34);
  gl_FragColor = vec4(col, glow * 0.24 * fogFade * clamp(uIntensity, 0.0, 2.5));
}
`

/**
 * Step `z` along the elevated Metro viaduct curve by exact arc-length `ds`
 * (signed: positive moves toward +Z, negative toward -Z) using 2-stage midpoint
 * integration so all 6 coupled carriages & 5 articulated gangways maintain exact
 * spacing around straight and 30.7° curved viaduct bends!
 */
function stepTrackZByArcLength(profile, startZ, ds, scratch, runId = null) {
  sampleMetroTrackAtZ(profile, startZ, scratch, runId)
  const speed0 = Math.hypot(1, scratch.dxdz)
  const midZ = startZ + (ds * 0.5) / speed0
  sampleMetroTrackAtZ(profile, midZ, scratch, runId)
  const speedMid = Math.hypot(1, scratch.dxdz)
  return startZ + ds / speedMid
}

/**
 * Articulated 6-Car Bidirectional Christmas Commuter Metro Train (`metro-train.glb`)
 * streaking overhead along the elevated Metro viaduct during the chase, smoothly
 * articulating all 6 carriages (`Lead`, `MidA`, `MidB`, `MidB`, `MidA`, `Lead`)
 * and all 5 ribbed accordion gangways all the way past the 68m midnight fog horizon!
 */
export function MetroTrainSystem({
  roadProfileRef = null,
  playing = true,
  scrolling = true,
  cartSpeed = 6.0,
  liveTelemetryRef = null,
  timeScale = 1.0,
  visible = true,
  trainGlowIntensity = 1.0,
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
      // Never frustum-cull individual articulated cars at widescreen/curve edges!
      c.traverse((obj) => {
        if (obj.isMesh) {
          obj.frustumCulled = false
        }
      })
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

  const { beamGeo, spillGeo, beamMat, spillMat } = useMemo(() => {
    const bg = new THREE.PlaneGeometry(2.85, 8.2, 1, 1)
    bg.rotateX(-Math.PI / 2)

    const sg = new THREE.PlaneGeometry(3.6, 6.8, 1, 1)
    sg.rotateX(-Math.PI / 2)

    const bm = new THREE.ShaderMaterial({
      uniforms: { uIntensity: { value: 1.0 } },
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    })

    const sm = new THREE.ShaderMaterial({
      uniforms: { uIntensity: { value: 1.0 } },
      vertexShader: BEAM_VERT,
      fragmentShader: WINDOW_SPILL_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    })

    return { beamGeo: bg, spillGeo: sg, beamMat: bm, spillMat: sm }
  }, [])

  useEffect(() => {
    return () => {
      beamGeo.dispose()
      spillGeo.dispose()
      beamMat.dispose()
      spillMat.dispose()
    }
  }, [beamGeo, spillGeo, beamMat, spillMat])

  const rootRef = useRef(null)
  const carRefs = useRef(Array.from({ length: CAR_COUNT }, () => null))
  const gangwayRefs = useRef(Array.from({ length: GANGWAY_COUNT }, () => null))
  const frontBeamRef = useRef(null)
  const rearBeamRef = useRef(null)
  const spillMeshRefs = useRef(Array.from({ length: CAR_COUNT }, () => null))

  useEffect(() => {
    const val = Math.max(0, trainGlowIntensity)
    if (frontBeamRef.current?.material?.uniforms?.uIntensity) {
      frontBeamRef.current.material.uniforms.uIntensity.value = val
    }
    if (rearBeamRef.current?.material?.uniforms?.uIntensity) {
      rearBeamRef.current.material.uniforms.uIntensity.value = val
    }
    const firstSpill = spillMeshRefs.current[0]
    if (firstSpill?.material?.uniforms?.uIntensity) {
      firstSpill.material.uniforms.uIntensity.value = val
    }
  }, [trainGlowIntensity])

  const stateRef = useRef({
    active: false,
    activeRunId: null,
    hasBeenVisible: false,
    dir: -1, // -1: rushing overhead from +Z toward Santa; +1: overtaking from behind toward +Z
    leadZ: 0,
    trackSpeed: 21.0,
    cooldown: 0.25,
    nextDir: -1,
    hornPlayed: false,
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

    // Never render or dispatch a Metro train unless the Metro viaduct GLB batches are mounted AND an active Metro run exists!
    const runs = prof?.metroRuns
    if (!visible || !prof || !prof.hasMetro || !prof.metroBatchesReady || !runs || runs.length === 0) {
      root.visible = false
      st.active = false
      st.activeRunId = null
      st.hasBeenVisible = false
      st.cooldown = 0.2
      soundEngine.updateSpatialAmbience({ metroTrainProx: 0 })
      return
    }

    const dt = playing ? Math.min(rawDelta, 0.05) * timeScale : 0
    const liveSpd = liveTelemetryRef?.current ? liveTelemetryRef.current.cartSpeed : cartSpeed
    const worldScroll = scrolling && playing ? Math.max(0, liveSpd) * dt : 0

    // 1. Dispatch a passing 6-car Christmas Metro Train cleanly locked onto ONE contiguous non-linger Metro run!
    if (!st.active) {
      root.visible = false
      let dispatchRun = null
      for (let i = 0; i < runs.length; i += 1) {
        if (!runs[i].lingerOnly) {
          dispatchRun = runs[i]
          break
        }
      }
      if (playing && dispatchRun) {
        st.cooldown -= dt
        if (st.cooldown <= 0) {
          const dir = st.nextDir
          st.nextDir = -dir
          st.dir = dir
          // Ensure overtaking (`dir > 0`) trains ALWAYS keep a brisk relative speed (`>= 18 m/s`) past Santa
          // so every Metro visit gets a reliable, exciting overhead train pass + roar & horn!
          st.trackSpeed =
            dir < 0
              ? 19.5 + Math.random() * 4.0
              : Math.max(24.0, liveSpd + 18.0) + Math.random() * 3.5
          // Spawn strictly inside the actual viaduct run span (just outside fog/screen edges)
          const minZ = Math.max(dispatchRun.minZ + 3.0, -68)
          const maxZ = Math.min(dispatchRun.maxZ - 3.0, 62)
          if (maxZ - minZ < 24) {
            st.cooldown = 0.35
            return
          }
          st.leadZ = dir < 0 ? maxZ : minZ
          st.activeRunId = dispatchRun.runId
          st.hasBeenVisible = false
          st.hornPlayed = false
          st.active = true
        }
      }
      soundEngine.updateSpatialAmbience({ metroTrainProx: 0 })
      return
    }

    // Verify our locked contiguous Metro run is still rendered (never jump across a gap to another run!)
    let activeRun = null
    for (let i = 0; i < runs.length; i += 1) {
      if (runs[i].runId === st.activeRunId) {
        activeRun = runs[i]
        break
      }
    }
    if (!activeRun) {
      root.visible = false
      st.active = false
      st.activeRunId = null
      st.hasBeenVisible = false
      st.cooldown = 0.4
      soundEngine.updateSpatialAmbience({ metroTrainProx: 0 })
      return
    }

    // 2. Advance train lead cab along our locked viaduct run (true track speed minus road scroll along -Z)
    if (dt > 0) {
      const dsTrack = st.dir * st.trackSpeed * dt
      st.leadZ = stepTrackZByArcLength(prof, st.leadZ, dsTrack, st.sStep, st.activeRunId) - worldScroll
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
      const zFront = stepTrackZByArcLength(prof, zCenter, st.dir * BOGIE_HALF_SPAN, st.sStep, st.activeRunId)
      const zRear = stepTrackZByArcLength(prof, zCenter, -st.dir * BOGIE_HALF_SPAN, st.sStep, st.activeRunId)

      sampleMetroTrackAtZ(prof, zFront, st.sA, st.activeRunId)
      sampleMetroTrackAtZ(prof, zRear, st.sB, st.activeRunId)

      const cx = 0.5 * (st.sA.x + st.sB.x)
      const cy = 0.5 * (st.sA.y + st.sB.y)
      const cz = 0.5 * (st.sA.z + st.sB.z)

      const rawYaw = Math.atan2(st.sA.x - st.sB.x, st.sA.z - st.sB.z)
      const isRearHalf = k >= 3
      carObj.position.set(cx, cy, cz)
      carObj.rotation.set(0, rawYaw + (isRearHalf ? Math.PI : 0), 0)

      // Strict bridge-presence check: BOTH front & rear bogies MUST sit on actual rendered viaduct rails!
      const inBounds =
        st.sA.onTrack &&
        st.sB.onTrack &&
        st.sA.tailT <= 4.38 &&
        st.sB.tailT <= 4.38
      carObj.visible = inBounds
      slotPos.x = cx
      slotPos.y = cy
      slotPos.z = cz
      slotPos.vis = inBounds
      if (inBounds) anyCarVisible = true

      cursorZ = stepTrackZByArcLength(prof, zCenter, trailSign * CAR_SPACING, st.sStep, st.activeRunId)
    }

    if (anyCarVisible) {
      st.hasBeenVisible = true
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

    // Feed live elevated 6-car Metro train roar & traction hum proximity into spatial ambience!
    if (anyCarVisible) {
      let nearestDist = Infinity
      let nearestX = -8.4
      for (let k = 0; k < CAR_COUNT; k += 1) {
        const cp = st.carPos[k]
        if (!cp.vis) continue
        const d = Math.hypot(cp.x * 0.55, cp.z)
        if (d < nearestDist) {
          nearestDist = d
          nearestX = cp.x
        }
      }
      const mProx = nearestDist < 54 ? 1.0 - THREE.MathUtils.smoothstep(nearestDist, 4, 54) : 0
      const mPan = THREE.MathUtils.clamp(nearestX / 16.0, -0.75, 0.35)
      soundEngine.updateSpatialAmbience({
        metroTrainProx: mProx,
        metroTrainPan: mPan,
        metroTrainSpeed: st.trackSpeed,
      })
      if (!st.hornPlayed && playing && nearestDist < 30) {
        st.hornPlayed = true
        soundEngine.playTrainHorn(mPan, true)
      }
    } else {
      soundEngine.updateSpatialAmbience({ metroTrainProx: 0 })
    }

    // Wait until the entire 6-car tail (`cursorZ`) has cleared our locked viaduct run before resetting!
    const exitMinZ = Math.max(activeRun.minZ - 2, -98)
    const exitMaxZ = Math.min(activeRun.maxZ + 2, 98)
    const pastEnd =
      (st.dir < 0 && cursorZ < exitMinZ) ||
      (st.dir > 0 && cursorZ > exitMaxZ) ||
      (st.hasBeenVisible && !anyCarVisible)
    if (pastEnd && dt > 0) {
      st.active = false
      st.activeRunId = null
      st.hasBeenVisible = false
      st.cooldown = 1.6 + Math.random() * 1.4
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
          <mesh
            ref={(el) => {
              spillMeshRefs.current[idx] = el
            }}
            geometry={spillGeo}
            material={spillMat}
            position={[0, 0.12, 0]}
            frustumCulled={false}
            renderOrder={2}
          />
          {idx === 0 && (
            <mesh
              ref={frontBeamRef}
              geometry={beamGeo}
              material={beamMat}
              position={[0, 0.14, 7.85]}
              frustumCulled={false}
              renderOrder={2}
            />
          )}
          {idx === CAR_COUNT - 1 && (
            <mesh
              ref={rearBeamRef}
              geometry={beamGeo}
              material={beamMat}
              position={[0, 0.14, 7.85]}
              frustumCulled={false}
              renderOrder={2}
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
