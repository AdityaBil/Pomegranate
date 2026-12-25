import * as THREE from 'three';
import { FLOOR_Y } from './layout';
import { mulberry32 } from './utils';

const SPLAT_SPAN = 15;

export interface SplatJob {
  x: number;
  z: number;
  r: number;
  hue?: number;
  seed?: number;
}

/** Wet slate studio floor with a persistent, bounded juice-decal canvas. */
export class FloorStage {
  readonly group = new THREE.Group();
  readonly contactShadow: THREE.Mesh;
  readonly contactMat: THREE.MeshBasicMaterial;
  private readonly juiceMesh: THREE.Mesh;
  private readonly juiceMat: THREE.MeshPhysicalMaterial;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly size: number;
  private readonly queue: SplatJob[] = [];
  private readonly maxPerFrame: number;
  private splatCount = 0;
  private dirty = false;
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor(
    scene: THREE.Scene,
    slate: { map: THREE.Texture; roughnessMap: THREE.Texture },
    contactTex: THREE.Texture,
    opts: { lowPower?: boolean } = {},
  ) {
    this.size = opts.lowPower ? 768 : 1024;
    this.maxPerFrame = opts.lowPower ? 5 : 9;

    const floorGeo = new THREE.PlaneGeometry(46, 46, 1, 1);
    const floorMat = new THREE.MeshStandardMaterial({
      map: slate.map,
      roughnessMap: slate.roughnessMap,
      color: new THREE.Color('#ffffff'),
      roughness: 0.66,
      metalness: 0.28,
      envMapIntensity: 0.86,
      // faint ambient lift lets the far floor blend into the dark studio instead of ending in a hard band
      emissive: new THREE.Color('#1a0b0f'),
      emissiveIntensity: 0.85,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y;
    floor.receiveShadow = true;
    floor.renderOrder = 0;
    this.group.add(floor);
    this.disposables.push(floorGeo, floorMat);

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = this.size;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;

    const juiceGeo = new THREE.PlaneGeometry(SPLAT_SPAN, SPLAT_SPAN, 1, 1);
    this.juiceMat = new THREE.MeshPhysicalMaterial({
      map: this.texture,
      color: new THREE.Color('#d9c6c6'),
      transparent: true,
      roughness: 0.065,
      metalness: 0.06,
      clearcoat: 1,
      clearcoatRoughness: 0.055,
      envMapIntensity: 1.3,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.juiceMesh = new THREE.Mesh(juiceGeo, this.juiceMat);
    this.juiceMesh.rotation.x = -Math.PI / 2;
    this.juiceMesh.position.y = FLOOR_Y + 0.0065;
    this.juiceMesh.renderOrder = 3;
    this.group.add(this.juiceMesh);
    this.disposables.push(juiceGeo, this.juiceMat, this.texture);

    // soft contact shadow for the levitating hero fruit
    this.contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      toneMapped: false,
    });
    const shadowGeo = new THREE.PlaneGeometry(4.1, 4.1);
    this.contactShadow = new THREE.Mesh(shadowGeo, this.contactMat);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.set(0.02, FLOOR_Y + 0.0045, 0.03);
    this.contactShadow.renderOrder = 1;
    this.group.add(this.contactShadow);
    this.disposables.push(shadowGeo, this.contactMat);

    scene.add(this.group);
  }

  addSplat(x: number, z: number, r: number, hue?: number, seed?: number) {
    if (Math.abs(x) > SPLAT_SPAN * 0.48 || Math.abs(z) > SPLAT_SPAN * 0.48) return;
    this.queue.push({ x, z, r, hue, seed });
    if (this.queue.length > 42) this.queue.splice(0, this.queue.length - 42);
  }

  update() {
    if (this.queue.length === 0) {
      if (this.dirty) {
        this.texture.needsUpdate = true;
        this.dirty = false;
      }
      return;
    }
    const n = Math.min(this.maxPerFrame, this.queue.length);
    for (let i = 0; i < n; i++) {
      const job = this.queue.shift()!;
      this.drawSplat(job);
    }
    this.texture.needsUpdate = true;
    this.dirty = false;
  }

  private drawSplat(job: SplatJob) {
    const ctx = this.ctx;
    const S = this.size;
    const rng = mulberry32(job.seed ?? Math.floor((job.x * 8731 + job.z * 5113 + this.splatCount * 97) * 1000) + 7);
    const px = (job.x / SPLAT_SPAN + 0.5) * S;
    const py = (job.z / SPLAT_SPAN + 0.5) * S;
    const R = Math.max(3.5, (job.r / SPLAT_SPAN) * S);
    const hue = job.hue ?? 349 + (rng() - 0.5) * 10;
    const light = 21 + rng() * 10;
    const sat = 76 + rng() * 14;

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';

    // soft translucent pooling halo
    const halo = ctx.createRadialGradient(px, py, R * 0.1, px, py, R * 1.95);
    halo.addColorStop(0, `hsla(${hue - 4}, ${sat}%, ${light - 5}%, 0.32)`);
    halo.addColorStop(0.55, `hsla(${hue - 2}, ${sat}%, ${light - 7}%, 0.16)`);
    halo.addColorStop(1, `hsla(${hue}, ${sat}%, ${light}%, 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(px, py, R * 1.95, 0, Math.PI * 2);
    ctx.fill();

    // main irregular juice body: union of radial blobs
    const lobes = 6 + Math.floor(rng() * 4);
    const pts: Array<[number, number, number]> = [];
    for (let i = 0; i < lobes; i++) {
      const a = rng() * Math.PI * 2;
      const d = R * (0.08 + rng() * 0.36);
      const rr = R * (0.62 + rng() * 0.42);
      pts.push([px + Math.cos(a) * d, py + Math.sin(a) * d * 0.9, rr]);
    }
    for (const [x, y, rr] of pts) {
      const g = ctx.createRadialGradient(x, y, rr * 0.12, x, y, rr);
      g.addColorStop(0, `hsla(${hue}, ${sat}%, ${light + 4}%, 0.7)`);
      g.addColorStop(0.55, `hsla(${hue - 2}, ${sat}%, ${light - 2}%, 0.58)`);
      g.addColorStop(0.86, `hsla(${hue - 4}, ${sat}%, ${light - 8}%, 0.46)`);
      g.addColorStop(0.97, `hsla(${hue - 6}, ${sat}%, ${light - 12}%, 0.56)`);
      g.addColorStop(1, `hsla(${hue - 6}, ${sat}%, ${light - 13}%, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, Math.PI * 2);
      ctx.fill();
    }

    // satellite droplets flung outward
    const drops = 4 + Math.floor(rng() * 5);
    for (let i = 0; i < drops; i++) {
      const a = rng() * Math.PI * 2;
      const d = R * (1.05 + rng() * 1.15);
      const rr = R * (0.07 + rng() * 0.19);
      const x = px + Math.cos(a) * d, y = py + Math.sin(a) * d * 0.86;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rr * 1.3);
      g.addColorStop(0, `hsla(${hue}, ${sat}%, ${light + 10}%, 0.78)`);
      g.addColorStop(0.6, `hsla(${hue - 3}, ${sat}%, ${light - 2}%, 0.64)`);
      g.addColorStop(1, `hsla(${hue - 6}, ${sat}%, ${light - 10}%, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, rr * 1.25, rr * 0.9, a, 0, Math.PI * 2);
      ctx.fill();
      // wet glint on droplets
      ctx.fillStyle = 'rgba(255, 196, 188, 0.3)';
      ctx.beginPath();
      ctx.ellipse(x - rr * 0.28, y - rr * 0.3, rr * 0.32, rr * 0.18, -0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // crushed pulp / seed specks
    const specks = 3 + Math.floor(rng() * 5);
    for (let i = 0; i < specks; i++) {
      const a = rng() * Math.PI * 2, d = R * rng() * 0.72;
      const x = px + Math.cos(a) * d, y = py + Math.sin(a) * d * 0.85;
      const rr = R * (0.06 + rng() * 0.09);
      ctx.fillStyle = rng() > 0.42 ? 'rgba(247, 206, 180, 0.72)' : 'rgba(244, 228, 203, 0.78)';
      ctx.beginPath();
      ctx.ellipse(x, y, rr * 1.35, rr * 0.8, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(70, 6, 14, 0.55)';
      ctx.beginPath();
      ctx.ellipse(x + rr * 0.3, y + rr * 0.25, rr * 0.75, rr * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // wet specular crescent
    const hx = px - R * 0.28, hy = py - R * 0.32;
    const glint = ctx.createRadialGradient(hx, hy, 0, hx, hy, R * 0.78);
    glint.addColorStop(0, 'rgba(255, 224, 216, 0.24)');
    glint.addColorStop(0.45, 'rgba(255, 150, 150, 0.085)');
    glint.addColorStop(1, 'rgba(255, 120, 120, 0)');
    ctx.fillStyle = glint;
    ctx.beginPath();
    ctx.ellipse(hx, hy, R * 0.58, R * 0.36, -0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    this.splatCount++;
    // bounded visual memory: gently fade the oldest pooled marks once the canvas is very busy
    if (this.splatCount > 250 && this.splatCount % 26 === 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,0.055)';
      ctx.fillRect(0, 0, S, S);
      ctx.restore();
    }
  }

  clear() {
    this.queue.length = 0;
    this.ctx.clearRect(0, 0, this.size, this.size);
    this.texture.needsUpdate = true;
    this.splatCount = 0;
  }

  setContact(strength: number, scale = 1) {
    this.contactMat.opacity = 0.9 * strength;
    this.contactShadow.scale.setScalar(scale);
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.group.removeFromParent();
  }
}
