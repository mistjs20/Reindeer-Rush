import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

const SNOW_COUNT = 520
const STAR_COUNT = 220

const BOX_X = 28
const BOX_Y = 16
const BOX_Z = 48

function makeSoftCircleTexture() {
  const size = 32
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2)
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)')
  grad.addColorStop(0.55, 'rgba(235, 245, 255, 0.85)')
  grad.addColorStop(1, 'rgba(200, 225, 255, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/**
 * Ultra-lightweight GPU winter snowfall & starry midnight backdrop (2 draw calls total).
 * Flakes drift gently diagonally downward & backward along `-Z` synced with `cartSpeed`.
 */
export function WinterSnowfall({ playing = true, cartSpeed = 6.0, timeScale = 1.0 }) {
  const snowPointsRef = useRef(null)

  const { snowGeo, snowMeta, starGeo, spriteTex } = useMemo(() => {
    const positions = new Float32Array(SNOW_COUNT * 3)
    const speeds = new Float32Array(SNOW_COUNT)
    const phases = new Float32Array(SNOW_COUNT)

    // Deterministic seeded PRNG so snowfall starts cleanly balanced on every load
    let s = 1337
    const rand = () => {
      s = (s * 16807) % 2147483647
      return (s - 1) / 2147483646
    }

    for (let i = 0; i < SNOW_COUNT; i += 1) {
      positions[i * 3] = (rand() - 0.5) * BOX_X
      positions[i * 3 + 1] = rand() * BOX_Y + 0.3
      positions[i * 3 + 2] = (rand() - 0.5) * BOX_Z
      speeds[i] = 1.4 + rand() * 1.4
      phases[i] = rand() * Math.PI * 2
    }

    const sGeo = new THREE.BufferGeometry()
    sGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3))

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
      snowMeta: { speeds, phases },
      starGeo: stGeo,
      spriteTex: makeSoftCircleTexture(),
    }
  }, [])

  useEffect(() => {
    return () => {
      snowGeo.dispose()
      starGeo.dispose()
      spriteTex.dispose()
    }
  }, [snowGeo, starGeo, spriteTex])

  const timeRef = useRef(0)

  useFrame((_, rawDelta) => {
    if (!playing) return
    const pts = snowPointsRef.current
    if (!pts) return

    const dt = Math.min(rawDelta, 0.05) * timeScale
    timeRef.current += dt
    const t = timeRef.current

    const attr = pts.geometry.getAttribute('position')
    const arr = attr.array
    const { speeds, phases } = snowMeta
    const zDrift = Math.max(0.8, cartSpeed * 0.42)
    const halfX = BOX_X * 0.5
    const halfZ = BOX_Z * 0.5

    for (let i = 0; i < SNOW_COUNT; i += 1) {
      const i3 = i * 3
      let x = arr[i3] - (0.55 + 0.32 * Math.sin(t * 1.2 + phases[i])) * dt
      let y = arr[i3 + 1] - speeds[i] * dt
      let z = arr[i3 + 2] - zDrift * dt

      if (y < 0.15) {
        y += BOX_Y
      }
      if (x < -halfX) x += BOX_X
      else if (x > halfX) x -= BOX_X
      if (z < -halfZ) z += BOX_Z
      else if (z > halfZ) z -= BOX_Z

      arr[i3] = x
      arr[i3 + 1] = y
      arr[i3 + 2] = z
    }
    attr.needsUpdate = true
  })

  return (
    <group name="Winter_Night_Snowfall">
      <points ref={snowPointsRef} geometry={snowGeo} frustumCulled={false}>
        <pointsMaterial
          map={spriteTex}
          color="#e8f3ff"
          size={0.14}
          sizeAttenuation
          transparent
          opacity={0.86}
          depthWrite={false}
          fog={false}
          toneMapped={false}
        />
      </points>

      <points geometry={starGeo} frustumCulled={false}>
        <pointsMaterial
          map={spriteTex}
          color="#cfe0ff"
          size={0.55}
          sizeAttenuation
          transparent
          opacity={0.72}
          depthWrite={false}
          fog={false}
          toneMapped={false}
        />
      </points>
    </group>
  )
}
