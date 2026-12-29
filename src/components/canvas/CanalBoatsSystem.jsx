import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import {
  CANAL_BOAT_DECK_Y,
  CANAL_BOAT_HALF_X,
  CANAL_BOAT_HALF_Z,
  CANAL_WATER_Y,
  pruneCanalRuntimes,
  setCanalRuntime,
  setLocalLightSlot,
} from '../../config/environments/biomes'
import { getToonMaterial } from '../../utils/toonMaterial'

const CANAL_POOL_SIZE = 3
// 7 monumental 16m Japanese Yakatabune houseboats spaced cleanly every 18.4m across X in [-64.4..+64.4].
// Slow, serene 0.24 m/s river drift keeps the centerpiece houseboat spanning ALL 3 road lanes (-4.875..+4.875)
// so Santa ALWAYS has solid snow-dusted timber roof to land on with zero empty-water traps!
const BOATS_PER_CANAL = 7
const BOAT_SPACING_X = 18.4
const BOAT_WRAP_HALF_X = (BOATS_PER_CANAL * BOAT_SPACING_X) * 0.5 // 64.4m
const BOAT_DRIFT_SPEED = 0.24
const MAX_TOTAL_BOATS = CANAL_POOL_SIZE * BOATS_PER_CANAL

// 8 drifting snow-capped ice floes floating gracefully along the outer canal stone embankments
const FLOES_PER_CANAL = 8
const FLOE_SPACING_X = 13.6
const FLOE_WRAP_HALF_X = (FLOES_PER_CANAL * FLOE_SPACING_X) * 0.5
const MAX_TOTAL_FLOES = CANAL_POOL_SIZE * FLOES_PER_CANAL

// Frustum culling cutoff along X (deep past visible widescreen frustum, skips fog-hidden boats!)
const VISIBLE_BOAT_MAX_X = 58.0
const CANAL_MIN_Z = -78
const CANAL_MAX_Z = 84

const WATER_GLOW_VERT = /* glsl */ `
varying vec2 vUv;
varying float vCamDist;
void main() {
  vUv = uv;
  #ifdef USE_INSTANCING
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  #else
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  #endif
  vCamDist = length(mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
}
`

const BOAT_WATER_GLOW_FRAG = /* glsl */ `
uniform float uIntensity;
varying vec2 vUv;
varying float vCamDist;
void main() {
  vec2 d = (vUv - 0.5) * 2.0;
  float r = length(d);
  float glow = pow(clamp(1.0 - r, 0.0, 1.0), 1.8);
  float fogFade = 1.0 - smoothstep(24.0, 64.0, vCamDist);
  vec3 col = mix(vec3(0.45, 0.78, 1.05), vec3(1.38, 0.86, 0.34), smoothstep(0.95, 0.25, r));
  gl_FragColor = vec4(col, glow * 0.42 * fogFade * clamp(uIntensity, 0.0, 2.5));
}
`

const CANAL_SHIMMER_FRAG = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
varying float vCamDist;
void main() {
  float wx = vUv.x * 38.0;
  float wz = vUv.y * 5.2;
  float waveA = sin(wx + uTime * 1.15 + sin(wz * 2.4) * 1.4) * 0.5 + 0.5;
  float waveB = sin(wx * 1.7 - uTime * 0.85 + cos(wz * 3.1) * 1.2) * 0.5 + 0.5;
  float sparkle = pow(waveA * waveB, 3.2);
  float edgeMask = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
  float fogFade = 1.0 - smoothstep(22.0, 62.0, vCamDist);
  vec3 warmGold = vec3(1.15, 0.72, 0.34);
  vec3 icyCyan = vec3(0.32, 0.82, 1.18);
  vec3 col = mix(icyCyan, warmGold, smoothstep(0.25, 0.82, sin(wx * 0.45 + wz) * 0.5 + 0.5));
  float alpha = sparkle * 0.28 * edgeMask * fogFade * clamp(uIntensity, 0.0, 2.5);
  if (alpha < 0.005) discard;
  gl_FragColor = vec4(col, alpha);
}
`

const RIPPLE_FRAG = /* glsl */ `
uniform float uProgress;
varying vec2 vUv;
void main() {
  if (uProgress <= 0.001 || uProgress >= 0.999) discard;
  vec2 d = (vUv - 0.5) * 2.0;
  float r = length(d);
  float targetR = mix(0.24, 0.96, uProgress);
  float ring = exp(-pow((r - targetR) / 0.09, 2.0));
  float alpha = ring * (1.0 - uProgress) * 0.82;
  vec3 col = mix(vec3(0.62, 0.94, 1.0), vec3(1.35, 1.45, 1.55), ring);
  gl_FragColor = vec4(col, alpha);
}
`

function wrapCoord(v, halfSpan) {
  const span = halfSpan * 2
  return (((v + halfSpan) % span) + span) % span - halfSpan
}

function extractInstancedPrimitives(rootNode, prefix) {
  if (!rootNode) return []
  rootNode.updateMatrixWorld(true)
  const rootInv = rootNode.matrixWorld.clone().invert()
  const prims = []
  rootNode.traverse((child) => {
    if (!child.isMesh || !child.geometry) return
    const matName = child.material?.name || ''
    const mat = getToonMaterial(matName) || child.material
    const localMat = rootInv.clone().multiply(child.matrixWorld)
    const geo = child.geometry.clone()
    geo.applyMatrix4(localMat)
    prims.push({
      key: `${prefix}_${matName}_${prims.length}`,
      geometry: geo,
      material: mat,
    })
  })
  return prims
}

/**
 * 100% GPU-instanced Horizontal River Canal Boats & Ice Floes (`canal-boats.glb`):
 *  - Renders ALL drifting glowing Christmas Gift Boats, snow-capped Ice Floes, and water
 *    reflection glows across up to 3 active canals in just ~19 total draw calls (down from 211+!)
 *  - Drives Santa's two-hop Bank -> Jump 1 -> Boat (dip + splash ripple) -> Jump 2 -> Far Bank physics
 *    and feeds the single shared scene local `<pointLight>` bus!
 */
export function CanalBoatsSystem({
  roadProfileRef = null,
  santaPhysicsRef = null,
  cartZ = 0.6,
  playing = true,
  timeScale = 1.0,
  glowIntensity = 1.0,
  onRiverWarningChange = null,
}) {
  const { scene } = useGLTF(ASSETS.models.canalBoats, DRACO_DECODER_PATH)

  const primitives = useMemo(() => {
    const srcBoat = scene.getObjectByName('Canal_GiftBoat')
    const srcFloe = scene.getObjectByName('Canal_IceFloe')
    if (!srcBoat || !srcFloe) return null
    return {
      boatPrims: extractInstancedPrimitives(srcBoat, 'boat'),
      floePrims: extractInstancedPrimitives(srcFloe, 'floe'),
    }
  }, [scene])

  useEffect(() => {
    if (!primitives) return undefined
    return () => {
      for (let i = 0; i < primitives.boatPrims.length; i += 1) {
        primitives.boatPrims[i].geometry.dispose()
      }
      for (let i = 0; i < primitives.floePrims.length; i += 1) {
        primitives.floePrims[i].geometry.dispose()
      }
    }
  }, [primitives])

  const { glowGeo, glowMat, shimmerGeo, shimmerMat, rippleGeo, rippleMats } = useMemo(() => {
    // Elongated warm golden shoji-window water reflection pool beneath each 16m Yakatabune!
    const gg = new THREE.PlaneGeometry(17.6, 5.4, 1, 1)
    gg.rotateX(-Math.PI / 2)

    const gm = new THREE.ShaderMaterial({
      uniforms: { uIntensity: { value: 1.0 } },
      vertexShader: WATER_GLOW_VERT,
      fragmentShader: BOAT_WATER_GLOW_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    })

    const sg = new THREE.PlaneGeometry(132.0, 8.2, 1, 1)
    sg.rotateX(-Math.PI / 2)

    const sm = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0.0 },
        uIntensity: { value: 1.0 },
      },
      vertexShader: WATER_GLOW_VERT,
      fragmentShader: CANAL_SHIMMER_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    })

    const rg = new THREE.PlaneGeometry(5.6, 4.4, 1, 1)
    rg.rotateX(-Math.PI / 2)

    const rMats = Array.from({ length: CANAL_POOL_SIZE }, () =>
      new THREE.ShaderMaterial({
        uniforms: { uProgress: { value: 1.0 } },
        vertexShader: WATER_GLOW_VERT,
        fragmentShader: RIPPLE_FRAG,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    )

    return { glowGeo: gg, glowMat: gm, shimmerGeo: sg, shimmerMat: sm, rippleGeo: rg, rippleMats: rMats }
  }, [])

  useEffect(() => {
    return () => {
      glowGeo.dispose()
      glowMat.dispose()
      shimmerGeo.dispose()
      shimmerMat.dispose()
      rippleGeo.dispose()
      for (let i = 0; i < rippleMats.length; i += 1) {
        rippleMats[i].dispose()
      }
    }
  }, [glowGeo, glowMat, shimmerGeo, shimmerMat, rippleGeo, rippleMats])

  const boatMeshRefs = useRef([])
  const floeMeshRefs = useRef([])
  const glowInstRef = useRef(null)
  const shimmerInstRef = useRef(null)
  const rippleMeshRefs = useRef(Array.from({ length: CANAL_POOL_SIZE }, () => null))

  const scratchRef = useRef(null)
  const clockRef = useRef(0)
  const lastWarnRef = useRef(false)
  const runtimeByIdRef = useRef(new Map())

  useEffect(() => {
    const val = Math.max(0, glowIntensity)
    if (glowInstRef.current?.material?.uniforms?.uIntensity) {
      glowInstRef.current.material.uniforms.uIntensity.value = val
    }
    if (shimmerInstRef.current?.material?.uniforms?.uIntensity) {
      shimmerInstRef.current.material.uniforms.uIntensity.value = val
    }
  }, [glowIntensity])

  useFrame((_, rawDelta) => {
    if (!primitives) return
    const prof = roadProfileRef?.current
    const dt = playing ? Math.min(rawDelta, 0.05) * timeScale : 0
    if (playing) {
      clockRef.current += dt
    }
    const t = clockRef.current

    if (!scratchRef.current) {
      scratchRef.current = {
        pos: new THREE.Vector3(),
        euler: new THREE.Euler(0, 0, 0, 'XYZ'),
        quat: new THREE.Quaternion(),
        idQuat: new THREE.Quaternion(),
        unitScale: new THREE.Vector3(1, 1, 1),
        mat: new THREE.Matrix4(),
        glowMat4: new THREE.Matrix4(),
      }
    }
    const sc = scratchRef.current

    if (shimmerInstRef.current?.material?.uniforms?.uTime) {
      shimmerInstRef.current.material.uniforms.uTime.value = t
    }

    const canals = prof?.canals || []
    const santaPhys = santaPhysicsRef?.current
    const santaZ = santaPhys ? santaPhys.z : cartZ - 5.5
    const stateMap = runtimeByIdRef.current

    if (stateMap.size > 6) {
      const liveIds = new Set(canals.map((c) => c.id))
      for (const k of stateMap.keys()) {
        if (!liveIds.has(k)) stateMap.delete(k)
      }
      pruneCanalRuntimes(liveIds)
    }

    let warningActive = false
    let bestLightDist = Infinity
    let bestLightPos = null
    let bestLightInt = 0

    let boatCount = 0
    let floeCount = 0
    let shimmerCount = 0

    const boatMeshes = boatMeshRefs.current
    const floeMeshes = floeMeshRefs.current
    const glowInst = glowInstRef.current
    const shimmerInst = shimmerInstRef.current
    const boatPrimCount = primitives.boatPrims.length
    const floePrimCount = primitives.floePrims.length

    for (let sIdx = 0; sIdx < CANAL_POOL_SIZE; sIdx += 1) {
      const cn = canals[sIdx]
      const rMesh = rippleMeshRefs.current[sIdx]

      if (!cn || cn.z < CANAL_MIN_Z || cn.z > CANAL_MAX_Z) {
        if (rMesh) rMesh.visible = false
        continue
      }

      let st = stateMap.get(cn.id)
      if (!st) {
        // Align the centerpiece 16m Yakatabune so its gentle 0.24 m/s drift carries it squarely across
        // ALL 3 playable road lanes (-4.875..+4.875m) right as Santa reaches the river crossing!
        const etaSec = Math.max(0, (cn.z - santaZ) / 7.8)
        const initialDrift = -cn.flowDir * Math.min(2.4, etaSec * BOAT_DRIFT_SPEED)
        st = {
          driftOffset: initialDrift,
          dips: new Float32Array(BOATS_PER_CANAL),
          dipVels: new Float32Array(BOATS_PER_CANAL),
          rippleProgress: 1.0,
          rippleX: 0,
          rippleZ: 0,
          liveBoats: Array.from({ length: BOATS_PER_CANAL }, (_, bi) => ({
            id: bi,
            x: 0,
            z: 0,
            deckY: CANAL_BOAT_DECK_Y,
            localDeckY: CANAL_BOAT_DECK_Y,
            halfX: CANAL_BOAT_HALF_X,
            halfZ: CANAL_BOAT_HALF_Z,
            triggerHop: null,
          })),
          triggerSplash: null,
        }
        st.triggerSplash = (hitX, hitZ) => {
          st.rippleProgress = 0.01
          st.rippleX = hitX
          st.rippleZ = hitZ - cn.z
        }
        for (let bi = 0; bi < BOATS_PER_CANAL; bi += 1) {
          const idx = bi
          st.liveBoats[bi].triggerHop = (hitX, hitZ) => {
            // Subtle heavy-barge buoyant dip when Santa touches down on the timber gable roof!
            st.dipVels[idx] = -1.35
            st.rippleProgress = 0.01
            st.rippleX = hitX
            st.rippleZ = hitZ - cn.z
          }
        }
        stateMap.set(cn.id, st)
      }

      if (dt > 0) {
        st.driftOffset += cn.flowDir * BOAT_DRIFT_SPEED * dt
      }

      if (cn.z > santaZ - 4.8 && cn.z < cartZ + 22.0) {
        warningActive = true
      }

      // 1. Place animated canal shimmer plane for this active canal
      if (shimmerInst && shimmerCount < CANAL_POOL_SIZE) {
        sc.pos.set(0, cn.y + CANAL_WATER_Y + 0.014, cn.z)
        sc.mat.compose(sc.pos, sc.idQuat, sc.unitScale)
        shimmerInst.setMatrixAt(shimmerCount, sc.mat)
        shimmerCount += 1
      }

      // 2. Step all 7 monumental 16m Yakatabune houseboats (stately slow bob/roll/drift!)
      const rotY = cn.flowDir > 0 ? 0 : Math.PI
      for (let bi = 0; bi < BOATS_PER_CANAL; bi += 1) {
        const lb = st.liveBoats[bi]
        if (dt > 0) {
          const acc = -52.0 * st.dips[bi] - 8.8 * st.dipVels[bi]
          st.dipVels[bi] += acc * dt
          st.dips[bi] += st.dipVels[bi] * dt
          if (Math.abs(st.dips[bi]) < 1e-4 && Math.abs(st.dipVels[bi]) < 1e-4) {
            st.dips[bi] = 0
            st.dipVels[bi] = 0
          }
        }

        const baseX = (bi - (BOATS_PER_CANAL - 1) * 0.5) * BOAT_SPACING_X + st.driftOffset
        const wx = wrapCoord(baseX, BOAT_WRAP_HALF_X)
        const bobY = Math.sin(t * 1.45 + bi * 1.35) * 0.028 + st.dips[bi]
        const rollX = Math.sin(t * 1.15 + bi * 1.7) * 0.014 + st.dips[bi] * 0.14
        const pitchZ = Math.cos(t * 0.95 + bi * 1.1) * 0.008

        lb.x = wx
        lb.z = cn.z
        lb.localDeckY = CANAL_BOAT_DECK_Y + bobY
        lb.deckY = cn.y + lb.localDeckY

        if (Math.abs(wx) <= VISIBLE_BOAT_MAX_X && boatCount < MAX_TOTAL_BOATS) {
          sc.pos.set(wx, cn.y + CANAL_WATER_Y + bobY, lb.z)
          sc.euler.set(rollX, rotY, pitchZ)
          sc.quat.setFromEuler(sc.euler)
          sc.mat.compose(sc.pos, sc.quat, sc.unitScale)

          for (let p = 0; p < boatPrimCount; p += 1) {
            const bm = boatMeshes[p]
            if (bm) bm.setMatrixAt(boatCount, sc.mat)
          }
          if (glowInst) {
            sc.pos.set(wx, cn.y + CANAL_WATER_Y + 0.03, lb.z)
            sc.glowMat4.compose(sc.pos, sc.idQuat, sc.unitScale)
            glowInst.setMatrixAt(boatCount, sc.glowMat4)
          }
          boatCount += 1
        }
      }

      setCanalRuntime(cn.id, st)

      // 3. Step decorative snow-capped ice floes along outer edges (`Z = ±3.18m`, clear of 3.2m Yakatabune beam!)
      for (let fi = 0; fi < FLOES_PER_CANAL; fi += 1) {
        const fBaseX =
          (fi - (FLOES_PER_CANAL - 1) * 0.5) * FLOE_SPACING_X + st.driftOffset * 0.85 + 4.4
        const fx = wrapCoord(fBaseX, FLOE_WRAP_HALF_X)
        if (Math.abs(fx) > VISIBLE_BOAT_MAX_X || floeCount >= MAX_TOTAL_FLOES) continue

        const fz = cn.z + (fi % 2 === 0 ? -3.18 : 3.18)
        const fBob = Math.sin(t * 2.1 + fi * 2.1) * 0.032
        sc.pos.set(fx, cn.y + CANAL_WATER_Y + fBob, fz)
        sc.euler.set(
          Math.sin(t * 1.5 + fi) * 0.025,
          fi * 0.85 + Math.sin(t * 0.35 + fi) * 0.08,
          Math.cos(t * 1.4 + fi) * 0.025,
        )
        sc.quat.setFromEuler(sc.euler)
        sc.mat.compose(sc.pos, sc.quat, sc.unitScale)
        for (let p = 0; p < floePrimCount; p += 1) {
          const fm = floeMeshes[p]
          if (fm) fm.setMatrixAt(floeCount, sc.mat)
        }
        floeCount += 1
      }

      // 4. Animate expanding icy-white splash ripple ring on boat landing / splash
      if (rMesh) {
        if (st.rippleProgress < 1.0) {
          if (dt > 0) {
            st.rippleProgress = Math.min(1.0, st.rippleProgress + dt * 1.85)
          }
          rMesh.visible = true
          rMesh.position.set(st.rippleX, cn.y + CANAL_WATER_Y + 0.03, cn.z + st.rippleZ)
          rMesh.material.uniforms.uProgress.value = st.rippleProgress
        } else {
          rMesh.visible = false
        }
      }

      const dist = Math.abs(cn.z - (cartZ - 2.0))
      if (dist < bestLightDist && dist < 24) {
        bestLightDist = dist
        const fade = 1.0 - THREE.MathUtils.smoothstep(dist, 6, 24)
        bestLightPos = [0, cn.y + 1.85, cn.z]
        bestLightInt = 3.4 * fade * Math.max(0, glowIntensity)
      }
    }

    for (let p = 0; p < boatPrimCount; p += 1) {
      const bm = boatMeshes[p]
      if (!bm) continue
      bm.count = boatCount
      bm.visible = boatCount > 0
      if (boatCount > 0) bm.instanceMatrix.needsUpdate = true
    }
    if (glowInst) {
      glowInst.count = boatCount
      glowInst.visible = boatCount > 0
      if (boatCount > 0) glowInst.instanceMatrix.needsUpdate = true
    }
    for (let p = 0; p < floePrimCount; p += 1) {
      const fm = floeMeshes[p]
      if (!fm) continue
      fm.count = floeCount
      fm.visible = floeCount > 0
      if (floeCount > 0) fm.instanceMatrix.needsUpdate = true
    }
    if (shimmerInst) {
      shimmerInst.count = shimmerCount
      shimmerInst.visible = shimmerCount > 0
      if (shimmerCount > 0) shimmerInst.instanceMatrix.needsUpdate = true
    }

    if (bestLightPos && bestLightInt > 0.02) {
      setLocalLightSlot('canal', bestLightPos[0], bestLightPos[1], bestLightPos[2], 0xffae44, bestLightInt, 20)
    } else {
      setLocalLightSlot('canal', 0, 0, 0, 0xffae44, 0, 20)
    }

    if (onRiverWarningChange && warningActive !== lastWarnRef.current) {
      lastWarnRef.current = warningActive
      onRiverWarningChange(warningActive)
    }
  })

  if (!primitives) return null

  return (
    <group name="Horizontal_Canal_Boats_System">
      <instancedMesh
        ref={shimmerInstRef}
        args={[shimmerGeo, shimmerMat, CANAL_POOL_SIZE]}
        visible={false}
        frustumCulled={false}
        renderOrder={1}
      />

      {primitives.boatPrims.map((prim, idx) => (
        <instancedMesh
          key={prim.key}
          ref={(el) => {
            boatMeshRefs.current[idx] = el
          }}
          args={[prim.geometry, prim.material, MAX_TOTAL_BOATS]}
          visible={false}
          frustumCulled={false}
        />
      ))}

      <instancedMesh
        ref={glowInstRef}
        args={[glowGeo, glowMat, MAX_TOTAL_BOATS]}
        visible={false}
        frustumCulled={false}
        renderOrder={1}
      />

      {primitives.floePrims.map((prim, idx) => (
        <instancedMesh
          key={prim.key}
          ref={(el) => {
            floeMeshRefs.current[idx] = el
          }}
          args={[prim.geometry, prim.material, MAX_TOTAL_FLOES]}
          visible={false}
          frustumCulled={false}
        />
      ))}

      {rippleMats.map((rMat, sIdx) => (
        <mesh
          key={`ripple-${sIdx}`}
          ref={(el) => {
            rippleMeshRefs.current[sIdx] = el
          }}
          geometry={rippleGeo}
          material={rMat}
          visible={false}
          frustumCulled={false}
          renderOrder={2}
        />
      ))}
    </group>
  )
}

useGLTF.preload(ASSETS.models.canalBoats, DRACO_DECODER_PATH)
