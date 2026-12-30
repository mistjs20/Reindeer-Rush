/**
 * Always-visible cel-shaded top-right Audio / Mute control styled in the exact same
 * warm cream & bold-ink card aesthetic as the Main Menu.
 *
 * Smart 3-state behavior (handles Chrome/Safari autoplay policy transparently):
 *  - Muted (`isMuted`):                     Red pill   — `MUTED` (click to unmute & play)
 *  - Awaiting first gesture (`!unlocked`):  Gold pill  — `SOUND` / `TAP AUDIO` (click unlocks & starts music!)
 *  - Live (`unlocked && !isMuted`):         Green pill — `SOUND ON` (click to mute)
 */
export function AudioMuteCard({ isMuted = false, audioUnlocked = false, onClick }) {
  const awaitingAutoplay = !isMuted && !audioUnlocked
  const pillClass = isMuted
    ? 'global-audio-pill-muted'
    : awaitingAutoplay
      ? 'global-audio-pill-unlock'
      : 'global-audio-pill-on'

  const label = isMuted ? 'MUTED' : awaitingAutoplay ? 'SOUND' : 'SOUND ON'
  const title = isMuted
    ? 'Unmute Music & Sound Effects'
    : awaitingAutoplay
      ? 'Click to Start Music & Sound (Browser Autoplay)'
      : 'Mute Music & Sound Effects'

  return (
    <div className="global-audio-card">
      <button
        type="button"
        className={`toon-btn global-audio-pill ${pillClass}`}
        onClick={onClick}
        aria-label={title}
        aria-pressed={isMuted}
        title={title}
      >
        {isMuted ? (
          <svg className="global-audio-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M11 5 L6 9 H2.5 V15 H6 L11 19 Z"
              fill="#fffdf6"
              stroke="#0b1120"
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
            <path
              d="M16 9 L21.5 15 M21.5 9 L16 15"
              stroke="#fff0a8"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <svg className="global-audio-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M11 5 L6 9 H2.5 V15 H6 L11 19 Z"
              fill={awaitingAutoplay ? '#0b1120' : '#fffdf6'}
              stroke="#0b1120"
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
            <path
              d="M15.2 8.4 A5 5 0 0 1 15.2 15.6"
              fill="none"
              stroke={awaitingAutoplay ? '#0b1120' : '#fff0a8'}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              d="M18.4 5.6 A9 9 0 0 1 18.4 18.4"
              fill="none"
              stroke={awaitingAutoplay ? '#0b1120' : '#fff0a8'}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
        )}
        <span className="global-audio-label">{label}</span>
      </button>
    </div>
  )
}
