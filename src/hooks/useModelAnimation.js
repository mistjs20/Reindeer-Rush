import { useEffect } from 'react'
import { useAnimations } from '@react-three/drei'

/**
 * Plays a named animation clip (falling back to the first clip in the GLB)
 * with smooth crossfading, play/pause, and playback speed control.
 */
export function useModelAnimation(animations, rootRef, { actionName, playing = true, timeScale = 1 }) {
  const { actions, names } = useAnimations(animations, rootRef)

  useEffect(() => {
    const targetName = actions[actionName] ? actionName : names[0]
    const activeAction = targetName ? actions[targetName] : null
    if (!activeAction) return undefined

    activeAction.reset().fadeIn(0.15).play()
    return () => {
      activeAction.fadeOut(0.15)
    }
  }, [actions, actionName, names])

  useEffect(() => {
    const targetName = actions[actionName] ? actionName : names[0]
    const activeAction = targetName ? actions[targetName] : null
    if (!activeAction) return
    activeAction.setEffectiveTimeScale(playing ? timeScale : 0)
  }, [actions, actionName, names, playing, timeScale])

  return { actions, names }
}
