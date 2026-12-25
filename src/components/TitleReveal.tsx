import { useEffect, useRef, useState } from 'react';
import { Crown } from './Crown';

const MAX_STAMPS = 18;
const BLOB_COUNT = 20; // 0 = spring head, 1..18 = wake stamps, 19 = touch ripple

interface Stamp {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  born: number;
  life: number;
}

interface IdlePulse {
  type: 'intro' | 'ripple';
  start: number;
  dur: number;
  x0: number;
  y0: number;
}

interface LiquidState {
  W: number;
  H: number;
  sx: number;
  sy: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
  hasPos: boolean;
  hovering: boolean;
  lastMove: number;
  headR: number;
  headRTarget: number;
  svx: number;
  svy: number;
  stamps: Stamp[];
  lastStampX: number;
  lastStampY: number;
  lastStampT: number;
  idle: IdlePulse | null;
  introPlayed: boolean;
  introAt: number;
  lastFrame: number;
  frameCount: number;
}

function makeState(): LiquidState {
  return {
    W: 420,
    H: 280,
    sx: 0,
    sy: 0,
    vx: 0,
    vy: 0,
    tx: 0,
    ty: 0,
    hasPos: false,
    hovering: false,
    lastMove: -1e9,
    headR: 0,
    headRTarget: 0,
    svx: 0,
    svy: 0,
    stamps: [],
    lastStampX: 0,
    lastStampY: 0,
    lastStampT: 0,
    idle: null,
    introPlayed: false,
    introAt: 0,
    lastFrame: 0,
    frameCount: 0,
  };
}

/**
 * Editorial "Anaar" lockup. Base is clean ivory; a gooey SVG mask trails the pointer and
 * reveals a pixel-aligned CRT duplicate (scanlines, RGB split, phosphor bloom, jitter).
 */
export function TitleReveal({ introActive }: { introActive: boolean }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const blobRefs = useRef<Array<SVGEllipseElement | null>>([]);
  const turbRef = useRef<SVGFETurbulenceElement>(null);
  const stateRef = useRef<LiquidState>(makeState());
  const ripplePlayed = useRef(false);
  const introRef = useRef(introActive);
  introRef.current = introActive;

  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [floatHover, setFloatHover] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Reduced-motion fallback: only track hover for a static RGB glow, no loop, no jitter.
  useEffect(() => {
    if (!reduced) {
      setFloatHover(false);
      return;
    }
    const onMove = (e: PointerEvent) => {
      const r = frameRef.current?.getBoundingClientRect();
      if (!r) return;
      setFloatHover(e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [reduced]);

  useEffect(() => {
    if (reduced) return;
    const frame = frameRef.current;
    if (!frame) return;
    const S = stateRef.current;
    let raf = 0;
    let disposed = false;

    const measure = () => {
      const r = frame.getBoundingClientRect();
      S.W = Math.max(1, r.width);
      S.H = Math.max(1, r.height);
    };
    measure();

    const localPoint = (e: PointerEvent) => {
      const r = frame.getBoundingClientRect();
      return {
        x: e.clientX - r.left,
        y: e.clientY - r.top,
        w: Math.max(1, r.width),
        h: Math.max(1, r.height),
        inside: e.clientX >= r.left - 8 && e.clientX <= r.right + 8 && e.clientY >= r.top - 8 && e.clientY <= r.bottom + 8,
      };
    };

    const addStamps = (x: number, y: number, now: number) => {
      const dt = Math.max(8, now - S.lastStampT);
      const dx = x - S.lastStampX;
      const dy = y - S.lastStampY;
      const dist = Math.hypot(dx, dy);
      if (dist < 5.5 && now - S.lastStampT < 55) return;
      const vx = (dx / dt) * 1000;
      const vy = (dy / dt) * 1000;
      const steps = Math.min(6, Math.max(1, Math.ceil(dist / 13)));
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const r = Math.min(38, 15 + dist * 0.24) * (0.82 + Math.random() * 0.36);
        S.stamps.push({
          x: S.lastStampX + dx * t + (Math.random() - 0.5) * 4,
          y: S.lastStampY + dy * t + (Math.random() - 0.5) * 4,
          vx,
          vy,
          r,
          born: now - (1 - t) * 10,
          life: 560 + Math.random() * 240,
        });
      }
      while (S.stamps.length > MAX_STAMPS) S.stamps.shift();
      S.lastStampX = x;
      S.lastStampY = y;
      S.lastStampT = now;
    };

    const onMove = (e: PointerEvent) => {
      const p = localPoint(e);
      S.W = p.w;
      S.H = p.h;
      const wasHovering = S.hovering;
      S.hovering = p.inside;
      if (p.inside) {
        if (!wasHovering) {
          // re-entry: snap the spring head so no stray line tears across the lockup
          S.sx = p.x;
          S.sy = p.y;
          S.vx = 0;
          S.vy = 0;
          S.svx = 0;
          S.svy = 0;
          S.hasPos = true;
          S.lastStampX = p.x;
          S.lastStampY = p.y;
          S.lastStampT = performance.now() - 200;
        }
        S.idle = null;
        S.tx = p.x;
        S.ty = p.y;
        const now = performance.now();
        S.lastMove = now;
        S.headRTarget = Math.min(48, Math.max(27, S.W * 0.108));
        addStamps(p.x, p.y, now);
      } else {
        S.headRTarget = 0;
      }
    };

    const onDown = (e: PointerEvent) => {
      const p = localPoint(e);
      S.W = p.w;
      S.H = p.h;
      if (!p.inside) return;
      if (!S.hovering) {
        S.sx = p.x;
        S.sy = p.y;
        S.vx = 0;
        S.vy = 0;
        S.hasPos = true;
        S.lastStampT = 0;
      }
      S.hovering = true;
      S.idle = null;
      S.tx = p.x;
      S.ty = p.y;
      const now = performance.now();
      S.lastMove = now;
      S.headRTarget = Math.min(48, Math.max(27, S.W * 0.108));
      addStamps(p.x, p.y, now);
      if (e.pointerType !== 'mouse' && !ripplePlayed.current) {
        ripplePlayed.current = true;
        S.idle = { type: 'ripple', start: now, dur: 950, x0: p.x, y0: p.y };
      }
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') {
        S.hovering = false;
        S.headRTarget = 0;
        S.lastMove = -1e9;
      }
    };

    const onDocLeave = () => {
      S.hovering = false;
      S.headRTarget = 0;
    };

    const setEllipse = (idx: number, cx: number, cy: number, rx: number, ry: number, ang: number) => {
      const el = blobRefs.current[idx];
      if (!el) return;
      if (rx < 0.3 || ry < 0.3) {
        el.setAttribute('rx', '0');
        el.setAttribute('ry', '0');
        return;
      }
      const cxs = cx.toFixed(1);
      const cys = cy.toFixed(1);
      el.setAttribute('cx', cxs);
      el.setAttribute('cy', cys);
      el.setAttribute('rx', rx.toFixed(1));
      el.setAttribute('ry', ry.toFixed(1));
      el.setAttribute('transform', `rotate(${ang.toFixed(1)} ${cxs} ${cys})`);
    };

    const loop = (now: number) => {
      if (disposed) return;
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.033, Math.max(0.001, (now - (S.lastFrame || now)) / 1000));
      S.lastFrame = now;

      // ambient single ripple once the preloader clears (skipped if already touched)
      if (!S.introPlayed && introRef.current && !S.hovering && !S.idle) {
        if (S.introAt === 0) S.introAt = now + 1500;
        if (now >= S.introAt) {
          S.introPlayed = true;
          S.idle = { type: 'intro', start: now, dur: 1700, x0: 0, y0: 0 };
          S.lastStampT = 0;
          S.hasPos = true;
        }
      }

      // cull healed stamps in place
      let w = 0;
      for (let i = 0; i < S.stamps.length; i++) {
        const st = S.stamps[i];
        if (now - st.born < st.life) S.stamps[w++] = st;
      }
      S.stamps.length = w;

      if (S.idle) {
        const it = S.idle;
        const p = Math.min(1, Math.max(0, (now - it.start) / it.dur));
        if (it.type === 'intro') {
          const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
          const x = S.W * (0.1 + 0.8 * e) + Math.sin(p * 11) * 5;
          const y = S.H * (0.57 - 0.23 * e) + Math.sin(p * Math.PI * 2) * 11;
          S.tx = x;
          S.ty = y;
          S.lastMove = now;
          S.headRTarget = Math.min(46, Math.max(26, S.W * 0.1));
          if (p < 0.99) addStamps(x, y, now);
          if (p >= 1) {
            S.idle = null;
            S.headRTarget = 0;
          }
        } else if (p >= 1) {
          S.idle = null;
        }
      }

      // spring-smoothed head with viscous overshoot
      const active = S.hasPos && (S.hovering || S.idle !== null || S.headR > 0.3 || Math.hypot(S.vx, S.vy) > 0.5);
      if (active) {
        const k = 180;
        const c = 22;
        const ax = (S.tx - S.sx) * k - S.vx * c;
        const ay = (S.ty - S.sy) * k - S.vy * c;
        S.vx += ax * dt;
        S.vy += ay * dt;
        S.sx += S.vx * dt;
        S.sy += S.vy * dt;
      }
      const sf = 1 - Math.exp(-dt * 14);
      S.svx += (S.vx - S.svx) * sf;
      S.svy += (S.vy - S.svy) * sf;

      let targetR = 0;
      if (S.hovering && now - S.lastMove < 115) targetR = S.headRTarget;
      if (S.idle && S.idle.type === 'intro') targetR = S.headRTarget;
      const rate = targetR > S.headR ? 16 : 5.2;
      S.headR += (targetR - S.headR) * (1 - Math.exp(-dt * rate));
      if (targetR === 0 && S.headR < 0.35) S.headR = 0;

      // paint blobs: spring head, fading velocity-stretched stamps, ripple ring
      const sp = Math.hypot(S.svx, S.svy);
      const elong = Math.min(0.8, sp / 1050);
      if (S.headR > 0.3) {
        const ang = (Math.atan2(S.svy, S.svx) * 180) / Math.PI;
        const R = S.headR;
        setEllipse(0, S.sx, S.sy, R * (1 + elong * 0.85), R * (1 - elong * 0.32), ang);
      } else {
        setEllipse(0, 0, 0, 0, 0, 0);
      }
      for (let i = 0; i < MAX_STAMPS; i++) {
        const st = S.stamps[i];
        if (!st) {
          setEllipse(i + 1, 0, 0, 0, 0, 0);
          continue;
        }
        const age = now - st.born;
        const k = Math.min(1, Math.max(0, 1 - age / st.life));
        const r = st.r * Math.pow(k, 1.15) * 0.8;
        const ssp = Math.hypot(st.vx, st.vy);
        const el = Math.min(0.65, ssp / 1500);
        const ang = (Math.atan2(st.vy, st.vx) * 180) / Math.PI;
        setEllipse(i + 1, st.x, st.y, r * (1 + el * 0.75), r * (1 - el * 0.28), ang);
      }
      if (S.idle && S.idle.type === 'ripple') {
        const p = Math.min(1, Math.max(0, (now - S.idle.start) / S.idle.dur));
        const rr = (14 + 52 * Math.sin(p * Math.PI)) * (1 - p * 0.82);
        setEllipse(19, S.idle.x0, S.idle.y0, rr, rr * 0.94, 0);
      } else {
        setEllipse(19, 0, 0, 0, 0, 0);
      }

      // slow turbulence morph for organic, wobbling liquid edges
      if (S.frameCount++ % 3 === 0) {
        const t = now * 0.001;
        turbRef.current?.setAttribute(
          'baseFrequency',
          `${(0.011 + 0.003 * Math.sin(t * 0.9)).toFixed(4)} ${(0.017 + 0.005 * Math.cos(t * 0.7)).toFixed(4)}`,
        );
      }
    };

    window.addEventListener('resize', measure);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    document.documentElement.addEventListener('pointerleave', onDocLeave);
    raf = requestAnimationFrame(loop);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      document.documentElement.removeEventListener('pointerleave', onDocLeave);
      S.idle = null;
      S.stamps.length = 0;
    };
  }, [reduced]);

  return (
    <div
      ref={frameRef}
      className={`title-frame ${reduced ? 'is-reduced' : ''} ${floatHover ? 'is-hover' : ''}`}
      aria-label="Anaar — a study in garnet"
    >
      <div className="title-layer title-base">
        <Crown uid="base" className="title-crown" />
        <h1 className="wordmark">Anaar</h1>
        <div className="title-sub">
          <span>Punica granatum</span>
          <i aria-hidden="true" />
          <span>Studio Nº 01</span>
        </div>
      </div>

      {!reduced && (
        <svg className="title-crt" aria-hidden="true" focusable="false">
          <defs>
            <filter id="anaar-goo" x="-25%" y="-25%" width="150%" height="150%" colorInterpolationFilters="sRGB">
              <feGaussianBlur in="SourceGraphic" stdDeviation="8.5" result="blur" />
              <feColorMatrix
                in="blur"
                mode="matrix"
                values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -9.5"
                result="goo"
              />
              <feTurbulence
                ref={turbRef}
                type="fractalNoise"
                baseFrequency="0.011 0.017"
                numOctaves="2"
                seed="7"
                result="noise"
              />
              <feDisplacementMap in="goo" in2="noise" scale="19" xChannelSelector="R" yChannelSelector="G" />
            </filter>
            <mask id="anaar-liquid-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
              <rect x="0" y="0" width="100%" height="100%" fill="black" />
              <g fill="white" filter="url(#anaar-goo)">
                {Array.from({ length: BLOB_COUNT }, (_, i) => (
                  <ellipse
                    key={i}
                    ref={(el) => {
                      blobRefs.current[i] = el;
                    }}
                    cx="0"
                    cy="0"
                    rx="0"
                    ry="0"
                    fill="white"
                  />
                ))}
              </g>
            </mask>
          </defs>
          <g mask="url(#anaar-liquid-mask)">
            <foreignObject x="0" y="0" width="100%" height="100%">
              <div
                {...({ xmlns: 'http://www.w3.org/1999/xhtml' } as Record<string, string>)}
                className="title-layer title-crt-inner"
              >
                <Crown uid="crt" className="title-crown title-crown--crt" />
                <div className="wordmark wordmark--crt" data-text="Anaar">
                  Anaar
                </div>
                <div className="title-sub title-sub--crt">
                  <span>Punica granatum</span>
                  <i aria-hidden="true" />
                  <span>Studio Nº 01</span>
                </div>
                <div className="crt-scanlines" aria-hidden="true" />
                <div className="crt-sweep" aria-hidden="true" />
                <div className="crt-vignette" aria-hidden="true" />
              </div>
            </foreignObject>
          </g>
        </svg>
      )}
    </div>
  );
}
