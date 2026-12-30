import { DIFFICULTY_PRESETS, STARTING_BIOME_OPTIONS } from '../../store/gameStore'
import { soundEngine } from '../../utils/soundEngine'

function HollyIcon() {
  return (
    <svg width="20" height="16" viewBox="0 0 28 22" aria-hidden="true">
      <path
        d="M14 11 C9 5, 3 6, 2 11 C5 12, 4 16, 8 17 C11 16, 12 13, 14 11 Z"
        fill="#269c4f"
        stroke="#0b1120"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path
        d="M14 11 C19 5, 25 6, 26 11 C23 12, 24 16, 20 17 C17 16, 16 13, 14 11 Z"
        fill="#34b862"
        stroke="#0b1120"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <circle cx="14" cy="11.5" r="3.4" fill="#e2283a" stroke="#0b1120" strokeWidth="2" />
      <circle cx="11.2" cy="14.2" r="2.6" fill="#ff5465" stroke="#0b1120" strokeWidth="1.8" />
      <circle cx="16.8" cy="14.2" r="2.6" fill="#e2283a" stroke="#0b1120" strokeWidth="1.8" />
    </svg>
  )
}

function SnowCapSvg() {
  return (
    <svg
      className="menu-snow-cap"
      viewBox="0 0 400 28"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d="M4 14 Q28 1, 56 12 Q88 2, 122 14 Q158 1, 198 13 Q238 0, 278 13 Q318 2, 354 12 Q378 3, 396 14 L396 20 Q368 27, 340 19 Q308 26, 274 18 Q240 27, 204 18 Q166 26, 130 19 Q94 27, 58 18 Q28 26, 4 19 Z"
        fill="#f6fbff"
        stroke="#0b1120"
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function MainMenu({
  settings,
  records,
  isTouchUi = false,
  onPlay,
  onOpenHowToPlay,
  onOpenOptions,
  onOpenDebug,
  onToggleMute,
}) {
  const diff = DIFFICULTY_PRESETS[settings.difficulty] || DIFFICULTY_PRESETS.classic
  const biomeLabel =
    STARTING_BIOME_OPTIONS.find((b) => b.id === settings.startingBiome)?.label || 'Yuki City'
  const isMuted =
    (!settings.musicEnabled && !settings.sfxEnabled && !settings.ambienceEnabled) ||
    settings.masterVolume <= 0.005

  return (
    <section className="toon-overlay-screen toon-menu-backdrop" aria-label="Main Menu">
      <div className="menu-shell">
        <div className="menu-logo-card">
          <SnowCapSvg />
          <div className="menu-badge-pill">
            <HollyIcon />
            <span>Holiday Arcade Chase</span>
          </div>

          <h1 className="menu-title">
            <span className="menu-title-top">Reindeer</span>
            <span className="menu-title-bot">Rush</span>
          </h1>

          <p className="menu-tagline">
            The Grinch hijacked the sleigh! Sprint through snowy Japan, dodge winter traffic, vault
            passing trains &amp; rescue every fallen gift!
          </p>

          <div className="menu-records-strip" aria-label="Personal Best Records">
            <div className="menu-record-tile">
              <span className="menu-record-label">Best Gifts</span>
              <span className="menu-record-val">{records.bestScore}</span>
            </div>
            <div className="menu-record-tile">
              <span className="menu-record-label">Best Run</span>
              <span className="menu-record-val">{records.bestDistance}m</span>
            </div>
            <div className="menu-record-tile">
              <span className="menu-record-label">Best Streak</span>
              <span className="menu-record-val">×{records.bestCombo}</span>
            </div>
          </div>
        </div>

        <div className="menu-actions-card">
          <button
            type="button"
            className="toon-btn toon-btn-red toon-btn-hero toon-btn-full"
            onClick={() => {
              onPlay()
            }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M6 4.5 L20 12 L6 19.5 Z"
                fill="#fff9ee"
                stroke="#0b1120"
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
            </svg>
            <span>PLAY GAME</span>
          </button>

          <div className="menu-secondary-row">
            <button
              type="button"
              className="toon-btn toon-btn-green"
              onClick={() => {
                soundEngine.playClick()
                onOpenHowToPlay()
              }}
            >
              <span>HOW TO PLAY</span>
            </button>
            <button
              type="button"
              className="toon-btn toon-btn-gold"
              onClick={() => {
                soundEngine.playClick()
                onOpenOptions()
              }}
            >
              <span>OPTIONS</span>
            </button>
          </div>

          <div className="menu-quick-row">
            <span className="menu-chip-info">
              <span>★</span>
              <span>
                {diff.label} · {biomeLabel}
              </span>
            </span>

            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                className="toon-btn toon-btn-sm toon-btn-cyan"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute Audio' : 'Mute Audio'}
                title={isMuted ? 'Unmute Music & SFX' : 'Mute Music & SFX'}
              >
                {isMuted ? 'AUDIO: OFF' : 'AUDIO: ON'}
              </button>
              <button
                type="button"
                className="toon-btn toon-btn-sm toon-btn-navy"
                onClick={() => {
                  soundEngine.playClick()
                  onOpenDebug()
                }}
                title="Open Debug Mode (lil-gui Inspector, Sandbox & Telemetry)"
              >
                Debug
              </button>
            </div>
          </div>
        </div>

        <div className="menu-footer-note">
          <span className="menu-key-tip">
            {isTouchUi ? (
              <>
                <span className="toon-keycap" style={{ height: '24px', minWidth: '28px', fontSize: '0.68rem' }}>
                  SWIPE ↑↓
                </span>
                <span>Lane · Tap to Jump</span>
              </>
            ) : (
              <>
                <span className="toon-keycap" style={{ height: '26px', minWidth: '28px', fontSize: '0.72rem' }}>
                  ENTER
                </span>
                <span>Quick Start</span>
              </>
            )}
          </span>
          <span className="menu-key-tip">
            <span>Graphics: {settings.graphicsPreset.toUpperCase()}</span>
          </span>
        </div>
      </div>
    </section>
  )
}
