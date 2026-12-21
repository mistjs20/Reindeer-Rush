import { useEffect, useMemo, useRef } from 'react'
import { createPortal } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { useModelAnimation } from '../../hooks/useModelAnimation'
import { applyToonMaterials } from '../../utils/toonMaterial'
import { SleighGiftsInstanced } from './SleighGiftsInstanced'

/**
 * Standalone animated Reindeer team + Sleigh + Gifts model (`reindeer-sleigh.glb`).
 * Centered at origin with runners/hooves on `y = 0`, facing `+Z`.
 *
 * - Pass `<GrinchModel />` as `children` to snap him onto `Grinch_Seat_Anchor`.
 * - Pass `dropAnchorRef` to read the animated blind-spot `Gift_Drop_Anchor` world
 *   transform for `<FallingGiftsSystem />`.
 */
export function ReindeerSleighModel({
  actionName = 'Sleigh_Drive',
  playing = true,
  timeScale = 1,
  onDropAnchorReady = null,
  children,
  ...props
}) {
  const groupRef = useRef(null)
  const { scene, animations } = useGLTF(ASSETS.models.reindeerSleigh, DRACO_DECODER_PATH)

  const { clonedScene, sleighMotionRoot, seatAnchor, dropAnchor } = useMemo(() => {
    const clone = cloneSkinned(scene)
    applyToonMaterials(clone)
    return {
      clonedScene: clone,
      sleighMotionRoot: clone.getObjectByName('Sleigh_Motion_Root') || null,
      seatAnchor: clone.getObjectByName('Grinch_Seat_Anchor') || null,
      dropAnchor: clone.getObjectByName('Gift_Drop_Anchor') || null,
    }
  }, [scene])

  useEffect(() => {
    if (!onDropAnchorReady) return undefined
    onDropAnchorReady(dropAnchor)
    return () => {
      onDropAnchorReady(null)
    }
  }, [dropAnchor, onDropAnchorReady])

  useModelAnimation(animations, groupRef, { actionName, playing, timeScale })

  return (
    <group ref={groupRef} {...props}>
      <primitive object={clonedScene} />
      {sleighMotionRoot
        ? createPortal(
            <SleighGiftsInstanced playing={playing} timeScale={timeScale} />,
            sleighMotionRoot,
          )
        : null}
      {children && seatAnchor ? createPortal(children, seatAnchor) : null}
    </group>
  )
}

useGLTF.preload(ASSETS.models.reindeerSleigh, DRACO_DECODER_PATH)
