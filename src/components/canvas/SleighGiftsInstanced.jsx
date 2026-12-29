import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import sleighGiftsLayout from '../../config/sleighGiftsLayout.json'
import {
  getGiftPaletteIndex,
  getInstancedGiftToonMaterial,
  getToonMaterial,
} from '../../utils/toonMaterial'

const TWO_PI = Math.PI * 2
const DEG_TO_RAD = Math.PI / 180

/**
 * Exact 1:1 tier shake parameters matching Blender's 120-frame verified zero-overlap bounce:
 * [ampZ, ampRadial, ampSway, rotXYDeg, rotZDeg]
 */
const TIER_SHAKE_PARAMS = {
  1: [0.008, 0.002, 0.002, 1.0, 1.0],
  2: [0.019, 0.006, 0.003, 2.2, 2.0],
  3: [0.032, 0.011, 0.004, 3.6, 3.2],
  4: [0.048, 0.016, 0.005, 5.4, 4.8],
  5: [0.068, 0.018, 0.007, 8.2, 7.2],
}

// Tier-proportional lateral gravity/inertia pull during lane changes: [maxSlideX (m), maxRollDeg, maxLiftZ (m)]
const TIER_INERTIA_PARAMS = {
  1: [0.004, 1.4, 0.001],
  2: [0.011, 3.6, 0.002],
  3: [0.022, 6.4, 0.004],
  4: [0.036, 10.2, 0.006],
  5: [0.054, 15.0, 0.009],
}

// Basis change quaternion: Blender Z-up -> glTF/Three.js Y-up: (bx, by, bz) -> (bx, bz, -by)
const Q_B2G = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
const Q_B2G_INV = Q_B2G.clone().invert()

/**
 * GPU-instanced sleigh cargo gift pile (`THREE.InstancedMesh`).
 *
 * Renders ALL 64 tightly-packed gifts (4 full rows + 4 crowning gifts on Row 5)
 * plus 10 cartoon bows in just **5 GPU draw calls total** (Boxes, Ribbons,
 * Box Outlines, Bows, Bow Outlines) using the shared 6.2 KB `gift.glb` prefab,
 * running the exact Blender-verified lively gallop-synced bounce with zero
 * per-frame allocations.
 */
export function SleighGiftsInstanced({
  playing = true,
  timeScale = 1,
  lanePhysicsRef = null,
  introDirectorRef = null,
}) {
  const { scene } = useGLTF(ASSETS.models.gift, DRACO_DECODER_PATH)

  const gifts = sleighGiftsLayout.gifts
  const unitSize = sleighGiftsLayout.unitSize || 0.2
  const loopDuration = sleighGiftsLayout.loopDuration || 5.0

  const bowGifts = useMemo(
    () => gifts.map((g, idx) => ({ gift: g, idx })).filter((item) => item.gift.hasBow),
    [gifts],
  )

  const resources = useMemo(() => {
    let rawBoxGeo = null
    let rawRibbonGeo = null
    let rawBoxOutlineGeo = null
    let rawBowGeo = null
    let rawBowOutlineGeo = null

    scene.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry) return
      const matName = obj.material?.name || ''
      if (matName.startsWith('Mat_Gift_Box')) {
        rawBoxGeo = obj.geometry
      } else if (matName.startsWith('Mat_Gift_Ribbon')) {
        rawRibbonGeo = obj.geometry
      } else if (matName.startsWith('Mat_ToonOutline_Box')) {
        rawBoxOutlineGeo = obj.geometry
      } else if (matName.startsWith('Mat_Gift_Bow')) {
        rawBowGeo = obj.geometry
      } else if (matName.startsWith('Mat_ToonOutline_Bow')) {
        rawBowOutlineGeo = obj.geometry
      }
    })

    if (!rawBoxGeo || !rawRibbonGeo) return null

    const boxCount = gifts.length
    const bowCount = bowGifts.length

    const boxPaletteArray = new Float32Array(boxCount)
    const ribPaletteArray = new Float32Array(boxCount)
    for (let i = 0; i < boxCount; i += 1) {
      boxPaletteArray[i] = getGiftPaletteIndex(gifts[i].boxMat)
      ribPaletteArray[i] = getGiftPaletteIndex(gifts[i].ribMat)
    }

    const bowPaletteArray = new Float32Array(Math.max(1, bowCount))
    for (let i = 0; i < bowCount; i += 1) {
      bowPaletteArray[i] = getGiftPaletteIndex(bowGifts[i].gift.ribMat)
    }

    const boxGeo = rawBoxGeo.clone()
    boxGeo.setAttribute('aGiftPaletteIdx', new THREE.InstancedBufferAttribute(boxPaletteArray, 1))

    const ribbonGeo = rawRibbonGeo.clone()
    ribbonGeo.setAttribute('aGiftPaletteIdx', new THREE.InstancedBufferAttribute(ribPaletteArray, 1))

    const boxOutlineGeo = rawBoxOutlineGeo ? rawBoxOutlineGeo.clone() : null

    const bowGeo = rawBowGeo ? rawBowGeo.clone() : null
    if (bowGeo) {
      bowGeo.setAttribute('aGiftPaletteIdx', new THREE.InstancedBufferAttribute(bowPaletteArray, 1))
    }
    const bowOutlineGeo = rawBowOutlineGeo ? rawBowOutlineGeo.clone() : null

    return {
      boxGeo,
      ribbonGeo,
      boxOutlineGeo,
      bowGeo,
      bowOutlineGeo,
      instancedMat: getInstancedGiftToonMaterial(),
      outlineMat: getToonMaterial('Mat_ToonOutline'),
    }
  }, [scene, gifts, bowGifts])

  useEffect(() => {
    if (!resources) return undefined
    return () => {
      resources.boxGeo?.dispose()
      resources.ribbonGeo?.dispose()
      resources.boxOutlineGeo?.dispose()
      resources.bowGeo?.dispose()
      resources.bowOutlineGeo?.dispose()
    }
  }, [resources])

  const boxMeshRef = useRef(null)
  const ribbonMeshRef = useRef(null)
  const boxOutlineMeshRef = useRef(null)
  const bowMeshRef = useRef(null)
  const bowOutlineMeshRef = useRef(null)

  const phaseRef = useRef(0)
  const initializedRef = useRef(false)
  const scratchRef = useRef(null)

  useFrame((_, rawDelta) => {
    if (!resources) return
    const boxMesh = boxMeshRef.current
    const ribbonMesh = ribbonMeshRef.current
    if (!boxMesh || !ribbonMesh) return

    if (!playing && initializedRef.current) return

    if (!scratchRef.current) {
      scratchRef.current = {
        eulerB: new THREE.Euler(0, 0, 0, 'XYZ'),
        quatB: new THREE.Quaternion(),
        quatG: new THREE.Quaternion(),
        posG: new THREE.Vector3(),
        offsetG: new THREE.Vector3(),
        scaleG: new THREE.Vector3(),
        mat4: new THREE.Matrix4(),
      }
    }

    const shakeScale =
      introDirectorRef?.current && introDirectorRef.current.mode !== 'inactive'
        ? introDirectorRef.current.sleighShakeScale
        : 1.0

    if (playing && shakeScale > 0.001) {
      const dt = Math.min(rawDelta, 0.05) * timeScale * shakeScale
      phaseRef.current = (phaseRef.current + dt) % loopDuration
    }

    const u = phaseRef.current / loopDuration
    const tau = TWO_PI * u
    const beatMain = 0.5 * (1.0 - Math.cos(10.0 * tau))
    const beatRipple = 0.5 * (1.0 - Math.cos(5.0 * tau + 0.9))
    const hop = (Math.pow(beatMain, 1.35) * 0.78 + beatRipple * 0.22) * shakeScale
    const sin5 = Math.sin(5.0 * tau) * shakeScale
    const cos5 = Math.cos(5.0 * tau) * shakeScale

    const s = scratchRef.current
    const boxOutlineMesh = boxOutlineMeshRef.current
    const bowMesh = bowMeshRef.current
    const bowOutlineMesh = bowOutlineMeshRef.current

    // Live centrifugal lateral G-force (-1.25..+1.25) from lane-switching physics:
    // Positive leanG pulls gifts outward toward +X (rolling around Blender +Y axis!)
    const leanG = lanePhysicsRef?.current?.leanG || 0
    const absLeanG = Math.abs(leanG)

    let bowCursor = 0

    for (let i = 0; i < gifts.length; i += 1) {
      const g = gifts[i]
      const params = TIER_SHAKE_PARAMS[g.tier] || TIER_SHAKE_PARAMS[1]
      const [ampZ, ampRadial, ampSway, rotXYDeg, rotZDeg] = params
      const inertia = TIER_INERTIA_PARAMS[g.tier] || TIER_INERTIA_PARAMS[1]
      const [maxSlideX, maxRollDeg, maxLiftZ] = inertia

      const ph1 = g.seed * 1.73
      const ph2 = g.seed * 2.41 + 0.7

      const bx0 = g.locB[0]
      const by0 = g.locB[1]
      const bz0 = g.locB[2]

      const rcx = bx0
      const rcy = by0 - 0.45
      const rLen = Math.hypot(rcx, rcy)
      const rxDir = rLen > 0.04 ? rcx / rLen : 0
      const ryDir = rLen > 0.04 ? rcy / rLen : 0

      // Slight organic variation per gift so stacked tiers ripple naturally under lateral gravity pull
      const giftInertiaScale = 0.86 + 0.28 * ((g.seed * 37) % 10) / 9
      const pullX = leanG * maxSlideX * giftInertiaScale
      const pullRollY = leanG * maxRollDeg * DEG_TO_RAD * giftInertiaScale
      const pullLiftZ = absLeanG * maxLiftZ * giftInertiaScale

      const dx = ampSway * sin5 + rxDir * ampRadial * hop + pullX
      const dy = ampSway * 0.65 * cos5 + ryDir * ampRadial * hop
      const shimmer = 1.0 + 0.04 * Math.sin(5.0 * tau + ph1)
      const dz = ampZ * hop * shimmer + pullLiftZ

      const rScale = g.rotScale ?? 1.0
      const rotXY = rotXYDeg * rScale * DEG_TO_RAD
      const rotZ = rotZDeg * rScale * DEG_TO_RAD
      const drx = rotXY * hop * Math.sin(5.0 * tau + ph1)
      const dry = rotXY * hop * Math.cos(5.0 * tau + ph2) + pullRollY
      const drz = rotZ * hop * Math.sin(5.0 * tau + ph1 * 0.5 + ph2) - leanG * 0.04 * (g.tier / 5)

      // Exact Blender Z-up -> Three.js Y-up basis conjugation: R_g = C * R_b * C^T
      s.eulerB.set(g.rotB[0] + drx, g.rotB[1] + dry, g.rotB[2] + drz, 'XYZ')
      s.quatB.setFromEuler(s.eulerB)
      s.quatG.copy(Q_B2G).multiply(s.quatB).multiply(Q_B2G_INV)

      const w = g.size[0]
      const d = g.size[1]
      const h = g.size[2]

      // Bottom-center in glTF space (bx, bz, -by), shifted +h/2 along local +Y to match centered Gift_Box_Prefab
      s.posG.set(bx0 + dx, bz0 + dz, -(by0 + dy))
      s.offsetG.set(0, h * 0.5, 0).applyQuaternion(s.quatG)
      s.offsetG.add(s.posG)

      s.scaleG.set(w / unitSize, h / unitSize, d / unitSize)
      s.mat4.compose(s.offsetG, s.quatG, s.scaleG)

      boxMesh.setMatrixAt(i, s.mat4)
      ribbonMesh.setMatrixAt(i, s.mat4)
      if (boxOutlineMesh) boxOutlineMesh.setMatrixAt(i, s.mat4)

      if (g.hasBow && bowMesh) {
        s.offsetG.set(0, h + 0.0042, 0).applyQuaternion(s.quatG)
        s.offsetG.add(s.posG)
        const bowScale = (w + d) / (unitSize * 2)
        s.scaleG.setScalar(bowScale)
        s.mat4.compose(s.offsetG, s.quatG, s.scaleG)
        bowMesh.setMatrixAt(bowCursor, s.mat4)
        if (bowOutlineMesh) bowOutlineMesh.setMatrixAt(bowCursor, s.mat4)
        bowCursor += 1
      }
    }

    boxMesh.visible = true
    ribbonMesh.visible = true
    if (boxOutlineMesh) boxOutlineMesh.visible = true
    if (bowMesh) bowMesh.visible = bowCursor > 0
    if (bowOutlineMesh) bowOutlineMesh.visible = bowCursor > 0
    boxMesh.instanceMatrix.needsUpdate = true
    ribbonMesh.instanceMatrix.needsUpdate = true
    if (boxOutlineMesh) boxOutlineMesh.instanceMatrix.needsUpdate = true
    if (bowMesh && bowCursor > 0) bowMesh.instanceMatrix.needsUpdate = true
    if (bowOutlineMesh && bowCursor > 0) bowOutlineMesh.instanceMatrix.needsUpdate = true
    initializedRef.current = true
  })

  if (!resources || gifts.length === 0) return null

  return (
    <group name="Sleigh_Gifts_Instanced">
      <instancedMesh
        ref={(el) => {
          boxMeshRef.current = el
          if (el && !el.userData.rrInit) {
            el.userData.rrInit = true
            el.visible = false
          }
        }}
        args={[resources.boxGeo, resources.instancedMat, gifts.length]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={(el) => {
          ribbonMeshRef.current = el
          if (el && !el.userData.rrInit) {
            el.userData.rrInit = true
            el.visible = false
          }
        }}
        args={[resources.ribbonGeo, resources.instancedMat, gifts.length]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      {resources.boxOutlineGeo && resources.outlineMat && (
        <instancedMesh
          ref={(el) => {
            boxOutlineMeshRef.current = el
            if (el && !el.userData.rrInit) {
              el.userData.rrInit = true
              el.visible = false
            }
          }}
          args={[resources.boxOutlineGeo, resources.outlineMat, gifts.length]}
          frustumCulled={false}
        />
      )}
      {bowGifts.length > 0 && resources.bowGeo && (
        <instancedMesh
          ref={(el) => {
            bowMeshRef.current = el
            if (el && !el.userData.rrInit) {
              el.userData.rrInit = true
              el.visible = false
            }
          }}
          args={[resources.bowGeo, resources.instancedMat, bowGifts.length]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      )}
      {bowGifts.length > 0 && resources.bowOutlineGeo && resources.outlineMat && (
        <instancedMesh
          ref={(el) => {
            bowOutlineMeshRef.current = el
            if (el && !el.userData.rrInit) {
              el.userData.rrInit = true
              el.visible = false
            }
          }}
          args={[resources.bowOutlineGeo, resources.outlineMat, bowGifts.length]}
          frustumCulled={false}
        />
      )}
    </group>
  )
}

useGLTF.preload(ASSETS.models.gift, DRACO_DECODER_PATH)
