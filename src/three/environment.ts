import * as THREE from 'three';

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string, alpha: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, color);
  g.addColorStop(0.35, color);
  g.addColorStop(0.7, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function softbox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, alpha: number, blur: number) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  ctx.fillStyle = color;
  const r = Math.min(w, h) * 0.45;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, r);
  ctx.fill();
  ctx.shadowBlur = blur * 2;
  ctx.globalAlpha = alpha * 0.55;
  ctx.fill();
  ctx.restore();
}

/** Procedural equirect studio: softbox strips, warm/cool fills and ruby rim light. */
export function createStudioEnvironment(renderer: THREE.WebGLRenderer) {
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#191317');
  bg.addColorStop(0.35, '#171216');
  bg.addColorStop(0.52, '#211318');
  bg.addColorStop(0.62, '#110c0f');
  bg.addColorStop(1, '#070506');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // warm ambience on the horizon
  glow(ctx, W * 0.5, H * 0.56, W * 0.42, H * 0.26, '#7d3a44', 0.34);
  glow(ctx, W * 0.86, H * 0.54, W * 0.3, H * 0.22, '#3e4c78', 0.26);
  glow(ctx, W * 0.16, H * 0.52, W * 0.28, H * 0.22, '#7e1f2c', 0.32);

  // key: tall warm softbox front-right
  glow(ctx, W * 0.63, H * 0.29, 150, 190, '#fff0dc', 0.28);
  softbox(ctx, W * 0.63, H * 0.29, 74, 176, '#fff3e2', 0.98, 18);

  // overhead long strip
  glow(ctx, W * 0.5, H * 0.1, 280, 70, '#ffe9d2', 0.25);
  softbox(ctx, W * 0.5, H * 0.1, 320, 22, '#ffe8d0', 0.85, 16);

  // cool fill front-left: broad and low
  glow(ctx, W * 0.91, H * 0.33, 140, 170, '#b7c8ff', 0.22);
  softbox(ctx, W * 0.91, H * 0.33, 76, 142, '#cfdcff', 0.72, 22);

  // ruby rim light from behind
  glow(ctx, W * 0.28, H * 0.34, 120, 180, '#ff3349', 0.36);
  softbox(ctx, W * 0.28, H * 0.34, 38, 166, '#ff4256', 0.92, 20);

  // champagne kicker back-left
  glow(ctx, W * 0.405, H * 0.24, 70, 120, '#ffd898', 0.24);
  softbox(ctx, W * 0.405, H * 0.24, 20, 124, '#ffe1b0', 0.86, 14);

  // tiny hot sources for jewel glints
  const glints: Array<[number, number, string, number]> = [
    [0.705, 0.2, '#ffffff', 0.95],
    [0.56, 0.2, '#ffe9cf', 0.85],
    [0.79, 0.36, '#bfe0ff', 0.7],
    [0.34, 0.42, '#ffcdb0', 0.6],
    [0.12, 0.3, '#ff5b6c', 0.68],
    [0.98, 0.22, '#ffe6d2', 0.6],
  ];
  for (const [u, v, col, a] of glints) {
    glow(ctx, u * W, v * H, 26, 26, col, a);
    glow(ctx, u * W, v * H, 6, 6, '#ffffff', Math.min(1, a + 0.2));
  }

  // subtle floor bounce (dark wine)
  glow(ctx, W * 0.5, H * 0.86, 340, 90, '#3a1219', 0.35);

  const eq = new THREE.CanvasTexture(c);
  eq.mapping = THREE.EquirectangularReflectionMapping;
  eq.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const target = pmrem.fromEquirectangular(eq);
  eq.dispose();
  pmrem.dispose();
  return target.texture;
}
