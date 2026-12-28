import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { sampleRoadProfile } from '../../config/environments/biomes'
import {
  getGiftPaletteIndex,
  getInstancedGiftToonMaterial,
  getToonMaterial,
} from '../../utils/toonMaterial'

const GIFT_POOL_SIZE = 14
const PUFF_POOL_SIZE = 32
const GRAVITY = -13.5
const GROUND_HALF_HEIGHT = 0.104
const MAX_DISTANCE_BEHIND = 18.0
const SLIP_DURATION = 0.28
const HALF_PI = Math.PI / 2

/**
 * Authentic box + ribbon color pairs pulled directly from the sleigh's gift palette.
 */
const CART_GIFT_COMBOS = [
  ['Mat_Gift_Red', 'Mat_Gift_Yellow'],
  ['Mat_Gift_Green', 'Mat_Gift_Red'],
  ['Mat_Gift_Blue', 'Mat_Gift_Yellow'],
  ['Mat_Gift_Pink', 'Mat_Gift_Yellow'],
  ['Mat_Gift_Purple', 'Mat_Gift_Pink'],
  ['Mat_Gift_Teal', 'Mat_Gift_Red'],
  ['Mat_Gift_Yellow', 'Mat_Gift_Purple'],
  ['Mat_Gift_Green', 'Mat_Gift_Yellow'],
  ['Mat_Gift_Blue', 'Mat_Gift_Red'],
  ['Mat_Gift_Red', 'Mat_Gift_Blue'],
  ['Mat_Gift_Purple', 'Mat_Gift_Red'],
  ['Mat_Gift_Yellow', 'Mat_Gift_Red'],
]

function snapNearestRightAngle(rad) {
  return Math.round(rad / HALF_PI) * HALF_PI
}

function createGiftSlot() {
  return {
    active: false,
    phase: 'idle', // 'slipping' | 'falling' | 'settled'
    age: 0,
    maxAge: 5.5,
    bounces: 0,
    baseScale: 1,
    sideOffset: 0,
    lipApexY: 0.28,
    lipBackDist: 0.28,
    slipRotStart: new THREE.Euler(),
    pos: new THREE.Vector3(),
    spawnPos: new THREE.Vector3(),
    backDir: new THREE.Vector3(0, 0, -1),
    rightDir: new THREE.Vector3(1, 0, 0),
    vel: new THREE.Vector3(),
    rot: new THREE.Euler(),
    angVel: new THREE.Vector3(),
    targetFlatX: 0,
    targetFlatZ: 0,
  }
}

function createPuffSlot() {
  return {
    active: false,
    age: 0,
    maxAge: 0.42,
    baseScale: 1,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    backDir: new THREE.Vector3(0, 0, -1),
  }
}

const ZERO_MAT = new THREE.Matrix4().makeScale(0, 0, 0)

/**
 * 100% GPU-instanced (`THREE.InstancedMesh`), zero-allocation endless stream of
 * gifts naturally slipping & falling off the back of the moving sleigh onto the snow road.
 *
 * Renders ALL 14 pooled falling gifts (with bows & toon outlines) + ALL 32 outlined
 * snow impact puffs in just **7 GPU draw calls total** using the shared 6.2 KB `gift.glb`.
 */
export function FallingGiftsSystem({
  anchorRef,
  lanePhysicsRef = null,
  santaPhysicsRef = null,
  roadProfileRef = null,
  cartSpeed = 6.0,
  playing = true,
  timeScale = 1.0,
  enabled = true,
}) {
  const { scene } = useGLTF(ASSETS.models.gift, DRACO_DECODER_PATH)

  const parts = useMemo(() => {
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

    const boxPaletteAttr = new THREE.InstancedBufferAttribute(new Float32Array(GIFT_POOL_SIZE), 1)
    const ribPaletteAttr = new THREE.InstancedBufferAttribute(new Float32Array(GIFT_POOL_SIZE), 1)
    const bowPaletteAttr = new THREE.InstancedBufferAttribute(new Float32Array(GIFT_POOL_SIZE), 1)

    const boxGeo = rawBoxGeo.clone()
    boxGeo.setAttribute('aGiftPaletteIdx', boxPaletteAttr)

    const ribbonGeo = rawRibbonGeo.clone()
    ribbonGeo.setAttribute('aGiftPaletteIdx', ribPaletteAttr)

    const boxOutlineGeo = rawBoxOutlineGeo ? rawBoxOutlineGeo.clone() : null

    const bowGeo = rawBowGeo ? rawBowGeo.clone() : null
    if (bowGeo) {
      bowGeo.setAttribute('aGiftPaletteIdx', bowPaletteAttr)
    }
    const bowOutlineGeo = rawBowOutlineGeo ? rawBowOutlineGeo.clone() : null

    const puffGeo = new THREE.IcosahedronGeometry(0.072, 0)
    const puffMat = new THREE.MeshBasicMaterial({ color: '#ffffff' })
    const puffOutlineGeo = new THREE.IcosahedronGeometry(0.081, 0)
    const puffOutlineMat = new THREE.MeshBasicMaterial({
      color: '#6e829e',
      side: THREE.BackSide,
    })

    return {
      boxGeo,
      ribbonGeo,
      boxOutlineGeo,
      bowGeo,
      bowOutlineGeo,
      instancedMat: getInstancedGiftToonMaterial(),
      outlineMat: getToonMaterial('Mat_ToonOutline'),
      puffGeo,
      puffMat,
      puffOutlineGeo,
      puffOutlineMat,
    }
  }, [scene])

  useEffect(() => {
    if (!parts) return undefined
    return () => {
      parts.boxGeo?.dispose()
      parts.ribbonGeo?.dispose()
      parts.boxOutlineGeo?.dispose()
      parts.bowGeo?.dispose()
      parts.bowOutlineGeo?.dispose()
      parts.puffGeo?.dispose()
      parts.puffMat?.dispose()
      parts.puffOutlineGeo?.dispose()
      parts.puffOutlineMat?.dispose()
    }
  }, [parts])

  const boxInstRef = useRef(null)
  const ribInstRef = useRef(null)
  const boxOutInstRef = useRef(null)
  const bowInstRef = useRef(null)
  const bowOutInstRef = useRef(null)
  const puffInstRef = useRef(null)
  const puffOutInstRef = useRef(null)

  const giftPoolRef = useRef(null)
  const puffPoolRef = useRef(null)
  const scratchRef = useRef(null)
  const spawnTimerRef = useRef(0.35)
  const driftSprayTimerRef = useRef(0)
  const santaSprayTimerRef = useRef(0)
  const lastSantaJumpSeqRef = useRef(0)
  const lastDoubleJumpSeqRef = useRef(0)
  const lastSleighLandSeqRef = useRef(0)
  const lastComboRef = useRef(-1)
  const clearedOnceRef = useRef(false)

  useFrame((_, rawDelta) => {
    if (!parts) return
    const boxInst = boxInstRef.current
    const ribInst = ribInstRef.current
    if (!boxInst || !ribInst) return

    const boxOutInst = boxOutInstRef.current
    const bowInst = bowInstRef.current
    const bowOutInst = bowOutInstRef.current
    const puffInst = puffInstRef.current
    const puffOutInst = puffOutInstRef.current

    if (!giftPoolRef.current) {
      giftPoolRef.current = Array.from({ length: GIFT_POOL_SIZE }, createGiftSlot)
    }
    if (!puffPoolRef.current) {
      puffPoolRef.current = Array.from({ length: PUFF_POOL_SIZE }, createPuffSlot)
    }
    if (!scratchRef.current) {
      scratchRef.current = {
        worldPos: new THREE.Vector3(),
        worldQuat: new THREE.Quaternion(),
        backward: new THREE.Vector3(),
        right: new THREE.Vector3(),
        targetVel: new THREE.Vector3(),
        deltaPos: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        scale: new THREE.Vector3(),
        bowPos: new THREE.Vector3(),
        mat4: new THREE.Matrix4(),
        idQuat: new THREE.Quaternion(),
        roadSample: { y: 0, slope: 0, biomeId: 'city' },
      }
    }

    const gifts = giftPoolRef.current
    const puffs = puffPoolRef.current
    const s = scratchRef.current

    if (!clearedOnceRef.current) {
      for (let i = 0; i < GIFT_POOL_SIZE; i += 1) {
        boxInst.setMatrixAt(i, ZERO_MAT)
        ribInst.setMatrixAt(i, ZERO_MAT)
        if (boxOutInst) boxOutInst.setMatrixAt(i, ZERO_MAT)
        if (bowInst) bowInst.setMatrixAt(i, ZERO_MAT)
        if (bowOutInst) bowOutInst.setMatrixAt(i, ZERO_MAT)
      }
      for (let i = 0; i < PUFF_POOL_SIZE; i += 1) {
        if (puffInst) puffInst.setMatrixAt(i, ZERO_MAT)
        if (puffOutInst) puffOutInst.setMatrixAt(i, ZERO_MAT)
      }
      boxInst.instanceMatrix.needsUpdate = true
      ribInst.instanceMatrix.needsUpdate = true
      if (boxOutInst) boxOutInst.instanceMatrix.needsUpdate = true
      if (bowInst) bowInst.instanceMatrix.needsUpdate = true
      if (bowOutInst) bowOutInst.instanceMatrix.needsUpdate = true
      if (puffInst) puffInst.instanceMatrix.needsUpdate = true
      if (puffOutInst) puffOutInst.instanceMatrix.needsUpdate = true
      clearedOnceRef.current = true
    }

    if (!enabled) {
      let dirtyG = false
      for (let i = 0; i < GIFT_POOL_SIZE; i += 1) {
        if (gifts[i].active) {
          gifts[i].active = false
          boxInst.setMatrixAt(i, ZERO_MAT)
          ribInst.setMatrixAt(i, ZERO_MAT)
          if (boxOutInst) boxOutInst.setMatrixAt(i, ZERO_MAT)
          if (bowInst) bowInst.setMatrixAt(i, ZERO_MAT)
          if (bowOutInst) bowOutInst.setMatrixAt(i, ZERO_MAT)
          dirtyG = true
        }
      }
      let dirtyP = false
      for (let i = 0; i < PUFF_POOL_SIZE; i += 1) {
        if (puffs[i].active) {
          puffs[i].active = false
          if (puffInst) puffInst.setMatrixAt(i, ZERO_MAT)
          if (puffOutInst) puffOutInst.setMatrixAt(i, ZERO_MAT)
          dirtyP = true
        }
      }
      if (dirtyG) {
        boxInst.instanceMatrix.needsUpdate = true
        ribInst.instanceMatrix.needsUpdate = true
        if (boxOutInst) boxOutInst.instanceMatrix.needsUpdate = true
        if (bowInst) bowInst.instanceMatrix.needsUpdate = true
        if (bowOutInst) bowOutInst.instanceMatrix.needsUpdate = true
      }
      if (dirtyP) {
        if (puffInst) puffInst.instanceMatrix.needsUpdate = true
        if (puffOutInst) puffOutInst.instanceMatrix.needsUpdate = true
      }
      return
    }

    if (!playing) return

    const dt = Math.min(rawDelta, 0.05) * timeScale
    if (dt <= 0) return

    const anchor = anchorRef?.current
    const speed = Math.max(0.5, cartSpeed)

    const spawnSnowPuffs = (impactPos, backDir, rightDir) => {
      let spawned = 0
      for (let pIdx = 0; pIdx < PUFF_POOL_SIZE && spawned < 4; pIdx += 1) {
        const pf = puffs[pIdx]
        if (pf.active) continue
        pf.active = true
        pf.age = 0
        pf.maxAge = 0.40 + Math.random() * 0.14
        pf.baseScale = 0.8 + Math.random() * 0.5
        pf.backDir.copy(backDir)
        pf.pos.set(
          impactPos.x + (Math.random() - 0.5) * 0.14,
          0.06,
          impactPos.z + (Math.random() - 0.5) * 0.14,
        )
        const angle = (spawned / 4) * Math.PI * 2 + Math.random() * 0.6
        pf.vel
          .copy(backDir)
          .multiplyScalar(speed * 0.96 + Math.cos(angle) * 0.55)
          .addScaledVector(rightDir, Math.sin(angle) * 0.85)
        pf.vel.y = 0.95 + Math.random() * 0.45
        spawned += 1
      }
    }

    // 1. Update live anchor transform once per frame
    let hasAnchor = false
    if (anchor) {
      anchor.updateWorldMatrix(true, false)
      anchor.getWorldPosition(s.worldPos)
      anchor.getWorldQuaternion(s.worldQuat)

      s.backward.set(0, 0, -1).applyQuaternion(s.worldQuat)
      s.backward.y = 0
      if (s.backward.lengthSq() < 1e-4) {
        s.backward.set(0, 0, -1)
      } else {
        s.backward.normalize()
      }
      s.right.set(1, 0, 0).applyQuaternion(s.worldQuat)
      s.right.y = 0
      if (s.right.lengthSq() < 1e-4) {
        s.right.set(1, 0, 0)
      } else {
        s.right.normalize()
      }
      hasAnchor = true
    }

    let paletteDirty = false

    // 2. One-by-one spawn timer (scales gently with cart speed)
    if (hasAnchor) {
      spawnTimerRef.current -= dt
      if (spawnTimerRef.current <= 0) {
        const freeIdx = gifts.findIndex((g) => !g.active)
        if (freeIdx !== -1) {
          const slot = gifts[freeIdx]
          let comboIdx = Math.floor(Math.random() * CART_GIFT_COMBOS.length)
          if (comboIdx === lastComboRef.current) {
            comboIdx = (comboIdx + 1) % CART_GIFT_COMBOS.length
          }
          lastComboRef.current = comboIdx
          const [boxMatName, ribbonMatName] = CART_GIFT_COMBOS[comboIdx]

          const boxAttr = boxInst.geometry.getAttribute('aGiftPaletteIdx')
          const ribAttr = ribInst.geometry.getAttribute('aGiftPaletteIdx')
          const bowAttr = bowInst?.geometry.getAttribute('aGiftPaletteIdx')
          const ribIdx = getGiftPaletteIndex(ribbonMatName)
          if (boxAttr) boxAttr.setX(freeIdx, getGiftPaletteIndex(boxMatName))
          if (ribAttr) ribAttr.setX(freeIdx, ribIdx)
          if (bowAttr) bowAttr.setX(freeIdx, ribIdx)
          paletteDirty = true

          slot.active = true
          slot.phase = 'slipping'
          slot.age = 0
          slot.bounces = 0
          slot.baseScale = 0.92 + Math.random() * 0.16
          // Stay tightly inside the ±0.11m blind spot flanked by the brimming 4th-row rear gifts
          slot.sideOffset = (Math.random() - 0.5) * 0.10
          // Crests just over the Z=1.182 gold lip while staying BELOW the Z=1.53 overflowing mound!
          slot.lipApexY = 0.275 + Math.random() * 0.030
          slot.lipBackDist = 0.27 + Math.random() * 0.04
          slot.maxAge = Math.max(2.8, 5.8 - speed * 0.16)

          slot.backDir.copy(s.backward)
          slot.rightDir.copy(s.right)
          slot.pos.copy(s.worldPos).addScaledVector(s.right, slot.sideOffset)
          slot.spawnPos.copy(slot.pos)

          slot.slipRotStart.set(
            (Math.random() - 0.5) * 0.22,
            Math.random() * Math.PI * 2,
            (Math.random() - 0.5) * 0.22,
          )
          slot.rot.copy(slot.slipRotStart)
          slot.vel.set(0, 0, 0)
        }
        const baseInterval = Math.max(0.75, 1.75 - speed * 0.07)
        spawnTimerRef.current = baseInterval * (0.82 + Math.random() * 0.36)
      }
    }

    if (paletteDirty) {
      const boxAttr = boxInst.geometry.getAttribute('aGiftPaletteIdx')
      const ribAttr = ribInst.geometry.getAttribute('aGiftPaletteIdx')
      const bowAttr = bowInst?.geometry.getAttribute('aGiftPaletteIdx')
      if (boxAttr) boxAttr.needsUpdate = true
      if (ribAttr) ribAttr.needsUpdate = true
      if (bowAttr) bowAttr.needsUpdate = true
    }

    // 3. Step all active pooled instanced gifts
    let giftsDirty = false
    for (let i = 0; i < GIFT_POOL_SIZE; i += 1) {
      const slot = gifts[i]
      if (!slot.active) continue
      giftsDirty = true

      slot.age += dt
      let finalScale = slot.baseScale

      if (slot.phase === 'slipping') {
        const u = Math.min(1, slot.age / SLIP_DURATION)
        const rise = Math.sin(u * Math.PI * 0.78)
        const slideBack = (0.55 * u * u + 0.45 * u) * slot.lipBackDist

        if (hasAnchor) {
          slot.backDir.copy(s.backward)
          slot.rightDir.copy(s.right)
          slot.pos
            .copy(s.worldPos)
            .addScaledVector(s.right, slot.sideOffset * (1 + u * 0.5))
            .addScaledVector(s.backward, slideBack)
          slot.pos.y += rise * slot.lipApexY
          slot.spawnPos.copy(s.worldPos)
        } else {
          slot.pos.addScaledVector(slot.backDir, dt * 1.1)
        }

        slot.rot.set(
          slot.slipRotStart.x - u * 1.0,
          slot.slipRotStart.y + u * 0.35,
          slot.slipRotStart.z + Math.sign(slot.sideOffset || 1) * u * 0.22,
        )

        finalScale = slot.baseScale * (0.45 + 0.55 * Math.min(1, u * 2.0))

        if (u >= 1) {
          slot.phase = 'falling'
          const slipSpeed = Math.min(2.6, 0.9 + speed * 0.15) + Math.random() * 0.25
          const cartVelX = lanePhysicsRef?.current?.velX || 0
          const driftSide = slot.sideOffset * 2.2 + (Math.random() - 0.5) * 0.38
          slot.vel
            .copy(slot.backDir)
            .multiplyScalar(slipSpeed)
            .addScaledVector(slot.rightDir, driftSide)
          // Inherit real lateral sleigh velocity when a gift slips off during a lane-change drift!
          slot.vel.x += cartVelX * 0.55
          slot.vel.y = -(0.75 + Math.random() * 0.35)

          const tumbleRate = 3.2 + Math.min(speed * 0.22, 2.2) + Math.random() * 1.3
          slot.angVel.set(
            -tumbleRate,
            (Math.random() - 0.5) * 2.2,
            (Math.random() - 0.5) * 2.4,
          )
        }
      } else if (slot.phase === 'falling') {
        slot.vel.y += GRAVITY * dt

        s.targetVel.copy(slot.backDir).multiplyScalar(speed * 0.72)
        const airDrag = Math.min(1, dt * 1.15)
        slot.vel.x += (s.targetVel.x - slot.vel.x) * airDrag
        slot.vel.z += (s.targetVel.z - slot.vel.z) * airDrag

        slot.pos.addScaledVector(slot.vel, dt)

        slot.rot.x += slot.angVel.x * dt
        slot.rot.y += slot.angVel.y * dt
        slot.rot.z += slot.angVel.z * dt

        const roadY = roadProfileRef?.current
          ? sampleRoadProfile(roadProfileRef.current, slot.pos.z, s.roadSample).y
          : 0
        const floorY = roadY + GROUND_HALF_HEIGHT
        if (slot.pos.y <= floorY) {
          slot.pos.y = floorY
          const impactVy = Math.abs(slot.vel.y)

          if (slot.bounces === 0) {
            spawnSnowPuffs(slot.pos, slot.backDir, slot.rightDir)
          }

          if (slot.bounces < 2 && impactVy > 0.85) {
            slot.vel.y = Math.min(1.85, impactVy * (slot.bounces === 0 ? 0.34 : 0.26))
            s.targetVel.copy(slot.backDir).multiplyScalar(speed * 0.94)
            slot.vel.x = THREE.MathUtils.lerp(slot.vel.x, s.targetVel.x, 0.72)
            slot.vel.z = THREE.MathUtils.lerp(slot.vel.z, s.targetVel.z, 0.72)
            slot.angVel.x *= 0.68
            slot.angVel.y *= 0.65
            slot.angVel.z *= 0.68
            slot.bounces += 1
          } else {
            slot.phase = 'settled'
            slot.vel.y = 0
            slot.vel.copy(slot.backDir).multiplyScalar(speed)
            slot.targetFlatX = snapNearestRightAngle(slot.rot.x)
            slot.targetFlatZ = snapNearestRightAngle(slot.rot.z)
            slot.angVel.set(0, slot.angVel.y * 0.25, 0)
          }
        }
      } else if (slot.phase === 'settled') {
        slot.vel.copy(slot.backDir).multiplyScalar(speed)
        slot.pos.addScaledVector(slot.vel, dt)
        const settledRoadY = roadProfileRef?.current
          ? sampleRoadProfile(roadProfileRef.current, slot.pos.z, s.roadSample).y
          : 0
        slot.pos.y = settledRoadY + GROUND_HALF_HEIGHT

        const settleLerp = Math.min(1, dt * 11.0)
        slot.rot.x += (slot.targetFlatX - slot.rot.x) * settleLerp
        slot.rot.z += (slot.targetFlatZ - slot.rot.z) * settleLerp
        slot.rot.y += slot.angVel.y * dt
        slot.angVel.y *= Math.max(0, 1 - dt * 5.0)
      }

      if (slot.phase !== 'slipping') {
        s.deltaPos.subVectors(slot.pos, slot.spawnPos)
        const distBehind = Math.max(0, s.deltaPos.dot(slot.backDir))
        const fadeByAge = Math.max(0, Math.min(1, (slot.maxAge - slot.age) / 0.45))
        const fadeByDist = Math.max(0, Math.min(1, (MAX_DISTANCE_BEHIND - distBehind) / 2.8))
        finalScale = slot.baseScale * Math.min(fadeByAge, fadeByDist)

        if (finalScale <= 0.01 || slot.age >= slot.maxAge || distBehind >= MAX_DISTANCE_BEHIND) {
          slot.active = false
          boxInst.setMatrixAt(i, ZERO_MAT)
          ribInst.setMatrixAt(i, ZERO_MAT)
          if (boxOutInst) boxOutInst.setMatrixAt(i, ZERO_MAT)
          if (bowInst) bowInst.setMatrixAt(i, ZERO_MAT)
          if (bowOutInst) bowOutInst.setMatrixAt(i, ZERO_MAT)
          continue
        }
      }

      s.quat.setFromEuler(slot.rot)
      s.scale.setScalar(finalScale)
      s.mat4.compose(slot.pos, s.quat, s.scale)
      boxInst.setMatrixAt(i, s.mat4)
      ribInst.setMatrixAt(i, s.mat4)
      if (boxOutInst) boxOutInst.setMatrixAt(i, s.mat4)

      if (bowInst) {
        s.bowPos.set(0, 0.1042 * finalScale, 0).applyQuaternion(s.quat).add(slot.pos)
        s.mat4.compose(s.bowPos, s.quat, s.scale)
        bowInst.setMatrixAt(i, s.mat4)
        if (bowOutInst) bowOutInst.setMatrixAt(i, s.mat4)
      }
    }

    if (giftsDirty) {
      boxInst.instanceMatrix.needsUpdate = true
      ribInst.instanceMatrix.needsUpdate = true
      if (boxOutInst) boxOutInst.instanceMatrix.needsUpdate = true
      if (bowInst) bowInst.instanceMatrix.needsUpdate = true
      if (bowOutInst) bowOutInst.instanceMatrix.needsUpdate = true
    }

    // 4. Spawn stylized snow-drift spray puffs from the sleigh runners during active lane-change drifts
    //    AND energetic landing snow bursts when the sleigh touches down from jumping a steam train!
    const phys = lanePhysicsRef?.current
    if (phys && (phys.jumpY || 0) < 0.15 && Math.abs(phys.velX) > 1.65) {
      driftSprayTimerRef.current -= dt
      if (driftSprayTimerRef.current <= 0) {
        driftSprayTimerRef.current = 0.048
        const outwardSign = -Math.sign(phys.velX) // snow sprays opposite the slide direction!
        for (const runnerSide of [-0.54, 0.54]) {
          const freePuff = puffs.find((pf) => !pf.active)
          if (!freePuff) break
          freePuff.active = true
          freePuff.age = 0
          freePuff.maxAge = 0.34 + Math.random() * 0.14
          freePuff.baseScale = 0.85 + Math.min(0.6, Math.abs(phys.velX) * 0.08) + Math.random() * 0.35
          freePuff.backDir.set(0, 0, -1)
          const pz = (phys.z || 0.6) - 0.55 + (Math.random() - 0.5) * 0.75
          const pyRoad = roadProfileRef?.current
            ? sampleRoadProfile(roadProfileRef.current, pz, s.roadSample).y
            : 0
          freePuff.pos.set(
            phys.x + runnerSide + outwardSign * 0.14 + (Math.random() - 0.5) * 0.12,
            pyRoad + 0.07,
            pz,
          )
          freePuff.vel.set(
            outwardSign * (1.2 + Math.abs(phys.velX) * 0.32) + (Math.random() - 0.5) * 0.4,
            0.75 + Math.random() * 0.55,
            -(speed * 0.85 + Math.random() * 0.6),
          )
        }
      }
    }

    if (phys && (phys.jumpLandSeq || 0) !== lastSleighLandSeqRef.current) {
      lastSleighLandSeqRef.current = phys.jumpLandSeq || 0
      const lz = phys.z || 0.6
      const lyRoad = roadProfileRef?.current
        ? sampleRoadProfile(roadProfileRef.current, lz, s.roadSample).y
        : 0
      for (let k = 0; k < 6; k += 1) {
        const freePuff = puffs.find((pf) => !pf.active)
        if (!freePuff) break
        const side = k % 2 === 0 ? -1 : 1
        const zOff = (Math.floor(k / 2) - 1) * 0.75
        freePuff.active = true
        freePuff.age = 0
        freePuff.maxAge = 0.42 + Math.random() * 0.14
        freePuff.baseScale = 1.15 + Math.random() * 0.45
        freePuff.backDir.set(0, 0, -1)
        freePuff.pos.set(phys.x + side * 0.62, lyRoad + 0.08, lz + zOff)
        freePuff.vel.set(
          side * (1.8 + Math.random() * 0.9),
          1.25 + Math.random() * 0.65,
          -(speed * 0.78 + Math.random() * 0.5),
        )
      }
    }

    // 4b. Spawn snappy snow cut-puffs behind Santa's boots during agile lane changes,
    //     takeoff/landing bursts on single jump, and a crisp mid-air snow ring on Double Jump!
    const sPhys = santaPhysicsRef?.current
    if (sPhys && (sPhys.jumpY || 0) < 0.15 && Math.abs(sPhys.velX) > 3.0) {
      santaSprayTimerRef.current -= dt
      if (santaSprayTimerRef.current <= 0) {
        santaSprayTimerRef.current = 0.055
        const pushSign = -Math.sign(sPhys.velX)
        const freePuff = puffs.find((pf) => !pf.active)
        if (freePuff) {
          freePuff.active = true
          freePuff.age = 0
          freePuff.maxAge = 0.30 + Math.random() * 0.12
          freePuff.baseScale = 0.72 + Math.random() * 0.35
          freePuff.backDir.set(0, 0, -1)
          const spz = sPhys.z - 0.12 + (Math.random() - 0.5) * 0.16
          const spyRoad = roadProfileRef?.current
            ? sampleRoadProfile(roadProfileRef.current, spz, s.roadSample).y
            : 0
          freePuff.pos.set(
            sPhys.x + pushSign * 0.22 + (Math.random() - 0.5) * 0.12,
            spyRoad + 0.06,
            spz,
          )
          freePuff.vel.set(
            pushSign * (1.4 + Math.abs(sPhys.velX) * 0.22),
            0.65 + Math.random() * 0.4,
            -(speed * 0.85 + Math.random() * 0.4),
          )
        }
      }
    }

    if (sPhys && (sPhys.jumpBurstSeq || 0) !== lastSantaJumpSeqRef.current) {
      lastSantaJumpSeqRef.current = sPhys.jumpBurstSeq || 0
      const spyRoad = roadProfileRef?.current
        ? sampleRoadProfile(roadProfileRef.current, sPhys.z, s.roadSample).y
        : 0
      for (let k = 0; k < 3; k += 1) {
        const freePuff = puffs.find((pf) => !pf.active)
        if (!freePuff) break
        const ang = (k / 3) * Math.PI * 2 + Math.random() * 0.7
        freePuff.active = true
        freePuff.age = 0
        freePuff.maxAge = 0.34 + Math.random() * 0.1
        freePuff.baseScale = 0.85 + Math.random() * 0.3
        freePuff.backDir.set(0, 0, -1)
        freePuff.pos.set(
          sPhys.x + Math.cos(ang) * 0.2,
          spyRoad + (sPhys.jumpY || 0) + 0.07,
          sPhys.z + Math.sin(ang) * 0.2,
        )
        freePuff.vel.set(
          Math.cos(ang) * 1.35,
          0.9 + Math.random() * 0.45,
          -(speed * 0.72) + Math.sin(ang) * 0.7,
        )
      }
    }

    if (sPhys && (sPhys.doubleJumpBurstSeq || 0) !== lastDoubleJumpSeqRef.current) {
      lastDoubleJumpSeqRef.current = sPhys.doubleJumpBurstSeq || 0
      const spyRoad = roadProfileRef?.current
        ? sampleRoadProfile(roadProfileRef.current, sPhys.z, s.roadSample).y
        : 0
      const ringY = spyRoad + (sPhys.jumpY || 0) + 0.1
      for (let k = 0; k < 6; k += 1) {
        const freePuff = puffs.find((pf) => !pf.active)
        if (!freePuff) break
        const ang = (k / 6) * Math.PI * 2
        freePuff.active = true
        freePuff.age = 0
        freePuff.maxAge = 0.44 + Math.random() * 0.1
        freePuff.baseScale = 1.05 + Math.random() * 0.35
        freePuff.backDir.set(0, 0, -1)
        freePuff.pos.set(
          sPhys.x + Math.cos(ang) * 0.28,
          ringY,
          sPhys.z + Math.sin(ang) * 0.28,
        )
        freePuff.vel.set(
          Math.cos(ang) * 2.15,
          -0.35 + Math.random() * 0.35,
          -(speed * 0.45) + Math.sin(ang) * 1.4,
        )
      }
    }

    // 5. Step instanced snow impact & runner-drift spray puff particles
    let puffsDirty = false
    for (let i = 0; i < PUFF_POOL_SIZE; i += 1) {
      const pf = puffs[i]
      if (!pf.active) continue
      puffsDirty = true

      pf.age += dt
      const t = pf.age / pf.maxAge
      if (t >= 1) {
        pf.active = false
        if (puffInst) puffInst.setMatrixAt(i, ZERO_MAT)
        if (puffOutInst) puffOutInst.setMatrixAt(i, ZERO_MAT)
        continue
      }

      pf.vel.y -= 3.2 * dt
      pf.pos.addScaledVector(pf.vel, dt)
      if (pf.pos.y < 0.03) pf.pos.y = 0.03

      const puffScale = Math.max(0.001, pf.baseScale * Math.sin(t * Math.PI) * 1.15)
      s.scale.setScalar(puffScale)
      s.mat4.compose(pf.pos, s.idQuat, s.scale)
      if (puffInst) puffInst.setMatrixAt(i, s.mat4)
      if (puffOutInst) puffOutInst.setMatrixAt(i, s.mat4)
    }

    if (puffsDirty) {
      if (puffInst) puffInst.instanceMatrix.needsUpdate = true
      if (puffOutInst) puffOutInst.instanceMatrix.needsUpdate = true
    }
  })

  if (!parts) return null

  return (
    <group name="Falling_Gifts_Instanced_System">
      <instancedMesh
        ref={boxInstRef}
        args={[parts.boxGeo, parts.instancedMat, GIFT_POOL_SIZE]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      <instancedMesh
        ref={ribInstRef}
        args={[parts.ribbonGeo, parts.instancedMat, GIFT_POOL_SIZE]}
        castShadow
        receiveShadow
        frustumCulled={false}
      />
      {parts.boxOutlineGeo && parts.outlineMat && (
        <instancedMesh
          ref={boxOutInstRef}
          args={[parts.boxOutlineGeo, parts.outlineMat, GIFT_POOL_SIZE]}
          frustumCulled={false}
        />
      )}
      {parts.bowGeo && (
        <instancedMesh
          ref={bowInstRef}
          args={[parts.bowGeo, parts.instancedMat, GIFT_POOL_SIZE]}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      )}
      {parts.bowOutlineGeo && parts.outlineMat && (
        <instancedMesh
          ref={bowOutInstRef}
          args={[parts.bowOutlineGeo, parts.outlineMat, GIFT_POOL_SIZE]}
          frustumCulled={false}
        />
      )}
      <instancedMesh
        ref={puffInstRef}
        args={[parts.puffGeo, parts.puffMat, PUFF_POOL_SIZE]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={puffOutInstRef}
        args={[parts.puffOutlineGeo, parts.puffOutlineMat, PUFF_POOL_SIZE]}
        frustumCulled={false}
      />
    </group>
  )
}

useGLTF.preload(ASSETS.models.gift, DRACO_DECODER_PATH)
