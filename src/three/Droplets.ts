import * as THREE from 'three';
import { FLOOR_Y } from './layout';

const VERT = /* glsl */ `
attribute float aAlpha;
attribute float aSize;
attribute vec3 aColor;
uniform float uPixelRatio;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec4 clip = projectionMatrix * mv;
  // fade and shrink near the viewport border so clipped point sprites never smear at the edges
  float edgeNdc = min(1.0 - abs(clip.x / max(clip.w, 1e-4)), 1.0 - abs(clip.y / max(clip.w, 1e-4)));
  float edgeFade = smoothstep(0.0, 0.06, edgeNdc);
  gl_Position = clip;
  gl_PointSize = clamp(aSize * uPixelRatio * (230.0 / max(1.0, -mv.z)), 0.0, 24.0) * edgeFade;
  vAlpha = aAlpha * edgeFade;
  vColor = aColor;
}
`;

const FRAG = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float body = smoothstep(1.0, 0.62, d);
  float rim = smoothstep(0.55, 0.95, d) * (1.0 - smoothstep(0.95, 1.0, d));
  float hl = smoothstep(0.34, 0.0, length(c - vec2(-0.16, -0.18)));
  vec3 col = vColor * (0.7 + body * 0.55) + vec3(1.0, 0.82, 0.8) * (hl * 0.85 + rim * 0.16);
  gl_FragColor = vec4(col, vAlpha * (0.5 + body * 0.5));
}
`;

interface Drop {
  life: number;
  max: number;
  size: number;
  vx: number;
  vy: number;
  vz: number;
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
}

/** Pooled micro-droplet spray for knife cuts and crushed arils. */
export class Droplets {
  readonly points: THREE.Points;
  private readonly max: number;
  private readonly drops: Drop[] = [];
  private readonly positions: Float32Array;
  private readonly alphas: Float32Array;
  private readonly sizes: Float32Array;
  private readonly colors: Float32Array;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private cursor = 0;
  private active = 0;

  constructor(scene: THREE.Scene, max = 360) {
    this.max = max;
    this.positions = new Float32Array(max * 3);
    this.alphas = new Float32Array(max);
    this.sizes = new Float32Array(max);
    this.colors = new Float32Array(max * 3);
    for (let i = 0; i < max; i++) {
      this.drops.push({ life: 0, max: 1, size: 4, vx: 0, vy: 0, vz: 0, x: 0, y: -50, z: 0, r: 0.7, g: 0.05, b: 0.08 });
      this.positions[i * 3 + 1] = -50;
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uPixelRatio: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
    this.points.visible = false;
    scene.add(this.points);
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, color: THREE.Color) {
    const d = this.drops[this.cursor];
    d.x = x; d.y = y; d.z = z;
    d.vx = vx; d.vy = vy; d.vz = vz;
    d.size = size; d.life = life; d.max = life;
    d.r = color.r; d.g = color.g; d.b = color.b;
    this.cursor = (this.cursor + 1) % this.max;
  }

  update(dt: number, pixelRatio: number, reduced: boolean) {
    this.material.uniforms.uPixelRatio.value = pixelRatio;
    let active = 0;
    const grav = reduced ? 3.8 : 5.6;
    for (let i = 0; i < this.max; i++) {
      const d = this.drops[i];
      if (d.life > 0) {
        d.life -= dt;
        d.vy -= grav * dt;
        d.vx *= 1 - 0.5 * dt;
        d.vz *= 1 - 0.5 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;
        if (d.y < FLOOR_Y + 0.006 && d.vy < 0) {
          d.y = FLOOR_Y + 0.006;
          d.vx *= 0.3;
          d.vz *= 0.3;
          d.vy = 0;
          d.life = Math.min(d.life, 0.12);
        }
        if (d.life > 0) active++;
      }
      const idx = i * 3;
      if (d.life > 0) {
        const k = Math.min(1, d.life / (d.max * 0.45));
        this.positions[idx] = d.x;
        this.positions[idx + 1] = d.y;
        this.positions[idx + 2] = d.z;
        this.alphas[i] = k;
        this.sizes[i] = d.size * (0.55 + 0.45 * k);
        this.colors[idx] = d.r;
        this.colors[idx + 1] = d.g;
        this.colors[idx + 2] = d.b;
      } else {
        this.alphas[i] = 0;
        this.positions[idx + 1] = -50;
      }
    }
    this.active = active;
    this.points.visible = active > 0;
    const g = this.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
  }

  clear() {
    for (let i = 0; i < this.max; i++) {
      const d = this.drops[i];
      d.life = 0;
      this.alphas[i] = 0;
      this.positions[i * 3 + 1] = -50;
    }
    this.points.visible = false;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.points.removeFromParent();
  }
}
