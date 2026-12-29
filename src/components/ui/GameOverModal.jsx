import { soundEngine } from '../../utils/soundEngine'

function getCrashPresentation(crashReason, isTouchUi = false) {
  if (!crashReason) {
    return {
      headline: 'Santa Took a Winter Tumble!',
      tip: isTouchUi
        ? 'Swipe ↑ / ↓ to switch lanes and Tap (×2) to jump!'
        : 'Use ↑ / ↓ (or W / S) to dodge lanes and SPACE to jump!',
      badgeColor: 'htp-icon-red',
    }
  }
  if (crashReason.type === 'train') {
    return {
      headline: `Clipped by the ${crashReason.label}!`,
      tip: isTouchUi
        ? 'Tip: Double-Tap in mid-air for a ×2 Jump cleanly over the train roof!'
        : 'Tip: Press SPACE twice in mid-air for a Double Jump over the train roof!',
      badgeColor: 'htp-icon-red',
    }
  }
  if (crashReason.type === 'water') {
    return {
      headline: `Splashed into the ${crashReason.label}!`,
      tip: isTouchUi
        ? 'Tip: Tap to jump onto a glowing Gift Boat, then tap again to reach the far bank!'
        : 'Tip: Jump onto a glowing Gift Boat, then tap SPACE again to reach the far bank!',
      badgeColor: 'htp-icon-cyan',
    }
  }
  return {
    headline: `Bumped into a ${crashReason.label}!`,
    tip: isTouchUi
      ? 'Tip: Swipe ↑ / ↓ to dodge oncoming lanes or Tap to single-jump over traffic!'
      : 'Tip: Watch the left-edge red arrows and weave lanes or single-jump with SPACE!',
    badgeColor: 'htp-icon-gold',
  }
}

export function GameOverModal({
  crashReason,
  score,
  distance,
  dodged,
  maxCombo,
  records,
  isNewBestScore,
  isNewBestDistance,
  canQuickRestart = false,
  isTouchUi = false,
  onPlayAgain,
  onOpenOptions,
  onMainMenu,
}) {
  const info = getCrashPresentation(crashReason, isTouchUi)

  return (
    <div
      className="toon-overlay-screen toon-overlay-dim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gameover-modal-title"
    >
      <div className="toon-modal toon-modal-narrow">
        <div className="toon-candy-bar" aria-hidden="true" />
        <div className="toon-modal-header toon-modal-header-red">
          <div className="toon-modal-title-group">
            <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
              <path
                d="M16 2 L19.8 10.2 L29 9.5 L22.5 16 L27.5 24 L18.5 21.8 L16 30 L13.5 21.8 L4.5 24 L9.5 16 L3 9.5 L12.2 10.2 Z"
                fill="#fff0a8"
                stroke="#0b1120"
                strokeWidth="2.8"
                strokeLinejoin="round"
              />
            </svg>
            <div>
              <h2 id="gameover-modal-title" className="toon-modal-title">
                OH HO NO!
              </h2>
              <p className="toon-modal-subtitle">GAME OVER · The Grinch Got Away!</p>
            </div>
          </div>
        </div>

        <div className="toon-modal-body">
          <div className="gameover-cause-banner">
            <span className={`htp-hazard-icon ${info.badgeColor}`} aria-hidden="true">
              {crashReason?.type === 'water' ? (
                <svg width="22" height="22" viewBox="0 0 24 24">
                  <path
                    d="M12 3 C12 3, 5 11.2, 5 15.2 A7 7 0 0 0 19 15.2 C19 11.2, 12 3, 12 3 Z"
                    fill="#fff9ee"
                    stroke="#0b1120"
                    strokeWidth="2.2"
                  />
                </svg>
              ) : (
                <svg width="22" height="22" viewBox="0 0 24 24">
                  <path
                    d="M12 3 L22 20 H2 Z"
                    fill="#fff9ee"
                    stroke="#0b1120"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                  />
                  <rect x="11" y="9" width="2" height="6" rx="1" fill="#0b1120" />
                  <circle cx="12" cy="17.5" r="1.2" fill="#0b1120" />
                </svg>
              )}
            </span>
            <div>
              <div className="gameover-cause-title">{info.headline}</div>
              <div className="gameover-cause-tip">{info.tip}</div>
            </div>
          </div>

          {(isNewBestScore || isNewBestDistance) && (
            <div className="gameover-newbest" role="status">
              <span>★</span>
              <span>
                {isNewBestScore ? 'NEW BEST GIFT SCORE!' : 'NEW LONGEST RUN RECORD!'}
              </span>
              <span>★</span>
            </div>
          )}

          <div className="gameover-stats-grid">
            <div className="gameover-stat-tile gameover-stat-tile-gold">
              <span className="gameover-stat-label">Gifts Saved</span>
              <span className="gameover-stat-value">{score}</span>
              <span className="gameover-stat-sub">Best: {records.bestScore}</span>
            </div>

            <div className="gameover-stat-tile">
              <span className="gameover-stat-label">Distance</span>
              <span className="gameover-stat-value">{distance}m</span>
              <span className="gameover-stat-sub">Best: {records.bestDistance}m</span>
            </div>

            <div className="gameover-stat-tile">
              <span className="gameover-stat-label">Dodged</span>
              <span className="gameover-stat-value">{dodged}</span>
              <span className="gameover-stat-sub">Hazards Cleared</span>
            </div>

            <div className="gameover-stat-tile">
              <span className="gameover-stat-label">Best Streak</span>
              <span className="gameover-stat-value">×{maxCombo}</span>
              <span className="gameover-stat-sub">Record: ×{records.bestCombo}</span>
            </div>
          </div>

          <div className="modal-stack-actions">
            <button
              type="button"
              className="toon-btn toon-btn-red toon-btn-hero toon-btn-full"
              onClick={() => {
                onPlayAgain()
              }}
            >
              <span>↻ PLAY AGAIN</span>
            </button>

            <div className="modal-two-col">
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
              <button
                type="button"
                className="toon-btn toon-btn-green toon-btn-sm"
                onClick={() => {
                  soundEngine.playClick()
                  onMainMenu()
                }}
              >
                Main Menu
              </button>
            </div>

            {canQuickRestart && !isTouchUi && (
              <div style={{ textAlign: 'center', fontSize: '0.74rem', fontWeight: 800, color: '#5b6987' }}>
                Press <strong>SPACE</strong> or <strong>ENTER</strong> to chase again!
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
