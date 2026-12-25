import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScreenJuiceHandle } from './ScreenJuice';

interface JuiceDrinkerProps {
  active: boolean;
  finished: boolean;
  reducedMotion: boolean;
  juiceRef: React.RefObject<ScreenJuiceHandle | null>;
  onStartSlurp: () => void;
  onStopSlurp: () => void;
  onSipPop: () => void;
  onFinish: () => void;
  onReform: () => void;
}

/**
 * Interactive antique-brass / striped glass straw mini-experience for draining the
 * crimson juice flood off the viewport down to 0%.
 */
export function JuiceDrinker({
  active,
  finished,
  reducedMotion,
  juiceRef,
  onStartSlurp,
  onStopSlurp,
  onSipPop,
  onFinish,
  onReform,
}: JuiceDrinkerProps) {
  const [level, setLevel] = useState(1);
  const [slurping, setSlurping] = useState(false);
  const [sway, setSway] = useState(0);

  const levelRef = useRef(1);
  const slurpRef = useRef(false);
  const swayRef = useRef(0);
  const targetSwayRef = useRef(0);
  const finishedRef = useRef(false);
  const rafRef = useRef(0);
  const lastNowRef = useRef(0);

  // Reset internal level whenever the drinking phase activates fresh
  useEffect(() => {
    if (active && !finished) {
      levelRef.current = 1;
      slurpRef.current = false;
      swayRef.current = 0;
      targetSwayRef.current = 0;
      finishedRef.current = false;
      setLevel(1);
      setSlurping(false);
      setSway(0);
      juiceRef.current?.setDrinkState(1, 0, false);
    } else if (!active) {
      slurpRef.current = false;
      setSlurping(false);
      onStopSlurp();
    }
  }, [active, finished, juiceRef, onStopSlurp]);

  const stopAudio = useCallback(() => {
    if (slurpRef.current) {
      slurpRef.current = false;
      setSlurping(false);
      onStopSlurp();
    }
  }, [onStopSlurp]);

  const applySipStep = useCallback(
    (amount: number) => {
      if (!active || finishedRef.current) return;
      const next = Math.max(0, levelRef.current - amount);
      levelRef.current = next;
      setLevel(next);
      onSipPop();
      juiceRef.current?.triggerSipSplash(0.65);
      juiceRef.current?.setDrinkState(next, swayRef.current, true);
      if (next <= 0.002 && !finishedRef.current) {
        finishedRef.current = true;
        stopAudio();
        onFinish();
      }
    },
    [active, juiceRef, onFinish, onSipPop, stopAudio],
  );

  // Main continuous drain loop when holding pointer/space/enter
  useEffect(() => {
    if (!active || finished) {
      cancelAnimationFrame(rafRef.current);
      return;
    }
    lastNowRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNowRef.current) / 1000));
      lastNowRef.current = now;

      // Smooth horizontal straw sway following pointer X
      swayRef.current += (targetSwayRef.current - swayRef.current) * (1 - Math.exp(-8 * dt));
      setSway(swayRef.current);

      if (slurpRef.current && !finishedRef.current) {
        const next = Math.max(0, levelRef.current - dt * 0.31);
        levelRef.current = next;
        setLevel(next);
        juiceRef.current?.setDrinkState(next, swayRef.current, true);
        if (next <= 0.002) {
          finishedRef.current = true;
          slurpRef.current = false;
          setSlurping(false);
          onFinish();
          return;
        }
      } else {
        juiceRef.current?.setDrinkState(levelRef.current, swayRef.current, false);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [active, finished, juiceRef, onFinish]);

  // Global keyboard support (Space / Enter to hold-slurp)
  useEffect(() => {
    if (!active || finished) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        const t = e.target as HTMLElement | null;
        if (t && t.tagName === 'BUTTON') return;
        e.preventDefault();
        if (!slurpRef.current) {
          slurpRef.current = true;
          setSlurping(true);
          onStartSlurp();
          juiceRef.current?.triggerSipSplash(0.35);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        stopAudio();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', stopAudio);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', stopAudio);
    };
  }, [active, finished, juiceRef, onStartSlurp, stopAudio]);

  if (!active && !finished) return null;

  if (finished) {
    return (
      <div className="juice-done" role="status" aria-live="polite">
        <div className="juice-done__card">
          <div className="juice-done__eyebrow">Glass empty · 100% refreshed</div>
          <p className="juice-done__sub">The pomegranate has been fully consumed.</p>
          <button type="button" className="juice-done__btn" onClick={onReform}>
            Reform Anaar
          </button>
        </div>
      </div>
    );
  }

  const pct = Math.round(level * 100);
  const strawRot = sway * 11;
  const strawX = sway * 14;

  return (
    <div
      className={`drinker ${slurping ? 'is-slurping' : ''} ${reducedMotion ? 'is-reduced' : ''}`}
      onPointerMove={(e) => {
        const norm = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
        targetSwayRef.current = Math.max(-1, Math.min(1, norm));
      }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        slurpRef.current = true;
        setSlurping(true);
        onStartSlurp();
        applySipStep(0.085); // Instant gratifying sip punch on every tap/click!
      }}
      onPointerUp={stopAudio}
      onPointerCancel={stopAudio}
      onPointerLeave={stopAudio}
    >
      {/* Sleek striped glass & antique-brass straw rising from the bottom */}
      <div
        className="straw"
        style={{
          transform: `translateX(calc(-50% + ${strawX}vw)) rotate(${strawRot}deg)`,
        }}
        aria-hidden="true"
      >
        <div className="straw__glass">
          <div className="straw__surge" />
          <div className="straw__stripes" />
          <div className="straw__brass-band straw__brass-band--top" />
          <div className="straw__brass-band straw__brass-band--mid" />
          <div className="straw__shine" />
        </div>
      </div>

      {/* Minimal vertical crimson juice gauge */}
      <div className="juice-gauge" aria-label={`Juice remaining: ${pct}%`}>
        <div className="juice-gauge__track">
          <div className="juice-gauge__fill" style={{ height: `${pct}%` }} />
        </div>
        <span className="juice-gauge__pct">{pct}%</span>
      </div>

      {/* Tactile prompt + instant accessibility Gulp All */}
      <div className="drinker__hud">
        <span className="drinker__prompt">
          <b>Hold</b> or <b>Tap</b> to slurp · <b>Space</b>
        </span>
        <button
          type="button"
          className="drinker__gulp"
          onClick={(e) => {
            e.stopPropagation();
            stopAudio();
            levelRef.current = 0;
            setLevel(0);
            finishedRef.current = true;
            juiceRef.current?.setDrinkState(0, swayRef.current, false);
            onFinish();
          }}
        >
          Gulp All
        </button>
      </div>
    </div>
  );
}
