import { useState } from 'react'
import {
  ATMOSPHERE_PRESETS,
  DIFFICULTY_PRESETS,
  GRAPHICS_PRESETS,
  STARTING_BIOME_OPTIONS,
} from '../../store/gameStore'
import { soundEngine } from '../../utils/soundEngine'

function ToonSwitch({ checked, onToggle, ariaLabel }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      className={`toon-switch ${checked ? 'toon-switch-on' : ''}`}
      onClick={() => {
        soundEngine.playToggle(!checked)
        onToggle(!checked)
      }}
    >
      <span className="toon-switch-knob" />
    </button>
  )
}

const DPR_OPTIONS = [
  { val: 0.8, label: '0.8×' },
  { val: 1.0, label: '1.0×' },
  { val: 1.5, label: '1.5×' },
  { val: 2.0, label: '2.0×' },
]

const SNOW_OPTIONS = [
  { id: 'off', label: 'Off' },
  { id: 'light', label: 'Light' },
  { id: 'normal', label: 'Normal' },
  { id: 'blizzard', label: 'Blizzard' },
]

export function OptionsModal({
  settings,
  onUpdateSettings,
  onApplyGraphicsPreset,
  onResetSettings,
  onOpenDevStudio = null,
  onClose,
}) {
  const [tab, setTab] = useState('graphics')

  const selectTab = (next) => {
    soundEngine.playClick()
    setTab(next)
  }

  return (
    <div
      className="toon-overlay-screen toon-overlay-dim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="options-modal-title"
    >
      <div className="toon-modal toon-modal-wide">
        <div className="toon-candy-bar" aria-hidden="true" />
        <div className="toon-modal-header">
          <div className="toon-modal-title-group">
            <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
              <circle cx="16" cy="16" r="12" fill="#f5b92c" stroke="#0b1120" strokeWidth="3" />
              <circle cx="16" cy="16" r="5" fill="#fff9ee" stroke="#0b1120" strokeWidth="2.8" />
            </svg>
            <div>
              <h2 id="options-modal-title" className="toon-modal-title">
                OPTIONS
              </h2>
              <p className="toon-modal-subtitle">Graphics, Gameplay &amp; Festive Audio</p>
            </div>
          </div>

          <button
            type="button"
            className="toon-close-btn"
            onClick={() => {
              soundEngine.playClick()
              onClose()
            }}
            aria-label="Close Options"
          >
            ✕
          </button>
        </div>

        <div className="toon-tabs" role="tablist" aria-label="Settings Categories">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'graphics'}
            className={`toon-tab ${tab === 'graphics' ? 'toon-tab-active' : ''}`}
            onClick={() => selectTab('graphics')}
          >
            <span>Graphics</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'gameplay'}
            className={`toon-tab ${tab === 'gameplay' ? 'toon-tab-active' : ''}`}
            onClick={() => selectTab('gameplay')}
          >
            <span>Gameplay</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'audio'}
            className={`toon-tab ${tab === 'audio' ? 'toon-tab-active' : ''}`}
            onClick={() => selectTab('audio')}
          >
            <span>Audio</span>
          </button>
        </div>

        <div className="toon-modal-body">
          {tab === 'graphics' && (
            <div className="opt-section">
              <div className="opt-row opt-row-stack">
                <div className="opt-row-meta">
                  <span className="opt-label">
                    Quality Preset{' '}
                    {settings.graphicsPreset === 'custom' && (
                      <span style={{ color: '#e2283a', fontSize: '0.8rem' }}>(Custom)</span>
                    )}
                  </span>
                  <span className="opt-desc">
                    Balances sharpness, HDR glow, snowfall &amp; frame rate
                  </span>
                </div>
                <div className="toon-seg-group">
                  {Object.values(GRAPHICS_PRESETS).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`toon-seg-btn ${settings.graphicsPreset === p.id ? 'toon-seg-btn-active' : ''}`}
                      onClick={() => {
                        soundEngine.playClick()
                        onApplyGraphicsPreset(p.id)
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="opt-row opt-row-stack">
                <div className="opt-row-meta">
                  <span className="opt-label">Resolution Scale (Pixel Ratio)</span>
                  <span className="opt-desc">Lower for extra FPS on 4K displays, higher for razor outlines</span>
                </div>
                <div className="toon-seg-group">
                  {DPR_OPTIONS.map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      className={`toon-seg-btn toon-seg-btn-gold ${Math.abs(settings.dpr - opt.val) < 0.05 ? 'toon-seg-btn-active' : ''}`}
                      onClick={() => {
                        soundEngine.playClick()
                        onUpdateSettings({ dpr: opt.val })
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="opt-row opt-row-stack">
                <div className="opt-row-meta">
                  <span className="opt-label">Night Atmosphere Theme</span>
                  <span className="opt-desc">Shifts moonlight, sky depth &amp; glowing shop window contrast</span>
                </div>
                <div className="toon-seg-group">
                  {Object.values(ATMOSPHERE_PRESETS).map((atm) => (
                    <button
                      key={atm.id}
                      type="button"
                      className={`toon-seg-btn toon-seg-btn-green ${settings.atmosphere === atm.id ? 'toon-seg-btn-active' : ''}`}
                      onClick={() => {
                        soundEngine.playClick()
                        onUpdateSettings({ atmosphere: atm.id })
                      }}
                    >
                      {atm.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="opt-row opt-row-stack">
                <div className="opt-row-meta">
                  <span className="opt-label">World Brightness</span>
                  <span className="opt-desc">Dim streets to make glowing train windows &amp; lanterns pop</span>
                </div>
                <div className="toon-range-wrap">
                  <input
                    type="range"
                    className="toon-range"
                    min="0.35"
                    max="1.25"
                    step="0.05"
                    value={settings.worldBrightness}
                    onChange={(e) => onUpdateSettings({ worldBrightness: Number(e.target.value) })}
                    aria-label="World Brightness"
                  />
                  <span className="toon-range-val">{Math.round(settings.worldBrightness * 100)}%</span>
                </div>
              </div>

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Low-End / Battery Saver Mode</span>
                  <span className="opt-desc">
                    Cuts transparent overdraw, fog distance, particles &amp; caps pixel ratio for older phones
                  </span>
                </div>
                <ToonSwitch
                  checked={Boolean(settings.lowEndMode)}
                  onToggle={(val) =>
                    onUpdateSettings(
                      val
                        ? { lowEndMode: true, bloomEnabled: false, sunShadow: false, dpr: Math.min(settings.dpr, 0.85) }
                        : { lowEndMode: false },
                    )
                  }
                  ariaLabel="Toggle Low-End Battery Saver Mode"
                />
              </div>

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">HDR Bloom &amp; Light Glow</span>
                  <span className="opt-desc">Soft festive glow around street lamps, windows &amp; headlights</span>
                </div>
                <ToonSwitch
                  checked={settings.bloomEnabled}
                  onToggle={(val) => onUpdateSettings({ bloomEnabled: val })}
                  ariaLabel="Toggle HDR Bloom"
                />
              </div>

              {settings.bloomEnabled && (
                <div className="opt-row opt-row-stack">
                  <div className="opt-row-meta">
                    <span className="opt-label">Bloom Glow Intensity</span>
                  </div>
                  <div className="toon-range-wrap">
                    <input
                      type="range"
                      className="toon-range"
                      min="0.2"
                      max="1.35"
                      step="0.05"
                      value={settings.bloomIntensity}
                      onChange={(e) => onUpdateSettings({ bloomIntensity: Number(e.target.value) })}
                      aria-label="Bloom Intensity"
                    />
                    <span className="toon-range-val">{Math.round(settings.bloomIntensity * 100)}%</span>
                  </div>
                </div>
              )}

              <div className="opt-row opt-row-stack">
                <div className="opt-row-meta">
                  <span className="opt-label">Snowfall Density</span>
                  <span className="opt-desc">GPU winter snowflake particle count</span>
                </div>
                <div className="toon-seg-group">
                  {SNOW_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`toon-seg-btn ${settings.snowDensity === opt.id ? 'toon-seg-btn-active' : ''}`}
                      onClick={() => {
                        soundEngine.playClick()
                        onUpdateSettings({ snowDensity: opt.id })
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Dynamic Cast Shadows</span>
                  <span className="opt-desc">Enable directional 9-tap cel shadow maps (heavier on GPU)</span>
                </div>
                <ToonSwitch
                  checked={settings.sunShadow}
                  onToggle={(val) => onUpdateSettings({ sunShadow: val })}
                  ariaLabel="Toggle Dynamic Cast Shadows"
                />
              </div>

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Buildings &amp; Street Scenery</span>
                  <span className="opt-desc">Show shops, torii gates, snowmen &amp; streetlights alongside road</span>
                </div>
                <ToonSwitch
                  checked={settings.showBuildings}
                  onToggle={(val) =>
                    onUpdateSettings({ showBuildings: val, showTrafficLights: val })
                  }
                  ariaLabel="Toggle Buildings and Scenery"
                />
              </div>

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Show FPS Counter</span>
                  <span className="opt-desc">Live yellow frame-rate readout at top-right</span>
                </div>
                <ToonSwitch
                  checked={settings.showFps}
                  onToggle={(val) => onUpdateSettings({ showFps: val })}
                  ariaLabel="Toggle FPS Counter"
                />
              </div>
            </div>
          )}

          {tab === 'gameplay' && (
            <div className="opt-section">
              <div className="opt-row opt-row-stack">
                <div className="opt-row-meta">
                  <span className="opt-label">Chase Pace (Difficulty)</span>
                  <span className="opt-desc">
                    {(DIFFICULTY_PRESETS[settings.difficulty] || DIFFICULTY_PRESETS.classic).tagline}
                  </span>
                </div>
                <div className="toon-seg-group">
                  {Object.values(DIFFICULTY_PRESETS).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      className={`toon-seg-btn ${settings.difficulty === d.id ? 'toon-seg-btn-active' : ''}`}
                      onClick={() => {
                        soundEngine.playClick()
                        onUpdateSettings({ difficulty: d.id })
                      }}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="opt-row opt-row-stack">
                <div className="opt-row-meta">
                  <span className="opt-label">Starting Winter World</span>
                  <span className="opt-desc">Choose which neighborhood begins each run</span>
                </div>
                <div className="toon-seg-group">
                  {STARTING_BIOME_OPTIONS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      className={`toon-seg-btn toon-seg-btn-green ${settings.startingBiome === b.id ? 'toon-seg-btn-active' : ''}`}
                      onClick={() => {
                        soundEngine.playClick()
                        onUpdateSettings({ startingBiome: b.id })
                      }}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Endless Biome Transitions</span>
                  <span className="opt-desc">
                    Stream random worlds, railway crossings &amp; winter canals as you run
                  </span>
                </div>
                <ToonSwitch
                  checked={settings.autoCycleBiomes}
                  onToggle={(val) => onUpdateSettings({ autoCycleBiomes: val })}
                  ariaLabel="Toggle Endless Biome Transitions"
                />
              </div>

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Dynamic Lane Camera</span>
                  <span className="opt-desc">Smoothly ease camera zoom &amp; angle when weaving lanes</span>
                </div>
                <ToonSwitch
                  checked={settings.laneCameraEnabled}
                  onToggle={(val) => onUpdateSettings({ laneCameraEnabled: val })}
                  ariaLabel="Toggle Dynamic Lane Camera"
                />
              </div>

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Incoming Lane Alerts</span>
                  <span className="opt-desc">Show red TOP / MID / BOT arrows before oncoming vehicles arrive</span>
                </div>
                <ToonSwitch
                  checked={settings.showLaneAlerts}
                  onToggle={(val) => onUpdateSettings({ showLaneAlerts: val })}
                  ariaLabel="Toggle Incoming Lane Alerts"
                />
              </div>

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">On-Screen Control Bar</span>
                  <span className="opt-desc">Compact bottom keycap reminder while playing</span>
                </div>
                <ToonSwitch
                  checked={settings.showControlHints}
                  onToggle={(val) => onUpdateSettings({ showControlHints: val })}
                  ariaLabel="Toggle On-Screen Control Bar"
                />
              </div>

              {onOpenDevStudio && (
                <div className="opt-row">
                  <div className="opt-row-meta">
                    <span className="opt-label">3D Model &amp; Lighting Studio</span>
                    <span className="opt-desc">
                      Open sandbox inspector (individual characters, orbit camera, custom lighting)
                    </span>
                  </div>
                  <button
                    type="button"
                    className="toon-btn toon-btn-sm toon-btn-navy"
                    onClick={() => {
                      soundEngine.playClick()
                      onOpenDevStudio()
                    }}
                  >
                    Open Studio
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'audio' && (
            <div className="opt-section">
              <div className="opt-row opt-row-stack">
                <div className="opt-row-meta">
                  <span className="opt-label">Master Volume</span>
                  <span className="opt-desc">
                    Overall loudness across music, biome ambience &amp; gameplay SFX
                  </span>
                </div>
                <div className="toon-range-wrap">
                  <input
                    type="range"
                    className="toon-range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={settings.masterVolume}
                    onChange={(e) => {
                      const v = Number(e.target.value)
                      soundEngine.configure({ masterVolume: v })
                      onUpdateSettings({ masterVolume: v })
                    }}
                    aria-label="Master Volume"
                  />
                  <span className="toon-range-val">{Math.round(settings.masterVolume * 100)}%</span>
                </div>
              </div>

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Christmas Background Music</span>
                  <span className="opt-desc">
                    Cozy snow-globe menu theme &amp; upbeat sleigh-chase holiday soundtrack
                  </span>
                </div>
                <ToonSwitch
                  checked={settings.musicEnabled}
                  onToggle={(val) => onUpdateSettings({ musicEnabled: val })}
                  ariaLabel="Toggle Christmas Background Music"
                />
              </div>

              {settings.musicEnabled && (
                <div className="opt-row opt-row-stack">
                  <div className="opt-row-meta">
                    <span className="opt-label">Music Volume</span>
                  </div>
                  <div className="toon-range-wrap">
                    <input
                      type="range"
                      className="toon-range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={settings.musicVolume}
                      onChange={(e) => {
                        const v = Number(e.target.value)
                        soundEngine.configure({ musicVolume: v })
                        onUpdateSettings({ musicVolume: v })
                      }}
                      aria-label="Music Volume"
                    />
                    <span className="toon-range-val">{Math.round(settings.musicVolume * 100)}%</span>
                  </div>
                </div>
              )}

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Action &amp; Character SFX</span>
                  <span className="opt-desc">
                    Jumps, double-jumps, snow footsteps, gift chimes, sleigh bells &amp; crashes
                  </span>
                </div>
                <ToonSwitch
                  checked={settings.sfxEnabled}
                  onToggle={(val) => onUpdateSettings({ sfxEnabled: val })}
                  ariaLabel="Toggle Action Sound Effects"
                />
              </div>

              {settings.sfxEnabled && (
                <div className="opt-row opt-row-stack">
                  <div className="opt-row-meta">
                    <span className="opt-label">SFX Volume</span>
                  </div>
                  <div className="toon-range-wrap">
                    <input
                      type="range"
                      className="toon-range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={settings.sfxVolume}
                      onChange={(e) => {
                        const v = Number(e.target.value)
                        soundEngine.configure({ sfxVolume: v })
                        onUpdateSettings({ sfxVolume: v })
                      }}
                      aria-label="SFX Volume"
                    />
                    <span className="toon-range-val">{Math.round(settings.sfxVolume * 100)}%</span>
                  </div>
                </div>
              )}

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">World Ambience &amp; Trains</span>
                  <span className="opt-desc">
                    Winter wind, bamboo forest birds, river water, shrine chimes &amp; train roar
                  </span>
                </div>
                <ToonSwitch
                  checked={settings.ambienceEnabled}
                  onToggle={(val) => onUpdateSettings({ ambienceEnabled: val })}
                  ariaLabel="Toggle World Ambience"
                />
              </div>

              {settings.ambienceEnabled && (
                <div className="opt-row opt-row-stack">
                  <div className="opt-row-meta">
                    <span className="opt-label">Ambience Volume</span>
                  </div>
                  <div className="toon-range-wrap">
                    <input
                      type="range"
                      className="toon-range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={settings.ambienceVolume}
                      onChange={(e) => {
                        const v = Number(e.target.value)
                        soundEngine.configure({ ambienceVolume: v })
                        onUpdateSettings({ ambienceVolume: v })
                      }}
                      aria-label="Ambience Volume"
                    />
                    <span className="toon-range-val">
                      {Math.round(settings.ambienceVolume * 100)}%
                    </span>
                  </div>
                </div>
              )}

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Car Horns &amp; Crossing Bells</span>
                  <span className="opt-desc">
                    City taxi/truck horns, ramen cart clappers, train horns &amp; crossing bells
                  </span>
                </div>
                <ToonSwitch
                  checked={settings.alertsEnabled}
                  onToggle={(val) => onUpdateSettings({ alertsEnabled: val })}
                  ariaLabel="Toggle Car Horns and Crossing Bells"
                />
              </div>

              <div className="opt-row opt-row-stack">
                <div className="opt-row-meta">
                  <span className="opt-label">Soundboard Preview</span>
                  <span className="opt-desc">
                    Sample the game&apos;s festive bells, city horns, bamboo birds &amp; train horn
                  </span>
                </div>
                <div className="toon-seg-group">
                  <button
                    type="button"
                    className="toon-btn toon-btn-sm toon-btn-gold"
                    onClick={() => soundEngine.playStartFanfare()}
                  >
                    Sleigh Bells
                  </button>
                  <button
                    type="button"
                    className="toon-btn toon-btn-sm toon-btn-red"
                    onClick={() => soundEngine.playVehicleHorn('taxi', 0, true)}
                  >
                    City Horn
                  </button>
                  <button
                    type="button"
                    className="toon-btn toon-btn-sm toon-btn-green"
                    onClick={() => soundEngine.previewForestBirds()}
                  >
                    Forest Birds
                  </button>
                  <button
                    type="button"
                    className="toon-btn toon-btn-sm toon-btn-cyan"
                    onClick={() => soundEngine.playTrainHorn(0, false, true)}
                  >
                    Train Horn
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="toon-modal-footer">
          <button
            type="button"
            className="toon-btn toon-btn-slate toon-btn-sm"
            onClick={() => {
              soundEngine.playClick()
              onResetSettings()
            }}
          >
            Reset Defaults
          </button>

          <button
            type="button"
            className="toon-btn toon-btn-red"
            onClick={() => {
              soundEngine.playClick()
              onClose()
            }}
          >
            Save &amp; Close
          </button>
        </div>
      </div>
    </div>
  )
}
