import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SECTOR_HALF, SECTOR_OFFSET, SECTOR_SPAN, SECTORS } from './layout';
import { clamp, lerp, mulberry32, noise3, smoothstep } from './utils';

export * from './layout';

const _v = new THREE.Vector3();

export function lobeWeight(y: number) {
  return smoothstep(0.99, 0.28, Math.abs(y));
}

export function lobeFactor(u: number, y: number) {
  const w = lobeWeight(y);
  const warp = 0.10 * Math.sin(y * 2.3 + 0.6);
  return (
    1 +
    0.029 * Math.cos(6 * (u - SECTOR_OFFSET) + warp) * w +
    0.011 * Math.sin(2 * u + 1.1) * w +
    0.005 * Math.cos(3 * u - 0.3) * w
  );
}

/** Point on the base oblate silhouette. */
export function bodyRadius(y: number) {
  if (y > 0) {
    // broader shoulders up top so the calyx sits on a full pomegranate crown, not a narrow neck
    const t = clamp(y / 0.988, 0, 1);
    return 1.02 * Math.pow(Math.max(0, 1 - Math.pow(t, 2.95)), 0.43);
  }
  const t = clamp(Math.abs(y) / 0.988, 0, 1);
  return 1.02 * Math.pow(Math.max(0, 1 - Math.pow(t, 2.35)), 0.48);
}

export function petalThickness(y: number) {
  const t = clamp((y - -0.575) / (0.46 - -0.575), 0, 1);
  return 0.066 + 0.034 * smoothstep(0.2, 1, t);
}

export function shellOffsetAt(y: number) {
  if (y < -0.575) return 0.07;
  return petalThickness(Math.min(y, 0.46));
}

export function profileCenter(y: number, out: THREE.Vector2) {
  out.set(0.018 * Math.sin(y * 2.4 + 0.5) + 0.01, 0.014 * Math.cos(y * 1.9 + 0.2));
  return out;
}

/** Full 3D point on the pomegranate profile, pushed by rOffset along the radial direction. */
export function profilePoint(u: number, y: number, rOffset: number, out: THREE.Vector3) {
  const w = lobeWeight(y);
  const r = Math.max(0.022, bodyRadius(y) * lobeFactor(u, y) + rOffset);
  profileCenter(y, _c);
  out.set(
    _c.x + r * Math.cos(u) * 1.035 + 0.018 * Math.sin(u * 2 + 0.8) * w,
    y,
    _c.y + r * Math.sin(u) * 0.99 + 0.014 * Math.cos(u * 3 + 0.3) * w,
  );
  return out;
}
const _c = new THREE.Vector2();

export function sectorCenter(k: number) {
  return SECTOR_OFFSET + k * SECTOR_SPAN;
}

export function hingeFor(k: number) {
  const a = sectorCenter(k);
  return {
    position: new THREE.Vector3(Math.cos(a) * 0.38, -0.47, Math.sin(a) * 0.38),
    axis: new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)),
    centerAngle: a,
  };
}

type ColorFn = (u: number, v: number) => [number, number, number];

function gridGeometry(
  nu: number,
  nv: number,
  uMin: number,
  uMax: number,
  vMin: number,
  vMax: number,
  pos: (u: number, v: number, out: THREE.Vector3) => void,
  color: ColorFn,
  uv: (u: number, v: number) => [number, number],
  flip = false,
) {
  const cols = nu + 1, rows = nv + 1;
  const positions = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const colors = new Float32Array(cols * rows * 3);
  const indices: number[] = [];
  for (let i = 0; i < cols; i++) {
    const u = lerp(uMin, uMax, i / nu);
    for (let j = 0; j < rows; j++) {
      const v = lerp(vMin, vMax, j / nv);
      const idx = i * rows + j;
      pos(u, v, _v);
      positions[idx * 3] = _v.x;
      positions[idx * 3 + 1] = _v.y;
      positions[idx * 3 + 2] = _v.z;
      const [uu, vv] = uv(u, v);
      uvs[idx * 2] = uu;
      uvs[idx * 2 + 1] = vv;
      const [r, g, b] = color(u, v);
      colors[idx * 3] = r;
      colors[idx * 3 + 1] = g;
      colors[idx * 3 + 2] = b;
    }
  }
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = i * rows + j;
      const b = a + 1;
      const c = a + rows;
      const d = c + 1;
      if (flip) indices.push(a, c, b, c, d, b);
      else indices.push(a, b, c, c, b, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function ensureColor(geo: THREE.BufferGeometry, r: number, g: number, b: number) {
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = r;
    arr[i * 3 + 1] = g;
    arr[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function diskGeometry(radius: number, segments: number, rotX: number, y: number, color: [number, number, number]) {
  const g = new THREE.CircleGeometry(radius, segments);
  g.rotateX(rotX);
  g.translate(0, y, 0);
  g.clearGroups();
  ensureColor(g, color[0], color[1], color[2]);
  return g;
}

function mergeAll(parts: THREE.BufferGeometry[]) {
  const merged = mergeGeometries(parts, true);
  if (!merged) throw new Error('Could not merge fruit geometry');
  return merged;
}

function outerColor(u: number, y: number): [number, number, number] {
  const lf = lobeFactor(u, y);
  const n = noise3(u * 2.4, y * 3.4, 1.7);
  const shade = clamp(0.83 + (lf - 1) * 2.0 + n * 0.065, 0.58, 1.0);
  const warm = clamp(n * 0.055, -0.05, 0.06);
  return [shade + warm, shade - warm * 0.25, shade - warm * 0.1];
}

function pithColor(u: number, v: number): [number, number, number] {
  const n = noise3(u * 4.1, v * 5.3, 8.2);
  const s = 0.9 + n * 0.07;
  return [s, s * 0.985, s * 0.95];
}

function outerUv(u: number, y: number, k: number): [number, number] {
  const v = 0.06 + 0.88 * ((y + 0.575) / (0.46 + 0.575));
  // each petal takes a different half of the mottled canvas
  return [((u - (sectorCenter(k) - SECTOR_HALF)) / (2 * SECTOR_HALF)) * 0.43 + (k % 2) * 0.5 + 0.03, v];
}

export interface PetalBuild {
  geometry: THREE.BufferGeometry;
  hinge: THREE.Vector3;
  axis: THREE.Vector3;
  centerAngle: number;
}

/** One thick, curved, mottled rind petal with creamy pith lining and cut rims. */
export function buildPetalGeometry(k: number): PetalBuild {
  const a = sectorCenter(k);
  const uMin = a - SECTOR_HALF, uMax = a + SECTOR_HALF;
  const bottom = -0.575, top = 0.46;

  const outer = gridGeometry(
    28, 22, uMin, uMax, bottom, top,
    (u, y, out) => profilePoint(u, y, 0, out),
    outerColor,
    (u, y) => outerUv(u, y, k),
  );
  const inner = gridGeometry(
    22, 18, uMin, uMax, bottom + 0.006, top,
    (u, y, out) => profilePoint(u, y, -petalThickness(y) * 0.95, out),
    pithColor,
    (u, y) => [((u - uMin) / (uMax - uMin)) * 2 + k * 0.13, (y - bottom) * 1.6],
    true,
  );
  // top cut: outer rim sweeping to inner pith wall
  const topRim = gridGeometry(
    28, 2, uMin, uMax, 0, 1,
    (u, s, out) => profilePoint(u, top, -s * petalThickness(top), out),
    (u, s) => [pithColor(u, s + 0.2)[0] * (1 - 0.06 * s), pithColor(u, s)[1] * (1 - 0.08 * s), pithColor(u, s)[2] * (1 - 0.1 * s)],
    (u, s) => [((u - uMin) / (uMax - uMin)) * 1.5, s * 0.16],
  );
  const bottomRim = gridGeometry(
    22, 2, uMin, uMax, 0, 1,
    (u, s, out) => profilePoint(u, bottom, -s * petalThickness(bottom) * 0.95, out),
    pithColor,
    (u, s) => [((u - uMin) / (uMax - uMin)) * 1.5, s * 0.16],
    true,
  );
  const sideRim = (uEdge: number) =>
    gridGeometry(
      3, 18, 0, 1, bottom + 0.012, top - 0.012,
      (s, y, out) => profilePoint(uEdge, y, -s * petalThickness(y) * 0.95, out),
      (s, y) => {
        const shade = 0.72 + (1 - s) * 0.2;
        return [shade, shade * 0.32, shade * 0.34];
      },
      (s, y) => [s * 0.12, (y - bottom) * 0.9 + k * 0.21],
    );
  const parts = [outer, inner, topRim, bottomRim, sideRim(uMin), sideRim(uMax)];
  const geometry = mergeAll(parts);
  const hinge = hingeFor(k);
  geometry.translate(-hinge.position.x, -hinge.position.y, -hinge.position.z);
  geometry.computeBoundingSphere();
  return { geometry, hinge: hinge.position.clone(), axis: hinge.axis.clone(), centerAngle: a };
}

/** Stationary lower bowl that anchors the hinges and the arils. */
export function buildBaseGeometry() {
  const bottom = -0.975, top = -0.575;
  const outer = gridGeometry(
    64, 12, 0, Math.PI * 2, bottom, top,
    (u, y, out) => profilePoint(u, y, 0, out),
    outerColor,
    (u, y) => [(u / (Math.PI * 2)) * 2, 0.06 + ((y - bottom) / (top - bottom)) * 0.3],
  );
  const inner = gridGeometry(
    48, 10, 0, Math.PI * 2, bottom + 0.07, top,
    (u, y, out) => profilePoint(u, y, -0.072, out),
    pithColor,
    (u, y) => [(u / (Math.PI * 2)) * 2, (y - bottom) * 1.3],
    true,
  );
  const topRim = gridGeometry(
    48, 2, 0, Math.PI * 2, 0, 1,
    (u, s, out) => profilePoint(u, top, -s * 0.07, out),
    pithColor,
    (u, s) => [(u / (Math.PI * 2)) * 2, s * 0.1],
  );
  const bottomDisk = diskGeometry(bodyRadius(bottom) * 1.03, 48, Math.PI / 2, bottom + 0.004, [0.72, 0.72, 0.72]);
  const innerFloor = diskGeometry(bodyRadius(bottom + 0.07) * 0.93, 48, -Math.PI / 2, bottom + 0.078, [0.96, 0.95, 0.92]);
  const geo = mergeAll([outer, inner, topRim, bottomDisk, innerFloor]);
  geo.computeBoundingSphere();
  return geo;
}

/** Sliced dome with pith cross-section on its underside and a closed top inside the crown. */
export function buildCapGeometry() {
  const dome = gridGeometry(
    56, 18, 0, Math.PI * 2, 0.46, 0.958,
    (u, y, out) => profilePoint(u, y, 0, out),
    outerColor,
    (u, y) => [(u / (Math.PI * 2)) * 2 + 0.17, 0.2 + ((y - 0.46) / 0.5) * 0.62],
  );
  dome.translate(0, -0.46, 0);
  const pithDisk = diskGeometry(0.912, 72, Math.PI / 2, -0.004, [1, 1, 1]);
  pithDisk.translate(0.01, 0, 0.012);
  const topDisk = diskGeometry(0.335, 40, -Math.PI / 2, 0.954, [0.88, 0.88, 0.88]);
  topDisk.translate(0, -0.46, 0);
  // thin rind lip that hides the cut seam while the cap is closed and lifts away with it
  const lip = gridGeometry(
    56, 4, 0, Math.PI * 2, 0.46 - 0.026, 0.46 + 0.062,
    (u, y, out) => profilePoint(u, y, 0.011, out),
    outerColor,
    (u, y) => [(u / (Math.PI * 2)) * 2 + 0.17, 0.2 + ((y - 0.46) / 0.5) * 0.62],
  );
  lip.translate(0, -0.46, 0);
  const geo = mergeAll([dome, pithDisk, topDisk, lip]);
  geo.computeBoundingSphere();
  return geo;
}

function crownColor(t: number, s: number): [number, number, number] {
  const dry = smoothstep(0.22, 1, t);
  const base: [number, number, number] = [0.24, 0.03, 0.05];
  const mid: [number, number, number] = [0.31, 0.07, 0.065];
  const tip: [number, number, number] = [0.36, 0.21, 0.125];
  const n = noise3(t * 7, s * 3.1, 4.2) * 0.08;
  let r: number, g: number, b: number;
  if (dry < 0.55) {
    const k = dry / 0.55;
    r = lerp(base[0], mid[0], k);
    g = lerp(base[1], mid[1], k);
    b = lerp(base[2], mid[2], k);
  } else {
    const k = (dry - 0.55) / 0.45;
    r = lerp(mid[0], tip[0], k);
    g = lerp(mid[1], tip[1], k);
    b = lerp(mid[2], tip[2], k);
  }
  return [clamp(r + n, 0, 1), clamp(g + n * 0.7, 0, 1), clamp(b + n * 0.45, 0, 1)];
}

/** Serrated six-sepal calyx crown fused with a regal, flaring tube. */
export function buildCrownGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const prof = [
    [0.392, 0.945], [0.362, 0.985], [0.31, 1.035], [0.276, 1.08], [0.282, 1.12], [0.315, 1.155], [0.332, 1.17],
  ].map(([r, y]) => new THREE.Vector2(r, y - 0.46));
  const lathe = new THREE.LatheGeometry(prof, 48, 0, Math.PI * 2);
  const lc = new Float32Array(lathe.getAttribute('position').count * 3);
  for (let i = 0; i < lathe.getAttribute('position').count; i++) {
    const y = lathe.getAttribute('position').getY(i) + 0.46;
    const k = clamp((y - 0.945) / 0.225, 0, 1);
    const c = crownColor(k * 0.62, 0.4);
    lc[i * 3] = c[0] * 0.86;
    lc[i * 3 + 1] = c[1] * 0.82;
    lc[i * 3 + 2] = c[2] * 0.82;
  }
  lathe.setAttribute('color', new THREE.BufferAttribute(lc, 3));
  parts.push(lathe);

  for (let k = 0; k < SECTORS; k++) {
    const a = sectorCenter(k) + (k % 2 === 0 ? 0.035 : -0.045);
    const tall = k % 2 === 0;
    const height = tall ? 0.4 : 0.31;
    const flare = tall ? 0.055 : 0.022;
    const skew = (k % 2 === 0 ? 1 : -1) * 0.045;
    const buildSurface = (side: 1 | -1) =>
      gridGeometry(
        tall ? 8 : 7, 12, -1, 1, 0, 1,
        (s, t, out) => {
          const halfAng = 0.43 * (1 - 0.93 * Math.pow(t, 1.45)) + 0.008;
          const ang = a + s * halfAng + skew * t * t;
          const th = 0.026 * (1 - 0.66 * t);
          const rC = 0.272 + 0.1 * Math.pow(t, 1.6) + flare * t + 0.03 * (1 - s * s) * (0.35 + 0.65 * t);
          const r = rC + side * th * 0.5;
          const yOrig = 1.088 + height * t + 0.02 * Math.sin(Math.PI * t) - 0.024 * s * s * t;
          out.set(r * Math.cos(ang), yOrig - 0.46, r * Math.sin(ang));
        },
        (s, t) => crownColor(t, s),
        (s, t) => [s * 0.5 + 0.5, t],
        side === -1,
      );
    parts.push(buildSurface(1), buildSurface(-1));
  }
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('Could not merge crown geometry');
  merged.computeBoundingSphere();
  return merged;
}

/** Plump, faceted teardrop aril. Unit scale. */
export function createArilGeometry() {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len, ny = y / len, nz = z / len;
    const taper = 1 - 0.32 * Math.pow(Math.max(0, ny), 1.35) + 0.05 * Math.max(0, -ny);
    p.setXYZ(i, nx * taper, ny * 1.12, nz * taper);
  }
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export interface ArilSeed {
  position: THREE.Vector3;
  scale: THREE.Vector3;
  quat: THREE.Quaternion;
  chamber: number;
  color: THREE.Color;
}

/** Dense, non-overlapping aril packing inside the inner chambers. */
export function createArilLayout(count: number, seed = 20261225): ArilSeed[] {
  const rng = mulberry32(seed);
  const out: ArilSeed[] = [];
  const grid = new Map<string, number[]>();
  const cell = 0.17;
  const maxAttempts = count * 900;
  const e = new THREE.Euler();

  const fits = (x: number, y: number, z: number, s: number) => {
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell), gz = Math.floor(z / cell);
    for (let ix = -1; ix <= 1; ix++)
      for (let iy = -1; iy <= 1; iy++)
        for (let iz = -1; iz <= 1; iz++) {
          const arr = grid.get(`${gx + ix},${gy + iy},${gz + iz}`);
          if (!arr) continue;
          for (const idx of arr) {
            const o = out[idx];
            const dx = o.position.x - x, dy = o.position.y - y, dz = o.position.z - z;
            const min = (s + o.scale.x) * 0.82;
            if (dx * dx + dy * dy + dz * dz < min * min) return false;
          }
        }
    return true;
  };

  for (let attempt = 0; attempt < maxAttempts && out.length < count; attempt++) {
    const s = 0.069 + rng() * 0.03;
    const scale = new THREE.Vector3(s * (0.86 + rng() * 0.14), s * (1.0 + rng() * 0.1), s * (0.84 + rng() * 0.16));
    const yMax = 0.46 - 0.034 - scale.y * 1.11;
    const y = lerp(-0.74, yMax, Math.pow(rng(), 0.92));
    // clearance from inner shell
    const off = shellOffsetAt(y);
    const innerR = bodyRadius(y) * lobeFactor(0, y) - off;
    const maxR = innerR - Math.max(scale.x, scale.z) * 1.06 - 0.012;
    if (maxR <= 0.02) continue;
    const u = rng() * Math.PI * 2;
    const rho = maxR * Math.pow(rng(), 0.42);
    profileCenter(y, _c);
    const cx = _c.x + rho * Math.cos(u) * 1.035;
    const cz = _c.y + rho * Math.sin(u) * 0.99;
    if (!fits(cx, y, cz, Math.max(scale.x, scale.z))) continue;
    // ensure no part pokes through the curved outer shell at +-scale offsets
    const probeR = rho + Math.max(scale.x, scale.z) * 1.0;
    const shellHere = bodyRadius(y) * lobeFactor(u, y) - off;
    if (probeR > shellHere - 0.008) continue;
    const idx = out.length;
    const sq = new THREE.Quaternion().setFromEuler(e.set(rng() * Math.PI * 2, rng() * Math.PI * 2, rng() * Math.PI * 2));
    const hue = 0.972 + (rng() - 0.5) * 0.03;
    const color = new THREE.Color().setHSL((hue + 1) % 1, 0.86 + rng() * 0.12, 0.265 + rng() * 0.175, THREE.SRGBColorSpace);
    let chamber = Math.round((u - SECTOR_OFFSET) / SECTOR_SPAN) % SECTORS;
    if (chamber < 0) chamber += SECTORS;
    out.push({ position: new THREE.Vector3(cx, y, cz), scale, quat: sq, chamber, color });
    const key = `${Math.floor(cx / cell)},${Math.floor(y / cell)},${Math.floor(cz / cell)}`;
    const arr = grid.get(key);
    if (arr) arr.push(idx);
    else grid.set(key, [idx]);
  }
  return out;
}

/** Two thin, slightly wavy radial membranes that travel with each blooming petal. */
export function buildSeptaGeometry(k: number) {
  const a = sectorCenter(k);
  const panels: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const ub = a + side * SECTOR_HALF * 0.965;
    const g = gridGeometry(
      5, 11, 0, 1, -0.545, 0.46 - 0.055,
      (s, y, out) => {
        const maxR = Math.max(0.07, bodyRadius(y) * lobeFactor(ub, y) - shellOffsetAt(y) - 0.022);
        const r = lerp(0.032, maxR, Math.pow(s, 0.82));
        profileCenter(y, _c);
        out.set(
          _c.x + r * Math.cos(ub) * 1.035 + Math.sin(y * 6 + s * 3.2 + side) * 0.013,
          y + Math.sin(s * 5 + side) * 0.018,
          _c.y + r * Math.sin(ub) * 0.99 + Math.cos(y * 5 + s * 2.6) * 0.013,
        );
      },
      (s, y) => {
        const n = noise3(s * 5 + side, y * 4, 3.3);
        const shade = 0.93 + n * 0.07 - s * 0.08;
        return [shade, shade * 0.975, shade * 0.92];
      },
      (s, y) => [s * 1.7 + (side > 0 ? 0.4 : 0), (y + 0.545) * 1.5 + k * 0.17],
    );
    panels.push(g);
  }
  const merged = mergeGeometries(panels, false);
  if (!merged) throw new Error('Could not merge septa geometry');
  const hinge = hingeFor(k);
  merged.translate(-hinge.position.x, -hinge.position.y, -hinge.position.z);
  merged.computeBoundingSphere();
  return merged;
}
