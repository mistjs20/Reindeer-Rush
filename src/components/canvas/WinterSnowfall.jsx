import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

const MAX_SNOW_COUNT = 820
const STAR_COUNT = 220

const BOX_X = 28
const BOX_Y = 16
const BOX_Z = 48

const SNOW_VERT = /* glsl */ `
attribute float aSpeed;
attribute float aPhase;

uniform float uTime;
uniform float uScrollZ;
uniform float uSize;
uniform float uPixelRatio;

void main() {
  float halfX = ${(BOX_X * 0.5).toFixed(1)};
  float halfZ = ${(BOX_Z * 0.5).toFixed(1)};

  // Continuous diagonal winter drift + soft sinusoidal cross-breeze entirely on GPU!
  float x = position.x - 0.55 * uTime - 0.27 * sin(uTime * 1.2 + aPhase);
  float y = position.y - aSpeed * uTime;
  float z = position.z - uScrollZ;

  x = mod(x + halfX, ${BOX_X.toFixed(1)}) - halfX;
  y = mod(y - 0.15, ${BOX_Y.toFixed(1)}) + 0.15;
  z = mod(z + halfZ, ${BOX_Z.toFixed(1)}) - halfZ;

  vec4 mvPosition = modelViewMatrix * vec4(x, y, z, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = clamp((uSize * uPixelRatio * 340.0) / max(-mvPosition.z, 0.5), 1.5, 22.0);
}
`

const SNOW_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;

void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float alpha = smoothstep(1.0, 0.22, r) * uOpacity;
  gl_FragColor = vec4(uColor, alpha);
}
`

const STAR_VERT = /* glsl */ `
uniform float uSize;
uniform float uPixelRatio;

void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = clamp((uSize * uPixelRatio * 340.0) / max(-mvPosition.z, 1.0), 1.2, 8.0);
}
`

/**
 * 100% GPU-driven winter snowfall & starry midnight backdrop (2 draw calls, 0 CPU particle updates,
 * 0 per-frame vertex buffer uploads!). Flakes drift gently diagonally downward & backward along `-Z`
 * synced smoothly with `cartSpeed`.
 */
export function WinterSnowfall({
  playing = true,
  cartSpeed = 6.0,
  liveTelemetryRef = null,
  useLiveSpeed = false,
  timeScale = 1.0,
  snowCount = 520,
  lowEndMode = false,
}) {
  const snowMatRef = useRef(null)
  const starMatRef = useRef(null)
  const lastPrRef = useRef(-1)
  const gl = useThree((s) => s.gl)

  const { snowGeo, starGeo, snowUniforms, starUniforms } = useMemo(() => {
    const positions = new Float32Array(MAX_SNOW_COUNT * 3)
    const speeds = new Float32Array(MAX_SNOW_COUNT)
    const phases = new Float32Array(MAX_SNOW_COUNT)

    // Deterministic seeded PRNG so snowfall starts cleanly balanced on every load
    let s = 1337
    const rand = () => {
      s = (s * 16807) % 2147483647
      return (s - 1) / 2147483646
    }

    for (let i = 0; i < MAX_SNOW_COUNT; i += 1) {
      positions[i * 3] = (rand() - 0.5) * BOX_X
      positions[i * 3 + 1] = rand() * BOX_Y + 0.3
      positions[i * 3 + 2] = (rand() - 0.5) * BOX_Z
      speeds[i] = 1.4 + rand() * 1.4
      phases[i] = rand() * Math.PI * 2
    }

    const sGeo = new THREE.BufferGeometry()
    sGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    sGeo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1))
    sGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))

    const starPos = new Float32Array(STAR_COUNT * 3)
    for (let i = 0; i < STAR_COUNT; i += 1) {
      const theta = rand() * Math.PI * 2
      const phi = rand() * Math.PI * 0.38 + 0.08
      const r = 68 + rand() * 14
      starPos[i * 3] = Math.cos(theta) * Math.cos(phi) * r
      starPos[i * 3 + 1] = Math.sin(phi) * r + 4
      starPos[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * r
    }

    const stGeo = new THREE.BufferGeometry()
    stGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))

    return {
      snowGeo: sGeo,
      starGeo: stGeo,
      snowUniforms: {
        uTime: { value: 0 },
        uScrollZ: { value: 0 },
        uSize: { value: 0.14 },
        uPixelRatio: { value: 1 },
        uColor: { value: new THREE.Color('#e8f3ff') },
        uOpacity: { value: 0.86 },
      },
      starUniforms: {
        uSize: { value: 0.52 },
        uPixelRatio: { value: 1 },
        uColor: { value: new THREE.Color('#cfe0ff') },
        uOpacity: { value: 0.72 },
      },
    }
  }, [])

  useEffect(() => {
    const cap = lowEndMode ? Math.min(snowCount, 120) : snowCount
    const clamped = Math.max(0, Math.min(MAX_SNOW_COUNT, Math.round(cap)))
    snowGeo.setDrawRange(0, clamped)
    starGeo.setDrawRange(0, lowEndMode ? 88 : STAR_COUNT)
  }, [snowGeo, starGeo, snowCount, lowEndMode])

  useEffect(() => {
    return () => {
      snowGeo.dispose()
      starGeo.dispose()
    }
  }, [snowGeo, starGeo])

  useFrame((_, rawDelta) => {
    const pr = gl.getPixelRatio()
    const prChanged = Math.abs(pr - lastPrRef.current) > 1e-4
    if (prChanged) lastPrRef.current = pr

    const sMat = snowMatRef.current
    if (sMat) {
      if (prChanged) sMat.uniforms.uPixelRatio.value = pr
      if (playing) {
        const dt = Math.min(rawDelta, 0.05) * timeScale
        const liveSpd = useLiveSpeed && liveTelemetryRef?.current ? liveTelemetryRef.current.cartSpeed : cartSpeed
        sMat.uniforms.uTime.value += dt
        sMat.uniforms.uScrollZ.value += Math.max(0.8, liveSpd * 0.42) * dt
      }
    }
    const stMat = starMatRef.current
    if (stMat && prChanged) {
      stMat.uniforms.uPixelRatio.value = pr
    }
  })

  return (
    <group name="Winter_Night_Snowfall">
      <points geometry={snowGeo} frustumCulled={false}>
        <shaderMaterial
          ref={snowMatRef}
          vertexShader={SNOW_VERT}
          fragmentShader={SNOW_FRAG}
          uniforms={snowUniforms}
          transparent
          depthWrite={false}
          fog={false}
          toneMapped={false}
        />
      </points>

      <points geometry={starGeo} frustumCulled={false}>
        <shaderMaterial
          ref={starMatRef}
          vertexShader={STAR_VERT}
          fragmentShader={SNOW_FRAG}
          uniforms={starUniforms}
          transparent
          depthWrite={false}
          fog={false}
          toneMapped={false}
        />
      </points>
    </group>
  )
}
