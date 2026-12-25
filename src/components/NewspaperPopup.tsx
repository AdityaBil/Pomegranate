import { useEffect, useMemo, useRef } from 'react';
import type { UiState } from '../types';

interface NewspaperPopupProps {
  open: boolean;
  exiting: boolean;
  snapshotUrl: string | null;
  ui: UiState;
  onDrinkJuice: () => void;
  onClose: () => void;
}

/**
 * Vintage-meets-editorial broadsheet crime alert that slams onto the juice-covered
 * screen ~1.25s after detonation: "A Pomegranate got killed!!"
 */
export function NewspaperPopup({ open, exiting, snapshotUrl, ui, onDrinkJuice, onClose }: NewspaperPopupProps) {
  const drinkBtnRef = useRef<HTMLButtonElement>(null);

  const dateLine = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
        .format(new Date())
        .toUpperCase();
    } catch {
      return 'EVENING EDITION';
    }
  }, []);

  useEffect(() => {
    if (!open || exiting) return;
    const t = window.setTimeout(() => {
      drinkBtnRef.current?.focus({ preventScroll: true });
    }, 320);
    return () => window.clearTimeout(t);
  }, [open, exiting]);

  if (!open && !exiting) return null;

  const arilsSpilled = Math.max(0, ui.arilsTotal - ui.arilsRemaining);

  return (
    <>
      {open && !exiting && !ui.reducedMotion && <div className="paper-flash" aria-hidden="true" />}

      <div
        className={`paper-overlay ${open && !exiting ? 'is-in' : ''} ${exiting ? 'is-out' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="paper-headline"
        aria-describedby="paper-blurb"
      >
        <article className="paper">
          {/* Translucent crimson juice smudges clinging to corners of the broadsheet */}
          <svg className="paper__splat paper__splat--tl" viewBox="0 0 120 120" aria-hidden="true">
            <path
              d="M12 18c18-10 42-2 46 14 2 10-8 16-4 24 5 9 19 8 20 19 1 13-16 17-27 12-10-4-16 11-28 8C6 91-2 72 4 56 8 44 0 25 12 18Z"
              fill="rgba(148, 12, 32, 0.34)"
            />
            <circle cx="72" cy="24" r="5" fill="rgba(130, 8, 26, 0.38)" />
            <circle cx="90" cy="40" r="3" fill="rgba(148, 12, 32, 0.3)" />
          </svg>
          <svg className="paper__splat paper__splat--br" viewBox="0 0 120 120" aria-hidden="true">
            <path
              d="M84 30c18-6 34 10 30 28-3 14-14 20-8 31 5 9-6 24-21 22-14-2-19-16-30-16-12 0-22-12-16-24 5-11 18-10 24-21 5-9 9-16 21-20Z"
              fill="rgba(138, 10, 28, 0.32)"
            />
            <circle cx="30" cy="96" r="6" fill="rgba(148, 12, 32, 0.35)" />
            <circle cx="18" cy="76" r="3.5" fill="rgba(140, 10, 26, 0.28)" />
          </svg>

          {/* Horizontal fold crease */}
          <div className="paper__fold" aria-hidden="true" />

          <button
            type="button"
            className="paper__close"
            onClick={onClose}
            aria-label="Close newspaper and keep juice on screen"
            title="Read & close (Esc)"
          >
            ×
          </button>

          <header className="paper__masthead">
            <div className="paper__meta-row">
              <span>{dateLine}</span>
              <span className="paper__dot" aria-hidden="true">·</span>
              <span>LATE CRIME EDITION · VOL. IV</span>
              <span className="paper__dot" aria-hidden="true">·</span>
              <span>PRICE: 1 ARIL</span>
            </div>
            <div className="paper__rule paper__rule--double" aria-hidden="true" />
            <div className="paper__brand">THE DAILY ORCHARD</div>
            <div className="paper__rule paper__rule--thin" aria-hidden="true" />
            <div className="paper__kicker">EXTRA! · BREAKING JUICE HOMICIDE · EXTRA!</div>
          </header>

          <h1 id="paper-headline" className="paper__headline">
            A Pomegranate got killed!!
          </h1>

          <div className="paper__grid">
            <figure className="paper__photo-box">
              {snapshotUrl ? (
                <img src={snapshotUrl} alt="Halftone snapshot captured at the exact moment of detonation" className="paper__snapshot" />
              ) : (
                <div className="paper__chalk" aria-hidden="true">
                  <svg viewBox="0 0 180 120" width="100%" height="100%">
                    <rect width="180" height="120" fill="#211b19" />
                    <path
                      d="M90 22l7 10 9-5-2 11h-28l-2-11 9 5 7-10Z"
                      fill="none"
                      stroke="#efe3c8"
                      strokeWidth="2"
                      strokeDasharray="4 3"
                    />
                    <circle cx="90" cy="68" r="30" fill="none" stroke="#efe3c8" strokeWidth="2.4" strokeDasharray="6 4" />
                    <circle cx="52" cy="54" r="3" fill="#b0142a" />
                    <circle cx="128" cy="48" r="4" fill="#b0142a" />
                    <circle cx="134" cy="84" r="3.5" fill="#b0142a" />
                    <circle cx="48" cy="92" r="2.8" fill="#b0142a" />
                  </svg>
                </div>
              )}
              <figcaption>EXHIBIT A — Moment of detonation on wet slate.</figcaption>
            </figure>

            <div className="paper__copy">
              <p id="paper-blurb" className="paper__blurb">
                Witnesses heard a dramatic squash, followed by <strong>{arilsSpilled}+ rubies</strong> fleeing toward the lens. Floor currently declared unmoppable. Suspect believed to be holding the knife.
              </p>

              <dl className="paper__stats">
                <div>
                  <dt>Arils spilled</dt>
                  <dd>{arilsSpilled}</dd>
                </div>
                <div>
                  <dt>Free cuts made</dt>
                  <dd>{ui.cutsMade}</dd>
                </div>
                <div>
                  <dt>Seeds picked</dt>
                  <dd>{ui.seedsPicked}</dd>
                </div>
              </dl>
            </div>
          </div>

          <footer className="paper__footer">
            <span className="paper__verdict">OFFICIAL VERDICT: DELICIOUS</span>
            <button ref={drinkBtnRef} type="button" className="paper__cta" onClick={onDrinkJuice}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M16 2 13 9" />
                <path d="M6 9h12l-1.5 11.5a2 2 0 0 1-2 1.5H9.5a2 2 0 0 1-2-1.5L6 9Z" />
                <path d="M7.2 14h9.6" />
              </svg>
              <span>Drink Its Juice</span>
            </button>
          </footer>
        </article>
      </div>
    </>
  );
}
