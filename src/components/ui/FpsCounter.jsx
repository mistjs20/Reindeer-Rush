import { useEffect, useRef } from 'react'

/**
 * Lightweight zero-re-render FPS overlay in crisp yellow text at the top-right corner.
 */
export function FpsCounter() {
  const labelRef = useRef(null)

  useEffect(() => {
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
  }, [])

  return (
    <div ref={labelRef} className="fps-counter" aria-live="off">
      -- FPS
    </div>
  )
}
