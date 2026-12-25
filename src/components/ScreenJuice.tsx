import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { clamp, easeInOut, easeOutCubic, lerp, mulberry32, smoothstep } from '../three/utils';

export interface ScreenJuiceHandle {
  trigger: () => void;
  wipe: () => void;
  clearInstant: () => void;
  setDrinkState: (level: number, sway: number, slurping: boolean) => void;
  triggerSipSplash: (intensity: number) => void;
}

interface ScreenJuiceProps {
  onAutoWipe: () => void;
  /** Disabled during the Newspaper + Drink Juice flow so users read & drink at their own pace. */
  allowAutoWipe?: boolean;
}

interface Rivulet {
  kind: 'top' | 'lens' | 'side';
  x0: number;
  y0: number;
  delay: number;
  speed: number;
  maxLen: number;
  width: number;
  wobA: number;
  wobF: number;
  wobP: number;
  headR: number;
  alpha: number;
  hue: number;
  light: number;
  filled: boolean;
}

interface Blob {
  x: number;
  y: number;
  r: number;
  delay: number;
  alpha: number;
  seed: number;
  hue: number;
  light?: number;
  kind: 'top' | 'side' | 'lens';
}

interface LensDrop {
  x: number;
  y: number;
  r: number;
  delay: number;
  tilt: number;
  alpha: number;
}

interface Bubble {
  x: number;
  y: number;
  r: number;
  vy: number;
  wobP: number;
  life: number;
  maxLife: number;
}

interface JuiceSim {
  phase: 'idle' | 'flood' | 'hold' | 'clear';
  age: number;
  flood: number;
  clear: number;
  clearDur: number;
  autoWipeFired: boolean;
  drinkLevel: number;
  drinkSway: number;
  slurping: boolean;
  sloshEnergy: number;
  sloshPhase: number;
  bubbleAccum: number;
  bubbles: Bubble[];
  w: number;
  h: number;
  dpr: number;
  rivulets: Rivulet[];
  blobs: Blob[];
  drops: LensDrop[];
  lensBlobs: Blob[];
  lastNow: number;
}

const HOLD_SECONDS = 9.0;

function makeSim(): JuiceSim {
  return {
    phase: 'idle',
    age: 0,
    flood: 0,
    clear: 0,
    clearDur: 1,
    autoWipeFired: false,
    drinkLevel: 1,
    drinkSway: 0,
    slurping: false,
    sloshEnergy: 0,
    sloshPhase: 0,
    bubbleAccum: 0,
    bubbles: [],
    w: 1,
    h: 1,
    dpr: 1,
    rivulets: [],
    blobs: [],
    drops: [],
    lensBlobs: [],
    lastNow: 0,
  };
}

/**
 * Full-viewport crimson juice film for the Explode action. Canvas-rendered so the
 * viscous rivulets, bulbous heads, highlights, sloshing draining meniscus, and rising
 * air bubbles stay crisp and cheap. Sits beneath the HTML controls; never intercepts pointers.
 */
export const ScreenJuice = forwardRef<ScreenJuiceHandle, ScreenJuiceProps>(function ScreenJuice(
  { onAutoWipe, allowAutoWipe = false },
  ref,
) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const simRef = useRef<JuiceSim>(makeSim());
  const rafRef = useRef(0);
  const autoRef = useRef(onAutoWipe);
  autoRef.current = onAutoWipe;
  const allowAutoRef = useRef(allowAutoWipe);
  allowAutoRef.current = allowAutoWipe;

  const stopLoop = () => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
  };

  const buildScene = (sim: JuiceSim) => {
    const w = sim.w, h = sim.h;
    const rng = mulberry32(Math.floor(performance.now() % 100000) + 17);
    const s = clamp(w / 1180, 0.62, 1.3);
    const minD = Math.min(w, h);
    const narrow = w < 760;
    const blobs: Blob[] = [];
    const lensBlobs: Blob[] = [];
    const drops: LensDrop[] = [];
    const rivulets: Rivulet[] = [];

    const sideEach = narrow ? 2 : 4;
    for (const sideX of [0.02, 0.98]) {
      for (let i = 0; i < sideEach; i++) {
        const f = (i + 0.35) / sideEach;
        const r = lerp(minD * 0.05, minD * 0.115, rng()) * (1.1 - f * 0.35);
        blobs.push({
          x: sideX * w + (sideX < 0.5 ? r * 0.4 : -r * 0.4) + (rng() - 0.5) * 18,
          y: h * (0.04 + f * 0.4),
          r,
          delay: 0.08 + rng() * 0.3 + f * 0.2,
          alpha: 0.66 + rng() * 0.14,
          seed: rng() * 100,
          hue: 344 + rng() * 9,
          light: 26 + rng() * 5,
          kind: 'side',
        });
      }
    }
    const lensCount = narrow ? 4 : 6;
    for (let i = 0; i < lensCount; i++) {
      const x = w * (0.2 + rng() * 0.58);
      const y = h * (0.12 + rng() * 0.38);
      const r = minD * (0.036 + rng() * 0.05) * (narrow ? 0.9 : 1.0);
      lensBlobs.push({
        x, y, r,
        delay: 0.06 + rng() * 0.26,
        alpha: 0.36 + rng() * 0.14,
        seed: rng() * 100,
        hue: 347 + rng() * 7,
        light: 26 + rng() * 4,
        kind: 'lens',
      });
    }
    const dropCount = narrow ? 22 : 38;
    for (let i = 0; i < dropCount; i++) {
      drops.push({
        x: w * (0.03 + rng() * 0.94),
        y: h * (0.04 + rng() * 0.72),
        r: (1.4 + rng() * 4.8) * s * (rng() < 0.14 ? 2.2 : 1),
        delay: 0.12 + rng() * 0.42,
        tilt: (rng() - 0.5) * 0.7,
        alpha: 0.55 + rng() * 0.35,
      });
    }
    const topRiv = narrow ? 6 : 8;
    for (let i = 0; i < topRiv; i++) {
      const x0 = w * (0.045 + rng() * 0.91);
      const baseW = lerp(5.2, 12.5, Math.pow(rng(), 1.5)) * s;
      rivulets.push({
        kind: 'top',
        x0,
        y0: -4,
        delay: 0.16 + rng() * 1.05,
        speed: lerp(15, 36, rng()) * s,
        maxLen: h * lerp(0.58, 1.05, rng()),
        width: baseW,
        wobA: lerp(2.5, 7.5, rng()) * s,
        wobF: lerp(0.006, 0.014, rng()),
        wobP: rng() * 10,
        headR: baseW * lerp(1.18, 1.52, rng()),
        alpha: 0.86 + rng() * 0.1,
        hue: 347 + rng() * 8,
        light: 28 + rng() * 6,
        filled: false,
      });
    }
    const lensRiv = narrow ? 2 : 3;
    for (let i = 0; i < lensRiv; i++) {
      const src = lensBlobs[Math.floor(rng() * lensBlobs.length)];
      const x0 = src.x + (rng() - 0.5) * src.r * 0.45;
      const y0 = src.y + src.r * 0.34;
      const baseW = lerp(3.8, 7.8, rng()) * s;
      rivulets.push({
        kind: 'lens',
        x0,
        y0,
        delay: 0.3 + rng() * 0.75,
        speed: lerp(13, 30, rng()) * s,
        maxLen: h * lerp(0.16, 0.4, rng()),
        width: baseW,
        wobA: lerp(1.6, 5.5, rng()) * s,
        wobF: lerp(0.008, 0.018, rng()),
        wobP: rng() * 10,
        headR: baseW * lerp(1.2, 1.55, rng()),
        alpha: 0.82 + rng() * 0.12,
        hue: 346 + rng() * 8,
        light: 28 + rng() * 6,
        filled: false,
      });
    }
    const sideRiv = narrow ? 2 : 3;
    const sides = blobs.filter((b) => b.kind === 'side');
    for (let i = 0; i < sideRiv && sides.length > 0; i++) {
      const src = sides[Math.floor(rng() * sides.length)];
      const x0 = src.x + (rng() - 0.5) * src.r * 0.35;
      const y0 = src.y + src.r * 0.4;
      const baseW = lerp(4.2, 8.4, rng()) * s;
      rivulets.push({
        kind: 'side',
        x0,
        y0,
        delay: 0.4 + rng() * 0.8,
        speed: lerp(11, 24, rng()) * s,
        maxLen: Math.min(h - y0 - 10, h * lerp(0.2, 0.42, rng())),
        width: baseW,
        wobA: lerp(2, 6, rng()) * s,
        wobF: lerp(0.007, 0.015, rng()),
        wobP: rng() * 10,
        headR: baseW * lerp(1.2, 1.5, rng()),
        alpha: 0.82 + rng() * 0.12,
        hue: 346 + rng() * 8,
        light: 27 + rng() * 6,
        filled: false,
      });
    }

    sim.blobs = blobs;
    sim.lensBlobs = lensBlobs;
    sim.drops = drops;
    sim.rivulets = rivulets;
  };

  const resizeCanvas = (sim: JuiceSim) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    sim.w = w;
    sim.h = h;
    sim.dpr = dpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  };

  const drawBlob = (ctx: CanvasRenderingContext2D, b: Blob, age: number, scaleTo: number) => {
    const grow = easeOutCubic(clamp((age - b.delay) / (b.kind === 'lens' ? 0.3 : 0.5), 0, 1));
    if (grow <= 0.001) return;
    const r = b.r * scaleTo * (0.34 + 0.66 * grow);
    const wobble = 1 + Math.sin(age * 0.8 + b.seed) * 0.02;
    const light = b.light ?? 30;
    ctx.save();
    for (let k = 0; k < 4; k++) {
      const ang = b.seed + k * 1.75;
      const off = k === 0 ? 0 : r * (0.3 + 0.11 * Math.sin(b.seed * k));
      const cx = b.x + Math.cos(ang) * off;
      const cy = b.y + Math.sin(ang) * off * 0.78;
      const rr = r * (k === 0 ? 1.05 : 0.56 + 0.1 * Math.sin(b.seed + k)) * wobble;
      const g = ctx.createRadialGradient(cx - rr * 0.18, cy - rr * 0.2, rr * 0.05, cx, cy, rr * 1.12);
      g.addColorStop(0, `hsla(${b.hue + 1}, 86%, ${light + 2}%, ${b.alpha * 0.9})`);
      g.addColorStop(0.45, `hsla(${b.hue}, 86%, ${light - 3}%, ${b.alpha * 0.86})`);
      g.addColorStop(0.8, `hsla(${b.hue - 3}, 88%, ${Math.max(9, light - 10)}%, ${b.alpha * 0.7})`);
      g.addColorStop(1, `hsla(${b.hue - 5}, 88%, ${Math.max(7, light - 16)}%, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.fill();
    }
    const hx = b.x - r * 0.24, hy = b.y - r * 0.28;
    const sheen = ctx.createRadialGradient(hx, hy, 0, hx, hy, r * 0.68);
    sheen.addColorStop(0, `rgba(255, 214, 208, ${0.11 * b.alpha * grow})`);
    sheen.addColorStop(0.4, `rgba(255, 136, 148, ${0.045 * b.alpha * grow})`);
    sheen.addColorStop(1, 'rgba(255, 110, 120, 0)');
    ctx.fillStyle = sheen;
    ctx.beginPath();
    ctx.ellipse(hx, hy, r * 0.62, r * 0.28, -0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(255, 240, 234, ${0.26 * grow})`;
    ctx.beginPath();
    ctx.ellipse(b.x - r * 0.36, b.y - r * 0.38, r * 0.065, r * 0.028, -0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const drawTopPool = (ctx: CanvasRenderingContext2D, sim: JuiceSim, age: number, fl: number) => {
    const { w, h } = sim;
    const grow = easeOutCubic(clamp((age - 0.015) / 0.46, 0, 1));
    if (grow <= 0.001) return;
    const drift = age * 0.07;
    const n = 72;
    const edge: Array<[number, number]> = [];
    for (let i = 0; i <= n; i++) {
      const x = (i / n) * w;
      const t = x / w;
      const swell =
        0.072 +
        0.03 * Math.sin(t * 6.9 + 1.3 + drift * 0.4) +
        0.02 * Math.sin(t * 14.3 + 0.7 - drift * 0.25) +
        0.011 * Math.sin(t * 27.0 + drift);
      edge.push([x, (-0.02 + swell * grow) * h]);
    }
    const area = new Path2D();
    area.moveTo(-2, -2);
    area.lineTo(w + 2, -2);
    for (let i = n; i >= 0; i--) area.lineTo(edge[i][0], edge[i][1]);
    area.closePath();

    ctx.save();
    ctx.clip(area);
    const body = ctx.createLinearGradient(0, 0, 0, h * 0.15);
    body.addColorStop(0, `hsla(352, 82%, 24%, ${0.95 * fl})`);
    body.addColorStop(0.45, `hsla(348, 88%, 20%, ${0.96 * fl})`);
    body.addColorStop(0.86, `hsla(346, 90%, 15%, ${0.95 * fl})`);
    body.addColorStop(1, `hsla(345, 92%, 10%, ${0.94 * fl})`);
    ctx.fillStyle = body;
    ctx.fillRect(0, 0, w, h * 0.2);
    const sheen = ctx.createLinearGradient(0, 0, 0, h * 0.11);
    sheen.addColorStop(0, `rgba(255, 192, 190, ${0.2 * fl})`);
    sheen.addColorStop(0.35, `rgba(255, 136, 148, ${0.08 * fl})`);
    sheen.addColorStop(1, 'rgba(255, 120, 130, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h * 0.11);
    const spec = ctx.createRadialGradient(w * 0.3, h * 0.03, 0, w * 0.3, h * 0.03, w * 0.24);
    spec.addColorStop(0, `rgba(255, 226, 222, ${0.16 * fl})`);
    spec.addColorStop(0.5, `rgba(255, 150, 160, ${0.05 * fl})`);
    spec.addColorStop(1, 'rgba(255, 120, 130, 0)');
    ctx.fillStyle = spec;
    ctx.fillRect(0, 0, w * 0.6, h * 0.1);
    const spec2 = ctx.createRadialGradient(w * 0.74, h * 0.028, 0, w * 0.74, h * 0.028, w * 0.18);
    spec2.addColorStop(0, `rgba(255, 214, 212, ${0.12 * fl})`);
    spec2.addColorStop(0.55, `rgba(255, 140, 152, ${0.035 * fl})`);
    spec2.addColorStop(1, 'rgba(255, 120, 130, 0)');
    ctx.fillStyle = spec2;
    ctx.fillRect(w * 0.5, 0, w * 0.5, h * 0.09);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      if (i === 0) ctx.moveTo(edge[i][0], edge[i][1]);
      else ctx.lineTo(edge[i][0], edge[i][1]);
    }
    ctx.strokeStyle = `rgba(22, 0, 6, ${0.5 * fl})`;
    ctx.lineWidth = Math.max(2.5, h * 0.005);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const y = edge[i][1] - Math.max(3, h * 0.008);
      if (i === 0) ctx.moveTo(edge[i][0], y);
      else ctx.lineTo(edge[i][0], y);
    }
    ctx.strokeStyle = `rgba(255, 150, 160, ${0.26 * fl})`;
    ctx.lineWidth = Math.max(1, h * 0.0018);
    ctx.stroke();
    ctx.restore();
  };

  const drawRivulets = (ctx: CanvasRenderingContext2D, sim: JuiceSim, age: number, drainShiftY: number) => {
    const { w, h } = sim;
    void w;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    for (const rv of sim.rivulets) {
      const local = age - rv.delay;
      if (local <= 0.02) continue;
      const length = Math.min(rv.maxLen, local * rv.speed);
      if (length < 1.5) continue;
      const y0 = rv.y0 + drainShiftY * 0.35;
      const yEnd = Math.min(h + 34, y0 + length);
      const xAt = (y: number) => {
        const d = Math.max(0, y - y0);
        const env = smoothstep(0, 130, d);
        return (
          rv.x0 +
          rv.wobA * Math.sin(y * rv.wobF + rv.wobP) * env +
          rv.wobA * 0.34 * Math.sin(y * rv.wobF * 2.3 + rv.wobP * 1.7) * smoothstep(0, 70, d)
        );
      };
      const widthAt = (y: number) => {
        const d = Math.max(0, y - y0);
        const body = 0.44 + 0.56 * Math.pow(smoothstep(0, Math.max(55, length), d), 0.7);
        const neck = 1 - 0.1 * Math.exp(-Math.pow((length - d - rv.headR * 0.9) / (rv.headR * 1.4), 2));
        return (rv.width * body * neck) / 2;
      };

      const pts: Array<[number, number, number]> = [];
      const step = 6;
      for (let y = y0 + 1; y < yEnd - 2; y += step) pts.push([y, xAt(y), widthAt(y)]);
      pts.push([yEnd - 2, xAt(yEnd - 2), widthAt(yEnd - 2)]);
      const n = pts.length;
      if (n < 2) continue;

      ctx.beginPath();
      ctx.moveTo(pts[0][1] - pts[0][2] - 1.6, pts[0][0]);
      for (let i = 0; i < n; i++) ctx.lineTo(pts[i][1] - pts[i][2] - 1.6, pts[i][0]);
      for (let i = n - 1; i >= 0; i--) ctx.lineTo(pts[i][1] + pts[i][2] + 1.6, pts[i][0]);
      ctx.closePath();
      ctx.fillStyle = `hsla(${rv.hue - 6}, 88%, 9%, 0.62)`;
      ctx.fill();

      const grad = ctx.createLinearGradient(0, y0, 0, Math.max(y0 + 20, yEnd));
      grad.addColorStop(0, `hsla(${rv.hue}, 88%, ${rv.light - 5}%, 0.78)`);
      grad.addColorStop(0.45, `hsla(${rv.hue - 1}, 88%, ${rv.light}%, 0.88)`);
      grad.addColorStop(1, `hsla(${rv.hue - 3}, 90%, ${rv.light - 3}%, 0.93)`);
      ctx.beginPath();
      ctx.moveTo(pts[0][1] - pts[0][2], pts[0][0]);
      for (let i = 0; i < n; i++) ctx.lineTo(pts[i][1] - pts[i][2], pts[i][0]);
      for (let i = n - 1; i >= 0; i--) ctx.lineTo(pts[i][1] + pts[i][2], pts[i][0]);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = pts[i][1] - pts[i][2] * 0.34;
        if (i === 0) ctx.moveTo(x, pts[i][0]);
        else ctx.lineTo(x, pts[i][0]);
      }
      const streak = ctx.createLinearGradient(0, y0, 0, Math.max(y0 + 20, yEnd));
      streak.addColorStop(0, 'rgba(255, 170, 178, 0.12)');
      streak.addColorStop(0.65, 'rgba(255, 165, 175, 0.3)');
      streak.addColorStop(1, 'rgba(255, 224, 224, 0.62)');
      ctx.strokeStyle = streak;
      ctx.lineWidth = Math.max(1, rv.width * 0.22);
      ctx.stroke();

      const hy = yEnd - 2;
      const hx = xAt(hy);
      const slope = (xAt(hy + 6) - xAt(hy - 6)) / 12;
      const r = rv.headR;
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(Math.atan(slope) * 0.85);
      ctx.fillStyle = 'rgba(30, 1, 6, 0.38)';
      ctx.beginPath();
      ctx.ellipse(0, r * 0.34, r * 0.98, r * 1.3, 0, 0, Math.PI * 2);
      ctx.fill();
      const head = ctx.createRadialGradient(-r * 0.28, -r * 0.5, r * 0.05, 0, 0, r * 1.65);
      head.addColorStop(0, `hsla(${rv.hue + 2}, 92%, ${rv.light + 22}%, 0.97)`);
      head.addColorStop(0.22, `hsla(${rv.hue}, 90%, ${rv.light + 6}%, 0.97)`);
      head.addColorStop(0.55, `hsla(${rv.hue - 3}, 90%, ${rv.light - 3}%, 0.97)`);
      head.addColorStop(0.84, `hsla(${rv.hue - 6}, 92%, 13%, 0.97)`);
      head.addColorStop(1, `hsla(${rv.hue - 8}, 92%, 8%, 0.92)`);
      ctx.fillStyle = head;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.84, r * 1.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 240, 236, 0.8)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.26, -r * 0.52, r * 0.2, r * 0.4, -0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  };

  /** Computes draining wavy meniscus Y coordinate at screen X. */
  const meniscusYAt = (sim: JuiceSim, x: number, baseY: number) => {
    const { w } = sim;
    const t = x / Math.max(1, w);
    const tilt = sim.drinkSway * 28;
    const sloshAmp = (5 + sim.sloshEnergy * 24 + (sim.slurping ? 8 : 0)) * (sim.drinkLevel > 0.01 ? 1 : 0);
    const wave =
      Math.sin(t * Math.PI * 2.4 + sim.sloshPhase) * sloshAmp +
      Math.sin(t * Math.PI * 5.2 - sim.sloshPhase * 1.35) * sloshAmp * 0.35;
    // Subtle suction funnel dip around the straw location when actively slurping
    const strawX = w * (0.5 + sim.drinkSway * 0.14);
    const distStraw = Math.abs(x - strawX) / Math.max(60, w * 0.14);
    const dip = sim.slurping ? Math.exp(-distStraw * distStraw) * 14 : 0;
    return baseY + (t - 0.5) * tilt + wave + dip;
  };

  const drawFrame = (sim: JuiceSim) => {
    const canvas = canvasRef.current;
    const backdrop = backdropRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { w, h, dpr, age, flood, drinkLevel } = sim;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (flood <= 0.0001 || (drinkLevel <= 0.001 && sim.phase !== 'clear')) {
      if (backdrop) backdrop.style.opacity = '0';
      return;
    }
    const fl = easeOutCubic(flood);
    const draining = drinkLevel < 0.999;
    const baseSurfaceY = draining ? (1 - drinkLevel) * (h + 18) : -12;

    // Build draining meniscus clip path when actively drinking down the glass
    const surfacePts: Array<[number, number]> = [];
    if (draining) {
      const segs = 60;
      for (let i = 0; i <= segs; i++) {
        const x = (i / segs) * w;
        surfacePts.push([x, meniscusYAt(sim, x, baseSurfaceY)]);
      }
    }

    ctx.save();
    // Residual faint glass droplets cling briefly above the draining line and fade cleanly
    if (draining && drinkLevel > 0.02) {
      const resAlpha = clamp(drinkLevel * 1.15, 0, 1) * 0.42;
      for (let i = 0; i < sim.drops.length; i += 2) {
        const d = sim.drops[i];
        if (d.y > baseSurfaceY - 4) continue;
        ctx.fillStyle = `rgba(168, 12, 34, ${d.alpha * resAlpha})`;
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.r * 0.85, d.r * 1.15, d.tilt, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (draining) {
      ctx.beginPath();
      ctx.moveTo(0, h + 10);
      for (const [x, y] of surfacePts) ctx.lineTo(x, y);
      ctx.lineTo(w, h + 10);
      ctx.closePath();
      ctx.clip();
    }

    ctx.globalCompositeOperation = 'source-over';

    // 1 — translucent crimson film: richer near the draining pool so it reads delicious & thick
    const film = ctx.createLinearGradient(0, Math.max(0, baseSurfaceY), 0, h);
    film.addColorStop(0, `rgba(168, 10, 34, ${(draining ? 0.86 : 0.8) * fl})`);
    film.addColorStop(0.28, `rgba(146, 8, 32, ${(draining ? 0.78 : 0.58) * fl})`);
    film.addColorStop(0.65, `rgba(108, 4, 24, ${(draining ? 0.68 : 0.44) * fl})`);
    film.addColorStop(1, `rgba(56, 1, 14, ${(draining ? 0.78 : 0.6) * fl})`);
    ctx.fillStyle = film;
    ctx.fillRect(0, 0, w, h);

    // side curtains
    const edgeL = ctx.createLinearGradient(0, 0, w * 0.2, 0);
    edgeL.addColorStop(0, `rgba(80, 2, 18, ${0.6 * fl})`);
    edgeL.addColorStop(0.55, `rgba(100, 4, 22, ${0.22 * fl})`);
    edgeL.addColorStop(1, 'rgba(80, 2, 16, 0)');
    ctx.fillStyle = edgeL;
    ctx.fillRect(0, 0, w * 0.2, h);
    const edgeR = ctx.createLinearGradient(w, 0, w * 0.8, 0);
    edgeR.addColorStop(0, `rgba(80, 2, 18, ${0.6 * fl})`);
    edgeR.addColorStop(0.55, `rgba(100, 4, 22, ${0.22 * fl})`);
    edgeR.addColorStop(1, 'rgba(80, 2, 16, 0)');
    ctx.fillStyle = edgeR;
    ctx.fillRect(w * 0.8, 0, w * 0.2, h);

    // 2 — irregular side curtains and fat lens splatters
    for (const b of sim.blobs) drawBlob(ctx, b, age, 1);
    for (const b of sim.lensBlobs) drawBlob(ctx, b, age, 1);

    // 3 — fine droplets hanging inside film
    for (const d of sim.drops) {
      const grow = easeOutCubic(clamp((age - d.delay) / 0.24, 0, 1));
      if (grow <= 0.01) continue;
      const r = d.r * (0.5 + 0.5 * grow);
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.tilt);
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.34, r * 0.05, 0, 0, r * 1.2);
      g.addColorStop(0, `hsla(355, 92%, 60%, ${d.alpha * grow})`);
      g.addColorStop(0.35, `hsla(350, 88%, 32%, ${d.alpha * grow})`);
      g.addColorStop(0.8, `hsla(346, 90%, 14%, ${d.alpha * grow})`);
      g.addColorStop(1, 'hsla(346, 90%, 10%, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.92, r * 1.12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 236, 230, ${0.7 * grow})`;
      ctx.beginPath();
      ctx.ellipse(-r * 0.3, -r * 0.38, r * 0.24, r * 0.12, -0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4 — slow viscous rivulets receding gently as the glass drains
    drawRivulets(ctx, sim, age, draining ? (1 - drinkLevel) * h * 0.72 : 0);

    // 5 — rising air bubbles inside the draining crimson juice
    if (sim.bubbles.length > 0) {
      for (const b of sim.bubbles) {
        const lifeK = 1 - b.life / b.maxLife;
        const bx = b.x + Math.sin(b.life * 9 + b.wobP) * 6;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 214, 214, ${0.58 * lifeK})`;
        ctx.lineWidth = 1.25;
        ctx.fillStyle = `rgba(255, 160, 172, ${0.18 * lifeK})`;
        ctx.beginPath();
        ctx.arc(bx, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = `rgba(255, 248, 244, ${0.75 * lifeK})`;
        ctx.beginPath();
        ctx.arc(bx - b.r * 0.32, b.y - b.r * 0.32, Math.max(1, b.r * 0.24), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 6 — top pooled band when full
    if (!draining) drawTopPool(ctx, sim, age, fl);

    // glossy upper reflection & vignette
    const gloss = ctx.createLinearGradient(0, 0, 0, h * 0.26);
    gloss.addColorStop(0, `rgba(255, 196, 190, ${0.1 * fl})`);
    gloss.addColorStop(0.3, `rgba(255, 150, 160, ${0.035 * fl})`);
    gloss.addColorStop(1, 'rgba(255, 120, 130, 0)');
    ctx.fillStyle = gloss;
    ctx.fillRect(0, 0, w, h * 0.26);

    const vig = ctx.createRadialGradient(w * 0.5, h * 0.46, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    vig.addColorStop(0, 'rgba(20, 0, 5, 0)');
    vig.addColorStop(1, `rgba(20, 0, 5, ${0.34 * fl})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    if (sim.phase === 'clear') {
      ctx.globalCompositeOperation = 'destination-out';
      const c = easeInOut(clamp(sim.clear, 0, 1));
      const wipe = ctx.createLinearGradient(0, 0, 0, h);
      wipe.addColorStop(0, `rgba(0,0,0,${c})`);
      wipe.addColorStop(0.55, `rgba(0,0,0,${Math.min(1, c * 1.04)})`);
      wipe.addColorStop(1, `rgba(0,0,0,${Math.min(1, c * 0.92)})`);
      ctx.fillStyle = wipe;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();

    // Lush thick crimson-and-rose meniscus lip drawn across the unclipped draining surface
    if (draining && drinkLevel > 0.01 && surfacePts.length > 2) {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < surfacePts.length; i++) {
        const [x, y] = surfacePts[i];
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(255, 198, 200, 0.72)';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < surfacePts.length; i++) {
        const [x, y] = surfacePts[i];
        if (i === 0) ctx.moveTo(x, y + 4);
        else ctx.lineTo(x, y + 4);
      }
      ctx.strokeStyle = 'rgba(92, 2, 18, 0.65)';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.restore();
    }

    const clearK = sim.phase === 'clear' ? 1 - easeInOut(clamp(sim.clear, 0, 1)) : 1;
    const drainK = draining ? Math.pow(drinkLevel, 0.72) : 1;
    if (backdrop) backdrop.style.opacity = String(clamp(fl * clearK * drainK * 0.96, 0, 1).toFixed(3));
  };

  const loop = (now: number) => {
    const sim = simRef.current;
    if (sim.phase === 'idle') {
      rafRef.current = 0;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - (sim.lastNow || now)) / 1000));
    sim.lastNow = now;

    // Advance slosh waves & rising air bubbles
    sim.sloshPhase += dt * (sim.slurping ? 5.2 : 2.3 + sim.sloshEnergy * 3.0);
    sim.sloshEnergy *= Math.exp(-dt * 2.2);

    if (sim.slurping && sim.drinkLevel > 0.01) {
      sim.bubbleAccum += dt;
      while (sim.bubbleAccum > 0.055 && sim.bubbles.length < 36) {
        sim.bubbleAccum -= 0.055;
        const strawX = sim.w * (0.5 + sim.drinkSway * 0.14);
        sim.bubbles.push({
          x: strawX + (Math.random() - 0.5) * Math.min(sim.w * 0.55, 280),
          y: sim.h * (0.98 - Math.random() * 0.18 * sim.drinkLevel),
          r: 3 + Math.random() * 8,
          vy: 140 + Math.random() * 200,
          wobP: Math.random() * Math.PI * 2,
          life: 0,
          maxLife: 0.7 + Math.random() * 0.65,
        });
      }
    }
    for (let i = sim.bubbles.length - 1; i >= 0; i--) {
      const b = sim.bubbles[i];
      b.life += dt;
      b.y -= b.vy * dt;
      const surf = (1 - sim.drinkLevel) * sim.h;
      if (b.life >= b.maxLife || b.y < surf + 4) {
        sim.bubbles.splice(i, 1);
      }
    }

    if (sim.phase === 'flood') {
      sim.age += dt;
      sim.flood = clamp(sim.age / 0.5, 0, 1);
      if (sim.flood >= 1) sim.phase = 'hold';
    } else if (sim.phase === 'hold') {
      sim.age += dt;
      sim.flood = 1;
      if (allowAutoRef.current && sim.age >= HOLD_SECONDS) {
        sim.phase = 'clear';
        sim.clear = 0;
        sim.clearDur = 1.35;
        if (!sim.autoWipeFired) {
          sim.autoWipeFired = true;
          autoRef.current();
        }
      }
    } else if (sim.phase === 'clear') {
      sim.age += dt * 0.55;
      sim.clear = Math.min(1, sim.clear + dt / sim.clearDur);
      if (sim.clear >= 1) {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (ctx && canvas) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
        if (backdropRef.current) backdropRef.current.style.opacity = '0';
        sim.phase = 'idle';
        sim.flood = 0;
        sim.clear = 0;
        sim.age = 0;
        sim.bubbles.length = 0;
        rafRef.current = 0;
        return;
      }
    }
    drawFrame(sim);
    rafRef.current = requestAnimationFrame(loop);
  };

  const startLoop = () => {
    if (rafRef.current) return;
    const sim = simRef.current;
    sim.lastNow = performance.now();
    rafRef.current = requestAnimationFrame(loop);
  };

  const trigger = () => {
    const sim = simRef.current;
    resizeCanvas(sim);
    buildScene(sim);
    sim.phase = 'flood';
    sim.age = 0;
    sim.flood = 0;
    sim.clear = 0;
    sim.clearDur = 1.1;
    sim.autoWipeFired = false;
    sim.drinkLevel = 1;
    sim.drinkSway = 0;
    sim.slurping = false;
    sim.sloshEnergy = 0.25;
    sim.bubbles.length = 0;
    startLoop();
  };

  const setDrinkState = (level: number, sway: number, slurping: boolean) => {
    const sim = simRef.current;
    sim.drinkLevel = clamp(level, 0, 1);
    sim.drinkSway = clamp(sway, -1, 1);
    sim.slurping = slurping;
    if (sim.phase !== 'idle') startLoop();
  };

  const triggerSipSplash = (intensity: number) => {
    const sim = simRef.current;
    sim.sloshEnergy = clamp(sim.sloshEnergy + intensity, 0, 1.4);
    const count = 4 + Math.floor(intensity * 6);
    const strawX = sim.w * (0.5 + sim.drinkSway * 0.14);
    for (let i = 0; i < count && sim.bubbles.length < 42; i++) {
      sim.bubbles.push({
        x: strawX + (Math.random() - 0.5) * 180,
        y: Math.min(sim.h - 20, (1 - sim.drinkLevel) * sim.h + 40 + Math.random() * 140),
        r: 4 + Math.random() * 9,
        vy: 170 + Math.random() * 180,
        wobP: Math.random() * Math.PI * 2,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.45,
      });
    }
  };

  const wipe = () => {
    const sim = simRef.current;
    if (sim.phase === 'idle') return;
    sim.phase = 'clear';
    sim.clear = 0;
    sim.clearDur = 0.8;
    sim.autoWipeFired = true;
    sim.lastNow = performance.now();
    startLoop();
  };

  const clearInstant = () => {
    stopLoop();
    const sim = simRef.current;
    sim.phase = 'idle';
    sim.age = 0;
    sim.flood = 0;
    sim.clear = 0;
    sim.drinkLevel = 1;
    sim.slurping = false;
    sim.bubbles.length = 0;
    sim.autoWipeFired = false;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (ctx && canvas) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    if (backdropRef.current) backdropRef.current.style.opacity = '0';
  };

  useImperativeHandle(ref, () => ({ trigger, wipe, clearInstant, setDrinkState, triggerSipSplash }));

  useEffect(() => {
    const onResize = () => {
      const sim = simRef.current;
      if (sim.phase === 'idle') return;
      resizeCanvas(sim);
      buildScene(sim);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      stopLoop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={wrapRef} className="screen-juice" aria-hidden="true">
      <div ref={backdropRef} className="screen-juice__backdrop" />
      <canvas ref={canvasRef} className="screen-juice__canvas" />
    </div>
  );
});
