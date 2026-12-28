import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { applyToonMaterials } from '../../utils/toonMaterial'

const CROSSING_POOL_SIZE = 2
const TRAIN_CAR_COUNT = 8 // 1 Stylized Steam Loco + 7 Glowing Passenger Coaches (~52m consist!)
const TRAIN_CAR_SPACING = 6.5
const TRAIN_RAIL_TOP_Y = 0.06
const TRAIN_CLEAR_HEIGHT = 1.92 // Single Jump peaks at 1.70m (too low!); Double Jump peaks ~3.4m (clears!)

const GATE_OPEN_ANGLE = (82 * Math.PI) / 180
const GATE_CLOSED_ANGLE = 0

// Exact hinge pedestal locations matching `railway-crossing.blend` (Three.js Y-up: z = -y_blender)
const GATE_HINGES = [
  { x: -5.42, y: 0.78, z: -1.82, rotY: 0 },
  { x: -5.42, y: 0.78, z: 1.82, rotY: 0 },
  { x: 5.42, y: 0.78, z: -1.82, rotY: Math.PI },
  { x: 5.42, y: 0.78, z: 1.82, rotY: Math.PI },
]

/**
 * Ground-level Japanese winter Railway Crossing (`railway-crossing.glb`) & passing
 * vintage Polar-Express Christmas Steam Train (`steam-train.glb`) spawned automatically
 * at every biome boundary seam (`City -> Bamboo`, `Bamboo -> River`, `Metro -> Shrine`, etc.).
 *
 * - Closed crossings (~72% chance, or forced via HUD "Train ->") smoothly lower all 4
 *   striped gate arms, flash alternating red Fumikiri lamps, and send a 6-car steam train
 *   roaring left-to-right or right-to-left right across all 3 road lanes!
 * - Santa must Double-Jump (`Space` x2) to clear the 2.65m tall steam train; Reindeer + Cart
 *   automatically perform their flying-reindeer leap right over the train!
 */
export function RailwayCrossingSystem({
  roadProfileRef = null,
  santaPhysicsRef = null,
  cartZ = 0.6,
  playing = true,
  cartSpeed = 6.0,
  timeScale = 1.0,
  enabled = true,
  onSantaHit = null,
  onSantaDodged = null,
  onTrainWarningChange = null,
}) {
  const crossingGltf = useGLTF(ASSETS.models.railwayCrossing, DRACO_DECODER_PATH)
  const trainGltf = useGLTF(ASSETS.models.steamTrain, DRACO_DECODER_PATH)

  const poolModels = useMemo(() => {
    const srcBase = crossingGltf.scene.getObjectByName('Crossing_Base')
    const srcArm = crossingGltf.scene.getObjectByName('Crossing_GateArm')
    const srcLampA = crossingGltf.scene.getObjectByName('Crossing_Lamp_A')
    const srcLampB = crossingGltf.scene.getObjectByName('Crossing_Lamp_B')
    const srcLoco = trainGltf.scene.getObjectByName('Steam_Loco')
    const srcCoach = trainGltf.scene.getObjectByName('Steam_Coach')
    if (!srcBase || !srcArm || !srcLoco || !srcCoach) return null

    const cloneClean = (src) => {
      const c = src.clone(true)
      c.position.set(0, 0, 0)
      c.rotation.set(0, 0, 0)
      c.scale.set(1, 1, 1)
      applyToonMaterials(c)
      return c
    }

    return Array.from({ length: CROSSING_POOL_SIZE }, () => ({
      base: cloneClean(srcBase),
      lampA: srcLampA ? cloneClean(srcLampA) : null,
      lampB: srcLampB ? cloneClean(srcLampB) : null,
      arms: GATE_HINGES.map(() => cloneClean(srcArm)),
      cars: Array.from({ length: TRAIN_CAR_COUNT }, (_, ci) =>
        cloneClean(ci === 0 ? srcLoco : srcCoach),
      ),
    }))
  }, [crossingGltf.scene, trainGltf.scene])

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

  const blinkClockRef = useRef(0)
  const lastWarningRef = useRef(false)
  const runtimeStateRef = useRef(new Map())

  useFrame((_, rawDelta) => {
    if (!poolModels) return
    const prof = roadProfileRef?.current
    const dt = playing ? Math.min(rawDelta, 0.05) * timeScale : 0
    if (playing) {
      blinkClockRef.current += dt
    }

    const crossings = enabled && prof && prof.crossings ? prof.crossings : []
    const santaPhys = santaPhysicsRef?.current
    const speed = Math.max(2.0, cartSpeed)
    const blinkA = Math.floor(blinkClockRef.current * 5.2) % 2 === 0
    const stateMap = runtimeStateRef.current

    // Prune retired crossing states so the map stays tiny (<= 2 entries)
    if (stateMap.size > 4) {
      const liveIds = new Set(crossings.map((item) => item.id))
      for (const key of stateMap.keys()) {
        if (!liveIds.has(key)) stateMap.delete(key)
      }
    }

    let warningActive = false

    for (let sIdx = 0; sIdx < CROSSING_POOL_SIZE; sIdx += 1) {
      const slotGrp = slotGroupRefs.current[sIdx]
      if (!slotGrp) continue

      const c = crossings[sIdx]
      if (!c || c.z < -26 || c.z > 64) {
        slotGrp.visible = false
        continue
      }

      let st = stateMap.get(c.id)
      if (!st) {
        st = {
          gateAngle: GATE_OPEN_ANGLE,
          trainStarted: false,
          trainHeadX: 0,
          santaHit: false,
          santaCleared: false,
        }
        stateMap.set(c.id, st)
      }

      slotGrp.visible = true
      slotGrp.position.set(0, c.y, c.z)

      // 1. Animate crossing gate boom arms (lower smoothly to 0° when CLOSED, raised 82° when OPEN)
      const isClosingNow = c.closed && c.z < 42 && c.z > -18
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

      // 3. Vintage Polar-Express Christmas Steam Train crossing left <-> right (`-X <-> +X`)!
      const trainGrp = trainGroupRefs.current[sIdx]
      if (!c.closed) {
        if (trainGrp) trainGrp.visible = false
        continue
      }

      // Trigger approaching warning badge for Santa (`Train! Space x2`)
      const santaZ = santaPhys ? santaPhys.z : cartZ - 5.5
      if (c.z > santaZ - 1.2 && c.z < cartZ + 22.0) {
        warningActive = true
      }

      // Timed launch so the steaming locomotive roars across the road right ahead of the cart
      // and the 6-car glowing consist spans all 3 lanes through BOTH the Cart jump AND Santa's double jump!
      const launchLeadZ = Math.max(16.0, speed * 2.85)
      if (!st.trainStarted && c.z <= cartZ + launchLeadZ) {
        st.trainStarted = true
        // Start slightly nearer if crossing spawned close (e.g. instant HUD "Train ->" click!)
        const distRemaining = Math.max(6.0, c.z - cartZ)
        const startOffset = Math.min(23.0, Math.max(11.5, distRemaining * 1.15))
        st.trainHeadX = -c.trainDir * startOffset
      }

      if (!st.trainStarted) {
        if (trainGrp) trainGrp.visible = false
        continue
      }

      const trainSpeed = Math.max(9.8, speed * 1.68)
      if (dt > 0) {
        st.trainHeadX += c.trainDir * trainSpeed * dt
      }

      if (trainGrp) {
        const tailX = st.trainHeadX - c.trainDir * (TRAIN_CAR_COUNT - 1) * TRAIN_CAR_SPACING
        const trainOnScreen =
          (c.trainDir > 0 && tailX < 42) || (c.trainDir < 0 && tailX > -42)
        trainGrp.visible = trainOnScreen

        if (trainOnScreen) {
          const chugY = Math.sin(blinkClockRef.current * 26.0) * 0.012
          const carNodes = trainCarRefs.current[sIdx]
          for (let ci = 0; ci < TRAIN_CAR_COUNT; ci += 1) {
            const carNode = carNodes[ci]
            if (!carNode) continue
            const carX = st.trainHeadX - c.trainDir * ci * TRAIN_CAR_SPACING
            carNode.position.set(carX, TRAIN_RAIL_TOP_Y + chugY, 0)
            carNode.rotation.set(0, c.trainDir > 0 ? 0 : Math.PI, 0)
            carNode.visible = Math.abs(carX) < 42
          }

          // 4. Santa vs. Passing Steam Train collision (requires Double Jump >= 1.92m to clear!)
          if (santaPhys && !st.santaHit) {
            const dz = Math.abs(santaPhys.z - c.z)
            if (dz < 1.02) {
              let overlapsCar = false
              for (let ci = 0; ci < TRAIN_CAR_COUNT; ci += 1) {
                const carX = st.trainHeadX - c.trainDir * ci * TRAIN_CAR_SPACING
                if (Math.abs(carX - santaPhys.x) < 3.45) {
                  overlapsCar = true
                  break
                }
              }
              const santaJumpY = santaPhys.jumpY || 0
              if (overlapsCar && santaJumpY < TRAIN_CLEAR_HEIGHT) {
                st.santaHit = true
                if (onSantaHit) onSantaHit()
              }
            } else if (!st.santaCleared && c.z < santaPhys.z - 1.35) {
              st.santaCleared = true
              if (onSantaDodged) onSantaDodged()
            }
          }
        }
      }
    }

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
                key={ci}
                ref={(el) => {
                  trainCarRefs.current[sIdx][ci] = el
                }}
              >
                <primitive object={carModel} />
              </group>
            ))}
          </group>
        </group>
      ))}
    </group>
  )
}

useGLTF.preload(ASSETS.models.railwayCrossing, DRACO_DECODER_PATH)
useGLTF.preload(ASSETS.models.steamTrain, DRACO_DECODER_PATH)
