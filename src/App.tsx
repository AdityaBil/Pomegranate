import { useCallback, useEffect, useRef, useState } from 'react';
import { ControlDock } from './components/ControlDock';
import { Crown } from './components/Crown';
import { JuiceDrinker } from './components/JuiceDrinker';
import { NewspaperPopup } from './components/NewspaperPopup';
import { Preloader } from './components/Preloader';
import { ScreenJuice, type ScreenJuiceHandle } from './components/ScreenJuice';
import { TitleReveal } from './components/TitleReveal';
import { PomegranateExperience } from './three/PomegranateExperience';
import { DEFAULT_UI, type InteractionMode, type UiState } from './types';

type JuiceFlow = 'idle' | 'flood' | 'drinking' | 'done';

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<PomegranateExperience | null>(null);
  const juiceRef = useRef<ScreenJuiceHandle>(null);
  const uiRef = useRef<UiState>(DEFAULT_UI);
  const paperTimerRef = useRef(0);
  const paperExitTimerRef = useRef(0);

  const [ui, setUi] = useState<UiState>(DEFAULT_UI);
  uiRef.current = ui;
  const [ready, setReady] = useState(false);
  const [minElapsed, setMinElapsed] = useState(false);
  const [preGone, setPreGone] = useState(false);
  const [ctxLost, setCtxLost] = useState(false);
  const [engineError, setEngineError] = useState(false);
  const [interacted, setInteracted] = useState(false);

  // Newspaper + interactive juice drinking state
  const [juiceFlow, setJuiceFlow] = useState<JuiceFlow>('idle');
  const [paperOpen, setPaperOpen] = useState(false);
  const [paperExiting, setPaperExiting] = useState(false);
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);

  const clearPaperTimers = useCallback(() => {
    if (paperTimerRef.current) {
      window.clearTimeout(paperTimerRef.current);
      paperTimerRef.current = 0;
    }
    if (paperExitTimerRef.current) {
      window.clearTimeout(paperExitTimerRef.current);
      paperExitTimerRef.current = 0;
    }
  }, []);

  // Boot the Three.js stage once (and tear it down cleanly for React strict mode).
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    let engine: PomegranateExperience | null = null;
    try {
      engine = new PomegranateExperience(el, {
        onReady: () => setReady(true),
        onState: (s) => setUi(s),
        onExplodeBurst: (snap) => {
          setSnapshotUrl(snap);
          setJuiceFlow('flood');
          setPaperOpen(false);
          setPaperExiting(false);
          juiceRef.current?.trigger();
          clearPaperTimers();
          // Punchy comedic beat (~1.25s) as crimson floods the lens before slamming in the paper
          paperTimerRef.current = window.setTimeout(() => {
            setPaperOpen(true);
            engineRef.current?.sound.newspaperSlap();
          }, 1250);
        },
        onContextLost: () => setCtxLost(true),
        onFirstInteraction: () => setInteracted(true),
      });
      engineRef.current = engine;
    } catch (err) {
      console.error('Anaar: could not start the WebGL stage', err);
      setEngineError(true);
    }
    return () => {
      clearPaperTimers();
      engineRef.current = null;
      engine?.dispose();
    };
  }, [clearPaperTimers]);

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

  const handleMode = useCallback((mode: InteractionMode) => {
    engineRef.current?.setMode(mode);
  }, []);

  const handleRotateKnife = useCallback((deltaDeg: number) => {
    engineRef.current?.rotateKnifeAngle(deltaDeg);
  }, []);

  const handleSlice = useCallback(() => {
    engineRef.current?.sliceOrPeel();
  }, []);

  const handleReset = useCallback(() => {
    clearPaperTimers();
    setPaperOpen(false);
    setPaperExiting(false);
    setJuiceFlow('idle');
    setSnapshotUrl(null);
    engineRef.current?.sound.stopSlurpLoop();
    engineRef.current?.resetAll();
    juiceRef.current?.clearInstant();
  }, [clearPaperTimers]);

  const handleExplode = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (uiRef.current.stage === 'exploded') {
      clearPaperTimers();
      setPaperOpen(false);
      setPaperExiting(false);
      setJuiceFlow('idle');
      setSnapshotUrl(null);
      engine.sound.stopSlurpLoop();
      juiceRef.current?.wipe();
      engine.resetAll();
    } else {
      engine.explode();
    }
  }, [clearPaperTimers]);

  const handleAutoWipe = useCallback(() => {
    engineRef.current?.resetAll();
    setJuiceFlow('idle');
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

  // Newspaper -> Drink Its Juice choreography
  const handleClosePaper = useCallback(() => {
    if (!paperOpen) return;
    setPaperExiting(true);
    clearPaperTimers();
    paperExitTimerRef.current = window.setTimeout(() => {
      setPaperOpen(false);
      setPaperExiting(false);
    }, 320);
  }, [clearPaperTimers, paperOpen]);

  const handleStartDrinking = useCallback(() => {
    engineRef.current?.sound.ensure();
    engineRef.current?.sound.ui();
    if (paperOpen) {
      setPaperExiting(true);
      clearPaperTimers();
      paperExitTimerRef.current = window.setTimeout(() => {
        setPaperOpen(false);
        setPaperExiting(false);
      }, 320);
    }
    setJuiceFlow('drinking');
  }, [clearPaperTimers, paperOpen]);

  const handleStartSlurp = useCallback(() => {
    engineRef.current?.sound.ensure();
    engineRef.current?.sound.startSlurpLoop();
  }, []);

  const handleStopSlurp = useCallback(() => {
    engineRef.current?.sound.stopSlurpLoop();
  }, []);

  const handleSipPop = useCallback(() => {
    engineRef.current?.sound.ensure();
    engineRef.current?.sound.sipPop();
  }, []);

  const handleDrinkFinish = useCallback(() => {
    engineRef.current?.sound.slurpFinish();
    setJuiceFlow('done');
    juiceRef.current?.wipe();
  }, []);

  // Keyboard shortcuts:
  // 1/O orbit · 2/P pick · 3/K free knife · S slice/peel/shake
  // Q/E depth (when holding seed) or blade angle (in knife mode), else E explode/wipe
  // D disintegrate · R reset · M mute · Escape close newspaper
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;

      const key = e.key.toLowerCase();

      if (key === 'escape') {
        if (paperOpen) {
          e.preventDefault();
          handleClosePaper();
        } else if (uiRef.current.mode !== 'orbit') {
          e.preventDefault();
          handleMode('orbit');
        }
        return;
      }

      if (key === 'r' && !e.repeat) {
        e.preventDefault();
        handleReset();
        return;
      }
      if (key === 'm' && !e.repeat) {
        e.preventDefault();
        handleSound();
        return;
      }

      // Context-aware Q / E nudging while holding a seed or wielding the Free Knife
      const engine = engineRef.current;
      if (key === 'q') {
        if (engine?.isHoldingSeed()) {
          e.preventDefault();
          engine.nudgeSeedDepth(-0.22);
          return;
        }
        if (uiRef.current.mode === 'knife') {
          e.preventDefault();
          engine?.rotateKnifeAngle(-10);
          return;
        }
      }
      if (key === 'e') {
        if (engine?.isHoldingSeed()) {
          e.preventDefault();
          engine.nudgeSeedDepth(0.22);
          return;
        }
        if (uiRef.current.mode === 'knife' && uiRef.current.stage !== 'exploded') {
          e.preventDefault();
          engine?.rotateKnifeAngle(10);
          return;
        }
        if (!e.repeat) {
          e.preventDefault();
          handleExplode();
        }
        return;
      }

      if (e.repeat) return;

      switch (key) {
        case '1':
        case 'o':
          e.preventDefault();
          handleMode('orbit');
          break;
        case '2':
        case 'p':
          e.preventDefault();
          handleMode('pick');
          break;
        case '3':
        case 'k':
          e.preventDefault();
          handleMode('knife');
          break;
        case 's':
          e.preventDefault();
          handleSlice();
          break;
        case 'd':
          e.preventDefault();
          handleDisintegrate();
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleClosePaper, handleDisintegrate, handleExplode, handleMode, handleReset, handleSlice, handleSound, paperOpen]);

  const showFallback = (ctxLost || engineError) && hidePreloader;
  const hintVisible = hidePreloader && !showFallback && !interacted;
  const introActive = preGone && !showFallback;
  const showDrinkPill = ui.stage === 'exploded' && juiceFlow === 'flood' && !paperOpen && !paperExiting;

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
      <div className="credit" aria-label="Created by Aditya aka Aurelius">
        Created by Aditya aka Aurelius
      </div>

      <TitleReveal introActive={introActive} />

      <div className={`hint ${hintVisible ? 'is-visible' : ''}`} aria-hidden={!hintVisible}>
        <span className="hint__desktop">
          <b>Click</b> to slice <i /> <b>1·2·3</b> Orbit · Pick · Knife <i /> <b>Drag</b> to orbit
        </span>
        <span className="hint__mobile">
          <b>Tap</b> to slice <i /> <b>Pick</b> seeds <i /> <b>Knife</b> to carve
        </span>
      </div>

      {ready && !showFallback && juiceFlow !== 'drinking' && juiceFlow !== 'done' && (
        <ControlDock
          ui={ui}
          onMode={handleMode}
          onRotateKnife={handleRotateKnife}
          onSlice={handleSlice}
          onExplode={handleExplode}
          onDisintegrate={handleDisintegrate}
          onReset={handleReset}
          onSound={handleSound}
        />
      )}

      {/* Juice flood overlay stays wet until drunk or wiped */}
      <ScreenJuice ref={juiceRef} onAutoWipe={handleAutoWipe} allowAutoWipe={false} />

      {/* Newspaper slam popup after explosion */}
      <NewspaperPopup
        open={paperOpen}
        exiting={paperExiting}
        snapshotUrl={snapshotUrl}
        ui={ui}
        onDrinkJuice={handleStartDrinking}
        onClose={handleClosePaper}
      />

      {/* Floating pill if user dismissed the newspaper while juice remains on screen */}
      {showDrinkPill && (
        <button type="button" className="drink-pill" onClick={handleStartDrinking}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M16 2 13 9" />
            <path d="M6 9h12l-1.5 11.5a2 2 0 0 1-2 1.5H9.5a2 2 0 0 1-2-1.5L6 9Z" />
          </svg>
          <span>Drink Juice</span>
        </button>
      )}

      {/* Interactive straw drinking experience */}
      <JuiceDrinker
        active={juiceFlow === 'drinking'}
        finished={juiceFlow === 'done'}
        reducedMotion={ui.reducedMotion}
        juiceRef={juiceRef}
        onStartSlurp={handleStartSlurp}
        onStopSlurp={handleStopSlurp}
        onSipPop={handleSipPop}
        onFinish={handleDrinkFinish}
        onReform={handleReset}
      />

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
