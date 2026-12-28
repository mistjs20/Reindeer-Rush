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
} from '../../config/environments/biomes'
import { applyToonMaterials } from '../../utils/toonMaterial'

const CANAL_POOL_SIZE = 3
// 13 drifting glowing Christmas gift boats spaced rhythmically every 8.2m across X in [-53..+53]
// (always a reachable glowing boat aligned or within 1 lane shift while preserving ~2.85m sparkling open water!)
const BOATS_PER_CANAL = 13
const BOAT_SPACING_X = 8.2
const BOAT_WRAP_HALF_X = (BOATS_PER_CANAL * BOAT_SPACING_X) * 0.5 // 53.3m (deep inside midnight fog!)
const BOAT_DRIFT_SPEED = 1.35

// 8 drifting snow-capped ice floes floating gracefully along the canal edges (Ref Image detail!)
const FLOES_PER_CANAL = 8
const FLOE_SPACING_X = 12.8
const FLOE_WRAP_HALF_X = (FLOES_PER_CANAL * FLOE_SPACING_X) * 0.5

const CANAL_MIN_Z = -78
const CANAL_MAX_Z = 84

const WATER_GLOW_VERT = /* glsl */ `
varying vec2 vUv;
varying float vCamDist;
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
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
  // Soft undulating moonlight & lantern reflections gliding smoothly along the dark winter canal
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
  let out = ((v + halfSpan) % span + span) % span - halfSpan
  return out
}

/**
 * Interactive Horizontal River Canal Boats & Ice Floes (`canal-boats.glb`) floating across
 * every active `canal` horizontal river tile:
 *  - Drifting glowing `Yakatabune` Christmas Gift Boats serve as physical stepping-stone
 *    landing platforms (`y ≈ +0.08m`) right in the middle of the wide `8.60m` river so Santa
 *    crosses in TWO crisp hops: Bank -> Single Jump -> Boat (juicy bob + splash ripple!) -> Single Jump -> Far Bank!
 *  - Decorative snow-capped ice floes drift softly along the outer canal edges just like the reference art.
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

  const poolModels = useMemo(() => {
    const srcBoat = scene.getObjectByName('Canal_GiftBoat')
    const srcFloe = scene.getObjectByName('Canal_IceFloe')
    if (!srcBoat || !srcFloe) return null

    const cloneClean = (src) => {
      const c = src.clone(true)
      c.position.set(0, 0, 0)
      c.rotation.set(0, 0, 0)
      c.scale.set(1, 1, 1)
      applyToonMaterials(c)
      c.traverse((obj) => {
        if (obj.isMesh) {
          obj.frustumCulled = false
        }
      })
      return c
    }

    return Array.from({ length: CANAL_POOL_SIZE }, () => ({
      boats: Array.from({ length: BOATS_PER_CANAL }, () => cloneClean(srcBoat)),
      floes: Array.from({ length: FLOES_PER_CANAL }, () => cloneClean(srcFloe)),
    }))
  }, [scene])

  const { glowGeo, glowMat, shimmerGeo, shimmerMat, rippleGeo, rippleMats } = useMemo(() => {
    const gg = new THREE.PlaneGeometry(7.2, 4.2, 1, 1)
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

  const slotGroupRefs = useRef(Array.from({ length: CANAL_POOL_SIZE }, () => null))
  const boatNodeRefs = useRef(
    Array.from({ length: CANAL_POOL_SIZE }, () => Array.from({ length: BOATS_PER_CANAL }, () => null)),
  )
  const floeNodeRefs = useRef(
    Array.from({ length: CANAL_POOL_SIZE }, () => Array.from({ length: FLOES_PER_CANAL }, () => null)),
  )
  const rippleMeshRefs = useRef(Array.from({ length: CANAL_POOL_SIZE }, () => null))
  const sampleGlowRef = useRef(null)
  const sampleShimmerRef = useRef(null)
  const canalLightRef = useRef(null)

  const clockRef = useRef(0)
  const lastWarnRef = useRef(false)
  const runtimeByIdRef = useRef(new Map())

  useEffect(() => {
    const val = Math.max(0, glowIntensity)
    if (sampleGlowRef.current?.material?.uniforms?.uIntensity) {
      sampleGlowRef.current.material.uniforms.uIntensity.value = val
    }
    if (sampleShimmerRef.current?.material?.uniforms?.uIntensity) {
      sampleShimmerRef.current.material.uniforms.uIntensity.value = val
    }
  }, [glowIntensity])

  useFrame((_, rawDelta) => {
    if (!poolModels) return
    const prof = roadProfileRef?.current
    const dt = playing ? Math.min(rawDelta, 0.05) * timeScale : 0
    if (playing) {
      clockRef.current += dt
    }
    const t = clockRef.current
    if (sampleShimmerRef.current?.material?.uniforms?.uTime) {
      sampleShimmerRef.current.material.uniforms.uTime.value = t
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

    for (let sIdx = 0; sIdx < CANAL_POOL_SIZE; sIdx += 1) {
      const slotGrp = slotGroupRefs.current[sIdx]
      if (!slotGrp) continue

      const cn = canals[sIdx]
      if (!cn || cn.z < CANAL_MIN_Z || cn.z > CANAL_MAX_Z) {
        slotGrp.visible = false
        continue
      }

      let st = stateMap.get(cn.id)
      if (!st) {
        // Seed initial horizontal drift phase cleanly so a hero boat glides right through the center
        // lane as Santa approaches!
        st = {
          driftOffset: ((cn.id * 2.3) % 3.2) - 1.6,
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
        // Zero-allocation water-splash ripple helper (used if Santa splashes into open canal water!)
        st.triggerSplash = (hitX, hitZ) => {
          st.rippleProgress = 0.01
          st.rippleX = hitX
          st.rippleZ = hitZ - cn.z
        }
        // Attach zero-allocation hop-impact callback to each boat slot (called by SantaModel on touchdown!)
        for (let bi = 0; bi < BOATS_PER_CANAL; bi += 1) {
          const idx = bi
          st.liveBoats[bi].triggerHop = (hitX, hitZ) => {
            st.dipVels[idx] = -2.35
            st.rippleProgress = 0.01
            st.rippleX = hitX
            st.rippleZ = hitZ - cn.z
          }
        }
        stateMap.set(cn.id, st)
      }

      slotGrp.visible = true
      slotGrp.position.set(0, cn.y, cn.z)

      if (dt > 0) {
        st.driftOffset += cn.flowDir * BOAT_DRIFT_SPEED * dt
      }

      // Show HUD prompt (`River! Jump -> Boat -> Jump`) while approaching or hopping the wide canal
      if (cn.z > santaZ - 4.8 && cn.z < cartZ + 22.0) {
        warningActive = true
      }

      // 1. Step all 11 drifting Christmas Gift Boats + buoyant bobbing + spring impact dip!
      const bNodes = boatNodeRefs.current[sIdx]
      const rotY = cn.flowDir > 0 ? 0 : Math.PI

      for (let bi = 0; bi < BOATS_PER_CANAL; bi += 1) {
        const bNode = bNodes[bi]
        const lb = st.liveBoats[bi]
        if (!bNode) continue

        // Buoyant spring physics when Santa lands on this boat!
        if (dt > 0) {
          const acc = -64.0 * st.dips[bi] - 9.5 * st.dipVels[bi]
          st.dipVels[bi] += acc * dt
          st.dips[bi] += st.dipVels[bi] * dt
          if (Math.abs(st.dips[bi]) < 1e-4 && Math.abs(st.dipVels[bi]) < 1e-4) {
            st.dips[bi] = 0
            st.dipVels[bi] = 0
          }
        }

        const baseX = (bi - (BOATS_PER_CANAL - 1) * 0.5) * BOAT_SPACING_X + st.driftOffset
        const wx = wrapCoord(baseX, BOAT_WRAP_HALF_X)
        // Slight alternating lateral offset (±0.28m) keeps the river looking organic while staying center-aligned
        const localZ = (bi % 2 === 0 ? -0.22 : 0.22)
        const bobY = Math.sin(t * 2.3 + bi * 1.35) * 0.042 + st.dips[bi]
        const rollX = Math.sin(t * 1.9 + bi * 1.7) * 0.032 + st.dips[bi] * 0.25
        const pitchZ = Math.cos(t * 1.6 + bi * 1.1) * 0.024

        bNode.position.set(wx, CANAL_WATER_Y + bobY, localZ)
        bNode.rotation.set(rollX, rotY, pitchZ)

        // Publish exact world & bank-relative bounds for Santa's two-hop boat landing physics
        lb.x = wx
        lb.z = cn.z + localZ
        lb.localDeckY = CANAL_BOAT_DECK_Y + bobY
        lb.deckY = cn.y + lb.localDeckY
      }

      // Publish live boat array & water-splash trigger for `SantaModel.jsx` via runtime registry
      setCanalRuntime(cn.id, st)

      // 2. Step decorative drifting snow-capped Ice Floes along outer edges (`Z = ±2.85m`, clear of boats!)
      const fNodes = floeNodeRefs.current[sIdx]
      for (let fi = 0; fi < FLOES_PER_CANAL; fi += 1) {
        const fNode = fNodes[fi]
        if (!fNode) continue
        const fBaseX =
          (fi - (FLOES_PER_CANAL - 1) * 0.5) * FLOE_SPACING_X + st.driftOffset * 0.72 + 4.4
        const fx = wrapCoord(fBaseX, FLOE_WRAP_HALF_X)
        const fz = fi % 2 === 0 ? -2.92 : 2.92
        const fBob = Math.sin(t * 2.1 + fi * 2.1) * 0.032
        fNode.position.set(fx, CANAL_WATER_Y + fBob, fz)
        fNode.rotation.set(
          Math.sin(t * 1.5 + fi) * 0.025,
          fi * 0.85 + Math.sin(t * 0.35 + fi) * 0.08,
          Math.cos(t * 1.4 + fi) * 0.025,
        )
      }

      // 3. Animate expanding icy-white splash ripple ring when Santa lands on a boat or splashes!
      const rMesh = rippleMeshRefs.current[sIdx]
      if (rMesh) {
        if (st.rippleProgress < 1.0) {
          if (dt > 0) {
            st.rippleProgress = Math.min(1.0, st.rippleProgress + dt * 1.85)
          }
          rMesh.visible = true
          rMesh.position.set(st.rippleX, CANAL_WATER_Y + 0.03, st.rippleZ)
          rMesh.material.uniforms.uProgress.value = st.rippleProgress
        } else {
          rMesh.visible = false
        }
      }

      // Track nearest canal warm lantern/boat illumination light for jumping characters
      const dist = Math.abs(cn.z - (cartZ - 2.0))
      if (dist < bestLightDist && dist < 24) {
        bestLightDist = dist
        const fade = 1.0 - THREE.MathUtils.smoothstep(dist, 6, 24)
        bestLightPos = [0, cn.y + 1.85, cn.z]
        bestLightInt = 3.4 * fade * Math.max(0, glowIntensity)
      }
    }

    if (canalLightRef.current) {
      if (bestLightPos && bestLightInt > 0.02) {
        canalLightRef.current.position.set(bestLightPos[0], bestLightPos[1], bestLightPos[2])
        canalLightRef.current.intensity = bestLightInt
      } else {
        canalLightRef.current.intensity = 0
      }
    }

    if (onRiverWarningChange && warningActive !== lastWarnRef.current) {
      lastWarnRef.current = warningActive
      onRiverWarningChange(warningActive)
    }
  })

  if (!poolModels) return null

  return (
    <group name="Horizontal_Canal_Boats_System">
      <pointLight ref={canalLightRef} color="#ffae44" intensity={0} distance={20} decay={2} />

      {poolModels.map((slot, sIdx) => (
        <group
          key={sIdx}
          ref={(el) => {
            slotGroupRefs.current[sIdx] = el
          }}
          visible={false}
        >
          <mesh
            ref={sIdx === 0 ? sampleShimmerRef : null}
            geometry={shimmerGeo}
            material={shimmerMat}
            position={[0, CANAL_WATER_Y + 0.014, 0]}
            frustumCulled={false}
            renderOrder={1}
          />

          {slot.boats.map((boatModel, bi) => (
            <group
              key={`boat-${bi}`}
              ref={(el) => {
                boatNodeRefs.current[sIdx][bi] = el
              }}
            >
              <primitive object={boatModel} />
              <mesh
                ref={sIdx === 0 && bi === 0 ? sampleGlowRef : null}
                geometry={glowGeo}
                material={glowMat}
                position={[0, 0.03, 0]}
                frustumCulled={false}
                renderOrder={1}
              />
            </group>
          ))}

          {slot.floes.map((floeModel, fi) => (
            <group
              key={`floe-${fi}`}
              ref={(el) => {
                floeNodeRefs.current[sIdx][fi] = el
              }}
            >
              <primitive object={floeModel} />
            </group>
          ))}

          <mesh
            ref={(el) => {
              rippleMeshRefs.current[sIdx] = el
            }}
            geometry={rippleGeo}
            material={rippleMats[sIdx]}
            visible={false}
            frustumCulled={false}
            renderOrder={2}
          />
        </group>
      ))}
    </group>
  )
}

useGLTF.preload(ASSETS.models.canalBoats, DRACO_DECODER_PATH)
