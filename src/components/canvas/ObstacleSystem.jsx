import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { sampleRoadProfile, SHARED_ROAD_HALF_WIDTH } from '../../config/environments/biomes'
import { getObstacleCubeMaterials } from '../../utils/toonMaterial'

const LANE_WIDTH = (SHARED_ROAD_HALF_WIDTH * 2) / 3
const LANES = [-1, 0, 1]

const POOL_SIZE = 16
const CUBE_SIZE = 1.15
const CUBE_HALF = CUBE_SIZE * 0.5
const OUTLINE_SCALE = 1.045

const SPAWN_Z = 42.0
const DESPAWN_Z = -18.0

// Longitudinal bounds of Reindeer + Sleigh relative to `cartZ` (nose ~+3.45m, sleigh rear ~-1.55m)
const CART_FRONT_EXTENT = 3.55
const CART_REAR_EXTENT = 1.6
const CART_HALF_WIDTH = 0.78

// Santa player collision extents (centered at `santaZ`)
const SANTA_HALF_LENGTH = 0.42
const SANTA_HALF_WIDTH = 0.44

const ZERO_MAT = new THREE.Matrix4().makeScale(0, 0, 0)

function createObstacleSlot() {
  return {
    active: false,
    lane: 0,
    x: 0,
    y: CUBE_HALF,
    z: SPAWN_Z,
    rotY: 0,
    rotX: 0,
    rotZ: 0,
    hitBySanta: false,
    countedDodged: false,
    knocked: false,
    knockAge: 0,
    velX: 0,
    velY: 0,
    velZ: 0,
  }
}

/**
 * Randomly selects 1 (72%) or 2 (28%) lanes to block with cube obstacles while
 * guaranteeing:
 *  - At least 1 open safe lane every wave.
 *  - At least 1 open safe lane is within 1 lane-step (`|a - b| <= 1`) of the
 *    previous wave's safe lane(s) so neither the auto-dodging cart nor Santa is
 *    ever put in an impossible trap.
 */
function pickWaveBlockedLanes(prevSafeLanes) {
  const twoCubes = Math.random() < 0.28

  // Build all candidate blocked sets that keep at least one lane reachable from prevSafeLanes
  const candidates = []
  if (twoCubes) {
    for (let safeIdx = 0; safeIdx < LANES.length; safeIdx += 1) {
      const safe = LANES[safeIdx]
      const reachable = prevSafeLanes.some((p) => Math.abs(p - safe) <= 1)
      if (reachable) {
        candidates.push({
          blocked: LANES.filter((l) => l !== safe),
          safe: [safe],
        })
      }
    }
  } else {
    for (let bIdx = 0; bIdx < LANES.length; bIdx += 1) {
      const blocked = LANES[bIdx]
      const safe = LANES.filter((l) => l !== blocked)
      const reachable = safe.some((s) => prevSafeLanes.some((p) => Math.abs(p - s) <= 1))
      if (reachable) {
        candidates.push({ blocked: [blocked], safe })
      }
    }
  }

  if (candidates.length === 0) {
    return { blocked: [0], safe: [-1, 1] }
  }
  return candidates[Math.floor(Math.random() * candidates.length)]
}

/**
 * GPU-instanced random cube obstacle spawner + 100% collision-free automatic
 * Reindeer/Cart lane-avoidance AI + player Santa collision detection.
 *
 * Renders all active cube obstacles + toon outlines in just **2 draw calls**
 * with zero per-frame allocations.
 */
export function ObstacleSystem({
  enabled = true,
  playing = true,
  cartSpeed = 6.0,
  timeScale = 1.0,
  cartZ = 0.6,
  cartLaneIndex = 0,
  cartPhysicsRef = null,
  santaPhysicsRef = null,
  roadProfileRef = null,
  onCartAutoLaneChange = null,
  onSantaHit = null,
  onSantaDodged = null,
  onCartCollisionDetected = null,
}) {
  const resources = useMemo(() => {
    const geo = new THREE.BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE)
    const { bodyMat, outlineMat } = getObstacleCubeMaterials()
    return { geo, bodyMat, outlineMat }
  }, [])

  useEffect(() => {
    return () => {
      resources.geo.dispose()
    }
  }, [resources])

  const bodyInstRef = useRef(null)
  const outlineInstRef = useRef(null)

  const poolRef = useRef(null)
  const scratchRef = useRef(null)
  const clearedRef = useRef(false)
  const spawnDistCountdownRef = useRef(4.0) // First cube wave appears quickly (~1.5s into view!)
  const prevSafeLanesRef = useRef([-1, 0, 1])

  // Internal shadow of cart's committed target lane so AI never double-fires before React commits
  const committedCartLaneRef = useRef(cartLaneIndex)
  const cartSwitchCooldownRef = useRef(0)

  useEffect(() => {
    committedCartLaneRef.current = cartLaneIndex
  }, [cartLaneIndex])

  useFrame((_, rawDelta) => {
    const bodyInst = bodyInstRef.current
    const outlineInst = outlineInstRef.current
    if (!bodyInst || !outlineInst) return

    if (!poolRef.current) {
      poolRef.current = Array.from({ length: POOL_SIZE }, createObstacleSlot)
    }
    if (!scratchRef.current) {
      scratchRef.current = {
        pos: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        euler: new THREE.Euler(0, 0, 0, 'XYZ'),
        scale: new THREE.Vector3(),
        mat4: new THREE.Matrix4(),
        roadSample: { y: 0, slope: 0, biomeId: 'city' },
      }
    }

    const pool = poolRef.current
    const s = scratchRef.current

    if (!clearedRef.current) {
      for (let i = 0; i < POOL_SIZE; i += 1) {
        bodyInst.setMatrixAt(i, ZERO_MAT)
        outlineInst.setMatrixAt(i, ZERO_MAT)
      }
      bodyInst.instanceMatrix.needsUpdate = true
      outlineInst.instanceMatrix.needsUpdate = true
      clearedRef.current = true
    }

    if (!enabled) {
      let dirty = false
      for (let i = 0; i < POOL_SIZE; i += 1) {
        if (pool[i].active) {
          pool[i].active = false
          bodyInst.setMatrixAt(i, ZERO_MAT)
          outlineInst.setMatrixAt(i, ZERO_MAT)
          dirty = true
        }
      }
      if (dirty) {
        bodyInst.instanceMatrix.needsUpdate = true
        outlineInst.instanceMatrix.needsUpdate = true
      }
      spawnDistCountdownRef.current = 4.0
      return
    }

    if (!playing) return

    const dt = Math.min(rawDelta, 0.05) * timeScale
    if (dt <= 0) return

    const speed = Math.max(0.5, cartSpeed)
    const travel = speed * dt

    // 1. Distance-based fair wave spawning (stays rhythmically consistent at any cartSpeed!)
    //    Keep the entire dedicated 28m Railway Crossing clearing (±12.5m around rails) free of cubes!
    spawnDistCountdownRef.current -= travel
    if (spawnDistCountdownRef.current <= 0) {
      const crossings = roadProfileRef?.current?.crossings
      let nearCrossing = false
      if (crossings) {
        for (let ci = 0; ci < crossings.length; ci += 1) {
          if (Math.abs(crossings[ci].z - SPAWN_Z) < 12.5) {
            nearCrossing = true
            break
          }
        }
      }
      if (nearCrossing) {
        spawnDistCountdownRef.current = 3.0
      } else {
        const wave = pickWaveBlockedLanes(prevSafeLanesRef.current)
        let spawnedAny = false

        for (let bi = 0; bi < wave.blocked.length; bi += 1) {
          const lane = wave.blocked[bi]
          const slot = pool.find((o) => !o.active)
          if (!slot) break
          slot.active = true
          slot.lane = lane
          slot.x = lane * LANE_WIDTH
          slot.y = CUBE_HALF + 0.002
          slot.z = SPAWN_Z + (bi > 0 ? (Math.random() - 0.5) * 0.45 : 0)
          slot.rotY = 0
          slot.rotX = 0
          slot.rotZ = 0
          slot.hitBySanta = false
          slot.countedDodged = false
          slot.knocked = false
          slot.knockAge = 0
          slot.velX = 0
          slot.velY = 0
          slot.velZ = 0
          spawnedAny = true
        }

        if (spawnedAny) {
          prevSafeLanesRef.current = wave.safe
        }
        // Fair Z-spacing scaled to cartSpeed so both cart auto-dodge & Santa always have clean reaction time
        const baseGapZ = Math.max(13.5, speed * 1.65)
        spawnDistCountdownRef.current = baseGapZ + Math.random() * 4.2
      }
    }

    // 2. Step all active obstacles along -Z (locked to moving road!) and check Santa collision
    const santaPhys = santaPhysicsRef?.current
    const cartPhys = cartPhysicsRef?.current
    const liveCartX = cartPhys ? cartPhys.x : committedCartLaneRef.current * LANE_WIDTH

    for (let i = 0; i < POOL_SIZE; i += 1) {
      const o = pool[i]
      if (!o.active) continue

      if (o.knocked) {
        o.knockAge += dt
        o.velY -= 16.0 * dt
        o.x += o.velX * dt
        o.y += o.velY * dt
        o.z += (o.velZ - speed) * dt
        o.rotX += 5.5 * dt
        o.rotZ += (o.velX >= 0 ? -4.8 : 4.8) * dt
        const roadAtO = roadProfileRef?.current
          ? sampleRoadProfile(roadProfileRef.current, o.z, s.roadSample).y
          : 0
        if (o.y < roadAtO + CUBE_HALF * 0.65) {
          o.y = roadAtO + CUBE_HALF * 0.65
          o.velY = Math.abs(o.velY) * 0.25
        }
        const fade = Math.max(0, 1 - o.knockAge / 0.75)
        if (fade <= 0.02 || o.z < DESPAWN_Z) {
          o.active = false
          bodyInst.setMatrixAt(i, ZERO_MAT)
          outlineInst.setMatrixAt(i, ZERO_MAT)
          continue
        }
        s.pos.set(o.x, o.y, o.z)
        s.euler.set(o.rotX, o.rotY, o.rotZ)
        s.quat.setFromEuler(s.euler)
        s.scale.setScalar(fade)
        s.mat4.compose(s.pos, s.quat, s.scale)
        bodyInst.setMatrixAt(i, s.mat4)
        s.scale.setScalar(fade * OUTLINE_SCALE)
        s.mat4.compose(s.pos, s.quat, s.scale)
        outlineInst.setMatrixAt(i, s.mat4)
        continue
      }

      o.z -= travel

      if (o.z < DESPAWN_Z) {
        o.active = false
        bodyInst.setMatrixAt(i, ZERO_MAT)
        outlineInst.setMatrixAt(i, ZERO_MAT)
        continue
      }

      // If a newly queued crossing (e.g. via HUD "Train ->") lands near an already-spawned
      // off-screen cube, silently clear the cube before it enters view so takeoff/landing runways stay clean!
      const liveCrossings = roadProfileRef?.current?.crossings
      if (o.z > 9.5 && liveCrossings && liveCrossings.length > 0) {
        let overlapsCrossingZone = false
        for (let ci = 0; ci < liveCrossings.length; ci += 1) {
          if (Math.abs(o.z - liveCrossings[ci].z) < 12.0) {
            overlapsCrossingZone = true
            break
          }
        }
        if (overlapsCrossingZone) {
          o.active = false
          bodyInst.setMatrixAt(i, ZERO_MAT)
          outlineInst.setMatrixAt(i, ZERO_MAT)
          continue
        }
      }

      // Check real-time Santa-vs-Obstacle collision (jumping >= 1.02m cleanly clears 1.15m road cubes!)
      if (santaPhys && !o.hitBySanta) {
        const dz = Math.abs(o.z - santaPhys.z)
        const dx = Math.abs(o.x - santaPhys.x)
        const santaClearCube = (santaPhys.jumpY || 0) >= 1.02
        if (!santaClearCube && dz < CUBE_HALF + SANTA_HALF_LENGTH && dx < CUBE_HALF + SANTA_HALF_WIDTH) {
          o.hitBySanta = true
          o.knocked = true
          o.knockAge = 0
          const pushSign = o.x >= santaPhys.x ? 1 : -1
          o.velX = pushSign * (3.2 + Math.random() * 1.4)
          o.velY = 4.6
          o.velZ = -2.2
          if (onSantaHit) onSantaHit()
        } else if (!o.countedDodged && o.z < santaPhys.z - (CUBE_HALF + SANTA_HALF_LENGTH + 0.35)) {
          o.countedDodged = true
          if (onSantaDodged) onSantaDodged()
        }
      }

      // Safety verification check for cart collision (must NEVER trigger!)
      if (onCartCollisionDetected && (cartPhys?.jumpY || 0) < 1.1) {
        const inCartZ = o.z + CUBE_HALF > cartZ - CART_REAR_EXTENT && o.z - CUBE_HALF < cartZ + CART_FRONT_EXTENT
        const inCartX = Math.abs(o.x - liveCartX) < CUBE_HALF + CART_HALF_WIDTH - 0.12
        if (inCartZ && inCartX) {
          onCartCollisionDetected()
        }
      }

      // Smooth fade-in scale far down the street + exact downhill Shrine step grounding & pitch!
      const enterScale = THREE.MathUtils.clamp((SPAWN_Z - o.z) / 2.2, 0.01, 1.0)
      let roadY = 0
      let pitchX = 0
      if (roadProfileRef?.current) {
        const rs = sampleRoadProfile(roadProfileRef.current, o.z, s.roadSample)
        roadY = rs.y
        pitchX = Math.atan(-rs.slope)
      }
      o.y = roadY + CUBE_HALF
      s.pos.set(o.x, roadY + CUBE_HALF * enterScale, o.z)
      if (Math.abs(pitchX) > 1e-4) {
        s.euler.set(pitchX, 0, 0)
        s.quat.setFromEuler(s.euler)
      } else {
        s.quat.identity()
      }
      s.scale.setScalar(enterScale)
      s.mat4.compose(s.pos, s.quat, s.scale)
      bodyInst.setMatrixAt(i, s.mat4)

      s.scale.setScalar(enterScale * OUTLINE_SCALE)
      s.mat4.compose(s.pos, s.quat, s.scale)
      outlineInst.setMatrixAt(i, s.mat4)
    }

    bodyInst.instanceMatrix.needsUpdate = true
    outlineInst.instanceMatrix.needsUpdate = true

    // 3. 100% Collision-Free Reindeer + Cart Automatic Obstacle Avoidance AI
    if (cartSwitchCooldownRef.current > 0) {
      cartSwitchCooldownRef.current = Math.max(0, cartSwitchCooldownRef.current - dt)
    }

    if (onCartAutoLaneChange) {
      const curLane = committedCartLaneRef.current
      // Generous speed-scaled lookahead (~1.35s before reindeer nose reaches obstacle)
      const lookahead = Math.max(9.5, speed * 1.38)
      const threatMinZ = cartZ - CART_REAR_EXTENT - 0.5
      const threatMaxZ = cartZ + CART_FRONT_EXTENT + lookahead
      const sideMinZ = cartZ - CART_REAR_EXTENT - 0.8
      const sideMaxZ = cartZ + CART_FRONT_EXTENT + Math.max(3.8, speed * 0.45)

      // Helper: closest oncoming obstacle Z in `lane` inside [minZ, maxZ], or Infinity if clear
      const closestInLane = (lane, minZ, maxZ) => {
        let best = Infinity
        for (let i = 0; i < POOL_SIZE; i += 1) {
          const o = pool[i]
          if (!o.active || o.knocked || o.lane !== lane) continue
          if (o.z + CUBE_HALF >= minZ && o.z - CUBE_HALF <= maxZ) {
            if (o.z < best) best = o.z
          }
        }
        return best
      }

      const curThreatZ = closestInLane(curLane, threatMinZ, threatMaxZ)

      if (curThreatZ < Infinity) {
        // Current lane has an oncoming obstacle! Choose a safe lane immediately.
        const adj = []
        if (curLane > -1) adj.push(curLane - 1)
        if (curLane < 1) adj.push(curLane + 1)

        // Adjacent lanes completely clear through the full lookahead corridor
        const fullySafeAdj = adj.filter((l) => closestInLane(l, sideMinZ, threatMaxZ) === Infinity)

        let chosenLane = null
        if (fullySafeAdj.length === 2) {
          // Both Up and Down are safe (e.g. from Center lane) -> choose randomly 50/50!
          chosenLane = Math.random() < 0.5 ? fullySafeAdj[0] : fullySafeAdj[1]
        } else if (fullySafeAdj.length === 1) {
          chosenLane = fullySafeAdj[0]
        } else {
          // Multi-lane weave needed (e.g. Top & Center both have threats, Bottom is open):
          // Step into an adjacent lane that is clear in the immediate side/merge window
          // so we can seamlessly chain into the far open lane on the next beat!
          const mergeSafeAdj = adj.filter((l) => closestInLane(l, sideMinZ, sideMaxZ) === Infinity)
          if (mergeSafeAdj.length > 0) {
            // Prefer the adjacent lane whose next threat is furthest away (or leads toward a completely open lane)
            mergeSafeAdj.sort((a, b) => {
              const farA = closestInLane(a, sideMinZ, threatMaxZ + 10)
              const farB = closestInLane(b, sideMinZ, threatMaxZ + 10)
              return farB - farA
            })
            chosenLane = mergeSafeAdj[0]
          }
        }

        // Allow immediate override if threat is urgent (< 8m ahead of nose), otherwise respect short debounce
        const urgent = curThreatZ < cartZ + CART_FRONT_EXTENT + 7.5
        if (chosenLane !== null && (urgent || cartSwitchCooldownRef.current <= 0)) {
          const dir = chosenLane > curLane ? 1 : -1
          committedCartLaneRef.current = chosenLane
          cartSwitchCooldownRef.current = 0.22
          onCartAutoLaneChange(chosenLane, dir)
        }
      }
    }
  })

  return (
    <group name="Lane_Cube_Obstacles">
      <instancedMesh
        ref={bodyInstRef}
        args={[resources.geo, resources.bodyMat, POOL_SIZE]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={outlineInstRef}
        args={[resources.geo, resources.outlineMat, POOL_SIZE]}
        frustumCulled={false}
      />
    </group>
  )
}
