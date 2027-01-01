import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

const VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vLocalDir;
void main() {
  vUv = uv;
  vLocalDir = normalize(position);
  vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // Pin strictly to skybox depth (0.99995 < 1.0) so distant fogged objects NEVER slice
  // across the aurora cylinder surface or Z-pop at the fog boundary!
  gl_Position = vec4(clipPos.xy, clipPos.w * 0.99995, clipPos.w);
}
`

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
varying vec3 vLocalDir;

void main() {
  // Seamless 360-degree periodic sky angle (0 .. 2*PI)
  float ang = vUv.x * 6.28318530718;
  float y = vUv.y;

  // High-sky dancing emerald, cyan & magenta northern lights curtains
  float waveA = 0.41 + 0.10 * sin(ang * 3.0 + uTime * 0.24) + 0.05 * sin(ang * 7.0 - uTime * 0.18);
  float waveB = 0.53 + 0.09 * cos(ang * 2.0 - uTime * 0.20) + 0.05 * sin(ang * 5.0 + uTime * 0.28);

  // Crisp glowing ribbon core with soft curtains rising toward the zenith
  float dyA = y - waveA;
  float dyB = y - waveB;
  float widthA = dyA > 0.0 ? 0.20 : 0.085;
  float widthB = dyB > 0.0 ? 0.18 : 0.085;
  float bandA = exp(-pow(dyA / widthA, 2.0));
  float bandB = exp(-pow(dyB / widthB, 2.0));

  // Vertical shimmer rays & subtle spatial bright/dim pockets
  float rays = 0.68 + 0.32 * sin(ang * 22.0 + uTime * 0.56 + sin(ang * 5.0 - uTime * 0.22) * 2.0);
  float pocket = 0.74 + 0.26 * sin(ang * 2.0 + uTime * 0.12 + 0.8);

  // Keep lower horizon sky softly veiled (~10% mist) while full vivid ribbons shine high in the upper sky,
  // and gently clear the lower far-road vanishing points (|dir.z| -> 1) so distant fog-fading bamboo/trees
  // dissolve seamlessly without dark cutout popping!
  float lowerMist = smoothstep(0.0, 0.14, y) * mix(0.10, 1.0, smoothstep(0.10, 0.36, y));
  float upperFade = 1.0 - smoothstep(0.76, 1.0, y);
  float roadVanish = smoothstep(0.66, 0.95, abs(vLocalDir.z));
  float fogEdgeSafe = 1.0 - roadVanish * 0.88 * (1.0 - smoothstep(0.28, 0.54, y));

  vec3 emerald = vec3(0.14, 0.90, 0.58);
  vec3 cyan = vec3(0.20, 0.78, 0.95);
  vec3 magenta = vec3(0.88, 0.32, 0.78);

  float colorMix = 0.42 + 0.45 * sin(ang * 2.0 - uTime * 0.14);
  vec3 upperCol = mix(magenta, cyan, clamp(colorMix, 0.0, 1.0));
  vec3 col = emerald * bandA * 0.95 + upperCol * bandB * 0.86;

  float alpha = clamp(
    (bandA * 0.76 + bandB * 0.62) * rays * pocket * lowerMist * upperFade * fogEdgeSafe * uIntensity,
    0.0,
    0.56
  );
  if (alpha <= 0.004) discard;

  gl_FragColor = vec4(col, alpha);
}
`

/**
 * Always-visible high-sky 360-degree Aurora Borealis ribbon pinned to skybox depth
 * (`z = 0.99995`) so it NEVER conflicts with distant fog-fading bamboo/trees/viaducts,
 * staying gracefully visible at the top of the camera while breathing softly in intensity.
 */
export function AuroraSky({ roadProfileRef = null, playing = true, timeScale = 1.0 }) {
  const meshRef = useRef(null)
  const matRef = useRef(null)
  const breathClockRef = useRef(0)
  const shrineBoostRef = useRef(0)

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uIntensity: { value: 0.43 },
    }),
    [],
  )

  // Elevated sky band (`yRel ∈ [+3.0m, +19.0m]` at `R = 50m`) pinned at skybox depth in vertex shader
  const geo = useMemo(() => new THREE.CylinderGeometry(50, 50, 16, 40, 1, true), [])

  useEffect(() => {
    return () => {
      geo.dispose()
    }
  }, [geo])

  useFrame(({ camera }, rawDelta) => {
    const mat = matRef.current
    const mesh = meshRef.current
    if (!mat || !mesh) return

    const dt = Math.min(rawDelta, 0.05)

    // Center high around the active camera so the aurora crowns the upper sky across all views
    if (camera) {
      mesh.position.set(camera.position.x, camera.position.y + 11.0, camera.position.z)
    }

    // Smooth continuous aurora drift (gentle idle drift when paused)
    const flowScale = playing ? timeScale : 0.35
    mat.uniforms.uTime.value += dt * flowScale
    breathClockRef.current += dt

    // Organic breathing intensity over time (~16s & ~29s waves): gently shifts between
    // softer presence (~0.29) and a subtle vibrant swell (~0.60), always visible without overpowering!
    const t = breathClockRef.current
    const wave1 = 0.5 + 0.5 * Math.sin(t * 0.39)
    const wave2 = 0.5 + 0.5 * Math.sin(t * 0.217 + 1.4)
    const breath = 0.29 + (wave1 * 0.65 + wave2 * 0.35) * 0.31

    // Subtle extra vibrancy when descending through the Torii Shrine
    const targetBoost = roadProfileRef?.current ? roadProfileRef.current.shrinePresence * 0.1 : 0
    shrineBoostRef.current += (targetBoost - shrineBoostRef.current) * Math.min(1, dt * 1.6)

    mat.uniforms.uIntensity.value = Math.min(0.7, breath + shrineBoostRef.current)
  })

  return (
    <mesh
      ref={meshRef}
      geometry={geo}
      position={[0, 13.5, 0]}
      frustumCulled={false}
      renderOrder={-1}
    >
      <shaderMaterial
        ref={matRef}
        vertexShader={VERT}
        fragmentShader={FRAG}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        side={THREE.BackSide}
        fog={false}
      />
    </mesh>
  )
}
