import { soundEngine } from '../../utils/soundEngine'

export function PauseModal({
  score,
  distance,
  dodged,
  biomeLabel,
  onResume,
  onRestart,
  onOpenHowToPlay,
  onOpenOptions,
  onQuitToMenu,
}) {
  return (
    <div
      className="toon-overlay-screen toon-overlay-dim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-modal-title"
    >
      <div className="toon-modal toon-modal-narrow">
        <div className="toon-candy-bar" aria-hidden="true" />
        <div className="toon-modal-header">
          <div className="toon-modal-title-group">
            <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
              <rect x="4" y="4" width="7.5" height="20" rx="2.5" fill="#fff0a8" stroke="#0b1120" strokeWidth="2.8" />
              <rect x="16.5" y="4" width="7.5" height="20" rx="2.5" fill="#fff0a8" stroke="#0b1120" strokeWidth="2.8" />
            </svg>
            <div>
              <h2 id="pause-modal-title" className="toon-modal-title">
                GAME PAUSED
              </h2>
              <p className="toon-modal-subtitle">Current World: {biomeLabel}</p>
            </div>
          </div>
        </div>

        <div className="toon-modal-body">
          <div className="menu-records-strip" style={{ marginTop: 0 }}>
            <div className="menu-record-tile">
              <span className="menu-record-label">Gifts</span>
              <span className="menu-record-val">{score}</span>
            </div>
            <div className="menu-record-tile">
              <span className="menu-record-label">Distance</span>
              <span className="menu-record-val">{distance}m</span>
            </div>
            <div className="menu-record-tile">
              <span className="menu-record-label">Dodged</span>
              <span className="menu-record-val">{dodged}</span>
            </div>
          </div>

          <div className="modal-stack-actions">
            <button
              type="button"
              className="toon-btn toon-btn-red toon-btn-full"
              onClick={() => {
                soundEngine.playClick()
                onResume()
              }}
            >
              <span>▶ RESUME CHASE</span>
            </button>

            <button
              type="button"
              className="toon-btn toon-btn-green toon-btn-full"
              onClick={() => {
                soundEngine.playStartFanfare()
                onRestart()
              }}
            >
              <span>↻ RESTART RUN</span>
            </button>

            <div className="modal-two-col">
              <button
                type="button"
                className="toon-btn toon-btn-cyan toon-btn-sm"
                onClick={() => {
                  soundEngine.playClick()
                  onOpenHowToPlay()
                }}
              >
                How to Play
              </button>
              <button
                type="button"
                className="toon-btn toon-btn-gold toon-btn-sm"
                onClick={() => {
                  soundEngine.playClick()
                  onOpenOptions()
                }}
              >
                Options
              </button>
            </div>

            <button
              type="button"
              className="toon-btn toon-btn-slate toon-btn-sm toon-btn-full"
              onClick={() => {
                soundEngine.playClick()
                onQuitToMenu()
              }}
            >
              Quit to Main Menu
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
