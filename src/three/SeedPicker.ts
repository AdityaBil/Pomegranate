import * as THREE from 'three';
import { clamp, damp } from './utils';

interface TrailSample {
  x: number;
  y: number;
  z: number;
  t: number;
}

const HIGHLIGHT_VERT = /* glsl */ `
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mv.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;

const HIGHLIGHT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
varying vec3 vNormalView;
varying vec3 vViewPos;
void main() {
  vec3 N = normalize(vNormalView);
  vec3 V = normalize(vViewPos);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 2.1);
  float core = 0.14;
  float a = clamp((fres * 0.92 + core) * uIntensity, 0.0, 0.92);
  vec3 col = mix(vec3(1.0, 0.28, 0.42), uColor, fres) * (1.0 + fres * 0.65);
  gl_FragColor = vec4(col, a);
}
`;

export interface SeedPickerCallbacks {
  getArilCount: () => number;
  isArilPickable: (i: number) => boolean;
  getArilWorldTransform: (i: number, pos: THREE.Vector3, quat: THREE.Quaternion, scale: THREE.Vector3) => void;
  onGrabStart: (i: number, pos: THREE.Vector3) => void;
  onGrabRelease: (i: number, pos: THREE.Vector3, vel: THREE.Vector3) => void;
  onHoverChange?: (hovered: number) => void;
}

const _ray = new THREE.Raycaster();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _sc = new THREE.Vector3();
const _proj = new THREE.Vector3();

/**
 * Handles single-seed hover highlighting, inverse-fisheye raycast picking,
 * touch nearest-radius fallback, 3D camera-facing drag plane with depth nudging,
 * silky spring follow, velocity-driven tilt, and sampled throw velocity on release.
 */
export class SeedPicker {
  hoveredIndex = -1;
  grabbedIndex = -1;

  readonly heldPos = new THREE.Vector3();
  readonly heldVel = new THREE.Vector3();
  readonly heldTiltQuat = new THREE.Quaternion();
  private readonly targetPos = new THREE.Vector3();
  private readonly dragPlane = new THREE.Plane();
  private grabDepthOffset = 0;
  private grabAnchorDist = 5;
  private hoverScale = 1;
  private highlightAlpha = 0;
  private trail: TrailSample[] = [];
  private pointerDown = false;
  private isTouch = false;

  readonly highlightMesh: THREE.Mesh;
  private readonly highlightMat: THREE.ShaderMaterial;
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor(scene: THREE.Scene, arilGeo: THREE.BufferGeometry) {
    this.highlightMat = new THREE.ShaderMaterial({
      vertexShader: HIGHLIGHT_VERT,
      fragmentShader: HIGHLIGHT_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color('#ffe0a8') },
        uIntensity: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    this.highlightMesh = new THREE.Mesh(arilGeo, this.highlightMat);
    this.highlightMesh.visible = false;
    this.highlightMesh.renderOrder = 6;
    this.highlightMesh.frustumCulled = false;
    scene.add(this.highlightMesh);
    this.disposables.push(this.highlightMat);
  }

  get isHolding() {
    return this.grabbedIndex >= 0;
  }

  getScaleBoost(i: number): number {
    if (i === this.grabbedIndex) return 1.24;
    if (i === this.hoveredIndex) return this.hoverScale;
    return 1.0;
  }

  /**
   * Raycasts against the aril InstancedMesh using exact inverse-fisheye unwarped NDC.
   * On coarse/touch pointers, falls back to nearest projected screen-space seed within tolerance.
   */
  pickAt(
    unwarpedNdc: THREE.Vector2,
    rawNdcX: number,
    rawNdcY: number,
    camera: THREE.PerspectiveCamera,
    arilOuter: THREE.InstancedMesh,
    cb: SeedPickerCallbacks,
    coarseTouch: boolean,
  ): number {
    _ray.setFromCamera(unwarpedNdc, camera);
    const hits = _ray.intersectObject(arilOuter, false);
    for (const h of hits) {
      if (h.instanceId !== undefined && cb.isArilPickable(h.instanceId)) {
        return h.instanceId;
      }
    }

    // Touch-friendly fallback: pick nearest pickable seed within a gentle screen radius
    const screenTol = coarseTouch ? 0.088 : 0.036;
    const tolSq = screenTol * screenTol;
    const count = cb.getArilCount();
    let bestIdx = -1;
    let bestScore = Infinity;

    for (let i = 0; i < count; i++) {
      if (!cb.isArilPickable(i)) continue;
      cb.getArilWorldTransform(i, _v, _q, _sc);
      _proj.copy(_v).project(camera);
      if (_proj.z < -1 || _proj.z > 1) continue;
      const dx = _proj.x - unwarpedNdc.x;
      const dy = _proj.y - unwarpedNdc.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > tolSq) continue;
      // Favor nearer-to-camera seeds when screen-space overlap occurs
      const score = d2 + (_proj.z - 0.5) * 0.0005;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    // Keep unused rawNdc args documented for caller symmetry
    void rawNdcX;
    void rawNdcY;
    return bestIdx;
  }

  onHover(
    unwarpedNdc: THREE.Vector2,
    rawNdcX: number,
    rawNdcY: number,
    camera: THREE.PerspectiveCamera,
    arilOuter: THREE.InstancedMesh,
    cb: SeedPickerCallbacks,
    coarseTouch: boolean,
    enabled: boolean,
  ) {
    if (!enabled) {
      if (this.hoveredIndex !== -1) {
        this.hoveredIndex = -1;
        this.hoverScale = 1;
        cb.onHoverChange?.(-1);
      }
      return;
    }
    if (this.grabbedIndex >= 0) return;
    const hit = this.pickAt(unwarpedNdc, rawNdcX, rawNdcY, camera, arilOuter, cb, coarseTouch);
    if (hit !== this.hoveredIndex) {
      this.hoveredIndex = hit;
      cb.onHoverChange?.(hit);
    }
  }

  tryGrab(
    unwarpedNdc: THREE.Vector2,
    rawNdcX: number,
    rawNdcY: number,
    camera: THREE.PerspectiveCamera,
    arilOuter: THREE.InstancedMesh,
    cb: SeedPickerCallbacks,
    coarseTouch: boolean,
  ): boolean {
    const hit = this.pickAt(unwarpedNdc, rawNdcX, rawNdcY, camera, arilOuter, cb, coarseTouch);
    if (hit < 0) return false;

    this.grabbedIndex = hit;
    this.hoveredIndex = hit;
    this.pointerDown = true;
    this.isTouch = coarseTouch;
    cb.getArilWorldTransform(hit, this.heldPos, this.heldTiltQuat, _sc);
    this.targetPos.copy(this.heldPos);
    this.heldVel.set(0, 0, 0);
    this.grabDepthOffset = 0;

    camera.getWorldDirection(_camDir);
    this.grabAnchorDist = Math.max(1.2, _v.copy(this.heldPos).sub(camera.position).dot(_camDir));
    this.dragPlane.setFromNormalAndCoplanarPoint(_camDir, this.heldPos);

    this.trail.length = 0;
    this.recordTrail(this.heldPos);
    cb.onGrabStart(hit, this.heldPos);
    return true;
  }

  dragMove(unwarpedNdc: THREE.Vector2, camera: THREE.PerspectiveCamera) {
    if (this.grabbedIndex < 0 || !this.pointerDown) return;
    camera.getWorldDirection(_camDir);
    _v.copy(camera.position).addScaledVector(_camDir, clamp(this.grabAnchorDist + this.grabDepthOffset, 1.35, 10.5));
    this.dragPlane.setFromNormalAndCoplanarPoint(_camDir, _v);

    _ray.setFromCamera(unwarpedNdc, camera);
    if (_ray.ray.intersectPlane(this.dragPlane, _v2)) {
      _v2.y = Math.max(-0.92, _v2.y); // stay above slate floor while held
      this.targetPos.copy(_v2);
    }
  }

  nudgeDepth(delta: number, unwarpedNdc: THREE.Vector2, camera: THREE.PerspectiveCamera) {
    if (this.grabbedIndex < 0) return false;
    this.grabDepthOffset = clamp(this.grabDepthOffset + delta, -2.6, 3.2);
    this.dragMove(unwarpedNdc, camera);
    return true;
  }

  release(cb: SeedPickerCallbacks): boolean {
    if (this.grabbedIndex < 0) return false;
    const idx = this.grabbedIndex;
    const vel = this.computeThrowVelocity();
    this.grabbedIndex = -1;
    this.pointerDown = false;
    this.trail.length = 0;
    cb.onGrabRelease(idx, this.heldPos.clone(), vel);
    return true;
  }

  cancel(cb?: SeedPickerCallbacks) {
    if (this.grabbedIndex >= 0 && cb) {
      this.release(cb);
      return;
    }
    this.grabbedIndex = -1;
    this.hoveredIndex = -1;
    this.pointerDown = false;
    this.highlightAlpha = 0;
    this.highlightMesh.visible = false;
    this.trail.length = 0;
  }

  private recordTrail(pos: THREE.Vector3) {
    const now = performance.now();
    this.trail.push({ x: pos.x, y: pos.y, z: pos.z, t: now });
    while (this.trail.length > 10 || (this.trail.length > 2 && now - this.trail[0].t > 130)) {
      this.trail.shift();
    }
  }

  private computeThrowVelocity(): THREE.Vector3 {
    const out = new THREE.Vector3();
    if (this.trail.length < 2) return out;
    const first = this.trail[0];
    const last = this.trail[this.trail.length - 1];
    const dt = (last.t - first.t) / 1000;
    if (dt < 0.008) return out;
    out.set((last.x - first.x) / dt, (last.y - first.y) / dt, (last.z - first.z) / dt);
    const sp = out.length();
    const maxSp = this.isTouch ? 9.5 : 11.5;
    if (sp > maxSp) out.multiplyScalar(maxSp / sp);
    // Keep throw snappy without launching off-world on micro jitter
    if (sp < 0.45) out.set(0, 0, 0);
    return out;
  }

  update(dt: number, cb: SeedPickerCallbacks, baseQuatForGrabbed?: THREE.Quaternion) {
    if (this.grabbedIndex >= 0) {
      const prevX = this.heldPos.x, prevY = this.heldPos.y, prevZ = this.heldPos.z;
      this.heldPos.x = damp(this.heldPos.x, this.targetPos.x, 22, dt);
      this.heldPos.y = damp(this.heldPos.y, this.targetPos.y, 22, dt);
      this.heldPos.z = damp(this.heldPos.z, this.targetPos.z, 22, dt);
      this.heldVel.set((this.heldPos.x - prevX) / Math.max(dt, 1e-4), (this.heldPos.y - prevY) / Math.max(dt, 1e-4), (this.heldPos.z - prevZ) / Math.max(dt, 1e-4));
      this.recordTrail(this.heldPos);

      // Subtle tilt toward pointer velocity so the seed feels weighty
      const tx = clamp(-this.heldVel.z * 0.045, -0.45, 0.45);
      const tz = clamp(this.heldVel.x * 0.045, -0.45, 0.45);
      _q.setFromEuler(new THREE.Euler(tx, 0, tz));
      if (baseQuatForGrabbed) {
        this.heldTiltQuat.copy(baseQuatForGrabbed).premultiply(_q);
      }

      this.hoverScale = damp(this.hoverScale, 1.24, 18, dt);
      this.highlightAlpha = damp(this.highlightAlpha, 0.95, 16, dt);
      cb.getArilWorldTransform(this.grabbedIndex, _v, _q, _sc);
      this.highlightMesh.position.copy(this.heldPos);
      this.highlightMesh.quaternion.copy(this.heldTiltQuat);
      this.highlightMesh.scale.copy(_sc).multiplyScalar(1.13);
      this.highlightMat.uniforms.uColor.value.set('#ffe4ae');
      this.highlightMat.uniforms.uIntensity.value = this.highlightAlpha;
      this.highlightMesh.visible = true;
      return;
    }

    if (this.hoveredIndex >= 0 && cb.isArilPickable(this.hoveredIndex)) {
      this.hoverScale = damp(this.hoverScale, 1.18, 16, dt);
      this.highlightAlpha = damp(this.highlightAlpha, 0.68, 14, dt);
      cb.getArilWorldTransform(this.hoveredIndex, _v, _q, _sc);
      this.highlightMesh.position.copy(_v);
      this.highlightMesh.quaternion.copy(_q);
      this.highlightMesh.scale.copy(_sc).multiplyScalar(1.11);
      this.highlightMat.uniforms.uColor.value.set('#ffd2b8');
      this.highlightMat.uniforms.uIntensity.value = this.highlightAlpha;
      this.highlightMesh.visible = true;
    } else {
      this.hoverScale = damp(this.hoverScale, 1.0, 14, dt);
      this.highlightAlpha = damp(this.highlightAlpha, 0, 14, dt);
      this.highlightMat.uniforms.uIntensity.value = this.highlightAlpha;
      this.highlightMesh.visible = this.highlightAlpha > 0.02;
    }
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.highlightMesh.removeFromParent();
  }
}
