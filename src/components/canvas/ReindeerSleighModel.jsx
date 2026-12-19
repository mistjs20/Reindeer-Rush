import { useMemo, useRef } from 'react'
import { createPortal } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { useModelAnimation } from '../../hooks/useModelAnimation'
import { applyToonMaterials } from '../../utils/toonMaterial'

/**
 * Standalone animated Reindeer team + Sleigh + Gifts model (`reindeer-sleigh.glb`).
 * Centered at origin with runners/hooves on `y = 0`, facing `+Z`.
 *
 * Pass `<GrinchModel />` (or any driver) as `children` to automatically mount it onto
 * the sleigh's animated `Grinch_Seat_Anchor` empty node.
 */
export function ReindeerSleighModel({
  actionName = 'Sleigh_Drive',
  playing = true,
  timeScale = 1,
  children,
  ...props
}) {
  const groupRef = useRef(null)
  const { scene, animations } = useGLTF(ASSETS.models.reindeerSleigh, DRACO_DECODER_PATH)

  const { clonedScene, seatAnchor } = useMemo(() => {
    const clone = cloneSkinned(scene)
    applyToonMaterials(clone)
    const anchor = clone.getObjectByName('Grinch_Seat_Anchor') || null
    return { clonedScene: clone, seatAnchor: anchor }
  }, [scene])

  useModelAnimation(animations, groupRef, { actionName, playing, timeScale })

  return (
    <group ref={groupRef} {...props}>
      <primitive object={clonedScene} />
      {children && seatAnchor ? createPortal(children, seatAnchor) : null}
    </group>
  )
}

useGLTF.preload(ASSETS.models.reindeerSleigh, DRACO_DECODER_PATH)
