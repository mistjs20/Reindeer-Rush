import { useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import { ASSETS, DRACO_DECODER_PATH } from '../../config/assets'
import { applyToonMaterials } from '../../utils/toonMaterial'

/**
 * Modular winter environment loaded from `environment.glb` (`assets/environment.blend`).
 * Ground/road meshes receive toon shadows without self-shadowing; future props/trees
 * placed in `Props_And_Obstacles` automatically cast & receive shadows with `NG_ToonShader`.
 */
export function EnvironmentModel(props) {
  const { scene } = useGLTF(ASSETS.models.environment, DRACO_DECODER_PATH)

  const clonedScene = useMemo(() => {
    const clone = scene.clone(true)
    applyToonMaterials(clone)
    clone.traverse((obj) => {
      if (!obj.isMesh) return
      const isFlatGround =
        obj.name.startsWith('Env_Snow_Ground') || obj.name.startsWith('Env_Snow_Road')
      if (isFlatGround) {
        obj.castShadow = false
        obj.receiveShadow = true
      }
    })
    return clone
  }, [scene])

  return <primitive object={clonedScene} {...props} />
}

useGLTF.preload(ASSETS.models.environment, DRACO_DECODER_PATH)
