import { useMemo, useRef } from 'react'
import { useGLTF } from '@react-three/drei'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { useModelAnimation } from '../../hooks/useModelAnimation'
import { applyToonMaterials } from '../../utils/toonMaterial'

/**
 * Standalone animated Santa model (`santa.glb`).
 * Centered at origin with feet on `y = 0`, facing `+Z`.
 */
export function SantaModel({
  actionName = 'Santa_Run',
  playing = true,
  timeScale = 1,
  ...props
}) {
  const groupRef = useRef(null)
  const { scene, animations } = useGLTF(ASSETS.models.santa, DRACO_DECODER_PATH)

  const clonedScene = useMemo(() => {
    const clone = cloneSkinned(scene)
    applyToonMaterials(clone)
    return clone
  }, [scene])

  useModelAnimation(animations, groupRef, { actionName, playing, timeScale })

  return (
    <group ref={groupRef} {...props}>
      <primitive object={clonedScene} />
    </group>
  )
}

useGLTF.preload(ASSETS.models.santa, DRACO_DECODER_PATH)
