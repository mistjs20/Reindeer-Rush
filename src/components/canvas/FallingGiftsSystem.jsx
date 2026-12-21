import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { getToonMaterial } from '../../utils/toonMaterial'

const GIFT_POOL_SIZE = 14
const PUFF_POOL_SIZE = 32
const GRAVITY = -13.5
const GROUND_HALF_HEIGHT = 0.112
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
    lipApexY: 0.24,
    lipBackDist: 0.29,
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

/**
 * Pooled, zero-allocation endless stream of gifts naturally slipping & falling
 * off the back of the moving sleigh onto the snow road.
 *
 * Motion phases:
 * 1. `slipping`: Emerges unseen from `Gift_Drop_Anchor` (hidden behind the rear pile
 *    & below the rear wooden rim) and gently tips over the sleigh's back lip.
 * 2. `falling`: Drops naturally under gravity (no cannon-throw launch!) with gentle
 *    air drag and weighty backward tipping tumble.
 * 3. Ground impact: Spawns tiny toon snow puffs, executes a crisp low snow bounce,
 *    gets swept backward by the moving road at exact `cartSpeed`, and settles flat
 *    onto a box face before fading cleanly far behind.
 */
export function FallingGiftsSystem({
  anchorRef,
  cartSpeed = 6.0,
  playing = true,
  timeScale = 1.0,
  enabled = true,
}) {
  const { scene } = useGLTF(ASSETS.models.gift, DRACO_DECODER_PATH)

  const parts = useMemo(() => {
    let boxGeo = null
    let ribbonGeo = null
    let outlineGeo = null

    scene.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry) return
      const matName = obj.material?.name || ''
      if (matName.startsWith('Mat_Gift_Box')) {
        boxGeo = obj.geometry
      } else if (matName.startsWith('Mat_Gift_Ribbon')) {
        ribbonGeo = obj.geometry
      } else if (matName.startsWith('Mat_ToonOutline')) {
        outlineGeo = obj.geometry
      }
    })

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
      outlineGeo,
      outlineMat: getToonMaterial('Mat_ToonOutline'),
      defaultBoxMat: getToonMaterial('Mat_Gift_Red'),
      defaultRibbonMat: getToonMaterial('Mat_Gift_Yellow'),
      puffGeo,
      puffMat,
      puffOutlineGeo,
      puffOutlineMat,
    }
  }, [scene])

  const giftGroupRefs = useRef([])
  const boxMeshRefs = useRef([])
  const ribbonMeshRefs = useRef([])
  const puffMeshRefs = useRef([])

  const giftPoolRef = useRef(null)
  const puffPoolRef = useRef(null)
  const scratchRef = useRef(null)
  const spawnTimerRef = useRef(0.35)
  const lastComboRef = useRef(-1)

  useFrame((_, rawDelta) => {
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
      }
    }

    const gifts = giftPoolRef.current
    const puffs = puffPoolRef.current
    const s = scratchRef.current

    if (!enabled) {
      for (let i = 0; i < GIFT_POOL_SIZE; i += 1) {
        if (gifts[i].active) {
          gifts[i].active = false
          const grp = giftGroupRefs.current[i]
          if (grp) grp.visible = false
        }
      }
      for (let i = 0; i < PUFF_POOL_SIZE; i += 1) {
        if (puffs[i].active) {
          puffs[i].active = false
          const pm = puffMeshRefs.current[i]
          if (pm) pm.visible = false
        }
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
        const mesh = puffMeshRefs.current[pIdx]
        if (!mesh) continue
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
        mesh.position.copy(pf.pos)
        mesh.scale.setScalar(pf.baseScale)
        mesh.visible = true
        spawned += 1
      }
    }

    // 1. Update live anchor transform once per frame (used for spawning + smooth lip slip)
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

    // 2. One-by-one spawn timer (scales gently with cart speed)
    if (hasAnchor) {
      spawnTimerRef.current -= dt
      if (spawnTimerRef.current <= 0) {
        const freeIdx = gifts.findIndex((g) => !g.active)
        if (freeIdx !== -1) {
          const slot = gifts[freeIdx]
          const grp = giftGroupRefs.current[freeIdx]
          if (grp) {
            let comboIdx = Math.floor(Math.random() * CART_GIFT_COMBOS.length)
            if (comboIdx === lastComboRef.current) {
              comboIdx = (comboIdx + 1) % CART_GIFT_COMBOS.length
            }
            lastComboRef.current = comboIdx
            const [boxMatName, ribbonMatName] = CART_GIFT_COMBOS[comboIdx]

            const boxMesh = boxMeshRefs.current[freeIdx]
            const ribbonMesh = ribbonMeshRefs.current[freeIdx]
            if (boxMesh) boxMesh.material = getToonMaterial(boxMatName) || parts.defaultBoxMat
            if (ribbonMesh) ribbonMesh.material = getToonMaterial(ribbonMatName) || parts.defaultRibbonMat

            slot.active = true
            slot.phase = 'slipping'
            slot.age = 0
            slot.bounces = 0
            slot.baseScale = 0.84 + Math.random() * 0.18
            // Stay tightly inside the ±0.115m blind spot flanked by the tall rear-corner gift towers
            slot.sideOffset = (Math.random() - 0.5) * 0.11
            // Crests just over the Z=1.182 gold rim (center≈1.31) while staying BELOW the Z=1.43 rear gift wall!
            slot.lipApexY = 0.275 + Math.random() * 0.030
            slot.lipBackDist = 0.27 + Math.random() * 0.04
            slot.maxAge = Math.max(2.8, 5.8 - speed * 0.16)

            slot.backDir.copy(s.backward)
            slot.rightDir.copy(s.right)
            slot.pos
              .copy(s.worldPos)
              .addScaledVector(s.right, slot.sideOffset)
            slot.spawnPos.copy(slot.pos)

            slot.slipRotStart.set(
              (Math.random() - 0.5) * 0.22,
              Math.random() * Math.PI * 2,
              (Math.random() - 0.5) * 0.22,
            )
            slot.rot.copy(slot.slipRotStart)
            slot.vel.set(0, 0, 0)

            grp.position.copy(slot.pos)
            grp.rotation.copy(slot.rot)
            grp.scale.setScalar(slot.baseScale * 0.45)
            grp.visible = true
          }
        }
        const baseInterval = Math.max(0.75, 1.75 - speed * 0.07)
        spawnTimerRef.current = baseInterval * (0.82 + Math.random() * 0.36)
      }
    }

    // 3. Step all active pooled gifts
    for (let i = 0; i < GIFT_POOL_SIZE; i += 1) {
      const slot = gifts[i]
      if (!slot.active) continue
      const grp = giftGroupRefs.current[i]
      if (!grp) continue

      slot.age += dt

      // PHASE 1: Slide unseen from inside the brimming rear-rim blind spot and spill over the gold lip
      if (slot.phase === 'slipping') {
        const u = Math.min(1, slot.age / SLIP_DURATION)
        // Crosses the gold rim cleanly around u≈0.55 below the tall rear gift wall, pitching downward by u=1.0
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

        // Natural backward tipping tilt as it spills over the rim
        slot.rot.set(
          slot.slipRotStart.x - u * 1.0,
          slot.slipRotStart.y + u * 0.35,
          slot.slipRotStart.z + Math.sign(slot.sideOffset || 1) * u * 0.22,
        )

        // Ramp to full size while still hidden behind the tall rear-corner gifts & wooden rim (before u=0.55)
        const emergeScale = slot.baseScale * (0.45 + 0.55 * Math.min(1, u * 2.0))
        grp.position.copy(slot.pos)
        grp.rotation.copy(slot.rot)
        grp.scale.setScalar(emergeScale)

        // Release into natural gravity drop the moment it tips clear past the back rim
        if (u >= 1) {
          slot.phase = 'falling'
          const slipSpeed = Math.min(2.6, 0.9 + speed * 0.15) + Math.random() * 0.25
          const driftSide = (slot.sideOffset * 2.2) + (Math.random() - 0.5) * 0.38
          slot.vel
            .copy(slot.backDir)
            .multiplyScalar(slipSpeed)
            .addScaledVector(slot.rightDir, driftSide)
          // Already moving cleanly downward off the lip — zero upward throw!
          slot.vel.y = -(0.75 + Math.random() * 0.35)

          // Weighty, natural backward tumble spin
          const tumbleRate = 3.2 + Math.min(speed * 0.22, 2.2) + Math.random() * 1.3
          slot.angVel.set(
            -tumbleRate,
            (Math.random() - 0.5) * 2.2,
            (Math.random() - 0.5) * 2.4,
          )
        }
        continue
      }

      // PHASE 2: Natural gravity fall & snow impact bounce
      if (slot.phase === 'falling') {
        slot.vel.y += GRAVITY * dt

        // Subtle air resistance gently pulling the falling box backward relative to the speeding sleigh
        s.targetVel.copy(slot.backDir).multiplyScalar(speed * 0.72)
        const airDrag = Math.min(1, dt * 1.15)
        slot.vel.x += (s.targetVel.x - slot.vel.x) * airDrag
        slot.vel.z += (s.targetVel.z - slot.vel.z) * airDrag

        slot.pos.addScaledVector(slot.vel, dt)

        slot.rot.x += slot.angVel.x * dt
        slot.rot.y += slot.angVel.y * dt
        slot.rot.z += slot.angVel.z * dt

        if (slot.pos.y <= GROUND_HALF_HEIGHT) {
          slot.pos.y = GROUND_HALF_HEIGHT
          const impactVy = Math.abs(slot.vel.y)

          if (slot.bounces === 0) {
            spawnSnowPuffs(slot.pos, slot.backDir, slot.rightDir)
          }

          if (slot.bounces < 2 && impactVy > 0.85) {
            // Crisp low bounce on packed snow + immediate road-speed sweep behind the moving cart!
            slot.vel.y = Math.min(1.85, impactVy * (slot.bounces === 0 ? 0.34 : 0.26))
            s.targetVel.copy(slot.backDir).multiplyScalar(speed * 0.94)
            slot.vel.x = THREE.MathUtils.lerp(slot.vel.x, s.targetVel.x, 0.72)
            slot.vel.z = THREE.MathUtils.lerp(slot.vel.z, s.targetVel.z, 0.72)
            slot.angVel.x *= 0.68
            slot.angVel.y *= 0.65
            slot.angVel.z *= 0.68
            slot.bounces += 1
          } else {
            // Settle onto the moving snow road and snap cleanly to nearest flat face!
            slot.phase = 'settled'
            slot.vel.y = 0
            slot.vel.copy(slot.backDir).multiplyScalar(speed)
            slot.targetFlatX = snapNearestRightAngle(slot.rot.x)
            slot.targetFlatZ = snapNearestRightAngle(slot.rot.z)
            slot.angVel.set(0, slot.angVel.y * 0.25, 0)
          }
        }
      } else if (slot.phase === 'settled') {
        // PHASE 3: Resting flat on the snow road, receding smoothly at exact `cartSpeed`
        slot.vel.copy(slot.backDir).multiplyScalar(speed)
        slot.pos.addScaledVector(slot.vel, dt)
        slot.pos.y = GROUND_HALF_HEIGHT

        const settleLerp = Math.min(1, dt * 11.0)
        slot.rot.x += (slot.targetFlatX - slot.rot.x) * settleLerp
        slot.rot.z += (slot.targetFlatZ - slot.rot.z) * settleLerp
        slot.rot.y += slot.angVel.y * dt
        slot.angVel.y *= Math.max(0, 1 - dt * 5.0)
      }

      // Recycle smoothly once far behind the sleigh
      s.deltaPos.subVectors(slot.pos, slot.spawnPos)
      const distBehind = Math.max(0, s.deltaPos.dot(slot.backDir))
      const fadeByAge = Math.max(0, Math.min(1, (slot.maxAge - slot.age) / 0.45))
      const fadeByDist = Math.max(0, Math.min(1, (MAX_DISTANCE_BEHIND - distBehind) / 2.8))
      const finalScale = slot.baseScale * Math.min(fadeByAge, fadeByDist)

      if (finalScale <= 0.01 || slot.age >= slot.maxAge || distBehind >= MAX_DISTANCE_BEHIND) {
        slot.active = false
        grp.visible = false
        continue
      }

      grp.position.copy(slot.pos)
      grp.rotation.copy(slot.rot)
      grp.scale.setScalar(finalScale)
    }

    // 4. Step tiny snow impact puff particles
    for (let i = 0; i < PUFF_POOL_SIZE; i += 1) {
      const pf = puffs[i]
      if (!pf.active) continue
      const mesh = puffMeshRefs.current[i]
      if (!mesh) continue

      pf.age += dt
      const t = pf.age / pf.maxAge
      if (t >= 1) {
        pf.active = false
        mesh.visible = false
        continue
      }

      pf.vel.y -= 3.2 * dt
      pf.pos.addScaledVector(pf.vel, dt)
      if (pf.pos.y < 0.03) pf.pos.y = 0.03

      // Pop up fast, then shrink cleanly away
      const puffScale = pf.baseScale * Math.sin(t * Math.PI) * 1.15
      mesh.position.copy(pf.pos)
      mesh.scale.setScalar(Math.max(0.001, puffScale))
    }
  })

  if (!parts.boxGeo || !parts.ribbonGeo) return null

  return (
    <group name="Falling_Gifts_System">
      {Array.from({ length: GIFT_POOL_SIZE }, (_, idx) => (
        <group
          key={`gift-${idx}`}
          ref={(el) => {
            giftGroupRefs.current[idx] = el
          }}
          visible={false}
        >
          <mesh
            ref={(el) => {
              boxMeshRefs.current[idx] = el
            }}
            geometry={parts.boxGeo}
            material={parts.defaultBoxMat}
            castShadow
            receiveShadow
          />
          <mesh
            ref={(el) => {
              ribbonMeshRefs.current[idx] = el
            }}
            geometry={parts.ribbonGeo}
            material={parts.defaultRibbonMat}
            castShadow
            receiveShadow
          />
          {parts.outlineGeo && parts.outlineMat && (
            <mesh geometry={parts.outlineGeo} material={parts.outlineMat} />
          )}
        </group>
      ))}

      {Array.from({ length: PUFF_POOL_SIZE }, (_, idx) => (
        <group
          key={`puff-${idx}`}
          ref={(el) => {
            puffMeshRefs.current[idx] = el
          }}
          visible={false}
        >
          <mesh geometry={parts.puffGeo} material={parts.puffMat} />
          <mesh geometry={parts.puffOutlineGeo} material={parts.puffOutlineMat} />
        </group>
      ))}
    </group>
  )
}

useGLTF.preload(ASSETS.models.gift, DRACO_DECODER_PATH)
