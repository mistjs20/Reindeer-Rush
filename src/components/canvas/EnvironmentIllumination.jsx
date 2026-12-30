import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { ALL_BIOMES, TILE_SLOT_COUNT } from '../../config/environments/biomes'

// Exact Blender Z-up -> glTF/Three.js Y-up basis change: (bx, by, bz) -> (bx, bz, -by)
const Q_B2G = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
const Q_B2G_INV = Q_B2G.clone().invert()

/**
 * Per-prefab volumetric downward light cones (`cones`) and soft radial ground light pools (`pools`)
 * extracted directly from each biome's layout JSON so EVERY streetlamp, lantern, traffic signal,
 * ramen shop, vending machine & glowing building radiates cozy atmospheric winter illumination
 * across all 6 biomes in only TWO GPU InstancedMesh draw calls total!
 */
const PREFAB_LIGHT_SPECS = {
  // --- Street & Utility Pole Lamps (tall misty golden light cones + road-flush warm pools) ---
  // Note: sidewalk poles sit at `SIDEWALK_H = 0.14m`, so `localB[2] = -0.12` places road pools
  // dead-flush at `y = +0.02m` directly on the asphalt instead of floating above the curb!
  Prefab_StreetLamp: {
    category: 'traffic',
    cones: [{ localB: [1.73, 0.0, 4.62], height: 4.7, radius: 2.35, color: '#ffca6e', opacity: 0.2 }],
    pools: [{ localB: [1.73, 0.0, -0.12], radius: 3.1, color: '#ffb952', opacity: 0.25 }],
  },
  Prefab_MetroPoleLights: {
    category: 'traffic',
    cones: [{ localB: [1.25, 0.0, 4.52], height: 4.6, radius: 2.25, color: '#ffca6e', opacity: 0.19 }],
    pools: [{ localB: [1.25, 0.0, -0.12], radius: 2.95, color: '#ffb952', opacity: 0.24 }],
  },
  Prefab_CrossingPole: {
    category: 'traffic',
    cones: [{ localB: [1.05, 0.0, 4.6], height: 4.55, radius: 2.15, color: '#ffca6e', opacity: 0.19 }],
    pools: [{ localB: [1.05, 0.0, 0.03], radius: 2.75, color: '#ffb852', opacity: 0.22 }],
  },

  // --- Traffic Lights (subtle ruby-red crimson mist aligned dead-center under the red lens at x=2.16, z=4.41) ---
  Prefab_TrafficLight: {
    category: 'traffic',
    cones: [{ localB: [2.16, 0.0, 4.35], height: 4.25, radius: 1.35, color: '#ff382e', opacity: 0.09 }],
    pools: [{ localB: [2.16, 0.0, -0.12], radius: 2.05, color: '#ff342a', opacity: 0.16 }],
  },

  // --- Stone & Wooden Lanterns across Bamboo, Shrine & Crossing ---
  Prefab_StoneGardenLantern: {
    category: 'buildings',
    cones: [{ localB: [0.0, 0.0, 1.32], height: 1.3, radius: 1.05, color: '#ffa842', opacity: 0.18 }],
    pools: [{ localB: [0.0, 0.0, 0.04], radius: 1.85, color: '#ff9836', opacity: 0.34 }],
  },
  Prefab_LowGardenLantern: {
    category: 'buildings',
    pools: [{ localB: [0.0, 0.0, 0.04], radius: 1.35, color: '#ff9c38', opacity: 0.32 }],
  },
  Prefab_LowStoneLantern: {
    category: 'buildings',
    pools: [{ localB: [0.0, 0.0, 0.04], radius: 1.45, color: '#ff9c38', opacity: 0.32 }],
  },
  Prefab_WoodenToroLantern: {
    category: 'buildings',
    cones: [{ localB: [0.0, 0.0, 1.88], height: 1.85, radius: 1.25, color: '#ffa842', opacity: 0.2 }],
    pools: [{ localB: [0.0, 0.0, 0.04], radius: 2.25, color: '#ff9a38', opacity: 0.36 }],
  },
  Prefab_CrossingLantern: {
    category: 'buildings',
    pools: [{ localB: [0.0, 0.0, 0.04], radius: 1.65, color: '#ff9e3b', opacity: 0.32 }],
  },

  // --- Cozy Glowing Storefronts, Ramen Stalls, Guard Shack & Neon Vending Machines ---
  Prefab_Bldg_YukiMart: {
    category: 'buildings',
    pools: [{ localB: [1.25, 0.0, 0.04], radius: 4.2, color: '#ffba5c', opacity: 0.24 }],
  },
  Prefab_Bldg_WinterCafe: {
    category: 'buildings',
    pools: [{ localB: [1.15, 0.0, 0.04], radius: 3.4, color: '#ffae4c', opacity: 0.24 }],
  },
  Prefab_MetroRamenShop: {
    category: 'buildings',
    pools: [{ localB: [1.35, 0.0, 0.04], radius: 2.8, color: '#ffa640', opacity: 0.28 }],
  },
  Prefab_RamenYatai: {
    category: 'buildings',
    pools: [{ localB: [1.15, 0.0, 0.04], radius: 2.5, color: '#ffa640', opacity: 0.3 }],
  },
  Prefab_CrossingGuardShack: {
    category: 'buildings',
    pools: [{ localB: [1.1, -0.5, 0.04], radius: 2.6, color: '#ffae48', opacity: 0.28 }],
  },
  // --- Horizontal Canal Crossing Landmarks (Steaming Ramen Stall, Cyan Vending, Tree, Lanterns & Spans) ---
  Prefab_CanalRamenStall: {
    category: 'buildings',
    pools: [{ localB: [1.15, 0.0, 0.04], radius: 2.8, color: '#ffa842', opacity: 0.3 }],
  },
  Prefab_CanalVending: {
    category: 'buildings',
    pools: [{ localB: [0.78, 0.0, 0.04], radius: 2.1, color: '#42dcff', opacity: 0.34 }],
  },
  Prefab_CanalChristmasTree: {
    category: 'buildings',
    pools: [{ localB: [0.0, 0.0, 0.04], radius: 2.6, color: '#ffd066', opacity: 0.28 }],
  },
  Prefab_CanalLantern: {
    category: 'buildings',
    pools: [{ localB: [0.0, 0.0, 0.04], radius: 1.55, color: '#ff9e3b', opacity: 0.32 }],
  },
  Prefab_CanalLanternSpan: {
    category: 'traffic',
    cones: [
      { localB: [0.0, -4.74, 4.02], height: 3.6, radius: 1.4, color: '#ff5c38', opacity: 0.13 },
      { localB: [0.0, 4.74, 4.02], height: 3.6, radius: 1.4, color: '#ff5c38', opacity: 0.13 },
    ],
  },
  // --- Winter Neighborhood Park Landmarks (Vintage Hanging Lamps, Stone Toro Lanterns & Fairy Pines) ---
  Prefab_ParkVintageLamp: {
    category: 'traffic',
    cones: [{ localB: [0.76, 0.0, 3.68], height: 3.8, radius: 1.95, color: '#ffc462', opacity: 0.2 }],
    pools: [{ localB: [0.76, 0.0, -0.11], radius: 2.85, color: '#ffb54a', opacity: 0.28 }],
  },
  Prefab_ParkStoneLantern: {
    category: 'buildings',
    cones: [{ localB: [0.0, 0.0, 1.16], height: 1.2, radius: 0.95, color: '#ffa842', opacity: 0.16 }],
    pools: [{ localB: [0.0, 0.0, 0.04], radius: 1.95, color: '#ff9c38', opacity: 0.34 }],
  },
  Prefab_ParkFairyPine: {
    category: 'buildings',
    pools: [{ localB: [0.0, 0.0, 0.04], radius: 2.25, color: '#ffd068', opacity: 0.2 }],
  },
  Prefab_Vending_Cyan: {
    category: 'buildings',
    pools: [{ localB: [0.75, 0.0, 0.04], radius: 1.85, color: '#42dcff', opacity: 0.3 }],
  },
  Prefab_MetroVending_Cyan: {
    category: 'buildings',
    pools: [{ localB: [0.75, 0.0, 0.04], radius: 1.9, color: '#42dcff', opacity: 0.3 }],
  },
  Prefab_RiverVending: {
    category: 'buildings',
    pools: [{ localB: [0.75, 0.0, 0.04], radius: 2.0, color: '#42dcff', opacity: 0.32 }],
  },
  Prefab_Vending_Pink: {
    category: 'buildings',
    pools: [{ localB: [0.75, 0.0, 0.04], radius: 1.75, color: '#ff7eb8', opacity: 0.28 }],
  },
  Prefab_Vending_Mint: {
    category: 'buildings',
    pools: [{ localB: [0.75, 0.0, 0.04], radius: 1.75, color: '#4ff0be', opacity: 0.28 }],
  },
  Prefab_MetroVending_Mint: {
    category: 'buildings',
    pools: [{ localB: [0.75, 0.0, 0.04], radius: 1.75, color: '#4ff0be', opacity: 0.28 }],
  },
}

const CONE_VERT = /* glsl */ `
attribute vec4 aLightColor;
varying vec2 vUv;
varying vec4 vLightColor;
varying float vCamDist;
varying float vFacing;

void main() {
  vUv = uv;
  vLightColor = aLightColor;
  vec4 localPos = instanceMatrix * vec4( position, 1.0 );
  vec4 mvPos = modelViewMatrix * localPos;
  vCamDist = length( mvPos.xyz );
  vec3 worldNorm = normalize( mat3( modelViewMatrix ) * mat3( instanceMatrix ) * normal );
  vec3 viewDir = normalize( -mvPos.xyz );
  // Soft silhouette fade so cone edges never look like hard geometric triangles!
  vFacing = abs( dot( worldNorm, viewDir ) );
  gl_Position = projectionMatrix * mvPos;
}
`

const CONE_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vLightColor;
varying float vCamDist;
varying float vFacing;

void main() {
  // vUv.y = 1.0 at lamp lens apex -> 0.0 at ground snow base (smoothly feathered at bottom!)
  float vertical = pow( clamp( vUv.y, 0.0, 1.0 ), 1.4 ) * smoothstep( 0.0, 0.36, vUv.y );
  float edgeSoft = pow( clamp( vFacing, 0.0, 1.0 ), 1.85 );
  float fogFade = 1.0 - smoothstep( 24.0, 62.0, vCamDist );
  float alpha = vertical * edgeSoft * vLightColor.a * fogFade;
  if ( alpha < 0.002 ) discard;
  gl_FragColor = vec4( vLightColor.rgb, alpha );
}
`

const POOL_VERT = /* glsl */ `
attribute vec4 aLightColor;
varying vec2 vUv;
varying vec4 vLightColor;
varying float vCamDist;

void main() {
  vUv = uv;
  vLightColor = aLightColor;
  vec4 localPos = instanceMatrix * vec4( position, 1.0 );
  vec4 mvPos = modelViewMatrix * localPos;
  vCamDist = length( mvPos.xyz );
  gl_Position = projectionMatrix * mvPos;
}
`

const POOL_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vLightColor;
varying float vCamDist;

void main() {
  vec2 d = ( vUv - 0.5 ) * 2.0;
  float r = length( d );
  float falloff = pow( clamp( 1.0 - r, 0.0, 1.0 ), 2.25 );
  float fogFade = 1.0 - smoothstep( 24.0, 62.0, vCamDist );
  float alpha = falloff * vLightColor.a * fogFade;
  if ( alpha < 0.002 ) discard;
  gl_FragColor = vec4( vLightColor.rgb, alpha );
}
`

function buildBiomeLightEntries() {
  const byBiome = {}
  const eulerB = new THREE.Euler(0, 0, 0, 'XYZ')
  const quatB = new THREE.Quaternion()
  const quatG = new THREE.Quaternion()
  const instPos = new THREE.Vector3()
  const instScale = new THREE.Vector3()
  const localOff = new THREE.Vector3()
  const worldOff = new THREE.Vector3()
  const col = new THREE.Color()

  for (const biome of ALL_BIOMES) {
    const cones = []
    const pools = []
    const instances = biome.layout?.instances || []

    for (let i = 0; i < instances.length; i += 1) {
      const inst = instances[i]
      const spec = PREFAB_LIGHT_SPECS[inst.prefab]
      if (!spec) continue

      const [bx, by, bz] = inst.locB
      const [rx, ry, rz] = inst.rotB
      const [sx, sy, sz] = inst.scaleB
      eulerB.set(rx, ry, rz, 'XYZ')
      quatB.setFromEuler(eulerB)
      quatG.copy(Q_B2G).multiply(quatB).multiply(Q_B2G_INV)
      instPos.set(bx, bz, -by)
      instScale.set(sx, sz, sy)

      if (spec.cones) {
        for (let ci = 0; ci < spec.cones.length; ci += 1) {
          const c = spec.cones[ci]
          localOff.set(c.localB[0], c.localB[2], -c.localB[1]).multiply(instScale)
          worldOff.copy(localOff).applyQuaternion(quatG).add(instPos)
          col.set(c.color)
          cones.push({
            category: spec.category,
            x: worldOff.x,
            y: worldOff.y,
            z: worldOff.z,
            height: c.height * instScale.y,
            radius: c.radius * Math.max(instScale.x, instScale.z),
            r: col.r,
            g: col.g,
            b: col.b,
            a: c.opacity,
          })
        }
      }

      if (spec.pools) {
        for (let pi = 0; pi < spec.pools.length; pi += 1) {
          const p = spec.pools[pi]
          localOff.set(p.localB[0], p.localB[2], -p.localB[1]).multiply(instScale)
          worldOff.copy(localOff).applyQuaternion(quatG).add(instPos)
          col.set(p.color)
          pools.push({
            category: spec.category,
            x: worldOff.x,
            y: worldOff.y,
            z: worldOff.z,
            radius: p.radius * Math.max(instScale.x, instScale.z),
            r: col.r,
            g: col.g,
            b: col.b,
            a: p.opacity,
          })
        }
      }
    }

    byBiome[biome.id] = { cones, pools }
  }

  return byBiome
}

/**
 * Ultra-lightweight 2-draw-call atmospheric light illumination system rendering misty downward
 * volumetric lamp cones & warm/neon ground light pools across ALL 6 streaming environments!
 */
export function EnvironmentIllumination({
  roadProfileRef = null,
  showBuildings = true,
  showTrafficLights = true,
  coneIntensity = 1.0,
  poolIntensity = 1.0,
}) {
  const biomeLights = useMemo(() => buildBiomeLightEntries(), [])

  const { maxCones, maxPools, coneGeo, poolGeo, coneMat, poolMat } = useMemo(() => {
    let maxCPerTile = 1
    let maxPPerTile = 1
    for (const entry of Object.values(biomeLights)) {
      if (entry.cones.length > maxCPerTile) maxCPerTile = entry.cones.length
      if (entry.pools.length > maxPPerTile) maxPPerTile = entry.pools.length
    }
    const mC = maxCPerTile * TILE_SLOT_COUNT
    const mP = maxPPerTile * TILE_SLOT_COUNT

    // Open-ended soft light cone: apex radius 0.14 at Y = 0, base radius 1.0 at Y = -1.0
    const cGeo = new THREE.CylinderGeometry(0.14, 1.0, 1.0, 14, 1, true)
    cGeo.translate(0, -0.5, 0)
    cGeo.setAttribute('aLightColor', new THREE.InstancedBufferAttribute(new Float32Array(mC * 4), 4))

    const pGeo = new THREE.PlaneGeometry(2, 2, 1, 1)
    pGeo.rotateX(-Math.PI / 2)
    pGeo.setAttribute('aLightColor', new THREE.InstancedBufferAttribute(new Float32Array(mP * 4), 4))

    const cMat = new THREE.ShaderMaterial({
      vertexShader: CONE_VERT,
      fragmentShader: CONE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    })

    const pMat = new THREE.ShaderMaterial({
      vertexShader: POOL_VERT,
      fragmentShader: POOL_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    })

    return {
      maxCones: mC,
      maxPools: mP,
      coneGeo: cGeo,
      poolGeo: pGeo,
      coneMat: cMat,
      poolMat: pMat,
    }
  }, [biomeLights])

  useEffect(() => {
    return () => {
      coneGeo.dispose()
      poolGeo.dispose()
      coneMat.dispose()
      poolMat.dispose()
    }
  }, [coneGeo, poolGeo, coneMat, poolMat])

  const scrollGroupRef = useRef(null)
  const coneMeshRef = useRef(null)
  const poolMeshRef = useRef(null)
  const dummyRef = useRef(null)
  const lastBuiltSigRef = useRef('')

  useFrame(() => {
    const prof = roadProfileRef?.current
    const scrollGrp = scrollGroupRef.current
    const coneMesh = coneMeshRef.current
    const poolMesh = poolMeshRef.current
    if (!prof || !prof.segments || !scrollGrp || !coneMesh || !poolMesh) return

    // Translate the entire static illumination group in lockstep with EnvironmentModel (1 matrix update!)
    scrollGrp.position.set(0, -(prof.anchorY || 0), -(prof.scrollOffset || 0))

    // Rebuild & upload GPU instance buffers ONLY when biome tiles recycle or light toggles/sliders change
    // (~once every 4.6s instead of 144 times per second — eliminates 4 per-frame GPU buffer uploads!)
    const visMask = prof.visibleSlotMask ?? (1 << TILE_SLOT_COUNT) - 1
    const sig = `${prof.slotsVersion ?? 0}|${visMask}|${showBuildings ? 1 : 0}|${showTrafficLights ? 1 : 0}|${coneIntensity.toFixed(3)}|${poolIntensity.toFixed(3)}`
    if (sig === lastBuiltSigRef.current) return
    lastBuiltSigRef.current = sig

    if (!dummyRef.current) {
      dummyRef.current = new THREE.Object3D()
    }
    const dummy = dummyRef.current

    const coneColorAttr = coneMesh.geometry.getAttribute('aLightColor')
    const poolColorAttr = poolMesh.geometry.getAttribute('aLightColor')

    let cIdx = 0
    let pIdx = 0
    const segs = prof.segments
    const anchorY = prof.anchorY || 0
    const scrollOffset = prof.scrollOffset || 0

    for (let k = 0; k < segs.length; k += 1) {
      if ((visMask & (1 << k)) === 0) continue
      const seg = segs[k]
      const entry = biomeLights[seg.biomeId]
      if (!entry) continue

      // Store in tile-group local space (undoing live anchorY & scrollOffset) so `scrollGrp` smoothly glides it!
      const tileCenterZ = 0.5 * (seg.zBack + seg.zFront) + scrollOffset
      const tileCenterY = 0.5 * (seg.yBack + seg.yFront) + anchorY
      const slopePitch = Math.atan(-seg.slope)

      const cones = entry.cones
      for (let i = 0; i < cones.length && cIdx < maxCones; i += 1) {
        const c = cones[i]
        if (coneIntensity <= 0.005) continue
        if (c.category === 'buildings' && !showBuildings) continue
        if (c.category === 'traffic' && !showTrafficLights) continue

        dummy.position.set(c.x, tileCenterY + c.y, tileCenterZ + c.z)
        dummy.rotation.set(0, 0, 0)
        dummy.scale.set(c.radius, c.height, c.radius)
        dummy.updateMatrix()
        coneMesh.setMatrixAt(cIdx, dummy.matrix)
        coneColorAttr.setXYZW(cIdx, c.r, c.g, c.b, Math.min(0.85, c.a * coneIntensity))
        cIdx += 1
      }

      const pools = entry.pools
      for (let i = 0; i < pools.length && pIdx < maxPools; i += 1) {
        const p = pools[i]
        if (poolIntensity <= 0.005) continue
        if (p.category === 'buildings' && !showBuildings) continue
        if (p.category === 'traffic' && !showTrafficLights) continue

        // `p.y` already includes each biome's local downhill elevation (e.g. Shrine terraces)
        const wy = tileCenterY + p.y
        dummy.position.set(p.x, wy, tileCenterZ + p.z)
        dummy.rotation.set(slopePitch, 0, 0)
        dummy.scale.set(p.radius, 1, p.radius)
        dummy.updateMatrix()
        poolMesh.setMatrixAt(pIdx, dummy.matrix)
        poolColorAttr.setXYZW(pIdx, p.r, p.g, p.b, Math.min(0.95, p.a * poolIntensity))
        pIdx += 1
      }
    }

    coneMesh.count = cIdx
    coneMesh.visible = cIdx > 0
    if (cIdx > 0) {
      coneMesh.instanceMatrix.needsUpdate = true
      coneColorAttr.needsUpdate = true
    }

    poolMesh.count = pIdx
    poolMesh.visible = pIdx > 0
    if (pIdx > 0) {
      poolMesh.instanceMatrix.needsUpdate = true
      poolColorAttr.needsUpdate = true
    }
  })

  return (
    <group ref={scrollGroupRef} name="Environment_Volumetric_Illumination">
      <instancedMesh
        ref={(el) => {
          coneMeshRef.current = el
          if (el && !el.userData.rrInit) {
            el.userData.rrInit = true
            el.visible = false
            el.count = 0
          }
        }}
        args={[coneGeo, coneMat, maxCones]}
        frustumCulled={false}
        renderOrder={2}
      />
      <instancedMesh
        ref={(el) => {
          poolMeshRef.current = el
          if (el && !el.userData.rrInit) {
            el.userData.rrInit = true
            el.visible = false
            el.count = 0
          }
        }}
        args={[poolGeo, poolMat, maxPools]}
        frustumCulled={false}
        renderOrder={1}
      />
    </group>
  )
}
