import type { ReactNode } from 'react';
import type { UiState } from '../types';

interface ControlDockProps {
  ui: UiState;
  onSlice: () => void;
  onExplode: () => void;
  onDisintegrate: () => void;
  onReset: () => void;
  onSound: () => void;
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

const SliceIcon = (
  <Icon>
    <path d="M3.6 16.2C6.6 9.8 11.2 6.5 16.6 5.3l2 2C15.4 11.6 12 14.8 8.2 16.4Z" />
    <path d="M15.9 13.6 20 17.8" />
    <path d="M7 15.9l1.1 1.1" />
  </Icon>
);
const ExplodeIcon = (
  <Icon>
    <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
    <path d="M12 2.8v3.6M12 17.6v3.6M2.8 12h3.6M17.6 12h3.6M5.5 5.5 8 8M16 16l2.5 2.5M18.5 5.5 16 8M8 16l-2.5 2.5" />
  </Icon>
);
const WipeIcon = (
  <Icon>
    <path d="M12 3.2c3 4.6 5.7 7 5.7 10.4a5.7 5.7 0 0 1-11.4 0C6.3 10.2 9 7.8 12 3.2Z" />
    <path d="M9.4 13.7a2.8 2.8 0 0 0 2.2 2.8" />
  </Icon>
);
const SparkIcon = (
  <Icon>
    <circle cx="7" cy="7" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="12.5" cy="4.8" r="1.1" fill="currentColor" stroke="none" opacity=".8" />
    <circle cx="17.4" cy="8" r="1.7" fill="currentColor" stroke="none" opacity=".65" />
    <circle cx="10.2" cy="11.8" r="1.9" fill="currentColor" stroke="none" />
    <circle cx="15.4" cy="14.2" r="1.3" fill="currentColor" stroke="none" opacity=".8" />
    <circle cx="6.6" cy="16.8" r="1.6" fill="currentColor" stroke="none" opacity=".7" />
    <circle cx="18.2" cy="18" r="1.2" fill="currentColor" stroke="none" opacity=".55" />
    <circle cx="11.8" cy="19.4" r="1.4" fill="currentColor" stroke="none" opacity=".6" />
  </Icon>
);
const ResetIcon = (
  <Icon>
    <path d="M4.2 12a7.8 7.8 0 1 0 2.4-5.6" />
    <path d="M4 4.5v4.3h4.3" />
  </Icon>
);
const SoundIcon = (
  <Icon>
    <path d="M4 9.5v5h3.4l4.4 3.7V5.8L7.4 9.5H4Z" />
    <path d="M15.4 9a4.4 4.4 0 0 1 0 6M18 6.6a8 8 0 0 1 0 10.8" />
  </Icon>
);
const MuteIcon = (
  <Icon>
    <path d="M4 9.5v5h3.4l4.4 3.7V5.8L7.4 9.5H4Z" />
    <path d="m15.5 9.5 4.5 5M20 9.5l-4.5 5" />
  </Icon>
);

const STEPS = ['Whole', 'Sliced', 'Bloom', 'Empty'];

export function ControlDock({ ui, onSlice, onExplode, onDisintegrate, onReset, onSound }: ControlDockProps) {
  const exploded = ui.stage === 'exploded';
  const dis = ui.disintegrating;
  const locked = ui.busy || ui.slicing || dis;
  const stepIndex = ui.stage === 'whole' ? 0 : ui.stage === 'sliced' ? 1 : ui.stage === 'bloom' ? 2 : 3;
  const stepFilled = ui.stage === 'empty' || exploded ? 3 : stepIndex;

  let stateName = 'Whole';
  let stateCode = 'I';
  if (exploded) {
    stateName = 'Detonated';
    stateCode = '—';
  } else if (dis) {
    stateName = 'Disintegrating';
    stateCode = '✦';
  } else if (ui.slicing) {
    stateName = 'Slicing';
    stateCode = '…';
  } else if (ui.stage === 'sliced') {
    stateName = 'Crown lifted';
    stateCode = 'II';
  } else if (ui.stage === 'bloom') {
    stateName = 'Blooming';
    stateCode = 'III';
  } else if (ui.stage === 'empty') {
    stateName = 'Open bloom';
    stateCode = 'IV';
  }

  let sliceLabel = 'Slice';
  let sliceSub = 'Clean cut below the crown';
  if (ui.slicing) {
    sliceLabel = 'Slicing';
    sliceSub = 'Knife across the crown';
  } else if (ui.stage === 'sliced') {
    sliceLabel = 'Peel';
    sliceSub = 'Open petals · first wave';
  } else if (ui.stage === 'bloom') {
    sliceLabel = 'Peel';
    sliceSub = 'Open petals · wider still';
  } else if (ui.stage === 'empty') {
    sliceLabel = 'Shake';
    sliceSub = 'Loose the stubborn grains';
  } else if (exploded) {
    sliceLabel = 'Slice';
    sliceSub = 'Reform the fruit first';
  }

  const sliceDisabled = exploded || locked;
  const explodeDisabled = ui.busy || ui.slicing || dis;
  const explodeLabel = exploded ? 'Wipe' : ui.busy && !ui.slicing ? 'Priming' : 'Explode';
  const explodeSub = exploded ? 'Clear the flood & reform' : 'Detonate · flood the lens';
  const disDisabled = exploded || ui.busy || ui.slicing;

  return (
    <aside className="dock" aria-label="Pomegranate controls">
      <div className="dock__card">
        <div className="dock__status">
          <div className="dock__eyebrow">
            <span>Specimen</span>
            <em>{exploded ? 'DET' : `${String(stepIndex + 1).padStart(2, '0')} / 04`}</em>
          </div>
          <div className="dock__state-row">
            <strong className="dock__state">{stateName}</strong>
            <span className="dock__code" aria-hidden="true">
              {stateCode}
            </span>
          </div>
          <div className="steps" role="img" aria-label={`Stage: ${stateName}. Step ${stepIndex + 1} of 4.`}>
            {STEPS.map((label, i) => (
              <span
                key={label}
                className={`steps__dot ${i <= stepFilled ? 'is-done' : ''} ${i === stepFilled ? 'is-current' : ''}`}
              >
                <b />
                {label}
              </span>
            ))}
          </div>
        </div>

        <div className="dock__divider" aria-hidden="true" />

        <div className="dock__actions">
          <button
            type="button"
            className="dock-btn dock-btn--slice"
            onClick={onSlice}
            disabled={sliceDisabled}
            aria-label={`${sliceLabel} pomegranate (key S)`}
            title={`${sliceLabel} · S`}
          >
            <span className="dock-btn__icon">{sliceLabel === 'Peel' ? PeelIcon() : sliceLabel === 'Shake' ? ShakeIcon() : SliceIcon}</span>
            <span className="dock-btn__text">
              <span className="dock-btn__label">{sliceLabel}</span>
              <small className="dock-btn__sub">{sliceSub}</small>
            </span>
            <kbd className="dock-btn__kbd" aria-hidden="true">
              S
            </kbd>
          </button>

          <button
            type="button"
            className={`dock-btn dock-btn--explode ${exploded ? 'is-wipe' : ''}`}
            onClick={onExplode}
            disabled={explodeDisabled}
            aria-label={exploded ? 'Wipe the juice flood and reform the pomegranate (key E)' : 'Explode the pomegranate (key E)'}
            title={`${explodeLabel} · E`}
          >
            <span className="dock-btn__icon">{exploded ? WipeIcon : ExplodeIcon}</span>
            <span className="dock-btn__text">
              <span className="dock-btn__label">{explodeLabel}</span>
              <small className="dock-btn__sub">{explodeSub}</small>
            </span>
            <kbd className="dock-btn__kbd" aria-hidden="true">
              E
            </kbd>
          </button>
        </div>

        <button
          type="button"
          className="dock-toggle"
          role="switch"
          aria-checked={dis}
          aria-label={`Particle disintegration (key D). Currently ${dis ? 'on' : 'off'}.`}
          onClick={onDisintegrate}
          disabled={disDisabled}
          title="Disintegrate · D"
        >
          <span className="dock-toggle__icon">{SparkIcon}</span>
          <span className="dock-toggle__text">
            <span>Disintegrate</span>
            <small>{dis ? 'Particle veil · on' : 'Particle veil · off'}</small>
          </span>
          <span className={`switch ${dis ? 'is-on' : ''}`} aria-hidden="true">
            <i />
          </span>
        </button>

        <div className="dock__utils">
          <button type="button" className="dock-util" onClick={onReset} aria-label="Reset pomegranate and clear puddles (key R)" title="Reset · R">
            {ResetIcon}
            <span className="dock-util__label">Reset</span>
            <kbd aria-hidden="true">R</kbd>
          </button>
          <button
            type="button"
            className="dock-util"
            onClick={onSound}
            aria-label={ui.soundOn ? 'Mute sound (key M)' : 'Unmute sound (key M)'}
            aria-pressed={!ui.soundOn}
            title={ui.soundOn ? 'Mute · M' : 'Unmute · M'}
          >
            {ui.soundOn ? SoundIcon : MuteIcon}
            <span className="dock-util__label">{ui.soundOn ? 'Sound' : 'Muted'}</span>
            <kbd aria-hidden="true">M</kbd>
          </button>
        </div>
      </div>

      <div className="dock__mobile-status" aria-hidden="true">
        <span>{stateName}</span>
        <span className="steps steps--mini">
          {STEPS.map((label, i) => (
            <span key={label} className={`steps__dot ${i <= stepFilled ? 'is-done' : ''} ${i === stepFilled ? 'is-current' : ''}`}>
              <b />
            </span>
          ))}
        </span>
      </div>
    </aside>
  );
}

function PeelIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <path d="M12 9.5C10.2 6.8 11.2 3.6 12 2.6c.8 1 1.8 4.2 0 6.9Z" />
      <path d="M14.2 10.9c3.1-1.1 5.6.7 6.5 1.7-1.1.5-4.3.6-6.5-1.7Z" />
      <path d="M14.2 13.2c2.3 2.2 1.8 5.3.9 6.6-1-.9-2.6-3.7-.9-6.6Z" />
      <path d="M9.8 13.2c1.7 2.9.1 5.7-.9 6.6-.9-1.3-1.4-4.4.9-6.6Z" />
      <path d="M9.8 10.9C7.6 13.2 4.4 13.1 3.3 12.6c.9-1 3.4-2.8 6.5-1.7Z" />
    </Icon>
  );
}

function ShakeIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="2.3" />
      <path d="M8 8.4a5.4 5.4 0 0 0 0 7.2M16 8.4a5.4 5.4 0 0 1 0 7.2M5.4 5.8a9 9 0 0 0 0 12.4M18.6 5.8a9 9 0 0 1 0 12.4" />
    </Icon>
  );
}
