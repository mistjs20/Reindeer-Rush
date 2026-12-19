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
  grinchParanoid,
  onToggleGrinchParanoid,
}) {
  return (
    <aside className="hud" aria-label="Model Preview Controls">
      <div className="hud-header">
        <div>
          <h1 className="hud-title">Reindeer Rush</h1>
          <p className="hud-subtitle">Draco GLB + Custom Toon Shader Preview</p>
        </div>
        <button type="button" className="hud-btn hud-btn-primary" onClick={onTogglePlaying}>
          {playing ? 'Pause' : 'Play'}
        </button>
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
          <span>Speed: {timeScale.toFixed(1)}x</span>
          <input
            type="range"
            min="0.2"
            max="2.0"
            step="0.1"
            value={timeScale}
            onChange={(e) => onTimeScaleChange(Number(e.target.value))}
          />
        </label>

        <button
          type="button"
          className={`hud-btn ${grinchParanoid > 0.5 ? 'hud-btn-active' : ''}`}
          onClick={onToggleGrinchParanoid}
        >
          Grinch Face: {grinchParanoid > 0.5 ? 'Paranoid' : 'Neutral'}
        </button>
      </div>
    </aside>
  )
}
