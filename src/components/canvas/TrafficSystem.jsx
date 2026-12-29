import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import {
  CANAL_HALF_WIDTH,
  isCrossingTrainPassed,
  sampleRoadProfile,
  SHARED_ROAD_HALF_WIDTH,
} from '../../config/environments/biomes'
import {
  applyToonMaterials,
  getCharacterOutfitMaterials,
  getVehicleLightBeamMaterials,
} from '../../utils/toonMaterial'
import { soundEngine } from '../../utils/soundEngine'

const LANE_WIDTH = (SHARED_ROAD_HALF_WIDTH * 2) / 3
const LANES = [-1, 0, 1]

const SPAWN_Z = 56.0
// Far past the 68m midnight fog horizon behind Santa (-Z) so vehicles stay 100% visible
// all the way down the street and dissolve naturally into the night fog instead of popping out!
const DESPAWN_Z = -78.0

// Longitudinal bounds of Reindeer + Sleigh relative to `cartZ` (nose ~+3.45m, sleigh rear ~-1.55m)
const CART_FRONT_EXTENT = 3.55
const CART_REAR_EXTENT = 1.6
const CART_HALF_WIDTH = 0.78

// Forgiving arcade Santa player collision core (slightly tighter than visual coat for thrilling close dodges!)
const SANTA_HALF_LENGTH = 0.38
const SANTA_HALF_WIDTH = 0.36

// Uniform 80% scale factor matching `scripts/build-vehicles-blend.py` (+11% larger than 0.72!)
const VEH_S = 0.8

const VEHICLE_LABELS = {
  taxi: 'Yuki Winter Taxi',
  keiTruck: 'Snow Kei Truck',
  keiVan: 'Winter Delivery Van',
  bike: 'Delivery Motorbike',
  cart: 'Ramen Street Cart',
}

/**
 * Biome-specific oncoming traffic rules:
 *  - City:   Cars (`taxi`, `keiTruck`) & Vans (`keiVan`) ONLY
 *  - Shrine: Pulled Street Cart (`cart`) ONLY
 *  - Bamboo: Pulled Street Cart (`cart`) & Motor Bikes (`bike`) ONLY
 *  - Metro:  Motor Bikes (`bike`), Cars (`taxi`, `keiTruck`) & Vans (`keiVan`) ONLY
 *  - River:  Full mixed winter bridge traffic
 */
const BIOME_ALLOWED_VEHICLES = {
  city: ['taxi', 'keiTruck', 'keiVan'],
  shrine: ['cart'],
  bamboo: ['cart', 'bike'],
  metro: ['bike', 'taxi', 'keiTruck', 'keiVan'],
  river: ['taxi', 'keiTruck', 'keiVan', 'bike', 'cart'],
  park: ['cart'],
  crossing: [],
  canal: [],
}

/**
 * Stylized 80%-scale Japanese winter oncoming traffic fleet (`vehicles.glb`),
 * driving in the OPPOSITE direction of the chase (`-Z` with headlights facing `-Z`).
 */
const VEHICLE_SPECS = [
  {
    key: 'taxi',
    prefix: 'Vehicle_Taxi',
    copies: 4,
    weight: 0.32,
    halfLen: 1.54 * VEH_S,
    halfWidth: 0.73 * VEH_S,
    jumpClearY: 0.96,
    wheelRF: 0.27 * VEH_S,
    wheelRR: 0.27 * VEH_S,
    driveMin: 4.0,
    driveMax: 5.4,
    beamOffsetX: 0.48 * VEH_S,
    beamY: 0.42 * VEH_S,
    beamZ: -1.55 * VEH_S,
    beamLen: 2.9,
    beamNearW: 0.22,
    beamFarW: 1.0,
    tailZ: 1.82 * VEH_S,
    tailW: 1.38,
    tailL: 1.15,
    wobbleAmp: 0.01,
    hasRider: false,
    hasPuller: false,
  },
  {
    key: 'keiTruck',
    prefix: 'Vehicle_KeiTruck',
    copies: 4,
    weight: 0.28,
    halfLen: 1.48 * VEH_S,
    halfWidth: 0.71 * VEH_S,
    jumpClearY: 1.02,
    wheelRF: 0.25 * VEH_S,
    wheelRR: 0.25 * VEH_S,
    driveMin: 3.8,
    driveMax: 5.1,
    beamOffsetX: 0.48 * VEH_S,
    beamY: 0.42 * VEH_S,
    beamZ: -1.49 * VEH_S,
    beamLen: 2.8,
    beamNearW: 0.22,
    beamFarW: 0.96,
    tailZ: 1.78 * VEH_S,
    tailW: 1.32,
    tailL: 1.1,
    wobbleAmp: 0.012,
    hasRider: false,
    hasPuller: false,
  },
  {
    key: 'keiVan',
    prefix: 'Vehicle_KeiVan',
    copies: 4,
    weight: 0.22,
    halfLen: 1.5 * VEH_S,
    halfWidth: 0.73 * VEH_S,
    jumpClearY: 1.06,
    wheelRF: 0.26 * VEH_S,
    wheelRR: 0.26 * VEH_S,
    driveMin: 3.4,
    driveMax: 4.6,
    beamOffsetX: 0.48 * VEH_S,
    beamY: 0.44 * VEH_S,
    beamZ: -1.51 * VEH_S,
    beamLen: 2.8,
    beamNearW: 0.22,
    beamFarW: 0.96,
    tailZ: 1.8 * VEH_S,
    tailW: 1.34,
    tailL: 1.1,
    wobbleAmp: 0.011,
    hasRider: false,
    hasPuller: false,
  },
  {
    key: 'bike',
    prefix: 'Vehicle_DeliveryBike',
    copies: 5,
    weight: 0.26,
    halfLen: 0.96 * VEH_S,
    halfWidth: 0.42 * VEH_S,
    jumpClearY: 1.14,
    wheelRF: 0.24 * VEH_S,
    wheelRR: 0.24 * VEH_S,
    driveMin: 5.0,
    driveMax: 6.4,
    beamOffsetX: 0.0,
    beamY: 0.72 * VEH_S,
    beamZ: -0.58 * VEH_S,
    beamLen: 2.55,
    beamNearW: 0.18,
    beamFarW: 0.85,
    tailZ: 1.12 * VEH_S,
    tailW: 0.75,
    tailL: 0.88,
    wobbleAmp: 0.016,
    hasRider: true,
    hasPuller: false,
  },
  {
    key: 'cart',
    prefix: 'Vehicle_StreetCart',
    copies: 10,
    weight: 0.22,
    halfLen: 1.32 * VEH_S,
    halfWidth: 0.64 * VEH_S,
    jumpClearY: 1.12,
    wheelRF: 0.3 * VEH_S,
    wheelRR: 0.14 * VEH_S,
    driveMin: 1.5,
    driveMax: 2.2,
    beamOffsetX: 0.0,
    beamY: 0.78 * VEH_S,
    beamZ: -0.74 * VEH_S,
    beamLen: 1.65,
    beamNearW: 0.55,
    beamFarW: 1.15,
    tailZ: 1.22 * VEH_S,
    tailW: 0.96,
    tailL: 0.9,
    wobbleAmp: 0.012,
    hasRider: false,
    hasPuller: true,
  },
]

const POOL_SIZE = VEHICLE_SPECS.reduce((acc, s) => acc + s.copies, 0) // 27 pre-cloned slots

function buildHeadlightBeamGeometry(nearW, farW, len, startY) {
  const geo = new THREE.BufferGeometry()
  const hn = nearW * 0.5
  const hf = farW * 0.5
  const endY = 0.03
  const positions = new Float32Array([
    -hn, startY, 0,
    hn, startY, 0,
    hf, endY, -len,
    -hf, endY, -len,
  ])
  const uvs = new Float32Array([
    0, 0,
    1, 0,
    1, 1,
    0, 1,
  ])
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geo.setIndex([0, 1, 2, 0, 2, 3])
  return geo
}

/**
 * Swaps `Mat_Char_Jacket`, `Mat_Char_Scarf`, `Mat_Char_Pants`, and `Mat_Char_Helmet`
 * on a cloned human mesh (and tracks the original slot names in `userData.charSlots` so
 * subsequent spawns can re-randomize dress codes infinitely with zero allocations!).
 */
function applyRandomOutfitToCharacter(rootObj, outfit) {
  if (!rootObj || !outfit) return
  rootObj.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return
    if (Array.isArray(obj.material)) {
      if (!obj.userData.charSlotKeys) {
        obj.userData.charSlotKeys = obj.material.map((m) => m?.name || '')
      }
      const keys = obj.userData.charSlotKeys
      for (let i = 0; i < keys.length; i += 1) {
        const replacement = outfit[keys[i]]
        if (replacement) {
          obj.material[i] = replacement
        }
      }
    } else {
      if (!obj.userData.charSlotKey) {
        obj.userData.charSlotKey = obj.material.name || ''
      }
      const replacement = outfit[obj.userData.charSlotKey]
      if (replacement) {
        obj.material = replacement
      }
    }
  })
}

function createVehicleSlot(spec, index) {
  return {
    id: index,
    spec,
    active: false,
    lane: 0,
    x: 0,
    z: SPAWN_Z,
    baseDriveSpeed: spec.driveMin,
    liveDriveSpeed: spec.driveMin,
    wheelAngleF: 0,
    wheelAngleR: 0,
    stridePhase: index * 1.1,
    phase: index * 1.37,
    hitBySanta: false,
    countedDodged: false,
    honked: false,
    passedByAudio: false,
    hitJoltTimer: 0,
    hitPushSign: 1,
    brakeFactor: 0,
  }
}

function pickWaveBlockedLanes(prevSafeLanes, singleLaneBias = false) {
  const twoVehicles = Math.random() < (singleLaneBias ? 0.18 : 0.26)
  const candidates = []

  if (twoVehicles) {
    for (let safeIdx = 0; safeIdx < LANES.length; safeIdx += 1) {
      const safe = LANES[safeIdx]
      if (prevSafeLanes.some((p) => Math.abs(p - safe) <= 1)) {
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
      if (safe.some((s) => prevSafeLanes.some((p) => Math.abs(p - s) <= 1))) {
        candidates.push({ blocked: [blocked], safe })
      }
    }
  }

  if (candidates.length === 0) {
    return { blocked: [0], safe: [-1, 1] }
  }
  return candidates[Math.floor(Math.random() * candidates.length)]
}

function pickAvailableSlotForBiome(pool, allowedKeys) {
  if (!allowedKeys || allowedKeys.length === 0) return null
  const free = pool.filter((s) => !s.active && allowedKeys.includes(s.spec.key))
  if (free.length === 0) return null
  let totalW = 0
  for (let i = 0; i < free.length; i += 1) {
    totalW += free[i].spec.weight
  }
  let r = Math.random() * totalW
  for (let i = 0; i < free.length; i += 1) {
    r -= free[i].spec.weight
    if (r <= 0) return free[i]
  }
  return free[free.length - 1]
}

/**
 * Biome-aware stylized Japanese winter oncoming Traffic System (`vehicles.glb`):
 *  - City:   Cars (`Taxi`, `KeiTruck`) & Vans (`KeiVan`)
 *  - Shrine: Walking-Vendor Pulled Street Carts (`StreetCart`)
 *  - Bamboo: Pulled Street Carts (`StreetCart`) & Helmeted Motor Bikes (`DeliveryBike`)
 *  - Metro:  Helmeted Motor Bikes (`DeliveryBike`), Cars & Vans
 *  - River:  Mixed winter bridge traffic
 *
 * Drives opposite the chase (`-Z`) with spinning wheel axles, walking cart-vendor legs,
 * randomized winter dress-code toon shaders, additive headlight cones & ruby taillight pools,
 * smooth braking behind closed railway crossing gates, and collision-free Cart Auto-Dodge AI.
 */
export function TrafficSystem({
  enabled = true,
  playing = true,
  resetSeq = 0,
  cartSpeed = 6.0,
  liveTelemetryRef = null,
  timeScale = 1.0,
  lowEndMode = false,
  cartZ = 0.6,
  cartLaneIndex = 0,
  cartPhysicsRef = null,
  santaPhysicsRef = null,
  roadProfileRef = null,
  onCartAutoLaneChange = null,
  onLaneThreatsChange = null,
  onSantaHit = null,
  onSantaDodged = null,
  onCartCollisionDetected = null,
}) {
  const { scene } = useGLTF(ASSETS.models.vehicles, DRACO_DECODER_PATH)

  const poolVisuals = useMemo(() => {
    const { headlightBeamMat, taillightGlowMat } = getVehicleLightBeamMaterials()
    const outfits = getCharacterOutfitMaterials()
    const tailGeo = new THREE.PlaneGeometry(1, 1)
    tailGeo.rotateX(-Math.PI / 2)

    const beamGeos = new Map()
    const clonePart = (src) => {
      if (!src) return null
      const c = src.clone(true)
      // Clone material arrays per pooled human instance so outfit swaps stay strictly isolated per slot!
      c.traverse((obj) => {
        if (obj.isMesh && Array.isArray(obj.material)) {
          obj.material = [...obj.material]
        }
      })
      applyToonMaterials(c)
      return c
    }

    const items = []
    for (let sIdx = 0; sIdx < VEHICLE_SPECS.length; sIdx += 1) {
      const spec = VEHICLE_SPECS[sIdx]
      const srcBody = scene.getObjectByName(`${spec.prefix}_Body`)
      const srcAxleF = scene.getObjectByName(`${spec.prefix}_AxleF`)
      const srcAxleR = scene.getObjectByName(`${spec.prefix}_AxleR`)
      const srcRider = spec.hasRider ? scene.getObjectByName(`${spec.prefix}_Rider`) : null
      const srcPuller = spec.hasPuller ? scene.getObjectByName(`${spec.prefix}_Puller`) : null
      const srcLegL = spec.hasPuller ? scene.getObjectByName(`${spec.prefix}_LegL`) : null
      const srcLegR = spec.hasPuller ? scene.getObjectByName(`${spec.prefix}_LegR`) : null
      if (!srcBody) continue

      const beamGeo = buildHeadlightBeamGeometry(
        spec.beamNearW,
        spec.beamFarW,
        spec.beamLen,
        spec.beamY,
      )
      beamGeos.set(spec.key, beamGeo)

      for (let copy = 0; copy < spec.copies; copy += 1) {
        const rider = clonePart(srcRider)
        const puller = clonePart(srcPuller)
        const legL = clonePart(srcLegL)
        const legR = clonePart(srcLegR)
        const initOutfit = outfits[(items.length + copy) % outfits.length]
        if (rider) applyRandomOutfitToCharacter(rider, initOutfit)
        if (puller) applyRandomOutfitToCharacter(puller, initOutfit)
        if (legL) applyRandomOutfitToCharacter(legL, initOutfit)
        if (legR) applyRandomOutfitToCharacter(legR, initOutfit)

        items.push({
          spec,
          body: clonePart(srcBody),
          axleF: clonePart(srcAxleF),
          axleR: clonePart(srcAxleR),
          rider,
          puller,
          legL,
          legR,
          beamGeo,
        })
      }
    }

    return { items, outfits, beamGeos, tailGeo, headlightBeamMat, taillightGlowMat }
  }, [scene])

  useEffect(() => {
    return () => {
      poolVisuals.tailGeo.dispose()
      for (const geo of poolVisuals.beamGeos.values()) {
        geo.dispose()
      }
    }
  }, [poolVisuals])

  const rootRefs = useRef(Array.from({ length: POOL_SIZE }, () => null))
  const bodyRefs = useRef(Array.from({ length: POOL_SIZE }, () => null))
  const axleFRefs = useRef(Array.from({ length: POOL_SIZE }, () => null))
  const axleRRefs = useRef(Array.from({ length: POOL_SIZE }, () => null))
  const pullerRefs = useRef(Array.from({ length: POOL_SIZE }, () => null))
  const legLRefs = useRef(Array.from({ length: POOL_SIZE }, () => null))
  const legRRefs = useRef(Array.from({ length: POOL_SIZE }, () => null))
  const riderRefs = useRef(Array.from({ length: POOL_SIZE }, () => null))

  const poolRef = useRef(null)
  const scratchRef = useRef(null)
  const spawnDistCountdownRef = useRef(5.0)
  const prevSafeLanesRef = useRef([-1, 0, 1])
  const lastUniformBiomeRef = useRef('city')
  const clockRef = useRef(0)

  const committedCartLaneRef = useRef(cartLaneIndex)
  const cartSwitchCooldownRef = useRef(0)
  const lastThreatMaskRef = useRef(0)
  const lastResetSeqRef = useRef(resetSeq)

  useEffect(() => {
    committedCartLaneRef.current = cartLaneIndex
  }, [cartLaneIndex])

  useEffect(() => {
    if (resetSeq === lastResetSeqRef.current) return
    lastResetSeqRef.current = resetSeq
    const pool = poolRef.current
    if (pool) {
      for (let i = 0; i < pool.length; i += 1) {
        pool[i].active = false
        pool[i].hitBySanta = false
        pool[i].countedDodged = false
        pool[i].hitJoltTimer = 0
        const grp = rootRefs.current[i]
        if (grp) grp.visible = false
      }
    }
    spawnDistCountdownRef.current = 18.0
    prevSafeLanesRef.current = [-1, 0, 1]
    cartSwitchCooldownRef.current = 0
    if (onLaneThreatsChange && lastThreatMaskRef.current !== 0) {
      lastThreatMaskRef.current = 0
      onLaneThreatsChange(0)
    }
  }, [resetSeq, onLaneThreatsChange])

  useFrame((_, rawDelta) => {
    if (!poolVisuals.items.length) return

    if (!poolRef.current) {
      poolRef.current = poolVisuals.items.map((item, idx) => createVehicleSlot(item.spec, idx))
    }
    if (!scratchRef.current) {
      scratchRef.current = {
        frontSample: { y: 0, slope: 0, biomeId: 'city' },
        rearSample: { y: 0, slope: 0, biomeId: 'city' },
        spawnSample: { y: 0, slope: 0, biomeId: 'city' },
      }
    }

    const pool = poolRef.current
    const sc = scratchRef.current

    if (!enabled) {
      for (let i = 0; i < pool.length; i += 1) {
        pool[i].active = false
        const grp = rootRefs.current[i]
        if (grp) grp.visible = false
      }
      spawnDistCountdownRef.current = 12.0
      if (onLaneThreatsChange && lastThreatMaskRef.current !== 0) {
        lastThreatMaskRef.current = 0
        onLaneThreatsChange(0)
      }
      return
    }

    if (!playing) return

    const dt = Math.min(rawDelta, 0.05) * timeScale
    if (dt <= 0) return

    clockRef.current += dt
    const tClock = clockRef.current
    const rawSpeed = liveTelemetryRef?.current ? liveTelemetryRef.current.cartSpeed : cartSpeed
    const speed = Math.max(0.5, rawSpeed)
    const prof = roadProfileRef?.current
    const crossings = prof?.crossings
    const canals = prof?.canals

    // Detect immediate HUD biome jumps (all 6 slots switched uniformly to a new biome!) and clear
    // any active vehicles that are not allowed in that biome so Shrine/Bamboo/City/Metro stay 100% pure!
    if (prof?.segments && prof.segments.length > 0) {
      const b0 = prof.segments[0].biomeId
      let allSame = true
      for (let k = 1; k < prof.segments.length; k += 1) {
        if (prof.segments[k].biomeId !== b0) {
          allSame = false
          break
        }
      }
      if (allSame && b0 !== lastUniformBiomeRef.current) {
        lastUniformBiomeRef.current = b0
        const allowedNow = BIOME_ALLOWED_VEHICLES[b0] || BIOME_ALLOWED_VEHICLES.city
        for (let i = 0; i < pool.length; i += 1) {
          if (pool[i].active && !allowedNow.includes(pool[i].spec.key)) {
            pool[i].active = false
            const grp = rootRefs.current[i]
            if (grp) grp.visible = false
          }
        }
        spawnDistCountdownRef.current = Math.min(spawnDistCountdownRef.current, 1.5)
      }
    }

    // 1. Biome-aware oncoming traffic wave spawning!
    //    Sample the road biome where this oncoming vehicle will actually meet the chase (~Z = 34m)
    //    so City gets only Cars+Vans, Shrine gets only Carts, Bamboo gets only Carts+Bikes, Metro gets Bikes+Cars+Vans!
    const targetBiomeId = prof
      ? sampleRoadProfile(prof, 34.0, sc.spawnSample).biomeId
      : 'city'
    const allowedKeys = BIOME_ALLOWED_VEHICLES[targetBiomeId] || []
    const nominalClosing =
      targetBiomeId === 'shrine' ? speed + 1.8 : speed + 4.4

    spawnDistCountdownRef.current -= nominalClosing * dt
    if (spawnDistCountdownRef.current <= 0) {
      let nearHazard =
        targetBiomeId === 'crossing' || targetBiomeId === 'canal' || allowedKeys.length === 0
      if (!nearHazard && crossings) {
        for (let ci = 0; ci < crossings.length; ci += 1) {
          if (SPAWN_Z > crossings[ci].z - 14.0 && SPAWN_Z < crossings[ci].z + 18.0) {
            nearHazard = true
            break
          }
        }
      }
      if (!nearHazard && canals) {
        for (let ci = 0; ci < canals.length; ci += 1) {
          if (SPAWN_Z > canals[ci].z - 18.0 && SPAWN_Z < canals[ci].z + 24.0) {
            nearHazard = true
            break
          }
        }
      }

      if (nearHazard) {
        spawnDistCountdownRef.current = 4.0
      } else {
        const wave = pickWaveBlockedLanes(prevSafeLanesRef.current, targetBiomeId === 'shrine')
        let spawnedAny = false

        for (let bi = 0; bi < wave.blocked.length; bi += 1) {
          const lane = wave.blocked[bi]
          const slot = pickAvailableSlotForBiome(pool, allowedKeys)
          if (!slot) break

          let laneClearAtSpawn = true
          for (let j = 0; j < pool.length; j += 1) {
            const other = pool[j]
            if (other.active && other.lane === lane && other.z > SPAWN_Z - 14.0) {
              laneClearAtSpawn = false
              break
            }
          }
          if (!laneClearAtSpawn) continue

          const sp = slot.spec
          slot.active = true
          slot.lane = lane
          slot.x = lane * LANE_WIDTH
          slot.z = SPAWN_Z + (bi > 0 ? 1.8 + Math.random() * 1.4 : 0)
          slot.baseDriveSpeed = sp.driveMin + Math.random() * (sp.driveMax - sp.driveMin)
          slot.liveDriveSpeed = slot.baseDriveSpeed
          slot.wheelAngleF = Math.random() * Math.PI * 2
          slot.wheelAngleR = slot.wheelAngleF
          slot.stridePhase = Math.random() * Math.PI * 2
          slot.hitBySanta = false
          slot.countedDodged = false
          slot.honked = false
          slot.passedByAudio = false
          slot.hitJoltTimer = 0
          slot.hitPushSign = 1
          slot.brakeFactor = 0

          // Assign a fresh randomized winter dress code to bike riders & cart pullers on every spawn!
          if (sp.hasRider || sp.hasPuller) {
            const outfits = poolVisuals.outfits
            const outfit = outfits[Math.floor(Math.random() * outfits.length)]
            const idx = slot.id
            if (sp.hasRider && riderRefs.current[idx]) {
              applyRandomOutfitToCharacter(riderRefs.current[idx], outfit)
            }
            if (sp.hasPuller) {
              if (pullerRefs.current[idx]) applyRandomOutfitToCharacter(pullerRefs.current[idx], outfit)
              if (legLRefs.current[idx]) applyRandomOutfitToCharacter(legLRefs.current[idx], outfit)
              if (legRRefs.current[idx]) applyRandomOutfitToCharacter(legRRefs.current[idx], outfit)
            }
          }
          spawnedAny = true
        }

        if (spawnedAny) {
          prevSafeLanesRef.current = wave.safe
        }
        const baseGapZ = Math.max(17.5, nominalClosing * 1.85)
        spawnDistCountdownRef.current = baseGapZ + Math.random() * 5.0
      }
    }

    // 2. Step all active oncoming vehicles (driving opposite to chase along -Z!)
    const santaPhys = santaPhysicsRef?.current
    const cartPhys = cartPhysicsRef?.current
    const liveCartX = cartPhys ? cartPhys.x : committedCartLaneRef.current * LANE_WIDTH
    const threatWarnMaxZ = Math.max(18.0, (speed + 6.4) * 1.65)
    let laneThreatMask = 0

    for (let i = 0; i < pool.length; i += 1) {
      const o = pool[i]
      const grp = rootRefs.current[i]
      if (!grp) continue

      if (!o.active) {
        grp.visible = false
        continue
      }

      const sp = o.spec

      // Brake & stop cleanly behind CLOSED railway crossing gates (zero train clipping!)
      let targetDriveSpeed = o.baseDriveSpeed
      let clampMinZ = -Infinity
      if (crossings && crossings.length > 0) {
        for (let ci = 0; ci < crossings.length; ci += 1) {
          const c = crossings[ci]
          if (!c.closed || isCrossingTrainPassed(c.id)) continue
          const stopZ = c.z + 3.6 + sp.halfLen
          if (o.z >= c.z + 1.4) {
            const distToStop = o.z - stopZ
            if (distToStop < 8.5) {
              const frac = THREE.MathUtils.clamp(distToStop / 8.5, 0, 1)
              targetDriveSpeed = Math.min(targetDriveSpeed, o.baseDriveSpeed * frac * frac)
              if (distToStop <= 0.35) {
                targetDriveSpeed = 0
              }
              clampMinZ = Math.max(clampMinZ, stopZ)
            }
          }
        }
      }

      // Brake & stop cleanly behind horizontal River Canal embankments (zero vehicles in the river,
      // plus generous 5.6m clear snow landing plaza past the canal for Reindeer & Santa!)
      if (canals && canals.length > 0) {
        for (let ci = 0; ci < canals.length; ci += 1) {
          const cn = canals[ci]
          const stopZ = cn.z + CANAL_HALF_WIDTH + 5.6 + sp.halfLen
          if (o.z >= cn.z + CANAL_HALF_WIDTH - 0.4) {
            const distToStop = o.z - stopZ
            if (distToStop < 9.5) {
              const frac = THREE.MathUtils.clamp(distToStop / 9.5, 0, 1)
              targetDriveSpeed = Math.min(targetDriveSpeed, o.baseDriveSpeed * frac * frac)
              if (distToStop <= 0.35) {
                targetDriveSpeed = 0
              }
              clampMinZ = Math.max(clampMinZ, stopZ)
            }
          }
        }
      }

      // Avoid tailgating a slower vehicle ahead in the same lane
      for (let j = 0; j < pool.length; j += 1) {
        if (j === i) continue
        const ahead = pool[j]
        if (!ahead.active || ahead.lane !== o.lane || ahead.z >= o.z) continue
        const gap = o.z - sp.halfLen - (ahead.z + ahead.spec.halfLen)
        if (gap < 4.5) {
          const matchSpeed = ahead.liveDriveSpeed
          if (gap < 1.4) {
            targetDriveSpeed = Math.min(targetDriveSpeed, matchSpeed * 0.85)
          } else {
            const f = (gap - 1.4) / 3.1
            targetDriveSpeed = Math.min(targetDriveSpeed, THREE.MathUtils.lerp(matchSpeed, targetDriveSpeed, f))
          }
        }
      }

      const speedLerp = Math.min(1, dt * 7.5)
      const prevSpeed = o.liveDriveSpeed
      o.liveDriveSpeed += (targetDriveSpeed - o.liveDriveSpeed) * speedLerp
      const decel = Math.max(0, prevSpeed - o.liveDriveSpeed) / Math.max(dt, 1e-3)
      const targetBrake = THREE.MathUtils.clamp(decel / 8.0, 0, 1)
      o.brakeFactor += (targetBrake - o.brakeFactor) * Math.min(1, dt * 10.0)

      // Advance vehicle along -Z at road scroll (`speed`) + its own opposite-direction speed!
      o.z -= (speed + o.liveDriveSpeed) * dt
      if (clampMinZ > -Infinity && o.z < clampMinZ) {
        o.z = clampMinZ
        o.liveDriveSpeed = 0
      }

      // Clear off-screen vehicles if a newly streamed railway crossing or horizontal canal overlaps them
      if (o.z > 14.0 && ((crossings && crossings.length > 0) || (canals && canals.length > 0))) {
        let overlapsHazard = false
        if (crossings) {
          for (let ci = 0; ci < crossings.length; ci += 1) {
            if (Math.abs(o.z - crossings[ci].z) < 4.5 + sp.halfLen) {
              overlapsHazard = true
              break
            }
          }
        }
        if (!overlapsHazard && canals) {
          for (let ci = 0; ci < canals.length; ci += 1) {
            const relZ = o.z - canals[ci].z
            if (relZ > -(CANAL_HALF_WIDTH + 2.2 + sp.halfLen) && relZ < CANAL_HALF_WIDTH + 6.2 + sp.halfLen) {
              overlapsHazard = true
              break
            }
          }
        }
        if (overlapsHazard) {
          o.active = false
          grp.visible = false
          continue
        }
      }

      if (o.z < DESPAWN_Z) {
        o.active = false
        grp.visible = false
        continue
      }

      // Spin front & rear wheels + animate walking vendor's stride synced to live speed!
      if (o.liveDriveSpeed > 0.02) {
        o.wheelAngleF -= (o.liveDriveSpeed / sp.wheelRF) * dt
        o.wheelAngleR -= (o.liveDriveSpeed / sp.wheelRR) * dt
        if (sp.hasPuller) {
          o.stridePhase += o.liveDriveSpeed * 4.2 * dt
        }
      }

      // Track oncoming off-screen vehicles approaching the left edge of viewport for instant player anticipation
      if (o.z > 4.6 && o.z <= threatWarnMaxZ) {
        const laneBit = o.lane === -1 ? 1 : o.lane === 0 ? 2 : 4
        laneThreatMask |= laneBit
      }

      // Spatial oncoming vehicle horns (City taxis/trucks/vans, bikes & Yatai ramen cart clappers!)
      // + stereo Doppler pass-by whoosh as vehicles streak cleanly past Santa!
      if (santaPhys && !o.hitBySanta) {
        const relAhead = o.z - santaPhys.z
        const pan = THREE.MathUtils.clamp((o.x - santaPhys.x) / 4.8, -0.78, 0.78)
        if (!o.honked && relAhead > 6.5 && relAhead < 18.5 && o.liveDriveSpeed > 0.6) {
          o.honked = true
          const sameLane = Math.abs(o.x - santaPhys.x) < 1.85
          const hornChance = sameLane ? 0.62 : 0.22
          if (Math.random() < hornChance) {
            soundEngine.playVehicleHorn(sp.key, pan)
          }
        }
        if (!o.passedByAudio && relAhead < 0.8 && relAhead > -2.5) {
          o.passedByAudio = true
          soundEngine.playVehiclePassBy(sp.key, pan)
        }
      }

      // Santa-vs-Vehicle collision (Santa can dodge lanes OR Single-Jump over any vehicle; i-frames prevent double hits!)
      if (santaPhys && !o.hitBySanta) {
        const dz = Math.abs(o.z - santaPhys.z)
        const dx = Math.abs(o.x - santaPhys.x)
        const santaClear = (santaPhys.jumpY || 0) >= sp.jumpClearY
        if (!santaClear && !santaPhys.invulnerable && dz < sp.halfLen + SANTA_HALF_LENGTH && dx < sp.halfWidth + SANTA_HALF_WIDTH) {
          o.hitBySanta = true
          o.hitJoltTimer = 0.45
          o.hitPushSign = o.x >= santaPhys.x ? 1 : -1
          if (onSantaHit) {
            onSantaHit({
              type: 'vehicle',
              vehicleKey: sp.key,
              label: VEHICLE_LABELS[sp.key] || 'Oncoming Vehicle',
            })
          }
        } else if (!o.countedDodged && o.z < santaPhys.z - (sp.halfLen + SANTA_HALF_LENGTH + 0.4)) {
          o.countedDodged = true
          if (onSantaDodged) onSantaDodged()
        }
      }

      if (o.hitJoltTimer > 0) {
        o.hitJoltTimer = Math.max(0, o.hitJoltTimer - dt)
      }

      if (onCartCollisionDetected && (cartPhys?.jumpY || 0) < sp.jumpClearY + 0.1) {
        const inCartZ = o.z + sp.halfLen > cartZ - CART_REAR_EXTENT && o.z - sp.halfLen < cartZ + CART_FRONT_EXTENT
        const inCartX = Math.abs(o.x - liveCartX) < sp.halfWidth + CART_HALF_WIDTH - 0.1
        if (inCartZ && inCartX) {
          onCartCollisionDetected()
        }
      }

      // Sample continuous road height across wheelbase (flush on flat streets & downhill Shrine steps!)
      let roadY = 0
      let slopePitch = 0
      if (prof) {
        const span = Math.max(0.7, sp.halfLen * 1.4)
        const fS = sampleRoadProfile(prof, o.z - span * 0.5, sc.frontSample)
        const rS = sampleRoadProfile(prof, o.z + span * 0.5, sc.rearSample)
        roadY = 0.5 * (fS.y + rS.y)
        slopePitch = Math.atan2(fS.y - rS.y, span)
      }

      const movingScale = o.liveDriveSpeed > 0.2 ? 1.0 : 0.3
      const susBobY = sp.hasPuller
        ? Math.abs(Math.sin(o.stridePhase)) * 0.022 * movingScale
        : Math.sin(tClock * 13.5 + o.phase) * sp.wobbleAmp * movingScale
      const susPitch = Math.sin(tClock * 8.2 + o.phase) * 0.01 * movingScale - o.brakeFactor * 0.042
      const bodyRoll = sp.hasRider
        ? Math.sin(tClock * 4.4 + o.phase) * 0.048 * movingScale
        : sp.hasPuller
          ? Math.sin(o.stridePhase) * 0.028 * movingScale
          : Math.sin(tClock * 6.4 + o.phase) * 0.008 * movingScale

      const joltU = o.hitJoltTimer / 0.45
      const joltY = joltU > 0 ? Math.sin(joltU * Math.PI) * 0.12 : 0
      const joltRoll = joltU > 0 ? o.hitPushSign * Math.sin(joltU * Math.PI * 2) * 0.12 : 0

      const enterScale = THREE.MathUtils.clamp((SPAWN_Z - o.z) / 3.0, 0.01, 1.0)

      grp.visible = true
      grp.position.set(o.x, roadY, o.z)
      grp.rotation.set(slopePitch, 0, 0)
      grp.scale.setScalar(enterScale)

      const bodyNode = bodyRefs.current[i]
      if (bodyNode) {
        bodyNode.position.set(0, susBobY + joltY, 0)
        bodyNode.rotation.set(susPitch, 0, bodyRoll + joltRoll)
      }

      const af = axleFRefs.current[i]
      if (af) af.rotation.x = o.wheelAngleF
      const ar = axleRRefs.current[i]
      if (ar) ar.rotation.x = o.wheelAngleR

      // Animate walking cart vendor's left/right legs cleanly from their exact hip pivots!
      if (sp.hasPuller) {
        const strideSwing = Math.sin(o.stridePhase) * 0.42 * (o.liveDriveSpeed > 0.12 ? 1.0 : 0.0)
        const lLeg = legLRefs.current[i]
        const rLeg = legRRefs.current[i]
        if (lLeg) lLeg.rotation.x = strideSwing
        if (rLeg) rLeg.rotation.x = -strideSwing
      }
    }

    if (onLaneThreatsChange && laneThreatMask !== lastThreatMaskRef.current) {
      lastThreatMaskRef.current = laneThreatMask
      onLaneThreatsChange(laneThreatMask)
    }

    // 3. 100% Collision-Free Reindeer + Cart Automatic Oncoming-Traffic Avoidance AI
    if (cartSwitchCooldownRef.current > 0) {
      cartSwitchCooldownRef.current = Math.max(0, cartSwitchCooldownRef.current - dt)
    }

    if (onCartAutoLaneChange) {
      const curLane = committedCartLaneRef.current
      const maxClosing = speed + 6.4
      const lookahead = Math.max(12.0, maxClosing * 1.48)
      const threatMinZ = cartZ - CART_REAR_EXTENT - 0.6
      const threatMaxZ = cartZ + CART_FRONT_EXTENT + lookahead
      const sideMinZ = cartZ - CART_REAR_EXTENT - 0.9
      const sideMaxZ = cartZ + CART_FRONT_EXTENT + Math.max(5.2, maxClosing * 0.55)

      const closestInLane = (lane, minZ, maxZ) => {
        let best = Infinity
        for (let i = 0; i < pool.length; i += 1) {
          const o = pool[i]
          if (!o.active || o.lane !== lane) continue
          const hl = o.spec.halfLen
          if (o.z + hl >= minZ && o.z - hl <= maxZ) {
            const frontZ = o.z - hl
            if (frontZ < best) best = frontZ
          }
        }
        return best
      }

      const curThreatZ = closestInLane(curLane, threatMinZ, threatMaxZ)

      if (curThreatZ < Infinity) {
        const adj = []
        if (curLane > -1) adj.push(curLane - 1)
        if (curLane < 1) adj.push(curLane + 1)

        const fullySafeAdj = adj.filter((l) => closestInLane(l, sideMinZ, threatMaxZ) === Infinity)

        let chosenLane = null
        if (fullySafeAdj.length === 2) {
          chosenLane = Math.random() < 0.5 ? fullySafeAdj[0] : fullySafeAdj[1]
        } else if (fullySafeAdj.length === 1) {
          chosenLane = fullySafeAdj[0]
        } else {
          const mergeSafeAdj = adj.filter((l) => closestInLane(l, sideMinZ, sideMaxZ) === Infinity)
          if (mergeSafeAdj.length > 0) {
            mergeSafeAdj.sort((a, b) => {
              const farA = closestInLane(a, sideMinZ, threatMaxZ + 12)
              const farB = closestInLane(b, sideMinZ, threatMaxZ + 12)
              return farB - farA
            })
            chosenLane = mergeSafeAdj[0]
          }
        }

        const urgent = curThreatZ < cartZ + CART_FRONT_EXTENT + 9.0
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
    <group name="Oncoming_Traffic_System">
      {poolVisuals.items.map((item, idx) => {
        const sp = item.spec
        const dualBeam = sp.beamOffsetX > 0.05
        return (
          <group
            key={idx}
            ref={(el) => {
              rootRefs.current[idx] = el
            }}
            visible={false}
          >
            <group
              ref={(el) => {
                bodyRefs.current[idx] = el
              }}
            >
              {item.body && <primitive object={item.body} />}

              {item.rider && (
                <primitive
                  object={item.rider}
                  ref={(el) => {
                    riderRefs.current[idx] = el
                  }}
                />
              )}

              {item.puller && (
                <primitive
                  object={item.puller}
                  ref={(el) => {
                    pullerRefs.current[idx] = el
                  }}
                />
              )}

              {dualBeam ? (
                <>
                  <mesh
                    geometry={item.beamGeo}
                    material={poolVisuals.headlightBeamMat}
                    position={[-sp.beamOffsetX, 0, sp.beamZ]}
                    renderOrder={2}
                  />
                  <mesh
                    geometry={item.beamGeo}
                    material={poolVisuals.headlightBeamMat}
                    position={[sp.beamOffsetX, 0, sp.beamZ]}
                    renderOrder={2}
                  />
                </>
              ) : (
                <mesh
                  geometry={item.beamGeo}
                  material={poolVisuals.headlightBeamMat}
                  position={[0, 0, sp.beamZ]}
                  renderOrder={2}
                />
              )}
            </group>

            {item.axleF && (
              <primitive
                object={item.axleF}
                ref={(el) => {
                  axleFRefs.current[idx] = el
                }}
              />
            )}
            {item.axleR && (
              <primitive
                object={item.axleR}
                ref={(el) => {
                  axleRRefs.current[idx] = el
                }}
              />
            )}

            {item.legL && (
              <primitive
                object={item.legL}
                ref={(el) => {
                  legLRefs.current[idx] = el
                }}
              />
            )}
            {item.legR && (
              <primitive
                object={item.legR}
                ref={(el) => {
                  legRRefs.current[idx] = el
                }}
              />
            )}

            {!lowEndMode && (
              <mesh
                geometry={poolVisuals.tailGeo}
                material={poolVisuals.taillightGlowMat}
                position={[0, 0.022, sp.tailZ]}
                scale={[sp.tailW, 1, sp.tailL]}
                renderOrder={2}
              />
            )}
          </group>
        )
      })}
    </group>
  )
}

useGLTF.preload(ASSETS.models.vehicles, DRACO_DECODER_PATH)
