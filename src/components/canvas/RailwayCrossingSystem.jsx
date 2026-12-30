import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import {
  pruneCrossingRuntimes,
  pruneCrossingTrainPassed,
  setCrossingRuntime,
  setCrossingTrainPassed,
  setLocalLightSlot,
  TRAIN_ROOF_Y,
  TRAIN_SIDE_HALF_Z,
  TRAIN_SIDE_HIT_MAX_Y,
} from '../../config/environments/biomes'
import { applyToonMaterials } from '../../utils/toonMaterial'
import { soundEngine } from '../../utils/soundEngine'

const CROSSING_POOL_SIZE = 2

// Complete 6-Car Bidirectional Blueprint Commuter Metro Train (`metro-train.glb`)
// scaled cleanly to 0.72x on the ground railway crossing:
//   - Body roof crown = 2.04m, HVAC top = 2.16m, width = 1.70m (spacious inside 4.20m gates!)
//   - Single Jump peaks at 1.70m (too low!); Double Jump peaks ~3.4m & Reindeer hurdle ~2.92m (cleanly clear!)
const GROUND_TRAIN_SCALE = 0.72
const TRAIN_CAR_COUNT = 6
const TRAIN_GANGWAY_COUNT = TRAIN_CAR_COUNT - 1
const TRAIN_CAR_SPACING = 7.42 * GROUND_TRAIN_SCALE // 5.342m -> ~32.2m full 6-car consist!
const TRAIN_CAR_COLLIDE_HALF_X = 3.72 * GROUND_TRAIN_SCALE // 2.68m half-length per car
const TRAIN_HALF_SPAN_X = ((TRAIN_CAR_COUNT - 1) * TRAIN_CAR_SPACING) * 0.5 // 13.356m from consist center to lead/rear axle
const TRAIN_RAIL_TOP_Y = 0.088
// Phase-locked train travel ratio (meters of train X travel per meter of road Z scroll):
// Centers the 32.1m 6-car train dead-center over the 3-lane road right between Reindeer & Santa
// so the ENTIRE road stays 100% blocked for BOTH Sleigh & Santa at ANY chase speed (2 -> 25 m/s)!
const TRAIN_CROSS_RATIO = 1.15

// Extended visibility horizons far beyond the 68m midnight fog wall so neither the crossing
// hardware nor ANY of the 6 train cars EVER vanish prematurely in plain sight!
const CROSSING_MIN_Z = -78
const CROSSING_MAX_Z = 84
const TRAIN_TRACK_MAX_X = 82

const GATE_OPEN_ANGLE = (82 * Math.PI) / 180
const GATE_CLOSED_ANGLE = 0

// Exact hinge pedestal locations matching `railway-crossing.blend` (spacious 4.20m gate corridor!)
const GATE_HINGES = [
  { x: -5.45, y: 0.78, z: -2.1, rotY: 0 },
  { x: -5.45, y: 0.78, z: 2.1, rotY: 0 },
  { x: 5.45, y: 0.78, z: -2.1, rotY: Math.PI },
  { x: 5.45, y: 0.78, z: 2.1, rotY: Math.PI },
]

const CROSSING_BEAM_VERT = /* glsl */ `
varying vec2 vUv;
varying float vCamDist;
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vCamDist = length(mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
}
`

const CROSSING_BEAM_FRAG = /* glsl */ `
uniform float uIntensity;
varying vec2 vUv;
varying float vCamDist;
void main() {
  float beam = clamp(vUv.y, 0.0, 1.0);
  float edgeX = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float cone = smoothstep(0.0, 0.55, edgeX) * pow(beam, 1.55);
  float fogFade = 1.0 - smoothstep(24.0, 64.0, vCamDist);
  vec3 col = mix(vec3(0.98, 0.65, 0.22), vec3(1.48, 1.34, 0.96), smoothstep(0.42, 1.0, beam));
  gl_FragColor = vec4(col, cone * 0.56 * fogFade * clamp(uIntensity, 0.0, 2.5));
}
`

const CROSSING_WINDOW_SPILL_FRAG = /* glsl */ `
uniform float uIntensity;
varying vec2 vUv;
varying float vCamDist;
void main() {
  // Warm golden passenger-window illumination cast across the snowy rails & asphalt crossing deck
  float ex = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float ez = 1.0 - abs(vUv.y * 2.0 - 1.0);
  float glow = pow(clamp(ex, 0.0, 1.0), 1.45) * smoothstep(0.0, 0.24, ez);
  float fogFade = 1.0 - smoothstep(24.0, 64.0, vCamDist);
  vec3 col = vec3(1.22, 0.82, 0.34);
  gl_FragColor = vec4(col, glow * 0.30 * fogFade * clamp(uIntensity, 0.0, 2.5));
}
`

/**
 * Ground-level Japanese winter Railway Crossing (`railway-crossing.glb`) & passing
 * 6-Car Bidirectional Christmas Commuter Metro Train (`metro-train.glb`) spawned
 * automatically on the dedicated 28m `crossing` biome between every pair of biomes.
 *
 * - Closed crossings (~72% chance, or forced via HUD "Train ->") smoothly lower all 4
 *   striped gate arms, flash alternating red Fumikiri lamps, and glide the full 6-car
 *   festive-wreath commuter train continuously from far horizon into midnight fog!
 * - Dynamic warm golden train illumination + pulsing crimson crossing lamp light bathe
 *   the jumping Reindeer, Sleigh, Santa, and snowy crossing deck as the train passes.
 */
export function RailwayCrossingSystem({
  roadProfileRef = null,
  santaPhysicsRef = null,
  cartZ = 0.6,
  playing = true,
  resetSeq = 0,
  cartSpeed = 6.0,
  liveTelemetryRef = null,
  timeScale = 1.0,
  enabled = true,
  trainGlowIntensity = 1.0,
  onSantaHit = null,
  onSantaDodged = null,
  onTrainWarningChange = null,
}) {
  const crossingGltf = useGLTF(ASSETS.models.railwayCrossing, DRACO_DECODER_PATH)
  const trainGltf = useGLTF(ASSETS.models.metroTrain, DRACO_DECODER_PATH)

  const poolModels = useMemo(() => {
    const srcBase = crossingGltf.scene.getObjectByName('Crossing_Base')
    const srcArm = crossingGltf.scene.getObjectByName('Crossing_GateArm')
    const srcLampA = crossingGltf.scene.getObjectByName('Crossing_Lamp_A')
    const srcLampB = crossingGltf.scene.getObjectByName('Crossing_Lamp_B')
    const srcLead = trainGltf.scene.getObjectByName('Metro_Car_Lead')
    const srcMidA = trainGltf.scene.getObjectByName('Metro_Car_MidA')
    const srcMidB = trainGltf.scene.getObjectByName('Metro_Car_MidB')
    const srcGangway = trainGltf.scene.getObjectByName('Metro_Gangway')
    if (!srcBase || !srcArm || !srcLead || !srcMidA || !srcMidB) return null

    const cloneClean = (src, disableCull = false) => {
      if (!src) return null
      const c = src.clone(true)
      c.position.set(0, 0, 0)
      c.rotation.set(0, 0, 0)
      c.scale.set(1, 1, 1)
      applyToonMaterials(c)
      if (disableCull) {
        c.traverse((obj) => {
          if (obj.isMesh) {
            obj.frustumCulled = false
          }
        })
      }
      return c
    }

    const carSources = [srcLead, srcMidA, srcMidB, srcMidB, srcMidA, srcLead]

    return Array.from({ length: CROSSING_POOL_SIZE }, () => ({
      base: cloneClean(srcBase, true),
      lampA: srcLampA ? cloneClean(srcLampA, true) : null,
      lampB: srcLampB ? cloneClean(srcLampB, true) : null,
      arms: GATE_HINGES.map(() => cloneClean(srcArm, true)),
      cars: carSources.map((src) => cloneClean(src, true)),
      gangways: Array.from({ length: TRAIN_GANGWAY_COUNT }, () => cloneClean(srcGangway, true)),
    }))
  }, [crossingGltf.scene, trainGltf.scene])

  const { beamGeo, spillGeo, beamMat, spillMat } = useMemo(() => {
    const bg = new THREE.PlaneGeometry(2.8, 8.2, 1, 1)
    bg.rotateX(-Math.PI / 2)

    const sg = new THREE.PlaneGeometry(4.4, 7.0, 1, 1)
    sg.rotateX(-Math.PI / 2)

    const bm = new THREE.ShaderMaterial({
      uniforms: { uIntensity: { value: 1.0 } },
      vertexShader: CROSSING_BEAM_VERT,
      fragmentShader: CROSSING_BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    })

    const sm = new THREE.ShaderMaterial({
      uniforms: { uIntensity: { value: 1.0 } },
      vertexShader: CROSSING_BEAM_VERT,
      fragmentShader: CROSSING_WINDOW_SPILL_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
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

  const slotGroupRefs = useRef([null, null])
  const armGroupRefs = useRef([
    [null, null, null, null],
    [null, null, null, null],
  ])
  const lampARefs = useRef([null, null])
  const lampBRefs = useRef([null, null])
  const trainGroupRefs = useRef([null, null])
  const trainCarRefs = useRef([
    Array.from({ length: TRAIN_CAR_COUNT }, () => null),
    Array.from({ length: TRAIN_CAR_COUNT }, () => null),
  ])
  const trainGangwayRefs = useRef([
    Array.from({ length: TRAIN_GANGWAY_COUNT }, () => null),
    Array.from({ length: TRAIN_GANGWAY_COUNT }, () => null),
  ])
  const sampleBeamRef = useRef(null)
  const sampleSpillRef = useRef(null)

  useEffect(() => {
    const val = Math.max(0, trainGlowIntensity)
    if (sampleBeamRef.current?.material?.uniforms?.uIntensity) {
      sampleBeamRef.current.material.uniforms.uIntensity.value = val
    }
    if (sampleSpillRef.current?.material?.uniforms?.uIntensity) {
      sampleSpillRef.current.material.uniforms.uIntensity.value = val
    }
  }, [trainGlowIntensity])

  const blinkClockRef = useRef(0)
  const lastWarningRef = useRef(false)
  const runtimeStateRef = useRef(new Map())
  const lastResetSeqRef = useRef(resetSeq)

  useEffect(() => {
    if (resetSeq === lastResetSeqRef.current) return
    lastResetSeqRef.current = resetSeq
    runtimeStateRef.current.clear()
    if (lastWarningRef.current) {
      lastWarningRef.current = false
      if (onTrainWarningChange) onTrainWarningChange(false)
    }
  }, [resetSeq, onTrainWarningChange])

  useFrame((_, rawDelta) => {
    if (!poolModels) return
    const prof = roadProfileRef?.current
    const dt = playing ? Math.min(rawDelta, 0.05) * timeScale : 0
    if (playing) {
      blinkClockRef.current += dt
    }

    const crossings = enabled && prof && prof.crossings ? prof.crossings : []
    const santaPhys = santaPhysicsRef?.current
    const rawSpd = liveTelemetryRef?.current ? liveTelemetryRef.current.cartSpeed : cartSpeed
    const speed = Math.max(2.0, rawSpd)
    const blinkA = Math.floor(blinkClockRef.current * 5.2) % 2 === 0
    const stateMap = runtimeStateRef.current

    if (stateMap.size > 4) {
      const liveIds = new Set(crossings.map((item) => item.id))
      for (const key of stateMap.keys()) {
        if (!liveIds.has(key)) stateMap.delete(key)
      }
      pruneCrossingTrainPassed(liveIds)
      pruneCrossingRuntimes(liveIds)
    }

    let warningActive = false
    let bestTrainLightDist = Infinity
    let trainLightPos = null
    let trainLightIntensity = 0
    let bestSignalDist = Infinity
    let signalLightPos = null
    let signalLightIntensity = 0
    let maxBellProx = 0
    let maxTrainProx = 0
    let trainPanAudio = 0
    let trainSpeedAudio = 10

    for (let sIdx = 0; sIdx < CROSSING_POOL_SIZE; sIdx += 1) {
      const slotGrp = slotGroupRefs.current[sIdx]
      if (!slotGrp) continue

      const c = crossings[sIdx]
      if (!c || c.z < CROSSING_MIN_Z || c.z > CROSSING_MAX_Z) {
        slotGrp.visible = false
        continue
      }

      let st = stateMap.get(c.id)
      if (!st) {
        st = {
          gateAngle: GATE_OPEN_ANGLE,
          trainPassed: false,
          trainHeadX: 0,
          hornPlayed: false,
          santaHit: false,
          santaCleared: false,
          runtime: {
            id: c.id,
            active: false,
            minX: 0,
            maxX: 0,
            roofY: TRAIN_ROOF_Y,
            z: c.z,
          },
        }
        stateMap.set(c.id, st)
      }

      slotGrp.visible = true
      slotGrp.position.set(0, c.y, c.z)

      // 1. Animate crossing gate boom arms (lower when CLOSED, raise smoothly back to 82° once the train clears!)
      const isClosingNow = c.closed && !st.trainPassed && c.z < 48 && c.z > -40
      const targetGateAngle = isClosingNow ? GATE_CLOSED_ANGLE : GATE_OPEN_ANGLE
      st.gateAngle += (targetGateAngle - st.gateAngle) * Math.min(1, Math.min(rawDelta, 0.05) * 6.5)

      const armRefs = armGroupRefs.current[sIdx]
      for (let gi = 0; gi < GATE_HINGES.length; gi += 1) {
        const armGrp = armRefs[gi]
        if (armGrp) {
          armGrp.rotation.z = st.gateAngle
        }
      }

      // 2. Alternating Fumikiri red warning signal lights when closed
      const lA = lampARefs.current[sIdx]
      const lB = lampBRefs.current[sIdx]
      if (lA) lA.visible = isClosingNow && blinkA
      if (lB) lB.visible = isClosingNow && !blinkA

      if (isClosingNow && Math.abs(c.z - cartZ) < bestSignalDist && Math.abs(c.z - cartZ) < 28) {
        bestSignalDist = Math.abs(c.z - cartZ)
        const pulse = 0.65 + 0.35 * Math.sin(blinkClockRef.current * 16.0)
        signalLightPos = [-5.8, c.y + 2.2, c.z + (blinkA ? -2.4 : 2.4)]
        signalLightIntensity = 3.2 * pulse
      }
      if (isClosingNow) {
        const bellDist = Math.abs(c.z - (cartZ - 2.0))
        if (bellDist < 36) {
          const prox = 1.0 - THREE.MathUtils.smoothstep(bellDist, 4, 36)
          if (prox > maxBellProx) maxBellProx = prox
        }
      }

      // 3. 6-Car Bidirectional Christmas Commuter Metro Train crossing left <-> right (`-X <-> +X`)!
      const trainGrp = trainGroupRefs.current[sIdx]
      if (!c.closed) {
        if (trainGrp) trainGrp.visible = false
        st.runtime.active = false
        setCrossingRuntime(c.id, st.runtime)
        continue
      }

      const santaZ = santaPhys ? santaPhys.z : cartZ - 5.5
      if (!st.trainPassed && c.z > santaZ - 1.2 && c.z < cartZ + 22.0) {
        warningActive = true
      }

      // Speed-invariant phase-locked crossing kinematics:
      //   - When crossing sits midway between Reindeer (`cartZ`) & Santa (`santaZ`), the 32.1m 6-car train
      //     is centered dead-on `X = 0` (spanning [-16m, +16m] across the 9.75m road).
      //   - Guarantees the train NEVER arrives early or leaves an empty road at ANY chase speed!
      const midChaseZ = 0.5 * (cartZ + santaZ)
      const trainSpeed = speed * TRAIN_CROSS_RATIO
      const trainCenterX = c.trainDir * (midChaseZ - c.z) * TRAIN_CROSS_RATIO
      st.trainHeadX = trainCenterX + c.trainDir * TRAIN_HALF_SPAN_X

      if (trainGrp) {
        const tailX = trainCenterX - c.trainDir * TRAIN_HALF_SPAN_X
        if (!st.trainPassed && ((c.trainDir > 0 && tailX > 7.5) || (c.trainDir < 0 && tailX < -7.5))) {
          st.trainPassed = true
          setCrossingTrainPassed(c.id, true)
        }
        // Keep the entire 6-car consist active smoothly from far horizon until its tail dissolves past ±82m fog!
        const headEntered =
          (c.trainDir > 0 && st.trainHeadX > -TRAIN_TRACK_MAX_X) ||
          (c.trainDir < 0 && st.trainHeadX < TRAIN_TRACK_MAX_X)
        const tailNotExited =
          (c.trainDir > 0 && tailX < TRAIN_TRACK_MAX_X) ||
          (c.trainDir < 0 && tailX > -TRAIN_TRACK_MAX_X)
        const trainOnScreen = headEntered && tailNotExited
        trainGrp.visible = trainOnScreen

        const minCarX = Math.min(st.trainHeadX, tailX)
        const maxCarX = Math.max(st.trainHeadX, tailX)
        st.runtime.active = trainOnScreen
        st.runtime.minX = minCarX - TRAIN_CAR_COLLIDE_HALF_X
        st.runtime.maxX = maxCarX + TRAIN_CAR_COLLIDE_HALF_X
        st.runtime.roofY = TRAIN_ROOF_Y
        st.runtime.z = c.z
        setCrossingRuntime(c.id, st.runtime)

        if (trainOnScreen) {
          const glideY = Math.sin(blinkClockRef.current * 24.0) * 0.004
          const forwardYaw = c.trainDir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5
          const carNodes = trainCarRefs.current[sIdx]

          for (let ci = 0; ci < TRAIN_CAR_COUNT; ci += 1) {
            const carNode = carNodes[ci]
            if (!carNode) continue
            const carX = st.trainHeadX - c.trainDir * ci * TRAIN_CAR_SPACING
            const isRearHalf = ci >= 3
            carNode.position.set(carX, TRAIN_RAIL_TOP_Y + glideY, 0)
            carNode.rotation.set(0, forwardYaw + (isRearHalf ? Math.PI : 0), 0)
            carNode.visible = Math.abs(carX) < TRAIN_TRACK_MAX_X
          }

          const gangNodes = trainGangwayRefs.current[sIdx]
          for (let gi = 0; gi < TRAIN_GANGWAY_COUNT; gi += 1) {
            const gNode = gangNodes[gi]
            if (!gNode) continue
            const gangX = st.trainHeadX - c.trainDir * (gi + 0.5) * TRAIN_CAR_SPACING
            gNode.position.set(gangX, TRAIN_RAIL_TOP_Y + glideY, 0)
            gNode.rotation.set(0, forwardYaw, 0)
            gNode.visible = Math.abs(gangX) < TRAIN_TRACK_MAX_X
          }

          // Track dynamic warm golden cabin/headlight illumination right where the train crosses the road
          const roadNearestX = THREE.MathUtils.clamp(0, minCarX, maxCarX)
          const distToChase = Math.hypot(roadNearestX, c.z - (cartZ - 2.0))

          // Continuous ground passing-train roar + stereo pan + approach air-horn blast!
          if (distToChase < 42) {
            const tProx = 1.0 - THREE.MathUtils.smoothstep(distToChase, 3, 42)
            if (tProx > maxTrainProx) {
              maxTrainProx = tProx
              const midX = 0.5 * (st.trainHeadX + tailX)
              trainPanAudio = THREE.MathUtils.clamp(midX / 18.0, -0.85, 0.85)
              trainSpeedAudio = trainSpeed
            }
          }
          if (!st.hornPlayed && playing && Math.abs(st.trainHeadX) < 26 && Math.abs(c.z - cartZ) < 36) {
            st.hornPlayed = true
            soundEngine.playTrainHorn(THREE.MathUtils.clamp(st.trainHeadX / 24.0, -0.75, 0.75), false)
          }
          if (distToChase < bestTrainLightDist && distToChase < 22) {
            bestTrainLightDist = distToChase
            const fade = 1.0 - THREE.MathUtils.smoothstep(distToChase, 6, 22)
            trainLightPos = [roadNearestX, c.y + 2.35, c.z]
            trainLightIntensity = 4.2 * fade
          }

          // 4. Santa vs. Passing Commuter Train — SIDE-IMPACT ONLY triggers Game Over!
          //    Landing on the train roof (`santaPhys.onTrain` or descending at `>= TRAIN_SIDE_HIT_MAX_Y`)
          //    lets Santa safely run across the train roof and jump right off it!
          if (santaPhys && !st.santaHit) {
            const dz = Math.abs(santaPhys.z - c.z)
            if (dz < TRAIN_SIDE_HALF_Z) {
              const overlapsTrain =
                santaPhys.x >= st.runtime.minX && santaPhys.x <= st.runtime.maxX
              const santaJumpY = santaPhys.jumpY || 0
              const safeOnOrAboveRoof =
                Boolean(santaPhys.onTrain) || santaJumpY >= TRAIN_SIDE_HIT_MAX_Y
              if (overlapsTrain && !safeOnOrAboveRoof && !santaPhys.invulnerable) {
                st.santaHit = true
                if (onSantaHit) {
                  onSantaHit({
                    type: 'train',
                    label: 'Commuter Express Train',
                  })
                }
              }
            } else if (!st.santaCleared && c.z < santaPhys.z - 1.35) {
              st.santaCleared = true
              if (onSantaDodged) onSantaDodged()
            }
          }
        }
      }
    }

    if (trainLightPos && trainLightIntensity > 0.02) {
      setLocalLightSlot(
        'crossingTrain',
        trainLightPos[0],
        trainLightPos[1],
        trainLightPos[2],
        0xffaa3d,
        trainLightIntensity * trainGlowIntensity,
        18,
      )
    } else {
      setLocalLightSlot('crossingTrain', 0, 0, 0, 0xffaa3d, 0, 18)
    }

    if (signalLightPos && signalLightIntensity > 0.02) {
      setLocalLightSlot(
        'crossingSignal',
        signalLightPos[0],
        signalLightPos[1],
        signalLightPos[2],
        0xff281c,
        signalLightIntensity * trainGlowIntensity,
        13,
      )
    } else {
      setLocalLightSlot('crossingSignal', 0, 0, 0, 0xff281c, 0, 13)
    }

    soundEngine.updateSpatialAmbience({
      crossingBellProx: maxBellProx,
      groundTrainProx: maxTrainProx,
      groundTrainPan: trainPanAudio,
      groundTrainSpeed: trainSpeedAudio,
    })

    if (onTrainWarningChange && warningActive !== lastWarningRef.current) {
      lastWarningRef.current = warningActive
      onTrainWarningChange(warningActive)
    }
  })

  if (!poolModels) return null

  return (
    <group name="Ground_Railway_Crossings">
      {poolModels.map((slot, sIdx) => (
        <group
          key={sIdx}
          ref={(el) => {
            slotGroupRefs.current[sIdx] = el
          }}
          visible={false}
        >
          <primitive object={slot.base} />

          {slot.lampA && (
            <group
              ref={(el) => {
                lampARefs.current[sIdx] = el
              }}
              visible={false}
            >
              <primitive object={slot.lampA} />
            </group>
          )}
          {slot.lampB && (
            <group
              ref={(el) => {
                lampBRefs.current[sIdx] = el
              }}
              visible={false}
            >
              <primitive object={slot.lampB} />
            </group>
          )}

          {GATE_HINGES.map((hinge, gi) => (
            <group key={gi} position={[hinge.x, hinge.y, hinge.z]} rotation={[0, hinge.rotY, 0]}>
              <group
                ref={(el) => {
                  armGroupRefs.current[sIdx][gi] = el
                }}
              >
                <primitive object={slot.arms[gi]} />
              </group>
            </group>
          ))}

          <group
            ref={(el) => {
              trainGroupRefs.current[sIdx] = el
            }}
            visible={false}
          >
            {slot.cars.map((carModel, ci) => (
              <group
                key={`car-${ci}`}
                ref={(el) => {
                  trainCarRefs.current[sIdx][ci] = el
                }}
                scale={[GROUND_TRAIN_SCALE, GROUND_TRAIN_SCALE, GROUND_TRAIN_SCALE]}
              >
                <primitive object={carModel} />
                <mesh
                  ref={sIdx === 0 && ci === 0 ? sampleSpillRef : null}
                  geometry={spillGeo}
                  material={spillMat}
                  position={[0, 0.04, 0]}
                  frustumCulled={false}
                  renderOrder={2}
                />
                {ci === 0 && (
                  <mesh
                    ref={sIdx === 0 ? sampleBeamRef : null}
                    geometry={beamGeo}
                    material={beamMat}
                    position={[0, 0.14, 7.8]}
                    frustumCulled={false}
                    renderOrder={2}
                  />
                )}
              </group>
            ))}
            {slot.gangways.map(
              (gModel, gi) =>
                gModel && (
                  <group
                    key={`gangway-${gi}`}
                    ref={(el) => {
                      trainGangwayRefs.current[sIdx][gi] = el
                    }}
                    scale={[GROUND_TRAIN_SCALE, GROUND_TRAIN_SCALE, GROUND_TRAIN_SCALE]}
                  >
                    <primitive object={gModel} />
                  </group>
                ),
            )}
          </group>
        </group>
      ))}
    </group>
  )
}

useGLTF.preload(ASSETS.models.railwayCrossing, DRACO_DECODER_PATH)
useGLTF.preload(ASSETS.models.metroTrain, DRACO_DECODER_PATH)
