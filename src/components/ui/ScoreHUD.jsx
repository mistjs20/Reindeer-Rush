import { soundEngine } from '../../utils/soundEngine'

const LANE_ROWS = [
  { index: -1, bit: 1, label: 'TOP' },
  { index: 0, bit: 2, label: 'MID' },
  { index: 1, bit: 4, label: 'BOT' },
]

const BIOME_DISPLAY_NAMES = {
  city: 'Yuki City',
  metro: 'Metro Line',
  bamboo: 'Bamboo Grove',
  river: 'Winter Bridge',
  canal: 'Winter Canal',
  park: 'Snowy Park',
  shrine: 'Torii Shrine',
  crossing: 'Rail Crossing',
}

/**
 * Cel-shaded Christmas gameplay HUD:
 *  - Top-left: Toon Pause button & active winter biome badge
 *  - Top-center: Gift Score pill, Distance (m), Golden Streak combo & Hazard Alerts
 *  - Top-right: Best Score badge & quick SFX Mute button (offset cleanly beneath FPS pill)
 *  - Left-edge: Incoming oncoming-traffic lane telegraphs
 *  - Bottom-center: Compact control keycap reminder bar
 */
export function ScoreHUD({
  score = 0,
  scoreSeq = 0,
  distance = 0,
  distanceSpanRef = null,
  combo = 0,
  bestScore = 0,
  activeBiome = 'city',
  mode = 'chase',
  isGameMode = true,
  obstaclesEnabled = true,
  showLaneAlerts = true,
  showControlHints = true,
  showFps = true,
  isTouchUi = false,
  isMuted = false,
  laneThreats = 0,
  trainWarning = false,
  riverWarning = false,
  santaOnBoat = false,
  hitFlash = false,
  onPause = null,
  onToggleMute = null,
}) {
  const showGameplayHud = mode === 'chase' || mode === 'santa'
  if (!showGameplayHud) return null

  const showLaneTelegraphs = mode === 'chase' && obstaclesEnabled && showLaneAlerts && laneThreats !== 0
  const biomeLabel = BIOME_DISPLAY_NAMES[activeBiome] || 'Winter Road'

  return (
    <>
      {isGameMode && (
        <div className="game-hud-top-left">
          {onPause && (
            <button
              type="button"
              className="game-hud-icon-btn"
              onClick={() => {
                soundEngine.playClick()
                onPause()
              }}
              aria-label="Pause Game"
              title="Pause Game (Esc / P)"
            >
              <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
                <rect x="2.5" y="2" width="4.5" height="14" rx="1.4" fill="#0b1120" />
                <rect x="11" y="2" width="4.5" height="14" rx="1.4" fill="#0b1120" />
              </svg>
            </button>
          )}
          <div className="game-hud-biome-pill" aria-label={`Current biome: ${biomeLabel}`}>
            <span className="game-hud-biome-dot" aria-hidden="true" />
            <span>{biomeLabel}</span>
          </div>
        </div>
      )}

      {isGameMode && (
        <div
          className="game-hud-top-right"
          style={{ top: showFps ? '52px' : '14px' }}
        >
          <div className="game-hud-right-row">
            <div className="game-hud-best-pill" aria-label={`Best score: ${Math.max(bestScore, score)}`}>
              <span aria-hidden="true">★</span>
              <span>BEST {Math.max(bestScore, score)}</span>
            </div>
            {onToggleMute && (
              <button
                type="button"
                className="game-hud-icon-btn"
                style={{ width: '38px', height: '38px' }}
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
                title={isMuted ? 'Unmute SFX' : 'Mute SFX'}
              >
                {isMuted ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M11 5 L6 9 H2 V15 H6 L11 19 Z" fill="#0b1120" />
                    <path d="M16 9 L22 15 M22 9 L16 15" stroke="#e2283a" strokeWidth="2.8" strokeLinecap="round" />
                  </svg>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M11 5 L6 9 H2 V15 H6 L11 19 Z" fill="#0b1120" />
                    <path d="M15.5 8.5 A5 5 0 0 1 15.5 15.5" fill="none" stroke="#269c4f" strokeWidth="2.5" strokeLinecap="round" />
                    <path d="M18.5 5.8 A9 9 0 0 1 18.5 18.2" fill="none" stroke="#269c4f" strokeWidth="2.5" strokeLinecap="round" />
                  </svg>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      <div
        className={`score-hud ${hitFlash ? 'score-hud-hit' : ''}`}
        aria-live="polite"
        aria-label={`Collected gifts score: ${score}`}
      >
        <div className="game-hud-score-row">
          <div
            key={scoreSeq}
            className={`toon-score-pill ${scoreSeq > 0 ? 'score-hud-pill-pop' : ''}`}
          >
            <svg
              className="score-hud-icon"
              viewBox="0 0 24 24"
              width="22"
              height="22"
              aria-hidden="true"
            >
              <rect x="3" y="9" width="18" height="12" rx="2.2" fill="#e2283a" stroke="#0b1120" strokeWidth="1.8" />
              <rect x="2" y="6" width="20" height="4" rx="1.2" fill="#ff5465" stroke="#0b1120" strokeWidth="1.8" />
              <rect x="10.4" y="6" width="3.2" height="15" fill="#f5b92c" />
              <path d="M12 6 C9.8 2.2, 6.2 3.2, 7.2 5.6 C7.7 6.5, 10.2 6.2, 12 6 Z" fill="#fff0a8" stroke="#0b1120" strokeWidth="1.1" />
              <path d="M12 6 C14.2 2.2, 17.8 3.2, 16.8 5.6 C16.3 6.5, 13.8 6.2, 12 6 Z" fill="#fff0a8" stroke="#0b1120" strokeWidth="1.1" />
            </svg>
            <span className="score-hud-label">GIFTS</span>
            <span className="score-hud-value">{score}</span>
            {scoreSeq > 0 && (
              <span className="score-hud-plus" aria-hidden="true">
                +1
              </span>
            )}
          </div>

          {isGameMode && (
            <div className="toon-dist-pill" aria-label="Distance run">
              <span ref={distanceSpanRef}>{distance}m</span>
            </div>
          )}
        </div>

        {isGameMode && combo >= 2 && (
          <div key={`combo-${combo}`} className="toon-combo-pill" role="status">
            <span>★ STREAK ×{combo}</span>
          </div>
        )}

        {mode === 'chase' && trainWarning && (
          <div className="toon-train-hint-card" role="status" aria-live="assertive">
            <div className="toon-train-hint-header">
              <span className="toon-train-beacon" aria-hidden="true" />
              <span>TRAIN CROSSING AHEAD!</span>
              <span className="toon-train-beacon toon-train-beacon-alt" aria-hidden="true" />
            </div>
            <div className="toon-train-hint-action">
              <span className="toon-train-keycap toon-train-keycap-1">
                {isTouchUi ? 'TAP' : 'SPACE'}
              </span>
              <span className="toon-train-plus" aria-hidden="true">
                +
              </span>
              <span className="toon-train-keycap toon-train-keycap-2">
                {isTouchUi ? 'TAP' : 'SPACE'}
              </span>
              <span className="toon-train-hint-label">2× BOOST JUMP!</span>
            </div>
          </div>
        )}

        {riverWarning && (
          <div
            className={`toon-alert-banner ${santaOnBoat ? 'toon-alert-boat' : 'toon-alert-river'}`}
            role="status"
          >
            {santaOnBoat
              ? (isTouchUi ? 'ON BOAT · TAP TO JUMP!' : 'ON BOAT · SPACE TO JUMP!')
              : (isTouchUi ? 'CANAL AHEAD · TAP → BOAT → TAP' : 'CANAL AHEAD · JUMP → BOAT → JUMP')}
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
                className={`toon-lane-badge ${active ? 'toon-lane-badge-active' : ''}`}
              >
                <span className="lane-telegraph-arrow">▸</span>
                <span className="lane-telegraph-text">{row.label}</span>
              </div>
            )
          })}
        </div>
      )}

      {isGameMode && showControlHints && (
        <div
          className={`game-hud-controls-bar${isTouchUi ? ' game-hud-controls-bar-touch' : ''}${
            trainWarning ? ' game-hud-controls-bar-train' : ''
          }`}
          aria-hidden="true"
        >
          {isTouchUi ? (
            <>
              <span className="game-hud-ctrl-item">
                <span className="game-hud-mini-key">SWIPE ↑↓</span>
                <span>Lane</span>
              </span>
              <span className="game-hud-ctrl-item">
                <span className="game-hud-mini-key">TAP ×1</span>
                <span>Single Jump</span>
              </span>
              <span
                className={`game-hud-ctrl-item game-hud-ctrl-boost${
                  trainWarning ? ' game-hud-ctrl-boost-alert' : ''
                }`}
              >
                <span className="game-hud-mini-key game-hud-mini-key-boost">TAP ×2</span>
                <span>Boost Jump</span>
              </span>
            </>
          ) : (
            <>
              <span className="game-hud-ctrl-item">
                <span className="game-hud-mini-key">↑↓</span>
                <span className="game-hud-mini-key">WS</span>
                <span>Lane</span>
              </span>
              <span className="game-hud-ctrl-item">
                <span className="game-hud-mini-key">SPACE ×1</span>
                <span>Single Jump</span>
              </span>
              <span
                className={`game-hud-ctrl-item game-hud-ctrl-boost${
                  trainWarning ? ' game-hud-ctrl-boost-alert' : ''
                }`}
              >
                <span className="game-hud-mini-key game-hud-mini-key-boost">SPACE ×2</span>
                <span>Boost Jump</span>
              </span>
              <span className="game-hud-ctrl-item">
                <span className="game-hud-mini-key">SHIFT</span>
                <span>Fast-Fall</span>
              </span>
              <span className="game-hud-ctrl-item">
                <span className="game-hud-mini-key">ESC</span>
                <span>Pause</span>
              </span>
            </>
          )}
        </div>
      )}
    </>
  )
}
