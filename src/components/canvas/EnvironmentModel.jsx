import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { DRACO_DECODER_PATH } from '../../config/assets'
import {
  BIOME_MAP,
  BIOMES,
  pickRandomNextBiome,
  SHARED_TILE_LENGTH,
  TILE_SLOT_COUNT,
} from '../../config/environments/biomes'
import { getToonMaterial } from '../../utils/toonMaterial'

// 6 seamless 28m tiles = 168m continuous endless world (always >= 70m ahead & behind through wrap!)
const SLOT_OFFSET_INDEX = [-2, -1, 0, 1, 2, 3]

// Exact Blender Z-up -> glTF/Three.js Y-up basis change: (bx, by, bz) -> (bx, bz, -by)
const Q_B2G = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
const Q_B2G_INV = Q_B2G.clone().invert()

const ROAD_BASE_PREFABS = new Set([
  'Prefab_RoadTile',
  'Prefab_Guardrail',
  'Prefab_BambooRoadTile',
  'Prefab_BambooFence',
  'Prefab_RiverBridgeTile',
  'Prefab_BridgeRailing',
  'Prefab_ShrineRoadTile',
  'Prefab_TamagakiFence',
])

const TRAFFIC_AND_POLE_PREFABS = new Set([
  'Prefab_TrafficLight',
  'Prefab_UtilityPole',
  'Prefab_StreetLamp',
  'Prefab_RiverLanternArch',
  'Prefab_BambooFairySpan',
])

function buildBiomePrefabs(scene, layout) {
  scene.updateMatrixWorld(true)

  const instancesByPrefab = new Map()
  for (const inst of layout.instances || []) {
    if (!instancesByPrefab.has(inst.prefab)) {
      instancesByPrefab.set(inst.prefab, [])
    }
    instancesByPrefab.get(inst.prefab).push(inst)
  }

  const batches = []
  const eulerB = new THREE.Euler(0, 0, 0, 'XYZ')
  const quatB = new THREE.Quaternion()
  const quatG = new THREE.Quaternion()
  const posG = new THREE.Vector3()
  const scaleG = new THREE.Vector3()
  const instMat = new THREE.Matrix4()
  const finalMat = new THREE.Matrix4()

  for (const [prefabName, tileInstances] of instancesByPrefab.entries()) {
    const prefabNode = scene.getObjectByName(prefabName)
    if (!prefabNode || tileInstances.length === 0) continue

    const isRoadTile = prefabName.includes('RoadTile') || prefabName.includes('BridgeTile')
    const category = ROAD_BASE_PREFABS.has(prefabName)
      ? 'road'
      : TRAFFIC_AND_POLE_PREFABS.has(prefabName)
        ? 'traffic'
        : 'buildings'

    const prefabWorldInv = prefabNode.matrixWorld.clone().invert()
    const primitives = []

    prefabNode.traverse((child) => {
      if (!child.isMesh || !child.geometry) return
      const localMat = prefabWorldInv.clone().multiply(child.matrixWorld)
      const matName = child.material?.name || ''
      const toonMat = getToonMaterial(matName) || child.material
      const isOutline = matName.startsWith('Mat_ToonOutline') || matName === 'Mat_Toon_Outline'
      const isEmissiveOrFlat =
        matName.includes('Glow') ||
        matName === 'Mat_Env_PowerCable' ||
        matName === 'Mat_Santa_InkBlack' ||
        matName === 'Mat_Toon_Ink'

      primitives.push({
        key: `${layout.biome || 'env'}__${prefabName}__${matName}__${primitives.length}`,
        geometry: child.geometry,
        material: toonMat,
        localMat,
        castShadow: !isRoadTile && !isOutline && !isEmissiveOrFlat,
        receiveShadow: !isOutline && !isEmissiveOrFlat,
      })
    })

    if (primitives.length === 0) continue

    const perTileCount = tileInstances.length
    for (const prim of primitives) {
      const tileLocalMatrices = new Float32Array(perTileCount * 16)
      for (let i = 0; i < perTileCount; i += 1) {
        const inst = tileInstances[i]
        const [bx, by, bz] = inst.locB
        const [rx, ry, rz] = inst.rotB
        const [sx, sy, sz] = inst.scaleB

        eulerB.set(rx, ry, rz, 'XYZ')
        quatB.setFromEuler(eulerB)
        quatG.copy(Q_B2G).multiply(quatB).multiply(Q_B2G_INV)
        posG.set(bx, bz, -by)
        scaleG.set(sx, sz, sy)

        instMat.compose(posG, quatG, scaleG)
        finalMat.multiplyMatrices(instMat, prim.localMat)
        finalMat.toArray(tileLocalMatrices, i * 16)
      }

      batches.push({
        key: prim.key,
        biomeId: layout.biome || 'city',
        category,
        geometry: prim.geometry,
        material: prim.material,
        perTileCount,
        maxCount: perTileCount * TILE_SLOT_COUNT,
        tileLocalMatrices,
        castShadow: prim.castShadow,
        receiveShadow: prim.receiveShadow,
      })
    }
  }

  return batches
}

function randomRunLength(biomeId) {
  const b = BIOME_MAP[biomeId]
  const minT = b?.minRunTiles ?? 2
  const maxT = b?.maxRunTiles ?? 3
  return minT + Math.floor(Math.random() * (maxT - minT + 1))
}

/**
 * GPU-instanced, multi-biome endless streaming environment supporting seamless
 * random biome transitions (`City` ↔ `Bamboo` ↔ `River Bridge` ↔ `Downhill Shrine`).
 *
 * - Every biome renders via shared GPU `THREE.InstancedMesh` buffers with dynamic
 *   `mesh.count` (biomes with 0 active slots incur zero GPU draw cost).
 * - Per-frame scrolling & downhill Shrine elevation anchoring run in `O(1)` by moving
 *   a single parent group `(0, -anchorY, -scrollOffset)` with zero per-frame matrix uploads!
 * - Writes the exact piecewise-continuous elevation curve into `roadProfileRef` so
 *   the cart, Santa, obstacles, and falling gifts ride seamlessly down the Shrine steps.
 */
export function EnvironmentModel({
  playing = true,
  scrolling = true,
  cartSpeed = 6.0,
  timeScale = 1.0,
  cartZ = 0.6,
  showBuildings = true,
  showTrafficLights = true,
  autoCycleBiomes = true,
  biomeCommand = null,
  roadProfileRef = null,
  onActiveBiomeChange = null,
  ...props
}) {
  const cityGltf = useGLTF(BIOME_MAP.city.modelUrl, DRACO_DECODER_PATH)
  const bambooGltf = useGLTF(BIOME_MAP.bamboo.modelUrl, DRACO_DECODER_PATH)
  const riverGltf = useGLTF(BIOME_MAP.river.modelUrl, DRACO_DECODER_PATH)
  const shrineGltf = useGLTF(BIOME_MAP.shrine.modelUrl, DRACO_DECODER_PATH)

  const tileLength = SHARED_TILE_LENGTH

  const allBatches = useMemo(() => {
    return [
      ...buildBiomePrefabs(cityGltf.scene, BIOME_MAP.city.layout),
      ...buildBiomePrefabs(bambooGltf.scene, BIOME_MAP.bamboo.layout),
      ...buildBiomePrefabs(riverGltf.scene, BIOME_MAP.river.layout),
      ...buildBiomePrefabs(shrineGltf.scene, BIOME_MAP.shrine.layout),
    ]
  }, [cityGltf.scene, bambooGltf.scene, riverGltf.scene, shrineGltf.scene])

  const scrollGroupRef = useRef(null)
  const meshRefs = useRef([])
  const lastCommandSeqRef = useRef(0)

  const streamRef = useRef({
    slots: Array.from({ length: TILE_SLOT_COUNT }, () => 'city'),
    relYBack: new Float32Array(TILE_SLOT_COUNT),
    relYFront: new Float32Array(TILE_SLOT_COUNT),
    relYCenter: new Float32Array(TILE_SLOT_COUNT),
    slotSlopes: new Float32Array(TILE_SLOT_COUNT),
    scrollOffset: 0,
    spawningBiome: 'city',
    tilesRemaining: 2,
    lastReportedBiome: 'city',
  })

  // Rebuild relative vertical elevation chain & upload instanced matrices ONLY when slots change
  const syncBiomeInstances = useCallback(() => {
    const st = streamRef.current
    const slots = st.slots

    // 1. Chain exact continuous elevation from rear tile (slot 0) to horizon tile (slot 5)
    let yCursor = 0
    for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
      const slope = BIOME_MAP[slots[k]]?.slope ?? 0
      const yBack = yCursor
      const yFront = yBack + slope * tileLength
      st.slotSlopes[k] = slope
      st.relYBack[k] = yBack
      st.relYFront[k] = yFront
      st.relYCenter[k] = 0.5 * (yBack + yFront)
      yCursor = yFront
    }

    // 2. Group active slot indices per biome
    const slotsByBiome = {
      city: [],
      bamboo: [],
      river: [],
      shrine: [],
    }
    for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
      const bid = slots[k]
      if (slotsByBiome[bid]) {
        slotsByBiome[bid].push(k)
      }
    }

    // 3. Populate each biome's InstancedMesh directly from pre-baked local tile matrices
    for (let bIdx = 0; bIdx < allBatches.length; bIdx += 1) {
      const batch = allBatches[bIdx]
      const mesh = meshRefs.current[bIdx]
      if (!mesh) continue

      const activeSlots = slotsByBiome[batch.biomeId] || []
      const tileCount = activeSlots.length
      const totalInstances = tileCount * batch.perTileCount

      mesh.count = totalInstances
      const catVisible =
        batch.category === 'road' ||
        (batch.category === 'buildings' && showBuildings) ||
        (batch.category === 'traffic' && showTrafficLights)
      mesh.visible = tileCount > 0 && catVisible

      if (tileCount === 0) continue

      const dst = mesh.instanceMatrix.array
      const src = batch.tileLocalMatrices
      const floatsPerTile = batch.perTileCount * 16

      for (let sIdx = 0; sIdx < tileCount; sIdx += 1) {
        const slotK = activeSlots[sIdx]
        const dy = st.relYCenter[slotK]
        const dz = SLOT_OFFSET_INDEX[slotK] * tileLength
        const dstBase = sIdx * floatsPerTile

        dst.set(src, dstBase)
        for (let instIdx = 0; instIdx < batch.perTileCount; instIdx += 1) {
          const mOff = dstBase + instIdx * 16
          dst[mOff + 13] += dy
          dst[mOff + 14] += dz
        }
      }
      mesh.instanceMatrix.needsUpdate = true
    }
  }, [allBatches, showBuildings, showTrafficLights, tileLength])

  // Sync visibility & initial matrices on mount or visibility toggle
  useEffect(() => {
    syncBiomeInstances()
  }, [syncBiomeInstances])

  // Handle explicit HUD biome switch commands (`immediate` preview or `stream` next biome ahead!)
  useEffect(() => {
    if (!biomeCommand || biomeCommand.seq === lastCommandSeqRef.current) return
    lastCommandSeqRef.current = biomeCommand.seq

    const targetId = BIOME_MAP[biomeCommand.biome] ? biomeCommand.biome : 'city'
    const st = streamRef.current

    if (biomeCommand.type === 'immediate') {
      for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
        st.slots[k] = targetId
      }
      st.spawningBiome = targetId
      st.tilesRemaining = randomRunLength(targetId)
      syncBiomeInstances()
    } else if (biomeCommand.type === 'stream') {
      // Queue the requested biome right ahead of the cart (slots 3, 4, 5) so the player
      // drives seamlessly across the boundary within ~2-3 seconds!
      st.slots[3] = targetId
      st.slots[4] = targetId
      st.slots[5] = targetId
      st.spawningBiome = targetId
      st.tilesRemaining = Math.max(1, randomRunLength(targetId) - 1)
      syncBiomeInstances()
    }
  }, [biomeCommand, syncBiomeInstances])

  useFrame((_, rawDelta) => {
    const grp = scrollGroupRef.current
    if (!grp) return

    const st = streamRef.current

    if (!scrolling) {
      if (st.scrollOffset !== 0) {
        st.scrollOffset = 0
      }
    } else if (playing) {
      const dt = Math.min(rawDelta, 0.05) * timeScale
      const speed = Math.max(0, cartSpeed)
      st.scrollOffset += dt * speed

      let recycled = false
      while (st.scrollOffset >= tileLength) {
        st.scrollOffset -= tileLength
        // Shift rolling conveyor belt slots back by 1 tile
        for (let k = 0; k < TILE_SLOT_COUNT - 1; k += 1) {
          st.slots[k] = st.slots[k + 1]
        }

        // Choose biome for the newly entering horizon slot 5
        if (autoCycleBiomes) {
          st.tilesRemaining -= 1
          if (st.tilesRemaining <= 0) {
            st.spawningBiome = pickRandomNextBiome(st.spawningBiome)
            st.tilesRemaining = randomRunLength(st.spawningBiome)
          }
        }
        st.slots[TILE_SLOT_COUNT - 1] = st.spawningBiome
        recycled = true
      }

      if (recycled) {
        syncBiomeInstances()
      }
    }

    // Evaluate continuous height at `cartZ` so the cart stays anchored at world Y = 0
    // while flat and downhill Shrine tiles connect with exact 0.000mm edge continuity!
    let anchorY = 0
    let activeBiome = st.slots[2]
    let cartSlope = 0
    let hasShrineNear = false

    for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
      const zBack = (SLOT_OFFSET_INDEX[k] - 0.5) * tileLength - st.scrollOffset
      const zFront = zBack + tileLength
      if (k >= 1 && k <= 4 && st.slots[k] === 'shrine') {
        hasShrineNear = true
      }
      if (cartZ >= zBack && (cartZ <= zFront || k === TILE_SLOT_COUNT - 1)) {
        const slope = st.slotSlopes[k]
        anchorY = st.relYBack[k] + (cartZ - zBack) * slope
        activeBiome = st.slots[k]
        cartSlope = slope
      }
    }

    // O(1) parent transform — shifts all 4 biomes & 6 tiles smoothly in Y and Z with zero buffer uploads!
    grp.position.set(0, -anchorY, -st.scrollOffset)

    // Update shared road elevation profile for Sleigh, Santa, Obstacles, Falling Gifts, and AuroraSky
    if (roadProfileRef?.current) {
      const prof = roadProfileRef.current
      prof.activeBiome = activeBiome
      prof.cartSlope = cartSlope
      prof.shrinePresence = activeBiome === 'shrine' ? 1.0 : hasShrineNear ? 0.55 : 0.0
      for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
        const seg = prof.segments[k]
        const zBack = (SLOT_OFFSET_INDEX[k] - 0.5) * tileLength - st.scrollOffset
        seg.biomeId = st.slots[k]
        seg.zBack = zBack
        seg.zFront = zBack + tileLength
        seg.yBack = st.relYBack[k] - anchorY
        seg.yFront = st.relYFront[k] - anchorY
        seg.slope = st.slotSlopes[k]
      }
    }

    if (onActiveBiomeChange && activeBiome !== st.lastReportedBiome) {
      st.lastReportedBiome = activeBiome
      onActiveBiomeChange(activeBiome)
    }
  })

  return (
    <group name="Endless_MultiBiome_Environment" {...props}>
      <group ref={scrollGroupRef}>
        {allBatches.map((batch, idx) => (
          <instancedMesh
            key={batch.key}
            ref={(el) => {
              meshRefs.current[idx] = el
            }}
            args={[batch.geometry, batch.material, batch.maxCount]}
            castShadow={batch.castShadow}
            receiveShadow={batch.receiveShadow}
            frustumCulled={false}
          />
        ))}
      </group>
    </group>
  )
}

for (const biome of BIOMES) {
  useGLTF.preload(biome.modelUrl, DRACO_DECODER_PATH)
}
