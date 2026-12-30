import { useState } from 'react'
import { GRAPHICS_PRESETS } from '../../store/gameStore'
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

export function OptionsModal({
  settings,
  onUpdateSettings,
  onApplyGraphicsPreset,
  onResetSettings,
  onOpenDebug = null,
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
                    Balances resolution sharpness, anti-aliasing &amp; frame rate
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

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Low-End / Battery Saver Mode</span>
                  <span className="opt-desc">
                    Cuts transparent overdraw, fog distance, snow particles &amp; caps pixel ratio for older phones
                  </span>
                </div>
                <ToonSwitch
                  checked={Boolean(settings.lowEndMode)}
                  onToggle={(val) =>
                    onUpdateSettings(
                      val
                        ? { lowEndMode: true, bloomEnabled: false, dpr: Math.min(settings.dpr, 0.85) }
                        : { lowEndMode: false, bloomEnabled: true },
                    )
                  }
                  ariaLabel="Toggle Low-End Battery Saver Mode"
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
              {onOpenDebug && (
                <div className="opt-row">
                  <div className="opt-row-meta">
                    <span className="opt-label">Debug Mode (lil-gui)</span>
                    <span className="opt-desc">
                      Open sandbox inspector with non-fatal Santa hits, camera/lighting controls &amp; telemetry
                    </span>
                  </div>
                  <button
                    type="button"
                    className="toon-btn toon-btn-sm toon-btn-navy"
                    onClick={() => {
                      soundEngine.playClick()
                      onOpenDebug()
                    }}
                  >
                    Open Debug
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'audio' && (
            <div className="opt-section">
              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Audio On / Off</span>
                  <span className="opt-desc">
                    Turn all game music, ambience &amp; sound effects on or off
                  </span>
                </div>
                <ToonSwitch
                  checked={settings.audioEnabled !== false}
                  onToggle={(val) => {
                    soundEngine.configure({ audioEnabled: val })
                    onUpdateSettings({ audioEnabled: val })
                  }}
                  ariaLabel="Toggle Audio On or Off"
                />
              </div>

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">SFX</span>
                  <span className="opt-desc">
                    Jumps, footsteps, gift chimes, sleigh bells &amp; crashes
                  </span>
                </div>
                <ToonSwitch
                  checked={Boolean(settings.sfxEnabled)}
                  onToggle={(val) => {
                    soundEngine.configure({ sfxEnabled: val })
                    onUpdateSettings({ sfxEnabled: val })
                  }}
                  ariaLabel="Toggle Sound Effects"
                />
              </div>

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Car Horns</span>
                  <span className="opt-desc">
                    City taxi, truck, van, motorbike horns &amp; street cart clappers
                  </span>
                </div>
                <ToonSwitch
                  checked={settings.carHornsEnabled !== false}
                  onToggle={(val) => {
                    soundEngine.configure({ carHornsEnabled: val })
                    onUpdateSettings({ carHornsEnabled: val })
                  }}
                  ariaLabel="Toggle Car Horns"
                />
              </div>

              <div className="opt-row">
                <div className="opt-row-meta">
                  <span className="opt-label">Trains</span>
                  <span className="opt-desc">
                    Passing commuter trains, metro roar, train horns &amp; crossing bells
                  </span>
                </div>
                <ToonSwitch
                  checked={settings.trainsEnabled !== false}
                  onToggle={(val) => {
                    soundEngine.configure({ trainsEnabled: val })
                    onUpdateSettings({ trainsEnabled: val })
                  }}
                  ariaLabel="Toggle Train Sounds"
                />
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
