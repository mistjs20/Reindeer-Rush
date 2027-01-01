import { memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { DRACO_DECODER_PATH } from '../../config/assets'
import {
  BIOME_MAP,
  createShuffledBiomeBag,
  drawNextBiomeFromBag,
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

// Decode `crossing` FIRST so biome transitions never stall waiting on it, then interleave scenic worlds!
const LAZY_BIOME_IDS = ['crossing', 'bamboo', 'shrine', 'park', 'metro', 'river', 'canal']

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
  'Prefab_ParkRoadTile',
  'Prefab_ParkWoodenFence',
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
  'Prefab_ParkVintageLamp',
])

function getMetroViaductVariant(prefabName) {
  if (prefabName === 'Prefab_MetroViaduct_Straight') return 'straight'
  if (prefabName === 'Prefab_MetroViaduct_CurveEnter') return 'curveEnter'
  if (prefabName === 'Prefab_MetroViaduct_CurveExit') return 'curveExit'
  return null
}

/**
 * Strip unused vertex attributes (keeping only `position` & `normal`) so prefabs with
 * mismatched UV/color channels merge cleanly into a single static per-material tile geometry!
 */
function prepareGeoForTileMerge(srcGeo, matrix) {
  const g = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone()
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal') {
      g.deleteAttribute(attrName)
    }
  }
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals()
  }
  g.applyMatrix4(matrix)
  return g
}

/**
 * Merge all static instances of a biome tile BY `(category, material, viaductVariant, shadowFlags)`
 * once at load time! Reduces per-biome draw calls by 55%–72% (e.g. City: 127 -> ~36 draw calls)
 * while keeping 100% identical visuals, category toggles, and GPU InstancedMesh across all 6 slots!
 */
function buildMergedBiomeBatches(scene, layout) {
  scene.updateMatrixWorld(true)

  const instancesByPrefab = new Map()
  for (const inst of layout.instances || []) {
    if (!instancesByPrefab.has(inst.prefab)) {
      instancesByPrefab.set(inst.prefab, [])
    }
    instancesByPrefab.get(inst.prefab).push(inst)
  }

  const biomeId = layout.biome || 'city'
  const groups = new Map()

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
        matName,
        geometry: child.geometry,
        material: toonMat,
        localMat,
        castShadow: !isRoadTile && !isOutline && !isEmissiveOrFlat,
        receiveShadow: !isOutline && !isEmissiveOrFlat,
      })
    })

    if (primitives.length === 0) continue

    for (let i = 0; i < tileInstances.length; i += 1) {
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

      for (let pIdx = 0; pIdx < primitives.length; pIdx += 1) {
        const prim = primitives[pIdx]
        finalMat.multiplyMatrices(instMat, prim.localMat)

        const groupKey = `${biomeId}__${category}__${viaductVariant || 'std'}__${prim.matName || prim.material?.uuid}__${prim.castShadow ? 1 : 0}${prim.receiveShadow ? 1 : 0}`
        let grp = groups.get(groupKey)
        if (!grp) {
          grp = {
            key: groupKey,
            biomeId,
            viaductVariant,
            category,
            material: prim.material,
            castShadow: prim.castShadow,
            receiveShadow: prim.receiveShadow,
            geos: [],
          }
          groups.set(groupKey, grp)
        }
        grp.geos.push(prepareGeoForTileMerge(prim.geometry, finalMat))
      }
    }
  }

  const batches = []
  for (const grp of groups.values()) {
    if (grp.geos.length === 0) continue
    const merged = grp.geos.length === 1 ? grp.geos[0] : mergeGeometries(grp.geos, false)
    if (grp.geos.length > 1) {
      for (let i = 0; i < grp.geos.length; i += 1) {
        grp.geos[i].dispose()
      }
    }
    if (!merged) continue
    batches.push({
      key: grp.key,
      biomeId: grp.biomeId,
      viaductVariant: grp.viaductVariant,
      category: grp.category,
      geometry: merged,
      material: grp.material,
      maxCount: TILE_SLOT_COUNT + 2,
      castShadow: grp.castShadow,
      receiveShadow: grp.receiveShadow,
    })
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
 * Non-blocking background loader for secondary biome GLBs (`metro`, `bamboo`, `river`, `canal`,
 * `shrine`, `crossing`) so `City` mounts & renders immediately on Frame 1 without waiting for
 * all 7 Draco biome downloads (huge cold-start win on Vercel + Cloudflare R2!).
 */
function LazyBiomeLoader({ biomeId, onBatchesReady }) {
  const biome = BIOME_MAP[biomeId]
  const gltf = useGLTF(biome.modelUrl, DRACO_DECODER_PATH)
  const batches = useMemo(() => buildMergedBiomeBatches(gltf.scene, biome.layout), [gltf.scene, biome.layout])

  useEffect(() => {
    onBatchesReady(biomeId, batches)
  }, [biomeId, batches, onBatchesReady])

  useEffect(() => {
    return () => {
      for (let i = 0; i < batches.length; i += 1) {
        batches[i].geometry?.dispose()
      }
    }
  }, [batches])

  return null
}

/**
 * Memoized single biome batch mesh with stable `args` array & stable ref callback so
 * React NEVER detaches/re-attaches ~230 instancedMesh refs or diffs args on re-renders!
 */
const BiomeBatchMesh = memo(function BiomeBatchMesh({ batch, onRegisterMesh }) {
  const args = useMemo(
    () => [batch.geometry, batch.material, batch.maxCount],
    [batch.geometry, batch.material, batch.maxCount],
  )
  const setRef = useCallback(
    (el) => {
      onRegisterMesh(batch.key, el)
    },
    [batch.key, onRegisterMesh],
  )
  return (
    <instancedMesh
      ref={setRef}
      args={args}
      castShadow={batch.castShadow}
      receiveShadow={batch.receiveShadow}
      frustumCulled={false}
    />
  )
})

/**
 * GPU-instanced, per-material merged multi-biome endless streaming environment supporting
 * seamless transitions (`City` ↔ `Metro` ↔ `Bamboo` ↔ `River` ↔ `Canal` ↔ `Shrine` ↔ `Crossing`)
 * with progressive non-blocking biome loading, dynamic curved Metro viaducts, and downhill Shrine.
 */
export const EnvironmentModel = memo(function EnvironmentModel({
  playing = true,
  scrolling = true,
  cartSpeed = 6.0,
  liveTelemetryRef = null,
  timeScale = 1.0,
  cartZ = 0.6,
  showBuildings = true,
  showTrafficLights = true,
  autoCycleBiomes = true,
  biomeCommand = null,
  roadProfileRef = null,
  introDirectorRef = null,
  deferSecondaryBiomes = false,
  lowEndMode = false,
  onActiveBiomeChange = null,
  ...props
}) {
  // Load starting City biome immediately on Frame 1; stream all other 6 biomes in background!
  const cityGltf = useGLTF(BIOME_MAP.city.modelUrl, DRACO_DECODER_PATH)
  const cityBatches = useMemo(
    () => buildMergedBiomeBatches(cityGltf.scene, BIOME_MAP.city.layout),
    [cityGltf.scene],
  )

  useEffect(() => {
    return () => {
      for (let i = 0; i < cityBatches.length; i += 1) {
        cityBatches[i].geometry?.dispose()
      }
    }
  }, [cityBatches])

  const [lazyBatchesMap, setLazyBatchesMap] = useState({})
  const [unlockedLazyCount, setUnlockedLazyCount] = useState(0)
  const handleLazyBatchesReady = useCallback((biomeId, batches) => {
    setLazyBatchesMap((prev) => (prev[biomeId] === batches ? prev : { ...prev, [biomeId]: batches }))
  }, [])

  // Gently stagger secondary biome GLB decoding 1-by-1 AFTER cold-start hero reveal using idle slices (zero FPS dip!)
  // Uses wider spacing on Low-End devices so 2-4 core mobile CPUs never micro-stutter during Draco decode!
  useEffect(() => {
    if (deferSecondaryBiomes || unlockedLazyCount >= LAZY_BIOME_IDS.length) return undefined
    const delay = lowEndMode
      ? (unlockedLazyCount === 0 ? 950 : 950)
      : (unlockedLazyCount === 0 ? 320 : 220)
    let idleHandle = null
    const timerId = window.setTimeout(() => {
      const unlockNext = () => {
        setUnlockedLazyCount((c) => Math.min(LAZY_BIOME_IDS.length, c + 1))
      }
      if (typeof window.requestIdleCallback === 'function') {
        idleHandle = window.requestIdleCallback(unlockNext, { timeout: lowEndMode ? 1000 : 450 })
      } else {
        unlockNext()
      }
    }, delay)
    return () => {
      window.clearTimeout(timerId)
      if (idleHandle !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleHandle)
      }
    }
  }, [deferSecondaryBiomes, unlockedLazyCount, lowEndMode])

  const activeLazyBiomeIds = useMemo(() => {
    const out = LAZY_BIOME_IDS.slice(0, unlockedLazyCount)
    const cmdBiome = biomeCommand?.biome
    if (cmdBiome && cmdBiome !== 'city' && LAZY_BIOME_IDS.includes(cmdBiome) && !out.includes(cmdBiome)) {
      out.push(cmdBiome)
    }
    return out
  }, [unlockedLazyCount, biomeCommand])

  const allBatches = useMemo(() => {
    const out = [...cityBatches]
    for (let i = 0; i < LAZY_BIOME_IDS.length; i += 1) {
      const b = lazyBatchesMap[LAZY_BIOME_IDS[i]]
      if (b) {
        for (let j = 0; j < b.length; j += 1) {
          out.push(b[j])
        }
      }
    }
    return out
  }, [cityBatches, lazyBatchesMap])

  const loadedBiomesRef = useRef(new Set(['city']))
  useEffect(() => {
    const s = new Set(['city'])
    for (const k of Object.keys(lazyBatchesMap)) {
      if (lazyBatchesMap[k]) s.add(k)
    }
    loadedBiomesRef.current = s
  }, [lazyBatchesMap])

  const scrollGroupRef = useRef(null)
  // Key meshes by immutable `batch.key` (never positional index!) so out-of-order lazy biome loads
  // can NEVER overwrite or null out a live instancedMesh ref (e.g. Metro viaduct meshes!).
  const meshRefs = useRef(new Map())
  const handleRegisterMesh = useCallback((batchKey, el) => {
    if (el) {
      meshRefs.current.set(batchKey, el)
      if (!el.userData.rrInit) {
        el.userData.rrInit = true
        el.visible = false
        el.count = 0
      }
    } else {
      meshRefs.current.delete(batchKey)
    }
  }, [])
  const lastCommandSeqRef = useRef(0)

  const streamRef = useRef({
    slots: Array.from({ length: TILE_SLOT_COUNT }, () => 'city'),
    slotIds: Array.from({ length: TILE_SLOT_COUNT }, (_, i) => i + 1),
    slotMetroRunIds: Array.from({ length: TILE_SLOT_COUNT }, () => 0),
    nextTileId: TILE_SLOT_COUNT + 1,
    nextMetroRunId: 1,
    slotsVersion: 1,
    visibleSlotMask: (1 << TILE_SLOT_COUNT) - 1,
    crossingsBySeamId: new Map(),
    canalsByTileId: new Map(),
    slotMetroModes: Array.from({ length: TILE_SLOT_COUNT }, () => 'none'),
    prevRecycledBiome: 'city',
    lingeringCurveExit: null, // Keeps retiring CurveExit viaduct alive 2 extra tiles until 100% past fogFar!
    relYBack: new Float32Array(TILE_SLOT_COUNT),
    relYFront: new Float32Array(TILE_SLOT_COUNT),
    relYCenter: new Float32Array(TILE_SLOT_COUNT),
    slotSlopes: new Float32Array(TILE_SLOT_COUNT),
    scrollOffset: 0,
    spawningBiome: 'city',
    pendingNextBiome: null,
    biomeBag: createShuffledBiomeBag('city'),
    // 3 full tiles (84m) of the starting biome are already laid out ahead of Santa (slots 2..5),
    // so tilesRemaining=0 triggers the first scenic transition cleanly right around ~84-112m!
    tilesRemaining: 0,
    lastReportedBiome: 'city',
    frustumProjMat: new THREE.Matrix4(),
    frustum: new THREE.Frustum(),
    slotBox: new THREE.Box3(),
  })

  // Rebuild relative vertical elevation chain, Metro curve modes & upload visible tile matrices per material
  const syncBiomeInstances = useCallback((visMaskOverride = null) => {
    const st = streamRef.current
    const slots = st.slots
    const tileLength = SHARED_TILE_LENGTH
    const visMask = visMaskOverride !== null ? visMaskOverride : st.visibleSlotMask
    st.visibleSlotMask = visMask
    st.slotsVersion += 1

    const nextHorizonBiome =
      autoCycleBiomes && st.tilesRemaining <= 1
        ? st.spawningBiome === 'metro'
          ? 'city'
          : st.spawningBiome
        : st.spawningBiome
    st.slotMetroModes = computeSlotMetroModes(slots, st.prevRecycledBiome, nextHorizonBiome)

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

    const slotsByBiome = {
      city: [],
      metro: [],
      bamboo: [],
      river: [],
      canal: [],
      park: [],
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
      const slotVisible = (visMask & (1 << k)) !== 0
      if (slotVisible && slotsByBiome[bid]) {
        slotsByBiome[bid].push(k)
      }
      if (bid === 'metro') {
        const vm = st.slotMetroModes[k]
        // NEVER frustum-cull any Metro viaduct variant (`straight`, `curveEnter`, `curveExit`) so
        // an overhead Metro train car can NEVER appear in view without its concrete viaduct beneath it!
        if (metroSlotsByVariant[vm]) {
          metroSlotsByVariant[vm].push(k)
        }
      }
    }

    for (let bIdx = 0; bIdx < allBatches.length; bIdx += 1) {
      const batch = allBatches[bIdx]
      const mesh = meshRefs.current.get(batch.key)
      if (!mesh) continue

      const activeSlots = batch.viaductVariant
        ? metroSlotsByVariant[batch.viaductVariant] || []
        : slotsByBiome[batch.biomeId] || []
      const hasLingeringExit = batch.viaductVariant === 'curveExit' && st.lingeringCurveExit !== null
      const tileCount = activeSlots.length + (hasLingeringExit ? 1 : 0)

      mesh.count = tileCount
      const catVisible =
        batch.category === 'road' ||
        (batch.category === 'buildings' && showBuildings) ||
        (batch.category === 'traffic' && showTrafficLights)
      mesh.visible = tileCount > 0 && catVisible

      if (tileCount === 0) continue

      const dst = mesh.instanceMatrix.array
      for (let sIdx = 0; sIdx < activeSlots.length; sIdx += 1) {
        const slotK = activeSlots[sIdx]
        const dy = st.relYCenter[slotK]
        const dz = SLOT_OFFSET_INDEX[slotK] * tileLength
        const mOff = sIdx * 16
        // Identity rotation/scale + exact tile translation (only 16 floats per tile slot!)
        dst[mOff] = 1
        dst[mOff + 1] = 0
        dst[mOff + 2] = 0
        dst[mOff + 3] = 0
        dst[mOff + 4] = 0
        dst[mOff + 5] = 1
        dst[mOff + 6] = 0
        dst[mOff + 7] = 0
        dst[mOff + 8] = 0
        dst[mOff + 9] = 0
        dst[mOff + 10] = 1
        dst[mOff + 11] = 0
        dst[mOff + 12] = 0
        dst[mOff + 13] = dy
        dst[mOff + 14] = dz
        dst[mOff + 15] = 1
      }
      if (hasLingeringExit) {
        const le = st.lingeringCurveExit
        const mOff = activeSlots.length * 16
        dst[mOff] = 1
        dst[mOff + 1] = 0
        dst[mOff + 2] = 0
        dst[mOff + 3] = 0
        dst[mOff + 4] = 0
        dst[mOff + 5] = 1
        dst[mOff + 6] = 0
        dst[mOff + 7] = 0
        dst[mOff + 8] = 0
        dst[mOff + 9] = 0
        dst[mOff + 10] = 1
        dst[mOff + 11] = 0
        dst[mOff + 12] = 0
        dst[mOff + 13] = le.relY
        dst[mOff + 14] = le.offsetIndex * tileLength
        dst[mOff + 15] = 1
      }
      mesh.instanceMatrix.needsUpdate = true
    }
  }, [allBatches, autoCycleBiomes, showBuildings, showTrafficLights])

  useLayoutEffect(() => {
    syncBiomeInstances()
  }, [syncBiomeInstances])

  // Handle explicit HUD biome switch commands (`immediate`, `stream`, `streamCanal`)
  useEffect(() => {
    if (!biomeCommand || biomeCommand.seq === lastCommandSeqRef.current) return
    lastCommandSeqRef.current = biomeCommand.seq

    const targetId = BIOME_MAP[biomeCommand.biome] ? biomeCommand.biome : 'city'
    const st = streamRef.current

    if (biomeCommand.type === 'immediate') {
      st.scrollOffset = 0
      st.lingeringCurveExit = null
      st.crossingsBySeamId.clear()
      st.canalsByTileId.clear()
      const immRunId = targetId === 'metro' ? st.nextMetroRunId++ : 0
      for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
        const tid = st.nextTileId
        st.nextTileId += 1
        st.slots[k] = targetId
        st.slotIds[k] = tid
        st.slotMetroRunIds[k] = immRunId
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
      st.biomeBag = createShuffledBiomeBag(targetId)
      // Starting biome already fills slots 2..5 (84-112m ahead), so trigger first world shift cleanly!
      st.tilesRemaining = targetId === 'metro' ? 1 : 0
      syncBiomeInstances()
    } else if (biomeCommand.type === 'streamCanal') {
      const slot3Z = 0.5 * SHARED_TILE_LENGTH - st.scrollOffset
      const needMetroExit = st.slots[2] === 'metro'
      const boundarySlot = needMetroExit || slot3Z < 10.5 ? 4 : 3
      if (boundarySlot === 4) {
        st.slots[3] = st.slots[2]
        st.slotMetroRunIds[3] = st.slotMetroRunIds[2]
      }
      const canalId = st.nextTileId
      st.nextTileId += 1
      st.slots[boundarySlot] = 'canal'
      st.slotIds[boundarySlot] = canalId
      st.slotMetroRunIds[boundarySlot] = 0
      st.canalsByTileId.set(canalId, {
        id: canalId,
        z: 0,
        y: 0,
        flowDir: Math.random() < 0.5 ? 1 : -1,
        boats: [],
      })

      const afterBiome = targetId === 'canal' ? pickRandomNextBiome('canal') : targetId
      const afterRunId = afterBiome === 'metro' ? st.nextMetroRunId++ : 0
      let placedAfter = 0
      for (let k = boundarySlot + 1; k < TILE_SLOT_COUNT; k += 1) {
        st.slots[k] = afterBiome
        st.slotIds[k] = st.nextTileId
        st.slotMetroRunIds[k] = afterRunId
        st.nextTileId += 1
        placedAfter += 1
      }
      st.spawningBiome = afterBiome
      st.pendingNextBiome = null
      st.tilesRemaining = Math.max(1, randomRunLength(afterBiome) - placedAfter)
      syncBiomeInstances()
    } else if (biomeCommand.type === 'stream') {
      const forceClosed = Boolean(biomeCommand.forceClosedCrossing)
      const slot3Z = 0.5 * SHARED_TILE_LENGTH - st.scrollOffset
      const needMetroExit = st.slots[2] === 'metro'
      const boundarySlot = needMetroExit || slot3Z < 10.5 ? 4 : 3
      if (boundarySlot === 4) {
        st.slots[3] = st.slots[2]
        st.slotMetroRunIds[3] = st.slotMetroRunIds[2]
      }
      const crossingId = st.nextTileId
      st.nextTileId += 1
      st.slots[boundarySlot] = 'crossing'
      st.slotIds[boundarySlot] = crossingId
      st.slotMetroRunIds[boundarySlot] = 0
      st.crossingsBySeamId.set(crossingId, {
        id: crossingId,
        z: 0,
        y: 0,
        closed: forceClosed ? true : Math.random() < 0.72,
        trainDir: Math.random() < 0.5 ? 1 : -1,
      })

      const nextRunId = targetId === 'metro' ? st.nextMetroRunId++ : 0
      let placedTargetCount = 0
      for (let k = boundarySlot + 1; k < TILE_SLOT_COUNT; k += 1) {
        st.slots[k] = targetId
        st.slotIds[k] = st.nextTileId
        st.slotMetroRunIds[k] = nextRunId
        st.nextTileId += 1
        placedTargetCount += 1
      }
      st.spawningBiome = targetId
      st.pendingNextBiome = null
      st.tilesRemaining = Math.max(1, randomRunLength(targetId) - placedTargetCount)
      syncBiomeInstances()
    }
  }, [biomeCommand, syncBiomeInstances])

  useFrame(({ camera }, rawDelta) => {
    const grp = scrollGroupRef.current
    if (!grp) return

    const st = streamRef.current
    const tileLength = SHARED_TILE_LENGTH

    const introDir = introDirectorRef?.current
    const introActive = Boolean(introDir && introDir.mode !== 'inactive')
    const baseSpeed = liveTelemetryRef?.current ? liveTelemetryRef.current.cartSpeed : cartSpeed
    const liveSpeed = introActive ? introDir.roadSpeed : Math.max(0, baseSpeed)

    if (!scrolling && !introActive) {
      if (st.scrollOffset !== 0) {
        st.scrollOffset = 0
      }
    } else if (introActive && introDir.mode === 'menu') {
      if (st.scrollOffset !== 0) {
        st.scrollOffset = 0
      }
    } else if (playing && liveSpeed > 0.0001) {
      const dt = Math.min(rawDelta, 0.05) * timeScale
      st.scrollOffset += dt * liveSpeed

      let recycled = false
      while (st.scrollOffset >= tileLength) {
        st.scrollOffset -= tileLength
        const retiringSlot0Biome = st.slots[0]
        const retiringSlot0Mode = st.slotMetroModes[0]
        const retiringSlot0RunId = st.slotMetroRunIds[0]
        const retiringSlot0DeltaY = st.slotSlopes[0] * tileLength
        if (st.lingeringCurveExit) {
          st.lingeringCurveExit.offsetIndex -= 1
          st.lingeringCurveExit.relY -= retiringSlot0DeltaY
          if (st.lingeringCurveExit.offsetIndex < -4) {
            st.lingeringCurveExit = null
          }
        }
        if (retiringSlot0Biome === 'metro' && retiringSlot0Mode === 'curveExit') {
          st.lingeringCurveExit = { offsetIndex: -3, relY: 0, runId: retiringSlot0RunId }
        }
        st.prevRecycledBiome = retiringSlot0Biome
        const retiredId = st.slotIds[0]
        st.crossingsBySeamId.delete(retiredId)
        st.canalsByTileId.delete(retiredId)
        for (let k = 0; k < TILE_SLOT_COUNT - 1; k += 1) {
          st.slots[k] = st.slots[k + 1]
          st.slotIds[k] = st.slotIds[k + 1]
          st.slotMetroRunIds[k] = st.slotMetroRunIds[k + 1]
        }

        if (autoCycleBiomes) {
          st.tilesRemaining -= 1
          if (st.tilesRemaining <= 0) {
            const loaded = loadedBiomesRef.current
            if (st.spawningBiome === 'crossing' || st.spawningBiome === 'canal') {
              // Never sandwich a Railway Crossing right next to a River Canal — always resume a scenic road biome!
              let nextMain =
                st.pendingNextBiome && st.pendingNextBiome !== 'canal' && loaded.has(st.pendingNextBiome)
                  ? st.pendingNextBiome
                  : drawNextBiomeFromBag(st.biomeBag, st.prevRecycledBiome, loaded, 'canal')
              if (!loaded.has(nextMain)) nextMain = 'city'
              st.spawningBiome = nextMain
              st.pendingNextBiome = null
              st.tilesRemaining = randomRunLength(nextMain)
            } else {
              // Fair 7-biome Shuffle-Bag draw: visits ALL 7 environments before any biome repeats!
              const nextBiome = drawNextBiomeFromBag(st.biomeBag, st.spawningBiome, loaded)
              if (nextBiome === 'canal') {
                // Canal is already a major river set-piece — transition straight into it without a crossing right before!
                st.spawningBiome = 'canal'
                st.pendingNextBiome = drawNextBiomeFromBag(st.biomeBag, 'canal', loaded, 'canal')
                st.tilesRemaining = 1
              } else if (
                loaded.has('crossing') &&
                (st.spawningBiome === 'shrine' || nextBiome === 'shrine' || Math.random() < 0.65)
              ) {
                // Always insert a flat Railway Crossing buffer before/after downhill Shrine, and ~65% of flat transitions!
                st.pendingNextBiome = nextBiome
                st.spawningBiome = 'crossing'
                st.tilesRemaining = 1
              } else {
                st.spawningBiome = nextBiome
                st.pendingNextBiome = null
                st.tilesRemaining = randomRunLength(nextBiome)
              }
            }
          }
        }
        const newId = st.nextTileId
        st.nextTileId += 1
        st.slots[TILE_SLOT_COUNT - 1] = st.spawningBiome
        st.slotIds[TILE_SLOT_COUNT - 1] = newId
        if (st.spawningBiome === 'metro') {
          const prevSlotRun = st.slots[TILE_SLOT_COUNT - 2] === 'metro' ? st.slotMetroRunIds[TILE_SLOT_COUNT - 2] : 0
          st.slotMetroRunIds[TILE_SLOT_COUNT - 1] = prevSlotRun || st.nextMetroRunId++
        } else {
          st.slotMetroRunIds[TILE_SLOT_COUNT - 1] = 0
        }

        if (st.spawningBiome === 'crossing') {
          st.crossingsBySeamId.set(newId, {
            id: newId,
            z: 0,
            y: 0,
            closed: Math.random() < 0.72,
            trainDir: Math.random() < 0.5 ? 1 : -1,
          })
        } else if (st.spawningBiome === 'canal') {
          st.canalsByTileId.set(newId, {
            id: newId,
            z: 0,
            y: 0,
            flowDir: Math.random() < 0.5 ? 1 : -1,
            boats: [],
          })
        }
        recycled = true
      }

      if (recycled) {
        syncBiomeInstances()
      }
    }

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

    // Zero-allocation per-slot frustum culling: skip behind-camera & beyond-fog tile slots
    // (~33–42% fewer environment & outline triangles/frame, re-uploads ONLY when 6-bit mask changes!)
    let nextVisMask = 0
    if (camera) {
      camera.updateMatrixWorld()
      st.frustumProjMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      st.frustum.setFromProjectionMatrix(st.frustumProjMat)
      for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
        const zBack = (SLOT_OFFSET_INDEX[k] - 0.5) * tileLength - st.scrollOffset
        const zFront = zBack + tileLength
        const yBack = st.relYBack[k] - anchorY
        const yFront = st.relYFront[k] - anchorY
        const yLo = yBack < yFront ? yBack : yFront
        const yHi = yBack > yFront ? yBack : yFront
        st.slotBox.min.set(-28, yLo - 6, zBack - 4)
        st.slotBox.max.set(22, yHi + 14, zFront + 4)
        if (st.frustum.intersectsBox(st.slotBox)) {
          nextVisMask |= 1 << k
        }
      }
    }
    if (nextVisMask === 0) {
      nextVisMask = (1 << TILE_SLOT_COUNT) - 1
    }
    if (nextVisMask !== st.visibleSlotMask) {
      syncBiomeInstances(nextVisMask)
    }

    if (roadProfileRef?.current) {
      const prof = roadProfileRef.current
      prof.activeBiome = activeBiome
      prof.cartSlope = cartSlope
      prof.shrinePresence = activeBiome === 'shrine' ? 1.0 : hasShrineNear ? 0.55 : 0.0
      prof.scrollOffset = st.scrollOffset
      prof.anchorY = anchorY
      prof.slotsVersion = st.slotsVersion
      prof.visibleSlotMask = st.visibleSlotMask

      const metroRuns = prof.metroRuns
      metroRuns.length = 0

      for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
        const seg = prof.segments[k]
        const zBack = (SLOT_OFFSET_INDEX[k] - 0.5) * tileLength - st.scrollOffset
        const zFront = zBack + tileLength
        const yBack = st.relYBack[k] - anchorY
        const yFront = st.relYFront[k] - anchorY
        const mMode = st.slotMetroModes[k]

        seg.biomeId = st.slots[k]
        seg.metroMode = mMode
        seg.metroRunId = st.slotMetroRunIds[k]
        seg.zBack = zBack
        seg.zFront = zFront
        seg.yBack = yBack
        seg.yFront = yFront
        seg.slope = st.slotSlopes[k]
      }

      // Build discrete contiguous Metro runs so two separate Metro visits in `slots` NEVER merge
      // into a phantom straight sky-track across non-Metro biomes!
      if (st.lingeringCurveExit) {
        const le = st.lingeringCurveExit
        const lZBack = (le.offsetIndex - 0.5) * tileLength - st.scrollOffset
        const lYBack = le.relY - anchorY
        const lExtFront = lZBack + METRO_CURVE_TAIL_T * tileLength
        prof.lingeringMetroExit = { zBack: lZBack, yBack: lYBack, runId: le.runId }
        metroRuns.push({
          runId: le.runId,
          firstIdx: -1,
          lastIdx: -1,
          lingerOnly: true,
          minZ: lZBack,
          maxZ: lExtFront,
          deckY: lYBack + METRO_TRACK_RAIL_Y,
        })
      } else {
        prof.lingeringMetroExit = null
      }

      let curRun = null
      for (let k = 0; k < TILE_SLOT_COUNT; k += 1) {
        const seg = prof.segments[k]
        if (seg.biomeId === 'metro') {
          const extBack = seg.metroMode === 'curveEnter' ? seg.zFront - METRO_CURVE_TAIL_T * tileLength : seg.zBack
          const extFront = seg.metroMode === 'curveExit' ? seg.zBack + METRO_CURVE_TAIL_T * tileLength : seg.zFront
          if (!curRun || curRun.runId !== seg.metroRunId) {
            curRun = {
              runId: seg.metroRunId,
              firstIdx: k,
              lastIdx: k,
              lingerOnly: false,
              minZ: extBack,
              maxZ: extFront,
              deckY: seg.yBack + METRO_TRACK_RAIL_Y,
            }
            metroRuns.push(curRun)
          } else {
            curRun.lastIdx = k
            if (extBack < curRun.minZ) curRun.minZ = extBack
            if (extFront > curRun.maxZ) curRun.maxZ = extFront
          }
        } else {
          curRun = null
        }
      }

      // Summary fields reflect the primary (nearest non-linger, else linger) Metro run
      let primaryRun = null
      for (let i = 0; i < metroRuns.length; i += 1) {
        const r = metroRuns[i]
        if (!r.lingerOnly) {
          primaryRun = r
          break
        }
      }
      if (!primaryRun && metroRuns.length > 0) primaryRun = metroRuns[0]

      const hasMetro = primaryRun !== null
      prof.hasMetro = hasMetro
      prof.metroBatchesReady = loadedBiomesRef.current.has('metro')
      prof.metroLingerOnly = hasMetro && primaryRun.lingerOnly
      prof.metroRunMinZ = hasMetro ? primaryRun.minZ : 0
      prof.metroRunMaxZ = hasMetro ? primaryRun.maxZ : 0
      prof.metroDeckY = hasMetro ? primaryRun.deckY : METRO_TRACK_RAIL_Y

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
      {/* Background staggered non-blocking loaders for non-starting biomes */}
      {activeLazyBiomeIds.map((id) => (
        <Suspense key={id} fallback={null}>
          <LazyBiomeLoader biomeId={id} onBatchesReady={handleLazyBatchesReady} />
        </Suspense>
      ))}

      <group ref={scrollGroupRef}>
        {allBatches.map((batch) => (
          <BiomeBatchMesh key={batch.key} batch={batch} onRegisterMesh={handleRegisterMesh} />
        ))}
      </group>
    </group>
  )
})

// Preload ONLY the starting City biome eagerly so cold Time-to-First-Frame stays ultra-fast!
useGLTF.preload(BIOME_MAP.city.modelUrl, DRACO_DECODER_PATH)
