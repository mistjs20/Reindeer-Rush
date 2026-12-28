import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { DRACO_DECODER_PATH } from '../../config/assets'
import {
  ALL_BIOMES,
  BIOME_MAP,
  METRO_CURVE_TAIL_T,
  METRO_TRACK_RAIL_Y,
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
  'Prefab_MetroRoadTile',
  'Prefab_MetroPedRail',
  'Prefab_CrossingRoadTile',
  'Prefab_CrossingGuardrail',
  'Prefab_CanalRoadTile',
  'Prefab_CanalGuardrail',
])

const TRAFFIC_AND_POLE_PREFABS = new Set([
  'Prefab_TrafficLight',
  'Prefab_UtilityPole',
  'Prefab_StreetLamp',
  'Prefab_RiverLanternArch',
  'Prefab_BambooFairySpan',
  'Prefab_MetroPoleLights',
  'Prefab_CrossingPole',
  'Prefab_CanalLanternSpan',
])

function getMetroViaductVariant(prefabName) {
  if (prefabName === 'Prefab_MetroViaduct_Straight') return 'straight'
  if (prefabName === 'Prefab_MetroViaduct_CurveEnter') return 'curveEnter'
  if (prefabName === 'Prefab_MetroViaduct_CurveExit') return 'curveExit'
  return null
}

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
    const viaductVariant = getMetroViaductVariant(prefabName)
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
        matName.includes('Glint') ||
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
        viaductVariant,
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
 * Determine each slot's elevated metro viaduct shape so that:
 * - Entering Metro from another biome uses `curveEnter` (viaduct curves smoothly IN from -X)
 * - Middle Metro tiles use `straight`
 * - Exiting Metro into any other biome uses `curveExit` (viaduct curves smoothly AWAY to -X)
 */
function computeSlotMetroModes(slots, prevRecycledBiome, nextHorizonBiome) {
  const modes = Array.from({ length: TILE_SLOT_COUNT }, () => 'none')
  for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
    if (slots[k] !== 'metro') continue
    const prevIsMetro = (k === 0 ? prevRecycledBiome : slots[k - 1]) === 'metro'
    const nextIsMetro = (k === TILE_SLOT_COUNT - 1 ? nextHorizonBiome : slots[k + 1]) === 'metro'
    if (!nextIsMetro) {
      modes[k] = 'curveExit'
    } else if (!prevIsMetro) {
      modes[k] = 'curveEnter'
    } else {
      modes[k] = 'straight'
    }
  }
  return modes
}

/**
 * GPU-instanced, multi-biome endless streaming environment supporting seamless
 * random biome transitions (`City` ↔ `Metro` ↔ `Bamboo` ↔ `River` ↔ `Shrine`)
 * with dynamic curved Metro viaduct entry/exit tiles and downhill Shrine elevation.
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
  const metroGltf = useGLTF(BIOME_MAP.metro.modelUrl, DRACO_DECODER_PATH)
  const bambooGltf = useGLTF(BIOME_MAP.bamboo.modelUrl, DRACO_DECODER_PATH)
  const riverGltf = useGLTF(BIOME_MAP.river.modelUrl, DRACO_DECODER_PATH)
  const canalGltf = useGLTF(BIOME_MAP.canal.modelUrl, DRACO_DECODER_PATH)
  const shrineGltf = useGLTF(BIOME_MAP.shrine.modelUrl, DRACO_DECODER_PATH)
  const crossingGltf = useGLTF(BIOME_MAP.crossing.modelUrl, DRACO_DECODER_PATH)

  const tileLength = SHARED_TILE_LENGTH

  const allBatches = useMemo(() => {
    return [
      ...buildBiomePrefabs(cityGltf.scene, BIOME_MAP.city.layout),
      ...buildBiomePrefabs(metroGltf.scene, BIOME_MAP.metro.layout),
      ...buildBiomePrefabs(bambooGltf.scene, BIOME_MAP.bamboo.layout),
      ...buildBiomePrefabs(riverGltf.scene, BIOME_MAP.river.layout),
      ...buildBiomePrefabs(canalGltf.scene, BIOME_MAP.canal.layout),
      ...buildBiomePrefabs(shrineGltf.scene, BIOME_MAP.shrine.layout),
      ...buildBiomePrefabs(crossingGltf.scene, BIOME_MAP.crossing.layout),
    ]
  }, [
    cityGltf.scene,
    metroGltf.scene,
    bambooGltf.scene,
    riverGltf.scene,
    canalGltf.scene,
    shrineGltf.scene,
    crossingGltf.scene,
  ])

  const scrollGroupRef = useRef(null)
  const meshRefs = useRef([])
  const lastCommandSeqRef = useRef(0)

  const streamRef = useRef({
    slots: Array.from({ length: TILE_SLOT_COUNT }, () => 'city'),
    slotIds: Array.from({ length: TILE_SLOT_COUNT }, (_, i) => i + 1),
    nextTileId: TILE_SLOT_COUNT + 1,
    crossingsBySeamId: new Map(),
    canalsByTileId: new Map(),
    slotMetroModes: Array.from({ length: TILE_SLOT_COUNT }, () => 'none'),
    prevRecycledBiome: 'city',
    relYBack: new Float32Array(TILE_SLOT_COUNT),
    relYFront: new Float32Array(TILE_SLOT_COUNT),
    relYCenter: new Float32Array(TILE_SLOT_COUNT),
    slotSlopes: new Float32Array(TILE_SLOT_COUNT),
    scrollOffset: 0,
    spawningBiome: 'city',
    pendingNextBiome: null,
    tilesRemaining: 2,
    lastReportedBiome: 'city',
  })

  // Rebuild relative vertical elevation chain, Metro curve modes & upload instanced matrices on slot change
  const syncBiomeInstances = useCallback(() => {
    const st = streamRef.current
    const slots = st.slots

    // 1. Compute dynamic Metro viaduct curve-enter / straight / curve-exit mode per slot
    //    using exact remembered `prevRecycledBiome` (zero snap when CurveEnter moves to slot 0!)
    //    and predicted next horizon biome (zero pop when CurveExit enters at slot 5!).
    const nextHorizonBiome =
      autoCycleBiomes && st.tilesRemaining <= 1
        ? st.spawningBiome === 'metro'
          ? 'city'
          : st.spawningBiome
        : st.spawningBiome
    st.slotMetroModes = computeSlotMetroModes(slots, st.prevRecycledBiome, nextHorizonBiome)

    // 2. Chain exact continuous elevation from rear tile (slot 0) to horizon tile (slot 5)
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

    // 3. Group active slot indices per biome + per Metro viaduct variant
    const slotsByBiome = {
      city: [],
      metro: [],
      bamboo: [],
      river: [],
      canal: [],
      shrine: [],
      crossing: [],
    }
    const metroSlotsByVariant = {
      straight: [],
      curveEnter: [],
      curveExit: [],
    }
    for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
      const bid = slots[k]
      if (slotsByBiome[bid]) {
        slotsByBiome[bid].push(k)
      }
      if (bid === 'metro') {
        const vm = st.slotMetroModes[k]
        if (metroSlotsByVariant[vm]) {
          metroSlotsByVariant[vm].push(k)
        }
      }
    }

    // 4. Populate each biome's InstancedMesh directly from pre-baked local tile matrices
    for (let bIdx = 0; bIdx < allBatches.length; bIdx += 1) {
      const batch = allBatches[bIdx]
      const mesh = meshRefs.current[bIdx]
      if (!mesh) continue

      const activeSlots = batch.viaductVariant
        ? metroSlotsByVariant[batch.viaductVariant] || []
        : slotsByBiome[batch.biomeId] || []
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
  }, [allBatches, autoCycleBiomes, showBuildings, showTrafficLights, tileLength])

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
      st.crossingsBySeamId.clear()
      st.canalsByTileId.clear()
      for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
        const tid = st.nextTileId
        st.nextTileId += 1
        st.slots[k] = targetId
        st.slotIds[k] = tid
        if (targetId === 'canal') {
          st.canalsByTileId.set(tid, {
            id: tid,
            z: 0,
            y: 0,
            flowDir: k % 2 === 0 ? 1 : -1,
            boats: [],
          })
        }
      }
      st.prevRecycledBiome = targetId
      st.spawningBiome = targetId
      st.pendingNextBiome = null
      st.tilesRemaining = randomRunLength(targetId)
      syncBiomeInstances()
    } else if (biomeCommand.type === 'streamCanal') {
      // Queue a dramatic Horizontal River Canal Crossing cleanly off-screen ahead (`slot 3` or `4`)
      // followed by a cozy winter biome on the far bank!
      const slot3Z = 0.5 * tileLength - st.scrollOffset
      const needMetroExit = st.slots[2] === 'metro'
      const boundarySlot = needMetroExit || slot3Z < 10.5 ? 4 : 3
      if (boundarySlot === 4) {
        st.slots[3] = st.slots[2]
      }
      const canalId = st.nextTileId
      st.nextTileId += 1
      st.slots[boundarySlot] = 'canal'
      st.slotIds[boundarySlot] = canalId
      st.canalsByTileId.set(canalId, {
        id: canalId,
        z: 0,
        y: 0,
        flowDir: Math.random() < 0.5 ? 1 : -1,
        boats: [],
      })

      const afterBiome = targetId === 'canal' ? pickRandomNextBiome('canal') : targetId
      let placedAfter = 0
      for (let k = boundarySlot + 1; k < TILE_SLOT_COUNT; k += 1) {
        st.slots[k] = afterBiome
        st.slotIds[k] = st.nextTileId
        st.nextTileId += 1
        placedAfter += 1
      }
      st.spawningBiome = afterBiome
      st.pendingNextBiome = null
      st.tilesRemaining = Math.max(1, randomRunLength(afterBiome) - placedAfter)
      syncBiomeInstances()
    } else if (biomeCommand.type === 'stream') {
      // Queue a dedicated spacious 28m flat `crossing` transition tile strictly off-screen ahead
      // (`zBack >= 10.5m`), followed immediately by `targetId` so the passing steam train glides
      // through an unobstructed 14.8m snow clearing with 14m flat jump/landing runways on both sides!
      const forceClosed = Boolean(biomeCommand.forceClosedCrossing)
      const slot3Z = 0.5 * tileLength - st.scrollOffset
      const needMetroExit = st.slots[2] === 'metro'
      const boundarySlot = needMetroExit || slot3Z < 10.5 ? 4 : 3
      if (boundarySlot === 4) {
        st.slots[3] = st.slots[2]
      }
      // Dedicated 1-tile flat Crossing clearing at `boundarySlot`
      const crossingId = st.nextTileId
      st.nextTileId += 1
      st.slots[boundarySlot] = 'crossing'
      st.slotIds[boundarySlot] = crossingId
      st.crossingsBySeamId.set(crossingId, {
        id: crossingId,
        z: 0,
        y: 0,
        closed: forceClosed ? true : Math.random() < 0.72,
        trainDir: Math.random() < 0.5 ? 1 : -1,
      })

      // Fill remaining ahead slots with `targetId` right past the crossing's 14m flat landing runway!
      let placedTargetCount = 0
      for (let k = boundarySlot + 1; k < TILE_SLOT_COUNT; k += 1) {
        st.slots[k] = targetId
        st.slotIds[k] = st.nextTileId
        st.nextTileId += 1
        placedTargetCount += 1
      }
      st.spawningBiome = targetId
      st.pendingNextBiome = null
      st.tilesRemaining = Math.max(1, randomRunLength(targetId) - placedTargetCount)
      syncBiomeInstances()
    }
  }, [biomeCommand, syncBiomeInstances, tileLength])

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
        st.prevRecycledBiome = st.slots[0]
        const retiredId = st.slotIds[0]
        st.crossingsBySeamId.delete(retiredId)
        st.canalsByTileId.delete(retiredId)
        for (let k = 0; k < TILE_SLOT_COUNT - 1; k += 1) {
          st.slots[k] = st.slots[k + 1]
          st.slotIds[k] = st.slotIds[k + 1]
        }

        if (autoCycleBiomes) {
          st.tilesRemaining -= 1
          if (st.tilesRemaining <= 0) {
            if (st.spawningBiome === 'crossing') {
              // Crossing clearing complete -> seamlessly begin the queued next main biome!
              const nextMain = st.pendingNextBiome || pickRandomNextBiome(st.prevRecycledBiome)
              st.spawningBiome = nextMain
              st.pendingNextBiome = null
              st.tilesRemaining = randomRunLength(nextMain)
            } else {
              // Main biome run complete -> insert a spacious 1-tile flat Railway Crossing transition!
              st.pendingNextBiome = pickRandomNextBiome(st.spawningBiome)
              st.spawningBiome = 'crossing'
              st.tilesRemaining = 1
            }
          }
        }
        const newId = st.nextTileId
        st.nextTileId += 1
        st.slots[TILE_SLOT_COUNT - 1] = st.spawningBiome
        st.slotIds[TILE_SLOT_COUNT - 1] = newId

        if (st.spawningBiome === 'crossing') {
          st.crossingsBySeamId.set(newId, {
            id: newId,
            z: 0,
            y: 0,
            closed: Math.random() < 0.72,
            trainDir: Math.random() < 0.5 ? 1 : -1,
          })
        }
        recycled = true
      }

      if (recycled) {
        syncBiomeInstances()
      }
    }

    // Evaluate continuous height at `cartZ` so the cart stays anchored at world Y = 0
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

    grp.position.set(0, -anchorY, -st.scrollOffset)

    // Update shared road elevation + elevated Metro track profile for all scene entities
    if (roadProfileRef?.current) {
      const prof = roadProfileRef.current
      prof.activeBiome = activeBiome
      prof.cartSlope = cartSlope
      prof.shrinePresence = activeBiome === 'shrine' ? 1.0 : hasShrineNear ? 0.55 : 0.0

      let hasMetro = false
      let metroMinZ = Infinity
      let metroMaxZ = -Infinity
      let metroDeckY = METRO_TRACK_RAIL_Y

      for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
        const seg = prof.segments[k]
        const zBack = (SLOT_OFFSET_INDEX[k] - 0.5) * tileLength - st.scrollOffset
        const zFront = zBack + tileLength
        const yBack = st.relYBack[k] - anchorY
        const yFront = st.relYFront[k] - anchorY
        const mMode = st.slotMetroModes[k]

        seg.biomeId = st.slots[k]
        seg.metroMode = mMode
        seg.zBack = zBack
        seg.zFront = zFront
        seg.yBack = yBack
        seg.yFront = yFront
        seg.slope = st.slotSlopes[k]

        if (seg.biomeId === 'metro') {
          hasMetro = true
          metroDeckY = yBack + METRO_TRACK_RAIL_Y
          const extBack = mMode === 'curveEnter' ? zFront - METRO_CURVE_TAIL_T * tileLength : zBack
          const extFront = mMode === 'curveExit' ? zBack + METRO_CURVE_TAIL_T * tileLength : zFront
          if (extBack < metroMinZ) metroMinZ = extBack
          if (extFront > metroMaxZ) metroMaxZ = extFront
        }
      }

      prof.hasMetro = hasMetro
      prof.metroRunMinZ = hasMetro ? metroMinZ : 0
      prof.metroRunMaxZ = hasMetro ? metroMaxZ : 0
      prof.metroDeckY = metroDeckY

      // Update live world (z, y) centered dead-middle on every active `crossing` transition tile
      // (14.0m clear runway before AND 14.0m clear runway after the tracks — zero overlap with houses/Shrine!)
      const activeCrossings = prof.crossings
      activeCrossings.length = 0
      for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
        if (st.slots[k] !== 'crossing') continue
        const tileId = st.slotIds[k]
        let c = st.crossingsBySeamId.get(tileId)
        if (!c) {
          c = {
            id: tileId,
            z: 0,
            y: 0,
            closed: Math.random() < 0.72,
            trainDir: Math.random() < 0.5 ? 1 : -1,
          }
          st.crossingsBySeamId.set(tileId, c)
        }
        const seg = prof.segments[k]
        c.z = 0.5 * (seg.zBack + seg.zFront)
        c.y = 0.5 * (seg.yBack + seg.yFront)
        activeCrossings.push(c)
      }

      // Update live world (z, y) centered dead-middle on every active `canal` horizontal river tile
      const activeCanals = prof.canals
      activeCanals.length = 0
      for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
        if (st.slots[k] !== 'canal') continue
        const tileId = st.slotIds[k]
        let cn = st.canalsByTileId.get(tileId)
        if (!cn) {
          cn = {
            id: tileId,
            z: 0,
            y: 0,
            flowDir: Math.random() < 0.5 ? 1 : -1,
            boats: [],
          }
          st.canalsByTileId.set(tileId, cn)
        }
        const seg = prof.segments[k]
        cn.z = 0.5 * (seg.zBack + seg.zFront)
        cn.y = 0.5 * (seg.yBack + seg.yFront)
        activeCanals.push(cn)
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

for (const biome of ALL_BIOMES) {
  useGLTF.preload(biome.modelUrl, DRACO_DECODER_PATH)
}
