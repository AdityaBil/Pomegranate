import { useCallback, useEffect, useRef, useState } from 'react';
import { ControlDock } from './components/ControlDock';
import { Crown } from './components/Crown';
import { Preloader } from './components/Preloader';
import { ScreenJuice, type ScreenJuiceHandle } from './components/ScreenJuice';
import { TitleReveal } from './components/TitleReveal';
import { PomegranateExperience } from './three/PomegranateExperience';
import { DEFAULT_UI, type UiState } from './types';

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<PomegranateExperience | null>(null);
  const juiceRef = useRef<ScreenJuiceHandle>(null);
  const uiRef = useRef<UiState>(DEFAULT_UI);

  const [ui, setUi] = useState<UiState>(DEFAULT_UI);
  uiRef.current = ui;
  const [ready, setReady] = useState(false);
  const [minElapsed, setMinElapsed] = useState(false);
  const [preGone, setPreGone] = useState(false);
  const [ctxLost, setCtxLost] = useState(false);
  const [engineError, setEngineError] = useState(false);
  const [interacted, setInteracted] = useState(false);

  // Boot the Three.js stage once (and tear it down cleanly for React strict mode).
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    let engine: PomegranateExperience | null = null;
    try {
      engine = new PomegranateExperience(el, {
        onReady: () => setReady(true),
        onState: (s) => setUi(s),
        onExplodeBurst: () => juiceRef.current?.trigger(),
        onContextLost: () => setCtxLost(true),
        onFirstInteraction: () => setInteracted(true),
      });
      engineRef.current = engine;
    } catch (err) {
      console.error('Anaar: could not start the WebGL stage', err);
      setEngineError(true);
    }
    return () => {
      engineRef.current = null;
      engine?.dispose();
    };
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => setMinElapsed(true), 1700);
    return () => window.clearTimeout(t);
  }, []);

  const booted = ready || engineError || ctxLost;
  const hidePreloader = minElapsed && booted;

  useEffect(() => {
    if (!hidePreloader) return;
    const t = window.setTimeout(() => setPreGone(true), 860);
    return () => window.clearTimeout(t);
  }, [hidePreloader]);

  const handleSlice = useCallback(() => {
    engineRef.current?.sliceOrPeel();
  }, []);

  const handleExplode = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (uiRef.current.stage === 'exploded') {
      // Wipe: the flood clears while the fresh fruit reforms behind it
      juiceRef.current?.wipe();
      engine.resetAll();
    } else {
      engine.explode();
    }
  }, []);

  const handleAutoWipe = useCallback(() => {
    // the juice overlay fades on its own; reform the fruit at the start of that fade
    engineRef.current?.resetAll();
  }, []);

  const handleReset = useCallback(() => {
    engineRef.current?.resetAll();
    juiceRef.current?.clearInstant();
  }, []);

  const handleDisintegrate = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setDisintegrate(!uiRef.current.disintegrating);
  }, []);

  const handleSound = useCallback(() => {
    engineRef.current?.toggleSound();
  }, []);

  const handleReload = useCallback(() => {
    window.location.reload();
  }, []);

  // Keyboard shortcuts: S slice/peel/shake · E explode/wipe · D disintegrate · R reset · M mute
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      switch (e.key.toLowerCase()) {
        case 's':
          e.preventDefault();
          handleSlice();
          break;
        case 'e':
          e.preventDefault();
          handleExplode();
          break;
        case 'd':
          e.preventDefault();
          handleDisintegrate();
          break;
        case 'r':
          e.preventDefault();
          handleReset();
          break;
        case 'm':
          e.preventDefault();
          handleSound();
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleSlice, handleExplode, handleDisintegrate, handleReset, handleSound]);

  const showFallback = (ctxLost || engineError) && hidePreloader;
  const hintVisible = hidePreloader && !showFallback && !interacted;
  const introActive = preGone && !showFallback;

  return (
    <main className={`app ${preGone ? 'is-ready' : ''} ${interacted ? 'is-interacted' : ''}`}>
      <div className="scene-mount" ref={mountRef} />

      <div className="vignette" aria-hidden="true" />
      <div className="mat" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />
      <div className="rail rail--left" aria-hidden="true">
        Punica granatum — a study in garnet
      </div>
      <div className="rail rail--bottom" aria-hidden="true">
        Ruby · Rind · Pith — an evening still life
      </div>

      <TitleReveal introActive={introActive} />

      <div className={`hint ${hintVisible ? 'is-visible' : ''}`} aria-hidden={!hintVisible}>
        <span className="hint__desktop">
          <b>Click</b> the fruit to slice <i /> <b>Drag</b> to orbit <i /> <b>Scroll</b> to zoom
        </span>
        <span className="hint__mobile">
          <b>Tap</b> the fruit to slice <i /> <b>Drag</b> to orbit <i /> <b>Pinch</b> to zoom
        </span>
      </div>

      {ready && !showFallback && (
        <ControlDock
          ui={ui}
          onSlice={handleSlice}
          onExplode={handleExplode}
          onDisintegrate={handleDisintegrate}
          onReset={handleReset}
          onSound={handleSound}
        />
      )}

      <ScreenJuice ref={juiceRef} onAutoWipe={handleAutoWipe} />

      <Preloader hidden={hidePreloader} />

      {showFallback && (
        <div className="fallback" role="alertdialog" aria-modal="true" aria-labelledby="fallback-title" aria-describedby="fallback-copy">
          <div className="fallback__card">
            <Crown uid="fallback" className="fallback__crown" />
            <h2 id="fallback-title">{ctxLost ? 'The stage went dark.' : 'This stage needs WebGL.'}</h2>
            <p id="fallback-copy">
              {ctxLost
                ? 'The graphics context was lost. Reload to bring the pomegranate back into the studio.'
                : 'Anaar renders a real-time 3D pomegranate. Enable hardware acceleration or open this page in a current browser, then reload.'}
            </p>
            <button type="button" onClick={handleReload}>
              Reload the stage
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
