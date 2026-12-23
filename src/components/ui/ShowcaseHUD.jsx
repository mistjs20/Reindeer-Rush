import { useState } from 'react'

const MODES = [
  { id: 'chase', label: 'Chase (Mounted)' },
  { id: 'separated', label: 'All 3 Separate' },
  { id: 'santa', label: 'Santa' },
  { id: 'grinch', label: 'Grinch' },
  { id: 'sleigh', label: 'Reindeer + Cart' },
]

export function ShowcaseHUD({
  mode,
  onModeChange,
  playing,
  onTogglePlaying,
  timeScale,
  onTimeScaleChange,
  cartSpeed,
  onCartSpeedChange,
  fallingGifts,
  onToggleFallingGifts,
  showBuildings,
  onToggleBuildings,
  showTrafficLights,
  onToggleTrafficLights,
}) {
  const [minimized, setMinimized] = useState(false)

  if (minimized) {
    return (
      <button
        type="button"
        className="hud-bubble"
        onClick={() => setMinimized(false)}
        aria-label="Show Controls Overlay"
        title="Show Controls"
      >
        <span className="hud-bubble-dot" aria-hidden="true" />
        <span>UI</span>
      </button>
    )
  }

  return (
    <aside className="hud" aria-label="Model Preview Controls">
      <div className="hud-header">
        <div>
          <h1 className="hud-title">Reindeer Rush</h1>
          <p className="hud-subtitle">Draco GLB + Custom Toon Shader Preview</p>
        </div>
        <div className="hud-header-actions">
          <button type="button" className="hud-btn hud-btn-primary" onClick={onTogglePlaying}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => setMinimized(true)}
            aria-label="Minimize Controls Overlay"
            title="Hide UI"
          >
            Hide
          </button>
        </div>
      </div>

      <div className="hud-modes" role="group" aria-label="Scene View">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`hud-btn ${mode === m.id ? 'hud-btn-active' : ''}`}
            onClick={() => onModeChange(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="hud-controls">
        <label className="hud-slider">
          <span>Anim: {timeScale.toFixed(1)}x</span>
          <input
            type="range"
            min="0.2"
            max="2.0"
            step="0.1"
            value={timeScale}
            onChange={(e) => onTimeScaleChange(Number(e.target.value))}
          />
        </label>

        <label className="hud-slider">
          <span>Cart Speed: {cartSpeed.toFixed(1)} m/s</span>
          <input
            type="range"
            min="1.0"
            max="14.0"
            step="0.5"
            value={cartSpeed}
            onChange={(e) => onCartSpeedChange(Number(e.target.value))}
          />
        </label>
      </div>

      <div className="hud-toggles" role="group" aria-label="Scene Visibility">
        <button
          type="button"
          className={`hud-btn ${fallingGifts ? 'hud-btn-active' : ''}`}
          onClick={onToggleFallingGifts}
        >
          Falling Gifts: {fallingGifts ? 'ON' : 'OFF'}
        </button>
        <button
          type="button"
          className={`hud-btn ${showBuildings ? 'hud-btn-active' : ''}`}
          onClick={onToggleBuildings}
        >
          Buildings: {showBuildings ? 'ON' : 'OFF'}
        </button>
        <button
          type="button"
          className={`hud-btn ${showTrafficLights ? 'hud-btn-active' : ''}`}
          onClick={onToggleTrafficLights}
        >
          Traffic Lights: {showTrafficLights ? 'ON' : 'OFF'}
        </button>
      </div>
    </aside>
  )
}
