import * as THREE from 'three';
import { FRUIT_Y } from './layout';
import { clamp, damp, lerp } from './utils';

const TRAIL_POINTS = 22;
const PREVIEW_SAMPLES = 44;

const TRAIL_VERT = /* glsl */ `
attribute float aAlpha;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const TRAIL_FRAG = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorB;
varying float vAlpha;
void main() {
  vec3 col = mix(uColorA, uColorB, vAlpha);
  gl_FragColor = vec4(col, vAlpha * 0.85);
}
`;

export interface FreeKnifeCallbacks {
  getCutTargets: () => THREE.Object3D[];
  getFruitCenter: (out: THREE.Vector3) => THREE.Vector3;
  onContactRind: (worldPt: THREE.Vector3, speed: number) => void;
  onExecuteCut: (planePoint: THREE.Vector3, planeNormal: THREE.Vector3, swipeSpeed: number) => boolean;
  onAngleChange: (deg: number) => void;
  onBladeSoundStart: () => void;
  onBladeSoundUpdate: (speed: number, cuttingRind: boolean) => void;
  onBladeSoundStop: () => void;
}

const _ray = new THREE.Raycaster();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _plane = new THREE.Plane();
const _q = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();
const _e = new THREE.Euler();

/**
 * Controls the paring knife from `knife.ts` during Free Knife mode:
 * - Dynamic camera-aligned work plane with spring follow & velocity wrist tilt
 * - Full 360° blade orientation via scroll wheel, Q/E, or dock angle dial
 * - Real-time crimson-gold cut preview line across the fruit silhouette
 * - Fading slash trail ribbon while swiping
 * - Tactile contact resistance + continuous rind sparks + exact 3D cut plane emission
 */
export class FreeKnifeController {
  active = false;
  angleRad = 0; // 0 = horizontal cut, PI/2 = vertical cut
  swiping = false;

  private readonly knifeGroup: THREE.Group;
  private readonly targetPos = new THREE.Vector3(2.2, FRUIT_Y + 0.5, 0.8);
  private readonly currentPos = new THREE.Vector3(3.6, FRUIT_Y + 1.0, 1.8);
  private readonly vel = new THREE.Vector3();
  private readonly workPlane = new THREE.Plane();

  private swipeStart = new THREE.Vector3();
  private swipeEnd = new THREE.Vector3();
  private swipeCrossedFruit = false;
  private swipeSamples: THREE.Vector3[] = [];
  private swipeMaxSpeed = 0;
  private lastPointerMoveT = 0;
  private wobbleAmt = 0;
  private lastContactT = 0;
  private hoverOverFruit = false;

  // Real-time targeting preview line (crimson-gold translucent guide)
  private readonly previewLine: THREE.Line;
  private readonly previewMat: THREE.LineBasicMaterial;
  private readonly previewPos: Float32Array;
  private readonly surfaceDots: THREE.Line;
  private readonly surfaceDotsMat: THREE.LineBasicMaterial;
  private readonly surfacePos: Float32Array;

  // Fading slash ribbon mesh
  private readonly trailMesh: THREE.Mesh;
  private readonly trailMat: THREE.ShaderMaterial;
  private readonly trailPos: Float32Array;
  private readonly trailAlpha: Float32Array;
  private trailEntries: Array<{ a: THREE.Vector3; b: THREE.Vector3; life: number }> = [];
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor(scene: THREE.Scene, knifeGroup: THREE.Group) {
    this.knifeGroup = knifeGroup;

    // Blade axis orientation guide line
    this.previewPos = new Float32Array(2 * 3);
    const prevGeo = new THREE.BufferGeometry();
    prevGeo.setAttribute('position', new THREE.BufferAttribute(this.previewPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.previewMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#ffd391'),
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.previewLine = new THREE.Line(prevGeo, this.previewMat);
    this.previewLine.frustumCulled = false;
    this.previewLine.visible = false;
    this.previewLine.renderOrder = 10;
    scene.add(this.previewLine);

    // Surface intersection glint line projected directly on the fruit rind
    this.surfacePos = new Float32Array(PREVIEW_SAMPLES * 3);
    const surfGeo = new THREE.BufferGeometry();
    surfGeo.setAttribute('position', new THREE.BufferAttribute(this.surfacePos, 3).setUsage(THREE.DynamicDrawUsage));
    surfGeo.setDrawRange(0, 0);
    this.surfaceDotsMat = new THREE.LineBasicMaterial({
      color: new THREE.Color('#ff4d6a'),
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.surfaceDots = new THREE.Line(surfGeo, this.surfaceDotsMat);
    this.surfaceDots.frustumCulled = false;
    this.surfaceDots.visible = false;
    this.surfaceDots.renderOrder = 12;
    scene.add(this.surfaceDots);

    // Slash trail ribbon (quad strip along blade edge)
    const maxQuads = TRAIL_POINTS;
    this.trailPos = new Float32Array(maxQuads * 6 * 3);
    this.trailAlpha = new Float32Array(maxQuads * 6);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3).setUsage(THREE.DynamicDrawUsage));
    trailGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.trailAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    trailGeo.setDrawRange(0, 0);
    this.trailMat = new THREE.ShaderMaterial({
      vertexShader: TRAIL_VERT,
      fragmentShader: TRAIL_FRAG,
      uniforms: {
        uColorA: { value: new THREE.Color('#d91839') },
        uColorB: { value: new THREE.Color('#ffe0a8') },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.trailMesh = new THREE.Mesh(trailGeo, this.trailMat);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.visible = false;
    this.trailMesh.renderOrder = 11;
    scene.add(this.trailMesh);

    this.disposables.push(prevGeo, this.previewMat, surfGeo, this.surfaceDotsMat, trailGeo, this.trailMat);
  }

  activate(camera: THREE.PerspectiveCamera, center: THREE.Vector3) {
    this.active = true;
    this.swiping = false;
    this.trailEntries.length = 0;
    this.knifeGroup.visible = true;
    camera.getWorldDirection(_camFwd);
    _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    this.targetPos.copy(center).addScaledVector(_camRight, 1.55).addScaledVector(_camUp, 0.35).addScaledVector(_camFwd, -0.3);
    this.currentPos.copy(this.targetPos).addScaledVector(_camRight, 1.2).addScaledVector(_camUp, 0.5);
    this.vel.set(0, 0, 0);
    this.previewLine.visible = true;
  }

  deactivate(cb?: FreeKnifeCallbacks) {
    this.active = false;
    this.swiping = false;
    this.trailEntries.length = 0;
    this.knifeGroup.visible = false;
    this.previewLine.visible = false;
    this.surfaceDots.visible = false;
    this.trailMesh.visible = false;
    this.hoverOverFruit = false;
    cb?.onBladeSoundStop();
  }

  setAngleDeg(deg: number, cb?: FreeKnifeCallbacks) {
    const norm = ((deg % 360) + 360) % 360;
    this.angleRad = (norm * Math.PI) / 180;
    cb?.onAngleChange(Math.round(norm));
  }

  rotateAngle(deltaDeg: number, cb?: FreeKnifeCallbacks) {
    const curDeg = (this.angleRad * 180) / Math.PI;
    this.setAngleDeg(curDeg + deltaDeg, cb);
  }

  getAngleDeg(): number {
    return Math.round((((this.angleRad * 180) / Math.PI) % 360 + 360) % 360);
  }

  private getBladeAxes(camera: THREE.PerspectiveCamera, dirOut: THREE.Vector3, normOut: THREE.Vector3) {
    _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
    _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
    _camFwd.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    const c = Math.cos(this.angleRad);
    const s = Math.sin(this.angleRad);
    // Cut direction lies on camera plane; plane normal is perpendicular in camera plane
    dirOut.copy(_camRight).multiplyScalar(c).addScaledVector(_camUp, s).normalize();
    normOut.copy(_camRight).multiplyScalar(-s).addScaledVector(_camUp, c).normalize();
  }

  private projectToWorkPlane(unwarpedNdc: THREE.Vector2, camera: THREE.PerspectiveCamera, center: THREE.Vector3, out: THREE.Vector3): boolean {
    camera.getWorldDirection(_camFwd);
    // Place blade work plane slightly in front of fruit center toward the camera
    _v3.copy(center).addScaledVector(_camFwd, -0.25);
    this.workPlane.setFromNormalAndCoplanarPoint(_camFwd, _v3);
    _ray.setFromCamera(unwarpedNdc, camera);
    return _ray.ray.intersectPlane(this.workPlane, out) !== null;
  }

  onPointerMove(unwarpedNdc: THREE.Vector2, camera: THREE.PerspectiveCamera, cb: FreeKnifeCallbacks) {
    if (!this.active) return;
    const center = cb.getFruitCenter(_v);
    if (!this.projectToWorkPlane(unwarpedNdc, camera, center, this.targetPos)) return;

    const now = performance.now();
    this.lastPointerMoveT = now;

    if (this.swiping) {
      this.swipeEnd.copy(this.targetPos);
      this.swipeSamples.push(this.targetPos.clone());
      if (this.swipeSamples.length > 28) this.swipeSamples.shift();

      // Check rind contact along the current swipe point
      _ray.setFromCamera(unwarpedNdc, camera);
      const targets = cb.getCutTargets();
      const hits = _ray.intersectObjects(targets, false);
      const speed = clamp(this.vel.length() / 7.5, 0, 1);
      this.swipeMaxSpeed = Math.max(this.swipeMaxSpeed, speed);

      if (hits.length > 0) {
        this.swipeCrossedFruit = true;
        this.hoverOverFruit = true;
        // Pull knife slightly toward real hit surface when biting into the rind
        this.targetPos.lerp(hits[0].point, 0.28);
        cb.onBladeSoundUpdate(speed, true);
        if (now - this.lastContactT > 26) {
          this.lastContactT = now;
          cb.onContactRind(hits[0].point, speed);
        }
      } else {
        this.hoverOverFruit = false;
        cb.onBladeSoundUpdate(speed, false);
      }

      // Emit slash trail quad edge perpendicular to blade travel
      this.getBladeAxes(camera, _v2, _v3);
      const a = this.currentPos.clone().addScaledVector(_v2, -0.58);
      const b = this.currentPos.clone().addScaledVector(_v2, 0.16);
      this.trailEntries.push({ a, b, life: 0.28 });
      if (this.trailEntries.length > TRAIL_POINTS) this.trailEntries.shift();
    } else {
      // Hover detection for targeting preview
      _ray.setFromCamera(unwarpedNdc, camera);
      const hits = _ray.intersectObjects(cb.getCutTargets(), false);
      this.hoverOverFruit = hits.length > 0;
    }
  }

  onPointerDown(unwarpedNdc: THREE.Vector2, camera: THREE.PerspectiveCamera, cb: FreeKnifeCallbacks) {
    if (!this.active) return;
    const center = cb.getFruitCenter(_v);
    if (!this.projectToWorkPlane(unwarpedNdc, camera, center, this.targetPos)) return;
    this.swiping = true;
    this.swipeCrossedFruit = false;
    this.swipeMaxSpeed = 0.2;
    this.swipeStart.copy(this.targetPos);
    this.swipeEnd.copy(this.targetPos);
    this.swipeSamples = [this.targetPos.clone()];
    this.trailEntries.length = 0;

    _ray.setFromCamera(unwarpedNdc, camera);
    const hits = _ray.intersectObjects(cb.getCutTargets(), false);
    if (hits.length > 0) this.swipeCrossedFruit = true;
    cb.onBladeSoundStart();
  }

  onPointerUp(camera: THREE.PerspectiveCamera, cb: FreeKnifeCallbacks): boolean {
    if (!this.active || !this.swiping) return false;
    this.swiping = false;
    cb.onBladeSoundStop();

    const swipeVec = _v2.copy(this.swipeEnd).sub(this.swipeStart);
    const swipeLen = swipeVec.length();

    // Reject tiny accidental taps with subtle wobble feedback
    if (swipeLen < 0.28) {
      this.wobbleAmt = 0.35;
      return false;
    }

    // Build exact cut plane from swipe vector and camera forward depth axis
    camera.getWorldDirection(_camFwd);
    const planeNormal = new THREE.Vector3().crossVectors(swipeVec.normalize(), _camFwd);
    if (planeNormal.lengthSq() < 1e-5) {
      this.wobbleAmt = 0.3;
      return false;
    }
    planeNormal.normalize();
    // Ensure consistent normal pointing "upward" when possible so upper piece flies off cleanly
    if (planeNormal.y < -0.05) planeNormal.negate();

    const midPt = new THREE.Vector3().copy(this.swipeStart).add(this.swipeEnd).multiplyScalar(0.5);
    // Align midPt depth to fruit center plane so cuts pass straight through the 3D core
    const center = cb.getFruitCenter(_v);
    const delta = midPt.clone().sub(center);
    const depthCorrection = delta.dot(_camFwd);
    midPt.addScaledVector(_camFwd, -depthCorrection);

    // Also allow cut if the infinite swipe segment passes close to any sliceable target
    if (!this.swipeCrossedFruit) {
      _plane.setFromNormalAndCoplanarPoint(planeNormal, midPt);
      const targets = cb.getCutTargets();
      let near = false;
      for (const t of targets) {
        const mesh = t as THREE.Mesh;
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        const bs = mesh.geometry.boundingSphere;
        if (!bs) continue;
        const wc = bs.center.clone().applyMatrix4(mesh.matrixWorld);
        if (Math.abs(_plane.distanceToPoint(wc)) < bs.radius * 0.92) {
          near = true;
          break;
        }
      }
      if (!near) {
        this.wobbleAmt = 0.25;
        return false;
      }
    }

    // Sync visible blade angle cleanly to the actual swipe direction performed
    _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const sx = swipeVec.dot(_camRight);
    const sy = swipeVec.dot(_camUp);
    this.angleRad = Math.atan2(sy, sx);
    cb.onAngleChange(this.getAngleDeg());

    return cb.onExecuteCut(midPt, planeNormal, clamp(this.swipeMaxSpeed, 0.25, 1));
  }

  private updatePreviewLine(camera: THREE.PerspectiveCamera, cb: FreeKnifeCallbacks) {
    const targets = cb.getCutTargets();
    const center = cb.getFruitCenter(_v);
    const bladeDir = _v2;
    const planeNorm = _v3;

    if (this.swiping && this.swipeEnd.distanceToSquared(this.swipeStart) > 0.01) {
      bladeDir.copy(this.swipeEnd).sub(this.swipeStart).normalize();
      camera.getWorldDirection(_camFwd);
      planeNorm.crossVectors(bladeDir, _camFwd).normalize();
    } else {
      this.getBladeAxes(camera, bladeDir, planeNorm);
    }

    // Anchor preview guide at knife edge (during hover) or swipe midpoint (during drag)
    const anchor = this.swiping
      ? new THREE.Vector3().copy(this.swipeStart).add(this.swipeEnd).multiplyScalar(0.5)
      : this.currentPos;

    // 1. Thin translucent blade-plane guide line
    const pArr = this.previewPos;
    pArr[0] = anchor.x - bladeDir.x * 1.5;
    pArr[1] = anchor.y - bladeDir.y * 1.5;
    pArr[2] = anchor.z - bladeDir.z * 1.5;
    pArr[3] = anchor.x + bladeDir.x * 1.5;
    pArr[4] = anchor.y + bladeDir.y * 1.5;
    pArr[5] = anchor.z + bladeDir.z * 1.5;
    (this.previewLine.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.previewMat.opacity = this.swiping ? 0.55 : this.hoverOverFruit ? 0.34 : 0.22;
    this.previewLine.visible = true;

    // 2. Projected crimson-gold cut seam right on the fruit surface
    camera.getWorldDirection(_camFwd);
    const sPos = this.surfacePos;
    let count = 0;
    const originOnCenter = anchor.clone();
    const depth = originOnCenter.clone().sub(center).dot(_camFwd);
    originOnCenter.addScaledVector(_camFwd, -depth);

    if (targets.length > 0 && (this.hoverOverFruit || this.swiping)) {
      for (let i = 0; i < PREVIEW_SAMPLES; i++) {
        const u = lerp(-1.25, 1.25, i / (PREVIEW_SAMPLES - 1));
        const rayOrigin = originOnCenter.clone().addScaledVector(bladeDir, u).addScaledVector(_camFwd, -3.5);
        _ray.set(rayOrigin, _camFwd);
        const hits = _ray.intersectObjects(targets, false);
        if (hits.length > 0) {
          const hp = hits[0].point;
          // Offset micro-epsilon toward camera so line always sits cleanly above rind
          sPos[count * 3] = hp.x - _camFwd.x * 0.015;
          sPos[count * 3 + 1] = hp.y - _camFwd.y * 0.015;
          sPos[count * 3 + 2] = hp.z - _camFwd.z * 0.015;
          count++;
        }
      }
    }
    this.surfaceDots.geometry.setDrawRange(0, count);
    if (count >= 2) {
      (this.surfaceDots.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      this.surfaceDotsMat.opacity = this.swiping ? 0.96 : 0.78;
      this.surfaceDots.visible = true;
    } else {
      this.surfaceDots.visible = false;
    }
  }

  private updateTrail(dt: number) {
    for (let i = this.trailEntries.length - 1; i >= 0; i--) {
      this.trailEntries[i].life -= dt;
      if (this.trailEntries[i].life <= 0) this.trailEntries.splice(i, 1);
    }
    const n = this.trailEntries.length;
    if (n < 2) {
      this.trailMesh.visible = false;
      this.trailMesh.geometry.setDrawRange(0, 0);
      return;
    }
    let v = 0;
    for (let i = 0; i < n - 1; i++) {
      const e0 = this.trailEntries[i];
      const e1 = this.trailEntries[i + 1];
      const a0 = clamp(e0.life / 0.28, 0, 1);
      const a1 = clamp(e1.life / 0.28, 0, 1);

      const write = (pt: THREE.Vector3, alpha: number) => {
        this.trailPos[v * 3] = pt.x;
        this.trailPos[v * 3 + 1] = pt.y;
        this.trailPos[v * 3 + 2] = pt.z;
        this.trailAlpha[v] = alpha;
        v++;
      };
      write(e0.a, a0 * 0.35);
      write(e0.b, a0);
      write(e1.b, a1);

      write(e0.a, a0 * 0.35);
      write(e1.b, a1);
      write(e1.a, a1 * 0.35);
    }
    this.trailMesh.geometry.setDrawRange(0, v);
    (this.trailMesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.trailMesh.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    this.trailMesh.visible = true;
  }

  update(dt: number, camera: THREE.PerspectiveCamera, cb: FreeKnifeCallbacks, time: number) {
    if (!this.active) return;

    // Damped spring follow with slight tactile resistance while biting into the rind
    const followLambda = this.swiping && this.hoverOverFruit ? 11.5 : this.swiping ? 20 : 14;
    const prevX = this.currentPos.x, prevY = this.currentPos.y, prevZ = this.currentPos.z;
    this.currentPos.x = damp(this.currentPos.x, this.targetPos.x, followLambda, dt);
    this.currentPos.y = damp(this.currentPos.y, this.targetPos.y, followLambda, dt);
    this.currentPos.z = damp(this.currentPos.z, this.targetPos.z, followLambda, dt);
    this.vel.set(
      (this.currentPos.x - prevX) / Math.max(dt, 1e-4),
      (this.currentPos.y - prevY) / Math.max(dt, 1e-4),
      (this.currentPos.z - prevZ) / Math.max(dt, 1e-4),
    );

    if (this.wobbleAmt > 0.001) {
      this.wobbleAmt = Math.max(0, this.wobbleAmt - dt * 1.4);
    }
    const wobble = Math.sin(time * 38) * this.wobbleAmt * 0.14;

    // Compute camera-relative knife orientation so the blade faces + cuts along angleRad
    _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const speedX = this.vel.dot(_camRight);
    const speedY = this.vel.dot(_camUp);
    const wristTiltZ = clamp(speedX * 0.025, -0.22, 0.22);
    const wristTiltX = clamp(-speedY * 0.022, -0.18, 0.18);
    const breathe = Math.sin(time * 2.1) * 0.012;

    // Build camera basis rotated around camera Z by angleRad + wrist tilt
    _q.copy(camera.quaternion);
    _e.set(0.08 + wristTiltX, Math.PI - 0.1 + (this.swiping ? 0.08 : 0), this.angleRad + wristTiltZ + wobble + breathe, 'YXZ');
    _qTarget.setFromEuler(_e);
    _q.multiply(_qTarget);

    this.knifeGroup.position.copy(this.currentPos);
    this.knifeGroup.quaternion.slerp(_q, 1 - Math.exp(-16 * dt));
    this.knifeGroup.visible = true;

    this.updatePreviewLine(camera, cb);
    this.updateTrail(dt);

    // Silence scrape when pointer stops moving during hold
    if (this.swiping && performance.now() - this.lastPointerMoveT > 120) {
      cb.onBladeSoundUpdate(0, false);
    }
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.previewLine.removeFromParent();
    this.surfaceDots.removeFromParent();
    this.trailMesh.removeFromParent();
  }
}
