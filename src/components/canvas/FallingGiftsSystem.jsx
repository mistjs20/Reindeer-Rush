import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import {
  CANAL_HALF_WIDTH,
  sampleRoadProfile,
  SHARED_ROAD_HALF_WIDTH,
} from '../../config/environments/biomes'
import {
  getGiftPaletteIndex,
  getInstancedGiftToonMaterial,
  getToonMaterial,
} from '../../utils/toonMaterial'

const LANE_WIDTH = (SHARED_ROAD_HALF_WIDTH * 2) / 3 // 3.25m per lane
const GIFT_POOL_SIZE = 16
const PUFF_POOL_SIZE = 56
const SPARKLE_POOL_SIZE = 40
const GRAVITY = -14.5
const UNIT_HALF_HEIGHT = 0.1042 // Exact half-height of unit Gift_Box_Prefab_Mesh
const MAX_DISTANCE_BEHIND = 18.0
const SLIP_DURATION = 0.24
const COLLECT_DURATION = 0.28
const TWO_PI = Math.PI * 2

// Collectible floating & pickup calibration
const GIFT_SCALE_MIN = 1.44
const GIFT_SCALE_RANGE = 0.22
const FLOAT_CLEARANCE = 0.24 // Always floats cleanly above road surface
const FLOAT_BOB_AMP = 0.085
const FLOAT_BOB_FREQ = 4.3
const FLOAT_SPIN_SPEED = 1.95
const MAGNET_RADIUS_XZ = 1.45
const COLLECT_RADIUS_XZ = 0.92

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

function nearestFullTurn(rad) {
  return Math.round(rad / TWO_PI) * TWO_PI
}

function createGiftSlot() {
  return {
    active: false,
    phase: 'idle', // 'slipping' | 'falling' | 'floating' | 'collecting'
    age: 0,
    floatAge: 0,
    collectAge: 0,
    maxAge: 6.0,
    bounces: 0,
    baseScale: 1.5,
    sideOffset: 0,
    lipApexY: 0.28,
    lipBackDist: 0.28,
    floatPhase: 0,
    targetLaneX: 0,
    hoverLift: 0,
    slipRotStart: new THREE.Euler(),
    pos: new THREE.Vector3(),
    spawnPos: new THREE.Vector3(),
    backDir: new THREE.Vector3(0, 0, -1),
    rightDir: new THREE.Vector3(1, 0, 0),
    vel: new THREE.Vector3(),
    rot: new THREE.Euler(),
    angVel: new THREE.Vector3(),
    targetUprightX: 0,
    targetUprightZ: 0,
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

function createSparkleSlot() {
  return {
    active: false,
    age: 0,
    maxAge: 0.36,
    baseScale: 1,
    spin: 0,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    rot: new THREE.Euler(),
  }
}

const ZERO_MAT = new THREE.Matrix4().makeScale(0, 0, 0)

const GIFT_HALO_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  #ifdef USE_INSTANCING
    vec4 mvPos = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
  #else
    vec4 mvPos = modelViewMatrix * vec4( position, 1.0 );
  #endif
  gl_Position = projectionMatrix * mvPos;
}
`

const GIFT_HALO_FRAG = /* glsl */ `
varying vec2 vUv;
void main() {
  vec2 d = ( vUv - 0.5 ) * 2.0;
  float r = length( d );
  if ( r > 1.0 ) discard;
  float core = pow( clamp( 1.0 - r, 0.0, 1.0 ), 2.2 ) * 0.36;
  float ring = exp( -pow( ( r - 0.72 ) / 0.11, 2.0 ) ) * 0.52;
  float alpha = core + ring;
  if ( alpha < 0.01 ) discard;
  vec3 col = mix( vec3( 1.0, 0.78, 0.24 ), vec3( 1.45, 1.28, 0.72 ), ring );
  gl_FragColor = vec4( col, alpha );
}
`

/**
 * 100% GPU-instanced (`THREE.InstancedMesh`), zero-allocation endless stream of
 * collectible gifts slipping off the moving sleigh, landing ALWAYS upright (bow on top),
 * hovering & spinning cleanly in Santa's 3 playable lanes, and vanishing with a pop-spin
 * golden sparkle burst when Santa touches them!
 */
export function FallingGiftsSystem({
  anchorRef,
  lanePhysicsRef = null,
  santaPhysicsRef = null,
  roadProfileRef = null,
  introDirectorRef = null,
  liveTelemetryRef = null,
  cartSpeed = 6.0,
  playing = true,
  resetSeq = 0,
  allowPickup = true,
  timeScale = 1.0,
  lowEndMode = false,
  enabled = true,
  onGiftCollected = null,
  onGiftMissed = null,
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

    // Festive HDR golden sparkle diamonds for gift collection vanish burst
    const sparkleGeo = new THREE.OctahedronGeometry(0.085, 0)
    const sparkleMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.9, 1.55, 0.55),
      toneMapped: false,
    })

    // Soft golden collectible ground ring underneath each floating gift (1 draw call!)
    const haloGeo = new THREE.PlaneGeometry(1.05, 1.05, 1, 1)
    haloGeo.rotateX(-Math.PI / 2)
    const haloMat = new THREE.ShaderMaterial({
      vertexShader: GIFT_HALO_VERT,
      fragmentShader: GIFT_HALO_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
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
      sparkleGeo,
      sparkleMat,
      haloGeo,
      haloMat,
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
      parts.sparkleGeo?.dispose()
      parts.sparkleMat?.dispose()
      parts.haloGeo?.dispose()
      parts.haloMat?.dispose()
    }
  }, [parts])

  const boxInstRef = useRef(null)
  const ribInstRef = useRef(null)
  const boxOutInstRef = useRef(null)
  const bowInstRef = useRef(null)
  const bowOutInstRef = useRef(null)
  const haloInstRef = useRef(null)
  const puffInstRef = useRef(null)
  const puffOutInstRef = useRef(null)
  const sparkleInstRef = useRef(null)

  const giftPoolRef = useRef(null)
  const puffPoolRef = useRef(null)
  const sparklePoolRef = useRef(null)
  const scratchRef = useRef(null)
  const spawnTimerRef = useRef(0.32)
  const driftSprayTimerRef = useRef(0)
  const santaSprayTimerRef = useRef(0)
  const lastSantaJumpSeqRef = useRef(0)
  const lastDoubleJumpSeqRef = useRef(0)
  const lastSleighLandSeqRef = useRef(0)
  const lastComboRef = useRef(-1)
  const clearedOnceRef = useRef(false)
  const lastResetSeqRef = useRef(resetSeq)
  const pendingResetRef = useRef(false)

  useEffect(() => {
    if (resetSeq === lastResetSeqRef.current) return
    lastResetSeqRef.current = resetSeq
    pendingResetRef.current = true
  }, [resetSeq])

  // Zero out all instanced pool matrices BEFORE Frame 0 so no default (0,0,0) gift/halo/puff ever flashes!
  useLayoutEffect(() => {
    const giftMeshes = [
      boxInstRef.current,
      ribInstRef.current,
      boxOutInstRef.current,
      bowInstRef.current,
      bowOutInstRef.current,
      haloInstRef.current,
    ]
    for (let m = 0; m < giftMeshes.length; m += 1) {
      const mesh = giftMeshes[m]
      if (!mesh) continue
      for (let i = 0; i < GIFT_POOL_SIZE; i += 1) mesh.setMatrixAt(i, ZERO_MAT)
      mesh.instanceMatrix.needsUpdate = true
    }
    const puffMeshes = [puffInstRef.current, puffOutInstRef.current]
    for (let m = 0; m < puffMeshes.length; m += 1) {
      const mesh = puffMeshes[m]
      if (!mesh) continue
      for (let i = 0; i < PUFF_POOL_SIZE; i += 1) mesh.setMatrixAt(i, ZERO_MAT)
      mesh.instanceMatrix.needsUpdate = true
    }
    const sp = sparkleInstRef.current
    if (sp) {
      for (let i = 0; i < SPARKLE_POOL_SIZE; i += 1) sp.setMatrixAt(i, ZERO_MAT)
      sp.instanceMatrix.needsUpdate = true
    }
  }, [parts])

  useFrame((_, rawDelta) => {
    if (!parts) return
    const boxInst = boxInstRef.current
    const ribInst = ribInstRef.current
    if (!boxInst || !ribInst) return

    const boxOutInst = boxOutInstRef.current
    const bowInst = bowInstRef.current
    const bowOutInst = bowOutInstRef.current
    const haloInst = haloInstRef.current
    const puffInst = puffInstRef.current
    const puffOutInst = puffOutInstRef.current
    const sparkleInst = sparkleInstRef.current

    if (!giftPoolRef.current) {
      giftPoolRef.current = Array.from({ length: GIFT_POOL_SIZE }, createGiftSlot)
    }
    if (!puffPoolRef.current) {
      puffPoolRef.current = Array.from({ length: PUFF_POOL_SIZE }, createPuffSlot)
    }
    if (!sparklePoolRef.current) {
      sparklePoolRef.current = Array.from({ length: SPARKLE_POOL_SIZE }, createSparkleSlot)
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
        haloQuat: new THREE.Quaternion(),
        haloEuler: new THREE.Euler(0, 0, 0, 'XYZ'),
        haloPos: new THREE.Vector3(),
        scale: new THREE.Vector3(),
        bowPos: new THREE.Vector3(),
        mat4: new THREE.Matrix4(),
        idQuat: new THREE.Quaternion(),
        roadSample: { y: 0, slope: 0, biomeId: 'city' },
        santaSample: { y: 0, slope: 0, biomeId: 'city' },
        puffSample: { y: 0, slope: 0, biomeId: 'city' },
      }
    }

    const gifts = giftPoolRef.current
    const puffs = puffPoolRef.current
    const sparkles = sparklePoolRef.current
    const s = scratchRef.current

    const hideGiftSlot = (i) => {
      boxInst.setMatrixAt(i, ZERO_MAT)
      ribInst.setMatrixAt(i, ZERO_MAT)
      if (boxOutInst) boxOutInst.setMatrixAt(i, ZERO_MAT)
      if (bowInst) bowInst.setMatrixAt(i, ZERO_MAT)
      if (bowOutInst) bowOutInst.setMatrixAt(i, ZERO_MAT)
      if (haloInst) haloInst.setMatrixAt(i, ZERO_MAT)
    }

    if (!clearedOnceRef.current) {
      for (let i = 0; i < GIFT_POOL_SIZE; i += 1) {
        hideGiftSlot(i)
      }
      for (let i = 0; i < PUFF_POOL_SIZE; i += 1) {
        if (puffInst) puffInst.setMatrixAt(i, ZERO_MAT)
        if (puffOutInst) puffOutInst.setMatrixAt(i, ZERO_MAT)
      }
      for (let i = 0; i < SPARKLE_POOL_SIZE; i += 1) {
        if (sparkleInst) sparkleInst.setMatrixAt(i, ZERO_MAT)
      }
      boxInst.instanceMatrix.needsUpdate = true
      ribInst.instanceMatrix.needsUpdate = true
      if (boxOutInst) boxOutInst.instanceMatrix.needsUpdate = true
      if (bowInst) bowInst.instanceMatrix.needsUpdate = true
      if (bowOutInst) bowOutInst.instanceMatrix.needsUpdate = true
      if (haloInst) haloInst.instanceMatrix.needsUpdate = true
      if (puffInst) puffInst.instanceMatrix.needsUpdate = true
      if (puffOutInst) puffOutInst.instanceMatrix.needsUpdate = true
      if (sparkleInst) sparkleInst.instanceMatrix.needsUpdate = true
      clearedOnceRef.current = true
    }

    if (pendingResetRef.current) {
      pendingResetRef.current = false
      for (let i = 0; i < GIFT_POOL_SIZE; i += 1) {
        gifts[i].active = false
        gifts[i].phase = 'idle'
        hideGiftSlot(i)
      }
      for (let i = 0; i < SPARKLE_POOL_SIZE; i += 1) {
        sparkles[i].active = false
        if (sparkleInst) sparkleInst.setMatrixAt(i, ZERO_MAT)
      }
      boxInst.instanceMatrix.needsUpdate = true
      ribInst.instanceMatrix.needsUpdate = true
      if (boxOutInst) boxOutInst.instanceMatrix.needsUpdate = true
      if (bowInst) bowInst.instanceMatrix.needsUpdate = true
      if (bowOutInst) bowOutInst.instanceMatrix.needsUpdate = true
      if (haloInst) haloInst.instanceMatrix.needsUpdate = true
      if (sparkleInst) sparkleInst.instanceMatrix.needsUpdate = true
      spawnTimerRef.current = 0.75
    }

    if (!enabled) {
      let dirtyG = false
      for (let i = 0; i < GIFT_POOL_SIZE; i += 1) {
        if (gifts[i].active) {
          gifts[i].active = false
          hideGiftSlot(i)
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
      let dirtyS = false
      for (let i = 0; i < SPARKLE_POOL_SIZE; i += 1) {
        if (sparkles[i].active) {
          sparkles[i].active = false
          if (sparkleInst) sparkleInst.setMatrixAt(i, ZERO_MAT)
          dirtyS = true
        }
      }
      if (dirtyG) {
        boxInst.instanceMatrix.needsUpdate = true
        ribInst.instanceMatrix.needsUpdate = true
        if (boxOutInst) boxOutInst.instanceMatrix.needsUpdate = true
        if (bowInst) bowInst.instanceMatrix.needsUpdate = true
        if (bowOutInst) bowOutInst.instanceMatrix.needsUpdate = true
        if (haloInst) haloInst.instanceMatrix.needsUpdate = true
      }
      if (dirtyP) {
        if (puffInst) puffInst.instanceMatrix.needsUpdate = true
        if (puffOutInst) puffOutInst.instanceMatrix.needsUpdate = true
      }
      if (dirtyS && sparkleInst) {
        sparkleInst.instanceMatrix.needsUpdate = true
      }
      return
    }

    if (!playing) return

    const dt = Math.min(rawDelta, 0.05) * timeScale
    if (dt <= 0) return

    const introDir = introDirectorRef?.current
    const introActive = Boolean(introDir && introDir.mode !== 'inactive')
    const effectiveEnabled = enabled && (!introActive || introDir.giftsEnabled)

    const anchor = anchorRef?.current
    const baseSpd = liveTelemetryRef?.current ? liveTelemetryRef.current.cartSpeed : cartSpeed
    const speed = Math.max(0.5, introActive ? Math.max(0.5, introDir.roadSpeed) : baseSpd)
    const prof = roadProfileRef?.current
    const canals = prof?.canals

    const isOverCanal = (zPos, pad = 0) => {
      if (!canals || canals.length === 0) return false
      for (let ci = 0; ci < canals.length; ci += 1) {
        if (Math.abs(zPos - canals[ci].z) < CANAL_HALF_WIDTH + pad) {
          return true
        }
      }
      return false
    }

    const spawnSnowPuffs = (impactPos, roadY, backDir, rightDir, count = 4) => {
      const targetCount = lowEndMode ? Math.max(1, Math.ceil(count * 0.5)) : count
      let spawned = 0
      for (let pIdx = 0; pIdx < PUFF_POOL_SIZE && spawned < targetCount; pIdx += 1) {
        const pf = puffs[pIdx]
        if (pf.active) continue
        pf.active = true
        pf.age = 0
        pf.maxAge = 0.38 + Math.random() * 0.14
        pf.baseScale = 0.8 + Math.random() * 0.5
        pf.backDir.copy(backDir)
        pf.pos.set(
          impactPos.x + (Math.random() - 0.5) * 0.16,
          roadY + 0.06,
          impactPos.z + (Math.random() - 0.5) * 0.16,
        )
        const angle = (spawned / targetCount) * TWO_PI + Math.random() * 0.6
        pf.vel
          .copy(backDir)
          .multiplyScalar(speed * 0.92 + Math.cos(angle) * 0.55)
          .addScaledVector(rightDir, Math.sin(angle) * 0.85)
        pf.vel.y = 0.95 + Math.random() * 0.45
        spawned += 1
      }
    }

    const spawnCollectSparkles = (originPos) => {
      let spawned = 0
      const burstCount = lowEndMode ? 4 : 8
      for (let k = 0; k < SPARKLE_POOL_SIZE && spawned < burstCount; k += 1) {
        const sp = sparkles[k]
        if (sp.active) continue
        const ang = (spawned / burstCount) * TWO_PI + Math.random() * 0.4
        const radial = 1.65 + Math.random() * 1.15
        sp.active = true
        sp.age = 0
        sp.maxAge = 0.34 + Math.random() * 0.14
        sp.baseScale = 0.78 + Math.random() * 0.62
        sp.spin = (Math.random() < 0.5 ? -1 : 1) * (8.0 + Math.random() * 6.0)
        sp.pos.set(
          originPos.x + Math.cos(ang) * 0.12,
          originPos.y + 0.08 + (Math.random() - 0.5) * 0.12,
          originPos.z + Math.sin(ang) * 0.12,
        )
        sp.vel.set(
          Math.cos(ang) * radial,
          1.75 + Math.random() * 1.35,
          Math.sin(ang) * radial - speed * 0.18,
        )
        sp.rot.set(Math.random() * TWO_PI, Math.random() * TWO_PI, Math.random() * TWO_PI)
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

    // 2. One-by-one collectible spawn timer (pauses cleanly when sleigh is parked or over open canal)
    if (hasAnchor && effectiveEnabled) {
      spawnTimerRef.current -= dt
      if (spawnTimerRef.current <= 0) {
        const overOpenCanal = isOverCanal(s.worldPos.z, 0.5)
        if (overOpenCanal) {
          spawnTimerRef.current = 0.25
        } else {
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
            slot.floatAge = 0
            slot.collectAge = 0
            slot.bounces = 0
            slot.baseScale = GIFT_SCALE_MIN + Math.random() * GIFT_SCALE_RANGE
            slot.sideOffset = (Math.random() - 0.5) * 0.1
            slot.lipApexY = 0.275 + Math.random() * 0.03
            slot.lipBackDist = 0.27 + Math.random() * 0.04
            slot.floatPhase = Math.random() * TWO_PI
            slot.hoverLift = 0
            slot.maxAge = Math.max(3.4, 6.2 - speed * 0.14)

            const sleighLane = lanePhysicsRef?.current?.laneIndex ?? Math.round(s.worldPos.x / LANE_WIDTH)
            const clampedLane = Math.max(-1, Math.min(1, sleighLane))
            slot.targetLaneX = clampedLane * LANE_WIDTH

            slot.backDir.copy(s.backward)
            slot.rightDir.copy(s.right)
            slot.pos.copy(s.worldPos).addScaledVector(s.right, slot.sideOffset)
            slot.spawnPos.copy(slot.pos)

            slot.slipRotStart.set(
              (Math.random() - 0.5) * 0.18,
              Math.random() * TWO_PI,
              (Math.random() - 0.5) * 0.18,
            )
            slot.rot.copy(slot.slipRotStart)
            slot.vel.set(0, 0, 0)
          }
          const baseInterval = Math.max(0.65, 1.48 - speed * 0.055)
          spawnTimerRef.current = baseInterval * (0.82 + Math.random() * 0.34)
        }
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

    // Pre-sample Santa's live 3D touch center once per frame
    const sPhys = santaPhysicsRef?.current
    const hasSanta = Boolean(sPhys)
    let santaX = 0
    let santaZ = 0
    let santaFeetY = 0
    if (hasSanta) {
      santaX = sPhys.x
      santaZ = sPhys.z
      const sRoadY = prof ? sampleRoadProfile(prof, santaZ, s.santaSample).y : 0
      santaFeetY = sRoadY + (sPhys.jumpY || 0)
    }

    // 3. Step all active pooled instanced gifts
    let giftsDirty = false
    for (let i = 0; i < GIFT_POOL_SIZE; i += 1) {
      const slot = gifts[i]
      if (!slot.active) continue
      giftsDirty = true

      slot.age += dt
      let finalScale = slot.baseScale
      let showHalo = false
      let haloRoadY = 0
      let haloSlope = 0
      let haloAlphaScale = 1.0

      const halfH = UNIT_HALF_HEIGHT * slot.baseScale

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

        // Gentle playful forward tip as it crests the lip, keeping the bow clearly oriented upward
        slot.rot.set(
          slot.slipRotStart.x - u * 0.55,
          slot.slipRotStart.y + u * 0.55,
          slot.slipRotStart.z + Math.sign(slot.sideOffset || 1) * u * 0.16,
        )

        // Grow cleanly from compact sleigh cargo scale to larger collectible road scale
        finalScale = slot.baseScale * (0.42 + 0.58 * Math.min(1, u * 1.65))

        if (u >= 1) {
          slot.phase = 'falling'
          const slipSpeed = Math.min(2.4, 0.9 + speed * 0.14) + Math.random() * 0.2
          const cartVelX = lanePhysicsRef?.current?.velX || 0
          const driftSide = slot.sideOffset * 1.6 + (Math.random() - 0.5) * 0.25
          slot.vel
            .copy(slot.backDir)
            .multiplyScalar(slipSpeed)
            .addScaledVector(slot.rightDir, driftSide)
          slot.vel.x += cartVelX * 0.35
          slot.vel.y = -(0.65 + Math.random() * 0.28)

          // Snap target lane to nearest playable lane (-3.25 / 0 / +3.25) so Santa can ALWAYS collect it!
          const projectedX = slot.pos.x + slot.vel.x * 0.35
          const laneIdx = Math.max(-1, Math.min(1, Math.round(projectedX / LANE_WIDTH)))
          slot.targetLaneX = laneIdx * LANE_WIDTH

          slot.angVel.set(
            -(1.4 + Math.random() * 0.8),
            (Math.random() < 0.5 ? -1 : 1) * (2.6 + Math.random() * 1.4),
            (Math.random() - 0.5) * 1.2,
          )
        }
      } else if (slot.phase === 'falling') {
        slot.vel.y += GRAVITY * dt

        s.targetVel.copy(slot.backDir).multiplyScalar(speed * 0.74)
        const airDrag = Math.min(1, dt * 1.35)
        slot.vel.x += (s.targetVel.x - slot.vel.x) * airDrag
        slot.vel.z += (s.targetVel.z - slot.vel.z) * airDrag

        // Gently guide lateral drop toward the playable lane centerline so gifts never get stuck on lane dividers
        const lanePullX = (slot.targetLaneX - slot.pos.x) * Math.min(1, dt * 3.8)
        slot.pos.addScaledVector(slot.vel, dt)
        slot.pos.x += lanePullX

        // Gently upright pitch & roll mid-fall so the gift ALWAYS lands upright with bow on top!
        slot.targetUprightX = nearestFullTurn(slot.rot.x)
        slot.targetUprightZ = nearestFullTurn(slot.rot.z)
        const uprightRate = Math.min(1, dt * 4.5)
        slot.rot.x = THREE.MathUtils.lerp(slot.rot.x + slot.angVel.x * dt * 0.55, slot.targetUprightX, uprightRate)
        slot.rot.z = THREE.MathUtils.lerp(slot.rot.z + slot.angVel.z * dt * 0.55, slot.targetUprightZ, uprightRate)
        slot.rot.y += slot.angVel.y * dt

        const rs = prof ? sampleRoadProfile(prof, slot.pos.z, s.roadSample) : { y: 0, slope: 0 }
        const roadY = rs.y
        haloRoadY = roadY
        haloSlope = rs.slope

        // Hover-floor keeps gifts cleanly ON TOP of the road (and floating cleanly over canals!)
        const overCanal = isOverCanal(slot.pos.z, 0.05)
        const floorY = roadY + halfH + (overCanal ? FLOAT_CLEARANCE : 0.01)

        // After its crisp bounce off the snow, catch smoothly into floating hover near the bounce apex (zero pop!)
        if (slot.bounces >= 1 && slot.vel.y <= 0.45 && slot.pos.y >= roadY + halfH + FLOAT_CLEARANCE * 0.72) {
          slot.phase = 'floating'
          slot.floatAge = 0
          slot.hoverLift = Math.max(0.08, slot.pos.y - (roadY + halfH))
          slot.floatPhase = Math.PI * 0.5 // Starts smoothly at peak of sine bob!
          slot.vel.copy(slot.backDir).multiplyScalar(speed)
          slot.vel.y = 0
          slot.targetUprightX = nearestFullTurn(slot.rot.x)
          slot.targetUprightZ = nearestFullTurn(slot.rot.z)
          slot.angVel.set(0, FLOAT_SPIN_SPEED, 0)
        } else if (slot.pos.y <= floorY) {
          slot.pos.y = floorY
          const impactVy = Math.abs(slot.vel.y)

          if (slot.bounces === 0 && !overCanal) {
            spawnSnowPuffs(slot.pos, roadY, slot.backDir, slot.rightDir, 4)
          }

          if (slot.bounces < 1 && impactVy > 0.9 && !overCanal) {
            // Single crisp bounce off the snow right up into perpetual hover height!
            slot.vel.y = Math.min(2.75, Math.max(2.25, impactVy * 0.45))
            s.targetVel.copy(slot.backDir).multiplyScalar(speed * 0.94)
            slot.vel.x = THREE.MathUtils.lerp(slot.vel.x, s.targetVel.x, 0.78)
            slot.vel.z = THREE.MathUtils.lerp(slot.vel.z, s.targetVel.z, 0.78)
            slot.angVel.set(0, FLOAT_SPIN_SPEED, 0)
            slot.bounces += 1
          } else {
            slot.phase = 'floating'
            slot.floatAge = 0
            slot.hoverLift = Math.max(0.02, slot.pos.y - (roadY + halfH))
            slot.vel.copy(slot.backDir).multiplyScalar(speed)
            slot.vel.y = 0
            slot.targetUprightX = nearestFullTurn(slot.rot.x)
            slot.targetUprightZ = nearestFullTurn(slot.rot.z)
            slot.angVel.set(0, FLOAT_SPIN_SPEED, 0)
          }
        }

        if (!overCanal && slot.pos.y - (roadY + halfH) < 1.3) {
          showHalo = true
          haloAlphaScale = THREE.MathUtils.clamp(1.0 - (slot.pos.y - (roadY + halfH)) / 1.3, 0.25, 1.0)
        }
      } else if (slot.phase === 'floating') {
        slot.floatAge += dt
        slot.vel.copy(slot.backDir).multiplyScalar(speed)
        slot.pos.addScaledVector(slot.vel, dt)

        // Smoothly finish centering into the playable lane
        slot.pos.x += (slot.targetLaneX - slot.pos.x) * Math.min(1, dt * 7.5)

        const rs = prof ? sampleRoadProfile(prof, slot.pos.z, s.roadSample) : { y: 0, slope: 0 }
        const roadY = rs.y
        haloRoadY = roadY
        haloSlope = rs.slope

        // Smoothly ease to hover height and bob perpetually ON TOP of the road (zero vertical pop!)
        const targetLift = FLOAT_CLEARANCE + Math.sin(slot.floatAge * FLOAT_BOB_FREQ + slot.floatPhase) * FLOAT_BOB_AMP
        slot.hoverLift += (targetLift - slot.hoverLift) * Math.min(1, dt * 8.5)
        slot.pos.y = roadY + halfH + Math.max(0.02, slot.hoverLift)

        // Always upright (bow on top!) with a subtle magical floating sway & continuous spin
        const swayX = Math.sin(slot.floatAge * 2.6 + slot.floatPhase) * 0.055
        const swayZ = Math.cos(slot.floatAge * 2.1 + slot.floatPhase) * 0.055
        const settleLerp = Math.min(1, dt * 14.0)
        slot.rot.x += (slot.targetUprightX + swayX - slot.rot.x) * settleLerp
        slot.rot.z += (slot.targetUprightZ + swayZ - slot.rot.z) * settleLerp
        slot.rot.y += FLOAT_SPIN_SPEED * dt

        if (!isOverCanal(slot.pos.z, -0.15)) {
          showHalo = true
          haloAlphaScale = 0.88 + 0.16 * Math.sin(slot.floatAge * FLOAT_BOB_FREQ + slot.floatPhase)
        }
      } else if (slot.phase === 'collecting') {
        // Juicy pop -> rapid spin -> lift & shrink vanish animation when Santa touches the gift!
        slot.collectAge += dt
        const u = Math.min(1, slot.collectAge / COLLECT_DURATION)

        // Rise buoyantly and pull slightly toward Santa's torso so it feels gathered into Santa's sack
        if (hasSanta) {
          slot.pos.x += (santaX - slot.pos.x) * Math.min(1, dt * 11.0)
          slot.pos.z += (santaZ - slot.pos.z) * Math.min(1, dt * 11.0)
        }
        slot.pos.y += (2.55 - u * 1.1) * dt

        // Keep upright while spinning swiftly in celebration
        slot.rot.x += (slot.targetUprightX - slot.rot.x) * Math.min(1, dt * 16.0)
        slot.rot.z += (slot.targetUprightZ - slot.rot.z) * Math.min(1, dt * 16.0)
        slot.rot.y += 18.5 * dt

        if (u < 0.28) {
          const popT = u / 0.28
          finalScale = slot.baseScale * (1.0 + 0.42 * Math.sin(popT * Math.PI * 0.5))
        } else {
          const shrinkT = (u - 0.28) / 0.72
          const ease = 1.0 - shrinkT
          finalScale = slot.baseScale * 1.42 * ease * ease
        }

        if (u >= 1 || finalScale <= 0.015) {
          slot.active = false
          slot.phase = 'idle'
          hideGiftSlot(i)
          continue
        }
      }

      // 3b. Santa touch / magnet pickup check (disabled while on Title Menu so attract mode never scores!)
      if (allowPickup && hasSanta && (slot.phase === 'floating' || (slot.phase === 'falling' && slot.age > SLIP_DURATION + 0.1))) {
        const dx = santaX - slot.pos.x
        const dz = santaZ - slot.pos.z
        const distXZ = Math.hypot(dx, dz)
        const inVerticalRange = slot.pos.y >= santaFeetY - 0.35 && slot.pos.y <= santaFeetY + 1.95

        if (inVerticalRange && distXZ < MAGNET_RADIUS_XZ) {
          // Subtle arcade magnetic pull toward Santa for super satisfying near-edge catches
          const pull = Math.min(1, dt * 9.5) * (1.0 - distXZ / MAGNET_RADIUS_XZ)
          slot.pos.x += dx * pull
          slot.pos.z += dz * pull
        }

        if (inVerticalRange && distXZ <= COLLECT_RADIUS_XZ) {
          slot.phase = 'collecting'
          slot.collectAge = 0
          slot.targetUprightX = nearestFullTurn(slot.rot.x)
          slot.targetUprightZ = nearestFullTurn(slot.rot.z)
          showHalo = false
          spawnCollectSparkles(slot.pos)
          spawnSnowPuffs(slot.pos, slot.pos.y - 0.08, slot.backDir, slot.rightDir, 2)
          if (onGiftCollected) {
            onGiftCollected(1)
          }
        }
      }

      // Expire missed gifts cleanly once far behind Santa
      if (slot.phase === 'falling' || slot.phase === 'floating') {
        s.deltaPos.subVectors(slot.pos, slot.spawnPos)
        const distBehind = Math.max(0, s.deltaPos.dot(slot.backDir))
        const fadeByAge = Math.max(0, Math.min(1, (slot.maxAge - slot.age) / 0.45))
        const fadeByDist = Math.max(0, Math.min(1, (MAX_DISTANCE_BEHIND - distBehind) / 2.8))
        finalScale = slot.baseScale * Math.min(fadeByAge, fadeByDist)

        if (finalScale <= 0.01 || slot.age >= slot.maxAge || distBehind >= MAX_DISTANCE_BEHIND) {
          if (allowPickup && slot.phase === 'floating' && onGiftMissed) {
            onGiftMissed()
          }
          slot.active = false
          slot.phase = 'idle'
          hideGiftSlot(i)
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
        s.bowPos.set(0, UNIT_HALF_HEIGHT * finalScale, 0).applyQuaternion(s.quat).add(slot.pos)
        s.mat4.compose(s.bowPos, s.quat, s.scale)
        bowInst.setMatrixAt(i, s.mat4)
        if (bowOutInst) bowOutInst.setMatrixAt(i, s.mat4)
      }

      if (haloInst) {
        if (showHalo && finalScale > 0.2) {
          const haloRadiusScale = (finalScale / GIFT_SCALE_MIN) * haloAlphaScale
          s.haloPos.set(slot.pos.x, haloRoadY + 0.025, slot.pos.z)
          s.haloEuler.set(Math.atan(-haloSlope), 0, 0)
          s.haloQuat.setFromEuler(s.haloEuler)
          s.scale.set(haloRadiusScale, 1, haloRadiusScale)
          s.mat4.compose(s.haloPos, s.haloQuat, s.scale)
          haloInst.setMatrixAt(i, s.mat4)
        } else {
          haloInst.setMatrixAt(i, ZERO_MAT)
        }
      }
    }

    if (giftsDirty) {
      boxInst.instanceMatrix.needsUpdate = true
      ribInst.instanceMatrix.needsUpdate = true
      if (boxOutInst) boxOutInst.instanceMatrix.needsUpdate = true
      if (bowInst) bowInst.instanceMatrix.needsUpdate = true
      if (bowOutInst) bowOutInst.instanceMatrix.needsUpdate = true
      if (haloInst) haloInst.instanceMatrix.needsUpdate = true
    }

    // 4. Spawn stylized snow-drift spray puffs from the sleigh runners during active lane-change drifts
    //    AND energetic landing snow bursts when the sleigh touches down from jumping a train/canal!
    const phys = lanePhysicsRef?.current
    if (phys && (phys.jumpY || 0) < 0.15 && Math.abs(phys.velX) > 1.65) {
      driftSprayTimerRef.current -= dt
      if (driftSprayTimerRef.current <= 0) {
        driftSprayTimerRef.current = 0.048
        const outwardSign = -Math.sign(phys.velX)
        for (const runnerSide of [-0.54, 0.54]) {
          const freePuff = puffs.find((pf) => !pf.active)
          if (!freePuff) break
          freePuff.active = true
          freePuff.age = 0
          freePuff.maxAge = 0.34 + Math.random() * 0.14
          freePuff.baseScale = 0.85 + Math.min(0.6, Math.abs(phys.velX) * 0.08) + Math.random() * 0.35
          freePuff.backDir.set(0, 0, -1)
          const pz = (phys.z || 0.6) - 0.55 + (Math.random() - 0.5) * 0.75
          const pyRoad = prof ? sampleRoadProfile(prof, pz, s.roadSample).y : 0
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
      const lyRoad = prof ? sampleRoadProfile(prof, lz, s.roadSample).y : 0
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
    if (sPhys && (sPhys.jumpY || 0) < 0.15 && Math.abs(sPhys.velX) > 3.0) {
      santaSprayTimerRef.current -= dt
      if (santaSprayTimerRef.current <= 0) {
        santaSprayTimerRef.current = 0.055
        const pushSign = -Math.sign(sPhys.velX)
        const freePuff = puffs.find((pf) => !pf.active)
        if (freePuff) {
          freePuff.active = true
          freePuff.age = 0
          freePuff.maxAge = 0.3 + Math.random() * 0.12
          freePuff.baseScale = 0.72 + Math.random() * 0.35
          freePuff.backDir.set(0, 0, -1)
          const spz = sPhys.z - 0.12 + (Math.random() - 0.5) * 0.16
          const spyRoad = prof ? sampleRoadProfile(prof, spz, s.roadSample).y : 0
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
      const spyRoad = prof ? sampleRoadProfile(prof, sPhys.z, s.roadSample).y : 0
      for (let k = 0; k < 3; k += 1) {
        const freePuff = puffs.find((pf) => !pf.active)
        if (!freePuff) break
        const ang = (k / 3) * TWO_PI + Math.random() * 0.7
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
      const spyRoad = prof ? sampleRoadProfile(prof, sPhys.z, s.roadSample).y : 0
      const ringY = spyRoad + (sPhys.jumpY || 0) + 0.1
      for (let k = 0; k < 6; k += 1) {
        const freePuff = puffs.find((pf) => !pf.active)
        if (!freePuff) break
        const ang = (k / 6) * TWO_PI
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

    // 5. Step instanced snow impact & runner-drift spray puff particles (slope-aware on Shrine!)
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
      const puffFloorY = prof ? sampleRoadProfile(prof, pf.pos.z, s.puffSample).y + 0.03 : 0.03
      if (pf.pos.y < puffFloorY) pf.pos.y = puffFloorY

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

    // 6. Step instanced golden pickup sparkle burst diamonds
    let sparklesDirty = false
    for (let i = 0; i < SPARKLE_POOL_SIZE; i += 1) {
      const sp = sparkles[i]
      if (!sp.active) continue
      sparklesDirty = true

      sp.age += dt
      const t = sp.age / sp.maxAge
      if (t >= 1) {
        sp.active = false
        if (sparkleInst) sparkleInst.setMatrixAt(i, ZERO_MAT)
        continue
      }

      sp.vel.y -= 5.8 * dt
      sp.pos.addScaledVector(sp.vel, dt)
      sp.rot.y += sp.spin * dt
      sp.rot.x += sp.spin * 0.65 * dt

      const spScale = Math.max(0.001, sp.baseScale * Math.sin(t * Math.PI) * (1.0 - t * 0.3))
      s.quat.setFromEuler(sp.rot)
      s.scale.set(spScale * 0.72, spScale * 1.25, spScale * 0.72)
      s.mat4.compose(sp.pos, s.quat, s.scale)
      if (sparkleInst) sparkleInst.setMatrixAt(i, s.mat4)
    }

    if (sparklesDirty && sparkleInst) {
      sparkleInst.instanceMatrix.needsUpdate = true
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
        ref={haloInstRef}
        args={[parts.haloGeo, parts.haloMat, GIFT_POOL_SIZE]}
        frustumCulled={false}
        renderOrder={1}
      />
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
      <instancedMesh
        ref={sparkleInstRef}
        args={[parts.sparkleGeo, parts.sparkleMat, SPARKLE_POOL_SIZE]}
        frustumCulled={false}
        renderOrder={3}
      />
    </group>
  )
}

useGLTF.preload(ASSETS.models.gift, DRACO_DECODER_PATH)
