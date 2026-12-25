import * as THREE from 'three';
import { mulberry32 } from './utils';

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function canvasTex(c: HTMLCanvasElement, srgb: boolean, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function softBlob(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string, a: number, rot = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, color);
  g.addColorStop(0.55, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = a;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function withAlpha(hex: string, a: number) {
  return hex; // alpha is controlled via globalAlpha
}

/** Moody garnet rind with russet mottling, lenticels, waxy streaks and pores. */
export function createRindTextures() {
  const W = 1024, H = 512;
  const SS = 2; // supersample so lenticels and mottling stay crisp on mobile and in macro zoom
  const rng = mulberry32(4117);
  const c = makeCanvas(W * SS, H * SS);
  const ctx = c.getContext('2d')!;
  ctx.scale(SS, SS);
  ctx.fillStyle = '#560b15';
  ctx.fillRect(0, 0, W, H);
  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, 'rgba(34,3,8,0.6)');
  base.addColorStop(0.35, 'rgba(108,16,28,0.3)');
  base.addColorStop(0.7, 'rgba(76,10,20,0.3)');
  base.addColorStop(1, 'rgba(22,2,6,0.72)');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // broad organic garland mottling
  const blotch = ['#42070f', '#86492a', '#8e2027', '#a42a2a', '#33060d', '#500a14', '#8a4a2c', '#a94a3a'];
  for (let i = 0; i < 120; i++) {
    const x = rng() * W, y = rng() * H;
    const rx = 26 + rng() * 120, ry = rx * (0.35 + rng() * 0.65);
    softBlob(ctx, x, y, rx, ry, blotch[Math.floor(rng() * blotch.length)], 0.06 + rng() * 0.2, rng() * Math.PI);
    if (x < rx) softBlob(ctx, x + W, y, rx, ry, blotch[Math.floor(rng() * blotch.length)], 0.12, 0);
    if (x > W - rx) softBlob(ctx, x - W, y, rx, ry, blotch[Math.floor(rng() * blotch.length)], 0.12, 0);
  }
  // ochre-russet sun-kissed patches
  for (let i = 0; i < 18; i++) {
    const x = rng() * W, y = H * (0.25 + rng() * 0.45);
    softBlob(ctx, x, y, 40 + rng() * 80, 20 + rng() * 45, '#a86a3c', 0.16 + rng() * 0.12, rng() * 2);
  }
  // fine dermal mottling / colour break-up
  for (let i = 0; i < 3200; i++) {
    const x = rng() * W, y = rng() * H, r = 0.6 + rng() * 4.2;
    ctx.globalAlpha = 0.05 + rng() * 0.16;
    ctx.fillStyle = rng() > 0.48 ? (rng() > 0.4 ? '#3a060d' : '#c06a58') : rng() > 0.35 ? '#9a2a2c' : '#8d4e2d';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.5 + rng()), rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // waxy pale streaks
  ctx.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const x = rng() * W, y = rng() * H, len = 30 + rng() * 130;
    ctx.globalAlpha = 0.035 + rng() * 0.05;
    ctx.strokeStyle = rng() > 0.5 ? '#ff9d8a' : '#2a0409';
    ctx.lineWidth = 1 + rng() * 3.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + len * 0.3, y - 8 + rng() * 12, x + len * 0.6, y + 10 - rng() * 20, x + len, y + (rng() - 0.5) * 20);
    ctx.stroke();
  }
  // lenticels: tiny corky speckles
  for (let i = 0; i < 1500; i++) {
    const x = rng() * W, y = rng() * H;
    const r = 0.45 + rng() * 1.5;
    ctx.globalAlpha = 0.16 + rng() * 0.34;
    ctx.fillStyle = rng() > 0.45 ? '#d9a58f' : '#270308';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (1 + rng() * 1.6), rng() * 3.14, 0, Math.PI * 2);
    ctx.fill();
  }
  // clustered pores
  for (let i = 0; i < 240; i++) {
    const cx = rng() * W, cy = rng() * H;
    const count = 3 + Math.floor(rng() * 7);
    for (let j = 0; j < count; j++) {
      ctx.globalAlpha = 0.25 + rng() * 0.25;
      ctx.fillStyle = '#1c0206';
      ctx.beginPath();
      ctx.arc(cx + (rng() - 0.5) * 22, cy + (rng() - 0.5) * 14, 0.5 + rng() * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  // roughness map: waxy low-roughness streaks, dry corky speckles
  const RW = 512, RH = 256;
  const rc = makeCanvas(RW * SS, RH * SS);
  const rx = rc.getContext('2d')!;
  rx.scale(SS, SS);
  rx.fillStyle = '#8b8b8b';
  rx.fillRect(0, 0, RW, RH);
  for (let i = 0; i < 90; i++) {
    softBlob(rx, rng() * RW, rng() * RH, 18 + rng() * 70, 10 + rng() * 40, rng() > 0.5 ? '#5c5c5c' : '#bdbdbd', 0.2 + rng() * 0.25, rng() * 3);
  }
  for (let i = 0; i < 900; i++) {
    rx.globalAlpha = 0.25 + rng() * 0.4;
    rx.fillStyle = rng() > 0.5 ? '#e0e0e0' : '#4a4a4a';
    rx.beginPath();
    rx.arc(rng() * RW, rng() * RH, 0.5 + rng() * 1.6, 0, Math.PI * 2);
    rx.fill();
  }
  rx.globalAlpha = 1;

  return {
    map: canvasTex(c, true, true),
    roughnessMap: canvasTex(rc, false, true),
  };
}

/** Creamy fibrous pith for inner linings and torn membranes. */
export function createPithTexture() {
  const W = 512, H = 512;
  const rng = mulberry32(9921);
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#efe2c4');
  g.addColorStop(0.45, '#e6d5b2');
  g.addColorStop(1, '#d8c59e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) {
    softBlob(ctx, rng() * W, rng() * H, 30 + rng() * 90, 18 + rng() * 50, rng() > 0.5 ? '#f7eedb' : '#c8b38a', 0.15 + rng() * 0.18, rng() * 3);
  }
  // fibrous strands
  ctx.lineCap = 'round';
  for (let i = 0; i < 900; i++) {
    const x = rng() * W, y = rng() * H, len = 12 + rng() * 70;
    ctx.globalAlpha = 0.08 + rng() * 0.2;
    ctx.strokeStyle = rng() > 0.45 ? '#b9a077' : '#fff8e9';
    ctx.lineWidth = 0.5 + rng() * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + (rng() - 0.3) * 25, y + len * 0.3, x + (rng() - 0.5) * 30, y + len * 0.7, x + (rng() - 0.5) * 35, y + len);
    ctx.stroke();
  }
  // damp pores
  for (let i = 0; i < 1600; i++) {
    ctx.globalAlpha = 0.08 + rng() * 0.2;
    ctx.fillStyle = rng() > 0.4 ? '#a58c63' : '#fff6e2';
    ctx.beginPath();
    ctx.arc(rng() * W, rng() * H, 0.5 + rng() * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const map = canvasTex(c, true, true);
  return { map };
}

/** Cross-section pith disk: six creamy chambers separated by darker radial septa. */
export function createPithDiskTexture() {
  const S = 768;
  const rng = mulberry32(551);
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d')!;
  const cx = S / 2, cy = S / 2, R = S / 2;
  ctx.clearRect(0, 0, S, S);
  const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, R);
  g.addColorStop(0, '#e6d4b4');
  g.addColorStop(0.55, '#dcc8a6');
  g.addColorStop(0.88, '#cbb28a');
  g.addColorStop(1, '#aa875e');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 2, 0, Math.PI * 2);
  ctx.fill();
  // chamber shading
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 6 + (k * Math.PI) / 3;
    const a0 = a - Math.PI / 6 + 0.07, a1 = a + Math.PI / 6 - 0.07;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a0) * R * 0.13, cy + Math.sin(a0) * R * 0.13);
    ctx.arc(cx, cy, R * 0.96, a0, a1);
    ctx.lineTo(cx + Math.cos(a1) * R * 0.13, cy + Math.sin(a1) * R * 0.13);
    ctx.closePath();
    const cg = ctx.createRadialGradient(cx + Math.cos(a) * R * 0.45, cy + Math.sin(a) * R * 0.45, 8, cx + Math.cos(a) * R * 0.45, cy + Math.sin(a) * R * 0.45, R * 0.55);
    cg.addColorStop(0, 'rgba(255,246,226,0.3)');
    cg.addColorStop(0.7, 'rgba(226,206,172,0.14)');
    cg.addColorStop(1, 'rgba(126,98,64,0.38)');
    ctx.fillStyle = cg;
    ctx.fill();
  }
  // fibrous texture
  for (let i = 0; i < 1400; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * R * 0.96;
    ctx.globalAlpha = 0.07 + rng() * 0.18;
    ctx.fillStyle = rng() > 0.45 ? '#a88d64' : '#fff8e9';
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1 + rng() * 4, 0.6 + rng() * 1.8, a + 1.57, 0, Math.PI * 2);
    ctx.fill();
  }
  // radial septa
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 6 + (k * Math.PI) / 3;
    for (let w = -6; w <= 6; w += 1) {
      ctx.globalAlpha = 0.13 + Math.abs(6 - Math.abs(w)) * -0.014 + Math.abs(w) * 0.012;
      ctx.strokeStyle = '#6f5638';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      const wob = (rng() - 0.5) * 0.035;
      ctx.moveTo(cx + Math.cos(a + wob) * R * 0.11, cy + Math.sin(a + wob) * R * 0.11);
      ctx.quadraticCurveTo(
        cx + Math.cos(a + wob * 2 + w * 0.002) * R * 0.55,
        cy + Math.sin(a + wob * 2 + w * 0.002) * R * 0.55,
        cx + Math.cos(a + w * 0.006) * R * 0.985,
        cy + Math.sin(a + w * 0.006) * R * 0.985,
      );
      ctx.stroke();
    }
  }
  // central cavity & soft ruby staining
  const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.16);
  cg.addColorStop(0, 'rgba(104,78,49,0.76)');
  cg.addColorStop(0.55, 'rgba(212,191,157,0.55)');
  cg.addColorStop(1, 'rgba(225,206,174,0)');
  ctx.globalAlpha = 1;
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.18, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 34; i++) {
    const a = rng() * Math.PI * 2, r = R * (0.5 + rng() * 0.44);
    softBlob(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r, 8 + rng() * 20, 6 + rng() * 16, '#8f1626', 0.2 + rng() * 0.18, rng() * 3);
  }
  // outer torn rind ring
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = '#8f1a24';
  ctx.lineWidth = R * 0.035;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.975, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#c9a675';
  ctx.lineWidth = R * 0.012;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.948, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  return canvasTex(c, true, false);
}

/** Dark wet slate with subtle veining for the studio floor. */
export function createSlateTextures() {
  const S = 1024;
  const rng = mulberry32(6711);
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#241d20';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 70; i++) {
    softBlob(ctx, rng() * S, rng() * S, 60 + rng() * 240, 40 + rng() * 150, rng() > 0.5 ? '#3a3135' : '#130e10', 0.35 + rng() * 0.3, rng() * 3);
  }
  // strata & vein lines
  ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    let x = rng() * S, y = rng() * S;
    ctx.globalAlpha = 0.09 + rng() * 0.14;
    ctx.strokeStyle = rng() > 0.35 ? '#7b7075' : '#b3a4a1';
    ctx.lineWidth = 0.6 + rng() * 2.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let j = 0; j < 8; j++) {
      x += (rng() - 0.35) * 150;
      y += (rng() - 0.5) * 60;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 9000; i++) {
    ctx.globalAlpha = 0.05 + rng() * 0.12;
    ctx.fillStyle = rng() > 0.5 ? '#8c7f80' : '#050405';
    ctx.fillRect(rng() * S, rng() * S, 1 + rng() * 2, 1 + rng() * 2);
  }
  ctx.globalAlpha = 1;

  // roughness: wet pools (dark) with crystalline matte islands (light)
  const rc = makeCanvas(512, 512);
  const rx = rc.getContext('2d')!;
  rx.fillStyle = '#6f6f6f';
  rx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 46; i++) {
    softBlob(rx, rng() * 512, rng() * 512, 30 + rng() * 130, 20 + rng() * 80, rng() > 0.45 ? '#2a2a2a' : '#bcbcbc', 0.35 + rng() * 0.3, rng() * 3);
  }
  for (let i = 0; i < 1800; i++) {
    rx.globalAlpha = 0.2 + rng() * 0.3;
    rx.fillStyle = rng() > 0.5 ? '#d0d0d0' : '#383838';
    rx.fillRect(rng() * 512, rng() * 512, 1 + rng() * 2, 1 + rng() * 2);
  }
  rx.globalAlpha = 1;

  const map = canvasTex(c, true, true);
  const roughnessMap = canvasTex(rc, false, true);
  map.repeat.set(5, 5);
  roughnessMap.repeat.set(5, 5);
  return { map, roughnessMap };
}

export function createWoodTexture() {
  const W = 512, H = 128;
  const rng = mulberry32(870);
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#3a2117');
  g.addColorStop(0.5, '#2a1710');
  g.addColorStop(1, '#1a0d09');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 70; i++) {
    ctx.globalAlpha = 0.1 + rng() * 0.25;
    ctx.strokeStyle = rng() > 0.5 ? '#6b4630' : '#120806';
    ctx.lineWidth = 0.6 + rng() * 2.2;
    const y = rng() * H;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(W * 0.3, y + (rng() - 0.5) * 18, W * 0.65, y + (rng() - 0.5) * 18, W, y + (rng() - 0.5) * 10);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return canvasTex(c, true, false);
}

/** Soft radial shadow under the fruit. */
export function createContactShadowTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.72)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.42)');
  g.addColorStop(0.8, 'rgba(0,0,0,0.1)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return canvasTex(c, false, false);
}

export { withAlpha };
