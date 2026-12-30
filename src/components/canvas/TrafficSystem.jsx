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
import {
  CART_FRONT_EXTENT,
  CART_HALF_WIDTH,
  CART_REAR_EXTENT,
  computeNextWaveGapZ,
  createSleighPlannerScratch,
  pickChoreographedWave,
  planSleighSafeLane,
} from '../../utils/trafficDirector'
import { soundEngine } from '../../utils/soundEngine'

const LANE_WIDTH = (SHARED_ROAD_HALF_WIDTH * 2) / 3

const SPAWN_Z = 56.0
// Past the dense midnight fog curtain behind Santa (-Z) so vehicles fade naturally into fog
// while recycling pooled vehicle slots ~18% faster (eliminates pool starvation on dense waves!).
const DESPAWN_Z = -62.0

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
    copies: 6,
    weight: 0.32,
    halfLen: 1.54 * VEH_S,
    halfWidth: 0.73 * VEH_S,
    visualHalfLen: 1.32,
    visualHalfWidth: 0.72,
    jumpClearY: 0.96,
    wheelRF: 0.27 * VEH_S,
    wheelRR: 0.27 * VEH_S,
    driveMin: 4.0,
    driveMax: 5.4,
    lightStyle: 'dualSpot',
    beamOffsetX: 0.41,
    beamY: 0.42,
    beamZ: -1.25,
    coneNearR: 0.085,
    coneFarR: 0.62,
    coneLen: 3.65,
    coneDropY: 0.25,
    haloSize: 0.72,
    poolW: 2.35,
    poolL: 4.2,
    poolZ: -3.28,
    tailOffsetX: 0.43,
    tailY: 0.435,
    tailLensZ: 1.25,
    tailHaloSize: 0.36,
    tailZ: 1.52,
    tailW: 1.38,
    tailL: 1.15,
    wobbleAmp: 0.01,
    hasRider: false,
    hasPuller: false,
  },
  {
    key: 'keiTruck',
    prefix: 'Vehicle_KeiTruck',
    copies: 6,
    weight: 0.28,
    halfLen: 1.48 * VEH_S,
    halfWidth: 0.71 * VEH_S,
    visualHalfLen: 1.25,
    visualHalfWidth: 0.7,
    jumpClearY: 1.02,
    wheelRF: 0.25 * VEH_S,
    wheelRR: 0.25 * VEH_S,
    driveMin: 3.8,
    driveMax: 5.1,
    lightStyle: 'dualSpot',
    beamOffsetX: 0.41,
    beamY: 0.42,
    beamZ: -1.18,
    coneNearR: 0.085,
    coneFarR: 0.58,
    coneLen: 3.45,
    coneDropY: 0.25,
    haloSize: 0.68,
    poolW: 2.25,
    poolL: 3.95,
    poolZ: -3.1,
    tailOffsetX: 0.41,
    tailY: 0.3,
    tailLensZ: 1.2,
    tailHaloSize: 0.32,
    tailZ: 1.48,
    tailW: 1.32,
    tailL: 1.1,
    wobbleAmp: 0.012,
    hasRider: false,
    hasPuller: false,
  },
  {
    key: 'keiVan',
    prefix: 'Vehicle_KeiVan',
    copies: 6,
    weight: 0.22,
    halfLen: 1.5 * VEH_S,
    halfWidth: 0.73 * VEH_S,
    visualHalfLen: 1.28,
    visualHalfWidth: 0.71,
    jumpClearY: 1.06,
    wheelRF: 0.26 * VEH_S,
    wheelRR: 0.26 * VEH_S,
    driveMin: 3.4,
    driveMax: 4.6,
    lightStyle: 'dualSpot',
    beamOffsetX: 0.4,
    beamY: 0.45,
    beamZ: -1.23,
    coneNearR: 0.09,
    coneFarR: 0.6,
    coneLen: 3.55,
    coneDropY: 0.27,
    haloSize: 0.7,
    poolW: 2.3,
    poolL: 4.05,
    poolZ: -3.2,
    tailOffsetX: 0.43,
    tailY: 0.48,
    tailLensZ: 1.21,
    tailHaloSize: 0.35,
    tailZ: 1.5,
    tailW: 1.34,
    tailL: 1.1,
    wobbleAmp: 0.011,
    hasRider: false,
    hasPuller: false,
  },
  {
    key: 'bike',
    prefix: 'Vehicle_DeliveryBike',
    copies: 7,
    weight: 0.26,
    halfLen: 0.96 * VEH_S,
    halfWidth: 0.42 * VEH_S,
    visualHalfLen: 0.76,
    visualHalfWidth: 0.38,
    jumpClearY: 1.14,
    wheelRF: 0.24 * VEH_S,
    wheelRR: 0.24 * VEH_S,
    driveMin: 5.0,
    driveMax: 6.4,
    lightStyle: 'singleSpot',
    beamOffsetX: 0.0,
    beamY: 0.78,
    beamZ: -0.46,
    coneNearR: 0.075,
    coneFarR: 0.48,
    coneLen: 3.25,
    coneDropY: 0.54,
    haloSize: 0.62,
    poolW: 1.5,
    poolL: 3.55,
    poolZ: -2.28,
    tailOffsetX: 0.0,
    tailY: 0.51,
    tailLensZ: 0.72,
    tailHaloSize: 0.3,
    tailZ: 0.96,
    tailW: 0.75,
    tailL: 0.88,
    wobbleAmp: 0.016,
    hasRider: true,
    hasPuller: false,
  },
  {
    key: 'cart',
    prefix: 'Vehicle_StreetCart',
    copies: 16,
    weight: 0.22,
    halfLen: 1.32 * VEH_S,
    halfWidth: 0.64 * VEH_S,
    visualHalfLen: 1.08,
    visualHalfWidth: 0.62,
    jumpClearY: 1.12,
    wheelRF: 0.3 * VEH_S,
    wheelRR: 0.14 * VEH_S,
    driveMin: 1.5,
    driveMax: 2.2,
    lightStyle: 'lantern',
    beamOffsetX: 0.48,
    beamY: 0.84,
    beamZ: -0.53,
    coneNearR: 0.0,
    coneFarR: 0.0,
    coneLen: 0.0,
    coneDropY: 0.0,
    haloSize: 0.56,
    poolW: 2.0,
    poolL: 2.0,
    poolZ: -0.35,
    tailOffsetX: 0.0,
    tailY: 0.46,
    tailLensZ: 0.8,
    tailHaloSize: 0.26,
    tailZ: 1.02,
    tailW: 0.92,
    tailL: 0.88,
    wobbleAmp: 0.012,
    hasRider: false,
    hasPuller: true,
  },
]

const POOL_SIZE = VEHICLE_SPECS.reduce((acc, s) => acc + s.copies, 0) // 41 pre-cloned slots (zero pool starvation!)

/**
 * Build an open-ended 3D volumetric spotlight cone extending forward along `-Z` from
 * the exact headlamp lens (`(0, 0, 0)` local), pitched gently downward onto the road.
 * Smooth ideal outward normals drive the Fresnel silhouette dissolve so the beam never
 * shows flat paper creases from any camera angle, while clamping bottom vertices flush
 * above the asphalt (`0.025m`) prevents underground clipping!
 */
function buildVolumetricSpotConeGeometry(rNear, rFar, len, lensY, dropY) {
  const radialSegs = 18
  const lengthSegs = 5
  const vertCount = (lengthSegs + 1) * (radialSegs + 1)
  const positions = new Float32Array(vertCount * 3)
  const normals = new Float32Array(vertCount * 3)
  const uvs = new Float32Array(vertCount * 2)
  const indices = []

  const vertSquash = 0.72 // Wider horizontally than vertically like a real low-beam headlight cut-off
  const minLocalY = 0.025 - lensY
  const slopeZ = (rFar - rNear) / Math.max(len, 0.01)

  let pIdx = 0
  let nIdx = 0
  let uIdx = 0
  for (let iy = 0; iy <= lengthSegs; iy += 1) {
    const v = iy / lengthSegs
    const z = -v * len
    const centerY = -v * dropY
    const radius = rNear + (rFar - rNear) * Math.pow(v, 0.88)

    for (let ix = 0; ix <= radialSegs; ix += 1) {
      const u = ix / radialSegs
      const theta = u * Math.PI * 2
      const cosT = Math.cos(theta)
      const sinT = Math.sin(theta)

      const x = cosT * radius
      const rawY = centerY + sinT * radius * vertSquash
      const y = rawY < minLocalY ? minLocalY : rawY

      positions[pIdx++] = x
      positions[pIdx++] = y
      positions[pIdx++] = z

      // Smooth outward radial normal (independent of ground clamp for zero shading seam!)
      const nx = cosT
      const ny = sinT / vertSquash
      const nz = slopeZ
      const invLen = 1.0 / Math.hypot(nx, ny, nz)
      normals[nIdx++] = nx * invLen
      normals[nIdx++] = ny * invLen
      normals[nIdx++] = nz * invLen

      uvs[uIdx++] = u
      uvs[uIdx++] = v
    }
  }

  const row = radialSegs + 1
  for (let iy = 0; iy < lengthSegs; iy += 1) {
    for (let ix = 0; ix < radialSegs; ix += 1) {
      const a = iy * row + ix
      const b = a + 1
      const c = (iy + 1) * row + ix
      const d = c + 1
      // Outward CCW winding looking from outside the -Z cone
      indices.push(a, b, d, a, d, c)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geo.setIndex(indices)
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

function pickAvailableSlotForBiome(pool, allowedKeys, excludeSlots = null) {
  if (!allowedKeys || allowedKeys.length === 0) return null
  const free = pool.filter(
    (s) => !s.active && allowedKeys.includes(s.spec.key) && (!excludeSlots || !excludeSlots.includes(s)),
  )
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
    const lightMats = getVehicleLightBeamMaterials()
    const outfits = getCharacterOutfitMaterials()
    // Shared unit ground-pool plane (rotated onto XZ: vUv.y = 0 at +Z near bumper -> 1 at -Z far ahead!)
    const groundPlaneGeo = new THREE.PlaneGeometry(1, 1)
    groundPlaneGeo.rotateX(-Math.PI / 2)
    // Shared unit billboard halo plane (expanded directly in view space by the halo vertex shader!)
    const haloGeo = new THREE.PlaneGeometry(1, 1)

    const coneGeos = new Map()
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

      let coneGeo = null
      if (spec.lightStyle !== 'lantern' && spec.coneLen > 0.1) {
        coneGeo = buildVolumetricSpotConeGeometry(
          spec.coneNearR,
          spec.coneFarR,
          spec.coneLen,
          spec.beamY,
          spec.coneDropY,
        )
        coneGeos.set(spec.key, coneGeo)
      }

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
          coneGeo,
        })
      }
    }

    return { items, outfits, coneGeos, groundPlaneGeo, haloGeo, ...lightMats }
  }, [scene])

  useEffect(() => {
    return () => {
      poolVisuals.groundPlaneGeo.dispose()
      poolVisuals.haloGeo.dispose()
      for (const geo of poolVisuals.coneGeos.values()) {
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
  const spawnDistCountdownRef = useRef(2.0)
  const needsStarterSeedRef = useRef(true)
  const prevSafeLanesRef = useRef([-1, 0, 1])
  const lastWavePatternRef = useRef(null)
  const lastUniformBiomeRef = useRef('city')
  const clockRef = useRef(0)

  const committedCartLaneRef = useRef(cartLaneIndex)
  const cartSwitchCooldownRef = useRef(0)
  const tieBreakerBiasRef = useRef(1)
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
    spawnDistCountdownRef.current = 1.5
    needsStarterSeedRef.current = true
    prevSafeLanesRef.current = [-1, 0, 1]
    lastWavePatternRef.current = null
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
        planner: createSleighPlannerScratch(POOL_SIZE + 4),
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
      spawnDistCountdownRef.current = 1.5
      needsStarterSeedRef.current = true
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
    const tel = liveTelemetryRef?.current
    const rawSpeed = tel ? tel.cartSpeed : cartSpeed
    const liveDistance = tel ? tel.distance : 0
    const speed = Math.max(0.5, rawSpeed)
    const prof = roadProfileRef?.current
    const crossings = prof?.crossings
    const canals = prof?.canals

    const activateVehicle = (slot, lane, zPos, driveSpd) => {
      const sp = slot.spec
      slot.active = true
      slot.lane = lane
      slot.x = lane * LANE_WIDTH
      slot.z = zPos
      slot.baseDriveSpeed = driveSpd
      slot.liveDriveSpeed = driveSpd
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
    }

    const isZNearHazard = (zCheck) => {
      if (crossings) {
        for (let ci = 0; ci < crossings.length; ci += 1) {
          if (zCheck > crossings[ci].z - 9.5 && zCheck < crossings[ci].z + 11.5) return true
        }
      }
      if (canals) {
        for (let ci = 0; ci < canals.length; ci += 1) {
          if (zCheck > canals[ci].z - 11.5 && zCheck < canals[ci].z + 14.5) return true
        }
      }
      return false
    }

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
        spawnDistCountdownRef.current = Math.min(spawnDistCountdownRef.current, 1.0)
      }
    }

    // 1. Biome-aware choreographed oncoming traffic wave spawning!
    //    Sample the road biome where this oncoming vehicle will actually meet the chase (~Z = 34m)
    //    so City gets Cars+Vans, Shrine/Park get Carts, Bamboo gets Carts+Bikes, Metro gets Bikes+Cars+Vans!
    const targetBiomeId = prof
      ? sampleRoadProfile(prof, 34.0, sc.spawnSample).biomeId
      : 'city'
    const allowedKeys = BIOME_ALLOWED_VEHICLES[targetBiomeId] || []
    const isSlowBiome = targetBiomeId === 'shrine' || targetBiomeId === 'park'
    const trafficSpeedBoost = 1.0 + Math.min(1, liveDistance / 420) * 0.14
    const nominalClosing =
      (isSlowBiome ? speed + 1.85 : speed + 4.45 * trafficSpeedBoost)

    // Pre-seed two readable starter vehicles right as an active run begins so the boulevard
    // immediately feels alive instead of starting with a 6-second barren road!
    if (needsStarterSeedRef.current) {
      needsStarterSeedRef.current = false
      if (allowedKeys.length > 0 && targetBiomeId !== 'crossing' && targetBiomeId !== 'canal') {
        const starterLanes = Math.random() < 0.5 ? [-1, 1] : [1, -1]
        const z1 = 35.0
        const z2 = 50.0
        if (!isZNearHazard(z1)) {
          const s1 = pickAvailableSlotForBiome(pool, allowedKeys)
          if (s1) {
            const sp = s1.spec
            const v1 = (sp.driveMin + Math.random() * (sp.driveMax - sp.driveMin)) * trafficSpeedBoost
            activateVehicle(s1, starterLanes[0], z1, v1)
            prevSafeLanesRef.current = [-1, 0, 1].filter((l) => l !== starterLanes[0])
          }
        }
        if (!isZNearHazard(z2)) {
          const s2 = pickAvailableSlotForBiome(pool, allowedKeys)
          if (s2) {
            const sp = s2.spec
            const v2 = (sp.driveMin + Math.random() * (sp.driveMax - sp.driveMin)) * trafficSpeedBoost
            activateVehicle(s2, starterLanes[1], z2, v2)
            prevSafeLanesRef.current = [-1, 0, 1].filter((l) => l !== starterLanes[1])
          }
        }
        spawnDistCountdownRef.current = isSlowBiome ? 9.5 : 11.5
      }
    }

    spawnDistCountdownRef.current -= nominalClosing * dt
    if (spawnDistCountdownRef.current <= 0) {
      const nearHazard =
        targetBiomeId === 'crossing' ||
        targetBiomeId === 'canal' ||
        allowedKeys.length === 0 ||
        isZNearHazard(SPAWN_Z)

      if (nearHazard) {
        spawnDistCountdownRef.current = 2.0
      } else {
        const wave = pickChoreographedWave({
          prevSafeLanes: prevSafeLanesRef.current,
          lastPattern: lastWavePatternRef.current,
          distance: liveDistance,
          isSlowBiome,
          nominalClosing,
        })

        // Anti-overtake fairness cap: prevent a faster trailing wave from catching up to a slower
        // wave ahead of it over the 50m approach and accidentally sealing all 3 lanes!
        let maxFairSpeed = Infinity
        for (let j = 0; j < pool.length; j += 1) {
          const other = pool[j]
          if (other.active && other.z > SPAWN_Z - 30.0 && other.z < SPAWN_Z + 4.0) {
            const cap = other.baseDriveSpeed + 0.15
            if (cap < maxFairSpeed) maxFairSpeed = cap
          }
        }

        // Pre-pick all slots for this wave so side-by-side walls & convoys can lock to a matched speed
        // (keeps side-by-side pairs cleanly aligned instead of drifting apart into accidental traps!)
        const reserved = []
        let sharedSpeed = Infinity
        for (let bi = 0; bi < wave.spawns.length; bi += 1) {
          const item = wave.spawns[bi]
          const zCand = SPAWN_Z + item.zOffset
          let laneClear = true
          for (let j = 0; j < pool.length; j += 1) {
            const other = pool[j]
            if (other.active && other.lane === item.lane && Math.abs(other.z - zCand) < 7.5) {
              laneClear = false
              break
            }
          }
          if (!laneClear) continue

          const slot = pickAvailableSlotForBiome(pool, allowedKeys, reserved.map((r) => r.slot))
          if (!slot) break
          const sp = slot.spec
          const rawV = (sp.driveMin + Math.random() * (sp.driveMax - sp.driveMin)) * trafficSpeedBoost
          const randV = Math.min(rawV, maxFairSpeed)
          if (item.matchWaveSpeed && randV < sharedSpeed) {
            sharedSpeed = randV
          }
          reserved.push({ slot, item, zCand, randV })
        }

        let spawnedAny = false
        for (let ri = 0; ri < reserved.length; ri += 1) {
          const { slot, item, zCand, randV } = reserved[ri]
          const finalV = item.matchWaveSpeed && sharedSpeed < Infinity ? sharedSpeed : randV
          activateVehicle(slot, item.lane, zCand, finalV)
          spawnedAny = true
        }

        if (spawnedAny) {
          prevSafeLanesRef.current = wave.safe
          lastWavePatternRef.current = wave.pattern
        }
        spawnDistCountdownRef.current = computeNextWaveGapZ({
          nominalClosing,
          distance: liveDistance,
          isSlowBiome,
          tailExtentZ: spawnedAny ? wave.tailExtentZ : 0,
          extraGapMult: spawnedAny ? wave.extraGapMult : 0.75,
        })
      }
    }

    // 2. Step all active oncoming vehicles (driving opposite to chase along -Z!)
    const santaPhys = santaPhysicsRef?.current
    const cartPhys = cartPhysicsRef?.current
    const liveCartX = cartPhys ? cartPhys.x : committedCartLaneRef.current * LANE_WIDTH
    const liveCartVelX = cartPhys ? cartPhys.velX : 0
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

    // 3. Predictive Multi-Lane Corridor Planner for Reindeer + Sleigh Auto-Dodge AI!
    //    Sees ALL 3 lanes 3.6s ahead (both vehicles in side-by-side & staggered waves), verifies Center
    //    transit clearance for direct 2-lane sweeps (-1 <-> +1), and commits cleanly ONCE per wave!
    if (cartSwitchCooldownRef.current > 0) {
      cartSwitchCooldownRef.current = Math.max(0, cartSwitchCooldownRef.current - dt)
    }

    if (onCartAutoLaneChange) {
      const plan = planSleighSafeLane({
        pool,
        curLane: committedCartLaneRef.current,
        liveCartX,
        liveCartVelX,
        cartZ,
        speed,
        laneWidth: LANE_WIDTH,
        cooldownRemaining: cartSwitchCooldownRef.current,
        tieBreakerBias: tieBreakerBiasRef.current,
        scratch: sc.planner,
      })

      if (plan) {
        committedCartLaneRef.current = plan.targetLane
        cartSwitchCooldownRef.current = plan.cooldown
        tieBreakerBiasRef.current = -tieBreakerBiasRef.current
        onCartAutoLaneChange(plan.targetLane, plan.dir)
      }
    }
  })

  return (
    <group name="Oncoming_Traffic_System">
      {poolVisuals.items.map((item, idx) => {
        const sp = item.spec
        const isDualSpot = sp.lightStyle === 'dualSpot'
        const isLantern = sp.lightStyle === 'lantern'
        const dualTail = sp.tailOffsetX > 0.05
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

              {/* Front Vehicle Lighting: True 3D Volumetric Spotlight Cones + Camera-Facing Lens Halos */}
              {isLantern ? (
                <>
                  {/* Ramen Street Cart: Twin Hanging Warm-Amber Japanese Chochin Lantern Halos */}
                  <mesh
                    geometry={poolVisuals.haloGeo}
                    material={poolVisuals.lanternHaloMat}
                    position={[-sp.beamOffsetX, sp.beamY, sp.beamZ]}
                    scale={[sp.haloSize, sp.haloSize, sp.haloSize]}
                    renderOrder={3}
                  />
                  <mesh
                    geometry={poolVisuals.haloGeo}
                    material={poolVisuals.lanternHaloMat}
                    position={[sp.beamOffsetX, sp.beamY, sp.beamZ]}
                    scale={[sp.haloSize, sp.haloSize, sp.haloSize]}
                    renderOrder={3}
                  />
                </>
              ) : isDualSpot ? (
                <>
                  {/* Cars, Trucks & Vans: Dual 3D Volumetric Headlight Spotlights + Sparkling Lens Halos */}
                  {item.coneGeo && (
                    <>
                      <mesh
                        geometry={item.coneGeo}
                        material={poolVisuals.headlightConeMat}
                        position={[-sp.beamOffsetX, sp.beamY, sp.beamZ]}
                        renderOrder={2}
                      />
                      <mesh
                        geometry={item.coneGeo}
                        material={poolVisuals.headlightConeMat}
                        position={[sp.beamOffsetX, sp.beamY, sp.beamZ]}
                        renderOrder={2}
                      />
                    </>
                  )}
                  <mesh
                    geometry={poolVisuals.haloGeo}
                    material={poolVisuals.headlightHaloMat}
                    position={[-sp.beamOffsetX, sp.beamY, sp.beamZ]}
                    scale={[sp.haloSize, sp.haloSize, sp.haloSize]}
                    renderOrder={3}
                  />
                  <mesh
                    geometry={poolVisuals.haloGeo}
                    material={poolVisuals.headlightHaloMat}
                    position={[sp.beamOffsetX, sp.beamY, sp.beamZ]}
                    scale={[sp.haloSize, sp.haloSize, sp.haloSize]}
                    renderOrder={3}
                  />
                </>
              ) : (
                <>
                  {/* Delivery Bike: Single Handlebar 3D Volumetric Spotlight + Bright Lens Halo */}
                  {item.coneGeo && (
                    <mesh
                      geometry={item.coneGeo}
                      material={poolVisuals.headlightConeMat}
                      position={[0, sp.beamY, sp.beamZ]}
                      renderOrder={2}
                    />
                  )}
                  <mesh
                    geometry={poolVisuals.haloGeo}
                    material={poolVisuals.headlightHaloMat}
                    position={[0, sp.beamY, sp.beamZ]}
                    scale={[sp.haloSize, sp.haloSize, sp.haloSize]}
                    renderOrder={3}
                  />
                </>
              )}

              {/* Rear Ruby Taillight Lens Halos */}
              {!lowEndMode &&
                (dualTail ? (
                  <>
                    <mesh
                      geometry={poolVisuals.haloGeo}
                      material={poolVisuals.taillightHaloMat}
                      position={[-sp.tailOffsetX, sp.tailY, sp.tailLensZ]}
                      scale={[sp.tailHaloSize, sp.tailHaloSize, sp.tailHaloSize]}
                      renderOrder={3}
                    />
                    <mesh
                      geometry={poolVisuals.haloGeo}
                      material={poolVisuals.taillightHaloMat}
                      position={[sp.tailOffsetX, sp.tailY, sp.tailLensZ]}
                      scale={[sp.tailHaloSize, sp.tailHaloSize, sp.tailHaloSize]}
                      renderOrder={3}
                    />
                  </>
                ) : (
                  <mesh
                    geometry={poolVisuals.haloGeo}
                    material={poolVisuals.taillightHaloMat}
                    position={[0, sp.tailY, sp.tailLensZ]}
                    scale={[sp.tailHaloSize, sp.tailHaloSize, sp.tailHaloSize]}
                    renderOrder={3}
                  />
                ))}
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

            {/* Road-Flush Front Spotlight Illumination Pool (or Warm Lantern Glow Pool for Street Carts) */}
            <mesh
              geometry={poolVisuals.groundPlaneGeo}
              material={
                isLantern
                  ? poolVisuals.lanternPoolMat
                  : isDualSpot
                    ? poolVisuals.headlightPoolDualMat
                    : poolVisuals.headlightPoolSingleMat
              }
              position={[0, 0.025, sp.poolZ]}
              scale={[sp.poolW, 1, sp.poolL]}
              renderOrder={2}
            />

            {/* Wet-Asphalt Ruby Taillight Reflection Pool */}
            {!lowEndMode && (
              <mesh
                geometry={poolVisuals.groundPlaneGeo}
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
