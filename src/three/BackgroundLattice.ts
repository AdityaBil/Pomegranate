import * as THREE from 'three';
import { damp } from './utils';

const VERT = /* glsl */ `
uniform float uTime;
uniform float uEnergy;
uniform float uScatter;
uniform float uFlow;
uniform float uMotion;
varying vec3 vPos;
varying float vSeed;
float h3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
void main() {
  vec3 p = position;
  vec3 n = normalize(normal);
  float wave = sin(p.y * 1.55 + uTime * 0.7) * 0.16
             + sin(p.x * 1.35 - uTime * 0.5 + p.z * 0.8) * 0.12
             + sin(p.z * 2.0 + uTime * 0.9) * 0.07;
  p += n * wave * mix(0.35, 1.0, uEnergy) * uMotion;
  p *= 1.0 + 0.018 * sin(uTime * 0.5) * uMotion + uEnergy * 0.035;

  float sd = h3(p * 1.7 + 3.1);
  vec3 blow = normalize(p + vec3(sd - 0.5, h3(p * 2.1) - 0.35, h3(p * 1.3 + 0.5) - 0.5));
  p += blow * uScatter * (0.5 + sd * 2.6);

  float ang = uFlow * (0.35 + sd * 0.75) + uTime * 0.035 * uFlow;
  float c = cos(ang), s = sin(ang);
  p.xz = mat2(c, -s, s, c) * p.xz;
  p.y += uFlow * (sd - 0.4) * 0.8;
  p *= 1.0 + uFlow * 0.055;

  vPos = p;
  vSeed = sd;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform float uEnergy;
uniform float uScatter;
uniform float uFlow;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;
varying vec3 vPos;
varying float vSeed;
void main() {
  float g = smoothstep(-3.2, 3.2, vPos.y);
  float line = 0.55 + 0.45 * sin(vPos.y * 3.0 + vPos.x * 2.2 + uTime * 0.8 + vSeed * 6.283);
  vec3 col = mix(uColorA, uColorB, smoothstep(0.15, 0.9, g));
  col = mix(col, uColorC, smoothstep(0.75, 0.15, g) * 0.35);
  float a = uOpacity * (0.5 + 0.5 * line + uEnergy * 0.3 + uFlow * 0.18);
  a *= mix(1.0, 0.55 + 0.45 * sin(uTime * 22.0 + vSeed * 30.0), clamp(uScatter, 0.0, 1.0));
  gl_FragColor = vec4(col * (1.0 + uEnergy * 0.65 + uFlow * 0.4), a);
}
`;

/** Depth-layered animated wireframe lattice that breathes behind the hero fruit. */
export class BackgroundLattice {
  readonly group = new THREE.Group();
  private readonly outerMat: THREE.ShaderMaterial;
  private readonly innerMat: THREE.MeshBasicMaterial;
  private readonly ringMats: THREE.LineBasicMaterial[] = [];
  private readonly outer: THREE.Mesh;
  private readonly inner: THREE.Mesh;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private energy = 0;
  private scatter = 0;
  private flow = 0;
  private flowTarget = 0;
  private scatterKick = 0;
  private readonly reducedMotion: boolean;

  constructor(scene: THREE.Scene, reducedMotion: boolean) {
    this.reducedMotion = reducedMotion;
    this.group.position.set(0, 0.5, -7.5);

    const geo = new THREE.IcosahedronGeometry(2.85, 3);
    geo.scale(1.1, 1.0, 0.95);
    const pos = geo.getAttribute('position');
    // squeeze the upper shoulder so the silhouette nods to a pomegranate
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const k = 1 - 0.1 * Math.max(0, y / 2.85) ** 2;
      pos.setX(i, pos.getX(i) * k);
      pos.setZ(i, pos.getZ(i) * k);
    }
    pos.needsUpdate = true;
    this.outerMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 0 },
        uScatter: { value: 0 },
        uFlow: { value: 0 },
        uMotion: { value: reducedMotion ? 0.4 : 1 },
        uOpacity: { value: 0.052 },
        uColorA: { value: new THREE.Color('#9c1f30') },
        uColorB: { value: new THREE.Color('#c4a066') },
        uColorC: { value: new THREE.Color('#6f2c37') },
      },
      wireframe: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.outer = new THREE.Mesh(geo, this.outerMat);
    this.outer.frustumCulled = false;
    this.group.add(this.outer);
    this.disposables.push(geo, this.outerMat);

    const innerGeo = new THREE.IcosahedronGeometry(2.2, 1);
    this.innerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#d4b27c'),
      wireframe: true,
      transparent: true,
      opacity: 0.028,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    });
    this.inner = new THREE.Mesh(innerGeo, this.innerMat);
    this.group.add(this.inner);
    this.disposables.push(innerGeo, this.innerMat);

    const ringConfigs = [
      [3.45, 0.14, 0.25, 0.05],
      [3.75, 1.38, 0.1, 0.04],
      [4.02, 0.62, 1.05, 0.09],
    ];
    for (const [radius, rx, rz, op] of ringConfigs) {
      const curve = new THREE.EllipseCurve(0, 0, radius, radius, 0, Math.PI * 2, false, 0);
      const pts = curve.getPoints(160).map((p) => new THREE.Vector3(p.x, p.y, 0));
      const rgeo = new THREE.BufferGeometry().setFromPoints(pts);
      const rmat = new THREE.LineBasicMaterial({
        color: new THREE.Color('#d6b26e'),
        transparent: true,
        opacity: op,
        depthWrite: false,
        fog: false,
        blending: THREE.AdditiveBlending,
      });
      const ring = new THREE.LineLoop(rgeo, rmat);
      ring.rotation.x = rx;
      ring.rotation.z = rz;
      this.group.add(ring);
      this.ringMats.push(rmat);
      this.disposables.push(rgeo, rmat);
    }

    scene.add(this.group);
  }

  pulse(amount = 1) {
    this.energy = Math.min(1.6, this.energy + amount);
  }

  scatterBurst(amount = 1) {
    this.scatterKick = Math.min(1.3, this.scatterKick + amount);
  }

  setFlow(v: number) {
    this.flowTarget = v;
  }

  update(dt: number, time: number, theta: number, px: number, py: number) {
    this.energy = damp(this.energy, 0, 2.2, dt);
    this.scatter = damp(this.scatter, this.scatterKick, 6, dt);
    this.scatterKick = damp(this.scatterKick, 0, 0.55, dt);
    this.flow = damp(this.flow, this.flowTarget, 2.0, dt);

    const motion = this.reducedMotion ? 0.35 : 1;
    const u = this.outerMat.uniforms;
    u.uTime.value = time * (this.reducedMotion ? 0.45 : 1);
    u.uEnergy.value = this.energy;
    u.uScatter.value = this.scatter;
    u.uFlow.value = this.flow;
    u.uOpacity.value = 0.05 + Math.min(0.03, this.energy * 0.022);

    this.outer.rotation.y = time * 0.035 * motion;
    this.outer.rotation.x = Math.sin(time * 0.19) * 0.07 * motion;
    this.inner.rotation.y = -time * 0.055 * motion;
    this.inner.rotation.x = time * 0.03 * motion;
    this.innerMat.opacity = 0.026 + Math.min(0.045, this.energy * 0.028 + this.flow * 0.016);

    this.ringMats.forEach((m, i) => {
      m.opacity = (i === 1 ? 0.035 : 0.05) + this.energy * 0.032 + this.flow * 0.015;
    });

    // counter-parallax to orbiting and subtle pointer motion
    // sink and shrink slightly during disintegration so the flowing lattice never clips at the top edge
    this.group.scale.setScalar(1 - this.flow * 0.16);
    this.group.rotation.y = theta * 0.22 + Math.sin(time * 0.11) * 0.08 * motion + py * 0.04;
    this.group.rotation.x = py * 0.035 * motion;
    this.group.position.x = -px * 0.26 - Math.sin(theta) * 0.34;
    this.group.position.y = 0.55 + Math.sin(time * 0.3) * 0.09 * motion + py * 0.07 - this.flow * 0.55;
    this.group.position.z = -7.5;
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.group.removeFromParent();
  }
}
