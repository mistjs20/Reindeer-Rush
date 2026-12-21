import { useMemo, useRef } from 'react'
import { useGLTF } from '@react-three/drei'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { useModelAnimation } from '../../hooks/useModelAnimation'
import { applyToonMaterials } from '../../utils/toonMaterial'

/**
 * Standalone animated Grinch model (`grinch.glb`) with the Paranoid expression
 * permanently baked into the mesh (zero morph target overhead).
 * Centered at origin with feet on `y = 0`, facing `+Z`.
 * Can act independently on the ground or mount inside `<ReindeerSleighModel>`.
 */
export function GrinchModel({
  actionName = 'Grinch_SleighRide',
  playing = true,
  timeScale = 1,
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

  return (
    <group ref={groupRef} {...props}>
      <primitive object={clonedScene} />
    </group>
  )
}

useGLTF.preload(ASSETS.models.grinch, DRACO_DECODER_PATH)
