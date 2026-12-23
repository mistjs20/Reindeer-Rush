import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { useModelAnimation } from '../../hooks/useModelAnimation'
import { applyToonMaterials } from '../../utils/toonMaterial'

const DEG_TO_RAD = Math.PI / 180

/**
 * Standalone animated Grinch model (`grinch.glb`) with the Paranoid expression
 * permanently baked into the mesh (zero morph target overhead).
 * Centered at origin with feet on `y = 0`, facing `+Z`.
 * When mounted inside `<ReindeerSleighModel>` with `lanePhysicsRef`, layers crisp
 * spring-coupled centrifugal side lean & counter-sway on top of `Grinch_Seat_Anchor`'s
 * Blender lane-change animation so Grinch reacts dynamically even during rapid dodges.
 */
export function GrinchModel({
  actionName = 'Grinch_SleighRide',
  playing = true,
  timeScale = 1,
  lanePhysicsRef = null,
  ...props
}) {
  const groupRef = useRef(null)
  const leanWrapperRef = useRef(null)
  const { scene, animations } = useGLTF(ASSETS.models.grinch, DRACO_DECODER_PATH)

  const clonedScene = useMemo(() => {
    const clone = cloneSkinned(scene)
    applyToonMaterials(clone)
    return clone
  }, [scene])

  useModelAnimation(animations, groupRef, { actionName, playing, timeScale })

  useFrame(() => {
    const leanGrp = leanWrapperRef.current
    if (!leanGrp) return

    const phys = lanePhysicsRef?.current
    if (!phys) {
      if (leanGrp.rotation.z !== 0 || leanGrp.rotation.y !== 0) {
        leanGrp.rotation.set(0, 0, 0)
        leanGrp.position.set(0, 0, 0)
      }
      return
    }

    // In Three.js Y-up facing +Z: rotation.z = -theta tilts top (+Y) toward +X!
    // Positive leanG (centrifugal force toward +X during Up-lane turn) leans Grinch outward toward +X!
    const g = THREE.MathUtils.clamp(phys.leanG, -1.25, 1.25)
    const velNorm = THREE.MathUtils.clamp(phys.velX / 7.0, -1.0, 1.0)
    leanGrp.rotation.z = -g * 10.5 * DEG_TO_RAD
    leanGrp.rotation.y = velNorm * 6.5 * DEG_TO_RAD
    leanGrp.rotation.x = Math.abs(g) * 3.0 * DEG_TO_RAD
    leanGrp.position.x = g * 0.032
  })

  return (
    <group ref={groupRef} {...props}>
      <group ref={leanWrapperRef}>
        <primitive object={clonedScene} />
      </group>
    </group>
  )
}

useGLTF.preload(ASSETS.models.grinch, DRACO_DECODER_PATH)
