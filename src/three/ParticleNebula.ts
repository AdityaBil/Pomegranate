import * as THREE from 'three';

const VERT = /* glsl */ `
uniform float uTime;
uniform float uSwirl;
uniform float uPixelRatio;
uniform vec3 uPointer;
uniform float uPushRadius;
uniform float uYMin;
uniform float uYMax;
uniform float uReduced;
uniform float uPointScale;
attribute vec3 aBase;
attribute vec3 aColor;
attribute vec3 aRnd;
attribute float aType;
varying vec3 vColor;
varying float vAlpha;
varying float vTwinkle;
varying float vType;

void main() {
  vec3 center = vec3(0.0, 0.62, 0.0);
  float motion = mix(1.0, 0.42, uReduced);
  float tt = uTime * motion;

  float delay = clamp(0.62 * ((uYMax - aBase.y) / max(0.01, uYMax - uYMin)) + aRnd.x * 0.33, 0.0, 0.9);
  float local = smoothstep(delay * 0.72, delay * 0.72 + 0.34, uSwirl);

  // vortex flow field for the detached state
  float ang = uSwirl * (0.85 + aRnd.x * 2.1) + tt * 0.34 * uSwirl * (0.35 + aRnd.y);
  float ca = cos(ang), sa = sin(ang);
  vec3 rel = aBase - center;
  vec3 sw = center + vec3(rel.x * ca - rel.z * sa, rel.y, rel.x * sa + rel.z * ca);
  vec3 radial = normalize(vec3(rel.x, 0.22 + aRnd.y * 0.45, rel.z) + vec3(1e-4));
  sw += radial * uSwirl * (0.26 + aRnd.z * 0.92) * motion;
  sw.y += uSwirl * (0.2 + aRnd.y * 0.8 + 0.26 * sin(tt * 0.8 + aRnd.x * 20.0)) * motion;
  sw.x += sin(tt * 0.72 + rel.y * 2.1 + aRnd.x * 6.283) * 0.3 * uSwirl * motion;
  sw.z += cos(tt * 0.63 + rel.y * 1.7 + aRnd.y * 6.283) * 0.3 * uSwirl * motion;
  sw.y += sin(tt * 0.55 + rel.x * 1.4 + aRnd.z * 6.283) * 0.2 * uSwirl * motion;

  vec3 p = mix(aBase, sw, local);

  // cursor / touch repulsion inside the nebula
  vec3 dp = p - uPointer;
  float dl = length(dp);
  float push = (1.0 - smoothstep(0.0, uPushRadius, dl)) * uSwirl;
  p += normalize(dp + vec3(1e-4)) * push * 0.62;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vec4 clip = projectionMatrix * mv;
  // fade and shrink sprites near the viewport border so clipped points never smear at the edges
  float edgeNdc = min(1.0 - abs(clip.x / max(clip.w, 1e-4)), 1.0 - abs(clip.y / max(clip.w, 1e-4)));
  float edgeFade = smoothstep(0.0, 0.075, edgeNdc);
  gl_Position = clip;

  vColor = aColor;
  vType = aType;
  vAlpha = smoothstep(0.002, 0.085, uSwirl) * edgeFade;
  vTwinkle = 0.62 + 0.38 * sin(uTime * (2.2 + aRnd.z * 2.8) + aRnd.z * 43.0);

  float isAril = step(0.5, aType) * step(aType, 1.5);
  float isPith = step(1.5, aType) * step(aType, 2.5);
  float isCrown = step(2.5, aType);
  float baseSize = mix(2.3, 5.9, isAril);
  baseSize = mix(baseSize, 2.0, isPith);
  baseSize = mix(baseSize, 2.7, isCrown);
  float size = baseSize * (0.7 + aRnd.x * 0.65) * uPointScale * uPixelRatio * (26.0 / max(1.2, -mv.z));
  gl_PointSize = clamp(size * (0.8 + 0.3 * local) * edgeFade, 0.0, 20.0);
}
`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vTwinkle;
varying float vType;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float core = smoothstep(0.42, 0.0, d);
  float halo = pow(max(0.0, 1.0 - d), 2.4) * 0.3;
  float a = (core * 0.78 + halo * 0.4) * vAlpha;
  vec3 col = vColor * (0.62 + core * 0.55) * vTwinkle;
  float isAril = step(0.5, vType) * step(vType, 1.5);
  col += vec3(1.0, 0.7, 0.62) * pow(core, 4.0) * 0.28 * isAril * vTwinkle;
  gl_FragColor = vec4(col, a);
}
`;

/** 15k–35k GPU points that erode the fruit, swirl as a nebula, and coalesce back. */
export class ParticleNebula {
  readonly points: THREE.Points;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor(scene: THREE.Scene, count: number) {
    this.geometry = new THREE.BufferGeometry();
    const base = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    const col = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    const rnd = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    const typ = new THREE.BufferAttribute(new Float32Array(count), 1);
    base.setUsage(THREE.DynamicDrawUsage);
    col.setUsage(THREE.DynamicDrawUsage);
    rnd.setUsage(THREE.DynamicDrawUsage);
    typ.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aBase', base);
    this.geometry.setAttribute('aColor', col);
    this.geometry.setAttribute('aRnd', rnd);
    this.geometry.setAttribute('aType', typ);
    this.geometry.setDrawRange(0, 0);

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uSwirl: { value: 0 },
        uPixelRatio: { value: 1 },
        uPointer: { value: new THREE.Vector3(99, 99, 99) },
        uPushRadius: { value: 1.25 },
        uYMin: { value: -1.0 },
        uYMax: { value: 2.0 },
        uReduced: { value: 0 },
        uPointScale: { value: 1.15 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 8;
    scene.add(this.points);
    this.disposables.push(this.geometry, this.material);
  }

  setData(base: Float32Array, colors: Float32Array, kinds: Float32Array, count: number, yMin: number, yMax: number) {
    const g = this.geometry;
    const ab = g.getAttribute('aBase') as THREE.BufferAttribute;
    const ac = g.getAttribute('aColor') as THREE.BufferAttribute;
    const ar = g.getAttribute('aRnd') as THREE.BufferAttribute;
    const at = g.getAttribute('aType') as THREE.BufferAttribute;
    const cap = ab.count;
    const n = Math.min(count, cap);
    (ab.array as Float32Array).set(base.subarray(0, n * 3));
    (ac.array as Float32Array).set(colors.subarray(0, n * 3));
    (at.array as Float32Array).set(kinds.subarray(0, n));
    const rnd = ar.array as Float32Array;
    let s = (Math.floor(performance.now()) % 9973) + 1;
    for (let i = 0; i < n * 3; i++) {
      s = (s * 16807) % 2147483647;
      rnd[i] = (s - 1) / 2147483646;
    }
    ab.needsUpdate = ac.needsUpdate = ar.needsUpdate = at.needsUpdate = true;
    g.setDrawRange(0, n);
    this.material.uniforms.uYMin.value = yMin;
    this.material.uniforms.uYMax.value = yMax;
    this.points.visible = true;
  }

  update(time: number, swirl: number, pixelRatio: number, pointerWorld: THREE.Vector3, reduced: boolean) {
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uSwirl.value = swirl;
    u.uPixelRatio.value = pixelRatio;
    u.uReduced.value = reduced ? 1 : 0;
    u.uPointScale.value = pixelRatio > 1.6 ? 1.0 : 1.15;
    (u.uPointer.value as THREE.Vector3).copy(pointerWorld);
    this.points.visible = swirl > 0.0015;
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.points.removeFromParent();
  }
}
