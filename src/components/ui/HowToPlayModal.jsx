import { soundEngine } from '../../utils/soundEngine'

export function HowToPlayModal({ isTouchUi = false, onClose, onPlayNow = null }) {
  const touchSection = (
    <div className="opt-section">
      <span className="opt-section-title">Mobile Touch Controls</span>
      <div className="htp-controls-grid">
        <div className="htp-control-card">
          <div className="htp-keys">
            <span className="toon-keycap">SWIPE ↑</span>
          </div>
          <div className="opt-row-meta">
            <span className="opt-label">Go Up (Right Lane)</span>
            <span className="opt-desc">Swipe upward anywhere to shift to the upper lane</span>
          </div>
        </div>

        <div className="htp-control-card">
          <div className="htp-keys">
            <span className="toon-keycap">SWIPE ↓</span>
          </div>
          <div className="opt-row-meta">
            <span className="opt-label">Go Down Lane</span>
            <span className="opt-desc">Swipe downward anywhere to shift to the lower lane</span>
          </div>
        </div>

        <div className="htp-control-card">
          <div className="htp-keys">
            <span className="toon-keycap toon-keycap-gold">TAP</span>
          </div>
          <div className="opt-row-meta">
            <span className="opt-label">Single Jump</span>
            <span className="opt-desc">Tap the screen to leap cleanly over cars, bikes &amp; carts</span>
          </div>
        </div>

        <div className="htp-control-card">
          <div className="htp-keys">
            <span className="toon-keycap toon-keycap-red">TAP</span>
            <span className="htp-key-plus">×2</span>
          </div>
          <div className="opt-row-meta">
            <span className="opt-label">Double Jump (×2)</span>
            <span className="opt-desc">Double-tap mid-air to vault tall crossing trains!</span>
          </div>
        </div>
      </div>
    </div>
  )

  const keyboardSection = (
    <div className="opt-section">
      <span className="opt-section-title">Keyboard Controls</span>
      <div className="htp-controls-grid">
        <div className="htp-control-card">
          <div className="htp-keys">
            <span className="toon-keycap">↑</span>
            <span className="toon-keycap">↓</span>
            <span className="htp-key-plus">/</span>
            <span className="toon-keycap">W</span>
            <span className="toon-keycap">S</span>
          </div>
          <div className="opt-row-meta">
            <span className="opt-label">Switch Lanes</span>
            <span className="opt-desc">Weave between Top, Center &amp; Bottom lanes</span>
          </div>
        </div>

        <div className="htp-control-card">
          <div className="htp-keys">
            <span className="toon-keycap toon-keycap-gold">SPACE</span>
          </div>
          <div className="opt-row-meta">
            <span className="opt-label">Single Jump</span>
            <span className="opt-desc">Leap cleanly over taxis, trucks, bikes &amp; carts</span>
          </div>
        </div>

        <div className="htp-control-card">
          <div className="htp-keys">
            <span className="toon-keycap toon-keycap-red">SPACE</span>
            <span className="htp-key-plus">×2</span>
          </div>
          <div className="opt-row-meta">
            <span className="opt-label">Mid-Air Double Jump</span>
            <span className="opt-desc">Tap Space again in mid-air to vault tall trains!</span>
          </div>
        </div>

        <div className="htp-control-card">
          <div className="htp-keys">
            <span className="toon-keycap">SHIFT</span>
            <span className="htp-key-plus">/</span>
            <span className="toon-keycap">C</span>
          </div>
          <div className="opt-row-meta">
            <span className="opt-label">Fast-Fall Drop</span>
            <span className="opt-desc">Drop fast mid-air for crisp river boat landings</span>
          </div>
        </div>

        <div className="htp-control-card" style={{ gridColumn: '1 / -1' }}>
          <div className="htp-keys">
            <span className="toon-keycap">ESC</span>
            <span className="htp-key-plus">/</span>
            <span className="toon-keycap">P</span>
          </div>
          <div className="opt-row-meta">
            <span className="opt-label">Pause &amp; Settings</span>
            <span className="opt-desc">
              Pause the chase anytime to adjust graphics, audio, or resume right where you
              left off
            </span>
          </div>
        </div>
      </div>
    </div>
  )

  return (
    <div
      className="toon-overlay-screen toon-overlay-dim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="htp-modal-title"
    >
      <div className="toon-modal toon-modal-wide">
        <div className="toon-candy-bar" aria-hidden="true" />
        <div className="toon-modal-header toon-modal-header-green">
          <div className="toon-modal-title-group">
            <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
              <circle cx="16" cy="16" r="13.5" fill="#fff0a8" stroke="#0b1120" strokeWidth="3" />
              <path
                d="M12.5 12.2 C12.5 9.8, 14.2 8.5, 16.4 8.5 C18.8 8.5, 20.2 9.9, 20.2 11.8 C20.2 13.7, 18.8 14.5, 17.3 15.5 C16.3 16.2, 16 16.9, 16 18.2"
                fill="none"
                stroke="#0b1120"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
              <circle cx="16" cy="22.8" r="2" fill="#e2283a" stroke="#0b1120" strokeWidth="1.5" />
            </svg>
            <div>
              <h2 id="htp-modal-title" className="toon-modal-title">
                HOW TO PLAY
              </h2>
              <p className="toon-modal-subtitle">Controls, Jumps &amp; Winter Hazards</p>
            </div>
          </div>

          <button
            type="button"
            className="toon-close-btn"
            onClick={() => {
              soundEngine.playClick()
              onClose()
            }}
            aria-label="Close How to Play"
          >
            ✕
          </button>
        </div>

        <div className="toon-modal-body">
          {isTouchUi ? touchSection : keyboardSection}
          {isTouchUi ? null : touchSection}

          <div className="opt-section">
            <span className="opt-section-title">Chase Rules &amp; Hazards</span>
            <div className="htp-hazards-grid">
              <div className="htp-hazard-card">
                <span className="htp-hazard-icon htp-icon-gold" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24">
                    <rect x="3" y="9" width="18" height="12" rx="2" fill="#e2283a" stroke="#0b1120" strokeWidth="2" />
                    <rect x="2" y="6" width="20" height="4" rx="1.2" fill="#ff5465" stroke="#0b1120" strokeWidth="2" />
                    <rect x="10.5" y="6" width="3" height="15" fill="#fff0a8" />
                  </svg>
                </span>
                <div className="opt-row-meta">
                  <span className="opt-label">Collect Fallen Gifts</span>
                  <span className="opt-desc">
                    Catch glowing presents spilling from the sleigh. Chaining pickups builds a
                    Golden Streak!
                  </span>
                </div>
              </div>

              <div className="htp-hazard-card">
                <span className="htp-hazard-icon htp-icon-red" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24">
                    <rect x="3" y="9" width="18" height="9" rx="3" fill="#fff9ee" stroke="#0b1120" strokeWidth="2" />
                    <path d="M6 9 L8.5 5 H15.5 L18 9 Z" fill="#38bdf8" stroke="#0b1120" strokeWidth="2" />
                    <circle cx="7" cy="18" r="2.2" fill="#0b1120" />
                    <circle cx="17" cy="18" r="2.2" fill="#0b1120" />
                  </svg>
                </span>
                <div className="opt-row-meta">
                  <span className="opt-label">Avoid Oncoming Traffic</span>
                  <span className="opt-desc">
                    Watch the left-edge red lane warnings (TOP / MID / BOT). One crash ends the
                    run!
                  </span>
                </div>
              </div>

              <div className="htp-hazard-card">
                <span className="htp-hazard-icon htp-icon-green" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24">
                    <rect x="2" y="6" width="20" height="12" rx="3" fill="#fff9ee" stroke="#0b1120" strokeWidth="2" />
                    <rect x="5" y="9" width="5" height="4" rx="1" fill="#f5b92c" stroke="#0b1120" strokeWidth="1.4" />
                    <rect x="14" y="9" width="5" height="4" rx="1" fill="#f5b92c" stroke="#0b1120" strokeWidth="1.4" />
                  </svg>
                </span>
                <div className="opt-row-meta">
                  <span className="opt-label">Double-Jump Trains</span>
                  <span className="opt-desc">
                    At flashing crossings, a single jump is too low — press SPACE twice to vault
                    cleanly over!
                  </span>
                </div>
              </div>

              <div className="htp-hazard-card">
                <span className="htp-hazard-icon htp-icon-cyan" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24">
                    <path d="M3 14 L21 14 L18 19 L6 19 Z" fill="#9a562c" stroke="#0b1120" strokeWidth="2" strokeLinejoin="round" />
                    <path d="M2 20 Q7 17, 12 20 Q17 23, 22 20" fill="none" stroke="#0c78b3" strokeWidth="2.4" strokeLinecap="round" />
                    <rect x="8" y="8" width="8" height="6" rx="1.2" fill="#f5b92c" stroke="#0b1120" strokeWidth="1.8" />
                  </svg>
                </span>
                <div className="opt-row-meta">
                  <span className="opt-label">Hop the Winter Canal</span>
                  <span className="opt-desc">
                    Jump onto a drifting glowing Gift Boat, then jump again to clear the river. Stay
                    dry!
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="htp-pro-tip">
            <span style={{ fontSize: '1.2rem' }} aria-hidden="true">
              ★
            </span>
            <span>
              Pro Tip: Grinch&apos;s reindeer always weave automatically into a safe lane — watch
              where the sleigh darts ahead for an early preview of clear lanes!
            </span>
          </div>
        </div>

        <div className="toon-modal-footer">
          <button
            type="button"
            className="toon-btn toon-btn-slate toon-btn-sm"
            onClick={() => {
              soundEngine.playClick()
              onClose()
            }}
          >
            Back
          </button>

          {onPlayNow && (
            <button
              type="button"
              className="toon-btn toon-btn-red"
              onClick={() => {
                soundEngine.playStartFanfare()
                onPlayNow()
              }}
            >
              <span>▶ START CHASE</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
