import { useState } from 'react'
import { BIOMES } from '../../config/environments/biomes'

const MODES = [
  { id: 'chase', label: 'Chase (Mounted)' },
  { id: 'separated', label: 'All 3 Separate' },
  { id: 'santa', label: 'Santa' },
  { id: 'grinch', label: 'Grinch' },
  { id: 'sleigh', label: 'Reindeer + Cart' },
]

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v))
}

function StepSlider({ label, value, displayValue, min, max, step, buttonStep, onChange }) {
  const bStep = buttonStep ?? step
  return (
    <div className="cam-row">
      <span className="cam-label">{label}</span>
      <button
        type="button"
        className="cam-step-btn"
        onClick={() => onChange(Number(clamp(value - bStep, min, max).toFixed(2)))}
        aria-label={`Decrease ${label}`}
      >
        -
      </button>
      <input
        type="range"
        className="cam-range"
        min={min}
        max={max}
        step={step}
        value={clamp(value, min, max)}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <button
        type="button"
        className="cam-step-btn"
        onClick={() => onChange(Number(clamp(value + bStep, min, max).toFixed(2)))}
        aria-label={`Increase ${label}`}
      >
        +
      </button>
      <span className="cam-val">{displayValue}</span>
    </div>
  )
}

export function ShowcaseHUD({
  mode,
  onModeChange,
  playing,
  onTogglePlaying,
  timeScale,
  onTimeScaleChange,
  cartSpeed,
  onCartSpeedChange,
  santaDistance = 5.5,
  cartZ = 0.6,
  onSantaDistanceChange,
  fallingGifts,
  onToggleFallingGifts,
  obstaclesEnabled = true,
  onToggleObstacles,
  showBuildings,
  onToggleBuildings,
  showTrafficLights,
  onToggleTrafficLights,
  bloomEnabled = true,
  onToggleBloom,
  activeBiome = 'city',
  autoCycleBiomes = true,
  onToggleAutoCycleBiomes,
  onSelectBiome,
  onStreamNextBiome,
  onStreamClosedTrain,
  santaLaneIndex = 0,
  cartLaneIndex = 0,
  santaJumpCount = 0,
  trainWarning = false,
  santaStats = null,
  onMoveSantaLaneUp,
  onMoveSantaLaneDown,
  onSantaJump,
  cameraState,
  laneCameraEnabled = true,
  onToggleLaneCamera,
  onCameraChange,
  onCameraReset,
  lightState,
  onLightChange,
  onLightReset,
}) {
  const [minimized, setMinimized] = useState(false)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [lightOpen, setLightOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [distCopied, setDistCopied] = useState(false)
  const [lightCopied, setLightCopied] = useState(false)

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

  const camSummary = cameraState
    ? `pos: [${cameraState.position.map((v) => v.toFixed(2)).join(', ')}] | target: [${cameraState.target.map((v) => v.toFixed(2)).join(', ')}] | fov: ${cameraState.fov}`
    : ''

  const santaZ = Number((cartZ - santaDistance).toFixed(2))
  const distSummary = `santaDistance: ${santaDistance.toFixed(2)} | cartZ: ${cartZ.toFixed(2)} | santaZ: ${santaZ.toFixed(2)}`

  const lightSummary = lightState
    ? `lightPos: [${lightState.pos.map((v) => v.toFixed(2)).join(', ')}] | intensity: ${lightState.intensity.toFixed(2)} | sunShadow: ${lightState.sunShadow} | antlerShadow: ${lightState.antlerShadow}`
    : ''

  const handleCopyCamera = () => {
    if (!camSummary) return
    navigator.clipboard?.writeText(camSummary).catch(() => {})
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  const handleCopyDistance = () => {
    navigator.clipboard?.writeText(distSummary).catch(() => {})
    setDistCopied(true)
    window.setTimeout(() => setDistCopied(false), 1400)
  }

  const handleCopyLight = () => {
    if (!lightSummary) return
    navigator.clipboard?.writeText(lightSummary).catch(() => {})
    setLightCopied(true)
    window.setTimeout(() => setLightCopied(false), 1400)
  }

  const updateTargetAxis = (axisIdx, val) => {
    if (!cameraState || !onCameraChange) return
    const nextTarget = [...cameraState.target]
    nextTarget[axisIdx] = val
    onCameraChange({ target: nextTarget })
  }

  const updateLightAxis = (axisIdx, val) => {
    if (!lightState || !onLightChange) return
    const nextPos = [...lightState.pos]
    nextPos[axisIdx] = val
    onLightChange({ pos: nextPos })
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

      {onSantaDistanceChange && (
        <div className="hud-dist-row">
          <label className="hud-slider hud-slider-grow">
            <span>Santa–Cart: {santaDistance.toFixed(2)}m</span>
            <input
              type="range"
              min="1.8"
              max="10.0"
              step="0.05"
              value={santaDistance}
              onChange={(e) => onSantaDistanceChange(Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            className="hud-btn hud-btn-xs"
            onClick={handleCopyDistance}
            title={distSummary}
          >
            {distCopied ? 'Copied!' : 'Copy'}
          </button>
        </div>
      )}

      <div className="hud-toggles" role="group" aria-label="Scene Visibility">
        <button
          type="button"
          className={`hud-btn ${fallingGifts ? 'hud-btn-active' : ''}`}
          onClick={onToggleFallingGifts}
        >
          Falling Gifts: {fallingGifts ? 'ON' : 'OFF'}
        </button>
        {onToggleObstacles && (
          <button
            type="button"
            className={`hud-btn ${obstaclesEnabled ? 'hud-btn-active' : ''}`}
            onClick={onToggleObstacles}
          >
            Traffic: {obstaclesEnabled ? 'ON' : 'OFF'}
          </button>
        )}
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
        {onToggleBloom && (
          <button
            type="button"
            className={`hud-btn ${bloomEnabled ? 'hud-btn-active' : ''}`}
            onClick={onToggleBloom}
          >
            Bloom: {bloomEnabled ? 'ON' : 'OFF'}
          </button>
        )}
        <button
          type="button"
          className={`hud-btn ${cameraOpen ? 'hud-btn-primary' : ''}`}
          onClick={() => setCameraOpen((v) => !v)}
        >
          Camera {cameraOpen ? '▾' : '▸'}
        </button>
        {lightState && onLightChange && (
          <button
            type="button"
            className={`hud-btn ${lightOpen ? 'hud-btn-primary' : ''}`}
            onClick={() => setLightOpen((v) => !v)}
          >
            Light {lightOpen ? '▾' : '▸'}
          </button>
        )}
      </div>

      {onSelectBiome && (
        <div className="hud-lane-row" role="group" aria-label="Environment Biomes">
          <div className="hud-modes">
            {BIOMES.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`hud-btn hud-btn-xs ${activeBiome === b.id ? 'hud-btn-active' : ''}`}
                onClick={() => onSelectBiome(b.id)}
                title={`Preview ${b.label} environment`}
              >
                {b.label}
              </button>
            ))}
          </div>
          <div className="hud-header-actions">
            {onToggleAutoCycleBiomes && (
              <button
                type="button"
                className={`hud-btn hud-btn-xs ${autoCycleBiomes ? 'hud-btn-primary' : ''}`}
                onClick={onToggleAutoCycleBiomes}
                title="Automatically transition to a random biome every 2–3 road tiles"
              >
                Auto: {autoCycleBiomes ? 'ON' : 'OFF'}
              </button>
            )}
            {onStreamNextBiome && (
              <button
                type="button"
                className="hud-btn hud-btn-xs"
                onClick={onStreamNextBiome}
                title="Stream a random next biome seamlessly right ahead on the road"
              >
                Next →
              </button>
            )}
            {onStreamClosedTrain && (
              <button
                type="button"
                className={`hud-btn hud-btn-xs ${trainWarning || activeBiome === 'crossing' ? 'hud-btn-active' : ''}`}
                onClick={onStreamClosedTrain}
                title="Stream a spacious 28m CLOSED railway crossing clearing & passing steam train before the next biome"
              >
                {activeBiome === 'crossing' ? 'Crossing' : 'Train →'}
              </button>
            )}
          </div>
        </div>
      )}

      {(mode === 'chase' || mode === 'santa') && onMoveSantaLaneUp && onMoveSantaLaneDown && (
        <div className="hud-lane-row" role="group" aria-label="Santa Lane">
          <div className="hud-lane-info">
            <span className="hud-lane-label">
              Santa: <strong>{santaLaneIndex === -1 ? 'Top' : santaLaneIndex === 1 ? 'Bottom' : 'Center'}</strong>
            </span>
            {mode === 'chase' && (
              <span className="hud-lane-sub">
                Cart (Auto): {cartLaneIndex === -1 ? 'Top' : cartLaneIndex === 1 ? 'Bottom' : 'Center'}
              </span>
            )}
            {mode === 'chase' && trainWarning && (
              <span className="hud-train-alert" role="status">
                Train! Space ×2
              </span>
            )}
            {mode === 'chase' && santaStats && (
              <span className={`hud-lane-stats ${santaStats.hitFlash ? 'hud-hit-flash' : ''}`}>
                {santaStats.hitFlash ? 'HIT!' : `Dodged: ${santaStats.dodged} · Hits: ${santaStats.hits}`}
              </span>
            )}
          </div>
          <div className="hud-header-actions">
            {onSantaJump && (
              <button
                type="button"
                className={`hud-btn hud-btn-xs ${santaJumpCount > 0 ? 'hud-btn-primary' : ''}`}
                disabled={santaJumpCount >= 2}
                onClick={onSantaJump}
                title="Jump (Space) — Press Space again in mid-air to Double Jump over the steam train!"
              >
                {santaJumpCount === 1 ? '2× Jump!' : santaJumpCount >= 2 ? 'Airborne' : 'Jump'}
              </button>
            )}
            <button
              type="button"
              className="hud-btn hud-btn-xs"
              disabled={santaLaneIndex <= -1}
              onClick={onMoveSantaLaneUp}
              title="Move Santa to Upper Lane (ArrowUp)"
            >
              ↑ Up
            </button>
            <button
              type="button"
              className="hud-btn hud-btn-xs"
              disabled={santaLaneIndex >= 1}
              onClick={onMoveSantaLaneDown}
              title="Move Santa to Lower Lane (ArrowDown)"
            >
              ↓ Down
            </button>
          </div>
        </div>
      )}

      {cameraOpen && cameraState && onCameraChange && (
        <section className="cam-panel" aria-label="Camera Adjust">
          <div className="cam-panel-header">
            <span className="cam-panel-title">Camera Adjust</span>
            <div className="hud-header-actions">
              {onToggleLaneCamera && (
                <button
                  type="button"
                  className={`hud-btn hud-btn-xs ${laneCameraEnabled ? 'hud-btn-active' : ''}`}
                  onClick={onToggleLaneCamera}
                  title="Automatically ease camera zoom & rotation when the cart shifts lanes"
                >
                  Lane Cam: {laneCameraEnabled ? 'ON' : 'OFF'}
                </button>
              )}
              <button type="button" className="hud-btn hud-btn-xs" onClick={handleCopyCamera}>
                {copied ? 'Copied!' : 'Copy'}
              </button>
              <button type="button" className="hud-btn hud-btn-xs" onClick={onCameraReset}>
                Reset
              </button>
            </div>
          </div>

          <StepSlider
            label="Zoom"
            value={cameraState.distance}
            displayValue={`${cameraState.distance.toFixed(1)}m`}
            min={3.0}
            max={30.0}
            step={0.2}
            buttonStep={0.5}
            onChange={(distance) => onCameraChange({ distance })}
          />
          <StepSlider
            label="Rotate"
            value={cameraState.yaw}
            displayValue={`${cameraState.yaw.toFixed(0)}°`}
            min={-180}
            max={180}
            step={1}
            buttonStep={5}
            onChange={(yaw) => onCameraChange({ yaw })}
          />
          <StepSlider
            label="Tilt"
            value={cameraState.pitch}
            displayValue={`${cameraState.pitch.toFixed(0)}°`}
            min={3}
            max={78}
            step={1}
            buttonStep={2}
            onChange={(pitch) => onCameraChange({ pitch })}
          />
          <StepSlider
            label="FOV"
            value={cameraState.fov}
            displayValue={`${cameraState.fov}°`}
            min={20}
            max={70}
            step={1}
            buttonStep={2}
            onChange={(fov) => onCameraChange({ fov })}
          />
          <StepSlider
            label="Pan X"
            value={cameraState.target[0]}
            displayValue={cameraState.target[0].toFixed(1)}
            min={-6.0}
            max={6.0}
            step={0.1}
            buttonStep={0.25}
            onChange={(v) => updateTargetAxis(0, v)}
          />
          <StepSlider
            label="Pan Y"
            value={cameraState.target[1]}
            displayValue={cameraState.target[1].toFixed(1)}
            min={0.0}
            max={5.0}
            step={0.1}
            buttonStep={0.25}
            onChange={(v) => updateTargetAxis(1, v)}
          />
          <StepSlider
            label="Pan Z"
            value={cameraState.target[2]}
            displayValue={cameraState.target[2].toFixed(1)}
            min={-6.0}
            max={6.0}
            step={0.1}
            buttonStep={0.25}
            onChange={(v) => updateTargetAxis(2, v)}
          />

          <code className="cam-readout" title="Share this line to lock the default camera">
            {camSummary}
          </code>
        </section>
      )}

      {lightOpen && lightState && onLightChange && (
        <section className="cam-panel" aria-label="Light Adjust">
          <div className="cam-panel-header">
            <span className="cam-panel-title">Light Adjust</span>
            <div className="hud-header-actions">
              <button
                type="button"
                className={`hud-btn hud-btn-xs ${lightState.sunShadow ? 'hud-btn-active' : ''}`}
                onClick={() => onLightChange({ sunShadow: !lightState.sunShadow })}
                title="Toggle directional cast shadows across the road and scene"
              >
                Sun Shadow: {lightState.sunShadow ? 'ON' : 'OFF'}
              </button>
              {lightState.sunShadow && (
                <button
                  type="button"
                  className={`hud-btn hud-btn-xs ${lightState.antlerShadow ? 'hud-btn-active' : ''}`}
                  onClick={() => onLightChange({ antlerShadow: !lightState.antlerShadow })}
                  title="Toggle whether reindeer antlers cast shadows onto the reindeer body"
                >
                  Antlers: {lightState.antlerShadow ? 'ON' : 'OFF'}
                </button>
              )}
              <button type="button" className="hud-btn hud-btn-xs" onClick={handleCopyLight}>
                {lightCopied ? 'Copied!' : 'Copy'}
              </button>
              <button type="button" className="hud-btn hud-btn-xs" onClick={onLightReset}>
                Reset
              </button>
            </div>
          </div>

          <StepSlider
            label="Light X"
            value={lightState.pos[0]}
            displayValue={lightState.pos[0].toFixed(2)}
            min={-20.0}
            max={20.0}
            step={0.25}
            buttonStep={0.5}
            onChange={(v) => updateLightAxis(0, v)}
          />
          <StepSlider
            label="Light Y"
            value={lightState.pos[1]}
            displayValue={lightState.pos[1].toFixed(2)}
            min={1.0}
            max={25.0}
            step={0.25}
            buttonStep={0.5}
            onChange={(v) => updateLightAxis(1, v)}
          />
          <StepSlider
            label="Light Z"
            value={lightState.pos[2]}
            displayValue={lightState.pos[2].toFixed(2)}
            min={-20.0}
            max={20.0}
            step={0.25}
            buttonStep={0.5}
            onChange={(v) => updateLightAxis(2, v)}
          />
          <StepSlider
            label="Power"
            value={lightState.intensity}
            displayValue={lightState.intensity.toFixed(2)}
            min={0.4}
            max={2.2}
            step={0.02}
            buttonStep={0.05}
            onChange={(intensity) => onLightChange({ intensity })}
          />

          <code className="cam-readout" title="Share this line to lock the default light">
            {lightSummary}
          </code>
        </section>
      )}
    </aside>
  )
}
