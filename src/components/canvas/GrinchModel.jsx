import { useEffect, useMemo, useRef } from 'react'
import { useGLTF } from '@react-three/drei'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { useModelAnimation } from '../../hooks/useModelAnimation'
import { applyToonMaterials } from '../../utils/toonMaterial'

/**
 * Standalone animated Grinch model (`grinch.glb`).
 * Centered at origin with feet on `y = 0`, facing `+Z`.
 * Supports morph targets (`Paranoid`, `Paranoid_OpenMouth`) via `paranoid` (0..1)
 * and can either act independently on the ground or mount inside `<ReindeerSleighModel>`.
 */
export function GrinchModel({
  actionName = 'Grinch_SleighRide',
  playing = true,
  timeScale = 1,
  paranoid = 1,
  ...props
}) {
  const groupRef = useRef(null)
  const { scene, animations } = useGLTF(ASSETS.models.grinch, DRACO_DECODER_PATH)

  const clonedScene = useMemo(() => {
    const clone = cloneSkinned(scene)
    applyToonMaterials(clone)
    return clone
  }, [scene])

  useModelAnimation(animations, groupRef, { actionName, playing, timeScale })

  useEffect(() => {
    clonedScene.traverse((obj) => {
      if (!obj.isMesh) return
      if (obj.name.startsWith('Grinch_OpenMouth')) {
        obj.visible = paranoid > 0.1
      }
      if (!obj.morphTargetDictionary || !obj.morphTargetInfluences) return
      for (const [key, idx] of Object.entries(obj.morphTargetDictionary)) {
        if (key === 'Paranoid' || key === 'Paranoid_OpenMouth') {
          obj.morphTargetInfluences[idx] = paranoid
        }
      }
    })
  }, [clonedScene, paranoid])

  return (
    <group ref={groupRef} {...props}>
      <primitive object={clonedScene} />
    </group>
  )
}

useGLTF.preload(ASSETS.models.grinch, DRACO_DECODER_PATH)
