const LANE_ROWS = [
  { index: -1, bit: 1, label: 'TOP' },
  { index: 0, bit: 2, label: 'MID' },
  { index: 1, bit: 4, label: 'BOT' },
]

/**
 * Clean, lightweight top-center Gift Score pill + unobtrusive left-edge incoming
 * lane hazard indicators & active set-piece alerts (visible even when ShowcaseHUD is hidden).
 */
export function ScoreHUD({
  score = 0,
  scoreSeq = 0,
  mode = 'chase',
  obstaclesEnabled = true,
  laneThreats = 0,
  trainWarning = false,
  riverWarning = false,
  santaOnBoat = false,
  hitFlash = false,
}) {
  const showGameplayHud = mode === 'chase' || mode === 'santa'
  if (!showGameplayHud) return null

  const showLaneTelegraphs = mode === 'chase' && obstaclesEnabled && laneThreats !== 0

  return (
    <>
      <div
        className={`score-hud ${hitFlash ? 'score-hud-hit' : ''}`}
        aria-live="polite"
        aria-label={`Collected gifts score: ${score}`}
      >
        <div
          key={scoreSeq}
          className={`score-hud-pill ${scoreSeq > 0 ? 'score-hud-pill-pop' : ''}`}
        >
          <svg
            className="score-hud-icon"
            viewBox="0 0 24 24"
            width="20"
            height="20"
            aria-hidden="true"
          >
            <rect x="3" y="9" width="18" height="12" rx="2.2" fill="#ef4444" stroke="#fef08a" strokeWidth="1.4" />
            <rect x="2" y="6" width="20" height="4" rx="1.2" fill="#dc2626" stroke="#fef08a" strokeWidth="1.2" />
            <rect x="10.6" y="6" width="2.8" height="15" fill="#facc15" />
            <path d="M12 6 C9.8 2.2, 6.2 3.2, 7.2 5.6 C7.7 6.5, 10.2 6.2, 12 6 Z" fill="#fde047" />
            <path d="M12 6 C14.2 2.2, 17.8 3.2, 16.8 5.6 C16.3 6.5, 13.8 6.2, 12 6 Z" fill="#fde047" />
          </svg>
          <span className="score-hud-label">SCORE</span>
          <span className="score-hud-value">{score}</span>
          {scoreSeq > 0 && (
            <span className="score-hud-plus" aria-hidden="true">
              +1
            </span>
          )}
        </div>

        {mode === 'chase' && trainWarning && (
          <div className="score-alert score-alert-train" role="status">
            TRAIN AHEAD · SPACE ×2
          </div>
        )}

        {riverWarning && (
          <div
            className={`score-alert ${santaOnBoat ? 'score-alert-boat' : 'score-alert-river'}`}
            role="status"
          >
            {santaOnBoat ? 'ON BOAT · SPACE TO JUMP!' : 'CANAL AHEAD · JUMP → BOAT → JUMP'}
          </div>
        )}
      </div>

      {showLaneTelegraphs && (
        <div className="lane-telegraph-rail" aria-hidden="true">
          {LANE_ROWS.map((row) => {
            const active = (laneThreats & row.bit) !== 0
            return (
              <div
                key={row.index}
                className={`lane-telegraph-badge ${active ? 'lane-telegraph-active' : ''}`}
              >
                <span className="lane-telegraph-arrow">▸</span>
                <span className="lane-telegraph-text">{row.label}</span>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
