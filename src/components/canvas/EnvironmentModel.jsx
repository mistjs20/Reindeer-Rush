import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import environmentLayout from '../../config/environmentLayout.json'
import { getToonMaterial } from '../../utils/toonMaterial'

// 6 seamless 28m tiles = 168m continuous endless street (always >= 70m ahead & behind through wrap!)
const TILE_INDICES = [-2, -1, 0, 1, 2, 3]

// Exact Blender Z-up -> glTF/Three.js Y-up basis change: (bx, by, bz) -> (bx, bz, -by)
const Q_B2G = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
const Q_B2G_INV = Q_B2G.clone().invert()

/**
 * GPU-instanced, infinitely scrolling Japanese winter night street loaded from
 * deduplicated Draco prefabs (`environment.glb`) + `environmentLayout.json`.
 *
 * - Every repeated prop & building across all 6 tiles (378+ placed objects spanning 168m)
 *   shares ONE GPU `THREE.InstancedMesh` per `(prefab, material-primitive)`.
 * - Scrolling is `O(1)` per frame (shifts a single parent group along `-Z` modulo `tileLength`
 *   at exact `cartSpeed` so fallen gifts stay locked to the moving asphalt with zero slip).
 */
const ROAD_BASE_PREFABS = new Set(['Prefab_RoadTile', 'Prefab_Guardrail'])
const TRAFFIC_AND_POLE_PREFABS = new Set([
  'Prefab_TrafficLight',
  'Prefab_UtilityPole',
  'Prefab_StreetLamp',
])

export function EnvironmentModel({
  playing = true,
  scrolling = true,
  cartSpeed = 6.0,
  timeScale = 1.0,
  showBuildings = true,
  showTrafficLights = true,
  ...props
}) {
  const { scene } = useGLTF(ASSETS.models.environment, DRACO_DECODER_PATH)
  const scrollGroupRef = useRef(null)
  const scrollOffsetRef = useRef(0)

  const tileLength = environmentLayout.tileLength || 28.0

  const batches = useMemo(() => {
    scene.updateMatrixWorld(true)

    // 1. Group layout instances by prefab node name
    const instancesByPrefab = new Map()
    for (const inst of environmentLayout.instances || []) {
      if (!instancesByPrefab.has(inst.prefab)) {
        instancesByPrefab.set(inst.prefab, [])
      }
      instancesByPrefab.get(inst.prefab).push(inst)
    }

    // 2. Collect every mesh primitive per prefab and pre-bake matrices across all 6 seamless tiles
    const result = []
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

      const isRoadTile = prefabName === 'Prefab_RoadTile'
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
          key: `${prefabName}__${matName}__${primitives.length}`,
          geometry: child.geometry,
          material: toonMat,
          localMat,
          castShadow: !isRoadTile && !isOutline && !isEmissiveOrFlat,
          receiveShadow: !isOutline && !isEmissiveOrFlat,
        })
      })

      if (primitives.length === 0) continue

      const totalCount = tileInstances.length * TILE_INDICES.length

      for (const prim of primitives) {
        const matrices = new Float32Array(totalCount * 16)
        let cursor = 0

        for (let tIdx = 0; tIdx < TILE_INDICES.length; tIdx += 1) {
          const tileOffsetZ = TILE_INDICES[tIdx] * tileLength

          for (let i = 0; i < tileInstances.length; i += 1) {
            const inst = tileInstances[i]
            const [bx, by, bz] = inst.locB
            const [rx, ry, rz] = inst.rotB
            const [sx, sy, sz] = inst.scaleB

            // Exact Blender Z-up -> Three.js Y-up transform
            eulerB.set(rx, ry, rz, 'XYZ')
            quatB.setFromEuler(eulerB)
            quatG.copy(Q_B2G).multiply(quatB).multiply(Q_B2G_INV)
            posG.set(bx, bz, -by + tileOffsetZ)
            scaleG.set(sx, sz, sy)

            instMat.compose(posG, quatG, scaleG)
            finalMat.multiplyMatrices(instMat, prim.localMat)
            finalMat.toArray(matrices, cursor * 16)
            cursor += 1
          }
        }

        result.push({
          key: prim.key,
          category,
          geometry: prim.geometry,
          material: prim.material,
          count: totalCount,
          matrices,
          castShadow: prim.castShadow,
          receiveShadow: prim.receiveShadow,
        })
      }
    }

    return result
  }, [scene, tileLength])

  const meshRefs = useRef([])

  useEffect(() => {
    for (let i = 0; i < batches.length; i += 1) {
      const mesh = meshRefs.current[i]
      if (!mesh) continue
      mesh.instanceMatrix.array.set(batches[i].matrices)
      mesh.instanceMatrix.needsUpdate = true
    }
  }, [batches])

  useFrame((_, rawDelta) => {
    const grp = scrollGroupRef.current
    if (!grp) return

    if (!scrolling) {
      if (scrollOffsetRef.current !== 0) {
        scrollOffsetRef.current = 0
        grp.position.z = 0
      }
      return
    }

    if (!playing) return

    const dt = Math.min(rawDelta, 0.05) * timeScale
    const speed = Math.max(0, cartSpeed)
    scrollOffsetRef.current = (scrollOffsetRef.current + dt * speed) % tileLength
    grp.position.z = -scrollOffsetRef.current
  })

  return (
    <group name="Endless_Japanese_Winter_Street" {...props}>
      <group ref={scrollGroupRef}>
        {batches.map((batch, idx) => {
          const isVisible =
            batch.category === 'road' ||
            (batch.category === 'buildings' && showBuildings) ||
            (batch.category === 'traffic' && showTrafficLights)
          return (
            <instancedMesh
              key={batch.key}
              ref={(el) => {
                meshRefs.current[idx] = el
              }}
              args={[batch.geometry, batch.material, batch.count]}
              visible={isVisible}
              castShadow={batch.castShadow}
              receiveShadow={batch.receiveShadow}
              frustumCulled={false}
            />
          )
        })}
      </group>
    </group>
  )
}

useGLTF.preload(ASSETS.models.environment, DRACO_DECODER_PATH)
