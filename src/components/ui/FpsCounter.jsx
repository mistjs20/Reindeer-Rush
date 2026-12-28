import { useEffect, useRef } from 'react'

/**
 * Lightweight zero-re-render FPS overlay in crisp yellow text at the top-right corner,
 * styled with a bold toon ink outline matching the game's cel-shaded UI.
 */
export function FpsCounter({ visible = true }) {
  const labelRef = useRef(null)

  useEffect(() => {
    if (!visible) return undefined
    let rafId = 0
    let frames = 0
    let lastSampleTime = performance.now()

    const tick = (now) => {
      frames += 1
      const elapsed = now - lastSampleTime
      if (elapsed >= 250) {
        const fps = Math.round((frames * 1000) / elapsed)
        if (labelRef.current) {
          labelRef.current.textContent = `${fps} FPS`
        }
        frames = 0
        lastSampleTime = now
      }
      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [visible])

  if (!visible) return null

  return (
    <div ref={labelRef} className="fps-counter-toon" aria-live="off">
      -- FPS
    </div>
  )
}
