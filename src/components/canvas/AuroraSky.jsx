import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
varying vec2 vUv;

void main() {
  if (uOpacity <= 0.005) discard;

  // Flowing emerald-green & soft magenta aurora curtain matching the Shrine reference art
  float x = vUv.x;
  float y = vUv.y;

  float waveA = 0.52 + 0.16 * sin(x * 7.5 + uTime * 0.45) + 0.08 * sin(x * 14.0 - uTime * 0.28);
  float waveB = 0.62 + 0.14 * cos(x * 6.0 - uTime * 0.35) + 0.06 * sin(x * 11.5 + uTime * 0.52);

  float bandA = exp(-pow((y - waveA) / 0.17, 2.0));
  float bandB = exp(-pow((y - waveB) / 0.15, 2.0));

  // Subtle vertical curtain shimmer rays
  float rays = 0.72 + 0.28 * sin(x * 38.0 + uTime * 0.85 + sin(x * 11.0) * 2.0);

  // Smooth horizontal & vertical edge fade
  float edgeX = smoothstep(0.0, 0.18, x) * (1.0 - smoothstep(0.82, 1.0, x));
  float edgeY = smoothstep(0.05, 0.30, y) * (1.0 - smoothstep(0.75, 1.0, y));

  vec3 emerald = vec3(0.18, 0.94, 0.62);
  vec3 magenta = vec3(0.86, 0.34, 0.76);
  vec3 cyan = vec3(0.24, 0.82, 0.95);

  vec3 col = emerald * bandA * 1.18 + mix(magenta, cyan, smoothstep(0.25, 0.75, x)) * bandB * 0.96;
  float alpha = clamp((bandA * 0.85 + bandB * 0.65) * rays * edgeX * edgeY * uOpacity, 0.0, 0.84);

  gl_FragColor = vec4(col, alpha);
}
`

/**
 * Dreamy emerald & magenta Aurora Borealis sky ribbon that smoothly fades into
 * the midnight winter sky when approaching or descending through the Torii Shrine.
 */
export function AuroraSky({ roadProfileRef = null, playing = true, timeScale = 1.0 }) {
  const meshRef = useRef(null)
  const matRef = useRef(null)
  const smoothOpacityRef = useRef(0)

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    }),
    [],
  )

  const geo = useMemo(() => new THREE.PlaneGeometry(58, 16, 1, 1), [])

  useEffect(() => {
    return () => {
      geo.dispose()
    }
  }, [geo])

  useFrame((_, rawDelta) => {
    const mat = matRef.current
    const mesh = meshRef.current
    if (!mat || !mesh) return
    const dt = Math.min(rawDelta, 0.05)
    const targetOp = roadProfileRef?.current ? roadProfileRef.current.shrinePresence : 0
    if (targetOp <= 0.001 && smoothOpacityRef.current <= 0.005) {
      smoothOpacityRef.current = 0
      mesh.visible = false
      return
    }
    smoothOpacityRef.current += (targetOp - smoothOpacityRef.current) * Math.min(1, dt * 1.8)
    const vis = smoothOpacityRef.current > 0.005
    mesh.visible = vis
    if (vis) {
      if (playing) {
        mat.uniforms.uTime.value += dt * timeScale
      }
      mat.uniforms.uOpacity.value = smoothOpacityRef.current
    }
  })

  return (
    <mesh
      ref={meshRef}
      geometry={geo}
      position={[-34, 15.5, -14]}
      rotation={[0.08, Math.PI * 0.42, -0.06]}
      visible={false}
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
        side={THREE.DoubleSide}
        fog={false}
      />
    </mesh>
  )
}
